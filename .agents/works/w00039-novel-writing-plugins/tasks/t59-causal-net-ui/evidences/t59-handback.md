# t59 实施交回（因果网图界面 + 共用编辑与状态骨架 + 画布摆放存储）

- 分支：`feat/w00039-t56-plot-beats`（worktree `.worktree/w00039-t56-plot-beats`，接在 `t58` 结项提交 `e6af147ce` 后，本轮不合入 `master`）
- 最终 HEAD：`c441ba59c`
- 完成日期：2026-12-18

## 1. P1–P4 提交清单

| 片 | 提交 | 摘要 |
|---|---|---|
| P1 | `26a20c39a` | `feat(plot)`: 后端画布摆放私有存储（`plot.beats` 输出 22，`shared/beats.ts` + `backend/placement.ts` + `placement.test.ts`）、`elkjs@0.12.2` 与 Vite 预构建、拍单字段编辑组合与新建并挂接标签（`core/beats/beats.ts` + `compose.test.ts`） |
| P2 | `4c8ed95a1` | `feat(plot)`: 浏览器真实世界桥接层（`canon-bridge.ts`）、窗口级共用状态与 100 步真修订撤销栈（`shared-store.ts`）、编辑一拍宿主与共用窗口（`beat-edit-host.ts` + `StoryBeatNetEdit.vue` + `StoryBeatNetTimeField.vue`）及真世界 DOM 合同测试（`beat-editor.dom.test.ts`） |
| P3 | `04467ab91` | `feat(plot)`: 移植完整 `StoryBeatNet` 主画布与 10 个子组件、ELK 排版与交互引擎全部切换真实 `nb-canon` 与摆放存储读写；新增 `CausalNetPage.vue`、`web/beats/index.ts`；注册因果网页面、命令、`zh-CN`/`en-US` 文案与统一「故事」侧栏首项入口 |
| P4 | `c441ba59c` | `test(plot)`: 补齐 `causal-net.dom.test.ts` 与真实星瑕样本 `e2e/plot-causal-net.e2e.ts`，同步 `e2e/plot-author.e2e.ts` 侧栏四项断言；按 `editor.pages` 小写规则修正页面与侧栏贡献 ID 为 `nbook.plot.causal-net`；加固 Vitest 内联 ELK 退化与 Web Animations API 可选守卫 |

## 2. 关键交付能力清单

### 2.1 后端画布摆放私有存储（`plot.beats` 输出 22）

- 合同 `nbook.plot/beats`（`packages/neuro-book/src/plugins/plot/shared/beats.ts`）：方法 `getPlacement`、`savePlacement`、`prunePlacement`、`resetPlacement`。
- 持久化实现（`packages/neuro-book/src/plugins/plot/backend/placement.ts`）：写入项目私有 `storageKey` 分区（记录键 `plot-canvas-placement`），与 `PlotStore.dataVersion` 隔离、不进入 `nb-canon` 世界修订日志；支持按世界线存取列内手摆序（`crossOrder`）与无先后拍自由坐标（`freePositions`），损坏快照自动降级为空摆放不阻塞打开。

### 2.2 因果网图完整页面（`plot.causal-net`）

- 入口与注册：
  - 页面 ID：`nbook.plot.causal-net`（`restore: true`，自动保存并恢复 `worldId` 与 `direction`）。
  - 命令 ID：`nbook.plot.open-causal-net`（支持可选参数 `{beat?: string}`，调用时经 `beatsStore.requestBeatJump(beat)` 打开因果网并切线聚焦该拍）。
  - 统一「故事」侧栏首位入口（`order: 10`，图标 `i-lucide-network`，中文标题「因果网」/ 英文「Causal Net」）。
- 完整画布与交互（`StoryBeatNet.vue` + 10 个子组件 + `CausalNetPage.vue`）：
  - ELK 分层排版（浏览器 Web Worker 异步执行 + LRU 缓存，Vitest/非 Worker 环境自动退化内联 `elkjs/lib/elk.bundled.js`）；
  - 单拍卡、一场戏竖排块、跨线/远距/分叉引用节点、时间与世界线继承标尺、全书轨（含疏密与标记）、顶栏查找与条件芯片、右侧栏（结果 / 大纲 / 检查 / 这一拍）、图例与快捷键、悬浮窥视；
  - 真实写入交互：空线「建第一拍」引导、键盘/右键/双击新建拍（`Tab` / `Shift+Tab` / `Enter` / `Ctrl+Enter` / 双击空白）、改一句话（`F2`）、拉连接点或 `L`/`Shift+L` 接前因（含多轮 `preview` 自动调整与写「为什么」）、解除前因、合成一场/加进一场/拿出一场、删拍、拖拽改先后/整场挪/场内换序、列内手摆与无先后拍自由坐标持久化、重新整理、时间打架按时间挪先后；
  - 世界未绑定 / 读取失败重试 / 离线只读降级横幅。

### 2.3 共用状态、真修订撤销栈与「编辑一拍」共用窗口（`plot.beat-editor`）

- 窗口级单例 `PlotBeatsSharedStore`（`plot/web/plugin.ts` 中创建并绑定 `context.scope` 释放）：
  - 响应 `reads.version` 与 `reads.connection`，切换/解绑项目时清空撤销栈与选中；
  - `shapeSafe` 写入（仅改拍字段或讲述）不递增 `shapeVersion`，避免因果网无谓重排；
  - 串行写入队列 + 最多 100 步撤销/重做栈，世界写入经 `reads.write("publish")`、撤销经 `reads.write("revert", {withDependents: false})`；遇到外部修订依赖（`has-dependents`）时移出栈顶并在状态行弹出带「看那次修订」操作的提示（调用 `nbook.canon.open-receipt`）；摆放修改同入此栈。
