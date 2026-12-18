/**
 * 诊断读到的结论（`source.ts`：先比依赖摘要，相同就沿用；不同才重拼，仍有效就回写）与全量重拼相同（docs/specs/plot/checks.md 输出 7）。记录跨步留存：真正要守的是“任何序列上，
 * 走摘要的结论等于重拼的结论”，每步重算记录测不到回写以后的路径。
 */

import {describe, expect, test} from "bun:test";

import type {Mark, TellingDraft} from "@notnotype/nb-canon/schema";

import type {CheckDependencies, CheckRecord} from "../../shared/checks";
import type {InstructionSnapshot} from "../../shared/instructions";
import {MARK_IDS} from "../../shared/declarations";
import {digest, planOf, runOk, scripted} from "../../testing/checks";
import {randomBook, seeded} from "../../testing/random-edits";
import {addRow, chapter, PlotWorld, present} from "../../testing/world";
import {createCheckSource} from "./source";
import {isValid} from "./validity";

const CHAPTERS = Array.from({length: 22}, (_, index) => `ch${String(index + 1)}`);
const reveal = (point: string, mode: "hint" | "explicit"): Mark => ({kind: MARK_IDS.reveal, version: 1, point, mode});
const node = (foreshadow: string, role: string): Mark => ({kind: MARK_IDS.node, version: 1, foreshadow, role});
const inText = (w: PlotWorld, chapterId: string, quote: string, marks: Mark[] = []): TellingDraft => {
    w.texts.set(chapterId, `${w.texts.get(chapterId) ?? ""}${quote}。\n`);
    return {source: "chapter", chapter: chapterId, quote, ...(marks.length === 0 ? {} : {marks})};
};

/** 记录表、摘要表与来源：回写就像产品里那样写摘要表（表里还是 `of` 那条记录才写）。 */
function harness(instructions: ReadonlyMap<string, InstructionSnapshot> = new Map()) {
    const records = new Map<string, CheckRecord>();
    const stored = new Map<string, CheckDependencies>();
    const warnings: string[] = [];
    const recordDigest = (record: CheckRecord) => digest(JSON.stringify(record));
    const empty = {get: () => undefined, digestOf: () => undefined};
    const source = createCheckSource({
        records: {all: () => [...records.values()]},
        recordDigest,
        dependencies: {get: (id) => stored.get(id)},
        instructions: {get: (id) => instructions.get(id), digestOf: (id) => (instructions.has(id) ? digest(JSON.stringify(instructions.get(id))) : undefined)},
        selfReports: empty,
        pluginVersion: "test",
        digest,
        writeBack: (updated) => {
            const current = records.get(updated.chapter);
            if (current !== undefined && recordDigest(current) === updated.of) stored.set(updated.chapter, updated);
        },
        warn: (event, detail) => warnings.push(`${event} ${detail}`),
    });
    const check = async (w: PlotWorld, chapterId: string) => {
        const instruction = instructions.get(chapterId);
        const scene = instruction === undefined ? {} : {instruction};
        const record = await runOk(w, chapterId, scripted().models, scene);
        const plan = planOf(w, chapterId, scene);
        records.set(chapterId, record);
        stored.set(chapterId, {chapter: chapterId, of: recordDigest(record), dependencies: source.dependencies(w.view(), chapterId, [], plan) ?? "", points: [...plan.points], concerns: [...plan.concerns]});
    };
    return {records, stored, warnings, source, check, recordDigest};
}

describe("回写以后", () => {
    test("新知识点进了本章（结论没变，回写）；之后给它加后面的明说揭示：过期", async () => {
        const w = new PlotWorld(CHAPTERS);
        const hero = w.person("勇者");
        w.texts.set("ch8", "勇者走进客栈。\n");
        const {records, stored, source, check} = harness();
        await check(w, "ch8");
        const k = w.point("勇者是王子", hero, {保密: "secret", 读者问题: "勇者是什么来头"});
        expect(source.valid(w.view(), records.get("ch8")!)).toBe(true);
        expect(stored.get("ch8")!.points).toContain(k);
        w.change(chapter("ch20"), {kind: "plan", told: [{source: "outline", chapter: "ch20", anchor: "细纲", marks: [reveal(k, "explicit")]}]});
        expect(isValid({view: w.view(), record: records.get("ch8")!, digest})).toBe(false);
        expect(source.valid(w.view(), records.get("ch8")!)).toBe(false);
    });

    test("本章多了一个只被提到的人（结论没变，回写）；之后写挂在他身上的待定决策：过期", async () => {
        const w = new PlotWorld(CHAPTERS);
        const other = w.person("别处的人");
        w.texts.set("ch8", "天黑了。\n");
        const {records, stored, source, check} = harness();
        await check(w, "ch8");
        w.change(chapter("ch8"), {cast: [{who: other, role: "mentioned"}]});
        expect(source.valid(w.view(), records.get("ch8")!)).toBe(true);
        expect(stored.get("ch8")!.concerns).toContain(other);
        w.decision("他的来历", {about: [{kind: "entry", id: other}]});
        expect(isValid({view: w.view(), record: records.get("ch8")!, digest})).toBe(false);
        expect(source.valid(w.view(), records.get("ch8")!)).toBe(false);
    });

    test("回写之后重启（新的来源）：摘要对得上，不用重拼", async () => {
        const w = new PlotWorld(CHAPTERS);
        const hero = w.person("勇者");
        w.texts.set("ch8", "勇者走进客栈。\n");
        const {records, stored, source, check} = harness();
        await check(w, "ch8");
        w.point("勇者是王子", hero, {保密: "secret"});
        expect(source.valid(w.view(), records.get("ch8")!)).toBe(true);
        const restarted = harness();
        const dependencies = restarted.source.dependencies(w.view(), "ch8", [], stored.get("ch8")!);
        expect(dependencies).toBe(stored.get("ch8")!.dependencies);
    });
});

