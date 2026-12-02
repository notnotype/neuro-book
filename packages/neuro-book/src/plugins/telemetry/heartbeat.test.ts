/**
 * 在线心跳（docs/specs/telemetry/client.md 输出 11、17；协议的 `POST /v1/heartbeat`）：服务端与写入口同 `sender.test.ts`（真实的内核
 * 实例与官方站的真实写入口，共用一只手动时钟）；“有过用户操作”由窗口经真实的内核远程服务调 `presence()`（`presenceWindow`），
 * 服务端回应时这一段的 `active` 发送已经排好。
 *
 * 每个用例先让当天的每日上报发完（之后到 UTC 零点之前它不再出网）、再等启动时那一段的 `open` 到达（`ready`），之后再对齐到一段的开头。
 * 推进时钟的规矩：
 * - 触发之后 0 到 60 秒内发送：随机数由用例控制（`fraction`，取 0 时推一毫秒就到点），不给时是可重复的伪随机数。
 * - 段开始时 `open` 由段计时触发：先 `toNextSegment()`（回调里才排上发送），再推一毫秒让它到点。
 * - 推进不要越过段末，否则到点的回调已经在下一段，按“机器睡眠之后才醒”不发。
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
    const world = await telemetryWorld(join(root, "app"), clock, {params: {release: true, origin: ingest.origin, random: () => fraction ?? pseudo()}, noticeBeforeStart: NOTICE, heartbeat: true, ...options});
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

/** 收到的心跳（写入口的请求里挑出路径是心跳的）；给了 `activity` 时只要那一种。 */
function beats(activity?: "open" | "active"): ReceivedRequest[] {
    return ingest.requests.filter((request) => request.path === INGEST_PATHS.heartbeat && (activity === undefined || (JSON.parse(request.body) as {activity: string}).activity === activity));
}

function beatSegments(activity: "open" | "active"): number[] {
    return beats(activity).map((request) => segmentOf(request.at));
}

function arrived(activity: "open" | "active", count: number): Promise<true> {
    return waitUntil(`${activity} heartbeat ${String(count)} arrives`, () => beats(activity).length >= count);
}

/** 当天的每日上报发完、启动时那一段的“开着”也已经到达：之后的用例从干净的“开着 1 次、没有操作”算起。 */
async function ready(world: TelemetryWorld): Promise<void> {
    await dailySent(world);
    await arrived("open", 1);
}

function dataOf(record: DiagnosticRecord): Record<string, unknown> {
    return (record.data ?? {}) as Record<string, unknown>;
}

