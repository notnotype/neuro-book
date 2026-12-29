<script setup lang="ts">
import {computed, ref, watch} from "vue";

import {
    Button,
    DropdownMenu,
    IconButton,
    Input,
    Select,
    Tabs,
    type DropdownMenuItemData,
    type SelectOption,
    type TabsItem,
} from "@notnotype/nb-ui/components";

import type {RadarDashboardController} from "../dashboard-controller";
import {
    computeBookAgeDays,
    distinctFormerTitles,
    formatMetricValue,
    formatWordCount,
    resolveRadarLabel,
    supportsCapability,
} from "../formatters";
import {useRadarText} from "../text";
import {medianCommentCount} from "./RadarBookDossier";
import RadarCommentCard from "./RadarCommentCard.vue";
import RadarDossierTrajectory from "./RadarDossierTrajectory.vue";
import RadarParaContext from "./RadarParaContext.vue";
import RadarPulseSpectrum from "./RadarPulseSpectrum.vue";
import RadarSamplingPanel from "./RadarSamplingPanel.vue";

defineOptions({name: "RadarBookDossier"});

const props = withDefaults(defineProps<{
    controller: RadarDashboardController;
    showBackButton?: boolean;
    inDrawer?: boolean;
}>(), {
    showBackButton: false,
    inDrawer: false,
});

const emit = defineEmits<{
    (event: "back"): void;
    (event: "close"): void;
}>();

const t = useRadarText();

const watchNoteDraft = ref("");
const supplementPanelOpen = ref(false);
const introOpen = ref(false);

const dossier = computed(() => props.controller.dossierData.value);
const formerTitles = computed(() => {
    const data = dossier.value;
    if (data === null) return [];
    return distinctFormerTitles(data.work.formerTitles, [data.work.title, data.latestLiveTitle ?? ""]);
});
const work = computed(() => dossier.value?.work ?? null);
const paraCtx = computed(() => props.controller.paraContext.value);

watch(
    () => work.value?.watchNote,
    (note) => {
        watchNoteDraft.value = note ?? "";
    },
    {immediate: true},
);

watch(
    [() => props.controller.selectedWorkUid.value, () => dossier.value?.selectedChapterId],
    () => {
        supplementPanelOpen.value = false;
    },
);

function handleSaveWatchNote(): void {
    const w = work.value;
    if (!w) return;
    if ((w.watchNote ?? "") === watchNoteDraft.value.trim()) return;
    void props.controller.toggleWorkStar(w.workUid, true, watchNoteDraft.value.trim() || null);
}

const bookAgeDays = computed(() =>
    computeBookAgeDays(work.value?.firstPublishedAt, props.controller.currentSnapshotDate.value),
);

const sampledChapters = computed(() =>
    (dossier.value?.toc ?? []).filter(
        (c) => c.visibility.body.status === "complete" || c.visibility.body.status === "partial",
    ),
);

const chapterOptions = computed<SelectOption[]>(() =>
    sampledChapters.value.map((c) => ({
        value: c.chapterId,
        label: `${c.chapterIndex}. ${c.chapterTitle}`,
        description: c.isVip ? t("common.vipBadge") : t("common.freeBadge"),
    })),
);

const selectedTocEntry = computed(() =>
    (dossier.value?.toc ?? []).find((c) => c.chapterId === dossier.value?.selectedChapterId) ?? null,
);

const corpusTabItems = computed<TabsItem[]>(() => [
    {value: "pulse", label: t("dossier.tabParaPulse")},
    {
        value: "chapter_comments",
        label: t("dossier.tabChapterComments"),
        ...(paraCtx.value && paraCtx.value.chapterCommentsPage.length > 0
            ? {count: paraCtx.value.chapterCommentsPage.length}
            : {}),
    },
    {
        value: "book_reviews",
        label: t("dossier.tabBookReviews"),
        ...(dossier.value && dossier.value.reviewSummary.totalSampled > 0
            ? {count: dossier.value.reviewSummary.totalSampled}
            : {}),
    },
]);

