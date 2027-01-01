/**
 * “本章剧情”里的写入与撤回（docs/specs/plot/author-ui.md 输出 27、35）。撤销栈与因果网、章节编排共用；这里只记“刚在这里做的那一步”，
 * 栈顶还是它时底栏才给“撤回”，不然收回的就是别处的改动。
 */

import {computed, nextTick, ref, shallowRef, watch} from "vue";
import type {Ref} from "vue";

import type {ChapterChange} from "../../core/author/chapter-changes";
import {composeSetBeatText} from "../../core/beats/beats";
import {becomesIdea, composeMoveItemToChapter, composeReorderItem, composeSetAsideItem, composeSetItemKey, composeJoinSceneInPlace} from "../../core/beats/chapter-items";
import {composeRemoveFromScene} from "../../core/beats/scenes";
import {composeCreateBeatInChapter} from "../../core/beats/tellings";
import type {PlotText} from "../text";
import type {CheatSession} from "./chapter-cheat-session";
import type {PlotBeatsSharedStore, WorldWriteOutcome, WorldWriteRequest} from "./shared-store";

export interface ChapterReply {
    readonly text: string;
    readonly tone: "info" | "warn";
    /** 再撤一步会收回什么；没有能撤的，或栈顶是别处写的一步时为 null。 */
    readonly undo: string | null;
}

/** 一次写入的结果；没去写（没有章、只读）时没有 `code`。 */
export type ChapterWrote = {readonly ok: true} & Partial<Pick<Extract<WorldWriteOutcome, {readonly ok: true}>, "ids" | "createdId">> | ({readonly ok: false; readonly reason: string; readonly code?: string; readonly failure?: unknown});

export interface ChapterWrites {
    /** 写一次；写成时底栏说 `said`、能撤回。`quiet` 是没写成时底栏不说：原因写在作者正写着的地方旁边。 */
    write(label: string, said: string, compose: WorldWriteRequest["compose"], options?: {readonly quiet?: boolean}): Promise<ChapterWrote>;
    /** 底栏里说刚做了什么；换章、别处又写了以后没有。 */
    readonly reply: Readonly<Ref<ChapterReply | null>>;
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
    /** 框里正写着的字。换章、关面板时照它存，不靠失焦：框连同焦点一起拿掉时不一定有失焦。 */
    typeEdit(words: string): void;
    stopEdit(): void;
    saveText(beat: string, words: string): Promise<void>;
    reorder(beat: string, before: string | null): Promise<void>;
    moveTo(beat: string, to: string, at: "start" | "end", label: string): Promise<void>;
    /** 设为这一章的重点，或取消。 */
    setKey(beat: string, on: boolean): Promise<void>;
    /** 归进一场；null 是拿出它在的那一场。`title` 是那一场的名字，写在底栏。 */
    setScene(beat: string, scene: string | null, title: string): Promise<void>;
    setAside(beat: string): Promise<void>;
    confirmAside(): Promise<void>;
    cancelAside(): void;
    typeNew(words: string): void;
    /** 记下写着的那一条；返回记没记成。 */
    addNew(): Promise<boolean>;
    step(kind: "undo" | "redo"): Promise<void>;
    /** 离开一章（换章、关面板）：正在改的那句存下，回话与要核对的收起；记一条里没存的字留在原来那一章。 */
    leave(): void;
    /** 底栏上那句回话说完了：作者已经接着做别的。 */
    hush(): void;
    reset(): void;
}

