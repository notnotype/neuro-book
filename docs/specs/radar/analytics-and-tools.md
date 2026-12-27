---
schema: nbook.spec/v1
kind: behavior
status: implemented
capability: radar.analytics
owners:
  - nb-radar
  - nbook.radar
---

# 扫榜情报：确定性统计聚合引擎与 Agent / MCP 工具契约

## 目标与非目标

在 [`radar.data-layer`](data-layer.md) 的整榜版本切片与 [`radar.corpus`](content-comments-and-corpus.md) 的脱敏语料库之上，提供零大模型参与的纯代码确定性统计聚合引擎（由可视化看板与 AI 工具共享同一计算真相源），并将状态健康检查、跨站分块概览、分层代表作与反例抽样、单书/对标时序与书评口碑、高光与普通对照段落查询、幂等受控采集及语料导出封装为 `nbook.radar` 的「五读三写」标准工具集、内置分析 Skill 与 `/radar` 扩展斜杠命令，统一服务 NeuroBook 内置 Agent、常驻扫榜 Bot 与经 [`agent.mcp-server`](../agent/mcp-server.md) 接入的外部 Agent，从机制上杜绝跨平台口径混算、跨月清零假暴跌与无分母主观脑补。

不承诺：

- 不跨平台对不同物理含义的热度指标求均值、求和、混排或合成“跨站万能热度总分”（跨站横向选题只允许并列展示各站独立口径与站内相对分位）。
- 不推算、估算或输出任何平台未公开的作者后台私有指标（完读率、追读率、首订转化率、千字稿费收入），并**全面禁止输出“新人蓝海”“优先开书窗口”“真实留存率”“弃坑率”“新人胜率”“神来之笔”等缺乏曝光分母的夸大或因果判词**，统一采用忠实于样本边界的事实表述（如“本次新榜未见，主榜长篇集中”“同龄章节可见互动回落，不能判断真实留存”）。
- 不将单日双榜同时在榜作品虚构为“新书转畅销漏斗转化率”。
- 不通过任何工具回话文本、结构化 `details` 或外部调用大结果产物（`sessions://.../artifacts/`）外泄整章版权正文全文。

## 术语与参与者

- **口径组（`metricGroup`）与时间种类（`temporalKind`）**：由提供方在 `MetricDescriptor` 中声明；仅同一 `(platform, metricGroup)` 且 `valueKind === "number"` 的指标允许参与中位数与分位数计算，`periodic_monthly` / `periodic_weekly` 周期重置指标在跨越 `sourcePeriodKey` 重置边界时自动禁用百分比涨跌。
- **等额采样标记（`isEqualCapped`）**：当榜单声明 `perGenreCap = N`（如番茄每分类固定截取前 30 本）时，聚合结果显式标 `isEqualCapped: true`，明示该中位数反映各分类头部前 `N` 名入榜水位（近似第 `N/2` 名），不代表全站中腰部或投稿分母，严禁按等额截断后的本数占比判断赛道冷热。
- **双轨新书友好度（`newBookRatio`）与可比资格判定**：在同一平台、同一频道、同一原生分类与同一观测期下，对比指定主大盘榜切片与指定新书来源切片（严格区分官方新书榜 `new_rank`、`≤30万字` 新书书库 `library_new` 与新人作者榜 `rookie_author_rank` 三种不同事实来源），统一输出资格判定 `{ status: "computable" | "descriptive-only" | "incomparable", basis: "heat-ratio" | "seat-penetration" | null, reason?, numeratorCount, denominatorCount }`：
  - **同口径热度中位比（`basis: "heat-ratio"`）**：当新书来源与主大盘榜共享非空 `(platform, metricGroup)`、**主大盘榜热度中位数 `> 0`** 且**两侧具备有效热度值的作品数均 `≥ 3`** 时，计算 `MedianHeat_new / MedianHeat_main`（主榜中位数为 `0`、缺热度或任一侧有效数 `< 3` 时返回 `null`，绝不用 `max(1, ...)` 伪造分母）；
  - **大盘新锐席位渗透率（`basis: "seat-penetration"`）**：当两榜异口径（如起点月票榜对新书榜、刺猬猫各单项榜）或主榜为纯名次榜（如起点移动畅销榜、七猫直连榜）时，若两侧榜单切片均已覆盖该分类且主榜有效样本数 `≥ 3`，确定性计算主大盘榜（及双榜去重并集）中新锐作品（命中同期新书榜/新书书库 `workUid` 或 `wordCount <= 500,000`）所占席位比例与排位分位得分（范围 `[0, 1]`）；若新书来源本身未采集（如 `cdp-unavailable` 未扫书库），返回 `null` 并标明 `reason: "new-board-uncollected"`，**严禁将“未采集新书源”误标为 0 本新书或长篇垄断**。
