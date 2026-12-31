# ApexDesk 开发进度日志

更新时间：2026-12-31

## 当前阶段（v0.5.0 Obsidian Editorial 全局重构、车队记忆与 API 申请指引已完成）

通过 5 路并行开发完成了 v0.5.0 全面升级：

1. **Obsidian Editorial 全局视觉重构**：
   - 全局消灭「胶囊汤（pill-soup）」「霓虹描边框」与「框套框」：所有 `.badge`、`.rp-delta-pill`、排行榜名次改为无边框轻底色；指挥台与玩家详情页统一切换为 Linear 风格下划线页签（`.dash-tabs` / `.profile-subtabs`）；KPI 统一为发丝线分隔条（`.kpi-strip` / `.kpi-grid-2x2`）。
   - 玩家详情页重构为 **双栏编辑式布局（`.profile-editorial-grid`：左侧 356px 车队与核心数据栏 + 右侧走势图与排位明细主栏）**；原被吐槽的三颗发光绿胶囊彻底替换为 **Apple 风格三色分段组队占比条 + 3 行发丝线明细**，并在前后端双侧清洗掉 `78% (45 of 58)` 中的原始英文与双括号。
   - 上分会话记录改为无框发丝线行列表，各英雄排位效率改为横向占比进度条，对局详情抽屉改为清爽发丝线键值对。
2. **实时队友增强与本地 SQLite 车队记忆（Schema v3）**：
   - `store.rs` 升级至 Schema v3（支持 v1/v2 → v3 平滑事务迁移），新增 `observed_squads` 表；每次拉取实时大厅自动持久化已确认 `squad_group` 队友（同一 `lobby_key` 去重不重复累加），离线玩家打开档案自动回显 **「近期同队车队记录」**。
   - 实时车队匹配升级为多名称联合匹配（同时匹配 Steam 显示名与 EA 原名）；Top 10 与 Top 750 猎杀榜直接标注 `车队中 · X人`，榜单新增「仅看车队/游戏中」一键筛选开关。
3. **内置免费 API Key 申请指引与数据能力对照**：
   - 在应用内「设置」页与 `README.md` 同步补充 3 步申请教程、一键直达 `https://portal.apexlegendsapi.com/` 按钮（受控白名单 `als_api_portal`）以及「配置 Key 后可查数据 vs 免 Key 已可查数据」完整清单。

## 实际执行的验证命令与结果（v0.5.0）

| 命令 | 结果 | 详情 |
| --- | --- | --- |
| `node scripts/verify-samples.mjs` | **通过** | `PASS: 9 PC profiles, 36 recent records, 14 damage values, 0 known per-match rosters.` |
| `npm run typecheck` | **通过** | `tsc --noEmit` 0 错误（strict 模式） |
| `npm test` | **通过** | `vitest run` **32/32** 通过（`legends.test.ts` 17/17 + `App.acceptance.test.tsx` 15/15，覆盖分段组队条清洗验证、离线观测队友回显、API 申请说明与官网跳转、智能搜索 `AAAAB`/`B`、实时车队、T14–T20） |
| `npm run build` | **通过** | Vite 生产构建 1.32s（`dist/` 产物就绪） |
| `cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check` | **通过** | 退出码 0 |
| `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings` | **通过** | 0 warnings / 0 errors |
| `cargo test --manifest-path src-tauri/Cargo.toml` | **通过** | **33/33** Rust 单元测试全部通过（新增 `observed_squads` 去重累加、v2→v3 迁移、Steam/EA 跨名车队记忆、榜单车队标注与百分比清洗单测） |
| `npm run tauri build` | **通过** | 成功产出 Windows x64 `0.5.0` `.exe`、NSIS 与 MSI 安装包 |
| `apexdesk.exe` 实机启动与高 DPI 视觉验收 | **通过** | `1942×1106`（150% DPI）实拍确认：Obsidian Editorial 极简炭灰界面、无框发丝线控制台与榜单、下划线页签、高清图标、双全景地图与 SQLite v2→v3 自动迁移全部正常 |
| 仓库与构建产物敏感信息全量扫描 | **通过** | 全仓库源码/文档/前端包与已编译 `v0.5.0 apexdesk.exe` 二进制扫描，个人 API Key 匹配数为 **0** |

## Windows x64 发布产物记录（v0.5.0，未提交进 Git）

| 产物 | 本地路径 | 大小 | SHA-256 | 签名状态 | WebView2 前提 |
| --- | --- | ---: | --- | --- | --- |
| 绿色可执行文件 | `src-tauri/target/release/apexdesk.exe` | 17,938,432 B (17.11 MiB) | `D58B21933EB4245040BCDB3778D2D1244E7CA889AA33AAECC234CCD530207E75` | 未签名 | 需系统已装 WebView2 Runtime |
| NSIS 安装包 | `src-tauri/target/release/bundle/nsis/ApexDesk_0.5.0_x64-setup.exe` | 4,742,779 B (4.52 MiB) | `75F5E462D5D24B8D4A8CE1682E1C96D00357DE7D01ADA9E72754859FA9EFCDE7` | 未签名 | 内置 `downloadBootstrapper`，缺失时自动引导安装 |
| MSI 安装包 | `src-tauri/target/release/bundle/msi/ApexDesk_0.5.0_x64_en-US.msi` | 6,680,576 B (6.37 MiB) | `7B702CD1F62E8A2293E21A5D5ED64A1618285CD28C11DA78715CD956C8E6B96C` | 未签名 | 内置 `downloadBootstrapper`，缺失时自动引导安装 |

## 实机桌面端截图

- v0.5.0 实时电竞指挥台实拍：[docs/screenshots/01-live-dashboard.png](screenshots/01-live-dashboard.png)（真实 `apexdesk.exe` 窗口，150% DPI）。
