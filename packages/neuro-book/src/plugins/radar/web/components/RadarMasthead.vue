<script setup lang="ts">
import {computed, onBeforeUnmount, ref, watch} from "vue";

import type {GenderChannel} from "@notnotype/nb-radar/contracts";
import {
    Button,
    DropdownMenu,
    FilterBar,
    IconButton,
    Popover,
    Select,
    type DropdownMenuItemData,
    type FilterBarOption,
    type SelectOption,
} from "@notnotype/nb-ui/components";

import type {RadarDashboardController} from "../dashboard-controller";
import {
    formatShortDateTime,
    isExtensionPlatform,
    resolveBoardDisplayName,
    resolveMetricLabel,
} from "../formatters";
import {useRadarText} from "../text";
import RadarChannelPopover from "./RadarChannelPopover.vue";

defineOptions({name: "RadarMasthead"});

const props = withDefaults(defineProps<{
    controller: RadarDashboardController;
    showBackToShelf?: boolean;
}>(), {
    showBackToShelf: false,
});

const t = useRadarText();
const datePickerOpen = ref(false);

const inlinePlatforms = computed(() => props.controller.activePlatforms.value);
const inactivePlatforms = computed(() => props.controller.inactivePlatformsWithHistory.value);

const inactiveDropdownItems = computed<DropdownMenuItemData[]>(() =>
    inactivePlatforms.value.map((p) => ({
        id: p.platform,
        label: p.displayName || p.platform,
        description: t("masthead.inactiveSourceTag"),
        type: "radio" as const,
        group: "inactive-platform",
        checked: props.controller.selectedPlatform.value === p.platform,
    })),
);

const channelOptions = computed<FilterBarOption[]>(() => [
    {value: "mixed", label: t("masthead.channelAll"), iconClass: "i-lucide-layers"},
    {value: "male", label: t("masthead.channelMale"), iconClass: "i-lucide-mars"},
    {value: "female", label: t("masthead.channelFemale"), iconClass: "i-lucide-venus"},
]);

const compareOptions = computed<SelectOption[]>(() => [
    {value: "1", label: t("masthead.compare1d")},
    {value: "7", label: t("masthead.compare7d")},
    {value: "30", label: t("masthead.compare30d")},
]);

