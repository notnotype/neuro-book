<script setup lang="ts">
/** 改稿的审阅条（同名 .md）：边写边看时能停，写完后收下、不要、换一版或接着改。 */
import {Button, IconButton, Input} from "@notnotype/nb-ui/components";
import {computed, nextTick, ref, useTemplateRef, watch} from "vue";

import {INLINE_INSTRUCTION_MAX} from "nbook/plugins/inline-ai/shared/contracts";
import type {InlineFailure} from "nbook/plugins/inline-ai/shared/contracts";
import {usePluginText} from "nbook/shared/use-plugin-text";

import type zhCN from "../../../../locales/zh-CN.json";
import MarkdownAiFailure from "./MarkdownAiFailure.vue";

const props = defineProps<{
    kind: "rewrite" | "insert";
    streaming: boolean;
    /** 此刻是第几版，从 1 起。 */
    version: number;
    versions: number;
    /** 几处改动里留着几处；写新稿时不看。 */
    accepted: number;
    total: number;
    /** 新稿有多少字（写新稿时显示）。 */
    length: number;
    cut: boolean;
    failure: InlineFailure | null;
    handoff: boolean;
}>();
const emit = defineEmits<{
    (event: "stop"): void;
    (event: "accept"): void;
    (event: "reject"): void;
    (event: "again"): void;
    (event: "refine", instruction: string): void;
    (event: "step", by: 1 | -1): void;
    (event: "handoff"): void;
    (event: "settings", failure: InlineFailure): void;
}>();

const text = usePluginText<typeof zhCN>("nbook.markdown");
const refinement = ref("");
const stat = computed(() => {
    if (props.kind === "insert") return text("ai.statInsert", {count: props.length});
    if (props.total === 0) return text("ai.same");
    return props.total === 1 ? text("ai.statOne") : text("ai.stat", {accepted: props.accepted, total: props.total});
});
const acceptable = computed(() => props.kind === "insert" || props.accepted > 0);

const root = useTemplateRef<HTMLElement>("root");
/** 刚写完：焦点还在这一条上（或随“停下”按钮没了）时接到“采纳”，回车就收下；作者已经点到别处时不抢。 */
watch(() => props.streaming, async (streaming) => {
    refinement.value = "";
    const mine = root.value?.contains(document.activeElement) === true;
    await nextTick();
    if (!mine) return;
    root.value?.querySelector<HTMLElement>(streaming ? "[data-inline-ai-stop]" : "[data-inline-ai-accept]:not(:disabled)")?.focus({preventScroll: true});
}, {flush: "pre"});

function onRefine(event: KeyboardEvent): void {
    if (event.key !== "Enter" || event.isComposing) return;
    event.preventDefault();
    send();
}
function send(): void {
    if (refinement.value.trim() !== "") emit("refine", refinement.value);
}
</script>

