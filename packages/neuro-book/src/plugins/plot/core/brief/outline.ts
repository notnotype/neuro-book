/**
 * 简报的细纲段（docs/specs/plot/brief.md 输出 1、12、16，plot/outline.md 输出 12、13）：调用方没给细纲时，把算出来的细纲写给写手，
 * 作者的注释跟着写。
 *
 * 细纲列的拍比“本章计划”多：写进正文的也列。所以这里用自己的关卡，这一章的每一拍里戴过的马甲都算上（`widen`），不能用只看计划的
 * 那一道。每种文字都过它，只有一处例外：计划里的拍，原话在“本章计划”里照写，这里再遮没有意义。但它写了某人的本名时，旁边不能再
 * 由细纲写出他的马甲名（`Beside`），两句放在一起就是身份。
 */

import type {CanonReadView, StoryChange} from "@notnotype/nb-canon/schema";

import {chapterOutline} from "../outline";
import type {ChapterOutline, OutlineBeat, OutlineGroup, OutlineJoin, OutlineMember, OutlineNote} from "../outline";
import type {BeatPlace} from "../beats/types";
import {bodyOf} from "../knowledge";
import type {Participant} from "./context";
import * as fixed from "./fixed";
import type {Gate} from "./gate";
import type {BriefItem} from "./types";

/** 一条没写进简报的注释。没处挂的注释不在这里：它们本来就不给写手。 */
export interface WithheldNote {
    readonly note: string;
    /** `name`：写到了这一章不能给写手的条目。`unsettled`：它挂的拍还是设想或待定，细纲段不写那一拍。 */
    readonly reason: "name" | "unsettled";
    /** `name` 时写到的是哪些条目；是马甲时，说明它挂的拍写了这个人的本名。 */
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

/** 一份框架：简报的关卡、它的“本章计划”列了哪几拍，与加上更多参与者以后的关卡（给了哪些真相仍按简报那份）。 */
export interface OutlineFrame {
    readonly gate: Gate;
    readonly plans: ReadonlySet<string>;
    widen(more: readonly Participant[]): Gate;
}

/** 写手在同一处看得到谁的本名（身份不给写手的本体）。 */
type Beside = ReadonlySet<string>;

const settled = (beat: Pick<OutlineBeat, "idea" | "held">): boolean => !beat.idea && !beat.held;
const TIME = {main: "", flashback: "（补叙）", foreshadow: "（预叙）"} as const;

const participants = (members: readonly OutlineMember[], role: Participant["role"]): Participant[] =>
    members.map(({who, label, as}) => ({role, ...(who === null ? {} : {who}), ...(label === null ? {} : {label}), ...(as === null ? {} : {as})}));

const besideOf = (gate: Gate, texts: readonly string[]): Beside => new Set(texts.flatMap((text) => gate.withheldIn(text)).map((id) => bodyOf(gate.frame.view, id)).filter((id) => gate.identityWithheld(id)));

/** 作者写的一段字能不能给；不能时是写到的那些条目。 */
const blockersOf = (gate: Gate, beside: Beside, text: string): readonly string[] => [...new Set([...gate.withheldIn(text), ...gate.masksIn(text, beside)])];

/** 地点与在场的人：由程序拼进来的名字，不能给的不写，也不提示。 */
function whereWho(gate: Gate, beside: Beside, head: Pick<OutlineGroup, "places" | "present">): string[] {
    const allowed = (text: string): readonly string[] => (blockersOf(gate, beside, text).length === 0 ? [text] : []);
    const placeName = (place: BeatPlace): readonly string[] => ("label" in place ? allowed(place.label) : gate.kind(place.entry) === "plain" ? allowed(gate.name(place.entry)) : []);
    const memberName = (member: OutlineMember): readonly string[] => {
        if (member.who === null) return member.label === null ? [] : allowed(member.label);
        // 他在这里是以本人出场的：写本名不行，写成马甲又和正文、原话对得上，都会说出他是谁。
        if (member.as === null && gate.kind(member.who) === "rename") return [];
        return beside.has(bodyOf(gate.frame.view, member.who)) ? [] : allowed(gate.name(member.as ?? member.who));
    };
    const places = head.places.flatMap(placeName);
    const people = [...new Set(head.present.flatMap(memberName))];
    return [...(places.length === 0 ? [] : [`地点：${places.join("、")}`]), ...(people.length === 0 ? [] : [`在场：${people.join("、")}`])];
}

/** 一份框架的细纲：`gates` 是全部框架的关卡，整章的注释哪一份都要能给。 */
function framed({outline, gate, frame}: Opened, gates: readonly Gate[], first: boolean, previousTail: string | null): BriefOutline {
    const items: BriefItem[] = [];
    const withheld: WithheldNote[] = [];
    const withheldBeats: WithheldBeat[] = [];
    const addNotes = (notes: readonly OutlineNote[], where: string, beside: Beside, by: readonly Gate[] = [gate]): void => {
        for (const note of notes) {
            const entries = [...new Set(by.flatMap((item) => blockersOf(item, beside, note.text)))];
            if (entries.length > 0) withheld.push({note: note.id, reason: "name", entries});
            else items.push({label: `${where}的作者注释`, text: `作者注释：${note.text}`, protect: true});
        }
    };
    if (first) addNotes(outline.notes, "整章", new Set(), gates);
    if (gates.length > 1 && gate.frame.label !== null) items.push({label: gate.frame.label, text: `〔${gate.frame.label}〕`, protect: true});
    const join = outline.join === null ? null : joinText(frame, outline, outline.join, previousTail);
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
        const planned = (beat: OutlineBeat): boolean => frame.plans.has(beat.beat);
        const beside = besideOf(gate, beats.filter(planned).map((beat) => beat.text));
        const title = group.title !== null && blockersOf(gate, beside, group.title).length === 0 ? `：${group.title}` : "";
        items.push({label: where, text: `${where}${title}${group.time === null ? "" : TIME[group.time]}`, protect: true});
        // 设想、待定的拍不写，只在那些拍上出现的人与地点也就不列。
        const context = whereWho(gate, beside, beats.length === group.beats.length ? group : {places: group.places, present: beats.flatMap((beat) => beat.present)});
        if (context.length > 0) items.push({label: `${where}的地点与在场的人`, text: context.join("；")});
        addNotes(group.notes, where, beside);
        for (const beat of beats) {
            const entries = planned(beat) ? [] : gate.withheldIn(beat.text);
            if (entries.length > 0) withheldBeats.push({beat: beat.beat, entries});
            items.push({label: `${where}的一拍`, text: `- ${entries.length > 0 ? fixed.WITHHELD_BEAT : beat.text}${beat.time === null || beat.time === group.time ? "" : TIME[beat.time]}`, protect: true});
            addNotes(beat.notes, `${where}的一拍`, planned(beat) ? besideOf(gate, [beat.text]) : new Set());
        }
    }
    return {items, withheld, withheldBeats};
}

