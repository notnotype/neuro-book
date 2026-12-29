<script setup lang="ts">
/**
 * `ExternalAccessPage` 的 Lab 夹具：`desktop` 场景同时登记 `nbook.agent` 与 `nbook.desktop` 的配置服务，展示桌面壳窗口里的
 * 关窗留托盘与终端 `nbook` 命令开关；其余场景展示浏览器窗口里的两行。
 */
import {computed, onBeforeUnmount, readonly, ref} from "vue";

import {agentSettings} from "nbook/plugins/agent/shared/settings";
import ExternalAccessPage from "nbook/plugins/agent/web/components/ExternalAccessPage.vue";
import {agentCatalogs} from "nbook/plugins/agent/web/text";
import {DESKTOP_PLUGIN, desktopSettings as desktopDefs} from "nbook/plugins/desktop/shared/contracts";
import {desktopCatalogs} from "nbook/plugins/desktop/web/text";
import {useLabEventSink, type LabSceneInput} from "nbook/plugins/lab/web/scene-kit";
import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import {createSettingsHost} from "nbook/plugins/settings/web/lab/settings-host";
import {settingsCatalogs} from "nbook/plugins/settings/web/text";
import type {SettingDefinition, SettingLayer} from "nbook/shared/settings";
import {provideHostText} from "nbook/web/host/host-text";
import {createHostTextEngine} from "nbook/web/host/text-engine";

const props = defineProps<{scene: string; input?: LabSceneInput}>();

const record = useLabEventSink();
const locale = /(?:^|-)english$/u.test(props.scene) ? "en-US" : "zh-CN";
const engine = createHostTextEngine({locale});
engine.register("nbook.agent", agentCatalogs.catalogs, agentCatalogs.source);
engine.register(DESKTOP_PLUGIN, desktopCatalogs.catalogs, desktopCatalogs.source);
engine.register("nbook.settings", settingsCatalogs.catalogs, settingsCatalogs.source);
provideHostText(engine.port);

const isOff = props.scene === "off" || props.scene === "off-english";
const isDesktop = props.scene.startsWith("desktop");
const hasRules = props.scene === "with-rules" || isDesktop;
const showTerminalCommand = computed(() => (props.input?.props?.["showTerminalCommand"] as boolean | undefined) ?? isDesktop);

const SAMPLE_RULES = [
    {action: "allow" as const, tool: "nbook.agent.edit-replace", when: {type: "path" as const, access: "write" as const, glob: "chapters/**"}},
    {action: "allow" as const, tool: "canon_write"},
    {action: "deny" as const, tool: "nbook.agent.shell", when: {type: "command" as const, pattern: "rm -rf *"}},
];

const host = createSettingsHost({
    settings: [
        ...(Object.values(agentSettings.settings) as ReadonlyArray<SettingDefinition<unknown>>).map((definition) => ({plugin: "nbook.agent", definition})),
        ...(Object.values(desktopDefs) as ReadonlyArray<SettingDefinition<unknown>>).map((definition) => ({plugin: DESKTOP_PLUGIN, definition})),
    ],
    sections: [],
    locale,
    ...(isOff
        ? {user: {values: {[agentSettings.settings.externalCalls.key]: false}}}
        : isDesktop
          ? {user: {values: {[agentSettings.settings.externalApprovalMode.key]: "ask", [agentSettings.settings.permissionRules.key]: SAMPLE_RULES, [desktopDefs.closeLastWindow.key]: "tray", [desktopDefs.terminalCommand.key]: true}}}
          : hasRules
            ? {user: {values: {[agentSettings.settings.externalApprovalMode.key]: "ask", [agentSettings.settings.permissionRules.key]: SAMPLE_RULES}}}
            : {}),
    notify: () => undefined,
    report: () => undefined,
});
onBeforeUnmount(() => host.dispose());

const agentService = host.service("nbook.agent");
const desktopService = host.service(DESKTOP_PLUGIN);
const layer = ref<SettingLayer>("user");
const context: SettingsPageContext = {
    id: "nbook.agent",
    layer: readonly(layer),
    projectTitle: readonly(ref(null)),
    writable: computed(() => true),
    options: {},
    dirty: () => undefined,
    reportWriteFailure: (subject, failure) => record("reportWriteFailure", {subject, ...failure}),
    focus: readonly(ref(null)),
    takeFocus: () => null,
    leave: () => undefined,
};
</script>

<template>
    <div class="w-full" style="container-type: inline-size">
        <ExternalAccessPage
            data-lab-subject
            :context="context"
            :settings="agentService"
            :desktop-settings="isDesktop ? desktopService : null"
            :show-terminal-command="showTerminalCommand"
        />
    </div>
</template>
