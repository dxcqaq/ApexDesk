import { memo, useEffect, useState } from 'react';
import type { RotationStatus } from '../api/types';

export interface MapCountdownProps {
  startUtc: string | null;
  endUtc: string | null;
  status: RotationStatus;
  accent: string;
  variant: 'compact' | 'detailed';
  nowProvider?: () => number;
}

function formatCountdown(remainingMs: number): string {
  const totalSec = Math.max(0, Math.floor(remainingMs / 1000));
  const h = Math.floor(totalSec / 3600);
  const m = Math.floor((totalSec % 3600) / 60);
  const s = totalSec % 60;
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(h)}:${pad(m)}:${pad(s)}`;
}

/**
 * Self-contained 1 Hz map rotation countdown & progress bar.
 * - Isolates timer ticks inside this leaf component so parent views never re-render every second.
 * - Runs `setInterval` only when `endUtc` is finite and unexpired.
 * - Automatically pauses when `document.hidden` and resyncs immediately on `visibilitychange`.
 */
export const MapCountdown = memo(function MapCountdown({
  startUtc,
  endUtc,
  status,
  accent,
  variant,
  nowProvider = Date.now,
}: MapCountdownProps) {
  const [prevEndUtc, setPrevEndUtc] = useState(endUtc);
  const [prevNowProvider, setPrevNowProvider] = useState(() => nowProvider);
  const [nowMs, setNowMs] = useState<number>(() => nowProvider());

  let currentNowMs = nowMs;
  if (endUtc !== prevEndUtc || nowProvider !== prevNowProvider) {
    const freshNow = nowProvider();
    setPrevEndUtc(endUtc);
    setPrevNowProvider(() => nowProvider);
    setNowMs(freshNow);
    currentNowMs = freshNow;
  }

  const startMs = startUtc ? Date.parse(startUtc) : Number.NaN;
  const endMs = endUtc ? Date.parse(endUtc) : Number.NaN;
  const hasValidEnd = Number.isFinite(endMs);
  const hasValidWindow = Number.isFinite(startMs) && hasValidEnd && endMs > startMs;
  const remainingMs = hasValidEnd ? endMs - currentNowMs : null;
  const isExpired = status === 'expired' || (remainingMs !== null && remainingMs <= 0);
  const shouldTick = status !== 'unavailable' && hasValidEnd && !isExpired;

  useEffect(() => {
    if (!shouldTick) {
      return;
    }

    let intervalId: number | null = null;

    const stopTimer = () => {
      if (intervalId !== null) {
        window.clearInterval(intervalId);
        intervalId = null;
      }
    };

    const tick = () => {
      const nextNow = nowProvider();
      setNowMs(nextNow);
      if (endMs - nextNow <= 0) {
        stopTimer();
      }
    };

    const startTimer = () => {
      if (intervalId !== null) return;
      if (typeof document !== 'undefined' && document.hidden) return;
      intervalId = window.setInterval(tick, 1000);
    };

    const handleVisibilityChange = () => {
      if (document.hidden) {
        stopTimer();
      } else {
        const nextNow = nowProvider();
        setNowMs(nextNow);
        if (endMs - nextNow > 0) {
          startTimer();
        } else {
          stopTimer();
        }
      }
    };

    if (typeof document === 'undefined' || !document.hidden) {
      startTimer();
    }

    if (typeof document !== 'undefined') {
      document.addEventListener('visibilitychange', handleVisibilityChange);
    }

    return () => {
      stopTimer();
      if (typeof document !== 'undefined') {
        document.removeEventListener('visibilitychange', handleVisibilityChange);
      }
    };
  }, [shouldTick, endMs, nowProvider]);

  const elapsedPct =
    hasValidWindow && !isExpired && status !== 'unavailable'
      ? Math.min(100, Math.max(0, ((currentNowMs - startMs) / (endMs - startMs)) * 100))
      : null;

  if (variant === 'compact') {
    const showExpired = hasValidEnd && isExpired;
    const label =
      status === 'unavailable' || !hasValidEnd
        ? '—'
        : showExpired
          ? '等待更新'
          : formatCountdown(remainingMs ?? 0);
    const pct = elapsedPct !== null ? Math.round(elapsedPct) : null;

    return (
      <div>
        <div
          className="map-card-countdown tabular num-display"
          style={{
            color: showExpired ? 'var(--warn-amber)' : accent,
            marginTop: 6,
          }}
        >
          {label}
        </div>
        {elapsedPct !== null && pct !== null && (
          <div
            style={{
              display: 'flex',
              alignItems: 'center',
              gap: 10,
              marginTop: 8,
            }}
          >
            <div
              className="coverage-bar-track"
              style={{ flex: '1 1 auto', marginTop: 0, height: 3 }}
              aria-hidden="true"
            >
              <div
                className="coverage-bar-fill"
                style={{ width: `${elapsedPct}%`, background: accent }}
              />
            </div>
            <span
              className="hint-text tabular num-display"
              style={{ fontSize: 11.5, flexShrink: 0, textAlign: 'right' }}
            >
              {pct}%
            </span>
          </div>
        )}
      </div>
    );
  }

  // variant === 'detailed' (RotationView)
  if (status === 'unavailable') {
    return <span className="badge badge-warn">来源暂未提供该模式地图</span>;
  }

  if (!hasValidEnd) {
    return <span className="badge badge-warn">缺少明确 UTC 切换时间，不显示倒计时</span>;
  }

  if (isExpired) {
    return (
      <div
        className="countdown-big num-display"
        style={{ color: 'var(--warn-amber)', fontSize: 20 }}
      >
        等待来源更新
      </div>
    );
  }

  return (
    <div>
      <div className="row-actions" style={{ justifyContent: 'space-between' }}>
        <span className="hint-text">距离切换还剩</span>
        {elapsedPct !== null && (
          <span className="hint-text tabular">已进行 {Math.round(elapsedPct)}%</span>
        )}
      </div>
      <div
        className="countdown-big tabular num-display"
        style={{ color: accent, marginTop: 4 }}
      >
        {formatCountdown(remainingMs ?? 0)}
      </div>
      {elapsedPct !== null && (
        <div className="coverage-bar-track" aria-hidden="true">
          <div
            className="coverage-bar-fill"
            style={{ width: `${elapsedPct}%`, background: accent }}
          />
        </div>
      )}
    </div>
  );
});
