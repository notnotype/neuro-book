/** 一章的细纲（docs/specs/plot/outline.md），接在真实的 `World` 上。 */

import {describe, expect, test} from "bun:test";

import type {ComponentDeclaration, Entry, Mark, PluginRecord} from "@notnotype/nb-canon";
import type {CanonReadView} from "@notnotype/nb-canon/schema";

import {MARK_IDS, RECORD_IDS} from "../../shared/declarations";
import {addRow, chapter, drafts, learns, PlotWorld, present, setSub, type ChangeOptions} from "../../testing/world";
import {chapterOutline} from "./index";
import type {ChapterOutline} from "./index";

const MONEY: ComponentDeclaration = {id: "test.money", label: "钱", namespace: "money", version: 1, fields: [{id: "存款", label: "存款", kind: "number"}]};

const outline = (id: string, order: number, marks: Mark[] = []) => ({source: "outline" as const, chapter: id, anchor: "细纲", order, ...(marks.length === 0 ? {} : {marks})});
const inScene = (scene: string): Mark => ({kind: MARK_IDS.inScene, version: 1, scene});
const at = (label: string): Mark => ({kind: MARK_IDS.where, version: 1, label});
const seenBy = (perspective: string): Mark => ({kind: MARK_IDS.tellingPerspective, version: 1, perspective});

/** 一部书；`tell` 按写下的次序把拍讲进一章，先后也照这个次序，除非另给 `key`。 */
class Book extends PlotWorld {
    #told = 0;

    record(kind: string, data: unknown): string {
        const id = `tmp:r${String(this.#told++)}`;
        return this.publish([{ref: {kind: "record", id}, after: {id, kind, version: 1, data} satisfies PluginRecord}])[id]!;
    }

    tell(ch: string, text: string, options: Omit<ChangeOptions, "told"> & {key?: number; told?: Mark[]} = {}): string {
        const {key, told, ...rest} = options;
        const order = ++this.#told;
        return this.change(chapter(ch, key ?? order), {kind: "plan", text, ...rest, told: [outline(ch, order, told)]});
    }

    person2(name: string, money: number): string {
        const entry: Omit<Entry, "id"> = drafts.person("", name);
        return this.entry({...entry, init: {...entry.init, data: {...entry.init.data, money: {type: MONEY.id, version: 1, enabled: true, fields: {存款: money}}}}});
    }
}

const book = (chapters: readonly string[] = ["1", "2", "3"]) => new Book(chapters, [MONEY]);
/** 每组的拍的原话。 */
const texts = (value: ChapterOutline) => value.groups.map((group) => group.beats.map((beat) => beat.text));
const read = (w: Book, ch = "1") => chapterOutline(w.view(), ch);

