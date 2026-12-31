/**
 * 一章的细纲（docs/specs/plot/outline.md）：从这一章讲到的拍与现有设定现算，不存、不调模型，同一份视图上结果相同。
 * 文字只取作者写过的（拍的原话、场名、地点、原因、指示），不造句；怎么写成一段话由界面与写手简报各自决定。
 *
 * 全部按计划模式读：细纲说的是这一章打算怎么写，还没记账的拍也要算进去。
 */

import {MAIN_LINE, sameJson} from "@notnotype/nb-canon/schema";
import type {CanonReadView, CastMember, Mark, ReadPosition, StoryChange} from "@notnotype/nb-canon/schema";

import {ENTRY_TYPES, MARK_IDS} from "../../shared/declarations";
import type {Degree} from "../../shared/declarations";
import {chapterChanges} from "../author/chapter-changes";
import type {ChapterPatch} from "../author/chapter-changes";
import {isSecret, secrecyOf} from "../author/knowing";
import {beatPlace, liveSceneOf} from "../beats/read";
import type {BeatPlace} from "../beats/types";
import {pointsReferencedBy} from "../brief/context";
import {isPositionFailure, isStoryTelling, positionKeyOf} from "../change-index";
import type {Role} from "../foreshadowing";
import {bodyOf, knowingChangesOf, knowingIndex, readerKnowing} from "../knowledge";
import type {KnowingRow} from "../knowledge";
import {perViewCache} from "../view-cache";
import {outlineGroups} from "./groups";
import {liveNoteScene, placedNotes, unplacedIn} from "./notes";
import type {OutlineNote, UnplacedNote} from "./notes";
import type {ItemGroup, OutlineItem, OutlineTime} from "./groups";

export type {OutlineTime} from "./groups";
export type {OutlineNote, OutlineNoteOrigin, UnplacedNote} from "./notes";

/** 一个人：`who` 是本体的条目；没建条目的只有 `label`。`as` 是这一场用的马甲。 */
export interface OutlineMember {
    readonly who: string | null;
    readonly label: string | null;
    readonly as: string | null;
}

/** 一个人对一件事知道到什么程度；`none` 是没有记录，`belief` 是信错的人以为的。 */
export interface OutlineDegree {
    readonly degree: Degree | "none";
    readonly belief: string | null;
}

export interface OutlineLearning {
    readonly person: string;
    readonly point: string;
    /** 这一拍没排先后时没有“之前”，为 null。 */
    readonly before: OutlineDegree | null;
    readonly after: OutlineDegree;
}

/** 前因在这一章之外的一条。 */
export interface OutlineCause {
    readonly beat: string;
    readonly text: string;
    /** 作者写的“为什么”。 */
    readonly note: string | null;
    /** 讲在哪一章（章序最早的一处）；`told` 说它在这一章之前、之后，还是哪一章都没讲（暗线）。 */
    readonly chapter: string | null;
    readonly told: "before" | "after" | "never";
}

export interface OutlineBeat {
    readonly beat: string;
    /** 在这一章第一次讲到的那条讲述；共用选中时用它。 */
    readonly telling: string;
    readonly text: string;
    readonly description: string | null;
    /** 写进正文了、排了还没写、写过但对应的正文找不到了。 */
    readonly state: "written" | "planned" | "lost";
    /** 设想的、待定的照样列出，不算数的由调用方决定画不画。 */
    readonly idea: boolean;
    readonly held: boolean;
    readonly time: OutlineTime | null;
    /** 没有人在场、也没写地点，跟着这一组排的（伏笔、氛围这类挂在别处讲的）：这一组是一场戏时，它不是那一场的拍。 */
    readonly aside: boolean;
    /** 在这一章讲了几次。 */
    readonly told: number;
    /** 这一拍自己写的地点；没写时为 null，不替它补上一场的。 */
    readonly place: BeatPlace | null;
    readonly present: readonly OutlineMember[];
    readonly mentioned: readonly OutlineMember[];
    /** 作者写的场景条件（时间、光线、谁在哪）。 */
    readonly conditions: readonly string[];
    readonly learns: readonly OutlineLearning[];
    /** 让读者知道（明说）或怀疑（暗示）的事。 */
    readonly reveals: readonly {readonly point: string; readonly mode: "hint" | "explicit"}[];
    readonly seeds: readonly {readonly foreshadow: string; readonly role: Role; readonly note: string | null}[];
    /** 设定变化；知情的变化在 `learns`，这里不重复。 */
    readonly patches: readonly ChapterPatch[];
    /** 同一章里的前因看拍的次序就知道，只列这一章之外的。 */
    readonly causes: readonly OutlineCause[];
    /** 作者写在这一拍上的注释，按写下的先后。 */
    readonly notes: readonly OutlineNote[];
}

