<script setup lang="ts">
/**
 * 设置窗口“外部 Agent”页里的“读写权限”（同名 .md；docs/specs/agent/mcp-server.md 输出 12）：能不能用 NeuroBook 的工具、写入要不要先问。
 * 总开关关着时一律拒绝，“它们要写入时”存着的值不动，控件停用并说原因。
 */
import {computed} from "vue";

import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import type {SettingsService} from "nbook/shared/settings";
import SettingsFieldRow from "nbook/ui/settings/SettingsFieldRow.vue";
import SettingsGroup from "nbook/ui/settings/SettingsGroup.vue";

import {agentSettings} from "../../shared/settings";
import {useAgentPageText} from "../text";

defineOptions({name: "ExternalAccessPage"});

const props = defineProps<{
    context: SettingsPageContext;
    settings: SettingsService;
}>();

const text = useAgentPageText();
const {externalCalls, externalApprovalMode} = agentSettings.settings;
const inactive = computed(() => (props.settings.get(externalCalls) ? null : text("settingsPages.external.off")));
</script>

<template>
    <div data-external-access-settings>
        <SettingsGroup :title="text('settingsPages.external.access')">
            <SettingsFieldRow :context="context" :settings="settings" :setting="externalCalls" />
            <SettingsFieldRow :context="context" :settings="settings" :setting="externalApprovalMode" :inactive="inactive" />
        </SettingsGroup>
    </div>
</template>
