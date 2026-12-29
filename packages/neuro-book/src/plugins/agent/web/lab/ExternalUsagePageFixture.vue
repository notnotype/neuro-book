<script setup lang="ts">
/**
 * `ExternalUsagePage` 的全窗口上下文 Lab 夹具：
 * 按 `house-style.md`“整体大组件优先与量外框”原则，直接挂载完整 `SettingsWindow`，真实注册「外部 Agent」5 个平级子分区
 * （用量 / 读写作品 + 本地服务 / 接入配置 / Codex / Antigravity）与对称的「服务商与模型」占位跳转，左栏常驻切换、顶栏双向互跳与
 * 740px/600px/390px 窄屏折成顶栏下拉全部走真实窗口代码路径。
 */
import {NB_AGENT_UI_CATALOGS} from "@notnotype/nb-agent-ui/locales";
import {defineComponent, h, onBeforeUnmount, ref} from "vue";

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
} from "nbook/plugins/agent/shared/settings";
import {createCodexStatus} from "nbook/plugins/agent/web/codex-status";
import CodexPage from "nbook/plugins/agent/web/components/CodexPage.vue";
import ExternalAccessPage from "nbook/plugins/agent/web/components/ExternalAccessPage.vue";
import ExternalUsagePage from "nbook/plugins/agent/web/components/ExternalUsagePage.vue";
import type {StandbyCandidate} from "nbook/plugins/agent/web/components/ExternalUsagePage.vue";
import {createModelPicks} from "nbook/plugins/agent/web/model-picks";
import {agentCatalogs} from "nbook/plugins/agent/web/text";
import {DESKTOP_PLUGIN, desktopSettings as desktopDefs} from "nbook/plugins/desktop/shared/contracts";
import {desktopCatalogs} from "nbook/plugins/desktop/web/text";
import {type LabFixtureProps, useLabEventSink} from "nbook/plugins/lab/web/scene-kit";
import {LOCAL_SERVICE_SECTION} from "nbook/plugins/mcp-server/shared/contracts";
import type {CurrentLocalService, OtherLocalInstance} from "nbook/plugins/mcp-server/shared/contracts";
import {mcpServerText} from "nbook/plugins/mcp-server/shared/text";
import LocalServicePage from "nbook/plugins/mcp-server/web/components/LocalServicePage.vue";
import McpServerPage from "nbook/plugins/mcp-server/web/components/McpServerPage.vue";
import {MCP_SERVER_SECTION} from "nbook/plugins/mcp-server/web/plugin";
import {mcpServerCatalogs} from "nbook/plugins/mcp-server/web/text";
import {PROVIDERS_SECTION} from "nbook/plugins/models/shared/contracts";
import {modelsCatalogs} from "nbook/plugins/models/web/text";
import {APPEARANCE_SECTION, APPEARANCE_SECTION_DECLARATION, localeSetting} from "nbook/plugins/settings/shared/contracts";
import SettingsWindow from "nbook/plugins/settings/web/components/SettingsWindow.vue";
import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import {createSettingsHost} from "nbook/plugins/settings/web/lab/settings-host";
import {appearanceSetting} from "nbook/plugins/workbench/shared/contracts";
import type {SettingDefinition} from "nbook/shared/settings";
import {provideHostText} from "nbook/web/host/host-text";

import {codexOverviewSample, sampleMoment} from "./codex-samples";
import type {CodexSample} from "./codex-samples";

const props = defineProps<LabFixtureProps>();
const record = useLabEventSink();

const locale = /(?:^|-)english$/u.test(props.scene) ? "en-US" : "zh-CN";
const NOW = Date.UTC(2026, 11, 24, 6, 30);

const SAMPLE_RULES = [
    {action: "allow" as const, tool: "nbook.agent.edit-replace", when: {type: "path" as const, access: "write" as const, glob: "chapters/**"}},
    {action: "allow" as const, tool: "canon_write"},
    {action: "deny" as const, tool: "nbook.agent.shell", when: {type: "command" as const, pattern: "rm -rf *"}},
];

interface SceneConfig {
    readonly section: string;
    readonly codexSample: CodexSample;
    readonly antigravitySample: CodexSample;
    readonly externalCalls?: boolean;
    readonly serviceExpanded?: boolean;
    readonly multiInstance?: boolean;
}

