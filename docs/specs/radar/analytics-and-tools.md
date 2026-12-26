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

在 `radar.sqlite` 本地时序快照与语料库之上，提供零大模型参与的纯代码确定性统计聚合引擎，并将聚合概览、按需代表作抽样、单书时序轨迹、高光爆点段落查询、定向采集与语料导出封装为 `nbook.radar` 的标准工具集与市场分析指引，统一暴露给 NeuroBook 内置 Agent、常驻扫榜 Bot（配合 `nbook.schedule` 周期任务）以及经 `nbook.mcp-server` 连接的外部 Agent（Claude Code、Codex），从机制上杜绝跨平台热度口径混淆与未公开后台指标脑补。

不承诺：

- 不跨平台对不同物理含义的热度指标求均值、求和或混合排序（例如绝不把番茄在读人数与起点月票数或晋江收藏数放在同一数值轴混排）。
- 不推算、估算或输出平台未公开的作者后台私有指标（完读率、追读率、首订转化率、实际稿费收入）。
- 不通过外部 MCP 工具响应批量吐出整章版权正文全文；外部工具只获取统计聚合、截断简介（`≤ 120` 字）及高光段落局部举证片段。
- 工作台可视化扫榜看板视图属于 Phase 2 能力，不在本 Spec 规定界面像素布局；但本 Spec 的聚合输出直接携带平台自描述的 `MetricDescriptor[]`，保证看板可纯数据驱动渲染。

## 术语与参与者

- **口径组（`metricGroup`）**：由数据源提供方在 `MetricDescriptor` 中声明的同平台可比指标分组键；仅同一 `(platform, metricGroup)` 内的数值允许参与中位数、分位数与涨跌百分比聚合。
- **等额采样标记（`isEqualCapped`）**：当某榜单按每个分类固定截取前 `N` 本（`perGenreCap = N`，如番茄分类榜每类取前 30 本）时，各分类上榜本数受采样上限截断，聚合结果显式标 `isEqualCapped: true`，提示消费方以热度中位数与 `P75` 高位线判断赛道冷热而非按本数占比判断。
- **新书友好度（`newBookRatio`）**：同一平台、同一口径组下，某题材在新书榜（或 30 万字新书书库）的热度中位数除以同题材在主大盘榜（阅读榜/畅销榜/月票榜）的热度中位数；大盘有值但新书榜 0 本且在榜作品字数中位数 `≥ 200 万字` 时标记 `veteranMonopoly: true`（老书垄断预警）。
- **热度密度（`heatPer10kWords`）**：单本作品主热度值除以 `max(1, wordCount / 10000)`，衡量单位篇幅撬动的当前流量效率。

## 输入与前置条件

1. **聚合查询输入**：`platform`（必填，已注册或历史快照中存在的 `PlatformId`）、可选 `genderChannel`（`male | female | mixed`）、可选 `snapshotDate`（缺省取该平台库内最新快照日期）、可选 `compareDays`（缺省 `1`，支持 `1 | 7 | 30` 或最近一份可用历史快照回退）、可选 `excludeNonfiction`（缺省 `true`）。
2. **工具开放属性**：所有只读查询工具在 `agent.tools` 声明中标记 `effect: "read"` 与 `external: true`；触发网络采集或磁盘导出的动作工具标记 `effect: "write"` 与 `external: "once"`（防外部通道超时重发导致重复抓取）。

## 输出与可观察行为

### 确定性统计聚合规则

1. **同平台去重与镜像榜折叠。** 聚合同一平台的多个榜单快照时：
   - 作品本数按 `work_uid` 去重统计，同时记录每部作品命中的全部榜单列表 `boards[]` 与最佳名次 `bestRank`；
   - 若同一平台同日两份子榜的条目序列（名次 + `work_uid`）100% 相同（如移动端同源路由榜），自动将后者标为 `duplicateOf` 并在多榜重合度计算中折叠为一份，防止跨榜重合虚高。
