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

2026-12-07 切片 1–3 与独立实现审查整改已全部完成，状态置为 `done`（实现 worktree `.worktree/w00059-site-novels`，分支 `feat/w00059-site-novels`；未合入 master、未 push、未发布 npm）。

- 设计审查：第一轮整体视角设计审查已完成（Claude Sonnet，[`evidences/design-review-holistic-sonnet.txt`](evidences/design-review-holistic-sonnet.txt)；两路细节审查 `claude -p --model sonnet` 与 `omp -p --model @review` 均在 300s 截停未产出正文），7 条已核实意见已吸收进 [`plan.md`](plan.md)（master 提交 `185cc5dea`）。
- 实现提交（`feat/w00059-site-novels`）：
  1. `65fc5ee4e` `feat(nb-markdown-core): extract pure-TS markdown lexing, dialects, and word-count package` — 新建零前端依赖包 `@notnotype/nb-markdown-core@0.1.0`（仅 `.` 与 `./marked` 两入口），锁定 `BUILTIN_DIALECT_TABLE.fingerprint === "b18aaf7b"`，注册 workspace 与刷新 `bun.lock`。
  2. `158fb9d92` `refactor(markdown): migrate nb-markdown, nb-canon, and neuro-book to @notnotype/nb-markdown-core` — 迁移三消费方并保留 `nb-markdown` 原有公开再导出，删除 8 个重复文件，移除 `nb-markdown` 冗余直连依赖 `marked-cjk-friendly`。
  3. `fb22e8483` `chore(release): register @notnotype/nb-markdown-core in release list and docs` — 加入 `RELEASE_PACKAGES`（10 → 11），更新 `markdown-dialect`/`markdown-syntaxes`/`editor` Spec 实现合同与证据链接、更新 `monorepo-boundaries`、`releasing`、`README`/`README.en`、`nb-markdown/{AGENTS,README}.md` 及 `write.ts` 注释。
  4. `284decb92` `fix(nb-markdown-core): address t02 implementation review findings` — 处理实现审查全部成立意见（详见下方归类）。
- 实现审查与归类（Claude Sonnet，[`evidences/impl-review-sonnet.txt`](evidences/impl-review-sonnet.txt)；阻断 0、重要 1、建议 8）：
  1. **批注保密边界说明不足（重要）** — **成立，已改**：补全 `link.title`、`def`/`tokens.links`、`image.text`/`link.text`、`table.raw`、跨空行/未闭合/自闭合、`footnoteDef`/数学/代码路径，要求上层发布净化器按白名单逐字段提取、未知单元/字段失败关闭并复扫 `<comment`，在 `dialects.test.ts` 锁定 4 类新样例。
  2. **`onlyColor` / `isColor` 正则回溯（建议，原有问题）** — **成立，已改**：`onlyColor` 改为字符串切分 + `trim`，`NUMBER` 改为无歧义写法 `\\d+(?:\\.\\d*)?`，并补对抗测试（4,000 空格与 40,000 数字 <200ms）。
  3. **过时注释与文档（建议）** — **成立，已改**：更新 `nb-canon/src/grammar/index.ts`、`docs/specs/canon/rendering.md`、`nb-markdown` `escape.ts`/`language.ts` 与根 `AGENTS.md`。
  4. **发布状态与 ADR 引用超前（建议）** — **成立，已改**：`README.md`/`README.en.md` 标明“已发布 13 个，另 1 个待首发”及“待首发”；`releasing.md`/`monorepo-boundaries.md` 区分 ADR 0066（抽包）与 ADR 0029 决策 6（首发待追认）。
  5. **通用 token 名 `align`/`bilingual` 撞名检查（建议）** — **接受取舍**：该命名为设计审查确认的去 TipTap 内部名方案；不在此扩改 `namesOf` 保留名语义，已记入下次 `nb-markdown` 提版说明注意项。
  6. **重复副本（建议）** — **部分已改 / 接受取舍**：`ALIGN_ALLOWED` 改由 `ALIGN_VALUES` 派生；`tags.ts`/`source.ts` 的 `<html>` 行正则及 `emptyToNull` 保持原样以维持行为不变与最小改动。
  7. **词法等价测试标题过宽（建议）** — **成立，已改**：标题改为“组装清单与顺序一致”，行为等价由 `codec/*.test.ts` 守卫。
  8. **声明类型守卫偏弱（建议）** — **成立，已改**：补充 `AssertExactKeys` 双向键集合守卫。
  9. **边界测试缺口与残留规则（建议）** — **成立，已改**：core 根入口改用 `ImportRule.excluding` 覆盖动态 `import()`；`nb-markdown` `./marked` 收紧为只许 `@notnotype/nb-markdown-core/marked` 并修正标题。
- 已跑验证（含整改后重跑）：
  - 整改前全量：`nb-markdown` 377 Bun + 385 Vitest pass；`nb-canon` `typecheck` + 1006 pass；`neuro-book` 43 定向 pass；`scripts/release/{packages,prepare,release-plan,publish}.test.ts` 55 pass；`bun pm pack --dry-run` 核对 `nb-markdown-core-0.1.0.tgz`（15 文件 / 138.15 KB）与 `nb-markdown-0.3.0.tgz`（101 文件 / 0.87 MB）。
  - 整改后重跑：`packages/nb-markdown-core` `typecheck` + 21 pass / 0 fail（145 expect）；`packages/nb-markdown` `boundary.test.ts` + `lexing.test.ts` + `dialects.test.ts` 66 pass / 0 fail（245 expect）；`packages/neuro-book` `typecheck`（`tsc` + `vue-tsc-web` + `vue-tsc-browser-test`）+ `word-count.test.ts` + `architecture.test.ts` 17 pass / 0 fail；`docs:check`（18 文件 0 failure / 0 warning）；`governance:check`（0 failure / 0 warning）；`release:check` 通过（11 包拓扑顺序正确）。
- 未运行项：`prox bun run release:smoke`（涉及全套产物构建与外部 registry 安装，且本次不发 npm 包）；Playwright e2e（纯内部 TS 抽包无 DOM/交互改动）；整改后未重跑未改代码的 `nb-canon`（仅改注释）与 `nb-markdown` 全量 Vitest。

## 下一步

随 `w00059` 其余 Task（`t03`、`t04`、`t06`）完成后统一汇报与合入；下次 npm 正式发布前需按 `pending-confirmations.md` 追认 ADR 0029 决策 6 补充并同步提升 `nb-markdown` 版本号。
