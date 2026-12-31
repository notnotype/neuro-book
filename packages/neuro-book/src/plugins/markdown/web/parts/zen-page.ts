/**
 * 禅模式里稿纸自己的动作（`MarkdownControl.md` 的“禅模式”）：进出与换纸宽时正在看的那一行不动、当前行居中、回到刚才写的地方。平时稿纸宽窄变了
 * （两边的面板开合、拖窗口）重新折行，正在看的那一行同样不动。
 *
 * 三件事共用一条规矩：只有作者自己输入（或点了“回到刚才写的地方”）才动滚动位置。点、选、滚轮、方向键都不会让画面自己走。
 */

import type {Editor} from "@tiptap/core";
import type {Transaction} from "@tiptap/pm/state";
import {Selection} from "@tiptap/pm/state";
import {computed, nextTick, onBeforeUnmount, ref, shallowRef, watch} from "vue";
import type {Ref} from "vue";

import {layoutEase, motionMs} from "@notnotype/nb-ui/composables";

import type {EditorZen} from "nbook/plugins/editor/shared/contracts";

/** 居中时当前行停在稿面高度的哪里：比正中低一点，上文多留几行。 */
const SIGHT_LINE = 0.58;
/** 离视平线这么近就不挪：同一行里打字时行高的零头不该让纸抖。 */
const SIGHT_SLACK = 8;
/** 点“回到刚才写的地方”后那一行停在哪。 */
const RETURN_LINE = 0.56;
/** 光标离开刚才写的那一段至少这么多段，才算走开了。 */
const AWAY_BLOCKS = 3;
/** 离顶、离底这么近的行算看不见：顶上有浮条，底下的字正淡出去。 */
const EDGE = 40;
/** 没有居中时，正在打的那一行离底边至少这么远，不落进底部淡出的那一段。 */
const TYPING_BOTTOM = 84;
/** 布局在这段时间里落定；之后尺寸再变（拖窗口）不再把那一行拉回来。 */
const SETTLE_MS = 800;

export interface ZenPageOptions {
    /** 禅模式的设定；不在禅模式里是 null。它的来源要是响应式数据本身，不能是组件属性：见下面同步的监听。 */
    readonly zen: Readonly<Ref<EditorZen | null>>;
    readonly editor: () => Editor | null;
    readonly scroller: Readonly<Ref<HTMLElement | null>>;
    readonly paper: Readonly<Ref<HTMLElement | null>>;
    readonly visible: () => boolean;
}

/** 正在看的那一行：文档里的位置，与它此刻在窗口里的高度。 */
interface Anchor {
    readonly position: number;
    readonly top: number;
}

export interface ZenPage {
    /** 刚才真正输入的位置；换文档时由控件存取，每章各记各的。 */
    readonly written: Ref<number | null>;
    /** 画不画“回到刚才写的地方”。 */
    readonly away: Readonly<Ref<boolean>>;
    /** 作者正在翻看：“只亮当前段”整页提亮，直到再输入或点进正文。 */
    readonly browsing: Readonly<Ref<boolean>>;
    /** 编辑器的一次事务之后调用；`typed` 是作者自己的改动（不是重载、回填）。 */
    changed(transaction: Pick<Transaction, "docChanged" | "mapping">, typed: boolean): void;
    selectionChanged(): void;
    scrolled(): void;
    /** 作者自己动了滚动位置（滚轮、触摸、拖滚动条）。 */
    browse(): void;
    composed(): void;
    /** 记下正在看的那一行（拖版心的把手时用）；之后每次改了版心调 `repin` 把它放回原来的高度，松手调 `unpin`。 */
    pin(): void;
    repin(): void;
    unpin(): void;
    /** 光标放回刚才写的地方并滚过去。没有可回的地方时交回 false。 */
    returnToWriting(): boolean;
}

