<script setup lang="ts">
/** 纸顶的撤回标记（同名 .md）。 */
import {Button, Popover} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import {usePluginText} from "nbook/shared/use-plugin-text";

import type zhCN from "../../../../locales/zh-CN.json";
import type {SafetyChange, SafetyProblem} from "./safety";

const props = defineProps<{
    change: SafetyChange;
    /** 刚撤回：按钮换成重做。 */
    reverted: boolean;
    busy: boolean;
    problem: SafetyProblem | null;
}>();
const emit = defineEmits<{(event: "toggle"): void}>();
const text = usePluginText<typeof zhCN>("nbook.markdown");

const time = computed(() => {
    const at = new Date(props.change.at);
    const two = (value: number): string => String(value).padStart(2, "0");
    return `${String(at.getMonth() + 1)}/${String(at.getDate())} ${two(at.getHours())}:${two(at.getMinutes())}`;
});
</script>

<template>
    <Popover side="bottom" align="end" :label="text('ai.safety.label')" content-class="w-[296px] max-w-full">
        <template #trigger>
            <button type="button" class="markdown-ai-safety nb-ui-focus-ring-offset" :data-reverted="props.reverted ? '' : undefined" data-inline-ai-safety>
                <span class="markdown-ai-safety__dot" aria-hidden="true" />
                <span>{{ text(props.reverted ? "ai.safety.reverted" : "ai.safety.changed") }}</span>
            </button>
        </template>
        <div class="markdown-ai-safety__panel" data-inline-ai-safety-panel>
            <p class="markdown-ai-safety__title">{{ props.change.title === "" ? text("ai.safety.untitled") : props.change.title }}</p>
            <p class="markdown-ai-safety__meta">{{ time }}<template v-if="props.change.others > 0"> · {{ text("ai.safety.others", {count: props.change.others}) }}</template></p>
            <p v-if="props.problem !== null" class="markdown-ai-safety__problem" role="alert">{{ text(`ai.safety.problem.${props.problem}`) }}</p>
            <p v-else class="markdown-ai-safety__note">{{ text(props.reverted ? "ai.safety.redoNote" : "ai.safety.note") }}</p>
            <Button size="sm" variant="secondary" :loading="props.busy" data-inline-ai-safety-action @click="emit('toggle')">{{ text(props.reverted ? "ai.safety.redo" : "ai.safety.undo") }}</Button>
        </div>
    </Popover>
</template>

<style scoped>
.markdown-ai-safety {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 26px;
    padding: 0 10px;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-pill);
    background: var(--bg-subtle);
    color: var(--text-secondary);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.markdown-ai-safety:hover,
.markdown-ai-safety[aria-expanded="true"] {
    background: var(--bg-hover);
    color: var(--text-main);
}

.markdown-ai-safety__dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--status-success);
}

.markdown-ai-safety[data-reverted] .markdown-ai-safety__dot {
    background: var(--status-warning);
}

.markdown-ai-safety__panel {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 4px;
    font-size: var(--text-sm);
}

.markdown-ai-safety__panel p {
    margin: 0;
    overflow-wrap: anywhere;
}

.markdown-ai-safety__title {
    color: var(--text-main);
    font-weight: 600;
}

.markdown-ai-safety__meta {
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

.markdown-ai-safety__note,
.markdown-ai-safety__problem {
    padding-block: 4px 6px;
    color: var(--text-secondary);
}

.markdown-ai-safety__problem {
    color: var(--status-danger);
}
</style>
