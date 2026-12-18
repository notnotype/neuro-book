<script setup lang="ts">
import {computed, onMounted, ref, watch} from "vue";

import {Button} from "@notnotype/nb-ui/components";

import type {EnrichmentRoleOption, InterestWeightView} from "cosmos/plugins/digest/shared/contracts";

import type {Workbench} from "../../state/workbench";
import {useCosmosText} from "../../text";

const props = defineProps<{
    workbench: Workbench;
    now: number;
}>();

const text = useCosmosText();

const ROLES: ReadonlyArray<EnrichmentRoleOption> = ["auto", "fast", "tiny", "main", "disabled"];

const overview = computed(() => props.workbench.recommendationOverview.value);
const config = computed(() => overview.value?.config ?? {explorationRatio: 0.12, enrichmentRole: "auto" as EnrichmentRoleOption, autoEnrich: true});
const stats = computed(() => overview.value?.stats ?? null);
const longTopics = computed(() => overview.value?.longTermTopics ?? []);
const shortTopics = computed(() => overview.value?.shortTermTopics ?? []);
const mutedEntries = computed(() => overview.value?.mutedEntries ?? []);

const ratioPct = ref(Math.round(config.value.explorationRatio * 100));
watch(
    () => config.value.explorationRatio,
    (value) => {
        ratioPct.value = Math.round(value * 100);
    },
);

const exploreCadence = computed(() => {
    if (ratioPct.value <= 0) return text.t("settings.recommendation.exploreOff");
    const every = Math.max(3, Math.round(100 / ratioPct.value));
    return text.t("settings.recommendation.exploreEvery", {n: every});
});

function maxScore(list: ReadonlyArray<InterestWeightView>, field: "longScore" | "shortScore"): number {
    let max = 1;
    for (const item of list) {
        if (item[field] > max) max = item[field];
    }
    return max;
}

const maxLongScore = computed(() => maxScore(longTopics.value, "longScore"));
const maxShortScore = computed(() => maxScore(shortTopics.value, "shortScore"));

function onSliderInput(event: Event): void {
    const val = Number((event.target as HTMLInputElement).value);
    if (Number.isFinite(val)) ratioPct.value = Math.min(30, Math.max(0, Math.round(val)));
}

function onSliderCommit(): void {
    void props.workbench.updateRecommendationConfig({explorationRatio: ratioPct.value / 100});
}

function selectRole(role: EnrichmentRoleOption): void {
    void props.workbench.updateRecommendationConfig({enrichmentRole: role});
}

function toggleAutoEnrich(): void {
    void props.workbench.updateRecommendationConfig({autoEnrich: !config.value.autoEnrich});
}

function triggerRecompute(): void {
    void props.workbench.recomputeRecommendation(true);
}

onMounted(() => {
    if (props.workbench.recommendationOverview.value === null) {
        void props.workbench.loadRecommendationOverview();
    }
});
</script>

