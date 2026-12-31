use std::collections::{HashMap, HashSet};
use std::path::{Path, PathBuf};
use std::sync::Mutex;
use std::time::Duration;

use chrono::Utc;
use rusqlite::{params, params_from_iter, Connection, OptionalExtension};

use crate::domain::{
    AppSettings, CachedSnapshotSummary, ClearResult, ClearScope, DataMode, DataNamespace,
    LiveLobbiesSnapshot, LookupKind, ObservedTeammate, Platform, RecentQueryEntry, Snapshot,
    SourceId, MAX_RECENT_QUERIES, SCHEMA_VERSION,
};
use crate::error::{AppError, ErrorCode};

const DB_SCHEMA_VERSION: i32 = 4;

pub struct Store {
    conn: Mutex<Connection>,
    pub degraded_in_memory: bool,
    pub degraded_reason: Option<String>,
    pub db_path: Option<PathBuf>,
}

impl Store {
    /// Opens SQLite at the given path, runs versioned migrations inside a transaction.
    /// If the database cannot be opened or migrated, preserves the original file on disk
    /// and falls back to an in-memory SQLite instance with `degraded_in_memory = true`.
    pub fn open_or_fallback(path: PathBuf) -> Self {
        match Self::open_file(&path) {
            Ok(store) => store,
            Err(err) => {
                let mem =
                    Self::open_in_memory().expect("in-memory SQLite initialization must succeed");
                Self {
                    conn: mem.conn,
                    degraded_in_memory: true,
                    degraded_reason: Some(err.message),
                    db_path: Some(path),
                }
            }
        }
    }

