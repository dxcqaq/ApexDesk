# ApexDesk 开发进度日志

更新时间：2026-12-31

## 当前阶段（v0.5.0 深度代码审查优化 + 官方原版猎杀/全段位徽章完成，已公开发布）

在 v0.5.0 基础上完成了**双路全盘代码审查与 5 路并行极限优化**：

1. **官方原版游戏内段位徽章替换**：
   - `RankEmblem.tsx` 全面接入 `https://api.mozambiquehe.re/assets/ranks/*.png` 官方原版高清段位图（含 `apexpredator1.png` 原版猎杀骷髅角徽章、`master1.png` 及钻石至菜鸟全小段），支持罗马与阿拉伯小段解析，仅在断网时平滑回退至内置矢量图。
2. **Rust 后端安全加固与极限性能优化（45/45 单测通过）**：
   - **安全加固**：HTTP 客户端改用逐跳校验的 `Policy::custom` 阻断 302 重定向 SSRF；ALS `/bridge` 改用 `Url::query_pairs_mut()` 根治特殊字符参数注入；严格清洗 `ApexRankedPlayer` 路径参数；增强 `error.rs` 全盘符路径与长令牌脱敏；`save_share_png` 增加解码前 Base64 体积预检。
   - **并发防死锁与并行提速**：`in_flight` 改用 `std::sync::Mutex` + RAII `Drop` 守卫彻底消除取消/panic 死锁；以 `tokio::join!` 并行化榜单、档案与实时车队拉取；`apexranked.com` 并发提升至 3（`api.mozambiquehe.re` 保持 1 并发 + 550ms 礼貌限流）；地图降级路径合并为单次请求单次解析；有界 `live_cache`（64 条上限 + 过期驱逐）与延迟错误兜底查询。
   - **解析与数据库极限优化**：全部 54 处 CSS `Selector::parse` 改为 `OnceLock` 静态编译缓存；修复 `parse_ranked_overview` 的 `O(N²)` 全树扫描、`parse_br_rp_delta` `i32::MIN` 溢出与 `import.rs` 硬编码平台；SQLite 升级 Schema v4（平滑 v1/v2/v3 → v4 迁移），新增 4 个查询索引、`busy_timeout(5s)`、`synchronous = NORMAL` 并修复 `cached_at_utc` 真实时间；删除死模块 `veryapex.rs` 与死代码。
3. **前端零竞态、0 Hz 重绘与 CSS 瘦身（36/36 测试通过）**：
   - 为 `DashboardView`、`LobbiesView`、`LeaderboardView`、`RotationView`、`App.tsx`、`ImportModal` 补齐异步序号与卸载防竞态守卫，修复在途请求回写与 `ShareModal` 重开空白画布。
   - 抽离独立 `<MapCountdown />` 组件（支持页面隐藏自动暂停），将指挥台与地图页每秒 1Hz 全页重绘降至 **0 次/秒**；`LobbiesView` 车队分组由 3× 降至单次 `useMemo`；`RpTimeline` 三次样条曲线记忆化。
   - 清理 `layout.css` ~300 行死样式与 `theme.css` 9 个未用变量（CSS 生产包缩减 12%），修复 `.kpi-strip` 响应式边框、`SafeImage` 切换闪烁与 hover 过渡冲突，删除 `LevelBadge.tsx` 与 `ServerIcon`。

## 实际执行的验证命令与结果

| 命令 | 结果 | 详情 |
| --- | --- | --- |
| `node scripts/verify-samples.mjs` | **通过** | `PASS: 9 PC profiles, 36 recent records, 14 damage values, 0 known per-match rosters.` |
| `npm run typecheck` | **通过** | `tsc --noEmit` 0 错误（strict 模式） |
| `npm test` | **通过** | `vitest run` **36/36** 通过（`legends.test.ts` 17/17 + `App.acceptance.test.tsx` 19/19，含官方猎杀 PNG 校验、榜单切平台防竞态、ShareModal 重开与 Settings 报错保留输入测试） |
| `npm run build` | **通过** | Vite 生产构建 0.92s（CSS 降至 `34.89 kB`） |
| `cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check` | **通过** | 退出码 0 |
| `cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings` | **通过** | 0 warnings / 0 errors |
| `cargo test --manifest-path src-tauri/Cargo.toml` | **通过** | **45/45** Rust 单元测试通过（含重定向策略、查询编码、RAII `in_flight` 取消、SQLite v3→v4 迁移等 12 项新增单测） |
| `npm run tauri build` | **通过** | 产出优化后的 Windows x64 `0.5.0` `.exe`、NSIS 与 MSI 安装包 |
| `apexdesk.exe` 实机启动与高 DPI 视觉验收 | **通过** | `1942×1106`（150% DPI）实拍确认原版官方 Apex 猎杀徽章、工作室级拉丝钛金属图标、双全景地图与 SQLite v3→v4 平滑迁移全部完美生效 |
| 仓库与全部发布产物敏感信息全量扫描 | **通过** | 全仓库源码/文档/前端包与 3 个已编译二进制扫描，个人 API Key 与本机路径匹配数为 **0** |

## Windows x64 发布产物记录（v0.5.0 优化版，已挂载至 GitHub Release）

| 产物 | 本地路径 | 大小 | SHA-256 | 签名状态 | WebView2 前提 |
| --- | --- | ---: | --- | --- | --- |
| 绿色可执行文件 | `src-tauri/target/release/apexdesk.exe` | 17,888,256 B (17.06 MiB) | `B8B9D496CE5AA2B08A78EEE232D3D1F0254981F0E9D4F6ECFF4DA70FE02A54F6` | 未签名 | 需系统已装 WebView2 Runtime |
| NSIS 安装包 | `src-tauri/target/release/bundle/nsis/ApexDesk_0.5.0_x64-setup.exe` | 4,726,282 B (4.51 MiB) | `3C363339719859881340D5DA568B1BFD336F64A3225189EDF1F935C794241A08` | 未签名 | 内置 `downloadBootstrapper`，缺失时自动引导安装 |
| MSI 安装包 | `src-tauri/target/release/bundle/msi/ApexDesk_0.5.0_x64_en-US.msi` | 6,672,384 B (6.36 MiB) | `E8F638D1C441B512E7055724A41FAEF1C9810E9F0F8C12A288BD943D658413D8` | 未签名 | 内置 `downloadBootstrapper`，缺失时自动引导安装 |

## 实机桌面端截图

- v0.5.0 最终优化版实拍：[docs/screenshots/01-live-dashboard.png](screenshots/01-live-dashboard.png)（真实 `apexdesk.exe` 窗口，150% DPI，含官方原版 Apex 猎杀徽章）。
