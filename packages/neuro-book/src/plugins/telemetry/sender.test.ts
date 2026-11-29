/**
 * 每日上报的发送（docs/specs/telemetry/client.md 输出 4、6、7、8、13、15、17 与“失败与恢复”）：服务端是真实的内核实例，装真实的
 * 诊断、设置、`nbook.storage`、`nbook.stats`、`nbook.network` 与遥测；写入口是官方站统计模块的真实写入口（`testing/ingest.ts`），
 * 经本机端口收请求、记进真实的 SQLite。应用与写入口共用一只手动时钟，同一个根、同一只时钟再开一次就是重启。
 *
 * 推进时钟的规矩：发送器在存下待发的一份（或写下下一次尝试的时刻）之后同一步里排计时，所以读到它们之后计时一定已经排上；
 * 第一次尝试落在存下之后 10 分钟以内，推 10 分钟一定到点。推到点以后不再推，只等结果：请求在途时再推会撞上 15 秒的超时。
 */

import {afterEach, beforeEach, describe, expect, it} from "bun:test";
import {mkdir, rm} from "node:fs/promises";
import {join} from "node:path";

import type {DiagnosticRecord} from "@notnotype/nb-runtime/diagnostics";
import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {dailyReportSchema, INGEST_PATHS, LATEST_ANONYMOUS_MANIFEST, LATEST_USAGE_MANIFEST} from "@notnotype/nb-site-telemetry-contract";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import {Value} from "typebox/value";

import {checkPending, PENDING_MAX_ATTEMPTS, RETRY_BASE_MS} from "./backend/daily";
import {MAX_RETRY_WAIT_MS} from "./backend/egress";
import type {PendingDaily, SendState} from "./backend/records";
import {utcDay} from "./shared/facts";
import {startTestIngest} from "./testing/ingest";
import type {TestIngest} from "./testing/ingest";
import {NOTICE, telemetryWorld} from "./testing/world";
import type {TelemetryWorld, TelemetryWorldOptions} from "./testing/world";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** 第一次尝试落在存下之后的这段时间以内（client.md 输出 6）。 */
const FIRST_ATTEMPT_WITHIN = 10 * MINUTE;
const MANIFESTS = {anonymous: LATEST_ANONYMOUS_MANIFEST, usage: LATEST_USAGE_MANIFEST};

let root = "";
let clock: ManualClock;
let ingest: TestIngest;
const worlds: TelemetryWorld[] = [];

beforeEach(async () => {
    root = await createTestTmpRoot("neuro-book-telemetry", "sender");
    clock = new ManualClock();
    // 本机时区的 2026-11-27 12:00：离 UTC 零点足够远，同一天里推几个小时不会跨日。
    clock.advance(new Date(2026, 10, 27, 12, 0, 0).getTime());
    await mkdir(join(root, "ingest"));
    ingest = startTestIngest(join(root, "ingest"), clock);
});

afterEach(async () => {
    for (const world of worlds.splice(0)) await world.close();
    await ingest.close();
    await rm(root, {recursive: true, force: true});
});

/** 可重复的随机数（线性同余）：编号各不相同，发送时刻落在 1 到 10 分钟之间的哪一刻由种子定。 */
function seeded(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
        return state / 2 ** 32;
    };
}

let seed = 1;

/** 开（或重开）应用；缺省是发行构建、地址指向测试的写入口、告知在更早的运行里看过。 */
async function open(options: TelemetryWorldOptions = {}): Promise<TelemetryWorld> {
    const world = await telemetryWorld(join(root, "app"), clock, {params: {release: true, origin: ingest.origin, random: seeded(seed++)}, noticeBeforeStart: NOTICE, ...options});
    worlds.push(world);
    return world;
}

async function close(world: TelemetryWorld): Promise<void> {
    worlds.splice(worlds.indexOf(world), 1);
    await world.close();
}

async function state(world: TelemetryWorld): Promise<SendState> {
    const value = await world.sendState();
    if (value === null) throw new Error("send state is missing");
    return value;
}

/** 等发送器存下待发的一份。 */
function stored(world: TelemetryWorld): Promise<PendingDaily> {
    return waitUntil("the daily report is stored", async () => (await state(world)).pending);
}

/** 推到第一次尝试并等写入口收到第 `count` 个请求。 */
async function firstAttempt(world: TelemetryWorld, count: number): Promise<void> {
    await stored(world);
    clock.advance(FIRST_ATTEMPT_WITHIN);
    await waitUntil(`the ingest receives request ${String(count)}`, () => ingest.requests.length >= count);
}

