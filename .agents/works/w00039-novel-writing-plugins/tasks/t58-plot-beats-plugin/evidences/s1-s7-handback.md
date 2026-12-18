# t58 实施交回（S1–S7 全量完成与结项）

- 分支：`feat/w00039-t56-plot-beats`（worktree `.worktree/w00039-t56-plot-beats`，接在 `t56` 结项提交 `9bbbe9431` 后，本轮不合入 `master`）
- 最终 HEAD：`e6af147ce`
- 完成日期：2026-12-18

## 1. S1–S7 提交清单

| 片 | 提交 | 摘要 |
|---|---|---|
| S1 | `40b9d4dcb` | `refactor(plot,canon)`: 删除第一版故事编排双树工作台（页面、组件、远程 `workshop`/`plotLines`、命令、Lab 场景与 dom/e2e 用例）及剧情线内置种类、`plotline` 模块与 `PlotlineCard`，同步星瑕样本与规模脚本引用 |
| S2 | `c4f3ba8d1` | `feat(plot)`: 内核 `telling-writes.ts` 显式 `order` 撞号顺延（走 `impact.shifted`）；`canon/shared/contracts.ts` 导出 `CANON_RECORDS_POINT`；登记 `beatScene`/`perspective`/`label` 三种记录、7 种拍/讲述标注与八格调色板；`core/` 知识、目标与态度（`att` 并入 `rel.关系`）、决策与守卫、写作指示、伏笔、视角人物、变更索引及 `testing/` v2 移植 |
| S3 | `3583cb1a3` | `feat(plot)`: 简报（`core/brief`）、写后检查（`core/checks`）、依赖摘要、开写前视图（`before-writing`）与后端检查/结果 v2 移植 |
| S4 | `51c60044c` | `feat(plot)`: 作者读取、远程合同、后端服务、总览页/人物页分页/锚定浮层最小移植（含带 `groups` 的决策候选只读）、Agent 6 个编排方法（23f，无讲述给章补细纲讲述、无章拒收），删除 `core/plans.ts` |
| S5 | `fd3313649` | `feat(plot)`: `plot.beats` 输出 19（4 项拍检查）与输出 20（9 项插件不变量与提示诊断）；`canon.causal-checks` 经 `plotServerPlugin` 远程联动项目子进程并补双实例集成测试；`canon.test.ts` 恢复 `page.complete === true`；星瑕 `--plot` 样本补齐一场戏/视角/标签并转绿；规模脚本 `scripts/perf/plot-scale.ts` 跟上 |
| S6 | `232b65096` | `feat(plot,nb-canon)`: `core/beats/` 纯读取推导与写入组合（`types`/`helpers`/`read`/`beats`/`scenes`/`tellings`/`catalog`/`index` + 真实内核 `read.test.ts` & `compose.test.ts`）；`nb-canon/schema` 补充浏览器可用纯函数导出；`architecture.test.ts` 新增 `plugins/plot/core/beats/` 禁引平台/后端/内核主入口守卫 |
| S7 | `bada74b1a` | `fix(plot)`: `PlotService.change` 改为按全书而非单线去重先后键（对齐 `PlotWorld.change`），修复 `plot-scale.ts` 子线撞 `order-taken` |
| S7 | `5d95e04f9` | `fix(canon)`: `src/plugin-platform-profile.ts` 的 `HOST_FEATURES` 补登记 `canon.causal-checks` 贡献点，修通 `src/host-features.test.ts` |
| S7 | `e6af147ce` | `test(plot)`: `e2e/plot-author.e2e.ts` 同步 v2 文案断言（`前史`→`未讲`、`含计划`→`含未发生`） |

## 2. S7 收口门禁与实测数据

全部验证均在 `.worktree/w00039-t56-plot-beats` 内执行（最终 HEAD `e6af147ce`）：

### 2.1 单测、Vitest 与类型检查

