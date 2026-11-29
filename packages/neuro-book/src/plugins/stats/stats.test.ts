/**
 * `nbook.stats` 的服务端（docs/specs/stats/local.md）：真实的内核、诊断与 `nbook.storage`，库落在临时状态根下的真实 SQLite，时钟是
 * 手动的。测试名里的编号是 local.md 的输出条目与验收场景；“状态与转换”的几条写明出处。
 */

import {afterAll, afterEach, beforeAll, describe, expect, test} from "bun:test";
import {Database} from "bun:sqlite";
import {rm} from "node:fs/promises";
import {join} from "node:path";

import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {storageKey} from "nbook/plugins/storage/shared/contracts";
import {defineRecord} from "nbook/shared/storage";
import type {StorageService} from "nbook/shared/storage";
import {Type} from "typebox";

import {FLUSH_DELAY_MS} from "./backend/engine";
import {METRICS_POINT, statsAdminContract, statsKey, statsReadContract, statsReadKey} from "./shared/contracts";
import type {MetricDeclaration, StatsDay, StatsReadService, StatsService} from "./shared/contracts";
import {faultyStorage, noFaults, NOON, statsWorld} from "./testing/world";
import type {StatsWorld, StorageFaults} from "./testing/world";

let root = "";
let counter = 0;
const worlds: StatsWorld[] = [];
beforeAll(async () => {
    root = await createTestTmpRoot("neuro-book-stats", "stats");
});
afterEach(async () => {
    for (const world of worlds.splice(0)) await world.close();
});
afterAll(async () => {
    if (root !== "") await rm(root, {recursive: true, force: true});
});

const fresh = (): string => join(root, `w${String((counter += 1))}`);
const TODAY = "2026-11-27";
const HOUR = 60 * 60 * 1000;

const text = (key: string) => ({kind: "text", key}) as const;
const counterMetric = (): MetricDeclaration => ({kind: "counter", title: text("t"), description: text("d")});
const labeledMetric = (labels: MetricDeclaration["labels"]): MetricDeclaration => ({kind: "labeled", title: text("t"), description: text("d"), labels});
const dailyMetric = (labels?: MetricDeclaration["labels"]): MetricDeclaration => ({kind: "daily", title: text("t"), description: text("d"), ...(labels === undefined ? {} : {labels})});

/** `count` 个互不相同的标签：l0、l1、……。 */
const listed = (count: number): string[] => Array.from({length: count}, (_, index) => `l${String(index)}`);

type Metrics = Readonly<Record<string, MetricDeclaration>>;

/** 一个在服务端声明指标的插件：顶层声明 `metrics`，激活时拿到自己的记数门面交给 `sink`。 */
function declarer(id: string, metrics: Metrics, sink: Map<string, StatsService>): PluginDefinition {
    return {
        id,
        contributions: Object.entries(metrics).map(([metric, declaration]) => ({capability: METRICS_POINT, id: metric, declaration})),
        entries: [defineEntry({id: "server", location: "server", activationEvents: ["onStartup"], dependencies: [{key: statsKey}], activate: (context) => {
            sink.set(id, context.services.require(statsKey));
            return {};
        }})],
    };
}

interface Scene {
    readonly world: StatsWorld;
    readonly reader: StatsReadService;
    stats(plugin: string): StatsService;
    /** 走过一次 5 秒的写入；之后排在队列上的读看得到它。 */
    flush(): void;
}

/** 起一个场地：`declarers` 是插件 id → 它声明的指标。`path` 相同就是同一个状态根（重启）。 */
async function open(path: string, declarers: Readonly<Record<string, Metrics>>, options: {readonly storage?: PluginDefinition; readonly now?: number; readonly plugins?: ReadonlyArray<PluginDefinition>} = {}): Promise<Scene> {
    const sinks = new Map<string, StatsService>();
    let reader: StatsReadService | null = null;
    const readerPlugin: PluginDefinition = {id: "test.reader", entries: [defineEntry({id: "server", location: "server", activationEvents: ["onStartup"], dependencies: [{key: statsReadKey}], activate: (context) => {
        reader = context.services.require(statsReadKey);
        return {};
    }})]};
    const world = await statsWorld(path, {
        ...(options.storage === undefined ? {} : {storage: options.storage}),
        ...(options.now === undefined ? {} : {now: options.now}),
        plugins: [readerPlugin, ...Object.entries(declarers).map(([id, metrics]) => declarer(id, metrics, sinks)), ...(options.plugins ?? [])],
    });
    worlds.push(world);
    if (reader === null) throw new Error("the reader did not activate");
    return {
        world,
        reader,
        stats: (plugin) => {
            const found = sinks.get(plugin);
            if (found === undefined) throw new Error(`${plugin} did not activate`);
            return found;
        },
        flush: () => world.clock.advance(FLUSH_DELAY_MS),
    };
}

async function close(scene: Scene): Promise<void> {
    worlds.splice(worlds.indexOf(scene.world), 1);
    await scene.world.close();
}

function ok<T>(result: {readonly ok: boolean; readonly value?: T}): T {
    if (!result.ok) throw new Error(`call failed: ${JSON.stringify(result)}`);
    return result.value as T;
}

const day = async (scene: Scene, at: string = TODAY): Promise<StatsDay["metrics"]> => ok(await scene.reader.day(at)).metrics;