/** 等写入口收下的那一份记进发送状态：待发的一份删掉、上一次成功的服务端日写下。 */
function accepted(world: TelemetryWorld): Promise<SendState> {
    return waitUntil("the accepted report is recorded", async () => {
        const value = await state(world);
        return value.pending === null && value.lastServerDay !== null ? value : null;
    });
}

/** 等这一次尝试按“稍后再试”结算：待发的一份记下了晚于此刻的下一次尝试时刻。 */
function retrying(world: TelemetryWorld, attempts: number): Promise<PendingDaily> {
    return waitUntil(`attempt ${String(attempts)} is scheduled for retry`, async () => {
        const pending = (await state(world)).pending;
        return pending !== null && pending.attempts === attempts && pending.notBefore !== null && pending.notBefore > clock.now() ? pending : null;
    });
}

function dataOf(record: DiagnosticRecord): Record<string, unknown> {
    return (record.data ?? {}) as Record<string, unknown>;
}

function body(index: number): Record<string, unknown> {
    return JSON.parse(ingest.requests[index]!.body) as Record<string, unknown>;
}

function isDaily(value: unknown, withUsage: boolean): boolean {
    return Value.Check(dailyReportSchema(LATEST_ANONYMOUS_MANIFEST, withUsage ? LATEST_USAGE_MANIFEST : null), value);
}

describe("告知与第一份上报", () => {
    it("写下告知的那次运行不发；下一次启动发出一份合格的每日上报（client.md 输出 4、6）", async () => {
        const first = await open({noticeBeforeStart: undefined});
        await first.writeNotice(NOTICE);
        // 改设置走发送器的同一条队列：读到它写下的“打开的本机日”时，告知记录变化引起的那一步已经走完，这一步不该存下待发的一份。
        await first.setSetting("usage", true);
        await waitUntil("the setting step ran", async () => (await state(first)).usageSince !== null);
        expect((await state(first)).pending).toBeNull();
        clock.advance(FIRST_ATTEMPT_WITHIN);
        await close(first);
        expect(ingest.requests).toHaveLength(0);

        const second = await open({noticeBeforeStart: undefined});
        await firstAttempt(second, 1);
        const recorded = await accepted(second);
        expect(ingest.requests[0]!.path).toBe(INGEST_PATHS.daily);
        expect(isDaily(body(0), false)).toBe(true);
        expect(body(0)).toMatchObject({daysSinceLast: "first", noticeSeen: "wizard", usageEnabled: true});
        expect(ingest.storedReportIds()).toEqual([body(0).reportId as string]);
        expect(recorded.lastServerDay).toBe(utcDay(clock.now()));
    });

    it("没有告知记录时不发", async () => {
        const world = await open({noticeBeforeStart: undefined, userSettings: {"nbook.telemetry/usage": true}});
        // 使用统计开着，激活时的那一步会写下“打开的本机日”：读到它说明那一步已经走完。
        await waitUntil("the startup step ran", async () => (await state(world)).usageSince !== null);
        clock.advance(FIRST_ATTEMPT_WITHIN);
        await close(world);
        expect(ingest.requests).toHaveLength(0);
    });
});

describe("哪些装配与环境不发（client.md 输出 15）", () => {
    // 想开遥测或改地址的环境变量：都不该起作用。
    const tempting = {NBOOK_TELEMETRY: "on", NBOOK_RELEASE_BUILD: "true", NBOOK_TELEMETRY_URL: "", NBOOK_TELEMETRY_ORIGIN: "", NBOOK_INGEST_ORIGIN: ""};
    const allOn = {"nbook.telemetry/basic": true, "nbook.telemetry/heartbeat": true, "nbook.telemetry/usage": true};

    async function expectSilent(options: TelemetryWorldOptions): Promise<void> {
        const world = await open({userSettings: allOn, ...options});
        await waitUntil("the startup step ran", async () => (await state(world)).usageSince !== null);
        clock.advance(FIRST_ATTEMPT_WITHIN);
        clock.advance(DAY);
        await close(world);
        expect(ingest.requests).toHaveLength(0);
        const reopened = await open({userSettings: allOn, ...options});
        expect((await state(reopened)).pending).toBeNull();
    }

    it("产品装配（不是发行构建）：设了各种环境变量、打开全部设置，写入口也收不到请求", async () => {
        const env = Object.fromEntries(Object.entries(tempting).map(([key, value]) => [key, value === "" ? ingest.origin : value]));
        await expectSilent({product: true, env});
    });

    it("NBOOK_TELEMETRY=off：发行构建也不发", async () => {
        await expectSilent({env: {NBOOK_TELEMETRY: " Off "}});
    });

    it("地址为空：发行构建也不发", async () => {
        await expectSilent({params: {release: true, origin: "", random: seeded(seed++)}});
    });
});

