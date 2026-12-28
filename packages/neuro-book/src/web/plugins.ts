/**
 * 浏览器插件装配：产品清单里有浏览器入口的插件，在这里对应一份定义；只有顶层声明式贡献的插件由宿主按描述生成定义。与 `src/server/plugins.ts` 对称：普通插件的
 * 定义是常量，宿主的东西经宿主能力取得；只有诊断是宿主适配器的工厂（docs/adr/0026-plugin-definitions-as-constants.md）。
 * 清单写了浏览器入口而两张表都没有时，窗口以启动失败结束，不静默少装。
 */

import {createBrowserDiagnosticsPlugin} from "@notnotype/nb-host/web";
import type {DiagnosticsConsole} from "@notnotype/nb-host/web";
import type {DiagnosticsStore} from "@notnotype/nb-runtime/diagnostics";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {pluginsAt, productPlugins} from "nbook/manifest";
import {STUDY_ICON_NAMES} from "nbook/plugins/theme-study/plugin";
import type {PluginDescriptor} from "nbook/manifest";
import {commandsPlugin} from "nbook/plugins/commands/shared/plugin";
import {accountBrowserPlugin} from "nbook/plugins/account/web/plugin";
import {bookOpeningBrowserPlugin} from "nbook/plugins/book-opening/web/plugin";
import {onboardingBrowserPlugin} from "nbook/plugins/onboarding/web/plugin";
import {desktopBrowserPlugin} from "nbook/plugins/desktop/web/plugin";
import {editorBrowserPlugin} from "nbook/plugins/editor/web/plugin";
import {htmlPreviewBrowserPlugin} from "nbook/plugins/html-preview/web/plugin";
import {imageViewerBrowserPlugin} from "nbook/plugins/image-viewer/web/plugin";
import {inlineAiBrowserPlugin} from "nbook/plugins/inline-ai/web/plugin";
import {markdownBrowserPlugin} from "nbook/plugins/markdown/web/plugin";
import {modelsBrowserPlugin} from "nbook/plugins/models/web/plugin";
import {webBrowserPlugin} from "nbook/plugins/web-tools/web/plugin";
import {workflowBrowserPlugin} from "nbook/plugins/workflow/web/plugin";
import {writingBrowserPlugin} from "nbook/plugins/writing/web/plugin";
import {pageAgentWebPlugin} from "nbook/plugins/page-agent/web/plugin";
import {tasksBrowserPlugin} from "nbook/plugins/tasks/web/plugin";
import {mcpServerBrowserPlugin} from "nbook/plugins/mcp-server/web/plugin";
import {radarBrowserPlugin} from "nbook/plugins/radar/web/plugin";
import {agentBrowserPlugin} from "nbook/plugins/agent/web/plugin";
import {roleplayBrowserPlugin} from "nbook/plugins/roleplay/web/plugin";
import {stickersBrowserPlugin} from "nbook/plugins/stickers/web/plugin";
import {botsBrowserPlugin} from "nbook/plugins/bots/web/plugin";
import {statsWindowPlugin} from "nbook/plugins/stats/web/plugin";
import {telemetryWindowPlugin} from "nbook/plugins/telemetry/web/plugin";
import {feedbackWindowPlugin} from "nbook/plugins/feedback/web/plugin";
import {explorerBrowserPlugin} from "nbook/plugins/explorer/web/plugin";
import {exportBrowserPlugin} from "nbook/plugins/export/web/plugin";
import {networkBrowserPlugin} from "nbook/plugins/network/web/plugin";
import {filesBrowserPlugin} from "nbook/plugins/files/web/plugin";
import {historyBrowserPlugin} from "nbook/plugins/history/web/plugin";
import {canonBrowserPlugin} from "nbook/plugins/canon/web/plugin";
import {plotBrowserPlugin} from "nbook/plugins/plot/web/plugin";
import {searchBrowserPlugin} from "nbook/plugins/search/web/plugin";
import {pluginsBrowserPlugin} from "nbook/plugins/plugins/web/plugin";
import {projectsBrowserPlugin} from "nbook/plugins/projects/web/plugin";
import {settingsBrowserPlugin} from "nbook/plugins/settings/web/plugin";
import {statePlugin} from "nbook/plugins/state/shared/plugin";
import {storageBrowserPlugin} from "nbook/plugins/storage/web/plugin";
import {workbenchBrowserPlugin} from "nbook/plugins/workbench/web/plugin";

export interface BrowserPluginContext {
    /** 本窗口运行实例的诊断存储。 */
    readonly store: DiagnosticsStore;
    readonly console: DiagnosticsConsole;
}

export type BrowserHostPluginFactory = (context: BrowserPluginContext) => PluginDefinition;

