<script setup lang="ts">
/**
 * “消息”视图的名单（同名 .md）：对照定稿 `bot-delegates` 侧栏，上方常驻圆角搜索框（搜 Bot 与聊天），
 * 下面 `Bots` 标题行与加号，再下面是三层树（Bot → 聊天 → 派出去的活）。纯受控；搜索词宿主不绑时自己记。
 */
import {computed, nextTick, onBeforeUpdate, onUpdated, ref, shallowRef, watch} from "vue";
import {Button, Collapsible, ContextMenu, IconButton, Popover, Tooltip} from "@notnotype/nb-ui/components";
import type {ContextMenuCloseReason, ContextMenuItem} from "@notnotype/nb-ui/components";

import {formatListTime} from "../../format";
import type {AgentLocale, AgentViewAction, MessagesAddBot, MessagesContact, MessagesContactSection, MessagesLooseChat, MessagesTreeAction} from "../../types";
import {useBrokenAvatars} from "../broken-avatar";
import {provideAgentText} from "../text";
import AgentAddBot from "./AgentAddBot.vue";
import AgentChatTree from "./AgentChatTree.vue";
import AgentMessagesChatRow from "./AgentMessagesChatRow.vue";

const props = withDefaults(defineProps<{
    sections: readonly MessagesContactSection[];
    /** 不归任何联系人的对话：在第一段里与没置顶的联系人按最近活动混排。 */
    chats?: readonly MessagesLooseChat[];
    selectedContact: string | null;
    /** 聊天区开着的会话：展开着的联系人标它下面的那一场。 */
    selectedSession?: string | null;
    now: number;
    locale?: AgentLocale;
    /** 保留给既有调用方的兼容位；名单顶部已改为常驻搜索框与 `Bots` 标题行，不再拆到侧轨顶行。 */
    headTarget?: HTMLElement | null;
    /** “添一位 Bot”；不给时没有加号。 */
    addBot?: MessagesAddBot | null;
}>(), {chats: () => [], selectedSession: null, locale: undefined, headTarget: null, addBot: null});

const emit = defineEmits<{
    "open-contact": [key: string];
    /** “添一位 Bot”的浮层开或关。 */
    "add-bot-open": [open: boolean];
    /** 用这个预设建一个 bot。 */
    "add-bot": [presetId: string];
    "retry-contacts": [sectionKey: string];
    "escape-search": [];
    /**
     * 置顶菜单里选了“置顶”（true）或“取消置顶”：宿主调置顶、按新次序交回 `sections`，这里不改次序。这次置顶有了结果（成功、失败、
     * 没有变化）时宿主调 `settled`；成功的，调之前新次序已经交回。
     */
    "pin-contact": [key: string, pinned: boolean, settled: () => void];
    /** 联系人下面那一层的动作（AgentChatTree）。 */
    tree: [key: string, action: MessagesTreeAction];
    /** 一场不归联系人的对话的动作（AgentMessagesChatRow）：选中、改名、归档、删除。 */
    chat: [action: AgentViewAction];
}>();

/** bot 页的搜索词：宿主绑了就由宿主记（视图段收起时列表拿掉，搜索词不能跟着丢），不绑时这里记。 */
const query = defineModel<string>("botQuery", {default: ""});

const {t, locale} = provideAgentText(() => props.locale);

/** 搜索期间用户手动点展开/收起箭头时记临时覆盖，清空搜索或改搜索词后自动复原（B3）。 */
const searchTreeOverride = ref<ReadonlyMap<string, boolean>>(new Map());
watch(query, () => {
    if (searchTreeOverride.value.size > 0) searchTreeOverride.value = new Map();
});

/** 按 Bot 名字或聊天标题筛（大小写不分）；命中 Bot 名时保留全量聊天与原展开态，仅靠聊天命中时自动展开且仍可手动收起。 */
const shown = computed(() => {
    const needle = query.value.trim().toLocaleLowerCase();
    if (needle === "") return props.sections;
    return props.sections.map((section) => ({
        ...section,
        contacts: section.contacts.flatMap((contact) => {
            const override = searchTreeOverride.value.get(contact.key);
            if (contact.name.toLocaleLowerCase().includes(needle)) {
                if (contact.tree == null || override === undefined) return [contact];
                return [{...contact, tree: {...contact.tree, open: override}}];
            }
            const tree = contact.tree;
            if (tree == null) return [];
            const matchedChats = tree.chats.filter((chat) => chat.title.toLocaleLowerCase().includes(needle));
            if (matchedChats.length === 0) return [];
            return [{...contact, tree: {...tree, open: override ?? true, chats: matchedChats}}];
        }),
    }));
});

const shownChats = computed(() => {
    const needle = query.value.trim().toLocaleLowerCase();
    return (needle === "" ? [...props.chats] : props.chats.filter((chat) => chat.title.toLocaleLowerCase().includes(needle))).sort((a, b) => b.at - a.at);
});

