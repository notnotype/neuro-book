# w00063 t45 实施计划：表单自由设计对出的十一处库改动

## Context

w00039 t54 第 25 轮自由设计（Opus 出页面，Sonnet 对 nb-ui 逐项对照）对出库里画不出来的地方，开发者在评审板 `review v26` 题 `r25-lib` 选了九项，范围与影响面见 [README](README.md) 的表。第十一段交回后，Gemini 的组件复盘又报两项（`Select` 不收空字符串选项值；`Popover` 里套 `DropdownMenu` 时按 Esc 关不掉），本计划并成第 10、11 项。合入后 t54 的两个界面改表单（t54 第十二段）。

- 依据：对照报告 `.local/agent/works/w00039-novel-writing-plugins/tasks/t54-plot-ui-redesign/designer/r24-free/compare.txt`（A8 到 A23 各条的数值与改法）、自由设计的页面与截图（同目录 `shots/`）。
- 开发者已确认：九项的范围与取舍（`r25-lib` 的选择）；不做 `SegmentedControl` 中性档、`Badge` 整数高度。
- 本会话按 `autonomous-delivery` 推进：计划不等开发者确认，本该开发者定的点记进 [待确认清单](../../pending-confirmations.md)。
- 工作分支 `feat/w00063-t45-form-library-gaps`，worktree `.worktree/w00063-t45-form-library-gaps`，每项一个提交。

## 技术选型

无新依赖。第 10 项先查 reka-ui 上游对 `SelectItem` 空值的说法（文档与 issue）再定，不凭推断绕路；第 11 项先在真实浏览器复现，复现不了不改代码。

## 关键设计

写法统一：新属性与新插槽都可选，缺省外观不变；每个组件先改同名 `.md` 再改 `.vue`；颜色、圆角、间距只读已登记的变量，不为单个消费点加公共变量，组件自己要的量写成组件内的本地变量。

### feedback/Popover.vue（第 1 项）

- 新属性 `title?: string`（头左侧标题）；新插槽 `header-extra`（头右侧概况）、`footer-leading`（脚左的次要入口）、`footer`（脚右的按钮，右对齐，间距 6）。四者都没给时仍是现在的 `p-3` 纯盒子，DOM 与类名不变。
- 给了任一个就是“结构模式”：根上不再有 `p-3`（根内边距恒为 0），内边距归身；头与脚通栏，左右留白与身的内边距读组件内本地变量（缺省 `--space-4`），脚上沿一条 `--divider`。结构模式下调用方 `contentClass` 里的内边距类不生效（实搜 `contentClass` 传内边距的有 6 处，都不用结构模式，`.md` 写明）；浮层内角由 `--nb-popover-pad` 推出（`styles.css` 的几何约束），结构模式下身里的 `.nb-ui-menu-item` 圆角要随身的内边距，实现时对着 `styles.css` 278 到 283 行核对。
- 可访问名：给了 `title` 且没给 `label` 时，面板用 `aria-labelledby` 指向标题元素（`useId` 生成 id）；两者都给时 `label` 优先。
- 焦点顺序：结构模式下打开时初始焦点优先落在身里第一个可聚焦元素（`onOpenAutoFocus` 里处理），身里没有再回到默认；用例覆盖“`header-extra` 放按钮时初始焦点仍在身里的字段”。
- 小尖：不改代码，先在 Lab 出验证稿（亮暗两主题、72% 玻璃外框、`arrow` 开、`side` 四个方向与 `align` 三档各看一次，接缝只在某些侧出现也算失败）。露线就改成有 `arrow` 时外框底换成实心 `--bg-panel` 并用同色同边的旋转方块盖住接缝；改不干净就在 `.md` 写“不支持玻璃主题”并记待确认。验证稿放 Lab 场景，不入产品代码。

### popup/SuggestionMenu.vue 与 suggestion-menu.ts（第 2 项）

