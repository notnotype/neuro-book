---
schema: nbook.task/v2
taskId: t02-markdown-core-extract
status: active
updated: 2026-12-07
---

# 抽出零前端依赖的 nb-markdown-core 方言词法与计字包

## 目标与范围

按 ADR 0066 将纯 TS 的 NeuroBook Markdown 方言词法、批注识别与写作字数统计抽入零 Vue/Tiptap 依赖的 @notnotype/nb-markdown-core，供桌面端、nb-canon 与小说站共用真相源

合同：行为合同未变（纯内部抽包共享，不改变 [`workspace.markdown-dialect`](../../../../../docs/specs/workspace/markdown-dialect.md) 与 [`workbench.editor`](../../../../../docs/specs/workbench/editor.md) 输出 27 的字数与语法口径）；依据 [ADR 0066](../../../../../docs/adr/0066-official-site-novels-content-and-comment-model.md) 决策 4。

## 当前状态

2026-12-07 已激活（`active`，实现 worktree `.worktree/w00059-site-novels`，分支 `feat/w00059-site-novels`），切片 1–3 实现与本地验证已全部完成，正在等待后台独立实现审查：

- 设计审查：第一轮整体视角设计审查已完成（Claude Sonnet，[`evidences/design-review-holistic-sonnet.txt`](evidences/design-review-holistic-sonnet.txt)；两路细节审查 `claude -p --model sonnet` 与 `omp -p --model @review` 均在 300s 截停未产出正文），7 条已核实意见已吸收进 [`plan.md`](plan.md)（master 提交 `185cc5dea`）。
- 实现提交（`feat/w00059-site-novels`）：
  1. `65fc5ee4e` `feat(nb-markdown-core): extract pure-TS markdown lexing, dialects, and word-count package` — 新建零前端依赖包 `@notnotype/nb-markdown-core@0.1.0`（仅 `.` 与 `./marked` 两入口），锁定 `BUILTIN_DIALECT_TABLE.fingerprint === "b18aaf7b"`，补齐边界、方言/批注保密边界与字数测试，注册 workspace 与刷新 `bun.lock`。
  2. `158fb9d92` `refactor(markdown): migrate nb-markdown, nb-canon, and neuro-book to @notnotype/nb-markdown-core` — 迁移三消费方并保留 `nb-markdown` 原有公开再导出，删除 8 个重复文件，移除 `nb-markdown` 冗余直连依赖 `marked-cjk-friendly`，新增 `defaultMarkdownLexing()` 与编辑器内置（去 `sticker`）全语料 JSON 对照测试。
  3. `fb22e8483` `chore(release): register @notnotype/nb-markdown-core in release list and docs` — 加入 `RELEASE_PACKAGES`（10 → 11），更新 `markdown-dialect`/`markdown-syntaxes`/`editor` Spec 实现合同与证据链接、更新 `monorepo-boundaries`、`releasing`、`README`/`README.en`（13 → 14）、`nb-markdown/{AGENTS,README}.md` 及 `write.ts` 注释。
- 已跑验证：
  - `packages/nb-markdown-core`：`typecheck` 通过；`test` 20 pass / 0 fail。
  - `packages/nb-markdown`：`typecheck`（含 `vue-tsc`）通过（切片 3 改注释后已重跑）；`test` 377 Bun + 385 Vitest pass；删冗余依赖后重跑 `boundary.test.ts`、`lexing.test.ts` 21 pass / 0 fail。
  - `packages/nb-canon`：`typecheck` 通过；`test` 1006 pass / 0 fail。
  - `packages/neuro-book`：`typecheck` 通过；定向 `test`（`architecture`、`word-count`、`status-items`、`stats-tracker`）43 pass / 0 fail。
  - 根发布与文档：`bun run release:check` 通过（11 包拓扑顺序 `nb-markdown-core` 在 `nb-markdown` 前）；`bun test scripts/release/{packages,prepare,release-plan,publish}.test.ts` 55 pass / 0 fail；`bun run docs:check` 0 failure / 0 warning；`bun run governance:check` 0 failure / 0 warning。
  - 打包清单：`bun pm pack --dry-run` 核对 `nb-markdown-core-0.1.0.tgz`（15 文件 / 138.15 KB）与 `nb-markdown-0.3.0.tgz`（101 文件 / 0.87 MB），均不含 `*.test.ts`、`AGENTS.md`、`tsconfig.json`。
- 未运行项：`prox bun run release:smoke`（涉及全套产物构建与外部 registry 安装，且本次不发 npm 包）；Playwright e2e（按 `plan.md` 纯内部 TS 抽包无 DOM/交互改动）。
- 后台实现审查：已启动独立实现审查（`990d7bef9..fb22e8483`），待完成后逐条核实再关闭 `t02`。

## 下一步

核实 `t02` 后台实现审查结论并处理确认问题后将 `t02` 置为 `done`；期间并行推进 `t03` 计划、实现与验证。
