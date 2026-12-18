---
schema: nbook.task/v2
taskId: t01-migrate
status: done
updated: 2026-12-18
---

# 迁新内核与问答日志迁移

## 目标与范围

nb-story 与 nb-agent-ui 的旧适配器改用 nb-harness 新内核，升级书库里的旧问答日志，然后 `nb-session`、`nb-profile` 停更。

来源：[w00032 t31](../../../w00032-agent-integration/tasks/t31-nb-story-new-kernel/README.md)（2026-11-07 建，2026-11-16 开发者定移出 w00032、单独成 Work）；最初是 w00032 [t02](../../../w00032-agent-integration/tasks/t02-harness-baseline/README.md) 决定 1、2 与 [t03](../../../w00032-agent-integration/tasks/t03-session-model/README.md) 决定 6 的剩余项。

合同：[`story/qa.md`](../../../../../docs/specs/story/qa.md)、[`harness/session.md`](../../../../../docs/specs/harness/session.md)（迁移脚本）；`agent/harness.md` 的独有条目并入 `harness/*` 后删除（w00032 t20“下一步”）。开工时再核对。

## 要做的事

- nb-story 改依赖 `nb-harness` 的新内核：w00032 t20 的实现深入审查里试迁过一次问答，开工时先看[它的证据](../../../w00032-agent-integration/tasks/t20-hooks/evidences/)里的结论。
- 迁移脚本：把 nb-session 线性格式的问答日志升到当前格式；放在哪个包、怎么调用，写计划时定。做法参照旧应用的 `migrate-agent-sessions-v2`。
- nb-agent-ui 去掉旧适配器与对 `nb-profile`、`nb-session` 的依赖（[`agent/conversation.md`](../../../../../docs/specs/agent/conversation.md)“nb-story 迁移之前旧适配器留着”）。
- `nb-session`、`nb-profile` 停更。npm 上标 deprecated 与发新版本都是远端写入，到时单独请授权。
- 删 nb-harness 旧的 `src/tools/`（[w00032 t32](../../../w00032-agent-integration/tasks/t32-harness-backfill/README.md) 定：宿主套件 `src/kit/tools/` 是唯一维护的实现，旧的不合并、不改）：根入口导出的 `registerBuiltinTools`、`createReadTool`、`createEditTool` 随之删去，属于已发布包的公开合同变更，发版说明要写；用到它们的只有 nb-agent-ui 的契约测试与 nb-harness 自己的旧测试（含 `tests/acceptance.test.ts`）。

## 当前状态

2026-12-18 开发者已追认决定 1–6 并批准快进合入本地 master（npm 弃用与发版、Lab 回放 fixture `--check` 与位置提醒卡片 `display.text` 留作后续）。已完成合入最新本地 `master`（合并提交 `ae08c7001`，解完 `docs/specs/story/viewer.md` 与 `packages/nb-story/CHANGELOG.md` 2 处文档冲突，完整保留 `w00061` 与 `w00047` 双方改动）与合并后门禁复验，待在主工作区 `git merge --ff-only` 落入本地 `master`（未 push）。执行位置：`.worktree/w00047-t01-migrate`，分支 `refactor/w00047-t01-migrate`（原分支头 `ea2fd8165`，合入 `master` `71758caaf` 后合并提交 `ae08c7001`）。

- 计划：[`plan.md`](plan.md) 第二稿；Opus 计划审查 r1 25 条全部采纳，见 [`evidences/plan-review-r1-disposition.md`](evidences/plan-review-r1-disposition.md)。
- 切片全部完成：0 旧日志样本、1 新符号、2a 引擎与服务、2b 网页、3 迁移器与 `nbstory qa migrate`、4 nb-agent-ui 删旧适配器与 Lab 回放改内核、5 nb-harness 删旧运行时、6 Spec 与文档。
- 实现审查 r1（Opus，[`evidences/impl-review-r1-opus.txt`](evidences/impl-review-r1-opus.txt)）：阻断 0、重要 4、建议 4；重要 4 条与建议中的 5（后两小条）、6 已改并补测试与变异检查；建议 5 第一小条（迁移与 `qa rm` 赛跑留孤儿备份）只写成注释里的已知限制；建议 8（Lab 回放 fixture 的 `--check` 未接进 CI）未做。
- 合并前验证（原分支头 `ea2fd8165`）：nb-story `bun test` 806 pass/0 fail（负载高，加了 `--timeout 60000`；master 基线 5 秒默认超时有 8 条负载相关失败）、typecheck 五段全 0；nb-agent-ui `bun run test` 全过（bun 394 + vitest 337）、typecheck 0；nb-harness `bun test` 1270 pass/0 fail、typecheck 0；nb-models、cosmos（bun 107 + vitest 23，typecheck 0）、`scripts/release`、neuro-book `src/plugins/lab` 测试全过、neuro-book typecheck 0；nb-story `e2e/qa.e2e.ts` 14 passed；neuro-book `lab-agent-ui.e2e.ts` 内核日志回放用例通过（第一次冷启动时 Lab 15 秒没就绪，重跑通过）；`governance:check`、`docs:check` 退出 0。
- 合并后复验（合并提交 `ae08c7001`，同步 `bun install --frozen-lockfile` 后串行执行）：
  - `packages/nb-story` 五段 typecheck 全 0；
  - `packages/nb-story` `bun test --timeout 60000`：全量 806 条中首次 803 pass / 3 fail（高负载下 `src/server/qa.test.ts` 1 条启动超时、`TERM=dumb` 环境下 `src/cli/config.test.ts` 2 条退格交互超时），单独重跑 `src/server/qa.test.ts` 27/27 pass，以 `TERM=xterm-256color` 重跑 `src/cli/config.test.ts` 22/22 pass（合计 806/806 确认通过）；
  - `packages/nb-story` `build:web` + `e2e/qa.e2e.ts`：14 passed（合并 `w00061` 后 14/14 全绿）；
  - `packages/nb-agent-ui` typecheck 0、`packages/nb-harness` typecheck 0、`packages/neuro-book` 三段 typecheck 0（清理合并前旧 `.tsbuildinfo` 缓存并以 `NODE_OPTIONS="--max-old-space-size=6144"` 跑通）；
  - `bun run docs:check` 退出 0（0 failures / 0 warnings）；`bun run governance:check --since master` 退出 0（0 failures，4 条既有范围警告）；补充运行 `bun run docs:check --since master` 报出 1 条 `master` 既有基线失败（`docs/specs/runtime/account-login.md`，属 `w00070`、本分支未触碰）。
- 未验证：`test:llm`（本机没有 DeepSeek 凭据，没跑）；没有对真实模型跑 `nbstory ask`；`nbstory serve` 页面里位置提醒的展开卡片没有人工看过（提醒原文带 `<system-reminder>` 外壳，Profile 的 `display` 目前只有 `label`，可能显示标签文字）。
- 已追认决定（计划“决定”1–6）：旧运行时整套删除、`kernel/` 不上移；`story.qa` 版本 5，升级后既有对话（含迁移过来的）全部只能查看；日志存内核格式 1 单文件；迁移命令缺省只报告、`--apply` 才写、备份在 `qa/legacy-logs/`；发布清单不动（nb-session、nb-profile 仍在发布清单里，待授权远端弃用后移出）。

## 下一步

- 主工作区执行 `git merge --ff-only` 合入本地 `master`（未 push）。
- 后续工作（另行立项或授权）：Lab 回放 fixture 的 `--check` 接入 CI、位置提醒卡片的展示文字（`display.text`）、npm 对 nb-session 与 nb-profile 的弃用、发版与发布清单移出。
