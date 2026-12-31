/**
 * “本章剧情”里写到一半、还没按下存的字在本机留的一份：记一条、正在改的那句、作者注释、读者惦记、不能说破（docs/specs/plot/author-ui.md 输出 27、35、39）。
 * 刷新、关页以后再开，字还在原来那一格里，等作者自己存。粗纲自动存，另有一份（`draft-keep.ts`），留法相同。
 */

import {watch} from "vue";

import {Type} from "typebox";
import type {Static} from "typebox";
import {Value} from "typebox/value";

import type {CheatSession} from "./chapter-cheat-session";
import {windowKeep} from "./draft-keep";
import type {KeepLocks, KeepStorage, WindowKeep} from "./draft-keep";
import {noteDirty} from "./use-outline-notes";

const NoteSchema = Type.Object({
    on: Type.Union([
        Type.Object({kind: Type.Literal("chapter")}),
        Type.Object({kind: Type.Literal("beat"), beat: Type.String()}),
        Type.Object({kind: Type.Literal("group"), scene: Type.Union([Type.String(), Type.Null()]), beats: Type.Array(Type.String())}),
    ]),
    edit: Type.Union([Type.Object({id: Type.String(), seen: Type.String()}), Type.Null()]),
    text: Type.String(),
    theirs: Type.Optional(Type.String()),
});
const WordsSchema = Type.Object({
    adding: Type.Optional(Type.String()),
    /** 拍的 id 到那句写成了什么。 */
    editing: Type.Optional(Type.Record(Type.String(), Type.String())),
    /** 别的几个框，键是 `CheatSession.typing` 去掉章的前一半。 */
    typing: Type.Optional(Type.Record(Type.String(), Type.String())),
    notes: Type.Optional(Type.Record(Type.String(), NoteSchema)),
});
type KeptWords = Static<typeof WordsSchema>;

export const localTypingKeep = (project: string, storage?: KeepStorage | null, locks?: KeepLocks | null): WindowKeep<KeptWords> => windowKeep(`nbook.plot.typing:${project}:`, (value) => Value.Check(WordsSchema, value), storage, locks);

type Words = Pick<CheatSession, "adding" | "editing" | "typing" | "notes">;

function byChapter(session: Words): ReadonlyMap<string, KeptWords> {
    const all = new Map<string, {adding?: string; editing?: Record<string, string>; typing?: Record<string, string>; notes?: NonNullable<KeptWords["notes"]>}>();
    const of = (chapter: string) => all.get(chapter) ?? all.set(chapter, {}).get(chapter)!;
    for (const [chapter, {text}] of Object.entries(session.adding.value)) if (text !== "") of(chapter).adding = text;
    for (const [beat, {chapter, text}] of Object.entries(session.editing.value)) (of(chapter).editing ??= {})[beat] = text;
    for (const [key, text] of Object.entries(session.typing.value)) {
        const cut = key.indexOf(":");
        (of(key.slice(cut + 1)).typing ??= {})[key.slice(0, cut)] = text;
    }
    for (const [key, draft] of Object.entries(session.notes.value)) {
        if (!noteDirty(draft)) continue;
        const {chapter, on, edit, text, theirs} = draft;
        (of(chapter).notes ??= {})[key] = {on: on.kind === "group" ? {...on, beats: [...on.beats]} : on, edit, text, ...(theirs === undefined ? {} : {theirs})};
    }
    return all;
}

/** 边写边留；`active` 为假（作品关了、整份作废）时不动已经留下的。`recover` 接上关掉的窗口留下的，这个窗口里那一格已经有字时不接。 */
export function keepTypedWords(session: Words, keep: WindowKeep<KeptWords>, active: () => boolean): {recover(): void; stop(): void} {
    const kept = new Map<string, string>();
    const stop = watch([session.adding, session.editing, session.typing, session.notes], () => {
        if (!active()) return;
        const now = byChapter(session);
        for (const chapter of new Set([...kept.keys(), ...now.keys()])) {
            const words = now.get(chapter) ?? null;
            const written = words === null ? "" : JSON.stringify(words);
            if ((kept.get(chapter) ?? "") === written) continue;
            keep.set(chapter, words);
            if (words === null) kept.delete(chapter);
            else kept.set(chapter, written);
        }
    }, {flush: "sync"});
    return {
        stop,
        recover: () => keep.recover((chapter, words) => {
            const mine = byChapter(session).get(chapter);
            const taken = (mine?.adding !== undefined && words.adding !== undefined)
                || Object.keys(words.editing ?? {}).some((beat) => mine?.editing?.[beat] !== undefined)
                || Object.keys(words.typing ?? {}).some((box) => mine?.typing?.[box] !== undefined)
                || Object.keys(words.notes ?? {}).some((key) => mine?.notes?.[key] !== undefined);
            if (taken) return Promise.resolve(false);
            if (words.adding !== undefined) session.adding.value = {...session.adding.value, [chapter]: {text: words.adding, failure: null}};
            session.editing.value = {...session.editing.value, ...Object.fromEntries(Object.entries(words.editing ?? {}).map(([beat, text]) => [beat, {chapter, text}]))};
            session.typing.value = {...session.typing.value, ...Object.fromEntries(Object.entries(words.typing ?? {}).map(([box, text]) => [`${box}:${chapter}`, text]))};
            session.notes.value = {...session.notes.value, ...Object.fromEntries(Object.entries(words.notes ?? {}).map(([key, draft]) => [key, {chapter, ...draft}]))};
            return Promise.resolve(true);
        }),
    };
}