- `SuggestionMenuItem` 加 `description?: string`（第二行说明，`MenuRow` 已支持 `description` 与 `descriptionId`，只是类型与透传没接上）、`activeHint?: string`（只在 `activeId` 那一行行尾画成 `Kbd`，如 `↵`）。
- 行尾四块东西的布局先定（实现前写成 `.md` 里的一张表）：从左到右 `hint`（放不下时先截它）、`activeHint` 键帽、`status` 列、勾；有一项带 `activeHint` 就每行留出同宽的位置（同 `status` 列的做法），名称右缘对齐；`activeHint` 画进 `aria-hidden` 的元素，不进选项的可访问名。
- `description` 给选项写 `aria-describedby`：描述元素的 id 从选项序号派生；禁用项没有选项 id，改用项自己的 id 派生，实现时在 `suggestionOptionId` 旁加一个同构函数。
- 新作用域插槽 `item-label`（参数 `{item, active}`），替换名称格，供时间栏候选行画“记号块、引用、结果”；不给时与现在相同。这条在上下键连按时会重算每行，`.md` 写明插槽内容要轻，用例量一遍 200 项连按。
- “不抢焦点”现在只靠 `onSurfaceMousedown` 放行 `FOCUSABLE`：放行范围收窄到 `[data-suggestion-menu-header]` 内，行内插槽里的按钮按下不移走输入处的焦点；用例先变异。改前搜现有调用方有没有在 `header` 以外放可聚焦元素的。
- `TagInput`、`SearchSelect`、`QuickPick` 间接用，要核对外观没变。

### popup/Select.vue（第 3、10 项）

- 第 3 项：`variant?: "field" | "inline"`，缺省 `field`。`inline` 不挂 `nb-ui-control`：无外框无底，高 24，圆角 `--radius-inline` 以上，字号继承，悬停铺 `--text-main` 8%，打开态自写底色，右侧 12px 箭头，聚焦环用 `nb-ui-focus-ring`；`size`（含 `touch`）在 `inline` 下忽略；`invalid` 只写 `aria-invalid`，出错外观由外层字段负责；`readonly` 只去掉箭头；浮层宽度取 `max(触发器宽, 10rem)`，不夹成触发器那几十像素。`.md` 与用例都写。
- 第 10 项：选项值可以是空字符串（“不限”“未退役”）。封装层把 `""` 映射成内部哨兵 `__nb-ui:empty__`（带库名前缀；选项值恰好等于它时 `console.error`，`.md` 写“保留”）再交给 reka，选回来时映回 `""`。有 `""` 选项时：`modelValue` 为 `""` 显示该选项的名称，永远没有占位，`required` 也永远满足（`.md` 写明“没选”与“选了不限”在值上不可区分）；没有 `""` 选项时行为不变。
- `name`：reka 在有 `name` 时渲染隐藏的原生 `<select>`，值会是哨兵。有 `""` 选项且给了 `name` 时，不把 `name` 交给 reka，封装层自己渲染 `<input type="hidden" :name :value="modelValue">`；用例断言 `FormData` 里是 `""`，并测浏览器自动填充路径映回。
- 上游依据：reka-ui 2.10.3 的 `SelectItem` 在 `value === ""` 时抛错，原因是空串被保留为“清除并显示占位”，是有意的。所以这是本库的取舍（待确认清单）。
- 77 个调用方里没有传 `value: ""` 的（审查与自查都搜过）；业务里自己绕的 `"__none__"` 约十个文件（plot 插件九个、`nb-site-novels-web` 的 `ImportDialog.vue`，`RolesPage.vue` 用 `__follow__`）不在本 Task 迁，记一条 followup 到 w00063 README“后续”。

### display/Kbd.vue、controls/Button.vue（第 4 项）

