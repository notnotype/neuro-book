<script setup lang="ts">
import {computed, ref} from "vue";

import {Select, type SelectOption} from "@notnotype/nb-ui/components";

import type {RadarDashboardController} from "../dashboard-controller";
import {formatMetricValue, formatShortMonthDay, resolveRadarLabel} from "../formatters";
import {useRadarText} from "../text";
import {buildDossierTrajectoryChart, TRAJECTORY_HEIGHT, TRAJECTORY_PAD} from "./RadarBookDossier";
import {useMeasuredWidth} from "./useMeasuredWidth";

defineOptions({name: "RadarDossierTrajectory"});

const props = defineProps<{
    controller: RadarDashboardController;
}>();

const t = useRadarText();
const hostEl = ref<HTMLElement | null>(null);
const width = useMeasuredWidth(hostEl, 350);

const dossier = computed(() => props.controller.dossierData.value);
const chart = computed(() => buildDossierTrajectoryChart(dossier.value?.timeline, width.value));

const benchmarkOptions = computed<SelectOption[]>(() => {
    const work = dossier.value?.work;
    const candidates = (props.controller.worksPage.value?.rows ?? [])
        .filter((r) => r.workUid !== work?.workUid && r.platform === work?.platform);
    return [
        {value: "", label: t("dossier.compareSelectPlaceholder")},
        ...candidates.map((r) => ({
            value: r.workUid,
            label: `${r.rankPos !== null ? `#${r.rankPos} ` : ""}${r.title}`,
        })),
    ];
});

const metricText = computed(() => {
    const end = chart.value.ready ? chart.value.endPoint : null;
    const data = dossier.value;
    if (end === null || end.metric === null || data === null) return "";
    const desc = data.metrics.find((m) => m.key === data.work.primaryMetricKey);
    if (desc === undefined) return "";
    const locale = props.controller.locale.value;
    return `${resolveRadarLabel(desc.label, locale, desc.key)} ${formatMetricValue(end.metric, desc, {locale, literalSnapshot: data.literalSnapshot})}`;
});

const dailyWordsText = computed(() => {
    const avg = dossier.value?.timeline.cadence.dailyWordsAvg ?? null;
    return avg !== null && avg > 0 ? t("dossier.cadenceDaily", {words: Math.round(avg).toLocaleString("en-US")}) : "";
});
</script>

<template>
    <section class="select-none">
        <div class="mb-2 flex flex-wrap items-baseline justify-between gap-x-3">
            <h3 class="text-[length:var(--text-sm)] font-bold text-[var(--text-main)]">
                {{ t("dossier.trajectoryTitle") }}
            </h3>
            <span class="text-[length:var(--text-xs)] text-[var(--text-muted)]">
                {{ t(chart.ready && chart.comparePath ? "dossier.trajectoryAxisNoteCompare" : "dossier.trajectoryAxisNote") }}
            </span>
        </div>

        <div class="rounded-[var(--radius-panel)] border border-[var(--border-color)] bg-[color-mix(in_srgb,var(--bg-input)_45%,var(--bg-panel))] p-3">
            <div ref="hostEl">
                <svg
                    v-if="chart.ready"
                    :width="chart.width"
                    :height="TRAJECTORY_HEIGHT"
                    :viewBox="`0 0 ${chart.width} ${TRAJECTORY_HEIGHT}`"
                    class="block max-w-full text-[length:var(--text-2xs)] tabular-nums"
                    role="img"
                    :aria-label="t('dossier.trajectoryAria', {start: chart.startDate, end: chart.endDate, min: chart.minRank, max: chart.maxRank})"
                >
                    <g v-for="tick in chart.rankTicks" :key="tick.rank">
                        <line :x1="TRAJECTORY_PAD.left" :x2="chart.width - TRAJECTORY_PAD.right" :y1="tick.y" :y2="tick.y" stroke="var(--divider)" stroke-dasharray="3 3" />
                        <text :x="TRAJECTORY_PAD.left - 6" :y="tick.y + 4" text-anchor="end" fill="var(--text-muted)">#{{ tick.rank }}</text>
                    </g>
                    <path v-if="chart.metricArea" :d="chart.metricArea" class="radar-heat-area" />
                    <path v-if="chart.comparePath" :d="chart.comparePath" fill="none" stroke="var(--text-muted)" stroke-width="1.4" stroke-dasharray="4 3" />
                    <path :d="chart.rankPath" fill="none" stroke="var(--accent-main)" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" />
                    <template v-if="chart.endPoint">
                        <line
                            :x1="chart.endPoint.x"
                            :x2="chart.endPoint.x"
                            :y1="chart.endPoint.y"
                            :y2="TRAJECTORY_HEIGHT - TRAJECTORY_PAD.bottom"
                            stroke="var(--border-strong)"
                            stroke-dasharray="2 3"
                        />
                        <circle :cx="chart.endPoint.x" :cy="chart.endPoint.y" r="4" fill="var(--bg-panel)" stroke="var(--accent-main)" stroke-width="2" />
                    </template>
                    <text
                        v-for="(tick, idx) in chart.dateTicks"
                        :key="tick.date"
                        :x="tick.x"
                        :y="TRAJECTORY_HEIGHT - 4"
                        :text-anchor="idx === 0 ? 'start' : idx === chart.dateTicks.length - 1 ? 'end' : 'middle'"
                        fill="var(--text-muted)"
                    >
                        {{ formatShortMonthDay(tick.date) }}
                    </text>
                </svg>
                <div v-else data-testid="radar-trajectory-single-day" class="py-3 text-center text-[length:var(--text-xs)] text-[var(--text-muted)]">
                    <p v-if="chart.singleDate && chart.singleRank != null" class="mb-1 tabular-nums text-[var(--text-secondary)]">
                        {{ formatShortMonthDay(chart.singleDate) }} ·
                        <span class="font-semibold text-[var(--text-main)]">{{ t("dossier.rankNth", {rank: chart.singleRank}) }}</span>
                    </p>
                    <p>{{ t("macro.day1TrendLockedTitle") }}</p>
                </div>
            </div>

            <div v-if="chart.ready" class="mt-2 flex flex-wrap items-baseline justify-between gap-x-3 text-[length:var(--text-xs)] tabular-nums text-[var(--text-secondary)]">
                <span v-if="chart.endPoint">
                    {{ formatShortMonthDay(chart.endPoint.date) }} ·
                    <span class="font-semibold text-[var(--text-main)]">{{ t("dossier.rankNth", {rank: chart.endPoint.rank}) }}</span>
                    <template v-if="metricText"> · {{ metricText }}</template>
                </span>
                <span v-if="dailyWordsText">{{ dailyWordsText }}</span>
            </div>
            <div v-if="chart.ready" class="mt-2">
                <Select
                    size="sm"
                    :model-value="controller.compareBenchmarkWorkUid.value ?? ''"
                    :options="benchmarkOptions"
                    :aria-label="t('dossier.compareSelectPlaceholder')"
                    data-testid="radar-benchmark-select"
                    @update:model-value="(val) => controller.setCompareBenchmarkWork(val || null)"
                />
            </div>
        </div>
    </section>
</template>

<style scoped>
.radar-heat-area {
    fill: color-mix(in srgb, var(--accent-main) 13%, transparent);
}
</style>
