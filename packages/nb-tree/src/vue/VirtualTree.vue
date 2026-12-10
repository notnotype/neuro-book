<script setup lang="ts" generic="R extends TreeRow, O, A">
/**
 * 虚拟树（同名 .md，docs/specs/ui/virtual-tree.md）：只渲染视口里的行，焦点留在树上（`aria-activedescendant`），按键交给宿主，
 * 拖动与落点反馈，结构变化的动画。行的内容由插槽 `row` 画，落点规则、树外的落点与拖影的文字由宿主给；这里只有与内容无关的部分。
 * 从资源管理器的 `ExplorerTree` 抽出（w00039 t50），资源管理器与设定树共用。
 */
import {OverlayScrollbar} from "@notnotype/nb-ui/components";
import {useDragSession, useLayoutExtent} from "@notnotype/nb-layout/vue";
import {computed, nextTick, onBeforeUnmount, ref, shallowRef, useId, watch} from "vue";

import {levelX} from "../geometry";
import type {MotionNote} from "../motion";
import type {TreeKey} from "../navigate";
import {isFocusable, isSelectable} from "../rows";
import type {TreeRow} from "../rows";
import type {Modifiers} from "../selection";
import {clampTop, renderedRows, revealTop} from "../window";
import {resolveTreeTarget, treeSourceAt} from "./tree-drag";
import type {TreeDropTarget} from "./tree-drag";
import type {TreeDropFeedback, TreeRowSlot} from "./tree-types";

const props = withDefaults(defineProps<{
    rows: ReadonlyArray<R>;
    /** 选中的行 id。 */
    selected: ReadonlyArray<string>;
    /** 键盘焦点所在的行 id。 */
    focus: string | null;
    /** 树的可访问名称。 */
    label: string;
    /** 能多选（`aria-multiselectable`）；默认 true。 */
    multiple?: boolean;
    /** 树内按键：没处理、处理了，或要在某一行开右键菜单。`page` 是视口能放下的行数。 */
    handleKey: (key: TreeKey, page: number) => "none" | "handled" | {readonly menu: string};
    /** 正在内联输入的行：与焦点行一样保持挂载、换成它时滚入视口；输入框归行插槽。默认 null。 */
    editingId?: string | null;
    /** 要滚进视野的行，`seq` 变了才滚；只滚动，不动焦点与选择。默认 null。 */
    scrollRequest?: {readonly id: string; readonly seq: number} | null;
    /** 拖动过了门槛：返回 false 时不起拖。缺省不能拖。 */
    startDrag?: (id: string) => boolean;
    /** 指针下的目标（树里的一行、空白或树外）换成宿主的落点与此刻的动作（只读）；null 是没有落点。缺省没有落点。 */
    resolveDrop?: (target: TreeDropTarget) => {readonly over: O; readonly action: A} | null;
    /**
     * 放下时比较的动作键：放下那一刻按同一份规则重判，键与最后显示的不同时不提交；null 是没有动作（放下时不提交、拖影飞回）。
     * 能拖的树要给：动作里常有每帧都变的字段（例如浮动打开的矩形），不能按整个动作比较。缺省一律 null，什么都不提交。
     */
    actionKey?: (action: A) => string | null;
    /** 拖动中：被拖的源（行 id）与宿主写回的最后显示的动作；不在拖动为 null。 */
    drag?: {readonly sources: ReadonlyArray<string>; readonly action: A} | null;
    /** 动作在树里怎么画；null 是不画（树外的落点、没有落点）。 */
    feedback?: (action: A) => TreeDropFeedback | null;
    /** 拖影与播报的文字：被拖的是什么、这个动作是什么（空串是不写）。 */
    describeDrag?: (sources: ReadonlyArray<string>, action: A) => {readonly what: string; readonly action: string};
    /** 拖动中停在一行上 600ms 要展开的那一行（收起的目录、分组）；null 是不展开。 */
    expandOnHover?: (over: O, action: A) => string | null;
    /** 缩进参考线：不画、悬停或有焦点时画、一直画；默认 `hover`。 */
    indentGuides?: "none" | "hover" | "always";
    /** 浅于这一层的参考线不加深（更浅的层是分节标题、行上不画那几层的线时给 1）；画哪几层归行插槽。默认 0。 */
    guideFrom?: number;
    /** 宿主最近一次提交的结构变化预告：之后的刷新里认出这些 id 才放动画。默认 null。 */
    motion?: MotionNote | null;
    /** 一个 id 的上级（已经不在行里的也要答）：预告的移动放进收起的上级时亮哪一行。缺省按行的 `parent`。 */
    parentOf?: (id: string) => string | null;
    /** 行以外的空白处右键发 `blank-context`（并不出浏览器自己的菜单）；默认 false，照浏览器的。 */
    blankMenu?: boolean;
}>(), {blankMenu: false, multiple: true, editingId: null, scrollRequest: null, startDrag: undefined, resolveDrop: undefined, actionKey: undefined, drag: null, feedback: undefined, describeDrag: undefined, expandOnHover: undefined, indentGuides: "hover", guideFrom: 0, motion: null, parentOf: undefined});

const emit = defineEmits<{
    (event: "row-press", id: string, modifiers: Modifiers, part: "twisty" | "row"): void;
    (event: "row-activate", id: string): void;
    (event: "row-context", id: string, x: number, y: number): void;
    /** 树里行以外的空白处右键。 */
    (event: "blank-context", x: number, y: number): void;
    (event: "focus-change", focused: boolean): void;
    /** 拖动中指针下的落点；null 是哪儿都不是或撤下落点。 */
    (event: "drag-hover", over: O | null): void;
    (event: "drag-drop", over: O | null): void;
    (event: "drag-cancel"): void;
    /** 拖动中指针在 `expandOnHover` 给的那一行上停了 600 毫秒：展开它。 */
    (event: "drag-expand", id: string): void;
    /** 离最后一行的底还有多少像素（内容不够一屏时是 0）：挂上、滚动、行数或视口变了各发一次，宿主据此分批加载。 */
    (event: "end-distance", distance: number): void;
}>();

defineSlots<{row(props: TreeRowSlot<R>): unknown}>();

