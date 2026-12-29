<script setup lang="ts">
/** “记忆与文件”里从右侧滑出的一页（同名 .md）：读一篇，或就地改它。数据与保存都在 `bot-files.ts`，这里只画。 */
import {computed, nextTick, onBeforeUnmount, onMounted, ref, useTemplateRef, watch} from "vue";
import {Button, DropdownMenu, IconButton, Tooltip} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";
import type {AgentViewRenderers} from "@notnotype/nb-agent-ui/vue";

import type {BotFileEdit, BotFileEntry, BotFilesAction} from "../bot-files";
import {bodyOf} from "../bot-files-text";
import {useAgentPageText} from "../text";
import BotFileEditor from "./BotFileEditor.vue";

const props = defineProps<{
    entry: BotFileEntry;
    edit: BotFileEdit | null;
    /** 刚保存成，露一会儿“已保存”。 */
    saved: boolean;
    bot: {readonly name: string; readonly avatar: string | null};
    /** 能切换的全部篇目，人设在前；检索时仍是全部。 */
    files: readonly BotFileEntry[];
    /** 目录里的检索词，正文里同样标出来。 */
    query: string;
    renderers?: AgentViewRenderers;
}>();

const emit = defineEmits<{action: [action: BotFilesAction]}>();

const t = useAgentPageText();
const root = useTemplateRef<HTMLElement>("root");
const scroller = useTemplateRef<HTMLElement>("scroller");
const editor = useTemplateRef<InstanceType<typeof BotFileEditor>>("editor");

const index = computed(() => props.files.findIndex((file) => file.address === props.entry.address));
const previous = computed(() => (index.value > 0 ? props.files[index.value - 1]! : null));
const next = computed(() => (index.value >= 0 ? props.files[index.value + 1] ?? null : null));
const titleOf = (file: BotFileEntry): string => (file.kind === "persona" && props.bot.name !== "" ? `${props.bot.name} · ${file.title}` : file.title);
const body = computed(() => (props.entry.content.kind === "ready" ? bodyOf(props.entry.content.text) : ""));
const canEdit = computed(() => props.entry.content.kind === "ready" || props.entry.content.kind === "missing");

const switchItems = computed<DropdownMenuItemData[]>(() => props.files.map((file) => ({
    type: "radio",
    group: "files",
    id: file.address,
    label: titleOf(file),
    checked: file.address === props.entry.address,
})));
const moreItems = computed<DropdownMenuItemData[]>(() => [
    {id: "editor", label: t("conversation.botFiles.openInEditor"), iconClass: "i-lucide-square-arrow-out-up-right"},
    {id: "reveal", label: t("conversation.botFiles.reveal"), iconClass: "i-lucide-folder-open"},
]);
function onMore(id: string): void {
    if (id === "editor") emit("action", {type: "openInEditor", kind: props.entry.kind, address: props.entry.address});
    else emit("action", {type: "reveal"});
}
const open = (file: BotFileEntry | null): void => {
    if (file !== null) emit("action", {type: "open", address: file.address});
};
const saveTip = /Mac|iPhone|iPad/u.test(globalThis.navigator?.userAgent ?? "") ? "⌘S" : "Ctrl+S";

// ─── 翻篇的方向与读写之间的滚动位置 ──────────────────────────────────────

const motion = ref<"next" | "previous" | "mode">("mode");
const position = ref(0);
watch([() => props.entry.address, () => props.edit === null], ([address, reading], [before, wasReading]) => {
    if (address !== before) {
        const from = props.files.findIndex((file) => file.address === before);
        motion.value = index.value >= from ? "next" : "previous";
        position.value = 0;
        return;
    }
    if (reading === wasReading) return;
    motion.value = "mode";
    // 这里还没换画面：量的是要离开的那一面。
    if (reading) {
        position.value = editor.value?.position() ?? 0;
        return;
    }
    const view = scroller.value;
    const room = view === null ? 0 : view.scrollHeight - view.clientHeight;
    position.value = view === null || room <= 0 ? 0 : view.scrollTop / room;
}, {flush: "pre"});
/** 阅读的那一面放进来时接着刚才的位置；先出后进，所以在进场时放，不在换数据时放。 */
function onEnter(element: Element): void {
    if (props.edit === null) element.scrollTop = position.value * (element.scrollHeight - element.clientHeight);
}

