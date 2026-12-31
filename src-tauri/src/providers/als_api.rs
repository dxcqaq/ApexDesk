use std::cmp::Reverse;
use std::collections::HashSet;

use chrono::{TimeZone, Utc};
use serde_json::Value;
use url::Url;

use crate::domain::{
    format_rank_zh, is_allowed_media_url, BadgeItem, BanStatus, CareerTotals, DataNamespace,
    EquippedTracker, EvidenceItem, History, HistoryUnavailableReason, LegendCosmetics,
    LegendSummaryCard, LookupKind, LookupRequest, MapRotationSnapshot, Platform,
    PlatformPredatorCap, PlayerRef, PredatorCapSnapshot, RealtimePresence, RotationMode,
    RotationStatus, ServerGroupStatus, ServerRegionStatus, ServerStatusSnapshot, Snapshot,
    SourceId, SquadStatus, SCHEMA_VERSION,
};
use crate::error::{AppError, ErrorCode};
use crate::metrics::{compute_window_metrics, DEFAULT_RECENT_WINDOW};
use crate::providers::HttpTransport;

pub const ALS_API_HOST: &str = "https://api.mozambiquehe.re";

pub fn build_bridge_url(req: &LookupRequest) -> Result<String, AppError> {
    let mut url = Url::parse(&format!("{ALS_API_HOST}/bridge"))
        .map_err(|_| AppError::invalid_input("ALS API 请求地址构造失败。"))?;
    {
        let mut qp = url.query_pairs_mut();
        match req.kind {
            LookupKind::AlsProfileKey | LookupKind::VerifiedUid => {
                qp.append_pair("uid", &req.query);
            }
            LookupKind::EaName => {
                qp.append_pair("player", &req.query);
            }
        }
        qp.append_pair("platform", req.platform.as_str());
    }
    Ok(url.into())
}

fn map_als_http_status(
    status: u16,
    retry_after_s: Option<u64>,
    context: &str,
) -> Result<(), AppError> {
    match status {
        429 => Err(AppError::rate_limited(
            format!("{context}请求过于频繁（HTTP 429），请稍后再试。"),
            retry_after_s.or(Some(5)),
        )),
        401 | 403 => Err(AppError::new(
            ErrorCode::VerificationRequired,
            "ALS API Key 无效或无权访问，请在“设置”中核对本机 API Key。",
        )),
        s if s >= 400 => Err(AppError::new(
            ErrorCode::SourceChanged,
            format!("获取{context}失败（HTTP {s}），请稍后重试。"),
        )),
        _ => Ok(()),
    }
}

pub async fn fetch_bridge_snapshot(
    transport: &dyn HttpTransport,
    req: &LookupRequest,
    api_key: &str,
) -> Result<Snapshot, AppError> {
    let plat = req.platform.as_str();
    let url = build_bridge_url(req)?;

    let resp = transport.get_with_auth(&url, Some(api_key)).await?;
    if resp.status == 404 {
        return Err(AppError::not_found(format!(
            "未在 {} 平台找到玩家“{}”（注意：EA ID 可能与 Steam 显示名不同，也可改用数字 UID 查询）。",
            plat, req.query
        )));
    }
    if resp.status == 400 {
        if let Ok(root) = serde_json::from_str::<Value>(&resp.body) {
            if let Some(err_str) = root.get("Error").and_then(Value::as_str) {
                return Err(map_als_api_error_field(err_str, Some(&req.query)));
            }
        }
    }
    map_als_http_status(resp.status, resp.retry_after_s, "官方 ALS API")?;

    let fetched_at = Utc::now().to_rfc3339();
    parse_bridge_json(&resp.body, req, &fetched_at)
}

