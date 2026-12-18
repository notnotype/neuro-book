# NeuroBook IDE 模式外壳与主题外观整体重构施工蓝图（w00066/t10）

> 审计基线：基于真实工作树 `wb-t05-polish`（提交 `683707d38`）、`w39-t64-ide-plot-carriers`（提交 `11048983e`）及主仓 `docs/standards/`、`w00064-theme-glass-and-stages` 逐行源码盘点。所有文件路径、行号、CSS 类名、Token 取值与 E2E 选择器均为实测事实，可直接作为后续编码代理施工依据。

---

## 一、现状丑陋根因清单（真实源码精确定位）

### 1.1 顶栏 4 层叠叠乐拆解（IDE 打开 Markdown 章节默认共占 135px 垂直器械区）

在 IDE 模式下打开任一 `.md` 章节，编辑区上方默认纵向叠出整整 **4 层工具条 + 1 条进度条槽**（单行 Tab 时已占 `135px`；多行 `wrapTabs` 最多 3 行 Tab 时飙升至 `203px`）：

| 层级 | 视觉内容 | 真实源码路径与行号 | CSS 类名 / 高度 | 根因说明 |
|---|---|---|---|---|
| **第 1 层** | 全局标题栏（品牌 + 项目下拉 + 文件/编辑/视图/帮助 + 居中搜索框 + 3 布局开关 + 场景/IDE 切换） | `packages/neuro-book/src/plugins/workbench/web/components/WorkbenchTitleBar.vue`（L477–L760、L795–L816）、`shell/sizes.ts`（L10） | `.workbench-titlebar`：`height: 36px`（`SHELL_TITLEBAR_HEIGHT = 36`） | 左侧 4 项文本菜单与居中搜索、右侧 3 布局按钮 + 模式胶囊全部常驻同层，视觉重心偏杂。 |
| **第 2 层** | 编辑器 Tab 栏（+ 右侧标题动作：剧情画布 / 本章小抄 / 更多） | `packages/neuro-book/src/plugins/editor/web/components/EditorGroupHead.vue`（L164–L208、L246–L264）、`EditorTabBar.vue`（L153–L185） | `.editor-group-head__strip`：`min-height: 34px`；`.editor-tabs`：`--editor-tab-h: 34px`，`max-height: 102px`（3 行） | Tab 槽底色 `--editor-tabs-surface` 为 `color-mix(in srgb, var(--panel-surface) 93%, var(--text-main))`（`nbook/vars.css:350`），在亮色暖纸上混入 7% 深黑后发灰发脏；预览 Tab（`EditorTabBar.vue:108`）违规使用 `:class="preview ? 'italic' : ''"` 导致**中文斜体**。 |
| **第 3 层** | 文件面包屑条（`作品 › manuscripts.binder › 00003-xxx.md › # 标题`） | `packages/neuro-book/src/plugins/editor/web/components/EditorGroup.vue`（L231–L249）、`EditorBreadcrumbs.vue`（L203–L257） | `.editor-crumbs`：`height: 26px`（+ 下方 `EditorGroup.vue:247` 固定占位进度槽 `h-0.5` = `2px`） | `settings.ts:55–64` 默认 `breadcrumbs: true`；当 `markdownToolbarPlacement` 为 `"full"` 时，右侧 `toolbarSlot` 空着，整行 26px 只放一条极低频路径。 |
| **第 4 层** | Markdown 富文本通栏格式工具条（撤销/重做 + 块类型 + B/I/S/Code + 2 组取色器 + 链接/图/表情 + 3 列表 + 引用/Callout/代码块 + 对齐 + 清除 + `⋯`） | `packages/neuro-book/src/plugins/editor/shared/settings.ts`（L67–L93）、`packages/neuro-book/src/plugins/markdown/web/components/MarkdownControl.vue`（L62、L776–L778）、`MarkdownToolbar.vue`（L195–L296） | `.markdown-toolbar--full` + `.markdown-toolbar__row`：`height: 36px` + `1px` 底边框 = `37px` | `settings.ts:71, 83` 默认 `markdownToolbar: true` 且 `markdownToolbarPlacement: "full"`。尽管代码里**早已实现** `merged`（与面包屑合为 26px 单行，`MarkdownToolbar.vue:271–279`）以及选区浮动菜单 `MarkdownSelectionMenu.vue`（L135–L191），但 IDE 默认仍铺开一整条 37px 通栏。 |

> 合计高度：`36 + 34 + 26 + 2 + 37 = 135px`（不含 `22px` 底部状态栏 `.workbench-status-bar`），在 1440×900 视口中顶部器械直接吃掉约 15% 纵向空间，正文像被四道栏杆压在底下。

---

### 1.2 主题配色发闷、主色刺眼亮蓝、案台与稿纸零分层根因

| 问题类别 | 精确源码位置 | 现行值 / 代码 | 丑陋根因 |
|---|---|---|---|
| **主色高饱和刺眼亮蓝** | `packages/nb-ui/themes/nbook/colorways.ts`（L56–L59、L105–L108）；`themes/macos/colorways.ts`（L58–L74） | `nbook-light`: `--accent-main: #076ce1`、`--accent-text: #0e5bcb`；`nbook-dark`: `--accent-main: #0a84ff`、`--accent-text: #5eb0ff` | 照搬 Apple System Blue，高饱和电光蓝落在暖象牙纸面（`#fffcf5`）和暖黑砚台（`#201d1a`）上极度跳脱刺眼，破坏书籍纸墨沉静感。 |
| **高饱和亮蓝发光胶囊泛滥** | `packages/nb-ui/src/components/controls/SegmentedControl.vue`（L82、L182–L187）；`Button.vue`（L129） | `SegmentedControl` 默认 `variant: "solid"`，滑块铺满 `bg-[var(--accent-main)]` 并叠加 `shadow-[0_2px_8px_color-mix(in_srgb,var(--accent-main)_38%,transparent)...]`；`Button` primary 带 40% 亮蓝外发光晕 | 所有未显式传 `variant="pill"` / `"raised"` 的分段器（`PlotCanvasOverlay.vue:224`、`StoryBeatNet.vue:5911/6396/6398`、`StoryBeatArrange.vue:3638/3640/3719/3723`）全部默认渲染成刺眼荧光蓝实心块。 |
| **案台 / 侧栏 / 稿纸完全同色（零纸面分层）** | `packages/neuro-book/src/plugins/workbench/web/components/WorkbenchSurface.vue`（L812–L814）；`WorkbenchToolStrip.vue`（L443）；`packages/nb-ui/themes/nbook/vars.css`（L230、L256） | `.workbench-surface__card[data-panel-role] { background: var(--panel-surface); }`；`.workbench-tool-strip { background: var(--skin-activitybar-surface, var(--panel-surface)); }` | `nbook/colorways.ts` 虽设计了 `--bg-main`（案台 `#ece8df`）、`--bg-sidebar`（器械 `#f4f0e8`）、`--bg-panel`（纸 `#fffcf5`）三阶，但 `WorkbenchSurface` 把**工具卡片（侧栏/右栏/底栏）、活动栏与编辑区稿纸全部涂成同一个 `--panel-surface`（`#fffcf5`）**，`--sidebar-surface` 根本没被外壳消费！结果满屏都是同样白底的圆角块，仅靠 4px 缝隔开，稿纸毫无主角感。 |
| **护眼主题桌纸同色（完全发闷扁平）** | `packages/neuro-book/src/plugins/workbench/shared/eye-care-themes.ts`（L13、L24、L38、L49） | `EYE_SEPIA_LOOKS.light`: `--bg-main: #f4ecd8`, `--bg-panel: #f4ecd8`；`dark`: `--bg-main: #2a2520`, `--bg-panel: #2a2520`；`EYE_GREEN_LOOKS` 同理 | 违反 `nbook/colorways.ts` 不变量 ①（`--bg-panel` 必须亮于 `--bg-main`），导致在卡片外壳下窗体底与卡片完全同色，卡片边界只剩 1px 淡影，整体发闷无层次。 |
| **默认冷灰暗色兜底与缺少「月影灰」体系** | `packages/nb-ui/src/colorway/presets.ts`（L64–L98）；`packages/neuro-book/src/plugins/workbench/shared/themes.ts`（L184–L189） | 现行内置 4 套是 `nbook` / `macos` / `eye-green` / `eye-sepia`（外加 `nbook.theme-study.study`）；`macos-light` 为纯冷白 `#ffffff` + `#f6f8fa` 工业灰 | 缺乏一套协调的「宣纸白 / 素笺暖 / 月影灰 / 纸墨夜」纸墨色阶标准，导致亮暗切换与主题切换观感割裂。 |

