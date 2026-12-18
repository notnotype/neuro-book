/**
 * nb-canon 纯计算部分的规模测量（docs/specs/canon/project.md 输出 14 的形状；t29 计划“第 3 片起每片重跑”）。
 *
 * 只量引擎：不读日志、不写盘、不经远程调用。完整路径（真实的锁与分段日志、项目进程里的世界服务）由 canon 插件的
 * 规模脚本量。形状（第二版剧情变更，project.md 输出 14）：每章 20 拍：15 拍定了、已记账、有正文讲述，5 拍定了、没记账、
 * 只有细纲讲述（两个常出场条目之间的转账与描述）；每章 2 个核对点，每两章一个新条目，开局 20 个条目。拍的先后键由
 * `keysBetween` 一次生成（全书单调），讲述的章里第几显式给。造好后先打印每类的数量，对不上就停，再量。
 *
 * 第 4 片起每 10 章有一条读取位置的记录（model 输出 43 的读取位置的讲述，`edge` 一半 `start`、一半 `end`）：直接造进引擎，先后键紧贴
 * 那一章开头或末尾的拍，章里第几为 1（开头）与 22（末尾），本章的拍从 2 起排。
 *
 * 第 5 片起每章一条插件记录（测试种类），被那章第 2 拍的正文讲述的标注引用（`records` 表与标注直接造进引擎；记录的校验、引用与依赖走的是
 * 发布路径，由应用的规模脚本量，这里只让数据带上这个形状）。
 *
 * 第 2 片起另量先后键的长度（revisions.md 输出 26、27、场景 14，见文件末尾）：经 `World` 发布 2 万拍的三种写法，打印最长的键与重键的次数、条数。
 *
 * 用法（本包目录）：bun scripts/scale.ts [章数=1000]
 * 测量前看 `uptime`，负载高时多跑几次按较低的一端判断。
 */

import {createHash} from "node:crypto";

import {buildRegistry, ChapterOrder, chapterEnd, chapterStart, type Check, type Entry, type PluginRecord, type ReadPosition, type StoryChange, type StoryChangeDraft, type WriteRequest} from "../src/index";
import {World} from "../src/world/world";
import {createIncrementalEngine} from "../src/engine/incremental";
import {keysBetween} from "../src/order/keys";
import type {EngineInputs, WorldData} from "../src/engine/types";

const chapters = Number(process.argv.find((arg) => /^\d+$/u.test(arg)) ?? 1000);
/** 每章的拍数与其中已记账的拍数（其余没记账、只有细纲讲述）。 */
const BEATS = 20;
/** 每隔几章有一条读取位置的记录。 */
const READING_EVERY = 10;
const BOOKED = 15;

const PANEL = {id: "canon.panel", label: "面板", namespace: "panel", version: 1, fields: [{id: "存款", label: "存款", kind: "number" as const, min: 0}, {id: "魔力", label: "魔力", kind: "number" as const}]};
const PERSON = {id: "canon.person", label: "人物", namespace: "character", version: 1, fields: [{id: "样子", label: "样子", kind: "text" as const}, {id: "态度", label: "态度", kind: "text" as const, precision: "semantic" as const}]};

function seeded(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (state * 1664525 + 1013904223) >>> 0;
        return state / 4294967296;
    };
}
const rnd = seeded(7);