pub fn parse_bridge_json(
    body: &str,
    req: &LookupRequest,
    fetched_at_utc: &str,
) -> Result<Snapshot, AppError> {
    let root: Value = serde_json::from_str(body)
        .map_err(|_| AppError::new(ErrorCode::SourceChanged, "ALS API 返回数据格式无法解析。"))?;

    if let Some(err_str) = root.get("Error").and_then(Value::as_str) {
        return Err(map_als_api_error_field(err_str, Some(&req.query)));
    }

    let global = root
        .get("global")
        .ok_or_else(|| AppError::new(ErrorCode::SourceChanged, "ALS API 响应缺少玩家档案字段。"))?;

    let display_name = str_field(global, "name").unwrap_or_else(|| req.query.clone());
    let uid = global
        .get("uid")
        .and_then(|v| {
            v.as_str()
                .map(ToString::to_string)
                .or_else(|| v.as_u64().map(|n| n.to_string()))
        })
        .unwrap_or_else(|| req.query.clone());
    let plat = str_field(global, "platform")
        .map(|s| Platform::from_str_loose(&s))
        .unwrap_or(req.platform);
    let avatar_url = str_field(global, "avatar").filter(|s| is_allowed_media_url(s));
    let club_tag = str_field(global, "tag").filter(|s| !s.is_empty());
    let account_level = u32_field(global, "level");
    let prestige_level = u32_field(global, "levelPrestige");
    let level_progress_pct = u32_field(global, "toNextLevelPercent");

    let rank_obj = global.get("rank");
    let rank_name_raw = rank_obj.and_then(|r| str_field(r, "rankName"));
    let rank_div = rank_obj.and_then(|r| i32_field(r, "rankDiv")).unwrap_or(0);
    let ladder_raw = rank_obj
        .and_then(|r| i32_field(r, "ladderPosPlatform"))
        .unwrap_or(-1);
    let ladder_pos = if ladder_raw > 0 {
        Some(ladder_raw as u32)
    } else {
        None
    };
    let rank = rank_name_raw
        .as_deref()
        .and_then(|n| format_rank_zh(n, rank_div, ladder_raw));
    let current_rp = rank_obj.and_then(|r| u32_field(r, "rankScore"));
    let rank_img_url = rank_obj
        .and_then(|r| str_field(r, "rankImg"))
        .filter(|s| is_allowed_media_url(s));
    let rank_top_percent = rank_obj.and_then(|r| {
        r.get("ALStopPercent").and_then(|v| {
            let f = v
                .as_f64()
                .or_else(|| v.as_str().and_then(|s| s.trim().parse::<f64>().ok()))?;
            if f.is_finite() && f > 0.0 && f <= 100.0 {
                Some(format!("前 {f:.1}%"))
            } else {
                None
            }
        })
    });
    let rank_global_pos = rank_obj.and_then(|r| {
        positive_u64_field(r, "ALStopIntGlobal").or_else(|| positive_u64_field(r, "ALStopInt"))
    });
    let rank_global_percent = rank_obj.and_then(|r| {
        r.get("ALStopPercentGlobal").and_then(|v| {
            let f = v
                .as_f64()
                .or_else(|| v.as_str().and_then(|s| s.trim().parse::<f64>().ok()))?;
            if f.is_finite() && f > 0.0 && f <= 100.0 {
                Some(format!("全球前 {f:.1}%"))
            } else {
                None
            }
        })
    });

    let ban_status = global.get("bans").map(|b| {
        let is_active = b
            .get("isActive")
            .and_then(|v| v.as_bool().or_else(|| v.as_i64().map(|n| n > 0)))
            .unwrap_or(false);
        let remaining_seconds = b
            .get("remainingSeconds")
            .and_then(|v| {
                v.as_u64()
                    .or_else(|| v.as_i64().and_then(|n| u64::try_from(n).ok()))
            })
            .unwrap_or(0);
        let last_ban_reason = str_field(b, "last_banReason")
            .or_else(|| str_field(b, "lastBanReason"))
            .filter(|s| !s.eq_ignore_ascii_case("none") && !s.eq_ignore_ascii_case("null"));
        BanStatus {
            is_active,
            remaining_seconds,
            last_ban_reason,
        }
    });

    let account_badges = global
        .get("badges")
        .map(|v| parse_badge_array(v, false))
        .unwrap_or_default();

    let (season, split) = rank_obj
        .and_then(|r| str_field(r, "rankedSeason"))
        .map(|s| parse_ranked_season_code(&s))
        .unwrap_or((None, None));

    // Realtime status
    let realtime = root.get("realtime").map(|rt| {
        let is_online = rt.get("isOnline").and_then(Value::as_i64).unwrap_or(0) > 0;
        let is_in_game = rt.get("isInGame").and_then(Value::as_i64).unwrap_or(0) > 0;
        let party_full = rt.get("partyFull").and_then(Value::as_i64).unwrap_or(0) > 0;
        let raw_state = str_field(rt, "currentStateAsText").unwrap_or_else(|| "Offline".into());
        RealtimePresence {
            is_online,
            is_in_game,
            state_text: translate_presence(&raw_state),
            party_full,
        }
    });

    // Selected legend + banner/icon + cosmetics + equipped trackers
    let selected = root.pointer("/legends/selected");
    let current_legend = selected
        .and_then(|s| str_field(s, "LegendName"))
        .or_else(|| {
            root.pointer("/realtime/selectedLegend")
                .and_then(Value::as_str)
                .map(ToString::to_string)
        });
    let legend_banner_url = selected
        .and_then(|s| s.pointer("/ImgAssets/banner"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| is_allowed_media_url(s))
        .map(ToString::to_string);
    let legend_icon_url = selected
        .and_then(|s| s.pointer("/ImgAssets/icon"))
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| is_allowed_media_url(s))
        .map(ToString::to_string);

    let cosmetics = selected
        .and_then(|s| s.get("gameInfo"))
        .map(|gi| LegendCosmetics {
            skin: non_null_str_field(gi, "skin"),
            skin_rarity: non_null_rarity_field(gi, "skinRarity"),
            frame: non_null_str_field(gi, "frame"),
            frame_rarity: non_null_rarity_field(gi, "frameRarity"),
            pose: non_null_str_field(gi, "pose"),
            pose_rarity: non_null_rarity_field(gi, "poseRarity"),
            intro: non_null_str_field(gi, "intro"),
        });

    let legend_badges = selected
        .and_then(|s| s.pointer("/gameInfo/badges"))
        .map(|v| parse_badge_array(v, true))
        .unwrap_or_default();

    let equipped_trackers = selected
        .and_then(|s| s.get("data"))
        .map(parse_tracker_array)
        .unwrap_or_default();

    // All legends gallery (only legends that actually have tracked stats or images, sorted by data count)
    let mut all_legends: Vec<LegendSummaryCard> = root
        .pointer("/legends/all")
        .and_then(Value::as_object)
        .map(|map| {
            map.iter()
                .filter(|(k, _)| *k != "Global")
                .filter_map(|(name, val)| {
                    let trackers = val.get("data").map(parse_tracker_array).unwrap_or_default();
                    if trackers.is_empty() {
                        return None;
                    }
                    let icon_url = val
                        .pointer("/ImgAssets/icon")
                        .and_then(Value::as_str)
                        .map(str::trim)
                        .filter(|s| is_allowed_media_url(s))
                        .map(ToString::to_string);
                    let banner_url = val
                        .pointer("/ImgAssets/banner")
                        .and_then(Value::as_str)
                        .map(str::trim)
                        .filter(|s| is_allowed_media_url(s))
                        .map(ToString::to_string);
                    Some(LegendSummaryCard {
                        name: name.clone(),
                        icon_url,
                        banner_url,
                        trackers,
                    })
                })
                .collect()
        })
        .unwrap_or_default();

    all_legends.sort_by_cached_key(|card| {
        (
            Reverse(primary_legend_score(card)),
            Reverse(card.trackers.len()),
            card.name.clone(),
        )
    });

    // Career totals
    let career_totals = root.get("total").map(|t| {
        let kills = preferred_total_fields(t, &["kills", "specialEvent_kills"], &["career_kills"]);
        let damage =
            preferred_total_fields(t, &["damage", "specialEvent_damage"], &["career_damage"]);
        let wins = preferred_total_fields(t, &["wins", "specialEvent_wins"], &["career_wins"]);
        let games_played = preferred_total_fields(t, &["games_played"], &["career_games_played"]);
        let headshots = preferred_total_fields(t, &["headshots"], &["career_headshots"]);
        let revives = preferred_total_fields(t, &["career_revives"], &["revives"]);
        let executions = preferred_total_fields(t, &["executions"], &["finishers"]);
        let shield_damage = sum_total_fields(t, &["shield_damage"]);
        let kd = t
            .pointer("/kd/value")
            .and_then(|v| {
                v.as_str().map(|s| s.trim().to_string()).or_else(|| {
                    v.as_f64()
                        .filter(|f| f.is_finite())
                        .map(|f| format!("{f:.2}"))
                })
            })
            .filter(|s| !s.is_empty() && s != "-1" && !s.starts_with('-'));
        CareerTotals {
            kills,
            damage,
            wins,
            games_played,
            headshots,
            revives,
            executions,
            shield_damage,
            kd,
        }
    });

    let metrics = compute_window_metrics(&[], current_rp, Some(DEFAULT_RECENT_WINDOW));
    let metrics_all = compute_window_metrics(&[], current_rp, None);

    let profile_url = format!(
        "https://apexlegendsstatus.com/profile/uid/{}/{uid}#S-match-history",
        plat.as_str()
    );
    let evidence = vec![EvidenceItem {
        module: "profile".into(),
        source: SourceId::ApexLegendsStatus,
        source_label: "Apex Legends Status 官方 API".into(),
        source_url: Some(profile_url),
        fetched_at_utc: Some(fetched_at_utc.to_string()),
        observed_date_beijing: None,
        cached_at_utc: None,
        acquisition: "live_als_api".into(),
        stale: false,
    }];

    Ok(Snapshot {
        schema_version: SCHEMA_VERSION,
        request_id: req.request_id.clone(),
        namespace: DataNamespace::Live,
        player: PlayerRef {
            source: SourceId::ApexLegendsStatus,
            platform: plat,
            profile_key: uid.clone(),
            display_name,
            verified_uid: Some(uid),
        },
        season,
        split,
        rank,
        current_rp,
        current_legend,
        avatar_url,
        club_tag,
        rank_img_url,
        rank_top_percent,
        rank_global_pos,
        rank_global_percent,
        ladder_pos,
        legend_banner_url,
        legend_icon_url,
        account_level,
        prestige_level,
        level_progress_pct,
        realtime,
        ban_status,
        cosmetics,
        account_badges,
        legend_badges,
        equipped_trackers,
        all_legends,
        career_totals,
        ranked_overview: None,
        grind_sessions: Vec::new(),
        ranked_legends: Vec::new(),
        party_breakdown: Vec::new(),
        split_finishes: Vec::new(),
        live_squad: None,
        observed_teammates: Vec::new(),
        apex_ranked_slug: None,
        history: History::Unavailable {
            reason_code: HistoryUnavailableReason::Unsupported,
            message: "已通过官方 API 读取完整实时档案与全英雄追踪器；标准 API 权限不含逐局历史接口，可从“猎杀排行榜”查看榜内玩家实时对局，或点击“粘贴导入”补录个人单局排位。"
                .into(),
        },
        squad_status: SquadStatus::Unavailable,
        metrics,
        metrics_all,
        evidence,
        warnings: Vec::new(),
    })
}

