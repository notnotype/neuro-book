---
标签: [state:local, env:timer, env:global]
标题: 小说站作者工作台写作视图原型（第 1 / 2 轮）
别名: ["小说站编辑器", "写作视图", "NovelsStudioEditor"]
---

# NovelsStudioEditor

`w00062 t05` 可交互原型，用于验证小说站作者工作台 `/studio/works/<作品>` 的“写作”视图接入 `@notnotype/nb-markdown/editor`（TipTap 3 + ProseMirror + 方言编解码器）的排版、交互、外壳材质与移动端全路径适配。第 2 轮通过 `shell="r2"` 在不改动 `r1-*` 外观与行为的前提下引入新外壳，目录总表、作品设置、导入与版本历史对话框仍仅发出 `navigate` 事件。

## 布局

- 根节点占满宿主分配的宽与高（`container-name: nse-shell; container-type: inline-size`），桌面沿用既定“三段顶栏 + 左侧 `260px` 目录树 + 右侧编辑主列”骨架，窄屏（`≤ 860px`）收起常驻目录树并改由左侧 `Drawer` 打开。
- 编辑主列内部保持单一滚动容器（`.nse-paper-scroll`，挂 `.nb-ui-scrollbar-thin` 与 `.nb-ui-scrollbar-stable`），`390×844` 窄屏无页面级横向溢出。
- 状态轨常驻固定高度 `44px`，正常态（卷、发布状态、字数、达到 80% 后的上限提示、私有批注计数、保存状态）、保存失败、写回失败、远端冲突与只读提示在原位切换，不推动下方稿面。
- 稿面纸宽常规 `720px`，折叠目录树进入专注态后平滑扩宽至 `760px`；正文字体消费 `--font-display`，强调用楷体 `--font-emphasis` 代替机械倾斜，方言块排版呼应 `nb-reader` 的素笺版刻风格，编辑态聚焦方言块时仅以不影响盒模型的虚线 `outline` 标识边界。
- 候选 A（固定工具条）：桌面停靠在状态轨下方 `44px` 槽位，内部工具条宽度与稿面纸面（`720px` / `760px`）对齐；窄屏（`≤ 720px`）移至编辑区底部贴合软键盘上沿思路，单行横向滚动且按钮切为 `size="touch"`（`44×44px`）。
- 候选 B（选区浮动菜单 + 斜杠菜单）：桌面稿面上方不放固定工具条；非空选区弹出 `AnchoredPopover` 选区菜单（桌面在选区上方，窄屏在选区下方以避让系统剪贴板菜单）；空段落行首输入 `/`（或中文顿号 `、`）触发 `SuggestionMenu` 块插入菜单；窄屏右下角叠加一颗 `size="touch"` 快捷插入按钮，不占文档流。
- **第 2 轮外壳（`shell="r2"`）**：拆出 `StudioEditorR2Header.vue` 与 `StudioEditorChapterTree.vue`。一处用力放在“案头无框承载 + 素白纸笺目录”——撤掉顶栏与左栏之间的全宽灰线与实底，顶栏、目录树和状态轨直接落在 `--bg-main` 案头底色上；顶栏用 `--font-display` 宋体书名确立作品锚点，`Tabs`（`:baseline="false"`、`plain-count`）退清层次，右侧仅“发布本章”为 `primary`，其余退为 `ghost`（`dirty`/`error` 时“保存草稿”升为 `secondary`）并把版本号简写为 `v2`；左侧目录树以 3 卷 24 章预设（`catalogPreset="many"`）验证多卷折叠（`Collapsible`），当前章浮起为与稿面同源的 `--page-surface` + `--shell-card-shadow` 素白纸笺（不贴左侧彩色竖条），状态符号静默留白（已发布无标记、未发布改动琥珀点、草稿空心圆环），非当前章字数平时隐去并在悬停、聚焦或选中时渐显，底部改用短截内缩细线与全宽幽灵“全部卷章 + 章节数”入口；桌面候选 A 工具条收为与稿纸齐宽（`720px` / `760px`）的轻停靠檐条。
- **第 2 轮移动端（`shell="r2"` 且容器宽 `≤ 720px`）**：主顶栏压成 `52px` 单行（左：目录抽屉按钮 + 书名下拉菜单承载 `写作 / 目录总表 / 作品设置` radio 切换与“返回创作中心”；右：保存图标按钮 + `primary`“发布” + `…` 菜单收放“版本历史 `vN` / 预览本章 / 账号”），状态轨常驻定高 `52px`（为 `44px` 按钮留出上下间距，所有按钮加 `focus-ring="inset"`），全部使用 `nb-ui` 原生 `size="touch"`（`44px`）。目录抽屉采用 `Drawer direction="left"`，卷标题与章节行均为 `size="touch"`（`44px`），底栏放“新建章节”与“导入”。斜杠菜单在 `shell="r2"` 候选 A 模式下同步开放；底部横滑工具条通过 `window.visualViewport`（`resize` + `scroll`）在覆盖式软键盘弹出时用 `translateY` 上抬，同时缩减 `editor-helpers.ts` 的锚点安全区底边；颜色面板传入 `:collision-boundary="scrollerRef"`，批注/链接/注音/方言微条及状态轨冲突/重试按钮统一切到 `size="touch"`（方言对齐在触控态改用 4 枚 `IconButton size="touch"`）。
- **已知 `nb-ui` 触控与无障碍边界**：`ColorSwatches` 仅支持 `sm`（18px）/ `md`（22px）、`Input` / `Select` / `Textarea` 仅支持 `sm` / `md`、`SegmentedControl` 仅支持 `xs` / `sm` / `md`、`Drawer` 头部内置关闭按钮固定 `h-7 w-7`（`28×28px`）且同时传 `title` 与 `#header` 插槽时会省略 `DrawerTitle` 触发无障碍告警、`SuggestionMenu` 与 `DropdownMenu` 行高由全局 `--menu-item-h` 控制且 `AnchoredPopover` / `SuggestionMenu` 未暴露 `collisionBoundary` prop。原型不绕开或覆写内部尺寸，保留组件默认行为并在评审交付中列出。
- 注意：`NovelsStudioEditor` 组件名以 `Editor` 结尾，Lab 索引 `component-index-model.ts` 默认推导为 `tight`；带 `vp=1440x900` 或 `vp=390x844` 打开时按指定视口铺满，正式接入 Lab 列表或重命名时可调整推导规则。

