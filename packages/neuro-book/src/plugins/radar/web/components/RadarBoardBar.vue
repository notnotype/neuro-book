<script setup lang="ts">
import {computed} from "vue";

import type {GenderChannel} from "@notnotype/nb-radar/contracts";
import {FilterBar, ViewSwitch, type FilterBarOption, type ViewSwitchOption} from "@notnotype/nb-ui/components";

import type {RadarDashboardController} from "../dashboard-controller";
import {resolveBoardDisplayName, resolveMetricLabel} from "../formatters";
import {useRadarText} from "../text";

defineOptions({name: "RadarBoardBar"});

const props = defineProps<{
    controller: RadarDashboardController;
}>();

defineSlots<{
    /** 首行末端：宿主放“展开单书详情”这类只属于当前布局档位的按钮。 */
    trailing?(): unknown;
}>();

const t = useRadarText();

const channelOptions = computed<ViewSwitchOption[]>(() => [
    {value: "mixed", label: t("masthead.channelAll")},
    {value: "male", label: t("masthead.channelMale")},
    {value: "female", label: t("masthead.channelFemale")},
]);

const compareOptions = computed<ViewSwitchOption[]>(() => [
    {value: 1, label: t("masthead.compare1d")},
    {value: 7, label: t("masthead.compare7d")},
    {value: 30, label: t("masthead.compare30d")},
]);

const boardOptions = computed<FilterBarOption[]>(() => {
    const literal = props.controller.overviewData.value?.literalSnapshot ?? null;
    const locale = props.controller.locale.value;
    const ch = props.controller.genderChannel.value;
    const list = props.controller.boards.value.filter((b) => (
        ch === "mixed" || b.genderChannel === "mixed" || b.genderChannel === ch
    ));
    return [
        {value: "__merged__", label: t("masthead.mergedOverview")},
        ...list.map((b) => ({
            value: b.boardId,
            label: resolveBoardDisplayName(b.boardId, props.controller.boards.value, literal, locale),
        })),
    ];
});

const primaryMetricTag = computed(() => {
    const pm = props.controller.primaryMetric.value;
    if (pm === null) return t("masthead.headlinePureRank");
    const resolved = resolveMetricLabel(
        pm.key,
        props.controller.metrics.value,
        props.controller.overviewData.value?.literalSnapshot ?? null,
        props.controller.locale.value,
    );
    return t("masthead.headlineMetricIsolation", {label: resolved.label});
});

const headline = computed(() => props.controller.overviewData.value?.headline ?? null);
const overviewReport = computed(() => props.controller.overviewData.value?.overview ?? null);
</script>