pub async fn fetch_all_rotations_api(
    transport: &dyn HttpTransport,
    api_key: &str,
) -> Result<Vec<MapRotationSnapshot>, AppError> {
    let url = format!("{ALS_API_HOST}/maprotation?version=2");
    let resp = transport.get_with_auth(&url, Some(api_key)).await?;
    map_als_http_status(resp.status, resp.retry_after_s, "官方地图轮换")?;
    parse_maprotation_v2_json(&resp.body, Utc::now())
}

pub fn parse_maprotation_v2_json(
    body: &str,
    now_utc: chrono::DateTime<Utc>,
) -> Result<Vec<MapRotationSnapshot>, AppError> {
    let root: Value = serde_json::from_str(body)
        .map_err(|_| AppError::new(ErrorCode::SourceChanged, "地图轮换 JSON 解析失败。"))?;
    if let Some(err_str) = root.get("Error").and_then(Value::as_str) {
        return Err(map_als_api_error_field(err_str, None));
    }
    let fetched_at_utc = now_utc.to_rfc3339();

    let mapping = [
        ("ranked", RotationMode::BrRanked),
        ("battle_royale", RotationMode::BrPubs),
        ("ltm", RotationMode::Ltm),
        ("wildcard", RotationMode::Wildcard),
    ];

    let mut out = Vec::new();
    for (json_key, mode) in mapping {
        let Some(section) = root.get(json_key) else {
            continue;
        };
        let cur = section.get("current");
        let nxt = section.get("next");

        let current_map = cur.and_then(|c| str_field(c, "map"));
        let event_name = cur.and_then(|c| str_field(c, "eventName"));
        let asset_url = cur
            .and_then(|c| str_field(c, "asset"))
            .filter(|s| is_allowed_media_url(s));
        let next_map = nxt.and_then(|n| str_field(n, "map"));
        let next_asset_url = nxt
            .and_then(|n| str_field(n, "asset"))
            .filter(|s| is_allowed_media_url(s));

        let start_dt = cur
            .and_then(|c| c.get("start").and_then(Value::as_i64))
            .and_then(|ts| Utc.timestamp_opt(ts, 0).single());
        let end_dt = cur
            .and_then(|c| c.get("end").and_then(Value::as_i64))
            .and_then(|ts| Utc.timestamp_opt(ts, 0).single());

        let (status, stale, message) = match (&current_map, end_dt) {
            (None, _) => (
                RotationStatus::Unavailable,
                false,
                Some("来源未返回当前地图。".into()),
            ),
            (Some(_), None) => (
                RotationStatus::Active,
                false,
                Some("来源未提供 UTC 结束时间。".into()),
            ),
            (Some(_), Some(end)) if now_utc >= end => (
                RotationStatus::Expired,
                true,
                Some("已到达切换时间，等待来源更新。".into()),
            ),
            _ => (RotationStatus::Active, false, None),
        };

        out.push(MapRotationSnapshot {
            mode,
            status,
            current_map,
            event_name,
            asset_url,
            next_map,
            next_asset_url,
            start_utc: start_dt.map(|d| d.to_rfc3339()),
            end_utc: end_dt.map(|d| d.to_rfc3339()),
            source: SourceId::ApexLegendsStatus,
            source_label: "ALS 官方 API".into(),
            source_url: "https://apexlegendsstatus.com/current-map".into(),
            fetched_at_utc: fetched_at_utc.clone(),
            stale,
            message,
        });
    }
    Ok(out)
}

