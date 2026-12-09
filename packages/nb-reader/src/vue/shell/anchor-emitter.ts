/**
 * `anchor-change` 的节流。位置在滚动与翻页时每帧都在变，宿主只需要“大致最新”的一份落盘，但有两个硬要求：
 * 第一次变化马上发（开章后不滚动就离开也要记下这一章），离开前同步发出最后一份（卸载与 `pagehide` 时调 `flush`）。
 * 所以是“头尾都发”的节流：窗口内的变化只留最后一份，窗口结束时补发。
 *
 * 换章时宿主已经拿到新章，晚到的旧章锚点会被记到新章上；载荷带着 `chapterId`，并且换章前外壳先 `flush`，
 * 旧章的最后一份在新章的第一份之前发出。
 */

import type {ReaderAnchor} from "./types";

export interface AnchorEmitter {
    /** 报告当前位置；与上一份已发或待发的相同就忽略。 */
    report(anchor: ReaderAnchor): void;
    /** 同步发出待发的那份并结束窗口。 */
    flush(): void;
}

function sameAnchor(a: ReaderAnchor | null, b: ReaderAnchor): boolean {
    return a !== null && a.chapterId === b.chapterId && a.blockIndex === b.blockIndex && a.paragraphKey === b.paragraphKey && a.pageIndex === b.pageIndex;
}

export function createAnchorEmitter(send: (anchor: ReaderAnchor) => void, throttleMs: number): AnchorEmitter {
    let pending: ReaderAnchor | null = null;
    let lastSent: ReaderAnchor | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;

    function sendPending(): void {
        if (pending === null) return;
        lastSent = pending;
        pending = null;
        send(lastSent);
    }

    function openWindow(): void {
        timer = setTimeout(() => {
            timer = null;
            if (pending === null) return;
            sendPending();
            openWindow();
        }, throttleMs);
    }

    return {
        report(anchor) {
            // 章变了就不再合并：旧章的待发那份先发出去。
            if (pending !== null && pending.chapterId !== anchor.chapterId) sendPending();
            if (sameAnchor(lastSent, anchor)) {
                // 回到了已发出的位置，待发的那份作废。
                pending = null;
                return;
            }
            if (sameAnchor(pending, anchor)) return;
            pending = anchor;
            if (timer === null) {
                sendPending();
                openWindow();
            }
        },
        flush() {
            if (timer !== null) {
                clearTimeout(timer);
                timer = null;
            }
            sendPending();
        },
    };
}