---

### 1.3 侧栏、面板与 `t64` 剧情组件「后台盒子感、双层工具栏与幽灵 Token」清单

| 问题位置 | 精确文件与行号 | 具体表现与代码根因 |
|---|---|---|
| **面板头灰带 + 生硬内阴影线** | `packages/neuro-book/src/plugins/workbench/web/components/WorkbenchPanelHead.vue`（L315–L329） | `.workbench-panel-head` 写死 `background: color-mix(in srgb, var(--text-main) 3.5%, transparent)` + `box-shadow: inset 0 -1px 0 color-mix(in srgb, var(--divider) 78%, transparent)`，在每块工具面板顶上压出一条发灰条带，叠加左侧树根分组与右侧按钮后显重。 |
| **资源管理器图标噪音与密度** | `packages/neuro-book/src/plugins/explorer/web/plugin.ts`（L58–L79）；`ExplorerRow.vue`（L245–L322） | `files` 视图标题带挂 5 个动作（新建文件/新建文件夹/刷新/全部折叠/显示清单），再加面板框架 2 按钮（浮动/最大化）共 7 图标；`ExplorerRow.vue` 默认行距紧密且同时展示 twisty + 彩色 Catppuccin 图标 + 后缀名 + 行尾多状态锁/警告图标。 |
| **统一「故事」侧栏平铺导航与树衔接** | `packages/neuro-book/src/plugins/canon/web/entries-view.ts`（L352–L380） | 顶部总览入口区 `nav[data-sidebar-items]` 用 `border-b border-[var(--divider)]` 截断，选中行用 `bg-[var(--accent-bg)]`（当前为 10% 刺眼亮蓝底）+ `text-[var(--accent-main)]` 图标，与下方 `EntryTree` 共享单色面板底，分区层次弱。 |
| **`PlotCanvasOverlay` 双层顶栏叠叠乐（86px）** | `packages/neuro-book/src/plugins/plot/web/components/beats/PlotCanvasOverlay.vue`（L218–L261、L385–L395）；`StoryBeatNet.vue`（L5852–L5945、L6647–L6658）；`StoryBeatArrange.vue`（L3572–L3795、L4780–L4792） | 浮层外框 `.pco-head`（`42px`）直接套在 `StoryBeatNet` 的 `.bn-head`（`44px`）或 `StoryBeatArrange` 的 `.sba-head`（`44px`）之上，叠加出整整 **86px 双层横栏 + 两道底分割线**！双视图模式下更是「1 条总栏 + 左右各 1 条独立栏」，视觉极度拥挤。 |
| **`ChapterCheatView` 典型「灰槽套 8 个灰边框白盒子」** | `packages/neuro-book/src/plugins/plot/web/components/beats/ChapterCheatView.vue`（L452–L636、L689–L1092） | `.ccv-root` 涂 `--bg-main` 灰槽底（L697），内嵌白底 `.ccv-head`（L705）、白底带全框边框 `.ccv-beat-card`（L873–L883，`border: 1px solid var(--border-color); background: var(--bg-panel)`）、白底带边框 `.ccv-reminder-card`（L1004–L1017）、满屏胶囊 `.ccv-pov-pill`/`.ccv-tag-pill`/`.ccv-reminder-pill`（L935–L948、L1056–L1071），外加白底 `.ccv-foot`（L1081）。同时缺失 W-3「此刻舞台态势」核心价值：**在场人物此刻脑内认知（知道/误信楷体原句）与保密红线**。 |
| **4 处失效「幽灵 CSS 变量」（`t64` 新增代码硬伤）** | `PlotCanvasOverlay.vue`（L362、L378、L381、L493、L498）；`ChapterCheatView.vue`（L811、L816、L860、L879、L882、L964、L1011、L1016） | 1) `--bg-overlay` 不存在（`nb-ui` 是 `--overlay-bg`），回退到 `var(--text-main)` 34%，**导致暗色模式下遮罩发白起雾**；2) `--shadow-lg` 不存在（应为 `--elevation-dialog`），导致大浮层**零投影**；3) `--radius-sm`/`--radius-md`/`--radius-lg` 均不存在（`nb-ui` 是 `--radius-control`/`--radius-panel`/`--radius-dialog`），导致小抄卡片与空框**退化为 0px 直角方盒**；4) `--ease-out` 不存在（应为 `--ease-layout`），过渡曲线失效。 |
| **违反「零左粗边框 & 零中文斜体」禁条** | `packages/nb-markdown/src/display/markdown.css`（L86–L89、L113–L117、L330–L336）；`packages/neuro-book/src/plugins/editor/web/components/EditorTabBar.vue`（L108）；`StoryBeatNetCard.vue`（L147） | 1) `markdown.css:88` `.nb-markdown em, i { font-style: italic; }` 与 `L334` 占位符使用斜体，未消费 `nbook/vars.css:51` 已定义的 `--font-emphasis`（楷体）；2) `markdown.css:114` `blockquote { border-left: 3px solid var(--divider); }` 为典型 AI Slop 粗左边框；3) `EditorTabBar.vue:108` 预览标签对中文标题加 `italic`；4) `StoryBeatNetCard.vue:147` 拍卡使用 `.bnc-bar` 左侧彩色竖条。 |

