<div align="center">

<img src="src-tauri/icons/128x128@2x.png" alt="ApexDesk Logo" width="84" height="84" />

# ApexDesk

**Apex Legends 实时排位战绩、Top 750 猎杀榜与实时车队侦察 Windows 桌面客户端**

*Built with Rust · Tauri 2 · React · TypeScript (Strict) · SQLite*

<p>
  <a href="README.md"><strong>简体中文</strong></a> ·
  <a href="README.en.md">English</a>
</p>

<p>
  <img src="https://img.shields.io/badge/Version-0.5.0-e63946?style=flat-square" alt="Version 0.5.0" />
  <img src="https://img.shields.io/badge/Platform-Windows%2010%2F11%20x64-0078d4?style=flat-square" alt="Windows x64" />
  <img src="https://img.shields.io/badge/Stack-Rust%20%2B%20Tauri%202%20%2B%20React-111319?style=flat-square" alt="Rust + Tauri 2 + React" />
  <img src="https://img.shields.io/badge/Tests-36%20FE%20%2B%2045%20Rust%20Passing-34d399?style=flat-square" alt="Tests Passing" />
</p>

</div>

---

<p align="center">
  <img src="docs/screenshots/01-live-dashboard.png" alt="ApexDesk v0.5.0 Live Esports Command Center" width="100%" />
</p>

## 简介

**ApexDesk** 是一款面向 Apex Legends 玩家的轻量级原生 Windows 桌面应用。它以 **Obsidian Editorial** 极简炭灰视觉风格重构战绩查询体验，将 **Apex Legends Status (ALS) 官方 API** 与 **ApexRanked 实时榜单/对局遥测** 深度融合于同一窗口：

- **无需运行游戏、无需覆盖层、不读写游戏进程或内存**，完全基于公开 HTTPS 接口与用户本机个人 API Key 运行。
- **开箱即用**：免 Key 即可直接查看 Top 750 实时猎杀排行榜、进行中的猎杀开黑车队与队友、上分会话分析、手动粘贴补录与匿名 PNG 战报导出；配置免费个人 ALS API Key 后即刻解锁全平台任意玩家实时档案、官方高清头像/英雄立绘、4 队列超清地图壁纸与全球服务器状态。
- **严格数据诚实与隐私隔离**：缺失字段绝不造假，不臆测未公开的历史路人队友名单，个人 API Key 仅存于本机操作系统私有目录，严禁且绝不写入仓库或上传第三方。

---

## 核心特性

| 模块 | 能力亮点 |
| --- | --- |
| **实时电竞指挥台** | 四平台 `#750` 猎杀门槛（支持一键直查 PC `#750` 守门员）、无遮挡 3.2:1 超宽幅官方地图全景壁纸与精准倒计时、PC Top 10 实时猎杀榜、进行中车队数量统计与最近查询快速切换。 |
| **Top 750 猎杀排行榜** | 覆盖 PC / PlayStation / Xbox 完整 15 页 750 强榜单、前三名领奖台卡片、直接标注 **`车队中 · X人`** 并支持 **「仅看车队/游戏中」** 一键筛选；点击任意玩家名即刻打开双源融合超级档案。 |
| **实时车队与本地车队记忆** | 直连进行中的猎杀对局大厅，按真实 `squad_group` 分组展示确认同队的 2/3 排队友与单排玩家，点击任意队友直达档案；本地 SQLite（Schema v3）自动记录近期观测到的同队组合，玩家下线后仍可回看 **「近期同队车队记录」**。 |
| **双栏双源融合超级档案** | 自动通过 `player_uid` 双向关联 ALS `/bridge` 与 ApexRanked 数据，支持 EA 原名与 Steam 显示名联合匹配；分为 **总览与对局 / 上分与徽章 / 全英雄画廊** 三页签，包含 Apple 风格三色分段组队占比条、视觉化上分会话卡片（加分率进度条、场均 RP、本地时间）、英雄效率横向条、历史赛季段位、皮肤稀有度、账号/武器精通徽章与全英雄无裁切立绘画廊。 |
| **智能搜索召回** | 统一命令栏风格搜索框，点击即带出历史查过的账号，输入任意片段（如查过 `AAAAB` 后输入 `B`）0ms 本地子串匹配高亮召回，并行支持在线模糊搜索联想与键盘 `↑`/`↓`/`Enter`/`Esc` 导航。 |
| **全量本地时区与中文化** | 自动将 `PST` / `PDT` / `UTC` 时间转为本机 Windows 时区；内置完整中文词典翻译 `BR Kills` 等追踪器、29 种武器精通徽章、赛季段位徽章、稀有度、单/双/三排与全球服务器区名。 |
| **4 队列地图 & 全球服务器** | 独立呈现 BR 排位、BR 匹配、LTM 混合与 Wildcard 狂野模式官方全景壁纸及 UTC 本地倒计时（到期自动停表不推演），并实时监控 Origin / EA / 跨平台 / 主机服务器延迟与可用性。 |
| **匿名战报导出 & 手动补录** | 支持纯文本一键复制与本地保存 `1200×675` 高清 PNG 战报卡片（默认匿名，严格剔除 UID、队友与本地路径）；支持手动粘贴可见排位卡片文本预览校验并独立命名空间保存。 |

