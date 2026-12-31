/** 粗纲拆成节拍的计算（docs/specs/plot/split.md 输出 3 到 9），写入都接在真实的 `World` 上：发布以后再读。模型的回话在这里照它的格式写。 */

import {describe, expect, test} from "bun:test";

import type {ComponentDeclaration} from "@notnotype/nb-canon";
import type {StoryChange} from "@notnotype/nb-canon/schema";

import {MARK_IDS} from "../../shared/declarations";
import type {SplitInput, SplitRefs, SplitResult} from "../../shared/split";
import {chapter, drafts, end, outlineTold, PlotWorld} from "../../testing/world";
import {composeSetBeatText} from "../beats/beats";
import {composeSetAsideItem} from "../beats/chapter-items";
import {chapterTellingsView} from "../beats/read";
import type {BeatComposeResult, BeatWriteContext} from "../beats/types";
import {draftBeats, wroteDigest} from "./align";
import {answerLines, checkAnswer} from "./answer";
import {cutClauses, likeness, readDraft} from "./clauses";
import {composeDropPatch, composeKeepBeats, composeRemoveBeats, composeSplit, goneBeats, patchKey} from "./compose";
import {splitPrompt} from "./material";
import {readNumber, statedNumbers} from "./numbers";

const PANEL: ComponentDeclaration = {id: "test.panel", label: "数值", namespace: "panel", version: 1, fields: [{id: "存款", label: "存款", kind: "number"}, {id: "生死", label: "生死", kind: "enum", options: ["活着", "已故"]}, {id: "近况", label: "近况", kind: "text", precision: "semantic"}]};
const PLACE: ComponentDeclaration = {id: "test.place", label: "地点", namespace: "place", version: 1, fields: []};
const REL = "nbook.canon.rel";
const CHAPTERS = ["ch1", "ch2", "ch3"];

function world() {
    const w = new PlotWorld(CHAPTERS, [PANEL, PLACE]);
    const person = (name: string, aliases: string[] = [], rows: unknown[] = []): string => {
        const base = drafts.person("x", name);
        return w.entry({...base, init: {...base.init, aliases, data: {...base.init.data, panel: {type: "test.panel", version: 1, enabled: true, fields: {存款: 41_800, 生死: "活着", 近况: null}}, rel: {type: REL, version: 1, enabled: true, fields: {关系: rows}}}}});
    };
    const chen = person("陈屿");
    const xia = person("林星瑕", ["星瑕"], [{id: chen, 关系: "同事", 备注: null, 态度: null, 起因: null, 称呼: null}]);
    const roof = w.entry({type: "地点", parent: null, folder: "", order: 0, init: {name: "天台", aliases: [], summary: "", text: [], data: {}}});
    const secret = w.point("陈屿就是当年的举报人", chen);
    const seed = w.foreshadow("那把旧钥匙");
    const ctx = (): BeatWriteContext => ({view: w.view(), chapters: CHAPTERS, by: {kind: "author"}, baseVersion: w.world.version});
    const write = (result: BeatComposeResult): Readonly<Record<string, string>> => {
        if (!result.ok) throw new Error(JSON.stringify(result));
        return result.puts.length > 0 ? w.publish(result.puts) : {};
    };
    const beats = (id = "ch1"): StoryChange[] => [...new Set(chapterTellingsView(w.view(), id).map((item) => item.changeId))].map((change) => w.view().object({kind: "change", id: change}) as StoryChange);
    const texts = (id = "ch1"): string[] => beats(id).map((beat) => beat.text);
    const read = (entry: string, namespace: string, field: string): unknown => {
        const found = w.view().entry(entry, end("ch1"), "planned");
        return found === null || typeof found === "string" ? null : found.namespaces[namespace]!.fields[field]!.value;
    };
    /** 模型回一遍：`lines` 里的 `$名字` 换成提示词里那个条目的代号。 */
    const ask = (text: string, lines: readonly object[], options: {readonly passed?: string[]; readonly done?: boolean; readonly cut?: boolean} = {}): SplitResult & {readonly refs: SplitRefs; readonly readable: boolean} => {
        const input: SplitInput = {chapter: "ch1", line: "main", text, passed: options.passed ?? []};
        const prompt = splitPrompt(w.view(), input)!;
        const code = (name: string): string => {
            const id = w.view().entries().find((entry) => entry.init.name === name)!.id;
            return `e${String(prompt.refs.entries.indexOf(id) + 1)}`;
        };
        const reply = [...lines.map((line) => JSON.stringify(line).replace(/\$([\p{L}]+)/gu, (_all, name: string) => code(name))), ...(options.done === false ? [] : ['{"done":true}'])].join("\n");
        return {chapter: "ch1", line: "main", refs: prompt.refs, ...checkAnswer(w.view(), {...input, refs: prompt.refs, reply, cut: options.cut ?? false})};
    };
    const split = (text: string, lines: readonly object[], without: ReadonlySet<string> = new Set(), now = text) => {
        const composed = composeSplit(ctx(), {chapter: "ch1", text: now, beats: ask(text, lines).beats, without});
        const ids = write(composed);
        return {ids, report: composed.report!};
    };
    return {w, chen, xia, roof, secret, seed, ctx, write, beats, texts, read, ask, split};
}

