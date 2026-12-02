---
标签: [state:local, state:inject]
别名: ["写作热力图", "Writing heatmap"]
---

# StatsHeatmap

统计页的日历热力图（[`stats/local.md`](../../../../../../../docs/specs/stats/local.md) 输出 13）：一列一周、周一在上，一格一个本机日，最后一列是今天所在的周。写作页按当天净增、模型用量页按当天的 token；档位与提示的字由调用方按日期给，周列与几何在 `web/dashboard.ts`（`heatmapWeeks`、`heatmapGeometry`）。

## 布局

上面一行：左边标题（画满一年写“近一年”，放不下时写“近 N 周”），右边图例（两种空格加少到多四档），放不下时折行。下面是网格：左边一窄列写周一、周三、周五，上面一行在含 1 日的那一列写月份。

按自己的宽度排：放得下 53 周时格子在 10 到 12px 之间取最大的、间隔 3px；放不下就固定 10px，从左边去掉早的周（至少留 4 周）。不横向滚动，星期与月份不会被滚走。还没量到宽度时按画满一年、12px 排。

格子的画法：缺测最淡，是一层极淡的底；打开了没增加（为零或为负）稍重的灰；四档是强调色由浅到深，最深一档是强调色混正文色。颜色都由 `--bg-panel`、`--text-main`、`--accent-main` 经 `color-mix` 算出；四档在 nbook、macos 的浅色与深色下相邻两档的对比度至少 1.5:1，最深一档对底色至少 3:1。两种空格靠深浅分，与四档靠灰与蓝的色相分开。

## 交互

- **悬停**：指针停在一格上，格子上方出一个提示，内容是调用方给的几行（第一行日期）。整张图只有一个提示，跟着指针换内容与位置；靠左右两边时改为贴边对齐。指针离开网格时收起。
- **键盘**：网格可以 Tab 进来，当前格从今天开始，方向键移动（上下一天，左右一周），Home、End 到画出来的最早一格与今天；当前格画一圈焦点色的框，提示跟着它。Esc 收起提示，再按方向键又出来。离开网格时提示收起。
- 读屏：网格是一个带名字的组（`label`），`aria-activedescendant` 指着键盘的当前格；当前格的提示写在一个视觉隐藏的 `aria-live="polite"` 区里，用键盘移动时播报。看得见的提示与图例 `aria-hidden`，悬停不播报。

## 动效

- 提示出现与消失：透明度，`--motion-fast`。换格子时位置直接跟过去，内容不另做过渡。
- 当前格的框：颜色渐变，`--motion-fast`。
- 首次挂载不播入场；读数换了格子颜色直接换（几百格同时渐变读作闪烁）；宽度变了直接重排。

## 数据

```ts
defineProps<{
    today: LocalDay;                                 // 最后一列是它所在的周
    level: (day: LocalDay) => HeatLevel;             // "none" | "zero" | 1 | 2 | 3 | 4
    hint: (day: LocalDay) => string[];               // 提示的几行，第一行是日期
    label: string;                                   // 网格的读屏名字
    legend: {readonly none: string; readonly zero: string};  // 图例里两种空格的说法
}>();
```

没有 emits、slots 与 expose；attrs 落在根元素上。根带 `data-stats-weeks="<画出来的周数>"`；标题 `data-stats-heatmap-title`；格子带 `data-stats-day="YYYY-MM-DD"` 与 `data-stats-level`，当前格另带 `data-current`；提示 `data-stats-hint`；图例 `data-stats-legend`；读屏的实时区 `data-stats-live`。

## 状态

- 有提示与没有提示（悬停、键盘当前格、Esc 收起）：见“动效”。
- 加载、空、失败：没有。没有任何数时整张图都是最淡的格子，由页面决定要不要画它。

## 不支持

- 点格子跳到那天的作品或详情；横向滚动看更早的周（放不下的周不画，看更早的用条形的“全部”）。

## 隐藏通道理由

- `state:local`：悬停的格子、键盘的当前格、提示开没开与量到的宽度，卸载即丢。
- `state:inject`：图例里“少”“多”与标题经宿主注入的翻译端口取。
