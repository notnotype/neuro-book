<script setup lang="ts">
/** 滚到看不见那一段时，稿纸底缘提醒还有一份没定的改稿（同名 .md）。 */
import {Button} from "@notnotype/nb-ui/components";

import {usePluginText} from "nbook/shared/use-plugin-text";

import type zhCN from "../../../../locales/zh-CN.json";

const props = defineProps<{phase: "prompt" | "streaming" | "review"}>();
const emit = defineEmits<{(event: "back"): void}>();
const text = usePluginText<typeof zhCN>("nbook.markdown");
</script>

<template>
    <div class="markdown-ai-away nb-surface-glass-elevated" role="status" data-inline-ai-away>
        <span class="i-lucide-sparkles" aria-hidden="true" />
        <span>{{ text(`ai.away.${props.phase}`) }}</span>
        <Button size="xs" variant="secondary" data-inline-ai-back @mousedown.prevent @click="emit('back')">{{ text("ai.away.back") }}</Button>
    </div>
</template>

<style scoped>
.markdown-ai-away {
    display: inline-flex;
    align-items: center;
    gap: 8px;
    height: 34px;
    padding: 0 6px 0 12px;
    border-radius: var(--radius-pill);
    color: var(--text-main);
    font-size: var(--text-xs);
    white-space: nowrap;
}

.markdown-ai-away > :first-child {
    width: 13px;
    height: 13px;
    color: var(--accent-main);
}
</style>
