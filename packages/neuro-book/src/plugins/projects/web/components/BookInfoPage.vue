<script setup lang="ts">
/** 书籍信息窗口的第一页（同名 .md）：封面、书名、简介、主题色，下面是开书契约与几处设定的现状。 */
import {Button, Textarea} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, defineAsyncComponent, ref} from "vue";
import type {Component} from "vue";

import BookGroup from "nbook/ui/book-dialog/BookGroup.vue";
import BookRow from "nbook/ui/book-dialog/BookRow.vue";
import ColorSwatches from "nbook/ui/color/ColorSwatches.vue";

import {PROJECT_DESCRIPTION_MAX_LENGTH, PROJECT_TITLE_MAX_LENGTH} from "../../shared/contracts";
import type {BookPagePreviewHost} from "../../shared/book-pages";
import {FILES_PAGE} from "../book-info";
import type {BookInfo, BookPageEntry} from "../book-info";
import {BOOK_PALETTE, formatFiles} from "../shelf-format";
import {useProjectsText} from "../text";
import BookVolume from "./BookVolume.vue";

defineOptions({name: "BookInfoPage"});

const props = defineProps<{
    model: BookInfo;
    /** 封面图地址；没有为 null。 */
    cover: string | null;
}>();

const model = props.model;
const text = useProjectsText();
const port = useText();

const fileInput = ref<HTMLInputElement | null>(null);
function chooseCover(): void {
    fileInput.value?.click();
}
function onCoverFile(event: Event): void {
    const input = event.target as HTMLInputElement;
    const file = input.files?.[0];
    input.value = "";
    if (file !== undefined) void model.setCover(file);
}

const meta = computed(() => {
    const {stats, outline} = model.item.value ?? {};
    if (stats === undefined || stats.freshness === "none") return text("bookInfo.notCounted");
    // 有活页夹的按卷与章写；没有的只数得出文件。
    const chapters = outline === undefined ? formatFiles(stats.files, port) : text("bookInfo.chapters", {count: outline.chapters});
    const files = outline === undefined || outline.volumes === 0 ? chapters : text("bookInfo.volumes", {count: outline.volumes, chapters});
    return stats.words === 0 ? text("bookInfo.blank", {files}) : text("bookInfo.meta", {files, count: stats.words});
});

/** 模板的预设色或改过的旧色板给的颜色不在八色里：补在末尾，选中圈才有地方落。 */
const swatches = computed(() => {
    const color = model.color.value;
    return BOOK_PALETTE.some((swatch) => swatch === color.toLowerCase()) ? BOOK_PALETTE : [...BOOK_PALETTE, color];
});

const listed = computed(() => model.pages.value.filter((entry) => entry.declaration.listed === true).map((entry) => {
    const summary = entry.handle.implementation().summary?.() ?? null;
    return {id: entry.id, title: port.t(entry.declaration.title), line: summary?.line ?? "", accent: summary?.accent === true};
}));

/** 分区在这一页上的预览。组件按分区记着：目录重排时不重新加载。 */
const previewed = new Map<BookPageEntry, {readonly id: string; readonly component: Component; readonly host: BookPagePreviewHost}>();
const previews = computed(() => model.pages.value.flatMap((entry) => {
    const load = entry.handle.implementation().preview;
    if (load === undefined) return [];
    const known = previewed.get(entry) ?? {
        id: entry.id,
        component: defineAsyncComponent(load),
        host: {title: model.title, description: model.description, open: () => model.select(entry.id)},
    };
    previewed.set(entry, known);
    return [known];
}));

/** 目录很长时只留最后两级：认得出是哪一个就够，全文在“作品文件”里。 */
const FOLDER_TAIL = 2;
const folder = computed(() => {
    const path = model.item.value?.path ?? "";
    const parts = path.split(/[\\/]/u).filter((part) => part !== "");
    return parts.length <= FOLDER_TAIL + 1 ? path : `…/${parts.slice(-FOLDER_TAIL).join("/")}`;
});

function onTitleKey(event: KeyboardEvent): void {
    if (event.key !== "Enter" || event.isComposing) return;
    event.preventDefault();
    (event.target as HTMLElement).blur();
}
/** 书名是一行字：粘贴进来的换行换成空格。 */
function writeTitle(value: string): void {
    model.fields.title.value = value.replace(/\s*\n\s*/gu, " ");
}
</script>