---

### 1.4 暗色主题（纸墨夜）与四套主题一致性隐患

1. **暗色浮层遮罩发白 Bug**：`PlotCanvasOverlay.vue:362` 的 `var(--bg-overlay, var(--text-main))` 在 `nbook-dark` 下取到 `#efe9df` 的 34% 透明白雾，与 `nbook-dark` 本身 `--overlay-bg: rgba(0, 0, 0, 0.28)` 严重背离。
2. **暗色侧栏与稿纸融成一片**：`WorkbenchSurface.vue:812` 使工具卡与编辑卡同用 `#2d2925`，且暗色下 `--shell-card-shadow: 0 0 0 1px color-mix(in srgb, var(--text-main) 8%, transparent)`（`nbook/vars.css:430`）令每张卡片四边浮出均匀微白框，形成「网格框线感」，丢失「夜灯照在稿纸上、案台与侧栏退入暗影」的呼吸感。
3. **暗色下亮蓝过曝**：`--accent-main: #0a84ff` 在 `#2d2925` 暖暗底上色度极高，配合 `SegmentedControl` 默认 `solid` 38% 投影形成刺眼霓虹蓝斑。
4. **编辑器 Tab 槽暗色变亮反转**：`nbook/vars.css:350` 定义 `--editor-tabs-surface: color-mix(in srgb, var(--panel-surface) 93%, var(--text-main))`，在暗色下 `--text-main` 是浅白 `#efe9df`，混入 7% 后反而让 Tab 槽比正文纸面**更亮**（`#3a3530` > `#2d2925`），颠倒了「标签槽沉于稿纸之下」的物理层级！应改为与 `--bg-sidebar` 或 `--bg-main` 混合（亮暗方向一致沉降）。

---

## 二、目标视觉与结构规格

严格遵循 `ui-development/SKILL.md` 的**三层克制 shadcn UI 架构（L1 强制令牌 / L2 原语 + `cn()` / L3 自由排版）**、**零左粗边框**、**零中文斜体（强调一律用 `--font-emphasis` 楷体）**与**书籍器物纸墨美学**。

### 2.1 四套内置主题 L1 Token 建议值表（WCAG AA 全项数学验算通过）

> **与现行主题系统及 `w00064` 玻璃扩展位的衔接原则**：
> - `nbook` 主题包的 `light` / `dark` 直接承接 **宣纸白**（`nbook-light`）与 **纸墨夜**（`nbook-dark`）；
> - `eye-sepia` 升级为 **素笺暖**（补齐 `light` / `dark` 桌纸明度差，修复桌纸同色）；
> - 新增声明式内置主题 `moon-gray`（`base: "nbook"`）承接 **月影灰**（含 `light` / `dark`）；原有 `macos` 与 `eye-green` 保留不动，确保 `themes.e2e.ts` 与存量用户设置零破坏；
> - **100% 兼容 `w00064-theme-glass-and-stages`**：不修改 `ThemeDeclarationSchema` 的宽容读取逻辑，保留全部现有 L1 光学毛玻璃变量（`--glass-bg`、`--glass-bg-subtle`、`--glass-blur`、`--glass-border`、`--glass-rim`、`--glass-sheen`、`--overlay-surface`、`--dialog-surface`），第三方主题未来经 `Look.glass` 覆盖时可无缝接管；
> - **新增 1 个外壳角色变量 `--shell-tool-surface`**：默认兜底为 `var(--bg-sidebar)`（或由主题覆盖），将工具卡片（侧栏/右栏/底栏/活动栏）与稿纸卡片（`--panel-surface` = `var(--bg-panel)`）彻底拉开材质层级；同时修正 `--editor-tabs-surface` 为 `color-mix(in srgb, var(--bg-sidebar) 65%, var(--panel-surface))`，保证亮暗两态 Tab 槽均沉于稿纸半档。

#### 四套主题核心 33 色精选对照表（全部满足 `lum(panel) > lum(main)`、`lum(input) >= lum(panel)` 与 4 面最差对比度 `>= 4.5:1`）

| 语义角色 Token | 宣纸白（`nbook-light`） | 素笺暖（`eye-sepia` 昼） | 月影灰（`moon-gray` 昼） | 纸墨夜（`nbook-dark`） | 视觉层级语义 |
|---|---|---|---|---|---|
| `--bg-main` | `#edeae2` | `#eae0c9` | `#e6e8ec` | `#181614` | **案台底**（全屏最沉，承托圆角卡片） |
| `--bg-sidebar` | `#f5f2eb` | `#f1e8d4` | `#eff1f4` | `#201d1a` | **器物/侧栏面**（活动栏、侧栏、右栏、底栏） |
| `--bg-panel` | `#fdfbf7` | `#faf4e6` | `#f9fafb` | `#26231f` | **稿纸主面**（全屏最亮最净，主角编辑区） |
| `--bg-subtle` | `#f1ede4` | `#ece2cc` | `#eaedf1` | `#221f1c` | 次级底纹 / 面板轻底 |
| `--bg-input` | `#fdfbf7` | `#fbf7ec` | `#ffffff` | `#302c27` | 输入框（不变量 ②：`>= --bg-panel`，不挖黑洞） |
| `--bg-hover` | `#e6e1d7` | `#e2d6bc` | `#dde1e7` | `#332f2a` | 列表/按钮悬停态 |
| `--text-main` | `#1f1d1a` (≥12.9) | `#2a2319` (≥10.8) | `#1b1f24` (≥12.6) | `#ede7dc` (≥10.8) | 主墨色（徽墨/松烟白） |
| `--text-secondary` | `#4d4942` (≥6.87) | `#4e4434` (≥6.63) | `#4a525d` (≥6.02) | `#c2bab0` (≥6.92) | 次级文字 |
| `--text-muted` | `#605b52` (≥5.17) | `#5c513e` (≥5.40) | `#5b636e` (≥4.63) | `#a49c91` (≥4.90) | 弱化注记（4 面全过 AA 4.5） |
| `--text-inverse` | `#fdfbf7` | `#fbf7ec` | `#f9fafb` | `#181614` | 实心主按钮反色字（对 `--accent-main` 均 ≥6.6） |
| `--border-color` | `#dcd6ca` | `#d9ccb0` | `#d5dae1` | `#38332d` | 发丝分隔边 |
| `--border-strong` | `#c3bcb0` | `#bfaf8c` | `#b8c0cb` | `#4b453e` | 强调描边 / 高对比回退 |
| `--accent-main` | `#2b5f7e`（克制青黛） | `#7b4e1e`（沉木赭棕） | `#34597c`（月石靛蓝） | `#6da4c4`（夜青黛） | 主强调色（告别刺眼 `#076ce1`/`#0a84ff`） |
| `--accent-bg` | `rgba(43, 95, 126, 0.11)` | `rgba(123, 78, 30, 0.12)` | `rgba(52, 89, 124, 0.11)` | `rgba(109, 164, 196, 0.16)` | 选中浅底 |
| `--accent-text` | `#235370` (≥6.34) | `#6c4317` (≥5.94) | `#2b4d6d` (≥6.71) | `#7eb5d6` (≥5.99) | 链接与高亮字色 |
| `--selection-bg` | `rgba(43, 95, 126, 0.22)` | `rgba(123, 78, 30, 0.22)` | `rgba(52, 89, 124, 0.22)` | `rgba(109, 164, 196, 0.30)` | 正文选区底色 |
| `--status-info` | `#1d637d` | `#1e5c78` | `#1d5d8c` | `#6bc4d8` | 信息青（与主青黛区分色相） |
| `--status-success` | `#256d3d` | `#2c6435` | `#1f6c3d` | `#52bd77` | 松柏绿（已写/通过） |
| `--status-warning` | `#8b5413` | `#854f0b` | `#8a5210` | `#e3a247` | 琥珀黄（草稿/沉默伏笔，与主色严格区分） |
| `--status-danger` | `#b4372d` | `#a63126` | `#b4312d` | `#e57b70` | 朱砂红（冲突/红线/危险） |
| `--shadow-color` | `#352f27` | `#3c3120` | `#18202c` | `#000000` | 阴影基色（暖纸配暖影，冷灰配冷影） |
| `--overlay-bg` | `rgba(53, 47, 39, 0.18)` | `rgba(60, 49, 32, 0.20)` | `rgba(24, 32, 44, 0.20)` | `rgba(0, 0, 0, 0.38)` | 模态遮罩（给玻璃留可采背景） |