2. **非虚构与出版实操书默认剔除。** `excludeNonfiction !== false` 时，聚合默认剔除 `is_nonfiction_flag = 1` 的出版教程/实操指南类书目，并在报告头的 `excludedNonfictionCount` 中如实返回剔除本数。
3. **分题材分布与稀疏保护。** 按原生 `main_category` 分组计算：去重本数、新书榜本数、字数中位数、主热度指标 `P25 / P50（中位数）/ P75 / Max`、新书友好度 `newBookRatio`、老书垄断标记 `veteranMonopoly` 及该题材 Top 3 高频标签：
   - 某题材具备有效主热度数值的作品少于 `3` 本时，`heatMedian` 返回 `null` 并标明 `heatKnownCount`，不以一两本孤立值代表整个题材；
   - 题材总本数低于平台稀疏阈值（默认 `15` 本，单榜容量 `≤ 10` 的小平台如刺猬猫默认 `10` 本）时标记 `sparse: true`。
4. **多日趋势差分（Delta）。** 对比基准日快照与目标日快照（精确命中 `T - compareDays`，若该日无快照则取 `< T` 最近一份历史快照并在 `actualIntervalDays` 中写明实际间隔天数；库内仅单日快照时 `trendAvailable: false`）：
   - `entered`：新进入榜单的作品列表（按主热度或名次排序）；
   - `dropped`：上一期在榜、本期掉出榜单的作品列表及掉榜前名次/热度；
   - `surging`：仍在榜且名次上升 `≥ 5` 名或主热度增长 `≥ +15%` 的作品；
   - `slumping`：仍在榜且名次下跌 `≥ 10` 名或主热度下降 `≤ -15%` 的作品；
   - `streaking`：统计作品在当前窗口内的连续在榜天数 `daysOnBoard`。
5. **跨榜爆款交集与构词热词。** 输出同时出现在「新书榜/新书书库」与「主阅读/畅销/月票榜」的双榜重合新锐作品 `crossBoardBreakouts[]`，以及 100% 源自真实上榜作品计数的 Top 标签词频与书名高频二元/三元构词（`titleGrams[]`）。

### Agent / Bot / MCP 工具与指引契约

6. **八个标准工具与版权投影边界。** `nbook.radar` 向 `agent.tools` 登记以下工具（对外与 `nbook.mcp-server` 统一以 `radar_*` 名称暴露）：
   - `nbook.radar.status`（`radar_status`，只读）：返回所有已注册数据源（含 `MetricDescriptor[]` 与能力矩阵）、本机 CDP 探测状态、库内各平台最新快照日期与最近一次运行健康度；
   - `nbook.radar.overview`（`radar_overview`，只读）：返回指定平台的结构化确定性聚合表、自描述 `metrics` 定义、采集缺口/跳过清单与紧凑 Markdown 摘要，单次文字输出控制在 `12,000` 字符以内；
   - `nbook.radar.sample_works`（`radar_sample_works`，只读）：按题材、标签、书名关键词、仅看新书或排序键（主热度、热度密度 `density`、名次跃升）抽样 `1..15` 本代表作；返回简介强制截断至 `≤ 120` 字；
   - `nbook.radar.work_timeline`（`radar_work_timeline`，只读）：查询单部作品最近 `N` 天在各榜单的名次、字数增量与全部 `extraMetrics` 历史序列；
   - `nbook.radar.hot_paragraphs`（`radar_hot_paragraphs`，只读）：对已采集正文与段评的作品，按 `chapter_median_ratio` 降序返回前 `1..10` 个高光爆点段落（仅含该段及前后紧邻各 1 段局部上下文与脱敏热评，不返回整章全文）；
   - `nbook.radar.collect`（`radar_collect`，写，`external: "once"`）：按指定平台与榜单种类发起一次礼貌采集批次并返回成功/降级/跳过摘要；
   - `nbook.radar.collect_chapters`（`radar_collect_chapters`，写，`external: "once"`）：按指定 `workUid` 与有界章节范围采集授权正文与三级评论；
   - `nbook.radar.export_stylelab`（`radar_export_stylelab`，写，`external: "once"`）：触发导出 `nb-stylelab-corpus-v1` 语料包并返回 `manifest.json` 摘要与导出路径。
