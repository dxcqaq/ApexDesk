import { memo, useState } from 'react';

import {
  formatLegendName,
  formatLocalDateTime,
  formatSignedRp,
  formatThousands,
  translatePresenceText,
  translateSourceId,
  translateTrackerLabel,
} from '../../api/legends';
import type { OpenSourceTarget, Platform, Snapshot } from '../../api/types';
import { LegendAvatar, resolveLegendMeta } from '../../components/LegendAvatar';
import { RankEmblem, resolveRankTheme } from '../../components/RankEmblem';
import { SafeImage } from '../../components/SafeImage';
import { NUMERIC_PROFILE_KEY_RE } from './profileUtils';

export interface ProfileHeroProps {
  snapshot: Snapshot;
  hasVisibleCards: boolean;
  onRefresh: () => void;
  onBackToDashboard: () => void;
  onTryAlsNameLookup?: (displayName: string) => void;
  onOpenImport: () => void;
  onOpenShare: () => void;
  onOpenExternal: (
    target: OpenSourceTarget,
    identifier: string | null,
    platformOverride?: Platform,
  ) => void;
  onCopyText: (text: string, label: string) => void;
  isLoading: boolean;
}

export const ProfileHero = memo(function ProfileHero({
  snapshot,
  hasVisibleCards,
  onRefresh,
  onBackToDashboard,
  onTryAlsNameLookup,
  onOpenImport,
  onOpenShare,
  onOpenExternal,
  onCopyText,
  isLoading,
}: ProfileHeroProps) {
  const [showIds, setShowIds] = useState(false);
  const [prevProfileKey, setPrevProfileKey] = useState(snapshot.player.profile_key);

  if (prevProfileKey !== snapshot.player.profile_key) {
    setPrevProfileKey(snapshot.player.profile_key);
    setShowIds(false);
  }

  const rankTheme = resolveRankTheme(snapshot.rank);
  const activeLegendMeta = resolveLegendMeta(snapshot.current_legend);
  const trackers = snapshot.equipped_trackers ?? [];
  const rankedOverview = snapshot.ranked_overview ?? null;

  const profileEv = snapshot.evidence.find((e) => e.module === 'profile') ?? snapshot.evidence[0];
  const timeSummary = profileEv?.fetched_at_utc
    ? `同步于 ${formatLocalDateTime(profileEv.fetched_at_utc)}`
    : '在线实时快照';

  const hasNumericProfileKey = NUMERIC_PROFILE_KEY_RE.test(snapshot.player.profile_key);
  const isApexRanked = snapshot.player.source === 'apex_ranked';
  const showLadderTag =
    snapshot.ladder_pos != null &&
    !(snapshot.rank ?? '').includes(`#${snapshot.ladder_pos}`);

  const playerPlatform = snapshot.player.platform;

  return (
    <section className="profile-hero-v3" aria-label="玩家档案概览">
      <div className="profile-banner-stage">
        <SafeImage
          src={snapshot.legend_banner_url}
          alt={
            snapshot.current_legend
              ? `${formatLegendName(snapshot.current_legend)} 官方英雄横幅`
              : '玩家英雄横幅'
          }
          className="profile-banner-img"
          fallback={
            <div
              aria-hidden="true"
              style={{
                width: '100%',
                height: '100%',
                background: `radial-gradient(640px 240px at 84% 24%, ${rankTheme.glow}, transparent 72%), radial-gradient(460px 220px at 14% 28%, ${activeLegendMeta.accentSoft}, transparent 72%), linear-gradient(135deg, #161b26 0%, #0d0f15 100%)`,
              }}
            />
          }
        />
        <div className="profile-banner-fade" aria-hidden="true" />

        {/* Restrained Top Action Bar */}
        <div className="profile-banner-topbar">
          <button type="button" className="btn btn-sm btn-ghost" onClick={onBackToDashboard}>
            ← 返回总览
          </button>
          <div className="row-actions" style={{ gap: 6 }}>
            {snapshot.namespace === 'live' && (
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={onRefresh}
                disabled={isLoading}
              >
                {isLoading ? '刷新中…' : '刷新实时数据'}
              </button>
            )}
            {isApexRanked && onTryAlsNameLookup && (
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => onTryAlsNameLookup(snapshot.player.display_name)}
                title="通过 ALS 官方 API 按同名 EA ID 补查全英雄追踪器与生涯数据"
              >
                用 ALS API 查同名 EA 账号
              </button>
            )}
            <button
              type="button"
              className="btn btn-sm btn-ghost"
              onClick={() =>
                isApexRanked
                  ? onOpenExternal(
                      'apex_ranked_player',
                      snapshot.apex_ranked_slug ?? snapshot.player.profile_key,
                      playerPlatform,
                    )
                  : snapshot.apex_ranked_slug
                    ? onOpenExternal('apex_ranked_player', snapshot.apex_ranked_slug, playerPlatform)
                    : hasNumericProfileKey
                      ? onOpenExternal(
                          'als_match_history',
                          snapshot.player.profile_key,
                          playerPlatform,
                        )
                      : onOpenExternal(
                          'als_profile_name',
                          snapshot.player.display_name,
                          playerPlatform,
                        )
              }
            >
              打开原站
            </button>
            <button type="button" className="btn btn-sm btn-ghost" onClick={onOpenImport}>
              粘贴导入
            </button>
            <button
              type="button"
              className="btn btn-sm btn-primary"
              onClick={onOpenShare}
              disabled={!hasVisibleCards}
              title={
                !hasVisibleCards
                  ? '当前无逐局记录，可先粘贴导入或查看猎杀榜玩家'
                  : '生成纯文本与 1200×675 PNG 战报'
              }
            >
              战报预览
            </button>
          </div>
        </div>

        {/* Unclipped Full-Body Legend Cutout */}
        <SafeImage
          src={snapshot.legend_icon_url}
          alt={
            snapshot.current_legend
              ? `${formatLegendName(snapshot.current_legend)} 角色立绘`
              : ''
          }
          className="profile-legend-cutout"
        />
      </div>

      {/* Clean Identity & Rank Showcase Bar */}
      <div className="profile-identity-bar">
        <div className="profile-identity" style={{ flex: '1 1 320px', minWidth: 0 }}>
          <div className={`profile-avatar-box ${snapshot.realtime?.is_online ? 'online' : ''}`}>
            <SafeImage
              src={snapshot.avatar_url}
              fallbackSrc={snapshot.legend_icon_url}
              alt={`${snapshot.player.display_name} 头像`}
              fallback={<LegendAvatar legend={snapshot.current_legend} size={74} showCode />}
            />
          </div>

          <div style={{ minWidth: 0, flex: '1 1 auto' }}>
            <div className="row-actions" style={{ gap: 8, alignItems: 'center' }}>
              {snapshot.club_tag && <span className="badge badge-warn">[{snapshot.club_tag}]</span>}
              <h2 className="player-name" title={snapshot.player.display_name}>
                {snapshot.player.display_name}
              </h2>
              <span className="badge">{snapshot.player.platform}</span>
              {snapshot.namespace === 'manual_import' && (
                <span className="badge badge-warn">用户手动导入</span>
              )}
              {snapshot.realtime && (
                <span
                  style={{
                    display: 'inline-flex',
                    alignItems: 'center',
                    gap: 6,
                    fontSize: 12.5,
                    color: snapshot.realtime.is_in_game
                      ? 'var(--rp-pos)'
                      : snapshot.realtime.is_online
                        ? 'var(--text-secondary)'
                        : 'var(--text-muted)',
                    fontWeight: 500,
                  }}
                  title={snapshot.realtime.state_text}
                >
                  <span
                    className={`dot ${
                      snapshot.realtime.is_in_game
                        ? 'dot-ok'
                        : snapshot.realtime.is_online
                          ? 'dot-partial'
                          : 'dot-muted'
                    }`}
                  />
                  <span>
                    {translatePresenceText(snapshot.realtime.state_text)}
                    {snapshot.realtime.party_full && snapshot.realtime.is_online ? ' · 满编' : ''}
                  </span>
                </span>
              )}
            </div>

            <div
              style={{
                marginTop: 7,
                display: 'flex',
                flexWrap: 'wrap',
                alignItems: 'center',
                gap: '4px 10px',
                fontSize: 12.5,
                color: 'var(--text-secondary)',
              }}
            >
              {showLadderTag && (
                <span className="tabular num-display" style={{ color: 'var(--pred-gold)' }}>
                  #{snapshot.ladder_pos}
                </span>
              )}
              {snapshot.account_level != null && (
                <span
                  className="tabular"
                  style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}
                >
                  <span className="num-display" style={{ color: 'var(--text-primary)' }}>
                    Lv.{snapshot.account_level}
                    {snapshot.prestige_level != null ? ` · P${snapshot.prestige_level}` : ''}
                  </span>
                  {snapshot.level_progress_pct != null && (
                    <span className="level-bar-mini" aria-hidden="true">
                      <span style={{ width: `${snapshot.level_progress_pct}%` }} />
                    </span>
                  )}
                </span>
              )}
              {snapshot.current_legend && (
                <span>
                  {formatLegendName(snapshot.current_legend)} · {activeLegendMeta.classZh}
                </span>
              )}
              {snapshot.season && snapshot.split && (
                <span className="tabular">
                  S{snapshot.season} 第 {snapshot.split} 赛段
                </span>
              )}
              <span className="hint-text">
                {profileEv?.source_label ?? translateSourceId(snapshot.player.source)} ·{' '}
                {timeSummary}
              </span>
            </div>

            <div className="row-actions" style={{ marginTop: 6, gap: 4 }}>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => setShowIds((v) => !v)}
                aria-expanded={showIds}
                style={{ paddingLeft: 6, paddingRight: 8, fontSize: 12 }}
              >
                {showIds ? '收起 UID / 标识' : '查看 UID / 标识'}
              </button>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => onCopyText(snapshot.player.display_name, '玩家昵称')}
                style={{ paddingLeft: 8, paddingRight: 8, fontSize: 12 }}
              >
                复制昵称
              </button>
              {snapshot.player.verified_uid && (
                <button
                  type="button"
                  className="btn btn-sm btn-ghost"
                  onClick={() => onCopyText(snapshot.player.verified_uid!, 'EA UID')}
                  style={{ paddingLeft: 8, paddingRight: 8, fontSize: 12 }}
                >
                  复制 UID
                </button>
              )}
            </div>
          </div>
        </div>

        {/* Right: Rank Crest + Current RP */}
        <div className="rank-showcase">
          <RankEmblem rank={snapshot.rank} imgUrl={snapshot.rank_img_url} size={62} />
          <div>
            <div style={{ fontSize: 12.5, color: rankTheme.secondary, fontWeight: 600 }}>
              {snapshot.rank ?? '段位未记录'}
            </div>
            <div className="hero-rp-big tabular num-display">
              {snapshot.current_rp !== null
                ? `${formatThousands(snapshot.current_rp)} RP`
                : '未记录'}
            </div>
            <div
              className="tabular"
              style={{
                fontSize: 12,
                color: 'var(--text-muted)',
                marginTop: 3,
                display: 'flex',
                flexWrap: 'wrap',
                gap: 6,
                alignItems: 'center',
              }}
            >
              <span>{snapshot.rank_top_percent ?? '当前 BR 排位积分'}</span>
              {(snapshot.rank_global_pos != null || snapshot.rank_global_percent) && (
                <span>
                  · 全球
                  {snapshot.rank_global_pos != null
                    ? ` #${formatThousands(snapshot.rank_global_pos)}`
                    : ''}
                  {snapshot.rank_global_percent ? ` ${snapshot.rank_global_percent}` : ''}
                </span>
              )}
              {rankedOverview?.pred_buffer_rp != null && (
                <span
                  className={rankedOverview.pred_buffer_rp >= 0 ? 'rp-positive' : 'rp-negative'}
                >
                  · 猎杀缓冲 {formatSignedRp(rankedOverview.pred_buffer_rp)}
                </span>
              )}
            </div>
          </div>
        </div>
      </div>

      {/* Discreet Expandable UID & Identifiers Strip */}
      {showIds && (
        <div
          style={{
            padding: '10px 22px',
            borderTop: '1px solid var(--border-subtle)',
            display: 'flex',
            flexWrap: 'wrap',
            gap: '8px 16px',
            alignItems: 'center',
            fontSize: 12,
            color: 'var(--text-secondary)',
          }}
        >
          <span>
            档案标识：<code className="mono">{snapshot.player.profile_key}</code>
          </span>
          {snapshot.player.verified_uid && (
            <>
              <span>
                EA UID：<code className="mono">{snapshot.player.verified_uid}</code>
              </span>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() =>
                  onOpenExternal('very_apex_profile', snapshot.player.verified_uid, playerPlatform)
                }
              >
                在 VeryApex 核对
              </button>
            </>
          )}
          {snapshot.apex_ranked_slug && (
            <>
              <span>
                猎杀档案：<code className="mono">{snapshot.apex_ranked_slug}</code>
              </span>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() =>
                  onOpenExternal('apex_ranked_player', snapshot.apex_ranked_slug!, playerPlatform)
                }
              >
                在 ApexRanked 查看
              </button>
            </>
          )}
        </div>
      )}

      {/* Ultra-Clean Hairline Equipped Tracker Ribbon (Zero Boxed Pills) */}
      {trackers.length > 0 && (
        <div
          style={{
            padding: '9px 22px',
            borderTop: '1px solid var(--border-subtle)',
            display: 'flex',
            flexWrap: 'wrap',
            gap: '6px 20px',
            alignItems: 'center',
            fontSize: 12,
          }}
        >
          {trackers.map((t, i) => (
            <span
              key={`hero-trk-${t.label}-${i}`}
              style={{ display: 'inline-flex', alignItems: 'baseline', gap: 7 }}
            >
              <span style={{ color: 'var(--text-muted)' }} title={t.label}>
                {translateTrackerLabel(t.label)}
              </span>
              <strong className="tabular num-display" style={{ fontSize: 13 }}>
                {t.value}
              </strong>
            </span>
          ))}
        </div>
      )}
    </section>
  );
});
