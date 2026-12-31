<script setup lang="ts">
/**
 * 书籍信息窗口的“导出作品”（同名 .md）：格式、范围、署名与版式排成几组，操作画进窗口底部的操作栏。选择的规则与导出对话框同一份
 * （`export-form.ts`）。
 */
import {Button, Checkbox, ChoiceGroup, Input, Select, Switch} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import type {BookPageHost} from "nbook/plugins/projects/shared/contracts";
import BookGroup from "nbook/ui/book-dialog/BookGroup.vue";
import BookRow from "nbook/ui/book-dialog/BookRow.vue";

import {EXPORT_AUTHOR_MAX_LENGTH} from "../../shared/contracts";
import type {ExportSubmitPayload} from "../export-model";
import {useExportText} from "../text";
import {useExportForm} from "./export-form";
import type {ExportFormProps} from "./export-form";

defineOptions({name: "ExportBookPage"});

const props = withDefaults(defineProps<ExportFormProps & {host: BookPageHost}>(), {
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
    (event: "retry"): void;
    (event: "change-preferences", patch: {readonly formatId?: string; readonly author?: string}): void;
}>();

const text = useExportText();
const {
    uid, disabledReasonId, currentUnavailableId, formatTrayRef, scope, author, selectedChapterIds, localized, allChapters, currentChapter,
    hasNamedVolumes, hasCover, activeFormat, activeFormatDisplay, formatTiles, activeOptionValues, visibleOptions,
    effectiveChapters, selectedPickerStatText, specimen, scopeOptions, disabledReason, canExport, footerStatus, choiceSegmentsOf, chooseFormat,
    onFormatTrayKeydown, onScopeChange, onAuthorUpdate, onAuthorBlur, setOption, selectAllChapters, invertChapterSelection, toggleChapter,
    isVolumeAllSelected, isVolumeIndeterminate, toggleVolume, volumeWords, volumeHeading, onSubmit,
} = useExportForm(props, emit);

/** 小节名用格式的全名：“EPUB 电子书版式”。 */
const optionsTitle = computed(() => (activeFormat.value === null ? "" : text(activeFormat.value.extension === "epub" ? "bookPage.layoutOf" : "bookPage.optionsOf", {name: localized(activeFormat.value.title)})));

const foot = computed(() => props.host.foot.value);
const status = computed(() => {
    if (footerStatus.value.tone !== "idle") return footerStatus.value;
    return {tone: "idle" as const, message: text("bookPage.fileStat", {
        fileName: specimen.value.predictedFileName,
        chapters: text("dialog.chapters", {count: effectiveChapters.value.length}),
        words: text("dialog.words", {count: effectiveChapters.value.reduce((sum, chapter) => sum + chapter.words, 0)}),
    })};
});
</script>

<template>
    <div class="export-page" :data-export-page="phase">
        <p v-if="phase === 'loading'" class="export-page__state" role="status">{{ text('dialog.loading') }}</p>
        <p v-else-if="phase === 'error'" class="export-page__state" role="alert" data-export-error>
            {{ error }}
            <Button size="sm" variant="paper" data-export-retry @click="emit('retry')">{{ text('dialog.retry') }}</Button>
        </p>
        <template v-else>
            <BookGroup bare :title="text('dialog.formatsLabel')">
                <p v-if="formats.length === 0" class="export-page__state">{{ text('dialog.noFormats') }}</p>
                <div v-else ref="formatTrayRef" class="export-page__formats" role="radiogroup" :aria-label="text('dialog.formatsLabel')" @keydown="onFormatTrayKeydown">
                    <button
                        v-for="tile in formatTiles"
                        :key="tile.format.id"
                        type="button"
                        role="radio"
                        class="export-page__format nb-ui-focus-ring"
                        :aria-checked="activeFormat?.id === tile.format.id"
                        :tabindex="activeFormat?.id === tile.format.id ? 0 : -1"
                        :disabled="busy"
                        :data-export-format="tile.format.id"
                        @click="chooseFormat(tile.format.id)"
                    >
                        <span class="export-page__format-top"><b>{{ tile.title }}</b><code>.{{ tile.format.extension }}</code></span>
                        <span class="export-page__format-summary">{{ tile.summary }}</span>
                    </button>
                </div>
            </BookGroup>

            <BookGroup :title="text('bookPage.scopeAndAuthor')">
                <BookRow v-if="allChapters.length === 0" :description="text('dialog.emptyBook')" data-export-empty-book />
                <BookRow v-else :title="text('dialog.scopeLabel')" :description="scope === 'current' && currentChapter !== null ? currentChapter.title : ''">
                    <ChoiceGroup size="sm" :model-value="scope" :options="scopeOptions" :disabled="busy" :aria-label="text('dialog.scopeLabel')" :describedby="currentChapter === null ? currentUnavailableId : undefined" data-export-scope @update:model-value="onScopeChange" />
                </BookRow>
                <div v-if="scope === 'selected' && allChapters.length > 0" class="export-page__picker" data-export-chapter-picker>
                    <div class="export-page__picker-bar">
                        <span>{{ selectedPickerStatText }}</span>
                        <button type="button" class="export-page__link nb-ui-focus-ring" :disabled="busy" data-export-select-all @click="selectAllChapters">{{ text('dialog.selectAll') }}</button>
                        <button type="button" class="export-page__link nb-ui-focus-ring" :disabled="busy" data-export-invert @click="invertChapterSelection">{{ text('dialog.invertSelection') }}</button>
                    </div>
                    <template v-for="volume in volumes" :key="volume.key">
                        <div v-if="hasNamedVolumes" class="export-page__chapter export-page__chapter--volume">
                            <Checkbox size="sm" :model-value="isVolumeAllSelected(volume)" :indeterminate="isVolumeIndeterminate(volume)" :label="volumeHeading(volume)" :disabled="busy" :data-export-volume-check="volume.key" @update:model-value="toggleVolume(volume, $event)" />
                            <span class="export-page__words">{{ text('dialog.words', {count: volumeWords(volume)}) }}</span>
                        </div>
                        <div v-for="chapter in volume.chapters" :key="chapter.id" class="export-page__chapter" :class="{'export-page__chapter--in-volume': hasNamedVolumes}">
                            <Checkbox size="sm" :model-value="selectedChapterIds.has(chapter.id)" :label="chapter.title" :disabled="busy" :data-export-chapter-check="chapter.id" @update:model-value="toggleChapter(chapter.id, $event)" />
                            <span class="export-page__words">{{ chapter.words === 0 ? text('dialog.emptyChapterTag') : text('dialog.words', {count: chapter.words}) }}</span>
                        </div>
                    </template>
                </div>
                <BookRow :title="text('dialog.authorLabel')" :for="`${uid}-author`">
                    <Input :id="`${uid}-author`" class="export-page__author" :model-value="author" :maxlength="EXPORT_AUTHOR_MAX_LENGTH" :placeholder="text('dialog.authorPlaceholder')" :disabled="busy" data-export-author @update:model-value="onAuthorUpdate" @blur="onAuthorBlur" />
                </BookRow>
            </BookGroup>

            <BookGroup v-if="activeFormat !== null && visibleOptions.length > 0" :title="optionsTitle" data-export-options>
                <template v-for="option in visibleOptions" :key="`${activeFormat.id}:${option.key}`">
                    <BookRow v-if="option.kind === 'boolean'" :title="localized(option.title)" :description="option.requires === 'cover' && !hasCover ? text('dialog.optionRequiresCover') : ''" :data-export-option="option.key">
                        <Switch size="sm" :aria-label="localized(option.title)" :model-value="Boolean(activeOptionValues[option.key])" :disabled="busy || (option.requires === 'cover' && !hasCover)" @update:model-value="(value: boolean) => setOption(option.key, value)" />
                    </BookRow>
                    <BookRow v-else-if="option.kind === 'choice' && choiceSegmentsOf(option) !== null" :title="localized(option.title)" :data-export-option="option.key">
                        <ChoiceGroup size="sm" :aria-label="localized(option.title)" :model-value="String(activeOptionValues[option.key] ?? option.default)" :options="choiceSegmentsOf(option)!" :disabled="busy" @update:model-value="(value) => setOption(option.key, String(value))" />
                    </BookRow>
                    <BookRow v-else-if="option.kind === 'choice'" :title="localized(option.title)" :for="`${uid}-${option.key}`" :data-export-option="option.key">
                        <Select :id="`${uid}-${option.key}`" class="export-page__select" :model-value="String(activeOptionValues[option.key] ?? option.default)" :options="option.choices.map((choice) => ({value: choice.value, label: localized(choice.title)}))" :disabled="busy" @update:model-value="(value: string) => setOption(option.key, value)" />
                    </BookRow>
                    <BookRow v-else :title="localized(option.title)" :for="`${uid}-${option.key}`" :data-export-option="option.key">
                        <Input :id="`${uid}-${option.key}`" class="export-page__author" :model-value="String(activeOptionValues[option.key] ?? option.default)" :placeholder="option.placeholder === undefined ? '' : localized(option.placeholder)" :maxlength="option.maxLength" :disabled="busy" @update:model-value="(value: string) => setOption(option.key, value)" />
                    </BookRow>
                </template>
            </BookGroup>
        </template>
        <span :id="disabledReasonId" class="sr-only">{{ disabledReason }}</span>
        <span v-if="currentChapter === null" :id="currentUnavailableId" class="sr-only">{{ text('dialog.scopeCurrentUnavailable') }}</span>
        <Teleport v-if="foot !== null && phase === 'ready'" :to="foot">
            <span class="export-page__status" role="status" :data-tone="status.tone" :title="status.message" data-export-status-note>{{ status.message }}</span>
            <Button size="sm" variant="primary" :loading="busy" :disabled="!canExport" :aria-describedby="disabledReason === '' ? undefined : disabledReasonId" data-export-confirm @click="onSubmit">{{ busy ? text('bookPage.exporting') : text('bookPage.export', {name: activeFormatDisplay?.name ?? ''}) }}</Button>
        </Teleport>
    </div>
</template>

<style scoped>
.export-page__state {
    display: flex;
    align-items: center;
    gap: 10px;
    margin: 0;
    color: var(--text-secondary);
    font-size: 13px;
}

.export-page__formats {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(150px, 1fr));
    gap: 10px;
}

