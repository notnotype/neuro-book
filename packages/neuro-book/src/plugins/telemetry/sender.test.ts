/**
 * 每日上报的发送（docs/specs/telemetry/client.md 输出 4、6、7、8、13、15、17 与“失败与恢复”）：服务端是真实的内核实例，装真实的
 * 诊断、设置、`nbook.storage`、`nbook.stats`、`nbook.network` 与遥测；写入口是官方站统计模块的真实写入口（`testing/ingest.ts`），
 * 经本机端口收请求、记进真实的 SQLite。应用与写入口共用一只手动时钟，同一个根、同一只时钟再开一次就是重启。
 *
 * 推进时钟的规矩：发送器在存下待发的一份（或写下下一次尝试的时刻）之后同一步里排计时，所以读到它们之后计时一定已经排上；
 * 第一次尝试落在存下之后 10 分钟以内，推 10 分钟一定到点。推到点以后不再推，只等结果：请求在途时再推会撞上 15 秒的超时。
 *
 * 时区：整套用例在 UTC、`America/Los_Angeles`（UTC-8）与 `Asia/Shanghai`（UTC+8）下各跑一遍（在进程里设 `process.env.TZ`，Bun 的
 * `Date` 随之改变，跑完恢复），本机日与 UTC 日错开的路径因此都被走到。用例不假设两种日界同时到来：要两种日都进一天时推整整 24 小时
 * （这几个时区在 11 月下旬都没有夏令时切换），只要跨 UTC 零点时推到下一个 UTC 零点。
 */

import {afterAll, afterEach, beforeAll, beforeEach, describe, expect, it} from "bun:test";
import {mkdir, rm, utimes} from "node:fs/promises";
import {join} from "node:path";

import type {DiagnosticRecord} from "@notnotype/nb-runtime/diagnostics";
import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {dailyReportSchema, INGEST_PATHS, LATEST_ANONYMOUS_MANIFEST, LATEST_USAGE_MANIFEST} from "@notnotype/nb-site-telemetry-contract";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import {Value} from "typebox/value";

import {dayNumber, dayOfNumber} from "nbook/plugins/stats/shared/contracts";
import {localDate} from "nbook/shared/local-date";
import {PRODUCT_STAGE} from "nbook/shared/product";
import {RUN_FORM_ENV} from "nbook/shared/run-form";

import {checkPending, FIRST_ATTEMPT_MIN_MS, FIRST_ATTEMPT_SPAN_MS} from "./backend/daily";
import {PENDING_MAX_ATTEMPTS, RETRY_BASE_MS} from "./backend/pending";
import {systemRandom} from "./backend/plugin";
import {MAX_RETRY_WAIT_MS} from "./backend/egress";
import type {PendingDaily, SendState} from "./backend/records";
import {isoWeek, utcDay} from "./shared/facts";
import {startTestIngest} from "./testing/ingest";
import type {TestIngest} from "./testing/ingest";
import {manifestHistory} from "./testing/manifests";
import {NOTICE, telemetryWorld} from "./testing/world";
import type {SendStateFaults, TelemetryWorld, TelemetryWorldOptions} from "./testing/world";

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
    // 本机时区的 2026-11-27 12:00：在三个时区里都离 UTC 零点至少 4 小时，同一天里推一两个小时不会跨 UTC 日。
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

/**
 * 在应用第一次启动之前，把状态根做成手动时钟的昨天就在用的样子：安装日记 `"older"`。安装日由状态根下文件的真实时刻与应用时钟的
 * 今天相比得出（client.md“副作用与数据”），应用时钟拨到手动时钟之后的用例不预置它，结果就随跑测试的真实日期变。
 */
async function usedBefore(): Promise<void> {
    const legacy = join(root, "app", "state", "user");
    await mkdir(legacy, {recursive: true});
    const yesterday = new Date(clock.now() - DAY);
    // 创建时刻拨不了：拨的是修改时刻。安装日取每一项创建与修改时刻里较早的那个，所以在记创建时刻的文件系统上同样成立。
    await utimes(legacy, yesterday, yesterday);
}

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

