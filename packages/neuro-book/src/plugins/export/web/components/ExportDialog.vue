<script setup lang="ts">
/**
 * 作品导出对话框（同名 .md）：100% 由 `export.formats` 已注册格式列表与声明式选项驱动，只收集范围与格式选项并发出事件。
 */
import {Button, Checkbox, Field, Input, ModalDialog, SegmentedControl, Select, Switch} from "@notnotype/nb-ui/components";
import type {SegmentedControlOption} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, ref, useId, watch} from "vue";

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

const DIALOG_WIDTH = 780;
const DIALOG_HEIGHT = "min(560px, calc(100cqh - 32px))";

const port = useText();
const text = useExportText();
const uid = useId();
const disabledReasonId = `${uid}-disabled-reason`;
const currentUnavailableId = `${uid}-current-unavailable`;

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

const dialogTitle = computed(() =>
    props.book !== null && props.book.title.trim() !== ""
        ? text("dialog.title", {title: props.book.title})
        : text("dialog.titleFallback"),
);

const scopeOptions = computed<SegmentedControlOption[]>(() => [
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
    return text("dialog.exporting");
});

function clearFeedback(): void {
    localStatus.value = "";
    localCompleted.value = null;
}

const lastSyncedBookId = ref<string | null>(null);
const lastSyncedOpenSeq = ref(0);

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
    emit("change-preferences", {author: author.value.trim()});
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
        :width="DIALOG_WIDTH"
        :height="DIALOG_HEIGHT"
        :max-height="DIALOG_HEIGHT"
        :busy="busy"
        :dirty="false"
        :status="localStatus"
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
                <Button variant="secondary" size="sm" data-export-retry @click="emit('retry')">{{ text('dialog.retry') }}</Button>
            </div>

            <div v-else key="ready" class="export-dialog__grid" data-export-ready>
                <aside class="export-dialog__rail" :aria-label="text('dialog.formatsLabel')">
                    <div class="export-dialog__section-head">
                        <span class="export-dialog__section-title">{{ text('dialog.formatsLabel') }}</span>
                    </div>

                    <div v-if="formats.length === 0" class="export-dialog__empty-inline" data-export-no-formats>
                        {{ text('dialog.noFormats') }}
                    </div>
                    <div v-else class="export-dialog__formats nb-ui-scrollbar-thin" role="radiogroup" :aria-label="text('dialog.formatsLabel')" data-export-formats>
                        <label
                            v-for="format in formats"
                            :key="format.id"
                            class="export-dialog__format"
                            :class="{'export-dialog__format--active': activeFormat?.id === format.id, 'export-dialog__format--disabled': busy}"
                            :data-export-format="format.id"
                        >
                            <input
                                type="radio"
                                class="export-dialog__radio"
                                name="nbook-export-format"
                                :value="format.id"
                                :checked="activeFormat?.id === format.id"
                                :disabled="busy"
                                @change="chooseFormat(format.id)"
                            >
                            <span :class="[format.icon ?? 'i-lucide-file-output', 'export-dialog__format-icon']" aria-hidden="true"></span>
                            <span class="export-dialog__format-body">
                                <span class="export-dialog__format-top">
                                    <span class="export-dialog__format-title">{{ localized(format.title) }}</span>
                                    <span class="export-dialog__format-ext">.{{ format.extension }}</span>
                                </span>
                                <span class="export-dialog__format-summary" :title="localized(format.summary)">{{ localized(format.summary) }}</span>
                            </span>
                            <span class="i-lucide-check export-dialog__format-check" aria-hidden="true"></span>
                        </label>
                    </div>

                    <div class="export-dialog__author">
                        <Field size="sm" :for="`${uid}-author`" :label="text('dialog.authorLabel')">
                            <Input
                                :id="`${uid}-author`"
                                :model-value="author"
                                size="sm"
                                :maxlength="EXPORT_AUTHOR_MAX_LENGTH"
                                :placeholder="text('dialog.authorPlaceholder')"
                                :disabled="busy"
                                data-export-author
                                @update:model-value="onAuthorUpdate"
                                @blur="onAuthorBlur"
                            />
                        </Field>
                    </div>
                </aside>

                <section class="export-dialog__main nb-ui-scrollbar-thin">
                    <div class="export-dialog__block">
                        <div class="export-dialog__section-head">
                            <span class="export-dialog__section-title">{{ text('dialog.scopeLabel') }}</span>
                            <span class="export-dialog__summary" data-export-summary>{{ scopeSummaryText }}</span>
                        </div>

                        <div v-if="allChapters.length === 0" class="export-dialog__empty-book" data-export-empty-book>
                            {{ text('dialog.emptyBook') }}
                        </div>

                        <template v-else>
                            <SegmentedControl
                                :model-value="scope"
                                :options="scopeOptions"
                                size="sm"
                                full-width
                                :disabled="busy"
                                :aria-label="text('dialog.scopeLabel')"
                                :describedby="currentChapter === null ? currentUnavailableId : undefined"
                                data-export-scope
                                @update:model-value="onScopeChange"
                            />

                            <div v-if="scope === 'current' && currentChapter !== null" class="export-dialog__current-box" data-export-current-chapter>
                                <span class="export-dialog__current-label">{{ text('dialog.currentChapterPrefix') }}</span>
                                <span class="export-dialog__current-title">{{ currentChapter.title }}</span>
                                <span class="export-dialog__row-meta">{{ text('dialog.words', {count: currentChapter.words}) }}</span>
                            </div>

                            <div v-else-if="scope === 'selected'" class="export-dialog__picker" data-export-chapter-picker>
                                <div class="export-dialog__picker-bar">
                                    <Button variant="ghost" size="xs" :disabled="busy" data-export-select-all @click="selectAllChapters">
                                        {{ text('dialog.selectAll') }}
                                    </Button>
                                    <Button variant="ghost" size="xs" :disabled="busy" data-export-invert @click="invertChapterSelection">
                                        {{ text('dialog.invertSelection') }}
                                    </Button>
                                </div>

                                <div class="export-dialog__tree">
                                    <div v-for="volume in volumes" :key="volume.key" class="export-dialog__volume" :data-export-volume="volume.key">
                                        <div v-if="hasNamedVolumes" class="export-dialog__volume-row">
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
                                            <span class="export-dialog__row-meta">
                                                {{ text('dialog.chapters', {count: volume.chapters.length}) }} · {{ text('dialog.words', {count: volumeWords(volume)}) }}
                                            </span>
                                        </div>

                                        <div class="export-dialog__chapters" :class="{'export-dialog__chapters--indented': hasNamedVolumes}">
                                            <div
                                                v-for="chapter in volume.chapters"
                                                :key="chapter.id"
                                                class="export-dialog__chapter-row"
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
                                                <span v-if="!chapter.hasFile && chapter.words === 0" class="export-dialog__empty-tag">{{ text('dialog.emptyChapterTag') }}</span>
                                                <span class="export-dialog__row-meta">{{ text('dialog.words', {count: chapter.words}) }}</span>
                                            </div>
                                        </div>
                                    </div>
                                </div>
                            </div>
                        </template>
                    </div>

                    <div v-if="activeFormat !== null && visibleOptions.length > 0" class="export-dialog__divider" aria-hidden="true"></div>

                    <div v-if="activeFormat !== null && visibleOptions.length > 0" class="export-dialog__block" data-export-options>
                        <div class="export-dialog__section-head">
                            <span class="export-dialog__section-title">{{ text('dialog.optionsLabel') }}</span>
                        </div>

                        <div class="export-dialog__options">
                            <template v-for="option in visibleOptions" :key="`${activeFormat.id}:${option.key}`">
                                <Switch
                                    v-if="option.kind === 'boolean'"
                                    size="sm"
                                    label-position="start"
                                    class="export-dialog__switch"
                                    :label="localized(option.title)"
                                    :description="option.requires === 'cover' && !hasCover ? text('dialog.optionRequiresCover') : ''"
                                    :model-value="Boolean(activeOptionValues[option.key])"
                                    :disabled="busy || (option.requires === 'cover' && !hasCover)"
                                    :data-export-option="option.key"
                                    @update:model-value="(val: boolean) => setOption(option.key, val)"
                                />

                                <Field v-else-if="option.kind === 'choice'" size="sm" :label="localized(option.title)">
                                    <Select
                                        size="sm"
                                        :model-value="String(activeOptionValues[option.key] ?? option.default)"
                                        :options="option.choices.map((choice) => ({value: choice.value, label: localized(choice.title)}))"
                                        :disabled="busy"
                                        :data-export-option="option.key"
                                        @update:model-value="(val: string) => setOption(option.key, val)"
                                    />
                                </Field>

                                <Field v-else size="sm" :label="localized(option.title)">
                                    <Input
                                        size="sm"
                                        :model-value="String(activeOptionValues[option.key] ?? option.default)"
                                        :placeholder="option.placeholder === undefined ? '' : localized(option.placeholder)"
                                        :maxlength="option.maxLength"
                                        :disabled="busy"
                                        :data-export-option="option.key"
                                        @update:model-value="(val: string) => setOption(option.key, val)"
                                    />
                                </Field>
                            </template>
                        </div>
                    </div>

                    <!-- 窄屏（≤ 420px）下 ModalDialog 不渲染页脚左侧的 #status 插槽，在此保留固定单行状态播报。 -->
                    <div class="export-dialog__narrow-status" role="status" aria-live="polite" data-export-narrow-status>
                        <template v-if="busyText !== ''">{{ busyText }}</template>
                        <template v-else-if="localCompleted !== null">
                            <span class="i-lucide-check export-dialog__status-ok" aria-hidden="true"></span>
                            <span>{{ text('dialog.completed', {fileName: localCompleted.fileName, size: localCompleted.sizeText}) }}</span>
                        </template>
                        <template v-else-if="disabledReason !== ''">{{ disabledReason }}</template>
                    </div>
                </section>
            </div>
        </Transition>

        <template #status>
            <span class="export-dialog__status" role="status" aria-live="polite" data-export-status-note>
                <template v-if="busyText !== ''">
                    <span>{{ busyText }}</span>
                </template>
                <template v-else-if="localCompleted !== null">
                    <span class="i-lucide-check export-dialog__status-ok" aria-hidden="true"></span>
                    <span>{{ text('dialog.completed', {fileName: localCompleted.fileName, size: localCompleted.sizeText}) }}</span>
                </template>
                <template v-else-if="disabledReason !== ''">
                    <span>{{ disabledReason }}</span>
                </template>
            </span>
        </template>

        <template #footer="{cancel, fillsRow}">
            <Button
                variant="secondary"
                :class="fillsRow ? 'flex-1' : ''"
                :disabled="busy"
                data-export-cancel
                @click="cancel"
            >
                {{ text('dialog.cancel') }}
            </Button>
            <Button
                variant="primary"
                icon-class="i-lucide-download"
                :class="fillsRow ? 'flex-1' : ''"
                :loading="busy"
                :disabled="!canExport"
                :aria-describedby="disabledReason !== '' ? disabledReasonId : undefined"
                data-export-confirm
                @click="onSubmit"
            >
                {{ text('dialog.confirm') }}
            </Button>
        </template>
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
    line-height: 1.5;
    user-select: text;
}