interface Row {
    readonly key: string;
    readonly contact: MessagesContact | null;
    readonly chat: MessagesLooseChat | null;
}
/** 联系人的次序由宿主排好、不动它；对话插到第一个比它旧的、没置顶的联系人前面。只插在第一段里：别的段只有自己的联系人。 */
const rows = computed(() => new Map(shown.value.map((section, index) => {
    const waiting = index === 0 ? [...shownChats.value] : [];
    const chatRow = (chat: MessagesLooseChat): Row => ({key: `chat:${chat.id}`, contact: null, chat});
    const merged = section.contacts.flatMap((contact): Row[] => {
        const before = isPinned(contact) ? [] : waiting.splice(0, contact.last === null ? waiting.length : waiting.filter((chat) => chat.at > contact.last!.at).length);
        return [...before.map(chatRow), {key: contact.key, contact, chat: null}];
    });
    return [section.key, [...merged, ...waiting.map(chatRow)]] as const;
})));

function toggleTree(contact: MessagesContact): void {
    if (contact.tree == null) return;
    const nextOpen = !contact.tree.open;
    if (query.value.trim() !== "") {
        const next = new Map(searchTreeOverride.value);
        next.set(contact.key, nextOpen);
        searchTreeOverride.value = next;
    }
    emit("tree", contact.key, {type: "tree.toggle", open: nextOpen});
}
const allReady = computed(() => props.sections.every((section) => section.state.kind === "ready"));
const total = computed(() => props.sections.reduce((sum, section) => sum + section.contacts.length, props.chats.length));
const matched = computed(() => shown.value.reduce((sum, section) => sum + section.contacts.length, shownChats.value.length));

const rootRef = ref<HTMLElement | null>(null);
const searchInputRef = ref<HTMLInputElement | null>(null);

function clearSearch(): void {
    query.value = "";
    void nextTick(() => searchInputRef.value?.focus());
}

/** 宿主要聚焦搜索（“+N”展开、命令）：常驻搜索框直接聚焦。 */
function focusSearch(): void {
    void nextTick(() => {
        if (searchInputRef.value !== null) {
            searchInputRef.value.focus();
            searchInputRef.value.select();
            return;
        }
        rowsRef.value?.querySelector<HTMLElement>("[data-messages-contact]")?.focus();
    });
}
defineExpose({focusSearch});

/** 搜索框里的 `Esc`：框里有字先清空，已空时交给宿主（把焦点交回聊天输入框）。 */
function onSearchKeydown(event: KeyboardEvent): void {
    if (event.key !== "Escape" || event.defaultPrevented) return;
    event.preventDefault();
    event.stopPropagation();
    if (query.value !== "") {
        query.value = "";
        return;
    }
    emit("escape-search");
}

/** 加号的浮层开关：受宿主控制（建好、新 bot 出现时宿主关）。 */
const addOpen = computed(() => props.addBot?.open === true);
function onAddOpen(open: boolean): void {
    emit("add-bot-open", open);
}

const initial = (contact: MessagesContact): string => Array.from(contact.name.trim())[0] ?? "?";
/** 取图失败的头像按联系人 key 分开记，规则在 `useBrokenAvatars`。 */
const brokenAvatars = useBrokenAvatars(() => props.sections.flatMap((section) => section.contacts).map((contact) => [contact.key, contact.avatar] as const));
const avatarOf = (contact: MessagesContact): string | null => brokenAvatars.usable(contact.key, contact.avatar);

// ─── 置顶菜单、换位时的焦点与过渡（docs/specs/agent/conversation.md 输出 53 的“置顶入口”“换位时的焦点与过渡”） ───

const isPinned = (contact: MessagesContact): boolean => contact.pinnedAt !== undefined && contact.pinnedAt !== null;
const canPin = (contact: MessagesContact): boolean => contact.pinnable !== false;
const hasOps = (contact: MessagesContact): boolean => canPin(contact) || contact.tree != null;
const contactsByKey = computed(() => new Map(props.sections.flatMap((section) => section.contacts).map((contact) => [contact.key, contact])));

/** 行上的可聚焦元素：行本身与它的“更多”。菜单从哪个打开，关掉后焦点回到哪个；重排时焦点在哪个，排完放回哪个。 */
type RowPart = "row" | "more";
const PART_ATTRIBUTE: Readonly<Record<RowPart, string>> = {row: "data-messages-contact", more: "data-messages-contact-more"};
function partOf(key: string, part: RowPart): HTMLElement | null {
    const attribute = PART_ATTRIBUTE[part];
    return [...(rowsRef.value?.querySelectorAll<HTMLElement>(`[${attribute}]`) ?? [])].find((element) => element.getAttribute(attribute) === key) ?? null;
}
/** 此刻焦点在哪一行的哪个元素上。 */
function focusedPart(): {readonly key: string; readonly part: RowPart} | null {
    const active = document.activeElement;
    if (!(active instanceof HTMLElement) || rowsRef.value?.contains(active) !== true) return null;
    for (const part of ["row", "more"] as const) {
        const key = active.getAttribute(PART_ATTRIBUTE[part]);
        if (key !== null) return {key, part};
    }
    return null;
}

