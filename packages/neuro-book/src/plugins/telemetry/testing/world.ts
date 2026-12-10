/**
 * `nbook.telemetry` 服务端入口的测试场地：在配置的场地（`settings/testing/world.ts`：真实服务端、真实设置文件）上装真实的
 * `nbook.storage`、`nbook.stats`、`nbook.network` 与遥测，另给启动环境。时钟是手动的，由调用方交进来：同一个根、同一只时钟再开一次
 * 就是重启，时间接着走。只由测试使用，不含断言。
 *
 * 遥测的装配参数（发行构建、写入口地址、随机数）照 ADR 0026 由场地给（`createTelemetryBackendPlugin`）；`product: true` 时装产品的
 * 定义 `telemetryBackendPlugin`（非发行构建、生产地址为空）。
 *
 * 场地拿着遥测自己的 Storage 与配置门面（包一层激活，记下它取到的服务），用来以遥测的身份写告知记录、改三个设置、读发送状态：
 * 记录按调用方分区，别的插件写不到遥测的记录。`faults` 只拦遥测的发送状态：它是真实的 `nbook.storage`，按开关让某次保存以存储真实会报的
 * `io-error` 失败（形状同统计场地的 `faultyStorage`），或让某次读出的结果晚一些交回（`SendStateFaults`）。`statsFaults` 只拦本机统计的只读服务：按开关让 `day()` 与
 * `range()` 抛出门面作废时真实会抛的 `ServiceRevokedError`（统计的提供者停了之后再调就是这样）。
 *
 * 窗口经配置场地的进程内链路连上服务端（`settings.window`），远程调用走真实的内核远程服务；`presenceWindow` 起的窗口只装一个测试页，
 * 用来调 `presence()`（`upgradeWindow` 同样，调 `upgradeOutcome()`；`remoteWindow` 交出测试页拿到的整个远程合同）。`desktopWindow`
 * 起的窗口装遥测自己的窗口定义，桌面壳的宿主能力由调用方给（升级结果从那里来）。要测遥测自己的别的窗口入口时，把它的定义交给
 * `settings.window`。
 *
 * 崩溃的判法要“另一个进程”与“系统开机时刻”：照装配参数给（`params.runId`、`params.bootedAt`），同一个根换一个 `runId` 再开就是
 * 另一个进程。
 */

import {mkdir, writeFile} from "node:fs/promises";
import {join} from "node:path";

