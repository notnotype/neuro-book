# 06 自家组件能不能直接放进文档页

调研日期 2026-12-20，只读代码。路径都相对仓库根（主工作区 master）。结论分四档：直接能用 / 包一层假数据 / 要用官网那套假宿主 / 不值得搬。

## 0 先说结论（细节在后面各节；实测都在第 10 节）

- **能直接放进文档页的**：nb-ui 基础组件、nb-agent-ui 的整个对话视图（含审批卡、提问卡、计划批准卡、停靠区、DiffView，只要喂 `ctx.pendingInputs`）、nb-markdown 只读显示、nb-form、nb-time（纯计算）。条件：Vite + Tailwind v4 + 装 nbook 主题；组件包发的是源码。
- **包一层假数据就能用的**：canon 的展示组件（条目文字、来历、读取位置、人物卡、修订、章节树）、plot 的 SecretsMatrix/NodeBand/GoalGroup、引导的 StepAi 与整个 OnboardingWizard、模型设置的两页。这些全是 props 驱动，Lab 夹具里有现成假数据，多数夹具本身不依赖后端。我实际渲染了 canon 4 件、plot 3 件、引导、模型设置页、审批卡，控制台零报错。
- **最大的发现**：nb-canon 的整个世界引擎（折叠计算、来历、待处理诊断、渲染主文字）能在浏览器里跑，回放《星瑕》11 次写入约 0.3 秒，算出与应用一样的数；缺口只是 `WorldService` 没从公开 exports 里导出无 `node:` 的版本，绕开约 60 行。
- **要用官网那套假宿主的**：写作编辑器（TipTap、Monaco、批注）、工作台外壳、资源管理器、星璃整套对话页，约 2000 行假宿主加 1.4 MB 异步块；plot 与 canon 的整页（Host 类）要自做 `CanonClient`/`PlotClient` 假客户端。
- **不值得搬**：写入类界面（编辑字段、新建条目）、`connect-ai.ts` 的真连接流程、完整因果网与章节编排（交互状态多，建议截图或新做小展示）、行内 AI 改写（没搜到这个功能）。
- 官网首页的《灰塔制图师》与应用样书《星瑕》是两份数据；Lab 里的 canon 手写数据与《星瑕》种子有出入，文档要抄事实请用第 9 节。

## 1 官网首页是怎么把真工作台搬上静态页的

### 1.1 做法
- 构建：`packages/neuro-book/vite.site.config.ts` 独立构建到 `dist/site/`。根目录是 `src/site/web`，Vite 插件只有 `@vitejs/plugin-vue` 和 `@tailwindcss/vite`；唯一的别名是 `^nbook/ → packages/neuro-book/src/`（第 21 到 25 行）。**没有任何后端，也没有应用的插件运行时**。
- 样式：`src/site/web/tailwind.site.css` 先导入 Tailwind 的 theme/utilities，再导入 `nb-ui/tailwind.css`、`nb-agent-ui/tailwind.css`、`nb-markdown/tailwind.css`，然后用 `@source` 把 `plugins/{workbench,editor,explorer,markdown,agent}/{web,shared}` 和 `src/ui` 扫进来，`@source not` 排掉 `plugins/lab`、`plugins/*/web/lab` 与测试。
- 入口 `main.ts` 只有 7 行：导入样式与 `@notnotype/nb-ui/themes/nbook`，挂 `App.vue`。首页 `HomepageSanctum.vue`（4793 行，手写的叙事页）用 `defineAsyncComponent` 懒加载 `HomepageDesk.vue`（第 82 行）。

### 1.2 真的搬上去的东西（`HomepageDesk.vue`，1496 行）
直接 import 应用里这些插件的前端源码（经 `nbook/plugins/...` 别名，不是公开 API）：
- 工作台外壳：`workbench/web/components/{WorkbenchSurface,WorkbenchPanelHead,WorkbenchToolStrip,WorkbenchRegionStrip,WorkbenchDragFeedback,WorkbenchCommandPalette}.vue`，布局纯函数 `workbench/web/state/*`、`@notnotype/nb-workbench-layout`（HomepageDesk.vue 第 18、55 到 77 行）。
- 编辑器区：`editor/web/{area,components/EditorGroup,EditorGroupHead,EditorHost,tab-menu}`，Markdown 编辑器 `markdown/web/components/MarkdownControl.vue` 与 Monaco `editor/web/components/MonacoControl.vue`（后两者异步，第 246 到 247 行）。
- 资源管理器：`explorer/web/components/FilesExplorerView.vue` + `controller`（`desk-explorer.ts`）。
- 星璃对话：`@notnotype/nb-agent-ui` 的 `AgentConversationView`、`AgentMessages`，加 `agent/web/components/{EvalDetail,SubagentCard,SubagentsEntry}.vue`（HomepageDesk.vue 第 10 到 12、23 到 29 行）。

### 1.3 假宿主替掉了什么
- **文件服务**：`site-memory-files.ts`（573 行）实现 `FilesService` 接口（列出、监视、identify、读写、基线保存），文件全在内存里；`desk-blobs.ts`（102 行）给上传的图片补 Blob 与 object URL。
- **编辑器菜单**：`site-desk-host.ts` 的 `createSiteEditorMenus`（第 25 到 50 行）替代 Lab 的 `lab-editor-menus`。
- **Agent 对话**：`createSiteLyraContext`（第 186 行起）手写 `AgentConversationContext`，`siteAgentServices()` 三个函数全是空实现；`desk-lyra.ts`（610 行）是第四幕的“受控状态机”，用真实的 `MessageView`、`PendingInputView` 等类型喂数据，不造假视图。
- **文字（i18n）**：`createHostTextEngine` 登记 editor/files/markdown/explorer/agent/workbench 六个插件的文案目录（HomepageDesk.vue 第 118 到 125 行）。
- **其它**：命令注册表、`provideMarkdownHost(nbookMarkdownHost(...))`、`syntaxCatalogKey` 给空实现、`markdownAssetsKey`、`editorMenusKey`、`subagentStoreKey`、`toolActionKey` 逐个 `provide`；布局文档 `LayoutDoc` 放内存，`apply()` 照抄产品的布局 store 的步骤。
- 假宿主合计：`site-desk-host.ts` 242 + `site-memory-files.ts` 573 + `desk-blobs.ts` 102 + `desk-explorer.ts` 131 + `desk-editing.ts` 238 + `desk-lyra.ts` 610 + `desk.ts` 85 ≈ **2000 行**，再加 `HomepageDesk.vue` 自己约 1500 行装配代码。w00056 t09 计划当初估“约 200 行”，实际远超。
- 历史：开发时先放在 Lab 草稿里，用 Lab 夹具；t09 去 Lab 化后 `src/site/web/` 对 `plugins/lab/` 与 `plugins/*/web/lab/` 零导入（`.agents/works/w00056-homepage-rewrite/tasks/t09-standalone-site-and-launch/plan.md` 第 21、49 行）。该计划量得 `HomepageDesk` 传递依赖 **71 个 `nbook/...` 内部模块**。

