/**
 * “本章剧情”里的写入与撤回（docs/specs/plot/author-ui.md 输出 27、35）。撤销栈与因果网、章节编排共用；这里只记“刚在这里做的那一步”，
 * 栈顶还是它时底栏才给“撤回”，不然收回的就是别处的改动。
 */

import {computed, nextTick, ref, shallowRef} from "vue";
import type {Ref} from "vue";

import type {ChapterChange} from "../../core/author/chapter-changes";
import {composeSetBeatText} from "../../core/beats/beats";
import {becomesIdea, composeMoveItemToChapter, composeReorderItem, composeSetAsideItem, composeSetItemKey} from "../../core/beats/chapter-items";
import {composeCreateBeatInChapter} from "../../core/beats/tellings";
import type {PlotText} from "../text";
import type {PlotBeatsSharedStore, WorldWriteRequest} from "./shared-store";

export interface ChapterWrites {
    /** 底栏里说刚做了什么；换章、别处又写了以后没有。 */
    readonly reply: Readonly<Ref<{readonly text: string; readonly tone: "info" | "warn"; readonly canUndo: boolean} | null>>;
    /** 正在原处改的那一条，与框里起头的字。 */
    readonly editing: Readonly<Ref<{readonly beat: string; readonly text: string} | null>>;
    /** 刚存下、还没读回来的那一句：先照新的写，不闪回旧的。 */
    readonly saving: Readonly<Ref<{readonly beat: string; readonly text: string} | null>>;
    /** 要收起的那一条，与收起以后会变回去的设定；没有要核对的时直接收起。 */
    readonly aside: Readonly<Ref<ChapterChange | null>>;
    readonly adding: Readonly<Ref<string>>;
    readonly addBusy: Readonly<Ref<boolean>>;
    readonly addFailure: Readonly<Ref<string | null>>;
    edit(beat: string, text: string): void;
    stopEdit(): void;
    saveText(beat: string, words: string): Promise<void>;
    reorder(beat: string, before: string | null): Promise<void>;
    moveTo(beat: string, to: string, at: "start" | "end", label: string): Promise<void>;
    /** 设为这一章的重点，或取消。 */
    setKey(beat: string, on: boolean): Promise<void>;
    setAside(beat: string): Promise<void>;
    confirmAside(): Promise<void>;
    cancelAside(): void;
    typeNew(words: string): void;
    addNew(): Promise<void>;
    step(kind: "undo" | "redo"): Promise<void>;
    /** 换了章：上一章的回话、正在改的那句、要核对的都收起；记一条里没存的字留在原来那一章。 */
    leave(): void;
    reset(): void;
}