describe("备忘要认记录", () => {
    test("记录过期以后再改回去：新计划读的东西变了，结论跟着回来（备忘按重拼的计划算，不按记录存的）", async () => {
        const w = new PlotWorld(CHAPTERS);
        const hero = w.person("勇者");
        const zhou = w.person("老周");
        const secret = w.point("老周的秘密", zhou, {保密: "secret"});
        w.texts.set("ch8", "勇者走进客栈。\n");
        w.change(chapter("ch8"), {cast: [present(hero)], told: [{source: "chapter", chapter: "ch8", quote: "勇者走进客栈"}]});
        const {records, source, check} = harness();
        await check(w, "ch8");
        const record = records.get("ch8")!;
        // 本章多一条变更让老周在场：他名下的秘密进本章，记录过期。
        w.change(chapter("ch8", 1), {cast: [present(zhou)], told: [{source: "chapter", chapter: "ch8", quote: "勇者走进客栈"}]});
        expect(source.valid(w.view(), record)).toBe(false);
        // 把这个秘密改成不保密：候选没了，调用集合回到记录那样。它不在记录涉及的条目里，只在重拼的计划里。
        const stored = w.world.data.entries.get(secret)!;
        const data = stored.init.data;
        w.publish([{ref: {kind: "entry", id: secret}, after: {...stored, init: {...stored.init, data: {...data, point: {...data.point!, fields: {...data.point!.fields, 保密: "common"}}}}}}]);
        expect(isValid({view: w.view(), record, digest})).toBe(true);
        expect(source.valid(w.view(), record)).toBe(true);
    });

    test("这一章换了新记录：旧记录重拼的结论不算新记录的", async () => {
        const w = new PlotWorld(CHAPTERS);
        const hero = w.person("勇者");
        const guard = w.person("卫兵");
        const k = w.point("勇者左手有星形的疤", hero, {保密: "secret"});
        w.texts.set("ch4", "勇者走进客栈，卫兵盘问。\n");
        w.change(chapter("ch4"), {cast: [present(guard)], told: [{source: "chapter", chapter: "ch4", quote: "卫兵盘问"}]});
        const {records, source, check} = harness();
        await check(w, "ch4");
        const first = records.get("ch4")!;
        // 世界变了：卫兵知情，第二条记录在这张世界上跑（候选少了他）。
        const row = w.change(chapter("ch2"), {patches: [addRow(guard, k, {程度: "knows", 怎么知道: "witnessed"})]});
        const secondRecord = await runOk(w, "ch4", scripted().models);
        // 撤销那条变更：世界回到第一条记录的样子。读一次，第一条记录仍有效，备忘里是它的结论。
        w.publish([{ref: {kind: "change", id: row}, after: {...w.world.data.changes.get(row)!, status: "undone", undoneReason: "不要了"}}]);
        expect(source.valid(w.view(), first)).toBe(isValid({view: w.view(), record: first, digest}));
        // 第二条记录存下：它少问了回来的候选，要判过期，不能沿用第一条的结论。
        records.set("ch4", secondRecord);
        expect(isValid({view: w.view(), record: secondRecord, digest})).toBe(false);
        expect(source.valid(w.view(), secondRecord)).toBe(false);
    });
});

