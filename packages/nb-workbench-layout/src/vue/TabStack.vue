<script setup lang="ts">
/**
 * 叠页标签（同名 .md，docs/specs/workbench/editor.md 输出 75 到 77）：编辑组的标签栏画成一叠纸，固定一行，放不下的收进左右两摞。
 * 怎么摆在 `tab-stack.ts`，这里量字宽与行宽、画出来、接动效。DOM 标记、键盘与事件和 `TabStrip` 相同，宿主的拖动两种都认。
 */
import {DropdownMenu} from "@notnotype/nb-ui/components";
import {layoutEase, motionMs} from "@notnotype/nb-ui/composables";
import {moveRoving, rovingMove} from "@notnotype/nb-ui/utils";
import {computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch} from "vue";

import {holdTabStack, layoutTabStack, reorderTabStack, TAB_STACK_LEAD, TAB_STACK_MAX, widenedTab} from "../tab-stack";
import type {TabStackHold, TabStackLayout, TabStackPlacement} from "../tab-stack";

export interface TabStackTab {
    /** 写到 `data-panel-tab`，事件原样带回。 */
    readonly id: string;
    /** 名字：按它的字宽占位，也是摞里名单的文字。 */
    readonly title: string;
    /** 名字后面的小字（同名提示），一起算进宽度。 */
    readonly hint?: string;
    /** `tab` 插槽里有没有图标：有就多占一格。缺省有。 */
    readonly icon?: boolean;
    /** 摞的名单里的图标类。 */
    readonly iconClass?: string;
    /** 写到 `data-tab-partition`：拖动时分区之间不能互插。 */
    readonly partition?: string;
    readonly tooltip?: string;
    /** 收窄之后仍给 `action` 留位置（未保存的圆点、图钉要一直看得见）。缺省收窄时让给名字。 */
    readonly keepsAction?: boolean;
    /** 写到 `role="tab"` 的按钮上。 */
    readonly attrs?: Readonly<Record<string, string>>;
}

defineOptions({name: "TabStack"});

const props = withDefaults(defineProps<{
    items: ReadonlyArray<TabStackTab>;
    active: string | null;
    label: string;
    /** 一摞的名称，也是它的提示：哪一侧、收着几张。`rest` 是只露面一张时的那一摞，两侧的都在里面。 */
    pileLabel: (side: "before" | "after" | "rest", count: number) => string;
    /** 这一组是当前组：选中的标签加粗。 */
    current?: boolean;
    /** 标签的可访问描述：怎么拿起拖动。 */
    dragHint?: string;
    /** 正被拖着的标签：留着位置、看不见，宿主让它跟手。 */
    placeholder?: string | null;
}>(), {current: true, dragHint: "", placeholder: null});

const emit = defineEmits<{
    (event: "activate", id: string): void;
    /** Alt+←/→：换一位。 */
    (event: "reorder", id: string, delta: -1 | 1): void;
    /** Delete、中键、`action` 插槽里叫了 `close`。 */
    (event: "close", id: string): void;
    /** 双击。 */
    (event: "keep", id: string): void;
    /** 右键、Shift+F10 或菜单键；坐标是视口坐标。 */
    (event: "context-menu", id: string, at: {readonly x: number; readonly y: number}): void;
    /**
     * 全部标签按全名摆要多宽（像素，含行首行尾）：挂上时与变化时给，宿主据此决定同一行里别的东西让不让。和这一行此刻多宽无关，所以不会来回跳。
     * 冻着宽度（输出 77）与拖动途中只增不减：这时让出来的宽度被占走，标签会从指针下挪开。
     */
    (event: "wants", width: number): void;
}>();

defineSlots<{
    /** 标签按钮里的内容：图标（16px）、名字、提示。 */
    tab(props: {item: TabStackTab; active: boolean}): unknown;
    /** 按钮之后的 24px 一格（关闭、图钉）。用指针关闭时叫 `close`，不要自己发事件：它同时记下指针下面是哪一张（输出 77）。 */
    action?(props: {item: TabStackTab; active: boolean; close: () => void}): unknown;
}>();

