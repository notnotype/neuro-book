<script setup lang="ts">
import {computed} from "vue";

import {Button, Popover} from "@notnotype/nb-ui/components";

import type {RadarDashboardController} from "../dashboard-controller";
import {formatShortMonthDay, resolveBoardDisplayName, supportsCapability} from "../formatters";
import {useRadarText} from "../text";

defineOptions({name: "RadarChannelPopover"});

const props = defineProps<{
    controller: RadarDashboardController;
}>();

const t = useRadarText();

const cdp = computed(() => props.controller.channelStatusReport.value?.cdp ?? props.controller.overviewData.value?.cdp ?? null);
const currentPlatform = computed(() => props.controller.currentPlatformInfo.value);

const pillSummary = computed(() => {
    const state = cdp.value;
    if (state?.captchaActive) {
        return {tone: "warning" as const, label: t("masthead.channelCaptcha")};
    }
    if (state?.reachable) {
        return {tone: "success" as const, label: t("masthead.channelReady")};
    }
    return {tone: "neutral" as const, label: t("masthead.channelDirectOnly")};
});

const fourStateText = computed(() => {
    const state = cdp.value;
    if (!state || !state.reachable) {
        return t("channel.stateDisconnected");
    }
    if (state.siteLoggedIn === false) {
        return t("channel.stateConnectedUnsigned");
    }
    if (state.siteLoggedIn === true && state.contentAuthorized === false) {
        return t("channel.stateSignedNoPurchase");
    }
    if (state.siteLoggedIn === true && state.contentAuthorized === true) {
        return t("channel.stateSignedAuthorized");
    }
    return t("channel.stateConnectedUnverified");
});

function formatShortModeTag(mode: "direct" | "cdp" | "manual"): string {
    if (mode === "cdp") return "Mode B";
    if (mode === "manual") return "Mode C";
    return "Mode A";
}

function formatSingleOriginLabel(mode: "direct" | "cdp" | "manual"): string {
    if (mode === "cdp") return t("channel.sliceOriginCdp");
    if (mode === "manual") return t("channel.sliceOriginManual");
    return t("channel.sliceOriginDirect");
}

const sliceOriginText = computed(() => {
    const ov = props.controller.overviewData.value;
    if (!ov || ov.sliceContext.sliceIds.length === 0) {
        return t("channel.sliceOriginNone");
    }
    const explicitModes = ov.sliceContext.sliceModes;
    if (explicitModes && explicitModes.length > 0) {
        const uniq = [...new Set(explicitModes)];
        if (uniq.length === 1) {
            return formatSingleOriginLabel(uniq[0]!);
        }
        return t("channel.sliceOriginMixed", {modes: uniq.map(formatShortModeTag).join(" + ")});
    }
    const statusModes = [
        ...new Set(
            (ov.boardSliceStatus ?? [])
                .filter((s) => s.inCurrentView && s.currentSliceMode !== null)
                .map((s) => s.currentSliceMode!),
        ),
    ];
    if (statusModes.length === 1) {
        return formatSingleOriginLabel(statusModes[0]!);
    }
    if (statusModes.length > 1) {
        return t("channel.sliceOriginMixed", {modes: statusModes.map(formatShortModeTag).join(" + ")});
    }
    const latestItems = (props.controller.channelStatusReport.value?.latestRun?.items ?? [])
        .filter((item) => item.platform === props.controller.selectedPlatform.value);
    const matched = latestItems.find((item) => item.sliceId !== null && item.sliceId !== undefined && ov.sliceContext.sliceIds.includes(item.sliceId));
    if (matched) {
        return formatSingleOriginLabel(matched.modeUsed);
    }
    return t("channel.sliceOriginDirect");
});

