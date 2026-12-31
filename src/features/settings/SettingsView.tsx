import { FormEvent, memo, useState } from 'react';

import type { ApiKeyStatus, AppSettings, ClearScope, StorageStatus } from '../../api/types';
import { ConfirmDialog } from '../../components/ConfirmDialog';

export interface SettingsViewProps {
  settings: AppSettings;
  apiKeyStatus: ApiKeyStatus | null;
  storageStatus: StorageStatus | null;
  onUpdateSettings: (next: AppSettings) => Promise<void>;
  onSaveApiKey: (rawKey: string) => Promise<boolean | void>;
  onClearApiKey: () => Promise<void>;
  onClearData: (scope: ClearScope) => Promise<void>;
  onOpenApiPortal?: () => void;
}

const SCOPE_META: Record<ClearScope, { title: string; desc: string }> = {
  recent_queries: {
    title: '清除最近查询列表',
    desc: '将清空最多 20 条最近搜索记录，不影响已保存快照、本机 API Key 或已导出的 PNG 战报。',
  },
  live_cache: {
    title: '清除在线缓存快照',
    desc: '将删除所有在线缓存与榜单/地图短期缓存，不影响手动导入数据或本机 API Key。',
  },
  manual_imports: {
    title: '清除手动导入快照',
    desc: '将删除所有用户手动粘贴导入的排位快照，不会删除您自行保存的外部战报文件。',
  },
  all: {
    title: '清除全部应用本地历史',
    desc: '将清空全部最近搜索、在线缓存与手动导入快照（不会删除本机 API Key 或您导出的 PNG 战报）。',
  },
};

