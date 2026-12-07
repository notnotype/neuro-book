---
schema: nbook.task/v2
taskId: t34-cross-project-tools
status: in-progress
updated: 2026-12-07
---

# 跨作品与绑作品的 Agent 都能用作品相关的工具

## 目标与范围

开发者 2026-12-07 指出 bot 的主对话不绑作品，用不了 canon 等设定工具（它们按会话头里不可改的作品找世界，没有作品回 no-project）；定方向 A：这类工具多一个可选参数“哪本书”（短名或 id），不写按会话所属的书；其它绑作品的工具（plot、page-agent、tasks 等，待盘点）也照改；务必让跨作品 Agent（不能写 project://、能写 projects://）与绑作品 Agent 都能用，两种 Agent 的提示词按情况调整

合同：预计改 [`canon/agent-tools.md`](../../../../../docs/specs/canon/agent-tools.md)（输出 1、新增输出 27、28、失败码、验收）、[`agent/permissions.md`](../../../../../docs/specs/agent/permissions.md) 输出 8 的已知限制、[`bots/main-conversation.md`](../../../../../docs/specs/bots/main-conversation.md) 一句链接。

## 决定

1. 开发者 2026-12-07：设定工具走方案 A（可选参数“哪本书”，不写按会话所属的书）；其他绑作品的工具也改造；跨作品 Agent（没有 `project://`、能用 `projects://`）与绑作品 Agent 都能用工具，两种提示词按情况调整。
2. 规划者盘点（[计划](plan.md)）：真正依赖会话所属作品的 Agent 工具只有设定（canon）一族：四个工具与 eval 的 `canon` 对象六个方法；文件类内置工具靠地址指明书，本来就能用 `projects://<短名或 id>/…`；page-agent 在 bot 与后台会话里没有；plot 在 master 上没有 Agent 工具；子代理沿用父会话的作品。所以本 Task 的“其他这类工具”落在 w00039 t48（情节统一）新增的方法上：它们必须走同一个取书函数。
3. 主会话 2026-12-07 按[待定问题](questions.txt)的推荐定（待确认默认追认）：只给 canon 一族加参数，spawn 不加；参数只认短名与 id，写错时失败文字列出已登记短名；审批不比写本书更严、不读目标书的规则文件，缺口记已知限制；版本串跨书串用只标作品名；提示词的参数说明放工具声明与 `docs://agent/addresses.md`，星璃无书时的 `role` 加一句，写作助手不动；t34 先于 t48 的新方法合入，星璃那一句交 t31 写；t33 与 t34 无冲突。

## 当前状态

2026-12-07 经 nbdev 新建，尚未开工。

- 2026-12-07 第 1 片（Sonnet，`61f404ef8`，分支 `w00043-t34/books`，[报告](evidences/s1-probe-report.txt)）：没有作品的会话经 `projects://<短名或 id>/…` 用 `read`、`glob`、`grep`、`edit`、`write`、`shell`，全都通，无产品缺陷；探针用例已加进 `builtin-tools-project.test.ts`。要写进跨作品 Agent 提示词的三点：`glob` 的范围只能用 `path` 给（写进 `pattern` 只回“没有匹配”）、没有主项目时 `grep` 不给 `path` 只搜会话目录、没有主项目时 `shell` 的工作目录是会话目录且没有 `$NBOOK_PROJECT`。

## 下一步

1. 计划第 2 稿已按设计审查改好（[处理表](evidences/design-review-disposition.txt)）；写 planned Spec，派 coder（Sonnet high）做第 2–6 片。Spec 要等 t48 提交 `canon/agent-tools.md` 之后再写。
2. 与 w00039 t48（情节统一）协调：t48 计划往 `canon` 对象加的新方法要走同一个取书函数；`docs/specs/canon/agent-tools.md` 在主工作区有 t48 那边的未提交改动，写 Spec 前先看它是否已提交。
