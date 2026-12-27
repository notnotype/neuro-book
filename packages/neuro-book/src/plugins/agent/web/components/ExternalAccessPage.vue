<script setup lang="ts">
/**
 * 设置窗口“外部 Agent”页里的“后台运行与外部接入”（同名 .md；docs/specs/agent/mcp-server.md 输出 12）：
 * 外部 Agent 读写总开关、写入审批模式，以及桌面壳窗口里的关窗留托盘与终端 `nbook` 命令开关。
 */
import {computed} from "vue";

import {desktopSettings as desktopSettingDefinitions} from "nbook/plugins/desktop/shared/contracts";
import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import type {SettingsService} from "nbook/shared/settings";
import SettingsFieldRow from "nbook/ui/settings/SettingsFieldRow.vue";
import SettingsGroup from "nbook/ui/settings/SettingsGroup.vue";

import {agentSettings} from "../../shared/settings";
import {useAgentPageText} from "../text";

defineOptions({name: "ExternalAccessPage"});

const props = withDefaults(defineProps<{
    context: SettingsPageContext;
    settings: SettingsService;
    desktopSettings?: SettingsService | null;
    showTerminalCommand?: boolean;
}>(), {
    desktopSettings: null,
    showTerminalCommand: false,
});

const text = useAgentPageText();
const {externalCalls, externalApprovalMode} = agentSettings.settings;
const {closeLastWindow, terminalCommand} = desktopSettingDefinitions;
const inactive = computed(() => (props.settings.get(externalCalls) ? null : text("settingsPages.external.off")));
</script>

<template>
    <div data-external-access-settings>
        <SettingsGroup :title="text('settingsPages.external.access')">
            <SettingsFieldRow :context="context" :settings="settings" :setting="externalCalls" />
            <SettingsFieldRow :context="context" :settings="settings" :setting="externalApprovalMode" :inactive="inactive" />
            <SettingsFieldRow v-if="desktopSettings !== null" :context="context" :settings="desktopSettings" :setting="closeLastWindow" />
            <SettingsFieldRow
                v-if="desktopSettings !== null && showTerminalCommand"
                :context="context"
                :settings="desktopSettings"
                :setting="terminalCommand"
            />
        </SettingsGroup>
    </div>
</template>
