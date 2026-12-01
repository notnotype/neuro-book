# t09 实施计划：统计视图的入口与重新设计

## 1. Context

开发者 2026-12-01 用了统计页后提出：没有入口；数据单薄；热力图横向滚动；净增图与模型用量不好看，参照 Claude Code `/stats`。Gemini 当顾问出意见，开发者在会话里定了入口、分页、模型热力图与数据范围（Task README 决定 1 到 4），又在评审板 v1 同意了写作页、模型用量页、“周几写得多”、改用 ECharts，并要求模型走势另有折线画法（决定 5 到 9）。同一轮还定了：作品开着时也定时交当天字数（README“开发者反馈”）。

- 合同：[`stats.local`](../../../../../docs/specs/stats/local.md) 输出 8、13、14 要改；入口相关的落在同一份 Spec 的输出 13 与 14。
- 定稿：Lab 草稿区 `packages/neuro-book/src/plugins/lab/web/drafts/w00053-t09/`（`StatsPageR1`、`StatsSettingsR1`），评审板 `artifacts/review` v1。
- 约束：只用已经记下的数据，不加新指标；统计插件不联网（输出 15）照旧。

## 2. 技术选型

| 问题 | 选用 | 理由与否决 |
|---|---|---|
| 坐标图（净增条形、按模型的堆叠条形与折线） | ECharts 6.1.0（仓库已有，官方站看板在用），按需引入条形、折线、坐标系、提示框、标线与 SVG 渲染器 | 开发者在评审板同意；手写 SVG 做堆叠、多序列与提示框成本高。否决 Chart.js（仓库没有，又一套主题适配） |
| 热力图 | 继续手写（草稿的 `FitHeatmap` 做法） | 几何简单，要按宽度裁周、固定星期列，手写更好控 |
| 作品名字 | `nbook.projects/projects` 的 `list`（浏览器可调） | 统计只存作品的内部 id |

## 3. 关键设计

### `packages/neuro-book/src/plugins/projects/project/plugin.ts`

当天字数定时交：统计记录每次写入（`stats-writer.ts`，变化后至多每 30 秒一次）时，把同一份快照的“今天”经 `report(dayOf(snapshot))` 交给统计。每日数值同一天留最后一次，重复交无害。跨午夜与关闭时的交法不变。做法：包一层传给 `createStatsWriter` 的 `snapshot`，只在写入路径上交，不另开计时器。

### `packages/neuro-book/src/plugins/stats/web/dashboard.ts`

纯函数，从草稿 `model.ts` 挪进来并补测试（`dashboard.test.ts`）：

- `StatsRange` 加 `"7d"`；`rangeFrom`、`barUnit`、`barSeries` 照旧，`barSeries` 泛化成按读取函数切段（`buckets`）。
- 写作：`writingFigures`（今天、连续写作与最长连续、范围净增、活跃天数、日均、单日最高）、`projectRows`（按作品的净增与最后的总字数）、`weekdayAverages`。
- 模型：`usageRows` 加缓存读，按费用排；`usageTotals`（合计行）；`modelSeries`（按全部日子的费用排定至多四个模型的颜色序号，其余并进“其他”，颜色跟着模型不跟名次）；`dayTokens` 与 `quartiles`（模型热力图按这一年的四分位分档）。
- 数字：`formatCompact` 改成一万以下千分位、以上一位小数加“万”“亿”（英文 K、M、B），坐标轴刻度去掉“.0”。

### `packages/neuro-book/src/plugins/stats/web/components/`

- `StatsPage.vue` 重写：顶上 `Tabs`（写作、模型用量）与 `SegmentedControl`（近 7 天、近 30 天、近一年、全部）；两页各一排四个关键数（容器查询窄于 680 时两列）；分页切换淡出淡入。读取中、读不到的占位沿用现在的做法（看不见的同版式占位）。标签的 `state` 加 `tab` 与 `metric`、`chart`，刷新后恢复。
- `StatsHeatmap.vue` 改成按宽度裁周（草稿 `FitHeatmap`），档位由调用方给，写作按固定阈值、模型按四分位；悬停沿用现在的提示组件。
- `StatsChart.vue`（新）：一张 ECharts 图的容器（草稿 `DraftChart`），颜色从计算样式读，换明暗重读，减弱动效时不放动画。
- `charts/echarts.ts`（新，统计插件里唯一导入 ECharts 的文件）与 `charts/options.ts`（新，纯函数，`bun test` 直接测）：净增条形（净减暖色、平均虚线）、按模型的堆叠条形与折线（标题行切换，缺省折线）。
- 模型颜色：四个类别色加“其他”的中性灰，过了 dataviz 校验（亮色两格对底低于 3:1，有图例与用量表补足）。写成统计插件自己的样式变量（`--stats-series-1` 到 `4`、`--stats-other`、`--stats-negative`，明暗各一份），不进 nb-ui。
- `StatsBars.vue` 删掉，它的测试并进新组件的测试。
- `StatsSettingsPage.vue`：加“查看”一组一行“打开统计”（执行 `nbook.stats.show`，并关掉设置窗口）；清除一行的说明不再提“错误次数”。

