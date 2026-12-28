---
schema: nbook.task/v2
taskId: t14-settings-audit-models-page
status: planned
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
- 评审板 `review` 第 2 轮（3 题）待开发者答：页面怎么排、没测通能不能先保存、其它设置页补哪几处。第 1 轮因题和图离得远、行太高没有给开发者看。
- 原型在 `artifacts/review/prototype.html`，实装以它为准，不只看截图。

## 下一步

开发者答完后写融合清单，点头再分批实装。
