/**
 * “写这章”的条目（docs/specs/plot/author-ui.md 输出 34、35）：一章讲到的拍，一拍一条。从拍商店的快照与 `chapterChanges` 的结果算，
 * 不存东西；没有的不画、不编。
 */

import type {StoryChange, TellingItem} from "@notnotype/nb-canon/schema";

import type {ChapterChange, ChapterPatch} from "../../core/author/chapter-changes";
import {isKeyTelling} from "../../core/beats/chapter-items";
import type {Role} from "../../core/foreshadowing";
import {ENTRY_TYPES, MARK_IDS} from "../../shared/declarations";
import type {BeatIndex, BeatState} from "./story-beat-model";

/** 条目用到的条目名字：拍商店快照里的每一条。 */
export interface NamedEntry {
    readonly id: string;
    readonly name: string;
    readonly kind: string;
    readonly aliases: readonly string[];
}
export type EntryById = ReadonlyMap<string, NamedEntry>;

/** 前因或后果的另一头。 */
export interface ItemLink {
    readonly beatId: string;
    readonly text: string;
    /** 讲在哪一章（第一次）；哪一章都没讲时为 null。 */
    readonly chapter: string | null;
    /** 也讲在这一章：左侧连线，不写章号。 */
    readonly here: boolean;
}

export type ItemMark =
    | {readonly kind: "seed"; readonly id: string; readonly name: string; readonly role: Role}
    | {readonly kind: "secret"; readonly id: string; readonly name: string};

/** 正文里的原句，`nbook.canon.open-chapter` 的 `spot`。 */
export interface ProseSpot {
    readonly paragraph: number;
    readonly offset: number;
    readonly quote: string;
}

export interface ChapterItem {
    readonly beatId: string;
    /** 在这一章的第一次讲述；与因果网、编排共用选中时用它。 */
    readonly tellingId: string;
    readonly text: string;
    /** 写进正文了、排了还没写、写过但对应的正文找不到了。同一拍讲了几次时，有一次写了就算写了。 */
    readonly state: "written" | "planned" | "lost";
    readonly spot: ProseSpot | null;
    readonly cast: readonly {readonly id: string; readonly name: string}[];
    readonly causes: readonly ItemLink[];
    readonly effects: readonly ItemLink[];
    readonly patches: readonly ChapterPatch[];
    readonly marks: readonly ItemMark[];
    /** 哪一场戏；没归场为 null。 */
    readonly scene: string | null;
    /** 谁的视角；没写、或就是唯一在场的那个人时为 null：不用再说一遍。 */
    readonly pov: string | null;
    /** 本章的重点：节点画大、字加重。作者设过的只看作者设的；一条都没设时，承上启下、改了态度的算。 */
    readonly hub: boolean;
    /** 作者设的重点。 */
    readonly keyed: boolean;
}

export interface ItemSource {
    readonly state: BeatState;
    readonly index: BeatIndex;
    readonly changes: readonly StoryChange[];
    readonly tellings: readonly TellingItem[];
    readonly entries: EntryById;
    /** 还没读到时传空的：条目照样列出来，变化随后补上。 */
    readonly patches: readonly ChapterChange[];
}

export function chapterItems(chapter: string, source: ItemSource): readonly ChapterItem[] {
    const {state, index, entries} = source;
    const changeById = new Map(source.changes.map((change) => [change.id, change]));
    const patchesOf = new Map(source.patches.map((item) => [item.change, item.patches]));
    const located = new Map(source.tellings.map((item) => [item.telling.id, item]));
    const here = state.tellings.filter((telling) => telling.chapterId === chapter && index.beatById.has(telling.beatId)).sort((a, b) => a.order - b.order || (a.id < b.id ? -1 : 1));
    const order = [...new Set(here.map((telling) => telling.beatId))];
    const inChapter = new Set(order);
    const nameOf = (id: string): string | null => entries.get(id)?.name ?? null;
    const link = (beatId: string): ItemLink[] => {
        const beat = index.beatById.get(beatId);
        if (beat === undefined) return [];
        const first = index.tellingsByBeat.get(beatId)?.[0];
        return [{beatId, text: beat.text, chapter: first?.chapterId ?? null, here: inChapter.has(beatId)}];
    };
    const effectsOf = new Map<string, string[]>();
    for (const beat of state.beats) {
        for (const cause of beat.causes) {
            if (cause.crossWorld !== true && inChapter.has(cause.beatId)) effectsOf.set(cause.beatId, [...(effectsOf.get(cause.beatId) ?? []), beat.id]);
        }
    }
    const keyed = new Set(source.changes.filter((change) => inChapter.has(change.id) && change.told.some((telling) => telling.chapter === chapter && isKeyTelling(telling))).map((change) => change.id));
    return order.map((beatId): ChapterItem => {
        const beat = index.beatById.get(beatId)!;
        const mine = here.filter((telling) => telling.beatId === beatId);
        const change = changeById.get(beatId);
        const written = mine.find((telling) => telling.writtenEffective === true);
        const place = written === undefined ? undefined : located.get(written.id);
        const occurrence = place?.located.kind === "found" ? place.located.occurrence : null;
        const quote = place?.telling.quote;
        const causes = beat.causes.filter((cause) => cause.crossWorld !== true).flatMap((cause) => link(cause.beatId));
        const effects = (effectsOf.get(beatId) ?? []).flatMap(link);
        const patches = patchesOf.get(beatId) ?? [];
        const out = effects.filter((item) => item.here).length;
        const mineIds = new Set(mine.map((telling) => telling.id));
        const cast = castOfChange(change).flatMap((id) => (nameOf(id) === null ? [] : [{id, name: nameOf(id)!}]));
        const pov = index.perspectiveById.get(mine[0]!.perspectiveId)?.name ?? null;
        return {
            beatId,
            tellingId: mine[0]!.id,
            text: beat.text,
            state: written !== undefined ? "written" : mine.some((telling) => telling.lostReason !== undefined) ? "lost" : "planned",
            spot: occurrence === null || quote === undefined ? null : {paragraph: occurrence.paragraph, offset: occurrence.offset, quote},
            cast,
            causes,
            effects,
            patches,
            marks: marksOf(change, mineIds, nameOf),
            scene: beat.sceneId === undefined ? null : (index.sceneById.get(beat.sceneId)?.title ?? null),
            pov: cast.length === 1 && cast[0]!.name === pov ? null : pov,
            hub: keyed.size > 0 ? keyed.has(beatId) : out >= 2 || (out >= 1 && causes.some((item) => item.here)) || patches.some(isAttitude),
            keyed: keyed.has(beatId),
        };
    });
}

