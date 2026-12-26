---
标签: [state:local, state:inject, env:portal, env:global]
---

# FloatingWindow

`FloatingWindow` 是受控的**浮动窗口**：没有遮罩，页面仍可交互，可拖动，可选缩放，点外面不关。外框与 [`ModalDialog`](ModalDialog.md) 共用（内部零件 [`DialogSurface`](DialogSurface.md)）：面、标题、可滚动正文、页脚、状态行与滚动时才出现的分隔线，以及尺寸预设、`header` 插槽与 `showHeader=false` 时角上的关闭按钮，都与 `ModalDialog` 的“布局”一节相同。两者的区别见 `ModalDialog.md` 的“与 FloatingWindow 的区别”。

什么时候用：应用里表单与工作面板的缺省选择（新建或编辑一个对象、设置、主题编辑），填的时候还能对照页面。同一个对象再点编辑时，把开着的窗口提到最上，不开第二个；关窗时有没保存的改动，用 `AlertDialog` 问一句（[UI 开发规范](../../../docs/ui-development-spec.md)“4.2 同类零件的分工”）。不要从挡页面的 `ModalDialog` 里打开它（见“叠放与层级”）。

## 交互

- **打开与关闭**：`open` 受控，组件只发 `update:open`、自己不翻转。Escape、关闭按钮与取消按钮先发 `request-close(reason)`（`escape`、`close-button`、`cancel`），`closeOnRequest` 为真（缺省）时随即发 `update:open(false)`；宿主要自己决定时传 `:close-on-request="false"`。点窗口外面不关。确认按钮只发 `confirm`。关闭完成、内容卸载并释放焦点之后发 `closed`。`busy` 时关闭、确认与缩放都不生效，缩放手柄退出 Tab 顺序。
- **Escape**：归焦点所在的那个窗口，与哪个窗口在最上、哪个后打开无关；焦点所在的元素被移走（列表重排、换内容）、焦点落在 body 上时，归最后用过的窗口（指针按过窗口以外、或焦点进过页面别处之后就不再算；用着从窗口里弹出的下拉、菜单时仍算）。焦点在页面别处时窗口不处理、也不拦下这次按键，页面自己的 Escape 照常工作。窗口之上开着别的浮层（下拉、菜单、模态）时 Escape 先给那一层。输入法正在组字时按的、内层控件已经处理过（`preventDefault`）的 Escape 不算关闭。
- **有没保存的改动**（`dirty`）：为真时，关闭请求（Escape、关闭按钮、取消）照旧先发 `request-close(reason)`，然后不关，弹出一层“放弃没保存的修改？”的确认（叠在本框之上的模态）。选“放弃”才发 `update:open(false)`；选“继续编辑”或在确认里按 Escape，确认收起，焦点回到问之前在框里的元素（它已不在时回到外框）。`closeOnRequest` 为 `false` 时由宿主决定，不弹确认。宿主直接把 `open` 改成 `false` 时立刻关闭、不问。框里有输入控件、调用方却没传 `dirty` 时，开发构建在控制台提醒一次；确实不需要时显式传 `:dirty="false"`。
- **默认页脚**：确认按钮只在给了 `confirmLabel` 时出现（写明这一步做什么，例如“存储”“删除”；没有缺省的“确认”）；`confirmLabel`、`showCancel`、`footer` 插槽都没给时不画页脚；`footer` 插槽可以在开着时才给（例如开始编辑时）。正文里自己放了按钮时传 `showFooter=false`，或把按钮放进 `footer` 插槽。按钮怎么排与 `ModalDialog` 的“默认页脚”相同：看量到的窗口宽度，不超过 420px 时默认按钮等宽填满一行，更宽时靠右，缩放窗口跨过这条线时跟着换。
- **一个对象一个窗口**：编辑不同的对象用不同的窗口实例（按对象的 id 区分）；同一个对象再点编辑时，调用 `raise()` 把开着的窗口提到最上，不开第二个。只用一个窗口实例编辑几个对象的宿主，换对象之前调用 `confirmDiscard()`：进行中（`busy`）答 `false`，不弹确认（进行中的保存完成后还要落回这个对象）；没有改动时直接答 `true`；有改动时弹同一个“放弃没保存的修改？”，选“放弃”答 `true`（窗口不关，宿主接着换内容，确认收起后焦点回到窗口里），选“继续编辑”、问着的时候窗口被关或组件卸载时答 `false`。
- **焦点**：不锁，窗口外仍可点击与聚焦；`initialFocus` 与 `ModalDialog` 相同。关闭后焦点还给打开前的元素；关的同时焦点已经到了窗口外的别处，就留在那里。
- **位置**：打开时按容器居中（传送目标不是 `body` 时按目标的大小，否则按浏览器窗口）；拖动时至少留一角在容器里，顶上总能再抓住。开着时宿主改了数字的 `width`、`height`（例如打开后才读到记住的尺寸），这次打开后没拖过、没缩放过的窗口按新尺寸重新居中。内容变高（展开一块表单）而底边要伸出容器时，窗口往上挪到完整可见、离底边 8px，高度封顶后由正文滚；内容变矮时不挪回来；变高之前就被用户拖出去一截的不动。容器变化时（通常是浏览器窗口）：这次打开后没拖过、没缩放过的窗口保持居中；拖过或缩放过的放得下就不动，放不下就推回完整可见、离边 8px；容器比窗口还小时窗口按容器收窄显示，宿主的尺寸不改，放大后恢复；容器放大时不回到推走之前的位置。
- **从触发点展开**：与 `ModalDialog` 相同（规则见 [`ModalDialog.md`](ModalDialog.md) 的“从触发点展开”）：点按钮、菜单项打开时窗口从触发点的方向展开、关闭时收回；找不到触发点时原地缩放淡入。位移在窗口居中完成（位置写进页面）后量一次，之后拖动或缩放不影响它。关闭时窗口一直看得见，播完退场动画才卸载。
- **拖动区域**：按住这几处能拖动窗口：面板自己的留白，以及正文不滚动时正文自己的留白（没有内容的地方）；整条标题区；正文里标了 `data-dialog-drag` 的元素（宿主用它把自己画的标题区、工具条的空白处标为可拖）。按下处是其中的按钮、输入控件、链接、`role="button"` 或 `[data-interactive]` 时不拖，照常操作；正文里没标的地方不拖。按下时不拦默认动作（输入框照常失焦提交），移动超过 3px 才开始拖、这时才捕获指针，不到就松开是一次普通的点击。拖动区域不起选字，只有标题文字那一块显示移动光标。
- **缩放**（`resizable`）：手柄是右、下两条边加四个角；拖左、上方向的手柄时窗口的 `left`、`top` 跟着那条边走，触到 `minWidth`、`minHeight` 后不再漂移。鼠标在松开时提交 `update:width`、`update:height`；方向键按 10px、Shift + 方向键按 1px 调整，语义是“移动那条边”（在 `top-left` 上按左键是变大）。拖动与鼠标缩放不改变页面滚动位置。拖动或缩放后的位置只留在本次组件实例里，下次打开重新居中。
- **可访问性**：面板是 `role="dialog"`，不带 `aria-modal`；标题经 `aria-labelledby` 作可访问名称，没有标题时用视觉隐藏的“对话框”。缩放手柄是 `role="separator"`，带方向与可访问名称（经翻译端口取）。

