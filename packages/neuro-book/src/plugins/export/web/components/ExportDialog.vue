<script setup lang="ts">
/**
 * 作品导出对话框（同名 .md）：两栏无头尾横条“精装成书台”浮窗。
 * - 左栏实时渲染随格式、作品信息、署名与版式开关动态变化的实体成书试样与产物铭牌；
 * - 右栏 100% 由 `export.formats` 已注册格式列表与声明式选项驱动，只收集范围与格式选项并发出事件。
 */
import {Button, Checkbox, ChoiceGroup, Input, ModalDialog, Select, Switch} from "@notnotype/nb-ui/components";
import type {ChoiceGroupOption} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, nextTick, ref, useId, watch} from "vue";

import {textOf} from "nbook/shared/localized-text";
import type {LocalizedText} from "nbook/shared/localized-text";

import {defaultExportOptions, EXPORT_AUTHOR_MAX_LENGTH, isOptionVisible} from "../../shared/contracts";
import type {
    ExportBookSummary,
    ExportChapterOutlineItem,
    ExportFormatInfo,
    ExportFormatOption,
    ExportOptionValues,
    ExportVolumeOutline,
} from "../../shared/contracts";
import {formatExportBytes} from "../download";
import type {ExportCompletedSummary, ExportScope, ExportSubmitPayload} from "../export-model";
import {useExportText} from "../text";
import {deriveExportSpecimen, splitFormatTileLabel, twoChoiceSegments} from "./export-specimen";

defineOptions({name: "ExportDialog"});

const props = withDefaults(defineProps<{
    open: boolean;
    openSeq?: number;
    phase: "loading" | "error" | "ready";
    book: ExportBookSummary | null;
    volumes: ReadonlyArray<ExportVolumeOutline>;
    formats: ReadonlyArray<ExportFormatInfo>;
    error?: string;
    currentChapterId?: string | null;
    initialScope?: ExportScope;
    initialFormatId?: string;
    initialAuthor?: string;
    busy?: boolean;
    progressBytes?: number | null;
    status?: string;
    completed?: ExportCompletedSummary | null;
}>(), {
    openSeq: 0,
    error: "",
    currentChapterId: null,
    initialScope: "all",
    initialFormatId: "",
    initialAuthor: "",
    busy: false,
    progressBytes: null,
    status: "",
    completed: null,
});

const emit = defineEmits<{
    (event: "submit", payload: ExportSubmitPayload): void;
    (event: "cancel"): void;
    (event: "retry"): void;
    (event: "change-preferences", patch: {readonly formatId?: string; readonly author?: string}): void;
}>();

const DIALOG_WIDTH = 736;
const DIALOG_HEIGHT = "min(512px, calc(100cqh - 32px))";
const DIALOG_MAX_HEIGHT = "min(512px, calc(100cqh - 32px))";

const port = useText();
const text = useExportText();
const uid = useId();
const disabledReasonId = `${uid}-disabled-reason`;
const currentUnavailableId = `${uid}-current-unavailable`;
const formatGroupLabelId = `${uid}-format-group`;
const scopeGroupLabelId = `${uid}-scope-group`;

const formatTrayRef = ref<HTMLElement | null>(null);
const selectedFormatId = ref("");
const scope = ref<ExportScope>("all");
const author = ref("");
const selectedChapterIds = ref<ReadonlySet<string>>(new Set());
/** 本次打开期间按格式 id 暂存用户改过的选项表，来回切格式不丢刚勾的开关。 */
const formatOptionDrafts = ref<Record<string, Record<string, string | boolean>>>({});

const localStatus = ref("");
const localCompleted = ref<ExportCompletedSummary | null>(null);

const localized = (value: LocalizedText): string => textOf(value, port.locale.value);

const allChapters = computed<ReadonlyArray<ExportChapterOutlineItem>>(() =>
    props.volumes.flatMap((volume) => volume.chapters),
);

const currentChapter = computed<ExportChapterOutlineItem | null>(() => {
    if (props.currentChapterId === null) return null;
    return allChapters.value.find((chapter) => chapter.id === props.currentChapterId) ?? null;
});

const hasNamedVolumes = computed(() => props.volumes.some((volume) => volume.title !== null));
const hasCover = computed(() => props.book?.hasCover === true);

const activeFormat = computed<ExportFormatInfo | null>(() => {
    if (props.formats.length === 0) return null;
    return props.formats.find((item) => item.id === selectedFormatId.value) ?? props.formats[0] ?? null;
});

const formatTiles = computed(() =>
    props.formats.map((format) => ({
        format,
        display: splitFormatTileLabel(localized(format.title), format.extension),
        summary: localized(format.summary),
    })),
);

const activeFormatDisplay = computed(() => {
    const active = activeFormat.value;
    if (active === null) return null;
    return splitFormatTileLabel(localized(active.title), active.extension);
});

const activeFormatSummary = computed(() =>
    activeFormat.value === null ? "" : localized(activeFormat.value.summary),
);

const optionsSectionTitle = computed(() => {
    const active = activeFormat.value;
    const display = activeFormatDisplay.value;
    if (active === null || display === null) return text("dialog.optionsLabel");
    return active.extension === "epub"
        ? text("dialog.optionsLayoutTitle", {name: display.name})
        : text("dialog.optionsFormatTitle", {name: display.name});
});

const activeOptionValues = computed<ExportOptionValues>(() => {
    const format = activeFormat.value;
    if (format === null) return {};
    const defaults = defaultExportOptions(format.options);
    const saved = formatOptionDrafts.value[format.id];
    const merged: Record<string, string | boolean> = {...defaults, ...(saved ?? {})};
    for (const option of format.options ?? []) {
        if (option.kind === "boolean" && option.requires === "cover" && !hasCover.value) {
            merged[option.key] = false;
        }
    }
    return merged;
});

const visibleOptions = computed<ReadonlyArray<ExportFormatOption>>(() => {
    const format = activeFormat.value;
    if (format === null) return [];
    return (format.options ?? []).filter((option) => isOptionVisible(option, activeOptionValues.value));
});

const effectiveChapters = computed<ReadonlyArray<ExportChapterOutlineItem>>(() => {
    if (scope.value === "all") return allChapters.value;
    if (scope.value === "current") return currentChapter.value === null ? [] : [currentChapter.value];
    return allChapters.value.filter((chapter) => selectedChapterIds.value.has(chapter.id));
});

const selectedWords = computed(() =>
    effectiveChapters.value.reduce((sum, chapter) => sum + chapter.words, 0),
);

const scopeSummaryText = computed(() =>
    `${text("dialog.chapters", {count: effectiveChapters.value.length})} · ${text("dialog.words", {count: selectedWords.value})}`,
);

const selectedPickerStatText = computed(() =>
    text("dialog.selectedStat", {
        selected: selectedChapterIds.value.size,
        total: allChapters.value.length,
    }),
);

const hasBookTitle = computed(() => props.book !== null && props.book.title.trim() !== "");
const bookTitle = computed(() => (hasBookTitle.value ? props.book!.title.trim() : text("dialog.titleFallback")));
const shortBookBadgeTitle = computed(() => {
    const raw = bookTitle.value;
    return raw.length > 4 ? `${raw.slice(0, 3)}…` : raw;
});
const isLongCoverTitle = computed(() => bookTitle.value.length > 5);

const displayAuthor = computed(() => author.value.trim() || text("dialog.specimenAnonymous"));

const dialogTitle = computed(() =>
    hasBookTitle.value
        ? text("dialog.title", {title: bookTitle.value})
        : text("dialog.titleFallback"),
);

const specimen = computed(() =>
    deriveExportSpecimen({
        book: props.book,
        volumes: props.volumes,
        effectiveChapters: effectiveChapters.value,
        selectedWords: selectedWords.value,
        format: activeFormat.value,
        visibleOptions: visibleOptions.value,
        optionValues: activeOptionValues.value,
        locale: port.locale.value,
        localize: localized,
        text,
    }),
);

const colophonFileName = computed(() => localCompleted.value?.fileName ?? specimen.value.predictedFileName);
const colophonSizeLabel = computed(() => {
    if (localCompleted.value !== null) return localCompleted.value.sizeText;
    if (effectiveChapters.value.length === 0) return specimen.value.estimatedSizeText;
    return text("dialog.estimatedSize", {size: specimen.value.estimatedSizeText});
});

const previewTocChapters = computed(() => effectiveChapters.value.slice(0, 3));

const scopeOptions = computed<ChoiceGroupOption[]>(() => [
    {value: "all", label: text("dialog.scopeAll"), testId: "export-scope-all"},
    {value: "selected", label: text("dialog.scopeSelected"), testId: "export-scope-selected"},
    {
        value: "current",
        label: text("dialog.scopeCurrent"),
        disabled: currentChapter.value === null,
        ...(currentChapter.value === null ? {title: `${text("dialog.scopeCurrent")}（${text("dialog.scopeCurrentUnavailable")}）`} : {}),
        testId: "export-scope-current",
    },
]);