/**
 * 让发送器的队列走完此前排进去的每一步：翻一次使用统计，等它写下（或清掉）“打开的本机日”。改设置的那一步排在队尾，读到它的结果时，
 * 之前到点的尝试（连同它的请求）都已走完，“没有发出”的断言才不是空过。
 */
async function drained(world: TelemetryWorld): Promise<void> {
    const on = (await state(world)).usageSince === null;
    await world.setSetting("usage", on);
    await waitUntil("the sender queue drained", async () => ((await state(world)).usageSince !== null) === on);
}

/** 推到下一个 UTC 零点：服务端日进一天，本机日不一定。 */
function toNextUtcDay(): void {
    clock.advance(DAY - (clock.now() % DAY));
}

/** 发核对时用的依据：与发送器此刻用的相同（`daily.ts` 的 `#verdict`）。 */
function verdictOf(current: SendState, usage: boolean): Parameters<typeof checkPending>[1] {
    return {anonymous: true, usage, usageEnabled: usage, usageSince: current.usageSince, manifests: {anonymous: MANIFESTS.anonymous.version, usage: MANIFESTS.usage.version}};
}

const ZONES = ["UTC", "America/Los_Angeles", "Asia/Shanghai"] as const;
type Zone = (typeof ZONES)[number];

for (const zone of ZONES) {
    describe(`本机时区 ${zone}`, () => {
        let previous: string | undefined;
        beforeAll(() => {
            previous = process.env.TZ;
            process.env.TZ = zone;
        });
        afterAll(() => {
            if (previous === undefined) delete process.env.TZ;
            else process.env.TZ = previous;
        });
        senderCases(zone);
    });
}