/** 探针还没量出尺寸（没有布局的环境）时的行高与视口高度。 */
const FALLBACK_ROW_HEIGHT = 26;
const FALLBACK_VIEWPORT = 600;

const root = ref<HTMLElement | null>(null);
const probe = ref<HTMLElement | null>(null);
const extent = useLayoutExtent(root);
const probeExtent = useLayoutExtent(probe);
const prefix = useId();

const rowHeight = computed(() => (probeExtent.value !== null && probeExtent.value.height > 0 ? probeExtent.value.height : FALLBACK_ROW_HEIGHT));
/** 视图停放时尺寸为零：沿用最后一次的正尺寸，不让窗口缩成空、也不改记住的滚动位置。 */
const viewport = ref(FALLBACK_VIEWPORT);
watch(extent, (next) => {
    if (next !== null && next.height > 0) viewport.value = next.height;
}, {immediate: true});

const scrollTop = ref(0);
const treeFocused = ref(false);

// 按这几样触发而不按算出的距离：一批追加后仍不够一屏时距离还是 0，也要再说一次。没量到尺寸时不说：假定的视口高度
// 会把装不下的内容算成装得下，分批加载的宿主就多取一批。
const measured = computed(() => extent.value !== null && extent.value.height > 0);
watch([() => props.rows.length, scrollTop, viewport, rowHeight, measured], () => {
    if (!measured.value) return;
    emit("end-distance", Math.max(0, props.rows.length * rowHeight.value - scrollTop.value - viewport.value));
}, {immediate: true, flush: "post"});

const selectedSet = computed(() => new Set(props.selected));
const focusIndex = computed(() => (props.focus === null ? -1 : props.rows.findIndex((row) => row.id === props.focus)));
const editIndex = computed(() => (props.editingId == null ? -1 : props.rows.findIndex((row) => row.id === props.editingId)));
/**
 * 画出来的行（序号与行）都没变时交回上一次的数组：视图高度随窗口变、这里每一步都重算，换成新数组的话行外面的
 * TransitionGroup 每一步都重渲染、量一遍所有行（w00046 t19）。
 */
const rendered = computed((previous?: ReadonlyArray<{readonly index: number; readonly row: R}>) => {
    const next = renderedRows({count: props.rows.length, rowHeight: rowHeight.value, viewport: viewport.value, scrollTop: scrollTop.value, keep: [focusIndex.value, editIndex.value]}).map((index) => ({index, row: props.rows[index] as R}));
    const same = previous !== undefined && previous.length === next.length && previous.every((item, at) => item.index === next[at]?.index && item.row === next[at]?.row);
    return same ? previous : next;
});
const page = computed(() => Math.max(1, Math.floor(viewport.value / rowHeight.value)));

const domId = (id: string): string => `${prefix}-${encodeURIComponent(id)}`;

/**
 * 加深的那一段参考线：焦点行（没有焦点时取第一个选中行）与它连续的同层兄弟（中间夹着的更深的行也算），加深的是它们上级
 * 的那一层。上级那一层浅于 `guideFrom`（没有画线）时没有可加深的线。
 */
const guideRange = computed((): {readonly lo: number; readonly hi: number; readonly level: number} | null => {
    let anchor = focusIndex.value;
    if (anchor < 0) anchor = props.selected.length === 0 ? -1 : props.rows.findIndex((row) => row.id === props.selected[0]);
    const row = anchor < 0 ? undefined : props.rows[anchor];
    if (row === undefined || row.depth - 1 < props.guideFrom || row.depth < 1) return null;
    let lo = anchor;
    let hi = anchor;
    while (lo > 0 && (props.rows[lo - 1] as R).depth >= row.depth) lo -= 1;
    while (hi < props.rows.length - 1 && (props.rows[hi + 1] as R).depth >= row.depth) hi += 1;
    return {lo, hi, level: row.depth - 1};
});
const guideActiveAt = (index: number): number | null => {
    const range = guideRange.value;
    return range !== null && index >= range.lo && index <= range.hi ? range.level : null;
};
const activeDescendant = computed(() => (focusIndex.value < 0 ? undefined : domId(props.focus as string)));

/** 滚动锚点：首个可见行与行内偏移。行变了时按它还原阅读位置。 */
let anchor: {id: string; offset: number} | null = null;
const remember = (rows: ReadonlyArray<R> = props.rows): void => {
    const index = Math.floor(scrollTop.value / rowHeight.value);
    const row = rows[index];
    anchor = row === undefined ? null : {id: row.id, offset: scrollTop.value - index * rowHeight.value};
};

/**
 * 用滚动位置之前先从元素读一次：滚动事件下一帧才到，程序刚滚过（`scrollIntoView`、自动化测试点一行之前先把它滚进来）而事件还没来时，
 * 按上一次事件的值去“滚入焦点行”或“还原锚点”，会把树滚回旧位置，点击的第二下落到别的行上。`rows` 是锚点要对照的那一份（行变了时是变之前的）。
 */
const syncScroll = (rows: ReadonlyArray<R>): void => {
    const element = root.value;
    if (element === null || element.clientHeight === 0 || Math.abs(element.scrollTop - scrollTop.value) <= 0.5) return;
    scrollTop.value = element.scrollTop;
    remember(rows);
};

const setScroll = (top: number): void => {
    const element = root.value;
    scrollTop.value = top;
    if (element !== null && Math.abs(element.scrollTop - top) > 0.5) element.scrollTop = top;
};

watch(() => props.rows, (rows, previous) => {
    syncScroll(previous);
    let top = scrollTop.value;
    if (anchor !== null) {
        const index = rows.findIndex((row) => row.id === anchor?.id);
        if (index >= 0) top = index * rowHeight.value + anchor.offset;
    }
    void nextTick(() => {
        setScroll(clampTop(top, rows.length, rowHeight.value, viewport.value));
        remember();
    });
});

/**
 * 行高变了（主题、字号）：同一个 scrollTop 在新行高下指向别的行，按锚点换算，行内偏移按行高等比缩放。要在内容高度随
 * 新行高改变、浏览器夹紧滚动位置并发出 scroll 之前读锚点，所以这里不等布局，直接用旧锚点算。
 */
