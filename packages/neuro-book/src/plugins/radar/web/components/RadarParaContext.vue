<script setup lang="ts">
import {computed, ref, watch} from "vue";

import type {ChapterParagraphContextResponse} from "@notnotype/nb-radar/contracts";
import {Collapsible} from "@notnotype/nb-ui/components";

import type {RadarDashboardController} from "../dashboard-controller";
import {useRadarText} from "../text";

defineOptions({name: "RadarParaContext"});

const props = defineProps<{
    controller: RadarDashboardController;
    context: ChapterParagraphContextResponse;
}>();

const t = useRadarText();
const authorPsOpen = ref(false);

const pulse = computed(() =>
    (props.controller.dossierData.value?.paragraphPulses ?? []).find((p) => p.paraIndex === props.context.selectedParaIndex) ?? null,
);
const topLikes = computed(() => {
    const counts = props.context.topLikedComments.map((c) => c.likeCount);
    return counts.length > 0 ? Math.max(...counts) : null;
});

watch(() => props.context.chapterId, () => {
    authorPsOpen.value = false;
});
</script>

<template>
    <div data-testid="radar-three-para-context" class="rounded-[var(--radius-panel)] border border-[var(--border-color)] bg-[color-mix(in_srgb,var(--bg-input)_45%,var(--bg-panel))] p-2">
        <button
            v-if="context.previousParagraph"
            type="button"
            data-testid="radar-para-prev"
            class="radar-side-para nb-ui-focus-ring-inset"
            @click="controller.selectParagraph(context.previousParagraph.paraIndex)"
        >
            <span class="radar-side-label">{{ t("dossier.paraPrevLabel", {index: context.previousParagraph.paraIndex + 1}) }}</span>
            {{ context.previousParagraph.text }}
        </button>
        <div v-else data-testid="radar-para-start-boundary" class="radar-boundary">
            {{ t("dossier.paraStartBoundary") }}
        </div>

        <!-- 当前段：整块着色加四边等宽细框，不用单侧色条 -->
        <div data-testid="radar-para-anchor" class="radar-anchor my-1 rounded-[var(--radius-control)] border border-[var(--border-accent)] px-3 pt-2 pb-2.5">
            <div class="mb-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-0.5 text-[length:var(--text-xs)] font-semibold tabular-nums text-[var(--accent-text)] select-none">
                <span>
                    {{ t("dossier.paraAnchorLabel", {index: context.currentParagraph.paraIndex + 1}) }}
                    <template v-if="pulse?.chapterMedianRatio != null"> · {{ t("dossier.paraRatioMedian", {ratio: pulse.chapterMedianRatio.toFixed(1)}) }}</template>
                </span>
                <span v-if="pulse?.commentCount != null">
                    {{ t("dossier.paraCommentCount", {count: pulse.commentCount.toLocaleString("en-US")}) }}<template v-if="topLikes !== null"> · {{ t("dossier.paraTopLikes", {count: topLikes.toLocaleString("en-US")}) }}</template>
                </span>
            </div>
            <p class="font-[family-name:var(--font-prose)] text-[length:var(--text-lg)] leading-[1.8] text-[var(--text-main)] select-text">
                {{ context.currentParagraph.text }}
            </p>
            <div
                v-if="context.currentParagraph.isDialogue || context.currentParagraph.isStatPanel || context.currentParagraph.isShortOrTailMeme"
                class="mt-1.5 flex flex-wrap gap-1.5 text-[length:var(--text-2xs)] tabular-nums text-[var(--text-secondary)] select-none"
            >
                <span v-if="context.currentParagraph.isDialogue">{{ t("dossier.paraDialogueTag", {pct: Math.round(context.currentParagraph.dialogueCharRatio * 100)}) }}</span>
                <span v-if="context.currentParagraph.isStatPanel">{{ t("dossier.paraStatPanelTag") }}</span>
                <span v-if="context.currentParagraph.isShortOrTailMeme" class="text-[var(--status-warning)]">{{ t("dossier.paraTailMemeTag") }}</span>
            </div>
        </div>

        <button
            v-if="context.nextParagraph"
            type="button"
            data-testid="radar-para-next"
            class="radar-side-para nb-ui-focus-ring-inset"
            @click="controller.selectParagraph(context.nextParagraph.paraIndex)"
        >
            <span class="radar-side-label">{{ t("dossier.paraNextLabel", {index: context.nextParagraph.paraIndex + 1}) }}</span>
            {{ context.nextParagraph.text }}
        </button>
        <div v-else data-testid="radar-para-end-boundary" class="radar-boundary">
            {{ t("dossier.paraEndBoundary") }}
        </div>

        <div v-if="context.authorPsText" class="mx-2 mt-1 border-t border-dashed border-[var(--border-color)] pt-1">
            <Collapsible v-model:open="authorPsOpen">
                <template #trigger>
                    <button
                        type="button"
                        data-testid="radar-author-ps-toggle"
                        class="nb-ui-focus-ring-inset flex min-h-7 w-full cursor-pointer items-center justify-between rounded-[var(--radius-inline)] text-[length:var(--text-xs)] text-[var(--text-secondary)] hover:text-[var(--text-main)]"
                    >
                        <span>{{ t("dossier.authorPsToggle") }}</span>
                        <span class="radar-chevron i-lucide-chevron-down h-3.5 w-3.5" :class="{'rotate-180': authorPsOpen}" aria-hidden="true" />
                    </button>
                </template>
                <p class="pb-1.5 text-[length:var(--text-xs)] leading-relaxed text-[var(--text-secondary)] select-text">
                    {{ context.authorPsText }}
                </p>
            </Collapsible>
        </div>
    </div>
</template>

<style scoped>
.radar-side-para {
    display: block;
    width: 100%;
    padding: 6px 8px;
    border-radius: var(--radius-control);
    font-family: var(--font-prose);
    font-size: var(--text-sm);
    line-height: 1.7;
    color: var(--text-secondary);
    text-align: left;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.radar-side-para:hover {
    background-color: var(--bg-hover);
    color: var(--text-main);
}

.radar-side-label {
    margin-inline-end: 4px;
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.radar-boundary {
    padding: 4px 8px;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.radar-anchor {
    background-color: color-mix(in srgb, var(--accent-main) 11%, var(--bg-panel));
}

.radar-chevron {
    transition: transform var(--motion-base) var(--ease-layout);
}

@media (prefers-reduced-motion: reduce) {
    .radar-chevron {
        transition: none;
    }
}
</style>
