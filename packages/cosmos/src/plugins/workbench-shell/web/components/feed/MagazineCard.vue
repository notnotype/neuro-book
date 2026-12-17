<script setup lang="ts">
import {computed} from "vue";

import {Button} from "@notnotype/nb-ui/components";

import {feedCardKey, feedCardTitle} from "cosmos/plugins/workbench-shell/shared/dto";
import type {DeepArticleCard, InteractiveBriefCard, QqTopicCard} from "cosmos/plugins/workbench-shell/shared/dto";

import {useCosmosText} from "../../text";

const props = defineProps<{
    card: DeepArticleCard | InteractiveBriefCard | QqTopicCard;
    now: number;
    canRate: boolean;
}>();

const emit = defineEmits<{
    open: [event: Event];
    mute: [];
}>();

const text = useCosmosText();

const meta = computed(() => {
    const card = props.card;
    switch (card.kind) {
        case "deep_article":
            return [card.sourceName, ...(card.publishedAt === null ? [] : [text.ago(card.publishedAt, props.now)])].join(" · ");
        case "interactive_brief":
            return text.ago(card.createdAt, props.now);
        case "qq_topic":
            return card.groups.join(" · ");
    }
});
const openLabel = computed(() => text.t(props.card.kind === "deep_article" ? "card.read" : props.card.kind === "interactive_brief" ? "card.openBrief" : "card.openTopic"));
</script>

<template>
    <article class="cosmos-card flex cursor-pointer flex-col gap-3 p-6" :data-cosmos-card="feedCardKey(props.card)" @click="(event) => emit('open', event)">
        <div class="flex items-center gap-2">
            <span class="cosmos-pill font-semibold" :class="props.card.kind === 'qq_topic' ? 'cosmos-pill-clay' : 'cosmos-pill-pine'">{{ text.t(`card.${props.card.kind}`) }}</span>
            <span class="ml-auto truncate text-[length:var(--text-2xs)]" style="color: var(--text-muted);">{{ meta }}</span>
        </div>
        <h3 class="cosmos-serif text-xl leading-[1.45]">
            <button type="button" class="text-left" data-cosmos-card-title @click.stop="(event) => emit('open', event)">{{ feedCardTitle(props.card) }}</button>
        </h3>
        <p v-if="props.card.summary" class="line-clamp-3 text-[13.5px] leading-[1.75]" style="color: var(--text-secondary);">{{ props.card.summary }}</p>
        <div v-if="props.card.kind === 'qq_topic'" class="flex flex-wrap gap-1.5 rounded-[var(--radius-panel)] p-2.5" style="background: var(--bg-subtle);">
            <span class="cosmos-pill cosmos-pill-clay">{{ props.card.term }}</span>
            <span class="cosmos-pill">{{ text.t("card.messages", {n: props.card.messageCount}) }}</span>
            <span class="cosmos-pill">{{ text.t("card.participants", {n: props.card.participantCount}) }}</span>
        </div>
        <div v-else-if="props.card.kind === 'deep_article' && props.card.reasons.length > 0" class="flex flex-wrap gap-1.5">
            <span v-for="entry in props.card.reasons" :key="entry" class="cosmos-pill">{{ entry }}</span>
        </div>
        <div class="mt-auto flex items-center gap-2 pt-1">
            <span v-if="props.card.kind === 'deep_article'" class="text-[length:var(--text-2xs)]" style="color: var(--text-muted);">{{ text.t("card.minutes", {n: props.card.readMinutes}) }}</span>
            <span class="ml-auto flex items-center gap-2">
                <Button v-if="props.canRate" size="sm" variant="ghost" data-cosmos-mute @click.stop="emit('mute')">{{ text.t("card.less") }}</Button>
                <Button size="sm" variant="subtle" data-cosmos-open @click.stop="(event: MouseEvent) => emit('open', event)">{{ openLabel }}</Button>
            </span>
        </div>
    </article>
</template>
