use chrono::Utc;

use crate::domain::{
    CardOrigin, DataNamespace, EvidenceItem, History, ImportConfirmRequest, ImportPreviewRequest,
    ImportPreviewResult, ImportRowWarning, PlayerRef, RankedCard, Snapshot, SourceId, SquadStatus,
    Teammates, WeaponDamageNote, MAX_IMPORT_BYTES, MAX_QUERY_CHARS, SCHEMA_VERSION,
};
use crate::error::{AppError, ErrorCode};
use crate::metrics::{compute_window_metrics, DEFAULT_RECENT_WINDOW};
use crate::providers::als::{
    contains_ascii_icase, is_cumulative_rejected_label, is_standalone_damage_label,
    is_standalone_kills_label, is_weapon_damage_label, parse_br_rp_delta, parse_duration_line,
    parse_exact_u32, parse_rp_after_line,
};

#[derive(Default)]
struct CardBuilder {
    legend: Option<String>,
    duration_s: Option<u32>,
    rp_delta: Option<i32>,
    rp_after: Option<u32>,
    damage: Option<u32>,
    kills: Option<u32>,
    weapon_damage_notes: Vec<WeaponDamageNote>,
    saw_unranked_marker: bool,
    has_any_field: bool,
}

impl CardBuilder {
    fn flush(self, cards: &mut Vec<RankedCard>) {
        if let (Some(rp_delta), Some(rp_after)) = (self.rp_delta, self.rp_after) {
            cards.push(RankedCard {
                source_match_id: None,
                display_order: (cards.len() + 1) as u32,
                ended_at_utc: None,
                observed_label: None,
                duration_s: self.duration_s,
                map: None,
                legend: self.legend,
                legend_icon_url: None,
                party: None,
                rp_delta,
                rp_after: Some(rp_after),
                damage: self.damage,
                kills: self.kills,
                wins: None,
                weapon_damage_notes: self.weapon_damage_notes,
                teammates: Teammates::Unknown,
                origin: CardOrigin::ManualImport,
            });
        }
    }
}

pub fn preview_import(req: &ImportPreviewRequest) -> Result<ImportPreviewResult, AppError> {
    preview_import_raw(&req.raw_text, req.current_rp)
}

