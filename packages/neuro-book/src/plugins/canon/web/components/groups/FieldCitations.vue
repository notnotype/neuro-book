<script setup lang="ts">
/** 一个字段的正文引处（同名 .md，docs/specs/canon/author-ui.md 输出 49）：一处一枚小签，点开是那一句原文。没有引处时什么也不画。 */
import {computed, inject, shallowRef} from "vue";

import {Popover} from "@notnotype/nb-ui/components";

import {CITATIONS_KEY} from "../../citations";
import type {Citation} from "../../citations";
import {useCanonText} from "../../text";

const props = defineProps<{
    /** 字段的完整路径（`look.外貌`）。 */
    path: string;
    /** 一行的短资料里：只占一个图标的位置，点开一起列。 */
    compact?: boolean;
}>();

const text = useCanonText();
const read = inject(CITATIONS_KEY, null);
const all = computed(() => read?.(props.path) ?? []);
/** 引处多时只排前几枚，其余收进最后一枚，点开一起列：一段文字下面不长出一墙小签。 */
const SHOWN = 3;
const chips = computed((): readonly {readonly key: string; readonly label: string; readonly quotes: readonly Citation[]}[] => {
    if (props.compact) return all.value.length === 0 ? [] : [{key: "all", label: text("citation.dialog"), quotes: all.value}];
    const single = (all.value.length > SHOWN ? all.value.slice(0, SHOWN - 1) : all.value).map((item, index) => ({key: String(index), label: [text("citation.chip", {index: index + 1}), item.where].filter((part) => part !== "").join(" · "), quotes: [item]}));
    const rest = all.value.slice(single.length);
    return rest.length === 0 ? single : [...single, {key: "rest", label: text("citation.rest", {count: rest.length}), quotes: rest}];
});
const open = shallowRef<{readonly key: string; readonly anchor: HTMLElement} | null>(null);
/** 关上以后留着最后一份，随浮层一起淡出。 */
const shown = shallowRef<readonly Citation[]>([]);
const toggle = (chip: {readonly key: string; readonly quotes: readonly Citation[]}, event: MouseEvent): void => {
    if (open.value?.key === chip.key) {
        open.value = null;
        return;
    }
    shown.value = chip.quotes;
    open.value = {key: chip.key, anchor: event.currentTarget as HTMLElement};
};
</script>

<template>
    <span v-if="chips.length > 0" class="field-citations" :class="props.compact ? 'field-citations--compact' : ''" :data-citations="props.path">
        <button v-for="chip in chips" :key="chip.key" type="button" class="field-citations__chip nb-ui-focus-ring" aria-haspopup="dialog" :aria-label="props.compact ? chip.label : undefined" :title="props.compact ? chip.label : undefined" :aria-expanded="open?.key === chip.key" data-citation @click="toggle(chip, $event)">
            <span class="i-lucide-quote size-3 shrink-0" aria-hidden="true" /><template v-if="!props.compact">{{ chip.label }}</template>
        </button>
        <Popover :open="open !== null" :anchor="open?.anchor ?? null" side="bottom" align="start" content-class="canon-sheet-tone w-[22rem] max-w-[calc(100vw-32px)] max-h-[18rem] overflow-y-auto select-text" :label="text('citation.dialog')" @update:open="(value: boolean) => value || (open = null)">
            <div class="flex flex-col gap-3" data-citation-panel>
                <figure v-for="(item, index) in shown" :key="index" class="m-0">
                    <blockquote class="field-citations__quote">{{ item.quote }}</blockquote>
                    <figcaption v-if="item.where !== ''" class="mt-1 text-right text-[length:var(--text-xs)] text-[var(--text-muted)]">{{ item.where }}</figcaption>
                </figure>
            </div>
        </Popover>
    </span>
</template>

<style scoped>
.field-citations {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-top: 6px;
}
.field-citations--compact {
    flex: none;
    margin-top: 0;
}
.field-citations--compact .field-citations__chip {
    width: 24px;
    justify-content: center;
    padding-inline: 0;
}
.field-citations__chip {
    display: inline-flex;
    height: 24px;
    align-items: center;
    gap: 5px;
    border-radius: 6px;
    background: var(--bg-subtle);
    padding-inline: 8px;
    color: var(--text-secondary);
    font-family: var(--font-ui);
    font-size: 12px;
    line-height: 1;
    white-space: nowrap;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout), outline-color var(--motion-fast) var(--ease-layout);
}
.field-citations__chip:hover,
.field-citations__chip[aria-expanded="true"] {
    background: var(--accent-bg);
    color: var(--accent-text);
}
.field-citations__quote {
    margin: 0;
    color: var(--text-main);
    font-family: var(--font-emphasis);
    font-size: 16px;
    line-height: 1.7;
    white-space: pre-line;
}
</style>
