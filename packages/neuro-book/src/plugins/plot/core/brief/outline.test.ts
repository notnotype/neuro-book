/** 简报的细纲段（docs/specs/plot/brief.md 输出 1、12、15，plot/outline.md 输出 12、13）：现算的细纲怎么写给写手。 */

import {describe, expect, test} from "bun:test";

import type {CastMember} from "@notnotype/nb-canon";

import {MARK_IDS, RECORD_IDS} from "../../shared/declarations";
import {chapter, PlotWorld, present, type ChangeOptions} from "../../testing/world";
import {composeAddOutlineNote, composeEditOutlineNote} from "../outline/note-writes";
import type {NoteTarget} from "../outline/note-writes";
import {composeBrief, composePipelineBrief, withheldOutlineNotes, type BriefInput, type BriefResult} from "./index";

const digest = (text: string) => `sha:${String(text.length)}:${text}`;
class Book extends PlotWorld {
    #order = 0;

    tell(ch: string, text: string, options: Omit<ChangeOptions, "told"> = {}): string {
        const order = ++this.#order;
        return this.change(chapter(ch, order), {kind: "plan", text, ...options, told: [{source: "outline", chapter: ch, anchor: "细纲"}]});
    }

    note(ch: string, on: NoteTarget, text: string): string {
        const composed = composeAddOutlineNote({view: this.view()}, {chapter: ch, on, text});
        if (!composed.ok) throw new Error(composed.code);
        return this.publish(composed.puts)["tmp:note"]!;
    }

    brief(ch: string, extra: Partial<BriefInput> = {}): BriefResult {
        const result = composeBrief({view: this.view(), chapter: ch, targetWords: 2000, pluginVersion: "test", digest, ...extra});
        if (typeof result === "string") throw new Error(result);
        return result;
    }
}
const outlineOf = (result: BriefResult): string => result.common.find((section) => section.key === "outline")!.items.map((item) => item.text).join("\n");
const cast = (...who: string[]): CastMember[] => who.map(present);

