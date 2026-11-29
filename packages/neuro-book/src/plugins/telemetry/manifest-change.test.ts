/**
 * 清单变更（docs/specs/telemetry/client.md 输出 14）：告知记录里的清单版本落后于（或新于）这份构建认识的最新版本时，哪一档照发、哪一档
 * 停发、使用档新增类别时写回关，再次告知写下之后这次运行里就放行。
 *
 * 合同包里只有第 1 版清单：版本表经装配参数 `manifests` 给多一版的（`testing/manifests.ts`），告知记录经场地在激活之前写下
 * （`noticeBeforeStart`）。接在进程内的真实世界上（真实的服务端遥测、存储、设置文件与本机统计），写入口是官方站统计模块的真实写入口。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {mkdir, rm} from "node:fs/promises";
import {join} from "node:path";

import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {INGEST_PATHS} from "@notnotype/nb-site-telemetry-contract";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {localDate} from "nbook/shared/local-date";

import {changeSince} from "./backend/manifest-change";
import type {ManifestHistory} from "./backend/manifest-change";
import type {TelemetryStatus, NoticeValue} from "./shared/contracts";
import {startTestIngest} from "./testing/ingest";
import type {TestIngest} from "./testing/ingest";
import {manifestHistory} from "./testing/manifests";
import {NOTICE, telemetryWorld} from "./testing/world";
import type {TelemetryWorld} from "./testing/world";

const NOW = new Date(2026, 10, 27, 12, 0, 0).getTime();
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const FIRST_ATTEMPT_WITHIN = 10 * MINUTE;

let root = "";
let counter = 0;
const ingests: TestIngest[] = [];
const worlds: TelemetryWorld[] = [];

beforeAll(async () => {
    root = await createTestTmpRoot("neuro-book-telemetry", "manifest-change");
});
afterEach(async () => {
    for (const world of worlds.splice(0)) await world.close();
    for (const ingest of ingests.splice(0)) await ingest.close();
});
afterAll(async () => {
    if (root !== "") await rm(root, {recursive: true, force: true});
});

describe("区间里最重的变更种类", () => {
    const versions = [
        {version: 1, change: null},
        {version: 2, change: "fields" as const},
        {version: 3, change: "values" as const},
    ];

    it("按 (记录的版本, 最新版本] 里的每一版取最重的，不只看最新一版", () => {
        expect(changeSince(versions, 1)).toBe("fields");
        expect(changeSince(versions, 2)).toBe("values");
        expect(changeSince(versions, 3)).toBeNull();
        expect(changeSince([...versions, {version: 4, change: "category"}], 2)).toBe("category");
    });

    it("记录比最新版本还新：降级", () => {
        expect(changeSince(versions, 4)).toBe("downgrade");
    });
});

interface App {
    readonly clock: ManualClock;
    readonly dir: string;
    readonly ingest: TestIngest;
}

async function app(): Promise<App> {
    counter += 1;
    const clock = new ManualClock();
    clock.advance(NOW);
    const ingestDir = join(root, `ingest-${String(counter)}`);
    await mkdir(ingestDir, {recursive: true});
    const ingest = startTestIngest(ingestDir, clock);
    ingests.push(ingest);
    return {clock, dir: join(root, `app-${String(counter)}`), ingest};
}

/**
 * 先开一次（环境变量关着，什么都不发），使用统计开着：“打开的本机日”记成今天；关掉再推两天。之后那次运行的每日上报才带使用档
 * （报的是上一个完整本机日，要晚于打开的那天）。
 */
async function usageOnTwoDaysAgo(target: App): Promise<void> {
    const first = await telemetryWorld(target.dir, target.clock, {
        params: {release: true, origin: target.ingest.origin, random: Math.random},
        env: {NBOOK_TELEMETRY: "off"},
        userSettings: {"nbook.telemetry/usage": true},
        noticeBeforeStart: NOTICE,
    });
    await waitUntil("the usage-on day is recorded", async () => (await first.sendState())?.usageSince === localDate(target.clock.now()));
    await first.close();
    target.clock.advance(2 * DAY);
}

/** 开应用：发行构建、地址指向测试的写入口；告知记录是 `notice`（缺省第 1 版），版本表是 `manifests`（缺省合同包的）。 */
async function start(target: App, options: {readonly manifests?: ManifestHistory; readonly notice?: NoticeValue; readonly usage?: boolean} = {}): Promise<TelemetryWorld> {
    const world = await telemetryWorld(target.dir, target.clock, {
        params: {release: true, origin: target.ingest.origin, random: Math.random, ...(options.manifests === undefined ? {} : {manifests: options.manifests})},
        noticeBeforeStart: options.notice ?? NOTICE,
        ...(options.usage === undefined ? {} : {userSettings: {"nbook.telemetry/usage": options.usage}}),
    });
    worlds.push(world);
    return world;
}

async function status(world: TelemetryWorld): Promise<TelemetryStatus> {
    const result = await (await world.remoteWindow(`status-${String(Math.random())}`)).status({});
    if (!result.ok) throw new Error(`status failed: ${result.code}`);
    return result.value;
}