- `Kbd` 加 `tone?: "default" | "inherit"`：`inherit` 时底 `currentColor` 14%、无描边无阴影、字 `currentColor` 75%。
- `Button` 加 `kbd?: string`：按钮末尾画一枚 `Kbd tone="inherit" size="sm"`，放进 `aria-hidden` 的包裹里，不进按钮的可访问名（规范“画在伪元素里的字会进读屏名”同类问题）；禁用时跟着按钮字色，不另设。

### display/Badge.vue、display/Chip.vue、form/TagInput.vue（第 7 项）

- `Badge`、`Chip` 加 `color?: string`（任意 CSS 颜色，与 `tone` 互斥，同时给时 `color` 优先）。给了 `color` 且没写 `variant` 时，`Badge` 缺省用 `soft`（缺省 `solid` 会得到白字压浅色底，亮色主题下黄、青柠、薄荷的反白字只有 1.5 到 1.7:1）；`solid` 配 `color` 仍可写，对比度由调用方负责（`.md` 写明）。`Badge` 写已有的 `--nb-badge-tone*` 四个变量，字色往正文色混一半（比状态色的 65% 更靠近正文色，因为分类色常是浅色），底 12%、描边 30%；`Chip` 没有这套变量，加 `--nb-chip-*` 同配方。
- 对比度：实现时按 WCAG 公式对一排代表色（t54 的 8 个视角色板与常见分类色）在四个主题的亮暗两态算，混合比例按结果定，单测里解析这排色断言 ≥ 4.5:1；`.md` 写“对比度只对测过的色板保证，很浅的颜色由调用方选深一档”。
- `Chip` 加 `shape?: "rect" | "pill"`，缺省 `rect`。
- `TagInput` 加 `itemColors?: Readonly<Record<string, string>>`（值到 CSS 颜色），项按配方上色；项现在是字符串，不改成对象。颜色字符串无效时浏览器忽略，项回到缺省灰（`.md` 写）。

### 标签圆角（第 6 项）

- 新增圆角变量 `--radius-tag`，缺省写成 `max(var(--radius-inline), calc(var(--radius-control) - 1px))`：nbook（控件 6）得 5，editorial（4）得 3，aurora（8）得 7，macOS（10）得 9，不在各主题里单独覆盖（同 `--radius-inline` 的先例）。登记在 `src/tokens.css` 与 `src/theme/tokens.ts` 的圆角一组，同步 `tokens.test.ts`（补一条带缺省值的断言）、`ui-development-spec.md` 第 3 节的圆角消费规则（第 74 行附近）、设计语言的圆角表；`Chip` 与 `TagInput` 的项改读它，`Badge` 不动。两个消费点，符合“公共变量先判断归属”。
- `TagInput` 的项圆角现在是同心圆角 `max(2px, calc(var(--radius-control) - 4px))`（外框 6 减内边距 3 与描边 1），改成 5 以后项靠外框拐角处的缝形状会变：Lab 里把 `TagInput` 带项的四角放大看，必要时项圆角取 `min(var(--radius-tag), …)`，结论写进 t45 README。

### feedback/DialogSurface.vue 与新组件 ObjectHeader（第 8 项）

