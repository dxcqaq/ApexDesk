use std::collections::HashMap;
use std::sync::Arc;
use std::time::{Duration, Instant};

use chrono::Utc;
use tokio::sync::{broadcast, Mutex};

use crate::domain::{
    AppSettings, CachedSnapshotSummary, ClearResult, ClearScope, DataMode, DataNamespace, History,
    ImportConfirmRequest, ImportPreviewRequest, ImportPreviewResult, LeaderboardPage,
    LiveLobbiesSnapshot, LookupKind, LookupRequest, MapRotationSnapshot, Platform, PlayerCandidate,
    PredatorCapSnapshot, ProviderHealth, ProviderHealthState, RecentQueryEntry, RotationMode,
    SampleCatalog, SearchSuggestion, ServerStatusSnapshot, ShareReport, ShareReportRequest,
    Snapshot, SourceId, SquadStatus, MAX_QUERY_CHARS,
};
use crate::error::{AppError, ErrorCode};
use crate::key_store::{ApiKeyStatus, ApiKeyStore};
use crate::metrics::build_share_report;
use crate::providers::als::fetch_als_snapshot;
use crate::providers::als_api::{
    fetch_all_rotations_api, fetch_bridge_snapshot, fetch_predator_cap, fetch_server_status,
};
use crate::providers::fixture::FixtureProvider;
use crate::providers::import::{build_manual_snapshot, preview_import};
use crate::providers::leaderboard::{
    fetch_leaderboard_page, fetch_leaderboard_player_profile, fetch_live_lobbies,
    find_live_squad_for_player, search_apexranked_players,
};
use crate::providers::maps::fetch_map_rotation;
use crate::providers::{HttpTransport, SafeHttpClient, CACHE_TTL_SECS};
use crate::store::Store;

type InFlightResult = Result<Snapshot, AppError>;

const LOBBIES_CACHE_TTL_SECS: u64 = 45;
const SERVERS_CACHE_TTL_SECS: u64 = 120;

pub struct ApexDeskService {
    pub store: Arc<Store>,
    pub key_store: Arc<ApiKeyStore>,
    pub fixture: Arc<FixtureProvider>,
    pub transport: Arc<dyn HttpTransport>,
    pub safe_http: Option<Arc<SafeHttpClient>>,
    live_cache: Mutex<HashMap<String, (Instant, Snapshot)>>,
    rotation_cache: Mutex<HashMap<RotationMode, (Instant, MapRotationSnapshot)>>,
    all_rotations_cache: Mutex<Option<(Instant, Vec<MapRotationSnapshot>)>>,
    predator_cache: Mutex<Option<(Instant, PredatorCapSnapshot)>>,
    leaderboard_cache: Mutex<HashMap<(Platform, u32), (Instant, LeaderboardPage)>>,
    lobbies_cache: Mutex<HashMap<Platform, (Instant, LiveLobbiesSnapshot)>>,
    servers_cache: Mutex<Option<(Instant, ServerStatusSnapshot)>>,
    in_flight: Mutex<HashMap<String, broadcast::Sender<InFlightResult>>>,
}

impl ApexDeskService {
    pub fn new(store: Store, key_store: ApiKeyStore) -> Result<Self, AppError> {
        let fixture = FixtureProvider::load_packaged()?;
        let safe = Arc::new(SafeHttpClient::new()?);
        let transport: Arc<dyn HttpTransport> = safe.clone();
        Ok(Self {
            store: Arc::new(store),
            key_store: Arc::new(key_store),
            fixture: Arc::new(fixture),
            transport,
            safe_http: Some(safe),
            live_cache: Mutex::new(HashMap::new()),
            rotation_cache: Mutex::new(HashMap::new()),
            all_rotations_cache: Mutex::new(None),
            predator_cache: Mutex::new(None),
            leaderboard_cache: Mutex::new(HashMap::new()),
            lobbies_cache: Mutex::new(HashMap::new()),
            servers_cache: Mutex::new(None),
            in_flight: Mutex::new(HashMap::new()),
        })
    }

    pub fn with_custom_transport(
        store: Store,
        transport: Arc<dyn HttpTransport>,
    ) -> Result<Self, AppError> {
        let fixture = FixtureProvider::load_packaged()?;
        Ok(Self {
            store: Arc::new(store),
            key_store: Arc::new(ApiKeyStore::in_memory_empty()),
            fixture: Arc::new(fixture),
            transport,
            safe_http: None,
            live_cache: Mutex::new(HashMap::new()),
            rotation_cache: Mutex::new(HashMap::new()),
            all_rotations_cache: Mutex::new(None),
            predator_cache: Mutex::new(None),
            leaderboard_cache: Mutex::new(HashMap::new()),
            lobbies_cache: Mutex::new(HashMap::new()),
            servers_cache: Mutex::new(None),
            in_flight: Mutex::new(HashMap::new()),
        })
    }

    pub fn list_sample_profiles(&self) -> SampleCatalog {
        self.fixture.catalog()
    }

    pub fn get_api_key_status(&self) -> ApiKeyStatus {
        self.key_store.status()
    }

    pub async fn save_api_key(&self, raw_key: String) -> Result<ApiKeyStatus, AppError> {
        let status = self.key_store.save_key(&raw_key)?;
        self.live_cache.lock().await.clear();
        self.all_rotations_cache.lock().await.take();
        self.predator_cache.lock().await.take();
        self.servers_cache.lock().await.take();
        Ok(status)
    }

    pub async fn clear_api_key(&self) -> Result<ApiKeyStatus, AppError> {
        let status = self.key_store.clear_key()?;
        self.live_cache.lock().await.clear();
        self.all_rotations_cache.lock().await.take();
        self.predator_cache.lock().await.take();
        self.servers_cache.lock().await.take();
        Ok(status)
    }

    pub async fn lookup_player(&self, raw_req: LookupRequest) -> Result<Snapshot, AppError> {
        let req = raw_req.validate_and_normalize()?;

        if req.mode == DataMode::Sample {
            let snap = self.fixture.lookup(&req)?;
            return Ok(snap);
        }

        let dedup_key = format!(
            "{}:{}:{:?}",
            req.platform.as_str(),
            req.query.to_lowercase(),
            req.kind
        );

        if !req.refresh {
            let cache_guard = self.live_cache.lock().await;
            if let Some((stored_at, cached)) = cache_guard.get(&dedup_key) {
                if stored_at.elapsed() < Duration::from_secs(CACHE_TTL_SECS) {
                    let mut hit = cached.clone();
                    hit.request_id = req.request_id.clone();
                    return Ok(hit);
                }
            }
        }

        let (rx_opt, tx_owned) = {
            let mut map = self.in_flight.lock().await;
            if let Some(existing_tx) = map.get(&dedup_key) {
                (Some(existing_tx.subscribe()), None)
            } else {
                let (tx, _) = broadcast::channel(8);
                map.insert(dedup_key.clone(), tx.clone());
                (None, Some(tx))
            }
        };

        if let Some(mut rx) = rx_opt {
            return match rx.recv().await {
                Ok(Ok(mut snap)) => {
                    snap.request_id = req.request_id.clone();
                    Ok(snap)
                }
                Ok(Err(err)) => Err(err),
                Err(_) => Err(AppError::new(
                    ErrorCode::Offline,
                    "合并请求已中止，请重新查询。",
                )),
            };
        }

        let result = self.execute_live_lookup(&req, &dedup_key).await;

        {
            let mut map = self.in_flight.lock().await;
            map.remove(&dedup_key);
        }
        if let Some(tx) = tx_owned {
            let _ = tx.send(result.clone());
        }

        result
    }