<template>
    <div class="book-info-page">
        <div class="book-info-page__hero">
            <button type="button" class="book-info-page__cover nb-ui-focus-ring" :aria-label="text(cover === null ? 'bookInfo.uploadCover' : 'bookInfo.replaceCover')" :title="text('bookInfo.coverHint')" :disabled="model.busy.value" data-book-info-cover @click="chooseCover">
                <BookVolume :title="model.title.value" :color="model.color.value" :src="cover" />
                <span class="book-info-page__cover-hint" aria-hidden="true">{{ text(cover === null ? 'bookInfo.uploadCover' : 'bookInfo.replaceCover') }}</span>
            </button>
            <input ref="fileInput" type="file" accept="image/png,image/jpeg,image/webp" hidden data-book-info-cover-input @change="onCoverFile">
            <div class="book-info-page__identity">
                <div class="book-info-page__title">
                    <!-- 书名可以有几十个字：折行写全，不在字中间切断。 -->
                    <Textarea :model-value="model.fields.title.value" variant="inline" autosize :rows="1" :max-rows="3" line-height="1.28" :maxlength="PROJECT_TITLE_MAX_LENGTH" :aria-label="text('projectInfo.title')" :placeholder="model.title.value" data-book-info-title @update:model-value="writeTitle" @blur="model.commit('title')" @keydown="onTitleKey" />
                </div>
                <!-- 没存上的原因就写在这一行，下面的内容不跟着动。 -->
                <p class="book-info-page__meta" :data-problem="model.problem.value === '' ? undefined : ''" :role="model.problem.value === '' ? undefined : 'alert'" :title="model.problem.value || undefined" data-book-info-meta>{{ model.problem.value === '' ? meta : model.problem.value }}</p>
                <div class="book-info-page__description">
                    <Textarea :model-value="model.fields.description.value" variant="inline" autosize :rows="2" :min-rows="2" :max-rows="6" line-height="1.7" :maxlength="PROJECT_DESCRIPTION_MAX_LENGTH" :aria-label="text('projectInfo.description')" :placeholder="text('bookInfo.descriptionPlaceholder')" data-book-info-description @update:model-value="(value: string) => { model.fields.description.value = value; }" @blur="model.commit('description')" />
                </div>
                <div class="book-info-page__bar">
                    <span class="book-info-page__label">{{ text('projectInfo.color') }}</span>
                    <ColorSwatches :model-value="model.color.value" :colors="swatches" size="sm" ring="own" :label="text('projectInfo.color')" class="book-info-page__swatches" data-book-info-color @update:model-value="(value: string | null) => model.setColor(value)" />
                    <span class="book-info-page__cover-actions">
                        <Button size="sm" variant="paper" :disabled="model.busy.value" :title="text('bookInfo.coverHint')" data-book-info-cover-pick @click="chooseCover">{{ text(cover === null ? 'projectInfo.uploadCover' : 'projectInfo.replaceCover') }}</Button>
                        <Button v-if="cover !== null" size="sm" variant="ghost" :disabled="model.busy.value" data-book-info-cover-remove @click="model.removeCover()">{{ text('bookInfo.removeCover') }}</Button>
                    </span>
                </div>
            </div>
        </div>

        <div v-for="preview in previews" :key="preview.id" class="book-info-page__group" :data-book-info-preview="preview.id">
            <component :is="preview.component" :host="preview.host" />
        </div>

        <BookGroup class="book-info-page__group" :title="text('bookInfo.settingsAndFiles')">
            <BookRow v-for="row in listed" :key="row.id" link :title="row.title" :value="row.line" :accent="row.accent" :data-book-info-row="row.id" @open="model.select(row.id)" />
            <BookRow link :title="text('bookInfo.pages.files')" :value="folder" :data-book-info-row="FILES_PAGE" @open="model.select(FILES_PAGE)" />
        </BookGroup>
    </div>
</template>

<style scoped>
.book-info-page__hero {
    display: grid;
    grid-template-columns: 110px minmax(0, 1fr);
    gap: 22px;
    align-items: start;
    padding: 2px 2px 6px;
}

.book-info-page__cover {
    position: relative;
    display: block;
    width: 110px;
    padding: 0;
    border: 0;
    border-radius: 3px 7px 7px 3px;
    background: none;
    cursor: pointer;
}

.book-info-page__cover-hint {
    position: absolute;
    inset: auto 6px 8px;
    display: grid;
    height: 24px;
    place-items: center;
    border-radius: 6px;
    background: rgb(24 22 20 / 0.72);
    color: #fdfbf7;
    font-size: 11.5px;
    font-weight: var(--weight-medium);
    opacity: 0;
    backdrop-filter: blur(6px);
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.book-info-page__cover:is(:hover, :focus-visible) .book-info-page__cover-hint {
    opacity: 1;
}

.book-info-page__identity {
    display: flex;
    min-width: 0;
    flex-direction: column;
}

.book-info-page__title {
    margin: -3px 0 2px;
    color: var(--text-main);
    font: 600 24px/1.28 var(--font-prose);
}

.book-info-page__meta {
    margin: 0 0 6px;
    overflow: hidden;
    color: var(--text-muted);
    font-size: 12.5px;
    font-variant-numeric: tabular-nums;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.book-info-page__meta[data-problem] {
    color: var(--status-danger);
}

/* 输入框照着正文摆：各边比字宽出 8px（1px 是边框），框本身不占行尾的空隙。 */
.book-info-page :is(.book-info-page__title, .book-info-page__description) :deep(textarea) {
    --control-inline-px: 7px;
    display: block;
    border-radius: 8px;
}

.book-info-page__title :deep(textarea) {
    padding-block: 2px;
}

.book-info-page__description :deep(textarea) {
    padding-block: 4px;
}

/* 简介平时是次要字色，写的时候才是正文色。 */
.book-info-page__description:not(:focus-within) :deep(textarea) {
    color: var(--text-secondary);
}

.book-info-page__description {
    margin-bottom: 8px;
    color: var(--text-secondary);
    font: 400 13.5px/1.7 var(--font-prose);
}

.book-info-page__bar {
    display: flex;
    min-height: 28px;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
}

.book-info-page__label {
    flex: none;
    color: var(--text-muted);
    font-size: 12px;
}

.book-info-page__swatches {
    --nb-swatch-gap-color: var(--bg-sidebar);
    flex: none;
}

.book-info-page__cover-actions {
    display: flex;
    align-items: center;
    gap: 6px;
    margin-inline-start: auto;
}

.book-info-page__group {
    margin-top: 16px;
}

@container book-info (max-width: 640px) {
    .book-info-page__hero {
        grid-template-columns: minmax(0, 1fr);
        gap: 14px;
    }
}
</style>
