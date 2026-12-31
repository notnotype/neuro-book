# 工作台各面板头部只读盘点报告

> 盘点范围：worktree `w76-item245-chapter-plot`（含该工作区当前未提交的 `grip` 可拖提示改动）及主工作区 `master` 的 Spec / Task 文档。全程只读，未改代码、未跑构建与测试。
> 样式数据说明：所有像素、字号、圆角与配色值均**读源码 CSS / Token 得出**，并对照截图（`9.png`、`7.png`、`10.png`）核对，**未启动浏览器用 DevTools 实测**。

---

## 结论先行（先回答主人的问题）

1. **两个头的做法统一了吗？——表面走了同一个外壳接口，实际视觉和代码都没统一，而且确实耦合过重、Hack 太多。**
2. **先纠偏一个容易看错的事实**：
   - 左侧“目录”（`9.png`）和右侧“本章剧情”（`7.png`、`10.png`），**并没有分成“一种接管 + 一种透明盖层”**。两者在工作台合同层面**都走 `[VIEW_HEAD]: "start"`（标题靠左接管）**。
   - 全工作台真正走“视图自绘头 + 外壳透明按钮盖层（`VIEW_OWN_HEAD`）”的**只有一个视图、且只在一种状态下**：`对话`（`nbook.agent.conversation`）**浮成单标签独立窗口时**（QQ 式双栏浮窗）。
3. **既然目录和本章剧情走的是同一个接口，为什么主人一眼看出它们是两套、还多出一堆怪细节？**
   因为当前的 `VIEW_HEAD` 接管本质上是**“外壳在 `<header>` 里挖 4 个裸 DOM 洞（`start / title / afterTitle / end`），让各视图用 Vue `<Teleport>` 往里塞自己的私有 DOM 和私有样式”**。结果同一个接口被不同视图塞出了完全不同的样子：
   - **7.png 红箭头指的那条底线是串台 Bug**：`WorkbenchPanelHead.vue` 给 `.workbench-panel-head--view-start::after` 默认画了 1px 底线（注释写明是给右栏白纸对话流分界用的）；`WorkbenchSurface.vue` 只给 `region === "sidebar"` 写了 `--workbench-head-divider: transparent` 藏线。于是左栏的目录没线，右岛/浮窗里的本章剧情平白无故吃到了对话视图的底线，和下面白纸卡的顶边叠出双线。
   - **同一行按钮两种尺寸**：外壳的框架按钮（收起侧栏、浮出、`×`）一律是 `24×24px`（圆角 `7px`）；目录和本章剧情各自把自己的按钮硬写成 `27×27px`（圆角 `8px`），目录还用负边距强缩 1px 间距。于是**同一行头右端前半段 27px、后半段 24px**。
   - **标题槽用法彻底分叉**：目录往 `title` 槽塞 `17px 宋体` 标题 + 章数 + 下拉箭头，按钮撑满左侧，悬停/展开铺一整条 `28px` 高圆角灰底（`9.png`）；本章剧情把标题藏成 `sr-only`，把 3 枚自绘 `32px` 高、带投影和 `text-shadow` 假加粗的页签塞进 `afterTitle` 槽，前面空着的标题按钮还在占位（`7.png` / `10.png`）。
   - **全工作台头部碎片化严重**：除 `WorkbenchPanelHead.vue`（929 行、6 种内部分支，其中**居中三列模式已 0 个生产视图使用，是纯死代码**）外，全工作台实际并存 **7 套独立头组件**；各插件还通过全局 `:has()`、双属性拼特异性、`closest("[data-panel-head]")` 反查 DOM、各自绑 `ResizeObserver` 测宽来回硬补。

---

## 一、全工作台头部盘点

### 1.1 外壳/容器层的 7 套独立头组件

