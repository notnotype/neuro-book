/**
 * 简报的细纲段（docs/specs/plot/brief.md 输出 1、12、16，plot/outline.md 输出 12、13）：调用方没给细纲时，把算出来的细纲写给写手，
 * 作者的注释跟着写。
 *
 * 作者与程序的每一个字都经 `Exit` 出去，`write` 里不另外判断能不能写。先用只记不拦的出口把 `write` 走一遍，知道会写到什么，据此给
 * 每个人定下只准用哪一边的名字（`faces.ts`），再用真的出口写一遍。往细纲段加一种文字时，经出口就守得住。
 *
 * 名字分两处定。这一章自己的内容只看这一章：上一章末尾用了另一个名字，两个名字各在各的章里，推不出是同一个人。怎么接上一章的那一句
 * 不同，它和上一章末尾说的是同一件事，又紧挨着这一章，所以连同两边一起守。
 */

import type {CanonReadView, StoryChange} from "@notnotype/nb-canon/schema";

import {beatPlace} from "../beats/read";
import type {BeatPlace} from "../beats/types";
import {bodyOf} from "../knowledge";
import type {ChapterOutline, OutlineBeat, OutlineGroup, OutlineJoin, OutlineMember, OutlineNote} from "../outline";
import type {Participant} from "./context";
import {settleFaces} from "./faces";
import type {Faces, Words} from "./faces";
import * as fixed from "./fixed";
import type {Gate} from "./gate";
import type {BriefItem} from "./types";

/** 一条没写进简报的注释。没处挂的注释不在这里：它们本来就不给写手。 */
export interface WithheldNote {
    readonly note: string;
    /** `name`：写到了这一章不能给写手的条目。`unsettled`：它挂的拍还是设想或待定，细纲段不写那一拍。 */
    readonly reason: "name" | "unsettled";
    /** `name` 时写到的是哪些条目。可以是一个马甲：同一份简报里别处写了他的本名，两个名字不能都给。 */
    readonly entries: readonly string[];
}

/** 原话没写进细纲段的一拍：写到了 `entries` 这些不能给写手的条目。 */
export interface WithheldBeat {
    readonly beat: string;
    readonly entries: readonly string[];
}

export interface BriefOutline {
    readonly items: readonly BriefItem[];
    readonly withheld: readonly WithheldNote[];
    readonly withheldBeats: readonly WithheldBeat[];
}

/** 一份框架：简报的关卡与它的“本章计划”列了哪几拍、哪些人。 */
export interface OutlineFrame {
    readonly gate: Gate;
    readonly outline: ChapterOutline;
    readonly plans: ReadonlySet<string>;
    readonly participants: readonly Participant[];
    /** 加上更多参与者以后的关卡：细纲比计划多列写进正文的拍，那里戴的马甲也算。给了哪些真相仍按简报那份。 */
    widen(more: readonly Participant[]): Gate;
}

/** 细纲段的出口。 */
interface Exit {
    /** 原样给写手的文字：不拦，但它写了谁的哪个名字，别的文字要让着它。 */
    verbatim(text: string): string;
    /** 别的文字能不能写：交回它写到的不能写的条目，空的就是能写。 */
    blockersOf(gate: Gate, words: Words): readonly string[];
}

const settled = (beat: Pick<OutlineBeat, "idea" | "held">): boolean => !beat.idea && !beat.held;
const TIME = {main: "", flashback: "（补叙）", foreshadow: "（预叙）"} as const;

/** 没有注释、也没有写进正文的拍：细纲段不会扣下任何要告诉作者的东西，不用算。 */
export const nothingToWithhold = (outline: ChapterOutline): boolean =>
    outline.notes.length === 0 && outline.groups.every((group) => group.notes.length === 0 && group.beats.every((beat) => beat.notes.length === 0 && !(settled(beat) && beat.state === "written")));

type Head = Pick<OutlineGroup, "places" | "present">;

/** 地点与在场的人：由程序拼进来的名字，不能写的那一项不写，也不提示。 */
function whereWho(exit: Exit, gate: Gate, head: Head): string[] {
    const allowed = (words: Words): readonly string[] => (exit.blockersOf(gate, words).length === 0 ? [words.text] : []);
    const placeName = (place: BeatPlace): readonly string[] => ("label" in place ? allowed({text: place.label}) : gate.kind(place.entry) === "plain" ? allowed({text: gate.name(place.entry)}) : []);
    const memberName = (member: OutlineMember): readonly string[] => {
        if (member.who === null) return member.label === null ? [] : allowed({text: member.label});
        const entry = member.as ?? member.who;
        // 关卡要写成占位的（已删除的）不列；他在这里以本人出场、关卡却要写成马甲的也不列：写成马甲就说错了是哪一面。
        if (gate.kind(entry) === "placeholder" || (member.as === null && gate.kind(entry) === "rename")) return [];
        return allowed({text: gate.name(entry), who: {body: bodyOf(gate.frame.view, member.who), entry}});
    };
    const places = head.places.flatMap(placeName);
    const people = [...new Set(head.present.flatMap(memberName))];
    return [...(places.length === 0 ? [] : [`地点：${places.join("、")}`]), ...(people.length === 0 ? [] : [`在场：${people.join("、")}`])];
}

