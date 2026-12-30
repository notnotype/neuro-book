<script setup lang="ts">
/** 写改稿要求的浮笺（同名 .md）。 */
import {Button, Input} from "@notnotype/nb-ui/components";
import {computed, onMounted, useTemplateRef} from "vue";

import {INLINE_INSTRUCTION_MAX, INLINE_SELECTION_MAX} from "nbook/plugins/inline-ai/shared/contracts";
import type {InlineFailure} from "nbook/plugins/inline-ai/shared/contracts";
import {usePluginText} from "nbook/shared/use-plugin-text";

import type zhCN from "../../../../locales/zh-CN.json";
import MarkdownAiFailure from "./MarkdownAiFailure.vue";
import type {InlineContextId, InlineTask} from "./session";

const props = defineProps<{
    task: InlineTask;
    /** 按拍写时那一拍的说法，画在输入框上面一行。 */
    beat: string | null;
    contexts: ReadonlyArray<{readonly id: InlineContextId; readonly count: number; readonly on: boolean}>;
    /** 在场的人还不知道的一件事；没有为 null。 */
    caution: string | null;
    failure: InlineFailure | null;
    /** 选中的文字超过一次能改的字数。 */
    tooLong: boolean;
    /** 有写作搭子可以转交。 */
    handoff: boolean;
}>();
const emit = defineEmits<{
    (event: "submit"): void;
    (event: "cancel"): void;
    (event: "toggle", id: InlineContextId): void;
    (event: "handoff"): void;
    (event: "settings", failure: InlineFailure): void;
}>();
const instruction = defineModel<string>("instruction", {required: true});

const text = usePluginText<typeof zhCN>("nbook.markdown");
const rewriting = computed(() => props.task === "rewrite");
const placeholder = computed(() => text(rewriting.value ? "ai.placeholder" : props.task === "beat" ? "ai.placeholderBeat" : "ai.placeholderInsert"));

const root = useTemplateRef<HTMLElement>("root");
function focus(): void {
    const input = root.value?.querySelector("input") ?? null;
    if (input === null) return;
    // 不让浏览器自己滚：浮笺刚展开，滚动由打开它的一方按整张卡算。
    input.focus({preventScroll: true});
    input.setSelectionRange(input.value.length, input.value.length);
}
onMounted(focus);
defineExpose({focus});

function onKeydown(event: KeyboardEvent): void {
    if (event.isComposing) return;
    if (event.key === "Enter" && !props.tooLong) emit("submit");
    else if (event.key === "Escape") emit("cancel");
    else return;
    event.preventDefault();
    event.stopPropagation();
}
</script>

<template>
    <div ref="root" class="markdown-ai-prompt markdown-ai-docked nb-surface-glass-elevated" role="group" :aria-label="text(rewriting ? 'ai.region' : 'ai.regionInsert')" data-inline-ai-prompt>
        <p v-if="props.beat !== null" class="markdown-ai-prompt__beat">{{ props.beat }}</p>
        <div class="markdown-ai-prompt__write">
            <Input v-model="instruction" class="min-w-0 flex-1" :placeholder="placeholder" :aria-label="placeholder" :maxlength="INLINE_INSTRUCTION_MAX" :invalid="props.tooLong" autocomplete="off" @keydown="onKeydown" />
            <Button variant="primary" class="markdown-ai-prompt__submit" :disabled="props.tooLong" data-inline-ai-submit @click="emit('submit')">{{ text(rewriting ? "ai.generate" : "ai.generateInsert") }}</Button>
        </div>
        <div class="markdown-ai-prompt__row">
            <div v-if="props.contexts.length > 0" class="markdown-ai-prompt__contexts" role="group" :aria-label="text('ai.contexts')">
                <button
                    v-for="item in props.contexts"
                    :key="item.id"
                    type="button"
                    class="markdown-ai-prompt__context nb-focus-ring"
                    :aria-pressed="item.on"
                    :data-context="item.id"
                    @mousedown.prevent
                    @click="emit('toggle', item.id)"
                >
                    <span class="markdown-ai-prompt__dot" aria-hidden="true" />
                    {{ text(`ai.context.${item.id}`) }}
                    <span class="markdown-ai-prompt__count">{{ item.count }}</span>
                </button>
            </div>
            <div class="markdown-ai-prompt__actions">
                <Button v-if="props.handoff" size="sm" variant="accent" data-inline-ai-handoff @click="emit('handoff')">{{ text("ai.handoff") }}</Button>
                <Button size="sm" variant="ghost" data-inline-ai-cancel @click="emit('cancel')">{{ text("ai.cancel") }}</Button>
            </div>
        </div>
        <MarkdownAiFailure v-if="props.failure !== null" :failure="props.failure" @settings="emit('settings', props.failure)" />
        <p v-else-if="props.tooLong" class="markdown-ai-prompt__note" role="alert">{{ text("ai.tooLong", {count: INLINE_SELECTION_MAX}) }}</p>
        <p v-else-if="props.caution !== null" class="markdown-ai-prompt__note" data-inline-ai-caution><span class="markdown-ai-prompt__note-dot" aria-hidden="true" />{{ text("ai.caution", {text: props.caution}) }}</p>
    </div>
