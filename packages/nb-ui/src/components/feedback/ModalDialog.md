---
标签: [state:local, state:inject, env:portal, env:global]
---

# ModalDialog

`ModalDialog` 是受控的**模态对话框**（遮罩、居中、焦点锁定、背景不可交互）。没有遮罩、页面仍可交互、可拖动、可选缩放的**浮动窗口**是 [`FloatingWindow`](FloatingWindow.md)。两者共用同一个外框（内部零件 [`DialogSurface`](DialogSurface.md)）：面、标题、可滚动正文、页脚与滚动时才出现的分隔线只有这一份。宿主通过插槽呈现业务内容，可接管关闭请求或确认流程。它与 `AlertDialog` 的区别是可承载任意正文，页脚可自定义，也可点遮罩关闭。

什么时候用：只用于可以挡页面的几种例外：确认收不回的操作（优先用 `AlertDialog`），完成前页面用不了的，只看一样东西的；官方站这类给访客看的网页，表单也用它。应用里的表单与工作面板用 `FloatingWindow`，几下就完的小事用 `Popover`，常开的侧栏用 nb-layout 的 `Splitter`（[UI 开发规范](../../../docs/ui-development-spec.md)“4.2 同类零件的分工”）。调用处用一行注释写明属于哪一种。框里有输入时传 `closeOnOverlay=false`。

## 最小示例

只看一样东西的框（没有输入、按钮自己放）：缺省就不画页脚（没给 `confirmLabel`、`showCancel`、`footer` 插槽时），不用传 `showFooter=false`；没有输入时也不用传 `dirty`。要右上角的关闭按钮才写 `closable`。

```vue
<!-- 挡页面的例外：只看一样东西（规范 4.2） -->
<ModalDialog v-model:open="mappingOpen" title="技术栈对照" closable>
    <TechStackTable />
</ModalDialog>
```

自己定按钮的框：按钮放进 `footer` 插槽（不传 `confirmLabel`，就没有默认的确认按钮），点了以后关不关由按钮自己的处理决定。

```vue
<!-- 挡页面的例外：完成前页面用不了（盲评开始前选一种做法） -->
<ModalDialog v-model:open="gateOpen" title="开始盲评" :close-on-overlay="false">
    <p>第 12 章有两份稿子待评。</p>
    <template #footer>
        <Button variant="primary" @click="start('blind')">开始盲评</Button>
        <Button @click="start('preview')">先只读看看</Button>
    </template>
</ModalDialog>
```

带表单的框：传 `confirmLabel` 写明这一步做什么并接 `@confirm`，有输入时传 `dirty`（有改动时为真，否则显式 `false`），点外面不关。

```vue
<!-- 挡页面的例外：官方站给访客看的表单 -->
<ModalDialog
    v-model:open="renameOpen"
    title="重命名作品"
    confirm-label="重命名"
    show-cancel
    :dirty="draft !== work.title"
    :close-on-overlay="false"
    @confirm="rename"
>
    <Field label="作品名"><Input v-model="draft" /></Field>
</ModalDialog>
```

## 与 FloatingWindow 的区别

| | `ModalDialog` | `FloatingWindow` |
| --- | --- | --- |
| 遮罩 | 有，按 `overlayType` 画；`transparent` 时也有，只是看不见 | 没有 |
| 位置 | 居中，不能拖动 | 打开时按容器居中；按住拖动区域可拖动，至少留一角在容器里 |
| 焦点 | 锁在面板里，Tab / Shift+Tab 在面板内循环 | 不锁，窗口外仍可点击与聚焦 |
| 背景 | 不可交互、不能滚动 | 可交互、可滚动 |
| 点外面 | 点遮罩请求关闭（`closeOnOverlay`） | 不关 |
| Escape | 只关最上层（`closeOnEsc`） | 同左 |
| 缩放 | 不适用 | `resizable` 时有六个手柄 |
| 圆角 | `--radius-dialog` | `--radius-window`（缺省等于 `--radius-dialog`） |
| 面 | `--dialog-surface`（缺省等于小浮层的 `--overlay-surface`） | 同左 |
| 叠放 | 同时打开的按打开顺序叠放 | 按最近聚焦叠放（点一下提到最上），嵌套的跟着外层 |
| `request-close` 的原因 | `outside`、`cancel`、`close-button`、`escape` | `cancel`、`close-button`、`escape` |


