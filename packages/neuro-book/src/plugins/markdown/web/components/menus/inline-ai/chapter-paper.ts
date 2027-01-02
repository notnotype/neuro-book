/**
 * 把“这一章的稿”画在稿纸上（docs/specs/workbench/inline-ai.md 的“整章的稿”）：正在写的、写好没定的、作者翻看的别的版，都是平常的墨色，按打字的
 * 快慢往外放；用了以后等正文带着它重新读入，在原处变成正文。稿面上没有按钮：写、停、挑、用、撤回都在右栏的“稿子”页。
 *
 * 稿是谁写的、有几版归写作插件（`ChapterDraft`）；画法归 `@notnotype/nb-markdown/editor` 的 `chapter-draft`。这里只管这一张稿纸此刻画到第几个字、
 * 停在哪，与用了以后的交接：写文件的是服务端，正文后到，中间照旧画着，不闪一下空的。
 */

import {chapterDraftLands, paintChapterDraft} from "@notnotype/nb-markdown/editor";
import type {ChapterDraftCovers} from "@notnotype/nb-markdown/editor";
import {motionMs} from "@notnotype/nb-ui/composables";
import type {Editor} from "@tiptap/core";
import type {Node as PMNode} from "@tiptap/pm/model";
import type {EditorState, Transaction} from "@tiptap/pm/state";
import {computed, onScopeDispose, ref, watch} from "vue";
import type {Ref} from "vue";

import type {ChapterDraft, ChapterDraftState} from "nbook/plugins/inline-ai/shared/contracts";

import {stepToCaret} from "./follow-caret";
import {holdTyping} from "./hold-typing";
import {typed} from "./typing";

/** 稿没了以后等正文多久：在这个窗口里用的多等一会儿；别处用了的与不要了的分不清，只等一眨眼，免得正文晚到一步时闪一下空的。 */
const LAND_MS = {mine: 8000, other: 300} as const;
/** 作者停手这么久，请写作那边照没存的字重看一遍哪一版在用、改过没有。 */
const TOUCHED_MS = 600;
/** 正在写的那一行离稿面底边至少留这么多，底下的状态条不压着它。 */
const FOOT_ROOM = 56;
const PAGING_KEYS = new Set(["PageUp", "PageDown", "Home", "End"]);

export interface ChapterPaperOptions {
    readonly editor: () => Editor | null;
    readonly scroller: () => HTMLElement | null;
    /** 编辑器里此刻是哪份文档的哪一次挂载；换了就从头画。藏着时为 null。 */
    readonly paper: () => string | null;
    readonly draft: Readonly<Ref<ChapterDraft | null>>;
    /** 一截 Markdown 读成编辑器里的样子，用来在正文里认出它。 */
    readonly read: (editor: Editor, markdown: string) => PMNode;
    /** 还没来字时写在那里的一句。 */
    readonly waiting: () => string;
}

