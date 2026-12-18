<script setup lang="ts">
import {computed} from "vue";

import {Button} from "@notnotype/nb-ui/components";

import type {FeedbackScope} from "cosmos/plugins/digest/shared/contracts";
import {feedCardKey, feedCardTitle} from "cosmos/plugins/workbench-shell/shared/dto";
import type {DeepArticleCard, InteractiveBriefCard, QqTopicCard} from "cosmos/plugins/workbench-shell/shared/dto";

import {useCosmosText} from "../../text";
import {formatCompactCount, formatVideoDuration, safeLocalMediaUrl} from "./platform-meta";
import ReasonTuningPopover from "./ReasonTuningPopover.vue";

const props = defineProps<{
    card: DeepArticleCard | InteractiveBriefCard | QqTopicCard;
    now: number;
    canRate: boolean;
}>();

const emit = defineEmits<{
    open: [event: Event];
    mute: [];
    tune: [payload: {readonly signal: "more" | "less"; readonly scope: FeedbackScope; readonly targetValue?: string}];
    addProfileTopic: [topic: string];
}>();

const text = useCosmosText();

const badgeLabel = computed(() => {
    const card = props.card;
    if (card.kind !== "deep_article") return text.t(`card.${card.kind}`);
    if (card.sourceKind === "bilibili") return text.t("card.bilibili");
    if (card.sourceKind === "x") return text.t("card.x");
    return text.t("card.deep_article");
});

const mediaList = computed<readonly string[]>(() => {
    if (props.card.kind !== "deep_article") return [];
    const list = (props.card.mediaUrls ?? [])
        .map((url) => safeLocalMediaUrl(url))
        .filter((url): url is string => url !== null);
    if (list.length > 0) return list.slice(0, 4);
    const single = safeLocalMediaUrl(props.card.coverUrl);
    return single === null ? [] : [single];
});

const quotedTweet = computed(() => {
    if (props.card.kind !== "deep_article") return null;
    return props.card.platformMeta?.platform === "x" ? (props.card.platformMeta.quotedTweet ?? null) : null;
});

const platformFacts = computed<readonly string[]>(() => {
    if (props.card.kind !== "deep_article" || !props.card.platformMeta) return [];
    const meta = props.card.platformMeta;
    if (meta.platform === "bilibili") {
        const items: string[] = [];
        if (meta.upName) items.push(meta.upName);
        const dur = formatVideoDuration(meta.durationSeconds);
        if (dur !== "") items.push(dur);
        if (meta.views !== null && meta.views !== undefined) {
            items.push(text.t("card.views", {n: formatCompactCount(meta.views, text.locale)}));
        }
        return items;
    }
    if (meta.platform === "x") {
        return [
            meta.authorHandle,
            text.t("card.likes", {n: formatCompactCount(meta.likes, text.locale)}),
            text.t("card.retweets", {n: formatCompactCount(meta.retweets, text.locale)}),
            text.t("card.replies", {n: formatCompactCount(meta.replies, text.locale)}),
        ];
    }
    return [];
});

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
const isRead = computed(() => props.card.kind === "deep_article" && props.card.isRead === true);
const clusterInfo = computed(() => {
    if (props.card.kind !== "deep_article" || !props.card.cluster || props.card.cluster.count <= 1) return null;
    const platforms = props.card.cluster.sourceKinds
        .map((kind) => text.t(`rec.platform.${kind}`))
        .join(" / ");
    return {
        count: props.card.cluster.count,
        platforms,
    };
});
</script>

