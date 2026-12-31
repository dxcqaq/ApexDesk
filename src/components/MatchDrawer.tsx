import { useEffect } from 'react';

import {
  formatDurationMmSs,
  formatLegendName,
  formatLocalDateTime,
  formatMapName,
  formatObservedTimeLocal,
  formatSignedRp,
  formatThousands,
  translateParty,
  translateTrackerLabel,
} from '../api/legends';
import type { RankedCard, Snapshot } from '../api/types';
import { LegendAvatar, resolveLegendMeta } from './LegendAvatar';
import { SafeImage } from './SafeImage';

interface MatchDrawerProps {
  card: RankedCard | null;
  snapshot: Snapshot | null;
  onClose: () => void;
}

function originLabel(origin: RankedCard['origin']): string {
  switch (origin) {
    case 'sample_fixture':
      return '离线样本';
    case 'live_als':
      return 'Apex Legends Status 公开页';
    case 'live_apex_ranked':
      return 'ApexRanked 实时猎杀榜排位对局';
    case 'manual_import':
      return '用户手动粘贴导入';
  }
}

function evidenceOriginLabel(origin: string): string {
  switch (origin.trim().toLowerCase()) {
    case 'manual_import':
      return '手动导入';
    case 'live_apex_ranked':
      return 'ApexRanked 实时记录';
    case 'live_als':
      return 'ALS 在线记录';
    default:
      return origin;
  }
}

