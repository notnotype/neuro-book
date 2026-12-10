<script setup lang="ts">
import {
    Badge,
    Button,
    Checkbox,
    ModalDialog,
    EmptyState,
    IconButton,
    Input,
    SegmentedControl,
    Select,
} from "@notnotype/nb-ui/components";
import type {BadgeTone, SegmentedControlValue} from "@notnotype/nb-ui/components";
import {
    NOVELS_LIMITS,
    type ImportPreviewItem,
    type ImportPreviewResponse,
    type ImportWarning,
    type VolumeItem,
} from "@notnotype/nb-site-novels-contract/constants";
import {computed, ref, watch} from "vue";

import {useAppContext} from "../app-context";
import {useNovelsText} from "../text";

const props = defineProps<{
    readonly open: boolean;
    readonly workId: string;
    readonly tocVersion: number;
    readonly volumes: readonly VolumeItem[];
}>();

const emit = defineEmits<{
    (e: "update:open", value: boolean): void;
    (e: "imported"): void;
    (e: "refreshToc"): void;
}>();
const ctx = useAppContext();
const t = useNovelsText();

interface EditableRow {
    readonly id: string;
    readonly sourceName: string;
    readonly sourceRange: string;
    readonly isPreface: boolean;
    readonly wordCount: number;
    readonly excerpt: string;
    readonly warnings: readonly ImportWarning[];
    title: string;
    include: boolean;
    mergeWithPrevious: boolean;
}

const fileInputRef = ref<HTMLInputElement | null>(null);
const uploading = ref(false);
const committing = ref(false);
const preview = ref<ImportPreviewResponse | null>(null);
const rows = ref<EditableRow[]>([]);
const selectedItemId = ref<string | null>(null);
const editingTitleId = ref<string | null>(null);
const previewContentCache = ref<Record<string, string>>({});
const contentLoading = ref(false);
const onlyWarnings = ref(false);
const targetVolumeId = ref<string>("__none__");
const initialStatus = ref<"draft" | "published">("draft");
const tocConflict = ref(false);
const retryingAfterRefresh = ref(false);
const errorMsg = ref("");
const commitIdempotencyKey = ref<string>("");
let contentLoadSeq = 0;

function generateIdempotencyKey(): string {
    if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
        return `imp_${crypto.randomUUID()}`;
    }
    return `imp_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 10)}`;
}

function cancelStagingIfAny(importId: string | null | undefined): void {
    if (!importId) return;
    void ctx.api.cancelImport(props.workId, importId);
}

function canMergeWithPrevious(row: EditableRow): boolean {
    if (!row.include) return false;
    const idx = rows.value.findIndex((r) => r.id === row.id);
    if (idx <= 0) return false;
    return rows.value.slice(0, idx).some((r) => r.include);
}
const volumeOptions = computed(() => [
    {value: "__none__", label: t("work.ungroupedVolume")},
    ...props.volumes.map((v) => ({value: v.id, label: v.title})),
]);

const includedRows = computed(() => rows.value.filter((r) => r.include));
const includedCount = computed(() => includedRows.value.length);
const includedWords = computed(() => includedRows.value.reduce((s, r) => s + r.wordCount, 0));

const over200Limit = computed(() => includedCount.value > NOVELS_LIMITS.importMaxDirectPublishChapters);

const initialStatusOptions = computed(() => [
    {value: "draft", label: "先存草稿"},
    {
        value: "published",
        label: "直接发布",
        disabled: over200Limit.value,
    },
]);

const warningRows = computed(() => rows.value.filter((r) => r.warnings.length > 0));
const garbledRows = computed(() => rows.value.filter((r) => r.warnings.includes("encoding_warning")));

const visibleRows = computed(() =>
    onlyWarnings.value ? (garbledRows.value.length > 0 ? garbledRows.value : warningRows.value) : rows.value,
);

const selectedRow = computed(
    () =>
        visibleRows.value.find((r) => r.id === selectedItemId.value) ??
        visibleRows.value[0] ??
        rows.value[0] ??
        null,
);

const selectedParagraphs = computed(() => {
    const id = selectedRow.value?.id;
    if (!id) return [];
    const body = previewContentCache.value[id];
    if (body === undefined) return [];
    return body
        .split(/\n{2,}/)
        .map((p) => p.trim())
        .filter((p) => p.length > 0);
});

const encodingWarnActive = computed(
    () => Boolean(preview.value?.encodingWarning) || garbledRows.value.length > 0,
);

