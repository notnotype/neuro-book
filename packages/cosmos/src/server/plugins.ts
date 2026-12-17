/**
 * 后端插件装配表：将产品清单中每个服务端插件映射到常量定义或宿主插件实例。
 */

import type {HostPluginContext} from "@notnotype/nb-host/server";
import type {DiagnosticsStore} from "@notnotype/nb-runtime/diagnostics";
import type {PluginDefinition, PluginDescriptor} from "@notnotype/nb-runtime/plugins";

import {digestBackendPlugin} from "cosmos/plugins/digest/backend/plugin";
import {onboardingBackendPlugin} from "cosmos/plugins/onboarding/backend/plugin";
import {researchBotBackendPlugin} from "cosmos/plugins/research-bot/backend/plugin";
import {watchdogBackendPlugin} from "cosmos/plugins/watchdog/backend/plugin";
import {qqBackendPlugin} from "cosmos/plugins/channels-qq/backend/plugin";
import {bilibiliBackendPlugin} from "cosmos/plugins/collectors-bilibili/backend/plugin";
import {rssBackendPlugin} from "cosmos/plugins/collectors-rss/backend/plugin";
import {xBackendPlugin} from "cosmos/plugins/collectors-x/backend/plugin";
import {agentBackendPlugin} from "cosmos/plugins/agent/backend/plugin";
import {mediaBackendPlugin} from "cosmos/plugins/media/backend/plugin";
import {modelsBackendPlugin} from "cosmos/plugins/models/backend/plugin";
import {networkBackendPlugin} from "cosmos/plugins/network/backend/plugin";
import {safeHtmlBackendPlugin} from "cosmos/plugins/safe-html/backend/plugin";
import {secretsBackendPlugin} from "cosmos/plugins/secrets/backend/plugin";
import {settingsBackendPlugin} from "cosmos/plugins/settings/backend/plugin";
import {storageBackendPlugin} from "cosmos/plugins/storage/backend/plugin";
import {workbenchShellBackendPlugin} from "cosmos/plugins/workbench-shell/backend/plugin";
import {workflowsBackendPlugin} from "cosmos/plugins/workflows/backend/plugin";
import type {BrowserBootstrap} from "cosmos/shared/browser-bootstrap";
import {definitionAt, pluginsAt} from "cosmos/shared/definitions";

import type {CosmosServerConfig} from "./config";

export const HTTP_PLUGIN_ID = "cosmos.http";

const HOST_PLUGINS: Readonly<Record<string, keyof HostPluginContext["hostPlugins"]>> = {
    "runtime.diagnostics": "diagnostics",
    [HTTP_PLUGIN_ID]: "http",
};

export interface ServerPluginContext {
    readonly config: CosmosServerConfig;
    readonly manifest: ReadonlyArray<PluginDescriptor>;
    readonly store: DiagnosticsStore;
    readonly rpc: BrowserBootstrap["rpc"];
    readonly hostPlugins: HostPluginContext["hostPlugins"];
}

export const serverPluginDefinitions: Readonly<Record<string, PluginDefinition>> = {
    "cosmos.storage": storageBackendPlugin,
    "cosmos.secrets": secretsBackendPlugin,
    "cosmos.settings": settingsBackendPlugin,
    "cosmos.network": networkBackendPlugin,
    "cosmos.media": mediaBackendPlugin,
    "cosmos.models": modelsBackendPlugin,
    "cosmos.workflows": workflowsBackendPlugin,
    "cosmos.agent": agentBackendPlugin,
    "cosmos.safe-html": safeHtmlBackendPlugin,
    "cosmos.collectors.rss": rssBackendPlugin,
    "cosmos.collectors.bilibili": bilibiliBackendPlugin,
    "cosmos.collectors.x": xBackendPlugin,
    "cosmos.channels.qq": qqBackendPlugin,
    "cosmos.watchdog": watchdogBackendPlugin,
    "cosmos.research-bot": researchBotBackendPlugin,
    "cosmos.digest": digestBackendPlugin,
    "cosmos.onboarding": onboardingBackendPlugin,
    "cosmos.workbench-shell": workbenchShellBackendPlugin,
};

export function resolveServerPlugin(id: string, context: ServerPluginContext): PluginDefinition | undefined {
    const hostKey = Object.hasOwn(HOST_PLUGINS, id) ? HOST_PLUGINS[id] : undefined;
    return hostKey === undefined ? serverPluginDefinitions[id] : context.hostPlugins[hostKey];
}

export function assembleServerPlugins(context: ServerPluginContext): PluginDefinition[] {
    return pluginsAt("server", context.manifest).map((descriptor) =>
        definitionAt(
            "server",
            descriptor,
            descriptor.locations.includes("server") ? resolveServerPlugin(descriptor.id, context) : undefined,
        ),
    );
}
