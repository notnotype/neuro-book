/**
 * ExternalUsagePage 与设置窗口「外部 Agent」三栏常驻目录（同名 .md）：
 * - 真实渲染 Codex 双环仪盘与 Antigravity 多模型组进度条（不硬编码固定圆环），以及按量计费、拉取失败、已停用与备用可换模型；
 * - 嵌入完整 SettingsWindow 时，左栏 5 个平级子页零钻入常驻切换，页头与「服务商与模型」对称双向互跳。
 */

import {NB_AGENT_UI_CATALOGS} from "@notnotype/nb-agent-ui/locales";
import {flushPromises, mount} from "@vue/test-utils";
import {defineComponent, h} from "vue";
import {afterEach, describe, expect, it} from "vitest";

import {DESKTOP_PLUGIN, desktopSettings} from "nbook/plugins/desktop/shared/contracts";
import {desktopCatalogs} from "nbook/plugins/desktop/web/text";
import {LOCAL_SERVICE_SECTION} from "nbook/plugins/mcp-server/shared/contracts";
import {mcpServerText} from "nbook/plugins/mcp-server/shared/text";
import LocalServicePage from "nbook/plugins/mcp-server/web/components/LocalServicePage.vue";
import McpServerPage from "nbook/plugins/mcp-server/web/components/McpServerPage.vue";
import {MCP_SERVER_SECTION} from "nbook/plugins/mcp-server/web/plugin";
import {mcpServerCatalogs} from "nbook/plugins/mcp-server/web/text";
import {PROVIDERS_SECTION} from "nbook/plugins/models/shared/contracts";
import {modelsCatalogs} from "nbook/plugins/models/web/text";
import SettingsWindow from "nbook/plugins/settings/web/components/SettingsWindow.vue";
import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import {createSettingsPageScene} from "nbook/plugins/settings/web/lab/page-scene";
import {createSettingsHost} from "nbook/plugins/settings/web/lab/settings-host";
import {settingsCatalogs} from "nbook/plugins/settings/web/text";
import type {SettingDefinition} from "nbook/shared/settings";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";
import {provideHostText} from "nbook/web/host/host-text";

import {
    agentSettings,
    ANTIGRAVITY_SECTION,
    ANTIGRAVITY_SECTION_DECLARATION,
    CODEX_SECTION,
    CODEX_SECTION_DECLARATION,
    EXTERNAL_SECTION,
    EXTERNAL_SECTION_DECLARATION,
    EXTERNAL_USAGE_SECTION,
    EXTERNAL_USAGE_SECTION_DECLARATION,
} from "../../shared/settings";
import {createCodexStatus} from "../codex-status";
import {codexOverviewSample} from "../lab/codex-samples";
import type {CodexSample} from "../lab/codex-samples";
import {agentCatalogs} from "../text";
import CodexPage from "./CodexPage.vue";
import ExternalAccessPage from "./ExternalAccessPage.vue";
import ExternalUsagePage from "./ExternalUsagePage.vue";

const NOW = Date.UTC(2026, 11, 24, 6, 30);
const formatTime = (at: number): string => `@${String(at)}`;
const port = testTextPort("zh-CN", {
    "nbook.agent": agentCatalogs,
    "nbook.settings": settingsCatalogs,
    "nb-agent-ui": {source: "zh-CN", catalogs: NB_AGENT_UI_CATALOGS},
});

const cleanup: Array<() => void> = [];
afterEach(() => {
    for (const dispose of cleanup.splice(0)) dispose();
    document.body.innerHTML = "";
});

function makeStatus(runtime: "codex" | "antigravity", sample: CodexSample, calls: string[]) {
    return createCodexStatus({
        prepare: async () => ({ok: false, code: "agent-stopping"}) as never,
        overview: async () => {
            calls.push(runtime);
            return {ok: true, value: codexOverviewSample(sample)} as never;
        },
    }, () => undefined, runtime);
}

