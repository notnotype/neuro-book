---
标签: [state:local, state:inject, env:global]
---

# Splitter

`Splitter` 把一组面板沿单一轴排列，并提供可拖动、可键盘调整的分隔线。它独立分配尺寸，也接受受控的 `sizesPx`；面板尺寸统一使用 CSS px，不在百分比与像素之间往返换算。Grid 不用它：`NestedGrid` 直接摆放叶与分隔线，两边共用分隔线组件。

## 布局

根容器铺满父级并裁切溢出。`direction="horizontal"` 时面板沿宽度排列、分隔线为竖向；`vertical` 时沿高度排列、分隔线为横向。每块面板占满交叉轴、裁切自身溢出并自成层叠上下文：内容里的层级（例如吸顶栏的 `z-index`）只在面板里比，压不到分隔线与悬停线。内容由对应 `panel-<id>` 插槽提供，放在面板里铺满它的一层里（下面“停放”与过渡里写死尺寸的就是这一层）；面板配置写 `overflow: "visible"` 时不裁切，内容可以伸到相邻面板上面（例如收起的栏里拉出的抽屉），面板自己不建层叠上下文，伸出去的部分要压住相邻面板与分隔线时由内容自己给层级（分隔线的层级是 1），根容器仍然裁切。在面板里就地渲染、要盖住整页的 `position: fixed` 浮层（全屏预览、侧边速览）也要写它：这种浮层不受裁切，但在缺省的面板里会被后面的面板与分隔线压住；传送到 `body` 的浮层与浏览器顶层的（`dialog.showModal()`、`popover`）不受影响。写了 `visible` 的面板里，贴边的吸顶栏要自己隔离层级（`isolation: isolate`），否则会盖住半条悬停线。这块面板收起成窄条时内容同样不裁切，会画到相邻面板上，不要它露出来的时候把选项写回 `hidden`；收到 0 时按停放隐藏，不画出来。这个选项只在 `Splitter` 里起作用，`NestedGrid` 的叶不读它。无面板时只呈现默认插槽。分隔线占用独立 sash 尺寸；静止可见接缝为 1 CSS px，一侧收到零时不画（那一侧没有东西，线只会贴在窗口边或条上；命中与悬停线照旧）（颜色取 `--nb-layout-splitter-seam`，缺省 `--nb-layout-divider`，宿主可在祖先上改，例如设成透明；沿长轴两端的缩进取 `--nb-layout-splitter-seam-inset`，缺省 0，设了就是两端不碰到头的开放式分割线），交互装饰线不参与布局。静止接缝的近端边对齐设备像素，让 1px 线是实的；装饰线同样把近端边对齐设备像素（整数像素比下比静止接缝两侧各宽 1px），只改装饰层，不移动 separator 的命中盒，也不改面板布局。装饰带最厚 3px，居中叠在 sash 上，按相邻面板与 sash 的可用空间夹紧：收起边界上相邻面板是 0px，装饰带贴边向内移，不会被祖先的裁切变细。窄屏不自动堆叠，宿主应提供适合方向与尺寸的承载空间。

停放（同 [`NestedGrid`](NestedGrid.md) 的叶）：面板收到 0（宿主收起到 0、拖到 0）之后，内容不卸载，保持最后一个非零的主轴尺寸，`inert`，不进 Tab 顺序与读屏树，收起的过渡走完后 `visibility: hidden`。重新有尺寸时内容不用从零重排，里面嵌套的 `Splitter` 量到的容器也不变、不重新分配。挂载时就是 0、宿主声明了收起的面板同样停放（没有过尺寸，内容不写死尺寸）；挂载时还没量到容器、按声明分到 0 而宿主没说收起的不算，免得 `onMounted` 里的 `focus()` 因为 `inert` 静默失败。拖动的预览不停放（往 0 拖过阈值又拖回来内容不闪），落账才停放；从 0 往外拉时预览里就解除，内容跟着出来。停放不发事件，焦点在里面时宿主在翻收起之前自己把焦点交出去。

## 交互