interface Place {
    readonly chapter: string;
    readonly line: string;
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
    /** 写到一半的字放在窗口里，关掉面板再打开还在。 */
    readonly session: Pick<CheatSession, "adding" | "editing" | "typing" | "notes">;
}): ChapterWrites {
    const {store, chapterId, blocked, text} = options;
    const done = shallowRef<{readonly chapter: string; readonly revision: string; readonly text: string} | null>(null);
    const failure = shallowRef<{readonly chapter: string; readonly text: string} | null>(null);
    const editing = shallowRef<{readonly beat: string; readonly text: string} | null>(null);
    /** 正在改的那句写到哪了，与它在哪一章、按哪条线：存的时候面板可能已经换了章。 */
    let typing: {words: string; readonly from: string; readonly at: Place} | null = null;
    /** 没存进作品的那几句；写着的时候就记，刷新也不丢（`typing-keep.ts`）。 */
    const unsaved = options.session.editing;
    const keepEdit = (beat: string, kept: {readonly chapter: string; readonly text: string} | null): void => {
        const {[beat]: _, ...rest} = unsaved.value;
        unsaved.value = kept === null ? rest : {...rest, [beat]: kept};
    };
    /** 正在存的那几句：没存完之前不当成没存上的。 */
    const sending = shallowRef<ReadonlySet<string>>(new Set());
    const saving = shallowRef<{readonly beat: string; readonly text: string} | null>(null);
    const aside = shallowRef<ChapterChange | null>(null);
    /** 从这里撤销、重做以后 store 说的那句。自己留一份：那边几秒就收，这里要留着“撤回”接着往前撤。 */
    const stepped = shallowRef<{readonly chapter: string; readonly text: string; readonly tone: "info" | "warn"} | null>(null);
    /** 正在收回：store 先出栈、写完才给提示，中间留着原来那句，底栏不闪。 */
    const stepping = shallowRef<string | null>(null);

    /** 先收起之前正在看它改了什么设定；换章、又点了别的一条时作废。 */
    const waiting = shallowRef<{readonly chapter: string; readonly text: string} | null>(null);
    let asking = 0;

    const here = (): Place | null => (chapterId.value === null || options.line.value === null ? null : {chapter: chapterId.value, line: options.line.value});
    /** 写一次；写成时底栏说 `said`，写不成时说原因。返回写没写成。 */
    async function write(label: string, said: string, compose: WorldWriteRequest["compose"], at: Place | null = here()): Promise<ChapterWrote> {
        if (at === null) return {ok: false, reason: ""};
        const {chapter, line} = at;
        if (blocked.value !== null) return {ok: false, reason: blocked.value};
        failure.value = null;
        stepped.value = null;
        const outcome = await store.runWorldWrite({label, origin: "chapter-cheat", line, compose});
        if (!outcome.ok) {
            failure.value = {chapter, text: outcome.reason};
            return outcome;
        }
        if (outcome.revisionId !== undefined) done.value = {chapter, revision: outcome.revisionId, text: said};
        return outcome;
    }

    /** 栈顶那一步是不是在这个面板里写的：别处写的不从这里收回，作者看不见收回了什么。 */
    const undoable = computed(() => {
        const top = store.past.value.at(-1);
        return top?.kind === "world" && top.origin === "chapter-cheat" ? top : null;
    });
    const reply = computed((): ChapterReply | null => {
        const say = (said: string, tone: "info" | "warn" = "info", undo: string | null = null): ChapterReply => ({text: said, tone, undo});
        if (stepping.value !== null) return stepping.value === "" ? null : say(stepping.value);
        for (const [item, tone] of [[waiting.value, "info"], [failure.value, "warn"]] as const) if (item !== null && item.chapter === chapterId.value) return say(item.text, tone);
        if (stepped.value !== null && stepped.value.chapter === chapterId.value) return say(stepped.value.text, stepped.value.tone, undoable.value?.label ?? null);
        return done.value !== null && done.value.chapter === chapterId.value && undoable.value?.revisionId === done.value.revision ? say(done.value.text, "info", undoable.value.label) : null;
    });

    async function saveText(beat: string, words: string): Promise<void> {
        const at = typing?.at ?? here();
        typing = null;
        if (editing.value?.beat === beat) editing.value = null;
        const mine = {beat, text: words};
        saving.value = mine;
        if (at !== null) keepEdit(beat, {chapter: at.chapter, text: words});
        sending.value = new Set([...sending.value, beat]);
        const wrote = await write(text("cheat.editLine"), text("cheat.savedLine"), (ctx) => composeSetBeatText(ctx, beat, words), at);
        if (saving.value === mine) saving.value = null;
        // 存的途中又改了同一句的，留着后来的字。
        if (wrote.ok && unsaved.value[beat]?.text === words) keepEdit(beat, null);
        sending.value = new Set([...sending.value].filter((other) => other !== beat));
    }
    function edit(beat: string, words: string, from = words): void {
        const at = here();
        if (at === null) return;
        typing = {words, from, at};
        editing.value = {beat, text: words};
    }
    /** 这一章有没存上的、上次没写完的一句，又没在改别的：框带着作者写的字再打开。 */
    watch(() => {
        const at = here();
        if (at === null || editing.value !== null) return null;
        return Object.keys(unsaved.value).find((beat) => unsaved.value[beat]!.chapter === at.chapter && !sending.value.has(beat)) ?? null;
    }, (beat) => {
        if (beat === null) return;
        const [kept, now] = [unsaved.value[beat]!.text, store.snapshot.value?.changes.find((item) => item.id === beat)?.text];
        // 拍已经不在了，或作品里已经是这句：不用再改。
        if (now === undefined || now === kept) keepEdit(beat, null);
        else edit(beat, kept, now);
    }, {immediate: true});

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

    const newOf = options.session.adding;
    const patchNew = (chapter: string, patch: {readonly text?: string; readonly failure?: string | null}): void => {
        newOf.value = {...newOf.value, [chapter]: {...(newOf.value[chapter] ?? {text: "", failure: null}), ...patch}};
    };
    const current = computed(() => (chapterId.value === null ? undefined : newOf.value[chapterId.value]));
    const addBusy = ref(false);
    async function addNew(): Promise<boolean> {
        const chapter = chapterId.value;
        const words = current.value?.text.trim() ?? "";
        if (chapter === null || words === "" || addBusy.value) return false;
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
            return wrote.ok;
        } finally {
            addBusy.value = false;
        }
    }

    async function step(kind: "undo" | "redo"): Promise<void> {
        // 只读时不碰栈：写不进去的一步会被 store 从栈里拿掉，恢复连接后就再也撤销不了。
        if (blocked.value !== null || stepping.value !== null) return;
        const [before, chapter] = [store.notice.value?.id, chapterId.value];
        stepping.value = kind === "undo" && undoable.value !== null ? text("cheat.takingBack") : "";
        failure.value = null;
        try {
            await store[kind]("chapter-cheat");
            const after = store.notice.value;
            if (after !== null && after.id !== before && chapter !== null) stepped.value = {chapter, text: after.text, tone: after.tone};
        } finally {
            stepping.value = null;
        }
        await nextTick();
    }

    function leave(): void {
        const open = editing.value;
        if (open !== null && typing !== null && typing.words.trim() !== "" && typing.words.trim() !== typing.from) void saveText(open.beat, typing.words.replace(/\s*\n\s*/gu, " ").trim());
        typing = null;
        editing.value = null;
        aside.value = null;
        asking += 1;
        waiting.value = null;
        failure.value = null;
        stepped.value = null;
    }

    return {
        write: async (label, said, compose, {quiet = false} = {}) => {
            const wrote = await write(label, said, compose);
            if (!wrote.ok && quiet) failure.value = null;
            return wrote;
        },
        reply,
        editing, saving, aside, addBusy,
        adding: computed(() => current.value?.text ?? ""),
        addFailure: computed(() => current.value?.failure ?? null),
        edit,
        typeEdit: (words) => {
            if (typing === null || editing.value === null) return;
            typing.words = words;
            keepEdit(editing.value.beat, words.trim() === "" || words.trim() === typing.from ? null : {chapter: typing.at.chapter, text: words});
        },
        stopEdit: () => {
            if (editing.value !== null) keepEdit(editing.value.beat, null);
            typing = null;
            editing.value = null;
        },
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
        setScene: async (beat, scene, title) => {
            if (scene === null) await write(text("cheat.leaveScene"), text("cheat.leftScene", {title}), (ctx) => composeRemoveFromScene(ctx, beat));
            else await write(text("cheat.joinScene"), text("cheat.joinedScene", {title}), (ctx, preview) => composeJoinSceneInPlace(ctx, {beatId: beat, scene}, preview));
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
        hush: () => {
            done.value = null;
            failure.value = null;
            stepped.value = null;
        },
        reset: () => {
            typing = null;
            leave();
            unsaved.value = {};
            newOf.value = {};
            options.session.typing.value = {};
            options.session.notes.value = {};
            done.value = null;
        },
    };
}
