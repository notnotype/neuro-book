/**
 * 崩溃、升级结果与立即事件（docs/specs/telemetry/client.md 输出 12；docs/specs/stats/local.md 输出 17；协议的 `POST /v1/event`）：服务端
 * 与写入口同 `sender.test.ts`（真实的内核实例、官方站的真实写入口，共用一只手动时钟）。
 *
 * “另一个进程”与“系统开机时刻”经装配参数给（`runId`、`bootedAt`）：同一个根换一个 `runId` 再开就是另一个进程。进程被结束时停止的
 * 那一步没有走到，标记留在发送状态里；这里让入口停止时删标记的那次保存失败（`kill`），落盘的状态与被结束时相同。
 *
 * 推进时钟的规矩：事件写下之后立刻排一次尝试（延迟 0），手动时钟要推一下才执行，所以等事件请求时每轮推 0 毫秒（`sendEvents`），时间
 * 不走。每日上报的第一次尝试落在存下之后 1 到 10 分钟，推 0 毫秒碰不到它；本机统计的一批在 5 秒后落盘，读数前推这 5 秒（`counted`）。
 */

import {afterEach, beforeEach, describe, expect, it} from "bun:test";
import {mkdir, rm} from "node:fs/promises";
import {join} from "node:path";

import type {DiagnosticRecord} from "@notnotype/nb-runtime/diagnostics";
import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {dailyReportSchema, eventReportSchema, INGEST_PATHS, LATEST_ANONYMOUS_MANIFEST, LATEST_USAGE_MANIFEST} from "@notnotype/nb-site-telemetry-contract";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import {Value} from "typebox/value";

import {FLUSH_DELAY_MS} from "nbook/plugins/stats/backend/engine";
import {UNLABELED} from "nbook/plugins/stats/shared/contracts";
import type {UpdateOutcome, WindowDesktop} from "nbook/shared/host";
import {localDate} from "nbook/shared/local-date";
import {createUpdateOutcomes} from "nbook/web/host/desktop-updates";

import {PENDING_MAX_AGE_MS} from "./backend/pending";
import type {ManifestHistory} from "./backend/manifest-change";
import type {PendingEvent, SendState} from "./backend/records";
import {CRASHES_METRIC, UPGRADE_METRIC} from "./shared/contracts";
import type {UpgradeOutcomeInput} from "./shared/contracts";
import {countBucket} from "./shared/facts";
import {startTestIngest} from "./testing/ingest";
import type {TestIngest} from "./testing/ingest";
import {manifestHistory} from "./testing/manifests";
import {NOTICE, telemetryWorld} from "./testing/world";
import type {SendStateFaults, TelemetryWorld, TelemetryWorldOptions} from "./testing/world";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
/** 每日上报的第一次尝试落在存下之后的这段时间以内（client.md 输出 6）。 */
const FIRST_ATTEMPT_WITHIN = 10 * MINUTE;

let root = "";
let clock: ManualClock;
let ingest: TestIngest;
let faults: SendStateFaults;
const worlds: TelemetryWorld[] = [];

beforeEach(async () => {
    root = await createTestTmpRoot("neuro-book-telemetry", "events");
    clock = new ManualClock();
    // 本机时区的 2026-11-27 12:00：同一天里推几个小时不会跨本机日。
    clock.advance(new Date(2026, 10, 27, 12, 0, 0).getTime());
    await mkdir(join(root, "ingest"));
    ingest = startTestIngest(join(root, "ingest"), clock);
    faults = {saveFails: null};
});

afterEach(async () => {
    faults.saveFails = null;
    for (const world of worlds.splice(0)) await world.close();
    await ingest.close();
    await rm(root, {recursive: true, force: true});
});

/** 可重复的随机数（线性同余）：编号各不相同。 */
function seeded(seed: number): () => number {
    let state = seed >>> 0;
    return () => {
        state = (Math.imul(state, 1_664_525) + 1_013_904_223) >>> 0;
        return state / 2 ** 32;
    };
}

let seed = 1;