describe("抽样复核：摘要漏了也不会一直错下去", () => {
    /** 几章都有记录，再把摘要改成“对得上现在的世界”却保留旧记录：这就是摘要漏项时的样子。 */
    async function leaked(chapters: readonly string[]) {
        const w = new PlotWorld(CHAPTERS);
        const hero = w.person("勇者");
        const guard = w.person("卫兵");
        const k = w.point("勇者左手有星形的疤", hero, {保密: "secret"});
        for (const id of chapters) {
            w.texts.set(id, "勇者走进客栈，卫兵盘问。\n");
            w.change(chapter(id), {cast: [present(guard)], told: [{source: "chapter", chapter: id, quote: "卫兵盘问"}]});
        }
        const scene = harness();
        for (const id of chapters) await scene.check(w, id);
        // 卫兵知情了：每章的候选都少一个，记录都过期。
        w.change(chapter("ch1"), {patches: [addRow(guard, k, {程度: "knows", 怎么知道: "witnessed"})]});
        for (const id of chapters) {
            const row = scene.stored.get(id)!;
            scene.stored.set(id, {...row, dependencies: scene.source.dependencies(w.view(), id, [], row) ?? ""});
        }
        return {w, ...scene};
    }

    test("抽到的章按重拼的结论，记一条诊断；摘要写成对不上的值，重启以后也不走它", async () => {
        const {w, records, stored, warnings, source} = await leaked(["ch4"]);
        const record = records.get("ch4")!;
        expect(isValid({view: w.view(), record, digest})).toBe(false);
        expect(source.valid(w.view(), record)).toBe(false);
        expect(warnings.filter((text) => text.startsWith("plot.check.digest-mismatch ch4"))).toHaveLength(1);
        expect(stored.get("ch4")!.dependencies).toBe("distrusted");
        // 同一张视图再读一次、换一张视图再读：都不再信这份摘要，也不重复报。
        expect(source.valid(w.view(), record)).toBe(false);
        expect(warnings).toHaveLength(1);
    });

    test("每张新视图抽两章，按章轮流：几次发布以后全部抽到；这一张视图上没抽到的章还是摘要的结论", async () => {
        const chapters = ["ch2", "ch3", "ch4", "ch5", "ch6"];
        const {w, records, source} = await leaked(chapters);
        const readAll = () => {
            const view = w.view();
            return chapters.filter((id) => !source.valid(view, records.get(id)!));
        };
        expect(readAll()).toHaveLength(2);
        expect(readAll()).toHaveLength(4);
        expect(readAll()).toHaveLength(5);
    });

    test("结论对的章：抽到了也不报，不回写", async () => {
        const w = new PlotWorld(CHAPTERS);
        w.texts.set("ch4", "天黑了。\n");
        const {records, stored, warnings, source, check} = harness();
        await check(w, "ch4");
        const before = stored.get("ch4");
        expect(source.valid(w.view(), records.get("ch4")!)).toBe(true);
        expect(warnings).toEqual([]);
        expect(stored.get("ch4")).toBe(before);
    });
});

describe("随机序列", () => {
    test("任何序列上，走摘要的结论等于全量重拼的结论，记录跨步留存", async () => {
        const book = randomBook(seeded(Number(process.env.PLOT_RANDOM_SEED ?? 20261107)));
        const {w, instructions} = book;
        const {records, source, check} = harness(instructions);
        // 普通章、讲支线的章、视角人物的章、分段的章、补叙的章。
        const watched = ["ch4", "ch6", "ch8", "ch9", "ch10", "ch12"];
        for (const id of watched) await check(w, id);
        let stale = 0;
        let kept = 0;
        for (let step = 0; step < Number(process.env.PLOT_RANDOM_STEPS ?? 100); step += 1) {
            const done = book.step(step);
            for (const id of watched) {
                const record = records.get(id)!;
                const instruction = instructions.get(id);
                const expected = isValid({view: w.view(), record, digest, ...(instruction === undefined ? {} : {instruction})});
                if (source.valid(w.view(), record) !== expected) throw new Error(`第 ${String(step)} 步（${done.op}）：${id} 走摘要的结论与重拼不同（重拼：${String(expected)}）`);
                if (expected) kept += 1;
                else {
                    stale += 1;
                    // 一半重跑，一半留着过期的：过期以后再改回去，结论要跟着回来。活页夹讲的线这时建不出来的章，检查回 `line-not-found`，也只能留着。
                    const view = w.view();
                    const readable = view.chapterLines(id).every((segment) => !("code" in view.onLine(view.readingLine(segment.line))));
                    if (step % 2 === 0 && readable) await check(w, id);
                }
            }
        }
        // 两种结论都走到了，这条断言不是空转。
        expect(stale).toBeGreaterThan(5);
        expect(kept).toBeGreaterThan(20);
    }, Math.max(120_000, Number(process.env.PLOT_RANDOM_STEPS ?? 0) * 2_000));
});
