---
标签: [state:local, state:inject]
标题: “反馈”设置页（w00053 t11 原型）
---

# FeedbackSettingsView

`w00053 t11` 第 1 轮设置页原型：由现有 `SurveySettingsPage` 演进而来，沿用 `SettingsRow` 与 `SettingsActionRow`。顶部新增“Agent 遇到的问题 / 把 Agent 遇到的问题发给开发者”一行（`SegmentedControl` 两个选项“自动发送”“不发送”，初值都没选；前提不成立时停用并在该行显示原因），其下保留“邀请我参加问卷”开关与当前问卷列表。

## 状态与过渡

- “自动发送 / 不发送”选中滑块由 `SegmentedControl` 内部过渡（`transform`，`--motion-move`、`--ease-layout`）；未选择态传入 `null`，不显示滑块。
- 问卷行尾操作与徽标、组标题右侧前提提示在状态切换时使用 `opacity` 淡变（`--motion-fast`、`--ease-layout`）。