### 1.4 产物体积
`packages/neuro-book/dist/site/`（现成产物，文件日期 12 月 9 日，比源码最后一次改动 12 月 20 日旧，数字只作量级参考）：
- 全部文件（不含 .gz）约 **10.0 MB**；JS 合计 7.99 MB（gzip 约 2.33 MB），CSS gzip 约 112 KB。
- 首屏入口：`index-Bsje0Rko.js` 259 KB（gzip 88 KB）+ `index-CB4JZQFh.css` 320 KB（gzip 52 KB）；`index.html` 只预加载 vue 导出助手、`sample`、`product` 与 preload-helper 四个小块。
- 活工作台懒加载块：`HomepageDesk-*.js` 1.376 MB（gzip 420 KB）+ CSS 176 KB（gzip 26 KB）；`MarkdownControl-*.js` 408 KB（TipTap/ProseMirror）；`syntax-catalog-*.js` 883 KB；`ContextMenu-*.js` 177 KB；Monaco 相关 `editor.api2` 2.55 MB、`floatingMenu.contribution` 1.04 MB、`editor.worker` 280 KB、`json.worker` 409 KB、codicon 字体 122 KB。
- 图片与字体：13 张 WebP 约 800 KB（plan 记 795.5 KB）。
- 首屏预算（t09 计划第 88 行）：入口 JS gzip ≤ 90 KB，且 `scripts/check-site-dist.ts` 断言入口不含 ProseMirror/TipTap/Monaco/`marked`；这些都在懒加载块里。

### 1.5 刻意没搬的
- 设定（canon）、剧情（plot）：首页工作台只有两个侧栏名字（`sample.ts` 第 192 行 `VIEWS`，`CANON_GROUPS` 在第 209 行只是一组名字），没有真视图。
- 插件内核（`nb-runtime`）、浏览器宿主（`nb-host`）、RPC、SQLite、模型服务、设置页、引导页、登录：一概没有。
- Lab：`tailwind.site.css` 的 `@source not` 与 `check-site-dist` 的开发标记检查保证产物不带 Lab 与本机路径。
- `ShowcaseCanon.vue`（1201 行）、`ShowcaseAgent.vue`（763 行）、`ShowcaseTwoTrees`、`ShowcasePlugins`、`ShowcaseSovereignty`：**这些不是产品组件**，只 import `vue` 与本地 WebP，是手绘 SVG 加硬编码文案的叙事插画（ShowcaseCanon.vue 第 1 到 17 行：“零 UI 元素：无圆角卡片框…”）。要复用的是首页那台“活工作台”，不是这些 Showcase。

### 1.6 首页样例作品不是《星瑕》
首页桌面用的样例是《灰塔制图师》（`sample.ts` 第 1 行与 `BOOK_TITLE`，人物艾莉丝、守门人，地点霜港与灰塔，五章正文），写在 `src/site/web/sample.ts` 里；应用里第一次打开的样例作品是《星瑕》（见第 9 节）。两份故事互不相通，文档页如果要“同一本书贯穿”，得选一边。

### 1.7 迁移到文档站的难处
- 依赖是“源码级”的：`nbook/` 别名指向 `packages/neuro-book/src`，该包 `private: true`、没有 `exports`，只能靠别名或相对路径引用，不能 npm 安装。
- 文档站如果在 monorepo 内（`packages/nb-site-docs` 之类），可以照抄 `vite.site.config.ts` 的别名；若在仓库外就得先把用到的 71 个模块抽成包，代价大。

## 2 nb-ui：基础组件（直接能用，有三个条件）

- 路径 `packages/nb-ui`。`package.json` 没标 `private`，按 ADR 0029 发布“源码”：`exports` 全指向 `./src/*.ts`、`./themes/*/index.ts`，没有预编译产物；README 写明由宿主的 Vite 与 Tailwind v4 编译（`packages/nb-ui/README.md` 的“安装”“宿主里的样式”）。是否已在 npm 上我没联网核对。
- 入口：`@notnotype/nb-ui/components`（Button、Input、Select、Tabs、SegmentedControl、Switch、ModalDialog、Popover、DropdownMenu、QuickPick 等，清单在 `src/components/index.ts`）、`./composables`、`./tailwind.css`、`./tokens.css`、`./themes/nbook`、`./colorway`。
- 样式怎么带（`src/tailwind.css` 头注释 1 到 50 行）：宿主自己跑 Tailwind v4，先声明层序 `@layer theme, base, components, utilities;`，再 `@import "tailwindcss/theme.css" layer(theme)`、`utilities.css layer(utilities)`，最后 `@import "@notnotype/nb-ui/tailwind.css"`；不带 preflight（reset 归宿主）；nb-ui 自己 `@source` 扫组件，图标走 `@iconify/tailwind4`（`i-lucide-*`）。官网首页 `tailwind.site.css` 就是这样写的。
- 三个条件：1）要 Vite + `@vitejs/plugin-vue` + `@tailwindcss/vite`（VitePress 底下是 Vite，应当可行，**我没装 VitePress 实测**，推断）；2）要装主题：`import "@notnotype/nb-ui/themes/nbook"` 加 `applyColorwayVars(document.documentElement, nbookTheme.colorways["nbook-light"|"nbook-dark"])`，并在根上写 `data-nb-theme="nbook"`、`data-nb-appearance`（`src/theme/theme-store.ts` 第 54 到 62 行）。我没装主题时组件能渲染但开关、按钮是无底色的（实测 a.png）；3）别的包里 `i-lucide-*` 用在动态类名里时，宿主要给自己的 `@source`，否则个别图标是黑方块（实测：模型设置页的“检测协议”图标）。
- 暗色：把 colorway 换成 `nbook-dark`、`data-nb-appearance="dark"` 即可，官网首页 `HomepageSanctum.vue` 第 570 到 590 行就是这么切的。
- 文案：组件缺省文案走翻译端口，没有宿主时是中文缺省端口（README“界面文字”），不用注册也行。
- Lab 里的示例：`packages/neuro-book/src/plugins/lab/web/fixtures/nb-ui/`（19 个文件，`controls.ts`、`feedback.ts`、`form.ts`、`display.ts`、`layout.ts`），每个组件还有同名 `.md`（属性与交互说明，可直接做文档素材）。结论：**直接能用**。

## 3 nb-agent-ui：对话视图、审批、提问（直接能用，数据现成）

