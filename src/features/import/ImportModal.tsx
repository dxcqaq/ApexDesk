import { useEffect, useRef, useState } from 'react';

import type { ApexDeskApi } from '../../api/client';
import {
  formatDurationMmSs,
  formatLegendName,
  formatSignedRp,
  formatThousands,
} from '../../api/legends';
import type { AppError, ImportPreviewResult, Snapshot } from '../../api/types';
import { useModalDialog } from '../../hooks/useModalDialog';

interface ImportModalProps {
  open: boolean;
  api: ApexDeskApi;
  initialDisplayName?: string;
  initialProfileKey?: string;
  initialRank?: string;
  initialCurrentRp?: number | null;
  onClose: () => void;
  onImported: (snapshot: Snapshot) => void;
}

const MAX_IMPORT_CHARS = 120_000;
const PROFILE_KEY_RE = /^\d{1,32}$/;
const COMMA_RE = /,/g;
const DIGITS_ONLY_RE = /^\d+$/;

export function ImportModal({
  open,
  api,
  initialDisplayName = '',
  initialProfileKey = '',
  initialRank = '',
  initialCurrentRp = null,
  onClose,
  onImported,
}: ImportModalProps) {
  const [displayName, setDisplayName] = useState(initialDisplayName);
  const [profileKey, setProfileKey] = useState(initialProfileKey);
  const [rank, setRank] = useState(initialRank);
  const [currentRpText, setCurrentRpText] = useState(
    initialCurrentRp !== null ? String(initialCurrentRp) : '',
  );
  const [rawText, setRawText] = useState('');
  const [preview, setPreview] = useState<ImportPreviewResult | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const previewSeqRef = useRef(0);
  const isOpenRef = useRef(open);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  isOpenRef.current = open;

  useModalDialog(open, onClose, dialogRef);

  useEffect(() => {
    isOpenRef.current = open;
    previewSeqRef.current += 1;
    if (!open) {
      setBusy(false);
      return;
    }
    setDisplayName(initialDisplayName);
    setProfileKey(initialProfileKey);
    setRank(initialRank);
    setCurrentRpText(initialCurrentRp !== null ? String(initialCurrentRp) : '');
    setRawText('');
    setPreview(null);
    setErrorMsg(null);
    setBusy(false);
  }, [open, initialDisplayName, initialProfileKey, initialRank, initialCurrentRp]);

  useEffect(() => {
    return () => {
      isOpenRef.current = false;
      previewSeqRef.current += 1;
    };
  }, []);

  if (!open) return null;

  const parseValidatedProfileKey = (): { value: string | null; error: string | null } => {
    const trimmed = profileKey.trim();
    if (!trimmed) return { value: null, error: null };
    if (!PROFILE_KEY_RE.test(trimmed)) {
      return { value: null, error: 'ALS 数字档案号仅支持 1–32 位纯数字。' };
    }
    return { value: trimmed, error: null };
  };

  const parseValidatedRp = (): { value: number | null; error: string | null } => {
    const cleaned = currentRpText.trim().replace(COMMA_RE, '');
    if (!cleaned) return { value: null, error: null };
    if (!DIGITS_ONLY_RE.test(cleaned)) {
      return { value: null, error: '当前 RP 仅支持非负整数（如 12264 或 12,264）。' };
    }
    const n = Number(cleaned);
    if (!Number.isSafeInteger(n)) {
      return { value: null, error: '当前 RP 数值超出有效范围。' };
    }
    return { value: n, error: null };
  };

  async function handlePreview() {
    setErrorMsg(null);
    if (rawText.length > MAX_IMPORT_CHARS) {
      setErrorMsg(`粘贴内容超过 ${MAX_IMPORT_CHARS.toLocaleString()} 字符上限，请精简后再试。`);
      return;
    }
    const pkCheck = parseValidatedProfileKey();
    if (pkCheck.error) {
      setErrorMsg(pkCheck.error);
      return;
    }
    const rpCheck = parseValidatedRp();
    if (rpCheck.error) {
      setErrorMsg(rpCheck.error);
      return;
    }

    const seq = ++previewSeqRef.current;
    setBusy(true);
    try {
      const res = await api.previewImport({
        raw_text: rawText,
        platform: 'PC',
        display_name: displayName.trim() || null,
        profile_key: pkCheck.value,
        rank: rank.trim() || null,
        current_rp: rpCheck.value,
      });
      if (previewSeqRef.current !== seq || !isOpenRef.current) return;
      setPreview(res);
    } catch (e) {
      if (previewSeqRef.current !== seq || !isOpenRef.current) return;
      const err = e as AppError;
      setPreview(null);
      setErrorMsg(err.message || '解析预览失败。');
    } finally {
      if (previewSeqRef.current === seq && isOpenRef.current) {
        setBusy(false);
      }
    }
  }

  async function handleConfirm() {
    setErrorMsg(null);
    if (!displayName.trim()) {
      setErrorMsg('请先填写玩家昵称，再确认保存手动导入记录。');
      return;
    }
    const pkCheck = parseValidatedProfileKey();
    if (pkCheck.error) {
      setErrorMsg(pkCheck.error);
      return;
    }
    const rpCheck = parseValidatedRp();
    if (rpCheck.error) {
      setErrorMsg(rpCheck.error);
      return;
    }

    const seq = ++previewSeqRef.current;
    setBusy(true);
    try {
      const snap = await api.confirmImport({
        display_name: displayName.trim(),
        profile_key: pkCheck.value,
        verified_uid: null,
        platform: 'PC',
        rank: rank.trim() || null,
        current_rp: rpCheck.value,
        season: null,
        split: null,
        raw_text: rawText,
      });
      if (previewSeqRef.current !== seq || !isOpenRef.current) return;
      onImported(snap);
      onClose();
    } catch (e) {
      if (previewSeqRef.current !== seq || !isOpenRef.current) return;
      const err = e as AppError;
      setErrorMsg(err.message || '保存导入记录失败。');
    } finally {
      if (previewSeqRef.current === seq && isOpenRef.current) {
        setBusy(false);
      }
    }
  }

  return (
    <div className="modal-backdrop">
      <div
        className="modal"
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="手动粘贴导入排位记录"
      >
        <div className="card-header" style={{ marginBottom: 0 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 16 }}>粘贴可见战绩并本地导入</h3>
            <p className="hint-text">
              在浏览器打开公开原页 → 复制 Match history 可见排位片段 → 粘贴到下方纯文本框预览核对。应用不会自动读取剪贴板，取消不写库。
            </p>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            取消 (Esc)
          </button>
        </div>

        <div className="form-grid">
          <label className="form-field">
            <span>玩家昵称（必填，PC）</span>
            <input
              className="text-input"
              value={displayName}
              onChange={(e) => setDisplayName(e.target.value)}
              placeholder="例如 ApexPlayer"
            />
          </label>
          <label className="form-field">
            <span>ALS 数字档案号（可选，纯数字）</span>
            <input
              className="text-input mono"
              value={profileKey}
              onChange={(e) => setProfileKey(e.target.value)}
              placeholder="例如 1000000000000"
            />
          </label>
          <label className="form-field">
            <span>当前段位（可选）</span>
            <input
              className="text-input"
              value={rank}
              onChange={(e) => setRank(e.target.value)}
              placeholder="例如 钻石 IV"
            />
          </label>
          <label className="form-field">
            <span>当前 RP（可选）</span>
            <input
              className="text-input tabular"
              value={currentRpText}
              onChange={(e) => setCurrentRpText(e.target.value)}
              placeholder="例如 12264"
            />
          </label>
        </div>

        <label className="form-field">
          <span>
            粘贴可见排位卡片文本（仅按纯文本解析；已输入 {rawText.length.toLocaleString()} /{' '}
            {MAX_IMPORT_CHARS.toLocaleString()} 字符）
          </span>
          <textarea
            className="textarea-input mono"
            value={rawText}
            onChange={(e) => {
              previewSeqRef.current += 1;
              setRawText(e.target.value);
              setPreview(null);
              setBusy(false);
            }}
            placeholder={'Bangalore\nLasted 20m 48s\nBR▲349\n12,264 RP\nKills\n3\nDamage\n1,481'}
          />
        </label>

        {errorMsg && <p className="inline-error">{errorMsg}</p>}

        <div className="row-actions">
          <button
            type="button"
            className="btn"
            onClick={handlePreview}
            disabled={busy || !rawText.trim()}
          >
            {busy ? '解析中…' : '预览解析（不落库）'}
          </button>
          <button
            type="button"
            className="btn btn-primary"
            onClick={handleConfirm}
            disabled={busy || !preview || preview.cards.length === 0}
          >
            确认保存为手动导入快照
          </button>
        </div>

        {preview && (
          <div
            style={{
              padding: 12,
              borderRadius: 'var(--radius-sm)',
              background: 'var(--bg-elevated)',
              border: '1px solid var(--border-subtle)',
              display: 'flex',
              flexDirection: 'column',
              gap: 10,
            }}
          >
            <div className="row-actions" style={{ justifyContent: 'space-between' }}>
              <strong>
                预览结果：识别 {preview.cards.length} 条排位 · 忽略 {preview.ignored_lines} 行 · 警告{' '}
                {preview.warnings.length} 条
              </strong>
              <span className="badge badge-warn">标记：用户手动导入</span>
            </div>

            {preview.warnings.length > 0 && (
              <div style={{ fontSize: 12, color: 'var(--warn-amber)' }}>
                {preview.warnings.map((w, idx) => (
                  <div key={idx}>
                    第 {w.line} 行：{w.message}
                  </div>
                ))}
              </div>
            )}

            {preview.cards.length > 0 ? (
              <div className="table-wrap">
                <table className="match-table">
                  <thead>
                    <tr>
                      <th>顺序</th>
                      <th>英雄</th>
                      <th>时长</th>
                      <th className="num-col">分差</th>
                      <th className="num-col">赛后 RP</th>
                      <th className="num-col">击杀</th>
                      <th className="num-col">伤害</th>
                    </tr>
                  </thead>
                  <tbody>
                    {preview.cards.map((c) => (
                      <tr key={c.display_order}>
                        <td>#{c.display_order}</td>
                        <td>{formatLegendName(c.legend)}</td>
                        <td className="tabular">{formatDurationMmSs(c.duration_s)}</td>
                        <td
                          className={`num-col tabular ${
                            c.rp_delta >= 0 ? 'rp-positive' : 'rp-negative'
                          }`}
                        >
                          {formatSignedRp(c.rp_delta)}
                        </td>
                        <td className="num-col tabular">{formatThousands(c.rp_after)}</td>
                        <td className="num-col tabular">
                          {c.kills !== null ? c.kills : '未记录'}
                        </td>
                        <td className="num-col tabular">{formatThousands(c.damage)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="hint-text">未检测到包含 BR▲/BR▼ 分差与赛后 RP 的合格排位卡片。</p>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
