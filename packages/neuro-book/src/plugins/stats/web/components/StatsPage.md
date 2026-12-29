---
标签: [state:inject]
别名: ["统计", "统计视图", "Statistics"]
---

# StatsPage

编辑区里的“统计”标签页（[`stats/local.md`](../../../../../../../docs/specs/stats/local.md) 输出 13；w00053 t09 定稿）：所有作品合在一起，“写作”“模型用量”两个分页，顶上一个时间范围管整页（热力图除外）。它是受控的页面：读数（`web/dashboard-store.ts` 的两份读数）、分页、范围、模型图按什么画与画法都由宿主传入，切换与重试经事件交回；计算在 `web/dashboard.ts`，图的配置在 `charts/options.ts`。

## 布局

内容列最宽 920px、居中，四周留白上 `--space-6`、左右 `--space-7`、下 `--space-8`，数字一律等宽（`tabular-nums`）。版式按自己的宽度（容器查询），不按窗口：统计页常和正文并排。

- **顶栏**：左边 nb-ui 的 `Tabs`（写作、模型用量，各带图标，不画底线），右边紧凑下拉 `Select`（近 7 天、近 30 天、近一年、全部）；下面一条分隔线。放不下时折成两行。
- **关键数**：一排四格，小号标签、大号主数字、一行弱化的副标（没有副标也占一行，四格底边对齐）；格与格之间一条竖分隔线。宽度不到 680px 时排成两行两列。
  - 写作：今天（副标“本周 +x 字”，没打开作品写“还没打开作品”）、连续写作（副标最长连续）、范围净增（副标写了几天）、单日最高（副标日期）。字数都带单位。
  - 模型用量：估算费用（副标每万字净增摊到的费用）、Token（不含缓存，副标输入与输出）、缓存命中（缓存读占输入、缓存读、缓存写之和的比例，副标缓存读）、请求最多的模型（副标占请求的比例）。
- **热力图**：见 [`StatsHeatmap`](StatsHeatmap.md)。写作页按每天的净增与固定阈值，模型用量页按每天的 token 与这一年的四分位。固定是近一年（放不下时少画几周），不随范围变。
- **写作页的走势**：标题随切段写每日、每周、每月净增，标题旁弱化写平均值；下面一张 200px 高的条形（[`StatsChart`](StatsChart.md)）：净增向上、净减向下换暖色，平均值一条虚线。
- **按作品、周几写得多**：一行两块（3:2），窄时上下排。按作品每行写作品名、一条按净增比例的细条、净增与“共多少字”；作品名从书架读，已移除的写“已移除的作品”（弱化）。周几是七根小竖条，聚焦或悬停写平均净增。
- **模型用量页的走势**：标题行右边两个超小号 `ViewSwitch`（无底槽浮纸切换）：按 Token、费用、请求，画成折线或堆叠条形（缺省折线）。下面一行图例（色块加模型名），再下面 200px 高的图，最后两条 8px 的占比条（Token 占比、费用占比，同一模型同一颜色）。
- **用量表**：nb-ui 的紧凑 `Table`，七列：模型（带颜色色块）、请求、失败率（3% 以上用警示色）、输入 token、输出 token、缓存命中、估算费用；按费用排，最后一行“合计”加粗。token 一万以下写千分位、以上一位小数的紧凑记法。输入不含缓存，悬停写完整的输入数，另写缓存读与缓存写；估算费用一部分请求没有单价时金额后加“+”并带虚线下划线，悬停写几次请求没有单价；全部没有单价写“—”，悬停写“没有单价”。

模型的颜色：四个类别色加“其他”的中性灰，是本页的样式变量（`--stats-series-1` 到 `4`、`--stats-other`、`--stats-negative`，明暗各一份），图例、表格色块、占比条与图共用。颜色按近一年的费用排定至多四个模型（近一年那份总是先读到），换范围时同一个模型颜色不变；一年前才用过的模型在“全部”里并进“其他”。

## 交互