const rowsRef = ref<HTMLElement | null>(null);
/**
 * 菜单开在哪一行、从哪个元素打开；`anchor` 是打开它的“更多”按钮（菜单开着再点它是关）。键在菜单开着时固定，项按这个联系人此刻的置顶状态写。
 * `ContextMenu` 一直挂着、只切 `open`：关掉时它自己播离场过渡，这期间位置与项留着关掉那一刻的（`closingItems`），过渡播完（`closed`）才清。
 */
const menu = ref<{readonly open: boolean; readonly key: string; readonly part: RowPart; readonly x: number; readonly y: number; readonly anchor: HTMLElement | null} | null>(null);
const menuOpen = computed(() => menu.value?.open === true);
const openItems = computed((): ContextMenuItem[] => {
    const contact = menu.value === null ? undefined : contactsByKey.value.get(menu.value.key);
    if (contact === undefined || !canPin(contact)) return [];
    return isPinned(contact)
        ? [{label: t("messages.unpin"), iconClass: "i-lucide-pin-off", action: () => pin(contact.key, false)}]
        : [{label: t("messages.pin"), iconClass: "i-lucide-pin", action: () => pin(contact.key, true)}];
});
/** 离场过渡中画的项：不跟着置顶的结果从“置顶”变成“取消置顶”。 */
const closingItems = shallowRef<ContextMenuItem[]>([]);
const menuItems = computed(() => (menuOpen.value ? openItems.value : closingItems.value));
function closeMenu(): void {
    if (menu.value === null || !menu.value.open) return;
    closingItems.value = openItems.value;
    menu.value = {...menu.value, open: false};
}
function openMenu(at: {readonly key: string; readonly part: RowPart; readonly x: number; readonly y: number; readonly anchor: HTMLElement | null}): void {
    menu.value = {open: true, ...at};
}
/** 离场过渡播完：放掉打开它的按钮。过渡中又打开了的（`open` 为真）不动。 */
function onMenuClosed(): void {
    if (menu.value?.open === false) menu.value = null;
}
watch(() => menuOpen.value && openItems.value.length === 0, (gone) => {
    if (gone) closeMenu();
});

const pinnableKey = (key: string): boolean => {
    const contact = contactsByKey.value.get(key);
    return contact !== undefined && canPin(contact);
};
function onRowContextMenu(event: MouseEvent, key: string): void {
    if (!pinnableKey(key)) return;
    event.preventDefault();
    openMenu({key, part: "row", x: event.clientX, y: event.clientY, anchor: null});
}
function onRowKeydown(event: KeyboardEvent, key: string): void {
    if (event.key !== "ContextMenu" && !(event.key === "F10" && event.shiftKey)) return;
    if (!pinnableKey(key)) return;
    event.preventDefault();
    const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
    openMenu({key, part: "row", x: rect.left + 24, y: rect.bottom, anchor: null});
}
function onMoreClick(event: MouseEvent, key: string): void {
    if (menuOpen.value && menu.value?.key === key && menu.value.part === "more") {
        closeMenu();
        return;
    }
    const button = event.currentTarget as HTMLElement;
    const rect = button.getBoundingClientRect();
    openMenu({key, part: "more", x: rect.left, y: rect.bottom + 4, anchor: button});
}
function onMenuClose(reason: ContextMenuCloseReason): void {
    const opened = menu.value;
    closeMenu();
    if (opened === null || !opened.open || reason === "outside") return;
    void nextTick(() => partOf(opened.key, opened.part)?.focus({preventScroll: true}));
}

let reveal: {readonly key: string; readonly pinned: boolean} | null = null;
function pin(key: string, pinned: boolean): void {
    const asked = {key, pinned};
    reveal = asked;
    emit("pin-contact", key, pinned, () => {
        void nextTick(() => {
            if (reveal === asked) reveal = null;
        });
    });
}

function motionMs(token: string): number {
    const root = rootRef.value;
    if (root === null) return 0;
    const value = getComputedStyle(root).getPropertyValue(token).trim();
    const number = Number.parseFloat(value);
    if (!Number.isFinite(number)) return 0;
    return value.endsWith("ms") ? number : value.endsWith("s") ? number * 1000 : number;
}

function revealRow(key: string): void {
    const scroller = rowsRef.value;
    const item = partOf(key, "row")?.closest<HTMLElement>(".acv-messages-list__item") ?? null;
    if (scroller === null || item === null) return;
    const top = item.offsetTop;
    const bottom = top + (item.firstElementChild as HTMLElement).offsetHeight;
    const padding = Number.parseFloat(getComputedStyle(scroller).paddingTop) || 0;
    const target = top - padding < scroller.scrollTop ? top - padding : bottom + padding > scroller.scrollTop + scroller.clientHeight ? bottom + padding - scroller.clientHeight : null;
    if (target !== null) scroller.scrollTo({top: target, behavior: motionMs("--motion-move") > 0 ? "smooth" : "auto"});
}