| # | 组件 | 用途与出现时机 | 谁画标题 / 页签 / 按钮 | 代码位置 |
|---|---|---|---|---|
| 1 | `WorkbenchPanelHead` | 所有工具面板（左栏、右栏、底部各分节、IDE/场景浮窗）的主头部；**929 行，内含 6 种分支** | 视模式而定（见 1.2 与 1.3） | [WorkbenchPanelHead.vue](packages/neuro-book/src/plugins/workbench/web/components/WorkbenchPanelHead.vue) |
| 2 | `WorkbenchAuxiliaryHeader` | **仅 IDE 模式且右栏 ≥2 个有成员容器**时的第一层区域切换条（36px）；不合并下方视图头 | 外壳画容器名/图标/提醒点/“更多”浮层；下方另起一层 34px `WorkbenchPanelHead` | [WorkbenchAuxiliaryHeader.vue](packages/neuro-book/src/plugins/workbench/web/components/WorkbenchAuxiliaryHeader.vue) |
| 3 | `WorkbenchRegionStrip` | **底部面板**卡片顶行容器切换条（34px）；当前容器只有 1 节时，把 `WorkbenchPanelHead(titleInEntry=true)` 塞进其默认插槽并成一行 | 外壳画容器入口（带语义角标与滑动浮纸块）；单节时并入的 `WorkbenchPanelHead` 只画动作与框架按钮 | [WorkbenchRegionStrip.vue](packages/neuro-book/src/plugins/workbench/web/components/WorkbenchRegionStrip.vue) |
| 4 | `EditorGroupHead` | 所有**编辑组**（停靠主区与浮动编辑窗）；场景主画布（因果/编排/扮演）设 `strip=false` 隐藏标签条（0px） | 编辑器画提示条、标签条（复用 `TabStrip`）、`Aa`、`titleTool`、`TitleActions`；外壳传左栏展开钮与浮窗“回到停靠” | [EditorGroupHead.vue](packages/neuro-book/src/plugins/editor/web/components/EditorGroupHead.vue) |
| 5 | `WorkbenchZenDirectory` | **禅模式**左侧滑出目录抽屉的专属头（48px）；自己伪造一份 `PanelHeadSlots` 给目录视图 | 抽屉画外框与关闭钮（27px）；目录视图经 `Teleport` 送标题与 4 枚按钮 | [WorkbenchZenDirectory.vue](packages/neuro-book/src/plugins/workbench/web/components/WorkbenchZenDirectory.vue) |
| 6 | `WritingCompanion` | **场景模式**（写作/设定/因果/编排/扮演）的浮动/停靠 AI 搭子（非网格 `FloatingShell`） | 搭子自绘 `.wc-head`（bot 头像 chip 切换条 + 停靠/收起钮），并伪造 `companionHead: ViewHead` 让对话头送入分区切换与 `⋯` | [WritingCompanion.vue](packages/neuro-book/src/plugins/agent/web/components/WritingCompanion.vue#L368-L444) |
| 7 | `BotFloatShell` + `AgentConversationHead` | **对话视图单标签独立浮窗**时的双栏头（宽 ≥640px 左 236px 名单头 + 右 44px 对话头；窄 <640px 单栏 + 左上抽屉钮） | 视图自绘整个头并标 `data-window-drag`；外壳叠一层 `WorkbenchPanelHead(ownHead)` 透明盖层画右上“回到停靠”和隐藏标题钮 | [BotFloatShell.vue](packages/neuro-book/src/plugins/agent/web/components/BotFloatShell.vue)、[AgentConversationHead.vue](packages/nb-agent-ui/src/vue/head/AgentConversationHead.vue) |

### 1.2 `WorkbenchPanelHead.vue` 内部的 6 种模式

| 模式 | 触发条件 | 生产环境使用数 | 谁画标题 | 谁画页签/切换 | 谁画按钮 |
|---|---|---|---|---|---|
| **M1 多标签带** | `titleOnly=false`（仅 IDE 多标签工具浮窗） | 仅多标签浮窗 | 无单标题 | 外壳用 `TabStrip` 画下划线标签 | 外壳画 `TitleActions` + 框架钮 |
| **M2 普通单标题** | `titleOnly=true`，无 `fold`、`viewHead`、`ownHead`、`titleInEntry` | 底部多节/扫榜/浮窗等 | 外壳画声明标题（+后缀/计数） | 无 | 外壳画 `TitleActions` + 框架钮 |
| **M3 可收起标题行** | 同 M2 且 `fold!=null`（侧栏/右栏多节容器的各节） | 资源管理器后 2 节等 | 外壳画 `12px` 箭头 + 宋体标题，整行是开关 | 无 | 外壳画 `TitleActions` + 框架钮（悬停出现） |
| **M4 标题在入口上** | `titleInEntry=true`（底部单节容器并入 `WorkbenchRegionStrip`） | 底部 5 个视图默认态 | **不画标题**（只留 `hidden` span 给读屏；视觉标题在入口条上） | 入口条画容器入口 | 外壳画 `TitleActions` + 框架钮 |
| **M5a 视图接管·居中三列** | `viewHead` 存在且 `align` 未给（`VIEW_HEAD: true`） | **0 个（已成死代码）** | 外壳画居中 `<button>`，视图 `Teleport` 进 `title` | 视图塞 `start`/`end` | 视图塞 `start`/`end` + 外壳声明动作 + 框架钮 |
| **M5b 视图接管·靠左** | `viewHead.align === "start"`（`VIEW_HEAD: "start"`） | **9 个内置视图** | 外壳画靠左 `<button>`，视图 `Teleport` 进 `title`（本章剧情藏 `sr-only`） | 视图塞 `afterTitle`（编排右岛和扮演右岛误塞进 `title` 的 `<button>` 里！） | 视图塞 `end` + 外壳声明动作 + 悬浮/常驻框架钮 |
| **M5c 视图接管·只要右端** | `viewHead.align === "end"`（`VIEW_HEAD: "end"`） | **3 个内置视图** | 外壳照 M2/M3 画标题与展开箭头 | 无 | 视图塞 `end`（放大镜/搜索框/加号）+ 外壳动作 + 悬浮框架钮 |
| **M6 视图自绘头透明盖层** | `ownHead!=null`（`VIEW_OWN_HEAD` 且单标签浮窗就绪） | **1 个视图**（仅对话单标签浮窗） | 外壳在左上角藏 `opacity:0` 标题钮；视觉标题由视图自绘 | 视图自绘 | 视图自绘头按钮；外壳绝对定位盖层在右上角盖“回到停靠” |

### 1.3 全工作台 20 个内置视图逐一盘点

| 区域 | 视图 id（中文名） | 所属容器 | 模式（代码声明） | 谁画标题 | 谁画页签/切换 | 谁画按钮 | 代码位置 |
|---|---|---|---|---|---|---|---|
| **左栏** | `nbook.canon.chapters`（目录，`9.png`） | 隐式容器 | `VIEW_HEAD: "start"`；禅模式走 `WorkbenchZenDirectory` | 外壳 `<button>` 包视图 `Teleport` 的 `17px 宋体` 标题 + 章数 + 选卷箭头 | 选卷后 `afterTitle` 放清除 `×` | 视图 `end` 放 4 枚 27px 钮 + `SidebarFind`；场景左岛顶行外壳最右常显 24px 收起侧栏钮；IDE 悬停浮出浮动/最大化 | [canon/web/plugin.ts:531](packages/neuro-book/src/plugins/canon/web/plugin.ts#L531)、[ChaptersHead.vue](packages/neuro-book/src/plugins/canon/web/components/chapters/ChaptersHead.vue) |
| **左栏** | `nbook.canon.entries`（设定） | `nbook.story`（下节） | `VIEW_HEAD: "start"` | 外壳 `<button>` 包视图 `Teleport` 的宋体标题 | 视图 `afterTitle` 放 `SidebarModes`（目录树/按分类） | 视图 `end` 放搜索/筛选/新建（窄于 264px 收进更多）+ `SidebarFind`；场景左岛顶行外壳加 24px 收起钮 | [canon/web/plugin.ts:570](packages/neuro-book/src/plugins/canon/web/plugin.ts#L570)、[EntriesPanel.vue:174-230](packages/neuro-book/src/plugins/canon/web/components/entries/EntriesPanel.vue#L174-L230) |
| **左栏** | `nbook.plot.nav`（剧情） | `nbook.story`（上节） | `VIEW_HEAD: "start"` + `VIEW_HEAD_COLLAPSED: true` + `badge` | 外壳 `<button>` 包视图 `Teleport` 的宋体标题；展开标记由外壳独立画在左列 | 无 | 收起态视图往 `end` 塞带 `data-head-strip` 的直达入口（因果/编排/待定），外壳靠 `:has()` 铺纸边；展开态无视图按钮 | [plot/web/plugin.ts:780](packages/neuro-book/src/plugins/plot/web/plugin.ts#L780)、[PlotNavView.vue:63-75](packages/neuro-book/src/plugins/plot/web/components/PlotNavView.vue#L63-L75) |
| **左栏** | `nbook.explorer.files`（文件） | `nbook.project` | `VIEW_HEAD: "end"` + 5 声明 `actions` | 外壳画展开箭头 + 声明标题 | 无 | 视图 `end` 放查找钮 + `SidebarFind`；外壳 `#actions` 画 5 个声明动作（自动溢出进 `⋯`）+ 悬浮框架钮 | [explorer/web/plugin.ts:181](packages/neuro-book/src/plugins/explorer/web/plugin.ts#L181)、[FilesExplorerView.vue:240-258](packages/neuro-book/src/plugins/explorer/web/components/FilesExplorerView.vue#L240-L258) |
| **左栏** | `nbook.explorer.sessions`（会话） | `nbook.project` | `VIEW_HEAD: "start"` + 3 声明 `actions` | 外壳 `<button>` 包视图 `Teleport` 的宋体标题；外壳独立画折叠箭头 | 视图 `afterTitle` 放 `SidebarModes`（已打开/全部） | 外壳 `#actions` 画 3 个声明动作 + 悬浮框架钮 | [explorer/web/plugin.ts:181](packages/neuro-book/src/plugins/explorer/web/plugin.ts#L181)、[FilesExplorerView.vue:259-262](packages/neuro-book/src/plugins/explorer/web/components/FilesExplorerView.vue#L259-L262) |
| **左栏** | `nbook.explorer.agent`（Agent 设定） | `nbook.project` | **普通头（M3）** | 外壳画展开箭头 + 声明标题 | 无 | 外壳画 2 个声明动作 + 框架钮 | [explorer/web/plugin.ts:74](packages/neuro-book/src/plugins/explorer/web/plugin.ts#L74) |
| **左栏** | `nbook.explorer.reference`（参考资料） | `nbook.project` | **普通头（M3）** | 外壳画展开箭头 + 声明标题 | 无 | 外壳画 2 个声明动作 + 框架钮 | [explorer/web/plugin.ts:75](packages/neuro-book/src/plugins/explorer/web/plugin.ts#L75) |
| **左栏** | `nbook.roleplay.library`（卡库） | 隐式容器 | `VIEW_HEAD: "start"` | 外壳 `<button>` 包 `libraryHost` `Teleport` 的纯文本标题 | 无 | `LibraryRail` 往 `end` 塞 3 枚 `IconButton size="sm"`（**28×28px**）；场景左岛顶行外壳再加 24px 收起钮 | [roleplay/web/plugin.ts:134](packages/neuro-book/src/plugins/roleplay/web/plugin.ts#L134)、[hosts.ts:169](packages/neuro-book/src/plugins/roleplay/web/hosts.ts#L169)、[LibraryRail.vue:61-66](packages/neuro-book/src/plugins/roleplay/web/components/LibraryRail.vue#L61-L66) |
| **左栏** | `nbook.radar.sidebar`（扫榜侧栏） | `nbook.radar` | **普通头（M2）** | 外壳画声明标题 | 无 | 外壳画框架钮 | [radar/web/plugin.ts:97-105](packages/neuro-book/src/plugins/radar/web/plugin.ts#L97-L105) |
| **右栏** | `nbook.agent.conversation`（对话） | 隐式容器（`confinedTo: auxiliarybar`） | 停靠：`VIEW_HEAD: "start"` + `VIEW_SURFACE: "paper"`；单标签浮窗：**`VIEW_OWN_HEAD: {band: 44}`**；写作等景：独立 `WritingCompanion` | 停靠：外壳 `<button>` 经 `bot-panel-head.css` 改成白底描边名牌，视图塞头像/名/未读/箭头；浮窗：`AgentConversationHead` 自绘 + 外壳隐藏钮 | 停靠：`afterTitle` 塞 `BotQuickSwitch` + 竖线 + `BotFaceSwitch`；浮窗：`AgentConversationHead` 自绘 | 停靠：视图 `end` 塞 `+` 与 `⋯`（把浮动/最大化收进自己 `⋯`，并用全局 CSS `display:none` 藏外壳框架钮）；浮窗：外壳透明盖层右上角画“回到停靠” | [agent/web/plugin.ts:1881-1889](packages/neuro-book/src/plugins/agent/web/plugin.ts#L1881-L1889)、[MessagesHost.vue](packages/neuro-book/src/plugins/agent/web/MessagesHost.vue)、[bot-panel-head.css](packages/neuro-book/src/plugins/agent/web/bot-panel-head.css) |
| **右栏** | `nbook.agent.bot-sessions`（Bot 对话） | `nbook.agent.sessions-hub` | `VIEW_HEAD: "end"` + `VIEW_SURFACE: "paper"` | 外壳画展开箭头 + 声明标题 | 无 | 视图 `AgentListTools` 往 `end` 塞加号 + 放大镜 + `100cqi` 盖头搜索框；外壳画悬浮框架钮 | [agent/web/plugin.ts:1893](packages/neuro-book/src/plugins/agent/web/plugin.ts#L1893)、[BotSessionsHost.vue:47](packages/neuro-book/src/plugins/agent/web/BotSessionsHost.vue#L47) |
| **右栏** | `nbook.agent.session-groups`（普通会话） | `nbook.agent.sessions-hub` | `VIEW_HEAD: "end"` + `VIEW_SURFACE: "paper"` | 同上 | 无 | 同上（过滤、新建、放大镜 + `100cqi` 搜索框） | [agent/web/plugin.ts:1924](packages/neuro-book/src/plugins/agent/web/plugin.ts#L1924)、[SessionGroupsHost.vue:28](packages/neuro-book/src/plugins/agent/web/SessionGroupsHost.vue#L28) |
| **右栏** | `nbook.plot.chapter-cheat`（本章剧情，`7.png`、`10.png`） | 隐式容器（`defaultPlaced: false`） | 写作景/IDE：`VIEW_HEAD: "start"`；编排景：外层 `ArrangeIsland` 截胡 `headSlots`；IDE 分屏页：无 `headSlots`，自绘 `.ccv-head` | 写作景：视图把标题做成 `sr-only` 塞进 `title` 槽；编排景：`ArrangeIsland` 把 `<Tabs>` 塞进 `title` 槽 | 写作景：视图往 `afterTitle` 塞 3 枚自绘 `32px` 浮片页签；编排景：外层 `ArrangeIsland` 在面板头画 3 页签，内层 `ChapterCheatView` 再自绘 48px `.ccv-head`（两层头） | 视图 `end` 放 27px `⋯`（`.cp-icon`）；场景右岛/浮窗外壳最右常显 24px `浮出/停靠` + `×` | [plot/web/plugin.ts:691-743](packages/neuro-book/src/plugins/plot/web/plugin.ts#L691-L743)、[ChapterCheatView.vue:507-520](packages/neuro-book/src/plugins/plot/web/components/beats/ChapterCheatView.vue#L507-L520)、[ArrangeIsland.vue:62-66](packages/neuro-book/src/plugins/plot/web/components/beats/ArrangeIsland.vue#L62-L66) |
| **右栏** | `nbook.plot.chapter-draft`（本章草稿） | 隐式容器（`defaultPlaced: false`） | `VIEW_HEAD: "start"` | 视图 `title` 放“草稿”；场景内标 `sceneParts`，`WorkbenchSurface` 设 `--workbench-title-inset: 24px` | `afterTitle` 放当前章名（非交互文字） | 视图 `end` 放 27px 摆法钮；场景右岛/浮窗外壳常显 `浮出/停靠` + `叠回去` | [plot/web/plugin.ts:745-764](packages/neuro-book/src/plugins/plot/web/plugin.ts#L745-L764)、[ChapterDraftView.vue:85-92](packages/neuro-book/src/plugins/plot/web/components/beats/ChapterDraftView.vue#L85-L92) |
| **右栏** | `nbook.roleplay.radar`（此刻与设定） | 隐式容器（`defaultPlaced: false`） | `VIEW_HEAD: "start"` | **无独立标题文字**，`LoreIsland` 把 `<Tabs>` 塞进 `title` 槽（嵌套进 `<button>`！） | 视图往 `title` 槽塞 nb-ui `<Tabs size="sm">`（此刻/世界书/存档） | 场景右岛/浮窗外壳常显 `浮出/停靠` + `×` | [roleplay/web/plugin.ts:135](packages/neuro-book/src/plugins/roleplay/web/plugin.ts#L135)、[hosts.ts:189](packages/neuro-book/src/plugins/roleplay/web/hosts.ts#L189)、[LoreIsland.vue:79-83](packages/neuro-book/src/plugins/roleplay/web/components/LoreIsland.vue#L79-L83) |
| **底部** | `nbook.workflow.runs`（工作流） | 隐式容器 | **普通头（单节 M4 / 多节 M2）** + `VIEW_ENTRY` | 单节由 `WorkbenchRegionStrip` 画入口（带语义角标）；多节外壳画标题 | `WorkbenchRegionStrip` 画容器切换 | 外壳画框架钮 | [workflow/web/plugin.ts:72,141](packages/neuro-book/src/plugins/workflow/web/plugin.ts#L72) |
| **底部** | `nbook.tasks.background`（后台任务） | 隐式容器 | **普通头（M4 / M2）** + `VIEW_ENTRY` + 声明 `actions` | 同上 | 同上 | 外壳画声明 `actions` + 框架钮 | [tasks/web/plugin.ts:82,147](packages/neuro-book/src/plugins/tasks/web/plugin.ts#L82) |
| **底部** | `nbook.workbench.notifications`（通知） | 隐式容器 | **普通头（M4 / M2）** + `badge` + 1 声明 `actions` | 同上（带数字角标） | 同上 | 外壳画“清空”动作 + 框架钮 | [workbench/web/plugin.ts:125,509](packages/neuro-book/src/plugins/workbench/web/plugin.ts#L125) |
| **底部** | `nbook.canon.pending`（待处理） | 隐式容器 | **普通头（M4 / M2）** + `badge` | 同上 | 同上 | 外壳画框架钮 | [canon/web/plugin.ts:136,554](packages/neuro-book/src/plugins/canon/web/plugin.ts#L136) |
| **底部** | `nbook.canon.revisions`（修订历史） | 隐式容器 | **普通头（M4 / M2）** | 同上 | 同上 | 外壳画框架钮 | [canon/web/plugin.ts:137,544](packages/neuro-book/src/plugins/canon/web/plugin.ts#L137) |

### 1.4 场景模式 vs IDE 模式 vs 浮窗 差异速览

| 模式 / 场景 | 左侧栏头 | 中间编辑区头 | 右栏 / 右岛头 | 底部面板头 | 浮窗头 |
|---|---|---|---|---|---|
| **写作景**（默认） | 48px 单节岛顶行（目录/设定可切），外壳最右常显 24px 收起钮，无底线 | 40px `EditorGroupHead`（左栏收起时最左加展开钮） | 按需打开 46px `WorkbenchPanelHead`（本章剧情 `viewHead("start")`，常显 24px 浮出+关闭；**意外带 1px 底线**） | 默认隐藏 | 本章剧情/草稿走 `scene-float:*`（46px `WorkbenchPanelHead`）；搭子走 `WritingCompanion` 自绘 `.wc-head` |
| **设定景** | 48px 单节岛顶行（仅设定，`visibleViews` 隐藏剧情节），常显收起钮 | 40px `EditorGroupHead`（图鉴墙固定首位） | 无（搭子浮动） | 按需 34px `WorkbenchRegionStrip` + `titleInEntry` | 搭子走 `WritingCompanion` |
| **因果景** | 隐藏 | 0px（`hideEditorTabs: true`） | 无（搭子浮动） | 隐藏 | 搭子走 `WritingCompanion` |
| **编排景** | 48px 单节岛顶行（仅设定） | 0px（主画布隐藏标签条） | 按需 46px `WorkbenchPanelHead`（`ArrangeIsland` 截胡放 3 页签，内层本章剧情再自绘 48px `.ccv-head`） | 隐藏 | 搭子走 `WritingCompanion` |
| **Agent 景** | 隐藏 | 按需对照展开 40px | 升格主舞台（46px `WorkbenchPanelHead`，`viewHead("start")`，**无框架钮**，左侧挂右轨） | 隐藏 | 对话若已在 IDE 浮出则沿用 `ownHead` 浮窗 |
| **扮演景** | 48px 单节岛顶行（卡库，28px 按钮 + 24px 收起钮） | 0px（主画布隐藏标签条） | 按需 46px `WorkbenchPanelHead`（`LoreIsland` 往 `<button>` 塞 `<Tabs>`） | 隐藏 | 搭子走 `WritingCompanion` |
| **禅模式** | 48px 独立 `WorkbenchZenDirectory` 抽屉（强改按钮 27px） | 无标签条（顶上独立 `WorkbenchZenBar`） | 无 | 无 | 搭子照常保活 |
| **IDE 模式** | 多节 36px/节（有折叠箭头与节间线）；单节 48px；悬停才显浮动/最大化（空当不够就隐藏） | 40px `EditorGroupHead`（支持多行 `wrapTabs`） | **单容器**：46px 单层 `WorkbenchPanelHead`；**≥2 容器**：36px `WorkbenchAuxiliaryHeader` + 34px 第二层 `WorkbenchPanelHead` + 下面节 32px | 34px `WorkbenchRegionStrip`（单节并入 `titleInEntry`；多节下层各 32px） | 单标签普通/接管 32px；多标签 32px `TabStrip`；对话单标签 44px `ownHead` 透明盖层；编辑浮窗 40px |

---

## 二、样式差异实盘（读源码 CSS / Token 得出，未用 DevTools 实测）

> 注：默认主题 `nbook`（米黄亮色，见 [themes/nbook/vars.css](packages/nb-ui/themes/nbook/vars.css) 与 [home-themes.ts](packages/neuro-book/src/plugins/workbench/shared/home-themes.ts)）下关键令牌解析值为：`--space-1=2px`、`--space-2=4px`、`--space-3=6px`、`--space-4=8px`、`--text-2xs=11px`、`--text-xs=12px`、`--text-sm=14px`、`--text-lg=16px`、`--control-h-sm=28px`、`--radius-control=7px`、`--radius-button-sm=7px`、`--radius-button-md=8px`、`--weight-normal=400`、`--weight-medium=500`、`--weight-strong=600`、`--bg-panel=#fffdf7`、`--bg-sidebar=#f5f2ea`、`--bg-hover=#e8e5dd`、`--divider=color-mix(in srgb, #1f1c17 8%, transparent)`。

### 2.1 主人点名对比：左侧“目录”（`9.png`） vs 右侧“本章剧情”（`7.png`、`10.png`）

| 对比维度 | 左侧“目录”（`9.png`，写作景左岛） | 右侧“本章剧情”（`7.png`、`10.png`，写作景右岛/浮窗） | 视觉差异与成因（源码位置） |
|---|---|---|---|
| **头部高度** | **48px**（`SHELL_SIDEBAR_ISLAND_HEAD_HEIGHT`） | **46px**（`SHELL_ISLAND_HEAD_HEIGHT`）；降级自绘 `.ccv-head` 时变成 **48px** | 左岛比右岛高 2px；本章剧情一旦拿不到 `headSlots` 高度还会跳 2px（[sizes.ts:24-26](packages/neuro-book/src/plugins/workbench/web/shell/sizes.ts#L24-L26)、[ChapterCheatView.vue:720](packages/neuro-book/src/plugins/plot/web/components/beats/ChapterCheatView.vue#L720)） |
| **左右内边距** | 头容器 `padding-inline: 4px`；无 `afterTitle` 时标题按钮左补 `15px - 4px = 11px`（最终标题左缘约 `15px`），右缘 `4px` | 头容器 `padding-inline: 4px`；`title` 槽放了 `sr-only` 但按钮外壳仍在（左补 `2px` + 右 `2px` + `gap: 4px`），`写这章` 被推到约 `12px`；右缘 `4px` | 同样叫 `viewHead("start")`，两边左起始线算法不一致（[WorkbenchPanelHead.vue:645,709-717](packages/neuro-book/src/plugins/workbench/web/components/WorkbenchPanelHead.vue#L645)） |
| **标题/页签字体字号字重** | 标题：`--font-display`（宋体）、硬编码 **`17px`**（注释明确写“字阶里没有这一档”）、`600`、行高 `24px`；章数：`12px`、`400`、`--text-muted` | 页签：继承 `--font-ui`（黑体）、硬编码 **`13px`**（绕过 `nbook` 的 `--text-sm: 14px`！）、`400`，选中不改 `font-weight` 而是用 **`text-shadow: 0.32px 0 0 currentcolor`** 假加粗 | 字体族、字号体系（绕开 `--text-sm`）、加粗方式全不一致（[ChaptersHead.vue:208](packages/neuro-book/src/plugins/canon/web/components/chapters/ChaptersHead.vue#L208)、[ChapterCheatView.vue:744-760](packages/neuro-book/src/plugins/plot/web/components/beats/ChapterCheatView.vue#L744-L760)） |
| **按钮尺寸与间距** | 视图 4 枚（漏斗/放大镜/`+`/`⋯`）：**`27×27px`**，圆角 **`8px`**，负边距强拉间距为 **`1px`**；外壳最右“收起侧栏”：**`24×24px`**，圆角 **`7px`**，间距 `2px` | 视图 `⋯`（`.cp-icon`）：**`27×27px`**，圆角 **`8px`**；外壳“浮出/停靠”与 `×`：**`24×24px`**，圆角 **`7px`**，间距 `2px` | **同一行内两种按钮尺寸与圆角混排**（[ChaptersHead.vue:236-243](packages/neuro-book/src/plugins/canon/web/components/chapters/ChaptersHead.vue#L236-L243)、[chapter-plot.css:128-137](packages/neuro-book/src/plugins/plot/web/components/beats/chapter-plot.css#L128-L137)、[IconButton.vue:69](packages/nb-ui/src/components/controls/IconButton.vue#L69)） |
| **选中 / 悬停底色** | 标题按钮高 `28px`、圆角 `7px`、撑满左侧宽度，悬停或展开选卷时整条铺实色 **`--bg-hover`（`#e8e5dd`）**（即 `9.png` 看到的宽灰条） | 页签高 **`32px`**、圆角 **`8px`**；选中铺白纸 **`--bg-panel`（`#fffdf7`）** + `--cp-lift` 描边阴影；悬停铺 `56% --bg-hover`（`10.png` 左侧 `写这章`）；`⋯` 悬停铺 `92% --bg-hover`，外壳钮悬停铺 `15% --text-main` | 交互控件高度（28 vs 32）、圆角（7 vs 8）、悬停色配方（4 套不同值！）完全不同 |
| **底线** | **无底线**（`WorkbenchSurface` 对 `region === "sidebar"` 写 `--workbench-head-divider: transparent`） | **有 1px 底线，左右各缩进 12px**（`7.png` 红箭头处！继承了 `.workbench-panel-head--view-start:not([data-collapsed])::after` 默认 `--divider`） | **直接串台**：底线本是为右栏白纸对话消息流设计的，但 `WorkbenchSurface` 只对侧栏置透明，导致右岛/浮窗的本章剧情多出一条多余底线（[WorkbenchPanelHead.vue:652-662](packages/neuro-book/src/plugins/workbench/web/components/WorkbenchPanelHead.vue#L652-L662)、[WorkbenchSurface.vue:268](packages/neuro-book/src/plugins/workbench/web/components/WorkbenchSurface.vue#L268)） |

### 2.2 全工作台各主要头部样式总表（`nbook` 默认亮色主题，读样式得出）

| 头部类型 | 高度 | 左右内边距 | 标题/页签字体·字号·字重 | 按钮尺寸·间距 | 选中 / 悬停底色 | 圆角 | 底线 |
|---|---|---|---|---|---|---|---|
| **普通/多节分节头**（侧栏叠节） | `36px`（其他区 `32px`） | `2px` 左 / `4px` 右（折叠箭头左补到 `15px`） | 有箭头：`--font-display` `14px` `600`；无箭头：`--font-ui` `14px` `600` | `24×24px` / `gap: 2px` | 标题无底色；按钮悬停 `15% --text-main` | 按钮 `7px` | 无（节间由 `sash` 画内缩 1px 线） |
| **目录头**（左岛单节，`9.png`） | `48px`（禅抽屉 `48px`） | `4px`（标题左缘 `15px`）；禅抽屉 `16px / 7px` | `--font-display` `17px` `600` + 章数 `12px` `400` | 视图 `27×27px`（`1px` 缝）+ 外壳 `24×24px`（`2px` 缝） | 标题按钮悬停/展开 `--bg-hover` | 标题 `7px`；视图钮 `8px`；外壳钮 `7px` | 无（`sidebar` 覆写透明） |
| **设定 / 剧情 / 会话头**（侧栏） | 叠节 `36px` / 单节 `48px` | `4px`（左齐 `15px` 竖线） | `--font-display` `14px` `600`；`SidebarModes` `12px` `400/600` | 视图与外壳均 `24×24px` / `gap: 2px` | `SidebarModes` 无底色只换强调色；剧情收起态整行垫 `--side-tile`（`10px` 圆角） | 按钮 `7px`；剧情收起纸边 `10px` | 无（`sidebar` 覆写透明） |
| **扮演卡库头**（左栏） | `48px` / `36px` | `4px`（左齐 `15px`） | 继承 `--font-ui` `14px` `600` | 视图 **`28×28px`**（`size="sm"`，`2px` 缝）+ 外壳 `24×24px` | 标题无悬停底；按钮 `15% --text-main` | 按钮 `7px` | 无 |
| **本章剧情头**（右岛/浮窗，`7.png`） | `46px`（IDE 多视图 `34px`，浮窗 `32px`，降级自绘 `48px`） | `4px`（受空标题钮推右） | `--font-ui` `13px` `400`（选中 `text-shadow` 假粗） | 视图 `27×27px` + 外壳 `24×24px` | 页签选中 `--bg-panel`+`--cp-lift`，悬停 `56% --bg-hover` | 页签/视图钮 `8px`；外壳钮 `7px` | **有 1px `--divider`（左右缩 12px）** |
| **对话停靠头**（IDE 右栏，白纸） | 单容器 `46px` / 多容器 `34px` | `bot-panel-head.css` 覆写为 `10px/12px` 左、`8px` 右 | `--font-ui` `14px` `600` | 视图 `24×24px` / `2px` 缝（框架钮被 CSS 隐藏） | 名牌常态白底 `--bg-panel`+`1px --border-color`（高 `32px`，圆角 `9px`），悬停混 5% `--text-main` | 名牌 `9px`；按钮 `7px`；头像圆 `50%` | 有 1px `--divider`（左右缩 12px） |
| **对话独立浮窗头**（`ownHead`） | `44px` | 右端加 `--workbench-own-head-inset-end`（`end` 宽 + `12px` + `4px`）；左 `14px` | `--font-ui` `14px` `600` | 视图 `24×24px` + 透明盖层外壳 `24×24px` | 标题无下拉；盖层隐藏标题钮仅 `:focus-visible` 现身 | 按钮 `7px`；头像 `7px` | 无（`AgentConversationHead` `border: 0`） |
| **右栏第一层区域切换栏**（`WorkbenchAuxiliaryHeader`） | `36px` | `8px`（格内 `6px`，图标左齐 `14px`） | `--font-ui` `12px` `500`（选中 `600`） | 无右侧动作钮；格高 `26px`、`gap: 3px` | 选中 `7% --text-main` 淡底；悬停 `4% --text-main`；整栏底色混 58% `--bg-subtle` | `7px` | 无硬线（靠底色差分层） |
| **底部面板入口条**（`WorkbenchRegionStrip`） | `34px` | 左 `10px` / 右 `8px` | `--font-ui` `12px` `500`（选中 `600`） | 入口高 `25px`、`gap: 3px`；右侧并入头按钮 `24×24px` | 选中浮纸块 `--surface-elevated`（`#fff`）+ 11% 边框 + 阴影；悬停 `--workbench-wash-hover`（6% `--text-main`） | `7px` | 有 1px `72% --divider`（左右缩 12px） |
| **编辑组头**（`EditorGroupHead`） | `40px`（多行 `min-height: 40px`） | 左展开钮 `6px/2px`，右侧 `8px` | `--font-ui` `13px/14px`（`EditorTabBar`） | `Aa` 高 `24px`；`TitleActions`/框架钮 `24×24px`（`margin-top: 11px` 对齐标签中线 `23px`） | 选中标签与正文同色白纸块 | `7px` | 无 |
| **写作搭子头**（`WritingCompanion`） | 内容撑开（chip + `4px` 上下内边距） | `4px` 上下 / `8px` 左右 | 头像 chip + `BotFaceSwitch` | `24×24px` / `gap: 2px` | chip 选中展开名牌；局部覆写 `--radius-control: 12px`、`--radius-button-sm: 8px` | 按钮 `8px`；浮窗 `16px` | 有 1px `--divider`（通栏） |

---

## 三、每种模式当初为什么加（历史与文档考古）

按时间顺序从 git 记录、`docs/specs/ui/workbench-layout.md`、`docs/specs/workbench/views.md` 和 `.agents/works/` Task 计划核实如下：

| 模式 / 机制 | 引入时间与出处 | 当初为什么加（有记录的理由） |
|---|---|---|
| **M1 标签带 + M2 只写标题（`titleOnly`）** | `w00026` 一棵树布局（`workbench-layout.md` 输出 20） | 侧栏/右栏里“一个视图一个分节”，单标签再画标签带是多余视觉噪声，所以分节和单标签浮窗只写标题；多标签浮窗需要切标签，保留 `TabStrip`。 |
| **M5a 视图接管·居中三列（`VIEW_HEAD: true`）** | 2026-11-16 `2d9bcdb662`（`w00032 t36` 对话面板改版 [plan.md](file:///home/notnotype/CodeRepository/neuro-book/.agents/works/w00032-agent-integration/tasks/t36-conversation-panel-redesign/plan.md)） | 对话视图当时在内容里另画了一行顶栏（`acv-header`），和外壳面板头叠成两行；评审定稿要求面板头不写“对话”而居中写会话标题（左新建/返回、中标题下拉、右子代理与 `⋯`）。选 `Teleport` 而非“视图交头组件”是为了共享视图局部状态与错误边界。**现已无任何生产视图使用，属于历史遗留。** |
| **M3 可收起标题行（`fold`）** | 2026-11-17 `d6df537639`（`w00026 t29` [plan.md](file:///home/notnotype/CodeRepository/neuro-book/.agents/works/w00026-layout-package/tasks/t29-panel-head-redesign/plan.md)） | 开发者反馈多节收起时旧头不好看、收起按钮占位置，决定仿 VS Code：去掉“收起”框架按钮，改为标题前展开箭头 + 整行点击切换，框架按钮悬停才出，并与资源管理器树箭头左缘 15px 对齐。接管模式下标题按钮已被视图用来弹会话列表，被迫在左列另加独立折叠按钮。 |
| **M4 标题在入口上（`titleInEntry`）+ `WorkbenchRegionStrip`** | 2026-11-18 `b19f10ee46` / `76d74c471a`（`w00026 t28` [plan.md](file:///home/notnotype/CodeRepository/neuro-book/.agents/works/w00026-layout-package/tasks/t28-panel-entry-strips/plan.md)） | 底部面板做成类似 VS Code 的容器切换条；当前容器只有 1 节时若下面再画一行面板头就占两行高度且重复写标题，所以并成一行并隐藏 `WorkbenchPanelHead` 的标题，把标题/右键/焦点转交给入口条按钮。 |
| **交还标题区（`ViewHead.claim`）** | 2026-11-24 `75a37dfcb5`（`w00043 t15`） | 当时消息视图区分窄版/宽版，宽版想把对话头画回聊天区上方、让外壳退回普通标题。后来消息视图改为停靠态始终 `claim = true`，**目前生产代码已无动态交还场景**（只在 `MessagesHost.vue:105` 固定写 `true`）。 |
| **M6 视图自绘头透明盖层（`VIEW_OWN_HEAD`）** | 2026-11-25 `21915a5c70`、`e6a75201a9`（`w00043 t18` [plan.md](file:///home/notnotype/CodeRepository/neuro-book/.agents/works/w00043-neurobot/tasks/t18-messages-float-window-im/plan.md)） | 开发者把消息视图浮成窗口看，觉得外框的“消息”一行压在上面、左列表栏通不到窗口顶，不像 IM/QQ。参照 Electron `titleBarOverlay` / 浏览器 WCO，让视图内容顶到 0px 自绘头，外壳盖一层透明按钮条。 |
| **M5b 靠左接管（`VIEW_HEAD: "start"`）+ `afterTitle`** | 2026-12-23 `fb5780e54d`（`w00066 t18`）、2026-12-28 `233c024d2d` | 写作景重做目录、设定、本章剧情以及后续对话白纸化，都需要“标题靠左 + 紧跟切换控件（目录树/按分类、写这章/人物/伏笔、Bot 快切与聊天/委托单）+ 右端视图自管常显按钮”，不适合居中三列，也不想让场景停靠头显示浮动/最大化按钮，于是新增 `align: "start"` 和 `afterTitle` 槽。 |
| **右栏第一层顶头（`WorkbenchAuxiliaryHeader`）** | 2026-12-29 `d240188eb5`、`f49bc96c7c`（`w00076 t05`） | IDE 右栏撤掉竖排右轨后，单容器隐藏第一层全归 46px 视图头，≥2 容器时为了不让区域名和具体 Bot 人名/头像混在一行，新增 36px 第一层区域切换栏且明确不合并第二层（34px）。 |
| **M5c 只要右端（`VIEW_HEAD: "end"`）** | 2026-12-30 `6f53848e6f`（`w00074 t03`） | “Bot 对话”和“普通会话”改为两个独立视图（以及后来的资源管理器“文件”视图），只想保留普通头的标题/计数/折叠整行开关，仅把搜索按钮和盖头搜索框塞进右端，于是新增 `align: "end"`。 |
| **收起态照常接管（`VIEW_HEAD_COLLAPSED`）+ `data-head-strip`** | 2026-12-30 `fb29c7f997`、`d2d1766876` | 侧栏“故事”容器拆成“剧情”和“设定”上下两节后，希望“剧情”收成标题行时头上仍能留“因果 / 编排 / 待定”三个直达入口，所以允许收起态预加载视图并往 `end` 送带 `data-head-strip` 的条，外壳据此把整行垫成一条浅纸边。 |
| **浮动框架按钮让空当（`frameFits`）** | 2026-12-30 `fb29c7f997`、2026-12-29 `9046589382` | 靠左接管/只交右端时，静止态如果给隐形的框架按钮留宽，视图的 `⋯` 就会离面板右缘空出一截；改为绝对定位浮在 `⋯` 左侧空当里，空当放不下就干脆不画。 |
| **禅模式目录抽屉头（`WorkbenchZenDirectory`）** | 2026-12-30 `c77c936047`（`w00076`） | 禅模式离开 `NestedGrid`，需要滑出抽屉复用同一个 `ChaptersView` 实例（不重建），因此另写抽屉头并手工拼了一套 `PanelHeadSlots` 传给它。 |
| **可拖提示（`grip` / `cue`）** | 当前 worktree 未提交改动（`workbench-layout.md` 输出 24） | 本章剧情能拖成浮窗但头被页签占满看不出能拖，因此给 `WorkbenchPanelHead` 新增抓手光标、标题/控件后 `12px` 抓点与首次晃动提示。 |
| **目录与本章剧情按钮单独改成 27px、8px 圆角** | 2026-12-31 `ad5678e3f2` / `fb5780e54d` | 还原设计稿尺寸，但**没有记录为什么只改视图按钮而不同步改外壳 `IconButton size="xs"`（24px）**——没有记录的理由。 |
| **`ArrangeIsland` / `LoreIsland` 把 `<Tabs>` 塞进 `title` 按钮而非 `afterTitle`** | 各自实现代码 | **没有记录的理由**（违反了 `contracts.ts` 对 `ViewHeadSlots.title` “不放可交互元素”的注释约定）。 |

---

## 四、绕路写法与 Hack 清单

### 4.1 透明盖层叠在视图上 + 6 跳反传让位

- **位置**：[WorkbenchPanelHead.vue:187-196,818-861](packages/neuro-book/src/plugins/workbench/web/components/WorkbenchPanelHead.vue#L187-L196)、[WorkbenchSurface.vue:807,1094-1102](packages/neuro-book/src/plugins/workbench/web/components/WorkbenchSurface.vue#L807)、[MessagesHost.vue:97-102](packages/neuro-book/src/plugins/agent/web/MessagesHost.vue#L97-L102)、[AgentConversationHead.vue:206](packages/nb-agent-ui/src/vue/head/AgentConversationHead.vue#L206)
- **写法**：外壳把整条 `WorkbenchPanelHead` 做成 `position: absolute; z-index: 10; pointer-events: none` 盖在视图内容顶上，仅给内部按钮开 `pointer-events: auto`；标题按钮放在左上角 `opacity: 0; pointer-events: none`，仅 `:focus-visible` 时才现身（防止程序归还焦点时冒出来挡住视图）。为防止右上角“回到停靠”盖住视图自己的 `⋯`，必须走 6 跳链路：`WorkbenchPanelHead` 用 `useLayoutExtent` 量宽 → emit `own-head-inset` → `WorkbenchShell` 存 Map → `WorkbenchSurface` 写 CSS 变量 `--workbench-own-head-inset-end` → `MessagesHost` 转写成 `--acv-head-inset-end` → `AgentConversationHead` 加进 `padding-right`。
- **后果**：命中测试、焦点、右键菜单（外壳在根元素冒泡阶段监听 `onOwnHeadContextMenu` 还要手工排除 `img, svg` 和文本节点）和拖动（`layout-drag.ts` 另走 `windowDragRegion`）全要为这唯一一个场景维护第二套逻辑；只要视图改了头高常量（44px）或右边距，两头就错位。

### 4.2 用 `:has()`、双属性拼特异性、`:deep()` 跨组件改别人的样式

- **最典型的 6 处例子**：
  1. [bot-panel-head.css:12-58](packages/neuro-book/src/plugins/agent/web/bot-panel-head.css#L12-L58)：Agent 插件用**双属性选择器 `[data-panel-head][data-panel-head]:has([data-bot-head-new]):has([data-panel-tab][aria-haspopup])`** 强压 `WorkbenchPanelHead` 的 scoped 样式，反向改写工作台面板头的 `padding-inline`、`--workbench-title-inset*`、`[data-panel-tab]` 的高度/圆角/描边/悬停色、`[data-panel-head-after]` 的 flex、`order` 与头像圆角。
  2. [MessagesHost.vue:526-528](packages/neuro-book/src/plugins/agent/web/MessagesHost.vue#L526-L528)：Agent 插件用一段非 scoped `<style>` 写 `[data-panel-head]:has([data-messages-frame-in-menu]) [data-hover-actions="frame"]:not(:has([aria-pressed="true"])) { display: none; }`，直接从外部把外壳渲染出来的框架按钮隐藏掉。
  3. [WorkbenchPanelHead.vue:665-720,799-810](packages/neuro-book/src/plugins/workbench/web/components/WorkbenchPanelHead.vue#L665-L720)：组件自己内部堆了 10+ 条超长组合 `:has()`，例如 `.workbench-panel-head--view-start:has(.workbench-panel-head__view-after:not(:empty)) .workbench-panel-head__view-side:not(:has(.workbench-panel-head__fold)):not(:has(.workbench-panel-head__view-start:not(:empty))) + .workbench-panel-head__view-title .workbench-panel-head__view-handle`，以及靠 `:has([data-head-strip])::before` 识别“剧情”视图的收起直达条、靠 `:has(> .workbench-panel-head__view-end:not(:empty), ...)` 算悬浮框架按钮的 `right`。
  4. [hover-actions.css:23-34](packages/neuro-book/src/plugins/workbench/web/components/hover-actions.css#L23-L34)：4 重 `:not()` 套 `:has([aria-expanded="true"], [data-state="open"], [aria-pressed="true"])` 控制显隐与穿透。
  5. [WorkbenchZenDirectory.vue:132-136](packages/neuro-book/src/plugins/workbench/web/components/WorkbenchZenDirectory.vue#L132-L136)：用 `.zen-directory__end :deep(button) { width: 27px; height: 27px; border-radius: 8px; }` 穿透修改目录视图送进来的按钮。
  6. [WritingCompanion.vue:532-534](packages/neuro-book/src/plugins/agent/web/components/WritingCompanion.vue#L532-L534)：用 `.wc-head__after :deep(.acv-head__sep) { display: none; }` 隐藏 `AgentConversationHead` 塞进来的竖线。
- **后果**：样式依赖隐蔽的 DOM 结构和内部 `data-*` 属性，任何一方改类名、多包一层 `<div>` 或换按钮状态，另一方的样式就静默失效；而且排错极难（你在 `WorkbenchPanelHead.vue` 里根本看不出是谁把框架按钮隐藏了或把 padding 改了）。

### 4.3 负边距与魔法数公式硬凑对齐

- **例子**：
  - [WorkbenchPanelHead.vue:685](packages/neuro-book/src/plugins/workbench/web/components/WorkbenchPanelHead.vue#L685)：`.workbench-panel-head--view-start .workbench-panel-head__fold` 写 `margin-inline: calc(var(--workbench-fold-inset) - var(--space-2) - 5px) calc(-2 * var(--space-1))`（`-5px` 和 `-4px` 负边距凑 15px 竖线）。
  - [WorkbenchPanelHead.vue:498,509,709-717](packages/neuro-book/src/plugins/workbench/web/components/WorkbenchPanelHead.vue#L498)：三处不同公式互减 `--space-1`、`--space-2`、`--workbench-title-inset`、`--workbench-title-inset-after`。
  - [ChaptersHead.vue:242](packages/neuro-book/src/plugins/canon/web/components/chapters/ChaptersHead.vue#L242)：`.chapters-head__tool + .chapters-head__tool { margin-inline-start: calc(1px - var(--space-1)); }`，用 `-1px` 负边距去抵消外壳 `WorkbenchPanelHead` 给 `.workbench-panel-head__view-end` 设的 `gap: var(--space-1)`（2px）。
  - [ChaptersHead.vue:230](packages/neuro-book/src/plugins/canon/web/components/chapters/ChaptersHead.vue#L230)：`.chapters-head__pick { margin-inline-start: calc(-1 * var(--space-1)); }`。
  - [ChapterCheatView.vue:920,946](packages/neuro-book/src/plugins/plot/web/components/beats/ChapterCheatView.vue#L920)：`.ccv-pick__button { margin-inline-start: -6px; }`；`.ccv-pick__title { margin-block: -4px; padding-block: 4px; }`。
- **后果**：一个间距 token（如 `--space-1` 或头左右 padding）一动，所有靠加减法硬算的对齐全线崩掉。

### 4.4 多处各自测宽再隐藏 / 动态增删 DOM

- **例子**：同一行面板头里，最多有 **4 层独立测宽逻辑**在同时跑：
  1. **Shell 层**（[WorkbenchShell.vue:1162-1195](packages/neuro-book/src/plugins/workbench/web/components/WorkbenchShell.vue#L1162-L1195)）：按 `VIEW_HEAD_MIN_PX = 220` / `VIEW_HEAD_START_MIN_PX = 140` 判宽决定给不给 `viewHead`；另按估算常量 `TAB_TRUNCATED_PX / FRAME_BUTTON_PX / HEAD_PADDING_PX` 算声明动作 `buttonBudget`。
  2. **PanelHead 层**（[WorkbenchPanelHead.vue:156-184](packages/neuro-book/src/plugins/workbench/web/components/WorkbenchPanelHead.vue#L156-L184)）：为悬浮框架按钮 `frameFits` 一口气挂了 **5 个 `useLayoutExtent`**（头、标题、`afterTitle`、左列、右列），再拿硬编码魔法数 `HEAD_BUTTON=24, HEAD_BUTTON_GAP=2, HEAD_SPARE=24, HEAD_GRIP=16` 算空当，放不下直接 `v-if` 销毁框架按钮；另挂 2 个 `useLayoutExtent` 给已废弃的居中三列和 `ownHead`。
  3. **视图层**：`ChaptersHead` 按 `width < 300` 把左边 3 枚按钮设 `visibility: hidden` 让 `SidebarFind` 覆盖，按 `useSidebarWidth`（`< 240`）收进“更多”；`EntriesPanel` 按 `COMPACT_BELOW = 264` 收进“更多”；`SidebarFind` 用 `100cqw - var(--view-head-end-width, 76px)` 算展开宽度。
  4. **子控件层**：`BotQuickSwitch`（[BotQuickSwitch.vue:45](packages/neuro-book/src/plugins/agent/web/components/BotQuickSwitch.vue#L45)）和 `BotFaceSwitch`（[BotFaceSwitch.vue:46](packages/neuro-book/src/plugins/agent/web/components/BotFaceSwitch.vue#L46)）各自向上 `closest("[data-panel-head], ...")` 绑 `ResizeObserver`，按 `380/520`、`320/400` 各自切换形态；`WorkbenchAuxiliaryHeader`、`WorkbenchRegionStrip` 各自渲染一整套隐藏 DOM 量尺（`__ruler`）。
- **后果**：各层不知道彼此的阈值和按钮实际尺寸（例如 `frameFits` 按 `HEAD_BUTTON=24` 算，但目录/本章剧情按钮实际是 27px、卡库是 28px），导致窄栏临界宽度下按钮被裁、忽隐忽现，或者出现“左边刚收进更多、右边框架钮突然蹦出来”的抖动。

### 4.5 视图与外壳互相穿透内部细节 + 非法 DOM 嵌套 + 两套头双写

- **视图穿透外壳 DOM**：
  - [ChaptersView.vue:425](packages/neuro-book/src/plugins/canon/web/components/chapters/ChaptersView.vue#L425) 和 [MessagesHost.vue:307](packages/neuro-book/src/plugins/agent/web/MessagesHost.vue#L307)：视图为了在自己的 `⋯` 里执行“最大化”，直接用 `headEndSlot.closest("[data-panel-head]")?.getAttribute("data-panel-head")` 偷读外壳的面板 id。
  - [BotFaceSwitch.vue:46](packages/neuro-book/src/plugins/agent/web/components/BotFaceSwitch.vue#L46)、[BotQuickSwitch.vue:45](packages/neuro-book/src/plugins/agent/web/components/BotQuickSwitch.vue#L45)：子控件硬编码外壳属性 `[data-panel-head]`、`[data-agent-head]`、`[data-companion-head]`。
- **外壳穿透视图与插件内部**：
  - [WorkbenchSurface.vue:268-271](packages/neuro-book/src/plugins/workbench/web/components/WorkbenchSurface.vue#L268-L271)：靠 `regionOf === "sidebar"` 猜“是不是白纸对话头”来关掉 `--workbench-head-divider`（直接造成 `7.png` 本章剧情底线串台）；靠 `sceneParts` 硬写 `24px` 标题缩进。
  - [WorkbenchZenDirectory.vue:123,144](packages/neuro-book/src/plugins/workbench/web/components/WorkbenchZenDirectory.vue#L123)：工作台核心组件直接硬编码了两个下层插件的私有 CSS 变量 `--acv-list-search-width`（`nb-agent-ui`）和 `--chapters-density-display: none`（`canon`）。
  - [WorkbenchPanelHead.vue:651,665](packages/neuro-book/src/plugins/workbench/web/components/WorkbenchPanelHead.vue#L651)：外壳直接认插件约定的 `data-head-strip`，并在注释里逐一点名对话、外部 Agent、设定侧栏。
- **HTML 非法嵌套（`<button>` 套 `<button>`）**：
  - [ArrangeIsland.vue:64](packages/neuro-book/src/plugins/plot/web/components/beats/ArrangeIsland.vue#L64) 和 [LoreIsland.vue:81](packages/neuro-book/src/plugins/roleplay/web/components/LoreIsland.vue#L81) 直接把 nb-ui `<Tabs>`（内部渲染多个 `<button role="tab">`）`Teleport` 进了 `head.slots.title`，而 `headTitle` 就在外壳 `<button class="workbench-panel-head__view-handle">` 里面！这违反 HTML 规范与 `ViewHeadSlots.title` 注释合同，点击页签还会冒泡到外壳标题按钮。
- **所有接管视图都维护两套头**：
  - `ChaptersHead`、`EntriesPanel`、`ChapterCheatView`、`ArrangeIsland`、`LoreIsland`、`AgentConversationHead`、`AgentMessagesList`、`AgentSessionPanel` 全都写了 `v-show="headAt === null"` 的本地回退头和 `Teleport` 面板头两套布局，样式已经开始漂移（如 `ChapterCheatView` 本地头 48px vs 面板头 46px）。

---

## 五、收敛建议：最少留几种头？怎么改？

### 5.1 先定基本盘：全工作台最少留几种头？

按职责（**区域容器导航** vs **单个工具面板头** vs **编辑组头**），**不能把一切硬揉成一个组件**（编辑组是多文档标签条，容器切换条管跨面板切换），但**工具面板头这一层**完全可以从当前的“6 种分支 + 10 种各画各的 Teleport”收敛为 **2 种标准形态**（加上唯一特例浮窗）：

1. **标准工具面板头（覆盖 19/20 个内置视图 + 所有第三方视图 + 禅目录抽屉）**：
   - 统一由外壳渲染结构、统一高度档、统一内边距、**统一按钮规格（同一行绝不再混 24px / 27px / 28px）**、显式属性控制底线（`divider?: boolean`，只给白纸对话卡片开，不再按“是不是侧栏”猜）。
   - **立刻删除已 0 使用方的 `VIEW_HEAD: true`（居中三列模式）**与未使用的动态 `claim` 逻辑。
2. **无壳自绘浮窗（仅保留给 `对话` QQ 式双栏独立浮窗这一唯一场景，或改由浮窗自己渲染停靠按钮）**：
   - 如果继续保留 QQ 式双栏浮窗，不需要让 `WorkbenchPanelHead` 为这唯一一个视图承担一整套透明盖层逻辑——可以拆成轻量的 `OwnHeadFloatChrome`（甚至把“回到停靠”作为浮窗顶格动作交给 `BotFloatShell`，外壳只管键盘聚焦的隐藏标题把手，去掉 6 跳 CSS 测宽回传）。

至于“标准工具面板头里，外壳管什么、视图管什么”，给出**两种可选做法**：

---

### 5.2 方案 A：数据驱动的“结构化面板头合同”（推荐作为目标架构）

**核心思路**：视图**不再 `Teleport` 任意 DOM 进面板头**，只经 `ViewHeadModel` 向外壳提交**声明式结构数据**；外壳统一用 `nb-ui` 组件渲染全部标题、页签、搜索、动作与框架按钮。

| 分工 | 谁管 | 具体内容 |
|---|---|---|
| **外壳管** | `WorkbenchPanelHead`（+ `WorkbenchShell`） | 整行排版、高度、左右内边距、左缘 15px 对齐、底线开关（`divider`）、折叠箭头、拖动源与抓点、右键菜单、焦点与无障碍、**唯一一套按钮尺寸与悬停/选中材质**、统一宽度溢出策略（一套测量，不再 4 层各测各的）。 |
| **视图交数据** | `ViewHeadDescriptor`（响应式 Ref/Getter） | 1) **标题段**（三选一）：普通文本标题（+计数/后缀）、带下拉菜单的标题按钮（目录选卷、对话选 Bot 名牌 + 头像 + 未读角标）、或**页签组**（`tabs`: 本章剧情 3 页、编排右岛 3 页、扮演右岛 3 页，彻底解决 `<button>` 嵌套与空标题占位！）；<br>2) **紧随切换**（可选）：轻量模式切换（`modes`: 设定“目录树/按分类”、会话“已打开/全部”；或分区切换 `faces`: 聊天/委托单/记忆）；<br>3) **行内查找**（可选）：`find: { open, query, placeholder, onSubmit, onDown }`，由外壳统一挂 `SidebarFind`；<br>4) **常显/溢出动作**（`tools`）：图标、tooltip、禁用态、按下态、提醒点、点击回调或菜单项（与声明 `actions` 合并一套渲染，统一尺寸与溢出进 `⋯`）；<br>5) **收起态直达条**（可选）：`collapsedLinks`（剧情收起态 3 枚入口）。 |
| **唯一受控扩展位** | 仅留 1 个轻量插槽（可选） | 只给“对话高频 Bot 小头像快切条（`BotQuickSwitch`）”这类高度领域化的头像串，外壳给它明确 `maxWidth` 预算，不允许它用 `:has()` 改头样式。 |

- **优点**：
  - **样式彻底统一**：9.png 和 7.png/10.png 自动同高、同按钮尺寸、同圆角、同悬停反馈、零底线串台。
  - **根治所有 Hack**：删掉 `bot-panel-head.css`、`MessagesHost` 藏按钮 CSS、4 层重复 `ResizeObserver`、负边距对齐、`<button>` 套 `<button>`、`closest("[data-panel-head]")` 反查面板 id，以及视图内重复维护的“第二套降级头”（多标签浮窗或窄栏时外壳自己把同一份数据画在内容顶部即可，视图只写一份数据）。
  - 禅模式抽屉 `WorkbenchZenDirectory` 可以直接复用同一个 `WorkbenchPanelHead`（传 `frameless` + 关闭按钮），不再复制槽位和 `:deep(button)`。
- **代价与取舍**：
  - **改动面大**：需要改动工作台合同与 12 个使用 `VIEW_HEAD` 的视图。
  - **会丢/需要取舍的视觉个性**：
    - 本章剧情页签的 `32px` 独立浮片 + `text-shadow` 假加粗会收敛成工作台统一的页签材质（如 nb-ui `Tabs variant="plate"` 或统一浮片，不能每个插件各发明一套 `cp-lift` / `side-lift` / `nb-ui-plate`）；
    - 目录 `17px` 破格字号需要明确拍板：要么进 `nbook` 统一岛顶行标题规范（所有左岛单节统一），要么退回 `--text-lg`（`16px`）或 `--text-sm`（`14px`）；
    - 目录和本章剧情 `27×27px` 按钮与外壳 `24×24px` 按钮必须二选一统一（推荐统一成 26px 或 24px，不再混装）；
    - 对话名牌如果还保留白底描边圆头像造型，需作为标题段的一个标准 `variant: "nameplate"` 放进 `WorkbenchPanelHead`，而不是靠 `bot-panel-head.css` 外部覆盖。
- **要动哪些文件**：
  - 外壳核心（7 个）：`workbench/shared/contracts.ts`、`workbench/web/views/view-head.ts`、`workbench/web/components/WorkbenchPanelHead.vue`（及 `.md`、`.dom.test.ts`）、`WorkbenchShell.vue`、`WorkbenchSurface.vue`、`WorkbenchZenDirectory.vue`、`hover-actions.css`。
  - 视图侧（12 个视图对应文件）：`canon/web/components/chapters/ChaptersHead.vue` + `ChaptersView.vue`、`canon/web/components/entries/EntriesPanel.vue`、`plot/web/components/PlotNavView.vue`、`plot/web/components/beats/ChapterCheatView.vue`、`ChapterDraftView.vue`、`ArrangeIsland.vue`、`explorer/web/components/FilesExplorerView.vue`、`roleplay/web/hosts.ts` + `LibraryRail.vue` + `LoreIsland.vue`、`agent/web/MessagesHost.vue` + `ConversationHost.vue` + `bot-panel-head.css` + `BotSessionsHost.vue` + `SessionGroupsHost.vue`、`nb-agent-ui/src/vue/head/AgentConversationHead.vue`。

---

### 5.3 方案 B：收敛版“标准化分槽壳”（保留 `Teleport`，但立规矩、砍分支、清 Hack）

**核心思路**：保留 `Teleport` 分槽机制（避免一次性大改所有视图与 `nb-agent-ui`），但把 `WorkbenchPanelHead` 从 6 种分支砍成 **2 种**，把“样式与布局控制权”收归外壳、禁止插件写跨组件 CSS 和非法嵌套。

| 分工 | 谁管 | 具体内容 |
|---|---|---|
| **外壳管** | `WorkbenchPanelHead` + `WorkbenchSurface` | 1) 砍掉死代码 `VIEW_HEAD: true`（居中三列）与 `claim`；<br>2) 统一底线由显式 `VIEW_SURFACE: "paper"`（或 `divider` prop）驱动，不再按 `region === "sidebar"` 猜（立刻修掉 7.png 红箭头底线）；<br>3) 面板头定义统一 `headMode: "title" | "tabs"`：页签类视图（本章剧情、编排右岛、扮演右岛）不再把 `<Tabs>` 塞进 `<button>` 或伪造 `sr-only` 标题，而是把标题格换成 `role="tablist"` 旁的独立拖动把手/整头可拖；<br>4) 统一通过 CSS 变量 `--panel-head-btn-size` 与标准 `.workbench-panel-head__tool` / `IconButton` 约束所有头内按钮尺寸与间距，严禁各视图自定义 `27px / 28px` 和负边距；<br>5) 把 `panelId` 和“隐藏重复框架钮”做成正式的 `ViewHead` 字段（`panelId` 只读、`frameInMenu: Ref<boolean>`），删掉 `closest("[data-panel-head]")` 和 `MessagesHost` 的全局 `display: none`。 |
| **视图管** | 视图通过精简的 3 个槽位（`primary`、`secondary`、`actions`）送内容 | 仍可往槽位 `Teleport` nb-ui 控件（`Tabs`、`SidebarModes`、`SidebarFind`、`IconButton`、`DropdownMenu`），但**禁止任何视图写 `[data-panel-head]` 选择器或覆写按钮尺寸**。 |

- **优点**：
  - **改动成本低得多**，不必改造 `nb-agent-ui` 的 `AgentConversationHead` 和 `WritingCompanion` 的交互边界；
  - 可保留各视图精细的局部 Popover / 菜单 / 焦点回调（如目录选卷弹层、设定多条件筛选 Popover），迁移风险低；
  - 能立刻修掉 `7.png` 底线串台、`<button>` 嵌套、24/27/28px 按钮混装、居中死代码和大部分跨组件 `:has()` Hack。
- **代价与局限**：
  - `Teleport` + 视图“双份头（槽内一份、无槽降级一份）”的结构依然存在；
  - 宽度溢出仍难以完全收口成一套算法（视图内部控件宽度外壳看不见，仍可能出现两头各自测宽）；
  - 需要靠 `governance` / 审查纪律防止未来新视图又往槽里塞私有样式。
- **要动哪些文件**：
  - 外壳核心（6 个）：`WorkbenchPanelHead.vue`、`WorkbenchShell.vue`、`WorkbenchSurface.vue`、`WorkbenchZenDirectory.vue`、`view-head.ts`、`contracts.ts`。
  - 定点修正视图（6 处）：`ChapterCheatView.vue`、`ArrangeIsland.vue`、`LoreIsland.vue`、`ChaptersHead.vue`、`LibraryRail.vue`、`MessagesHost.vue` + `bot-panel-head.css`（保留名牌外观但收归面板头自身变量/变体，去掉双属性 `:has()`）。

---

### 5.4 分步搬迁与验证路径（两种方案共用的前两步 + 分叉后的第三四步）

| 步骤 | 做什么 | 每步怎么验 |
|---|---|---|
| **第 1 步：止血与删死代码（风险极低）** | 1) 删除 0 使用方的 `VIEW_HEAD: true`（居中三列）代码与 `VIEW_HEAD_MIN_PX`；<br>2) 底线改为显式条件（仅 `paper` 白纸卡片画底线），立刻消除 `7.png` 本章剧情的多余底线；<br>3) 统一头内所有图标按钮为同一尺寸与圆角（24px 或 26px，待主人定），删掉 `ChaptersHead` 负边距和 `LibraryRail` 的 `size="sm"` 混装；<br>4) 给 `ViewHead` 增加 `panelId` 与 `hideFrameActions`（或由外壳统一管），删掉 `closest("[data-panel-head]")` 与 `MessagesHost` 非 scoped `display: none`。 | 1) `WorkbenchPanelHead.dom.test.ts`、`WorkbenchShell.dom.test.ts` 通过；<br>2) `nbdev shot` 截写作景左目录 + 右本章剧情 + IDE 右栏对话，确认红箭头底线消失、同行按钮等大对齐。 |
| **第 2 步：修正“页签型头部”结构** | 把本章剧情、编排右岛、扮演右岛统一成“页签型头”（不再把标题藏成 `sr-only` 占空位，也不再把 `<Tabs>` 塞进 `<button>` 造成非法嵌套），并统一页签材质（去掉 `text-shadow` 假加粗和两层套娃头）。 | 1) 检查 DOM 无 `<button>` 嵌套 `<button>`；<br>2) 验拖动（场景右岛整头可拖、页签点击不误触拖动）、F6、右键“摆法”菜单；<br>3) 截写作景 + 编排景 + 扮演景右岛对比。 |
| **第 3 步（方案 A 路线）：数据化收口标准视图** | 按批次把 `ChaptersHead`、`EntriesPanel`、`PlotNavView`、`FilesExplorer`、`BotSessions`、`SessionGroups`、`LibraryRail` 改为只交 `ViewHeadModel` 数据（标题/菜单/页签/模式/查找/动作），删除各自的第二套降级头与重复测宽；让 `WorkbenchZenDirectory` 直接复用 `WorkbenchPanelHead`。 | 逐批跑受影响 `*.dom.test.ts` 与对应 e2e（`workbench-views`、`workbench-containers`、`workbench-scenes`、`workbench-zen`、`files-explorer`）。 |
| **第 4 步（方案 A 路线）：收口对话头与浮窗** | 将 `bot-panel-head.css` 收进 `WorkbenchPanelHead` 的标准 `nameplate` 标题变体；把 `ownHead` 透明盖层从 `WorkbenchPanelHead` 拆出为独立浮窗 Chrome 或直接由 `BotFloatShell` 渲染“回到停靠”，彻底瘦身 `WorkbenchPanelHead`。 | 跑 `workbench-float.e2e.ts`、`agent-conversation.e2e.ts`，用 `elementFromPoint` 核对右上按钮、拖动区、F6 标题按钮与窄宽切换。 |

### 5.5 倾向推荐

- **我更倾向“以方案 A 为终态、分 4 步落地（第 1–2 步即方案 B 的立刻止血，第 3–4 步渐进数据化）”**。
- **理由**：
  1. 只做方案 B 能马上解掉 `7.png` 的底线、按钮大小不齐、`<button>` 嵌套和最扎眼的 `:has()`，但只要“视图往外壳 `Teleport` 私有 DOM”这条口子还对 12 个视图敞开，以后每新做一个场景视图（比如未来再加新右岛）还是会忍不住自己写一套 `ccv-tab`、自己绑 `ResizeObserver`、自己改按钮像素，半年后又会腐化成今天这样。
  2. 直接一步到位硬切纯方案 A 又风险太大（`nb-agent-ui` 的 `AgentConversationHead` 被多处复用，且当前 worktree 上还有人在写 `w76-item245-chapter-plot`）。**按第 1→2→3→4 步推进**，前两步改动小、1–2 个 Task 就能把主人看到的所有视觉和 Hack 痛点清掉，后两步再按视图逐个把 `Teleport` 换成数据合同，把 `WorkbenchPanelHead.vue` 从 929 行压回 ~300–400 行，同时全程不破已定体验。

---

## 六、已定的界面与行为红线（重构时不能变）

以下均为 `docs/specs/ui/workbench-layout.md`、`docs/specs/workbench/views.md` 及历史设计评审已确认的红线，任何统一改造都必须守住：

1. **已认可的视觉对齐与分层**：
   - **岛顶行对齐**（`workbench-layout.md` 输出 52）：单节左岛/右岛顶行（48/46px）标题中线与编辑区标签中线（23px）齐平；侧栏叠节统一 36px；IDE 右栏 ≥2 容器时第一层区域切换栏 36px + 第二层视图头 34px。
   - **左缘 15px 竖线对齐**（`panel-metrics.css`、`t29` 开发者确认）：侧栏分节展开箭头、资源管理器树第一层箭头、岛顶行无箭头标题均对齐 `15px`（`--workbench-fold-inset`），e2e 容差 ≤ 1px。
   - **IDE 右栏双态严格隔离**（`workbench-layout.md` 输出 50）：单容器隐藏第一层（无双层头）；≥2 容器浮现第一层区域切换栏且**严禁混入具体 Bot 人名或头像**，且**绝不合并下方第二层视图头**；切换与待处理角标变化必须 **0px 挪位**（粗体预留宽 + 角标挂图标角）。
   - **三档纸墨底色**：普通工具面板用 `--shell-tool-surface`，对话/会话面板声明 `VIEW_SURFACE: "paper"` 用白纸 `--panel-surface`；普通工具头不画底纹不画底线，白纸对话头画内缩 12px 细底线；悬停才出的视图动作/框架按钮用 `opacity` 而非 `display`（不引起布局跳动），按下态（最大化还原、开关按钮 `aria-pressed="true"`）一直显示。
2. **拖动与落点**（`workbench-layout.md` 输出 24–31、39、45–47）：
   - 树里面板头**空白处不起拖**、整块面板不能拖；只有标题按钮（可收起时整行标题格）、多标签浮窗标签、场景右岛/浮窗整头（`grip.whole`）、`ownHead` 标了 `data-window-drag` 的区域、入口条入口能起拖；标 `data-no-drag` 的按钮/页签区绝不起拖。
   - 拿得起来的头悬停/键盘聚焦时显示抓手光标和 `12px` 抓点（不挪动旁邻元素，不接指针，读屏忽略）；拿不起来的头不画抓点、不写拖动 `aria-description`。
   - 拖到只写标题的浮窗头（含自绘头顶上 `band` 高度条）是“添加到最后”（合并为多标签浮窗）。
   - 底部面板并成一行时，拖入口就是拖该单视图分节。
3. **收起与折叠**（`workbench-layout.md` 输出 11、20）：
   - 侧栏/右栏多节容器才可收成标题行；**整行是开关**（点标题与 Enter 切换，焦点留在标题上；空格先给键盘拖动，拖不了时切换；双击切两次回原样）；没有独立“收起”框架按钮。
   - 区域唯一分节、底部面板分节、浮动窗、最大化面板、场景自己管的右岛均**不可收起**、不画折叠箭头。
   - 一列全部收起时最后一节**垫底满高**（`fillers`），卡片和活动栏保持满高相连，垫底卡片下方空白不是停靠落点也不触发悬停动作。
   - “剧情”分节收成标题行时保留直达入口（因果/编排/待定），点入口打开主画布但不展开该分节。
4. **键盘与焦点**（`workbench-layout.md` 输出 13、16、18、20、31、`views.md` 输出 19）：
   - **F6 / Shift+F6** 按树序循环各面板与入口条（活动栏、右轨、底部入口条、右栏顶头各是一站），浮窗排在树后。
   - **内容区 `region` 名称**始终指向隐藏的声明标题 `<span hidden>`（不随视图接管后的动态会话名或页签变化）。
   - **头搬家焦点跟随**（`onHostFocusIn` / `onHeadMounted`）：分节在入口条与叶之间切换、最大化/还原、并/分时，焦点从旧头自动交接到新头的同一元素（标题、同命令框架按钮、折叠钮）。
   - **自绘头标题按钮**：平时 `opacity: 0; pointer-events: none`，只有键盘聚焦（`:focus-visible`）时在左上角淡入（程序归还焦点时不冒出挡头），F6、空格起拖、菜单键全落在它上面。
   - 视图的标题按钮与标签带稳定名 `nbTarget("workbench.view", viewId)`（供 `page-agent` 定位，不能丢）；动作区支持 `data-nb-agent-reveal` 强制显出。
5. **右键菜单**（`workbench-layout.md` 输出 23、44、47、`views.md` 输出 19）：
   - IDE 分节标题、浮窗视图标签、自绘头拖动区空白处（非文字/图片/按钮）右键及菜单键开“移动到”菜单；场景右岛/浮窗开“摆法”单选菜单；底部单节入口开“移动到”拼接容器“移到”。
   - 菜单打开时记录视图身份（视图、面板、容器、交付状态、代际），任一变化即自动关闭，防过期点击。
6. **浮动与最大化**（`workbench-layout.md` 输出 10、13、39、51）：
   - 对话视图浮成单标签窗时保持 **QQ 式双栏暖纸浮窗**（默认 `840×620`，≥640px 左 236px 常驻名单 + 右聊天，<640px 自动退回单栏抽屉），切停靠/浮窗**绝不卸载 `ConversationHost`**，矩形记入 `floatRects`。
   - 场景右侧视图（本章剧情/草稿）可在右岛与场景浮窗（`scene-float:*`）之间自由拖拽/按钮切换且不改写 IDE 布局文档、不重建实例，停靠与浮出保持同一头高（46px）。
   - 浮动窗不可最大化/收起，框架按钮只有“回到停靠”（场景浮窗为“停靠”+“关闭/叠回去”）。
   - 最大化盖住除条与侧轨外的区域，还原按钮（`aria-pressed="true"`）**常显不随鼠标隐藏**；放不下时用户显式打开触发的临时覆盖头只有常显“返回正文”按钮。
