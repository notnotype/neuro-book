<script setup lang="ts">
/** 改写框写要求的那一张（同名 .md）。 */
import {Button, IconButton, Textarea} from "@notnotype/nb-ui/components";
import {playContentEnter} from "@notnotype/nb-ui/composables";
import {computed, nextTick, onMounted, useTemplateRef, watch} from "vue";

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
    /** 这一处碰到的、在场的人还不知道的一件事；没有为 null。 */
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
/** 几类参考展开着；浮层要跟着长高，所以由外面拿着。 */
const contextsOpen = defineModel<boolean>("contextsOpen", {default: false});

const text = usePluginText<typeof zhCN>("nbook.markdown");
const rewriting = computed(() => props.task === "rewrite");
const placeholder = computed(() => text(rewriting.value ? "ai.placeholder" : props.task === "beat" ? "ai.placeholderBeat" : "ai.placeholderInsert"));
const chosen = computed(() => props.contexts.filter((item) => item.on).length);

const root = useTemplateRef<HTMLElement>("root");
const list = useTemplateRef<HTMLElement>("list");
watch(contextsOpen, async (open) => {
    await nextTick();
    if (open && list.value !== null) playContentEnter(list.value);
});
function focus(): void {
    const input = root.value?.querySelector("textarea") ?? null;
    if (input === null) return;
    // 不让浏览器自己滚：框还在变形，位置由浮层自己管。
    input.focus({preventScroll: true});
    input.setSelectionRange(input.value.length, input.value.length);
}
onMounted(focus);
defineExpose({focus});

function onKeydown(event: KeyboardEvent): void {
    if (event.isComposing || event.key !== "Enter" || event.shiftKey) return;
    event.preventDefault();
    if (!props.tooLong) emit("submit");
}
</script>

<template>
    <div ref="root" class="markdown-ai-prompt" role="group" :aria-label="text(rewriting ? 'ai.region' : 'ai.regionInsert')" data-inline-ai-prompt>
        <p v-if="props.beat !== null" class="markdown-ai-prompt__beat">{{ props.beat }}</p>
        <div class="markdown-ai-prompt__write">
            <span class="markdown-ai-prompt__lead" aria-hidden="true"><span class="i-lucide-sparkles" /></span>
            <Textarea v-model="instruction" variant="bare" autosize :rows="1" :min-rows="1" :max-rows="4" line-height="22px" class="markdown-ai-prompt__input" :placeholder="placeholder" :aria-label="placeholder" :maxlength="INLINE_INSTRUCTION_MAX" :invalid="props.tooLong" @keydown="onKeydown" />
            <div class="markdown-ai-prompt__tail">
                <button
                    v-if="props.contexts.length > 0"
                    type="button"
                    class="markdown-ai-prompt__contexts nb-ui-focus-ring"
                    :title="text('ai.contexts')"
                    :aria-expanded="contextsOpen"
                    :data-none="chosen === 0 ? '' : undefined"
                    data-inline-ai-contexts
                    @click="contextsOpen = !contextsOpen"
                >
                    <span class="i-lucide-layers" aria-hidden="true" />
                    <span>{{ text("ai.contextsCount", {count: chosen}) }}</span>
                    <span class="markdown-ai-prompt__chevron i-lucide-chevron-down" aria-hidden="true" />
                </button>
                <IconButton v-if="props.handoff" size="sm" icon-class="i-lucide-message-circle" :title="text('ai.handoff')" :aria-label="text('ai.handoff')" data-inline-ai-handoff @click="emit('handoff')" />
                <Button size="sm" variant="primary" :disabled="props.tooLong" data-inline-ai-submit @click="emit('submit')">{{ text(rewriting ? "ai.generate" : "ai.generateInsert") }}</Button>
                <IconButton size="sm" icon-class="i-lucide-x" :title="`${text('ai.cancel')} (Esc)`" :aria-label="text('ai.cancel')" data-inline-ai-cancel @click="emit('cancel')" />
            </div>
        </div>
        <div v-if="contextsOpen && props.contexts.length > 0" ref="list" class="markdown-ai-prompt__list" role="group" :aria-label="text('ai.contexts')">
            <button v-for="item in props.contexts" :key="item.id" type="button" role="checkbox" class="markdown-ai-prompt__context nb-ui-focus-ring" :aria-checked="item.on" :data-context="item.id" @click="emit('toggle', item.id)">
                <span class="markdown-ai-prompt__box" aria-hidden="true"><span class="i-lucide-check" /></span>
                <span>{{ text(`ai.context.${item.id}`) }}</span>
                <span class="markdown-ai-prompt__count">{{ item.count }}</span>
            </button>
        </div>
        <MarkdownAiFailure v-if="props.failure !== null" :failure="props.failure" @settings="emit('settings', props.failure)" />
        <p v-else-if="props.tooLong" class="markdown-ai-prompt__note markdown-ai-prompt__note--error" role="alert"><span class="i-lucide-circle-alert" aria-hidden="true" /><span>{{ text("ai.tooLong", {count: INLINE_SELECTION_MAX}) }}</span></p>
        <p v-else-if="props.caution !== null" class="markdown-ai-prompt__note" data-inline-ai-caution><span class="i-lucide-eye-off" aria-hidden="true" /><span>{{ text("ai.caution", {text: props.caution}) }}</span></p>
    </div>
