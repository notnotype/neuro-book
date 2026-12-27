/**
 * 后端插件装配（docs/adr/0026-plugin-definitions-as-constants.md）：清单里每个有后端入口的插件，在这里对应一份
 * 定义。普通插件的定义是常量，宿主的东西经宿主能力取得；两个宿主插件（诊断、HTTP）由 nb-host 的 `startHostServer`
 * 建好、经上下文交来，这里只按 id 放进表里（它核对入口没有被换掉）。
 */

import type {HostPluginContext} from "@notnotype/nb-host/server";
import type {DiagnosticsStore} from "@notnotype/nb-runtime/diagnostics";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";

import type {InstalledPlugin} from "nbook/plugin-platform/backend/installed";
import {serverHostModules} from "nbook/backend/plugin-host-modules";
import {thirdPartyDefinitionsAt} from "nbook/plugin-platform/backend/loader";
import {NEUROBOOK_PROFILE} from "nbook/plugin-platform-profile";
import {definitionAt, pluginsAt} from "nbook/manifest";
import type {PluginDescriptor} from "nbook/manifest";
import {commandsPlugin} from "nbook/plugins/commands/shared/plugin";
import {exportBackendPlugin} from "nbook/plugins/export/backend/plugin";
import {filesBackendPlugin} from "nbook/plugins/files/backend/plugin";
import {pluginsBackendPlugin} from "nbook/plugins/plugins/backend/plugin";
import {projectsBackendPlugin} from "nbook/plugins/projects/backend/plugin";
import {settingsBackendPlugin} from "nbook/plugins/settings/backend/plugin";
import {statePlugin} from "nbook/plugins/state/shared/plugin";
import {statsBackendPlugin} from "nbook/plugins/stats/backend/plugin";
import {telemetryBackendPlugin} from "nbook/plugins/telemetry/backend/plugin";
import {PRODUCTION_INGEST_ORIGIN, RELEASE_BUILD} from "nbook/plugins/telemetry/backend/build";
import {accountBackendPlugin} from "nbook/plugins/account/backend/plugin";
import {bookOpeningBackendPlugin} from "nbook/plugins/book-opening/backend/plugin";
import {onboardingBackendPlugin} from "nbook/plugins/onboarding/backend/plugin";
import {createFeedbackBackendPlugin} from "nbook/plugins/feedback/backend/plugin";
import {systemRandom} from "nbook/plugins/feedback/backend/sender";
import {modelsBackendPlugin} from "nbook/plugins/models/backend/plugin";
import {inlineAiBackendPlugin} from "nbook/plugins/inline-ai/backend/plugin";
import {networkBackendPlugin} from "nbook/plugins/network/backend/plugin";
import {tasksBackendPlugin} from "nbook/plugins/tasks/backend/plugin";
import {canonServerPlugin} from "nbook/plugins/canon/backend/agent-tools";
import {plotServerPlugin} from "nbook/plugins/plot/backend/server";
import {agentBackendPlugin} from "nbook/plugins/agent/backend/plugin";
import {roleplayBackendPlugin} from "nbook/plugins/roleplay/backend/plugin";
import {stickersBackendPlugin} from "nbook/plugins/stickers/backend/plugin";
import {botsBackendPlugin} from "nbook/plugins/bots/backend/plugin";
import {storageBackendPlugin} from "nbook/plugins/storage/backend/plugin";
import {webBackendPlugin} from "nbook/plugins/web-tools/backend/plugin";
import {pageAgentBackendPlugin} from "nbook/plugins/page-agent/backend/plugin";
import {mcpServerBackendPlugin} from "nbook/plugins/mcp-server/backend/plugin";
import {radarBackendPlugin} from "nbook/plugins/radar/backend/plugin";
import {workflowBackendPlugin} from "nbook/plugins/workflow/backend/plugin";
import {writingBackendPlugin} from "nbook/plugins/writing/backend/plugin";
import type {BrowserBootstrap} from "nbook/shared/browser-bootstrap";

import type {ServerConfig} from "./config";

