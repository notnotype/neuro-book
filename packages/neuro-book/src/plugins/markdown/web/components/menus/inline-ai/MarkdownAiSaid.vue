<script setup lang="ts">
/** 前面说过的话（同名 .md）：往回看、拿走写出来的字、换个话题。 */
import {Button, CopyButton} from "@notnotype/nb-ui/components";
import {nextTick, onMounted, useTemplateRef} from "vue";

import type {InlineSaid} from "nbook/plugins/inline-ai/shared/contracts";
import {usePluginText} from "nbook/shared/use-plugin-text";

import type zhCN from "../../../../locales/zh-CN.json";

const props = defineProps<{
    /** 说完了的，按先后。 */
    said: readonly InlineSaid[];
    /** 正在写、有话排着时不能换话题。 */
    renewable: boolean;
}>();
const emit = defineEmits<{(event: "renew"): void}>();
const text = usePluginText<typeof zhCN>("nbook.markdown");

const askedOf = (item: InlineSaid): string => item.text.trim() || text(item.task === "rewrite" ? "ai.talk.plain" : "ai.byPlanInsert");
const quoteOf = (item: InlineSaid): string => item.places.filter(({quote}) => quote !== "").map(({quote}) => `“${quote}”`).join(" ");
const writtenOf = (item: InlineSaid): string => item.places.flatMap((place) => place.text ?? []).join("\n\n");
const outcomeOf = (item: InlineSaid): string => writtenOf(item).replace(/\s+/gu, " ") || text(item.state === "stopped" ? "ai.talk.stopped" : "ai.talk.failed");

// 最近说的在最下面，打开就看得到。
const list = useTemplateRef<HTMLElement>("list");
onMounted(async () => {
    await nextTick();
    if (list.value !== null) list.value.scrollTop = list.value.scrollHeight;
});
</script>

<template>
    <section class="markdown-ai-said" :aria-label="text('ai.talk.label')" data-inline-ai-said>
        <header class="markdown-ai-said__head">
            <span>{{ text("ai.talk.label") }}</span>
            <Button size="xs" variant="ghost" icon-class="i-lucide-message-square-plus" :disabled="!props.renewable" data-inline-ai-renew @click="emit('renew')">{{ text("ai.talk.renew") }}</Button>
        </header>
        <ol ref="list" class="markdown-ai-said__list">
            <li v-for="item in props.said" :key="item.id" class="markdown-ai-said__item" data-inline-ai-said-item>
                <p class="markdown-ai-said__asked">{{ askedOf(item) }}<span v-if="quoteOf(item) !== ''" class="markdown-ai-said__quote">{{ quoteOf(item) }}</span></p>
                <div class="markdown-ai-said__back">
                    <p class="markdown-ai-said__written" :data-empty="writtenOf(item) === '' ? '' : undefined" :title="writtenOf(item)">{{ outcomeOf(item) }}</p>
                    <CopyButton v-if="writtenOf(item) !== ''" class="markdown-ai-said__copy" :text="writtenOf(item)" icon-only />
                </div>
            </li>
        </ol>
    </section>
</template>

<style scoped>
.markdown-ai-said {
    display: flex;
    min-height: 0;
    flex-direction: column;
    box-shadow: inset 0 -1px 0 color-mix(in srgb, var(--text-main) 7%, transparent);
}

.markdown-ai-said__head {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: space-between;
    padding: 7px 8px 3px 14px;
    color: var(--text-muted);
    font-size: 12px;
    line-height: 24px;
}

.markdown-ai-said__list {
    display: flex;
    max-height: 208px;
    flex-direction: column;
    gap: 10px;
    overflow-y: auto;
    margin: 0;
    padding: 3px 14px 11px;
    list-style: none;
    scrollbar-color: color-mix(in srgb, var(--text-main) 18%, transparent) transparent;
    scrollbar-width: thin;
}

.markdown-ai-said__item {
    min-width: 0;
}

.markdown-ai-said__asked,
.markdown-ai-said__written {
    overflow: hidden;
    margin: 0;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.markdown-ai-said__asked {
    color: var(--text-main);
    font-size: 13px;
    line-height: 20px;
}

.markdown-ai-said__quote {
    margin-inline-start: 8px;
    color: var(--text-muted);
    font-family: var(--font-prose, var(--font-serif));
    font-size: 12px;
}

.markdown-ai-said__back {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 6px;
}

.markdown-ai-said__written {
    min-width: 0;
    flex: 0 1 auto;
    color: var(--text-secondary);
    font-family: var(--font-prose, var(--font-serif));
    font-size: 12.5px;
    line-height: 20px;
}

.markdown-ai-said__written[data-empty] {
    color: var(--text-muted);
    font-family: inherit;
    font-size: 12px;
}

.markdown-ai-said__copy {
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.markdown-ai-said__item:is(:hover, :focus-within) .markdown-ai-said__copy {
    opacity: 1;
}

@media (hover: none) {
    .markdown-ai-said__copy {
        opacity: 1;
    }
}
</style>
