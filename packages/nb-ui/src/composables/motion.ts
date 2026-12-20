import {nextTick, watch} from "vue";
import type {WatchSource} from "vue";

/**
 * 两段要用脚本起头的动效（设计语言“七、动效”的“状态切换总表”）：选中块从旧位置滑到新位置，同一块地方换上来的内容淡入。
 * CSS 过渡做不了它们：选中块在新旧两个元素上，换上来的内容没有“上一个值”。时长与缓动仍读令牌，组件不写数值。
 *
 * 两段都能从半路接上：再次触发时从此刻画着的样子出发，不先跳到终点，也不从头闪一遍。
 */

export type MotionToken = "--motion-fast" | "--motion-base" | "--motion-move";

/** 令牌在 `element` 上的毫秒数；没有样式的环境、解析不出时是 0，动画随之不放。减弱动效时 `--motion-move` 是 0。 */
export function motionMs(element: Element, name: MotionToken): number {
    const value = getComputedStyle(element).getPropertyValue(name).trim();
    const parsed = Number.parseFloat(value);
    if (!Number.isFinite(parsed)) return 0;
    return value.endsWith("ms") ? parsed : parsed * 1000;
}

/** `--ease-layout` 在 `element` 上的值，交给 Web Animations；没有样式的环境是 `linear`。 */
export function layoutEase(element: Element): string {
    const value = getComputedStyle(element).getPropertyValue("--ease-layout").trim();
    return value === "" ? "linear" : value;
}

/** 内容换上来时缺省的位移（像素），与 `.nb-ui-switch-*` 同一个量。 */
const CONTENT_SHIFT_PX = 6;

const entering = new WeakMap<HTMLElement, ReadonlyArray<Animation>>();

/**
 * 同一块地方换了内容之后调用（DOM 已经是新内容）：淡入，给了方向时另从那一侧挪进来。旧内容立刻让位、不留退场，
 * 所以没有两份内容叠着，也不用等；给内容重、或实例要留着的地方用（编辑区、设置分区），别处用 `nb-ui-switch`。
 *
 * `from` 是新内容从哪一侧来：`x` 为正从右、`y` 为正从下，0 或不写不挪；`distance` 是挪多远，整张纸换上来时给大一些。
 * 挪的只是画面，滚动位置不变。减弱动效下 `--motion-move` 为 0，只剩淡入。
 */
export function playContentEnter(element: HTMLElement, from: {readonly x?: -1 | 0 | 1; readonly y?: -1 | 0 | 1; readonly distance?: number} = {}): void {
    if (typeof element.animate !== "function") return;
    const fade = motionMs(element, "--motion-base");
    const move = motionMs(element, "--motion-move");
    const easing = layoutEase(element);
    const running = entering.get(element) ?? [];
    // 连着换时从此刻的透明度接着走：每次都从 0 起会一下一下地闪。
    const opacity = running.some((animation) => animation.playState === "running") ? getComputedStyle(element).opacity : "0";
    for (const animation of running) animation.cancel();
    const started: Animation[] = [];
    if (fade > 0) started.push(element.animate([{opacity}, {opacity: 1}], {duration: fade, easing}));
    const distance = from.distance ?? CONTENT_SHIFT_PX;
    const x = (from.x ?? 0) * distance;
    const y = (from.y ?? 0) * distance;
    if (move > 0 && (x !== 0 || y !== 0)) started.push(element.animate([{transform: `translate(${String(x)}px, ${String(y)}px)`}, {transform: "none"}], {duration: move, easing}));
    entering.set(element, started);
}

export interface ActiveSlideOptions {
    /** 选中的是哪一项；变了才滑。 */
    readonly active: WatchSource<string | null>;
    /**
     * 此刻画着的选中块：只有底色或下划线、没有文字，绝对定位在选中项里面。没有选中项时是 null，那一次直接出现、不滑。
     * 换项前后各读一次：先读到旧项里的那块，再读到新项里的。
     */
    readonly marker: () => HTMLElement | null;
    /** 这一次不滑（例如正在拖动换位）；缺省都滑。 */
    readonly skip?: () => boolean;
    /** 两块不在同一行时不滑：折行的标签条里斜着飞过去会扫过别的行。 */
    readonly sameRow?: boolean;
}

/** 两块的顶边差不到这么多算同一行：选中项的高度可能差一像素以内的取整。 */
const SAME_ROW_PX = 2;

/**
 * 选中块滑到新的一项（`--motion-move`、`--ease-layout`）。块平时由样式摆在选中项里，跟着它滚动、缩放、换位，
 * 这里只在换项那一次从旧位置起滑，静止时不留内联样式。滑到一半又换了一项时从半路接着滑。
 *
 * 在持有这些项的组件的 `setup` 里调用。换项前后的两次测量都在同一轮刷新里：`pre` 时 DOM 还是旧的，量到的是旧块此刻画着的位置
 * （含滑到半路的位移）；起滑等整轮刷新做完，不用 `onUpdated`：选中项画在别的组件的插槽里时，本组件自己并不更新；也要排在
 * `TransitionGroup` 摆好换位的起点之后，量到的才是新项此刻画着的位置。
 */
export function useActiveSlide(options: ActiveSlideOptions): void {
    let from: DOMRect | null = null;
    let pending = false;
    let sliding: Animation | null = null;
    const play = (): void => {
        pending = false;
        const start = from;
        from = null;
        const marker = options.marker();
        sliding?.cancel();
        sliding = null;
        if (marker === null || start === null || start.width === 0 || options.skip?.() === true || typeof marker.animate !== "function") return;
        const duration = motionMs(marker, "--motion-move");
        if (duration <= 0) return;
        const end = marker.getBoundingClientRect();
        if (options.sameRow === true && Math.abs(start.top - end.top) > SAME_ROW_PX) return;
        sliding = marker.animate([
            {transform: `translate(${String(start.left - end.left)}px, ${String(start.top - end.top)}px)`, width: `${String(start.width)}px`},
            {transform: "none", width: `${String(end.width)}px`},
        ], {duration, easing: layoutEase(marker)});
    };
    watch(options.active, () => {
        // 同一轮里变了两次：DOM 没画过中间那一项，起点仍是第一次量到的。
        if (pending) return;
        pending = true;
        from = options.marker()?.getBoundingClientRect() ?? null;
        void nextTick(play);
    }, {flush: "pre"});
}
