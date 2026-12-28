/**
 * 工作台入口条（侧轨与底部面板入口条）拖动排序期间专用的轻量 FLIP 换位过渡。
 *
 * 为什么不用 Vue 内置 `<TransitionGroup>`：它在每次渲染与更新时都会无条件遍历全部子项调用
 * `getBoundingClientRect()` 和 `getComputedStyle()`，在切场景、切模式与面板开关时造成显著的强制同步排版开销。
 * 改为仅在拖动占位（`active() === true`）且条目次序变动时才测量，平时零开销且子按钮永不重建。
 */
import {nextTick, onBeforeUnmount, watch} from "vue";
import type {Ref} from "vue";

export interface EntryDragFlipOptions {
    readonly container: Readonly<Ref<HTMLElement | null>>;
    readonly keys: () => ReadonlyArray<string>;
    readonly active: () => boolean;
    readonly excludeKey: () => string | null;
    readonly moveClass: string;
}

const FLIP_END = Symbol("workbench-drag-flip-end");
type FlipNode = HTMLElement & {[FLIP_END]?: (event?: TransitionEvent) => void};

export function useEntryDragFlip(options: EntryDragFlipOptions): void {
    const cleanups: Array<() => void> = [];

    function resetAll(): void {
        for (const fn of cleanups.splice(0)) fn();
    }

    function readNodes(): Map<string, FlipNode> {
        const host = options.container.value;
        const map = new Map<string, FlipNode>();
        if (host === null) return map;
        for (const child of Array.from(host.children)) {
            if (!(child instanceof HTMLElement)) continue;
            const key = child.dataset.flipKey;
            if (key !== undefined) map.set(key, child as FlipNode);
        }
        return map;
    }

    function finishNode(el: FlipNode): void {
        const listener = el[FLIP_END];
        if (listener !== undefined) {
            el.removeEventListener("transitionend", listener);
            el[FLIP_END] = undefined;
        }
        el.classList.remove(options.moveClass);
        el.style.transform = "";
        el.style.transitionDuration = "";
    }

    watch(
        () => options.keys().join("\u0000"),
        () => {
            if (!options.active()) {
                resetAll();
                return;
            }
            const beforeNodes = readNodes();
            if (beforeNodes.size === 0) return;

            const skipped = options.excludeKey();
            const before = new Map<string, {readonly left: number; readonly top: number}>();
            for (const [key, el] of beforeNodes) {
                if (key === skipped) continue;
                finishNode(el);
                const rect = el.getBoundingClientRect();
                before.set(key, {left: rect.left, top: rect.top});
            }

            void nextTick(() => {
                if (!options.active()) return;
                const afterNodes = readNodes();
                const currentSkipped = options.excludeKey();
                const shifted: Array<{readonly el: FlipNode; readonly dx: number; readonly dy: number}> = [];
                for (const [key, el] of afterNodes) {
                    if (key === currentSkipped) continue;
                    const prev = before.get(key);
                    if (prev === undefined) continue;
                    const rect = el.getBoundingClientRect();
                    const dx = prev.left - rect.left;
                    const dy = prev.top - rect.top;
                    if (Math.abs(dx) >= 0.5 || Math.abs(dy) >= 0.5) shifted.push({el, dx, dy});
                }
                if (shifted.length === 0) return;

                for (const {el, dx, dy} of shifted) {
                    el.style.transform = `translate(${String(dx)}px, ${String(dy)}px)`;
                    el.style.transitionDuration = "0s";
                }
                const anchor = options.container.value?.parentElement ?? options.container.value;
                void anchor?.offsetHeight;

                for (const {el} of shifted) {
                    el.classList.add(options.moveClass);
                    el.style.transform = "";
                    el.style.transitionDuration = "";
                    const onEnd = (event?: TransitionEvent): void => {
                        if (event !== undefined && (event.target !== el || !event.propertyName.endsWith("transform"))) return;
                        finishNode(el);
                    };
                    el[FLIP_END] = onEnd;
                    el.addEventListener("transitionend", onEnd);
                    cleanups.push(() => finishNode(el));
                }
            });
        },
        {flush: "pre"},
    );

    onBeforeUnmount(resetAll);
}
