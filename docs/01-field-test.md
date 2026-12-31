# PC 普通排位实测

北京时间 2026 年 12 月 31 日，S31 第二赛段。未登录，未安装游戏或战绩插件，未使用 API Key。通过公开网页查看，不含赛事。选样来自 [ALS 玩家搜索页](https://apexlegendsstatus.com/stats/) 的近期搜索和推荐栏，按加载完成后的 PC 档案 BR 段位分组，未验证玩家现实身份。筛选时有两个候选档案刷新后变成未定级，已排除。

## 结论

- 三个段位各 3 人。8 人有带排位分差的记录，1 人当前赛段无记录。每人从新到旧取最多 5 条，合计 36 条，14 条显示独立的 Damage 字段，来自 3 人。
- 共检查 325 张可见卡片，其中 249 张包含 BR 分差，95 张包含独立 Damage 字段，含 5 张显示 0。249 张均未发现队友名字、UID 或可点击的玩家链接。8 个有记录的账号都在 Squad 页提示名单隐藏。
- 这些数字描述本次样本的页面覆盖。历史卡片可能跨越不同段位，同一个账号有多条记录，不能据此估算全服覆盖率。无记录不等于没玩过，未识别到队友也无法证明单排。

## 逐人结果

点击昵称进入历史页，点击最后一列进入小队页。若链接打开后停在 Stats，手动点 Match history 或 Squad。网页会持续变化，固定样本见 [JSON](../samples/pc-ranked.json)。

| 账号 | 查询时段位 | 当前 RP | 有伤害的排位卡 / 全部排位卡 | 最近最多五条总伤害，从新到旧 | 名单 |
| --- | --- | ---: | ---: | --- | --- |
| [Rudy Greyrat](https://apexlegendsstatus.com/profile/uid/PC/1008953376108#S-match-history) | 黄金 IV | 5,649 | 4/4 | 193、649、115、228 | [隐藏](https://apexlegendsstatus.com/profile/uid/PC/1008953376108#S-squad) |
| [我想气死你呢](https://apexlegendsstatus.com/profile/uid/PC/1007950211899#S-match-history) | 黄金 IV | 5,750 | 0/0 | 无记录 | [无记录](https://apexlegendsstatus.com/profile/uid/PC/1007950211899#S-squad) |
| [miu_xvx](https://apexlegendsstatus.com/profile/uid/PC/1025046095274#S-match-history) | 黄金 III | 6,655 | 0/6 | —、—、—、—、— | [隐藏](https://apexlegendsstatus.com/profile/uid/PC/1025046095274#S-squad) |
| [CS](https://apexlegendsstatus.com/profile/uid/PC/1004612662532#S-match-history) | 白金 IV | 8,627 | 15/21 | 126、792、657、780、303 | [隐藏](https://apexlegendsstatus.com/profile/uid/PC/1004612662532#S-squad) |
| [bunball](https://apexlegendsstatus.com/profile/uid/PC/1009365325056#S-match-history) | 白金 II | 10,150 | 0/2 | —、— | [隐藏](https://apexlegendsstatus.com/profile/uid/PC/1009365325056#S-squad) |
| [KZ39](https://apexlegendsstatus.com/profile/uid/PC/1010025796118#S-match-history) | 白金 II | 10,436 | 0/27 | —、—、—、—、— | [隐藏](https://apexlegendsstatus.com/profile/uid/PC/1010025796118#S-squad) |
| [ButtSniffer](https://apexlegendsstatus.com/profile/uid/PC/76561199235517291#S-match-history) | 钻石 IV | 12,226 | 0/11 | —、—、—、—、— | [隐藏](https://apexlegendsstatus.com/profile/uid/PC/76561199235517291#S-squad) |
| [Sweat RES](https://apexlegendsstatus.com/profile/uid/PC/2802286591#S-match-history) | 钻石 III | 13,272 | 3/105 | —、—、—、—、— | [隐藏](https://apexlegendsstatus.com/profile/uid/PC/2802286591#S-squad) |
| [Drpepper-oishii](https://apexlegendsstatus.com/profile/uid/PC/1007501678102#S-match-history) | 钻石 IV | 12,264 | 73/73 | 1481、307、1405、211、75 | [隐藏](https://apexlegendsstatus.com/profile/uid/PC/1007501678102#S-squad) |

“—”表示卡片缺少单独的 Damage 字段。0/0 表示无排位卡片，不计算百分比。按人数分组看，黄金最近 9 条中有 4 条伤害，白金 12 条中有 5 条，钻石 15 条中有 5 条。

## 怎样复测

1. 从 [搜索页](https://apexlegendsstatus.com/stats/) 选择 PC，输入 EA ID。实测 [bunball 昵称入口](https://apexlegendsstatus.com/profile/PC/bunball) 与 [数字档案入口](https://apexlegendsstatus.com/profile/uid/PC/1009365325056) 指向同名、同段位、同分账号，两条排位依次为 +347 和 −7。其余账号主要沿站点公开的数字档案链接查询。
2. 等待主页数据更新，读取 BR Rank 图标和分数。进入 Match history，确认当前赛段。只统计单张卡片上含 `BR▲` 或 `BR▼` 和赛后 RP 的条目。未知模式和只有 Battle Royale 字样的卡片不计入。此规则可能漏掉零分局及缺失分差的排位。
3. 查看每张卡片的独立 Damage 和 Kills 字段。排除 Career Kills、Volt SMG Damage、R-301 Carbine Damage 和累计 BR Damage。bunball 有一条显示伤害 116 的普通 BR 卡，未拿来填充排位伤害。
4. 检查卡片本身的文字和玩家链接，再切换 Squad。KZ39 的小队页列出 Sparrow 与 Bangalore 搭配过 5 场排位，名单仍隐藏，无法给其中任何一局补写玩家名。CS 有 21 张符合条件的卡，小队页只关联 15 场排位，两个口径应分开存储。
5. 用 [Rudy Greyrat](https://www.veryapex.com/player/PC/1008953376108)、[CS](https://www.veryapex.com/player/PC/1004612662532)、[Drpepper-oishii](https://www.veryapex.com/player/PC/1007501678102) 的数字编号查询 VeryApex。三次均返回相同名字、分数和大段位，只见 RP 首次记录，未见对应的单局伤害和队友。仅这三个编号做了跨站 UID 核对。

## 对开发最重要的限制

- ALS 提示只抓取当前选择的英雄及游戏内装备的追踪器，并提示保持页面打开可记录游戏。查询者无需插件，站点仍需要此前已经采集到数据。记录可能滞后，例如 miu_xvx 主页 6,655 RP，最新可见排位卡为 6,673 RP。
- 站内路径的数字先作为字符串保存。特别是 17 位档案号，未经核实不要当作 EA UID，也不能在 JavaScript 中转换成 Number。
- 本次验证的是浏览器渲染后的内容，未验证固定 HTTP 接口。网页有对应字段也无法保证第三方记录与游戏结算一致。样本保存最近 36 条的明细和全部计数，未保存完整 249 条原文。