watch(rowHeight, (height, previous) => {
    if (anchor === null || previous === undefined || previous <= 0) return;
    const index = props.rows.findIndex((row) => row.id === anchor?.id);
    if (index < 0) return;
    const top = index * height + Math.min(anchor.offset * (height / previous), height - 1);
    void nextTick(() => {
        setScroll(clampTop(top, props.rows.length, height, viewport.value));
        remember();
    });
});

/**
 * 焦点换了一行（键盘移动、点击）或开始编辑另一行时，把它滚入视口。按 id 的变化触发，不按下标：前方插入或删除行只
 * 改变下标，那时由上面的锚点保持阅读位置，不能被拉回焦点行。
 */
const reveal = (id: string | null | undefined): void => {
    if (id == null) return;
    void nextTick(() => {
        syncScroll(props.rows);
        const index = props.rows.findIndex((row) => row.id === id);
        if (index < 0) return;
        setScroll(revealTop(index, rowHeight.value, viewport.value, scrollTop.value));
        remember();
    });
};
watch(() => props.editingId, reveal);
watch(() => props.focus, reveal);
watch(() => props.scrollRequest?.seq, () => reveal(props.scrollRequest?.id));

const onScroll = (): void => {
    if (root.value === null) return;
    // 停放（尺寸为零）期间浏览器可能把滚动位置夹成零：不记它。
    if (root.value.clientHeight === 0) return;
    scrollTop.value = root.value.scrollTop;
    remember();
};

const focusTree = (): void => {
    root.value?.focus({preventScroll: true});
};

const onKeydown = (event: KeyboardEvent): void => {
    // 行里的按钮与输入框自己处理按键。
    if (event.target !== root.value) return;
    const outcome = props.handleKey({key: event.key, shift: event.shiftKey, toggle: event.ctrlKey || event.metaKey, alt: event.altKey}, page.value);
    if (outcome === "none") return;
    event.preventDefault();
    if (outcome === "handled") return;
    // 键盘打开的右键菜单落在焦点行下方。
    const element = document.getElementById(domId(outcome.menu));
    const rect = element?.getBoundingClientRect();
    emit("row-context", outcome.menu, (rect?.left ?? 0) + 24, rect?.bottom ?? 0);
};

const onFocus = (event: FocusEvent): void => {
    if (event.target !== root.value) return;
    treeFocused.value = true;
    emit("focus-change", true);
};

const onBlur = (event: FocusEvent): void => {
    if (event.target !== root.value) return;
    treeFocused.value = false;
    emit("focus-change", false);
};

const press = (row: R, event: MouseEvent, part: "twisty" | "row"): void => {
    focusTree();
    if (!isFocusable(row)) return;
    // 单选的树不认 Ctrl、Shift：宿主收到的总是不带修饰的点击。
    emit("row-press", row.id, props.multiple ? {toggle: event.ctrlKey || event.metaKey, range: event.shiftKey} : {toggle: false, range: false}, part);
};

const context = (row: R, event: MouseEvent): void => {
    focusTree();
    if (isSelectable(row)) emit("row-context", row.id, event.clientX, event.clientY);
};

/** 行以外的空白处右键（行自己的右键在行上处理、不冒泡到这里）。 */
const onRootContext = (event: MouseEvent): void => {
    if (!props.blankMenu || (event.target as Element | null)?.closest("[data-tree-row]") != null) return;
    event.preventDefault();
    focusTree();
    emit("blank-context", event.clientX, event.clientY);
};

// ---- 拖动：手势是 nb-layout 的会话，来源与落点在 `tree-drag.ts`，判定与提交在宿主。 ----

/**
 * 指针下的落点与画反馈要用的几何：行的矩形；移入一行时还要那一行在树里的整段范围，按交出落点那一刻的树矩形与滚动位置
 * 换算（之后滚动会先撤下落点，不会用到过期的几何）。
 */
interface Hovered {
    readonly over: O;
    /** 这次判定时的动作，给会话做放下比较用的快照；画反馈读宿主写回的 `props.drag.action`。 */
    readonly action: A;
}
const keyOf = (action: A): string | null => props.actionKey?.(action) ?? null;
// 会话跟着树的根：挂载后的那次刷新里建、卸载时销毁（`useDragSession`）；选项在建时读一次，回调里现读状态。
const {session: gesture, state: gestureState} = useDragSession<string, Hovered>(root, (element) => ({
    // 用户自己滚动或行变了而指针没动：指针下已经不是显示的那一行，撤下落点。
    scroll: "withdraw",
    autoScroll: {containers: () => [element]},
    sourceAt: (target) => treeSourceAt(element, target),
    activate: (id) => props.startDrag?.(id) ?? false,
    resolve: ({top, point}) => overOf(resolveTreeTarget(element, top, point)),
    actionKey: (drop) => keyOf(drop.action),
    commit: (drop) => emit("drag-drop", drop.over),
    onEnd: (end, last) => {
        if (end.kind === "committed") return;
        if (end.kind === "no-action" || end.reason !== "disposed") flyBack(last.point);
        emit("drag-cancel");
    },
    onActiveChange: (active) => element.toggleAttribute("data-tree-dragging", active),
}));
const hovered = computed(() => gestureState.value?.drop ?? null);
const pointer = computed(() => gestureState.value?.point ?? null);
const overOf = (target: TreeDropTarget | null): Hovered | null => {
    if (target === null || root.value === null) return null;
    if (target.kind === "row" && !props.rows.some((row) => row.id === target.id)) return null;
    return props.resolveDrop?.(target) ?? null;
};

/** 停留展开：指针停在 `expandOnHover` 给的那一行上 600 毫秒。要展开的那一行换了才重新计时（落点里的指针位置每帧都变）。 */
const EXPAND_HOVER_MS = 600;
let expandTimer: ReturnType<typeof setTimeout> | null = null;
let expandFor = "";
/** 正在计时的那一行：它的箭头在计时里匀速转到朝下（有动画时才标）。 */
const expandPending = ref("");
const clearExpand = (): void => {
    if (expandTimer !== null) clearTimeout(expandTimer);
    expandTimer = null;
    expandFor = "";
    expandPending.value = "";
};
watch([hovered, () => props.drag?.action], ([next, action]) => {
    const waiting = next === null || action === undefined ? "" : props.expandOnHover?.(next.over, action) ?? "";
    if (waiting === expandFor) return;
    clearExpand();
    if (waiting === "") return;
    expandFor = waiting;
    if (motionMs("--motion-move") > 0) expandPending.value = waiting;
    expandTimer = setTimeout(() => {
        expandTimer = null;
        expandFor = "";
        expandPending.value = "";
        emit("drag-expand", waiting);
    }, EXPAND_HOVER_MS);
});
onBeforeUnmount(clearExpand);

