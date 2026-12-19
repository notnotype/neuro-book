# t09 实施计划：Agent 与问答的失败投影

## Context

t03 计划矩阵 M5、M11、M13 与 `problems()`。2026-12-19 重核现状：

- 内核的工具结果事件带 `data.code` 与 `data.details`，写进会话日志，回放时都在。`kernel-transcript.ts` 只用了 `details`，`code` 没有交给界面。工具失败时，详情第一行是给模型看的整段结果文字（`call.error`），英文界面里也是中文。
- nb-story 的问答工具失败只有文字，没有码：查询失败的码、`read` 超出章数上限的 `chapter_limit` 都只写在文字里。网页的 `readRefused` 按“没有读：”开头判断，`chaptersPhrase` 靠它排除没读的章。
- 问答记录里一轮失败的 `error` 有 `code`、`kind`、`message`，`message` 是中文句子。会话日志读不成时，网页直接显示 `message`；`nbstory ask --json` 失败一轮的 `message` 也取自它。
- `problems()` 只有测试在用：会话里有认不出的事件时，用户与诊断日志都看不到。

## 决定

1. **工具调用带失败码**：`ToolCallView` 加可选的 `code`（失败时内核写的 `data.code`，没有时取 `details.code`）与 `failure`（宿主按码写好的一句）。适配器加选项 `toolFailureTextOf({tool, code, status, details})`；带状态是因为同一个 `aborted` 在没有执行时是已取消，在没收尾时是结果未知，做法同已有的 `approvalTextOf`；交回 `undefined` 时不带。共用包不认识领域码，也不拼键。
2. **详情怎么画**：有 `failure` 时第一行是这一句，下面照旧是工具的原文；没有时与现在一样。原文是给模型看的，本来就在展开后的详情里，不另加一层“详情”。
3. **NeuroBook 的码表**：放在 `plugins/agent/web/tool-failure-text.ts`，键在 `nbook.agent` 的目录里。只收各工具共有、用户看得懂的码（找不到、冲突、参数不合规、没有权限、超时、已取消等）。领域自己的码由登记那张卡片的插件写摘要，没有登记的不显示这一句，只有原文。
4. **nb-story 的问答工具**：失败与“到了章数上限”都给 `details.code`；上限仍是正常的拒绝，`status` 不变。工具原文本来就按 `CODE_TEXT` 写，网页不再另写一句，只按码认出章数上限。旧日志没有 `details.code` 时保留按前缀判断，前缀集中成一处常量，写明只为旧日志。
5. **问答记录**：新写的 `message` 改成英文诊断；形状不变，旧记录照读。网页与终端按 `code`、`kind` 取文字，原文作为次要的一行。`ask --json` 的 `message` 随之是英文。
6. **`problems()` 接诊断**：保留接口，NeuroBook 的会话宿主在每次应用之后把新出现的记一条诊断，原因改成英文。不给用户界面：用户做不了什么，而且多半是日志来自更新的版本。

## 不做

- 给模型看的工具结果文字不改（总则 7）。
- 内核与工具的英文诊断、`nb-harness` 里别的中文抛错：t04。
- 给每个领域码都写一句：领域码有一百多个，多数只有模型用得上；原文已经在详情里。

## 持久载体

| 载体 | 处理 |
|---|---|
| NeuroBook 会话日志 | 不变；旧日志的失败没有码时只显示原文 |
| nb-story 会话日志 | 工具结果多了 `details.code`；旧日志按前缀判断章数上限 |
| nb-story 问答记录 | 形状不变，`message` 的语言变了；旧记录的中文 `message` 只作为原文显示 |

## 验收映射

| 行为 | 覆盖 |
|---|---|
| 失败的调用带 `code` 与宿主写的那一句；`details.code` 与 `data.code` 都认；宿主不写时没有 | `nb-agent-ui/src/kernel-transcript.test.ts` |
| 详情先写那一句，再写原文 | nb-agent-ui 的组件测试 |
| 码表里的每个码两种语言都有文字，不认识的码不写 | `plugins/agent/web/tool-failure-text.test.ts` |
| 查询失败、章数上限、交卷被退回都给 `details.code`，文字不变 | `nb-story/src/qa/engine.test.ts`、`tools.test.ts` |
| 新旧日志里的章数上限都认得出，不计入已读的章 | `nb-story/src/web/qa/tools.test.ts` |
| 只剩记录时按码与归类显示失败，旧记录照样能读 | `nb-story/src/web/qa/record-messages.test.ts` |
| 认不出的事件记一条诊断，同一条不重复记 | `plugins/agent` 的会话宿主测试 |

## Spec

`agent/conversation.md`（工具详情、适配器）、`agent/builtin-tools.md`（失败）、`story/qa.md`（工具结果、记录的 `message`）、`story/viewer.md`（问答页的失败）。