// 无段评平台自适应判定（按章盖楼 / 原生 App 段评限制 / 全章 0 评）
const pulseMode = computed<"pulse" | "chapter-centric" | "app-only" | "zero-comments">(() => {
    const toc = selectedTocEntry.value;
    const platInfo = props.controller.platforms.value.find((p) => p.platform === work.value?.platform);
    const reason = toc?.visibility.paraCounts.reasonCode ?? paraCtx.value?.visibility.paraCounts.reasonCode ?? null;
    if (reason === "app-only-skipped") {
        return "app-only";
    }
    if (reason === "platform-chapter-centric") {
        return "chapter-centric";
    }
    if (platInfo && !supportsCapability(platInfo.capabilities.paragraphComments)) {
        return supportsCapability(platInfo.capabilities.chapterComments) ? "chapter-centric" : "app-only";
    }
    const pulses = dossier.value?.paragraphPulses ?? [];
    const anyComments = pulses.some((p) => p.observed && (p.commentCount ?? 0) > 0);
    if (pulses.length > 0 && !anyComments && pulses.every((p) => p.observed)) {
        return "zero-comments";
    }
    return "pulse";
});

const platformName = computed(() =>
    props.controller.platforms.value.find((p) => p.platform === work.value?.platform)?.displayName ?? work.value?.platform ?? "",
);

/** 当前榜单页里的这一行：名次与周期涨幅只有榜单行带着；不在这一页时不显示，不拿旧值顶替。 */
const boardRow = computed(() => (props.controller.worksPage.value?.rows ?? []).find((r) => r.workUid === work.value?.workUid) ?? null);

interface StatCell {
    readonly key: string;
    readonly label: string;
    readonly value: string;
}

const statCells = computed<StatCell[]>(() => {
    const data = dossier.value;
    if (data === null) return [];
    const locale = props.controller.locale.value;
    const cells = data.metrics.map((m): StatCell => ({
        key: m.key,
        label: resolveRadarLabel(m.label, locale, m.key),
        value: formatMetricValue(
            data.work.extraMetrics[m.key] ?? (data.work.primaryMetricKey === m.key ? data.work.primaryMetricValue : null),
            m,
            {locale, literalSnapshot: data.literalSnapshot, withUnit: true},
        ),
    }));
    const pct = boardRow.value?.periodResetCrossed === false ? boardRow.value.metricDeltaPct : null;
    if (pct !== null && Number.isFinite(pct)) {
        cells.push({
            key: "__delta__",
            label: t("dossier.statTrend", {days: props.controller.compareDays.value}),
            value: `${pct > 0 ? "+" : ""}${pct.toFixed(1)}%`,
        });
    }
    return cells;
});

const serialText = computed(() => {
    const status = work.value?.serialStatus;
    if (status === "ongoing") return t("table.statusOngoing");
    if (status === "completed") return t("table.statusCompleted");
    if (status === "hiatus") return t("table.statusHiatus");
    return "";
});

/** 简介长过三行左右才给展开钮。 */
const introLong = computed(() => (work.value?.introText?.length ?? 0) > 88);

const chapterFacts = computed(() => {
    const toc = selectedTocEntry.value;
    if (toc === null) return "";
    const median = medianCommentCount(dossier.value?.paragraphPulses ?? []);
    return [
        toc.volumeName,
        toc.charCount !== null ? t("dossier.chapterChars", {count: toc.charCount.toLocaleString("en-US")}) : null,
        median !== null ? t("dossier.chapterMedian", {count: median}) : null,
    ].filter(Boolean).join(" · ");
});

const showSupplementPanel = computed(() => {
    const uid = work.value?.workUid;
    if (!uid) return false;
    return (
        supplementPanelOpen.value ||
        props.controller.samplingInProgress.value ||
        (props.controller.samplingPreview.value !== null && props.controller.samplingPreview.value.workUid === uid) ||
        props.controller.samplingCustomRangeOpen.value ||
        (props.controller.samplingResultNotice.value !== null && props.controller.samplingResultNotice.value.workUid === uid)
    );
});