const shownKeys = (): string => [...rows.value.values()].flatMap((list) => list.map((row) => row.key)).sort().join("\n");
const anyLast = (): boolean => shown.value.some((section) => section.contacts.some((contact) => contact.last !== null));
let paintedKeys = shownKeys();
let paintedAnyLast = anyLast();
const animateMoves = ref(false);
let focusBeforeUpdate: {readonly key: string; readonly part: RowPart} | null = null;
onBeforeUpdate(() => {
    const keys = shownKeys();
    const last = anyLast();
    animateMoves.value = keys === paintedKeys && query.value.trim() === "" && (paintedAnyLast || !last);
    paintedKeys = keys;
    paintedAnyLast = last;
    focusBeforeUpdate = focusedPart();
});
onUpdated(() => {
    const before = focusBeforeUpdate;
    focusBeforeUpdate = null;
    const active = document.activeElement;
    if (before !== null && (active === null || active === document.body)) partOf(before.key, before.part)?.focus({preventScroll: true});
    if (reveal === null) return;
    const contact = contactsByKey.value.get(reveal.key);
    if (contact === undefined) reveal = null;
    else if (isPinned(contact) === reveal.pinned) {
        reveal = null;
        revealRow(contact.key);
    }
});
</script>

<template>
    <div ref="rootRef" class="acv-messages-list" data-messages-list>
        <div class="acv-messages-list__top" data-messages-head>
            <div class="acv-messages-list__search" data-messages-search>
                <span class="i-lucide-search acv-messages-list__search-icon" aria-hidden="true" />
                <input
                    ref="searchInputRef"
                    v-model="query"
                    type="text"
                    class="acv-messages-list__search-input"
                    :placeholder="t('messages.searchAllHint')"
                    :aria-label="t('messages.searchAll')"
                    @keydown="onSearchKeydown"
                >
                <button
                    v-if="query !== ''"
                    type="button"
                    class="acv-messages-list__search-clear nb-ui-focus-ring-inset"
                    :title="t('messages.searchClear')"
                    :aria-label="t('messages.searchClear')"
                    data-messages-search-close
                    @click="clearSearch"
                >
                    <span class="i-lucide-x" aria-hidden="true" />
                </button>
            </div>
            <div class="acv-messages-list__section-head">
                <span class="acv-messages-list__section-label">{{ t(props.chats.length === 0 ? "messages.botsHeading" : "messages.chatsHeading") }}</span>
                <div class="acv-messages-list__section-actions">
                    <Popover v-if="props.addBot !== null" :open="addOpen" side="bottom" align="end" :label="t('messages.addBot')" content-class="acv-add-bot" @update:open="onAddOpen">
                        <template #trigger>
                            <IconButton icon-class="i-lucide-plus" size="xs" :aria-label="t('messages.addBot')" :title="t('messages.addBot')" aria-haspopup="dialog" :aria-expanded="addOpen" data-messages-add-bot />
                        </template>
                        <AgentAddBot :state="props.addBot" :locale="props.locale" @create="emit('add-bot', $event)" @retry="emit('add-bot-open', true)" />
                    </Popover>
                </div>
            </div>
        </div>
        <div class="acv-messages-list__page" data-messages-page="bot">
            <div ref="rowsRef" class="acv-messages-list__rows">
                <template v-for="section in shown" :key="section.key">
                    <p v-if="section.state.kind === 'loading'" class="acv-messages-list__empty" data-messages-loading>{{ t("messages.loading") }}</p>
                    <div v-else-if="section.state.kind === 'failed'" class="acv-messages-list__failed" role="alert" :data-messages-failed="section.key">
                        <span>{{ section.state.message }}</span>
                        <Button variant="primary" size="sm" :data-messages-retry="section.key" @click="emit('retry-contacts', section.key)">{{ t("messages.retry") }}</Button>
                    </div>
                    <!-- 只有联系人行在 TransitionGroup 里换位置；段的状态块不动。行只换位置，出现与消失不过渡（`css: false`）。 -->
                    <TransitionGroup tag="div" class="acv-messages-list__group" :css="false" :move-class="animateMoves ? 'acv-messages-list__item--moving' : 'acv-messages-list__item--still'">
                        <div
                            v-for="{key, contact, chat} in rows.get(section.key) ?? []"
                            :key="key"
                            class="acv-messages-list__item"
                            :class="contact === null ? undefined : {'is-menu': menuOpen && menu?.key === contact.key, 'has-ops': hasOps(contact), 'has-tree': contact.tree != null, 'is-expanded': contact.tree?.open === true}"
                        >
                            <AgentMessagesChatRow v-if="chat !== null" :chat="chat" :selected="props.selectedSession === chat.id" :now="props.now" :locale="props.locale" @action="emit('chat', $event)" />
                            <template v-if="contact !== null">
                            <div class="acv-messages-list__own">
                                <button
                                    type="button"
                                    class="acv-messages-list__row nb-ui-focus-ring-inset"
                                    :class="{'is-current': contact.key === props.selectedContact && contact.tree?.open !== true, 'is-parent': contact.key === props.selectedContact && contact.tree?.open === true}"
                                    :aria-current="contact.key === props.selectedContact ? 'true' : undefined"
                                    :data-messages-contact="contact.key"
                                    :data-contact-pinned="isPinned(contact) ? '' : undefined"
                                    @click="emit('open-contact', contact.key)"
                                    @contextmenu="onRowContextMenu($event, contact.key)"
                                    @keydown="onRowKeydown($event, contact.key)"
                                >
                                    <span class="acv-messages-list__face">
                                        <img v-if="avatarOf(contact) !== null" :src="avatarOf(contact)!" alt="" class="acv-messages-list__avatar" @error="brokenAvatars.onError(contact.key, $event)">
                                        <span v-else class="acv-messages-list__avatar acv-messages-list__avatar--initial" aria-hidden="true">{{ initial(contact) }}</span>
                                        <Transition name="acv-messages-pin">
                                            <span v-if="contact.othersUnread === true" class="acv-messages-list__others" data-messages-others-unread>
                                                <span class="sr-only">{{ t("messages.tree.unread") }}</span>
                                            </span>
                                        </Transition>
                                    </span>
                                    <span class="acv-messages-list__body">
                                        <span class="acv-messages-list__line acv-messages-list__line--first">
                                            <span class="acv-messages-list__name">{{ contact.name }}</span>
                                            <Transition name="acv-messages-pin">
                                                <span v-if="isPinned(contact)" class="i-lucide-pin acv-messages-list__pin" aria-hidden="true" data-messages-pin />
                                            </Transition>
                                            <span v-if="isPinned(contact)" class="sr-only">{{ t("messages.pinned") }}</span>
                                            <span class="acv-messages-list__meta">
                                                <span v-if="contact.last !== null" class="acv-messages-list__time">{{ formatListTime(contact.last.at, props.now, locale) }}</span>
                                            </span>
                                        </span>
                                        <span class="acv-messages-list__line acv-messages-list__line--second">
                                            <span v-if="contact.status != null" class="acv-messages-list__second" :data-activity="contact.status.kind" data-messages-status>{{ contact.status.text }}</span>
                                            <span v-else-if="contact.last !== null" class="acv-messages-list__second">{{ contact.last.text }}</span>
                                            <span v-else class="acv-messages-list__second acv-messages-list__second--none">{{ t("messages.noMessage") }}</span>
                                            <span v-if="(contact.unread ?? 0) > 0" class="acv-messages-list__unread" data-messages-unread>{{ (contact.unread ?? 0) > 99 ? "99+" : contact.unread }}</span>
                                        </span>
                                    </span>
                                </button>
                                <!-- 与行并列（按钮里不能套按钮）：对齐首行右缘 R - 5px，展开态柔和显露 `+` 与 `v`，悬停/聚焦露出 `…`，不碰第二行摘要与未读徽标。 -->
                                <span v-if="hasOps(contact)" class="acv-messages-list__trail">
                                    <span v-if="canPin(contact)" class="acv-messages-list__op acv-messages-list__op--more">
                                        <IconButton
                                            class="acv-messages-list__more-btn"
                                            icon-class="i-lucide-ellipsis"
                                            size="xs"
                                            :title="t('messages.more')"
                                            :aria-label="t('messages.more')"
                                            aria-haspopup="menu"
                                            :aria-expanded="menuOpen && menu?.key === contact.key && menu.part === 'more' ? 'true' : 'false'"
                                            :data-messages-contact-more="contact.key"
                                            @click="onMoreClick($event, contact.key)"
                                        />
                                    </span>
                                    <span v-if="contact.tree != null" class="acv-messages-list__op acv-messages-list__op--new-chat">
                                        <Tooltip :text="t('messages.tree.newChat')" side="top">
                                            <button
                                                type="button"
                                                class="acv-messages-list__trail-btn nb-ui-focus-ring-inset"
                                                :aria-label="t('messages.tree.newChatFor', {name: contact.name})"
                                                :aria-disabled="contact.tree.creating ? 'true' : undefined"
                                                :disabled="contact.tree.creating"
                                                :data-messages-contact-new-chat="contact.key"
                                                :data-chat-new="contact.key"
                                                @click="contact.tree.creating || emit('tree', contact.key, {type: 'chat.create'})"
                                            >
                                                <span :class="contact.tree.creating ? 'i-lucide-loader-circle animate-spin' : 'i-lucide-plus'" class="acv-messages-list__trail-ico" aria-hidden="true" />
                                            </button>
                                        </Tooltip>
                                    </span>
                                    <button
                                        v-if="contact.tree != null"
                                        type="button"
                                        class="acv-messages-list__chevron acv-messages-list__trail-btn nb-ui-focus-ring-inset"
                                        :class="{'is-open': contact.tree.open}"
                                        :aria-label="t(contact.tree.open ? 'messages.tree.collapse' : 'messages.tree.expand', {name: contact.name})"
                                        :aria-expanded="contact.tree.open"
                                        :data-messages-tree-toggle="contact.key"
                                        @click="toggleTree(contact)"
                                    >
                                        <span class="i-lucide-chevron-right acv-messages-list__chevron-ico" aria-hidden="true" />
                                    </button>
                                </span>
                            </div>
                            <p v-if="contact.tree != null && !contact.tree.open && contact.tree.problem !== null" class="acv-messages-list__tree-problem" role="alert" data-chat-tree-problem>{{ contact.tree.problem }}</p>
                            <Collapsible v-if="contact.tree != null" :open="contact.tree.open">
                                <AgentChatTree :name="contact.name" :tree="contact.tree" :selected-session="props.selectedSession" :now="props.now" :locale="props.locale" @action="emit('tree', contact.key, $event)" />
                            </Collapsible>
                            </template>
                        </div>
                    </TransitionGroup>
                </template>
                <p v-if="allReady && total === 0" class="acv-messages-list__empty" data-messages-empty>{{ t("messages.empty") }}</p>
                <p v-else-if="total > 0 && matched === 0" class="acv-messages-list__empty" data-messages-no-match>{{ t("messages.noMatchAll") }}</p>
            </div>
        </div>
        <ContextMenu :open="menuOpen" :x="menu?.x ?? 0" :y="menu?.y ?? 0" :items="menuItems" :anchor="menu?.anchor ?? null" @request-close="onMenuClose" @closed="onMenuClosed" />
    </div>
