<script setup lang="ts">
/** Bot 的“记忆与文件”页（同名 .md）：卷首是人设，下面是共享记忆的目录；点开一份从右侧滑出一页，能读也能就地改。 */
import {computed, nextTick, ref, useTemplateRef, watch} from "vue";
import {Button, IconButton, Input} from "@notnotype/nb-ui/components";
import type {AgentViewRenderers} from "@notnotype/nb-agent-ui/vue";

import type {BotFileEntry, BotFilesAction, BotFilesView} from "../bot-files";
import {bodyOf, snippetOf} from "../bot-files-text";
import {useAgentPageText} from "../text";
import BotFileMatch from "./BotFileMatch.vue";
import BotFileSheet from "./BotFileSheet.vue";

const props = defineProps<{
    view: BotFilesView;
    renderers?: AgentViewRenderers;
}>();

const emit = defineEmits<{action: [action: BotFilesAction]}>();

const t = useAgentPageText();
const root = useTemplateRef<HTMLElement>("root");

const memories = computed<readonly BotFileEntry[]>(() => (props.view.memoriesState.kind === "ready" ? props.view.memoriesState.files : []));
const files = computed(() => [props.view.persona, ...memories.value]);
const words = computed(() => files.value.reduce((sum, file) => sum + (file.content.kind === "ready" ? file.content.words : 0), 0));
const reading = computed(() => props.view.open !== null);

// ─── 检索：篇名、路径与正文 ──────────────────────────────────────────────

const query = ref("");
const needle = computed(() => query.value.trim().toLowerCase());
function matches(file: BotFileEntry): boolean {
    if (needle.value === "") return true;
    const text = file.content.kind === "ready" ? bodyOf(file.content.text) : "";
    return [file.title, file.path, text].some((value) => value.toLowerCase().includes(needle.value));
}
const personaShown = computed(() => matches(props.view.persona));
const shownMemories = computed(() => memories.value.filter(matches));
const snippet = (file: BotFileEntry): string => (file.content.kind === "ready" ? snippetOf(file.content.text, query.value, file.content.excerpt) : "");
const personaLine = computed(() => {
    const {content} = props.view.persona;
    if (content.kind === "missing") return t("conversation.botFiles.personaMissing", {name: props.view.bot.name});
    if (content.kind === "ready") return snippet(props.view.persona) || t("conversation.botFiles.personaEmpty");
    return content.kind === "failed" ? t("conversation.botFiles.readFailed", {code: content.code}) : t("conversation.botFiles.loading");
});
const lineOf = (file: BotFileEntry): string => {
    const {content} = file;
    if (content.kind === "ready") return snippet(file) || t("conversation.botFiles.emptyContent");
    return content.kind === "failed" ? t("conversation.botFiles.readFailed", {code: content.code}) : t("conversation.botFiles.loading");
};
const focusSearch = (): void => root.value?.querySelector<HTMLInputElement>("[data-bot-files-search] input, input[data-bot-files-search]")?.focus();
function clearQuery(): void {
    query.value = "";
    void nextTick(focusSearch);
}

const open = (file: BotFileEntry): void => emit("action", {type: "open", address: file.address});
function openAndEdit(file: BotFileEntry): void {
    open(file);
    emit("action", {type: "edit"});
}

// 抽页收起后焦点回到刚才那一行，没有它就回到这一页。
watch(() => props.view.open, (now, before) => {
    if (now !== null || before === null) return;
    void nextTick(() => {
        const row = [...(root.value?.querySelectorAll<HTMLElement>("[data-bot-file-item]") ?? [])].find((item) => item.dataset.botFileItem === before.id);
        (row ?? root.value)?.focus({preventScroll: true});
    });
});

// ─── 键盘：只管焦点在这一页里的时候，不和工作台别处抢 ────────────────────

function onKeydown(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.isComposing) return;
    const {edit, open: current} = props.view;
    const take = (action: BotFilesAction | null): void => {
        event.preventDefault();
        event.stopPropagation();
        if (action !== null) emit("action", action);
    };
    if ((event.ctrlKey || event.metaKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "s" && edit !== null) {
        take(edit.leaving ? {type: "leave", choice: "save"} : {type: "save"});
        return;
    }
    if (event.key === "Escape") {
        if (edit?.leaving === true) take({type: "leave", choice: "stay"});
        else if (edit !== null && !edit.dirty) take({type: "discard"});
        else if (current !== null) take({type: "open", address: null});
        else if (query.value !== "") {
            take(null);
            query.value = "";
        }
        return;
    }
    const typing = event.target instanceof HTMLElement && event.target.matches("input, textarea, [contenteditable='true']");
    if (typing || edit !== null || event.ctrlKey || event.metaKey || event.altKey) return;
    if (current === null) {
        if (event.key === "/" && memories.value.length > 0) {
            take(null);
            focusSearch();
        }
        return;
    }
    if (event.key === "ArrowUp" || event.key === "ArrowDown") {
        const at = files.value.findIndex((file) => file.address === current.address);
        const target = at < 0 ? undefined : files.value[at + (event.key === "ArrowUp" ? -1 : 1)];
        take(target === undefined ? null : {type: "open", address: target.address});
    } else if (event.key.toLowerCase() === "e") {
        take({type: "edit"});
    }
}
</script>