.export-dialog__grid {
    display: grid;
    flex: 1;
    grid-template-columns: 248px minmax(0, 1fr);
    min-height: 0;
    user-select: none;
}

/* 左栏与右栏靠一条两端内缩 16px 的竖向发丝线划分，不与标题或页脚横线相交成“工”字，也不叠嵌套描边卡片。 */
.export-dialog__rail {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    min-width: 0;
    min-height: 0;
    padding: var(--space-4) var(--space-5);
}

.export-dialog__rail::after {
    content: "";
    position: absolute;
    top: var(--space-4);
    right: 0;
    bottom: var(--space-4);
    width: var(--border-w);
    background: var(--divider);
    pointer-events: none;
}

.export-dialog__section-head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-3);
}

.export-dialog__section-title {
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
}

.export-dialog__summary {
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

.export-dialog__formats {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: var(--space-1);
    min-height: 0;
    margin-inline: calc(-1 * var(--space-2));
    padding-inline: var(--space-2);
    overflow-y: auto;
}

.export-dialog__format {
    position: relative;
    display: flex;
    align-items: flex-start;
    gap: var(--space-3);
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-control);
    color: var(--text-main);
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.export-dialog__format:hover {
    background-color: color-mix(in srgb, var(--text-main) 6%, transparent);
}

.export-dialog__format--active,
.export-dialog__format--active:hover {
    background-color: var(--overlay-item-active);
}

.export-dialog__format--disabled {
    cursor: default;
    opacity: 0.6;
}

.export-dialog__format:has(.export-dialog__radio:focus-visible) {
    box-shadow: var(--focus-ring);
}

.export-dialog__radio {
    position: absolute;
    opacity: 0;
    pointer-events: none;
}

.export-dialog__format-icon {
    flex: 0 0 auto;
    width: 16px;
    height: 16px;
    margin-top: 2px;
    color: var(--text-secondary);
}

.export-dialog__format--active .export-dialog__format-icon {
    color: var(--text-main);
}

.export-dialog__format-body {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
}

.export-dialog__format-top {
    display: flex;
    align-items: baseline;
    gap: var(--space-2);
    min-width: 0;
}

.export-dialog__format-title {
    flex: 0 1 auto;
    overflow: hidden;
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    line-height: 20px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.export-dialog__format--active .export-dialog__format-title {
    font-weight: var(--weight-strong);
}

.export-dialog__format-ext {
    flex: 0 0 auto;
    color: var(--text-muted);
    font-family: var(--font-mono);
    font-size: var(--text-2xs);
}

.export-dialog__format-summary {
    overflow: hidden;
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: 18px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.export-dialog__format-check {
    flex: 0 0 auto;
    width: 15px;
    height: 15px;
    margin-top: 3px;
    color: var(--accent-text);
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.export-dialog__format--active .export-dialog__format-check {
    opacity: 1;
}

.export-dialog__author {
    flex: 0 0 auto;
    padding-top: var(--space-3);
    border-top: var(--border-w) solid var(--divider);
}

.export-dialog__main {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
    min-width: 0;
    min-height: 0;
    padding: var(--space-4) var(--space-6);
    overflow-y: auto;
    scrollbar-gutter: stable;
}

.export-dialog__block {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
}

.export-dialog__divider {
    height: var(--border-w);
    background: var(--divider);
}

.export-dialog__empty-inline,
.export-dialog__empty-book {
    padding: var(--space-3) 0;
    color: var(--text-secondary);
    font-size: var(--text-sm);
    line-height: 1.5;
}

.export-dialog__current-box {
    display: flex;
    align-items: baseline;
    gap: var(--space-3);
    padding: var(--space-2) var(--space-3);
    border-radius: var(--radius-control);
    background-color: color-mix(in srgb, var(--text-main) 4.5%, transparent);
}

.export-dialog__current-label {
    flex: 0 0 auto;
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.export-dialog__current-title {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.export-dialog__picker {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
}

.export-dialog__picker-bar {
    display: flex;
    align-items: center;
    gap: var(--space-1);
}

.export-dialog__tree {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    max-height: 210px;
    padding-right: var(--space-1);
    overflow-y: auto;
    scrollbar-gutter: stable;
}

.export-dialog__volume {
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.export-dialog__volume-row,
.export-dialog__chapter-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    min-height: 28px;
    padding: 2px var(--space-2);
    border-radius: var(--radius-inline);
}

.export-dialog__volume-row {
    font-weight: var(--weight-medium);
}

.export-dialog__volume-row:hover,
.export-dialog__chapter-row:hover {
    background-color: color-mix(in srgb, var(--text-main) 5%, transparent);
}

.export-dialog__chapters {
    display: flex;
    flex-direction: column;
    gap: 1px;
}

.export-dialog__chapters--indented {
    padding-left: var(--space-5);
}

.export-dialog__checkbox {
    flex: 1;
    min-width: 0;
}

.export-dialog__empty-tag {
    flex: 0 0 auto;
    padding: 1px var(--space-2);
    border-radius: var(--radius-tag);
    background-color: color-mix(in srgb, var(--text-main) 7%, transparent);
    color: var(--text-muted);
    font-size: var(--text-2xs);
}

.export-dialog__row-meta {
    flex: 0 0 auto;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

.export-dialog__options {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
}

.export-dialog__switch {
    width: 100%;
    justify-content: space-between;
}

.export-dialog__status {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
    overflow: hidden;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    text-overflow: ellipsis;
    white-space: nowrap;
    user-select: text;
}

.export-dialog__status-ok {
    flex: 0 0 auto;
    width: 14px;
    height: 14px;
    color: var(--status-success);
}

.export-dialog__narrow-status {
    display: none;
}

@container (max-width: 640px) {
    .export-dialog__grid {
        display: flex;
        flex-direction: column;
        overflow-y: auto;
        scrollbar-gutter: stable;
    }

    .export-dialog__rail {
        flex: 0 0 auto;
        gap: var(--space-2);
        padding: var(--space-3) var(--space-4);
        border-bottom: var(--border-w) solid var(--divider);
    }

    .export-dialog__rail::after {
        display: none;
    }

    .export-dialog__formats {
        flex: none;
        overflow-y: visible;
    }

    .export-dialog__format {
        align-items: center;
        padding: 6px var(--space-3);
    }

    .export-dialog__format-icon,
    .export-dialog__format-check {
        margin-top: 0;
    }

    .export-dialog__format-summary {
        display: none;
    }

    .export-dialog__author {
        padding-top: var(--space-2);
    }

    .export-dialog__main {
        flex: none;
        gap: var(--space-4);
        padding: var(--space-3) var(--space-4) var(--space-4);
        overflow-y: visible;
    }
}

@container (max-width: 420px) {
    .export-dialog__narrow-status {
        display: flex;
        align-items: center;
        gap: var(--space-2);
        min-height: 20px;
        margin-top: auto;
        color: var(--text-secondary);
        font-size: var(--text-xs);
        user-select: text;
    }
}

@media (prefers-reduced-motion: reduce) {
    .export-dialog__format,
    .export-dialog__format-check,
    .export-phase-enter-active,
    .export-phase-leave-active {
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
    overflow: clip;
}
</style>
