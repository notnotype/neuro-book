<script setup lang="ts">
/** 一张卡单独摆着时，面板里原处留的那一行（同名 .md）：写着它在外面，点了收回；拿着它停在面板上面时让出和它一样高的地方。 */
import {computed, inject} from "vue";

import {PLOT_CARD_VIEWS} from "../../../shared/sidebar";
import type {PlotCard} from "../../../shared/sidebar";
import {CARD_FRAME, NO_FRAME} from "../../beats/card-frame";
import {CARD_NAMES} from "../../beats/card-places";
import {usePlotText} from "../../text";
import "./chapter-plot.css";

defineOptions({name: "ChapterCardAway"});

const props = withDefaults(defineProps<{
    card: PlotCard;
    /** 它在这里时有多高；0 是没量到过。 */
    height?: number;
}>(), {height: 0});

const text = usePlotText();
const {places} = inject(CARD_FRAME, NO_FRAME);
/** 量不到过（打开面板时它已经在外面）时让出的高：放得下头和两三行。 */
const UNKNOWN = 140;
const gap = computed(() => (places?.returning === props.card ? `${String(props.height > 0 ? props.height : UNKNOWN)}px` : undefined));
</script>

<template>
    <button type="button" class="cca cp-scope nb-ui-focus-ring" :data-returning="gap === undefined ? undefined : ''" :style="{height: gap}" :data-cheat-away="props.card" :data-scene-slot="PLOT_CARD_VIEWS[props.card]" :data-scene-slot-estimated="props.height > 0 ? undefined : ''" @click="places?.set(props.card, false)">
        <span class="cca__words"><b>{{ text(CARD_NAMES[props.card]) }}</b><span>{{ text("cheat.draftAway") }}</span><span class="cca__pull i-lucide-arrow-down-left" aria-hidden="true" /></span>
    </button>
</template>

<style scoped>
.cca {
    display: block;
    width: 100%;
    height: 36px;
    margin-bottom: 10px;
    padding: 0 12px;
    border-radius: 10px;
    background: var(--cp-back);
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--shadow-color) 8%, transparent);
    color: var(--text-muted);
    font-size: 11.5px;
    text-align: start;
    transition: height var(--motion-move) var(--ease-layout), background-color var(--motion-base), box-shadow var(--motion-base), color var(--motion-fast);
}

.cca:hover {
    background: color-mix(in srgb, var(--cp-back) 45%, var(--bg-panel));
    color: var(--text-secondary);
}

.cca__words {
    display: flex;
    height: 36px;
    align-items: center;
    gap: 6px;
    transition: opacity var(--motion-fast);
}

.cca__words b {
    color: var(--text-main);
    font-size: 12px;
    font-weight: 600;
}

.cca__pull {
    width: 12px;
    height: 12px;
    margin-inline-start: auto;
    opacity: 0.55;
    transition: opacity var(--motion-fast), color var(--motion-fast);
}

.cca:hover .cca__pull {
    color: var(--accent-text);
    opacity: 1;
}

/* 让出来的地方：它还拿在手里，这里只有一片浅底和一圈，字先收掉。 */
.cca[data-returning] {
    border-radius: 12px;
    background: color-mix(in srgb, var(--cp-back) 70%, var(--bg-panel));
    box-shadow: inset 0 0 0 1.5px color-mix(in srgb, var(--accent-main) 22%, var(--cp-back));
}

.cca[data-returning] .cca__words {
    opacity: 0;
}
</style>