| 验证项 | 命令 | 结果 |
|---|---|---|
| `nb-canon` 全量单测 + 类型检查 | `cd packages/nb-canon && bun test && bun run typecheck` | **1186 pass, 0 fail**（44 文件，293,551 expect），`tsc-native --noEmit` 0 错误 |
| `nb-time` 全量单测 | `bun run test:affected --package nb-time --package neuro-book`（`nb-time` 段） | **全过（0 fail）** |
| `neuro-book` 剧情/设定/服务端单测 | `cd packages/neuro-book && bun test src/plugins/plot src/plugins/canon src/server` | `plot`/`canon` 全过；`src/server/server-projects.test.ts` 并发高负载下 6 项 5000ms 超时，低负载独跑 **9 pass, 0 fail**（15.73s） |
| `neuro-book` 全量 `test:bun` | `bun run test:affected --package nb-time --package neuro-book`（`test:bun` 段） | **7308 pass, 40 skip, 1 fail**（612 文件）；唯一失败 `src/host-features.test.ts`（缺 `canon.causal-checks`）已由 `5d95e04f9` 修复并独跑 **1 pass, 0 fail** |
| `neuro-book` 剧情/设定 Vitest | `cd packages/neuro-book && bun run test:vitest src/plugins/plot src/plugins/canon` | **52 files passed, 430 tests passed, 0 fail** |
| `neuro-book` 全量 `test:vitest` | `bun run test:affected --package nb-time --package neuro-book`（`test:vitest` 段） | **198/199 files passed, 1857/1858 passed**；唯一 1 项 `EntryText.dom.test.ts:133` 并发超时，独跑 **20/20 passed**（4.84s） |
| `neuro-book` 三段类型检查 | `cd packages/neuro-book && bun run typecheck`（`e6af147ce` 上复跑） | `tsc-native` + `vue-tsc`（web）+ `vue-tsc`（browser-test）全部 **0 错误** |
| `core/beats` 与架构守卫 | `bun test src/plugins/plot/core/beats src/architecture.test.ts` | **42 pass, 0 fail**（4 文件，覆盖验收 1–5、8、9 与全部失败码/并进视角/分叉复制/依赖边界） |

### 2.2 治理与文档检查

- `bun run governance:check --since master`（worktree 根）：**0 failures, 0 warnings**。
- `bun run docs:check`（主工作区更新 Spec 与 Task 文档后）：**0 failures, 0 warnings**。
- 备注：worktree 根跑 `bun run docs:check --since master` 会报出 1 条 `docs/specs/canon/revisions.md -> ../../../packages/nb-canon/tests/edits-differential.test.ts` 相对链接不存在（系 `t56` 在分支提交 `25f64c490` 删除了 `edits-differential.test.ts`，而 `master` 上该文件与链接仍存在）；分支合入 `master` 时一并清理 `revisions.md` 该链接即可。

### 2.3 性能规模实测（`bun scripts/perf/plot-scale.ts`）

起跑后（1000 章、200 人、500 知识点、20 伏笔、60 目标、200 决策、3 条分叉线、版本 1004，负载 `4.36`）：

- 生成（每章一次发布）：23 秒；堆占用：70 MB。
- 作者读取 7 个远程方法（预算：首次 ≤ 1000 ms，再读/下一页 ≤ 100 ms）**全部达标**：
  - `secrets`（点名三人）：首次中位 294 ms、热读 8.55 ms、下一页 9.78 ms
  - `secrets`（缺省选人）：首次中位 383 ms、热读 16 ms、下一页 18 ms
  - `person`：首次中位 792 ms、热读 8.95 ms
  - `point`：首次中位 273 ms、热读 2.70 ms
  - `goals`：首次中位 97 ms、热读 2.73 ms、下一页 2.70 ms
  - `ledger`：首次中位 79 ms、热读 2.04 ms、下一页 2.45 ms
  - `experience`：首次中位 54 ms、热读 4.39 ms、下一页 2.15 ms
- 读待处理（含剧情插件全部 13 项新诊断）：首次 510 ms，之后中位 375 ms（诊断合计 145 ms，最慢 5 项：`knowingIncomplete` 64 ms、`goal.premiseChanged` 30 ms、`relayBroken` 15 ms、`fs.objectTouched` 7.79 ms、`telling.perspectiveDeleted` 6.67 ms）。
- 伏笔账本 38 ms，开写前视图 85 ms，写手上下文 71 ms（3760 字），阶段 F 1000 章 `planCheck` 中位 28 ms。

### 2.4 收口浏览器 E2E（8 文件，对照 `t56` 8c 基线）