describe("一个服务端日一份（client.md 输出 6）", () => {
    it("同一天重启不再发；过了 UTC 零点发下一份，间隔一天", async () => {
        const world = await open();
        await firstAttempt(world, 1);
        await accepted(world);
        await close(world);

        const again = await open({userSettings: {"nbook.telemetry/usage": true}});
        // 改设置也走同一条队列；读到它写下的“打开的本机日”时，启动那一步已经判过“今天发过了”。
        await again.setSetting("usage", true);
        await waitUntil("the setting step ran", async () => (await state(again)).usageSince !== null);
        expect((await state(again)).pending).toBeNull();
        expect(again.events("telemetry.compose-failed")).toHaveLength(0);
        clock.advance(FIRST_ATTEMPT_WITHIN);
        expect(ingest.requests).toHaveLength(1);

        clock.advance(DAY - (clock.now() % DAY));
        await firstAttempt(again, 2);
        await accepted(again);
        expect(isDaily(body(1), false)).toBe(true);
        expect(body(1).daysSinceLast).toBe(1);
        expect(ingest.storedReportIds()).toHaveLength(2);
    });
});

describe("重发与去重（client.md 输出 7、协议输出 2）", () => {
    it("回应丢了：重启后用同一个编号重发，写入口只记一份", async () => {
        const world = await open();
        ingest.loseNextResponse();
        await firstAttempt(world, 1);
        await retrying(world, 1);
        await close(world);
        expect(ingest.storedReportIds()).toHaveLength(1);

        const again = await open();
        await firstAttempt(again, 2);
        await accepted(again);
        expect(body(1).reportId).toBe(body(0).reportId);
        expect(ingest.storedReportIds()).toEqual([body(0).reportId as string]);
    });

    it("拿到 200 之后、写下发送状态之前停下：重启后重发同一份，写入口只记一份", async () => {
        // 进程在这一步被结束时发送状态一个字都没写；这里让那次写入失败，落盘的状态与被结束时相同（待发的一份还在）。
        const faults = {saveFails: (value: SendState) => value.pending === null && value.lastServerDay !== null};
        const world = await open({faults});
        await firstAttempt(world, 1);
        await waitUntil("the failed write is reported", () => world.events("telemetry.state-unwritable").some((record) => dataOf(record).step === "accepted"));
        await close(world);
        expect(ingest.storedReportIds()).toHaveLength(1);

        const again = await open();
        await firstAttempt(again, 2);
        await accepted(again);
        expect(body(1).reportId).toBe(body(0).reportId);
        expect(ingest.storedReportIds()).toHaveLength(1);
    });
});

describe("发出之前的核对（client.md 输出 8、17）", () => {
    it("存下之后关掉基础统计：这一份丢弃，不再发", async () => {
        const world = await open();
        await stored(world);
        await world.setSetting("basic", false);
        await waitUntil("the report is discarded", async () => (await state(world)).pending === null);
        expect(world.events("telemetry.report-discarded").map((record) => dataOf(record).reason)).toEqual(["anonymous-off"]);
        clock.advance(FIRST_ATTEMPT_WITHIN);
        await close(world);
        expect(ingest.requests).toHaveLength(0);
    });

    it("存下之后关掉使用统计：发出的那一份去掉使用档，与预览的原文逐字节相同（输出 13）", async () => {
        // 使用统计打开的当天整天不报（输出 9）：第一天、第二天各发一份只有匿名档的，第三天那份才带第二天的数。
        const world = await open({userSettings: {"nbook.telemetry/usage": true}});
        for (const count of [1, 2]) {
            await firstAttempt(world, count);
            await accepted(world);
            clock.advance(DAY - (clock.now() % DAY));
        }
        const pending = await stored(world);
        expect(JSON.parse(pending.body)).toHaveProperty("usage");
        expect(pending.usageDay).not.toBeNull();

        await world.setSetting("usage", false);
        await waitUntil("usage is turned off", async () => (await state(world)).usageSince === null);
        const preview = checkPending((await state(world)).pending!, {anonymous: true, usage: false, usageEnabled: false, manifests: {anonymous: MANIFESTS.anonymous.version, usage: MANIFESTS.usage.version}}, MANIFESTS);
        clock.advance(FIRST_ATTEMPT_WITHIN);
        await waitUntil("the third report arrives", () => ingest.requests.length >= 3);
        const recorded = await accepted(world);

        expect(preview.kind).toBe("send");
        expect(ingest.requests[2]!.body).toBe(preview.kind === "send" ? preview.body : "");
        expect(isDaily(body(2), false)).toBe(true);
        expect(body(2)).not.toHaveProperty("usage");
        expect(body(2).manifest).toEqual({anonymous: MANIFESTS.anonymous.version});
        expect(body(2).usageEnabled).toBe(false);
        expect(recorded.lastReportedLocalDay).toBeNull();
    });

    it("带着使用档发出：收到的请求体与预览的原文逐字节相同，成功后记下报过的本机日", async () => {
        const world = await open({userSettings: {"nbook.telemetry/usage": true}});
        for (const count of [1, 2]) {
            await firstAttempt(world, count);
            await accepted(world);
            clock.advance(DAY - (clock.now() % DAY));
        }
        const pending = await stored(world);
        const preview = checkPending(pending, {anonymous: true, usage: true, usageEnabled: true, manifests: {anonymous: MANIFESTS.anonymous.version, usage: MANIFESTS.usage.version}}, MANIFESTS);
        clock.advance(FIRST_ATTEMPT_WITHIN);
        await waitUntil("the third report arrives", () => ingest.requests.length >= 3);
        const recorded = await accepted(world);

        expect(preview.kind).toBe("send");
        expect(ingest.requests[2]!.body).toBe(preview.kind === "send" ? preview.body : "");
        expect(isDaily(body(2), true)).toBe(true);
        expect(recorded.lastReportedLocalDay).toBe(pending.usageDay);
    });
});