分隔线使用 `role="separator"`，提供与相邻面板关联的 `aria-controls`、方向、当前值、最小/最大值和像素文本。可聚焦分隔线响应主轴方向键，每步 10px，Shift 调整 1px；Home / End 移到可行范围端点，Enter 切换相邻可收起面板。按键抬起时提交该次键盘会话。Escape 取消会话；窗口失焦、浏览器夺走指针捕获、外部约束/身份/方向变化或卸载也会取消而不提交；分隔线失去焦点时结束键盘会话。一次手势的基线在开始时捕获，一次指针操作或一次键盘连发只结束一次。手势进行中宿主重发相同的尺寸或收起状态（预览每帧都会重发）不会取消手势，只有面板身份、上下界、分配策略或收起策略变化才作废它。

指针按下开始拖动后，移动预览随手势更新，松开后提交一次。细指针命中带外扩 5px，触摸粗指针为 15px；相交候选最多同时选一条宽度轴和一条高度轴，但独立 Splitter 只有一个方向。悬停、光标、按下和装饰线高亮读同一份命中结果。悬停命中立即改变 resize 光标，停留 250ms 后才显示装饰线，离开时淡出（时长 `--nb-layout-motion-fast`）；拖动或键盘聚焦时装饰线立即显示。减少动效时保留停留延迟，只去掉淡入淡出。装饰线的样子取主题 token：线芯颜色 `--nb-layout-sash-line-color`、厚度 `--nb-layout-sash-line-size`（缺省 3px 铺满装饰带；更细时对齐静止接缝）、圆角 `--nb-layout-sash-line-radius`、发光 `--nb-layout-sash-line-glow`；长轴两端按 `--nb-layout-sash-line-inset` 缩进。禁用状态与 0px sash 不可交互，指针停在上面也不换光标。`collapse` 配置允许边界拖动越过阈值后吸附至收起尺寸，并在反向越过恢复阈值时恢复；状态随 `panels` 配置输入，不由组件另存。拖动按“按下时的基线加累计位移”求出理想边界，吸附只改约束、不用记忆尺寸重新定位，所以同一个指针位置永远对应同一个状态：低于最小尺寸再往里一个阈值（`collapseThreshold`，缺省 24px）时吸附到 `collapsedSize`，回到 `max(最小尺寸, collapsedSize + 恢复阈值)`（`expandThreshold`，缺省 24px）且容量允许时展开。被推着让位的面板同样按这条判：位移由近到远分下去，近的吃掉它能让出或能多占的部分，剩下的才算到远的那块上，所以一条分隔线拖到底能把那一侧的面板一块块收起，拖回来再一块块展开；锁住的与收着的刚性面板吃不了位移，位移穿过它们。`restoreSize` 只服务 `Enter` 与按钮的显式恢复，缺省取面板的 `defaultSizePx`，也没有时按能展开的最小尺寸；恢复空间不足时保持收起并给诊断。只用按钮开关的面板（例如锁住的分区、宿主按钮控制的侧栏）三项都可以不写。独立 `Splitter` 的面板没有尺寸意图，所以显式恢复要这个目标；网格的节点展开回到意图，不用它。`collapse.toggleable` 为 false 的面板只经拖动收起与展开，分隔条上的 `Enter` 跳过它。`collapse.locked` 为 true 的面板锁住收起状态：拖动收不了也拉不开它，`Enter` 同样跳过它，只有宿主改 `panels` 才翻。

收起与展开的过渡：宿主翻 `collapse.collapsed`、而且不在手势里时，这一轮尺寸会变的面板（翻了标记的面板与吸收它让出或占回空间的相邻面板）一起带 `data-animating`，用同一时长（`--nb-layout-motion-move`）与曲线（`--nb-layout-ease-layout`）过渡，每一帧各面板之和都等于容器：收起时邻居不会被挤出根容器，展开时不会露出空白。每块面板自己的尺寸过渡走完（`transitionend`）才摘掉它们的标记，主线程忙、过渡晚起步时也走完全程，不在终点前跳过去；过渡没跑起来（面板被隐藏、刚挂上）时，兜底从下一帧起等两倍时长再加 200 毫秒也摘掉。摘掉之后的尺寸变化不会再过渡。过渡里尺寸收到 0 或从 0 长出来的面板，内容不随外框逐帧重排：收到 0 的保持原尺寸，从 0 长出来的直接取终点尺寸，贴着在动的那条边（起点没动就是终点那条边）整块滑进滑出；两头都不是 0 的面板（吸收空间的邻居）照常跟着外框排。过渡开始时发 `motion-start`，结束时（各面板走完、兜底到点，或被拖动打断）发 `motion-end`，参数都是这次过渡里尺寸变了的面板 id；过渡中又翻收起的并进同一次，不另发开始。减少动效时不过渡，不发 `motion-start`，新尺寸渲染之后发一次 `motion-end`，等它重量的宿主不用另外处理这一种；下面几种不过渡的情况两个都不发。宿主在过渡里要省掉逐帧的重算时，据这两个事件停下与恢复；`motion-end` 发出时面板已在终点尺寸。减少动效时时长为 0，不过渡。下面几种不过渡：容器尺寸变化；手势进行中，以及宿主在手势落账（`gesture-end`、`gesture-cancel`）的同一轮里据结果翻收起；受控模式下宿主只改 `sizesPx`、没有翻收起；过渡进行中又开始拖动（标记立即去掉）。受控与独立两种模式都按这一条走：受控模式宿主应当在同一轮里翻收起并发布新的 `sizesPx`，晚一轮才发布的尺寸不过渡。

