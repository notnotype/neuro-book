---
标签: [state:local, state:inject]
标题: 反馈工具卡片（w00053 t11 原型）
---

# FeedbackToolCards

`w00053 t11` 第 1 轮对话内工具卡片原型（只渲染卡片本身，不搭建对话壳）：

- `feedback_draft` 卡片：使用 `CollapsibleCard` 常显形态，呈现标题、弱色两行摘要与右侧动作/状态（草稿 → “审阅”、正在发送、已发送、草稿已不在、工具失败）。点击“审阅”/“正在发送”/“已发送”可直接联动打开 `FeedbackWindow` 并定位对应条目（点“审阅”同时把 Agent 草稿归用户）。
- `report_issue` 行：使用 `CollapsibleRow` 默认单行“向开发者报告了一个问题”，展开展示工具名与脱敏后的简述，另含工具失败态。

## 状态与过渡

- `CollapsibleCard` 与 `CollapsibleRow` 当前无内置展开/收起过渡（按组件原生行为呈现，并在交付报告中记录 `CollapsibleRow` 缺展开过渡的观察）。
- `feedback_draft` 卡片摘要区固定为两行最小高度并 `line-clamp: 2`，在草稿、正在发送、已发送与草稿已不在之间切换时不改变卡片高度。
