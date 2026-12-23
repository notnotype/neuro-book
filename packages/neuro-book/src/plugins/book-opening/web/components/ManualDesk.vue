<script setup lang="ts">
/** 直接手填（同名 .md）：书名加四空，写在一张纸上。与四幕共用一份草稿，来回切换都接得上。 */
import {Button, Textarea} from "@notnotype/nb-ui/components";
import {computed, ref, useId, watch} from "vue";

import {TITLE_MAX, writeField, writeFirstRule} from "../draft";
import type {Opening} from "../opening";
import {useBookOpeningText} from "../text";

defineOptions({name: "ManualDesk"});

const props = defineProps<{opening: Opening}>();
const emit = defineEmits<{land: []}>();
const text = useBookOpeningText();
const id = useId();
const root = ref<HTMLElement | null>(null);
const draft = computed(() => props.opening.draft);
const refusal = computed(() => props.opening.refusal.value);
const SLOTS = ["hero", "foe", "rule", "stakes"] as const;
const value = (slot: (typeof SLOTS)[number]): string => (slot === "rule" ? draft.value.rules[0]?.text ?? "" : draft.value.fields[slot].text);

function write(slot: (typeof SLOTS)[number], words: string): void {
    if (slot === "rule") writeFirstRule(props.opening.draft, words);
    else writeField(props.opening.draft, slot, words);
}
function title(words: string): void {
    props.opening.clearRefusal();
    writeField(props.opening.draft, "title", words.replaceAll("\n", ""));
}
watch(refusal, (value) => {
    if (value?.field === "title") root.value?.querySelector<HTMLElement>("[data-manual-title]")?.focus();
});
</script>

<template>
    <section ref="root" class="manual" :aria-label="text('manual.heading')" data-manual>
        <div class="paper nb-surface-paper">
            <div class="title-row">
                <Textarea class="title" variant="bare" autosize :rows="1" :min-rows="1" :max-rows="2" line-height="1.35" :maxlength="TITLE_MAX" :model-value="draft.fields.title.text" :placeholder="text('shell.untitled')" :aria-label="text('field.title')" :invalid="refusal?.field === 'title'" data-manual-title @update:model-value="title" />
            </div>
            <div class="slots">
                <div v-for="slot in SLOTS" :key="slot" class="slot" :data-manual-slot="slot">
                    <label :for="`${id}-${slot}`" class="slot-name">{{ text(`field.${slot}`) }}</label>
                    <Textarea :id="`${id}-${slot}`" class="slot-text" variant="bare" autosize :rows="3" :min-rows="3" :max-rows="9" line-height="1.75" :maxlength="500" :model-value="value(slot)" :placeholder="text(`field.${slot}Hint`)" @update:model-value="write(slot, $event)" />
                </div>
            </div>
            <div class="foot">
                <p v-if="refusal !== null" class="refusal" role="alert" data-opening-refusal>{{ refusal.message }}</p>
                <Button class="land" size="lg" variant="primary" :loading="opening.creating.value" data-opening-land @click="emit('land')">{{ opening.creating.value ? text("cast.landing") : text("manual.land") }}</Button>
            </div>
        </div>
    </section>
</template>

<style scoped>
.manual {
    container: manual / inline-size;
    display: flex;
    height: 100%;
    padding: 24px 16px;
    overflow-y: auto;
}

.paper {
    width: 100%;
    max-width: 860px;
    margin: auto;
    padding: 36px 40px 28px;
    border-radius: var(--radius-dialog);
}

.title-row {
    padding-bottom: var(--space-6);
    border-bottom: 1px solid var(--divider);
}

.title-row :deep(textarea.title) {
    font-family: var(--font-display);
    font-size: 28px;
}

.slots {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
}

.slot {
    display: grid;
    align-content: start;
    gap: var(--space-3);
    padding: var(--space-7) var(--space-7) var(--space-6) 0;
}

.slot:nth-child(even) {
    padding-right: 0;
    padding-left: var(--space-7);
}

.slot:nth-child(n + 3) {
    border-top: 1px solid var(--divider);
}

.slot-name {
    color: var(--text-secondary);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
}

.slot :deep(textarea.slot-text) {
    font-size: var(--text-md);
}

.manual :deep(textarea:focus-visible) {
    box-shadow: 0 1px 0 var(--border-accent);
}

.foot {
    display: flex;
    align-items: center;
    gap: var(--space-6);
    padding-top: var(--space-6);
    border-top: 1px solid var(--divider);
}

.refusal {
    margin: 0;
    color: var(--status-danger);
    font-size: var(--text-sm);
}

.land {
    margin-left: auto;
}

@container manual (max-width: 640px) {
    .paper {
        padding: 24px 20px 20px;
    }

    .slots {
        grid-template-columns: minmax(0, 1fr);
    }

    .slot,
    .slot:nth-child(even) {
        padding: var(--space-6) 0;
    }

    .slot:nth-child(n + 2) {
        border-top: 1px solid var(--divider);
    }

    .foot {
        flex-wrap: wrap;
    }

    .land {
        width: 100%;
    }
}
</style>
