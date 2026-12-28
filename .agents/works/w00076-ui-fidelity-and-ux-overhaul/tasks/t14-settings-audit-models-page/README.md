---
schema: nbook.task/v2
taskId: t14-settings-audit-models-page
status: active
updated: 2026-12-28
---

# 设置窗口对账：找回丢掉的东西，“服务商与模型”改好用

## 目标与范围

开发者 2026-12-28 说“服务商与模型”丢了很多东西，旧版有一个侧栏，这一版不好用；整个设置窗口也像少了很多。先逐项对账，再把这一页改好，其它页缺的一起补。

- 改版前：`de70b8c2d3` 的父提交；更早的应用见 [旧设置清单](../../../w00017-application-runtime-architecture/tasks/t80-settings-ui/legacy-settings-inventory.md)。
- 改版的定稿与差异核对：[w00066 t15](../../../w00066-workbench-redesign/tasks/t15-ide-finish/settings-impl.md)。
- 合同：[设置页](../../../../../docs/specs/models/settings-pages.md)、[设置窗口](../../../../../docs/specs/settings/settings-window.md)。

设置页不再归 [t11](../t11-fidelity-full-audit-sweep/README.md)。

## 当前状态

- 对账完成，共 33 条，见 [audit.md](audit.md)：丢 5、藏深 13、变弱 13、有意去掉 2。
- 2026-12-28 开发者答完评审板 v1：
  - `models-page-layout`：`split-slim`，按新原型重排。
  - `add-provider-offline`：`merge-allow-save`，没测通也能先保存。
  - `other-pages-fixes`：`all`，其它设置页 4 处一起补。
  - 备注：**界面风格要和现在的设置窗口统一**。原型只定布局、内容和操作步骤；颜色、字号、圆角、间距、按钮、下拉和图标都用现有设置窗口的组件与令牌，不照搬原型的样式。
- 原型在 `artifacts/review/prototype.html`，布局与操作以它为准，样式以现有设置窗口为准。

融合清单已写好，见 [fusion.md](fusion.md)：分 3 批，后端不用新增接口，15 处样式差异全部改用现有组件。开发者 2026-12-28 点头开工，“先保存”只放在设置窗口。

## 下一步

第 1 批（“服务商与模型”主页面）实装中；做完给开发者看真机与新稿的并排图，点头再合入。