pub async fn fetch_predator_cap(
    transport: &dyn HttpTransport,
    api_key: &str,
) -> Result<PredatorCapSnapshot, AppError> {
    let url = format!("{ALS_API_HOST}/predator");
    let resp = transport.get_with_auth(&url, Some(api_key)).await?;
    map_als_http_status(resp.status, resp.retry_after_s, "猎杀门槛")?;
    parse_predator_cap_json(&resp.body, &Utc::now().to_rfc3339())
}

pub fn parse_predator_cap_json(
    body: &str,
    fetched_at_utc: &str,
) -> Result<PredatorCapSnapshot, AppError> {
    let root: Value = serde_json::from_str(body)
        .map_err(|_| AppError::new(ErrorCode::SourceChanged, "猎杀门槛 JSON 解析失败。"))?;
    if let Some(err_str) = root.get("Error").and_then(Value::as_str) {
        return Err(map_als_api_error_field(err_str, None));
    }
    let rp = root
        .get("RP")
        .ok_or_else(|| AppError::new(ErrorCode::SourceChanged, "猎杀门槛缺少 RP 字段。"))?;

    let parse_plat = |key: &str, plat: Platform| -> PlatformPredatorCap {
        let obj = rp.get(key);
        let cutoff_rp = obj.and_then(|o| u32_field(o, "val")).unwrap_or(0);
        let found_rank = obj.and_then(|o| i32_field(o, "foundRank")).unwrap_or(-1);
        let gatekeeper_uid = obj
            .and_then(|o| str_field(o, "uid"))
            .filter(|s| s != "-1" && s.chars().all(|c| c.is_ascii_digit()));
        let total = obj
            .and_then(|o| u32_field(o, "totalMastersAndPreds"))
            .unwrap_or(0);
        let updated_at_utc = obj
            .and_then(|o| o.get("updateTimestamp").and_then(Value::as_i64))
            .and_then(|ts| Utc.timestamp_opt(ts, 0).single())
            .map(|dt| dt.to_rfc3339());
        PlatformPredatorCap {
            platform: plat,
            cutoff_rp,
            found_rank,
            gatekeeper_uid,
            total_masters_and_preds: total,
            updated_at_utc,
        }
    };

    Ok(PredatorCapSnapshot {
        pc: parse_plat("PC", Platform::Pc),
        ps4: parse_plat("PS4", Platform::Ps4),
        x1: parse_plat("X1", Platform::X1),
        switch: parse_plat("SWITCH", Platform::Switch),
        fetched_at_utc: fetched_at_utc.to_string(),
        source_label: "ALS 官方 API".into(),
    })
}

pub async fn fetch_server_status(
    transport: &dyn HttpTransport,
    api_key: &str,
) -> Result<ServerStatusSnapshot, AppError> {
    let url = format!("{ALS_API_HOST}/servers");
    let resp = transport.get_with_auth(&url, Some(api_key)).await?;
    map_als_http_status(resp.status, resp.retry_after_s, "服务器状态")?;
    parse_servers_json(&resp.body, &Utc::now().to_rfc3339())
}