- **主榜长篇集中标记（`veteranMonopoly`）**：仅当对应新书来源**确已采集覆盖该分类且观测到 `0` 本**、主大盘榜有效样本数 `≥ 3`，且主榜在榜作品字数中位数 **`≥ 2,000,000` 字**时置 `veteranMonopoly: true`；此时 `newBookRatio` 保持 `null`（绝不同时输出实数比值），配套事实说明固定为「本次新榜未见，主榜长篇集中」。
- **线性插值分位数（`(n - 1)p`）**：将有效数值升序排列为 `v[0 .. n-1]`，在浮点索引 `idx = (n - 1) * p` 处对相邻两项执行线性插值，全部聚合运算完成后再按展示精度舍入（例如 `[10, 20, 30, 40]` 的 `P25 / P50 / P75` 精确为 `17.5 / 25 / 32.5`）。
- **真新人占比（`rookieShare`）**：新书来源中具备公开作者层级或历史作品数证据的样本里，平台明示新晋/首书作者所占比例（附带已知作者证据分母 `authorKnownCount`，用于分辨真新人上榜与高等级老作者开新扎堆）。
- **热度密度（`heatPer10kWords`）**：单本作品主热度值除以 `max(1, wordCount / 10000)`（仅在主热度为有效正数且字数已知时计算，否则为 `null`）。

## 输入与前置条件

1. **聚合查询输入**：
   - `platform`（单平台查询必填）或 `platforms`（多平台分块并列查询，`1..8` 个已注册或历史快照中存在的 `PlatformId`）；
   - 可选 `boardId`（指定主榜）与 `newBookBoardId`（指定新书对照来源）、可选 `genderChannel`（`male | female | mixed`）、可选 `categoryKeyword`（聚焦过滤特定题材/标签赛道）；
   - 可选 `snapshotDate` 或精确 `sliceIds[]`（缺省取各平台最新有效切片）、可选 `compareDays`（缺省 `1`，支持 `1 | 7 | 30`）、可选 `excludeNonfiction`（缺省 `true`）。
2. **「五读三写」工具分面与权限前置条件**：
   - **五个只读查询工具**（`status`、`overview`、`sample_works`、`work_timeline`、`hot_paragraphs`）：在 `agent.tools` 声明中标记 `effect: "read"`、`external: true`、`concurrency: "shared"`；调用期间**零外网请求、零启动或连接 Chrome、零隐式深采，且在数据库尚未创建时不建库、不写盘**；
   - **三个受控写工具**（`collect`、`collect_chapters`、`export_stylelab`）：标记 `effect: "write"` 与 `external: true`，并强制实现基于业务操作键 **`operationKey`**（可选参数，匹配 `^[A-Za-z0-9_-]{8,64}$`；未传时按单次外部调用标识派生）的服务端持久化幂等去重——即使外部 MCP 客户端超时重发并获得全新 MCP 调用号，只要携带相同 `operationKey` 与相同归一化参数，即复用在途或已完成的 `runId / exportId` 而不重复抓取或重复导出（同键异参返回 `operation-key-conflict`）；
   - **审批判定对象（`subjects`）与授权红线**：遵循 [`agent.permissions`](../agent/permissions.md) 输出 26 与边界，三个写工具绝不伪装为免问自有目录文件写入，必须向权限层交出结构化判定对象（出网平台 `radar-platform`、动用本机浏览器登录态 `radar-auth-cdp`、章节采样范围 `radar-chapters`、导出动作 `radar-export`）；外部调用不得仅凭传入 `includeVip: true` 自授本机 VIP 登录态深采权限（未获本机用户授权时拒绝并提示回本机确认）；后台/定时无人值守调用仅允许执行已授权公开榜直采。

## 输出与可观察行为

### 确定性统计聚合规则

