# w00076 t22 · 设定 / 因果 / 编排场景按钮真机实装回执

## 1. 分支与提交清单

- 分支：`notnotype/w76-scene-actions`（起点 `fe508b77d3`，未推送、未合并、未开 PR）
- 提交列表（由旧到新）：
  1. `64b4d6e991` `feat(canon,workbench): 补齐设定待处理 pendingActive 与场景动作读屏名`
  2. `576b15ec90` `feat(plot): 因果景待定与约束并入第六页签并统一双视图短标签与读屏名`
  3. `e929c6e2d6` `feat(plot): 编排景头栏对齐 720px/560px 两级收短并保持 IDE 模式不变`
  4. `443bcf9bb5` `feat(plot): 补齐写作待挑稿子公开状态 hasPendingDrafts 与 pendingDraftsCount`
  5. `3e78d30c92` `docs(specs,plot): 同步更新设定、因果、编排 Spec 与组件同名文档`
  6. `af614f6eb4` `fix(plot): 因果枢纽窄屏保留 --hub-end-pad 避免工具栏与双视图按钮重叠`
  7. `2cf624376c` `Revert "feat(plot): 补齐写作待挑稿子公开状态 hasPendingDrafts 与 pendingDraftsCount"`（撤销 `443bcf9bb5`，避免与预览分支 `2e7a176001` 并入的写正文分支在 `plot/web/plugin.ts` 冲突）
  8. `e74a857bff` `fix(workbench,ui): 修正场景动作读屏名优先级、0 条已打开文案与带计数 100/54px 宽度预算`（审查建议改第 1、2、3 条）
  9. `76f0c97456` `fix(plot): 编排景打开待定与约束切至因果景第六页签并保留选中页签悬停白底`（审查建议改第 5 条、可不改第 2 条）
  10. `08f782337b` `fix(plot): 恢复因果选中页签无灰边样式并仅禁止选中态悬停灰底`（修正 `76f0c97456` 漏出 `.nb-ui-plate` 灰边的问题，只改 `CausalHubPage.vue` 与 `CausalHubPage.md`）

- 合并冲突核对（只读，未合并、未碰预览分支）：
  - `git merge-tree --write-tree notnotype/w76-writing-scene-preview notnotype/w76-scene-actions`（预览分支最新头 `d7b6c77e91`）：退出码 `0`，无冲突（合并树 `8aa859ac82c3fcad72d4a23aedb357834816e876`）。

### 改动文件清单（共 29 个文件）
- `packages/neuro-book/src/plugins/canon/web/pending-view.ts`
- `packages/neuro-book/src/plugins/canon/web/plugin.ts`
- `packages/neuro-book/src/plugins/workbench/shared/scenes.ts`
- `packages/neuro-book/src/plugins/workbench/web/titlebar/titlebar-source.ts`
- `packages/neuro-book/src/plugins/workbench/locales/zh-CN.json`
- `packages/neuro-book/src/plugins/workbench/locales/en-US.json`
- `packages/neuro-book/src/plugins/workbench/locales.test.ts`
- `packages/neuro-book/src/plugins/workbench/web/commands/scene-commands.test.ts`
- `packages/neuro-book/src/plugins/plot/shared/scenes.ts`
- `packages/neuro-book/src/plugins/plot/locales/zh-CN.json`
- `packages/neuro-book/src/plugins/plot/locales/en-US.json`
- `packages/neuro-book/src/plugins/plot/web/pages.ts`
- `packages/neuro-book/src/plugins/plot/web/plugin.ts`
- `packages/neuro-book/src/plugins/plot/web/beats/causal-hub.test.ts`
- `packages/neuro-book/src/plugins/plot/web/components/DecisionsPage.vue`
- `packages/neuro-book/src/plugins/plot/web/components/DecisionsPage.md`
- `packages/neuro-book/src/plugins/plot/web/components/HubBar.md`
- `packages/neuro-book/src/plugins/plot/web/components/beats/CausalHubPage.vue`
- `packages/neuro-book/src/plugins/plot/web/components/beats/CausalHubPage.md`
- `packages/neuro-book/src/plugins/plot/web/components/beats/CausalHubPage.dom.test.ts`（新增）
- `packages/neuro-book/src/plugins/plot/web/components/beats/ChapterArrangePage.vue`
- `packages/neuro-book/src/plugins/plot/web/components/beats/ChapterArrangePage.md`
- `packages/neuro-book/src/plugins/plot/web/components/beats/StoryBeatArrange.vue`
- `packages/neuro-book/src/plugins/plot/web/components/beats/StoryBeatArrange.md`
- `packages/neuro-book/src/plugins/plot/web/components/beats/StoryBeatNet.vue`
- `packages/neuro-book/src/plugins/plot/web/lab/CausalHubFixture.vue`
- `docs/specs/canon/author-ui.md`
- `docs/specs/plot/causal-net.md`
- `docs/specs/plot/chapter-arrange.md`