const disabledReason = computed(() => {
    if (props.phase !== "ready") return "";
    if (allChapters.value.length === 0) return text("dialog.statusEmptyBook");
    if (activeFormat.value === null) return text("dialog.statusNoFormat");
    if (effectiveChapters.value.length === 0) return text("dialog.statusSelectOne");
    return "";
});

const canExport = computed(() =>
    props.phase === "ready"
    && !props.busy
    && activeFormat.value !== null
    && effectiveChapters.value.length > 0,
);

const busyText = computed(() => {
    if (!props.busy) return "";
    if (props.progressBytes !== null && props.progressBytes > 0) {
        return text("dialog.exportingProgress", {size: formatExportBytes(props.progressBytes)});
    }
    return text("dialog.exportingNamed", {fileName: specimen.value.predictedFileName});
});

const footerStatus = computed<{readonly tone: "idle" | "neutral" | "success" | "warning" | "danger"; readonly message: string}>(() => {
    if (localStatus.value !== "") return {tone: "danger", message: localStatus.value};
    if (busyText.value !== "") return {tone: "neutral", message: busyText.value};
    if (localCompleted.value !== null) {
        return {
            tone: "success",
            message: text("dialog.completed", {
                fileName: localCompleted.value.fileName,
                size: localCompleted.value.sizeText,
            }),
        };
    }
    if (disabledReason.value !== "") return {tone: "warning", message: disabledReason.value};
    return {tone: "idle", message: ""};
});

function choiceSegmentsOf(option: ExportFormatOption): ChoiceGroupOption[] | null {
    if (option.kind !== "choice") return null;
    const segments = twoChoiceSegments(option, localized);
    if (segments === null) return null;
    return segments.map((item) => ({
        value: item.value,
        label: item.label,
        title: item.title,
    }));
}

function clearFeedback(): void {
    localStatus.value = "";
    localCompleted.value = null;
}

const lastSyncedBookId = ref<string | null>(null);
const lastSyncedOpenSeq = ref(0);
const lastRememberedAuthor = ref("");

function syncSelectionFromProps(): void {
    const preferred = props.formats.find((item) => item.id === props.initialFormatId)?.id ?? props.formats[0]?.id ?? "";
    selectedFormatId.value = preferred;
    const validCurrent = props.currentChapterId !== null && allChapters.value.some((chapter) => chapter.id === props.currentChapterId);
    scope.value = props.initialScope === "current" && validCurrent ? "current" : (props.initialScope === "selected" ? "selected" : "all");
    selectedChapterIds.value = new Set(allChapters.value.map((chapter) => chapter.id));
    formatOptionDrafts.value = {};
    lastSyncedBookId.value = props.book?.id ?? null;
    lastSyncedOpenSeq.value = props.openSeq;
}

watch([() => props.open, () => props.openSeq], ([isOpen, nextSeq], prev) => {
    if (!isOpen) {
        lastSyncedBookId.value = null;
        return;
    }
    const wasOpen = prev?.[0] === true;
    const prevSeq = prev?.[1] ?? 0;
    if (!wasOpen || nextSeq !== prevSeq) {
        author.value = props.initialAuthor;
        lastRememberedAuthor.value = props.initialAuthor.trim();
        clearFeedback();
        syncSelectionFromProps();
    }
}, {immediate: true});

watch([() => props.phase, () => props.book?.id, () => props.formats, () => props.volumes], ([nextPhase, nextBookId], prev) => {
    if (!props.open || nextPhase !== "ready") return;
    const prevPhase = prev?.[0];
    const bookChanged = nextBookId !== undefined && nextBookId !== null && lastSyncedBookId.value !== null && nextBookId !== lastSyncedBookId.value;
    // 从 loading 进入 ready（含对话框已开着再次 openFor 切换目标作品/章节）或作品 id 切换时，完整复位新作品的勾选集与初始范围。
    if (prevPhase === "loading" || bookChanged || props.openSeq !== lastSyncedOpenSeq.value) {
        syncSelectionFromProps();
        return;
    }
    if (!props.formats.some((item) => item.id === selectedFormatId.value)) {
        selectedFormatId.value = props.formats.find((item) => item.id === props.initialFormatId)?.id ?? props.formats[0]?.id ?? "";
    }
    if (selectedChapterIds.value.size === 0 && allChapters.value.length > 0) {
        selectedChapterIds.value = new Set(allChapters.value.map((chapter) => chapter.id));
    }
    const validCurrent = props.currentChapterId !== null && allChapters.value.some((chapter) => chapter.id === props.currentChapterId);
    if (scope.value === "current" && !validCurrent) {
        scope.value = "all";
    } else if (props.initialScope === "current" && validCurrent && selectedChapterIds.value.size === allChapters.value.length) {
        scope.value = "current";
    }
    lastSyncedBookId.value = nextBookId ?? null;
}, {immediate: true});

watch(() => props.status, (next) => {
    localStatus.value = next;
}, {immediate: true});

watch(() => props.completed, (next) => {
    localCompleted.value = next;
}, {immediate: true});

function chooseFormat(id: string): void {
    if (props.busy || selectedFormatId.value === id) return;
    selectedFormatId.value = id;
    clearFeedback();
    emit("change-preferences", {formatId: id});
}

function onFormatTrayKeydown(event: KeyboardEvent): void {
    if (props.busy || props.formats.length <= 1) return;
    const currentIndex = Math.max(
        0,
        props.formats.findIndex((item) => item.id === activeFormat.value?.id),
    );
    let nextIndex = -1;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") {
        nextIndex = (currentIndex + 1) % props.formats.length;
    } else if (event.key === "ArrowLeft" || event.key === "ArrowUp") {
        nextIndex = (currentIndex - 1 + props.formats.length) % props.formats.length;
    } else if (event.key === "Home") {
        nextIndex = 0;
    } else if (event.key === "End") {
        nextIndex = props.formats.length - 1;
    }
    if (nextIndex < 0) return;
    event.preventDefault();
    const target = props.formats[nextIndex];
    if (target === undefined) return;
    chooseFormat(target.id);
    void nextTick(() => {
        formatTrayRef.value
            ?.querySelector<HTMLButtonElement>(`[data-export-format="${CSS.escape(target.id)}"]`)
            ?.focus();
    });
}

function onScopeChange(next: unknown): void {
    if (props.busy) return;
    if (next === "all" || next === "selected" || (next === "current" && currentChapter.value !== null)) {
        scope.value = next;
        clearFeedback();
    }
}

function onAuthorUpdate(next: string): void {
    author.value = next;
    clearFeedback();
}

function onAuthorBlur(): void {
    const trimmed = author.value.trim();
    if (trimmed === lastRememberedAuthor.value) return;
    lastRememberedAuthor.value = trimmed;
    emit("change-preferences", {author: trimmed});
}

function setOption(key: string, value: string | boolean): void {
    const format = activeFormat.value;
    if (format === null || props.busy) return;
    const current = formatOptionDrafts.value[format.id] ?? defaultExportOptions(format.options);
    formatOptionDrafts.value = {
        ...formatOptionDrafts.value,
        [format.id]: {...current, [key]: value},
    };
    clearFeedback();
}

function selectAllChapters(): void {
    if (props.busy) return;
    selectedChapterIds.value = new Set(allChapters.value.map((chapter) => chapter.id));
    clearFeedback();
}

function invertChapterSelection(): void {
    if (props.busy) return;
    const next = new Set<string>();
    for (const chapter of allChapters.value) {
        if (!selectedChapterIds.value.has(chapter.id)) next.add(chapter.id);
    }
    selectedChapterIds.value = next;
    clearFeedback();
}

function toggleChapter(chapterId: string, checked: boolean): void {
    if (props.busy) return;
    const next = new Set(selectedChapterIds.value);
    if (checked) next.add(chapterId);
    else next.delete(chapterId);
    selectedChapterIds.value = next;
    clearFeedback();
}

function volumeSelectedCount(volume: ExportVolumeOutline): number {
    let count = 0;
    for (const chapter of volume.chapters) {
        if (selectedChapterIds.value.has(chapter.id)) count += 1;
    }
    return count;
}

function isVolumeAllSelected(volume: ExportVolumeOutline): boolean {
    return volume.chapters.length > 0 && volumeSelectedCount(volume) === volume.chapters.length;
}

function isVolumeIndeterminate(volume: ExportVolumeOutline): boolean {
    const count = volumeSelectedCount(volume);
    return count > 0 && count < volume.chapters.length;
}

function toggleVolume(volume: ExportVolumeOutline, checked: boolean): void {
    if (props.busy) return;
    const next = new Set(selectedChapterIds.value);
    const shouldSelectAll = checked || !isVolumeAllSelected(volume);
    // 半选态点击时统一补齐整卷勾选；只有整卷已全选时点击才整卷取消。
    const target = isVolumeAllSelected(volume) ? false : shouldSelectAll;
    for (const chapter of volume.chapters) {
        if (target) next.add(chapter.id);
        else next.delete(chapter.id);
    }
    selectedChapterIds.value = next;
    clearFeedback();
}

