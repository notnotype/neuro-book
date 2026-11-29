/**
 * `nbook.telemetry` 的服务端入口（docs/specs/telemetry/client.md）：判关卡、组好并存下每日上报、按时发给写入口，按窗口报来的用户操作
 * 发在线心跳。只有服务端入口写发送状态；告知记录由窗口写（窗口的告知与设置页在后面的片里加），这里只读、只订阅。
 *
 * 发不发由四样一起定：装配参数（发行构建、写入口地址，产品取 `build.ts` 的常量）、启动环境里的 `NBOOK_TELEMETRY`（只能关）、告知
 * 记录、三个设置。任何一样不放行就不出网：发送器不组装（`daily.ts`）、心跳不排（`heartbeat.ts`），出口 `post()` 发出前再判一次
 * （`egress.ts`）。
 *
 * 远程合同 `telemetryContract` 在每条路径上都交出（内核要求交出的与 `remoteProvides` 一致）：记录打不开时窗口照样调得通，只是什么都
 * 不发。
 *
 * 停止的先后：先中止在途的请求（停止信号），再让发送器与心跳取消计时器、等它们手上的一步走完，最后放掉告知记录的订阅；Storage 是
 * 依赖，在这之后才停，所以最后一步的写入还写得下去。
 */

import {randomInt} from "node:crypto";
import {release as osRelease} from "node:os";

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {provideRemote} from "@notnotype/nb-runtime/remote";
import type {RemoteProvision} from "@notnotype/nb-runtime/remote";
import {LATEST_ANONYMOUS_MANIFEST, LATEST_USAGE_MANIFEST} from "@notnotype/nb-site-telemetry-contract";

import {networkKey} from "nbook/plugins/network/shared/contracts";
import {displayLocale, settingsKey} from "nbook/plugins/settings/shared/contracts";
import {dayNumber, dayOfNumber, statsReadKey} from "nbook/plugins/stats/shared/contracts";
import type {StatsReadService} from "nbook/plugins/stats/shared/contracts";
import {storageKey} from "nbook/plugins/storage/shared/contracts";
import {clockKey, startupEnvKey} from "nbook/shared/host";
import {localDate} from "nbook/shared/local-date";
import {PRODUCT_STAGE, PRODUCT_VERSION} from "nbook/shared/product";
import type {RecordHandle} from "nbook/shared/storage";

import {descriptor} from "../plugin";
import {NOTICE_RECORD, telemetryContract, telemetrySettings} from "../shared/contracts";
import type {GateDecision, NoticeValue} from "../shared/contracts";
import {localeOf, osVersionOf, regionOf} from "../shared/facts";
import {PRODUCTION_INGEST_ORIGIN, RELEASE_BUILD} from "./build";
import {DailySender} from "./daily";
import type {RuntimeFacts, SendStateStore} from "./daily";
import {createPost} from "./egress";
import {decide} from "./gate";
import {HeartbeatSender} from "./heartbeat";
import type {NoticeState} from "./gate";
import {initialSendState, SEND_STATE_RECORD} from "./records";
import type {SendState} from "./records";

/** 关掉遥测的环境变量（client.md“输入与前置条件”）：只认 `off`。 */
export const TELEMETRY_ENV = "NBOOK_TELEMETRY";

/** 装配参数（ADR 0026）：产品取 `build.ts` 的常量，测试给 `true` 与本机写入口的地址、给可重复的随机数。 */
export interface TelemetryBackendParams {
    /** 是不是发行构建。 */
    readonly release: boolean;
    /** 写入口地址（协议、主机与端口）；空串时不发。 */
    readonly origin: string;
    /** 取值在 [0, 1) 的随机数：上报编号与发送时刻。 */
    readonly random: () => number;
}

/** 产品用的随机数：系统的密码学随机源。上报编号不能被猜到或撞上，所以不用 `Math.random`。 */
function systemRandom(): number {
    return randomInt(0, 2 ** 48) / 2 ** 48;
}

export const telemetryBackendPlugin: PluginDefinition = createTelemetryBackendPlugin({release: RELEASE_BUILD, origin: PRODUCTION_INGEST_ORIGIN, random: systemRandom});