fn preview_import_raw(
    raw_text: &str,
    current_rp: Option<u32>,
) -> Result<ImportPreviewResult, AppError> {
    if raw_text.len() > MAX_IMPORT_BYTES {
        return Err(AppError::new(
            ErrorCode::InvalidImport,
            format!(
                "粘贴文本超过 {} KiB 上限，请仅复制最近排位卡片区域。",
                MAX_IMPORT_BYTES / 1024
            ),
        ));
    }

    if raw_text.trim().is_empty() {
        return Err(AppError::new(
            ErrorCode::InvalidImport,
            "粘贴内容为空，请粘贴从公开战绩页复制的可见排位记录。",
        ));
    }

    if raw_text
        .chars()
        .any(|c| c.is_control() && c != '\n' && c != '\r' && c != '\t')
    {
        return Err(AppError::new(
            ErrorCode::InvalidImport,
            "粘贴文本包含非法控制字符，已拒绝解析。",
        ));
    }

    let lines: Vec<(usize, &str)> = raw_text
        .lines()
        .enumerate()
        .map(|(i, l)| (i + 1, l.trim()))
        .collect();

    let mut cards: Vec<RankedCard> = Vec::new();
    let mut warnings: Vec<ImportRowWarning> = Vec::new();
    let mut ignored_lines: usize = 0;
    let mut current = CardBuilder::default();

    let mut idx = 0;
    while idx < lines.len() {
        let (line_no, line) = lines[idx];
        if line.is_empty() {
            idx += 1;
            continue;
        }

        // Explicit card separator markers observed in ALS copy-paste
        if line.eq_ignore_ascii_case("NEW") || line == "---" {
            if current.has_any_field {
                if current.rp_delta.is_none() || current.rp_after.is_none() {
                    if !current.saw_unranked_marker {
                        warnings.push(ImportRowWarning {
                            line: line_no,
                            message: "分隔符前的片段缺少 BR▲/BR▼ 分差或赛后 RP，已跳过。".into(),
                        });
                    }
                } else {
                    current.flush(&mut cards);
                }
                current = CardBuilder::default();
            }
            ignored_lines += 1;
            idx += 1;
            continue;
        }

        // Session summary / unranked mode headers must NOT generate ranked cards
        if is_session_or_unranked_line(line) {
            current.saw_unranked_marker = true;
            ignored_lines += 1;
            idx += 1;
            continue;
        }

        // Check BR▲ / BR▼ delta
        if let Some(delta) = parse_br_rp_delta(line) {
            if current.rp_delta.is_some() {
                current.flush(&mut cards);
                current = CardBuilder::default();
            }
            current.rp_delta = Some(delta);
            current.has_any_field = true;
            idx += 1;
            continue;
        }

        // Check post-match RP (e.g., "12,264 RP")
        if let Some(after) = parse_rp_after_line(line) {
            current.rp_after = Some(after);
            current.has_any_field = true;
            idx += 1;
            continue;
        }

        // Check duration (e.g., "Lasted 20m 48s")
        if starts_with_ascii_icase(line, "lasted") || line.starts_with("时长") {
            match parse_duration_line(line) {
                Some(secs) => {
                    if current.rp_delta.is_some() && current.duration_s.is_some() {
                        current.flush(&mut cards);
                        current = CardBuilder::default();
                    }
                    current.duration_s = Some(secs);
                    current.has_any_field = true;
                }
                None => {
                    warnings.push(ImportRowWarning {
                        line: line_no,
                        message: format!("第 {line_no} 行时长格式无效或超出合理范围，已留空。"),
                    });
                }
            }
            idx += 1;
            continue;
        }

        // Check standalone Damage label
        if is_standalone_damage_label(line) {
            if let Some((val_line_no, val_str)) = next_non_empty(&lines, idx + 1) {
                match parse_strict_stat_u32(val_str) {
                    StatParse::Valid(v) => {
                        current.damage = Some(v);
                        current.has_any_field = true;
                        idx = val_line_no; // val_line_no is 1-based, loop advances past it
                        continue;
                    }
                    StatParse::Negative => {
                        warnings.push(ImportRowWarning {
                            line: val_line_no,
                            message: format!("第 {val_line_no} 行伤害为负数，已忽略并留空。"),
                        });
                        idx = val_line_no;
                        continue;
                    }
                    StatParse::Overflow => {
                        warnings.push(ImportRowWarning {
                            line: val_line_no,
                            message: format!("第 {val_line_no} 行伤害数值越界，已忽略并留空。"),
                        });
                        idx = val_line_no;
                        continue;
                    }
                    StatParse::NotNumber => {
                        warnings.push(ImportRowWarning {
                            line: line_no,
                            message: format!("第 {line_no} 行 Damage 后缺少有效数字，已留空。"),
                        });
                    }
                }
            }
            idx += 1;
            continue;
        }

        // Check standalone Kills label
        if is_standalone_kills_label(line) {
            if let Some((val_line_no, val_str)) = next_non_empty(&lines, idx + 1) {
                match parse_strict_stat_u32(val_str) {
                    StatParse::Valid(v) if v <= 60 => {
                        current.kills = Some(v);
                        current.has_any_field = true;
                        idx = val_line_no;
                        continue;
                    }
                    StatParse::Valid(_) | StatParse::Overflow => {
                        warnings.push(ImportRowWarning {
                            line: val_line_no,
                            message: format!("第 {val_line_no} 行击杀数值异常越界，已忽略并留空。"),
                        });
                        idx = val_line_no;
                        continue;
                    }
                    StatParse::Negative => {
                        warnings.push(ImportRowWarning {
                            line: val_line_no,
                            message: format!("第 {val_line_no} 行击杀为负数，已忽略并留空。"),
                        });
                        idx = val_line_no;
                        continue;
                    }
                    StatParse::NotNumber => {
                        warnings.push(ImportRowWarning {
                            line: line_no,
                            message: format!("第 {line_no} 行 Kills 后缺少有效数字，已留空。"),
                        });
                    }
                }
            }
            idx += 1;
            continue;
        }

        // Explicitly reject cumulative stats (BR Damage, Career Kills, Season totals)
        if is_cumulative_rejected_label(line) {
            ignored_lines += 1;
            if let Some((val_line_no, val_str)) = next_non_empty(&lines, idx + 1) {
                if parse_exact_u32(val_str).is_some() {
                    ignored_lines += 1;
                    idx = val_line_no;
                    continue;
                }
            }
            idx += 1;
            continue;
        }

        // Weapon-specific damage (e.g., "Volt SMG Damage") -> keep as drawer note only, NEVER damage!
        if is_weapon_damage_label(line) {
            ignored_lines += 1;
            if let Some((val_line_no, val_str)) = next_non_empty(&lines, idx + 1) {
                if let Some(v) = parse_exact_u32(val_str) {
                    current.weapon_damage_notes.push(WeaponDamageNote {
                        label: line.to_string(),
                        value: v,
                    });
                    idx = val_line_no;
                    continue;
                }
            }
            idx += 1;
            continue;
        }

        // Potential Legend header starting a new card if followed by Lasted or BR▲/BR▼
        if is_plausible_legend_line(line) {
            let lookahead_is_card_start = next_non_empty(&lines, idx + 1)
                .map(|(_, next)| {
                    starts_with_ascii_icase(next, "lasted")
                        || next.starts_with("时长")
                        || parse_br_rp_delta(next).is_some()
                })
                .unwrap_or(false);

            if lookahead_is_card_start {
                if current.has_any_field && current.rp_delta.is_some() && current.rp_after.is_some()
                {
                    current.flush(&mut cards);
                    current = CardBuilder::default();
                } else if current.has_any_field && current.rp_delta.is_some() {
                    current = CardBuilder::default();
                }
                current.legend = Some(line.to_string());
                current.has_any_field = true;
                idx += 1;
                continue;
            }
        }

        ignored_lines += 1;
        idx += 1;
    }

    if current.has_any_field {
        if current.rp_delta.is_some() && current.rp_after.is_some() {
            current.flush(&mut cards);
        } else if !current.saw_unranked_marker {
            warnings.push(ImportRowWarning {
                line: lines.len(),
                message: "末尾片段缺少完整的 BR▲/BR▼ 分差或赛后 RP，已忽略。".into(),
            });
        }
    }

    let metrics = compute_window_metrics(&cards, current_rp, Some(DEFAULT_RECENT_WINDOW));

    Ok(ImportPreviewResult {
        cards,
        warnings,
        ignored_lines,
        metrics,
    })
}

