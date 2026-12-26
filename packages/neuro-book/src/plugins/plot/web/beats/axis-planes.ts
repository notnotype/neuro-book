/**
 * 跟着章列横移的那几层（docs/specs/plot/chapter-arrange.md 输出 27、28）：节奏带的格子，跨章伏笔的刻度、珠子与线。
 *
 * 平移量直接写成每一层自己的 `transform`，不经祖先上的自定义属性：自定义属性会继承，每滚一帧浏览器要把底下几百个元素的样式全部
 * 重算一遍。也不进模板，横滚因此不引起组件重画。监听是同步的：画布在滚动事件里改了横滚量，这里当场写上，与章列在同一帧。
 */

import {watch} from "vue";
import type {ObjectDirective} from "vue";

/** `offset` 给出平移的像素；null 是不跟着走（全书压缩）。返回的指令挂在每一个平移层上，元素上不能再绑 `transform`。 */
export function useAxisPlanes(offset: () => number | null): ObjectDirective<HTMLElement> {
    const planes = new Set<HTMLElement>();
    const place = (plane: HTMLElement): void => {
        const x = offset();
        plane.style.transform = x === null ? "" : `translate3d(${String(x)}px, 0, 0)`;
    };
    watch(offset, () => planes.forEach(place), {flush: "sync"});
    return {
        beforeMount: (plane) => {
            planes.add(plane);
            place(plane);
        },
        unmounted: (plane) => {
            planes.delete(plane);
        },
    };
}