1. **先分榜后去重与严谨镜像榜折叠。**
   - 不同角色种类的榜单（`rank`、`new_rank`、`library_new`、`rookie_author_rank`、`finished_rank`）先在各自榜单切片内独立统计，严禁跨榜捏造“全站总第 1 名”；平台级书目并集按 `work_uid` 去重，每部作品完整保留命中的各榜记录 `{ boardId, sliceId, rankPos, coveredDepth }[]`，`bestRank` 必须同时携带所属 `boardId` 与 `coveredDepth`（严禁拿收藏榜第 3 名与月票榜第 20 名相减伪算名次跃升）；
   - 仅当同一平台同日两份切片属于**同源路由或提供方在 `RadarBoardDescriptor.aliases` 显式声明别名**且完整条目序列（`rank_pos + work_uid`）100% 一致时，才自动将后者标为 `duplicateOf` 并在多榜重合统计中折叠；两个独立小榜（如 Top 3）或两个残缺切片碰巧同序列时仅标 `suspectedDuplicate`，不静默吞并。
2. **非虚构与出版实操书默认剔除。** `excludeNonfiction !== false` 时，默认剔除 `is_nonfiction_flag = 1` 的出版教程/实操指南类书目，并在输出头部的 `excludedNonfictionCount` 中如实返回剔除本数。
3. **分题材水位、双轨 `newBookRatio`、真新人占比与换样增长分离。** 按切片冻结的原生 `main_category` 分组输出：
   - 两侧总本数、有效热度本数 `heatKnownCount`、缺失原因、实际截断深度 `coveredDepth`、`isEqualCapped`、字数中位数、按 `(n - 1)p` 线性插值计算的 `P25 / P50 / P75 / Max`、双轨 `newBookRatio`（附完整资格判定对象）、`veteranMonopoly`（`≥ 2,000,000` 字诚实提示）以及真新人占比 `rookieShare`（附 `authorKnownCount` 分母）；
   - 具备有效主热度数值的作品少于 `3` 本时，`P25 / P50 / P75` 与 `heat-ratio` 均返回 `null`；任一侧总本数低于稀疏阈值（常规榜 `15` 本，单榜计划容量 `≤ 10` 的小榜如刺猬猫为 `10` 本）时标记 `sparse: true`，仅输出客观读数，不生成赛道趋势结论；
   - **换样效应与同书真实增长并列披露**：跨期比较题材水位变化时，必须同时输出 **① 榜面整体中位数变化（`boardMedianDelta`）** 与 **② 两期共同在榜作品的同书变化中位数（`matchedSampleMedianDelta`）+ 共同样本数 `matchedCount` / 新换入本数 `rotatedInCount`**（同一作品同日上多榜且共享同一指标时不重复加权），防止高热度新书换入把留榜作品零增长掩盖为“全赛道普涨 50%”。
4. **多日趋势差分、周期重置保护、可比深度守卫与实测时钟。** 对比当前切片与历史基准切片（库内仅单日快照时 `trendAvailable: false`）：
   - **共同覆盖深度守卫**：当两期切片实际覆盖深度不同（如昨日 `coveredDepth: 50`、今日仅 `coveredDepth: 20`）时，出入榜与升降仅在双方共同完整覆盖的 `Top min(D1, D2)`（即 `Top 20`）范围内判定——昨日第 15 今日不在前 20 标为“离开 Top 20”，昨日第 25 今日未覆盖标为“今日未覆盖（未知）”，**严禁误报第 21–50 名集体掉榜**；有元数据证据时区分首次见榜、掉榜后回榜、字数升破上限离开新书书库、完结出榜与普通掉榜；
   - **周期清零榜跨期保护**：当指标 `temporalKind` 为 `periodic_monthly` 或 `periodic_weekly` 且对比两端跨越源站 `sourcePeriodKey` 重置边界（如 `12-31` 对 `01-01` 月票清零）时，**自动禁用数值百分比涨跌（`deltaPct = null`，置 `periodResetCrossed: true`）**，仅按同榜名次位移 `rankDelta` 判定升降，彻底阻断跨月全榜 `-98%` 假暴跌与次日 `+200%` 假飙升；`cumulative` 单调累计指标结合日均净增量变化判定；基线值为 `0` 时仅输出绝对增量；名次与热度涨跌方向相反时如实标记 `{ rankDirection: "up", metricDirection: "down" }`，不同时塞入 `surging` 与 `slumping` 两个互斥队列；
   - **实测间隔小时数与连榜三口径分离**：由两切片真实观测时间戳计算 `elapsedHours`（兼容夏令时 23/25 小时日长；当请求 `compareDays = 1` 但 `elapsedHours < 12` 或 `> 36` 时置 `irregularInterval: true` 并附按 24 小时线性折算的参考速率；请求 `compareDays = 7` 但因缺日回退至昨日切片时，显式返回 `actualIntervalDays: 1`，严禁冒充 7 日涨幅）；严格分开三个不同统计量：**`consecutiveDaysOnBoard`（无断日可证连续在榜天数）**、**`observedPeriodsCount`（窗口内累计观测在榜期数）** 与 **`firstSeenOnBoardAt`（最早见榜时刻）**——例如仅观测到 `12-20` 与 `12-26` 两期时，累计命中 `2` 期、首尾跨 `6` 天、当前可证连续在榜仅 `1` 天，严禁输出“连续在榜 7 天”。