const TEXT = "星瑕在天台堵住陈屿，问他三年前的事。陈屿不肯说，只塞给她两万块钱让她别查了。她没要，回家路上越想越不对";
const LINES = [
    {from: [1, 2], text: "星瑕在天台堵住陈屿，追问三年前的事", people: ["$林星瑕", "$陈屿"], place: "$天台"},
    {from: [3, 4], text: "陈屿不肯说，塞给星瑕两万块让她别查", people: ["$林星瑕", "$陈屿"], place: "$天台", because: ["#1"], change: [{who: "$陈屿", field: "panel.存款", add: -20_000}]},
    {from: [5, 6], text: "星瑕没收钱，回家路上越想越不对", people: ["$林星瑕"], because: ["#2"]},
];

describe("切段与找原话", () => {
    test("按句读与换行切，没有标点的长串也切得开，拼起来不丢字", () => {
        expect(cutClauses("甲来了，乙走了。\n\n丙：“别动！”\n存款剩 31,800 元").map(({start, end: to}) => "甲来了，乙走了。\n\n丙：“别动！”\n存款剩 31,800 元".slice(start, to))).toEqual(["甲来了，", "乙走了。", "丙：“别动！”", "存款剩 31,800 元"]);
        const run = "星瑕一早去公司发现工位被清空然后主管让她去会议室结果陈屿坐在里面等她谈离职的事情还带了一份协议";
        const spans = cutClauses(run);
        expect(spans.length).toBeGreaterThan(1);
        expect(spans.map(({start, end: to}) => run.slice(start, to)).join("")).toBe(run);
    });

    test("改了标点、空格与换行还是同一句；多写了半句的算改过", () => {
        const draft = readDraft("星瑕在天台堵住陈屿。\n问他三年前的事");
        expect(draft.find("星瑕在天台堵住陈屿，问他三年前的事")).toEqual([{from: 0, to: 1}]);
        expect(draft.find("星瑕在天台堵住")).toEqual([]);
        expect(likeness("星瑕在天台堵住陈屿", "星瑕在天台上堵住了陈屿")).toBeGreaterThan(0.5);
        expect(likeness("星瑕在天台堵住陈屿", "主管让她去会议室")).toBeLessThan(0.2);
    });
});

test("写明的数读得出，约数不算", () => {
    expect(["两万", "4.18万", "31,800", "两万三", "三千五", "两万零三", "一百二十", "十五", "两万三千"].map(readNumber)).toEqual([20_000, 41_800, 31_800, 23_000, 3_500, 20_003, 120, 15, 23_000]);
    expect(statedNumbers("塞给她两万块，又说还欠着几千，差不多三万，两三千，十几个，两万多，第三天")).toEqual([20_000]);
});