    async fn execute_live_lookup(
        &self,
        req: &LookupRequest,
        dedup_key: &str,
    ) -> Result<Snapshot, AppError> {
        let cached_fallback = self.find_live_cached_fallback(req).await;

        if req.kind == LookupKind::EaName && self.key_store.get_key().is_none() {
            let matching_cached = self.find_ambiguous_candidates_by_name(&req.query).await;
            if matching_cached.len() > 1 {
                return Err(AppError::ambiguous(
                    format!(
                        "在本地不同来源记录中发现多个同名账号“{}”，请先选择目标账号或配置 ALS API Key 实时查询。",
                        req.query
                    ),
                    matching_cached,
                ));
            }
        }

        // Prefer official ALS API (/bridge) whenever local API Key is configured;
        // fallback cleanly to ALS static HTML SSR for numeric UID lookups without key.
        let has_api_key = self.key_store.get_key();
        let live_res = if let Some(api_key) = has_api_key.as_deref() {
            fetch_bridge_snapshot(self.transport.as_ref(), req, api_key).await
        } else {
            fetch_als_snapshot(self.transport.as_ref(), req).await
        };

        match live_res {
            Ok(mut snap) => {
                // Best-effort ApexRanked & live lobby cross-linking ONLY in API-key mode
                // so offline/mock SSR tests never consume extra transport responses.
                if has_api_key.is_some() {
                    let mut extra_names = self
                        .enrich_als_snapshot_with_apexranked(&mut snap, &req.request_id)
                        .await;
                    if req.kind == LookupKind::EaName {
                        extra_names.push(req.query.clone());
                    }
                    self.attach_live_squad(&mut snap, &extra_names).await;
                } else {
                    self.attach_observed_teammates_only(&mut snap, &[]).await;
                }

                {
                    let mut guard = self.live_cache.lock().await;
                    guard.insert(dedup_key.to_string(), (Instant::now(), snap.clone()));
                }
                let store = self.store.clone();
                let snap_save = snap.clone();
                let q = req.query.clone();
                let kind = req.kind;
                let _ = tokio::task::spawn_blocking(move || {
                    let _ = store.save_snapshot(&snap_save);
                    let _ = store.record_recent_query(&q, kind, DataMode::Live, &snap_save);
                })
                .await;
                Ok(snap)
            }
            Err(err) => {
                let fallback = cached_fallback.map(|mut s| {
                    s.request_id = req.request_id.clone();
                    for ev in &mut s.evidence {
                        ev.stale = true;
                    }
                    s.warnings.push(
                        "本次联网更新失败，正在展示上次成功缓存的历史快照，原缓存未被覆盖。".into(),
                    );
                    s
                });
                Err(err.with_cached_fallback(fallback))
            }
        }
    }

    async fn enrich_als_snapshot_with_apexranked(
        &self,
        als_snap: &mut Snapshot,
        request_id: &str,
    ) -> Vec<String> {
        let Ok(suggestions) = search_apexranked_players(
            self.transport.as_ref(),
            &als_snap.player.display_name,
            als_snap.player.platform,
        )
        .await
        else {
            return Vec::new();
        };

        let target_uid = als_snap.player.verified_uid.as_deref();
        let target_name = als_snap.player.display_name.trim();

        let matched = suggestions
            .iter()
            .find(|s| {
                s.profile_slug.is_some()
                    && target_uid.is_some()
                    && s.player_uid.as_deref() == target_uid
            })
            .or_else(|| {
                suggestions.iter().find(|s| {
                    s.profile_slug.is_some()
                        && s.display_name.trim().eq_ignore_ascii_case(target_name)
                })
            });

        let Some(matched_item) = matched else {
            return Vec::new();
        };
        let mut extra_names = vec![matched_item.display_name.clone()];
        let Some(slug) = matched_item.profile_slug.clone() else {
            return extra_names;
        };

        if let Ok(ar_snap) = fetch_leaderboard_player_profile(
            self.transport.as_ref(),
            &slug,
            als_snap.player.platform,
            request_id,
        )
        .await
        {
            extra_names.push(ar_snap.player.display_name.clone());
            merge_apexranked_into_als(als_snap, ar_snap, slug);
        }
        extra_names
    }

    async fn enrich_apexranked_snapshot_with_als(
        &self,
        ar_snap: &mut Snapshot,
        profile_slug: &str,
        platform: Platform,
        request_id: &str,
        refresh: bool,
    ) -> Vec<String> {
        let Some(api_key) = self.key_store.get_key() else {
            return Vec::new();
        };

        let Ok(suggestions) = search_apexranked_players(
            self.transport.as_ref(),
            &ar_snap.player.display_name,
            platform,
        )
        .await
        else {
            return Vec::new();
        };

        let cleaned_slug = profile_slug.trim().trim_start_matches('/');
        let target_name = ar_snap.player.display_name.trim();

        let matched = suggestions
            .iter()
            .find(|s| {
                s.player_uid.is_some()
                    && s.profile_slug
                        .as_deref()
                        .is_some_and(|sl| sl.eq_ignore_ascii_case(cleaned_slug))
            })
            .or_else(|| {
                suggestions.iter().find(|s| {
                    s.player_uid.is_some()
                        && s.display_name.trim().eq_ignore_ascii_case(target_name)
                })
            });

        let Some(matched_item) = matched else {
            return Vec::new();
        };
        let mut extra_names = vec![matched_item.display_name.clone()];
        let Some(uid) = matched_item.player_uid.clone() else {
            return extra_names;
        };

        let uid_req = LookupRequest {
            request_id: request_id.to_string(),
            query: uid.clone(),
            kind: LookupKind::VerifiedUid,
            platform,
            mode: DataMode::Live,
            refresh,
        };

        if let Ok(als_snap) =
            fetch_bridge_snapshot(self.transport.as_ref(), &uid_req, &api_key).await
        {
            extra_names.push(als_snap.player.display_name.clone());
            merge_als_into_apexranked(ar_snap, als_snap, uid);
        }
        extra_names
    }

    fn build_candidate_names(primary: &str, extra_names: &[String]) -> Vec<String> {
        let mut candidates: Vec<String> = Vec::new();
        let mut push_unique = |raw: &str| {
            let trimmed = raw.trim();
            if trimmed.is_empty() {
                return;
            }
            let lower = trimmed.to_lowercase();
            if !candidates.iter().any(|c| c.to_lowercase() == lower) {
                candidates.push(trimmed.to_string());
            }
        };
        push_unique(primary);
        for extra in extra_names {
            push_unique(extra);
        }
        candidates
    }

    async fn attach_observed_teammates_only(&self, snap: &mut Snapshot, extra_names: &[String]) {
        let candidates = Self::build_candidate_names(&snap.player.display_name, extra_names);
        if candidates.is_empty() {
            return;
        }
        let store = self.store.clone();
        let platform = snap.player.platform;
        if let Ok(Ok(observed)) = tokio::task::spawn_blocking(move || {
            store.load_observed_teammates(platform, &candidates, 12)
        })
        .await
        {
            if !observed.is_empty() {
                snap.squad_status = SquadStatus::Available;
            }
            snap.observed_teammates = observed;
        }
    }

    async fn attach_live_squad(&self, snap: &mut Snapshot, extra_names: &[String]) {
        let candidates = Self::build_candidate_names(&snap.player.display_name, extra_names);
        if let Ok(lobbies) = self.get_live_lobbies(snap.player.platform, false).await {
            let candidate_refs: Vec<&str> = candidates.iter().map(String::as_str).collect();
            if let Some(live_match) = find_live_squad_for_player(&lobbies, &candidate_refs) {
                if !live_match.squadmates.is_empty() {
                    snap.squad_status = SquadStatus::Available;
                }
                snap.live_squad = Some(live_match);
            }
        }
        self.attach_observed_teammates_only(snap, extra_names).await;
    }

    pub async fn lookup_leaderboard_player(
        &self,
        profile_slug: String,
        platform: Platform,
        request_id: String,
        refresh: bool,
    ) -> Result<Snapshot, AppError> {
        let key = format!("lb:{}:{}", platform.as_str(), profile_slug.trim());
        if !refresh {
            let guard = self.live_cache.lock().await;
            if let Some((stored_at, cached)) = guard.get(&key) {
                if stored_at.elapsed() < Duration::from_secs(120) {
                    let mut hit = cached.clone();
                    hit.request_id = request_id;
                    return Ok(hit);
                }
            }
        }

        let mut snap = fetch_leaderboard_player_profile(
            self.transport.as_ref(),
            &profile_slug,
            platform,
            &request_id,
        )
        .await?;

        let extra_names = self
            .enrich_apexranked_snapshot_with_als(
                &mut snap,
                &profile_slug,
                platform,
                &request_id,
                refresh,
            )
            .await;
        self.attach_live_squad(&mut snap, &extra_names).await;

        {
            let mut guard = self.live_cache.lock().await;
            guard.insert(key, (Instant::now(), snap.clone()));
        }
        let store = self.store.clone();
        let snap_save = snap.clone();
        let slug_q = snap.player.profile_key.clone();
        let _ = tokio::task::spawn_blocking(move || {
            let _ = store.save_snapshot(&snap_save);
            let _ =
                store.record_recent_query(&slug_q, LookupKind::EaName, DataMode::Live, &snap_save);
        })
        .await;

        Ok(snap)
    }