describe("在线心跳（client.md 输出 11）", () => {
    it("应用开着：没有任何操作也每段发一次“开着”，不发“有操作”", async () => {
        const {world} = await open();
        await ready(world);
        const base = beatSegments("open");
        fraction = 0;
        const segments: number[] = [];
        for (let index = 1; index <= 3; index += 1) {
            segments.push(toNextSegment());
            clock.advance(1);
            await arrived("open", base.length + index);
        }
        expect(beatSegments("open")).toEqual([...base, ...segments]);
        expect(segments).toEqual([segments[0]!, segments[0]! + 1, segments[0]! + 2]);
        expect(beats("active")).toHaveLength(0);
    });

    it("有操作的段另发一次“有操作”，发送时刻在操作之后 60 秒内；没有操作的段只有“开着”", async () => {
        const {world, presence} = await open();
        await ready(world);
        fraction = 0.5;
        const first = toNextSegment();
        clock.advance(MINUTE);
        await arrived("open", 2);
        const operatedAt = clock.now();
        await presence();
        // 排在操作之后 30 秒：差一毫秒时没有出网（先走一个往返，让服务端处理完之前的事）。
        clock.advance(30_000 - 1);
        await presence();
        expect(beats("active")).toHaveLength(0);
        clock.advance(1);
        await arrived("active", 1);
        expect(beats("active")[0]!.at).toBe(operatedAt + 30_000);
        expect(segmentOf(beats("active")[0]!.at)).toBe(first);

        // 下一段没有操作：只多一次“开着”。
        clock.advance(SEGMENT - (clock.now() % SEGMENT));
        clock.advance(MINUTE);
        await arrived("open", 3);
        expect(beats("active")).toHaveLength(1);
    });

    it("请求体合乎协议：清单版本、appVersion 与 form（与每日上报相同）、activity", async () => {
        const {world, presence} = await open();
        await ready(world);
        fraction = 0;
        toNextSegment();
        await presence();
        clock.advance(1);
        await arrived("active", 1);
        const daily = JSON.parse(ingest.requests.find((request) => request.path === INGEST_PATHS.daily)!.body) as Record<string, unknown>;
        for (const activity of ["open", "active"] as const) {
            const beat: unknown = JSON.parse(beats(activity)[0]!.body);
            expect(Value.Check(heartbeatReportSchema(LATEST_ANONYMOUS_MANIFEST), beat)).toBe(true);
            expect(beat).toEqual({manifest: {anonymous: LATEST_ANONYMOUS_MANIFEST.version}, appVersion: daily.appVersion, form: daily.form, activity});
        }
    });

    it("触发之后 60 秒内两种都已发出：用不满一分钟就关掉的应用也不会少", async () => {
        const {world, presence} = await open();
        await ready(world);
        // 随机数取到最大：触发之后 60 秒内一定到点。
        fraction = 0.999;
        const first = toNextSegment();
        await presence();
        clock.advance(60_000);
        await arrived("open", 2);
        await arrived("active", 1);
        await close(world);
        expect([beatSegments("open")[1], beatSegments("active")[0]]).toEqual([first, first]);
    });

    it("同一段里多次操作只发一次“有操作”", async () => {
        const {world, presence} = await open();
        await ready(world);
        fraction = 0;
        const first = toNextSegment();
        // 发送时刻就是操作的那一刻：推一毫秒就到点。等它到了再往后推，否则在途的心跳会撞上出口的 15 秒超时（见文件头）。
        await presence();
        clock.advance(1);
        await arrived("active", 1);
        // 这一段里后面的操作：要是又排了一次，推一毫秒就让它到点。只推一毫秒，多出来的那次在途时不会被超时截掉。
        for (let index = 0; index < 2; index += 1) {
            await presence();
            clock.advance(1);
        }
        // 再来一次往返，给多出来的请求到达写入口的时间；推到下一段、那一段的操作照常发。
        await presence();
        toSegmentEnd();
        clock.advance(1);
        await presence();
        clock.advance(1);
        await arrived("active", 2);
        expect(beatSegments("active")).toEqual([first, first + 1]);
    });

    it("段边界前后：各算各的段；计时晚到下一段时不补发", async () => {
        const {world, presence} = await open();
        await ready(world);
        const first = toNextSegment();
        // 离段末 31 秒：发送时刻落在剩下的 1 秒里（段末前 30 秒以内不发，见下一条）。
        clock.advance(SEGMENT - 31_000);
        const operatedAt = clock.now();
        await presence();
        toSegmentEnd();
        await arrived("active", 1);
        expect(beats("active")[0]!.at).toBeGreaterThanOrEqual(operatedAt);

        clock.advance(1);
        await presence();
        toSegmentEnd();
        await arrived("active", 2);
        expect(beatSegments("active")).toEqual([first, first + 1]);

        // 段末前 40 秒操作、排在段末前 30 秒之内；时钟一下子跳过段末（机器睡眠），回调醒在下一段：不发。下一段里的操作照常发。
        clock.advance(1 + SEGMENT - 40_000);
        fraction = 0.999;
        await presence();
        clock.advance(45_000);
        fraction = null;
        await presence();
        toSegmentEnd();
        await arrived("active", 3);
        expect(beatSegments("active")).toEqual([first, first + 1, first + 3]);
    });

    it("发送时刻离段末至少 30 秒：随机数取到最大也在那之前；离段末不足 30 秒的操作这一段不发，下一段照常", async () => {
        const {world, presence} = await open();
        await ready(world);
        const first = toNextSegment();
        clock.advance(SEGMENT - 40_000);
        fraction = 0.999;
        await presence();
        // 推到段末前 30 秒的前一毫秒：排好的发送已经到点。
        clock.advance(10_000 - 1);
        await arrived("active", 1);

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
        await arrived("active", 2);
        expect(beatSegments("active")).toEqual([first, first + 2]);
    });

    it("在线心跳关着时窗口有操作，这一段里打开：这一段两种各发一次", async () => {
        const {world, presence} = await open();
        await ready(world);
        fraction = 0;
        const first = toNextSegment();
        await world.setSetting("heartbeat", false);
        clock.advance(MINUTE);
        await presence();
        // 关着时不排：推 5 分钟也不出网。
        clock.advance(5 * MINUTE);
        await world.setSetting("heartbeat", true);
        clock.advance(1);
        await arrived("active", 1);
        await arrived("open", 2);
        expect([beatSegments("active"), beatSegments("open")[1]]).toEqual([[first], first]);
    });

    it("排好之后关掉、过了原定的时刻再打开：这一段两种各只发一次，时刻在打开之后", async () => {
        const {world, presence} = await open();
        await ready(world);
        fraction = 0.5;
        const first = toNextSegment();
        await presence();
        await world.setSetting("heartbeat", false);
        clock.advance(10 * MINUTE);
        const reopenedAt = clock.now();
        fraction = 0;
        await world.setSetting("heartbeat", true);
        clock.advance(1);
        await arrived("active", 1);
        await arrived("open", 2);
        expect([beats("active")[0]!.at, beats("open")[1]!.at].every((at) => at >= reopenedAt)).toBe(true);

        // 再来一段的往返，给多出来的请求到达写入口的时间。
        clock.advance(SEGMENT - (clock.now() % SEGMENT));
        await presence();
        clock.advance(1);
        await arrived("active", 2);
        expect(beatSegments("active")).toEqual([first, first + 1]);
        expect(beatSegments("open").filter((segment) => segment === first)).toHaveLength(1);
    });
});

