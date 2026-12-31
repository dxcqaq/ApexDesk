# M0 无密钥数据源可行性实测矩阵

验证时间：2026-12-31 07:30–07:32 UTC（北京时间 2026-12-31 15:30–15:32）。  
请求约束：纯 HTTP `GET`（超时 12 秒、最大响应 5 MiB、最多 5 次重定向、同主机单并发且间隔 ≥ 1.2 秒、无登录态、无 Cookie、无 API Key、不绕过 Cloudflare/Turnstile 或调用受限前端私有接口）。

> 本文仅记录今日程序实测结果与可复测步骤；此前浏览器人工实测见 [docs/01-field-test.md](01-field-test.md)，不以旧报告替代程序实测。

## 一、实测矩阵

| 数据源与入口 | 验证时间 (UTC) | 输入形式 | 读取方式 | 验证类别 | 原站可见性 | 程序读取结果 | 可用字段 | 不可用原因 / 状态分类 | 可复测步骤 |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| ALS 昵称档案 `https://apexlegendsstatus.com/profile/PC/bunball` | 2026-12-31T07:30:32Z | EA ID (`bunball`) | HTTP GET（静态 HTML） | 程序实测 | 浏览器加载后可见档案、段位与排位卡（见 01-field-test） | HTTP 200，104,537 B，标题 `Player statistics \| Apex Legends Status`，不含 `<script id="alsRecentProfile">` | 无（仅页面壳） | **仅返回 HTML 壳 + 客户端脚本异步加载**（页面含 `/cdn-cgi/challenge-platform/scripts/precursor/main.js` 及 `fetchApiData("/core/interface-v2?token=CSRF_PRE_PROD&...")`） | `Invoke-WebRequest https://apexlegendsstatus.com/profile/PC/bunball` 检查是否含 `id="alsRecentProfile"` |
| ALS 数字档案 `https://apexlegendsstatus.com/profile/uid/PC/1009365325056` | 2026-12-31T07:31:39Z | ALS 站内数字档案号 (`1009365325056`) | HTTP GET（静态 HTML） | 程序实测 | 浏览器可见 `bunball`、白金 II、10,150 RP | HTTP 200，244,976 B，含 SSR `<script type="application/json" id="alsRecentProfile">` 与 `.v2-sb-stat__value` | `profile_key` (`1009365325056`)、`platform` (`PC`)、`display_name` (`bunball`)、`rank` (`Platinum 2`)、`current_rp` (`10150`)、`legend` (`Pathfinder`) | 档案字段完整可读；逐局历史见下行 | `GET /profile/uid/PC/1009365325056`，提取 `#alsRecentProfile` JSON 及 `BR Rank` 数值 |
| ALS 数字档案 `https://apexlegendsstatus.com/profile/uid/PC/1004612662532` (CS) | 2026-12-31T07:31:36Z | ALS 站内数字档案号 (`1004612662532`) | HTTP GET（静态 HTML） | 程序实测 | 浏览器可见档案与 Match history 卡片 | HTTP 200，277,475 B，SSR 返回 `CS`、`Platinum 4`、`8,745 RP`、`Seer`；`#MMv2Data` 为加载占位符 | 档案：`display_name`、`profile_key`、`platform`、`rank`、`current_rp`、`legend` | 逐局卡片：**懒加载空区**（`#match-history` 内 `#MMv2Data` 仅含 `Loading data…` 占位，不含 `.v2-mh-session` 或 `BR▲/BR▼`）；小队：**懒加载空区**（`#squadData` 仅含 `Loading data…`） | `GET /profile/uid/PC/1004612662532`，检查 `#alsRecentProfile`、`#MMv2Data`、`#squadData` |
| ALS 数字档案 `https://apexlegendsstatus.com/profile/uid/PC/1007501678102` (Drpepper-oishii) | 2026-12-31T07:31:41Z | ALS 站内数字档案号 (`1007501678102`) | HTTP GET（静态 HTML） | 程序实测 | 浏览器可见 `Drpepper-oishii`、钻石 IV、12,264 RP 与 73 条排位卡 | HTTP 200，269,623 B，SSR 返回 `Drpepper-oishii`、`Diamond 4`、`12,264 RP`、`Bangalore`；`#MMv2Data` 无排位卡 | 档案字段同上 | 逐局卡片与小队均为**懒加载空区**（浏览器脚本拉取后方可见） | `GET /profile/uid/PC/1007501678102`，核对 `#alsRecentProfile` 与 `#MMv2Data` |
| ALS 未命中/未缓存数字档案 `https://apexlegendsstatus.com/profile/uid/PC/999999999999999999` | 2026-12-31T07:32:03Z | 不存在的数字编号 | HTTP GET（静态 HTML） | 程序实测 | 浏览器提示未找到或尝试刷新 | HTTP 200，104,734 B，不含 `<script id="alsRecentProfile">`，回落为与昵称页一致的 JS 壳 | 无 | **HTML 壳（未提供明确未找到文案）**：原始 HTML 无法区分“未缓存的合法账号”与“不存在的账号”，程序不得误报为“空赛段”，应标明“来源页需浏览器加载或未命中静态档案” | `GET /profile/uid/PC/999999999999999999`，验证无 `<script id="alsRecentProfile">` |
| VeryApex 档案 `https://www.veryapex.com/player/PC/1008953376108`、`1004612662532` | 2026-12-31T07:30:35Z–07:30:36Z | 已跨站核对 UID | HTTP GET（静态 HTML） | 程序实测 | 浏览器可见名字、大段位与 RP 采样点（见 01-field-test） | HTTP 200，两个 UID 返回字节数完全相同（24,942 B），仅含 Next.js App Router 客户端壳 (`"initialName":"1008953376108","initialExpectedRp":"$undefined"`) | 无（SSR 响应无昵称、段位、RP 或单局记录） | **仅返回 HTML 壳（客户端渲染）**，程序不依赖其私有接口，保留为可核对的外部链接 | `GET https://www.veryapex.com/player/PC/1008953376108` 检查 HTML 正文是否含昵称或 RP |
| ALS 当前地图 `https://apexlegendsstatus.com/current-map` | 2026-12-31T07:31:34Z | 公开页面（无需玩家参数） | HTTP GET（静态 HTML） | 程序实测 | 浏览器可见 BR Pubs、BR Ranked、Mixtape、Freestyle 轮换与倒计时 | HTTP 200，80,782 B，SSR 完整包含 `BR Pubs`（`.container.sdcat`：`Storm Point`，`data-start=1798702200` / `data-end=1798707600`，下一张 `E-District`）与 `BR Ranked`（`.container.brranked`：`World's Edge`，`data-start=1798702200` / `data-end=1798718400`，下一张 `Storm Point`） | `mode`（严格分离 `br_pubs` / `br_ranked`）、`current_map`、`next_map`、`start_utc`、`end_utc`（明确 Unix UTC 秒） | **完全可用（SSR）**；若后续页面改版或时间戳缺失则停止倒计时并提示 | `GET https://apexlegendsstatus.com/current-map`，定位 `.curmap-overview-card` 下 `/current-map/battle_royale/pubs` 与 `/current-map/battle_royale/ranked` |
| Tracker (`https://apex.tracker.gg/`) / ApexRanked (`https://apexranked.com/lobbies`) | 2026-12-31 | 外部网站 | 仅外链 | 尚未测（首版不依赖自动抓取） | 第三方公开站 | 不纳入自动抓取 | 仅受白名单校验的外部链接 | 首版未验证无密钥自动读取可行性，不把猎杀者大厅能力推广到普通段位 | 通过应用内受控 `open_source` 在系统浏览器打开 |

