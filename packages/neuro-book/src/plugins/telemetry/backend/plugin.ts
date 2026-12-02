/**
 * `nbook.telemetry` 的服务端入口（docs/specs/telemetry/client.md）：判关卡、组好并存下每日上报、按时发给写入口，按窗口报来的用户操作
 * 发在线心跳，发现上一次运行崩溃结束（`crash.ts`）、窗口报来升级结果（`upgrade.ts`）时记进本机统计并发立即事件（`events.ts`）。
 * 只有服务端入口写发送状态与告知记录：窗口的告知（工作台通知、首次启动向导那一步）经远程合同的 `finishNotice` 交来（`notice.ts`），
 * 写下、设置变了、每日上报被收下时经事件 `changed` 推给所有窗口；设置页的“查看将要发送的内容”经 `preview()` 读发送器核对之后的原文。
 *
 * 发不发由四样一起定：装配参数（发行构建、写入口地址，产品取 `build.ts` 的常量）、启动环境里的 `NBOOK_TELEMETRY`（只能关）、告知
 * 记录、三个设置。任何一样不放行就不出网：发送器不组装（`daily.ts`）、心跳不排（`heartbeat.ts`），出口 `post()` 发出前再判一次
 * （`egress.ts`）。
 *
 * 远程合同 `telemetryContract` 在每条路径上都交出（内核要求交出的与 `remoteProvides` 一致）：记录打不开时窗口照样调得通，只是什么都
 * 不发。
 *
 * 停止的先后：先中止在途的请求（停止信号），再让发送器、事件与心跳取消计时器、等它们手上的一步走完，再删“运行中”标记，最后放掉
 * 告知记录的订阅；Storage 是依赖，在这之后才停，所以最后几步的写入还写得下去。
 */

import {randomInt} from "node:crypto";
import {release as osRelease, uptime} from "node:os";

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {eventSource, provideRemote} from "@notnotype/nb-runtime/remote";
import type {EventSource, RemoteProvision} from "@notnotype/nb-runtime/remote";

import {earliestStateRootTime} from "nbook/backend/install-day";
import {networkKey} from "nbook/plugins/network/shared/contracts";
import {displayLocale, settingsKey} from "nbook/plugins/settings/shared/contracts";
import {dayNumber, dayOfNumber, statsKey, statsReadKey} from "nbook/plugins/stats/shared/contracts";
import type {StatsReadService, StatsService} from "nbook/plugins/stats/shared/contracts";
import {storageKey} from "nbook/plugins/storage/shared/contracts";
import {clockKey, startupEnvKey, stateRootKey} from "nbook/shared/host";
import {localDate} from "nbook/shared/local-date";
import {PRODUCT_STAGE, PRODUCT_VERSION} from "nbook/shared/product";
import {RUN_FORM_ENV, runFormOf} from "nbook/shared/run-form";
import type {RunForm} from "nbook/shared/run-form";
import type {RecordHandle} from "nbook/shared/storage";
import {envTurnsOff, TELEMETRY_ENV} from "nbook/shared/telemetry-env";

import {descriptor} from "../plugin";
import {NOTICE_RECORD, telemetryContract, telemetryNoticeKey, telemetrySettings} from "../shared/contracts";
import type {FinishNoticeInput, GateDecision, NoticeValue, TelemetryPreview, TelemetryStatus, UpgradeOutcomeInput} from "../shared/contracts";
import {localeOf, osVersionOf, regionOf} from "../shared/facts";
import {PRODUCTION_INGEST_ORIGIN, RELEASE_BUILD} from "./build";
import {CrashWatch, PROCESS_RUN_ID} from "./crash";
import {DailySender} from "./daily";
import type {RuntimeFacts} from "./daily";
import {createPost} from "./egress";
import {EventSender} from "./events";
import {decide} from "./gate";
import {HeartbeatSender} from "./heartbeat";
import {latestManifests, PRODUCT_MANIFEST_HISTORY} from "./manifest-change";
import type {ManifestHistory} from "./manifest-change";
import {NoticeKeeper} from "./notice";
import type {FinishResult} from "./notice";
import type {SendStateStore} from "./pending";
import {recordUpgradeOutcome} from "./upgrade";
import {initialSendState, SEND_STATE_RECORD} from "./records";
import type {SendState} from "./records";

