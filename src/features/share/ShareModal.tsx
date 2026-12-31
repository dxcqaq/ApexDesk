import { useEffect, useRef, useState } from 'react';

import type { ApexDeskApi } from '../../api/client';
import type { AppError, ShareReport, ShareWindowMode, Snapshot } from '../../api/types';
import { useModalDialog } from '../../hooks/useModalDialog';
import { drawShareCardCanvas, SHARE_PNG_HEIGHT, SHARE_PNG_WIDTH } from './renderCanvas';

interface ShareModalProps {
  open: boolean;
  api: ApexDeskApi;
  snapshot: Snapshot | null;
  defaultAnonymous: boolean;
  windowMode: ShareWindowMode;
  onWindowModeChange: (mode: ShareWindowMode) => void;
  onClose: () => void;
  onNotify: (msg: string) => void;
}

export function ShareModal({
  open,
  api,
  snapshot,
  defaultAnonymous,
  windowMode,
  onWindowModeChange,
  onClose,
  onNotify,
}: ShareModalProps) {
  const [anonymous, setAnonymous] = useState(defaultAnonymous);
  const [report, setReport] = useState<ShareReport | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const dialogRef = useRef<HTMLDivElement | null>(null);
  const mountedRef = useRef(true);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useModalDialog(open && snapshot !== null, onClose, dialogRef);

  useEffect(() => {
    setAnonymous(defaultAnonymous);
  }, [defaultAnonymous, open]);

  useEffect(() => {
    if (!open || !snapshot) {
      setReport(null);
      setErrorMsg(null);
      return;
    }
    let cancelled = false;
    setReport(null);
    setErrorMsg(null);
    api
      .buildShareReport({ snapshot, anonymous, window_mode: windowMode })
      .then((res) => {
        if (!cancelled) setReport(res);
      })
      .catch((e) => {
        if (!cancelled) {
          const err = e as AppError;
          setReport(null);
          setErrorMsg(err.message || '无法生成战报预览。');
        }
      });
    return () => {
      cancelled = true;
    };
  }, [open, snapshot, anonymous, windowMode, api]);

  useEffect(() => {
    if (open && report && canvasRef.current) {
      drawShareCardCanvas(canvasRef.current, report);
    }
  }, [open, report]);

  if (!open || !snapshot) return null;

  async function handleCopyText() {
    if (!report) return;
    try {
      await api.copyToClipboard(report.text);
      if (mountedRef.current) {
        onNotify('已复制纯文本战报到剪贴板（不含数字编号、队友和本地路径）。');
      }
    } catch (e) {
      if (mountedRef.current) {
        setErrorMsg((e as AppError).message || '复制失败。');
      }
    }
  }

  async function handleSavePng() {
    if (!report || !canvasRef.current || saving) return;
    setSaving(true);
    setErrorMsg(null);
    try {
      const targetPath = await api.chooseSavePngPath('apexdesk-ranked-report.png');
      if (!mountedRef.current || !canvasRef.current) return;
      if (!targetPath) {
        // User cancelled: zero side effects, zero residual files!
        onNotify('已取消保存战报图片，未写入任何文件。');
        return;
      }
      const dataUrl = canvasRef.current.toDataURL('image/png');
      const result = await api.saveSharePng({ path: targetPath, png_base64: dataUrl });
      if (!mountedRef.current) return;
      if (result.saved) {
        onNotify(`已本地保存 ${SHARE_PNG_WIDTH}×${SHARE_PNG_HEIGHT} 战报 PNG。`);
      }
    } catch (e) {
      if (mountedRef.current) {
        setErrorMsg((e as AppError).message || '保存 PNG 失败。');
      }
    } finally {
      if (mountedRef.current) {
        setSaving(false);
      }
    }
  }

  const allCardsCount = snapshot.history.state === 'recorded' ? snapshot.history.cards.length : 0;

  return (
    <div className="modal-backdrop">
      <div
        className="modal"
        ref={dialogRef}
        tabIndex={-1}
        role="dialog"
        aria-modal="true"
        aria-label="个人战报预览"
      >
        <div className="card-header" style={{ marginBottom: 0 }}>
          <div>
            <h3 style={{ margin: 0, fontSize: 16 }}>个人战报预览（文本 + 1200×675 PNG）</h3>
            <p className="hint-text">
              导出内容严格剔除账号数字编号、队友名单、详情链接、设备路径与查询时间；仅在您确认后写入剪贴板或本地文件。
            </p>
          </div>
          <button type="button" className="btn btn-sm" onClick={onClose}>
            关闭 (Esc)
          </button>
        </div>

        <div className="row-actions" style={{ justifyContent: 'space-between' }}>
          <label
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              gap: 8,
              cursor: saving ? 'not-allowed' : 'pointer',
              opacity: saving ? 0.65 : 1,
            }}
          >
            <input
              type="checkbox"
              checked={anonymous}
              disabled={saving}
              onChange={(e) => setAnonymous(e.target.checked)}
            />
            <span>匿名模式（显示为“匿名玩家”）</span>
          </label>

          {allCardsCount > 5 && (
            <div className="mode-switch" role="group" aria-label="战报统计窗口">
              <button
                type="button"
                className={windowMode === 'recent5' ? 'active' : ''}
                disabled={saving}
                onClick={() => onWindowModeChange('recent5')}
              >
                最近 5 条
              </button>
              <button
                type="button"
                className={windowMode === 'all_visible' ? 'active' : ''}
                disabled={saving}
                onClick={() => onWindowModeChange('all_visible')}
              >
                全部可见 ({allCardsCount})
              </button>
            </div>
          )}
        </div>

        {errorMsg && <div className="banner banner-error">{errorMsg}</div>}

        {report && (
          <>
            <div
              style={{
                padding: 12,
                borderRadius: 'var(--radius-sm)',
                background: 'var(--bg-base)',
                border: '1px solid var(--border-strong)',
                fontSize: 13,
                wordBreak: 'break-word',
              }}
              data-testid="share-text-preview"
            >
              {report.text}
            </div>

            {!anonymous && report.player_label.length > 18 && (
              <p className="hint-text">
                完整玩家名预览：<strong style={{ color: 'var(--text-primary)' }}>{report.player_label}</strong>（PNG 卡片中超长名称将自动省略以防裁切）
              </p>
            )}

            <div className="share-canvas-wrap">
              <canvas
                ref={canvasRef}
                width={SHARE_PNG_WIDTH}
                height={SHARE_PNG_HEIGHT}
                aria-label="1200×675 战报图片预览"
              />
            </div>

            <div className="row-actions" style={{ justifyContent: 'flex-end' }}>
              <button type="button" className="btn" onClick={handleCopyText}>
                复制纯文本战报
              </button>
              <button
                type="button"
                className="btn btn-primary"
                onClick={handleSavePng}
                disabled={saving}
              >
                {saving ? '保存中…' : '保存 1200×675 PNG'}
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
