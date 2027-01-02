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
    background: linear-gradient(
        180deg,
        color-mix(in srgb, var(--bg-panel) 94%, var(--bg-subtle)),
        color-mix(in srgb, var(--bg-sidebar) 62%, var(--bg-panel))
    );
    -webkit-backdrop-filter: var(--overlay-blur);
    backdrop-filter: var(--overlay-blur);
    box-shadow:
        0 0 0 1px color-mix(in srgb, var(--shadow-color) 13%, transparent),
        inset 0 1px 0 color-mix(in srgb, var(--bg-input) 96%, transparent),
        0 2px 6px -1px color-mix(in srgb, var(--shadow-color) 7%, transparent),
        0 12px 26px -8px color-mix(in srgb, var(--shadow-color) 13%, transparent);
    color: var(--text-main);
    font-size: var(--text-xs);
    white-space: nowrap;
}

:root[data-nb-appearance="dark"] .markdown-ai-away {
    background: linear-gradient(
        180deg,
        color-mix(in srgb, var(--bg-hover) 93%, var(--status-danger) 7%),
        color-mix(in srgb, var(--bg-input) 95%, var(--status-danger) 5%)
    );
    box-shadow:
        0 0 0 1px color-mix(in srgb, var(--status-danger) 24%, color-mix(in srgb, var(--text-main) 12%, transparent)),
        inset 0 1px 0 color-mix(in srgb, var(--text-main) 12%, transparent),
        0 8px 22px -4px color-mix(in srgb, var(--shadow-color) 52%, transparent),
        0 20px 42px -10px color-mix(in srgb, var(--shadow-color) 62%, transparent);
}

.markdown-ai-away > :first-child {
    width: 13px;
    height: 13px;
    color: color-mix(in srgb, var(--status-danger) 88%, var(--text-main));
}
</style>
