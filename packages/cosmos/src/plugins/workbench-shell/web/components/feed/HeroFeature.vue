<script setup lang="ts">
import {computed} from "vue";

import {Button} from "@notnotype/nb-ui/components";

import {feedCardKey, feedCardTitle} from "cosmos/plugins/workbench-shell/shared/dto";
import type {DeepArticleCard, InteractiveBriefCard} from "cosmos/plugins/workbench-shell/shared/dto";

import coverRust from "../../assets/cover-rust.webp";
import {useCosmosText} from "../../text";

const props = defineProps<{
    card: DeepArticleCard | InteractiveBriefCard;
    now: number;
    canRate: boolean;
}>();

const emit = defineEmits<{
    open: [event: Event];
    mute: [];
}>();

const text = useCosmosText();

const facts = computed(() => {
    const card = props.card;
    if (card.kind === "interactive_brief") return [text.t("card.interactive_brief"), text.ago(card.createdAt, props.now)];
    return [
        card.sourceName,
        ...(card.publishedAt === null ? [] : [text.ago(card.publishedAt, props.now)]),
        text.t("card.minutes", {n: card.readMinutes}),
        ...card.reasons,
    ];
});
const cover = computed(() => (props.card.kind === "deep_article" && props.card.cover === "rust" ? coverRust : null));
</script>

<template>
    <article class="cosmos-card flex cursor-pointer flex-col gap-4 overflow-hidden !rounded-[var(--cosmos-radius-hero)] p-8 max-[1240px]:p-6" :data-cosmos-card="feedCardKey(props.card)" data-cosmos-hero @click="(event) => emit('open', event)">
        <div class="flex items-center gap-2 text-xs">
            <span class="cosmos-pill cosmos-pill-clay font-semibold">{{ text.t(`card.${props.card.kind}`) }}</span>
        </div>
        <img v-if="cover !== null" :src="cover" alt="" class="h-40 w-full rounded-[var(--radius-panel)] object-cover">
        <!-- 没有封面图时在同一位置画版面水印，标题落点不随有没有图而变 -->
        <div v-else class="h-40 w-full shrink-0 overflow-hidden rounded-[var(--radius-panel)]" style="background: var(--bg-subtle);" aria-hidden="true">
            <svg class="ml-auto block h-full opacity-[0.16]" viewBox="0 0 200 160" fill="none" stroke="var(--accent-main)">
                <path d="M20 20h160v120H20zM20 60h160M70 60v80M120 60v80M20 100h160M45 20v40" />
                <circle cx="120" cy="100" r="28" />
            </svg>
        </div>
        <h2 class="cosmos-serif relative text-[29px] leading-[1.32] max-[1240px]:text-2xl">
            <button type="button" class="text-left" data-cosmos-card-title @click.stop="(event) => emit('open', event)">{{ feedCardTitle(props.card) }}</button>
        </h2>
        <p v-if="props.card.summary" class="relative text-[14.5px] leading-[1.75]" style="color: var(--text-secondary);">{{ props.card.summary }}</p>
        <div class="relative mt-auto flex flex-wrap items-center gap-2 pt-2">
            <span v-for="fact in facts" :key="fact" class="cosmos-pill">{{ fact }}</span>
            <span class="ml-auto flex items-center gap-2">
                <Button v-if="props.canRate" size="sm" variant="ghost" data-cosmos-mute @click.stop="emit('mute')">{{ text.t("card.less") }}</Button>
                <Button size="sm" variant="primary" data-cosmos-open @click.stop="(event: MouseEvent) => emit('open', event)">{{ text.t("card.expand") }}</Button>
            </span>
        </div>
    </article>
</template>
