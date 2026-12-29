<script setup lang="ts">
import {computed, ref} from "vue";

import type {BoardCoverageKind, ContractV1MainGenre, GenderChannel} from "@notnotype/nb-radar/contracts";
import {
    Button,
    Checkbox,
    ChoiceGroup,
    Field,
    FloatingWindow,
    Input,
    Select,
    Switch,
    Textarea,
    type ChoiceGroupOption,
    type SelectOption,
} from "@notnotype/nb-ui/components";

import type {RadarDashboardController} from "../dashboard-controller";
import {
    formatBytes,
    genreCapsuleLabel,
    getContractV1GenreOptions,
    resolveBoardDisplayName,
} from "../formatters";
import {useRadarText} from "../text";

defineOptions({name: "RadarDialogs"});

const props = defineProps<{
    controller: RadarDashboardController;
}>();

const t = useRadarText();
const copiedFlash = ref(false);
const pathCopied = ref(false);

/** 远程合同里的平台是机器 id；界面写平台名。 */
function platformName(platform: string): string {
    return props.controller.platforms.value.find((item) => item.platform === platform)?.displayName ?? platform;
}

/** 导入行的拒绝原因是解析器的代号。 */
function rowReason(reason: string | null): string {
    if (reason === null) return "—";
    const key = `manualReason.${reason}` as Parameters<typeof t>[0];
    const text = t(key);
    return text === key ? t("manualReason.other") : text;
}

async function copyExportPath(path: string): Promise<void> {
    pathCopied.value = await props.controller.copyText(path);
}

function closeActiveDialog(open: boolean): void {
    if (!open) {
        props.controller.activeDialog.value = null;
        copiedFlash.value = false;
        pathCopied.value = false;
    }
}

// Mode C 导入选项
const manualBoardOptions = computed<SelectOption[]>(() => {
    const literal = props.controller.overviewData.value?.literalSnapshot ?? null;
    const locale = props.controller.locale.value;
    const bds = props.controller.boards.value;
    if (bds.length === 0) {
        return [{value: `${props.controller.manualDraft.platform}:hot`, label: `${props.controller.manualDraft.platform}:hot`}];
    }
    return bds.map((b) => ({
        value: b.boardId,
        label: resolveBoardDisplayName(b.boardId, bds, literal, locale),
    }));
});

const manualChannelOptions = computed<ChoiceGroupOption[]>(() => [
    {value: "male", label: t("masthead.channelMale")},
    {value: "female", label: t("masthead.channelFemale")},
    {value: "mixed", label: t("masthead.channelAll")},
]);

const manualCoverageOptions = computed<ChoiceGroupOption[]>(() => [
    {value: "full_board", label: t("dialogs.manualCoverageFull")},
    {value: "manual_excerpt", label: t("dialogs.manualCoverageExcerpt")},
]);

// 导出类型与范围切换
const exportKindOptions = computed<ChoiceGroupOption[]>(() => [
    {value: "markdown_brief", label: t("dialogs.exportKindBrief")},
    {value: "csv_table", label: t("dialogs.exportKindCsv")},
    {value: "json_table", label: t("dialogs.exportKindJson")},
]);

const exportScopeOptions = computed<ChoiceGroupOption[]>(() => [
    {
        value: "current_page",
        label: t("dialogs.exportScopeCurrentPageOption", {page: props.controller.pageIndex.value + 1}),
    },
    {
        value: "all_matched",
        label: t("dialogs.exportScopeAllMatchedOption"),
    },
]);

async function handleExportKindChange(next: string): Promise<void> {
    copiedFlash.value = false;
    await props.controller.setExportKind(next as "markdown_brief" | "csv_table" | "json_table");
}

async function handleExportScopeChange(next: string): Promise<void> {
    copiedFlash.value = false;
    await props.controller.setExportScope(next as "current_page" | "all_matched");
}

async function handleCopyExport(): Promise<void> {
    const ok = await props.controller.copyExportContent();
    if (ok) {
        copiedFlash.value = true;
    }
}

// 立项开书 L0 10 主类下拉（候选主类置前）
const genesisGenreOptions = computed<SelectOption[]>(() => {
    const all = getContractV1GenreOptions(props.controller.locale.value);
    const candidates = new Set(props.controller.genesisPackage.value?.genesisMapping.candidateGenres ?? []);
    const prioritized = [
        ...all.filter((opt) => candidates.has(opt.value)),
        ...all.filter((opt) => !candidates.has(opt.value)),
    ];
    return prioritized.map((opt) => ({
        value: opt.value,
        label: opt.label,
        ...(candidates.has(opt.value) ? {tone: "accent" as const} : {}),
    }));
});

const defaultAiPrincipleCandidates = computed(() => [
    t("common.aiPrinciple1"),
    t("common.aiPrinciple2"),
    t("common.aiPrinciple3"),
]);