/** 装配参数（ADR 0026）：产品取 `build.ts` 的常量，测试给 `true` 与本机写入口的地址、给可重复的随机数。 */
export interface TelemetryBackendParams {
    /** 是不是发行构建。 */
    readonly release: boolean;
    /** 写入口地址（协议、主机与端口）；空串时不发。 */
    readonly origin: string;
    /** 取值在 [0, 1) 的随机数：上报编号与发送时刻。 */
    readonly random: () => number;
    /**
     * 这个进程的运行串（`crash.ts`）：产品取模块载入时定下的 `PROCESS_RUN_ID`，同一进程里重新激活时沿用。测试给不同的串模拟另一个
     * 进程；不给时取 `PROCESS_RUN_ID`。
     */
    readonly runId?: string;
    /** 系统这一次开机的时刻（毫秒）；不给时取 `systemBootedAt`。 */
    readonly bootedAt?: () => number;
    /**
     * 这份构建认识的两档清单版本表（client.md 输出 14 按它判清单变更）；不给时取合同包的（`PRODUCT_MANIFEST_HISTORY`）。合同包里只有
     * 第 1 版时，测试给多一版的表造出“告知记录的版本落后”。
     */
    readonly manifests?: ManifestHistory;
}

/** `randomInt` 的上下界之差至多 2^48 - 1，超过就抛 `ERR_OUT_OF_RANGE`（0.19.0 写成了 2^48，每日上报一份都组不出来）。 */
const RANDOM_SPAN = 2 ** 48 - 1;

/** 产品用的随机数，取值在 [0, 1)：系统的密码学随机源。上报编号不能被猜到或撞上，所以不用 `Math.random`。 */
export function systemRandom(): number {
    return randomInt(0, RANDOM_SPAN) / RANDOM_SPAN;
}

/** 系统这一次开机的时刻：此刻减去系统的运行时长。 */
function systemBootedAt(): number {
    return Date.now() - uptime() * 1000;
}

