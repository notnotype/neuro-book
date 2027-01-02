/** 对上正文与跟随正文（docs/specs/writing/record.md 输出 2 到 5），在真实的世界上写进去再读回来。 */

import {beforeEach, describe, expect, test} from "bun:test";

import type {StoryChange, WriteRequest} from "@notnotype/nb-canon/schema";

import type {Known, PastText, Yield} from "../../shared/record";
import {addRow, chapter, end, PlotWorld, setSub} from "../../testing/world";
import {writtenBeatIdSet} from "../beats/read";
import {composeFollow, composeRecord, markedChapters} from "./compose";
import {recordPrompt} from "./material";

const CHAPTER = "2";
let w: PlotWorld;
let box: string;
let person: string;
let secret: string;
let sequence: number;
/** 服务端替这一章记着的：早先几份全文与每一句。 */
let past: PastText[];
let known: Known[];
let now: number;

beforeEach(() => {
    w = new PlotWorld(["1", CHAPTER, "3"]);
    box = w.thing("盒子");
    person = w.person("星瑾");
    secret = w.point("盒子里有信", null);
    sequence = 0;
    [past, known, now] = [[], [], 1_000_000];
});

const state = (value: string) => ({op: "set" as const, at: {entry: box, path: "character.状态"}, value});
/** 第 2 章的一条没写的节拍。 */
const beat = (text: string, order: number, patches: Parameters<PlotWorld["change"]>[1] = {}): string => w.change(chapter(CHAPTER, order), {kind: "plan", text, told: [{source: "outline", chapter: CHAPTER, anchor: "手记", order}], ...patches});
const stored = (id: string): StoryChange => w.world.data.changes.get(id)!;
const written = (): string[] => [...writtenBeatIdSet(w.view())].sort();
const boxState = (mode: "actual" | "planned" = "actual"): unknown => (w.view().entry(box, end(CHAPTER), mode) as unknown as {namespaces: {character: {fields: {状态: {value: unknown}}}}}).namespaces.character.fields.状态.value;

function publish(request: WriteRequest): ReturnType<PlotWorld["world"]["publish"]> {
    const result = w.world.publish(request, "t");
    if (result.ok) w.world = result.world;
    return result;
}
/** 照服务端那样写：世界不收的那几处让开再来。 */
function settle(compose: (yields: readonly Yield[]) => WriteRequest | null): string | null {
    const yields: Yield[] = [];
    for (;;) {
        const request = compose(yields);
        if (request === null) return null;
        const result = publish(request);
        if (result.ok) return result.revision.id;
        const problem = (result.failure as unknown as {problems: {ref: {id: string}; path?: string}[]}).problems[0]!;
        const patch = /^patches\[(\d+)\]/u.exec(problem.path ?? "")?.[1];
        if (yields.length > 9) throw new Error(JSON.stringify(result.failure));
        yields.push({change: problem.ref.id, patch: patch === undefined ? null : Number(patch)});
    }
}
function record(rows: readonly object[] | string, options: {readonly draft?: string} = {}) {
    follow();
    const prompt = recordPrompt(w.view(), CHAPTER)!;
    const reply = typeof rows === "string" ? rows : rows.map((row) => JSON.stringify(row)).join("\n");
    let last!: ReturnType<typeof composeRecord>;
    const revision = settle((yields) => {
        last = composeRecord(w.view(), {chapter: CHAPTER, requestId: `r${String(++sequence)}`, refs: prompt.refs, reply, known, draft: options.draft ?? null, yields});
        return last.request;
    });
    known = last.known.map((item) => ({...item}));
    return {...last, revision};
}
/** 正文停下、跟一遍；`after` 是离上一次多久。 */
function follow(after = 4_000): string | null {
    now += after;
    let last!: ReturnType<typeof composeFollow>;
    const revision = settle((yields) => {
        last = composeFollow(w.view(), {chapter: CHAPTER, requestId: `f${String(++sequence)}`, past, known, now, yields});
        return last.request;
    });
    known = last.known.map((item) => ({...item}));
    const text = w.texts.get(CHAPTER);
    if (text !== undefined && past.at(-1)?.text !== text) past.push({at: now, text});
    return revision;
}
/** 作者退掉了记着的这几句。 */
const refuse = (): void => void (known = known.map((item) => ({...item, refused: true})));
function revert(revision: string): void {
    const result = w.world.revert(revision, true, {requestId: `v${String(++sequence)}`, by: {kind: "author"}}, "t");
    if (!result.ok) throw new Error(JSON.stringify(result.failure));
    w.world = result.world;
}
const prose = (...paragraphs: string[]): void => void w.texts.set(CHAPTER, `---\ntitle: 用钱说话\n---\n\n${paragraphs.join("\n\n")}\n`);