> 补充暗色配套：`eye-sepia` 暗色（案台 `#1f1b16` / 侧栏 `#26211b` / 稿纸 `#2d2721` / 输入 `#373028` / 主色 `#d8b26a`，四面最差对比度 `textMuted >= 5.12`）；`moon-gray` 暗色（案台 `#16181c` / 侧栏 `#1d2026` / 稿纸 `#23272e` / 输入 `#2c313a` / 主色 `#76a5cb`，四面最差对比度 `textMuted >= 4.96`）；`eye-green` 同步微调使 `--bg-main` 比 `--bg-panel` 沉一档（昼 `#d2e6d3` → `#e2f2e2`，夜 `#19231d` → `#212d26`）。

#### 四阶纸墨材质与卡片外壳层级规格（`nbook/vars.css` + `WorkbenchSurface.vue` + `WorkbenchToolStrip.vue`）

1. **L0 案台**：`--shell-ground: var(--bg-main)`；卡片间隙 `--shell-gap: 6px`（从 4px 略放宽至 6px，卡片呼吸感显著提升，且不破坏侧轨连接算法 `adjacency.ts`）。
2. **L1 器物与侧栏**：新增 `--shell-tool-surface: var(--bg-sidebar)`。
   - `WorkbenchSurface.vue:812` 拆分：`.workbench-surface__card[data-panel-role="tool"]` 与 `.workbench-tool-strip`（未设 `--skin-activitybar-surface` 时）消费 `var(--shell-tool-surface, var(--panel-surface))`；
   - `.workbench-surface__card[data-panel-role="editor"]` 独享 `var(--panel-surface)`（`--bg-panel`，全屏最亮稿纸面）+ 略深一层柔和卡片抬升阴影 `--shell-editor-shadow`；
   - `WorkbenchPanelHead.vue:325` 取消 3.5% 灰底带，改为 `background: transparent`，仅保留极轻发丝内底影 `color-mix(in srgb, var(--divider) 48%, transparent)`，保持 `border-bottom-width: 0px`（守住 `workbench-shell.e2e.ts:810` 断言）。
3. **L2 稿纸与阅读排版**：
   - `packages/nb-markdown/src/display/markdown.css:86–89`：`.nb-markdown em, .nb-markdown i` 改为 `font-style: normal; font-family: var(--font-emphasis);`（零中文斜体！拉丁文仍通过楷体栈自然回退或可配 `:lang(en)`）；`L334` 图片上传占位去掉 `font-style: italic` 改淡色圆角徽记；
   - `markdown.css:113–117`：`.nb-markdown blockquote` **彻底删除 `border-left: 3px solid var(--divider)`**，改为温润淡纸底 `background: color-mix(in srgb, var(--text-main) 3.5%, transparent); border-radius: var(--radius-control); padding: 0.7em 1.1em; font-family: var(--font-emphasis); color: var(--text-secondary);`（零左边框 + 楷体引文！）；
   - `EditorTabBar.vue:108`：预览标签（`preview`）取消 `'italic'` 类，改以轻量次级字色 + 细点/淡字重表达（`opacity-80` 或 `text-[var(--text-secondary)]`），保留 `data-editor-tab-preview` 属性供 E2E 与样式定位。
4. **L3 光学毛玻璃浮层**：`PlotCanvasOverlay`、菜单、设置窗、伴写卡统一消费 `.nb-ui-popover-surface` / `.nb-surface-glass-elevated` 与 `--overlay-bg`、`--elevation-dialog`、`--radius-dialog`，零硬编码色与零幽灵变量。

---

### 2.2 IDE 顶栏瘦身方案（4 层 135px → 2 层/按需 70px～98px，零功能退化）

#### 方案对比与推荐架构

