/**
 * `nbook.plugins` 的服务端入口：把宿主的插件管理（`nbook/plugin-platform/backend/inventory`）交给窗口，作为远程服务。
 *
 * 安装目录、登记表与本次启动的插件集合都归服务端宿主：宿主在装配插件之前就要确定集合，所以由它创建插件管理并作为宿主
 * 能力提供，本入口只做合同的输入输出与失败码映射。
 *
 * 另外在这里装配检查更新（plugin-sources 输出 15 到 18）：检查状态、检查器、手动与自动共用的检查服务、自动检查的定时器，
 * 都随本入口的激活创建、随停止结束；`autoCheck` 与镜像表只读用户层。
 */

import {join} from "node:path";

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {eventSource, provideRemote} from "@notnotype/nb-runtime/remote";

import {HTTP_ROUTES_POINT} from "@notnotype/nb-host/http/contracts";

import {networkKey} from "nbook/plugins/network/shared/contracts";
import {settingsKey} from "nbook/plugins/settings/shared/contracts";
import {createMarkets} from "nbook/plugin-platform/backend/markets/markets";
import {ackNotice, pendingNotices, syncNoticesFromRegistry} from "nbook/plugin-platform/backend/markets/notices";
import type {MarketFailure} from "nbook/plugin-platform/backend/markets/markets";
import {marketOfPreview} from "nbook/plugin-platform/backend/markets/preview";
import {createMarketSearch} from "nbook/plugin-platform/backend/markets/search";
import type {InstalledPlugin} from "nbook/plugin-platform/backend/markets/search";
import {pluginInventoryKey} from "nbook/plugin-platform/backend/inventory";
import type {InstallOptions, InventoryFailure} from "nbook/plugin-platform/backend/inventory";
import {PackageInvalidError, packageFileAt, unpackPackageFile} from "nbook/plugin-platform/backend/sources/archive";
import {createUpdateChecker, currentUpdate, openUpdateStore} from "nbook/plugin-platform/backend/sources/updates";
import type {UpdateTarget} from "nbook/plugin-platform/backend/sources/updates";
import type {RefreshResultWire} from "nbook/plugin-platform/shared/market-types";
import {readMirrors} from "nbook/plugin-platform/shared/mirrors";
import {pluginUploadsKey} from "nbook/plugin-platform/backend/uploads";
import type {PluginUploads} from "nbook/plugin-platform/backend/uploads";
import {NEUROBOOK_PROFILE} from "nbook/plugin-platform-profile";
import {clockKey, serverRestartKey, startupEnvKey, stateRootKey} from "nbook/shared/host";
import type {SettingDefinition, SettingsService} from "nbook/shared/settings";
import {marketAddFailureDetails, marketBrowseFailureDetails, marketRemoveFailureDetails, marketsFileFailureDetails} from "nbook/plugin-platform/shared/market-types";
import type {InstallFailureCode, InstallPreview, ManageFailureCode} from "nbook/plugin-platform/shared/types";

import {descriptor} from "../plugin";
import {MARKET_SEARCH_MAX, pluginMarketsContract, pluginMarketsKey, pluginsRegistryContract} from "../shared/contracts";
import {marketWarningRef} from "../shared/market-warning";
import {autoCheckSetting, mirrorsSetting, PLUGIN_SOURCES_TEST_ENV} from "../shared/settings";
import {createPluginUploadRoutes} from "./upload-route";
import {stageSource, stageUpdate} from "./stage";
import {createUpdateSchedule} from "./update-schedule";
import {createUpdateService} from "./update-service";

/** 安装与预览的失败：清单或目录无效时带上逐条问题，其余码只带说明。 */
function refusedInstall(failure: InventoryFailure<InstallFailureCode>) {
    return failure.code === "manifest-invalid" || failure.code === "catalog-invalid"
        ? {ok: false as const, code: failure.code, detail: {detail: failure.detail, problems: [...(failure.problems ?? [])]}}
        : {ok: false as const, code: failure.code, detail: {detail: failure.detail}};
}

/**
 * 按路径安装或预览：路径是插件包（`.nbook.zip` 文件）时服务端先解到暂存区、用完删掉，来源记为 `{local, path, file: true}`；
 * 别的路径原样交给插件管理（文件夹，或不存在、不是文件夹时它的 `path-rejected`）。解包不合格是 `package-invalid`。
 */