// 打开、退出编辑之后焦点在这一页上：↑、↓、E 与 Esc 立刻可用。
const focusSheet = (): void => void nextTick(() => root.value?.focus({preventScroll: true}));
onMounted(focusSheet);
watch([() => props.entry.address, () => props.edit === null], () => {
    if (props.edit === null) focusSheet();
});

// ─── 正文里的检索高亮 ────────────────────────────────────────────────────

/*
 * 正文由宿主的 Markdown 组件画，不能往里插 `mark`；用浏览器的 CSS 高亮，只登记范围、不动 DOM。没有这个能力的浏览器就不标。
 * Markdown 组件可能晚几拍才画完，所以盯着正文的变化重算。
 */
const HIGHLIGHT = "bot-files-match";
const highlights = (): Map<string, unknown> | null => (globalThis.CSS as unknown as {highlights?: Map<string, unknown>} | undefined)?.highlights ?? null;
function markMatches(): void {
    const registry = highlights();
    const Highlight = (globalThis as unknown as {Highlight?: new (...ranges: Range[]) => unknown}).Highlight;
    if (registry === null || Highlight === undefined) return;
    registry.delete(HIGHLIGHT);
    const needle = props.query.trim().toLowerCase();
    const view = scroller.value;
    if (needle === "" || view === null) return;
    const ranges: Range[] = [];
    for (const article of view.querySelectorAll("[data-bot-files-preview]")) {
        const walker = document.createTreeWalker(article, NodeFilter.SHOW_TEXT);
        for (let node = walker.nextNode(); node !== null; node = walker.nextNode()) {
            const raw = node.textContent ?? "";
            const text = raw.toLowerCase();
            if (text.length !== raw.length) continue;
            for (let at = text.indexOf(needle); at >= 0; at = text.indexOf(needle, at + needle.length)) {
                const range = document.createRange();
                range.setStart(node, at);
                range.setEnd(node, at + needle.length);
                ranges.push(range);
            }
        }
    }
    if (ranges.length > 0) registry.set(HIGHLIGHT, new Highlight(...ranges));
}
let observer: MutationObserver | null = null;
watch(scroller, (view) => {
    observer?.disconnect();
    observer = null;
    if (view === null || highlights() === null) return;
    observer = new MutationObserver(markMatches);
    observer.observe(view, {childList: true, subtree: true, characterData: true});
    markMatches();
}, {flush: "post"});
onBeforeUnmount(() => {
    observer?.disconnect();
    highlights()?.delete(HIGHLIGHT);
});
</script>

