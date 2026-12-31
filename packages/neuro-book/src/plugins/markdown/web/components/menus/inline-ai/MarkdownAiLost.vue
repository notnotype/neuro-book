<script setup lang="ts">
/** 原文在别处改过、改稿放不回去时的一条，能把那一版的文字拿走（同名 .md）。 */
import {Button, IconButton} from "@notnotype/nb-ui/components";
import {ref, watch} from "vue";

import {usePluginText} from "nbook/shared/use-plugin-text";

import type zhCN from "../../../../locales/zh-CN.json";
import type {LostDraft} from "./session";

const props = defineProps<{
    lost: LostDraft;
    /** 画在改写框里面的一行：这一轮还有别的几处没定。 */
    inside?: boolean;
}>();
const emit = defineEmits<{(event: "close"): void}>();
const text = usePluginText<typeof zhCN>("nbook.markdown");

const outcome = ref<"copied" | "failed" | null>(null);
watch(() => props.lost, () => void (outcome.value = null));
/** 复制好了也留着，由作者关：贴丢了还能再拿一次。 */
async function copy(): Promise<void> {
    try {
        await navigator.clipboard.writeText(props.lost.text);
        outcome.value = "copied";
    } catch {
        // 浏览器没给剪贴板（没授权、页面不在前台）。
        outcome.value = "failed";
    }
}
</script>

<template>
    <div class="markdown-ai-lost" :class="props.inside ? undefined : 'nb-surface-glass-elevated'" :data-inside="props.inside ? '' : undefined" role="status" data-inline-ai-lost>
        <span class="markdown-ai-lost__dot" aria-hidden="true" />
        <span class="markdown-ai-lost__text">{{ outcome === "failed" ? text("ai.lost.failed") : props.lost.numbers.length > 0 ? text(`ai.lost.${props.lost.kind === "draft" ? "draftAt" : "placeAt"}`, {numbers: props.lost.numbers.join(text("ai.orderSeparator"))}) : text(props.lost.kind === "request" ? "ai.lost.request" : "ai.lost.draft") }}</span>
        <Button v-if="props.lost.text !== ''" size="xs" variant="secondary" :icon-class="outcome === 'copied' ? 'i-lucide-check' : 'i-lucide-copy'" data-inline-ai-lost-copy @mousedown.prevent @click="copy">{{ text(outcome === "copied" ? "ai.lost.copied" : props.lost.kind === "draft" ? "ai.lost.copyDraft" : "ai.lost.copyRequest") }}</Button>
        <IconButton size="xs" icon-class="i-lucide-x" :title="text('ai.dismiss')" :aria-label="text('ai.dismiss')" @mousedown.prevent @click="emit('close')" />
    </div>
</template>

<style scoped>
.markdown-ai-lost {
    display: inline-flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    max-width: 100%;
    height: 34px;
    padding: 0 6px 0 12px;
    border-radius: var(--radius-pill);
    color: var(--text-main);
    font-size: var(--text-xs);
    white-space: nowrap;
}

.markdown-ai-lost[data-inside] {
    flex-shrink: 0;
    border-radius: 0;
    background: color-mix(in srgb, var(--status-warning) 9%, transparent);
}

.markdown-ai-lost__text {
    flex: 1;
}

.markdown-ai-lost__dot {
    flex-shrink: 0;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--status-warning);
}

.markdown-ai-lost__text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
}
</style>