interface OpenOptions extends TelemetryWorldOptions {
    /** 这次运行的进程（缺省 `run-1`）。 */
    readonly runId?: string;
    /** 系统开机时刻；缺省远早于测试里的任何时刻（一直没重启过）。 */
    readonly bootedAt?: () => number;
    /** 这份构建认识的清单版本表（装配参数 `manifests`）；缺省取合同包的。 */
    readonly manifests?: ManifestHistory;
    /** 是不是发行构建（装配参数 `release`）；缺省是。 */
    readonly release?: boolean;
    /** 写入口的地址（装配参数 `origin`）；缺省是测试的写入口。 */
    readonly origin?: string;
}

/** 开（或重开）应用；缺省是发行构建、地址指向测试的写入口、告知在更早的运行里看过、第一次开时使用统计开着。 */
async function open(options: OpenOptions = {}): Promise<TelemetryWorld> {
    const {runId = "run-1", bootedAt = () => 0, manifests, release = true, origin = ingest.origin, ...rest} = options;
    const world = await telemetryWorld(join(root, "app"), clock, {
        params: {release, origin, random: seeded(seed++), runId, bootedAt, ...(manifests === undefined ? {} : {manifests})},
        noticeBeforeStart: NOTICE,
        userSettings: {"nbook.telemetry/usage": true},
        faults,
        ...rest,
    });
    worlds.push(world);
    return world;
}

async function close(world: TelemetryWorld): Promise<void> {
    worlds.splice(worlds.indexOf(world), 1);
    await world.close();
}

/** 进程被结束：入口停止时删标记的那一步不落盘（见文件头）。 */
async function kill(world: TelemetryWorld): Promise<void> {
    faults.saveFails = (value) => value.crashMarker === null;
    try {
        await close(world);
    } finally {
        faults.saveFails = null;
    }
}

async function state(world: TelemetryWorld): Promise<SendState> {
    const value = await world.sendState();
    if (value === null) throw new Error("send state is missing");
    return value;
}

interface EventRequest {
    readonly reportId: string;
    readonly kind: string;
    readonly body: Record<string, unknown>;
}

function eventRequests(): EventRequest[] {
    return ingest.requests.filter((request) => request.path === INGEST_PATHS.event).map((request) => {
        const body = JSON.parse(request.body) as Record<string, unknown>;
        return {reportId: body.reportId as string, kind: body.kind as string, body};
    });
}

function kindOf(event: PendingEvent): string {
    return (JSON.parse(event.body) as {kind: string}).kind;
}

/** 推 0 毫秒直到写入口收到第 `count` 个事件请求（见文件头）。 */
function sendEvents(count: number): Promise<EventRequest[]> {
    return waitUntil(`the ingest receives event ${String(count)}`, () => {
        clock.advance(0);
        const received = eventRequests();
        return received.length >= count ? received : null;
    });
}

/** 等发送状态里的事件变成 `count` 条。 */
function eventsBecome(world: TelemetryWorld, count: number): Promise<ReadonlyArray<PendingEvent>> {
    return waitUntil(`${String(count)} events are pending`, async () => {
        const events = (await state(world)).events;
        return events.length === count ? events : null;
    });
}

/** 今天落到本机统计的数：先推过统计的一批落盘的延迟，读数排在落盘之后。 */
async function counted(world: TelemetryWorld, metric: string, label: string = UNLABELED): Promise<number> {
    clock.advance(FLUSH_DELAY_MS);
    const day = await world.statsDay(localDate(clock.now()));
    return day.metrics[metric]?.[label] ?? 0;
}

function dataOf(record: DiagnosticRecord): Record<string, unknown> {
    return (record.data ?? {}) as Record<string, unknown>;
}

function discardReasons(world: TelemetryWorld): unknown[] {
    return world.events("telemetry.event-discarded").map((record) => dataOf(record).reason);
}

/** 一份桌面壳的宿主能力：升级结果来自 `outcomes`（窗口宿主的转发，`boot.ts` 里同样接法），别的能力不用。 */
function desktopWith(outcomes: ReturnType<typeof createUpdateOutcomes>): WindowDesktop {
    return {available: true, reportSettings: () => undefined, facts: () => null, onFacts: () => () => undefined, onUpdateOutcome: (listener) => outcomes.subscribe(listener), openStateRoot: () => undefined, onLink: () => () => undefined};
}

