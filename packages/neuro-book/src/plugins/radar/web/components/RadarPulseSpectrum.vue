<script setup lang="ts">
import {computed, ref, watch} from "vue";

import type {RadarDashboardController} from "../dashboard-controller";
import {useRadarText} from "../text";
import {
    buildPulseBuckets,
    LONG_CHAPTER_PULSE_THRESHOLD,
    pickPulsePeaks,
    PULSE_PEAK_RATIO,
    sliceZoomedPulses,
} from "./RadarBookDossier";

/**
 * 两个根：吸顶的谱与它下面的突刺段快捷签。`position: sticky` 只在父元素的范围里吸住，
 * 包一层就只能吸在这一小块里，所以两者直接是伴读岛语料区的子元素。
 */
defineOptions({name: "RadarPulseSpectrum", inheritAttrs: false});

const props = defineProps<{
    controller: RadarDashboardController;
}>();

const t = useRadarText();
/** 长章放大窗口的中心段；null 时按区间聚合显示。 */
const zoomCenter = ref<number | null>(null);

const dossier = computed(() => props.controller.dossierData.value);
const pulses = computed(() => dossier.value?.paragraphPulses ?? []);
const activeIdx = computed(() => props.controller.paraContext.value?.selectedParaIndex ?? dossier.value?.defaultSelectedParaIndex ?? 0);
const activePulse = computed(() => pulses.value.find((p) => p.paraIndex === activeIdx.value) ?? null);
const peaks = computed(() => pickPulsePeaks(pulses.value));

const isLong = computed(() => pulses.value.length > LONG_CHAPTER_PULSE_THRESHOLD);
const bucketed = computed(() => isLong.value && zoomCenter.value === null);

/** 柱高按章内中位倍率；整章都算不出倍率时退回评论数，两种量不混在一张谱里。 */
const usesRatio = computed(() => pulses.value.some((p) => p.chapterMedianRatio !== null));
const maxValue = computed(() => Math.max(1, ...pulses.value.map((p) => valueOf(p.chapterMedianRatio, p.commentCount))));

function valueOf(ratio: number | null, count: number | null): number {
    return (usesRatio.value ? ratio : count) ?? 0;
}

interface Bar {
    readonly key: string;
    readonly testid: string;
    readonly gap: boolean;
    readonly label: string;
    readonly heightPct: number;
    readonly tone: "active" | "peak" | "calm";
    readonly select: () => void;
}

function toneOf(active: boolean, ratio: number | null, meme: boolean): Bar["tone"] {
    if (active) return "active";
    return !meme && (ratio ?? 0) >= PULSE_PEAK_RATIO ? "peak" : "calm";
}

const zoomWindow = computed(() => {
    const all = pulses.value;
    if (isLong.value && zoomCenter.value !== null) return sliceZoomedPulses(all, zoomCenter.value);
    return {items: all, startParaIndex: all[0]?.paraIndex ?? 0, endParaIndex: all[all.length - 1]?.paraIndex ?? 0};
});

const bars = computed<Bar[]>(() => {
    if (bucketed.value) {
        return buildPulseBuckets(pulses.value, activeIdx.value).map((b) => ({
            key: `b${b.bucketIdx}`,
            testid: b.allUnobserved ? `radar-pulse-bucket-gap-${b.bucketIdx}` : `radar-pulse-bucket-${b.bucketIdx}`,
            gap: b.allUnobserved,
            label: t("dossier.pulseBucketAria", {start: b.startParaIndex + 1, end: b.endParaIndex + 1, count: b.maxCommentCount ?? 0}),
            heightPct: (valueOf(b.maxMedianRatio, b.maxCommentCount) / maxValue.value) * 100,
            tone: toneOf(b.containsActive, b.maxMedianRatio, b.allShortOrTailMeme),
            select: () => {
                zoomCenter.value = b.peakParaIndex;
                void props.controller.selectParagraph(b.peakParaIndex);
            },
        }));
    }
    return zoomWindow.value.items.map((p) => ({
        key: p.paraId,
        testid: p.observed ? `radar-pulse-bar-${p.paraIndex}` : `radar-pulse-gap-${p.paraIndex}`,
        gap: !p.observed,
        label: t("dossier.pulseBarAria", {index: p.paraIndex + 1, count: p.commentCount ?? 0}),
        heightPct: (valueOf(p.chapterMedianRatio, p.commentCount) / maxValue.value) * 100,
        tone: toneOf(p.paraIndex === activeIdx.value, p.chapterMedianRatio, p.isShortOrTailMeme),
        select: () => void props.controller.selectParagraph(p.paraIndex),
    }));
});

