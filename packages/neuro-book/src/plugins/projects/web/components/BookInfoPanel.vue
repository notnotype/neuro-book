<script setup lang="ts">
/**
 * 书籍信息窗口的里面（同名 .md）：左栏是书和目录，右边是标题区、眼前这一页与底部操作栏，没保存时从底下滑出护栏。挂载即打开：这时放
 * “抽书”动画。
 */
import {Button, IconButton, Tooltip} from "@notnotype/nb-ui/components";
import {playContentEnter, useActiveSlide, useHoverSlide} from "@notnotype/nb-ui/composables";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, h, nextTick, onBeforeUnmount, onMounted, ref, render, shallowRef, watch} from "vue";
import type {Component} from "vue";

import {TITLEBAR_BOOK_SELECTOR} from "nbook/plugins/workbench/shared/contracts";

import type {BookPageHost} from "../../shared/book-pages";
import {projectCoverUrl} from "../../shared/cover";
import {FILES_PAGE, INFO_PAGE, NEW_BOOK_PAGE} from "../book-info";
import type {BookInfo, BookPageEntry} from "../book-info";
import {playBookPull} from "../book-pull";
import {useProjectsText} from "../text";
import BookFilesPage from "./BookFilesPage.vue";
import BookInfoPage from "./BookInfoPage.vue";
import BookVolume from "./BookVolume.vue";

defineOptions({name: "BookInfoPanel"});

const props = defineProps<{
    model: BookInfo;
    openSettingsFile: () => void;
    openProject: () => void;
    backToShelf: () => void;
    readSettings: () => Promise<string | null>;
}>();

const model = props.model;
const text = useProjectsText();
const port = useText();

interface RailItem {
    readonly id: string;
    readonly title: string;
    readonly icon: string;
    readonly badge: string;
    readonly accent: boolean;
    /** 还做不了：照样列出来，点不动，悬停写原因。 */
    readonly blocked?: string;
}

const contributed = (entry: BookPageEntry): RailItem => {
    const summary = entry.handle.implementation().summary?.() ?? null;
    return {id: entry.id, title: port.t(entry.declaration.title), icon: entry.declaration.icon, badge: summary?.badge ?? "", accent: summary?.accent === true};
};
const own = (id: string, key: "info" | "files" | "newBook", icon: string, blocked?: string): RailItem => ({
    id, title: text(`bookInfo.pages.${key}`), icon, badge: "", accent: false, ...(blocked === undefined ? {} : {blocked}),
});
const bookItems = computed<readonly RailItem[]>(() => [
    own(INFO_PAGE, "info", "i-lucide-book-open"),
    ...model.pages.value.filter((entry) => entry.declaration.group === "book").map(contributed),
    own(FILES_PAGE, "files", "i-lucide-folder"),
]);
const actionItems = computed<readonly RailItem[]>(() => [
    ...model.pages.value.filter((entry) => entry.declaration.group === "actions").map(contributed),
    own(NEW_BOOK_PAGE, "newBook", "i-lucide-book-plus", text("bookInfo.newBookLater")),
]);
const items = computed(() => [...bookItems.value, ...actionItems.value]);
const current = computed(() => items.value.find((item) => item.id === model.page.value) ?? items.value[0]!);

const cover = computed(() => (model.item.value?.cover == null ? null : projectCoverUrl(model.projectId, model.item.value.cover.version)));

// ── 左栏 ──

const rail = ref<HTMLElement | null>(null);
const hover = ref<HTMLElement | null>(null);
useActiveSlide({active: () => model.page.value, marker: () => rail.value?.querySelector<HTMLElement>("[data-book-info-marker]") ?? null});
useHoverSlide({group: () => rail.value, block: () => hover.value, items: "[data-book-info-item]"});

// ── 眼前这一页 ──

const body = ref<HTMLElement | null>(null);
const pageEl = ref<HTMLElement | null>(null);
const foot = ref<HTMLElement | null>(null);