## 对象窗口的抬头

编辑一个对象的窗口（场景、剧情线、视角）给 `kind`（对象种类）时，标题区换成对象窗口的抬头（由 `DialogSurface` 内部绘制），标题就是窗头：

- 顶上一条拖动条：左边是对象种类的小字（`--text-xs`、`--text-muted`），右端依次是 `header-extra`（例如“日常”这样的开关）与关闭按钮（`closable`）。整条可拖，按钮与输入控件照常操作。
- 下面是对象的名字一档（`heading` 插槽，`--text-xl`、`--weight-strong`）：放一个 `Input variant="inline"`，它的字号字重从这里继承；名字必填时空着给 `invalid`、页脚用 `confirmDisabled`。
- 再下面是名字下的一句话（`subheading` 插槽，`--text-sm`、`--text-secondary`）：放 `Textarea variant="inline"`、`autosize`。
- `title` 仍是窗口的读屏名字（例如“编辑剧情线”），不画出来；名字输入框自己带可访问名称。
- 与 `flush` 一起用（属性带贴满窗宽）：抬头各行、页脚的左右留白读 `--nb-dialog-pad-inline`，缺省 `--panel-p` 加 `--space-4`（名字是 inline 输入框，左右各借出一截，留白要宽一档），窄的框（页脚按钮平分整行时）是 `--panel-p`；正文各分区读同一个变量，与抬头、页脚同一条左边线。宿主在面板上写了这个变量时以宿主为准。关闭按钮停在离右边、上边各 `--space-4` 处。
- 抬头不随正文滚动；正文滚离顶部时抬头下沿出现分隔线（同普通标题区）。