---

## 2. 定向测试与真实结果

全部通过 `~/.agents/bin/heavy --light --` 排队执行：
- 首轮（含设定、因果、编排）：
  1. `bun test packages/neuro-book/src/plugins/workbench/web/commands/scene-commands.test.ts packages/neuro-book/src/plugins/workbench/locales.test.ts`：**23 pass / 0 fail**（1392 expect calls）
  2. `bun test packages/neuro-book/src/plugins/plot/locales.test.ts packages/neuro-book/src/plugins/plot/web/beats/causal-hub.test.ts`：**3 pass / 0 fail**（2734 expect calls）
  3. `bun run --cwd packages/neuro-book test:vitest src/ui/menus/SceneActionStrip.dom.test.ts src/plugins/plot/web/components/beats/CausalHubPage.dom.test.ts`：**2 files, 7 pass / 0 fail**
- 撤销 `443bcf9bb5`（`2cf624376c`）后重跑因果与编排相关定向测试：
  1. `bun test packages/neuro-book/src/plugins/plot/locales.test.ts packages/neuro-book/src/plugins/plot/web/beats/causal-hub.test.ts`：**3 pass / 0 fail**（2734 expect calls）
  2. `bun run --cwd packages/neuro-book test:vitest src/plugins/plot/web/components/beats/CausalHubPage.dom.test.ts`：**1 file, 2 pass / 0 fail**
- 审查 5 处小改（`e74a857bff`、`76f0c97456`）后定向测试：
  1. `bun test packages/neuro-book/src/plugins/workbench/titlebar-menu.test.ts packages/neuro-book/src/plugins/workbench/locales.test.ts packages/neuro-book/src/plugins/plot/web/beats/causal-hub.test.ts`：**12 pass / 0 fail**（1186 expect calls）
  2. `bun run --cwd packages/neuro-book test:vitest src/ui/menus/SceneActionStrip.dom.test.ts src/plugins/plot/web/components/beats/CausalHubPage.dom.test.ts`：**2 files, 7 pass / 0 fail**

---

## 3. 2 倍真机与定稿并排对照图（11 张，左定稿 R2 / 右真机）

位于 `.agents/works/w00076-ui-fidelity-and-ux-overhaul/tasks/t22-canon-causal-arrange-scenes/artifacts/scene-actions-impl/`：
- `canon-1440-has-count.webp`（254 KB）：设定 1440 有数（2 条，未按下）
- `canon-1440-zero-count.webp`（158 KB）：设定 1440 没数（空书 0 条，计数槽透明等宽占位）
- `canon-1440-pressed.webp`（301 KB）：设定 1440 按下（底部面板打开停在待处理）
- `causal-1440-tab6-unselected.webp`（186 KB）：因果 1440 第六页签未选中（停在因果网）
- `causal-1440-tab6-selected.webp`（218 KB）：因果 1440 第六页签选中（内嵌待定与约束清单，六页签行保持不动）
- `causal-1440-dual-view.webp`（309 KB）：因果 1440 双视图打开（从第六页签点双视图先切回因果网再与编排并排）
- `arrange-1440-island-closed.webp`（370 KB）：编排 1440 右岛关
- `arrange-1440-island-open.webp`（380 KB）：编排 1440 右岛开
- `canon-760.webp`（203 KB）：设定 760 宽
- `causal-760.webp`（131 KB）：因果 760 宽（第一行六页签、第二行工具栏与纯图标双视图，间距 21px 无重叠）
- `arrange-760.webp`（229 KB）：编排 760 宽（容器 475px 触发第二档收短：双视图、剧情与节拍池、视图、新建均收为图标）

