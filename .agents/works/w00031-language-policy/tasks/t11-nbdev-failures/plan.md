# t11 实施计划：nbdev 的失败投影

## Context

矩阵 M8：`src/core/text-rules.ts`、`src/core/questions.ts` 的校验函数返回中文句子，命令行、服务端与面板前端直接拼接；`src/web/host/writes.ts` 用 `failure.message.includes(路径)` 决定要不要列出已写入的文件，改文案就改了行为。

依据：Work README 第 10 条（面板其余错误照原文显示，只有共用的校验函数改成返回码加参数）、第 13 条，[t03 计划](../t03-failure-projection/plan.md)总则 1、9、11。nbdev 是开发工具，不进 `docs/specs/`，合同是 `packages/dev-panel/docs/`。

2026-12-19 重核：问题都还在。比计划多出一处使用者 `src/web/host/artifact-bridge.ts`（页面里作答的校验），一并切换。

## 技术选型

无。

## 关键设计

### `src/core/text-rules.ts`、`src/core/questions.ts`

- 校验函数返回 `{code, params?}`，合规时仍是 `null` 或空数组。三个闭合联合：
  - `TextProblem`：`empty`、`multiple_lines`、`control_char`；
  - `AnswerProblem`：`not_an_option`、`nothing_selected`、`duplicate_selection`、`text_missing`、`text_too_long`、`not_boolean`，加上 `TextProblem`；
  - `DefinitionProblem`：沿用现有的 12 个码，`message` 换成 `params`。
- 两份模块仍不依赖 Node（前端直接导入）。

### 新文件 `src/core/problem-text.ts`

- `problemText(problem)`：码加参数到中文。`switch` 覆盖全部码，漏写编译不过。
- 命令行、服务端与面板都在自己的出口调它，只有一张表。t03 计划写的是“各自拼文字”：两边今天都是中文、读者都是开发者，写两张一样的表只会走样；哪一边以后要不同的说法，就在那一边换投影，合同不用动。

### 写接口的 `details`

- `invalid_answer`、`nbdev ask` 的 `invalid_questions`：`details.problems[]` 增加 `params`（前者还增加 `code`），原有的 `reason`、`message` 保留，面板照原文显示。
- `invalid_text` 的 `details.reason` 改为校验函数的码：换行以前也报 `control_char`，现在报 `multiple_lines`。仓库里没有按它分支的代码。

### `src/web/host/writes.ts`

- `commit_failed`、`changed_after_write` 的说明不再写路径，路径一律由 `writtenPaths` 进明细；删掉按文案判断的分支。
- 产物页“关闭”把失败说明写在确认框里、没有明细可放，改成经 `failureNotice` 取说明与明细后拼成一句。
- `reason === failure.message` 的去重保留：它比较同一次回应里的两段原文，只影响显示，不决定行为。

## 持久载体

| 载体 | 处理 |
|---|---|
| 通知记录、`audit.jsonl`、`init.json` | 保持原样：没有一处存校验函数的文字；`code: null` 仍是合法值 |
| 答复与版本文件 | 保持原样：`stale.reason` 是读取时现算的，不落盘 |

## 切片

一片：生产者与全部消费者一起切换。

## 验收映射

| 行为 | 覆盖 |
|---|---|
| 校验函数给出码与参数 | `src/core/text-rules.test.ts`（新）、`src/core/questions.test.ts` |
| 写接口的 `details.problems[]` 带码与参数 | `tests/artifacts-write.test.ts` |
| 已写入的路径由 `writtenPaths` 决定、只列一次 | `tests/web-writes.test.ts` |

## 验证

包的完成门禁：typecheck、相关测试、`build:web`。不做浏览器验收：版面不变，只是路径从句子里移到已有的明细列表。

## 不做

面板其它错误的文案；nbdev 的错误 `message` 改英文（归 t04）。
