import {computed, getCurrentInstance, nextTick, onBeforeUnmount, ref, type ComputedRef, type Ref} from "vue";

import {elementOf} from "../utils/element-of";
import {measurePopupTruncation, POPUP_ITEM_SELECTOR, POPUP_SCROLLBAR_GUTTER, rectScale, revealPopupItem} from "../utils/popup-geometry";
import {dragScrollTop, thumbGeometry, trackLength} from "../utils/scrollbar-geometry";

/**
 * 弹出列表（菜单、下拉、选择器、候选）的滚动：截断高度、悬浮滑块、顶底渐隐与键盘跟随。六个列表与级联菜单的每一级各用一份。
 *
 * 高度分两层，都不在这里夹到窗口：
 * - 外框由宿主按可用空间夹紧（reka 浮层的 `--reka-popper-available-height`，或右键菜单的窗口高度），外框是纵向 flex，
 *   标题、加载这些固定部分不收缩，唯一的滚动视口 `min-height: 0` 可以收缩；
 * - 视口自己的 `max-height` 由这里给：列表项超过 8 个时截在第 9 项的中点，露出半项提示还能往下滚（w00029 t04 决定 5）。
 * 可用空间比截断高度还小时，外框的夹紧先起作用，视口照可用空间收矮，不再保证截在半项。
 *
 * 只操作宿主给的那一个视口，不另包滚动层：Select 的视口是 reka 的 `SelectViewport`，打开时由 reka 滚到选中项，
 * 这里不重置 `scrollTop`。
 */

/** 滑块轨道上下各让出的距离（CSS 像素）：滑块不贴着外框的圆角。滑块几何与 `OverlayScrollbar` 共用 `scrollbar-geometry`。 */
const TRACK_INSET = 6;

export interface PopupScroll {
    /** 视口的模板 ref 回调；视口换实例时重新观察。 */
    setViewport: (element: unknown) => void;
    viewport: Ref<HTMLElement | null>;
    /** 绑到视口上：截断高度；可滚动时右侧让出滑块的位置，滑块不压在项的高亮与快捷键上。 */
    viewportStyle: ComputedRef<Record<string, string>>;
    /** 绑到视口上：顶底渐隐的类名。 */
    fadeClass: ComputedRef<string>;
    /** 绑到视口的 `scroll` 事件。 */
    onScroll: () => void;
    /** 滑块：是否显示、轨道在外框里的位置与长度、滑块位置与长度（CSS 像素）。 */
    scrollable: Ref<boolean>;
    trackTop: Ref<number>;
    trackHeight: Ref<number>;
    thumbTop: Ref<number>;
    thumbHeight: Ref<number>;
    dragging: Ref<boolean>;
    /** 绑到滑块的 `pointerdown`。 */
    startDrag: (event: PointerEvent) => void;
    /** 键盘移到看不见的项时滚过去。 */
    reveal: (item: Element | null) => void;
    /** 内容变了但视口尺寸没变时（例如同级子菜单换了内容）由宿主补一次重新测量。 */
    remeasure: () => void;
}