    pub async fn get_live_lobbies(
        &self,
        platform: Platform,
        refresh: bool,
    ) -> Result<LiveLobbiesSnapshot, AppError> {
        if !refresh {
            let guard = self.lobbies_cache.lock().await;
            if let Some((ts, cached)) = guard.get(&platform) {
                if ts.elapsed() < Duration::from_secs(LOBBIES_CACHE_TTL_SECS) {
                    return Ok(cached.clone());
                }
            }
        }

        let snap = fetch_live_lobbies(self.transport.as_ref(), platform).await?;
        {
            let mut guard = self.lobbies_cache.lock().await;
            guard.insert(platform, (Instant::now(), snap.clone()));
        }
        let store = self.store.clone();
        let snap_to_record = snap.clone();
        let _ = tokio::task::spawn_blocking(move || {
            let _ = store.record_observed_lobbies(&snap_to_record);
        })
        .await;
        Ok(snap)
    }

    pub async fn search_players(
        &self,
        query: String,
        platform: Platform,
    ) -> Result<Vec<SearchSuggestion>, AppError> {
        let trimmed = query.trim();
        let char_len = trimmed.chars().count();
        if !(2..=MAX_QUERY_CHARS).contains(&char_len)
            || trimmed.chars().any(char::is_control)
            || trimmed.contains('/')
            || trimmed.contains('\\')
        {
            return Ok(Vec::new());
        }
        search_apexranked_players(self.transport.as_ref(), trimmed, platform).await
    }

    pub async fn get_server_status(&self, refresh: bool) -> Result<ServerStatusSnapshot, AppError> {
        if !refresh {
            let guard = self.servers_cache.lock().await;
            if let Some((ts, cached)) = guard.as_ref() {
                if ts.elapsed() < Duration::from_secs(SERVERS_CACHE_TTL_SECS) {
                    return Ok(cached.clone());
                }
            }
        }

        let Some(api_key) = self.key_store.get_key() else {
            return Err(AppError::new(
                ErrorCode::VerificationRequired,
                "未配置本机 ALS API Key，请在“设置”中填写后查看服务器状态。",
            ));
        };

        let status = fetch_server_status(self.transport.as_ref(), &api_key).await?;
        {
            let mut guard = self.servers_cache.lock().await;
            *guard = Some((Instant::now(), status.clone()));
        }
        Ok(status)
    }

    pub async fn get_leaderboard(
        &self,
        platform: Platform,
        page: u32,
        refresh: bool,
    ) -> Result<LeaderboardPage, AppError> {
        let clamped = page.clamp(1, 15);
        if !refresh {
            let guard = self.leaderboard_cache.lock().await;
            if let Some((ts, cached)) = guard.get(&(platform, clamped)) {
                if ts.elapsed() < Duration::from_secs(120) {
                    return Ok(cached.clone());
                }
            }
        }

        let mut lb = fetch_leaderboard_page(self.transport.as_ref(), platform, clamped).await?;
        // Reuse cached live predator cap if available without firing a duplicate concurrent request;
        // if cache is empty and key exists, fetch once.
        let cached_cap = {
            let guard = self.predator_cache.lock().await;
            guard.as_ref().and_then(|(ts, cap)| {
                if ts.elapsed() < Duration::from_secs(CACHE_TTL_SECS) {
                    Some(cap.clone())
                } else {
                    None
                }
            })
        };
        let cap_opt = match cached_cap {
            Some(c) => Some(c),
            None => self.get_predator_cap(false).await.ok(),
        };
        if let Some(cap) = cap_opt {
            let cutoff = match platform {
                Platform::Pc => cap.pc.cutoff_rp,
                Platform::Ps4 => cap.ps4.cutoff_rp,
                Platform::X1 => cap.x1.cutoff_rp,
                Platform::Switch => cap.switch.cutoff_rp,
            };
            if cutoff > 0 {
                lb.pred_cap_rp = Some(cutoff);
            }
        }

        if let Ok(lobbies) = self.get_live_lobbies(platform, false).await {
            let mut squad_size_by_name: HashMap<String, u32> = HashMap::new();
            let mut squad_size_by_slug: HashMap<String, u32> = HashMap::new();
            for lobby in &lobbies.lobbies {
                let mut group_counts: HashMap<u32, usize> = HashMap::new();
                for member in &lobby.members {
                    if let Some(group_id) = member.squad_group {
                        *group_counts.entry(group_id).or_insert(0) += 1;
                    }
                }
                for member in &lobby.members {
                    if let Some(group_id) = member.squad_group {
                        let count = group_counts.get(&group_id).copied().unwrap_or(0);
                        if count >= 2 {
                            let size = count as u32;
                            let name_key = member.name.trim().to_lowercase();
                            if !name_key.is_empty() {
                                squad_size_by_name
                                    .entry(name_key)
                                    .and_modify(|v| *v = (*v).max(size))
                                    .or_insert(size);
                            }
                            if let Some(slug) = member
                                .profile_slug
                                .as_deref()
                                .map(str::trim)
                                .filter(|s| !s.is_empty())
                            {
                                squad_size_by_slug
                                    .entry(slug.to_lowercase())
                                    .and_modify(|v| *v = (*v).max(size))
                                    .or_insert(size);
                            }
                        }
                    }
                }
            }
            for entry in &mut lb.entries {
                let name_key = entry.display_name.trim().to_lowercase();
                let slug_key = entry.profile_slug.trim().to_lowercase();
                if let Some(&size) = squad_size_by_name
                    .get(&name_key)
                    .or_else(|| squad_size_by_slug.get(&slug_key))
                {
                    entry.live_squad_size = Some(size);
                }
            }
        }

        {
            let mut guard = self.leaderboard_cache.lock().await;
            guard.insert((platform, clamped), (Instant::now(), lb.clone()));
        }
        Ok(lb)
    }

    pub async fn get_predator_cap(&self, refresh: bool) -> Result<PredatorCapSnapshot, AppError> {
        if !refresh {
            let guard = self.predator_cache.lock().await;
            if let Some((ts, cached)) = guard.as_ref() {
                if ts.elapsed() < Duration::from_secs(CACHE_TTL_SECS) {
                    return Ok(cached.clone());
                }
            }
        }

        let Some(api_key) = self.key_store.get_key() else {
            return Err(AppError::new(
                ErrorCode::VerificationRequired,
                "未配置本机 ALS API Key，请在“设置”中填写后获取实时猎杀门槛。",
            ));
        };
        let cap = fetch_predator_cap(self.transport.as_ref(), &api_key).await?;
        {
            let mut guard = self.predator_cache.lock().await;
            *guard = Some((Instant::now(), cap.clone()));
        }
        Ok(cap)
    }

    pub async fn get_all_rotations(
        &self,
        refresh: bool,
    ) -> Result<Vec<MapRotationSnapshot>, AppError> {
        if !refresh {
            let guard = self.all_rotations_cache.lock().await;
            if let Some((ts, cached)) = guard.as_ref() {
                if ts.elapsed() < Duration::from_secs(CACHE_TTL_SECS) {
                    return Ok(cached.clone());
                }
            }
        }

        if let Some(api_key) = self.key_store.get_key() {
            let list = fetch_all_rotations_api(self.transport.as_ref(), &api_key).await?;
            {
                let mut guard = self.all_rotations_cache.lock().await;
                *guard = Some((Instant::now(), list.clone()));
            }
            return Ok(list);
        }

        // Fallback without API key: fetch BR Ranked + BR Pubs via ALS public HTML SSR
        let now = Utc::now();
        let ranked =
            fetch_map_rotation(self.transport.as_ref(), RotationMode::BrRanked, now).await?;
        let pubs = fetch_map_rotation(self.transport.as_ref(), RotationMode::BrPubs, now).await?;
        let list = vec![ranked, pubs];
        {
            let mut guard = self.all_rotations_cache.lock().await;
            *guard = Some((Instant::now(), list.clone()));
        }
        Ok(list)
    }

    pub async fn get_rotation(
        &self,
        mode: RotationMode,
        refresh: bool,
    ) -> Result<MapRotationSnapshot, AppError> {
        if let Ok(all) = self.get_all_rotations(refresh).await {
            if let Some(found) = all.into_iter().find(|m| m.mode == mode) {
                return Ok(found);
            }
        }

        if !refresh {
            let guard = self.rotation_cache.lock().await;
            if let Some((stored_at, snap)) = guard.get(&mode) {
                if stored_at.elapsed() < Duration::from_secs(CACHE_TTL_SECS) {
                    return Ok(snap.clone());
                }
            }
        }

        let now = Utc::now();
        let snap = fetch_map_rotation(self.transport.as_ref(), mode, now).await?;
        {
            let mut guard = self.rotation_cache.lock().await;
            guard.insert(mode, (Instant::now(), snap.clone()));
        }
        Ok(snap)
    }

