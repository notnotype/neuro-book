/**
 * 细纲里作者写的注释现在挂在哪（docs/specs/plot/outline.md 输出 6 到 8）。
 *
 * 注释是插件记录，只记写下时挂的对象；细纲是算出来的，场会散、拍会挪，所以每次读都重新找它该在的地方。找不到时不丢，列进“没处挂”。
 * 要守住的一条：没删的注释，总在某一章的细纲里看得到。
 */

import {compareIds, resolveRecord} from "@notnotype/nb-canon/schema";
import type {CanonReadView, StoryChange} from "@notnotype/nb-canon/schema";

import {RECORD_IDS} from "../../shared/declarations";
import {beatSceneIdOf} from "../beats/checks";
import {chapterTellingsView, recordMapOf} from "../beats/read";
import type {BeatSceneData} from "../beats/types";
import {isStoryTelling} from "../change-index";
import {perViewCache} from "../view-cache";

/** 注释记录的载荷（`nbook.plot.outlineNote`）。 */
export interface OutlineNoteData {
    readonly text: string;
    readonly chapter: string;
    readonly beat?: string;
    readonly scene?: string;
    readonly beats?: readonly string[];
}

/** 写下时挂在哪。场名、拍的原话取现在还留着的（删掉的也还留着文字），所以没处挂时也说得清它原来在哪。 */
export interface OutlineNoteOrigin {
    readonly kind: "chapter" | "scene" | "loose" | "beat";
    /** 当时那一场的名字；不是作者定的场为 null。 */
    readonly title: string | null;
    /** 当时那一拍，或那一组的几拍。 */
    readonly beats: readonly {readonly beat: string; readonly text: string}[];
}

export interface OutlineNote {
    readonly id: string;
    readonly text: string;
    readonly origin: OutlineNoteOrigin;
    /** 原来那一场没了，现在跟着当时那几拍所在的一组。 */
    readonly moved: boolean;
}

export interface UnplacedNote extends Omit<OutlineNote, "moved"> {
    /** 拍都删了、拍还在但哪一章都不讲了、它写的那一章删了。 */
    readonly why: "deleted" | "untold" | "chapterGone";
}

/** 一条注释该在哪一章、跟着什么。 */
export interface NoteHome {
    readonly chapter: string;
    readonly by: "chapter" | "beat" | "scene" | "beats";
}

/** 一拍讲在哪几章，按章序。 */
export type ToldIn = (beat: string) => readonly string[];

const beatsOf = (data: OutlineNoteData): readonly string[] => (data.beat !== undefined ? [data.beat] : (data.beats ?? []));
/** 记录能由 Agent 直接写：什么都没挂、或挂了个空的，都当整章的。 */
const onChapter = (data: OutlineNoteData): boolean => data.scene === undefined && beatsOf(data).length === 0;

/** 没删的注释，按写下的先后。 */
export function outlineNotes(view: CanonReadView): readonly {readonly id: string; readonly data: OutlineNoteData}[] {
    return view.records(RECORD_IDS.outlineNote).map(({id, data}) => ({id, data: data as OutlineNoteData})).sort((a, b) => compareIds(a.id, b.id));
}

/** 只看记着的讲述，不问在哪条线上看得到：写入时用它找注释原来在哪、改完在哪。 */
export function toldChapters(view: CanonReadView, change: Pick<StoryChange, "status" | "told"> | undefined): readonly string[] {
    if (change === undefined || change.status === "undone") return [];
    const told = new Set(change.told.flatMap((telling) => (isStoryTelling(telling) && telling.chapter !== undefined ? [telling.chapter] : [])));
    return view.chapters.filter((chapter) => told.has(chapter));
}

const members = perViewCache<ReadonlyMap<string, readonly string[]>>();
/** 每一场的拍；场并到别的场以后按并进去的那一场算。 */
function sceneMembers(view: CanonReadView): ReadonlyMap<string, readonly string[]> {
    return members(view, "", () => {
        const scenes = recordMapOf(view, RECORD_IDS.beatScene);
        const found = new Map<string, string[]>();
        for (const change of view.allChanges()) {
            const id = beatSceneIdOf(change);
            const scene = id === null ? null : resolveRecord(scenes, id);
            if (scene === null || scene.state === "deleted") continue;
            found.set(scene.record.id, [...(found.get(scene.record.id) ?? []), change.id]);
        }
        return found;
    });
}

/** 注释记的那一场现在是哪一场；没记、或那一场没了为 null。 */
export function liveNoteScene(view: CanonReadView, data: OutlineNoteData): string | null {
    if (data.scene === undefined) return null;
    const resolved = resolveRecord(recordMapOf(view, RECORD_IDS.beatScene), data.scene);
    return resolved.state === "deleted" ? null : resolved.record.id;
}