describe("ExternalUsagePage", () => {
    it("兼容 Codex 双时间窗圆环与 Antigravity 双模型组进度条；刷新只查已启用的程序；支持备用换用模型回调", async () => {
        const calls: string[] = [];
        let picked = 0;
        const codex = makeStatus("codex", "ready", calls);
        const antigravity = makeStatus("antigravity", "antigravity-ready", calls);
        const scene = createSettingsPageScene({
            plugin: "nbook.agent",
            settings: Object.values(agentSettings.settings) as unknown as ReadonlyArray<SettingDefinition<unknown>>,
            strict: true,
        });
        const wrapper = mount(ExternalUsagePage, {
            props: {
                context: scene.context,
                settings: scene.settings,
                codex,
                antigravity,
                formatTime,
                now: () => NOW,
                standbyCandidates: [
                    {
                        key: "deepseek/r1",
                        iconId: "deepseek",
                        name: "DeepSeek R1",
                        originText: "DeepSeek · 自己接的服务商",
                        actionLabel: "去设为默认",
                        onPick: () => {
                            picked += 1;
                        },
                    },
                ],
            },
            global: {provide: provideText(port)},
            attachTo: document.body,
        });
        cleanup.push(() => {
            wrapper.unmount();
            scene.host.dispose();
        });
        await flushPromises();

        expect(calls.sort()).toEqual(["antigravity", "codex"]);
        expect(wrapper.get("[data-external-usage-verdict]").text()).toContain("86%");

        // Codex 单组双时间窗渲染仪盘（2 个窗口），Antigravity 双模型组渲染分组进度条（2 组共 4 个窗口）
        const codexCard = wrapper.get('[data-external-usage-card="codex"]');
        expect(codexCard.findAll("[data-external-usage-window]")).toHaveLength(2);
        const agyCard = wrapper.get('[data-external-usage-card="antigravity"]');
        expect(agyCard.findAll("[data-external-usage-group]")).toHaveLength(2);
        expect(agyCard.findAll("[data-external-usage-window]")).toHaveLength(4);
        expect(agyCard.text()).toContain("Gemini Models");
        expect(agyCard.text()).toContain("Claude and GPT models");

        // 停用 Antigravity 后点刷新：只拉取已启用的 Codex，不打扰已停用程序
        calls.length = 0;
        await scene.settings.update(agentSettings.settings.antigravityEnabled, false);
        await flushPromises();
        expect(agyCard.get("[data-external-card-status]").text()).toContain("已停用");
        await wrapper.get("[data-external-usage-refresh]").trigger("click");
        await flushPromises();
        expect(calls).toEqual(["codex"]);

        // 底部备用模型可点击承接
        await wrapper.get("[data-external-standby-row] button").trigger("click");
        expect(picked).toBe(1);
    });

    it("100% 满额、API 密钥按量计费与额度拉取失败各有明确呈现，不画假圆环", async () => {
        const calls: string[] = [];
        const codex = makeStatus("codex", "full", calls);
        const antigravity = makeStatus("antigravity", "api-key", calls);
        const scene = createSettingsPageScene({
            plugin: "nbook.agent",
            settings: Object.values(agentSettings.settings) as unknown as ReadonlyArray<SettingDefinition<unknown>>,
            strict: true,
        });
        const wrapper = mount(ExternalUsagePage, {
            props: {context: scene.context, settings: scene.settings, codex, antigravity, formatTime, now: () => NOW},
            global: {provide: provideText(port)},
            attachTo: document.body,
        });
        cleanup.push(() => {
            wrapper.unmount();
            scene.host.dispose();
        });
        await flushPromises();

        expect(wrapper.get("[data-external-usage-verdict]").text()).toContain("已用完");
        const agyCard = wrapper.get('[data-external-usage-card="antigravity"]');
        expect(agyCard.get("[data-external-card-status]").text()).toContain("按量计费");
        expect(agyCard.findAll("[data-external-usage-window]")).toHaveLength(0);
        expect(agyCard.get("[data-external-card-note]").text()).toContain("API 密钥按用量计费");
    });

    it("嵌入完整 SettingsWindow：左栏常驻切换 5 个子页零钻入，并与「服务商与模型」双向对称互跳", async () => {
        const calls: string[] = [];
        const codex = makeStatus("codex", "ready", calls);
        const antigravity = makeStatus("antigravity", "antigravity-ready", calls);

        const host = createSettingsHost({
            catalogs: [
                {plugin: "nbook.agent", catalogs: agentCatalogs.catalogs, source: agentCatalogs.source},
                {plugin: "nbook.mcp-server", catalogs: mcpServerCatalogs.catalogs, source: mcpServerCatalogs.source},
                {plugin: DESKTOP_PLUGIN, catalogs: desktopCatalogs.catalogs, source: desktopCatalogs.source},
                {plugin: "nbook.models", catalogs: modelsCatalogs.catalogs, source: modelsCatalogs.source},
                {plugin: "nb-agent-ui", catalogs: NB_AGENT_UI_CATALOGS, source: "zh-CN"},
            ],
            settings: [
                ...(Object.values(agentSettings.settings) as ReadonlyArray<SettingDefinition<unknown>>).map((definition) => ({plugin: "nbook.agent", definition})),
                ...(Object.values(desktopSettings) as ReadonlyArray<SettingDefinition<unknown>>).map((definition) => ({plugin: DESKTOP_PLUGIN, definition})),
            ],
            sections: [
                {
                    id: PROVIDERS_SECTION,
                    plugin: "nbook.models",
                    kind: "page",
                    declaration: {title: {"zh-CN": "服务商与模型", "en-US": "Providers & Models"}, icon: "i-lucide-cpu", category: "ai", place: "models", order: 10, layout: "column", layers: ["user"], ownHeadings: true},
                },
                {id: EXTERNAL_USAGE_SECTION, plugin: "nbook.agent", kind: "page", declaration: EXTERNAL_USAGE_SECTION_DECLARATION},
                {id: EXTERNAL_SECTION, plugin: "nbook.agent", kind: "page", declaration: EXTERNAL_SECTION_DECLARATION},
                {
                    id: LOCAL_SERVICE_SECTION,
                    plugin: "nbook.mcp-server",
                    kind: "page",
                    declaration: {title: mcpServerText("localService.pageTitle"), icon: "i-lucide-server", category: "ai", place: "external", order: 2, layout: "column", layers: ["user"], ownHeadings: true},
                },
                {id: CODEX_SECTION, plugin: "nbook.agent", kind: "page", declaration: CODEX_SECTION_DECLARATION},
                {id: ANTIGRAVITY_SECTION, plugin: "nbook.agent", kind: "page", declaration: ANTIGRAVITY_SECTION_DECLARATION},
                {
                    id: MCP_SERVER_SECTION,
                    plugin: "nbook.mcp-server",
                    kind: "page",
                    declaration: {title: mcpServerText("settingsPages.nbook.mcp-server.title"), icon: "i-lucide-plug", category: "ai", place: "external", order: 20, layout: "column", layers: ["user"], ownHeadings: true},
                },
            ],
            notify: () => undefined,
            report: () => undefined,
        });
        const agentSvc = host.service("nbook.agent");
        host.publish(PROVIDERS_SECTION, async () => defineComponent({name: "StubModels", setup: () => () => h("div", {"data-stub-models": ""}, "models-stub")}));
        host.publish(EXTERNAL_USAGE_SECTION, async () => defineComponent({
            name: "WrapUsage",
            props: {context: {type: Object as () => SettingsPageContext, required: true}},
            setup: (p) => () => h(ExternalUsagePage, {context: p.context, settings: agentSvc, codex, antigravity, formatTime, now: () => NOW}),
        }));
        host.publish(EXTERNAL_SECTION, async () => defineComponent({
            name: "WrapAccess",
            props: {context: {type: Object as () => SettingsPageContext, required: true}},
            setup: (p) => () => h(ExternalAccessPage, {context: p.context, settings: agentSvc}),
        }));
        host.publish(LOCAL_SERVICE_SECTION, async () => defineComponent({
            name: "WrapService",
            setup: () => () => h(LocalServicePage, {overview: null, now: NOW, desktop: {inDesktop: false, serverOwned: null}}),
        }));
        host.publish(MCP_SERVER_SECTION, async () => defineComponent({
            name: "WrapMcp",
            setup: () => () => h(McpServerPage, {enabled: true, origin: "http://127.0.0.1:4217", current: null, loadProjects: async () => [], copy: async () => true}),
        }));
        host.publish(CODEX_SECTION, async () => defineComponent({
            name: "WrapCodex",
            props: {context: {type: Object as () => SettingsPageContext, required: true}},
            setup: (p) => () => h(CodexPage, {context: p.context, settings: agentSvc, codex, runtime: "codex", formatTime}),
        }));
        host.publish(ANTIGRAVITY_SECTION, async () => defineComponent({
            name: "WrapAgy",
            props: {context: {type: Object as () => SettingsPageContext, required: true}},
            setup: (p) => () => h(CodexPage, {context: p.context, settings: agentSvc, codex: antigravity, runtime: "antigravity", formatTime}),
        }));

        host.window.openWindow({section: EXTERNAL_USAGE_SECTION, layer: "user"});
        const wrapper = mount(defineComponent({
            setup() {
                provideHostText(host.text);
                return () => h(SettingsWindow, {window: host.window});
            },
        }), {attachTo: document.body});
        cleanup.push(() => {
            wrapper.unmount();
            host.dispose();
        });
        await flushPromises();

        // 页头显示职责副标题与「服务商与模型 ↗」，且不钻入第二层（无返回按钮）
        expect(document.querySelector("[data-settings-heading-subtitle]")?.textContent).toContain("不反代、不读凭据");
        expect(document.querySelector("[data-settings-back]")).toBeNull();

        // 左栏常驻依次切换 5 个子页，左栏始终存在
        for (const tab of ["access", "mcp", "codex", "antigravity", "usage"] as const) {
            document.querySelector<HTMLButtonElement>(`[data-external-nav="${tab}"]`)!.click();
            await flushPromises();
            expect(document.querySelector("[data-external-rail]")).not.toBeNull();
            expect(document.querySelector("[data-settings-back]")).toBeNull();
        }
        // 在读写作品子页同时合入 ExternalAccessPage 与默认收起的 LocalServicePage
        document.querySelector<HTMLButtonElement>('[data-external-nav="access"]')!.click();
        await flushPromises();
        expect(document.querySelector(`[data-settings-row="${agentSettings.settings.externalCalls.key}"]`)).not.toBeNull();
        expect(document.querySelector("[data-local-service-page]")).not.toBeNull();

        // 点右上角「服务商与模型 ↗」跳到服务商页，再点对称的「外部 Agent ↗」跳回
        document.querySelector<HTMLButtonElement>("[data-settings-heading-jump]")!.click();
        await flushPromises();
        expect(document.querySelector("[data-stub-models]")).not.toBeNull();
        expect(document.querySelector("[data-settings-heading-jump]")?.textContent).toContain("外部 Agent");

        document.querySelector<HTMLButtonElement>("[data-settings-heading-jump]")!.click();
        await flushPromises();
        expect(document.querySelector("[data-external-rail]")).not.toBeNull();
    });
});