## 布局

面板自上而下是标题区、正文与页脚。标题左对齐，可带 `header-extra` 内容与可选关闭按钮（`sm` 尺寸，贴右上、不贴圆角）；`showHeader=false` 时没有标题区，`closable` 的关闭按钮改贴面板右上角（离上、右两边各 `--space-4`），浮在正文之上，正文要自己给它让出位置：面板上的 CSS 变量 `--nb-dialog-close-room` 是它从面板右边、上边算起占的见方（含与内容的间隔）；正文占据剩余高度，内容溢出时自己滚动；页脚固定在底部、不随正文滚动。平时不画分隔线，正文滚离顶部时标题下方才出现一条，下方还有内容时页脚上方才出现一条。`bodyClass` 与 `headerClass` 追加到对应容器，用来接管内边距或滚动布局。

| `size` | 默认宽度 | 默认高度 | 最大高度 |
| --- | --- | --- | --- |
| `sm` | `min(360px, calc(100cqw - 32px))` | `auto` | `85cqh` |
| `default`（默认） | `min(420px, calc(100cqw - 32px))` | `auto` | `85cqh` |
| `md` | `min(560px, calc(100cqw - 32px))` | `auto` | `85cqh` |
| `lg` | `min(720px, calc(100cqw - 32px))` | `auto` | `calc(100cqh - 32px)` |
| `xl` | `min(1080px, calc(100cqw - 20px))` | `min(780px, calc(100cqh - 20px))` | `calc(100cqh - 20px)` |
| `full` | `calc(100cqw - 24px)` | `calc(100cqh - 24px)` | `calc(100cqh - 24px)` |

显式 `width`、`height`、`maxHeight` 覆盖预设的对应值。`width` 写成数字时按 `min(Npx, calc(100cqw - 32px))` 收窄，不会比容器宽；`height` 写成数字时是像素。尺寸用容器单位 `cqw`、`cqh`：宿主把传送目标设成尺寸容器时按目标大小计算，没有容器时按小视口单位（`svw`、`svh`）计算。各档在 `390px` 窄屏都保留左右各 `16px` 的间距。

`header` 插槽只替换标题文字，仍包在对话框标题里作为可访问名称；可以把身份与上下文拼进同一个标题（例如 `设置 · 全局设定`），身份部分用 `--text-main`，分隔符与上下文降为 `--text-muted`。外框只给一层：正文默认带内边距，宿主传 `bodyClass` 接管后自己决定内部分栏，不在里面再套一层带描边的卡片。内边距也只有一层：内容自带页面节律（例如导航轨与内容列各有自己的 `--space-*` 边距）时，宿主传 `bodyClass`（例如 `!p-0`）把正文这一层交出去；两层叠起来内容会被挤在中间。

`flush` 连面板的留白也交出去：正文贴满面板的宽，从标题栏下沿（没有标题栏时是面板顶边）一直到页脚上沿（没有页脚时是面板底边）。标题栏与页脚自己带上原来的留白，位置与不 `flush` 时相同。用于编辑器型的窗口：正文里有贴满窗宽、铺了底色的属性带，或贴边的左栏（[设计语言](../../../docs/design-language.md)“对话框不是三段式盒子”里的例外）；各分区自己留内边距，贴边控件的焦点光环也由分区的内边距容纳。分区的左右留白比 `--panel-p` 宽时（例如给 `inline` 输入框借出的那一截让位），在面板上写 `--nb-dialog-pad-inline`，标题栏与页脚的左右留白跟着它，页脚的字与正文同一条左边线。

## 交互