const boardRows = computed(() => {
    const ov = props.controller.overviewData.value;
    const boards = props.controller.boards.value;
    const literal = ov?.literalSnapshot ?? null;
    const locale = props.controller.locale.value;
    const selectedPlat = props.controller.selectedPlatform.value;
    const latestRun = props.controller.channelStatusReport.value?.latestRun ?? null;
    const currentViewDate = ov?.sliceContext.snapshotDate ?? null;
    // 仅在最近批次包含本平台且与当前浏览快照日一致（或当前无切片）时叠画批次执行状态，避免跨站刷新与历史回看串台
    const runMatchesCurrentView = latestRun !== null && (currentViewDate === null || latestRun.snapshotDate === currentViewDate);
    const runItems = runMatchesCurrentView
        ? latestRun.items.filter((it) => it.platform === selectedPlat)
        : [];
    const skipped = ov?.overview?.skippedBoards ?? [];
    const boardStatusMap = new Map((ov?.boardSliceStatus ?? []).map((s) => [s.boardId, s]));
    const fallbackLatestDate = ov?.boardSliceStatus !== undefined
        ? null
        : (currentPlatform.value?.latestSnapshotDate ?? null);

    return boards.map((board) => {
        const bs = boardStatusMap.get(board.boardId);
        const boardLatestDate = bs !== undefined ? bs.latestSnapshotDate : fallbackLatestDate;
        const modeTag = bs?.currentSliceMode
            ? ` · ${formatShortModeTag(bs.currentSliceMode)}`
            : bs?.latestModeUsed
                ? ` · ${formatShortModeTag(bs.latestModeUsed)}`
                : "";
        const item = runItems.find((it) => it.boardId === board.boardId);
        const skipInfo = skipped.find((s) => s.boardId === board.boardId);
        const reasonCode = item?.reasonCode ?? skipInfo?.skipCode ?? null;
        const isAppOnly = reasonCode === "app-only-skipped";
        const isChapterCentric = reasonCode === "platform-chapter-centric";

        let statusLabel = boardLatestDate !== null
            ? `${t("channel.lastSliceAt", {date: formatShortMonthDay(boardLatestDate)})}${modeTag}`
            : t("channel.noSlice");
        let statusTone: "ok" | "warn" | "danger" | "muted" = boardLatestDate !== null ? "ok" : "muted";

        if (item) {
            if (item.status === "ok") {
                statusLabel = boardLatestDate !== null
                    ? `${t("channel.itemOk")} · ${formatShortMonthDay(boardLatestDate)}${modeTag}`
                    : t("channel.itemOk");
                statusTone = "ok";
            } else if (item.status === "partial") {
                statusLabel = t("channel.itemPartial");
                statusTone = "warn";
            } else if (item.status === "skipped") {
                statusLabel = t("channel.itemSkipped");
                statusTone = "muted";
            } else if (item.status === "failed") {
                statusLabel = t("channel.itemFailed");
                statusTone = "danger";
            } else {
                statusLabel = t("channel.itemCancelled");
                statusTone = "muted";
            }
        } else if (skipInfo) {
            statusLabel = t("channel.itemSkipped");
            statusTone = "muted";
        }

        return {
            boardId: board.boardId,
            name: resolveBoardDisplayName(board.boardId, boards, literal, locale),
            statusLabel,
            statusTone,
            isAppOnly,
            isChapterCentric,
            detail: reasonCode !== null && statusTone !== "ok" ? props.controller.describeError(reasonCode) : null,
        };
    });
});

function handleOpenChange(next: boolean): void {
    if (next) {
        void props.controller.openChannelPopover();
    } else {
        props.controller.channelPopoverOpen.value = false;
    }
}
</script>

