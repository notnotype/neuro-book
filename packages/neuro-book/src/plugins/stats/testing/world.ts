/**
 * `nbook.stats` 的测试场地：服务端实例装真实的诊断、`nbook.storage` 与 `nbook.stats`，库落在 `root` 下的真实 SQLite；时钟是手动的
 * （记数的本机日、5 秒一写都按它）；浏览器窗口经进程内链路与路由连上，帧经 JSON 编解码，用来调 `nbook.stats/read` 与
 * `nbook.stats/admin`。`sender` 起的窗口另装统计的浏览器入口（送数端），与服务端共用同一个手动时钟（送数的 5 秒、送数的超时都按它）。
 * 同一个 `root` 再开一次就是重启。服务端与送数端窗口照真实宿主接上机制事件的观察者（`mechanismObservers`），插件激活失败等
 * 内核事件因此进诊断，错误码计数看得到它们。只由测试使用。
 *
 * 存储可以换成 `faultyStorage`：它是真实的 `nbook.storage`，只把交给 `nbook.stats` 的记录句柄包一层，按开关让读或写以存储真实会报的
 * 失败码失败；别的插件拿到的门面原样是真实的。它与真实实现对过契约（`stats.test.ts` 的“存储包装”一组）。
 *
 * 送数端窗口可以换成装着视图入口的统计定义（`sender` 的第三个参数），视图的组件测试（vitest，`bun:sqlite` 换成 `node:sqlite`）也用它。
 */

import {join} from "node:path";

import {createConsoleExporterFactory, createConsoleFallback} from "@notnotype/nb-host/web";
import type {Application, StopResult} from "@notnotype/nb-runtime/application";
import {createDiagnosticsPlugin, createDiagnosticsStore, mechanismObservers} from "@notnotype/nb-runtime/diagnostics";
import type {DiagnosticInput, DiagnosticRecord, DiagnosticsStore, RecordReceipt} from "@notnotype/nb-runtime/diagnostics";
import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {defineEntry, provideServicePerConsumer} from "@notnotype/nb-runtime/plugins";
import type {ActivationContext, ActivationOutput, PluginDefinition, PluginEntryDefinition} from "@notnotype/nb-runtime/plugins";
import {createRemoteNode, createRemoteRouter} from "@notnotype/nb-runtime/remote";
import type {RemoteLink} from "@notnotype/nb-runtime/remote";
import {createLinkPair} from "@notnotype/nb-runtime/remote/testing";
import type {PerConsumerProvision} from "@notnotype/nb-runtime/services";

import {createApplication} from "nbook/application";
import {definitionAt} from "nbook/manifest";
import {storageBackendPlugin} from "nbook/plugins/storage/backend/plugin";
import {storageKey} from "nbook/plugins/storage/shared/contracts";
import {clockKey, stateRootKey} from "nbook/shared/host";
import {updateRecord} from "nbook/shared/storage";
import type {OpenResult, RecordDefinition, RecordHandle, StorageService} from "nbook/shared/storage";

import {statsBackendPlugin} from "../backend/plugin";
import {statsBrowserPlugin} from "../client/browser";
import {descriptor} from "../plugin";
import {STATS_PLUGIN, statsRecordContract} from "../shared/contracts";

/** `faultyStorage` 的开关；测试随时改。 */
export interface StorageFaults {
    /** 这些记录键的 `save`、`remove`、`reset` 以 `io-error` 失败；`"all"` 是全部记录。 */
    writes: ReadonlyArray<string> | "all" | null;
    /** `read` 以 `unavailable` 失败。 */
    reads: boolean;
    /** 再成功几次 `remove` 之后，之后的 `remove` 以 `io-error` 失败。 */
    removesLeft: number;
}

export const noFaults = (): StorageFaults => ({writes: null, reads: false, removesLeft: Number.POSITIVE_INFINITY});

/** 只拦 `nbook.stats` 的存储：见文件头。 */
export function faultyStorage(faults: StorageFaults): PluginDefinition {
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
                    const facade = consumer.plugin === STATS_PLUGIN ? faultyService(service, faults) : service;
                    real.set(facade, service);
                    return facade;
                }, {release: (facade, consumer) => inner.release?.(real.get(facade) ?? facade, consumer)});
            });
            return {...output, services};
        },
    };
    return {...storageBackendPlugin, entries: storageBackendPlugin.entries.map((entry) => (entry === server ? wrapped : entry))};
}