const footerStatusText = computed(() => {
    if (errorMsg.value) return errorMsg.value;
    if (includedCount.value === 0) return "至少保留 1 章才可导入";
    if (over200Limit.value) {
        return `超 ${NOVELS_LIMITS.importMaxDirectPublishChapters} 章已锁定为草稿，请导入后分批发布`;
    }
    return `将导入 ${includedCount.value} 章（${formatWordCount(includedWords.value)}）`;
});

const commitButtonLabel = computed(() => {
    if (committing.value) return t("common.saving");
    if (includedCount.value === 0) return t("imports.commitButton");
    const statusText = initialStatus.value === "published" && !over200Limit.value ? "并直接发布" : "为草稿";
    return `导入 ${includedCount.value} 章${statusText}`;
});

function warningMeta(code: ImportWarning): {label: string; tone: BadgeTone; variant: "soft" | "outline"} {
    if (code === "encoding_warning") return {label: "乱码", tone: "warning", variant: "soft"};
    if (code === "empty_chapter") return {label: "空章", tone: "neutral", variant: "outline"};
    return {label: "含批注", tone: "neutral", variant: "outline"};
}

function formatWordCount(count: number): string {
    if (count >= 10_000) return `${(count / 10_000).toFixed(1)} 万字`;
    return `${count.toLocaleString("zh-CN")} 字`;
}

function splitGarbledSegments(text: string): Array<{text: string; garbled: boolean}> {
    const parts = text.split(/(\uFFFD+)/g).filter((seg) => seg.length > 0);
    return parts.map((seg) => ({text: seg, garbled: seg.startsWith("\uFFFD")}));
}

function onInitialStatusUpdate(v: SegmentedControlValue): void {
    if (v === "draft" || (v === "published" && !over200Limit.value)) {
        initialStatus.value = v;
    }
}

function focusGarbledItems(): void {
    onlyWarnings.value = !onlyWarnings.value;
    const first = garbledRows.value[0] ?? warningRows.value[0];
    if (first) void selectItem(first.id);
}

function resetState(cancelRemote = false): void {
    if (cancelRemote && preview.value) {
        cancelStagingIfAny(preview.value.importId);
    }
    contentLoadSeq += 1;
    preview.value = null;
    rows.value = [];
    selectedItemId.value = null;
    editingTitleId.value = null;
    previewContentCache.value = {};
    onlyWarnings.value = false;
    targetVolumeId.value = "__none__";
    initialStatus.value = "draft";
    tocConflict.value = false;
    retryingAfterRefresh.value = false;
    errorMsg.value = "";
    commitIdempotencyKey.value = "";
}

async function onFilesPicked(ev: Event): Promise<void> {
    if (uploading.value || committing.value) return;
    const input = ev.target as HTMLInputElement;
    const fileList = input.files ? Array.from(input.files) : [];
    input.value = "";
    if (fileList.length === 0) return;

    const prevImportId = preview.value?.importId ?? null;
    uploading.value = true;
    errorMsg.value = "";
    tocConflict.value = false;
    const res = await ctx.api.previewImport(props.workId, fileList);
    uploading.value = false;
    if (!res.ok) {
        errorMsg.value = ctx.formatFailure(res.failure);
        return;
    }
    if (prevImportId && prevImportId !== res.value.importId) {
        cancelStagingIfAny(prevImportId);
    }
    preview.value = res.value;
    previewContentCache.value = {};
    contentLoadSeq += 1;
    commitIdempotencyKey.value = generateIdempotencyKey();
    rows.value = res.value.items.map((item: ImportPreviewItem) => ({
        id: item.id,
        sourceName: item.sourceName,
        sourceRange: item.sourceRange,
        isPreface: item.isPreface,
        wordCount: item.wordCount,
        excerpt: item.excerpt,
        warnings: item.warnings,
        title: item.title,
        include: item.wordCount > 0,
        mergeWithPrevious: false,
    }));
    onlyWarnings.value = false;
    if (rows.value.length > NOVELS_LIMITS.importMaxDirectPublishChapters) {
        initialStatus.value = "draft";
    }
    if (rows.value[0]) {
        await selectItem(rows.value[0].id);
    }
}

