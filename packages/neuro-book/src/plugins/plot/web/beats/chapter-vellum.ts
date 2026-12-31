/**
 * 页边写作提醒（`ChapterVellum.vue`）上的条目：把本章的保密、要留意的事、伏笔与拍排成一列批注，可以只看与某个人有关的。
 * 只到章为止：一条批注说的是这一章，不对到正文的哪一段、哪一句。全从 `chapter-cheat.ts` 算出的结果来，没有的不编。
 */

import type {Role} from "../../core/foreshadowing";
import type {ChapterNotes} from "../../core/author/chapter-notes";
import type {CheatBeat, CheatForeshadow, CheatGuard, StageDegree, StagePerson} from "./chapter-cheat";

/** `redline` 有保密要求的秘密，`gap` 读者与人物知道得不一样，`guard` 开写前要留意的事，`silent` 很久没提的伏笔。 */
export type VellumKind = "redline" | "gap" | "guard" | "foreshadow" | "silent" | "beat";

export interface VellumKnowing {
    readonly person: string;
    readonly name: string;
    readonly degree: StageDegree;
    /** 误信时相信的是什么。 */
    readonly belief: string | null;
}

export interface VellumNote {
    readonly key: string;
    readonly kind: VellumKind;
    readonly title: string;
    readonly detail: string | null;
    readonly knowing: readonly VellumKnowing[];
    /** 伏笔在本章是哪一处。 */
    readonly role: Role | null;
    readonly silentChapters: number | null;
    /** 拍与伏笔的那一处写进正文了没有；别的条目为 null。 */
    readonly status: CheatBeat["status"] | null;
    /** 拍在本章的第几个，与它的视角色。 */
    readonly order: number | null;
    readonly hue: string | null;
}

const BLANK = {detail: null, knowing: [], role: null, silentChapters: null, status: null, order: null, hue: null} as const satisfies Partial<VellumNote>;

const SECRET_KEY = "secret:";

/** 秘密一条一个，在场的人知道多少并在里面：有保密要求的在前。选了人时只留那个人的一行。 */
function secretNotes(people: readonly StagePerson[]): readonly VellumNote[] {
    const notes = new Map<string, {title: string; redline: boolean; gaps: Set<string>; knowing: VellumKnowing[]}>();
    for (const person of people) {
        for (const item of person.knowing) {
            if (!item.redline && item.gap === null) continue;
            const note = notes.get(item.pointId) ?? {title: item.pointName, redline: item.redline, gaps: new Set<string>(), knowing: []};
            if (item.gap !== null) note.gaps.add(item.gap);
            note.knowing.push({person: person.id, name: person.name, degree: item.degree, belief: item.belief});
            notes.set(item.pointId, note);
        }
    }
    return [...notes]
        .map(([id, note]): VellumNote => ({...BLANK, key: `${SECRET_KEY}${id}`, kind: note.redline ? "redline" : "gap", title: note.title, detail: note.gaps.size === 1 ? [...note.gaps][0]! : null, knowing: note.knowing}))
        .sort((a, b) => Number(b.kind === "redline") - Number(a.kind === "redline"));
}

/** 哪几类此刻画在正文行下。 */
export interface VellumInline {
    readonly knowing: boolean;
    readonly foreshadow: boolean;
}

/** 正文行下已经写出来的：谁不知道哪件事（`knowingKey`）、哪条写进正文的伏笔（条目 id）。 */
export interface VellumSaid {
    readonly knowing: ReadonlySet<string>;
    readonly foreshadows: ReadonlySet<string>;
}

const knowingKey = (person: string, point: string): string => `${person}|${point}`;

export const NOTHING_SAID: VellumSaid = {knowing: new Set(), foreshadows: new Set()};

/** 从行下小字用的那一份读取里，按此刻画着的几类取出已经说过的。 */
export function saidInline(notes: Pick<ChapterNotes, "knowing" | "foreshadows">, inline: VellumInline): VellumSaid {
    return {
        knowing: new Set(inline.knowing ? notes.knowing.flatMap((note) => note.people.map((person) => knowingKey(person, note.point))) : []),
        foreshadows: new Set(inline.foreshadow ? notes.foreshadows.map((note) => note.foreshadow) : []),
    };
}

export interface VellumSource {
    readonly beats: readonly CheatBeat[];
    readonly guards: readonly CheatGuard[];
    readonly foreshadows: readonly CheatForeshadow[];
    readonly people: readonly StagePerson[];
    /** 一拍里有哪些人（条目 id）。 */
    readonly castOfBeat: (beatId: string) => readonly string[];
}

/**
 * `who` 是只看与谁有关的（条目 id），null 是全部。选了人时秘密只留那个人知道多少，拍只留有那个人的；伏笔与要留意的事说的是整章，不属于谁，一直在。
 * `said` 里的正文行下已经写了，这里不再说；一件秘密只剩知道它的人时整条不列。
 */
export function vellumNotes(source: VellumSource, who: string | null, said: VellumSaid = NOTHING_SAID): readonly VellumNote[] {
    const known = secretNotes(who === null ? source.people : source.people.filter((person) => person.id === who));
    const named = new Set(known.map((note) => note.title));
    const secrets = known.flatMap((note): VellumNote[] => {
        const left = note.knowing.filter((item) => !said.knowing.has(knowingKey(item.person, note.key.slice(SECRET_KEY.length))));
        if (left.length === note.knowing.length) return [note];
        return left.every((item) => item.degree === "knows") ? [] : [{...note, knowing: left}];
    });
    return [
        ...secrets,
        // 保密的事已经按秘密列过一条时不再说一遍。
        ...source.guards.filter((item) => item.kind !== "guard" || !named.has(item.title)).map((item): VellumNote => ({...BLANK, key: item.key, kind: "guard", title: item.title, detail: item.detail})),
        ...source.foreshadows.filter((item) => item.group === "silent" || !item.written || !said.foreshadows.has(item.id)).map((item): VellumNote => ({
            ...BLANK,
            key: `foreshadow:${item.id}`,
            kind: item.group === "silent" ? "silent" : "foreshadow",
            title: item.name,
            detail: item.note,
            role: item.role,
            silentChapters: item.silentChapters,
            status: item.group === "silent" ? null : item.written ? "written" : "planned",
        })),
        ...source.beats.filter((item) => who === null || source.castOfBeat(item.beat.id).includes(who)).map((item): VellumNote => ({
            ...BLANK,
            key: `beat:${item.telling.id}`,
            kind: "beat",
            title: item.beat.text,
            detail: item.sceneTitle,
            status: item.status,
            order: item.orderIndex,
            hue: item.perspectiveHue,
        })),
    ];
}