## 方言与格式子集

语言通过 `createMarkdownLanguage([...subset, coreSyntax], {frontmatter: false})` 构造：

- **启用方言**：`comment`（批注）、`callout`（提示块）、`align`（对齐）、`bilingual`（双语对照）、`ruby`（注音）、`text-marks`（文字颜色、高亮、上标、下标）。
- **核心语法**：段落、标题（`h1`–`h3` 入口，保留读取 `h1`–`h6`）、粗体、斜体（楷体字面）、删除线、行内代码、有序/无序/任务列表、引用、分隔线、代码块、链接（卡片与粘贴清洗均收紧至 `http:`、`https:`、`mailto:`）。
- **关闭项**：`html-embed`、`sticker` 不加载；界面不提供图片与表格入口；粘贴时移除 HTML 中的 `<img>`（保留 `alt` 纯文字）并拦截纯图片文件粘贴。
- **字数与上限**：使用 `@notnotype/nb-markdown-core` 的 `countWords(text, BUILTIN_DIALECT_TABLE)` 统计正文（被批注正文计入公开字数，意见不计入）；码点上限 `100,000`，达到 `80%`（`80,000`）起在状态轨显示 `当前 / 100,000` 徽标，未达时不显示。

## 数据

```ts
export type ShellVariant = "r1" | "r2";
export type CatalogPreset = "minimal" | "many";
export type ToolbarMode = "fixed" | "floating";
export type SaveState = "saved" | "dirty" | "saving" | "error" | "conflict" | "unwritable";
export type ChapterKind = "body" | "extra" | "note";
export type ContentPreset = "rich" | "empty" | "near-limit" | "over-limit";
export type DemoOverlayState = "none" | "selection" | "slash" | "comment" | "callout" | "bilingual" | "align" | "ruby" | "link";

export type NovelsStudioEditorProps = {
    /** 工作台外壳版本：r1 保留第 1 轮骨架供评审板对照，r2 启用第 2 轮案头纸笺外壳与移动端适配；默认 "r1"。 */
    shell?: ShellVariant;
    /** 目录样本预设：minimal 为 1 卷 2 章，many 为 3 卷 24 章；默认 "minimal"。 */
    catalogPreset?: CatalogPreset;
    /** 工具栏候选形态：fixed 为候选 A，floating 为候选 B；默认 "fixed"。 */
    initialToolbarMode?: ToolbarMode;
    /** 初始保存状态；默认 "saved"。 */
    initialSaveState?: SaveState;
    /** 初始正文样本预设；默认 "rich"。 */
    initialContentPreset?: ContentPreset;
    /** 初始章节类型；默认 "body"。 */
    initialChapterKind?: ChapterKind;
    /** 是否初始折叠目录树进入专注态；默认 false。 */
    initialFocusMode?: boolean;
    /** 是否初始显示加载骨架；默认 false。 */
    initialLoading?: boolean;
    /** 是否初始为只读态（作品下架或无权限）；默认 false。 */
    initialReadonly?: boolean;
    /** 是否在窄屏初始展开目录抽屉；默认 false。 */
    initialMobileTreeOpen?: boolean;
    /** 挂载后自动进入的演示浮层态；默认 "none"。 */
    initialDemoState?: DemoOverlayState;
    /** 仅用于 Lab 场景演示软键盘弹出时底条上抬高度（px）；真实运行时由 visualViewport 驱动。默认 0。 */
    simulatedKeyboardInsetPx?: number;
    /** 仅用于 r1-save-states 控制演示时自动保存防抖时长（毫秒）；默认 1500。 */
    autosaveDelayMs?: number;
};

export type NovelsStudioEditorEmits = {
    (event: "navigate", target: string): void;
    (event: "save", payload: {chapterId: string; title: string; kind: ChapterKind; contentMd: string; authorNote: string; force: boolean}): void;
    (event: "publish", payload: {chapterId: string}): void;
    (event: "update:content", contentMd: string): void;
};
```