命令：`NB_E2E_WIDE="t56、t58 换了剧情数据形状并删了故事编排页，确认两侧页面与 Lab 在新形状上照常" bun run test:e2e plot-author canon-author canon-character canon-modules canon-layouts canon-tags canon-world-kinds lab-scenes`（起跑负载 `3.32`）：

| 文件 | 结果 | 对照 `t56` 8c 基线归类 |
|---|---|---|
| `plot-author` | 复跑 **8/8 passed**（41.6s） | 首跑 `:183` 因旧版 `"前史"` 断言失败，同步 `"未讲"` 与 `"含未发生"`（`e6af147ce`）后全绿 |
| `canon-author` | **全过** | 0 败 |
| `canon-layouts` | **全过** | 0 败 |
| `canon-tags` | **全过** | 0 败（较 8c 进一步转绿） |
| `canon-world-kinds` | **全过** | 0 败 |
| `canon-character` | 1 败（`:90`） | 原有基线失败（同 8c，剧情插件多出的分页） |
| `canon-modules` | 2 败（`:188`、`:322`） | 原有基线失败（同 8c，关系对话框与分页撞名） |
| `lab-scenes` | 1 败（`:41`） | 原有基线失败（`failed === []`，24 条 `problems` 全为已知 `AgentToolStepRow`/`BotAvatar`/`HomepageSanctum`/`ThemeEditor`，**零剧情/设定场景错误**） |

结论：**本分支零新增 e2e 失败**。

## 3. Spec 同步与合入前待办

- 本轮已在主工作区补齐两处实施中落定的合同条款（均已在 [pending-confirmations.md](../../pending-confirmations.md) 登记）：
  - `docs/specs/canon/revisions.md` 输出 30：显式给 `order` 撞号时未动 `order` 的同章讲述依次后移、走 `impact.shifted`。
  - `docs/specs/canon/agent-tools.md` 输出 23f：在指定的拍上写伏笔节点或揭示时，给了章且该拍在该章无讲述则同批补细纲讲述，无章且无讲述时拒收并说明。
- 因 `feat/w00039-t56-plot-beats` 本轮不合入 `master`（与 `t56` 一致），以下 `planned` 标记暂留至分支合入 `master` 时统一晋升：
  - `canon/{model,revisions,project,worldlines,components,time,author-ui}.md`（`t56` + `t58`）
  - `plot/{brief,checks,decisions,foreshadowing,goals,knowledge}.md` 中 `t58` 已实现的 `planned` 句
  - `plot/{beats,causal-net,chapter-arrange,beat-editor,author-ui}.md` 继续保留 `planned`（其中 `plot.beats` 输出 17 章卷成对写与输出 22 画布摆放随 `t60`/`t59` 落地）
  - 合入 `master` 时一并清理 `docs/specs/canon/revisions.md` 证据里对已删 `edits-differential.test.ts` 的链接，并在 `CHANGELOG.md` 的 `[Unreleased]` 汇总记录。

## 4. 留给 `t59`（因果网图）与 `t60`（章节编排与编辑窗口）的接口交接清单

### 4.1 浏览器直接可用的纯核心入口（零 Node/DOM/内核主入口依赖）

`packages/neuro-book/src/plugins/plot/core/beats/index.ts` 已由 `src/architecture.test.ts` 守卫，可直接被 `web/` 任意页面与组件导入：

- **共享声明与调色板**（`src/plugins/plot/shared/declarations.ts`）：
  - `RECORD_IDS`：`nbook.plot.beatScene`、`nbook.plot.perspective`、`nbook.plot.label`
  - `MARK_IDS`：`inScene`、`where`、`labels`、`opening`、`ending`、`tellingPerspective`、`sceneBreak`
  - `PALETTE_COLORS`：八格有序常量 `["indigo", "jade", "ochre", "plum", "terracotta", "teal", "olive", "rose"]`（`PaletteColor`），读到不认识的格名解析为 `null`（中性色）
  - 诊断 ID（`DIAGNOSTIC_IDS`）：输出 19 四项（`beatIsolated`、`beatDanglingWritten`、`beatRootless`、`beatUnordered`）与输出 20 九项（`sceneSpanBroken`、`sceneLineMixed`、`sceneSingle`、`beatSimultaneousApart`、`beatUnreachableCause`、`beatDiscardedCause`、`perspectiveAfterRetired`、`tellingPerspectiveDeleted`、`beatSceneDeleted`）
