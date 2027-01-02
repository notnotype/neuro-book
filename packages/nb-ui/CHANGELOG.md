# 变更记录

`@notnotype/nb-ui` 每个版本里使用方看得到的变化，写给直接用这个包的人。怎么写见[发布手册的“写变更记录”](../../docs/standards/releasing.md#写变更记录)。变更记录不进 npm 包。

## [Unreleased]

### 不兼容的改动

- 正式删除旧版分段切换条 `SegmentedControl` 及其类型（`SegmentedControlOption`、`SegmentedControlSize`、`SegmentedControlValue`、`SegmentedControlVariant`）：全仓消费方已完成迁移，后续请按用途改用无底槽浮起切换 `ViewSwitch`、单行带图标筛选栏 `FilterBar`、表单独立选块 `ChoiceGroup` 或下拉框 `Select`。
- `NB_Z_INDEX.notification` 从 9050 降到 57：平时的通知低于页面里的下拉、窗口与对话框。`NotificationStack` 给后来打开的对话框、浮动窗口让位，不再盖住它们底部的按钮；它们开着时才发出的通知仍画在最上面（新档 `notificationRaised`）。拿 `NB_Z_INDEX.notification` 当“压在模态之上”用的地方改取 `notificationRaised`。

### 新增

- `Button` 加 `paper` 变体：纸面底加细描边的次按钮，给窗口与卡片里和文字并排的次要操作。
- `useHoverSlide`（`@notnotype/nb-ui/composables`）与样式类 `.nb-ui-hover-slide`：一组导航项里跟着鼠标滑动的悬停底，和 `useActiveSlide` 配着用。
- `ModalDialog` 加 `originTarget`（选择器）：不管从哪里打开，都从这个元素长出来、关闭时收回它那里；它不在画面上时照旧。
- `Tabs` 的 `overflow` 加一档 `more`：放不下的标签直接收进末尾的“更多 N”，看得见的都是完整的图标与名字，不截断、不只留图标。
- 通知队列的 `notify` 加 `background`：不是用户刚才的操作引起的通知，对话框开着时发出也不盖在它上面。
- `useOpenOverlay(open)`（`@notnotype/nb-ui/composables`）：不用 nb-ui 的对话框组件、自己铺满窗口的页面登记一次，通知就会给它让位。
- `DropdownMenu` 加 `returnFocus`：收起后还焦点之前问一次宿主，选中的命令已经换到别处时可以不还给触发器。
- `AnchoredPopover` 加 `solid`：浮层用实底、不带背景模糊，给里面有持续动画的浮层用。
- 阴影多了一档 `--elevation-paper`：放在面板里的纸卡，自带一圈细边和一层往下落的短影，主题可以覆盖。
- 主题变量 `--sky-*`（`nbThemeSkyTokens`）：对话里思考控件的三套星空配色，亮暗各一套，主题可以覆盖。

### 改动

- `nbook` 主题的 `--font-ui` 把 Microsoft YaHei 排到 Noto Sans CJK SC 前面：装过 Noto 的 Windows 也用雅黑。
- `nbook` 主题的岛缝 `--shell-gap` 由 8px 收到 5px。其他主题不变。
- `nbook` 主题收紧圆角：控件 12→7、按钮 10 / 12 / 12→7 / 8 / 10、面板 16→12、菜单 14→10、对话框与窗口 24→14；大控件（`--radius-control-lg`）由胶囊改为 10。其他主题不变。
- 新增 `--radius-tooltip`（缺省等于 `--radius-control`，`nbook` 为 6），文字提示改取它。
- `DropdownMenu`、`ContextMenu`、`Menubar` 与各级子菜单不再超过 8 项就截断：窗口放得下就全部展开，超过 20 项才截在第 21 项的中间。`Select`、`SuggestionMenu`、`QuickPick` 不变。

### 修复

- `ContextMenu` 靠窗口底边打开时，最下面一截落在窗口外：原来拿入场缩放途中的高度去夹窗口，量小了。
- `useStreamScroll`：滚到顶上触发加载、随即插入更早的内容时，正在读的位置偶尔会跳。滚动排下的重记锚点现在不再盖掉更新前记下的那个。
- `Popover`：从浮层里打开的菜单拿走过焦点、调用方没让浮层关时，之后按 Escape 关掉浮层，焦点回到锚点；原来会丢在页面上。

## [0.6.1] - 2026-12-23

### 修复

- `Checkbox` 的文字容器补上 `min-w-0`，放进窄格里时插槽里的长标签能够截断，不再撑破外层布局。

## [0.6.0] - 2026-12-23

### 不兼容的改动

- 删掉 `Banner` 组件与类型 `BannerTone`：它作为文档流里的满宽块随状态插拔，会推动下面的内容。按语义换成固定高度的状态槽、停在区块边缘的状态条、`NotificationStack`（一次性的操作结果）或占内容位置的失败说明。
- `reka-ui` 下限从 `^2.10.1` 提到 `^2.12.0`。带来三处行为变化：`Popover`、`AnchoredPopover`、`SuggestionMenu`、`Tooltip` 的内容改为异步挂载，页面上第一次打开时晚不止一拍（打开后要聚焦或量里面的元素，盯着模板 ref 出现，不要数 `nextTick`）；`Menubar` 用左右键换过组之后按 Esc，焦点回到换到的那一组的标题，不再回最初那组；关着的 `Select` 上按字母键会直接选中匹配的项（同原生下拉框），只读时仍不改值。
- nbook 主题换了一套圆角（窗口与对话框 24、卡片与面板 16、菜单 14、控件与按钮 12、小按钮 10；工作台的岛与 nb-layout 的卡片仍是 12）。用 `--radius-panel` 画卡片的页面跟着变圆；`--radius-window` 不再跟 `--shell-card-radius` 走。
- `SegmentedControl` 的缺省外观改成浅槽里的一张纸，选中项不再是强调色实底与反色字；`NumberInput` 改成左减右加、中间是槽里的纸，数字居中，两颗按钮的 DOM 顺序变成“减少、增加”；`Switch` 改成纯圆胶囊（`md` 44×24、`sm` 32×18、`lg` 52×28），比原来宽高都大一档；`Slider` 的钮改成竖着的圆角纸钮，钮按下不再缩放；`RadioGroup` 的 `md` 圆钮从 20 收到 18；`Checkbox` 的选中底去掉渐变与投影。
- `Button`、`IconButton`、`Switch`、`RadioGroup`、`Checkbox`、`Slider`、`SegmentedControl`、`NumberInput` 的键盘焦点改成隔一道缝的实线外环（outline，`.nb-ui-focus-ring-offset`），不再改边框色、不再叠光晕；外扩量是 4px，比原来的实色 2px 多一截，贴边的工具条里请传 `focusRing="inset"`。给这些组件写了 `outline-none` 的调用方会把焦点环压掉。
- `Button`、`IconButton` 的 `primary`、`Button` 的 `danger` 禁用时换成次按钮的禁用样子，不再是淡掉的实色。用 `disabled` 表示“正在进行”的主按钮会变成灰底，改用 `loading`。

### 新增

- `Select`：选项值可以是空字符串（“不限”这类），选中后 `modelValue` 仍是 `""`；加 `variant="inline"`，嵌进别的字段外框里的小选择。
- `Popover` 加 `title` 属性与 `header-extra`、`footer`、`footer-leading` 插槽，给任一个就分成头、身、脚三段；在 `contentClass` 里限了最大高度时，身在头脚之间滚动；头、身、脚的左右留白按说明取 16px（之前误取 8px 的 `--space-4`）。
- `SuggestionMenu` 的项加 `description` 第二行说明与 `activeHint` 键帽，加 `item-label` 插槽。
- `Button` 加 `kbd`（按钮末尾的按键提示）；`Kbd` 加 `tone="inherit"`。
- `Badge`、`Chip` 加 `color`（任意 CSS 颜色的分类色），`TagInput` 加 `itemColors`；`Chip` 加 `shape="pill"`。
- 新组件 `ObjectHeader`（编辑一个对象的窗口抬头，从 `FloatingWindow` 里拆出，可单独使用）与 `InlineNotice`（字段或一行操作旁的一句状态）。
- 新增圆角令牌 `--radius-tag`。
- 新增令牌：`--button-primary-shadow`（及 `-hover`、`-active`）、`--button-secondary-shadow-hover`、`--button-danger-shadow-hover`，按钮的投影全部从这里取，写成 `none` 就是扁平按钮；`--focus-outline-width`、`--focus-outline-offset`（焦点外环的宽与缝）；`--control-knob`（开关、滑块与单选圆点那颗纸）。
- 样式基座加 `.nb-ui-focus-ring-offset`（及 `-within`）、`.nb-ui-trough` 与 `.nb-ui-trough-paper`（浅槽与槽里的纸）。
- `SegmentedControl` 加 `size="md"`（取 `--control-h-md`，与输入框并排）；`Slider` 加 `marks`（轨道旁的刻度点，常用来标缺省值）。
- `@notnotype/nb-ui/composables` 加两个动效：`useActiveSlide`（选中块从旧项滑到新项）与 `playContentEnter`（同一块地方换上来的内容淡入）。半路再触发都从此刻的样子接着走，减弱动效时没有位移；`playContentEnter` 的 `distance` 改位移的远近。另导出 `motionMs`、`layoutEase`：脚本里起动画时读时长与缓动令牌。
- 样式基座加 `.nb-ui-expand`：配 `<Transition name="nb-ui-expand">`，随状态出现的一行按高度展开与收起。
- `DropdownMenu` 等菜单：长到要滚动、里面有勾着的 radio 项时，用指针打开就滚到那一项。
- `@notnotype/nb-ui/colorway` 加 `overrideAccent(base, {main, text?})`：在一套现成配色上换品牌强调色，按原表的明暗推出 `--accent-text`、`--accent-bg`、`--selection-bg`、`--border-accent`，不改原表。
- `@notnotype/nb-ui/diff` 的 `diffRows` 选项加 `maxEditRatio`、`maxCharDiffLength`（缺省仍是 0.2、2000），整章对照可以放宽按字比的门槛；选项类型导出为 `DiffRowsOptions`。
- 样式基座加 `.nb-ui-kbd`（及 `--sm`、`--lg`、`--ui`、`--inherit`）：原生 `<kbd>` 的键帽样子。
- `package.json` 声明了 `sideEffects`（样式文件、主题入口与登记缺省文案的 `src/text-port/index.ts`），从 `./components` 按名字导入时只留用到的组件。

### 改动

- nbook 主题包的外壳换成浮岛：`--shell-gap` 4px 改 8px、上下不留缝（新变量 `--shell-gap-block`），岛有一圈软边（`--shell-island-line-width`、`--shell-island-line`、`--shell-island-shadow`），标题栏与状态栏的文字有自己的颜色（`--shell-chrome-text`、`--shell-chrome-text-muted`）；新增叠页标签的 `--editor-tab-sheet`、`-hover`、`-press`、`--editor-tab-rim`。只影响读这些变量的工作台外壳。
- 删掉没有使用方的 `--shell-editor-shadow`。
- `Chip`、`TagInput` 的项圆角改取 `--radius-tag`（跟着主题的控件圆角）。
- `Chip` 根元素的类名从 `nb-chip` 改成 `nb-ui-chip`（变体与关闭图标同样改前缀）。按旧类名写样式覆盖或测试选择器的要跟着改。

### 修复

- `NumberInput` 上写的 `aria-label` 等读屏属性改为落到中间的数字框，原先落在外层容器上、读屏读不到。
- `QuickPick`、`SuggestionMenu` 与 `Button` 的 `kbd` 不再经废弃的 `Kbd` 组件画键帽，改成原生 `<kbd class="nb-ui-kbd">`；`Kbd` 的键帽圆角不再跟着控件圆角变成胶囊。
- `CollapsibleCard` 的长标题在一行里截断，不再把卡片撑宽。
- `Popover` 里套 `DropdownMenu`：菜单还在离场时按 Esc，关掉的是气泡，不再被正在退场的菜单吃掉。
- `Popover` 的小尖与面板连成一块，没有接缝。
- `Popover` 有触发器时，`label` 给的可读名字不再被触发器的文字盖掉。
- 页面同时加载 nb-markdown 时，`Chip` 的内边距与圆角不再被它的 `.nb-chip` 盖掉。
- `FloatingWindow` 关闭的同时焦点已经到了窗口外的别处时，焦点留在那里，不再被抢回打开窗口之前的元素。
- `FloatingWindow` 里的下拉、菜单收起后、焦点还没回到触发器时按 Esc，也能关掉窗口；以前这一次按键没有反应。`Select` 收起动画还没播完时，Esc 仍先归它。

## [0.5.0] - 2026-12-15

### 不兼容的改动

- 弹窗按“开着时还要不要用页面”分成两种：挡页面的 `ModalDialog` 与不挡页面的 `FloatingWindow`。`Dialog` 改名 `ModalDialog`，`DialogCloseReason` 改名 `ModalDialogCloseReason`，没有保留旧名；表单与工作面板缺省改用 `FloatingWindow`，只关于一处的小改动改用 `Popover`。逐项对照表、换哪种框的判断见[从 nb-ui 0.4 升级到 0.5](docs/migration-0.5.md)。
- `AlertDialog` 去掉 `#trigger` 插槽与 `defaultOpen`（不再有不受控用法）：宿主自己放按钮，在 `@click` 里把 `open` 设成 `true`。`title`、`confirmLabel` 改成必填，不再缺省“确认操作”“确定”：标题写要确认的事，确认按钮写这一步做什么。组件现在建在 `ModalDialog` 上：面板固定 420px、遮罩只压暗不模糊，按 Esc 先发 `update:open(false)` 再发 `cancel`（以前只发前者），宿主为 Esc 补的取消逻辑可以删掉。
- `Drawer` 去掉 `modal` 属性：一律挡页面，只给窄屏与触屏用；桌面上贴边、不挡页面的面板改用 `SidePanel`。
- `ModalDialog`、`FloatingWindow` 的默认页脚不再自带“确认”按钮：只有给了 `confirmLabel` 才有。文案目录里 `dialog.confirm`、`alertDialog.title`、`alertDialog.confirm` 删掉，新增 `dialog.discardTitle`、`dialog.discard`、`dialog.keepEditing`、`alertDialog.failed`；给 nb-ui 目录写过翻译的宿主按这几个键增删。
- `Button` 的 `variant` 缺省从 `primary` 改成 `secondary`：不写 `variant` 的按钮从实底主按钮变成次按钮，要保持主按钮的写明 `variant="primary"`；一块区域至多一个主按钮。
- 不再导出 `Splitter`、`SplitterPanelConfig`、`SplitterGestureState`、`SplitterGestureCancellation`、`SplitterGestureSource`、`SplitterGestureCancelReason`：组件与配置类型改从 `@notnotype/nb-layout/vue` 取，手势状态类型从 `@notnotype/nb-layout` 取（后两个类型改名 `SashGestureSource`、`SashGestureCancelReason`）。分隔线的读屏文字改由 nb-layout 提供，nb-ui 文案目录的 `splitter.*` 键删掉；只给内嵌网格用的 `branchId`、`sashLineEnds` 属性没有了。宿主要在 `package.json` 里加 `@notnotype/nb-layout` 依赖，对照与示例见[0.4 迁移说明的“`Splitter` 移到 nb-layout”一节](docs/migration-0.4.md)。
- `Checkbox` 没有 `label`、`description` 与默认插槽时只画方框，不再把勾选值写成 `true`、`false` 当文字：靠这两个字显示的地方改传 `label`；只画方框的传 `ariaLabel`，或放进 `Field`。
- `DropdownMenuItemData` 改成联合类型：`type: "radio"` 的项必须写 `group`，漏写在类型检查时就报错，不再等到运行时才有开发诊断。
- `Select` 收起后、`Popover` 除点外面关闭以外的收起，焦点都会还给触发器（`Popover` 有 `anchor` 时还给 `anchor`）；`DropdownMenu` 收起时不再把焦点从选中项打开的窗口或浮层里抢回触发器。宿主为接住丢掉的焦点自己写的 `focus()` 可以删掉；在选中或提交的回调里把焦点放到别处的，仍留在那里。
- `FloatingWindow` 的 Esc 归焦点所在的窗口，焦点在 body 上时归最后用过的窗口，焦点在页面别处时窗口不处理、也不拦这次按键。

### 新增

- `AlertDialog` 加 `size`：`"wide"` 是 480px（缺省 `"default"` 仍是 420px），正文里有带标签的属性行或较长的提醒时用，按钮仍平分整行；导出类型 `AlertDialogSize`。`ModalDialog` 加 `footerFill`，直接指定页脚按钮平分整行还是右对齐，不给时仍按宽度判。
- `Badge` 加 `tone="info"`（信息色，取 `--status-info`）。`DescriptionList` 加 `value` 插槽（参数 `{item, index}`，替换某一行值的画法）与 `DescriptionItem.key`（键重复或随翻译变化时给稳定的 v-for key）。
- 新组件 `SidePanel`：贴窗口右边的全高非模态面板，不压暗、点外面不关、没有拖动手势；层级令牌加 `sidePanel` 一档。
- 新组件 `Link`：行内文字链接，字号随所在文字，`tone`、`underline`、`focusRing` 可选；`as` 传 `RouterLink` 得到路由链接，传 `button` 得到链接外观的按钮。导出类型 `LinkTone`、`LinkUnderline`。
- 新组件 `ImagePreviewDialog`（原图预览，从 nb-agent-ui 搬来）：`minSize` 放大小图，`copyText` 给复制按钮。
- 新组件 `DataTable`：带工具条与分页的数据表格，首次加载、翻页、空、出错时工具条与页脚的位置不动，只换表格区里的内容。配套新增 `Pagination`（页数多于 7 时固定 7 格）。`Table` 加 `stickyHeader`（表头吸顶）与 `nowrap`，列上可用 `wrap` 例外。
- 新增 `DescriptionList`（键值清单）、`ListRow`、`ListGroup`（两行条目与带标题的分组）、`Chip`（可移除的小标签，类型 `ChipSize`、`ChipTone`）、`CornerBadge`（叠在按钮右上角、不占位的计数或圆点）。
- 新增 `DateInput`（`YYYY-MM-DD` 字符串，可直接打字或从月历里选）与 `TagInput`（一串短文字，支持 `suggestions` 候选），尺寸与外观同 `Input`；nb-ui 多了对 `@internationalized/date` 的依赖。
- 新增 `useDelayedVisibility`（从 `@notnotype/nb-ui/composables` 导出）：加载指示延时出现、出现后至少停留一段时间，不闪一下就没。
- `dirty`（`ModalDialog`、`FloatingWindow`）：为真时关闭请求（Esc、关闭按钮、取消）先问“放弃没保存的修改？”；框里有输入控件却没传 `dirty` 时，开发构建在控制台提醒一次。`FloatingWindow` 另外外露 `raise()` 与 `confirmDiscard(): Promise<boolean>`。
- `ModalDialog`、`FloatingWindow` 加 `flush`（正文贴满窗宽）、`confirmDisabled`、`statusAction` 与 `status-action` 事件（状态行带动作）；`FloatingWindow` 加 `kind`，画对象窗口的抬头。`ModalDialog` 加 `description` 插槽（面板的可访问描述）。窄框里的错误改在按钮上方长出一行。
- `AlertDialog` 加 `run`（点确认后在框里等结果，resolve `null` 关闭，resolve 字符串留着并写出原因，reject 写通用失败文字）、`alternateLabel` 与 `alternate` 事件（第三个出口）。
- `Button` 加 `xs`、`touch`（44px）两档，`accent`、`danger-ghost` 两种变体，`as` 渲染成链接（`to`、`href` 等链接属性通过类型检查）；`IconButton` 加 `touch` 档、`primary` 变体与 `as`；`ControlSize` 加 `touch`。`CopyButton` 加 `iconOnly`。
- `Input`、`Textarea` 加 `inline` 外观（平时像正文，悬停铺底，聚焦才是字段）；`Textarea` 加 `size`（`sm`、`md`）与 `minRows`，自动长高的带框文本域可拖高。`Field` 加 `size`、`layout`（标签在左）、`labelWidth`、`hideLabel`，以及 `label-extra` 插槽（标签行右侧放一个操作）。
- `Switch` 加 `label`、`labelPosition`、`labelTone`、`description`；`Checkbox` 加 `size="sm"`、`labelTone` 与 `ariaLabel`；`RadioGroup`、`CheckboxGroup` 加 `variant="tile"`（选项框外观）与 `columns`。
- `SegmentedControl` 加 `variant`（`solid`、`raised`、`keys`）、`inherited`、`describedby`；`ToggleGroup` 加 `variant="chips"`（带色胶囊）与 `color`；`Tabs` 加 `flush`、`plainCount`、`note` 与 `menu`、`menu` 事件，放不下时滚动档两头渐隐并把选中项滚进视野；`Progress` 加 `xs` 档，`Kbd` 加 `family` 字体族。
- `SearchSelect` 加远程模式（`search` 事件，不在本地筛选，配 `selectedLabel`）与 `clearable`、`clearLabel`、`filter`；`ColorSwatches` 的色块可以带名字（类型 `ColorSwatchesColor`）；`CodeBlock` 加 `wrap` 与 `bare`；`CollapsibleCard` 的 `icon` 改为可选并加 `flush`，`CollapsibleCard`、`CollapsibleRow` 展开有高度过渡。
- `DropdownMenu` 的项加 `description` 第二行说明；`ContextMenu` 的项加 `radio` 类型，并可用 `anchor` 锚在外部元素上；`SuggestionMenu` 的候选项可带一张小图（`imageUrl`）；`Popover` 加 `anchor`、`reference`、`collisionBoundary` 与 `label`（浮层的可读名字）。
- `Tree` 加 `toggleOn="arrow"`（点行只选中、点箭头才展开）、节点的 `muted`（次级色）与 `suffix` 插槽。
- 通知加 `neutral` 色调（不报告结果，只请用户做一件事）；新增圆角令牌 `--radius-button-sm`、`--radius-button-md`、`--radius-button-lg`、`--radius-inline` 与 `--control-outline-hover`。
- `Drawer` 加 `closeSize`（`md`、`touch`）：触控场景下关闭按钮的点按区是 44px，类型 `DrawerCloseSize`。
- `Input`、`Textarea`、`Select`、`ColorSwatches`、`SegmentedControl` 的 `size` 加触控档 `touch`（点按区 44px；`Input`、`Textarea`、`Select` 的字号不小于 16px）。
- `Select` 加 `width`：给触发器定宽，不必靠原子宽度类顶掉默认的撑满；父组件的作用域样式匹配不到触发器。
- `SuggestionMenu`、`AnchoredPopover` 加 `collisionBoundary`（缺省视口）：翻转、收矮与夹进以给定元素为界；类型 `PopoverCollisionBoundary`。`SuggestionMenu` 把没声明的 attrs（`class`、`data-*`、监听）转发到浮层外框。

### 改动

- 内置配色的次要文字、状态色与亮色强调蓝调深到 WCAG AA，焦点环改成实色 2px；开启“减弱动效”时，位移类动效换成淡入淡出，不再整体取消。
- 浮动窗口关闭时看得见收回去，不再一下子消失；宿主改了尺寸时，没拖过、没缩放过的窗口按新尺寸重新居中。
- nbook 主题的输入字段改成纸面同色加细边，悬停时边加深；`Select` 只读时是锁着的样子（虚线边、不画箭头）。
- 叠加滚动条用属性标记滚动元素，调用方改 class 不再让原生滚动条回来；`DataTable` 的加载指示延时 200ms 出现，出现后至少停 400ms。

### 修复

- `Slider` 的范围条撑满轨道，以前高度为 0、看不到填充。
- `SegmentedControl` 换行（`wrap`）时各段按标签宽度排、整段换行，选中项自己画实底；以前被收窄截断，选中项白字没有底色。
- 单选圆钮与复选方框对齐标签第一行；`ContextMenu` 打开时才挂上也夹回视口并聚焦首项；`Field` 出错时读屏用的元素挪到控件之前，控件下面不再多出间距。
- `Switch` 没有文字时保留调用方传的 `aria-describedby`。
- `Drawer` 同时给 `title` 与 `header` 插槽时，读屏名称与描述照常取 `title`、`description`，控制台不再告警缺 `DrawerTitle`。
- `Popover` 的 `trigger` 插槽、`DropdownMenu` 的默认插槽里可以直接放 `Tooltip`：以前点击打不开浮层，要在中间多包一层元素。现在 `Tooltip` 把收到的属性与监听交给里面的按钮，浮层按它定位，关闭后焦点还给它。