export function usePopupScroll(): PopupScroll {
    const viewport = ref<HTMLElement | null>(null);
    const maxHeight = ref<number | null>(null);
    const scrollable = ref(false);
    const atTop = ref(true);
    const atBottom = ref(true);
    const trackTop = ref(0);
    const trackHeight = ref(0);
    const thumbTop = ref(0);
    const thumbHeight = ref(0);
    const dragging = ref(false);

    let resizeObserver: ResizeObserver | null = null;
    let mutationObserver: MutationObserver | null = null;
    let frame: number | null = null;
    let drag: {pointerId: number; target: HTMLElement; startY: number; startScroll: number} | null = null;

    /** 滑块几何只依赖滚动位置与视口尺寸；滚动时只跑这一段。 */
    function syncThumb(element: HTMLElement): void {
        const {scrollTop, scrollHeight, clientHeight} = element;
        const thumb = thumbGeometry({scrollTop, scrollHeight, clientHeight}, {inset: TRACK_INSET});
        scrollable.value = thumb !== null;
        atTop.value = scrollTop <= 1;
        atBottom.value = scrollTop + clientHeight >= scrollHeight - 1;
        trackTop.value = element.offsetTop + TRACK_INSET;
        trackHeight.value = trackLength(clientHeight, TRACK_INSET);
        if (thumb === null) return;
        thumbHeight.value = thumb.size;
        thumbTop.value = thumb.offset;
    }

    /**
     * 截断高度变了：等新高度生效后把聚焦的那一项滚回可见区。列表打开时原语先聚焦并滚到当前项（Select 滚到选中项），
     * 那时视口还是自然高度；截断随后才生效，不补这一下，当前项会正好落在被截的那半行上。
     * 用指针打开的菜单没有聚焦的项（焦点在外框上）：改成滚到勾着的单选项，长名单一打开就看得到当前项。
     */
    function measure(): void {
        frame = null;
        const element = viewport.value;
        if (element === null) return;
        const next = measurePopupTruncation(element);
        const changed = next !== maxHeight.value;
        maxHeight.value = next;
        syncThumb(element);
        if (!changed) return;
        void nextTick(() => {
            const focused = document.activeElement;
            if (focused instanceof HTMLElement && element.contains(focused)) revealPopupItem(element, focused.closest(POPUP_ITEM_SELECTOR) ?? focused);
            else {
                const checked = element.querySelector('[role="menuitemradio"][aria-checked="true"]');
                if (checked !== null) revealPopupItem(element, checked);
            }
            syncThumb(element);
        });
    }

    /** 观察器的回调可能一帧来好几次（视口与内容各一次），合到下一帧量一次。 */
    function schedule(): void {
        if (frame !== null) return;
        frame = requestAnimationFrame(measure);
    }

    function disconnect(): void {
        resizeObserver?.disconnect();
        mutationObserver?.disconnect();
        resizeObserver = null;
        mutationObserver = null;
        if (frame !== null) cancelAnimationFrame(frame);
        frame = null;
    }

    function setViewport(element: unknown): void {
        const next = elementOf(element);
        if (next === viewport.value) return;
        // 视口卸载时滑块也跟着离开文档，拖动的 pointerup 再也到不了它：在这里收口，否则下次打开滑块仍是“拖动中”。
        endDrag();
        disconnect();
        viewport.value = next;
        if (next === null) return;
        measure();
        // 过滤、追加候选会改内容高度而视口尺寸不变（已经截断时），所以内容也要看：
        // 视口与它的直接子元素看尺寸，子树看增删。
        if (typeof ResizeObserver === "undefined") return;
        resizeObserver = new ResizeObserver(schedule);
        resizeObserver.observe(next);
        for (const child of Array.from(next.children)) resizeObserver.observe(child);
        let observed = new Set(next.children);
        mutationObserver = new MutationObserver(() => {
            const current = new Set(next.children);
            for (const child of observed) if (!current.has(child)) resizeObserver?.unobserve(child);
            for (const child of current) if (!observed.has(child)) resizeObserver?.observe(child);
            observed = current;
            schedule();
        });
        mutationObserver.observe(next, {childList: true, subtree: true});
    }

    function onScroll(): void {
        if (viewport.value !== null) syncThumb(viewport.value);
    }

    /**
     * 拖动滑块：指针捕获在滑块上，移动与松开都由它收，不挂窗口监听。指针位移是 `getBoundingClientRect` 的像素，
     * 换成视口的 CSS 像素再折算成滚动距离，Lab 画布缩放下滑块也跟手。
     */
    function startDrag(event: PointerEvent): void {
        const element = viewport.value;
        const target = event.currentTarget;
        if (element === null || !(target instanceof HTMLElement) || event.button !== 0) return;
        // 不让按下滑块夺走列表里的焦点，也不让菜单把它当成选中某一项。
        event.preventDefault();
        event.stopPropagation();
        drag = {pointerId: event.pointerId, target, startY: event.clientY, startScroll: element.scrollTop};
        dragging.value = true;
        target.setPointerCapture(event.pointerId);
        target.addEventListener("pointermove", onDragMove);
        target.addEventListener("pointerup", endDrag);
        target.addEventListener("pointercancel", endDrag);
    }

    function onDragMove(event: PointerEvent): void {
        const element = viewport.value;
        if (drag === null || element === null || event.pointerId !== drag.pointerId) return;
        const delta = (event.clientY - drag.startY) / rectScale(element);
        const start = {scrollTop: drag.startScroll, clientHeight: element.clientHeight, scrollHeight: element.scrollHeight};
        element.scrollTop = dragScrollTop(start, delta, {inset: TRACK_INSET});
    }

    function endDrag(): void {
        if (drag === null) return;
        const {target, pointerId} = drag;
        target.removeEventListener("pointermove", onDragMove);
        target.removeEventListener("pointerup", endDrag);
        target.removeEventListener("pointercancel", endDrag);
        if (target.hasPointerCapture(pointerId)) target.releasePointerCapture(pointerId);
        drag = null;
        dragging.value = false;
    }

    if (getCurrentInstance() !== null) {
        onBeforeUnmount(() => {
            endDrag();
            disconnect();
        });
    }

    return {
        setViewport,
        viewport,
        viewportStyle: computed(() => ({
            ...(maxHeight.value === null ? {} : {maxHeight: `${String(Math.round(maxHeight.value))}px`}),
            ...(scrollable.value ? {paddingRight: `${String(POPUP_SCROLLBAR_GUTTER)}px`} : {}),
        })),
        fadeClass: computed(() => {
            if (!scrollable.value) return "";
            if (!atTop.value && !atBottom.value) return "nb-ui-popover-scroll-fade-both";
            if (!atTop.value) return "nb-ui-popover-scroll-fade-top";
            return atBottom.value ? "" : "nb-ui-popover-scroll-fade-bottom";
        }),
        onScroll,
        scrollable,
        trackTop,
        trackHeight,
        thumbTop,
        thumbHeight,
        dragging,
        startDrag,
        reveal: (item) => revealPopupItem(viewport.value, item),
        remeasure: schedule,
    };
}
