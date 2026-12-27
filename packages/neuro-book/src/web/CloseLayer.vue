<script setup lang="ts">
/**
 * 关闭前询问的“正在关闭”层与宿主自己的询问（docs/specs/runtime/browser-host.md 输出 10）。状态与挡输入的做法在
 * `host/close-ui.ts`；这里只按状态画两个模态对话框：层在下，询问在上（后打开的模态叠在先打开的上面）。
 *
 * 询问是 `AlertDialog`：点“取消”与按 Escape 都发 `cancel`，点“仍然关闭”发 `confirm`。
 */
import {computed} from "vue";

import {AlertDialog, Button, Collapsible, ModalDialog} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";

import type {CloseUi} from "./host/close-ui";
import {hostText} from "./host-text";

const props = defineProps<{ui: CloseUi}>();
const {t} = useText();

const layerOpen = computed(() => props.ui.state.value.layer);
const prompt = computed(() => props.ui.state.value.prompt);
const title = computed(() => {
    switch (prompt.value?.kind) {
        case "participant-failed":
            return t(hostText("close.participantFailed.title"));
        case "rescued-lost":
            return t(hostText("close.rescuedLost.title"));
        case "external-server":
            return t(hostText("close.externalServer.title"));
        case "work":
            return t(hostText("close.work.title"));
        default:
            return "";
    }
});
const isExternalPrompt = computed(() => prompt.value?.kind === "external-server");
const confirmLabel = computed(() => (isExternalPrompt.value ? t(hostText("close.externalServer.closeWindow")) : t(hostText("close.confirm"))));
const alternateLabel = computed(() => (isExternalPrompt.value ? t(hostText("close.externalServer.stopServer")) : undefined));

</script>

<template>
    <!-- 挡页面：阻断，关闭流程进行中页面不能再操作，也不能由用户关掉 -->
    <ModalDialog
        :open="layerOpen"
        :title="t(hostText('close.layer.title'))"
        size="sm"
        :show-footer="false"
        :close-on-esc="false"
        :close-on-overlay="false"
        :close-on-request="false"
        data-close-layer
        @closed="ui.restoreFocus()"
    >
        <p class="text-sm text-[var(--text-muted)]">{{ t(hostText("close.layer.hint")) }}</p>
    </ModalDialog>
    <AlertDialog
        :open="prompt !== null"
        :title="title"
        :tone="isExternalPrompt ? 'neutral' : 'danger'"
        :confirm-label="confirmLabel"
        :alternate-label="alternateLabel"
        :cancel-label="t(hostText('close.cancel'))"
        data-close-prompt
        @cancel="ui.answer('cancel')"
        @alternate="ui.answer('stop-server')"
        @confirm="ui.answer('close')"
    >
        <template #description>
            <template v-if="prompt?.kind === 'participant-failed'">
                <p class="text-sm">{{ t(hostText("close.participantFailed.body")) }}</p>
                <Collapsible class="mt-2" data-close-detail>
                    <template #trigger>
                        <Button variant="ghost" size="sm">{{ t(hostText("failure.detail")) }}</Button>
                    </template>
                    <p class="text-sm text-[var(--text-muted)] wrap-anywhere" data-close-reason>{{ prompt.detail }}</p>
                </Collapsible>
            </template>
            <template v-else-if="prompt?.kind === 'rescued-lost'">
                <p class="text-sm">{{ t(hostText("close.rescuedLost.body")) }}</p>
                <ul class="mt-2 text-sm" data-close-items>
                    <li v-for="path in prompt.paths" :key="path" class="truncate">{{ path }}</li>
                </ul>
            </template>
            <template v-else-if="prompt?.kind === 'external-server'">
                <p class="text-sm">{{ t(hostText("close.externalServer.body")) }}</p>
            </template>
            <template v-else-if="prompt?.kind === 'work'">
                <p v-if="prompt.items.length > 0" class="text-sm">{{ t(hostText("close.work.body")) }}</p>
                <ul v-if="prompt.items.length > 0" class="mt-2 text-sm" data-close-items>
                    <li v-for="(item, index) in prompt.items" :key="index">{{ t(item.text) }}</li>
                </ul>
                <p v-if="prompt.uncertain" class="mt-2 text-sm text-[var(--text-muted)]" data-close-uncertain>{{ t(hostText("close.work.uncertain")) }}</p>
            </template>
        </template>
    </AlertDialog>
</template>