describe("现算的细纲段", () => {
    test("接上一章、场名、地点、在场的人、各拍原话与作者注释；设定变化、知情、伏笔只在原来各段写", () => {
        const w = new Book(["1", "2"]);
        const [xia, jin] = [w.person("星瑕"), w.person("星瑾")];
        w.tell("1", "站在门口", {cast: cast(xia), marks: [{kind: MARK_IDS.where, version: 1, label: "门口"}]});
        const scene = w.publish([{ref: {kind: "record", id: "tmp:s"}, after: {id: "tmp:s", kind: RECORD_IDS.beatScene, version: 1, data: {title: "茶馆夜谈", place: {label: "茶馆"}}}}])["tmp:s"]!;
        const inScene = [{kind: MARK_IDS.inScene, version: 1, scene}];
        const enter = w.tell("2", "进门", {cast: cast(xia), marks: inScene});
        const sit = w.tell("2", "落座", {cast: cast(xia, jin), marks: inScene});
        w.tell("2", "回家", {cast: cast(w.person("彗"))});
        w.note("2", {kind: "chapter"}, "这一章要短");
        w.note("2", {kind: "group", scene, beats: [enter, sit]}, "全程不点灯");
        w.note("2", {kind: "beat", beat: sit}, "先写手，再写脸");
        expect(outlineOf(w.brief("2"))).toBe([
            "作者注释：这一章要短",
            "接上一章：停在“站在门口”；地点：门口；在场：星瑕",
            "第 1 场：茶馆夜谈",
            "地点：茶馆；在场：星瑕、星瑾",
            "作者注释：全程不点灯",
            "- 进门",
            "- 落座",
            "作者注释：先写手，再写脸",
            "第 2 场",
            "在场：彗",
            "- 回家",
        ].join("\n"));
        const pipeline = composePipelineBrief({view: w.view(), chapter: "2", targetWords: 2000, pluginVersion: "test", digest});
        expect(typeof pipeline === "string" ? pipeline : pipeline.text).toContain("作者注释：全程不点灯");
    });

    test("调用方给了细纲就照写，不混进现算的与注释，也不报注释的提示；给空串也是给了", () => {
        const w = new Book(["1"]);
        w.tell("1", "进门");
        w.note("1", {kind: "chapter"}, "注");
        expect(outlineOf(w.brief("1", {outline: "我写的细纲\n第二行"}))).toBe("我写的细纲\n第二行");
        expect(w.brief("1", {outline: ""}).text).not.toContain("注");
        expect(w.brief("1", {outline: ""}).record.outlineDigest).toBe(digest(""));
    });

    test("空章写“无”；设想、待定的拍不写，挂在它们上面的注释不给写手，说明是还没定", () => {
        const w = new Book(["1", "2"]);
        expect(w.brief("1").text).toContain("## 细纲\n无");
        const idea = w.tell("1", "也许", {certainty: "idea"});
        w.tell("1", "定了的");
        const note = w.note("1", {kind: "beat", beat: idea}, "注");
        const result = w.brief("1");
        expect(outlineOf(result)).toBe("第 1 场\n- 定了的");
        expect(result.hints).toContainEqual({code: "nbook.plot.brief.noteWithheld", objects: [{kind: "record", id: note}], range: {from: "1", to: "1"}, reason: "unsettled"});
        expect(withheldOutlineNotes(w.view(), "1", undefined)).toEqual([{note, reason: "unsettled", entries: []}]);
    });

    test("注释写到绝密的事或马甲底下的本名：整条扣下，说清写到了谁；改掉就给", () => {
        const w = new Book(["1"]);
        const hero = w.person("林晚");
        const mask = w.person("旅人", {sameAs: hero});
        const truth = w.point("旅人就是林晚", hero, {保密: "topSecret", 揭穿: {ref: mask}});
        const beat = w.tell("1", "旅人进城", {cast: [{who: hero, as: mask, role: "present"}]});
        const bad = w.note("1", {kind: "beat", beat}, "旅人就是林晚，这里先别露");
        w.note("1", {kind: "beat", beat}, "旅人走得很慢");
        const result = w.brief("1");
        expect(result.text).not.toContain("林晚");
        expect(outlineOf(result)).toBe("第 1 场\n在场：旅人\n- 旅人进城\n作者注释：旅人走得很慢");
        const [held] = withheldOutlineNotes(w.view(), "1", undefined);
        expect({note: held!.note, reason: held!.reason, entries: [...held!.entries].sort()}).toEqual({note: bad, reason: "name", entries: [hero, truth].sort()});
        const edited = composeEditOutlineNote({view: w.view()}, {id: bad, seen: "旅人就是林晚，这里先别露", text: "他是谁先别露"});
        if (!edited.ok) throw new Error(edited.code);
        w.publish(edited.puts);
        expect(outlineOf(w.brief("1"))).toContain("作者注释：他是谁先别露");
        expect(withheldOutlineNotes(w.view(), "1", undefined)).toEqual([]);
    });

    test("没处挂的注释不给写手", () => {
        const w = new Book(["1"]);
        const beat = w.tell("1", "进门");
        w.note("1", {kind: "beat", beat}, "写给没了的拍");
        w.publish([{ref: {kind: "change", id: beat}, after: {...w.world.data.changes.get(beat)!, status: "undone"}}]);
        expect(w.brief("1").text).not.toContain("写给没了的拍");
    });

    test("同样的输入逐字相同；改一条注释，记录里细纲的摘要就变", () => {
        const w = new Book(["1"]);
        w.tell("1", "进门");
        const id = w.note("1", {kind: "chapter"}, "原文");
        const first = w.brief("1");
        expect(w.brief("1").text).toBe(first.text);
        const edited = composeEditOutlineNote({view: w.view()}, {id, seen: "原文", text: "改了"});
        if (!edited.ok) throw new Error(edited.code);
        w.publish(edited.puts);
        expect(w.brief("1").record.outlineDigest).not.toBe(first.record.outlineDigest);
    });

    test("三十拍的长章超出篇幅：先省地点、在场的人与衔接，各拍原话与注释一条不少", () => {
        const w = new Book(["1", "2"]);
        const people = Array.from({length: 6}, (_, index) => w.person(`人物${String(index)}`));
        w.tell("1", "上一章末拍");
        const all = Array.from({length: 30}, (_, index) => `第 ${String(index + 1)} 拍，${"话".repeat(95)}`);
        const beats = all.map((text, index) => w.tell("2", text, {cast: cast(people[Math.floor(index / 5)]!)}));
        for (const beat of beats.slice(0, 10)) w.note("2", {kind: "beat", beat}, `写给 ${beat}`);
        const result = w.brief("2");
        const text = outlineOf(result);
        for (const [index, line] of all.entries()) expect(text).toContain(`- ${line}`), index < 10 && expect(text).toContain(`写给 ${beats[index]!}`);
        expect(text).not.toContain("在场：");
        expect(text).not.toContain("接上一章");
        expect(result.record.omitted).toContain("细纲：第 1 场的地点与在场的人");
        // 短章不省。
        expect(w.brief("1").record.omitted).toEqual([]);
    });
});
