import { memo, useCallback, useEffect, useRef, useState } from 'react';

import type { ApexDeskApi } from '../../api/client';
import { formatLocalTimeShort, formatMapName, translateGameMode } from '../../api/legends';
import type {
  AppError,
  MapRotationSnapshot,
  OpenSourceTarget,
  RotationMode,
  ServerStatusSnapshot,
} from '../../api/types';
import { MapCountdown } from '../../components/MapCountdown';
import { SafeImage } from '../../components/SafeImage';

export interface RotationViewProps {
  api: ApexDeskApi;
  nowProvider?: () => number;
  onOpenExternal: (target: OpenSourceTarget) => void;
}

const SPACE_OR_HYPHEN_RE = /[\s-]+/g;
const WHITESPACE_RE = /\s+/g;
const SEPARATOR_RE = /[\s_-]+/g;

const MODE_META: Record<RotationMode, { title: string; accent: string; target: OpenSourceTarget }> = {
  br_ranked: { title: 'BR 排位地图', accent: '#e5484d', target: 'als_ranked_map' },
  br_pubs: { title: 'BR 匹配地图', accent: '#2dd4bf', target: 'als_current_map' },
  ltm: { title: '混合模式 / LTM', accent: '#38bdf8', target: 'als_current_map' },
  wildcard: { title: '狂野模式 / Wildcard', accent: '#a78bfa', target: 'als_current_map' },
};

const SERVER_GROUP_ZH: Record<string, string> = {
  origin_login: 'EA / Origin 登录节点',
  ea_novafusion: 'EA 战局匹配服务',
  ea_accounts: 'EA 账号认证服务',
  apexoauth_crossplay: 'Apex 跨平台认证 (Crossplay)',
  selfcoretest: '核心节点连通性',
  otherplatforms: '主机平台 (PlayStation / Xbox)',
};

const SERVER_REGION_ZH: Record<string, string> = {
  asia: '亚洲',
  'eu-west': '西欧',
  eu_west: '西欧',
  'eu-east': '东欧',
  eu_east: '东欧',
  'us-west': '美西',
  us_west: '美西',
  'us-central': '美中',
  us_central: '美中',
  'us-east': '美东',
  us_east: '美东',
  southamerica: '南美',
  'south-america': '南美',
  south_america: '南美',
  'playstation-network': 'PlayStation 网络',
  playstation_network: 'PlayStation 网络',
  'xbox-live': 'Xbox Live',
  xbox_live: 'Xbox Live',
};

function formatServerGroupName(raw: string): string {
  const key = raw.trim().toLowerCase().replace(SPACE_OR_HYPHEN_RE, '_');
  return SERVER_GROUP_ZH[key] ?? raw;
}

function formatServerRegionName(raw: string): string {
  const cleaned = raw.trim();
  const keyHyphen = cleaned.toLowerCase().replace(WHITESPACE_RE, '-');
  const keyCompact = cleaned.toLowerCase().replace(SEPARATOR_RE, '');
  return SERVER_REGION_ZH[keyHyphen] ?? SERVER_REGION_ZH[keyCompact] ?? cleaned;
}

function resolveServerStatusMeta(status: string): { dotClass: string; label: string; color: string } {
  const norm = status.trim().toUpperCase();
  if (norm === 'UP' || norm === 'OK' || norm === 'ONLINE') {
    return { dotClass: 'dot-ok', label: '正常', color: 'var(--rp-pos)' };
  }
  if (norm === 'SLOW' || norm === 'DEGRADED') {
    return { dotClass: 'dot-partial', label: '偏慢', color: 'var(--warn-amber)' };
  }
  // DOWN / OFFLINE / ERROR and any unknown status report as '异常'
  return { dotClass: 'dot-down', label: '异常', color: 'var(--rp-neg)' };
}