.export-page__format {
    display: block;
    padding: 13px 14px;
    border: 0;
    border-radius: 11px;
    background: var(--bg-panel);
    color: var(--text-main);
    font: inherit;
    text-align: left;
    box-shadow:
        0 0 0 1px color-mix(in srgb, var(--text-main) 7%, transparent),
        0 1px 2px color-mix(in srgb, var(--shadow-color) 4%, transparent);
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}

.export-page__format:hover {
    background: color-mix(in srgb, var(--bg-panel) 88%, var(--bg-hover));
}

.export-page__format[aria-checked="true"] {
    background: color-mix(in srgb, var(--accent-bg) 55%, var(--bg-panel));
    box-shadow:
        inset 0 0 0 1.5px var(--accent-main),
        0 1px 3px color-mix(in srgb, var(--shadow-color) 6%, transparent);
}

.export-page__format-top {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 6px;
    font-size: 13.5px;
}

.export-page__format-top b {
    font-weight: 600;
}

.export-page__format-top code {
    color: var(--text-muted);
    font: 11.5px var(--font-mono);
}

.export-page__format[aria-checked="true"] code {
    color: var(--accent-text);
}

.export-page__format-summary {
    display: block;
    margin-top: 4px;
    color: var(--text-muted);
    font-size: 12px;
    line-height: 1.45;
}

