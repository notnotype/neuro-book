# `t60` 章节编排界面与双页联动交付清单

- 分支：`feat/w00039-t56-plot-beats`（worktree `.worktree/w00039-t56-plot-beats`）
- 最终 HEAD：`5042baa8d`
- 日期：2026-12-18

## 1. 提交记录（P1–P4）

| 切片 | Commit | 说明 |
|---|---|---|
| P1 | `628eb4f8a` | 章与卷活页夹成对写、非空删章/删卷保护（`chapter-not-empty`/`volume-not-empty`）、`canon.reloadBinder()` 即时同步与相反顺序撤销补偿 + `binder.test.ts` |
| P2 | `0bb4853a1` | 移植并接通章节编排完整组件家族（`StoryBeatArrange` + 8 个子组件 + `ChapterArrangePage`）与「编辑视角」窗口（`StoryBeatArrangePovEdit`），补齐多行讲述原子写入组合函数 |
| P3 | `70d95c0b1` | 注册 `nbook.plot.arrange` 页面、`nbook.plot.open-arrange` 命令、统一「故事」侧栏入口（紧随「因果网」之后）、中英文文案与「因果网 ↔ 章节编排」双向联动 |
| P4 | `5042baa8d` | 补齐 `chapter-arrange.dom.test.ts` 与星瑕样本 `e2e/plot-chapter-arrange.e2e.ts`，并修复视觉读图发现的无分卷虚构假卷头与隐藏标签页 0 尺寸测量问题 |

## 2. 完整能力清单

### 2.1 章与卷活页夹 + 世界成对写及撤销补偿（`plot.beats` 输出 17）
- `packages/neuro-book/src/plugins/plot/backend/binder.ts`：`BinderManager` 无损解析/写回 `manuscripts.binder/binder.xml`（完整保留 `nextId`、`<group>`、`<chapter line>`、`<segment from line/>`），经 `@notnotype/nb-file-lock` 加 `.nbook/locks/binder.lock` 跨进程锁，同步五位编号章节文件名（`00001-章名.md`），写完主动调 `canon.reloadBinder()` 即时同步 `WorldService`。
- `packages/neuro-book/src/plugins/plot/core/beats/tellings.ts`：`composeClearChapterTellings` 拒收含生效正文讲述的章（`chapter-not-empty`），仅含细纲或失联正文讲述时在单次修订内清空讲述而不改动拍先后。
- `packages/neuro-book/src/plugins/plot/web/beats/shared-store.ts`：`runBinderWrite` 与 `deleteChapterPaired`（世界先清讲述 -> 活页夹后删章；撤销按活页夹先回 -> 世界后还原的相反顺序补偿；部分失败展示可关闭 `pairBanner` 并保留已完成一侧的撤销项），并在章头写盘期间维护 `pendingChapterOps` 徽标（`正在改`）。

### 2.2 「编辑视角」窗口与章节编排完整界面
- `StoryBeatArrangePovEdit.vue`：停靠在右侧/底侧编辑槽，支持视角新建、改名、配色（8 色调色板自动挑未用格）、关联人物/地点（下拉条目选择）或主题（文字输入）、起始章/退役章、删除被拒时展示「第 N 章等 K 段用着这个视角」并展开「并进另一个视角」一步合并。
- `StoryBeatArrange.vue` 及全套子组件（`Card`、`Dock`、`HLanes`、`RailGutter`、`Ruler`、`Side`、`ThreadOverlay`、`ChapterArrangePage`）：
  - 横向单轴整列、横向多视角矩阵（虚拟化 CSS Grid + 跨道阶梯切镜线 + 单卡/全部展开收起）、纵向居中单流 + 可选左侧视角线窄槽；
  - 按标签穿线（同标签曲线 + 因果边分轨标注）、底部因果浮条、右侧分区侧栏（「还没讲的拍」含筛选与快捷讲进 + 「视角」含跳拍/排序/编辑）、双档章号条；
  - 写没写记号仅显示不可切换（已写悬停/选中出勾，失联正文讲述标警告空圈并悬停写失联原因）；正文讲述跨章拖或拖回侧栏预览即写拒收原因「已写进正文，只能在本章里挪」；
  - 复用 `StoryBeatNetEdit` + `useRealBeatEditHost`（`origin: "chapter-arrange"`，`onTellingAdd` 启用「讲进…/再讲一次到…」），与「编辑视角」互斥停靠。