function senderCases(zone: Zone): void {

    describe("告知与第一份上报", () => {
        it("经向导写下告知的那次运行就发出一份合格的每日上报（client.md 输出 4、6）", async () => {
            const world = await open({noticeBeforeStart: undefined});
            await world.writeNotice(NOTICE);
            await world.setSetting("usage", true);
            await firstAttempt(world, 1);
            expect(body(0)).toMatchObject({daysSinceLast: "first", noticeSeen: "wizard", usageEnabled: true});
        });

        it("经工作台通知写下告知的那次运行不发；下一次启动发出一份合格的每日上报（client.md 输出 4、6）", async () => {
            const first = await open({noticeBeforeStart: undefined, heartbeat: true});
            await first.writeNotice({...NOTICE, where: "workbench"});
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
            expect(body(0)).toMatchObject({daysSinceLast: "first", noticeSeen: "workbench", usageEnabled: true, form: "cli"});
            // 渠道取应用的发布阶段（client.md 输出 6）。
            expect(body(0).channel).toBe(PRODUCT_STAGE);
            expect(ingest.storedReportIds()).toEqual([body(0).reportId as string]);
            expect(recorded.lastServerDay).toBe(utcDay(clock.now()));
        });

        // 第一次尝试在存下之后 1 到 10 分钟内由随机数定的那一刻（client.md 输出 6）：随机数取最小与最大，到点前一毫秒写入口没收到，到点收到。
        for (const [name, random, delay] of [["最早", () => 0, FIRST_ATTEMPT_MIN_MS], ["最晚", () => 1 - Number.EPSILON, FIRST_ATTEMPT_MIN_MS + FIRST_ATTEMPT_SPAN_MS - 1]] as const) {
            it(`第一次尝试在存下之后随机的时刻：${name}在 ${String(delay)} 毫秒`, async () => {
                const world = await open({params: {release: true, origin: ingest.origin, random}});
                const pending = await stored(world);
                clock.advance(pending.storedAt + delay - 1 - clock.now());
                await drained(world);
                expect(ingest.requests).toHaveLength(0);
                clock.advance(1);
                await waitUntil("the first attempt arrives", () => ingest.requests.length >= 1);
                expect(body(0).reportId).toBe(pending.reportId);
            });
        }

        it("产品的随机源：取值在 [0, 1)，用它生成的每日上报编号合格、能组出来并发出（0.19.0 的随机源一调用就抛）", async () => {
            const values = Array.from({length: 1000}, () => systemRandom());
            expect(values.every((value) => value >= 0 && value < 1)).toBe(true);
            const world = await open({params: {release: true, origin: ingest.origin, random: systemRandom}});
            await firstAttempt(world, 1);
            expect(body(0).reportId).toMatch(/^[A-Za-z0-9_-]{22}$/u);
        });

        it("没有告知记录时不发", async () => {
            const world = await open({noticeBeforeStart: undefined, heartbeat: true, userSettings: {"nbook.telemetry/usage": true}});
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
            await drained(world);
            await close(world);
            expect(ingest.requests).toHaveLength(0);
            const reopened = await open({userSettings: allOn, ...options});
            expect((await state(reopened)).pending).toBeNull();
        }

        it("产品装配（不是发行构建）：设了各种环境变量、打开全部设置，写入口也收不到请求", async () => {
            const env = Object.fromEntries(Object.entries(tempting).map(([key, value]) => [key, value === "" ? ingest.origin : value]));
            await expectSilent({product: true, env});
        });

        it("不是发行构建：地址指向可达的写入口、其余全开、告知更早，也不发（验收 6）", async () => {
            await expectSilent({params: {release: false, origin: ingest.origin, random: seeded(seed++)}});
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

        it("本机时钟比写入口快两天：同一个本机 UTC 日里重启多次只发一份，到下一个本机 UTC 日才发下一份", async () => {
            await ingest.close();
            await mkdir(join(root, "ingest-behind"));
            ingest = startTestIngest(join(root, "ingest-behind"), {now: () => clock.now() - 2 * DAY});
            const first = await open();
            await firstAttempt(first, 1);
            expect((await accepted(first)).lastServerDay).toBe(utcDay(clock.now() - 2 * DAY));
            await close(first);

            for (let restart = 0; restart < 3; restart += 1) {
                clock.advance(30 * MINUTE);
                const again = await open();
                // 启动那一步排在改设置之前：队列走完时它已经判过“今天发过了”。
                await drained(again);
                expect((await state(again)).pending).toBeNull();
                clock.advance(FIRST_ATTEMPT_WITHIN);
                await drained(again);
                await close(again);
            }
            expect(ingest.requests).toHaveLength(1);

            const later = await open();
            await drained(later);
            toNextUtcDay();
            await firstAttempt(later, 2);
            await accepted(later);
            expect(ingest.storedReportIds()).toHaveLength(2);
        });

        it("本机时钟快了 30 天时发过一份、之后改回：照服务端日发，不等真实日期追上那一天", async () => {
            // 应用用快 30 天的时钟，写入口仍按真实的时钟记服务端日。装过一阵的应用：刚装就快这么多时 installWeek 会被拒收
            // （client.md“失败与恢复”的已知限制）。
            await usedBefore();
            const fast = new ManualClock();
            fast.advance(clock.now() + 30 * DAY);
            const ahead = await telemetryWorld(join(root, "app"), fast, {params: {release: true, origin: ingest.origin, random: seeded(seed++)}, noticeBeforeStart: NOTICE});
            worlds.push(ahead);
            await stored(ahead);
            fast.advance(FIRST_ATTEMPT_WITHIN);
            const recorded = await accepted(ahead);
            expect(recorded.lastSentUtcDay).toBe(utcDay(fast.now()));
            expect(recorded.lastServerDay).toBe(utcDay(clock.now()));
            await close(ahead);

            // 改回之后的第二天（服务端日也进了一天）：发下一份。
            clock.advance(DAY);
            const corrected = await open();
            await firstAttempt(corrected, 2);
            await accepted(corrected);
            expect(ingest.storedReportIds()).toHaveLength(2);
        });
    });

    describe("本机日与 UTC 日错开（client.md 输出 6、9、10）", () => {
        /**
         * 从本机 11-28 02:00 起、每跨一次 UTC 零点发一份时，每一份使用档报的本机日（没带为 null）。UTC-8 与 UTC+8 下都有一次“跨了
         * UTC 零点、本机日没变”：服务端日进了一天，上一个完整本机日还是同一天，不再报；UTC+8 的第一份还是本机日晚于 UTC 日一天时发的。
         */
        const EXPECTED: Record<Zone, ReadonlyArray<string | null>> = {
            "UTC": [null, null, "2026-11-29", "2026-11-30"],
            "America/Los_Angeles": [null, null, null, "2026-11-29"],
            "Asia/Shanghai": [null, null, null, "2026-11-29"],
        };

        it("每个服务端日一份；使用档报上一个完整本机日，打开那天整天不报，一个本机日至多报一次", async () => {
            clock.advance(new Date(2026, 10, 28, 2, 0, 0).getTime() - clock.now());
            const world = await open({userSettings: {"nbook.telemetry/usage": true}});
            const opened = localDate(clock.now());
            const seen: Array<{readonly localDay: string; readonly utcDay: string; readonly usageDay: string | null}> = [];
            for (let count = 1; count <= 4; count += 1) {
                const pending = await stored(world);
                seen.push({localDay: localDate(clock.now()), utcDay: utcDay(clock.now()), usageDay: pending.usageDay});
                clock.advance(FIRST_ATTEMPT_WITHIN);
                await waitUntil(`report ${String(count)} arrives`, () => ingest.requests.length >= count);
                await waitUntil(`report ${String(count)} is recorded`, async () => (await state(world)).pending === null);
                toNextUtcDay();
            }

            expect(seen.map((entry) => entry.usageDay)).toEqual([...EXPECTED[zone]]);
            for (const entry of seen) {
                const previousDay = dayOfNumber(dayNumber(entry.localDay)! - 1);
                expect(entry.usageDay).toBe(previousDay > opened ? previousDay : null);
            }
            if (zone !== "UTC") expect(seen.some((entry, index) => index > 0 && entry.localDay === seen[index - 1]!.localDay)).toBe(true);
            if (zone === "Asia/Shanghai") expect(seen[0]!.localDay > seen[0]!.utcDay).toBe(true);
            expect(ingest.requests.map((_request, index) => body(index).daysSinceLast)).toEqual(["first", 1, 1, 1]);
            expect(ingest.requests.map((_request, index) => isDaily(body(index), EXPECTED[zone][index] !== null))).toEqual([true, true, true, true]);
            expect((await state(world)).lastReportedLocalDay).toBe(EXPECTED[zone][3] ?? null);
        });
    });

    describe("安装日与运行形态（client.md“副作用与数据”、协议的 installWeek 与 form）", () => {
        it("全新的状态根：installWeek 报这次安装所在的周", async () => {
            const world = await open();
            await firstAttempt(world, 1);
            expect(body(0).installWeek).toBe(isoWeek(localDate(clock.now())));
        });

        it("状态根下已有今天以前的目录（升级上来的老用户）：installWeek 报 older", async () => {
            await usedBefore();
            const world = await open();
            await firstAttempt(world, 1);
            expect(body(0).installWeek).toBe("older");
            expect((await state(world)).installDay).toBe("older");
        });

        it("桌面壳设了运行形态：每日上报报 desktop；别的值报 cli", async () => {
            const desktop = await open({env: {[RUN_FORM_ENV]: "desktop"}});
            await firstAttempt(desktop, 1);
            expect(body(0).form).toBe("desktop");
            await close(desktop);

            const other = await telemetryWorld(join(root, "other"), clock, {params: {release: true, origin: ingest.origin, random: seeded(seed++)}, noticeBeforeStart: NOTICE, env: {[RUN_FORM_ENV]: "Desktop"}});
            worlds.push(other);
            await stored(other);
            clock.advance(FIRST_ATTEMPT_WITHIN);
            await waitUntil("the second root reports", () => ingest.requests.length >= 2);
            expect(body(1).form).toBe("cli");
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

        it("尝试之前一直写不下发送状态：不发，再试的间隔照样逐次加倍", async () => {
            // 只拦“写下这次尝试”的那种写入（尝试次数大于 0）；改设置的写入照常，`drained` 用得上。
            const world = await open({faults: {saveFails: (value) => value.pending !== null && value.pending.attempts > 0}});
            const failures = (): number => world.events("telemetry.state-unwritable").filter((record) => dataOf(record).step === "attempt").length;
            await stored(world);
            clock.advance(FIRST_ATTEMPT_WITHIN);
            await waitUntil("the first attempt is not made", () => failures() === 1);
            clock.advance(RETRY_BASE_MS);
            await waitUntil("the second attempt is not made", () => failures() === 2);
            // 第三次要等 2 分钟：过 1 分钟时还没到。
            clock.advance(RETRY_BASE_MS);
            await drained(world);
            expect(failures()).toBe(2);
            clock.advance(RETRY_BASE_MS);
            await waitUntil("the third attempt is not made", () => failures() === 3);
            expect(ingest.requests).toHaveLength(0);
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
                // 推整整一天：本机日与 UTC 日各进一天，第三份报的是第二天（打开那天的下一天）的数。
                clock.advance(DAY);
            }
            const pending = await stored(world);
            expect(JSON.parse(pending.body)).toHaveProperty("usage");
            expect(pending.usageDay).not.toBeNull();

            await world.setSetting("usage", false);
            await waitUntil("usage is turned off", async () => (await state(world)).usageSince === null);
            const current = await state(world);
            const preview = checkPending(current.pending!, verdictOf(current, false), MANIFESTS);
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
                // 推整整一天：本机日与 UTC 日各进一天，第三份报的是第二天（打开那天的下一天）的数。
                clock.advance(DAY);
            }
            const pending = await stored(world);
            const preview = checkPending(pending, verdictOf(await state(world), true), MANIFESTS);
            clock.advance(FIRST_ATTEMPT_WITHIN);
            await waitUntil("the third report arrives", () => ingest.requests.length >= 3);
            const recorded = await accepted(world);

            expect(preview.kind).toBe("send");
            expect(ingest.requests[2]!.body).toBe(preview.kind === "send" ? preview.body : "");
            expect(isDaily(body(2), true)).toBe(true);
            expect(recorded.lastReportedLocalDay).toBe(pending.usageDay);
        });

        it("存下之后关掉又打开使用统计：发出的那一份不带重新打开之前的数，与预览的原文逐字节相同（输出 9、13）", async () => {
            const world = await open({userSettings: {"nbook.telemetry/usage": true}});
            for (const count of [1, 2]) {
                await firstAttempt(world, count);
                await accepted(world);
                clock.advance(DAY);
            }
            const pending = await stored(world);
            expect(JSON.parse(pending.body)).toHaveProperty("usage");

            await world.setSetting("usage", false);
            await waitUntil("usage is turned off", async () => (await state(world)).usageSince === null);
            await world.setSetting("usage", true);
            await waitUntil("usage is turned on again", async () => (await state(world)).usageSince !== null);
            const current = await state(world);
            expect(current.usageSince).toBe(localDate(clock.now()));
            expect(current.pending!.usageDay! <= current.usageSince!).toBe(true);
            const preview = checkPending(current.pending!, verdictOf(current, true), MANIFESTS);
            clock.advance(FIRST_ATTEMPT_WITHIN);
            await waitUntil("the third report arrives", () => ingest.requests.length >= 3);
            const recorded = await accepted(world);

            expect(preview.kind).toBe("send");
            expect(ingest.requests[2]!.body).toBe(preview.kind === "send" ? preview.body : "");
            expect(isDaily(body(2), false)).toBe(true);
            expect(body(2)).not.toHaveProperty("usage");
            expect(body(2).usageEnabled).toBe(true);
            expect(recorded.lastReportedLocalDay).toBeNull();
        });

        it("一次尝试在途时连着关掉又打开使用统计：之后发出的那一份不带重新打开之前的数（输出 9）", async () => {
            const world = await open({userSettings: {"nbook.telemetry/usage": true}});
            for (const count of [1, 2]) {
                await firstAttempt(world, count);
                await accepted(world);
                clock.advance(DAY);
            }
            const pending = await stored(world);
            expect(JSON.parse(pending.body)).toHaveProperty("usage");

            // 第三份的第一次尝试挂在写入口上：发送器的队列被它占着，关、开两次改动排在它后面，中间不等队列。
            const held = ingest.holdNext();
            clock.advance(FIRST_ATTEMPT_WITHIN);
            await waitUntil("the third report is in flight", () => held.arrived());
            await world.setSetting("usage", false);
            await world.setSetting("usage", true);
            held.release({status: 503});
            const retry = await retrying(world, 1);
            expect((await state(world)).usageSince).toBe(localDate(clock.now()));
            clock.advance(retry.notBefore! - clock.now());
            await waitUntil("the retry arrives", () => ingest.requests.length >= 4);
            await accepted(world);

            expect(body(3).reportId).toBe(pending.reportId);
            expect(isDaily(body(3), false)).toBe(true);
            expect(body(3)).not.toHaveProperty("usage");
            expect(body(3).usageEnabled).toBe(true);
        });

        it("一次尝试读过发送状态、还没核对时连着关掉又打开使用统计：这一次发出的不带重新打开之前的数（输出 9）", async () => {
            const faults: SendStateFaults = {saveFails: null};
            const world = await open({userSettings: {"nbook.telemetry/usage": true}, faults});
            for (const count of [1, 2]) {
                await firstAttempt(world, count);
                await accepted(world);
                clock.advance(DAY);
            }
            const pending = await stored(world);
            expect(JSON.parse(pending.body)).toHaveProperty("usage");

            // 第三份的第一次尝试读过发送状态之后停住（读出的“打开的本机日”是关掉之前的）；关、开两次改动落在这时。
            const held = Promise.withResolvers<void>();
            let reading = false;
            faults.holdNextRead = () => {
                reading = true;
                return held.promise;
            };
            clock.advance(FIRST_ATTEMPT_WITHIN);
            await waitUntil("the attempt has read the send state", () => reading);
            await world.setSetting("usage", false);
            await world.setSetting("usage", true);
            held.resolve();
            await waitUntil("the third report arrives", () => ingest.requests.length >= 3);
            await accepted(world);

            expect(body(2).reportId).toBe(pending.reportId);
            expect(isDaily(body(2), false)).toBe(true);
            expect(body(2)).not.toHaveProperty("usage");
            expect(body(2).usageEnabled).toBe(true);
        });

        it("统计插件不在：使用统计开着、本该带使用档的那一份只带匿名档照发；激活时记一条 warn（不带错误码），之后每一份不再记", async () => {
            const world = await open({userSettings: {"nbook.telemetry/usage": true}, withoutStats: true});
            // 第三份才本该带使用档（报的是打开那天的下一天，与“带着使用档发出”相同）。
            for (const count of [1, 2, 3]) {
                await firstAttempt(world, count);
                await accepted(world);
                clock.advance(DAY);
            }
            expect(isDaily(body(2), false)).toBe(true);
            expect(body(2)).not.toHaveProperty("usage");
            expect(body(2).usageEnabled).toBe(true);
            const warned = world.events("telemetry.stats-unavailable");
            expect(warned).toHaveLength(1);
            expect(warned[0]!.level).toBe("warn");
            // 不带错误码：错误码只从数据与错误里取，两者都没有。
            expect(warned[0]!.data).toBeNull();
            expect(warned[0]!.error).toBeNull();
        });

        it("本机统计的读服务失效（抛错）：这一份只带匿名档照发，记一条 warn", async () => {
            const world = await open({userSettings: {"nbook.telemetry/usage": true}, statsFaults: {revoked: true}});
            await firstAttempt(world, 1);
            await accepted(world);
            expect(isDaily(body(0), false)).toBe(true);
            const warned = world.events("telemetry.stats-unreadable");
            expect(warned.length).toBeGreaterThan(0);
            expect(warned.every((record) => record.level === "warn")).toBe(true);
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

        it("429 之后重启：照样等到 Retry-After 定下的时刻，再用同一个编号发", async () => {
            const world = await open();
            ingest.script({status: 429, headers: {"retry-after": "3600"}});
            await firstAttempt(world, 1);
            const pending = await retrying(world, 1);
            await close(world);

            const again = await open();
            await drained(again);
            // 重启后的“1 到 10 分钟”早于 Retry-After 定下的时刻：这时不发。
            clock.advance(FIRST_ATTEMPT_WITHIN);
            await drained(again);
            expect(ingest.requests).toHaveLength(1);
            clock.advance(pending.notBefore! - clock.now());
            await waitUntil("the retry arrives", () => ingest.requests.length >= 2);
            await accepted(again);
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

        it("退避中到点时清单停发：这一份留着、不发，同一次运行里存下满 48 小时照样丢弃", async () => {
            // 匿名档在最新版之后再多一版（新增字段）；告知记录起初就是那一版，照发。
            const manifests = manifestHistory({anonymous: ["fields"]});
            const world = await telemetryWorld(join(root, "app"), clock, {params: {release: true, origin: ingest.origin, random: seeded(seed++), manifests}, noticeBeforeStart: {...NOTICE, manifests: {anonymous: MANIFESTS.anonymous.version + 1, usage: MANIFESTS.usage.version}}});
            worlds.push(world);
            ingest.script({status: 503});
            const storedAt = (await stored(world)).storedAt;
            clock.advance(FIRST_ATTEMPT_WITHIN);
            const pending = await retrying(world, 1);
            // 退避到点之前清单停发：别处把告知记录写成了第 1 版（落后于最新的），到点那一次按关卡关着处理，留着。
            await world.writeNotice(NOTICE);
            const remote = await world.remoteWindow("w1");
            await waitUntil("the anonymous tier is paused", async () => {
                const status = await remote.status({});
                return status.ok && !status.value.gate.daily.anonymous.ok && status.value.gate.daily.anonymous.reason === "manifest-paused";
            });
            clock.advance(pending.notBefore! - clock.now());
            await drained(world);
            expect((await state(world)).pending?.reportId).toBe(pending.reportId);
            expect(ingest.requests).toHaveLength(1);

            clock.advance(storedAt + 48 * HOUR - clock.now());
            await waitUntil("the report is discarded", async () => (await state(world)).pending === null);
            expect(world.events("telemetry.report-discarded").map((record) => dataOf(record).reason)).toEqual(["expired"]);
            expect(ingest.requests).toHaveLength(1);
        }, 20_000);

        it("本机时钟快 30 天时存下并试过一次、改回后重启：下一次尝试夹到改回之后最长退避的那一刻，从改回算满 48 小时照常丢弃", async () => {
            ingest.script(...Array.from({length: 20}, () => ({status: 429, headers: {"retry-after": String(MAX_RETRY_WAIT_MS / 1000)}})));
            // 快 30 天的那次运行：存下的时刻与下一次尝试的时刻都是快的。
            const fast = new ManualClock();
            fast.advance(clock.now() + 30 * DAY);
            const ahead = await telemetryWorld(join(root, "app"), fast, {params: {release: true, origin: ingest.origin, random: seeded(seed++)}, noticeBeforeStart: NOTICE});
            worlds.push(ahead);
            await stored(ahead);
            fast.advance(FIRST_ATTEMPT_WITHIN);
            const slow = await retrying(ahead, 1);
            expect(slow.notBefore! - clock.now()).toBeGreaterThan(30 * DAY);
            await close(ahead);

            const correctedAt = clock.now();
            const corrected = await open();
            // 存着的下一次尝试远在 30 天后：按改回之后的此刻加最长退避算，不清掉（清掉就在 1 到 10 分钟内重试，不守服务端要的等待）。
            clock.advance(FIRST_ATTEMPT_WITHIN);
            await drained(corrected);
            expect(ingest.requests).toHaveLength(1);
            clock.advance(correctedAt + MAX_RETRY_WAIT_MS - clock.now() - 1);
            await drained(corrected);
            expect(ingest.requests).toHaveLength(1);
            clock.advance(1);
            await waitUntil("the corrected run tries again", () => ingest.requests.length >= 2);
            for (;;) {
                const pending = await waitUntil("the attempt settles", async () => {
                    const current = (await state(corrected)).pending;
                    if (current === null) return {gone: true} as const;
                    return current.notBefore !== null && current.notBefore > clock.now() ? {gone: false, notBefore: current.notBefore} as const : null;
                });
                if (pending.gone) break;
                if (clock.now() - correctedAt > 48 * HOUR + FIRST_ATTEMPT_WITHIN) throw new Error("the report outlived 48 hours after the clock was corrected");
                clock.advance(pending.notBefore - clock.now());
            }
            expect(corrected.events("telemetry.report-discarded").map((record) => dataOf(record).reason)).toEqual(["expired"]);
            expect(clock.now() - correctedAt).toBeGreaterThanOrEqual(48 * HOUR);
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
}