pub fn build_manual_snapshot(req: &ImportConfirmRequest) -> Result<Snapshot, AppError> {
    let display_name = req.display_name.trim();
    if display_name.is_empty()
        || display_name.chars().count() > MAX_QUERY_CHARS
        || display_name.chars().any(char::is_control)
    {
        return Err(AppError::new(
            ErrorCode::InvalidImport,
            "请填写有效的玩家名称后再确认导入。",
        ));
    }

    let rank = match req.rank.as_deref() {
        Some(raw) => {
            if raw.chars().any(char::is_control) {
                return Err(AppError::new(
                    ErrorCode::InvalidImport,
                    "段位文本包含非法控制字符，已拒绝导入。",
                ));
            }
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                None
            } else if trimmed.chars().count() > MAX_QUERY_CHARS {
                return Err(AppError::new(
                    ErrorCode::InvalidImport,
                    format!("段位文本超过 {MAX_QUERY_CHARS} 个字符上限，请精简后再试。"),
                ));
            } else {
                Some(trimmed.to_string())
            }
        }
        None => None,
    };

    let preview = preview_import_raw(&req.raw_text, req.current_rp)?;

    if preview.cards.is_empty() {
        return Err(AppError::new(
            ErrorCode::InvalidImport,
            "未识别出任何包含 BR▲/BR▼ 分差与赛后 RP 的有效排位记录，已取消保存。",
        ));
    }

    let profile_key = match req
        .profile_key
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        Some(k) => {
            if !k.chars().all(|c| c.is_ascii_digit()) || k.len() > 32 {
                return Err(AppError::new(
                    ErrorCode::InvalidImport,
                    "数字档案编号格式不合法，仅允许 0–9。",
                ));
            }
            k.to_string()
        }
        None => format!("manual:{}", display_name.to_lowercase()),
    };

    let verified_uid = match req
        .verified_uid
        .as_deref()
        .map(str::trim)
        .filter(|s| !s.is_empty())
    {
        Some(u) => {
            if !u.chars().all(|c| c.is_ascii_digit()) || u.len() > 32 {
                return Err(AppError::new(
                    ErrorCode::InvalidImport,
                    "核对 UID 格式不合法，仅允许 0–9。",
                ));
            }
            Some(u.to_string())
        }
        None => None,
    };

    let now_utc = Utc::now().to_rfc3339();
    let inferred_rp = req
        .current_rp
        .or_else(|| preview.cards.first().and_then(|c| c.rp_after));
    let metrics = compute_window_metrics(&preview.cards, inferred_rp, Some(DEFAULT_RECENT_WINDOW));
    let metrics_all = compute_window_metrics(&preview.cards, inferred_rp, None);

    let mut warnings: Vec<String> = preview
        .warnings
        .iter()
        .map(|w| format!("第 {} 行：{}", w.line, w.message))
        .collect();
    if let Some(gap) = &metrics.rp_gap_warning {
        warnings.push(gap.clone());
    }
    warnings.push(
        "本快照由用户手动粘贴导入，非程序自动抓取，队友与对局时间未提供时均保持空缺。".into(),
    );

    let evidence = vec![EvidenceItem {
        module: "history".into(),
        source: SourceId::ManualImport,
        source_label: "用户手动粘贴导入".into(),
        source_url: None,
        fetched_at_utc: Some(now_utc),
        observed_date_beijing: None,
        cached_at_utc: None,
        acquisition: "manual_import".into(),
        stale: false,
    }];

    Ok(Snapshot {
        schema_version: SCHEMA_VERSION,
        request_id: format!("import-{}", Utc::now().timestamp_millis()),
        namespace: DataNamespace::ManualImport,
        player: PlayerRef {
            source: SourceId::ManualImport,
            platform: req.platform,
            profile_key,
            display_name: display_name.to_string(),
            verified_uid,
        },
        season: req.season,
        split: req.split,
        rank,
        current_rp: inferred_rp,
        current_legend: preview.cards.first().and_then(|c| c.legend.clone()),
        avatar_url: None,
        club_tag: None,
        rank_img_url: None,
        rank_top_percent: None,
        rank_global_pos: None,
        rank_global_percent: None,
        ladder_pos: None,
        legend_banner_url: None,
        legend_icon_url: None,
        account_level: None,
        prestige_level: None,
        level_progress_pct: None,
        realtime: None,
        ban_status: None,
        cosmetics: None,
        account_badges: Vec::new(),
        legend_badges: Vec::new(),
        equipped_trackers: Vec::new(),
        all_legends: Vec::new(),
        career_totals: None,
        ranked_overview: None,
        grind_sessions: Vec::new(),
        ranked_legends: Vec::new(),
        party_breakdown: Vec::new(),
        split_finishes: Vec::new(),
        live_squad: None,
        observed_teammates: Vec::new(),
        apex_ranked_slug: None,
        history: History::Recorded {
            cards: preview.cards,
            page_totals: None,
        },
        squad_status: SquadStatus::Unknown,
        metrics,
        metrics_all,
        evidence,
        warnings,
    })
}