- 路径 `packages/nb-agent-ui`（依赖只有 nb-ui、nb-layout，peer 是 vue）。`./vue` 出 `AgentConversationView`（整个对话：消息、过程折叠、停靠区、输入框、状态栏）、`AgentMessages`、`AgentSessionList`、`AgentRequestTrace` 等。数据只有两个：`ctx`（整个会话的受控快照，`createAgentContext()` 造）与 `registry`（`createAgentViewRegistry([...builtinContributions])`），宿主处理 `@action` 回写新的 `ctx`。包 README“宿主接入”有 50 行最小接法。
- **审批卡、提问卡、模式切换卡、停靠区、DiffView 都不是单独导出的组件**，是 `AgentConversationView` 内部按 `ctx.pendingInputs` 画的：`kind: "approval"` 画 `wizard/AgentApprovalWizard.vue` 加 `AgentDiffView.vue`，`"question"` 画 `AgentQuestionWizard.vue`，`"mode-switch"` 画 `AgentModeSwitchWizard.vue`；带 `async: true` 的事项进 `AgentDock.vue`（停靠区，`AgentConversationView.vue` 第 638 行）。内部零件另经 `@notnotype/nb-agent-ui/lab` 取，但“形状随时会变”。
- 实测（第 10.1 节）：喂 `pendingInputs` 后，审批卡（带行内/两栏 diff、“批准”“本会话都批准”“以后都允许”“拒绝”）、单选提问卡、计划批准卡、停靠档的子代理审批全都渲染出来；点“批准”发出 `wizard.state`、`input.submit` 两个 action，控制台零报错。要的假数据就是 `PendingInputView` 的几行 JSON。
- 现成假数据：`packages/neuro-book/src/plugins/lab/web/fixtures/nb-agent-ui/data.ts`（449 行）只 import `@notnotype/nb-agent-ui`，可整份绝对路径引用或复制：`conversationContext()`、`longConversationMessages`（含读文件、改文件、压缩、出错重试，示例书是“林默修表”不是星瑕）、`runningConversationMessages`、`streamingMessages`、`answerMessages`。审批与提问的样本在同目录 `view.scenes.ts` 第 40 到 66 行（`editApproval`、`shellApproval`、`PERSPECTIVE`、`FORESHADOW`、`CHARACTER` 表单题、`modeSwitchPlan`），场景 id 见该文件 392 到 418 行（`approval-edit`、`approval-long`、`approval-batch`、`ask-choice`、`ask-multi`、`mode-switch-plan`、`approval-shell`）。这些常量没导出，要复制。`harness-replay.ts`（417 行）是真实内核日志回放成消息的样本。
- 文档里想用星瑕的话：消息文字要自己写，类型照 `MessageView`、`PendingInputView`。官网首页的 `desk-lyra.ts` 已经有一套“星璃”的对话（用的是《灰塔制图师》）。
- 不需要的东西：宿主注入的 `renderers`（Markdown 显示、提示词编辑器）可以不给（缺省纯文字），给的话直接用 `@notnotype/nb-markdown` 的 `MarkdownDisplay`（官网首页就这么用，`site-desk-host.ts` 第 56 到 62 行）；`services` 三项都可空。
- 包一层的估算：一张审批卡演示约 40 行（theme 之外），一整个对话页约 60 行。

## 4 世界引擎视图（canon）

### 4.1 界面组件：展示层是纯 props，数据层要世界读取
路径都在 `packages/neuro-book/src/plugins/canon/web/`。文案走 `useCanonText()`，宿主要注册 `nbook.canon` 目录（6 行：`createHostTextEngine`、`register`、`provideHostText`，抄 `lab/canon-text.ts`）。展示组件的数据全是 props（已整形的视图模型），不碰 RPC；名字带 `Host` 的才接世界读取（`EntryPageHost.vue` 2186 行，props 要 `world: CanonWorld`，`entry-page/EntryPageHost.vue` 第 91、147 行）。

| 组件（`components/` 下） | 画什么 | 数据来源 | 要补什么 | 档 |
|---|---|---|---|---|
| `text/EntryText.vue` | 条目主文字，`<V of=…>` 取值、条件、引用、“改过”标记 | props `blocks`（= nb-canon `AuthorBlock[]`，`text/entry-text.ts` 第 11 到 15 行直接引用 `AuthorValue`）、`self`、`marks` | `provideCanonText`；blocks 可由 `service.render()` 给 | 包一层假数据（约 15 行），或接浏览器里的引擎（4.2） |
| `groups/OriginList.vue` | “存款是怎么来的”来历列表 | props `rows: OriginRow[]`（`rows.ts` 第 14 行；`originRows()` 第 123 行可把 `service.origins()` 的输出换成行） | 同上 | 包一层假数据（约 10 行手写，或 20 行转换） |
| `entry-page/ViewPointPicker.vue` | “在看 第 2 章末尾”读取位置选择器 | props `chapters`、v-model `position/planned/line` | 同上 | 直接能用（实测，约 8 行） |
| `groups/CharacterCard.vue`（551 行） | 人物资料卡：资料、现在的状态、性格等段落、立绘 | props `facts/condition/passages/portrait` | 同上，立绘要 `provideSampleImages()`（`lab/canon-images.ts`） | 包一层假数据（约 25 行） |
| `groups/PanelView.vue`、`LookCard.vue`、`FieldTable.vue`、`PlotList.vue`、`ReferrerList.vue` | 数值面板、形象、字段表、情节列表、谁在这 | props | 同上 | 包一层假数据 |
| `revisions/RevisionsView.vue`、`ChangePage.vue` | 修订列表（“记变化”的历史）、一条剧情变更 | props `RevisionRow[]`、`ChangeModel`（`revisions.ts`、`change.ts`） | 同上 | 包一层假数据 |
| `chapters/ChaptersView.vue`、`entries/EntryTree.vue` | 章节编排树、条目树 | props + `@notnotype/nb-tree/vue` 的 `VirtualTree` | 同上，nb-tree 同包内 | 包一层假数据 |
| `entry-page/EntryPage.vue`（685 行） | 条目页外壳（页头、分页标签、读取位置） | props，插槽放分页内容 | 同上 | 包一层假数据 |
| `entry-page/EntryPageHost.vue`、`revisions/*Host.vue`、`CanonWriteLine.vue` | 真实条目页、修订页、写入栏 | `CanonWorld`（`web/world.ts`，包 `CanonClient` 的读取层）、RPC、写入 | 一个浏览器内的 `CanonClient` 适配，写入面全禁 | 要用假宿主（推断约 200 到 400 行，没实现，见 4.2） |
| 编辑类（`editing/*`、`text/EntryTextEditor.vue`、`NewEntryDialog`） | 改字段、改主文字 | 写入服务 | 世界写入 | 不值得搬（文档页不需要写入） |

- “某一章时的状态”：`WorldService.entry(id, position, mode)` 的输出，位置 `{kind:"chapter",chapter,edge}`；“时间线”“世界线”：`time(...)`、`lines()` 与 `ViewPointPicker` 的线选项（`lineOptions`）。这些**计算**在 nb-canon 里，**界面**除 ViewPointPicker 外没有独立的“时间线/世界线”展示组件，故事时间轴在 `plugins/plot/web/components/beats/`（见第 5 节）。
- Lab 夹具（canon）：`web/lab/*.scenes.ts` 共 1181 行，场景数据都是写死的 props，**没有后端依赖**，是现成的假数据来源：`groups.scenes.ts`（CharacterCard、LookCard、OriginList、PanelView、FieldTable、PlotList，第 14 到 40 行有存款来历、字段行、情节行）、`text.scenes.ts`（EntryText 的 `blocks`，第 15 到 40 行）、`entry-page.scenes.ts`（EntryPage、ViewPointPicker、`chapters`）、`revisions.scenes.ts`（修订）、`chapters.scenes.ts`、`entries.scenes.ts`。**警告**：这些数据是手写的“星瑕风格”，与种子数据不一致（例如“17 岁”“所属 对策委员会魔法少女部”“星家老宅”“甜食，尤其是妹妹做的布丁”“被扒手偷了”“存款 2,400”“第三魔法学院”都不在 `xingxia-prototype.json` 里）。文档要抄事实，用第 9 节或浏览器里引擎算的值，别抄这些。