const moreStudyMenuItems = computed<DropdownMenuItemData[]>(() => {
    const uid = work.value?.workUid;
    return [
        {
            id: "stylelab-work",
            label: t("masthead.menuExportStyleLab"),
            iconClass: "i-lucide-package",
            disabled: !uid,
        },
        {
            id: "brief-work",
            label: t("masthead.menuExportBrief"),
            iconClass: "i-lucide-file-text",
            disabled: !uid,
        },
        {id: "sep-p2", label: "", separator: true},
        {
            id: "p2-reader",
            label: t("dossier.p2ReaderUnavailable"),
            iconClass: "i-lucide-book-open",
            disabled: true,
        },
        {
            id: "p2-story",
            label: t("dossier.p2StoryUnavailable"),
            iconClass: "i-lucide-git-fork",
            disabled: true,
        },
        {
            id: "p2-style",
            label: t("dossier.p2StyleMatchUnavailable"),
            iconClass: "i-lucide-feather",
            disabled: true,
        },
        {
            id: "p2-arena",
            label: t("dossier.p2MultiCompareUnavailable"),
            iconClass: "i-lucide-layout-grid",
            disabled: true,
        },
    ];
});

function handleMoreStudySelect(id: string): void {
    const uid = work.value?.workUid;
    if (!uid) return;
    if (id === "stylelab-work") {
        void props.controller.openStyleLabDialog([uid]);
    } else if (id === "brief-work") {
        void props.controller.openExportDialog("markdown_brief", [uid]);
    }
}

const maxNegBucketTotal = computed(() => {
    let m = 1;
    for (const b of dossier.value?.reviewSummary.negativeReviewProgressBuckets ?? []) {
        if (b.negativeCount > m) m = b.negativeCount;
    }
    return m;
});

const dossierScrollRef = ref<HTMLElement | null>(null);

watch(
    () => props.controller.selectedWorkUid.value,
    () => {
        introOpen.value = false;
        if (dossierScrollRef.value) {
            dossierScrollRef.value.scrollTop = 0;
        }
    },
);
</script>

