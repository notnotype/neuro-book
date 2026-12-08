<script setup lang="ts">
/**
 * 关闭前询问的“正在关闭”层与宿主自己的询问（docs/specs/runtime/browser-host.md 输出 10）。状态与挡输入的做法在
 * `host/close-ui.ts`；这里只按状态画两个模态对话框：层在下，询问在上（后打开的模态叠在先打开的上面）。
 *
 * 询问是 `AlertDialog`：点“取消”发 `cancel`，点“仍然关闭”发 `confirm`，Escape 只发 `update:open(false)`、不发 `cancel`
 * （nb-ui 的 AlertDialog 合同），所以 Escape 要在这里补成“取消”。
 */
import {computed} from "vue";

import {AlertDialog, ModalDialog} from "@notnotype/nb-ui/components";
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
        case "work":
            return t(hostText("close.work.title"));
        default:
            return "";
    }
});

/**
 * 关闭请求。点确认时 `update:open(false)` 先于 `confirm` 发出，同一次事件派发里 `ui.answer("close")` 紧接着就到，
 * 把这次询问收掉；所以“取消”的答复推迟到微任务里，并且只答复发出请求时的那一问：已经答复过、或下一问已经开了，
 * 都不再答复，只有 Escape 这种没有后续事件的关闭才落成取消。
 */
function onPromptOpen(open: boolean): void {
    if (open) return;
    const asked = prompt.value;
    queueMicrotask(() => {
        if (prompt.value === asked) props.ui.answer("cancel");
    });
}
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
        :confirm-label="t(hostText('close.confirm'))"
        :cancel-label="t(hostText('close.cancel'))"
        data-close-prompt
        @update:open="onPromptOpen"
        @cancel="ui.answer('cancel')"
        @confirm="ui.answer('close')"
    >
        <template #description>
            <template v-if="prompt?.kind === 'participant-failed'">
                <p class="text-sm">{{ t(hostText("close.participantFailed.body")) }}</p>
                <p class="mt-2 text-sm text-[var(--text-muted)]" data-close-reason>{{ prompt.reason }}</p>
            </template>
            <template v-else-if="prompt?.kind === 'rescued-lost'">
                <p class="text-sm">{{ t(hostText("close.rescuedLost.body")) }}</p>
                <ul class="mt-2 text-sm" data-close-items>
                    <li v-for="path in prompt.paths" :key="path" class="truncate">{{ path }}</li>
                </ul>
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