<template>
    <section ref="root" class="bf-pane" tabindex="-1" :aria-label="t('conversation.botFiles.label')" data-bot-files @keydown="onKeydown">
        <div class="bf-pane__list nb-ui-scrollbar-thin nb-ui-scrollbar-stable" :class="{'is-receded': reading}" :inert="reading">
            <div class="bf-pane__column">
                <header class="bf-pane__top">
                    <h2 class="bf-pane__heading">{{ t("conversation.botFiles.heading") }}</h2>
                    <span class="bf-pane__stat">{{ t("conversation.botFiles.stat", {total: files.length, words}) }}</span>
                    <Input
                        v-if="memories.length > 0"
                        v-model="query"
                        class="bf-pane__search"
                        type="search"
                        size="sm"
                        icon-class="i-lucide-search"
                        clearable
                        :clear-label="t('conversation.botFiles.clearSearch')"
                        :placeholder="t('conversation.botFiles.searchPlaceholder')"
                        :aria-label="t('conversation.botFiles.search')"
                        data-bot-files-search
                    />
                </header>

                <div v-if="props.view.reminders.length > 0" class="bf-pane__reminders" role="status" data-bot-files-reminders>
                    <span class="i-lucide-triangle-alert bf-pane__reminder-icon" aria-hidden="true" />
                    <span>{{ props.view.reminders.map((item) => item.text).join(" · ") }}</span>
                </div>

                <div v-if="!personaShown && shownMemories.length === 0" class="bf-pane__empty" role="status" data-bot-files-no-match>
                    <p class="bf-pane__empty-title">{{ t("conversation.botFiles.noMatch", {query: query.trim()}) }}</p>
                    <Button size="sm" variant="secondary" @click="clearQuery">{{ t("conversation.botFiles.clearSearch") }}</Button>
                </div>
                <template v-else>
                    <article v-if="personaShown" class="bf-persona">
                        <button type="button" class="bf-persona__open nb-ui-focus-ring-inset" :aria-label="t('conversation.botFiles.read', {title: props.view.persona.title})" data-bot-file-item="persona" @click="open(props.view.persona)">
                            <span class="bf-persona__head">
                                <img v-if="props.view.bot.avatar !== null" :src="props.view.bot.avatar" alt="" class="bf-persona__portrait" draggable="false">
                                <span v-else class="bf-persona__portrait bf-persona__portrait--none"><span class="i-lucide-user-pen" aria-hidden="true" /></span>
                                <span class="bf-persona__who">
                                    <span class="bf-persona__name">{{ props.view.bot.name || props.view.persona.title }}</span>
                                    <span class="bf-pane__meta">
                                        <span class="bf-persona__kind">{{ t("conversation.botFiles.personaKind") }}</span>
                                        <template v-if="props.view.persona.content.kind === 'ready'">
                                            <span>{{ t("conversation.botFiles.words", {total: props.view.persona.content.words}) }}</span>
                                            <span v-if="props.view.persona.content.updated !== null">{{ props.view.persona.content.updated }}</span>
                                        </template>
                                        <span v-if="props.view.persona.unsaved" class="bf-pane__unsaved">{{ t("conversation.botFiles.unsaved") }}</span>
                                    </span>
                                </span>
                            </span>
                            <BotFileMatch class="bf-persona__excerpt" :text="personaLine" :query="query" />
                        </button>
                        <Button
                            v-if="props.view.persona.content.kind === 'ready' || props.view.persona.content.kind === 'missing'"
                            class="bf-persona__edit"
                            size="sm"
                            variant="secondary"
                            icon-class="i-lucide-pencil"
                            data-bot-files-edit-persona
                            @click="openAndEdit(props.view.persona)"
                        >{{ props.view.persona.content.kind === "missing" ? t("conversation.botFiles.write") : t("conversation.botFiles.edit") }}</Button>
                    </article>

                    <section class="bf-memories" :aria-label="t('conversation.botFiles.memoryGroup')">
                        <header class="bf-memories__head">
                            <h3 class="bf-memories__title">{{ t("conversation.botFiles.memoryGroup") }}</h3>
                            <span v-if="props.view.memoriesState.kind === 'ready'" class="bf-memories__count">{{ needle === "" ? t("conversation.botFiles.count", {total: memories.length}) : t("conversation.botFiles.countMatched", {matched: shownMemories.length, total: memories.length}) }}</span>
                            <Button v-if="props.view.memoriesState.kind !== 'ready' || memories.length > 0" class="bf-memories__reveal" size="sm" variant="ghost" icon-class="i-lucide-folder-open" data-bot-files-reveal @click="emit('action', {type: 'reveal'})">{{ t("conversation.botFiles.reveal") }}</Button>
                        </header>

                        <p v-if="props.view.memoriesState.kind === 'loading'" class="bf-pane__note" role="status">{{ t("conversation.botFiles.loading") }}</p>
                        <div v-else-if="props.view.memoriesState.kind === 'failed'" class="bf-pane__note" role="alert">
                            <span>{{ props.view.memoriesState.message }}</span>
                            <Button size="sm" variant="secondary" @click="emit('action', {type: 'retry'})">{{ t("conversation.botFiles.retry") }}</Button>
                        </div>
                        <div v-else-if="memories.length === 0" class="bf-pane__empty" data-bot-files-empty>
                            <span class="i-lucide-book-open bf-pane__empty-icon" aria-hidden="true" />
                            <p class="bf-pane__empty-title">{{ t("conversation.botFiles.memoryEmpty", {name: props.view.bot.name}) }}</p>
                            <p class="bf-pane__empty-hint">{{ t("conversation.botFiles.memoryEmptyHint") }}</p>
                            <Button size="sm" variant="secondary" icon-class="i-lucide-folder-open" data-bot-files-reveal @click="emit('action', {type: 'reveal'})">{{ t("conversation.botFiles.reveal") }}</Button>
                        </div>
                        <p v-else-if="shownMemories.length === 0" class="bf-pane__note">{{ t("conversation.botFiles.noMemoryMatch", {query: query.trim()}) }}</p>
                        <ul v-else class="bf-index">
                            <li v-for="file in shownMemories" :key="file.address" class="bf-row">
                                <button type="button" class="bf-row__open nb-ui-focus-ring-inset" :title="file.path" :data-bot-file-item="file.id" @click="open(file)">
                                    <span class="i-lucide-file-text bf-row__icon" aria-hidden="true" />
                                    <span class="bf-row__body">
                                        <span class="bf-row__top">
                                            <BotFileMatch class="bf-row__title" :text="file.title" :query="query" />
                                            <span class="bf-row__meta">
                                                <span v-if="file.unsaved" class="bf-pane__unsaved">{{ t("conversation.botFiles.unsaved") }}</span>
                                                <template v-if="file.content.kind === 'ready'">
                                                    <span class="bf-row__words">{{ t("conversation.botFiles.words", {total: file.content.words}) }}</span>
                                                    <span v-if="file.content.updated !== null" class="bf-row__time">{{ file.content.updated }}</span>
                                                </template>
                                            </span>
                                        </span>
                                        <BotFileMatch class="bf-row__excerpt" :text="lineOf(file)" :query="query" />
                                    </span>
                                </button>
                                <IconButton
                                    v-if="file.content.kind === 'ready'"
                                    class="bf-row__edit"
                                    size="sm"
                                    icon-class="i-lucide-pencil"
                                    :title="t('conversation.botFiles.edit')"
                                    :aria-label="t('conversation.botFiles.editing', {title: file.title})"
                                    :data-bot-file-edit="file.id"
                                    @click="openAndEdit(file)"
                                />
                            </li>
                        </ul>
                    </section>
                </template>
            </div>
        </div>

        <Transition name="bf-scrim">
            <div v-if="reading" class="bf-pane__scrim" aria-hidden="true" data-bot-files-scrim @click="emit('action', {type: 'open', address: null})" />
        </Transition>
        <Transition name="bf-sheet">
            <BotFileSheet
                v-if="props.view.open !== null"
                :entry="props.view.open"
                :edit="props.view.edit"
                :saved="props.view.saved === props.view.open.address"
                :bot="props.view.bot"
                :files="files"
                :query="query"
                :renderers="props.renderers"
                @action="(action) => emit('action', action)"
            />
        </Transition>
    </section>