const entry = computed(() => model.pages.value.find((candidate) => candidate.id === model.page.value) ?? null);
const loaded = shallowRef<{readonly entry: BookPageEntry; readonly component: Component} | null>(null);
const loadProblem = ref("");
const attempt = ref(0);
watch([entry, attempt], ([wanted], _previous, onCleanup) => {
    loadProblem.value = "";
    if (wanted === null || loaded.value?.entry === wanted) return;
    let stale = false;
    onCleanup(() => {
        stale = true;
    });
    wanted.handle.implementation().load().then((component) => {
        if (!stale) loaded.value = {entry: wanted, component};
    }, (error: unknown) => {
        if (!stale) loadProblem.value = error instanceof Error ? error.message : String(error);
    });
}, {immediate: true});
const pageComponent = computed(() => (entry.value !== null && loaded.value?.entry === entry.value ? loaded.value.component : null));

const host: BookPageHost = {
    projectId: model.projectId,
    title: model.title,
    description: model.description,
    sub: computed(() => model.sub.value?.id ?? null),
    openSub: (id, title) => model.openSub(id, title),
    closeSub: () => model.closeSub(),
    draft: (value) => model.draft(value),
    settle: (run) => model.settle(run),
    saved: () => model.flashSaved(),
    leave: (run) => model.leave(run),
    foot,
};

// 换页从选中块去的那一侧挪进来，进出二级页左右挪；内容回到顶上。
watch([() => model.page.value, () => model.sub.value?.id ?? null], ([page, sub], [previousPage]) => {
    const order = items.value.map((item) => item.id);
    const down = order.indexOf(page) > order.indexOf(previousPage);
    void nextTick(() => {
        if (body.value !== null) body.value.scrollTop = 0;
        if (pageEl.value === null) return;
        playContentEnter(pageEl.value, page !== previousPage ? {y: down ? 1 : -1} : {x: sub !== null ? 1 : -1});
    });
});

// ── 已保存 ──

const SAVED_MS = 1600;
const savedShown = ref(false);
let savedTimer: ReturnType<typeof setTimeout> | undefined;
watch(() => model.savedCount.value, () => {
    savedShown.value = true;
    clearTimeout(savedTimer);
    savedTimer = setTimeout(() => {
        savedShown.value = false;
    }, SAVED_MS);
});

// ── 护栏 ──

const guardBar = ref<HTMLElement | null>(null);
const guardLabel = ref("");
watch(() => model.guard.value, (guard, previous) => {
    if (guard === null) return;
    // 收起时文字留到滑完。
    guardLabel.value = guard.label;
    if (previous === null) void nextTick(() => guardBar.value?.querySelector<HTMLElement>("[data-book-info-guard-primary]")?.focus({preventScroll: true}));
});

// ── 抽书 ──

const root = ref<HTMLElement | null>(null);
const mini = ref<HTMLElement | null>(null);
let finishPull: (() => void) | null = null;
onMounted(() => {
    const panel = root.value?.closest<HTMLElement>("[data-book-info]") ?? null;
    const from = document.querySelector(TITLEBAR_BOOK_SELECTOR);
    if (panel === null || from === null || mini.value === null || from.getBoundingClientRect().width === 0) return;
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const {title, color} = model;
    finishPull = playBookPull({
        panel,
        from,
        to: mini.value,
        partClass: "book-pull",
        cover: (element, scale) => {
            render(h(BookVolume, {title: title.value, color: color.value, src: cover.value, size: "full", scale}), element);
            return () => render(null, element);
        },
    });
});
// 正播着就关：先落定，窗口才能从原处收回书名。
watch(() => model.open.value, (open) => {
    if (!open) finishPull?.();
}, {flush: "sync"});
onBeforeUnmount(() => {
    clearTimeout(savedTimer);
    finishPull?.();
});
</script>

