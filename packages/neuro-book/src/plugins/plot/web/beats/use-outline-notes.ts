/**
 * 细纲上的作者注释在界面里怎么写、改、删（docs/specs/plot/author-ui.md 输出 39，存法与失败见 docs/specs/plot/outline.md 输出 6 到 11）。
 * 写到一半的在窗口里留一份（`CheatSession.notes`），换章、关面板、刷新以后还开着；按“记下”才写进作品。细纲页与节拍展开的那一条看同一份。
 */

import {computed, shallowRef, watch} from "vue";
import type {Ref} from "vue";

import {composeAddOutlineNote, composeDeleteOutlineNote, composeEditOutlineNote} from "../../core/outline/note-writes";
import type {NoteTarget} from "../../core/outline/note-writes";
import type {AuthorOutputs} from "../author";
import type {PlotText} from "../text";
import type {CheatSession, NoteDraft} from "./chapter-cheat-session";
import type {ChapterWrites} from "./use-chapter-writes";

type Outline = AuthorOutputs["chapterOutline"];
/** 节拍与细纲两处都能写，是同一份；光标进点的那一处。 */
export type NotePlace = "outline" | "beats";
export type OpenNote = NoteDraft & {readonly key: string};

export interface OutlineNotes {
    /** 这一章正写着、正改着的，与刚存下、细纲还没读回来的（`stored`）。 */
    readonly open: Readonly<Ref<readonly OpenNote[]>>;
    /** 正在存的那几条。 */
    readonly busy: Readonly<Ref<ReadonlySet<string>>>;
    /** 没写成的原因，写在那一条下面。 */
    readonly failures: Readonly<Ref<Readonly<Record<string, string>>>>;
    /** 光标要去的那一条；每次都换一个对象。 */
    readonly called: Readonly<Ref<{readonly key: string; readonly at: NotePlace} | null>>;
    /** 一条注释画在页面上时用的键：在这里写下的，写的时候与存下以后是同一个，框原地变成字，不收掉再长出来。 */
    keyOf(note: string): string;
    write(on: NoteTarget, at: NotePlace): void;
    edit(note: {readonly id: string; readonly text: string}, at: NotePlace): void;
    /** 光标回到已经开着的那一条。 */
    focus(key: string, at: NotePlace): void;
    type(key: string, text: string): void;
    save(key: string): Promise<void>;
    /** 放弃这一条里没存的字。 */
    cancel(key: string): void;
    remove(note: {readonly id: string; readonly text: string}): Promise<void>;
}

/** 有没有作者自己打的、还没存的字。 */
export const noteDirty = (draft: NoteDraft): boolean => draft.stored === undefined && draft.text.trim() !== "" && draft.text !== (draft.edit?.seen ?? "");

const placeKey = (on: NoteTarget): string => (on.kind === "chapter" ? "chapter" : on.kind === "beat" ? `beat/${on.beat}` : `group/${on.scene ?? on.beats[0] ?? ""}`);

