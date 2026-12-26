<script setup lang="ts">
import {computed, ref, watch} from "vue";

import type {WorkTimelinePoint} from "@notnotype/nb-radar/contracts";
import {
    Button,
    Collapsible,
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
    formatMetricValue,
    formatShortMonthDay,
    formatWordCount,
    resolveBoardDisplayName,
    resolveRadarLabel,
    supportsCapability,
} from "../formatters";
import {useRadarText} from "../text";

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
const authorPsOpen = ref(false);

const dossier = computed(() => props.controller.dossierData.value);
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
    () => paraCtx.value?.chapterId,
    () => {
        authorPsOpen.value = false;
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

const benchmarkOptions = computed<SelectOption[]>(() => {
    const curUid = work.value?.workUid;
    const curPlat = work.value?.platform;
    const candidates = (props.controller.worksPage.value?.rows ?? [])
        .filter((r) => r.workUid !== curUid && r.platform === curPlat);
    return [
        {value: "", label: t("dossier.compareSelectPlaceholder")},
        ...candidates.map((r) => ({
            value: r.workUid,
            label: `${r.rankPos !== null ? `#${r.rankPos} ` : ""}${r.title}`,
        })),
    ];
});

// 单书 30 日名次 (#1 在顶) + 主指标分轨 + 1 本同站参照书虚线轨迹
const trajectoryChart = computed(() => {
    const tl = dossier.value?.timeline;
    if (!tl || tl.points.length === 0) return {ready: false as const};

    const points = tl.points;
    const cmpPoints = tl.compareWorks?.[0]?.points ?? [];
    const allDates = [...new Set([...points.map((p) => p.snapshotDate), ...cmpPoints.map((p) => p.snapshotDate)])].sort();
    if (allDates.length < 2) {
        return {
            ready: false as const,
            singleDate: allDates[0] ?? null,
            singleRank: points[0]?.rankPos ?? null,
        };
    }

    const W = 360;
    const H = 92;
    const padX = 10;
    const padY = 10;
    const xOf = (idx: number) => padX + (idx / (allDates.length - 1)) * (W - padX * 2);

    const rankVals = [...points, ...cmpPoints]
        .map((p) => p.rankPos)
        .filter((v): v is number => v !== null && Number.isFinite(v));
    const minRank = rankVals.length > 0 ? Math.min(...rankVals) : 1;
    const maxRank = rankVals.length > 0 ? Math.max(...rankVals) : 30;
    const rankSpan = Math.max(1, maxRank - minRank);

    const metricVals = points
        .map((p) => p.primaryMetricValue)
        .filter((v): v is number => v !== null && Number.isFinite(v));
    const minMetric = metricVals.length > 0 ? Math.min(...metricVals) : 0;
    const maxMetric = metricVals.length > 0 ? Math.max(...metricVals) : 1;
    const metricSpan = maxMetric - minMetric || 1;

    function buildLine(
        pts: readonly WorkTimelinePoint[],
        pickY: (pt: WorkTimelinePoint) => number | null,
    ): string {
        const byDate = new Map(pts.map((p) => [p.snapshotDate, p]));
        const cmds: string[] = [];
        let openSeg = false;
        allDates.forEach((d, idx) => {
            const pt = byDate.get(d);
            const y = pt ? pickY(pt) : null;
            if (y === null) {
                openSeg = false;
                return;
            }
            const x = Number(xOf(idx).toFixed(1));
            cmds.push(`${openSeg ? "L" : "M"} ${x} ${Number(y.toFixed(1))}`);
            openSeg = true;
        });
        return cmds.join(" ");
    }

    // 名次轨：#1 在顶部 padY
    const rankPath = buildLine(points, (pt) => {
        if (pt.rankPos === null) return null;
        const norm = rankVals.length <= 1 || rankSpan === 0 ? 0.2 : (pt.rankPos - minRank) / rankSpan;
        return padY + norm * (H - padY * 2);
    });

    // 主热度轨：大值在顶
    const metricPath = metricVals.length >= 2
        ? buildLine(points, (pt) => {
            if (pt.primaryMetricValue === null) return null;
            const norm = (pt.primaryMetricValue - minMetric) / metricSpan;
            return H - padY - norm * (H - padY * 2);
        })
        : "";

    // 参照书名次虚线
    const comparePath = cmpPoints.length >= 2
        ? buildLine(cmpPoints, (pt) => {
            if (pt.rankPos === null) return null;
            const norm = rankSpan === 0 ? 0.5 : (pt.rankPos - minRank) / rankSpan;
            return padY + norm * (H - padY * 2);
        })
        : "";

    return {
        ready: true as const,
        width: W,
        height: H,
        startDate: allDates[0]!,
        endDate: allDates[allDates.length - 1]!,
        minRank,
        maxRank,
        rankPath,
        metricPath,
        comparePath,
        compareTitle: tl.compareWorks?.[0]?.title ?? null,
    };
});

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

const maxPulseCommentCount = computed(() => {
    let maxC = 1;
    for (const p of dossier.value?.paragraphPulses ?? []) {
        if (p.observed && (p.commentCount ?? 0) > maxC) {
            maxC = p.commentCount!;
        }
    }
    return maxC;
});

function pulseBarHeightPct(commentCount: number | null): number {
    if (commentCount === null || commentCount <= 0) return 10;
    return Math.min(100, Math.max(16, Math.round((commentCount / maxPulseCommentCount.value) * 100)));
}

const activePulseStat = computed(() => {
    const idx = paraCtx.value?.selectedParaIndex ?? dossier.value?.defaultSelectedParaIndex ?? 0;
    return (dossier.value?.paragraphPulses ?? []).find((p) => p.paraIndex === idx) ?? null;
});

function handlePulseKeydown(ev: KeyboardEvent): void {
    if (ev.key === "ArrowLeft") {
        ev.preventDefault();
        void props.controller.stepParagraph(-1);
    } else if (ev.key === "ArrowRight") {
        ev.preventDefault();
        void props.controller.stepParagraph(1);
    }
}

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
        <div class="flex shrink-0 items-center justify-between gap-2 border-b border-[var(--divider)] bg-[var(--panel-surface)] px-3.5 py-2 select-none">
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
                <span v-if="work" class="truncate text-[length:var(--text-2xs)] text-[var(--text-muted)]">
                    {{ work.mainCategory }}{{ work.subCategory ? ` · ${work.subCategory}` : "" }}
                </span>
            </div>

            <div class="flex items-center gap-1">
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
        <div ref="dossierScrollRef" class="min-h-0 flex-1 overflow-y-auto px-3.5 py-3 nb-ui-scrollbar-thin">
            <div
                v-if="controller.dossierLoading.value && !dossier"
                role="status"
                aria-busy="true"
                class="flex h-40 items-center justify-center text-[var(--text-muted)] select-none"
            >
                {{ t("common.loading") }}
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
                <div class="space-y-1.5 pb-3">
                    <div class="flex flex-wrap items-baseline gap-2">
                        <h2 class="font-[family-name:var(--font-display)] text-[length:var(--text-lg)] font-semibold text-[var(--text-main)] select-text">
                            {{ work.title }}
                        </h2>
                        <span
                            v-if="work.formerTitles && work.formerTitles.length > 0"
                            class="rounded-[var(--radius-inline)] bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[length:var(--text-2xs)] text-[var(--text-secondary)]"
                        >
                            {{ t("table.formerTitleBadge", {titles: work.formerTitles.map((f) => f.title).join(" / ")}) }}
                        </span>
                    </div>

                    <div class="flex flex-wrap items-center gap-x-2 gap-y-1 text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                        <span class="font-medium text-[var(--text-main)]">{{ work.authorRaw }}</span>
                        <span class="rounded-[var(--radius-inline)] bg-[var(--bg-subtle)] px-1.5 py-0.5 text-[length:var(--text-2xs)] text-[var(--text-muted)]">
                            {{ work.authorTier || t("dossier.authorTierFallback") }}
                        </span>
                        <span class="tabular-nums">{{ formatWordCount(work.wordCount, controller.locale.value) }}</span>
                        <span v-if="bookAgeDays !== null" class="tabular-nums text-[var(--text-muted)]">
                            · {{ t("dossier.bookAgeDays", {days: bookAgeDays}) }}
                        </span>
                        <span v-if="work.vipStartChapter" class="tabular-nums text-[var(--text-muted)]">
                            · {{ t("dossier.vipStartAt", {chapter: work.vipStartChapter}) }}
                        </span>
                    </div>

                    <!-- 连载节律 -->
                    <div class="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[length:var(--text-2xs)] tabular-nums text-[var(--text-muted)]">
                        <span v-if="dossier.timeline.cadence.dailyWordsAvg !== null && dossier.timeline.cadence.dailyWordsAvg > 0">
                            {{ t("dossier.cadenceDaily", {words: Math.round(dossier.timeline.cadence.dailyWordsAvg).toLocaleString("en-US")}) }}
                        </span>
                        <span v-if="dossier.timeline.cadence.observedDays7d > 0">
                            · {{ t("dossier.cadenceObserved", {obs: dossier.timeline.cadence.observedDays7d, upd: dossier.timeline.cadence.updatedDays7d}) }}
                        </span>
                        <span v-if="dossier.timeline.cadence.suspectedRevision" class="text-[var(--status-warning)]">
                            · {{ t("dossier.cadenceRevision") }}
                        </span>
                    </div>

                    <!-- 全部扩展指标概览胶囊（覆盖被主表折叠的差异指标） -->
                    <div v-if="dossier.metrics.length > 0" class="flex flex-wrap items-center gap-1.5 pt-1">
                        <span
                            v-for="m in dossier.metrics"
                            :key="m.key"
                            class="inline-flex items-center gap-1 rounded-[var(--radius-tag)] bg-[var(--bg-subtle)] px-2 py-0.5 text-[length:var(--text-2xs)] tabular-nums"
                        >
                            <span class="text-[var(--text-muted)]">
                                {{ resolveRadarLabel(m.label, controller.locale.value, m.key) }}
                            </span>
                            <span class="font-medium text-[var(--text-main)]">
                                {{
                                    formatMetricValue(
                                        work.extraMetrics[m.key] ?? (work.primaryMetricKey === m.key ? work.primaryMetricValue : null),
                                        m,
                                        {locale: controller.locale.value, literalSnapshot: dossier.literalSnapshot, withUnit: true},
                                    )
                                }}
                            </span>
                        </span>
                    </div>

                    <!-- 盯盘关注备注原地编辑 -->
                    <div v-if="work.isStarred" class="pt-1">
                        <Input
                            v-model="watchNoteDraft"
                            size="sm"
                            :placeholder="t('dossier.watchNotePlaceholder')"
                            data-testid="radar-watch-note-input"
                            @blur="handleSaveWatchNote"
                            @keydown.enter="handleSaveWatchNote"
                        />
                    </div>
                </div>

                <!-- 30 日名次/主指标双轨走势 + 同站参照书虚线 -->
                <div class="border-t border-[var(--divider)] py-2.5 select-none">
                    <div class="mb-1.5 flex flex-wrap items-center justify-between gap-1.5">
                        <div>
                            <div class="text-[length:var(--text-xs)] font-semibold text-[var(--text-main)]">
                                {{ t("dossier.trajectoryTitle") }}
                            </div>
                            <div class="text-[length:var(--text-2xs)] text-[var(--text-muted)]">
                                {{ t("dossier.trajectoryAxisNote") }}
                            </div>
                        </div>

                        <div class="w-[152px]">
                            <Select
                                size="sm"
                                :model-value="controller.compareBenchmarkWorkUid.value ?? ''"
                                :options="benchmarkOptions"
                                data-testid="radar-benchmark-select"
                                @update:model-value="(val) => controller.setCompareBenchmarkWork(val || null)"
                            />
                        </div>
                    </div>

                    <div v-if="trajectoryChart.ready" class="rounded-[var(--radius-control)] bg-[var(--bg-subtle)] p-2">
                        <svg
                            :viewBox="`0 0 ${trajectoryChart.width} ${trajectoryChart.height}`"
                            class="h-[88px] w-full overflow-visible"
                            role="img"
                            :aria-label="t('dossier.trajectoryTitle')"
                        >
                            <path
                                v-if="trajectoryChart.metricPath"
                                :d="trajectoryChart.metricPath"
                                fill="none"
                                stroke="var(--status-info)"
                                stroke-width="1.3"
                                stroke-dasharray="5 2 1.5 2"
                            />
                            <path
                                v-if="trajectoryChart.comparePath"
                                :d="trajectoryChart.comparePath"
                                fill="none"
                                stroke="var(--text-muted)"
                                stroke-width="1.4"
                                stroke-dasharray="4 3"
                            />
                            <path
                                v-if="trajectoryChart.rankPath"
                                :d="trajectoryChart.rankPath"
                                fill="none"
                                stroke="var(--accent-main)"
                                stroke-width="1.8"
                                stroke-linecap="round"
                                stroke-linejoin="round"
                            />
                        </svg>
                        <div class="mt-1 flex items-center justify-between text-[length:var(--text-2xs)] tabular-nums text-[var(--text-muted)]">
                            <span>{{ formatShortMonthDay(trajectoryChart.startDate) }}</span>
                            <span>#{{ trajectoryChart.minRank }} — #{{ trajectoryChart.maxRank }}</span>
                            <span>{{ formatShortMonthDay(trajectoryChart.endDate) }}</span>
                        </div>
                    </div>
                    <div
                        v-else
                        class="rounded-[var(--radius-control)] bg-[var(--bg-subtle)] px-2.5 py-2 text-[length:var(--text-2xs)] text-[var(--text-muted)]"
                    >
                        {{ t("macro.day1TrendLockedTitle") }}
                    </div>
                </div>

                <!-- 单书未深采原位引导笺 + 真实目录锁章缺口预演 -->
                <div
                    v-if="sampledChapters.length === 0"
                    data-testid="radar-unsampled-guide"
                    class="mt-1 space-y-2.5 border-t border-[var(--divider)] pt-3"
                >
                    <div class="rounded-[var(--radius-panel)] border border-[var(--border-color)] bg-[var(--panel-surface)] p-3.5">
                        <div class="text-[length:var(--text-sm)] font-semibold text-[var(--text-main)]">
                            {{ t("dossier.unsampledTitle") }}
                        </div>
                        <p class="mt-1 max-w-[34em] text-[length:var(--text-xs)] text-[var(--text-secondary)]">
                            {{ t("dossier.unsampledBody") }}
                        </p>

                        <!-- 采样进行中进度与取消 -->
                        <div
                            v-if="controller.samplingInProgress.value"
                            role="status"
                            aria-busy="true"
                            data-testid="radar-sampling-progress"
                            class="mt-3 flex items-center justify-between gap-2 rounded-[var(--radius-control)] bg-[var(--status-info-bg)] px-3 py-2"
                        >
                            <span class="text-[var(--text-main)]">{{ t("dossier.samplingInProgress") }}</span>
                            <Button size="xs" variant="secondary" @click="controller.cancelChapterSampling()">
                                {{ t("dossier.cancelSampling") }}
                            </Button>
                        </div>

                        <!-- 真实目录预演单（如实展示纯感言跳过与 VIP 锁章缺口，绝不跳章改号） -->
                        <div
                            v-else-if="controller.samplingPreview.value"
                            data-testid="radar-sampling-preview"
                            class="mt-3 space-y-2 rounded-[var(--radius-control)] bg-[var(--bg-subtle)] p-2.5"
                        >
                            <div class="font-semibold text-[var(--text-main)]">
                                {{ t("dossier.previewHeading") }}
                            </div>

                            <p
                                v-if="controller.samplingPreview.value.skippedAuthorNoteChapters.length > 0"
                                class="text-[length:var(--text-2xs)] text-[var(--text-secondary)]"
                            >
                                {{
                                    t("dossier.previewSkippedNote", {
                                        chapters: controller.samplingPreview.value.skippedAuthorNoteChapters
                                            .map((c) => `#${c.chapterIndex} ${c.chapterTitle}`)
                                            .join("、"),
                                    })
                                }}
                            </p>

                            <div
                                v-if="controller.samplingPreview.value.hasLockedGap"
                                role="alert"
                                data-testid="radar-locked-gap-warning"
                                class="rounded-[var(--radius-inline)] border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-2 text-[length:var(--text-2xs)] text-[var(--text-main)]"
                            >
                                {{
                                    t("dossier.previewLockedGapWarning", {
                                        chapters: controller.samplingPreview.value.lockedGapChapters
                                            .map((c) => `#${c.chapterIndex} ${c.chapterTitle}`)
                                            .join("、"),
                                    })
                                }}
                            </div>

                            <div class="max-h-[140px] space-y-1 overflow-y-auto nb-ui-scrollbar-thin">
                                <div
                                    v-for="ch in controller.samplingPreview.value.plannedChapters"
                                    :key="ch.chapterId"
                                    class="flex items-center justify-between gap-2 rounded-[var(--radius-inline)] bg-[var(--bg-panel)] px-2 py-1 text-[length:var(--text-2xs)]"
                                >
                                    <span class="truncate tabular-nums text-[var(--text-main)]">
                                        #{{ ch.chapterIndex }} {{ ch.chapterTitle }}
                                    </span>
                                    <span
                                        class="shrink-0 rounded-[var(--radius-inline)] px-1.5 py-0.5"
                                        :class="ch.isLocked || ch.isVip
                                            ? 'bg-[var(--status-warning-bg)] text-[var(--status-warning)]'
                                            : ch.isAuthorNoteOnlyHint
                                                ? 'bg-[var(--bg-subtle)] text-[var(--text-muted)]'
                                                : 'bg-[var(--status-success-bg)] text-[var(--status-success)]'"
                                    >
                                        {{
                                            ch.isAuthorNoteOnlyHint
                                                ? t("common.authorNoteBadge")
                                                : ch.isVip || ch.isLocked
                                                    ? t("common.vipBadge")
                                                    : t("common.freeBadge")
                                        }}
                                    </span>
                                </div>
                            </div>

                            <div class="flex flex-wrap items-center gap-1.5 pt-1">
                                <Button
                                    size="xs"
                                    variant="primary"
                                    data-testid="radar-confirm-sample-free-btn"
                                    @click="controller.executeChapterSampling({allowCdp: false})"
                                >
                                    {{ t("dossier.confirmSampleFree") }}
                                </Button>
                                <Button
                                    v-if="controller.samplingPreview.value.hasLockedGap"
                                    size="xs"
                                    variant="secondary"
                                    @click="controller.openDedicatedChromeLogin()"
                                >
                                    {{ t("channel.openDedicatedChrome") }}
                                </Button>
                                <Button
                                    v-if="controller.samplingPreview.value.hasLockedGap"
                                    size="xs"
                                    variant="secondary"
                                    @click="controller.executeChapterSampling({allowCdp: true})"
                                >
                                    {{ t("dossier.confirmSampleWithCdp") }}
                                </Button>
                                <Button
                                    size="xs"
                                    variant="ghost"
                                    @click="controller.samplingPreview.value = null"
                                >
                                    {{ t("dossier.cancelPreview") }}
                                </Button>
                            </div>
                        </div>

                        <!-- 初始触发按钮 -->
                        <div v-else class="mt-3 flex flex-wrap items-center gap-2">
                            <Button
                                size="sm"
                                variant="primary"
                                icon-class="i-lucide-sparkles"
                                :loading="controller.samplingPreviewLoading.value"
                                :disabled="!dossier.platformActive"
                                data-testid="radar-sample-opening3-btn"
                                @click="controller.requestSamplingPreview(3)"
                            >
                                {{ t("dossier.sampleOpening3") }}
                            </Button>
                            <Button
                                size="sm"
                                variant="secondary"
                                :disabled="!dossier.platformActive"
                                @click="controller.samplingCustomRangeOpen.value = !controller.samplingCustomRangeOpen.value"
                            >
                                {{ t("dossier.sampleCustomRange") }}
                            </Button>
                        </div>

                        <div
                            v-if="controller.samplingCustomRangeOpen.value && !controller.samplingInProgress.value"
                            class="mt-2.5 flex items-center gap-1.5 border-t border-[var(--divider)] pt-2.5"
                        >
                            <Input
                                type="number"
                                size="sm"
                                class="w-20"
                                :model-value="String(controller.samplingCustomStart.value)"
                                :aria-label="t('common.startChapterLabel')"
                                @update:model-value="(v) => (controller.samplingCustomStart.value = Math.max(1, Number(v) || 1))"
                            />
                            <span class="text-[var(--text-muted)]">—</span>
                            <Input
                                type="number"
                                size="sm"
                                class="w-20"
                                :model-value="String(controller.samplingCustomEnd.value)"
                                :aria-label="t('common.endChapterLabel')"
                                @update:model-value="(v) => (controller.samplingCustomEnd.value = Math.max(controller.samplingCustomStart.value, Number(v) || 3))"
                            />
                            <Button
                                size="sm"
                                variant="secondary"
                                @click="controller.executeChapterSampling({
                                    startChapter: controller.samplingCustomStart.value,
                                    endChapter: controller.samplingCustomEnd.value,
                                })"
                            >
                                {{ t("common.confirmRangeSample") }}
                            </Button>
                        </div>
                    </div>
                </div>

                <!-- 已采章节：章节选择器 + 局部吸顶脉冲条 + 三段原文上下文 + 双桶热评/章评/书评 -->
                <div v-else class="mt-1 space-y-2.5 border-t border-[var(--divider)] pt-3">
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
                    </div>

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

                        <!-- 甲席整章全段吸顶脉冲条（未观测段留白，支持左右方向键步进） -->
                        <div
                            v-else-if="dossier.paragraphPulses.length > 0"
                            tabindex="0"
                            role="slider"
                            :aria-label="t('dossier.pulseStickyHeader', {total: dossier.paragraphPulses.length})"
                            :aria-valuemin="0"
                            :aria-valuemax="Math.max(0, dossier.paragraphPulses.length - 1)"
                            :aria-valuenow="paraCtx?.selectedParaIndex ?? 0"
                            data-testid="radar-sticky-pulse-bar"
                            class="nb-focus-ring sticky top-0 z-10 rounded-[var(--radius-control)] border border-[var(--border-color)] bg-[var(--panel-surface)] p-2 select-none"
                            @keydown="handlePulseKeydown"
                        >
                            <div class="mb-1 flex items-center justify-between text-[length:var(--text-2xs)] text-[var(--text-muted)]">
                                <span>{{ t("dossier.pulseStickyHeader", {total: dossier.paragraphPulses.length}) }}</span>
                                <span v-if="dossier.paragraphPulses.some((p) => !p.observed)">
                                    {{ t("dossier.pulseUnobservedGap") }}
                                </span>
                            </div>

                            <div class="flex h-11 items-end gap-[2px] overflow-x-auto pt-1 nb-ui-scrollbar-thin">
                                <template v-for="pt in dossier.paragraphPulses" :key="pt.paraId">
                                    <!-- 未观测段：画空白缺口虚线底，绝不画伪零矮柱 -->
                                    <div
                                        v-if="!pt.observed"
                                        :data-testid="`radar-pulse-gap-${pt.paraIndex}`"
                                        class="h-full min-w-[4px] flex-1 border-b border-dotted border-[var(--border-strong)]"
                                        :title="t('dossier.pulseUnobservedGap')"
                                    />
                                    <button
                                        v-else
                                        type="button"
                                        :data-testid="`radar-pulse-bar-${pt.paraIndex}`"
                                        :aria-label="`#${pt.paraIndex} (${pt.commentCount ?? 0})`"
                                        class="group relative flex h-full min-w-[6px] flex-1 items-end rounded-t-[2px] focus:outline-none"
                                        @click="controller.selectParagraph(pt.paraIndex)"
                                    >
                                        <span
                                            class="w-full rounded-t-[2px]"
                                            :class="paraCtx?.selectedParaIndex === pt.paraIndex
                                                ? 'bg-[var(--accent-main)]'
                                                : pt.isShortOrTailMeme
                                                    ? 'bg-[var(--border-strong)] group-hover:bg-[var(--text-muted)]'
                                                    : 'bg-[var(--status-info)] opacity-65 group-hover:opacity-100'"
                                            :style="{height: `${pulseBarHeightPct(pt.commentCount)}%`}"
                                            style="transition: height var(--motion-fast) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout);"
                                        />
                                    </button>
                                </template>
                            </div>
                        </div>

                        <!-- 丙席 [前段] + 高亮锚点段 + [后段] 三段原文上下文（零左侧粗边框） -->
                        <div v-if="paraCtx" data-testid="radar-three-para-context" class="space-y-2">
                            <!-- 前段（章首不跨章借段） -->
                            <button
                                v-if="paraCtx.previousParagraph"
                                type="button"
                                data-testid="radar-para-prev"
                                class="nb-focus-ring block w-full rounded-[var(--radius-control)] px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)]"
                                @click="controller.selectParagraph(paraCtx.previousParagraph.paraIndex)"
                            >
                                <div class="mb-0.5 text-[length:var(--text-2xs)] tabular-nums text-[var(--text-muted)] select-none">
                                    {{ t("dossier.paraPrevLabel", {index: paraCtx.previousParagraph.paraIndex}) }}
                                </div>
                                <p class="font-[family-name:var(--font-display)] text-[length:var(--text-sm)] leading-[var(--leading-reading)] text-[var(--text-secondary)] select-text">
                                    {{ paraCtx.previousParagraph.text }}
                                </p>
                            </button>
                            <div
                                v-else
                                data-testid="radar-para-start-boundary"
                                class="px-2.5 text-[length:var(--text-2xs)] text-[var(--text-muted)] select-none"
                            >
                                {{ t("dossier.paraStartBoundary") }}
                            </div>

                            <!-- 当前高亮锚点段（暖纸笺底 + 1px 细环 + 页边章印，严禁 border-left 色条） -->
                            <div
                                data-testid="radar-para-anchor"
                                class="radar-anchor-para rounded-[var(--radius-panel)] border border-[var(--border-accent)] px-3 py-2.5"
                            >
                                <div class="mb-1.5 flex flex-wrap items-center justify-between gap-1.5 text-[length:var(--text-2xs)] select-none">
                                    <span class="font-semibold tabular-nums text-[var(--accent-text)]">
                                        {{ t("dossier.paraAnchorLabel", {index: paraCtx.currentParagraph.paraIndex}) }}
                                    </span>
                                    <div class="flex flex-wrap items-center gap-1.5 tabular-nums text-[var(--text-secondary)]">
                                        <span v-if="activePulseStat?.commentCount !== null && activePulseStat?.commentCount !== undefined">
                                            {{ t("dossier.paraCommentCount", {count: activePulseStat.commentCount}) }}
                                        </span>
                                        <span v-if="activePulseStat?.chapterMedianRatio !== null && activePulseStat?.chapterMedianRatio !== undefined">
                                            · {{ t("dossier.paraRatioMedian", {ratio: activePulseStat.chapterMedianRatio.toFixed(1)}) }}
                                        </span>
                                        <span v-if="paraCtx.currentParagraph.isDialogue">
                                            · {{ t("dossier.paraDialogueTag", {pct: Math.round(paraCtx.currentParagraph.dialogueCharRatio * 100)}) }}
                                        </span>
                                        <span
                                            v-if="paraCtx.currentParagraph.isStatPanel"
                                            class="rounded-[var(--radius-inline)] bg-[var(--bg-subtle)] px-1"
                                        >
                                            {{ t("dossier.paraStatPanelTag") }}
                                        </span>
                                        <span
                                            v-if="paraCtx.currentParagraph.isShortOrTailMeme"
                                            class="rounded-[var(--radius-inline)] bg-[var(--status-warning-bg)] px-1 text-[var(--status-warning)]"
                                        >
                                            {{ t("dossier.paraTailMemeTag") }}
                                        </span>
                                    </div>
                                </div>

                                <p class="font-[family-name:var(--font-display)] text-[length:var(--text-md)] leading-[var(--leading-reading)] text-[var(--text-main)] select-text">
                                    {{ paraCtx.currentParagraph.text }}
                                </p>
                            </div>

                            <!-- 后段（章末不跨章借段） -->
                            <button
                                v-if="paraCtx.nextParagraph"
                                type="button"
                                data-testid="radar-para-next"
                                class="nb-focus-ring block w-full rounded-[var(--radius-control)] px-2.5 py-1.5 text-left hover:bg-[var(--bg-hover)]"
                                @click="controller.selectParagraph(paraCtx.nextParagraph.paraIndex)"
                            >
                                <div class="mb-0.5 text-[length:var(--text-2xs)] tabular-nums text-[var(--text-muted)] select-none">
                                    {{ t("dossier.paraNextLabel", {index: paraCtx.nextParagraph.paraIndex}) }}
                                </div>
                                <p class="font-[family-name:var(--font-display)] text-[length:var(--text-sm)] leading-[var(--leading-reading)] text-[var(--text-secondary)] select-text">
                                    {{ paraCtx.nextParagraph.text }}
                                </p>
                            </button>
                            <div
                                v-else
                                data-testid="radar-para-end-boundary"
                                class="px-2.5 text-[length:var(--text-2xs)] text-[var(--text-muted)] select-none"
                            >
                                {{ t("dossier.paraEndBoundary") }}
                            </div>

                            <!-- 独立折叠剥离的「作者有话说」 -->
                            <Collapsible v-if="paraCtx.authorPsText" v-model:open="authorPsOpen">
                                <template #trigger>
                                    <button
                                        type="button"
                                        data-testid="radar-author-ps-toggle"
                                        class="nb-focus-ring flex w-full items-center justify-between rounded-[var(--radius-control)] bg-[var(--bg-subtle)] px-2.5 py-1.5 text-[length:var(--text-2xs)] text-[var(--text-secondary)] hover:text-[var(--text-main)]"
                                    >
                                        <span>{{ t("dossier.authorPsToggle") }}</span>
                                        <span
                                            class="h-3.5 w-3.5"
                                            :class="authorPsOpen ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'"
                                        />
                                    </button>
                                </template>
                                <div class="mt-1 rounded-[var(--radius-control)] bg-[var(--bg-subtle)] px-3 py-2 text-[length:var(--text-xs)] text-[var(--text-secondary)] select-text">
                                    {{ paraCtx.authorPsText }}
                                </div>
                            </Collapsible>
                        </div>

                        <!-- 乙席双桶脱敏热评：高赞 Top 10 + 高回复·待辨争议 (replyCount >= 3) -->
                        <div
                            v-if="paraCtx && pulseMode === 'pulse'"
                            class="space-y-3 border-t border-[var(--divider)] pt-2.5"
                        >
                            <!-- 桶 1：高赞热评 Top 10 -->
                            <div>
                                <div class="mb-1.5 text-[length:var(--text-xs)] font-semibold text-[var(--text-main)] select-none">
                                    {{ t("dossier.bucketTopLiked") }}
                                </div>
                                <div v-if="paraCtx.topLikedComments.length > 0" class="space-y-1.5">
                                    <div
                                        v-for="cmt in paraCtx.topLikedComments"
                                        :key="cmt.commentIdHash"
                                        class="rounded-[var(--radius-control)] bg-[var(--bg-subtle)] px-2.5 py-2"
                                    >
                                        <p class="radar-comment-kaiti text-[length:var(--text-xs)] leading-relaxed text-[var(--text-main)] select-text">
                                            {{ cmt.textRedacted }}
                                        </p>
                                        <div class="mt-1 flex flex-wrap items-center gap-2 text-[length:var(--text-2xs)] tabular-nums text-[var(--text-muted)] select-none">
                                            <span>{{ t("dossier.commentLikes", {count: cmt.likeCount}) }}</span>
                                            <span>· {{ t("dossier.commentReplies", {count: cmt.replyCount}) }}</span>
                                            <span
                                                v-if="cmt.isAuthorReply"
                                                class="rounded-[var(--radius-inline)] bg-[var(--accent-bg)] px-1 text-[var(--accent-text)]"
                                            >
                                                {{ t("dossier.authorRepliedBadge") }}
                                            </span>
                                            <span
                                                v-if="cmt.sourceScope === 'platform_featured'"
                                                class="rounded-[var(--radius-inline)] border border-[var(--border-color)] px-1"
                                            >
                                                {{ t("dossier.featuredScopeBadge") }}
                                            </span>
                                        </div>
                                    </div>
                                </div>
                                <p v-else class="text-[length:var(--text-2xs)] text-[var(--text-muted)]">
                                    {{ t("dossier.noParaComments") }}
                                </p>
                            </div>

                            <!-- 桶 2：高回复·待辨争议 (reply_count >= 3) -->
                            <div data-testid="radar-controversial-bucket">
                                <div class="mb-1.5 flex items-center gap-1.5 text-[length:var(--text-xs)] font-semibold text-[var(--text-main)] select-none">
                                    <span>{{ t("dossier.bucketControversial") }}</span>
                                </div>
                                <div v-if="paraCtx.controversialComments.length > 0" class="space-y-1.5">
                                    <div
                                        v-for="cmt in paraCtx.controversialComments"
                                        :key="cmt.commentIdHash"
                                        data-testid="radar-controversial-comment-item"
                                        class="rounded-[var(--radius-control)] border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-2.5 py-2"
                                    >
                                        <p class="radar-comment-kaiti text-[length:var(--text-xs)] leading-relaxed text-[var(--text-main)] select-text">
                                            {{ cmt.textRedacted }}
                                        </p>
                                        <div class="mt-1 flex flex-wrap items-center gap-2 text-[length:var(--text-2xs)] tabular-nums text-[var(--text-secondary)] select-none">
                                            <span class="font-medium text-[var(--status-warning)]">
                                                {{ t("dossier.commentReplies", {count: cmt.replyCount}) }}
                                            </span>
                                            <span>· {{ t("dossier.commentLikes", {count: cmt.likeCount}) }}</span>
                                            <span v-if="cmt.isAuthorReply" class="text-[var(--accent-text)]">
                                                · {{ t("dossier.authorRepliedBadge") }}
                                            </span>
                                        </div>
                                    </div>
                                </div>
                                <p v-else class="text-[length:var(--text-2xs)] text-[var(--text-muted)]">
                                    {{ t("dossier.noControversialComments") }}
                                </p>
                            </div>
                        </div>
                    </div>

                    <!-- Tab 2：本章章评（晋江等盖楼平台与起点/刺猬猫章末评论） -->
                    <div v-else-if="controller.dossierActiveTab.value === 'chapter_comments'" class="space-y-1.5" data-testid="radar-chapter-comments-panel">
                        <template v-if="(paraCtx?.chapterCommentsPage.length ?? 0) > 0">
                            <div
                                v-for="cmt in paraCtx!.chapterCommentsPage"
                                :key="cmt.commentIdHash"
                                class="rounded-[var(--radius-control)] bg-[var(--bg-subtle)] px-2.5 py-2"
                            >
                                <p class="radar-comment-kaiti text-[length:var(--text-xs)] leading-relaxed text-[var(--text-main)] select-text">
                                    {{ cmt.textRedacted }}
                                </p>
                                <div class="mt-1 flex items-center gap-2 text-[length:var(--text-2xs)] tabular-nums text-[var(--text-muted)] select-none">
                                    <span>{{ t("dossier.commentLikes", {count: cmt.likeCount}) }}</span>
                                    <span>· {{ t("dossier.commentReplies", {count: cmt.replyCount}) }}</span>
                                    <span v-if="cmt.createdAtBucket">· {{ cmt.createdAtBucket }}</span>
                                </div>
                            </div>
                        </template>
                        <p v-else class="py-4 text-center text-[var(--text-muted)]">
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
                            <div
                                v-for="rev in dossier.reviewSummary.featuredReviews"
                                :key="rev.commentIdHash"
                                class="rounded-[var(--radius-control)] bg-[var(--bg-subtle)] px-2.5 py-2"
                            >
                                <p class="radar-comment-kaiti text-[length:var(--text-xs)] leading-relaxed text-[var(--text-main)] select-text">
                                    {{ rev.textRedacted }}
                                </p>
                                <div class="mt-1 flex flex-wrap items-center gap-2 text-[length:var(--text-2xs)] tabular-nums text-[var(--text-muted)] select-none">
                                    <span v-if="rev.ratingRaw !== null && rev.ratingScale !== null">
                                        {{ rev.ratingRaw }}/{{ rev.ratingScale }}
                                    </span>
                                    <span v-if="rev.readerProgressChapters !== null" class="text-[var(--text-secondary)]">
                                        {{ t("dossier.reviewReaderProgress", {chapters: rev.readerProgressChapters}) }}
                                    </span>
                                    <span>· {{ t("dossier.commentLikes", {count: rev.likeCount}) }}</span>
                                </div>
                            </div>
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
            class="flex shrink-0 flex-wrap items-center justify-between gap-1.5 border-t border-[var(--divider)] bg-[var(--panel-surface)] px-3.5 py-2 select-none"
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
.radar-anchor-para {
    background-color: color-mix(in srgb, var(--accent-bg) 52%, var(--bg-panel));
}

.radar-comment-kaiti {
    font-family: var(--font-emphasis, var(--font-display));
    font-style: normal;
}
</style>