<template>
    <article
        class="cosmos-card flex cursor-pointer flex-col gap-[var(--cosmos-card-gap,12px)] p-[var(--cosmos-card-pad,20px)]"
        :data-cosmos-card="feedCardKey(props.card)"
        :data-read="isRead || undefined"
        @click="(event) => emit('open', event)"
    >
        <div class="flex items-center gap-2">
            <span class="cosmos-pill font-semibold" :class="props.card.kind === 'qq_topic' ? 'cosmos-pill-clay' : 'cosmos-pill-pine'">{{ badgeLabel }}</span>
            <span v-if="isRead" class="cosmos-pill" data-cosmos-read-badge>{{ text.t("rec.readBadge") }}</span>
            <span class="ml-auto truncate text-[length:var(--text-2xs)]" style="color: var(--text-muted);">{{ meta }}</span>
        </div>

        <img
            v-if="mediaList.length === 1"
            :src="mediaList[0]"
            alt=""
            loading="lazy"
            class="aspect-[16/9.5] w-full rounded-[13px] object-cover"
            data-cosmos-cover
        >
        <div v-else-if="mediaList.length > 1" class="grid grid-cols-2 gap-1.5 overflow-hidden rounded-[13px]" data-cosmos-cover>
            <img
                v-for="src in mediaList"
                :key="src"
                :src="src"
                alt=""
                loading="lazy"
                class="h-28 w-full rounded-[9px] object-cover"
            >
        </div>

        <h3 class="cosmos-serif text-[length:var(--cosmos-card-title,18.5px)] leading-[1.42]">
            <button type="button" class="text-left" data-cosmos-card-title @click.stop="(event) => emit('open', event)">{{ feedCardTitle(props.card) }}</button>
        </h3>
        <p v-if="props.card.summary" class="line-clamp-3 text-[length:var(--cosmos-card-summary,14.5px)] leading-[1.68]" style="color: var(--text-secondary);">{{ props.card.summary }}</p>

        <div v-if="quotedTweet !== null" class="flex flex-col gap-1 rounded-[12px] border border-[var(--cosmos-line)] p-2.5 text-xs" style="background: var(--bg-subtle);" data-cosmos-quoted-preview>
            <span class="font-semibold" style="color: var(--text-main);">{{ text.t("card.quoted", {author: `${quotedTweet.authorName} ${quotedTweet.authorHandle}`}) }}</span>
            <p class="line-clamp-2 leading-relaxed" style="color: var(--text-secondary);">{{ quotedTweet.text }}</p>
        </div>

        <div v-if="props.card.kind === 'qq_topic'" class="flex flex-wrap gap-1.5 rounded-[12px] p-2.5" style="background: var(--bg-subtle);">
            <span class="cosmos-pill cosmos-pill-clay">{{ props.card.term }}</span>
            <span class="cosmos-pill">{{ text.t("card.messages", {n: props.card.messageCount}) }}</span>
            <span class="cosmos-pill">{{ text.t("card.participants", {n: props.card.participantCount}) }}</span>
        </div>
        <div v-else-if="platformFacts.length > 0" class="flex flex-wrap gap-1.5">
            <span v-for="fact in platformFacts" :key="fact" class="cosmos-pill tabular-nums">{{ fact }}</span>
        </div>

        <ReasonTuningPopover
            v-if="props.card.kind === 'deep_article'"
            :card="props.card"
            :can-rate="props.canRate"
            @tune="(payload) => emit('tune', payload)"
            @add-profile-topic="(topic) => emit('addProfileTopic', topic)"
        />

        <button
            v-if="clusterInfo !== null"
            type="button"
            class="cosmos-cluster-pill self-start"
            data-cosmos-cluster-badge
            @click.stop="(event) => emit('open', event)"
        >
            <span class="i-lucide-layers size-3.5 shrink-0" style="color: var(--accent-text);" aria-hidden="true" />
            <span>{{ text.t("rec.clusterBadge", {n: clusterInfo.count, platforms: clusterInfo.platforms}) }}</span>
        </button>

        <div class="mt-auto flex items-center gap-2 pt-1">
            <span v-if="props.card.kind === 'deep_article'" class="text-[length:var(--text-2xs)]" style="color: var(--text-muted);">{{ text.t("card.minutes", {n: props.card.readMinutes}) }}</span>
            <span class="ml-auto flex items-center gap-1.5">
                <Button v-if="props.canRate" size="sm" variant="ghost" data-cosmos-mute @click.stop="emit('mute')">{{ text.t("card.less") }}</Button>
                <Button size="sm" variant="subtle" data-cosmos-open @click.stop="(event: MouseEvent) => emit('open', event)">{{ openLabel }}</Button>
            </span>
        </div>
    </article>
</template>