async function atPath<T>(uploads: PluginUploads, path: string, run: (source: string, options: InstallOptions) => Promise<T>): Promise<T | InventoryFailure<"package-invalid">> {
    const file = await packageFileAt(path, NEUROBOOK_PROFILE.packageExtension);
    if (file === null) return run(path, {});
    let staged;
    try {
        staged = await uploads.adopt({kind: "local", path: file, file: true}, async (directory, signal) => void (await unpackPackageFile(file, directory, {signal})));
    } catch (error) {
        if (error instanceof PackageInvalidError) return {ok: false, code: "package-invalid", detail: error.message};
        throw error;
    }
    try {
        const used = await uploads.use(staged.id, (directory, origin) => run(directory, {origin}));
        // 刚暂存就失效只会发生在服务端正在停止或暂存区被淘汰时：当作暂存失败。
        return used.ok ? used.value : {ok: false, code: "package-invalid", detail: "暂存的插件包已失效，重试一次"};
    } finally {
        await uploads.discard(staged.id);
    }
}

/** 启停与卸载的失败：都只带说明。 */
function refusedManage(failure: InventoryFailure<ManageFailureCode>) {
    return {ok: false as const, code: failure.code, detail: {detail: failure.detail}};
}

/**
 * 市场方法的失败：码必须在这个方法合同声明的集合里。市场管理按自己的整套失败码交回，某个方法不可能遇到的码（例如添加遇到
 * `market-official`）出现了就是程序错误，抛出让远程层记为内部错误，不悄悄换成别的码。
 */
function marketRefused<Details extends Record<string, unknown>>(failure: MarketFailure, declared: Details) {
    if (!Object.hasOwn(declared, failure.code)) throw new Error(`市场管理交回了这个方法没有声明的失败码 ${failure.code}：${failure.detail}`);
    return {ok: false as const, code: failure.code as keyof Details & string, detail: {detail: failure.detail}};
}

/** 刷新结果的传输形状（只是把只读数组换成合同的可变数组）。 */
function refreshResult(outcome: Awaited<ReturnType<ReturnType<typeof createMarkets>["refresh"]>>[number]): RefreshResultWire {
    if (!outcome.ok) return {key: outcome.key, ok: false, code: outcome.code, detail: outcome.detail};
    return outcome.kind === "updated" || outcome.kind === "not-modified"
        ? {key: outcome.key, ok: true, kind: outcome.kind, pluginCount: outcome.pluginCount, problems: [...outcome.problems], fetchedAt: outcome.fetchedAt}
        : {key: outcome.key, ok: true, kind: outcome.kind};
}

/**
 * 设置项在用户层的值，没写（或这一层读不了）时取缺省。镜像表与自动检查只认用户层（plugin-sources“边界与兼容”）：它们决定
 * 插件从哪里下载，项目层文件可能来自别人的仓库。声明里已限定 `layers: ["user"]`，这里再按层读一遍，不依赖那条限定。
 */
function userLayerValue<T>(settings: SettingsService, setting: SettingDefinition<T>): unknown {
    const inspected = settings.inspect(setting);
    const layer = inspected.user;
    return (layer.status === "ok" || layer.status === "invalid") && layer.value !== undefined ? layer.value : inspected.default;
}