- **初始焦点**：给了 `initialFocus`（选择器）时在面板里找它，找不到就聚焦面板；没给时是第一个可聚焦元素，没有时聚焦面板。关闭后焦点还给打开前的元素。
- **点遮罩**：按下与松开都在遮罩上、同一个键（主键或右键）才算一次点击；从面板里按下拖到遮罩上松开不算。对话框里还开着下拉、取色面板这类浮层时，这一下只关浮层，不关对话框。
- **Escape**：只有最上层的对话框或窗口收到。输入法正在组字时按的、内层控件已经处理过（`preventDefault`）的 Escape 不算关闭。
- **关闭**：遮罩、取消按钮、关闭按钮与 Escape 一律先发 `request-close(reason)`；`closeOnRequest` 为真（缺省）时随即发 `update:open(false)`。打开态是受控的：组件只发事件、自己不翻转，宿主不接 `update:open` 时对话框保持打开。宿主要拦（脏表单、守卫、用取消按钮退回上一步）时传 `:close-on-request="false"`，在 `request-close` 里自己决定。行为不随宿主挂了哪些监听变化。默认页脚的确认按钮只发 `confirm`，关不关由宿主决定（与 `AlertDialog` 不同：它的按钮自己关闭）。关闭完成、内容卸载并释放焦点之后发 `closed`。`busy` 时这些动作都不生效，默认页脚按钮与关闭按钮禁用。
- **有没保存的改动**（`dirty`）：为真时，关闭请求（Escape、关闭按钮、取消、点遮罩）照旧先发 `request-close(reason)`，然后不关，弹出一层“放弃没保存的修改？”的确认（叠在本框之上的模态）。选“放弃”才发 `update:open(false)`；选“继续编辑”或在确认里按 Escape，确认收起，焦点回到问之前在框里的元素。`closeOnRequest` 为 `false` 时由宿主决定，不弹确认。宿主直接把 `open` 改成 `false` 时立刻关闭、不问。框里有输入控件、调用方却没传 `dirty` 时，开发构建在控制台提醒一次；确实不需要时显式传 `:dirty="false"`。
- **从触发点展开**：用户点按钮、菜单项，或在它们上面按 Enter、空格打开时，面从触发点长出来、关闭时收回去。起点的中心差不多就在触发点上（“面中心指向触发点”这段距离的 85%），起始缩放 0.3；入场用 `--motion-dialog` 与 `--ease-layout`，退场用 `--motion-dialog-leave` 与 `--ease-dialog-leave`：收回是先慢后快，起步看得出它在往回走。触发点取 `open` 变 true 那一刻：600ms 内的最近一次按下的坐标；否则焦点所在的按钮、链接或菜单项的中心；都没有（全局快捷键、命令面板、程序打开、恢复）就没有来处，原地缩放淡入。系统要求减少动态效果时没有位移与缩放。`AlertDialog` 建在本组件上，同样接入。给了 `originTarget` 时不看按下与焦点：不管从哪里打开，面都从那个元素长出来（中心重合、缩到同高），关闭前重量一次再收回它那里；它不在画面上时照旧。取点与算法在 `dialog-origin.ts`，动画在 [`DialogSurface`](DialogSurface.md)。
- **默认页脚**：确认按钮只在给了 `confirmLabel` 时出现（写明这一步做什么，例如“存储”“删除”；没有缺省的“确认”）；`confirmLabel`、`showCancel`、`footer` 插槽都没给时不画页脚。正文里自己放了按钮时传 `showFooter=false`，或把按钮放进 `footer` 插槽。窄的框默认按钮等宽填满一行，宽的靠右排列，左边留一条状态行（窄的框的状态见下一条）：没给宽度时看档位（`sm`、`default` 窄，`md` 起宽）；外框量到宽度后看量到的宽度（给了 1080 却被窄视口压到 366 的窗口也算窄）；还没量到时看给的数字或 `Npx` 宽度；不超过 420px（`default` 档的宽）算窄，有了宽度档位不再起作用；给了 `footerFill` 就不再按宽度与档位判，直接照它（`AlertDialog` 的 `wide` 档靠它在 480px 宽时仍平分整行）。`confirmDisabled` 只禁用确认按钮（例如必填项还空着），关闭、取消与窗口的缩放照常；`busy` 则三样一起挡。自定义 `footer` 插槽时组件提供 `confirm`、`cancel` 回调与 `fillsRow`（按上面的判据，按钮该不该等宽填满一行）。
- **状态行**：按钮靠右排列时，按钮左边一直留着一行状态（空着也在）。平时显示 `status` 插槽里的中性状态（例如“已选 …”，淡色），`status` 非空时换成这条错误（危险色，带图标），按钮与正文都不动；一行放不下时截断，悬停看全文；读屏以礼貌方式播报。表单提交之后才知道的错误写在这里（[UI 开发规范](../../../docs/ui-development-spec.md) 的“表单与无障碍”第 8 条）。按钮平分整行的窄框（`sm`、`default`，或宽度不超过 420px）没有常驻的状态行，平时的中性状态也不画；`status` 非空时才在按钮行上方长出一行：占整行宽、可以折成两行、危险色带图标，读屏由先于错误挂载的 `aria-live` 区域播报；行的高度（`--motion-base`）与淡入（`--motion-fast`）有过渡（减弱动效时只淡入），清空时收回去。这是窄框里唯一会让按钮位置变的状态，因为手机宽度下没有别处能放。错误原因后面可以带一个动作按钮：`statusAction` 给按钮的名字（例如“查看正在发送”），点击发 `status-action`，宽窄两种框里都在原因旁。
- **页脚左缘**：`footer-leading` 插槽放在页脚最左（窄框里在按钮行的最左），例如向导的“上一步”；状态行只占剩下的宽度。插槽参数有 `fillsRow`，窄框里调用方让按钮自己 `flex-1`，与默认按钮等宽。只给这个插槽、没有别的按钮时也画页脚。
- **可访问性**：面板是 `role="dialog"`，锁整页的模态带 `aria-modal="true"`（宿主声明 `contained` 时不带）；标题（或 `header` 插槽）经 `aria-labelledby` 作可访问名称，没有标题时用视觉隐藏的“对话框”。`description` 插槽画在正文最前面（次要文字色），是面板的可访问描述（`aria-describedby`），读屏在打开时连同标题一起读；不给时面板不带 `aria-describedby`。关闭按钮有可访问名称 `closeLabel`。