export function createChapterPaper(options: ChapterPaperOptions) {
    const state = computed(() => options.draft.value?.state.value ?? null);
    /** 稿面上画着稿。 */
    const shown = ref(false);
    let paper: string | null = null;
    /** 画着哪一次写的、到第几个字。 */
    let id: string | null = null;
    let upTo = 0;
    let tail: number | null = null;
    let frame: number | null = null;
    let painted = 0;
    /** 这一稿的全文：稿先没了、正文还没到时照着它画、照着它认。 */
    let last: {readonly text: string; readonly covers: ChapterDraftCovers | null} | null = null;
    /** 已经变成正文的那一次：它的状态可能比正文晚一步收掉，不能再画一遍。 */
    let landedId: string | null = null;
    /** 正在这个窗口里用它。 */
    let mine = false;
    /** 点了“用”以后作者又打了字。 */
    let typedOn = false;
    let leaving: ReturnType<typeof setTimeout> | null = null;
    /** 让开的那一段，按原文记着，不每次都重读。 */
    let covered: {readonly source: NonNullable<ChapterDraftState["covers"]>; readonly editor: Editor; readonly covers: ChapterDraftCovers} | null = null;
    /** 上一次画的时候作者看着哪一版。 */
    let seen: string | null = null;
    /** 稿面跟着正在写的那一行走；作者自己滚过就不跟。 */
    let chasing = false;

    const still = (editor: Editor): boolean => motionMs(editor.view.dom, "--motion-move") === 0;
    const settle = (): void => {
        if (leaving !== null) clearTimeout(leaving);
        leaving = null;
        if (frame !== null) cancelAnimationFrame(frame);
        frame = null;
    };
    const forget = (): void => {
        settle();
        id = null;
        upTo = 0;
        tail = null;
        last = null;
        mine = false;
        covered = null;
        shown.value = false;
    };
    function erase(): void {
        const editor = options.editor();
        forget();
        if (editor !== null && !editor.isDestroyed) paintChapterDraft(editor, null);
    }
    function coversOf(editor: Editor, source: ChapterDraftState["covers"]): ChapterDraftCovers | null {
        if (source === null) return null;
        if (source.kind === "whole") return "whole";
        const same = covered !== null && covered.editor === editor && covered.source.kind === "part" && covered.source.text === source.text && covered.source.start === source.start;
        if (!same) covered = {source, editor, covers: {doc: options.read(editor, source.text), near: source.start}};
        return covered!.covers;
    }
    /** 稿面底边以下还露不出来多少。 */
    const hiddenBelow = (bottom: number): number => Math.max(0, bottom - (options.scroller()?.getBoundingClientRect().bottom ?? bottom) + FOOT_ROOM);

    function draw(editor: Editor, now: ChapterDraftState): void {
        const count = Math.floor(upTo);
        const typing = now.text.length > count;
        const covers = coversOf(editor, now.covers);
        last = {text: now.text, covers};
        paintChapterDraft(editor, {text: now.text.slice(0, count), writing: now.phase === "writing" || typing, waiting: options.waiting(), joinsAfter: now.joinsAfter, covers});
        shown.value = true;
        // 与刚画上去的字在同一帧里先走一步，新的一行不先压在底边上。
        const moving = chasing && stepToCaret(editor.view.dom, options.scroller(), {hiddenBelow}) !== null;
        if (typing || moving) frame ??= requestAnimationFrame(tick);
    }
    function tick(now: number): void {
        frame = null;
        const editor = options.editor();
        if (state.value === null || editor === null || state.value.id !== id) return;
        const rest = state.value.text.length - upTo;
        upTo = Math.min(state.value.text.length, upTo + typed(now - painted, rest, state.value.phase === "writing" ? null : tail ??= rest));
        painted = now;
        draw(editor, state.value);
    }
    /** 画稿的地方一点都没露着：滚到它的开头。换着看几版时不动，好对着同一处比。 */
    function bringIn(editor: Editor): void {
        const scroller = options.scroller();
        const inks = editor.view.dom.querySelectorAll("[data-chapter-ink]");
        if (scroller === null || inks.length === 0) return;
        const [view, first, end] = [scroller.getBoundingClientRect(), inks[0]!.getBoundingClientRect(), inks[inks.length - 1]!.getBoundingClientRect()];
        if (end.bottom < view.top || first.top > view.bottom - FOOT_ROOM) scroller.scrollTop += first.top - view.top - view.height / 5;
    }

    function sync(): void {
        const editor = options.editor();
        const now = options.paper();
        if (now !== paper) {
            // 稿纸还在、只是不能写了（文件在别处删掉、改名）：画着的也收掉，不留一份谁都管不到的字。
            erase();
            paper = now;
            landedId = null;
            seen = null;
        }
        if (editor === null || now === null) return;
        const current = state.value;
        if (current !== null && current.id === landedId) return;
        // 状态已收掉或切去别的版：旧那次已经落地完结，不再拦它之后被撤回再翻看。
        if (current === null || current.id !== landedId) landedId = null;
        // 没写成的那一次没有字可画，只说原因：稿纸上还是正文。
        if (current === null || (current.text === "" && current.phase === "ready")) {
            const viewing = options.draft.value?.viewing.value ?? null;
            seen = viewing;
            // 翻回正文里的那一版：当即收掉。
            if (last === null || last.text === "" || (!mine && viewing !== null && viewing !== id)) erase();
            else {
                if (frame !== null) cancelAnimationFrame(frame);
                frame = null;
                leaving ??= setTimeout(erase, mine ? LAND_MS.mine : LAND_MS.other);
            }
            return;
        }
        if (leaving !== null) clearTimeout(leaving);
        leaving = null;
        const turned = current.id !== id;
        if (turned) {
            // 刚点下去的那一会儿没有字，运行出现以后接着它画。别的都是回来接上、翻到另一版：已经有的字不重打一遍。
            upTo = current.phase === "writing" && id === "starting" ? 0 : current.text.length;
            tail = null;
            mine = options.draft.value?.using.value === current.id;
            if (current.id === "starting") chasing = true;
            else if (id !== "starting") chasing = false;
        }
        // 自己点了写、翻到另一版的才带过去；回来接上的不动他看的地方。
        const brought = current.id === "starting" ? turned : turned && id !== "starting" && seen !== null;
        seen = options.draft.value?.viewing.value ?? null;
        id = current.id;
        // 减弱动效时不一个个打，来多少画多少：一章要写一两分钟，不能一直空着。
        if (still(editor) || current.text.length < upTo) upTo = current.text.length;
        if (frame === null) painted = performance.now();
        draw(editor, current);
        if (brought) bringIn(editor);
    }

    let touched: ReturnType<typeof setTimeout> | null = null;
    const onTransaction = ({transaction}: {readonly transaction: Transaction}): void => {
        if (!transaction.docChanged || transaction.getMeta("addToHistory") === false) return;
        typedOn = true;
        if (touched !== null) clearTimeout(touched);
        touched = setTimeout(() => options.draft.value?.touched(), TOUCHED_MS);
    };
    watch(options.editor, (editor, _before, onCleanup) => {
        editor?.on("transaction", onTransaction);
        onCleanup(() => void editor?.off("transaction", onTransaction));
    }, {immediate: true, flush: "sync"});
    watch([state, options.paper, options.editor], sync, {flush: "post", immediate: true});

    watch(() => options.draft.value?.using.value ?? null, (run, before, onCleanup) => {
        if (run !== null) {
            mine = run === id;
            typedOn = false;
            // 接在后面的稿与作者同时打的字并得到一起；换掉整章的并不了，到新的正文读进来为止先不收键入。
            const editor = options.editor();
            const release = mine && state.value?.covers?.kind === "whole" && editor !== null ? holdTyping(editor) : null;
            onCleanup(() => {
                if (options.draft.value?.applied.value?.run !== run) release?.();
            });
        } else if (before !== null && options.draft.value?.applied.value?.run !== before) mine = false;
    }, {flush: "sync"});

    watch([options.scroller, shown], ([scroller, on], _before, onCleanup) => {
        if (scroller === null || !on) return;
        const keep = (): void => void (chasing = false);
        const onKeydown = (event: KeyboardEvent): void => {
            if (PAGING_KEYS.has(event.key)) keep();
        };
        // 点在滚动容器自己身上只有滚动条那一条算。
        const onPointerdown = (event: PointerEvent): void => {
            if (event.target === scroller && event.offsetX >= scroller.clientWidth) keep();
        };
        scroller.addEventListener("wheel", keep, {passive: true});
        scroller.addEventListener("touchmove", keep, {passive: true});
        scroller.addEventListener("keydown", onKeydown);
        scroller.addEventListener("pointerdown", onPointerdown);
        onCleanup(() => {
            scroller.removeEventListener("wheel", keep);
            scroller.removeEventListener("touchmove", keep);
            scroller.removeEventListener("keydown", onKeydown);
            scroller.removeEventListener("pointerdown", onPointerdown);
        });
    }, {immediate: true});
    onScopeDispose(() => {
        settle();
        if (touched !== null) clearTimeout(touched);
    });

    return {
        shown,
        /**
         * 正文要换成 `source` 了，它是不是把画着的这一稿写了进去；是的话：`end` 是在这里用的、光标到文末；`stay` 是光标不挪（作者又打了字，或换的是
         * 中间的一段）；`other` 是别处用的。
         */
        landing: (now: EditorState, source: string): "end" | "stay" | "other" | null => {
            if (last === null || !chapterDraftLands(now, source, last.text)) return null;
            return !mine ? "other" : typedOn || last.covers !== null ? "stay" : "end";
        },
        /** 已经在同一个事务里变成了正文。 */
        landed: (): void => {
            const [was, here] = [id, mine];
            forget();
            // 仅在状态比正文晚收掉时记下它防重画；状态若已收掉（或切去别版），不必再拦后续撤回重看。
            landedId = state.value?.id === was ? was : null;
            if (here) options.editor()?.view.focus();
        },
    };
}