    async fn find_live_cached_fallback(&self, req: &LookupRequest) -> Option<Snapshot> {
        if !matches!(
            req.kind,
            LookupKind::AlsProfileKey | LookupKind::VerifiedUid
        ) {
            return None;
        }
        let store = self.store.clone();
        let key = req.query.clone();
        let plat = req.platform;
        tokio::task::spawn_blocking(move || {
            store
                .load_cached(
                    DataNamespace::Live,
                    SourceId::ApexLegendsStatus,
                    plat,
                    &key,
                    None,
                    None,
                )
                .ok()
                .flatten()
        })
        .await
        .ok()
        .flatten()
    }

    async fn find_ambiguous_candidates_by_name(&self, query: &str) -> Vec<PlayerCandidate> {
        let store = self.store.clone();
        let target = query.to_lowercase();
        let summaries = tokio::task::spawn_blocking(move || store.list_cached_snapshots().ok())
            .await
            .ok()
            .flatten()
            .unwrap_or_default();

        summaries
            .into_iter()
            .filter(|s| {
                s.namespace != DataNamespace::Sample && s.display_name.to_lowercase() == target
            })
            .map(|s| PlayerCandidate {
                source: s.source,
                source_label: s.source.display_label().to_string(),
                platform: s.platform,
                profile_key: s.profile_key,
                display_name: s.display_name,
                verified_uid: None,
                rank: s.rank,
                current_rp: s.current_rp,
                updated_at: Some(s.updated_at_utc),
                note: format!(
                    "命名空间：{}，已记录 {} 条",
                    s.namespace.as_str(),
                    s.card_count
                ),
            })
            .collect()
    }

    pub fn preview_import(
        &self,
        req: ImportPreviewRequest,
    ) -> Result<ImportPreviewResult, AppError> {
        preview_import(&req)
    }

    pub async fn confirm_import(&self, req: ImportConfirmRequest) -> Result<Snapshot, AppError> {
        let snap = build_manual_snapshot(&req)?;
        let store = self.store.clone();
        let snap_clone = snap.clone();
        tokio::task::spawn_blocking(move || -> Result<(), AppError> {
            store.save_snapshot(&snap_clone)?;
            store.record_recent_query(
                &snap_clone.player.display_name,
                LookupKind::EaName,
                DataMode::Live,
                &snap_clone,
            )?;
            Ok(())
        })
        .await
        .map_err(|_| AppError::new(ErrorCode::StorageError, "保存导入快照任务异常。"))??;
        Ok(snap)
    }

    pub async fn list_recent(&self) -> Result<Vec<RecentQueryEntry>, AppError> {
        let store = self.store.clone();
        tokio::task::spawn_blocking(move || store.list_recent())
            .await
            .map_err(|_| AppError::new(ErrorCode::StorageError, "读取最近记录失败。"))?
    }

    pub async fn remove_recent(&self, id: String) -> Result<Vec<RecentQueryEntry>, AppError> {
        let store = self.store.clone();
        tokio::task::spawn_blocking(move || store.remove_recent(&id))
            .await
            .map_err(|_| AppError::new(ErrorCode::StorageError, "删除最近记录失败。"))?
    }

    pub async fn load_cached(
        &self,
        namespace: DataNamespace,
        source: SourceId,
        platform: Platform,
        profile_key: String,
        season: Option<u32>,
        split: Option<u32>,
    ) -> Result<Option<Snapshot>, AppError> {
        let store = self.store.clone();
        tokio::task::spawn_blocking(move || {
            store.load_cached(namespace, source, platform, &profile_key, season, split)
        })
        .await
        .map_err(|_| AppError::new(ErrorCode::StorageError, "读取缓存快照失败。"))?
    }

    pub async fn list_cached_snapshots(&self) -> Result<Vec<CachedSnapshotSummary>, AppError> {
        let store = self.store.clone();
        tokio::task::spawn_blocking(move || store.list_cached_snapshots())
            .await
            .map_err(|_| AppError::new(ErrorCode::StorageError, "读取本地快照失败。"))?
    }

    pub async fn clear_local_data(&self, scope: ClearScope) -> Result<ClearResult, AppError> {
        if matches!(scope, ClearScope::LiveCache | ClearScope::All) {
            self.live_cache.lock().await.clear();
            self.rotation_cache.lock().await.clear();
            *self.all_rotations_cache.lock().await = None;
            *self.predator_cache.lock().await = None;
            self.leaderboard_cache.lock().await.clear();
            self.lobbies_cache.lock().await.clear();
            *self.servers_cache.lock().await = None;
        }
        let store = self.store.clone();
        tokio::task::spawn_blocking(move || store.clear_local_data(scope))
            .await
            .map_err(|_| AppError::new(ErrorCode::StorageError, "清除本地数据失败。"))?
    }

    pub async fn get_settings(&self) -> Result<AppSettings, AppError> {
        let store = self.store.clone();
        tokio::task::spawn_blocking(move || store.get_settings())
            .await
            .map_err(|_| AppError::new(ErrorCode::StorageError, "读取设置失败。"))?
    }

    pub async fn update_settings(&self, settings: AppSettings) -> Result<AppSettings, AppError> {
        let store = self.store.clone();
        tokio::task::spawn_blocking(move || store.update_settings(&settings))
            .await
            .map_err(|_| AppError::new(ErrorCode::StorageError, "保存设置失败。"))?
    }

    pub fn build_share(&self, req: ShareReportRequest) -> Result<ShareReport, AppError> {
        build_share_report(&req)
    }

    pub async fn provider_health(&self) -> Vec<ProviderHealth> {
        let key_status = self.key_store.status();
        let mut api_state = if key_status.configured {
            ProviderHealthState::Available
        } else {
            ProviderHealthState::Partial
        };
        let mut api_detail = if key_status.configured {
            format!(
                "已加载本机 API Key（{}），支持 EA ID / UID 实时档案、官方头像与立绘、4 队列地图壁纸及猎杀门槛。",
                key_status.masked_hint.unwrap_or_default()
            )
        } else {
            "未配置本机 API Key：可在“设置”中填入以启用 EA ID 直查、全英雄追踪器与高清地图壁纸。"
                .into()
        };
        let mut api_cooldown = None;

        if let Some(http) = &self.safe_http {
            if let Some((until_utc, code, msg)) = http.cooldown_info("api.mozambiquehe.re").await {
                api_state = match code {
                    ErrorCode::RateLimited => ProviderHealthState::RateLimited,
                    ErrorCode::VerificationRequired => ProviderHealthState::VerificationRequired,
                    _ => ProviderHealthState::Unavailable,
                };
                api_detail = msg;
                api_cooldown = Some(until_utc.to_rfc3339());
            }
        }

        vec![
            ProviderHealth {
                source: SourceId::ApexLegendsStatus,
                label: "ALS 官方 API (api.mozambiquehe.re)".into(),
                capability:
                    "玩家实时档案、官方头像/立绘、徽章/封禁、4 队列地图、猎杀门槛、服务器状态"
                        .into(),
                state: api_state,
                detail: api_detail,
                cooldown_until_utc: api_cooldown,
            },
            ProviderHealth {
                source: SourceId::ApexRanked,
                label: "ApexRanked 猎杀排行榜 & 实时大厅".into(),
                capability: "PC / PS4 / X1 Top 750 猎杀榜、排位历史、实时对局大厅与跨源关联搜索"
                    .into(),
                state: ProviderHealthState::Available,
                detail: "支持联想搜索、点击任意猎杀榜玩家直查排位对局与实时同队猎杀状态。".into(),
                cooldown_until_utc: None,
            },
            ProviderHealth {
                source: SourceId::ManualImport,
                label: "个人战绩手动导入".into(),
                capability: "本地解析可见排位片段，独立命名空间保存".into(),
                state: ProviderHealthState::Available,
                detail: "支持预览校验、拒绝武器伤害/累计值混入、取消不落库。".into(),
                cooldown_until_utc: None,
            },
        ]
    }
}