export function MatchDrawer({ card, snapshot, onClose }: MatchDrawerProps) {
  useEffect(() => {
    if (!card) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [card, onClose]);

  if (!card || !snapshot) return null;

  const isGain = card.rp_delta >= 0;
  const legendMeta = resolveLegendMeta(card.legend);
  const legendZh = formatLegendName(card.legend);
  const isWin = card.wins !== null && card.wins > 0;

  return (
    <div
      className="drawer-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="单局排位详情"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <aside className="drawer">
        {/* Header */}
        <div
          style={{
            display: 'flex',
            alignItems: 'flex-start',
            justifyContent: 'space-between',
            gap: 12,
            paddingBottom: 14,
            borderBottom: '1px solid var(--border-subtle)',
          }}
        >
          <div style={{ display: 'flex', alignItems: 'center', gap: 12, minWidth: 0 }}>
            <div
              style={{
                width: 48,
                height: 48,
                borderRadius: 10,
                background: 'var(--bg-inset)',
                border: '1px solid var(--border-subtle)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                overflow: 'hidden',
                flexShrink: 0,
              }}
            >
              <SafeImage
                src={card.legend_icon_url}
                alt={card.legend ? `${legendZh} 立绘` : '英雄立绘'}
                style={{ width: '100%', height: '100%', objectFit: 'contain' }}
                fallback={<LegendAvatar legend={card.legend} size={42} showCode />}
              />
            </div>
            <div style={{ minWidth: 0 }}>
              <div className="row-actions" style={{ gap: 8 }}>
                <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>
                  最近第 {card.display_order} 条 · {legendZh}
                </h3>
                {isWin && (
                  <span style={{ fontSize: 12, fontWeight: 600, color: 'var(--pred-gold)' }}>
                    吃鸡
                  </span>
                )}
              </div>
              <p className="hint-text" style={{ marginTop: 3 }}>
                {legendMeta.classZh} · 顺序仅表示快照内位置，非全局对局编号
              </p>
            </div>
          </div>
          <button type="button" className="btn btn-sm btn-ghost" onClick={onClose}>
            关闭 (Esc)
          </button>
        </div>

        {/* Hairline 2-Cell RP Summary Strip */}
        <div className="kpi-strip cols-2">
          <div className="kpi-cell">
            <div className="kpi-label">本局 RP 分差</div>
            <div style={{ marginTop: 6 }}>
              <span className={`rp-delta-pill tabular num-display ${isGain ? 'pos' : 'neg'}`}>
                {formatSignedRp(card.rp_delta)} RP
              </span>
            </div>
          </div>

          <div className="kpi-cell">
            <div className="kpi-label">赛后 RP</div>
            <div className="kpi-value tabular num-display">
              {card.rp_after !== null ? `${formatThousands(card.rp_after)} RP` : '未记录'}
            </div>
          </div>
        </div>

        {/* Clean Inline Match Context Line */}
        {(card.map || card.party || card.duration_s !== null) && (
          <div
            className="tabular"
            style={{
              display: 'flex',
              flexWrap: 'wrap',
              gap: '4px 12px',
              fontSize: 12.5,
              color: 'var(--text-secondary)',
            }}
          >
            {card.map && <span>地图：{formatMapName(card.map)}</span>}
            {card.party && (
              <span title={card.party}>组队：{translateParty(card.party)}</span>
            )}
            {card.duration_s !== null && <span>时长：{formatDurationMmSs(card.duration_s)}</span>}
          </div>
        )}

        {/* Hairline Key-Value Details */}
        <div style={{ paddingTop: 4 }}>
          <div className="kv-list">
            <div className="kv-row">
              <span className="kv-key">来源方式</span>
              <span className="kv-val">{originLabel(card.origin)}</span>
            </div>

            <div className="kv-row">
              <span className="kv-key">英雄原文</span>
              <span className="kv-val">
                {card.legend ? `${legendZh}（${card.legend}）` : '未记录'}
              </span>
            </div>

            <div className="kv-row">
              <span className="kv-key">地图</span>
              <span className="kv-val">
                {card.map ? formatMapName(card.map) : '未记录（来源未提供该局地图）'}
              </span>
            </div>

            <div className="kv-row">
              <span className="kv-key">组队规模</span>
              <span className="kv-val" title={card.party ?? undefined}>
                {card.party ? translateParty(card.party) : '未记录'}
              </span>
            </div>

            <div className="kv-row">
              <span className="kv-key">结束时间</span>
              <span
                className="kv-val tabular"
                title={card.ended_at_utc ?? card.observed_label ?? undefined}
              >
                {card.ended_at_utc
                  ? formatLocalDateTime(card.ended_at_utc)
                  : card.observed_label
                    ? formatObservedTimeLocal(card.observed_label)
                    : '未记录（来源未提供逐局结束时间戳）'}
              </span>
            </div>

            <div className="kv-row">
              <span className="kv-key">对局时长</span>
              <span className="kv-val tabular">{formatDurationMmSs(card.duration_s)}</span>
            </div>

            <div className="kv-row">
              <span className="kv-key">击杀</span>
              <span className="kv-val tabular">
                {card.kills !== null ? card.kills : '未记录（未检测到独立 Kills 字段）'}
              </span>
            </div>

            <div className="kv-row">
              <span className="kv-key">单局总伤害</span>
              <span className="kv-val tabular">
                {card.damage !== null
                  ? formatThousands(card.damage)
                  : '未记录（未装备独立伤害追踪器或页面未提供单独 Damage 字段）'}
              </span>
            </div>

            <div className="kv-row" style={{ alignItems: 'flex-start' }}>
              <span className="kv-key">逐局队友</span>
              <span className="kv-val" style={{ textAlign: card.teammates.status === 'named' ? 'left' : 'right' }}>
                {card.teammates.status === 'hidden' &&
                  '来源已隐藏名单（账号 Squad 页未公开名单，不按同英雄或大厅推算队友）'}
                {card.teammates.status === 'unknown' &&
                  '名单不可用（来源未提供绑定到本局的队友证据，不视为单排；若玩家正处于受追踪排位对局，可在总览查看实时车队）'}
                {card.teammates.status === 'named' && (
                  <ul style={{ margin: 0, paddingLeft: 16 }}>
                    {card.teammates.members.map((m, i) => (
                      <li key={`${m.display_name}-${i}`}>
                        {m.display_name}
                        {m.verified_uid ? `（UID: ${m.verified_uid}）` : '（UID 未记录）'} · 证据：
                        {evidenceOriginLabel(m.evidence_origin)}
                      </li>
                    ))}
                  </ul>
                )}
              </span>
            </div>
          </div>
        </div>

        {/* Hairline Weapon / Specialized Tracker Notes */}
        {card.weapon_damage_notes.length > 0 && (
          <div
            style={{
              paddingTop: 14,
              borderTop: '1px solid var(--border-subtle)',
            }}
          >
            <div
              style={{
                fontSize: 12,
                fontWeight: 600,
                color: 'var(--text-secondary)',
                marginBottom: 8,
              }}
            >
              仅检测到的武器/专项追踪器（未计入单局总伤害）
            </div>
            <div className="kv-list">
              {card.weapon_damage_notes.map((w, idx) => (
                <div key={`${w.label}-${idx}`} className="kv-row">
                  <span className="kv-key" title={w.label}>
                    {translateTrackerLabel(w.label)}
                  </span>
                  <strong className="kv-val tabular num-display">
                    {formatThousands(w.value)}
                  </strong>
                </div>
              ))}
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
