/**
 * 细纲注释（docs/specs/plot/outline.md 输出 6 到 11）：注释写在算出来的东西上，拍怎么改都得找得到。全部经真实的写入组合与发布。
 */

import {describe, expect, test} from "bun:test";

import {ChapterOrder} from "@notnotype/nb-canon";
import type {PluginRecord, WriteRequest} from "@notnotype/nb-canon";
import type {CanonReadView} from "@notnotype/nb-canon/schema";

import {OUTLINE_NOTE_MAX, RECORD_IDS} from "../../shared/declarations";
import {seeded} from "../../testing/random-edits";
import {chapter, drafts, PlotWorld, present} from "../../testing/world";
import {composeDeleteBeat} from "../beats/beats";
import {composeMoveItemToChapter, composeReorderItem, composeSetAsideItem} from "../beats/chapter-items";
import {composeAddToScene, composeJoinScene, composeRemoveFromScene} from "../beats/scenes";
import {composeClearChapterTellings, composeTellInChapter} from "../beats/tellings";
import type {BeatComposeResult, BeatWriteContext} from "../beats/types";
import {chapterOutline} from "./index";
import type {ChapterOutline, OutlineGroup} from "./index";
import {composeAddOutlineNote, composeDeleteOutlineNote, composeEditOutlineNote} from "./note-writes";
import type {NoteTarget} from "./note-writes";

class Desk {
    readonly w: PlotWorld;
    #sequence = 0;

    constructor(readonly chapters: readonly string[] = ["1", "2", "3"]) {
        this.w = new PlotWorld(chapters);
    }

    ctx(): BeatWriteContext {
        return {view: this.w.view()};
    }

    /** 一拍讲进一章的末尾；`cause` 给了才连得成一场（合场要几拍前后相因）。 */
    beat(ch: string, text: string, who?: string, cause?: string): string {
        const order = ++this.#sequence;
        return this.w.change(chapter(ch, order), {kind: "plan", text, ...(who === undefined ? {} : {cast: [present(who)]}), ...(cause === undefined ? {} : {causedBy: [{change: cause}]}), told: [{source: "outline", chapter: ch, anchor: "细纲"}]});
    }

    preview = (request: WriteRequest) => this.w.world.preview(request, "t");

    /** 发布一次组合的结果；返回修订与新建对象的正式 id。 */
    apply(composed: BeatComposeResult): {readonly revision: string; readonly id: string} {
        if (!composed.ok) throw new Error(JSON.stringify(composed));
        const result = this.w.world.publish({requestId: `desk-${String(++this.#sequence)}`, by: {kind: "author"}, what: "edit", title: "改", baseVersion: this.w.world.version, puts: composed.puts, ...(composed.adjust === undefined ? {} : {adjust: composed.adjust})}, "t");
        if (!result.ok) throw new Error(JSON.stringify(result.failure));
        this.w.world = result.world;
        return {revision: result.revision.id, id: result.ids[composed.createdId ?? ""] ?? ""};
    }

    revert(revision: string): void {
        const result = this.w.world.revert(revision, false, {requestId: `undo-${String(++this.#sequence)}`, by: {kind: "author"}, title: "撤销"}, "t");
        if (!result.ok) throw new Error(JSON.stringify(result.failure));
        this.w.world = result.world;
    }

    note(ch: string, on: NoteTarget, text: string): string {
        return this.apply(composeAddOutlineNote(this.ctx(), {chapter: ch, on, text})).id;
    }

    outline(ch: string): ChapterOutline {
        return chapterOutline(this.w.view(), ch);
    }

    removeChapter(id: string): void {
        this.w.world = this.w.world.withOptions({...this.w.world.options, order: new ChapterOrder(this.w.world.options.order.ids.filter((item) => item !== id))});
    }

    /** 注释此刻在哪：每处写成“章/挂在什么上/文字”。 */
    where(): readonly string[] {
        const view = this.w.view();
        return view.chapters.flatMap((ch) => places(chapterOutline(view, ch)));
    }
}

