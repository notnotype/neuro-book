/**
 * 正文里一次 AI 改稿的过程（docs/specs/workbench/inline-ai.md 输出 3 到 9）：写要求、边写边看、对照着收下。改动怎么算、怎么写进文档归
 * `@notnotype/nb-markdown/editor` 的 `inline-draft`，画在浮着的改写框里（`MarkdownInlineAi.vue`）；这里只管先后：发一次生成、记住写过的几版、收尾与作废。
 *
 * 编辑器里的草稿会从外面没掉（换文档时控件收掉它、撤销或磁盘重载动到了盖着的原文），所以这里不自己认为草稿还在：每次事务后看一眼，没了就
 * 停下生成、回到 `idle`。
 */

import {applyInlineDraft, closeInlineDraft, decideInlineDraft, inlineDraft, inlineDraftSource, openInlineDraft, resetInlineDraft, reviewInlineDraft, streamInlineDraft} from "@notnotype/nb-markdown/editor";
import type {InlineDraftView} from "@notnotype/nb-markdown/editor";
import type {Editor} from "@tiptap/core";
import type {Node as PMNode} from "@tiptap/pm/model";
import type {Transaction} from "@tiptap/pm/state";
import {computed, onScopeDispose, reactive, ref, shallowRef, watch} from "vue";
import type {Ref} from "vue";

import {INLINE_AFTER_CHARS, INLINE_BEFORE_CHARS, INLINE_INSTRUCTION_MAX, INLINE_SELECTION_MAX} from "nbook/plugins/inline-ai/shared/contracts";
import type {InlineAiService, InlineBeat, InlineChapter, InlineFailure, InlineRequest} from "nbook/plugins/inline-ai/shared/contracts";

import {cautionFor} from "./caution";

export type InlineTask = InlineRequest["task"];
export type InlineContextId = "beats" | "knowing" | "foreshadows";
export const INLINE_CONTEXTS: readonly InlineContextId[] = ["beats", "knowing", "foreshadows"];

/** 撤回条留多久。 */
export const UNDO_BAR_MS = 8000;
/** 合同里每条参考、整拍各能多长；超出的截掉，不让一条长说明挡住整次生成。 */
const NOTE_MAX = 400;
const BEAT_MAX = 1000;
const NOTES_MAX = 40;

interface Draft {
    readonly text: string;
    /** 撞上模型的输出上限，停在半截。 */
    readonly cut: boolean;
}

export interface OpenInline {
    readonly task: InlineTask;
    readonly instruction?: string;
    readonly beat?: InlineBeat;
    /** 不等作者写要求，直接开始写（起稿菜单、底部的续写）。 */
    readonly start?: boolean;
}

/** 范围碰到的几段的文字；写新稿时光标所在的一段是空的，就看它前面有字的那一段。 */
function paragraphsAt(doc: PMNode, {from, to}: InlineDraftView): readonly string[] {
    const found: string[] = [];
    doc.nodesBetween(from, to, (node) => {
        if (node.isTextblock) found.push(node.textContent);
        return !node.isTextblock;
    });
    if (from !== to || found.some((text) => text !== "")) return found;
    let before = "";
    doc.nodesBetween(0, from, (node) => {
        if (node.isTextblock && node.textContent !== "") before = node.textContent;
        return !node.isTextblock;
    });
    return [before];
}