/** 等发送器存下这一天的那一份，推到第一次尝试，交回写入口收到的每日上报的请求体。 */
async function daily(target: App, world: TelemetryWorld): Promise<Record<string, unknown>> {
    await waitUntil("the daily report is stored", async () => (await world.sendState())?.pending);
    target.clock.advance(FIRST_ATTEMPT_WITHIN);
    const request = await waitUntil("the ingest receives the daily report", () => target.ingest.requests.find((item) => item.path === INGEST_PATHS.daily));
    return JSON.parse(request.body) as Record<string, unknown>;
}

const PAUSED = {ok: false, reason: "manifest-paused"} as const;
const OK = {ok: true} as const;

describe("启动时按告知记录判（输出 14）", () => {
    it("只加取值或改说明：两档照发，带上最新的版本号", async () => {
        const target = await app();
        await usageOnTwoDaysAgo(target);
        const world = await start(target, {manifests: manifestHistory({anonymous: ["values"], usage: ["values"]})});
        const current = await status(world);
        expect(current.gate.daily).toEqual({anonymous: OK, usage: OK});
        expect(current.renotice).toBeNull();
        const body = await daily(target, world);
        expect(body.manifest).toEqual({anonymous: 2, usage: 2});
        expect(body.usage).toBeDefined();
    });

    it("使用档新增字段：使用档与立即事件停发，匿名档照发；要再次告知", async () => {
        const target = await app();
        await usageOnTwoDaysAgo(target);
        const world = await start(target, {manifests: manifestHistory({usage: ["fields"]})});
        const current = await status(world);
        expect(current.gate).toMatchObject({daily: {anonymous: OK, usage: PAUSED}, heartbeat: OK, event: PAUSED});
        expect(current.renotice).toEqual({kind: "fields", tiers: "usage"});
        const body = await daily(target, world);
        expect(body.manifest).toEqual({anonymous: 1});
        expect(body.usage).toBeUndefined();
    });

    it("匿名档新增字段：每日上报与心跳停发，立即事件照发", async () => {
        const target = await app();
        await usageOnTwoDaysAgo(target);
        const world = await start(target, {manifests: manifestHistory({anonymous: ["fields"]})});
        const current = await status(world);
        expect(current.gate).toMatchObject({daily: {anonymous: PAUSED, usage: PAUSED}, heartbeat: PAUSED, event: OK});
        expect(current.renotice).toEqual({kind: "fields", tiers: "anonymous"});
        const report = await world.upgradeWindow("w1");
        await report({outcomeId: "outcome-failed-1", kind: "update-failed", version: "0.19.0"});
        await waitUntil("the ingest receives the event", () => {
            target.clock.advance(0);
            return target.ingest.requests.some((item) => item.path === INGEST_PATHS.event);
        });
        expect((await world.sendState())?.pending).toBeNull();
        expect(target.ingest.requests.filter((item) => item.path !== INGEST_PATHS.event)).toEqual([]);
    });

    it("使用档新增类别：使用统计写回关、清掉“打开的本机日”，要再次告知；匿名档照发", async () => {
        const target = await app();
        await usageOnTwoDaysAgo(target);
        const world = await start(target, {manifests: manifestHistory({usage: ["category"]})});
        expect(world.setting("usage")).toBe(false);
        expect((await world.sendState())?.usageSince).toBeNull();
        const current = await status(world);
        expect(current.renotice).toEqual({kind: "category"});
        expect(current.gate.daily.usage.ok).toBe(false);
        const body = await daily(target, world);
        expect(body.usage).toBeUndefined();
    });

    it("降级安装：记录里的版本比这份构建认识的新，那一档停发，要再次告知", async () => {
        const target = await app();
        const world = await start(target, {notice: {...NOTICE, manifests: {anonymous: 1, usage: 2}}, usage: true});
        const current = await status(world);
        expect(current.gate).toMatchObject({daily: {anonymous: OK, usage: PAUSED}, event: PAUSED});
        expect(current.renotice).toEqual({kind: "downgrade", tiers: "usage"});
    });
});

describe("再次告知写下（输出 14）", () => {
    it("记录改成最新版本；这次运行里随即放行，写入口收到两档都在的一份，不隔一次启动", async () => {
        const target = await app();
        await usageOnTwoDaysAgo(target);
        const world = await start(target, {manifests: manifestHistory({anonymous: ["fields"], usage: ["fields"]})});
        expect((await status(world)).renotice).toEqual({kind: "fields", tiers: "both"});
        expect((await world.sendState())?.pending).toBeNull();

        const remote = await world.remoteWindow("w1");
        expect(await remote.finishNotice({where: "workbench"})).toEqual({ok: true, value: null});
        expect(await world.notice()).toEqual({where: "workbench", at: target.clock.now(), manifests: {anonymous: 2, usage: 2}});
        const current = await status(world);
        expect(current.renotice).toBeNull();
        expect(current.gate).toMatchObject({daily: {anonymous: OK, usage: OK}, heartbeat: OK, event: OK});
        const body = await daily(target, world);
        expect(body.manifest).toEqual({anonymous: 2, usage: 2});
        expect(body.usage).toBeDefined();
    });
});
