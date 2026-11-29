/**
 * “查看将要发送的内容”（docs/specs/telemetry/client.md 输出 13、验收 4）与发送成功后的 `changed`：窗口经真实的内核远程服务调 `preview()`，
 * 服务端是真实的遥测、存储、设置与本机统计（`testing/world.ts`），写入口是官方站统计模块的真实写入口（`testing/ingest.ts`）。预览交回的
 * 原文与随后写入口收到的请求体逐字节比较。
 *
 * 推进时钟的规矩同 `sender.test.ts`：读到存下的一份之后它的第一次尝试已经排上，落在 10 分钟以内；推到点以后不再推，只等结果。
 */

import {afterEach, beforeEach, describe, expect, it} from "bun:test";
import {mkdir, rm} from "node:fs/promises";
import {join} from "node:path";

import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import type {RemoteUse} from "@notnotype/nb-runtime/remote";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import type {PendingDaily, SendState} from "./backend/records";
import type {TelemetryPreview, TelemetryStatus, telemetryContract} from "./shared/contracts";
import {startTestIngest} from "./testing/ingest";
import type {TestIngest} from "./testing/ingest";
import {NOTICE, telemetryWorld} from "./testing/world";
import type {TelemetryWorld, TelemetryWorldOptions} from "./testing/world";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const FIRST_ATTEMPT_WITHIN = 10 * MINUTE;

let root = "";
let clock: ManualClock;
let ingest: TestIngest;
let counter = 0;
const worlds: TelemetryWorld[] = [];

beforeEach(async () => {
    root = await createTestTmpRoot("neuro-book-telemetry", "preview");
    clock = new ManualClock();
    // 本机时区的 2026-11-27 12:00：推一两个小时不跨 UTC 日（同 sender.test.ts）。
    clock.advance(new Date(2026, 10, 27, 12, 0, 0).getTime());
    await mkdir(join(root, "ingest"));
    ingest = startTestIngest(join(root, "ingest"), clock);
});

afterEach(async () => {
    for (const world of worlds.splice(0)) await world.close();
    await ingest.close();
    await rm(root, {recursive: true, force: true});
});

/** 开应用：缺省是发行构建、地址指向测试的写入口、告知在更早的运行里看过。同一个 `name` 再开一次就是重启。 */
async function open(options: TelemetryWorldOptions = {}, name = `app-${String(++counter)}`): Promise<TelemetryWorld> {
    const world = await telemetryWorld(join(root, name), clock, {params: {release: true, origin: ingest.origin, random: Math.random}, noticeBeforeStart: NOTICE, ...options});
    worlds.push(world);
    return world;
}

async function state(world: TelemetryWorld): Promise<SendState> {
    const value = await world.sendState();
    if (value === null) throw new Error("send state is missing");
    return value;
}

function stored(world: TelemetryWorld): Promise<PendingDaily> {
    return waitUntil("the daily report is stored", async () => (await state(world)).pending);
}

async function preview(remote: RemoteUse<typeof telemetryContract>): Promise<TelemetryPreview> {
    const result = await remote.preview({});
    if (!result.ok) throw new Error(`preview() failed: ${JSON.stringify(result)}`);
    return result.value;
}

function bodyOf(value: TelemetryPreview): string {
    if (value.state !== "pending") throw new Error(`the preview has no body: ${value.state}`);
    return value.body;
}

/** 推到第一次尝试，等写入口收到第 `count` 个请求、发送状态记下收下的那一份。 */
async function sendNow(world: TelemetryWorld, count: number): Promise<void> {
    clock.advance(FIRST_ATTEMPT_WITHIN);
    await waitUntil(`the ingest receives request ${String(count)}`, () => ingest.requests.length >= count);
    await waitUntil("the accepted report is recorded", async () => (await state(world)).pending === null);
}

/** 让第一份发出并收下，推整整一天，等第二天那一份存下。 */
async function nextDay(world: TelemetryWorld, count: number): Promise<PendingDaily> {
    await stored(world);
    await sendNow(world, count);
    clock.advance(DAY);
    return stored(world);
}

