<script setup lang="ts">
/**
 * 会话枢纽（同名 .md，docs/specs/agent/conversation.md 输出 82）：左边一个滚动区放 Bot 与普通会话两份名单，右缘一条窄轨换看哪些。
 * 名单由宿主经插槽给，这里只管看哪些、搜索框与窄轨；标题和操作送进宿主给的面板头，没有面板头时画在自己顶上。
 */
import {computed, nextTick, ref, watch} from "vue";
import {DropdownMenu, IconButton, Tooltip} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";

import type {AgentHubScope, AgentLocale, MessagesContact} from "../types";
import AgentListSearch from "./AgentListSearch.vue";
import {useBrokenAvatars} from "./broken-avatar";
import {provideAgentText} from "./text";

const props = withDefaults(defineProps<{
    contacts: readonly MessagesContact[];
    /** 普通会话里有没有在等用户的、没看过的。 */
    plain: {readonly waiting: boolean; readonly unread: boolean};
    /** 面板头的标题格与右端格；不给时自己画一行。 */
    head?: {readonly title: HTMLElement; readonly end: HTMLElement} | null;
    /** 能不能添 Bot：不能时“新建”里没有这一项。 */
    canAddBot?: boolean;
    locale?: AgentLocale;
}>(), {head: null, canAddBot: false, locale: undefined});

const emit = defineEmits<{
    "new-session": [];
    "new-chat": [key: string];
    "add-bot": [];
}>();
defineSlots<{
    /** `tools` 是只看一样时放那一份名单操作的地方。 */
    default?(slot: {scope: AgentHubScope; tools: HTMLElement | null}): unknown;
}>();

const scope = defineModel<AgentHubScope>("scope", {default: () => ({kind: "all"})});
const query = defineModel<string>("query", {default: ""});

const {t, locale} = provideAgentText(() => props.locale);

// ─── 窄轨 ────────────────────────────────────────────────────────────────

interface Stop {
    readonly id: string;
    readonly scope: AgentHubScope;
    readonly label: string;
    readonly contact: MessagesContact | null;
    readonly icon: string;
    readonly state: "waiting" | "unread" | null;
}
const stateOf = (waiting: boolean, unread: boolean): Stop["state"] => (waiting ? "waiting" : unread ? "unread" : null);
const stops = computed((): Stop[] => [
    {id: "all", scope: {kind: "all"}, label: t("hub.all"), contact: null, icon: "i-lucide-layers", state: null},
    {id: "plain", scope: {kind: "plain"}, label: t("hub.plain"), contact: null, icon: "i-lucide-messages-square", state: stateOf(props.plain.waiting, props.plain.unread)},
    ...props.contacts.map((contact): Stop => ({
        id: `bot:${contact.key}`, scope: {kind: "bot", key: contact.key}, label: contact.name, contact, icon: "",
        state: stateOf(contact.activity === "waiting" || contact.status?.kind === "waiting", (contact.unread ?? 0) > 0 || contact.othersUnread === true),
    })),
]);
const idOf = (value: AgentHubScope): string => (value.kind === "bot" ? `bot:${value.key}` : value.kind);
const at = computed(() => Math.max(0, stops.value.findIndex((stop) => stop.id === idOf(scope.value))));
const focusedBot = computed(() => (scope.value.kind === "bot" ? props.contacts.find((contact) => contact.key === (scope.value as {key: string}).key) ?? null : null));
// 正看着的那位 Bot 没了（删掉、插件停用）：回到全部，不留一片空白。名单还没读到时是空的，不算没了。
watch(() => scope.value.kind === "bot" && props.contacts.length > 0 && focusedBot.value === null, (gone) => {
    if (gone) scope.value = {kind: "all"};
}, {immediate: true});

const STEP = 38;
/** 前两格与头像之间空一段。 */
const GAP = 10;
const topOf = (index: number): number => index * STEP + (index >= 2 ? GAP : 0);

const labelOf = (stop: Stop): string => (stop.state === null ? stop.label : t("hub.itemState", {name: stop.label, state: t(`hub.${stop.state}`)}));
const avatars = useBrokenAvatars(() => props.contacts.map((contact) => [contact.key, contact.avatar] as const));
const initialOf = (contact: MessagesContact): string => Array.from(contact.name.trim())[0] ?? "?";