pub fn parse_servers_json(
    body: &str,
    fetched_at_utc: &str,
) -> Result<ServerStatusSnapshot, AppError> {
    let root: Value = serde_json::from_str(body)
        .map_err(|_| AppError::new(ErrorCode::SourceChanged, "服务器状态 JSON 解析失败。"))?;
    if let Some(err_str) = root.get("Error").and_then(Value::as_str) {
        return Err(map_als_api_error_field(err_str, None));
    }

    let group_specs = [
        ("Origin_login", "Origin 登录"),
        ("EA_novafusion", "EA Novafusion"),
        ("EA_accounts", "EA 账号服务"),
        ("ApexOauth_Crossplay", "Apex 跨平台联机"),
        ("otherPlatforms", "主机网络"),
    ];

    fn region_order(name: &str) -> (usize, &str) {
        let idx = match name {
            "Asia" => 0,
            "EU-West" => 1,
            "EU-East" => 2,
            "US-West" => 3,
            "US-Central" => 4,
            "US-East" => 5,
            "SouthAmerica" => 6,
            "Playstation-Network" => 7,
            "Xbox-Live" => 8,
            _ => 100,
        };
        (idx, name)
    }

    let mut groups = Vec::new();
    for (json_key, display_name) in group_specs {
        let Some(obj) = root.get(json_key).and_then(Value::as_object) else {
            continue;
        };
        let mut regions: Vec<ServerRegionStatus> = obj
            .iter()
            .filter_map(|(region, val)| {
                let r_obj = val.as_object()?;
                let status = r_obj
                    .get("Status")
                    .and_then(Value::as_str)
                    .map(str::trim)
                    .filter(|s| !s.is_empty())
                    .unwrap_or("UNKNOWN")
                    .to_string();
                let response_ms = r_obj
                    .get("ResponseTime")
                    .and_then(|v| {
                        v.as_i64()
                            .or_else(|| {
                                v.as_f64()
                                    .filter(|f| f.is_finite())
                                    .map(|f| f.round() as i64)
                            })
                            .or_else(|| v.as_str().and_then(|s| s.trim().parse::<i64>().ok()))
                    })
                    .and_then(|n| i32::try_from(n).ok())
                    .unwrap_or(-1);
                Some(ServerRegionStatus {
                    region: region.clone(),
                    status,
                    response_ms,
                })
            })
            .collect();
        regions.sort_by(|a, b| region_order(&a.region).cmp(&region_order(&b.region)));
        if !regions.is_empty() {
            groups.push(ServerGroupStatus {
                group_name: display_name.to_string(),
                regions,
            });
        }
    }

    if groups.is_empty() {
        return Err(AppError::new(
            ErrorCode::SourceChanged,
            "服务器状态响应缺少有效的服务分组字段。",
        ));
    }

    Ok(ServerStatusSnapshot {
        groups,
        fetched_at_utc: fetched_at_utc.to_string(),
    })
}

fn parse_badge_array(val: &Value, dedup: bool) -> Vec<BadgeItem> {
    let Some(arr) = val.as_array() else {
        return Vec::new();
    };
    let mut seen: HashSet<(String, i64)> = HashSet::new();
    let mut out = Vec::new();
    for item in arr {
        let Some(name) = str_field(item, "name").filter(|s| !s.eq_ignore_ascii_case("null")) else {
            continue;
        };
        let value = item
            .get("value")
            .and_then(|v| {
                v.as_i64()
                    .or_else(|| v.as_str().and_then(|s| s.trim().parse::<i64>().ok()))
            })
            .unwrap_or(0);
        if dedup && !seen.insert((name.clone(), value)) {
            continue;
        }
        let category = str_field(item, "category").filter(|s| !s.eq_ignore_ascii_case("null"));
        out.push(BadgeItem {
            name,
            value,
            category,
        });
    }
    out
}

fn parse_tracker_array(val: &Value) -> Vec<EquippedTracker> {
    val.as_array()
        .map(|arr| {
            arr.iter()
                .filter_map(|item| {
                    let label = str_field(item, "name")?;
                    let value_num = item.get("value").and_then(|v| {
                        v.as_u64()
                            .map(crate::metrics::format_thousands)
                            .or_else(|| v.as_str().map(ToString::to_string))
                    })?;
                    let top_percent = item
                        .pointer("/rank/topPercent")
                        .and_then(Value::as_f64)
                        .filter(|f| f.is_finite())
                        .map(|f| format!("前 {f:.1}%"));
                    let rank_pos = item.pointer("/rank/rankPos").and_then(Value::as_u64);
                    Some(EquippedTracker {
                        label,
                        value: value_num,
                        top_percent,
                        rank_pos,
                    })
                })
                .collect()
        })
        .unwrap_or_default()
}