const places = (outline: ChapterOutline): readonly string[] => [
    ...outline.notes.map((note) => `${outline.chapter}/整章/${note.text}`),
    ...outline.groups.flatMap((group) => [
        ...group.notes.map((note) => `${outline.chapter}/${group.title ?? "临时组"}${note.moved ? "（原来的场没了）" : ""}/${note.text}`),
        ...group.beats.flatMap((beat) => beat.notes.map((note) => `${outline.chapter}/${beat.text}/${note.text}`)),
    ]),
    ...outline.unplaced.map((note) => `${outline.chapter}/没处挂 ${note.why} ${note.origin.title ?? ""}[${note.origin.beats.map((beat) => beat.text).join("、")}]/${note.text}`),
];
const onGroup = (group: OutlineGroup): NoteTarget => ({kind: "group", scene: group.scene, beats: group.beats.map((beat) => beat.beat)});

describe("写在哪、列在哪", () => {
    test("整章、一场、临时的一组、一拍上都能写；同一处写几条按先后列，不合并", () => {
        const d = new Desk();
        const a = d.beat("1", "进门", d.w.person("甲"));
        const b = d.beat("1", "落座", undefined, a);
        d.apply(composeJoinScene(d.ctx(), {beatIds: [a, b], title: "茶馆"}));
        d.beat("1", "回家", d.w.person("乙"));
        const [scene, loose] = d.outline("1").groups;
        d.note("1", {kind: "beat", beat: b}, "写慢一点");
        d.note("1", onGroup(scene!), "全程不点灯");
        d.note("1", onGroup(loose!), "一句带过");
        d.note("1", {kind: "chapter"}, "  这一章要短  ");
        d.note("1", {kind: "beat", beat: b}, "别写茶名");
        expect(d.where()).toEqual(["1/整章/这一章要短", "1/茶馆/全程不点灯", "1/落座/写慢一点", "1/落座/别写茶名", "1/临时组/一句带过"]);
    });

    test("没写过注释的作品：细纲里没有注释，挪拍、收起、删拍也不多写任何东西", () => {
        const d = new Desk();
        const [a, b] = [d.beat("1", "甲"), d.beat("1", "乙")];
        expect(d.where()).toEqual([]);
        for (const composed of [composeMoveItemToChapter(d.ctx(), {chapter: "1", beatId: a, to: "2", at: "end"}), composeSetAsideItem(d.ctx(), {chapter: "1", beatId: a}), composeDeleteBeat(d.ctx(), b)]) {
            if (!composed.ok) throw new Error(composed.code);
            expect(composed.puts.filter((put) => put.ref.kind === "record")).toEqual([]);
        }
        expect(d.w.world.data.records.size).toBe(0);
    });

    test("空的、超长的不收；上限以内照收", () => {
        const d = new Desk();
        for (const text of [" \n ", "长".repeat(OUTLINE_NOTE_MAX + 1)]) expect(composeAddOutlineNote(d.ctx(), {chapter: "1", on: {kind: "chapter"}, text})).toMatchObject({ok: false, code: "invalid-input"});
        d.note("1", {kind: "chapter"}, "长".repeat(OUTLINE_NOTE_MAX));
        expect(d.outline("1").notes).toHaveLength(1);
    });
});

