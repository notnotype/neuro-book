/**
 * 清单变更（docs/specs/telemetry/client.md 输出 14）：告知记录里的清单版本落后于（或新于）这份构建认识的最新版本时，哪一档照发、哪一档
 * 停发、使用档新增类别时写回关，只对开着的档再次告知，再次告知写下之后这次运行里就放行。
 *
 * 版本表在合同包的后面接几版：经装配参数 `manifests` 给（`testing/manifests.ts`），告知记录经场地在激活之前写下
 * （`noticeBeforeStart`）。接在进程内的真实世界上（真实的服务端遥测、存储、设置文件与本机统计），写入口是官方站统计模块的真实写入口。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {chmod, mkdir, rm} from "node:fs/promises";
import {join} from "node:path";

import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {INGEST_PATHS, LATEST_ANONYMOUS_MANIFEST, LATEST_USAGE_MANIFEST} from "@notnotype/nb-site-telemetry-contract";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {localDate} from "nbook/shared/local-date";

import {HEARTBEAT_SEGMENT_MS, SEGMENT_END_MARGIN_MS, segmentOf} from "./backend/heartbeat";
import {changeSince} from "./backend/manifest-change";
import type {ManifestHistory} from "./backend/manifest-change";
import type {TelemetryStatus, NoticeValue} from "./shared/contracts";
import {startTestIngest} from "./testing/ingest";
import type {TestIngest} from "./testing/ingest";
import {manifestHistory} from "./testing/manifests";
import {NOTICE, telemetryWorld} from "./testing/world";
import type {TelemetryWorld} from "./testing/world";

/** 这份构建认识的两档最新版本（匿名档 `A`、使用档 `U`）；用例里的“再多一版”是它加一（`manifestHistory` 接在它后面）。 */
const A = LATEST_ANONYMOUS_MANIFEST.version;
const U = LATEST_USAGE_MANIFEST.version;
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

    it("记录比最新版本还新（装回了旧版本）：没变", () => {
        expect(changeSince(versions, 4)).toBeNull();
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
 *
 * 设置文件只在这一次写（同一个根再开时不动），所以要测在线心跳的用例在这里给 `heartbeat: true`；之后 `start` 里再给不起作用。
 */
async function usageOnTwoDaysAgo(target: App, options: {readonly heartbeat?: boolean} = {}): Promise<void> {
    const first = await telemetryWorld(target.dir, target.clock, {
        params: {release: true, origin: target.ingest.origin, random: Math.random},
        env: {NBOOK_TELEMETRY: "off"},
        ...options,
        userSettings: {"nbook.telemetry/usage": true},
        noticeBeforeStart: NOTICE,
    });
    await waitUntil("the usage-on day is recorded", async () => (await first.sendState())?.usageSince === localDate(target.clock.now()));
    await first.close();
    target.clock.advance(2 * DAY);
}

interface StartOptions {
    readonly manifests?: ManifestHistory;
    readonly notice?: NoticeValue;
    /** 第一次开这个根时写进用户设置的两个开关（已有设置文件时不动）。 */
    readonly usage?: boolean;
    readonly basic?: boolean;
    /** 在线心跳的开关，同样只在第一次开这个根时写；缺省关（`TelemetryWorldOptions.heartbeat`）。 */
    readonly heartbeat?: boolean;
    readonly env?: Readonly<Record<string, string>>;
}

/** 开应用：发行构建、地址指向测试的写入口；告知记录是 `notice`（缺省两档都是合同包的最新版），版本表是 `manifests`（缺省合同包的）。 */
async function start(target: App, options: StartOptions = {}): Promise<TelemetryWorld> {
    const userSettings = {
        ...(options.usage === undefined ? {} : {"nbook.telemetry/usage": options.usage}),
        ...(options.basic === undefined ? {} : {"nbook.telemetry/basic": options.basic}),
    };
    const world = await telemetryWorld(target.dir, target.clock, {
        params: {release: true, origin: target.ingest.origin, random: Math.random, ...(options.manifests === undefined ? {} : {manifests: options.manifests})},
        noticeBeforeStart: options.notice ?? NOTICE,
        ...(options.heartbeat === undefined ? {} : {heartbeat: options.heartbeat}),
        userSettings,
        ...(options.env === undefined ? {} : {env: options.env}),
    });
    worlds.push(world);
    return world;
}

async function status(world: TelemetryWorld): Promise<TelemetryStatus> {
    const result = await (await world.remoteWindow(`status-${String(Math.random())}`)).status({});
    if (!result.ok) throw new Error(`status failed: ${result.code}`);
    return result.value;
}

/** 等服务端报的再次告知变成 `expected`（改了设置之后）。 */
function renoticeBecomes(world: TelemetryWorld, expected: TelemetryStatus["renotice"]): Promise<TelemetryStatus> {
    return waitUntil(`renotice becomes ${JSON.stringify(expected)}`, async () => {
        const current = await status(world);
        return JSON.stringify(current.renotice) === JSON.stringify(expected) ? current : null;
    });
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
        expect(body.manifest).toEqual({anonymous: A + 1, usage: U + 1});
        expect(body.usage).toBeDefined();
    });

    it("使用档新增字段：使用档与立即事件停发，匿名档照发；要再次告知", async () => {
        const target = await app();
        await usageOnTwoDaysAgo(target, {heartbeat: true});
        const world = await start(target, {manifests: manifestHistory({usage: ["fields"]})});
        const current = await status(world);
        expect(current.gate).toMatchObject({daily: {anonymous: OK, usage: PAUSED}, heartbeat: OK, event: PAUSED});
        expect(current.renotice).toEqual({kind: "fields", tiers: "usage"});
        const body = await daily(target, world);
        expect(body.manifest).toEqual({anonymous: A});
        expect(body.usage).toBeUndefined();
    });

    it("匿名档新增字段：每日上报与心跳停发，立即事件照发", async () => {
        const target = await app();
        await usageOnTwoDaysAgo(target, {heartbeat: true});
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

    it("使用档新增类别、写回关之后没确认就重启：使用统计关着，照样要再次告知", async () => {
        const target = await app();
        await usageOnTwoDaysAgo(target);
        const manifests = manifestHistory({usage: ["category"]});
        const first = await start(target, {manifests});
        expect(first.setting("usage")).toBe(false);
        expect((await status(first)).renotice).toEqual({kind: "category"});
        await first.close();
        worlds.splice(worlds.indexOf(first), 1);

        const again = await start(target, {manifests});
        expect(again.setting("usage")).toBe(false);
        expect((await status(again)).renotice).toEqual({kind: "category"});
    });

    it("降级安装：记录里的版本比这份构建认识的新，照发、不再次告知；确认通知不把记录往下改，换回新构建也不再告知", async () => {
        const target = await app();
        const newer = {anonymous: A, usage: U + 1};
        const world = await start(target, {notice: {...NOTICE, manifests: newer}, usage: true, heartbeat: true});
        const current = await status(world);
        expect(current.gate).toMatchObject({daily: {anonymous: OK}, heartbeat: OK, event: OK});
        expect(current.gate.daily.usage).not.toEqual(PAUSED);
        expect(current.renotice).toBeNull();
        const remote = await world.remoteWindow("w1");
        expect(await remote.finishNotice({where: "workbench"})).toEqual({ok: true, value: null});
        expect((await world.notice())?.manifests).toEqual(newer);
        // 命令重开的向导重写记录时同样不往下改。
        expect(await remote.finishNotice({where: "wizard", basic: true, usage: true})).toEqual({ok: true, value: null});
        const kept = {where: "wizard", at: target.clock.now(), manifests: newer} as const;
        expect(await world.notice()).toEqual(kept);
        await world.close();
        worlds.splice(worlds.indexOf(world), 1);

        // 场地在激活之前写下告知记录：照抄这次运行留下的那份，等于换回新构建、记录原样。
        const upgraded = await start(target, {manifests: manifestHistory({usage: ["fields"]}), notice: kept});
        const after = await status(upgraded);
        expect(after.renotice).toBeNull();
        expect(after.gate).toMatchObject({daily: {anonymous: OK}, event: OK});
    });
});

describe("只对开着的档再次告知（输出 14）", () => {
    it("使用档新增类别、使用统计从没开过：不写回、不再次告知，记录不变；之后打开使用统计，那一档停着，随即要再次告知", async () => {
        const target = await app();
        const world = await start(target, {manifests: manifestHistory({usage: ["category"]})});
        expect(world.setting("usage")).toBe(false);
        const current = await status(world);
        expect(current.renotice).toBeNull();
        expect(current.gate.daily.anonymous).toEqual(OK);
        expect((await world.notice())?.manifests).toEqual(NOTICE.manifests);

        await world.setSetting("usage", true);
        // 开关是用户自己打开的：不说“已暂时关闭、请重新打开”，按使用档多了几项告知。
        const opened = await renoticeBecomes(world, {kind: "fields", tiers: "usage"});
        expect(opened.gate).toMatchObject({daily: {usage: PAUSED}, event: PAUSED});
        expect((await world.notice())?.manifests).toEqual(NOTICE.manifests);
    });

    it("使用档新增字段、使用统计关着：不再次告知；打开使用统计随即要再次告知", async () => {
        const target = await app();
        const world = await start(target, {manifests: manifestHistory({usage: ["fields"]})});
        expect((await status(world)).renotice).toBeNull();
        await world.setSetting("usage", true);
        await renoticeBecomes(world, {kind: "fields", tiers: "usage"});
    });

    it("基础统计关着：新增字段与新增类别都不再次告知，也不写回使用统计；打开基础统计随即要再次告知", async () => {
        const target = await app();
        const world = await start(target, {manifests: manifestHistory({anonymous: ["fields"], usage: ["category"]}), basic: false, usage: true});
        expect(world.setting("usage")).toBe(true);
        expect((await status(world)).renotice).toBeNull();
        await world.setSetting("basic", true);
        // 使用统计没被写回（激活时基础统计关着），开关开着：两档都按多了几项告知。
        await renoticeBecomes(world, {kind: "fields", tiers: "both"});
    });

    it("基础统计关着时匿名档新增字段：不再次告知；打开基础统计随即要再次告知", async () => {
        const target = await app();
        const world = await start(target, {manifests: manifestHistory({anonymous: ["fields"]}), basic: false});
        expect((await status(world)).renotice).toBeNull();
        await world.setSetting("basic", true);
        await renoticeBecomes(world, {kind: "fields", tiers: "anonymous"});
    });

    it("环境变量关掉了遥测：使用档新增类别也不写回使用统计，不清“打开的本机日”", async () => {
        const target = await app();
        await usageOnTwoDaysAgo(target);
        const world = await start(target, {manifests: manifestHistory({usage: ["category"]}), env: {NBOOK_TELEMETRY: "off"}});
        expect(world.setting("usage")).toBe(true);
        expect((await world.sendState())?.usageSince).toBe(localDate(target.clock.now() - 2 * DAY));
    });
});

describe("再次告知写下（输出 14）", () => {
    it("记录改成最新版本；这次运行里随即放行，写入口收到两档都在的一份，不隔一次启动", async () => {
        const target = await app();
        await usageOnTwoDaysAgo(target, {heartbeat: true});
        const world = await start(target, {manifests: manifestHistory({anonymous: ["fields"], usage: ["fields"]})});
        expect((await status(world)).renotice).toEqual({kind: "fields", tiers: "both"});
        expect((await world.sendState())?.pending).toBeNull();

        const remote = await world.remoteWindow("w1");
        expect(await remote.finishNotice({where: "workbench"})).toEqual({ok: true, value: null});
        expect(await world.notice()).toEqual({where: "workbench", at: target.clock.now(), manifests: {anonymous: A + 1, usage: U + 1}});
        const current = await status(world);
        expect(current.renotice).toBeNull();
        expect(current.gate).toMatchObject({daily: {anonymous: OK, usage: OK}, heartbeat: OK, event: OK});
        const body = await daily(target, world);
        expect(body.manifest).toEqual({anonymous: A + 1, usage: U + 1});
        expect(body.usage).toBeDefined();
    });

    it("使用档新增类别、没能把开着的使用统计写回关：不拿使用档再次告知，确认也不解除它，记录里使用档的版本不变，发出的那份不带使用档", async () => {
        const target = await app();
        await usageOnTwoDaysAgo(target);
        // 设置文件所在的目录只读：设置的拥有者写不进新文件，写回关以失败结算（真实的写入失败，不经替身）。
        const settingsDir = join(target.dir, "state");
        await chmod(settingsDir, 0o555);
        try {
            const world = await start(target, {manifests: manifestHistory({anonymous: ["fields"], usage: ["category"]})});
            expect(world.setting("usage")).toBe(true);
            expect((await status(world)).renotice).toEqual({kind: "fields", tiers: "anonymous"});

            const remote = await world.remoteWindow("w1");
            expect(await remote.finishNotice({where: "workbench"})).toEqual({ok: true, value: null});
            expect((await world.notice())?.manifests).toEqual({anonymous: A + 1, usage: U});
            const current = await status(world);
            expect(current.renotice).toBeNull();
            expect(current.gate.daily).toEqual({anonymous: OK, usage: PAUSED});
            const body = await daily(target, world);
            expect(body.manifest).toEqual({anonymous: A + 1});
            expect(body.usage).toBeUndefined();
        } finally {
            await chmod(settingsDir, 0o755);
        }
    });

    it("匿名档停发时这一段里有过操作：再次告知写下之后，这一段的心跳随即排上，不等下一次操作", async () => {
        const target = await app();
        const world = await start(target, {manifests: manifestHistory({anonymous: ["fields"]}), heartbeat: true});
        const presence = await world.presenceWindow("p1");
        await presence();
        target.clock.advance(MINUTE);
        const heartbeats = (): string[] => target.ingest.requests.filter((item) => item.path === INGEST_PATHS.heartbeat).map((item) => (JSON.parse(item.body) as {activity: string}).activity).sort();
        expect(heartbeats()).toEqual([]);

        const remote = await world.remoteWindow("w1");
        expect(await remote.finishNotice({where: "workbench"})).toEqual({ok: true, value: null});
        // 发送时刻至多到段末前 30 秒：推到那一刻一定到点。“开着”与“有操作”各发一次；之后没有再调 presence()。
        const latest = (segmentOf(target.clock.now()) + 1) * HEARTBEAT_SEGMENT_MS - SEGMENT_END_MARGIN_MS;
        target.clock.advance(latest - target.clock.now());
        await waitUntil("the ingest receives both heartbeats", () => heartbeats().length === 2);
        expect(heartbeats()).toEqual(["active", "open"]);
    });
});
