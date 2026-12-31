/**
 * “本章剧情”里要用脚本量尺寸的几段动效；其余的写在 `chapter-plot.css` 与 nb-ui 的公用类里。时长与缓动读令牌，减弱动效时位移那一档是 0，
 * 高度直接到位。
 */
import {nextTick, watch} from "vue";
import type {WatchSource} from "vue";

import {layoutEase, motionMs} from "@notnotype/nb-ui/composables";

/**
 * 换了一份内容（`cp-swap`）、高矮不一样时，外面的卡从原来的高走到新的高，不一下跳过去。`source` 变了才量，平时高度由内容撑。
 *
 * `inner` 是卡里装着这份内容的那一层，它下面的边距从差的那一截走到 0，卡的高跟着变；不直接写死卡的终点高：走着的时候里面可能又长一截
 * （晚到的小片），写死的话末尾会切掉一行再跳一下。走到一半又换时从此刻的高接着走。在组件的 `setup` 里调用。
 */
export function useHeightFollow(source: WatchSource<unknown>, inner: () => HTMLElement | null): void {
    let running: readonly Animation[] = [];
    watch(source, () => {
        // `pre` 时 DOM 还是旧的；正走着时把没走完的那一截也算上。
        const old = inner();
        const from = old === null || old.offsetHeight === 0 ? null : old.offsetHeight + (Number.parseFloat(getComputedStyle(old).marginBottom) || 0);
        void nextTick(() => {
            const element = inner();
            for (const animation of running) animation.cancel();
            running = [];
            if (element === null || from === null || element.offsetHeight === 0 || typeof element.animate !== "function") return;
            const gap = from - element.offsetHeight;
            const timing = {duration: motionMs(element, "--motion-move"), easing: layoutEase(element)};
            if (Math.abs(gap) < 1 || timing.duration <= 0) return;
            const clip = element.parentElement?.animate([{overflow: "clip"}, {overflow: "clip"}], timing);
            running = [element.animate([{marginBottom: `${String(gap)}px`}, {marginBottom: "0px"}], timing), ...(clip === undefined ? [] : [clip])];
        });
    }, {flush: "pre"});
}

/**
 * 一行里换了几个字（`cp-swap`）、长短不一样时，后面跟着的东西滑过去，不先跳到新的位置压住还没淡完的旧字。`box` 是装这几个字的格子，走着的
 * 时候按格子的宽裁：旧字被收掉的那一头和后面的东西一起走。在组件的 `setup` 里调用。
 */
export function useWidthFollow(source: WatchSource<unknown>, box: () => HTMLElement | null): void {
    let running: Animation[] = [];
    watch(source, () => {
        // `pre` 时还是旧字的宽；正走着时就是此刻的宽。
        const before = box();
        const from = before?.getBoundingClientRect().width ?? 0;
        const widths = new Map(Array.from(before?.children ?? [], (child) => [child, child.getBoundingClientRect().width]));
        void nextTick(() => {
            for (const animation of running) animation.cancel();
            running = [];
            const element = box();
            if (element === null || from === 0 || typeof element.animate !== "function") return;
            const to = element.getBoundingClientRect().width;
            const timing = {duration: motionMs(element, "--motion-move"), easing: layoutEase(element)};
            if (to === 0 || Math.abs(from - to) < 1 || timing.duration <= 0) return;
            // 里面的字不跟着变窄，否则走动途中会先显示成省略号、到头才跳成全名：旧的守住换之前的宽，新的一开始就是换完的宽。
            for (const child of element.children) {
                const minWidth = `${String(widths.get(child) ?? child.getBoundingClientRect().width)}px`;
                running.push(child.animate([{minWidth}, {minWidth}], timing));
            }
            running.push(element.animate([{width: `${String(from)}px`, overflowX: "clip"}, {width: `${String(to)}px`, overflowX: "clip"}], timing));
        });
    }, {flush: "pre"});
}

const rows = new WeakMap<Element, Animation>();
const FLAT = {height: "0px", paddingBlock: "0px", marginBlock: "0px", opacity: 0, overflow: "clip"} as const;

function look(element: Element): Keyframe {
    const style = getComputedStyle(element);
    return {height: `${String((element as HTMLElement).offsetHeight)}px`, paddingBlock: `${style.paddingTop} ${style.paddingBottom}`, marginBlock: `${style.marginTop} ${style.marginBottom}`, opacity: style.opacity, overflow: "clip"};
}
function play(element: Element, frames: Keyframe[], done: () => void): void {
    const duration = motionMs(element, "--motion-move");
    if (typeof element.animate !== "function" || duration <= 0) {
        done();
        return;
    }
    // 收到底以后还要等 Vue 拿掉元素，`forwards` 让它不弹回原来的高。
    const animation = element.animate(frames, {duration, easing: layoutEase(element), fill: "forwards"});
    rows.set(element, animation);
    animation.onfinish = () => {
        rows.delete(element);
        done();
        if (frames[1] !== FLAT) animation.cancel();
    };
}

/**
 * 列表里一行的来去：`<TransitionGroup :css="false" v-bind="ROW_MOTION">`。来的从零高长出来，走的收到零高，下面的行跟着让开或补上；
 * 只换了次序的行由 `move-class` 滑过去。走到一半又回来（撤回）时 Vue 换的是新元素，旧的那个继续收完。
 */
export const ROW_MOTION = {
    onEnter: (element: Element, done: () => void): void => play(element, [FLAT, look(element)], done),
    onLeave: (element: Element, done: () => void): void => {
        const from = look(element);
        rows.get(element)?.cancel();
        play(element, [from, FLAT], done);
    },
} as const;