describe("对上正文", () => {
    test("写到的标成已写、挂着的变化生效，没写到的留着；原句取正文里的字", () => {
        const smash = beat("星瑾摔碎盒子", 1, {patches: [state("碎了")]});
        const leave = beat("星瑾离家", 2);
        prose("夜里很静。", "“够了！”她把盒子摔在地上，碎了一地。");
        expect(boxState()).toBe("原样");
        const {matched, missing, written: after} = record([{beat: "B1", at: 1, quote: "\"够了!\"她把盒子摔在地上，碎了一地。"}, {beat: "B2", written: false}]);
        expect(matched).toEqual([{change: smash, quote: "“够了！”她把盒子摔在地上，碎了一地。"}]);
        expect([missing, after, written()]).toEqual([1, [smash], [smash]]);
        expect(boxState()).toBe("碎了");
        expect(stored(smash).told[0]).toMatchObject({source: "chapter", order: 1});
        expect(stored(leave).told[0]!.source).toBe("outline");
    });

    test("正文里没有这一句、改了一个字的，都不写", () => {
        beat("星瑾摔碎盒子", 1);
        prose("她把盒子放回架子上。");
        expect(record([{beat: "B1", at: 1, quote: "她把盒子摔在地上。"}]).request).toBeNull();
        expect(record([{beat: "B1", at: 1, quote: "她把盒子放回柜子上。"}]).request).toBeNull();
        expect(written()).toEqual([]);
    });

    test("回来的原句只有一两个字的不认；本来就是一整句的除外", () => {
        beat("登基", 1);
        beat("皇后病逝", 2);
        const go = beat("她让他走", 3);
        prose("她看着窗外的雨。", "“走。”");
        expect(record([{beat: "B1", at: 1, quote: "。"}, {beat: "B1", at: 1, quote: "的"}, {beat: "B2", at: 1, quote: "她看着"}, {beat: "B3", at: 2, quote: "走"}]).matched).toEqual([{change: go, quote: "“走。”"}]);
    });

    test("一条散在几处取先说的一句；一句里两条各自标上；同一行回两遍不重复写", () => {
        const a = beat("星瑾摔碎盒子", 1);
        const b = beat("星瑾离家", 2);
        prose("她摔了盒子，头也不回地走了。", "地上全是盒子的碎片。");
        const row = {beat: "B1", at: 1, quote: "她摔了盒子，头也不回地走了。"};
        record([row, row, {beat: "B1", at: 2, quote: "地上全是盒子的碎片。"}, {...row, beat: "B2"}]);
        expect(written()).toEqual([a, b].sort());
        expect(stored(a).told).toHaveLength(1);
        expect(stored(a).told[0]!.quote).toBe(stored(b).told[0]!.quote);
    });

    test("分两处讲的，两句各落一次讲述", () => {
        const twice = w.change(chapter(CHAPTER, 1), {kind: "plan", text: "雨一直下", told: [1, 2].map((order) => ({source: "outline" as const, chapter: CHAPTER, anchor: "手记", order}))});
        prose("雨从傍晚开始下。", "她睡着了。", "天亮时雨还在下。");
        record([{beat: "B1", at: 1, quote: "雨从傍晚开始下。"}, {beat: "B1", at: 3, quote: "天亮时雨还在下。"}]);
        expect(stored(twice).told.map((telling) => [telling.source, telling.quote])).toEqual([["chapter", "雨从傍晚开始下。"], ["chapter", "天亮时雨还在下。"]]);
    });

    test("同一句出现几次：带上邻句分清是哪一处；整段都重复才记第几处", () => {
        const a = beat("第二次点头", 1);
        prose("她点了点头。门开了。", "她点了点头。灯灭了。");
        record([{beat: "B1", at: 2, quote: "她点了点头。"}]);
        expect(stored(a).told[0]).toMatchObject({quote: "她点了点头。灯灭了。"});
        const b = beat("第二声钟", 2);
        prose("她点了点头。灯灭了。", "咚。", "很静。", "咚。");
        record([{beat: "B1", at: 4, quote: "咚。"}]);
        expect(stored(b).told[0]).toMatchObject({quote: "咚。", nth: 2});
    });

    test("段号数错了不影响；代号超出问过的，整份不用", () => {
        const a = beat("星瑾摔碎盒子", 1);
        beat("星瑾离家", 2);
        prose("她把盒子摔在地上。", "她走了。");
        expect(record([{beat: "B0", at: 0, quote: "她把盒子摔在地上。"}, {beat: "B1", at: 1, quote: "她走了。"}])).toMatchObject({readable: false, request: null});
        record([{beat: "B1", at: 7, quote: "她把盒子摔在地上。"}]);
        expect(written()).toEqual([a]);
    });

    test("回话断在半路，前面的照样能用；一行都认不出时说得出来", () => {
        const a = beat("星瑾摔碎盒子", 1);
        beat("星瑾离家", 2);
        prose("她把盒子摔在地上。", "她走了。");
        expect(record("好的，我来核对。").readable).toBe(false);
        record(`{"beat":"B1","at":1,"quote":"她把盒子摔在地上。"}\n{"beat":"B2","at":2,"quo`);
        expect(written()).toEqual([a]);
    });

    test("以后才有的种类混在回话里，不影响节拍", () => {
        const a = beat("星瑾摔碎盒子", 1);
        prose("她把盒子摔在地上。");
        record([{fact: "盒子是木头的", at: 1, quote: "她把盒子摔在地上。"}, {beat: "B1", at: 1, quote: "她把盒子摔在地上。"}]);
        expect(written()).toEqual([a]);
    });

    test("等回话时作者改了这条的话、移出了这一章：不写它", () => {
        const a = beat("星瑾摔碎盒子", 1);
        prose("她把盒子摔在地上。");
        const {refs} = recordPrompt(w.view(), CHAPTER)!;
        const reply = JSON.stringify({beat: "B1", at: 1, quote: "她把盒子摔在地上。"});
        const compose = () => composeRecord(w.view(), {chapter: CHAPTER, requestId: "x", refs, reply, known: [], draft: null, yields: []}).request;
        expect(compose()).not.toBeNull();
        const before = structuredClone(stored(a));
        w.publish([{ref: {kind: "change", id: a}, after: {...before, text: "星瑾把盒子还回去"}}]);
        expect(compose()).toBeNull();
        w.publish([{ref: {kind: "change", id: a}, after: {...before, told: []}}]);
        expect(compose()).toBeNull();
    });

    test("设想的、待定的不问；都写了的那一章没有要问的", () => {
        w.change(chapter(CHAPTER, 1), {certainty: "idea", text: "也许下雨", told: [{source: "outline", chapter: CHAPTER, anchor: "手记"}]});
        prose("下雨了。");
        expect(recordPrompt(w.view(), CHAPTER)).toBeNull();
        beat("星瑾离家", 2);
        expect(recordPrompt(w.view(), CHAPTER)!.refs.map((item) => item.text)).toEqual(["星瑾离家"]);
        w.texts.set(CHAPTER, "---\ntitle: 空的\n---\n");
        expect(recordPrompt(w.view(), CHAPTER)).toBeNull();
    });
});