describe("分场", () => {
    test("归了场的照作者的一场戏，带场名与地点；没归场的归成临时一组，没有名字", () => {
        const w = book();
        const scene = w.record(RECORD_IDS.beatScene, {title: "茶馆夜谈", place: {label: "茶馆"}});
        w.tell("1", "进门", {marks: [inScene(scene)]});
        w.tell("1", "落座", {marks: [inScene(scene)]});
        w.tell("1", "回家", {cast: [present(w.person("星瑕"))]});
        w.tell("1", "睡下");
        const {groups} = read(w);
        expect(groups.map(({kind, scene: id, title, places, beats}) => ({kind, id, title, places, beats: beats.map((beat) => beat.text)}))).toEqual([
            {kind: "scene", id: scene, title: "茶馆夜谈", places: [{label: "茶馆"}], beats: ["进门", "落座"]},
            {kind: "loose", id: null, title: null, places: [], beats: ["回家", "睡下"]},
        ]);
        // 跟着场的地点不算这一拍自己写的。
        expect(groups[0]!.beats[0]!.place).toBeNull();
    });

    test("一场中间插了别的拍，后半段标明接着前面，键各不相同", () => {
        const w = book();
        const scene = w.record(RECORD_IDS.beatScene, {title: "对峙"});
        w.tell("1", "拔剑", {marks: [inScene(scene)]});
        w.tell("1", "窗外有人走过", {cast: [present(w.person("路人"))]});
        w.tell("1", "收剑", {marks: [inScene(scene)]});
        const {groups} = read(w);
        expect(groups.map((group) => group.continued)).toEqual([false, false, true]);
        expect(new Set(groups.map((group) => group.key)).size).toBe(3);
    });

    test("没归场的：写明换了地点才断，没写的沿用前面", () => {
        const w = book();
        w.tell("1", "甲", {marks: [at("客厅")]});
        w.tell("1", "乙");
        w.tell("1", "丙", {marks: [at("客厅")]});
        w.tell("1", "丁", {marks: [at("阳台")]});
        w.tell("1", "戊");
        expect(texts(read(w))).toEqual([["甲", "乙", "丙"], ["丁", "戊"]]);
    });

    test("没归场的：在场的人一个都不相同才断，只提到不算，马甲与本体是同一个人", () => {
        const w = book();
        const [xia, jin, hui] = [w.person("星瑕"), w.person("星瑾"), w.person("彗")];
        const mask = w.person("哥哥", {sameAs: xia});
        w.tell("1", "甲", {cast: [present(xia), present(jin)]});
        w.tell("1", "乙", {cast: [{who: hui, role: "mentioned"}]});
        w.tell("1", "丙", {cast: [{who: xia, as: mask, role: "present"}]});
        w.tell("1", "丁", {cast: [present(hui)]});
        expect(texts(read(w))).toEqual([["甲", "乙", "丙"], ["丁"]]);
    });

    test("没归场的：换了视角、作者手动断开、时间一定隔了一天以上都断", () => {
        const w = book();
        const cast = [present(w.person("星瑕"))];
        const [a, b] = [w.record(RECORD_IDS.perspective, {name: "甲", color: "indigo", order: 0}), w.record(RECORD_IDS.perspective, {name: "乙", color: "jade", order: 1})];
        w.tell("1", "甲看", {cast, told: [seenBy(a)]});
        w.tell("1", "没写视角", {cast});
        w.tell("1", "乙看", {cast, told: [seenBy(b)]});
        w.tell("1", "手动断开", {cast, told: [{kind: MARK_IDS.sceneBreak, version: 1, before: true}]});
        expect(texts(read(w))).toEqual([["甲看", "没写视角"], ["乙看"], ["手动断开"]]);

        const first = w.tell("2", "当天", {cast});
        const same = w.tell("2", "同一天", {cast, when: [{kind: "after", of: first, gap: {min: 0, max: 0, unit: "day"}, basis: {kind: "author"}}]});
        w.tell("2", "五天后", {cast, when: [{kind: "after", of: same, gap: {min: 5, max: 5, unit: "day"}, basis: {kind: "author"}}]});
        expect(texts(read(w, "2"))).toEqual([["当天", "同一天"], ["五天后"]]);
    });

    test("只凭补叙、预叙交界：在场的人组里都有就不断开，只在那一拍上标明；来了新人才单独成组，讲完回到正叙再断开", () => {
        const w = book();
        const [xia, jin, hui] = [w.person("星瑕"), w.person("星瑾"), w.person("彗")];
        w.tell("1", "起床", {key: 9, cast: [present(xia)]});
        w.tell("1", "早餐", {key: 10, cast: [present(xia), present(jin)]});
        w.tell("1", "昨晚没睡好", {key: 2, cast: [present(xia)]});
        w.tell("1", "三年前被软禁", {key: 1, cast: [present(xia), present(hui)]});
        w.tell("1", "出门", {key: 11, cast: [present(xia)]});
        const {groups} = read(w);
        expect(groups.map((group) => [group.time, group.beats.map((beat) => [beat.text, beat.time])])).toEqual([
            ["main", [["起床", "main"], ["早餐", "main"], ["昨晚没睡好", "flashback"]]],
            ["flashback", [["三年前被软禁", "flashback"]]],
            ["main", [["出门", "main"]]],
        ]);
    });

    test("后来又提一次前面的拍，不把中间顺着讲的拍断开", () => {
        const w = book();
        const [xia, jin] = [w.person("星瑕"), w.person("星瑾")];
        const early = w.tell("2", "办卡", {key: 1, cast: [present(xia)]});
        w.tell("2", "回家", {key: 2, cast: [present(xia)]});
        w.tell("2", "吵架", {key: 3, cast: [present(xia), present(jin)]});
        const stored = w.world.data.changes.get(early)!;
        w.publish([{ref: {kind: "change", id: early}, after: {...stored, told: [...stored.told, outline("3", 1)]}}]);
        expect(read(w, "2").groups.map((group) => group.beats.map((beat) => [beat.text, beat.time]))).toEqual([[["办卡", "main"], ["回家", "main"], ["吵架", "main"]]]);
    });

    test("没有人在场、也没写地点的拍不断开：跟着前面那一组，排在章首跟后面那一组；预叙标在它自己身上", () => {
        const w = book();
        const [xia, jin] = [w.person("星瑕"), w.person("星瑾")];
        w.tell("1", "章首的伏笔", {key: 90});
        w.tell("1", "办卡", {key: 1, cast: [present(xia)], marks: [at("银行")]});
        w.tell("1", "淡金色的头发", {key: 91});
        w.tell("1", "取钱", {key: 2, cast: [present(xia)], marks: [at("银行")]});
        w.tell("1", "回房", {key: 3, cast: [present(jin)], marks: [at("家")]});
        const {groups} = read(w);
        expect(groups.map((group) => [group.time, group.places, group.beats.map((beat) => [beat.text, beat.time, beat.aside])])).toEqual([
            ["main", [{label: "银行"}], [["章首的伏笔", "foreshadow", true], ["办卡", "main", false], ["淡金色的头发", "foreshadow", true], ["取钱", "main", false]]],
            ["main", [{label: "家"}], [["回房", "main", false]]],
        ]);
    });

    test("挂着讲的拍插在作者的一场中间，不把那一场切成两段；作者把它归进别的场时照作者的", () => {
        const w = book();
        const [duel, other] = [w.record(RECORD_IDS.beatScene, {title: "对峙"}), w.record(RECORD_IDS.beatScene, {title: "回忆"})];
        w.tell("1", "拔剑", {marks: [inScene(duel)]});
        w.tell("1", "风声");
        w.tell("1", "收剑", {marks: [inScene(duel)]});
        w.tell("1", "旧伤", {marks: [inScene(other)]});
        const {groups} = read(w);
        expect(groups.map((group) => [group.title, group.continued, group.beats.map((beat) => [beat.text, beat.aside])])).toEqual([
            ["对峙", false, [["拔剑", false], ["风声", true], ["收剑", false]]],
            ["回忆", false, [["旧伤", false]]],
        ]);
    });

    test("同一拍讲几次只列一次，记下讲了几次", () => {
        const w = book();
        const beat = w.tell("1", "旧怀表停了");
        w.tell("1", "出门");
        const stored = w.world.data.changes.get(beat)!;
        w.publish([{ref: {kind: "change", id: beat}, after: {...stored, told: [...stored.told, outline("1", 99)]}}]);
        expect(read(w).groups.flatMap((group) => group.beats.map((item) => [item.text, item.told]))).toEqual([["旧怀表停了", 2], ["出门", 1]]);
    });
});

