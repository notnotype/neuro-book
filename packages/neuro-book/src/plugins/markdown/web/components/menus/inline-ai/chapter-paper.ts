/**
 * 把“这一章的稿”画在稿纸上（docs/specs/workbench/inline-ai.md 的“整章的稿”）：按打字的快慢往外放，收下后等正文带着它重新读入，在原处变成正文。
 *
 * 稿是谁写的、有几版归写作插件（`ChapterDraft`）；画法归 `@notnotype/nb-markdown/editor` 的 `chapter-draft`。这里只管这一张稿纸此刻画到第几个字，
 * 与收下之后的交接：写文件的是服务端，稿先没了、正文后到，中间照旧画着，不闪一下空的。
 */

import {chapterDraftAt, chapterDraftLands, paintChapterDraft} from "@notnotype/nb-markdown/editor";
import {motionMs} from "@notnotype/nb-ui/composables";
import type {Editor} from "@tiptap/core";
import type {EditorState, Transaction} from "@tiptap/pm/state";
import {onScopeDispose, ref, shallowRef, watch} from "vue";
import type {Ref} from "vue";

import type {ChapterDraftState} from "nbook/plugins/inline-ai/shared/contracts";

import {typed} from "./typing";

/** 稿没了以后等正文多久：自己收下的多等一会儿，别处收下或退回的分不清，短一点。 */
const LAND_MS = {mine: 8000, other: 2500} as const;

export interface ChapterPaperOptions {
    readonly editor: () => Editor | null;
    /** 编辑器里此刻是哪份文档的哪一次挂载；换了就从头画。藏着时为 null。 */
    readonly paper: () => string | null;
    readonly state: Readonly<Ref<ChapterDraftState | null>>;
    readonly plain: Readonly<Ref<boolean>>;
    /** 稿变成正文了；`mine` 是在这张稿纸上收下的。 */
    readonly landed: (mine: boolean) => void;
}

export function createChapterPaper(options: ChapterPaperOptions) {
    /** 画着的稿在哪，浮层按它摆；没画为 null。 */
    const target = shallowRef<{readonly id: number; readonly from: number; readonly to: number} | null>(null);
    /** 字还没放完：写完了也算正在写。 */
    const typing = ref(false);
    let paper: string | null = null;
    /** 画着哪一次写的、到第几个字。 */
    let id: string | null = null;
    let shown = 0;
    let tail: number | null = null;
    let frame: number | null = null;
    let painted = 0;
    /** 这一稿的全文与画法：稿先没了、正文还没到时照着它画、照着它认。 */
    let last: {readonly text: string; readonly joined: boolean} | null = null;
    /** 已经变成正文的那一次：它的状态可能比正文晚一步收掉，不能再画一遍。 */
    let landedId: string | null = null;
    let mine = false;
    /** 收下以后作者又打了字。 */
    let typedOn = false;
    /** 作者点了一下：这一稿不再一个个打。 */
    let rushed = false;
    let leaving: ReturnType<typeof setTimeout> | null = null;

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
        shown = 0;
        tail = null;
        last = null;
        mine = false;
        typing.value = false;
        target.value = null;
    };
    function erase(): void {
        const editor = options.editor();
        forget();
        if (editor !== null && !editor.isDestroyed) paintChapterDraft(editor, null);
    }

    function draw(editor: Editor, state: ChapterDraftState): void {
        const upTo = Math.floor(shown);
        typing.value = state.text.length > upTo;
        paintChapterDraft(editor, {text: state.text.slice(0, upTo), writing: state.phase === "writing" || typing.value, joined: state.joined, plain: options.plain.value});
        target.value = chapterDraftAt(editor.state);
        if (typing.value) frame ??= requestAnimationFrame(tick);
    }
    function tick(now: number): void {
        frame = null;
        const {value: state} = options.state;
        const editor = options.editor();
        if (state === null || editor === null || state.id !== id) return;
        const rest = state.text.length - shown;
        shown = Math.min(state.text.length, shown + typed(now - painted, rest, state.phase === "writing" ? null : tail ??= rest));
        painted = now;
        draw(editor, state);
    }

    function sync(): void {
        const editor = options.editor();
        const now = options.paper();
        if (now !== paper) {
            // 稿纸还在、只是不能写了（文件在别处删掉、改名）：画着的也收掉，不留一份谁都管不到的字。
            erase();
            paper = now;
            landedId = null;
        }
        if (editor === null || now === null) return;
        const {value: state} = options.state;
        if (state !== null && state.id === landedId) return;
        // 换掉整章的稿不画进正文：它不是接在后面的几段。
        if (state === null || state.replaces) {
            if (last === null || last.text === "" || state !== null) erase();
            else {
                if (frame !== null) cancelAnimationFrame(frame);
                frame = null;
                leaving ??= setTimeout(erase, mine ? LAND_MS.mine : LAND_MS.other);
            }
            return;
        }
        if (leaving !== null) clearTimeout(leaving);
        leaving = null;
        if (state.id !== id) {
            // 刚点下去的那一会儿没有字，运行出现以后接着它画。别的都是回来接上、翻到另一版：已经有的字不重打一遍。
            shown = state.phase === "writing" && id === "starting" ? 0 : state.text.length;
            tail = null;
            mine = false;
            rushed = false;
            id = state.id;
        }
        // 减弱动效时不一个个打，来多少画多少：一章要写一两分钟，不能一直空着。
        if (rushed || still(editor) || state.text.length < shown) shown = state.text.length;
        last = {text: state.text, joined: state.joined};
        if (frame === null) painted = performance.now();
        draw(editor, state);
    }
    // 正文变了（作者在打字、撤回、别处改了文件）：稿还在末尾，末尾的位置变了，浮层不能照旧的位置去量。
    const onTransaction = ({editor, transaction}: {readonly editor: Editor; readonly transaction: Transaction}): void => {
        if (!transaction.docChanged) return;
        if (transaction.getMeta("addToHistory") !== false) typedOn = true;
        if (target.value !== null) target.value = chapterDraftAt(editor.state);
    };
    watch(options.editor, (editor, _before, onCleanup) => {
        editor?.on("transaction", onTransaction);
        onCleanup(() => void editor?.off("transaction", onTransaction));
    }, {immediate: true, flush: "sync"});
    const stop = watch([options.state, options.plain, options.paper, options.editor], sync, {flush: "post", immediate: true});
    onScopeDispose(() => {
        stop();
        settle();
    });

    return {
        target,
        typing,
        /** 不看打字了：来了多少立刻全画出来。 */
        rush: (): void => {
            rushed = true;
            sync();
        },
        /** 在这里点了收下：接着等正文带着它回来。 */
        accepting: (on: boolean): void => {
            mine = on;
            typedOn = false;
        },
        /** 退回了：当即收掉，不等正文。 */
        erase,
        /** 正文要换成 `source` 了，它是不是把画着的这一稿写了进去；是的话是不是在这里收下的；收下以后又打了字的是 `typing`，光标不挪。 */
        landing: (state: EditorState, source: string): "mine" | "typing" | "other" | null => (last !== null && chapterDraftLands(state, source, last.text) ? (mine ? (typedOn ? "typing" : "mine") : "other") : null),
        /** 已经在同一个事务里变成了正文。 */
        landed: (): void => {
            const [was, here] = [id, mine];
            forget();
            landedId = was;
            options.landed(here);
        },
    };
}
