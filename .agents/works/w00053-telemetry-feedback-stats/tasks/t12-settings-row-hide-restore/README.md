---
schema: nbook.task/v2
taskId: t12-settings-row-hide-restore
status: cancelled
updated: 2026-12-11
---

# SettingsRow 可关闭“恢复默认”与修改圆点

## 目标与范围

w00053 t11 设计评审第 3 轮的库缺口：设置页里不对应可重置默认值的行（三态发送设置）目前要用 SettingsActionRow 绕开；SettingsRow 加属性关闭恢复默认与修改圆点

合同：待补充（链接具体 Spec，或说明行为合同是否改变）。

## 当前状态

2026-12-11 不做。t11 评审板提的“`SettingsRow` 关闭恢复默认与修改圆点”是为了让“只能回答、不能撤回”的发送设置也能用 `SettingsRow` 画；t11 实施时这一行（`IssueSettingRow`）已经用 `SettingsActionRow` 画，并有意不带恢复默认（Spec feedback.issue-reports 输出 8），产品里没有第二个需要关闭它的调用方。没有调用方的属性不加（YAGNI）。Lab 草稿里 `FeedbackSettingsView` 的绕法与产品一致，不需要改。

## 下一步

若以后有设置项要用 `SettingsRow` 的布局但没有“默认”可回，再按那个调用方的需求重开。