function faultyService(service: StorageService, faults: StorageFaults): StorageService {
    return {
        open: async <T,>(record: RecordDefinition<T>, resource?: string): Promise<OpenResult<T>> => {
            const opened = await service.open(record, resource);
            if (!opened.ok) return opened;
            const real = opened.handle;
            const writeFails = (): boolean => faults.writes === "all" || (faults.writes?.includes(record.key) ?? false);
            const failed = {ok: false, code: "io-error", detail: "injected by the test storage"} as const;
            const handle: RecordHandle<T> = {
                read: () => (faults.reads ? Promise.resolve({status: "error", code: "unavailable", detail: "injected by the test storage"}) : real.read()),
                save: (value, options) => (writeFails() ? Promise.resolve(failed) : real.save(value, options)),
                remove: (options) => {
                    if (writeFails()) return Promise.resolve(failed);
                    if (faults.removesLeft <= 0) return Promise.resolve(failed);
                    faults.removesLeft -= 1;
                    return real.remove(options);
                },
                reset: (value, options) => (writeFails() ? Promise.resolve(failed) : real.reset(value, options)),
                subscribe: (listener, options) => real.subscribe(listener, options),
                update: (change, options) => updateRecord(handle, change, options),
            };
            return {ok: true, handle};
        },
    };
}

export interface StatsWorld {
    readonly hub: Application;
    readonly clock: ManualClock;
    readonly stateRoot: string;
    /** 服务端的诊断记录里 `event` 为它的。 */
    events(event: string): ReadonlyArray<DiagnosticRecord>;
    /** 往服务端实例的诊断里记一条（与插件经 `diagnosticsKey` 记的走同一个记录调用）。 */
    record(input: DiagnosticInput): RecordReceipt;
    /**
     * 起一个不绑项目的浏览器窗口，交回窗口里一个插件的激活上下文（用来调远程合同）。`plugin` 是这个插件的 id，缺省
     * `test.page-<id>`；写 `nbook.stats` 时它以统计插件的身份调远程合同（窗口里不装真正的统计入口）。
     */
    window(id: string, plugin?: string): Promise<ActivationContext>;
    /**
     * 起一个装着统计送数端的窗口，另装 `plugins`（例如在窗口里记数的插件）。`stats` 换掉装进窗口的统计浏览器定义（`definitionAt`
     * 之前的）：视图的测试给 `statsWindowPlugin`（送数端加视图入口）。
     */
    sender(id: string, plugins: ReadonlyArray<PluginDefinition>, stats?: PluginDefinition): Promise<SenderWindow>;
    close(): Promise<ReadonlyArray<StopResult>>;
}

export interface SenderWindow {
    readonly app: Application;
    /** 窗口的诊断记录里 `event` 为它的。 */
    events(event: string): ReadonlyArray<DiagnosticRecord>;
    /** 往窗口实例的诊断里记一条。 */
    record(input: DiagnosticInput): RecordReceipt;
    /** 窗口至今发出的、调 `contract` 的 `method` 的请求数（在链路上数帧）。 */
    requests(contract: string, method: string): number;
    /**
     * 之后服务端对 `nbook.stats/record` 的回应在送达窗口之前丢掉，链路不断：服务端已经收下，窗口等到超时，写请求结算为
     * `unknown-outcome`。链路照常可用，重发会真的送到。
     */
    loseRecordResults(): void;
    /** 断开窗口到路由的链路，窗口照常运行：之后的远程调用以 `unavailable` 结算。 */
    disconnect(): void;
    /** 停掉窗口的运行实例（门面随之释放，送数端送最后一批），再关链路。 */
    close(): Promise<void>;
}

export interface StatsWorldOptions {
    /** 服务端另装的插件。 */
    readonly plugins?: ReadonlyArray<PluginDefinition>;
    /** 换掉真实的 `nbook.storage`（`faultyStorage`）。 */
    readonly storage?: PluginDefinition;
    /** 手动时钟的起点（毫秒）；缺省 2026-11-27 12:00（本机时区）。 */
    readonly now?: number;
    /** 服务端不装统计的服务端入口：窗口里的送数端照常激活，送数以 `not-provided` 失败。 */
    readonly withoutStatsServer?: true;
    /** 换掉统计的服务端定义：参数是真实的定义（`definitionAt` 之后），交回装进服务端的定义（例如包一层激活）。 */
    readonly statsServer?: (definition: PluginDefinition) => PluginDefinition;
}

/** 缺省的起点：本机时区的 2026-11-27 12:00。 */
export const NOON = new Date(2026, 10, 27, 12, 0, 0).getTime();