describe("拍怎么改，注释都不丢", () => {
    test("改字、挪次序：跟着那一拍", () => {
        const d = new Desk();
        const [a, b] = [d.beat("1", "甲"), d.beat("1", "乙")];
        d.note("1", {kind: "beat", beat: b}, "注");
        d.w.publish([{ref: {kind: "change", id: b}, after: {...d.w.world.data.changes.get(b)!, text: "乙改了"}}]);
        d.apply(composeReorderItem(d.ctx(), {chapter: "1", beatId: b, before: a}));
        expect(d.outline("1").groups.flatMap((group) => group.beats.map((beat) => beat.text))).toEqual(["乙改了", "甲"]);
        expect(d.where()).toEqual(["1/乙改了/注"]);
    });

    test("挪到别的章跟着去；再先收起，在它最后在的那一章看得到，撤回就回到拍上", () => {
        const d = new Desk();
        const beat = d.beat("1", "拍");
        d.note("1", {kind: "beat", beat}, "注");
        d.apply(composeMoveItemToChapter(d.ctx(), {chapter: "1", beatId: beat, to: "3", at: "end"}));
        expect(d.where()).toEqual(["3/拍/注"]);
        const aside = d.apply(composeSetAsideItem(d.ctx(), {chapter: "3", beatId: beat}));
        expect(d.where()).toEqual(["3/没处挂 untold [拍]/注"]);
        d.revert(aside.revision);
        expect(d.where()).toEqual(["3/拍/注"]);
    });

    test("挪走以后改了注释的字，仍能单独撤回那次挪动：拍与注释一起回去，字不变", () => {
        const d = new Desk();
        const beat = d.beat("1", "拍");
        const id = d.note("1", {kind: "beat", beat}, "注");
        const moved = d.apply(composeMoveItemToChapter(d.ctx(), {chapter: "1", beatId: beat, to: "3", at: "end"}));
        d.apply(composeEditOutlineNote(d.ctx(), {id, seen: "注", text: "改了"}));
        d.revert(moved.revision);
        expect(d.where()).toEqual(["1/拍/改了"]);
    });

    test("收起以后讲到别的章：注释跟着拍过去", async () => {
        const d = new Desk();
        const beat = d.beat("1", "拍");
        d.note("1", {kind: "beat", beat}, "注");
        d.apply(composeSetAsideItem(d.ctx(), {chapter: "1", beatId: beat}));
        d.apply(await composeTellInChapter(d.ctx(), {beatId: beat, chapter: "2"}, d.preview));
        expect(d.where()).toEqual(["2/拍/注"]);
    });

    test("一拍讲在几章：注释留在写它的那一章；挪走的是那一处时跟到新的章，不退回别处", async () => {
        const d = new Desk(["1", "2", "3", "4"]);
        const beat = d.beat("2", "拍");
        d.apply(await composeTellInChapter(d.ctx(), {beatId: beat, chapter: "1"}, d.preview));
        d.note("2", {kind: "beat", beat}, "注");
        expect(d.where()).toEqual(["2/拍/注"]);
        d.apply(composeMoveItemToChapter(d.ctx(), {chapter: "2", beatId: beat, to: "4", at: "end"}));
        expect(d.where()).toEqual(["4/拍/注"]);
        d.apply(composeSetAsideItem(d.ctx(), {chapter: "4", beatId: beat}));
        expect(d.where()).toEqual(["1/拍/注"]);
    });

    test("删拍：列在没处挂，写着原来那一拍；撤回删除就回到拍上", () => {
        const d = new Desk();
        const beat = d.beat("2", "摔门");
        d.note("2", {kind: "beat", beat}, "注");
        const gone = d.apply(composeDeleteBeat(d.ctx(), beat));
        expect(d.where()).toEqual(["2/没处挂 deleted [摔门]/注"]);
        d.revert(gone.revision);
        expect(d.where()).toEqual(["2/摔门/注"]);
    });

    test("合场、散场：没归场时写的跟进那一场；场没了跟着当时那几拍，标明原来的场没了", () => {
        const d = new Desk();
        const cast = d.w.person("甲");
        const a = d.beat("1", "进门", cast);
        const b = d.beat("1", "落座", cast, a);
        d.note("1", onGroup(d.outline("1").groups[0]!), "写在临时组上");
        d.apply(composeJoinScene(d.ctx(), {beatIds: [a, b], title: "茶馆"}));
        expect(d.where()).toEqual(["1/茶馆/写在临时组上"]);
        d.note("1", onGroup(d.outline("1").groups[0]!), "写在场上");
        // 只剩一拍的场跟着散掉。
        d.apply(composeRemoveFromScene(d.ctx(), a));
        expect(d.where()).toEqual(["1/临时组/写在临时组上", "1/临时组（原来的场没了）/写在场上"]);
    });

    test("换场：拍上的跟拍走，场上的留在场里；整场挪走时场上的跟着去，全删了列在没处挂并写着场名", async () => {
        const d = new Desk();
        const [x, y] = [d.w.person("甲"), d.w.person("乙")];
        const a = d.beat("1", "a", x);
        const b = d.beat("1", "b", x, a);
        const c = d.beat("1", "c", y);
        const e = d.beat("1", "e", y, c);
        d.apply(composeJoinScene(d.ctx(), {beatIds: [a, b], title: "茶馆"}));
        d.apply(composeJoinScene(d.ctx(), {beatIds: [c, e], title: "院子"}));
        const yardId = d.outline("1").groups[1]!.scene!;
        d.note("1", onGroup(d.outline("1").groups[0]!), "场注");
        d.note("1", {kind: "beat", beat: b}, "拍注");
        d.apply(await composeAddToScene(d.ctx(), {beatId: b, sceneId: yardId, position: {after: c}}, d.preview));
        expect(d.outline("1").groups.map((group) => [group.title, group.beats.some((beat) => beat.beat === b)])).toContainEqual(["院子", true]);
        expect(d.where()).toEqual(expect.arrayContaining(["1/b/拍注"]));
        expect(d.where().find((place) => place.endsWith("场注"))).toStartWith("1/");
        d.note("1", onGroup(d.outline("1").groups.find((group) => group.title === "院子")!), "院注");
        for (const beat of [c, b, e]) d.apply(composeMoveItemToChapter(d.ctx(), {chapter: "1", beatId: beat, to: "2", at: "end"}));
        expect(d.where()).toEqual(expect.arrayContaining(["2/院子/院注", "2/b/拍注"]));
        for (const beat of [e, b, c]) d.apply(composeDeleteBeat(d.ctx(), beat));
        expect(d.where().find((place) => place.endsWith("院注"))).toBe("2/没处挂 deleted 院子[b、c、e]/院注");
    });

    test("删章：这一章讲的拍先收起，注释列在每一章的没处挂；整章注释也一样；章回来就回去", () => {
        const d = new Desk();
        const beat = d.beat("2", "拍");
        d.note("2", {kind: "beat", beat}, "拍注");
        d.note("2", {kind: "chapter"}, "章注");
        const before = d.w.world;
        d.apply(composeClearChapterTellings(d.ctx(), "2"));
        d.removeChapter("2");
        const each = ["没处挂 untold [拍]/拍注", "没处挂 chapterGone []/章注"];
        expect(d.where()).toEqual(["1", "3"].flatMap((ch) => each.map((text) => `${ch}/${text}`)));
        d.w.world = before;
        expect(d.where()).toEqual(["2/整章/章注", "2/拍/拍注"]);
    });

    test("支线上的拍：看支线时在拍上，看主线时不当成没处挂", () => {
        const d = new Desk();
        const cut = d.beat("1", "岔口");
        const line = d.w.publish([{ref: {kind: "change", id: "tmp:fork"}, after: {...drafts.change("tmp:fork", chapter("1", 50)), nature: "fork", fork: {line: "tmp:l", name: "支线", parent: "main", cut, type: "branch"}}}])["tmp:l"]!;
        d.w.world = d.w.world.withOptions({...d.w.world.options, chapterLines: new Map([["2", [{line: "main", from: 1}, {line, from: 2}]]])});
        const beat = d.w.change(chapter("2", 5), {kind: "plan", text: "支线的事", line});
        d.note("2", {kind: "beat", beat}, "注");
        const main = d.w.view();
        expect(places(chapterOutline(main, "2"))).toEqual([]);
        expect(places(chapterOutline(main.onLine(line) as CanonReadView, "2"))).toEqual(["2/支线的事/注"]);
    });
});