暴露给 Lab 台子的控制方法：`setToolbarMode`、`setSaveState`、`applyContentPreset`、`setFocusMode`、`setLoading`、`setReadonly`、`setSimulatedKeyboardInset`、`triggerDemoState`、`triggerSaveNow`，以及响应式状态 `toolbarMode`、`saveState`、`contentPreset`、`focusMode`、`loading`、`readonly`、`wordCount`、`codePointCount`、`commentCount`、`lastNotice`、`contentMd`。

## 状态与动效

| 状态变化 | 过渡方式 | 时长与缓动令牌 |
| --- | --- | --- |
| 目录树展开 / 收起、稿面宽度 `720px ↔ 760px` | `width`、`opacity` | `--motion-layout`、`--ease-layout` |
| 候选 A 固定工具条显隐切换 | `grid-template-rows`、`opacity` | `--motion-move`、`--ease-layout` |
| 状态轨模式切换（正常 / 冲突 / 只读） | `opacity`（`out-in`） | `--motion-fast`、`--ease-layout` |
| 选区浮动菜单、方言编辑微条、批注卡、链接卡 | 由 `AnchoredPopover` 消费 `.nb-ui-popover-motion`（`opacity` + `scale(0.96 → 1)`） | `--motion-fast` |
| 斜杠块插入菜单 | 由 `SuggestionMenu` 消费 `.nb-ui-popover-motion--enter-only` | `--motion-fast` |
| 方言块聚焦虚线边界 | `outline-color` | `--motion-fast`、`--ease-layout` |
| 加载骨架与编辑稿面切换 | `opacity`（`out-in`） | `--motion-fast`、`--ease-layout` |
| 输入、选区更新、字数跳动 | 不加位移动效，字数与时间使用 `tabular-nums` | — |

所有自定义过渡在 `@media (prefers-reduced-motion: reduce)` 下降级为即时切换（`transition-duration: 0.01ms`）。

## 快捷键与输入法

