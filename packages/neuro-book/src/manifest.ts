/**
 * 产品清单：本应用加载哪些插件，唯一入口。
 *
 * 这里只引用各插件的描述（`plugins/<插件>/plugin.ts`），不引用任何一侧的实现；后端与前端宿主
 * 各自按清单装配本侧入口，清单里写了某个运行位置、宿主却没有对应实现时装配直接失败。
 */

import type {PluginDescriptor} from "@notnotype/nb-runtime/plugins";

import {descriptor as canon} from "./plugins/canon/plugin";
import {descriptor as history} from "./plugins/history/plugin";
import {descriptor as plot} from "./plugins/plot/plugin";
import {descriptor as search} from "./plugins/search/plugin";
import {descriptor as commands} from "./plugins/commands/plugin";
import {descriptor as desktop} from "./plugins/desktop/plugin";
import {descriptor as diagnostics} from "./plugins/diagnostics/plugin";
import {descriptor as editor} from "./plugins/editor/plugin";
import {descriptor as explorer} from "./plugins/explorer/plugin";
import {descriptor as bookExport} from "./plugins/export/plugin";
import {descriptor as network} from "./plugins/network/plugin";
import {descriptor as files} from "./plugins/files/plugin";
import {descriptor as htmlPreview} from "./plugins/html-preview/plugin";
import {descriptor as http} from "./plugins/http/plugin";
import {descriptor as imageViewer} from "./plugins/image-viewer/plugin";
import {descriptor as inlineAi} from "./plugins/inline-ai/plugin";
import {descriptor as markdown} from "./plugins/markdown/plugin";
import {descriptor as plugins} from "./plugins/plugins/plugin";
import {descriptor as projects} from "./plugins/projects/plugin";
import {descriptor as settings} from "./plugins/settings/plugin";
import {descriptor as state} from "./plugins/state/plugin";
import {descriptor as stats} from "./plugins/stats/plugin";
import {descriptor as agent} from "./plugins/agent/plugin";
import {descriptor as roleplay} from "./plugins/roleplay/plugin";
import {descriptor as stickers} from "./plugins/stickers/plugin";
import {descriptor as bots} from "./plugins/bots/plugin";
import {descriptor as models} from "./plugins/models/plugin";
import {descriptor as tasks} from "./plugins/tasks/plugin";
import {descriptor as telemetry} from "./plugins/telemetry/plugin";
import {descriptor as feedback} from "./plugins/feedback/plugin";
import {descriptor as account} from "./plugins/account/plugin";
import {descriptor as bookOpening} from "./plugins/book-opening/plugin";
import {descriptor as onboarding} from "./plugins/onboarding/plugin";
import {descriptor as storage} from "./plugins/storage/plugin";
import {descriptor as themeStudy} from "./plugins/theme-study/plugin";
import {descriptor as web} from "./plugins/web-tools/plugin";
import {descriptor as pageAgent} from "./plugins/page-agent/plugin";
import {descriptor as mcpServer} from "./plugins/mcp-server/plugin";
import {descriptor as radar} from "./plugins/radar/plugin";
import {descriptor as workbench} from "./plugins/workbench/plugin";
import {descriptor as workflow} from "./plugins/workflow/plugin";
import {descriptor as writing} from "./plugins/writing/plugin";

/**
 * 插件描述的类型归内核。浏览器入口随前端构建：窗口按 id 与版本核对后端引导返回的集合，不一致即提示刷新。
 * 各插件与宿主经本模块引用它。
 */
export type {PluginDescriptor};

export const productPlugins: ReadonlyArray<PluginDescriptor> = [diagnostics, http, state, settings, commands, storage, stats, network, models, tasks, agent, stickers, bots, web, pageAgent, mcpServer, radar, plugins, workbench, projects, files, history, explorer, inlineAi, markdown, editor, imageViewer, htmlPreview, canon, plot, search, roleplay, bookExport, themeStudy, desktop, telemetry, feedback, account, onboarding, bookOpening, workflow, writing];

export {definitionAt, pluginsAt, thirdPartyDefinition, thirdPartyDefinitionAt} from "./plugin-platform/shared/definitions";
export type {EntryLoader} from "./plugin-platform/shared/definitions";