// 同步：边缘滚动中松手时，“发布”和“放下”在同一个调用栈里，宿主比较的“最后显示的动作”要在放下之前写好。
// `gestureState` 是会话状态的 computed，同步侦听它，状态一变回调就在同一个调用栈里跑。
watch(gestureState, (next) => {
    if (next === null) clearExpand();
    else emit("drag-hover", next.drop?.over ?? null);
}, {flush: "sync"});

/**
 * 主题的动画时长（毫秒），没有布局的环境当 0。系统减少动态效果时只有 `--motion-move` 是 0（`--motion-fast`、`--motion-base`
 * 留给颜色与透明度，nb-ui 设计语言“六、无障碍”），所以“放不放这些动画”一律看 `--motion-move`。
 */
function motionMs(name: "--motion-base" | "--motion-fast" | "--motion-move"): number {
    const element = root.value;
    if (element === null) return 0;
    const token = getComputedStyle(element).getPropertyValue(name).trim();
    const value = Number.parseFloat(token);
    return value > 0 ? value * (token.endsWith("s") && !token.endsWith("ms") ? 1000 : 1) : 0;
}

/**
 * 过渡窗口（docs/specs/ui/virtual-tree.md 的“动画”）：虚拟窗口滚动也会增减行，只对展开收起与宿主预告播放动画。
 * 连续子树的裁剪与后续行共用一段动画，避免子项尚未退场、邻居已经移入它的位置。
 * 移植自 sevenfate 的 https://github.com/notnotype/neuro-book/pull/271（6198e5a0），改为只依赖共用行结构。
 */
const moving = ref(false);
let movingTimer: ReturnType<typeof setTimeout> | null = null;
/** 动画结束后多留这么久再撤标记：离开的行可能晚一帧开始过渡，撤早了会被截断。 */
const MOTION_SLACK_MS = 100;
function pulseMotion(folder = false): void {
    // 按行里最长的过渡算（位移是 `--motion-move`）：标记撤早了，离开的行会跳回原位闪一下。
    const duration = motionMs("--motion-move");
    if (duration <= 0) return;
    if (movingTimer !== null) clearTimeout(movingTimer);
    moving.value = !folder;
    movingTimer = setTimeout(() => {
        finishFolderMotion();
        moving.value = false;
        movingTimer = null;
    }, duration + MOTION_SLACK_MS);
}

interface FolderMotion {
    readonly children: ReadonlyMap<string, number>;
    readonly following: ReadonlySet<string>;
    readonly opening: boolean;
    readonly duration: number;
    readonly leaving: HTMLElement[];
    readonly animations: Animation[];
}
const folderMotion = shallowRef<FolderMotion | null>(null);
/** 展开状态先到、异步子项后到；共用树不读取宿主自己的 loading 字段。 */
const expanding = new Set<string>();

function finishFolderMotion(): void {
    const motion = folderMotion.value;
    if (motion === null) return;
    for (const element of motion.leaving) element.style.visibility = "hidden";
    for (const animation of motion.animations) animation.cancel();
    folderMotion.value = null;
}

watch(() => props.rows, (rows, previous) => {
    const oldExpanded = new Set(previous.filter((row) => row.expandable && row.expanded).map((row) => row.id));
    const expanded = new Set(rows.filter((row) => row.expandable && row.expanded).map((row) => row.id));
    for (const id of expanded) if (!oldExpanded.has(id)) expanding.add(id);
    for (const id of expanding) if (!expanded.has(id)) expanding.delete(id);

    const change = rows.length - previous.length;
    const opening = change > 0;
    const longer = opening ? rows : previous;
    const shorter = opening ? previous : rows;
    const start = shorter.findIndex((row, index) => row.id !== longer[index]?.id);
    if (change === 0 && start < 0) return;
    finishFolderMotion();
    if (change === 0) return;
    const duration = motionMs("--motion-move");
    const element = root.value;
    if (duration <= 0 || element === null || typeof element.animate !== "function") return;

    const index = start < 0 ? shorter.length : start;
    const parent = rows[index - 1];
    const oldParent = previous[index - 1];
    if (parent === undefined || oldParent === undefined || parent.id !== oldParent.id ||
        !parent.expandable || !oldParent.expandable || parent.expanded !== opening ||
        (parent.expanded === oldParent.expanded && !(opening && expanding.has(parent.id)))) return;

    // 只有一段连续子树增减时才有一对可以同步的边界。
    const size = Math.abs(change);
    const children = longer.slice(index, index + size);
    const following = shorter.slice(index);
    if (children.some((row) => row.depth <= parent.depth) ||
        following.some((row, offset) => row.id !== longer[index + size + offset]?.id)) return;
    expanding.delete(parent.id);

    const motion: FolderMotion = {
        children: new Map(children.map((row, offset) => [row.id, offset])),
        following: new Set(following.map((row) => row.id)),
        opening,
        duration,
        leaving: [],
        animations: [],
    };
    folderMotion.value = motion;
    const easing = getComputedStyle(element).getPropertyValue("--ease-layout").trim() || "ease";
    pulseMotion(true);
    void nextTick(() => {
        if (folderMotion.value !== motion) return;
        const height = rowHeight.value;
        const distance = size * height;
        const timing: KeyframeAnimationOptions = {duration, easing, fill: "both"};
        const leaving = new Set(motion.leaving);
        for (const rowElement of element.querySelectorAll<HTMLElement>(".nb-virtual-tree__row")) {
            const id = rowElement.dataset.treeRow;
            if (id === undefined) continue;
            const child = motion.children.get(id);
            if (child !== undefined && (opening || leaving.has(rowElement))) {
                const offset = child * height;
                // 裁剪边界与后续行共用时长、曲线及起点；裁剪坐标抵消子项自己的位移。
                const folded = {transform: `translateY(-${String(height)}px)`, opacity: 0, clipPath: `inset(${String(height - offset)}px 0 ${String(offset)}px 0)`};
                const unfolded = {transform: "translateY(0)", opacity: getComputedStyle(rowElement).opacity, clipPath: `inset(${String(-offset)}px 0 ${String(offset + height - distance)}px 0)`};
                motion.animations.push(rowElement.animate(opening ? [folded, unfolded] : [unfolded, folded], timing));
            } else if (motion.following.has(id) && !leaving.has(rowElement)) {
                motion.animations.push(rowElement.animate([{transform: `translateY(${String(-change * height)}px)`}, {transform: "translateY(0)"}], timing));
            }
        }
    });
});
watch(rowHeight, finishFolderMotion);
// 滚动换了虚拟窗口后，新挂载的行没有旧动画的起点，统一结束这段动画再渲染。
watch(scrollTop, finishFolderMotion, {flush: "sync"});

