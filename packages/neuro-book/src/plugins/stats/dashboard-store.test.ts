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
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {USAGE_METRICS, usageMetricContributions} from "nbook/plugins/models/shared/usage";
import {WORD_METRICS, wordMetricContributions} from "nbook/plugins/projects/shared/word-metrics";
import {localDate} from "nbook/shared/local-date";

import {DAILY_FLUSH_DELAY_MS, FLUSH_DELAY_MS} from "./backend/engine";
import {statsAdminContract, statsKey, statsReadContract} from "./shared/contracts";
import type {MetricDeclaration, StatsService} from "./shared/contracts";
import {faultyStorage, noFaults, NOON, statsWorld} from "./testing/world";
import type {StatsWorld} from "./testing/world";
import {createDashboardStore} from "./web/dashboard-store";
import type {DashboardStore, StatsReadRemote} from "./web/dashboard-store";
import {createTodayStore, TODAY_REFRESH_MS} from "./web/today-store";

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
    /** `wrap` 换掉窗口交给读数的远程客户端（扣住结果的那种，见 `heldReads`）。 */
    store(wrap?: (remote: StatsReadRemote) => StatsReadRemote): Promise<DashboardStore>;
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
        store: async (wrap = (remote) => remote) => {
            const remote = (await world.window(`w${String((counter += 1))}`)).remote.use(statsReadContract);
            const store = createDashboardStore(wrap(remote), () => localDate(world.clock.now()));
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

/**
 * 扣住读的结果：读照常经真实的合同发出、在服务端读完，回来的结果先扣着，测试按自己定的先后放给读数（`release`）。
 * 第几个是按回来的先后编的号。
 */
function heldReads() {
    const back: Array<() => void> = [];
    let sent = 0;
    const wrap = (remote: StatsReadRemote): StatsReadRemote => ({
        ...remote,
        range: async (input, options) => {
            sent += 1;
            const result = await remote.range(input, options);
            await new Promise<void>((resolve) => back.push(resolve));
            return result;
        },
    });
    return {
        wrap,
        sent: () => sent,
        /** 等到一共回来了 `count` 个。 */
        back: (count: number) => waitUntil(`回来 ${String(count)} 个读`, () => back.length >= count),
        release: (index: number) => back[index]!(),
    };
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

    test("先发的读晚回来，不覆盖后发的读：留下的是后发那次读到的数", async () => {
        const scene = await open(fresh());
        const held = heldReads();
        const store = await scene.store(held.wrap);
        const first = store.reload();
        // 第一次读在服务端读完了（那时还没有数），结果扣着。
        await held.back(1);
        scene.stats("nbook.projects").daily(WORD_METRICS.added, "2026-11-27", 10, "book");
        scene.flush();
        const second = store.reload();
        await held.back(2);
        held.release(1);
        await second;
        expect(seen(store, "year")).toEqual({"2026-11-27": [WORD_METRICS.added]});
        held.release(0);
        await first;
        expect(seen(store, "year")).toEqual({"2026-11-27": [WORD_METRICS.added]});
    });

    test("作废：两份读数回到读取中、不发读；作废之前发出的读回来不算", async () => {
        const scene = await open(fresh());
        const held = heldReads();
        const store = await scene.store(held.wrap);
        const load = store.reload();
        await held.back(1);
        held.release(0);
        await load;
        const all = store.includeAll();
        await held.back(2);
        held.release(1);
        await all;
        expect(seen(store, "year")).toEqual({});
        expect(seen(store, "all")).toEqual({});

        const pending = store.reload();
        await held.back(4);
        store.invalidate();
        expect(store.year.value).toEqual({status: "loading"});
        expect(store.all.value).toEqual({status: "loading"});
        expect(held.sent()).toBe(4);
        held.release(2);
        held.release(3);
        await pending;
        expect(store.year.value).toEqual({status: "loading"});
        expect(store.all.value).toEqual({status: "loading"});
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

describe("状态栏的“今日”（输出 18，`web/today-store.ts`）", () => {
    test("字数写下后服务端推 `dailyChanged`，推到时已经读得到新数；计数类不推，清除推", async () => {
        const scene = await open(fresh());
        const window = await scene.world.window("today-push");
        const remote = window.remote.use(statsReadContract);
        const today = createTodayStore(remote, () => localDate(scene.world.clock.now()), scene.world.clock);
        let pushed = 0;
        const subscribed = await remote.events.dailyChanged.subscribe({}, () => {
            pushed += 1;
            today.refresh();
        });
        expect(subscribed.ok).toBe(true);
        try {
            const day = localDate(scene.world.clock.now());
            scene.stats("nbook.projects").daily(WORD_METRICS.added, day, 42, "a");
            // 只推过每日数值的短间隔：不靠 5 秒一次的写入，也不靠一分钟一次的读。
            scene.world.clock.advance(DAILY_FLUSH_DELAY_MS);
            await waitUntil("推到后读到 42", () => today.added.value === 42);
            expect(pushed).toBe(1);

            scene.stats("nbook.models").countLabeled(USAGE_METRICS.requests, "m");
            scene.flush();
            const admin = window.remote.use(statsAdminContract);
            expect(await admin.clear({})).toMatchObject({ok: true});
            await waitUntil("清除后回到没有字数", () => today.added.value === null);
            // 中间那次模型用量没有推：一共只有字数与清除两次。
            expect(pushed).toBe(2);
        } finally {
            today.dispose();
        }
    });

    test("建好就读一次今天；今天还没有字数为 null；每 60 秒与 `refresh` 时重读，读到全部作品相加", async () => {
        const scene = await open(fresh(), {models: false});
        const remote = (await scene.world.window("today")).remote.use(statsReadContract);
        let reads = 0;
        const counted: StatsReadRemote = {...remote, day: async (input, options) => {
            reads += 1;
            return remote.day(input, options);
        }};
        const today = createTodayStore(counted, () => localDate(scene.world.clock.now()), scene.world.clock);
        try {
            await waitUntil("第一次读完", () => reads === 1);
            await Promise.resolve();
            expect(today.added.value).toBeNull();

            const day = localDate(scene.world.clock.now());
            scene.stats("nbook.projects").daily(WORD_METRICS.added, day, 1200, "a");
            scene.stats("nbook.projects").daily(WORD_METRICS.added, day, -200, "b");
            scene.flush();
            // 不到 60 秒不读。
            scene.world.clock.advance(TODAY_REFRESH_MS - FLUSH_DELAY_MS - 1);
            expect(reads).toBe(1);
            scene.world.clock.advance(1);
            await waitUntil("一分钟后重读", () => today.added.value === 1000);
            expect(reads).toBe(2);

            today.refresh();
            await waitUntil("refresh 立即重读", () => reads === 3);
            // refresh 重排了下一次：从现在起再满 60 秒才读。
            scene.world.clock.advance(TODAY_REFRESH_MS - 1);
            expect(reads).toBe(3);
        } finally {
            today.dispose();
        }
        // 释放之后不再读。
        scene.world.clock.advance(TODAY_REFRESH_MS * 2);
        expect(reads).toBe(3);
    });

    test("读失败时留着上一次的数；先发的读晚回来不覆盖后发的", async () => {
        const scene = await open(fresh(), {models: false});
        const remote = (await scene.world.window("today-held")).remote.use(statsReadContract);
        const day = localDate(scene.world.clock.now());
        scene.stats("nbook.projects").daily(WORD_METRICS.added, day, 300, "a");
        scene.flush();
        // 第一次读放行；之后的读由测试决定结果与先后。
        const pending: Array<{release(): void; fail(): void; old(): void}> = [];
        let first = true;
        const held: StatsReadRemote = {...remote, day: async (input, options) => {
            const result = await remote.day(input, options);
            if (first) {
                first = false;
                return result;
            }
            return new Promise((resolve) => pending.push({
                release: () => resolve(result),
                fail: () => resolve({ok: false, code: "unavailable"} as never),
                // 扮演发出得早、读到旧数的那次：今天只有 300。
                old: () => resolve({ok: true, value: {day, metrics: {[WORD_METRICS.added]: {a: 300}}}} as never),
            }));
        }};
        const today = createTodayStore(held, () => localDate(scene.world.clock.now()), scene.world.clock);
        try {
            await waitUntil("第一次读到", () => today.added.value === 300);
            // 读失败：留着 300。
            today.refresh();
            await waitUntil("第二次读发出", () => pending.length === 1);
            pending[0]!.fail();
            await Promise.resolve();
            await Promise.resolve();
            expect(today.added.value).toBe(300);

            // 再写一笔，接连读两次：后发的先回来（900），先发的晚回来也不覆盖。
            scene.stats("nbook.projects").daily(WORD_METRICS.added, day, 900, "a");
            scene.flush();
            await waitUntil("写进去", async () => {
                const read = await remote.day({day});
                return read.ok && read.value.metrics[WORD_METRICS.added]?.["a"] === 900;
            });
            today.refresh();
            await waitUntil("第三次读发出", () => pending.length === 2);
            today.refresh();
            await waitUntil("第四次读发出", () => pending.length === 3);
            pending[2]!.release();
            await waitUntil("后发的读到 900", () => today.added.value === 900);
            pending[1]!.old();
            await Promise.resolve();
            await Promise.resolve();
            expect(today.added.value).toBe(900);

            // 释放之后 refresh 不再读。
            today.dispose();
            today.refresh();
            expect(pending).toHaveLength(3);
        } finally {
            today.dispose();
        }
    });
});