/** 库里还在的日记录（删除标记不算），资源 id → 值。 */
function dayRows(stateRoot: string): Record<string, unknown> {
    const database = new Database(join(stateRoot, "storage", "user.sqlite"), {readonly: true});
    try {
        const rows = database.query("SELECT resource, value FROM records WHERE owner = 'nbook.stats' AND key = 'stats.day' AND value IS NOT NULL ORDER BY resource").all() as {resource: string; value: string}[];
        return Object.fromEntries(rows.map((row) => [row.resource, JSON.parse(row.value)]));
    } finally {
        database.close();
    }
}

describe("声明与记数", () => {
    test("输出 1、4：三种指标的声明生效；同一天的计数相加，每日数值留最后一次；列表模式没列出的标签记到 other", async () => {
        const scene = await open(fresh(), {"test.a": {
            "test.a.opened": counterMetric(),
            "test.a.kind": labeledMetric(["x", "y"]),
            "test.a.words": dailyMetric(),
            "test.a.by-model": dailyMetric("open"),
        }});
        const stats = scene.stats("test.a");
        stats.count("test.a.opened");
        stats.count("test.a.opened", 4);
        stats.countLabeled("test.a.kind", "x");
        stats.countLabeled("test.a.kind", "x", 2);
        stats.countLabeled("test.a.kind", "zzz");
        stats.countLabeled("test.a.kind", "www", 3);
        stats.daily("test.a.words", TODAY, 100);
        stats.daily("test.a.words", TODAY, 70);
        stats.daily("test.a.words", "2026-11-26", 40);
        stats.daily("test.a.by-model", TODAY, 9, "m1");
        scene.flush();
        expect(await day(scene)).toEqual({
            "test.a.opened": {"": 5},
            "test.a.kind": {x: 3, other: 4},
            "test.a.words": {"": 70},
            "test.a.by-model": {m1: 9},
        });
        expect(await day(scene, "2026-11-26")).toEqual({"test.a.words": {"": 40}});
        // 下一批接着加；每日数值再交一次覆盖。
        stats.count("test.a.opened", 2);
        stats.daily("test.a.words", TODAY, 80);
        scene.flush();
        expect(await day(scene)).toMatchObject({"test.a.opened": {"": 7}, "test.a.words": {"": 80}});
        expect(scene.reader.status()).toEqual({state: "available", dropped: 0, undercounted: 0, clearedAt: null});
    });

    test("输出 1：不合规的声明不生效（类型不认识、列出超过 50 个取值、计数带标签、列表里写 $overflow、id 不以声明者开头、同一个 id 两个插件都声明），记数被丢弃；恰好 50 个取值的声明生效", async () => {
        const scene = await open(fresh(), {
            "test.b": {
                "test.b.bad-counter": {...counterMetric(), labels: ["x"]},
                "test.b.bad-labels": labeledMetric(["$overflow"]),
                "test.b.bad-kind": {...counterMetric(), kind: "histogram"} as unknown as MetricDeclaration,
                "test.b.too-many": labeledMetric(listed(51)),
                "test.b.fifty": labeledMetric(listed(50)),
                "test.c.foreign": counterMetric(),
                "test.b.x.same": counterMetric(),
                "test.b.good": counterMetric(),
            },
            "test.b.x": {"test.b.x.same": counterMetric()},
        });
        const states = (id: string) => scene.world.hub.plugins.contribution(METRICS_POINT, id).map((state) => [state.plugin, state.validation.status, "reason" in state.validation ? state.validation.reason : null]).sort((left, right) => String(left[0]).localeCompare(String(right[0])));
        expect(states("test.b.bad-counter")).toEqual([["test.b", "rejected", "invalid-declaration"]]);
        expect(states("test.b.bad-labels")).toEqual([["test.b", "rejected", "invalid-declaration"]]);
        expect(states("test.b.bad-kind")).toEqual([["test.b", "rejected", "invalid-declaration"]]);
        expect(states("test.b.too-many")).toEqual([["test.b", "rejected", "invalid-declaration"]]);
        expect(states("test.b.fifty")).toEqual([["test.b", "accepted", null]]);
        expect(states("test.c.foreign")).toEqual([["test.b", "rejected", "invalid-declaration"]]);
        // 内核的规则：同一个 id 出现两次，两条都被拒（runtime/plugins.md 输出 15）。
        expect(states("test.b.x.same")).toEqual([["test.b", "rejected", "duplicate-contribution"], ["test.b.x", "rejected", "duplicate-contribution"]]);
        const b = scene.stats("test.b");
        b.countLabeled("test.b.bad-counter", "x");
        b.count("test.b.bad-counter");
        b.countLabeled("test.b.bad-labels", "x");
        b.count("test.b.bad-kind");
        b.countLabeled("test.b.too-many", "l0");
        b.countLabeled("test.b.fifty", "l49");
        b.count("test.c.foreign");
        b.count("test.b.x.same");
        scene.stats("test.b.x").count("test.b.x.same");
        b.count("test.b.good");
        scene.flush();
        expect(await day(scene)).toEqual({"test.b.good": {"": 1}, "test.b.fifty": {l49: 1}});
        expect(scene.reader.status().dropped).toBe(8);
        expect(await scene.reader.range(TODAY, TODAY, ["test.b.x.same"])).toEqual({ok: false, code: "metric_unknown", metric: "test.b.x.same"});
        expect(await scene.reader.range(TODAY, TODAY, ["test.b.bad-kind"])).toEqual({ok: false, code: "metric_unknown", metric: "test.b.bad-kind"});
        expect(await scene.reader.range(TODAY, TODAY, ["test.b.too-many"])).toEqual({ok: false, code: "metric_unknown", metric: "test.b.too-many"});
    });

    test("输出 2：没声明的指标、别人声明的指标、方法与种类不符的记数被丢弃，只计进丢弃数", async () => {
        const scene = await open(fresh(), {"test.d": {"test.d.m": counterMetric(), "test.d.l": labeledMetric("open")}, "test.e": {}});
        scene.stats("test.d").count("test.d.none");
        scene.stats("test.e").count("test.d.m");
        scene.stats("test.e").countLabeled("test.d.l", "x");
        scene.stats("test.d").countLabeled("test.d.m", "x");
        scene.stats("test.d").count("test.d.l");
        scene.stats("test.d").daily("test.d.m", TODAY, 1);
        scene.stats("test.d").count("test.d.m");
        scene.flush();
        expect(await day(scene)).toEqual({"test.d.m": {"": 1}});
        expect(scene.reader.status().dropped).toBe(6);
    });

    test("取值校验：NaN、Infinity、负增量、小数、零增量、超出安全整数的每日数值、不存在或太远的日期、超长与保留的标签都被丢弃，当天别的数照常落盘；每日数值可以为负", async () => {
        const scene = await open(fresh(), {"test.v": {"test.v.c": counterMetric(), "test.v.l": labeledMetric("open"), "test.v.d": dailyMetric(), "test.v.dl": dailyMetric(["a"])}});
        const stats = scene.stats("test.v");
        for (const bad of [Number.NaN, Number.POSITIVE_INFINITY, -1, 1.5, 0, 1_000_000_001]) stats.count("test.v.c", bad);
        stats.count("test.v.c", "3" as unknown as number);
        stats.countLabeled("test.v.l", "x".repeat(129));
        stats.countLabeled("test.v.l", "");
        stats.countLabeled("test.v.l", "$overflow");
        for (const bad of ["2026-13-40", "2026-02-30", "2027-01-01", "2025-10-22", "2025-10-01", "26-11-27", "2026-11-29"]) stats.daily("test.v.d", bad, 5);
        stats.daily("test.v.d", TODAY, -(Number.MAX_SAFE_INTEGER + 1));
        stats.daily("test.v.d", TODAY, 0.5);
        stats.daily("test.v.d", TODAY, 1, "a");
        stats.daily("test.v.dl", TODAY, 1);
        // 合格的边界：最大增量、今天后 1 天、今天前 400 天（再早一天的 2025-10-22 在上面被丢弃）、零值、最小的负值。
        stats.count("test.v.c", 1_000_000_000);
        stats.countLabeled("test.v.l", "x".repeat(128));
        stats.daily("test.v.d", "2026-11-28", 0);
        stats.daily("test.v.d", "2025-10-23", 3);
        stats.daily("test.v.dl", TODAY, 2, "a");
        stats.daily("test.v.dl", "2025-10-23", -Number.MAX_SAFE_INTEGER, "a");
        scene.flush();
        expect(await day(scene)).toEqual({"test.v.c": {"": 1_000_000_000}, "test.v.l": {["x".repeat(128)]: 1}, "test.v.dl": {a: 2}});
        expect(await day(scene, "2026-11-28")).toEqual({"test.v.d": {"": 0}});
        expect(await day(scene, "2025-10-23")).toEqual({"test.v.d": {"": 3}, "test.v.dl": {a: -Number.MAX_SAFE_INTEGER}});
        expect(scene.reader.status().dropped).toBe(7 + 3 + 7 + 4);
    });

    test("输出 2：开放标签每天至多 50 个取值，之后的记到 $overflow（与列表模式的 other 分开）；重启后同一天仍封顶，已有的取值照常加", async () => {
        const path = fresh();
        const metrics = {"test.o": {"test.o.open": labeledMetric("open"), "test.o.list": labeledMetric(["a"])}};
        const first = await open(path, metrics);
        for (let index = 0; index < 51; index += 1) first.stats("test.o").countLabeled("test.o.open", `v${String(index)}`);
        first.stats("test.o").countLabeled("test.o.open", "other");
        first.stats("test.o").countLabeled("test.o.list", "b");
        first.flush();
        const before = await day(first);
        expect(Object.keys(before["test.o.open"]!)).toHaveLength(51);
        expect(before["test.o.open"]).toMatchObject({v0: 1, v49: 1, $overflow: 2});
        expect(before["test.o.open"]!["v50"]).toBeUndefined();
        expect(before["test.o.list"]).toEqual({other: 1});
        await close(first);

        const second = await open(path, metrics);
        second.stats("test.o").countLabeled("test.o.open", "fresh");
        second.stats("test.o").countLabeled("test.o.open", "v3", 5);
        second.flush();
        const after = await day(second);
        expect(Object.keys(after["test.o.open"]!)).toHaveLength(51);
        expect(after["test.o.open"]).toMatchObject({v3: 6, $overflow: 3});
        expect(after["test.o.open"]!["fresh"]).toBeUndefined();
        // 第二天重新计。
        second.world.clock.advance(24 * HOUR);
        second.stats("test.o").countLabeled("test.o.open", "fresh");
        second.flush();
        expect(await day(second, "2026-11-28")).toEqual({"test.o.open": {fresh: 1}});
    });

    test("输出 2：对象原型上的名字（__proto__、constructor、toString、hasOwnProperty）是普通标签：合并进已有记录时计数相加、每日数值覆盖，重启后照样，统计不降级", async () => {
        const path = fresh();
        const names = ["__proto__", "constructor", "toString", "hasOwnProperty"];
        const metrics = {"test.p": {"test.p.open": labeledMetric("open"), "test.p.list": labeledMetric(names), "test.p.daily": dailyMetric("open")}};
        const each = (value: number): Record<string, number> => Object.fromEntries(names.map((name) => [name, value]));
        const first = await open(path, metrics);
        for (const name of names) {
            first.stats("test.p").countLabeled("test.p.open", name, 2);
            first.stats("test.p").countLabeled("test.p.list", name);
            first.stats("test.p").daily("test.p.daily", TODAY, 3, name);
        }
        first.flush();
        // 第二批合并进第一批写下的日记录。
        for (const name of names) {
            first.stats("test.p").countLabeled("test.p.open", name);
            first.stats("test.p").daily("test.p.daily", TODAY, 4, name);
        }
        first.flush();
        const expected = {"test.p.open": each(3), "test.p.list": each(1), "test.p.daily": each(4)};
        expect(await day(first)).toEqual(expected);
        // 经远程读（窗口）交回的也是自有标签。
        const remote = ok(await (await first.world.window("p1")).remote.use(statsReadContract).day({day: TODAY}));
        expect(remote.metrics).toEqual(expected);
        expect(Object.keys(remote.metrics["test.p.open"]!).sort()).toEqual([...names].sort());
        expect(first.reader.status()).toMatchObject({state: "available", dropped: 0, undercounted: 0});
        await close(first);

        const second = await open(path, metrics);
        second.stats("test.p").countLabeled("test.p.open", "constructor", 10);
        second.stats("test.p").countLabeled("test.p.open", "__proto__", 10);
        second.stats("test.p").daily("test.p.daily", TODAY, -1, "toString");
        second.flush();
        expect(await day(second)).toEqual({...expected, "test.p.open": {...each(3), constructor: 13, ["__proto__"]: 13}, "test.p.daily": {...each(4), toString: -1}});
        expect(second.reader.status()).toMatchObject({state: "available", dropped: 0, undercounted: 0});
    });

    test("输出 4：23:59 记的数落在当天，过了午夜记的落在第二天（按记数那一刻的本机日，不按写入时刻）", async () => {
        const scene = await open(fresh(), {"test.m": {"test.m.c": counterMetric()}}, {now: new Date(2026, 10, 27, 23, 59, 58).getTime()});
        scene.stats("test.m").count("test.m.c");
        scene.world.clock.advance(3000);
        scene.stats("test.m").count("test.m.c", 2);
        scene.flush();
        expect(ok(await scene.reader.range("2026-11-26", "2026-11-29"))).toEqual([
            {day: "2026-11-27", metrics: {"test.m.c": {"": 1}}},
            {day: "2026-11-28", metrics: {"test.m.c": {"": 2}}},
        ]);
    });

    test("状态与转换：服务端停止时写最后一批，重启后读得到", async () => {
        const path = fresh();
        const first = await open(path, {"test.s": {"test.s.c": counterMetric()}});
        first.stats("test.s").count("test.s.c", 3);
        await close(first);
        const second = await open(path, {"test.s": {"test.s.c": counterMetric()}});
        expect(await day(second)).toEqual({"test.s.c": {"": 3}});
    });

    test("一个声明者一天的数超过记录上限（too-large）：只丢它这一份并记一条诊断，同一批里别的声明者照常落盘，统计不降级", async () => {
        const labels = Array.from({length: 50}, (_, index) => `${String(index).padStart(3, "0")}${"l".repeat(125)}`);
        const big = Object.fromEntries(Array.from({length: 40}, (_, index) => [`test.big.m${String(index)}`, labeledMetric(labels)]));
        const scene = await open(fresh(), {"test.big": big, "test.small": {"test.small.c": counterMetric()}});
        for (const metric of Object.keys(big)) for (const label of labels) scene.stats("test.big").countLabeled(metric, label);
        scene.stats("test.small").count("test.small.c");
        scene.flush();
        expect(await day(scene)).toEqual({"test.small.c": {"": 1}});
        expect(scene.world.events("stats.too-large")).toHaveLength(1);
        expect(scene.world.events("stats.too-large")[0]?.data).toMatchObject({plugin: "test.big", day: TODAY});
        expect(scene.reader.status()).toEqual({state: "available", dropped: 40 * 50, undercounted: 0, clearedAt: null});
    });

    test("时序：声明登记之前的记数被丢弃；声明者停用之后不再收，已有的数照样能读", async () => {
        const scene = await open(fresh(), {});
        const sinks = new Map<string, StatsService>();
        const early = scene.world.hub.root.createChild("early");
        expect(scene.world.hub.plugins.register(declarer("test.late", {}, sinks), {scope: early})).toMatchObject({status: "accepted"});
        expect(await scene.world.hub.plugins.activate({plugin: "test.late", entry: "server"})).toMatchObject({status: "activated"});
        sinks.get("test.late")!.count("test.late.c");
        await early.close();

        const declared = scene.world.hub.root.createChild("declared");
        expect(scene.world.hub.plugins.register(declarer("test.late", {"test.late.c": counterMetric()}, sinks), {scope: declared})).toMatchObject({status: "accepted"});
        expect(await scene.world.hub.plugins.activate({plugin: "test.late", entry: "server"})).toMatchObject({status: "activated"});
        sinks.get("test.late")!.count("test.late.c", 2);
        scene.flush();
        expect(await day(scene)).toEqual({"test.late.c": {"": 2}});
        await declared.close();

        const again = scene.world.hub.root.createChild("again");
        expect(scene.world.hub.plugins.register(declarer("test.late", {}, sinks), {scope: again})).toMatchObject({status: "accepted"});
        expect(await scene.world.hub.plugins.activate({plugin: "test.late", entry: "server"})).toMatchObject({status: "activated"});
        sinks.get("test.late")!.count("test.late.c", 5);
        scene.flush();
        expect(await day(scene)).toEqual({"test.late.c": {"": 2}});
        expect(scene.reader.status().dropped).toBe(2);
    });

    test("时序：声明者不在插件清单里（重启时没装它），它的指标不收，已有的数照样能读", async () => {
        const path = fresh();
        const first = await open(path, {"test.g": {"test.g.c": counterMetric()}, "test.h": {"test.h.c": counterMetric()}});
        first.stats("test.g").count("test.g.c", 2);
        await close(first);
        const second = await open(path, {"test.h": {"test.h.c": counterMetric()}});
        second.stats("test.h").count("test.g.c");
        second.flush();
        expect(await day(second)).toEqual({"test.g.c": {"": 2}});
        expect(second.reader.status().dropped).toBe(1);
        // 按指标过滤时它已经不是声明过的指标。
        expect(await second.reader.range(TODAY, TODAY, ["test.g.c"])).toEqual({ok: false, code: "metric_unknown", metric: "test.g.c"});
    });
});