/** 一个 id 的上级：宿主给的优先，否则按行的 `parent`（已经不在行里的答不出）。 */
// 宿主给了 `parentOf` 就只听它的（它答 null 是没有上级），没给才按行的 `parent`。
const parentIdOf = (id: string): string | null => (props.parentOf !== undefined ? props.parentOf(id) : props.rows.find((row) => row.id === id)?.parent ?? null);

/**
 * 认预告：预告到达时记下移动源此刻的位置；之后每次刷新对一遍，认出的项放动画并划掉，`NOTE_TTL_MS` 内没认完的丢掉。
 * - 移动：新 id 出现（调整顺序是同一行换了位置）时，那一行从原位置滑过来（FLIP：先用 `transform` 放回原位、不带过渡地
 *   渲染一帧，再撤掉，让过渡把它带到新位置）并亮一下；原 id 的行离开时不放离场动画（它“就是”滑过来的那一行）。新旧 id
 *   都看不见（放进了收起的上级）时，最近的可见上级行亮一下。id 不变的移动（调整顺序、设定树的移动）只在新位置看得见时放。
 * - 新建与粘贴：新行出现时亮一下（进场动画由过渡窗口给）。删除：行离开时打开过渡窗口。
 */
const NOTE_TTL_MS = 1000;
interface Pending {
    moves: Array<{readonly from: string; readonly to: string; readonly fromTop: number | null}>;
    arrivals: Set<string>;
    departures: Set<string>;
}
let pending: Pending | null = null;
let pendingTimer: ReturnType<typeof setTimeout> | null = null;
/** 正在从原位置滑过来的行：id → 原位置减新位置（像素）。 */
const flips = ref(new Map<string, number>());
/** 滑过来或新出现的行（不放进场动画的那一种用 `movedIds` 区分）。 */
const movedIds = ref(new Set<string>());
const glowIds = ref(new Set<string>());
/** 移动的原 id：它的行离开时直接隐去。 */
const vanishing = new Set<string>();
let glowTimer: ReturnType<typeof setTimeout> | null = null;
watch(() => props.motion, (note) => {
    if (pendingTimer !== null) clearTimeout(pendingTimer);
    pending = null;
    if (note == null || motionMs("--motion-move") <= 0) return;
    const indexOf = new Map(props.rows.map((row, index) => [row.id, index]));
    pending = {
        moves: note.moves.map((move) => {
            const at = indexOf.get(move.from);
            return {...move, fromTop: at === undefined ? null : at * rowHeight.value};
        }),
        arrivals: new Set(note.arrivals),
        departures: new Set(note.departures),
    };
    for (const move of note.moves) if (move.from !== move.to) vanishing.add(move.from);
    pendingTimer = setTimeout(() => {
        pending = null;
        pendingTimer = null;
        vanishing.clear();
    }, NOTE_TTL_MS);
});
watch(() => props.rows, (rows) => {
    const waiting = pending;
    if (waiting === null) return;
    const indexOf = new Map(rows.map((row, index) => [row.id, index]));
    const nextFlips = new Map<string, number>();
    const moved = new Set<string>();
    const glows = new Set<string>();
    let matched = false;
    waiting.moves = waiting.moves.filter((move) => {
        const at = indexOf.get(move.to);
        const top = at === undefined ? null : at * rowHeight.value;
        if (move.from === move.to) {
            // 调整顺序：同一行换了位置才算到了，位置的过渡由窗口给。
            if (top === null || top === move.fromTop) return true;
            glows.add(move.to);
        } else if (top !== null) {
            if (move.fromTop !== null) nextFlips.set(move.to, move.fromTop - top);
            moved.add(move.to);
            glows.add(move.to);
        } else if (!indexOf.has(move.from) && !opened(move.to, rows, indexOf)) {
            const shown = nearestShown(move.to, indexOf);
            if (shown !== null) glows.add(shown);
        } else return true;
        matched = true;
        return false;
    });
    for (const id of [...waiting.arrivals]) {
        if (!indexOf.has(id)) continue;
        waiting.arrivals.delete(id);
        glows.add(id);
        matched = true;
    }
    for (const id of [...waiting.departures]) {
        if (indexOf.has(id)) continue;
        waiting.departures.delete(id);
        matched = true;
    }
    if (waiting.moves.length === 0 && waiting.arrivals.size === 0 && waiting.departures.size === 0) pending = null;
    if (!matched) return;
    pulseMotion();
    if (nextFlips.size > 0) {
        flips.value = nextFlips;
        movedIds.value = new Set([...movedIds.value, ...moved]);
        // 隔两帧再撤：带着原位置的那一帧要先算过样式，撤掉时才有过渡的起点。
        void nextTick(() => requestAnimationFrame(() => requestAnimationFrame(() => {
            flips.value = new Map();
        })));
    }
    if (glows.size > 0) {
        glowIds.value = glows;
        if (glowTimer !== null) clearTimeout(glowTimer);
        glowTimer = setTimeout(() => {
            glowIds.value = new Set();
            movedIds.value = new Set();
            glowTimer = null;
        }, motionMs("--motion-base") * 3 + MOTION_SLACK_MS);
    }
});
/** id 的上级行在列表里且展开着：新行迟早会列出来（两层的刷新先后到达），接着等。 */
function opened(id: string, rows: ReadonlyArray<R>, indexOf: ReadonlyMap<string, number>): boolean {
    const parent = parentIdOf(id);
    const at = parent === null ? undefined : indexOf.get(parent);
    const row = at === undefined ? undefined : rows[at];
    return row !== undefined && row.expandable && row.expanded;
}
/** id 最近的、正在列表里的上级行（放进收起的上级时亮它）。 */
function nearestShown(id: string, indexOf: ReadonlyMap<string, number>): string | null {
    for (let current = parentIdOf(id); current !== null; current = parentIdOf(current)) if (indexOf.has(current)) return current;
    return null;
}
/** 移动的原 id 的行离开时直接隐去，免得与滑过来的新行同时出现。 */
const onRowLeave = (element: Element): void => {
    const rowElement = element as HTMLElement;
    const id = rowElement.dataset.treeRow;
    const motion = folderMotion.value;
    if (id !== undefined && motion !== null && !motion.opening && motion.children.has(id)) {
        rowElement.inert = true;
        motion.leaving.push(rowElement);
    } else if (motion !== null || (id !== undefined && vanishing.has(id))) {
        rowElement.style.visibility = "hidden";
    }
};
const rowMotionStyle = (id: string): Record<string, string> => {
    const offset = flips.value.get(id);
    return offset === undefined ? {} : {transform: `translateY(${String(offset)}px)`, transition: "none"};
};
onBeforeUnmount(() => {
    finishFolderMotion();
    for (const timer of [movingTimer, pendingTimer, glowTimer, returnTimer]) if (timer !== null) clearTimeout(timer);
});