分区用法：上下叠放（`direction="vertical"`）、各自收到只剩标题行的分区，每块面板的 `collapse.collapsedSize` 取标题行高，标题上的按钮由宿主翻 `collapsed`；收着的分区同时给 `locked: true`，拖别的分隔线不会把它拉开，`Enter` 也不翻它。分隔线两侧里，只要一侧（连同更远的兄弟，拖动的位移会传给它们）没有一块能变的面板，这条边界就挪不动，这条线不接手势、不画悬停线、不换光标，读屏读成不可用，与 `disabled` 一样；宿主翻开一个分区后，挨着它的线自动恢复。“能变”指：收着而且没锁住的面板（能被拖开）、展开着而且最小与最大不同的面板，或展开着、有收起策略而且没锁住的面板（能被拖收起）。

## 数据

```ts
import type {SplitterCollapseState} from "./grid-types";
import type {SplitterGestureCancellation, SplitterGestureState} from "./splitter-gesture";

type SplitterPanelConfig = {
    /** 面板身份；省略时按顺序生成 panel-<index>。 */
    id?: string;
    /** 初始主轴 CSS px；独立未受控分配时使用。 */
    defaultSizePx?: number;
    /** 主轴最小 CSS px；默认 0。 */
    minSizePx?: number;
    /** 主轴最大 CSS px；默认不限制（仍受容器容量限制）。 */
    maxSizePx?: number;
    /** 分配策略；默认 "weight"，按比例分配余量；"fixed" 优先保留该配置的像素目标。 */
    sizing?: "fixed" | "weight";
    /** 收起策略与当前状态；省略时不可收起。 */
    collapse?: SplitterCollapseState;
    /** 分隔线读屏名称里这块面板的显示名（宿主翻译好的）；省略或空串时用面板 id。 */
    label?: string;
    /** `visible` 时这块面板不裁切内容；默认 `hidden`。 */
    overflow?: "hidden" | "visible";
};

type SplitterProps = {
    /** 排列方向；默认 "horizontal"（左右分栏）。 */
    direction?: "horizontal" | "vertical";
    /** 禁止手势；默认 false。 */
    disabled?: boolean;
    /** 面板配置，顺序决定面板与插槽顺序；默认空数组。 */
    panels?: SplitterPanelConfig[];
    /** 每条边界主轴占用 CSS px；缺项默认 1px，多余项忽略。 */
    sashSizes?: readonly number[];
    /** 受控呈现尺寸，须与 panels 等长，单位 CSS px 且不含 sash；默认未提供，本地按 defaultSizePx 分配。 */
    sizesPx?: readonly number[];
};

type SplitterEmits = {
    /** 独立未受控模式下，本地分配尺寸发生变化时发出；受控模式不发。 */
    (event: "layout", sizesPx: readonly number[]): void;
    /** 一次指针或键盘会话开始时发出。 */
    (event: "gesture-start", state: SplitterGestureState): void;
    /** 手势预览尺寸变化时发出；预览回到手势开始时的样子（拖出去又拖回来、取消）时也发一次，这一次 `sizesPx` 是开始时的尺寸、`active` 与 `collapsed` 为空。 */
    (event: "gesture-update", state: SplitterGestureState): void;
    /** 有真实变化的会话提交时发出最终尺寸；无变化不发。 */
    (event: "gesture-end", state: SplitterGestureState): void;
    /** 取消会话时发出来源、分隔线 id 与取消原因。 */
    (event: "gesture-cancel", info: SplitterGestureCancellation): void;
    /** 收起与展开的过渡开始；参数是这次过渡里尺寸变了的面板 id，按 `panels` 顺序。 */
    (event: "motion-start", panelIds: readonly string[]): void;
    /** 过渡结束（走完、兜底到点或被拖动打断），或减少动效时这一轮收起、展开渲染完；参数同 `motion-start`，含过渡中并进来的面板。卸载时不发。 */
    (event: "motion-end", panelIds: readonly string[]): void;
};

type SplitterSlots = {
    /** 按 panel id 提供 panel-<id> 插槽；id 省略时使用 panel-<index>，作用域提供当前配置与序号。 */
    [name: `panel-${string}`]: (props: {panel: SplitterPanelConfig; index: number}) => unknown;
    /** 只有 panels 为空数组时显示。 */
    default(): unknown;
};
```

