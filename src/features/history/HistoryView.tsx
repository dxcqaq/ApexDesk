import { memo } from 'react';

import { formatLocalDateTime, formatThousands } from '../../api/legends';
import type { CachedSnapshotSummary, RecentQueryEntry } from '../../api/types';
import { RankEmblem } from '../../components/RankEmblem';
import { SafeImage } from '../../components/SafeImage';

export interface HistoryViewProps {
  recent: RecentQueryEntry[];
  cachedSnapshots: CachedSnapshotSummary[];
  onOpenRecent: (entry: RecentQueryEntry) => void;
  onRemoveRecent: (id: string) => void;
  onOpenCached: (summary: CachedSnapshotSummary) => void;
  onOpenImport: () => void;
}

function nsTag(ns: CachedSnapshotSummary['namespace']): string {
  switch (ns) {
    case 'live':
      return '在线缓存';
    case 'manual_import':
      return '用户手动导入';
    case 'sample':
      return '历史归档';
  }
}

export const HistoryView = memo(function HistoryView({
  recent,
  cachedSnapshots,
  onOpenRecent,
  onRemoveRecent,
  onOpenCached,
  onOpenImport,
}: HistoryViewProps) {
  return (
    <div className="page-stack">
      <section className="card" aria-label="最近查询记录">
        <div className="card-header">
          <div>
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>
              最近查询（{recent.length}/20 · 按账号去重）
            </h3>
            <p className="hint-text" style={{ marginTop: 4 }}>
              重启应用后自动保留；可在“设置”中关闭记录或批量清除
            </p>
          </div>
          <button type="button" className="btn btn-sm btn-primary" onClick={onOpenImport}>
            手动粘贴导入
          </button>
        </div>

        {recent.length === 0 ? (
          <div
            style={{
              padding: '16px 0 4px',
              borderTop: '1px solid var(--border-subtle)',
            }}
          >
            <p className="hint-text">
              暂无最近查询记录。在顶部搜索框查询玩家或点击猎杀榜条目后将自动记录。
            </p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="match-table">
              <thead>
                <tr>
                  <th>玩家</th>
                  <th>模式 / 来源</th>
                  <th>段位</th>
                  <th className="num-col">RP</th>
                  <th className="col-secondary">最近使用</th>
                  <th className="num-col">操作</th>
                </tr>
              </thead>
              <tbody>
                {recent.map((item) => (
                  <tr key={item.id} onClick={() => onOpenRecent(item)}>
                    <td>
                      <div className="legend-cell" style={{ gap: 11 }}>
                        <div
                          style={{
                            width: 36,
                            height: 36,
                            borderRadius: 8,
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
                            src={item.avatar_url}
                            alt={`${item.display_name} 头像`}
                            style={{ width: '100%', height: '100%', objectFit: 'cover' }}
                            fallback={<RankEmblem rank={item.rank} size={30} />}
                          />
                        </div>
                        <div style={{ minWidth: 0 }}>
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'baseline',
                              gap: 7,
                              flexWrap: 'wrap',
                            }}
                          >
                            <strong style={{ fontSize: 13.5, fontWeight: 600 }}>
                              {item.display_name}
                            </strong>
                            <span
                              style={{
                                fontSize: 11.5,
                                fontWeight: 500,
                                color: 'var(--text-muted)',
                              }}
                            >
                              {item.platform}
                            </span>
                          </div>
                          <div className="hint-text mono" style={{ marginTop: 2 }}>
                            {item.profile_key}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          fontSize: 12.5,
                          color:
                            item.namespace === 'manual_import'
                              ? 'var(--warn-amber)'
                              : 'var(--text-secondary)',
                        }}
                      >
                        <span
                          className={`dot ${
                            item.namespace === 'manual_import' ? 'dot-partial' : 'dot-ok'
                          }`}
                          aria-hidden="true"
                        />
                        {nsTag(item.namespace)}
                      </span>
                    </td>
                    <td style={{ color: 'var(--text-secondary)' }}>{item.rank ?? '未记录'}</td>
                    <td className="num-col tabular num-display" style={{ fontWeight: 600 }}>
                      {formatThousands(item.current_rp)}
                    </td>
                    <td
                      className="col-secondary tabular"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {formatLocalDateTime(item.last_used_utc)}
                    </td>
                    <td className="num-col" onClick={(e) => e.stopPropagation()}>
                      <div className="row-actions" style={{ justifyContent: 'flex-end', gap: 6 }}>
                        <button
                          type="button"
                          className="btn btn-sm"
                          onClick={() => onOpenRecent(item)}
                        >
                          查看
                        </button>
                        <button
                          type="button"
                          className="btn btn-sm btn-ghost"
                          onClick={() => onRemoveRecent(item.id)}
                          aria-label={`删除 ${item.display_name} 的最近记录`}
                        >
                          删除
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section className="card" aria-label="本地已保存快照">
        <div className="card-header">
          <div>
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>
              本地持久化快照（{cachedSnapshots.length} 份 · 断网可直接重开）
            </h3>
            <p className="hint-text" style={{ marginTop: 4 }}>
              在线查询缓存与用户手动导入快照严格分命名空间存储，互不覆盖。
            </p>
          </div>
        </div>

        {cachedSnapshots.length === 0 ? (
          <div
            style={{
              padding: '16px 0 4px',
              borderTop: '1px solid var(--border-subtle)',
            }}
          >
            <p className="hint-text">
              本地尚未保存任何在线缓存或手动导入快照。可通过在线档案查询或“粘贴导入”保存。
            </p>
          </div>
        ) : (
          <div className="table-wrap">
            <table className="match-table">
              <thead>
                <tr>
                  <th>玩家与档案号</th>
                  <th>命名空间</th>
                  <th>段位 / RP</th>
                  <th className="num-col">已记录局数</th>
                  <th className="col-secondary">保存时间</th>
                  <th className="num-col">操作</th>
                </tr>
              </thead>
              <tbody>
                {cachedSnapshots.map((s) => (
                  <tr
                    key={`${s.composite_key}-${s.season ?? 'na'}-${s.split ?? 'na'}`}
                    onClick={() => onOpenCached(s)}
                  >
                    <td>
                      <div className="legend-cell" style={{ gap: 11 }}>
                        <RankEmblem rank={s.rank} size={30} />
                        <div style={{ minWidth: 0 }}>
                          <div
                            style={{
                              display: 'flex',
                              alignItems: 'baseline',
                              gap: 7,
                              flexWrap: 'wrap',
                            }}
                          >
                            <strong style={{ fontSize: 13.5, fontWeight: 600 }}>
                              {s.display_name}
                            </strong>
                            <span
                              style={{
                                fontSize: 11.5,
                                fontWeight: 500,
                                color: 'var(--text-muted)',
                              }}
                            >
                              {s.platform}
                            </span>
                            {s.season && s.split && (
                              <span className="hint-text">
                                · S{s.season} 第 {s.split} 赛段
                              </span>
                            )}
                          </div>
                          <div className="hint-text mono" style={{ marginTop: 2 }}>
                            {s.profile_key}
                          </div>
                        </div>
                      </div>
                    </td>
                    <td>
                      <span
                        style={{
                          display: 'inline-flex',
                          alignItems: 'center',
                          gap: 6,
                          fontSize: 12.5,
                          color:
                            s.namespace === 'manual_import'
                              ? 'var(--warn-amber)'
                              : 'var(--rp-pos)',
                        }}
                      >
                        <span
                          className={`dot ${
                            s.namespace === 'manual_import' ? 'dot-partial' : 'dot-ok'
                          }`}
                          aria-hidden="true"
                        />
                        {nsTag(s.namespace)}
                      </span>
                    </td>
                    <td className="tabular">
                      <span style={{ color: 'var(--text-secondary)' }}>{s.rank ?? '未记录'}</span>
                      <span style={{ color: 'var(--text-muted)' }}> · </span>
                      <strong className="num-display" style={{ fontWeight: 600 }}>
                        {formatThousands(s.current_rp)}
                      </strong>
                    </td>
                    <td className="num-col tabular">{s.card_count} 条</td>
                    <td
                      className="col-secondary tabular"
                      style={{ color: 'var(--text-secondary)' }}
                    >
                      {formatLocalDateTime(s.updated_at_utc)}
                    </td>
                    <td className="num-col" onClick={(e) => e.stopPropagation()}>
                      <button
                        type="button"
                        className="btn btn-sm"
                        onClick={() => onOpenCached(s)}
                      >
                        离线打开
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
});