</template>

<style scoped>
.acv-messages-list {
    --radius-panel: 12px;
    --radius-menu: 10px;
    --radius-control: 8px;
    --radius-button-md: 8px;
    --radius-button-sm: 6px;
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    font-size: var(--text-sm);
}

.acv-messages-list__top {
    display: flex;
    flex-shrink: 0;
    flex-direction: column;
    gap: 8px;
    padding: 10px 10px 6px;
}

.acv-messages-list__search {
    position: relative;
    display: flex;
    align-items: center;
}

.acv-messages-list__search-icon {
    position: absolute;
    left: 10px;
    width: 14px;
    height: 14px;
    color: var(--text-muted);
    pointer-events: none;
}

/* 无框暖凹槽搜索框（side.webp 画法）：静息安静退后，聚焦再现白底轻描边（P1-4）。 */
.acv-messages-list__search-input {
    width: 100%;
    height: 30px;
    padding: 0 28px 0 30px;
    border: var(--border-w) solid transparent;
    border-radius: var(--radius-button-sm);
    background: color-mix(in srgb, var(--bg-hover) 58%, var(--bg-sidebar));
    color: var(--text-main);
    font-family: inherit;
    font-size: var(--text-sm);
    line-height: 20px;
    transition: background-color var(--motion-fast) var(--ease-layout), border-color var(--motion-fast) var(--ease-layout);
}

