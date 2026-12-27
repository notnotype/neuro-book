---
标签: [state:inject]
别名: ["提及分布热力条", "全书热力谱", "Search Heatmap"]
验证入口: SearchPanel
---

# SearchHeatmap

按 `binder.xml` 权威阅读序渲染全书卷章提及密度热力谱（`docs/specs/search/search.md` 输出 5、9）：每个卷带展示章序柱状密度条，右上角呈现自动诊断出的最长连续断档提醒（如「连续 N 章断档未提」），以浅斜纹区分断档与尚无正文文件的空章；点击任意章柱直跳该章命中，点击卷眉可按该卷过滤或取消过滤。

## 布局

- 顶行左右分布：左侧为全书跨章统计摘要（等宽数字 `tabular-nums`）与未编排文稿只读提示，右侧为连续断档提醒角标（无断档时不占位）。
- 下方为自适应分卷谱带网格（多卷横向并排、窄屏折行），每卷包含卷名与总命中数按钮及等分柱槽；当前预览章顶部附小圆点指示。

## 数据

```ts
interface Props {
    analysis: HeatmapAnalysis;
    activeChapterId: string | null;
    activeScopeGroupPath: ReadonlyArray<string> | null;
    compact?: boolean;
}

type Emits = {
    "jump-chapter": [chapterId: string];
    "select-volume": [groupPath: ReadonlyArray<string> | null];
};
```

无插槽与 `expose` API，未声明 attrs 透传到根节点。

## 隐藏通道理由

- `state:inject`：经 `useSearchText()` 读取插件国际化目录，随窗口界面语言动态切换文案。
