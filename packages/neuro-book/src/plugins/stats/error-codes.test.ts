/**
 * 错误码计数（docs/specs/stats/local.md 输出 10）：统计插件的入口在本运行实例的诊断上观察错误级、带码的记录，按“拥有者:错误码”
 * 记到 `nbook.stats.error-codes`。服务端与窗口都是真实的内核实例（`testing/world.ts`，接着机制事件的观察者），时钟是手动的；
 * 项目子进程里的同类用例在 `project-child.test.ts`。
 */

import {afterAll, afterEach, beforeAll, describe, expect, test} from "bun:test";
import {rm} from "node:fs/promises";
import {join} from "node:path";

import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {ActivationContext, ContributionDeclaration, PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {FLUSH_DELAY_MS} from "./backend/engine";
import {SEND_DELAY_MS} from "./client/sender";
import {ERROR_CODES_METRIC, METRICS_POINT, STATS_PLUGIN, statsReadContract, statsRecordContract} from "./shared/contracts";
import type {MetricDeclaration, StatsBatch, StatsDay} from "./shared/contracts";
import {statsWorld} from "./testing/world";
import type {StatsWorld, StatsWorldOptions} from "./testing/world";

let root = "";
let counter = 0;
const worlds: StatsWorld[] = [];
beforeAll(async () => {
    root = await createTestTmpRoot("neuro-book-stats", "error-codes");
});
afterEach(async () => {
    for (const world of worlds.splice(0)) await world.close();
});
afterAll(async () => {
    if (root !== "") await rm(root, {recursive: true, force: true});
});

const TODAY = "2026-11-27";
const OWNER = "test.owner";
const SAVED = "test.owner.saved";

/** 让进程内链路上的投递与服务端的处理走完（都在微任务里）。不按时长等待。 */
const settled = (): Promise<void> => new Promise((resolve) => setImmediate(resolve));

const coded = (message: string, code: string): Error => Object.assign(new Error(message), {code});

/**
 * 服务端里一个不随启动激活的插件：测试用 `activate` 触发它。激活时先登记一件收口时抛错（错误带码）的事，再抛出 `error`：
 * 激活失败记一条带来源插件的 `plugins.diagnostic`，收口失败记一条没有来源插件的 `lifecycle.failure`。
 */
function brokenPlugin(id: string, error: Error): PluginDefinition {
    return {id, entries: [defineEntry({id: "server", location: "server", activate: (context) => {
        context.onStop(() => {
            throw coded("release failed", "E_RELEASE");
        });
        throw error;
    }})]};
}

/** 统计的服务端入口改成不随启动激活（测试用 `activate` 触发），第一次激活在真实的激活完成之后抛错。 */
function manualAndFailingOnce(definition: PluginDefinition): PluginDefinition {
    let failed = false;
    return {
        ...definition,
        entries: definition.entries.map((entry) => ({
            ...entry,
            activationEvents: [],
            activate: async (context: ActivationContext) => {
                const output = await entry.activate(context);
                if (failed) return output;
                failed = true;
                throw new Error("the first activation fails");
            },
        })),
    };
}

/** 声明了一个计数指标的插件（服务端只有声明）。 */
const text = (key: string) => ({kind: "text", key}) as const;
const ownerDeclaration: MetricDeclaration = {kind: "counter", title: text("t"), description: text("d")};
const ownerContributions: ContributionDeclaration[] = [{capability: METRICS_POINT, id: SAVED, declaration: ownerDeclaration}];

async function scene(options: StatsWorldOptions = {}) {
    const world = await statsWorld(join(root, `w${String((counter += 1))}`), options);
    worlds.push(world);
    let admin: ActivationContext | null = null;
    const read = async () => (admin ??= await world.window("admin")).remote.use(statsReadContract);
    const day = async (): Promise<StatsDay["metrics"]> => {
        world.clock.advance(FLUSH_DELAY_MS);
        const result = await (await read()).day({day: TODAY});
        if (!result.ok) throw new Error(JSON.stringify(result));
        return result.value.metrics;
    };
    return {
        world,
        day,
        /** 服务端写下攒着的一批，读今天的错误码。 */
        codes: async (): Promise<StatsDay["metrics"][string] | undefined> => (await day())[ERROR_CODES_METRIC],
        status: async () => {
            const result = await (await read()).status({});
            if (!result.ok) throw new Error(JSON.stringify(result));
            return result.value;
        },
    };
}

describe("错误码计数（服务端）", () => {
    test("输出 10：插件激活失败（真实运行时）按来源插件计 `<插件>:activation-threw`；收口失败的记录没有来源插件，按错误对象的码计作 `runtime:<码>`", async () => {
        const s = await scene({plugins: [brokenPlugin("test.broken", new Error("boom"))]});
        expect(await s.world.hub.plugins.activate({plugin: "test.broken", entry: "server"})).toMatchObject({status: "failed", reason: "activation-threw"});
        // 失败那一代的收口在激活结果交回之后才跑完。
        await waitUntil("收口失败已记下", () => s.world.events("lifecycle.failure").some((record) => (record.error as {readonly code?: unknown} | null)?.code === "E_RELEASE"));
        expect(await s.codes()).toEqual({"test.broken:activation-threw": 1, "runtime:E_RELEASE": 1});
    });

    test("输出 10：结构化数据里的码与错误对象的码都计；不带码的错误、带码的警告不计；没有来源插件的记作 runtime", async () => {
        const s = await scene();
        const source = {plugin: OWNER};
        s.world.record({level: "error", event: "test.saved-failed", message: "m", data: {code: "E_DATA"}, source});
        s.world.record({level: "error", event: "test.saved-failed", message: "m", data: {code: "E_DATA"}, source});
        s.world.record({level: "fatal", event: "test.crashed", message: "m", error: coded("x", "E_OBJECT"), source});
        s.world.record({level: "error", event: "test.uncoded", message: "m", error: new Error("x"), source});
        s.world.record({level: "warn", event: "test.slow", message: "m", data: {code: "E_WARN"}, source});
        s.world.record({level: "error", event: "test.orphan", message: "m", data: {code: "E_ORPHAN"}});
        expect(await s.codes()).toEqual({[`${OWNER}:E_DATA`]: 2, [`${OWNER}:E_OBJECT`]: 1, "runtime:E_ORPHAN": 1});
        expect(await s.status()).toMatchObject({dropped: 0});
    });

    test("输出 10：统计入口激活之前记下的错误经补交计到；入口激活失败、恢复后再激活，补交里上一代已计过的记录不再计", async () => {
        const s = await scene({statsServer: manualAndFailingOnce});
        const ref = {plugin: STATS_PLUGIN, entry: "server"};
        s.world.record({level: "error", event: "test.early", message: "m", data: {code: "E_EARLY"}, source: {plugin: OWNER}});
        // 第一代：补交计到 E_EARLY，激活随后失败，收口时把这一批写下。
        expect(await s.world.hub.plugins.activate(ref)).toMatchObject({status: "failed"});
        s.world.record({level: "error", event: "test.between", message: "m", data: {code: "E_BETWEEN"}, source: {plugin: OWNER}});
        expect(await s.world.hub.plugins.recover(ref)).toMatchObject({status: "reset"});
        // 第二代：补交的缓冲里 E_EARLY 还在，第一代计过了；两代之间记下的 E_BETWEEN 只有这一代看到。
        expect(await s.world.hub.plugins.activate(ref)).toMatchObject({status: "activated"});
        s.world.record({level: "error", event: "test.late", message: "m", data: {code: "E_LATE"}, source: {plugin: OWNER}});
        expect(await s.codes()).toEqual({
            [`${OWNER}:E_EARLY`]: 1,
            [`${OWNER}:E_BETWEEN`]: 1,
            [`${OWNER}:E_LATE`]: 1,
            // 第一代自己的激活失败：记下时第一代的观察者已经撤销，由第二代补交计到。
            [`${STATS_PLUGIN}:activation-threw`]: 1,
        });
    });

    test("以统计插件自己的身份、不经代理送的批只能含统计自己的指标：混进别的插件的指标整批拒收，只含错误码的照收", async () => {
        const s = await scene({plugins: [{id: OWNER, entries: [], contributions: ownerContributions}]});
        // 窗口里一个 id 为 nbook.stats 的插件（不是真正的统计入口），以统计的身份直接调远程合同。
        const page = await s.world.window("stats-page", STATS_PLUGIN);
        const push = page.remote.use(statsRecordContract).push;
        const own = {kind: "labeled", metric: ERROR_CODES_METRIC, day: TODAY, label: "test.win:E_WIN", value: 1, calls: 1} as const;
        const mixed: StatsBatch = {startedAt: s.world.clock.now(), dropped: 0, undercounted: 0, items: [own, {kind: "counter", metric: SAVED, day: TODAY, value: 4, calls: 3}]};
        expect(await push(mixed)).toEqual({ok: true, value: null});
        expect(await s.day()).toEqual({});
        expect(await s.status()).toMatchObject({dropped: 4});
        expect(s.world.events("stats.push-foreign-metric").map((record) => record.data)).toEqual([{metric: SAVED, calls: 4}]);
        expect(await push({...mixed, items: [own]})).toEqual({ok: true, value: null});
        expect(await s.codes()).toEqual({"test.win:E_WIN": 1});
    });
});

describe("错误码计数（窗口）", () => {
    test("输出 10：窗口里的错误码由统计的浏览器入口攒批，经入口自己的远程访问送到服务端；拥有者是窗口里记录的来源插件", async () => {
        const s = await scene();
        const window = await s.world.sender("browser-1", []);
        window.record({level: "error", event: "test.win-failed", message: "m", data: {code: "E_WIN"}, source: {plugin: "test.win"}});
        window.record({level: "error", event: "test.win-failed", message: "m", data: {code: "E_WIN"}, source: {plugin: "test.win"}});
        window.record({level: "warn", event: "test.win-slow", message: "m", data: {code: "E_WARN"}, source: {plugin: "test.win"}});
        window.record({level: "error", event: "test.win-orphan", message: "m", error: coded("x", "E_ORPHAN")});
        s.world.clock.advance(SEND_DELAY_MS);
        await settled();
        expect(await s.codes()).toEqual({"test.win:E_WIN": 2, "runtime:E_ORPHAN": 1});
        expect(window.events("stats.push-failed")).toEqual([]);
    });

    test("已知限制：入口收口时它自己的远程访问已经取消，最后一批错误码以 cancelled 送不出去，只留一条诊断", async () => {
        const s = await scene();
        const window = await s.world.sender("browser-1", []);
        window.record({level: "error", event: "test.win-failed", message: "m", data: {code: "E_LAST"}, source: {plugin: "test.win"}});
        await window.close();
        expect(await s.codes()).toBeUndefined();
        expect(window.events("stats.push-failed").map((record) => record.data)).toEqual([{plugin: STATS_PLUGIN, failure: "cancelled", cause: "cancelled", calls: 1}]);
    });
});