fn merge_als_into_apexranked(ar_snap: &mut Snapshot, als_snap: Snapshot, fallback_uid: String) {
    ar_snap.player.verified_uid = als_snap.player.verified_uid.or(Some(fallback_uid));
    if als_snap.avatar_url.is_some() {
        ar_snap.avatar_url = als_snap.avatar_url;
    }
    if als_snap.club_tag.is_some() {
        ar_snap.club_tag = als_snap.club_tag;
    }
    if als_snap.rank_img_url.is_some() {
        ar_snap.rank_img_url = als_snap.rank_img_url;
    }
    if als_snap.rank_top_percent.is_some() {
        ar_snap.rank_top_percent = als_snap.rank_top_percent;
    }
    if als_snap.rank_global_pos.is_some() {
        ar_snap.rank_global_pos = als_snap.rank_global_pos;
    }
    if als_snap.rank_global_percent.is_some() {
        ar_snap.rank_global_percent = als_snap.rank_global_percent;
    }
    if als_snap.legend_banner_url.is_some() {
        ar_snap.legend_banner_url = als_snap.legend_banner_url;
    }
    if als_snap.legend_icon_url.is_some() {
        ar_snap.legend_icon_url = als_snap.legend_icon_url;
    }
    if als_snap.account_level.is_some() {
        ar_snap.account_level = als_snap.account_level;
    }
    if als_snap.prestige_level.is_some() {
        ar_snap.prestige_level = als_snap.prestige_level;
    }
    if als_snap.level_progress_pct.is_some() {
        ar_snap.level_progress_pct = als_snap.level_progress_pct;
    }
    if als_snap.ban_status.is_some() {
        ar_snap.ban_status = als_snap.ban_status;
    }
    if als_snap.cosmetics.is_some() {
        ar_snap.cosmetics = als_snap.cosmetics;
    }
    if !als_snap.account_badges.is_empty() {
        ar_snap.account_badges = als_snap.account_badges;
    }
    if !als_snap.legend_badges.is_empty() {
        ar_snap.legend_badges = als_snap.legend_badges;
    }
    if !als_snap.equipped_trackers.is_empty() {
        ar_snap.equipped_trackers = als_snap.equipped_trackers;
    }
    if !als_snap.all_legends.is_empty() {
        ar_snap.all_legends = als_snap.all_legends;
    }
    if als_snap.career_totals.is_some() {
        ar_snap.career_totals = als_snap.career_totals;
    }
    if als_snap.current_legend.is_some() {
        ar_snap.current_legend = als_snap.current_legend;
    }
    if let Some(als_rt) = als_snap.realtime {
        let ar_in_match = ar_snap.realtime.as_ref().is_some_and(|r| r.is_in_game);
        if (!ar_in_match || als_rt.is_in_game) && (als_rt.is_online || ar_snap.realtime.is_none()) {
            ar_snap.realtime = Some(als_rt);
        }
    }
    ar_snap.evidence.extend(als_snap.evidence);
}