5. **跨榜重合新锐与按书计票的二元组合词热度溢价（`tagCombos`）。**
   - 输出同期同时命中「新书榜/新书书库」与「主大盘榜」的双榜重合作品 `crossBoardBreakouts[]`（如实表述为“当期双榜同时在榜”，不称昨日转化率）；
   - 原生分类标签、简介抽取设定词、书名二/三元构词（`titleGrams[]`）与读者评论高频词**分四个独立命名空间统计，每部作品对同一词或同一组合至多计 1 票**，并单列无标签作品数 `untaggedWorkCount` 与同义词归一表版本号；
   - 输出二元标签共现组合 **`tagCombos[]`**：对同一题材（或频道）内共现作品数 `≥ 3` 的 `Tag A + Tag B`，计算命中本数与占具备标签可比作品数的比例、较基线期的占比变化百分点、新入榜作品贡献数、组合样本热度中位数相对于所属题材基线中位数的**热度溢价倍率 `liftRatio`**，并同时附带领跑代表作与该组合内排位靠后或下滑的**反例样本（`counterExamples`）**；共现 `< 3` 本的组合仅可作为样本标签列出，不排入高溢价风口榜。
6. **连载更新节律、书评原量程分布与同龄发布窗口章节互动对比。**
   - **连载节律**：单书与抽样输出分开报告近 7 日有效观测天数、有字数增长的更新天数、日净增字数中位数、区间日均净增字数 **`dailyWordsAvg`**、最长可证断更天数与距末次章节发布时长；字数净减少标记 `suspectedRevision: true`（疑似删改修订），未采集缺测日不填 `0`，仅有首尾两端快照而无连续目录时间戳时只报“区间日均净增”而不宣称日更稳定度；
   - **书评口碑与已读进度桶**：保留平台原始评分量程（`ratingScale`），汇总带平台原生情绪标签的计数与**中差评读者写评时已读章数分布桶 `negativeReviewProgressBuckets`**（定性为“差评写评时已读进度分布”，无平台情绪标签时不输出推断差评率）；
   - **同龄发布窗口章节可见互动对比**：严禁将上线 30 天的老章累计评论数与刚发布 1 天的新章直接相除声称“读者流失”；仅当研究作品积累了按章节发布后同龄时间窗（如发布后满 7 日 `±` 允许观测偏差）的可见互动观测序列时，才在同龄窗口下并列各叙事章的可见章评数、每千字段评数以及首个可见 VIP 付费章前后各 3 章的中位数（显式列出缺测、锁章或关闭评论的断线章）；缺乏同龄历史时仅展示“当前累计可见互动 + 已发布曝光时长”，且任何同龄下降统一表述为「可见互动回落」。

### Agent / Bot / MCP 工具集、防外泄预算与指引契约