- 对象窗口的抬头现在写在 `DialogSurface.vue`（模板约 143 到 160 行、样式 `.nb-dialog__object-*` 与 `.nb-dialog__header--object`），根是 `<header>` 且身兼多职。抽成 `feedback/ObjectHeader.vue` 并从入口导出，单根，属性 `kind`（必填）、`dragHandle`（根上写 `data-dialog-drag`，窗口拖动靠 `useFloatingWindow` 的 `closest("[data-dialog-drag]")`，同时 move 光标；不叫 `draggable`，避免与原生属性混）、`closable`、`closeDisabled`（对应现在关闭键的 `:disabled="busy"`）、`closeLabel`、`inset`（是否带左右留白），插槽 `header-extra`、`heading`、`subheading`，事件 `close`；`class`、`style`、`data-*` 透传到根（`headerClass`、滚动后的分隔线 `boxShadow`、`is-flush`、`data-dialog-object-header` 都靠它）。
- `DialogTitle`（读屏名字，reka 的，要求在 `DialogRoot` 里，`FloatingWindow.test.ts` 断言 `aria-labelledby` 指向它）留在 `DialogSurface`，不进 `ObjectHeader`，否则在 `Splitter` 面板里因缺注入失败。
- 留白：现在抬头的左右留白只在 `flush` 时才有（`.is-flush > *`）；`ObjectHeader` 只在 `inset` 时加 `padding-inline: var(--nb-dialog-pad-inline, calc(var(--panel-p) + var(--space-4)))`（窄档取 `--panel-p`，由调用方写 `--nb-dialog-pad-inline` 选），`DialogSurface` 传 `inset = flush`，不 flush 的对象窗口外观不变；放进 `Splitter` 面板时自带缺省，不依赖对话框外框定义的变量。样式整体搬进 `ObjectHeader` 的 scoped 块。
- 转发插槽用 `<template v-if="$slots.heading" #heading>` 形式，否则 `ObjectHeader` 里 `$slots.heading` 恒为真，多出空行。
- 验证：`FloatingWindow` 对象窗口场景改前改后截图对照，覆盖三种：`flush`、不 `flush`、窄框；新用例“给 `kind` 不给 `heading`”“busy 时抬头关闭键禁用”“在没有对话框的容器里画出来”；现有 `DialogSurface`、`FloatingWindow` 测试与 `dialog-surfaces.spec.ts` 照过。
- `ObjectHeader` 的入口导出、类型与 `sdk/components.ts` 登记都在本片（S6）做，不拖到后面。

### feedback/InlineNotice.vue（第 9 项，新组件）

- 一行图标加状态色字：属性 `tone?: "info" | "success" | "warning" | "danger"`（缺省 `warning`）、`iconClass?`、`visible?: boolean`（缺省 `true`）；默认插槽是文字。`visible` 为 `false` 时高度不变、内容透明且移出读屏与 Tab（`visibility` 加透明度过渡），让调用方用“预留位置”的写法，不靠 `v-if` 推动下面的字段（这正是 `Banner` 退役的原因）；不给 `visible` 就是普通一行，调用方愿意用 `v-if` 也行。
- 单行，超出截断，截断时 `title` 给全文；`.md` 写“不超过一行的文字”。`role` 缺省 `status`（行内字段提示会随输入反复出现，`alert` 会打断输入），要 `alert` 的调用方自己传 `role`；`id` 等属性透传到根，字段用 `aria-describedby` 关联。字色同 `Badge` 的配方（状态色往正文色混），保证 4.5:1。
- 新组件按 `components.md`：先写 `.md`（含能力标签）再写 `.vue`；入口、`sdk/components.ts` 与 `sdk.test.ts`、`packages/nb-ui/README.md` 的组件清单、Lab 登记（`fixtures/nb-ui/feedback.ts`）都在本片（S7）做。

### controls/Button.vue 禁用态（第 5 项，改现有外观）

- 审查事实：仓库里有 114 处 `<Button :disabled="busy|saving|submitting…">` 用 `disabled` 表达“进行中”（含 `DialogSurface` 默认页脚的确认键），不带 `loading`；所以不能按“是不是 loading”区分，也不能让禁用的主按钮比禁用的次按钮更清晰（中性底加 `--text-muted` 对比度是 4.5 到 5.1，禁用的次按钮只有 2.3 到 2.9，且几乎等于启用的次按钮）。
- 改法：禁用（`props.disabled` 且没有 `loading`）的 `primary`、`danger` 落到次按钮的禁用外观：`variantClass` 里对这个组合返回一串固定类，底 `--text-main` 8%、字 `--text-main`、无阴影、无悬停与按下变化，加上全变体共用的 40% 透明，所以和禁用的次按钮一个样。整支分流，不在原类串上追加覆盖类（Tailwind 按生成顺序、不按类名顺序）。`primary` 的 `hover:bg`、`hover:shadow` 本来没有禁用守卫，分流后这条漏洞同时消失。`loading` 的主按钮（含 `disabled` 与 `loading` 同时为真，`SceneImageSlot.vue`、`OAuthConsentPage.vue` 这样写）保持原样，淡化的主色。
- 链接形态（`aria-disabled`）：同一分流在两路都生效，单测写死。
- 改前列出“用 `disabled` 表达进行中”的主按钮清单（114 处里 `primary`、`danger` 的），放进 t45 evidences；`DialogSurface` 默认页脚确认键是否改成 `loading` 不在本 Task（会多出转圈，是行为变化），记待确认并写进 `Button.md`：进行中的写法用 `loading`，`disabled` 是前提不满足。
- 改前搜单测与 e2e 里对禁用外观的断言（`Button.test.ts` 里 `disabled:hover:bg-transparent` 一类类名）；用 Lab/e2e 量悬停后的 computed background，不只断言类名。