function toggleAiPrinciple(principle: string, checked: boolean): void {
    const list = props.controller.genesisDraft.checkedAiPrinciples;
    if (checked && !list.includes(principle)) {
        props.controller.genesisDraft.checkedAiPrinciples = [...list, principle];
    } else if (!checked) {
        props.controller.genesisDraft.checkedAiPrinciples = list.filter((item) => item !== principle);
    }
    void props.controller.refreshGenesisHandoffPackage();
}

const stylelabCells = computed(() => {
    const preview = props.controller.stylelabPreview.value;
    if (preview === null) return [];
    return [
        {label: t("dialogs.stylelabWorks"), value: preview.eligibleWorks},
        {label: t("dialogs.stylelabChapters"), value: preview.eligibleChapters},
        {label: t("dialogs.stylelabParas"), value: preview.eligibleParagraphRows},
        {label: t("dialogs.stylelabReviews"), value: preview.eligibleBookReviews},
    ].map((cell) => ({label: cell.label, value: cell.value.toLocaleString("en-US")}));
});
</script>

<template>
    <div>
        <!-- 1. Mode C 两步预览导入浮窗 -->
        <FloatingWindow
            :open="controller.activeDialog.value === 'manual-import'"
            :title="t('dialogs.manualTitle')"
            closable
            :width="680"
            max-height="84vh"
            :dirty="controller.manualDraft.rawContent.trim() !== '' && controller.manualPreview.value !== null"
            :show-footer="false"
            @update:open="closeActiveDialog"
        >
            <div data-testid="radar-manual-import-dialog" class="flex flex-col gap-3 text-[length:var(--text-xs)]">
                <p class="text-[var(--text-secondary)]">
                    {{ t("dialogs.manualStep1") }}
                </p>

                <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-3">
                    <Select
                        size="sm"
                        :model-value="controller.manualDraft.boardId"
                        :options="manualBoardOptions"
                        @update:model-value="(val) => (controller.manualDraft.boardId = val)"
                    />
                    <ChoiceGroup
                        size="sm"
                        full-width
                        item-class="px-2"
                        :model-value="controller.manualDraft.genderChannel"
                        :options="manualChannelOptions"
                        :aria-label="t('masthead.channelMale')"
                        @update:model-value="(val) => (controller.manualDraft.genderChannel = val as GenderChannel)"
                    />
                    <Input
                        v-model="controller.manualDraft.snapshotDate"
                        size="sm"
                        placeholder="YYYY-MM-DD"
                    />
                </div>

                <ChoiceGroup
                    size="sm"
                    :model-value="controller.manualDraft.coverageKind"
                    :options="manualCoverageOptions"
                    :aria-label="t('dialogs.manualCoverageFull')"
                    @update:model-value="(val) => (controller.manualDraft.coverageKind = val as BoardCoverageKind)"
                />

                <Textarea
                    v-model="controller.manualDraft.rawContent"
                    size="sm"
                    :rows="5"
                    :placeholder="t('dialogs.manualRawPlaceholder')"
                    data-testid="radar-manual-raw-input"
                />

                <div
                    v-if="controller.manualNovelRejected.value"
                    role="alert"
                    data-testid="radar-manual-novel-rejected"
                    class="rounded-[var(--radius-control)] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] p-2.5 text-[var(--text-main)]"
                >
                    {{ t("dialogs.manualNovelRejected") }}
                </div>
                <div
                    v-else-if="controller.manualError.value"
                    role="alert"
                    class="rounded-[var(--radius-control)] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] p-2.5 text-[var(--text-main)]"
                >
                    {{ controller.manualError.value }}
                </div>

                <div class="flex items-center justify-between gap-2">
                    <Button
                        size="sm"
                        variant="secondary"
                        :loading="controller.manualPreviewLoading.value"
                        :disabled="controller.manualDraft.rawContent.trim() === ''"
                        data-testid="radar-manual-preview-btn"
                        @click="controller.previewManualImport()"
                    >
                        {{ t("dialogs.manualPreviewBtn") }}
                    </Button>

                    <Button
                        v-if="controller.manualPreview.value"
                        size="sm"
                        variant="primary"
                        :loading="controller.manualCommitLoading.value"
                        :disabled="controller.manualPreview.value.validCount === 0"
                        data-testid="radar-manual-commit-btn"
                        @click="controller.commitManualImport()"
                    >
                        {{ t("dialogs.manualCommitBtn") }}
                    </Button>
                </div>

                <!-- 第二步：解析预览表 -->
                <div
                    v-if="controller.manualPreview.value"
                    data-testid="radar-manual-preview-table"
                    class="space-y-2 border-t border-[var(--divider)] pt-2.5"
                >
                    <div class="font-medium tabular-nums text-[var(--text-main)]">
                        {{
                            t("dialogs.manualSummary", {
                                format: controller.manualPreview.value.detectedFormat,
                                valid: controller.manualPreview.value.validCount,
                                dup: controller.manualPreview.value.duplicateCount,
                                rej: controller.manualPreview.value.rejectedCount,
                                pending: controller.manualPreview.value.pendingClaimCount,
                            })
                        }}
                    </div>

                    <div class="max-h-[210px] overflow-y-auto rounded-[var(--radius-control)] border border-[var(--border-color)] nb-ui-scrollbar-thin">
                        <table class="w-full border-collapse text-left text-[length:var(--text-2xs)]">
                            <thead class="sticky top-0 bg-[var(--panel-surface)] text-[var(--text-muted)]">
                                <tr>
                                    <th class="px-2 py-1.5">{{ t("dialogs.manualColLine") }}</th>
                                    <th class="px-2 py-1.5">{{ t("dialogs.manualColStatus") }}</th>
                                    <th class="px-2 py-1.5">{{ t("dialogs.manualColRank") }}</th>
                                    <th class="px-2 py-1.5">{{ t("dialogs.manualColTitle") }}</th>
                                    <th class="px-2 py-1.5">{{ t("dialogs.manualColAuthor") }}</th>
                                    <th class="px-2 py-1.5">{{ t("dialogs.manualColMetric") }}</th>
                                </tr>
                            </thead>
                            <tbody class="divide-y divide-[var(--divider)]">
                                <tr v-for="r in controller.manualPreview.value.rows" :key="r.lineNumber">
                                    <td class="px-2 py-1 tabular-nums text-[var(--text-muted)]">{{ r.lineNumber }}</td>
                                    <td class="px-2 py-1">
                                        <span
                                            :class="{
                                                'text-[var(--status-success)]': r.status === 'valid',
                                                'text-[var(--status-warning)]': r.status === 'duplicate',
                                                'text-[var(--status-danger)]': r.status === 'rejected',
                                            }"
                                        >
                                            {{
                                                r.status === "valid"
                                                    ? t("common.manualStatusValid")
                                                    : r.status === "duplicate"
                                                        ? t("common.manualStatusDuplicate")
                                                        : t("common.manualStatusRejected")
                                            }}
                                        </span>
                                    </td>
                                    <td class="px-2 py-1 tabular-nums">{{ r.rankPos ?? "—" }}</td>
                                    <td class="max-w-[150px] truncate px-2 py-1 font-medium text-[var(--text-main)]">{{ r.title ?? "—" }}</td>
                                    <td class="max-w-[100px] truncate px-2 py-1 text-[var(--text-secondary)]">{{ r.author ?? "—" }}</td>
                                    <td class="px-2 py-1 tabular-nums text-[var(--text-secondary)]">
                                        {{ r.primaryMetricValue ?? rowReason(r.reason) }}
                                        <span v-if="r.claimStatus === 'pending-claim'" class="ml-1 text-[var(--status-warning)]">
                                            ({{ t("common.manualPendingClaim") }})
                                        </span>
                                    </td>
                                </tr>
                            </tbody>
                        </table>
                    </div>
                </div>
            </div>
        </FloatingWindow>

        <!-- 2. StyleLab 语料包导出预演（先看中文摘要，按需展开单行字段样例） -->
        <FloatingWindow
            :open="controller.activeDialog.value === 'stylelab'"
            :title="t('dialogs.stylelabTitle')"
            closable
            :width="620"
            max-height="82vh"
            :dirty="false"
            :show-footer="false"
            @update:open="closeActiveDialog"
        >
            <div data-testid="radar-stylelab-dialog" class="flex flex-col gap-3 text-[length:var(--text-xs)]">
                <div
                    v-if="controller.stylelabError.value"
                    role="alert"
                    data-testid="radar-stylelab-error"
                    class="rounded-[var(--radius-control)] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] p-2.5 text-[var(--text-main)] select-text"
                >
                    {{ controller.stylelabError.value }}
                </div>

                <div v-if="controller.stylelabPreview.value" class="space-y-2.5">
                    <div class="flex flex-wrap items-center justify-between gap-2">
                        <span class="font-semibold text-[var(--text-main)]">
                            {{ t("dialogs.stylelabSummaryHeading") }}
                        </span>
                        <span
                            v-if="controller.stylelabFrozenCtx.value"
                            data-testid="radar-stylelab-frozen-scope"
                            class="tabular-nums text-[length:var(--text-2xs)] text-[var(--text-muted)]"
                        >
                            {{
                                t(controller.stylelabFrozenCtx.value.workUids.length > 0 ? "dialogs.stylelabFrozenWorks" : "dialogs.stylelabFrozenScope", {
                                    count: controller.stylelabFrozenCtx.value.workUids.length,
                                    platform: platformName(controller.stylelabFrozenCtx.value.platform),
                                })
                            }}
                        </span>
                    </div>
                    <dl
                        class="grid grid-cols-2 gap-3 rounded-[var(--radius-control)] border border-[var(--border-color)] bg-[color-mix(in_srgb,var(--bg-input)_45%,var(--bg-panel))] px-3 py-2.5 sm:grid-cols-4"
                        data-testid="radar-stylelab-summary"
                    >
                        <div v-for="cell in stylelabCells" :key="cell.label">
                            <dt class="text-[var(--text-secondary)]">{{ cell.label }}</dt>
                            <dd class="text-[length:var(--text-md)] font-bold tabular-nums text-[var(--text-main)]">{{ cell.value }}</dd>
                        </div>
                    </dl>
                    <p class="tabular-nums text-[var(--text-secondary)]">
                        {{
                            t("dialogs.stylelabExcluded", {
                                locked: controller.stylelabPreview.value.excludedCounts.locked_or_uncollected_chapters,
                                partial: controller.stylelabPreview.value.excludedCounts.partial_para_visibility_chapters,
                                perm: controller.stylelabPreview.value.excludedCounts.permission_excluded_chapters,
                            })
                        }}
                    </p>
                    <p class="text-[length:var(--text-2xs)] text-[var(--text-muted)]">
                        {{
                            t("dialogs.stylelabRights", {
                                rule: controller.stylelabPreview.value.redactionRuleVersion,
                                salt: controller.stylelabPreview.value.saltGeneration,
                            })
                        }}
                    </p>
                </div>

                <div class="flex flex-wrap items-center justify-between gap-2">
                    <Button
                        size="sm"
                        variant="secondary"
                        :loading="controller.stylelabLoading.value"
                        :disabled="controller.stylelabLoading.value || controller.stylelabFrozenCtx.value === null"
                        data-testid="radar-stylelab-toggle-sample-btn"
                        @click="controller.toggleStyleLabSampleRows()"
                    >
                        {{
                            controller.stylelabShowSample.value
                                ? t("dialogs.stylelabHideSample")
                                : t("dialogs.stylelabToggleSample")
                        }}
                    </Button>

                    <Button
                        size="sm"
                        variant="primary"
                        icon-class="i-lucide-download"
                        :loading="controller.stylelabExporting.value"
                        :disabled="controller.stylelabLoading.value || controller.stylelabFrozenCtx.value === null || (controller.stylelabPreview.value?.eligibleChapters ?? 0) === 0"
                        data-testid="radar-stylelab-confirm-export-btn"
                        @click="controller.confirmStyleLabExport()"
                    >
                        {{ t("dialogs.stylelabConfirmExport") }}
                    </Button>
                </div>

                <!-- 仅按需展开的单行字段样例 -->
                <pre
                    v-if="controller.stylelabShowSample.value && controller.stylelabPreview.value?.sampleFirstRows"
                    data-testid="radar-stylelab-sample-json"
                    class="max-h-[280px] overflow-auto rounded-[var(--radius-panel)] border border-[var(--border-color)] bg-[var(--bg-subtle)] p-3.5 font-[family-name:var(--font-mono)] text-[length:var(--text-xs)] leading-relaxed text-[var(--text-secondary)] select-text nb-ui-scrollbar-thin"
                >{{ JSON.stringify(controller.stylelabPreview.value.sampleFirstRows, null, 2) }}</pre>

                <div
                    v-if="controller.stylelabLastManifest.value"
                    role="status"
                    data-testid="radar-stylelab-success"
                    class="space-y-1.5 rounded-[var(--radius-control)] border border-[var(--status-success-border)] bg-[var(--status-success-bg)] p-2.5 text-[var(--text-main)]"
                >
                    <p class="font-semibold">
                        {{ t("dialogs.stylelabExportSuccess", {chapters: controller.stylelabLastManifest.value.row_counts.chapters}) }}
                    </p>
                    <template v-if="controller.stylelabLastManifest.value.out_dir">
                        <p class="text-[var(--text-secondary)]">{{ t("dialogs.stylelabExportNext") }}</p>
                        <div class="flex items-center gap-2">
                            <code class="min-w-0 flex-1 break-all font-[family-name:var(--font-mono)] text-[length:var(--text-2xs)] select-text">
                                {{ controller.stylelabLastManifest.value.out_dir }}
                            </code>
                            <Button size="xs" variant="secondary" @click="copyExportPath(controller.stylelabLastManifest.value.out_dir)">
                                {{ pathCopied ? t("dialogs.stylelabPathCopied") : t("dialogs.stylelabCopyPath") }}
                            </Button>
                        </div>
                    </template>
                </div>
            </div>
        </FloatingWindow>

        <!-- 3. Markdown 选题简报 & 防公式注入 CSV / JSON 公开数表导出浮窗 -->
        <FloatingWindow
            :open="controller.activeDialog.value === 'export'"
            :title="t('dialogs.exportTitle')"
            closable
            :width="660"
            max-height="84vh"
            :dirty="false"
            :show-footer="false"
            @update:open="closeActiveDialog"
        >
            <div data-testid="radar-export-dialog" class="flex flex-col gap-3 text-[length:var(--text-xs)]">
                <div class="flex flex-wrap items-center justify-between gap-2">
                    <ChoiceGroup
                        size="sm"
                        :model-value="controller.exportKind.value"
                        :options="exportKindOptions"
                        :aria-label="t('dialogs.exportKindBrief')"
                        @update:model-value="(val) => handleExportKindChange(String(val))"
                    />
                    <ChoiceGroup
                        v-if="controller.exportKind.value !== 'markdown_brief'"
                        size="sm"
                        :model-value="controller.exportScope.value"
                        :options="exportScopeOptions"
                        :aria-label="t('dialogs.exportScopeCurrentPage')"
                        data-testid="radar-export-scope-control"
                        @update:model-value="(val) => handleExportScopeChange(String(val))"
                    />
                </div>

                <div
                    v-if="controller.exportError.value"
                    role="alert"
                    data-testid="radar-export-error"
                    class="rounded-[var(--radius-control)] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] p-2.5 text-[var(--text-main)] select-text"
                >
                    {{ controller.exportError.value }}
                </div>

                <Textarea
                    readonly
                    size="sm"
                    :rows="11"
                    :model-value="controller.exportPreview.value?.contentText ?? ''"
                    data-testid="radar-export-preview-text"
                />

                <div class="flex flex-wrap items-center justify-between gap-2">
                    <span v-if="copiedFlash" role="status" class="text-[var(--status-success)]">
                        {{ t("dialogs.exportCopied") }}
                    </span>
                    <span
                        v-else-if="controller.exportPreviewFrozenCtx.value && controller.exportPreview.value"
                        data-testid="radar-export-frozen-scope"
                        class="tabular-nums text-[length:var(--text-2xs)] text-[var(--text-muted)]"
                    >
                        {{
                            t("dialogs.exportFrozenScope", {
                                platform: platformName(controller.exportPreviewFrozenCtx.value.platform),
                                date: controller.exportPreviewFrozenCtx.value.snapshotDate,
                                rows: controller.exportPreview.value.rowCount,
                            })
                        }}
                    </span>
                    <span v-else />

                    <div class="flex items-center gap-2">
                        <Button
                            size="sm"
                            variant="secondary"
                            icon-class="i-lucide-copy"
                            :disabled="controller.exportLoading.value || controller.exportPreviewFrozenCtx.value === null || !controller.exportPreview.value?.contentText"
                            data-testid="radar-export-copy-btn"
                            @click="handleCopyExport"
                        >
                            {{ t("dialogs.exportCopyBtn") }}
                        </Button>
                        <Button
                            size="sm"
                            variant="primary"
                            icon-class="i-lucide-download"
                            :disabled="controller.exportLoading.value || controller.exportPreviewFrozenCtx.value === null || !controller.exportPreview.value?.contentText"
                            data-testid="radar-export-download-btn"
                            @click="controller.downloadExportContent()"
                        >
                            {{ t("dialogs.exportDownloadBtn") }}
                        </Button>
                    </div>
                </div>
            </div>
        </FloatingWindow>

        <!-- 4. 数据源定时直采与两阶段存储分项清理浮窗 -->
        <FloatingWindow
            :open="controller.activeDialog.value === 'storage'"
            :title="t('dialogs.storageTitle')"
            closable
            :width="580"
            max-height="84vh"
            :dirty="false"
            :show-footer="false"
            @update:open="closeActiveDialog"
        >
            <div data-testid="radar-storage-dialog" class="flex flex-col gap-3.5 text-[length:var(--text-xs)]">
                <!-- 无模型每日直采计划 -->
                <div class="space-y-2 rounded-[var(--radius-panel)] border border-[var(--border-color)] bg-[var(--bg-subtle)] p-3">
                    <div class="font-semibold text-[var(--text-main)]">
                        {{ t("dialogs.scheduleHeading") }}
                    </div>
                    <Switch
                        size="sm"
                        :model-value="controller.scheduleDraft.enabled"
                        :label="t('dialogs.scheduleEnableLabel')"
                        @update:model-value="(val) => (controller.scheduleDraft.enabled = val)"
                    />
                    <div class="flex items-center gap-2 pt-1">
                        <span class="text-[var(--text-secondary)]">{{ t("dialogs.scheduleHourLabel") }}</span>
                        <Input
                            type="number"
                            size="sm"
                            class="w-16"
                            :model-value="String(controller.scheduleDraft.dailyHour)"
                            @update:model-value="(v) => (controller.scheduleDraft.dailyHour = Math.min(23, Math.max(0, Number(v) || 0)))"
                        />
                        <span>:</span>
                        <Input
                            type="number"
                            size="sm"
                            class="w-16"
                            :model-value="String(controller.scheduleDraft.dailyMinute)"
                            @update:model-value="(v) => (controller.scheduleDraft.dailyMinute = Math.min(59, Math.max(0, Number(v) || 0)))"
                        />
                        <Button size="xs" variant="secondary" @click="controller.saveDirectSchedule()">
                            {{ t("dialogs.scheduleSaveBtn") }}
                        </Button>
                    </div>
                </div>

                <!-- SQLite 与状态根分项占用 -->
                <div v-if="controller.storageBreakdown.value" class="space-y-1.5">
                    <div class="font-semibold text-[var(--text-main)]">
                        {{ t("dialogs.storageHeading") }}
                    </div>
                    <div class="grid grid-cols-2 gap-1.5 tabular-nums">
                        <div class="flex justify-between rounded-[var(--radius-inline)] bg-[var(--bg-subtle)] px-2.5 py-1.5">
                            <span class="text-[var(--text-secondary)]">{{ t("dialogs.storageSqliteTotal") }}</span>
                            <span class="font-medium text-[var(--text-main)]">{{ formatBytes(controller.storageBreakdown.value.sqliteTotalBytes) }}</span>
                        </div>
                        <div class="flex justify-between rounded-[var(--radius-inline)] bg-[var(--bg-subtle)] px-2.5 py-1.5">
                            <span class="text-[var(--text-secondary)]">{{ t("dialogs.storageSlices") }}</span>
                            <span>{{ formatBytes(controller.storageBreakdown.value.slicesEstimatedBytes) }}</span>
                        </div>
                        <div class="flex justify-between rounded-[var(--radius-inline)] bg-[var(--bg-subtle)] px-2.5 py-1.5">
                            <span class="text-[var(--text-secondary)]">{{ t("dialogs.storageChapters") }}</span>
                            <span>{{ formatBytes(controller.storageBreakdown.value.chaptersEstimatedBytes) }}</span>
                        </div>
                        <div class="flex justify-between rounded-[var(--radius-inline)] bg-[var(--bg-subtle)] px-2.5 py-1.5">
                            <span class="text-[var(--text-secondary)]">{{ t("dialogs.storageComments") }}</span>
                            <span>{{ formatBytes(controller.storageBreakdown.value.commentsEstimatedBytes) }}</span>
                        </div>
                        <div class="flex justify-between rounded-[var(--radius-inline)] bg-[var(--bg-subtle)] px-2.5 py-1.5">
                            <span class="text-[var(--text-secondary)]">{{ t("dialogs.storageExports") }}</span>
                            <span>{{ formatBytes(controller.storageBreakdown.value.exportsBytes) }}</span>
                        </div>
                        <div class="flex justify-between rounded-[var(--radius-inline)] bg-[var(--bg-subtle)] px-2.5 py-1.5">
                            <span class="text-[var(--text-secondary)]">{{ t("dialogs.storageChrome") }}</span>
                            <span>{{ formatBytes(controller.storageBreakdown.value.chromeProfileBytes) }}</span>
                        </div>
                    </div>
                </div>

                <!-- 两阶段过期清理 -->
                <div class="space-y-2 border-t border-[var(--divider)] pt-2.5">
                    <div class="font-semibold text-[var(--text-main)]">
                        {{ t("dialogs.cleanupHeading") }}
                    </div>
                    <div class="flex flex-wrap items-center gap-2">
                        <span class="text-[var(--text-secondary)]">{{ t("dialogs.cleanupCutoffLabel") }}</span>
                        <Input
                            :model-value="controller.cleanupCutoffDate.value"
                            size="sm"
                            class="w-36"
                            placeholder="YYYY-MM-DD"
                            data-testid="radar-cleanup-cutoff-input"
                            @update:model-value="(val) => controller.setCleanupCutoffDate(val)"
                        />
                        <Button
                            size="sm"
                            variant="secondary"
                            :loading="controller.cleanupPreviewLoading.value"
                            data-testid="radar-cleanup-preview-btn"
                            @click="controller.runCleanupPreview()"
                        >
                            {{ t("dialogs.cleanupPreviewBtn") }}
                        </Button>
                    </div>

                    <div
                        v-if="controller.cleanupPreview.value"
                        data-testid="radar-cleanup-preview-box"
                        class="flex flex-col gap-2 rounded-[var(--radius-control)] border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-2.5"
                    >
                        <p class="tabular-nums text-[var(--text-main)]">
                            {{
                                t("dialogs.cleanupPreviewResult", {
                                    cutoff: controller.cleanupPreview.value.cutoffDate,
                                    slices: controller.cleanupPreview.value.deletableSliceCount,
                                    works: controller.cleanupPreview.value.deletableWorkCount,
                                    chapters: controller.cleanupPreview.value.deletableChapterCount,
                                    bytes: formatBytes(controller.cleanupPreview.value.estimatedReclaimBytes),
                                    starred: controller.cleanupPreview.value.protectedStarredWorkCount,
                                })
                            }}
                        </p>
                        <div>
                            <Button
                                size="xs"
                                variant="danger"
                                :loading="controller.cleanupExecuting.value"
                                :disabled="controller.cleanupPreviewLoading.value || controller.cleanupPreview.value.cutoffDate !== controller.cleanupCutoffDate.value"
                                data-testid="radar-cleanup-execute-btn"
                                @click="controller.confirmExecuteCleanup()"
                            >
                                {{ t("dialogs.cleanupExecuteBtn", {cutoff: controller.cleanupPreview.value.cutoffDate}) }}
                            </Button>
                        </div>
                    </div>
                </div>
            </div>
        </FloatingWindow>

        <!-- 5. 零竞品污染「＋ 以此赛道立项开书」双轨便签交接浮窗 -->
        <FloatingWindow
            :open="controller.activeDialog.value === 'genesis'"
            :title="t('dialogs.genesisTitle')"
            closable
            :width="640"
            max-height="86vh"
            :dirty="controller.genesisDraft.newBookTitle.trim() !== '' || controller.genesisDraft.authorDirectionNote.trim() !== '' || controller.genesisDraft.publicDescription.trim() !== ''"
            :show-footer="false"
            @update:open="closeActiveDialog"
        >
            <div data-testid="radar-genesis-dialog" class="flex flex-col gap-3 text-[length:var(--text-xs)]">
                <div
                    v-if="controller.genesisError.value"
                    role="alert"
                    data-testid="radar-genesis-error-banner"
                    class="rounded-[var(--radius-control)] border border-[var(--status-danger-border)] bg-[var(--status-danger-bg)] p-2.5 text-[var(--text-main)] select-text"
                >
                    {{ t("dialogs.genesisErrorBanner", {reason: controller.genesisError.value}) }}
                </div>

                <div class="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-control)] bg-[var(--bg-subtle)] px-3 py-2">
                    <span class="font-medium text-[var(--text-main)]">
                        {{
                            t("dialogs.genesisSourceTrack", {
                                platform: platformName(controller.genesisDraft.sourcePlatform),
                                category: controller.genesisDraft.sourceCategory,
                            })
                        }}
                    </span>
                    <span
                        v-if="controller.genesisPackage.value"
                        class="rounded-[var(--radius-inline)] px-1.5 py-0.5 text-[length:var(--text-2xs)]"
                        :class="controller.genesisPackage.value.genesisMapping.confidence === 'high'
                            ? 'bg-[var(--status-success-bg)] text-[var(--status-success)]'
                            : 'bg-[var(--status-warning-bg)] text-[var(--status-warning)]'"
                    >
                        {{
                            controller.genesisPackage.value.genesisMapping.confidence === "high"
                                ? t("dialogs.genesisConfidenceHigh")
                                : controller.genesisPackage.value.genesisMapping.confidence === "ambiguous"
                                    ? t("dialogs.genesisConfidenceAmbiguous")
                                    : t("dialogs.genesisConfidenceUnmapped")
                        }}
                    </span>
                </div>

                <Field :label="t('dialogs.genesisMainGenreLabel')">
                    <Select
                        size="sm"
                        :model-value="controller.genesisDraft.selectedMainGenre ?? ''"
                        :options="genesisGenreOptions"
                        data-testid="radar-genesis-genre-select"
                        @update:model-value="(val) => controller.selectGenesisMainGenre((val || null) as ContractV1MainGenre | null)"
                    />
                </Field>

                <div v-if="controller.genesisDraft.selectedCapsules.length > 0" class="flex flex-wrap items-center gap-1.5">
                    <span class="text-[var(--text-muted)]">{{ t("dialogs.genesisCapsulesLabel") }}:</span>
                    <span
                        v-for="cap in controller.genesisDraft.selectedCapsules"
                        :key="cap"
                        data-testid="radar-genesis-capsule"
                        class="rounded-[var(--radius-tag)] bg-[var(--accent-bg)] px-2 py-0.5 text-[length:var(--text-2xs)] text-[var(--accent-text)]"
                    >
                        {{ genreCapsuleLabel(cap, controller.locale.value) }}
                    </span>
                </div>

                <Field :label="t('dialogs.genesisNewTitleLabel')">
                    <Input
                        v-model="controller.genesisDraft.newBookTitle"
                        size="sm"
                        :placeholder="t('dialogs.genesisNewTitlePlaceholder')"
                        data-testid="radar-genesis-title-input"
                    />
                </Field>

                <Field :label="t('dialogs.genesisAuthorNoteLabel')">
                    <Textarea
                        v-model="controller.genesisDraft.authorDirectionNote"
                        size="sm"
                        :rows="2"
                        :placeholder="t('dialogs.genesisAuthorNotePlaceholder')"
                        data-testid="radar-genesis-note-input"
                        @blur="controller.refreshGenesisHandoffPackage()"
                    />
                </Field>

                <Field :label="t('dialogs.genesisPublicDescLabel')">
                    <Textarea
                        v-model="controller.genesisDraft.publicDescription"
                        size="sm"
                        :rows="2"
                        :placeholder="t('dialogs.genesisPublicDescPlaceholder')"
                        data-testid="radar-genesis-public-desc-input"
                    />
                </Field>

                <!-- 双轨创作便签物理分流预览 -->
                <div class="grid grid-cols-1 gap-2.5 border-t border-[var(--divider)] pt-2.5 sm:grid-cols-2">
                    <div class="rounded-[var(--radius-control)] bg-[var(--bg-subtle)] p-2.5">
                        <div class="mb-1 text-[length:var(--text-2xs)] font-semibold text-[var(--text-main)]">
                            {{ t("dialogs.genesisPrivateNoteHeading") }}
                        </div>
                        <div
                            v-for="(pn, idx) in controller.genesisPackage.value?.notesSplit.privateNotes ?? []"
                            :key="idx"
                            data-testid="radar-genesis-private-note-preview"
                            class="space-y-0.5 text-[length:var(--text-2xs)] text-[var(--text-secondary)]"
                        >
                            <div class="font-medium text-[var(--text-main)]">{{ pn.title }}</div>
                            <p class="line-clamp-3">{{ pn.content }}</p>
                        </div>
                    </div>

                    <div class="rounded-[var(--radius-control)] bg-[var(--bg-subtle)] p-2.5">
                        <div class="mb-1.5 text-[length:var(--text-2xs)] font-semibold text-[var(--text-main)]">
                            {{ t("dialogs.genesisAiNoteHeading") }}
                        </div>
                        <div class="space-y-1.5">
                            <Checkbox
                                v-for="(p, idx) in defaultAiPrincipleCandidates"
                                :key="idx"
                                size="sm"
                                :model-value="controller.genesisDraft.checkedAiPrinciples.includes(p)"
                                :label="p"
                                @update:model-value="(checked) => toggleAiPrinciple(p, checked)"
                            />
                        </div>
                    </div>
                </div>

                <div class="flex flex-wrap items-center justify-between gap-2 pt-1">
                    <span
                        v-if="controller.genesisDraft.selectedMainGenre === null"
                        data-testid="radar-genesis-need-genre-hint"
                        class="text-[length:var(--text-2xs)] text-[var(--status-warning)]"
                    >
                        {{ t("dialogs.genesisNeedGenreHint") }}
                    </span>
                    <span
                        v-else-if="controller.genesisDraft.newBookTitle.trim() === ''"
                        class="text-[length:var(--text-2xs)] text-[var(--text-muted)]"
                    >
                        {{ t("dialogs.genesisNeedTitleHint") }}
                    </span>
                    <span v-else />

                    <div class="flex flex-wrap items-center gap-2">
                        <Button
                            size="sm"
                            variant="secondary"
                            :loading="controller.genesisSubmitting.value"
                            :disabled="controller.genesisDraft.selectedMainGenre === null || controller.genesisSubmitting.value"
                            data-testid="radar-genesis-sync-draft-btn"
                            @click="controller.submitGenesisSyncOpeningDraft()"
                        >
                            {{ t("dialogs.genesisSaveOpeningDraftBtn") }}
                        </Button>
                        <Button
                            size="sm"
                            variant="primary"
                            :loading="controller.genesisSubmitting.value"
                            :disabled="controller.genesisDraft.newBookTitle.trim() === '' || controller.genesisDraft.selectedMainGenre === null || controller.genesisSubmitting.value"
                            data-testid="radar-genesis-create-book-btn"
                            @click="controller.submitGenesisCreateProject()"
                        >
                            {{ t("dialogs.genesisCreateBookBtn") }}
                        </Button>
                    </div>
                </div>
            </div>
        </FloatingWindow>

        <!-- 6. 交由 Agent 深析前结构化引用预览浮窗 -->
        <FloatingWindow
            :open="controller.activeDialog.value === 'agent-preview'"
            :title="t('dialogs.agentPreviewTitle')"
            closable
            :width="560"
            max-height="80vh"
            :dirty="false"
            :show-footer="false"
            @update:open="closeActiveDialog"
        >
            <div data-testid="radar-agent-preview-dialog" class="flex flex-col gap-3 text-[length:var(--text-xs)]">
                <p class="text-[var(--text-secondary)]">
                    {{ t("dialogs.agentPreviewSubtitle") }}
                </p>

                <Textarea
                    v-model="controller.agentPreviewPrompt.value"
                    size="sm"
                    :rows="7"
                    data-testid="radar-agent-preview-textarea"
                />

                <div
                    v-if="controller.agentSendError.value"
                    role="alert"
                    data-testid="radar-agent-send-error"
                    class="flex flex-wrap items-center justify-between gap-2 rounded-[var(--radius-control)] border border-[var(--status-warning-border)] bg-[var(--status-warning-bg)] p-2.5 text-[var(--text-main)]"
                >
                    <span class="min-w-0 flex-1">{{ controller.agentSendError.value.text }}</span>
                    <Button
                        v-if="controller.agentSendError.value.needsModel && controller.host.openModelSettings"
                        size="xs"
                        variant="secondary"
                        data-testid="radar-agent-model-settings-btn"
                        @click="controller.host.openModelSettings()"
                    >
                        {{ t("dialogs.agentOpenModelSettings") }}
                    </Button>
                </div>

                <div class="flex justify-end">
                    <Button
                        size="sm"
                        variant="primary"
                        icon-class="i-lucide-send"
                        :loading="controller.agentSending.value"
                        :disabled="controller.agentPreviewPrompt.value.trim() === ''"
                        data-testid="radar-agent-confirm-send-btn"
                        @click="controller.confirmSendToAgent()"
                    >
                        {{ t("dialogs.agentConfirmSend") }}
                    </Button>
                </div>
            </div>
        </FloatingWindow>
    </div>
</template>
