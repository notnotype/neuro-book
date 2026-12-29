/**
 * 仅在拖动排序进行中启用的轻量 FLIP 换位动画：
 * 替代 Vue 内置 `<TransitionGroup>`（其每次渲染与更新无论是否拖动都会全量调用 `getBoundingClientRect` 与 `getComputedStyle`），
 * 非拖动期零 DOM 测量、零样式写入，子元素也不因切换容器而重建。
 */
import {nextTick, onBeforeUnmount, watch, type Ref} from "vue";

export interface DragFlipOptions {
    /** 包裹可重排子元素的容器。 */
    readonly container: Readonly<Ref<HTMLElement | null>>;
    /** 当前按顺序排列的子项 key 列表。 */
    readonly keys: () => ReadonlyArray<string>;
    /** 是否处于拖动排序期；为 false 时跳过全部测量。 */
    readonly active: () => boolean;
    /** 正在被手势托举/占位的 key（它自己跟手，不做 FLIP 补位）。 */
    readonly excludeKey?: () => string | null;
    /** 补位过渡期间加在移动子元素上的类名（负责 `transition: transform ...`）。 */
    readonly moveClass: string;
}

const MOVE_CB = Symbol("nb-drag-flip-cb");

type FlipElement = HTMLElement & {[MOVE_CB]?: (event?: TransitionEvent) => void};

export function useDragFlip(options: DragFlipOptions): void {
    let pendingCleanup: Array<() => void> = [];

    function clearPending(): void {
        for (const fn of pendingCleanup.splice(0)) fn();
    }

    function childElements(): Map<string, FlipElement> {
        const container = options.container.value;
        const map = new Map<string, FlipElement>();
        if (container === null) return map;
        for (const node of Array.from(container.children)) {
            if (!(node instanceof HTMLElement)) continue;
            const key = node.dataset.flipKey;
            if (key !== undefined) map.set(key, node as FlipElement);
        }
        return map;
    }

    function finishElement(el: FlipElement): void {
        const cb = el[MOVE_CB];
        if (cb !== undefined) {
            el.removeEventListener("transitionend", cb);
            el[MOVE_CB] = undefined;
        }
        el.classList.remove(options.moveClass);
        el.style.transform = "";
        el.style.transitionDuration = "";
    }

    watch(
        () => options.keys().join("\u0000"),
        () => {
            if (!options.active()) {
                clearPending();
                return;
            }
            const beforeEls = childElements();
            if (beforeEls.size === 0) return;

            const excluded = options.excludeKey?.() ?? null;
            const before = new Map<string, {readonly left: number; readonly top: number}>();
            for (const [key, el] of beforeEls) {
                if (key === excluded) continue;
                finishElement(el);
                const rect = el.getBoundingClientRect();
                before.set(key, {left: rect.left, top: rect.top});
            }

            void nextTick(() => {
                if (!options.active()) return;
                const afterEls = childElements();
                const moved: Array<{readonly el: FlipElement; readonly dx: number; readonly dy: number}> = [];
                const nowExcluded = options.excludeKey?.() ?? null;
                for (const [key, el] of afterEls) {
                    if (key === nowExcluded) continue;
                    const old = before.get(key);
                    if (old === undefined) continue;
                    const rect = el.getBoundingClientRect();
                    const dx = old.left - rect.left;
                    const dy = old.top - rect.top;
                    if (Math.abs(dx) >= 0.5 || Math.abs(dy) >= 0.5) moved.push({el, dx, dy});
                }
                if (moved.length === 0) return;

                for (const {el, dx, dy} of moved) {
                    el.style.transform = `translate(${String(dx)}px, ${String(dy)}px)`;
                    el.style.transitionDuration = "0s";
                }
                // 提交起点帧，使后续清空 transform 触发过渡。
                const anchor = options.container.value?.parentElement ?? options.container.value;
                void anchor?.offsetHeight;

                for (const {el} of moved) {
                    el.classList.add(options.moveClass);
                    el.style.transform = "";
                    el.style.transitionDuration = "";
                    const onEnd = (event?: TransitionEvent): void => {
                        if (event !== undefined && (event.target !== el || !event.propertyName.endsWith("transform"))) return;
                        finishElement(el);
                    };
                    el[MOVE_CB] = onEnd;
                    el.addEventListener("transitionend", onEnd);
                    pendingCleanup.push(() => finishElement(el));
                }
            });
        },
        {flush: "pre"},
    );

    onBeforeUnmount(clearPending);
}