export interface ServerPluginContext {
    /** 启动参数，端口是顺延之后的实际端口。 */
    readonly config: ServerConfig;
    /** 本进程加载的内置插件：产品清单，开发入口另加开发清单。 */
    readonly manifest: ReadonlyArray<PluginDescriptor>;
    /**
     * 本次启动登记的第三方插件的安装信息（清单、安装目录、内容摘要；docs/specs/runtime/plugin-install.md）：插件装配、浏览器
     * 引导与插件文件端点用。安全模式下为空。
     */
    readonly installed: ReadonlyArray<InstalledPlugin>;
    readonly store: DiagnosticsStore;
    /** 内核 RPC 端口（已在监听）。 */
    readonly rpc: BrowserBootstrap["rpc"];
    /** 宿主建好的两个宿主插件。 */
    readonly hostPlugins: HostPluginContext["hostPlugins"];
}

/** HTTP 插件的 id，与清单里它的描述（`plugins/http/plugin.ts`）一致；交给宿主建插件。 */
export const HTTP_PLUGIN_ID = "nbook.http";
/** 两个宿主插件的 id：诊断由内核定，HTTP 由应用定。 */
const HOST_PLUGINS: Readonly<Record<string, keyof HostPluginContext["hostPlugins"]>> = {"runtime.diagnostics": "diagnostics", [HTTP_PLUGIN_ID]: "http"};

/**
 * 问卷的产品定义。发行标记与收件地址与遥测是同一份（`telemetry/backend/build.ts`，发布流程按那个文件读地址）；插件之间的运行时导入
 * 只能指向对方的 `shared/contracts.ts`，所以在装配处把它们交给问卷。
 */
const feedbackBackendPlugin: PluginDefinition = createFeedbackBackendPlugin({release: RELEASE_BUILD, origin: PRODUCTION_INGEST_ORIGIN, random: systemRandom});

/** 普通插件：只能放定义常量。 */
export const serverPluginDefinitions: Readonly<Record<string, PluginDefinition>> = {
    "nbook.state": statePlugin,
    "nbook.commands": commandsPlugin,
    "nbook.projects": projectsBackendPlugin,
    "nbook.settings": settingsBackendPlugin,
    "nbook.plugins": pluginsBackendPlugin,
    "nbook.storage": storageBackendPlugin,
    "nbook.stats": statsBackendPlugin,
    "nbook.telemetry": telemetryBackendPlugin,
    "nbook.feedback": feedbackBackendPlugin,
    "nbook.account": accountBackendPlugin,
    "nbook.onboarding": onboardingBackendPlugin,
    "nbook.book-opening": bookOpeningBackendPlugin,
    "nbook.network": networkBackendPlugin,
    "nbook.models": modelsBackendPlugin,
    "nbook.inline-ai": inlineAiBackendPlugin,
    "nbook.tasks": tasksBackendPlugin,
    "nbook.canon": canonServerPlugin,
    "nbook.plot": plotServerPlugin,
    "nbook.roleplay": roleplayBackendPlugin,
    "nbook.agent": agentBackendPlugin,
    "nbook.stickers": stickersBackendPlugin,
    "nbook.bots": botsBackendPlugin,
    "nbook.web": webBackendPlugin,
    "nbook.page-agent": pageAgentBackendPlugin,
    "nbook.mcp-server": mcpServerBackendPlugin,
    "nbook.radar": radarBackendPlugin,
    "nbook.files": filesBackendPlugin,
    "nbook.export": exportBackendPlugin,
    "nbook.workflow": workflowBackendPlugin,
    "nbook.writing": writingBackendPlugin,
};

/** 清单里一个有后端入口的插件对应的定义（还没并上描述的顶层贡献）；两张表都没有时为 undefined。 */
export function serverPlugin(id: string, context: ServerPluginContext): PluginDefinition | undefined {
    const host = Object.hasOwn(HOST_PLUGINS, id) ? HOST_PLUGINS[id] : undefined;
    return host === undefined ? serverPluginDefinitions[id] : context.hostPlugins[host];
}

/**
 * 按清单装配服务端实例的插件：内置插件有后端入口的，加上只有顶层声明式贡献的；有后端入口而两张表都没有时直接失败。
 * 第三方插件按清单登记，入口激活时装载代码（`thirdPartyDefinitionsAt`）。
 */
export function manifestServerPlugins(context: ServerPluginContext): PluginDefinition[] {
    const builtin = pluginsAt("server", context.manifest).map((plugin) => definitionAt("server", plugin, plugin.locations.includes("server") ? serverPlugin(plugin.id, context) : undefined));
    return [...builtin, ...thirdPartyDefinitionsAt("server", context.installed, builtin, (input) => void context.store.record(input), {profile: NEUROBOOK_PROFILE, hostModules: serverHostModules})];
}