`SplitterGestureState` 包含 `source: "pointer" | "keyboard"`、活动 sash 标识、主动与补偿面板 id 列表、按 `panels` 顺序的 `sizesPx` 和发生变化的 `collapsed` 状态映射。取消原因是 `"no-change" | "escape" | "pointercancel" | "blur" | "unmount" | "context-changed"`。

`sizesPx` 存在且长度与 `panels` 一致时为受控呈现；尺寸由宿主传入，手势期间发出的新尺寸只作为事件，不回写 prop。否则组件自行分配并在本地更新手势预览；结束后通过 `gesture-end` 报告最终尺寸，宿主如需持久化须更新尺寸 prop。`layout` 事件在本地尺寸因承载盒或配置重新分配时发出。

每个面板插槽作用域为 `{panel, index}`。没有插槽或 expose API；未声明 attrs 按 Vue 默认行为落到根 Splitter 容器。

## 状态与边界

- 默认 `horizontal`、启用交互、空 `panels`；没有 panels 时显示默认插槽。
- 每条 sash 默认 1px；非有限或负数尺寸会警告并回退 1px，多余尺寸会警告并忽略。0px sash 仍表示布局边界，但没有命中、Tab 停靠或装饰线。
- 本地分配按默认尺寸、min/max 与 fixed/weight 策略分配面板空间；sash 占用不计入 `sizesPx`。发布的受控尺寸长度不匹配时走本地分配路径。
- 禁用时不进入手势且 separator 不可聚焦；面板内容状态完全由宿主负责。
- 组件不写任何存储，没有按 id 自动保存尺寸的能力；要持久化，宿主据 `gesture-end` 的结果自己存。
- 手势状态里的 `active` 只含 sash 两侧相对基线真正改变尺寸的面板；相邻面板触界而没变时不算主动。被推着让出空间、不在 sash 两侧的远端兄弟记在 `compensated`。
- 空面板由默认插槽承担；组件不提供加载或错误状态。

## 隐藏通道理由

- `state:local`：当前分配、拖动预览、折叠过渡（标记、还没等到过渡结束的面板与兜底计时器、过渡里穿过 0 的面板的内容尺寸）、停放（各面板最后一个非零尺寸、停放着的面板）与手势 scope 属于本实例；卸载即丢弃。
- `env:global`：手势 composable 在窗口和文档监听 blur、scroll、resize 与 Escape，并在手势根监听指针捕获事件；窗口尺寸/滚动还会触发设备像素对齐重算。手势结束或组件卸载时均解除监听，不留下常驻监听。
- `state:inject`（文字）：读宿主经 `LAYOUT_TEXT_KEY` 注入的翻译函数（`useLayoutText()`）取分隔线的可访问名称与取值文字（“已收起”“N 像素”），语言跟着宿主走，换语言不重新挂载；没有注入时用自带的源语言目录（`en-US`，`@notnotype/nb-layout/locales`）；只有一种语言的宿主用 `./text` 的 `layoutCatalogTranslate` 注入自带目录里的那一种。这两项没有对应的属性，固定走注入。这类读屏名称与空态文案每个调用方都要有，逐处传属性不现实，所以由组件自己经端口取。

## 上游边界

本组件负责单轴面板分配呈现、面板内容的停放、separator 无障碍属性及 `layout`/`gesture-*`/`motion-*` 事件。拖动求解、边界命中、嵌套 scope 仲裁与取消时序由共享的 sash gesture 与 splitter session 模块提供。组件不负责 Grid 树意图或宿主持久化。