describe("每一拍带什么", () => {
    test("谁知道了什么写前后程度；只换了来源不算变化；设定变化不重复列知情", () => {
        const w = book();
        const xia = w.person2("星瑕", 100);
        const jin = w.person("星瑾");
        const secret = w.point("哥哥就是星瑕", xia);
        w.tell("1", "误会", {cast: [present(jin)], patches: [addRow(jin, secret, {程度: "misbelieves", 他以为的: "他出门了"}), {op: "add", at: {entry: xia, path: "money.存款"}, value: -30}]});
        w.tell("1", "看穿", {cast: [present(jin)], marks: [learns(secret)]});
        w.tell("1", "又听一遍", {cast: [present(jin)], patches: [setSub(jin, secret, "来源", "听说")]});
        const beats = read(w).groups.flatMap((group) => group.beats);
        expect(beats.map((beat) => beat.learns)).toEqual([
            [{person: jin, point: secret, before: {degree: "none", belief: null}, after: {degree: "misbelieves", belief: "他出门了"}}],
            [{person: jin, point: secret, before: {degree: "misbelieves", belief: "他出门了"}, after: {degree: "knows", belief: null}}],
            [],
        ]);
        expect(beats[0]!.patches).toMatchObject([{entry: xia, field: "存款", before: 100, after: 70}]);
    });

    test("伏笔与让读者知道的事跟着讲述走，别的章的不算进来", () => {
        const w = book();
        const [watch, fact] = [w.foreshadow("旧怀表"), w.point("怀表是假的", null)];
        const node = (role: string): Mark => ({kind: MARK_IDS.node, version: 1, foreshadow: watch, role});
        const beat = w.tell("1", "掏出怀表", {told: [node("plant"), {kind: MARK_IDS.reveal, version: 1, point: fact, mode: "hint"}]});
        const stored = w.world.data.changes.get(beat)!;
        w.publish([{ref: {kind: "change", id: beat}, after: {...stored, told: [...stored.told, outline("2", 1, [node("payoff")])]}}]);
        expect(read(w).groups[0]!.beats[0]).toMatchObject({seeds: [{foreshadow: watch, role: "plant", note: null}], reveals: [{point: fact, mode: "hint"}]});
        expect(read(w, "2").groups[0]!.beats[0]).toMatchObject({seeds: [{foreshadow: watch, role: "payoff", note: null}], reveals: []});
    });

    test("一场里在场的人对动到的事各知道多少，按走进这一场之前算", () => {
        const w = book();
        const [xia, jin] = [w.person("星瑕"), w.person("星瑾")];
        const secret = w.point("哥哥就是星瑕", xia);
        w.tell("1", "起头", {patches: [addRow(xia, secret, {程度: "knows"})]});
        w.tell("2", "说破", {cast: [present(xia), present(jin)], marks: [learns(secret)]});
        expect(read(w, "2").groups[0]!.knowing).toEqual([{point: secret, touched: true, secret: true, reader: "unaware", people: [
            {person: xia, degree: "knows", belief: null},
            {person: jin, degree: "none", belief: null},
        ]}]);
    });

    test("前因只列这一章之外的：分得出前面讲过、后面才讲、一直没讲；撤销了的不列", () => {
        const w = book();
        const before = w.tell("1", "结仇");
        const never = w.change({kind: "unscheduled"}, {kind: "plan", text: "幕后主使下令", told: []});
        const here = w.tell("2", "跟踪");
        const gone = w.tell("1", "作废");
        const after = w.change(chapter("2", 0), {kind: "plan", text: "真相", told: [outline("3", 1)]});
        w.tell("2", "动手", {causedBy: [{change: before, note: "旧仇"}, {change: never}, {change: here}, {change: after}, {change: gone}]});
        w.publish([{ref: {kind: "change", id: gone}, after: {...w.world.data.changes.get(gone)!, status: "undone"}}]);
        expect(read(w, "2").groups.flatMap((group) => group.beats).at(-1)!.causes).toEqual([
            {beat: before, text: "结仇", note: "旧仇", chapter: "1", told: "before"},
            {beat: never, text: "幕后主使下令", note: null, chapter: null, told: "never"},
            {beat: after, text: "真相", note: null, chapter: "3", told: "after"},
        ]);
    });
});

