/**
 * 一行标签的宽度接到界面上（摆法是纯计算，见 `tab-row.ts`）：量字宽与标签栏的宽度，算出每张多宽、要不要滚动，连续关闭时先冻住宽度。
 * 字宽用画布量，不等标签画出来：标题动作要在同一次渲染里知道标签按全名摆要多宽。
 */

import {computed, inject, onBeforeUnmount, onMounted, ref, shallowRef, watch} from "vue";
import type {ComputedRef, InjectionKey} from "vue";

import {holdTabRow, layoutTabRow, TAB_ROW_MAX, tabRowWants} from "./tab-row";
import type {TabRowItem, TabRowLayout} from "./tab-row";

/** 名字以外占的宽度：左右边距、关闭的一格与它前面的间隔（输出 75）。 */
const CHROME_PX = 44;
/** 图标与它后面的间隔。 */
const ICON_PX = 24;
const HINT_GAP_PX = 8;

/** 看着几个元素的大小，开始时与每次变化都回调一次；返回停止。 */
export type WatchSize = (elements: ReadonlyArray<Element>, changed: (entries?: ReadonlyArray<ResizeObserverEntry>) => void) => () => void;
/** 没有排版的环境（组件测试）从这里给尺寸变化，不给就用 `ResizeObserver`。 */
export const watchSizeKey: InjectionKey<WatchSize> = Symbol("nbook.editor/tab-row-watch-size");

export const watchSize: WatchSize = (elements, changed) => {
    if (typeof ResizeObserver !== "function") return () => undefined;
    let frame = 0;
    let latest: ReadonlyArray<ResizeObserverEntry> = [];
    const flush = (): void => {
        frame = 0;
        const batch = latest;
        latest = [];
        changed(batch);
    };
    const observer = new ResizeObserver((entries) => {
        latest = entries;
        if (typeof requestAnimationFrame !== "function") {
            flush();
            return;
        }
        if (!frame) frame = requestAnimationFrame(flush);
    });
    for (const element of elements) observer.observe(element);
    return () => {
        observer.disconnect();
        if (frame) {
            cancelAnimationFrame(frame);
            frame = 0;
        }
    };
};

export interface TabRowSource {
    readonly id: string;
    readonly title: string;
    readonly hint: string | null;
    readonly icon: boolean;
    readonly pinned: boolean;
}

export interface TabRow {
    readonly layout: ComputedRef<TabRowLayout>;
    /** 名字显示不全的标签。 */
    readonly cut: ComputedRef<ReadonlySet<string>>;
    /** 用指针点了关闭：它真的离开时冻住宽度（宿主可能要先问要不要保存）。 */
    closing(id: string): void;
    /** 指针进出标签栏。离开时重新排匀，返回这一次有没有冻着。 */
    pointer(inside: boolean): boolean;
}