/** 名字以外占的宽度：左右边距、关闭的一格与它前面的间隔（输出 75）。 */
const CHROME_PX = 44;
/** 图标与它后面的间隔。 */
const ICON_PX = 24;
const HINT_GAP_PX = 8;
/** 停在没显示全的名字上这么久才展开（输出 76）。 */
const WIDEN_AFTER_MS = 240;
/** 新标签从下面升上来、关掉的沉下去的距离：标签栏里一张纸的高度。 */
const RISE_PX = 33;
/** 关掉的沉下去、连续关闭时补位用的时长，比平常的换位短。 */
const QUICK_MS = 180;

const listEl = ref<HTMLElement | null>(null);
const ghostsEl = ref<HTMLElement | null>(null);
const probeEl = ref<HTMLElement | null>(null);

/* ---------- 量字宽、量行宽 ---------- */

let ruler: CanvasRenderingContext2D | null | undefined;
const widths = new Map<string, number>();
/** 字体或字号变了就加一，量过的字宽全部作废。 */
const fontVersion = ref(0);
let font: {readonly family: string; readonly size: number} | null = null;

function textWidth(text: string, weight: number, scale: number): number {
    const key = `${String(weight)} ${text}`;
    const known = widths.get(key);
    if (known !== undefined) return known;
    if (font === null && probeEl.value !== null) {
        const style = getComputedStyle(probeEl.value);
        font = {family: style.fontFamily, size: Number.parseFloat(style.fontSize) || 14};
    }
    const {family, size} = font ?? {family: "sans-serif", size: 14};
    ruler ??= typeof document === "undefined" ? null : document.createElement("canvas").getContext("2d");
    if (ruler === null || typeof ruler.measureText !== "function") return [...text].length * size * scale;
    ruler.font = `${String(weight)} ${String(size * scale)}px ${family}`;
    // 向上取整再加一像素：字宽带小数，少了它名字会被自己的省略号截掉。
    const width = Math.ceil(ruler.measureText(text).width) + 1;
    if (font !== null) widths.set(key, width);
    return width;
}

/** 名字按加粗后的宽度占位，选中变粗时别的标签不挪（输出 75）。 */
function fullWidth(item: TabStackTab): number {
    const hint = item.hint === undefined || item.hint === "" ? 0 : HINT_GAP_PX + textWidth(item.hint, 400, 12 / 14);
    return Math.min(TAB_STACK_MAX, textWidth(item.title, 600, 1) + hint + CHROME_PX + (item.icon === false ? 0 : ICON_PX));
}

/** 行宽：量到之前当作放得下。 */
const width = ref(Number.POSITIVE_INFINITY);
let observer: ResizeObserver | null = null;
onMounted(() => {
    const refont = (): void => {
        widths.clear();
        font = null;
        fontVersion.value += 1;
    };
    refont();
    void document.fonts?.ready.then(refont);
    if (typeof ResizeObserver !== "function") return;
    let probed = 0;
    observer = new ResizeObserver(() => {
        const row = listEl.value?.clientWidth ?? 0;
        if (row > 0) width.value = row;
        // 换主题、换界面字体时没有事件：量尺里那几个加粗的字变宽了，就是字体变了。
        const sample = probeEl.value?.getBoundingClientRect().width ?? 0;
        if (probed !== 0 && sample !== probed) refont();
        probed = sample;
    });
    if (listEl.value !== null) observer.observe(listEl.value);
    if (probeEl.value !== null) observer.observe(probeEl.value);
});

/* ---------- 摆 ---------- */

const hold = shallowRef<TabStackHold | null>(null);
/** 用指针点了关闭、还没离开标签条的那张，和它画出来的右边。宿主可能要先问要不要保存，所以等它真的离开才冻住宽度。 */
let closing: {readonly id: string; readonly edge: number} | null = null;
/** 位置与宽度直接到位：第一次摆、跟着窗口和栏宽变化时。 */
const still = ref(true);

function arrange(previous: TabStackLayout | null): TabStackLayout {
    const ids = props.items.map((item) => item.id);
    if (previous !== null && props.placeholder !== null) {
        const reordered = reorderTabStack(previous, ids);
        if (reordered !== null) return reordered;
    }
    // 从别的组拖进来的那张要露面，哪怕它还不是选中的。
    const active = props.placeholder !== null && previous?.placements.every((placement) => placement.id !== props.placeholder) === true && ids.includes(props.placeholder) ? props.placeholder : props.active;
    return layoutTabStack({items: props.items.map((item) => ({id: item.id, full: fullWidth(item)})), active, width: width.value, memory: previous?.memory ?? null, hold: hold.value});
}
const layout = shallowRef<TabStackLayout>(arrange(null));
const placementOf = computed(() => new Map(layout.value.placements.map((placement) => [placement.id, placement] as const)));
const frameOf = (id: string): HTMLElement | null => listEl.value?.querySelector<HTMLElement>(`[data-panel-tab="${CSS.escape(id)}"]`)?.parentElement ?? null;
const MOVING: ReadonlySet<string> = new Set(["transform", "width"]);
const transitionsOf = (element: HTMLElement, subtree: boolean): ReadonlyArray<Animation> => (typeof element.getAnimations !== "function" ? [] : element.getAnimations({subtree}).filter((animation) => animation.playState === "running" && MOVING.has((animation as Partial<CSSTransition>).transitionProperty ?? "")));

