/**
 * `nbook.plugins` 的服务端入口：把宿主的插件管理（`nbook/plugin-platform/backend/inventory`）交给窗口，作为远程服务。
 *
 * 安装目录、登记表与本次启动的插件集合都归服务端宿主：宿主在装配插件之前就要确定集合，所以由它创建插件管理并作为宿主
 * 能力提供，本入口只做合同的输入输出与失败码映射。
 */

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {provideRemote} from "@notnotype/nb-runtime/remote";

import {HTTP_ROUTES_POINT} from "@notnotype/nb-host/http/contracts";

import {networkKey} from "nbook/plugins/network/shared/contracts";
import {settingsKey} from "nbook/plugins/settings/shared/contracts";
import {pluginInventoryKey} from "nbook/plugin-platform/backend/inventory";
import type {InstallOptions, InventoryFailure} from "nbook/plugin-platform/backend/inventory";
import {PackageInvalidError, packageFileAt, unpackPackageFile} from "nbook/plugin-platform/backend/sources/archive";
import {createMemoryGithubCache} from "nbook/plugin-platform/backend/sources/github";
import {readMirrors} from "nbook/plugin-platform/shared/mirrors";
import {pluginUploadsKey} from "nbook/plugin-platform/backend/uploads";
import type {PluginUploads} from "nbook/plugin-platform/backend/uploads";
import {NEUROBOOK_PROFILE} from "nbook/plugin-platform-profile";
import {serverRestartKey, startupEnvKey} from "nbook/shared/host";
import type {SettingDefinition, SettingsService} from "nbook/shared/settings";
import type {InstallFailureCode, ManageFailureCode} from "nbook/plugin-platform/shared/types";

import {descriptor} from "../plugin";
import {pluginsRegistryContract} from "../shared/contracts";
import {mirrorsSetting, PLUGIN_SOURCES_TEST_ENV} from "../shared/settings";
import {createPluginUploadRoutes} from "./upload-route";
import {stageSource} from "./stage";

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
        dependencies: [{key: diagnosticsKey}, {key: pluginInventoryKey}, {key: pluginUploadsKey}, {key: serverRestartKey}, {key: networkKey}, {key: settingsKey}, {key: startupEnvKey}],
        contributions: [{capability: HTTP_ROUTES_POINT, id: descriptor.id, declaration: {}}],
        remoteProvides: [pluginsRegistryContract],
        activate: (context) => {
            const inventory = context.services.require(pluginInventoryKey);
            const uploads = context.services.require(pluginUploadsKey);
            const serverRestart = context.services.require(serverRestartKey);
            const diagnostics = context.services.require(diagnosticsKey);
            const network = context.services.require(networkKey);
            const settings = context.services.require(settingsKey);
            const relaxRemote = context.services.require(startupEnvKey).env[PLUGIN_SOURCES_TEST_ENV] === "1";
            // 进程内的缓存：持久的检查状态（切片 6）接上之前，同一次运行里重复安装不必反复读 Atom。
            const githubCache = createMemoryGithubCache();
            /** 镜像表每次用时现读：用户改了设置，下一次下载就生效。不合格的项忽略并记一条诊断，不让整张表作废。 */
            const currentMirrors = () => {
                const read = readMirrors(userLayerValue(settings, mirrorsSetting));
                for (const item of read.ignored) {
                    diagnostics.record({level: "warn", event: "plugins.mirror-ignored", message: "忽略了一条不合格的插件镜像", data: {index: item.index, reason: item.reason}, source: {plugin: descriptor.id}});
                }
                return read.mirrors;
            };
            /** 上传的文件夹失效了（不存在、已删、已过期）：和路径不存在一样是 `path-rejected`。 */
            const expired = {ok: false as const, code: "path-rejected" as const, detail: {detail: "上传已失效，重新拖入文件夹"}};
            const ambiguous = {ok: false as const, code: "path-rejected" as const, detail: {detail: "要给 path 或 upload 其中一个"}};
            return {
                contributions: {[HTTP_ROUTES_POINT]: {[descriptor.id]: createPluginUploadRoutes(uploads)}},
                remote: [provideRemote(pluginsRegistryContract, () => ({
                    methods: {
                        list: async () => {
                            const listed = await inventory.list();
                            const restart = serverRestart.available ? {available: true} : {available: false, reason: serverRestart.unavailableReason ?? "not-supervised" as const};
                            return listed.ok ? {ok: true as const, value: {...listed.value, restart}} : {ok: false as const, code: "registry-failed" as const, detail: {detail: listed.detail}};
                        },
                        inspect: async (input) => {
                            if ((input.path === undefined) === (input.upload === undefined)) return ambiguous;
                            const preview = input.upload === undefined
                                ? {ok: true as const, value: await atPath(uploads, input.path!, (source, options) => inventory.inspect(source, options))}
                                : await uploads.use(input.upload, (directory, origin) => inventory.inspect(directory, {origin}));
                            if (!preview.ok) return expired;
                            return preview.value.ok ? {ok: true as const, value: preview.value.value} : refusedInstall(preview.value);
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
                                cache: githubCache,
                                relaxRemote,
                                signal: AbortSignal.any([ctx.signal, context.signal]),
                            });
                            if (staged.ok) return {ok: true as const, value: {...(staged.upload === undefined ? {} : {upload: staged.upload}), ...(staged.path === undefined ? {} : {path: staged.path}), origin: staged.origin, ...(staged.hint === undefined ? {} : {hint: staged.hint})}};
                            return staged.code === "rate-limited"
                                ? {ok: false as const, code: staged.code, detail: {detail: staged.detail, retryAt: staged.retryAt ?? null}}
                                : {ok: false as const, code: staged.code, detail: {detail: staged.detail}};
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
