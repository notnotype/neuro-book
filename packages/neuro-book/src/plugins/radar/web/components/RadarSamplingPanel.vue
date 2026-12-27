<script setup lang="ts">
import {computed} from "vue";

import {Button, Input} from "@notnotype/nb-ui/components";

import type {RadarDashboardController} from "../dashboard-controller";
import {useRadarText} from "../text";

defineOptions({name: "RadarSamplingPanel"});

const props = withDefaults(defineProps<{
    controller: RadarDashboardController;
    platformActive: boolean;
    workUid: string;
    compact?: boolean;
}>(), {
    compact: false,
});

const t = useRadarText();

const activePreview = computed(() => {
    const p = props.controller.samplingPreview.value;
    return p !== null && p.workUid === props.workUid ? p : null;
});

const freeReadablePlannedCount = computed(() =>
    (activePreview.value?.plannedChapters ?? [])
        .filter((c) => !c.isAuthorNoteOnlyHint && !c.isLocked)
        .length,
);

const outcomeNotice = computed(() => {
    const n = props.controller.samplingResultNotice.value;
    if (!n || n.workUid !== props.workUid) return null;
    const reasons = n.skippedChapters
        .map((s) => props.controller.describeError(s.code ?? "skipped"))
        .filter((text, index, all) => all.indexOf(text) === index)
        .join(t("common.listSeparator"));
    return t("dossier.samplingOutcomeSummary", {
        collected: n.collectedChapters,
        skipped: n.skippedChapters.length,
        reasons: reasons || "—",
    });
});
</script>

<template>
    <div
        :data-testid="compact ? 'radar-supplement-sampling-panel' : 'radar-unsampled-guide'"
        class="rounded-[var(--radius-panel)] border border-[var(--border-color)] bg-[var(--panel-surface)] p-3.5"
    >
        <template v-if="!compact">
            <div class="text-[length:var(--text-sm)] font-semibold text-[var(--text-main)] select-none">
                {{ t("dossier.unsampledTitle") }}
            </div>
            <p class="mt-1 max-w-[34em] text-[length:var(--text-xs)] text-[var(--text-secondary)] select-none">
                {{ t("dossier.unsampledBody") }}
            </p>
        </template>

        <!-- 上次采样的跳过/零实采反馈摘要 -->
        <div
            v-if="outcomeNotice"
            role="status"
            data-testid="radar-sampling-outcome-notice"
            class="mt-2 rounded-[var(--radius-control)] border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] px-2.5 py-1.5 text-[length:var(--text-2xs)] text-[var(--text-main)] select-text"
        >
            {{ outcomeNotice }}
        </div>

        <!-- 采样进行中进度与真实取消 -->
        <div
            v-if="controller.samplingInProgress.value"
            role="status"
            aria-busy="true"
            data-testid="radar-sampling-progress"
            :class="compact && !outcomeNotice ? '' : 'mt-3'"
            class="flex items-center justify-between gap-2 rounded-[var(--radius-control)] bg-[var(--status-info-bg)] px-3 py-2"
        >
            <span class="min-w-0 truncate text-[var(--text-main)]">
                {{
                    controller.samplingCancelling.value
                        ? t("dossier.samplingCancelling")
                        : controller.samplingProgressText.value
                            ? t("dossier.samplingProgressDetail", {detail: controller.samplingProgressText.value})
                            : t("dossier.samplingInProgress")
                }}
            </span>
            <Button
                size="xs"
                variant="secondary"
                :disabled="controller.samplingCancelling.value"
                data-testid="radar-cancel-sampling-btn"
                @click="controller.cancelChapterSampling()"
            >
                {{ t("dossier.cancelSampling") }}
            </Button>
        </div>

        <!-- 真实目录预演单（如实展示纯感言跳过、目录错误与 VIP 锁章缺口，绝不跳章改号） -->
        <div
            v-else-if="activePreview"
            data-testid="radar-sampling-preview"
            :class="compact && !outcomeNotice ? '' : 'mt-3'"
            class="space-y-2 rounded-[var(--radius-control)] bg-[var(--bg-subtle)] p-2.5"
        >
            <div class="font-semibold text-[var(--text-main)] select-none">
                {{ t("dossier.previewHeading") }}
            </div>

            <div
                v-if="activePreview.tocFetchError"
                role="alert"
                data-testid="radar-sampling-toc-error"
                class="rounded-[var(--radius-inline)] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] p-2 text-[length:var(--text-2xs)] text-[var(--text-main)] select-text"
            >
                {{ t("dossier.previewTocError", {reason: activePreview.tocFetchError}) }}
            </div>

            <p
                v-if="activePreview.skippedAuthorNoteChapters.length > 0"
                class="text-[length:var(--text-2xs)] text-[var(--text-secondary)]"
            >
                {{
                    t("dossier.previewSkippedNote", {
                        chapters: activePreview.skippedAuthorNoteChapters
                            .map((c) => `#${c.chapterIndex} ${c.chapterTitle}`)
                            .join(t("common.listSeparator")),
                    })
                }}
            </p>

            <div
                v-if="activePreview.hasLockedGap"
                role="alert"
                data-testid="radar-locked-gap-warning"
                class="rounded-[var(--radius-inline)] border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-2 text-[length:var(--text-2xs)] text-[var(--text-main)]"
            >
                {{
                    t("dossier.previewLockedGapWarning", {
                        chapters: activePreview.lockedGapChapters
                            .map((c) => `#${c.chapterIndex} ${c.chapterTitle}`)
                            .join(t("common.listSeparator")),
                    })
                }}
            </div>

            <p
                v-if="!activePreview.tocFetchError && freeReadablePlannedCount === 0"
                data-testid="radar-sampling-empty-plan-hint"
                class="text-[length:var(--text-2xs)] text-[var(--text-secondary)]"
            >
                {{ t("dossier.previewEmptyPlanHint") }}
            </p>

            <div
                v-if="activePreview.plannedChapters.length > 0"
                class="max-h-[140px] space-y-1 overflow-y-auto nb-ui-scrollbar-thin"
            >
                <div
                    v-for="ch in activePreview.plannedChapters"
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
                    :disabled="Boolean(activePreview.tocFetchError) || freeReadablePlannedCount === 0"
                    data-testid="radar-confirm-sample-free-btn"
                    @click="controller.executeChapterSampling({allowCdp: false})"
                >
                    {{ t("dossier.confirmSampleFree") }}
                </Button>
                <Button
                    v-if="activePreview.hasLockedGap || activePreview.tocFetchError || freeReadablePlannedCount === 0"
                    size="xs"
                    variant="secondary"
                    @click="controller.openDedicatedChromeLogin()"
                >
                    {{ t("channel.openDedicatedChrome") }}
                </Button>
                <Button
                    v-if="activePreview.hasLockedGap || (!activePreview.tocFetchError && freeReadablePlannedCount === 0)"
                    size="xs"
                    variant="secondary"
                    data-testid="radar-confirm-sample-cdp-btn"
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
        <div
            v-else
            :class="compact && !outcomeNotice ? '' : 'mt-3'"
            class="flex flex-wrap items-center gap-2"
        >
            <Button
                size="sm"
                variant="primary"
                icon-class="i-lucide-sparkles"
                :loading="controller.samplingPreviewLoading.value"
                :disabled="!platformActive"
                data-testid="radar-sample-opening3-btn"
                @click="controller.requestSamplingPreview(3)"
            >
                {{ t("dossier.sampleOpening3") }}
            </Button>
            <Button
                size="sm"
                variant="secondary"
                :disabled="!platformActive"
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
</template>