### 审查 5 处小改真机 2 倍验证图（3 张）
- `fix3-canon-badged-100px.webp`：设定景待处理带计数按钮 `min-width: 100px`（完整态 `0 / 2 / 12 / 99` 实测恒为 `x=1326, w=100, h=27`，紧凑态 `0 / 2 / 12 / 99` 恒为 `x=1372, w=54, h=27`，`0` 至 `99` 条零位移；`99+` 为 `107.36px`）
- `fix4-arrange-palette-to-causal-tab6.webp`：编排景下命令面板执行「打开待定与约束」后自动切到因果景并落在第六页签「待定与约束」（六页签行完整保留，切回编排景舞台与头栏按钮完好）
- `fix5-causal-selected-tab-hover.webp`（2 倍裁切三列并排：`2cf624376c idle` | `fixed idle (0px diff)` | `fixed hover`）：在 1440 宽真机实测选中页签三组样式值如下，修改后平时态与 `2cf624376c` 逐像素一致（`ImageChops.difference` 差异像素数为 `0`），悬停态无灰边、不叠 6% 灰底：
  - **`2cf624376c` 平时态**：
    - `border-color`: `rgba(0, 0, 0, 0)`
    - `background`: `rgba(0, 0, 0, 0) none repeat scroll 0% 0% / auto padding-box border-box`
    - `box-shadow`: `color(srgb 0.290196 0.227451 0.109804 / 0.09) 0px 1px 2px 0px, color(srgb 0.290196 0.227451 0.109804 / 0.06) 0px 2px 6px 0px`
  - **修改后（`08f782337b`）平时态**：
    - `border-color`: `rgba(0, 0, 0, 0)`
    - `background`: `rgba(0, 0, 0, 0) none repeat scroll 0% 0% / auto padding-box border-box`
    - `box-shadow`: `color(srgb 0.290196 0.227451 0.109804 / 0.09) 0px 1px 2px 0px, color(srgb 0.290196 0.227451 0.109804 / 0.06) 0px 2px 6px 0px`
  - **修改后（`08f782337b`）悬停态**：
    - `border-color`: `rgba(0, 0, 0, 0)`
    - `background`: `rgba(0, 0, 0, 0) none repeat scroll 0% 0% / auto padding-box border-box`
    - `box-shadow`: `color(srgb 0.290196 0.227451 0.109804 / 0.12) 0px 2px 6px 0px`（沿用 `.nb-ui-plate:hover` 原生轻浮影，不再叠 6% 灰底）
- 另经真机核对第 1 条：因果景「双视图」关闭时读屏名 `全书剧情双视图：与章节编排并排对照`，打开后读屏名 `全书剧情双视图：与章节编排并排对照，已打开`；全流程 `consoleErrors: []`、`pageErrors: []`。

真机浏览器走查零控制台报错（`consoleErrors: []`、`pageErrors: []`），三场景切换顶栏场景条位移 `0.00px`（`x=512.13, y=8, w=415.75`）。

---

## 4. 逐条对照（规范 4.2 做到 / 没做 / 与定稿差异）

### 4.2 第 1 条：设定「待处理」入口与三态命令
- **做到**：
  - 在 `nbook.canon` 发布公开状态 `nbook.canon/pendingActive`（底部面板可见且当前活动视图为 `nbook.canon.pending`），并绑定到设定景「待处理」按钮的 `toggled`。
  - 严格三态单测与真机验证通过：面板关着→打开并切待处理；面板开在「改动记录」→只切回待处理不收起；已在待处理→收起。
  - `0 ↔ N` 零位移真机实测通过：`xingxia`（2 条）与空白书（0 条）按钮框均为 `x=1329.5, w=96.5, h=27`，左侧工具右缘恒为 `1316.5`（位移 `0.00px`）。
  - 读屏名对齐 notes 2.2：`待处理，2 条` / `待处理，2 条，面板已打开` / `待处理，当前无待处理项`。
  - 同步更新 `docs/specs/canon/author-ui.md`。
- **没做**：无。
- **与定稿差异**：
  - 按钮自然宽实测 `96.5px`（大于 `min-width: 90px`）；`0` 与个位数间 `0.00px` 位移，若待处理数达两位数（如 `12`）或 `99+`，`min-width: 17px` 计数槽会微增 3–6px。
  - 三态直接复用 `nbook.view.toggle-scene-view`（已具面板三态逻辑），未额外新建 `nbook.canon.toggle-pending` 命令。

### 4.2 第 2 条：因果「待定与约束」第六页签与「双视图」
- **做到**：
  - 从因果景 `titlebarActions` 移除旧 `decisions` 按钮，将「待定与约束」并入 `CausalHubPage` 左侧 `role="tablist"` 第六页签（左侧 `1px×13px` 细竖线），挂等宽待定数徽标（`0` 隐藏）与 `5×5px` 暖橙到期圆点；读屏名对齐 notes 2.3（`待定与约束，9 条待定，含已到期项` / 无到期项去掉后缀）。
  - `DecisionsPage` 支持 `hub: true` 内嵌渲染（无独立页头、页签行不被顶掉、一步返回）；`nbook.plot.open-decisions` 在因果景切到第六页签，IDE 模式仍开独立页。
  - `ArrowLeft` / `ArrowRight` / `Home` / `End` / `Enter` / `Space` 键盘导航可用；在第六页签点「双视图」先切回「因果网」再并排。
  - 头栏最右端预留单按钮「双视图」（短标签 `双视图`，读屏名 `全书剧情双视图：与章节编排并排对照`）；`W >= 860px` 单行排开，`W < 860px` 六页签占第一行、工具栏与纯图标「双视图」占第二行，且修复了 `StoryBeatNet` 窄屏覆盖 `--hub-end-pad` 导致的按钮重叠（760 宽实测间距 `21px`）。
  - 同步更新 `docs/specs/plot/causal-net.md`、`CausalHubPage.md`、`DecisionsPage.md`、`HubBar.md`。