async function selectItem(itemId: string): Promise<void> {
    selectedItemId.value = itemId;
    if (!preview.value || previewContentCache.value[itemId] !== undefined) return;
    const importId = preview.value.importId;
    const seq = ++contentLoadSeq;
    contentLoading.value = true;
    const res = await ctx.api.getImportItemContent(props.workId, importId, itemId);
    if (seq !== contentLoadSeq || preview.value?.importId !== importId) return;
    contentLoading.value = false;
    if (res.ok) {
        previewContentCache.value = {...previewContentCache.value, [itemId]: res.value.contentMd};
    } else {
        errorMsg.value = ctx.formatFailure(res.failure);
    }
}

function toggleMergeWithPrev(row: EditableRow): void {
    if (!canMergeWithPrevious(row)) return;
    row.mergeWithPrevious = !row.mergeWithPrevious;
}

function onToggleInclude(row: EditableRow, checked: boolean): void {
    row.include = checked;
    if (!checked) row.mergeWithPrevious = false;
    for (const r of rows.value) {
        if (r.mergeWithPrevious && !canMergeWithPrevious(r)) {
            r.mergeWithPrevious = false;
        }
    }
}

async function commitImport(): Promise<void> {
    if (!preview.value || includedCount.value === 0 || committing.value) return;
    committing.value = true;
    errorMsg.value = "";
    tocConflict.value = false;
    if (!commitIdempotencyKey.value) {
        commitIdempotencyKey.value = generateIdempotencyKey();
    }

    const effectiveStatus = over200Limit.value ? "draft" : initialStatus.value;
    const res = await ctx.api.commitImport(props.workId, preview.value.importId, {
        expectedTocVersion: props.tocVersion,
        volumeId: targetVolumeId.value === "__none__" ? null : targetVolumeId.value,
        initialStatus: effectiveStatus,
        idempotencyKey: commitIdempotencyKey.value,
        items: rows.value.map((r) => ({
            itemId: r.id,
            title: r.title.trim() || "未命名章节",
            exclude: !r.include,
            mergeWithPrevious: r.include && canMergeWithPrevious(r) ? r.mergeWithPrevious : false,
        })),
    });

    committing.value = false;
    if (!res.ok) {
        if (res.failure.kind === "code" && res.failure.code === "toc_conflict") {
            tocConflict.value = true;
            commitIdempotencyKey.value = generateIdempotencyKey();
            return;
        }
        errorMsg.value = ctx.formatFailure(res.failure);
        return;
    }
    // 导入已提交成功，清空本地引用避免关闭时重复调用 cancelImport
    preview.value = null;
    emit("imported");
    emit("update:open", false);
}

function refreshAndRetry(): void {
    tocConflict.value = false;
    retryingAfterRefresh.value = true;
    emit("refreshToc");
}

watch(
    () => props.tocVersion,
    (next, prev) => {
        if (retryingAfterRefresh.value && next !== prev && props.open && preview.value) {
            retryingAfterRefresh.value = false;
            void commitImport();
        }
    },
);

watch(over200Limit, (over) => {
    if (over && initialStatus.value === "published") {
        initialStatus.value = "draft";
    }
});

watch(
    () => props.open,
    (open) => {
        if (!open) resetState(true);
    },
);
</script>