<template>
    <aside
        data-testid="radar-book-dossier"
        class="flex h-full w-full flex-col bg-[var(--bg-panel)] text-[length:var(--text-xs)]"
    >
        <!-- 顶部导航/收起栏 -->
        <div class="flex shrink-0 items-center justify-between gap-2 px-4 pt-2.5 pb-1 select-none">
            <div class="flex min-w-0 items-center gap-1.5">
                <Button
                    v-if="showBackButton"
                    size="xs"
                    variant="secondary"
                    icon-class="i-lucide-arrow-left"
                    data-testid="radar-dossier-back-btn"
                    @click="emit('back')"
                >
                    {{ t("dossier.backToList") }}
                </Button>
                <span v-if="work" class="truncate text-[length:var(--text-xs)] text-[var(--text-muted)]">
                    {{ t("dossier.eyebrow", {platform: platformName}) }}
                </span>
            </div>

            <div class="flex shrink-0 items-center gap-1">
                <span v-if="boardRow && boardRow.rankPos !== null" class="pr-1 text-[length:var(--text-xs)] tabular-nums text-[var(--text-secondary)]">
                    {{ t("dossier.currentRank", {rank: boardRow.rankPos}) }}<template v-if="work && work.honorBadges.length > 0"> · {{ work.honorBadges[0] }}</template>
                </span>
                <button
                    v-if="work"
                    type="button"
                    data-testid="radar-dossier-star-btn"
                    :aria-label="work.isStarred ? t('table.starRemove') : t('table.starAdd')"
                    :aria-pressed="Boolean(work.isStarred)"
                    class="nb-focus-ring inline-flex h-6 w-6 items-center justify-center rounded-[var(--radius-inline)] hover:bg-[var(--bg-hover)]"
                    :class="work.isStarred ? 'text-[var(--status-warning)]' : 'text-[var(--text-muted)]'"
                    @click="controller.toggleWorkStar(work.workUid, !work.isStarred)"
                >
                    <span class="h-4 w-4" :class="work.isStarred ? 'i-lucide-star fill-current' : 'i-lucide-star'" />
                </button>
                <IconButton
                    v-if="!showBackButton"
                    size="xs"
                    :icon-class="inDrawer ? 'i-lucide-x' : 'i-lucide-panel-right-close'"
                    :aria-label="inDrawer ? t('common.closeDrawer') : t('dossier.collapseDossier')"
                    :title="inDrawer ? t('common.closeDrawer') : t('dossier.collapseDossier')"
                    data-testid="radar-dossier-close-btn"
                    @click="emit('close')"
                />
            </div>
        </div>

        <!-- 主体单层滚动区 -->
        <div ref="dossierScrollRef" class="min-h-0 flex-1 overflow-y-auto px-4 pb-4 nb-ui-scrollbar-thin">
            <div
                v-if="controller.dossierLoading.value && !dossier"
                role="status"
                aria-busy="true"
                data-testid="radar-dossier-loading"
                class="flex h-40 items-center justify-center gap-2 text-[var(--text-muted)] select-none"
            >
                <span class="i-lucide-loader-circle h-4 w-4 animate-spin" aria-hidden="true" />
                {{ t("dossier.loading") }}
            </div>

            <div
                v-else-if="controller.dossierError.value"
                role="alert"
                data-testid="radar-dossier-error"
                class="flex h-40 flex-col items-center justify-center gap-2 text-center text-[length:var(--text-xs)] text-[var(--text-secondary)]"
            >
                <p>{{ t("dossier.loadFailed", {reason: controller.dossierError.value}) }}</p>
                <Button
                    size="sm"
                    variant="secondary"
                    data-testid="radar-dossier-retry-btn"
                    @click="controller.selectedWorkUid.value !== null && controller.selectWork(controller.selectedWorkUid.value, {openDrawerOnMedium: false, switchNarrowPage: false})"
                >
                    {{ t("common.retry") }}
                </Button>
            </div>

            <template v-else-if="dossier && work">
                <!-- 状态提示：不在当前筛选结果 / 停用源历史只读 -->
                <div
                    v-if="!dossier.inCurrentSliceSelection"
                    data-testid="radar-dossier-not-in-filter"
                    class="mb-2.5 rounded-[var(--radius-control)] border border-[var(--status-info-border)] bg-[var(--status-info-bg)] px-2.5 py-1.5 text-[length:var(--text-2xs)] text-[var(--text-main)] select-none"
                >
                    {{ t("dossier.notInFilterNotice") }}
                </div>
                <div
                    v-if="!dossier.platformActive"
                    data-testid="radar-dossier-inactive-source"
                    class="mb-2.5 rounded-[var(--radius-control)] border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-2.5 py-1.5 text-[length:var(--text-2xs)] text-[var(--text-main)] select-none"
                >
                    {{ t("dossier.inactiveReadonlyNotice") }}
                </div>

                <!-- 作品档案头 -->
                <div class="flex flex-col gap-2 pb-4">
                    <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
                        <h2 class="font-[family-name:var(--font-display)] text-[length:var(--text-xl)] leading-8 font-semibold text-[var(--text-main)] select-text">
                            {{ work.title }}
                        </h2>
                        <span
                            v-if="dossier.latestLiveTitle"
                            data-testid="radar-latest-live-title-badge"
                            class="rounded-[var(--radius-tag)] bg-[var(--accent-bg)] px-1.5 text-[length:var(--text-2xs)] leading-[18px] text-[var(--accent-text)]"
                        >
                            {{ t("dossier.latestLiveTitleBadge", {title: dossier.latestLiveTitle}) }}
                        </span>
                        <span
                            v-if="formerTitles.length > 0"
                            class="rounded-[var(--radius-tag)] border border-[var(--border-color)] px-1.5 text-[length:var(--text-2xs)] leading-[16px] text-[var(--text-secondary)]"
                        >
                            {{ t("table.formerTitleBadge", {titles: formerTitles.join(" / ")}) }}
                        </span>
                    </div>

                    <div class="-mt-1 flex flex-wrap items-center gap-x-1.5 text-[length:var(--text-sm)] tabular-nums text-[var(--text-secondary)]">
                        <span class="font-medium text-[var(--text-main)]">{{ work.authorRaw }}</span>
                        <span v-if="work.authorTier">（{{ work.authorTier }}）</span>
                        <span>· {{ [work.mainCategory, work.subCategory].filter(Boolean).join(" / ") }}</span>
                        <span>· {{ formatWordCount(work.wordCount, controller.locale.value) }}<template v-if="serialText">（{{ serialText }}）</template></span>
                    </div>

                    <div class="-mt-1 flex flex-wrap items-center gap-x-1.5 text-[length:var(--text-xs)] tabular-nums text-[var(--text-muted)]">
                        <span v-if="bookAgeDays !== null">{{ t("dossier.bookAgeDays", {days: bookAgeDays}) }}</span>
                        <span v-if="work.vipStartChapter">· {{ t("dossier.vipStartAt", {chapter: work.vipStartChapter}) }}</span>
                        <!-- 只观测过一天时没有“更新了几天”可言 -->
                        <span v-if="dossier.timeline.cadence.observedDays7d > 0">
                            · {{ t("dossier.cadenceObserved", {obs: dossier.timeline.cadence.observedDays7d, upd: dossier.timeline.cadence.observedDays7d > 1 ? dossier.timeline.cadence.updatedDays7d : "—"}) }}
                        </span>
                        <span v-if="dossier.timeline.cadence.suspectedRevision" class="text-[var(--status-warning)]">
                            · {{ t("dossier.cadenceRevision") }}
                        </span>
                    </div>

                    <dl v-if="statCells.length > 0" class="radar-stats mt-1" data-testid="radar-dossier-stats">
                        <div v-for="cell in statCells" :key="cell.key" class="min-w-0">
                            <dt class="truncate text-[length:var(--text-xs)] text-[var(--text-secondary)]">{{ cell.label }}</dt>
                            <dd class="text-[length:var(--text-md)] font-bold tabular-nums text-[var(--text-main)]">{{ cell.value }}</dd>
                        </div>
                    </dl>

                    <div v-if="work.introText" class="mt-1 text-[length:var(--text-sm)] leading-[1.7] text-[var(--text-secondary)]">
                        <p class="select-text" :class="introLong && !introOpen ? 'line-clamp-3' : ''">{{ work.introText }}</p>
                        <button
                            v-if="introLong"
                            type="button"
                            class="nb-focus-ring min-h-6 cursor-pointer rounded-[var(--radius-inline)] text-[length:var(--text-xs)] text-[var(--accent-text)]"
                            :aria-expanded="introOpen"
                            @click="introOpen = !introOpen"
                        >
                            {{ introOpen ? t("dossier.introLess") : t("dossier.introMore") }}
                        </button>
                    </div>

                    <div v-if="work.tags.length > 0" class="flex flex-wrap gap-1.5">
                        <span
                            v-for="tag in work.tags"
                            :key="tag"
                            class="rounded-[var(--radius-tag)] border border-[var(--border-color)] px-2 text-[length:var(--text-xs)] leading-[22px] text-[var(--text-secondary)]"
                        >
                            {{ tag }}
                        </span>
                    </div>

                    <!-- 盯盘备注原地编辑 -->
                    <Input
                        v-if="work.isStarred"
                        v-model="watchNoteDraft"
                        size="sm"
                        :placeholder="t('dossier.watchNotePlaceholder')"
                        data-testid="radar-watch-note-input"
                        @blur="handleSaveWatchNote"
                        @keydown.enter="handleSaveWatchNote"
                    />
                </div>

                <RadarDossierTrajectory class="border-t border-[var(--divider)] pt-3.5 pb-4" :controller="controller" />

                <!-- 单书未深采原位引导笺 + 真实目录锁章缺口预演 -->
                <div
                    v-if="sampledChapters.length === 0"
                    class="space-y-2.5 border-t border-[var(--divider)] pt-3.5"
                >
                    <RadarSamplingPanel
                        :controller="controller"
                        :platform-active="dossier.platformActive"
                        :work-uid="work.workUid"
                    />
                </div>

                <!-- 已采章节：章节选择器 + 按需缺章补采入口 + 局部吸顶脉冲条 + 三段原文上下文 + 双桶热评/章评/书评 -->
                <div v-else class="space-y-2.5 border-t border-[var(--divider)] pt-3.5">
                    <div class="flex items-center justify-between gap-2 select-none">
                        <h3 class="text-[length:var(--text-sm)] font-bold text-[var(--text-main)]">{{ t("dossier.corpusTitle") }}</h3>
                        <span class="rounded-[var(--radius-tag)] bg-[var(--status-success-bg)] px-1.5 text-[length:var(--text-2xs)] leading-[18px] tabular-nums text-[var(--status-success)]">
                            {{ t("table.sampledChaptersBadge", {count: sampledChapters.length}) }}
                        </span>
                    </div>
                    <div class="flex items-center justify-between gap-2 select-none">
                        <div class="min-w-0 flex-1">
                            <Select
                                size="sm"
                                :model-value="dossier.selectedChapterId ?? ''"
                                :options="chapterOptions"
                                data-testid="radar-chapter-select"
                                @update:model-value="(val) => controller.selectDossierChapter(val)"
                            />
                        </div>
                        <Button
                            size="xs"
                            variant="secondary"
                            :disabled="!dossier.platformActive"
                            data-testid="radar-supplement-chapters-btn"
                            @click="supplementPanelOpen = !supplementPanelOpen"
                        >
                            {{ t("dossier.supplementChaptersBtn") }}
                        </Button>
                    </div>

                    <p v-if="chapterFacts" class="-mt-1 text-[length:var(--text-xs)] tabular-nums text-[var(--text-muted)]">
                        {{ chapterFacts }}
                    </p>

                    <RadarSamplingPanel
                        v-if="showSupplementPanel"
                        compact
                        :controller="controller"
                        :platform-active="dossier.platformActive"
                        :work-uid="work.workUid"
                    />

                    <Tabs
                        size="sm"
                        flush
                        :model-value="controller.dossierActiveTab.value"
                        :items="corpusTabItems"
                        @update:model-value="(val) => (controller.dossierActiveTab.value = val as 'pulse' | 'chapter_comments' | 'book_reviews')"
                    />

                    <!-- Tab 1：吸顶整章脉冲 + 三段上下文 + 双桶热评 -->
                    <div v-if="controller.dossierActiveTab.value === 'pulse'" class="space-y-3">
                        <!-- 无段评平台自适应说明（不留伪零空脉冲架） -->
                        <div
                            v-if="pulseMode === 'app-only'"
                            data-testid="radar-pulse-app-only-banner"
                            class="rounded-[var(--radius-control)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-[length:var(--text-2xs)] text-[var(--text-secondary)] select-none"
                        >
                            {{ t("dossier.pulseAppOnlyBanner") }}
                        </div>
                        <div
                            v-else-if="pulseMode === 'chapter-centric'"
                            data-testid="radar-pulse-chapter-centric-banner"
                            class="flex items-center justify-between gap-2 rounded-[var(--radius-control)] bg-[var(--status-info-bg)] px-2.5 py-1.5 text-[length:var(--text-2xs)] text-[var(--text-main)] select-none"
                        >
                            <span>{{ t("dossier.pulseChapterCentricBanner") }}</span>
                            <Button
                                size="xs"
                                variant="subtle"
                                @click="controller.dossierActiveTab.value = 'chapter_comments'"
                            >
                                {{ t("dossier.tabChapterComments") }}
                            </Button>
                        </div>
                        <div
                            v-else-if="pulseMode === 'zero-comments'"
                            class="rounded-[var(--radius-control)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-[length:var(--text-2xs)] text-[var(--text-muted)] select-none"
                        >
                            {{ t("dossier.pulseZeroCommentsBanner") }}
                        </div>

                        <RadarPulseSpectrum v-else-if="dossier.paragraphPulses.length > 0" :controller="controller" />

                        <!-- 段落上下文加载失败态（绝不残留上一本书的正文） -->
                        <div
                            v-if="controller.paraError.value"
                            role="alert"
                            data-testid="radar-para-load-error"
                            class="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] px-3 py-2 text-[var(--text-main)]"
                        >
                            <span class="select-text">{{ t("dossier.paraLoadFailed", {reason: controller.paraError.value}) }}</span>
                            <Button
                                size="xs"
                                variant="secondary"
                                @click="controller.selectParagraph(dossier.defaultSelectedParaIndex ?? 0)"
                            >
                                {{ t("common.retry") }}
                            </Button>
                        </div>

                        <RadarParaContext v-else-if="paraCtx" :controller="controller" :context="paraCtx" />

                        <!-- 高赞与回复多（replyCount >= 3）两组段评 -->
                        <div v-if="paraCtx && pulseMode === 'pulse'" class="space-y-3 pt-1">
                            <div class="space-y-1.5">
                                <h4 class="text-[length:var(--text-xs)] font-semibold text-[var(--text-main)] select-none">
                                    {{ t("dossier.bucketTopLiked") }}
                                </h4>
                                <RadarCommentCard v-for="cmt in paraCtx.topLikedComments" :key="cmt.commentIdHash" :comment="cmt" kind="liked" />
                                <p v-if="paraCtx.topLikedComments.length === 0" class="text-[var(--text-muted)]">
                                    {{ t("dossier.noParaComments") }}
                                </p>
                            </div>
                            <div class="space-y-1.5" data-testid="radar-controversial-bucket">
                                <h4 class="text-[length:var(--text-xs)] font-semibold text-[var(--text-main)] select-none">
                                    {{ t("dossier.bucketControversial") }}
                                </h4>
                                <RadarCommentCard
                                    v-for="cmt in paraCtx.controversialComments"
                                    :key="cmt.commentIdHash"
                                    data-testid="radar-controversial-comment-item"
                                    :comment="cmt"
                                    kind="disputed"
                                />
                                <p v-if="paraCtx.controversialComments.length === 0" class="text-[var(--text-muted)]">
                                    {{ t("dossier.noControversialComments") }}
                                </p>
                            </div>
                        </div>

                        <!-- 只有章评的平台（如晋江）：本章评论直接接在三段正文下面 -->
                        <div
                            v-else-if="paraCtx && pulseMode === 'chapter-centric'"
                            data-testid="radar-inline-chapter-comments"
                            class="space-y-1.5 pt-1"
                        >
                            <h4 class="text-[length:var(--text-xs)] font-semibold text-[var(--text-main)] select-none">
                                {{ t("dossier.tabChapterComments") }}
                            </h4>
                            <RadarCommentCard v-for="cmt in paraCtx.chapterCommentsPage" :key="cmt.commentIdHash" :comment="cmt" kind="plain" />
                            <p v-if="paraCtx.chapterCommentsPage.length === 0" class="text-[var(--text-muted)]">
                                {{ t("dossier.noChapterComments") }}
                            </p>
                        </div>
                    </div>

                    <!-- Tab 2：本章章评 -->
                    <div v-else-if="controller.dossierActiveTab.value === 'chapter_comments'" class="space-y-1.5" data-testid="radar-chapter-comments-panel">
                        <RadarCommentCard v-for="cmt in paraCtx?.chapterCommentsPage ?? []" :key="cmt.commentIdHash" :comment="cmt" kind="plain" />
                        <p v-if="(paraCtx?.chapterCommentsPage.length ?? 0) === 0" class="py-4 text-center text-[var(--text-muted)]">
                            {{ t("dossier.noChapterComments") }}
                        </p>
                    </div>

                    <!-- Tab 3：整书书评口碑（原量程评分 + 中差评写评时已读章数分布，不称弃坑率） -->
                    <div v-else class="space-y-3" data-testid="radar-book-reviews-panel">
                        <div class="rounded-[var(--radius-control)] bg-[var(--bg-subtle)] p-2.5 select-none">
                            <div class="font-medium tabular-nums text-[var(--text-main)]">
                                <template v-if="dossier.reviewSummary.averageRatingRaw !== null && dossier.reviewSummary.ratingScale !== null">
                                    {{
                                        t("dossier.reviewScaleSummary", {
                                            avg: dossier.reviewSummary.averageRatingRaw.toFixed(1),
                                            scale: dossier.reviewSummary.ratingScale,
                                            total: dossier.reviewSummary.totalSampled,
                                        })
                                    }}
                                </template>
                                <template v-else>
                                    {{ t("dossier.reviewNoScale", {total: dossier.reviewSummary.totalSampled}) }}
                                </template>
                            </div>

                            <!-- 写评时已读章数分布桶 -->
                            <div
                                v-if="dossier.reviewSummary.negativeReviewProgressBuckets.length > 0"
                                class="mt-2 space-y-1 border-t border-[var(--divider)] pt-2"
                            >
                                <div class="text-[length:var(--text-2xs)] text-[var(--text-muted)]">
                                    {{ t("dossier.reviewProgressHeading") }}
                                </div>
                                <div
                                    v-for="b in dossier.reviewSummary.negativeReviewProgressBuckets"
                                    :key="b.label"
                                    class="grid grid-cols-12 items-center gap-2 text-[length:var(--text-2xs)] tabular-nums"
                                >
                                    <span class="col-span-4 truncate text-[var(--text-secondary)]">{{ b.label }}</span>
                                    <div class="col-span-6 h-2 overflow-hidden rounded-[var(--radius-pill)] bg-[var(--bg-panel)]">
                                        <div
                                            class="h-full bg-[var(--status-warning)]"
                                            :style="{width: `${Math.min(100, (b.negativeCount / maxNegBucketTotal) * 100)}%`}"
                                        />
                                    </div>
                                    <span class="col-span-2 text-right text-[var(--text-muted)]">{{ b.negativeCount }}</span>
                                </div>
                            </div>
                        </div>

                        <div v-if="dossier.reviewSummary.featuredReviews.length > 0" class="space-y-1.5">
                            <RadarCommentCard v-for="rev in dossier.reviewSummary.featuredReviews" :key="rev.commentIdHash" :comment="rev" kind="plain" />
                        </div>
                        <p v-else class="py-3 text-center text-[var(--text-muted)]">
                            {{ t("dossier.noBookReviews") }}
                        </p>
                    </div>
                </div>
            </template>
        </div>

        <!-- 底部克制生态出口：零污染立项开书 + 带预览 Agent 深析 + 更多研读动作（含按需 StyleLab 与 P2 预留槽位） -->
        <div
            v-if="work"
            class="flex shrink-0 flex-wrap items-center justify-between gap-1.5 border-t border-[var(--divider)] px-4 py-2 select-none"
        >
            <div class="flex flex-wrap items-center gap-1.5">
                <Button
                    size="sm"
                    variant="primary"
                    data-testid="radar-open-genesis-btn"
                    @click="controller.openGenesisDialog({
                        mainCategory: work.mainCategory,
                        subCategory: work.subCategory,
                        tags: work.tags,
                        referenceWorks: [{workUid: work.workUid, title: work.title}],
                    })"
                >
                    {{ t("dossier.actionGenesis") }}
                </Button>
                <Button
                    size="sm"
                    variant="secondary"
                    icon-class="i-lucide-message-square-quote"
                    data-testid="radar-open-agent-preview-btn"
                    @click="controller.openAgentDeepDiveDialog({
                        workUid: work.workUid,
                        title: work.title,
                        mainCategory: work.mainCategory,
                    })"
                >
                    {{ t("dossier.actionAgentDeepDive") }}
                </Button>
            </div>

            <DropdownMenu
                :items="moreStudyMenuItems"
                align="end"
                side="top"
                @select="handleMoreStudySelect"
            >
                <IconButton
                    size="sm"
                    icon-class="i-lucide-ellipsis"
                    :aria-label="t('dossier.actionMoreP2')"
                    :title="t('dossier.actionMoreP2')"
                    data-testid="radar-dossier-more-btn"
                />
            </DropdownMenu>
        </div>
    </aside>
</template>

<style scoped>
.radar-stats {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px 12px;
    padding: 10px 12px;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-panel);
    background-color: color-mix(in srgb, var(--bg-input) 45%, var(--bg-panel));
}
</style>