- **没做**：
  - notes 2.4 中的「窗口 `< 800px` 时双视图改为上下平分」未做：分屏方向归属编辑区布局内核（涉及禁止修改的 `plugins/editor/web/area.ts` 与 `state.ts`）。
- **与定稿差异**：
  - 内嵌「待定与约束」页签采用与伏笔轴/知情表/目标表一致的 `HubBar`（搜索与 `+ 新建待定` 在岛头右端、筛选栏与裸 `在看` 在正文首行），未采用定稿占位稿中的正文大标题行。
  - 在因果景打开「双视图」后，外壳将右侧新拆出的带标签条编辑组（章节编排）识别为最右编辑器标签栏，因此处于按下态的「双视图」按钮渲染在右侧编辑组标签栏最右端（整屏唯一、不重复），而不是停留在左侧因果网头栏内；改变该归属需修改禁止触碰的 `WorkbenchShell.vue` / `EditorGroup.vue`，故保持既有归属。

### 4.2 第 3 条：编排「双视图」与「剧情与节拍池」
- **做到**：
  - 编排主画布头栏右端顺序为 `双视图`（短标签 `双视图`，读屏名 `全书剧情双视图：与因果网并排对照`）+ 最右端 `剧情与节拍池`（`剧情与节拍池` / `剧情与节拍池，已打开` / `剧情与节拍池，浮窗已打开`）。
  - 按编排容器宽实现 `720px / 560px` 两级收短：`>= 720px` 全展、`560–720px` 先收两枚场景按钮为纯图标、`< 560px` 再收 `视图` 与 `新建` 为纯图标（760 宽容器 `475px` 实测全部图标化且无横向滚动）。
  - 同步更新 `docs/specs/plot/chapter-arrange.md`、`ChapterArrangePage.md`、`StoryBeatArrange.md`。
- **没做**：同第 2 条，`< 800px` 双视图上下平分未动（属编辑区拆分内核）。
- **与定稿差异**：无视觉或位置偏差。

### 4.2 第 4 条：写作待挑稿子状态补齐
- **已撤回（交由预览分支并入的写正文分支承担）**：
  - 原提交 `443bcf9bb5` 曾在 `packages/neuro-book/src/plugins/plot/web/plugin.ts` 发布 `nbook.plot/hasPendingDrafts` 与 `nbook.plot/pendingDraftsCount`。
  - 因预览分支 `notnotype/w76-writing-scene-preview`（`2e7a176001`）已并入写正文分支，其中已完整实现 `nbook.plot/hasPendingDrafts`、右岛「稿子」页签与打开直达，且与本分支在 `plot/web/plugin.ts` 冲突，已通过 `git revert`（新提交 `2cf624376c`）完整撤掉 `443bcf9bb5`（一并移除无人读取的 `pendingDraftsCount`）。
  - 核查文档提交 `3e78d30c92`：未包含这两个状态的文字，无需追加文档回退。
  - `git merge-tree --write-tree notnotype/w76-writing-scene-preview notnotype/w76-scene-actions` 核对退出码 `0`（零冲突）。
- **未动**：因果第六页签、编排、设定三部分实现与文档均未改动。

---

## 5. 共用组件对 IDE 模式的影响核对

- `StoryBeatArrange.vue`：`560px` 工具收短仅在 `sideHosted`（编排景）生效，IDE 模式仍按 `760px` 只收 `新建` 文字，行为与外观不变。
- `StoryBeatNet.vue`：新增的 `.bn.is-narrow .bn-head.is-hub` 仅作用于 `is-hub`（因果景），不影响 IDE 模式。
- `DecisionsPage.vue`：`hub` 为可选布尔值，IDE 模式未传入时保持原 `PageHead` 与布局完全不变。
- `SceneActionStrip.vue` / `titlebar-source.ts`：IDE 模式不渲染场景动作条（真机切回 IDE 实测 `sceneActionStripCount: 0`）。

---

## 6. 进程清理确认

- 已停止 5304–5306 开发服务与全部无头浏览器进程。
- 复查端口 `5304 / 5305 / 5306`：`PORTS_5304_5306_CLEAR`（无监听）。
- 复查进程列表：`NO_LEFTOVER_PROCS`（零残留服务与 Chromium 进程）。