### 4.2 能不能把 nb-canon 的折叠计算整段搬进浏览器：能，实测通过
- 先说挡路的东西：`packages/nb-canon/package.json` 的 `exports` 有五个入口。主入口 `.` 与 `./schema` 不碰 `node:*`（我用 grep 在 `src` 里除 `src/node/` 外没搜到 `from "node:"`/`"bun:"`）；`./node` 是 Bun 里的日志存储（`node/files.ts` 用 `node:fs`，`node/log.ts` 第 16 行与 `node/cache.ts` 第 6 行用 `node:path`）；`./sample` 只是静态导入 JSON，浏览器可以用。
- monorepo-boundaries 与应用的 `architecture.test.ts` 说“浏览器代码运行时只引 `./schema`，Vite 开发模式下主入口的依赖加载不了”。我在 Vite 8.1.4 里**构建与开发服务两种都试了**，主入口、`./schema`、`./sample`、`@notnotype/nb-time` 全部能加载，控制台零报错（第 10.2 节）。可能该提醒针对应用自己的 dev 预构建配置，我没有复现它；文档站要不要守这条约定是你们的定。
- 真正的缺口是 `WorldService`（`src/service/service.ts`，纯函数式服务，第 3 行写明不引 `node:*`）只从 `./node` 子路径导出，而 `./node` 的入口顺带拉 `node:fs`。绕开的做法（我实测过）：1）不走 `exports`，用绝对路径或别名直接引 `packages/nb-canon/src/service/service.ts`（会被包的 `exports` 限制，需要在文档站里写别名）；2）把 `node:path` 别名到 `path-browserify`（仓库根 `node_modules` 里已有）——`service.ts` 第 29 到 31 行引了 `../node/log`、`../node/cache`，它们只用 `join`、`dirname`；3）给 `ServicePorts` 写内存的 `files`（`LogFiles` 7 个方法）和 `lock`（1 个方法），约 20 行；4）`digest` 要同步，浏览器的 `crypto.subtle` 是异步的，我用了一个 8 行的 FNV 假摘要（只用于演示，不能当 SHA-256）；5）`reducer`（小模型归纳）注入种子里的 `reductions` 查表。
- 实测结果：把 `loadXingxiaSample()` 的 11 次写入用 `toRequest()` 逐次 `publish`，浏览器里 **275 到 311 毫秒**回放完，读出的值与应用一致：第 2 章末尾星瑕 存款 24,500、魔力 3,110、身体 女、样子 哥哥；待处理 1 条 `check-mismatch`，computed 21,500；`origins(存款)` 给出初值 41,800（“按第 1 章正文‘账户余额 41,800’定”）、办卡 21,800（原文“存进两万联邦币”）、蛋糕 21,500（估计“正文没写价钱”）、核对点 k2 写 19,800 不符、工资 +3,000 到 24,500。`service.render()` 给出的 blocks 喂给 `EntryText`，画出“现在：样子：哥哥。魔力 3,110/12,000，存款 24,500 联邦币”（d.png）。体积：只含引擎的页面 816 KB 原始、249 KB gzip（含 marked、micromark、acorn）。
- 结论：**“真计算”可行**，代价是 3 件小事（别名、path 垫片、内存端口，合计约 60 行）加一个“不在公开 exports 里”的深引用，建议文档站另提需求让 nb-canon 导出一个无 `node:` 的 `./service`（建议，不是现状）。
- 种子 JSON 里还有预算好的 `results`（7 个读取位置的全部条目状态）与 `receipts`（11 次修订的改动清单），不跑引擎也能直接当静态数据用；两者与引擎有 2 处出入（见 9.6）。

## 5 剧情视图（plot）

路径 `packages/neuro-book/src/plugins/plot/web/`，文案 `usePlotText()`，要注册 `nbook.canon` 与 `nbook.plot` 两个目录（`lab/plot-text.ts`，同样 6 行）。

| 组件（`components/`） | 画什么 | 数据来源 | 档 |
|---|---|---|---|
| `SecretsMatrix.vue`（186 行） | 谁知道什么：一行一个秘密、列是人、读者、打算怎么揭；`compact` 是窄版 | props `rows: SecretRow[]`、`people`、`names`、`chapters`（章号表 `Map`，Lab 里自己造）、`now` | **包一层假数据（实测，约 20 行）**，数据用 Lab 现成的 |
| `NodeBand.vue` | 一条伏笔的埋、呼应、回收节点带 | props `nodes`、`chapters`、`now` | 包一层假数据（实测） |
| `GoalGroup.vue` | 角色目标与对别人的态度 | props `goals`、`attitudes`、`names`、`chapters` | 包一层假数据（实测） |
| `PeoplePicker.vue`、`ReadFailure.vue` | 选人、读失败提示 | props | 包一层假数据 |
| `KnowingView.vue`、`PointView.vue`（`props.reads.useExternal("person"/"point", …)`）、`ExperienceTab.vue`、`CharacterGoalsTab.vue`（`props.client.call("experience"/"goals", …)`） | 人物页的“知道什么”“经历”“目标”分页、秘密条目页的“谁知道” | canon 读取层（`ComponentViewContext`、`reads`）与剧情 RPC 客户端 `client` | 要用假宿主（或不搬） |
| `SecretsPage.vue`、`GoalsPage.vue`、`DecisionsPage.vue`、`LedgerPage.vue` | 整页：谁知道什么（可写）、目标表、待定与约束、伏笔账本 | props `client`，里面 `client.call("secrets"/"goals"/"decisions"/"ledger", …)` 加 `client.canonRead("findEntries", …)` | 要用假宿主：做一个返回 Lab 那几组行的假 `client`（推断约 150 行，没做） |
| `beats/CausalNetPage.vue`、`StoryBeatNet*.vue`、`StoryBeatArrange*.vue`、`ChapterArrangePage.vue`、`ChapterCheatView.vue` | 因果网、章节编排、章节速览 | 世界读取 + 大量交互状态，Lab 有 `beat-sample.ts` 等样本 | 要用假宿主（Lab 有现成 `lab/beats.scenes.ts`、`beat-fixtures.ts` 样本，有些场景不依赖后端，我没逐个试） |