const drawnX = (frame: HTMLElement): number => (typeof DOMMatrixReadOnly === "undefined" ? 0 : new DOMMatrixReadOnly(getComputedStyle(frame).transform).m41);

/** 这一次更新之前标签此刻画着的横向位置：换了顺序的、还在补滑的要从这里接着滑，见 `glide`。 */
const drawnAt = new Map<string, number>();
const gliding = new WeakMap<HTMLElement, Animation>();
/** 这一次更新之后要从下面升上来的。 */
let rising: ReadonlyArray<string> = [];

/*
 * `pre`：这时 DOM 还是上一次的，能量到每张标签画到哪、能给关掉的留影子；接着的渲染就用这里算好的摆法。
 */
watch([() => props.items, () => props.active, () => props.placeholder], ([items, active, placeholder], [oldItems, , oldPlaceholder]) => {
    const before = layout.value;
    const ids = new Set(items.map((item) => item.id));
    const known = new Set(oldItems.map((item) => item.id));
    const removed = oldItems.filter((item) => !ids.has(item.id));
    const added = items.filter((item) => !known.has(item.id));
    if (removed.length > 0 && closing !== null && !ids.has(closing.id)) {
        hold.value = holdTabStack(before, closing.id, hold.value, closing.edge);
        closing = null;
    } else if (added.length > 0 || removed.length > 0) {
        hold.value = null;
    }
    if (widened.value !== null && (widened.value === active || !ids.has(widened.value))) widen(null);

    // 拖动中标签的进出由拖动自己交代；原来没有标签时是恢复上次打开的，不是这一次操作带出来的。
    const dragged = placeholder !== null || oldPlaceholder !== null;
    still.value = oldItems.length === 0;
    if (!dragged && !still.value) {
        for (const item of removed) sink(item.id);
        rising = added.map((item) => item.id);
    }
    drawnAt.clear();
    const order = oldItems.filter((item) => ids.has(item.id)).map((item) => item.id);
    const reordered = items.filter((item) => known.has(item.id)).some((item, at) => item.id !== order[at]);
    for (const id of order) {
        const frame = frameOf(id);
        if (frame !== null && id !== placeholder && id !== oldPlaceholder && (reordered || gliding.has(frame))) drawnAt.set(id, drawnX(frame));
    }
    layout.value = arrange(before);
}, {flush: "pre"});

/* 排在上面那个监听后面：关掉一张的这一次，`hold` 已经冻上，才不会先把宽度让出去。 */
let wanted = 0;
watch(() => {
    void fontVersion.value;
    return {full: props.items.reduce((total, item) => total + fullWidth(item), 2 * TAB_STACK_LEAD), steady: hold.value !== null || props.placeholder !== null};
}, ({full, steady}) => {
    if (full === wanted || (steady && full < wanted)) return;
    wanted = full;
    emit("wants", full);
}, {immediate: true, flush: "pre"});

/** 只是行宽或字宽变了：直接跟着边走，不追着每一步过渡；正好有标签在滑（点了标签，右边的按钮跟着变多）时让它滑完。 */
watch([width, fontVersion], () => {
    still.value = listEl.value === null || transitionsOf(listEl.value, true).length === 0;
    if (widened.value !== null) widen(null);
    layout.value = arrange(layout.value);
}, {flush: "pre"});

watch(layout, () => {
    for (const [id, x] of drawnAt) glide(id, x);
    drawnAt.clear();
    for (const id of rising) rise(id);
    rising = [];
    focusPending();
}, {flush: "post"});

/* ---------- 动效 ---------- */