<template>
    <aside ref="root" class="bfs" role="region" tabindex="-1" :aria-label="titleOf(props.entry)" data-bot-files-sheet>
        <header class="bfs__bar">
            <Button class="bfs__back" size="sm" variant="ghost" icon-class="i-lucide-arrow-left" data-bot-files-back @click="emit('action', {type: 'open', address: null})">{{ t("conversation.botFiles.back") }}</Button>
            <span class="bfs__sep" aria-hidden="true" />
            <DropdownMenu :items="switchItems" root-class="bfs__switch" @select="(address: string) => emit('action', {type: 'open', address})">
                <button type="button" class="bfs__switch-button nb-ui-focus-ring-inset" :aria-label="t('conversation.botFiles.switchFile')" data-bot-files-switch>
                    <span class="bfs__switch-title">{{ titleOf(props.entry) }}</span>
                    <span v-if="index >= 0" class="bfs__switch-place">{{ index + 1 }}/{{ props.files.length }}</span>
                    <span class="i-lucide-chevrons-up-down bfs__switch-icon" aria-hidden="true" />
                </button>
            </DropdownMenu>
            <div class="bfs__actions">
                <template v-if="props.edit === null">
                    <div v-if="props.files.length > 1" class="bfs__pager">
                        <Tooltip :text="`${t('conversation.botFiles.previous')} ↑`">
                            <IconButton size="sm" icon-class="i-lucide-chevron-up" :aria-label="t('conversation.botFiles.previous')" :disabled="previous === null" data-bot-files-previous @click="open(previous)" />
                        </Tooltip>
                        <Tooltip :text="`${t('conversation.botFiles.next')} ↓`">
                            <IconButton size="sm" icon-class="i-lucide-chevron-down" :aria-label="t('conversation.botFiles.next')" :disabled="next === null" data-bot-files-next @click="open(next)" />
                        </Tooltip>
                    </div>
                    <DropdownMenu :items="moreItems" align="end" @select="onMore">
                        <IconButton size="sm" icon-class="i-lucide-ellipsis" :aria-label="t('conversation.botFiles.more')" data-bot-files-more />
                    </DropdownMenu>
                    <Tooltip :text="t('conversation.botFiles.editTip')">
                        <Button size="sm" variant="primary" icon-class="i-lucide-pencil" :disabled="!canEdit" data-bot-files-edit @click="emit('action', {type: 'edit'})">{{ t("conversation.botFiles.edit") }}</Button>
                    </Tooltip>
                </template>
                <template v-else-if="!props.edit.leaving">
                    <Button size="sm" variant="ghost" :disabled="props.edit.saving" data-bot-files-cancel @click="emit('action', {type: 'discard'})">{{ t("conversation.botFiles.cancel") }}</Button>
                    <Tooltip :text="saveTip">
                        <Button size="sm" variant="primary" :disabled="!props.edit.dirty || props.edit.saving" :loading="props.edit.saving" data-bot-files-save @click="emit('action', {type: 'save'})">{{ t("conversation.botFiles.save") }}</Button>
                    </Tooltip>
                </template>
            </div>
        </header>
        <span class="sr-only" role="status">{{ props.edit?.saving === true ? t("conversation.botFiles.saving") : props.saved ? t("conversation.botFiles.saved") : "" }}</span>

        <Transition :name="`bfs-${motion}`" mode="out-in" @enter="onEnter">
            <BotFileEditor
                v-if="props.edit !== null"
                :key="`edit:${props.entry.address}`"
                ref="editor"
                :edit="props.edit"
                :label="t('conversation.botFiles.editing', {title: titleOf(props.entry)})"
                :position="position"
                @input="(text) => emit('action', {type: 'input', text})"
                @overwrite="emit('action', {type: 'save', overwrite: true})"
                @leave="(choice) => emit('action', {type: 'leave', choice})"
            />
            <div v-else :key="`read:${props.entry.address}`" ref="scroller" class="bfs__scroll nb-ui-scrollbar-thin nb-ui-scrollbar-stable">
                <article class="bfs__article">
                    <header class="bfs__head">
                        <img v-if="props.entry.kind === 'persona' && props.bot.avatar !== null" :src="props.bot.avatar" alt="" class="bfs__portrait" draggable="false">
                        <div class="bfs__head-text">
                            <h2 class="bfs__title">{{ titleOf(props.entry) }}</h2>
                            <p class="bfs__meta">
                                <span class="bfs__path">{{ props.entry.path }}</span>
                                <template v-if="props.entry.content.kind === 'ready'">
                                    <span>{{ t("conversation.botFiles.words", {total: props.entry.content.words}) }}</span>
                                    <span v-if="props.entry.content.updated !== null" data-bot-files-updated>{{ props.entry.content.updated }}</span>
                                </template>
                                <Transition name="bfs-saved">
                                    <span v-if="props.saved" class="bfs__saved" aria-hidden="true" data-bot-files-saved><span class="i-lucide-check bfs__saved-icon" />{{ t("conversation.botFiles.saved") }}</span>
                                </Transition>
                            </p>
                        </div>
                    </header>
                    <div class="bfs__body" data-bot-files-preview @dblclick="canEdit && emit('action', {type: 'edit'})">
                        <p v-if="props.entry.content.kind === 'loading'" class="bfs__note" role="status">{{ t("conversation.botFiles.loading") }}</p>
                        <div v-else-if="props.entry.content.kind === 'failed'" class="bfs__note" role="alert">
                            <span>{{ t("conversation.botFiles.readFailed", {code: props.entry.content.code}) }}</span>
                            <Button size="sm" variant="secondary" @click="emit('action', {type: 'retry'})">{{ t("conversation.botFiles.retry") }}</Button>
                        </div>
                        <p v-else-if="props.entry.content.kind === 'missing'" class="bfs__note">{{ t("conversation.botFiles.personaMissing", {name: props.bot.name}) }}</p>
                        <p v-else-if="body.trim() === ''" class="bfs__note">{{ t("conversation.botFiles.emptyContent") }}</p>
                        <component :is="props.renderers.markdown" v-else-if="props.renderers?.markdown !== undefined" :text="body" />
                        <pre v-else class="bfs__plain">{{ body }}</pre>
                    </div>
                    <nav v-if="props.files.length > 1" class="bfs__neighbors" :aria-label="t('conversation.botFiles.neighbors')">
                        <button v-if="previous !== null" type="button" class="bfs__neighbor nb-ui-focus-ring-inset" @click="open(previous)">
                            <span class="bfs__neighbor-way"><span class="i-lucide-arrow-left bfs__neighbor-icon" aria-hidden="true" />{{ t("conversation.botFiles.previous") }}</span>
                            <span class="bfs__neighbor-title">{{ titleOf(previous) }}</span>
                        </button>
                        <button v-if="next !== null" type="button" class="bfs__neighbor bfs__neighbor--next nb-ui-focus-ring-inset" @click="open(next)">
                            <span class="bfs__neighbor-way">{{ t("conversation.botFiles.next") }}<span class="i-lucide-arrow-right bfs__neighbor-icon" aria-hidden="true" /></span>
                            <span class="bfs__neighbor-title">{{ titleOf(next) }}</span>
                        </button>
                    </nav>
                </article>
            </div>
        </Transition>
    </aside>