- 样例数据：`lab/fixtures.ts` 第 14 到 41 行的 `names/rows/people/goals/attitudes/candidates` **用的就是星瑕剧情样本**（彗、星瑕、星瑾、父母、魔法精灵；k1 到 k4 四个秘密，星瑾“忘了”“信错了：哥哥那几年不想回家，也不想管她”），与 `xingxia-plot.ts` 一致（实测页面输出：“哥哥就是星瑕 保密 … 读者：知道，第 1 章第 8 段起 … 第 1 章明说（已写）”“那几年哥哥是被软禁 … 什么时候让星瑾知道那几年的事：还没定，第 3 章到期”“父母没有死 绝密 … 第 3 章明说 双王”）。表里只有 4 个秘密（缺“软禁处留着的是魔偶”）。
- 伏笔、检查（待处理诊断）的独立展示：`LedgerPage.vue` 是伏笔账本整页（走 `client.call("ledger")`），没有单独“伏笔卡”，单条伏笔只有 `NodeBand` 的节点带；检查靠 canon 的待处理列表（`revisions/PendingView.vue`，props 驱动，Lab 有 `PendingViewFixture.vue`）。
- 剧情的**计算**在 `plot/core/author/*.ts`，只依赖 `@notnotype/nb-canon/schema` 类型与插件自己的 `core/`（`secrets.ts` 第 9 到 18 行），输入是 nb-canon 的 `CanonReadView`；浏览器里引擎能给，但开发样例里的剧情层要先用 `writePlotSample` 的写入（引用 `plugins/plot/shared/declarations`，没试）。结论：想要“剧情数据真算”要约几百行，不值得，建议用 Lab 的现成行。

## 6 首次打开的引导与模型设置页

### 6.1 引导（`plugins/onboarding/web/components/`，规范 `docs/specs/onboarding/first-run.md`）
- `OnboardingWizard.vue`（整个五步：外观与语言、登录、偏好、连接 AI、收尾）与 `StepAi.vue`（559 行）、`StepAppearance.vue`、`StepPreferences.vue`、`StepFinish.vue`、`StepAccount.vue`：**props 驱动**，只有 `view`（`Omit<OnboardingView,"message">`，`onboarding.ts` 第 144 行）、`error`、`accountSlot` 三个属性，事件向上发。运行时 import 只有 nb-ui、`connect-ai.ts` 里的 `PROVIDER_OPTIONS`（常量）、`../text`；`connect-ai.ts`、`onboarding.ts` 的重依赖（nb-runtime、模型合同、设置）全是 `import type`。
- `connect-ai.ts`（`createConnectAi`）是真连接流程：建服务商、写密钥、测连通、绑定主力角色，走 `ModelsRemote` RPC，**别搬**；文档只需要 `ConnectView` 的形状：`{mode:"choose"|"form", provider, secret, phase:"idle"|"working"|"connected"|"failed", failure, connected:{ms,providerName,reference,bound,keptMain}}`（`connect-ai.ts` 第 50 到 69 行）。
- 实测（第 10.3 节）：只给 `view` 与 `nbook.onboarding` 目录，`StepAi` 的三种状态（三张方式卡片、六格服务商加密钥框、“已连通（420 毫秒）· DeepSeek 已设为默认写作帮手”）与整个 `OnboardingWizard`（第 1 步外观、第 4 步连接 AI）全部渲染，控制台零报错。主题缩略图用 `onboarding/web/theme-thumbnails.ts`（6 套主题的 webp，约 14 张）。
- Lab 夹具：`onboarding/web/lab/fixtures.ts`（142 行）第 19 到 58 行有完整的 `base` 视图与 `CHOOSE`、`form()` 状态；全部不依赖后端。结论：**包一层假数据**（约 30 行：视图对象加文案目录），`StepAccount` 要 `account` 插槽，省略即可。
- 不值得搬：`StepFinish` 的遥测说明（要 telemetry 插件的 `telemetry` 插槽）与桌面端选项。

### 6.2 模型设置页（`plugins/models/web/components/`，规范 `docs/specs/models/settings-pages.md`）
- `ProvidersPage.vue`（服务商与模型：左边服务商栏、右边连接、模型列表、开关、价格）与 `RolesPage.vue`（模型角色：梯度、专精、绑定模型）。数据来自 `createModelsStore(remote)`，`remote` 是 `ModelsRemote` 合同。
- **Lab 里已经有完整的内存替身**：`models/web/lab/fake-remote.ts`（315 行，`createFakeModelsRemote(snapshot, {unavailable})`）加 `sample.ts`（120 行，9 个模型、DeepSeek/Anthropic/火山方舟/OpenAI/Moonshot/Ollama）加 `models-text.ts`（`provideModelsText`）。它们只引 `@notnotype/nb-models/config|contract`、`nb-runtime/remote` 的类型与本插件，不碰 Lab 外壳。我直接绝对路径引用，两页都渲染出来（h-providers.png：DeepSeek 详情、已设密钥、接口地址、2 个启用模型；roles：轻量“未绑定”、快速、主力“绑定的模型 anthropic/claude-sonnet-4-5 没有密钥”…），控制台零报错。
- 档：**包一层假数据**（约 25 行，借用 Lab 的 fake-remote；若不想引 Lab 路径，要复制这两个文件共约 435 行）。写入类交互（改密钥、检测协议）走假 remote，只是内存里变。

## 7 其它共享包

| 包 / 组件 | 数据 | 要补什么 | 档 |
|---|---|---|---|
| `nb-markdown` `./display` 的 `MarkdownDisplay`（`@notnotype/nb-markdown`） | props `text` | 什么都不提供也能用（内置方言、`http/https/mailto` 外链，其它方案显示成引用小块）；要翻译端口时登记 `NB_MARKDOWN_CATALOGS` | **直接能用**（实测 a.png：标题、粗体、链接、列表） |
| `nb-markdown` `./prompt` 的 `PromptEditor`、`PromptTextView` | 提示词编辑，带 `@` `/` 菜单 | 宿主给目标分类与菜单 | 包一层假数据（官网首页对话框就接了） |
| `nb-markdown` `./editor`（TipTap 编辑器扩展） | 编辑器实例归宿主 | 要自己搭 `MarkdownControl` 一类 | 要用官网那套假宿主 |
| `nb-form`（`SchemaForm`、`SchemaField` 在 `./vue`） | TypeBox schema + v-model | 无；核心只依赖 typebox | **直接能用**（实测 a.png：字符串、整数带步进、布尔） |
| `nb-layout`（`Splitter`、`NestedGrid`、`SortableList`、拖放反馈，`./vue` 要引 `global.css`） | props | 文字经 `./text` 注入点；`--nb-layout-*` 由 nb-ui `tokens.css` 桥接；标 `@experimental` | 包一层假数据；Lab 有 `fixtures/nb-layout/` 16 个场景（`StarterScene.vue` 等） |
| `nb-tree`（`VirtualTree`，`./vue`；`private`） | 行数据 | 依赖 nb-ui 与 nb-layout | 包一层假数据（canon 的章节树与条目树就是它的使用例） |
| `nb-reader`（`ReaderShell`、`ReaderStage`、`ReaderSettings`…；`private`，README 说接入方式“随渲染层落地后补”） | 章节块 `ReaderBlock[]`、目录 | 字体 `./fonts.css`（`@fontsource/noto-serif-sc`、`lxgw-wenkai-screen-web`，体积可观） | 包一层假数据：Lab `fixtures/nb-reader/samples.ts` 有一部虚构作品的目录、第 38 章的块与几条评论（原创短文，写的是城里点灯的沈晦），夹具 `ReaderShellFixture.vue` 经 `@notnotype/nb-reader/lab` 取壳。我没渲染它，**未验证** |
| `nb-time`（纯 TS，零运行时依赖） | 历法 `Calendar`、说法、约束网络 | 无 | **直接能用**：浏览器里 `compileCalendar(GREGORIAN)` 通（实测）；`readChineseTime`、`formatRange`、`ageAt` 等也在同入口。我第一次写 `dateRange` 参数不对得 `month-missing`（我的调用错，不是包的问题），没做第二轮 |
| `nb-canon/schema`（`displayText` 等） | 值显示文字 | 无，只依赖 TypeBox | 直接能用（实测加载） |

