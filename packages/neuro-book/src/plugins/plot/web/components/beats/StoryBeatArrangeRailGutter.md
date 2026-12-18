---
标签: []
---

# StoryBeatArrangeRailGutter

章节编排纵向单轴左侧的极简视角线窄槽（默认关闭，由顶栏或视图浮层里的“视角线”开关控制），承袭旧版视角线窄槽移植到讲述卡模型。

## 布局

- 每个活跃视角道占一条 14px 节距的 1.5px 细竖线；超过 6 条视角道时保留 6 条专属轨，其余折叠进最右一条虚线合轨。
- 每张讲述卡在其视角轨上落一个实心圆点（合轨为空心色框点），圆点纵坐标自动对齐卡片标题行（含卡间分场间距）。
- 视角的首次出场与退役终场直接体现为竖线的起止端点，不画切镜斜线与多余装饰。

## 交互

- 悬停或点击某条竖线发射 `hover-pov` / `toggle-pov`，供宿主聚焦对应视角并淡出其它视角线与卡片。

## 数据

```ts
interface StoryBeatArrangeRailGutterProps {
    mode: "pass" | "gap" | "card";
    packing: BeatRailPacking;
    lifecycles: ReadonlyMap<string, CardLifecycle>;
    chapterOrder: number;
    cards: readonly TellCard[];
    passPhase?: "before" | "after";
    fadeBottom?: boolean;
    cardIndex?: number;
    card?: TellCard;
    gapHeight?: number;
    activeFocusPovId: string | null;
    isSelected?: boolean;
    isDimmed?: boolean;
}
```

## 状态与边界

- 纯受控组件，不持有内部状态。
- 书里没有视角或全书没有可画轨的卡片时，宿主不渲染本组件。

## 隐藏通道理由

无隐藏通道（纯受控展示组件）。