</template>

<style scoped>
.bf-pane {
    --radius-control: 12px;
    --radius-button-sm: 8px;
    container: bot-files / inline-size;
    position: relative;
    height: 100%;
    min-height: 0;
    overflow: hidden;
    outline: none;
    background: var(--panel-surface);
    color: var(--text-main);
    font-size: var(--text-sm);
}

.bf-pane__list {
    height: 100%;
    overflow: hidden auto;
    transform-origin: left center;
    transition: transform var(--motion-move) var(--ease-spring), opacity var(--motion-move) var(--ease-spring);
}

/* 抽页滑出时目录退后一点、压暗。 */
.bf-pane__list.is-receded {
    opacity: 0.56;
    transform: translateX(-16px) scale(0.986);
}

.bf-pane__column {
    max-width: 688px;
    margin: 0 auto;
    padding: 28px 36px 56px;
    box-sizing: border-box;
}

.bf-pane__top {
    display: flex;
    align-items: center;
    gap: 10px;
    min-height: 32px;
    margin-bottom: 20px;
}

.bf-pane__heading {
    margin: 0;
    font-family: var(--font-display);
    font-size: 21px;
    font-weight: var(--weight-strong);
    line-height: 1.3;
    white-space: nowrap;
}

.bf-pane__stat {
    padding-top: 4px;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

.bf-pane__search {
    flex: 0 1 212px;
    min-width: 0;
    margin-left: auto;
}

.bf-pane__reminders {
    display: flex;
    align-items: center;
    gap: 8px;
    margin-bottom: 14px;
    padding: 8px 12px;
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--status-warning) 8%, var(--panel-surface));
    font-size: var(--text-xs);
}