## 8 写作编辑器（行内 AI 改写、批注）

- 编辑器本体：`plugins/markdown/web/components/MarkdownControl.vue`（TipTap/ProseMirror，选区菜单、斜杠菜单、批注卡 `menus/comments/MarkdownCommentCard.vue`、批注边栏 `MarkdownCommentMargin.vue`）加 `plugins/editor/web/components/MonacoControl.vue`（源码编辑）。**官网首页已经在静态页上跑通了**：`HomepageDesk.vue` 第 246 到 247 行异步引入两个控件，`desk-editing.ts` 在页面里演示斜杠菜单、注音、链接、属性面板、粘贴图片，`HomepageDesk.vue` 第 935 行点开批注卡。代价是 `MarkdownControl` 约 408 KB、Monaco 约 3 MB（见 1.4）。
- 单独把编辑器放进文档页：要提供 `editorMenusKey`、`markdownAssetsKey`、`syntaxCatalogKey`、编辑区 `createEditorArea`（带内存文件服务 `site-memory-files.ts` 573 行）等，所以是“**要用官网那套假宿主**”；或者只展示只读的 `MarkdownDisplay`（直接能用）+ 截图。
- **没有“行内 AI 改写”这个界面**：我在 `plugins/markdown`、`plugins/editor`、`plugins/agent/web` 里搜“rewrite、改写”，只命中链接输入、Monaco 与子代理的无关处，找不到选中文字后让 AI 改写的入口。AI 改文字走星璃的 `edit` 工具，由第 3 节的审批卡（改文件带 diff）呈现。文档里写“行内 AI 改写”前请先确认产品是否有这个功能（在上述目录里没搜到，不等于没有）。
- 批注：有，数据在 Markdown 方言里（`docs/specs/workbench/markdown-editing.md`、`workspace/markdown-dialect.md` 提到“批注”），官网首页演示过；在静态页上需要完整编辑器宿主，不建议单独搬。

## 10 实测记录（只在 /tmp/nbdocs-f，主工作区没写文件）

做法：`/tmp/nbdocs-f/node_modules` 软链到主工作区 `node_modules`，`vite.config.ts` 只加 `@vitejs/plugin-vue`、`@tailwindcss/vite`、别名 `nbook/ → packages/neuro-book/src/`、`node:path → path-browserify`，`cacheDir` 放 /tmp；用 Vite 8.1.4 `build` 出静态页，Python 静态服务器 + Playwright（`channel: "chrome"`，无头）开页面看文字、控制台、截图。

### 10.1 页面 a、c：nb-ui、nb-agent-ui、nb-markdown、nb-form
- a：Button、Switch、SegmentedControl、Input、`MarkdownDisplay`、`SchemaForm`、Lab 的 `conversationContext()` 对话，渲染正常；没装主题时开关等无底色，控制台只有一个 favicon 404。
- c（装了 nbook 主题后）：审批（`approval`）、提问（`question`）、计划批准（`modeswitch`）、停靠（`docked`）四种 `pendingInputs` 全部渲染；点“批准”收到 action `wizard.state,input.submit`。截图里审批卡带行内 diff。

### 10.2 页面 g、d：nb-canon 在浏览器里回放星瑕
- g：见 4.2，回放 11 次写入 275 到 311 ms，数值与应用一致。开发服务（Vite dev，端口 4782，已停）与构建产物都通过。
- d：`ViewPointPicker`（v-model）、`EntryText`（真引擎的 blocks）、`OriginList`（真引擎的 origins 手工转 8 行）、`CharacterCard` 一起渲染；控制台零报错。

### 10.3 页面 e、f、h
- e：`SecretsMatrix`（宽版与 compact）、`NodeBand`、`GoalGroup`（我第一次漏传 `chapters`，两个组件抛 `Cannot read properties of undefined (reading 'get')`，补上后零报错）。
- f：`StepAi` 三状态与 `OnboardingWizard` 第 1、4 步。
- h：`ProvidersPage`、`RolesPage` + Lab 的 `fake-remote`。

### 10.4 体积（我这套最小构建，minify 后，只算静态 import 的传递闭包，未含动态加载块）
| 页面 | JS 原始 | JS gzip | CSS 原始 | CSS gzip |
|---|---|---|---|---|
| a：nb-ui + 对话 + markdown + form | 1575 KB | 502 KB | 292 KB | 45 KB |
| c：对话 + 审批卡 | 1354 KB | 435 KB | 280 KB | 43 KB |
| d：canon 引擎 + 4 个 canon 组件 | 1501 KB | 469 KB | 214 KB | 33 KB |
| e：plot 三个组件 | 816 KB | 259 KB | 190 KB | 28 KB |
| f：引导 | 673 KB | 233 KB | 218 KB | 32 KB |
| g：只有 canon 引擎 | 816 KB | 249 KB | 0 | 0 |
说明：页面之间共享 nb-ui、reka-ui、vue 的块，真站按页面拆包后会小一些；CSS 是我没精简 `@source` 的结果。

### 10.5 残留
测试用的 Python 静态服务器已停（见交回摘要）；Vite dev 服务已停。没有改主工作区的任何文件，除本报告。


## 9 样例作品《星瑕》（数据都是从文件里抄的）