/** 浏览器的宿主适配器只有诊断；表的键收窄到它，普通插件进不了这张表。 */
export type BrowserHostPluginId = "runtime.diagnostics";

export function isBrowserHostPlugin(id: string): id is BrowserHostPluginId {
    return id === "runtime.diagnostics";
}

/** 普通插件：只能放定义常量。 */
export const browserPluginDefinitions: Readonly<Record<string, PluginDefinition>> = {
    "nbook.state": statePlugin,
    "nbook.commands": commandsPlugin,
    "nbook.workbench": workbenchBrowserPlugin,
    "nbook.projects": projectsBrowserPlugin,
    "nbook.settings": settingsBrowserPlugin,
    "nbook.plugins": pluginsBrowserPlugin,
    "nbook.storage": storageBrowserPlugin,
    "nbook.stats": statsWindowPlugin,
    "nbook.files": filesBrowserPlugin,
    "nbook.explorer": explorerBrowserPlugin,
    "nbook.export": exportBrowserPlugin,
    "nbook.inline-ai": inlineAiBrowserPlugin,
    "nbook.markdown": markdownBrowserPlugin,
    "nbook.editor": editorBrowserPlugin,
    "nbook.history": historyBrowserPlugin,
    "nbook.image-viewer": imageViewerBrowserPlugin,
    "nbook.html-preview": htmlPreviewBrowserPlugin,
    "nbook.canon": canonBrowserPlugin,
    "nbook.plot": plotBrowserPlugin,
    "nbook.search": searchBrowserPlugin,
    "nbook.models": modelsBrowserPlugin,
    "nbook.network": networkBrowserPlugin,
    "nbook.web": webBrowserPlugin,
    "nbook.page-agent": pageAgentWebPlugin,
    "nbook.tasks": tasksBrowserPlugin,
    "nbook.workflow": workflowBrowserPlugin,
    "nbook.writing": writingBrowserPlugin,
    "nbook.agent": agentBrowserPlugin,
    "nbook.mcp-server": mcpServerBrowserPlugin,
    "nbook.radar": radarBrowserPlugin,
    "nbook.roleplay": roleplayBrowserPlugin,
    "nbook.stickers": stickersBrowserPlugin,
    "nbook.bots": botsBrowserPlugin,
    "nbook.desktop": desktopBrowserPlugin,
    "nbook.account": accountBrowserPlugin,
    "nbook.onboarding": onboardingBrowserPlugin,
    "nbook.book-opening": bookOpeningBrowserPlugin,
    "nbook.telemetry": telemetryWindowPlugin,
    "nbook.feedback": feedbackWindowPlugin,
};

/** 宿主适配器：诊断的存储在窗口运行实例建立之前就要能记录（ADR 0026 决策第 5 条）。 */
export const browserHostPlugins: Readonly<Record<BrowserHostPluginId, BrowserHostPluginFactory>> = {
    "runtime.diagnostics": (context) => createBrowserDiagnosticsPlugin({store: context.store, console: context.console}),
};

export {builtinPluginCatalogs, type BuiltinCatalogs} from "./builtin-catalogs";

/**
 * 内置插件的静态文件，按插件目录内的相对路径（docs/specs/theme/skins.md）。放在浏览器这边，不放进插件描述：描述三个位置都引，import 图片会被
 * 服务端构建打进产物，URL 也和 Vite 的不一样。
 */
export const builtinPluginAssets: Readonly<Record<string, Readonly<Record<string, string>>>> = {
    "nbook.theme-study": {
        "assets/study-day.webp": new URL("../plugins/theme-study/assets/study-day.webp", import.meta.url).href,
        "assets/study-night.webp": new URL("../plugins/theme-study/assets/study-night.webp", import.meta.url).href,
        "assets/study-day-working.webp": new URL("../plugins/theme-study/assets/study-day-working.webp", import.meta.url).href,
        "assets/study-night-working.webp": new URL("../plugins/theme-study/assets/study-night-working.webp", import.meta.url).href,
        // `new URL` 的路径要是字面量模板，Vite 才会把这些文件打进产物；名单与书房声明的图标集是同一份。
        ...Object.fromEntries(STUDY_ICON_NAMES.map((name) => [`assets/icons/${name}.svg`, new URL(`../plugins/theme-study/assets/icons/${name}.svg`, import.meta.url).href])),
    },
};

/** 本外壳构建进去的浏览器插件：清单中有浏览器运行位置的插件，加上只有顶层声明式贡献的插件（只登记它们的声明）。 */
export const builtinBrowserPlugins: ReadonlyArray<PluginDescriptor> = pluginsAt("browser", productPlugins);
