/**
 * 长章里只有视口附近的标记画得精细（docs/specs/workbench/prose-marks.md 的实现合同）。
 *
 * 三万字的一章有几千处标记，全画精细时元素多出一倍，浏览器每滚一帧都要把它们过一遍；边滚边换也一样贵，每段都要重建。所以整章始终挂着
 * 省元素的一份，滚动停下来才把附近几屏换成精细的；一下跳到远处时当场换。两份占的位置一样，换的时候字不动。
 *
 * 这里只管量范围，存在哪里、怎么换由 `paint.ts` 定。
 */

import type {EditorView} from "@tiptap/pm/view";

import {systemClock} from "@notnotype/nb-runtime/lifecycle";

/** 文档位置，两头都在段落外面。 */
export interface PaintRange {
    readonly from: number;
    readonly to: number;
}

/** 都以窗口高为一屏。正文不到 `WHOLE` 屏时整篇都精细：省不出多少，不值得换来换去。 */
const WHOLE = 8;
/** 看得见的前后各多画这么多屏：慢慢读的时候总在精细的里面。 */
const AHEAD = 1;
/** 滚动停了这么久才换：滚轮一格一格转时，两格之间常隔一两百毫秒，那还不算停。 */
const REST_MS = 300;

/** 盯着滚动与尺寸，范围该换时交给 `change`；`null` 是整篇。 */
export function trackPaintRange(view: EditorView, current: () => PaintRange | null, change: (range: PaintRange | null) => void): () => void {
    const {dom} = view;
    const page = dom.ownerDocument;
    const screen = (): number => page.defaultView?.innerHeight ?? 0;
    let cancelRest: (() => void) | null = null;
    /** 上一次量或滚动时正文的顶边，看这一下跳了多远。 */
    let top: number | null = null;

    /** 正文从上到下的块里，第一个底边不在 `y` 上面的；都在上面时是最后一个。 */
    const blockAt = (y: number): Element | null => {
        const {children} = dom;
        let [low, high] = [0, children.length - 1];
        while (low < high) {
            const middle = (low + high) >> 1;
            if (children[middle]!.getBoundingClientRect().bottom < y) low = middle + 1;
            else high = middle;
        }
        return children[low] ?? null;
    };
    const around = (screens: number): PaintRange | null => {
        const [first, last] = [blockAt(-screens * screen()), blockAt((1 + screens) * screen())];
        if (first === null || last === null) return null;
        const {doc} = view.state;
        const [start, end] = [doc.resolve(view.posAtDOM(first, 0)), doc.resolve(view.posAtDOM(last, 0))];
        return {from: start.depth === 0 ? start.pos : start.before(1), to: end.depth === 0 ? end.pos : end.after(1)};
    };
    const measure = (): void => {
        cancelRest?.();
        cancelRest = null;
        if (view.isDestroyed) return;
        const box = dom.getBoundingClientRect();
        const {height} = box;
        // 藏着时量不出来，露出来时尺寸会变，那时再量。用输入法选字时不碰正文的元素，选完以后再滚动或变高时换。
        if (height === 0 || view.composing) return;
        top = box.top;
        const known = current();
        if (height <= WHOLE * screen()) {
            if (known !== null) change(null);
            return;
        }
        // 剩半屏以内才换，免得每停一次都换。
        const needed = around(AHEAD / 2);
        if (needed === null || (known !== null && known.from <= needed.from && needed.to <= known.to)) return;
        change(around(AHEAD));
    };
    const rest = (): void => {
        cancelRest?.();
        cancelRest = systemClock.schedule(measure, REST_MS);
    };
    const scrolled = ({target}: Event): void => {
        if (!(target instanceof Node) || !target.contains(dom)) return;
        const before = top;
        ({top} = dom.getBoundingClientRect());
        // `scroll` 在这一帧画出来之前到，当场换掉就看不见换的过程。
        if (before !== null && Math.abs(top - before) > screen()) measure();
        else rest();
    };

    page.addEventListener("scroll", scrolled, {capture: true, passive: true});
    page.defaultView?.addEventListener("resize", rest);
    // 头一次量、换了正文、改了栏宽都从这里来；打字也会变高，等停手再说。
    const sizes = new ResizeObserver(() => (current() === null ? measure() : rest()));
    sizes.observe(dom);
    return () => {
        cancelRest?.();
        page.removeEventListener("scroll", scrolled, {capture: true});
        page.defaultView?.removeEventListener("resize", rest);
        sizes.disconnect();
    };
}