## 叠放与层级

层级规则见 [UI 开发规范](../../../docs/ui-development-spec.md) 的“叠放层级”一节，数值只在 `theme/z-index.ts`。

- 同时打开的模态（`ModalDialog` 与 `AlertDialog`）按**打开顺序**叠放，后打开的在上面，与 DOM 顺序无关；最多 5 层，再多的都落在第 5 层。
- 浮动窗口（`FloatingWindow`）按**最近聚焦**叠放，窗口里开出的窗口跟着外层压住它，整档在模态之下。
- **二级对话框**：放在另一个 `ModalDialog`、`FloatingWindow` 或 `AlertDialog` 内容里的 `ModalDialog`、`AlertDialog`，面取 `--dialog-surface-nested`，圆角收到不大于 `--radius-window`（修饰类 `.nb-ui-dialog-surface--nested`）。按组件树数层数，在组件建立时取定。它传送到 `body`，不是外层面板的后代，模糊采得到外层与页面，仍是玻璃；`teleportTarget` 为 `false` 时它成了外层面板的后代，模糊只采到外层面板之内（[设计语言](../../../docs/design-language.md) 第二节边界 4），不要这样用。
- 向内容树提供局部浮层层级（`NB_POPOVER_Z_INDEX`），里面的下拉、提示、取色面板显示在面板之上：一个高于所有模态层的固定值。叠放与二级的判断由 `useOverlayLayer` 统一处理。
- **宿主声明 `contained`**（`provideTeleportTarget(选择器, {contained: true})`，组件 Lab 的画布就是这样）时，模态只在传送目标里画遮罩并居中，以非模态方式挂载：不锁整页、不把目标外的界面设为读屏不可见、不锁焦点。点遮罩与 Escape 的判定不变。

## 数据

