---
schema: nbook.task/v2
taskId: t07-fidelity-bot-chat-delegates
status: active
updated: 2026-12-27
---

# Wave 2-C：Bot 面板与聊天 / 委托单切换 1:1 还原评审稿（对照 r6-final）

## 目标与范围

主反馈 图#11：彻底重做真机 Bot 顶部粗糙居中的 [聊天 | 委托单] 大胶囊切换、Bot 头部对齐、三层侧栏默认收起与按需展开及微交互，严格对照 w00066/t19 r6-final 活原型 HTML 原码逐像素验收。

合同：[交办与委托单](../../../../../docs/specs/bots/delegates.md) 输出 12 至 19 从计划中变成已实现，随各批更新；定时提醒见 [schedule](../../../../../docs/specs/bots/schedule.md)。

## 当前状态

开发者 2026-12-27 已同意还原稿的蓝、红两类建议。现在写好[融合清单](fusion.md)，等他定五条要讨论的；上板等 [w00022 t27](../../../w00022-dev-panel/tasks/t27-review-canvas-annotate/README.md) 的评审画布。

[还原稿](artifacts/gap-board/index.html)：绿 15 处做得到、蓝 29 处要加功能、红 24 处稿子没考虑好，标注源在 `gap-board.marks.mjs`。第一版[还原清单](fidelity.md)与[并排图](artifacts/fidelity-list/index.html)开发者嫌纯文字难读，留给实装与验收逐项对。没有改产品代码，也没有改 Spec。没核对到的画面写在清单开头。

## 下一步

1. 开发者看融合清单，定五条；照答复改清单里的“处理”、表 2（K1 至 K10、E1 至 E10）和 F2 的状态颜色。
2. 按表 3 的顺序一批一批做，第 1 批是聊天页与头部，不缺后端。
3. 左侧图标行、右栏底角与 t05 对齐后再做第 2 批。
