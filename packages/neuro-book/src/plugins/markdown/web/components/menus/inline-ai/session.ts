/**
 * 正文里一次 AI 改稿的过程（docs/specs/workbench/inline-ai.md 输出 3 到 9）：写要求、稿一个字一个字出来、对照着收下。改动怎么算、画在正文哪里、
 * 怎么写进文档归 `@notnotype/nb-markdown/editor` 的 `inline-draft`；这里只管先后：发一次生成、按打字的快慢往外放、记住写过的几版、
 * 换文档时存起来、收尾与作废。
 *
 * 编辑器里的草稿会从外面没掉（撤销或磁盘重载动到了盖着的原文），所以这里不自己认为草稿还在：每次事务后看一眼，没了就停下生成、回到 `idle`。
 */

import {applyInlineDraft, closeInlineDraft, decideInlineDraft, draftPlain, findInlineDraftPlace, inlineDraft, inlineDraftPlace, inlineDraftSource, openInlineDraft, plainInlineDraft, resetInlineDraft, reviewInlineDraft, streamInlineDraft} from "@notnotype/nb-markdown/editor";
import type {InlineDraftLabels, InlineDraftPlace, InlineDraftView} from "@notnotype/nb-markdown/editor";
import {motionMs} from "@notnotype/nb-ui/composables";
import type {Editor} from "@tiptap/core";
import type {Transaction} from "@tiptap/pm/state";
import {computed, onScopeDispose, ref, shallowRef, watch} from "vue";
import type {Ref} from "vue";

import {INLINE_AFTER_CHARS, INLINE_BEFORE_CHARS, INLINE_INSTRUCTION_MAX, INLINE_SELECTION_MAX} from "nbook/plugins/inline-ai/shared/contracts";
import type {InlineAiService, InlineBeat, InlineChapter, InlineFailure, InlineRequest, InlineResult} from "nbook/plugins/inline-ai/shared/contracts";


export type InlineTask = InlineRequest["task"];

/** 撤回条留多久。 */
export const UNDO_BAR_MS = 8000;
/** 合同里每条参考、整拍各能多长；超出的截掉，不让一条长说明挡住整次生成。 */
const NOTE_MAX = 400;
const BEAT_MAX = 1000;
const NOTES_MAX = 40;
/** 出字至少这么快（字每秒），比默读稍快；来得多了就加快，积着的半秒放完，看着不断不冲。 */
const TYPE_RATE = 45;
const CATCH_UP_S = 0.5;
/** 整篇都到了以后，剩下的最多再打这么久。 */
const TAIL_S = 0.9;
/** 一个窗口里最多替这么多份文档存着没定的改稿，超过时丢最早的。 */
const PARKED_MAX = 20;

interface Draft {
    readonly text: string;
    /** 撞上模型的输出上限，停在半截。 */
    readonly cut: boolean;
}

/** 正在写的一版。来字与写完由它自己记着，换到别的文档时照样写下去。 */
interface Run {
    readonly controller: AbortController;
    /** 在上一版上接着改的那句话；没写成时放回输入框。 */
    readonly refine: string;
    latest: string;
    result: InlineResult | null;
    /** 已经画出来几个字（可以是小数，按时间累加）。 */
    shown: number;
    /** 写完时还剩多少没画，据此定最后一段的快慢。 */
    tail: number;
    /** 作者点了一下：有多少画多少，不再一个个来。 */
    rushed: boolean;
}

/** 换走时存下的一份：换回来照原样接着。 */
interface Parked {
    readonly place: InlineDraftPlace;
    readonly task: InlineTask;
    readonly beat: InlineBeat | null;
    readonly instruction: string;
    readonly refinement: string;
    readonly drafts: readonly Draft[];
    readonly at: number;
    readonly failure: InlineFailure | null;
    readonly tooLong: boolean;
    readonly rejected: readonly number[];
    readonly plain: boolean;
    readonly run: Run | null;
}

/**
 * 按文档的地址存，整个窗口共用一份：换章会换掉文档的绑定，拆分、移动标签会重建控件，都不该丢掉没定的改稿。只在内存里，刷新页面就没了。
 * 地址里没有作品：换作品是整页重新打开（`navigateDocument`），两本书的同名章节碰不到一起。换作品哪天不再重开页面，这里要加上作品。
 */
const parked = new Map<string, Parked>();

/** 放不回正文里的一份改稿：原文在别处改过了。 */
export interface LostDraft {
    /** 作者看到的那一版的全文；一个字都还没写出来时是写好的要求。 */
    readonly text: string;
    readonly kind: "draft" | "request";
}