/** 走进这一组时，在场的人对一件事各知道多少。 */
export interface OutlineKnowing {
    readonly point: string;
    /** 这一组的拍动到了它；为 false 的是在场的人身上的秘密，没动到但写的时候要守住。 */
    readonly touched: boolean;
    readonly secret: boolean;
    /** 读者读完前一章时。 */
    readonly reader: "knows" | "suspects" | "unaware";
    readonly people: readonly (OutlineDegree & {readonly person: string})[];
}

export interface OutlineGroup {
    /** 重算以后仍认得是同一组：界面做过渡用。 */
    readonly key: string;
    /** `scene` 是作者定的一场戏；`loose` 是没归场的几拍临时归在一起，没有名字，也没有存。 */
    readonly kind: "scene" | "loose";
    readonly scene: string | null;
    readonly title: string | null;
    /** 这一场在这一章前面已经写过一段，这里接着。 */
    readonly continued: boolean;
    /** 按出现先后；没写地点时为空。 */
    readonly places: readonly BeatPlace[];
    readonly time: OutlineTime | null;
    /** 谁的视角；没写为 null。 */
    readonly perspective: {readonly id: string; readonly name: string; readonly person: string | null} | null;
    readonly present: readonly OutlineMember[];
    readonly mentioned: readonly OutlineMember[];
    readonly knowing: readonly OutlineKnowing[];
    readonly beats: readonly OutlineBeat[];
    /** 作者写在这一场、这一组上的注释；写在拍上的在 `beats[].notes`。 */
    readonly notes: readonly OutlineNote[];
}

/** 上一章停在哪里。 */
export interface OutlineJoin {
    readonly chapter: string;
    /** 上一章最后一条定了的拍，与它那一组里定了的几拍；那一章没有定了的拍时为 null。 */
    readonly last: (Pick<OutlineGroup, "kind" | "title" | "places" | "present"> & {readonly beat: string; readonly text: string}) | null;
}

export interface ChapterOutline {
    readonly chapter: string;
    /** 同一条线上前一个有这条故事的章；第一章为 null。 */
    readonly join: OutlineJoin | null;
    readonly groups: readonly OutlineGroup[];
    /** 作者写在整章上的注释。 */
    readonly notes: readonly OutlineNote[];
    /** 挂的拍、场或章没了的注释，写明原来挂在哪。 */
    readonly unplaced: readonly UnplacedNote[];
}

const cache = perViewCache<ChapterOutline>();

/** `view` 是要看的那条线的视图；章不在章序里由调用方先查。 */
export function chapterOutline(view: CanonReadView, chapter: string): ChapterOutline {
    return cache(view, chapter, () => {
        const groups = outlineGroups(view, chapter);
        const patches = new Map(chapterChanges(view, chapter).map((item) => [item.change, item.patches]));
        const here = new Set(groups.flatMap((group) => group.items.map((item) => item.change.id)));
        const visible = new Set(view.changes({inView: view.line, discarded: false}).map((change) => change.id));
        const seen = new Set<string>();
        const notes = notesOn(view, chapter, groups);
        return {
            chapter,
            join: joinOf(view, chapter),
            groups: groups.map((group): OutlineGroup => {
                const {key, continued} = keyOf(group, seen);
                return {
                    key,
                    continued,
                    ...headOf(view, group),
                    scene: group.scene,
                    time: staged(group).find((item) => item.time !== null)?.time ?? null,
                    perspective: perspectiveOf(group),
                    mentioned: membersOf(group.items, "mentioned"),
                    knowing: knowingOf(view, chapter, group),
                    beats: group.items.map((item) => beatOf(view, group.asides.has(item.change.id), item, patches.get(item.change.id) ?? [], causesOf(view, chapter, item.change, here, visible), notes.beats.get(item.change.id) ?? [])),
                    notes: notes.groups.get(group) ?? [],
                };
            }),
            notes: notes.chapter,
            unplaced: unplacedIn(view, chapter),
        };
    });
}