---

## 免费申请 ALS 官方 API Key 指南（附可查数据对照）

ApexDesk 不内置共享密钥，也不上传用户密钥。强烈建议花 2 分钟申请一个属于自己的**免费个人 ALS API Key**（无需提供或绑定 EA 游戏账号密码）：

### 申请与配置步骤（3 步完成）

1. **访问官方开发者门户**：打开 [https://portal.apexlegendsapi.com/](https://portal.apexlegendsapi.com/)，使用邮箱或 Discord 免费注册并登录。
2. **复制个人 API Key**：登录后进入 **My API Access** 页面，复制系统自动分配的个人 API Key（约 32 位十六进制字符串）。
3. **在本机 ApexDesk 中保存**：
   - 启动 ApexDesk → 左侧 **设置 → ALS 官方 API Key（仅存本机）** → 粘贴 Key 并点击 **保存至本机**（设置页内也提供「前往官网免费申请 API Key」直达按钮）。
   - 密钥仅写入本机私有文件 `%APPDATA%\com.dxcqaq.apexdesk\als-api.key`（开发调试亦可设置环境变量 `APEXDESK_ALS_API_KEY`，见 [.env.example](.env.example)）。

### 配置 API Key 后能查哪些数据？

| 数据与功能维度 | 免 Key（开箱可用） | 配置免费 ALS API Key 后 |
| --- | :---: | :---: |
| PC / PS4 / Xbox Top 750 实时猎杀榜、点击直查、车队标注与筛选 | 支持 | 支持 |
| 「实时车队」进行中猎杀对局、确认同队队友侦察与本地车队记忆 | 支持 | 支持 |
| 榜内玩家 7 日排位明细、RP 曲线、上分会话卡片、单/双/三排分布、历史赛季段位 | 支持 | 支持 |
| 手动粘贴补录个人排位记录 + 纯文本 / `1200×675` 匿名 PNG 战报导出 | 支持 | 支持 |
| **全平台（PC / PS4 / Xbox / Switch）任意玩家 EA ID / 数字 UID 实时档案直查** | 仅部分数字 UID 静态页 | **完整支持** |
| **官方头像 / 全幅英雄横幅 / 全身透明立绘、俱乐部标签、等级与声望进度、封禁状态** | — | **完整支持** |
| **全英雄追踪器画廊（含全服百分位）、皮肤/边框/姿势稀有度、账号与武器精通徽章** | — | **完整支持** |
| **多维生涯统计（击杀、伤害、胜场、场次、爆头、复活、处决、护盾伤害、K/D）** | — | **完整支持** |
| **四平台实时 `#750` 猎杀门槛（PC / PS4 / Xbox / Switch + 守门员直查）** | — | **完整支持** |
| **4 队列超清官方地图全景壁纸与精准倒计时（排位 / 匹配 / LTM / Wildcard）** | 仅基础排位/匹配 | **完整 4 队列高清壁纸** |
| **EA / Apex 全球实时服务器状态与延迟监控（亚洲/欧美/跨平台/主机网络）** | — | **完整支持** |

> **关于队友信息的透明说明**：EA 官方公开接口本身不对外返回普通历史对局中的随机路人队友名单。ApexDesk 仅展示两类 100% 真实可核验的队友信息：① `apexranked.com/api/lobbies` 中处于实时对局的确认 `squad_group` 同队队友；② 本机 SQLite 自动沉淀的近期同队观测记录。对于无法核验的历史路人局，本工具绝不编造或猜测队友。

---

## 安全与隐私架构

- **密钥物理隔离**：个人 API Key 仅保存于 `%APPDATA%\com.dxcqaq.apexdesk\als-api.key`，前端永远只能读取尾部遮罩状态（`••••••••xxxx`）；Rust 网络层强制 `Authorization` 请求头**仅允许发往 `https://api.mozambiquehe.re`**，并内置 550ms 礼貌限速与错误脱敏（自动抹除 24+ 位十六进制密钥、Cookie 与本机路径）。
- **严格 CSP 与 URL 白名单**：Tauri CSP 显式锁定允许加载的图片域名；所有外部原站跳转按钮均走 Rust 后端强校验白名单，拒绝任意 URL 注入。
- **本地 SQLite 安全容错**：数据存储于 `%APPDATA%\com.dxcqaq.apexdesk\apexdesk.sqlite`，开启 `WAL` + `busy_timeout` 与全套查询索引，支持事务化版本迁移（v1 → v4），遇到损坏或不兼容版本时保留原文件并自动降级为内存模式运行；用户可在「设置」中随时关闭历史记录或按范围清除本地数据（清理操作绝不影响已导出的 PNG 战报文件）。
- **Git 仓库洁净保护**：[.gitignore](.gitignore) 严格屏蔽 `.env`、`*.key`、`*.sqlite`、`*.exe`、`*.msi`、`/dist/`、`/src-tauri/target/` 等所有敏感与构建文件。

---

## 技术栈与项目结构

```text
ApexDesk/
├── src/                         # React 18 + TypeScript (Strict) 前端
│   ├── api/                     # Tauri IPC 客户端、类型契约、时区与中文化词典
│   ├── components/              # SafeImage、高清矢量图标、段位徽章、RP 曲线、对局抽屉
│   ├── features/                # dashboard / leaderboard / lobbies / profile / rotation / history / settings / import / share
│   ├── styles/                  # Obsidian Editorial 设计系统（theme.css / layout.css）
│   └── test/                    # Vitest + Testing Library 自动化验收测试套件
├── src-tauri/                   # Rust + Tauri 2 桌面后端
│   ├── src/
│   │   ├── key_store.rs         # 本机 AppData 密钥管理（自动剥离 UTF-8 BOM + 遮罩输出）
│   │   ├── providers/           # ALS 官方 API、ApexRanked 榜单/车队/搜索、地图与手动导入解析器
│   │   ├── service.rs           # 双源交叉融合、多名称车队匹配、缓存与请求合并去重
│   │   ├── store.rs             # SQLite 持久化与 Schema v3 车队记忆
│   │   ├── domain.rs / metrics.rs / error.rs / commands.rs
│   └── icons/                   # 4× 超采样多分辨率 Windows 图标（16–256px）
├── docs/                        # 实测矩阵、设计文档、进度记录与高 DPI 实机截图
└── samples/ & scripts/          # 离线回归基线样本与校验脚本
```

---

## 开发环境与构建指南（Windows 10/11 x64）

### 前置依赖

1. **Node.js 18 LTS+** 与 `npm`
2. **Rust stable** 与 **Cargo**（`x86_64-pc-windows-msvc`）
3. **Visual Studio 2022 Build Tools**（勾选「使用 C++ 的桌面开发」与 Windows 10/11 SDK）
4. **Microsoft Edge WebView2 Runtime**（Windows 11 默认内置；安装包自带 `downloadBootstrapper`）

### 安装、校验与打包命令

```powershell
# 1. 安装前端锁定依赖
npm ci

# 2. 离线样本基线脚本校验
node scripts/verify-samples.mjs

# 3. 前端类型检查、单元测试与验收测试（36 项）及生产构建
npm run typecheck
npm test
npm run build

# 4. Rust 格式检查、Clippy 静态检查（零警告）与单元测试（45 项）
cargo fmt --manifest-path src-tauri/Cargo.toml --all -- --check
cargo clippy --manifest-path src-tauri/Cargo.toml --all-targets -- -D warnings
cargo test --manifest-path src-tauri/Cargo.toml

# 5. 开发模式运行桌面窗口
npm run tauri dev

# 6. 构建 Windows x64 正式可执行文件与安装包（NSIS / MSI）
npm run tauri build
```

打包产物默认输出至（不纳入 Git 版本控制）：
- 便携可执行文件：`src-tauri/target/release/apexdesk.exe`
- NSIS 安装包：`src-tauri/target/release/bundle/nsis/ApexDesk_0.5.0_x64-setup.exe`
- MSI 安装包：`src-tauri/target/release/bundle/msi/ApexDesk_0.5.0_x64_en-US.msi`

---

## 文档导航

- [English README](README.en.md)
- [开发进度与校验日志](docs/PROGRESS.md)
- [数据源可行性实测矩阵](docs/provider-matrix.md)
- [架构与产品设计说明](docs/02-product.md) · [Rust 实现计划](docs/03-rust-plan.md)

## 免责声明

ApexDesk 为独立开源社区工具，与 Electronic Arts (EA) 或 Respawn Entertainment 无任何官方隶属关系。游戏角色、地图壁纸、段位图标及相关商标版权归其各自所有者所有。本软件严格遵守公开接口访问礼仪，不包含任何作弊、内存读写、覆盖层或账号代登功能。
