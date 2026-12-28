/**
 * 内置插件的消息目录（纯文案 JSON，不含任何插件运行时模块）。
 * 拆离自 `plugins.ts`，使 `/lab?embed=1` 裸舞台仅加载轻量文本目录而不拖入全应用 30+ 插件依赖树。
 */

import type {Catalog} from "@notnotype/nb-ui/text";

import {accountCatalogs} from "nbook/plugins/account/web/text";
import {agentCatalogs} from "nbook/plugins/agent/web/text";
import {bookOpeningCatalogs} from "nbook/plugins/book-opening/web/text";
import {botsCatalogs} from "nbook/plugins/bots/web/text";
import {canonCatalogs} from "nbook/plugins/canon/web/text";
import {desktopCatalogs} from "nbook/plugins/desktop/web/text";
import {editorCatalogs} from "nbook/plugins/editor/web/text";
import {explorerCatalogs} from "nbook/plugins/explorer/web/text";
import {exportCatalogs} from "nbook/plugins/export/web/text";
import {feedbackCatalogs} from "nbook/plugins/feedback/web/text";
import {filesCatalogs} from "nbook/plugins/files/web/text";
import {historyCatalogs} from "nbook/plugins/history/web/text";
import {htmlPreviewCatalogs} from "nbook/plugins/html-preview/web/text";
import {imageViewerCatalogs} from "nbook/plugins/image-viewer/web/text";
import {markdownCatalogs} from "nbook/plugins/markdown/web/text";
import {mcpServerCatalogs} from "nbook/plugins/mcp-server/web/text";
import {modelsCatalogs} from "nbook/plugins/models/web/text";
import {networkCatalogs} from "nbook/plugins/network/web/text";
import {onboardingCatalogs} from "nbook/plugins/onboarding/web/text";
import {plotCatalogs} from "nbook/plugins/plot/web/text";
import {pluginsCatalogs} from "nbook/plugins/plugins/web/text";
import {projectsCatalogs} from "nbook/plugins/projects/web/text";
import {radarCatalogs} from "nbook/plugins/radar/web/text";
import {roleplayCatalogs} from "nbook/plugins/roleplay/web/text";
import {searchCatalogs} from "nbook/plugins/search/web/text";
import {settingsCatalogs} from "nbook/plugins/settings/web/text";
import {statsCatalogs} from "nbook/plugins/stats/web/text";
import {stickersCatalogs} from "nbook/plugins/stickers/web/text";
import {tasksCatalogs} from "nbook/plugins/tasks/web/text";
import {telemetryCatalogs} from "nbook/plugins/telemetry/web/text";
import {webCatalogs} from "nbook/plugins/web-tools/web/text";
import {workbenchCatalogs} from "nbook/plugins/workbench/web/text";
import {workflowCatalogs} from "nbook/plugins/workflow/web/text";
import {writingCatalogs} from "nbook/plugins/writing/web/text";

/** 一个内置插件随前端构建的消息目录：各语言的目录与源语言（docs/specs/ui/i18n.md）。 */
export interface BuiltinCatalogs {
    readonly source: string;
    readonly catalogs: Readonly<Record<string, Catalog>>;
}

/**
 * 内置插件的消息目录，按插件 id：插件在自己的目录模块里静态导入 `locales/<语言>.json`，在这里登一项，随前端构建进包；窗口在
 * 挂载界面前把它们登记进翻译引擎，命名空间是插件 id。只有后端入口的内置插件也登在这里：它们的失败码同样在窗口里显示。第三方
 * 插件的目录不在构建里，经引导的目录索引与目录端点取（docs/specs/runtime/browser-host.md 输出 2）。
 */
export const builtinPluginCatalogs: Readonly<Record<string, BuiltinCatalogs>> = {
    "nbook.agent": agentCatalogs,
    "nbook.mcp-server": mcpServerCatalogs,
    "nbook.radar": radarCatalogs,
    "nbook.bots": botsCatalogs,
    "nbook.canon": canonCatalogs,
    "nbook.plot": plotCatalogs,
    "nbook.search": searchCatalogs,
    "nbook.desktop": desktopCatalogs,
    "nbook.account": accountCatalogs,
    "nbook.onboarding": onboardingCatalogs,
    "nbook.book-opening": bookOpeningCatalogs,
    "nbook.editor": editorCatalogs,
    "nbook.explorer": explorerCatalogs,
    "nbook.export": exportCatalogs,
    "nbook.files": filesCatalogs,
    "nbook.html-preview": htmlPreviewCatalogs,
    "nbook.image-viewer": imageViewerCatalogs,
    "nbook.markdown": markdownCatalogs,
    "nbook.models": modelsCatalogs,
    "nbook.network": networkCatalogs,
    "nbook.web": webCatalogs,
    "nbook.tasks": tasksCatalogs,
    "nbook.workflow": workflowCatalogs,
    "nbook.writing": writingCatalogs,
    "nbook.plugins": pluginsCatalogs,
    "nbook.projects": projectsCatalogs,
    "nbook.settings": settingsCatalogs,
    "nbook.stats": statsCatalogs,
    "nbook.roleplay": roleplayCatalogs,
    "nbook.stickers": stickersCatalogs,
    "nbook.telemetry": telemetryCatalogs,
    "nbook.feedback": feedbackCatalogs,
    "nbook.history": historyCatalogs,
    "nbook.workbench": workbenchCatalogs,
};