<template>
    <!-- 挡页面：网页表单，官方站是给访客看的网页，导入核对居中挡页面；选好文件、解析出核对结果之后，点外面或 Esc 先问再关 -->
    <ModalDialog
        :open="open"
        size="xl"
        :title="preview ? `导入核对 · 共 ${rows.length} 章` : t('imports.title')"
        :closable="true"
        :show-footer="true"
        :close-on-overlay="false"
        :dirty="preview !== null"
        body-class="!p-0 flex flex-col overflow-hidden"
        @update:open="emit('update:open', $event)"
    >
        <div class="nid-body" data-import-dialog>
            <input
                ref="fileInputRef"
                type="file"
                multiple
                accept=".txt,.md,.markdown"
                class="nid-file-hidden"
                data-import-file-input
                @change="onFilesPicked"
            >

            <!-- 常驻 36px 顶部编码与解析状态轨（0px 垂直位移） -->
            <div
                class="nid-top-rail"
                :class="{'nid-top-rail--warning': preview && encodingWarnActive}"
                :role="preview && encodingWarnActive ? 'alert' : 'status'"
                aria-live="polite"
            >
                <div class="nid-top-rail__left">
                    <span
                        class="nid-top-rail__icon"
                        :class="
                            !preview
                                ? 'i-lucide-file-up'
                                : encodingWarnActive
                                    ? 'i-lucide-alert-triangle'
                                    : 'i-lucide-check-circle-2'
                        "
                        aria-hidden="true"
                    />
                    <template v-if="!preview">
                        <span class="nid-top-rail__text">
                            <span>支持单个 TXT 或多文件 Markdown/TXT（单次 ≤ {{ NOVELS_LIMITS.importMaxFiles }} 文件）</span>
                        </span>
                    </template>
                    <template v-else-if="encodingWarnActive">
                        <span class="nid-top-rail__text">
                            <strong>检测到编码异常或无法识别的字符</strong>
                            <span class="nid-top-rail__sub">
                                已按 {{ preview.encodingDetected }} 解码，请核对异常章节或转 UTF-8 重传
                            </span>
                        </span>
                    </template>
                    <template v-else>
                        <span class="nid-top-rail__text">
                            <span>{{ preview.encodingDetected }}</span>
                            <span class="nid-dot" aria-hidden="true">·</span>
                            <span class="nid-top-rail__sub">
                                共识别 {{ rows.length }} 章（{{ formatWordCount(includedWords) }}）· 编码正常
                            </span>
                        </span>
                    </template>
                </div>

                <div class="nid-top-rail__actions">
                    <Button
                        v-if="preview && encodingWarnActive && warningRows.length > 0"
                        variant="ghost"
                        size="sm"
                        class="nid-rail-btn"
                        @click="focusGarbledItems"
                    >
                        {{ onlyWarnings ? "显示全部" : "仅看乱码" }}
                    </Button>
                    <Button
                        variant="ghost"
                        size="sm"
                        class="nid-rail-btn"
                        icon-class="i-lucide-upload"
                        :disabled="uploading"
                        @click="fileInputRef?.click()"
                    >
                        {{ preview ? "重新上传" : "选择文件" }}
                    </Button>
                </div>
            </div>

            <!-- 上传前空态 vs 固定高度主从双栏 -->
            <div v-if="!preview" class="nid-upload-stage">
                <EmptyState
                    icon-class="i-lucide-upload"
                    :title="uploading ? '正在解析稿件与检测编码…' : '选择要导入的小说文件'"
                    :description="t('imports.fileHint')"
                >
                    <template #action>
                        <Button
                            variant="primary"
                            size="md"
                            icon-class="i-lucide-upload"
                            :disabled="uploading"
                            data-import-pick-btn
                            @click="fileInputRef?.click()"
                        >
                            {{ uploading ? "解析中…" : t("imports.previewButton") }}
                        </Button>
                    </template>
                </EmptyState>
            </div>

            <div v-else class="nid-split">
                <!-- 左栏：章节核对清单 -->
                <section class="nid-list-pane" aria-label="待导入章节清单">
                    <div class="nid-pane-head">
                        <div class="nid-pane-head__stats">
                            <span>已选 {{ includedCount }} / {{ rows.length }} 章</span>
                            <span class="nid-dot" aria-hidden="true">·</span>
                            <span>{{ formatWordCount(includedWords) }}</span>
                        </div>
                        <button
                            v-if="warningRows.length > 0"
                            type="button"
                            class="nid-filter-toggle"
                            :class="{'nid-filter-toggle--on': onlyWarnings}"
                            @click="onlyWarnings = !onlyWarnings"
                        >
                            仅看异常（{{ warningRows.length }}）
                        </button>
                    </div>

                    <ul class="nid-item-list">
                        <li
                            v-for="item in visibleRows"
                            :key="item.id"
                            class="nid-item-row"
                            :class="{
                                'nid-item-row--active': item.id === selectedRow?.id,
                                'nid-item-row--excluded': !item.include,
                            }"
                            :data-import-row="item.id"
                        >
                            <div class="nid-item-check">
                                <Checkbox
                                    :model-value="item.include"
                                    @update:model-value="(v) => onToggleInclude(item, Boolean(v))"
                                >
                                    <span class="sr-only">导入 {{ item.title }}</span>
                                </Checkbox>
                            </div>

                            <div v-if="editingTitleId === item.id" class="nid-item-rename">
                                <Input
                                    v-model="item.title"
                                    size="sm"
                                    @keydown.enter="editingTitleId = null"
                                    @blur="editingTitleId = null"
                                />
                            </div>
                            <button
                                v-else
                                type="button"
                                class="nid-item-select-btn"
                                @click="selectItem(item.id)"
                            >
                                <span class="nid-item-line1">
                                    <Badge v-if="item.isPreface" size="sm" variant="outline" tone="accent">前言</Badge>
                                    <Badge v-if="item.mergeWithPrevious" size="sm" variant="soft" tone="accent">并入上章</Badge>
                                    <span class="nid-item-title">{{ item.title }}</span>
                                </span>
                                <span class="nid-item-line2">
                                    <span class="nid-item-excerpt">{{ item.excerpt || item.sourceName }}</span>
                                    <span class="nid-item-words">{{ formatWordCount(item.wordCount) }}</span>
                                </span>
                            </button>

                            <div class="nid-item-flags">
                                <Badge
                                    v-for="w in item.warnings"
                                    :key="w"
                                    size="sm"
                                    :variant="warningMeta(w).variant"
                                    :tone="warningMeta(w).tone"
                                >
                                    {{ warningMeta(w).label }}
                                </Badge>
                            </div>

                            <div class="nid-item-actions">
                                <IconButton
                                    icon-class="i-lucide-pencil"
                                    aria-label="重命名章节"
                                    title="重命名章节"
                                    size="sm"
                                    @click="editingTitleId = editingTitleId === item.id ? null : item.id"
                                />
                                <IconButton
                                    icon-class="i-lucide-merge"
                                    :variant="item.mergeWithPrevious ? 'accent' : 'default'"
                                    aria-label="并入上一章"
                                    title="并入上一章"
                                    size="sm"
                                    :disabled="!canMergeWithPrevious(item)"
                                    @click="toggleMergeWithPrev(item)"
                                />
                            </div>
                        </li>
                    </ul>
                </section>

                <!-- 右栏：单章全文预览 + U+FFFD 乱码高亮 -->
                <section class="nid-preview-pane" aria-label="单章全文预览">
                    <template v-if="selectedRow">
                        <div class="nid-preview-head">
                            <div class="nid-preview-head__main">
                                <h2 class="nid-preview-title">{{ selectedRow.title }}</h2>
                                <span class="nid-preview-meta">
                                    {{ selectedRow.sourceRange || selectedRow.sourceName }} · {{ formatWordCount(selectedRow.wordCount) }}
                                </span>
                            </div>
                            <div class="nid-preview-head__badges">
                                <Badge
                                    v-for="w in selectedRow.warnings"
                                    :key="w"
                                    size="sm"
                                    :variant="warningMeta(w).variant"
                                    :tone="warningMeta(w).tone"
                                >
                                    {{ warningMeta(w).label }}
                                </Badge>
                            </div>
                        </div>
                        <div class="nid-preview-scroll">
                            <p v-if="contentLoading" class="nid-preview-empty">{{ t("common.loading") }}</p>
                            <article v-else-if="selectedParagraphs.length > 0" class="nid-preview-paper select-text">
                                <p v-for="(para, pIdx) in selectedParagraphs" :key="pIdx">
                                    <template v-for="(seg, sIdx) in splitGarbledSegments(para)" :key="sIdx">
                                        <mark v-if="seg.garbled" class="nid-garbled-mark">{{ seg.text }}</mark>
                                        <template v-else>{{ seg.text }}</template>
                                    </template>
                                </p>
                            </article>
                            <p v-else class="nid-preview-empty">
                                本章正文为空，默认已取消勾选；如确需保留空章可在左侧重新勾选。
                            </p>
                        </div>
                    </template>
                </section>
            </div>
        </div>

        <!-- 常驻 60px footer 动作与冲突轨：常态 / 超 200 章 / 409 toc_conflict 原位切换，0px 位移 -->
        <template #footer>
            <div
                class="nid-footer"
                :class="{'nid-footer--danger': tocConflict}"
                :role="tocConflict ? 'alert' : 'status'"
                aria-live="polite"
            >
                <template v-if="tocConflict">
                    <div class="nid-footer__conflict">
                        <span class="i-lucide-circle-alert nid-footer__conflict-icon" aria-hidden="true" />
                        <div class="nid-footer__conflict-copy">
                            <strong>目录顺序已在其他位置更新</strong>
                            <span>本次改名、合并与剔除均已保留，刷新目录版本后即可继续导入。</span>
                        </div>
                    </div>
                    <div class="nid-footer__right">
                        <Button variant="ghost" size="sm" @click="emit('update:open', false)">放弃导入</Button>
                        <Button
                            variant="danger"
                            size="sm"
                            icon-class="i-lucide-refresh-cw"
                            data-import-refresh-retry
                            @click="refreshAndRetry"
                        >
                            刷新目录并重试
                        </Button>
                    </div>
                </template>

                <template v-else>
                    <div class="nid-footer__left">
                        <div class="nid-vol-select">
                            <Select
                                v-model="targetVolumeId"
                                size="sm"
                                :options="volumeOptions"
                                :disabled="!preview"
                                aria-label="目标分卷"
                            />
                        </div>
                        <SegmentedControl
                            :model-value="initialStatus"
                            :options="initialStatusOptions"
                            size="sm"
                            aria-label="导入后初始状态"
                            @update:model-value="onInitialStatusUpdate"
                        />
                        <span
                            class="nid-footer__status"
                            :class="{
                                'nid-footer__status--warn': preview && (over200Limit || includedCount === 0),
                                'nid-footer__status--danger': Boolean(errorMsg),
                            }"
                            :title="footerStatusText"
                        >
                            <span
                                v-if="preview && over200Limit"
                                class="i-lucide-alert-triangle nid-footer__status-icon"
                                aria-hidden="true"
                            />
                            <span class="nid-footer__status-text">{{ preview || errorMsg ? footerStatusText : "" }}</span>
                        </span>
                    </div>
                    <div class="nid-footer__right">
                        <Button variant="ghost" size="sm" @click="emit('update:open', false)">放弃导入</Button>
                        <Button
                            :variant="preview ? 'primary' : 'secondary'"
                            size="sm"
                            :disabled="!preview || includedCount === 0 || committing"
                            data-import-commit
                            @click="commitImport"
                        >
                            {{ commitButtonLabel }}
                        </Button>
                    </div>
                </template>
            </div>
        </template>
    </ModalDialog>
