/**
 * 换章时被点的那张卡停在鼠标下（`ChaptersView.md` 的“换章不跳动”）。
 *
 * 当前章比别的章高一截：点下方的一章，上面的旧章收起，整列会往上蹿。列表能滚时用滚动抵掉高度变化；滚不动（短目录、接近顶部）时旧章
 * 先不收（`lingering`），鼠标离开列表或作者自己滚动时再收。新章展开后若把下一章顶出视口，展开完再平滑滚到刚好露出下一章。
 *
 * 先后：点下去时只记下是哪一章、在哪（`press`）；宿主打开正文以后 `active` 才变，那一刻（`turnTo`，渲染之前）决定旧章收不收，渲染以后
 * 逐帧对准。程序自己滚的这段时间 `holding` 为真，滚动事件不算作者在滚。
 */

import {nextTick, onBeforeUnmount, shallowRef} from "vue";
import type {Ref, ShallowRef} from "vue";

/** 展开走完以后还不动，才算停住：机器忙时过渡会晚开始，不按固定时长。 */
const STILL_FRAMES = 6;
const SETTLE_MIN_MS = 330;
const SETTLE_MAX_MS = 1500;
/** 当前章比别的章多出的内外边距；加上拍点清单的高就是收起时要抵的量。 */
const CARD_EXTRA = 14;
/** 露出下一章时，当前章的章名至少离列表顶边这么远：不滚到吸顶的卷头底下。 */
const HEAD_CLEAR = 40;

export interface ChapterSettleOptions {
    readonly scroller: ShallowRef<HTMLElement | null>;
    readonly rowOf: (chapter: string) => HTMLElement | null;
    /** 行按画出来的先后。 */
    readonly rows: () => readonly HTMLElement[];
    /** 菜单开着：它还指着某一张卡，这时不能收。 */
    readonly menuOpen: Readonly<Ref<boolean>>;
}

const reduced = (): boolean => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

export function useChapterSettle(options: ChapterSettleOptions) {
    const lingering = shallowRef<ReadonlySet<string>>(new Set());
    let pressed: string | null = null;
    let holding = false;
    /** 新的一次换章接管时旧的循环自行退出。 */
    let turn = 0;
    onBeforeUnmount(() => {
        turn += 1;
    });

    /** 每帧对准，直到连着几帧不再动；作者一滚就让开。 */
    function follow(step: () => boolean, done: (stopped: boolean) => void, minimum: number): void {
        const box = options.scroller.value;
        if (box === null) return done(true);
        const mine = ++turn;
        holding = true;
        let stopped = false;
        let still = 0;
        const start = performance.now();
        const stop = (): void => {
            stopped = true;
        };
        box.addEventListener("wheel", stop, {once: true, passive: true});
        const frame = (): void => {
            if (mine !== turn) return box.removeEventListener("wheel", stop);
            const moved = !stopped && step();
            still = moved ? 0 : still + 1;
            const passed = performance.now() - start;
            if (!stopped && passed < SETTLE_MAX_MS && (passed < minimum || still < STILL_FRAMES)) {
                requestAnimationFrame(frame);
                return;
            }
            box.removeEventListener("wheel", stop);
            holding = false;
            done(stopped);
        };
        requestAnimationFrame(frame);
    }

    function revealNext(row: HTMLElement): void {
        const box = options.scroller.value;
        const rows = options.rows();
        if (box === null || !row.isConnected) return;
        const next = rows[rows.indexOf(row) + 1] ?? row;
        const view = box.getBoundingClientRect();
        const by = Math.min(next.getBoundingClientRect().bottom + 6 - view.bottom, row.getBoundingClientRect().top - view.top - HEAD_CLEAR);
        if (by <= 0) return;
        let last = box.scrollTop;
        // 先占住再滚：平滑滚动的第一个滚动事件可能早于下一帧。
        follow(() => {
            const moved = box.scrollTop !== last;
            last = box.scrollTop;
            return moved;
        }, () => undefined, 200);
        box.scrollBy?.({top: by, behavior: reduced() ? "auto" : "smooth"});
    }

    /** 让这一行停在此刻的位置。 */
    function hold(row: HTMLElement, reveal: boolean): void {
        const box = options.scroller.value;
        if (box === null) return;
        const top = row.getBoundingClientRect().top;
        let height = box.scrollHeight;
        follow(() => {
            if (!row.isConnected) return false;
            const off = row.getBoundingClientRect().top - top;
            if (Math.abs(off) > 0.5) box.scrollTop += off;
            const moved = box.scrollHeight !== height;
            height = box.scrollHeight;
            return moved;
        }, (stopped) => {
            if (!stopped && reveal && lingering.value.size > 0) revealNext(row);
        }, SETTLE_MIN_MS);
    }

    /** 用指针点了一章；`null` 是键盘或别处换的章，旧章照常立刻收。 */
    function press(chapter: string | null): void {
        pressed = chapter;
    }

    /** `active` 变了、还没渲染。返回这一次是不是由指针点出来的（是的话位置由这里管，不再滚进视野）。 */
    function turnTo(chapter: string | null, previous: string | null): boolean {
        const mine = chapter !== null && pressed === chapter;
        pressed = null;
        const box = options.scroller.value;
        const row = chapter === null ? null : options.rowOf(chapter);
        const old = previous === null ? null : options.rowOf(previous);
        if (!mine || box === null || row === null) {
            if (lingering.value.size > 0) lingering.value = new Set();
            return false;
        }
        const kept = new Set(lingering.value);
        kept.delete(chapter!);
        if (old !== null && old !== row && (old.compareDocumentPosition(row) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0) {
            const gone = CARD_EXTRA + (old.querySelector<HTMLElement>("[data-chapter-beats-list]")?.parentElement?.offsetHeight ?? 0);
            if (box.scrollTop < gone) kept.add(previous!);
        }
        lingering.value = kept;
        hold(row, true);
        return true;
    }

    /** 收起留着的旧章；当前章用滚动对准。 */
    function release(): void {
        if (lingering.value.size === 0 || options.menuOpen.value) return;
        const current = options.rows().find((row) => row.getAttribute("aria-current") === "true") ?? null;
        if (current !== null) hold(current, false);
        lingering.value = new Set();
    }

    return {
        lingering,
        press,
        turnTo,
        release,
        /** 列表滚动了：程序滚的不算。 */
        onScroll: () => {
            if (!holding) release();
        },
        /** 程序要自己把列表滚到别处（定位、查找前后）：之后的滚动事件不当成作者滚的。 */
        quietly: async (move: () => void): Promise<void> => {
            turn += 1;
            holding = true;
            lingering.value = new Set();
            await nextTick();
            move();
            requestAnimationFrame(() => requestAnimationFrame(() => {
                holding = false;
            }));
        },
    };
}