export const RotationView = memo(function RotationView({
  api,
  nowProvider = Date.now,
  onOpenExternal,
}: RotationViewProps) {
  const [rotations, setRotations] = useState<MapRotationSnapshot[]>([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [serverStatus, setServerStatus] = useState<ServerStatusSnapshot | null>(null);
  const [loadingServers, setLoadingServers] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);

  const rotSeqRef = useRef(0);
  const srvSeqRef = useRef(0);

  useEffect(() => {
    return () => {
      rotSeqRef.current += 1;
      srvSeqRef.current += 1;
    };
  }, []);

  const loadAll = useCallback(
    async (refresh: boolean) => {
      const seq = ++rotSeqRef.current;
      setLoading(true);
      setErrorMsg(null);
      try {
        const list = await api.getAllRotations(refresh);
        if (rotSeqRef.current !== seq) return;
        setRotations(list);
      } catch (e) {
        if (rotSeqRef.current !== seq) return;
        setErrorMsg((e as AppError).message || '暂时无法读取实时地图轮换。');
      } finally {
        if (rotSeqRef.current === seq) {
          setLoading(false);
        }
      }
    },
    [api],
  );

  const loadServers = useCallback(
    async (refresh: boolean) => {
      if (typeof api.getServerStatus !== 'function') return;
      const seq = ++srvSeqRef.current;
      setLoadingServers(true);
      setServerError(null);
      try {
        const snap = await api.getServerStatus(refresh);
        if (srvSeqRef.current !== seq) return;
        setServerStatus(snap);
      } catch (e) {
        if (srvSeqRef.current !== seq) return;
        setServerError((e as AppError).message || '暂时无法获取 EA / Apex 服务器节点状态。');
      } finally {
        if (srvSeqRef.current === seq) {
          setLoadingServers(false);
        }
      }
    },
    [api],
  );

  useEffect(() => {
    void loadAll(false);
    void loadServers(false);
  }, [loadAll, loadServers]);

  function renderCard(d: MapRotationSnapshot) {
    const meta = MODE_META[d.mode];
    const currentTitle = d.current_map ? formatMapName(d.current_map) : '当前地图暂不可用';

    return (
      <section
        key={d.mode}
        className="map-card-v3 tall"
        aria-label={meta.title}
        data-testid={`rotation-${d.mode}`}
      >
        <div className="map-card-media">
          <SafeImage
            src={d.asset_url}
            alt={currentTitle}
            className="map-card-img"
            fallback={<div className="map-card-fallback" />}
          />
          <div className="map-card-overlay-top">
            <div className="row-actions" style={{ gap: 6 }}>
              <span className="map-mode-pill" style={{ color: meta.accent }}>
                {meta.title}
              </span>
              {d.event_name && (
                <span className="map-mode-pill" title={d.event_name}>
                  {translateGameMode(d.event_name)}
                </span>
              )}
            </div>
            <button
              type="button"
              className="map-action-pill"
              onClick={() => onOpenExternal(meta.target)}
            >
              原站 →
            </button>
          </div>
        </div>

        <div className="map-card-body">
          <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
            <div className="map-card-name" title={currentTitle}>
              {currentTitle}
            </div>

            <MapCountdown
              startUtc={d.start_utc}
              endUtc={d.end_utc}
              status={d.status}
              accent={meta.accent}
              variant="detailed"
              nowProvider={nowProvider}
            />
          </div>

          <div className="map-card-footer">
            <span>
              下一张：
              <strong style={{ color: 'var(--text-primary)', fontWeight: 500 }}>
                {d.next_map ? formatMapName(d.next_map) : '来源未提供下一张地图'}
              </strong>
            </span>
            <span className="tabular" style={{ color: 'var(--text-muted)' }}>
              {d.start_utc && d.end_utc
                ? `${formatLocalTimeShort(d.start_utc)} — ${formatLocalTimeShort(d.end_utc)}`
                : '未提供完整区间'}
            </span>
          </div>
        </div>
      </section>
    );
  }

  return (
    <div className="page-stack">
      <section className="card" style={{ padding: '16px 20px' }}>
        <div className="card-header" style={{ marginBottom: 0, alignItems: 'center' }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 600, letterSpacing: '-0.015em' }}>
              实时全模式地图轮换
            </h2>
            <p className="hint-text" style={{ marginTop: 4 }}>
              排位与匹配严格分离，按本机时区精确显示 UTC 切换倒计时；到期停止计时，不凭空推演。
            </p>
          </div>
          <div className="row-actions">
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => void loadAll(true)}
              disabled={loading}
            >
              {loading ? '同步中…' : '刷新全部地图'}
            </button>
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() => onOpenExternal('als_current_map')}
            >
              打开 ALS 地图页
            </button>
          </div>
        </div>
      </section>

      {errorMsg && <div className="banner banner-error">{errorMsg}</div>}

      {rotations.length === 0 && loading && (
        <div className="card">
          <p className="hint-text">正在从官方 API 拉取地图轮换与全景壁纸…</p>
        </div>
      )}

      <div className="rotation-grid">{rotations.map(renderCard)}</div>

      {/* EA / Apex Real-Time Server Status Panel */}
      <section className="card" aria-label="EA / Apex 实时服务器状态">
        <div className="card-header" style={{ marginBottom: 16 }}>
          <div>
            <div style={{ display: 'flex', alignItems: 'baseline', gap: 10, flexWrap: 'wrap' }}>
              <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>EA / Apex 实时服务器状态</h3>
              {serverStatus?.fetched_at_utc && (
                <span className="hint-text tabular">
                  检测于 {formatLocalTimeShort(serverStatus.fetched_at_utc)}
                </span>
              )}
            </div>
            <p className="hint-text" style={{ marginTop: 4 }}>
              覆盖亚洲、欧美、跨平台及主机核心服务节点健康度与实时响应延迟。
            </p>
          </div>

          <button
            type="button"
            className="btn btn-sm"
            onClick={() => void loadServers(true)}
            disabled={loadingServers}
          >
            {loadingServers ? '检测中…' : '刷新服务器状态'}
          </button>
        </div>

        {serverError && (
          <div className="banner banner-error" style={{ marginBottom: 12 }}>
            {serverError}
          </div>
        )}

        {loadingServers && !serverStatus ? (
          <p className="hint-text">正在检测全球 EA / Apex 服务器状态…</p>
        ) : serverStatus && serverStatus.groups.length > 0 ? (
          <div className="server-grid">
            {serverStatus.groups.map((group) => (
              <div key={group.group_name} className="server-group-card">
                <div
                  className="row-actions"
                  style={{
                    justifyContent: 'space-between',
                    paddingBottom: 10,
                    borderBottom: '1px solid var(--border-subtle)',
                  }}
                >
                  <strong style={{ fontSize: 13.5, fontWeight: 600 }}>
                    {formatServerGroupName(group.group_name)}
                  </strong>
                  <span className="hint-text tabular">{group.regions.length} 个节点</span>
                </div>

                <div className="kv-list">
                  {group.regions.map((r) => {
                    const st = resolveServerStatusMeta(r.status);
                    return (
                      <div key={`${group.group_name}-${r.region}`} className="kv-row">
                        <span
                          className="kv-key"
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 8,
                            color: 'var(--text-primary)',
                            fontWeight: 500,
                          }}
                        >
                          <span className={`dot ${st.dotClass}`} />
                          <span>{formatServerRegionName(r.region)}</span>
                        </span>

                        <span
                          className="kv-val"
                          style={{
                            display: 'inline-flex',
                            alignItems: 'center',
                            gap: 12,
                            flexShrink: 0,
                          }}
                        >
                          <span style={{ fontSize: 12, fontWeight: 500, color: st.color }}>
                            {st.label}
                          </span>
                          <span
                            className="num-display"
                            style={{
                              fontSize: 13,
                              color: 'var(--text-secondary)',
                              minWidth: 48,
                              textAlign: 'right',
                            }}
                          >
                            {r.response_ms} ms
                          </span>
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        ) : (
          <p className="hint-text">暂未获取到服务器节点数据，可点击“刷新服务器状态”重试。</p>
        )}
      </section>
    </div>
  );
});