/**
 * 取消时飞回原行的拖影（docs/specs/ui/virtual-tree.md 的“动画”）：从松手处移到第一个源行再淡出，之后卸载。源行不在渲染范围里
 * 时原地淡出。在拖影被收起之前（取消与放下的回调里）调用。
 */
const returning = ref<{readonly what: string; x: number; y: number; flying: boolean} | null>(null);
let returnTimer: ReturnType<typeof setTimeout> | null = null;
function flyBack(at: {readonly x: number; readonly y: number}): void {
    const from = ghostAt(at);
    const duration = motionMs("--motion-base");
    const first = props.drag?.sources[0];
    // 飞回是位移：系统减少动态效果时不飞，拖影随拖动收场直接卸载（看 `--motion-move`，见 motionMs）。
    if (from === null || motionMs("--motion-move") <= 0 || root.value === null || first === undefined) return;
    const element = root.value.querySelector<HTMLElement>(`[data-tree-row="${CSS.escape(first)}"]`);
    const rect = element?.getBoundingClientRect();
    const depth = props.rows.find((row) => row.id === first)?.depth ?? 0;
    const to = rect === undefined ? {x: from.x, y: from.y} : {x: rect.left + levelX(depth) + 12, y: rect.top};
    returning.value = {what: from.what, x: from.x, y: from.y, flying: false};
    void nextTick(() => requestAnimationFrame(() => requestAnimationFrame(() => {
        if (returning.value !== null) returning.value = {...returning.value, ...to, flying: true};
    })));
    if (returnTimer !== null) clearTimeout(returnTimer);
    returnTimer = setTimeout(() => {
        returning.value = null;
        returnTimer = null;
    }, Math.max(duration * 2, motionMs("--motion-move")) + MOTION_SLACK_MS);
}

// 宿主结束了这场拖动（切换显示、源或落点失效）：手势随之收场。
watch(() => props.drag == null, (ended) => {
    if (ended) gesture.value?.abort();
});
// 行变了而指针没动：指针下已经不是显示的那一行，撤下落点。
watch(() => props.rows, () => gesture.value?.invalidate());

/** 一行与它展开的全部子孙在行列表里占的范围（行内容坐标，与行的 `top` 同一坐标系）。 */
const bandOf = (id: string): {readonly top: number; readonly height: number} | null => {
    const first = props.rows.findIndex((row) => row.id === id);
    if (first < 0) return null;
    const depth = (props.rows[first] as R).depth;
    let last = first;
    while (last + 1 < props.rows.length && (props.rows[last + 1] as R).depth > depth) last += 1;
    return {top: first * rowHeight.value, height: (last - first + 1) * rowHeight.value};
};

/**
 * 树里的落点反馈：画在行的坐标系里，跟着行滚动、与行左右对齐。浅底是宿主给的那一行连同展开的子孙，`header` 时那一行再深一档；
 * 插入线落在宿主给的那一行的下沿，缩进到落点那一层。
 */
const dropMarks = computed(() => {
    const action = props.drag?.action;
    if (action === undefined || hovered.value === null) return null;
    const shape = props.feedback?.(action) ?? null;
    if (shape === null) return null;
    const band = shape.band == null ? null : bandOf(shape.band);
    const header = shape.header === true && band !== null ? {top: band.top, height: rowHeight.value} : null;
    const under = shape.line == null ? -1 : props.rows.findIndex((row) => row.id === shape.line?.row);
    const line = shape.line == null || under < 0 ? null : {top: (under + 1) * rowHeight.value, left: levelX(shape.line.depth)};
    if (band === null && line === null) return null;
    return {kind: shape.kind, band, header, line};
});

/** 拖动的文字：被拖的是什么与这个动作；没有宿主的说明时空着。 */
const dragText = computed(() => {
    const drag = props.drag;
    return drag == null ? null : props.describeDrag?.(drag.sources, drag.action) ?? null;
});

/** 拖影：指针右侧偏下的小浮块，写被拖的东西与动作；贴近指针，又不挡住指针所指那一行的名字开头。 */
const ghostAt = (at: {readonly x: number; readonly y: number}) => {
    const words = dragText.value;
    if (words === null || words.what === "") return null;
    return {x: at.x + 12, y: at.y + 4, what: words.what, action: words.action};
};
const ghost = computed(() => (pointer.value === null ? null : ghostAt(pointer.value)));

