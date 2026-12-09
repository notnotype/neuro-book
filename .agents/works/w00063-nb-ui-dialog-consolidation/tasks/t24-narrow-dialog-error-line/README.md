---
schema: nbook.task/v2
taskId: t24-narrow-dialog-error-line
status: planned
updated: 2026-12-09
---

# 窄对话框给提交后的错误留位置

## 目标与范围

宽度不超过 420px 的 ModalDialog、FloatingWindow 没有页脚状态行，Field 的 error 又只标红、原因交给读屏，提交之后才知道的错在手机宽度下看不见；给窄框一个固定的错误位置（不推动正文与按钮），同步 ModalDialog.md、FloatingWindow.md 与 UI 开发规范“表单与无障碍”。来源：w00053 t11 第 1 轮原型（反馈窗口 390 宽时校验文字被吞，原型只好在正文顶部自留状态槽）

2026-12-09 扩大范围（w00053 t11 评审板 v3 的 `r2-lib` 选了 `dialog-status`，`r2-error-place=footer`）：窄于 420 时 `status` 非空才在按钮行上方画一行（中性状态仍不画）；错误原因可以带一个动作（例如“查看正在发送”）。字段错误照现行规范写在这里，不在字段下插入文字。

合同：待补充（链接具体 Spec，或说明行为合同是否改变）。

## 当前状态

2026-12-09 经 nbdev 新建，尚未开工。

## 下一步

待补充。