/** 一组里只剩定了的拍时的样子：设想、待定的拍不写，只在它们上面的人、地点与补叙也就不带。 */
function settledHead(view: CanonReadView, group: OutlineGroup, beats: readonly OutlineBeat[]): Head & Pick<OutlineGroup, "time"> {
    if (beats.length === group.beats.length) return group;
    const places = beats.flatMap((beat) => beatPlace(view, view.object({kind: "change", id: beat.beat}) as StoryChange).place ?? []);
    return {places: [...new Map(places.map((place) => [JSON.stringify(place), place])).values()], present: beats.flatMap((beat) => beat.present), time: (beats.find((beat) => !beat.aside && beat.time !== null) ?? beats.find((beat) => beat.time !== null))?.time ?? null};
}

/** 两处各有一个出口：这一章自己的内容，与怎么接上一章的那一句。 */
interface Exits {
    readonly chapter: Exit;
    readonly join: Exit;
}

interface Opened {
    readonly frame: OutlineFrame;
    readonly gate: Gate;
}

/** 一份框架的细纲。 */
function writeFrame({chapter: exit, join: joinExit}: Exits, {frame, gate}: Opened, all: readonly Opened[], index: number): BriefOutline {
    const {outline} = frame;
    const items: BriefItem[] = [];
    const withheld: WithheldNote[] = [];
    const withheldBeats: WithheldBeat[] = [];
    const addNotes = (notes: readonly OutlineNote[], where: string, written = false, gates: readonly Gate[] = [gate]): void => {
        for (const note of notes) {
            const entries = [...new Set(gates.flatMap((item) => exit.blockersOf(item, {text: note.text})))];
            if (entries.length > 0) withheld.push({note: note.id, reason: "name", entries});
            else items.push({label: `${where}的作者注释`, text: `${fixed.NOTE_PREFIX}${note.text}`, protect: true, ...(written ? {written} : {})});
        }
    };
    // 整章的注释只写一次，哪一份都要能给。
    if (index === 0) addNotes(outline.notes, "整章", false, all.map((item) => item.gate));
    if (all.length > 1 && gate.frame.label !== null) items.push({label: gate.frame.label, text: `〔${gate.frame.label}〕`, protect: true});
    const join = outline.join === null ? null : joinText(joinExit, gate, outline.join);
    if (join !== null) items.push({label: "怎么接上一章", text: join});
    let count = 0;
    for (const group of outline.groups) {
        const beats = group.beats.filter(settled);
        for (const beat of group.beats) if (!settled(beat)) for (const note of beat.notes) withheld.push({note: note.id, reason: "unsettled", entries: []});
        if (beats.length === 0) {
            for (const note of group.notes) withheld.push({note: note.id, reason: "unsettled", entries: []});
            continue;
        }
        count += 1;
        const where = `第 ${String(count)} 场`;
        const head = settledHead(gate.frame.view, group, beats);
        const title = group.title !== null && exit.blockersOf(gate, {text: group.title}).length === 0 ? `：${group.title}` : "";
        const through = beats.every((beat) => beat.state === "written");
        const mark = (written: boolean): {readonly written?: true} => (written ? {written} : {});
        items.push({label: where, text: `${where}${title}${head.time === null ? "" : TIME[head.time]}`, protect: true, ...mark(through)});
        const context = whereWho(exit, gate, head);
        if (context.length > 0) items.push({label: `${where}的地点与在场的人`, text: context.join("；"), ...mark(through)});
        addNotes(group.notes, where, through);
        for (const beat of beats) {
            // 计划里的拍，原话在“本章计划”里照写，这里再遮没有意义。
            const planned = frame.plans.has(beat.beat);
            const entries = planned ? [] : exit.blockersOf(gate, {text: beat.text});
            if (entries.length > 0) withheldBeats.push({beat: beat.beat, entries});
            const text = planned ? exit.verbatim(beat.text) : entries.length > 0 ? fixed.WITHHELD_BEAT : beat.text;
            items.push({label: `${where}的一拍`, text: `- ${text}${beat.time === null || beat.time === head.time ? "" : TIME[beat.time]}`, protect: true, ...mark(beat.state === "written")});
            addNotes(beat.notes, `${where}的一拍`, beat.state === "written");
        }
    }
    return {items, withheld, withheldBeats};
}