const railRef = ref<HTMLElement | null>(null);
function pick(stop: Stop): void {
    if (idOf(scope.value) !== stop.id) scope.value = stop.scope;
}
function onRailKeydown(event: KeyboardEvent): void {
    const move = {ArrowDown: at.value + 1, ArrowUp: at.value - 1, Home: 0, End: stops.value.length - 1}[event.key];
    const next = move === undefined ? undefined : stops.value[move];
    if (next === undefined) return;
    event.preventDefault();
    pick(next);
    void nextTick(() => railRef.value?.querySelector<HTMLElement>("[aria-selected='true']")?.focus());
}

const createItems = computed((): DropdownMenuItemData[] => [
    ...(focusedBot.value === null || focusedBot.value.tree == null ? [] : [{id: "chat", label: t("hub.newChatWith", {name: focusedBot.value.name}), iconClass: "i-lucide-message-circle-plus"}]),
    {id: "session", label: t("hub.newSession"), iconClass: "i-lucide-square-pen"},
    ...(props.canAddBot ? [{id: "bot", label: t("hub.addBot"), iconClass: "i-lucide-bot"}] : []),
]);
function onCreate(id: string): void {
    if (id === "session") emit("new-session");
    else if (id === "bot") emit("add-bot");
    else if (focusedBot.value !== null) emit("new-chat", focusedBot.value.key);
}

// ─── 标题与搜索 ───────────────────────────────────────────────────────────

const title = computed(() => stops.value[at.value]!.label);
const ownTitle = ref<HTMLElement | null>(null);
const ownEnd = ref<HTMLElement | null>(null);
const toolsRef = ref<HTMLElement | null>(null);
const target = computed(() => props.head ?? (ownTitle.value === null || ownEnd.value === null ? null : {title: ownTitle.value, end: ownEnd.value}));