export interface OpenInline {
    readonly task: InlineTask;
    readonly instruction?: string;
    readonly beat?: InlineBeat;
    /** 不等作者写要求，直接开始写（起稿菜单、底部的续写）。 */
    readonly start?: boolean;
}

export function createInlineAiSession(options: {
    readonly editor: () => Editor | null;
    /** 没装那个插件时为 null，什么都开不了。 */
    readonly service: InlineAiService | null;
    readonly chapter: Readonly<Ref<InlineChapter | null>>;
    readonly labels: () => InlineDraftLabels;
    /** 作者往正在改的原文里打字、被拦下了。 */
    readonly onBlocked: () => void;
}) {
    const {service, chapter} = options;
    const phase = ref<"idle" | InlineDraftView["phase"]>("idle");
    const task = ref<InlineTask>("rewrite");
    const beat = shallowRef<InlineBeat | null>(null);
    const instruction = ref("");
    /** 对照时输入框里写了一半的“接着改”。 */
    const refinement = ref("");
    /** 正在写的这一版是按哪句话写的。 */
    const asking = ref("");
    const drafts = shallowRef<readonly Draft[]>([]);
    const at = ref(0);
    const failure = ref<InlineFailure | null>(null);
    const tooLong = ref(false);
    /** 编辑器里的草稿此刻的样子：几处改动、收下了几处。 */
    const view = shallowRef<InlineDraftView | null>(null);
    /** 刚写进文档的一次：撤回条据此出现；此后作者再改一个字（或撤回了）就没了，那时撤销退回的已经不是这一次。 */
    const applied = ref<InlineTask | null>(null);
    /** 刚作废的一份，作者拿走文字或关掉之前一直在。 */
    const lost = shallowRef<LostDraft | null>(null);
    /** 开过、接回过几次：换了一处时浮层据此重新定放哪一边。 */
    const opened = ref(0);
    /** 这一份是换文档回来时接上的，不是作者刚打开的：不抢焦点。 */
    const resumed = ref(false);

    let watched: Editor | null = null;
    let running: Run | null = null;
    let frame: number | null = null;
    let painted = 0;
    let undoTimer: ReturnType<typeof setTimeout> | null = null;

    const current = computed(() => drafts.value[at.value] ?? null);
    /** 放下正在写的一版，不再往正文里画；`abort` 为假时请求接着跑（换到了别的文档）。 */
    function release(abort: boolean): void {
        if (abort) running?.controller.abort();
        running = null;
        if (frame !== null) cancelAnimationFrame(frame);
        frame = null;
    }
    function clear(abort: boolean): void {
        release(abort);
        phase.value = "idle";
        view.value = null;
        drafts.value = [];
        at.value = 0;
        failure.value = null;
        beat.value = null;
        instruction.value = "";
        refinement.value = "";
        resumed.value = false;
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
        if (view.value !== null) return;
        // 收下、不要了、存起来都先离开这一步再收草稿：还在这里的只有原文被别处改掉这一种。
        if (!applying) lose({instruction: instruction.value, refinement: refinement.value, drafts: drafts.value, at: at.value, run: running});
        clear(true);
    };
    /** 正在把稿写进正文：草稿随之收掉，不是作废。 */
    let applying = false;
    /** 记下作废的一份里能拿走的字：正在写的先给已经来了的，再给看着的那一版，最后给写了一半的要求。 */
    function lose({instruction: asked, refinement: asking, drafts: made, at: index, run}: Pick<Parked, "instruction" | "refinement" | "drafts" | "at" | "run">): void {
        const draft = draftPlain(run?.latest ?? "") || draftPlain(made[index]?.text ?? "");
        const request = [asking, run?.refine ?? "", asked].find((item) => item.trim() !== "") ?? "";
        lost.value = draft !== "" ? {text: draft, kind: "draft"} : request !== "" ? {text: request, kind: "request"} : null;
    }
    const follow = (editor: Editor | null): void => {
        if (editor === watched) return;
        watched?.off("transaction", onTransaction);
        clear(true);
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
        clear(true);
        if (!openInlineDraft(editor, {kind: request.task === "rewrite" ? "rewrite" : "insert", labels: options.labels(), onBlocked: options.onBlocked})) return false;
        forgetApplied();
        lost.value = null;
        phase.value = "prompt";
        task.value = request.task;
        beat.value = request.beat ?? null;
        instruction.value = request.instruction ?? "";
        view.value = inlineDraft(editor.state);
        tooLong.value = (inlineDraftSource(editor.state, {before: 0, after: 0})?.selection.length ?? 0) > INLINE_SELECTION_MAX;
        opened.value += 1;
        if (request.start === true) generate();
        return true;
    }

    /** 画出第 `index` 版。 */
    function show(editor: Editor, index: number): void {
        const draft = drafts.value[index]!;
        at.value = index;
        phase.value = "review";
        plainInlineDraft(editor, false);
        reviewInlineDraft(editor, draft.text, {cut: draft.cut});
    }
    /** 没写成、停下了：有写好的版本就回到它，没有就回到写要求。这次写的那句话还在输入框里。 */
    function settle(editor: Editor, refine: string): void {
        refinement.value = refine;
        if (drafts.value.length > 0) {
            show(editor, at.value);
            return;
        }
        phase.value = "prompt";
        resetInlineDraft(editor);
    }

    /** 写一版。`refine` 是在此刻这一版上接着改的要求；不给就按原来的要求写（已有一版时让模型写得不一样）。 */
    function generate(refine = ""): void {
        const editor = options.editor();
        const source = service === null || editor === null ? null : inlineDraftSource(editor.state, {before: INLINE_BEFORE_CHARS, after: INLINE_AFTER_CHARS});
        if (service === null || editor === null || source === null || running !== null || tooLong.value) return;
        const run: Run = {controller: new AbortController(), refine, latest: "", result: null, shown: 0, tail: 0, rushed: false};
        running = run;
        asking.value = refine === "" ? instruction.value : refine;
        failure.value = null;
        phase.value = "streaming";
        const previous = current.value?.text ?? "";
        // 本章参考永远全带，界面上不给关。
        const notes = (items: readonly string[] = []): string[] => items.slice(0, NOTES_MAX).map((item) => item.slice(0, NOTE_MAX));
        const request: InlineRequest = {
            task: task.value,
            instruction: (refine === "" ? instruction.value : refine).trim().slice(0, INLINE_INSTRUCTION_MAX),
            ...source,
            beat: beat.value?.detail.slice(0, BEAT_MAX) ?? "",
            beats: notes(chapter.value?.beats.value.map((item) => item.detail)),
            knowing: notes(chapter.value?.knowing.value.map((item) => item.text)),
            foreshadows: notes(chapter.value?.foreshadows.value),
            previous: previous.slice(0, INLINE_SELECTION_MAX * 3),
            refine: refine !== "",
        };
        plainInlineDraft(editor, false);
        streamInlineDraft(editor, "");
        void service.generate(request, {
            signal: run.controller.signal,
            onText: (text) => {
                run.latest = text;
                if (running === run) paintSoon();
            },
        }).then((result) => {
            run.result = result;
            if (result.outcome === "text") run.latest = result.text;
            run.tail = run.latest.length - run.shown;
            if (running === run) advance();
        });
    }

    /** 减弱动效时不一个个出字：写完直接给结果。没有样式的环境里时长读出来也是零。 */
    const still = (editor: Editor): boolean => motionMs(editor.view.dom, "--motion-move") === 0;
    function paintSoon(): void {
        if (frame !== null) return;
        painted = performance.now();
        frame = requestAnimationFrame(paint);
    }
    function paint(now: number): void {
        frame = null;
        const run = running;
        const editor = options.editor();
        if (run === null || editor === null) return;
        const rest = run.latest.length - run.shown;
        const rate = Math.max(TYPE_RATE, run.result === null ? rest / CATCH_UP_S : run.tail / TAIL_S);
        // 标签页藏着时两帧隔得很久，也只当过了一小会儿，回来不会忽然冲出一大段。
        const by = run.rushed ? rest : rate * Math.max(0, Math.min(now - painted, 100)) / 1000;
        painted = now;
        const before = Math.floor(run.shown);
        run.shown = Math.min(run.latest.length, run.shown + by);
        const upTo = Math.floor(run.shown);
        if (upTo > before && !still(editor)) streamInlineDraft(editor, run.latest.slice(0, upTo));
        advance();
    }
    /** 还有没画的就排下一帧；画完了、写也写完了就落定。 */
    function advance(): void {
        const run = running;
        const editor = options.editor();
        if (run === null || editor === null) return;
        const {result} = run;
        const finished = result !== null && (result.outcome !== "text" || run.rushed || run.shown >= run.latest.length || still(editor));
        if (!finished) {
            if (run.shown < run.latest.length) frame ??= requestAnimationFrame(paint);
            return;
        }
        release(false);
        if (result.outcome === "text") {
            drafts.value = [...drafts.value, {text: result.text, cut: result.cut}];
            refinement.value = "";
            show(editor, drafts.value.length - 1);
            return;
        }
        if (result.outcome === "failed") failure.value = result.reason;
        settle(editor, run.refine);
    }

    /** 不看打字了：来了多少立刻全画出来，写完就到对照。 */
    function rush(): void {
        if (running === null) return;
        running.rushed = true;
        if (running.result !== null) advance();
        else paintSoon();
    }

    /** 停下正在写的这一版，丢掉已经来的半截。模型已经写完、只是还没画完时不丢：直接给结果。 */
    function stop(): void {
        const editor = options.editor();
        if (running === null || editor === null) return;
        if (running.result?.outcome === "text") {
            rush();
            return;
        }
        const {refine} = running;
        release(true);
        settle(editor, refine);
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
    function setPlain(plain: boolean): void {
        const editor = options.editor();
        if (editor !== null && phase.value === "review") plainInlineDraft(editor, plain);
    }

    /** 不要了：正文回到打开之前的样子。 */
    function close(): void {
        const editor = options.editor();
        if (phase.value === "idle" || editor === null) return;
        clear(true);
        closeInlineDraft(editor);
    }

    /** 作者换到别的文档：这一份存在 `key`（文档的地址）下，正在写的照样写。返回存了没有。 */
    function park(key: string): boolean {
        const editor = options.editor();
        const place = editor === null || phase.value === "idle" ? null : inlineDraftPlace(editor.state);
        if (editor === null || place === null) return false;
        parked.delete(key);
        parked.set(key, {
            place,
            task: task.value,
            beat: beat.value,
            instruction: instruction.value,
            refinement: refinement.value,
            drafts: drafts.value,
            at: at.value,
            failure: failure.value,
            tooLong: tooLong.value,
            rejected: view.value?.hunks.filter((hunk) => !hunk.accepted).map((hunk) => hunk.id) ?? [],
            plain: view.value?.plain ?? false,
            run: running,
        });
        if (parked.size > PARKED_MAX) {
            const [oldest, item] = parked.entries().next().value!;
            item.run?.controller.abort();
            parked.delete(oldest);
        }
        clear(false);
        closeInlineDraft(editor);
        return true;
    }

    /** 回到存过一份的文档：在原处接着。那段原文找不到了时返回 `"lost"`，存的那份留着，改回来还能接上。 */
    function resume(key: string): "none" | "resumed" | "lost" {
        const editor = options.editor();
        const item = parked.get(key);
        if (item === undefined || editor === null || phase.value !== "idle") return "none";
        const found = findInlineDraftPlace(editor.state.doc, item.place);
        if (found === null || !openInlineDraft(editor, {kind: item.place.kind, at: found, labels: options.labels(), onBlocked: options.onBlocked})) {
            lose(item);
            return "lost";
        }
        parked.delete(key);
        forgetApplied();
        lost.value = null;
        task.value = item.task;
        beat.value = item.beat;
        instruction.value = item.instruction;
        refinement.value = item.refinement;
        drafts.value = item.drafts;
        at.value = item.at;
        failure.value = item.failure;
        tooLong.value = item.tooLong;
        resumed.value = true;
        opened.value += 1;
        if (item.run !== null) {
            running = item.run;
            asking.value = running.refine === "" ? item.instruction : running.refine;
            // 不在的时候来的字不重打一遍。
            running.shown = running.latest.length;
            phase.value = "streaming";
            streamInlineDraft(editor, still(editor) ? "" : running.latest);
            advance();
        } else if (item.drafts.length > 0) {
            show(editor, item.at);
            for (const hunk of item.rejected) decideInlineDraft(editor, hunk, false);
            plainInlineDraft(editor, item.plain);
        } else phase.value = "prompt";
        view.value = inlineDraft(editor.state);
        return "resumed";
    }

    /** 收下此刻留着的几处，一次写进正文。 */
    function accept(): boolean {
        const editor = options.editor();
        if (editor === null || phase.value !== "review") return false;
        const done = task.value;
        applying = true;
        const wrote = applyInlineDraft(editor);
        applying = false;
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
        refinement,
        asking,
        failure,
        tooLong,
        view,
        applied,
        current,
        opened,
        resumed,
        version: computed(() => at.value + 1),
        versions: computed(() => drafts.value.length),
        open,
        generate,
        rush,
        stop,
        step,
        decide,
        setPlain,
        close,
        park,
        resume,
        accept,
        undo,
        dismissUndo: forgetApplied,
        lost,
        dismissLost: (): void => {
            lost.value = null;
        },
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
