# Rust 桌面端实现计划

## 技术选择

暂定 Windows 10/11、Rust、Tauri 2、TypeScript 和 SQLite。Rust 负责数据归一化、校验、统计与缓存。前端只处理输入、显示和导出预览。首个离线版本使用 JSON，暂不需要服务器或密钥。

前端通过 [Tauri commands](https://v2.tauri.app/develop/calling-rust/) 调用 Rust。第三方网页与本地应用界面隔离，外部页面无本地命令权限。使用系统浏览器打开来源链接。

## 最早要解决的技术问题

**网页能看见的排位卡片，Rust 能否在无登录、无密钥的条件下稳定取得？** 当前实测仅证明浏览器可读。之前的样本出现过初始 HTML 没有卡片、渲染后才显示内容的情况。

| 步骤 | 实验 | 通过条件或处理方式 |
| --- | --- | --- |
| 1 | 用浏览器手动打开三名已跨站核验的样本，确认当前档案和数据时间 | 建立当天对照基准，避免把旧快照当成实时真值 |
| 2 | 确认来源允许的使用范围后，用 reqwest 对公开档案做一次普通 GET，用 scraper 解析公开字段 | 同一账号、平台、段位可核对，遇到验证或访问限制立即停止 |
| 3 | 对比初始 HTML 和渲染后的 Match history | 若初始响应没有卡片，返回“未取得历史”，不写入“零场” |
| 4 | 验证用户主动选择的公开战绩导出或粘贴文本能否解析 | 行内绑定英雄、时长、分差、伤害。无法辨认边界的卡片跳过并说明 |
| 5 | 来源限制、页面改版或字段不足 | 保留离线样本、用户导入、原站链接与上次成功结果，明确标为非实时 |

首版采用免密钥数据来源。查询由用户发起，同一账号同时仅保留一个请求，遇到限流遵循站点的重试提示。

## 代码边界建议

| 计划路径 | 责任 |
| --- | --- |
| `src-tauri/src/domain.rs` | 玩家标识、排位卡、可见性和缺失值 |
| `src-tauri/src/providers/fixture.rs` | 读取 [实测样本](../samples/pc-ranked.json)，逻辑测试无需联网 |
| `src-tauri/src/providers/als.rs` | ALS 档案和卡片解析，独立处理 Squad 汇总 |
| `src-tauri/src/providers/veryapex.rs` | 识别数字 UID 和基础档案，单独记录来源及更新时间 |
| `src-tauri/src/service.rs` | 组合查询结果、计算最近五条统计、保护过期数据 |
| `src-tauri/src/store.rs` | 缓存与最近搜索，支持本地清除 |
| `src-tauri/src/commands.rs` | 暴露 lookup_player、load_recent、clear_history 等命令 |
| `src/` | 搜索、详情、来源状态和分享预览 |

## 领域模型草案

```rust
struct PlayerKey {
    source: String,
    platform: String,
    profile_key: String,
    verified_uid: Option<String>,
}

enum History {
    Recorded(Vec<RankedCard>),
    EmptySplit,
    Unavailable(String),
}

enum Squad {
    Named(Vec<PlayerKey>),
    Hidden,
    Unknown,
}

struct RankedCard {
    source_match_id: Option<String>,
    ended_at_utc: Option<String>,
    legend: String,
    duration_s: Option<u32>,
    rp_delta: i32,
    rp_after: u32,
    damage: Option<u32>,
    kills: Option<u32>,
    teammates: Squad,
}
```

- 样本的 `profile_key` 保留原始字符串。`veryapex_uid_verified` 只表示在 VeryApex 跨站核对成功。账号唯一键由来源、平台、来源档案编号共同组成。
- 保存一次查询的赛季、赛段、获取时间和原始来源链接。缺少唯一比赛编号时，按快照和行号显示，刷新后替换该快照，避免跨快照累计。行号不能当作对局 ID。
- 样本 `teammates: null` 表示没有逐局名单。`squad_status` 是档案级状态。不要将赛段队友列表复制到每张卡片。后续若来源只给昵称，可新增带可选编号的队友类型。
- 建议把档案和历史分别缓存，短期缓存只用来避免重复请求。只在明确返回空赛段时使用 EmptySplit。断网、解析失败和需验证都保留上次成功快照及其时间。

## 里程碑与验收

- [ ] **M0 工具链**　确认 Cargo、Rust、MSVC 构建工具、WebView2 和前端环境。创建独立 Cargo 工程，保持上层 GitTown 的构建配置不变。
- [ ] **M1 离线查询**　加载 9 个档案和 36 行样本。按昵称或站内编号查找，呈现最近五局。样本模式常驻标识，不能误认为在线查询。
- [ ] **M2 联网验证**　按前述步骤记录各来源能返回的字段和失败原因。在至少一个可用来源完成档案查询后再宣称支持在线查询。历史查询单独验收。
- [ ] **M3 桌面体验**　增加本地历史、清除缓存、分享预览和地图入口。离线重启可查看最近一次成功结果。
- [ ] **M4 可选补录**　结算截图本地导入、手动纠错、队友信息脱敏。用户主动保存后才能参与个人复盘。

## 最小测试集

| 场景 | 期望 |
| --- | --- |
| 读取全部样本 | 9 个档案、36 行，14 行 damage 有值，全部逐局名单未知 |
| Rudy Greyrat | 展示 4 条，总伤害 1,185，不能补成 5 条 |
| CS | 最近 5 条总伤害 2,658，武器伤害不计入 |
| bunball | 两条排位，累计 +340 RP，均伤显示未记录 |
| 我想气死你呢 | 有段位，明确显示当前赛段无记录 |
| Drpepper-oishii | 最近 5 条合计 +269 RP、4 击杀，均伤四舍五入为 696 |
| 合成边界值 `[0, null, 300]` | 有效 2 条，均伤 150 |
| 17 位档案号 | 前后端往返和缓存读写后保持原值 |
| 历史加载失败 | 仍可显示已验证的档案，缓存不被空响应覆盖 |