import type {DiagnosticRecord} from "@notnotype/nb-runtime/diagnostics";
import type {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {defineEntry, provideServicePerConsumer} from "@notnotype/nb-runtime/plugins";
import type {ActivationContext, ActivationOutput, PluginDefinition, PluginEntryDefinition} from "@notnotype/nb-runtime/plugins";
import type {RemoteUse} from "@notnotype/nb-runtime/remote";
import {ServiceRevokedError} from "@notnotype/nb-runtime/services";
import type {PerConsumerProvision} from "@notnotype/nb-runtime/services";
import {LATEST_ANONYMOUS_MANIFEST, LATEST_USAGE_MANIFEST} from "@notnotype/nb-site-telemetry-contract";

import {definitionAt} from "nbook/manifest";
import {networkBackendPlugin} from "nbook/plugins/network/backend/plugin";
import {descriptor as networkDescriptor} from "nbook/plugins/network/plugin";
import {settingsKey} from "nbook/plugins/settings/shared/contracts";
import {settingsWorld} from "nbook/plugins/settings/testing/world";
import type {HostCapability, SettingsWorld} from "nbook/plugins/settings/testing/world";
import {statsBackendPlugin} from "nbook/plugins/stats/backend/plugin";
import {statsReadKey} from "nbook/plugins/stats/shared/contracts";
import type {LocalDay, StatsDay, StatsReadService} from "nbook/plugins/stats/shared/contracts";
import {descriptor as statsDescriptor} from "nbook/plugins/stats/plugin";
import {storageBackendPlugin} from "nbook/plugins/storage/backend/plugin";
import {storageKey} from "nbook/plugins/storage/shared/contracts";
import {startupEnvKey} from "nbook/shared/host";
import type {WindowDesktop} from "nbook/shared/host";
import {updateRecord} from "nbook/shared/storage";
import type {OpenResult, RecordDefinition, RecordHandle, StorageService} from "nbook/shared/storage";
import type {SettingsService} from "nbook/shared/settings";

import {createTelemetryBackendPlugin, telemetryBackendPlugin} from "../backend/plugin";
import type {TelemetryBackendParams} from "../backend/plugin";
import {SEND_STATE_RECORD} from "../backend/records";
import type {SendState} from "../backend/records";
import {descriptor} from "../plugin";
import {NOTICE_RECORD, TELEMETRY_PLUGIN, telemetryContract, telemetrySettings} from "../shared/contracts";
import type {NoticeValue, UpgradeOutcomeInput} from "../shared/contracts";
import {telemetryWindowPlugin} from "../web/plugin";

/**
 * 发送状态的故障，测试随时改：
 * - `saveFails` 对某次要保存的值返回 true 时，这次保存以 `io-error` 失败、不写入。
 * - `holdNextRead` 给了时，下一次读发送状态照常读出，再等它交回的 Promise settle 才把读出的那份交回（之后到的写入不在其中），用过一次就
 *   清掉。用来让一个步骤停在“读过、还没写”的那一刻，其间让别的步骤改记录。
 */
export interface SendStateFaults {
    saveFails: ((value: SendState) => boolean) | null;
    holdNextRead?: (() => Promise<void>) | null;
}

/** 本机统计只读服务的故障：`revoked` 为 true 时 `day()` 与 `range()` 抛 `ServiceRevokedError`。测试随时改。 */
export interface StatsReadFaults {
    revoked: boolean;
}

export interface TelemetryWorldOptions {
    /** 遥测的装配参数；`product: true` 时装产品的定义，忽略它。 */
    readonly params?: TelemetryBackendParams;
    readonly product?: boolean;
    /** 启动环境（`startupEnvKey`）。 */
    readonly env?: Readonly<Record<string, string>>;
    /** 第一次开这个根时写进用户设置文件的内容（文件已有时不动）。网络出口缺省直连：测试不经系统代理。 */
    readonly userSettings?: Readonly<Record<string, unknown>>;
    /**
     * 在线心跳的开关；缺省关：开着的应用每个段都发“开着”的心跳（client.md 输出 11），不是在测心跳的用例按“收到几个请求”断言时会被它搅乱。
     * 只在第一次开这个根时写进用户设置（`userSettings` 里写了同一个键时以它为准）。
     */
    readonly heartbeat?: boolean;
    /** 遥测激活之前以它的身份写下的告知记录：等于“更早的运行写下的”。 */
    readonly noticeBeforeStart?: NoticeValue;
    readonly faults?: SendStateFaults;
    readonly statsFaults?: StatsReadFaults;
    /** 不装本机统计的服务端入口。 */
    readonly withoutStats?: boolean;
    /** 另装在服务端的插件定义（例如用遥测只读查询的插件），排在遥测之后。 */
    readonly serverPlugins?: ReadonlyArray<PluginDefinition>;
    /** 服务端另加的宿主能力（例如项目管理、用户目录）；启动环境由 `env` 给，不在这里写。 */
    readonly hostCapabilities?: ReadonlyArray<HostCapability>;
}

export interface TelemetryWorld {
    readonly settings: SettingsWorld;
    readonly clock: ManualClock;
    /** 以遥测的身份写告知记录（窗口点了告知里的动作）。 */
    writeNotice(value: NoticeValue): Promise<void>;
    /** 以遥测的身份在用户层改一个设置。 */
    setSetting(name: keyof typeof telemetrySettings.settings, value: boolean): Promise<void>;
    /** 服务端遥测此刻读到的一个设置的有效值。 */
    setting(name: keyof typeof telemetrySettings.settings): boolean;
    /** 服务端遥测此刻看到的用户层状态（文件改坏了是 `invalid`）。 */
    userLayer(): string;
    /** 读告知记录；没有为 null。 */
    notice(): Promise<NoticeValue | null>;
    /** 读发送状态；没有为 null。 */
    sendState(): Promise<SendState | null>;
    /** 服务端诊断里遥测记的、`event` 为它的。 */
    events(event: string): ReadonlyArray<DiagnosticRecord>;
    /**
     * 起一个窗口，交回“这个窗口里有过用户操作”：以测试页插件的身份经真实的远程服务调 `presence()`，服务端回应之后才 resolve。窗口
     * 随场地一起关。
     */
    presenceWindow(id: string): Promise<() => Promise<void>>;
    /**
     * 起一个窗口，交回“这个窗口报一条升级结果”：同 `presenceWindow`，经真实的远程服务调 `upgradeOutcome()`，服务端记下之后才 resolve。
     * 要测的是服务端时用它（能等到记下）；窗口一侧的订阅与补交用 `desktopWindow`。
     */
    upgradeWindow(id: string): Promise<(outcome: UpgradeOutcomeInput) => Promise<void>>;
    /** 起一个只装测试页的窗口，交回测试页拿到的遥测远程合同（`status()`、`finishNotice()`、`changed`）。窗口随场地一起关。 */
    remoteWindow(id: string): Promise<RemoteUse<typeof telemetryContract>>;
    /** 起一个装着遥测窗口定义的窗口，桌面壳的宿主能力是 `desktop`。窗口随场地一起关。 */
    desktopWindow(id: string, desktop: WindowDesktop): Promise<void>;
    /** 本机统计里某一天落到本机的数（经遥测取到的只读服务）；统计不在时抛错。 */
    statsDay(day: LocalDay): Promise<StatsDay>;
    close(): Promise<void>;
}

/** 缺省的告知记录：在向导里看过，当时的清单是这份构建认识的最新版本（匿名档升到新版本时，用例不必各自改版本号）。 */
export const NOTICE: NoticeValue = {where: "wizard", at: 0, manifests: {anonymous: LATEST_ANONYMOUS_MANIFEST.version, usage: LATEST_USAGE_MANIFEST.version}};

export async function telemetryWorld(root: string, clock: ManualClock, options: TelemetryWorldOptions = {}): Promise<TelemetryWorld> {
    await mkdir(join(root, "state"), {recursive: true});
    // 已有设置文件（同一个根重启）时不动它。
    await writeFile(join(root, "state", "settings.json"), JSON.stringify({"nbook.network/proxyMode": "direct", [telemetrySettings.settings.heartbeat.key]: options.heartbeat ?? false, ...options.userSettings}), {flag: "wx"}).catch((error: unknown) => {
        if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
    });
    let storage: StorageService | null = null;
    let settings: SettingsService | null = null;
    let statsReader: StatsReadService | null = null;
    const definition = options.product === true ? telemetryBackendPlugin : createTelemetryBackendPlugin(options.params ?? {release: true, origin: "", random: Math.random});
    const wrapped: PluginDefinition = {
        ...definition,
        entries: definition.entries.map((entry): PluginEntryDefinition => entry.location !== "server" ? entry : {
            ...entry,
            activate: async (context: ActivationContext) => {
                storage = context.services.require(storageKey);
                settings = context.services.require(settingsKey);
                const reader = await context.services.resolve(statsReadKey);
                statsReader = reader.status === "resolved" ? reader.instance : null;
                if (options.noticeBeforeStart !== undefined) await saveNotice(storage, options.noticeBeforeStart);
                return entry.activate(context);
            },
        }),
    };
    const env = Object.freeze({...options.env});
    const world = await settingsWorld(root, [
        options.faults === undefined ? storageBackendPlugin : sendStateFaultyStorage(options.faults),
        ...(options.withoutStats === true ? [] : [definitionAt("server", statsDescriptor, options.statsFaults === undefined ? statsBackendPlugin : faultyStatsReader(options.statsFaults))]),
        definitionAt("server", networkDescriptor, networkBackendPlugin),
        definitionAt("server", descriptor, wrapped),
        ...(options.serverPlugins ?? []),
    ], {clock, hubCapabilities: [{id: "host.startup-env", key: startupEnvKey, create: () => ({env})}, ...(options.hostCapabilities ?? [])]});
    const own = (): {storage: StorageService; settings: SettingsService} => {
        if (storage === null || settings === null) throw new Error("nbook.telemetry did not activate");
        return {storage, settings};
    };
    own();
    return {
        settings: world,
        clock,
        writeNotice: (value) => saveNotice(own().storage, value),
        setSetting: async (name, value) => {
            const written = await own().settings.update(telemetrySettings.settings[name], value, {layer: "user"});
            if (!written.ok) throw new Error(`setting ${name} was not written: ${JSON.stringify(written)}`);
        },
        setting: (name) => own().settings.get(telemetrySettings.settings[name]),
        userLayer: () => own().settings.inspect(telemetrySettings.settings.basic).user.status,
        notice: async () => {
            const opened = await own().storage.open(NOTICE_RECORD);
            if (!opened.ok) throw new Error(`notice record did not open: ${opened.detail}`);
            const snapshot = await opened.handle.read();
            if (snapshot.status === "missing") return null;
            if (snapshot.status !== "ok") throw new Error(`notice record is ${snapshot.status}`);
            return snapshot.value;
        },
        sendState: async () => {
            const opened = await own().storage.open(SEND_STATE_RECORD);
            if (!opened.ok) throw new Error(`send state did not open: ${opened.detail}`);
            const snapshot = await opened.handle.read();
            if (snapshot.status === "missing") return null;
            if (snapshot.status !== "ok") throw new Error(`send state is ${snapshot.status}`);
            return snapshot.value;
        },
        events: (event) => world.diagnostics("hub").query({}).records.filter((record) => record.event === event && record.origin.plugin === TELEMETRY_PLUGIN),
        presenceWindow: async (id) => {
            const remote = await testPage(world, id);
            return async () => {
                const result = await remote.presence({});
                if (!result.ok) throw new Error(`presence() failed: ${JSON.stringify(result)}`);
            };
        },
        upgradeWindow: async (id) => {
            const remote = await testPage(world, id);
            return async (outcome) => {
                const result = await remote.upgradeOutcome(outcome);
                if (!result.ok) throw new Error(`upgradeOutcome() failed: ${JSON.stringify(result)}`);
            };
        },
        remoteWindow: (id) => testPage(world, id),
        desktopWindow: async (id, desktop) => {
            await world.window(id, [definitionAt("browser", descriptor, telemetryWindowPlugin)], {bound: false, desktop});
        },
        statsDay: async (day) => {
            if (statsReader === null) throw new Error("nbook.stats is not available to nbook.telemetry");
            const read = await statsReader.day(day);
            if (!read.ok) throw new Error(`stats day ${day} could not be read: ${JSON.stringify(read)}`);
            return read.value;
        },
        close: async () => {
            for (const result of await world.close()) if (result.status !== "closed") throw new Error(`an instance did not close: ${JSON.stringify(result)}`);
        },
    };
}

/** 起一个只装测试页的窗口，交回测试页拿到的遥测远程合同。 */
async function testPage(world: SettingsWorld, id: string): Promise<RemoteUse<typeof telemetryContract>> {
    let captured: ActivationContext | null = null;
    const page: PluginDefinition = {id: `test.page-${id}`, entries: [defineEntry({id: "browser", location: "browser", activationEvents: ["onStartup"], activate: (context) => {
        captured = context;
        return {};
    }})]};
    await world.window(id, [page], {bound: false});
    // 赋值在激活回调里，类型检查看不到，按声明的类型读。
    const context = captured as ActivationContext | null;
    if (context === null) throw new Error("the test page did not activate");
    return context.remote.use(telemetryContract);
}

async function saveNotice(storage: StorageService, value: NoticeValue): Promise<void> {
    const opened = await storage.open(NOTICE_RECORD);
    if (!opened.ok) throw new Error(`notice record did not open: ${opened.detail}`);
    const written = await opened.handle.update(() => value);
    if (!written.ok) throw new Error(`notice record was not written: ${written.detail}`);
}

/** 只拦遥测的发送状态的 `save`：见文件头。 */
function sendStateFaultyStorage(faults: SendStateFaults): PluginDefinition {
    const server = storageBackendPlugin.entries.find((entry) => entry.location === "server");
    if (server === undefined) throw new Error("nbook.storage has no server entry");
    const wrapped: PluginEntryDefinition = {
        ...server,
        activate: async (context: ActivationContext) => {
            const output = await server.activate(context) as ActivationOutput;
            const services = (output.services ?? []).map((provided) => {
                if (provided.key !== storageKey) return provided;
                const inner = provided.instance as PerConsumerProvision<StorageService>;
                const real = new WeakMap<StorageService, StorageService>();
                return provideServicePerConsumer(storageKey, (consumer) => {
                    const service = inner.facade(consumer);
                    const facade = consumer.plugin === TELEMETRY_PLUGIN ? faultyService(service, faults) : service;
                    real.set(facade, service);
                    return facade;
                }, {release: (facade, consumer) => inner.release?.(real.get(facade) ?? facade, consumer)});
            });
            return {...output, services};
        },
    };
    return {...storageBackendPlugin, entries: storageBackendPlugin.entries.map((entry) => (entry === server ? wrapped : entry))};
}

function faultyService(service: StorageService, faults: SendStateFaults): StorageService {
    return {
        open: async <T,>(record: RecordDefinition<T>, resource?: string): Promise<OpenResult<T>> => {
            const opened = await service.open(record, resource);
            if (!opened.ok || record.key !== SEND_STATE_RECORD.key) return opened;
            const real = opened.handle;
            const handle: RecordHandle<T> = {
                read: async () => {
                    const snapshot = await real.read();
                    const hold = faults.holdNextRead ?? null;
                    if (hold !== null) {
                        faults.holdNextRead = null;
                        await hold();
                    }
                    return snapshot;
                },
                save: (value, saveOptions) => (faults.saveFails?.(value as SendState) === true ? Promise.resolve({ok: false, code: "io-error", detail: "injected by the test storage"} as const) : real.save(value, saveOptions)),
                remove: (removeOptions) => real.remove(removeOptions),
                reset: (value, resetOptions) => real.reset(value, resetOptions),
                subscribe: (listener, subscribeOptions) => real.subscribe(listener, subscribeOptions),
                update: (change, updateOptions) => updateRecord(handle, change, updateOptions),
            };
            return {ok: true, handle};
        },
    };
}

/** 只拦本机统计的只读服务：见文件头。 */
function faultyStatsReader(faults: StatsReadFaults): PluginDefinition {
    const server = statsBackendPlugin.entries.find((entry) => entry.location === "server");
    if (server === undefined) throw new Error("nbook.stats has no server entry");
    const revoked = (): never => {
        throw new ServiceRevokedError(statsReadKey.name, {instanceId: "hub", location: "server", client: null, plugin: TELEMETRY_PLUGIN, entry: "server", generation: 1, via: null}, "provider-stopped");
    };
    const wrapped: PluginEntryDefinition = {
        ...server,
        activate: async (context: ActivationContext) => {
            const output = await server.activate(context) as ActivationOutput;
            const services = (output.services ?? []).map((provided) => {
                if (provided.key !== statsReadKey) return provided;
                const inner = provided.instance as StatsReadService;
                const reader: StatsReadService = {
                    range: (...args) => (faults.revoked ? revoked() : inner.range(...args)),
                    day: (day) => (faults.revoked ? revoked() : inner.day(day)),
                    status: () => inner.status(),
                };
                return {...provided, instance: reader};
            });
            return {...output, services};
        },
    };
    return {...statsBackendPlugin, entries: statsBackendPlugin.entries.map((entry) => (entry === server ? wrapped : entry))};
}