```ts
type DialogSize = "sm" | "default" | "md" | "lg" | "xl" | "full";
type ModalDialogCloseReason = "escape" | "outside" | "close-button" | "cancel"; // OverlayCloseReason 的子集

interface ModalDialogProps {
    /** 是否打开；必填、受控（组件只发 update:open，自己不翻转） */
    open: boolean;
    /** 尺寸预设；默认 "default" */
    size?: DialogSize;
    /** 标题；默认空字符串，此时用视觉隐藏的标题 */
    title?: string;
    /** 是否显示关闭按钮；默认 false（出口是有名字的页脚按钮） */
    closable?: boolean;
    /** 是否显示标题区；默认 true */
    showHeader?: boolean;
    /** 点遮罩是否请求关闭；默认 true */
    closeOnOverlay?: boolean;
    /** Escape 是否请求关闭；默认 true */
    closeOnEsc?: boolean;
    /** CSS 宽度，或像素数字（按容器收窄）；默认由 size 决定 */
    width?: string | number;
    /** 页脚按钮平分整行（true）还是右对齐（false）；不给时按外框量到的宽度判，不超过 420px 算窄、平分 */
    footerFill?: boolean;
    /** CSS 高度，或像素数字；默认由 size 决定 */
    height?: string | number;
    /** CSS 最大高度；默认由 size 决定 */
    maxHeight?: string;
    /** 初始焦点的选择器；默认第一个可聚焦元素 */
    initialFocus?: string;
    /** 面从哪个元素长出来、关闭时收回哪里（选择器）；挂载时给没给就定下来 */
    originTarget?: string;
    /** Teleport 选择器；缺省用宿主提供的目标或 "body"；false 禁用 Teleport */
    teleportTarget?: string | false;
    /** 遮罩样式；默认 "opaque" */
    overlayType?: "transparent" | "blur" | "opaque";
    /** 默认页脚是否显示取消按钮；默认 false */
    showCancel?: boolean;
    /** 是否显示页脚；默认 true */
    showFooter?: boolean;
    /** 是否阻止关闭与确认；默认 false */
    busy?: boolean;
    /** 页脚状态行的错误原因；默认空字符串；非空时宽的框里替下 status 插槽，窄的框里在按钮行上方单独画一行（见“默认页脚”） */
    status?: string;
    /** 错误原因旁的动作按钮的名字；status 为空时不画；默认不画 */
    statusAction?: string;
    /** 只禁用默认页脚的确认按钮，关闭与取消照常；默认 false */
    confirmDisabled?: boolean;
    /** 面板不留白，正文贴满面板的宽（见“布局”）；默认 false */
    flush?: boolean;
    /** 面板容器附加 class（与透传 class 一并经 cn() 合并）；默认空字符串 */
    contentClass?: string;
    /** 正文附加 class（经 cn() 合并）；默认空字符串 */
    bodyClass?: string;
    /** 标题区附加 class（经 cn() 合并）；默认空字符串 */
    headerClass?: string;
    /** 默认取消按钮文字；缺省按界面语言取（中文 "取消"） */
    cancelLabel?: string;
    /** 默认页脚确认按钮的文字；不给就没有确认按钮 */
    confirmLabel?: string;
    /** 关闭按钮的可访问名称与 title；缺省按界面语言取（中文 "关闭"） */
    closeLabel?: string;
    /** 请求关闭后随即发 update:open(false)；默认 true；宿主自己决定关不关时传 false */
    closeOnRequest?: boolean;
    /** 有没保存的改动：为真时关闭请求先问“放弃没保存的修改？”；默认 undefined（框里有输入时开发构建会提醒，不需要时显式传 false） */
    dirty?: boolean;
}

interface ModalDialogEmits {
    /** closeOnRequest 为真时，紧跟 request-close 发出 false */
    (event: "update:open", value: boolean): void;
    /** 默认确认按钮触发；不关闭 */
    (event: "confirm"): void;
    /** 状态行里的动作按钮（statusAction）被点 */
    (event: "status-action"): void;
    /** 请求关闭及原因 */
    (event: "request-close", reason: ModalDialogCloseReason): void;
    /** 关闭完成：内容已卸载、焦点栈已释放 */
    (event: "closed"): void;
}

interface ModalDialogSlots {
    /** 正文 */
    default?: () => any;
    /** 替换标题文字；仍作为可访问名称 */
    header?: () => any;
    /** 标题右侧、关闭按钮之前的附加内容 */
    "header-extra"?: () => any;
    /** 说明：画在正文最前面，作面板的 aria-describedby */
    description?: () => any;
    /** 状态行平时的中性状态（status 为空时显示）；只在宽的框里有（见“默认页脚”） */
    status?: () => any;
    /** 页脚最左的按钮（例如“上一步”）；接收按钮该不该等宽填满一行 */
    "footer-leading"?: (props: {fillsRow: boolean}) => any;
    /** 替换默认页脚按钮；接收确认与取消回调，以及按钮该不该等宽填满一行 */
    footer?: (props: {confirm: () => void; cancel: () => void; fillsRow: boolean}) => any;
}
```

