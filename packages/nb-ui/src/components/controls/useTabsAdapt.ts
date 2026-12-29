/**
 * 标签条的宽度适配（`overflow="adapt"`，Tabs.md）：按测量层的实测宽度与标签带的可用宽度求这一档。`Tabs` 与 nb-workbench-layout 的 `TabStrip` 共用。
 *
 * 测量层要给三种标记：`data-measure-tab`（完整标题的每个标签，与 `items` 同序）、`data-measure-icon`（只留图标的标签）、`data-measure-more`（“更多”）。
 */
import {nextTick, onBeforeUnmount, onMounted, shallowRef, watch} from "vue";
import type {Ref, ShallowRef} from "vue";

import {adaptTabs} from "./tabs-adapt";
import type {TabsAdaptState} from "./tabs-adapt";

export interface TabsAdaptOptions {
    enabled(): boolean;
    items(): ReadonlyArray<{readonly value: string; readonly hasIcon: boolean}>;
    selected(): string;
    maxItemWidth(): number;
    /** 放宽一档要多出来的余量，同 tabs-adapt.ts 的 `hysteresis`。 */
    hysteresis?(): number | undefined;
    /** 测量层要重新渲染的东西（标签、“更多”的文字、尺寸）：变了之后等它渲染完再量。 */
    remeasureOn(): unknown;
    /** 整条全摆开要多宽：根按它申明宽度，收起之后宽度才不会跟着内容缩、再也放不开。 */
    onNatural?(width: number): void;
    readonly root: Readonly<Ref<HTMLElement | null>>;
    readonly layer: Readonly<Ref<HTMLElement | null>>;
    readonly list: Readonly<Ref<HTMLElement | null>>;
}

export function useTabsAdapt(options: TabsAdaptOptions): Readonly<ShallowRef<TabsAdaptState>> {
    const adapt = shallowRef<TabsAdaptState>({level: 0, hidden: new Set()});

    /** 量不到（还没挂上、不可见）时保持原状。优先采用 `ResizeObserver` 给出的根宽，减少同步 `clientWidth` 读取。 */
    function measure(observedRootWidth?: number): void {
        const root = options.root.value;
        const layer = options.layer.value;
        const list = options.list.value;
        if (!options.enabled() || root === null || layer === null || list === null) return;
        const items = options.items();
        const natural = Array.from(layer.querySelectorAll<HTMLElement>("[data-measure-tab]"), (element) => {
            const style = getComputedStyle(element);
            return element.getBoundingClientRect().width + (Number.parseFloat(style.marginLeft) || 0) + (Number.parseFloat(style.marginRight) || 0);
        });
        if (natural.length !== items.length) return;
        const gap = Number.parseFloat(getComputedStyle(list).columnGap) || 0;
        options.onNatural?.(Math.ceil(natural.reduce((sum, width) => sum + width, 0) + gap * Math.max(0, natural.length - 1)));
        const available = observedRootWidth !== undefined && observedRootWidth > 0 ? observedRootWidth : root.clientWidth;
        if (available <= 0) return;
        adapt.value = adaptTabs({
            items,
            natural,
            iconOnly: layer.querySelector<HTMLElement>("[data-measure-icon]")?.getBoundingClientRect().width ?? 0,
            more: layer.querySelector<HTMLElement>("[data-measure-more]")?.getBoundingClientRect().width ?? 0,
            gap,
            available,
            maxItemWidth: options.maxItemWidth(),
            hysteresis: options.hysteresis?.(),
            selected: options.selected(),
        }, adapt.value);
    }

    let observer: ResizeObserver | null = null;
    let resizeFrame = 0;
    let pendingWidth: number | undefined;
    function cancelFrame(): void {
        if (resizeFrame) {
            cancelAnimationFrame(resizeFrame);
            resizeFrame = 0;
        }
        pendingWidth = undefined;
    }
    onMounted(() => {
        if (typeof ResizeObserver === "function") {
            observer = new ResizeObserver((entries) => {
                for (const entry of entries) {
                    if (entry.target === options.root.value) pendingWidth = Math.round(entry.contentRect.width);
                }
                if (typeof requestAnimationFrame !== "function") {
                    const width = pendingWidth;
                    pendingWidth = undefined;
                    measure(width);
                    return;
                }
                if (!resizeFrame) {
                    resizeFrame = requestAnimationFrame(() => {
                        resizeFrame = 0;
                        const width = pendingWidth;
                        pendingWidth = undefined;
                        measure(width);
                    });
                }
            });
        }
        watch([options.root, options.layer], ([root, layer], _previous, onCleanup) => {
            if (observer === null || root === null || layer === null) return;
            observer.observe(root);
            observer.observe(layer);
            onCleanup(() => {
                observer?.disconnect();
                cancelFrame();
            });
            measure();
        }, {immediate: true});
    });
    onBeforeUnmount(() => {
        observer?.disconnect();
        cancelFrame();
    });
    // 选中项变了：在渲染之前重排（被收起来的那个要换出来），键盘移动后的焦点才能落到它上面。
    watch(options.selected, () => measure());
    watch(options.remeasureOn, () => void nextTick(measure));
    return adapt;
}
