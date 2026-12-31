/**
 * 简报的细纲段（docs/specs/plot/brief.md 输出 1、12、16，plot/outline.md 输出 12、13）：调用方没给细纲时，把算出来的细纲写给写手，
 * 作者的注释跟着写。各拍原话与“本章计划”一样照原样给；场名、地点这些由程序拼进来的字过关卡，碰到不能给的名字就不写；注释是作者
 * 自己的话，不改写：碰到了整条扣下，说清是哪条、因为什么。
 */

import type {CanonReadView, StoryChange} from "@notnotype/nb-canon/schema";

import {chapterOutline} from "../outline";
import type {OutlineBeat, OutlineGroup, OutlineJoin, OutlineMember, OutlineNote} from "../outline";
import type {BeatPlace} from "../beats/types";
import type {Gate} from "./gate";
import type {BriefItem} from "./types";

/** 一条没写进简报的注释。没处挂的注释不在这里：它们本来就不给写手。 */
export interface WithheldNote {
    readonly note: string;
    /** `name`：写到了这一章不能给写手的条目。`unsettled`：它挂的拍还是设想或待定，细纲段不写那一拍。 */
    readonly reason: "name" | "unsettled";
    /** `name` 时写到的是哪些条目。 */
    readonly entries: readonly string[];
}

export interface BriefOutline {
    readonly items: readonly BriefItem[];
    readonly withheld: readonly WithheldNote[];
}

const settled = (beat: Pick<OutlineBeat, "idea" | "held">): boolean => !beat.idea && !beat.held;
const TIME = {main: "", flashback: "（补叙）", foreshadow: "（预叙）"} as const;

/** 一份框架的细纲：`gates` 是全部框架的关卡，整章的注释哪一份都要能给。 */
function framed(gate: Gate, gates: readonly Gate[], chapter: string, first: boolean, single: boolean): BriefOutline {
    const outline = chapterOutline(gate.frame.view, chapter);
    const items: BriefItem[] = [];
    const withheld: WithheldNote[] = [];
    const clear = (text: string): boolean => gate.withheldIn(text).length === 0;
    const memberName = (member: OutlineMember): string | null => (member.who !== null ? gate.name(member.as ?? member.who) : member.label !== null && clear(member.label) ? member.label : null);
    const placeName = (place: BeatPlace): string | null => {
        if ("label" in place) return clear(place.label) ? place.label : null;
        return gate.kind(place.entry) === "plain" ? gate.name(place.entry) : null;
    };
    const whereWho = (head: Pick<OutlineGroup, "places" | "present">): string[] => {
        const places = head.places.flatMap((place) => placeName(place) ?? []);
        const people = [...new Set(head.present.flatMap((member) => memberName(member) ?? []))];
        return [...(places.length === 0 ? [] : [`地点：${places.join("、")}`]), ...(people.length === 0 ? [] : [`在场：${people.join("、")}`])];
    };
    const addNotes = (notes: readonly OutlineNote[], where: string, by: readonly Gate[] = [gate]): void => {
        for (const note of notes) {
            const entries = [...new Set(by.flatMap((item) => item.withheldIn(note.text)))];
            if (entries.length > 0) withheld.push({note: note.id, reason: "name", entries});
            else items.push({label: `${where}的作者注释`, text: `作者注释：${note.text}`, protect: true});
        }
    };
    if (first) addNotes(outline.notes, "整章", gates);
    if (!single && gate.frame.label !== null) items.push({label: gate.frame.label, text: `〔${gate.frame.label}〕`, protect: true});
    const join = outline.join === null ? null : joinText(gate.frame.view, outline.join, clear, whereWho);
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
        items.push({label: where, text: `${where}${group.title !== null && clear(group.title) ? `：${group.title}` : ""}${group.time === null ? "" : TIME[group.time]}`, protect: true});
        // 设想、待定的拍不写，只在那些拍上出现的人与地点也就不列。
        const context = whereWho(beats.length === group.beats.length ? group : {places: group.places, present: beats.flatMap((beat) => beat.present)});
        if (context.length > 0) items.push({label: `${where}的地点与在场的人`, text: context.join("；")});
        addNotes(group.notes, where);
        for (const beat of beats) {
            items.push({label: `${where}的一拍`, text: `- ${beat.text}${beat.time === null || beat.time === group.time ? "" : TIME[beat.time]}`, protect: true});
            addNotes(beat.notes, `${where}的一拍`);
        }
    }
    return {items, withheld};
}

/** 上一章最后一拍讲的是读者已读到的；它碰到这一章不能给的名字、或还没定时整句不写。 */
function joinText(view: CanonReadView, join: OutlineJoin, clear: (text: string) => boolean, whereWho: (head: Pick<OutlineGroup, "places" | "present">) => string[]): string | null {
    if (join.last === null || !clear(join.last.text)) return null;
    const change = view.object({kind: "change", id: join.last.beat}) as StoryChange | undefined;
    if (change === undefined || change.status !== "active" || change.certainty === "idea") return null;
    return [`接上一章：停在“${join.last.text}”`, ...whereWho(join.last)].join("；");
}

/** 一章分段讲几条线时，每条线各写自己的细纲，标明是哪一段。 */
export function briefOutline(gates: readonly Gate[], chapter: string): BriefOutline {
    const all = gates.map((gate, index) => framed(gate, gates, chapter, index === 0, gates.length === 1));
    const items = all.flatMap((item) => item.items);
    // 一拍都没有时只剩段名，不算有细纲。
    return {items: all.some((item, index) => item.items.some((entry) => entry.label !== gates[index]!.frame.label)) ? items : [], withheld: all.flatMap((item) => item.withheld)};
}