7. **防脑补分析指引与斜杠命令。** `nbook.radar` 提供只读指引与 `/radar` 快捷入口：明确要求分析模型先调 `radar_overview` 取确定性聚合表、再调 `radar_sample_works` 或 `radar_hot_paragraphs` 举证，如实披露 `skipped` 缺榜与 `sparse` 稀疏题材，对完读率、追读转化等未公开后台指标一律拒下数字结论。

## 状态与转换

- 统计聚合与只读工具均为无副作用的只读快照查询，并发调用互不阻塞。
- 写工具（`radar_collect`、`radar_collect_chapters`、`radar_export_stylelab`）遵循 [`radar.data-layer`](data-layer.md) 与 [`radar.corpus`](content-comments-and-corpus.md) 的单写者锁与 `nbook.tasks` 生命周期；同一外部调用标识重发时按 `external: "once"` 拒绝重复执行。

## 副作用与数据

- 只读聚合与工具查询不修改数据库或磁盘文件。
- 远程服务 `nbook.radar/radar`（版本 1，`provider: "server"`，`callers: ["browser"]`）向窗口暴露只读数据源目录（含 `MetricDescriptor[]`）、聚合概览、作品时序与触发采集接口，供设置页与后续纯数据看板直接消费。

## 失败与恢复

| # | 失败码 | 含义 | 调用方恢复动作 |
|---|---|---|---|
| 1 | `no-snapshots` | 目标平台在本地库中尚无任何已采集快照 | 先调用 `radar_collect` 或导入手动快照 |
| 2 | `work-not-found` | 请求的 `workUid` 不在库中 | 先通过 `radar_sample_works` 查询有效 `workUid` |
| 3 | `no-chapter-corpus` | 目标作品尚未采集任何章节正文或段评数据 | 先调用 `radar_collect_chapters` 定向采样章节 |
| 4 | `invalid-filter` | 抽样条数、日期格式或平台标识不符合参数约束 | 按 schema 修正参数后重调 |

## 边界与兼容

- **公开接口**：`@notnotype/nb-radar` 的 `aggregatePlatformOverview`、`computeBoardTrends`、`detectNonfictionWork`、`samplePlatformWorks`，以及 `nbook.radar` 的 8 个开放工具名与远程合同 `nbook.radar/radar` 版本 1。
- **兼容性**：工具贡献 ID（`nbook.radar.*`）与对外/MCP 名称（`radar_*`）发布后保持稳定；新增平台差异指标统一经 `MetricDescriptor[]` 与 `extraMetrics` 动态承载，不改动工具与远程服务的顶层字段结构。

## 验收与 Smoke

1. **口径隔离、镜像去重、非虚构剔除与等额采样标注。** 向同一库写入番茄（等额采样 `perGenreCap: 30`，主指标 `read_count`，混入 1 本《餐饮运营实战一本通》非虚构书）与起点（主指标 `monthly_tickets`，含两份条目完全一致的移动端同源签约榜，以及一个全为 300 万字老书且新书榜 0 本的题材）：
   - 番茄聚合自动剔除非虚构书并报 `excludedNonfictionCount: 1`，标记 `isEqualCapped: true`；
   - 起点同源镜像榜自动折叠为 1 份，老书垄断题材标出 `veteranMonopoly: true`，两平台各自携带独立的 `MetricDescriptor[]`，无任何跨平台混合均值。
2. **多日趋势差分（新晋、飙升、连榜与掉榜）。** 写入 `2026-12-20` 与 `2026-12-26` 两期快照：精确算出 `actualIntervalDays: 6`、新上榜书目 `entered`、掉榜书目 `dropped`、热度涨超 `+15%` 的 `surging` 与连榜天数 `daysOnBoard`。
3. **Agent 与外部 MCP 端到端工具调用及版权护栏。** 在装配了 `nbook.agent`、`nbook.mcp-server` 与 `nbook.radar` 的服务端实例中，列出 MCP 工具包含全部 8 个 `radar_*` 工具；调用 `radar_overview` 与 `radar_sample_works` 返回真实确定性统计与 `≤ 120` 字截断简介，调用 `radar_hot_paragraphs` 仅返回爆点段落及前后 1 段上下文而非整章全文。