describe("两个人同时改，写到一半被别处改", () => {
    test("写到一半，那一拍被删了、那一场散了、那一章删了：照样写下，看得到", () => {
        const d = new Desk();
        const cast = d.w.person("甲");
        const a = d.beat("1", "a", cast);
        const b = d.beat("1", "b", cast, a);
        const c = d.beat("2", "c");
        d.apply(composeJoinScene(d.ctx(), {beatIds: [a, b], title: "茶馆"}));
        const target = onGroup(d.outline("1").groups[0]!);
        d.apply(composeRemoveFromScene(d.ctx(), a));
        d.apply(composeDeleteBeat(d.ctx(), c));
        d.note("1", target, "写给那一场");
        d.note("2", {kind: "beat", beat: c}, "写给那一拍");
        d.removeChapter("3");
        d.note("3", {kind: "chapter"}, "写给那一章");
        expect(d.where()).toEqual(["1/临时组/写给那一场", "1/没处挂 chapterGone []/写给那一章", "2/没处挂 deleted [c]/写给那一拍", "2/没处挂 chapterGone []/写给那一章"]);
    });

    test("别人先改了同一条：不覆盖，失败里带现在的文字；删也一样；别人删了的说没有了", () => {
        const d = new Desk();
        const id = d.note("1", {kind: "chapter"}, "原文");
        d.apply(composeEditOutlineNote(d.ctx(), {id, seen: "原文", text: "他改的"}));
        expect(composeEditOutlineNote(d.ctx(), {id, seen: "原文", text: "我改的"})).toEqual({ok: false, code: "note-changed", params: {record: id, text: "他改的"}});
        expect(composeDeleteOutlineNote(d.ctx(), {id, seen: "原文"})).toMatchObject({ok: false, code: "note-changed"});
        expect(d.where()).toEqual(["1/整章/他改的"]);
        const gone = d.apply(composeDeleteOutlineNote(d.ctx(), {id, seen: "他改的"}));
        expect(d.where()).toEqual([]);
        expect(composeEditOutlineNote(d.ctx(), {id, seen: "他改的", text: "我改的"})).toMatchObject({ok: false, code: "not-found"});
        d.revert(gone.revision);
        expect(d.where()).toEqual(["1/整章/他改的"]);
    });

    test("一人改注释、一人同时挪那一拍：后到的那次被内核拒收，不会一边盖掉另一边", () => {
        const d = new Desk();
        const beat = d.beat("1", "拍");
        const id = d.note("1", {kind: "beat", beat}, "原文");
        const stale = d.ctx();
        const base = d.w.world.version;
        d.apply(composeEditOutlineNote(d.ctx(), {id, seen: "原文", text: "新的"}));
        const move = composeMoveItemToChapter(stale, {chapter: "1", beatId: beat, to: "2", at: "end"});
        if (!move.ok) throw new Error(move.code);
        expect(d.w.world.publish({requestId: "late", by: {kind: "author"}, what: "edit", title: "挪", baseVersion: base, puts: move.puts}, "t")).toMatchObject({ok: false, failure: {code: "version-conflict"}});
        d.apply(composeMoveItemToChapter(d.ctx(), {chapter: "1", beatId: beat, to: "2", at: "end"}));
        expect(d.where()).toEqual(["2/拍/新的"]);
    });

    test("改过字的注释，场没了、拍删了以后仍能改、能删", () => {
        const d = new Desk();
        const beat = d.beat("1", "拍");
        const id = d.note("1", {kind: "beat", beat}, "原文");
        d.apply(composeDeleteBeat(d.ctx(), beat));
        d.apply(composeEditOutlineNote(d.ctx(), {id, seen: "原文", text: "改了"}));
        expect(d.where()).toEqual(["1/没处挂 deleted [拍]/改了"]);
        d.apply(composeDeleteOutlineNote(d.ctx(), {id, seen: "改了"}));
        expect(d.where()).toEqual([]);
    });
});

