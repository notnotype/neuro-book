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
    <div class="markdown-ai-away" role="status" data-inline-ai-away>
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
    border-radius: var(--radius-menu);
    background: color-mix(in srgb, var(--surface-elevated, var(--bg-input)) 92%, var(--bg-sidebar) 8%);
    -webkit-backdrop-filter: var(--overlay-blur);
    backdrop-filter: var(--overlay-blur);
    box-shadow:
        0 0 0 1px color-mix(in srgb, var(--text-main) 10%, transparent),
        inset 0 1px 0 color-mix(in srgb, var(--bg-input) 90%, transparent),
        0 2px 6px -1px color-mix(in srgb, var(--shadow-color) 8%, transparent),
        0 12px 28px -8px color-mix(in srgb, var(--shadow-color) 16%, transparent);
    color: var(--text-main);
    font-size: var(--text-xs);
    white-space: nowrap;
}

:root[data-nb-appearance="dark"] .markdown-ai-away {
    background: color-mix(in srgb, var(--bg-input) 90%, var(--bg-hover) 10%);
    box-shadow:
        0 0 0 1px color-mix(in srgb, var(--text-main) 13%, transparent),
        inset 0 1px 0 color-mix(in srgb, var(--text-main) 9%, transparent),
        0 6px 18px -4px color-mix(in srgb, var(--shadow-color) 48%, transparent),
        0 18px 40px -10px color-mix(in srgb, var(--shadow-color) 58%, transparent);
}

.markdown-ai-away > :first-child {
    width: 13px;
    height: 13px;
    color: var(--accent-main);
}
</style>