export const SettingsView = memo(function SettingsView({
  settings,
  apiKeyStatus,
  storageStatus,
  onUpdateSettings,
  onSaveApiKey,
  onClearApiKey,
  onClearData,
  onOpenApiPortal,
}: SettingsViewProps) {
  const [pendingScope, setPendingScope] = useState<ClearScope | null>(null);
  const [keyInput, setKeyInput] = useState('');
  const [savingKey, setSavingKey] = useState(false);
  const [clearingKey, setClearingKey] = useState(false);

  async function handleSaveKey(e?: FormEvent) {
    e?.preventDefault();
    if (!keyInput.trim() || savingKey || clearingKey) return;
    setSavingKey(true);
    try {
      const ok = await onSaveApiKey(keyInput.trim());
      if (ok !== false) {
        setKeyInput('');
      }
    } finally {
      setSavingKey(false);
    }
  }

  async function handleClearKey() {
    if (clearingKey || savingKey) return;
    setClearingKey(true);
    try {
      await onClearApiKey();
    } finally {
      setClearingKey(false);
    }
  }

  return (
    <div className="page-stack" style={{ maxWidth: 940 }}>
      {storageStatus?.degraded_in_memory && (
        <div className="banner banner-warn" role="alert">
          <div>
            <strong style={{ fontWeight: 600 }}>本地历史暂时不可用（内存降级模式）</strong>
            <p className="hint-text" style={{ marginTop: 3 }}>
              {storageStatus.message ?? '无法读写本机 SQLite 数据库，原文件已保留，当前会话数据不会落盘。'}
            </p>
          </div>
        </div>
      )}

      {/* Local API Key Manager (stored strictly in %APPDATA%, NEVER in repo/Git!) */}
      <section className="card" aria-label="ALS 官方 API Key 配置">
        <div className="card-header">
          <div style={{ minWidth: 0, flex: '1 1 320px' }}>
            <h3 style={{ margin: '0 0 4px', fontSize: 16, fontWeight: 600 }}>
              ALS 官方 API Key（仅存本机）
            </h3>
            <p className="hint-text" style={{ lineHeight: 1.55 }}>
              用于查询 EA 玩家档案、全英雄统计、封禁状态、地图轮换、猎杀门槛与服务器状态。密钥仅保存于当前 Windows 用户目录（
              <code className="mono">%APPDATA%\com.dxcqaq.apexdesk\als-api.key</code>
              ），绝不写入 Git 仓库或日志。
            </p>
          </div>
          {apiKeyStatus?.configured ? (
            <span className="badge badge-pos" style={{ fontWeight: 500 }}>
              已生效 · {apiKeyStatus.masked_hint ?? '••••'}
            </span>
          ) : (
            <span className="badge badge-warn" style={{ fontWeight: 500 }}>
              未配置
            </span>
          )}
        </div>

        <form
          onSubmit={(e) => void handleSaveKey(e)}
          className="row-actions"
          style={{ gap: 10, alignItems: 'stretch' }}
        >
          <input
            type="password"
            className="text-input mono"
            style={{ maxWidth: 420 }}
            value={keyInput}
            onChange={(e) => setKeyInput(e.target.value)}
            placeholder="输入新的 apexlegendsapi.com API Key（输入隐藏）"
            aria-label="输入 ALS API Key"
            autoComplete="off"
          />
          <button
            type="submit"
            className="btn btn-primary"
            disabled={savingKey || clearingKey || !keyInput.trim()}
          >
            {savingKey ? '保存中…' : '保存至本机'}
          </button>
          {apiKeyStatus?.configured && (
            <button
              type="button"
              className="btn btn-danger"
              disabled={clearingKey || savingKey}
              onClick={() => void handleClearKey()}
            >
              {clearingKey ? '移除中…' : '移除本机 Key'}
            </button>
          )}
        </form>

        {/* Free API Key Application Guide & Unlocked Data Capabilities */}
        <div className="api-guide-box" aria-label="ALS API Key 免费申请指南与数据范围">
          <div
            style={{
              display: 'flex',
              alignItems: 'flex-start',
              justifyContent: 'space-between',
              gap: 12,
              flexWrap: 'wrap',
              marginBottom: 14,
            }}
          >
            <div style={{ minWidth: 0, flex: '1 1 280px' }}>
              <h4 style={{ margin: '0 0 3px', fontSize: 14, fontWeight: 600 }}>
                如何免费申请个人 ALS API Key
              </h4>
              <p className="hint-text">
                按以下 3 步免费开通，几分钟即可在本地解锁全平台实时档案与官方全量数据。
              </p>
            </div>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={() => onOpenApiPortal?.()}
            >
              前往官网免费申请 API Key →
            </button>
          </div>

          <ol className="api-guide-steps" style={{ listStyle: 'none', paddingLeft: 0 }}>
            <li className="api-guide-step">
              <span className="api-step-num" aria-hidden="true">
                1
              </span>
              <span>
                打开官方开发者门户{' '}
                <code className="mono">https://portal.apexlegendsapi.com/</code>{' '}
                免费注册/登录（无需绑定 EA 游戏账号密码，几分钟即可开通）。
              </span>
            </li>
            <li className="api-guide-step">
              <span className="api-step-num" aria-hidden="true">
                2
              </span>
              <span>
                登录后在 <strong>My API Access</strong> 页面复制你专属的 32 位 API Key。
              </span>
            </li>
            <li className="api-guide-step">
              <span className="api-step-num" aria-hidden="true">
                3
              </span>
              <span>
                粘贴到上方密码框并点击「保存至本机」——密钥仅保存在当前 Windows 用户目录（
                <code className="mono">%APPDATA%\com.dxcqaq.apexdesk\als-api.key</code>
                ），绝不上传服务器或写入 Git 仓库。
              </span>
            </li>
          </ol>

          <div className="api-scope-grid">
            <div className="api-scope-col">
              <h4 style={{ margin: '0 0 8px', fontSize: 13, fontWeight: 600, color: 'var(--rp-pos)' }}>
                配置 API Key 后可查（官方实时全量数据）
              </h4>
              <ul className="api-scope-list">
                <li>全平台（PC / PS4 / Xbox / Switch）按 EA ID 或数字 UID 直查玩家实时档案</li>
                <li>
                  官方头像、全幅英雄横幅与全身立绘、俱乐部标签、等级与声望进度、实时在线状态与封禁状态
                </li>
                <li>
                  全英雄追踪器画廊（含全球排名百分位）、皮肤/边框/姿势稀有度、账号与赛季徽章、生涯击杀/伤害/胜场/爆头/复活/处决/K/D
                </li>
                <li>
                  四平台实时 <code className="mono">#750</code> 猎杀门槛、4 队列官方高清地图壁纸倒计时、EA/Apex 全球服务器延迟状态
                </li>
              </ul>
            </div>

            <div className="api-scope-col">
              <h4
                style={{
                  margin: '0 0 8px',
                  fontSize: 13,
                  fontWeight: 600,
                  color: 'var(--text-secondary)',
                }}
              >
                不配置 Key 也能查（公开榜单与本地工具）
              </h4>
              <ul className="api-scope-list">
                <li>PC / PS4 / Xbox Top 750 实时猎杀排行榜与点击直查</li>
                <li>「实时车队」进行中对局与确认同队队友侦察（自动记录近期观测到的同队队友）</li>
                <li>榜内玩家 7 日排位明细、RP 走势、上分会话分析、单/双/三排分布与历史赛季段位</li>
                <li>手动粘贴补录个人排位记录、纯文本与 1200×675 匿名 PNG 战报导出</li>
              </ul>
            </div>
          </div>
        </div>
      </section>

      <section className="card" aria-label="隐私与本地记录设置">
        <div className="card-header" style={{ marginBottom: 6 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 16, fontWeight: 600 }}>隐私与记录偏好</h3>
            <p className="hint-text" style={{ marginTop: 3 }}>
              控制本地查询历史留存与战报导出的默认隐私保护行为
            </p>
          </div>
        </div>

        <div className="toggle-row">
          <div>
            <strong style={{ fontWeight: 600 }}>记录最近查询</strong>
            <p className="hint-text" style={{ marginTop: 2 }}>
              关闭后不再向本地最近查询列表写入新的搜索记录。
            </p>
          </div>
          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <input
              type="checkbox"
              aria-label="记录最近查询"
              checked={settings.record_recent_queries}
              onChange={(e) =>
                void onUpdateSettings({
                  ...settings,
                  record_recent_queries: e.target.checked,
                })
              }
            />
            <span
              style={{
                fontSize: 12.5,
                fontWeight: 500,
                color: settings.record_recent_queries ? 'var(--text-primary)' : 'var(--text-muted)',
              }}
            >
              {settings.record_recent_queries ? '已开启' : '已关闭'}
            </span>
          </label>
        </div>

        <div className="toggle-row" style={{ borderBottom: 'none', paddingBottom: 2 }}>
          <div>
            <strong style={{ fontWeight: 600 }}>战报默认开启匿名模式</strong>
            <p className="hint-text" style={{ marginTop: 2 }}>
              开启后，战报预览默认以“匿名玩家”隐藏原昵称与账号标识。
            </p>
          </div>
          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              cursor: 'pointer',
              flexShrink: 0,
            }}
          >
            <input
              type="checkbox"
              aria-label="战报默认开启匿名模式"
              checked={settings.default_anonymous_share}
              onChange={(e) =>
                void onUpdateSettings({
                  ...settings,
                  default_anonymous_share: e.target.checked,
                })
              }
            />
            <span
              style={{
                fontSize: 12.5,
                fontWeight: 500,
                color: settings.default_anonymous_share
                  ? 'var(--text-primary)'
                  : 'var(--text-muted)',
              }}
            >
              {settings.default_anonymous_share ? '已开启' : '已关闭'}
            </span>
          </label>
        </div>
      </section>

      <section className="card" aria-label="本地数据管理">
        <div className="card-header" style={{ marginBottom: 10 }}>
          <div>
            <h3 style={{ margin: '0 0 4px', fontSize: 16, fontWeight: 600 }}>
              清除本地缓存与历史
            </h3>
            <p className="hint-text">
              所有清理操作均需二次确认，仅清理 SQLite 缓存与历史，绝不删除本机 API Key 或用户自行导出的 PNG 战报。
            </p>
          </div>
        </div>

        <div className="row-actions" style={{ gap: 10 }}>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setPendingScope('recent_queries')}
          >
            清除最近查询
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setPendingScope('live_cache')}
          >
            清除在线缓存
          </button>
          <button
            type="button"
            className="btn btn-sm"
            onClick={() => setPendingScope('manual_imports')}
          >
            清除手动导入
          </button>
          <button
            type="button"
            className="btn btn-sm btn-danger"
            onClick={() => setPendingScope('all')}
          >
            清除全部本地数据
          </button>
        </div>
      </section>

      <ConfirmDialog
        open={pendingScope !== null}
        title={pendingScope ? SCOPE_META[pendingScope].title : ''}
        description={pendingScope ? SCOPE_META[pendingScope].desc : ''}
        confirmLabel="确认清除"
        danger={pendingScope === 'all'}
        onCancel={() => setPendingScope(null)}
        onConfirm={() => {
          const scope = pendingScope;
          setPendingScope(null);
          if (scope) void onClearData(scope);
        }}
      />
    </div>
  );
});