export async function statsWorld(root: string, options: StatsWorldOptions = {}): Promise<StatsWorld> {
    const apps: Application[] = [];
    const stores = new Map<string, DiagnosticsStore>();
    const clock = new ManualClock();
    clock.advance(options.now ?? NOON);
    const diagnosticsFor = (location: string, instanceId: string): PluginDefinition => {
        const silent = {error: () => undefined};
        const store = createDiagnosticsStore({identity: {location, instanceId}});
        stores.set(instanceId, store);
        return createDiagnosticsPlugin({location, store, exporter: createConsoleExporterFactory(silent), fallback: createConsoleFallback(silent)});
    };
    const started = async (app: Application): Promise<Application> => {
        apps.push(app);
        const startup = await app.startup;
        if (startup.status !== "available" || startup.failures.length > 0) throw new Error(`实例没有正常启动：${JSON.stringify(startup)}`);
        return app;
    };
    const stateRoot = join(root, "state");
    const hubNode = createRemoteNode({instance: {id: "hub", kind: "server", role: "hub", project: null, client: null}});
    const hub = await started(createApplication(
        {identity: {location: "server", instanceId: "hub"}, stopSignal: new AbortController().signal, emergency: () => undefined},
        {
            capabilities: [
                {id: "host.state-root", key: stateRootKey, create: () => ({path: stateRoot})},
                {id: "host.clock", key: clockKey, create: () => clock},
            ],
            plugins: [
                diagnosticsFor("server", "hub"),
                options.storage ?? storageBackendPlugin,
                ...(options.withoutStatsServer === true ? [] : [(options.statsServer ?? ((definition) => definition))(definitionAt("server", descriptor, statsBackendPlugin))]),
                ...(options.plugins ?? []),
            ],
            gates: [],
            observers: mechanismObservers(stores.get("hub")!),
            remote: hubNode,
        },
    )).catch(async (error: unknown) => {
        for (const app of apps.splice(0)) await app.stop();
        throw error;
    });
    const router = createRemoteRouter(hubNode, {});
    type RemoteNode = ReturnType<typeof createRemoteNode>;
    /** 窗口的节点经进程内链路连上路由；`clock` 给了时请求的超时按它算，`wrap` 包在窗口一端的链路外面。 */
    const connectWindow = async (id: string, clock: ManualClock | undefined, wrap: (link: RemoteLink) => RemoteLink = (link) => link): Promise<{readonly node: RemoteNode; readonly pair: ReturnType<typeof createLinkPair>}> => {
        const node = createRemoteNode({instance: {id, kind: "browser", role: "client", project: null, client: id}, bind: null, ...(clock === undefined ? {} : {clock})});
        const pair = createLinkPair();
        router.accept(pair.right);
        const connected = await node.connect(wrap(pair.left));
        if (!connected.ok) throw new Error(`窗口 ${id} 连不上路由：${JSON.stringify(connected)}`);
        return {node, pair};
    };

    return {
        hub,
        clock,
        stateRoot,
        events: (event) => stores.get("hub")!.query({}).records.filter((record) => record.event === event),
        record: (input) => stores.get("hub")!.record(input),
        window: async (id, plugin) => {
            const {node} = await connectWindow(id, undefined);
            let captured: ActivationContext | null = null;
            const page: PluginDefinition = {id: plugin ?? `test.page-${id}`, entries: [defineEntry({id: "browser", location: "browser", activationEvents: ["onStartup"], activate: (context) => {
                captured = context;
                return {};
            }})]};
            await started(createApplication(
                {identity: {location: "browser", instanceId: id, client: id}, stopSignal: new AbortController().signal, emergency: () => undefined},
                {plugins: [diagnosticsFor("browser", id), page], gates: [], remote: node},
            ));
            if (captured === null) throw new Error("the test page did not activate");
            return captured;
        },
        sender: async (id, plugins, stats = statsBrowserPlugin) => {
            // 记下窗口发出的 `nbook.stats/record` 请求 id，开关打开后丢掉对它们的回应（ACK 照常送达：服务端确实收到并执行了）。
            const pushes = new Set<string>();
            const sent = new Map<string, number>();
            let losing = false;
            const {node, pair} = await connectWindow(id, clock, (link) => ({
                send: (frame) => {
                    if (frame.type === "request") {
                        if (frame.contract === statsRecordContract.id) pushes.add(frame.id);
                        const key = `${frame.contract}#${frame.method}`;
                        sent.set(key, (sent.get(key) ?? 0) + 1);
                    }
                    link.send(frame);
                },
                onFrame: (listener) => link.onFrame((value) => {
                    const frame = value as {readonly type?: unknown; readonly id?: unknown};
                    if (losing && frame.type === "result" && typeof frame.id === "string" && pushes.has(frame.id)) return;
                    listener(value);
                }),
                onClose: (listener) => link.onClose(listener),
                close: () => link.close(),
            }));
            const app = await started(createApplication(
                {identity: {location: "browser", instanceId: id, client: id}, stopSignal: new AbortController().signal, emergency: () => undefined},
                {
                    capabilities: [{id: "host.clock", key: clockKey, create: () => clock}],
                    plugins: [diagnosticsFor("browser", id), definitionAt("browser", descriptor, stats), ...plugins],
                    gates: [],
                    observers: mechanismObservers(stores.get(id)!),
                    remote: node,
                },
            ));
            return {
                app,
                events: (event) => stores.get(id)!.query({}).records.filter((record) => record.event === event),
                record: (input) => stores.get(id)!.record(input),
                requests: (contract, method) => sent.get(`${contract}#${method}`) ?? 0,
                loseRecordResults: () => {
                    losing = true;
                },
                disconnect: () => pair.left.close(),
                close: async () => {
                    apps.splice(apps.indexOf(app), 1);
                    await app.stop();
                    pair.left.close();
                },
            };
        },
        close: async () => {
            const results: StopResult[] = [];
            for (const app of apps.splice(0).reverse()) results.push(await app.stop());
            router.close();
            return results;
        },
    };
}