### 第 11 项：Popover 里套 DropdownMenu 按 Esc

- 先在 Lab 搭最小场景（`Popover` 里一个 `DropdownMenu`），不凭手速：脚本在选中一项后分别延迟 0、50、100、200 毫秒按 Esc，各 15 遍，统计 `Popover` 是否关闭，并看菜单离场期间 `[data-state=closed]` 的节点是否还在。依据（审查读源码得出，未运行）：reka 的 Esc 只由最高一层 `DismissableLayer` 处理，菜单内容的 `present` 缺省为真，离场动画期间仍是最高层，按键被它吞掉，`Popover` 那层直接返回。
- 复现结果（2026-12-16）：选中菜单项后 0、50、100 毫秒按 Esc 各 15 遍全部被吞，200、400 毫秒全部正常。根因是 reka 2.10.3 的 `MenuContentImpl` 不向 `DismissableLayer` 传 `present`；上游 2026-11-24 的 `fix(Menu): release a closing menu's dismissal layer at close start`（unovue/reka-ui#3371）已修，随 2.12.0 发布。
- 改法：`packages/nb-ui` 的依赖下限提到 `reka-ui ^2.12.0`（原来写在 `DropdownMenu` 里局部补要截 Esc 再手动关外层，是绕法，不做）。验证：同一扫描 0、50、100 毫秒三档变成全部关闭；`Select` 依赖的“空串值报错”与 `Popover` 依赖的“强制 `aria-labelledby`”两处行为复核；全量 nb-ui 单测、typecheck、sdk 测试，加覆盖菜单、下拉、气泡、对话框的 e2e。
- 升级带来的其它变化（2026-12-16，跑 e2e 时发现，单测只露出其中一部分）：
    - 2.12 把 `Popover`、`Tooltip`、`HoverCard` 的内容改成异步组件（上游 #3114），页面上第一次打开晚不止一拍。打开后靠 `nextTick`（加一帧）聚焦的注音卡片、插图卡片、视角选择器、小块插值列表、模型选择器改为同时盯模板 ref 出现；`SuggestionMenu` 的滚到当前项也盯视口出现。没有公开入口可以预热分块，带 Esc 修复的只有 2.12.0，所以不退版本。
    - 关着的 `Select` 触发器上按字母键会直接选中匹配项；只读时不发 `update:modelValue`。
    - `Menubar` 换组后按 Esc 焦点回到换到的那一组：接受上游行为。

## Spec 与文档改动

- 各组件同名 `.md`：数据（属性、插槽、事件）、状态与边界、不支持，改一处写一处；新组件带能力标签。
- `Button.md`（第 24 到 26、71 行的禁用描述）与 `IconButton.md` 里的禁用描述；`ui-development-spec.md` 与 `design-language.md` 里没有“禁用一律 40%”的说法（审查已搜过），不改；圆角消费规则（`ui-development-spec.md` 第 3 节）与设计语言圆角表加 `--radius-tag`；`Select.md` 空值约定与 `name` 路径。
- `packages/nb-ui/README.md` 的组件清单（`ObjectHeader`、`InlineNotice`）。
- `packages/nb-ui/CHANGELOG.md` 的 `[Unreleased]`：新增项逐条列；第 5、6 项写成“外观改变”。
- 不改 `docs/specs/`：这些是库的行为，合同在 nb-ui 的 `.md`。

