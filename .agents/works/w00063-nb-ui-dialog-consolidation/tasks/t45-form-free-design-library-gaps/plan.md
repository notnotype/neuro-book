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

- 新属性 `title?: string`（头左侧标题）；新插槽 `header-extra`（头右侧概况）、`footer-leading`（脚左的次要入口）、`footer`（脚右的按钮，右对齐，间距 6）。
- 四者都没给时仍是现在的 `p-3` 纯盒子，DOM 结构不变；给了任一个，内容区改成头、身、脚三段：头与脚的左右留白、身的内边距读组件内本地变量（缺省 `--space-4`），脚上沿一条 `--divider`；身仍是默认插槽。
- 小尖：不改代码，先在 Lab 出验证稿（亮暗两主题、72% 玻璃外框、`arrow` 开关），看接缝是否露线。露线就改成有 `arrow` 时外框底换成实心 `--bg-panel` 并用同色同边的旋转方块盖住接缝；改不干净就在 `.md` 写“不支持玻璃主题”并记待确认。验证稿放 Lab 场景，不入产品代码。

### popup/SuggestionMenu.vue 与 suggestion-menu.ts（第 2 项）

- `SuggestionMenuItem` 加 `description?: string`（第二行说明，`MenuRow` 已支持 `description` 与 `descriptionId`，只是类型与透传没接上）、`activeHint?: string`（只在 `activeId` 那一行行尾画成 `Kbd`，如 `↵`，有一项带它就每行留出同宽的位置，名称右缘对齐，同 `status` 列的做法）。
- 新作用域插槽 `item-label`（参数 `{item, active}`），替换名称格，供时间栏候选行画“记号块、引用、结果”；不给时与现在相同。会抢焦点的行内控件不进行里（菜单“不抢焦点”的合同不变），放 `header`。
- `TagInput`、`SearchSelect`、`QuickPick` 间接用，要核对外观没变。

### popup/Select.vue（第 3、10 项）

- 第 3 项：`variant?: "field" | "inline"`，缺省 `field`。`inline` 无外框无底，高 24，圆角 `--radius-inline` 以上，字号继承，悬停铺 `--text-main` 8%，右侧 12px 箭头，聚焦环保留；能放进别的字段外框里。`size` 在 `inline` 下不起作用，`.md` 写明。
- 第 10 项：选项值可以是空字符串（“不限”“未退役”）。封装层把 `""` 映射成内部哨兵值再交给 reka，选回来时映回 `""`；`modelValue` 为 `""` 且有 `""` 选项时触发器显示该选项的名称而不是占位，没有 `""` 选项时行为不变（占位）。上游文档说空串是“清除并显示占位”，所以这是本库的取舍，写进 `.md`（待确认）。
- 要核对 77 个调用方里有没有传 `value: ""` 的（现在会抛错，应当没有）。

### display/Kbd.vue、controls/Button.vue（第 4 项）

- `Kbd` 加 `tone?: "default" | "inherit"`：`inherit` 时底 `currentColor` 14%、无描边无阴影、字 `currentColor` 75%。
- `Button` 加 `kbd?: string`：按钮末尾画一枚 `Kbd tone="inherit" size="sm"`；禁用时跟着按钮字色，不另设。

### display/Badge.vue、display/Chip.vue、form/TagInput.vue（第 7 项）

- `Badge`、`Chip` 加 `color?: string`（任意 CSS 颜色，与 `tone` 互斥，同时给时 `color` 优先，`.md` 写明）。`Badge` 写已有的 `--nb-badge-tone*` 四个变量：字色 65% 加 35% 正文色、底 12%、描边 30%、实心取原色；`Chip` 没有这套变量，加 `--nb-chip-*` 同配方。
- `Chip` 加 `shape?: "rect" | "pill"`，缺省 `rect`。
- `TagInput` 加 `itemColors?: Readonly<Record<string, string>>`（值到 CSS 颜色），项按配方上色；项现在是字符串，不改成对象。

### 标签圆角（第 6 项）

- 新增圆角变量 `--radius-tag`（nbook 取 5px，登记在 `src/tokens.css` 与 `src/theme/tokens.ts` 的圆角一组，`tokens.test.ts` 与设计语言的圆角表同步）；`TagInput` 的项与 `Chip` 改读它，`Badge` 不动。两个以上消费点，符合“公共变量先判断归属”的规定。

### feedback/DialogSurface.vue 与新组件 ObjectHeader（第 8 项）

- 对象窗口的抬头现在写在 `DialogSurface.vue`（约 137 到 158 行的模板、`.nb-dialog__object-*` 的样式，读 `--nb-dialog-pad-inline`），不在 `FloatingWindow` 里。抽成 `feedback/ObjectHeader.vue` 并从入口导出：属性 `kind`（必填）、`draggable`（拖动条显示 move 光标）、`closable`、`closeLabel`，插槽 `header-extra`、`heading`、`subheading`，事件 `close`。
- 抽出后它自带缺省留白：样式写 `padding-inline: var(--nb-dialog-pad-inline, calc(var(--panel-p) + var(--space-4)))`，放进 `Splitter` 面板时不依赖对话框外框定义的变量；`DialogSurface` 改用它之后外观与 `data-dialog-kind`、`data-dialog-heading`、`data-dialog-subheading` 这些属性都不变。
- 验证：`FloatingWindow` 对象窗口场景改前改后截图逐像素对照，现有 `DialogSurface`、`FloatingWindow` 的测试与 `dialog-surfaces.spec.ts` 照过。

### feedback/InlineNotice.vue（第 9 项，新组件）

