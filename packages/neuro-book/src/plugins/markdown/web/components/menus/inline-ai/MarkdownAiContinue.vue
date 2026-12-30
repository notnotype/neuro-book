<script setup lang="ts">
/** 文末的下一拍带子（同名 .md）。 */
import {Button} from "@notnotype/nb-ui/components";

import type {InlineBeat} from "nbook/plugins/inline-ai/shared/contracts";
import {usePluginText} from "nbook/shared/use-plugin-text";

import type zhCN from "../../../../locales/zh-CN.json";

const props = defineProps<{
    /** 本章下一个还没写的拍。 */
    beat: InlineBeat;
    /** 写的时候要留意的一句。 */
    caution: string | null;
}>();
const emit = defineEmits<{
    /** 按 `beat` 这一拍写。 */
    (event: "beat"): void;
    /** 打开起稿菜单，挑别的拍。 */
    (event: "pick"): void;
}>();
const text = usePluginText<typeof zhCN>("nbook.markdown");
</script>

<template>
    <div class="markdown-ai-next markdown-ai-docked nb-surface-glass-elevated" role="group" :aria-label="text('ai.continueRegion')" data-inline-ai-continue="beat">
        <div class="markdown-ai-next__beat">
            <p class="markdown-ai-next__title"><span class="markdown-ai-next__order">{{ text("ai.nextBeat", {order: props.beat.order}) }}</span><span class="markdown-ai-next__text" :title="props.beat.text">{{ props.beat.text }}</span></p>
            <p v-if="props.caution !== null" class="markdown-ai-next__caution" :title="props.caution">{{ text("ai.caution", {text: props.caution}) }}</p>
        </div>
        <div class="markdown-ai-next__actions">
            <Button size="sm" variant="ghost" kbd="/" data-inline-ai-pick @mousedown.prevent @click="emit('pick')">{{ text("ai.otherBeat") }}</Button>
            <Button size="sm" variant="primary" data-inline-ai-beat @mousedown.prevent @click="emit('beat')">{{ text("ai.writeBeat") }}</Button>
        </div>
    </div>
</template>

<style scoped src="./docked.css"></style>
<style scoped>
.markdown-ai-next {
    display: flex;
    box-sizing: border-box;
    align-items: center;
    gap: 14px;
    width: 100%;
    padding: 8px 10px 8px 14px;
    border-radius: var(--radius-panel);
    font-family: var(--font-ui);
}

.markdown-ai-next__beat {
    flex: 1;
    min-width: 0;
}

.markdown-ai-next__title,
.markdown-ai-next__caution {
    overflow: hidden;
    margin: 0;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.markdown-ai-next__title {
    color: var(--text-main);
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
}

.markdown-ai-next__order {
    margin-inline-end: 8px;
    padding: 1px 6px;
    border-radius: var(--radius-tag);
    background: var(--status-success-bg);
    color: var(--status-success);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
}

.markdown-ai-next__caution {
    margin-top: 4px;
    color: var(--status-warning);
    font-size: var(--text-xs);
}

.markdown-ai-next__actions {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 6px;
}

@container (max-width: 520px) {
    .markdown-ai-next {
        flex-direction: column;
        align-items: stretch;
        gap: 8px;
        padding: 10px 12px;
    }

    .markdown-ai-next__actions {
        justify-content: space-between;
    }
}
</style>