export function noteHome(view: CanonReadView, data: OutlineNoteData, toldIn: ToldIn): NoteHome | null {
    const prefer = (chapters: readonly string[], by: NoteHome["by"]): NoteHome | null => {
        const chapter = chapters.includes(data.chapter) ? data.chapter : chapters[0];
        return chapter === undefined ? null : {chapter, by};
    };
    if (data.beat !== undefined) return prefer(toldIn(data.beat), "beat");
    if (onChapter(data)) return view.chapters.includes(data.chapter) ? {chapter: data.chapter, by: "chapter"} : null;
    const scene = liveNoteScene(view, data);
    if (scene !== null) {
        const told = new Set((sceneMembers(view).get(scene) ?? []).flatMap(toldIn));
        const home = prefer(view.chapters.filter((chapter) => told.has(chapter)), "scene");
        if (home !== null) return home;
    }
    // 那一场没了：跟着当时那几拍。原来那一章还讲到其中一拍就留在原来那一章，否则去讲到最多的一章。
    const count = new Map<string, number>();
    for (const chapter of beatsOf(data).flatMap(toldIn)) count.set(chapter, (count.get(chapter) ?? 0) + 1);
    const most = Math.max(0, ...count.values());
    return prefer(count.has(data.chapter) ? [data.chapter] : view.chapters.filter((chapter) => count.get(chapter) === most), "beats");
}

// ── 读 ──

interface PlacedNotes {
    /** 每一章的注释。 */
    readonly byChapter: ReadonlyMap<string, readonly {readonly note: OutlineNote; readonly data: OutlineNoteData; readonly by: NoteHome["by"]}[]>;
    readonly unplaced: readonly {readonly note: UnplacedNote; readonly chapter: string}[];
}

const placed = perViewCache<PlacedNotes>();
/** 全书的注释各在哪。一拍在这一章讲的随便哪条线上看得到就算讲到：看主线时不把支线的注释当成没处挂。 */
export function placedNotes(view: CanonReadView): PlacedNotes {
    return placed(view, "", () => {
        const notes = outlineNotes(view);
        const seen = new Map<string, ReadonlySet<string>>();
        const seenIn = (chapter: string): ReadonlySet<string> => {
            const known = seen.get(chapter);
            if (known !== undefined) return known;
            const lines = new Set(view.chapterLines(chapter).map((segment) => view.readingLine(segment.line)));
            const beats = new Set([...lines].flatMap((line) => {
                const on = line === view.line ? view : view.onLine(line);
                return "code" in on ? [] : chapterTellingsView(on, chapter).map((item) => item.changeId);
            }));
            seen.set(chapter, beats);
            return beats;
        };
        const toldIn: ToldIn = (beat) => toldChapters(view, view.object({kind: "change", id: beat}) as StoryChange | undefined).filter((chapter) => seenIn(chapter).has(beat));
        const byChapter = new Map<string, {note: OutlineNote; data: OutlineNoteData; by: NoteHome["by"]}[]>();
        const unplaced: {note: UnplacedNote; chapter: string}[] = [];
        for (const {id, data} of notes) {
            const home = noteHome(view, data, toldIn);
            const origin = originOf(view, data);
            if (home === null) unplaced.push({note: {id, text: data.text, origin, why: whyUnplaced(view, data)}, chapter: data.chapter});
            else byChapter.set(home.chapter, [...(byChapter.get(home.chapter) ?? []), {note: {id, text: data.text, origin, moved: home.by === "beats" && data.scene !== undefined}, data, by: home.by}]);
        }
        return {byChapter, unplaced};
    });
}

/** 没处挂、归在这一章看的注释。它写的那一章也删了时没有哪一章能归，每一章都列，免得找不到。 */
export function unplacedIn(view: CanonReadView, chapter: string): readonly UnplacedNote[] {
    return placedNotes(view).unplaced.filter((item) => item.chapter === chapter || !view.chapters.includes(item.chapter)).map((item) => item.note);
}

function originOf(view: CanonReadView, data: OutlineNoteData): OutlineNoteOrigin {
    const scene = data.scene === undefined ? undefined : view.object({kind: "record", id: data.scene}) as {readonly data: BeatSceneData} | undefined;
    return {
        kind: data.beat !== undefined ? "beat" : onChapter(data) ? "chapter" : data.scene === undefined ? "loose" : "scene",
        title: scene?.data.title ?? null,
        beats: beatsOf(data).flatMap((beat) => {
            const change = view.object({kind: "change", id: beat}) as StoryChange | undefined;
            return change === undefined ? [] : [{beat, text: change.text}];
        }),
    };
}

function whyUnplaced(view: CanonReadView, data: OutlineNoteData): UnplacedNote["why"] {
    if (onChapter(data)) return "chapterGone";
    return beatsOf(data).every((beat) => {
        const change = view.object({kind: "change", id: beat}) as StoryChange | undefined;
        return change === undefined || change.status === "undone";
    }) ? "deleted" : "untold";
}