watch([() => props.controller.selectedWorkUid.value, () => dossier.value?.selectedChapterId], () => {
    zoomCenter.value = null;
});

// 方向键走出放大窗口时，窗口跟着选中段移动
watch(activeIdx, (next) => {
    if (zoomCenter.value === null) return;
    if (next < zoomWindow.value.startParaIndex || next > zoomWindow.value.endParaIndex) zoomCenter.value = next;
});

function handleKeydown(ev: KeyboardEvent): void {
    if (ev.key !== "ArrowLeft" && ev.key !== "ArrowRight") return;
    ev.preventDefault();
    void props.controller.stepParagraph(ev.key === "ArrowLeft" ? -1 : 1);
}
</script>

<template>
    <!-- 外层不带圆角：吸顶时挡住从卡片圆角外露出来的正文 -->
    <div class="sticky top-0 z-10 bg-[var(--bg-panel)]">
        <div
            tabindex="0"
            role="slider"
            :aria-label="t('dossier.pulseStickyHeader', {total: pulses.length})"
            :aria-valuemin="1"
            :aria-valuemax="Math.max(1, pulses.length)"
            :aria-valuenow="activeIdx + 1"
            :aria-valuetext="activePulse ? t('dossier.pulseBarAria', {index: activeIdx + 1, count: activePulse.commentCount ?? 0}) : undefined"
            data-testid="radar-sticky-pulse-bar"
            class="radar-spectrum nb-focus-ring rounded-[var(--radius-panel)] border border-[var(--border-color)] px-3 pt-2.5 pb-2 select-none"
            @keydown="handleKeydown"
        >
            <div class="mb-1.5 flex flex-wrap items-center justify-between gap-x-2 text-[length:var(--text-xs)] tabular-nums">
                <span class="font-semibold text-[var(--status-warning)]">
                    {{ t("dossier.pulseCurrent", {index: activeIdx + 1}) }}
                    <template v-if="activePulse?.chapterMedianRatio != null"> · {{ t("dossier.paraRatioMedian", {ratio: activePulse.chapterMedianRatio.toFixed(1)}) }}</template>
                </span>
                <span v-if="bucketed" class="text-[var(--text-muted)]">
                    {{ t("dossier.pulseBucketedHeader", {total: pulses.length, bins: bars.length}) }}
                </span>
                <span v-else-if="isLong" class="flex items-center gap-2 text-[var(--text-muted)]">
                    {{ t("dossier.pulseZoomWindowHeader", {start: zoomWindow.startParaIndex + 1, end: zoomWindow.endParaIndex + 1, total: pulses.length}) }}
                    <button
                        type="button"
                        data-testid="radar-pulse-reset-zoom-btn"
                        class="nb-focus-ring cursor-pointer rounded-[var(--radius-inline)] px-1 font-medium text-[var(--accent-text)] underline"
                        @click.stop="zoomCenter = null"
                    >
                        {{ t("dossier.pulseResetZoom") }}
                    </button>
                </span>
                <span v-else class="text-[var(--text-muted)]">{{ t("dossier.pulseTotal", {total: pulses.length}) }}</span>
            </div>

            <div
                class="flex h-12 items-end justify-between gap-[2px] border-b border-[var(--divider)]"
                :data-testid="bucketed ? 'radar-pulse-buckets' : undefined"
            >
                <template v-for="bar in bars" :key="bar.key">
                    <!-- 没读到评论数的段留白，只在底边留一截虚线，不画成零 -->
                    <div
                        v-if="bar.gap"
                        :data-testid="bar.testid"
                        class="h-full max-w-[30px] min-w-[3px] flex-1 border-b-2 border-dotted border-[var(--border-strong)]"
                        :title="t('dossier.pulseUnobservedGap')"
                    />
                    <button
                        v-else
                        type="button"
                        :data-testid="bar.testid"
                        :data-tone="bar.tone"
                        :aria-label="bar.label"
                        :title="bar.label"
                        tabindex="-1"
                        class="radar-bar flex h-full max-w-[30px] min-w-[3px] flex-1 cursor-pointer items-end"
                        @click="bar.select()"
                    >
                        <span class="radar-bar-fill w-full rounded-t-[2px]" :style="{height: `max(5px, ${bar.heightPct}%)`}" />
                    </button>
                </template>
            </div>

            <div class="mt-1.5 flex items-center justify-between gap-2 text-[length:var(--text-2xs)] tabular-nums text-[var(--text-muted)]">
                <span>{{ t("dossier.pulseParaShort", {index: zoomWindow.startParaIndex + 1}) }}</span>
                <span class="truncate">
                    {{ usesRatio ? t("dossier.pulseHeightRatio") : t("dossier.pulseHeightCount") }}<template v-if="pulses.some((p) => !p.observed)"> · {{ t("dossier.pulseUnobservedGap") }}</template>
                </span>
                <span>{{ t("dossier.pulseParaShort", {index: zoomWindow.endParaIndex + 1}) }}</span>
            </div>
        </div>
    </div>

    <div v-if="peaks.length > 0" class="flex flex-wrap gap-1.5 select-none" data-testid="radar-pulse-peaks">
        <button
            v-for="p in peaks"
            :key="p.paraId"
            type="button"
            :aria-pressed="p.paraIndex === activeIdx"
            class="radar-peak nb-focus-ring inline-flex h-6 cursor-pointer items-center gap-1 rounded-[var(--radius-tag)] border px-2 text-[length:var(--text-xs)] tabular-nums"
            :class="p.paraIndex === activeIdx
                ? 'border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] font-semibold text-[var(--status-warning)]'
                : 'border-[var(--border-color)] text-[var(--text-secondary)] hover:border-[var(--border-strong)] hover:text-[var(--text-main)]'"
            @click="controller.selectParagraph(p.paraIndex)"
        >
            {{ t("dossier.pulseParaShort", {index: p.paraIndex + 1}) }}
            <span>{{ p.chapterMedianRatio!.toFixed(1) }}×</span>
        </button>
    </div>
</template>

<style scoped>
/* 吸顶时下面的正文从它背后滚过，底色必须不透明。 */
.radar-spectrum {
    background-color: color-mix(in srgb, var(--bg-input) 45%, var(--bg-panel));
}

.radar-bar-fill {
    background-color: var(--border-strong);
    transition: height var(--motion-base) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout);
}

.radar-bar[data-tone="peak"] .radar-bar-fill {
    background-color: color-mix(in srgb, var(--accent-main) 68%, var(--bg-panel));
}

.radar-bar[data-tone="active"] .radar-bar-fill {
    background-color: var(--status-warning);
}

.radar-bar[data-tone="calm"]:hover .radar-bar-fill {
    background-color: var(--text-muted);
}

.radar-bar[data-tone="peak"]:hover .radar-bar-fill {
    background-color: var(--accent-main);
}

.radar-peak {
    transition: background-color var(--motion-fast) var(--ease-layout), border-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

@media (prefers-reduced-motion: reduce) {
    .radar-bar-fill {
        transition: none;
    }
}
</style>