const boardOptions = computed<SelectOption[]>(() => {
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

const moreMenuItems = computed<DropdownMenuItemData[]>(() => [
    {
        id: "export-brief",
        label: t("masthead.menuExportBrief"),
        iconClass: "i-lucide-file-text",
    },
    {
        id: "export-csv",
        label: t("masthead.menuExportTable"),
        iconClass: "i-lucide-table",
    },
    {
        id: "export-stylelab",
        label: t("masthead.menuExportStyleLab"),
        iconClass: "i-lucide-package",
    },
    {
        id: "sep-1",
        label: "",
        separator: true,
    },
    {
        id: "storage-schedule",
        label: t("masthead.menuStorageAndSchedule"),
        iconClass: "i-lucide-database",
    },
    ...(props.controller.host.openSettingsSection
        ? [{
            id: "open-settings",
            label: t("masthead.menuOpenSettings"),
            iconClass: "i-lucide-settings",
        }]
        : []),
]);

function handleMoreSelect(id: string): void {
    if (id === "export-brief") {
        void props.controller.openExportDialog("markdown_brief");
    } else if (id === "export-csv") {
        void props.controller.openExportDialog("csv_table");
    } else if (id === "export-stylelab") {
        void props.controller.openStyleLabDialog();
    } else if (id === "storage-schedule") {
        void props.controller.openStorageDialog();
    } else if (id === "open-settings") {
        props.controller.host.openSettingsSection?.();
    }
}

function handlePickDate(date: string | undefined): void {
    datePickerOpen.value = false;
    void props.controller.pickSnapshotDate(date);
}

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

/** 平台页签放不下时横向滚动：还能往哪边滚，哪边就渐隐，不把半个字硬切在边上。 */
const platformNav = ref<HTMLElement | null>(null);
const fadeStart = ref(false);
const fadeEnd = ref(false);

function measurePlatformNav(): void {
    const el = platformNav.value;
    if (el === null) return;
    fadeStart.value = el.scrollLeft > 1;
    fadeEnd.value = el.scrollLeft + el.clientWidth < el.scrollWidth - 1;
}

let navObserver: ResizeObserver | null = null;
watch(platformNav, (el) => {
    navObserver?.disconnect();
    navObserver = null;
    if (el === null || typeof ResizeObserver === "undefined") return;
    navObserver = new ResizeObserver(measurePlatformNav);
    navObserver.observe(el);
}, {flush: "post"});
// 平台目录到达后页签变多，容器自身尺寸不一定变
watch(() => props.controller.platforms.value.length, measurePlatformNav, {flush: "post"});
onBeforeUnmount(() => navObserver?.disconnect());
</script>

<template>
    <header class="shrink-0 border-b border-[var(--divider)] bg-[var(--toolbar-surface)] select-none">
        <!-- 第一行：平台切换、榜单/周期/历史快照回拨器、通道胶囊与更多菜单 -->
        <div class="flex flex-wrap items-center justify-between gap-x-3 gap-y-1.5 px-3.5 py-2">
            <div class="flex min-w-0 flex-wrap items-center gap-2">
                <Button
                    v-if="showBackToShelf && controller.host.backToShelf"
                    size="xs"
                    variant="subtle"
                    icon-class="i-lucide-arrow-left"
                    @click="controller.host.backToShelf()"
                >
                    {{ t("masthead.backToShelf") }}
                </Button>

                <div class="flex items-baseline gap-1.5 pr-1">
                    <span class="font-[family-name:var(--font-display)] text-[length:var(--text-md)] font-semibold tracking-tight text-[var(--text-main)]">
                        {{ t("masthead.brandTitle") }}
                    </span>
                </div>

                <!-- 声明驱动平台切换条（零硬编码，第 6+ 扩展源自动渲染） -->
                <nav
                    ref="platformNav"
                    :data-fade-start="fadeStart || undefined"
                    :data-fade-end="fadeEnd || undefined"
                    @scroll.passive="measurePlatformNav"
                    class="radar-platform-nav flex max-w-full items-center gap-1 overflow-x-auto rounded-[var(--radius-control)] bg-[var(--bg-subtle)] p-1"
                    :aria-label="t('sidebar.platformsHeading')"
                >
                    <button
                        v-for="plat in inlinePlatforms"
                        :key="plat.platform"
                        type="button"
                        :data-testid="`radar-platform-tab-${plat.platform}`"
                        :aria-pressed="controller.selectedPlatform.value === plat.platform"
                        class="nb-focus-ring inline-flex h-6 shrink-0 items-center gap-1 rounded-[max(2px,calc(var(--radius-control)-2px))] px-2.5 text-[length:var(--text-xs)]"
                        :class="controller.selectedPlatform.value === plat.platform
                            ? 'bg-[var(--bg-panel)] font-medium text-[var(--text-main)] shadow-[var(--elevation-raised)]'
                            : 'text-[var(--text-secondary)] hover:text-[var(--text-main)]'"
                        style="transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);"
                        @click="controller.switchPlatform(plat.platform)"
                    >
                        <span>{{ plat.displayName || plat.platform }}</span>
                        <span
                            v-if="isExtensionPlatform(plat)"
                            class="rounded-[var(--radius-inline)] bg-[var(--accent-bg)] px-1 text-[length:var(--text-2xs)] text-[var(--accent-text)]"
                        >
                            {{ t("masthead.pluginSourceTag") }}
                        </span>
                    </button>

                    <!-- 已选中的历史停用源回显签 -->
                    <span
                        v-if="controller.currentPlatformInfo.value && !controller.currentPlatformInfo.value.active"
                        class="inline-flex h-6 shrink-0 items-center gap-1 rounded-[max(2px,calc(var(--radius-control)-2px))] bg-[var(--bg-panel)] px-2.5 text-[length:var(--text-xs)] font-medium text-[var(--text-main)] shadow-[var(--elevation-raised)]"
                    >
                        <span>{{ controller.currentPlatformInfo.value.displayName }}</span>
                        <span class="rounded-[var(--radius-inline)] bg-[var(--status-warning-bg)] px-1 text-[length:var(--text-2xs)] text-[var(--status-warning)]">
                            {{ t("masthead.inactiveSourceTag") }}
                        </span>
                    </span>

                    <DropdownMenu
                        v-if="inactivePlatforms.length > 0"
                        :items="inactiveDropdownItems"
                        align="start"
                        @select="(id) => controller.switchPlatform(id)"
                    >
                        <button
                            type="button"
                            data-testid="radar-inactive-sources-menu"
                            class="nb-focus-ring inline-flex h-6 shrink-0 items-center gap-1 rounded-[max(2px,calc(var(--radius-control)-2px))] px-2 text-[length:var(--text-2xs)] text-[var(--text-muted)] hover:text-[var(--text-main)]"
                        >
                            <span>{{ t("masthead.inactiveGroupLabel") }}</span>
                            <span class="i-lucide-chevron-down h-3 w-3" aria-hidden="true" />
                        </button>
                    </DropdownMenu>
                </nav>
            </div>

            <div class="flex min-w-0 flex-wrap items-center gap-1.5">
                <div
                    class="min-w-0 max-w-full shrink-0"
                    :class="controller.locale.value.startsWith('en') ? 'w-[264px]' : 'w-[198px]'"
                >
                    <FilterBar
                        size="sm"
                        :model-value="controller.genderChannel.value"
                        :options="channelOptions"
                        :aria-label="t('masthead.channelAll')"
                        data-testid="radar-channel-filter"
                        @update:model-value="(val) => controller.setGenderChannel(val as GenderChannel)"
                    />
                </div>

                <div class="w-[168px] shrink-0">
                    <Select
                        size="sm"
                        :model-value="controller.boardScope.value"
                        :options="boardOptions"
                        data-testid="radar-board-select"
                        @update:model-value="(val) => controller.setBoardScope(val)"
                    />
                </div>

                <div class="w-[98px] shrink-0">
                    <Select
                        size="sm"
                        :model-value="String(controller.compareDays.value)"
                        :options="compareOptions"
                        :aria-label="t('masthead.compare7d')"
                        data-testid="radar-compare-select"
                        @update:model-value="(val) => controller.setCompareDays(Number(val) as 1 | 7 | 30)"
                    />
                </div>

                <!-- 历史快照日期回拨器 ◀ YYYY-MM-DD ▶ -->
                <div
                    class="inline-flex h-[var(--control-h-sm)] shrink-0 items-center rounded-[var(--radius-control)] border border-[var(--control-outline)] bg-[var(--control-surface)] px-0.5"
                    data-testid="radar-date-stepper"
                >
                    <IconButton
                        size="xs"
                        icon-class="i-lucide-chevron-left"
                        :aria-label="t('masthead.prevDate')"
                        :title="t('masthead.prevDate')"
                        :disabled="!controller.canStepPrevDate.value"
                        data-testid="radar-date-prev"
                        @click="controller.stepSnapshotDate(-1)"
                    />
                    <Popover
                        v-model:open="datePickerOpen"
                        align="center"
                        :title="t('masthead.calendarHeading')"
                        content-class="w-[236px]"
                    >
                        <template #trigger>
                            <button
                                type="button"
                                data-testid="radar-date-current"
                                :aria-label="t('masthead.pickDate')"
                                class="nb-focus-ring inline-flex h-6 items-center px-2 text-[length:var(--text-xs)] font-medium tabular-nums text-[var(--text-main)] hover:text-[var(--accent-text)]"
                            >
                                {{ controller.currentSnapshotDate.value ?? t("masthead.noSnapshotDate") }}
                            </button>
                        </template>
                        <div class="flex max-h-[260px] flex-col gap-1 overflow-y-auto px-3 py-2.5 nb-ui-scrollbar-thin">
                            <button
                                v-if="controller.availableDates.value.length > 0"
                                type="button"
                                class="nb-focus-ring mb-1 flex items-center justify-between rounded-[var(--radius-inline)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-[length:var(--text-xs)] font-medium text-[var(--accent-text)] hover:bg-[var(--bg-hover)]"
                                @click="handlePickDate(undefined)"
                            >
                                <span>{{ t("masthead.jumpLatest") }}</span>
                                <span class="tabular-nums text-[length:var(--text-2xs)] text-[var(--text-muted)]">
                                    {{ controller.availableDates.value[0] }}
                                </span>
                            </button>
                            <button
                                v-for="d in controller.availableDates.value"
                                :key="d"
                                type="button"
                                :data-testid="`radar-date-option-${d}`"
                                class="nb-focus-ring flex items-center justify-between rounded-[var(--radius-inline)] px-2.5 py-1 text-[length:var(--text-xs)] tabular-nums"
                                :class="controller.currentSnapshotDate.value === d
                                    ? 'bg-[var(--accent-bg)] font-medium text-[var(--accent-text)]'
                                    : 'text-[var(--text-main)] hover:bg-[var(--bg-hover)]'"
                                @click="handlePickDate(d)"
                            >
                                <span>{{ d }}</span>
                                <span
                                    v-if="controller.currentSnapshotDate.value === d"
                                    class="i-lucide-check h-3.5 w-3.5"
                                    aria-hidden="true"
                                />
                            </button>
                        </div>
                    </Popover>
                    <IconButton
                        size="xs"
                        icon-class="i-lucide-chevron-right"
                        :aria-label="t('masthead.nextDate')"
                        :title="t('masthead.nextDate')"
                        :disabled="!controller.canStepNextDate.value"
                        data-testid="radar-date-next"
                        @click="controller.stepSnapshotDate(1)"
                    />
                </div>

                <RadarChannelPopover :controller="controller" />

                <DropdownMenu
                    :items="moreMenuItems"
                    align="end"
                    @select="handleMoreSelect"
                >
                    <IconButton
                        size="sm"
                        icon-class="i-lucide-ellipsis"
                        :aria-label="t('masthead.moreActions')"
                        :title="t('masthead.moreActions')"
                        data-testid="radar-more-tools-btn"
                    />
                </DropdownMenu>
            </div>
        </div>

        <!-- 第二行：单行可点击确定性楷体事实题记 + 同轨冻结新快照非打扰提示（零纵向跳动） -->
        <div
            v-if="headline && !controller.isColdStart.value"
            class="flex min-h-[28px] flex-wrap items-center justify-between gap-2 border-t border-[var(--divider)] px-3.5 py-0.5 text-[length:var(--text-xs)]"
        >
            <div class="radar-epigraph flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-0.5 text-[var(--text-secondary)]">
                <span v-if="headline.observedAt" class="tabular-nums text-[var(--text-muted)]">
                    {{ t("masthead.headlineAsOf", {time: formatShortDateTime(headline.observedAt)}) }}
                </span>

                <span v-if="headline.observedAt" class="text-[var(--border-strong)]" aria-hidden="true">/</span>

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
                    class="tabular-nums text-[var(--text-muted)]"
                >
                    {{ t("masthead.headlineEqualCap", {cap: overviewReport.perGenreCap}) }}
                </span>

                <span
                    v-if="overviewReport && overviewReport.excludedNonfictionCount > 0"
                    class="tabular-nums text-[var(--text-muted)]"
                >
                    {{ t("masthead.headlineExcludedNonfiction", {count: overviewReport.excludedNonfictionCount}) }}
                </span>

                <span
                    v-if="headline.uncollectedBoardLabels.length > 0"
                    class="max-w-[260px] truncate text-[var(--text-muted)]"
                    :title="headline.uncollectedBoardLabels.join('、')"
                >
                    {{ t("masthead.headlineUncollected", {labels: headline.uncollectedBoardLabels.slice(0, 2).join(t("common.listSeparator"))}) }}
                </span>

                <span class="text-[length:var(--text-2xs)] text-[var(--text-muted)]">
                    {{ primaryMetricTag }}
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
    </header>
</template>

<style scoped>
.radar-platform-nav {
    --radar-fade-start: 0px;
    --radar-fade-end: 0px;
    scrollbar-width: none;
    mask-image: linear-gradient(to right, transparent, black var(--radar-fade-start), black calc(100% - var(--radar-fade-end)), transparent);
}

.radar-platform-nav[data-fade-start] {
    --radar-fade-start: 24px;
}

.radar-platform-nav[data-fade-end] {
    --radar-fade-end: 24px;
}

.radar-epigraph {
    font-family: var(--font-emphasis, var(--font-display));
    font-style: normal;
}
</style>