function build(): {inputs: EngineInputs; hot: string[]; chapterIds: string[]} {
    const entries = new Map<string, Entry>();
    const changes = new Map<string, StoryChange>();
    const checks = new Map<string, Check>();
    const records = new Map<string, PluginRecord>();
    const createdAt = new Map<string, number>();
    let version = 0;
    let entrySeq = 0;
    let changeSeq = 0;
    let checkSeq = 0;
    const keys = keysBetween(null, null, chapters * BEATS);
    if (keys === "order-exhausted") throw new Error("order-exhausted");
    const beatId = (chapterNumber: number, beat: number) => `c${String((chapterNumber - 1) * BEATS + beat + 1)}`;
    const newEntry = (chapterNumber: number | undefined) => {
        const id = `e${String(++entrySeq)}`;
        entries.set(id, {
            id, type: "人物", parent: null, folder: "人物", order: entrySeq,
            ...(chapterNumber === undefined ? {} : {appears: {kind: "before" as const, change: beatId(chapterNumber, 0)}}),
            init: {
                name: `人物${String(entrySeq)}`, aliases: ["别名"], summary: "一句话描述",
                text: [{id: "b1", source: "星瑕平时戴着滤镜，存款还剩 <V of=\"panel.存款\" />。"}],
                data: {
                    panel: {type: PANEL.id, version: 1, enabled: true, fields: {存款: 1_000_000, 魔力: 3200}},
                    character: {type: PERSON.id, version: 1, enabled: true, fields: {样子: "哥哥", 态度: "冷淡"}},
                },
            },
        });
        createdAt.set(id, ++version);
        return id;
    };
    const hot = Array.from({length: 20}, () => newEntry(undefined)).slice(0, 5);
    const chapterIds = Array.from({length: chapters}, (_, index) => `ch${String(index + 1)}`);
    for (let n = 1; n <= chapters; n += 1) {
        const chapter = `ch${String(n)}`;
        version += 1;
        if (n % 2 === 0) newEntry(n);
        records.set(`p${String(n)}`, {id: `p${String(n)}`, kind: "test.scale.note", version: 1, data: {chapter, text: `第 ${String(n)} 章的笔记`}});
        createdAt.set(`p${String(n)}`, version);
        for (let i = 0; i < BEATS; i += 1) {
            const id = `c${String(++changeSeq)}`;
            const booked = i % 4 !== 0;
            const from = hot[i % 5]!;
            const to = hot[(i + 1) % 5]!;
            const amount = 100 + i;
            // 没记账的拍只有细纲讲述；已记账的有正文讲述。
            const told = [{id: `t${id}`, source: booked ? "chapter" as const : "outline" as const, chapter, order: i + 2, ...(booked ? {quote: "原句"} : {anchor: "细纲"}), ...(i === 1 ? {marks: [{kind: "test.scale.cite", version: 1, note: `p${String(n)}`}]} : {})}];
            changes.set(id, {
                id, text: booked ? "情节" : "计划", ...(booked ? {booked: true as const} : {}), at: keys[(n - 1) * BEATS + i]!, told, involves: [from, to],
                patches: [
                    {op: "add", at: {entry: from, path: booked ? "panel.存款" : "panel.魔力"}, value: booked ? -amount : -10},
                    ...(booked ? [{op: "add" as const, at: {entry: to, path: "panel.存款"}, value: amount}] : []),
                    ...(booked && i % 3 === 0 ? [{op: "note" as const, at: {entry: from, path: "character.态度"}, value: `第 ${String(n)} 章：软了一点`}] : []),
                ],
                status: "active", by: {kind: "agent", session: "记账"},
            });
            createdAt.set(id, version);
        }
        if (n % READING_EVERY === 0) {
            // 读取位置的记录：奇数次在章开头、偶数次在章末尾，先后键取这一章第一拍之前（或上一章末拍之后）、最后一拍之后的空隙。
            const edge = (n / READING_EVERY) % 2 === 1 ? "start" as const : "end" as const;
            const [low, high] = edge === "start" ? [keys[(n - 1) * BEATS - 1], keys[(n - 1) * BEATS]] : [keys[n * BEATS - 1], keys[n * BEATS]];
            const key = keysBetween(low ?? null, high ?? null, 1);
            if (key === "order-exhausted") throw new Error("order-exhausted");
            const id = `r${String(n)}`;
            changes.set(id, {id, text: "记一笔", booked: true, at: key[0]!, told: [{id: `t${id}`, source: "ui", chapter, order: edge === "start" ? 1 : BEATS + 2, edge, anchor: `req-${String(n)}`}], involves: [hot[0]!], patches: [{op: "add", at: {entry: hot[0]!, path: "panel.存款"}, value: 1}], status: "active", by: {kind: "author"}});
            createdAt.set(id, version);
        }
        for (let i = 0; i < 2; i += 1) {
            const id = `k${String(++checkSeq)}`;
            checks.set(id, {id, at: {entry: hot[0]!, path: "panel.存款"}, value: 1_000_000, told: {id: `t${id}`, source: "chapter", chapter, quote: "原句"}, place: {kind: "after", change: beatId(n, i === 0 ? 5 : 15)}});
            createdAt.set(id, version);
        }
    }
    const world: WorldData = {version, entries, changes, checks, decisions: new Map(), suggestions: new Map(), records, createdAt};
    return {inputs: {world, order: new ChapterOrder(chapterIds), registry: buildRegistry([PANEL, PERSON]), reductions: () => undefined}, hot, chapterIds};
}

function median(values: number[]): number {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)]!;
}

const ms = (value: number) => value.toFixed(value < 10 ? 2 : 0);