export const telemetryBackendPlugin: PluginDefinition = createTelemetryBackendPlugin({release: RELEASE_BUILD, origin: PRODUCTION_INGEST_ORIGIN, random: systemRandom, runId: PROCESS_RUN_ID, bootedAt: systemBootedAt});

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
                {key: stateRootKey},
                // 本机统计不在时只发匿名档（client.md“失败与恢复”），崩溃与升级结果不记数。
                {key: statsReadKey, required: false},
                {key: statsKey, required: false},
            ],
            remoteProvides: [telemetryContract],
            provides: [telemetryNoticeKey],
            activate: async (context) => {
                // 心跳与升级结果在发送状态可用之后才接上；在那之前（以及记录打不开时）窗口报来的操作与升级结果不记。
                let heartbeat: HeartbeatSender | null = null;
                let upgrade: ((outcome: UpgradeOutcomeInput) => Promise<void>) | null = null;
                // 告知：每条返回路径都在返回之前建好 `keeper`（远程实现在激活返回之后才会被调）。告知写下之后要让发送器重新看一次，
                // 发送器建好之前什么都不做。
                let keeper: NoticeKeeper | null = null;
                let afterNotice = (): void => undefined;
                // 每日上报的发送器在发送状态可用之后才建；在那之前（以及记录打不开时）预览没有原文。
                let daily: DailySender | null = null;
                const changed = eventSource<TelemetryStatus>();
                const publish = async (): Promise<void> => {
                    if (keeper === null || changed.size === 0) return;
                    changed.emit(await keeper.status());
                };
                const output = {remote: [telemetryRemote({
                    presence: () => heartbeat?.presence(),
                    upgradeOutcome: async (outcome) => await upgrade?.(outcome),
                    status: () => requireKeeper(keeper).status(),
                    preview: () => previewOf(requireKeeper(keeper), daily),
                    finishNotice: async (input) => {
                        const result = await requireKeeper(keeper).finish(input);
                        if (result.ok) {
                            afterNotice();
                            await publish();
                        }
                        return result;
                    },
                    changed,
                })] as const, services: [provideService(telemetryNoticeKey, {
                    // `keeper` 建好之前（激活还没返回）不会有人调到；万一调到按没有告知，宁可不取不邀。
                    noticeWrittenBeforeRun: () => keeper?.state === "earlier",
                })] as const};
                const diagnostics = context.services.require(diagnosticsKey);
                const clock = context.services.require(clockKey);
                const settings = context.services.require(settingsKey);
                const storage = context.services.require(storageKey);
                const env = context.services.require(startupEnvKey).env;
                const statsResolved = await context.services.resolve(statsReadKey, {signal: context.signal});
                const stats: StatsReadService | null = statsResolved.status === "resolved" ? statsResolved.instance : null;
                const countingResolved = await context.services.resolve(statsKey, {signal: context.signal});
                const counting: StatsService | null = countingResolved.status === "resolved" ? countingResolved.instance : null;
                // 遥测自己的诊断一律 `warn`、不带错误码：带了码会被本机统计记成错误码，再出现在下一份使用档里（plan 的“诊断”）。
                const warn = (event: string, message: string, data?: Readonly<Record<string, unknown>>): void => {
                    diagnostics.record({level: "warn", event, message, ...(data === undefined ? {} : {data}), source: {plugin: descriptor.id}});
                };
                // 统计插件不可用（client.md“失败与恢复”）：每日上报只带匿名档，关卡报 `stats-unavailable`。读服务只在激活时取一次，这里记一次，
                // 维护者据此看出使用档为什么一直缺席；之后每一份不再记。
                if (stats === null) warn("telemetry.stats-unavailable", "local stats are unavailable; daily reports carry the anonymous tier only");

                const settingOf = {
                    basic: () => settings.get(telemetrySettings.settings.basic),
                    heartbeat: () => settings.get(telemetrySettings.settings.heartbeat),
                    usage: () => settings.get(telemetrySettings.settings.usage),
                };
                const gate = (): GateDecision => decide({
                    release: params.release,
                    envValue: env[TELEMETRY_ENV],
                    origin: params.origin,
                    // 告知（client.md 输出 4）的三种状态由 `keeper` 判；它建好之前按没有告知。
                    notice: keeper?.gateState ?? "missing",
                    settings: {basic: settingOf.basic(), heartbeat: settingOf.heartbeat(), usage: settingOf.usage()},
                    // 清单变更后的停发（client.md 输出 14）按告知记录里的版本现算；`keeper` 建好之前按没有告知，停不停发无关紧要。
                    paused: keeper?.paused() ?? {anonymous: false, usage: false},
                    statsAvailable: stats !== null,
                });
                let state: SendStateStore | null = null;
                // 发送状态里的 `usageResetFrom`：发送状态可用之后读出（或这次写下），在那之前与记录打不开时为 null。
                let usageResetFrom: number | null = null;
                // 使用档新增类别时没能把开着的使用统计写回关：这次运行里使用档一直停着（`NoticeKeeperOptions.usageHeld`）。
                let usageHeld = false;
                const history = params.manifests ?? PRODUCT_MANIFEST_HISTORY;
                const latest = latestManifests(history);
                const makeKeeper = (handle: RecordHandle<NoticeValue> | null): NoticeKeeper => new NoticeKeeper({
                    handle,
                    settings,
                    now: () => clock.now(),
                    history,
                    release: params.release,
                    envValue: env[TELEMETRY_ENV],
                    gate,
                    lastServerDay: async () => {
                        const read = await state?.read();
                        return read?.ok === true ? read.value.lastServerDay : null;
                    },
                    usageResetFrom: () => usageResetFrom,
                    usageHeld: () => usageHeld,
                    warn,
                });

                const noticeOpened = await storage.open(NOTICE_RECORD);
                const stateOpened = await storage.open(SEND_STATE_RECORD);
                if (!noticeOpened.ok || !stateOpened.ok) {
                    // 记录打不开就什么都不发：发送状态存不下时不能发（client.md 输出 7），告知读不到时按没有告知。
                    const failed = !noticeOpened.ok ? noticeOpened : !stateOpened.ok ? stateOpened : null;
                    warn("telemetry.records-unavailable", "telemetry records could not be opened; nothing will be sent", {code: failed?.code, detail: failed?.detail});
                    keeper = makeKeeper(noticeOpened.ok ? noticeOpened.handle : null);
                    return output;
                }
                const stateHandle = stateOpened.handle;
                keeper = makeKeeper(noticeOpened.handle);
                const notice = keeper;

                // 告知（client.md 输出 4）：启动时已有记录是“更早的运行写下的”；启动时没有、之后出现的是“这次运行写下的”，这次运行不发。
                // 读不出（坏记录、读失败）按没有告知：宁可不发。
                // 已知限制：“启动时”按这次激活算，不按进程算。同一进程里入口重新激活（必需依赖停了又恢复）时，这次运行刚写下的告知会被
                // 新的一代读成“更早的”，这次运行就开始发。内置插件不能禁用，同一进程里重新激活极少，不为它加进程级的标志。
                const initialNotice = await noticeOpened.handle.read();
                if (initialNotice.status === "ok") {
                    notice.loadedAtStart(initialNotice.value);
                } else if (initialNotice.status !== "missing") {
                    warn("telemetry.notice-unreadable", "the telemetry notice record could not be read; treated as not shown", {status: initialNotice.status, detail: initialNotice.detail});
                }
                // 使用档新增了类别（client.md 输出 14）：“打开的本机日”在发送状态可用之后清掉；那一档此刻开着（基础统计与使用统计都开）时把
                // 使用统计写回关（用户层），并在发送状态里记下当时记录的版本（`usageResetFrom`），等再次告知。关着的档不写回：本来就不发，
                // 等用户打开它时那一档停着、再告知。写不进去时使用档照样停发着（`keeper.paused()` 按记录判），设置还开着，所以这次运行不拿它再次告知、确认也不解除（`usageHeld`）。在发送器建好之前
                // 做完：这次运行里一份都不按旧的选择组。环境变量关掉遥测时什么都不做，也不改设置：不显示任何告知，写回关没人看得到原因。
                // 已知限制：再次告知之前用户在设置页把使用统计又打开，下一次启动还会写回关（记录里的版本仍落后）。
                const usageCategory = !envTurnsOff(env[TELEMETRY_ENV]) && notice.change.usage === "category";
                let usageReset = false;
                if (usageCategory && settingOf.basic() && settingOf.usage()) {
                    const reset = await settings.update(telemetrySettings.settings.usage, false, {layer: "user"});
                    usageReset = reset.ok;
                    usageHeld = !reset.ok;
                    if (!reset.ok) warn("telemetry.usage-reset-unwritable", "usage statistics could not be turned off after the usage manifest gained a category; the usage tier stays paused", {failure: reset.code, detail: reset.detail});
                }

                const today = localDate(clock.now());
                const initialized = await initializeState(stateHandle, {stateRoot: context.services.require(stateRootKey).path, stats, today}, warn);
                if (!initialized) return output;

                const stopping = new AbortController();
                const post = createPost({fetch: context.services.require(networkKey).fetchFor(), clock, origin: params.origin, gate, signal: stopping.signal});
                const sendState = sendStateStore(stateHandle);
                state = sendState;
                if (usageCategory) {
                    const resetFrom = notice.value?.manifests.usage ?? null;
                    const cleared = await sendState.update((value) => {
                        const next = usageReset ? {...value, usageResetFrom: resetFrom} : value;
                        return next.usageSince === null ? next : {...next, usageSince: null};
                    });
                    if (!cleared.ok) warn("telemetry.state-unwritable", "telemetry send state could not be written", {step: "usage-category", detail: cleared.detail});
                }
                const form = runFormOf(env[RUN_FORM_ENV]);
                const facts = (): RuntimeFacts => runtimeFacts(displayLocale(settings), form);
                const sender = new DailySender({
                    clock,
                    random: params.random,
                    state: sendState,
                    gate,
                    usageSetting: settingOf.usage,
                    notice: () => notice.value,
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
                    manifests: latest,
                    warn,
                    // 收下之后“最近一次发送”的日子变了，预览也从原文变成“今天已发送”：推给开着设置页的窗口。
                    onAccepted: () => void publish().catch((error: unknown) => warn("telemetry.publish-failed", "the telemetry status could not be pushed to the windows", {error: errorText(error)})),
                });
                daily = sender;
                const events = new EventSender({
                    clock,
                    random: params.random,
                    state: sendState,
                    gate,
                    optedIn: () => settingOf.basic() && settingOf.usage(),
                    facts,
                    post,
                    manifests: latest,
                    warn,
                });
                const crash = new CrashWatch({clock, runId: params.runId ?? PROCESS_RUN_ID, bootedAt: params.bootedAt ?? systemBootedAt, state: sendState, events, stats: counting, warn});
                upgrade = (outcome) => recordUpgradeOutcome(outcome, {state: sendState, events, stats: counting, warn});
                // 激活时写过发送状态（`initializeState`），这里读出的就是它；读不出说明记录刚坏了，这次运行不发心跳。
                const initialState = await sendState.read();
                if (initialState.ok) {
                    usageResetFrom = initialState.value.usageResetFrom ?? null;
                    heartbeat = new HeartbeatSender({clock, random: params.random, state: sendState, gate, facts, post, warn}, {open: initialState.value.lastOpenHeartbeatSegment ?? null, active: initialState.value.lastHeartbeatSegment});
                } else {
                    warn("telemetry.state-unreadable", "telemetry send state could not be read; no heartbeat will be sent in this run", {detail: initialState.detail});
                }

                const watched = new Set(Object.values(telemetrySettings.settings).map((setting) => setting.key));
                // 心跳只跟着基础统计与在线心跳（client.md 输出 5、17）；使用统计变了不取消排好的心跳。
                const heartbeatKeys = new Set([telemetrySettings.settings.basic.key, telemetrySettings.settings.heartbeat.key]);
                const stopSettings = settings.onDidChange((keys) => {
                    // 每次改动都在这里同步记下“使用统计关掉过”：两次改动都落在队列被占住的期间时，队列跑到时只看得到最后的值。
                    if (keys.has(telemetrySettings.settings.usage.key)) sender.usageChanged(settingOf.usage());
                    if ([...keys].some((key) => watched.has(key))) {
                        void sender.evaluate();
                        void events.evaluate();
                        void publish().catch((error: unknown) => warn("telemetry.publish-failed", "the telemetry status could not be pushed to the windows", {error: errorText(error)}));
                    }
                    if ([...keys].some((key) => heartbeatKeys.has(key))) heartbeat?.settingsChanged();
                });
                // 告知写下之后（第一次告知、再次告知）让发送器、事件与心跳重新看一次：再次告知解除停发时这次运行里随即放行（输出 14）。
                afterNotice = () => {
                    void sender.evaluate();
                    void events.evaluate();
                    heartbeat?.settingsChanged();
                };
                // 别处写下的告知记录（例如同一状态根上的另一个服务端进程）也算这次运行写下的。`finish` 写下的会在这里再到一次：状态已不是
                // “没有”，`observed` 交回 false，不重复。
                const subscribed = await noticeOpened.handle.subscribe((snapshot) => {
                    if (snapshot.status !== "ok" || !notice.observed(snapshot.value)) return;
                    afterNotice();
                    void publish().catch((error: unknown) => warn("telemetry.publish-failed", "the telemetry status could not be pushed to the windows", {error: errorText(error)}));
                });
                if (!subscribed.ok) warn("telemetry.notice-unsubscribed", "changes of the telemetry notice record will not be seen in this run", {code: subscribed.code, detail: subscribed.detail});
                context.onStop(async () => {
                    stopping.abort();
                    stopSettings();
                    upgrade = null;
                    await sender.stop();
                    await events.stop();
                    await heartbeat?.stop();
                    await crash.stop();
                    if (subscribed.ok) subscribed.handle.release();
                });
                void sender.evaluate();
                // 先判上一次运行、写下这一次的标记（排了崩溃事件时它自己让事件的发送器看一次）；再让事件的发送器看一次，上一次运行留下、
                // 还没发出的事件在这里排上。判定失败不挡激活：这次运行只是不记崩溃。
                await crash.start().catch((error: unknown) => warn("telemetry.sender-failed", "judging the previous run failed", {error: errorText(error)}));
                void events.evaluate();
                // 进程在运行就算“开着”：关卡放行时排这一段的 `open`，之后每个段开始时再排（client.md 输出 11）。
                heartbeat?.start();
                return output;
            },
        })],
    };
}