### 9.1 它在哪、是不是第一次打开看到的那份
- 种子数据：`packages/nb-canon/src/sample/xingxia-prototype.json`（5841 行，w00039 t16 原型导出，“原样保留，不手改”）。入口 `packages/nb-canon/src/sample/index.ts` 的 `loadXingxiaSample()` 静态导入 JSON 后 `structuredClone` 返回；子路径 `@notnotype/nb-canon/sample`，注释写明“只给测试与生成样本作品的脚本用（Bun、Node）”。
- 生成成作品目录：`packages/neuro-book/src/server/dev/xingxia.ts`（`writeCanonSample`），要走应用自己的世界宿主 `createWorldHost` 逐次发布到日志，**必须在 Bun/Node 里跑**，浏览器里不能直接生成。
- 应用里第一次打开：空书架上的“体验样书《星瑕》”卡片（`packages/neuro-book/src/plugins/projects/locales/zh-CN.json` 第 378 行：“官方示例工程：三章正文与完整设定条目，一键装入”），背后是作品模板 `nbook.projects.sample-xingxia`（`plugins/projects/shared/builtin-templates.ts` 第 66 行）的 `nbook.canon.sample-xingxia` 段，调用 `writeCanonSample(root, {adopt: true})`（`plugins/canon/backend/template-sections.ts` 第 126 到 128 行）。**与种子是同一份**：三章正文 + 21 个设定条目 + 29 条剧情变更。
- 注意：这一份**不带剧情数据**（`plot` 没开）。开发样例 `NBDEV_SAMPLE=1`（`src/server/dev/sample.ts`）与 `scripts/canon-sample.ts --plot` 才另加 `xingxia-plot.ts`（秘密、知情、伏笔、目标、决策、回溯分叉）、`xingxia-story.ts`（因果、两卷、两章计划章）、`xingxia-modules.ts`、`xingxia-tags.ts`。文档里若引用“伏笔 / 谁知道什么 / 目标 / 世界线”，那是开发样例，不是用户装入的样书。
- 正文：三章在种子 JSON 的 `items[2..5].files` 里（第 1 章正文约 650 字、第 2 章约 434 字，第 3 章只有细纲，正文为空）。落盘后是活页夹文件 `manuscripts.binder/00001-好哥哥真难当.md` 等。
- 另一份样例：官网首页的《灰塔制图师》（`src/site/web/sample.ts`），和《星瑕》毫无关系。

### 9.2 章节
| 章 | 标题 | 关键情节 |
|---|---|---|
| 第 1 章 | 好哥哥真难当 | 早餐星瑾不吃煎蛋出门；星瑕回房松开认知滤镜变回原身（银白长发）；读《如何做个好哥哥》；问彗怎么做好姐姐，划掉第五条 |
| 第 2 章 | 用钱说话 | 办卡存两万联邦币，订草莓蛋糕写“给星瑾”；回家前淡金色长发拢进帽子重新罩滤镜；星瑾不碰卡，说“你走的那几年，一个电话都没有”；消费提醒“余额 19,800”（核对点 k2 的正文值） |
| 第 3 章 | （无标题，只有细纲） | 计划：星瑾把卡推回来；开发样例的细纲里还有“魔偶”“父母的下落”“先说了那几年的事” |
| 第 4、5 章（仅开发样例 story 层） | 家长会与旧账、暗流初动 | 空章，分第二卷“穹顶之下”（第一卷“伪装日常”） |

### 9.3 设定条目（种子 JSON 最终状态，21 个）
| 类型 | 名字（一句话摘要，原文） |
|---|---|
| 人物 | 星瑕（前蓝星最强的魔法少女，隐退后以哥哥的样子把妹妹接回家住）；星瑾（星瑕的妹妹，只认识“哥哥”，还在生他的气）；父母（城市大灾难里“死亡”）；刻薄的亲戚（官方把星瑾安置在这里）；魔法精灵（名字未定）（能展开面板的那位）；彗（星瑕的好友，做魔偶帮她逃出软禁） |
| 身份 | 哥哥（认知滤镜幻化的男生样子，改不了身体，维持起来累）；魔法少女（代号未定）（变身形态，带认知干扰） |
| 组织 | 魔法少女部（暂名）；对策委员会（官方部门）；联邦（蓝星的统一政府，社会的表层） |
| 地点 | 蓝星（超凡启蒙早期；表层是联邦社会，里层是超凡世界）；星家（兄妹现在住的地方） |
| 物品与概念 | 认知滤镜（认知改变魔法，不能改变生理结构）；超凡者的种类；魔偶（彗做的替身）；《如何做个好哥哥》（第 1 章第 30 位出现） |
| 剧情线 | 做个好哥哥；兄妹的心结；官方的腐败；双王 |

星瑕自己的数据（逐项按 `results` 与 `receipts` 重抄，订正过一次）：面板魔力上限 12,000、回溯每天 1 次；“身体”“现在的样子”“魔力”“存款”随读取位置变，见 9.6 的表。原身外观在 r2 写入时是“银白长发及腰，浅灰蓝的眼睛，个子娇小”，r8（第 2 章按正文改设定）改成“淡金色长发及腰，浅灰蓝的眼睛，个子娇小”；`results` 里是回放到最后的状态，所以每个位置上外观都已是淡金色。

### 9.4 剧情变更（“记变化”，29 条）
- 前史 11 条（`prehistory` order 1 到 11）：星家是联邦上流家庭；6 岁大灾难父母“死亡”；兄妹关系变差；星瑕觉醒、性转成女生、第一次时间回溯救下星瑾；被对策委员会带走；星瑾被安排到刻薄亲戚家；成为蓝星最强；官方安罪名；被软禁、靠彗的魔偶逃脱；隐退；以哥哥的样子接星瑾回家。
- 第 1 章已写 4 条（c10 到 c13）、第 2 章已写 5 条（c14 到 c18，其中 c18“淡金色头发拢进帽子”状态为已撤销 undone）、计划 pl1 到 pl9（其中 3 条未排章：适度示弱，搞砸 / 给面子，但别惯 / 说心里话）、作者手记 u29“工资到账，三千左右”。
- 种子里 7 张“读取位置快照”（`results`，回放到最后的状态）：初值、第 1 章开头与末尾、第 2 章开头与末尾、第 3 章开头与末尾；第 2 章末起每张带 1 条诊断 `checkMismatch`（核对点 k2，见 9.6）。
- 种子的 11 次写入标题（`items[].label`）：Agent 按故事种子开局 / 你在开局之后填数、写外观 / 第 1 章细纲：Agent 提出计划 / 写完第 1 章，Agent 记账 / 第 2 章细纲 / 写完第 2 章 / 你：把蛋糕改成 −2,000 / 你：按正文改设定（淡金色） / Agent：找旧写法、给建议 / 你：还原“把蛋糕改成 −2,000” / 你：记一笔“工资到账，三千左右”。

