/**
 * 没存的历法草稿（docs/specs/plot/timeline-worldlines-ui.md “时序与寿命”）：整个窗口一份，比时间轴的标签活得久，切走、关掉标签再回来都
 * 接着改。它只在内存里，所以刷新与关窗之前要先问。
 */

import {shallowReactive} from "vue";

import type {CalendarDraftSlot} from "nbook/plugins/canon/shared/reads";
import type {WindowClose} from "nbook/shared/host";

export const newCalendarDraftSlot = (): CalendarDraftSlot => shallowReactive({draft: null, asking: false});

/**
 * 离开前先问。浏览器里刷新、关标签页走 `beforeunload`，由浏览器问；桌面壳关窗时没有浏览器的那一问，这里先不同意关，用 `reveal` 把草稿
 * 翻出来，由历法编辑器问接着改还是丢掉。返回取消函数。
 */
export function guardCalendarDraft(slot: CalendarDraftSlot, page: Pick<EventTarget, "addEventListener" | "removeEventListener">, closing: WindowClose | null, reveal: () => void): () => void {
    const beforeUnload = (event: Event): void => {
        // 关窗的询问已经都同意：同一件事问过了
        if (slot.draft !== null && closing?.agreed() !== true) event.preventDefault();
    };
    page.addEventListener("beforeunload", beforeUnload);
    const leave = closing?.participate(async () => {
        if (slot.draft === null) return "allow";
        slot.asking = true;
        reveal();
        return "deny";
    });
    return () => {
        page.removeEventListener("beforeunload", beforeUnload);
        leave?.();
    };
}