/**
 * 交给窗口的远程合同。`presence` 不看是哪个窗口调的（服务端只记最近一次的时刻），心跳还没建、或这次运行不发心跳时照样回成功：
 * 窗口没有别的事要做。`upgradeOutcome` 记下之后才回应；记录打不开时照样回成功（诊断在服务端记）。`status`、`finishNotice` 落到
 * `NoticeKeeper`；`changed` 是激活函数里建的一份，所有窗口共享。
 */
function telemetryRemote(handlers: {
    readonly presence: () => void;
    readonly upgradeOutcome: (outcome: UpgradeOutcomeInput) => Promise<void>;
    readonly status: () => Promise<TelemetryStatus>;
    readonly preview: () => Promise<TelemetryPreview>;
    readonly finishNotice: (input: FinishNoticeInput) => Promise<FinishResult>;
    readonly changed: EventSource<TelemetryStatus>;
}): RemoteProvision<typeof telemetryContract> {
    return provideRemote(telemetryContract, () => ({
        methods: {
            presence: (_input, call) => {
                handlers.presence();
                return call.ok(null);
            },
            upgradeOutcome: async (input, call) => {
                await handlers.upgradeOutcome(input);
                return call.ok(null);
            },
            status: async (_input, call) => call.ok(await handlers.status()),
            preview: async (_input, call) => call.ok(await handlers.preview()),
            finishNotice: async (input, call) => {
                let choice: FinishNoticeInput;
                if (input.where === "workbench") choice = {where: "workbench"};
                else if (input.basic !== undefined && input.usage !== undefined) choice = {where: "wizard", basic: input.basic, usage: input.usage};
                else return call.fail("choices-missing", {});
                const result = await handlers.finishNotice(choice);
                if (result.ok) return call.ok(null);
                if (result.code === "settings-unwritable") return call.fail("settings-unwritable", {setting: result.setting, code: result.failure});
                return call.fail("record-unwritable", {});
            },
        },
        events: {changed: handlers.changed},
    }));
}