test.each([5, 23, 61, 88])("随便改 120 步：没删的注释总在某一章看得到，文字不变，每条只在一处：种子 %d", async (seed) => {
    const random = seeded(seed);
    const pick = <T>(list: readonly T[]): T => list[random(list.length)]!;
    const chapters = ["1", "2", "3", "4", "5"];
    const d = new Desk(chapters);
    const people = ["甲", "乙", "丙"].map((name) => d.w.person(name));
    // 每章三拍前后相因，合场才做得成。
    const beats: string[] = [];
    for (let index = 0; index < 15; index += 1) beats.push(d.beat(chapters[Math.floor(index / 3)]!, `拍${String(index)}`, random(4) === 0 ? undefined : pick(people), index % 3 === 0 ? undefined : beats[index - 1]));
    const notes = new Map<string, string>();
    const applied = new Map<string, number>();
    const run = async (op: string, compose: () => BeatComposeResult | Promise<BeatComposeResult>): Promise<string | null> => {
        const composed = await compose();
        if (!composed.ok || composed.puts.length === 0) return null;
        const {id} = d.apply(composed);
        applied.set(op, (applied.get(op) ?? 0) + 1);
        return id;
    };
    for (let index = 0; index < 120; index += 1) {
        const beat = pick(beats);
        const ch = pick(chapters);
        const outline = d.outline(ch);
        const told = outline.groups.flatMap((group) => group.beats.map((item) => item.beat));
        const operations: Record<string, () => Promise<void>> = {
            note: async () => {
                const targets: NoteTarget[] = [{kind: "chapter"}, {kind: "beat", beat}, ...outline.groups.map(onGroup)];
                const text = `注释${String(index)}`;
                notes.set((await run("note", () => composeAddOutlineNote(d.ctx(), {chapter: ch, on: pick(targets), text})))!, text);
            },
            edit: async () => {
                const id = pick([...notes.keys()]);
                if (id === undefined) return;
                const text = `${notes.get(id)!}改`;
                await run("edit", () => composeEditOutlineNote(d.ctx(), {id, seen: notes.get(id)!, text}));
                notes.set(id, text);
            },
            move: async () => void (told.length > 0 && await run("move", () => composeMoveItemToChapter(d.ctx(), {chapter: ch, beatId: pick(told), to: pick(chapters), at: random(2) === 0 ? "start" : "end"}))),
            aside: async () => void (told.length > 0 && await run("aside", () => composeSetAsideItem(d.ctx(), {chapter: ch, beatId: pick(told)}))),
            tell: async () => void await run("tell", () => composeTellInChapter(d.ctx(), {beatId: beat, chapter: ch}, d.preview)),
            reorder: async () => void (told.length > 1 && await run("reorder", () => composeReorderItem(d.ctx(), {chapter: ch, beatId: pick(told), before: pick(told)}))),
            join: async () => {
                const first = random(5) * 3;
                await run("join", () => composeJoinScene(d.ctx(), {beatIds: beats.slice(first, first + 2 + random(2)), title: `场${String(index)}`}));
            },
            leave: async () => void await run("leave", () => composeRemoveFromScene(d.ctx(), beat)),
            remove: async () => void (random(3) === 0 && await run("remove", () => composeDeleteBeat(d.ctx(), beat))),
        };
        await operations[pick(Object.keys(operations))]!();
        const view = d.w.view();
        const found = new Map<string, string[]>();
        for (const id of chapters) {
            const now = chapterOutline(view, id);
            for (const note of [...now.notes, ...now.unplaced, ...now.groups.flatMap((group) => [...group.notes, ...group.beats.flatMap((item) => item.notes)])]) found.set(note.id, [...(found.get(note.id) ?? []), note.text]);
        }
        expect(Object.fromEntries(found), `step ${String(index)}`).toEqual(Object.fromEntries([...notes].map(([id, text]) => [id, [text]])));
    }
    // 每种操作都真的做成过，否则上面守的是空的。
    expect([...applied.keys()].sort()).toEqual(expect.arrayContaining(["aside", "edit", "join", "leave", "move", "note", "remove", "tell"]));
    expect(notes.size).toBeGreaterThan(5);
    expect(d.w.world.data.records.size).toBe(notes.size + [...d.w.world.data.records.values()].filter((record: PluginRecord) => record.kind !== RECORD_IDS.outlineNote).length);
}, 30_000);