describe("设定变化套不上", () => {
    /** 改一行还不存在的知情：记账时世界不收。 */
    const broken = () => setSub(person, secret, "程度", "knows");

    test("照样标成已写，只有那一处先不生效；前面补上以后再对一次就生效", () => {
        const a = beat("星瑾读信", 1, {patches: [state("打开了"), broken(), {...state("空了")}]});
        prose("她打开盒子，读完了那封信。");
        const {stuck} = record([{beat: "B1", at: 1, quote: "她打开盒子，读完了那封信。"}]);
        expect([stuck, written(), boxState()]).toEqual([[{change: a, text: "星瑾读信"}], [a], "空了"]);
        expect(stored(a).patches).toHaveLength(2);
        w.change(chapter("1"), {patches: [addRow(person, secret, {程度: "suspects"})]});
        beat("别的事", 2);
        expect(record([{beat: "B1", written: false}]).stuck).toEqual([]);
        expect(stored(a).patches.map((patch) => patch.at.path)).toEqual(["character.状态", "know.知情[" + secret + "].程度", "character.状态"]);
    });

    test("那句没了退回细纲时，没生效的那处放回原位", () => {
        const a = beat("星瑾读信", 1, {patches: [state("打开了"), broken(), state("空了")]});
        const plan = structuredClone(stored(a).patches);
        prose("她打开盒子，读完了那封信。");
        record([{beat: "B1", at: 1, quote: "她打开盒子，读完了那封信。"}]);
        prose("另一个故事。");
        follow();
        expect(stored(a).patches).toEqual(plan);
        expect([written(), stored(a).booked, boxState()]).toEqual([[], undefined, "原样"]);
    });

    test("人物还没出场这类说不出哪一处的，写着已写、先待定", () => {
        const later = w.change(chapter("3"), {});
        const newcomer = w.person("后来的人", {appears: {kind: "after", change: later}});
        const a = beat("后来的人敲门", 1, {cast: [{who: newcomer, role: "present"}]});
        prose("有人敲了三下门。");
        expect(record([{beat: "B1", at: 1, quote: "有人敲了三下门。"}]).stuck).toEqual([{change: a, text: "后来的人敲门"}]);
        expect([written(), stored(a).status]).toEqual([[a], "held"]);
        // 再对一次还是不行：照旧待定，说得出是哪条。
        beat("别的事", 2);
        expect(record([{beat: "B1", written: false}]).stuck).toEqual([{change: a, text: "后来的人敲门"}]);
        expect([written(), stored(a).status]).toEqual([[a], "held"]);
        prose("没有人来。");
        follow();
        expect([written(), stored(a).status, stored(a).held]).toEqual([[], "active", undefined]);
    });
});