<template>
    <div ref="root" class="book-info" :data-guarded="model.guard.value !== null ? '' : undefined">
        <div class="book-info__layout">
            <aside ref="rail" class="book-info__rail nb-ui-scrollbar-thin">
                <span ref="hover" class="nb-ui-hover-slide book-info__hover" aria-hidden="true"></span>
                <button type="button" class="book-info__id nb-ui-focus-ring" :title="text('bookInfo.toInfo', {title: model.title.value})" data-book-info-item data-book-info-id @click="model.select(INFO_PAGE)">
                    <span ref="mini" class="book-info__mini"><BookVolume :title="model.title.value" :color="model.color.value" :src="cover" size="mini" /></span>
                    <span class="book-info__id-text">
                        <span class="book-info__id-title">{{ model.title.value }}</span>
                        <span class="book-info__id-scope">{{ text('bookInfo.scope') }}</span>
                    </span>
                </button>
                <nav class="book-info__nav" :aria-label="text('bookInfo.nav')">
                    <template v-for="group in [{id: 'book', items: bookItems}, {id: 'actions', items: actionItems}]" :key="group.id">
                        <p v-if="group.id === 'actions'" class="book-info__group">{{ text('bookInfo.actions') }}</p>
                        <Tooltip v-for="item in group.items" :key="item.id" :text="item.blocked ?? ''" :disabled="item.blocked === undefined" side="right">
                            <button
                                type="button"
                                class="book-info__item nb-ui-focus-ring"
                                :aria-current="current.id === item.id ? 'page' : undefined"
                                :aria-disabled="item.blocked === undefined ? undefined : 'true'"
                                :data-book-info-item="item.blocked === undefined ? '' : undefined"
                                :data-book-info-page="item.id"
                                @click="item.blocked === undefined && model.select(item.id)"
                            >
                                <span v-if="current.id === item.id" class="book-info__marker" aria-hidden="true" data-book-info-marker></span>
                                <span :class="item.icon" class="book-info__icon" aria-hidden="true"></span>
                                <span class="book-info__item-title">{{ item.title }}</span>
                                <span v-if="item.badge !== ''" class="book-info__badge" :class="{'book-info__badge--accent': item.accent}" :title="item.badge">{{ item.badge }}</span>
                                <span v-if="item.blocked !== undefined" class="sr-only">{{ item.blocked }}</span>
                            </button>
                        </Tooltip>
                    </template>
                </nav>
                <div class="book-info__exits">
                    <button type="button" class="book-info__item nb-ui-focus-ring" data-book-info-item data-book-info-open-other @click="model.leave(openProject)">
                        <span class="i-lucide-folder-open book-info__icon" aria-hidden="true"></span><span class="book-info__item-title">{{ text('bookInfo.openOther') }}</span>
                    </button>
                    <button type="button" class="book-info__item nb-ui-focus-ring" data-book-info-item data-book-info-shelf @click="model.leave(backToShelf)">
                        <span class="i-lucide-library book-info__icon" aria-hidden="true"></span><span class="book-info__item-title">{{ text('bookInfo.toShelf') }}</span>
                    </button>
                </div>
            </aside>

            <div class="book-info__stage">
                <header class="book-info__head">
                    <template v-if="model.sub.value !== null">
                        <button type="button" class="book-info__back nb-ui-focus-ring" data-book-info-back @click="model.closeSub()"><span class="i-lucide-chevron-left" aria-hidden="true"></span>{{ current.title }}</button>
                        <span class="book-info__slash" aria-hidden="true">/</span>
                        <h2 class="book-info__title">{{ model.sub.value.title }}</h2>
                    </template>
                    <h2 v-else class="book-info__title">{{ current.title }}</h2>
                    <span class="book-info__saved" :data-shown="savedShown ? '' : undefined" role="status">{{ savedShown ? text('bookInfo.saved') : '' }}</span>
                    <IconButton size="sm" icon-class="i-lucide-x" :title="text('bookInfo.close')" :aria-label="text('bookInfo.close')" data-book-info-close @click="model.requestClose()" />
                </header>
                <div ref="body" class="book-info__body nb-ui-scrollbar-thin">
                    <div ref="pageEl" class="book-info__page" :data-book-info-shown="current.id">
                        <BookInfoPage v-if="current.id === INFO_PAGE" :model="model" :cover="cover" />
                        <BookFilesPage v-else-if="current.id === FILES_PAGE" :path="model.item.value?.path ?? ''" :read-settings="readSettings" @open-settings-file="model.leave(openSettingsFile)" />
                        <component :is="pageComponent" v-else-if="pageComponent !== null" :key="current.id" :host="host" />
                        <p v-else-if="loadProblem !== ''" class="book-info__problem" role="alert">
                            {{ text('bookInfo.pageFailed') }}
                            <Button size="sm" variant="paper" @click="attempt += 1">{{ text('bookInfo.retry') }}</Button>
                        </p>
                    </div>
                </div>
                <div ref="foot" class="book-info__foot" data-book-info-foot></div>
                <div ref="guardBar" class="book-info__guard" :data-on="model.guard.value !== null ? '' : undefined" :inert="model.guard.value === null || undefined" role="alertdialog" :aria-label="text('bookInfo.guard.title', {label: guardLabel})" data-book-info-guard>
                    <span class="book-info__guard-text">{{ text('bookInfo.guard.title', {label: guardLabel}) }}</span>
                    <Button size="sm" variant="ghost" data-book-info-guard-discard @click="model.guardDiscard()">{{ text('bookInfo.guard.discard') }}</Button>
                    <Button size="sm" :variant="model.guard.value?.canSave === false ? 'primary' : 'paper'" :data-book-info-guard-primary="model.guard.value?.canSave === false ? '' : undefined" data-book-info-guard-stay @click="model.guardStay()">{{ text('bookInfo.guard.stay') }}</Button>
                    <Button v-if="model.guard.value?.canSave !== false" size="sm" variant="primary" :loading="model.guard.value?.busy === true" data-book-info-guard-primary data-book-info-guard-save @click="model.guardSave()">{{ text('bookInfo.guard.save') }}</Button>
                </div>
            </div>
        </div>
    </div>
