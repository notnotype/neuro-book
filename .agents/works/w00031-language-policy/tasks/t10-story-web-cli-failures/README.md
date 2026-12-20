---
schema: nbook.task/v2
taskId: t10-story-web-cli-failures
status: done
updated: 2026-12-19
---

# nb-story 网页与两个命令行的失败投影

## 目标与范围

StoryCallError 按码取单语中文表；nbstory 与 nbook 的 --json 里 code 稳定、message 改英文诊断（t03 计划矩阵 M9 与 README 决定 2）

合同：[`story/cli-skill.md`](../../../../../docs/specs/story/cli-skill.md) 的输出、[`story/queries.md`](../../../../../docs/specs/story/queries.md) 的 HTTP 错误体、[`story/viewer.md`](../../../../../docs/specs/story/viewer.md) 的失败呈现、[`story/ingest.md`](../../../../../docs/specs/story/ingest.md) 与 [`story/qa.md`](../../../../../docs/specs/story/qa.md) 里结果带的失败、[`runtime/cli.md`](../../../../../docs/specs/runtime/cli.md) 的输出。

## 当前状态

2026-12-19 完成，计划见 [plan.md](plan.md)。

- nb-story：失败改成“码、问题名、参数”，中英文集中在 `packages/nb-story/src/contract/problems.ts`。命令行给人看的说明与网页是中文，`--json` 与 HTTP 的 `message` 是英文；HTTP 另带 `problem` 与 `params`。给问答模型的失败文字逐字不变。
- nbook：各命令的失败都给中英两份，终端显示中文，`--json` 的 `message` 是英文。
- 早先写下的抽取状态没有问题名，停下原因照原来的中文显示，不按文字猜码。

审查（Sonnet，一轮）报 12 条：改了 9 条，其中两处是网页导入页与搜索框漏改、仍显示英文。没改的 3 条：

- `kind` 取值恰好是 `constructor` 这类名字时拼出怪字：数据只来自本程序自己写的文件，不处理。
- 页面与服务版本错位时显示“原因不明（undefined）”：两者同一个包发布，不处理。
- `ask --json` 失败一轮的 `message` 仍是中文：它取自问答记录，归 t09。

## 验证

- 类型检查：nb-story 五段、应用包三段都通过。
- nb-story 单测：`src/cli`、`src/qa`、`src/ingest`、`src/migrate`、`src/server` 303 条，2 条仍按旧字符串断言（`ingest.test.ts`、`qa.test.ts`），改成断言码之后通过；审查修改后重跑 `src/contract`、`ingest/model`、`qa/config`、`src/web` 183 条通过。
- `nbook` 单测：`src/cli` 166 条，2 条旧断言改后通过。
- nb-story e2e（`viewer`、`qa`、`ingest`）：45 条里 44 条通过。`viewer.e2e.ts:276`“第 100 章的记录 1 秒内出首屏”没过，用了 1065 毫秒；单独重跑 3 遍，2 遍通过、1 遍 6119 毫秒。当时机器负载在 140 到 190 之间，本 Task 只改了这个页面取失败文字的写法，判断是负载造成。2026-12-19 合并 master 之后在负载 4.8 时单独连跑 3 遍，全过。
- `governance:check`：本 Task 没有失败项。`docs:check` 的失败都在 `docs/specs/onboarding/first-run.md` 与 `docs/specs/runtime/account-login.md`，开分支时就有。

## 待确认

- nb-story 结果数据里的原因串（问答记录损坏、日志读不成、能否续问）与迁移报告仍是中文；`ConfigEditError` 这类用法错误只写标准错误，只有中文。
- nbook 需要确认时，`--json` 的 `message` 不再带预览全文，预览在 `preview` 字段。
- 插件平台与作品登记表交来的 `detail` 仍是中文，`nbook … --json` 会原样带出：登记表的归 t08，插件平台的属于 t04（开发诊断改英文）。
- `bad-records` 的 issues 是给模型看的中文，原样带着。
