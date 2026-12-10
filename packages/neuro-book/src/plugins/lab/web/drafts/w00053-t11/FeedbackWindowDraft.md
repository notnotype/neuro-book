---
标签: [state:local, state:inject, env:portal, env:global]
标题: 反馈窗口（w00053 t11 原型）
---

# FeedbackWindowDraft

`w00053 t11` 第 1 轮数据驱动可交互原型：单栏非模态浮动窗口（与 `SurveyDialog` 同用 `FloatingWindow`），顶部用 `Tabs` 切换四个去处：`写反馈`、`草稿`、`已发送`、`Agent 遇到的问题`。窗口只消费状态并派发动作事件，状态变更全部由同目录 `model.ts` 纯函数完成。

## 状态与过渡

- 窗口外框固定 `size="md"`、高度 `680px`，切换标签与步骤时不跳动，页脚位置不变。
- 顶部四个标签内容切换复用基座 `nb-ui-switch`（`out-in`，`opacity` + 短横向位移，`--motion-fast`、`--ease-layout`）。
- `写反馈` 内部的编辑、预览、结果之间按前进/后退方向使用 `opacity` 与 `10px` 横向位移过渡（`--motion-fast`、`--ease-layout`）；减弱动效下去掉位移，仅保留淡变。
- 预览步勾选“附上应用版本与环境”由 `Collapsible` 驱动高度与透明度过渡（`--motion-move`、`--ease-layout`），并同步更新 `CodeBlock` 中的 JSON 原文。
- 草稿页的“待发送”分组在 0 与非 0 之间由 `Collapsible` 展开与收起；列表项增删与移动使用 `opacity`（`--motion-fast`）与 `transform`（`--motion-move`、`--ease-layout`）。
- 编辑页状态轨、预览页阻断槽、问题报告页顶区切换均使用 `opacity` 淡变（`--motion-fast`），外框预留高度不推动下方内容。
- 首次挂载不播入场动画；逐字输入与字数计数仅过渡颜色（`--motion-fast`），无位移。