- 「编辑一拍」共用窗口（`StoryBeatNetEdit.vue` + `StoryBeatNetTimeField.vue` + `useRealBeatEditHost`）：
  - 完整覆盖一句话、描述、确定度（定了/设想）、已发生、开端/结尾/日常标记、先后与场、实时中文时间解析与冲突预演、参与者、地点、标签（支持一步新建并挂接、轻量浮层改名/改色/隐藏/删除）、前因/后果与「为什么」、讲述一览（换视角/不讲了/生效正文只读保护）；
  - 切换或关窗时失焦写回若被拒，在状态行给出带「回去」按钮的提示并经 `restoreDraft` 还原草稿。

## 3. 留给下一棒 `t60`（章节编排界面）的复用接口清单

全部浏览器共用接口已由 `packages/neuro-book/src/plugins/plot/web/beats/index.ts` 统一导出，无需重复桥接：

1. **窗口级共用商店（`beatsStore: PlotBeatsSharedStore`）**：
   - `plot/web/plugin.ts` 的 `activate` 中已创建单个 `beatsStore` 实例；`t60` 注册章节编排页时直接将其传入 `tablePage(..., {reads, client, beatsStore})` 即可与因果网实时共享选中、撤销栈与编辑窗口归属。
   - 章节编排挂载时调用 `beatsStore.setArrangeOpen(true)`、卸载时调用 `beatsStore.setArrangeOpen(false)`，即可自动点亮「编辑一拍」窗口「讲述」栏中各章的跳转点击能力（点击通过 `beatsStore.select(beatId, "chapter-arrange" | "causal-net", tellingId, true)` 同步）。
   - 跨页联动：`beatsStore.selection`（含 `beatId`、`tellingId`、`from`、`token`）与 `beatsStore.onHistory(listener)` 已就绪；章节编排调用 `beatsStore.runWorldWrite({origin: "chapter-arrange", shapeSafe: true, ...})` 修改讲述/章节编排不会触发因果网重排，且在因果网按 `Ctrl+Z` 撤销时会提示「撤销（章节编排）：…」。
2. **「编辑一拍」共用窗口与宿主**：
   - 直接导入 `StoryBeatNetEdit.vue` 与 `useRealBeatEditHost`（`origin: "chapter-arrange"`），传入 `onTellingAdd` 即可在「讲述」栏启用章节编排专属的「讲进…/再讲一次到…」入口；打开/移动窗口调用 `beatsStore.openBeatEditor("chapter-arrange", beatId, field)`，关闭调用 `beatsStore.closeBeatEditor()`。
3. **浏览器世界视图与投影工具（`canon-bridge.ts`）**：
   - `beatsStore.canonView(line)` 返回当前快照的浏览器 `CanonReadView`，可直接传入 `plot/core/beats/` 全部纯读函数与组合写入函数（含 `tellings.ts`、`catalog.ts` 等）；
   - `beatsStore.beatState(line)`、`beatsStore.createPreviewer()` 与 `formatBeatFailure` 直接复用。
4. **明确留给 `t60` 的部分**：
   - 章节编排页面组件、章/卷成对写与拖拽排章交互；
   - 「编辑视角」窗口（含视角并进/退役/删除，后端 `core/beats/catalog.ts` 已就绪）；
   - 统一「故事」侧栏追加「章节编排」总览入口与对应命令。

## 4. 门禁与实测结果

以下全部验证均在 `.worktree/w00039-t56-plot-beats`（最终代码状态，对应 HEAD `c441ba59c`）实跑通过：

| 验证项 | 命令 | 结果 |
|---|---|---|
| `plot` 与架构边界单测 | `cd packages/neuro-book && bun test src/plugins/plot src/architecture.test.ts` | **404 pass, 1 skip（显式 LLM 用例）, 0 fail**（35 文件，2282 expect；含 `placement.test.ts`、`locales.test.ts`、`architecture.test.ts`） |
| `plot` 全量 Vitest DOM 测试 | `cd packages/neuro-book && bun run test:vitest src/plugins/plot` | **7 files passed, 17 tests passed, 0 fail**（含新增 `beat-editor.dom.test.ts`、`causal-net.dom.test.ts` 与侧栏更新） |
| `neuro-book` 三段类型检查 | `cd packages/neuro-book && NODE_OPTIONS="--max-old-space-size=8192" bun run typecheck` | `tsc-native` + `vue-tsc`（web）+ `vue-tsc`（browser-test）全部 **0 错误**（注：因 `StoryBeatNet.vue` 单文件体积较大，冷缓存下 `vue-tsc` 接近默认 4GB 堆上限，给 8GB 堆稳定 0 错误通过） |
| 生产构建与产物检查 | `cd packages/neuro-book && bun run build && bun run build:e2e` | **退出码 0**（含 `elkjs` worker 独立打包与 `check:dist`） |
| Playwright E2E（星瑕真实样本） | `cd packages/neuro-book && bunx playwright test -c e2e/playwright.config.ts e2e/plot-author.e2e.ts e2e/plot-causal-net.e2e.ts` | `plot-author.e2e.ts` **8/8 passed**；`plot-causal-net.e2e.ts` **1/1 passed**（8.5s，零 `pageerror`、零 `console.error`，覆盖打开因果网、排版就绪、选中与编辑一拍改字、Tab 建后果拍、双击建无先后拍并拖拽落位、整页刷新恢复与查找验证） |
| 仓库治理门禁 | `bun run governance:check --since master`（worktree 根） | **0 failures, 0 warnings** |
| 文档检查 | `bun run docs:check`（worktree 根与主工作区） | **0 failures, 0 warnings** |