/** 上一章停在哪；那一句不能写时整句都不写。 */
function joinText(exit: Exit, gate: Gate, {last}: OutlineJoin): string | null {
    if (last === null || exit.blockersOf(gate, {text: last.text}).length > 0) return null;
    return [`接上一章：停在“${last.text}”`, ...whereWho(exit, gate, last)].join("；");
}

const write = (exits: Exits, opened: readonly Opened[]): readonly BriefOutline[] => opened.map((item, index) => writeFrame(exits, item, opened, index));

const castIn = (outline: ChapterOutline): Participant[] => outline.groups.flatMap((group) => group.beats.filter(settled).flatMap((beat) => (["present", "mentioned"] as const).flatMap((role) =>
    beat[role].map(({who, label, as}) => ({role, ...(who === null ? {} : {who}), ...(label === null ? {} : {label}), ...(as === null ? {} : {as})})))));

/**
 * 简报别的段写到他时用哪个条目的名字：这一章戴着不能说的马甲就是那个马甲（几个时取计划里最先戴的，和“在场的人”一致），否则这一章涉及
 * 他或他公开的马甲时是本名。只涉及那个马甲的条目时是马甲。
 */
function elsewhereOf(opened: readonly Opened[], hidden: ReadonlySet<string>): ReadonlyMap<string, string> {
    const {view} = opened[0]!.gate.frame;
    const found = new Map<string, string>();
    const add = (entry: string): void => {
        const body = bodyOf(view, entry);
        if (!found.has(body)) found.set(body, entry);
    };
    const cast = [...opened.map(({frame}) => frame.participants), ...opened.map(({frame}) => castIn(frame.outline))].flat();
    for (const {as} of cast) if (as !== undefined && hidden.has(as)) add(as);
    const involved = [...cast.flatMap(({who}) => who ?? []), ...opened.flatMap(({frame, gate}) => gate.frame.view.chapterEntries(frame.outline.chapter, "planned"))];
    for (const entry of involved) if (!hidden.has(entry)) add(entry);
    for (const entry of involved) add(entry);
    return found;
}

const NO_FACES: Faces = {blockersOf: () => []};

/** 每个人只准用哪一边的名字：分段讲几条线时一起定，写手是一起读的。 */
function facesFor(opened: readonly Opened[], previousTail: string | null): {readonly chapter: Faces; readonly join: Faces} {
    // 哪些马甲不能说看简报那道关：只有它写出来的真相才算给了写手。
    const hidden = new Set(opened.flatMap(({frame}) => [...frame.gate.hiddenMasks]));
    if (hidden.size === 0) return {chapter: NO_FACES, join: NO_FACES};
    const {view} = opened[0]!.gate.frame;
    const elsewhere = elsewhereOf(opened, hidden);
    const recorder = () => {
        const [fixed, asked]: [Words[], Words[]] = [[], []];
        const exit: Exit = {
            verbatim: (text) => (fixed.push({text}), text),
            blockersOf: (gate, words) => {
                const entries = gate.withheldIn(words.text);
                if (entries.length === 0) asked.push(words);
                return entries;
            },
        };
        return {fixed, asked, exit};
    };
    const [own, joining] = [recorder(), recorder()];
    write({chapter: own.exit, join: joining.exit}, opened);
    const chapter = settleFaces(view, {hidden, elsewhere, fixed: own.fixed, asked: own.asked});
    // 对衔接来说，上一章末尾与这一章写出去的都已经定了。
    const settledWords = [...(previousTail === null ? [] : [{text: previousTail}]), ...own.fixed, ...own.asked.filter((words) => chapter.blockersOf(words).length === 0)];
    return {chapter, join: settleFaces(view, {hidden, elsewhere, fixed: settledWords, asked: joining.asked})};
}

/** 一章分段讲几条线时，每条线各写自己的细纲，标明是哪一段。`previousTail` 是简报里原样给的上一章末尾，只管衔接那一句。 */
export function briefOutline(frames: readonly OutlineFrame[], previousTail: string | null): BriefOutline {
    const opened = frames.map((frame): Opened => ({frame, gate: frame.widen(castIn(frame.outline))}));
    const faces = facesFor(opened, previousTail);
    const exitOf = ({blockersOf}: Faces): Exit => ({verbatim: (text) => text, blockersOf: (gate, words) => [...new Set([...gate.withheldIn(words.text), ...blockersOf(words)])]});
    const all = write({chapter: exitOf(faces.chapter), join: exitOf(faces.join)}, opened);
    // 一拍都没有时只剩段名，不算有细纲。
    const any = all.some((item, index) => item.items.some((entry) => entry.label !== opened[index]!.gate.frame.label));
    return {
        items: any ? all.flatMap((item) => item.items) : [],
        withheld: all.flatMap((item) => item.withheld),
        // 两条线都看得到的一拍只提示一次。
        withheldBeats: [...new Map(all.flatMap((item) => item.withheldBeats).map((item) => [item.beat, item])).values()],
    };
}