/** 窗口报给服务端的升级结果（`upgradeWindow`）；`outcomeId` 是壳给这条结果的身份。 */
const UPDATED: UpgradeOutcomeInput = {outcomeId: "outcome-updated-1", kind: "updated", version: "0.19.0"};
const UPDATE_FAILED: UpgradeOutcomeInput = {outcomeId: "outcome-failed-1", kind: "update-failed", version: "0.19.0"};

/** 壳交给页面的同一条结果，`id` 是壳这一次运行给这条提示的编号（`desktopWindow` 的转发用它）。 */
function hinted(id: number, outcome: UpgradeOutcomeInput): UpdateOutcome {
    return {id, ...outcome};
}

describe("崩溃的判法（client.md 输出 12）", () => {
    it("正常停止不算", async () => {
        await close(await open({runId: "run-1"}));
        const world = await open({runId: "run-2"});
        expect((await state(world)).crashMarker?.runId).toBe("run-2");
        expect(await counted(world, CRASHES_METRIC)).toBe(0);
        expect((await state(world)).events).toEqual([]);
    });

    it("同一进程里重新激活不算，标记沿用原来的开始时刻", async () => {
        const first = await open({runId: "run-1"});
        const marker = (await state(first)).crashMarker;
        expect(marker?.runId).toBe("run-1");
        await kill(first);
        clock.advance(MINUTE);

        const again = await open({runId: "run-1"});
        const current = (await state(again)).crashMarker;
        expect(current).toEqual({runId: "run-1", startedAt: marker!.startedAt, touchedAt: clock.now()});
        expect(await counted(again, CRASHES_METRIC)).toBe(0);
        expect((await state(again)).events).toEqual([]);
    });

    it("标记最后一次更新之后系统开过机：按关机处理，不算", async () => {
        await kill(await open({runId: "run-1"}));
        clock.advance(MINUTE);
        const bootedAt = clock.now();
        const world = await open({runId: "run-2", bootedAt: () => bootedAt});
        expect(await counted(world, CRASHES_METRIC)).toBe(0);
        expect((await state(world)).events).toEqual([]);
    });

    it("运行中每 15 分钟更新标记：系统在更新之后开机算关机，在那之前开机算崩溃", async () => {
        const first = await open({runId: "run-1"});
        const startedAt = clock.now();
        clock.advance(15 * MINUTE);
        const touched = await waitUntil("the marker is touched", async () => {
            const marker = (await state(first)).crashMarker;
            return marker !== null && marker.touchedAt > startedAt ? marker : null;
        });
        expect(touched).toEqual({runId: "run-1", startedAt, touchedAt: clock.now()});
        await kill(first);
        clock.advance(MINUTE);

        // 开机时刻在启动与最后一次更新之间：说明那之后没有重启过，是崩溃。
        const world = await open({runId: "run-2", bootedAt: () => startedAt + MINUTE});
        expect(await counted(world, CRASHES_METRIC)).toBe(1);
    });

    it("真崩溃：下一次启动记一次、排一条 crash；之后正常停止再启动不再记", async () => {
        await kill(await open({runId: "run-1"}));
        clock.advance(MINUTE);
        const second = await open({runId: "run-2"});
        expect((await state(second)).crashMarker?.runId).toBe("run-2");
        expect(await counted(second, CRASHES_METRIC)).toBe(1);
        await close(second);

        const third = await open({runId: "run-3"});
        expect(await counted(third, CRASHES_METRIC)).toBe(1);
    });

    it("本机统计不在：照样判、照样排事件，记一条诊断", async () => {
        await kill(await open({runId: "run-1", withoutStats: true}));
        const world = await open({runId: "run-2", withoutStats: true});
        expect((await state(world)).events.map(kindOf)).toEqual(["crash"]);
        // 激活时另有一条“每日上报只带匿名档”（sender.test.ts）；这里只数没记上的那一笔崩溃。
        expect(world.events("telemetry.stats-unavailable").filter((record) => record.message.includes("crash"))).toHaveLength(1);
    });
});