fn next_non_empty<'a>(lines: &[(usize, &'a str)], start_idx: usize) -> Option<(usize, &'a str)> {
    for (idx, (_, s)) in lines.iter().enumerate().skip(start_idx) {
        if !s.is_empty() {
            return Some((idx + 1, *s));
        }
    }
    None
}

fn starts_with_ascii_icase(s: &str, prefix: &str) -> bool {
    s.len() >= prefix.len()
        && s.is_char_boundary(prefix.len())
        && s[..prefix.len()].eq_ignore_ascii_case(prefix)
}

enum StatParse {
    Valid(u32),
    Negative,
    Overflow,
    NotNumber,
}

fn parse_strict_stat_u32(raw: &str) -> StatParse {
    let mut chars = raw.trim().chars().filter(|&c| c != ',').peekable();
    let Some(&first) = chars.peek() else {
        return StatParse::NotNumber;
    };
    if first == '-' || first == '−' {
        while matches!(chars.peek(), Some('-' | '−')) {
            chars.next();
        }
        let mut has_digit = false;
        for c in chars {
            if !c.is_ascii_digit() {
                return StatParse::NotNumber;
            }
            has_digit = true;
        }
        return if has_digit {
            StatParse::Negative
        } else {
            StatParse::NotNumber
        };
    }

    let mut acc: u32 = 0;
    let mut has_digit = false;
    let mut overflowed = false;
    for c in chars {
        let Some(d) = c.to_digit(10) else {
            return StatParse::NotNumber;
        };
        has_digit = true;
        if !overflowed {
            match acc.checked_mul(10).and_then(|v| v.checked_add(d)) {
                Some(v) if v <= 100_000 => acc = v,
                _ => overflowed = true,
            }
        }
    }
    if !has_digit {
        StatParse::NotNumber
    } else if overflowed {
        StatParse::Overflow
    } else {
        StatParse::Valid(acc)
    }
}

