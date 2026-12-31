import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';

import { App } from '../App';
import type {
  AppError,
  LeaderboardPage,
  MapRotationSnapshot,
  RecentQueryEntry,
  ShareReport,
  Snapshot,
} from '../api/types';
import { buildMockLiveSnapshot, createTestAdapter } from './testAdapter';

describe('ApexDesk v0.5.0 online esports, API guide, observed squadmates & editorial UI acceptance suite', () => {
  it('renders pure online live dashboard (no offline sample mode), opens Top 10 Predator with live squadmates, and jumps to clicked teammate', async () => {
    const user = userEvent.setup();
    const { api } = createTestAdapter();
    render(<App api={api} />);

    // Offline sample UI must be absent
    expect(screen.queryByRole('button', { name: /查看演示数据/ })).not.toBeInTheDocument();
    expect(screen.queryByText(/离线样本/)).not.toBeInTheDocument();

    // Live Predator Cap + Live Map cards + Top 10 PC Predator preview
    expect(await screen.findByText('18,987 RP')).toBeInTheDocument();
    expect(screen.getByText(/世界尽头/)).toBeInTheDocument();
    expect(screen.getByText(/奥林匹斯/)).toBeInTheDocument();

    // Click a Predator name directly in the Top 10 dashboard preview -> opens Unified Profile
    await user.click(await screen.findByRole('button', { name: /DCG_ShaoChieh/ }));

    expect(await screen.findByRole('heading', { name: 'DCG_ShaoChieh' })).toBeInTheDocument();
    expect(screen.getByText('58,231 RP')).toBeInTheDocument();
    expect(screen.getByText('+225 RP')).toBeInTheDocument();
    expect(screen.getByText('用 ALS API 查同名 EA 账号')).toBeInTheDocument();

    // Live Squad banner shows confirmed teammates; clicking TeammateAlpha jumps straight to their profile
    const squadBanner = screen.getByLabelText('当前实时车队与排位对局');
    expect(within(squadBanner).getByText('TeammateAlpha')).toBeInTheDocument();
    expect(within(squadBanner).getByText('TeammateBeta')).toBeInTheDocument();

    await user.click(within(squadBanner).getByRole('button', { name: /TeammateAlpha/ }));

    expect(await screen.findByRole('heading', { name: 'TeammateAlpha' })).toBeInTheDocument();
    expect(screen.getByText('48,920 RP')).toBeInTheDocument();
  });

  it('top search bar provides debounced instant player suggestions and closes cleanly on Esc or selection', async () => {
    const user = userEvent.setup();
    const { api } = createTestAdapter();
    render(<App api={api} />);

    const input = screen.getByLabelText('玩家昵称或数字编号');
    await user.type(input, 'Teammate');

    const listbox = await screen.findByRole('listbox', { name: '玩家搜索建议' });
    const alphaOpt = within(listbox).getByRole('option', { name: /TeammateAlpha/ });
    expect(alphaOpt).toBeInTheDocument();
    expect(alphaOpt.querySelector('mark.search-hl')?.textContent).toBe('Teammate');
    expect(within(alphaOpt).getByText(/Apex 猎杀者/)).toBeInTheDocument();
    expect(within(listbox).getByRole('option', { name: /TeammateBeta/ })).toBeInTheDocument();

    // Escape closes the dropdown cleanly
    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('listbox', { name: '玩家搜索建议' })).not.toBeInTheDocument();
    });

    // Re-trigger and click a suggestion -> opens that player's profile
    await user.clear(input);
    await user.type(input, 'TeammateA');
    const reopened = await screen.findByRole('listbox', { name: '玩家搜索建议' });
    await user.click(within(reopened).getByRole('option', { name: /TeammateAlpha/ }));

    expect(await screen.findByRole('heading', { name: 'TeammateAlpha' })).toBeInTheDocument();
    expect(screen.queryByRole('listbox', { name: '玩家搜索建议' })).not.toBeInTheDocument();
  });

  it('smart local search recall: focusing input lists queried history and typing "B" immediately suggests "AAAAB" with click-to-open', async () => {
    const user = userEvent.setup();
    let onlineSearchCalls = 0;

    const seededRecent: RecentQueryEntry[] = [
      {
        id: 'live:apex_legends_status:PC:1009988776655',
        query: 'AAAAB',
        kind: 'ea_name',
        platform: 'PC',
        mode: 'live',
        namespace: 'live',
        source: 'apex_legends_status',
        profile_key: '1009988776655',
        display_name: 'AAAAB',
        rank: 'Apex 猎杀者 #88',
        current_rp: 34_210,
        avatar_url: null,
        last_used_utc: '2026-12-31T09:40:00Z',
      },
      {
        id: 'live:apex_legends_status:PC:1001122334455',
        query: 'ImperialHal',
        kind: 'ea_name',
        platform: 'PC',
        mode: 'live',
        namespace: 'live',
        source: 'apex_legends_status',
        profile_key: '1001122334455',
        display_name: 'ImperialHal',
        rank: 'Apex 猎杀者 #1',
        current_rp: 72_100,
        avatar_url: null,
        last_used_utc: '2026-12-31T09:30:00Z',
      },
    ];

    const { api } = createTestAdapter({
      initialRecent: seededRecent,
      searchPlayersHandler: async () => {
        onlineSearchCalls += 1;
        return [];
      },
    });
    render(<App api={api} />);

    // Wait for initial local history hydration
    expect(await screen.findByText('18,987 RP')).toBeInTheDocument();

    // 1. Clicking/focusing empty search input immediately lists queried history
    const input = screen.getByLabelText('玩家昵称或数字编号');
    await user.click(input);

    const listbox = await screen.findByRole('listbox', { name: '玩家搜索建议' });
    expect(within(listbox).getByText('最近查过的账号')).toBeInTheDocument();
    expect(within(listbox).getByRole('option', { name: /AAAAB/ })).toBeInTheDocument();
    expect(within(listbox).getByRole('option', { name: /ImperialHal/ })).toBeInTheDocument();

    // 2. Typing a single character "B" immediately (0ms, zero network wait) matches "AAAAB" with highlighted substring
    await user.type(input, 'B');
    expect(onlineSearchCalls).toBe(0);
    expect(within(listbox).getByText('本地查过的账号（智能匹配）')).toBeInTheDocument();
    const matchedOpt = within(listbox).getByRole('option', { name: /AAAAB/ });
    expect(matchedOpt).toBeInTheDocument();
    expect(matchedOpt.querySelector('mark.search-hl')?.textContent).toBe('B');
    expect(within(listbox).queryByRole('option', { name: /ImperialHal/ })).not.toBeInTheDocument();

    // 3. Clicking the matched local account immediately opens its profile and closes dropdown
    await user.click(matchedOpt);

    expect(await screen.findByRole('heading', { name: 'AAAAB' })).toBeInTheDocument();
    expect(screen.queryByRole('listbox', { name: '玩家搜索建议' })).not.toBeInTheDocument();

    // 4. Clear button + keyboard navigation (ArrowDown + Enter) also recalls & opens cleanly
    await user.click(screen.getByRole('button', { name: '清空输入' }));
    const reopened = await screen.findByRole('listbox', { name: '玩家搜索建议' });
    expect(within(reopened).getByText('最近查过的账号')).toBeInTheDocument();

    await user.type(input, 'b');
    expect(within(reopened).getByRole('option', { name: /AAAAB/ })).toBeInTheDocument();
    await user.keyboard('{ArrowDown}{Enter}');
    expect(await screen.findByRole('heading', { name: 'AAAAB' })).toBeInTheDocument();
    expect(screen.queryByRole('listbox', { name: '玩家搜索建议' })).not.toBeInTheDocument();
  });

  it('dedicated 实时车队 (LobbiesView) tab shows active lobbies, confirmed 车队 #1 teammates, search filter, and click-to-profile', async () => {
    const user = userEvent.setup();
    const { api } = createTestAdapter();
    render(<App api={api} />);

    await user.click(screen.getByRole('button', { name: '实时车队' }));

    // Confirmed 3-stack squadmates appear in active lobby
    expect(await screen.findByText(/车队 #1（3 人同队）/)).toBeInTheDocument();
    expect(screen.getByText('DCG_ShaoChieh')).toBeInTheDocument();
    expect(screen.getByText('TeammateAlpha')).toBeInTheDocument();
    expect(screen.getByText('TeammateBeta')).toBeInTheDocument();
    expect(screen.getByText('NaughtyPred')).toBeInTheDocument();

    // Filter active lobbies by teammate name
    const filterInput = screen.getByLabelText('筛选实时对局');
    await user.type(filterInput, 'TeammateAlpha');
    expect(screen.queryByText('NaughtyPred')).not.toBeInTheDocument();
    expect(screen.getByText('TeammateAlpha')).toBeInTheDocument();

    // Click teammate chip -> opens their profile
    await user.click(screen.getByRole('button', { name: /TeammateAlpha/ }));
    expect(await screen.findByRole('heading', { name: 'TeammateAlpha' })).toBeInTheDocument();
    expect(screen.getByText('48,920 RP')).toBeInTheDocument();
  });

  it('dedicated Top 750 Predator Leaderboard supports platform switch, local filter, and click-to-query', async () => {
    const user = userEvent.setup();
    const { api } = createTestAdapter();
    render(<App api={api} />);

    await user.click(screen.getByRole('button', { name: '猎杀排行榜' }));

    // Top 3 podium spotlight appears on page 1
    const podium = await screen.findByLabelText('猎杀榜前三名');
    expect(within(podium).getByText('NaughtyPred')).toBeInTheDocument();
    expect(within(podium).getByText('ImperialApex')).toBeInTheDocument();

    // Switch platform to PlayStation
    await user.click(screen.getByRole('button', { name: 'PlayStation' }));
    expect(await screen.findByText(/16,500 RP/)).toBeInTheDocument();

    // Filter current page locally
    const filterInput = screen.getByLabelText('筛选当前页排行榜');
    await user.type(filterInput, 'ShaoChieh');
    expect(screen.queryByText('NaughtyPred')).not.toBeInTheDocument();

    // Click filtered player name directly to query their full profile
    await user.click(screen.getByRole('button', { name: /DCG_ShaoChieh/ }));
    expect(await screen.findByRole('heading', { name: 'DCG_ShaoChieh' })).toBeInTheDocument();
  });

  it('Unified Profile 3 sub-tabs render overview/matches, grind sessions/party/splits/badges/cosmetics, and full legend gallery', async () => {
    const user = userEvent.setup();
    const { api } = createTestAdapter();
    render(<App api={api} />);

    await user.click(await screen.findByRole('button', { name: /DCG_ShaoChieh/ }));
    expect(await screen.findByRole('heading', { name: 'DCG_ShaoChieh' })).toBeInTheDocument();

    // Hero equipped trackers translate raw English ("BR Kills" -> "BR 击杀")
    const heroSection = screen.getByLabelText('玩家档案概览');
    expect(within(heroSection).getByText('BR 击杀')).toBeInTheDocument();
    expect(within(heroSection).queryByText('BR Kills')).not.toBeInTheDocument();

    // Sub-tab 1: 总览与对局 (zero raw PST in match table)
    const overviewTab = screen.getByRole('tab', { name: /总览与对局/ });
    const analyticsTab = screen.getByRole('tab', { name: /上分与徽章/ });
    const legendsTab = screen.getByRole('tab', { name: /全英雄画廊/ });
    expect(overviewTab).toHaveAttribute('aria-selected', 'true');
    const matchTableSection = screen.getByLabelText('排位明细列表');
    expect(matchTableSection).toBeInTheDocument();
    expect(matchTableSection.textContent).not.toContain('PST');

    // Sub-tab 2: 上分与徽章
    await user.click(analyticsTab);
    expect(analyticsTab).toHaveAttribute('aria-selected', 'true');

    // Grind sessions: zero raw PST, localized duration, status, positive games, avg RP per game
    const sessionsCard = screen.getByLabelText('上分场次会话记录');
    expect(sessionsCard.textContent).not.toContain('PST');
    expect(within(sessionsCard).getByText(/9小时35分/)).toBeInTheDocument();
    expect(within(sessionsCard).getByText('近期活跃')).toBeInTheDocument();
    expect(within(sessionsCard).getByText(/21 局加分/)).toBeInTheDocument();
    expect(within(sessionsCard).getByText('场均 +242 RP')).toBeInTheDocument();

    // Party breakdown (localized Trio -> 三排, strips raw "(45 of 58)" & double parentheses "((")
    const partyCard = screen.getByLabelText('单排双排三排分布统计');
    expect(within(partyCard).getAllByText(/三排/).length).toBeGreaterThan(0);
    expect(within(partyCard).getAllByText(/45\s*局/).length).toBeGreaterThan(0);
    expect(within(partyCard).getAllByText(/78%/).length).toBeGreaterThan(0);
    expect(partyCard.textContent).not.toContain('of 58');
    expect(partyCard.textContent).not.toContain('((');

    // Historical split finishes (Season 31 · Split 1 -> S31 第 1 赛段)
    const splitsCard = screen.getByLabelText('历史赛段结算成绩');
    expect(within(splitsCard).getByText('S31 第 1 赛段')).toBeInTheDocument();
    expect(within(splitsCard).getByText('#329')).toBeInTheDocument();
    expect(within(splitsCard).queryByText('Season 31 · Split 1')).not.toBeInTheDocument();

    // Equipped cosmetics with rarities & localized badges
    const cosmeticsCard = screen.getByLabelText('当前英雄装扮配置');
    expect(within(cosmeticsCard).getByText('Dark Matter')).toBeInTheDocument();
    expect(within(cosmeticsCard).getAllByText('传说').length).toBeGreaterThan(0);

    const badgesCard = screen.getByLabelText('账号与英雄徽章展示');
    expect(within(badgesCard).getByText('喷火轻机枪精通')).toBeInTheDocument();
    expect(within(badgesCard).queryByText('Spitfire Mastery')).not.toBeInTheDocument();
    expect(within(badgesCard).getByText('20 杀骷髅海')).toBeInTheDocument();

    // Sub-tab 3: 全英雄画廊
    await user.click(legendsTab);
    expect(legendsTab).toHaveAttribute('aria-selected', 'true');

    // Expanded career totals
    const careerCard = screen.getByLabelText('账号完整生涯统计');
    expect(within(careerCard).getByText('14,320')).toBeInTheDocument();
    expect(within(careerCard).getByText('3,410')).toBeInTheDocument();
    expect(within(careerCard).getByText('620')).toBeInTheDocument();
    expect(within(careerCard).getByText('9,420,000')).toBeInTheDocument();

    // Full legend gallery + local legend search
    const galleryCard = screen.getByLabelText('全英雄完整立绘画廊');
    expect(within(galleryCard).getByText('地平线')).toBeInTheDocument();
    expect(within(galleryCard).getByText('班加罗尔')).toBeInTheDocument();
    expect(within(galleryCard).getByText('艾许')).toBeInTheDocument();

    await user.type(within(galleryCard).getByLabelText('筛选英雄画廊'), '艾许');
    expect(within(galleryCard).getByText('艾许')).toBeInTheDocument();
    expect(within(galleryCard).queryByText('地平线')).not.toBeInTheDocument();
  });

  it('T14: rejects URLs/slashes and offers UID mode shortcut for long pure-digit queries', async () => {
    const user = userEvent.setup();
    const { api } = createTestAdapter();
    render(<App api={api} />);

    const input = screen.getByLabelText('玩家昵称或数字编号');
    await user.type(input, 'https://evil.example/a');
    await user.click(screen.getByRole('button', { name: '查询' }));
    expect(await screen.findByText(/不接受链接或路径分隔符/)).toBeInTheDocument();

    await user.clear(input);
    await user.type(input, '1013136711474');
    expect(screen.getByRole('button', { name: '切换为数字 UID' })).toBeInTheDocument();
  });

  it('T15: race condition — search A then search B, B resolves first, late A must NOT overwrite B', async () => {
    const user = userEvent.setup();
    let resolveA!: (snap: Snapshot) => void;
    let resolveB!: (snap: Snapshot) => void;

    const snapA = buildMockLiveSnapshot('SlowPlayerA', '1008953376108', { reqId: 'req-1' });
    const snapB = buildMockLiveSnapshot('FastPlayerB', '1007501678102', { reqId: 'req-2' });

    const { api } = createTestAdapter({
      liveLookupHandler: (req) =>
        new Promise<Snapshot>((resolve) => {
          if (req.query === '1008953376108') {
            resolveA = resolve;
          } else {
            resolveB = resolve;
          }
        }),
    });

    render(<App api={api} />);
    await user.selectOptions(screen.getByLabelText('输入类型'), 'als_profile_key');
    const input = screen.getByLabelText('玩家昵称或数字编号');

    // Search A
    await user.type(input, '1008953376108');
    await user.click(screen.getByRole('button', { name: '查询' }));

    // Immediately search B while A is still pending
    await user.clear(input);
    await user.type(input, '1007501678102{enter}');

    // B resolves first
    resolveB(snapB);
    expect(await screen.findByRole('heading', { name: 'FastPlayerB' })).toBeInTheDocument();

    // Late A resolves afterward — MUST be ignored!
    resolveA(snapA);
    await waitFor(() => {
      expect(screen.getByRole('heading', { name: 'FastPlayerB' })).toBeInTheDocument();
      expect(screen.queryByRole('heading', { name: 'SlowPlayerA' })).not.toBeInTheDocument();
    });
  });

  it('T16/T17: manual import cancel does not persist; confirm saves; clear all data works in Settings', async () => {
    const user = userEvent.setup();
    const harness = createTestAdapter();
    render(<App api={harness.api} />);

    await user.click(await screen.findByRole('button', { name: /粘贴补录个人排位/ }));
    await user.type(screen.getByPlaceholderText(/例如 ApexPlayer/), 'ManualPlayer');
    await user.type(
      screen.getByPlaceholderText(/Bangalore/),
      'Bangalore\nLasted 20m 48s\nBR▲349\n12,264 RP\nKills\n3\nDamage\n1,481',
    );
    await user.click(screen.getByRole('button', { name: /预览解析/ }));
    expect(await screen.findByText(/识别 1 条排位/)).toBeInTheDocument();
    expect(harness.getSnapshotCount()).toBe(0);

    // Cancel -> zero writes
    await user.click(screen.getByRole('button', { name: /取消 \(Esc\)/ }));
    expect(harness.getSnapshotCount()).toBe(0);

    // Reopen and confirm
    await user.click(screen.getByRole('button', { name: /粘贴补录个人排位/ }));
    await user.type(screen.getByPlaceholderText(/例如 ApexPlayer/), 'ManualPlayer');
    await user.type(
      screen.getByPlaceholderText(/Bangalore/),
      'Bangalore\nLasted 20m 48s\nBR▲349\n12,264 RP\nKills\n3\nDamage\n1,481',
    );
    await user.click(screen.getByRole('button', { name: /预览解析/ }));
    await user.click(await screen.findByRole('button', { name: '确认保存为手动导入快照' }));

    expect(await screen.findByRole('heading', { name: 'ManualPlayer' })).toBeInTheDocument();
    expect(screen.getByText('用户手动导入')).toBeInTheDocument();
    expect(harness.getSnapshotCount()).toBe(1);

    // Clear all local data in Settings
    await user.click(screen.getByRole('button', { name: '设置' }));
    await user.click(screen.getByRole('checkbox', { name: '记录最近查询' }));
    await user.click(screen.getByRole('button', { name: '清除全部本地数据' }));
    await user.click(await screen.findByRole('button', { name: '确认清除' }));

    await waitFor(() => {
      expect(harness.getSnapshotCount()).toBe(0);
    });
  });

  it('Settings local API Key manager saves/clears safely and never renders plaintext key in DOM', async () => {
    const user = userEvent.setup();
    const syntheticKey = 'fake_local_test_key_9988';
    const harness = createTestAdapter({ initialKeyConfigured: false });
    render(<App api={harness.api} />);

    // Dashboard shows missing API key banner when unconfigured
    expect(await screen.findByText(/尚未配置本机 ALS API Key/)).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: '前往配置 Key' }));
    const keyInput = screen.getByLabelText('输入 ALS API Key') as HTMLInputElement;
    expect(keyInput.type).toBe('password');

    await user.type(keyInput, syntheticKey);
    await user.click(screen.getByRole('button', { name: '保存至本机' }));

    // Masked hint shown, input cleared, raw key never displayed in visible text
    expect(await screen.findByText(/已生效 · ••••••••9988/)).toBeInTheDocument();
    expect(keyInput.value).toBe('');
    expect(document.body.textContent).not.toContain(syntheticKey);

    await user.click(screen.getByRole('button', { name: '移除本机 Key' }));
    expect(await screen.findByText('未配置')).toBeInTheDocument();
  });

  it('T18: anonymous share report omits display name & UID, copies clipboard, cancel PNG leaves zero writes', async () => {
    const user = userEvent.setup();
    const harness = createTestAdapter({
      chooseSavePngPathHandler: async () => null,
    });
    render(<App api={harness.api} />);

    await user.click(await screen.findByRole('button', { name: /DCG_ShaoChieh/ }));
    await user.click(await screen.findByRole('button', { name: '战报预览' }));

    const preview = await screen.findByTestId('share-text-preview');
    expect(preview.textContent).toContain('匿名玩家');
    expect(preview.textContent).not.toContain('DCG_ShaoChieh');
    expect(preview.textContent).not.toContain('pc-dcg-shaochieh');

    await user.click(screen.getByRole('button', { name: '复制纯文本战报' }));
    expect(harness.copiedTexts[0]).toBe(preview.textContent);

    await user.click(screen.getByRole('button', { name: '保存 1200×675 PNG' }));
    expect(harness.savedPngCalls.length).toBe(0);
    expect(await screen.findByText(/已取消保存战报图片/)).toBeInTheDocument();
  });

  it('T19: 4-mode map rotation (地图与状态) handles expiry & missing end_utc and displays Live Server Status panel', async () => {
    const user = userEvent.setup();
    const fixedNow = Date.parse('2026-12-31T10:00:00Z');

    const { api } = createTestAdapter({
      allRotationsHandler: async (): Promise<MapRotationSnapshot[]> => [
        {
          mode: 'br_ranked',
          status: 'expired',
          current_map: "World's Edge",
          event_name: null,
          asset_url: null,
          next_map: 'Storm Point',
          next_asset_url: null,
          start_utc: '2026-12-31T08:00:00Z',
          end_utc: '2026-12-31T10:00:00Z',
          source: 'apex_legends_status',
          source_label: 'Apex Legends Status API',
          source_url: 'https://apexlegendsstatus.com/current-map',
          fetched_at_utc: '2026-12-31T09:50:00Z',
          stale: true,
          message: '本轮地图已到达切换点，等待来源更新。',
        },
        {
          mode: 'br_pubs',
          status: 'active',
          current_map: 'Olympus',
          event_name: null,
          asset_url: null,
          next_map: null,
          next_asset_url: null,
          start_utc: null,
          end_utc: null,
          source: 'apex_legends_status',
          source_label: 'Apex Legends Status API',
          source_url: 'https://apexlegendsstatus.com/current-map',
          fetched_at_utc: '2026-12-31T09:50:00Z',
          stale: false,
          message: '缺少明确 UTC 切换时间',
        },
        {
          mode: 'ltm',
          status: 'active',
          current_map: 'Kings Canyon',
          event_name: 'Control',
          asset_url: null,
          next_map: 'E-District',
          next_asset_url: null,
          start_utc: '2026-12-31T09:30:00Z',
          end_utc: '2026-12-31T10:30:00Z',
          source: 'apex_legends_status',
          source_label: 'Apex Legends Status API',
          source_url: 'https://apexlegendsstatus.com/current-map',
          fetched_at_utc: '2026-12-31T09:50:00Z',
          stale: false,
          message: null,
        },
        {
          mode: 'wildcard',
          status: 'active',
          current_map: 'Broken Moon',
          event_name: 'Wildcard',
          asset_url: null,
          next_map: 'Olympus',
          next_asset_url: null,
          start_utc: '2026-12-31T09:00:00Z',
          end_utc: '2026-12-31T11:00:00Z',
          source: 'apex_legends_status',
          source_label: 'Apex Legends Status API',
          source_url: 'https://apexlegendsstatus.com/current-map',
          fetched_at_utc: '2026-12-31T09:50:00Z',
          stale: false,
          message: null,
        },
      ],
    });

    render(<App api={api} nowProvider={() => fixedNow} />);
    await user.click(screen.getByRole('button', { name: '地图与状态' }));

    const rankedCard = await screen.findByTestId('rotation-br_ranked');
    const pubsCard = screen.getByTestId('rotation-br_pubs');
    const ltmCard = screen.getByTestId('rotation-ltm');
    const wildcardCard = screen.getByTestId('rotation-wildcard');

    expect(within(rankedCard).getByText(/世界尽头/)).toBeInTheDocument();
    expect(within(rankedCard).getByText('等待来源更新')).toBeInTheDocument();

    expect(within(pubsCard).getByText(/奥林匹斯/)).toBeInTheDocument();
    expect(within(pubsCard).getByText(/缺少明确 UTC 切换时间，不显示倒计时/)).toBeInTheDocument();
    expect(within(pubsCard).getByText('来源未提供下一张地图')).toBeInTheDocument();

    expect(within(ltmCard).getByText(/诸王峡谷/)).toBeInTheDocument();
    expect(within(ltmCard).getByText('控制模式')).toBeInTheDocument();

    expect(within(wildcardCard).getByText(/残月/)).toBeInTheDocument();
    expect(within(wildcardCard).getByText('百变模式')).toBeInTheDocument();

    // Live EA / Apex Server Status panel
    const serverPanel = screen.getByLabelText('EA / Apex 实时服务器状态');
    expect(await within(serverPanel).findByText('Origin 登录')).toBeInTheDocument();
    expect(within(serverPanel).getByText('Apex 跨平台联机')).toBeInTheDocument();
    expect(within(serverPanel).getByText('42 ms')).toBeInTheDocument();
    expect(within(serverPanel).getByText('偏慢')).toBeInTheDocument();
  });

  it('T20: keyboard drawer open via Enter and close via Esc on live match table', async () => {
    const user = userEvent.setup();
    const { api } = createTestAdapter();
    render(<App api={api} />);

    await user.click(await screen.findByRole('button', { name: /DCG_ShaoChieh/ }));
    expect(await screen.findByRole('heading', { name: 'DCG_ShaoChieh' })).toBeInTheDocument();

    const firstMatchRow = screen.getAllByRole('row')[1]!;
    firstMatchRow.focus();
    await user.keyboard('{Enter}');
    expect(await screen.findByRole('dialog', { name: '单局排位详情' })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: '单局排位详情' })).not.toBeInTheDocument();
    });
  });

  it('Settings displays free ALS API Key 3-step application guide, unlocked data scope checklist, and opens official portal', async () => {
    const user = userEvent.setup();
    const harness = createTestAdapter({ initialKeyConfigured: false });
    render(<App api={harness.api} />);

    await user.click(screen.getByRole('button', { name: '设置' }));

    const guide = await screen.findByLabelText('ALS API Key 免费申请指南与数据范围');
    expect(within(guide).getByText('如何免费申请个人 ALS API Key')).toBeInTheDocument();
    expect(within(guide).getByText(/portal\.apexlegendsapi\.com/)).toBeInTheDocument();
    expect(within(guide).getByText(/My API Access/)).toBeInTheDocument();
    expect(within(guide).getByText(/配置 API Key 后可查（官方实时全量数据）/)).toBeInTheDocument();
    expect(within(guide).getByText(/不配置 Key 也能查（公开榜单与本地工具）/)).toBeInTheDocument();
    expect(within(guide).getByText(/全英雄追踪器画廊/)).toBeInTheDocument();
    expect(within(guide).getByText(/Top 750 实时猎杀排行榜/)).toBeInTheDocument();

    await user.click(within(guide).getByRole('button', { name: /前往官网免费申请 API Key/ }));
    expect(harness.openedExternal).toContainEqual(
      expect.objectContaining({ target: 'als_api_portal' }),
    );
  });

  it('Profile renders clean segmented party distribution (78%, no "of 58" or "((") and observed squadmate history when live_squad is null', async () => {
    const user = userEvent.setup();
    const offlineSquadSnap = buildMockLiveSnapshot('DCG_ShaoChieh', 'pc-dcg-shaochieh', {
      platform: 'PC',
      rank: 'Apex 猎杀者 #4',
      currentRp: 58_231,
      ladderPos: 4,
      source: 'apex_ranked',
      liveSquad: null,
    });

    const { api } = createTestAdapter({
      leaderboardPlayerHandler: async () => offlineSquadSnap,
    });
    render(<App api={api} />);

    await user.click(await screen.findByRole('button', { name: /DCG_ShaoChieh/ }));
    expect(await screen.findByRole('heading', { name: 'DCG_ShaoChieh' })).toBeInTheDocument();

    // When live_squad is null, Overview displays persisted observed squadmate history
    expect(screen.getByText(/近期同队车队记录/)).toBeInTheDocument();
    expect(screen.getByText('ObservedMateX')).toBeInTheDocument();
    expect(screen.getByText(/同队\s*3\s*次/)).toBeInTheDocument();

    // Neither Overview nor Analytics should leak raw "of 58" or double parentheses "(("
    expect(document.body.textContent).not.toContain('of 58');
    expect(document.body.textContent).not.toContain('((');

    await user.click(screen.getByRole('tab', { name: /上分与徽章/ }));
    const partyCard = screen.getByLabelText('单排双排三排分布统计');
    expect(within(partyCard).getAllByText(/三排/).length).toBeGreaterThan(0);
    expect(within(partyCard).getAllByText(/78%/).length).toBeGreaterThan(0);
    expect(partyCard.textContent).not.toContain('of 58');
    expect(partyCard.textContent).not.toContain('((');
  });

  it('RankEmblem renders official Apex Predator PNG URL on the Dashboard Predator card', async () => {
    const { api } = createTestAdapter();
    render(<App api={api} />);

    const predCard = await screen.findByLabelText('PC 猎杀者实时门槛');
    expect(await within(predCard).findByText('18,987 RP')).toBeInTheDocument();

    const emblemImg = predCard.querySelector<HTMLImageElement>(
      'img[src="https://api.mozambiquehe.re/assets/ranks/apexpredator1.png"]',
    );
    expect(emblemImg).toBeInTheDocument();
    expect(emblemImg).toHaveAttribute(
      'src',
      'https://api.mozambiquehe.re/assets/ranks/apexpredator1.png',
    );
  });

  it('LeaderboardView rapid platform switch race condition: slow PC response resolving after PS4 must not overwrite PS4', async () => {
    const user = userEvent.setup();
    let captureLeaderboard = false;
    let resolveSlowPc!: (page: LeaderboardPage) => void;
    let resolveFastPs4!: (page: LeaderboardPage) => void;

    const { api } = createTestAdapter({
      leaderboardHandler: (platform, page) => {
        if (!captureLeaderboard) {
          return Promise.resolve({
            platform,
            page,
            entries: [],
            pred_cap_rp: 18_987,
            fetched_at_utc: '2026-12-31T09:50:00Z',
            source_label: 'ApexRanked 实时猎杀榜',
            source_url: 'https://apexranked.com/?platform=PC&page=1',
          });
        }
        return new Promise<LeaderboardPage>((resolve) => {
          if (platform === 'PC') {
            resolveSlowPc = resolve;
          } else {
            resolveFastPs4 = resolve;
          }
        });
      },
    });

    render(<App api={api} />);
    expect(await screen.findByText('18,987 RP')).toBeInTheDocument();

    captureLeaderboard = true;
    await user.click(screen.getByRole('button', { name: '猎杀排行榜' }));

    // Rapidly switch to PlayStation while PC leaderboard request is still pending
    await user.click(screen.getByRole('button', { name: 'PlayStation' }));

    // Fast PS4 response resolves first
    resolveFastPs4({
      platform: 'PS4',
      page: 1,
      pred_cap_rp: 16_420,
      fetched_at_utc: '2026-12-31T09:50:00Z',
      source_label: 'ApexRanked 实时猎杀榜',
      source_url: 'https://apexranked.com/?platform=PS4&page=1',
      entries: [
        {
          rank: 1,
          display_name: 'PS4PredKing',
          profile_slug: 'ps4-predking',
          platform: 'PS4',
          tier: 'Apex Predator',
          rp: 55_120,
          delta_24h: 980,
          last_match_delta: 210,
          legend: 'Horizon',
          avatar_url: null,
          party: 'TRIO',
          presence: 'In match 6m',
          presence_state: 'in_match',
        },
      ],
    });

    expect(await screen.findByText('PS4PredKing')).toBeInTheDocument();
    expect(screen.getByText('16,420 RP')).toBeInTheDocument();

    // Slow PC response resolves afterward — MUST NOT overwrite PS4 view
    resolveSlowPc({
      platform: 'PC',
      page: 1,
      pred_cap_rp: 19_999,
      fetched_at_utc: '2026-12-31T09:50:00Z',
      source_label: 'ApexRanked 实时猎杀榜',
      source_url: 'https://apexranked.com/?platform=PC&page=1',
      entries: [
        {
          rank: 1,
          display_name: 'StalePcPred',
          profile_slug: 'pc-stalepcpred',
          platform: 'PC',
          tier: 'Apex Predator',
          rp: 71_000,
          delta_24h: 500,
          last_match_delta: 120,
          legend: 'Ash',
          avatar_url: null,
          party: 'TRIO',
          presence: 'Offline',
          presence_state: 'offline',
        },
      ],
    });

    await waitFor(() => {
      expect(screen.getByText('PS4PredKing')).toBeInTheDocument();
      expect(screen.queryByText('StalePcPred')).not.toBeInTheDocument();
      expect(screen.queryByText('19,999 RP')).not.toBeInTheDocument();
    });
  });

  it('ShareModal closes and re-opens cleanly without stale report flash across players', async () => {
    const user = userEvent.setup();
    let deferReport = false;
    let resolveDeferredReport!: (report: ShareReport) => void;

    const makeReport = (rankLabel: string): ShareReport => ({
      text: `匿名玩家 · ${rankLabel} ｜最近 2 条排位 +225 RP ｜最高伤害 1,481 ｜伤害覆盖 1/2 ｜公开来源记录`,
      player_label: '匿名玩家',
      rank_label: rankLabel,
      window_label: '最近 2 条排位',
      net_rp_label: '+225 RP',
      max_damage_label: '1,481',
      avg_damage_label: '1,481',
      damage_coverage_label: '1/2',
      kills_label: '4',
      origin_badge: '公开来源记录',
      disclaimer: '仅统计已记录排位，未含账号编号、队友与查询时间',
    });

    const { api } = createTestAdapter({
      buildShareReportHandler: (req) => {
        const report = makeReport(req.snapshot.rank ?? '段位未记录');
        if (!deferReport) {
          return Promise.resolve(report);
        }
        return new Promise<ShareReport>((resolve) => {
          resolveDeferredReport = resolve;
        });
      },
    });

    render(<App api={api} />);

    // Open Player A and ShareModal
    await user.click(await screen.findByRole('button', { name: /DCG_ShaoChieh/ }));
    await user.click(await screen.findByRole('button', { name: '战报预览' }));
    const previewA = await screen.findByTestId('share-text-preview');
    expect(previewA.textContent).toContain('Apex 猎杀者 #4');
    expect(screen.getByLabelText('1200×675 战报图片预览')).toBeInTheDocument();

    // Close ShareModal
    await user.click(screen.getByRole('button', { name: '关闭 (Esc)' }));
    await waitFor(() => {
      expect(screen.queryByRole('dialog', { name: '个人战报预览' })).not.toBeInTheDocument();
    });

    // Switch to Player B and re-open ShareModal while Player B's report is still pending
    const squadBanner = screen.getByLabelText('当前实时车队与排位对局');
    await user.click(within(squadBanner).getByRole('button', { name: /TeammateAlpha/ }));
    expect(await screen.findByRole('heading', { name: 'TeammateAlpha' })).toBeInTheDocument();

    deferReport = true;
    await user.click(screen.getByRole('button', { name: '战报预览' }));

    // Modal is open, but Player A's stale report MUST NOT flash while Player B's report is pending
    const dialog = await screen.findByRole('dialog', { name: '个人战报预览' });
    expect(within(dialog).queryByTestId('share-text-preview')).not.toBeInTheDocument();
    expect(dialog.textContent).not.toContain('Apex 猎杀者 #4');

    // Resolve Player B's report -> renders cleanly with fresh canvas
    resolveDeferredReport(makeReport('Apex 猎杀者 #18'));
    const previewB = await within(dialog).findByTestId('share-text-preview');
    expect(previewB.textContent).toContain('Apex 猎杀者 #18');
    expect(previewB.textContent).not.toContain('Apex 猎杀者 #4');
    expect(within(dialog).getByLabelText('1200×675 战报图片预览')).toBeInTheDocument();
  });

  it('SettingsView preserves API key input when saveApiKey rejects with an error', async () => {
    const user = userEvent.setup();
    const syntheticKey = 'synthetic_rejected_key_5566';

    const { api } = createTestAdapter({
      initialKeyConfigured: false,
      saveApiKeyHandler: async () => {
        throw {
          code: 'storage_error',
          message: '无法写入本机密钥文件',
          retry_after_s: null,
          candidates: [],
          cached_fallback: null,
        } satisfies AppError;
      },
    });

    render(<App api={api} />);

    await user.click(screen.getByRole('button', { name: '设置' }));
    const keyInput = screen.getByLabelText('输入 ALS API Key') as HTMLInputElement;
    await user.type(keyInput, syntheticKey);
    await user.click(screen.getByRole('button', { name: '保存至本机' }));

    // Error toast shown, key status remains unconfigured, and typed input is preserved
    expect(await screen.findByText('无法写入本机密钥文件')).toBeInTheDocument();
    expect(keyInput.value).toBe(syntheticKey);
    expect(screen.getByText('未配置')).toBeInTheDocument();
  });
});