/** 换了顺序的节点被移动过，浏览器会丢掉它正在走的过渡、直接画在新位置；从原来画着的地方补一段。 */
function glide(id: string, from: number): void {
    const frame = frameOf(id);
    const placement = placementOf.value.get(id);
    if (frame === null || placement === undefined || typeof frame.animate !== "function") return;
    const running = gliding.get(frame);
    running?.cancel();
    gliding.delete(frame);
    // 没被挪动的节点自己的过渡还在走，不用补。
    if (running === undefined && transitionsOf(frame, false).length > 0) return;
    const duration = motionMs(frame, "--motion-move");
    if (duration <= 0 || Math.abs(from - placement.x) < 1 || placement.tucked !== null) return;
    const animation = frame.animate([{transform: `translateX(${String(from)}px)`}, {transform: `translateX(${String(placement.x)}px)`}], {duration, easing: layoutEase(frame)});
    gliding.set(frame, animation);
    animation.onfinish = () => gliding.delete(frame);
}

/** 新标签从下面升上来；减弱动效时淡入。写 `translate`，不和摆位置的 `transform` 抢。 */
function rise(id: string): void {
    const frame = frameOf(id);
    if (frame === null || typeof frame.animate !== "function" || placementOf.value.get(id)?.tucked !== null) return;
    const move = motionMs(frame, "--motion-move");
    if (move > 0) frame.animate([{translate: `0 ${String(RISE_PX)}px`}, {translate: "0 0"}], {duration: move, easing: layoutEase(frame)});
    else frame.animate([{opacity: 0}, {opacity: 1}], {duration: motionMs(frame, "--motion-base"), easing: "ease-out"});
}

/** 关掉的在原处留一个影子沉下去。影子单独一层、去掉标记：标签本身在这一次渲染里就离开，读标签条的人不会多数到一张。 */
function sink(id: string): void {
    const frame = frameOf(id);
    const layer = ghostsEl.value;
    if (frame === null || layer === null || typeof frame.animate !== "function" || placementOf.value.get(id)?.tucked !== null) return;
    const move = motionMs(frame, "--motion-move");
    if (move <= 0) return;
    const ghost = frame.cloneNode(true) as HTMLElement;
    for (const element of [ghost, ...ghost.querySelectorAll<HTMLElement>("*")]) {
        // `data-v-*` 是样式的作用域，要留着。
        for (const {name} of [...element.attributes]) if (name === "id" || name === "role" || name === "title" || name.startsWith("aria-") || (name.startsWith("data-") && !name.startsWith("data-v-"))) element.removeAttribute(name);
    }
    ghost.style.transform = getComputedStyle(frame).transform;
    layer.append(ghost);
    const gone = (): void => ghost.remove();
    ghost.animate([{translate: "0 0"}, {translate: `0 ${String(RISE_PX)}px`}], {duration: Math.min(QUICK_MS, move), easing: "ease-out", fill: "forwards"}).finished.then(gone, gone);
}

/* ---------- 停一会儿展开 ---------- */

const widened = ref<string | null>(null);
let widenTimer: ReturnType<typeof setTimeout> | undefined;
function widen(id: string | null): void {
    clearTimeout(widenTimer);
    still.value = false;
    widened.value = id;
}
const cut = (placement: TabStackPlacement): boolean => placement.tucked === null && placement.width < placement.full;

function onNameEnter(event: PointerEvent, id: string): void {
    clearTimeout(widenTimer);
    const placement = placementOf.value.get(id);
    if (event.pointerType === "touch" || widened.value === id || props.placeholder !== null || placement === undefined || !cut(placement)) return;
    widenTimer = setTimeout(() => {
        const now = placementOf.value.get(id);
        if (now !== undefined && cut(now) && props.placeholder === null) widen(id);
    }, WIDEN_AFTER_MS);
}
/** 指着关闭按钮不展开：展开会把它从指针下面带走。已经展开的不收。 */
const onNameLeave = (): void => clearTimeout(widenTimer);
function onFrameLeave(id: string): void {
    if (widened.value === id) widen(null);
}

const drawn = computed(() => new Map(layout.value.placements.map((placement) => [placement.id, placement.id === widened.value && cut(placement) ? widenedTab(placement, layout.value.end) : {x: placement.x, width: placement.width}] as const)));