### 2.3 页面/命令/统一「故事」侧栏与双页联动
- `plot/shared/sidebar.ts` 与 `plot/web/plugin.ts`：注册 `nbook.plot.arrange`（`restore: true`）、`nbook.plot.open-arrange({chapter?})`、统一「故事」侧栏 5 项顺序：`因果网`、`章节编排`、`伏笔账本`、`谁知道什么`、`待定与约束`。
- 双页联动：共享窗口级 `PlotBeatsSharedStore`（100 步撤销栈、共用选中、队列串行写）；章节编排挂载/卸载维护 `arrangeOpen`，点亮因果网编辑窗口内的章号跳转；讲述操作带 `shapeSafe: true` 不触发因果网重排；选中整卡/整章置空共用选中并关闭编辑一拍窗口；顶栏「因果网」按钮支持带当前选中拍跳转。

## 3. 全套门禁与实机验收结果

| 门禁项 | 命令 | 结果 |
|---|---|---|
| `nb-canon` 单测与类型检查 | `cd packages/nb-canon && bun test && bun run typecheck` | 1186 pass, 0 fail；typecheck 0 error |
| `neuro-book` 后端/核心/架构单测 | `cd packages/neuro-book && bun test src/plugins/plot src/plugins/canon src/architecture.test.ts` | 804 pass, 0 fail（2 skip 为 `.llm.test.ts`） |
| `neuro-book` Vitest DOM 测试 | `cd packages/neuro-book && bun run test:vitest src/plugins/plot src/plugins/canon` | 55 文件 / 435 用例全绿（含新增 `chapter-arrange.dom.test.ts` 2/2） |
| `neuro-book` 三段类型检查 | `cd packages/neuro-book && NODE_OPTIONS="--max-old-space-size=8192" bun run typecheck` | `tsc-native` + `vue-tsc-web` + `vue-tsc-browser-test` 全 0 error |
| 生产与 E2E 构建 | `cd packages/neuro-book && bun run build && bun run build:e2e` | 退出码 0（含 `check:dist`） |
| Playwright 真机 E2E（星瑕样本） | `bunx playwright test -c e2e/playwright.config.ts e2e/plot-author.e2e.ts e2e/plot-causal-net.e2e.ts e2e/plot-chapter-arrange.e2e.ts` | 10/10 全绿（`plot-author` 8/8、`plot-causal-net` 1/1、`plot-chapter-arrange` 1/1），0 console error / 0 page error |
| 治理与文档校验 | `bun run governance:check --since master && bun run docs:check` | 0 failures, 0 warnings |

## 4. 视觉实机核查截图（1280×800，星瑕真实样本）

已采集并逐张读图核查 4 张未入库临时实机图（`/tmp/w00039-v2-verify-shots/`）：
- `/tmp/w00039-v2-verify-shots/01-causal-net.png`：因果网图页横向全貌、统一「故事」侧栏 5 项、顶部工具栏与底部全书缩略轨；
- `/tmp/w00039-v2-verify-shots/02-causal-net-edit.png`：因果网图页 + 右侧停靠「编辑这一拍」窗口与底部选态条；
- `/tmp/w00039-v2-verify-shots/03-chapter-arrange-single.png`：章节编排页（含跨页同步选中「星瑾把卡推回来」、底部因果浮条、章号条、右侧「还没讲的拍 14 + 视角 2」）；
- `/tmp/w00039-v2-verify-shots/04-chapter-arrange-lanes.png`：章节编排横向多视角矩阵（3 道视角轨、紧凑折叠卡、绿色只读已写标记与圆角阶梯切镜线）。

读图期间发现无分卷作品在 `canon-bridge.ts` 中被虚构了重复的「正文 正文」卷头，已即时修复并重跑验证与复拍，4 张复拍图均布局清晰、无文字重叠截断、无空白异常。