- 一行图标加状态色字：属性 `tone?: "info" | "success" | "warning" | "danger"`（缺省 `warning`）、`iconClass?`；默认插槽是文字；单行截断，不推动布局由调用方预留位置。`danger` 用 `role="alert"`，其余 `role="status"`，同 `Banner`。字色同 `Badge` 的配方（状态色往正文色混），保证 4.5:1。
- 新组件按 `components.md`：先写 `.md` 再写 `.vue`，加进入口、`packages/neuro-book/src/sdk/components.ts`（并跑 sdk 测试）与 Lab 登记。`ObjectHeader` 同。

### controls/Button.vue 禁用态（第 5 项，改现有外观）

- 只对 `variant` 为 `primary`、`danger` 且 `disabled` 的按钮：不用 40% 透明，改成中性底（`--text-main` 8%）、字 `--text-muted`、无阴影。其它变体不动。
- `loading` 也会设 `disabled` 属性，所以不能用 `disabled:` 伪类：用 `props.disabled && !props.loading` 算一个类。加载中的主按钮仍是淡化的主色，不变灰（loading 是进行中，不是不可用）。
- 链接形态（`aria-disabled`）同样改，三种写法的禁用外观一致。
- 改前搜单测与 e2e 里对禁用外观的断言（现在只有 `Button.test.ts` 里 `disabled:hover:bg-transparent` 一类类名），一并更新。

### 第 11 项：Popover 里套 DropdownMenu 按 Esc

- 只在 Lab 搭最小场景（`Popover` 里一个 `DropdownMenu`，选完一项后按 Esc），用真实指针与键盘复现，看焦点落在哪、Esc 关了哪一层。复现出来再定改法（`DropdownMenu` 关闭后把焦点还给触发器、或 `Popover` 的 Esc 判断），复现不了记“未复现”，不改代码。

## Spec 与文档改动

- 各组件同名 `.md`：数据（属性、插槽、事件）、状态与边界、不支持，改一处写一处。
- `Button.md` 禁用态一节、`ui-development-spec.md` 与 `design-language.md` 里说禁用态“一律 40% 透明”的地方、圆角表（`--radius-tag`）、`Select.md` 空值约定。
- `packages/nb-ui/CHANGELOG.md` 的 `[Unreleased]`：新增项逐条列；第 5、6 项写成“外观改变”。
- 不改 `docs/specs/`：这些是库的行为，合同在 nb-ui 的 `.md`。

## 切片（每片一个提交，先只加不改，后改现有外观）

| 片 | 内容 | 自跑验证 |
|---|---|---|
| S1 | 第 10 项 `Select` 空值，第 3 项 `inline` | `Select.test.ts` 新增用例，`bun run typecheck` |
| S2 | 第 1 项 `Popover` 头身脚，小尖验证稿 | `Popover.test.ts`，Lab 亮暗截图 |
| S3 | 第 2 项 `SuggestionMenu` | `suggestion-menu.spec.ts`、间接调用方 Lab 场景 |
| S4 | 第 4 项 `Kbd`、`Button kbd` | 单测、Lab 主按钮截图 |
| S5 | 第 7 项 `Badge`、`Chip`、`TagInput` 颜色与 `pill` | 单测、Lab 亮暗截图 |
| S6 | 第 8 项 `ObjectHeader` | `DialogSurface`、`FloatingWindow` 测试，改前改后截图 |
| S7 | 第 9 项 `InlineNotice`，sdk 清单 | 单测、`packages/neuro-book/src/sdk` 的测试 |
| S8 | 第 6 项 `--radius-tag` | `tokens.test.ts`、改前改后截图 |
| S9 | 第 5 项 `Button` 禁用态 | 改前改后亮暗截图，`Button.test.ts` |
| S10 | 第 11 项复现与处理 | Lab 真实指针复现 |
| S11 | 文档、CHANGELOG、`governance:check`、受影响测试与 e2e 文件、四主题加 390 宽的 Lab 走查 | 见验证 |

## 验收映射

没有 Spec 编号；验收是各组件 `.md` 的新增条目，对应单测写在同目录 `*.test.ts`，行为类（`SuggestionMenu` 的 `activeHint`、`Popover` 头脚的键盘与焦点）写进已有的 e2e 文件。`.md` 每个新属性至少一条用例；第 5 项要有“加载中的主按钮不变灰”的用例，第 8 项要有“抬头在 Splitter 面板里不依赖对话框变量”的用例。

## 验证

- 受影响范围：`bun run test:affected`；`packages/nb-ui` 下 `bun run typecheck`、`bun run test`；`packages/neuro-book/src/sdk` 测试；`bun run governance:check`。
- e2e 只跑覆盖改动的文件（`popup-lists`、`suggestion-menu`、`dialog-surfaces`、`control-invalid`）。
- Lab：每项新增场景，亮暗两个主题加 390 宽截图；第 5、6 项另有改前改后对照；第 8 项对照 `FloatingWindow` 现有场景。
- 留下的未验证边界：第 5 项约 125 个调用方只抽样看 Lab 场景，不逐个看；第 1 项小尖在其它主题包里的接缝不逐一看。

## 不做与风险

- 不做：主题变量（纸色、实心浮层、强调色、灰阶，见 t54 搁置的主题比较）；`SegmentedControl` 中性档；`Badge` 整数高度。
- 风险：第 5 项外观变在约 125 个文件，用 Lab 抽样兜；第 6 项差几像素；第 8 项是重构，靠改前改后截图与现有测试兜；第 10 项映射哨兵时选项值恰好等于哨兵串的撞名（哨兵取不会被业务值用到的串，并在 `.md` 写明保留）。
