<script setup lang="ts">
import {computed, onBeforeUnmount, ref, watch} from "vue";

import {
    Button,
    DropdownMenu,
    IconButton,
    Popover,
    type DropdownMenuItemData,
} from "@notnotype/nb-ui/components";

import type {RadarDashboardController} from "../dashboard-controller";
import {formatShortDateTime, isExtensionPlatform} from "../formatters";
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

const observedAt = computed(() => props.controller.overviewData.value?.headline?.observedAt ?? null);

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
    <header class="@container shrink-0 select-none">
        <div class="flex min-h-11 flex-wrap items-center justify-between gap-x-4 px-4 py-1.5">
            <div class="flex min-w-0 items-center gap-2.5 @[1180px]:flex-1">
                <Button
                    v-if="showBackToShelf && controller.host.backToShelf"
                    size="xs"
                    variant="subtle"
                    icon-class="i-lucide-arrow-left"
                    @click="controller.host.backToShelf()"
                >
                    {{ t("masthead.backToShelf") }}
                </Button>
                <span class="h-2 w-2 shrink-0 rotate-45 rounded-[1px] bg-[var(--accent-main)]" aria-hidden="true" />
                <span class="shrink-0 font-[family-name:var(--font-display)] text-[length:var(--text-lg)] font-semibold text-[var(--text-main)]">
                    {{ t("masthead.brandTitle") }}
                </span>
                <span v-if="observedAt" class="truncate text-[length:var(--text-xs)] tabular-nums text-[var(--text-muted)]">
                    {{ t("masthead.headlineAsOf", {time: formatShortDateTime(observedAt)}) }}
                </span>
            </div>

            <!-- 声明驱动平台切换条（零硬编码，第 6+ 扩展源自动渲染） -->
            <nav
                ref="platformNav"
                :data-fade-start="fadeStart || undefined"
                :data-fade-end="fadeEnd || undefined"
                @scroll.passive="measurePlatformNav"
                class="radar-platform-nav order-last flex min-w-0 basis-[calc(100%+8px)] items-center -mx-1 gap-0.5 overflow-x-auto px-1 py-1 @[1180px]:order-none @[1180px]:basis-auto"
                :aria-label="t('sidebar.platformsHeading')"
            >
                <button
                    v-for="plat in inlinePlatforms"
                    :key="plat.platform"
                    type="button"
                    :data-testid="`radar-platform-tab-${plat.platform}`"
                    :aria-pressed="controller.selectedPlatform.value === plat.platform"
                    class="nb-focus-ring inline-flex h-7 shrink-0 cursor-pointer items-center gap-1.5 rounded-[var(--radius-control)] border px-2.5 text-[length:var(--text-sm)]"
                    :class="controller.selectedPlatform.value === plat.platform
                        ? 'nb-ui-plate font-semibold text-[var(--text-main)]'
                        : 'border-transparent text-[var(--text-secondary)] hover:bg-[var(--bg-hover)] hover:text-[var(--text-main)]'"
                    style="transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);"
                    @click="controller.switchPlatform(plat.platform)"
                >
                    <span class="nb-ui-bold-stable" :data-label="plat.displayName || plat.platform"><span>{{ plat.displayName || plat.platform }}</span></span>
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
                    class="nb-ui-plate inline-flex h-7 shrink-0 items-center gap-1.5 rounded-[var(--radius-control)] border px-2.5 text-[length:var(--text-sm)] font-semibold text-[var(--text-main)]"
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
                        class="nb-focus-ring inline-flex h-7 shrink-0 items-center gap-1 rounded-[var(--radius-control)] px-2 text-[length:var(--text-xs)] text-[var(--text-muted)] hover:text-[var(--text-main)]"
                    >
                        <span>{{ t("masthead.inactiveGroupLabel") }}</span>
                        <span class="i-lucide-chevron-down h-3 w-3" aria-hidden="true" />
                    </button>
                </DropdownMenu>
            </nav>

            <div class="flex min-w-0 flex-wrap items-center justify-end gap-2 @[1180px]:min-w-max @[1180px]:flex-1 @[1180px]:flex-nowrap">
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
</style>