export function createInlineAiSession(options: {
    readonly editor: () => Editor | null;
    /** 没装那个插件时为 null，什么都开不了。 */
    readonly service: InlineAiService | null;
    readonly chapter: Readonly<Ref<InlineChapter | null>>;
}) {
    const {service, chapter} = options;
    const phase = ref<"idle" | InlineDraftView["phase"]>("idle");
    const task = ref<InlineTask>("rewrite");
    const beat = shallowRef<InlineBeat | null>(null);
    const instruction = ref("");
    const chosen = reactive<Record<InlineContextId, boolean>>({beats: true, knowing: true, foreshadows: true});
    const drafts = shallowRef<readonly Draft[]>([]);
    const at = ref(0);
    const failure = ref<InlineFailure | null>(null);
    const tooLong = ref(false);
    /** 要改的字所在的几段（写新稿时是接在后面的那一段）：按它判断有没有要留意的事。 */
    const paragraphs = shallowRef<readonly string[]>([]);
    /** 编辑器里的草稿此刻的样子：几处改动、收下了几处。 */
    const view = shallowRef<InlineDraftView | null>(null);
    /** 刚写进文档的一次：撤回条据此出现；此后作者再改一个字（或撤回了）就没了，那时撤销退回的已经不是这一次。 */
    const applied = ref<InlineTask | null>(null);

    let watched: Editor | null = null;
    let running: AbortController | null = null;
    let frame: number | null = null;
    let undoTimer: ReturnType<typeof setTimeout> | null = null;

    const current = computed(() => drafts.value[at.value] ?? null);
    const items = (id: InlineContextId): readonly string[] => {
        const source = chapter.value;
        if (source === null) return [];
        if (id === "beats") return source.beats.value.map((item) => item.detail);
        return id === "knowing" ? source.knowing.value.map((item) => item.text) : source.foreshadows.value;
    };
    const contexts = computed(() => INLINE_CONTEXTS.map((id) => ({id, count: items(id).length, on: chosen[id]})).filter((item) => item.count > 0));
    /** 提醒一行：只在这几段真的碰到在场的人还不知道的事时有；作者关掉“人物知情”就不提醒。 */
    const caution = computed(() => (chosen.knowing ? cautionFor(chapter.value?.knowing.value ?? [], {paragraphs: paragraphs.value, beat: beat.value}) : null));

    function stopRunning(): void {
        running?.abort();
        running = null;
        if (frame !== null) cancelAnimationFrame(frame);
        frame = null;
    }
    function idle(): void {
        stopRunning();
        phase.value = "idle";
        view.value = null;
        drafts.value = [];
        at.value = 0;
        failure.value = null;
        beat.value = null;
        instruction.value = "";
    }
    function forgetApplied(): void {
        if (undoTimer !== null) clearTimeout(undoTimer);
        undoTimer = null;
        applied.value = null;
    }
    function armUndo(): void {
        if (undoTimer !== null) clearTimeout(undoTimer);
        undoTimer = setTimeout(forgetApplied, UNDO_BAR_MS);
    }

    const onTransaction = ({editor, transaction}: {editor: Editor; transaction: Transaction}): void => {
        // 停手后写法的回填也改文档，但不进撤销历史，不算作者动了正文。
        if (applied.value !== null && transaction.docChanged && transaction.getMeta("addToHistory") !== false) forgetApplied();
        if (phase.value === "idle") return;
        view.value = inlineDraft(editor.state);
        if (view.value === null) idle();
    };
    const follow = (editor: Editor | null): void => {
        if (editor === watched) return;
        watched?.off("transaction", onTransaction);
        idle();
        forgetApplied();
        watched = editor;
        editor?.on("transaction", onTransaction);
    };
    watch(options.editor, follow, {immediate: true, flush: "sync"});
    onScopeDispose(() => follow(null));

    /** 从此刻的选区（或光标）开一份草稿；开不了（选区里没有文字、在代码块里）返回 false。 */
    function open(request: OpenInline): boolean {
        const editor = options.editor();
        if (service === null || editor === null || !editor.isEditable) return false;
        idle();
        if (!openInlineDraft(editor, {kind: request.task === "rewrite" ? "rewrite" : "insert"})) return false;
        forgetApplied();
        phase.value = "prompt";
        task.value = request.task;
        beat.value = request.beat ?? null;
        instruction.value = request.instruction ?? "";
        view.value = inlineDraft(editor.state);
        paragraphs.value = paragraphsAt(editor.state.doc, view.value!);
        tooLong.value = (inlineDraftSource(editor.state, {before: 0, after: 0})?.selection.length ?? 0) > INLINE_SELECTION_MAX;
        if (request.start === true) void generate();
        return true;
    }

    /** 画出第 `index` 版。 */
    function show(editor: Editor, index: number): void {
        at.value = index;
        phase.value = "review";
        reviewInlineDraft(editor, drafts.value[index]!.text);
    }
    /** 没写成、停下了：有写好的版本就回到它，没有就回到写要求。 */
    function settle(editor: Editor): void {
        if (drafts.value.length > 0) {
            show(editor, at.value);
            return;
        }
        phase.value = "prompt";
        resetInlineDraft(editor);
    }

    /** 写一版。`refine` 是在此刻这一版上接着改的要求；不给就按原来的要求写（已有一版时让模型写得不一样）。 */
    async function generate(refine = ""): Promise<void> {
        const editor = options.editor();
        const source = service === null || editor === null ? null : inlineDraftSource(editor.state, {before: INLINE_BEFORE_CHARS, after: INLINE_AFTER_CHARS});
        if (service === null || editor === null || source === null || running !== null || tooLong.value) return;
        const mine = new AbortController();
        running = mine;
        failure.value = null;
        phase.value = "streaming";
        const previous = current.value?.text ?? "";
        const notes = (id: InlineContextId): string[] => (chosen[id] ? items(id).slice(0, NOTES_MAX).map((item) => item.slice(0, NOTE_MAX)) : []);
        const request: InlineRequest = {
            task: task.value,
            instruction: (refine === "" ? instruction.value : refine).trim().slice(0, INLINE_INSTRUCTION_MAX),
            ...source,
            beat: beat.value?.detail.slice(0, BEAT_MAX) ?? "",
            beats: notes("beats"),
            knowing: notes("knowing"),
            foreshadows: notes("foreshadows"),
            previous: previous.slice(0, INLINE_SELECTION_MAX * 3),
            refine: refine !== "",
        };
        streamInlineDraft(editor, "");
        let latest = "";
        const paint = (): void => {
            frame = null;
            if (running === mine) streamInlineDraft(editor, latest);
        };
        const result = await service.generate(request, {
            signal: mine.signal,
            // 一帧最多画一次：来字比画得快时跳过中间的。
            onText: (text) => {
                latest = text;
                if (running === mine) frame ??= requestAnimationFrame(paint);
            },
        });
        if (running !== mine) return;
        stopRunning();
        if (result.outcome === "text") {
            drafts.value = [...drafts.value, {text: result.text, cut: result.cut}];
            show(editor, drafts.value.length - 1);
            return;
        }
        if (result.outcome === "failed") failure.value = result.reason;
        settle(editor);
    }

    /** 停下正在写的这一版，丢掉已经来的半截。 */
    function stop(): void {
        const editor = options.editor();
        if (running === null || editor === null) return;
        stopRunning();
        settle(editor);
    }

    function step(by: number): void {
        const editor = options.editor();
        const next = at.value + by;
        if (editor === null || phase.value !== "review" || next < 0 || next >= drafts.value.length) return;
        failure.value = null;
        show(editor, next);
    }

    /** 改一处的取舍；`accepted` 为假是保留原文。 */
    function decide(hunk: number, accepted: boolean): void {
        const editor = options.editor();
        if (editor !== null) decideInlineDraft(editor, hunk, accepted);
    }

    /** 不要了：正文回到打开之前的样子。 */
    function close(): void {
        const editor = options.editor();
        if (phase.value === "idle" || editor === null) return;
        idle();
        closeInlineDraft(editor);
    }

    /** 收下此刻留着的几处，一次写进正文。 */
    function accept(): boolean {
        const editor = options.editor();
        if (editor === null || phase.value !== "review") return false;
        const done = task.value;
        const wrote = applyInlineDraft(editor);
        if (!wrote) return false;
        // 草稿随写入收掉，事务监听已经回到 `idle`。
        applied.value = done;
        armUndo();
        return true;
    }

    function undo(): void {
        const editor = options.editor();
        if (editor === null || applied.value === null) return;
        forgetApplied();
        editor.commands.undo();
    }

    return {
        phase,
        task,
        beat,
        instruction,
        contexts,
        caution,
        failure,
        tooLong,
        view,
        applied,
        current,
        version: computed(() => at.value + 1),
        versions: computed(() => drafts.value.length),
        toggle: (id: InlineContextId): void => void (chosen[id] = !chosen[id]),
        open,
        generate,
        stop,
        step,
        decide,
        close,
        accept,
        undo,
        dismissUndo: forgetApplied,
        /** 指针停在撤回条上时不收，移开后重新计时。 */
        holdUndo: (hold: boolean): void => {
            if (applied.value === null) return;
            if (hold && undoTimer !== null) {
                clearTimeout(undoTimer);
                undoTimer = null;
            } else if (!hold) armUndo();
        },
    };
}

export type InlineAiSession = ReturnType<typeof createInlineAiSession>;