| 顶栏层 | 现状（IDE 模式） | 重构后目标形态 | 功能零退化保障 |
|---|---|---|---|
| **第 1 层：全局标题栏**（`36px`） | 左：Logo + 项目 + 4 文字菜单；中：宽搜索条（最宽 360px）；右：3 布局钮 + 插件项 + 场景/IDE 胶囊 | 保持 `height: 36px`（不改 `SHELL_TITLEBAR_HEIGHT`，守住 `workbench-titlebar.e2e.ts` 全部让位与尺寸断言），但精修视觉：去除搜索按钮厚重二次背景框，改为低对比度轻透输入槽（`color-mix(in srgb, var(--text-main) 5%, transparent)` + 1px 发丝边）；`workbench-titlebar__layout--pressed` 从刺眼亮蓝字改克制青黛轻底。 | `data-titlebar-level`、F10/Alt 菜单、搜索最窄 120px、3 布局开关全部原样保活。 |
| **第 2 层：编辑器 Tab 栏**（`34px`） | 灰脏底 `--editor-tabs-surface` + 预览中文斜体 + 右侧标题动作 | 底色改温和沉降 `color-mix(in srgb, var(--bg-sidebar) 65%, var(--panel-surface))`；活动 Tab 与稿纸 `--panel-surface` 无缝融合，顶部加 1.5px 极细纸缘高光而非生硬黑框；**在 `EditorGroupHead` 右侧标题动作区增加一键展开/收起格式工具栏开关按钮（`nbook.editor.toggle-toolbar`，icon `i-lucide-type` 或 `i-lucide-sliders-horizontal`，已有命令 `TOGGLE_TOOLBAR_COMMAND`）**。 | Tab 拖拽、多行 `wrapTabs`、右键菜单、分屏、剧情画布/本章小抄入口 100% 保留。 |
| **第 3 层 + 第 4 层融合消解**（从 `26+2+37 = 65px` 压减至 **`0px` 或单行 `28px`**） | 默认同时渲染 26px 面包屑行 + 37px 通栏格式工具条（2 条全宽横杠叠在正文上） | **推荐方案（二选一待主人拍板，见第四节）**：<br>• **方案 A（推荐 · 极致干净 2 层 `70px`）**：IDE 模式 `markdownToolbarPlacement` 默认改 `"merged"` 且 `markdownToolbar` 默认改 `false`（按需一键展开），日常格式化靠已有 `MarkdownSelectionMenu.vue`（选中文本即浮现块类型/粗斜删代码/颜色/注音/批注）+ `/` 斜杠菜单 + Tab 栏右端 `Aa` 按钮一键展开融合工具条；面包屑行仅在打开文件有路径或用户开启 `markdownToolbar` 时出现单行 `28px`。<br>• **方案 B（稳妥 · 单行融合 3 层 `98px`，零破坏现有工具栏 E2E）**：保留 `markdownToolbar: true`，但将 `markdownToolbarPlacementSetting` 默认值从 `"full"` 改为 `"merged"`（`settings.ts:83`），让面包屑与格式工具条天然并入同一条 `28px` 无底线轻条（`EditorGroup.vue:231` 已有 `toolbarSlot`），立省 `37px` 与整整 1 层视觉横栏！同时精简 `MarkdownToolbar` 视觉：去掉通栏底边框，在 `merged` 态下按钮间用轻微留白替代密集 `|` 竖线。 | 两种方案均保留设置项 `nbook.editor/markdownToolbar`、`nbook.editor/markdownToolbarPlacement`（`full` / `merged` / `bottom`）与 `nbook.editor/breadcrumbs`，重度排版作者随时一键切回通栏或底浮条。 |

---

### 2.3 `PlotCanvasOverlay` 去双层顶栏方案（86px → 42px 单层融合顶栏）

**现状痛点**：`PlotCanvasOverlay.vue` 自己画了一条 `42px` 的 `.pco-head`（标题 + 三视图切换 + 移至标签页/右分屏/关闭），内部挂载的 `StoryBeatNet.vue` / `StoryBeatArrange.vue` 又各自画了一条 `44px` 的 `.bn-head` / `.sba-head`，叠成 `86px` 双层顶栏！

**单层融合重构设计（不破坏单页标签模式）**：

1. **给 `StoryBeatNet.vue` 和 `StoryBeatArrange.vue` 增加可选 props `embedded?: boolean`（默认 `false`）及 `headStart` / `headEnd` 具名插槽（或统一顶栏传送位）**：
   - 当以常规编辑器标签页打开（`embedded = false`）时，组件保持原有单层 44px 顶栏，所有单页 DOM/E2E 零变化；
   - 当挂在 `PlotCanvasOverlay.vue` 的 **单视图模式（`causal-net` 或 `arrange`）** 下时，传入 `:embedded="true"`：
     - `PlotCanvasOverlay` **不再渲染独立第二行外框头**，而是通过 `#head-start` 与 `#head-end` 插槽把「三视图切换胶囊（`data-plot-canvas-modes`）」注入子视图顶栏最左侧（紧挨世界线/章导航），把「移至标签页 / 右分屏 / 关闭」注入子视图顶栏最右侧（`data-plot-canvas-head` 挂在融合后的同一 `<header>` 上，保证 `plot-ide-carriers.e2e.ts:132` 点击 `[data-plot-canvas-head]` 依然命中！）。
     - 顶栏总高度直接从 `42 + 44 = 86px` 压减为 **`44px` 单层**！
   - 当切到 **双视图对照模式（`dual`）** 时：
     - 顶部保留精简 `38px` 融合总栏（标题 + 三视图切换 + 移至标签页/右分屏/关闭），左右两栏内部 `.bn-head` / `.sba-head` 自动进入 `compact` 轻条态（`height: 34px`，背景退为透明发丝底，弱化工具栏视觉重量，只保留本栏独有的查找/章跳转/视角切换，消除「三条一样重的白条」压迫感）。
2. **修复 `PlotCanvasOverlay.vue` 全部幽灵变量**：
   - `.pco-scrim`：`background: var(--overlay-bg); backdrop-filter: blur(8px);`（彻底修复暗色发白）；
   - `.pco-shell`：`border: var(--border-w) solid var(--glass-border); border-radius: var(--radius-dialog); background: var(--bg-main); box-shadow: var(--elevation-dialog);`；
   - `.pco-fade-*`：缓动曲线改为 `var(--ease-layout)`，时长消费 `var(--motion-dialog)` / `var(--motion-dialog-leave)`；
   - `SegmentedControl`（L224）：补齐 `variant="pill"`，告别刺眼亮蓝实底。

---

### 2.4 `ChapterCheatView` 无框纸墨「此刻舞台态势」重构方案

**现状痛点**：`ChapterCheatView.vue` 目前是灰底（`--bg-main`）上堆 8 个带边框白盒子（`.ccv-beat-card` / `.ccv-reminder-card`），且缺失作者写正文当下最需要的 **W-3「此刻舞台态势」**：在场人物此刻脑中知道什么、**误信什么（楷体原句）**、以及不可写穿的保密红线。

**真实后端数据锚定（100% 已有 API，零新建后端接口）**：
- `ChapterCheatView.vue` 已持有 `props.client: PlotAuthorClient`、`props.beatsStore: PlotBeatsSharedStore` 与 `currentChapterId`；
- 从 `chapterItems` 收集本章所有在场角色（从 `beatsStore.snapshot.value` 中本章 `changes` 的 `cast` 条目 id 集合提取，若本章未填 `cast` 则回退取 `secrets` 返回的 `main` 主要角色前 3 位）；
- 在现有 `refreshReminders(chapterId)` 的 `Promise.all` 中并行追加一次真实只读调用：
  ```ts
  props.client.call("secrets", {
      position: {kind: "chapter", chapter: chapterId, edge: "end"},
      mode: "planned",
      segment: "all",
      people: stagePeopleIds, // 本章在场角色 entryId 数组
      limit: 30,
  })
  ```