export const pluginsBackendPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "server",
        location: "server",
        // 启动即激活：上传路由（`/api/nbook.plugins/uploads`）随入口挂上，插件页不必先发一次远程调用才有它。
        activationEvents: ["onStartup"],
        // 依赖诊断：诊断先于其余插件激活（docs/specs/runtime/server-host.md）。
        dependencies: [{key: diagnosticsKey}, {key: pluginInventoryKey}, {key: pluginUploadsKey}, {key: serverRestartKey}, {key: networkKey}, {key: settingsKey}, {key: startupEnvKey}, {key: clockKey}, {key: stateRootKey}],
        contributions: [{capability: HTTP_ROUTES_POINT, id: descriptor.id, declaration: {}}],
        provides: [pluginMarketsKey],
        remoteProvides: [pluginMarketsContract, pluginsRegistryContract],
        activate: async (context) => {
            const inventory = context.services.require(pluginInventoryKey);
            const uploads = context.services.require(pluginUploadsKey);
            const serverRestart = context.services.require(serverRestartKey);
            const diagnostics = context.services.require(diagnosticsKey);
            const network = context.services.require(networkKey);
            const settings = context.services.require(settingsKey);
            const startupEnv = context.services.require(startupEnvKey).env;
            const relaxRemote = startupEnv[PLUGIN_SOURCES_TEST_ENV] === "1";
            const clock = context.services.require(clockKey);
            // 检查状态（plugin-sources“副作用与数据”）：只有这里写它；Atom 与包说明的缓存也存在里面，安装与检查共用。
            const store = await openUpdateStore(join(context.services.require(stateRootKey).path, "plugin-sources", "updates.json"), {
                onSaveError: (error) => diagnostics.record({level: "warn", event: "plugins.update-state-write-failed", message: "写入插件检查更新的状态失败", error, source: {plugin: descriptor.id}}),
            });
            /** 镜像表每次用时现读：用户改了设置，下一次下载就生效。不合格的项忽略并记一条诊断，不让整张表作废。 */
            const currentMirrors = () => {
                const read = readMirrors(userLayerValue(settings, mirrorsSetting));
                for (const item of read.ignored) {
                    diagnostics.record({level: "warn", event: "plugins.mirror-ignored", message: "忽略了一条不合格的插件镜像", data: {index: item.index, reason: item.reason}, source: {plugin: descriptor.id}});
                }
                return read.mirrors;
            };
            const sourcesRoot = join(context.services.require(stateRootKey).path, "plugin-sources");
            const noticeRoots = {pluginsRoot: join(context.services.require(stateRootKey).path, "plugins"), sourcesRoot};
            const noticeReport = (event: string, error: unknown): void => void diagnostics.record({level: "warn", event: `plugins.${event}`, message: `待通知的封禁：${event}`, error, source: {plugin: descriptor.id}});
            /** 此刻还没通知过的封禁（`ackedAt` 为空的项）。 */
            const pending = async () => ({items: (await pendingNotices(sourcesRoot, noticeReport)).map(({id, version, market, reason, at}) => ({id, version, market, reason, at}))});
            const noticesChanged = eventSource<{readonly items: Awaited<ReturnType<typeof pending>>["items"]}>();
            // 市场源与缓存（plugin-marketplace）：与命令行写同一批文件，经写入锁互斥；刷新随服务端停止中止。
            const markets = createMarkets({
                root: sourcesRoot,
                profile: NEUROBOOK_PROFILE,
                fetch: network.fetchFor(),
                mirrors: currentMirrors,
                env: startupEnv,
                relaxRemote,
                now: () => clock.now(),
                signal: context.signal,
                report: (event, error) => diagnostics.record({level: "warn", event: `plugins.${event}`, message: `市场管理：${event}`, error, source: {plugin: descriptor.id}}),
            });
            /**
             * 刷新之后把新命中已安装插件的封禁记为待通知，开着的窗口立刻收到（plugin-marketplace 输出 12）。定时检查与手动刷新都经它；
             * 记不下来只记诊断，不让刷新或检查失败。
             */
            const recordBanNotices = async (): Promise<void> => {
                const synced = await syncNoticesFromRegistry(noticeRoots, NEUROBOOK_PROFILE, {add: true, report: noticeReport});
                if (!synced.ok) diagnostics.record({level: "warn", event: "plugins.ban-notices-failed", message: "没有记下待通知的封禁", data: {detail: synced.detail}, source: {plugin: descriptor.id}});
                else if (noticesChanged.size > 0) noticesChanged.emit(await pending());
            };
            const checker = createUpdateChecker({
                store,
                markets,
                profile: NEUROBOOK_PROFILE,
                fetch: network.fetchFor(),
                route: network.routeFor(),
                mirrors: currentMirrors,
                relaxRemote,
                now: () => clock.now(),
                // 失败只进检查状态与诊断，不打扰用户（plugin-sources 输出 15）。
                onFailure: (failure, target) => diagnostics.record({level: "warn", event: "plugins.update-check-failed", message: `检查 ${target.id} 的更新失败`, data: {id: target.id, code: failure.code, detail: failure.detail}, source: {plugin: descriptor.id}}),
            });
            const registryTargets = async (): Promise<ReadonlyArray<UpdateTarget>> => {
                const read = await inventory.targets();
                if (!read.ok) throw new Error(read.detail);
                return read.value;
            };
            const updates = createUpdateService({
                store,
                checker,
                targets: registryTargets,
                now: () => clock.now(),
                // 先刷新全部启用的市场，检查更新再读它们的缓存（plugin-marketplace 输出 5）；失败沿用旧缓存，只记诊断。
                beforeCheck: async () => {
                    for (const outcome of await markets.refresh()) {
                        if (!outcome.ok) diagnostics.record({level: "warn", event: "plugins.market-refresh-failed", message: `刷新市场 ${outcome.key} 失败`, data: {key: outcome.key, code: outcome.code, detail: outcome.detail}, source: {plugin: descriptor.id}});
                    }
                    await recordBanNotices();
                },
            });
            /** 预览的来源是市场时补上市场的显示名、是否官方与索引自称的发布者（plugin-marketplace 输出 7）。 */
            const withMarket = async (preview: InstallPreview): Promise<InstallPreview> => {
                const read = await markets.entries();
                const market = read.ok ? marketOfPreview(read.entries, preview) : undefined;
                return market === undefined ? preview : {...preview, market};
            };
            const schedule = createUpdateSchedule({
                clock,
                enabled: () => userLayerValue(settings, autoCheckSetting) === true,
                lastCheckedAt: () => store.checkedAt(),
                check: (signal) => updates.check("auto", signal),
                onError: (error) => diagnostics.record({level: "warn", event: "plugins.update-check-failed", message: "自动检查插件更新出错", error, source: {plugin: descriptor.id}}),
            });
            // 停止时调度器中止它发起的检查（信号传到检查器），检查服务再挡住之后的请求；两步都不等检查自然结束。
            context.onStop(async () => {
                await schedule.stop();
                await updates.stop();
            });
            schedule.start();
            /** 上传的文件夹失效了（不存在、已删、已过期）：和路径不存在一样是 `path-rejected`。 */
            const expired = {ok: false as const, code: "path-rejected" as const, detail: {detail: "上传已失效，重新拖入文件夹"}};
            const ambiguous = {ok: false as const, code: "path-rejected" as const, detail: {detail: "要给 path 或 upload 其中一个"}};
            // 搜索给结果标“已装”用登记表里的第三方插件；读不了登记表时不标（装已装的插件会被 `already-installed` 拦住），只记诊断。
            const installedPlugins = async (): Promise<ReadonlyArray<InstalledPlugin>> => {
                const listed = await inventory.list();
                if (!listed.ok) {
                    diagnostics.record({level: "warn", event: "plugins.market-search-installed-failed", message: "搜索市场时读不了已安装的插件", data: {detail: listed.detail}, source: {plugin: descriptor.id}});
                    return [];
                }
                return listed.value.plugins.filter((entry) => entry.source === "third-party").map((entry) => ({id: entry.id, version: entry.version, origin: entry.origin ?? null, pending: entry.pending}));
            };
            const marketSearch = createMarketSearch({markets, profile: NEUROBOOK_PROFILE, installed: installedPlugins});
            return {
                contributions: {[HTTP_ROUTES_POINT]: {[descriptor.id]: createPluginUploadRoutes(uploads)}},
                services: [provideService(pluginMarketsKey, marketSearch)],
                remote: [provideRemote(pluginMarketsContract, () => ({
                    methods: {
                        list: async () => {
                            const listed = await markets.list();
                            return listed.ok ? {ok: true as const, value: {markets: [...listed.markets], warning: marketWarningRef()}} : marketRefused(listed, marketsFileFailureDetails);
                        },
                        add: async ({source, publicKey}) => {
                            const added = await markets.add(source, publicKey);
                            return added.ok ? {ok: true as const, value: {market: added.market}} : marketRefused(added, marketAddFailureDetails);
                        },
                        remove: async ({key}) => {
                            const removed = await markets.remove(key);
                            return removed.ok ? {ok: true as const, value: {}} : marketRefused(removed, marketRemoveFailureDetails);
                        },
                        setOfficialEnabled: async ({enabled}) => {
                            const done = await markets.setOfficialEnabled(enabled);
                            return done.ok ? {ok: true as const, value: {}} : marketRefused(done, marketsFileFailureDetails);
                        },
                        refresh: async ({key}) => {
                            const outcomes = await markets.refresh(key);
                            // 读不了市场源文件时 `refresh()` 交回的是一项带空 key 的失败：升成方法的失败，不当作某个市场的刷新失败。
                            // 带 key 的同一个码是那个市场的缓存没写进去，别的市场照常。
                            const unreadable = outcomes.find((outcome) => !outcome.ok && outcome.code === "markets-file-failed" && outcome.key === "");
                            if (unreadable !== undefined && !unreadable.ok) return marketRefused(unreadable, marketsFileFailureDetails);
                            const results = outcomes.map(refreshResult);
                            await recordBanNotices();
                            return {ok: true as const, value: {results}};
                        },
                        browse: async ({key, query}) => {
                            const found = await marketSearch.search({query: query ?? "", limit: MARKET_SEARCH_MAX, market: key});
                            return found.ok ? {ok: true as const, value: {items: found.items, total: found.total}} : marketRefused(found, marketBrowseFailureDetails);
                        },
                        search: async ({query, limit}) => {
                            const found = await marketSearch.search({query, limit});
                            return found.ok ? {ok: true as const, value: {items: found.items, total: found.total}} : marketRefused(found, marketsFileFailureDetails);
                        },
                    },
                })), provideRemote(pluginsRegistryContract, () => ({
                    events: {noticesChanged},
                    methods: {
                        list: async () => {
                            const listed = await inventory.list();
                            const restart = serverRestart.available ? {available: true} : {available: false, reason: serverRestart.unavailableReason ?? "not-supervised" as const};
                            if (!listed.ok) return {ok: false as const, code: "registry-failed" as const, detail: {detail: listed.detail}};
                            // 第三方项带上检查结果；目标版本或来源变了的结果作废，读出来是 null（plugin-sources 输出 16）。
                            const targets = await inventory.targets();
                            const byId = new Map(targets.ok ? targets.value.map((target) => [target.id, target]) : []);
                            const plugins = listed.value.plugins.map((entry) => {
                                if (entry.source !== "third-party") return entry;
                                const target = byId.get(entry.id);
                                return {...entry, update: target === undefined ? null : currentUpdate(store, target)};
                            });
                            return {ok: true as const, value: {...listed.value, plugins, restart, checkedAt: store.checkedAt()}};
                        },
                        inspect: async (input) => {
                            if ((input.path === undefined) === (input.upload === undefined)) return ambiguous;
                            const preview = input.upload === undefined
                                ? {ok: true as const, value: await atPath(uploads, input.path!, (source, options) => inventory.inspect(source, options))}
                                : await uploads.use(input.upload, (directory, origin) => inventory.inspect(directory, {origin}));
                            if (!preview.ok) return expired;
                            return preview.value.ok ? {ok: true as const, value: await withMarket(preview.value.value)} : refusedInstall(preview.value);
                        },
                        install: async (input) => {
                            if ((input.path === undefined) === (input.upload === undefined)) return ambiguous;
                            let installed;
                            if (input.upload !== undefined) {
                                // 安装结束（成功或失败）服务端自己删上传：页面发出安装请求之后不再删，免得请求还在复制时目录被删。
                                try {
                                    installed = await uploads.use(input.upload, (directory, origin, pinned) => inventory.install(directory, {origin, pinned}));
                                } finally {
                                    await uploads.discard(input.upload);
                                }
                            } else {
                                installed = {ok: true as const, value: await atPath(uploads, input.path!, (source, options) => inventory.install(source, options))};
                            }
                            if (!installed.ok) return expired;
                            return installed.value.ok ? {ok: true as const, value: {plugin: installed.value.value}} : refusedInstall(installed.value);
                        },
                        stage: async ({source}, ctx) => {
                            // 页面取消（请求被中止）与服务端停止都中止获取：暂存区随之删掉没做完的目录。
                            const staged = await stageSource(source, {
                                uploads,
                                fetch: network.fetchFor(),
                                route: network.routeFor(),
                                mirrors: currentMirrors(),
                                cache: store,
                                markets,
                                relaxRemote,
                                signal: AbortSignal.any([ctx.signal, context.signal]),
                            });
                            if (staged.ok) return {ok: true as const, value: {...(staged.upload === undefined ? {} : {upload: staged.upload}), ...(staged.path === undefined ? {} : {path: staged.path}), origin: staged.origin, ...(staged.hint === undefined ? {} : {hint: staged.hint})}};
                            return staged.code === "rate-limited"
                                ? {ok: false as const, code: staged.code, detail: {detail: staged.detail, retryAt: staged.retryAt ?? null}}
                                : {ok: false as const, code: staged.code, detail: {detail: staged.detail}};
                        },
                        checkUpdates: async () => {
                            try {
                                return {ok: true as const, value: await updates.check("manual")};
                            } catch (error) {
                                diagnostics.record({level: "warn", event: "plugins.update-check-failed", message: "检查插件更新出错", error, source: {plugin: descriptor.id}});
                                return {ok: false as const, code: "registry-failed" as const, detail: {detail: error instanceof Error ? error.message : String(error)}};
                            }
                        },
                        stageUpdate: async ({id}, ctx) => {
                            const targets = await inventory.targets();
                            if (!targets.ok) return {ok: false as const, code: "registry-failed" as const, detail: {detail: targets.detail}};
                            const target = targets.value.find((candidate) => candidate.id === id);
                            if (target === undefined) return {ok: false as const, code: "not-installed" as const, detail: {detail: `没有安装第三方插件 ${id}`}};
                            if (target.state === "uninstalling") return {ok: false as const, code: "source-invalid" as const, detail: {detail: `${id} 正在卸载，重启后再更新`}};
                            const staged = await stageUpdate(target, {
                                uploads,
                                fetch: network.fetchFor(),
                                route: network.routeFor(),
                                mirrors: currentMirrors(),
                                cache: store,
                                markets,
                                relaxRemote,
                                signal: AbortSignal.any([ctx.signal, context.signal]),
                            });
                            if (staged.ok) return {ok: true as const, value: staged.upToDate ? {upToDate: true} : {upToDate: false, upload: staged.upload, origin: staged.origin}};
                            return staged.code === "rate-limited"
                                ? {ok: false as const, code: staged.code, detail: {detail: staged.detail, retryAt: staged.retryAt ?? null}}
                                : {ok: false as const, code: staged.code, detail: {detail: staged.detail}};
                        },
                        setPinned: async ({id, pinned}) => {
                            const done = await inventory.setPinned(id, pinned);
                            if (done.ok) updates.releaseManualInterval();
                            return done.ok ? {ok: true as const, value: {plugin: done.value}} : refusedManage(done);
                        },
                        enable: async ({id}) => {
                            const enabled = await inventory.setEnabled(id, true);
                            return enabled.ok ? {ok: true as const, value: {plugin: enabled.value}} : refusedManage(enabled);
                        },
                        disable: async ({id}) => {
                            const disabled = await inventory.setEnabled(id, false);
                            return disabled.ok ? {ok: true as const, value: {plugin: disabled.value}} : refusedManage(disabled);
                        },
                        uninstall: async ({id}) => {
                            const removed = await inventory.uninstall(id);
                            return removed.ok ? {ok: true as const, value: {plugin: removed.value}} : refusedManage(removed);
                        },
                        notices: async () => {
                            // 取通知前先按现在的封禁列表清掉不再命中的（撤销了封禁、换了版本、移除了市场）；不记新的：新的是刷新时发现的。
                            await syncNoticesFromRegistry(noticeRoots, NEUROBOOK_PROFILE, {add: false, report: noticeReport});
                            return {ok: true as const, value: await pending()};
                        },
                        ackNotice: async ({id, version, market}) => {
                            const acked = await ackNotice(sourcesRoot, {id, version, market}, clock.now(), noticeReport);
                            return acked.ok ? {ok: true as const, value: {}} : {ok: false as const, code: "notices-failed" as const, detail: {detail: acked.detail}};
                        },
                        restart: async ({force}) => {
                            const requested = await serverRestart.request({force});
                            if (requested.ok) return {ok: true as const, value: {}};
                            return requested.code === "work-running"
                                ? {ok: false as const, code: "work-running" as const, detail: {work: requested.work}}
                                : {ok: false as const, code: "restart-unavailable" as const, detail: {detail: "服务端现在不能重启"}};
                        },
                    },
                }))],
            };
        },
    })],
};