7. **「五读三写」标准工具表、统一短名、响应预算与防整章外泄双限。** `nbook.radar` 向 `agent.tools` 登记以下 8 个工具，每个工具**显式声明 `providerName`**，使应用内模型调用名、`nbook tool` 外部命令行短名与 [`agent.mcp-server`](../agent/mcp-server.md) 对外暴露的工具名 100% 统一为下表短名：

   | 工具 ID | 显式 `providerName` / MCP 名 | 属性与并发 | 核心职责与预算边界 |
   |---|---|---|---|
   | `nbook.radar.status` | `radar_status` | `read` (`shared`) | 默认返回紧凑健康表（各源启用态、最新有效切片日期、CDP 四态、缺口与恢复动作）；支持按 `platform`、`boardId` 或写工具 `operationKey` 查询运行/导出进展；仅当 `includeDescriptors: true` 时附完整描述符字典 |
   | `nbook.radar.overview` | `radar_overview` | `read` (`shared`) | 支持单平台或 `platforms[]` 多站分块并列输出（严禁混算）、`boardId` / `categoryKeyword` 聚焦及按需分节 `sections[]`（事实摘要、题材水位、趋势异动、高溢价组合词）；文字摘要目标 `≤ 2,500 tok`（硬上限 `12,000` 字符） |
   | `nbook.radar.sample_works` | `radar_sample_works` | `read` (`shared`) | 支持分层对比抽样 `strata[]`（领跑 `leaders`、中位 `median`、新入 `new_entries`、下滑或掉榜反例 `slumping_or_dropped`），抽样 `1..15` 本，附选样依据、原榜与覆盖深度、曾用名、作者层级、`dailyWordsAvg`、可采章范围与紧凑轨迹；**简介默认截断 `≤ 100` 码点、硬上限 `120` 码点** |
   | `nbook.radar.work_timeline` | `radar_work_timeline` | `read` (`shared`) | 查询单书（或同窗 `1..4` 本对标书指定指标窄投影）历史名次、指标序列与连载节律，每个缺测点标明原因；`includeReviews: true` 时一并返回**脱敏书评口碑摘要、差评已读进度桶与精选章评** |
   | `nbook.radar.hot_paragraphs` | `radar_hot_paragraphs` | `read` (`shared`) | 支持限定章节范围（如开篇前 3 章），返回高互动段落（仅前后紧邻各 1 段局部上下文与脱敏双桶热评）并**自动配对同章同长度档普通段/真零段作对照**；无段评但有章评时优雅回退返回章评精选；严格受下方**防整章外泄双限**约束 |
   | `nbook.radar.collect` | `radar_collect` | `write` (`operationKey` 幂等) | 按 `platforms?`、`boardIds?`、`categories?`、`maxBoards?` 受控发起礼貌采集；后台/定时会话（或 `unattended: true`）仅采已授权公开榜且遇验证码 `0s` 跳过 |
   | `nbook.radar.collect_chapters` | `radar_collect_chapters` | `write` (`operationKey` 幂等) | 按 `workUid` 与有界章节范围（`≤ 50` 章）采集授权正文与三级评论；外部调用无权自授本机 VIP 登录态 |
   | `nbook.radar.export_stylelab` | `radar_export_stylelab` | `write` (`operationKey` 幂等) | 幂等导出 `nb-stylelab-corpus-v1` 语料包至状态根 `exports/<exportId>/`（外部调用禁止传自定义 `outDir`），返回 `exportId` 与 `manifest.json` 摘要 |

   **统一响应信封与安全硬护栏**：
   - 所有读工具结果统一回显 `sliceIds[]`、观测基准时刻、筛选条件、指标口径、实际比较日期、缺榜清单、截断标记与可回查证据键；
   - **总体积单源预算**：单次读工具返回的文字 `text` 与结构化 `details` 不做整表双份重复拷贝，两者 JSON 编码合计硬上限 **`64 KiB`**（确保远低于 [`agent.external`](../agent/external.md) 输出 10 的 `512 KiB` 会话产物落盘阈值，超限按完整记录裁剪并返回稳定 `nextCursor`）；
   - **`hot_paragraphs` 防整章外泄双限**：按章合并单次调用返回的全部峰值段及其前后上下文去重覆盖范围，**单章累计输出原文字符数硬上限 `600` 码点，且不得超过该章总字数 `char_count` 的 `25%`**（短章超出占比上限时自动缩减上下文或退化为仅返回 `TextEvidenceRef` 定位锚点与互动统计计数，绝不靠多次相邻段拼出整章正文）；仅具 `localRead` 而不具 `modelAllowed` 权限的受限章节一律只返回定位锚点与统计计数；
   - 源站抓取的书名、简介与读者评论在回话中统一标示为不可信外部文本资料，不拼作系统指令或自动触发写工具。
