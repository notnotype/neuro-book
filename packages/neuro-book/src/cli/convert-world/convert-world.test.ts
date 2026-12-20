/** 旧格式世界的转换（docs/specs/canon/conversion.md 验收 1 到 6）。样本由 v0.20.1 的代码真实写出，转换后用产品的世界宿主打开核对。 */

import {afterEach, beforeEach, describe, expect, test} from "bun:test";
import {appendFile, mkdir, readdir, readFile, rename, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {changeLine} from "@notnotype/nb-canon";
import type {EntryView, StoryChange, World, WriteRequest} from "@notnotype/nb-canon";
import type {WorldService} from "@notnotype/nb-canon/node";
import {holdLock} from "@notnotype/nb-file-lock";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {convertWorld, ConvertFailure} from "./index";
import type {ConvertResult} from "./index";
import {diskFiles} from "./store";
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
            if (world.data.entries.get(id) === undefined) continue;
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
        const {root} = await converted("xingxia");
        await withWorld(root, async (_service, world) => {
            const texts = new Map<string, string>();
            for (const name of await readdir(join(root, "manuscripts.binder"))) if (name.endsWith(".md")) texts.set(String(Number(name.slice(0, 5))), await readFile(join(root, "manuscripts.binder", name), "utf8"));
            const told = [...world().data.changes.values()].flatMap((change) => change.told).filter((telling) => telling.source === "chapter" && telling.quote !== undefined);
            expect(told.length).toBeGreaterThan(15);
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
        expect(section(result, "told-edge")).toHaveLength(4);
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
            expect([...data.checks.values()].map((check) => [check.id, check.place.kind === "initial" ? "initial" : `${check.place.kind} ${check.place.change}`])).toEqual([["k1", `after ${home.id}`], ["k2", `after ${by("她读完信").id}`], ["k3", "initial"], ["k5", `before ${by("她读完信").id}`]]);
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

describe("分叉（验收 4）", () => {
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
        expect(section(result, "not-merged")).toEqual([expect.stringContaining("不在同一条世界线上")]);
    });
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

    test("试运行：报告照给，磁盘上只可能多出锁目录", async () => {
        const root = await placeSample(tmp, "chains");
        const bytes = await logBytes(root);
        const result = await convertWorld(root, {dryRun: true});
        if (result.state !== "dry-run") throw new Error(result.state);
        expect(section(result, "merged")).toHaveLength(5);
        expect(await logBytes(root)).toEqual(bytes);
        expect(await readdir(join(root, ".nbook", "world"))).toEqual(["log"]);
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

    test("活页夹清单不在：用日志里记下的章序", async () => {
        const root = await placeSample(tmp, "in-place");
        await rename(join(root, "manuscripts.binder", "binder.xml"), join(root, "binder.bak"));
        await convertWorld(root);
        await rename(join(root, "binder.bak"), join(root, "manuscripts.binder", "binder.xml"));
        await withWorld(root, async (_service, world) => expect(await differences("in-place", world())).toEqual({}));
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
        const child = Bun.spawn([process.execPath, join(import.meta.dir, "..", "main.ts"), "--state-root", join(tmp, "state"), ...args], {cwd, env: {...process.env, NBOOK_STATE_ROOT: undefined}, stdin: "ignore", stdout: "pipe", stderr: "pipe"});
        const [stdout, stderr, exit] = await Promise.all([new Response(child.stdout).text(), new Response(child.stderr).text(), child.exited]);
        return {exit, stdout, stderr};
    };

    test("没有实例、目录没登记也能转换：结果对象给出备份、报告与要核对的条数；再运行是 nothing-to-do", async () => {
        const root = await placeSample(tmp, "chains");
        const before = await logBytes(root);
        const run = await nbook(["--json", "project", "convert-world", root]);
        const result = JSON.parse(run.stdout) as {ok: boolean; state: string; backup: string; report: string; review: Record<string, number>};
        expect([run.exit, result.ok, result.state, result.review.merged]).toEqual([0, true, "converted", 5]);
        expect(await readFile(join(result.backup, "000001.jsonl"), "latin1")).toBe(before["000001.jsonl"]!);
        expect(await readFile(result.report, "utf8")).toContain("## 要你核对的");
        // 不给参数时转换当前目录。
        const again = await nbook(["--json", "project", "convert-world"], root);
        expect([again.exit, (JSON.parse(again.stdout) as {state: string}).state]).toEqual([0, "nothing-to-do"]);
    }, 60_000);

    test("失败以 1 退出并给稳定的码", async () => {
        const root = await placeSample(tmp, "chains");
        await writeFile(join(root, "manuscripts.binder", "binder.xml"), "<binder><chapter");
        const broken = await nbook(["--json", "project", "convert-world", root]);
        expect([broken.exit, (JSON.parse(broken.stdout) as {code: string}).code]).toEqual([1, "binder-invalid"]);
        const missing = await nbook(["--json", "project", "convert-world", join(tmp, "nowhere")]);
        expect([missing.exit, (JSON.parse(missing.stdout) as {code: string}).code]).toEqual([1, "project-not-found"]);
    }, 60_000);
});