describe("只读接口", () => {
    test("输出 16：range 按日期列出有数的日子（没数的不列），可按指标过滤；day 读一个空日子得到空集合", async () => {
        const scene = await open(fresh(), {"test.r": {"test.r.a": counterMetric(), "test.r.b": counterMetric()}});
        scene.stats("test.r").count("test.r.a");
        scene.stats("test.r").count("test.r.b", 2);
        scene.world.clock.advance(48 * HOUR);
        scene.stats("test.r").count("test.r.a", 3);
        scene.flush();
        expect(ok(await scene.reader.range("2026-11-01", "2026-12-31"))).toEqual([
            {day: "2026-11-27", metrics: {"test.r.a": {"": 1}, "test.r.b": {"": 2}}},
            {day: "2026-11-29", metrics: {"test.r.a": {"": 3}}},
        ]);
        expect(ok(await scene.reader.range("2026-11-28", "2026-11-29", ["test.r.b"]))).toEqual([]);
        expect(ok(await scene.reader.range("2026-11-27", "2026-11-29", ["test.r.b"]))).toEqual([{day: "2026-11-27", metrics: {"test.r.b": {"": 2}}}]);
        expect(await scene.reader.day("2026-11-28")).toEqual({ok: true, value: {day: "2026-11-28", metrics: {}}});
        expect(await scene.reader.range(TODAY, TODAY, ["test.r.none"])).toEqual({ok: false, code: "metric_unknown", metric: "test.r.none"});
        // 一个从没写过数的状态根。
        const empty = await open(fresh(), {});
        expect(await empty.reader.range("2026-01-01", "2026-12-31")).toEqual({ok: true, value: []});
        expect(await empty.reader.day(TODAY)).toEqual({ok: true, value: {day: TODAY, metrics: {}}});
    });

    test("失败码 invalid_day：格式对、日期不存在，或 from 晚于 to 时，只读接口与远程读都报它，不抛错", async () => {
        const scene = await open(fresh(), {"test.i": {"test.i.c": counterMetric()}});
        expect(await scene.reader.day("2026-02-30")).toMatchObject({ok: false, code: "invalid_day"});
        expect(await scene.reader.range("2026-11-01", "2026-11-31")).toMatchObject({ok: false, code: "invalid_day"});
        expect(await scene.reader.range("2026-02-30", "2026-11-30")).toMatchObject({ok: false, code: "invalid_day"});
        expect(await scene.reader.range("2026-11-30", "2026-11-01")).toMatchObject({ok: false, code: "invalid_day"});
        const read = (await scene.world.window("wi")).remote.use(statsReadContract);
        expect(await read.day({day: "2026-02-30"})).toMatchObject({ok: false, code: "invalid_day", detail: {detail: expect.any(String)}});
        expect(await read.range({from: "2026-11-30", to: "2026-11-01"})).toMatchObject({ok: false, code: "invalid_day"});
        expect(await read.range({from: "2026-11-01", to: "2026-11-31"})).toMatchObject({ok: false, code: "invalid_day"});
        // 同一天的 from 与 to 合格。
        expect(await read.range({from: TODAY, to: TODAY})).toEqual({ok: true, value: []});
    });

    test("输出 16：读到的是已经落盘的数，正在攒的还没出现", async () => {
        const scene = await open(fresh(), {"test.p": {"test.p.c": counterMetric()}});
        scene.stats("test.p").count("test.p.c");
        expect(await day(scene)).toEqual({});
        scene.flush();
        expect(await day(scene)).toEqual({"test.p.c": {"": 1}});
    });

    test("远程合同 nbook.stats/read：窗口读 range、day、status，失败码原样交回", async () => {
        const scene = await open(fresh(), {"test.w": {"test.w.c": counterMetric()}});
        scene.stats("test.w").count("test.w.c", 4);
        scene.flush();
        const read = (await scene.world.window("w1")).remote.use(statsReadContract);
        expect(await read.range({from: TODAY, to: TODAY})).toEqual({ok: true, value: [{day: TODAY, metrics: {"test.w.c": {"": 4}}}]});
        expect(await read.day({day: "2026-11-01"})).toEqual({ok: true, value: {day: "2026-11-01", metrics: {}}});
        expect(await read.status({})).toEqual({ok: true, value: {state: "available", dropped: 0, undercounted: 0, clearedAt: null}});
        expect(await read.range({from: TODAY, to: TODAY, metrics: ["test.w.none"]})).toMatchObject({ok: false, code: "metric_unknown", detail: {metric: "test.w.none"}});
    });
});