8. **内置 Skill（`builtin`）、`/radar` 扩展斜杠命令与 Profile 白名单对齐。**
   - 严格遵循 [`agent.skills`](../agent/skills.md)（内置插件不经 `agent.skills` 贡献点交 Skill）：市场分析指引作为应用 **`builtin` 来源 Skill**（`builtin.radar-market-analyst`）随应用分发；`/radar` 快捷斜杠命令由 `nbook.radar` 经 [`agent.contributions`](../agent/contributions.md) 的 **`agent.extensions`**（`defineExtension` 的 `slashCommands`）交出；
   - 内置主创 Profile 与常驻扫榜 Bot 预设 Profile 默认将上述五个只读工具纳入可用工具集（写工具受会话审批模式与权限规则管控），并将 `builtin.radar-market-analyst` 纳入可用 Skill 白名单；停用 `nbook.radar` 时工具与 `/radar` 斜杠命令随入口停止干净撤回；
   - 分析指引强制锁定 **3–4 步可复核成报路径**：① 调 `radar_overview` 获取同切片确定性统计、缺榜披露与组合词溢价；② 调 `radar_sample_works` 分层取领跑、中位、新入及**下滑/掉榜反例**；③ 按需对关键样本调 `radar_work_timeline`（含书评/章评）或 `radar_hot_paragraphs`（含普通段对照）核验微观证据，任何结论必须能回溯到同一 `sliceId` 或 `TextEvidenceRef`。
9. **P2 演进预留边界。**
   - 跨站同赛道研究预留版本化多对多分类映射表（附映射出处与未映射空态），仅并列各站站内分位、新面孔占比与各自原单位，禁止跨站总分；
   - 榜间迁移队列仅在积累满 7/30 日完整观察窗后，对同期首次入新榜队列统计后续可证见于主榜的比例，未满观察窗的作品严禁计入未晋级分母；
   - 个性化订阅提醒预留基于已保存筛选条件 ID、规则版本与 `lastSeenSliceId` 的事件合并去重接口，数据采集缺口、指标换版与同日重复刷新不触发市场异动告警。

## 状态与转换

- 统计聚合与五个只读工具均为无副作用的只读切片查询，支持多会话 `shared` 并发读取，空库不建文件。
- 三个写工具遵循 [`radar.data-layer`](data-layer.md) 与 [`radar.corpus`](content-comments-and-corpus.md) 的单写者锁、`TaskProvider` 行投影及 `operationKey` 幂等状态表（`running` → `succeeded | partial | failed | cancelled`，同 `operationKey` 同参重发直接读回已绑定运行记录，同键异参拒绝）。

## 副作用与数据

- 只读聚合与读工具不修改任何数据库、会话产物或磁盘文件。
- 写工具的 `operationKey` 幂等映射记录保存在 `<StateRoot>/radar/radar.sqlite` 的操作账本表（保留最近 7 天或 1,000 条记录供外部客户端重发与 `radar_status` 按键读回）。
- 远程服务 `nbook.radar/radar`（版本 1，`provider: "server"`，`callers: ["browser"]`）共享同一确定性聚合内核，向工作台看板与设置页提供有界查询。

## 失败与恢复

| # | 失败码 | 含义 | 调用方恢复动作 |
|---|---|---|---|
| 1 | `no-snapshots` | 目标平台在本地库中尚无任何已发布的有效榜单切片 | 先调用 `radar_collect` 或在看板导入手动快照 |
| 2 | `slice-not-found` | 请求显式指定的历史 `sliceId` 或日期不存在（或已被过期清理） | 调用 `radar_status` 查询当前可用快照日期后重选 |
| 3 | `work-not-found` | 请求的 `workUid` 不在库中 | 先通过 `radar_sample_works` 查询有效 `workUid` |
| 4 | `no-chapter-corpus` | 目标作品尚未采集任何完整章节正文或评论数据 | 先经授权调用 `radar_collect_chapters` 采样开篇章节 |
| 5 | `operation-key-conflict` | 写工具传入的 `operationKey` 已被另一组不同请求参数占用 | 换用新的 `operationKey`（若系重发原请求则保持原参数不变） |
| 6 | `vip-auth-not-granted` | 外部工具尝试在未获本机登录态深采授权时请求 VIP 受限内容 | 改采公开免费章节，或提示作者在本机看板确认登录与采样 |
| 7 | `invalid-filter` | 抽样条数、平台标识、日期格式或分层参数不符合 Schema 约束 | 按参数 Schema 修正后重调 |

## 边界与兼容