function castOfChange(change: StoryChange | undefined): readonly string[] {
    return [...new Set((change?.cast ?? []).flatMap((member) => (member.role === "present" && member.who !== undefined && member.who !== "" ? [member.who] : [])))];
}

/** 这一拍在这一章的讲述上挂的伏笔与揭示，和拍自己让在场的人得知的事。读不到名字的不画。 */
function marksOf(change: StoryChange | undefined, tellings: ReadonlySet<string>, nameOf: (id: string) => string | null): readonly ItemMark[] {
    const found = new Map<string, ItemMark>();
    const secret = (id: unknown): void => {
        const name = typeof id === "string" ? nameOf(id) : null;
        if (name !== null) found.set(`secret:${id as string}`, {kind: "secret", id: id as string, name});
    };
    for (const telling of change?.told ?? []) {
        if (!tellings.has(telling.id)) continue;
        for (const mark of telling.marks ?? []) {
            if (mark.kind === MARK_IDS.reveal) secret(mark.point);
            if (mark.kind !== MARK_IDS.node || typeof mark.foreshadow !== "string") continue;
            const name = nameOf(mark.foreshadow);
            if (name !== null) found.set(`seed:${mark.foreshadow}:${String(mark.role)}`, {kind: "seed", id: mark.foreshadow, name, role: mark.role as Role});
        }
    }
    for (const mark of change?.marks ?? []) if (mark.kind === MARK_IDS.presentLearns) secret(mark.point);
    return [...found.values()];
}

const isAttitude = (patch: ChapterPatch): boolean => patch.namespace === "rel" && patch.path.endsWith("态度");

/** 左侧脊线：本章里互为因果的两条，按条目的下标，早的在前。 */
export function itemEdges(items: readonly ChapterItem[]): readonly {readonly from: number; readonly to: number}[] {
    const at = new Map(items.map((item, index) => [item.beatId, index]));
    const seen = new Map<string, {readonly from: number; readonly to: number}>();
    items.forEach((item, index) => {
        for (const cause of item.causes) {
            const other = at.get(cause.beatId);
            if (other === undefined || other === index) continue;
            const [from, to] = other < index ? [other, index] : [index, other];
            seen.set(`${String(from)}>${String(to)}`, {from, to});
        }
    });
    return [...seen.values()];
}

// ── 句子里认出的名字 ──

export type NameKind = "person" | "seed" | "secret" | "entry";
export interface KnownName {
    readonly word: string;
    readonly entry: string;
    readonly kind: NameKind;
}
export interface TextPiece {
    readonly text: string;
    readonly name: KnownName | null;
}

const KINDS: Readonly<Record<string, NameKind>> = {[ENTRY_TYPES.person]: "person", [ENTRY_TYPES.organization]: "person", [ENTRY_TYPES.foreshadow]: "seed", [ENTRY_TYPES.point]: "secret"};
/** 一个字的名字到处都撞，不认。 */
const NAME_MIN = 2;

/** 能认出来的名字与别名，长的在前（“旧钟楼二层”先于“旧钟楼”）。目标不认：它的名字是一句话，写作时不会原样出现。 */
export function knownNames(entries: Iterable<NamedEntry>): readonly KnownName[] {
    const byWord = new Map<string, KnownName>();
    for (const entry of entries) {
        if (entry.kind === ENTRY_TYPES.goal) continue;
        for (const raw of [entry.name, ...entry.aliases]) {
            const word = raw.trim();
            if ([...word].length >= NAME_MIN && !byWord.has(word)) byWord.set(word, {word, entry: entry.id, kind: KINDS[entry.kind] ?? "entry"});
        }
    }
    return [...byWord.values()].sort((a, b) => b.word.length - a.word.length || (a.word < b.word ? -1 : 1));
}

/** 把一段话切成认出的名字与别的字，拼起来还是原文。 */
export function splitNames(text: string, names: readonly KnownName[]): readonly TextPiece[] {
    const present = names.filter((name) => text.includes(name.word));
    const pieces: TextPiece[] = [];
    let plain = "";
    let at = 0;
    while (at < text.length) {
        const hit = present.find((name) => text.startsWith(name.word, at));
        if (hit === undefined) {
            plain += text[at]!;
            at += 1;
            continue;
        }
        if (plain !== "") pieces.push({text: plain, name: null});
        plain = "";
        pieces.push({text: hit.word, name: hit});
        at += hit.word.length;
    }
    return plain === "" ? pieces : [...pieces, {text: plain, name: null}];
}

/** 一段话里写到的条目，按出现先后，一个条目一次。 */
export function namesIn(text: string, names: readonly KnownName[]): readonly KnownName[] {
    const found = new Map<string, KnownName>();
    for (const piece of splitNames(text, names)) if (piece.name !== null && !found.has(piece.name.entry)) found.set(piece.name.entry, piece.name);
    return [...found.values()];
}