/**
 * “查看将要发送的内容”（client.md 输出 13）：先让发送器核对存下的一份（它在自己的队列上做，该丢弃的随之丢弃）；有原文且没有“为什么不发”
 * 的原因时交回原文，否则按先后交回状态。发送器还没建（记录打不开）时没有原文，按“下次启动后才有”。
 */
async function previewOf(keeper: NoticeKeeper, daily: DailySender | null): Promise<TelemetryPreview> {
    const checked = daily === null ? null : await daily.preview();
    const silenced = keeper.silenced();
    if (silenced !== null) return {state: silenced};
    if (checked?.kind === "pending") return {state: "pending", body: checked.body};
    return {state: checked?.kind === "none" && checked.sentToday ? "sent" : "next-run"};
}

/** 远程实现在激活返回之后才会被调，而每条返回路径都先建好了 `keeper`；拿到 null 说明这条先后被改坏了。 */
function requireKeeper(keeper: NoticeKeeper | null): NoticeKeeper {
    if (keeper === null) throw new Error("telemetry notice keeper is used before activation finished");
    return keeper;
}

type Warn = (event: string, message: string, data?: Readonly<Record<string, unknown>>) => void;

/**
 * 第一次激活时写下发送状态，记下安装日（client.md“副作用与数据”）。这个状态根早就在用（升级上来的）时记 `"older"`，两个来源任一
 * 成立即可：状态根下已有今天以前的文件或目录（`stateRootPredates`）；本机统计里有今天以前的数。都不成立时记今天：老用户被算成新装
 * 会让 12 周里的新装数整体偏高，所以拿不准时偏向 `"older"` 的来源多看一样。已有记录时不动。交回发送状态能不能用。
 */