describe("立即事件（client.md 输出 12，协议的 POST /v1/event）", () => {
    it("崩溃后下次启动发一条 crash：请求体合协议，写入口确认后从发送状态删掉", async () => {
        await kill(await open({runId: "run-1"}));
        const world = await open({runId: "run-2"});
        const [pending] = await eventsBecome(world, 1);

        const [sent] = await sendEvents(1);
        expect(sent!.reportId).toBe(pending!.reportId);
        expect(sent!.kind).toBe("crash");
        expect(Value.Check(eventReportSchema(LATEST_ANONYMOUS_MANIFEST, LATEST_USAGE_MANIFEST), sent!.body)).toBe(true);
        expect(sent!.body).not.toHaveProperty("code");
        await eventsBecome(world, 0);
        expect(ingest.storedEventIds()).toEqual([pending!.reportId]);
    });

    it("回应丢了：重启后用同一个编号重发，写入口只记一份", async () => {
        await kill(await open({runId: "run-1"}));
        ingest.loseNextResponse();
        const second = await open({runId: "run-2"});
        await sendEvents(1);
        const retrying = await waitUntil("the event is scheduled for retry", async () => {
            const event = (await state(second)).events[0];
            return event !== undefined && event.attempts === 1 && event.notBefore !== null ? event : null;
        });
        await close(second);
        expect(ingest.storedEventIds()).toHaveLength(1);

        clock.advance(retrying.notBefore! - clock.now());
        const third = await open({runId: "run-3"});
        const sent = await sendEvents(2);
        await eventsBecome(third, 0);
        expect(sent.map((request) => request.reportId)).toEqual([retrying.reportId, retrying.reportId]);
        expect(ingest.storedEventIds()).toEqual([retrying.reportId]);
    });

    // 这份构建或这次运行不会发的几种（client.md 输出 12）：崩溃与没完成的升级照样记数，不排事件。两次运行用同一份装配。
    const neverSent: ReadonlyArray<readonly [string, OpenOptions]> = [
        ["不是发行构建", {release: false}],
        ["环境变量关掉了遥测", {env: {NBOOK_TELEMETRY: "off"}}],
        ["地址未定", {origin: ""}],
        ["没有告知记录", {noticeBeforeStart: undefined}],
    ];
    for (const [name, options] of neverSent) {
        it(`${name}：崩溃与没完成的升级照样记数，不排事件`, async () => {
            await kill(await open({runId: "run-1", ...options}));
            const world = await open({runId: "run-2", ...options});
            expect(await counted(world, CRASHES_METRIC)).toBe(1);
            await (await world.upgradeWindow("w1"))(UPDATE_FAILED);
            expect(await counted(world, UPGRADE_METRIC, "failed")).toBe(1);
            expect((await state(world)).events).toEqual([]);
        });
    }

    it("使用统计关着：崩溃照样记数，不排事件", async () => {
        const first = await open({runId: "run-1"});
        await first.setSetting("usage", false);
        await kill(first);
        const world = await open({runId: "run-2"});
        expect(await counted(world, CRASHES_METRIC)).toBe(1);
        expect((await state(world)).events).toEqual([]);
        expect(eventRequests()).toEqual([]);
    });

    it("排了之后关掉使用统计：立刻丢弃，不再发", async () => {
        await kill(await open({runId: "run-1"}));
        ingest.script({status: 503});
        const world = await open({runId: "run-2"});
        await sendEvents(1);
        const retrying = await waitUntil("the event is scheduled for retry", async () => {
            const event = (await state(world)).events[0];
            return event !== undefined && event.notBefore !== null ? event : null;
        });

        await world.setSetting("usage", false);
        await eventsBecome(world, 0);
        expect(discardReasons(world)).toEqual(["usage-off"]);
        clock.advance(retrying.notBefore! - clock.now());
        // 重新打开使用统计、让事件的发送器再看一次：被丢弃的那一条不会回来。
        await world.setSetting("usage", true);
        expect((await state(world)).events).toEqual([]);
        expect(eventRequests()).toHaveLength(1);
    });

    it("清单停发时留着；同一次运行里再次告知：立即发出，不等到满 48 小时", async () => {
        // 使用档在最新版之后多一版（新增字段），告知记录还是最新版：使用档停发。
        const world = await open({manifests: manifestHistory({usage: ["fields"]})});
        const report = await world.upgradeWindow("w1");
        await report(UPDATE_FAILED);
        const [held] = await eventsBecome(world, 1);
        clock.advance(HOUR);
        expect(eventRequests()).toEqual([]);

        // 再次告知写下（记录改成最新版本），事件的发送器随即再看一次关卡。
        const remote = await world.remoteWindow("w1");
        expect((await remote.finishNotice({where: "workbench"})).ok).toBe(true);
        const [sent] = await sendEvents(1);
        expect(sent!.reportId).toBe(held!.reportId);
        await eventsBecome(world, 0);
        expect(discardReasons(world)).toEqual([]);
    });

    it("正在尝试的那条在核对之后被新来的挤掉：不再发出", async () => {
        const world = await open();
        await waitUntil("the daily report is stored", async () => (await state(world)).pending);
        clock.advance(FIRST_ATTEMPT_WITHIN);
        await waitUntil("the daily report is accepted", async () => (await state(world)).pending === null);
        // 第一次尝试 503：1 分钟后再试。
        ingest.script({status: 503});
        const report = await world.upgradeWindow("w1");
        await report(UPDATE_FAILED);
        const [first] = await sendEvents(1);
        const [retrying] = await waitUntil("the retry is scheduled", async () => {
            const events = (await state(world)).events;
            return events[0]?.notBefore != null ? events : null;
        });

        // 再试的那一步读过发送状态之后停住；其间报来 4 条新的结果，把它挤出去。
        const held = Promise.withResolvers<void>();
        let reading = false;
        faults.holdNextRead = () => {
            reading = true;
            return held.promise;
        };
        clock.advance(retrying!.notBefore! - clock.now());
        await waitUntil("the retry has read the send state", () => reading);
        // 新的几条要排在停住的那一步之后才能排尝试，所以不等它们的回应。
        const pushing = [1, 2, 3, 4].map((index) => report({...UPDATE_FAILED, outcomeId: `outcome-push-${String(index)}`}));
        await waitUntil("the retrying event is pushed out", async () => {
            const events = (await state(world)).events;
            return events.length === 4 && events.every((event) => event.reportId !== first!.reportId);
        });
        held.resolve();
        await Promise.all(pushing);

        await sendEvents(5);
        await eventsBecome(world, 0);
        expect(eventRequests().filter((request) => request.reportId === first!.reportId)).toHaveLength(1);
        expect(discardReasons(world)).toEqual(["full"]);
    });

    describe("关卡关着（告知是这次运行写下的）", () => {
        /** 第一次打开、这次运行里经工作台通知看到告知（向导里看到的当场放行）：关卡的 `event` 项以 `notice-this-run` 关着，事件照排、留着。 */
        async function heldWorld(): Promise<{world: TelemetryWorld; report: (outcome: UpgradeOutcomeInput) => Promise<void>}> {
            const world = await open({noticeBeforeStart: undefined});
            await world.writeNotice({...NOTICE, where: "workbench"});
            return {world, report: await world.upgradeWindow("w1")};
        }

        it("满 4 条时丢掉最旧的，记一条诊断", async () => {
            const {world, report} = await heldWorld();
            for (let index = 1; index <= 4; index += 1) await report({outcomeId: `outcome-failed-${String(index)}`, kind: "update-failed", version: "0.19.0"});
            const four = await eventsBecome(world, 4);
            expect(discardReasons(world)).toEqual([]);

            await report({outcomeId: "outcome-failed-5", kind: "update-failed", version: "0.19.0"});
            const kept = (await state(world)).events;
            expect(kept).toHaveLength(4);
            expect(kept.slice(0, 3).map((event) => event.reportId)).toEqual(four.slice(1).map((event) => event.reportId));
            expect(kept.map((event) => event.reportId)).not.toContain(four[0]!.reportId);
            expect(discardReasons(world)).toEqual(["full"]);
        });

        it("留着不发，满 48 小时时按过期丢弃", async () => {
            const {world, report} = await heldWorld();
            await report(UPDATE_FAILED);
            const [held] = await eventsBecome(world, 1);

            clock.advance(PENDING_MAX_AGE_MS - MINUTE);
            expect((await state(world)).events.map((event) => event.reportId)).toEqual([held!.reportId]);
            expect(discardReasons(world)).toEqual([]);

            clock.advance(MINUTE);
            await eventsBecome(world, 0);
            expect(discardReasons(world)).toEqual(["expired"]);
            expect(eventRequests()).toEqual([]);
        });

        it("使用统计关着：不排；排着的在关掉时丢弃", async () => {
            const {world, report} = await heldWorld();
            await report(UPDATE_FAILED);
            await eventsBecome(world, 1);
            await world.setSetting("usage", false);
            await eventsBecome(world, 0);
            expect(discardReasons(world)).toEqual(["usage-off"]);

            // 关着时报来的这一条没有排进去：没有第二次“丢弃”。
            await report({...UPDATE_FAILED, outcomeId: "outcome-failed-2"});
            expect(await counted(world, UPGRADE_METRIC, "failed")).toBe(2);
            expect((await state(world)).events).toEqual([]);
            expect(discardReasons(world)).toEqual(["usage-off"]);
        });

        it("下一次启动关卡放行：留着的那条发出", async () => {
            const {world, report} = await heldWorld();
            await report(UPDATE_FAILED);
            const [held] = await eventsBecome(world, 1);
            await close(world);

            const again = await open({runId: "run-2"});
            const [sent] = await sendEvents(1);
            expect(sent).toMatchObject({reportId: held!.reportId, kind: "upgrade_failed"});
            await eventsBecome(again, 0);
        });
    });
});