## 切片（每片一个提交，先只加不改，后改现有外观；每片凡有新导出，当片同步 `sdk/components.ts` 并跑 sdk 测试）

| 片 | 内容 | 自跑验证 |
|---|---|---|
| S1 | 第 10 项 `Select` 空值（含 `name`），第 3 项 `inline` | `Select.test.ts` 新增用例，`bun run typecheck` |
| S2 | 第 1 项 `Popover` 头身脚，小尖验证稿 | `Popover.test.ts`，Lab 亮暗截图 |
| S3 | 第 2 项 `SuggestionMenu` | `suggestion-menu.spec.ts`、间接调用方 Lab 场景 |
| S4 | 第 4 项 `Kbd`、`Button kbd` | 单测、Lab 主按钮截图 |
| S5 | 第 7 项 `Badge`、`Chip`、`TagInput` 颜色与 `pill` | 单测（含对比度）、Lab 亮暗截图 |
| S6 | 第 8 项 `ObjectHeader`（含 sdk 登记） | `DialogSurface`、`FloatingWindow` 测试，改前改后三种截图 |
| S7 | 第 9 项 `InlineNotice`（含 sdk、README、Lab 登记） | 单测、`packages/neuro-book/src/sdk` 的测试 |
| S8 | 第 6 项 `--radius-tag` | `tokens.test.ts`、改前改后截图（含 `TagInput` 四角放大） |
| S9 | 第 5 项 `Button` 禁用态 | 改前改后亮暗截图，悬停 computed 样式，`Button.test.ts`，进行中主按钮清单 |
| S10 | 第 11 项复现与处理 | Lab 脚本延时扫描 |
| S11 | 文档、CHANGELOG、`governance:check`、受影响测试与 e2e 文件、四主题加 390 宽的 Lab 走查 | 见验证 |

## 验收映射

没有 Spec 编号；验收是各组件 `.md` 的新增条目，对应单测写在同目录 `*.test.ts`，行为类（`SuggestionMenu` 的 `activeHint`、`Popover` 头脚的键盘与焦点）写进已有的 e2e 文件。`.md` 每个新属性至少一条用例；第 5 项要有“加载中的主按钮不变灰”的用例，第 8 项要有“抬头在 Splitter 面板里不依赖对话框变量”的用例。

## 验证

- 受影响范围：`bun run test:affected`；`packages/nb-ui` 下 `bun run typecheck`、`bun run test`；`packages/neuro-book/src/sdk` 测试；`bun run governance:check`。
- e2e 只跑覆盖改动的文件（`popup-lists`、`suggestion-menu`、`dialog-surfaces`、`control-invalid`）。
- Lab：每项新增场景，亮暗两个主题加 390 宽截图；第 5、6 项另有改前改后对照；第 8 项对照 `FloatingWindow` 现有场景。
- 留下的未验证边界：第 5 项外观随之变的调用方（约 125 个写了 `disabled` 的主按钮），用“进行中主按钮清单”加 Lab 场景抽样，不逐个看；第 1 项小尖在其它主题包里的接缝不逐一看。

## 不做与风险

- 不做：主题变量（纸色、实心浮层、强调色、灰阶，见 t54 搁置的主题比较）；`SegmentedControl` 中性档；`Badge` 整数高度。
- 风险：第 5 项外观变在约 125 个文件（禁用主按钮从“浅蓝”变成“灰底淡字”），用 Lab 抽样兜；第 6 项差几像素；第 8 项是重构，靠改前改后截图与现有测试兜；第 10 项哨兵撞名（带库名前缀，撞了报错）。