</template>

<style scoped>
.bfs {
    position: absolute;
    inset: 0 0 0 auto;
    z-index: 2;
    display: flex;
    flex-direction: column;
    width: min(676px, 86%);
    min-width: 0;
    overflow: hidden;
    border-left: var(--border-w) solid color-mix(in srgb, var(--border-color) 85%, transparent);
    outline: none;
    background: var(--panel-surface);
    box-shadow:
        -18px 0 46px -12px color-mix(in srgb, var(--shadow-color) 18%, transparent),
        -2px 0 10px color-mix(in srgb, var(--shadow-color) 6%, transparent);
}

:root[data-nb-appearance="dark"] .bfs {
    background: color-mix(in srgb, var(--bg-hover) 18%, var(--panel-surface));
    box-shadow:
        -22px 0 54px -10px color-mix(in srgb, var(--shadow-color) 58%, transparent),
        -2px 0 10px color-mix(in srgb, var(--shadow-color) 20%, transparent);
}

.bfs__bar {
    display: flex;
    flex: 0 0 48px;
    align-items: center;
    gap: 6px;
    min-width: 0;
    margin: 0 20px;
    border-bottom: var(--border-w) solid color-mix(in srgb, var(--divider) 78%, transparent);
    user-select: none;
}

.bfs__back {
    flex-shrink: 0;
    margin-left: -8px;
}

.bfs__sep {
    flex-shrink: 0;
    width: 1px;
    height: 13px;
    background: var(--divider);
}

.bfs :deep(.bfs__switch) {
    flex: 0 1 auto;
    min-width: 0;
}

