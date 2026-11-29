/**
 * 在线心跳（docs/specs/telemetry/client.md 输出 11、17；协议的 `POST /v1/heartbeat`）：服务端与写入口同 `sender.test.ts`（真实的内核
 * 实例与官方站的真实写入口，共用一只手动时钟）；“有过用户操作”由窗口经真实的内核远程服务调 `presence()`（`presenceWindow`），
 * 服务端回应时这一段的发送已经排好。
 *
 * 每个用例先让当天的每日上报发完（之后到 UTC 零点之前它不再出网），再对齐到一段的开头。推进时钟的规矩：
 * - 排好的发送落在这一段之内，推到这一段的最后一毫秒（`toSegmentEnd`）一定到点；不推过段末，否则到点的回调已经在下一段，按“机器
 *   睡眠之后才醒”不发。
 * - 随机数由用例控制（`fraction`）：给定时，段内的发送时刻跟着它；不给时是可重复的伪随机数。
 * - 心跳在途时再推超过 15 秒会撞上出口的超时；那只多一条诊断，不影响收到几次请求，只有断言诊断的用例才先等结果。
 */

import {afterEach, beforeEach, describe, expect, it} from "bun:test";
import {mkdir, rm} from "node:fs/promises";
import {join} from "node:path";

import type {DiagnosticRecord} from "@notnotype/nb-runtime/diagnostics";
import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {heartbeatReportSchema, INGEST_PATHS, LATEST_ANONYMOUS_MANIFEST} from "@notnotype/nb-site-telemetry-contract";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import {Value} from "typebox/value";

import {HEARTBEAT_SEGMENT_MS, segmentOf} from "./backend/heartbeat";
import type {SendState} from "./backend/records";
import {startTestIngest} from "./testing/ingest";
import type {ReceivedRequest, TestIngest} from "./testing/ingest";
import {NOTICE, telemetryWorld} from "./testing/world";
import type {SendStateFaults, TelemetryWorld, TelemetryWorldOptions} from "./testing/world";

const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const SEGMENT = HEARTBEAT_SEGMENT_MS;

/** 能往回拨的手动时钟：`now()` 比推进的总量少 `back`；排下的计时照旧按推进的量到点。 */
class RewindableClock extends ManualClock {
    back = 0;
    override now(): number {
        return super.now() - this.back;
    }
}

let root = "";
let clock: ManualClock;
let ingest: TestIngest;
const worlds: TelemetryWorld[] = [];
/** 用例给定的随机数；为 null 时用伪随机数。 */
let fraction: number | null = null;

beforeEach(async () => {
    root = await createTestTmpRoot("neuro-book-telemetry", "heartbeat");
    clock = new ManualClock();
    clock.advance(new Date(2026, 10, 27, 12, 0, 0).getTime());
    fraction = null;
    await mkdir(join(root, "ingest"));
    ingest = startTestIngest(join(root, "ingest"), clock);
});

afterEach(async () => {
    for (const world of worlds.splice(0)) await world.close();
    await ingest.close();
    await rm(root, {recursive: true, force: true});
});

function seeded(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
        return state / 2 ** 32;
    };
}

let seed = 1;

interface Opened {
    readonly world: TelemetryWorld;
    /** 窗口里有过一次用户操作。 */
    readonly presence: () => Promise<void>;
}