const castOf = (view: CanonReadView, beat: string): readonly Participant[] => (view.object({kind: "change", id: beat}) as StoryChange | undefined)?.cast ?? [];

/**
 * 上一章停在哪。那里戴的马甲这一章不一定戴，所以关卡要再加上那几个人；上一章末尾的正文原样给写手，那里写了谁的本名，这一句就不写
 * 他的马甲名。
 */
function joinText(frame: OutlineFrame, outline: ChapterOutline, {last}: OutlineJoin, previousTail: string | null): string | null {
    if (last === null) return null;
    const gate = frame.widen([...castIn(outline), ...participants(last.present, "present"), ...castOf(frame.gate.frame.view, last.beat)]);
    const beside = besideOf(gate, previousTail === null ? [] : [previousTail]);
    if (blockersOf(gate, beside, last.text).length > 0) return null;
    return [`接上一章：停在“${last.text}”`, ...whereWho(gate, beside, last)].join("；");
}

/** 细纲段写的全部拍里的人。 */
const castIn = (outline: ChapterOutline): Participant[] => outline.groups.flatMap((group) => group.beats.filter(settled).flatMap((beat) => [...participants(beat.present, "present"), ...participants(beat.mentioned, "mentioned")]));

interface Opened {
    readonly frame: OutlineFrame;
    readonly outline: ChapterOutline;
    readonly gate: Gate;
}

/** 一章分段讲几条线时，每条线各写自己的细纲，标明是哪一段。`previousTail` 是简报里原样给的上一章末尾。 */
export function briefOutline(frames: readonly OutlineFrame[], chapter: string, previousTail: string | null): BriefOutline {
    const opened = frames.map((frame): Opened => {
        const outline = chapterOutline(frame.gate.frame.view, chapter);
        return {frame, outline, gate: frame.widen(castIn(outline))};
    });
    const gates = opened.map((item) => item.gate);
    const all = opened.map((item, index) => framed(item, gates, index === 0, previousTail));
    // 一拍都没有时只剩段名，不算有细纲。
    const any = all.some((item, index) => item.items.some((entry) => entry.label !== gates[index]!.frame.label));
    return {
        items: any ? all.flatMap((item) => item.items) : [],
        withheld: all.flatMap((item) => item.withheld),
        // 两条线都看得到的一拍只提示一次。
        withheldBeats: [...new Map(all.flatMap((item) => item.withheldBeats).map((item) => [item.beat, item])).values()],
    };
}