export function useOutlineNotes(options: {
    readonly session: Pick<CheatSession, "notes">;
    readonly chapterId: Readonly<Ref<string | null>>;
    /** 这一章的细纲；还没读到、手上是上一章的时为 null。 */
    readonly outline: () => Outline | null;
    readonly blocked: Readonly<Ref<string | null>>;
    readonly write: ChapterWrites["write"];
    readonly text: PlotText;
}): OutlineNotes {
    const {chapterId, text} = options;
    const all = options.session.notes;
    const busy = shallowRef<ReadonlySet<string>>(new Set());
    const failures = shallowRef<Readonly<Record<string, string>>>({});
    const called = shallowRef<{readonly key: string; readonly at: NotePlace} | null>(null);
    const born = new Map<string, string>();

    const put = (key: string, draft: NoteDraft | null): void => {
        const {[key]: _, ...rest} = all.value;
        all.value = draft === null ? rest : {...rest, [key]: draft};
    };
    const fail = (key: string, reason: string | null): void => {
        const {[key]: _, ...rest} = failures.value;
        failures.value = reason === null ? rest : {...rest, [key]: reason};
    };
    /** 开了没写字的收掉；写了字的、存着的留着。 */
    const sweep = (but: string | null): void => {
        const kept = Object.entries(all.value).filter(([key, draft]) => key === but || draft.stored !== undefined || busy.value.has(key) || noteDirty(draft));
        if (kept.length < Object.keys(all.value).length) all.value = Object.fromEntries(kept);
    };
    function open(key: string, make: () => NoteDraft, at: NotePlace): void {
        if (options.blocked.value !== null) return;
        sweep(key);
        if (all.value[key] === undefined || all.value[key].stored !== undefined) put(key, make());
        called.value = {key, at};
    }

    // 存下以后细纲要重读才有这一条：读到之前照刚写的字画，不先收掉再出来。
    watch([options.outline, all], ([outline]) => {
        if (outline === null) return;
        const notes = new Map([...outline.notes, ...outline.unplaced, ...outline.groups.flatMap((group) => [...group.notes, ...group.beats.flatMap((beat) => beat.notes)])].map((note) => [note.id, note.text]));
        for (const [key, draft] of Object.entries(all.value)) {
            if (draft.stored === undefined || draft.chapter !== outline.chapter) continue;
            if (notes.get(draft.stored.id) === draft.text || outline.version > draft.stored.version) put(key, null);
        }
    }, {flush: "sync"});
    watch(chapterId, () => {
        sweep(null);
        failures.value = {};
        called.value = null;
    });

    /** 别处刚写过别的什么时会被拒一次，那时最新的已经读回来：再来一次，改的还是不是作者看到的那一版由组合函数核对，不会盖掉别人的字。 */
    const write: ChapterWrites["write"] = async (...given) => {
        const wrote = await options.write(...given);
        return !wrote.ok && wrote.code === "version-conflict" ? options.write(...given) : wrote;
    };
    async function save(key: string): Promise<void> {
        const draft = all.value[key];
        if (draft === undefined || busy.value.has(key) || options.blocked.value !== null) return;
        const words = draft.text.trim();
        if (words === "" || (draft.edit !== null && words === draft.edit.seen)) {
            put(key, null);
            return;
        }
        fail(key, null);
        busy.value = new Set([...busy.value, key]);
        const before = options.outline()?.version ?? 0;
        const {edit} = draft;
        const wrote = edit === null
            ? await write(text("cheat.note.write"), text("cheat.note.written"), (ctx) => composeAddOutlineNote(ctx, {chapter: draft.chapter, on: draft.on, text: words}), {quiet: true})
            : await write(text("cheat.note.change"), text("cheat.note.changed"), (ctx) => composeEditOutlineNote(ctx, {id: edit.id, seen: edit.seen, text: words}), {quiet: true});
        busy.value = new Set([...busy.value].filter((other) => other !== key));
        const now = all.value[key];
        if (now === undefined) return;
        if (wrote.ok) {
            const id = edit?.id ?? (wrote.createdId === undefined ? undefined : wrote.ids?.[wrote.createdId]);
            if (id !== undefined) born.set(id, key);
            // 存的途中又接着写的：后来的字留着，算是在改刚存下的这一条。
            if (id !== undefined && now.text !== draft.text) put(key, {...now, edit: {id, seen: words}});
            else put(key, id === undefined ? null : {...now, text: words, stored: {id, version: before}});
            return;
        }
        fail(key, wrote.reason);
        if (edit === null) return;
        if (wrote.code === "note-changed") {
            const theirs = (wrote.failure as {readonly params?: {readonly text?: unknown}} | undefined)?.params?.text;
            // 看过那边的字再存一次，就是留下这里的。
            if (typeof theirs === "string") put(key, {...now, edit: {id: edit.id, seen: theirs}, theirs});
        } else if (wrote.code === "not-found") {
            put(key, {...now, edit: null, on: {kind: "chapter"}});
            fail(key, text("cheat.note.gone"));
        }
    }

    return {
        open: computed(() => Object.entries(all.value).filter(([, draft]) => draft.chapter === chapterId.value).map(([key, draft]) => ({key, ...draft}))),
        busy, failures, called,
        keyOf: (note) => born.get(note) ?? note,
        write: (on, at) => {
            const chapter = chapterId.value;
            if (chapter !== null) open(freshKey(all.value, `${chapter}/${placeKey(on)}`, born), () => ({chapter, on, edit: null, text: ""}), at);
        },
        edit: (note, at) => {
            const chapter = chapterId.value;
            if (chapter !== null) open(born.get(note.id) ?? note.id, () => ({chapter, on: {kind: "chapter"}, edit: {id: note.id, seen: note.text}, text: note.text}), at);
        },
        focus: (key, at) => (called.value = {key, at}),
        type: (key, words) => {
            const draft = all.value[key];
            if (draft === undefined || draft.stored !== undefined) return;
            put(key, {...draft, text: words});
        },
        save,
        cancel: (key) => {
            put(key, null);
            fail(key, null);
        },
        remove: async (note) => {
            const key = born.get(note.id) ?? note.id;
            const wrote = await write(text("cheat.note.remove"), text("cheat.note.removed"), (ctx) => composeDeleteOutlineNote(ctx, {id: note.id, seen: note.text}));
            if (wrote.ok && all.value[key]?.edit?.id === note.id) put(key, null);
        },
    };
}

/** 新写一条用的键：这一处正写着的就是它；前几条已经存下、还占着键时往后数一个。 */
function freshKey(all: Readonly<Record<string, NoteDraft>>, base: string, born: ReadonlyMap<string, string>): string {
    const used = new Set(born.values());
    for (let at = 0; ; at += 1) {
        const key = at === 0 ? base : `${base}~${String(at)}`;
        const now = all[key];
        if (now === undefined ? !used.has(key) : now.edit === null && now.stored === undefined) return key;
    }
}