    pub fn open_file(path: &Path) -> Result<Self, AppError> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|_| {
                AppError::new(
                    ErrorCode::StorageError,
                    "无法创建应用数据目录，已切换为临时内存模式。",
                )
            })?;
        }
        let conn = Connection::open(path).map_err(|_| {
            AppError::new(
                ErrorCode::StorageError,
                "无法打开本地数据库文件，原文件已保留，当前暂用内存模式。",
            )
        })?;
        let _ = conn.busy_timeout(Duration::from_secs(5));
        let _ = conn.pragma_update(None, "journal_mode", "WAL");
        let _ = conn.pragma_update(None, "synchronous", "NORMAL");
        let _ = conn.pragma_update(None, "foreign_keys", "ON");
        run_migrations(&conn)?;
        Ok(Self {
            conn: Mutex::new(conn),
            degraded_in_memory: false,
            degraded_reason: None,
            db_path: Some(path.to_path_buf()),
        })
    }

    pub fn open_in_memory() -> Result<Self, AppError> {
        let conn = Connection::open_in_memory()
            .map_err(|_| AppError::new(ErrorCode::StorageError, "初始化内存数据库失败。"))?;
        run_migrations(&conn)?;
        Ok(Self {
            conn: Mutex::new(conn),
            degraded_in_memory: false,
            degraded_reason: None,
            db_path: None,
        })
    }

    pub fn save_snapshot(&self, snapshot: &Snapshot) -> Result<(), AppError> {
        let mut conn = self
            .conn
            .lock()
            .map_err(|_| AppError::new(ErrorCode::StorageError, "本地存储锁异常。"))?;

        let now = Utc::now().to_rfc3339();
        let composite_key = snapshot.player.composite_key(snapshot.namespace);
        let payload = serde_json::to_string(snapshot).map_err(|_| {
            AppError::new(ErrorCode::StorageError, "快照序列化失败，原快照已保留。")
        })?;
        let card_count = snapshot.history.cards().len() as i64;
        let season_key = snapshot.season.map(|v| v as i64).unwrap_or(-1);
        let split_key = snapshot.split.map(|v| v as i64).unwrap_or(-1);

        let tx = conn.transaction().map_err(|_| {
            AppError::new(
                ErrorCode::StorageError,
                "无法启动本地保存事务，原数据未改动。",
            )
        })?;

        tx.execute(
            "INSERT INTO players (composite_key, namespace, source, platform, profile_key, display_name, verified_uid, updated_at_utc)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8)
             ON CONFLICT(composite_key) DO UPDATE SET
               display_name = excluded.display_name,
               verified_uid = COALESCE(excluded.verified_uid, players.verified_uid),
               updated_at_utc = excluded.updated_at_utc",
            params![
                composite_key,
                snapshot.namespace.as_str(),
                snapshot.player.source.as_str(),
                snapshot.player.platform.as_str(),
                snapshot.player.profile_key,
                snapshot.player.display_name,
                snapshot.player.verified_uid,
                now,
            ],
        )
        .map_err(|_| AppError::new(ErrorCode::StorageError, "保存玩家档案失败。"))?;

        tx.execute(
            "INSERT INTO snapshots (
                composite_key, namespace, source, platform, profile_key,
                season_key, split_key, schema_version, display_name, rank,
                current_rp, card_count, payload_json, updated_at_utc
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13, ?14)
             ON CONFLICT(composite_key, season_key, split_key) DO UPDATE SET
                schema_version = excluded.schema_version,
                display_name = excluded.display_name,
                rank = excluded.rank,
                current_rp = excluded.current_rp,
                card_count = excluded.card_count,
                payload_json = excluded.payload_json,
                updated_at_utc = excluded.updated_at_utc",
            params![
                composite_key,
                snapshot.namespace.as_str(),
                snapshot.player.source.as_str(),
                snapshot.player.platform.as_str(),
                snapshot.player.profile_key,
                season_key,
                split_key,
                i64::from(SCHEMA_VERSION),
                snapshot.player.display_name,
                snapshot.rank,
                snapshot.current_rp.map(i64::from),
                card_count,
                payload,
                now,
            ],
        )
        .map_err(|_| AppError::new(ErrorCode::StorageError, "保存快照记录失败。"))?;

        tx.commit().map_err(|_| {
            AppError::new(
                ErrorCode::StorageError,
                "提交本地保存事务失败，原快照已保留。",
            )
        })?;
        Ok(())
    }

    pub fn load_cached(
        &self,
        namespace: DataNamespace,
        source: SourceId,
        platform: Platform,
        profile_key: &str,
        season: Option<u32>,
        split: Option<u32>,
    ) -> Result<Option<Snapshot>, AppError> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| AppError::new(ErrorCode::StorageError, "本地存储锁异常。"))?;

        let composite_key = format!(
            "{}:{}:{}:{}",
            namespace.as_str(),
            source.as_str(),
            platform.as_str(),
            profile_key
        );

        let row_data: Option<(String, String)> = match (season, split) {
            (Some(s), Some(sp)) => conn
                .query_row(
                    "SELECT payload_json, updated_at_utc FROM snapshots
                     WHERE composite_key = ?1 AND season_key = ?2 AND split_key = ?3
                     ORDER BY updated_at_utc DESC LIMIT 1",
                    params![composite_key, i64::from(s), i64::from(sp)],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .optional()
                .map_err(|_| AppError::new(ErrorCode::StorageError, "读取本地缓存失败。"))?,
            _ => conn
                .query_row(
                    "SELECT payload_json, updated_at_utc FROM snapshots
                     WHERE composite_key = ?1
                     ORDER BY updated_at_utc DESC LIMIT 1",
                    params![composite_key],
                    |row| Ok((row.get(0)?, row.get(1)?)),
                )
                .optional()
                .map_err(|_| AppError::new(ErrorCode::StorageError, "读取本地缓存失败。"))?,
        };

        match row_data {
            Some((json, updated_at_utc)) => {
                let mut snap: Snapshot = serde_json::from_str(&json).map_err(|_| {
                    AppError::new(ErrorCode::StorageError, "本地缓存格式无法识别。")
                })?;
                // Namespace guard: never mix sample and live namespaces on read
                if snap.namespace != namespace {
                    return Ok(None);
                }
                for ev in &mut snap.evidence {
                    if ev.cached_at_utc.is_none() {
                        ev.cached_at_utc = Some(updated_at_utc.clone());
                    }
                }
                Ok(Some(snap))
            }
            None => Ok(None),
        }
    }

    pub fn list_cached_snapshots(&self) -> Result<Vec<CachedSnapshotSummary>, AppError> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| AppError::new(ErrorCode::StorageError, "本地存储锁异常。"))?;
        let mut stmt = conn
            .prepare(
                "SELECT composite_key, namespace, source, platform, profile_key, display_name,
                        rank, current_rp, season_key, split_key, card_count, updated_at_utc
                 FROM snapshots
                 ORDER BY updated_at_utc DESC
                 LIMIT 50",
            )
            .map_err(|_| AppError::new(ErrorCode::StorageError, "查询本地快照列表失败。"))?;

        let rows = stmt
            .query_map([], |row| {
                let ns_str: String = row.get(1)?;
                let src_str: String = row.get(2)?;
                let season_key: i64 = row.get(8)?;
                let split_key: i64 = row.get(9)?;
                let card_count: i64 = row.get(10)?;
                let current_rp: Option<i64> = row.get(7)?;
                Ok((
                    row.get::<_, String>(0)?,
                    ns_str,
                    src_str,
                    row.get::<_, String>(4)?,
                    row.get::<_, String>(5)?,
                    row.get::<_, Option<String>>(6)?,
                    current_rp,
                    season_key,
                    split_key,
                    card_count,
                    row.get::<_, String>(11)?,
                    row.get::<_, String>(3)?,
                ))
            })
            .map_err(|_| AppError::new(ErrorCode::StorageError, "读取本地快照列表失败。"))?;

        let mut list = Vec::new();
        for item in rows.flatten() {
            let Some(namespace) = DataNamespace::from_db_str(&item.1) else {
                continue;
            };
            let Some(source) = SourceId::from_db_str(&item.2) else {
                continue;
            };
            list.push(CachedSnapshotSummary {
                composite_key: item.0,
                namespace,
                source,
                platform: Platform::from_str_loose(&item.11),
                profile_key: item.3,
                display_name: item.4,
                rank: item.5,
                current_rp: item.6.and_then(|v| u32::try_from(v).ok()),
                season: if item.7 >= 0 {
                    u32::try_from(item.7).ok()
                } else {
                    None
                },
                split: if item.8 >= 0 {
                    u32::try_from(item.8).ok()
                } else {
                    None
                },
                card_count: u32::try_from(item.9).unwrap_or(0),
                updated_at_utc: item.10,
            });
        }
        Ok(list)
    }

    pub fn record_recent_query(
        &self,
        query: &str,
        kind: LookupKind,
        mode: DataMode,
        snapshot: &Snapshot,
    ) -> Result<(), AppError> {
        let mut conn = self
            .conn
            .lock()
            .map_err(|_| AppError::new(ErrorCode::StorageError, "本地存储锁异常。"))?;

        let settings = read_settings_with_conn(&conn)?;
        if !settings.record_recent_queries {
            return Ok(());
        }

        let id = snapshot.player.composite_key(snapshot.namespace);
        let now = Utc::now().to_rfc3339();
        let kind_str = serde_json::to_string(&kind).unwrap_or_else(|_| "\"ea_name\"".into());
        let mode_str = serde_json::to_string(&mode).unwrap_or_else(|_| "\"sample\"".into());

        let tx = conn
            .transaction()
            .map_err(|_| AppError::new(ErrorCode::StorageError, "保存最近搜索失败。"))?;

        tx.execute(
            "INSERT INTO recent_queries (
                id, query, kind_json, platform, mode_json, namespace, source,
                profile_key, display_name, rank, current_rp, avatar_url, last_used_utc
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
             ON CONFLICT(id) DO UPDATE SET
                query = excluded.query,
                kind_json = excluded.kind_json,
                platform = excluded.platform,
                mode_json = excluded.mode_json,
                display_name = excluded.display_name,
                rank = excluded.rank,
                current_rp = excluded.current_rp,
                avatar_url = COALESCE(excluded.avatar_url, recent_queries.avatar_url),
                last_used_utc = excluded.last_used_utc",
            params![
                id,
                query,
                kind_str,
                snapshot.player.platform.as_str(),
                mode_str,
                snapshot.namespace.as_str(),
                snapshot.player.source.as_str(),
                snapshot.player.profile_key,
                snapshot.player.display_name,
                snapshot.rank,
                snapshot.current_rp.map(i64::from),
                snapshot.avatar_url,
                now,
            ],
        )
        .map_err(|_| AppError::new(ErrorCode::StorageError, "写入最近搜索失败。"))?;

        // Enforce cap of MAX_RECENT_QUERIES (20)
        tx.execute(
            "DELETE FROM recent_queries
             WHERE id NOT IN (
                SELECT id FROM recent_queries ORDER BY last_used_utc DESC LIMIT ?1
             )",
            params![MAX_RECENT_QUERIES as i64],
        )
        .map_err(|_| AppError::new(ErrorCode::StorageError, "裁剪最近搜索失败。"))?;

        tx.commit()
            .map_err(|_| AppError::new(ErrorCode::StorageError, "提交最近搜索失败。"))?;
        Ok(())
    }

    pub fn list_recent(&self) -> Result<Vec<RecentQueryEntry>, AppError> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| AppError::new(ErrorCode::StorageError, "本地存储锁异常。"))?;
        list_recent_with_conn(&conn)
    }

    pub fn remove_recent(&self, id: &str) -> Result<Vec<RecentQueryEntry>, AppError> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| AppError::new(ErrorCode::StorageError, "本地存储锁异常。"))?;
        conn.execute("DELETE FROM recent_queries WHERE id = ?1", params![id])
            .map_err(|_| AppError::new(ErrorCode::StorageError, "删除最近记录失败。"))?;
        list_recent_with_conn(&conn)
    }

    pub fn get_settings(&self) -> Result<AppSettings, AppError> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| AppError::new(ErrorCode::StorageError, "本地存储锁异常。"))?;
        read_settings_with_conn(&conn)
    }

    pub fn update_settings(&self, settings: &AppSettings) -> Result<AppSettings, AppError> {
        let conn = self
            .conn
            .lock()
            .map_err(|_| AppError::new(ErrorCode::StorageError, "本地存储锁异常。"))?;
        let json = serde_json::to_string(settings)
            .map_err(|_| AppError::new(ErrorCode::StorageError, "序列化应用设置失败。"))?;
        conn.execute(
            "INSERT INTO settings (key, value_json) VALUES ('app_settings', ?1)
             ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json",
            params![json],
        )
        .map_err(|_| AppError::new(ErrorCode::StorageError, "保存应用设置失败。"))?;
        Ok(settings.clone())
    }

    pub fn record_observed_lobbies(&self, lobbies: &LiveLobbiesSnapshot) -> Result<(), AppError> {
        struct ObservedPair {
            player_key_lower: String,
            teammate_key_lower: String,
            teammate_name: String,
            lobby_key: String,
            last_map: Option<String>,
            last_rp: Option<i64>,
            last_ladder_pos: Option<i64>,
            last_legend: Option<String>,
        }

        let seen_utc = {
            let trimmed = lobbies.generated_at.trim();
            if trimmed.is_empty() {
                Utc::now().to_rfc3339()
            } else {
                trimmed.to_string()
            }
        };

        let mut pairs = Vec::new();
        for lobby in &lobbies.lobbies {
            let lobby_key = lobby.key.trim();
            if lobby_key.is_empty() {
                continue;
            }
            let map_opt = {
                let m = lobby.map_name.trim();
                if m.is_empty() {
                    None
                } else {
                    Some(m.to_string())
                }
            };

            let mut groups: HashMap<u32, Vec<&crate::domain::LobbyMember>> = HashMap::new();
            for member in &lobby.members {
                if let Some(group_id) = member.squad_group {
                    if !member.name.trim().is_empty() {
                        groups.entry(group_id).or_default().push(member);
                    }
                }
            }

            for members in groups.values() {
                if members.len() < 2 {
                    continue;
                }
                for a in members {
                    let a_key = a.name.trim().to_lowercase();
                    if a_key.is_empty() {
                        continue;
                    }
                    for b in members {
                        let b_name = b.name.trim();
                        let b_key = b_name.to_lowercase();
                        if b_key.is_empty() || a_key == b_key {
                            continue;
                        }
                        pairs.push(ObservedPair {
                            player_key_lower: a_key.clone(),
                            teammate_key_lower: b_key,
                            teammate_name: b_name.to_string(),
                            lobby_key: lobby_key.to_string(),
                            last_map: map_opt.clone(),
                            last_rp: (b.rp > 0).then(|| i64::from(b.rp)),
                            last_ladder_pos: b.ladder_pos.map(i64::from),
                            last_legend: b
                                .legend
                                .as_deref()
                                .map(str::trim)
                                .filter(|s| !s.is_empty())
                                .map(ToString::to_string),
                        });
                    }
                }
            }
        }

        if pairs.is_empty() {
            return Ok(());
        }

        let mut conn = self
            .conn
            .lock()
            .map_err(|_| AppError::new(ErrorCode::StorageError, "本地存储锁异常。"))?;
        let tx = conn
            .transaction()
            .map_err(|_| AppError::new(ErrorCode::StorageError, "启动同队记录写入事务失败。"))?;

        {
            let mut stmt = tx
                .prepare(
                    "INSERT INTO observed_squads (
                        platform, player_key_lower, teammate_key_lower, teammate_name,
                        times_seen, last_seen_utc, last_lobby_key, last_map,
                        last_rp, last_ladder_pos, last_legend
                     ) VALUES (?1, ?2, ?3, ?4, 1, ?5, ?6, ?7, ?8, ?9, ?10)
                     ON CONFLICT(platform, player_key_lower, teammate_key_lower) DO UPDATE SET
                        times_seen = CASE
                            WHEN excluded.last_lobby_key != observed_squads.last_lobby_key
                            THEN observed_squads.times_seen + 1
                            ELSE observed_squads.times_seen
                        END,
                        teammate_name = excluded.teammate_name,
                        last_seen_utc = excluded.last_seen_utc,
                        last_lobby_key = excluded.last_lobby_key,
                        last_map = COALESCE(excluded.last_map, observed_squads.last_map),
                        last_rp = COALESCE(excluded.last_rp, observed_squads.last_rp),
                        last_ladder_pos = excluded.last_ladder_pos,
                        last_legend = COALESCE(excluded.last_legend, observed_squads.last_legend)",
                )
                .map_err(|_| AppError::new(ErrorCode::StorageError, "准备同队记录写入失败。"))?;

            let plat_str = lobbies.platform.as_str();
            for pair in pairs {
                stmt.execute(params![
                    plat_str,
                    pair.player_key_lower,
                    pair.teammate_key_lower,
                    pair.teammate_name,
                    seen_utc,
                    pair.lobby_key,
                    pair.last_map,
                    pair.last_rp,
                    pair.last_ladder_pos,
                    pair.last_legend,
                ])
                .map_err(|_| AppError::new(ErrorCode::StorageError, "写入同队记录失败。"))?;
            }
        }

        tx.commit()
            .map_err(|_| AppError::new(ErrorCode::StorageError, "提交同队记录事务失败。"))?;
        Ok(())
    }

    pub fn load_observed_teammates(
        &self,
        platform: Platform,
        candidate_names: &[String],
        limit: usize,
    ) -> Result<Vec<ObservedTeammate>, AppError> {
        struct ObservedRow {
            teammate_key_lower: String,
            teammate_name: String,
            times_seen: i64,
            last_seen_utc: String,
            last_map: Option<String>,
            last_rp: Option<i64>,
            last_ladder_pos: Option<i64>,
            last_legend: Option<String>,
        }

        if limit == 0 {
            return Ok(Vec::new());
        }

        let mut candidate_keys: Vec<String> = Vec::new();
        let mut candidate_set: HashSet<String> = HashSet::new();
        for raw in candidate_names {
            let lower = raw.trim().to_lowercase();
            if !lower.is_empty() && candidate_set.insert(lower.clone()) {
                candidate_keys.push(lower);
            }
        }
        if candidate_keys.is_empty() {
            return Ok(Vec::new());
        }

        let conn = self
            .conn
            .lock()
            .map_err(|_| AppError::new(ErrorCode::StorageError, "本地存储锁异常。"))?;

        let placeholders = (0..candidate_keys.len())
            .map(|idx| format!("?{}", idx + 2))
            .collect::<Vec<_>>()
            .join(", ");
        let sql = format!(
            "SELECT teammate_key_lower, teammate_name, times_seen, last_seen_utc,
                    last_map, last_rp, last_ladder_pos, last_legend
             FROM observed_squads
             WHERE platform = ?1 AND player_key_lower IN ({placeholders})
             ORDER BY times_seen DESC, last_seen_utc DESC"
        );

        let mut bind_values: Vec<String> = Vec::with_capacity(candidate_keys.len() + 1);
        bind_values.push(platform.as_str().to_string());
        bind_values.extend(candidate_keys);

        let mut stmt = conn
            .prepare(&sql)
            .map_err(|_| AppError::new(ErrorCode::StorageError, "准备历史同队查询失败。"))?;
        let rows = stmt
            .query_map(params_from_iter(bind_values.iter()), |row| {
                Ok(ObservedRow {
                    teammate_key_lower: row.get(0)?,
                    teammate_name: row.get(1)?,
                    times_seen: row.get(2)?,
                    last_seen_utc: row.get(3)?,
                    last_map: row.get(4)?,
                    last_rp: row.get(5)?,
                    last_ladder_pos: row.get(6)?,
                    last_legend: row.get(7)?,
                })
            })
            .map_err(|_| AppError::new(ErrorCode::StorageError, "读取历史同队记录失败。"))?;

        let mut merged: HashMap<String, ObservedTeammate> = HashMap::new();
        for row in rows.flatten() {
            if candidate_set.contains(&row.teammate_key_lower) {
                continue;
            }
            let times_seen = u32::try_from(row.times_seen).unwrap_or(1).max(1);
            let last_rp = row.last_rp.and_then(|v| u32::try_from(v).ok());
            let last_ladder_pos = row.last_ladder_pos.and_then(|v| u32::try_from(v).ok());

            if let Some(existing) = merged.get_mut(&row.teammate_key_lower) {
                existing.times_seen = existing.times_seen.saturating_add(times_seen);
                if row.last_seen_utc > existing.last_seen_utc {
                    existing.teammate_name = row.teammate_name;
                    existing.last_seen_utc = row.last_seen_utc;
                    existing.last_map = row.last_map.or(existing.last_map.take());
                    existing.last_rp = last_rp.or(existing.last_rp);
                    existing.last_ladder_pos = last_ladder_pos;
                    existing.last_legend = row.last_legend.or(existing.last_legend.take());
                }
            } else {
                merged.insert(
                    row.teammate_key_lower,
                    ObservedTeammate {
                        teammate_name: row.teammate_name,
                        platform,
                        times_seen,
                        last_seen_utc: row.last_seen_utc,
                        last_map: row.last_map,
                        last_rp,
                        last_ladder_pos,
                        last_legend: row.last_legend,
                    },
                );
            }
        }

        let mut out: Vec<ObservedTeammate> = merged.into_values().collect();
        out.sort_by(|a, b| {
            b.times_seen
                .cmp(&a.times_seen)
                .then_with(|| b.last_seen_utc.cmp(&a.last_seen_utc))
                .then_with(|| a.teammate_name.cmp(&b.teammate_name))
        });
        out.truncate(limit);
        Ok(out)
    }

    pub fn clear_local_data(&self, scope: ClearScope) -> Result<ClearResult, AppError> {
        let mut conn = self
            .conn
            .lock()
            .map_err(|_| AppError::new(ErrorCode::StorageError, "本地存储锁异常。"))?;
        let tx = conn
            .transaction()
            .map_err(|_| AppError::new(ErrorCode::StorageError, "启动清除事务失败。"))?;

        let (deleted_recent, deleted_snapshots) = match scope {
            ClearScope::RecentQueries => {
                let r = tx
                    .execute("DELETE FROM recent_queries", [])
                    .map_err(|_| AppError::new(ErrorCode::StorageError, "清除最近搜索失败。"))?;
                (r, 0)
            }
            ClearScope::LiveCache => {
                let s = tx
                    .execute("DELETE FROM snapshots WHERE namespace = 'live'", [])
                    .map_err(|_| AppError::new(ErrorCode::StorageError, "清除在线缓存失败。"))?;
                tx.execute("DELETE FROM players WHERE namespace = 'live'", [])
                    .map_err(|_| AppError::new(ErrorCode::StorageError, "清除在线档案失败。"))?;
                tx.execute("DELETE FROM observed_squads", []).map_err(|_| {
                    AppError::new(ErrorCode::StorageError, "清除历史同队记忆失败。")
                })?;
                (0, s)
            }
            ClearScope::ManualImports => {
                let s = tx
                    .execute(
                        "DELETE FROM snapshots WHERE namespace = 'manual_import'",
                        [],
                    )
                    .map_err(|_| AppError::new(ErrorCode::StorageError, "清除手动导入失败。"))?;
                tx.execute("DELETE FROM players WHERE namespace = 'manual_import'", [])
                    .map_err(|_| AppError::new(ErrorCode::StorageError, "清除导入档案失败。"))?;
                let r = tx
                    .execute(
                        "DELETE FROM recent_queries WHERE namespace = 'manual_import'",
                        [],
                    )
                    .map_err(|_| {
                        AppError::new(ErrorCode::StorageError, "清除导入搜索记录失败。")
                    })?;
                (r, s)
            }
            ClearScope::All => {
                let r = tx
                    .execute("DELETE FROM recent_queries", [])
                    .map_err(|_| AppError::new(ErrorCode::StorageError, "清除最近搜索失败。"))?;
                let s = tx
                    .execute("DELETE FROM snapshots", [])
                    .map_err(|_| AppError::new(ErrorCode::StorageError, "清除本地快照失败。"))?;
                tx.execute("DELETE FROM players", [])
                    .map_err(|_| AppError::new(ErrorCode::StorageError, "清除玩家档案失败。"))?;
                tx.execute("DELETE FROM observed_squads", []).map_err(|_| {
                    AppError::new(ErrorCode::StorageError, "清除历史同队记忆失败。")
                })?;
                (r, s)
            }
        };

        tx.commit()
            .map_err(|_| AppError::new(ErrorCode::StorageError, "提交清除事务失败。"))?;

        Ok(ClearResult {
            deleted_recent,
            deleted_snapshots,
        })
    }
}