describe("核对", () => {
    test("人物、地点、前因、设定变化、伏笔与知情都带得出；书里没有的只留文字", () => {
        const {ask, xia, chen, roof, secret, seed} = world();
        const [first, second] = ask("星瑕和老周在天台见面，陈屿塞给她两万块。她明白了是谁举报的，手里还攥着那把旧钥匙", [
            {from: [1, 1], text: "星瑕和老周在天台见面", people: ["$林星瑕", "老周"], place: "$天台"},
            {from: [2, 4], text: "陈屿给了星瑕两万，她明白了谁是举报人", people: ["星瑕", "陈屿"], because: ["#1"], change: [{who: "$陈屿", field: "panel.存款", add: -20_000}, {who: "$林星瑕", with: "$陈屿", attitude: "起了戒心"}], learn: [{who: "$林星瑕", what: "$陈屿就是当年的举报人", degree: "suspects"}], seed: [{id: "$那把旧钥匙", do: "echo"}]},
        ]).beats;
        expect(first).toMatchObject({cast: [{who: xia, role: "present"}, {label: "老周", role: "present"}], place: {entry: roof}, causes: [], patches: []});
        expect(second).toMatchObject({
            cast: [{who: xia}, {who: chen}], place: null, causes: [{nth: 0}], seeds: [{foreshadow: seed, role: "echo"}],
            patches: [
                {op: "add", at: {entry: chen, path: "panel.存款"}, value: -20_000},
                {op: "note", at: {entry: xia, path: `rel.关系[${chen}].态度`}, value: "起了戒心"},
                {op: "listAdd", at: {entry: xia, path: "know.知情"}, value: {id: secret, 程度: "suspects"}},
            ],
        });
    });

    test("原文没说的不收：没提到的人和地点、没写明的数、不认得的字段与选项", () => {
        const {ask} = world();
        const [beat] = ask("星瑕收下了好几千块", [{from: [1, 1], text: "星瑕收下钱", people: ["$林星瑕", "$陈屿", "神秘人"], place: "$天台", because: ["b9", "#4"], change: [{who: "$林星瑕", field: "panel.存款", add: 5_000}, {who: "$林星瑕", field: "panel.颜值", to: 1}, {who: "$林星瑕", field: "panel.生死", to: "半死"}, {who: "$陈屿", field: "panel.生死", to: "已故"}]}]).beats;
        expect(beat).toMatchObject({cast: [{role: "present"}], place: null, causes: [], patches: []});
        expect(beat!.cast).toHaveLength(1);
    });

    test("回了一半：写完的几行还在，不说哪几句没拆出来；一行都认不出、一条都没有各是一种", () => {
        const {ask} = world();
        expect(ask(TEXT, LINES.slice(0, 1), {done: false})).toMatchObject({readable: true, half: true, passed: [], beats: [{text: LINES[0]!.text}]});
        expect(ask(TEXT, LINES, {cut: true}).half).toBe(true);
        expect(ask(TEXT, [], {done: false})).toMatchObject({readable: false, beats: []});
        expect(ask(TEXT, [])).toMatchObject({readable: true, half: false, beats: []});
        expect(ask(TEXT, LINES.slice(0, 2)).passed).toEqual(["她没要", "回家路上越想越不对"]);
        expect(answerLines('```json\n[{"text":"甲"},\n{"text":"乙"}]\n{"text":"丙').beats).toHaveLength(2);
    });
});

