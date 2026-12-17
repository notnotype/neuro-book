<script setup lang="ts">
import type {VocabReviewChoice, VocabTodayView} from "cosmos/plugins/workbench-shell/shared/dto";

import {useCosmosText} from "../../text";
import VocabFlipCard from "../feed/VocabFlipCard.vue";

const props = defineProps<{
    today: VocabTodayView;
    index: number;
    flipped: boolean;
    saved: string;
    busy: boolean;
}>();

const emit = defineEmits<{
    flip: [flipped: boolean];
    next: [];
    review: [choice: VocabReviewChoice];
}>();

const text = useCosmosText();
</script>

<template>
    <article class="flex flex-col gap-6">
        <header class="flex flex-wrap items-center gap-2">
            <h2 class="cosmos-serif mr-auto text-[29px]">{{ text.t("channel.vocab_app") }}</h2>
            <span class="cosmos-pill cosmos-pill-clay">{{ text.t("vocab.due", {n: props.today.dueCount}) }}</span>
            <span class="cosmos-pill">{{ text.t("vocab.fresh", {n: props.today.newCount}) }}</span>
            <span class="cosmos-pill cosmos-pill-pine">{{ text.t("vocab.mastered", {n: props.today.masteredCount, total: props.today.total}) }}</span>
        </header>
        <section data-toc-section="card">
            <VocabFlipCard wide :today="props.today" :index="props.index" :flipped="props.flipped" :saved="props.saved" :busy="props.busy" @flip="(flipped) => emit('flip', flipped)" @next="emit('next')" @review="(choice) => emit('review', choice)" />
        </section>
        <section class="flex flex-col gap-2" data-toc-section="list">
            <ul class="flex flex-col gap-1.5">
                <li v-for="(card, position) in props.today.cards" :key="card.term" class="flex items-center gap-3 rounded-[var(--radius-panel)] px-3 py-2.5 transition-colors duration-[var(--motion-base)]" :style="{background: position === props.index ? 'var(--accent-bg)' : 'var(--bg-subtle)'}">
                    <span class="cosmos-serif w-40 shrink-0 truncate">{{ card.term }}</span>
                    <span class="min-w-0 flex-1 truncate text-[13px]" style="color: var(--text-secondary);">{{ card.meaning }}</span>
                    <span class="cosmos-pill tabular-nums">{{ text.t("vocab.level", {n: card.level}) }}</span>
                </li>
            </ul>
        </section>
    </article>
</template>