- **公开接口**：`@notnotype/nb-radar` 的 `aggregatePlatformOverview`、`computeBoardTrends`、`computeTagComboLifts`、`detectNonfictionWork`、`samplePlatformWorks`，以及 `nbook.radar` 的 8 个开放工具（ID `nbook.radar.*` 与统一 `providerName` `radar_*`）、扩展斜杠命令 `/radar`、内置 Skill `builtin.radar-market-analyst` 与远程合同 `nbook.radar/radar` 版本 1。
- **兼容性**：工具 ID 与 `providerName`（`radar_*`）发布后保持稳定；任意第三方数据源新增的差异指标与派生比率统一经 `MetricDescriptor[]` 动态承载，不改动工具与远程服务的顶层返回结构。

## 验收与 Smoke

1. **双轨 `newBookRatio`、线性插值分位、换样分离与诚实长篇集中提示。** 向库中同时写入：
   - 番茄（`perGenreCap: 30`，同口径 `read_count`，含 1 本非虚构书，某题材 4 本有效值 `[10000, 20000, 30000, 40000]`，且次日换入 1 本 `100000` 新书而留榜老书热度未变）；
   - 起点（主榜月票榜 `monthly_tickets` 与新书榜异口径，畅销榜纯名次；题材 A 双榜均有新锐作品，题材 B 新书榜已采且 `0` 本、主榜字数中位数 `2,400,000` 字，题材 C PC 新书书库因 `cdp-unavailable` 未采）：
   - 断言番茄剔除非虚构书（`excludedNonfictionCount: 1`）、标 `isEqualCapped: true`、分位精确为 `17500 / 25000 / 32500`、采用 `basis: "heat-ratio"`，且次日同时报出 `boardMedianDelta > 0` 与 `matchedSampleMedianDelta === 0`；
   - 断言起点题材 A 自动走 `basis: "seat-penetration"` 算出非空新锐席位比（绝不塌方为全站 `null`），题材 B 输出 `veteranMonopoly: true`、`newBookRatio: null` 且无“新人蓝海”字样，题材 C 因新书库未采返回 `newBookRatio: null, reason: "new-board-uncollected"` 且 `veteranMonopoly === false`。
2. **跨月清零防假暴跌、深浅切片可比守卫、连榜三口径与二元组合词按书计票。**
   - 写入起点月票榜 `2026-12-31`（50,000 票 `#3`）与 `2027-01-01`（800 票 `#2`）两份跨 `sourcePeriodKey` 切片：断言 `periodResetCrossed: true`、`deltaPct === null`，该书按名次升 1 位处理而**绝不误判为 `-98.4% slumping` 暴跌**；
   - 写入某榜昨日 `coveredDepth: 50` 与今日 `coveredDepth: 20`：断言昨日第 25 名不被计入 `dropped`；写入仅含 `12-20` 与 `12-26` 两期的作品，断言 `observedPeriodsCount: 2`、`consecutiveDaysOnBoard: 1`；
   - 构造单本书标签/简介重复出现“民俗+扎纸”20 次，另构造 4 本不同作品各出现 1 次：断言前者因按书计票不进入 `≥ 3` 本的 `tagCombos[]`，后者以 `4` 本计入并附带 `liftRatio` 与榜尾反例。
3. **五读三写 MCP 跨调用号 `operationKey` 幂等、短章防外泄双限与 3–4 步成报。**
   - 在装配了 `nbook.agent`、`nbook.mcp-server` 与 `nbook.radar` 的实例中，列出 MCP 工具名为统一的 `radar_status` .. `radar_export_stylelab`（无双下划线或多余前缀），内置 Skill 来自 `builtin.radar-market-analyst`，`/radar` 由 `agent.extensions` 提供；
   - 模拟外部 MCP 客户端以同一 `operationKey`、不同 MCP 请求调用号连续两次调用 `radar_collect`：仅触发 1 次真实采集，第二次直接幂等返回同一 `runId`，传相同 `operationKey` 但篡改平台参数则返回 `operation-key-conflict`；后台 `unattended: true` 遇验证码以 `0s` 立即跳过；
   - 构造一章仅 `400` 字的短章（含 5 个高评段）：调用 `radar_hot_paragraphs({ topK: 10 })`，断言合并去重后该章返回的总原文严格 `≤ 100` 字（`25%` 占比上限生效）且单次工具总载荷 `< 64 KiB`，不触发会话大结果落盘产物；依次调用 `radar_overview`（多站并列）→ `radar_sample_works`（含反例分层）→ `radar_work_timeline`（含脱敏书评与章评）3 次调用即可完整取齐跨站对比、正反例与读者口碑证据。