fn map_als_api_error_field(err_str: &str, player_query: Option<&str>) -> AppError {
    let low = err_str.to_ascii_lowercase();
    if low.contains("rate limit")
        || low.contains("slow down")
        || low.contains("too many request")
        || (low.contains("rate") && !low.contains("not found"))
    {
        AppError::rate_limited("API 触发限流，请几秒后重试。", Some(5))
    } else if low.contains("api key") || low.contains("unauthorized") || low.contains("forbidden") {
        AppError::new(
            ErrorCode::VerificationRequired,
            "本机 API Key 鉴权失败，请在“设置”中重新配置有效 Key。",
        )
    } else if let Some(query) = player_query.filter(|_| {
        low.contains("not found") || low.contains("player") || low.contains("unable to find")
    }) {
        AppError::not_found(format!(
            "未找到玩家“{query}”：请确认 EA ID、平台或尝试使用数字 UID 查询。"
        ))
    } else if low.contains("not found") {
        AppError::not_found("ALS API 未找到目标数据，请确认输入参数后重试。")
    } else if low.contains("key") || low.contains("auth") {
        AppError::new(
            ErrorCode::VerificationRequired,
            "本机 API Key 鉴权失败，请在“设置”中重新配置有效 Key。",
        )
    } else {
        AppError::new(
            ErrorCode::SourceChanged,
            "ALS API 返回异常错误响应，请稍后重试或核对本机 API Key。",
        )
    }
}

fn parse_u64_commas(raw: &str) -> Option<u64> {
    let mut acc: u64 = 0;
    let mut has_digit = false;
    for b in raw.trim().bytes() {
        if b == b',' {
            continue;
        }
        if !b.is_ascii_digit() {
            return None;
        }
        has_digit = true;
        acc = acc.checked_mul(10)?.checked_add(u64::from(b - b'0'))?;
    }
    has_digit.then_some(acc)
}

fn primary_legend_score(card: &LegendSummaryCard) -> u64 {
    card.trackers
        .iter()
        .filter_map(|t| parse_u64_commas(&t.value))
        .max()
        .unwrap_or(0)
}

fn sum_total_fields(total_obj: &Value, keys: &[&str]) -> Option<u64> {
    let mut sum = 0u64;
    let mut found = false;
    for k in keys {
        if let Some(v) = total_obj.get(*k).and_then(|o| {
            o.get("value")
                .and_then(|v| v.as_u64().or_else(|| v.as_str().and_then(parse_u64_commas)))
        }) {
            sum = sum.saturating_add(v);
            found = true;
        }
    }
    if found {
        Some(sum)
    } else {
        None
    }
}

fn preferred_total_fields(total_obj: &Value, primary: &[&str], fallback: &[&str]) -> Option<u64> {
    let p = sum_total_fields(total_obj, primary);
    if p.is_some_and(|v| v > 0) {
        return p;
    }
    sum_total_fields(total_obj, fallback).or(p)
}

fn parse_ranked_season_code(code: &str) -> (Option<u32>, Option<u32>) {
    // e.g. "br_ranked_s31_s2"
    let mut season = None;
    let mut split = None;
    for p in code.split('_') {
        if let Some(rest) = p.strip_prefix('s') {
            if let Ok(n) = rest.parse::<u32>() {
                if season.is_none() {
                    season = Some(n);
                } else if split.is_none() {
                    split = Some(n);
                    break;
                }
            }
        }
    }
    (season, split)
}

fn translate_presence(raw: &str) -> String {
    let low = raw.trim().to_ascii_lowercase();
    if low == "offline" {
        "离线".into()
    } else if low.contains("in a match") || low.contains("in match") {
        format!("游戏中 · {}", raw.trim())
    } else if low.contains("in lobby") {
        "大厅中".into()
    } else if low.contains("online") {
        "在线".into()
    } else {
        raw.trim().to_string()
    }
}

fn str_field(obj: &Value, key: &str) -> Option<String> {
    obj.get(key)
        .and_then(Value::as_str)
        .map(str::trim)
        .filter(|s| !s.is_empty())
        .map(ToString::to_string)
}

fn non_null_str_field(obj: &Value, key: &str) -> Option<String> {
    str_field(obj, key).filter(|s| !s.eq_ignore_ascii_case("null"))
}

fn non_null_rarity_field(obj: &Value, key: &str) -> Option<String> {
    str_field(obj, key)
        .filter(|s| !s.eq_ignore_ascii_case("null") && !s.eq_ignore_ascii_case("none"))
}

fn positive_u64_field(obj: &Value, key: &str) -> Option<u64> {
    obj.get(key).and_then(|v| {
        v.as_i64()
            .filter(|&n| n > 0)
            .map(|n| n as u64)
            .or_else(|| v.as_u64().filter(|&n| n > 0))
            .or_else(|| {
                v.as_str()
                    .and_then(|s| s.trim().parse::<u64>().ok())
                    .filter(|&n| n > 0)
            })
    })
}

fn u32_field(obj: &Value, key: &str) -> Option<u32> {
    obj.get(key)
        .and_then(Value::as_u64)
        .and_then(|v| u32::try_from(v).ok())
}