const dragSources = computed(() => new Set(props.drag?.sources ?? []));

const slotFor = (item: {readonly index: number; readonly row: R}): TreeRowSlot<R> => {
    const id = item.row.id;
    return {
        row: item.row,
        index: item.index,
        domId: domId(id),
        selected: selectedSet.value.has(id),
        active: treeFocused.value && id === props.focus,
        height: rowHeight.value,
        editing: props.editingId === id,
        guideActive: guideActiveAt(item.index),
        bind: {
            class: "nb-virtual-tree__row",
            style: {top: `${String(item.index * rowHeight.value)}px`, ...rowMotionStyle(id)},
            "data-tree-row": id,
            "data-tree-drag-source": dragSources.value.has(id) ? "" : undefined,
            "data-motion-moved": movedIds.value.has(id) ? "" : undefined,
            "data-motion-glow": glowIds.value.has(id) ? "" : undefined,
            "data-expand-pending": expandPending.value === id ? "" : undefined,
        },
        press: (event, part) => press(item.row, event, part),
        activate: () => {
            if (isSelectable(item.row)) emit("row-activate", id);
        },
        context: (event) => context(item.row, event),
    };
};

defineExpose({focus: focusTree});
</script>

<template>
    <!-- 滚动条叠在树上、不占宽度（docs/specs/workbench/views.md 输出 12）：树本身是滚动元素，滚动条是它的兄弟。 -->
    <div class="nb-virtual-tree-host">
        <div
            ref="root"
            role="tree"
            tabindex="0"
            :aria-multiselectable="multiple ? 'true' : 'false'"
            :aria-label="label"
            :aria-activedescendant="activeDescendant"
            class="nb-virtual-tree"
            :style="{'--tree-row-height': `${String(rowHeight)}px`, '--tree-expand-delay': `${String(EXPAND_HOVER_MS)}ms`}"
            data-tree
            :data-motion="moving || folderMotion !== null ? '' : undefined"
            :data-folder-motion="folderMotion !== null ? '' : undefined"
            :data-guides="indentGuides"
            @scroll="onScroll"
            @keydown="onKeydown"
            @focus="onFocus"
            @blur="onBlur"
            @contextmenu="onRootContext"
        >
            <div ref="probe" class="nb-ui-control-h-sm nb-virtual-tree__probe" aria-hidden="true"></div>
            <TransitionGroup name="nb-virtual-tree-row" tag="div" class="nb-virtual-tree__rows" :style="{height: `${String(rows.length * rowHeight)}px`}" :duration="folderMotion === null ? undefined : {enter: 0, leave: folderMotion.duration}" data-tree-rows @before-leave="onRowLeave">
                <!-- 行插槽把 `bind` 绑在自己的根上：定位、过渡与标记都在行元素本身，不另包一层。 -->
                <template v-for="item in rendered" :key="item.row.id">
                    <slot name="row" v-bind="slotFor(item)" />
                </template>
            </TransitionGroup>
            <div v-if="dropMarks" class="nb-virtual-tree__drop" aria-hidden="true" :data-tree-drop="dropMarks.kind">
                <div v-if="dropMarks.band" class="nb-virtual-tree__band" :data-kind="dropMarks.kind" :data-header="dropMarks.header ? '' : undefined" :style="{top: `${dropMarks.band.top}px`, height: `${dropMarks.band.height}px`}" data-tree-drop-band></div>
                <div v-if="dropMarks.header" class="nb-virtual-tree__header" :style="{top: `${dropMarks.header.top}px`, height: `${dropMarks.header.height}px`}"></div>
                <div v-if="dropMarks.line" class="nb-virtual-tree__line" :style="{top: `${dropMarks.line.top - 1}px`, left: `${dropMarks.line.left}px`}" data-tree-drop-line></div>
            </div>
            <Teleport to="body">
                <div v-if="ghost" class="nb-virtual-tree-ghost" :style="{left: `${ghost.x}px`, top: `${ghost.y}px`}" aria-hidden="true" data-tree-drag-ghost>
                    <div class="nb-virtual-tree-ghost__what">{{ ghost.what }}</div>
                    <div v-if="ghost.action" class="nb-virtual-tree-ghost__action" data-tree-drag-action>{{ ghost.action }}</div>
                </div>
                <div
                    v-if="returning"
                    class="nb-virtual-tree-ghost nb-virtual-tree-ghost--returning"
                    :data-flying="returning.flying ? '' : undefined"
                    :style="{left: `${returning.x}px`, top: `${returning.y}px`}"
                    aria-hidden="true"
                    data-tree-drag-return
                >
                    <div class="nb-virtual-tree-ghost__what">{{ returning.what }}</div>
                </div>
                <!-- 读屏播报落点动作：反馈层自己的标签不用（说明画在拖影里），播报放在这里。 -->
                <span class="nb-virtual-tree-live" aria-live="polite" aria-atomic="true" data-tree-drop-live>{{ drag && dragText ? dragText.action : "" }}</span>
            </Teleport>
        </div>
        <OverlayScrollbar :target="root" />
    </div>
</template>

<!--
  不加 scoped：行是宿主插槽里的元素，带的是宿主的作用域标记，scoped 样式匹配不到；类名都以 nb-virtual-tree 开头，不会撞。
-->
<style>
.nb-virtual-tree-host {
    position: relative;
    height: 100%;
    min-height: 0;
}

/* 树自成层叠上下文：行与落点反馈的层级只在树里比，否则行会盖住挂在 body 上、没有 z-index 的菜单与浮层。 */
.nb-virtual-tree {
    position: relative;
    height: 100%;
    min-height: 0;
    overflow-x: hidden;
    overflow-y: auto;
    /* 焦点画在行上（宿主的焦点线）；树本身用透明轮廓而不是 none：强制颜色模式下系统把它画出来，键盘焦点仍看得见。 */
    outline: 2px solid transparent;
    outline-offset: -2px;
    isolation: isolate;
}

.nb-virtual-tree[data-tree-dragging] {
    cursor: grabbing;
}

.nb-virtual-tree__probe {
    pointer-events: none;
    visibility: hidden;
    position: absolute;
    left: 0;
    top: 0;
    width: 1px;
}