/** 离选中的越近越靠上；选中的盖住它们，展开的盖住所有。占位的那张由样式压在最上面。 */
function depthOf(id: string, at: number, selected: number): number {
    if (id === widened.value) return 70;
    return at === selected ? 60 : 40 - Math.min(30, Math.abs(at - selected));
}
const frames = computed(() => {
    const selected = layout.value.placements.findIndex((placement) => placement.side === "active");
    const items = new Map(props.items.map((item) => [item.id, item] as const));
    return layout.value.placements.flatMap((placement, at) => {
        const item = items.get(placement.id);
        const {x, width: drawnWidth} = drawn.value.get(placement.id) as {x: number; width: number};
        return item === undefined ? [] : [{item, placement, style: {transform: `translateX(${String(x)}px)`, width: `${String(drawnWidth)}px`, "--nb-tab-z": String(depthOf(item.id, at, selected))}}];
    });
});

/* ---------- 连续关闭 ---------- */

function closeByPointer(id: string): void {
    const at = drawn.value.get(id);
    closing = at === undefined || props.placeholder !== null ? null : {id, edge: at.x + at.width};
    emit("close", id);
}
function release(): void {
    closing = null;
    if (hold.value === null) return;
    hold.value = null;
    still.value = false;
    layout.value = arrange(layout.value);
}
watch(hold, (held, before) => {
    if ((held === null) === (before === null)) return;
    if (held === null) window.removeEventListener("keydown", release, true);
    else window.addEventListener("keydown", release, true);
});
onBeforeUnmount(() => {
    observer?.disconnect();
    clearTimeout(widenTimer);
    window.removeEventListener("keydown", release, true);
});

/* ---------- 两摞 ---------- */

const piles = computed(() => {
    const {before, after, placements} = layout.value;
    const lone = after !== null && placements.length - after.count === 1 && before === null && placements.some((placement) => placement.tucked !== null && placement.side === "before");
    const namesOf = (side: "before" | "after") => {
        const hidden = new Set(placements.filter((placement) => placement.tucked === side).map((placement) => placement.id));
        return props.items.filter((item) => hidden.has(item.id)).map((item) => ({id: item.id, label: item.hint === undefined || item.hint === "" ? item.title : `${item.title} · ${item.hint}`, ...(item.tooltip === undefined ? {} : {title: item.tooltip}), ...(item.iconClass === undefined ? {} : {iconClass: item.iconClass})}));
    };
    return [
        {side: "before" as const, pile: before === null ? null : {...before, label: props.pileLabel("before", before.count), names: namesOf("before")}},
        {side: "after" as const, pile: after === null ? null : {...after, label: props.pileLabel(lone ? "rest" : "after", after.count), names: namesOf("after")}},
    ];
});

/* ---------- 键盘与指针（同 `TabStrip`） ---------- */

const tabElement = (id: string): HTMLElement | null => listEl.value?.querySelector<HTMLElement>(`[data-panel-tab="${CSS.escape(id)}"]`) ?? null;
/** 选中的标签是 Tab 停靠点；没有选中时是第一个露面的，标签条仍能用键盘进入。 */
const tabStop = computed(() => props.active ?? layout.value.placements.find((placement) => placement.tucked === null)?.id ?? null);

/** 要拿焦点的标签：收在摞里的要等它露面，宿主换活动标签又可能不在这一拍。 */
let pending: string | null = null;
function focusPending(): void {
    if (pending === null || placementOf.value.get(pending)?.tucked !== null) return;
    tabElement(pending)?.focus();
    pending = null;
}
function focusTab(id: string | undefined): void {
    if (id === undefined) return;
    pending = id;
    emit("activate", id);
    void nextTick(focusPending);
}

function onKeydown(event: KeyboardEvent): void {
    const tab = event.target instanceof Element ? event.target.closest<HTMLElement>("[role='tab'][data-panel-tab]") : null;
    const id = tab?.dataset.panelTab;
    if (tab === null || tab === undefined || id === undefined) return;
    if (event.key === "ContextMenu" || (event.shiftKey && event.key === "F10")) {
        event.preventDefault();
        const box = tab.getBoundingClientRect();
        emit("context-menu", id, {x: box.left, y: box.bottom});
        return;
    }
    if (event.altKey && (event.key === "ArrowLeft" || event.key === "ArrowRight")) {
        event.preventDefault();
        emit("reorder", id, event.key === "ArrowLeft" ? -1 : 1);
        return;
    }
    if (event.key === "Delete") {
        event.preventDefault();
        emit("close", id);
        return;
    }
    const move = rovingMove(event.key, "horizontal");
    if (move === null) return;
    event.preventDefault();
    focusTab(props.items[moveRoving(props.items, props.items.findIndex((item) => item.id === id), move, () => false)]?.id);
}

