/** 简报的细纲段（docs/specs/plot/brief.md 输出 1、12、15，plot/outline.md 输出 12、13）：现算的细纲怎么写给写手。 */

import {describe, expect, test} from "bun:test";

import type {CastMember} from "@notnotype/nb-canon";

import {MARK_IDS, RECORD_IDS} from "../../shared/declarations";
import {chapter, PlotWorld, present, type ChangeOptions} from "../../testing/world";
import {chapterOutline} from "../outline";
import {composeAddOutlineNote, composeEditOutlineNote} from "../outline/note-writes";
import type {NoteTarget} from "../outline/note-writes";
import {composeBrief, composePipelineBrief, withheldFromOutline, type BriefInput, type BriefResult} from "./index";

const digest = (text: string) => `sha:${String(text.length)}:${text}`;
class Book extends PlotWorld {
    #order = 0;

    tell(ch: string, text: string, options: Omit<ChangeOptions, "told"> = {}): string {
        const order = ++this.#order;
        return this.change(chapter(ch, order), {kind: "plan", text, ...options, told: [{source: "outline", chapter: ch, anchor: "细纲"}]});
    }

    /** 已写进正文的一拍：正文里有它的原句。 */
    written(ch: string, text: string, options: Omit<ChangeOptions, "told"> = {}): string {
        const order = ++this.#order;
        const quote = `正文第 ${String(order)} 句。`;
        this.texts.set(ch, `${this.texts.get(ch) ?? ""}${quote}\n`);
        return this.change(chapter(ch, order), {text, ...options, told: [{source: "chapter", chapter: ch, quote}]});
    }