export function useTabRow(options: {
    readonly root: () => HTMLElement | null;
    /** 和标签同一套字体、加粗的几个字：它变宽就是字体变了。 */
    readonly probe: () => HTMLElement | null;
    readonly tabs: () => ReadonlyArray<TabRowSource>;
    readonly active: () => string | null;
    readonly dragging: () => boolean;
    /** 全部标签按全名摆要多宽。冻着宽度与拖动途中只增不减：让出来的宽度被占走，标签会从指针下挪开。 */
    readonly wants: (width: number) => void;
}): TabRow {
    let ruler: CanvasRenderingContext2D | null | undefined;
    const widths = new Map<string, number>();
    /** 字体或字号变了就加一，量过的字宽全部作废。 */
    const fontVersion = ref(0);
    let font: {readonly family: string; readonly size: number} | null = null;

    function textWidth(text: string, weight: number, scale: number): number {
        const key = `${String(weight)} ${text}`;
        const known = widths.get(key);
        if (known !== undefined) return known;
        const probe = options.probe();
        if (font === null && probe !== null) {
            const style = getComputedStyle(probe);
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
    const items = computed((): ReadonlyArray<TabRowItem> => {
        void fontVersion.value;
        return options.tabs().map((tab) => {
            const hint = tab.hint === null || tab.hint === "" ? 0 : HINT_GAP_PX + textWidth(tab.hint, 400, 12 / 14);
            return {id: tab.id, pinned: tab.pinned, full: Math.min(TAB_ROW_MAX, textWidth(tab.title, 600, 1) + hint + CHROME_PX + (tab.icon ? ICON_PX : 0))};
        });
    });

    /** 标签栏的宽度：量到之前当作放得下。 */
    const width = ref(Number.POSITIVE_INFINITY);
    const watching = inject(watchSizeKey, watchSize);
    let stop = (): void => undefined;
    onMounted(() => {
        const refont = (): void => {
            widths.clear();
            font = null;
            fontVersion.value += 1;
        };
        refont();
        void document.fonts?.ready.then(refont);
        let probed = 0;
        stop = watching([options.root(), options.probe()].filter((element) => element !== null), (entries) => {
            const rootEl = options.root();
            const probeEl = options.probe();
            let seen: number | undefined;
            let sample: number | undefined;
            if (entries !== undefined && entries.length > 0) {
                for (const entry of entries) {
                    if (entry.target === rootEl) seen = entry.contentBoxSize?.[0]?.inlineSize ?? entry.contentRect.width;
                    else if (entry.target === probeEl) sample = entry.borderBoxSize?.[0]?.inlineSize ?? entry.contentRect.width;
                }
            } else {
                // 测试替身（watchSizeKey）不传 entries 时退回直接读取。
                seen = rootEl?.clientWidth ?? 0;
                sample = probeEl?.getBoundingClientRect().width ?? 0;
            }
            if (seen !== undefined && seen > 0) width.value = seen;
            // 换主题、换界面字体时没有事件：量尺里那几个加粗的字变宽了，就是字体变了。
            if (sample !== undefined) {
                if (probed !== 0 && sample !== probed) refont();
                probed = sample;
            }
        });
    });
    onBeforeUnmount(() => stop());

    const hold = shallowRef<TabRowLayout | null>(null);
    const settled = computed(() => layoutTabRow({items: items.value, active: options.active(), width: width.value}));
    const layout = computed(() => hold.value ?? settled.value);

    let inside = false;
    let closing: string | null = null;
    // `pre`：这时 `layout` 已经按新的一批算，要冻的是关掉之前的那份，所以每次变化后记下来。
    let last: {readonly items: ReadonlyArray<TabRowItem>; readonly layout: TabRowLayout} = {items: items.value, layout: layout.value};
    watch(items, (now, before) => {
        const ids = new Set(now.map((item) => item.id));
        const known = new Set(before.map((item) => item.id));
        const gone = before.filter((item) => !ids.has(item.id));
        const same = gone.length === 0 && now.length === before.length;
        if (gone.length === 1 && gone[0]?.id === closing && inside && now.every((item) => known.has(item.id))) hold.value = holdTabRow(last.layout, before, closing);
        else if (!same) hold.value = null;
        if (gone.some((item) => item.id === closing)) closing = null;
    }, {flush: "pre"});
    watch([items, layout], ([shown, drawn]) => {
        last = {items: shown, layout: drawn};
    }, {flush: "post"});

    let wanted = 0;
    watch(() => ({full: tabRowWants(items.value), steady: hold.value !== null || options.dragging()}), ({full, steady}) => {
        if (full === wanted || (steady && full < wanted)) return;
        wanted = full;
        options.wants(full);
    }, {immediate: true, flush: "pre"});

    return {
        layout,
        cut: computed(() => new Set(items.value.filter((item) => (layout.value.widths.get(item.id) ?? item.full) < item.full).map((item) => item.id))),
        closing: (id) => {
            closing = id;
        },
        pointer: (now) => {
            inside = now;
            const held = hold.value !== null;
            if (!now) {
                hold.value = null;
                closing = null;
            }
            return held;
        },
    };
}