- 由返回的 `AuthorOutputs["secrets"]`（`plugins/plot/web/author.ts:51`、`core/author/secrets.ts:35–51`）直接投影出 **W-3「此刻舞台态势」** 三大模块：
  1. **在场人物脑内认知（按人物分组，无框发丝分隔）**：
     - 展示每个在场角色姓名 + 当前知情状态短标（知道 / 误信 / 怀疑 / 蒙在鼓里，仅用 6px 状态小圆点 + 文字，不套椭圆边框胶囊）；
     - 若某条秘密对该人物 `degree === "misbelieves"` 且存在 `belief` 字符串，直接用 **`font-family: var(--font-emphasis)`（楷体，零斜体，零左粗边框）** 呈现其脑内误信原句（例如 `「以为玉佩只是先母遗物」`），并标出与读者认知的落差（如「读者已知 · 角色蒙在鼓里」）；
     - 点击任意秘密行调用 `onOpenSecrets`（或经命令打开「谁知道什么」并定位）。
  2. **保密红线与本章伏笔（合并精简，无白盒）**：
     - 将 `beforeWriting` 返回的 `guards` / `overdue` / `premiseChanged` 与 `ledger` 本章伏笔节点统一收进无框发丝行列表；
     - 红线条目用朱砂点（`--status-danger`）+ 极淡朱砂底晕（`color-mix(in srgb, var(--status-danger) 7%, transparent)`，**绝不画左粗边框**），无红线时不占位。
  3. **本章拍序流（保留全部既有 `data-cheat-beat` 交互与快捷键）**：
     - **彻底移除 `.ccv-root` 的 `--bg-main` 灰槽与 `.ccv-beat-card` 的外框边框和白盒背景**！
     - 整体直接落在面板纸/侧栏自然底色上（`background: transparent`），每条拍改用 **无框排版行 + 极轻 `1px` 底发丝分隔线（`border-bottom: 1px solid color-mix(in srgb, var(--divider) 55%, transparent)`）**；
     - 序号 `01` 采用等宽淡墨数字（`tabular-nums`）挂左侧，状态仅用 6px 圆点，移除冗余「已写/待写」全文字 + 边框胶囊噪音，悬停才渐显行尾编辑/定位图标按钮；
     - 选中态改为极轻青黛底晕 `var(--accent-bg)` + 圆角 `var(--radius-control)`（彻底修复原先失效的 `--radius-md` / `--radius-sm` / `--ease-out`）；
     - 底部 `.ccv-foot` 去掉实心白底与硬顶线，改为轻透底条 + 2 枚克制 ghost/subtle 按钮。

---

### 2.5 `StoryBeatNet` / `StoryBeatArrange` 去亮蓝胶囊刺眼感方案

1. **全量替换刺眼 `solid` 分段器**：
   - `StoryBeatNet.vue:5911`（排法：横/纵/自动）、`L6396`（点亮：直接/上游/下游）、`L6398`（层数：1/2/3）：统一加 `variant="raised"`（浅轨 + 浮起纸面块 + 青黛字色）；
   - `StoryBeatArrange.vue:3638`（排布方向）、`L3640`（单轴/多视角）、`L3719`、`L3723`：统一加 `variant="raised"`；
   - `PlotCanvasOverlay.vue:224`（因果网/章节编排/双视图对照）：加 `variant="pill"`（与主工作台顶栏场景胶囊同源语言）。
2. **工具栏降噪与统一高度**：
   - `.bn-head` 与 `.sba-head` 背景统一用 `var(--shell-tool-surface, var(--bg-panel))`（单页模式贴合顶部器械，浮层模式无缝融入），减少不必要的 `|` 竖线分割；
   - `StoryBeatNet.vue:5906` 检查计数从高饱和警示背景收敛为轻量数字徽标，仅 `checkTotal > 0` 时给小琥珀点。
3. **卡片与标牌去左粗边框（渐进对齐零左边框规范）**：
   - `StoryBeatNetCard.vue:147` 的 `.bnc-bar` 左侧彩色色条（与 `StoryBeatNetSceneCard`、`StoryBeatArrangeCard` 同类）改绘为**标题行左侧 6px 圆润标签色点**或卡片右上角 2px×14px 轻印签，不再画贯穿卡片左缘的粗竖边条，彻底消除「卡片左侧贴色条」的模板感。

---

## 三、分片施工路线（Slice 1 → Slice 4）

> **全局施工铁律**：
> - 所有改动在独立 worktree 分支基于合入 `t05 + t56 + t64` 后的最新 `master` 开展；
> - **绝对不破坏** `w00066/t05` 场景模式（写作/设定/Agent 三景及 `FloatingShell` 写作搭子）；
> - **绝对不删改**既有 Playwright E2E 的 `data-*` 选择器与 ARIA 角色（除下表明确登记需同步更新的 1–2 处样式断言）；
> - 每个 Slice 独立提交、独立过单测 + 受影响 E2E + `nbdev shot` 2× 前后对比截图。

### Slice 1：L1 纸墨主题体系 + 原语去刺眼蓝 + Markdown 零左边框/零中文斜体

- **目标**：奠定全站温润纸墨底色（四套主题）与克制青黛主色，消除荧光蓝与 Markdown/Tab 斜体左边框违例。
- **精确修改文件列表**：
  1. `packages/nb-ui/themes/nbook/colorways.ts`：升级 `NBOOK_LIGHT`（宣纸白）与 `NBOOK_DARK`（纸墨夜）33 色；
  2. `packages/nb-ui/themes/nbook/vars.css`：新增 `--shell-tool-surface: var(--bg-sidebar)`、`--shell-editor-shadow`；修正 `--editor-tabs-surface` 为 `color-mix(in srgb, var(--bg-sidebar) 65%, var(--panel-surface))`（修复暗色反转）；调整 `--shell-gap: 6px`；保留全部 `--glass-*` / `--overlay-*` 兼容 `w00064`；
  3. `packages/nb-ui/src/tokens.css`：补充 `--shell-tool-surface: var(--bg-sidebar)` 兜底基线；
  4. `packages/neuro-book/src/plugins/workbench/shared/eye-care-themes.ts`：升级 `EYE_SEPIA_LOOKS` 为「素笺暖」（补齐桌/侧栏/纸三阶明度差），微调 `EYE_GREEN_LOOKS` 修复桌纸同色，新增 `MOON_GRAY_LOOKS`（月影灰昼/夜）；
  5. `packages/neuro-book/src/plugins/workbench/shared/themes.ts` & `locales/zh-CN.json` & `en-US.json`：在 `BUILTIN_THEME_CONTRIBUTIONS` 注册 `moon-gray`（「月影灰」），保持 `nbook`/`macos`/`eye-green`/`eye-sepia` id 不变；
  6. `packages/nb-markdown/src/display/markdown.css`：L88 `em/i` 改楷体 `--font-emphasis`（零斜体）、L114 `blockquote` 去 `border-left: 3px` 改纸底楷体引文、L334 去斜体；
  7. `packages/neuro-book/src/plugins/editor/web/components/EditorTabBar.vue`：L108 预览 Tab 去 `italic` 改轻次级态。