describe("记下的段与重启（client.md 输出 11）", () => {
    it("“开着”的回应丢了：这一段算发过，不重试；重启之后同一段也不再发“开着”", async () => {
        const {world} = await open();
        await ready(world);
        fraction = 0;
        ingest.loseNextResponse();
        const first = toNextSegment();
        clock.advance(1);
        await arrived("open", 2);
        await waitUntil("the lost response is reported", () => world.events("telemetry.heartbeat-failed").length > 0);
        expect((await state(world)).lastOpenHeartbeatSegment).toBe(first);
        await close(world);

        // 重开之后同一段里再有操作：“有操作”照发，“开着”不再发；下一段的“开着”照常。
        const again = await open();
        await again.presence();
        clock.advance(MINUTE);
        await arrived("active", 1);
        expect(beatSegments("open").filter((segment) => segment === first)).toHaveLength(1);
        toSegmentEnd();
        // 第一毫秒让段计时到点、排上这一段的发送，第二毫秒让发送到点（回调里新排的计时留到下一次推进）。
        clock.advance(1);
        clock.advance(1);
        await arrived("open", 3);
        expect(beatSegments("open").slice(-1)).toEqual([first + 1]);
        expect((await state(again.world)).lastOpenHeartbeatSegment).toBe(first + 1);
    });

    it("本机时钟快了 30 天时发过心跳、之后改回再启动：照常发，不等真实时间追上记下的那一段", async () => {
        const fast = new ManualClock();
        fast.advance(clock.now() + 30 * DAY);
        const early = await telemetryWorld(join(root, "app"), fast, {params: {release: true, origin: ingest.origin, random: () => 0}, noticeBeforeStart: NOTICE, heartbeat: true});
        worlds.push(early);
        const earlyPresence = await early.presenceWindow("w1");
        await waitUntil("the daily report is stored", async () => (await state(early)).pending);
        fast.advance(10 * MINUTE);
        await waitUntil("the daily report is accepted", async () => (await state(early)).pending === null);
        fast.advance(SEGMENT - (fast.now() % SEGMENT));
        await earlyPresence();
        fast.advance(1);
        await arrived("active", 1);
        const fastSegment = segmentOf(fast.now());
        expect([(await state(early)).lastHeartbeatSegment, (await state(early)).lastOpenHeartbeatSegment]).toEqual([fastSegment, fastSegment]);
        await close(early);

        // 改回之后：当天的每日上报已经按服务端日发过，不再出网；两种心跳照常发。
        fraction = 0;
        const {world, presence} = await open();
        const first = toNextSegment();
        await presence();
        clock.advance(1);
        await arrived("active", 2);
        expect(segmentOf(beats("active")[1]!.at)).toBe(first);
        const written = await state(world);
        expect([written.lastHeartbeatSegment, written.lastOpenHeartbeatSegment]).toEqual([first, first]);
    });

    it("运行中本机时钟往回拨过：记下的段晚于此刻也照常发", async () => {
        const wall = new RewindableClock();
        wall.advance(clock.now() + 30 * DAY);
        const world = await telemetryWorld(join(root, "app"), wall, {params: {release: true, origin: ingest.origin, random: () => 0}, noticeBeforeStart: NOTICE, heartbeat: true});
        worlds.push(world);
        const presence = await world.presenceWindow("w1");
        await waitUntil("the daily report is stored", async () => (await state(world)).pending);
        wall.advance(10 * MINUTE);
        await waitUntil("the daily report is accepted", async () => (await state(world)).pending === null);
        wall.advance(SEGMENT - (wall.now() % SEGMENT));
        await presence();
        wall.advance(1);
        await arrived("active", 1);

        // 拨回 30 天：在拨回之后的下一段里操作。
        wall.back = 30 * DAY;
        wall.advance(SEGMENT - (wall.now() % SEGMENT));
        await presence();
        wall.advance(1);
        await arrived("active", 2);
        expect((await state(world)).lastHeartbeatSegment).toBe(segmentOf(wall.now()));
    });

    it("这一段写不进发送状态：两种都不发，之后写得进的下一段照常", async () => {
        const faults: SendStateFaults = {saveFails: null};
        const {world, presence} = await open({faults});
        await ready(world);
        fraction = 0;
        const first = toNextSegment();
        faults.saveFails = (value) => value.lastHeartbeatSegment !== null || (value.lastOpenHeartbeatSegment ?? null) !== first - 1;
        await presence();
        clock.advance(1);
        await waitUntil("both failed writes are reported", () => world.events("telemetry.state-unwritable").filter((record) => dataOf(record).step === "heartbeat").length >= 2);
        toSegmentEnd();

        faults.saveFails = null;
        clock.advance(1);
        await presence();
        clock.advance(1);
        await arrived("active", 1);
        await arrived("open", 2);
        expect([beatSegments("active"), beatSegments("open")]).toEqual([[first + 1], [first - 1, first + 1]]);
    });
});

