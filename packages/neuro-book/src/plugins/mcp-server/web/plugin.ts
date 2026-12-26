/**
 * `nbook.mcp-server` 的浏览器入口：设置窗口“外部 Agent”页里怎么接进来的那一段（docs/specs/agent/mcp-server.md 输出 12），排在
 * `nbook.agent` 的两项设置下面。窗口第一次显示这页时才激活。用渲染函数包页面：插件的合同测试在 bun test 里导入插件，bun 不能
 * 加载 `.vue`。
 */

import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {agentSettings} from "nbook/plugins/agent/shared/contracts";
import {projectsRemoteContract} from "nbook/plugins/projects/shared/contracts";
import {SETTINGS_PAGES_POINT, settingsKey, settingsPageEvent} from "nbook/plugins/settings/shared/contracts";
import type {WrittenSettingsPageDeclaration} from "nbook/plugins/settings/shared/sections";
import {windowNavigationKey} from "nbook/shared/host";
import {windowProjectKey} from "nbook/shared/projects";
import {settingsPage} from "nbook/ui/settings/settings-page";

import {descriptor} from "../plugin";
import {mcpServerText} from "../shared/text";

export const MCP_SERVER_SECTION = "nbook.mcp-server";

const PAGE: WrittenSettingsPageDeclaration = {
    title: mcpServerText("settingsPages.nbook.mcp-server.title"),
    description: mcpServerText("settingsPages.nbook.mcp-server.description"),
    icon: "i-lucide-plug",
    category: "ai",
    place: "external",
    order: 20,
    layout: "column",
    layers: ["user"],
    ownHeadings: true,
    keywords: [mcpServerText("keywords.codex"), mcpServerText("keywords.antigravity"), mcpServerText("keywords.claudeCode"), mcpServerText("keywords.connect"), mcpServerText("keywords.mcp")],
};

/** 这个文件也在后端的类型检查范围里，没有 DOM 类型：剪贴板从 `globalThis` 取。 */
async function copyText(text: string): Promise<boolean> {
    const {navigator} = globalThis as {readonly navigator?: {readonly clipboard?: {writeText(text: string): Promise<void>}}};
    if (navigator?.clipboard === undefined) return false;
    return navigator.clipboard.writeText(text).then(() => true, () => false);
}

export const mcpServerBrowserPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "browser",
        location: "browser",
        dependencies: [{key: settingsKey}, {key: windowProjectKey}, {key: windowNavigationKey}],
        activationEvents: [settingsPageEvent(MCP_SERVER_SECTION)],
        contributions: [{capability: SETTINGS_PAGES_POINT, id: MCP_SERVER_SECTION, declaration: PAGE}],
        activate: (context) => {
            const settings = context.services.require(settingsKey);
            const navigation = context.services.require(windowNavigationKey);
            const {project} = context.services.require(windowProjectKey);
            const projects = context.remote.use(projectsRemoteContract);
            return {contributions: {[SETTINGS_PAGES_POINT]: {
                [MCP_SERVER_SECTION]: settingsPage(async () => (await import("./components/McpServerPage.vue")).default, () => ({
                    enabled: settings.get(agentSettings.settings.externalCalls),
                    origin: new URL(navigation.currentUrl()).origin,
                    current: project === null ? null : {id: project.id, title: project.title},
                    loadProjects: async () => {
                        const result = await projects.shelf({});
                        return result.ok ? result.value.map(({id, name, title}) => ({id, title: title ?? name})) : null;
                    },
                    copy: copyText,
                })),
            }}};
        },
    })],
};