describe("跟着正文走", () => {
    const LINE = "她把盒子摔在地上，碎了一地。";
    let smash: string;
    let revision: string;
    beforeEach(() => {
        smash = beat("星瑾摔碎盒子", 1, {patches: [state("碎了")]});
        prose("夜里很静。", LINE);
        revision = record([{beat: "B1", at: 2, quote: LINE}]).revision!;
    });

    test("撤回正文：当场照旧算写了，跟过以后退回未写、变化也退；正文恢复又标上", () => {
        prose("夜里很静。");
        expect([written(), boxState()]).toEqual([[smash], "碎了"]);
        follow();
        expect([written(), boxState(), boxState("planned")]).toEqual([[], "原样", "碎了"]);
        expect(stored(smash).told[0]!.source).toBe("outline");
        prose("夜里很静。", LINE);
        follow();
        expect([written(), boxState()]).toEqual([[smash], "碎了"]);
    });

    test("没了好一阵以后又写了差不多的一句：不当作它回来了，留着未写", () => {
        prose("夜里很静。");
        follow();
        prose("夜里很静。", "她把那只盒子摔在地上，碎了一地。");
        follow(6 * 60_000);
        expect([written(), boxState()]).toEqual([[], "原样"]);
    });

    test("改到一半停下来存过盘，再改完：和一口气改完一样", () => {
        const final = "她把盒子重重砸在地上，碎了一地。";
        for (const paused of [["她把盒子"], ["她把盒子摔在地"], [], ["她把盒子重重摔在地上，碎了一地。"]]) {
            prose("夜里很静。", ...paused);
            follow();
            prose("夜里很静。", final);
            follow();
            expect([paused, written(), stored(smash).told[0]!.quote]).toEqual([paused, [smash], final]);
            prose("夜里很静。", LINE);
            follow();
            expect([written(), stored(smash).told[0]!.quote]).toEqual([[smash], LINE]);
        }
    });

    test("停在一半时还认得出，再改完：改了多少照改动前的那句算，两头都一样", () => {
        // 停的那下换了开头，改完开头又是原来的、换了结尾：两份互相看差太多，各自和改动前比都只换了几个字。
        const final = "她把盒子摔在桌上，裂成两地。";
        prose("夜里很静。", "他把木匣摔在地上，碎了一地。");
        follow();
        expect(written()).toEqual([smash]);
        prose("夜里很静。", final);
        follow();
        expect([written(), stored(smash).told[0]!.quote]).toEqual([[smash], final]);
        // 一步步都只改几个字，加起来已经是另一句：同样算没了。
        prose("夜里很静。", "她把灯盏放在桌上，裂成两地。");
        follow();
        expect(written()).toEqual([]);
    });

    test("删掉的正是记着的那句，本来就在的另一句再像也不认；它自己改了几个字，像的那句不碍事", () => {
        const twin = "他把盒子摔在地上，碎了一地。";
        prose("夜里很静。", LINE, "灯灭了。", twin);
        follow();
        expect(written()).toEqual([smash]);
        prose("夜里很静。", "灯灭了。", twin);
        follow();
        expect(written()).toEqual([]);
        // 像的那句这时也改了几个字：还是它自己，不是没了的那句。
        prose("夜里很静。", "灯灭了。", twin.replace("一地", "满地"));
        follow();
        expect(written()).toEqual([]);

        prose("夜里很静。", LINE, "灯灭了。", twin);
        follow();
        expect(written()).toEqual([smash]);
        prose("夜里很静。", "她把盒子狠狠摔在地上，碎了一地。", "灯灭了。", twin);
        follow();
        expect([written(), stored(smash).told[0]!.quote]).toEqual([[smash], "她把盒子狠狠摔在地上，碎了一地。"]);
    });

    test("一起删一句、改一句，看不出剩下的是哪一句改来的：退回未写", () => {
        const twin = "他把盒子摔在地上，碎了一地。";
        prose("夜里很静。", LINE, twin);
        follow();
        prose("夜里很静。", "盒子摔在地上，碎了一地。");
        follow();
        expect(written()).toEqual([]);
    });

    test("一字不差的两句删掉一句：看前后是哪一句，记着的那句没了就退回", () => {
        prose("夜里很静。", LINE, "灯灭了。", LINE, "天亮了。");
        follow();
        expect(stored(smash).told[0]).toMatchObject({quote: LINE});
        prose("夜里很静。", LINE, "灯灭了。", "天亮了。");
        follow();
        expect(written()).toEqual([smash]);
        prose("夜里很静。", LINE, "灯灭了。", LINE, "天亮了。");
        follow();
        prose("夜里很静。", "灯灭了。", LINE, "天亮了。");
        follow();
        expect(written()).toEqual([]);
        follow();
        expect(written()).toEqual([]);
    });

    test("改几个字：换成新的原句，一直是已写", () => {
        prose("夜里很静。", "她把那只盒子狠狠摔在地上，碎了一地。");
        follow();
        expect(stored(smash).told[0]!.quote).toBe("她把那只盒子狠狠摔在地上，碎了一地。");
        expect([written(), boxState()]).toEqual([[smash], "碎了"]);
    });

    test("改成没发生、整句重写、有两处一样像：都算没了", () => {
        for (const now of [["她没把盒子摔在地上，碎了一地。"], ["她最后只是把灯关掉，什么都没有说。"], ["她把盒子扔在地上，碎了一地。", "他把盒子摔在地上，碎了一地。"]]) {
            prose("夜里很静。", ...now);
            follow();
            expect([now, written()]).toEqual([now, []]);
            prose("夜里很静。", LINE);
            follow();
            expect(written()).toEqual([smash]);
        }
    });

    test("没变时不写；别的章不受影响", () => {
        expect(follow()).toBeNull();
        expect(markedChapters(w.view())).toEqual([{chapter: CHAPTER, loose: false}]);
        prose("夜里很静。");
        expect(markedChapters(w.view())).toEqual([{chapter: CHAPTER, loose: true}]);
        expect(follow()).not.toBeNull();
        expect(markedChapters(w.view())).toEqual([{chapter: CHAPTER, loose: false}]);
    });

    test("不是程序对上的讲述，正文没了也不动它", () => {
        const byHand = w.change(chapter(CHAPTER, 5), {text: "手记的", told: [{source: "chapter", chapter: CHAPTER, quote: "夜里很静。"}]});
        prose(LINE);
        expect(follow()).toBeNull();
        expect([stored(byHand).told[0]!.source, stored(byHand).booked]).toEqual(["chapter", true]);
        expect(written()).toEqual([smash]);
    });

    test("本来就记为已发生的，退回未写时照旧算发生过", () => {
        const known = beat("她早就知道", 3, {booked: true, patches: [addRow(person, secret, {程度: "knows"})]});
        prose("夜里很静。", LINE, "她早就知道信里写了什么。");
        record([{beat: "B1", at: 3, quote: "她早就知道信里写了什么。"}]);
        prose("夜里很静。", LINE);
        follow();
        expect([written(), stored(known).booked]).toEqual([[smash], true]);
    });

    test("章不在了、正文读不到：不动", () => {
        w.texts.delete(CHAPTER);
        expect([follow(), markedChapters(w.view())]).toEqual([null, []]);
    });

    test("撤回：连同后面自动跟着的一起退干净，和对上以前一样", () => {
        prose("夜里很静。", "她把那只盒子摔在地上，碎了一地。");
        follow();
        prose("夜里很静。");
        follow();
        revert(revision);
        expect(stored(smash).told).toEqual([{id: "t1", source: "outline", chapter: CHAPTER, anchor: "手记", order: 1}]);
        prose("夜里很静。", LINE);
        expect(follow()).toBeNull();
        expect([written(), boxState()]).toEqual([[], "原样"]);
    });

    test("正文清掉以后又收下半截稿，正好断在同一句中间：照记；那句是作者撤回过的，不记", () => {
        prose("夜里很静。");
        follow();
        const half = LINE.slice(0, 11);
        prose("夜里很静。", half);
        follow(6 * 60_000);
        const before = known;
        refuse();
        record([{beat: "B1", at: 2, quote: half}], {draft: "别的一段。"});
        expect(written()).toEqual([]);
        known = before;
        record([{beat: "B1", at: 2, quote: half}], {draft: "别的一段。"});
        expect(written()).toEqual([smash]);
    });

    test("作者撤回以后再收下别的稿：退掉的那句不自动记回来，新写的那句能记", () => {
        revert(revision);
        refuse();
        const again = "第二天，她又摔了一次盒子。";
        prose("夜里很静。", LINE, again);
        expect(record([{beat: "B1", at: 2, quote: LINE}], {draft: again}).request).toBeNull();
        record([{beat: "B1", at: 3, quote: again}], {draft: again});
        expect(written()).toEqual([smash]);
    });

    test("来历找不到了，退掉的那句改过几个字也还认得", () => {
        revert(revision);
        refuse();
        past = [];
        prose("夜里很静。", "她把盒子猛地摔在地上，碎了一地！", "别的一段。");
        expect(record([{beat: "B1", at: 2, quote: "她把盒子猛地摔在地上，碎了一地！"}], {draft: "别的一段。"}).request).toBeNull();
    });

    test("退掉的那句后来改了字、换了标点，隔多久都还是退掉的那句；在改动记录里退掉的也一样；作者自己点了才重新算", () => {
        const edits = ["她把盒子猛地摔在地上，碎了一地！", "她把盒子猛地砸在地上，碎了满地！", "她把木盒猛地砸在桌上，碎了满地！"];
        revert(revision);
        for (const [at, line] of edits.entries()) {
            prose("夜里很静。", line, "别的一段。");
            expect([at, record([{beat: "B1", at: 2, quote: line}], {draft: "别的一段。"}).request]).toEqual([at, null]);
            follow(60 * 60_000);
        }
        expect(known).toMatchObject([{change: smash, quote: edits[2], refused: true}]);
        record([{beat: "B1", at: 2, quote: edits[2]!}]);
        expect([written(), known.map((item) => item.refused)]).toEqual([[smash], [false]]);
    });
});