</template>

<style scoped>
.book-info {
    display: flex;
    min-width: 0;
    min-height: 0;
    flex: 1 1 auto;
    container: book-info / inline-size;
}

/* 容器查询改不到容器自己，左右并排还是上下叠放由里面这一层定。 */
.book-info__layout {
    display: flex;
    min-width: 0;
    min-height: 0;
    flex: 1 1 auto;
}

.book-info__rail {
    position: relative;
    display: flex;
    width: 224px;
    flex: none;
    flex-direction: column;
    padding: 14px 10px 12px;
    overflow: hidden auto;
    border-inline-end: 1px solid color-mix(in srgb, var(--text-main) 7%, transparent);
    background: var(--book-info-rail);
    isolation: isolate;
    scrollbar-width: none;
}

.book-info__hover {
    border-radius: 8px;
}

:root[data-nb-appearance="dark"] .book-info__hover {
    background: color-mix(in srgb, var(--text-main) 3%, transparent);
}

.book-info__id,
.book-info__item {
    position: relative;
    display: flex;
    width: 100%;
    align-items: center;
    border: 0;
    background: none;
    color: var(--text-secondary);
    font: inherit;
    text-align: left;
    cursor: pointer;
}

.book-info__id {
    gap: 11px;
    flex: none;
    margin-bottom: 10px;
    padding: 8px 8px 10px;
    border-radius: 10px;
}

.book-info__mini {
    display: block;
    flex: none;
}

.book-info__id-text {
    min-width: 0;
    flex: 1;
}