/** 这次改动落在哪：最后一段变动的末尾。只改标记、只改属性时没有，那不是在写。 */
function editedAt(transaction: Pick<Transaction, "mapping">): number | null {
    const {maps} = transaction.mapping;
    let at: number | null = null;
    maps.forEach((map, index) => {
        map.forEach((_oldStart, _oldEnd, _newStart, newEnd) => {
            at = transaction.mapping.slice(index + 1).map(newEnd);
        });
    });
    return at;
}

export function useZenPage(options: ZenPageOptions): ZenPage {
    const {zen, scroller, paper} = options;
    const written = shallowRef<number | null>(null);
    const away = ref(false);
    const browsing = ref(false);

    /** 位置在窗口里的上下边；量不出（没有排版、位置已经不在）时为 null。 */
    function lineAt(position: number): {readonly top: number; readonly bottom: number} | null {
        const editor = options.editor();
        if (editor === null || position < 0 || position > editor.state.doc.content.size) return null;
        try {
            return editor.view.coordsAtPos(position);
        } catch {
            return null;
        }
    }

    // ── 滚动 ──────────────────────────────────────────────────────────────

    let frame = 0;
    function stopGlide(): void {
        if (frame !== 0) cancelAnimationFrame(frame);
        frame = 0;
    }
    /** 滚到 `top`，时长取令牌；减弱动效时令牌是 0，直接到位。 */
    function glide(box: HTMLElement, top: number): void {
        stopGlide();
        const from = box.scrollTop;
        const to = Math.max(0, Math.min(top, box.scrollHeight - box.clientHeight));
        const duration = motionMs(box, "--motion-move");
        if (duration === 0 || Math.abs(to - from) < 2) {
            box.scrollTop = to;
            return;
        }
        let start: number | null = null;
        const step = (now: number): void => {
            start ??= now;
            const progress = Math.min(1, (now - start) / duration);
            box.scrollTop = from + (to - from) * (1 - (1 - progress) ** 3);
            frame = progress < 1 ? requestAnimationFrame(step) : 0;
        };
        frame = requestAnimationFrame(step);
    }

    // ── 正在看的那一行不动 ────────────────────────────────────────────────

    let anchor: Anchor | null = null;
    let settleTimer: ReturnType<typeof setTimeout> | null = null;
    /** 退出时为了让章末那一行留在原处，稿纸底下临时多垫的高度；往上翻过以后随滚动收掉。 */
    let tail = 0;

    function setTail(next: number): void {
        if (next === tail) return;
        tail = next;
        if (next === 0) paper.value?.style.removeProperty("--markdown-tail");
        else paper.value?.style.setProperty("--markdown-tail", `${String(next)}px`);
    }
    /** 平时记着的那一行与记下时稿纸的宽；滚动、改动停下以后再记。 */
    let resting: {readonly line: Anchor; readonly width: number} | null = null;
    let restFrame = 0;
    /** 自己放回去的滚动位置：由它引起的滚动不重新记，过渡里逐帧放回时才不会越挪越偏。 */
    let placedAt: number | null = null;

    /** 稿纸的宽和记着的那一行时不一样了：字重新折过行。 */
    function reflowed(): boolean {
        const width = paper.value?.offsetWidth ?? 0;
        return resting !== null && width > 0 && width !== resting.width;
    }
    function rest(): void {
        if (restFrame !== 0) cancelAnimationFrame(restFrame);
        restFrame = requestAnimationFrame(() => {
            restFrame = 0;
            if (reflowed()) return keepResting();
            const width = paper.value?.offsetWidth ?? 0;
            const line = anchor === null && options.visible() && width > 0 ? anchorNow() : null;
            if (line !== null) resting = {line, width};
        });
    }
    /** 稿纸换了宽度，字已经重新折行：在画出来之前把那一行放回原来的高度。 */
    function keepResting(): void {
        const box = scroller.value;
        const width = paper.value?.offsetWidth ?? 0;
        if (anchor !== null || resting === null || box === null || !reflowed() || !options.visible()) return;
        const line = lineAt(resting.line.position);
        resting = {...resting, width};
        if (line === null) return;
        box.scrollTop += line.top - resting.line.top;
        placedAt = box.scrollTop;
    }

    function release(): void {
        if (anchor !== null) {
            // 这段时间由 `anchor` 守着，平时记的那一行已经过时。
            resting = null;
            rest();
        }
        anchor = null;
        if (settleTimer !== null) clearTimeout(settleTimer);
        settleTimer = null;
    }

    /** 光标那一行看得见就是它；否则取稿面四成高处的那一行。 */
    function anchorNow(): Anchor | null {
        const editor = options.editor();
        const box = scroller.value;
        if (editor === null || box === null || box.clientHeight <= 0) return null;
        const area = box.getBoundingClientRect();
        const caret = lineAt(editor.state.selection.head);
        if (caret !== null && caret.top >= area.top && caret.bottom <= area.bottom) return {position: editor.state.selection.head, top: caret.top};
        const prose = editor.view.dom.getBoundingClientRect();
        const hit = editor.view.posAtCoords({left: prose.left + prose.width / 2, top: area.top + area.height * 0.42});
        const line = hit === null ? null : lineAt(hit.pos);
        return hit === null || line === null ? null : {position: hit.pos, top: line.top};
    }

    function settle(): void {
        const box = scroller.value;
        if (anchor === null || box === null) return;
        const line = lineAt(anchor.position);
        if (line === null) return;
        const wanted = box.scrollTop + line.top - anchor.top;
        const short = Math.ceil(wanted - (box.scrollHeight - box.clientHeight));
        if (short > 0) setTail(tail + short);
        box.scrollTop = wanted;
    }

    const center = (element: HTMLElement | null): number | null => {
        if (element === null) return null;
        const rect = element.getBoundingClientRect();
        return rect.width === 0 ? null : rect.left + rect.width / 2;
    };

    /*
     * 同步的监听：进出禅模式的那一刻先量，此时外壳、标签条与稿纸的 DOM 都还是旧的。换成 `pre` 就晚了：外壳在上层，先更新，
     * 轮到这里量的时候标题栏已经收掉，那一行已经挪过了。
     */
    watch(() => (zen.value === null ? "" : `${zen.value.paper}|${String(zen.value.centerLine)}|${String(zen.value.chars)}`), async (next, previous) => {
        if (!options.visible()) return;
        const before = anchorNow();
        const from = center(paper.value);
        release();
        stopGlide();
        anchor = before;
        settleTimer = setTimeout(release, SETTLE_MS);
        await nextTick();
        if (anchor !== before) return;
        settle();
        const to = center(paper.value);
        const sheet = paper.value;
        // 只有进出时纸左右挪了位置：从原来的地方滑过去。换纸宽时两边一起收放，中线不动。
        if (sheet === null || from === null || to === null || Math.abs(from - to) < 1 || (next === "") === (previous === "") || typeof sheet.animate !== "function") return;
        const duration = motionMs(sheet, "--motion-move");
        if (duration > 0) sheet.animate([{transform: `translateX(${String(from - to)}px)`}, {transform: "none"}], {duration, easing: layoutEase(sheet)});
    }, {flush: "sync"});

    // 网格把新尺寸写到编辑组上可能晚一帧：落定之前每次变尺寸都把那一行放回去，观察器在绘制之前响，看不到中间的样子。
    let observer: ResizeObserver | null = null;
    watch(scroller, (box) => {
        observer?.disconnect();
        observer = null;
        if (box === null || typeof ResizeObserver !== "function") return;
        observer = new ResizeObserver(() => {
            settle();
            keepResting();
        });
        observer.observe(box);
        if (paper.value !== null) observer.observe(paper.value);
    }, {flush: "post", immediate: true});

    // ── 走开了没有 ────────────────────────────────────────────────────────

    function isAway(): boolean {
        const editor = options.editor();
        const box = scroller.value;
        if (zen.value === null || !options.visible() || written.value === null || editor === null || box === null) return false;
        const {doc, selection} = editor.state;
        const target = doc.resolve(Math.min(written.value, doc.content.size));
        if (Math.abs(target.index(0) - selection.$head.index(0)) >= AWAY_BLOCKS) return true;
        const line = lineAt(target.pos);
        if (line === null || box.clientHeight <= 0) return false;
        const area = box.getBoundingClientRect();
        return line.bottom < area.top + EDGE || line.top > area.bottom - EDGE;
    }
    const check = (): void => {
        away.value = isAway();
    };
    watch([zen, written, options.visible], () => void nextTick(check), {flush: "post"});

    // ── 当前行居中 ────────────────────────────────────────────────────────

    /** 组字结束后要补一次：组字中一律不动，选字窗跟着光标走，纸一挪它就错位。 */
    let owed = false;

    function follow(): void {
        const editor = options.editor();
        const box = scroller.value;
        if (zen.value === null || editor === null || box === null || !editor.state.selection.empty || !editor.view.hasFocus()) return;
        if (editor.view.composing) {
            owed = true;
            return;
        }
        owed = false;
        const line = lineAt(editor.state.selection.head);
        if (line === null || box.clientHeight <= 0) return;
        const area = box.getBoundingClientRect();
        if (zen.value.centerLine) {
            const offset = (line.top + line.bottom) / 2 - (area.top + area.height * SIGHT_LINE);
            if (Math.abs(offset) > SIGHT_SLACK) glide(box, box.scrollTop + offset);
            return;
        }
        const under = line.bottom - (area.bottom - TYPING_BOTTOM);
        if (under > 0) box.scrollTop += under;
    }

    onBeforeUnmount(() => {
        release();
        cancelAnimationFrame(restFrame);
        stopGlide();
        observer?.disconnect();
    });

    return {
        written,
        away: computed(() => away.value),
        browsing: computed(() => browsing.value),
        changed: (transaction, typed) => {
            if (!transaction.docChanged) return;
            resting = null;
            rest();
            const at = typed ? editedAt(transaction) : null;
            if (at === null) {
                if (written.value !== null) written.value = transaction.mapping.map(written.value);
                return;
            }
            release();
            written.value = at;
            browsing.value = false;
            follow();
        },
        selectionChanged: () => {
            browsing.value = false;
            rest();
            check();
        },
        scrolled: () => {
            const box = scroller.value;
            // 滚到中间时重新折行，浏览器自己会先挪一次滚动位置（它守的是顶上那一行），这不是作者在滚：照样放回正在看的那一行。
            if (anchor === null && reflowed()) keepResting();
            else if (box === null || placedAt === null || Math.abs(box.scrollTop - placedAt) >= 1) {
                placedAt = null;
                resting = null;
                rest();
            }
            if (tail > 0 && anchor === null && box !== null) setTail(Math.max(0, Math.min(tail, Math.ceil(box.scrollTop + box.clientHeight - (box.scrollHeight - tail)))));
            check();
        },
        browse: () => {
            release();
            stopGlide();
            browsing.value = true;
        },
        pin: () => {
            release();
            stopGlide();
            anchor = anchorNow();
        },
        repin: settle,
        unpin: release,
        composed: () => {
            // ProseMirror 在组字结束之后的一小会儿才读进最后的字、放下“组字中”。
            const retry = (left: number): void => {
                if (!owed) return;
                follow();
                if (owed && left > 0) requestAnimationFrame(() => retry(left - 1));
            };
            requestAnimationFrame(() => retry(10));
        },
        returnToWriting: () => {
            const editor = options.editor();
            const box = scroller.value;
            if (written.value === null || editor === null || box === null) return false;
            release();
            const {doc} = editor.state;
            const position = Math.min(written.value, doc.content.size);
            editor.view.dispatch(editor.state.tr.setSelection(Selection.near(doc.resolve(position), -1)));
            editor.view.focus();
            const line = lineAt(position);
            if (line !== null && box.clientHeight > 0) {
                const area = box.getBoundingClientRect();
                glide(box, box.scrollTop + (line.top + line.bottom) / 2 - (area.top + area.height * RETURN_LINE));
            }
            check();
            return true;
        },
    };
}