    /** 星瑕与他的马甲灰袍客；揭穿是绝密、各章都不揭示，所以他戴着马甲的那一章里身份不给写手。 */
    masked(): {readonly hero: string; readonly mask: string; readonly as: CastMember[]} {
        const hero = this.person("星瑕");
        const mask = this.person("灰袍客", {sameAs: hero});
        this.point("王女的下落", hero, {保密: "topSecret", 揭穿: {ref: mask}});
        return {hero, mask, as: [{who: hero, as: mask, role: "present"}]};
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
        expect(withheldFromOutline(w.view(), "1", undefined).notes).toEqual([{note, reason: "unsettled", entries: []}]);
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
        const [held] = withheldFromOutline(w.view(), "1", undefined).notes;
        expect({note: held!.note, reason: held!.reason, entries: [...held!.entries].sort()}).toEqual({note: bad, reason: "name", entries: [hero, truth].sort()});
        const edited = composeEditOutlineNote({view: w.view()}, {id: bad, seen: "旅人就是林晚，这里先别露", text: "他是谁先别露"});
        if (!edited.ok) throw new Error(edited.code);
        w.publish(edited.puts);
        expect(outlineOf(w.brief("1"))).toContain("作者注释：他是谁先别露");
        expect(withheldFromOutline(w.view(), "1", undefined).notes).toEqual([]);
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

    const beatHint = (ch: string, beat: string) => ({code: "nbook.plot.brief.beatWithheld", objects: [{kind: "change", id: beat}], range: {from: ch, to: ch}, reason: "name"});
    const WITHHELD = "- （这一拍写到本章不能写的设定，略去）";

    test("写进正文的拍只有细纲段给：原话写到不能给的名字就略去并提示，别的照给", () => {
        const w = new Book(["1"]);
        const {hero, as} = w.masked();
        const bad = w.written("1", "星瑕在钟楼换上灰袍", {cast: as});
        w.written("1", "钟声响了三下", {cast: as});
        w.tell("1", "灰袍客出现在广场", {cast: as});
        const result = w.brief("1");
        expect(outlineOf(result)).toBe(["第 1 场", "在场：灰袍客", WITHHELD, "- 钟声响了三下", "- 灰袍客出现在广场"].join("\n"));
        expect(result.text).not.toContain("星瑕");
        expect(result.hints).toContainEqual(beatHint("1", bad) as never);
        const pipeline = composePipelineBrief({view: w.view(), chapter: "1", targetWords: 2000, pluginVersion: "test", digest});
        expect(typeof pipeline === "string" ? pipeline : pipeline.text).not.toContain("星瑕");
        // 作者那边看得到是哪一拍、写到了谁。
        expect(withheldFromOutline(w.view(), "1", undefined).beats).toEqual([{beat: bad, entries: [hero]}]);
    });

    test("马甲只在写进正文的拍里戴着、计划里没有他：本名照样不给", () => {
        const w = new Book(["1"]);
        const {as, hero} = w.masked();
        const bad = w.written("1", "星瑕在钟楼换上灰袍", {cast: as});
        const note = w.note("1", {kind: "beat", beat: bad}, "星瑕要慢");
        w.tell("1", "卫兵换岗", {cast: cast(w.person("卫兵"))});
        const result = w.brief("1");
        expect(outlineOf(result)).toBe(["第 1 场", "在场：灰袍客", WITHHELD, "第 2 场", "在场：卫兵", "- 卫兵换岗"].join("\n"));
        expect(result.hints).toContainEqual(beatHint("1", bad) as never);
        expect(withheldFromOutline(w.view(), "1", undefined).notes).toEqual([{note, reason: "name", entries: [hero]}]);
    });

    test("揭穿只到保密档，但简报没写它的真相：不算给了，本名照样不给", () => {
        const w = new Book(["1"]);
        const hero = w.person("星瑕");
        const mask = w.person("灰袍客", {sameAs: hero});
        w.point("谁在袍子底下", null, {保密: "secret", 揭穿: {ref: mask}});
        const bad = w.written("1", "星瑕在钟楼换上灰袍", {cast: [{who: hero, as: mask, role: "present"}]});
        const result = w.brief("1");
        expect(result.text).not.toContain("谁在袍子底下");
        expect(outlineOf(result)).toBe(`第 1 场\n在场：灰袍客\n${WITHHELD}`);
        expect(result.hints).toContainEqual(beatHint("1", bad) as never);
    });

    test("计划里的拍原话照给：它写了本名时，同一场不再写出马甲名", () => {
        const w = new Book(["1"]);
        const {as} = w.masked();
        const guard = w.person("卫兵");
        const beat = w.tell("1", "星瑕在钟楼换衣服", {cast: [...as, present(guard)]});
        const note = w.note("1", {kind: "beat", beat}, "灰袍客别出声");
        w.note("1", {kind: "beat", beat}, "卫兵别出声");
        const result = w.brief("1");
        expect(outlineOf(result)).toBe("第 1 场\n在场：卫兵\n- 星瑕在钟楼换衣服\n作者注释：卫兵别出声");
        expect(result.hints.filter((hint) => hint.code === "nbook.plot.brief.noteWithheld").map((hint) => hint.objects![0]!.id)).toEqual([note]);
        // 只有一个字的马甲名，按文字比认不出，按人认。
        const short = new Book(["1"]);
        const hero = short.person("星瑕");
        const mask = short.person("影", {sameAs: hero});
        short.point("王女的下落", hero, {保密: "topSecret", 揭穿: {ref: mask}});
        short.tell("1", "星瑕在钟楼换衣服", {cast: [{who: hero, as: mask, role: "present"}]});
        expect(outlineOf(short.brief("1"))).toBe("第 1 场\n- 星瑕在钟楼换衣服");
    });

    test("同一章里他也以本人出场：那一场不写他是马甲", () => {
        const w = new Book(["1"]);
        const {hero, as} = w.masked();
        const place = (label: string) => [{kind: MARK_IDS.where, version: 1, label}];
        w.tell("1", "在花园独坐", {cast: cast(hero), marks: place("花园")});
        w.tell("1", "登台", {cast: as, marks: place("广场")});
        expect(outlineOf(w.brief("1"))).toBe("第 1 场\n地点：花园\n- 在花园独坐\n第 2 场\n地点：广场；在场：灰袍客\n- 登台");
    });

    describe("怎么接上一章", () => {
        test("上一章他以本人出场、这一章戴马甲：不列他，也不写成马甲", () => {
            const w = new Book(["1", "2"]);
            const {hero, as} = w.masked();
            w.texts.set("1", "星瑕独自坐在花园里。\n");
            w.tell("1", "在花园独坐", {cast: [...cast(hero), present(w.person("园丁"))]});
            w.tell("2", "登台", {cast: as});
            expect(outlineOf(w.brief("2"))).toBe("接上一章：停在“在花园独坐”；在场：园丁\n第 1 场\n在场：灰袍客\n- 登台");
        });

        test("上一章他戴着马甲、这一章不戴：那一句写到本名就不给", () => {
            const w = new Book(["1", "2"]);
            const {hero, as} = w.masked();
            w.tell("1", "星瑕脱下灰袍", {cast: as});
            w.tell("2", "回家", {cast: cast(hero)});
            expect(outlineOf(w.brief("2"))).toBe("第 1 场\n在场：星瑕\n- 回家");
        });

        test("上一章末尾的正文写着本名：衔接里不写他的马甲名", () => {
            const w = new Book(["1", "2"]);
            const {as} = w.masked();
            w.texts.set("1", "星瑕走进广场。\n");
            w.tell("1", "走进广场", {cast: as});
            w.tell("2", "登台", {cast: as});
            expect(outlineOf(w.brief("2"))).toStartWith("接上一章：停在“走进广场”\n第 1 场");
            // 那一句自己写了马甲名时整句不写。
            const named = new Book(["1", "2"]);
            const other = named.masked();
            named.texts.set("1", "星瑕走进广场。\n");
            named.tell("1", "灰袍客走进广场", {cast: other.as});
            named.tell("2", "登台", {cast: other.as});
            expect(outlineOf(named.brief("2"))).toBe("第 1 场\n在场：灰袍客\n- 登台");
        });

        test("上一章最后是设想或待定的拍：接在最后一条定了的拍上，那几拍的人与地点不带", () => {
            const w = new Book(["1", "2", "3"]);
            w.tell("1", "定了的收尾", {cast: cast(w.person("甲"))});
            w.tell("1", "也许还有一段", {certainty: "idea", cast: cast(w.person("乙"))});
            w.tell("2", "只有设想", {certainty: "idea"});
            w.tell("3", "开场");
            expect(outlineOf(w.brief("2"))).toBe("接上一章：停在“定了的收尾”；在场：甲");
            // 上一章一拍都没定：没有可接的。
            expect(outlineOf(w.brief("3"))).toBe("第 1 场\n- 开场");
        });
    });

    test("地点条目与在场的人，名字里写着不能给的名字就不写", () => {
        const w = new Book(["1", "2"]);
        const {as} = w.masked();
        const room = w.entry({type: "地点", parent: null, folder: "", order: 0, init: {name: "星瑕的闺房", aliases: [], summary: "", text: [], data: {}}});
        const maid = w.person("星瑕的侍女");
        const marks = [{kind: MARK_IDS.where, version: 1, entry: room}];
        w.written("1", "关门", {cast: [...as, present(maid)], marks});
        w.written("2", "进屋", {cast: [...as, present(maid)], marks});
        expect(outlineOf(w.brief("2"))).toBe("接上一章：停在“关门”；在场：灰袍客\n第 1 场\n在场：灰袍客\n- 进屋");
    });

    test("写到已删的人：注释扣下并说明是谁，作者仍看得到；还有同名的条目在时照给", () => {
        const w = new Book(["1"]);
        const gone = w.person("已删王子");
        w.tell("1", "进门");
        const note = w.note("1", {kind: "chapter"}, "别忘了已删王子");
        const bad = w.written("1", "已删王子走了");
        w.publish([{ref: {kind: "entry", id: gone}, after: {...w.world.data.entries.get(gone)!, deleted: true}}]);
        const result = w.brief("1");
        expect(result.text).not.toContain("已删王子");
        expect(result.hints).toContainEqual({code: "nbook.plot.brief.noteWithheld", objects: [{kind: "record", id: note}], range: {from: "1", to: "1"}, reason: "name"});
        expect(result.hints).toContainEqual(beatHint("1", bad) as never);
        expect(withheldFromOutline(w.view(), "1", undefined).notes).toEqual([{note, reason: "name", entries: [gone]}]);
        expect(chapterOutline(w.view(), "1").notes.map((item) => item.text)).toEqual(["别忘了已删王子"]);
        w.person("已删王子");
        expect(outlineOf(w.brief("1"))).toContain("作者注释：别忘了已删王子");
    });
});
