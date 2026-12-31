/**
 * 细纲段的整体保证（docs/specs/plot/outline.md 输出 13）：对每一个身份不给写手的人，本名（含别名、公开马甲）是一边，不能说的马甲是另
 * 一边。这一章自己的内容只出现一边；怎么接上一章的那一句，连同上一章末尾与这一章，也只出现一边。原样给的文字不拦，但别的要让着它。
 *
 * 判断在这里独立写：名单是造书时自己定的，只看拼出来的文字，不调关卡，也不调实现里认名字的函数，否则两边会一起错。
 */

import {expect, test} from "bun:test";

import type {CastMember, Entry, Mark} from "@notnotype/nb-canon";

import {MARK_IDS, RECORD_IDS} from "../../shared/declarations";
import {seeded} from "../../testing/random-edits";
import {chapter, drafts, PlotWorld, present} from "../../testing/world";
import {chapterOutline} from "../outline";
import {composeAddOutlineNote, type NoteTarget} from "../outline/note-writes";
import {composeBrief, withheldFromOutline} from "./index";

/** 本名一边与不能说的马甲：互相不含对方的字，认名字只要看有没有这几个字。 */
const OWN = ["星瑕", "小瑕", "白衣客", "素衫人"];
const MASK = ["灰袍客", "灰衣人"];
const TARGET = "2";

interface Made {
    readonly w: PlotWorld;
    /** 每一拍的原话，原话是拼简报时照给的还是要过出口的。 */
    readonly beats: ReadonlyMap<string, {readonly text: string; readonly kind: "written" | "plan" | "idea"; readonly chapter: string}>;
    readonly tail: string;
    /** 本章有没有定了的拍让他戴着那个马甲。 */
    readonly worn: boolean;
    /** 本章没戴，而有定了的拍让他以本人或公开马甲出场：简报别的段写的是本名。 */
    readonly bare: boolean;
    readonly notes: ReadonlyMap<string, string>;
}

function make(seed: number): Made {
    const random = seeded(seed * 7919);
    for (let index = 0; index < 5; index += 1) random(2);
    const chance = (percent: number): boolean => random(100) < percent;
    const pick = <T>(items: readonly T[]): T => items[random(items.length)]!;
    const w = new PlotWorld(["1", TARGET]);
    const person = (name: string, aliases: readonly string[], extra: Partial<Entry> = {}): string => {
        const draft = drafts.person("tmp:x", name);
        return w.entry({...draft, ...extra, init: {...draft.init, aliases: [...aliases]}});
    };
    const hero = person("星瑕", ["小瑕"]);
    const mask = person("灰袍客", ["灰衣人"], {sameAs: hero});
    const open = person("白衣客", ["素衫人"], {sameAs: hero});
    const guard = person("卫兵", []);
    // 揭穿挂在他身上，或哪儿都不挂；两种这一章都不给真相。
    w.point("钟楼旧案", chance(50) ? hero : null, {保密: "topSecret", 揭穿: {ref: mask}});
    if (chance(60)) w.point("素衫的来历", hero, {保密: "common", 揭穿: {ref: open}});

    // 每本书偏向一边，偶尔两边都写：全随机时几乎每本都撞，看不出该给的有没有给。
    const lean = pick([[], OWN, MASK, MASK, [...OWN, ...MASK], [...OWN, ...MASK]]);
    let serial = 0;
    const say = (what: string, percent: number): string => {
        serial += 1;
        const names = lean.length > 0 && chance(percent) ? [pick(lean), ...(chance(15) ? [pick(lean)] : [])] : chance(6) ? [pick([...OWN, ...MASK])] : [];
        return `${names.join("与")}${what}第${String(serial)}回`;
    };
    const wears = lean === MASK ? 90 : lean === OWN ? 10 : 50;
    const cast = (): CastMember[] => [
        ...(chance(75) ? [{who: hero, role: chance(85) ? "present" as const : "mentioned" as const, ...(chance(wears) ? {as: mask} : chance(30) ? {as: open} : {})}] : []),
        ...(chance(50) ? [present(guard)] : []),
        ...(chance(15) ? [{label: say("的随从", 40), role: "present" as const}] : []),
    ];
    const place = () => w.entry({type: "地点", parent: null, folder: "", order: 0, init: {name: say("故居", 40), aliases: [], summary: "", text: [], data: {}}});
    const scenes = Array.from({length: 2}, () => w.publish([{ref: {kind: "record", id: "tmp:s"}, after: {id: "tmp:s", kind: RECORD_IDS.beatScene, version: 1, data: {title: say("夜谈", 40), place: chance(50) ? {entry: place()} : {label: say("后院", 40)}}}}])["tmp:s"]!);
    const beats = new Map<string, {text: string; kind: "written" | "plan" | "idea"; chapter: string}>();
    let worn = false;
    let bare = false;
    let order = 0;
    for (const [at, count] of [["1", 1 + random(3)], [TARGET, 2 + random(5)]] as const) {
        const quotes: string[] = [];
        for (let index = 0; index < count; index += 1) {
            order += 1;
            const kind = pick(["written", "written", "plan", "plan", "idea"] as const);
            const text = say("走过", kind !== "plan" ? 45 : lean.length > 4 ? 70 : 30);
            const marks: Mark[] = [...(chance(50) ? [{kind: MARK_IDS.inScene, version: 1, scene: pick(scenes)}] : []), ...(chance(25) ? [{kind: MARK_IDS.where, version: 1, ...(chance(50) ? {entry: place()} : {label: say("渡口", 40)})}] : [])];
            const members = cast();
            const quote = `原句${String(order)}。`;
            if (kind === "written") {
                quotes.push(quote);
                w.texts.set(at, quotes.join("\n"));
            }
            const id = w.change(chapter(at, order), {text, cast: members, marks, ...(kind === "written" ? {told: [{source: "chapter", chapter: at, quote}]} : {kind: "plan", ...(kind === "idea" ? {certainty: "idea" as const} : {}), told: [{source: "outline", chapter: at, anchor: "细纲"}]})});
            beats.set(id, {text, kind, chapter: at});
            if (at === TARGET && kind !== "idea" && members.some((member) => member.as === mask)) worn = true;
            if (at === TARGET && kind !== "idea" && members.some((member) => member.who === hero && member.as !== mask)) bare = true;
        }
        // 上一章末尾用哪一边与这一章无关，也可以没写名字。
        w.texts.set(at, `${quotes.join("\n")}\n${at === "1" ? `${chance(60) ? pick([...OWN, ...MASK]) : ""}离开了` : ""}`);
    }
    if (chance(20)) w.world = w.world.withOptions({...w.world.options, chapterLines: new Map([[TARGET, [{line: "main", from: 1}, {line: "main", from: 30}]]])});

    const notes = new Map<string, string>();
    const note = (on: NoteTarget): void => {
        const text = say("要慢", 50);
        const composed = composeAddOutlineNote({view: w.view()}, {chapter: TARGET, on, text});
        if (!composed.ok) throw new Error(composed.code);
        notes.set(w.publish(composed.puts)["tmp:note"]!, text);
    };
    const {groups} = chapterOutline(w.view(), TARGET);
    if (chance(60)) note({kind: "chapter"});
    for (const group of groups) {
        if (chance(40)) note({kind: "group", scene: group.scene, beats: group.beats.map((beat) => beat.beat)});
        for (const beat of group.beats) if (chance(40)) note({kind: "beat", beat: beat.beat});
    }
    return {w, beats, tail: w.texts.get("1")!, worn, bare: bare && !worn, notes};
}