async function initializeState(handle: RecordHandle<SendState>, sources: {readonly stateRoot: string; readonly stats: StatsReadService | null; readonly today: string}, warn: Warn): Promise<boolean> {
    const snapshot = await handle.read();
    if (snapshot.status === "ok") return true;
    if (snapshot.status !== "missing") {
        warn("telemetry.state-unreadable", "telemetry send state could not be read; nothing will be sent", {status: snapshot.status, detail: snapshot.detail});
        return false;
    }
    const {stateRoot, stats, today} = sources;
    let installDay: SendState["installDay"] = (await stateRootPredates(stateRoot, today, warn)) ? "older" : today;
    if (installDay !== "older" && stats !== null) {
        try {
            const before = await stats.range("1970-01-01", dayOfNumber(dayNumber(today)! - 1));
            if (before.ok && before.value.length > 0) installDay = "older";
            if (!before.ok) warn("telemetry.stats-unreadable", "local stats could not be read; the install day is recorded as today", {code: before.code});
        } catch (error) {
            // 读服务失效（提供者停了、门面作废）时同样按读不出处理。
            warn("telemetry.stats-unreadable", "local stats could not be read; the install day is recorded as today", {error: errorText(error)});
        }
    }
    const written = await handle.update((current) => current ?? initialSendState(installDay));
    if (written.ok) return true;
    warn("telemetry.state-unwritable", "telemetry send state could not be written; nothing will be sent", {step: "initialize", code: written.code, detail: written.detail});
    return false;
}