fn i32_field(obj: &Value, key: &str) -> Option<i32> {
    obj.get(key)
        .and_then(Value::as_i64)
        .and_then(|v| i32::try_from(v).ok())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::DataMode;

    #[test]
    fn parses_bridge_json_rich_fields_badges_bans_cosmetics_and_career_totals() {
        let body = r#"{
            "global": {
                "name": "SyntheticPro",
                "uid": "100999888777",
                "platform": "PC",
                "avatar": "https://cdn.example.com/av.png",
                "tag": "APEX",
                "level": 312,
                "levelPrestige": 3,
                "toNextLevelPercent": 64,
                "bans": {
                    "isActive": true,
                    "remainingSeconds": 600,
                    "last_banReason": "COMPETITIVE_DODGE_COOLDOWN"
                },
                "badges": [
                    { "name": "Account Level", "value": 500 },
                    { "name": "null", "value": 0 },
                    { "name": "", "value": 1 },
                    { "name": "Season 20 Master", "value": 4, "category": "Account Badges" }
                ],
                "rank": {
                    "rankScore": 45120,
                    "rankName": "Apex Predator",
                    "rankDiv": 1,
                    "ladderPosPlatform": 42,
                    "rankImg": "https://api.mozambiquehe.re/assets/ranks/apexpredator1.png",
                    "rankedSeason": "br_ranked_s31_s2",
                    "ALStopPercent": 0.12,
                    "ALStopInt": 42,
                    "ALStopPercentGlobal": 0.08,
                    "ALStopIntGlobal": 99
                }
            },
            "realtime": {
                "isOnline": 1,
                "isInGame": 1,
                "partyFull": 1,
                "currentStateAsText": "In a match (10:12)"
            },
            "legends": {
                "selected": {
                    "LegendName": "Revenant",
                    "ImgAssets": {
                        "icon": "https://api.mozambiquehe.re/assets/icons/revenant.png",
                        "banner": "https://api.mozambiquehe.re/assets/banners/revenant.jpg"
                    },
                    "gameInfo": {
                        "skin": "Synthetic Shinobi",
                        "skinRarity": "Legendary",
                        "frame": "Shadow Stalker",
                        "frameRarity": "Epic",
                        "pose": "Fearless",
                        "poseRarity": "Rare",
                        "intro": "I'm not thanking you",
                        "badges": [
                            { "name": "20 Kills", "value": 20, "category": "Legend Badges" },
                            { "name": "20 Kills", "value": 20, "category": "Legend Badges" },
                            { "name": "null", "value": 0 },
                            { "name": "4K Damage", "value": 4000, "category": "Legend Badges" }
                        ]
                    },
                    "data": [
                        { "name": "BR Kills", "value": 12345, "rank": { "topPercent": 0.2, "rankPos": 88 } }
                    ]
                },
                "all": {}
            },
            "total": {
                "career_kills": { "value": 28400 },
                "damage": { "value": 9100200 },
                "career_wins": { "value": 1120 },
                "games_played": { "value": 6400 },
                "headshots": { "value": 19300 },
                "career_revives": { "value": 2410 },
                "revives": { "value": 1800 },
                "executions": { "value": 432 },
                "shield_damage": { "value": 1500000 },
                "kd": { "value": "4.43" }
            }
        }"#;

        let req = LookupRequest {
            request_id: "req-rich-1".into(),
            query: "SyntheticPro".into(),
            kind: LookupKind::EaName,
            platform: Platform::Pc,
            mode: DataMode::Live,
            refresh: true,
        };

        let snap = parse_bridge_json(body, &req, "2026-12-31T09:00:00Z").unwrap();
        assert_eq!(snap.avatar_url, None);
        assert_eq!(
            snap.rank_img_url.as_deref(),
            Some("https://api.mozambiquehe.re/assets/ranks/apexpredator1.png")
        );
        assert_eq!(
            snap.legend_icon_url.as_deref(),
            Some("https://api.mozambiquehe.re/assets/icons/revenant.png")
        );
        assert_eq!(
            snap.legend_banner_url.as_deref(),
            Some("https://api.mozambiquehe.re/assets/banners/revenant.jpg")
        );
        assert_eq!(snap.season, Some(31));
        assert_eq!(snap.split, Some(2));
        assert_eq!(snap.rank_global_pos, Some(99));
        assert_eq!(snap.rank_global_percent.as_deref(), Some("全球前 0.1%"));
        assert_eq!(snap.rank_top_percent.as_deref(), Some("前 0.1%"));

        let bans = snap.ban_status.as_ref().unwrap();
        assert!(bans.is_active);
        assert_eq!(bans.remaining_seconds, 600);
        assert_eq!(
            bans.last_ban_reason.as_deref(),
            Some("COMPETITIVE_DODGE_COOLDOWN")
        );

        assert_eq!(snap.account_badges.len(), 2);
        assert_eq!(snap.account_badges[0].name, "Account Level");
        assert_eq!(snap.account_badges[1].name, "Season 20 Master");

        assert_eq!(snap.legend_badges.len(), 2);
        assert_eq!(snap.legend_badges[0].name, "20 Kills");
        assert_eq!(snap.legend_badges[1].name, "4K Damage");

        let cos = snap.cosmetics.as_ref().unwrap();
        assert_eq!(cos.skin.as_deref(), Some("Synthetic Shinobi"));
        assert_eq!(cos.skin_rarity.as_deref(), Some("Legendary"));
        assert_eq!(cos.frame.as_deref(), Some("Shadow Stalker"));
        assert_eq!(cos.frame_rarity.as_deref(), Some("Epic"));
        assert_eq!(cos.pose.as_deref(), Some("Fearless"));
        assert_eq!(cos.pose_rarity.as_deref(), Some("Rare"));

        let totals = snap.career_totals.as_ref().unwrap();
        assert_eq!(totals.kills, Some(28400));
        assert_eq!(totals.damage, Some(9100200));
        assert_eq!(totals.wins, Some(1120));
        assert_eq!(totals.games_played, Some(6400));
        assert_eq!(totals.headshots, Some(19300));
        assert_eq!(totals.revives, Some(2410));
        assert_eq!(totals.executions, Some(432));
        assert_eq!(totals.shield_damage, Some(1500000));
        assert_eq!(totals.kd.as_deref(), Some("4.43"));
    }

    #[test]
    fn parses_servers_json_groups_and_skips_internal_self_core_test() {
        let body = r#"{
            "Origin_login": {
                "EU-West": { "Status": "UP", "HTTPCode": 200, "ResponseTime": 145 },
                "Asia": { "Status": "SLOW", "HTTPCode": 200, "ResponseTime": 388 }
            },
            "EA_novafusion": {
                "US-West": { "Status": "UP", "ResponseTime": 102 }
            },
            "EA_accounts": {
                "US-East": { "Status": "UP", "ResponseTime": 91 }
            },
            "ApexOauth_Crossplay": {
                "Asia": { "Status": "UP", "ResponseTime": 120 }
            },
            "selfCoreTest": {
                "Status-website": { "Status": "UP", "ResponseTime": 12 }
            },
            "otherPlatforms": {
                "Playstation-Network": { "Status": "UP" },
                "Xbox-Live": { "Status": "DOWN" }
            }
        }"#;

        let status = parse_servers_json(body, "2026-12-31T09:10:00Z").unwrap();
        assert_eq!(status.fetched_at_utc, "2026-12-31T09:10:00Z");
        assert_eq!(status.groups.len(), 5);
        assert_eq!(status.groups[0].group_name, "Origin 登录");
        assert_eq!(status.groups[0].regions[0].region, "Asia");
        assert_eq!(status.groups[0].regions[0].status, "SLOW");
        assert_eq!(status.groups[0].regions[0].response_ms, 388);
        assert_eq!(status.groups[0].regions[1].region, "EU-West");
        assert_eq!(status.groups[4].group_name, "主机网络");
        assert_eq!(status.groups[4].regions[0].region, "Playstation-Network");
        assert_eq!(status.groups[4].regions[0].response_ms, -1);
        assert_eq!(status.groups[4].regions[1].status, "DOWN");
        assert!(status.groups.iter().all(|g| g.group_name != "selfCoreTest"));
    }

    #[test]
    fn bridge_url_encodes_query_injection_chars_safely() {
        let req_amp = LookupRequest {
            request_id: "q1".into(),
            query: "A&B=C&platform=X1".into(),
            kind: LookupKind::EaName,
            platform: Platform::Pc,
            mode: DataMode::Live,
            refresh: false,
        };
        let url_amp = build_bridge_url(&req_amp).unwrap();
        let parsed = Url::parse(&url_amp).unwrap();
        let pairs: Vec<(String, String)> = parsed
            .query_pairs()
            .map(|(k, v)| (k.into_owned(), v.into_owned()))
            .collect();
        assert_eq!(
            pairs,
            vec![
                ("player".into(), "A&B=C&platform=X1".into()),
                ("platform".into(), "PC".into()),
            ]
        );
        assert!(url_amp.contains("player=A%26B%3DC%26platform%3DX1&platform=PC"));

        let req_plus = LookupRequest {
            request_id: "q2".into(),
            query: "A+B".into(),
            kind: LookupKind::EaName,
            platform: Platform::Ps4,
            mode: DataMode::Live,
            refresh: false,
        };
        let url_plus = build_bridge_url(&req_plus).unwrap();
        assert!(url_plus.contains("player=A%2BB&platform=PS4"));
    }

    #[test]
    fn api_json_error_fields_map_properly_across_endpoints() {
        let auth_err = r#"{"Error": "Invalid API key"}"#;
        let e1 = parse_maprotation_v2_json(auth_err, Utc::now()).unwrap_err();
        assert_eq!(e1.code, ErrorCode::VerificationRequired);
        let e2 = parse_predator_cap_json(auth_err, "2026-12-31T00:00:00Z").unwrap_err();
        assert_eq!(e2.code, ErrorCode::VerificationRequired);
        let e3 = parse_servers_json(auth_err, "2026-12-31T00:00:00Z").unwrap_err();
        assert_eq!(e3.code, ErrorCode::VerificationRequired);

        let rate_err = r#"{"Error": "Slow down, rate limit exceeded"}"#;
        let r1 = parse_predator_cap_json(rate_err, "2026-12-31T00:00:00Z").unwrap_err();
        assert_eq!(r1.code, ErrorCode::RateLimited);

        // Unknown upstream errors must NEVER echo short 12-23 char API keys verbatim.
        let secret_err = r#"{"Error": "Upstream rejection near tok1234567890abcd"}"#;
        let s1 = parse_servers_json(secret_err, "2026-12-31T00:00:00Z").unwrap_err();
        assert_eq!(s1.code, ErrorCode::SourceChanged);
        assert!(!s1.message.contains("tok1234567890abcd"));

        let req = LookupRequest {
            request_id: "err-1".into(),
            query: "KeyMaster".into(),
            kind: LookupKind::EaName,
            platform: Platform::Pc,
            mode: DataMode::Live,
            refresh: false,
        };
        let nf = parse_bridge_json(
            r#"{"Error": "Player KeyMaster not found"}"#,
            &req,
            "2026-12-31T00:00:00Z",
        )
        .unwrap_err();
        assert_eq!(nf.code, ErrorCode::NotFound);

        let key_err = parse_bridge_json(
            r#"{"Error": "Key abcd1234efgh5678 rejected"}"#,
            &req,
            "2026-12-31T00:00:00Z",
        )
        .unwrap_err();
        assert_eq!(key_err.code, ErrorCode::VerificationRequired);
        assert!(!key_err.message.contains("abcd1234efgh5678"));
    }
}