fn read_settings_with_conn(conn: &Connection) -> Result<AppSettings, AppError> {
    let raw: Option<String> = conn
        .query_row(
            "SELECT value_json FROM settings WHERE key = 'app_settings'",
            [],
            |row| row.get(0),
        )
        .optional()
        .map_err(|_| AppError::new(ErrorCode::StorageError, "读取应用设置失败。"))?;

    match raw {
        Some(json) => Ok(serde_json::from_str(&json).unwrap_or_default()),
        None => Ok(AppSettings::default()),
    }
}

fn list_recent_with_conn(conn: &Connection) -> Result<Vec<RecentQueryEntry>, AppError> {
    let mut stmt = conn
        .prepare(
            "SELECT id, query, kind_json, mode_json, namespace, source,
                    profile_key, display_name, rank, current_rp, last_used_utc,
                    platform, avatar_url
             FROM recent_queries
             ORDER BY last_used_utc DESC
             LIMIT ?1",
        )
        .map_err(|_| AppError::new(ErrorCode::StorageError, "读取最近搜索失败。"))?;

    let rows = stmt
        .query_map(params![MAX_RECENT_QUERIES as i64], |row| {
            Ok((
                row.get::<_, String>(0)?,
                row.get::<_, String>(1)?,
                row.get::<_, String>(2)?,
                row.get::<_, String>(3)?,
                row.get::<_, String>(4)?,
                row.get::<_, String>(5)?,
                row.get::<_, String>(6)?,
                row.get::<_, String>(7)?,
                row.get::<_, Option<String>>(8)?,
                row.get::<_, Option<i64>>(9)?,
                row.get::<_, String>(10)?,
                row.get::<_, String>(11)?,
                row.get::<_, Option<String>>(12)?,
            ))
        })
        .map_err(|_| AppError::new(ErrorCode::StorageError, "读取最近搜索列表失败。"))?;

    let mut list = Vec::new();
    for item in rows.flatten() {
        let kind: LookupKind = serde_json::from_str(&item.2).unwrap_or(LookupKind::EaName);
        let mode: DataMode = serde_json::from_str(&item.3).unwrap_or(DataMode::Live);
        let Some(namespace) = DataNamespace::from_db_str(&item.4) else {
            continue;
        };
        let Some(source) = SourceId::from_db_str(&item.5) else {
            continue;
        };
        list.push(RecentQueryEntry {
            id: item.0,
            query: item.1,
            kind,
            platform: Platform::from_str_loose(&item.11),
            mode,
            namespace,
            source,
            profile_key: item.6,
            display_name: item.7,
            rank: item.8,
            current_rp: item.9.and_then(|v| u32::try_from(v).ok()),
            avatar_url: item.12,
            last_used_utc: item.10,
        });
    }
    Ok(list)
}