fn is_session_or_unranked_line(line: &str) -> bool {
    let t = line.trim();
    t.eq_ignore_ascii_case("battle royale")
        || contains_ascii_icase(t, "game mode unknown")
        || starts_with_ascii_icase(t, "session ")
        || contains_ascii_icase(t, "session total")
        || t.eq_ignore_ascii_case("trios")
        || t.eq_ignore_ascii_case("duos")
        || t.eq_ignore_ascii_case("trio")
}

fn is_plausible_legend_line(line: &str) -> bool {
    let t = line.trim();
    if t.is_empty() || t.chars().count() > 28 {
        return false;
    }
    if t.chars().all(|c| c.is_ascii_digit() || c == ',') {
        return false;
    }
    !t.contains("RP") && !t.contains("▲") && !t.contains("▼")
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::Platform;

    #[test]
    fn parses_prompt_example_exact_two_cards() {
        let sample = "\
Bangalore
Lasted 20m 48s
BR▲349
12,264 RP
Kills
3
Damage
1,481
NEW
Ash
Lasted 7m 0s
BR▼31
11,915 RP
Volt SMG Damage
0
Kills
0";
        let res = preview_import(&ImportPreviewRequest {
            raw_text: sample.into(),
            platform: Platform::Pc,
            display_name: Some("Tester".into()),
            profile_key: None,
            rank: None,
            current_rp: Some(12264),
        })
        .unwrap();

        assert_eq!(res.cards.len(), 2);
        assert_eq!(res.cards[0].legend.as_deref(), Some("Bangalore"));
        assert_eq!(res.cards[0].duration_s, Some(1248));
        assert_eq!(res.cards[0].rp_delta, 349);
        assert_eq!(res.cards[0].rp_after, Some(12264));
        assert_eq!(res.cards[0].damage, Some(1481));
        assert_eq!(res.cards[0].kills, Some(3));
        assert_eq!(res.cards[0].ended_at_utc, None);
        assert_eq!(res.cards[0].teammates, Teammates::Unknown);

        assert_eq!(res.cards[1].legend.as_deref(), Some("Ash"));
        assert_eq!(res.cards[1].duration_s, Some(420));
        assert_eq!(res.cards[1].rp_delta, -31);
        assert_eq!(res.cards[1].rp_after, Some(11915));
        assert_eq!(res.cards[1].damage, None);
        assert_eq!(res.cards[1].kills, Some(0));
        assert_eq!(res.cards[1].weapon_damage_notes.len(), 1);
        assert_eq!(res.cards[1].weapon_damage_notes[0].label, "Volt SMG Damage");
        assert_eq!(res.cards[1].ended_at_utc, None);
        assert_eq!(res.cards[1].teammates, Teammates::Unknown);
    }

    #[test]
    fn t11_rejects_weapon_damage_cumulative_and_session_summary() {
        let synthetic = "\
Session 3 games +400 RP
Battle Royale
Game mode Unknown
Horizon
Lasted 12m 0s
BR▲50
9,000 RP
R-301 Carbine Damage
999
BR Damage
54,321
Career Kills
1,200";
        let res = preview_import(&ImportPreviewRequest {
            raw_text: synthetic.into(),
            platform: Platform::Pc,
            display_name: Some("Tester".into()),
            profile_key: None,
            rank: None,
            current_rp: None,
        })
        .unwrap();
        assert_eq!(res.cards.len(), 1);
        assert_eq!(res.cards[0].rp_delta, 50);
        assert_eq!(res.cards[0].damage, None);
        assert_eq!(res.cards[0].kills, None);
    }

    #[test]
    fn reports_line_warnings_for_negative_damage_and_invalid_duration() {
        let bad = "\
Wraith
Lasted 999999m
BR▲12
8,500 RP
Damage
-40
Kills
999999";
        let res = preview_import(&ImportPreviewRequest {
            raw_text: bad.into(),
            platform: Platform::Pc,
            display_name: None,
            profile_key: None,
            rank: None,
            current_rp: None,
        })
        .unwrap();
        assert_eq!(res.cards.len(), 1);
        assert_eq!(res.cards[0].duration_s, None);
        assert_eq!(res.cards[0].damage, None);
        assert_eq!(res.cards[0].kills, None);
        assert!(res.warnings.len() >= 3);
    }

    #[test]
    fn build_manual_snapshot_preserves_requested_platform() {
        let snap = build_manual_snapshot(&ImportConfirmRequest {
            display_name: "ConsolePlayer".into(),
            profile_key: None,
            verified_uid: None,
            platform: Platform::Ps4,
            rank: Some("钻石 IV".into()),
            current_rp: Some(12264),
            season: Some(31),
            split: Some(2),
            raw_text: "Bangalore\nLasted 12m 0s\nBR▲120\n12,264 RP".into(),
        })
        .unwrap();
        assert_eq!(snap.player.platform, Platform::Ps4);
    }

    #[test]
    fn build_manual_snapshot_rejects_control_chars_and_overlong_rank() {
        let valid_raw = "Bangalore\nLasted 12m 0s\nBR▲120\n12,264 RP";
        let make_req = |rank: Option<String>| ImportConfirmRequest {
            display_name: "RankTester".into(),
            profile_key: None,
            verified_uid: None,
            platform: Platform::Pc,
            rank,
            current_rp: Some(12264),
            season: Some(31),
            split: Some(2),
            raw_text: valid_raw.into(),
        };

        for bad_rank in [
            "钻石\x07IV".to_string(),
            "钻石\nIV".to_string(),
            "\x00".to_string(),
            "段".repeat(65),
            "a".repeat(65),
        ] {
            let err = build_manual_snapshot(&make_req(Some(bad_rank))).unwrap_err();
            assert_eq!(err.code, ErrorCode::InvalidImport);
        }

        let ok_bound = build_manual_snapshot(&make_req(Some("a".repeat(64)))).unwrap();
        assert_eq!(ok_bound.rank.as_deref().map(str::len), Some(64));

        let ok_blank = build_manual_snapshot(&make_req(Some("   ".into()))).unwrap();
        assert_eq!(ok_blank.rank, None);
    }
}