</template>

<style scoped>
.markdown-ai-prompt {
    /* 输入框里的字从这里起：下面几行与它对齐。 */
    --ai-indent: 37px;

    min-height: 0;
    overflow-y: auto;
    scrollbar-width: none;
}

.markdown-ai-prompt__beat {
    overflow: hidden;
    margin: 0;
    padding: 9px 14px 0 var(--ai-indent);
    color: var(--text-secondary);
    font-size: var(--text-xs);
    line-height: 18px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.markdown-ai-prompt__write {
    display: flex;
    align-items: flex-start;
    gap: 8px;
    min-height: 44px;
    padding: 7px 8px 7px 14px;
}

.markdown-ai-prompt__lead {
    display: grid;
    flex-shrink: 0;
    width: 15px;
    height: 30px;
    color: var(--accent-main);
    font-size: 15px;
    place-items: center;
}

.markdown-ai-prompt__input {
    flex: 1;
    min-width: 0;
    margin-block: 4px;
    font-size: 14px;
}

.markdown-ai-prompt__tail {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 3px;
    height: 30px;
}

.markdown-ai-prompt__contexts {
    display: inline-flex;
    align-items: center;
    justify-content: flex-end;
    gap: 4px;
    min-width: 68px;
    height: 28px;
    padding: 0 7px;
    border-radius: var(--radius-button-sm);
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout), opacity var(--motion-fast) var(--ease-layout);
    white-space: nowrap;
}

.markdown-ai-prompt__contexts > :first-child {
    width: 13px;
    height: 13px;
}

.markdown-ai-prompt__contexts[data-none] {
    opacity: 0.65;
}

.markdown-ai-prompt__contexts:hover,
.markdown-ai-prompt__contexts[aria-expanded="true"] {
    background: var(--overlay-item-active);
    color: var(--text-main);
}

.markdown-ai-prompt__chevron {
    width: 10px;
    height: 10px;
    transition: transform var(--motion-move) var(--ease-layout);
}

.markdown-ai-prompt__contexts[aria-expanded="true"] .markdown-ai-prompt__chevron {
    transform: rotate(180deg);
}

.markdown-ai-prompt__list {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 4px 12px;
    padding: 2px 12px 10px calc(var(--ai-indent) - 4px);
}

.markdown-ai-prompt__context {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    height: 26px;
    padding: 0 6px 0 4px;
    border-radius: 6px;
    color: var(--text-secondary);
    font-size: var(--text-sm);
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.markdown-ai-prompt__context:hover {
    background: var(--overlay-item-active);
}

.markdown-ai-prompt__context:hover,
.markdown-ai-prompt__context[aria-checked="true"] {
    color: var(--text-main);
}

.markdown-ai-prompt__box {
    display: grid;
    width: 14px;
    height: 14px;
    border-radius: 4px;
    box-shadow: inset 0 0 0 1.3px var(--border-strong);
    color: transparent;
    font-size: 10px;
    place-items: center;
    transition: background-color var(--motion-fast) var(--ease-layout), box-shadow var(--motion-fast) var(--ease-layout);
}

.markdown-ai-prompt__context[aria-checked="true"] .markdown-ai-prompt__box {
    background: var(--accent-main);
    box-shadow: inset 0 0 0 1.3px var(--accent-main);
    color: var(--text-inverse);
}

.markdown-ai-prompt__count {
    color: var(--text-muted);
    font-size: 11.5px;
    font-variant-numeric: tabular-nums;
}

.markdown-ai-prompt__note {
    display: flex;
    gap: 7px;
    margin: 0;
    padding: 6px 14px 8px var(--ai-indent);
    background: color-mix(in srgb, var(--status-warning) 7%, transparent);
    color: var(--status-warning);
    font-size: var(--text-xs);
    line-height: 18px;
}

.markdown-ai-prompt__note--error {
    background: color-mix(in srgb, var(--status-danger) 8%, transparent);
    color: var(--status-danger);
}

.markdown-ai-prompt__note > :first-child {
    flex-shrink: 0;
    width: 13px;
    height: 13px;
    margin-top: 2.5px;
}

/* 窄到一行放不下输入框时，几个按钮落到下一行。 */
@container (max-width: 460px) {
    .markdown-ai-prompt__write {
        flex-wrap: wrap;
        row-gap: 2px;
    }

    .markdown-ai-prompt__input {
        flex-basis: 60%;
    }

    .markdown-ai-prompt__tail {
        flex-basis: 100%;
        justify-content: flex-end;
    }
}
</style>