describe("降级", () => {
    test("输出 11、验收 4：统计写不进去时降级、这一批记为少计；同一实例里别的插件的存储写入照常成功；之后写成功回到可用", async () => {
        const faults: StorageFaults = noFaults();
        let other: StorageService | null = null;
        const otherPlugin: PluginDefinition = {id: "test.other", entries: [defineEntry({id: "server", location: "server", activationEvents: ["onStartup"], dependencies: [{key: storageKey}], activate: (context) => {
            other = context.services.require(storageKey);
            return {};
        }})]};
        const scene = await open(fresh(), {"test.f": {"test.f.c": counterMetric()}}, {storage: faultyStorage(faults), plugins: [otherPlugin]});
        scene.stats("test.f").count("test.f.c");
        scene.flush();
        expect(await day(scene)).toEqual({"test.f.c": {"": 1}});

        faults.writes = "all";
        scene.stats("test.f").count("test.f.c", 5);
        scene.stats("test.f").count("test.f.c", 5);
        scene.flush();
        expect(await day(scene)).toEqual({"test.f.c": {"": 1}});
        expect(scene.reader.status()).toEqual({state: "degraded", dropped: 0, undercounted: 2, clearedAt: null});
        expect(scene.world.events("stats.write-failed")).toHaveLength(1);
        // 别的插件经同一个存储插件写自己的记录：真实写入，照常成功。
        const record = defineRecord({key: "notes", scope: "user", locality: "shared", version: 1, schema: Type.Object({n: Type.Integer()})});
        const opened = await other!.open(record);
        if (!opened.ok) throw new Error(opened.detail);
        expect(await opened.handle.update(() => ({n: 1}))).toMatchObject({ok: true, value: {n: 1}});
        expect(await opened.handle.read()).toMatchObject({status: "ok", value: {n: 1}});

        faults.writes = null;
        scene.stats("test.f").count("test.f.c", 2);
        scene.flush();
        expect(await day(scene)).toEqual({"test.f.c": {"": 3}});
        expect(scene.reader.status()).toEqual({state: "available", dropped: 0, undercounted: 2, clearedAt: null});
        expect(scene.world.events("stats.recovered")).toHaveLength(1);
    });

    test("失败码 stats_unavailable：存储读不了时只读接口与远程读都报它，不抛错", async () => {
        const faults = noFaults();
        const scene = await open(fresh(), {"test.u": {"test.u.c": counterMetric()}}, {storage: faultyStorage(faults)});
        scene.stats("test.u").count("test.u.c");
        scene.flush();
        expect(await day(scene)).toEqual({"test.u.c": {"": 1}});
        faults.reads = true;
        const read = (await scene.world.window("w2")).remote.use(statsReadContract);
        expect(await scene.reader.day(TODAY)).toMatchObject({ok: false, code: "stats_unavailable"});
        expect(await read.range({from: TODAY, to: TODAY})).toMatchObject({ok: false, code: "stats_unavailable"});
        expect(await read.day({day: TODAY})).toMatchObject({ok: false, code: "stats_unavailable"});
        faults.reads = false;
        expect(await day(scene)).toEqual({"test.u.c": {"": 1}});
    });

    test("先写 stats.meta 再写日记录：stats.meta 写不进去时这一批的日记录一条也不写", async () => {
        const faults = noFaults();
        faults.writes = ["stats.meta"];
        const scene = await open(fresh(), {"test.k": {"test.k.c": counterMetric()}}, {storage: faultyStorage(faults)});
        scene.stats("test.k").count("test.k.c");
        scene.flush();
        expect(await scene.reader.range(TODAY, TODAY)).toEqual({ok: true, value: []});
        expect(scene.reader.status()).toMatchObject({state: "degraded", undercounted: 1});
        expect(dayRows(scene.world.stateRoot)).toEqual({});
    });
});