.bfs__switch-button {
    display: flex;
    align-items: center;
    gap: 6px;
    max-width: 100%;
    height: 28px;
    padding: 0 8px;
    border: 0;
    border-radius: var(--radius-button-sm);
    background: none;
    color: var(--text-main);
    font: inherit;
    font-size: 13px;
    font-weight: var(--weight-medium);
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.bfs__switch-button:hover {
    background: color-mix(in srgb, var(--text-main) 5%, transparent);
}

.bfs__switch-title {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.bfs__switch-place {
    flex-shrink: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

.bfs__switch-icon {
    flex-shrink: 0;
    width: 13px;
    height: 13px;
    color: var(--text-muted);
}

.bfs__actions,
.bfs__pager {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 4px;
}

.bfs__actions {
    margin-left: auto;
}

.bfs__scroll {
    flex: 1 1 auto;
    min-height: 0;
    overflow: hidden auto;
}

.bfs__article {
    max-width: 616px;
    margin: 0 auto;
    padding: 26px 32px 44px;
    box-sizing: border-box;
}

.bfs__head {
    display: flex;
    align-items: center;
    gap: 14px;
    margin-bottom: 22px;
    padding-bottom: 18px;
    border-bottom: var(--border-w) solid color-mix(in srgb, var(--divider) 62%, transparent);
}

.bfs__portrait {
    flex: 0 0 44px;
    width: 44px;
    height: 44px;
    border-radius: var(--radius-control);
    object-fit: cover;
}

.bfs__head-text {
    min-width: 0;
}

.bfs__title {
    margin: 0;
    font-family: var(--font-display);
    font-size: 22px;
    font-weight: var(--weight-strong);
    line-height: 1.32;
    overflow-wrap: anywhere;
}

.bfs__meta {
    display: flex;
    align-items: center;
    gap: 14px;
    margin: 6px 0 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

/* 只占一行：“已保存”出现与收起时正文不上下挪，放不下时省略的是路径。 */
.bfs__meta > * {
    flex: none;
}

.bfs__meta > .bfs__path {
    flex: 0 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.bfs__saved {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--status-success);
}

.bfs__saved-icon {
    width: 13px;
    height: 13px;
}

.bfs__body {
    min-height: 96px;
    font-size: 14.5px;
    line-height: 1.8;
}

.bfs__body::highlight(bot-files-match) {
    background-color: var(--selection-bg);
}

.bfs__note {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    margin: 0;
    color: var(--text-secondary);
    font-size: var(--text-sm);
}

.bfs__plain {
    margin: 0;
    font: inherit;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
}

/* 正文排印：宿主的 Markdown 组件照旧画，这里只给这一页的字号、标题层次与引文。 */
.bfs__body :deep(.nb-markdown) {
    --markdown-font-size: 14.5px;
    --markdown-line-height: 1.8;
    --markdown-block-gap: 12px;
    color: color-mix(in srgb, var(--text-main) 94%, var(--text-secondary));
    font-size: 14.5px;
    line-height: 1.8;
}

.bfs__body :deep(.nb-markdown :is(h1, h2, h3)) {
    margin: 24px 0 10px;
    padding: 0;
    border: 0;
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: 16px;
    font-weight: var(--weight-strong);
    line-height: 1.45;
}

.bfs__body :deep(.nb-markdown h1) {
    font-size: 18px;
}

.bfs__body :deep(.nb-markdown h3) {
    font-size: 14.5px;
}

.bfs__body :deep(.nb-markdown > :first-child) {
    margin-top: 0;
}

.bfs__body :deep(.nb-markdown em) {
    font-family: var(--font-emphasis);
    font-style: normal;
}

.bfs__body :deep(.nb-markdown blockquote) {
    margin: 16px 0;
    padding: 12px 16px;
    border: 0;
    border-radius: var(--radius-button-sm);
    background: color-mix(in srgb, var(--bg-subtle) 64%, var(--panel-surface));
    color: var(--text-main);
    font-family: var(--font-emphasis);
    font-style: normal;
}

:root[data-nb-appearance="dark"] .bfs__body :deep(.nb-markdown blockquote) {
    background: color-mix(in srgb, var(--bg-hover) 46%, var(--panel-surface));
}

.bfs__neighbors {
    display: flex;
    gap: 16px;
    margin-top: 32px;
    padding-top: 14px;
    border-top: var(--border-w) solid color-mix(in srgb, var(--divider) 72%, transparent);
    user-select: none;
}

.bfs__neighbor {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
    max-width: 48%;
    padding: 6px 8px;
    border: 0;
    border-radius: var(--radius-button-sm);
    background: none;
    color: inherit;
    font: inherit;
    line-height: 1.5;
    text-align: left;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.bfs__neighbor:hover {
    background: color-mix(in srgb, var(--text-main) 4%, transparent);
}

.bfs__neighbor--next {
    align-items: flex-end;
    margin-left: auto;
    text-align: right;
}

.bfs__neighbor-way {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.bfs__neighbor-icon {
    width: 13px;
    height: 13px;
}

.bfs__neighbor-title {
    max-width: 100%;
    overflow: hidden;
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 翻篇有方向，读写互换只交叠：先出后进，两面不叠着画。 */
.bfs-next-enter-active,
.bfs-previous-enter-active,
.bfs-mode-enter-active {
    transition: opacity var(--motion-base) var(--ease-layout), transform var(--motion-move) var(--ease-spring);
}

.bfs-next-leave-active,
.bfs-previous-leave-active,
.bfs-mode-leave-active,
.bfs-saved-enter-active,
.bfs-saved-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.bfs-next-enter-from,
.bfs-next-leave-to,
.bfs-previous-enter-from,
.bfs-previous-leave-to,
.bfs-mode-enter-from,
.bfs-mode-leave-to,
.bfs-saved-enter-from,
.bfs-saved-leave-to {
    opacity: 0;
}

.bfs-next-enter-from {
    transform: translateY(10px);
}

.bfs-previous-enter-from {
    transform: translateY(-10px);
}

@media (prefers-reduced-motion: reduce) {
    .bfs-next-enter-from,
    .bfs-previous-enter-from {
        transform: none;
    }
}

@container bot-files (max-width: 540px) {
    .bfs {
        width: 100%;
        border-left: 0;
    }

    .bfs__bar {
        margin: 0 12px;
    }

    .bfs__pager {
        display: none;
    }

    .bfs__article {
        padding: 20px 16px 36px;
    }

    .bfs__title {
        font-size: 20px;
    }
}
</style>