function volumeWords(volume: ExportVolumeOutline): number {
    return volume.chapters.reduce((sum, chapter) => sum + chapter.words, 0);
}

function volumeHeading(volume: ExportVolumeOutline): string {
    return volume.title ?? text("dialog.ungroupedVolume");
}

function onSubmit(): void {
    const format = activeFormat.value;
    if (!canExport.value || format === null) return;
    clearFeedback();
    emit("submit", {
        formatId: format.id,
        format,
        chapterIds: effectiveChapters.value.map((chapter) => chapter.id),
        author: author.value.trim(),
        options: activeOptionValues.value,
    });
}

function onCancelClick(): void {
    if (!props.busy) emit("cancel");
}

function onUpdateOpen(nextOpen: boolean): void {
    if (!nextOpen && !props.busy) emit("cancel");
}
</script>

<template>
    <!-- 挡页面：例外，导出作品是一次性打包下载动作，选范围与格式时不对照底稿编辑 -->
    <ModalDialog
        :open="open"
        size="lg"
        :title="dialogTitle"
        :show-header="false"
        :show-footer="false"
        :width="DIALOG_WIDTH"
        :height="DIALOG_HEIGHT"
        :max-height="DIALOG_MAX_HEIGHT"
        initial-focus="[data-export-confirm]"
        :busy="busy"
        :dirty="false"
        flush
        body-class="export-dialog__body"
        data-export-dialog
        @update:open="onUpdateOpen"
    >
        <span :id="disabledReasonId" class="sr-only">{{ disabledReason }}</span>
        <span v-if="currentChapter === null" :id="currentUnavailableId" class="sr-only">{{ text('dialog.scopeCurrentUnavailable') }}</span>

        <Transition name="export-phase" mode="out-in">
            <div v-if="phase === 'loading'" key="loading" class="export-dialog__state" role="status" aria-busy="true" data-export-loading>
                <span class="i-lucide-loader-2 export-dialog__spinner animate-spin" aria-hidden="true"></span>
                <span>{{ text('dialog.loading') }}</span>
            </div>

            <div v-else-if="phase === 'error'" key="error" class="export-dialog__state" role="alert" data-export-error>
                <span class="i-lucide-circle-alert export-dialog__error-icon" aria-hidden="true"></span>
                <p class="export-dialog__error-text">{{ error }}</p>
                <div class="export-dialog__state-actions">
                    <Button variant="secondary" size="sm" data-export-cancel @click="onCancelClick">{{ text('dialog.cancel') }}</Button>
                    <Button variant="primary" size="sm" data-export-retry @click="emit('retry')">{{ text('dialog.retry') }}</Button>
                </div>
            </div>

            <div v-else key="ready" class="export-dialog__shell" data-export-ready>
                <!-- 左栏 · 成书试样台（窄屏 <= 680px 自动折叠为顶部成书缩略横幅，保持单一 DOM 输入框） -->
                <aside class="export-dialog__stage">
                    <div class="export-dialog__stage-head">
                        <div
                            class="export-dialog__mini-book"
                            :data-plain="!specimen.showClothCover"
                            aria-hidden="true"
                        >
                            <span class="export-dialog__mini-book-title">{{ shortBookBadgeTitle }}</span>
                            <small class="export-dialog__mini-book-ext">.{{ specimen.outputExtension }}</small>
                        </div>

                        <div class="export-dialog__head-copy">
                            <h2 class="export-dialog__heading">
                                <template v-if="hasBookTitle">
                                    <span>{{ text('dialog.headingPrefix') }}</span>
                                    <span class="export-dialog__heading-book">{{ text('dialog.bookQuoteOpen') }}{{ bookTitle }}{{ text('dialog.bookQuoteClose') }}</span>
                                </template>
                                <template v-else>{{ text('dialog.titleFallback') }}</template>
                            </h2>
                            <div class="export-dialog__mobile-meta">
                                {{ colophonFileName }} · {{ scopeSummaryText }}
                            </div>
                        </div>
                    </div>

                    <!-- 实体成书与实文内页活体预览台 -->
                    <div class="export-dialog__specimen" :data-done="localCompleted !== null" data-export-specimen>
                        <!-- 1. EPUB 精装成书实体 + 露边微排内页 + 扉页夹层 + 书口分卷签 -->
                        <div
                            v-if="specimen.kind === 'epub'"
                            class="export-book"
                            :data-cover="specimen.showClothCover"
                            :data-indent="specimen.hasProseIndent"
                            :data-title-page="specimen.showTitlePage"
                            :data-volume-pages="specimen.showVolumeTabs"
                            data-export-specimen-kind="epub"
                        >
                            <div class="export-book__vol-tabs" aria-hidden="true">
                                <span
                                    v-for="(tabLabel, idx) in (specimen.volumeTabLabels.length > 0 ? specimen.volumeTabLabels : ['一'])"
                                    :key="idx"
                                    class="export-book__vol-tab"
                                >
                                    {{ tabLabel }}
                                </span>
                            </div>

                            <div class="export-book__inner-sheet" aria-hidden="true">
                                <div class="export-book__running-head">{{ specimen.leadChapterTitle }}</div>
                                <div class="export-book__prose">
                                    <p>{{ text('dialog.specimenProse1') }}</p>
                                    <p>{{ text('dialog.specimenProse2') }}</p>
                                    <p>{{ text('dialog.specimenProse3') }}</p>
                                </div>
                            </div>

                            <div class="export-book__title-leaf" aria-hidden="true"></div>

                            <div class="export-book__cover">
                                <div class="export-book__motif" aria-hidden="true">
                                    <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.35">
                                        <path d="M12 3v4M12 17v4M3 12h4M17 12h4" />
                                        <circle cx="12" cy="12" r="2.2" />
                                    </svg>
                                    <span class="export-book__motif-tag">EPUB</span>
                                </div>

                                <div class="export-book__cover-body">
                                    <div
                                        class="export-book__cover-title"
                                        :class="{'export-book__cover-title--compact': isLongCoverTitle}"
                                    >
                                        {{ bookTitle }}
                                    </div>
                                    <div class="export-book__cover-rule"></div>
                                    <div class="export-book__cover-author">{{ displayAuthor }}</div>
                                </div>

                                <div class="export-book__cover-colophon">{{ scopeSummaryText }}</div>
                            </div>
                        </div>

                        <!-- 2. Markdown / TXT / 第三方扩展格式 活体稿笺与分章叠页 -->
                        <div
                            v-else
                            class="export-folio"
                            :data-bundle="specimen.isArchiveBundle ? 'zip' : 'single'"
                            :data-export-specimen-kind="specimen.outputExtension"
                        >
                            <div class="export-folio__back export-folio__back--2" aria-hidden="true"></div>
                            <div class="export-folio__back export-folio__back--1" aria-hidden="true"></div>

                            <div class="export-folio__sheet" aria-hidden="true">
                                <div class="export-folio__head">
                                    <span class="export-folio__name">{{ specimen.folioSheetName }}</span>
                                    <span class="export-folio__pill">{{ specimen.folioBadge }}</span>
                                </div>

                                <div v-if="specimen.showYamlHeader" class="export-folio__yaml">
                                    <span>---</span>
                                    <span>title: {{ bookTitle }}</span>
                                    <span>author: {{ displayAuthor }}</span>
                                    <span>chapters: {{ effectiveChapters.length }}</span>
                                    <span>---</span>
                                </div>

                                <div v-if="specimen.showTocPreview" class="export-folio__toc">
                                    <template v-if="previewTocChapters.length > 0">
                                        <span v-for="chapter in previewTocChapters" :key="chapter.id">- {{ chapter.title }}</span>
                                    </template>
                                    <span v-else>- {{ text('dialog.specimenNoChapters') }}</span>
                                </div>

                                <div
                                    class="export-folio__body"
                                    :class="{'export-folio__body--mono': specimen.isMonospaceBody}"
                                    :data-indent="specimen.hasProseIndent"
                                >
                                    <template v-if="activeFormat?.extension === 'md'">
                                        <h4># {{ bookTitle }}</h4>
                                        <p class="export-folio__subhead">## {{ specimen.leadChapterTitle }}</p>
                                        <p>{{ text('dialog.specimenProse1') }}</p>
                                    </template>
                                    <template v-else-if="specimen.showTxtHeadings">
                                        <h4 v-if="specimen.leadVolumeTitle !== null">{{ specimen.leadVolumeTitle }}</h4>
                                        <h4>{{ specimen.leadChapterTitle }}</h4>
                                        <p>{{ text('dialog.specimenProse1') }}</p>
                                        <p>{{ text('dialog.specimenProse2') }}</p>
                                    </template>
                                    <template v-else>
                                        <h4>{{ text('dialog.bookQuoteOpen') }}{{ bookTitle }}{{ text('dialog.bookQuoteClose') }} · {{ displayAuthor }}</h4>
                                        <p class="export-folio__subhead">{{ specimen.leadChapterTitle }}</p>
                                        <p>{{ text('dialog.specimenProse1') }}</p>
                                        <p>{{ text('dialog.specimenProse2') }}</p>
                                    </template>
                                </div>
                            </div>
                        </div>
                    </div>

                    <div class="export-dialog__author-field">
                        <label class="export-dialog__field-label" :for="`${uid}-author`">{{ text('dialog.authorLabel') }}</label>
                        <Input
                            :id="`${uid}-author`"
                            :model-value="author"
                            size="md"
                            :maxlength="EXPORT_AUTHOR_MAX_LENGTH"
                            :placeholder="text('dialog.authorPlaceholder')"
                            :disabled="busy"
                            class="export-dialog__author-input"
                            data-export-author
                            @update:model-value="onAuthorUpdate"
                            @blur="onAuthorBlur"
                        />
                    </div>

                    <div class="export-dialog__colophon" data-export-colophon>
                        <div class="export-dialog__colophon-file">
                            <span class="export-dialog__colophon-name" :title="colophonFileName">{{ colophonFileName }}</span>
                            <span class="export-dialog__colophon-size">{{ colophonSizeLabel }}</span>
                        </div>
                        <div v-if="specimen.traitsText !== ''" class="export-dialog__colophon-traits" :title="specimen.traitsText">
                            {{ specimen.traitsText }}
                        </div>
                    </div>
                </aside>

                <div class="export-dialog__divider-v" aria-hidden="true"></div>

                <!-- 右栏 · 装配控制区（3 列无底槽格式纸片 + 导出范围 + 动态选项 + 右栏专属底部动作条） -->
                <section class="export-dialog__controls">
                    <div class="export-dialog__scroll nb-ui-scrollbar-thin">
                        <!-- 1. 动态导出格式（export.formats 开放贡献点） -->
                        <div class="export-dialog__section">
                            <div class="export-dialog__section-head">
                                <span :id="formatGroupLabelId" class="export-dialog__field-label">{{ text('dialog.formatsLabel') }}</span>
                                <span v-if="activeFormatSummary !== ''" class="export-dialog__section-meta" :title="activeFormatSummary">
                                    {{ activeFormatSummary }}
                                </span>
                            </div>

                            <div v-if="formats.length === 0" class="export-dialog__empty-inline" data-export-no-formats>
                                {{ text('dialog.noFormats') }}
                            </div>

                            <div
                                v-else
                                ref="formatTrayRef"
                                class="export-dialog__format-grid"
                                role="radiogroup"
                                :aria-labelledby="formatGroupLabelId"
                                data-export-formats
                                @keydown="onFormatTrayKeydown"
                            >
                                <button
                                    v-for="tile in formatTiles"
                                    :key="tile.format.id"
                                    type="button"
                                    role="radio"
                                    class="export-dialog__format-tile nb-ui-focus-ring-offset"
                                    :class="activeFormat?.id === tile.format.id ? 'nb-ui-plate-lift' : 'nb-ui-choice-idle'"
                                    :aria-checked="activeFormat?.id === tile.format.id"
                                    :tabindex="activeFormat?.id === tile.format.id ? 0 : -1"
                                    :disabled="busy"
                                    :title="tile.summary !== '' ? `${localized(tile.format.title)} — ${tile.summary}` : localized(tile.format.title)"
                                    :data-export-format="tile.format.id"
                                    @click="chooseFormat(tile.format.id)"
                                >
                                    <span class="export-dialog__format-top">
                                        <span :class="[tile.format.icon ?? 'i-lucide-file-output', 'export-dialog__format-icon']" aria-hidden="true"></span>
                                        <span class="export-dialog__format-name">{{ tile.display.name }}</span>
                                    </span>
                                    <span class="export-dialog__format-sub">{{ tile.display.sub }}</span>
                                </button>
                            </div>
                        </div>

                        <!-- 2. 导出范围与选定章节树 -->
                        <div class="export-dialog__section">
                            <div class="export-dialog__section-head">
                                <span :id="scopeGroupLabelId" class="export-dialog__field-label">{{ text('dialog.scopeLabel') }}</span>
                                <span class="export-dialog__section-meta export-dialog__tabular" data-export-summary>{{ scopeSummaryText }}</span>
                            </div>

                            <div v-if="allChapters.length === 0" class="export-dialog__empty-book" data-export-empty-book>
                                {{ text('dialog.emptyBook') }}
                            </div>

                            <template v-else>
                                <ChoiceGroup
                                    :model-value="scope"
                                    :options="scopeOptions"
                                    size="md"
                                    full-width
                                    :disabled="busy"
                                    :aria-label="text('dialog.scopeLabel')"
                                    :describedby="currentChapter === null ? currentUnavailableId : undefined"
                                    data-export-scope
                                    @update:model-value="onScopeChange"
                                />

                                <div v-if="scope === 'current' && currentChapter !== null" class="export-dialog__current-bar" data-export-current-chapter>
                                    <span class="export-dialog__current-prefix">{{ text('dialog.currentChapterPrefix') }}</span>
                                    <span class="export-dialog__current-title">{{ currentChapter.title }}</span>
                                    <span class="export-dialog__tree-meta">{{ text('dialog.words', {count: currentChapter.words}) }}</span>
                                </div>

                                <div v-else-if="scope === 'selected'" class="export-dialog__picker" data-export-chapter-picker>
                                    <div class="export-dialog__picker-bar">
                                        <div class="export-dialog__picker-actions">
                                            <button
                                                type="button"
                                                class="export-dialog__text-btn"
                                                :disabled="busy"
                                                data-export-select-all
                                                @click="selectAllChapters"
                                            >
                                                {{ text('dialog.selectAll') }}
                                            </button>
                                            <button
                                                type="button"
                                                class="export-dialog__text-btn"
                                                :disabled="busy"
                                                data-export-invert
                                                @click="invertChapterSelection"
                                            >
                                                {{ text('dialog.invertSelection') }}
                                            </button>
                                        </div>
                                        <span class="export-dialog__picker-stat export-dialog__tabular">{{ selectedPickerStatText }}</span>
                                    </div>

                                    <div class="export-dialog__tree nb-ui-scrollbar-thin">
                                        <div v-for="volume in volumes" :key="volume.key" class="export-dialog__volume" :data-export-volume="volume.key">
                                            <div v-if="hasNamedVolumes" class="export-dialog__tree-row export-dialog__tree-row--vol">
                                                <Checkbox
                                                    size="sm"
                                                    :model-value="isVolumeAllSelected(volume)"
                                                    :indeterminate="isVolumeIndeterminate(volume)"
                                                    :label="volumeHeading(volume)"
                                                    :disabled="busy"
                                                    class="export-dialog__checkbox"
                                                    :data-export-volume-check="volume.key"
                                                    @update:model-value="toggleVolume(volume, $event)"
                                                />
                                                <span class="export-dialog__tree-meta">
                                                    {{ text('dialog.chapters', {count: volume.chapters.length}) }} · {{ text('dialog.words', {count: volumeWords(volume)}) }}
                                                </span>
                                            </div>

                                            <div
                                                v-for="chapter in volume.chapters"
                                                :key="chapter.id"
                                                class="export-dialog__tree-row"
                                                :class="{'export-dialog__tree-row--indented': hasNamedVolumes}"
                                                :data-export-chapter="chapter.id"
                                            >
                                                <Checkbox
                                                    size="sm"
                                                    :model-value="selectedChapterIds.has(chapter.id)"
                                                    :label="chapter.title"
                                                    :disabled="busy"
                                                    class="export-dialog__checkbox"
                                                    :data-export-chapter-check="chapter.id"
                                                    @update:model-value="toggleChapter(chapter.id, $event)"
                                                />
                                                <span v-if="!chapter.hasFile && chapter.words === 0" class="export-dialog__empty-tag">
                                                    {{ text('dialog.emptyChapterTag') }}
                                                </span>
                                                <span class="export-dialog__tree-meta">{{ text('dialog.words', {count: chapter.words}) }}</span>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </template>
                        </div>

                        <!-- 3. 当前格式的声明式动态选项 -->
                        <div v-if="activeFormat !== null && visibleOptions.length > 0" class="export-dialog__options-section" data-export-options>
                            <div class="export-dialog__section-head">
                                <span class="export-dialog__field-label">{{ optionsSectionTitle }}</span>
                            </div>

                            <div class="export-dialog__options-list">
                                <template v-for="option in visibleOptions" :key="`${activeFormat.id}:${option.key}`">
                                    <Switch
                                        v-if="option.kind === 'boolean'"
                                        size="md"
                                        label-position="start"
                                        class="export-dialog__switch-row"
                                        :label="localized(option.title)"
                                        :description="option.requires === 'cover' && !hasCover ? text('dialog.optionRequiresCover') : ''"
                                        :model-value="Boolean(activeOptionValues[option.key])"
                                        :disabled="busy || (option.requires === 'cover' && !hasCover)"
                                        :data-export-option="option.key"
                                        @update:model-value="(val: boolean) => setOption(option.key, val)"
                                    />

                                    <div
                                        v-else-if="option.kind === 'choice' && choiceSegmentsOf(option) !== null"
                                        class="export-dialog__option-row export-dialog__option-row--choice"
                                        :data-export-option="option.key"
                                    >
                                        <span class="export-dialog__option-label">{{ localized(option.title) }}</span>
                                        <ChoiceGroup
                                            size="sm"
                                            full-width
                                            class="export-dialog__choice-group"
                                            item-class="px-2"
                                            :aria-label="localized(option.title)"
                                            :model-value="String(activeOptionValues[option.key] ?? option.default)"
                                            :options="choiceSegmentsOf(option)!"
                                            :disabled="busy"
                                            @update:model-value="(val) => setOption(option.key, String(val))"
                                        />
                                    </div>

                                    <div
                                        v-else-if="option.kind === 'choice'"
                                        class="export-dialog__option-row export-dialog__option-row--choice"
                                        :data-export-option="option.key"
                                    >
                                        <label class="export-dialog__option-label" :for="`${uid}-opt-${option.key}`">
                                            {{ localized(option.title) }}
                                        </label>
                                        <div class="export-dialog__choice-select">
                                            <Select
                                                :id="`${uid}-opt-${option.key}`"
                                                size="sm"
                                                :model-value="String(activeOptionValues[option.key] ?? option.default)"
                                                :options="option.choices.map((choice) => ({value: choice.value, label: localized(choice.title)}))"
                                                :disabled="busy"
                                                @update:model-value="(val: string) => setOption(option.key, val)"
                                            />
                                        </div>
                                    </div>

                                    <div
                                        v-else
                                        class="export-dialog__option-row export-dialog__option-row--choice"
                                        :data-export-option="option.key"
                                    >
                                        <label class="export-dialog__option-label" :for="`${uid}-opt-${option.key}`">
                                            {{ localized(option.title) }}
                                        </label>
                                        <div class="export-dialog__choice-select">
                                            <Input
                                                :id="`${uid}-opt-${option.key}`"
                                                size="sm"
                                                :model-value="String(activeOptionValues[option.key] ?? option.default)"
                                                :placeholder="option.placeholder === undefined ? '' : localized(option.placeholder)"
                                                :maxlength="option.maxLength"
                                                :disabled="busy"
                                                @update:model-value="(val: string) => setOption(option.key, val)"
                                            />
                                        </div>
                                    </div>
                                </template>
                            </div>
                        </div>
                    </div>

                    <!-- 右栏专属底部状态与动作栏（横线不横穿左栏，状态槽预先挂载确保读屏播报且不夺焦点） -->
                    <footer class="export-dialog__footer">
                        <div
                            class="export-dialog__status-slot"
                            role="status"
                            aria-live="polite"
                            :data-visible="footerStatus.tone !== 'idle'"
                            :data-tone="footerStatus.tone"
                            data-export-status-note
                        >
                            <span
                                v-if="footerStatus.tone === 'success'"
                                class="i-lucide-check export-dialog__status-icon"
                                aria-hidden="true"
                            ></span>
                            <span
                                v-else-if="footerStatus.tone === 'warning' || footerStatus.tone === 'danger'"
                                class="i-lucide-circle-alert export-dialog__status-icon"
                                aria-hidden="true"
                            ></span>
                            <span
                                class="export-dialog__status-text export-dialog__tabular"
                                :title="footerStatus.message || undefined"
                            >
                                {{ footerStatus.message }}
                            </span>
                        </div>

                        <div class="export-dialog__footer-actions">
                            <Button
                                variant="secondary"
                                :disabled="busy"
                                class="export-dialog__action-btn export-dialog__cancel-btn"
                                data-export-cancel
                                @click="onCancelClick"
                            >
                                {{ text('dialog.cancel') }}
                            </Button>
                            <Button
                                variant="primary"
                                icon-class="i-lucide-download"
                                :loading="busy"
                                :disabled="!canExport"
                                :aria-describedby="disabledReason !== '' ? disabledReasonId : undefined"
                                class="export-dialog__action-btn"
                                data-export-confirm
                                @click="onSubmit"
                            >
                                {{ text('dialog.confirm') }}
                            </Button>
                        </div>
                    </footer>
                </section>
            </div>
        </Transition>
    </ModalDialog>
