<script setup lang="ts">
import {computed, onMounted, ref, watch} from "vue";

import type {FeedLayoutEmits, FeedLayoutProps} from "../../../shared/contracts";
import {feedCardKey} from "../../../shared/dto";
import type {DeepArticleCard, FeedCard, InteractiveBriefCard} from "../../../shared/dto";
import {useCosmosText} from "../../text";
import {cardOrigin} from "./card-origin";
import HeroFeature from "./HeroFeature.vue";
import MagazineCard from "./MagazineCard.vue";
import PulseDigest from "./PulseDigest.vue";
import VocabFlipCard from "./VocabFlipCard.vue";

const props = defineProps<FeedLayoutProps>();
const emit = defineEmits<FeedLayoutEmits>();
const text = useCosmosText();

// “几分钟前”以版面画出来那一刻为准：切频道、刷新都会重画。
const now = ref(Date.now());
onMounted(() => {
    now.value = Date.now();
});

const hero = computed(() =>
    props.channel === "all"
        ? (props.cards.find((card): card is DeepArticleCard | InteractiveBriefCard => card.kind === "deep_article" || card.kind === "interactive_brief") ?? null)
        : null,
);
const vocabCard = computed(() => props.cards.find((card) => card.kind === "vocab_app") ?? null);
// 词卡放宽幅：词卡频道里，以及头版没有焦点稿、右栏不存在的时候。
const wideVocab = computed(() => vocabCard.value !== null && (props.channel === "vocab_app" || (props.channel === "all" && hero.value === null)));
const stories = computed(() => props.cards.filter((card): card is Exclude<FeedCard, {kind: "vocab_app"}> => card.kind !== "vocab_app" && card !== hero.value));
const pulse = computed(() => props.allCards.filter((card) => card.kind !== "vocab_app" && card !== hero.value).slice(0, 3));

watch(
    () => props.cards,
    (list) => {
        const ids = list
            .filter((card): card is DeepArticleCard => card.kind === "deep_article")
            .map((card) => card.itemId);
        if (ids.length > 0) emit("impressions", ids);
    },
    {immediate: true},
);

// 离场的卡片脱离网格，其余卡片才能在它淡出的同时滑过去；绝对定位的网格子项要自己记住原位。
function pin(element: Element): void {
    const node = element as HTMLElement;
    Object.assign(node.style, {position: "absolute", left: `${String(node.offsetLeft)}px`, top: `${String(node.offsetTop)}px`, width: `${String(node.offsetWidth)}px`, height: `${String(node.offsetHeight)}px`});
}

function open(card: FeedCard, event: Event): void {
    emit("open", card, cardOrigin(event));
}
</script>

<template>
    <div class="flex flex-col gap-7" data-cosmos-layout="magazine">
        <div v-if="hero !== null" class="grid gap-[18px] [grid-template-columns:minmax(0,1.48fr)_minmax(300px,1fr)] max-[1240px]:[grid-template-columns:minmax(0,1.38fr)_minmax(280px,1fr)] max-[960px]:!grid-cols-1">
            <div class="cosmos-enter grid min-w-0" style="--cosmos-stagger: 0;">
                <HeroFeature
                    :key="feedCardKey(hero)"
                    :card="hero"
                    :now="now"
                    :can-rate="props.canRate(hero)"
                    @open="(event) => open(hero!, event)"
                    @mute="emit('mute', hero!)"
                    @tune="(payload) => emit('tune', {card: hero!, ...payload})"
                    @add-profile-topic="(topic) => emit('addProfileTopic', topic)"
                />
            </div>
            <aside class="flex min-w-0 flex-col gap-4">
                <div v-if="vocabCard !== null" class="cosmos-enter" style="--cosmos-stagger: 1;">
                    <VocabFlipCard
                        :today="props.vocab"
                        :index="props.vocabIndex"
                        :flipped="props.vocabFlipped"
                        :saved="props.vocabSaved"
                        :busy="props.vocabBusy"
                        @flip="(flipped) => emit('vocabFlip', flipped)"
                        @next="emit('vocabNext')"
                        @review="(choice) => emit('vocabReview', choice)"
                        @practice="(event) => open(vocabCard!, event)"
                        @reload="emit('vocabReload')"
                    />
                </div>
                <div v-if="pulse.length > 0" class="cosmos-enter" style="--cosmos-stagger: 2;">
                    <PulseDigest :cards="pulse" @open="open" />
                </div>
            </aside>
        </div>

        <div v-if="wideVocab" class="cosmos-enter mx-auto w-full max-w-2xl">
            <VocabFlipCard
                wide
                :today="props.vocab"
                :index="props.vocabIndex"
                :flipped="props.vocabFlipped"
                :saved="props.vocabSaved"
                :busy="props.vocabBusy"
                @flip="(flipped) => emit('vocabFlip', flipped)"
                @next="emit('vocabNext')"
                @review="(choice) => emit('vocabReview', choice)"
                @reload="emit('vocabReload')"
            />
        </div>

        <section v-if="stories.length > 0" class="flex flex-col gap-4">
            <h2 v-if="hero !== null" class="cosmos-serif text-lg">{{ text.t("front.band") }}</h2>
            <TransitionGroup name="cosmos-feed" tag="div" class="relative grid grid-cols-3 gap-[var(--cosmos-grid-gap,20px)] max-[1260px]:grid-cols-2 max-[860px]:grid-cols-1" @before-leave="pin">
                <div v-for="(card, index) in stories" :key="feedCardKey(card)" class="grid min-w-0">
                    <!-- 进场动画放内层：列表项自己带 CSS 动画时，`TransitionGroup` 就不做补位滑动了 -->
                    <div class="cosmos-enter grid min-w-0" :style="{'--cosmos-stagger': Math.min(index + 3, 8)}">
                        <MagazineCard
                            :card="card"
                            :now="now"
                            :can-rate="props.canRate(card)"
                            @open="(event) => open(card, event)"
                            @mute="emit('mute', card)"
                            @tune="(payload) => emit('tune', {card, ...payload})"
                            @add-profile-topic="(topic) => emit('addProfileTopic', topic)"
                        />
                    </div>
                </div>
            </TransitionGroup>
        </section>
    </div>
</template>