不给 `kind` 时是普通的标题区，`heading`、`subheading` 插槽不画。

## 叠放与层级

- 按**最近聚焦**叠放，同桌面系统的窗口：互不嵌套的窗口各占一条车道，打开、点一下窗口的任何位置、或把焦点放进窗口，都把它提到最上；从窗口里开出的窗口跟着外层的车道、压住外层。窗口里的下拉与菜单在窗口带的最上一格（只在用户正在这个窗口里操作时开着）。整条窗口层级带（8900 起，10 条车道）在模态对话框之下。
- **不要在模态对话框里打开窗口**：窗口会落在模态的遮罩之下，用不了。窗口里开模态（例如设置窗口里的确认框）没有问题。
- 同时开的最外层窗口超过 10 个时，多出的与最上面一条同档，谁在上取决于 DOM 顺序。
- 嵌套最多 5 层；更深的与第 5 层同档，并在控制台给一条诊断。
- 放在另一个 `ModalDialog`、`FloatingWindow` 或 `AlertDialog` 内容里时画二级的面（规则同 `ModalDialog` 的“叠放与层级”）。

## 数据

```ts
type FloatingWindowCloseReason = "escape" | "close-button" | "cancel"; // OverlayCloseReason 的子集

interface FloatingWindowProps {
    /** 是否打开；必填、受控（组件只发 update:open，自己不翻转） */
    open: boolean;
    /** 尺寸预设；默认 "default"（与 Dialog 同一套） */
    size?: DialogSize;
    /** 标题；默认空字符串，此时用视觉隐藏的标题 */
    title?: string;
    /** 对象种类；非空时标题区画成对象窗口的抬头（见“对象窗口的抬头”）；默认 "" */
    kind?: string;
    /** 是否显示关闭按钮；默认 false */
    closable?: boolean;
    /** 是否显示标题区；默认 true */
    showHeader?: boolean;
    /** Escape 是否请求关闭；默认 true */
    closeOnEsc?: boolean;
    /** 请求关闭后随即发 update:open(false)；默认 true */
    closeOnRequest?: boolean;
    /** 有没保存的改动：为真时关闭请求先问“放弃没保存的修改？”；默认 undefined（框里有输入时开发构建会提醒，不需要时显式传 false） */
    dirty?: boolean;
    /** CSS 宽度，或像素数字（按容器收窄）；默认由 size 决定 */
    width?: string | number;
    /** CSS 高度，或像素数字；默认由 size 决定 */
    height?: string | number;
    /** CSS 最大高度；默认由 size 决定 */
    maxHeight?: string;
    /** 初始焦点的选择器；默认第一个可聚焦元素 */
    initialFocus?: string;
    /** 是否可缩放；默认 false */
    resizable?: boolean;
    /** 缩放的最小宽度（px）；默认 320 */
    minWidth?: number;
    /** 缩放的最小高度（px）；默认 240 */
    minHeight?: number;
    /** Teleport 选择器；缺省用宿主提供的目标或 "body"；false 不传送，就地渲染 */
    teleportTarget?: string | false;
    /** 默认页脚是否显示取消按钮；默认 false */
    showCancel?: boolean;
    /** 是否显示页脚；默认 true */
    showFooter?: boolean;
    /** 是否阻止关闭、确认与缩放；默认 false */
    busy?: boolean;
    /** 页脚状态行的错误原因；宽的窗口里在左侧，窄的窗口里在按钮行上方单独画一行（判据与行为见 ModalDialog 的“默认页脚”） */
    status?: string;
    /** 错误原因旁的动作按钮的名字（例如“查看正在发送”）；status 为空时不画；默认不画 */
    statusAction?: string;
    /** 只禁用默认页脚的确认按钮，关闭、取消与缩放照常；默认 false */
    confirmDisabled?: boolean;
    /** 面板不留白，正文贴满面板的宽（见 ModalDialog 的“布局”）；默认 false */
    flush?: boolean;
    bodyClass?: string;
    headerClass?: string;
    cancelLabel?: string;
    /** 默认页脚确认按钮的文字；不给就没有确认按钮 */
    confirmLabel?: string;
    closeLabel?: string;
}

interface FloatingWindowEmits {
    (event: "update:open", value: boolean): void;
    (event: "confirm"): void;
    /** 状态行里的动作按钮（statusAction）被点 */
    (event: "status-action"): void;
    (event: "request-close", reason: FloatingWindowCloseReason): void;
    (event: "closed"): void;
    /** 缩放后提交的宽度（px） */
    (event: "update:width", value: number): void;
    /** 缩放后提交的高度（px） */
    (event: "update:height", value: number): void;
}
```