describe("预览的原文（client.md 输出 13）", () => {
    it("存下的一份：预览交回的原文与随后写入口收到的请求体逐字节相同；收下之后预览是“今天已发送”", async () => {
        const world = await open();
        const remote = await world.remoteWindow("w1");
        const pending = await stored(world);
        const shown = bodyOf(await preview(remote));
        expect(shown).toBe(pending.body);
        // 再看一次还是同一份：核对不改没有变化的原文。
        expect(bodyOf(await preview(remote))).toBe(shown);

        await sendNow(world, 1);
        expect(ingest.requests[0]!.body).toBe(shown);
        expect(await preview(remote)).toEqual({state: "sent"});
    });

    it("打开使用统计后立即预览，再让它发出：两者逐字节相同，不带打开之前的数（验收 4）", async () => {
        const world = await open();
        const remote = await world.remoteWindow("w1");
        // 第一天发一份；第二天的那一份存下时使用统计关着。
        const before = await nextDay(world, 1);
        expect(JSON.parse(before.body)).toMatchObject({usageEnabled: false});

        await world.setSetting("usage", true);
        const shown = bodyOf(await preview(remote));
        const parsed = JSON.parse(shown) as Record<string, unknown>;
        expect(parsed.usageEnabled).toBe(true);
        expect(parsed).not.toHaveProperty("usage");
        // 核对改了原文（使用统计的开关），写回了存下的那一份。
        expect((await state(world)).pending?.body).toBe(shown);

        await sendNow(world, 2);
        expect(ingest.requests[1]!.body).toBe(shown);
    });

    it("带着使用档存下之后关掉又打开使用统计：预览去掉了重新打开之前的数并写回，发出的与它相同", async () => {
        const world = await open({userSettings: {"nbook.telemetry/usage": true}});
        const remote = await world.remoteWindow("w1");
        await nextDay(world, 1);
        await sendNow(world, 2);
        clock.advance(DAY);
        const withUsage = await stored(world);
        expect(JSON.parse(withUsage.body)).toHaveProperty("usage");
        expect(JSON.parse(bodyOf(await preview(remote)))).toHaveProperty("usage");

        await world.setSetting("usage", false);
        await world.setSetting("usage", true);
        const shown = bodyOf(await preview(remote));
        expect(JSON.parse(shown)).not.toHaveProperty("usage");
        expect((await state(world)).pending).toMatchObject({body: shown, usageDay: null});

        await sendNow(world, 3);
        expect(ingest.requests[2]!.body).toBe(shown);
    });

    it("关掉使用统计：预览里不再有使用档，发出的与它相同", async () => {
        const world = await open({userSettings: {"nbook.telemetry/usage": true}});
        const remote = await world.remoteWindow("w1");
        await nextDay(world, 1);
        await sendNow(world, 2);
        clock.advance(DAY);
        expect(JSON.parse((await stored(world)).body)).toHaveProperty("usage");

        await world.setSetting("usage", false);
        const shown = bodyOf(await preview(remote));
        expect(JSON.parse(shown)).not.toHaveProperty("usage");
        expect(JSON.parse(shown)).toMatchObject({usageEnabled: false});

        await sendNow(world, 3);
        expect(ingest.requests[2]!.body).toBe(shown);
    });
});

describe("没有原文时的状态与先后（client.md 输出 13、15）", () => {
    it("基础统计关掉：预览是“已关闭”，存下的一份随之丢弃", async () => {
        const world = await open();
        const remote = await world.remoteWindow("w1");
        await stored(world);
        await world.setSetting("basic", false);
        expect(await preview(remote)).toEqual({state: "off"});
        await waitUntil("the report is discarded", async () => (await state(world)).pending === null);
    });

    it("环境变量关掉：env-off，先于不是发行构建与基础统计关着", async () => {
        const world = await open({params: {release: false, origin: ingest.origin, random: Math.random}, env: {NBOOK_TELEMETRY: "off"}, userSettings: {"nbook.telemetry/basic": false}});
        expect(await preview(await world.remoteWindow("w1"))).toEqual({state: "env-off"});
    });

    it("不是发行构建：not-release，先于基础统计关着", async () => {
        const world = await open({params: {release: false, origin: ingest.origin, random: Math.random}, userSettings: {"nbook.telemetry/basic": false}});
        expect(await preview(await world.remoteWindow("w1"))).toEqual({state: "not-release"});
    });

    it("上一次运行存下的一份、这次运行环境变量关掉：不给原文，报 env-off，那一份留着", async () => {
        const first = await open({}, "restarted");
        const pending = await stored(first);
        worlds.splice(worlds.indexOf(first), 1);
        await first.close();
        const again = await open({env: {NBOOK_TELEMETRY: "off"}}, "restarted");
        expect(await preview(await again.remoteWindow("w1"))).toEqual({state: "env-off"});
        expect((await state(again)).pending?.reportId).toBe(pending.reportId);
    });

    it("告知是这次运行写下的、还没有告知：下次启动后才有", async () => {
        const world = await open({noticeBeforeStart: undefined});
        const remote = await world.remoteWindow("w1");
        expect(await preview(remote)).toEqual({state: "next-run"});
        expect(await remote.finishNotice({where: "workbench"})).toEqual({ok: true, value: null});
        expect(await preview(remote)).toEqual({state: "next-run"});
        expect((await state(world)).pending).toBeNull();
    });
});

describe("发送成功推 changed（client.md 输出 16）", () => {
    it("每日上报被收下之后，订阅的窗口收到带日期的“最近一次发送”", async () => {
        const world = await open();
        const remote = await world.remoteWindow("w1");
        const received: TelemetryStatus[] = [];
        const subscribed = await remote.events.changed.subscribe({}, (status) => void received.push(status));
        if (!subscribed.ok) throw new Error(`changed was not subscribed: ${subscribed.code}`);
        await stored(world);
        expect(received).toHaveLength(0);
        await sendNow(world, 1);
        const day = (await state(world)).lastServerDay;
        await waitUntil("the window hears the accepted report", () => received.some((status) => status.lastSent.state === "date"));
        expect(received.at(-1)?.lastSent).toEqual({state: "date", day: day!});
    });
});
