import {nextTick, watch} from "vue";
import type {WatchSource} from "vue";

/**
 * 要用脚本起头的几段动效（设计语言“七、动效”的“状态切换总表”）：选中块从旧位置滑到新位置，悬停块跟着鼠标走，同一块地方换
 * 上来的内容淡入。CSS 过渡单独做不了它们：选中块在新旧两个元素上，悬停块要先量出那一项在哪，换上来的内容没有“上一个值”。
 * 时长与缓动仍读令牌，组件不写数值。
 *
 * 都能从半路接上：再次触发时从此刻画着的样子出发，不先跳到终点，也不从头闪一遍。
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

export interface HoverSlideOptions {
    /**
     * 装着这一组项的元素（template ref 的 getter，换了元素会重新接）。它要自己定位（`position: relative`）并 `isolation: isolate`：
     * 悬停块按它摆位置，画在这一组里最底下。
     */
    readonly group: () => HTMLElement | null;
    /** 悬停块：`<span class="nb-ui-hover-slide" aria-hidden="true">`，直接放在 `group` 里，一组一块。 */
    readonly block: () => HTMLElement | null;
    /** 哪些是项，CSS 选择器。 */
    readonly items: string;
}

/** 选中的项：选中块已经垫在它下面，悬停块让位，不叠两层底。 */
const SELECTED_ITEM = "[aria-current]:not([aria-current='false']), [aria-selected='true'], [aria-checked='true']";

/** `item` 相对 `group` 的位置。逐级累加 `offset*`，不用 `getBoundingClientRect`：窗口正缩放着打开时后者量到的是缩过的。 */
function offsetIn(group: HTMLElement, item: HTMLElement): {readonly left: number; readonly top: number} {
    let left = 0;
    let top = 0;
    for (let node: HTMLElement | null = item; node !== null && node !== group; node = node.offsetParent as HTMLElement | null) {
        left += node.offsetLeft;
        top += node.offsetTop;
    }
    return {left, top};
}

/**
 * 悬停块跟着鼠标在一组导航项之间滑（设计语言“状态切换总表”的“悬停项变化”）。在持有这一组的组件的 `setup` 里调用；项自己不再写悬停
 * 底色。只用在项数少、位置固定的导航，文件树、长列表与菜单不用。
 *
 * 刚进来时直接出现在那一项，停在两项之间的缝里不收，离开整组原地淡出。滑动是 CSS 过渡（样式在 `.nb-ui-hover-slide`），所以中途改去
 * 别的项会从半路接着滑，减弱动效时 `--motion-move` 是 0、直接到位。只认鼠标：触屏点一下之后没有“离开”，块会留在那里。
 */
export function useHoverSlide(options: HoverSlideOptions): void {
    let shown = false;
    const hide = (): void => {
        shown = false;
        options.block()?.removeAttribute("data-on");
    };
    const place = (group: HTMLElement, block: HTMLElement, item: HTMLElement): void => {
        const {left, top} = offsetIn(group, item);
        if (!shown) block.style.transition = "none";
        block.style.width = `${String(item.offsetWidth)}px`;
        block.style.height = `${String(item.offsetHeight)}px`;
        block.style.transform = `translate(${String(left)}px, ${String(top)}px)`;
        if (!shown) {
            // 读一次排版，让上面的位置在没有过渡时落定；不读的话浏览器会把两次改动合成一次，仍从上回的位置滑过来。
            void block.offsetWidth;
            block.style.transition = "";
        }
        shown = true;
        block.toggleAttribute("data-on", !item.matches(SELECTED_ITEM));
    };
    const onMove = (event: PointerEvent): void => {
        const group = options.group();
        const block = options.block();
        if (group === null || block === null || event.pointerType !== "mouse" || !(event.target instanceof Element)) return;
        const item = event.target.closest<HTMLElement>(options.items);
        if (item !== null && group.contains(item)) {
            place(group, block, item);
            return;
        }
        if (!shown) return;
        const rects = [...group.querySelectorAll<HTMLElement>(options.items)].map((element) => element.getBoundingClientRect());
        const inside = event.clientX >= Math.min(...rects.map((rect) => rect.left)) && event.clientX <= Math.max(...rects.map((rect) => rect.right))
            && event.clientY >= Math.min(...rects.map((rect) => rect.top)) && event.clientY <= Math.max(...rects.map((rect) => rect.bottom));
        if (!inside) hide();
    };
    // 点了之后鼠标没动，那一项却成了选中项：等这一轮刷新做完再让位。
    const onClick = (event: MouseEvent): void => {
        const item = event.target instanceof Element ? event.target.closest(options.items) : null;
        void nextTick(() => {
            if (shown && item?.matches(SELECTED_ITEM) === true) options.block()?.removeAttribute("data-on");
        });
    };
    watch(options.group, (group, _previous, onCleanup) => {
        shown = false;
        if (group === null) return;
        group.addEventListener("pointermove", onMove);
        group.addEventListener("pointerleave", hide);
        group.addEventListener("click", onClick);
        onCleanup(() => {
            group.removeEventListener("pointermove", onMove);
            group.removeEventListener("pointerleave", hide);
            group.removeEventListener("click", onClick);
        });
    }, {immediate: true, flush: "post"});
}
