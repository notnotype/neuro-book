<script setup lang="ts">
/** 基因与风格（同名 .md）：关系线与口吻各选一个、机制可以叠加；再点一次取消。`strip` 是一行排开，`rows` 是一类一行。 */
import type {Draft} from "../draft";
import {DEVICES, RELATIONS, TONES} from "../seeds/genres";
import {useBookOpeningText} from "../text";

defineOptions({name: "GeneBar"});

const props = defineProps<{draft: Pick<Draft, "relation" | "devices" | "tone">; layout: "strip" | "rows"}>();
const emit = defineEmits<{change: [genes: Pick<Draft, "relation" | "devices" | "tone">]}>();
const text = useBookOpeningText();

function toggle(patch: Partial<Pick<Draft, "relation" | "devices" | "tone">>): void {
    const {relation, devices, tone} = props.draft;
    emit("change", {relation, devices, tone, ...patch});
}
</script>

<template>
    <div class="genes" :class="layout" role="group" :aria-label="text('genes.title')" data-genes>
        <div class="kind" role="group" :aria-label="text('genes.relationTitle')">
            <span class="kind-name" aria-hidden="true">{{ text("genes.relationTitle") }}</span>
            <div class="chips">
                <button v-for="id in RELATIONS" :key="id" type="button" class="chip nb-ui-focus-ring-offset" :aria-pressed="draft.relation === id" :data-gene="id" @click="toggle({relation: draft.relation === id ? null : id})">{{ text(`genes.relation.${id}`) }}</button>
            </div>
        </div>
        <div class="kind" role="group" :aria-label="text('genes.deviceTitle')">
            <span class="kind-name" aria-hidden="true">{{ text("genes.deviceTitle") }}</span>
            <div class="chips">
                <button v-for="id in DEVICES" :key="id" type="button" class="chip nb-ui-focus-ring-offset" :aria-pressed="draft.devices.includes(id)" :data-gene="id" @click="toggle({devices: draft.devices.includes(id) ? draft.devices.filter((item) => item !== id) : [...draft.devices, id]})">{{ text(`genes.device.${id}`) }}</button>
            </div>
        </div>
        <div class="kind" role="group" :aria-label="text('genes.toneTitle')">
            <span class="kind-name" aria-hidden="true">{{ text("genes.toneTitle") }}</span>
            <div class="chips">
                <button v-for="id in TONES" :key="id" type="button" class="chip nb-ui-focus-ring-offset" :aria-pressed="draft.tone === id" :data-gene="id" @click="toggle({tone: draft.tone === id ? null : id})">{{ text(`genes.tone.${id}`) }}</button>
            </div>
        </div>
    </div>
</template>

<style scoped>
.genes.strip {
    display: flex;
    justify-content: safe center;
    gap: var(--space-7);
    padding: 4px var(--space-6);
    overflow-x: auto;
    scrollbar-width: none;
}

.strip .kind {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--space-4);
}

.genes.rows {
    display: grid;
    gap: var(--space-4);
}

.rows .kind {
    display: grid;
    grid-template-columns: 64px minmax(0, 1fr);
    align-items: baseline;
}

.kind-name {
    color: var(--text-muted);
    font-size: var(--text-xs);
    white-space: nowrap;
}

.strip .kind-name {
    text-shadow: 0 0 4px var(--bg-main), 0 0 8px var(--bg-main);
}

.chips {
    display: flex;
    gap: 2px;
}

.rows .chips {
    flex-wrap: wrap;
}

.chip {
    height: 28px;
    padding: 0 10px;
    border: 1px solid transparent;
    border-radius: 999px;
    background: transparent;
    color: var(--text-secondary);
    font-size: var(--text-sm);
    line-height: 26px;
    white-space: nowrap;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-spring), color var(--motion-fast) var(--ease-spring), transform var(--motion-fast) var(--ease-spring);
}

.strip .chip[aria-pressed="false"] {
    text-shadow: 0 0 4px var(--bg-main), 0 0 8px var(--bg-main);
}

.chip:hover {
    background: var(--bg-hover);
    color: var(--text-main);
}

.chip:active {
    transform: scale(0.95);
}

.chip[aria-pressed="true"] {
    border-color: var(--border-accent);
    background: var(--accent-bg);
    color: var(--accent-text);
    font-weight: var(--weight-strong);
}

@media (prefers-reduced-motion: reduce) {
    .chip {
        transition: none;
    }

    .chip:active {
        transform: none;
    }
}
</style>