const {inputs, hot, chapterIds} = build();
const entryIds = [...inputs.world.entries.keys()];

// 造的数据先对数：每类的数量对不上就停（规模数字只在形状对的时候有意义）。
const all = [...inputs.world.changes.values()];
const shape = {
    拍: all.length,
    已记账: all.filter((change) => change.booked === true).length,
    没记账: all.filter((change) => change.booked !== true).length,
    正文讲述: all.flatMap((change) => change.told).filter((telling) => telling.source === "chapter").length,
    细纲讲述: all.flatMap((change) => change.told).filter((telling) => telling.source === "outline").length,
    读取位置的讲述: all.flatMap((change) => change.told).filter((telling) => telling.edge !== undefined).length,
    核对点: inputs.world.checks.size,
    插件记录: inputs.world.records.size,
    全书最长的键: Math.max(...all.map((change) => change.at!.length)),
};
console.log(`形状：${Object.entries(shape).map(([name, count]) => `${name} ${String(count)}`).join("，")}`);
const readings = Math.floor(chapters / READING_EVERY);
const expectedShape = {拍: chapters * BEATS + readings, 已记账: chapters * BOOKED + readings, 没记账: chapters * (BEATS - BOOKED), 正文讲述: chapters * BOOKED, 细纲讲述: chapters * (BEATS - BOOKED), 读取位置的讲述: readings, 核对点: chapters * 2, 插件记录: chapters};
for (const [name, count] of Object.entries(expectedShape)) {
    if (shape[name as keyof typeof shape] !== count) throw new Error(`造的数据对不上：${name} 应为 ${String(count)}，实际 ${String(shape[name as keyof typeof shape])}`);
}
let start = performance.now();
const engine = createIncrementalEngine(inputs);
const buildMs = performance.now() - start;
Bun.gc(true);
const heapAfterBuild = process.memoryUsage().heapUsed / 1024 / 1024;

const randomPosition = (): ReadPosition => {
    const chapter = chapterIds[Math.floor(rnd() * chapterIds.length)]!;
    return rnd() < 0.5 ? chapterStart(chapter) : chapterEnd(chapter);
};

const reads: number[] = [];
for (let i = 0; i < 50; i += 1) {
    const id = rnd() < 0.5 ? hot[Math.floor(rnd() * hot.length)]! : entryIds[Math.floor(rnd() * entryIds.length)]!;
    const position = randomPosition();
    start = performance.now();
    engine.entry(id, position, "actual");
    reads.push(performance.now() - start);
}

/** 在最新一章补记 15 条变更与 2 个核对点（一次记账），只量引擎的更新。 */
const last = chapterIds.at(-1)!;
const publishLatest: number[] = [];
let tailKey = [...inputs.world.changes.values()].reduce((max, change) => (change.at! > max ? change.at! : max), "");
let current = engine;
for (let round = 0; round < 10; round += 1) {
    const changes = new Map(current.inputs.world.changes);
    const checks = new Map(current.inputs.world.checks);
    const createdAt = new Map(current.inputs.world.createdAt);
    const version = current.inputs.world.version + 1;
    const added: string[] = [];
    const appended = keysBetween(tailKey, null, 15);
    if (appended === "order-exhausted") throw new Error("order-exhausted");
    for (let i = 0; i < 15; i += 1) {
        const id = `n${String(round)}-${String(i)}`;
        changes.set(id, {id, text: "补记", booked: true, at: appended[i]!, told: [{id: `t${id}`, source: "chapter", chapter: last, order: 100 + round * 15 + i, quote: "原句"}], involves: [hot[i % 5]!], patches: [{op: "add", at: {entry: hot[i % 5]!, path: "panel.存款"}, value: i % 2 === 0 ? -1 : 1}], status: "active", by: {kind: "agent", session: "记账"}});
        createdAt.set(id, version);
        added.push(id);
    }
    tailKey = appended[14]!;
    const checkIds: string[] = [];
    for (let i = 0; i < 2; i += 1) {
        const id = `nk${String(round)}-${String(i)}`;
        checks.set(id, {id, at: {entry: hot[0]!, path: "panel.存款"}, value: 0, told: {id: `t${id}`, source: "chapter", chapter: last, quote: "原句"}, place: {kind: "after", change: added[i === 0 ? 5 : 14]!}});
        createdAt.set(id, version);
        checkIds.push(id);
    }
    const next = {...current.inputs, world: {...current.inputs.world, version, changes, checks, createdAt}};
    start = performance.now();
    current = current.update(next, {changes: added, checks: checkIds});
    publishLatest.push(performance.now() - start);
}