describe("升级结果（client.md 输出 12，stats/local.md 输出 17）", () => {
    it("提示先到、遥测的窗口入口后订阅：补交的结果照样记下", async () => {
        const world = await open();
        const outcomes = createUpdateOutcomes(() => undefined);
        outcomes.publish(hinted(1, UPDATED));
        await world.desktopWindow("w1", desktopWith(outcomes));

        await waitUntil("the outcome is recorded", async () => (await state(world)).upgradeOutcomes.length === 1);
        expect(await counted(world, UPGRADE_METRIC, "succeeded")).toBe(1);
    });

    it("窗口打开之后才到的提示也报上来", async () => {
        const world = await open();
        const outcomes = createUpdateOutcomes(() => undefined);
        await world.desktopWindow("w1", desktopWith(outcomes));
        outcomes.publish(hinted(1, UPDATE_FAILED));

        await eventsBecome(world, 1);
        expect(await counted(world, UPGRADE_METRIC, "failed")).toBe(1);
    });

    it("“已更新”记 succeeded，不排事件", async () => {
        const world = await open();
        await (await world.upgradeWindow("w1"))(UPDATED);
        expect(await counted(world, UPGRADE_METRIC, "succeeded")).toBe(1);
        expect(await counted(world, UPGRADE_METRIC, "failed")).toBe(0);
        expect((await state(world)).events).toEqual([]);
    });

    it("“更新没有完成”记 failed，排一条 upgrade_failed", async () => {
        const world = await open();
        await (await world.upgradeWindow("w1"))(UPDATE_FAILED);
        expect(await counted(world, UPGRADE_METRIC, "failed")).toBe(1);
        expect((await state(world)).events.map(kindOf)).toEqual(["upgrade_failed"]);
        const [sent] = await sendEvents(1);
        expect(Value.Check(eventReportSchema(LATEST_ANONYMOUS_MANIFEST, LATEST_USAGE_MANIFEST), sent!.body)).toBe(true);
        expect(sent!.kind).toBe("upgrade_failed");
    });

    it("同一条结果从两个窗口同时报来、重启后再报：只记一次、只排一条", async () => {
        const world = await open();
        const first = await world.upgradeWindow("w1");
        const second = await world.upgradeWindow("w2");
        await Promise.all([first(UPDATE_FAILED), second(UPDATE_FAILED)]);
        expect(await counted(world, UPGRADE_METRIC, "failed")).toBe(1);
        expect((await state(world)).events).toHaveLength(1);
        await sendEvents(1);
        await eventsBecome(world, 0);
        await close(world);

        const again = await open({runId: "run-2"});
        await (await again.upgradeWindow("w1"))(UPDATE_FAILED);
        expect(await counted(again, UPGRADE_METRIC, "failed")).toBe(1);
        expect((await state(again)).events).toEqual([]);
    });

    it("同一版本两次独立的“更新没有完成”：各记一次、各排一条事件", async () => {
        const world = await open();
        const report = await world.upgradeWindow("w1");
        await report(UPDATE_FAILED);
        await report({...UPDATE_FAILED, outcomeId: "outcome-failed-2"});
        expect(await counted(world, UPGRADE_METRIC, "failed")).toBe(2);
        expect((await state(world)).events.map(kindOf)).toEqual(["upgrade_failed", "upgrade_failed"]);
    });

    it("上一次运行没显示出来的结果，下一次启动以别的提示编号重交：只记一次", async () => {
        const world = await open();
        const outcomes = createUpdateOutcomes(() => undefined);
        await world.desktopWindow("w1", desktopWith(outcomes));
        outcomes.publish(hinted(1, UPDATE_FAILED));
        await eventsBecome(world, 1);
        await sendEvents(1);
        await eventsBecome(world, 0);
        await close(world);

        const again = await open({runId: "run-2"});
        const next = createUpdateOutcomes(() => undefined);
        await again.desktopWindow("w1", desktopWith(next));
        next.publish(hinted(3, UPDATE_FAILED));
        // 同一个窗口随后报的另一条记下时，前面重交的那条也已处理过。
        next.publish(hinted(4, UPDATED));
        await waitUntil("the later outcome is counted", async () => (await counted(again, UPGRADE_METRIC, "succeeded")) === 1);
        expect(await counted(again, UPGRADE_METRIC, "failed")).toBe(1);
        expect((await state(again)).events).toEqual([]);
    });
});