const SCENE_CONFIGS: Readonly<Record<string, SceneConfig>> = {
    "usage-ready": {section: EXTERNAL_USAGE_SECTION, codexSample: "ready", antigravitySample: "antigravity-ready"},
    "usage-exhausted": {section: EXTERNAL_USAGE_SECTION, codexSample: "full", antigravitySample: "antigravity-ready"},
    "usage-payg-failed": {section: EXTERNAL_USAGE_SECTION, codexSample: "api-key", antigravitySample: "antigravity-usage-failed"},
    "access-desktop": {section: EXTERNAL_SECTION, codexSample: "ready", antigravitySample: "antigravity-ready"},
    "access-service-expanded": {section: EXTERNAL_SECTION, codexSample: "ready", antigravitySample: "antigravity-ready", serviceExpanded: true, multiInstance: true},
    "mcp-enabled": {section: MCP_SERVER_SECTION, codexSample: "ready", antigravitySample: "antigravity-ready"},
    "mcp-disabled": {section: MCP_SERVER_SECTION, codexSample: "ready", antigravitySample: "antigravity-ready", externalCalls: false},
    "codex-ready": {section: CODEX_SECTION, codexSample: "ready", antigravitySample: "antigravity-ready"},
    "codex-not-installed": {section: CODEX_SECTION, codexSample: "not-installed", antigravitySample: "antigravity-ready"},
    "antigravity-ready": {section: ANTIGRAVITY_SECTION, codexSample: "ready", antigravitySample: "antigravity-ready"},
    "antigravity-logged-out": {section: ANTIGRAVITY_SECTION, codexSample: "ready", antigravitySample: "antigravity-logged-out"},
    "english": {section: EXTERNAL_USAGE_SECTION, codexSample: "ready", antigravitySample: "antigravity-ready"},
};

const cfg = SCENE_CONFIGS[props.scene] ?? SCENE_CONFIGS["usage-ready"]!;

const host = createSettingsHost({
    locale,
    catalogs: [
        {plugin: "nbook.agent", catalogs: agentCatalogs.catalogs, source: agentCatalogs.source},
        {plugin: "nbook.mcp-server", catalogs: mcpServerCatalogs.catalogs, source: mcpServerCatalogs.source},
        {plugin: DESKTOP_PLUGIN, catalogs: desktopCatalogs.catalogs, source: desktopCatalogs.source},
        {plugin: "nbook.models", catalogs: modelsCatalogs.catalogs, source: modelsCatalogs.source},
        {plugin: "nb-agent-ui", catalogs: NB_AGENT_UI_CATALOGS, source: "zh-CN"},
    ],
    settings: [
        {plugin: "nbook.workbench", definition: appearanceSetting},
        {plugin: "nbook.settings", definition: localeSetting},
        ...(Object.values(agentSettings.settings) as ReadonlyArray<SettingDefinition<unknown>>).map((definition) => ({plugin: "nbook.agent", definition})),
        ...(Object.values(desktopDefs) as ReadonlyArray<SettingDefinition<unknown>>).map((definition) => ({plugin: DESKTOP_PLUGIN, definition})),
    ],
    sections: [
        {id: APPEARANCE_SECTION, plugin: "nbook.settings", kind: "list", declaration: APPEARANCE_SECTION_DECLARATION},
        {
            id: PROVIDERS_SECTION,
            plugin: "nbook.models",
            kind: "page",
            declaration: {
                title: {"zh-CN": "服务商与模型", "en-US": "Providers & Models"},
                description: {"zh-CN": "自己填 API 密钥接进来的模型服务商", "en-US": "Model providers connected with your own API keys"},
                icon: "i-lucide-cpu",
                category: "ai",
                place: "models",
                order: 10,
                layout: "column",
                layers: ["user"],
                ownHeadings: true,
            },
        },
        {id: EXTERNAL_USAGE_SECTION, plugin: "nbook.agent", kind: "page", declaration: EXTERNAL_USAGE_SECTION_DECLARATION},
        {id: EXTERNAL_SECTION, plugin: "nbook.agent", kind: "page", declaration: EXTERNAL_SECTION_DECLARATION},
        {
            id: LOCAL_SERVICE_SECTION,
            plugin: "nbook.mcp-server",
            kind: "page",
            declaration: {
                title: mcpServerText("localService.pageTitle"),
                description: mcpServerText("localService.pageDescription"),
                icon: "i-lucide-server",
                category: "ai",
                place: "external",
                order: 2,
                layout: "column",
                layers: ["user"],
                ownHeadings: true,
            },
        },
        {id: CODEX_SECTION, plugin: "nbook.agent", kind: "page", declaration: CODEX_SECTION_DECLARATION},
        {id: ANTIGRAVITY_SECTION, plugin: "nbook.agent", kind: "page", declaration: ANTIGRAVITY_SECTION_DECLARATION},
        {
            id: MCP_SERVER_SECTION,
            plugin: "nbook.mcp-server",
            kind: "page",
            declaration: {
                title: mcpServerText("settingsPages.nbook.mcp-server.title"),
                description: mcpServerText("settingsPages.nbook.mcp-server.description"),
                icon: "i-lucide-plug",
                category: "ai",
                place: "external",
                order: 20,
                layout: "column",
                layers: ["user"],
                ownHeadings: true,
            },
        },
    ],
    user: {
        values: {
            ...(cfg.externalCalls === false ? {[agentSettings.settings.externalCalls.key]: false} : {}),
            ...(props.scene.startsWith("access")
                ? {
                    [agentSettings.settings.externalApprovalMode.key]: "ask",
                    [agentSettings.settings.permissionRules.key]: SAMPLE_RULES,
                    [desktopDefs.closeLastWindow.key]: "tray",
                    [desktopDefs.terminalCommand.key]: true,
                }
                : {}),
        },
    },
    project: {values: {}},
    projectTitle: "星瑕",
    notify: (input) => record("notify", input),
    report: (message) => record("report", message),
});