const names = (text: string, side: readonly string[]): boolean => side.some((name) => text.includes(name));

test("随机的书：这一章自己的只出现一边，衔接那句连同上一章末尾只出现一边；用不着让的一个字不少", () => {
    const problems: string[] = [];
    const seen = {maskNoteGiven: 0, ownNoteGiven: 0, noteHeld: 0, writtenWithName: 0, beatHeld: 0, maskPresent: 0, ownPresent: 0, title: 0, place: 0, join: 0, joinDropped: 0, bothVerbatim: 0, tailOther: 0, joinNames: 0, planNamesOwn: 0, planNamesMask: 0, tailNames: 0, calm: 0, twoParts: 0};
    for (let seed = 1; seed <= 80; seed += 1) {
        const book = make(seed);
        const result = composeBrief({view: book.w.view(), chapter: TARGET, targetWords: 2000, pluginVersion: "test", digest: (text) => text});
        if (typeof result === "string") throw new Error(result);
        const lines = result.common.find((section) => section.key === "outline")!.items.map((item) => item.text);
        const plans = [...book.beats.values()].filter((beat) => beat.chapter === TARGET && beat.kind === "plan").map((beat) => beat.text);
        const isPlan = (line: string): boolean => plans.some((text) => line.startsWith(`- ${text}`));
        const join = lines.find((line) => line.startsWith("接上一章")) ?? "";
        // 原样给的是计划里的拍的原话；其余的字都是细纲段自己写出去的。
        const verbatim = plans.join("\n");
        const own = lines.filter((line) => !isPlan(line) && line !== join).join("\n");
        const [fixedOwn, fixedMask] = [names(verbatim, OWN), names(verbatim, MASK)];
        const [ownSide, maskSide] = [names(own, OWN), names(own, MASK)];
        const report = (what: string): void => void problems.push(`种子 ${String(seed)}：${what}\n${lines.join("\n")}\n〔上一章末尾〕${book.tail}`);
        if (ownSide && (maskSide || fixedMask)) report("细纲段写了本名一边，另一处有马甲名");
        if (maskSide && fixedOwn) report("细纲段写了马甲名，原样给的文字里有本名一边");
        const beside = [book.tail, own, verbatim].join("\n");
        if (names(join, OWN) && (names(join, MASK) || names(beside, MASK))) report("衔接写了本名一边，它自己、上一章末尾或这一章里有马甲名");
        if (names(join, MASK) && names(beside, OWN)) report("衔接写了马甲名，上一章末尾或这一章里有本名一边");
        if (book.worn && ownSide) report("这一章他戴着马甲，细纲段写了本名一边");
        if (book.bare && maskSide) report("这一章他以本人出场，细纲段写了马甲名");
        for (const plan of plans) if (!lines.some((line) => line.startsWith(`- ${plan}`))) report(`计划的原话没给：${plan}`);

        // 设想的拍与只在它上面的东西一个字都不带。
        for (const beat of book.beats.values()) if (beat.kind === "idea" && own.includes(beat.text)) report(`写了还没定的拍：${beat.text}`);
        const heldNotes = new Map(result.hints.filter((hint) => hint.code === "nbook.plot.brief.noteWithheld").map((hint) => [hint.objects![0]!.id, hint.reason]));
        const heldBeats = new Set(result.hints.filter((hint) => hint.code === "nbook.plot.brief.beatWithheld").map((hint) => hint.objects![0]!.id));
        for (const [id, text] of book.notes) if (heldNotes.has(id) === own.includes(`作者注释：${text}`)) report(`注释给没给，与提示对不上：${text}`);
        for (const [id, beat] of book.beats) if (beat.chapter === TARGET && beat.kind === "written" && heldBeats.has(id) === own.includes(`- ${beat.text}`)) report(`写过的拍给没给，与提示对不上：${beat.text}`);
        // 作者那边看到的，和拼简报时扣下的是同一批。
        const read = withheldFromOutline(book.w.view(), TARGET, undefined);
        expect(new Set(read.notes.map((item) => item.note))).toEqual(new Set(heldNotes.keys()));
        expect(new Set(read.beats.map((item) => item.beat))).toEqual(heldBeats);

        // 作者写的字从头到尾只有一边、又合这一章的装扮时，不该扣任何东西；上一章写了什么不算。
        const here = [...book.beats].flatMap(([id, beat]) => (beat.chapter === TARGET ? [book.w.world.data.changes.get(id)!] : []));
        const written = [verbatim, ...book.notes.values(), ...here.map((change) => change.text), ...[...book.w.world.data.entries.values()].filter((entry) => entry.type === "地点").map((entry) => entry.init.name), JSON.stringify([...book.w.world.data.records.values()].map((record) => record.data)), JSON.stringify(here.map((change) => [change.marks, (change.cast ?? []).map((member) => member.label)]))].join("\n");
        if (book.worn ? !names(written, OWN) : !names(written, MASK) && !here.some((change) => change.cast?.some((member) => member.as !== undefined && book.w.world.data.entries.get(member.as)!.init.name === "灰袍客"))) {
            seen.calm += 1;
            if (heldBeats.size > 0 || [...heldNotes.values()].includes("name")) report("没有要让的，却扣了东西");
        }

        const presentLines = lines.filter((line) => line.includes("在场："));
        for (const text of book.notes.values()) if (own.includes(text)) { if (names(text, MASK)) seen.maskNoteGiven += 1; if (names(text, OWN)) seen.ownNoteGiven += 1; }
        seen.noteHeld += [...heldNotes.values()].filter((reason) => reason === "name").length;
        seen.beatHeld += heldBeats.size;
        if ([...book.beats.values()].some((beat) => beat.kind === "written" && names(beat.text, [...OWN, ...MASK]) && own.includes(`- ${beat.text}`))) seen.writtenWithName += 1;
        if (presentLines.some((line) => names(line, MASK))) seen.maskPresent += 1;
        if (presentLines.some((line) => names(line, OWN))) seen.ownPresent += 1;
        if (lines.some((line) => /^第 \d+ 场：/u.test(line) && names(line, [...OWN, ...MASK]))) seen.title += 1;
        if (lines.some((line) => /地点：[^；]*(?:星瑕|小瑕|白衣客|素衫人|灰袍客|灰衣人)/u.test(line))) seen.place += 1;
        if (lines.some((line) => line.startsWith("接上一章"))) seen.join += 1; else seen.joinDropped += 1;
        if (fixedOwn && fixedMask) seen.bothVerbatim += 1;
        // 上一章末尾用的是另一边，这一章照写自己的。
        if ((names(book.tail, OWN) && maskSide) || (names(book.tail, MASK) && ownSide)) seen.tailOther += 1;
        if (names(join, [...OWN, ...MASK])) seen.joinNames += 1;
        if (names(plans.join("\n"), OWN)) seen.planNamesOwn += 1;
        if (names(plans.join("\n"), MASK)) seen.planNamesMask += 1;
        if (names(book.tail, [...OWN, ...MASK])) seen.tailNames += 1;
        if (result.parts.length === 2) seen.twoParts += 1;
    }
    expect(problems.slice(0, 3).join("\n\n")).toBe("");
    expect(problems).toHaveLength(0);
    // 网不能是空的：该给的给过、该扣的扣过，每种都走到。
    for (const [name, count] of Object.entries(seen)) expect({name, covered: count > 2}).toEqual({name, covered: true});
}, 120_000);
