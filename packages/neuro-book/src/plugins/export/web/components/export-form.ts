/**
 * 选格式、范围、章节、署名与版式的表单（docs/specs/export/export.md 输出 8）：导出对话框与书籍信息窗口的“导出作品”用同一份，两处只是画法
 * 不同。数据来自控制器（`export-model.ts`），这里只留没交出去的选择。
 */
import type {ChoiceGroupOption} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, nextTick, ref, useId, watch} from "vue";

import {textOf} from "nbook/shared/localized-text";
import type {LocalizedText} from "nbook/shared/localized-text";

import {defaultExportOptions, isOptionVisible} from "../../shared/contracts";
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

/** 控制器此刻的状态，两处界面的属性都是它。 */
export interface ExportFormProps {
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
}

export interface ExportFormEmit {
    (event: "submit", payload: ExportSubmitPayload): void;
    (event: "change-preferences", patch: {readonly formatId?: string; readonly author?: string}): void;
}

/** 属性带了缺省值以后的样子。 */
type FormState = Readonly<Required<ExportFormProps>>;

export function useExportForm(props: FormState, emit: ExportFormEmit) {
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
            title: localized(format.title),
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

    return {
        uid, disabledReasonId, currentUnavailableId, formatGroupLabelId, scopeGroupLabelId, formatTrayRef, scope, author, selectedChapterIds,
        localCompleted, localized, allChapters, currentChapter, hasNamedVolumes, hasCover, activeFormat, activeFormatDisplay, formatTiles,
        activeFormatSummary, optionsSectionTitle, activeOptionValues, visibleOptions, effectiveChapters, scopeSummaryText, selectedPickerStatText,
        hasBookTitle, bookTitle, shortBookBadgeTitle, isLongCoverTitle, displayAuthor, dialogTitle, specimen, colophonFileName, colophonSizeLabel,
        previewTocChapters, scopeOptions, disabledReason, canExport, footerStatus, choiceSegmentsOf, chooseFormat, onFormatTrayKeydown,
        onScopeChange, onAuthorUpdate, onAuthorBlur, setOption, selectAllChapters, invertChapterSelection, toggleChapter, isVolumeAllSelected,
        isVolumeIndeterminate, toggleVolume, volumeWords, volumeHeading, onSubmit,
    };
}