/** 改一个常出场条目的初值：从第 1 章起受影响。 */
const publishFirst: number[] = [];
for (let round = 0; round < 5; round += 1) {
    const entries = new Map(current.inputs.world.entries);
    const entry = structuredClone(entries.get(hot[0]!)!);
    entry.init.data.panel!.fields.存款 = 1_000_000 + round + 1;
    entries.set(entry.id, entry);
    const next = {...current.inputs, world: {...current.inputs.world, version: current.inputs.world.version + 1, entries}};
    start = performance.now();
    current = current.update(next, {entries: [entry.id]});
    publishFirst.push(performance.now() - start);
}

const plannedFirst: number[] = [];
const plannedAgain: number[] = [];
for (let i = 0; i < 20; i += 1) {
    const position = randomPosition();
    const id = hot[Math.floor(rnd() * hot.length)]!;
    start = performance.now();
    current.entry(id, position, "planned");
    plannedFirst.push(performance.now() - start);
    start = performance.now();
    current.entry(id, position, "planned");
    plannedAgain.push(performance.now() - start);
}

/** 作者界面的两项读取（project.md 输出 32、model.md 输出 37）：读条目时连同每个字段最近一次改动；点开常出场条目的一个数看来历。 */
const touchedReads: number[] = [];
for (let i = 0; i < 50; i += 1) {
    const id = rnd() < 0.5 ? hot[Math.floor(rnd() * hot.length)]! : entryIds[Math.floor(rnd() * entryIds.length)]!;
    const position = randomPosition();
    start = performance.now();
    engine.entry(id, position, "actual");
    engine.lastTouched(id, position, "actual");
    touchedReads.push(performance.now() - start);
}
const originReads: number[] = [];
let originSteps = 0;
for (let i = 0; i < 10; i += 1) {
    start = performance.now();
    const steps = engine.origins({entry: hot[i % hot.length]!, path: "panel.存款"}, chapterEnd(last), "actual");
    originReads.push(performance.now() - start);
    if (typeof steps !== "string") originSteps = Math.max(originSteps, steps.length);
}

console.log(
    `${String(chapters)} 章：条目 ${String(inputs.world.entries.size)}、变更 ${String(inputs.world.changes.size)}、核对点 ${String(inputs.world.checks.size)}\n` +
        `  建引擎（打开时的首次计算）${ms(buildMs)} ms，重算 ${String(engine.recomputed)} 个事件；建好后回收垃圾，堆 ${heapAfterBuild.toFixed(0)} MB（含模拟世界本身）\n` +
        `  随机读一个条目（实际模式）50 次中位 ${ms(median(reads))} ms，最慢 ${ms(Math.max(...reads))} ms\n` +
        `  最新一章补记一次（15 条变更、2 个核对点）10 次中位 ${ms(median(publishLatest))} ms\n` +
        `  改常出场条目的初值 5 次中位 ${ms(median(publishFirst))} ms\n` +
        `  按计划模式随机读：第一次 20 次中位 ${ms(median(plannedFirst))} ms、最慢 ${ms(Math.max(...plannedFirst))} ms；同位置再读中位 ${ms(median(plannedAgain))} ms\n` +
        `  随机读一个条目并取各字段最近一次改动 50 次中位 ${ms(median(touchedReads))} ms，最慢 ${ms(Math.max(...touchedReads))} ms\n` +
        `  常出场条目的存款在最后一章末尾的来历（最多 ${String(originSteps)} 步；界面每翻一页算一次）10 次中位 ${ms(median(originReads))} ms，最慢 ${ms(Math.max(...originReads))} ms`,
);

// ---------------------------------------------------------------------------------------------------------------------------
// 第 2 片起：先后键的长度（revisions.md 输出 26、27、场景 14）。经 `World` 发布 2 万拍，每批 50 拍，都不得 `order-exhausted`：
// 一份世界一直 `{edge: "end"}`，一份一直 `{edge: "start"}`，一份先给结局一拍排好、再从第 1 章往后写（每拍第一次讲到时排先后，
// 同在“上一拍之后、结局之前”这个空隙里，要靠局部重键）。打印全书最长的键、重键的次数与每次 `impact.rekeyed` 条数的最大值与平均，
// 并记第三份的发布中位数（含重键的几批单列）。

const KEY_BEATS = 20_000;
const BATCH = 50;
const KEY_CHAPTERS = 1000;