describe("写进去", () => {
    test("照粗纲的先后，设定按写的变，记着各自的原话", () => {
        const {split, texts, beats, read, chen} = world();
        const {report} = split(TEXT, LINES);
        expect(report.added).toHaveLength(3);
        expect(texts()).toEqual(LINES.map((line) => line.text));
        const [first, second, third] = beats();
        expect([second!.causedBy, third!.causedBy]).toEqual([[{change: first!.id}], [{change: second!.id}]]);
        expect(first!.at! < second!.at! && second!.at! < third!.at!).toBe(true);
        expect(read(chen, "panel", "存款")).toBe(21_800);
        expect(first!.marks).toContainEqual(expect.objectContaining({kind: MARK_IDS.fromDraft, chapter: "ch1", quote: "星瑕在天台堵住陈屿，问他三年前的事。"}));
    });

    test("发布以后摘要不变：没动过的认得出没动过", () => {
        const {split, w} = world();
        split(TEXT, LINES);
        expect(draftBeats(w.view(), "ch1").map((beat) => beat.state)).toEqual(["fresh", "fresh", "fresh"]);
        for (const {change, mark} of draftBeats(w.view(), "ch1")) expect(wroteDigest(change)).toBe(mark.wrote!);
    });

    test("同一份再写一次什么都不加：两个窗口都来写也只有一份", () => {
        const {ask, ctx, write, texts} = world();
        const {beats} = ask(TEXT, LINES);
        write(composeSplit(ctx(), {chapter: "ch1", text: TEXT, beats, without: new Set()}));
        expect(composeSplit(ctx(), {chapter: "ch1", text: TEXT, beats, without: new Set()})).toMatchObject({ok: true, puts: [], receipt: {noop: true}});
        expect(texts()).toHaveLength(3);
    });

    test("拆的时候粗纲又改了的几句不写；作者说去掉的设定变化不写", () => {
        const {split, texts, read, chen} = world();
        const {report} = split(TEXT, LINES, new Set([patchKey(1, 0)]), TEXT.replace("她没要", "她收下了"));
        expect(report.stale).toBe(1);
        expect(texts()).toEqual(LINES.slice(0, 2).map((line) => line.text));
        expect(read(chen, "panel", "存款")).toBe(41_800);
    });

    test("作者自己记的几条不动，新的按原话的先后插在中间", () => {
        const {split, texts, w, ctx, write, beats} = world();
        split("星瑕在天台堵住陈屿。她回家路上越想越不对", [{from: [1, 1], text: "甲"}, {from: [2, 2], text: "丙"}]);
        w.change(chapter("ch1", 9), {kind: "plan", text: "作者记的", told: [outlineTold("ch1", 9)]});
        const before = beats().map((beat) => beat.id);
        const {report} = split("星瑕在天台堵住陈屿。陈屿不肯说。她回家路上越想越不对", [{from: [2, 2], text: "乙"}]);
        expect(report.added).toHaveLength(1);
        expect(texts()).toEqual(["甲", "乙", "丙", "作者记的"]);
        expect(beats().map((beat) => beat.id).filter((id) => before.includes(id))).toEqual(before);
        write(composeSetBeatText(ctx(), before[0]!, "甲改过"));
        expect(texts()[0]).toBe("甲改过");
    });
});