fn merge_apexranked_into_als(als_snap: &mut Snapshot, ar_snap: Snapshot, slug: String) {
    if matches!(ar_snap.history, History::Recorded { .. }) {
        als_snap.history = ar_snap.history;
        als_snap.metrics = ar_snap.metrics;
        als_snap.metrics_all = ar_snap.metrics_all;
    }
    if ar_snap.ranked_overview.is_some() {
        als_snap.ranked_overview = ar_snap.ranked_overview;
    }
    if !ar_snap.grind_sessions.is_empty() {
        als_snap.grind_sessions = ar_snap.grind_sessions;
    }
    if !ar_snap.ranked_legends.is_empty() {
        als_snap.ranked_legends = ar_snap.ranked_legends;
    }
    if !ar_snap.party_breakdown.is_empty() {
        als_snap.party_breakdown = ar_snap.party_breakdown;
    }
    if !ar_snap.split_finishes.is_empty() {
        als_snap.split_finishes = ar_snap.split_finishes;
    }
    als_snap.apex_ranked_slug = Some(slug);
    if als_snap.ladder_pos.is_none() && ar_snap.ladder_pos.is_some() {
        als_snap.ladder_pos = ar_snap.ladder_pos;
    }
    als_snap.evidence.extend(ar_snap.evidence);
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::domain::{History, HistoryUnavailableReason, Teammates};
    use crate::providers::{BoxFuture, HttpResponse};
    use std::sync::atomic::{AtomicUsize, Ordering};

    struct MockTransport {
        responses: Mutex<Vec<Result<HttpResponse, AppError>>>,
        calls: AtomicUsize,
    }

    impl MockTransport {
        fn new(responses: Vec<Result<HttpResponse, AppError>>) -> Self {
            Self {
                responses: Mutex::new(responses),
                calls: AtomicUsize::new(0),
            }
        }
    }

    impl HttpTransport for MockTransport {
        fn get_with_auth<'a>(
            &'a self,
            _url: &'a str,
            _auth_header: Option<&'a str>,
        ) -> BoxFuture<'a, Result<HttpResponse, AppError>> {
            Box::pin(async move {
                self.calls.fetch_add(1, Ordering::SeqCst);
                let mut guard = self.responses.lock().await;
                if guard.is_empty() {
                    Err(AppError::new(ErrorCode::Timeout, "模拟超时"))
                } else {
                    guard.remove(0)
                }
            })
        }
    }

    const SYNTHETIC_ALS_UID_HTML: &str =
        include_str!("../../tests/fixtures/als_uid_profile_synthetic.html");
    const SYNTHETIC_CHALLENGE_HTML: &str =
        include_str!("../../tests/fixtures/http200_verification_synthetic.html");
    const SYNTHETIC_EMPTY_SHELL_HTML: &str =
        include_str!("../../tests/fixtures/als_html_shell_synthetic.html");
    const SYNTHETIC_CARDS_HTML: &str =
        include_str!("../../tests/fixtures/als_cards_weapon_synthetic.html");

    #[tokio::test]
    async fn t13_verification_shell_403_429_timeout_never_overwrite_good_cache() {
        let store = Store::open_in_memory().unwrap();
        let transport = Arc::new(MockTransport::new(vec![
            Ok(HttpResponse {
                status: 200,
                final_url: "https://apexlegendsstatus.com/profile/uid/PC/1004612662532".into(),
                body: SYNTHETIC_ALS_UID_HTML.into(),
                retry_after_s: None,
            }),
            Ok(HttpResponse {
                status: 200,
                final_url: "https://apexlegendsstatus.com/profile/uid/PC/1004612662532".into(),
                body: SYNTHETIC_CHALLENGE_HTML.into(),
                retry_after_s: None,
            }),
            Ok(HttpResponse {
                status: 200,
                final_url: "https://apexlegendsstatus.com/profile/uid/PC/1004612662532".into(),
                body: SYNTHETIC_EMPTY_SHELL_HTML.into(),
                retry_after_s: None,
            }),
            Ok(HttpResponse {
                status: 403,
                final_url: "https://apexlegendsstatus.com/profile/uid/PC/1004612662532".into(),
                body: "Forbidden".into(),
                retry_after_s: None,
            }),
            Ok(HttpResponse {
                status: 429,
                final_url: "https://apexlegendsstatus.com/profile/uid/PC/1004612662532".into(),
                body: "Too Many Requests".into(),
                retry_after_s: Some(45),
            }),
            Err(AppError::new(ErrorCode::Timeout, "请求超时")),
        ]));

        let svc = ApexDeskService::with_custom_transport(store, transport).unwrap();
        let make_req = |id: &str, refresh: bool| LookupRequest {
            request_id: id.into(),
            query: "1004612662532".into(),
            kind: LookupKind::AlsProfileKey,
            platform: Platform::Pc,
            mode: DataMode::Live,
            refresh,
        };

        let ok = svc.lookup_player(make_req("r1", true)).await.unwrap();
        assert_eq!(ok.player.display_name, "CS");
        assert_eq!(ok.current_rp, Some(8745));
        assert_eq!(ok.account_level, Some(68));
        assert_eq!(ok.prestige_level, Some(2));
        assert_eq!(ok.equipped_trackers.len(), 1);
        assert!(matches!(
            ok.history,
            History::Unavailable {
                reason_code: HistoryUnavailableReason::LazyLoaded,
                ..
            }
        ));

        let e2 = svc.lookup_player(make_req("r2", true)).await.unwrap_err();
        assert_eq!(e2.code, ErrorCode::VerificationRequired);
        assert_eq!(e2.cached_fallback.as_ref().unwrap().current_rp, Some(8745));

        let e3 = svc.lookup_player(make_req("r3", true)).await.unwrap_err();
        assert_eq!(e3.code, ErrorCode::SourceChanged);
        assert!(e3.cached_fallback.is_some());

        let e4 = svc.lookup_player(make_req("r4", true)).await.unwrap_err();
        assert_eq!(e4.code, ErrorCode::VerificationRequired);
        assert!(e4.cached_fallback.is_some());

        let e5 = svc.lookup_player(make_req("r5", true)).await.unwrap_err();
        assert_eq!(e5.code, ErrorCode::RateLimited);
        assert_eq!(e5.retry_after_s, Some(45));
        assert!(e5.cached_fallback.is_some());

        let e6 = svc.lookup_player(make_req("r6", true)).await.unwrap_err();
        assert_eq!(e6.code, ErrorCode::Timeout);
        assert!(e6.cached_fallback.is_some());
    }

    #[tokio::test]
    async fn t11_t12_synthetic_html_cards_reject_weapon_damage_session_and_never_fabricate_teammates(
    ) {
        let store = Store::open_in_memory().unwrap();
        let transport = Arc::new(MockTransport::new(vec![Ok(HttpResponse {
            status: 200,
            final_url: "https://apexlegendsstatus.com/profile/uid/PC/1007501678102".into(),
            body: SYNTHETIC_CARDS_HTML.into(),
            retry_after_s: None,
        })]));
        let svc = ApexDeskService::with_custom_transport(store, transport).unwrap();
        let snap = svc
            .lookup_player(LookupRequest {
                request_id: "c1".into(),
                query: "1007501678102".into(),
                kind: LookupKind::AlsProfileKey,
                platform: Platform::Pc,
                mode: DataMode::Live,
                refresh: true,
            })
            .await
            .unwrap();

        let cards = snap.history.cards();
        assert_eq!(cards.len(), 2);
        assert_eq!(cards[0].damage, Some(1481));
        assert_eq!(cards[0].kills, Some(3));
        assert_eq!(cards[0].teammates, Teammates::Unknown);
        assert_eq!(cards[1].damage, None);
        assert_eq!(cards[1].kills, None);
        assert_eq!(cards[1].weapon_damage_notes.len(), 1);
        assert_eq!(cards[1].teammates, Teammates::Unknown);
    }

    #[tokio::test]
    async fn t14_t16_manual_import_preview_confirm_idempotent_and_cross_source_ambiguity() {
        let store = Store::open_in_memory().unwrap();
        let transport = Arc::new(MockTransport::new(vec![]));
        let svc = ApexDeskService::with_custom_transport(store, transport).unwrap();

        let text = "Bangalore\nLasted 20m 48s\nBR▲349\n12,264 RP\nKills\n3\nDamage\n1,481";
        let preview = svc
            .preview_import(ImportPreviewRequest {
                raw_text: text.into(),
                platform: Platform::Pc,
                display_name: Some("Alpha".into()),
                profile_key: Some("1001".into()),
                rank: Some("钻石 IV".into()),
                current_rp: Some(12264),
            })
            .unwrap();
        assert_eq!(preview.cards.len(), 1);
        assert!(svc.list_cached_snapshots().await.unwrap().is_empty());

        let confirm_req = ImportConfirmRequest {
            display_name: "Alpha".into(),
            profile_key: Some("1001".into()),
            verified_uid: None,
            platform: Platform::Pc,
            rank: Some("钻石 IV".into()),
            current_rp: Some(12264),
            season: Some(31),
            split: Some(2),
            raw_text: text.into(),
        };
        let saved1 = svc.confirm_import(confirm_req.clone()).await.unwrap();
        let saved2 = svc.confirm_import(confirm_req).await.unwrap();
        assert_eq!(saved1.history.cards().len(), 1);
        assert_eq!(saved2.history.cards().len(), 1);
        assert_eq!(svc.list_cached_snapshots().await.unwrap().len(), 1);

        let mut second = saved2.clone();
        second.player.profile_key = "2002".into();
        second.player.source = SourceId::ApexLegendsStatus;
        second.namespace = DataNamespace::Live;
        svc.store.save_snapshot(&second).unwrap();

        let err = svc
            .lookup_player(LookupRequest {
                request_id: "amb1".into(),
                query: "Alpha".into(),
                kind: LookupKind::EaName,
                platform: Platform::Pc,
                mode: DataMode::Live,
                refresh: true,
            })
            .await
            .unwrap_err();
        assert_eq!(err.code, ErrorCode::Ambiguous);
        assert_eq!(err.candidates.len(), 2);
    }

    #[tokio::test]
    async fn search_players_validates_query_and_server_status_requires_key() {
        let store = Store::open_in_memory().unwrap();
        let transport = Arc::new(MockTransport::new(vec![]));
        let svc = ApexDeskService::with_custom_transport(store, transport.clone()).unwrap();

        for bad in ["", "a", "foo/bar", "bad\\slash", "ctrl\x07char"] {
            let res = svc.search_players(bad.into(), Platform::Pc).await.unwrap();
            assert!(res.is_empty());
        }
        assert_eq!(transport.calls.load(Ordering::SeqCst), 0);

        let err = svc.get_server_status(false).await.unwrap_err();
        assert_eq!(err.code, ErrorCode::VerificationRequired);
    }

    #[tokio::test]
    async fn cross_linking_enriches_leaderboard_player_with_als_and_live_squad() {
        let ar_html = r#"
        <html><body>
          <div class="pl2-hero">
            <div class="pl2-hero__id">
              <h1>CrossPlayer</h1>
              <div class="pl2-hero__meta">
                <span class="pl2-tier">Apex Predator</span>
                <span>55,000 RP</span>
                <span>#25</span>
              </div>
              <div class="pl2-presence">In ranked match 5m</div>
            </div>
          </div>
          <table class="pl2-tbl--games"><tbody>
            <tr><td>8m ago</td><td><span class="pl2-lg__n">Seer</span></td><td>+180</td><td>55,000</td><td>TRIO</td><td>Storm Point</td></tr>
          </tbody></table>
        </body></html>"#;

        let search_json = r#"{
            "results": [{
                "player_uid": 1001122334455,
                "display_name": "CrossPlayer",
                "platform": "PC",
                "rank_score": 55000,
                "rank_ladder_pos": 25,
                "rank": { "tier_name": "Apex Predator" },
                "character_name": "Seer",
                "url": "/CrossPlayer~pc-abcd"
            }]
        }"#;

        let bridge_json = r#"{
            "global": {
                "name": "CrossPlayer",
                "uid": "1001122334455",
                "platform": "PC",
                "tag": "PRO",
                "level": 410,
                "bans": { "isActive": false, "remainingSeconds": 0, "last_banReason": "NONE" },
                "badges": [{ "name": "Master Badge", "value": 4 }],
                "rank": {
                    "rankScore": 55000,
                    "rankName": "Apex Predator",
                    "rankDiv": 1,
                    "ladderPosPlatform": 25,
                    "ALStopPercent": 0.1,
                    "ALStopPercentGlobal": 0.05,
                    "ALStopIntGlobal": 60
                }
            },
            "realtime": {
                "isOnline": 0,
                "isInGame": 0,
                "partyFull": 0,
                "currentStateAsText": "Offline"
            },
            "legends": {
                "selected": {
                    "LegendName": "Seer",
                    "gameInfo": {
                        "skin": "Heartthrob",
                        "skinRarity": "Legendary",
                        "badges": [{ "name": "20 Kills", "value": 20 }]
                    },
                    "data": []
                },
                "all": {}
            },
            "total": { "kills": { "value": 12000 } }
        }"#;

        let lobbies_json = r#"{
            "generated_at": "2026-12-31T09:20:00Z",
            "active_lobbies": 1,
            "preds_in_match": 2,
            "lobbies": [{
                "key": "sp-1",
                "game_mode": "Ranked Leagues",
                "map_name": "Storm Point",
                "match_sec": 300,
                "pred_density": 8,
                "avg_ladder_pos": 110.0,
                "difficulty_score": 180,
                "difficulty_heat": 4,
                "squads_left_median": 14,
                "confirmed_stacks_present": 2,
                "members": [
                    { "name": "CrossPlayer", "ladder_pos": 25, "rp": 55000, "character_name": "Seer", "squad_group": 3 },
                    { "name": "DuoPartner", "ladder_pos": 30, "rp": 54000, "character_name": "Horizon", "squad_group": 3 }
                ]
            }]
        }"#;

        let store = Store::open_in_memory().unwrap();
        let transport = Arc::new(MockTransport::new(vec![
            Ok(HttpResponse {
                status: 200,
                final_url: "https://apexranked.com/CrossPlayer~pc-abcd".into(),
                body: ar_html.into(),
                retry_after_s: None,
            }),
            Ok(HttpResponse {
                status: 200,
                final_url: "https://apexranked.com/api/search?q=CrossPlayer&platform=PC".into(),
                body: search_json.into(),
                retry_after_s: None,
            }),
            Ok(HttpResponse {
                status: 200,
                final_url: "https://api.mozambiquehe.re/bridge?uid=1001122334455&platform=PC"
                    .into(),
                body: bridge_json.into(),
                retry_after_s: None,
            }),
            Ok(HttpResponse {
                status: 200,
                final_url: "https://apexranked.com/api/lobbies?platform=PC".into(),
                body: lobbies_json.into(),
                retry_after_s: None,
            }),
        ]));

        let svc = ApexDeskService::with_custom_transport(store, transport).unwrap();
        svc.save_api_key("synthetic_test_key_1234567890".into())
            .await
            .unwrap();

        let snap = svc
            .lookup_leaderboard_player(
                "CrossPlayer~pc-abcd".into(),
                Platform::Pc,
                "req-xlink-1".into(),
                true,
            )
            .await
            .unwrap();

        assert_eq!(snap.player.verified_uid.as_deref(), Some("1001122334455"));
        assert_eq!(snap.club_tag.as_deref(), Some("PRO"));
        assert_eq!(snap.rank_global_pos, Some(60));
        assert_eq!(snap.rank_global_percent.as_deref(), Some("全球前 0.1%"));
        assert_eq!(snap.account_badges.len(), 1);
        assert_eq!(snap.legend_badges.len(), 1);
        // Kept ApexRanked's richer live presence since ALS reported Offline while AR reported In Match
        assert!(snap.realtime.as_ref().unwrap().is_in_game);
        assert_eq!(snap.squad_status, SquadStatus::Available);
        let live_sq = snap.live_squad.as_ref().unwrap();
        assert_eq!(live_sq.squadmates.len(), 1);
        assert_eq!(live_sq.squadmates[0].name, "DuoPartner");
    }

    #[tokio::test]
    async fn cross_linking_enriches_als_bridge_lookup_with_apexranked_and_live_squad() {
        let bridge_json = r#"{
            "global": {
                "name": "BridgeHero",
                "uid": "1005566778899",
                "platform": "PC",
                "level": 500,
                "rank": {
                    "rankScore": 41200,
                    "rankName": "Apex Predator",
                    "rankDiv": 1,
                    "ladderPosPlatform": -1,
                    "ALStopPercent": 0.2
                }
            },
            "realtime": {
                "isOnline": 1,
                "isInGame": 1,
                "partyFull": 1,
                "currentStateAsText": "In a match"
            },
            "legends": {
                "selected": {
                    "LegendName": "Wraith",
                    "gameInfo": { "skin": "Voidwalker", "skinRarity": "Legendary" },
                    "data": []
                },
                "all": {}
            },
            "total": { "kills": { "value": 9900 } }
        }"#;

        let search_json = r#"{
            "results": [{
                "player_uid": 1005566778899,
                "display_name": "BridgeHero",
                "platform": "PC",
                "rank_score": 41200,
                "rank_ladder_pos": 77,
                "rank": { "tier_name": "Apex Predator" },
                "character_name": "Wraith",
                "url": "/BridgeHero~pc-7777"
            }]
        }"#;

        let ar_html = r#"
        <html><body>
          <div class="pl2-hero">
            <div class="pl2-hero__id">
              <h1>BridgeHero</h1>
              <div class="pl2-hero__meta">
                <span class="pl2-tier">Apex Predator</span>
                <span>41,200 RP</span>
                <span>#77</span>
              </div>
            </div>
          </div>
          <div class="ar2-tele">
            <div class="ar2-tele__c"><span>7D Games</span><b>40</b></div>
            <div class="ar2-tele__c"><span>7D Net RP</span><b>+2,150</b></div>
          </div>
          <table class="pl2-tbl--games"><tbody>
            <tr><td>5m ago</td><td><span class="pl2-lg__n">Wraith</span></td><td>+210</td><td>41,200</td><td>TRIO</td><td>Olympus</td></tr>
          </tbody></table>
          <table class="pl2-tbl--sess"><tbody>
            <tr><td>Today</td><td>6</td><td>+640</td><td>4W / 2L</td><td>+210</td><td>-45</td><td>1h 20m</td><td>Live</td></tr>
          </tbody></table>
          <table class="pl2-tbl--legends"><tbody>
            <tr><td><span class="pl2-lg__n">Wraith</span></td><td>40</td><td>100%</td><td>+2,150</td><td>+54</td></tr>
          </tbody></table>
          <table class="pl2-tbl--party"><tbody>
            <tr><td>TRIO</td><td>40</td><td>100%</td><td>+2,150</td><td>+54</td></tr>
          </tbody></table>
          <table><thead><tr><th>Split</th><th>RP</th><th>Pos</th><th>Last</th></tr></thead>
          <tbody><tr><td>S30 S2</td><td>39,000</td><td>#120</td><td>2026-09-01</td></tr></tbody></table>
        </body></html>"#;

        let lobbies_json = r#"{
            "generated_at": "2026-12-31T09:25:00Z",
            "active_lobbies": 1,
            "preds_in_match": 2,
            "lobbies": [{
                "key": "oly-1",
                "game_mode": "Ranked Leagues",
                "map_name": "Olympus",
                "match_sec": 180,
                "pred_density": 10,
                "avg_ladder_pos": 150.0,
                "difficulty_score": 200,
                "difficulty_heat": 4,
                "squads_left_median": 17,
                "confirmed_stacks_present": 3,
                "members": [
                    { "name": "BridgeHero", "ladder_pos": 77, "rp": 41200, "character_name": "Wraith", "squad_group": 2 },
                    { "name": "Wingman", "ladder_pos": 88, "rp": 40500, "character_name": "Pathfinder", "squad_group": 2 }
                ]
            }]
        }"#;

        let servers_json = r#"{
            "Origin_login": { "Asia": { "Status": "UP", "ResponseTime": 95 } }
        }"#;

        let store = Store::open_in_memory().unwrap();
        let transport = Arc::new(MockTransport::new(vec![
            Ok(HttpResponse {
                status: 200,
                final_url: "https://api.mozambiquehe.re/bridge?player=BridgeHero&platform=PC"
                    .into(),
                body: bridge_json.into(),
                retry_after_s: None,
            }),
            Ok(HttpResponse {
                status: 200,
                final_url: "https://apexranked.com/api/search?q=BridgeHero&platform=PC".into(),
                body: search_json.into(),
                retry_after_s: None,
            }),
            Ok(HttpResponse {
                status: 200,
                final_url: "https://apexranked.com/BridgeHero~pc-7777".into(),
                body: ar_html.into(),
                retry_after_s: None,
            }),
            Ok(HttpResponse {
                status: 200,
                final_url: "https://apexranked.com/api/lobbies?platform=PC".into(),
                body: lobbies_json.into(),
                retry_after_s: None,
            }),
            Ok(HttpResponse {
                status: 200,
                final_url: "https://api.mozambiquehe.re/servers".into(),
                body: servers_json.into(),
                retry_after_s: None,
            }),
        ]));

        let svc = ApexDeskService::with_custom_transport(store, transport.clone()).unwrap();
        svc.save_api_key("synthetic_test_key_0987654321".into())
            .await
            .unwrap();

        let snap = svc
            .lookup_player(LookupRequest {
                request_id: "req-xlink-2".into(),
                query: "BridgeHero".into(),
                kind: LookupKind::EaName,
                platform: Platform::Pc,
                mode: DataMode::Live,
                refresh: true,
            })
            .await
            .unwrap();

        assert_eq!(snap.player.source, SourceId::ApexLegendsStatus);
        assert_eq!(snap.apex_ranked_slug.as_deref(), Some("BridgeHero~pc-7777"));
        assert_eq!(snap.ladder_pos, Some(77));
        assert_eq!(snap.history.cards().len(), 1);
        assert_eq!(snap.ranked_overview.as_ref().unwrap().games_7d, Some(40));
        assert_eq!(snap.grind_sessions.len(), 1);
        assert_eq!(snap.ranked_legends.len(), 1);
        assert_eq!(snap.party_breakdown.len(), 1);
        assert_eq!(snap.split_finishes.len(), 1);
        assert_eq!(snap.squad_status, SquadStatus::Available);
        assert_eq!(
            snap.live_squad.as_ref().unwrap().squadmates[0].name,
            "Wingman"
        );

        // Verify servers_cache works across two calls (only 1 additional HTTP call)
        let s1 = svc.get_server_status(false).await.unwrap();
        let s2 = svc.get_server_status(false).await.unwrap();
        assert_eq!(s1.groups.len(), 1);
        assert_eq!(s2.groups.len(), 1);
        assert_eq!(transport.calls.load(Ordering::SeqCst), 5);
    }

    #[tokio::test]
    async fn squad_memory_persists_across_steam_ea_name_mismatch_and_annotates_leaderboard() {
        let lb_html = r#"
        <html><body>
          <a class="ar2-r is-match" href="/SteamAlias~pc-1111">
            <span class="ar2-r__n">10</span>
            <span class="ar2-r__p">
              <span class="ar2-r__txt">
                <span class="ar2-r__nm"><b>SteamAlias</b><em class="tier-predator">Apex Predator</em></span>
                <span class="ar2-r__sub">Revenant<span class="ar2-plat">·PC</span><span class="ar2-party">TRIO</span></span>
              </span>
            </span>
            <span class="ar2-r__rp">52,000</span>
            <span class="ar2-r__d is-up">+900</span>
            <span class="ar2-r__s"><em>In match 6m</em></span>
          </a>
          <a class="ar2-r" href="/SoloPred~pc-2222">
            <span class="ar2-r__n">11</span>
            <span class="ar2-r__p">
              <span class="ar2-r__txt">
                <span class="ar2-r__nm"><b>SoloPred</b><em class="tier-predator">Apex Predator</em></span>
                <span class="ar2-r__sub">Wraith<span class="ar2-plat">·PC</span></span>
              </span>
            </span>
            <span class="ar2-r__rp">51,000</span>
            <span class="ar2-r__d is-up">+200</span>
            <span class="ar2-r__s"><em>Offline</em></span>
          </a>
        </body></html>"#;

        let lobbies_json = r#"{
            "generated_at": "2026-12-31T09:30:00Z",
            "active_lobbies": 1,
            "preds_in_match": 4,
            "lobbies": [{
                "key": "ed-100",
                "game_mode": "Ranked Leagues",
                "map_name": "E-District",
                "match_sec": 360,
                "pred_density": 14,
                "avg_ladder_pos": 80.0,
                "difficulty_score": 210,
                "difficulty_heat": 4,
                "squads_left_median": 11,
                "confirmed_stacks_present": 1,
                "members": [
                    { "name": "SteamAlias", "ladder_pos": 10, "rp": 52000, "character_name": "Revenant", "squad_group": 1 },
                    { "name": "StackMateA", "ladder_pos": 15, "rp": 50500, "character_name": "Conduit", "squad_group": 1 },
                    { "name": "StackMateB", "ladder_pos": 22, "rp": 49500, "character_name": "Bangalore", "squad_group": 1 },
                    { "name": "SoloPred", "ladder_pos": 11, "rp": 51000, "character_name": "Wraith", "squad_group": 2 }
                ]
            }]
        }"#;

        let bridge_json = r#"{
            "global": {
                "name": "EAOriginId",
                "uid": "1008877665544",
                "platform": "PC",
                "level": 500,
                "rank": {
                    "rankScore": 52000,
                    "rankName": "Apex Predator",
                    "rankDiv": 1,
                    "ladderPosPlatform": 10
                }
            },
            "realtime": {
                "isOnline": 0,
                "isInGame": 0,
                "partyFull": 0,
                "currentStateAsText": "Offline"
            },
            "legends": {
                "selected": { "LegendName": "Revenant", "data": [] },
                "all": {}
            },
            "total": { "kills": { "value": 8000 } }
        }"#;

        let search_json = r#"{
            "results": [{
                "player_uid": 1008877665544,
                "display_name": "SteamAlias",
                "platform": "PC",
                "rank_score": 52000,
                "rank_ladder_pos": 10,
                "rank": { "tier_name": "Apex Predator" },
                "character_name": "Revenant",
                "url": "/SteamAlias~pc-1111"
            }]
        }"#;

        let ar_html = r#"
        <html><body>
          <div class="pl2-hero">
            <div class="pl2-hero__id">
              <h1>SteamAlias</h1>
              <div class="pl2-hero__meta">
                <span class="pl2-tier">Apex Predator</span>
                <span>52,000 RP</span>
                <span>#10</span>
              </div>
            </div>
          </div>
          <table class="pl2-tbl--games"><tbody>
            <tr><td>3m ago</td><td><span class="pl2-lg__n">Revenant</span></td><td>+200</td><td>52,000</td><td>TRIO</td><td>E-District</td></tr>
          </tbody></table>
        </body></html>"#;

        let store = Store::open_in_memory().unwrap();
        let transport = Arc::new(MockTransport::new(vec![
            // 1. get_leaderboard -> leaderboard page
            Ok(HttpResponse {
                status: 200,
                final_url: "https://apexranked.com/?platform=PC".into(),
                body: lb_html.into(),
                retry_after_s: None,
            }),
            // 2. get_leaderboard -> get_live_lobbies (populates observed_squads + annotates live_squad_size)
            Ok(HttpResponse {
                status: 200,
                final_url: "https://apexranked.com/api/lobbies?platform=PC".into(),
                body: lobbies_json.into(),
                retry_after_s: None,
            }),
            // 3. lookup_player -> bridge (EAOriginId != SteamAlias)
            Ok(HttpResponse {
                status: 200,
                final_url: "https://api.mozambiquehe.re/bridge?player=EAOriginId&platform=PC"
                    .into(),
                body: bridge_json.into(),
                retry_after_s: None,
            }),
            // 4. lookup_player -> ApexRanked search matches UID -> SteamAlias
            Ok(HttpResponse {
                status: 200,
                final_url: "https://apexranked.com/api/search?q=EAOriginId&platform=PC".into(),
                body: search_json.into(),
                retry_after_s: None,
            }),
            // 5. lookup_player -> ApexRanked profile HTML for SteamAlias
            Ok(HttpResponse {
                status: 200,
                final_url: "https://apexranked.com/SteamAlias~pc-1111".into(),
                body: ar_html.into(),
                retry_after_s: None,
            }),
            // 6. get_leaderboard with lobbies failure still succeeds cleanly
            Ok(HttpResponse {
                status: 200,
                final_url: "https://apexranked.com/?platform=PC&page=2".into(),
                body: lb_html.into(),
                retry_after_s: None,
            }),
            Err(AppError::new(ErrorCode::Timeout, "大厅接口超时")),
        ]));

        let svc = ApexDeskService::with_custom_transport(store, transport).unwrap();
        let lb = svc.get_leaderboard(Platform::Pc, 1, true).await.unwrap();
        assert_eq!(lb.entries.len(), 2);
        assert_eq!(lb.entries[0].display_name, "SteamAlias");
        assert_eq!(lb.entries[0].live_squad_size, Some(3));
        assert_eq!(lb.entries[1].display_name, "SoloPred");
        assert_eq!(lb.entries[1].live_squad_size, None);

        // Now save API key (which clears live_cache/servers/predator, keeping lobbies_cache & SQLite observed_squads)
        svc.save_api_key("synthetic_test_key_mismatch_12345".into())
            .await
            .unwrap();
        let snap = svc
            .lookup_player(LookupRequest {
                request_id: "req-mismatch-1".into(),
                query: "EAOriginId".into(),
                kind: LookupKind::EaName,
                platform: Platform::Pc,
                mode: DataMode::Live,
                refresh: true,
            })
            .await
            .unwrap();

        // ALS primary name is EAOriginId, but SteamAlias matched live_squad AND observed_teammates!
        assert_eq!(snap.player.display_name, "EAOriginId");
        assert_eq!(snap.squad_status, SquadStatus::Available);
        assert_eq!(snap.live_squad.as_ref().unwrap().squadmates.len(), 2);
        assert_eq!(snap.observed_teammates.len(), 2);
        assert!(snap
            .observed_teammates
            .iter()
            .any(|m| m.teammate_name == "StackMateA" && m.times_seen == 1));
        assert!(snap
            .observed_teammates
            .iter()
            .any(|m| m.teammate_name == "StackMateB" && m.times_seen == 1));

        // Clear lobbies_cache so page 2 triggers a failing lobby fetch, ensuring leaderboard still succeeds
        svc.lobbies_cache.lock().await.clear();
        let _ = svc.clear_api_key().await;
        let lb2 = svc.get_leaderboard(Platform::Pc, 2, true).await.unwrap();
        assert_eq!(lb2.entries.len(), 2);
        assert_eq!(lb2.entries[0].live_squad_size, None);
    }
}