.book-info__id-title,
.book-info__id-scope {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.book-info__id-title {
    color: var(--text-main);
    font: 600 14.5px/1.3 var(--font-prose);
}

.book-info__id-scope {
    margin-top: 2px;
    color: var(--text-muted);
    font-size: 11.5px;
    line-height: 1.4;
}

.book-info__nav,
.book-info__exits {
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.book-info__exits {
    margin-top: auto;
    padding-top: 14px;
}

.book-info__group {
    margin: 0;
    padding: 16px 10px 5px;
    color: var(--text-muted);
    font-size: 11.5px;
    font-weight: var(--weight-medium);
    letter-spacing: 0.01em;
    user-select: none;
}

.book-info__item {
    height: 32px;
    flex: none;
    gap: 9px;
    padding: 0 10px;
    border-radius: 8px;
    font-size: 13px;
    font-weight: var(--weight-medium);
    transition: color var(--motion-fast) var(--ease-layout);
}

.book-info__item:is(:hover, [aria-current="page"]) {
    color: var(--text-main);
}

.book-info__item[aria-disabled="true"] {
    color: var(--text-muted);
    cursor: default;
    opacity: 0.62;
}

.book-info__marker {
    position: absolute;
    inset: 0;
    z-index: -1;
    border-radius: inherit;
    background: var(--bg-panel);
    box-shadow:
        0 0 0 0.5px color-mix(in srgb, var(--text-main) 9%, transparent),
        0 1px 2px color-mix(in srgb, var(--shadow-color) 7%, transparent);
}

:root[data-nb-appearance="dark"] .book-info__marker {
    background: color-mix(in srgb, var(--bg-panel) 93%, #fff);
    box-shadow:
        0 0 0 0.5px rgb(255 255 255 / 0.1),
        0 1px 3px rgb(0 0 0 / 0.35);
}

.book-info__icon {
    flex: none;
    color: var(--text-muted);
    font-size: 14.5px;
    transition: color var(--motion-fast) var(--ease-layout);
}

.book-info__item[aria-current="page"] .book-info__icon {
    color: var(--accent-main);
}

.book-info__item-title {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.book-info__badge {
    max-width: 68px;
    margin-inline-start: auto;
    overflow: hidden;
    color: var(--text-muted);
    font-size: 11.5px;
    font-variant-numeric: tabular-nums;
    font-weight: var(--weight-normal);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.book-info__badge--accent {
    color: var(--accent-text);
    font-weight: var(--weight-medium);
}

.book-info__stage {
    position: relative;
    display: flex;
    min-width: 0;
    flex: 1;
    flex-direction: column;
}

.book-info__head {
    display: flex;
    height: 52px;
    flex: none;
    align-items: center;
    gap: 10px;
    padding: 0 16px 0 26px;
}

.book-info__title {
    min-width: 0;
    margin: 0;
    overflow: hidden;
    color: var(--text-main);
    font-size: 15.5px;
    font-weight: 600;
    letter-spacing: -0.01em;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.book-info__back {
    display: inline-flex;
    height: 28px;
    flex: none;
    align-items: center;
    gap: 3px;
    margin-inline-start: -8px;
    padding: 0 8px 0 4px;
    border: 0;
    border-radius: 7px;
    background: none;
    color: var(--accent-text);
    font: inherit;
    font-size: 13.5px;
    font-weight: var(--weight-medium);
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.book-info__back:hover {
    background: color-mix(in srgb, var(--text-main) 4.5%, transparent);
}

.book-info__back > span {
    font-size: 16px;
}

.book-info__slash {
    color: var(--text-muted);
    font-size: 13px;
    opacity: 0.55;
}

.book-info__saved {
    min-width: 54px;
    margin-inline-start: auto;
    color: var(--status-success);
    font-size: 12px;
    opacity: 0;
    text-align: right;
    transition: opacity var(--motion-base) var(--ease-layout);
}

.book-info__saved[data-shown] {
    opacity: 1;
}

/* 定位的参照：自己滚动的页（历法编辑）用绝对定位铺满它。各页里 `md` 的输入框都是 32px 高、圆角 8px、13.5px 的字。 */
.book-info__body {
    --control-h-md: 32px;
    --radius-control: 8px;
    --text-sm: 13.5px;
    --control-px: 10px;
    position: relative;
    min-height: 0;
    flex: 1;
    padding: 2px 26px 24px;
    overflow: hidden auto;
    scrollbar-gutter: stable;
}

/* 几选一的小块：平的细边，选中的描强调色。比别处的浮起的样子轻，和这扇窗的纸卡放在一起不抢眼。 */
.book-info__body :deep([role="radio"][data-option-key]) {
    height: 29px;
    padding: 0 10px;
    border-color: color-mix(in srgb, var(--text-main) 15%, transparent);
    border-radius: 7px;
    background: transparent;
    box-shadow: none;
    font-size: 12.5px;
    font-weight: 500;
}

.book-info__body :deep([role="radio"][data-option-key]:not(:disabled):hover) {
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
}

.book-info__body :deep([role="radio"][data-option-key][aria-checked="true"]) {
    border-color: var(--accent-main);
    background: var(--accent-bg);
    box-shadow: inset 0 0 0 0.5px var(--accent-main);
    color: var(--accent-text);
}

/* 开关 36×21、球 17：和 13.5px 的行题配得上，比 `sm` 大一档。 */
.book-info__body :deep([role="switch"]) {
    width: 36px;
    height: 21px;
    padding: 1px;
}

.book-info__body :deep([role="switch"] > [data-state]) {
    width: 17px;
    height: 17px;
}

.book-info__body :deep([role="switch"] > [data-state="checked"]) {
    translate: 15px 0;
}

.book-info__foot :deep(button),
.book-info__guard > button {
    padding-inline: 11px;
}

.book-info__body:has([data-book-page-fill]) {
    overflow: hidden;
    scrollbar-gutter: auto;
}

.book-info__problem {
    display: flex;
    align-items: center;
    gap: 10px;
    margin: 0;
    color: var(--text-secondary);
    font-size: 13px;
}

/* 这两条里的按钮比页面里的大一圈。 */
.book-info__foot,
.book-info__guard {
    --control-h-sm: 30px;
    --text-xs: 12.5px;
    --radius-button-sm: 8px;
}

.book-info__foot {
    display: flex;
    height: 56px;
    flex: none;
    align-items: center;
    gap: 10px;
    padding: 0 26px;
    border-block-start: 1px solid color-mix(in srgb, var(--text-main) 7%, transparent);
}

.book-info__foot:not(:has(> *)) {
    display: none;
}

.book-info[data-guarded] .book-info__foot {
    visibility: hidden;
}

.book-info[data-guarded] .book-info__page :deep([data-book-page-actions]) {
    opacity: 0.35;
    pointer-events: none;
}

.book-info__guard {
    position: absolute;
    inset: auto 0 0;
    z-index: 2;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 13px 24px;
    border-block-start: 1px solid color-mix(in srgb, var(--text-main) 10%, transparent);
    background: var(--bg-panel);
    box-shadow: 0 -12px 32px -12px color-mix(in srgb, var(--shadow-color) 28%, transparent);
    font-size: 13px;
    transform: translateY(100%);
    visibility: hidden;
    transition:
        transform var(--motion-base) var(--ease-layout),
        visibility 0s var(--motion-base);
}

.book-info__guard[data-on] {
    transform: none;
    visibility: visible;
    transition: transform var(--motion-base) var(--ease-layout);
}

.book-info__guard-text {
    min-width: 0;
    margin-inline-end: auto;
    color: var(--text-main);
    font-weight: var(--weight-medium);
}

@media (prefers-reduced-motion: reduce) {
    .book-info__guard {
        transform: none;
        opacity: 0;
        transition: opacity var(--motion-fast) var(--ease-layout);
    }

    .book-info__guard[data-on] {
        opacity: 1;
        transition: opacity var(--motion-fast) var(--ease-layout);
    }
}

@container book-info (max-width: 700px) {
    .book-info__rail {
        width: 188px;
    }

    .book-info__head {
        padding-inline-start: 18px;
    }

    .book-info__body,
    .book-info__foot {
        padding-inline: 18px;
    }
}

/* 手机宽：左栏改成顶上一条横着滚的目录，书名在“书籍信息”页里已经有了。 */
@container book-info (max-width: 520px) {
    .book-info__layout {
        flex-direction: column;
    }

    .book-info__rail {
        width: auto;
        flex-direction: row;
        gap: 2px;
        padding: 8px 10px;
        overflow: auto hidden;
        border-inline-end: 0;
        border-block-end: 1px solid color-mix(in srgb, var(--text-main) 7%, transparent);
    }

    .book-info__id,
    .book-info__group,
    .book-info__badge {
        display: none;
    }

    .book-info__nav,
    .book-info__exits {
        flex: none;
        flex-direction: row;
        margin: 0;
        padding: 0;
    }

    .book-info__item {
        width: auto;
        flex: none;
        white-space: nowrap;
    }

    .book-info__guard {
        height: auto;
        flex-wrap: wrap;
        padding-block: 10px;
    }

    .book-info__guard-text {
        flex-basis: 100%;
    }
}
</style>
