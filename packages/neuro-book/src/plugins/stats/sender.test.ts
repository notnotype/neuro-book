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
import {MAX_PUSH_ITEMS, METRICS_POINT, statsAdminContract, statsKey, statsReadContract, statsRecordContract} from "./shared/contracts";
import type {MetricDeclaration, StatsDay, StatsService} from "./shared/contracts";
import {statsWorld} from "./testing/world";
import type {StatsWorld} from "./testing/world";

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

const text = (key: string) => ({kind: "text", key}) as const;
const declarations: Readonly<Record<string, MetricDeclaration>> = {
    [SAVED]: {kind: "counter", title: text("t"), description: text("d")},
    [KIND]: {kind: "labeled", title: text("t"), description: text("d"), labels: "open"},
    [WORDS]: {kind: "daily", title: text("t"), description: text("d")},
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

/** 让进程内链路上的投递与服务端的处理走完：它们都在微任务里，下一个宏任务开始时已经没有排着的了。不按时长等待。 */
const settled = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

async function scene(now?: number) {
    const world = await statsWorld(join(root, `w${String((counter += 1))}`), {plugins: [{id: PLUGIN, entries: [], contributions}], ...(now === undefined ? {} : {now})});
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
        /** 服务端写下攒着的一批，然后读某一天。 */
        day: async (at: string = TODAY): Promise<StatsDay["metrics"]> => {
            world.clock.advance(FLUSH_DELAY_MS);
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
        const s = await scene(new Date(2026, 10, 26, 23, 59, 58).getTime());
        s.stats.count(SAVED);
        s.stats.countLabeled(KIND, "x", 2);
        // 5 秒后才送：送达时服务端的本机日已经是 27 日。
        s.world.clock.advance(SEND_DELAY_MS);
        await settled();
        expect(await s.day("2026-11-26")).toEqual({[SAVED]: {"": 1}, [KIND]: {x: 2}});
        expect(await s.day(TODAY)).toEqual({});
    });

    test("攒满 200 条不等 5 秒就送", async () => {
        const s = await scene();
        for (let index = 0; index < SEND_AT_ITEMS; index += 1) s.stats.count(SAVED);
        // 由计时器送（不在记数调用的栈里）：时间不前进也要让到点的计时器跑一次。
        s.world.clock.advance(0);
        await settled();
        expect(await s.day()).toEqual({[SAVED]: {"": SEND_AT_ITEMS}});
    });

    test("输出 12：送数的回应丢在路上（unknown-outcome）时不重发，服务端只收到一次；这一批记一条诊断", async () => {
        const s = await scene();
        s.window.loseRecordResults();
        s.stats.count(SAVED, 2);
        s.world.clock.advance(SEND_DELAY_MS);
        await settled();
        s.world.clock.advance(PUSH_TIMEOUT_MS);
        await settled();
        expect(s.window.events("stats.push-failed").map((record) => record.data)).toEqual([{plugin: PLUGIN, failure: "unknown-outcome", cause: "timeout", calls: 1}]);
        // 再过一轮送数的间隔：没有重发。
        s.world.clock.advance(SEND_DELAY_MS);
        await settled();
        expect(await s.day()).toEqual({[SAVED]: {"": 2}});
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

    test("清除屏障：送数端清除前开始攒、清除后才送到的批被拒收；清除之后开始攒的照常收", async () => {
        const s = await scene();
        s.stats.count(SAVED, 4);
        s.world.clock.advance(1);
        expect(await s.admin.remote.use(statsAdminContract).clear({})).toMatchObject({ok: true});
        const dropped = (await s.status()).dropped;
        s.world.clock.advance(SEND_DELAY_MS);
        await settled();
        expect((await s.status()).dropped).toBe(dropped + 1);
        expect(await s.day()).toEqual({});
        s.stats.count(SAVED, 5);
        s.world.clock.advance(SEND_DELAY_MS);
        await settled();
        expect(await s.day()).toEqual({[SAVED]: {"": 5}});
    });

    test("插件 id 取自内核身份：不经统计插件代理、直接调 nbook.stats/record 的批整批拒收，即使指标是调用方自己声明的", async () => {
        const s = await scene();
        const pushed = await s.context.remote.use(statsRecordContract).push({startedAt: s.world.clock.now(), items: [{kind: "counter", metric: SAVED, day: TODAY, value: 5}]});
        expect(pushed).toEqual({ok: true, value: null});
        expect((await s.status()).dropped).toBe(1);
        expect(s.world.events("stats.push-refused").map((record) => record.data)).toEqual([{plugin: PLUGIN, via: null, calls: 1}]);
        expect(await s.day()).toEqual({});
    });

    test("取值校验：远程合同的 schema 拒收坏值（invalid-input），窗口的门面在本地丢弃坏值；坏值都不进服务端", async () => {
        const s = await scene();
        const push = s.context.remote.use(statsRecordContract).push;
        const item = {kind: "counter", metric: SAVED, day: TODAY, value: 1} as const;
        const bad: unknown[] = [
            {startedAt: 0, items: [{...item, value: 0}]},
            {startedAt: 0, items: [{...item, value: 1.5}]},
            {startedAt: 0, items: [{...item, value: 1_000_000_001}]},
            {startedAt: 0, items: [{...item, day: "2026-1-1"}]},
            {startedAt: 0, items: [{kind: "labeled", metric: KIND, day: TODAY, label: "", value: 1}]},
            {startedAt: 0, items: [{kind: "labeled", metric: KIND, day: TODAY, label: "x".repeat(129), value: 1}]},
            {startedAt: 0, items: [{kind: "daily", metric: WORDS, day: TODAY, value: -1}]},
            {startedAt: 0, items: [{...item, plugin: "test.other"}]},
            {startedAt: 0, plugin: "test.other", items: [item]},
            {startedAt: 0, items: []},
            {startedAt: 0, items: Array.from({length: MAX_PUSH_ITEMS + 1}, () => item)},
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
        s.stats.count(SAVED);
        await s.window.close();
        expect(await s.day()).toEqual({[SAVED]: {"": 1}});
        expect((await s.status()).dropped).toBe(0);
    });
});
