---
schema: nbook.task/v2
taskId: t10-story-web-cli-failures
status: active
updated: 2026-12-19
---

# nb-story 网页与两个命令行的失败投影

## 目标与范围

StoryCallError 按码取单语中文表；nbstory 与 nbook 的 --json 里 code 稳定、message 改英文诊断（t03 计划矩阵 M9 与 README 决定 2）

合同：[`story/cli-skill.md`](../../../../../docs/specs/story/cli-skill.md) 的输出、[`story/queries.md`](../../../../../docs/specs/story/queries.md) 的 HTTP 错误体、[`story/viewer.md`](../../../../../docs/specs/story/viewer.md) 的失败呈现、[`runtime/cli.md`](../../../../../docs/specs/runtime/cli.md) 的输出（最后一份还没改）。

## 当前状态

2026-12-19 进行中，计划见 [plan.md](plan.md)。代码与 Spec 改动都在工作区、没有提交：改完后的类型检查还没过一遍，nbook 的测试还断言旧的中文 message。

已写完：

- nb-story：失败改成“码、问题名、参数”，中英文集中在 `packages/nb-story/src/contract/problems.ts`；命令行经 `src/cli/failure.ts` 统一输出，网页显示 `StoryCallError.text`；相关测试改为断言码与问题名。
- nbook：`packages/neuro-book/src/cli/` 的失败都给中英两份，终端显示中文，`--json` 的 `message` 是英文。
- Spec：`cli-skill.md`、`queries.md`、`viewer.md` 的新句子标了 planned。

检查：`problems.test.ts` 6 条、`config.test.ts` 与 `qa-records.test.ts` 44 条通过；`src/cli` 首轮 11 条失败，2 条是旧断言、已改，9 条是高负载超时，其中 config 还有 1 条没在低负载下重跑确认。`cli.test.ts`、`qa/engine.test.ts`、`src/ingest`、`src/migrate`、`src/server` 这一组 303 条里 301 条通过、2 条失败，都在断言旧的字符串字段，还没改：`src/server/ingest.test.ts:181`（停下原因）与 `src/server/qa.test.ts:467`（`config.get` 的 `problem` 现在是失败对象）。

## 下一步

1. 改上面两条旧断言并重跑，再重跑超时的 config 用例。
2. 改 nbook 测试里断言中文 message 的地方：`src/cli/` 的 `cli.test.ts`、`external.test.ts`、`service.test.ts`、`instance.test.ts`；核对 `neuro-book-test-support/src/skill-install-cases.ts` 的共用场景。
3. 改 `runtime/cli.md` 的输出一节；看 `story/ingest.md` 要不要补停下原因的新字段；两个包的 CHANGELOG 加条目。
4. 还没跑：nb-story 与应用包的类型检查、nbook 命令行测试、nb-story 的 `build:web` 与 e2e、`governance:check`、`docs:check`。
5. 一轮审查，处理发现，然后提交。

## 待确认

- nb-story 结果数据里的原因串（问答记录损坏、日志读不成、能否续问）与迁移报告仍是中文；`ConfigEditError` 这类用法错误只写标准错误，只有中文。
- nbook 需要确认时，`--json` 的 `message` 不再带预览全文，预览在 `preview` 字段。
- 插件平台交来的 `detail` 仍是中文，归 t08。
- `bad-records` 的 issues 是给模型看的中文，原样带着。
