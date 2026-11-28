/**
 * 统计视图的读数（docs/specs/stats/local.md 输出 13、16，`web/dashboard-store.ts`）：真实的服务端统计与存储，窗口经远程合同读。声明
 * 字数与模型用量的是两个只在服务端声明指标的插件（与产品里的 `nbook.projects`、`nbook.models` 同 id、同一份声明）。
 */

import {afterAll, afterEach, beforeAll, describe, expect, test} from "bun:test";
import {rm} from "node:fs/promises";
import {join} from "node:path";

import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {ContributionDeclaration, PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {USAGE_METRICS, usageMetricContributions} from "nbook/plugins/models/shared/usage";
import {WORD_METRICS, wordMetricContributions} from "nbook/plugins/projects/shared/word-metrics";
import {localDate} from "nbook/shared/local-date";

import {FLUSH_DELAY_MS} from "./backend/engine";
import {statsAdminContract, statsKey, statsReadContract} from "./shared/contracts";
import type {MetricDeclaration, StatsService} from "./shared/contracts";
import {faultyStorage, noFaults, NOON, statsWorld} from "./testing/world";
import type {StatsWorld} from "./testing/world";
import {createDashboardStore} from "./web/dashboard-store";
import type {DashboardStore} from "./web/dashboard-store";

let root = "";
let counter = 0;
const worlds: StatsWorld[] = [];
const stores: DashboardStore[] = [];
beforeAll(async () => {
    root = await createTestTmpRoot("neuro-book-stats", "dashboard");
});
afterEach(async () => {
    for (const store of stores.splice(0)) store.dispose();
    for (const world of worlds.splice(0)) await world.close();
});
afterAll(async () => {
    if (root !== "") await rm(root, {recursive: true, force: true});
});

const fresh = (): string => join(root, `w${String((counter += 1))}`);
const DAY = 24 * 60 * 60 * 1000;

/** 在服务端声明 `metrics` 的插件，激活时把自己的记数门面交给 `sink`。 */
function declarer(id: string, metrics: ReadonlyArray<ContributionDeclaration<MetricDeclaration>>, sink: Map<string, StatsService>): PluginDefinition {
    return {
        id,
        contributions: [...metrics],
        entries: [defineEntry({id: "server", location: "server", activationEvents: ["onStartup"], dependencies: [{key: statsKey}], activate: (context) => {
            sink.set(id, context.services.require(statsKey));
            return {};
        }})],
    };
}

interface Scene {
    readonly world: StatsWorld;
    stats(plugin: "nbook.projects" | "nbook.models"): StatsService;
    store(): Promise<DashboardStore>;
    flush(): void;
}

async function open(path: string, options: {readonly models?: boolean; readonly now?: number; readonly storage?: PluginDefinition} = {}): Promise<Scene> {
    const sinks = new Map<string, StatsService>();
    const plugins = [declarer("nbook.projects", wordMetricContributions, sinks), ...(options.models === false ? [] : [declarer("nbook.models", usageMetricContributions, sinks)])];
    const world = await statsWorld(path, {plugins, ...(options.now === undefined ? {} : {now: options.now}), ...(options.storage === undefined ? {} : {storage: options.storage})});
    worlds.push(world);
    return {
        world,
        stats: (plugin) => {
            const found = sinks.get(plugin);
            if (found === undefined) throw new Error(`${plugin} did not activate`);
            return found;
        },
        store: async () => {
            const remote = (await world.window(`w${String((counter += 1))}`)).remote.use(statsReadContract);
            const store = createDashboardStore(remote, () => localDate(world.clock.now()));
            stores.push(store);
            return store;
        },
        flush: () => world.clock.advance(FLUSH_DELAY_MS),
    };
}

async function close(scene: Scene): Promise<void> {
    worlds.splice(worlds.indexOf(scene.world), 1);
    await scene.world.close();
}

/** 读到的日子与每天的指标 id。 */
function seen(store: DashboardStore, which: "year" | "all"): Record<string, string[]> | string {
    const read = which === "year" ? store.year.value : store.all.value;
    if (read === null) return "not requested";
    if (read.status !== "ready") return read.status === "failed" ? `failed:${read.code}` : "loading";
    return Object.fromEntries(read.days.map((day) => [day.day, Object.keys(day.metrics).sort()]));
}

describe("统计视图的读数", () => {
    test("读全部指标：声明模型用量的插件不在了，记下的用量照样读得到", async () => {
        const path = fresh();
        const first = await open(path);
        first.stats("nbook.projects").daily(WORD_METRICS.added, "2026-11-27", 600, "book");
        first.stats("nbook.projects").daily(WORD_METRICS.total, "2026-11-27", 9000, "book");
        first.stats("nbook.models").countLabeled(USAGE_METRICS.requests, "local/m");
        first.flush();
        await close(first);

        const second = await open(path, {models: false});
        const store = await second.store();
        expect(store.year.value).toEqual({status: "loading"});
        await store.reload();
        expect(seen(store, "year")).toEqual({"2026-11-27": [USAGE_METRICS.requests, WORD_METRICS.added, WORD_METRICS.total].sort()});
        expect(store.year.value).toMatchObject({status: "ready", today: "2026-11-27"});
    });

    test("读不到时交回失败码；重试先回到读取中，读到后就绪", async () => {
        const faults = noFaults();
        const scene = await open(fresh(), {storage: faultyStorage(faults)});
        scene.stats("nbook.projects").daily(WORD_METRICS.added, "2026-11-27", 10, "book");
        scene.flush();
        const store = await scene.store();
        // 先读到一次：写入排在这次读的前面，落盘之后才让存储读不了。
        await store.reload();
        expect(seen(store, "year")).toEqual({"2026-11-27": [WORD_METRICS.added]});
        faults.reads = true;
        await store.reload();
        expect(seen(store, "year")).toBe("failed:stats_unavailable");

        faults.reads = false;
        const retry = store.reload();
        expect(store.year.value).toEqual({status: "loading"});
        await retry;
        expect(seen(store, "year")).toEqual({"2026-11-27": [WORD_METRICS.added]});
    });

    test("重读时旧的读数留着，新的回来再换；“今天”随时钟走", async () => {
        const scene = await open(fresh());
        const store = await scene.store();
        await store.reload();
        expect(seen(store, "year")).toEqual({});
        scene.stats("nbook.projects").daily(WORD_METRICS.added, "2026-11-27", 10, "book");
        scene.flush();
        const pending = store.reload();
        expect(seen(store, "year")).toEqual({});
        await pending;
        expect(seen(store, "year")).toEqual({"2026-11-27": [WORD_METRICS.added]});

        scene.world.clock.advance(DAY);
        await store.reload();
        expect(store.year.value).toMatchObject({status: "ready", today: "2026-11-28"});
    });

    test("“全部”第一次切过去才读，读的是近一年之前也有的数；之后随重读一起读，清除之后两份都空", async () => {
        const path = fresh();
        // 380 天前那天写过字：在近一年（371 天）的读数之外。
        const early = NOON - 380 * DAY;
        const first = await open(path, {now: early});
        first.stats("nbook.projects").daily(WORD_METRICS.added, localDate(early), 5, "book");
        first.flush();
        await close(first);

        const scene = await open(path);
        scene.stats("nbook.projects").daily(WORD_METRICS.added, "2026-11-27", 7, "book");
        scene.flush();
        const store = await scene.store();
        await store.reload();
        expect(seen(store, "all")).toBe("not requested");
        expect(seen(store, "year")).toEqual({"2026-11-27": [WORD_METRICS.added]});

        await store.includeAll();
        expect(seen(store, "all")).toEqual({[localDate(early)]: [WORD_METRICS.added], "2026-11-27": [WORD_METRICS.added]});

        const admin = (await scene.world.window("admin")).remote.use(statsAdminContract);
        expect(await admin.clear({})).toMatchObject({ok: true});
        await store.reload();
        expect(seen(store, "year")).toEqual({});
        expect(seen(store, "all")).toEqual({});
    });
});