</template>

<style scoped>
.export-phase-enter-active,
.export-phase-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.export-phase-enter-from,
.export-phase-leave-to {
    opacity: 0;
}

.export-dialog__tabular {
    font-variant-numeric: tabular-nums;
}

/* 加载与失败态铺满固定成书台高度，切换至就绪态时零高度跳动 */
.export-dialog__state {
    display: flex;
    flex: 1;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-3);
    min-height: 0;
    padding: var(--space-6);
    color: var(--text-secondary);
    font-size: var(--text-sm);
    text-align: center;
}

.export-dialog__state-actions {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    margin-top: var(--space-1);
}

.export-dialog__spinner {
    width: 20px;
    height: 20px;
    color: var(--text-muted);
}

.export-dialog__error-icon {
    width: 22px;
    height: 22px;
    color: var(--status-danger);
}

.export-dialog__error-text {
    max-width: 34em;
    margin: 0;
    color: var(--text-main);
    line-height: var(--leading-ui);
    user-select: text;
}

/* =========================================================================
 * 成书台双栏壳（全部颜色派生自 nb-ui 语义令牌，遵循层级轴“往上更亮”）
 * ========================================================================= */
.export-dialog__shell {
    /* 窗内控件统一大一档圆角。不取 `--radius-control-lg`：macOS 主题把它设成胶囊，多行章节盒会变成椭圆。 */
    --radius-control: var(--radius-button-lg);
    --radius-button-md: var(--radius-button-lg);
    --export-cover-top: color-mix(in srgb, var(--accent-main) 88%, var(--text-main));
    --export-cover-bottom: color-mix(in srgb, var(--accent-main) 70%, var(--text-main));
    --export-cover-ink: var(--text-inverse);
    --export-cover-ink-muted: color-mix(in srgb, var(--text-inverse) 74%, transparent);
    --export-cover-rule: color-mix(in srgb, var(--text-inverse) 28%, transparent);
    --export-specimen-paper: var(--bg-panel);
    --export-specimen-back: color-mix(in srgb, var(--bg-panel) 32%, var(--bg-subtle));
    --export-specimen-shadow:
        0 1px 2px color-mix(in srgb, var(--shadow-color) 13%, transparent),
        0 10px 24px -6px color-mix(in srgb, var(--shadow-color) 22%, transparent),
        0 2px 6px color-mix(in srgb, var(--shadow-color) 9%, transparent);

    display: grid;
    flex: 1 1 auto;
    grid-template-columns: 262px 1px minmax(0, 1fr);
    grid-template-rows: minmax(0, 1fr);
    min-height: 0;
    user-select: none;
}