/** 中键关闭：按下时阻止浏览器的自动滚动。 */
function onAuxClick(event: MouseEvent, id: string): void {
    if (event.button !== 1) return;
    event.preventDefault();
    closeByPointer(id);
}

/** 菜单键打出来的 `contextmenu` 没有可靠的指针坐标：菜单开在标签下面。 */
function onContextMenu(event: MouseEvent, id: string): void {
    event.preventDefault();
    if (event.button === 0 && event.clientX === 0 && event.clientY === 0) {
        const box = (event.currentTarget as HTMLElement).getBoundingClientRect();
        emit("context-menu", id, {x: box.left, y: box.bottom});
        return;
    }
    emit("context-menu", id, {x: event.clientX, y: event.clientY});
}

defineExpose({focusTab: (id: string) => tabElement(id)?.focus()});
</script>

<template>
    <div class="nb-tab-stack" data-tab-strip :data-tab-stack-still="still ? '' : undefined" :data-tab-stack-held="hold === null ? undefined : ''" :data-tab-stack-current="current ? '' : undefined" @pointerleave="release">
        <div ref="ghostsEl" class="nb-tab-stack__ghosts" aria-hidden="true" inert></div>
        <div ref="listEl" role="tablist" :aria-label="label" class="nb-tab-stack__list" data-tab-row="all" @keydown="onKeydown">
            <div
                v-for="{item, placement, style} in frames"
                :key="item.id"
                class="nb-tab-frame"
                :class="{
                    'is-active': item.id === active,
                    'is-before': placement.side === 'before',
                    'is-after': placement.side === 'after',
                    'is-cut': cut(placement) && item.id !== widened,
                    'is-widened': item.id === widened,
                    'keeps-action': item.keepsAction === true,
                    'nb-tab-frame--placeholder': item.id === placeholder,
                }"
                :aria-hidden="item.id === placeholder ? 'true' : undefined"
                :data-tab-tucked="placement.tucked ?? undefined"
                :style="style"
                @pointerleave="onFrameLeave(item.id)"
            >
                <span class="nb-tab-stack__sheet" aria-hidden="true"></span>
                <span class="nb-tab-stack__page" aria-hidden="true"></span>
                <button
                    v-bind="item.attrs"
                    type="button"
                    role="tab"
                    class="nb-tab"
                    :aria-selected="item.id === active ? 'true' : 'false'"
                    :aria-description="dragHint === '' ? undefined : dragHint"
                    :tabindex="item.id === tabStop ? 0 : -1"
                    :title="item.tooltip"
                    :data-panel-tab="item.id"
                    :data-tab-partition="item.partition"
                    @click="emit('activate', item.id)"
                    @dblclick="emit('keep', item.id)"
                    @auxclick="onAuxClick($event, item.id)"
                    @mousedown="(event: MouseEvent) => event.button === 2 && event.preventDefault()"
                    @contextmenu="onContextMenu($event, item.id)"
                    @pointerenter="onNameEnter($event, item.id)"
                    @pointerleave="onNameLeave"
                >
                    <slot name="tab" :item="item" :active="item.id === active"></slot>
                </button>
                <span class="nb-tab-stack__action"><slot name="action" :item="item" :active="item.id === active" :close="() => closeByPointer(item.id)"></slot></span>
            </div>
        </div>
        <Transition v-for="{side, pile} in piles" :key="side" name="nb-tab-stack__pile">
            <span v-if="pile !== null" class="nb-tab-stack__pile" :class="`is-${side}`" :style="{transform: `translateX(${String(pile.x)}px)`}">
                <DropdownMenu :items="pile.names" :align="side === 'before' ? 'start' : 'end'" @select="focusTab">
                    <button type="button" class="nb-tab-stack__pile-button" :aria-label="pile.label" :title="pile.label" :data-tab-pile="side" data-no-drag-start>
                        <i aria-hidden="true"></i><i aria-hidden="true"></i><i aria-hidden="true"></i>
                        <span class="nb-tab-stack__count">{{ pile.count }}</span>
                    </button>
                </DropdownMenu>
            </span>
        </Transition>
        <span ref="probeEl" class="nb-tab-stack__probe" aria-hidden="true">章名 Aa</span>
    </div>