describe("再拆一次", () => {
    const [OLD, NEW] = ["星瑕在天台堵住陈屿。陈屿不肯说", "星瑕在天台上堵住了陈屿。陈屿不肯说"];
    const once = [{from: [1, 1], text: "星瑕堵住陈屿", people: ["$林星瑕"]}, {from: [2, 2], text: "陈屿不肯说"}];

    test("粗纲那句改了：没动过的跟着改字、身份不变；没改的那句不再送去拆", () => {
        const {split, beats, ask} = world();
        split(OLD, once);
        const ids = beats().map((beat) => beat.id);
        expect(ask(NEW, []).refs.sent).toEqual([0]);
        const {report} = split(NEW, [{from: [1, 1], text: "星瑕在天台堵住陈屿", people: ["$林星瑕"], place: "$天台"}]);
        expect(report).toMatchObject({added: [], changed: [{id: ids[0]}]});
        expect(beats().map((beat) => beat.id)).toEqual(ids);
        expect(beats()[0]!.text).toBe("星瑕在天台堵住陈屿");
    });

    test("作者改过的、写进正文的不改写，只认下新的原话", () => {
        const {split, beats, ctx, write, texts, w} = world();
        split(OLD, once);
        write(composeSetBeatText(ctx(), beats()[0]!.id, "作者自己的说法"));
        const {report} = split(NEW, [{from: [1, 1], text: "模型的说法"}]);
        expect(report).toMatchObject({added: [], changed: [], untouched: [beats()[0]!.id]});
        expect(texts()).toEqual(["作者自己的说法", "陈屿不肯说"]);
        expect(splitPrompt(w.view(), {chapter: "ch1", line: "main", text: NEW, passed: []})).toBeNull();
    });

    test("收起的不再拆出来；粗纲没变时没有要拆的", () => {
        const {split, beats, ctx, write, w} = world();
        split(OLD, once);
        const [first] = beats();
        write(composeSetAsideItem(ctx(), {chapter: "ch1", beatId: first!.id}));
        expect(splitPrompt(w.view(), {chapter: "ch1", line: "main", text: OLD, passed: []})).toBeNull();
    });

    test("粗纲里去掉的：节拍先留着、列出来；说留着以后不再问", () => {
        const {split, beats, texts, w, write, ctx} = world();
        split(OLD, once);
        const now = "陈屿不肯说";
        const gone = goneBeats(w.view(), "ch1", now).map((beat) => beat.change.id);
        expect(gone).toEqual([beats()[0]!.id]);
        expect(texts()).toHaveLength(2);
        write(composeKeepBeats(ctx(), gone));
        expect(goneBeats(w.view(), "ch1", now)).toEqual([]);
        expect(texts()).toHaveLength(2);
        expect(goneBeats(w.view(), "ch1", "").map((beat) => beat.change.id)).toEqual([beats()[1]!.id]);
        write(composeRemoveBeats(ctx(), {chapter: "ch1", beats: [beats()[1]!.id]}));
        expect(texts()).toEqual(["星瑕堵住陈屿"]);
        expect(splitPrompt(w.view(), {chapter: "ch1", line: "main", text: now, passed: []})).toBeNull();
    });

    test("说的就是已有的一条：不另建，只认下原话", () => {
        const {w, split, texts, beats} = world();
        const mine = w.change(chapter("ch1", 1), {kind: "plan", text: "星瑕堵住陈屿", told: [outlineTold("ch1", 1)]});
        const {report} = split("星瑕在天台堵住陈屿。陈屿不肯说", [{from: [1, 1], text: "星瑕堵住陈屿", same: "b1"}, {from: [2, 2], text: "陈屿不肯说"}]);
        expect(report.added).toHaveLength(1);
        expect([texts(), beats()[0]!.id]).toEqual([["星瑕堵住陈屿", "陈屿不肯说"], mine]);
    });
});

test("撤回：拆出来的全没了、粗纲那几句又能拆；单独去掉一处设定以后，连着一起撤得回", () => {
    const {w, split, texts, read, chen, beats, write, ctx} = world();
    split(TEXT, LINES);
    const made = w.world.revisions.at(-1)!.id;
    const second = beats()[1]!;
    write(composeDropPatch(ctx(), {beat: second.id, patch: second.patches[0]!}));
    const dropped = w.world.revisions.at(-1)!.id;
    expect(read(chen, "panel", "存款")).toBe(41_800);
    expect(draftBeats(w.view(), "ch1").map((beat) => beat.state)).toEqual(["fresh", "fresh", "fresh"]);

    const meta = {requestId: "undo", by: {kind: "author" as const}};
    expect(w.world.revert(made, false, meta, "t")).toMatchObject({ok: false, failure: {code: "has-dependents", dependents: [dropped]}});
    const reverted = w.world.revert(made, true, {...meta, requestId: "undo-2"}, "t");
    if (!reverted.ok) throw new Error(JSON.stringify(reverted.failure));
    w.world = reverted.world;
    expect(texts()).toEqual([]);
    expect(splitPrompt(w.view(), {chapter: "ch1", line: "main", text: TEXT, passed: []})?.refs.sent).toHaveLength(6);
});