### 9.6 订正：星瑕各位置的数值与那条对不上的核对点（来自 `results`、`receipts`、`items[].draft.puts` 的 check）
| 读取位置 | 身体 | 现在的样子 | 魔力 | 存款 |
|---|---|---|---|---|
| 初值（章前） | 男 | 原身 | 3,200 | 41,800 |
| 第 1 章开头 | 女 | 哥哥 | 3,200 | 41,800 |
| 第 1 章末尾 | 女 | 原身 | 3,110 | 41,800 |
| 第 2 章开头 | 女 | 原身 | 3,110 | 41,800 |
| 第 2 章末尾 / 第 3 章开头与末尾 | 女 | 哥哥 | 3,110 | 24,500 |
- 两个数据源别混：上表是种子 JSON 里原型导出的快照。应用里真正显示的是引擎算出来的（第 10.2 节在浏览器里实跑过），只有两处不同（`packages/nb-canon/tests/sample/differences.ts`）：第 1 章开头星瑕的“现在的样子”是“魔法少女”（引擎把第 1 章细纲讲到的前史第 9 条算进来，原型是“哥哥”）；《如何做个好哥哥》在初值位置还没出场。文档若截图应用，以引擎值为准。
- 回执 r1（第 1 章开头）：星瑕 · 身体 未知→**女**，现在的样子 未知→哥哥；前一版把身体写成“男”是错的（“男”只是“初值”位置的值，也是 `items[1]` 里那一条写入的字面值）。
- 回执 r4（第 1 章末尾）：存款 未知→41,800（核对点 k1，正文“账户余额 41,800 联邦币”，对得上）；魔力 3,200→3,110；样子 哥哥→原身；随身物品加《如何做个好哥哥》。
- 对不上的是**第 2 章**的核对点 k2：正文“余额 19,800”（`value: 19800`，place 第 2 章 key 50），算出来 21,500。41,800 是第 1 章 k1 的值，不是这个。回执 r6 的待处理文字：“存款：正文写 19,800，算出来 21,500”。
- 之后的轮回：r7 把蛋糕改成 −2,000，存款 21,500→19,800（待处理消失）；r10 还原，存款 19,800→21,500（待处理又出现）；r11 补记“工资到账，三千左右”，存款 21,500→**24,500**（这条在 k2 之后 key 1010，所以不改变核对点算出的数）。
- 最终那条待处理（`pending[0]` 与第 2 章末起的 `results[].diagnostics`）：`checkMismatch`，check k2，computed **21,500**（不是 24,500），suspects c15（订蛋糕）、c14（办卡存两万）。24,500 是第 2 章末尾的存款值，21,500 是核对点所在位置算出的值。该条的 `anchor` 字段写的是 where“第 1 章”、text“正文写的 41,800”，与 k2 自己的引文不一致，是原型导出的锚点说明；引用时以回执 r6 的文字与 check k2 为准。

### 9.5 剧情层（只在开发样例，`xingxia-plot.ts`）
| 项 | 内容 |
|---|---|
| 秘密（知识点，5 个） | 哥哥就是星瑕（第 1 章明说）；星瑕做过魔法少女（第 1 章明说）；那几年哥哥是被软禁（第 2 章暗示，决策第 3 章到期）；软禁处留着的是魔偶；父母没有死（绝密，第 3 章有揭示计划） |
| 谁知道什么 | 星瑕知道前三项加魔偶；星瑾对“做过魔法少女”是“忘了”（六岁见过变身），第 2 章对“被软禁”是“信错了”（以为哥哥不想回家）；彗知道（在场推出）；魔法精灵怀疑父母没死 |
| 伏笔（6 个） | 星瑾不吃煎蛋（次要，参考间隔 1 章，很久没提）；那张卡（主线，第 2 章埋下、第 3 章回收）；彗的五条建议（第 2 章回收）；彗做的魔偶（主线，答案指向“软禁处留着的是魔偶”）；被划掉的第五条（已放弃）；淡金色的头发（谜） |
| 目标 | 星瑕：做个好哥哥、不让星瑾知道那几年的事、把星瑾接回家（已达成）；彗：帮星瑕当好姐姐；星瑾：弄清哥哥那几年去了哪（第 2 章受挫 blocked，与星瑕的目标冲突） |
| 决策（2 条待定） | 什么时候让星瑾知道那几年的事（第 3 章到期）；父母以什么身份回来（候选：双王 / 失忆的普通人） |
| 世界线（回溯分叉） | “重来的那个晚上”：切口“回家前变回哥哥的样子”，触发“星瑾没碰那张卡……”，子线上星瑕先说了那几年的事，星瑾因此“知道”被软禁，主线上她信错了 |
| 视角与标签 | 视角“星瑕”“星瑾”；标签“日常”“秘密”；一场戏“第 1 章早餐” |

> 抄用提醒：文档里讲“谁知道什么”时，星瑾对被软禁一事主线是“信错了”、回溯线是“知道”；这是样例刻意造的对比，不要写成矛盾。

## 11 三份清单

### 11.1 能直接搬的（零假数据或几行 props）
- nb-ui 全部基础组件（`@notnotype/nb-ui/components`）；nb-form 的 `SchemaForm`；nb-markdown 的 `MarkdownDisplay`；nb-time 全部；nb-canon `./schema`。
- nb-agent-ui 的 `AgentConversationView`：自己造 `ctx`，Lab 的 `fixtures/nb-agent-ui/data.ts` 可整份引用；审批、提问、计划批准、停靠档只是 `pendingInputs` 里加几行。
- canon 的 `ViewPointPicker`（读取位置选择，8 行）。

### 11.2 包一层假数据能搬的（估行数）
| 组件 | 估计 | 假数据来源 |
|---|---|---|
| canon `EntryText`、`OriginList`、`CharacterCard`、`PanelView`、`LookCard`、`FieldTable`、`RevisionsView`、`ChangePage`、`ChaptersView`、`EntryTree`、`EntryPage` | 各 10 到 30 行 + 6 行文案登记 | `canon/web/lab/*.scenes.ts`（手写，别抄事实）；或浏览器内引擎（4.2） |
| plot `SecretsMatrix`、`NodeBand`、`GoalGroup`、`PeoplePicker` | 各 15 到 20 行 | `plot/web/lab/fixtures.ts` 第 14 到 41 行（与星瑕剧情样本一致） |
| 引导 `StepAi`、`OnboardingWizard` | 约 30 行 | `onboarding/web/lab/fixtures.ts` 第 19 到 58 行 |
| 模型设置 `ProvidersPage`、`RolesPage` | 约 25 行 | `models/web/lab/fake-remote.ts`（315 行）+ `sample.ts`（120 行）+ `models-text.ts`，现成 |
| nb-layout、nb-tree、nb-reader | 各 20 到 40 行 | `lab/fixtures/nb-layout/`、`nb-reader/samples.ts` |
| 真引擎驱动的星瑕读取（可选） | 约 60 行适配（别名、path 垫片、内存端口、假摘要）+ 约 40 行取数 | `nb-canon/src/sample` 的种子 JSON |

### 11.3 要用官网那套假宿主的
- 写作编辑器、批注（`MarkdownControl` + 编辑区 + 内存文件，约 2000 行，已在 `packages/neuro-book/src/site/web/` 里现成；若文档站在 monorepo 内可复用别名 `nbook/` 与这套文件，仓库外不可行）。
- 工作台外壳、资源管理器、星璃的整页对话。
- canon `EntryPageHost` 等 Host、plot 的 `SecretsPage`、`GoalsPage`、`DecisionsPage`、`LedgerPage`（要自做假 `CanonClient`/`PlotClient`，推断 200 到 400 行）。

### 11.4 不值得搬的
- 写入与编辑类界面（改字段、新建条目、改主文字）；`connect-ai.ts` 真连接；设置窗口外壳。
- 因果网与章节编排（`StoryBeatNet*`、`StoryBeatArrange*`）：状态与交互多，文档里更适合截图或新做小展示。
- “行内 AI 改写”：没搜到这个功能的界面。