### `packages/neuro-book/src/plugins/stats/web/plugin.ts`

- 活动栏底部条目 `nbook.stats.dashboard`（图标 `i-lucide-chart-column`，`order` 小于设置齿轮的 1000，命令 `nbook.stats.show`）。
- 状态栏条目 `nbook.stats.today`（右侧，排在编辑器字数之前）：文字“今日 +2,340 字”，点了打开统计；今天还没有字数时不显示。读数用只读接口的 `day(today)`，窗口拿到焦点、统计页重读之后、以及每 60 秒重读一次（与作品至多 30 秒交一次、送数 5 秒攒一批对齐）。
- 作品名字：统计页挂上时读一次 `nbook.projects/projects` 的 `list`；读不到或已移除的作品写“已移除的作品”。

## 4. Spec 与文档改动

- `docs/specs/stats/local.md`：输出 8 加“项目开着时，统计记录每次写入都交当天到此刻的值”；输出 13 整条按新版式重写（分页、范围、两页的关键数与各块、颜色跟着模型、热力图按宽度裁周）；输出 14 加“打开统计”一行；新增输出 18（入口：活动栏条目、设置一行、状态栏“今日净增”）。实现合同与证据跟着改。
- 组件同名 `.md`：`StatsPage.md`、`StatsHeatmap.md` 改，`StatsChart.md` 新建，`StatsBars.md` 删。
- 统计插件的 `README.md` 不动（写给记数的插件作者）。

## 5. 切片

1. **当天字数定时交**：项目插件一处，`word-stats.test.ts` 补“开着时写入后读得到今天”。提交。
2. **推算与格式**：`dashboard.ts` 的新函数与 `dashboard.test.ts`。提交。
3. **图表与热力图**：`charts/`、`StatsChart.vue`、`StatsHeatmap.vue` 与各自的 dom 测试、Lab 场景。提交。
4. **统计页**：`StatsPage.vue` 重写、标签状态、Lab 场景（两页、四个范围、空与稀疏、窄宽）。提交。
5. **入口**：活动栏条目、状态栏条目、设置页一行与 `plugin.dom.test.ts`。提交。
6. **收口**：Spec 晋升前逐条核对、`stats-view.e2e.ts` 改、开发服务上点一遍、实现审查（前端，Sonnet）。

每片自跑：`bun run typecheck`；改到的 dom 测试与 `bun test` 文件；第 3、4 片加 Lab 的 `fixtures/index.dom.test.ts`。

## 6. 验收映射

| Spec | 覆盖 |
|---|---|
| `stats.local` 输出 8（开着时交当天） | `projects/word-stats.test.ts`（真实子进程） |
| 输出 13（两页、范围、关键数、裁周、颜色跟着模型、折线与堆叠） | `dashboard.test.ts`、`charts/options.test.ts`、`StatsPage.dom.test.ts`、`StatsHeatmap.dom.test.ts`、`stats-view.e2e.ts` |
| 输出 14（打开统计一行） | `StatsSettingsPage.dom.test.ts`、`plugin.dom.test.ts` |
| 输出 18（三个入口） | `plugin.dom.test.ts`、`stats-view.e2e.ts` |

## 7. 验证

- 合入前 e2e：`stats-view.e2e.ts`、`bookshelf-stats.e2e.ts`（作品统计记录的写入改了调用点）。2 个文件。
- 实施中只重跑改到的那一个。开工前在起点上各跑一遍记作基线。
- 开发服务（`nbdev dev start`）上：开一个作品写几段，等半分钟，状态栏“今日”变、统计页“今天”变；两页切换、四个范围、明暗切换、把编辑区拖窄看热力图裁周；不在禁止出网的环境里验证（同输出 15 的已知限制）。
- 包体积：构建后量统计页那一块（ECharts 按需）的 gzip 大小，写进 README。

## 8. 不做与风险

- 不加新指标（写作时长、Agent 会话数）；不做每日字数目标。
- 状态栏每 60 秒读一次：只在有工作台的窗口，读的是本机 RPC，代价小；“今日”至多比实际晚约 35 秒。
- ECharts 第一次进入应用：只在统计页挂上时加载，`echarts.ts` 是插件里唯一的导入点；风险由构建后的块大小核对兜底。
- 旧标签状态里只有 `range`：缺的字段按缺省补，`range` 不认识时回到近 30 天。