.acv-messages-list__search-input::placeholder {
    color: var(--text-muted);
}

.acv-messages-list__search-input:focus {
    outline: none;
    border-color: color-mix(in srgb, var(--accent-main) 34%, var(--border-color));
    background: var(--surface-elevated, var(--panel-surface));
}

.acv-messages-list__search-clear {
    position: absolute;
    right: 3px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    padding: 0;
    border: 0;
    border-radius: var(--radius-tag);
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.acv-messages-list__search-clear:hover {
    background: var(--bg-hover);
    color: var(--text-main);
}

.acv-messages-list__search-clear > span {
    width: 13px;
    height: 13px;
}

.acv-messages-list__section-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    height: 24px;
    padding: 0 4px;
}

.acv-messages-list__section-label {
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    letter-spacing: 0.02em;
    user-select: none;
}

.acv-messages-list__section-actions {
    display: inline-flex;
    align-items: center;
    gap: 2px;
}

.acv-messages-list__page {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
}

/* 定位上下文：置顶后滚进视野按行的 `offsetTop` 算。 */
.acv-messages-list__rows {
    position: relative;
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding: 2px 8px 10px;
}

/* 一行：第 1 层 Bot 块。 */
.acv-messages-list__item {
    position: relative;
    margin-bottom: 4px;
}

/* 行换位置的过渡（`TransitionGroup` 的 move-class）；减少动效时令牌为 0，直接换位。 */
.acv-messages-list__item--moving {
    transition: transform var(--motion-move) var(--ease-layout);
}

