<script setup lang="ts">
import {computed, nextTick, ref} from "vue";

import {Button} from "@notnotype/nb-ui/components";

import type {VocabReviewChoice, VocabTodayView} from "cosmos/plugins/workbench-shell/shared/dto";

import coverVocab from "../../assets/cover-vocab.webp";
import {useCosmosText} from "../../text";

const props = withDefaults(defineProps<{
    /** null 表示今天的词没取到。 */
    today: VocabTodayView | null;
    index: number;
    flipped: boolean;
    saved: string;
    busy: boolean;
    wide?: boolean;
}>(), {wide: false});

const emit = defineEmits<{
    flip: [flipped: boolean];
    next: [];
    review: [choice: VocabReviewChoice];
    practice: [event: Event];
    reload: [];
}>();

const text = useCosmosText();

const card = computed(() => props.today?.cards[props.index] ?? null);

const root = ref<HTMLElement | null>(null);

// 转过去的那一面是 inert，焦点会掉到页面上；翻面后交给新一面的第一个按钮。
async function flip(flipped: boolean): Promise<void> {
    emit("flip", flipped);
    await nextTick();
    root.value?.querySelector<HTMLElement>(`[data-face="${flipped ? "back" : "front"}"] button:not(:disabled)`)?.focus({preventScroll: true});
}
const CHOICES: ReadonlyArray<{choice: VocabReviewChoice; label: "vocab.know" | "vocab.unsure" | "vocab.forgot"}> = [
    {choice: "know", label: "vocab.know"},
    {choice: "unsure", label: "vocab.unsure"},
    {choice: "forgot", label: "vocab.forgot"},
];
</script>

<template>
    <article ref="root" class="[perspective:1200px]" data-cosmos-card="vocab" :data-flipped="props.flipped">
        <div v-if="props.today === null" class="cosmos-card flex min-h-40 flex-col items-center justify-center gap-3 p-6 text-sm" role="alert" data-cosmos-vocab-failed>
            <span>{{ text.t("vocab.loadFailed") }}</span>
            <Button size="sm" variant="subtle" data-cosmos-vocab-reload @click="emit('reload')">{{ text.t("state.retry") }}</Button>
        </div>
        <div v-else-if="card === null" class="cosmos-card grid place-items-center p-6 text-sm" :class="props.wide ? 'min-h-56' : 'min-h-60'" style="color: var(--text-muted);">
            {{ text.t("vocab.empty") }}
        </div>
        <div
            v-else
            class="grid transition-transform duration-[var(--motion-layout)] ease-[var(--ease-layout)] [transform-style:preserve-3d] motion-reduce:transition-none"
            :style="{transform: props.flipped ? 'rotateY(180deg)' : 'none'}"
        >
            <!-- 正反两面叠在同一个网格格子里，高度取高的那面 -->
            <div class="cosmos-card flex flex-col gap-3 p-5 [backface-visibility:hidden] [grid-area:1/1]" :class="props.wide ? 'min-h-56 items-center text-center' : 'min-h-60'" :inert="props.flipped" data-face="front">
                <div class="flex w-full items-center gap-3">
                    <img :src="coverVocab" alt="" class="h-11 w-16 shrink-0 rounded-[var(--radius-control)] object-cover">
                    <div class="min-w-0 text-left">
                        <div class="text-xs font-semibold" style="color: var(--accent-text);">{{ text.t("vocab.label") }}</div>
                        <div class="text-[length:var(--text-2xs)]" style="color: var(--text-muted);">{{ text.t("vocab.mastered", {n: props.today.masteredCount, total: props.today.total}) }}</div>
                    </div>
                    <span v-if="card.isNew" class="cosmos-pill cosmos-pill-clay ml-auto">{{ text.t("vocab.newTag") }}</span>
                    <span v-else class="cosmos-pill ml-auto">{{ text.t("vocab.level", {n: card.level}) }}</span>
                </div>
                <div class="flex flex-1 items-center" :class="props.wide ? 'justify-center' : ''">
                    <span class="cosmos-serif break-all" :class="props.wide ? 'text-4xl' : 'text-[26px]'" data-cosmos-vocab-term>{{ card.term }}</span>
                </div>
                <div class="flex w-full flex-wrap items-center gap-2" :class="props.wide ? 'justify-center' : ''">
                    <Button size="sm" variant="primary" data-cosmos-vocab-flip @click="flip(true)">{{ text.t("vocab.flip") }}</Button>
                    <Button size="sm" variant="ghost" @click="emit('next')">{{ text.t("vocab.next") }}</Button>
                    <Button v-if="!props.wide" size="sm" variant="ghost" class="ml-auto" data-cosmos-vocab-practice @click="(event: MouseEvent) => emit('practice', event)">{{ text.t("vocab.practice") }}</Button>
                </div>
            </div>
            <div class="cosmos-card flex flex-col gap-3 p-5 [backface-visibility:hidden] [grid-area:1/1] [transform:rotateY(180deg)]" :class="props.wide ? 'items-center text-center' : ''" :inert="!props.flipped" data-face="back">
                <div class="cosmos-serif text-lg">{{ card.term }}</div>
                <div class="text-sm" style="color: var(--text-main);">{{ card.meaning }}</div>
                <div class="rounded-[var(--radius-panel)] p-3 text-xs leading-relaxed" style="background: var(--bg-subtle); color: var(--text-secondary);">{{ card.example }}</div>
                <div class="mt-auto flex flex-wrap items-center gap-2" :class="props.wide ? 'justify-center' : ''">
                    <Button v-for="entry in CHOICES" :key="entry.choice" size="sm" :variant="entry.choice === 'know' ? 'primary' : 'subtle'" :disabled="props.busy || props.saved === card.term" :data-cosmos-vocab-review="entry.choice" @click="emit('review', entry.choice)">
                        {{ text.t(entry.label) }}
                    </Button>
                    <Button size="sm" variant="ghost" icon-class="i-lucide-undo-2" @click="flip(false)">{{ text.t("vocab.flipBack") }}</Button>
                </div>
                <div class="flex min-h-5 items-center gap-1.5 text-xs" role="status" style="color: var(--status-success);">
                    <Transition name="cosmos-fade">
                        <span v-if="props.saved === card.term" class="flex items-center gap-1.5" data-cosmos-vocab-saved>
                            <span class="i-lucide-check size-3.5" />{{ text.t("vocab.saved") }} · {{ text.t("vocab.level", {n: card.level}) }}
                        </span>
                    </Transition>
                </div>
            </div>
        </div>
    </article>
</template>