</template>

<style scoped>
.nid-body {
    flex: 1;
    min-height: 0;
    display: flex;
    flex-direction: column;
    border-top: 1px solid var(--divider);
    border-bottom: 1px solid var(--divider);
}

.nid-file-hidden {
    display: none;
}

.nid-top-rail {
    height: 36px;
    padding: 0 16px;
    border-bottom: 1px solid var(--divider);
    background: var(--bg-subtle);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    font-size: var(--text-xs);
    color: var(--text-secondary);
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}

.nid-top-rail--warning {
    background: var(--status-warning-bg);
    border-bottom-color: var(--status-warning-border);
    box-shadow: inset 3px 0 0 var(--status-warning);
    color: var(--text-main);
}

.nid-top-rail__left {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    flex: 1;
}

.nid-top-rail__icon {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
    color: var(--status-success);
}

.nid-top-rail--warning .nid-top-rail__icon {
    color: var(--status-warning);
}

.nid-top-rail__text {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.nid-top-rail__sub {
    color: var(--text-secondary);
    overflow: hidden;
    text-overflow: ellipsis;
}

.nid-dot {
    color: var(--text-muted);
}

.nid-top-rail__actions {
    display: flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
}

.nid-rail-btn {
    height: 26px;
    padding-inline: 8px;
    font-size: var(--text-2xs);
}

.nid-upload-stage {
    flex: 1;
    min-height: 280px;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 24px;
}

.nid-split {
    flex: 1;
    display: grid;
    grid-template-columns: minmax(0, 1.05fr) minmax(0, 1fr);
    min-height: 0;
}

.nid-list-pane {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    border-right: 1px solid var(--divider);
    background: var(--bg-sidebar);
}

.nid-pane-head {
    height: 36px;
    padding: 0 12px;
    border-bottom: 1px solid var(--divider);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    flex-shrink: 0;
}

.nid-pane-head__stats {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: var(--text-2xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.nid-filter-toggle {
    border: 1px solid var(--border-color);
    border-radius: var(--radius-pill);
    background: var(--bg-panel);
    color: var(--text-secondary);
    font-family: inherit;
    font-size: var(--text-2xs);
    padding: 2px 8px;
    cursor: pointer;
}

.nid-filter-toggle--on {
    border-color: var(--status-warning-border);
    background: var(--status-warning-bg);
    color: var(--status-warning);
}

.nid-item-list {
    list-style: none;
    margin: 0;
    padding: 6px;
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.nid-item-row {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 8px;
    border-radius: var(--radius-control);
    border: 1px solid transparent;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.nid-item-row:hover {
    background: var(--bg-hover);
}

.nid-item-row--active {
    background: var(--accent-bg);
    border-color: color-mix(in srgb, var(--accent-main) 26%, transparent);
}

.nid-item-row--excluded {
    opacity: 0.56;
}

.nid-item-check {
    flex-shrink: 0;
}

.nid-item-rename {
    flex: 1;
    min-width: 0;
}

.nid-item-select-btn {
    flex: 1;
    min-width: 0;
    border: 0;
    background: transparent;
    padding: 0;
    text-align: left;
    cursor: pointer;
    display: flex;
    flex-direction: column;
    gap: 2px;
    font-family: inherit;
}

.nid-item-line1 {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
}

.nid-item-title {
    font-size: var(--text-xs);
    font-weight: 500;
    color: var(--text-main);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.nid-item-line2 {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    font-size: var(--text-2xs);
    color: var(--text-muted);
}

.nid-item-excerpt {
    min-width: 0;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.nid-item-words {
    font-variant-numeric: tabular-nums;
    flex-shrink: 0;
}

.nid-item-flags {
    display: flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
}

.nid-item-actions {
    display: flex;
    align-items: center;
    gap: 2px;
    flex-shrink: 0;
}

.nid-preview-pane {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    background: var(--page-surface, var(--bg-panel));
}

.nid-preview-head {
    min-height: 48px;
    padding: 8px 20px;
    border-bottom: 1px solid var(--divider);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    flex-shrink: 0;
}

.nid-preview-head__main {
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.nid-preview-title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 15px;
    font-weight: 600;
    color: var(--page-ink, var(--text-main));
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.nid-preview-meta {
    font-size: var(--text-2xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.nid-preview-head__badges {
    display: flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
}

.nid-preview-scroll {
    flex: 1;
    min-height: 0;
    overflow-y: auto;
    padding: 18px 24px 28px;
}

.nid-preview-paper {
    font-family: var(--font-display);
    font-size: 15px;
    line-height: 1.85;
    color: var(--page-ink, var(--text-main));
}

.nid-preview-paper p {
    margin: 0 0 0.85em;
    text-indent: 2em;
    white-space: pre-wrap;
}

.nid-garbled-mark {
    padding: 0 2px;
    border-radius: var(--radius-inline);
    background: var(--status-warning-bg);
    color: var(--status-warning);
    border-bottom: 1px solid var(--status-warning);
}

.nid-preview-empty {
    margin: 24px 0;
    text-align: center;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.nid-footer {
    width: 100%;
    min-height: 44px;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    border-radius: var(--radius-control);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.nid-footer--danger {
    padding: 6px 10px;
    background: var(--status-danger-bg);
    box-shadow: inset 3px 0 0 var(--status-danger);
}

.nid-footer__conflict {
    display: flex;
    align-items: center;
    gap: 8px;
    min-width: 0;
    flex: 1;
}

.nid-footer__conflict-icon {
    width: 16px;
    height: 16px;
    color: var(--status-danger);
    flex-shrink: 0;
}

.nid-footer__conflict-copy {
    display: flex;
    flex-direction: column;
    gap: 1px;
    font-size: var(--text-xs);
    min-width: 0;
}

.nid-footer__conflict-copy strong {
    color: var(--text-main);
}

.nid-footer__conflict-copy span {
    color: var(--text-secondary);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.nid-footer__left {
    display: flex;
    align-items: center;
    gap: 10px;
    min-width: 0;
    flex: 1;
}

.nid-vol-select {
    width: 156px;
    flex-shrink: 0;
}

.nid-footer__status {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
    font-size: var(--text-2xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.nid-footer__status--warn {
    color: var(--status-warning);
    font-weight: 500;
}

.nid-footer__status--danger {
    color: var(--status-danger);
    font-weight: 500;
}

.nid-footer__status-icon {
    width: 13px;
    height: 13px;
    flex-shrink: 0;
}

.nid-footer__status-text {
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.nid-footer__right {
    display: flex;
    align-items: center;
    gap: 8px;
    flex-shrink: 0;
}

@media (max-width: 820px) {
    .nid-split {
        grid-template-columns: minmax(0, 1fr);
        height: auto;
        max-height: 60vh;
        overflow-y: auto;
    }

    .nid-list-pane {
        border-right: 0;
        border-bottom: 1px solid var(--divider);
        max-height: 220px;
    }

    .nid-footer,
    .nid-footer__left {
        flex-wrap: wrap;
    }
}
</style>