/* 行容器是 z-index 1 的层，反馈层不建层：浅底 0（在行下面、不压字）、插入线 2（在行上面）与它比较。 */
.nb-virtual-tree__rows {
    position: relative;
    width: 100%;
    z-index: 1;
}

/* 宽度由左右两边定：行左右留出视图外框给的内边距，悬停与选中的底色是圆角块，块边与别的视图的内容边对齐。 */
.nb-virtual-tree__row {
    position: absolute;
    left: var(--view-inset-inline, 6px);
    right: var(--view-inset-inline, 6px);
    width: auto;
}

/* 被拖的行淡化内容，看得出拖走的是哪几行；缩进参考线（`data-tree-guide`）不淡，竖线上不留缺口。起拖与结束时渐变。 */
.nb-virtual-tree__row > :not([data-tree-guide]) {
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.nb-virtual-tree__row[data-tree-drag-source] > :not([data-tree-guide]) {
    opacity: 0.45;
}

.nb-virtual-tree__drop {
    pointer-events: none;
    position: absolute;
    top: 0;
    left: var(--view-inset-inline, 6px);
    right: var(--view-inset-inline, 6px);
}

.nb-virtual-tree__band,
.nb-virtual-tree__header {
    position: absolute;
    left: 0;
    right: 0;
    z-index: 0;
    border-radius: var(--radius-control);
}

/* 移入（带 header）时整段浅底；调整顺序与放到某个位置时更浅：主角是插入线。 */
.nb-virtual-tree__band {
    background: color-mix(in srgb, var(--accent-main) 7%, transparent);
}

.nb-virtual-tree__band[data-header],
.nb-virtual-tree__header {
    background: color-mix(in srgb, var(--accent-main) 9%, transparent);
}

.nb-virtual-tree__line {
    position: absolute;
    right: 0;
    z-index: 2;
    height: 2px;
    margin-left: 3px;
    border-radius: 999px;
    background: var(--accent-main);
}

/* 左端的空心圆标出层级：圆心在那一层展开箭头的中线上。 */
.nb-virtual-tree__line::before {
    content: "";
    position: absolute;
    left: -7px;
    top: -3px;
    width: 8px;
    height: 8px;
    box-sizing: border-box;
    border: 2px solid var(--accent-main);
    border-radius: 50%;
    background: var(--bg-panel, var(--bg-app));
}

.nb-virtual-tree-live {
    position: fixed;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip-path: inset(50%);
    white-space: nowrap;
}

/* 拖影：跟着指针、不挡指针下的命中，画在最上层。 */
.nb-virtual-tree-ghost {
    position: fixed;
    z-index: 9500;
    max-width: 260px;
    padding: 4px 8px;
    border-radius: var(--radius-control);
    border: var(--border-w) solid var(--panel-outline);
    background: var(--bg-panel);
    box-shadow: var(--elevation-menu, var(--elevation-popover));
    color: var(--text-main);
    font-size: var(--text-xs);
    line-height: 1.5;
    pointer-events: none;
    animation: nb-virtual-tree-ghost-in var(--motion-fast) var(--ease-layout);
}

.nb-virtual-tree-ghost__what,
.nb-virtual-tree-ghost__action {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.nb-virtual-tree-ghost__what {
    font-weight: 500;
}

.nb-virtual-tree-ghost__action {
    color: var(--text-muted);
}

/* 起拖：拖影从略小放大并淡入。 */
@keyframes nb-virtual-tree-ghost-in {
    from {
        opacity: 0;
        transform: scale(0.96);
    }
}

/* 取消：拖影移回第一个源行，到了再淡出。 */
.nb-virtual-tree-ghost--returning {
    animation: none;
}

.nb-virtual-tree-ghost--returning[data-flying] {
    opacity: 0;
    transition: left var(--motion-move) var(--ease-layout), top var(--motion-move) var(--ease-layout), opacity var(--motion-fast) var(--ease-layout) var(--motion-base);
}

.nb-virtual-tree[data-motion]:not([data-folder-motion]) .nb-virtual-tree__row {
    transition: top var(--motion-move) var(--ease-layout), opacity var(--motion-base) var(--ease-layout), transform var(--motion-move) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

/* 从原位置滑过来的行不放进场动画：它的起点是原位置，不是上方一行。 */
.nb-virtual-tree[data-motion]:not([data-folder-motion]) .nb-virtual-tree-row-enter-from:not([data-motion-moved]),
.nb-virtual-tree[data-motion]:not([data-folder-motion]) .nb-virtual-tree-row-leave-to {
    opacity: 0;
    transform: translateY(calc(-1 * var(--tree-row-height)));
}

/* 放下、新建与粘贴后亮一下：盖一层强调色再淡去，不动行自己的底色（选中、悬停）。 */
.nb-virtual-tree__row[data-motion-glow]::after {
    content: "";
    position: absolute;
    inset: 0;
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--accent-main) 24%, transparent);
    pointer-events: none;
    opacity: 0;
    animation: nb-virtual-tree-glow calc(var(--motion-base) * 3) var(--ease-layout);
}

@keyframes nb-virtual-tree-glow {
    from {
        opacity: 1;
    }
    to {
        opacity: 0;
    }
}

/* 停留展开的计时里箭头（行里的 `[data-tree-twisty] > span`）匀速转到朝下，转完正好展开；计时取消时按箭头自己的过渡转回。 */
.nb-virtual-tree__row[data-expand-pending] [data-tree-twisty] > span {
    transform: rotate(90deg);
    transition: transform var(--tree-expand-delay) linear;
}

/* 缩进参考线的显示（行里的参考线读这个变量）：悬停档在鼠标位于树上或树里有焦点时显示。 */
.nb-virtual-tree[data-guides="always"],
.nb-virtual-tree[data-guides="hover"]:hover,
.nb-virtual-tree[data-guides="hover"]:focus-within {
    --tree-guide-opacity: 1;
}

/* 减弱动效：拖影只淡入，不缩放（nb-ui 设计语言“六、无障碍”）。 */
@media (prefers-reduced-motion: reduce) {
    @keyframes nb-virtual-tree-ghost-in {
        from {
            opacity: 0;
        }
    }
}
</style>