<template>
    <div class="@container shrink-0 select-none">
        <div class="flex flex-wrap items-center gap-x-4 gap-y-1.5 px-5 py-2 @max-[640px]:px-3.5">
            <div class="min-w-0 flex-1 basis-[280px]" data-testid="radar-board-select">
                <FilterBar
                    size="sm"
                    :model-value="controller.boardScope.value"
                    :options="boardOptions"
                    :aria-label="t('masthead.boardsLabel')"
                    active-item-class="radar-board-active"
                    @update:model-value="(val) => controller.setBoardScope(String(val))"
                />
            </div>
            <div class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                <ViewSwitch
                    size="sm"
                    :model-value="controller.genderChannel.value"
                    :options="channelOptions"
                    :aria-label="t('masthead.channelLabel')"
                    data-testid="radar-channel-filter"
                    @update:model-value="(val) => controller.setGenderChannel(val as GenderChannel)"
                />
                <span class="h-4 w-px bg-[var(--divider)]" aria-hidden="true" />
                <ViewSwitch
                    size="sm"
                    :model-value="controller.compareDays.value"
                    :options="compareOptions"
                    :aria-label="t('masthead.compareLabel')"
                    data-testid="radar-compare-select"
                    @update:model-value="(val) => controller.setCompareDays(val as 1 | 7 | 30)"
                />
                <slot name="trailing" />
            </div>
        </div>

        <!-- 可点的事实计数；提示条与它同行，出现时不推动下方榜单 -->
        <div
            v-if="headline"
            class="mx-5 flex min-h-8 flex-wrap items-center justify-between gap-2 border-t border-[var(--divider)] py-0.5 text-[length:var(--text-xs)] @max-[640px]:mx-3.5"
        >
            <div class="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[var(--text-secondary)]">
                <span class="pr-1 font-medium text-[var(--text-main)]">
                    {{ primaryMetricTag }}
                </span>

                <button
                    type="button"
                    data-testid="radar-epigraph-all"
                    class="nb-focus-ring inline-flex min-h-6 items-center rounded-[var(--radius-inline)] px-1.5 tabular-nums hover:bg-[var(--bg-hover)] hover:text-[var(--text-main)]"
                    @click="controller.toggleHeadlineFilter('all')"
                >
                    {{ t("masthead.headlineCoverage", {boards: headline.coveredBoardCount, works: headline.uniqueWorkCount}) }}
                </button>

                <button
                    v-if="headline.comparableWorkCount > 0"
                    type="button"
                    data-testid="radar-epigraph-comparable"
                    class="nb-focus-ring inline-flex min-h-6 items-center rounded-[var(--radius-inline)] px-1.5 tabular-nums"
                    :class="controller.filter.onlyComparable
                        ? 'bg-[var(--accent-bg)] font-medium text-[var(--accent-text)]'
                        : 'hover:bg-[var(--bg-hover)] hover:text-[var(--text-main)]'"
                    @click="controller.toggleHeadlineFilter('comparable')"
                >
                    {{ t("masthead.headlineComparable", {count: headline.comparableWorkCount}) }}
                </button>

                <button
                    v-if="headline.newEntryCount > 0"
                    type="button"
                    data-testid="radar-epigraph-new"
                    class="nb-focus-ring inline-flex min-h-6 items-center rounded-[var(--radius-inline)] px-1.5 tabular-nums"
                    :class="controller.filter.onlyNewEntries
                        ? 'bg-[var(--accent-bg)] font-medium text-[var(--accent-text)]'
                        : 'hover:bg-[var(--bg-hover)] hover:text-[var(--text-main)]'"
                    @click="controller.toggleHeadlineFilter('newEntries')"
                >
                    {{ t("masthead.headlineNewEntries", {count: headline.newEntryCount}) }}
                </button>

                <span
                    v-if="overviewReport?.isEqualCapped && overviewReport.perGenreCap"
                    class="inline-flex items-center gap-1.5 px-1.5 tabular-nums text-[var(--status-warning)]"
                >
                    <span class="h-1.5 w-1.5 shrink-0 rotate-45 bg-current" aria-hidden="true" />
                    {{ t("masthead.headlineEqualCap", {cap: overviewReport.perGenreCap}) }}
                </span>

                <span
                    v-if="overviewReport && overviewReport.excludedNonfictionCount > 0"
                    class="px-1.5 tabular-nums text-[var(--text-muted)]"
                >
                    {{ t("masthead.headlineExcludedNonfiction", {count: overviewReport.excludedNonfictionCount}) }}
                </span>

                <span
                    v-if="headline.uncollectedBoardLabels.length > 0"
                    class="max-w-[260px] truncate px-1.5 text-[var(--text-muted)]"
                    :title="headline.uncollectedBoardLabels.join('、')"
                >
                    {{ t("masthead.headlineUncollected", {labels: headline.uncollectedBoardLabels.slice(0, 2).join(t("common.listSeparator"))}) }}
                </span>

            </div>

            <!-- 手动节选锁定提示 / 冻结新快照提示 / 快照过期恢复提示（与题记同行，不插拔文档流） -->
            <div class="flex flex-wrap items-center gap-1.5">
                <div
                    v-if="controller.isExcerptView.value"
                    role="status"
                    data-testid="radar-excerpt-mode-banner"
                    class="flex items-center gap-2 rounded-[var(--radius-inline)] border border-[var(--status-info-border)] bg-[var(--status-info-bg)] px-2 py-0.5 text-[length:var(--text-2xs)] text-[var(--text-main)]"
                >
                    <span>{{ t("masthead.excerptModeBanner") }}</span>
                    <button
                        type="button"
                        data-testid="radar-exit-excerpt-btn"
                        class="nb-focus-ring inline-flex min-h-6 items-center px-1 font-medium text-[var(--accent-text)] underline"
                        @click="controller.exitExcerptSliceView()"
                    >
                        {{ t("masthead.exitExcerptMode") }}
                    </button>
                </div>

                <div
                    v-if="controller.sliceExpiredBanner.value"
                    role="alert"
                    data-testid="radar-slice-expired-banner"
                    class="flex items-center gap-2 rounded-[var(--radius-inline)] border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-2 py-0.5 text-[length:var(--text-2xs)] text-[var(--text-main)]"
                >
                    <span>{{ t("masthead.sliceExpiredBanner") }}</span>
                    <button
                        type="button"
                        class="nb-focus-ring inline-flex min-h-6 items-center px-1 font-medium text-[var(--accent-text)] underline"
                        @click="controller.switchToLatestSlices()"
                    >
                        {{ t("masthead.recoverLatest") }}
                    </button>
                </div>
                <div
                    v-else-if="controller.hasNewerSlicesBanner.value"
                    role="status"
                    data-testid="radar-new-slices-banner"
                    class="flex items-center gap-2 rounded-[var(--radius-inline)] border border-[var(--status-info-border)] bg-[var(--status-info-bg)] px-2 py-0.5 text-[length:var(--text-2xs)] text-[var(--text-main)]"
                >
                    <span>{{ t("masthead.newSlicesBanner") }}</span>
                    <button
                        type="button"
                        data-testid="radar-switch-latest-btn"
                        class="nb-focus-ring inline-flex min-h-6 items-center px-1 font-medium text-[var(--accent-text)] underline"
                        @click="controller.switchToLatestSlices()"
                    >
                        {{ t("masthead.switchToLatest") }}
                    </button>
                </div>
            </div>
        </div>
    </div>
</template>

<style scoped>
/* 榜单是这一行的主选择，选中用强调色块，与右侧两组浮纸切换分出主次。 */
:deep(.radar-board-active.nb-ui-plate) {
    border-color: transparent;
    background-color: var(--accent-bg);
    box-shadow: none;
    color: var(--accent-text);
}
</style>