- 格式与内容：`Ctrl/⌘+B` 粗体、`Ctrl/⌘+I` 斜体、`Ctrl/⌘+Shift+S` 删除线、`Ctrl/⌘+E` 行内代码、`Ctrl/⌘+Alt+M` 新建或编辑私有批注、`Ctrl/⌘+K` 插入或编辑链接、`Ctrl/⌘+Z` / `Ctrl/⌘+Shift+Z` 撤销与重做。
- 工作台级：`Ctrl/⌘+S` 立即保存草稿、`Ctrl/⌘+\` 折叠或展开目录树，统一在编辑器与工作台容器间去重处理，避免双重触发或被编辑器吞掉。
- 输入法（IME）：组字期间延后 `codec.write()`、停手写出（`150ms`）、自动保存防抖（`1500ms`）与浮动/斜杠菜单刷新；`Escape`、`Enter`、`Tab` 与方向键放行给输入法；`compositionend` 后的微任务补结算写出。

## 与真实实现的差异

- 保存、重试、冲突（409）、载入远端、覆盖远端与发布均在组件内部状态模拟，不发起网络请求。
- 色板受草稿区零字面颜色约束，运行时通过 CSS 主题变量采样换算为 6 位十六进制，使写出结果通过 `onlyColor()` 校验；真实实现需统一色板来源。
- 受字面字体约束，原型内行内代码与代码块改用 `--font-ui`，正式版可按阅读器与站点排版规范决定代码块字体。
- 顶栏中“目录总表”“作品设置”“历史”“导出/更多”以及左侧新建/导入章仅回显模拟事件，不切出写作视图。
- `r2-mobile-keyboard` 使用 `simulatedKeyboardInsetPx: 296` 在无真实软键盘的桌面浏览器中展示底条上抬位置与占位带；真实移动浏览器中覆盖式键盘（iOS Safari 等）由 `window.visualViewport` 差值驱动 `translateY`，伸缩式布局视口（Android `resizes-content` 或浏览器窗口压矮）由 flex 列布局自然贴底。
- `r2-desktop-tree-many` / `r2-mobile` / `r2-mobile-drawer` 中的第 3 至第 24 章为短示例底稿，用于校验 3 卷 24 章的滚动、折叠与三态圆点标记。

## 两个候选的取舍

- **候选 A（固定工具条）**：格式入口一目了然、对齐与标题级别随时可读、鼠标用户与不熟悉斜杠语法的网文作者学习成本低；窄屏固定在底部横滑并采用 `44×44px` 触控目标，可操作性稳定。代价是桌面端在状态轨下常驻占用 `44px` 纵向高度。
- **候选 B（选区浮动菜单 + 斜杠菜单）**：桌面写作面最安静，沉浸感强，适合连续输入正文；代价是块级格式（对齐、双语、提示块）可发现性依赖 `/` 习惯，窄屏选区浮动菜单易与系统原生复制/全选气泡竞争空间（本原型在窄屏改放选区下方并补右下角 `+` 按钮缓解）。

## 真实实现时的包归属建议

1. **`@notnotype/nb-markdown`**：补齐“按能力裁剪 core 扩展”选项（允许宿主真正关闭 `Image` 与 `MarkdownImagePaste`）、允许配置链接允许协议白名单（复用 `http/https/mailto`），并考虑导出无 `nbook/` 依赖的锚点计算 helper（`selection-anchor.ts`）与只读/编辑态共用色板常量。
2. **新建薄共享包或放入 `@notnotype/nb-markdown` 子路径（如 `@notnotype/nb-markdown/toolbar`）**：若决定与应用端共用批注卡、链接卡、注音卡、斜杠菜单与精简工具条，需先将 `MarkdownCommentCard`、`MarkdownTextPrompt` 及 `editing-actions` 适配层与 `nbook/plugins/editor/shared/contracts` 解耦；否则按本原型体量（约 4 个轻量组件）直接落在 `packages/nb-site-novels-web/src/components/studio/` 成本更低、不牵动应用端命令合同。
3. **`packages/nb-site-novels-web`**：保留工作台外壳、状态轨、串行保存队列、409 冲突确认框、切章守卫与 `visualViewport` 窄屏底部条适配，并将整个编辑区通过动态 `import()` 隔离在作者工作台懒加载块内。
4. **`packages/nb-site-novels-web/src/components/studio/ChapterHistoryDialog.vue`**：按调研建议改用 `RevisionDetail.blocks` + `ReaderBlockHtml` 渲染版本预览，避免方言源码裸露。

## 隐藏通道理由

- `state:local`：持有原型模拟的章节草稿副本、保存状态、防抖计时与 TipTap 编辑器实例。
- `env:timer`：`150ms` 停手写出防抖、`1500ms` 自动保存防抖与模拟网络保存延时，卸载前全部清理。
- `env:global`：监听工作台级键盘快捷键（`Ctrl/⌘+S`、`Ctrl/⌘+\`）、批注/链接浮层的外部点击关闭与窄屏 `visualViewport` 高度变化。
