/**
 * 窗口里的送数端（docs/specs/stats/local.md 输出 3、12、“状态与转换”的收口与清除）：服务端与窗口都是真实的内核实例，经进程内
 * 链路与路由连上（帧经 JSON 编解码），服务端装真实的诊断、`nbook.storage` 与 `nbook.stats`，窗口装统计的浏览器入口。两边共用一个
 * 手动时钟：送数的 5 秒、送数的超时、服务端 5 秒一写都按它。真实项目子进程里的同类用例在 `project-child.test.ts`。
 */

import {afterAll, afterEach, beforeAll, describe, expect, test} from "bun:test";
import {rm} from "node:fs/promises";
import {join} from "node:path";

import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {ActivationContext, ContributionDeclaration, PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {FLUSH_DELAY_MS} from "./backend/engine";
import {PUSH_TIMEOUT_MS, SEND_AT_ITEMS, SEND_DELAY_MS} from "./client/sender";
import {MAX_OPEN_LABELS_PER_DAY, MAX_PUSH_ITEMS, METRICS_POINT, OVERFLOW_LABEL, statsAdminContract, statsKey, statsReadContract, statsRecordContract} from "./shared/contracts";
import type {MetricDeclaration, StatsBatch, StatsDay, StatsService} from "./shared/contracts";
import {NOON, statsWorld} from "./testing/world";
import type {StatsWorld, StatsWorldOptions} from "./testing/world";

let root = "";
let counter = 0;
const worlds: StatsWorld[] = [];
beforeAll(async () => {
    root = await createTestTmpRoot("neuro-book-stats", "sender");
});
afterEach(async () => {
    for (const world of worlds.splice(0)) await world.close();
});
afterAll(async () => {
    if (root !== "") await rm(root, {recursive: true, force: true});
});

const TODAY = "2026-11-27";
const PLUGIN = "test.win";
const SAVED = "test.win.saved";
const KIND = "test.win.kind";
const WORDS = "test.win.words";
const PAGES = "test.win.pages";

const text = (key: string) => ({kind: "text", key}) as const;
const declarations: Readonly<Record<string, MetricDeclaration>> = {
    [SAVED]: {kind: "counter", title: text("t"), description: text("d")},
    [KIND]: {kind: "labeled", title: text("t"), description: text("d"), labels: "open"},
    [WORDS]: {kind: "daily", title: text("t"), description: text("d")},
    [PAGES]: {kind: "daily", title: text("t"), description: text("d"), labels: "open"},
};
const contributions: ContributionDeclaration[] = Object.entries(declarations).map(([id, declaration]) => ({capability: METRICS_POINT, id, declaration}));

/** 窗口里记数的插件：激活时把自己的记数门面与激活上下文交出来。指标是顶层声明，服务端装同名的只有声明的定义。 */
function recorder(sink: {stats?: StatsService; context?: ActivationContext}): PluginDefinition {
    return {id: PLUGIN, contributions, entries: [defineEntry({id: "browser", location: "browser", activationEvents: ["onStartup"], dependencies: [{key: statsKey}], activate: (context) => {
        sink.stats = context.services.require(statsKey);
        sink.context = context;
        return {};
    }})]};
}

/** 今天往前 `days` 天的本机日（负数是往后）。 */
const dayBefore = (days: number): string => {
    const at = new Date(2026, 10, 27 - days);
    return `${String(at.getFullYear())}-${String(at.getMonth() + 1).padStart(2, "0")}-${String(at.getDate()).padStart(2, "0")}`;
};

/** 让进程内链路上的投递与服务端的处理走完：它们都在微任务里，下一个宏任务开始时已经没有排着的了。不按时长等待。 */
const settled = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

/** 同一个 `path` 再开一次就是服务端重启。 */
async function scene(options: {readonly now?: number; readonly path?: string; readonly world?: Pick<StatsWorldOptions, "withoutStatsServer">} = {}) {
    const path = options.path ?? join(root, `w${String((counter += 1))}`);
    const world = await statsWorld(path, {plugins: [{id: PLUGIN, entries: [], contributions}], ...(options.now === undefined ? {} : {now: options.now}), ...options.world});
    worlds.push(world);
    const admin = await world.window("admin");
    const read = admin.remote.use(statsReadContract);
    const sink: {stats?: StatsService; context?: ActivationContext} = {};
    const window = await world.sender("browser-1", [recorder(sink)]);
    return {
        world,
        window,
        stats: sink.stats!,
        context: sink.context!,
        admin,
        /** 再起一个装着同一个记数插件的窗口。 */
        another: async (id: string) => {
            const other: {stats?: StatsService} = {};
            const opened = await world.sender(id, [recorder(other)]);
            return {window: opened, stats: other.stats!};
        },
        /** 服务端写下攒着的一批，然后读一个范围。 */
        range: async (from: string, to: string): Promise<StatsDay[]> => {
            world.clock.advance(FLUSH_DELAY_MS);
            const result = await read.range({from, to});
            if (!result.ok) throw new Error(JSON.stringify(result));
            return result.value;
        },
        /** 服务端写下攒着的一批，然后读某一天。 */
        day: async (at: string = TODAY): Promise<StatsDay["metrics"]> => {
            world.clock.advance(FLUSH_DELAY_MS);
            const result = await read.day({day: at});
            if (!result.ok) throw new Error(JSON.stringify(result));
            return result.value.metrics;
        },
        /** 不推时钟，读某一天已经落盘的。 */
        peek: async (at: string = TODAY): Promise<StatsDay["metrics"]> => {
            const result = await read.day({day: at});
            if (!result.ok) throw new Error(JSON.stringify(result));
            return result.value.metrics;
        },
        status: async () => {
            const result = await read.status({});
            if (!result.ok) throw new Error(JSON.stringify(result));
            return result.value;
        },
    };
}

describe("送数端（窗口）", () => {
    test("输出 3、验收 1：23:59 在窗口里记、00:00 之后才送达，算在前一天", async () => {
        const s = await scene({now: new Date(2026, 10, 26, 23, 59, 58).getTime()});
        s.stats.count(SAVED);
        s.stats.countLabeled(KIND, "x", 2);
        // 5 秒后才送：送达时服务端的本机日已经是 27 日。
        s.world.clock.advance(SEND_DELAY_MS);
        await settled();
        expect(await s.day("2026-11-26")).toEqual({[SAVED]: {"": 1}, [KIND]: {x: 2}});
        expect(await s.day(TODAY)).toEqual({});
    });

    test("攒满 200 条（合并之后）不等 5 秒就送", async () => {
        const s = await scene();
        // 200 个不同的日子是 200 条；同一个键的记数合并，不算条数。
        for (let index = 0; index < SEND_AT_ITEMS; index += 1) {
            s.stats.daily(WORDS, dayBefore(index), index + 1);
            s.stats.count(SAVED);
        }
        // 由计时器送（不在记数调用的栈里）：时间不前进也要让到点的计时器跑一次。
        s.world.clock.advance(0);
        await settled();
        const days = await s.range(dayBefore(SEND_AT_ITEMS), TODAY);
        expect(days).toHaveLength(SEND_AT_ITEMS);
        expect(days.at(-1)).toEqual({day: TODAY, metrics: {[SAVED]: {"": SEND_AT_ITEMS}, [WORDS]: {"": 1}}});
    });

    test("本地合并：同一个同步段里记 1500 次，全部落到服务端（计数相加，每日数值留最后一次）", async () => {
        const s = await scene();
        for (let index = 0; index < 1500; index += 1) {
            s.stats.count(SAVED);
            s.stats.countLabeled(KIND, "x", 2);
            s.stats.daily(WORDS, TODAY, index);
        }
        s.world.clock.advance(SEND_DELAY_MS);
        await settled();
        expect(await s.day()).toEqual({[SAVED]: {"": 1500}, [KIND]: {x: 3000}, [WORDS]: {"": 1499}});
        expect(s.window.events("stats.push-failed")).toEqual([]);
        expect(await s.status()).toMatchObject({dropped: 0, undercounted: 0});
    });

    test("合并后仍超过一批的上限就切成几批送，都落到服务端", async () => {
        const s = await scene();
        // 3 个标签 × 402 个日子 = 1206 条不同的键，超过 MAX_PUSH_ITEMS。
        const days = Array.from({length: 402}, (_, index) => dayBefore(index - 1));
        for (const at of days) for (const label of ["a", "b", "c"]) s.stats.daily(PAGES, at, 7, label);
        expect(days.length * 3).toBeGreaterThan(MAX_PUSH_ITEMS);
        await s.window.close();
        const read = await s.range(days.at(-1)!, days[0]!);
        expect(read).toHaveLength(days.length);
        for (const entry of read) expect(entry.metrics).toEqual({[PAGES]: {a: 7, b: 7, c: 7}});
        expect(s.window.events("stats.push-failed")).toEqual([]);
    });

    test("开放标签在送数端也封顶：一批里至多 50 个取值，之后的记到 $overflow；这一批因此只有 51 条，不提前送", async () => {
        const s = await scene();
        // 先让服务端的 5 秒一写排在送数端的 5 秒之前一毫秒：另一个窗口记一笔就关，服务端此刻收到、5 秒后写。
        const early = await s.another("browser-2");
        early.stats.count(SAVED);
        await early.window.close();
        s.world.clock.advance(1);
        const labels = Array.from({length: 250}, (_, index) => `l${String(index)}`);
        for (const label of labels) s.stats.countLabeled(KIND, label);
        // 不封顶时这里有 250 条，攒满 200 条会在这个计时器回调里送出去，赶上服务端下面这一写。
        s.world.clock.advance(0);
        await settled();
        s.world.clock.advance(FLUSH_DELAY_MS - 1);
        await settled();
        expect(await s.peek()).toEqual({[SAVED]: {"": 1}});
        s.world.clock.advance(1);
        await settled();
        const expected = Object.fromEntries(labels.slice(0, MAX_OPEN_LABELS_PER_DAY).map((label) => [label, 1]));
        expect(await s.day()).toEqual({[SAVED]: {"": 1}, [KIND]: {...expected, [OVERFLOW_LABEL]: labels.length - MAX_OPEN_LABELS_PER_DAY}});
        expect(await s.status()).toMatchObject({dropped: 0});
    });

    test("对象原型上的名字（__proto__、constructor、toString、hasOwnProperty）在送数端也是普通标签：本地合并、送到服务端都不丢不错", async () => {
        const s = await scene();
        const names = ["__proto__", "constructor", "toString", "hasOwnProperty"];
        for (const name of names) {
            s.stats.countLabeled(KIND, name);
            s.stats.countLabeled(KIND, name, 2);
            s.stats.daily(PAGES, TODAY, 1, name);
            s.stats.daily(PAGES, TODAY, 5, name);
        }
        s.world.clock.advance(SEND_DELAY_MS);
        await settled();
        const each = (value: number): Record<string, number> => Object.fromEntries(names.map((name) => [name, value]));
        const read = await s.day();
        expect(read).toEqual({[KIND]: each(3), [PAGES]: each(5)});
        expect(Object.keys(read[KIND]!).sort()).toEqual([...names].sort());
        expect(await s.status()).toMatchObject({state: "available", dropped: 0, undercounted: 0});
    });

    test("输出 12：送数的回应丢在路上（unknown-outcome）时不重发，服务端只收到一次；同一个失败码只留一条诊断，少计随下一批报给服务端", async () => {
        const s = await scene();
        s.window.loseRecordResults();
        s.stats.count(SAVED, 2);
        s.world.clock.advance(SEND_DELAY_MS);
        await settled();
        s.world.clock.advance(PUSH_TIMEOUT_MS);
        await settled();
        const failed = [{plugin: PLUGIN, failure: "unknown-outcome", cause: "timeout", calls: 1}];
        expect(s.window.events("stats.push-failed").map((record) => record.data)).toEqual(failed);
        // 再过一轮送数的间隔：没有重发。
        s.world.clock.advance(SEND_DELAY_MS);
        await settled();
        expect(await s.day()).toEqual({[SAVED]: {"": 2}});
        expect(await s.status()).toMatchObject({undercounted: 0});
        // 下一批的回应同样丢掉，但服务端收到了它，也收到了它带着的上一批的少计；这一批又是 unknown-outcome，不再留诊断。
        s.stats.count(SAVED, 3);
        s.world.clock.advance(SEND_DELAY_MS);
        await settled();
        s.world.clock.advance(PUSH_TIMEOUT_MS);
        await settled();
        expect(await s.day()).toEqual({[SAVED]: {"": 5}});
        expect(await s.status()).toMatchObject({undercounted: 1});
        expect(s.window.events("stats.push-failed").map((record) => record.data)).toEqual(failed);
    });

    test("输出 12：服务端不提供 nbook.stats/record（not-provided）时丢掉这一批，同一个失败码只留一条诊断", async () => {
        const s = await scene({world: {withoutStatsServer: true}});
        for (const by of [2, 3]) {
            s.stats.count(SAVED, by);
            s.stats.count(SAVED);
            s.world.clock.advance(SEND_DELAY_MS);
            await settled();
        }
        await s.window.close();
        expect(s.window.events("stats.push-failed").map((record) => record.data)).toEqual([expect.objectContaining({plugin: PLUGIN, failure: "not-provided", calls: 2})]);
    });

    test("输出 12：连不上服务端（unavailable）时丢掉这一批，同一个失败码只留一条诊断", async () => {
        const s = await scene();
        s.window.disconnect();
        // 等窗口的节点看到链路断开：之前发出的请求是结果不明，之后的才是 unavailable。
        await settled();
        for (const by of [2, 3]) {
            s.stats.count(SAVED, by);
            s.world.clock.advance(SEND_DELAY_MS);
            await settled();
        }
        await s.window.close();
        expect(s.window.events("stats.push-failed").map((record) => record.data)).toEqual([expect.objectContaining({plugin: PLUGIN, failure: "unavailable", calls: 1})]);
        expect(await s.day()).toEqual({});
    });

    test("状态与转换：窗口停止时门面释放，送数端不等 5 秒送出最后一批并等它结算，服务端读得到", async () => {
        const s = await scene();
        s.stats.count(SAVED, 3);
        s.stats.daily(WORDS, "2026-11-26", 120);
        await s.window.close();
        expect(await s.day()).toEqual({[SAVED]: {"": 3}});
        expect(await s.day("2026-11-26")).toEqual({[WORDS]: {"": 120}});
        expect(s.window.events("stats.push-failed")).toEqual([]);
    });

    test("状态与转换：插件在自己的收口里记数（例如关闭时交当天），门面释放前记下的照样送到服务端", async () => {
        const s = await scene();
        // 记数放在子作用域的资源里：内核先等子作用域收口，再释放本作用域上的资源（含统计门面），所以记数一定在门面释放之前。
        // 这时插件已经开始停止，内核的声明查询已经查不到它的顶层声明。
        const closing: PluginDefinition = {id: PLUGIN, contributions, entries: [defineEntry({id: "browser", location: "browser", activationEvents: ["onStartup"], dependencies: [{key: statsKey}], activate: (context) => {
            const stats = context.services.require(statsKey);
            context.scope.createChild("closing").register({kind: "test-closing", label: "closing", value: null, release: () => {
                stats.count(SAVED, 2);
                stats.daily(WORDS, TODAY, 7);
            }});
            return {};
        }})]};
        const window = await s.world.sender("browser-2", [closing]);
        await window.close();
        expect(await s.day()).toEqual({[SAVED]: {"": 2}, [WORDS]: {"": 7}});
        expect(await s.status()).toMatchObject({dropped: 0, undercounted: 0});
    });

    test("清除屏障：送数端清除前开始攒、清除后才送到的批整批拒收（清除后又记进同一批的也在内），只留一条诊断；清除之后开始攒的照常收", async () => {
        const s = await scene();
        const second = await s.another("browser-2");
        s.stats.count(SAVED, 4);
        second.stats.count(SAVED, 6);
        s.world.clock.advance(1);
        expect(await s.admin.remote.use(statsAdminContract).clear({})).toMatchObject({ok: true});
        const dropped = (await s.status()).dropped;
        // 清除之后记进同一批：这一批开始攒的时刻仍在清除之前。
        s.stats.count(SAVED, 1);
        s.world.clock.advance(SEND_DELAY_MS);
        await settled();
        expect((await s.status()).dropped).toBe(dropped + 3);
        expect(await s.day()).toEqual({});
        expect(s.world.events("stats.push-before-clear").map((record) => record.data)).toEqual([expect.objectContaining({plugin: PLUGIN})]);
        s.stats.count(SAVED, 5);
        s.world.clock.advance(SEND_DELAY_MS);
        await settled();
        expect(await s.day()).toEqual({[SAVED]: {"": 5}});
    });

    test("清除屏障只在服务端内存里：服务端重启后不拦，重启后的时钟比清除那一刻早（时钟回拨）也照收", async () => {
        const path = join(root, `w${String((counter += 1))}`);
        const first = await scene({path, now: NOON + 6 * 60 * 60 * 1000});
        const cleared = await first.admin.remote.use(statsAdminContract).clear({});
        if (!cleared.ok) throw new Error(JSON.stringify(cleared));
        worlds.splice(worlds.indexOf(first.world), 1);
        await first.world.close();

        const second = await scene({path, now: NOON});
        expect((await second.status()).clearedAt).toBe(cleared.value.clearedAt);
        second.stats.count(SAVED, 3);
        await second.window.close();
        expect(await second.day()).toEqual({[SAVED]: {"": 3}});
        expect(second.world.events("stats.push-before-clear")).toEqual([]);
    });

    test("插件 id 取自内核身份：不经统计插件代理、直接调 nbook.stats/record 的批整批拒收，即使指标是调用方自己声明的", async () => {
        const s = await scene();
        const push = s.context.remote.use(statsRecordContract).push;
        const batch: StatsBatch = {startedAt: s.world.clock.now(), dropped: 7, undercounted: 7, items: [{kind: "counter", metric: SAVED, day: TODAY, value: 5, calls: 2}]};
        expect(await push(batch)).toEqual({ok: true, value: null});
        expect(await push(batch)).toEqual({ok: true, value: null});
        // 两批的记数调用都算丢弃；它们带的本地计数不可信，不计入。
        expect(await s.status()).toMatchObject({dropped: 4, undercounted: 0});
        expect(s.world.events("stats.push-refused").map((record) => record.data)).toEqual([{plugin: PLUGIN, via: null, calls: 2}]);
        expect(await s.day()).toEqual({});
    });

    test("取值校验：远程合同的 schema 拒收坏值（invalid-input），窗口的门面在本地丢弃坏值；坏值都不进服务端，负的每日数值照收", async () => {
        const s = await scene();
        const push = s.context.remote.use(statsRecordContract).push;
        const item = {kind: "counter", metric: SAVED, day: TODAY, value: 1, calls: 1} as const;
        const batch = {startedAt: 0, dropped: 0, undercounted: 0} as const;
        const bad: unknown[] = [
            {...batch, items: [{...item, value: 0}]},
            {...batch, items: [{...item, value: 1.5}]},
            {...batch, items: [{...item, value: 1_000_000_001}]},
            {...batch, items: [{...item, day: "2026-1-1"}]},
            {...batch, items: [{...item, calls: 0}]},
            {...batch, items: [{kind: "counter", metric: SAVED, day: TODAY, value: 1}]},
            {...batch, items: [{kind: "labeled", metric: KIND, day: TODAY, label: "", value: 1, calls: 1}]},
            {...batch, items: [{kind: "labeled", metric: KIND, day: TODAY, label: "x".repeat(129), value: 1, calls: 1}]},
            {...batch, items: [{kind: "daily", metric: WORDS, day: TODAY, value: -(Number.MAX_SAFE_INTEGER + 1), calls: 1}]},
            {...batch, items: [{...item, plugin: "test.other"}]},
            {...batch, plugin: "test.other", items: [item]},
            {...batch, items: []},
            {...batch, items: Array.from({length: MAX_PUSH_ITEMS + 1}, () => item)},
            {...batch, dropped: -1, items: [item]},
            {...batch, undercounted: 0.5, items: [item]},
            {startedAt: 0, items: [item]},
        ];
        for (const batch of bad) {
            expect(await push(batch as never), JSON.stringify(batch).slice(0, 120)).toMatchObject({ok: false, code: "invalid-input"});
        }
        s.stats.count(SAVED, Number.NaN);
        s.stats.count(SAVED, -1);
        s.stats.countLabeled(KIND, "$overflow");
        s.stats.daily(WORDS, "2026-13-40", 1);
        s.stats.daily(WORDS, "2025-01-01", 1);
        s.stats.daily(WORDS, TODAY, Number.POSITIVE_INFINITY);
        s.stats.daily(WORDS, TODAY, -(Number.MAX_SAFE_INTEGER + 1));
        // 门面在本地丢弃的 7 次随下一批报给服务端；不是声明者的、方法与种类不符的也在本地丢弃。
        expect((await s.status()).dropped).toBe(0);
        s.stats.count(KIND);
        s.stats.count("test.other.saved");
        s.stats.count(SAVED);
        // 删得比写得多的那天净增为负：门面、合同与服务端都收下。
        s.stats.daily(WORDS, TODAY, -5);
        await s.window.close();
        expect(await s.day()).toEqual({[SAVED]: {"": 1}, [WORDS]: {"": -5}});
        expect((await s.status()).dropped).toBe(9);
    });
});