describe("失败不重试（client.md 输出 11）", () => {
    it("5xx：记一条诊断，这一段不再发，下一段照常", async () => {
        const {world} = await open();
        await ready(world);
        fraction = 0;
        const first = toNextSegment();
        ingest.script({status: 503});
        clock.advance(1);
        await arrived("open", 2);
        const failed = await waitUntil("the failure is reported", () => world.events("telemetry.heartbeat-failed")[0]);
        expect([dataOf(failed).reason, dataOf(failed).status, failed.level]).toEqual(["server-error", 503, "warn"]);
        toSegmentEnd();
        clock.advance(1);
        clock.advance(1);
        await arrived("open", 3);
        expect(beatSegments("open")).toEqual([first - 1, first, first + 1]);
    });

    it("连不上：记一条诊断，写入口回来之后也不补发这一段", async () => {
        const {world} = await open();
        await ready(world);
        fraction = 0;
        const first = toNextSegment();
        await ingest.stop();
        clock.advance(1);
        const failed = await waitUntil("the failure is reported", () => world.events("telemetry.heartbeat-failed")[0]);
        expect(dataOf(failed).reason).toBe("unreachable");
        ingest.listen();
        toSegmentEnd();
        clock.advance(1);
        clock.advance(1);
        await arrived("open", 2);
        expect(beatSegments("open")).toEqual([first - 1, first + 1]);
    });
});

describe("关掉即停（client.md 输出 5、17）", () => {
    for (const setting of ["heartbeat", "basic"] as const) {
        it(`关掉${setting === "heartbeat" ? "在线心跳" : "基础统计"}：已排好的不发`, async () => {
            const {world, presence} = await open();
            await ready(world);
            // 随机数取到 0.9：发送排在触发之后 54 秒，关掉设置时还没到点。
            fraction = 0.9;
            const first = toNextSegment();
            await presence();
            await world.setSetting(setting, false);
            toSegmentEnd();

            fraction = 0;
            clock.advance(1);
            await world.setSetting(setting, true);
            await presence();
            clock.advance(1);
            await arrived("active", 1);
            await arrived("open", 2);
            expect([beatSegments("active"), beatSegments("open").slice(1)]).toEqual([[first + 1], [first + 1]]);
        });
    }

    it("停止时取消排好的发送：停下之后推时钟不出网，重开之后下一段照常", async () => {
        const {world, presence} = await open();
        await ready(world);
        fraction = 0.9;
        const first = toNextSegment();
        await presence();
        await close(world);
        toSegmentEnd();
        expect([beats("active").length, beats("open").length]).toEqual([0, 1]);

        // 重开之后：段计时重新排，下一段两种各发一次。
        fraction = 0;
        const again = await open();
        clock.advance(1);
        await again.presence();
        clock.advance(1);
        await arrived("active", 1);
        await arrived("open", 2);
        expect([beatSegments("active"), beatSegments("open").slice(1)]).toEqual([[first + 1], [first + 1]]);
    });
});
