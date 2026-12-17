<script setup lang="ts">
import {computed, ref, onMounted} from "vue";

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

function open(card: FeedCard, event: Event): void {
    emit("open", card, cardOrigin(event));
}
</script>

<template>
    <div class="flex flex-col gap-7" data-cosmos-layout="magazine">
        <div v-if="hero !== null" class="grid gap-[22px] [grid-template-columns:minmax(0,1.63fr)_minmax(300px,1fr)] max-[1240px]:[grid-template-columns:minmax(0,1.48fr)_minmax(280px,1fr)] max-[960px]:!grid-cols-1">
            <div class="cosmos-enter grid min-w-0" style="--cosmos-stagger: 0;">
                <HeroFeature :key="feedCardKey(hero)" :card="hero" :now="now" :can-rate="props.canRate(hero)" @open="(event) => open(hero!, event)" @mute="emit('mute', hero!)" />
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
            <TransitionGroup name="cosmos-feed" tag="div" class="grid grid-cols-2 gap-[22px] max-[960px]:grid-cols-1">
                <div v-for="(card, index) in stories" :key="feedCardKey(card)" class="cosmos-enter grid min-w-0" :style="{'--cosmos-stagger': index + 3}">
                    <MagazineCard :card="card" :now="now" :can-rate="props.canRate(card)" @open="(event) => open(card, event)" @mute="emit('mute', card)" />
                </div>
            </TransitionGroup>
        </section>
    </div>
</template>