.export-page__picker {
    padding: 4px 16px 12px;
}

.export-page__picker-bar {
    display: flex;
    align-items: center;
    gap: 12px;
    padding-bottom: 6px;
    color: var(--text-muted);
    font-size: 12px;
}

.export-page__picker-bar > span {
    margin-inline-end: auto;
    font-variant-numeric: tabular-nums;
}

.export-page__link {
    padding: 0;
    border: 0;
    border-radius: 4px;
    background: none;
    color: var(--accent-text);
    font: inherit;
    cursor: pointer;
}

.export-page__link:hover:not(:disabled) {
    text-decoration: underline;
    text-underline-offset: 3px;
}

.export-page__chapter {
    display: flex;
    min-height: 30px;
    align-items: center;
    gap: 10px;
}

.export-page__chapter--in-volume {
    padding-inline-start: 22px;
}

.export-page__chapter > :first-child {
    min-width: 0;
    flex: 1;
}

.export-page__words {
    flex: none;
    color: var(--text-muted);
    font-size: 12px;
    font-variant-numeric: tabular-nums;
}

.export-page__author {
    width: 210px;
}

.export-page__select {
    width: 176px;
}

.export-page__status {
    min-width: 0;
    margin-inline-end: auto;
    overflow: hidden;
    color: var(--text-muted);
    font-size: 12.5px;
    font-variant-numeric: tabular-nums;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.export-page__status[data-tone="success"] {
    color: var(--status-success);
}

.export-page__status:is([data-tone="warning"], [data-tone="danger"]) {
    color: var(--status-danger);
}
</style>