/**
 * 状态根下有没有今天（本机日）以前就有的文件或目录（看哪些项、取哪个时刻见 `earliestStateRootTime`）。首次启动时这些项都是这次
 * 启动建的，时刻都在今天。读不了状态根时记一条诊断、交回 false（再看第二个来源）。
 */
async function stateRootPredates(stateRoot: string, today: string, warn: Warn): Promise<boolean> {
    const earliest = await earliestStateRootTime(stateRoot, (issue) => {
        if (issue.kind === "root-unreadable") warn("telemetry.state-root-unreadable", "the state root could not be listed; the install day is judged by local stats only", {error: issue.error});
        else warn("telemetry.state-root-unreadable", "a state root entry could not be inspected; it is skipped", {path: issue.path, error: issue.error});
    });
    return earliest !== null && localDate(earliest) < today;
}

function errorText(error: unknown): string {
    return error instanceof Error ? `${error.name}: ${error.message}` : String(error);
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

/** 匿名档里随运行时来的事实。`form` 按启动环境里桌面壳设的运行形态（`nbook/shared/run-form`），只影响分组，不影响发不发。 */
function runtimeFacts(locale: string, form: RunForm): RuntimeFacts {
    return {
        appVersion: PRODUCT_VERSION,
        channel: PRODUCT_STAGE,
        form,
        osVersion: osVersionOf(process.platform, osRelease()),
        arch: process.arch === "x64" || process.arch === "arm64" ? process.arch : "other",
        locale: localeOf(locale),
        region: regionOf(Intl.DateTimeFormat().resolvedOptions().timeZone),
    };
}