- 换分页、换范围、换模型图按什么画与画法：点控件，经 `update:*` 交回，宿主写进标签的状态（刷新后恢复）。“全部”第一次选时宿主才去读，读的过程中两页都写“正在读取…”，读不到写“读不到统计数据”与“重试”。
- 读不到（统计降级、连不上本机服务）：顶栏照常在，下面写“读不到统计数据”与“重试”，不显示错误码；点“重试”发 `retry`。
- 图的悬停：一个提示框跟着指针所在的段，写日期或起止日与那一段的数；折线时一条竖线指示，条形时整段阴影。
- 宿主在标签显示出来、窗口拿到焦点时重读；重读时页面照旧显示上一份读数，新的到了再换。

## 动效

- 读取中、读不到、写作、模型用量之间：同一块地方换内容，`nb-ui-switch`（`out-in`）。
- 换范围、换画法：图由 ECharts 从旧值过渡到新值（约 240ms）；按作品的细条、周几的竖条、占比条宽高过渡 `--motion-base`。
- 减弱动效时图不放动画，切换只淡入淡出。

## 数据

```ts
defineProps<{
    year: DashboardRead;                        // 今天往前 371 天的读数：热力图、近 7 天、近 30 天与近一年
    all: DashboardRead | null;                  // 从 1970-01-01 起的读数；还没选过“全部”时为 null
    range: StatsRange;                          // v-model:range，“7d” | “30d” | “1y” | “all”
    tab: "writing" | "models";                  // v-model:tab
    metric: "tokens" | "cost" | "requests";     // v-model:metric，模型图按什么画
    chart: "line" | "bar";                      // v-model:chart，模型图的画法
    projects: ReadonlyMap<string, string> | null;  // 作品 id 到作品名；还没读到为 null（名字先空着）
}>();
defineEmits<{
    "update:range": [range: StatsRange];
    "update:tab": [tab: "writing" | "models"];
    "update:metric": [metric: "tokens" | "cost" | "requests"];
    "update:chart": [chart: "line" | "bar"];
    retry: [];
}>();
```

没有 slots 与 expose；attrs 落在根元素上。根带 `data-stats-page`、`data-stats-state="loading|ready|failed"`（页面此刻显示的那份读数：选了“全部”跟“全部”那份）、`data-stats-tab-current`；两个分页的标签 `data-stats-tab="writing|models"`，内容 `data-stats-panel`；关键数 `data-stats-figure="today|streak|range|best|cost|tokens|cache|favourite"`；范围控件 `data-stats-range`；走势块 `data-stats-net`、`data-stats-usage-chart`，模型图的两个控件 `data-stats-metric`、`data-stats-chart-kind`，图例 `data-stats-legend-models`；按作品每行 `data-stats-project="<作品 id>"`；周几每根 `data-stats-weekday`；占比条 `data-stats-share="tokens|cost"`；用量表每行的模型名 `data-stats-model="<模型全名>"`，合计行 `data-total`；重试按钮 `data-stats-retry`。热力图与图的标记见各自的文档。

## 状态

- 读取中：`year` 在读，或选了“全部”而那份在读。写“正在读取…”（`role="status"`），顶栏照常在。
- 就绪：见“布局”。没有任何数时关键数写“—”（连续写作写“0 天”），热力图全是最淡的格子，各块写空态（“这段时间没有记下字数”“这段时间没有打开作品”“这段时间没有用过模型”），用量表不画。
- 读不到：见“交互”（`role="alert"`）。

## 不支持

- 按作品筛选整页；每日字数目标；写作时长与 Agent 会话数（t09 决定 4：只用已经记下的数据）。
- 模型热力图按模型分开看。

## 隐藏通道理由

- `state:inject`：文字与界面语言（数字、日期的写法）经宿主注入的翻译端口取。

读数与视图状态都经属性传入，切换与重试经事件交回，所以页面没有 `io:*` 与 `state:shared-*` 标签，能在 Lab 里用样本摆出来。