.bf-pane__reminder-icon {
    flex-shrink: 0;
    width: 14px;
    height: 14px;
    color: var(--status-warning);
}

.bf-pane__meta,
.bf-row__meta {
    display: flex;
    align-items: baseline;
    gap: 14px;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

.bf-pane__unsaved {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    color: var(--text-secondary);
}

.bf-pane__unsaved::before {
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
    background: var(--status-danger);
    content: "";
}

.bf-pane__note {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 10px;
    margin: 14px 0 0;
    color: var(--text-secondary);
    font-size: 13px;
}

.bf-persona {
    position: relative;
    border: var(--border-w) solid color-mix(in srgb, var(--text-main) 8%, transparent);
    border-radius: 14px;
    background: color-mix(in srgb, var(--bg-subtle) 50%, var(--panel-surface));
    transition: background-color var(--motion-base) var(--ease-layout), border-color var(--motion-base) var(--ease-layout);
}

.bf-persona:hover {
    border-color: color-mix(in srgb, var(--text-main) 13%, transparent);
    background: color-mix(in srgb, var(--bg-subtle) 74%, var(--panel-surface));
}

:root[data-nb-appearance="dark"] .bf-persona {
    background: color-mix(in srgb, var(--bg-hover) 36%, var(--panel-surface));
}

:root[data-nb-appearance="dark"] .bf-persona:hover {
    background: color-mix(in srgb, var(--bg-hover) 52%, var(--panel-surface));
}

.bf-persona__open {
    display: block;
    width: 100%;
    padding: 18px 20px;
    border: 0;
    border-radius: inherit;
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
}

.bf-persona__head {
    display: flex;
    align-items: center;
    gap: 14px;
    padding-right: 96px;
}

.bf-persona__portrait {
    display: flex;
    flex: 0 0 48px;
    align-items: center;
    justify-content: center;
    width: 48px;
    height: 48px;
    border-radius: 12px;
    object-fit: cover;
}

.bf-persona__portrait--none {
    background: var(--bg-hover);
    color: var(--text-muted);
    font-size: 20px;
}

.bf-persona__who {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
}

.bf-persona__name {
    overflow: hidden;
    font-family: var(--font-display);
    font-size: 17.5px;
    font-weight: var(--weight-strong);
    line-height: 1.3;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.bf-persona__kind {
    color: var(--text-secondary);
}

.bf-persona__excerpt {
    display: -webkit-box;
    margin-top: 12px;
    overflow: hidden;
    color: var(--text-secondary);
    font-size: 13.5px;
    line-height: 1.72;
    -webkit-box-orient: vertical;
    -webkit-line-clamp: 2;
}

.bf-persona__edit {
    position: absolute;
    top: 18px;
    right: 18px;
}

.bf-memories {
    margin-top: 28px;
}

.bf-memories__head {
    display: flex;
    align-items: center;
    gap: 9px;
    min-height: 28px;
    margin-bottom: 6px;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

.bf-memories__title {
    margin: 0;
    color: var(--text-secondary);
    font-size: inherit;
    font-weight: var(--weight-medium);
}

.bf-memories__reveal {
    margin-right: -8px;
    margin-left: auto;
}

.bf-index {
    margin: 0 -14px;
    padding: 0;
    list-style: none;
}

.bf-row {
    position: relative;
    border-radius: 12px;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.bf-row + .bf-row::before {
    position: absolute;
    top: 0;
    right: 14px;
    left: 42px;
    height: var(--border-w);
    background: color-mix(in srgb, var(--divider) 72%, transparent);
    content: "";
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.bf-row:is(:hover, :focus-within)::before,
.bf-row:is(:hover, :focus-within) + .bf-row::before {
    opacity: 0;
}

.bf-row:hover {
    background: color-mix(in srgb, var(--text-main) 4%, transparent);
}

.bf-row__open {
    display: flex;
    gap: 13px;
    width: 100%;
    padding: 13px 14px;
    border: 0;
    border-radius: inherit;
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
}

.bf-row__icon {
    flex-shrink: 0;
    width: 15px;
    height: 15px;
    margin-top: 4px;
    color: var(--text-muted);
}

.bf-row__body {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
}

.bf-row__top {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: 14px;
    min-width: 0;
}

.bf-row__title,
.bf-row__excerpt {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.bf-row__title {
    font-family: var(--font-display);
    font-size: 15.5px;
    font-weight: var(--weight-strong);
    line-height: 1.45;
}

.bf-row__excerpt {
    color: var(--text-secondary);
    font-size: 13px;
    line-height: 1.6;
}

.bf-row__meta {
    flex-shrink: 0;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.bf-row__time {
    min-width: 52px;
    text-align: right;
}

.bf-row__edit {
    position: absolute;
    top: 10px;
    right: 10px;
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

/* 悬停时右端的字数与时间让给编辑按钮，行里别的不动；没有悬停的设备两样都不换，点开再编辑。 */
@media (hover: hover) {
    .bf-row:is(:hover, :focus-within) .bf-row__edit {
        opacity: 1;
    }

    .bf-row:is(:hover, :focus-within) .bf-row__meta {
        opacity: 0;
    }
}

@media (hover: none) {
    .bf-row__edit {
        display: none;
    }
}

.bf-pane__empty {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 6px;
    padding: 40px 20px 32px;
    text-align: center;
}

.bf-pane__empty-icon {
    width: 22px;
    height: 22px;
    margin-bottom: 4px;
    color: var(--text-muted);
}

.bf-pane__empty-title {
    margin: 0;
    font-size: 15px;
    font-weight: var(--weight-medium);
}

.bf-pane__empty-hint {
    margin: 0;
    color: var(--text-secondary);
    font-size: 13px;
    line-height: 1.65;
}

.bf-pane__empty :deep(button) {
    margin-top: 10px;
}

.bf-pane__scrim {
    position: absolute;
    inset: 0;
    z-index: 1;
    background: color-mix(in srgb, var(--bg-main) 38%, transparent);
    cursor: pointer;
}

.bf-scrim-enter-active,
.bf-scrim-leave-active {
    transition: opacity var(--motion-base) var(--ease-layout);
}

.bf-sheet-enter-active {
    transition: transform var(--motion-move) var(--ease-spring), opacity var(--motion-base) var(--ease-layout);
}

.bf-sheet-leave-active {
    transition: transform var(--motion-base) var(--ease-dialog-leave), opacity var(--motion-fast) var(--ease-dialog-leave);
}

.bf-scrim-enter-from,
.bf-scrim-leave-to,
.bf-sheet-enter-from,
.bf-sheet-leave-to {
    opacity: 0;
}

.bf-sheet-enter-from {
    transform: translateX(42px);
}

.bf-sheet-leave-to {
    transform: translateX(28px);
}

@media (prefers-reduced-motion: reduce) {
    .bf-pane__list.is-receded,
    .bf-sheet-enter-from,
    .bf-sheet-leave-to {
        transform: none;
    }
}

@container bot-files (max-width: 540px) {
    .bf-pane__column {
        padding: 18px 14px 40px;
    }

    .bf-pane__top {
        flex-wrap: wrap;
        margin-bottom: 14px;
    }

    .bf-pane__search {
        flex: 1 0 100%;
    }

    .bf-persona__open {
        padding: 16px;
    }

    .bf-persona__edit {
        top: 16px;
        right: 14px;
    }

    .bf-index {
        margin: 0 -8px;
    }

    .bf-row__open {
        gap: 10px;
        padding: 12px 8px;
    }

    .bf-row + .bf-row::before {
        right: 8px;
        left: 33px;
    }

    .bf-row__words {
        display: none;
    }
}
</style>
