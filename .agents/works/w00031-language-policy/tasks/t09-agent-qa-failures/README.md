---
schema: nbook.task/v2
taskId: t09-agent-qa-failures
status: active
updated: 2026-12-19
---

# Agent 与问答的失败投影

## 目标与范围

nb-story 领域工具给 `details.code`；问答回放按 `code`、`kind` 取文案；nb-agent-ui 的工具失败文案由宿主按码提供；`problems()` 接诊断（t03 计划矩阵 M5、M11、M13）。做法与“不做”见 [plan.md](plan.md)。

合同：[`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md) 的“失败的工具调用”，[`agent/builtin-tools.md`](../../../../../docs/specs/agent/builtin-tools.md) 的失败，[`story/qa.md`](../../../../../docs/specs/story/qa.md) 的工具结果与记录，[`story/viewer.md`](../../../../../docs/specs/story/viewer.md) 的问答页，[`ui/agent-conversation-view.md`](../../../../../docs/specs/ui/agent-conversation-view.md) 的 `ToolCallView`。

## 当前状态

实现、Spec 与变更记录已写完，审查意见已处理，在重跑类型检查、单测与 e2e。

## 审查

一轮，8 条，改了 4 条。一条是真缺陷：内核给中止后没收尾的调用写的是“结果未知”加 `aborted`，码表只看码，写成了“已取消”；现在宿主拿得到调用的状态，结果未知一律写要先核对。另外补上文件工具与内核共有的码、缺的测试，计划里“网页按码取文字”的说法改准。

不改的：

- 切到别的会话再切回来，同一条认不出的事件会再记一次诊断：合同只保证同一个打开的会话里不重复。
- `invalid-request` 说成“Agent 给的参数不合要求”：服务商退回请求时略偏，影响很小。
- 一问没有存下来时，`nbstory ask --json` 的 `notSaved.message` 仍是中文：记进“待确认”。
- Spec 里输出 77、78 排在 70 之前：编号没有重复，不为顺序挪动。

## 待确认

- 领域自己的失败码（一百多个）没有给用户的一句，工具详情里只有写给模型看的原文，英文界面里也是中文。
- 一问没有存下来时的原因（`notSaved.message`）仍是中文，归 t04。

## 下一步

2026-12-19 因额度暂停，代码先提交，**类型检查、单测与 e2e 还没看到完整结果**。审查修正之后已看到通过的：nb-agent-ui 全套；nb-story 的 `problems`、`web/qa`；应用包的 `tool-failure-text`、`session-host`。nb-agent-ui、nb-story、cosmos 的类型检查是修正之前通过的。

暂停时仍在本机排队或运行，日志都在 `/tmp/w31/t09/`：

- 类型检查：`tc-nb-agent-ui.log`、`tc-nb-story.log`、`tc-cosmos.log`、`tc-app.log`。
- 单测（脚本 `unit.sh`）：`unit-agentui-bun.log`、`unit-agentui-vitest.log`、`unit-story.log`、`unit-app-bun.log`、`unit-app-vitest.log`。
- 单测全过后自动接 e2e（脚本 `e2e.sh`）：`e2e-story.log`（nb-story 的 `qa`）、`e2e-app.log`（`agent-conversation`、`agent-subagents`、`lab-agent-ui`）。单测没过时不会跑 e2e。

续跑：

1. 看上面各日志（先核对修改时间晚于 18:30，早的是修正之前那一轮），修失败项，只重跑失败过的；把结果写成“验证”一节，`status` 改 `done`，Work README 的任务表标完成，提交。
2. 做 [t06](../t06-editor-files-failures/README.md)：代码在临时检出 `w31-t06-scratch` 的分支 `notnotype/w31-t06-scratch` 上，那里的 README 是最新的。验证通过后挑回本分支。本工作区里未跟踪的 `t06-editor-files-failures/plan.md` 是旧副本，挑之前先删。
3. 合并最新 master（暂停前预演没有冲突），跑分支整体检查。
4. 自己的任务都停下、负载低时单独补跑 t10 的长列表用例：`cd packages/nb-story && bun ../../scripts/cli/heavy.ts --label w31-t10-long-list -- bun run test:e2e viewer.e2e.ts -g "长列表" --repeat-each 3`。
5. 删掉自己建的临时检出 `w31-baseline`（合并基点 `ae3ee3c2e` 的对照，已构建）与 `w31-t06-scratch`，停掉自己的后台进程，发 `worker_done`，汇报各 Task 的“待确认”。