describe("整章", () => {
    test("接上一章：上一章最后一拍、在哪、谁在场；第一章没有", () => {
        const w = book();
        const xia = w.person("星瑕");
        w.tell("1", "出门");
        const last = w.tell("1", "站在门口", {cast: [present(xia)], marks: [at("门口")]});
        expect(read(w).join).toBeNull();
        expect(read(w, "2").join).toEqual({chapter: "1", last: {kind: "loose", title: null, places: [{label: "门口"}], present: [{who: xia, label: null, as: null}], beat: last, text: "站在门口"}});
        expect(read(w, "3").join).toEqual({chapter: "2", last: null});
    });

    test("空章没有组", () => expect(read(book())).toEqual({chapter: "1", join: null, groups: [], notes: [], unplaced: []}));

    test("看哪条线算哪条线：子线上的拍只在子线的细纲里", () => {
        const w = book();
        const cut = w.tell("1", "岔口");
        const ids = w.publish([{ref: {kind: "change", id: "tmp:fork"}, after: {...drafts.change("tmp:fork", chapter("1", 50)), nature: "fork", fork: {line: "tmp:l", name: "支线", parent: "main", cut, type: "branch"}}}]);
        const line = ids["tmp:l"]!;
        w.world = w.world.withOptions({...w.world.options, chapterLines: new Map([["2", [{line: "main", from: 1}, {line, from: 2}]]])});
        w.tell("2", "主线的事");
        w.tell("2", "支线的事", {line});
        const main = w.view();
        const sub = main.onLine(line) as CanonReadView;
        expect(texts(chapterOutline(main, "2"))).toEqual([["主线的事"]]);
        expect(texts(chapterOutline(sub, "2"))).toEqual([["支线的事"]]);
        // 支线从第 1 章分出来，这一章在支线上也接第 1 章。
        expect(chapterOutline(sub, "2").join).toMatchObject({chapter: "1"});
    });

    test("同一份输入重算逐字相同；改一拍的字马上反映，别的不动", () => {
        const w = book();
        const xia = w.person("星瑕");
        const beat = w.tell("1", "出门", {cast: [present(xia)]});
        w.tell("1", "淋雨", {marks: [at("街上")]});
        const first = read(w);
        expect(JSON.stringify(read(w))).toBe(JSON.stringify(first));
        w.publish([{ref: {kind: "change", id: beat}, after: {...w.world.data.changes.get(beat)!, text: "摔门而去"}}]);
        const edited = JSON.parse(JSON.stringify(first).replace("出门", "摔门而去")) as ChapterOutline;
        expect(read(w)).toEqual(edited);
    });

    test("三十拍的长章：一拍不少，次序照讲述次序", () => {
        const w = book();
        const people = [w.person("甲"), w.person("乙"), w.person("丙")];
        const all = Array.from({length: 30}, (_, index) => `第 ${String(index + 1)} 拍`);
        for (const [index, text] of all.entries()) w.tell("1", text, {cast: [present(people[Math.floor(index / 10)]!)]});
        const found = read(w);
        expect(texts(found).flat()).toEqual(all);
        expect(found.groups.map((group) => group.beats.length)).toEqual([10, 10, 10]);
    });

    test("设想与待定的拍照样列出并标明；撤销的不列", () => {
        const w = book();
        w.tell("1", "也许", {certainty: "idea"});
        const held = w.tell("1", "先放着");
        const gone = w.tell("1", "不要了");
        w.publish([{ref: {kind: "change", id: held}, after: {...w.world.data.changes.get(held)!, status: "held"}}, {ref: {kind: "change", id: gone}, after: {...w.world.data.changes.get(gone)!, status: "undone"}}]);
        expect(read(w).groups.flatMap((group) => group.beats.map((beat) => [beat.text, beat.idea, beat.held]))).toEqual([["也许", true, false], ["先放着", false, true]]);
    });
});