</template>

<style scoped>
/*
 * 几层纸从下到上：关掉的影子、两摞、没选中的（离选中的越近越靠上）、选中的、展开的、正被拖着的。整个标签栏自成一层。
 * 标签从 7px 处开始、高 33px，正好到标签栏（40px）的底边，下面就是正文那张纸。
 */
.nb-tab-stack {
    --nb-tab-quick: min(180ms, var(--motion-move));
    position: relative;
    height: 40px;
    min-width: 0;
    overflow: clip;
    font-size: var(--text-sm);
    isolation: isolate;
    /* 标签是框架，不供选字（nb-ui 规范的“文字能否选中”）。 */
    user-select: none;
}

.nb-tab-stack__list,
.nb-tab-stack__ghosts {
    position: absolute;
    inset: 0;
}

.nb-tab-stack__ghosts {
    z-index: 0;
    pointer-events: none;
}

.nb-tab-frame {
    position: absolute;
    top: 7px;
    left: 0;
    z-index: var(--nb-tab-z);
    height: 33px;
    color: var(--text-secondary);
    transition:
        transform var(--motion-move) var(--ease-layout),
        width var(--motion-move) var(--ease-layout),
        opacity var(--motion-base) ease-out,
        visibility 0s;
}

.nb-tab-stack[data-tab-stack-held] .nb-tab-frame,
.nb-tab-stack[data-tab-stack-held] .nb-tab-stack__pile {
    transition-duration: var(--nb-tab-quick), var(--nb-tab-quick), var(--motion-base), 0s;
}

.nb-tab-stack[data-tab-stack-still] .nb-tab-frame,
.nb-tab-stack[data-tab-stack-still] .nb-tab-stack__pile {
    transition-duration: 0s, 0s, var(--motion-base), 0s;
}

/* 收进摞：滑到摞的位置、淡出之后才真的隐藏，这时 Tab 键与读屏都走不到它。 */
.nb-tab-frame[data-tab-tucked] {
    visibility: hidden;
    opacity: 0;
    pointer-events: none;
    transition:
        transform var(--motion-move) var(--ease-layout),
        width var(--motion-move) var(--ease-layout),
        opacity var(--motion-base) ease-out,
        visibility 0s var(--motion-base);
}

.nb-tab-frame:hover,
.nb-tab-frame.is-active {
    color: var(--text-main);
}

/* 宿主拖着它换序时它自己跟手（写 `translate`、`visibility`、`z-index`）：位置的过渡会让它先滑回空位再跳到指针下；层次由这里定，盖在所有标签上面。 */
.nb-tab-frame--placeholder {
    z-index: 80 !important;
    visibility: hidden;
    transition: none;
}

/* 后面的纸：往选中的那一侧多伸 10px、压在邻居下面，露出来的只有邻居的圆角。 */
.nb-tab-stack__sheet,
.nb-tab-stack__pile-button i {
    position: absolute;
    inset: 4px 0 -2px;
    border-radius: 10px 10px 0 0;
    background: var(--editor-tab-sheet);
    box-shadow: inset 0 0 0 1px var(--editor-tab-rim);
    transition: background-color var(--motion-fast) ease-out, top min(var(--motion-base), var(--motion-move)) var(--ease-layout);
}

.nb-tab-frame.is-before > .nb-tab-stack__sheet {
    right: -10px;
}

.nb-tab-frame.is-after > .nb-tab-stack__sheet {
    left: -10px;
}

.nb-tab-frame:hover > .nb-tab-stack__sheet,
.nb-tab-frame--placeholder > .nb-tab-stack__sheet,
.nb-tab-stack__pile-button:is(:hover, [data-state="open"]) i {
    top: 2px;
    background: var(--editor-tab-sheet-hover);
}

.nb-tab-frame:has(> .nb-tab:active) > .nb-tab-stack__sheet,
.nb-tab-stack__pile-button:active i {
    top: 5px;
    background: var(--editor-tab-sheet-press);
}

/* 展开的与拖着的那张盖在邻居上：两边都收齐、露出整张纸的轮廓。 */
.nb-tab-frame.is-widened > .nb-tab-stack__sheet,
.nb-tab-frame--placeholder > .nb-tab-stack__sheet {
    right: 0;
    left: 0;
    background: var(--editor-tab-sheet-hover);
    box-shadow: inset 0 0 0 1px var(--editor-tab-rim), 0 0 8px color-mix(in srgb, var(--shadow-color) 14%, transparent);
}