<template>
    <section class="flex flex-col gap-5" data-cosmos-settings-section="recommendation">
        <!-- 1. 推荐引擎参数与语义/聚类重算 -->
        <article class="cosmos-settings-card">
            <div class="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h2 class="cosmos-serif text-lg" style="color: var(--text-main);">{{ text.t("settings.recommendation.engineTitle") }}</h2>
                    <p class="mt-1 text-xs leading-relaxed" style="color: var(--text-secondary);">{{ text.t("settings.recommendation.engineSubtitle") }}</p>
                </div>
                <Button
                    size="sm"
                    variant="primary"
                    :icon-class="props.workbench.recomputing.value ? 'i-lucide-loader-circle animate-spin' : 'i-lucide-sparkles'"
                    :disabled="props.workbench.recomputing.value"
                    data-cosmos-rec-recompute
                    @click="triggerRecompute"
                >{{ props.workbench.recomputing.value ? text.t("settings.recommendation.recomputing") : text.t("settings.recommendation.recomputeBtn") }}</Button>
            </div>

            <!-- 视野探索比例滑块 -->
            <div class="cosmos-settings-well flex flex-col gap-3">
                <div class="flex flex-wrap items-center justify-between gap-2">
                    <div>
                        <p class="text-sm font-semibold" style="color: var(--text-main);">{{ text.t("settings.recommendation.explorationTitle") }}</p>
                        <p class="mt-0.5 text-xs" style="color: var(--text-muted);">{{ exploreCadence }}</p>
                    </div>
                    <span class="cosmos-pill cosmos-pill-pine font-semibold tabular-nums" data-cosmos-rec-exploration-val>{{ ratioPct }}%</span>
                </div>
                <div class="flex items-center gap-3">
                    <span class="text-[11px] tabular-nums" style="color: var(--text-muted);">0%</span>
                    <div class="relative flex h-6 flex-1 items-center">
                        <div class="pointer-events-none h-2 w-full overflow-hidden rounded-full border border-[var(--cosmos-line)]" style="background: var(--bg-panel);">
                            <div class="h-full rounded-full" style="background: var(--accent-main);" :style="{width: `${Math.round((ratioPct / 30) * 100)}%`}" />
                        </div>
                        <input
                            type="range"
                            min="0"
                            max="30"
                            step="1"
                            :value="ratioPct"
                            :aria-label="text.t('settings.recommendation.explorationTitle')"
                            class="cosmos-range-input absolute inset-0 h-full w-full cursor-pointer"
                            data-cosmos-rec-exploration
                            @input="onSliderInput"
                            @change="onSliderCommit"
                        >
                    </div>
                    <span class="text-[11px] tabular-nums" style="color: var(--text-muted);">30%</span>
                </div>
            </div>

            <!-- 语义打标模型角色与自动富化 -->
            <div class="flex flex-col gap-3">
                <div>
                    <p class="text-sm font-semibold" style="color: var(--text-main);">{{ text.t("settings.recommendation.roleTitle") }}</p>
                    <p class="mt-0.5 text-xs" style="color: var(--text-muted);">{{ text.t("settings.recommendation.roleDesc") }}</p>
                </div>
                <div class="cosmos-seg-tray" role="radiogroup" :aria-label="text.t('settings.recommendation.roleTitle')" data-cosmos-rec-role-group>
                    <button
                        v-for="role in ROLES"
                        :key="role"
                        type="button"
                        role="radio"
                        class="cosmos-seg-option"
                        :aria-checked="config.enrichmentRole === role"
                        :data-active="config.enrichmentRole === role"
                        :data-cosmos-rec-role="role"
                        @click="selectRole(role)"
                    >{{ text.t(`settings.recommendation.role.${role}`) }}</button>
                </div>

                <div class="cosmos-settings-well flex items-center justify-between gap-3">
                    <div class="min-w-0">
                        <p class="text-sm font-medium" style="color: var(--text-main);">{{ text.t("settings.recommendation.autoEnrichTitle") }}</p>
                        <p class="mt-0.5 text-xs" style="color: var(--text-muted);">{{ text.t("settings.recommendation.autoEnrichDesc") }}</p>
                    </div>
                    <button
                        type="button"
                        role="switch"
                        :aria-checked="config.autoEnrich"
                        :aria-label="text.t('settings.recommendation.autoEnrichTitle')"
                        class="relative inline-flex h-6 w-11 shrink-0 cursor-pointer items-center rounded-full border transition-colors duration-[var(--motion-fast)]"
                        :style="{
                            background: config.autoEnrich ? 'var(--accent-main)' : 'var(--bg-panel)',
                            borderColor: config.autoEnrich ? 'var(--accent-main)' : 'var(--border-color)',
                        }"
                        data-cosmos-rec-auto-enrich
                        @click="toggleAutoEnrich"
                    >
                        <span
                            class="inline-block size-4 rounded-full shadow-xs transition-transform duration-[var(--motion-fast)]"
                            :style="{
                                background: config.autoEnrich ? 'var(--text-inverse)' : 'var(--text-muted)',
                                transform: config.autoEnrich ? 'translateX(22px)' : 'translateX(3px)',
                            }"
                        />
                    </button>
                </div>
            </div>

            <!-- 上次重算状态统计 -->
            <div class="grid grid-cols-4 gap-3 max-[860px]:grid-cols-2" data-cosmos-rec-stats>
                <div class="cosmos-settings-well flex flex-col gap-1">
                    <span class="text-[11px]" style="color: var(--text-muted);">{{ text.t("settings.recommendation.statLastRun") }}</span>
                    <span class="text-sm font-semibold tabular-nums" style="color: var(--text-main);">
                        {{ stats?.lastRunAt ? text.ago(stats.lastRunAt, props.now) : text.t("settings.recommendation.neverRun") }}
                    </span>
                </div>
                <div class="cosmos-settings-well flex flex-col gap-1">
                    <span class="text-[11px]" style="color: var(--text-muted);">{{ text.t("settings.recommendation.statEnriched") }}</span>
                    <span class="text-sm font-semibold tabular-nums" style="color: var(--text-main);">
                        {{ text.t("settings.recommendation.statEnrichedVal", {enriched: stats?.enrichedCount ?? 0, total: stats?.totalEligible ?? 0}) }}
                    </span>
                </div>
                <div class="cosmos-settings-well flex flex-col gap-1">
                    <span class="text-[11px]" style="color: var(--text-muted);">{{ text.t("settings.recommendation.statClusters") }}</span>
                    <span class="text-sm font-semibold tabular-nums" style="color: var(--text-main);">
                        {{ text.t("settings.recommendation.statClustersVal", {stories: stats?.clusteredStories ?? 0, items: stats?.clusteredItems ?? 0}) }}
                    </span>
                </div>
                <div class="cosmos-settings-well flex flex-col gap-1">
                    <span class="text-[11px]" style="color: var(--text-muted);">{{ text.t("settings.recommendation.statModel") }}</span>
                    <span class="truncate font-[family-name:var(--font-mono)] text-xs font-semibold" style="color: var(--text-main);">
                        {{ stats?.modelId ?? "heuristic" }}
                    </span>
                </div>
            </div>
        </article>

        <!-- 2. 双周期自动学习兴趣权重（长期 30 天 / 短期 72h） -->
        <article class="cosmos-settings-card">
            <div>
                <h2 class="cosmos-serif text-lg" style="color: var(--text-main);">{{ text.t("settings.recommendation.weightsTitle") }}</h2>
                <p class="mt-1 text-xs leading-relaxed" style="color: var(--text-secondary);">{{ text.t("settings.recommendation.weightsSubtitle") }}</p>
            </div>

            <div class="grid grid-cols-2 gap-4 max-[860px]:grid-cols-1">
                <!-- 长期兴趣 Top 标签 -->
                <div class="cosmos-settings-well flex flex-col gap-3" data-cosmos-rec-long-topics>
                    <div class="flex items-center justify-between gap-2">
                        <span class="text-sm font-semibold" style="color: var(--text-main);">{{ text.t("settings.recommendation.longTitle") }}</span>
                        <span class="cosmos-pill">{{ text.t("settings.recommendation.longHalfLife") }}</span>
                    </div>
                    <p v-if="longTopics.length === 0" class="py-3 text-xs" style="color: var(--text-muted);">
                        {{ text.t("settings.recommendation.emptyLong") }}
                    </p>
                    <ul v-else class="flex flex-col gap-2">
                        <li
                            v-for="item in longTopics"
                            :key="`${item.kind}:${item.key}`"
                            class="flex items-center gap-2.5 rounded-[11px] px-3 py-2"
                            style="background: var(--bg-panel);"
                            :data-cosmos-interest-row="`long:${item.key}`"
                        >
                            <span class="min-w-0 flex-1 truncate text-xs font-medium" style="color: var(--text-main);">{{ item.label }}</span>
                            <div class="h-1.5 w-20 shrink-0 overflow-hidden rounded-full" style="background: var(--bg-subtle);">
                                <div class="h-full rounded-full" style="background: var(--accent-main);" :style="{width: `${Math.min(100, Math.round((item.longScore / maxLongScore) * 100))}%`}" />
                            </div>
                            <span class="w-9 shrink-0 text-right font-[family-name:var(--font-mono)] text-[11px] tabular-nums" style="color: var(--text-secondary);">{{ item.longScore }}</span>
                            <button
                                type="button"
                                class="grid size-6 shrink-0 place-items-center rounded-full transition-colors hover:bg-[var(--bg-hover)]"
                                style="color: var(--text-muted);"
                                :title="text.t('settings.recommendation.deleteInterest')"
                                :aria-label="text.t('settings.recommendation.deleteInterest')"
                                :data-cosmos-rec-delete-interest="`${item.kind}:${item.key}`"
                                @click="void props.workbench.deleteInterest(item.kind, item.key)"
                            >
                                <span class="i-lucide-x size-3.5" aria-hidden="true" />
                            </button>
                        </li>
                    </ul>
                </div>

                <!-- 近 72h 短期热点标签 -->
                <div class="cosmos-settings-well flex flex-col gap-3" data-cosmos-rec-short-topics>
                    <div class="flex items-center justify-between gap-2">
                        <span class="text-sm font-semibold" style="color: var(--text-main);">{{ text.t("settings.recommendation.shortTitle") }}</span>
                        <span class="cosmos-pill cosmos-pill-pine">{{ text.t("settings.recommendation.shortHalfLife") }}</span>
                    </div>
                    <p v-if="shortTopics.length === 0" class="py-3 text-xs" style="color: var(--text-muted);">
                        {{ text.t("settings.recommendation.emptyShort") }}
                    </p>
                    <ul v-else class="flex flex-col gap-2">
                        <li
                            v-for="item in shortTopics"
                            :key="`${item.kind}:${item.key}`"
                            class="flex items-center gap-2.5 rounded-[11px] px-3 py-2"
                            style="background: var(--bg-panel);"
                            :data-cosmos-interest-row="`short:${item.key}`"
                        >
                            <span class="min-w-0 flex-1 truncate text-xs font-medium" style="color: var(--text-main);">{{ item.label }}</span>
                            <div class="h-1.5 w-20 shrink-0 overflow-hidden rounded-full" style="background: var(--bg-subtle);">
                                <div class="h-full rounded-full" style="background: var(--accent-main);" :style="{width: `${Math.min(100, Math.round((item.shortScore / maxShortScore) * 100))}%`}" />
                            </div>
                            <span class="w-9 shrink-0 text-right font-[family-name:var(--font-mono)] text-[11px] tabular-nums" style="color: var(--text-secondary);">{{ item.shortScore }}</span>
                            <button
                                type="button"
                                class="grid size-6 shrink-0 place-items-center rounded-full transition-colors hover:bg-[var(--bg-hover)]"
                                style="color: var(--text-muted);"
                                :title="text.t('settings.recommendation.deleteInterest')"
                                :aria-label="text.t('settings.recommendation.deleteInterest')"
                                :data-cosmos-rec-delete-interest="`${item.kind}:${item.key}`"
                                @click="void props.workbench.deleteInterest(item.kind, item.key)"
                            >
                                <span class="i-lucide-x size-3.5" aria-hidden="true" />
                            </button>
                        </li>
                    </ul>
                </div>
            </div>
        </article>

        <!-- 3. 已屏蔽 / 降权列表（支持一键恢复） -->
        <article class="cosmos-settings-card" data-cosmos-rec-muted>
            <div class="flex items-center justify-between gap-2">
                <div>
                    <h2 class="cosmos-serif text-lg" style="color: var(--text-main);">{{ text.t("settings.recommendation.mutedTitle") }}</h2>
                    <p class="mt-1 text-xs leading-relaxed" style="color: var(--text-secondary);">{{ text.t("settings.recommendation.mutedSubtitle") }}</p>
                </div>
                <span class="cosmos-pill tabular-nums">{{ text.t("settings.recommendation.mutedCount", {n: mutedEntries.length}) }}</span>
            </div>

            <p v-if="mutedEntries.length === 0" class="cosmos-settings-well text-xs" style="color: var(--text-muted);">
                {{ text.t("settings.recommendation.emptyMuted") }}
            </p>
            <ul v-else class="flex flex-col gap-2">
                <li
                    v-for="item in mutedEntries"
                    :key="`${item.kind}:${item.key}`"
                    class="cosmos-settings-well flex flex-wrap items-center justify-between gap-3"
                    :data-cosmos-muted-row="`${item.kind}:${item.key}`"
                >
                    <div class="flex min-w-0 items-center gap-2.5">
                        <span class="cosmos-pill cosmos-pill-clay font-medium">{{ text.t(`settings.recommendation.kind.${item.kind}`) }}</span>
                        <span class="truncate text-sm font-medium" style="color: var(--text-main);">{{ item.label }}</span>
                    </div>
                    <Button
                        size="sm"
                        variant="subtle"
                        icon-class="i-lucide-rotate-ccw"
                        :data-cosmos-rec-unmute="`${item.kind}:${item.key}`"
                        @click="void props.workbench.unmuteInterest(item.kind, item.key)"
                    >{{ text.t("settings.recommendation.restoreBtn") }}</Button>
                </li>
            </ul>
        </article>
    </section>
</template>