插槽与 `ModalDialog` 相同（`default`、`header`、`header-extra`、`status`、`footer-leading`、`footer`），另有对象窗口抬头的 `heading`（名字）与 `subheading`（名字下的一句话），只在给了 `kind` 时画。`expose`：`raise()`，把这个窗口提到同一层级带的最上（与点它一下相同）；`confirmDiscard(): Promise<boolean>`，换对象之前问一句（见“一个对象一个窗口”）。没有声明为 props 的 attrs 落在面板上。

## 不支持

- 把位置或尺寸存进浏览器存储；需要时由宿主经 `update:width`、`update:height` 自己保存。
- 遮罩与焦点锁定：用 `ModalDialog`。

## 隐藏通道理由

- `env:portal`：面板要脱离宿主的裁剪与层叠上下文；默认传送到 `body`，宿主可用 `provideTeleportTarget(选择器)` 给一个更近的目标；`false` 时就地渲染。
- `env:global`：另有与 `ModalDialog` 共用的一个 `document` 捕获阶段 `pointerdown` 监听，记最近一次按下用于“从触发点展开”（见 `ModalDialog.md`）。拖动期间在 `window` 上监听指针移动与松开（开始拖动后捕获在面板上，期间拦住 `document` 的 `selectstart`），缩放期间捕获在手柄上、在手柄上监听，手势结束或卸载时解除。
- `state:inject`：读宿主提供的传送目标与外层窗口的嵌套深度；向内容树提供嵌套深度、嵌套层数与局部浮层层级（`useOverlayLayer`）。
- `state:inject`（翻译端口）：取取消、确认、关闭按钮的缺省文案、无标题时的读屏标题与缩放手柄的可访问名称；显式传属性时以属性为准，缩放手柄的名称固定走端口。

## 上游边界

reka 负责对话框的角色、标题关联、Portal 与焦点归还。本组件以非模态方式挂载 reka 的 Dialog，拦下它自己的外部点击与 Escape 关闭，改由上面的规则判定并经 `request-close` 发出；reka 其余实现细节及升级后的未声明行为不属于本组件合同。