/** 产品定义是上面的常量；带参数的只给 `testing/` 用（测试插件可以带参数，ADR 0026）。 */
export function createTelemetryBackendPlugin(params: TelemetryBackendParams): PluginDefinition {
    return {
        id: descriptor.id,
        entries: [defineEntry({
            id: "server",
            location: "server",
            activationEvents: ["onStartup"],
            dependencies: [
                {key: diagnosticsKey},
                {key: clockKey},
                {key: storageKey},
                {key: settingsKey},
                {key: networkKey},
                {key: startupEnvKey},
                // 本机统计不在时只发匿名档（client.md“失败与恢复”）。
                {key: statsReadKey, required: false},
            ],
            remoteProvides: [telemetryContract],
            activate: async (context) => {
                // 心跳在发送状态可用之后才建；在那之前（以及记录打不开时）窗口报来的操作不记。
                let heartbeat: HeartbeatSender | null = null;
                const output = {remote: [telemetryRemote(() => heartbeat?.presence())] as const};
                const diagnostics = context.services.require(diagnosticsKey);
                const clock = context.services.require(clockKey);
                const settings = context.services.require(settingsKey);
                const storage = context.services.require(storageKey);
                const env = context.services.require(startupEnvKey).env;
                const statsResolved = await context.services.resolve(statsReadKey, {signal: context.signal});
                const stats: StatsReadService | null = statsResolved.status === "resolved" ? statsResolved.instance : null;
                // 遥测自己的诊断一律 `warn`、不带错误码：带了码会被本机统计记成错误码，再出现在下一份使用档里（plan 的“诊断”）。
                const warn = (event: string, message: string, data?: Readonly<Record<string, unknown>>): void => {
                    diagnostics.record({level: "warn", event, message, ...(data === undefined ? {} : {data}), source: {plugin: descriptor.id}});
                };

                const noticeOpened = await storage.open(NOTICE_RECORD);
                const stateOpened = await storage.open(SEND_STATE_RECORD);
                if (!noticeOpened.ok || !stateOpened.ok) {
                    // 记录打不开就什么都不发：发送状态存不下时不能发（client.md 输出 7），告知读不到时按没有告知。
                    const failed = !noticeOpened.ok ? noticeOpened : !stateOpened.ok ? stateOpened : null;
                    warn("telemetry.records-unavailable", "telemetry records could not be opened; nothing will be sent", {code: failed?.code, detail: failed?.detail});
                    return output;
                }
                const stateHandle = stateOpened.handle;

                // 告知（client.md 输出 4）：启动时已有记录是“更早的运行写下的”；启动时没有、之后出现的是“这次运行写下的”，这次运行不发。
                // 读不出（坏记录、读失败）按没有告知：宁可不发。
                let notice: NoticeValue | null = null;
                let noticeState: NoticeState = "missing";
                const initialNotice = await noticeOpened.handle.read();
                if (initialNotice.status === "ok") {
                    notice = initialNotice.value;
                    noticeState = "earlier";
                } else if (initialNotice.status !== "missing") {
                    warn("telemetry.notice-unreadable", "the telemetry notice record could not be read; treated as not shown", {status: initialNotice.status, detail: initialNotice.detail});
                }

                const today = localDate(clock.now());
                const initialized = await initializeState(stateHandle, stats, today, warn);
                if (!initialized) return output;

                const settingOf = {
                    basic: () => settings.get(telemetrySettings.settings.basic),
                    heartbeat: () => settings.get(telemetrySettings.settings.heartbeat),
                    usage: () => settings.get(telemetrySettings.settings.usage),
                };
                const gate = (): GateDecision => decide({
                    release: params.release,
                    envValue: env[TELEMETRY_ENV],
                    origin: params.origin,
                    notice: noticeState,
                    settings: {basic: settingOf.basic(), heartbeat: settingOf.heartbeat(), usage: settingOf.usage()},
                    // 清单变更后的停发（client.md 输出 14）还没有来源：这一片只留接口，总是不停发。
                    paused: {anonymous: false, usage: false},
                    statsAvailable: stats !== null,
                });

                const stopping = new AbortController();
                const post = createPost({fetch: context.services.require(networkKey).fetchFor(), clock, origin: params.origin, gate, signal: stopping.signal});
                const state = sendStateStore(stateHandle);
                const facts = (): RuntimeFacts => runtimeFacts(displayLocale(settings));
                const sender = new DailySender({
                    clock,
                    random: params.random,
                    state,
                    gate,
                    usageSetting: settingOf.usage,
                    notice: () => notice,
                    facts,
                    statsDay: async (day) => {
                        if (stats === null) return null;
                        const read = await stats.day(day);
                        if (read.ok) return read.value;
                        // 读不出昨天的数：这一份只带匿名档（client.md“失败与恢复”）。
                        warn("telemetry.stats-unreadable", "local stats could not be read; the daily report carries the anonymous tier only", {code: read.code, detail: read.detail});
                        return null;
                    },
                    post,
                    manifests: {anonymous: LATEST_ANONYMOUS_MANIFEST, usage: LATEST_USAGE_MANIFEST},
                    warn,
                });
                // 激活时写过发送状态（`initializeState`），这里读出的就是它；读不出说明记录刚坏了，这次运行不发心跳。
                const initialState = await state.read();
                if (initialState.ok) {
                    heartbeat = new HeartbeatSender({clock, random: params.random, state, gate, facts, post, warn}, initialState.value.lastHeartbeatSegment);
                } else {
                    warn("telemetry.state-unreadable", "telemetry send state could not be read; no heartbeat will be sent in this run", {detail: initialState.detail});
                }

                const watched = new Set(Object.values(telemetrySettings.settings).map((setting) => setting.key));
                // 心跳只跟着基础统计与在线心跳（client.md 输出 5、17）；使用统计变了不取消排好的心跳。
                const heartbeatKeys = new Set([telemetrySettings.settings.basic.key, telemetrySettings.settings.heartbeat.key]);
                const stopSettings = settings.onDidChange((changed) => {
                    if ([...changed].some((key) => watched.has(key))) void sender.evaluate();
                    if ([...changed].some((key) => heartbeatKeys.has(key))) heartbeat?.settingsChanged();
                });
                const subscribed = await noticeOpened.handle.subscribe((snapshot) => {
                    if (snapshot.status !== "ok" || noticeState !== "missing") return;
                    notice = snapshot.value;
                    noticeState = "this-run";
                    void sender.evaluate();
                });
                if (!subscribed.ok) warn("telemetry.notice-unsubscribed", "changes of the telemetry notice record will not be seen in this run", {code: subscribed.code, detail: subscribed.detail});
                context.onStop(async () => {
                    stopping.abort();
                    stopSettings();
                    await sender.stop();
                    await heartbeat?.stop();
                    if (subscribed.ok) subscribed.handle.release();
                });
                void sender.evaluate();
                return output;
            },
        })],
    };
}

