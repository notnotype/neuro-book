<script setup lang="ts">
/**
 * 设置窗口“高级”页里的“模型请求记录”与“防它打转”（同名 .md；docs/specs/agent/request-trace.md 的设置表、agent/run-guards.md）。
 * 记录关着时，下面三项存着的值不动，控件停用并说原因。
 */
import {Button} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import type {SettingsService} from "nbook/shared/settings";
import SettingsFieldRow from "nbook/ui/settings/SettingsFieldRow.vue";
import SettingsGroup from "nbook/ui/settings/SettingsGroup.vue";

import {agentSettings} from "../../shared/settings";
import {useAgentPageText} from "../text";

defineOptions({name: "RequestTracePage"});

const props = defineProps<{
    context: SettingsPageContext;
    settings: SettingsService;
}>();

const emit = defineEmits<{
    /** 关掉设置窗口、打开“模型请求”那一页。 */
    open: [];
}>();

const text = useAgentPageText();
const {requestTrace, requestTracePayload, requestTraceDays, requestTraceHeaders, toolLoopThreshold} = agentSettings.settings;
const inactive = computed(() => (props.settings.get(requestTrace) ? null : text("settingsPages.requests.off")));
</script>

<template>
    <div class="request-trace-page" data-request-trace-settings>
        <SettingsGroup :title="text('settingsPages.requests.title')">
            <template #actions>
                <Button variant="ghost" size="sm" icon-class="i-lucide-scroll-text" data-request-trace-open @click="emit('open')">{{ text("settingsPages.requests.open") }}</Button>
            </template>
            <SettingsFieldRow :context="context" :settings="settings" :setting="requestTrace" />
            <SettingsFieldRow :context="context" :settings="settings" :setting="requestTracePayload" :inactive="inactive" />
            <SettingsFieldRow :context="context" :settings="settings" :setting="requestTraceDays" :inactive="inactive" />
            <SettingsFieldRow :context="context" :settings="settings" :setting="requestTraceHeaders" :inactive="inactive" />
        </SettingsGroup>
        <SettingsGroup :title="text('settingsPages.requests.loops')">
            <SettingsFieldRow :context="context" :settings="settings" :setting="toolLoopThreshold" />
        </SettingsGroup>
    </div>
</template>