- **不破坏边界**：
  - 严格保持 `nbColorways.dark` 契约键数量与 `colorway.test.ts` 断言；
  - 保留 `nbook`/`macos`/`eye-green`/`eye-sepia` id 与 `themes.e2e.ts` 4.5:1 全项对比度门禁；
  - 不改 `ThemeDeclarationSchema` 字段集合（不抢跑 `w00064`）。
- **验证门禁**：
  - `bun run --cwd packages/nb-ui test`
  - `bun run test:affected`
  - `packages/neuro-book/e2e/themes.e2e.ts`、`theme-editor.e2e.ts`、`lab-layout-theme-bridge.e2e.ts`
- **2× 对比截图点位**：`宣纸白` / `素笺暖` / `月影灰` / `纸墨夜` 4 套主题下的 IDE 主屏（含 Markdown 含引用与强调正文）+ 设置页主题切换器。

---

### Slice 2：IDE 外壳纸墨分层 + 顶栏瘦身（4 层 → 2/3 层）+ 面板头与侧栏降噪

- **目标**：拉开「案台 → 侧栏器物 → 稿纸」三阶材质层级，压减 IDE 顶栏叠层高度，清理面板头灰带与侧栏视觉噪音。
- **精确修改文件列表**：
  1. `packages/neuro-book/src/plugins/workbench/web/components/WorkbenchSurface.vue`：`.workbench-surface__card[data-panel-role="tool"]` 消费 `var(--shell-tool-surface, var(--panel-surface))`，`[data-panel-role="editor"]` 独享 `var(--panel-surface)` 与 `--shell-editor-shadow`；
  2. `packages/neuro-book/src/plugins/workbench/web/components/WorkbenchToolStrip.vue`：L443 默认底色改为 `var(--skin-activitybar-surface, var(--shell-tool-surface, var(--panel-surface)))`，微调活动指示块与未选中图标透明度；
  3. `packages/neuro-book/src/plugins/workbench/web/components/WorkbenchPanelHead.vue`：去掉 L325 的 3.5% 灰底带，保留 `border-bottom-width: 0px` 与极轻发丝底影；
  4. `packages/neuro-book/src/plugins/workbench/web/components/WorkbenchTitleBar.vue`：优化 IDE 模式下搜索条轻透质感与布局按钮按压态（不改 `height: 36px`、`data-titlebar-level` 让位算法与任何 `data-titlebar-*` 选择器）；
  5. `packages/neuro-book/src/plugins/editor/shared/settings.ts` & `web/components/EditorGroup.vue` & `EditorGroupHead.vue` & `EditorBreadcrumbs.vue` & `plugins/markdown/web/components/menus/MarkdownToolbar.vue`：按主人拍板（第四节决策 1）将 IDE 默认工具栏收敛为 `merged` 单行融合或默认折叠 + Tab 栏右端 `Aa` 开关一键展开；精修 `EditorTabBar.vue` 活动页签与稿纸无缝衔接；
  6. `packages/neuro-book/src/plugins/explorer/web/components/ExplorerRow.vue` & `canon/web/entries-view.ts` & `canon/web/components/entries/EntryTree.vue`：微调行高留白（28px）、收紧图标与次级文字对比层级，让侧栏从「密集文件后台」转变为「安静目录索引」；
  7. 同步更新断言：`packages/neuro-book/e2e/workbench-shell.e2e.ts`（L802 区分 tool 卡校验 `--shell-tool-surface` 与 editor 卡校验 `--panel-surface`）及 `e2e/markdown-editing.e2e.ts`（若决策 1 改变默认 `markdownToolbarPlacement` / `markdownToolbar`，同步默认行为测试并保留 `full`/`merged`/`bottom` 全覆盖）。
- **不破坏边界**：
  - 严禁改动 `workbench-titlebar.e2e.ts` 的 `height === 22`（状态栏）、`data-titlebar-level` 0–5、`search >= 119.5px`；
  - 严禁影响 `w00066/t05` 场景模式（`writing` / `canon` / `agent` 三景均继续走 `focusEditor: true` 与 `ChaptersView`）；
  - 保留 `[data-editor-group-active] .markdown-toolbar`、`.editor-crumbs`、`[data-panel-head]`、`[data-tool-entry]` 全部选择器。
- **验证门禁**：
  - `bun run test:affected`
  - `e2e/workbench-shell.e2e.ts`、`e2e/workbench-titlebar.e2e.ts`、`e2e/editor-area.e2e.ts`、`e2e/markdown-editing.e2e.ts`、`e2e/files-explorer.e2e.ts`
- **2× 对比截图点位**：1440×900 IDE 模式打开第 3 章正文（宣纸白 + 纸墨夜各 1 张，标注顶部总高度对比）、390×844 窄屏、场景模式写作景回归对照。

---

### Slice 3：`PlotCanvasOverlay` 单层融合顶栏 + `StoryBeatNet` / `StoryBeatArrange` 去刺眼蓝

- **目标**：消融大画布浮层 86px 双层顶栏为 44px 单层，修复 4 处失效幽灵 CSS 变量，全面消除剧情画布高饱和蓝胶囊。
- **精确修改文件列表**：
  1. `packages/neuro-book/src/plugins/plot/web/components/beats/PlotCanvasOverlay.vue` & `.md`：修复 `--bg-overlay`→`--overlay-bg`、`--shadow-lg`→`--elevation-dialog`、`--radius-lg`→`--radius-dialog`、`--ease-out`→`--ease-layout`；单视图模式通过子视图顶栏插槽融合为单行 `44px`（保留 `[data-plot-canvas-head]`、`[data-plot-canvas-modes]`、`[data-plot-canvas-to-tab]`、`[data-plot-canvas-split-right]`、`[data-plot-canvas-close]`）；`SegmentedControl` 改 `variant="pill"`；
  2. `packages/neuro-book/src/plugins/plot/web/components/beats/StoryBeatNet.vue` & `.md`：新增 `embedded?: boolean` + `#head-start`/`#head-end` 插槽；3 处 `SegmentedControl`（L5911/L6396/L6398）改 `variant="raised"`；精修 `.bn-head` 高度与色阶；
  3. `packages/neuro-book/src/plugins/plot/web/components/beats/StoryBeatArrange.vue` & `.md`：新增 `embedded?: boolean` + `#head-start`/`#head-end` 插槽；4 处 `SegmentedControl`（L3638/L3640/L3719/L3723）改 `variant="raised"`；双视图模式支持 `compactHead` 轻条态；
  4. `packages/neuro-book/src/plugins/plot/web/components/beats/StoryBeatNetCard.vue`（及关联 `StoryBeatNetSceneCard.vue`）：将 `.bnc-bar` 左粗竖条收敛为标题轻色点，遵守零左边框规范。
