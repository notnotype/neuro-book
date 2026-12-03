---
schema: nbook.task/v2
taskId: t32-project-address-names
status: done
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

- 2026-12-03 实施：planned Spec `56b679b58`；切片 1、2（服务端，Opus coder）`0302a3a76`、`91ff5db6d`、`d6f7c05a3`，[报告](evidences/impl-back-report.txt)；切片 3（浏览器，Opus coder）`4df70ab6a`、`92e9dce00`，真实页面探针确认改前点不开、改后打得开，[报告](evidences/impl-web-report.txt)。实现审查（服务端、浏览器各一位 Sonnet：建议 6；重要 1、建议 2），[处理表](evidences/impl-review-disposition.txt)，修正 `4ac7b9729`、`5f60f9e39`，Spec 随改。合入前验证（`df3491d9e`）：`test:affected --since master`、docs、governance、构建、`projects.e2e.ts` 与 `agent-conversation.e2e.ts` 41 条全过；快进合入 master `bb1b83ac1`。

- 2026-12-03 晋升：逐句核对（Opus，[报告](evidences/promotion-check.txt)）没实现 0、字面不符 2、实现了没测试 5；补测 `13854942f`、`1bae8548d`（[报告](evidences/promotion-tests.txt)）；去标记 `33bcb5adb`。核对说“没路径时编辑器不提示”不成立：`openAddress` 对 `projects://` 打不开时弹警告，原句保留。

## 已知与后续

- 消息里 `project://`（以及按它打开的 `projects://<本窗口作品>/…`）链接的路径带 `#L3`、`?x` 或百分号编码时，编辑器按字面文件名打开，打不开对应的文件（原有缺口，Spec 已写为已知限制）。要修得先定 `#` 算不算文件名的一部分、旧改动标签里的原始文件名不能盲解码。
- 失败文字里夹带的文件片段会被一起换写（host-kit 输出 14 的已知限制）。
- 审批比对的短名与 id 写法：[t33](../t33-project-short-name-approval/README.md)。

## 下一步

无。