## 二、成功标准与首版能力判定

按 `AI_PROMPT.md` 第 4 节要求，逐项独立判定如下：

1. **在线档案（ALS 数字档案号 `als_profile_key` / `verified_uid`）**：**已验证可用（程序实测通过）**。普通 `GET /profile/uid/PC/{key}` 稳定返回当前昵称、平台、BR 段位、当前 RP 和当前英雄。
2. **在线档案（ALS EA 昵称 `ea_name`）**：**程序直读不可用（返回 HTML 壳）**。客户端需经浏览器脚本和短期签名令牌请求 `/core/interface-v2`。应用层明确告知原因，引导改用 ALS 数字档案号、打开原站查看或使用离线样本 / 手动导入，绝不伪造结果或偷换离线样本。
3. **在线逐局排位历史 / 逐局伤害 / 逐局队友**：**程序直读不可用（懒加载空区 `#MMv2Data` / `#squadData`）**。当通过 ALS 数字档案号在线查询时，应用呈现**部分成功**：正常展示已读取的真实档案与当前 RP，历史区明确返回 `unavailable (lazy_loaded)` 并提示“已读取档案，来源暂未提供逐局数据”，提供“打开原站”与“复制可见战绩 → 本地粘贴预览导入”闭环，绝不把懒加载空区记作“空赛段（0 场）”。
4. **VeryApex 在线档案/历史**：**程序直读不可用（Next.js 客户端壳）**。仅保留受控外链用于跨站核对 UID，不在程序中接入未验证的私有接口。
5. **在线地图轮换（匹配与排位分离）**：**已验证可用（程序实测通过）**。单次 GET `https://apexlegendsstatus.com/current-map` 即可分别提取 BR 匹配与 BR 排位的当前地图、下一张地图和明确 UTC 起止时间戳，支持本地时区展示与精准倒计时。
6. **手动粘贴导入**：**本地完整可用**，与在线来源及离线样本分属独立命名空间，始终显著标记“用户手动导入”。
7. **离线样本模式**：**本地完整可用**，内置仓库 `samples/pc-ranked.json`（9 名 PC 玩家、36 条近期排位、14 条伤害、0 条逐局队友），常驻“离线样本 · 采样日期 2026-12-31”标识。

## 三、限流与安全约束

- 请求白名单主机仅允许 `apexlegendsstatus.com`（外链打开白名单额外允许 `www.veryapex.com`、`apex.tracker.gg`、`apexranked.com`）。
- 同一主机同时最多 1 个在途请求、相同查询去重合并、单次请求总超时 12 秒、解压后正文上限 5 MiB、短期内存/本地缓存 5 分钟。
- 遇到 `429` 遵守 `Retry-After`；遇到 `401` / `403` 或 Cloudflare 验证页立即停止该来源并向用户提示冷却/外链。
- 保留 TLS 校验，所有网页文本一律按不可信纯文本处理。
