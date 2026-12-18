<script setup lang="ts">
import {computed} from "vue";

import {Button} from "@notnotype/nb-ui/components";

import {feedCardKey, feedCardTitle} from "cosmos/plugins/workbench-shell/shared/dto";
import type {DeepArticleCard, InteractiveBriefCard} from "cosmos/plugins/workbench-shell/shared/dto";

import coverRust from "../../assets/cover-rust.webp";
import {useCosmosText} from "../../text";
import {formatCompactCount, formatVideoDuration, safeLocalMediaUrl} from "./platform-meta";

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

const badgeLabel = computed(() => {
    const card = props.card;
    if (card.kind !== "deep_article") return text.t(`card.${card.kind}`);
    if (card.sourceKind === "bilibili") return text.t("card.bilibili");
    if (card.sourceKind === "x") return text.t("card.x");
    return text.t("card.deep_article");
});

const cover = computed(() => {
    if (props.card.kind !== "deep_article") return null;
    const local = safeLocalMediaUrl(props.card.coverUrl);
    if (local !== null) return local;
    return props.card.cover === "rust" ? coverRust : null;
});

const quotedTweet = computed(() => {
    if (props.card.kind !== "deep_article") return null;
    return props.card.platformMeta?.platform === "x" ? (props.card.platformMeta.quotedTweet ?? null) : null;
});

const facts = computed(() => {
    const card = props.card;
    if (card.kind === "interactive_brief") return [text.t("card.interactive_brief"), text.ago(card.createdAt, props.now)];
    const items: string[] = [card.sourceName];
    if (card.authorHandle) items.push(card.authorHandle);
    else if (card.authorName) items.push(card.authorName);
    if (card.platformMeta?.platform === "bilibili") {
        const dur = formatVideoDuration(card.platformMeta.durationSeconds);
        if (dur !== "") items.push(dur);
        if (card.platformMeta.views !== null && card.platformMeta.views !== undefined) {
            items.push(text.t("card.views", {n: formatCompactCount(card.platformMeta.views, text.locale)}));
        }
    } else if (card.platformMeta?.platform === "x") {
        items.push(text.t("card.likes", {n: formatCompactCount(card.platformMeta.likes, text.locale)}));
        items.push(text.t("card.retweets", {n: formatCompactCount(card.platformMeta.retweets, text.locale)}));
    } else {
        items.push(text.t("card.minutes", {n: card.readMinutes}));
    }
    if (card.publishedAt !== null) items.push(text.ago(card.publishedAt, props.now));
    items.push(...card.reasons);
    return items;
});
</script>

<template>
    <article class="cosmos-card flex cursor-pointer flex-col gap-3.5 overflow-hidden !rounded-[var(--cosmos-radius-hero,20px)] p-6 max-[1240px]:p-5" :data-cosmos-card="feedCardKey(props.card)" data-cosmos-hero @click="(event) => emit('open', event)">
        <div class="flex items-center gap-2 text-xs">
            <span class="cosmos-pill cosmos-pill-clay font-semibold">{{ badgeLabel }}</span>
        </div>
        <div
            v-if="cover !== null"
            class="flex aspect-[16/9] max-h-[320px] w-full items-center justify-center overflow-hidden rounded-[14px] border border-[var(--cosmos-line)]"
            style="background: var(--bg-subtle);"
        >
            <img
                :src="cover"
                alt=""
                loading="lazy"
                class="size-full object-contain object-center"
                data-cosmos-cover
            >
        </div>
        <h2 class="cosmos-serif relative text-[24px] leading-[1.34] max-[1240px]:text-[21px]">
            <button type="button" class="text-left" data-cosmos-card-title @click.stop="(event) => emit('open', event)">{{ feedCardTitle(props.card) }}</button>
        </h2>
        <p v-if="props.card.summary" class="relative line-clamp-3 text-[14px] leading-[1.72]" style="color: var(--text-secondary);">{{ props.card.summary }}</p>
        <div v-if="quotedTweet !== null" class="flex flex-col gap-1 rounded-[13px] border border-[var(--cosmos-line)] p-3 text-xs" style="background: var(--bg-subtle);" data-cosmos-quoted-preview>
            <span class="font-semibold" style="color: var(--text-main);">{{ text.t("card.quoted", {author: `${quotedTweet.authorName} ${quotedTweet.authorHandle}`}) }}</span>
            <p class="line-clamp-2 leading-relaxed" style="color: var(--text-secondary);">{{ quotedTweet.text }}</p>
        </div>
        <div class="relative mt-auto flex flex-wrap items-center gap-2 pt-1.5">
            <span v-for="fact in facts" :key="fact" class="cosmos-pill tabular-nums">{{ fact }}</span>
            <span class="ml-auto flex items-center gap-2">
                <Button v-if="props.canRate" size="sm" variant="ghost" data-cosmos-mute @click.stop="emit('mute')">{{ text.t("card.less") }}</Button>
                <Button size="sm" variant="primary" data-cosmos-open @click.stop="(event: MouseEvent) => emit('open', event)">{{ text.t("card.expand") }}</Button>
            </span>
        </div>
    </article>
</template>