<template>
    <div ref="root" class="markdown-ai-review nb-surface-glass-elevated" role="group" :aria-label="text(props.kind === 'insert' ? 'ai.reviewInsert' : 'ai.review')" :data-inline-ai-review="props.streaming ? 'streaming' : 'ready'">
        <div class="markdown-ai-review__top">
            <p v-if="props.streaming" class="markdown-ai-review__stat" role="status">
                <span class="markdown-ai-review__dot markdown-ai-review__dot--busy" aria-hidden="true" />{{ text("ai.writing") }}
            </p>
            <template v-else>
                <div v-if="props.versions > 1" class="markdown-ai-review__pager" role="group" :aria-label="text('ai.version', {at: props.version, total: props.versions})">
                    <IconButton size="xs" icon-class="i-lucide-chevron-left" :title="text('ai.previous')" :aria-label="text('ai.previous')" :disabled="props.version <= 1" @click="emit('step', -1)" />
                    <span data-inline-ai-version>{{ props.version }}/{{ props.versions }}</span>
                    <IconButton size="xs" icon-class="i-lucide-chevron-right" :title="text('ai.next')" :aria-label="text('ai.next')" :disabled="props.version >= props.versions" @click="emit('step', 1)" />
                </div>
                <p class="markdown-ai-review__stat" role="status" data-inline-ai-stat>
                    <span class="markdown-ai-review__dot" :class="{'markdown-ai-review__dot--off': !acceptable}" aria-hidden="true" />{{ stat }}
                </p>
                <p v-if="props.cut" class="markdown-ai-review__cut" data-inline-ai-cut>{{ text("ai.cut") }}</p>
            </template>
            <div class="markdown-ai-review__actions">
                <Button v-if="props.streaming" size="sm" variant="secondary" data-inline-ai-stop @click="emit('stop')">{{ text("ai.stop") }}</Button>
                <template v-else>
                    <Button size="sm" variant="ghost" data-inline-ai-reject @click="emit('reject')">{{ text("ai.reject") }}</Button>
                    <Button size="sm" variant="ghost" data-inline-ai-again @click="emit('again')">{{ text("ai.again") }}</Button>
                    <Button size="sm" variant="primary" :disabled="!acceptable" data-inline-ai-accept @click="emit('accept')">{{ text("ai.accept") }}</Button>
                </template>
            </div>
        </div>
        <div v-if="!props.streaming" class="markdown-ai-review__refine">
            <Input v-model="refinement" size="sm" class="min-w-0 flex-1" :placeholder="text('ai.refine')" :aria-label="text('ai.refine')" :maxlength="INLINE_INSTRUCTION_MAX" autocomplete="off" data-inline-ai-refine @keydown="onRefine" />
            <IconButton size="sm" icon-class="i-lucide-corner-down-left" :title="text('ai.refineSend')" :aria-label="text('ai.refineSend')" :disabled="refinement.trim() === ''" @click="send" />
            <Button v-if="props.handoff" size="sm" variant="accent" data-inline-ai-handoff @click="emit('handoff')">{{ text("ai.handoff") }}</Button>
        </div>
        <MarkdownAiFailure v-if="props.failure !== null" :failure="props.failure" @settings="emit('settings', props.failure)" />
    </div>
</template>

<style scoped>
.markdown-ai-review {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding: 9px 14px;
    border-radius: var(--radius-menu);
    box-shadow: var(--glass-rim), 0 1px 2px color-mix(in srgb, var(--shadow-color) 10%, transparent);
}

.markdown-ai-review__top,
.markdown-ai-review__actions,
.markdown-ai-review__pager,
.markdown-ai-review__stat,
.markdown-ai-review__refine {
    display: flex;
    align-items: center;
}

.markdown-ai-review__top {
    flex-wrap: wrap;
    gap: 8px 10px;
}

.markdown-ai-review__pager {
    gap: 2px;
    margin-inline-start: -6px;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

.markdown-ai-review__stat {
    gap: 6px;
    margin: 0;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

.markdown-ai-review__cut {
    margin: 0;
    color: var(--status-warning);
    font-size: var(--text-xs);
}

.markdown-ai-review__dot {
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--status-success);
}

.markdown-ai-review__dot--off {
    background: var(--text-muted);
}

.markdown-ai-review__dot--busy {
    background: var(--accent-main);
    animation: markdown-ai-busy 1.2s var(--ease-layout) infinite alternate;
}

@keyframes markdown-ai-busy {
    to {
        opacity: 0.25;
    }
}

.markdown-ai-review__actions {
    gap: 4px;
    margin-inline-start: auto;
}

.markdown-ai-review__refine {
    gap: 6px;
    padding-top: 8px;
    border-top: 1px solid var(--divider);
}

@media (prefers-reduced-motion: reduce) {
    .markdown-ai-review__dot--busy {
        animation: none;
    }
}

@container (max-width: 520px) {
    .markdown-ai-review__actions {
        width: 100%;
        margin-inline-start: 0;
    }

    .markdown-ai-review__actions > * {
        flex: 1;
    }

    /* 窄到几个按钮一行排不下（手机上目录还开着）时折行，不伸出纸笺。 */
    .markdown-ai-review__actions,
    .markdown-ai-review__refine {
        flex-wrap: wrap;
    }

    .markdown-ai-review__refine > :first-child {
        flex-basis: 96px;
    }
}
</style>
