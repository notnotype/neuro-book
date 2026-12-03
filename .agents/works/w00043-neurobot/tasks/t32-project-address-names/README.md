---
schema: nbook.task/v2
taskId: t32-project-address-names
status: in-progress
updated: 2026-12-03
---

# Agent 看到的作品地址不用项目 id；中文目录的短名

## 目标与范围

开发者 2026-12-03 指出 projects://<短名>/ 常是一串 hash：工具结果把 project:// 展开成 projects://<项目 id>/…（开发状态会话里 96 次引用全是 UUID），中文目录名的短名一律是 project、project-2

现状（主会话 2026-12-03 查）：短名是目录名转小写、非 `[a-z0-9-]` 换成 `-`，中文目录名一律是 `project`、`project-2`（[`runtime/projects.md`](../../../../../docs/specs/runtime/projects.md) 输出 1）；`projects://` 的根列出时用短名（`files/backend/projects-scheme.ts`），但 `glob`、`read` 列 `project://` 时交回的是展开后的全局地址 `projects://<项目 id>/…`，开发状态会话里 96 次 `projects://` 引用全是 UUID；规划者逐条分类：出现在工具结果（含 eval 里的嵌套结果）与助手回复的链接里，工具参数里一次没用过 UUID（参数都写 `project://`）。害处是每个地址多约 38 个字符、回复给用户的是 UUID 链接（很可能点不开，待核）。

合同：预计改 [`agent/builtin-tools.md`](../../../../../docs/specs/agent/builtin-tools.md) 或 [`agent/resources.md`](../../../../../docs/specs/agent/resources.md)（工具结果里地址的写法）、[`runtime/projects.md`](../../../../../docs/specs/runtime/projects.md)（短名的生成）、[`workspace/resources.md`](../../../../../docs/specs/workspace/resources.md)。

## 决定

1. 开发者 2026-12-03 答[待定问题](questions.txt)：中文目录的短名保留汉字（问题 2 选 A）；审批比对时本书的短名与 id 写法不一致的缺口另开 [t33](../t33-project-short-name-approval/README.md)（问题 4）。
2. 其余按推荐、开发者没另说：本书在工具结果与回复里写 `project://`，别的书照模型写的原样（问题 1）；已登记项目的短名不重算，要新短名就移出书架再加回（问题 3）；消息里 `projects://<本窗口的作品>/…` 的链接按 `project://` 打开，别的书提示属于另一部作品（问题 5）。

3. 主会话 2026-12-03 接受第 3 稿对决定 2 中问题 5 措辞的调整：引用认不出时提示“这个文件不在当前打开的作品里。”，不说“属于另一部作品”（浏览器不查登记表，分不出那部作品还在不在）；窗口没绑作品时提示“这条链接指向作品里的文件，先打开那部作品。”

## 当前状态

2026-12-03 经 nbdev 新建，现状已查；[计划](plan.md)初稿与[待定问题](questions.txt)（Opus 规划）已写、已答；计划第 2 稿后设计审查（服务端、浏览器各一位 Sonnet，15 条全部成立，[处理表](evidences/design-review-disposition.txt)），第 3 稿已按处理改好。

## 下一步

1. planned Spec 已写（`56b679b58`）。切片 1、2（服务端，Opus coder，`.worktree/w00043-t32`，分支 `w00043-t32/addresses`）与切片 3（浏览器，Opus coder，`.worktree/w00043-t32-web`，分支 `w00043-t32/web`）在做；交回后审 diff、自跑验证，并成一个 Work 分支，实现审查（服务端 Sonnet、浏览器 Sonnet），合入。
