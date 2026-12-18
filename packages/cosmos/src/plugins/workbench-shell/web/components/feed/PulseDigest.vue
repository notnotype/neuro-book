<script setup lang="ts">
import {feedCardKey, feedCardTitle} from "cosmos/plugins/workbench-shell/shared/dto";
import type {FeedCard} from "cosmos/plugins/workbench-shell/shared/dto";

import {useCosmosText} from "../../text";

const props = defineProps<{
    cards: ReadonlyArray<FeedCard>;
}>();

const emit = defineEmits<{
    open: [card: FeedCard, event: Event];
}>();

const text = useCosmosText();
</script>

<template>
    <section class="cosmos-card flex flex-col gap-1.5 p-5" data-cosmos-pulse>
        <h3 class="mb-1 text-xs font-semibold" style="color: var(--text-muted);">{{ text.t("front.pulse") }}</h3>
        <button
            v-for="card in props.cards"
            :key="feedCardKey(card)"
            type="button"
            class="flex w-full items-center gap-2.5 rounded-[var(--radius-control)] px-1.5 py-1.5 text-left transition-colors duration-[var(--motion-fast)] hover:bg-[var(--bg-hover)]"
            data-cosmos-card
            data-cosmos-pulse-entry
            @click="(event) => emit('open', card, event)"
        >
            <span class="cosmos-pill shrink-0" :class="card.kind === 'qq_topic' ? 'cosmos-pill-clay' : 'cosmos-pill-pine'">{{ text.t(`tab.${card.kind}`) }}</span>
            <span class="min-w-0 flex-1 truncate text-[length:var(--cosmos-body-sm)]">{{ feedCardTitle(card) }}</span>
        </button>
    </section>
</template>