/** 归在这一章的注释各落到哪一处。这条线上没有它挂的那一组时不列：它在这一章的另一条线上看得到。 */
function notesOn(view: CanonReadView, chapter: string, groups: readonly ItemGroup[]): {readonly chapter: readonly OutlineNote[]; readonly groups: ReadonlyMap<ItemGroup, readonly OutlineNote[]>; readonly beats: ReadonlyMap<string, readonly OutlineNote[]>} {
    const whole: OutlineNote[] = [];
    const byGroup = new Map<ItemGroup, OutlineNote[]>();
    const byBeat = new Map<string, OutlineNote[]>();
    const add = <K>(map: Map<K, OutlineNote[]>, key: K, note: OutlineNote): void => void map.set(key, [...(map.get(key) ?? []), note]);
    for (const {note, data, by} of placedNotes(view).byChapter.get(chapter) ?? []) {
        if (by === "chapter") {
            whole.push(note);
        } else if (by === "beat") {
            add(byBeat, data.beat!, note);
        } else {
            const scene = by === "scene" ? liveNoteScene(view, data) : null;
            const shared = (group: ItemGroup): number => group.items.filter((item) => data.beats?.includes(item.change.id) === true).length;
            // 一样多时取先讲到的一组。
            const group = scene !== null ? groups.find((item) => item.scene === scene) : groups.reduce<ItemGroup | undefined>((best, item) => (shared(item) > (best === undefined ? 0 : shared(best)) ? item : best), undefined);
            if (group !== undefined) add(byGroup, group, note);
        }
    }
    return {chapter: whole, groups: byGroup, beats: byBeat};
}

/** 同一场在一章里断成几段时，按第几段区分；临时的一组按第一拍认。 */
function keyOf(group: ItemGroup, seen: Set<string>): {readonly key: string; readonly continued: boolean} {
    if (group.scene === null) return {key: `loose:${staged(group)[0]!.change.id}`, continued: false};
    let part = 1;
    while (seen.has(`scene:${group.scene}:${String(part)}`)) part += 1;
    const key = `scene:${group.scene}:${String(part)}`;
    seen.add(key);
    return {key, continued: part > 1};
}

// ── 一组 ──

/** 看得出这一组是什么场面的拍；全是挂着讲的时就用它们自己。 */
const staged = (group: ItemGroup): readonly OutlineItem[] => {
    const found = group.items.filter((item) => !group.asides.has(item.change.id));
    return found.length > 0 ? found : group.items;
};

function headOf(view: CanonReadView, group: ItemGroup): Pick<OutlineGroup, "kind" | "title" | "places" | "present"> {
    const places = new Map<string, BeatPlace>();
    for (const {change} of group.items) {
        // 归了场的拍没写地点时跟着那一场（beats.md 输出 11）。
        const {place} = beatPlace(view, change);
        if (place !== null) places.set(JSON.stringify(place), place);
    }
    return {
        kind: group.scene === null ? "loose" : "scene",
        title: liveSceneOf(view, group.scene)?.data.title ?? null,
        places: [...places.values()],
        present: membersOf(group.items, "present"),
    };
}

function perspectiveOf(group: ItemGroup): OutlineGroup["perspective"] {
    const found = staged(group).find((item) => item.first.perspective !== null)?.first.perspective ?? null;
    if (found === null) return null;
    const {link} = found.data;
    return {id: found.id, name: found.data.name, person: link?.kind === "person" ? link.entry : null};
}

const memberKey = (member: CastMember): string => `${member.who ?? ""}|${member.who === undefined ? (member.label ?? "") : ""}|${member.as ?? ""}`;

