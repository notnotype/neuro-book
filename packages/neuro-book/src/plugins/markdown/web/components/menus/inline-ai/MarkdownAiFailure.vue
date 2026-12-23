<script setup lang="ts">
/** 没写成时的一行原因（同名 .md）。 */
import {Button} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import type {InlineFailure} from "nbook/plugins/inline-ai/shared/contracts";
import {usePluginText} from "nbook/shared/use-plugin-text";

import type zhCN from "../../../../locales/zh-CN.json";

const props = defineProps<{failure: InlineFailure}>();
const emit = defineEmits<{(event: "settings"): void}>();
const text = usePluginText<typeof zhCN>("nbook.markdown");
/** 在设置里才能解决的几类；其余的再试一次就行，不引人去设置。 */
const fixable = computed(() => props.failure === "unconfigured" || props.failure === "auth" || props.failure === "quota");
</script>

<template>
    <div class="markdown-ai-failure" role="alert" :data-inline-ai-failure="props.failure">
        <span class="min-w-0">{{ text(`ai.failure.${props.failure}`) }}</span>
        <Button v-if="fixable" size="xs" variant="accent" data-inline-ai-settings @click="emit('settings')">{{ text("ai.settings") }}</Button>
    </div>
</template>

<style scoped>
.markdown-ai-failure {
    display: flex;
    align-items: center;
    gap: 8px;
    padding-top: 8px;
    border-top: 1px solid var(--divider);
    color: var(--status-warning);
    font-size: var(--text-xs);
}
</style>
