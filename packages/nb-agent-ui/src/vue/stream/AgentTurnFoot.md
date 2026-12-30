---
标签: [state:local, state:inject]
别名: ["轮末汇总", "Turn Foot"]
---

# AgentTurnFoot

一轮的汇总，画在回复气泡外面、紧挨着它的一行：左边是这一轮改动的文件，右边是用时、tokens 与费用。常驻显示，不靠悬停。

## 布局

- 左边：改了一个文件时是一枚胶囊（文件名、增删行数，[`AgentFileChanges`](AgentFileChanges.md)），点了请求打开它的 diff；改了几个时是一枚“改动了 N 个文件”加合计行数的胶囊，点了在下面展开文件列表。有文件的行数未知时不写合计。
- 右边：`0:41 | 31.9k tok | $0.01 ∨`，没有图标。点了在下面展开 [`AgentUsageCard`](AgentUsageCard.md)（输入、输出、缓存命中、精确费用）。没有用量数据、只有用时时写“耗时 0:12”，不可点。缺哪一项省哪一项。
- 窄时右边不让位：先省略左边的文件名；这一列窄于 380px 时去掉“tok”。
- 两处展开各记各的，用 `nb-ui-expand` 过渡；下面的内容随高度移动，不盖在消息上。

## 数据

```ts
type AgentTurnFootProps = {
    files: readonly FileChangeView[];
    /** 这一轮的统计；`usage` 与 `durationMs` 都没有、又没有文件时整行不画。 */
    metrics: TurnMetrics;
    currency: "USD" | "CNY";
};
type AgentTurnFootEmits = {
    /** 点了一个文件，携带路径。 */
    (e: "open", path: string): void;
};
```

没有插槽与 expose。可观察属性：`data-turn-foot`、`data-turn-files`、`data-turn-usage`，展开状态在按钮的 `aria-expanded`。

## 隐藏通道理由

- `state:local`：文件列表与用量明细开着没有。
- `state:inject`：翻译端口。