/** 去重，按出现先后；在场过的人不再列进“提到”。 */
function membersOf(items: readonly Pick<OutlineItem, "change">[], role: CastMember["role"]): readonly OutlineMember[] {
    const cast = items.flatMap((item) => item.change.cast ?? []);
    const present = new Set(cast.filter((member) => member.role === "present").map(memberKey));
    const found = new Map<string, OutlineMember>();
    for (const member of cast) {
        const key = memberKey(member);
        if (member.role !== role || (role === "mentioned" && present.has(key)) || (member.who === undefined && member.label === undefined)) continue;
        if (!found.has(key)) found.set(key, {who: member.who ?? null, label: member.label ?? null, as: member.as ?? null});
    }
    return [...found.values()];
}

const degreeOf = (row: KnowingRow | null): OutlineDegree => ({degree: row?.程度 ?? "none", belief: row?.程度 === "misbelieves" ? (row.他以为的?.trim() || null) : null});

/** 走进这一组之前的那一刻：第一条排了先后的拍之前；都没排时按章开头。 */
function entryOf(view: CanonReadView, chapter: string, group: ItemGroup): ReadPosition {
    for (const {change} of staged(group)) {
        const before: ReadPosition = {kind: "before", change: change.id};
        if (positionKeyOf(view, before) !== null) return before;
    }
    return {kind: "chapter", chapter, edge: "start"};
}

function knowingOf(view: CanonReadView, chapter: string, group: ItemGroup): readonly OutlineKnowing[] {
    const position = entryOf(view, chapter, group);
    const frame = {label: null, line: view.line, view, position};
    const touched = new Set(group.items.flatMap((item) => pointsReferencedBy(frame, item.change, "planned")));
    const people = [...new Set(membersOf(group.items, "present").flatMap((member) => (member.who === null ? [] : [bodyOf(view, member.who)])))];
    const carried = view.entries().flatMap((entry) => {
        if (entry.type !== ENTRY_TYPES.point || entry.deleted === true || entry.parent === null || touched.has(entry.id) || !people.includes(bodyOf(view, entry.parent))) return [];
        const read = view.entry(entry.id, position, "planned");
        return read !== null && !isPositionFailure(read) && read.appeared && isSecret(secrecyOf(view, entry.id, position, "planned")) ? [entry.id] : [];
    });
    const index = knowingIndex(view, "planned", position);
    const before = view.chapters[view.chapters.indexOf(chapter) - 1];
    return [...touched, ...carried.sort()].map((point): OutlineKnowing => ({
        point,
        touched: touched.has(point),
        secret: isSecret(secrecyOf(view, point, position, "planned")),
        reader: before === undefined ? "unaware" : readerKnowing(view, point, {chapter: before, edge: "end"}),
        people: people.map((person) => ({person, ...degreeOf(index.effective(person, point))})),
    }));
}

// ── 一拍 ──

function beatOf(view: CanonReadView, aside: boolean, item: OutlineItem, patches: readonly ChapterPatch[], causes: readonly OutlineCause[], notes: readonly OutlineNote[]): OutlineBeat {
    const {change, first, tellings} = item;
    const marks = tellings.flatMap((told) => told.telling.marks ?? []);
    const written = tellings.some((told) => told.telling.source === "chapter" && told.located.kind === "found");
    const place = beatPlace(view, change);
    return {
        beat: change.id,
        telling: first.telling.id,
        text: change.text,
        description: change.description?.trim() || null,
        state: written ? "written" : tellings.some((told) => told.telling.source === "chapter") ? "lost" : "planned",
        idea: change.certainty === "idea",
        held: change.status === "held",
        time: item.time,
        aside,
        told: tellings.length,
        place: place.inherited ? null : place.place,
        present: membersOf([item], "present"),
        mentioned: membersOf([item], "mentioned"),
        conditions: markOf(change.marks, MARK_IDS.scene).flatMap((mark) => (Array.isArray(mark.lines) ? mark.lines.filter((line): line is string => typeof line === "string") : [])),
        learns: learnsOf(view, change, patches),
        reveals: distinct(markOf(marks, MARK_IDS.reveal).map((mark) => ({point: String(mark.point), mode: mark.mode === "explicit" ? "explicit" as const : "hint" as const}))),
        seeds: distinct(markOf(marks, MARK_IDS.node).map((mark) => ({foreshadow: String(mark.foreshadow), role: mark.role as Role, note: typeof mark.note === "string" ? mark.note : null}))),
        patches: patches.filter((patch) => patch.namespace !== "know"),
        causes,
        notes,
    };
}