const searching = ref(query.value !== "");
const searchRef = ref<{focus(): void} | null>(null);
const searchButton = ref<{$el: unknown} | null>(null);
/** 打开搜索并聚焦；宿主的命令也调它。 */
function openSearch(): void {
    searching.value = true;
    void nextTick(() => searchRef.value?.focus());
}
function closeSearch(back: boolean): void {
    query.value = "";
    searching.value = false;
    if (back) void nextTick(() => (searchButton.value?.$el as HTMLElement | null | undefined)?.focus?.());
}
function onSearchKeydown(event: KeyboardEvent): void {
    if (event.key !== "Escape" || event.isComposing || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    if (query.value !== "") query.value = "";
    else closeSearch(true);
}
/** 没写字就走开：自己收回去。 */
function onSearchBlur(event: FocusEvent): void {
    if (query.value === "" && !(event.currentTarget as HTMLElement).contains(event.relatedTarget as Node | null)) searching.value = false;
}
defineExpose({openSearch});
</script>

<template>
    <div class="acv-hub" data-session-hub :data-hub-scope="idOf(scope)">
        <div class="acv-hub__main">
            <div v-if="props.head === null" class="acv-hub__head">
                <span ref="ownTitle" class="acv-hub__head-title" />
                <span ref="ownEnd" class="acv-hub__head-end" />
            </div>
            <Teleport v-if="target !== null" :to="target.title"><span class="acv-hub__title" data-hub-title>{{ title }}</span></Teleport>
            <Teleport v-if="target !== null" :to="target.end">
                <span ref="toolsRef" class="acv-hub__tools" />
                <IconButton ref="searchButton" icon-class="i-lucide-search" size="xs" :title="t('hub.search')" :aria-label="t('hub.search')" :aria-expanded="searching" data-hub-search-open @click="openSearch" />
                <Transition name="acv-hub-search">
                    <div v-if="searching" class="acv-hub__search" @focusout="onSearchBlur">
                        <AgentListSearch ref="searchRef" v-model="query" :placeholder="t('hub.searchHint')" :label="t('hub.search')" data-panel-search data-hub-search @keydown="onSearchKeydown">
                            <template #suffix>
                                <IconButton icon-class="i-lucide-x" size="xs" :title="t('hub.searchClose')" :aria-label="t('hub.searchClose')" data-hub-search-close @click="closeSearch(true)" />
                            </template>
                        </AgentListSearch>
                    </div>
                </Transition>
            </Teleport>
            <div class="acv-hub__scroll nb-ui-scrollbar-thin">
                <div :key="idOf(scope)" class="acv-hub__page" role="tabpanel" :aria-label="title">
                    <slot :scope="scope" :tools="toolsRef" />
                </div>
            </div>
        </div>
        <div class="acv-hub__rail" :lang="locale">
            <div ref="railRef" class="acv-hub__stops" role="tablist" aria-orientation="vertical" :aria-label="t('hub.scopes')" data-hub-rail @keydown="onRailKeydown">
                <span class="acv-hub__plate" :style="{transform: `translateY(${String(topOf(at))}px)`}" aria-hidden="true" />
                <template v-for="(stop, index) in stops" :key="stop.id">
                    <Tooltip :text="labelOf(stop)" side="left">
                        <button
                            type="button"
                            role="tab"
                            class="acv-hub__stop nb-ui-focus-ring-inset"
                            :class="{'is-on': index === at, 'is-first-bot': index === 2}"
                            :aria-selected="index === at"
                            :aria-label="labelOf(stop)"
                            :tabindex="index === at ? 0 : -1"
                            :data-hub-stop="stop.id"
                            :data-hub-state="stop.state ?? undefined"
                            @click="pick(stop)"
                        >
                            <span class="acv-hub__face">
                                <template v-if="stop.contact !== null">
                                    <img v-if="avatars.usable(stop.contact.key, stop.contact.avatar) !== null" :src="stop.contact.avatar" alt="" class="acv-hub__avatar" @error="avatars.onError(stop.contact.key, $event)">
                                    <span v-else class="acv-hub__avatar acv-hub__initial" aria-hidden="true">{{ initialOf(stop.contact) }}</span>
                                </template>
                                <span v-else :class="stop.icon" class="acv-hub__icon" aria-hidden="true" />
                                <Transition name="acv-hub-dot"><span v-if="stop.state !== null" class="acv-hub__dot" aria-hidden="true" /></Transition>
                            </span>
                        </button>
                    </Tooltip>
                </template>
            </div>
            <DropdownMenu :items="createItems" side="left" align="end" @select="onCreate">
                <IconButton class="acv-hub__create" icon-class="i-lucide-plus" size="sm" :title="t('hub.create')" :aria-label="t('hub.create')" data-hub-create />
            </DropdownMenu>
        </div>
    </div>
</template>

<style scoped>
.acv-hub {
    --acv-hub-paper: var(--panel-surface, var(--bg-panel));
    --acv-hub-ground: color-mix(in srgb, var(--text-main) 5%, var(--acv-hub-paper));
    display: flex;
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
    color: var(--text-main);
    font-size: var(--text-sm);
}

.acv-hub__main {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-width: 0;
}

.acv-hub__head {
    position: relative;
    display: flex;
    flex-shrink: 0;
    align-items: center;
    height: 36px;
    padding-inline: 13px 8px;
    container-type: inline-size;
}

.acv-hub__head-title {
    flex: 1;
    min-width: 0;
}

.acv-hub__head-end {
    position: relative;
    display: inline-flex;
}

.acv-hub__title {
    display: block;
    min-width: 0;
    overflow: hidden;
    font-weight: var(--weight-strong);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.acv-hub__tools {
    display: inline-flex;
    align-items: center;
    gap: 2px;
}

/* 从放大镜那里往左滑开，盖住整条头，不把标题挤走；`100cqi` 是头的宽。 */
.acv-hub__search {
    position: absolute;
    top: 50%;
    right: 0;
    z-index: 3;
    display: flex;
    width: 100cqi;
    background: var(--panel-surface, var(--bg-panel));
    transform: translateY(-50%);
    clip-path: inset(-4px);
}

.acv-hub__search :deep(.acv-search) {
    height: 28px;
}

.acv-hub-search-enter-active {
    transition: clip-path var(--motion-move) var(--ease-layout), opacity var(--motion-fast) var(--ease-layout);
}

.acv-hub-search-leave-active {
    transition: clip-path var(--motion-base) var(--ease-layout), opacity var(--motion-base) var(--ease-layout);
}

.acv-hub-search-enter-from,
.acv-hub-search-leave-to {
    clip-path: inset(-4px -4px -4px calc(100% - 28px));
    opacity: 0;
}

.acv-hub__scroll {
    flex: 1;
    min-height: 0;
    overflow: hidden auto;
}

/* 换看哪些时新的一页轻轻落定；旧的直接换掉，不留重影。 */
.acv-hub__page {
    min-height: 100%;
    animation: acv-hub-page var(--motion-base) var(--ease-layout);
}

@keyframes acv-hub-page {
    from {
        opacity: 0;
        transform: translateX(-5px);
    }
}

/* 窄轨在最右缘，比名单深一点；选中的那一格是名单的纸往右伸出来的一块。 */
.acv-hub__rail {
    display: flex;
    flex: 0 0 44px;
    flex-direction: column;
    align-items: center;
    background: var(--acv-hub-ground);
}

.acv-hub__stops {
    position: relative;
    flex: 0 1 auto;
    width: 100%;
    min-height: 0;
    padding-block: 8px;
    overflow: hidden auto;
    scrollbar-width: none;
}

.acv-hub__stops::-webkit-scrollbar {
    display: none;
}

.acv-hub__plate {
    --acv-hub-bite: 8px;
    position: absolute;
    top: 8px;
    left: 0;
    width: 39px;
    height: 36px;
    border-radius: 0 11px 11px 0;
    background: var(--acv-hub-paper);
    transition: transform var(--motion-move) var(--ease-layout);
}

/* 与纸相接的上下两角反着圆，像一块连着的纸。 */
.acv-hub__plate::before,
.acv-hub__plate::after {
    position: absolute;
    left: 0;
    width: var(--acv-hub-bite);
    height: var(--acv-hub-bite);
    content: "";
}

.acv-hub__plate::before {
    bottom: 100%;
    background: radial-gradient(circle at 100% 0, transparent calc(var(--acv-hub-bite) - 0.5px), var(--acv-hub-paper) var(--acv-hub-bite));
}

.acv-hub__plate::after {
    top: 100%;
    background: radial-gradient(circle at 100% 100%, transparent calc(var(--acv-hub-bite) - 0.5px), var(--acv-hub-paper) var(--acv-hub-bite));
}

.acv-hub__stop {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 40px;
    height: 36px;
    margin: 0 0 2px;
    padding: 0;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: var(--text-muted);
    cursor: pointer;
    transition: color var(--motion-fast) var(--ease-layout);
}

.acv-hub__stop.is-first-bot {
    margin-top: 10px;
}

.acv-hub__stop:hover,
.acv-hub__stop.is-on {
    color: var(--text-main);
}

.acv-hub__face {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 26px;
    height: 26px;
    transition: transform var(--motion-fast) var(--ease-layout);
}

.acv-hub__stop:hover .acv-hub__face {
    transform: scale(1.06);
}

/* 等用户：头像外面一圈散开的暖光，不铺底。 */
.acv-hub__face::before {
    position: absolute;
    inset: -7px;
    border-radius: 50%;
    background: radial-gradient(closest-side, color-mix(in srgb, var(--acv-hub-ember) 30%, transparent), transparent);
    content: "";
    opacity: 0;
    transition: opacity var(--motion-base) var(--ease-layout);
}

.acv-hub__stop {
    --acv-hub-ember: oklch(from var(--status-warning-accent, var(--status-warning)) max(l, 0.7) c max(h, 62));
}

.acv-hub__stop[data-hub-state="waiting"] .acv-hub__face::before {
    opacity: 1;
}

.acv-hub__icon {
    position: relative;
    width: 17px;
    height: 17px;
}

.acv-hub__avatar {
    position: relative;
    width: 26px;
    height: 26px;
    border-radius: 8px;
    object-fit: cover;
}

.acv-hub__initial {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: color-mix(in srgb, var(--text-main) 9%, var(--acv-hub-paper));
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
}

.acv-hub__dot {
    position: absolute;
    top: -2px;
    right: -2px;
    width: 7px;
    height: 7px;
    border-radius: var(--radius-pill);
    background: var(--accent-main);
    box-shadow: 0 0 0 2px var(--acv-hub-ground);
    transition: box-shadow var(--motion-move) var(--ease-layout);
}

.is-on .acv-hub__dot {
    box-shadow: 0 0 0 2px var(--acv-hub-paper);
}

[data-hub-state="waiting"] .acv-hub__dot {
    background: var(--acv-hub-ember);
}

.acv-hub-dot-enter-active,
.acv-hub-dot-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.acv-hub-dot-enter-from,
.acv-hub-dot-leave-to {
    opacity: 0;
}

.acv-hub__create {
    margin-block: auto 8px;
    color: var(--text-muted);
}

@media (prefers-reduced-motion: reduce) {
    .acv-hub__page {
        animation: none;
    }

    .acv-hub__stop:hover .acv-hub__face {
        transform: none;
    }
}
</style>