:root[data-nb-appearance="dark"] .export-dialog__shell {
    --export-cover-top: color-mix(in srgb, var(--accent-main) 46%, var(--bg-panel));
    --export-cover-bottom: color-mix(in srgb, var(--accent-main) 32%, var(--bg-main));
    --export-cover-ink: var(--text-main);
    --export-cover-ink-muted: color-mix(in srgb, var(--text-main) 72%, transparent);
    --export-cover-rule: color-mix(in srgb, var(--text-main) 26%, transparent);
    --export-specimen-paper: color-mix(in srgb, var(--bg-panel) 72%, var(--bg-input));
    --export-specimen-back: var(--bg-subtle);
    --export-specimen-shadow:
        0 1px 2px color-mix(in srgb, var(--shadow-color) 46%, transparent),
        0 14px 30px -6px color-mix(in srgb, var(--shadow-color) 60%, transparent),
        0 0 0 0.5px color-mix(in srgb, var(--text-main) 12%, transparent);
}

/* 中轴竖向发丝分割线：上下各内缩 22px，不触边、不与任何横线交成“工”字 */
.export-dialog__divider-v {
    width: var(--border-w);
    margin-block: 22px;
    background-color: var(--divider);
    pointer-events: none;
}

/* =========================================================================
 * 左栏 · 成书试样台 + 作者署名 + 产物铭牌
 * ========================================================================= */
.export-dialog__stage {
    display: flex;
    flex-direction: column;
    min-width: 0;
    padding: 24px 22px 22px 24px;
}

.export-dialog__stage-head {
    display: flex;
    align-items: center;
    min-width: 0;
}

.export-dialog__mini-book,
.export-dialog__mobile-meta {
    display: none;
}

.export-dialog__head-copy {
    flex: 1;
    min-width: 0;
}

