---
标签: []
别名: ["浮签外壳", "Slip Card"]
---

# AgentSlipCard

输入框上方浮签的外壳：[`AgentNoticeCard`](AgentNoticeCard.md)（模型故障）与 [`AgentModelHandoff`](AgentModelHandoff.md)（换模型接着聊）共用它，所以两张卡的表面、圆角、阴影、徽章、字号、按钮与折行永远一样。改外观只改这里。它是这两个组件的零件，不从包入口导出。

## 布局

- 一层抬起的纸：`--radius-panel` 圆角、细边、贴面柔影，内边距 `10px 13px`；没有色条。
- 左边 `32×32` 的徽章，底色按 `tone` 取一成；中间是标题（后面可以跟一句次要色的 `tag`）与一句说明；右边一排按钮，高 28。
- 自己不超过 520px 宽时折成两行：按钮成组落到第二行，左缘与标题对齐（缩进 42px），放不下继续折行。排在第一个的 `ghost` 按钮让字对齐标题。

## 数据

```ts
type AgentSlipCardProps = {
    tone?: "accent" | "warning" | "danger"; // 缺省 "accent"
    title?: string;
    tag?: string;
    message?: string;                       // 空串时不画这一行
    actions?: readonly SlipAction[];        // slip.ts：id、label、look、disabled、attrs
};
type AgentSlipCardEmits = {
    (e: "act", id: string): void;
    (e: "escape", event: KeyboardEvent): void;
};
```

插槽 `icon` 是徽章里的图标，`below` 接在说明下面（换模型的进度线）。attrs 落在根元素上，`role` 由用它的卡给。根元素带 `data-slip-card`、`data-slip-tone`，标题与说明带 `data-slip-title`、`data-slip-message`；按钮自己的 `data-*` 用 `attrs` 给。

## 不支持

不决定什么时候出现，也不带进出的过渡：那是 [`AgentConversationComposer`](AgentConversationComposer.md) 的事。