provideHostText(host.text);
onBeforeUnmount(() => host.dispose());

const agentService = host.service("nbook.agent");
const desktopService = host.service(DESKTOP_PLUGIN);

const picks = createModelPicks(async () => null, () => undefined);
picks.star("external:codex/gpt-6-luna", true);
picks.star("external:antigravity/gemini-4-neon", true);

const codexSampleRef = ref<CodexSample>(cfg.codexSample);
const agySampleRef = ref<CodexSample>(cfg.antigravitySample);

const codexStatus = createCodexStatus({
    prepare: async () => ({ok: true, value: {ok: true, catalog: codexOverviewSample("ready").catalog}}) as never,
    login: async () => {
        codexSampleRef.value = "ready";
        return {ok: true, value: {ok: true}} as never;
    },
    overview: async () => ({ok: true, value: codexOverviewSample(codexSampleRef.value)}) as never,
}, () => undefined, "codex");

const antigravityStatus = createCodexStatus({
    prepare: async () => ({ok: true, value: {ok: true, catalog: codexOverviewSample("antigravity-ready").catalog}}) as never,
    login: async () => {
        agySampleRef.value = "antigravity-ready";
        return {ok: true, value: {ok: true}} as never;
    },
    overview: async () => ({ok: true, value: codexOverviewSample(agySampleRef.value)}) as never,
}, () => undefined, "antigravity");

// 首屏预水合本机样本，让左栏徽标与首帧零闪烁
void codexStatus.load();
void antigravityStatus.load();

const STANDBY_SAMPLES: readonly StandbyCandidate[] = [
    {
        key: "deepseek/deepseek-reasoner",
        iconId: "deepseek",
        name: "DeepSeek R1",
        originText: locale === "en-US" ? "DeepSeek · Your connected provider" : "DeepSeek · 自己接的服务商",
        actionLabel: locale === "en-US" ? "Set as default" : "去设为默认",
        onPick: () => host.window.openWindow({section: PROVIDERS_SECTION, layer: "user"}),
    },
    {
        key: "anthropic/claude-sonnet-4-5",
        iconId: "anthropic",
        name: "Claude Sonnet 4.5",
        originText: locale === "en-US" ? "Anthropic · Your connected provider" : "Anthropic · 自己接的服务商",
        actionLabel: locale === "en-US" ? "Set as default" : "去设为默认",
        onPick: () => host.window.openWindow({section: PROVIDERS_SECTION, layer: "user"}),
    },
];

const BASE_SERVICE: CurrentLocalService = {
    runId: "desktop-main",
    pid: 18420,
    supervisorPid: 18392,
    version: "0.21.4",
    kind: "product",
    runForm: "desktop",
    startedAt: NOW - 47 * 60_000,
    url: cfg.multiInstance ? "http://127.0.0.1:4317/" : "http://127.0.0.1:4217/",
    httpPort: cfg.multiInstance ? 4317 : 4217,
    rpcPort: cfg.multiInstance ? 4318 : 4218,
    portShifted: cfg.multiInstance === true,
    defaultStateRoot: true,
    stateRootLabel: "~/.local/share/NeuroBook",
    restartAvailable: true,
    restartUnavailableReason: null,
};