describe("回应的归类（client.md“失败与恢复”）", () => {
    for (const [status, reason, responseBody] of [[400, "invalid-report", JSON.stringify({error: "invalid_report"})], [413, "too-large", undefined], [302, "redirect", undefined], [404, "unexpected-status", undefined]] as const) {
        it(`${String(status)}：丢弃、记诊断，不再重发`, async () => {
            const world = await open();
            ingest.script({status, ...(responseBody === undefined ? {} : {body: responseBody}), ...(status === 302 ? {headers: {location: "http://127.0.0.1:1/elsewhere"}} : {})});
            await firstAttempt(world, 1);
            await waitUntil("the report is discarded", async () => (await state(world)).pending === null);
            expect(world.events("telemetry.report-discarded").map((record) => [dataOf(record).reason, dataOf(record).status])).toEqual([[reason, status]]);
            expect(world.events("telemetry.report-discarded").every((record) => record.level === "warn")).toBe(true);
            clock.advance(MAX_RETRY_WAIT_MS);
            await close(world);
            expect(ingest.requests).toHaveLength(1);
            expect(ingest.storedReportIds()).toHaveLength(0);
        });
    }

    it("429：按 Retry-After 的秒数再发，同一个编号", async () => {
        const world = await open();
        ingest.script({status: 429, headers: {"retry-after": "120"}});
        await firstAttempt(world, 1);
        const pending = await retrying(world, 1);
        expect(pending.notBefore! - clock.now()).toBe(120_000);
        clock.advance(119_000);
        expect(ingest.requests).toHaveLength(1);
        clock.advance(1_000);
        await waitUntil("the retry arrives", () => ingest.requests.length >= 2);
        await accepted(world);
        expect(body(1).reportId).toBe(body(0).reportId);
    });

    it("429：Retry-After 超过 6 小时按 6 小时；HTTP 日期也认", async () => {
        const world = await open();
        ingest.script({status: 429, headers: {"retry-after": String(48 * 3600)}});
        await firstAttempt(world, 1);
        const capped = await retrying(world, 1);
        expect(capped.notBefore! - clock.now()).toBe(MAX_RETRY_WAIT_MS);

        ingest.script({status: 429, headers: {"retry-after": new Date(clock.now() + MAX_RETRY_WAIT_MS + 30 * MINUTE).toUTCString()}});
        clock.advance(MAX_RETRY_WAIT_MS);
        await waitUntil("the second attempt arrives", () => ingest.requests.length >= 2);
        const dated = await retrying(world, 2);
        // 日期由“此刻加 30 分钟”写出、精确到秒；此刻没有走，等待就是 30 分钟。
        expect(dated.notBefore! - clock.now()).toBe(30 * MINUTE);
    });

    it("5xx：从 1 分钟起逐次加倍地重发，之后成功", async () => {
        const world = await open();
        ingest.script({status: 503}, {status: 500});
        await firstAttempt(world, 1);
        expect((await retrying(world, 1)).notBefore! - clock.now()).toBe(RETRY_BASE_MS);
        clock.advance(RETRY_BASE_MS);
        await waitUntil("the second attempt arrives", () => ingest.requests.length >= 2);
        expect((await retrying(world, 2)).notBefore! - clock.now()).toBe(2 * RETRY_BASE_MS);
        clock.advance(2 * RETRY_BASE_MS);
        await waitUntil("the third attempt arrives", () => ingest.requests.length >= 3);
        await accepted(world);
        expect(new Set(ingest.requests.map((request) => (JSON.parse(request.body) as {reportId: string}).reportId)).size).toBe(1);
        expect(world.events("telemetry.send-retry").map((record) => [dataOf(record).reason, dataOf(record).status])).toEqual([["server-error", 503], ["server-error", 500]]);
    });

    it("连不上：稍后重发，写入口回来之后送到", async () => {
        const world = await open();
        await ingest.stop();
        await stored(world);
        clock.advance(FIRST_ATTEMPT_WITHIN);
        const pending = await retrying(world, 1);
        expect(world.events("telemetry.send-retry").map((record) => dataOf(record).reason)).toEqual(["unreachable"]);
        ingest.listen();
        clock.advance(pending.notBefore! - clock.now());
        await waitUntil("the retry arrives", () => ingest.requests.length >= 1);
        await accepted(world);
        expect(ingest.storedReportIds()).toEqual([pending.reportId]);
    });

    it("已尝试 16 次还没被确认：丢弃，不再发", async () => {
        const world = await open();
        ingest.script(...Array.from({length: PENDING_MAX_ATTEMPTS + 4}, () => ({status: 503})));
        await firstAttempt(world, 1);
        for (let attempts = 1; attempts < PENDING_MAX_ATTEMPTS; attempts += 1) {
            const pending = await retrying(world, attempts);
            clock.advance(pending.notBefore! - clock.now());
            await waitUntil(`attempt ${String(attempts + 1)} arrives`, () => ingest.requests.length >= attempts + 1);
        }
        await waitUntil("the report is discarded", async () => (await state(world)).pending === null);
        expect(world.events("telemetry.report-discarded").map((record) => dataOf(record).reason)).toEqual(["expired"]);
        clock.advance(MAX_RETRY_WAIT_MS);
        await close(world);
        expect(ingest.requests).toHaveLength(PENDING_MAX_ATTEMPTS);
    }, 20_000);

    it("存下超过 48 小时还没被确认：丢弃，不再发", async () => {
        const world = await open();
        ingest.script(...Array.from({length: 20}, () => ({status: 429, headers: {"retry-after": String(MAX_RETRY_WAIT_MS / 1000)}})));
        const storedAt = (await stored(world)).storedAt;
        clock.advance(FIRST_ATTEMPT_WITHIN);
        let attempts = 0;
        for (;;) {
            await waitUntil(`attempt ${String(attempts + 1)} settles`, async () => {
                const pending = (await state(world)).pending;
                return pending === null || (pending.attempts === attempts + 1 && pending.notBefore !== null && pending.notBefore > clock.now());
            });
            attempts += 1;
            const pending = (await state(world)).pending;
            if (pending === null) break;
            if (clock.now() - storedAt >= 48 * HOUR) throw new Error("the report outlived 48 hours");
            clock.advance(pending.notBefore! - clock.now());
            // 到点那一次若已过 48 小时就不发、直接丢弃。
            if (clock.now() - storedAt >= 48 * HOUR) {
                await waitUntil("the report is discarded", async () => (await state(world)).pending === null);
                break;
            }
        }
        expect(world.events("telemetry.report-discarded").map((record) => dataOf(record).reason)).toEqual(["expired"]);
        expect(ingest.requests.length).toBeLessThan(PENDING_MAX_ATTEMPTS);
        expect(ingest.requests.length).toBe(Math.ceil((48 * HOUR - FIRST_ATTEMPT_WITHIN) / MAX_RETRY_WAIT_MS));
    }, 20_000);
});

describe("停止（client.md“时序与寿命”）", () => {
    it("停止时取消计时：停下之后推时钟不出网，下一次启动接着用存下的那一份", async () => {
        const world = await open();
        const pending = await stored(world);
        await close(world);
        clock.advance(FIRST_ATTEMPT_WITHIN);
        expect(ingest.requests).toHaveLength(0);

        const again = await open();
        await firstAttempt(again, 1);
        await accepted(again);
        expect(body(0).reportId).toBe(pending.reportId);
    });
});