/* 选中的那张：从下面抽上来，两脚以反圆角接到正文那张纸。 */
.nb-tab-stack__page {
    position: absolute;
    inset: 0;
    border-radius: 10px 10px 0 0;
    background: var(--panel-surface);
    opacity: 0;
    transform: translateY(100%);
    transition: transform var(--motion-move) var(--ease-layout), opacity var(--motion-fast) ease-out;
}

.nb-tab-frame.is-active > .nb-tab-stack__page {
    opacity: 1;
    filter: drop-shadow(0 0 2px color-mix(in srgb, var(--shadow-color) 12%, transparent));
    transform: none;
}

.nb-tab-stack__page::before,
.nb-tab-stack__page::after {
    content: "";
    position: absolute;
    bottom: 0;
    width: 8px;
    height: 8px;
}

.nb-tab-stack__page::before {
    right: 100%;
    background: radial-gradient(circle at 0 0, transparent 7.5px, var(--panel-surface) 8px);
}

.nb-tab-stack__page::after {
    left: 100%;
    background: radial-gradient(circle at 100% 0, transparent 7.5px, var(--panel-surface) 8px);
}

.nb-tab {
    position: relative;
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    height: 32px;
    padding: 0 32px 0 12px;
    border-radius: 8px;
    text-align: start;
    /* 标签是拖动源：触摸按住起拖，不滚动。 */
    touch-action: none;
    transition: color var(--motion-fast) ease-out;
}

.nb-tab:focus-visible {
    outline: 2px solid var(--focus-outline);
    outline-offset: -3px;
}

/* 收窄了先把关闭的位置让给名字；指上去、有焦点、选中或者那里要一直有东西时才留。 */
.nb-tab-frame.is-cut:not(:hover, :focus-within, .is-active, .keeps-action) > .nb-tab {
    padding-inline-end: 12px;
}

.nb-tab-stack[data-tab-stack-current] .nb-tab-frame.is-active > .nb-tab {
    font-weight: var(--weight-strong);
}

.nb-tab-stack__action {
    position: absolute;
    top: 4px;
    right: 4px;
    display: grid;
    width: 24px;
    height: 24px;
}

/* 收起来的一摞：三道错开的纸边和张数。 */
.nb-tab-stack__pile {
    position: absolute;
    top: 7px;
    left: 0;
    z-index: 5;
    width: 44px;
    height: 33px;
    transition: transform var(--motion-move) var(--ease-layout), width 0s, opacity var(--motion-base) ease-out, visibility 0s;
}

.nb-tab-stack__pile-enter-from,
.nb-tab-stack__pile-leave-to {
    opacity: 0;
}

.nb-tab-stack__pile-button {
    position: absolute;
    inset: 0;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

.nb-tab-stack__pile-button:is(:hover, [data-state="open"]) {
    color: var(--text-main);
}

.nb-tab-stack__pile.is-before i {
    right: -10px;
}

.nb-tab-stack__pile.is-before i:nth-child(2) {
    left: 4px;
}

.nb-tab-stack__pile.is-before i:nth-child(3) {
    left: 8px;
}

.nb-tab-stack__pile.is-after i {
    left: -10px;
}

.nb-tab-stack__pile.is-after i:nth-child(2) {
    right: 4px;
}

.nb-tab-stack__pile.is-after i:nth-child(3) {
    right: 8px;
}

.nb-tab-stack__count {
    position: absolute;
    inset: 0 0 1px;
    line-height: 32px;
    text-align: center;
}

.nb-tab-stack__pile.is-before .nb-tab-stack__count {
    left: 8px;
}

.nb-tab-stack__pile.is-after .nb-tab-stack__count {
    right: 8px;
}

.nb-tab-stack__pile-button:focus-visible {
    outline: none;
}

.nb-tab-stack__pile-button:focus-visible .nb-tab-stack__count {
    border-radius: 8px;
    outline: 2px solid var(--focus-outline);
    outline-offset: -3px;
}

/* 量尺：和标签同一套字体、加粗。字体变了它就变宽，`ResizeObserver` 据此重量。 */
.nb-tab-stack__probe {
    position: absolute;
    visibility: hidden;
    font-weight: var(--weight-strong);
    white-space: nowrap;
    pointer-events: none;
}
</style>