const OTHER_SERVICES: readonly OtherLocalInstance[] = cfg.multiInstance
    ? [{
        runId: "cli-other",
        pid: 24910,
        supervisorPid: 24895,
        version: "0.21.4",
        kind: "product",
        runForm: "cli",
        startedAt: NOW - 135 * 60_000,
        status: "ready",
        url: "http://127.0.0.1:4217/",
        httpPort: 4217,
        rpcPort: 4218,
        stateRootLabel: "~/books/.nbook-cli",
    }]
    : [];

const SHELF = [
    {id: "0b7c2f4e-8d51-4a8e-9f3a-2c6d1e5b7a90", title: "星瑕"},
    {id: "a4d8e2b6-1c3f-4e7a-9b5d-6f0c8a2e4b17", title: "雾港"},
];

host.publish(PROVIDERS_SECTION, async () => defineComponent({
    name: "LabProvidersPlaceholder",
    setup: () => () => h("div", {style: "padding: 20px; color: var(--text-secondary); font-size: var(--text-sm);"}, locale === "en-US" ? "Providers & Models placeholder (click External Agents ↗ in header to jump back)." : "服务商与模型对照占位（点右上角“外部 Agent ↗”可对称跳回）。"),
}));

host.publish(EXTERNAL_USAGE_SECTION, async () => defineComponent({
    name: "LabExternalUsageSection",
    props: {context: {type: Object as () => SettingsPageContext, required: true}},
    setup: (p) => () => h(ExternalUsagePage, {
        context: p.context,
        settings: agentService,
        codex: codexStatus,
        antigravity: antigravityStatus,
        formatTime: sampleMoment,
        now: () => NOW,
        standbyCandidates: STANDBY_SAMPLES,
    }),
}));

host.publish(EXTERNAL_SECTION, async () => defineComponent({
    name: "LabExternalAccessSection",
    props: {context: {type: Object as () => SettingsPageContext, required: true}},
    setup: (p) => () => h(ExternalAccessPage, {
        context: p.context,
        settings: agentService,
        desktopSettings: desktopService,
        showTerminalCommand: true,
    }),
}));

host.publish(LOCAL_SERVICE_SECTION, async () => defineComponent({
    name: "LabLocalServiceSection",
    setup: () => () => h(LocalServicePage, {
        overview: {current: BASE_SERVICE, others: OTHER_SERVICES},
        now: NOW,
        defaultExpanded: cfg.serviceExpanded === true,
        desktop: {inDesktop: true, serverOwned: true},
        onRefresh: async () => record("localService:refresh", {}),
        onRestartCurrent: async () => ({ok: true as const}),
        onStopCurrent: async () => ({ok: true as const}),
        onStopInstance: async () => ({ok: true as const}),
    }),
}));

host.publish(MCP_SERVER_SECTION, async () => defineComponent({
    name: "LabMcpServerSection",
    setup: () => () => h(McpServerPage, {
        enabled: agentService.get(agentSettings.settings.externalCalls),
        origin: "http://127.0.0.1:4217",
        current: SHELF[0]!,
        serviceLabel: locale === "en-US" ? "Desktop-managed service · 127.0.0.1:4217" : "桌面版托管服务 · 127.0.0.1:4217",
        loadProjects: async () => SHELF,
        copy: async (value: string) => {
            record("mcp:copy", {value});
            return true;
        },
        onEnable: async () => {
            await agentService.update(agentSettings.settings.externalCalls, true);
        },
    }),
}));

host.publish(CODEX_SECTION, async () => defineComponent({
    name: "LabCodexSection",
    props: {context: {type: Object as () => SettingsPageContext, required: true}},
    setup: (p) => () => h(CodexPage, {
        context: p.context,
        settings: agentService,
        codex: codexStatus,
        picks,
        runtime: "codex",
        formatTime: sampleMoment,
        onGuide: () => record("guide", {runtime: "codex"}),
    }),
}));

host.publish(ANTIGRAVITY_SECTION, async () => defineComponent({
    name: "LabAntigravitySection",
    props: {context: {type: Object as () => SettingsPageContext, required: true}},
    setup: (p) => () => h(CodexPage, {
        context: p.context,
        settings: agentService,
        codex: antigravityStatus,
        picks,
        runtime: "antigravity",
        formatTime: sampleMoment,
        onGuide: () => record("guide", {runtime: "antigravity"}),
    }),
}));

host.window.openWindow({section: cfg.section, layer: "user"});
</script>

<template>
    <div class="external-usage-lab-stage">
        <SettingsWindow :window="host.window" data-lab-subject />
    </div>
</template>

<style scoped>
.external-usage-lab-stage {
    width: 100%;
    min-height: 760px;
}
</style>
