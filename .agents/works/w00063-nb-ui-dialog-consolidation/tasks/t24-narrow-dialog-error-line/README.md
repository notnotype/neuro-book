---
schema: nbook.task/v2
taskId: t24-narrow-dialog-error-line
status: done
updated: 2026-12-09
---

# 窄对话框给提交后的错误留位置

## 目标与范围

宽度不超过 420px 的 ModalDialog、FloatingWindow 没有页脚状态行，Field 的 error 又只标红、原因交给读屏，提交之后才知道的错在手机宽度下看不见；给窄框一个固定的错误位置（不推动正文与按钮），同步 ModalDialog.md、FloatingWindow.md 与 UI 开发规范“表单与无障碍”。来源：w00053 t11 第 1 轮原型（反馈窗口 390 宽时校验文字被吞，原型只好在正文顶部自留状态槽）

2026-12-09 扩大范围（w00053 t11 评审板 v3 的 `r2-lib` 选了 `dialog-status`，`r2-error-place=footer`）：窄于 420 时 `status` 非空才在按钮行上方画一行（中性状态仍不画）；错误原因可以带一个动作（例如“查看正在发送”）。字段错误照现行规范写在这里，不在字段下插入文字。

合同：组件同名 `.md`；没有 Spec 条目。

## 当前状态

2026-12-09 完成，一批做在分支 `feat/w00063-t24-t34-lib-batch`（t24 到 t33 十个 Task 各一个提交，worktree `.worktree/w00063-t24-t34-lib-batch`），全批的验证与审查见“证据”。窄框的错误行：`status` 非空时在按钮行上方长出一行（网格行 0fr 到 1fr 的高度过渡，包在先于错误挂载的 aria-live 区域里，最多两行）；`statusAction` 给错误旁一颗动作按钮，点击发 `status-action`。ModalDialog、FloatingWindow、DialogSurface 的 .md 与 UI 开发规范“表单与无障碍”同步。窄框里这是唯一会让按钮位置变的状态，没有别处能放，写进了 .md。

## 证据

- ModalDialog 测试加窄框错误行、动作按钮两条，FloatingWindow 加转发一条；Lab 加 ModalDialog 的 status-wide、status-narrow、status-narrow-english 三个场景，390 宽截图看过。
- 全批验证（2026-12-09，分支 `feat/w00063-t24-t34-lib-batch`）：nb-ui 全量 Vitest 54 个文件 708 条过；nb-ui 与 neuro-book 的类型检查过；Lab 夹具挂载测试 11 条、架构与 SDK 测试 28 条过；nb-agent-ui 288 条过；`governance:check` 无失败。
- 真实浏览器（开发服务）：折叠卡片展开 32px 到 63px 平滑过渡、箭头转 90 度、收起回 32px；窄框错误行高度 190px 到 222px 过渡、清空后收回；ListRow 点右列命中主区按钮、点操作命中操作按钮；无 pageerror 与控制台报错。
- e2e（受影响的几条）：agent-conversation 的 eval 卡片（卡片外露出子调用行）、canon-write 的 eval 卡片、lab-nb-ui 的 Tabs 内嵌焦点线、Field 出错排版与小号标签、inline 输入框、flush 窗口共 7 条过。
- 批量实现审查（一位 Sonnet）：`evidences/impl-review-batch-t24-t33.txt`，处理见 `evidences/impl-review-batch-t24-t33-triage.txt`。

## 下一步

无。