- **不破坏边界**：
  - `plot-ide-carriers.e2e.ts` 全流程（呼出浮层、三视图切换、双视图选中联动、点击 `[data-plot-canvas-head]` 后 Esc 先关编辑窗再关浮层、右分屏对照）100% 绿灯；
  - 独立标签页模式下的 `StoryBeatNet` / `StoryBeatArrange` DOM 测试与 E2E 零退化。
- **验证门禁**：
  - `bun run test:affected`
  - `packages/neuro-book/src/plugins/plot/web/beats/ide-carriers.dom.test.ts`
  - `e2e/plot-ide-carriers.e2e.ts` 及剧情因果网/章节编排相关 E2E
- **2× 对比截图点位**：`PlotCanvasOverlay` 因果网单视图、章节编排单视图、双视图对照（宣纸白 + 纸墨夜），重点验证单层顶栏与暗色遮罩无发白。

---

### Slice 4：`ChapterCheatView` 无框纸墨「此刻舞台态势」重构

- **目标**：彻底消灭 8 个灰边框白盒子，接入真实后端 `secrets` 数据，落地 W-3「此刻舞台态势」（在场人物脑内认知 + 楷体误信原句 + 保密红线 + 无框发丝本章拍流）。
- **精确修改文件列表**：
  1. `packages/neuro-book/src/plugins/plot/web/components/beats/ChapterCheatView.vue` & `.md`：
     - 清除 `.ccv-root` 灰槽底、`.ccv-beat-card`/`.ccv-reminder-card` 外框白盒与 4 处幽灵变量（`--radius-sm`/`--radius-md`/`--ease-out`）；
     - 在 `refreshReminders` 中并行读取 `props.client.call("secrets", {position: {kind: "chapter", chapter: chapterId, edge: "end"}, mode: "planned", segment: "all", people: stagePeopleIds, limit: 30})`；
     - 顶部新增无框发丝「此刻舞台态势 · 在场人物脑内认知」区块（在场人物知情态 + 楷体 `--font-emphasis` 误信原句 + 读者信息差提示 + 红线预警）；
     - 本章拍流改为无框排版行 + 发丝底分隔 + 悬停显操作图标；保留全部既有 `data-plot-chapter-cheat`、`data-cheat-chapter`、`data-cheat-beat`、`data-cheat-open-canvas`、`data-cheat-split-arrange` 选择器；
  2. `packages/neuro-book/src/plugins/plot/web/plugin.ts`：向 `ChapterCheatView` 补传 `onOpenSecrets: () => execute(OPEN_SECRETS_COMMAND, {})` 回调（点击人物认知行直达保密表）；
  3. `packages/neuro-book/src/plugins/plot/locales/zh-CN.json` & `en-US.json`：补充舞台态势文案（在场认知 / 误信 / 蒙在鼓里 / 读者已知 / 保密红线）；
  4. `packages/neuro-book/src/plugins/plot/web/beats/ide-carriers.dom.test.ts`：补充舞台态势在场人物误信渲染、无秘密降级隐藏、点击跳转保密表单测。
- **不破坏边界**：
  - 保持原生 `workbench.views` 停靠/拖拽/浮动能力不变；
  - 离线或无秘密数据时静默不渲染空认知段，保持紧凑简洁；
  - 绝不使用任何左粗边框或中文斜体。
- **验证门禁**：
  - `bun run test:affected`
  - `ide-carriers.dom.test.ts`、`e2e/plot-ide-carriers.e2e.ts`
- **2× 对比截图点位**：IDE 右栏停靠「本章小抄 · 此刻舞台态势」（星瑕样本第 3 章，宣纸白 + 纸墨夜各 1 张；窄宽 240px 极限宽度 1 张）。

---

## 四、风险与需主人拍板的 3 个关键取舍点

1. **取舍点 1（顶栏瘦身力度）：IDE 模式下 Markdown 格式工具栏的默认形态？**
   - **选项 A（推荐，2 层 `70px`）**：默认收起固定工具栏（`markdownToolbar: false`，`markdownToolbarPlacement: "merged"`），日常靠选中文本浮现 `MarkdownSelectionMenu` + `/` 斜杠菜单，并在编辑器 Tab 栏右侧放一枚 `Aa` 快捷按钮一键展开融合单行工具条。观感最接近纸墨写作器，但需同步调整 4 个依赖默认显示 `.markdown-toolbar` 的旧 E2E 用例（`markdown-editing.e2e.ts`、`editor-font-size.e2e.ts`、`sticker-picker.e2e.ts`、`markdown-links-images.e2e.ts`）改为显式开启工具栏或点 `Aa` 展开。
   - **选项 B（稳妥，3 层 `98px`）**：保持 `markdownToolbar: true`，仅把 `markdownToolbarPlacement` 默认值从 `"full"` 改为 `"merged"`（与面包屑合为单行 `28px`）。立省 `37px` 与整整一层横栏，上述 4 个 E2E 几乎零改动（仅更新 `markdown-editing.e2e.ts:193` 默认位置用例）。

2. **取舍点 2（主强调色性格）：默认主题主色是否从 Apple System Blue 全面收束为克制青黛/墨蓝？**
   - **选项 A（推荐）**：`nbook-light` 收束为青黛 `#2b5f7e`、`nbook-dark` 收束为夜青黛 `#6da4c4`，配合 `SegmentedControl` 切 `raised`/`pill`，全站瞬间告别冷硬电子蓝，呈现温润纸墨器物感（`macos` 主题包仍保留原版 System Blue 供偏爱苹果风用户选择）。
   - **选项 B（保守）**：保留 `nbook` 原 System Blue（`#076ce1` / `#0a84ff`），仅把所有 `SegmentedControl` 从 `solid` 改为 `raised`/`pill` 并削减 `Button` 蓝晕。改动面更小，但链接、焦点环与选中态仍偏冷电子蓝。

3. **取舍点 3（卡片材质与四套主题命名映射）：工具面板底色分层与存量护眼主题如何兼容？**
   - **推荐落法**：
     1. 引入 `--shell-tool-surface: var(--bg-sidebar)` 让活动栏/侧栏/右栏/底栏退后半档、稿纸独享最亮 `--bg-panel`，并同步更新 `workbench-shell.e2e.ts:802` 的工具卡断言；
     2. 保留 `nbook` / `macos` / `eye-green` / `eye-sepia` 原有 id，**把 `nbook` 亮暗升级为「宣纸白 / 纸墨夜」、把 `eye-sepia` 升级为「素笺暖」、新增 `moon-gray`「月影灰」**（不删除 `eye-green` 与 `macos`，确保老用户设置与 `themes.e2e.ts` 零破坏）。
   - **风险提示**：改动 `--shell-gap`（4px→6px）与工具卡底色后，需在 Slice 2 实测 `WorkbenchSurface` 侧轨连接动画（`capLeaves` / `swap-backdrop`）及 `nbook.theme-study.study` 书房场景图右下角渐变遮罩，确认无像素缝或对比度跌破 4.5。
