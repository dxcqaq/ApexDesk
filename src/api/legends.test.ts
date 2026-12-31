import { describe, expect, it } from 'vitest';
import {
  formatDurationMmSs,
  formatDurationTextZh,
  formatLegendName,
  formatLocalDateTime,
  formatLocalTimeShort,
  formatMapName,
  formatObservedTimeLocal,
  formatSignedRp,
  formatThousands,
  translateBadgeName,
  translateBanReason,
  translateGameMode,
  translateParty,
  translatePresenceText,
  translateRarity,
  translateSessionStatus,
  translateSplitLabel,
  translateTrackerLabel,
} from './legends';

function expectedZhLocal(date: Date, includeYear: boolean): string {
  return new Intl.DateTimeFormat('zh-CN', {
    ...(includeYear ? { year: 'numeric' as const } : {}),
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
    .format(date)
    .replace(/ 24:/, ' 00:');
}

describe('existing legacy exports (backward compatibility)', () => {
  it('preserves legend, map, duration, number, RP, and date helpers', () => {
    expect(formatLegendName('Horizon')).toBe('地平线');
    expect(formatLegendName(null)).toBe('未记录');
    expect(formatMapName("World's Edge")).toBe("世界尽头（World's Edge）");
    expect(formatDurationMmSs(125)).toBe('02:05');
    expect(formatDurationMmSs(3661)).toBe('1:01:01');
    expect(formatThousands(18420)).toBe('18,420');
    expect(formatSignedRp(285)).toBe('+285');
    expect(formatSignedRp(-60)).toBe('−60');
    expect(formatSignedRp(0)).toBe('0');
    expect(formatLocalDateTime(null)).toBe('未记录');
    expect(formatLocalTimeShort(null)).toBe('未记录');
  });
});

describe('formatObservedTimeLocal', () => {
  it('handles empty, null, undefined, and unrecognized text cleanly', () => {
    expect(formatObservedTimeLocal(null)).toBe('未记录');
    expect(formatObservedTimeLocal(undefined)).toBe('未记录');
    expect(formatObservedTimeLocal('   ')).toBe('未记录');
    expect(formatObservedTimeLocal('  Custom Label  ')).toBe('Custom Label');
  });

  it('converts Pattern A (ISO 8601) to local MM/DD HH:mm for same year and YYYY/MM/DD HH:mm for different year', () => {
    const now2026 = Date.UTC(2026, 6, 15, 12, 0, 0);
    const sameYearIso = '2026-07-15T08:30:00Z';
    expect(formatObservedTimeLocal(sameYearIso, now2026)).toBe(
      expectedZhLocal(new Date(sameYearIso), false),
    );
    expect(formatObservedTimeLocal(sameYearIso, now2026, { fullDate: true })).toBe(
      expectedZhLocal(new Date(sameYearIso), true),
    );

    const prevYearIso = '2025-11-20T14:15:00Z';
    expect(formatObservedTimeLocal(prevYearIso, now2026)).toBe(
      expectedZhLocal(new Date(prevYearIso), true),
    );
  });

  it('converts Pattern B (UTC SQL datetime) treating input as UTC into local YYYY/MM/DD HH:mm', () => {
    const res = formatObservedTimeLocal('2026-12-15 17:26:05');
    expect(res).toBe(expectedZhLocal(new Date('2026-12-15T17:26:05Z'), true));
    expect(res).toMatch(/^\d{4}\/\d{2}\/\d{2} \d{2}:\d{2}$/);
  });

  it('converts Pattern C (US English date with TZ) without PST/PDT/AM/PM into valid local MM/DD HH:mm', () => {
    const nowDec31 = Date.UTC(2026, 11, 31, 12, 0, 0);

    // Default nowMs call explicitly verified: no PST/AM/PM, valid MM/DD HH:mm
    const defaultCall = formatObservedTimeLocal('Dec 31, 12:50 AM PST');
    expect(defaultCall).not.toMatch(/PST|PDT|PT|EST|EDT|UTC|AM|PM/i);
    expect(defaultCall).toMatch(/^\d{2}\/\d{2} \d{2}:\d{2}$/);

    // 12:50 AM PST == 00:50 PST == 08:50 UTC
    expect(formatObservedTimeLocal('Dec 31, 12:50 AM PST', nowDec31)).toBe(
      expectedZhLocal(new Date('2026-12-31T08:50:00Z'), false),
    );

    // 3:15 PM PDT == 15:15 PDT == 22:15 UTC
    expect(formatObservedTimeLocal('Dec 30, 3:15 PM PDT', nowDec31)).toBe(
      expectedZhLocal(new Date('2026-12-30T22:15:00Z'), false),
    );

    // 12:00 PM UTC == 12:00 UTC (noon edge case)
    expect(formatObservedTimeLocal('Dec 31, 12:00 PM UTC', nowDec31)).toBe(
      expectedZhLocal(new Date('2026-12-31T12:00:00Z'), false),
    );

    // 1:05 AM PT (-8h) == 09:05 UTC
    expect(formatObservedTimeLocal('Dec 31, 1:05 AM PT', nowDec31)).toBe(
      expectedZhLocal(new Date('2026-12-31T09:05:00Z'), false),
    );

    // 1:05 AM UTC == 01:05 UTC
    expect(formatObservedTimeLocal('Dec 31, 1:05 AM UTC', nowDec31)).toBe(
      expectedZhLocal(new Date('2026-12-31T01:05:00Z'), false),
    );

    // Additional TZ offsets: MST (-7), MDT (-6), CST (-6), CDT (-5), EST (-5), EDT (-4), GMT (0)
    expect(formatObservedTimeLocal('Jan 1, 9:05 AM EST', Date.UTC(2027, 0, 1, 15, 0, 0))).toBe(
      expectedZhLocal(new Date('2027-01-01T14:05:00Z'), false),
    );
    expect(formatObservedTimeLocal('Jul 4, 8:30 PM EDT', Date.UTC(2026, 6, 5, 0, 0, 0))).toBe(
      expectedZhLocal(new Date('2026-07-05T00:30:00Z'), false),
    );
    expect(formatObservedTimeLocal('Mar 10, 6:00 AM CST', Date.UTC(2026, 2, 10, 12, 0, 0))).toBe(
      expectedZhLocal(new Date('2026-03-10T12:00:00Z'), false),
    );
    expect(formatObservedTimeLocal('Jun 15, 6:00 AM CDT', Date.UTC(2026, 5, 15, 12, 0, 0))).toBe(
      expectedZhLocal(new Date('2026-06-15T11:00:00Z'), false),
    );
    expect(formatObservedTimeLocal('Nov 2, 7:00 AM MST', Date.UTC(2026, 10, 2, 14, 0, 0))).toBe(
      expectedZhLocal(new Date('2026-11-02T14:00:00Z'), false),
    );
    expect(formatObservedTimeLocal('Aug 8, 7:00 AM MDT', Date.UTC(2026, 7, 8, 14, 0, 0))).toBe(
      expectedZhLocal(new Date('2026-08-08T13:00:00Z'), false),
    );
    expect(formatObservedTimeLocal('Feb 14, 12:15 AM GMT', Date.UTC(2026, 1, 14, 2, 0, 0))).toBe(
      expectedZhLocal(new Date('2026-02-14T00:15:00Z'), false),
    );
  });

  it('infers closest year across Dec 31 / Jan 1 year boundary', () => {
    const onJan1_2027 = Date.UTC(2027, 0, 1, 12, 0, 0);
    // Dec 31 seen on Jan 1, 2027 resolves to 2026-12-31
    expect(
      formatObservedTimeLocal('Dec 31, 12:50 AM PST', onJan1_2027, { fullDate: true }),
    ).toBe(expectedZhLocal(new Date('2026-12-31T08:50:00Z'), true));

    // Jan 1 seen on Dec 31, 2026 resolves to 2027-01-01
    const onDec31_2026 = Date.UTC(2026, 11, 31, 22, 0, 0);
    expect(
      formatObservedTimeLocal('Jan 1, 12:15 AM UTC', onDec31_2026, { fullDate: true }),
    ).toBe(expectedZhLocal(new Date('2027-01-01T00:15:00Z'), true));
  });

  it('translates Pattern D (relative English times)', () => {
    expect(formatObservedTimeLocal('just now')).toBe('刚刚');
    expect(formatObservedTimeLocal('Just Now')).toBe('刚刚');
    expect(formatObservedTimeLocal('15s ago')).toBe('15 秒前');
    expect(formatObservedTimeLocal('12m ago')).toBe('12 分钟前');
    expect(formatObservedTimeLocal('2h ago')).toBe('2 小时前');
    expect(formatObservedTimeLocal('3d ago')).toBe('3 天前');
  });
});

describe('formatDurationTextZh', () => {
  it('translates session duration strings accurately', () => {
    expect(formatDurationTextZh('9h 35m')).toBe('9小时35分');
    expect(formatDurationTextZh('3h')).toBe('3小时');
    expect(formatDurationTextZh('45m')).toBe('45分钟');
    expect(formatDurationTextZh('1h 0m')).toBe('1小时');
    expect(formatDurationTextZh('20m 48s')).toBe('20分48秒');
    expect(formatDurationTextZh('<1m')).toBe('不足1分钟');
    expect(formatDurationTextZh('1h 20m 48s')).toBe('1小时20分48秒');
    expect(formatDurationTextZh('0h 45m')).toBe('45分钟');
    expect(formatDurationTextZh('30s')).toBe('30秒');
    expect(formatDurationTextZh('1d 2h 15m')).toBe('1天2小时15分');
    expect(formatDurationTextZh(null)).toBe('未记录');
    expect(formatDurationTextZh('')).toBe('未记录');
    expect(formatDurationTextZh('unknown')).toBe('unknown');
  });
});

describe('translateTrackerLabel', () => {
  it('translates BR, Career, Arenas, Special Event, Weapon, Season, and Ability trackers', () => {
    // BR core
    expect(translateTrackerLabel('BR Kills')).toBe('BR 击杀');
    expect(translateTrackerLabel('BR Damage')).toBe('BR 伤害');
    expect(translateTrackerLabel('BR Wins')).toBe('BR 胜场');
    expect(translateTrackerLabel('BR Headshots')).toBe('BR 爆头');
    expect(translateTrackerLabel('BR Games Played')).toBe('BR 场次');
    expect(translateTrackerLabel('BR Wins with Full Squad')).toBe('BR 满编胜场');
    expect(translateTrackerLabel('BR Top 3')).toBe('BR 前三名');
    expect(translateTrackerLabel('BR Winning Kills')).toBe('BR 制胜击杀');
    expect(translateTrackerLabel('BR Kills as Kill Leader')).toBe('BR 击杀王击杀');
    expect(translateTrackerLabel('BR Revives')).toBe('BR 救援');

    // Career
    expect(translateTrackerLabel('Kills')).toBe('生涯击杀');
    expect(translateTrackerLabel('Career Kills')).toBe('生涯击杀');
    expect(translateTrackerLabel('Damage')).toBe('生涯伤害');
    expect(translateTrackerLabel('Career Damage')).toBe('生涯伤害');
    expect(translateTrackerLabel('Wins')).toBe('生涯胜场');
    expect(translateTrackerLabel('Career Wins')).toBe('生涯胜场');
    expect(translateTrackerLabel('Games Played')).toBe('总场次');
    expect(translateTrackerLabel('Headshots')).toBe('爆头次数');
    expect(translateTrackerLabel('Revives')).toBe('救援队友');
    expect(translateTrackerLabel('Career Revives')).toBe('救援队友');
    expect(translateTrackerLabel('Executions')).toBe('终结击杀');
    expect(translateTrackerLabel('Finishers')).toBe('终结击杀');
    expect(translateTrackerLabel('Shield Damage')).toBe('护盾伤害');
    expect(translateTrackerLabel('Top 3')).toBe('前三名次数');
    expect(translateTrackerLabel('Times Placed Top 3')).toBe('前三名次数');
    expect(translateTrackerLabel('Winning Kills')).toBe('制胜击杀');
    expect(translateTrackerLabel('Kills as Kill Leader')).toBe('击杀王期间击杀');
    expect(translateTrackerLabel('Care Package Kills')).toBe('空投武器击杀');

    // Arenas & Special Events
    expect(translateTrackerLabel('Arenas Kills')).toBe('竞技场击杀');
    expect(translateTrackerLabel('Arenas Wins')).toBe('竞技场胜场');
    expect(translateTrackerLabel('Arenas Damage')).toBe('竞技场伤害');
    expect(translateTrackerLabel('Special Event Kills')).toBe('活动模式击杀');
    expect(translateTrackerLabel('Special Event Damage')).toBe('活动模式伤害');
    expect(translateTrackerLabel('Special Event Wins')).toBe('活动模式胜场');

    // Seasons
    expect(translateTrackerLabel('Season 21 Kills')).toBe('S21 击杀');
    expect(translateTrackerLabel('BR Season 22 Wins')).toBe('S22 胜场');
    expect(translateTrackerLabel('Season 19 Damage')).toBe('S19 伤害');
    expect(translateTrackerLabel('BR Season 18 Top 3')).toBe('S18 前三名');

    // Weapon class kills
    expect(translateTrackerLabel('SMG Kills')).toBe('冲锋枪击杀');
    expect(translateTrackerLabel('Pistol Kills')).toBe('手枪击杀');
    expect(translateTrackerLabel('Shotgun Kills')).toBe('霰弹枪击杀');
    expect(translateTrackerLabel('Sniper Kills')).toBe('狙击枪击杀');
    expect(translateTrackerLabel('AR Kills')).toBe('突击步枪击杀');
    expect(translateTrackerLabel('Assault Rifle Kills')).toBe('突击步枪击杀');
    expect(translateTrackerLabel('LMG Kills')).toBe('轻机枪击杀');
    expect(translateTrackerLabel('Marksman Kills')).toBe('射手步枪击杀');

    // Legend abilities
    expect(translateTrackerLabel('Grapple: Travel Distance')).toBe('抓钩移动距离');
    expect(translateTrackerLabel('DOC Drone: Healing')).toBe('治疗无人机回复量');
    expect(translateTrackerLabel('Enemies Scanned')).toBe('扫描敌人数');
    expect(translateTrackerLabel('Bamboozles')).toBe('诱饵欺骗次数');
    expect(translateTrackerLabel('Phase Time')).toBe('虚空相位时长');
    expect(translateTrackerLabel('Black Market')).toBe('黑市拾取');
    expect(translateTrackerLabel('Damage Blocked')).toBe('护盾格挡伤害');
    expect(translateTrackerLabel('Traps Destroyed')).toBe('摧毁陷阱数');
    expect(translateTrackerLabel('Silence')).toBe('沉默命中');

    // Smart fallback for mixed labels & already-localized strings
    expect(translateTrackerLabel('Wingman Kills')).toBe('Wingman 击杀');
    expect(translateTrackerLabel('Event Damage')).toBe('Event 伤害');
    expect(translateTrackerLabel('Squad Wins')).toBe('Squad 胜场');
    expect(translateTrackerLabel('Rift Headshots')).toBe('Rift 爆头');
    expect(translateTrackerLabel('Combat Revives')).toBe('Combat 救援');
    expect(translateTrackerLabel('Mixtape Games Played')).toBe('Mixtape 场次');
    expect(translateTrackerLabel('Shadow Executions')).toBe('Shadow 终结');
    expect(translateTrackerLabel('BR 击杀')).toBe('BR 击杀');
    expect(translateTrackerLabel(null)).toBe('未记录');
  });
});

describe('translateBadgeName', () => {
  it('translates ranked season, weapon mastery, and classic badges', () => {
    expect(translateBadgeName("You're Tiering Me Apart: Ranked Season 21")).toBe(
      'S21 排位段位徽章',
    );
    expect(translateBadgeName('Account Level')).toBe('账号等级徽章');
    expect(translateBadgeName('Elite Streak')).toBe('精英连胜');

    // Weapon masteries
    expect(translateBadgeName('Spitfire Mastery')).toBe('喷火轻机枪精通');
    expect(translateBadgeName('Flatline Mastery')).toBe('平行步枪精通');
    expect(translateBadgeName('Sentinel Mastery')).toBe('哨兵狙击枪精通');
    expect(translateBadgeName('R-301 Mastery')).toBe('R-301 步枪精通');
    expect(translateBadgeName('R-99 Mastery')).toBe('R-99 冲锋枪精通');
    expect(translateBadgeName('Wingman Mastery')).toBe('小帮手精通');
    expect(translateBadgeName('Peacekeeper Mastery')).toBe('和平捍卫者精通');
    expect(translateBadgeName('Volt Mastery')).toBe('电能冲锋枪精通');
    expect(translateBadgeName('Nemesis Mastery')).toBe('复仇女神精通');
    expect(translateBadgeName('Havoc Mastery')).toBe('哈沃克精通');
    expect(translateBadgeName('CAR Mastery')).toBe('CAR 冲锋枪精通');
    expect(translateBadgeName('Mastiff Mastery')).toBe('獒犬霰弹枪精通');
    expect(translateBadgeName('EVA-8 Mastery')).toBe('EVA-8精通');
    expect(translateBadgeName('Kraber Mastery')).toBe('克莱伯精通');
    expect(translateBadgeName('Longbow Mastery')).toBe('长弓精通');
    expect(translateBadgeName('Charge Rifle Mastery')).toBe('充能步枪精通');
    expect(translateBadgeName('Alternator Mastery')).toBe('转换者精通');
    expect(translateBadgeName('Prowler Mastery')).toBe('猎兽精通');
    expect(translateBadgeName('Hemlok Mastery')).toBe('赫姆洛克精通');
    expect(translateBadgeName('Rampage Mastery')).toBe('暴走精通');
    expect(translateBadgeName('Devotion Mastery')).toBe('专注轻机枪精通');
    expect(translateBadgeName('L-STAR Mastery')).toBe('L-STAR精通');
    expect(translateBadgeName('G7 Scout Mastery')).toBe('G7 侦察枪精通');
    expect(translateBadgeName('30-30 Mastery')).toBe('30-30 连发枪精通');
    expect(translateBadgeName('Triple Take Mastery')).toBe('三重击精通');
    expect(translateBadgeName('Bocek Mastery')).toBe('波塞克复合弓精通');
    expect(translateBadgeName('Mozambique Mastery')).toBe('莫桑比克精通');
    expect(translateBadgeName('P2020 Mastery')).toBe('P2020精通');
    expect(translateBadgeName('RE-45 Mastery')).toBe('RE-45精通');

    // Combat / achievement badges
    expect(translateBadgeName('Apex Predator')).toBe('Apex 猎杀者');
    expect(translateBadgeName('Long Shot')).toBe('远距离狙杀');
    expect(translateBadgeName('Flawless Victory')).toBe('无瑕胜利');
    expect(translateBadgeName('Triple Triple')).toBe('三杀三队');
    expect(translateBadgeName('Double Duty')).toBe('双料冠军');
    expect(translateBadgeName('Team Work')).toBe('团队协作');
    expect(translateBadgeName('Assassin')).toBe('刺客');
    expect(translateBadgeName('Apex Legend')).toBe('Apex 传奇');
    expect(translateBadgeName("Legend's Wake")).toBe('20 杀骷髅海');
    expect(translateBadgeName('Wake')).toBe('20 杀骷髅海');
    expect(translateBadgeName("Horizon's Wake")).toBe('20 杀骷髅海');
    expect(translateBadgeName("Legend's Wrath")).toBe('高伤双锤');
    expect(translateBadgeName('Wrath')).toBe('高伤双锤');
    expect(translateBadgeName('4K Damage Wrath')).toBe('高伤双锤');
    expect(translateBadgeName(null)).toBe('未记录');
  });
});

describe('translateRarity', () => {
  it('translates all Apex rarity tiers', () => {
    expect(translateRarity('Mythic')).toBe('神话');
    expect(translateRarity('Heirloom')).toBe('神话');
    expect(translateRarity('Legendary')).toBe('传说');
    expect(translateRarity('Epic')).toBe('史诗');
    expect(translateRarity('Rare')).toBe('稀有');
    expect(translateRarity('Common')).toBe('普通');
    expect(translateRarity('legendary')).toBe('传说');
    expect(translateRarity(null)).toBe('未记录');
    expect(translateRarity('Custom')).toBe('Custom');
  });
});

describe('translateParty', () => {
  it('translates Trio, Duo, Solo, and empty values', () => {
    expect(translateParty('Trio')).toBe('三排');
    expect(translateParty('TRIO')).toBe('三排');
    expect(translateParty('Duo')).toBe('双排');
    expect(translateParty('Solo')).toBe('单排');
    expect(translateParty('')).toBe('未记录');
    expect(translateParty(null)).toBe('未记录');
    expect(translateParty(undefined)).toBe('未记录');
  });
});

describe('translateSessionStatus', () => {
  it('translates grind session status labels', () => {
    expect(translateSessionStatus('Recent RP change')).toBe('近期活跃');
    expect(translateSessionStatus('Active')).toBe('进行中');
    expect(translateSessionStatus('Live')).toBe('进行中');
    expect(translateSessionStatus('LIVE')).toBe('进行中');
    expect(translateSessionStatus('In progress')).toBe('进行中');
    expect(translateSessionStatus('Ended')).toBe('已结束');
    expect(translateSessionStatus('Completed')).toBe('已结束');
    expect(translateSessionStatus(null)).toBe('未记录');
  });
});

describe('translateSplitLabel', () => {
  it('translates Season and Split labels with different separators', () => {
    expect(translateSplitLabel('Season 31 · Split 1')).toBe('S31 第 1 赛段');
    expect(translateSplitLabel('Season 31 • Split 2')).toBe('S31 第 2 赛段');
    expect(translateSplitLabel('Season 30 - Split 1')).toBe('S30 第 1 赛段');
    expect(translateSplitLabel('S31 Split 1')).toBe('S31 第 1 赛段');
    expect(translateSplitLabel('Season 31')).toBe('S31 赛季');
    expect(translateSplitLabel(null)).toBe('未记录');
  });
});

describe('translateGameMode', () => {
  it('translates game mode names', () => {
    expect(translateGameMode('Ranked Leagues')).toBe('排位赛');
    expect(translateGameMode('Battle Royale')).toBe('大逃杀匹配');
    expect(translateGameMode('Mixtape')).toBe('混合模式');
    expect(translateGameMode('BR Ranked')).toBe('排位赛');
    expect(translateGameMode(null)).toBe('未记录');
  });
});

describe('translatePresenceText', () => {
  it('translates English presence strings and mixed zh/en fragments cleanly', () => {
    expect(translatePresenceText('In ranked match 13m')).toBe('排位游戏中 · 13分钟');
    expect(translatePresenceText('In match 8m')).toBe('游戏中 · 8分钟');
    expect(translatePresenceText('In lobby')).toBe('大厅中');
    expect(translatePresenceText('Offline')).toBe('离线');
    expect(translatePresenceText('Online')).toBe('在线');
    expect(translatePresenceText('No recent activity')).toBe('离线 / 无近期活动');
    expect(translatePresenceText('游戏中 · In a match (10:20)')).toBe('游戏中 (10:20)');
    expect(translatePresenceText('In a match (10:20)')).toBe('游戏中 (10:20)');
    expect(translatePresenceText('游戏中')).toBe('游戏中');
    expect(translatePresenceText(null)).toBe('未记录');
  });
});

describe('translateBanReason', () => {
  it('translates ban reason codes and empty values', () => {
    expect(translateBanReason('COMPETITIVE_DODGE_COOLDOWN')).toBe('历史排位退赛冷却');
    expect(translateBanReason('NONE')).toBe('无封禁记录');
    expect(translateBanReason('none')).toBe('无封禁记录');
    expect(translateBanReason('')).toBe('无封禁记录');
    expect(translateBanReason(null)).toBe('无封禁记录');
    expect(translateBanReason(undefined)).toBe('无封禁记录');
    expect(translateBanReason('CUSTOM_CODE')).toBe('CUSTOM_CODE');
  });
});