type KeyMode = "end" | "start" | "end-first";

function keyLengthRun(mode: KeyMode): {longest: number; rekeys: number[]; plain: number[]; withRekey: number[]; count: number} {
    const order = new ChapterOrder(Array.from({length: KEY_CHAPTERS}, (_, index) => `ch${String(index + 1)}`));
    let world = World.empty({order, registry: buildRegistry([PANEL, PERSON]), chapterText: () => undefined, digest: (text) => createHash("sha256").update(text).digest("hex"), reductions: () => undefined});
    let requests = 0;
    const draft = (id: string, chapter: number | undefined, at: StoryChangeDraft["at"]): StoryChangeDraft => ({
        id, text: "拍", ...(at === undefined ? {} : {at}), involves: [], patches: [], status: "active", by: {kind: "agent", session: "记账"},
        told: chapter === undefined ? [] : [{source: "outline", chapter: `ch${String(chapter)}`, anchor: "细纲"}],
    });
    const send = (puts: WriteRequest["puts"]) => {
        const began = performance.now();
        const result = world.publish({requestId: `key-${mode}-${String(++requests)}`, by: {kind: "agent", session: "记账"}, what: "edit", title: "排先后", baseVersion: world.version, puts}, "2026-12-16T00:00:00.000Z");
        const elapsed = performance.now() - began;
        if (!result.ok) throw new Error(`${mode}：发布失败（第 ${String(requests)} 次）：${JSON.stringify(result.failure).slice(0, 300)}`);
        world = result.world;
        return {elapsed, rekeyed: result.revision.impact.rekeyed?.length ?? 0, ids: result.ids};
    };
    const rekeys: number[] = [];
    const plain: number[] = [];
    const withRekey: number[] = [];
    if (mode === "end-first") send([{ref: {kind: "change", id: "tmp:end"}, after: draft("tmp:end", KEY_CHAPTERS, {edge: "end"})}]);
    for (let done = 0; done < KEY_BEATS; done += BATCH) {
        const puts: WriteRequest["puts"] = [];
        for (let i = 0; i < BATCH; i += 1) {
            const n = done + i;
            const id = `tmp:b${String(n)}`;
            const chapter = Math.floor((n * KEY_CHAPTERS) / KEY_BEATS) + 1;
            puts.push({ref: {kind: "change", id}, after: mode === "end-first" ? draft(id, chapter, undefined) : draft(id, undefined, {edge: mode})});
        }
        const sent = send(puts);
        if (sent.rekeyed > 0) {
            rekeys.push(sent.rekeyed);
            withRekey.push(sent.elapsed);
        } else plain.push(sent.elapsed);
    }
    const all = [...world.data.changes.values()];
    return {longest: Math.max(...all.map((change) => change.at?.length ?? 0)), rekeys, plain, withRekey, count: all.length};
}

console.log("\n先后键的长度（经 World 发布，每批 50 拍）：");
for (const mode of ["end", "start", "end-first"] as const) {
    const began = performance.now();
    const run = keyLengthRun(mode);
    const label = {end: "{edge: \"end\"} 连写", start: "{edge: \"start\"} 连写", "end-first": "先排结局、从头往后写"}[mode];
    if (run.count < KEY_BEATS) throw new Error(`${label}：只有 ${String(run.count)} 拍`);
    const sum = run.rekeys.reduce((total, n) => total + n, 0);
    console.log(
        `  ${label}：${String(run.count)} 拍，最长的键 ${String(run.longest)} 个字符，重键 ${String(run.rekeys.length)} 次` +
            (run.rekeys.length === 0 ? "" : `（每次 impact.rekeyed 最多 ${String(Math.max(...run.rekeys))} 条，平均 ${(sum / run.rekeys.length).toFixed(1)} 条）`) +
            `；发布中位 ${ms(median(run.plain))} ms（不含重键的 ${String(run.plain.length)} 批）` +
            (run.withRekey.length === 0 ? "" : `，含重键的 ${String(run.withRekey.length)} 批中位 ${ms(median(run.withRekey))} ms`) +
            `；共 ${((performance.now() - began) / 1000).toFixed(0)} 秒`,
    );
    if (mode === "end-first" && run.longest > 24) throw new Error(`先排结局、从头往后写：最长的键 ${String(run.longest)} 超过 24`);
    if (mode !== "end-first" && run.longest > 24) throw new Error(`${label}：最长的键 ${String(run.longest)} 超过 24`);
}