<template>
    <Popover
        :open="controller.channelPopoverOpen.value"
        align="end"
        :title="t('channel.title')"
        content-class="w-[368px] max-w-[calc(100vw-24px)]"
        @update:open="handleOpenChange"
    >
        <template #trigger>
            <button
                type="button"
                data-testid="radar-channel-trigger"
                class="nb-focus-ring inline-flex h-[var(--control-h-sm)] shrink-0 items-center gap-1.5 rounded-[var(--radius-button-sm)] border border-[var(--control-outline)] bg-[var(--control-surface)] px-2.5 text-[length:var(--text-xs)] text-[var(--text-secondary)] select-none hover:border-[var(--control-outline-hover)] hover:text-[var(--text-main)]"
                style="transition: border-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout);"
            >
                <span
                    class="inline-block h-2 w-2 shrink-0 rounded-[var(--radius-pill)]"
                    :class="{
                        'bg-[var(--status-success)]': pillSummary.tone === 'success',
                        'bg-[var(--status-warning)]': pillSummary.tone === 'warning',
                        'bg-[var(--text-muted)]': pillSummary.tone === 'neutral',
                    }"
                    aria-hidden="true"
                />
                <span class="truncate">{{ pillSummary.label }}</span>
            </button>
        </template>

        <div class="flex max-h-[440px] flex-col gap-3 overflow-y-auto px-4 py-3 text-[length:var(--text-xs)] nb-ui-scrollbar-thin">
            <div class="flex flex-col gap-1.5 rounded-[var(--radius-control)] bg-[var(--bg-subtle)] p-2.5">
                <div class="flex items-center justify-between gap-2">
                    <span class="text-[var(--text-muted)]">{{ t("channel.realtimeHeading") }}</span>
                    <span class="font-medium text-[var(--text-main)]" data-testid="radar-four-state-label">{{ fourStateText }}</span>
                </div>
                <div class="flex items-center justify-between gap-2">
                    <span class="text-[var(--text-muted)]">{{ t("channel.sliceOriginHeading") }}</span>
                    <span class="text-[var(--text-secondary)]">{{ sliceOriginText }}</span>
                </div>
                <p
                    v-if="currentPlatform && !supportsCapability(currentPlatform.capabilities.paragraphComments) && supportsCapability(currentPlatform.capabilities.chapterComments)"
                    class="text-[length:var(--text-2xs)] text-[var(--text-muted)]"
                >
                    {{ t("channel.chapterCentricBoundaryNote") }}
                </p>
                <p
                    v-else-if="currentPlatform && !supportsCapability(currentPlatform.capabilities.paragraphComments)"
                    class="text-[length:var(--text-2xs)] text-[var(--text-muted)]"
                >
                    {{ t("channel.appOnlyBoundaryNote") }}
                </p>
            </div>

            <div
                v-if="cdp && cdp.mode === 'external_attach' && !cdp.targetConfirmed"
                class="flex flex-col gap-2 rounded-[var(--radius-control)] border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-2.5"
            >
                <p class="text-[var(--text-main)]">{{ t("channel.unconfirmedTargetNote", {endpoint: cdp.endpoint}) }}</p>
                <Button size="xs" variant="secondary" @click="controller.confirmExternalBrowserTarget()">
                    {{ t("channel.confirmExternalTarget") }}
                </Button>
            </div>

            <div
                v-if="cdp?.captchaActive"
                role="alert"
                class="rounded-[var(--radius-control)] border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-2.5 text-[var(--text-main)]"
            >
                {{ t("channel.captchaActiveNote") }}
            </div>

            <p class="text-[length:var(--text-2xs)] leading-relaxed text-[var(--text-muted)]">{{ t("channel.modeHelp") }}</p>

            <div class="flex flex-wrap items-center gap-1.5">
                <Button
                    size="sm"
                    variant="primary"
                    icon-class="i-lucide-refresh-cw"
                    :loading="controller.collectingBoards.value"
                    :disabled="currentPlatform !== null && !currentPlatform.active"
                    data-testid="radar-collect-current-btn"
                    @click="controller.collectCurrentPlatform()"
                >
                    {{ t("channel.updateCurrentPlatform") }}
                </Button>
                <Button
                    size="sm"
                    variant="secondary"
                    :loading="controller.collectingBoards.value"
                    @click="controller.quickScanAllPlatforms()"
                >
                    {{ t("channel.quickScanAll") }}
                </Button>
                <Button
                    v-if="controller.collectingBoards.value"
                    size="sm"
                    variant="danger-ghost"
                    :disabled="controller.collectCancelling.value"
                    @click="controller.cancelCollect()"
                >
                    {{ t("collect.cancel") }}
                </Button>
                <Button
                    size="sm"
                    variant="secondary"
                    icon-class="i-lucide-globe"
                    @click="controller.openDedicatedChromeLogin()"
                >
                    {{ t("channel.openDedicatedChrome") }}
                </Button>
                <Button
                    v-if="controller.recoverableFailedItems.value.length > 0"
                    size="sm"
                    variant="secondary"
                    icon-class="i-lucide-rotate-cw"
                    :loading="controller.collectingBoards.value"
                    data-testid="radar-retry-recoverable-btn"
                    @click="controller.retryRecoverableRunItems()"
                >
                    {{ t("channel.retryFailedItems") }}
                </Button>
                <Button
                    size="sm"
                    variant="subtle"
                    icon-class="i-lucide-clipboard-paste"
                    data-testid="radar-open-manual-import-btn"
                    @click="controller.openManualImportDialog()"
                >
                    {{ t("channel.openManualImport") }}
                </Button>
            </div>

            <div v-if="boardRows.length > 0" class="flex flex-col gap-1 border-t border-[var(--divider)] pt-2.5">
                <div class="text-[length:var(--text-2xs)] font-medium text-[var(--text-muted)]">
                    {{ t("channel.boardsStatusHeading") }}
                </div>
                <div
                    v-for="row in boardRows"
                    :key="row.boardId"
                    class="flex flex-col gap-0.5 rounded-[var(--radius-inline)] px-1.5 py-1 hover:bg-[var(--bg-hover)]"
                >
                    <div class="flex items-center justify-between gap-2">
                        <span class="truncate text-[var(--text-main)]">{{ row.name }}</span>
                        <span
                            class="shrink-0 tabular-nums text-[length:var(--text-2xs)]"
                            :class="{
                                'text-[var(--status-success)]': row.statusTone === 'ok',
                                'text-[var(--status-warning)]': row.statusTone === 'warn',
                                'text-[var(--status-danger)]': row.statusTone === 'danger',
                                'text-[var(--text-muted)]': row.statusTone === 'muted',
                            }"
                        >
                            {{ row.statusLabel }}
                        </span>
                    </div>
                    <p v-if="row.isAppOnly" class="text-[length:var(--text-2xs)] text-[var(--text-muted)]">
                        {{ t("channel.appOnlyBoundaryNote") }}
                    </p>
                    <p v-else-if="row.isChapterCentric" class="text-[length:var(--text-2xs)] text-[var(--text-muted)]">
                        {{ t("channel.chapterCentricBoundaryNote") }}
                    </p>
                    <p v-else-if="row.detail" class="truncate text-[length:var(--text-2xs)] text-[var(--text-muted)]">
                        {{ row.detail }}
                    </p>
                </div>
            </div>
        </div>
    </Popover>
</template>