describe("存储包装", () => {
    test("替身与真实实现对过契约：不开故障时统计落下的记录与真实存储一致；开着故障时别的插件拿到的是真实存储", async () => {
        const run = async (storage?: PluginDefinition): Promise<{readonly days: unknown; readonly rows: Record<string, unknown>}> => {
            const scene = await open(fresh(), {"test.q": {"test.q.c": counterMetric(), "test.q.l": labeledMetric("open"), "test.q.d": dailyMetric()}}, storage === undefined ? {} : {storage});
            scene.stats("test.q").count("test.q.c", 3);
            scene.stats("test.q").countLabeled("test.q.l", "x");
            scene.stats("test.q").daily("test.q.d", "2026-11-26", 8);
            scene.flush();
            scene.stats("test.q").count("test.q.c");
            scene.flush();
            const days = ok(await scene.reader.range("2026-11-01", "2026-11-30"));
            const cleared = await scene.world.window(`c${String(counter)}`);
            expect(await cleared.remote.use(statsAdminContract).clear({})).toMatchObject({ok: true});
            return {days, rows: dayRows(scene.world.stateRoot)};
        };
        expect(await run(faultyStorage(noFaults()))).toEqual(await run());

        const faults: StorageFaults = {writes: "all", reads: true, removesLeft: 0};
        let other: StorageService | null = null;
        const otherPlugin: PluginDefinition = {id: "test.other", entries: [defineEntry({id: "server", location: "server", activationEvents: ["onStartup"], dependencies: [{key: storageKey}], activate: (context) => {
            other = context.services.require(storageKey);
            return {};
        }})]};
        await open(fresh(), {}, {storage: faultyStorage(faults), plugins: [otherPlugin]});
        const record = defineRecord({key: "notes", scope: "user", locality: "shared", version: 1, keyed: true, schema: Type.Object({n: Type.Integer()})});
        const opened = await other!.open(record, "a");
        if (!opened.ok) throw new Error(opened.detail);
        const saved = await opened.handle.save({n: 1}, {expect: null});
        expect(saved).toMatchObject({ok: true});
        expect(await opened.handle.read()).toMatchObject({status: "ok", value: {n: 1}});
        expect(await opened.handle.remove({expect: saved.ok ? saved.revision : null})).toMatchObject({ok: true});
        expect(await opened.handle.read()).toMatchObject({status: "missing"});
    });
});