组件没有 `expose` API。`contentClass` 与外部 `class` 经 `cn()` 合并到对话框面板外框（`DialogSurface`），其余未声明 attrs（`data-*`、`style` 等）透传到面板上；`headerClass` 与 `bodyClass` 也经 `cn()` 合并到标题区与正文容器。`showHeader=false` 时不显示标题区，标题仍作视觉隐藏的可访问名称，`closable=true` 的关闭按钮在面板右上角；`showFooter=false` 时不显示默认或自定义页脚。

## 状态与边界

`busy` 只阻止本组件提供的确认与关闭，不替正文控件设置 disabled。组件不定义正文的加载、错误或空数据外观，由默认插槽负责。

## 不支持

- 自动保存、异步确认的锁定与错误提示、业务数据管理；自定义页脚回调只触发组件动作，不替宿主等待异步任务。
- 拖动与缩放：用 `FloatingWindow`。
- 替代 `AlertDialog` 做破坏性二次确认。

## 已知限制

- 模态开着时，reka 会把面板以外的界面设为读屏不可见，通知视口也在其中：读屏不播报这段时间里的新通知。
- 二级对话框按组件树判定：不在外层对话框内容里的对话框，视觉上压在别的对话框上也算一级，面与圆角按一级画。例如从应用根上的服务打开的对话框，或两个并排的组件靠共享状态先后打开的两个 `ModalDialog`（Lab 的 `stacked` 场景就是这样）。要画成二级，把内层放进外层的内容里。
- 模态给内容的浮层层级是固定值：下层对话框里的浮层在上层对话框打开时还开着，会盖住上层。点上层的入口按钮时外部点击已经把浮层关掉了，正常操作碰不到。

## 注意事项

- `closed` 不在 `update:open(false)` 的同一轮里发，也不在内容卸载的那一刻发：reka 的焦点范围在卸载清理里才排一个宏任务去释放焦点栈，`closed` 排在它之后（`close-handoff.ts`）。宿主要在关闭后把焦点放到别处，在 `closed` 里放；测试测关闭后的焦点，等焦点这个可观察状态（`vi.waitFor`），不能只 `flushPromises` 一次。

## 隐藏通道理由

- `env:portal`：遮罩与面板要脱离宿主的裁剪与层叠上下文；默认传送到 `body`，宿主可用 `provideTeleportTarget(选择器)` 在组件树上给一个更近的目标；组件自己写明的 `teleportTarget` 优先，目标查不到时回退 `body`。`false` 时禁用 Teleport。
- `env:global`：`document` 上一个捕获阶段的 `pointerdown` 监听（全应用只装一次，在第一个对话框或窗口建立时装），只记下最近一次按下的坐标与时间，供“从触发点展开”用，不承载别的数据。模态打开期间由 reka 在 `document` 处理 Escape 与焦点、锁定页面滚动。另有全应用一份的已打开模态列表（按打开顺序）：打开时登记、关闭或卸载时移除，用它算自己叠在第几层。它和 reka 自己的图层栈一样只做叠放协调、不承载数据，所以不算 store；层级取决于别的对话框什么时候打开，父组件给不出来。
- `state:inject`：读宿主提供的传送目标与 `contained`、外层窗口的嵌套深度；向内容树提供嵌套深度与局部浮层层级。
- `state:inject`（翻译端口）：读宿主注入的翻译端口（`useUiText()`，`TEXT_PORT_KEY`）取取消、关闭按钮的缺省文案与放弃确认的文案，无标题时的屏幕阅读器标题，语言跟着端口走，换语言不重新挂载；没有宿主注入时用 nb-ui 的缺省端口（`zh-CN`，自带目录 `@notnotype/nb-ui/locales`）。调用方显式传 `cancelLabel`、`confirmLabel`、`closeLabel` 时以属性为准，不读端口。这类读屏名称与空态文案每个调用方都要有，逐处传属性不现实，所以由组件自己经端口取。

## 上游边界

reka 负责对话框的角色、标题关联、Portal、焦点锁定与归还、背景不可交互、Escape 与外部事件的分发。本组件承诺拦下 reka 自己的外部点击与 Escape 关闭，改由上面的规则判定并经 `request-close` 发出；reka 其余实现细节及升级后的未声明行为不属于本组件合同。