</template>

<style scoped src="./docked.css"></style>
<style scoped>
.markdown-ai-prompt {
    display: flex;
    flex-direction: column;
    gap: 9px;
    padding: 12px 14px;
    border-radius: var(--radius-panel);
}

.markdown-ai-prompt__beat {
    overflow: hidden;
    margin: 0;
    color: var(--text-main);
    font-size: var(--text-sm);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.markdown-ai-prompt__write,
.markdown-ai-prompt__row,
.markdown-ai-prompt__contexts,
.markdown-ai-prompt__actions {
    display: flex;
    align-items: center;
}

.markdown-ai-prompt__write {
    gap: 8px;
}

.markdown-ai-prompt__submit {
    flex-shrink: 0;
}

.markdown-ai-prompt__row {
    flex-wrap: wrap;
    gap: 8px;
}

.markdown-ai-prompt__contexts {
    flex-wrap: wrap;
    gap: 6px;
}

.markdown-ai-prompt__actions {
    gap: 2px;
    margin-inline-start: auto;
}

.markdown-ai-prompt__context {
    --context-dot: var(--accent-main);

    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 24px;
    padding: 0 9px;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-pill);
    background: transparent;
    color: var(--text-muted);
    font: inherit;
    font-size: var(--text-xs);
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), border-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.markdown-ai-prompt__context[data-context="knowing"] {
    --context-dot: var(--status-warning);
}

.markdown-ai-prompt__context[data-context="foreshadows"] {
    --context-dot: var(--status-info);
}

.markdown-ai-prompt__context:hover {
    color: var(--text-main);
}

.markdown-ai-prompt__context[aria-pressed="true"] {
    border-color: var(--border-strong);
    background: var(--bg-subtle);
    color: var(--text-main);
}

.markdown-ai-prompt__dot {
    box-sizing: border-box;
    width: 6px;
    height: 6px;
    border: 1px solid var(--context-dot);
    border-radius: 50%;
}

.markdown-ai-prompt__context[aria-pressed="true"] .markdown-ai-prompt__dot {
    background: var(--context-dot);
}

.markdown-ai-prompt__count {
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.markdown-ai-prompt__note {
    margin: 0;
    padding-top: 8px;
    border-top: 1px solid var(--divider);
    color: var(--status-warning);
    font-size: var(--text-xs);
    line-height: 18px;
}

.markdown-ai-prompt__note-dot {
    display: inline-block;
    width: 5px;
    height: 5px;
    margin-inline-end: 6px;
    border-radius: 50%;
    background: currentcolor;
    vertical-align: middle;
}

@container (max-width: 520px) {
    .markdown-ai-prompt__write {
        flex-direction: column;
        align-items: stretch;
    }

    .markdown-ai-prompt__actions {
        flex: 1;
        flex-wrap: wrap;
        justify-content: space-between;
    }
}
</style>