describe("清除", () => {
    test("输出 14：清除之后读不到任何数，clearedAt 作为“上次清除”的记录在重启后还在（不拦重启后送来的批，见 sender.test.ts）；之后的记数从零开始", async () => {
        const path = fresh();
        const metrics = {"test.x": {"test.x.c": counterMetric(), "test.x.d": dailyMetric()}};
        const first = await open(path, metrics);
        first.stats("test.x").count("test.x.c", 2);
        first.stats("test.x").daily("test.x.d", "2026-11-20", 7);
        first.flush();
        expect(ok(await first.reader.range("2026-11-01", "2026-11-30"))).toHaveLength(2);
        const admin = (await first.world.window("a1")).remote.use(statsAdminContract);
        expect(await admin.clear({})).toEqual({ok: true, value: {clearedAt: NOON + FLUSH_DELAY_MS}});
        expect(await first.reader.range("2026-01-01", "2026-12-31")).toEqual({ok: true, value: []});
        expect(first.reader.status().clearedAt).toBe(NOON + FLUSH_DELAY_MS);
        expect(dayRows(first.world.stateRoot)).toEqual({});
        await close(first);

        const second = await open(path, metrics);
        expect(second.reader.status().clearedAt).toBe(NOON + FLUSH_DELAY_MS);
        expect(await second.reader.range("2026-01-01", "2026-12-31")).toEqual({ok: true, value: []});
        second.stats("test.x").count("test.x.c");
        second.flush();
        expect(await day(second)).toEqual({"test.x.c": {"": 1}});
    });

    test("清除屏障：清除时服务端内存里还在攒的一批被丢弃，之后写入与停止时都不会冒出来", async () => {
        const path = fresh();
        const metrics = {"test.y": {"test.y.c": counterMetric()}};
        const first = await open(path, metrics);
        first.stats("test.y").count("test.y.c", 9);
        const admin = (await first.world.window("a2")).remote.use(statsAdminContract);
        expect(await admin.clear({})).toMatchObject({ok: true});
        first.flush();
        expect(await first.reader.range("2026-01-01", "2026-12-31")).toEqual({ok: true, value: []});
        expect(first.reader.status().dropped).toBe(1);
        await close(first);
        const second = await open(path, metrics);
        expect(await second.reader.range("2026-01-01", "2026-12-31")).toEqual({ok: true, value: []});
    });

    test("清除中途失败报 stats_unavailable，可以重跑；重跑删干净，旧的数不会在之后的记数里冒出来", async () => {
        const faults = noFaults();
        const scene = await open(fresh(), {"test.z": {"test.z.c": counterMetric(), "test.z.d": dailyMetric()}}, {storage: faultyStorage(faults)});
        scene.stats("test.z").count("test.z.c", 4);
        scene.stats("test.z").daily("test.z.d", "2026-11-20", 1);
        scene.stats("test.z").daily("test.z.d", "2026-11-22", 1);
        scene.flush();
        // 排在写入之后的读：等这一批落盘再看库。
        expect(await day(scene)).toEqual({"test.z.c": {"": 4}});
        expect(Object.keys(dayRows(scene.world.stateRoot))).toHaveLength(3);
        faults.removesLeft = 1;
        const admin = (await scene.world.window("a3")).remote.use(statsAdminContract);
        expect(await admin.clear({})).toMatchObject({ok: false, code: "stats_unavailable"});
        expect(Object.keys(dayRows(scene.world.stateRoot))).toHaveLength(2);
        faults.removesLeft = Number.POSITIVE_INFINITY;
        expect(await admin.clear({})).toMatchObject({ok: true});
        expect(dayRows(scene.world.stateRoot)).toEqual({});
        scene.stats("test.z").count("test.z.c");
        scene.stats("test.z").daily("test.z.d", "2026-11-22", 5);
        scene.flush();
        expect(ok(await scene.reader.range("2026-11-01", "2026-11-30"))).toEqual([
            {day: "2026-11-22", metrics: {"test.z.d": {"": 5}}},
            {day: TODAY, metrics: {"test.z.c": {"": 1}}},
        ]);
    });

    test("清除删到一半失败后停掉、同一状态根重启：激活时先删完剩下的，之后同一天同一声明者的记数只有新数", async () => {
        const path = fresh();
        const metrics = {"test.r1": {"test.r1.c": counterMetric(), "test.r1.d": dailyMetric()}};
        const faults = noFaults();
        const first = await open(path, metrics, {storage: faultyStorage(faults)});
        first.stats("test.r1").count("test.r1.c", 4);
        first.stats("test.r1").daily("test.r1.d", "2026-11-20", 1);
        first.flush();
        expect(await day(first)).toEqual({"test.r1.c": {"": 4}});
        faults.removesLeft = 1;
        const admin = (await first.world.window("a4")).remote.use(statsAdminContract);
        expect(await admin.clear({})).toMatchObject({ok: false, code: "stats_unavailable"});
        // 删掉了 11-20 那条，今天那条还在。
        expect(Object.keys(dayRows(first.world.stateRoot))).toHaveLength(1);
        await close(first);

        const second = await open(path, metrics);
        expect(dayRows(second.world.stateRoot)).toEqual({});
        expect(second.reader.status().state).toBe("available");
        second.stats("test.r1").count("test.r1.c");
        second.flush();
        expect(ok(await second.reader.range("2026-11-01", "2026-11-30"))).toEqual([{day: TODAY, metrics: {"test.r1.c": {"": 1}}}]);
    });

    test("清除删到一半失败、重启时仍删不完：统计以降级开始；之后能删完时，下一批写入先删完剩下的并回到可用，清除前的数不复活", async () => {
        const path = fresh();
        const metrics = {"test.r4": {"test.r4.c": counterMetric(), "test.r4.d": dailyMetric()}};
        const first = noFaults();
        const one = await open(path, metrics, {storage: faultyStorage(first)});
        one.stats("test.r4").count("test.r4.c", 4);
        one.stats("test.r4").daily("test.r4.d", "2026-11-20", 1);
        one.flush();
        expect(await day(one)).toEqual({"test.r4.c": {"": 4}});
        first.removesLeft = 1;
        const admin = (await one.world.window("a7")).remote.use(statsAdminContract);
        expect(await admin.clear({})).toMatchObject({ok: false, code: "stats_unavailable"});
        await close(one);

        // 重启时存储还是删不掉：激活照常成功，统计以降级开始，没删完的那条今天的记录还在库里。
        const second = noFaults();
        second.removesLeft = 0;
        const two = await open(path, metrics, {storage: faultyStorage(second)});
        expect(two.reader.status().state).toBe("degraded");
        expect(Object.keys(dayRows(two.world.stateRoot))).toHaveLength(1);
        // 存储恢复：下一批写入之前先删完剩下的，旧的 4 不会合并进新数，统计回到可用。
        second.removesLeft = Number.POSITIVE_INFINITY;
        two.stats("test.r4").count("test.r4.c");
        two.flush();
        expect(ok(await two.reader.range("2026-11-01", "2026-11-30"))).toEqual([{day: TODAY, metrics: {"test.r4.c": {"": 1}}}]);
        expect(two.reader.status().state).toBe("available");
    });

    test("清除删到一半失败后时钟回拨几天再重启：续删按开始清除时定下的范围删完，之后记数、时钟走回原来的日子，旧数都不出现", async () => {
        const path = fresh();
        const metrics = {"test.r3": {"test.r3.c": counterMetric(), "test.r3.d": dailyMetric()}};
        const faults = noFaults();
        const first = await open(path, metrics, {storage: faultyStorage(faults)});
        first.stats("test.r3").count("test.r3.c", 4);
        first.stats("test.r3").daily("test.r3.d", "2026-11-20", 1);
        first.stats("test.r3").daily("test.r3.d", "2026-11-28", 2);
        first.flush();
        expect(await day(first)).toEqual({"test.r3.c": {"": 4}});
        faults.removesLeft = 1;
        const admin = (await first.world.window("a6")).remote.use(statsAdminContract);
        expect(await admin.clear({})).toMatchObject({ok: false, code: "stats_unavailable"});
        // 删掉了 11-20 那条，今天与明天的还在。
        expect(Object.keys(dayRows(first.world.stateRoot))).toHaveLength(2);
        await close(first);

        // 系统日期回拨到三天前（11-24）。
        const second = await open(path, metrics, {now: NOON - 3 * 24 * HOUR});
        expect(dayRows(second.world.stateRoot)).toEqual({});
        expect(second.reader.status().state).toBe("available");
        second.stats("test.r3").count("test.r3.c");
        second.flush();
        expect(ok(await second.reader.range("2026-11-01", "2026-11-30"))).toEqual([{day: "2026-11-24", metrics: {"test.r3.c": {"": 1}}}]);
        // 时钟走回 11-27：读的范围盖到 11-28，旧的两天仍是空的。
        second.world.clock.advance(3 * 24 * HOUR);
        second.stats("test.r3").count("test.r3.c", 2);
        second.flush();
        expect(ok(await second.reader.range("2026-11-01", "2026-11-30"))).toEqual([
            {day: "2026-11-24", metrics: {"test.r3.c": {"": 1}}},
            {day: TODAY, metrics: {"test.r3.c": {"": 2}}},
        ]);
    });

    test("清除删到一半失败后不重跑、接着记数：写这一批之前先删完剩下的，旧数不会合并进新数", async () => {
        const faults = noFaults();
        const scene = await open(fresh(), {"test.r2": {"test.r2.c": counterMetric()}}, {storage: faultyStorage(faults)});
        scene.stats("test.r2").count("test.r2.c", 4);
        scene.world.clock.advance(24 * HOUR);
        scene.stats("test.r2").count("test.r2.c", 2);
        scene.flush();
        // 排在写入之后的读：等两批都落盘再看库。
        expect(await day(scene, "2026-11-28")).toEqual({"test.r2.c": {"": 2}});
        expect(Object.keys(dayRows(scene.world.stateRoot))).toHaveLength(2);
        faults.removesLeft = 1;
        const admin = (await scene.world.window("a5")).remote.use(statsAdminContract);
        expect(await admin.clear({})).toMatchObject({ok: false, code: "stats_unavailable"});
        faults.removesLeft = Number.POSITIVE_INFINITY;
        scene.stats("test.r2").count("test.r2.c");
        scene.flush();
        expect(ok(await scene.reader.range("2026-11-01", "2026-11-30"))).toEqual([{day: "2026-11-28", metrics: {"test.r2.c": {"": 1}}}]);
        expect(Object.keys(dayRows(scene.world.stateRoot))).toHaveLength(1);
    });
});