.export-dialog__heading {
    display: flex;
    align-items: baseline;
    margin: 0;
    color: var(--text-main);
    font-size: calc(var(--text-sm) + 1px);
    font-weight: var(--weight-strong);
    line-height: 22px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.export-dialog__heading-book {
    overflow: hidden;
    font-family: var(--font-display);
    font-weight: var(--weight-strong);
    letter-spacing: 0.01em;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.export-dialog__specimen {
    position: relative;
    display: flex;
    flex: 1;
    align-items: center;
    justify-content: center;
    min-height: 196px;
    padding: 14px 0 12px;
}

/* ---- 1. EPUB 精装封面 + 露边正文内页 + 扉页夹层 + 书口分卷签 ---- */
.export-book {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 204px;
    height: 162px;
}

.export-book__inner-sheet {
    position: absolute;
    top: 9px;
    left: 112px;
    display: flex;
    flex-direction: column;
    gap: 5px;
    width: 82px;
    height: 142px;
    padding: 12px 9px 10px 14px;
    overflow: hidden;
    border-top: var(--border-w) solid color-mix(in srgb, var(--text-main) 13%, transparent);
    border-right: var(--border-w) solid color-mix(in srgb, var(--text-main) 13%, transparent);
    border-bottom: var(--border-w) solid color-mix(in srgb, var(--text-main) 13%, transparent);
    border-radius: 0 calc(var(--radius-inline) + 4px) calc(var(--radius-inline) + 4px) 0;
    background-color: var(--export-specimen-paper);
    box-shadow:
        2px 0 0 -1px var(--export-specimen-back),
        4px 4px 14px color-mix(in srgb, var(--shadow-color) 14%, transparent);
    transition: transform var(--motion-move) var(--ease-layout);
}

.export-book__running-head {
    flex-shrink: 0;
    padding-bottom: 3px;
    overflow: hidden;
    border-bottom: 0.5px solid var(--divider);
    color: var(--text-muted);
    font-family: var(--font-display);
    font-size: calc(var(--text-2xs) - 4px);
    line-height: 1.35;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.export-book__prose {
    display: flex;
    flex-direction: column;
    gap: 4px;
    color: var(--text-secondary);
    font-family: var(--font-display);
    font-size: calc(var(--text-2xs) - 4.5px);
    line-height: 1.65;
}

.export-book__prose p {
    margin: 0;
    text-indent: 0;
    transition: text-indent var(--motion-base) var(--ease-layout);
}

.export-book[data-indent="true"] .export-book__prose p {
    text-indent: 2em;
}

.export-book__title-leaf {
    position: absolute;
    top: 6px;
    left: 108px;
    z-index: 1;
    width: 11px;
    height: 148px;
    border-top: var(--border-w) solid color-mix(in srgb, var(--text-main) 13%, transparent);
    border-right: var(--border-w) solid color-mix(in srgb, var(--text-main) 13%, transparent);
    border-bottom: var(--border-w) solid color-mix(in srgb, var(--text-main) 13%, transparent);
    border-radius: 0 var(--radius-tag) var(--radius-tag) 0;
    background-color: var(--export-specimen-back);
    box-shadow: 2px 2px 6px color-mix(in srgb, var(--shadow-color) 11%, transparent);
    opacity: 1;
    transform: translateX(0);
    transition:
        transform var(--motion-move) var(--ease-layout),
        opacity var(--motion-base) var(--ease-layout);
}

.export-book[data-title-page="false"] .export-book__title-leaf {
    opacity: 0;
    transform: translateX(-8px);
}

.export-book__vol-tabs {
    position: absolute;
    top: 26px;
    right: -2px;
    z-index: 1;
    display: flex;
    flex-direction: column;
    gap: 6px;
    opacity: 1;
    transform: translateX(0);
    transition:
        transform var(--motion-move) var(--ease-layout),
        opacity var(--motion-base) var(--ease-layout);
}

.export-book[data-volume-pages="false"] .export-book__vol-tabs {
    opacity: 0;
    transform: translateX(-8px);
}

.export-book__vol-tab {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 15px;
    height: 19px;
    border-top: var(--border-w) solid color-mix(in srgb, var(--text-main) 14%, transparent);
    border-right: var(--border-w) solid color-mix(in srgb, var(--text-main) 14%, transparent);
    border-bottom: var(--border-w) solid color-mix(in srgb, var(--text-main) 14%, transparent);
    border-radius: 0 calc(var(--radius-inline) + 1px) calc(var(--radius-inline) + 1px) 0;
    background-color: var(--export-specimen-paper);
    box-shadow: 1px 1px 3px color-mix(in srgb, var(--shadow-color) 10%, transparent);
    color: var(--accent-text);
    font-family: var(--font-display);
    font-size: calc(var(--text-2xs) - 3.5px);
}

.export-book__cover {
    position: absolute;
    top: 3px;
    left: 2px;
    z-index: 2;
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    width: 112px;
    height: 154px;
    padding: 16px 14px 14px 19px;
    overflow: hidden;
    border: var(--border-w) solid transparent;
    border-radius: var(--radius-inline) calc(var(--radius-button-sm) - 1px) calc(var(--radius-button-sm) - 1px) var(--radius-inline);
    background-image: linear-gradient(155deg, var(--export-cover-top), var(--export-cover-bottom));
    box-shadow: var(--export-specimen-shadow);
    color: var(--export-cover-ink);
    transition:
        background-color var(--motion-move) var(--ease-layout),
        border-color var(--motion-base) var(--ease-layout),
        color var(--motion-base) var(--ease-layout),
        box-shadow var(--motion-move) var(--ease-layout);
}

/* 物理装帧书脊压槽光影（非边框装饰条） */
.export-book__cover::before {
    content: "";
    position: absolute;
    inset: 0 auto 0 0;
    width: 10px;
    background-image: linear-gradient(
        90deg,
        color-mix(in srgb, white 14%, transparent) 0%,
        color-mix(in srgb, black 16%, transparent) 46%,
        color-mix(in srgb, white 10%, transparent) 76%,
        transparent 100%
    );
    pointer-events: none;
}

.export-book[data-cover="false"] .export-book__cover {
    border-color: color-mix(in srgb, var(--text-main) 14%, transparent);
    background-color: var(--export-specimen-paper);
    background-image: none;
    color: var(--text-main);
}

.export-book[data-cover="false"] .export-book__cover::before {
    background-image: linear-gradient(
        90deg,
        color-mix(in srgb, var(--text-main) 5%, transparent) 0%,
        color-mix(in srgb, var(--text-main) 10%, transparent) 55%,
        transparent 100%
    );
}

.export-book__motif {
    display: flex;
    align-items: center;
    justify-content: space-between;
    opacity: 0.82;
    transition: opacity var(--motion-base) var(--ease-layout);
}

.export-book[data-cover="false"] .export-book__motif {
    opacity: 0.34;
}

.export-book__motif-tag {
    font-family: var(--font-mono);
    font-size: calc(var(--text-2xs) - 4px);
    letter-spacing: 0.06em;
}

.export-book__cover-body {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 7px;
    margin-block: auto;
    text-align: center;
}

.export-book__cover-title {
    display: -webkit-box;
    padding-left: 0.22em;
    overflow: hidden;
    font-family: var(--font-display);
    font-size: calc(var(--text-lg) + 2px);
    font-weight: var(--weight-strong);
    letter-spacing: 0.22em;
    line-height: 1.25;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
}

.export-book__cover-title--compact {
    padding-left: 0.06em;
    font-size: var(--text-xs);
    letter-spacing: 0.06em;
    line-height: 1.35;
}

.export-book__cover-rule {
    width: 24px;
    height: 1px;
    background-color: var(--export-cover-rule);
}

.export-book[data-cover="false"] .export-book__cover-rule {
    background-color: var(--border-strong);
}

/* 封面署名使用楷体强调（--font-emphasis），严禁中文斜体 */
.export-book__cover-author {
    max-width: 100%;
    overflow: hidden;
    color: var(--export-cover-ink-muted);
    font-family: var(--font-emphasis, var(--font-display));
    font-size: calc(var(--text-2xs) - 1.5px);
    letter-spacing: 0.08em;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.export-book[data-cover="false"] .export-book__cover-author {
    color: var(--text-secondary);
}

.export-book__cover-colophon {
    color: var(--export-cover-ink-muted);
    font-family: var(--font-mono);
    font-size: calc(var(--text-2xs) - 3.5px);
    font-variant-numeric: tabular-nums;
    letter-spacing: 0.02em;
    text-align: center;
    opacity: 0.86;
}

.export-book[data-cover="false"] .export-book__cover-colophon {
    color: var(--text-muted);
}

/* ---- 2. Markdown / TXT / 扩展插件 稿笺与分章叠页试样 ---- */
.export-folio {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 184px;
    height: 202px;
}

.export-folio__back {
    position: absolute;
    inset: 6px 8px 6px 8px;
    border: var(--border-w) solid color-mix(in srgb, var(--text-main) 12%, transparent);
    border-radius: var(--radius-button-sm);
    background-color: var(--export-specimen-back);
    opacity: 0;
    transform: translate(0, 0);
    transition:
        transform var(--motion-move) var(--ease-layout),
        opacity var(--motion-base) var(--ease-layout);
}

.export-folio__back--2 {
    inset: 12px 2px 0 14px;
}

.export-folio[data-bundle="zip"] .export-folio__back--1 {
    opacity: 1;
    transform: translate(7px, -6px);
}

.export-folio[data-bundle="zip"] .export-folio__back--2 {
    opacity: 0.72;
    transform: translate(13px, -11px);
}

.export-folio__sheet {
    position: relative;
    z-index: 2;
    display: flex;
    flex-direction: column;
    gap: 6px;
    width: 172px;
    height: 198px;
    padding: 12px 13px;
    overflow: hidden;
    border: var(--border-w) solid color-mix(in srgb, var(--text-main) 13%, transparent);
    border-radius: var(--radius-button-sm);
    background-color: var(--export-specimen-paper);
    box-shadow: var(--export-specimen-shadow);
    transition: transform var(--motion-move) var(--ease-layout);
}

.export-folio[data-bundle="zip"] .export-folio__sheet {
    transform: translate(-5px, 4px);
}

.export-folio__head {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    padding-bottom: 5px;
    border-bottom: var(--border-w) solid var(--divider);
    color: var(--text-muted);
    font-family: var(--font-mono);
    font-size: calc(var(--text-2xs) - 2px);
}

.export-folio__name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.export-folio__pill {
    flex-shrink: 0;
    padding: 1px 6px;
    border-radius: calc(var(--radius-inline) + 1px);
    background-color: var(--accent-bg);
    color: var(--accent-text);
    font-size: calc(var(--text-2xs) - 3px);
    font-weight: var(--weight-medium);
}

.export-folio__yaml {
    display: flex;
    flex-shrink: 0;
    flex-direction: column;
    padding: 4px 7px;
    border-radius: calc(var(--radius-tag) + 1px);
    background-color: color-mix(in srgb, var(--text-main) 5%, transparent);
    color: var(--text-muted);
    font-family: var(--font-mono);
    font-size: calc(var(--text-2xs) - 3.5px);
    line-height: 1.42;
}

.export-folio__yaml span,
.export-folio__toc span {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.export-folio__toc {
    display: flex;
    flex-shrink: 0;
    flex-direction: column;
    gap: 2px;
    padding-bottom: 4px;
    border-bottom: 0.5px dashed var(--divider);
    color: var(--accent-text);
    font-size: calc(var(--text-2xs) - 3px);
    line-height: 1.35;
}

.export-folio__body {
    display: flex;
    flex-direction: column;
    gap: 3px;
    overflow: hidden;
    color: var(--text-secondary);
    font-family: var(--font-display);
    font-size: calc(var(--text-2xs) - 3px);
    line-height: 1.62;
}

.export-folio__body--mono {
    font-family: var(--font-mono);
    font-size: calc(var(--text-2xs) - 3.5px);
    line-height: 1.56;
}

.export-folio__body h4 {
    flex-shrink: 0;
    margin: 0;
    overflow: hidden;
    color: var(--text-main);
    font-size: calc(var(--text-2xs) - 2px);
    font-weight: var(--weight-strong);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.export-folio__body p {
    margin: 0;
}

.export-folio__subhead {
    flex-shrink: 0;
    overflow: hidden;
    color: var(--text-main);
    text-indent: 0 !important;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.export-folio__body[data-indent="true"] p:not(.export-folio__subhead) {
    text-indent: 2em;
}

/* ---- 左栏作者署名与底部成书铭牌 ---- */
.export-dialog__author-field {
    display: flex;
    flex-direction: column;
    gap: 5px;
}

.export-dialog__field-label {
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    line-height: 18px;
}

.export-dialog__colophon {
    display: flex;
    flex-direction: column;
    gap: 3px;
    margin-top: 14px;
    padding-top: 12px;
    border-top: var(--border-w) solid var(--divider);
}

.export-dialog__colophon-file {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-2);
    font-size: calc(var(--text-xs) + 0.5px);
    line-height: 18px;
}

.export-dialog__colophon-name {
    min-width: 0;
    overflow: hidden;
    color: var(--text-main);
    font-weight: var(--weight-medium);
    text-overflow: ellipsis;
    white-space: nowrap;
    user-select: text;
}

.export-dialog__colophon-size {
    flex-shrink: 0;
    color: var(--text-muted);
    font-size: calc(var(--text-2xs) + 0.5px);
    font-variant-numeric: tabular-nums;
}

.export-dialog__colophon-traits {
    overflow: hidden;
    color: var(--text-muted);
    font-size: calc(var(--text-2xs) + 0.5px);
    line-height: 17px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* =========================================================================
 * 右栏 · 装配控制区与底部动作栏
 * ========================================================================= */
.export-dialog__controls {
    display: flex;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
    padding: 24px 24px 22px 24px;
}

.export-dialog__scroll {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: var(--space-6);
    min-height: 0;
    margin: -4px -8px 0 -8px;
    padding: 4px 8px;
    overflow-x: hidden;
    overflow-y: auto;
}

.export-dialog__section {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
}

.export-dialog__section-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    min-height: 18px;
}

.export-dialog__section-meta {
    min-width: 0;
    overflow: hidden;
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: 18px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* ---- 3 列等宽无底槽独立格式纸片（与下方 ChoiceGroup 材质、圆角与浮起层次统一） ---- */
.export-dialog__format-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: var(--space-3);
}

.export-dialog__format-tile {
    position: relative;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    justify-content: center;
    gap: 2px;
    min-width: 0;
    min-height: 54px;
    padding: 8px 10px;
    border-width: var(--border-w);
    border-style: solid;
    border-radius: var(--radius-button-md);
    text-align: left;
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout),
        transform var(--motion-fast) var(--ease-layout),
        opacity var(--motion-fast) var(--ease-layout),
        outline-color var(--motion-fast) var(--ease-layout);
}

.export-dialog__format-tile:active:not(:disabled) {
    transform: scale(0.985);
}

.export-dialog__format-tile:hover:not(:disabled):not([aria-checked="true"]) .export-dialog__format-name {
    color: var(--text-main);
}

.export-dialog__format-tile:hover:not(:disabled):not([aria-checked="true"]) .export-dialog__format-icon {
    color: var(--text-secondary);
}

.export-dialog__format-tile:disabled {
    cursor: not-allowed;
    opacity: 0.45;
}

.export-dialog__format-top {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    min-width: 0;
}

.export-dialog__format-icon {
    flex-shrink: 0;
    width: 15px;
    height: 15px;
    color: var(--text-muted);
    transition: color var(--motion-fast) var(--ease-layout);
}

.export-dialog__format-tile[aria-checked="true"] .export-dialog__format-icon {
    color: var(--accent-main);
}

.export-dialog__format-name {
    min-width: 0;
    overflow: hidden;
    color: var(--text-secondary);
    font-size: calc(var(--text-xs) + 1px);
    font-weight: var(--weight-medium);
    line-height: 18px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.export-dialog__format-tile[aria-checked="true"] .export-dialog__format-name {
    color: var(--text-main);
    font-weight: var(--weight-strong);
}

.export-dialog__format-sub {
    max-width: 100%;
    padding-left: 21px;
    overflow: hidden;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    line-height: 15px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* ---- 当前章节条与选定章节选择器 ---- */
.export-dialog__empty-inline,
.export-dialog__empty-book {
    padding: var(--space-2) 0;
    color: var(--text-secondary);
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
}

.export-dialog__current-bar {
    display: flex;
    align-items: baseline;
    gap: var(--space-3);
    padding: 7px 12px;
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-control);
    background-color: color-mix(in srgb, var(--text-main) 3%, transparent);
}

.export-dialog__current-prefix {
    flex-shrink: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.export-dialog__current-title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: calc(var(--text-xs) + 1px);
    font-weight: var(--weight-medium);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.export-dialog__picker {
    display: flex;
    flex-direction: column;
    overflow: hidden;
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-control);
    background-color: color-mix(in srgb, var(--text-main) 3%, transparent);
}

.export-dialog__picker-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    padding: 6px 10px;
    border-bottom: var(--border-w) solid var(--divider);
}

.export-dialog__picker-actions {
    display: inline-flex;
    align-items: center;
    gap: 4px;
}

.export-dialog__text-btn {
    height: 24px;
    padding: 0 8px;
    border: none;
    border-radius: calc(var(--radius-tag) + 2px);
    background: transparent;
    color: var(--accent-text);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.export-dialog__text-btn:hover:not(:disabled) {
    background-color: var(--accent-bg);
}

.export-dialog__text-btn:focus-visible {
    outline: 2px solid var(--focus-outline);
    outline-offset: 1px;
}

.export-dialog__text-btn:disabled {
    cursor: not-allowed;
    opacity: 0.45;
}

.export-dialog__picker-stat {
    color: var(--text-muted);
    font-size: calc(var(--text-2xs) + 0.5px);
}

.export-dialog__tree {
    display: flex;
    flex-direction: column;
    gap: 1px;
    max-height: 224px;
    padding: 4px;
    overflow-y: auto;
}

.export-dialog__volume {
    display: flex;
    flex-direction: column;
    gap: 1px;
}

.export-dialog__tree-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    min-height: 27px;
    padding: 1px 8px;
    border-radius: calc(var(--radius-button-sm) - 2px);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.export-dialog__tree-row:hover {
    background-color: var(--overlay-item-active);
}

.export-dialog__tree-row--vol {
    font-weight: var(--weight-medium);
}

.export-dialog__tree-row--indented {
    padding-left: 26px;
}

.export-dialog__checkbox {
    flex: 1;
    min-width: 0;
}

.export-dialog__empty-tag {
    flex-shrink: 0;
    padding: 1px 6px;
    border-radius: var(--radius-tag);
    background-color: color-mix(in srgb, var(--text-main) 7%, transparent);
    color: var(--text-muted);
    font-size: var(--text-2xs);
}

.export-dialog__tree-meta {
    flex-shrink: 0;
    color: var(--text-muted);
    font-size: calc(var(--text-2xs) + 0.5px);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

/* ---- 格式动态选项（零卡片墙，仅发丝分隔线，整行紧凑对齐） ---- */
.export-dialog__options-section {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding-top: 14px;
    border-top: var(--border-w) solid var(--divider);
}

.export-dialog__options-list {
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.export-dialog__switch-row {
    display: flex;
    width: auto;
    min-height: 36px;
    margin-inline: -6px;
    padding: 4px 6px;
    justify-content: space-between;
    border-radius: var(--radius-button-sm);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.export-dialog__switch-row:hover {
    background-color: color-mix(in srgb, var(--text-main) 4%, transparent);
}

.export-dialog__option-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    width: auto;
    min-height: 36px;
    margin-inline: -6px;
    padding: 4px 6px;
    border-radius: var(--radius-button-sm);
}

.export-dialog__option-label {
    flex: 1;
    min-width: 0;
    color: var(--text-main);
    font-size: calc(var(--text-sm) - 0.5px);
    line-height: 20px;
}

.export-dialog__choice-group {
    flex-shrink: 0;
    width: 262px;
}

.export-dialog__choice-select {
    flex-shrink: 0;
    width: 262px;
}

/* ---- 右栏底部动作条（仅在右栏内起止，状态槽常驻零跳动） ---- */
.export-dialog__footer {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    min-height: 49px;
    margin-top: 18px;
    padding-top: 14px;
    border-top: var(--border-w) solid var(--divider);
}

.export-dialog__status-slot {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 6px;
    min-width: 0;
    min-height: 22px;
    color: var(--text-muted);
    font-size: calc(var(--text-xs) + 0.5px);
    line-height: 18px;
    opacity: 0;
    transform: translateY(2px);
    transition:
        opacity var(--motion-base) var(--ease-layout),
        transform var(--motion-base) var(--ease-layout);
}

.export-dialog__status-slot[data-visible="true"] {
    opacity: 1;
    transform: translateY(0);
}

.export-dialog__status-slot[data-tone="success"] {
    color: var(--status-success);
}

.export-dialog__status-slot[data-tone="warning"] {
    color: var(--status-warning);
}

.export-dialog__status-slot[data-tone="danger"] {
    color: var(--status-danger);
}

.export-dialog__status-icon {
    flex-shrink: 0;
    width: 14px;
    height: 14px;
}

.export-dialog__status-text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    user-select: text;
}

.export-dialog__footer-actions {
    display: grid;
    flex-shrink: 0;
    grid-template-columns: repeat(2, minmax(88px, auto));
    gap: var(--space-4);
}

/* 取消键是纸色细边，与导出主按钮拉开主次。 */
.export-dialog__cancel-btn {
    border-color: color-mix(in srgb, var(--text-main) 14%, transparent);
    background-color: var(--bg-sidebar);
}

.export-dialog__cancel-btn:hover:not(:disabled) {
    border-color: color-mix(in srgb, var(--text-main) 24%, transparent);
    background-color: var(--bg-hover);
}

/* =========================================================================
 * 窄屏与 390×844 移动端适配（顶部紧凑成书条 + 单行署名 + 等宽底部双钮）
 * ========================================================================= */
@container (max-width: 680px) {
    .export-dialog__state {
        min-height: 320px;
    }

    .export-dialog__shell {
        grid-template-columns: minmax(0, 1fr);
        grid-template-rows: auto minmax(0, 1fr);
    }

    .export-dialog__divider-v,
    .export-dialog__specimen,
    .export-dialog__colophon {
        display: none;
    }

    .export-dialog__stage {
        gap: 10px;
        padding: 16px 16px 12px;
        border-bottom: var(--border-w) solid var(--divider);
    }

    .export-dialog__stage-head {
        gap: var(--space-3);
    }

    .export-dialog__mini-book {
        position: relative;
        display: flex;
        flex-shrink: 0;
        flex-direction: column;
        align-items: center;
        justify-content: center;
        width: 40px;
        height: 54px;
        padding: 4px 4px 4px 7px;
        overflow: hidden;
        border: var(--border-w) solid transparent;
        border-radius: calc(var(--radius-inline) - 1px) calc(var(--radius-tag) + 1px) calc(var(--radius-tag) + 1px) calc(var(--radius-inline) - 1px);
        background-image: linear-gradient(155deg, var(--export-cover-top), var(--export-cover-bottom));
        box-shadow: 0 4px 12px color-mix(in srgb, var(--shadow-color) 20%, transparent);
        color: var(--export-cover-ink);
    }

    .export-dialog__mini-book::before {
        content: "";
        position: absolute;
        inset: 0 auto 0 0;
        width: 5px;
        background-image: linear-gradient(
            90deg,
            color-mix(in srgb, white 14%, transparent),
            color-mix(in srgb, black 18%, transparent),
            transparent
        );
    }

    .export-dialog__mini-book[data-plain="true"] {
        border-color: var(--border-color);
        background-color: var(--export-specimen-paper);
        background-image: none;
        color: var(--text-main);
    }

    .export-dialog__mini-book-title {
        max-width: 100%;
        overflow: hidden;
        font-family: var(--font-display);
        font-size: calc(var(--text-2xs) - 1px);
        font-weight: var(--weight-strong);
        letter-spacing: 0.06em;
        line-height: 1.2;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .export-dialog__mini-book-ext {
        margin-top: 2px;
        font-family: var(--font-mono);
        font-size: calc(var(--text-2xs) - 4px);
        opacity: 0.76;
    }

    .export-dialog__mobile-meta {
        display: block;
        margin-top: 2px;
        overflow: hidden;
        color: var(--text-muted);
        font-size: var(--text-xs);
        font-variant-numeric: tabular-nums;
        text-overflow: ellipsis;
        white-space: nowrap;
    }

    .export-dialog__author-field {
        flex-direction: row;
        align-items: center;
        gap: 10px;
    }

    .export-dialog__author-field .export-dialog__field-label {
        flex-shrink: 0;
    }

    .export-dialog__author-input {
        flex: 1;
        min-width: 0;
        height: 32px;
    }

    .export-dialog__controls {
        padding: 14px 14px 16px;
    }

    .export-dialog__scroll {
        gap: 14px;
    }

    .export-dialog__format-tile {
        min-height: 48px;
        padding: 6px 7px;
    }

    .export-dialog__format-top {
        gap: 4px;
    }

    .export-dialog__format-icon {
        width: 13.5px;
        height: 13.5px;
    }

    .export-dialog__format-name {
        font-size: var(--text-xs);
    }

    .export-dialog__format-sub {
        padding-left: 0;
        font-size: calc(var(--text-2xs) - 0.5px);
    }

    .export-dialog__option-row--choice {
        flex-direction: column;
        align-items: stretch;
        gap: 6px;
    }

    .export-dialog__choice-group,
    .export-dialog__choice-select {
        width: 100%;
    }

    .export-dialog__footer {
        flex-direction: column;
        align-items: stretch;
        gap: var(--space-2);
        margin-top: 12px;
        padding-top: 12px;
    }

    .export-dialog__status-slot:not([data-visible="true"]) {
        display: none;
    }

    .export-dialog__footer-actions {
        grid-template-columns: 1fr 1fr;
        width: 100%;
    }

    .export-dialog__action-btn {
        width: 100%;
    }
}

@media (prefers-reduced-motion: reduce) {
    .export-dialog__format-tile:active:not(:disabled) {
        transform: none;
    }

    .export-phase-enter-active,
    .export-phase-leave-active,
    .export-book__inner-sheet,
    .export-book__prose p,
    .export-book__title-leaf,
    .export-book__vol-tabs,
    .export-book__cover,
    .export-book__motif,
    .export-folio__back,
    .export-folio__sheet,
    .export-dialog__format-tile,
    .export-dialog__format-icon,
    .export-dialog__text-btn,
    .export-dialog__tree-row,
    .export-dialog__switch-row,
    .export-dialog__status-slot {
        transition: none;
    }
}
</style>

<style>
.export-dialog__body {
    container-type: inline-size;
    display: flex;
    flex-direction: column;
    min-height: 0;
    padding: 0;
    overflow: hidden;
}
</style>