/** 开（或重开）应用并起一个窗口；缺省是发行构建、地址指向测试的写入口、告知在更早的运行里看过。 */
async function open(options: TelemetryWorldOptions = {}): Promise<Opened> {
    const pseudo = seeded(seed++);
    const world = await telemetryWorld(join(root, "app"), clock, {params: {release: true, origin: ingest.origin, random: () => fraction ?? pseudo()}, noticeBeforeStart: NOTICE, ...options});
    worlds.push(world);
    return {world, presence: await world.presenceWindow("w1")};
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

/** 让当天的每日上报发完：第一次尝试落在启动后 10 分钟以内。 */
async function dailySent(world: TelemetryWorld): Promise<void> {
    await waitUntil("the daily report is stored", async () => (await state(world)).pending);
    clock.advance(10 * MINUTE);
    await waitUntil("the daily report is accepted", async () => {
        const value = await state(world);
        return value.pending === null && value.lastServerDay !== null;
    });
}

/** 推到下一段的开头，交回这一段。 */
function toNextSegment(): number {
    clock.advance(SEGMENT - (clock.now() % SEGMENT));
    return segmentOf(clock.now());
}

/** 推到这一段的最后一毫秒。 */
function toSegmentEnd(): void {
    clock.advance(SEGMENT - 1 - (clock.now() % SEGMENT));
}

function beats(): ReceivedRequest[] {
    return ingest.requests.filter((request) => request.path === INGEST_PATHS.heartbeat);
}

function beatSegments(): number[] {
    return beats().map((request) => segmentOf(request.at));
}

function arrived(count: number): Promise<true> {
    return waitUntil(`heartbeat ${String(count)} arrives`, () => beats().length >= count);
}

function dataOf(record: DiagnosticRecord): Record<string, unknown> {
    return (record.data ?? {}) as Record<string, unknown>;
}

describe("在线心跳（client.md 输出 11）", () => {
    it("有操作的段在段内发一次；没有操作的段不发", async () => {
        const {world, presence} = await open();
        await dailySent(world);
        const first = toNextSegment();
        clock.advance(MINUTE);
        const operatedAt = clock.now();
        await presence();
        toSegmentEnd();
        await arrived(1);
        expect(beats()[0]!.at).toBeGreaterThanOrEqual(operatedAt);
        expect(segmentOf(beats()[0]!.at)).toBe(first);

        // 下一段没有操作：推完整段；再下一段有操作，只多那一段的一次。
        clock.advance(1);
        toSegmentEnd();
        clock.advance(1 + MINUTE);
        await presence();
        toSegmentEnd();
        await arrived(2);
        expect(beatSegments()).toEqual([first, first + 2]);
    });

    it("请求体合乎协议，appVersion 与 form 与每日上报相同", async () => {
        const {world, presence} = await open();
        await dailySent(world);
        toNextSegment();
        await presence();
        toSegmentEnd();
        await arrived(1);
        const daily = JSON.parse(ingest.requests.find((request) => request.path === INGEST_PATHS.daily)!.body) as Record<string, unknown>;
        const beat: unknown = JSON.parse(beats()[0]!.body);
        expect(Value.Check(heartbeatReportSchema(LATEST_ANONYMOUS_MANIFEST), beat)).toBe(true);
        expect(beat).toEqual({manifest: {anonymous: LATEST_ANONYMOUS_MANIFEST.version}, appVersion: daily.appVersion, form: daily.form});
    });

    it("同一段里多次操作只发一次", async () => {
        const {world, presence} = await open();
        await dailySent(world);
        const first = toNextSegment();
        // 发送时刻就是操作的那一刻：推一毫秒就到点。等它到了再往后推，否则在途的心跳会撞上出口的 15 秒超时（见文件头）。
        fraction = 0;
        await presence();
        clock.advance(1);
        await arrived(1);
        // 这一段里后面的操作：要是又排了一次，推一毫秒就让它到点。只推一毫秒，多出来的那次在途时不会被超时截掉。
        for (let index = 0; index < 2; index += 1) {
            await presence();
            clock.advance(1);
        }
        // 再来一次往返，给多出来的请求到达写入口的时间，再推到段末。
        await presence();
        toSegmentEnd();
        clock.advance(1);
        await presence();
        clock.advance(1);
        await arrived(2);
        expect(beatSegments()).toEqual([first, first + 1]);
    });

    it("段边界前后：各算各的段；计时晚到下一段时不补发", async () => {
        const {world, presence} = await open();
        await dailySent(world);
        const first = toNextSegment();
        // 离段末 31 秒：发送时刻落在剩下的 1 秒里（段末前 30 秒以内不发，见下一条）。
        clock.advance(SEGMENT - 31_000);
        const operatedAt = clock.now();
        await presence();
        toSegmentEnd();
        await arrived(1);
        expect(beats()[0]!.at).toBeGreaterThanOrEqual(operatedAt);

        clock.advance(1);
        await presence();
        toSegmentEnd();
        await arrived(2);
        expect(beatSegments()).toEqual([first, first + 1]);

        // 段末前 40 秒操作、排在段末前 30 秒左右；时钟一下子跳过段末（机器睡眠），回调醒在下一段：不发。下一段里的操作照常发。
        clock.advance(1 + SEGMENT - 40_000);
        fraction = 0.999;
        await presence();
        clock.advance(45_000);
        fraction = null;
        await presence();
        toSegmentEnd();
        await arrived(3);
        expect(beatSegments()).toEqual([first, first + 1, first + 3]);
    });

    it("发送时刻离段末至少 30 秒：随机数取到最大也在那之前；离段末不足 30 秒的操作这一段不发，下一段照常", async () => {
        const {world, presence} = await open();
        await dailySent(world);
        const first = toNextSegment();
        clock.advance(SEGMENT - 40_000);
        fraction = 0.999;
        await presence();
        // 推到段末前 30 秒的前一毫秒：排好的发送已经到点。
        clock.advance(10_000 - 1);
        await arrived(1);

        // 下一段离段末 20 秒才有操作：随机数为 0 时也不排，推一毫秒不出网；再下一段的操作照常发。
        clock.advance(1 + 30_000);
        clock.advance(SEGMENT - 20_000);
        fraction = 0;
        await presence();
        clock.advance(1);
        toSegmentEnd();
        clock.advance(1);
        await presence();
        clock.advance(1);
        await arrived(2);
        expect(beatSegments()).toEqual([first, first + 2]);
    });

    it("在线心跳关着时窗口有操作，这一段里打开：这一段发一次", async () => {
        const {world, presence} = await open();
        await dailySent(world);
        const first = toNextSegment();
        await world.setSetting("heartbeat", false);
        clock.advance(MINUTE);
        await presence();
        // 关着时不排：推 5 分钟也不出网。
        clock.advance(5 * MINUTE);
        fraction = 0;
        await world.setSetting("heartbeat", true);
        clock.advance(1);
        await arrived(1);
        expect(beatSegments()).toEqual([first]);
    });

    it("排好之后关掉、过了原定的时刻再打开：这一段只发一次，时刻在打开之后", async () => {
        const {world, presence} = await open();
        await dailySent(world);
        const first = toNextSegment();
        // 段内 1 分钟操作，排在约 7.75 分钟处。
        fraction = 0.5;
        clock.advance(MINUTE);
        await presence();
        await world.setSetting("heartbeat", false);
        clock.advance(10 * MINUTE);
        const reopenedAt = clock.now();
        await world.setSetting("heartbeat", true);
        toSegmentEnd();
        await arrived(1);
        expect(beats()[0]!.at).toBeGreaterThanOrEqual(reopenedAt);

        // 再来一段的往返，给多出来的请求到达写入口的时间。
        fraction = 0;
        clock.advance(1);
        await presence();
        clock.advance(1);
        await arrived(2);
        expect(beatSegments()).toEqual([first, first + 1]);
    });
});

describe("记下的段与重启（client.md 输出 11）", () => {
    it("回应丢了：这一段算发过，不重试；重启之后同一段也不再发", async () => {
        const {world, presence} = await open();
        await dailySent(world);
        const first = toNextSegment();
        fraction = 0;
        ingest.loseNextResponse();
        clock.advance(MINUTE);
        await presence();
        clock.advance(1);
        await arrived(1);
        await waitUntil("the lost response is reported", () => world.events("telemetry.heartbeat-failed").length > 0);
        expect((await state(world)).lastHeartbeatSegment).toBe(first);
        await close(world);

        // 重开之后同一段里再有操作：不再发。
        const again = await open();
        await again.presence();
        clock.advance(MINUTE);
        toSegmentEnd();
        clock.advance(1);
        await again.presence();
        clock.advance(1);
        await arrived(2);
        expect(beatSegments()).toEqual([first, first + 1]);
        expect((await state(again.world)).lastHeartbeatSegment).toBe(first + 1);
    });

    it("本机时钟快了 30 天时发过一次心跳、之后改回再启动：照常发，不等真实时间追上记下的那一段", async () => {
        const fast = new ManualClock();
        fast.advance(clock.now() + 30 * DAY);
        const early = await telemetryWorld(join(root, "app"), fast, {params: {release: true, origin: ingest.origin, random: () => 0}, noticeBeforeStart: NOTICE});
        worlds.push(early);
        const earlyPresence = await early.presenceWindow("w1");
        await waitUntil("the daily report is stored", async () => (await state(early)).pending);
        fast.advance(10 * MINUTE);
        await waitUntil("the daily report is accepted", async () => (await state(early)).pending === null);
        fast.advance(SEGMENT - (fast.now() % SEGMENT));
        await earlyPresence();
        fast.advance(1);
        await arrived(1);
        expect((await state(early)).lastHeartbeatSegment).toBe(segmentOf(fast.now()));
        await close(early);

        // 改回之后：当天的每日上报已经按服务端日发过，不再出网；有操作的段照常发心跳。
        const {world, presence} = await open();
        const first = toNextSegment();
        fraction = 0;
        await presence();
        clock.advance(1);
        await arrived(2);
        expect(segmentOf(beats()[1]!.at)).toBe(first);
        expect((await state(world)).lastHeartbeatSegment).toBe(first);
    });

    it("运行中本机时钟往回拨过：记下的段晚于此刻也照常发", async () => {
        const wall = new RewindableClock();
        wall.advance(clock.now() + 30 * DAY);
        const world = await telemetryWorld(join(root, "app"), wall, {params: {release: true, origin: ingest.origin, random: () => 0}, noticeBeforeStart: NOTICE});
        worlds.push(world);
        const presence = await world.presenceWindow("w1");
        await waitUntil("the daily report is stored", async () => (await state(world)).pending);
        wall.advance(10 * MINUTE);
        await waitUntil("the daily report is accepted", async () => (await state(world)).pending === null);
        wall.advance(SEGMENT - (wall.now() % SEGMENT));
        await presence();
        wall.advance(1);
        await arrived(1);

        // 拨回 30 天：在拨回之后的下一段里操作。
        wall.back = 30 * DAY;
        wall.advance(SEGMENT - (wall.now() % SEGMENT));
        await presence();
        wall.advance(1);
        await arrived(2);
        expect((await state(world)).lastHeartbeatSegment).toBe(segmentOf(wall.now()));
    });

    it("这一段写不进发送状态：不发", async () => {
        const faults: SendStateFaults = {saveFails: null};
        const {world, presence} = await open({faults});
        await dailySent(world);
        const first = toNextSegment();
        fraction = 0;
        faults.saveFails = (value) => value.lastHeartbeatSegment !== null;
        await presence();
        clock.advance(1);
        await waitUntil("the failed write is reported", () => world.events("telemetry.state-unwritable").some((record) => dataOf(record).step === "heartbeat"));
        await presence();
        toSegmentEnd();

        faults.saveFails = null;
        clock.advance(1);
        await presence();
        clock.advance(1);
        await arrived(1);
        expect(beatSegments()).toEqual([first + 1]);
    });
});

describe("失败不重试（client.md 输出 11）", () => {
    it("5xx：记一条诊断，这一段不再发，下一段照常", async () => {
        const {world, presence} = await open();
        await dailySent(world);
        const first = toNextSegment();
        fraction = 0;
        ingest.script({status: 503});
        await presence();
        clock.advance(1);
        await arrived(1);
        const failed = await waitUntil("the failure is reported", () => world.events("telemetry.heartbeat-failed")[0]);
        expect([dataOf(failed).reason, dataOf(failed).status, failed.level]).toEqual(["server-error", 503, "warn"]);
        await presence();
        toSegmentEnd();
        clock.advance(1);
        await presence();
        clock.advance(1);
        await arrived(2);
        expect(beatSegments()).toEqual([first, first + 1]);
    });

    it("连不上：记一条诊断，写入口回来之后也不补发这一段", async () => {
        const {world, presence} = await open();
        await dailySent(world);
        const first = toNextSegment();
        fraction = 0;
        await ingest.stop();
        await presence();
        clock.advance(1);
        const failed = await waitUntil("the failure is reported", () => world.events("telemetry.heartbeat-failed")[0]);
        expect(dataOf(failed).reason).toBe("unreachable");
        ingest.listen();
        await presence();
        toSegmentEnd();
        clock.advance(1);
        await presence();
        clock.advance(1);
        await arrived(1);
        expect(beatSegments()).toEqual([first + 1]);
    });
});

describe("关掉即停（client.md 输出 5、17）", () => {
    for (const setting of ["heartbeat", "basic"] as const) {
        it(`关掉${setting === "heartbeat" ? "在线心跳" : "基础统计"}：已排好的不发`, async () => {
            const {world, presence} = await open();
            await dailySent(world);
            const first = toNextSegment();
            // 排在这一段的后部，关掉设置时还没到点。
            fraction = 0.9;
            clock.advance(MINUTE);
            await presence();
            await world.setSetting(setting, false);
            toSegmentEnd();

            fraction = 0;
            clock.advance(1);
            await world.setSetting(setting, true);
            await presence();
            clock.advance(1);
            await arrived(1);
            expect(beatSegments()).toEqual([first + 1]);
        });
    }

    it("停止时取消排好的发送：停下之后推时钟不出网", async () => {
        const {world, presence} = await open();
        await dailySent(world);
        const first = toNextSegment();
        fraction = 0.9;
        await presence();
        await close(world);
        toSegmentEnd();
        expect(beats()).toHaveLength(0);

        // 重开之后在下一段操作：只发那一段的。
        const again = await open();
        fraction = 0;
        clock.advance(1);
        await again.presence();
        clock.advance(1);
        await arrived(1);
        expect(beatSegments()).toEqual([first + 1]);
    });
});