describe("每日上报带上前一天的崩溃与升级（client.md 输出 9、12）", () => {
    it("崩溃与没完成的升级记在发现它们的那天，第二天的每日上报取到", async () => {
        /** 推到第一次尝试并等写入口收下这一天的每日上报。 */
        async function sendDaily(world: TelemetryWorld): Promise<void> {
            await waitUntil("the daily report is stored", async () => (await state(world)).pending);
            const before = ingest.requests.filter((request) => request.path === INGEST_PATHS.daily).length;
            clock.advance(FIRST_ATTEMPT_WITHIN);
            await waitUntil("the daily report is accepted", async () => ingest.requests.filter((request) => request.path === INGEST_PATHS.daily).length > before && (await state(world)).pending === null);
        }

        const day0 = await open({runId: "run-1"});
        await sendDaily(day0);
        await kill(day0);

        clock.advance(DAY);
        const day1 = await open({runId: "run-2"});
        await (await day1.upgradeWindow("w1"))(UPDATE_FAILED);
        await sendDaily(day1);
        await eventsBecome(day1, 0);
        await close(day1);

        clock.advance(DAY);
        const day2 = await open({runId: "run-3"});
        await sendDaily(day2);
        const daily = ingest.requests.filter((request) => request.path === INGEST_PATHS.daily).map((request) => JSON.parse(request.body) as Record<string, unknown>);
        expect(daily).toHaveLength(3);
        const last = daily[2]!;
        expect(Value.Check(dailyReportSchema(LATEST_ANONYMOUS_MANIFEST, LATEST_USAGE_MANIFEST), last)).toBe(true);
        expect(last.usage).toMatchObject({crashes: countBucket(1, LATEST_USAGE_MANIFEST.countBuckets), upgrade: "failed"});
        expect(countBucket(1, LATEST_USAGE_MANIFEST.countBuckets)).not.toBe(countBucket(0, LATEST_USAGE_MANIFEST.countBuckets));
        expect(eventRequests().map((request) => request.kind).sort()).toEqual(["crash", "upgrade_failed"]);
    });
});