fn run_migrations(conn: &Connection) -> Result<(), AppError> {
    let current_ver: i32 = conn
        .pragma_query_value(None, "user_version", |row| row.get(0))
        .map_err(|_| AppError::new(ErrorCode::StorageError, "无法读取数据库版本。"))?;

    if current_ver > DB_SCHEMA_VERSION {
        return Err(AppError::new(
            ErrorCode::StorageError,
            "本地数据库版本高于当前程序支持版本，原文件已保留，暂切换为内存模式。",
        ));
    }

    let mut ver = current_ver;
    if ver < 1 {
        conn.execute_batch(
            "BEGIN IMMEDIATE;
             CREATE TABLE IF NOT EXISTS players (
                composite_key TEXT PRIMARY KEY,
                namespace TEXT NOT NULL,
                source TEXT NOT NULL,
                platform TEXT NOT NULL,
                profile_key TEXT NOT NULL,
                display_name TEXT NOT NULL,
                verified_uid TEXT,
                updated_at_utc TEXT NOT NULL
             );
             CREATE TABLE IF NOT EXISTS snapshots (
                composite_key TEXT NOT NULL,
                namespace TEXT NOT NULL,
                source TEXT NOT NULL,
                platform TEXT NOT NULL,
                profile_key TEXT NOT NULL,
                season_key INTEGER NOT NULL,
                split_key INTEGER NOT NULL,
                schema_version INTEGER NOT NULL,
                display_name TEXT NOT NULL,
                rank TEXT,
                current_rp INTEGER,
                card_count INTEGER NOT NULL,
                payload_json TEXT NOT NULL,
                updated_at_utc TEXT NOT NULL,
                PRIMARY KEY (composite_key, season_key, split_key)
             );
             CREATE TABLE IF NOT EXISTS recent_queries (
                id TEXT PRIMARY KEY,
                query TEXT NOT NULL,
                kind_json TEXT NOT NULL,
                platform TEXT NOT NULL,
                mode_json TEXT NOT NULL,
                namespace TEXT NOT NULL,
                source TEXT NOT NULL,
                profile_key TEXT NOT NULL,
                display_name TEXT NOT NULL,
                rank TEXT,
                current_rp INTEGER,
                avatar_url TEXT,
                last_used_utc TEXT NOT NULL
             );
             CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value_json TEXT NOT NULL
             );
             CREATE TABLE IF NOT EXISTS observed_squads (
                platform TEXT NOT NULL,
                player_key_lower TEXT NOT NULL,
                teammate_key_lower TEXT NOT NULL,
                teammate_name TEXT NOT NULL,
                times_seen INTEGER NOT NULL DEFAULT 1,
                last_seen_utc TEXT NOT NULL,
                last_lobby_key TEXT NOT NULL,
                last_map TEXT,
                last_rp INTEGER,
                last_ladder_pos INTEGER,
                last_legend TEXT,
                PRIMARY KEY (platform, player_key_lower, teammate_key_lower)
             );
             CREATE INDEX IF NOT EXISTS idx_observed_squads_lookup
                ON observed_squads (platform, player_key_lower, times_seen DESC, last_seen_utc DESC);
             CREATE INDEX IF NOT EXISTS idx_snapshots_composite_updated
                ON snapshots (composite_key, updated_at_utc DESC);
             CREATE INDEX IF NOT EXISTS idx_snapshots_updated
                ON snapshots (updated_at_utc DESC);
             CREATE INDEX IF NOT EXISTS idx_snapshots_namespace
                ON snapshots (namespace);
             CREATE INDEX IF NOT EXISTS idx_recent_queries_last_used
                ON recent_queries (last_used_utc DESC);
             PRAGMA user_version = 4;
             COMMIT;",
        )
        .map_err(|_| {
            let _ = conn.execute_batch("ROLLBACK;");
            AppError::new(
                ErrorCode::StorageError,
                "数据库结构初始化失败，原文件已保留。",
            )
        })?;
        ver = 4;
    }
    if ver == 1 {
        conn.execute_batch(
            "BEGIN IMMEDIATE;
             ALTER TABLE recent_queries ADD COLUMN avatar_url TEXT;
             PRAGMA user_version = 2;
             COMMIT;",
        )
        .map_err(|_| {
            let _ = conn.execute_batch("ROLLBACK;");
            AppError::new(
                ErrorCode::StorageError,
                "数据库结构升级至 v2 失败，原文件已保留。",
            )
        })?;
        ver = 2;
    }
    if ver == 2 {
        conn.execute_batch(
            "BEGIN IMMEDIATE;
             CREATE TABLE IF NOT EXISTS observed_squads (
                platform TEXT NOT NULL,
                player_key_lower TEXT NOT NULL,
                teammate_key_lower TEXT NOT NULL,
                teammate_name TEXT NOT NULL,
                times_seen INTEGER NOT NULL DEFAULT 1,
                last_seen_utc TEXT NOT NULL,
                last_lobby_key TEXT NOT NULL,
                last_map TEXT,
                last_rp INTEGER,
                last_ladder_pos INTEGER,
                last_legend TEXT,
                PRIMARY KEY (platform, player_key_lower, teammate_key_lower)
             );
             CREATE INDEX IF NOT EXISTS idx_observed_squads_lookup
                ON observed_squads (platform, player_key_lower, times_seen DESC, last_seen_utc DESC);
             PRAGMA user_version = 3;
             COMMIT;",
        )
        .map_err(|_| {
            let _ = conn.execute_batch("ROLLBACK;");
            AppError::new(
                ErrorCode::StorageError,
                "数据库结构升级至 v3 失败，原文件已保留。",
            )
        })?;
        ver = 3;
    }
    if ver == 3 {
        conn.execute_batch(
            "BEGIN IMMEDIATE;
             CREATE INDEX IF NOT EXISTS idx_snapshots_composite_updated
                ON snapshots (composite_key, updated_at_utc DESC);
             CREATE INDEX IF NOT EXISTS idx_snapshots_updated
                ON snapshots (updated_at_utc DESC);
             CREATE INDEX IF NOT EXISTS idx_snapshots_namespace
                ON snapshots (namespace);
             CREATE INDEX IF NOT EXISTS idx_recent_queries_last_used
                ON recent_queries (last_used_utc DESC);
             PRAGMA user_version = 4;
             COMMIT;",
        )
        .map_err(|_| {
            let _ = conn.execute_batch("ROLLBACK;");
            AppError::new(
                ErrorCode::StorageError,
                "数据库结构升级至 v4 失败，原文件已保留。",
            )
        })?;
    }
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::{History, MetricAggregate, PlayerRef, SquadStatus, WindowMetrics};
    use tempfile::tempdir;

    fn sample_snapshot(key: &str, ns: DataNamespace, src: SourceId) -> Snapshot {
        let empty_agg = MetricAggregate {
            known_count: 0,
            sample_count: 0,
            total: None,
            average: None,
            max: None,
        };
        let metrics = WindowMetrics {
            window_size: 0,
            total_visible_cards: 0,
            net_rp_delta: 0,
            damage: empty_agg.clone(),
            kills: empty_agg,
            rp_gap_warning: None,
        };
        Snapshot {
            schema_version: SCHEMA_VERSION,
            request_id: "r1".into(),
            namespace: ns,
            player: PlayerRef {
                source: src,
                platform: Platform::Pc,
                profile_key: key.into(),
                display_name: "ButtSniffer".into(),
                verified_uid: None,
            },
            season: Some(31),
            split: Some(2),
            rank: Some("钻石 IV".into()),
            current_rp: Some(12226),
            current_legend: Some("Conduit".into()),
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
            account_badges: vec![],
            legend_badges: vec![],
            equipped_trackers: vec![],
            all_legends: vec![],
            career_totals: None,
            ranked_overview: None,
            grind_sessions: vec![],
            ranked_legends: vec![],
            party_breakdown: vec![],
            split_finishes: vec![],
            live_squad: None,
            observed_teammates: vec![],
            apex_ranked_slug: None,
            history: History::EmptySplit {
                reason: "test".into(),
            },
            squad_status: SquadStatus::Hidden,
            metrics: metrics.clone(),
            metrics_all: metrics,
            evidence: vec![],
            warnings: vec![],
        }
    }

    #[test]
    fn t09_preserves_17_digit_profile_key_and_separates_namespaces() {
        let dir = tempdir().unwrap();
        let db = dir.path().join("apexdesk.sqlite");
        let store = Store::open_file(&db).unwrap();
        let snap = sample_snapshot(
            "76561199235517291",
            DataNamespace::Live,
            SourceId::ApexLegendsStatus,
        );
        store.save_snapshot(&snap).unwrap();

        // Reload after restart
        drop(store);
        let reopened = Store::open_file(&db).unwrap();
        let loaded = reopened
            .load_cached(
                DataNamespace::Live,
                SourceId::ApexLegendsStatus,
                Platform::Pc,
                "76561199235517291",
                Some(31),
                Some(2),
            )
            .unwrap()
            .unwrap();
        assert_eq!(loaded.player.profile_key, "76561199235517291");

        // Sample namespace must NOT see live snapshot
        let cross = reopened
            .load_cached(
                DataNamespace::Sample,
                SourceId::ApexLegendsStatus,
                Platform::Pc,
                "76561199235517291",
                Some(31),
                Some(2),
            )
            .unwrap();
        assert!(cross.is_none());
    }

    #[test]
    fn t17_clear_history_disable_recording_and_preserve_exported_files() {
        let dir = tempdir().unwrap();
        let db = dir.path().join("apexdesk.sqlite");
        let exported_png = dir.path().join("user_report.png");
        std::fs::write(&exported_png, b"PNGDATA").unwrap();

        let store = Store::open_file(&db).unwrap();
        let snap = sample_snapshot(
            "1004612662532",
            DataNamespace::Live,
            SourceId::ApexLegendsStatus,
        );
        store.save_snapshot(&snap).unwrap();
        store
            .record_recent_query(
                "1004612662532",
                LookupKind::AlsProfileKey,
                DataMode::Live,
                &snap,
            )
            .unwrap();
        assert_eq!(store.list_recent().unwrap().len(), 1);

        let cleared = store.clear_local_data(ClearScope::All).unwrap();
        assert_eq!(cleared.deleted_recent, 1);
        assert_eq!(cleared.deleted_snapshots, 1);

        store
            .update_settings(&AppSettings {
                record_recent_queries: false,
                default_anonymous_share: true,
            })
            .unwrap();
        store
            .record_recent_query(
                "1004612662532",
                LookupKind::AlsProfileKey,
                DataMode::Live,
                &snap,
            )
            .unwrap();
        assert!(store.list_recent().unwrap().is_empty());

        // Restart check + user exported file untouched
        drop(store);
        let reopened = Store::open_file(&db).unwrap();
        assert!(reopened.list_recent().unwrap().is_empty());
        assert!(!reopened.get_settings().unwrap().record_recent_queries);
        assert!(exported_png.exists());
    }

    #[test]
    fn future_schema_version_preserves_file_and_falls_back_to_memory() {
        let dir = tempdir().unwrap();
        let db = dir.path().join("future.sqlite");
        {
            let conn = Connection::open(&db).unwrap();
            conn.pragma_update(None, "user_version", 99).unwrap();
        }
        let store = Store::open_or_fallback(db.clone());
        assert!(store.degraded_in_memory);
        assert!(db.exists());
    }

    #[test]
    fn observed_squads_deduplicates_same_lobby_increments_new_lobby_and_loads_cleanly() {
        use crate::domain::{LiveLobby, LobbyMember};

        let store = Store::open_in_memory().unwrap();

        let make_lobbies = |key: &str, generated_at: &str, map: &str, beta_rp: u32| {
            LiveLobbiesSnapshot {
                platform: Platform::Pc,
                generated_at: generated_at.into(),
                active_lobbies: 1,
                preds_in_match: 4,
                lobbies: vec![LiveLobby {
                    key: key.into(),
                    game_mode: "Ranked Leagues".into(),
                    map_name: map.into(),
                    match_sec: 320,
                    pred_density: 12,
                    avg_ladder_pos: Some(120.0),
                    difficulty_score: 210,
                    difficulty_heat: 4,
                    squads_left: Some(10),
                    confirmed_stacks: 1,
                    members: vec![
                        LobbyMember {
                            name: "AlphaPred".into(),
                            ladder_pos: Some(50),
                            rp: 45000,
                            legend: Some("Revenant".into()),
                            squad_group: Some(1),
                            profile_slug: None,
                        },
                        LobbyMember {
                            name: "BetaMate".into(),
                            ladder_pos: Some(60),
                            rp: beta_rp,
                            legend: Some("Conduit".into()),
                            squad_group: Some(1),
                            profile_slug: None,
                        },
                        LobbyMember {
                            name: "GammaMate".into(),
                            ladder_pos: Some(70),
                            rp: 43000,
                            legend: Some("Bangalore".into()),
                            squad_group: Some(1),
                            profile_slug: None,
                        },
                        // Solo confirmed group of size 1 must NOT create teammate pairs
                        LobbyMember {
                            name: "SoloPlayer".into(),
                            ladder_pos: Some(10),
                            rp: 60000,
                            legend: Some("Wraith".into()),
                            squad_group: Some(2),
                            profile_slug: None,
                        },
                        // Unconfirmed player with None squad_group must NOT create pairs
                        LobbyMember {
                            name: "UnknownPlayer".into(),
                            ladder_pos: Some(20),
                            rp: 55000,
                            legend: Some("Horizon".into()),
                            squad_group: None,
                            profile_slug: None,
                        },
                    ],
                }],
            }
        };

        // Poll 1: lobby-1
        let snap1 = make_lobbies("lobby-1", "2026-12-31T08:00:00Z", "World's Edge", 44000);
        store.record_observed_lobbies(&snap1).unwrap();

        // Poll 2: SAME lobby-1 -> must NOT increment times_seen, but updates metadata
        let snap1_repoll = make_lobbies("lobby-1", "2026-12-31T08:05:00Z", "World's Edge", 44250);
        store.record_observed_lobbies(&snap1_repoll).unwrap();

        let mates_after_repoll = store
            .load_observed_teammates(Platform::Pc, &["alphapred".into()], 12)
            .unwrap();
        assert_eq!(mates_after_repoll.len(), 2);
        let beta = mates_after_repoll
            .iter()
            .find(|m| m.teammate_name == "BetaMate")
            .unwrap();
        assert_eq!(beta.times_seen, 1);
        assert_eq!(beta.last_rp, Some(44250));
        assert_eq!(beta.last_seen_utc, "2026-12-31T08:05:00Z");

        // Poll 3: NEW lobby-2 with AlphaPred + BetaMate only -> BetaMate increments to 2
        let snap2 = LiveLobbiesSnapshot {
            platform: Platform::Pc,
            generated_at: "2026-12-31T09:00:00Z".into(),
            active_lobbies: 1,
            preds_in_match: 2,
            lobbies: vec![LiveLobby {
                key: "lobby-2".into(),
                game_mode: "Ranked Leagues".into(),
                map_name: "Storm Point".into(),
                match_sec: 150,
                pred_density: 10,
                avg_ladder_pos: Some(90.0),
                difficulty_score: 190,
                difficulty_heat: 3,
                squads_left: Some(15),
                confirmed_stacks: 1,
                members: vec![
                    LobbyMember {
                        name: "AlphaPred".into(),
                        ladder_pos: Some(48),
                        rp: 45400,
                        legend: Some("Revenant".into()),
                        squad_group: Some(4),
                        profile_slug: None,
                    },
                    LobbyMember {
                        name: "BetaMate".into(),
                        ladder_pos: Some(55),
                        rp: 44600,
                        legend: Some("Lifeline".into()),
                        squad_group: Some(4),
                        profile_slug: None,
                    },
                ],
            }],
        };
        store.record_observed_lobbies(&snap2).unwrap();

        // Candidate names include player's own alias and should exclude self + order by times_seen DESC
        let mates = store
            .load_observed_teammates(Platform::Pc, &["AlphaPred".into(), "EA_Alias".into()], 12)
            .unwrap();
        assert_eq!(mates.len(), 2);
        assert_eq!(mates[0].teammate_name, "BetaMate");
        assert_eq!(mates[0].times_seen, 2);
        assert_eq!(mates[0].last_map.as_deref(), Some("Storm Point"));
        assert_eq!(mates[0].last_rp, Some(44600));
        assert_eq!(mates[0].last_ladder_pos, Some(55));
        assert_eq!(mates[0].last_legend.as_deref(), Some("Lifeline"));

        assert_eq!(mates[1].teammate_name, "GammaMate");
        assert_eq!(mates[1].times_seen, 1);
        assert_eq!(mates[1].last_map.as_deref(), Some("World's Edge"));

        // Solo and unconfirmed players have zero observed teammates
        assert!(store
            .load_observed_teammates(Platform::Pc, &["SoloPlayer".into()], 12)
            .unwrap()
            .is_empty());
        assert!(store
            .load_observed_teammates(Platform::Pc, &["UnknownPlayer".into()], 12)
            .unwrap()
            .is_empty());

        // ClearScope::LiveCache clears observed_squads
        store.clear_local_data(ClearScope::LiveCache).unwrap();
        assert!(store
            .load_observed_teammates(Platform::Pc, &["AlphaPred".into()], 12)
            .unwrap()
            .is_empty());
    }

    #[test]
    fn migrates_v2_database_smoothly_to_v3() {
        let dir = tempdir().unwrap();
        let db = dir.path().join("v2_upgrade.sqlite");
        {
            let conn = Connection::open(&db).unwrap();
            conn.execute_batch(
                "CREATE TABLE players (
                    composite_key TEXT PRIMARY KEY,
                    namespace TEXT NOT NULL,
                    source TEXT NOT NULL,
                    platform TEXT NOT NULL,
                    profile_key TEXT NOT NULL,
                    display_name TEXT NOT NULL,
                    verified_uid TEXT,
                    updated_at_utc TEXT NOT NULL
                 );
                 CREATE TABLE snapshots (
                    composite_key TEXT NOT NULL,
                    namespace TEXT NOT NULL,
                    source TEXT NOT NULL,
                    platform TEXT NOT NULL,
                    profile_key TEXT NOT NULL,
                    season_key INTEGER NOT NULL,
                    split_key INTEGER NOT NULL,
                    schema_version INTEGER NOT NULL,
                    display_name TEXT NOT NULL,
                    rank TEXT,
                    current_rp INTEGER,
                    card_count INTEGER NOT NULL,
                    payload_json TEXT NOT NULL,
                    updated_at_utc TEXT NOT NULL,
                    PRIMARY KEY (composite_key, season_key, split_key)
                 );
                 CREATE TABLE recent_queries (
                    id TEXT PRIMARY KEY,
                    query TEXT NOT NULL,
                    kind_json TEXT NOT NULL,
                    platform TEXT NOT NULL,
                    mode_json TEXT NOT NULL,
                    namespace TEXT NOT NULL,
                    source TEXT NOT NULL,
                    profile_key TEXT NOT NULL,
                    display_name TEXT NOT NULL,
                    rank TEXT,
                    current_rp INTEGER,
                    avatar_url TEXT,
                    last_used_utc TEXT NOT NULL
                 );
                 CREATE TABLE settings (
                    key TEXT PRIMARY KEY,
                    value_json TEXT NOT NULL
                 );
                 PRAGMA user_version = 2;",
            )
            .unwrap();
        }

        let store = Store::open_file(&db).unwrap();
        assert!(!store.degraded_in_memory);
        let ver: i32 = store
            .conn
            .lock()
            .unwrap()
            .pragma_query_value(None, "user_version", |row| row.get(0))
            .unwrap();
        assert_eq!(ver, 4);
        assert!(store
            .load_observed_teammates(Platform::Pc, &["Anyone".into()], 12)
            .unwrap()
            .is_empty());
    }

    #[test]
    fn migrates_v3_to_v4_creates_indexes_and_stamps_real_cached_at_utc() {
        use crate::domain::EvidenceItem;

        let dir = tempdir().unwrap();
        let db = dir.path().join("v3_upgrade.sqlite");

        let mut snap = sample_snapshot("100555", DataNamespace::Live, SourceId::ApexLegendsStatus);
        snap.evidence.push(EvidenceItem {
            module: "profile".into(),
            source: SourceId::ApexLegendsStatus,
            source_label: "ALS".into(),
            source_url: None,
            fetched_at_utc: Some("2026-01-15T12:00:00Z".into()),
            observed_date_beijing: None,
            cached_at_utc: None,
            acquisition: "live_als_api".into(),
            stale: false,
        });
        let payload_json = serde_json::to_string(&snap).unwrap();
        let historical_ts = "2026-01-15T12:34:56Z";
        let composite_key = snap.player.composite_key(DataNamespace::Live);

        {
            let conn = Connection::open(&db).unwrap();
            conn.execute_batch(
                "CREATE TABLE players (
                    composite_key TEXT PRIMARY KEY,
                    namespace TEXT NOT NULL,
                    source TEXT NOT NULL,
                    platform TEXT NOT NULL,
                    profile_key TEXT NOT NULL,
                    display_name TEXT NOT NULL,
                    verified_uid TEXT,
                    updated_at_utc TEXT NOT NULL
                 );
                 CREATE TABLE snapshots (
                    composite_key TEXT NOT NULL,
                    namespace TEXT NOT NULL,
                    source TEXT NOT NULL,
                    platform TEXT NOT NULL,
                    profile_key TEXT NOT NULL,
                    season_key INTEGER NOT NULL,
                    split_key INTEGER NOT NULL,
                    schema_version INTEGER NOT NULL,
                    display_name TEXT NOT NULL,
                    rank TEXT,
                    current_rp INTEGER,
                    card_count INTEGER NOT NULL,
                    payload_json TEXT NOT NULL,
                    updated_at_utc TEXT NOT NULL,
                    PRIMARY KEY (composite_key, season_key, split_key)
                 );
                 CREATE TABLE recent_queries (
                    id TEXT PRIMARY KEY,
                    query TEXT NOT NULL,
                    kind_json TEXT NOT NULL,
                    platform TEXT NOT NULL,
                    mode_json TEXT NOT NULL,
                    namespace TEXT NOT NULL,
                    source TEXT NOT NULL,
                    profile_key TEXT NOT NULL,
                    display_name TEXT NOT NULL,
                    rank TEXT,
                    current_rp INTEGER,
                    avatar_url TEXT,
                    last_used_utc TEXT NOT NULL
                 );
                 CREATE TABLE settings (
                    key TEXT PRIMARY KEY,
                    value_json TEXT NOT NULL
                 );
                 CREATE TABLE observed_squads (
                    platform TEXT NOT NULL,
                    player_key_lower TEXT NOT NULL,
                    teammate_key_lower TEXT NOT NULL,
                    teammate_name TEXT NOT NULL,
                    times_seen INTEGER NOT NULL DEFAULT 1,
                    last_seen_utc TEXT NOT NULL,
                    last_lobby_key TEXT NOT NULL,
                    last_map TEXT,
                    last_rp INTEGER,
                    last_ladder_pos INTEGER,
                    last_legend TEXT,
                    PRIMARY KEY (platform, player_key_lower, teammate_key_lower)
                 );
                 CREATE INDEX idx_observed_squads_lookup
                    ON observed_squads (platform, player_key_lower, times_seen DESC, last_seen_utc DESC);
                 PRAGMA user_version = 3;",
            )
            .unwrap();
            conn.execute(
                "INSERT INTO snapshots (
                    composite_key, namespace, source, platform, profile_key,
                    season_key, split_key, schema_version, display_name, rank,
                    current_rp, card_count, payload_json, updated_at_utc
                 ) VALUES (?1, 'live', 'apex_legends_status', 'PC', '100555', 31, 2, 2, 'ButtSniffer', '钻石 IV', 12226, 0, ?2, ?3)",
                params![composite_key, payload_json, historical_ts],
            )
            .unwrap();
        }

        let store = Store::open_file(&db).unwrap();
        assert!(!store.degraded_in_memory);

        {
            let conn = store.conn.lock().unwrap();
            let ver: i32 = conn
                .pragma_query_value(None, "user_version", |row| row.get(0))
                .unwrap();
            assert_eq!(ver, 4);

            let mut stmt = conn
                .prepare("SELECT name FROM sqlite_master WHERE type = 'index'")
                .unwrap();
            let indexes: HashSet<String> = stmt
                .query_map([], |row| row.get::<_, String>(0))
                .unwrap()
                .flatten()
                .collect();
            for expected in [
                "idx_snapshots_composite_updated",
                "idx_snapshots_updated",
                "idx_snapshots_namespace",
                "idx_recent_queries_last_used",
                "idx_observed_squads_lookup",
            ] {
                assert!(indexes.contains(expected), "missing index {expected}");
            }
        }

        let loaded = store
            .load_cached(
                DataNamespace::Live,
                SourceId::ApexLegendsStatus,
                Platform::Pc,
                "100555",
                Some(31),
                Some(2),
            )
            .unwrap()
            .unwrap();
        assert_eq!(
            loaded.evidence[0].cached_at_utc.as_deref(),
            Some(historical_ts)
        );
    }
}