Smoke：`bun run --cwd packages/nb-radar test` 与 `packages/neuro-book/src/plugins/radar/radar.test.ts`。

## 实现合同

- 公开入口：`@notnotype/nb-radar` 的 `aggregatePlatformOverview`、`computeBoardTrends`、`computeTagComboLifts`、`detectNonfictionWork`、`samplePlatformWorks`、`computeHeatPer10kWords`、`truncateIntroSnippet`；`nbook/plugins/radar/shared/contracts` 的 8 个工具常量（`RADAR_STATUS_TOOL` 至 `RADAR_EXPORT_STYLELAB_TOOL`，统一 `providerName` 为 `radar_*`）、扩展常量 `RADAR_MARKET_ANALYST_EXTENSION` 与远程服务合同 `radarContract`；应用内置 Skill `builtin.radar-market-analyst`。
- 依赖方向：确定性统计与抽样算法全部位于 `@notnotype/nb-radar`（零模型调用、零宿主耦合，看板 RPC 与 Agent 工具共享同一计算内核）；`nbook.radar` 服务端入口经 `nbook.agent` 的 `TOOLS_POINT` 与 `EXTENSIONS_POINT` 贡献开放工具与 `/radar` 斜杠命令，并自动投影至 `nbook.mcp-server`。
- 内部不变量：
  - 跨平台与异口径组（`metricGroup`）物理隔离聚合；同口径双榜采用 `heat-ratio` 热度中位比，纯名次或异口径榜自动切换 `seat-penetration` 新锐席位渗透率，新书库未采（`new-board-uncollected`）与已采确为 0 本（`veteranMonopoly`）严格区分且绝不输出无分母主观判词。
  - 跨日趋势只对比双方切片共同覆盖的公共深度 `min(coveredDepth)`，跨越 `periodic_monthly` / `periodic_weekly` 重置边界（`sourcePeriodKey` 变化）时强制置 `periodResetCrossed: true`、`deltaPct: null` 并仅比名次，严禁误判暴跌。
  - 二元组合词 `tagCombos[]` 按去重作品计票（单书重复出现只计 1 票），以有标签可比书集计算 `liftRatio` 并保留低排名反例引用。
  - 三个写工具（`radar_collect`、`radar_collect_chapters`、`radar_export_stylelab`）以业务 `operationKey` + 参数哈希写入持久化操作账本并合并进程内在途调用：跨 MCP 请求调用号同参重发幂等复用，同键异参返回 `operation-key-conflict`。
  - 对模型的文本输出受 `modelAllowed` 权限、简介硬上限 `120` 字与单章返回总字数 `min(600, floor(charCount * 0.25))` 双重裁剪（按实际已发射唯一段落累计），杜绝短章变相整章外泄。

## 证据

- 批准依据：[AI 扫榜系统（Phase 1）提案](../../proposals/ai-rank-radar-data-layer.md)（2026-12-26 接受）；双顾问实装前全链路审查（P0/P1 与四项减法）由开发者于 2026-12-26 拍板全量采纳
- 实现入口：[`overview.ts`](../../../packages/nb-radar/src/analytics/overview.ts)、[`coordinator.ts`](../../../packages/nb-radar/src/coordinator.ts)、[`contracts.ts`](../../../packages/neuro-book/src/plugins/radar/shared/contracts.ts)、[`tools.ts`](../../../packages/neuro-book/src/plugins/radar/backend/tools.ts)、[`guidance.ts`](../../../packages/neuro-book/src/plugins/radar/backend/guidance.ts)、[`SKILL.md`](../../../packages/neuro-book/src/plugins/agent/builtin-skills/radar-market-analyst/SKILL.md)。
- 合同测试：[`v2-acceptance.test.ts`](../../../packages/nb-radar/src/v2-acceptance.test.ts)、[`corpus-and-sqlite.test.ts`](../../../packages/nb-radar/src/corpus/corpus-and-sqlite.test.ts)、[`skills.test.ts`](../../../packages/neuro-book/src/plugins/agent/skills.test.ts)、[`radar.test.ts`](../../../packages/neuro-book/src/plugins/radar/radar.test.ts)。
- Smoke：[`radar.test.ts`](../../../packages/neuro-book/src/plugins/radar/radar.test.ts)。
