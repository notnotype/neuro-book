---
标签: [state:inject]
别名: ["用量明细", "Usage Card"]
---

# AgentUsageCard

用量的明细面板：标题、缓存命中率、总数，一条按 token 数分段的构成条，下面几格是缓存命中、输入、缓存写入（有才画）、输出与费用。轮末的抽屉（[`AgentTurnFoot`](AgentTurnFoot.md)）与状态栏的浮层（[`AgentUsageTrigger`](../composer/AgentUsageTrigger.md)）共用。

- `usage.input` 只含没命中缓存的部分。命中率是缓存命中除以全部输入（没命中、命中与写入之和），没有输入时不写。
- 数字写约数，悬停看完整数；费用写到小数点后六位，去掉末尾的零；单价未知时写“单价未知”。
- 构成条是 token 数的比例，不是费用的比例：各部分单价不同，视图拿不到当时的单价，不推算。
- 内容宽窄于 330px 时几格排成两列。

## 数据

```ts
type AgentUsageCardProps = {
    title: string;
    usage: {input: number; output: number; cacheRead: number; cacheWrite: number};
    /** 单价未知时为 null。 */
    cost: number | null;
    currency: "USD" | "CNY";
    /** 不要外框与底色；默认 false。 */
    bare?: boolean;
};
```

没有事件、插槽与 expose。

## 隐藏通道理由

`state:inject`：翻译端口。
