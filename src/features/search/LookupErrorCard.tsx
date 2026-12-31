import { memo } from 'react';

import { formatThousands } from '../../api/legends';
import type { AppError, LookupKind, OpenSourceTarget, PlayerCandidate } from '../../api/types';

export interface LookupErrorCardProps {
  error: AppError;
  query: string;
  kind: LookupKind;
  onSelectCandidate: (candidate: PlayerCandidate) => void;
  onBackToDashboard: () => void;
  onOpenExternal: (target: OpenSourceTarget, identifier: string | null) => void;
  onOpenImport: () => void;
}

function resolveErrorTitle(code: AppError['code']): string {
  switch (code) {
    case 'ambiguous':
      return '找到多个可能的同名账号，请先选择';
    case 'not_found':
      return '未找到玩家';
    case 'rate_limited':
      return '请求频率受限，请稍候再试';
    case 'verification_required':
      return '需要有效本机 API Key 或鉴权';
    default:
      return '在线查询未完成';
  }
}

export const LookupErrorCard = memo(function LookupErrorCard({
  error,
  query,
  kind,
  onSelectCandidate,
  onBackToDashboard,
  onOpenExternal,
  onOpenImport,
}: LookupErrorCardProps) {
  const trimmedQuery = query.trim();

  return (
    <section className="card" role="alert" aria-label="查询异常与恢复提示">
      <div className="card-header" style={{ marginBottom: 8 }}>
        <div>
          <h3 style={{ margin: 0, fontSize: 15, color: 'var(--rp-neg)' }}>
            {resolveErrorTitle(error.code)}
          </h3>
          <p style={{ margin: '6px 0 0', color: 'var(--text-secondary)' }}>{error.message}</p>
        </div>
      </div>

      {error.candidates.length > 0 && (
        <div style={{ display: 'flex', flexDirection: 'column', gap: 8, marginBottom: 12 }}>
          {error.candidates.map((c) => (
            <div
              key={`${c.source}-${c.profile_key}`}
              style={{
                padding: 10,
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-elevated)',
                border: '1px solid var(--border-subtle)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'space-between',
                gap: 10,
              }}
            >
              <div>
                <strong>{c.display_name}</strong> · {c.platform} · {c.source_label} ·{' '}
                <code className="mono">{c.profile_key}</code>
                <div className="hint-text">
                  {c.rank ?? '段位未知'} · {formatThousands(c.current_rp)} RP · {c.note}
                </div>
              </div>
              <button
                type="button"
                className="btn btn-sm btn-primary"
                onClick={() => onSelectCandidate(c)}
              >
                选择此账号
              </button>
            </div>
          ))}
        </div>
      )}

      <div className="row-actions">
        <button type="button" className="btn btn-sm" onClick={onBackToDashboard}>
          返回总览
        </button>
        {trimmedQuery && (
          <button
            type="button"
            className="btn btn-sm"
            onClick={() =>
              onOpenExternal(
                kind === 'ea_name' ? 'als_profile_name' : 'als_profile_uid',
                trimmedQuery,
              )
            }
          >
            打开原站查看
          </button>
        )}
        <button type="button" className="btn btn-sm btn-primary" onClick={onOpenImport}>
          粘贴补录战绩
        </button>
      </div>
    </section>
  );
});

LookupErrorCard.displayName = 'LookupErrorCard';