.acv-messages-list__own {
    position: relative;
}

.acv-messages-list__row {
    display: flex;
    align-items: center;
    gap: 9px;
    width: 100%;
    padding: 7px 5px 7px 8px;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.acv-messages-list__own:hover .acv-messages-list__row,
.acv-messages-list__item.is-menu .acv-messages-list__row {
    background: color-mix(in srgb, var(--bg-hover) 58%, var(--bg-sidebar));
}

.acv-messages-list__row.is-current {
    background: color-mix(in srgb, var(--bg-hover) 92%, var(--bg-sidebar));
}

.acv-messages-list__own:hover .acv-messages-list__row.is-current {
    background: color-mix(in srgb, var(--bg-hover) 94%, var(--text-main));
}

:root[data-nb-appearance="dark"] .acv-messages-list__own:hover .acv-messages-list__row,
:root[data-nb-appearance="dark"] .acv-messages-list__item.is-menu .acv-messages-list__row {
    background: color-mix(in srgb, var(--bg-hover) 55%, var(--bg-sidebar));
}

:root[data-nb-appearance="dark"] .acv-messages-list__row.is-current {
    background: color-mix(in srgb, var(--bg-hover) 88%, var(--bg-sidebar));
}

:root[data-nb-appearance="dark"] .acv-messages-list__own:hover .acv-messages-list__row.is-current {
    background: color-mix(in srgb, var(--bg-hover) 92%, var(--text-main));
}

/* 展开且当前命中的父 Bot：轻暖托底（比子选中态浅一档），与侧栏融成有呼吸感的活跃组（P1-4）。 */
.acv-messages-list__row.is-parent {
    background: color-mix(in srgb, var(--bg-hover) 42%, var(--bg-sidebar));
}

.acv-messages-list__row.is-parent .acv-messages-list__name {
    font-weight: var(--weight-strong);
}

/* 只有首行（名字 + 时间）给右端折叠箭头让位（26px），静息时 `+` 隐藏不挤偏时间戳，与下方聊天时间列严格对齐（P1-4）。 */
.has-tree .acv-messages-list__line--first {
    padding-inline-end: 26px;
}

.acv-messages-list__face {
    position: relative;
    flex-shrink: 0;
    width: 34px;
    height: 34px;
}

/* 副聊天有新话：头像右下柔和的一点，和主对话的数字徽标分开。 */
.acv-messages-list__others {
    position: absolute;
    right: -1px;
    bottom: -1px;
    width: 9px;
    height: 9px;
    border: 2px solid var(--panel-surface, var(--bg-panel));
    border-radius: var(--radius-pill);
    background: var(--status-warning-accent, var(--status-warning));
}

.acv-messages-list__trail {
    position: absolute;
    top: 4px;
    right: 5px;
    z-index: 2;
    display: inline-flex;
    align-items: center;
    gap: 2px;
    height: 24px;
    border-radius: var(--radius-tag);
    transition: background-color var(--motion-fast) var(--ease-layout), box-shadow var(--motion-fast) var(--ease-layout);
}

.acv-messages-list__trail-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 24px;
    height: 24px;
    padding: 0;
    border: 0;
    border-radius: var(--radius-tag);
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.acv-messages-list__trail-btn:hover:not(:disabled) {
    background: color-mix(in srgb, var(--text-main) 8%, transparent);
    color: var(--text-main);
}

.acv-messages-list__trail-btn:disabled {
    cursor: not-allowed;
    opacity: 0.55;
}

.acv-messages-list__trail-ico {
    width: 13px;
    height: 13px;
}

.acv-messages-list__more-btn {
    border-radius: var(--radius-tag);
    color: var(--text-muted);
}

.acv-messages-list__more-btn:hover {
    background: color-mix(in srgb, var(--text-main) 8%, transparent);
    color: var(--text-main);
}

.acv-messages-list__chevron-ico {
    width: 12px;
    height: 12px;
    transition: transform var(--motion-move) var(--ease-layout);
}

.acv-messages-list__chevron.is-open .acv-messages-list__chevron-ico {
    transform: rotate(90deg);
}

.acv-messages-list__avatar {
    flex-shrink: 0;
    width: 34px;
    height: 34px;
    border: var(--border-w) solid var(--border-color);
    border-radius: calc(var(--radius-control) - 1px);
    background: var(--panel-surface);
    object-fit: cover;
}

.acv-messages-list__avatar--initial {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: var(--bg-subtle);
    color: var(--text-secondary);
    font-weight: var(--weight-strong);
}

.acv-messages-list__body {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
}

.acv-messages-list__line {
    display: flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
    height: 18px;
}

.acv-messages-list__name {
    min-width: 0;
    overflow: hidden;
    color: var(--text-main);
    font-weight: var(--weight-strong);
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 时间靠右：悬停、聚焦这一行或菜单开着时让位给操作按钮组。 */
.acv-messages-list__meta {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 4px;
    margin-inline-start: auto;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.acv-messages-list__time {
    color: var(--text-muted);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
}

.acv-messages-list__pin {
    flex-shrink: 0;
    width: 11px;
    height: 11px;
    color: var(--text-muted);
}

.acv-messages-pin-enter-active,
.acv-messages-pin-leave-active {
    transition: opacity var(--motion-fast);
}

.acv-messages-pin-enter-from,
.acv-messages-pin-leave-to {
    opacity: 0;
}

/*
 * 行尾操作按钮（更多 `…` 与新建聊天 `+`）：
 * - 静息时仅留折叠箭头，时间列与下方聊天严格齐右（P1-4）；
 * - 悬停、键盘聚焦或菜单打开时 `…` 与 `+` 平滑显现，首行时间淡出并附暖色左渐隐衬底防超长名字透底；
 * - 触屏设备（@media (hover: none)）下常显。
 */
.acv-messages-list__op {
    display: inline-flex;
    align-items: center;
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.acv-messages-list__own:hover .acv-messages-list__op,
.acv-messages-list__own:focus-within .acv-messages-list__op,
.acv-messages-list__item.is-menu .acv-messages-list__op {
    opacity: 1;
    pointer-events: auto;
}

.acv-messages-list__own:hover .acv-messages-list__trail,
.acv-messages-list__own:focus-within .acv-messages-list__trail,
.acv-messages-list__item.is-menu .acv-messages-list__trail {
    background: color-mix(in srgb, var(--bg-hover) 58%, var(--bg-sidebar));
    box-shadow: -10px 0 10px color-mix(in srgb, var(--bg-hover) 58%, var(--bg-sidebar));
}

:root[data-nb-appearance="dark"] .acv-messages-list__own:hover .acv-messages-list__trail,
:root[data-nb-appearance="dark"] .acv-messages-list__own:focus-within .acv-messages-list__trail,
:root[data-nb-appearance="dark"] .acv-messages-list__item.is-menu .acv-messages-list__trail {
    background: color-mix(in srgb, var(--bg-hover) 55%, var(--bg-sidebar));
    box-shadow: -10px 0 10px color-mix(in srgb, var(--bg-hover) 55%, var(--bg-sidebar));
}

.acv-messages-list__own:has(.acv-messages-list__row.is-current):hover .acv-messages-list__trail,
.acv-messages-list__own:has(.acv-messages-list__row.is-current):focus-within .acv-messages-list__trail {
    background: color-mix(in srgb, var(--bg-hover) 94%, var(--text-main));
    box-shadow: -10px 0 10px color-mix(in srgb, var(--bg-hover) 94%, var(--text-main));
}

:root[data-nb-appearance="dark"] .acv-messages-list__own:has(.acv-messages-list__row.is-current):hover .acv-messages-list__trail,
:root[data-nb-appearance="dark"] .acv-messages-list__own:has(.acv-messages-list__row.is-current):focus-within .acv-messages-list__trail {
    background: color-mix(in srgb, var(--bg-hover) 92%, var(--text-main));
    box-shadow: -10px 0 10px color-mix(in srgb, var(--bg-hover) 92%, var(--text-main));
}

.has-ops > .acv-messages-list__own:hover .acv-messages-list__meta,
.has-ops > .acv-messages-list__own:focus-within .acv-messages-list__meta,
.acv-messages-list__item.is-menu .acv-messages-list__meta {
    opacity: 0;
}

@media (hover: none) {
    .acv-messages-list__op {
        opacity: 1;
        pointer-events: auto;
    }

    .acv-messages-list__item.has-ops .acv-messages-list__meta {
        opacity: 0;
    }
}

.acv-messages-list__tree-problem {
    margin: 2px 8px 4px 22px;
    color: var(--status-danger);
    font-size: var(--text-xs);
}

.acv-messages-list__second {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.acv-messages-list__second--none {
    color: var(--text-muted);
}

.acv-messages-list__second[data-activity="running"] {
    color: var(--text-secondary);
}

.acv-messages-list__second[data-activity="waiting"] {
    color: var(--status-warning);
    font-weight: var(--weight-medium);
}

.acv-messages-list__unread {
    flex-shrink: 0;
    min-width: 17px;
    height: 17px;
    padding: 0 5px;
    border-radius: var(--radius-pill);
    background: var(--accent-main);
    color: var(--text-inverse);
    font-size: var(--text-2xs);
    font-weight: var(--weight-strong);
    font-variant-numeric: tabular-nums;
    line-height: 17px;
    text-align: center;
}

.acv-messages-list__empty {
    margin: 0;
    padding: 18px 8px;
    color: var(--text-muted);
    font-size: var(--text-xs);
    text-align: center;
}

.acv-messages-list__failed {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 8px;
    padding: 16px 8px;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    text-align: center;
}
</style>