Smoke：`bun run --cwd packages/nb-radar test` 与 `packages/neuro-book/src/plugins/radar/radar.test.ts`。

## 实现合同

- 公开入口：
  - `@notnotype/nb-radar`：`aggregatePlatformOverview`、`computeBoardTrends`、`detectNonfictionWork`、`samplePlatformWorks`、`computeHeatPer10kWords`、`extractTitleGrams`、`truncateIntroSnippet`；
  - `nbook/plugins/radar/shared/contracts`：8 个工具 ID 常量（`RADAR_STATUS_TOOL`、`RADAR_OVERVIEW_TOOL`、`RADAR_SAMPLE_WORKS_TOOL`、`RADAR_WORK_TIMELINE_TOOL`、`RADAR_HOT_PARAGRAPHS_TOOL`、`RADAR_COLLECT_TOOL`、`RADAR_COLLECT_CHAPTERS_TOOL`、`RADAR_EXPORT_STYLELAB_TOOL`）、按需扩展 ID `RADAR_MARKET_ANALYST_EXTENSION`（`nbook.radar.market-analyst`）与远程合同 `radarContract`。
- owner 与依赖方向：纯代码统计逻辑位于 `nb-radar/src/analytics/`（零 LLM、零宿主耦合）；`nbook.radar` 经 `nbook/plugins/agent/shared/contracts` 的 `agentTool`、`agentExtension`、`TOOLS_POINT` 与 `EXTENSIONS_POINT` 向 `nbook.agent` 贡献工具与 `/radar` 斜杠命令指引，并自动被 `nbook.mcp-server` 映射为外部 MCP 工具。
- 不变量：
  1. 跨平台与跨口径组物理隔离：`aggregatePlatformOverview` 单次只聚合单一 `(platform, metricGroup)`，绝不混算不同平台的热度数值（`corpus-and-sqlite.test.ts`）。
  2. 镜像折叠与非虚构默认剔除：同平台同日条目序列一致的镜像子榜自动标记 `duplicateOf` 折叠去重；`excludeNonfiction !== false` 时默认剔除出版实操非虚构书并计入 `excludedNonfictionCount`（`corpus-and-sqlite.test.ts`）。
  3. 稀疏保护：有效热度样本 `< 3` 本的题材 `heatMedian` 固定为 `null`，避免孤立极值误导分析结论（`corpus-and-sqlite.test.ts`）。
  4. 外部工具版权投影与防重发：`sample_works` 强制将简介截断至 `≤ 120` 字（附省略号至多 `121` 码点），`hot_paragraphs` 仅返回爆点段及紧邻前后各 1 段与脱敏热评；三个写工具均声明 `external: "once"`（`radar.test.ts`）。

## 证据

- 批准依据：[AI 扫榜系统（Phase 1）提案](../../proposals/ai-rank-radar-data-layer.md)（2026-12-26 接受）
- 实现入口：[`packages/nb-radar/src/analytics/overview.ts`](../../../packages/nb-radar/src/analytics/overview.ts)、[`packages/neuro-book/src/plugins/radar/backend/tools.ts`](../../../packages/neuro-book/src/plugins/radar/backend/tools.ts)、[`packages/neuro-book/src/plugins/radar/backend/guidance.ts`](../../../packages/neuro-book/src/plugins/radar/backend/guidance.ts)
- 合同测试：[`packages/nb-radar/src/corpus/corpus-and-sqlite.test.ts`](../../../packages/nb-radar/src/corpus/corpus-and-sqlite.test.ts)
- Smoke：[`packages/neuro-book/src/plugins/radar/radar.test.ts`](../../../packages/neuro-book/src/plugins/radar/radar.test.ts)
