import { useEffect } from 'react';

import { formatLocalDateTime } from '../api/legends';
import type { OpenSourceTarget, ProviderHealth } from '../api/types';

interface ProviderHealthModalProps {
  open: boolean;
  items: ProviderHealth[];
  onClose: () => void;
  onOpenExternal: (target: OpenSourceTarget) => void;
}

function stateBadge(state: ProviderHealth['state']) {
  switch (state) {
    case 'available':
      return <span className="badge badge-pos">可用</span>;
    case 'partial':
      return <span className="badge badge-warn">部分可用</span>;
    case 'rate_limited':
      return <span className="badge badge-neg">限流冷却</span>;
    case 'verification_required':
      return <span className="badge badge-neg">需网页验证</span>;
    case 'unavailable':
      return <span className="badge">暂不可直读</span>;
  }
}

export function ProviderHealthModal({
  open,
  items,
  onClose,
  onOpenExternal,
}: ProviderHealthModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div
      className="modal-backdrop"
      role="dialog"
      aria-modal="true"
      aria-label="数据来源健康状态"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="modal">
        <div className="card-header" style={{ marginBottom: 4 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 16 }}>数据来源健康与能力边界</h3>
            <p className="hint-text" style={{ marginTop: 4 }}>
              账号档案、地图轮换、猎杀门槛与服务器状态来自 ALS 官方 API（含 <code className="mono">/servers</code>）；
              实时猎杀对局与车队队友追踪来自 <code className="mono">apexranked.com/api/lobbies</code> 与公开排位页。本机 API Key 仅存本地，绝不上传或写入仓库。
            </p>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            关闭 (Esc)
          </button>
        </div>

        <div
          style={{
            display: 'grid',
            gridTemplateColumns: 'repeat(auto-fit, minmax(220px, 1fr))',
            gap: 10,
          }}
        >
          <div
            style={{
              padding: '11px 13px',
              borderRadius: 'var(--radius-sm)',
              background: 'rgba(11, 14, 21, 0.72)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--info-blue)' }}>
              ALS 官方 API（含 /servers）
            </div>
            <p className="hint-text" style={{ marginTop: 4, lineHeight: 1.5 }}>
              EA ID / UID 实时战绩、全英雄追踪器、徽章与装扮、封禁状态、地图轮换、猎杀线以及 EA / Origin 各区服务器健康延迟（<code className="mono">/servers</code>）。
            </p>
          </div>

          <div
            style={{
              padding: '11px 13px',
              borderRadius: 'var(--radius-sm)',
              background: 'rgba(11, 14, 21, 0.72)',
              border: '1px solid var(--border-subtle)',
            }}
          >
            <div style={{ fontSize: 12.5, fontWeight: 700, color: 'var(--rp-pos)' }}>
              实时对局与车队追踪（api/lobbies）
            </div>
            <p className="hint-text" style={{ marginTop: 4, lineHeight: 1.5 }}>
              基于 <code className="mono">apexranked.com/api/lobbies</code> 与 Top 750 猎杀榜提供正在进行的猎杀对局大厅、实时车队队友、7 日上分统计、单/双/三排分布与赛季结算记录。
            </p>
          </div>
        </div>

        <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
          {items.map((item) => (
            <div
              key={item.source}
              style={{
                padding: '13px 15px',
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border-subtle)',
                display: 'flex',
                flexDirection: 'column',
                gap: 5,
              }}
            >
              <div className="row-actions" style={{ justifyContent: 'space-between' }}>
                <strong style={{ fontSize: 13.5 }}>{item.label}</strong>
                {stateBadge(item.state)}
              </div>
              <div style={{ fontSize: 12.5, color: 'var(--text-secondary)' }}>
                能力：{item.capability}
              </div>
              <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{item.detail}</div>
              {item.cooldown_until_utc && (
                <div style={{ fontSize: 12, color: 'var(--rp-neg)' }}>
                  冷却解除时间：{formatLocalDateTime(item.cooldown_until_utc)}
                </div>
              )}
            </div>
          ))}
        </div>

        <div
          className="row-actions"
          style={{
            borderTop: '1px solid var(--border-subtle)',
            paddingTop: 12,
            justifyContent: 'space-between',
          }}
        >
          <span className="hint-text">受控外部参考链接：</span>
          <div className="row-actions">
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => onOpenExternal('als_current_map')}
            >
              ALS 地图页
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => onOpenExternal('tracker_home')}
            >
              Apex Tracker
            </button>
            <button
              type="button"
              className="btn btn-sm"
              onClick={() => onOpenExternal('apex_ranked_lobbies')}
            >
              ApexRanked Lobbies
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
