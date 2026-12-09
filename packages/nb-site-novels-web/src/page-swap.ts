/**
 * 换页后的滚动要等旧页淡完：马上滚的话，还看得见的旧页会跳一下，比旧页长的恢复位置也会被旧页的高度截断。
 *
 * 路由在 `scrollBehavior` 里拿一个目标位置去等，版式在过渡的 `after-leave` 里放行。被下一次换页顶掉的那个目标作废。
 * 过渡没有走到 `after-leave`（版式在过渡中途整个卸下）时这个 Promise 不 resolve，后果只是这一次不滚。
 */
import type {InjectionKey} from "vue";

type ScrollTarget = {top: number; left?: number};

export interface PageSwap {
    /** 旧页离开后 resolve 成 `target`；被顶掉时 resolve 成 `false`（不滚）。 */
    afterLeave(target: ScrollTarget): Promise<ScrollTarget | false>;
    /** 取消还在等的那一个。 */
    cancel(): void;
    /** 版式在过渡的 `after-leave` 里调。 */
    left(): void;
}

export const PAGE_SWAP: InjectionKey<PageSwap> = Symbol("nb-site-novels.page-swap");

export function createPageSwap(): PageSwap {
    let pending: {target: ScrollTarget; resolve: (value: ScrollTarget | false) => void} | null = null;
    function settle(leftPage: boolean): void {
        pending?.resolve(leftPage ? pending.target : false);
        pending = null;
    }
    return {
        afterLeave(target) {
            return new Promise((resolve) => {
                pending = {target, resolve};
            });
        },
        cancel: () => settle(false),
        left: () => settle(true),
    };
}