const markOf = (marks: readonly Mark[] | undefined, kind: string): readonly Mark[] => (marks ?? []).filter((mark) => mark.kind === kind && mark.version === 1);
/** 同一拍在一章里讲几次，几条讲述上可能挂着一样的标注。 */
const distinct = <T>(items: readonly T[]): readonly T[] => [...new Map(items.map((item) => [JSON.stringify(item), item])).values()];

function learnsOf(view: CanonReadView, change: StoryChange, patches: readonly ChapterPatch[]): readonly OutlineLearning[] {
    const present = membersOf([{change}], "present").flatMap((member) => (member.who === null ? [] : [bodyOf(view, member.who)]));
    const told = markOf(change.marks, MARK_IDS.presentLearns);
    const known = patches.filter((patch) => patch.namespace === "know" && patch.field === "知情" && patch.element !== null);
    if (positionKeyOf(view, {kind: "after", change: change.id}) !== null) {
        const people = [...new Set([...known.map((patch) => patch.entry), ...(told.length === 0 ? [] : present)])];
        return people.flatMap((person) => knowingChangesOf(view, "planned", person, change.id)
            .map(({point, before, after}) => ({person, point, before: degreeOf(before), after: degreeOf(after)}))
            // 只是换了从哪听来的，知道多少没变。
            .filter((item) => !sameJson(item.before, item.after)));
    }
    // 没排先后的拍算不出此前知道多少，只照作者写下的列。
    return distinct([
        ...known.map((patch) => ({person: patch.entry, point: patch.element!, before: null, after: {degree: (patch.degree ?? "none") as Degree | "none", belief: patch.belief}})),
        ...told.flatMap((mark) => present.map((person) => ({person, point: String(mark.point), before: null, after: {degree: mark.degree === "suspects" ? "suspects" as const : "knows" as const, belief: null}}))),
    ]);
}

function causesOf(view: CanonReadView, chapter: string, change: StoryChange, here: ReadonlySet<string>, visible: ReadonlySet<string>): readonly OutlineCause[] {
    const at = view.chapters.indexOf(chapter);
    return (change.causedBy ?? []).flatMap(({change: id, note}): OutlineCause[] => {
        const cause = view.object({kind: "change", id}) as StoryChange | undefined;
        // 别的世界线上的前因不在这条线的故事里。
        if (here.has(id) || cause === undefined || cause.status === "undone" || !visible.has(id)) return [];
        const chapters = cause.told.flatMap((telling) => (isStoryTelling(telling) && telling.chapter !== undefined ? [view.chapters.indexOf(telling.chapter)] : [])).filter((index) => index >= 0);
        const first = chapters.length === 0 ? null : Math.min(...chapters);
        return [{beat: id, text: cause.text, note: note?.trim() || null, chapter: first === null ? null : view.chapters[first]!, told: first === null ? "never" : first < at ? "before" : "after"}];
    });
}

// ── 接上一章 ──

/** 这条线与它的祖先线：子线刚分出来的那一章，上一章讲的是父线。 */
function ancestry(view: CanonReadView): ReadonlySet<string> {
    const parents = new Map(view.lines().map((line) => [line.id, line.parent]));
    const found = new Set<string>([view.line]);
    for (let line = parents.get(view.line); line !== undefined && !found.has(line); line = parents.get(line)) found.add(line);
    return found.add(MAIN_LINE);
}

function joinOf(view: CanonReadView, chapter: string): OutlineJoin | null {
    const lines = ancestry(view);
    const previous = view.chapters.slice(0, Math.max(0, view.chapters.indexOf(chapter))).findLast((id) => view.chapterLines(id).some((segment) => lines.has(view.readingLine(segment.line))));
    if (previous === undefined) return null;
    // 设想、待定的拍未必会写，不能当成上一章停下的地方。
    const last = outlineGroups(view, previous).map((group) => ({...group, items: group.items.filter(({change}) => change.status === "active" && change.certainty !== "idea")})).findLast((group) => group.items.length > 0);
    if (last === undefined) return {chapter: previous, last: null};
    const beat = last.items.at(-1)!.change;
    return {chapter: previous, last: {...headOf(view, last), beat: beat.id, text: beat.text}};
}
