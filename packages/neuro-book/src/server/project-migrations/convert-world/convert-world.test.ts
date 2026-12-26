/** 旧格式世界的转换（docs/specs/canon/conversion.md 验收 1 到 6）。样本由 v0.20.1 的代码真实写出，转换后用产品的世界宿主打开核对。 */

import {afterEach, beforeEach, describe, expect, test} from "bun:test";
import {appendFile, mkdir, open, readdir, readFile, rename, rm, stat, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {changeLine} from "@notnotype/nb-canon";
import type {EntryView, StoryChange, World, WriteRequest} from "@notnotype/nb-canon";
import type {WorldService} from "@notnotype/nb-canon/node";
import {holdLock} from "@notnotype/nb-file-lock";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {applyRevision, emptyState} from "./format2";
import type {OldRevision, OldState} from "./format2";
import {convertWorld, ConvertFailure} from "./index";
import type {ConvertResult} from "./index";
import {createDiskFiles, diskFiles} from "./store";
import type {ConvertFiles} from "./store";
import {logBytes, logDir, oldReadings, openState, placeSample, withWorld} from "./testing/worlds";
import type {OldView, SampleName} from "./testing/worlds";

let tmp: string;
beforeEach(async () => {
    tmp = await createTestTmpRoot("convert-world");
});
afterEach(async () => {
    await rm(tmp, {recursive: true, force: true});
});

async function converted(name: SampleName): Promise<{readonly root: string; readonly result: Extract<ConvertResult, {state: "converted"}>}> {
    const root = await placeSample(tmp, name);
    const result = await convertWorld(root);
    if (result.state !== "converted") throw new Error(`没有转换：${result.state}`);
    return {root, result};
}

/** 旧日志最后的状态：从样本的原始日志重放，不经过转换。 */
async function oldState(name: SampleName): Promise<OldState> {
    const state = emptyState();
    const files = await logBytes(await placeSample(tmp, name));
    for (const bytes of Object.values(files)) for (const line of Buffer.from(bytes, "latin1").toString("utf8").trimEnd().split("\n")) applyRevision(state, JSON.parse(line) as OldRevision);
    return state;
}

const section = (result: Extract<ConvertResult, {state: "converted" | "dry-run"}>, id: string): readonly string[] => result.report.sections.find((item) => item.id === id)?.items.map((item) => item.text) ?? [];

async function failure(run: Promise<unknown>): Promise<ConvertFailure> {
    try {
        await run;
    } catch (error) {
        if (error instanceof ConvertFailure) return error;
        throw error;
    }
    throw new Error("应当失败");
}

function viewOf(view: EntryView): OldView {
    return {deleted: view.deleted, appeared: view.appeared, name: view.name, aliases: view.aliases, summary: view.summary, text: view.text.map((block) => block.source), fields: Object.fromEntries(Object.entries(view.namespaces).flatMap(([namespace, data]) => Object.entries(data.fields).map(([field, state]) => [`${namespace}.${field}`, state.value])))};
}

/** 各章末尾的值与旧引擎读出的逐条比，返回不同的地方：`<线>/<章>/<模式> <条目> <字段>`。剧情线条目不再是条目，不比。 */
async function differences(name: SampleName, world: World): Promise<Record<string, readonly [old: unknown, now: unknown]>> {
    const old = await oldReadings(name);
    const found: Record<string, readonly [unknown, unknown]> = {};
    let compared = 0;
    for (const [key, changed] of Object.entries(old.ends)) {
        const [line, chapter, mode] = key.split("/") as [string, string, "actual" | "planned"];
        const engine = world.line(line)!.engine;
        for (const [id, initial] of Object.entries(old.initial)) {
            if (world.data.entries.get(id) === undefined) {
                // 不在的只能是换成了同名标签的剧情线。
                const name = typeof initial === "string" ? id : initial.name.trim();
                if (![...world.data.records.values()].some((record) => (record.data as {name?: unknown}).name === name)) found[`${key} ${id}`] = [initial, "不在了"];
                continue;
            }
            const before = changed[id] ?? initial;
            const read = engine.entry(id, {kind: "chapter", chapter, edge: "end", line}, mode);
            if (read === null || typeof read === "string") throw new Error(`${key} ${id} 读不出来`);
            if (typeof before === "string") {
                found[`${key} ${id}`] = [before, "读得到"];
                continue;
            }
            const now = viewOf(read);
            compared += 1;
            for (const part of ["deleted", "appeared", "name", "aliases", "summary", "text"] as const) if (!Bun.deepEquals(before[part], now[part])) found[`${key} ${id} ${part}`] = [before[part], now[part]];
            for (const field of new Set([...Object.keys(before.fields), ...Object.keys(now.fields)])) {
                // 剧情线模块在这一版里没有了：值原样留着，只是不再补名字。
                if (!field.startsWith("plotline.") && !Bun.deepEquals(before.fields[field], now.fields[field])) found[`${key} ${id} ${field}`] = [before.fields[field], now.fields[field]];
            }
        }
    }
    expect(compared).toBeGreaterThan(0);
    return found;
}

let requests = 0;
const request = (service: WorldService, title: string, puts: WriteRequest["puts"]): WriteRequest => ({requestId: `after-${String(requests += 1)}`, by: {kind: "author"}, what: "edit", title, baseVersion: service.status().version, puts});
const written = async (run: Promise<{readonly ok: boolean}>): Promise<void> => {
    const result = await run;
    if (!result.ok) throw new Error(JSON.stringify(result));
};

/** 分成三段的兑现链样本。 */
async function segmented(): Promise<string> {
    const root = await placeSample(tmp, "chains");
    const lines = (await readFile(join(logDir(root), "000001.jsonl"), "utf8")).trimEnd().split("\n");
    await writeFile(join(logDir(root), "000001.jsonl"), `${lines.slice(0, 8).join("\n")}\n`);
    await writeFile(join(logDir(root), "000009.jsonl"), `${lines.slice(8, 15).join("\n")}\n`);
    await writeFile(join(logDir(root), "000016.jsonl"), `${lines.slice(15).join("\n")}\n`);
    return root;
}

describe("从头到尾（验收 1）", () => {
    test("星瑕：转换前打不开，转换后各章末尾的值与 v0.20.1 读出的相同，数量对得上", async () => {
        const root = await placeSample(tmp, "xingxia");
        expect(await openState(root)).toBe("needs-conversion");
        const result = await convertWorld(root);
        if (result.state !== "converted") throw new Error(result.state);
        await withWorld(root, async (service, world) => {
            expect(service.status().state).toBe("writable");
            expect(await differences("xingxia", world())).toEqual({});
            const {data} = world();
            const {before, after} = result.report.counts;
            expect({entries: data.entries.size, changes: data.changes.size, labels: data.records.size, checks: data.checks.size, decisions: data.decisions.size}).toEqual({entries: after.entries!, changes: after.changes!, labels: after.labels!, checks: before.checks!, decisions: before.decisions!});
            // 旧样本有 38 个条目，其中 4 条剧情线：两条只有名字的变成标签，两条被引用或有模块数据的另留。
            expect([before.entries, after.entries, after.labels]).toEqual([38, 36, 4]);
            expect(service.status().version).toBe(28);
        });
    });

    test("正文引用：原来能定位的正文讲述一条不少，每一章里第几与在正文里出现的先后一致", async () => {
        const old = await oldState("xingxia");
        const {root} = await converted("xingxia");
        await withWorld(root, async (_service, world) => {
            const texts = new Map<string, string>();
            for (const name of await readdir(join(root, "manuscripts.binder"))) if (name.endsWith(".md")) texts.set(String(Number(name.slice(0, 5))), await readFile(join(root, "manuscripts.binder", name), "utf8"));
            const told = [...world().data.changes.values()].flatMap((change) => change.told).filter((telling) => telling.source === "chapter" && telling.quote !== undefined);
            // 旧日志最后的状态里，原句在那一章正文里找得到的，逐条对：哪一拍、哪一章、哪一句、第几处。已撤销的也算。
            const quoted = (change: {readonly id: string; readonly told: StoryChange["told"]}) => change.told.flatMap((telling) => (telling.source === "chapter" && telling.quote !== undefined && texts.get(telling.chapter!)?.includes(telling.quote) === true ? [[change.id, telling.id, telling.chapter, telling.quote, telling.nth ?? 1].join(" ")] : []));
            const expected = [...old.change.values()].flatMap(quoted);
            expect(expected.length).toBeGreaterThan(15);
            expect([...world().data.changes.values()].flatMap(quoted).sort()).toEqual(expected.sort());
            for (const chapter of ["1", "2"]) {
                const places = told.filter((telling) => telling.chapter === chapter && texts.get(chapter)!.includes(telling.quote!)).sort((a, b) => a.order! - b.order!).map((telling) => texts.get(chapter)!.indexOf(telling.quote!));
                expect(places.length).toBeGreaterThan(3);
                expect(places).toEqual([...places].sort((a, b) => a - b));
            }
        });
    });

    test("转换后照常写入：改一拍、就地改设定、在某一拍后面加一拍、还原转换过来的旧修订", async () => {
        const {root} = await converted("xingxia");
        await withWorld(root, async (service, world) => {
            const first = [...world().data.changes.values()].find((change) => change.booked === true && change.at !== undefined && change.line === undefined)!;
            await written(service.publish(request(service, "改一句话", [{ref: {kind: "change", id: first.id}, after: {...structuredClone(first), text: "改过的一句话"}}])));
            await written(service.publish(request(service, "加一拍", [{ref: {kind: "change", id: "tmp:n"}, after: {id: "tmp:n", text: "新加的一拍", at: {after: first.id}, told: [], involves: [], patches: [], status: "active", by: {kind: "author"}, causedBy: [{change: first.id}]}}])));
            const person = [...world().data.entries.values()].find((entry) => entry.init.name === "星瑾")!;
            await written(service.editEntries({requestId: "after-edit", by: {kind: "author"}, what: "edit", title: "就地改", baseVersion: service.status().version, position: {kind: "chapter", chapter: "2", edge: "end"}, intent: "story", ops: [{op: "set", at: {entry: person.id, path: "entry.summary"}, value: "转换后改的"}]}));
            // 最后一条旧修订是“技能、物品栏、关系……”：照旧能还原。
            const last = world().revisions.find((revision) => revision.version === 28)!;
            await written(service.revert(last.id, true, {requestId: "after-revert", by: {kind: "author"}, title: "还原"}));
        });
        expect(await openState(root)).toBe("writable");
    });
});

describe("就地改（验收 2）", () => {
    test("没有讲述的剧情变化：各章末尾的值与旧版相同，补上了在哪一章写下", async () => {
        const {root, result} = await converted("in-place");
        await withWorld(root, async (_service, world) => {
            expect(await differences("in-place", world())).toEqual({});
            const money = (chapter: string) => {
                const read = world().line().engine.entry("e1", {kind: "chapter", chapter, edge: "end"}, "actual");
                return (read as EntryView).namespaces.panel!.fields.存款!.value;
            };
            expect([money("1"), money("2"), money("3"), money("4")]).toEqual([1009, 509, 489, 589]);
        });
        // 四笔就地改的，与前史里的一笔。
        expect(section(result, "told-edge")).toHaveLength(5);
    });
});

describe("兑现链与别的推断（验收 3）", () => {
    test("不按先后写成、写成又重写：前因与时间说法跟到此刻写成的那一拍", async () => {
        const {root} = await converted("rework");
        await withWorld(root, async (service, world) => {
            expect(Object.keys(await differences("rework", world())).filter((key) => !key.endsWith("appeared"))).toEqual(["main/1/planned e1 panel.存款"]);
            const changes = [...world().data.changes.values()].filter((change) => change.booked === true && change.line === undefined && change.text !== "与此同时，邻居关了灯");
            const rewritten = changes.find((change) => change.text === "她翻墙进去")!;
            const letter = changes.find((change) => change.text === "信箱里有一封信")!;
            expect(changes.map((change) => [change.text, change.status])).toEqual([["信箱里有一封信", "active"], ["她站在门口", "undone"], ["她翻墙进去", "active"]]);
            expect(letter.causedBy).toEqual([{change: rewritten.id}]);
            expect(letter.when).toMatchObject([{kind: "after", of: rewritten.id}]);
            // 历史也跟着：还原“第一章重写”以后，前因又是重写以前写成的那一拍。
            await written(service.revert(world().revisions.find((revision) => revision.title === "第一章重写")!.id, true, {requestId: "undo-rewrite", by: {kind: "author"}, title: "还原"}));
            expect(world().data.changes.get(letter.id)!.causedBy).toEqual([{change: changes.find((change) => change.text === "她站在门口")!.id}]);
        });
    });

    test("写过的章里还没兑现的计划：旧版下一章才算，现在本章就算，报告列出", async () => {
        const {root, result} = await converted("rework");
        await withWorld(root, async (_service, world) => {
            const found = await differences("rework", world());
            expect(found["main/1/planned e1 panel.存款"]).toEqual([996, 896]);
        });
        expect(section(result, "reading")).toEqual([expect.stringMatching(/「她买车票」（计划）：原来从第 2 章.*末尾起，现在从第 1 章.*末尾起$/u)]);
    });

    test("与前面某一章同时、就地写下的拍：它的设定变化照旧从自己那一章算进来，时间约束不变", async () => {
        const {root, result} = await converted("rework");
        await withWorld(root, async (_service, world) => {
            // 第 3 章末尾的值与旧版相同（存款 -8）：比对里没有列出它。
            expect(Object.keys(await differences("rework", world())).filter((key) => key.startsWith("main/3/") && !key.endsWith("appeared"))).toEqual([]);
            const changes = [...world().data.changes.values()];
            const light = changes.find((change) => change.text === "与此同时，邻居关了灯")!;
            const first = changes.find((change) => change.text === "她翻墙进去")!;
            expect(light.when).toMatchObject([{kind: "after", of: first.id, gap: {min: 0}}, {kind: "before", of: first.id, gap: {min: 0}}]);
            expect(light.told).toHaveLength(1);
        });
        expect(section(result, "time-split")).toHaveLength(1);
        // 只是写法换了，不和要核对的混在一起。
        expect(result.report.sections.find(({id}) => id === "time-split")!.review).toBe(false);
    });

    test("出场的章删了、未排章的出场：没有拍碰过的藏到最后一拍，碰过的从最早那一拍起出场，那些拍照样改得了", async () => {
        const {root, result} = await converted("rework");
        await withWorld(root, async (service, world) => {
            const idOf = (name: string) => [...world().data.entries.values()].find((entry) => entry.init.name === name)!.id;
            const appeared = (id: string) => ["1", "2", "3"].map((chapter) => (world().line().engine.entry(id, {kind: "chapter", chapter, edge: "end"}, "actual") as EntryView).appeared);
            expect(appeared(idOf("看门人"))).toEqual([false, false, true]);
            expect(appeared(idOf("幕后的人"))).toEqual([false, true, true]);
            const letter = [...world().data.changes.values()].find((change) => change.text === "信箱里有一封信")!;
            await written(service.publish(request(service, "改一句话", [{ref: {kind: "change", id: letter.id}, after: {...structuredClone(letter), text: "信箱里有两封信"}}])));
        });
        const items = section(result, "appears");
        expect(items).toHaveLength(2);
        for (const item of items) expect(item).toContain("旧版里一直算没出场");
    });

    test("前因在全书最后一章：第一章的拍挪到它之后，从最后一章起算，不从所有章里消失；报告写明", async () => {
        const {root, result} = await converted("reversed");
        await withWorld(root, async (service, world) => {
            // 旧版 999、997、997、997、993：第一章那一笔 1 现在从最后一章才算，总数不变。
            expect(money(world(), "阿宁", "actual")).toEqual([1000, 998, 998, 998, 993]);
            await written(rewrite(service, beat(world(), "她早就知道"), "她后来才知道"));
        });
        expect(section(result, "cause-moved")).toEqual([expect.stringMatching(/「她早就知道」 挪到 .*「有人告诉了她」 之后$/u)]);
        expect(section(result, "reading")).toEqual([expect.stringMatching(/「她早就知道」：原来从第 1 章.*末尾起，现在从第 5 章.*末尾起$/u)]);
    });

    test("合并、取代、拆分、撤销的兑现：留下该留的，引用改指，报告逐条列出", async () => {
        const {root, result} = await converted("chains");
        await withWorld(root, async (_service, world) => {
            const {data} = world();
            const by = (text: string): StoryChange => [...data.changes.values()].find((change) => change.text.startsWith(text))!;
            const labels = new Map([...data.records.values()].map((record) => [(record.data as {name: string}).name, record]));
            const labelsOf = (change: StoryChange): string[] => (change.marks ?? []).filter((mark) => mark.kind === "nbook.plot.labels").flatMap((mark) => mark.labels as string[]).map((id) => [...labels].find(([, record]) => record.id === id)![0]);

            // 计划并进写成的：留下写成的编号与补丁，带来时间、剧情线与伏笔节点；计划自己没有了。
            const home = by("阿宁站在旧宅门口");
            expect(home).toMatchObject({booked: true, text: "阿宁站在旧宅门口。", description: "阿宁站在旧宅门口。她没有敲门。"});
            expect(home.when).toHaveLength(1);
            expect(labelsOf(home)).toEqual(["归乡", "改名后"]);
            expect(home.told.find((telling) => telling.quote === "阿宁回到旧宅")?.marks).toEqual([expect.objectContaining({kind: "nbook.plot.node", role: "plant"})]);
            expect([...data.changes.values()].some((change) => change.text === "阿宁回到旧宅")).toBe(false);
            // 指着计划的改指写成的；指着被取代的计划的沿链走到底。
            const letter = by("信箱里有一封信");
            expect(by("她等消息").causedBy?.map((cause) => cause.change)).toEqual([letter.id, by("她读完信").id]);
            expect([...data.decisions.values()].map((decision) => decision.about[0])).toEqual([{kind: "change", id: by("她读完信").id}, {kind: "change", id: letter.id}]);
            // 两条都兑现同一个计划：并进先后更晚的那条。
            expect(by("她又折了一次").causedBy?.map((cause) => cause.change)).toEqual([by("她读完信").id]);
            // 兑现撤销了：计划照留，从它拆出来的转成设想。
            expect(by("她去警局")).toMatchObject({status: "active"});
            expect(by("她去警局").booked).toBeUndefined();
            expect(by("警察回访").certainty).toBe("idea");
            expect(by("她走进警局").status).toBe("undone");
            // 写成的没有能定位的正文：计划的细纲讲述带着节点整条移过来。
            expect(by("她在旅馆住下").told).toEqual([expect.objectContaining({source: "outline", chapter: "3", anchor: "旅馆", order: expect.any(Number)})]);
            // 剧情线：只有名字的变成标签；有简介的、被决策引用的另留条目；删除的是墓碑。
            expect([...labels.keys()].sort()).toEqual(["不要了", "归乡", "支线", "改名后", "旧案"].sort());
            expect(labels.get("不要了")?.deleted).toBe(true);
            expect([...data.entries.values()].filter((entry) => entry.type === "剧情线").map((entry) => entry.init.name)).toEqual(["旧案"]);
            // 因早于果；同时组里绕成的圈断开了一处。
            const order = (text: string): string => by(text).at!;
            expect(order("她想起那通电话") < order("她早就接到过电话") && order("她早就接到过电话") < order("邻居也接到过")).toBe(true);
            expect(by("钟敲了一下").causedBy).toBeUndefined();
            // 没有先后的：未排章的计划、所在的章已经删除的。
            expect([by("也许她会离开").at, by("第五章的安排").at]).toEqual([undefined, undefined]);
            // 文字：第一句作一句话，引号里的句号不算；太长的截断、原文留在描述里。
            expect(by("她说").text).toBe("她说：“别走！留下来。”然后关上门。");
            const long = by("她沿着河走了很久");
            expect([long.text.length, long.text.endsWith("…"), long.description!.endsWith("直到天亮")]).toEqual([200, true, true]);
            // 核对点照挂在原来那一拍上；章已删除又没挂靠的去掉。
            expect([...data.checks.values()].map((check) => [check.id, check.place.kind === "initial" ? "initial" : `${check.place.kind} ${check.place.change}`])).toEqual([["k1", `after ${home.id}`], ["k2", `after ${by("她读完信").id}`], ["k3", "initial"], ["k5", `after ${letter.id}`]]);
            // k5 挂在并掉的计划前面：挂靠跟到写成的那一拍，位置照旧。
            expect(data.checks.get("k5")?.anchor).toEqual({change: by("她读完信").id, side: "before"});
            expect(await differences("chains", world())).toEqual({});
        });
        expect(Object.fromEntries(["merged", "replaced", "not-merged", "idea", "cause-moved", "cause-dropped", "text-cut", "text-empty", "labels", "chapter-gone", "check-dropped", "appears"].map((id) => [id, section(result, id).length]))).toEqual({merged: 5, replaced: 1, "not-merged": 1, idea: 1, "cause-moved": 2, "cause-dropped": 1, "text-cut": 1, "text-empty": 1, labels: 5, "chapter-gone": 1, "check-dropped": 1, appears: 1});
        const report = await readFile(join(root, result.directory, "report.md"), "utf8");
        expect(report).toContain("“阿宁” panel.存款 add -50");
    });

    test("改动记录照留：条数、标题、时间、写入者与请求号都不变，兑现的那次修订里计划并掉", async () => {
        const root = await placeSample(tmp, "chains");
        const lines = (text: string) => text.trimEnd().split("\n").map((line) => JSON.parse(line) as Record<string, unknown>);
        const before = lines(await readFile(join(logDir(root), "000001.jsonl"), "utf8"));
        await convertWorld(root);
        const after = lines(await readFile(join(logDir(root), "000001.jsonl"), "utf8"));
        const kept = ["id", "version", "requestId", "requestDigest", "time", "by", "what", "title", "why", "baseVersion", "reverts", "idMap"];
        const pick = (line: Record<string, unknown>) => Object.fromEntries(kept.map((key) => [key, line[key]]));
        expect(after.map(pick)).toEqual(before.map(pick));
        expect(new Set(after.map((line) => line.format))).toEqual(new Set([3]));
        const fulfilled = after.find((line) => line.title === "第一章写成") as {ops: {kind: string; ref?: {id: string}; before?: {text?: string}}[]};
        expect(fulfilled.ops.filter((op) => op.kind === "delete").map((op) => op.before?.text)).toEqual(["阿宁回到旧宅"]);
    });
});

/** 各章末尾一个条目的存款。 */
const money = (world: World, name: string, mode: "actual" | "planned", line = "main"): unknown[] => {
    const id = [...world.data.entries.values()].find((entry) => entry.init.name === name)!.id;
    return world.options.order.ids.map((chapter) => (world.line(line)!.engine.entry(id, {kind: "chapter", chapter, edge: "end", line}, mode) as EntryView).namespaces.panel!.fields.存款!.value);
};
const beat = (world: World, text: string): StoryChange => [...world.data.changes.values()].find((change) => change.text === text)!;
const revisionOf = (world: World, title: string): string => world.revisions.find((revision) => revision.title === title)!.id;
const rewrite = (service: WorldService, change: StoryChange, text: string) => service.publish(request(service, "改一句话", [{ref: {kind: "change", id: change.id}, after: {...structuredClone(change), text}}]));

describe("少见的写法（验收 8）", () => {
    test("兑现所在的章删了：旧版不算兑现，计划照留、拆出的剩余转成设想，报告说明", async () => {
        const {root, result} = await converted("corners");
        await withWorld(root, (_service, world) => {
            expect(beat(world(), "先存了二十").at).toBeUndefined();
            expect(beat(world(), "再存三十").certainty).toBe("idea");
            expect(money(world(), "邻居", "planned")).toEqual([100, 150, 150, 150]);
        });
        expect(section(result, "not-merged")).toEqual([expect.stringContaining("「先存了二十」 兑现 ")]);
    });

    test("核对点挂靠的拍撤销了：退回原来的位置核对；位置所在的章删了而挂靠还在：照留，指着它的依据也照留", async () => {
        const {root, result} = await converted("corners");
        await withWorld(root, (_service, world) => {
            const [undone, gone] = [130, 160].map((value) => [...world().data.checks.values()].find((check) => check.value === value)!) as [never, never] as [{place: unknown; at: {entry: string; path: string}}, {id: string; place: unknown}];
            expect(undone.place).toEqual({kind: "after", change: beat(world(), "老周的第2笔").id});
            // 第一笔 10 撤掉了：到原来的位置算出 120，与应当的 130 不符，嫌疑里有第二笔。
            expect(world().line()!.engine.pending({kind: "chapter", chapter: "4", edge: "end"}, "actual")).toContainEqual(expect.objectContaining({kind: "check-mismatch", computed: 120}));
            expect(beat(world(), "老周的第3笔").patches[0]!.basis).toEqual({kind: "derived", check: gone.id});
        });
        expect(section(result, "basis-dropped")).toEqual([]);
        expect(section(result, "check-dropped")).toEqual([]);
    });

    test("没带过来的逐项写明：叙述不能带时间，指着自己的时间，同一个人的参与方式不同", async () => {
        const {root, result} = await converted("corners");
        const merged = section(result, "merged").join("\n");
        expect(merged).toMatch(/「想起旧事」.*没有带过来：时间（“那一年”；叙述不能带时间说法）/u);
        expect(merged).toMatch(/「去旧宅」.*没有带过来：时间（“第二天”；说的就是写成的这一拍）、参与者 “小苏”（present）/u);
        await withWorld(root, async (service, world) => {
            expect(beat(world(), "那一年的事").when).toBeUndefined();
            await written(rewrite(service, beat(world(), "那一年的事"), "那一年"));
        });
    });

    test("别的程序多写的同名字段不当成新版的意思；已撤销的旧稿指着不存在的拍也能转换", async () => {
        const {root, result} = await converted("corners");
        await withWorld(root, (_service, world) => {
            expect(beat(world(), "小苏的计划")).not.toHaveProperty("booked");
            expect(beat(world(), "小苏的计划")).not.toHaveProperty("description");
            expect(money(world(), "小苏", "actual")).toEqual([100, 100, 100, 120]);
        });
        expect(section(result, "reserved-fields")).toEqual([expect.stringContaining("booked = true；description = 42；told[0].order = 0")]);
        expect(section(result, "dangling")).toEqual([expect.stringContaining("c999")]);
    });

    test("计划自己引着正文：并进写成的拍时原句与伏笔节点都在原来那一处，报告写明", async () => {
        const {root, result} = await converted("corners");
        await withWorld(root, (_service, world) => {
            const told = beat(world(), "她收起那封信").told;
            expect(told.map((telling) => [telling.quote, telling.marks?.length ?? 0])).toEqual([["她把信折好", 0], ["找到一封信", 1]]);
            expect(told[0]!.order!).toBeGreaterThan(told[1]!.order!);
        });
        expect(section(result, "merged").join("\n")).toMatch(/「信里夹着钥匙」.*正文讲述“找到一封信”/u);
    });

    test("剧情线上配好了还没填的模块：条目留着，字段声明一样不少", async () => {
        const {root} = await converted("corners");
        await withWorld(root, (_service, world) => {
            expect([...world().data.entries.values()].find((entry) => entry.init.name === "调查")?.init.data.panel?.declared).toEqual([{id: "预算", label: "拍摄预算", kind: "number", unit: "两", min: 0}]);
        });
    });

    test("还原去掉过的原句：它回到正文里的先后，别的拍照样从原来那一章算起", async () => {
        const {root} = await converted("corners");
        await withWorld(root, async (service, world) => {
            expect(money(world(), "小满", "actual")).toEqual([130, 130, 130, 130]);
            await written(service.revert(revisionOf(world(), "去掉第一笔的原句"), true, {requestId: "revert-quote", by: {kind: "author"}, title: "还原"}));
            expect(beat(world(), "小满捡到十文").told.map((telling) => telling.quote)).toEqual(["回到旧宅"]);
            expect(money(world(), "小满", "actual")).toEqual([130, 130, 130, 130]);
        });
    });

    test("自装插件的标注指着并掉的计划：载荷与引用一起改指写成的那一拍", async () => {
        const {root} = await converted("corners");
        await withWorld(root, (_service, world) => {
            const back = beat(world(), "她回来了").id;
            expect(beat(world(), "桌上的字条").marks).toEqual([{kind: "test.reader.signal", version: 1, leadsTo: back}]);
        });
    });

    test("还原转换过来的旧修订：拆分跟着兑现一起还原，剧情线的简介回得来，补写的拍没了也不留悬空的点", async () => {
        const {root} = await converted("corners");
        await withWorld(root, async (service, world) => {
            const revert = (title: string) => written(service.revert(revisionOf(world(), title), true, {requestId: `revert-${title}`, by: {kind: "author"}, title: "还原"}));
            expect(money(world(), "小苏", "planned").at(-1)).toBe(157);
            await revert("小苏先存二十");
            // 只剩原来的计划 50 与另一条计划 7。
            expect(money(world(), "小苏", "planned").at(-1)).toBe(157);
            expect(beat(world(), "小苏再存三十")).toBeUndefined();
            await revert("删掉简介");
            expect([...world().data.entries.values()].find((entry) => entry.init.name === "寻亲")?.init.summary).toBe("失散多年的姐姐回来认亲");
            await revert("补写第一章");
            const pending = world().line()!.engine.pending({kind: "chapter", chapter: "4", edge: "end"}, "actual");
            expect(typeof pending === "string" ? pending : pending.filter((item) => item.kind === "point-lost")).toEqual([]);
        });
    });

    test("换成标签的条目号不再发给别的条目，关掉重开以后也一样", async () => {
        const {root} = await converted("corners");
        const taken = new Set((await logBytes(root).then((files) => Object.values(files).join(""))).match(/"e\d+"/gu)!.map((id) => id.slice(1, -1)));
        await withWorld(root, async (service) => {
            const reply = await service.publish(request(service, "新人物", [{ref: {kind: "entry", id: "tmp:n"}, after: {id: "tmp:n", type: "人物", parent: null, folder: "", order: 1, init: {name: "新人物", aliases: [], summary: "", text: [], data: {}}}}]));
            if (!reply.ok) throw new Error(JSON.stringify(reply.failure));
            expect(taken.has(reply.ids["tmp:n"]!)).toBe(false);
        });
    });

    test("每一次修订之后，出场与核对点指着的拍都已经写下", async () => {
        for (const name of ["corners", "chains", "rework", "xingxia", "reversed", "undo", "together"] as const) {
            const {root} = await converted(name);
            await withWorld(root, (_service, world) => {
                const changes = new Set<string>();
                const points = new Map<string, string>();
                for (const revision of world().revisions) {
                    for (const op of revision.ops) {
                        if (op.kind === "chapters") continue;
                        if (op.ref.kind === "change") op.kind === "delete" ? changes.delete(op.ref.id) : changes.add(op.ref.id);
                        const key = `${op.ref.kind}:${op.ref.id}`;
                        const note = (point: unknown) => points.set(key, (point as {change?: string} | undefined)?.change ?? "");
                        if (op.kind === "create") note((op.after as {appears?: unknown; place?: unknown}).appears ?? (op.after as {place?: unknown}).place);
                        if (op.kind === "modify") for (const field of op.fields) if (/^(?:appears|place)/u.test(field.path)) field.path.endsWith(".change") ? points.set(key, String(field.after)) : typeof field.after === "object" ? note(field.after) : undefined;
                        if (op.kind === "delete") points.delete(key);
                    }
                    expect([name, revision.title, [...points].filter(([, change]) => change !== "" && !changes.has(change))]).toEqual([name, revision.title, []]);
                }
            });
        }
    });

    test("以后撤销拍时与旧版不同的两处：报告总写着，有这样的拍就列出受影响的章", async () => {
        const {result} = await converted("undo");
        expect(section(result, "undo-early")).toEqual([expect.stringMatching(/「她还了二十」：第 1 章.*到第 2 章.*的末尾$/u)]);
        expect(section(result, "undo-split")).toEqual([]);
        expect(result.text).toContain("## 以后撤销拍时，与旧版不同的两处");
        expect(result.text).toContain("这部作品里有 1 处：");
        expect(result.text).toContain("这部作品现在没有这样的。");
        expect(section((await converted("lineage")).result, "undo-split")).toEqual([expect.stringMatching(/撤销 .*「主线做成了一半」 以后，.*「剩下的一半」仍从第 1 章/u)]);
    });

    test("核对点的位置只在它最后要指的那一拍写下时才换，中间别的拍来去不改它", async () => {
        for (const [name, titles] of [["corners", ["写第一章以前先核对", "写成另一处"]], ["undo", ["先核对第四章", "核对的数写错了", "拆出剩下的"]]] as const) {
            const {root} = await converted(name);
            await withWorld(root, (_service, world) => {
                const check = world().revisions.find((revision) => revision.title === titles[0])!.ops[0] as {readonly ref: {readonly id: string}};
                const touched = world().revisions.filter((revision) => revision.ops.some((op) => op.kind !== "chapters" && op.ref.kind === "check" && op.ref.id === check.ref.id));
                expect(touched.map((revision) => revision.title)).toEqual([...titles]);
                // 作者那次只改了数，改动记录里位置没有跟着变。
                for (const revision of touched.filter(({title}) => title === "核对的数写错了")) expect(revision.ops.flatMap((op) => (op.kind === "modify" ? op.fields.map((field) => field.path.split(".")[0]) : []))).not.toContain("place");
            });
        }
    });

    test("旧版改得动的拍，转换后一句话照样改得动", async () => {
        for (const name of ["xingxia", "in-place", "chains", "forks", "rework", "corners", "lineage", "reversed", "undo", "together"] as const) {
            const {root, result} = await converted(name);
            const kept = new Set(result.report.sections.find((item) => item.id === "cause-kept")?.items.flatMap((item) => item.ids));
            await withWorld(root, async (service, world) => {
                for (const change of [...world().data.changes.values()]) {
                    // 这一条的依据在旧版也已经对不上：核对点 160，撤掉第一笔以后它前面是 120。
                    if (kept.has(change.id) || change.text === "老周的第3笔") continue;
                    const reply = await rewrite(service, change, "改过的一句话");
                    expect([name, change.text, reply.ok ? "" : JSON.stringify(reply.failure)]).toEqual([name, change.text, ""]);
                }
            });
        }
    }, 60_000);
});

describe("转换以后再撤销、还原（验收 13）", () => {
    const revert = (service: WorldService, world: World, title: string, withDependents: boolean) => service.revert(revisionOf(world, title), withDependents, {requestId: `revert-${title}`, by: {kind: "author"}, title: "还原"});

    test("撤销同一章里最后的一拍：只少它自己那一笔，别的拍照样从原来那一章算起；补上的讲述认得出", async () => {
        const {root, result} = await converted("undo");
        await withWorld(root, async (service, world) => {
            expect(money(world(), "阿宁", "actual")).toEqual([100, 100, 79, 79]);
            const last = beat(world(), "她又花了一文");
            await written(service.publish(request(service, "撤销", [{ref: {kind: "change", id: last.id}, after: {...structuredClone(last), status: "undone", undoneReason: "记错了"}}])));
            expect(money(world(), "阿宁", "actual")).toEqual([100, 100, 80, 80]);
            expect(beat(world(), "她还了二十").told).toEqual([expect.objectContaining({source: "chapter", chapter: "1"}), expect.objectContaining({source: "note", chapter: "3", edge: "end", quote: expect.stringContaining("从旧版转换时补上")})]);
        });
        expect(section(result, "told-edge").join("\n")).toContain("「她还了二十」");
    });

    test("讲在本章、后面却接着倒叙的，与写成“同时”、中间隔着别的拍的：撤销后面的拍，它们照样从原来那一章算起", async () => {
        const {root} = await converted("together");
        await withWorld(root, async (service, world) => {
            const undone = async (text: string) => {
                const change = beat(world(), text);
                await written(service.publish(request(service, "撤销", [{ref: {kind: "change", id: change.id}, after: {...structuredClone(change), status: "undone", undoneReason: "不要了"}}])));
            };
            const all = () => ["阿宁", "邻居", "小满"].map((name) => money(world(), name, "actual"));
            expect(all()).toEqual([[100, 79, 79, 79, 79], [100, 108, 108, 108, 108], [100, 104, 104, 104, 104]]);
            await undone("她又花了一文");
            expect(all()).toEqual([[100, 80, 80, 80, 80], [100, 108, 108, 108, 108], [100, 104, 104, 104, 104]]);
            await undone("小满那时存了四文");
            await undone("邻居那时存了八文");
            expect(money(world(), "阿宁", "actual")).toEqual([100, 80, 80, 80, 80]);
        });
    });

    test("还原去掉过的原句：它回到正文里的先后，后面那一拍不被挤掉", async () => {
        const {root} = await converted("undo");
        await withWorld(root, async (service, world) => {
            await written(revert(service, world(), "去掉第一笔的原句", true));
            expect(money(world(), "小满", "actual")).toEqual([100, 130, 130, 130]);
            // 正文里三句的先后就是这三拍的号，一个不重。
            const orders = ["她收到信", "小满捡到十文", "小满又捡到二十文"].map((text) => beat(world(), text).told.find((telling) => telling.source === "chapter")!.order!);
            expect(orders[0]).toBeLessThan(orders[1]!);
            expect(orders[1]).toBeLessThan(orders[2]!);
        });
    });

    test("两条先后兑现同一个计划：还原第一条要连第二条一起，计划回来以后不与它重复算", async () => {
        const {root} = await converted("undo");
        await withWorld(root, async (service, world) => {
            const alone = await revert(service, world(), "邻居第一次存", false);
            expect(alone.ok === false && alone.failure.code).toBe("has-dependents");
            await written(revert(service, world(), "邻居第一次存", true));
            expect(money(world(), "邻居", "planned")).toEqual([100, 120, 120, 120]);
        });
    });

    test("计划兑现过两次、又由先后更早的那次拆出剩余：还原那次兑现，拆出来的一起还原", async () => {
        const {root} = await converted("undo");
        await withWorld(root, async (service, world) => {
            await written(revert(service, world(), "补写前面一趟", true));
            expect(beat(world(), "锁上旧宅的门")).toBeDefined();
            expect(beat(world(), "先搬走了书")).toBeUndefined();
            expect(beat(world(), "还差一张桌子")).toBeUndefined();
        });
    });

    test("计划在前、写成在后：报告写明中间那几章按计划读时不再算它", async () => {
        const {root, result} = await converted("undo");
        const old = await oldReadings("undo");
        expect(["1", "2", "3", "4"].map((chapter) => (old.ends[`main/${chapter}/planned`]!.e4 as OldView | undefined)?.fields["panel.存款"] ?? 100)).toEqual([100, 100, 120, 120]);
        await withWorld(root, (_service, world) => expect(money(world(), "老周", "planned")).toEqual([100, 100, 100, 120]));
        expect(section(result, "merged").join("\n")).toMatch(/「老周存二十」 并进 .*按计划读时，原来从第 3 章.*末尾起就算它打算的设定变化，现在到第 4 章.*写成了才算/u);
    });

    test("回溯带过去一笔的那一章，旧版算写过了：线上的计划推到下一章才算，报告写明", async () => {
        const {result} = await converted("undo");
        const old = await oldReadings("undo");
        const line = old.lines.at(-1)!;
        // 旧读数只记与开局不同的：第三章末尾还没算这条计划，第四章才加上五文。
        expect(old.ends[`${line}/3/planned`]!.e4).toBeUndefined();
        expect((old.ends[`${line}/4/planned`]!.e4 as OldView).fields["panel.存款"]).toBe(105);
        expect(section(result, "reading").join("\n")).toMatch(/「回溯线上的计划」（计划）：原来从第 4 章.*末尾起，现在从第 3 章.*末尾起/u);
    });

    test("结束点原来的章删了、计划又提前写成：线上后面的拍照样在线里，报告写明换了结束点", async () => {
        const {root, result} = await converted("undo");
        await withWorld(root, (_service, world) => expect(beat(world(), "岔开").fork!.endAt).toBe(beat(world(), "支线第四章").id));
        expect(section(result, "line-end")).toHaveLength(1);
    });
});

describe("分叉（验收 4）", () => {
    test("支线的支线：看不到的计划、起算的章、跨线取代各按自己那条线写进报告", async () => {
        const {root, result} = await converted("lineage");
        expect(section(result, "child-line")).toEqual([
            expect.stringMatching(/“子线”：c\d+「主线第四章的计划」、c\d+「切口以前的计划」（并进了 c\d+「主线做成了一半」）$/u),
            expect.stringMatching(/“停下的线”：c\d+「主线第四章的计划」、c\d+「切口以前的计划」（并进了 c\d+「主线做成了一半」）$/u),
            expect.stringMatching(/“孙线”：c\d+「主线第四章的计划」、c\d+「切口以前的计划」（并进了 c\d+「主线做成了一半」）、c\d+「子线第三章的计划」、c\d+「子线的新计划」$/u),
        ]);
        // 主线第三章写过，子线没有：子线的计划在旧版照第三章算；子线第四章自己写过，才推到第五章。拆出“剩下的一半”的那次兑现在切口之后，
        // 旧版支线上不算它。
        expect(section(result, "reading")).toEqual([
            expect.stringMatching(/“子线”：.*「剩下的一半」（计划）：原来在这条线上不算，现在从第 1 章.*末尾起$/u),
            expect.stringMatching(/“子线”：.*「子线第三章的计划」（计划）：原来从第 4 章.*末尾起，现在从第 2 章.*末尾起$/u),
            expect.stringMatching(/“子线”：.*「子线的新计划」（计划）：原来从第 5 章.*末尾起，现在从第 4 章.*末尾起$/u),
            expect.stringMatching(/“停下的线”：.*「剩下的一半」（计划）：原来在这条线上不算，现在从第 1 章.*末尾起$/u),
        ]);
        expect(section(result, "not-merged")).toEqual([expect.stringMatching(/「子线的新计划」 取代 .*「主线的旧计划」.*按计划读.*“子线”、.*“孙线”时/u)]);
        await withWorld(root, async (_service, world) => {
            const line = (name: string) => [...world().data.changes.values()].find((change) => change.fork?.name === name)!.fork!;
            // 结束点原来的计划由更早的一条取代：不截断线上已经写成的。
            expect(line("停下的线").endAt).toBe(beat(world(), "停下以前的事").id);
            // 只在子线上露面的人：主线上不从头露出来。
            expect((world().line()!.engine.entry("e2", {kind: "chapter", chapter: "1", edge: "end"}, "actual") as EntryView).appeared).toBe(false);
        });
    });

    test("分支、回溯与计划线都能建，读数与旧版只差新版的继承与带过去的规则", async () => {
        const {root, result} = await converted("forks");
        await withWorld(root, async (_service, world) => {
            const lines = [...world().data.changes.values()].flatMap((change) => (change.fork === undefined ? [] : [[change.fork.name, change.fork.line] as const]));
            for (const [, line] of lines) expect(world().line(line)).toBeDefined();
            const [branch, rollback, planned] = ["没有回头", "重来一次", "另一条路"].map((name) => lines.find(([found]) => found === name)![1]) as [string, string, string];
            const found = await differences("forks", world());
            // 带过去的值从切口讲到的下一章起可见；子线不再带着父线切口之后的计划（-8）；只有计划的线现在在两种模式下都在。
            expect(Object.fromEntries(Object.entries(found).filter(([key]) => !key.startsWith(`${planned}/`) || key.includes("planned")))).toEqual({
                [`${rollback}/1/actual e1 panel.存款`]: [993, 999],
                [`${rollback}/1/planned e1 panel.存款`]: [993, 999],
                [`${rollback}/4/planned e1 panel.存款`]: [857, 865],
                [`${rollback}/5/planned e1 panel.存款`]: [857, 865],
                [`${planned}/3/planned e1 panel.存款`]: [985, 993],
                [`${planned}/4/planned e1 panel.存款`]: [729, 737],
                [`${planned}/5/planned e1 panel.存款`]: [729, 737],
            });
            expect(Object.keys(found).some((key) => key.startsWith(`${branch}/`))).toBe(false);
            // 分支的结束点原来指着一条计划、火车那条计划并进了写成的。
            const fork = [...world().data.changes.values()].find((change) => change.fork?.line === branch)!;
            expect(changeLine(world().data.changes.get(fork.fork!.endAt!)!)).toBe(branch);
            expect([...world().data.changes.values()].filter((change) => change.text === "她上了火车")).toEqual([]);
        });
        expect(section(result, "child-line").join()).toContain("主线的安排");
        // 读数变了的那一章，报告说得出。
        expect(section(result, "reading")).toContainEqual(expect.stringMatching(/“重来一次”：从原来的线上带过来的值（.*「阿宁」 的 panel\.存款）：原来从第 1 章.*末尾起，现在从第 2 章.*末尾起/u));
        expect(section(result, "not-merged")).toEqual([expect.stringContaining("不在同一条世界线上")]);
    });
});

describe("转换以后还原不了的改动记录（验收 10）", () => {
    /** 旧版收得下的一批计划，接在样本的日志后面。 */
    async function withPlans(batches: readonly {readonly title: string; readonly ops: readonly unknown[]; readonly more?: Readonly<Record<string, unknown>>}[]): Promise<string> {
        const root = await placeSample(tmp, "reversed");
        const path = join(logDir(root), "000001.jsonl");
        const last = JSON.parse((await readFile(path, "utf8")).trimEnd().split("\n").at(-1)!) as {version: number};
        await appendFile(path, batches.map(({title, ops, more}, index) => `${JSON.stringify({...last, id: `r${String(last.version + index + 1)}`, version: last.version + index + 1, baseVersion: last.version + index, requestId: `batch-${String(index)}`, title, ops, refs: undefined, idMap: undefined, ...more})}\n`).join(""));
        return root;
    }
    const create = (id: string, kind: "plan" | "written", text: string, links: readonly unknown[] = []) => ({ref: {kind: "change", id}, kind: "create", after: {id, kind, text, at: {kind: "chapter", chapter: "3", key: Number(id.slice(1))}, told: [], involves: [], lines: [], links, patches: [], status: "active", by: {kind: "author"}}});

    const cases: readonly {readonly name: string; readonly reason: RegExp; readonly place: () => Promise<string>}[] = [
        {name: "一次写了 2001 条计划", reason: /2001 个对象，上限 2000/u, place: () => withPlans([{title: "太大的一次", ops: Array.from({length: 2001}, (_, index) => create(`c${String(index + 101)}`, "plan", `第 ${String(index)} 条`))}])},
        {name: "一次兑现了六条很长的计划，并进来以后一行超过 4 MiB", reason: /字节，上限 4194304/u, place: () => withPlans([
            ...Array.from({length: 6}, (_, index) => ({title: `长计划 ${String(index)}`, ops: [create(`c${String(index + 101)}`, "plan", "长".repeat(240_000))]})),
            {title: "太大的一次", ops: [create("c200", "written", "都写成了", Array.from({length: 6}, (_, index) => ({kind: "fulfills", plan: `c${String(index + 101)}`})))]},
        ])},
    ];
    test("那一次已经在旧版里还原掉了：不再拦，报告里仍列出", async () => {
        const plans = Array.from({length: 2001}, (_, index) => create(`c${String(index + 101)}`, "plan", `第 ${String(index)} 条`));
        const root = await withPlans([{title: "太大的一次", ops: plans}, {title: "还原", ops: plans.map(({ref, after}) => ({ref, kind: "delete", before: after})), more: {what: "revert", reverts: ["r7"]}}]);
        const result = await convertWorld(root);
        expect(result.state === "converted" && section(result, "not-revertable")).toHaveLength(2);
    });

    for (const item of cases) test(`${item.name}：转换以前先停下来列出它，日志不动；作者接受了才转换，别的改动照样能还原`, async () => {
        const root = await item.place();
        const before = await logBytes(root);
        const stopped = await failure(convertWorld(root));
        expect(stopped.code).toBe("confirmation-required");
        expect(stopped.fields.unrevertable).toEqual([{revision: expect.stringMatching(/^r\d+$/u), title: "太大的一次", reason: expect.stringMatching(item.reason)}]);
        expect(stopped.message).toContain("太大的一次");
        expect(await logBytes(root)).toEqual(before);
        expect(await readdir(join(root, ".nbook", "world"))).toEqual(["log"]);

        const preview = await convertWorld(root, {dryRun: true});
        expect(preview.state === "dry-run" && section(preview, "not-revertable")).toHaveLength(1);

        const result = await convertWorld(root, {acceptUnrevertable: true});
        if (result.state !== "converted") throw new Error(result.state);
        await withWorld(root, async (service, world) => {
            expect(service.status().state).toBe("writable");
            const refused = await service.revert(revisionOf(world(), "太大的一次"), true, {requestId: "revert-large", by: {kind: "author"}, title: "还原"});
            expect(refused.ok === false && refused.failure.code).toBe("too-large");
            await written(service.revert(revisionOf(world(), "第二章"), true, {requestId: "revert-small", by: {kind: "author"}, title: "还原"}));
        });
    }, 60_000);
});

describe("重复运行与残缺的日志（验收 5）", () => {
    test("再运行一次什么也不改", async () => {
        const {root} = await converted("chains");
        const bytes = await logBytes(root);
        expect(await convertWorld(root)).toEqual({state: "nothing-to-do", recovered: false, log: "current"});
        expect(await logBytes(root)).toEqual(bytes);
        expect(await readdir(join(root, ".nbook", "world", "conversions"))).toHaveLength(1);
    });

    test("最后一行写了一半：其余照转，半行留在备份里，报告写明", async () => {
        const root = await placeSample(tmp, "chains");
        const half = "{\"format\":2,\"id\":\"r99\",\"ver";
        await appendFile(join(logDir(root), "000001.jsonl"), half);
        const result = await convertWorld(root);
        if (result.state !== "converted") throw new Error(result.state);
        expect(section(result, "torn-tail")).toEqual([expect.stringContaining(String(half.length))]);
        expect((await readFile(join(root, result.directory, "log", "000001.jsonl"), "utf8")).endsWith(half)).toBe(true);
        expect(await withWorld(root, (service) => [service.status().state, service.status().version])).toEqual(["writable", 21]);
    });

    test("末段只有半行、换到一半停下：再运行先把半行放回去，备份与报告里都有它", async () => {
        const root = await segmented();
        const half = "{\"format\":2,\"id\":\"r99";
        await writeFile(join(logDir(root), "000022.jsonl"), half);
        const before = await logBytes(root);
        let touched = 0;
        // 末段去掉以后、第二次动日志时磁盘坏了，当场还原也写不进去。
        const guard = (path: string) => path.startsWith(logDir(root)) && (touched += 1) > 1;
        const files: ConvertFiles = {...diskFiles, rename: (from, to) => (guard(to) ? Promise.reject(new Error("EIO")) : diskFiles.rename(from, to)), remove: (path) => (guard(path) ? Promise.reject(new Error("EIO")) : diskFiles.remove(path))};
        expect((await failure(convertWorld(root, {files}))).code).toBe("restore-failed");
        expect(await logBytes(root)).not.toEqual(before);
        await convertWorld(root, {dryRun: true});
        expect(await logBytes(root)).toEqual(before);
        const result = await convertWorld(root);
        if (result.state !== "converted") throw new Error(result.state);
        expect(section(result, "torn-tail")).toEqual([expect.stringContaining(String(half.length))]);
        expect(await readFile(join(root, result.directory, "log", "000022.jsonl"), "utf8")).toBe(half);
        expect(Object.keys(await logBytes(root))).toEqual(["000001.jsonl", "000009.jsonl", "000016.jsonl"]);
        expect(await openState(root)).toBe("writable");
    });

    test("旧版应用还开着：末段的长短一定变了，它下一次写入时看得出日志被换过", async () => {
        const root = await placeSample(tmp, "in-place");
        const path = join(logDir(root), "000001.jsonl");
        // 只有设定、没有剧情的修订换算以后只差一个格式号，不处理就与原来一样长。
        const first = (await readFile(path, "utf8")).split("\n")[0]!;
        await writeFile(path, `${first}\n`);
        const before = (await stat(path)).size;
        const result = await convertWorld(root);
        expect(result.state).toBe("converted");
        expect((await stat(path)).size).not.toBe(before);
        expect(await withWorld(root, (service) => [service.status().state, service.status().version])).toEqual(["writable", 1]);
    });

    test("旧版应用停在前面某一行：换上的段也不与旧段任何一行的末尾一样长", async () => {
        const ends = (text: string): number[] => [...text].flatMap((character, index) => (character === "\n" ? [index + 1] : []));
        const plain = await placeSample(tmp, "in-place");
        await convertWorld(plain);
        const length = (await logBytes(plain))["000001.jsonl"]!.length;
        const root = await placeSample(tmp, "in-place");
        const path = join(logDir(root), "000001.jsonl");
        const old = await readFile(path, "latin1");
        // 往第一行里添空格不改变转换结果，正好把倒数第二行的末尾推到换算以后的长度。
        const before = ends(old).at(-2)!;
        expect(length).toBeGreaterThan(before);
        await writeFile(path, old.replace("}\n", `${" ".repeat(length - before)}}\n`), "latin1");
        const taken = ends(await readFile(path, "latin1"));
        expect(taken).toContain(length);
        expect((await convertWorld(root)).state).toBe("converted");
        expect(taken).not.toContain((await logBytes(root))["000001.jsonl"]!.length);
        expect(await openState(root)).toBe("writable");
    });

    test("以前的备份、作者自己起的相近名字都不动：同一时刻再转换另起一个目录", async () => {
        const root = await placeSample(tmp, "in-place");
        const now = () => new Date("2026-12-20T03:00:00.000Z");
        const world = join(root, ".nbook", "world");
        await mkdir(join(world, "conversions", "2026-12-20T03-00-00-000Z", "log"), {recursive: true});
        await writeFile(join(world, "conversions", "2026-12-20T03-00-00-000Z", "log", "000001.jsonl"), "以前的备份");
        await mkdir(join(world, "converting-notes"), {recursive: true});
        await writeFile(join(world, "converting-notes", "notes.txt"), "笔记");
        const result = await convertWorld(root, {now});
        if (result.state !== "converted") throw new Error(result.state);
        await convertWorld(root, {now});
        expect((await readdir(join(world, "conversions"))).sort()).toEqual(["2026-12-20T03-00-00-000Z", "2026-12-20T03-00-00-000Z-2"]);
        expect(await readFile(join(world, "conversions", "2026-12-20T03-00-00-000Z", "log", "000001.jsonl"), "utf8")).toBe("以前的备份");
        expect(await readFile(join(world, "converting-notes", "notes.txt"), "utf8")).toBe("笔记");
    });

    test("分了几段的日志：段名与每段从哪个版本起都不变", async () => {
        const root = await placeSample(tmp, "xingxia");
        const lines = (await readFile(join(logDir(root), "000001.jsonl"), "utf8")).trimEnd().split("\n");
        await writeFile(join(logDir(root), "000001.jsonl"), `${lines.slice(0, 10).join("\n")}\n`);
        await writeFile(join(logDir(root), "000011.jsonl"), `${lines.slice(10, 20).join("\n")}\n`);
        await writeFile(join(logDir(root), "000021.jsonl"), `${lines.slice(20).join("\n")}\n`);
        await convertWorld(root);
        expect(await readdir(logDir(root)).then((names) => names.sort())).toEqual(["000001.jsonl", "000011.jsonl", "000021.jsonl"]);
        await withWorld(root, async (service, world) => {
            expect([service.status().state, service.status().version]).toEqual(["writable", 28]);
            expect(await differences("xingxia", world())).toEqual({});
        });
    });

    test("没有世界日志的作品：不写任何文件", async () => {
        const root = join(tmp, "empty");
        await mkdir(root, {recursive: true});
        expect(await convertWorld(root)).toEqual({state: "nothing-to-do", recovered: false, log: "empty"});
        expect(await readdir(root)).toEqual([]);
    });

    test("试运行：报告照给，作品里什么都不多", async () => {
        const root = await placeSample(tmp, "chains");
        const bytes = await logBytes(root);
        const result = await convertWorld(root, {dryRun: true});
        if (result.state !== "dry-run") throw new Error(result.state);
        expect(section(result, "merged")).toHaveLength(5);
        expect(await logBytes(root)).toEqual(bytes);
        expect(await readdir(join(root, ".nbook", "world"))).toEqual(["log"]);
        expect((await readdir(join(root, ".nbook"))).sort()).toEqual(["project.json", "world"]);
    });
});

describe("不能转换时说明原因，日志不动", () => {
    const cases: readonly {readonly name: string; readonly code: string; readonly break: (root: string) => Promise<void>}[] = [
        {name: "格式 1", code: "format-unsupported", break: async (root) => {
            const path = join(logDir(root), "000001.jsonl");
            await writeFile(path, (await readFile(path, "utf8")).replaceAll("{\"format\":2,", "{\"format\":1,"));
        }},
        {name: "新旧格式混着", code: "format-unsupported", break: async (root) => {
            const path = join(logDir(root), "000001.jsonl");
            await writeFile(path, (await readFile(path, "utf8")).replace(/\n\{"format":2,/u, "\n{\"format\":3,"));
        }},
        {name: "中间有一行读不懂", code: "log-invalid", break: async (root) => {
            const path = join(logDir(root), "000001.jsonl");
            const lines = (await readFile(path, "utf8")).split("\n");
            lines[4] = lines[4]!.slice(0, 50);
            await writeFile(path, lines.join("\n"));
        }},
        {name: "少了一行", code: "log-invalid", break: async (root) => {
            const path = join(logDir(root), "000001.jsonl");
            await writeFile(path, (await readFile(path, "utf8")).split("\n").filter((_line, index) => index !== 4).join("\n"));
        }},
        {name: "活页夹清单坏了", code: "binder-invalid", break: (root) => writeFile(join(root, "manuscripts.binder", "binder.xml"), "<binder><chapter")},
    ];
    for (const item of cases) {
        test(item.name, async () => {
            const root = await placeSample(tmp, "chains");
            await item.break(root);
            const bytes = await logBytes(root);
            expect((await failure(convertWorld(root))).code).toBe(item.code as ConvertFailure["code"]);
            expect(await logBytes(root)).toEqual(bytes);
            expect(await readdir(join(root, ".nbook", "world"))).toEqual(["log"]);
        });
    }

    test("坏行报出哪一段哪一行", async () => {
        const root = await placeSample(tmp, "chains");
        await cases[2]!.break(root);
        expect((await failure(convertWorld(root))).fields).toEqual({segment: "000001.jsonl", line: 5});
    });

    test("世界日志的锁被占着", async () => {
        const root = await placeSample(tmp, "chains");
        await mkdir(join(root, ".nbook", "locks"), {recursive: true});
        const held = await holdLock(join(root, ".nbook", "locks", "world.lock"), () => undefined);
        if (!held.ok) throw new Error(held.detail);
        try {
            expect((await failure(convertWorld(root))).code).toBe("world-locked");
        } finally {
            await held.lock.release();
        }
    }, 30_000);

    test("写好的新日志核对不过：不换上，日志不动，不留下东西", async () => {
        const root = await placeSample(tmp, "chains");
        const before = await logBytes(root);
        const reads = new Map<string, number>();
        // 写完时读回来是好的，到核对时少了最后一行：等于新日志在这中间坏了。
        const files: ConvertFiles = {...diskFiles, read: async (path) => {
            const bytes = await diskFiles.read(path);
            if (!path.includes("converting-") || !path.endsWith(".jsonl") || path.includes("keep")) return bytes;
            reads.set(path, (reads.get(path) ?? 0) + 1);
            return reads.get(path) === 1 ? bytes : bytes.subarray(0, bytes.lastIndexOf(0x0a, bytes.length - 2) + 1);
        }};
        expect((await failure(convertWorld(root, {files}))).code).toBe("verify-failed");
        expect(await logBytes(root)).toEqual(before);
        expect(await readdir(join(root, ".nbook", "world"))).toEqual(["log"]);
        expect(await openState(root)).toBe("needs-conversion");
    });

    test("清单在、一章也没有：照空的章序算，不拿日志里的旧章序顶上", async () => {
        const root = await placeSample(tmp, "in-place");
        await writeFile(join(root, "manuscripts.binder", "binder.xml"), "<binder nextId=\"6\"></binder>\n");
        const result = await convertWorld(root);
        if (result.state !== "converted") throw new Error(result.state);
        expect(section(result, "chapter-gone").length).toBeGreaterThan(0);
        await withWorld(root, (_service, world) => expect(beat(world(), "回到旧宅").at).toBeUndefined());
    });

    const unreadable: readonly {readonly name: string; readonly code: string; readonly path: readonly string[]}[] = [
        {name: "世界日志读不出", code: "read-failed", path: [".nbook", "world", "log", "000001.jsonl"]},
        {name: "正文读不出", code: "read-failed", path: ["manuscripts.binder", "00001-第1章.md"]},
    ];
    for (const item of unreadable) test(`${item.name}：给稳定的码，日志不动`, async () => {
        const root = await placeSample(tmp, "chains");
        const path = join(root, ...item.path);
        await rename(path, join(root, "moved"));
        // 同名的是个目录：读它总是失败，与权限、磁盘坏了同一类。
        await mkdir(path);
        expect((await failure(convertWorld(root))).code).toBe(item.code as ConvertFailure["code"]);
        await rm(path, {recursive: true});
        await rename(join(root, "moved"), path);
        expect((await convertWorld(root)).state).toBe("converted");
    });

    test("恢复记录认不出来：停下，记录与日志都不动", async () => {
        const root = await placeSample(tmp, "chains");
        const bytes = await logBytes(root);
        for (const content of ["{}", "{", JSON.stringify({schema: 1, backup: "conversions/x/log", staging: "../..", segments: []})]) {
            await writeFile(join(root, ".nbook", "world", "conversion.json"), content);
            expect((await failure(convertWorld(root))).code).toBe("restore-failed");
            expect(await readFile(join(root, ".nbook", "world", "conversion.json"), "utf8")).toBe(content);
            expect(await logBytes(root)).toEqual(bytes);
        }
    });

    test("活页夹清单不在：用日志里记下的章序", async () => {
        const root = await placeSample(tmp, "in-place");
        await rename(join(root, "manuscripts.binder", "binder.xml"), join(root, "binder.bak"));
        await convertWorld(root);
        await rename(join(root, "binder.bak"), join(root, "manuscripts.binder", "binder.xml"));
        await withWorld(root, async (_service, world) => expect(await differences("in-place", world())).toEqual({}));
    });
});

describe("Windows：目录打得开、不能同步", () => {
    /** 目录的 fsync 报 EPERM；`failing` 时普通文件的 fsync 也失败。 */
    const windows = (failing: boolean): ConvertFiles => createDiskFiles({platform: "win32", open: async (path, flags, mode) => {
        const handle = await open(path, flags, mode);
        const sync = handle.sync.bind(handle);
        handle.sync = async () => {
            if ((await handle.stat()).isDirectory()) throw new Error("EPERM: operation not permitted, fsync");
            if (failing) throw new Error("EIO: i/o error, fsync");
            await sync();
        };
        return handle;
    }});

    test("转换照样完成，世界打得开", async () => {
        const root = await segmented();
        expect((await convertWorld(root, {files: windows(false)})).state).toBe("converted");
        expect(await openState(root)).toBe("writable");
    });

    test("文件落不了盘仍然是写入失败，日志原样", async () => {
        const root = await segmented();
        const before = await logBytes(root);
        expect((await failure(convertWorld(root, {files: windows(true)}))).code).toBe("write-failed");
        expect(await logBytes(root)).toEqual(before);
    });
});

describe("中途失败（验收 6）", () => {
    const MUTATING = ["create", "rename", "remove", "mkdirp"] as const;
    /** 第 `at` 次写盘操作失败；`dead` 时之后的操作全部失败，等于进程在那一刻没了或磁盘一直写不进去。 */
    function failing(at: number, dead: boolean): {readonly files: ConvertFiles; readonly count: () => number} {
        let count = 0;
        const guard = <A extends unknown[]>(run: (...args: A) => Promise<void>) => async (...args: A): Promise<void> => {
            count += 1;
            if (count === at || (dead && count > at)) throw new Error("ENOSPC: no space left on device");
            await run(...args);
        };
        const files = {...diskFiles};
        for (const name of MUTATING) files[name] = guard(diskFiles[name] as (...args: unknown[]) => Promise<void>) as never;
        return {files, count: () => count};
    }

    for (const dead of [false, true]) {
        test(`${dead ? "从某一次写盘起全部失败" : "某一次写盘失败"}：日志要么原样，要么仍打不开；再运行一次都能完成`, async () => {
            const probe = failing(Number.POSITIVE_INFINITY, false);
            await convertWorld(await segmented(), {files: probe.files});
            const total = probe.count();
            expect(total).toBeGreaterThan(15);
            const seen = new Set<string>();
            for (let at = 1; at <= total; at += 1) {
                const root = await segmented();
                const before = await logBytes(root);
                const outcome = await convertWorld(root, {files: failing(at, dead).files}).then((result) => result.state, (error: unknown) => {
                    if (!(error instanceof ConvertFailure)) throw error;
                    return error.code;
                });
                seen.add(outcome);
                const after = await logBytes(root);
                const state = await openState(root);
                if (outcome === "converted") expect([at, state]).toEqual([at, "writable"]);
                else {
                    expect([at, state]).toEqual([at, "needs-conversion"]);
                    if (outcome === "write-failed") expect([at, after]).toEqual([at, before]);
                }
                const again = await convertWorld(root);
                expect([at, again.state]).toEqual([at, outcome === "converted" ? "nothing-to-do" : "converted"]);
                expect([at, await withWorld(root, (service) => [service.status().state, service.status().version])]).toEqual([at, ["writable", 21]]);
                expect([at, (await readdir(join(root, ".nbook", "world"))).filter((name) => name !== "log" && name !== "conversions")]).toEqual([at, []]);
            }
            // 换上以前、换上期间、收尾三种停法都走到了。
            expect([...seen].sort()).toEqual(dead ? ["converted", "restore-failed", "write-failed"] : ["converted", "write-failed"]);
        }, 120_000);
    }
});

describe("最后一次改名已经生效、落盘时才报错", () => {
    test("还原也写不进：世界其实换完了，照转换完成返回，再运行只收尾", async () => {
        const root = await segmented();
        let broken = false;
        const guard = <A extends unknown[]>(run: (...args: A) => Promise<void>) => (...args: A): Promise<void> => (broken ? Promise.reject(new Error("EIO")) : run(...args));
        const files: ConvertFiles = {...diskFiles, create: guard(diskFiles.create), remove: guard(diskFiles.remove), mkdirp: guard(diskFiles.mkdirp), rename: async (from, to) => {
            if (broken) throw new Error("EIO");
            await diskFiles.rename(from, to);
            if (to !== join(logDir(root), "000001.jsonl")) return;
            broken = true;
            throw new Error("EIO");
        }};
        const result = await convertWorld(root, {files});
        expect(result.state === "converted" && result.leftover).toContain("EIO");
        expect(await openState(root)).toBe("writable");
        expect(await convertWorld(root)).toEqual({state: "nothing-to-do", recovered: true, log: "current"});
    });
});

describe("磁盘只写进一部分却报成功", () => {
    test("写下的每一个文件都读回来核对：不会换上残缺的日志、备份、报告或恢复记录", async () => {
        const short = (at: number) => {
            let count = 0;
            const files: ConvertFiles = {...diskFiles, create: (path, bytes) => diskFiles.create(path, (count += 1) === at ? bytes.subarray(0, bytes.length >> 1) : bytes)};
            return {files, count: () => count};
        };
        const probe = short(0);
        await convertWorld(await segmented(), {files: probe.files});
        expect(probe.count()).toBe(9);
        for (let at = 1; at <= probe.count(); at += 1) {
            const root = await segmented();
            const before = await logBytes(root);
            expect([at, (await failure(convertWorld(root, {files: short(at).files}))).code]).toEqual([at, "write-failed"]);
            expect([at, await logBytes(root)]).toEqual([at, before]);
            expect([at, (await convertWorld(root)).state]).toEqual([at, "converted"]);
        }
    }, 60_000);

    test("还原时写残：不换上残缺的段，下一次运行再还原", async () => {
        const root = await segmented();
        const before = await logBytes(root);
        let renames = 0;
        const broken: ConvertFiles = {...diskFiles, rename: (from, to) => (to.startsWith(logDir(root)) && (renames += 1) > 1 ? Promise.reject(new Error("EIO")) : diskFiles.rename(from, to))};
        expect((await failure(convertWorld(root, {files: broken}))).code).toBe("restore-failed");
        const files: ConvertFiles = {...diskFiles, create: (path, bytes) => diskFiles.create(path, path.endsWith(".restore") ? bytes.subarray(0, -30) : bytes)};
        expect((await failure(convertWorld(root, {files, dryRun: true}))).code).toBe("restore-failed");
        await convertWorld(root, {dryRun: true});
        expect(await logBytes(root)).toEqual(before);
    });
});

describe("转换期间失去了锁", () => {
    /** 进程被挂起、锁过期，别的进程接管：锁目录换了一个，日志里多了一条旧格式的修订。 */
    async function takeover(root: string): Promise<void> {
        const lock = join(root, ".nbook", "locks", "world.lock");
        await rm(lock, {recursive: true});
        await mkdir(lock);
        const path = join(logDir(root), "000016.jsonl");
        const last = JSON.parse((await readFile(path, "utf8")).trimEnd().split("\n").at(-1)!) as {version: number};
        await appendFile(path, `${JSON.stringify({...last, id: "r900", version: last.version + 1, baseVersion: last.version, requestId: "old-app", title: "旧应用接着写的", ops: [], refs: undefined, idMap: undefined, reverts: undefined})}\n`);
    }

    test("记录写下以后被接管：不再动日志，别人写的还在；再运行连它一起转换", async () => {
        const root = await segmented();
        let bytes: Awaited<ReturnType<typeof logBytes>> = {};
        const files: ConvertFiles = {...diskFiles, rename: async (from, to) => {
            await diskFiles.rename(from, to);
            if (!to.endsWith("conversion.json")) return;
            await takeover(root);
            bytes = await logBytes(root);
        }};
        expect((await failure(convertWorld(root, {files}))).code).toBe("world-locked");
        expect(await logBytes(root)).toEqual(bytes);
        await rm(join(root, ".nbook", "locks", "world.lock"), {recursive: true});
        const again = await convertWorld(root);
        expect(again.state === "converted" && again.report.counts.revisions).toBe(22);
        await withWorld(root, (service, world) => expect([service.status().state, world().revisions.at(-1)?.title]).toEqual(["writable", "旧应用接着写的"]));
    });

    test("换到一半被接管：停在那里，再运行先还原", async () => {
        const root = await segmented();
        const before = await logBytes(root);
        let renames = 0;
        const files: ConvertFiles = {...diskFiles, rename: async (from, to) => {
            await diskFiles.rename(from, to);
            if (!to.startsWith(logDir(root)) || (renames += 1) !== 1) return;
            const lock = join(root, ".nbook", "locks", "world.lock");
            await rm(lock, {recursive: true});
            await mkdir(lock);
        }};
        expect((await failure(convertWorld(root, {files}))).code).toBe("world-locked");
        expect(renames).toBe(1);
        expect(await openState(root).catch(() => "locked")).not.toBe("writable");
        await rm(join(root, ".nbook", "locks", "world.lock"), {recursive: true, force: true});
        await convertWorld(root, {dryRun: true});
        expect(await logBytes(root)).toEqual(before);
    });
});

describe("失锁以后别的转换命令接手", () => {
    test("换上以前写下的每一个文件都在这次自己的目录里：别的转换命令同时在写也碰不到一起", async () => {
        const root = await segmented();
        const world = join(root, ".nbook", "world");
        const created: string[] = [];
        const files: ConvertFiles = {...diskFiles, create: async (path, bytes) => {
            created.push(path);
            await diskFiles.create(path, bytes);
        }};
        await convertWorld(root, {files});
        expect(created.some((path) => path.endsWith("conversion.json.tmp"))).toBe(true);
        expect(created.filter((path) => !path.startsWith(join(world, "converting-")))).toEqual([]);
    });

    test("写记录的当口被接手：别人写下的记录不被盖掉", async () => {
        const root = await segmented();
        const record = join(root, ".nbook", "world", "conversion.json");
        const files: ConvertFiles = {...diskFiles, create: async (path, bytes) => {
            await diskFiles.create(path, bytes);
            if (!path.endsWith("conversion.json.tmp")) return;
            const lock = join(root, ".nbook", "locks", "world.lock");
            await rm(lock, {recursive: true});
            await mkdir(lock);
            await writeFile(record, "别人的记录");
        }};
        expect((await failure(convertWorld(root, {files}))).code).toBe("world-locked");
        expect(await readFile(record, "utf8")).toBe("别人的记录");
    });
});

describe("日志被不守锁的程序动过", () => {
    /** 换上末段以后磁盘坏了，当场还原也写不进：停在一半，记录与备份都在。 */
    async function halfway(): Promise<string> {
        const root = await segmented();
        let renames = 0;
        const files: ConvertFiles = {...diskFiles, rename: (from, to) => (to.startsWith(logDir(root)) && (renames += 1) > 1 ? Promise.reject(new Error("EIO")) : diskFiles.rename(from, to))};
        expect((await failure(convertWorld(root, {files}))).code).toBe("restore-failed");
        return root;
    }
    const backupOf = async (root: string): Promise<string> => join(root, ".nbook", "world", (JSON.parse(await readFile(join(root, ".nbook", "world", "conversion.json"), "utf8")) as {backup: string}).backup);

    const damaged: readonly {readonly name: string; readonly segment: string; readonly lines: number}[] = [
        {name: "末段清空了", segment: "000016.jsonl", lines: 0},
        {name: "末段是旧内容但少了几行", segment: "000016.jsonl", lines: 2},
        {name: "还没换的首段清空了", segment: "000001.jsonl", lines: 0},
        {name: "还没换的首段少了几行", segment: "000001.jsonl", lines: 3},
    ];
    for (const item of damaged) test(`停在一半以后${item.name}：不把剩下的当成完整的日志，记录留着；放回去就能接着收拾`, async () => {
        const root = await halfway();
        const path = join(logDir(root), item.segment);
        const kept = await readFile(path);
        const old = (await readFile(join(await backupOf(root), item.segment), "utf8")).split("\n").slice(0, item.lines);
        await writeFile(path, old.map((line) => `${line}\n`).join(""));
        const bytes = await logBytes(root);
        const stopped = await failure(convertWorld(root));
        expect([stopped.code, stopped.message]).toEqual(["restore-failed", expect.stringContaining(item.segment)]);
        expect(await logBytes(root)).toEqual(bytes);
        await writeFile(path, kept);
        const result = await convertWorld(root);
        expect(result.state === "converted" && result.report.counts.revisions).toBe(21);
    });

    test("停在一半以后备份坏了：不拿它还原，日志与记录都不动", async () => {
        const root = await halfway();
        await appendFile(join(await backupOf(root), "000016.jsonl"), "{}\n");
        const bytes = await logBytes(root);
        expect((await failure(convertWorld(root))).code).toBe("restore-failed");
        expect(await logBytes(root)).toEqual(bytes);
        expect(await readFile(join(root, ".nbook", "world", "conversion.json"), "utf8")).toContain("000016.jsonl");
    });

    test("换上以前某一段变了：不盖掉它，那一行还在", async () => {
        const root = await segmented();
        let bytes: Awaited<ReturnType<typeof logBytes>> = {};
        const files: ConvertFiles = {...diskFiles, rename: async (from, to) => {
            await diskFiles.rename(from, to);
            if (!to.endsWith("conversion.json")) return;
            const path = join(logDir(root), "000016.jsonl");
            const last = (await readFile(path, "utf8")).trimEnd().split("\n").at(-1)!;
            await appendFile(path, `${last}\n`);
            bytes = await logBytes(root);
        }};
        expect((await failure(convertWorld(root, {files}))).code).toBe("write-failed");
        expect(await logBytes(root)).toEqual(bytes);
    });

    for (const [what, name, allowed] of [["换上的末段", "000016.jsonl", 1], ["还没换的首段", "000001.jsonl", 1], ["换完以后的末段", "000016.jsonl", Infinity]] as const) test(`停在一半以后${what}不见了：停下来，记录、备份与剩下的都留着；放回去就能接着收拾`, async () => {
        const root = await segmented();
        let renames = 0;
        const files: ConvertFiles = {
            ...diskFiles,
            rename: (from, to) => (to.startsWith(logDir(root)) && (renames += 1) > allowed ? Promise.reject(new Error("EIO")) : diskFiles.rename(from, to)),
            remove: (path) => (path.endsWith("conversion.json") ? Promise.reject(new Error("EBUSY")) : diskFiles.remove(path)),
        };
        await convertWorld(root, {files}).catch(() => undefined);
        const record = await readFile(join(root, ".nbook", "world", "conversion.json"), "utf8");
        const aside = join(root, "aside.jsonl");
        await rename(join(logDir(root), name), aside);
        const bytes = await logBytes(root);
        const stopped = await failure(convertWorld(root));
        expect([stopped.code, stopped.message]).toEqual(["restore-failed", expect.stringContaining(name)]);
        expect(await logBytes(root)).toEqual(bytes);
        expect(await readFile(join(root, ".nbook", "world", "conversion.json"), "utf8")).toBe(record);
        await rename(aside, join(logDir(root), name));
        await convertWorld(root);
        expect(await withWorld(root, (service) => [service.status().state, service.status().version])).toEqual(["writable", 21]);
    });
});

describe("没收尾时应用已经写过", () => {
    for (const several of [false, true]) {
        test(`${several ? "几段" : "一段"}：再运行只收尾，转换之后写的还在`, async () => {
            const root = several ? await segmented() : await placeSample(tmp, "chains");
            // 换上以后删不掉记录：等于进程在最后一次改名之后没了。
            const files: ConvertFiles = {...diskFiles, remove: (path) => (path.endsWith("conversion.json") ? Promise.reject(new Error("EBUSY")) : diskFiles.remove(path))};
            const first = await convertWorld(root, {files});
            expect(first.state === "converted" && first.leftover).toContain("EBUSY");
            await withWorld(root, (service) => written(service.publish(request(service, "转换后写的", [{ref: {kind: "change", id: "tmp:n"}, after: {id: "tmp:n", text: "转换后写的一拍", told: [], involves: [], patches: [], status: "active", by: {kind: "author"}}}]))));
            const bytes = await logBytes(root);
            expect(await convertWorld(root)).toEqual({state: "nothing-to-do", recovered: true, log: "current"});
            expect(await logBytes(root)).toEqual(bytes);
            expect((await readdir(join(root, ".nbook", "world"))).sort()).toEqual(["conversions", "log"]);
        });
    }

    test("换到一半、某一段又被别的程序改过：停下来报错，不用备份盖掉它", async () => {
        const root = await segmented();
        let renames = 0;
        const files: ConvertFiles = {...diskFiles, rename: (from, to) => (to.startsWith(logDir(root)) && (renames += 1) > 1 ? Promise.reject(new Error("EIO")) : diskFiles.rename(from, to))};
        expect((await failure(convertWorld(root, {files}))).code).toBe("restore-failed");
        await appendFile(join(logDir(root), "000016.jsonl"), "{}\n");
        const bytes = await logBytes(root);
        expect((await failure(convertWorld(root))).code).toBe("restore-failed");
        expect(await logBytes(root)).toEqual(bytes);
    });
});

describe("命令行", () => {
    const nbook = async (args: readonly string[], cwd = tmp): Promise<{readonly exit: number; readonly stdout: string; readonly stderr: string}> => {
        const child = Bun.spawn([process.execPath, join(import.meta.dir, "..", "..", "..", "cli", "main.ts"), "--state-root", join(tmp, "state"), ...args], {cwd, env: {...process.env, NBOOK_STATE_ROOT: undefined}, stdin: "ignore", stdout: "pipe", stderr: "pipe"});
        const [stdout, stderr, exit] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
        return {exit, stdout, stderr};
    };

    test("没有实例、目录没登记也能转换：结果对象给出备份、报告与要核对的条数；再运行不用迁移，日志一个字节不变", async () => {
        const root = await placeSample(tmp, "chains");
        const before = await logBytes(root);
        const run = await nbook(["--json", "migrate", root]);
        const output = JSON.parse(run.stdout) as {ok: boolean; targets: Array<{migrations: Array<{result: {state: string; backup: string; report: string; review: Record<string, number>}}>}>};
        const {result} = output.targets[0]!.migrations[0]!;
        expect([run.exit, output.ok, result.state, result.review.merged]).toEqual([0, true, "converted", 5]);
        expect(await readFile(join(result.backup, "000001.jsonl"), "latin1")).toBe(before["000001.jsonl"]!);
        expect(await readFile(result.report, "utf8")).toContain("## 要你核对的");
        // 不给参数时转换当前目录。
        const converted = await logBytes(root);
        const again = await nbook(["--json", "migrate"], root);
        expect([again.exit, (JSON.parse(again.stdout) as {targets: Array<{state: string}>}).targets[0]!.state]).toEqual([0, "up-to-date"]);
        expect(await logBytes(root)).toEqual(converted);
    }, 60_000);

    test("失败以 1 退出并给稳定的码", async () => {
        const root = await placeSample(tmp, "chains");
        await writeFile(join(root, "manuscripts.binder", "binder.xml"), "<binder><chapter");
        const broken = await nbook(["--json", "migrate", root]);
        expect([broken.exit, (JSON.parse(broken.stdout) as {code: string}).code]).toEqual([1, "binder-invalid"]);
        // `message` 是英文诊断，具体说明在 `detail`；终端里是中文。
        const failed = JSON.parse(broken.stdout) as {message: string; detail: string};
        expect(failed.message).toMatch(/^[\x20-\x7e]+$/u);
        expect(failed.detail).toContain("活页夹清单");
        expect((await nbook(["migrate", root])).stderr).toContain("活页夹清单");
        const missing = await nbook(["--json", "migrate", join(tmp, "nowhere")]);
        expect([missing.exit, (JSON.parse(missing.stdout) as {code: string}).code]).toEqual([1, "project-not-found"]);
    }, 60_000);
});