/**
 * 交给窗口的远程合同。`presence` 不看是哪个窗口调的（服务端只记最近一次的时刻），心跳还没建、或这次运行不发心跳时照样回成功：
 * 窗口没有别的事要做。
 */
function telemetryRemote(presence: () => void): RemoteProvision<typeof telemetryContract> {
    return provideRemote(telemetryContract, () => ({
        methods: {
            presence: (_input, call) => {
                presence();
                return call.ok(null);
            },
        },
    }));
}

/**
 * 第一次激活时写下发送状态，记下安装日（client.md“副作用与数据”）：本机统计里有今天以前的数，说明这个状态根早就在用（升级上来的），
 * 记 `"older"`。统计读不了时记今天：只影响 `installWeek` 的一个分档。已有记录时不动。交回发送状态能不能用。
 */
async function initializeState(handle: RecordHandle<SendState>, stats: StatsReadService | null, today: string, warn: (event: string, message: string, data?: Readonly<Record<string, unknown>>) => void): Promise<boolean> {
    const snapshot = await handle.read();
    if (snapshot.status === "ok") return true;
    if (snapshot.status !== "missing") {
        warn("telemetry.state-unreadable", "telemetry send state could not be read; nothing will be sent", {status: snapshot.status, detail: snapshot.detail});
        return false;
    }
    let installDay: SendState["installDay"] = today;
    if (stats !== null) {
        const before = await stats.range("1970-01-01", dayOfNumber(dayNumber(today)! - 1));
        if (before.ok && before.value.length > 0) installDay = "older";
        if (!before.ok) warn("telemetry.stats-unreadable", "local stats could not be read; the install day is recorded as today", {code: before.code});
    }
    const written = await handle.update((current) => current ?? initialSendState(installDay));
    if (written.ok) return true;
    warn("telemetry.state-unwritable", "telemetry send state could not be written; nothing will be sent", {step: "initialize", code: written.code, detail: written.detail});
    return false;
}

function sendStateStore(handle: RecordHandle<SendState>): SendStateStore {
    return {
        read: async () => {
            const snapshot = await handle.read();
            if (snapshot.status === "ok") return {ok: true, value: snapshot.value};
            return {ok: false, detail: snapshot.status === "missing" ? "send state is missing" : `${snapshot.status}: ${"detail" in snapshot ? snapshot.detail : ""}`};
        },
        update: async (change) => {
            // 记录在激活时已经写下；这时还读到“没有”说明被别人删了，不凭空重建（安装日会被记错）。
            const updated = await handle.update((current) => {
                if (current === null) throw new MissingStateError();
                return change(current);
            }).catch((error: unknown) => {
                if (error instanceof MissingStateError) return {ok: false as const, code: "missing" as const, detail: error.message};
                throw error;
            });
            return updated.ok ? {ok: true, value: updated.value} : {ok: false, detail: `${updated.code}: ${updated.detail}`};
        },
    };
}

class MissingStateError extends Error {
    constructor() {
        super("send state is missing");
        this.name = "MissingStateError";
    }
}

/**
 * 匿名档里随运行时来的事实。`form` 现在总是 `cli`：服务端分不出自己是不是桌面壳拉起的（桌面壳、开发服务的监管进程与冒烟都用
 * `--stop-stdin` 拉起服务端，宿主也不给这个事实）。已知限制，要桌面壳把“形态”交给服务端之后才能分。
 */
function runtimeFacts(locale: string): RuntimeFacts {
    return {
        appVersion: PRODUCT_VERSION,
        channel: PRODUCT_STAGE,
        form: "cli",
        osVersion: osVersionOf(process.platform, osRelease()),
        arch: process.arch === "x64" || process.arch === "arm64" ? process.arch : "other",
        locale: localeOf(locale),
        region: regionOf(Intl.DateTimeFormat().resolvedOptions().timeZone),
    };
}
