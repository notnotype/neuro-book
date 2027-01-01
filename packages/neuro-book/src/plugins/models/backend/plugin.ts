/**
 * `nbook.models` 的服务端入口（docs/specs/models/service.md“状态与转换”）：打开凭据库并读完一次，再用设置服务的适配建
 * nb-models 的核心、读完来源缓存（`core.start()`），交出 `modelsKey` 与远程合同；停止时先停来源、等已接纳的写入走完、关凭据库。
 * 统计插件在时，`modelsKey` 给的端口带模型用量的计数（`usage.ts`）；不在时照常交出核心的服务，只是不记。
 */

import {join} from "node:path";

import {HTTP_ROUTES_POINT} from "@notnotype/nb-host/http/contracts";
import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {provideRemote} from "@notnotype/nb-runtime/remote";

import {openCredentials} from "@notnotype/nb-harness/models";
import type {ProviderProxy} from "@notnotype/nb-models/config";
import {createModelsCore} from "@notnotype/nb-models/core";

import {networkKey} from "nbook/plugins/network/shared/contracts";
import {settingsKey} from "nbook/plugins/settings/shared/contracts";
import {statsKey} from "nbook/plugins/stats/shared/contracts";
import {startupEnvKey, stateRootKey} from "nbook/shared/host";
import {PRODUCT_VERSION} from "nbook/shared/product";

import {descriptor} from "../plugin";
import {modelsKey, modelsSettingsContract, NBOOK_BUILTIN_ROLES} from "../shared/contracts";
import {modelsSettings} from "../shared/settings";
import {openRouterHeaderAdjuster} from "./attribution";
import {loadHostId} from "./host-id";
import {createIconRoutes, fileIconStore} from "./icons";
import {loadInstallSecret} from "./secret";
import {settingsModelsConfig} from "./settings-store";
import {fileSourceStore} from "./source-store";
import {countingModelsService} from "./usage";

export const modelsBackendPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "server",
        location: "server",
        dependencies: [{key: diagnosticsKey}, {key: settingsKey}, {key: stateRootKey}, {key: startupEnvKey}, {key: networkKey}, {key: statsKey, required: false}],
        provides: [modelsKey],
        remoteProvides: [modelsSettingsContract],
        contributions: [{capability: HTTP_ROUTES_POINT, id: descriptor.id, declaration: {}}],
        activate: async (context) => {
            const diagnostics = context.services.require(diagnosticsKey);
            const record = (level: "info" | "warn", event: string, message: string, data?: Readonly<Record<string, unknown>>): void => {
                diagnostics.record({level, event, message, ...(data === undefined ? {} : {data}), source: {plugin: descriptor.id}});
            };
            const agentRoot = join(context.services.require(stateRootKey).path, "agent");
            const credentials = await openCredentials(join(agentRoot, "credentials.db"));
            context.scope.register({kind: "credential-store", label: `${descriptor.id} credentials`, value: credentials, release: (value) => value.close()});
            const env = context.services.require(startupEnvKey).env;
            // 在线目录的地址可由启动环境改（镜像）；设成空串不取在线目录（离线环境；e2e 也这样，免得用例出本机）。
            const catalogUrl = env.NBOOK_MODELS_CATALOG_URL === undefined ? {} : {catalogUrl: env.NBOOK_MODELS_CATALOG_URL.trim() === "" ? null : env.NBOOK_MODELS_CATALOG_URL.trim()};
            const network = context.services.require(networkKey);
            // 服务商自己的代理（null 是跟随应用）经网络出口选路：模型请求、列表、检测、探测与在线目录都走它（docs/specs/network/egress.md）。
            const routeFor = (proxy: ProviderProxy | null) => network.routeFor(proxy ?? undefined);
            const settings = context.services.require(settingsKey);
            // 每次请求现读开关：设置改了从下一次请求起生效。
            const adjustHeaders = openRouterHeaderAdjuster(() => settings.get(modelsSettings.settings.openRouterAttribution), PRODUCT_VERSION);
            // 用 ChatGPT 登录（docs/specs/models/service.md 输出 33）：主机 id 首次登录时才生成。
            const chatgpt = {appName: "NeuroBook", hostId: () => loadHostId(join(agentRoot, "chatgpt-host-id"))};
            const core = createModelsCore({config: settingsModelsConfig(settings), credentials, env, ...catalogUrl, routeFor, adjustHeaders, chatgpt, builtinRoles: NBOOK_BUILTIN_ROLES, secret: await loadInstallSecret(join(agentRoot, "identity.key")), icons: fileIconStore(context.services.require(stateRootKey).path), sources: fileSourceStore(context.services.require(stateRootKey).path), record});
            // 后登记的先释放：核心先停（取消在途的列表请求、等写入走完），凭据库后关。
            context.scope.register({kind: "models-core", label: `${descriptor.id} core`, value: core, release: (value) => value.close()});
            // 读完来源缓存与在线目录再交出服务：会话一开始解析的引用就能看到列表里的模型。后台拉取不等。
            await core.start();
            const stats = await context.services.resolve(statsKey);
            const service = stats.status === "resolved" ? countingModelsService(core.service, stats.instance, (event, message, data) => record("warn", event, message, data)) : core.service;
            return {
                services: [provideService(modelsKey, service)],
                remote: [provideRemote(modelsSettingsContract, (consumer) => core.remote(consumer))],
                contributions: {[HTTP_ROUTES_POINT]: {[descriptor.id]: createIconRoutes(context.services.require(stateRootKey).path)}},
            };
        },
    })],
};