export function useChapterWrites(options: {
    readonly store: PlotBeatsSharedStore;
    readonly chapterId: Readonly<Ref<string | null>>;
    readonly blocked: Readonly<Ref<string | null>>;
    /** 这一章按哪条线算：写入落在这条线上。拍还没读到时为 null，这时没有条目可改。 */
    readonly line: Readonly<Ref<string | null>>;
    /** 最新的改动；读不出来为 null。 */
    readonly changes: () => Promise<readonly ChapterChange[] | null>;
    readonly text: PlotText;
}): ChapterWrites {
    const {store, chapterId, blocked, text} = options;
    const done = shallowRef<{readonly chapter: string; readonly revision: string; readonly text: string} | null>(null);
    const failure = shallowRef<{readonly chapter: string; readonly text: string} | null>(null);
    const editing = shallowRef<{readonly beat: string; readonly text: string} | null>(null);
    const saving = shallowRef<{readonly beat: string; readonly text: string} | null>(null);
    const aside = shallowRef<ChapterChange | null>(null);
    /** 从这里撤销、重做以后共用 store 给的那条提示；别处操作的提示不显示在这里。 */
    const noticeId = ref<number | null>(null);
    /** 正在收回：store 先出栈、写完才给提示，中间留着原来那句，底栏不闪。 */
    const stepping = shallowRef<string | null>(null);

    /** 先收起之前正在看它改了什么设定；换章、又点了别的一条时作废。 */
    const waiting = shallowRef<{readonly chapter: string; readonly text: string} | null>(null);
    let asking = 0;

    /** 写一次；写成时底栏说 `said`，写不成时说原因。返回写没写成。 */
    async function write(label: string, said: string, compose: WorldWriteRequest["compose"]): Promise<{readonly ok: true} | {readonly ok: false; readonly reason: string}> {
        const [chapter, line] = [chapterId.value, options.line.value];
        if (chapter === null || line === null) return {ok: false, reason: ""};
        if (blocked.value !== null) return {ok: false, reason: blocked.value};
        failure.value = null;
        noticeId.value = null;
        const outcome = await store.runWorldWrite({label, origin: "chapter-cheat", line, compose});
        if (!outcome.ok) {
            failure.value = {chapter, text: outcome.reason};
            return {ok: false, reason: outcome.reason};
        }
        if (outcome.revisionId !== undefined) done.value = {chapter, revision: outcome.revisionId, text: said};
        return {ok: true};
    }

    const canUndo = computed(() => {
        const top = store.past.value.at(-1);
        return done.value !== null && done.value.chapter === chapterId.value && top?.kind === "world" && top.revisionId === done.value.revision;
    });
    const reply = computed(() => {
        if (stepping.value !== null) return {text: stepping.value, tone: "info" as const, canUndo: false};
        if (waiting.value !== null && waiting.value.chapter === chapterId.value) return {text: waiting.value.text, tone: "info" as const, canUndo: false};
        if (failure.value !== null && failure.value.chapter === chapterId.value) return {text: failure.value.text, tone: "warn" as const, canUndo: false};
        const notice = store.notice.value;
        if (notice !== null && notice.id === noticeId.value) return {text: notice.text, tone: notice.tone, canUndo: false};
        return canUndo.value ? {text: done.value!.text, tone: "info" as const, canUndo: true} : null;
    });

    async function saveText(beat: string, words: string): Promise<void> {
        if (editing.value?.beat === beat) editing.value = null;
        const mine = {beat, text: words};
        saving.value = mine;
        const wrote = await write(text("cheat.editLine"), text("cheat.savedLine"), (ctx) => composeSetBeatText(ctx, beat, words));
        if (saving.value === mine) saving.value = null;
        // 没存上：框带着作者刚写的字再打开，字不丢；已经在改别的一条就不抢。
        if (!wrote.ok && editing.value === null) editing.value = mine;
    }

    const setAsideNow = (beat: string): Promise<unknown> => {
        const chapter = chapterId.value!;
        return write(text("cheat.setAside"), text("cheat.setAsideDone"), (ctx) => composeSetAsideItem(ctx, {chapter, beatId: beat}));
    };
    async function setAside(beat: string): Promise<void> {
        const chapter = chapterId.value;
        const change = store.snapshot.value?.changes.find((item) => item.id === beat);
        if (chapter === null || change === undefined) return;
        aside.value = null;
        if (becomesIdea(change, chapter)) {
            // 收起会改回设定：先知道改了什么再收，还没读到就等，读不出来就不收。
            const asked = ++asking;
            waiting.value = {chapter, text: text("cheat.asideReading")};
            const changes = await options.changes();
            if (asked !== asking) return;
            waiting.value = null;
            if (changes === null) {
                failure.value = {chapter, text: text("cheat.asideUnread")};
                return;
            }
            const touched = changes.find((item) => item.change === beat);
            if (touched !== undefined && touched.patches.length > 0) {
                aside.value = touched;
                return;
            }
        }
        await setAsideNow(beat);
    }

    // ── 记一条：写着的字按章留，换章不带走、存的途中换了章也落回原来那一章 ──

    const newOf = ref<Readonly<Record<string, {readonly text: string; readonly failure: string | null}>>>({});
    const patchNew = (chapter: string, patch: {readonly text?: string; readonly failure?: string | null}): void => {
        newOf.value = {...newOf.value, [chapter]: {...(newOf.value[chapter] ?? {text: "", failure: null}), ...patch}};
    };
    const current = computed(() => (chapterId.value === null ? undefined : newOf.value[chapterId.value]));
    const addBusy = ref(false);
    async function addNew(): Promise<void> {
        const chapter = chapterId.value;
        const words = current.value?.text.trim() ?? "";
        if (chapter === null || words === "" || addBusy.value) return;
        // 视角同这一章最后一条：换人讲的时候在“编辑更多”里改。
        const state = store.beatState(options.line.value ?? undefined);
        const perspective = state?.tellings.filter((telling) => telling.chapterId === chapter).sort((a, b) => a.order - b.order).at(-1)?.perspectiveId || null;
        addBusy.value = true;
        patchNew(chapter, {failure: null});
        try {
            const wrote = await write(text("cheat.addBeat"), text("cheat.addBeatDone"), (ctx) => composeCreateBeatInChapter(ctx, {text: words, chapter, perspective}));
            if (wrote.ok) patchNew(chapter, {text: ""});
            else {
                // 原因写在这一格下面，底栏不再说一遍。
                failure.value = null;
                patchNew(chapter, {failure: wrote.reason});
            }
        } finally {
            addBusy.value = false;
        }
    }

    async function step(kind: "undo" | "redo"): Promise<void> {
        // 只读时不碰栈：写不进去的一步会被 store 从栈里拿掉，恢复连接后就再也撤销不了。
        if (blocked.value !== null || stepping.value !== null) return;
        const before = store.notice.value?.id;
        stepping.value = kind === "undo" && canUndo.value ? text("cheat.takingBack") : "";
        failure.value = null;
        try {
            await store[kind]("chapter-cheat");
            const after = store.notice.value?.id;
            if (after !== undefined && after !== before) noticeId.value = after;
        } finally {
            stepping.value = null;
        }
        await nextTick();
    }

    function leave(): void {
        editing.value = null;
        aside.value = null;
        asking += 1;
        waiting.value = null;
        failure.value = null;
        noticeId.value = null;
    }

    return {
        reply: computed(() => (reply.value?.text === "" ? null : reply.value)),
        editing, saving, aside, addBusy,
        adding: computed(() => current.value?.text ?? ""),
        addFailure: computed(() => current.value?.failure ?? null),
        edit: (beat, words) => (editing.value = {beat, text: words}),
        stopEdit: () => (editing.value = null),
        saveText,
        reorder: async (beat, before) => {
            const chapter = chapterId.value;
            if (chapter !== null) await write(text("cheat.reorder"), text("cheat.reordered"), (ctx) => composeReorderItem(ctx, {chapter, beatId: beat, before}));
        },
        moveTo: async (beat, to, at, label) => {
            const chapter = chapterId.value;
            if (chapter !== null) await write(text("cheat.toOtherChapter"), text("cheat.movedTo", {chapter: label}), (ctx) => composeMoveItemToChapter(ctx, {chapter, beatId: beat, to, at}));
        },
        setKey: async (beat, on) => {
            const chapter = chapterId.value;
            if (chapter !== null) await write(text(on ? "cheat.setKey" : "cheat.unsetKey"), text(on ? "cheat.keySet" : "cheat.keyUnset"), (ctx) => composeSetItemKey(ctx, {chapter, beatId: beat, on}));
        },
        setAside,
        confirmAside: async () => {
            const beat = aside.value?.change;
            aside.value = null;
            if (beat !== undefined) await setAsideNow(beat);
        },
        cancelAside: () => (aside.value = null),
        typeNew: (words) => {
            if (chapterId.value !== null) patchNew(chapterId.value, {text: words, failure: null});
        },
        addNew,
        step,
        leave,
        reset: () => {
            leave();
            newOf.value = {};
            done.value = null;
        },
    };
}