- **读取推导（`core/beats/read.ts`）**：
  - 拍的样子与讲 N 次：`beatLook(view, beat, writtenIds?)` → `{look: "idea" | "written" | "unwritten" | "untold", held, toldCount}`
  - 地点继承：`beatPlace(view, beat)` → `{place, inherited, sceneId}`（显式 `where` 优先，否则跟未删场 `place`）
  - 视角/标签解析与色条：`listPerspectives`、`resolvePerspective`、`listLabels`、`resolveLabel`、`beatLabels`、`beatCardColor`（均自动沿 `mergedInto` 解析、去重并略过已删/隐藏）
  - 一场戏跨度与整串：`sceneSpansOnLine(view, line?)`、`findOuterChain(spans, key, direction, excludeSceneIds?)`
  - 章节讲述与分场推导：`chapterTellingsView(view, chapter)` → 每条含 `defaultBreak`、`explicitBreak`、`effectiveBreak`、`perspective`、`sceneId`
  - 合成一场提示：`joinSceneHints(view, dismissedPairs?)` + `beatPairKey(a, b)`（会话内暂存的“不再提示”拍对键）
- **写入组合（返回 `{ok: true, puts, adjust?, receipt, createdId?}` 或 `{ok: false, code, params?, kernelFailure?}`）**：
  - 拍（`core/beats/beats.ts`）：`composeCreateBeat`、`composeSetBeatCertainty`、`composeSetBeatBooked`、`composeSetBeatFlags`、`composeSetBeatPlace`、`composeSetBeatLabels`、`composeDeleteBeat`、`composeAddCause`（异步多轮 preview）、`composeRemoveCause`、`composeSetCauseNote`、`composeReorderBeat`、`composeReorderScene`、`composeSetSimultaneous`、`previewForkUntold`（异步）、`composeCreateFork`
  - 一场戏（`core/beats/scenes.ts`）：`composeJoinScene`、`composeAddToScene`（异步多轮 preview）、`previewRemoveFromScene`（操作前文案预览：`stay`/`after`/`before`/`split` + `newSceneTitle`）、`composeRemoveFromScene`、`composeUpdateScene`
  - 讲述（`core/beats/tellings.ts`）：`composeTellInChapter`（异步 preview，含无先后避场排位与缺省视角）、`composeMoveTellings`（支持整段挪移与接缝 `sceneBreak` 清理）、`composeSetTellingPerspective`、`composeUntell`、`composeToggleSceneBreak`
  - 视角与标签目录（`core/beats/catalog.ts`）：`composeCreatePerspective`、`composeUpdatePerspective`、`composeReorderPerspectives`、`composeDeletePerspective`、`composeMergePerspective`、`composeCreateLabel`、`composeUpdateLabel`、`composeDeleteLabel`、`composeMergeLabel`
- **`preview` 适配与写入路径**：
  - `BeatPreviewer` 经 `normalizePreview` 同时接受进程内 `World.preview` 与浏览器远程 `canonClient.call("preview", ...)`；`t59`/`t60` 只需把 `canon` 浏览器读取服务提供的 `preview` 包装为 `BeatPreviewer` 传入即可。
  - `t59`/`t60` 负责的其余部分：
    - `t59`（因果网图）：`plot.causal-net` 全量界面、画布摆放持久化（`plot.beats` 输出 22，存 `nbook.plot` 按作品私有存储）、共用状态与撤销栈骨架（`plot.beat-editor`）
    - `t60`（章节编排与编辑窗口）：`plot.chapter-arrange` 与 `plot.beat-editor`（编辑一拍、编辑视角窗口）、章与卷的活页夹+世界成对操作与撤销补偿（`plot.beats` 输出 17 及 `chapter-not-empty`/`volume-not-empty`）、将统一“故事”侧栏入口接上 `nbook.plot.open-arrange`
    - 写入组合目前无界面调用方，若 `t59`/`t60` 需要增补回执展示字段（例如把锚点拍 id 补带文本），优先在 `core/beats/` 原地扩充并保持 `compose.test.ts` 真实内核回归。
