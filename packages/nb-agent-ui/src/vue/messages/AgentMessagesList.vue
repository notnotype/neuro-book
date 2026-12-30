<script setup lang="ts">
/**
 * Bot 的名单（同名 .md）：三层树（Bot → 聊天 → 派出去的活），Bot 那一行就是它的主聊天。两种放法：浮层里自带常驻搜索框与滚动区；
 * 嵌在会话枢纽里（`embedded`）时是可收起的一段，搜索、滚动都归枢纽。纯受控；搜索词宿主不绑时自己记。
 */
import {computed, nextTick, onBeforeUpdate, onUpdated, ref, shallowRef, watch} from "vue";
import {Button, Collapsible, ContextMenu, IconButton, Popover, Tooltip} from "@notnotype/nb-ui/components";
import type {ContextMenuCloseReason, ContextMenuItem} from "@notnotype/nb-ui/components";

import {formatRowTime} from "../../format";
import type {AgentLocale, AgentViewAction, MessagesAddBot, MessagesContact, MessagesContactSection, MessagesLooseChat, MessagesTreeAction} from "../../types";
import AgentListSearch from "../AgentListSearch.vue";
import AgentListSection from "../AgentListSection.vue";
import AgentSessionRow from "../AgentSessionRow.vue";
import type {AgentSessionRowCrew} from "../AgentSessionRow.vue";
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
    /** 要标出来的那一件活（AgentChatTree）；它的联系人与聊天由宿主展开。 */
    highlightWork?: {readonly sessionId: string; readonly workId: string} | null;
    /** 嵌在会话枢纽里：不画搜索行，自己不滚。 */
    embedded?: boolean;
    /** 只看这一位：树一直展开，段标题不画（枢纽的标题写着它的名字）。 */
    focus?: string | null;
    /** 只看一位时，这一段的操作（新聊天）送到哪里。 */
    toolsTarget?: HTMLElement | null;
}>(), {embedded: false, focus: null, toolsTarget: null, highlightWork: null, chats: () => [], selectedSession: null, locale: undefined, headTarget: null, addBot: null});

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
/** 嵌着时这一段展开着没有。 */
const sectionOpen = defineModel<boolean>("sectionOpen", {default: true});

const {t, locale} = provideAgentText(() => props.locale);

/** 搜索期间用户手动点展开/收起箭头时记临时覆盖，清空搜索或改搜索词后自动复原（B3）。 */
const searchTreeOverride = ref<ReadonlyMap<string, boolean>>(new Map());
watch(query, () => {
    if (searchTreeOverride.value.size > 0) searchTreeOverride.value = new Map();
});

/** 按 Bot 名字或聊天标题筛（大小写不分）；命中 Bot 名时保留全量聊天与原展开态，仅靠聊天命中时自动展开且仍可手动收起。 */
const matching = computed(() => {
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

const shown = computed(() => (props.focus === null
    ? matching.value
    : matching.value.map((section) => ({...section, contacts: section.contacts.filter((contact) => contact.key === props.focus).map((contact) => (contact.tree == null ? contact : {...contact, tree: {...contact.tree, open: true}}))}))));

const shownChats = computed(() => {
    if (props.focus !== null) return [];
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
function crewOf(contact: MessagesContact): AgentSessionRowCrew | null {
    if (contact.tree == null || props.focus !== null) return null;
    const {open} = contact.tree;
    return {open, label: t(open ? "messages.tree.collapse" : "messages.tree.expand", {name: contact.name}), attrs: {"data-messages-tree-toggle": contact.key}};
}
const unreadOf = (contact: MessagesContact): number => contact.unread ?? 0;
const unreadLabelOf = (contact: MessagesContact): string => (unreadOf(contact) > 0 ? t("messages.tree.unreadCount", {count: unreadOf(contact)}) : t("messages.tree.unread"));

/** Bot 那一行就是主聊天。展开着时只说主聊天自己的事，别的几场在下面各说各的；收着时把下面的一并说了。 */
interface ContactFace {
    readonly status: "idle" | "running" | "waiting" | "error";
    readonly lit: boolean;
    readonly unread: boolean;
    readonly current: boolean;
    readonly problem: string;
}
function faceOf(contact: MessagesContact): ContactFace {
    const chosen = contact.key === props.selectedContact;
    const main = contact.tree?.open === true ? contact.tree.chats.find((chat) => chat.main) : undefined;
    if (main === undefined) {
        const waiting = contact.status?.kind === "waiting" || contact.activity === "waiting";
        return {status: waiting ? "waiting" : contact.activity, lit: waiting, unread: unreadOf(contact) > 0 || contact.othersUnread === true, current: chosen, problem: ""};
    }
    const below = (main.works ?? []).some((work) => work.state === "wait");
    return {
        status: main.unavailable !== null ? "error" : main.activity,
        lit: main.unavailable === null && main.activity === "waiting" && !below,
        unread: unreadOf(contact) > 0,
        current: chosen && !contact.tree!.chats.some((chat) => !chat.main && chat.sessionId === props.selectedSession),
        problem: main.unavailable ?? "",
    };
}

const allReady = computed(() => props.sections.every((section) => section.state.kind === "ready"));
const total = computed(() => props.sections.reduce((sum, section) => sum + section.contacts.length, props.chats.length));
const matched = computed(() => shown.value.reduce((sum, section) => sum + section.contacts.length, shownChats.value.length));

/** 嵌着、看全部时画成可收起的一段。 */
const sectioned = computed(() => props.embedded && props.focus === null);
const focused = computed(() => (props.focus === null ? null : contactsByKey.value.get(props.focus) ?? null));

const rootRef = ref<HTMLElement | null>(null);
const searchInputRef = ref<{focus(): void} | null>(null);

function clearSearch(): void {
    query.value = "";
    void nextTick(() => searchInputRef.value?.focus());
}

/** 宿主要聚焦搜索（“+N”展开、命令）：常驻搜索框直接聚焦。 */
function focusSearch(): void {
    void nextTick(() => {
        if (searchInputRef.value !== null) {
            searchInputRef.value.focus();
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
    const scroller = props.embedded ? null : rowsRef.value;
    const item = partOf(key, "row")?.closest<HTMLElement>(".acv-messages-list__item") ?? null;
    if (item === null) return;
    if (scroller === null) {
        item.firstElementChild?.scrollIntoView({block: "nearest", behavior: motionMs("--motion-move") > 0 ? "smooth" : "auto"});
        return;
    }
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
    <div ref="rootRef" class="acv-messages-list" :class="{'is-embedded': props.embedded}" data-messages-list>
        <div v-if="!props.embedded" class="acv-messages-list__top" data-messages-head>
            <AgentListSearch ref="searchInputRef" v-model="query" :placeholder="t('messages.searchAllHint')" :label="t('messages.searchAll')" data-messages-search @keydown="onSearchKeydown">
                <template #suffix>
                    <IconButton v-if="query !== ''" icon-class="i-lucide-x" size="xs" :title="t('messages.searchClear')" :aria-label="t('messages.searchClear')" data-messages-search-close @click="clearSearch" />
                </template>
            </AgentListSearch>
            <Popover v-if="props.addBot !== null" :open="addOpen" side="bottom" align="end" :label="t('messages.addBot')" content-class="acv-add-bot" @update:open="onAddOpen">
                <template #trigger>
                    <IconButton icon-class="i-lucide-plus" size="sm" :aria-label="t('messages.addBot')" :title="t('messages.addBot')" aria-haspopup="dialog" :aria-expanded="addOpen" data-messages-add-bot />
                </template>
                <AgentAddBot :state="props.addBot" :locale="props.locale" @create="emit('add-bot', $event)" @retry="emit('add-bot-open', true)" />
            </Popover>
        </div>
        <component :is="sectioned ? AgentListSection : 'div'" v-bind="sectioned ? {title: t('hub.bots'), count: matched, open: sectionOpen, 'onUpdate:open': (open: boolean) => (sectionOpen = open)} : {class: 'acv-messages-list__page'}" data-messages-page="bot">
            <template v-if="sectioned" #tools>
            <Popover v-if="props.addBot !== null" :open="addOpen" side="bottom" align="end" :label="t('messages.addBot')" content-class="acv-add-bot" @update:open="onAddOpen">
                <template #trigger>
                    <IconButton icon-class="i-lucide-plus" size="xs" :aria-label="t('messages.addBot')" :title="t('messages.addBot')" aria-haspopup="dialog" :aria-expanded="addOpen" data-messages-add-bot />
                </template>
                <AgentAddBot :state="props.addBot" :locale="props.locale" @create="emit('add-bot', $event)" @retry="emit('add-bot-open', true)" />
            </Popover>
            </template>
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
                        >
                            <AgentMessagesChatRow v-if="chat !== null" :chat="chat" :selected="props.selectedSession === chat.id" :now="props.now" :locale="props.locale" @action="emit('chat', $event)" />
                            <template v-if="contact !== null">
                            <AgentSessionRow
                                class="acv-messages-list__own"
                                :class="{'is-menu': menuOpen && menu?.key === contact.key}"
                                strong
                                :title="contact.name"
                                :time="contact.last === null ? '' : formatRowTime(contact.last.at, props.now, locale)"
                                :avatar="avatarOf(contact)"
                                :initial="initial(contact)"
                                :host="contact.host ?? null"
                                :status="faceOf(contact).status"
                                :lit="faceOf(contact).lit"
                                :summary="faceOf(contact).problem || contact.status?.text || contact.last?.text || ''"
                                :unread="faceOf(contact).unread"
                                :unread-label="unreadLabelOf(contact)"
                                :count="unreadOf(contact)"
                                :current="faceOf(contact).current"
                                :crew="crewOf(contact)"
                                :data-messages-contact="contact.key"
                                :data-contact-pinned="isPinned(contact) ? '' : undefined"
                                @click="emit('open-contact', contact.key)"
                                @contextmenu="onRowContextMenu($event, contact.key)"
                                @keydown="onRowKeydown($event, contact.key)"
                                @avatar-error="brokenAvatars.onError(contact.key, $event)"
                                @toggle-crew="toggleTree(contact)"
                            >
                                <template #mark>
                                    <Transition name="acv-messages-pin">
                                        <span v-if="isPinned(contact)" class="i-lucide-pin acv-messages-list__pin" aria-hidden="true" data-messages-pin />
                                    </Transition>
                                    <span v-if="isPinned(contact)" class="sr-only">{{ t("messages.pinned") }}</span>
                                </template>
                                <!-- 与行并列（按钮里不能套按钮），悬停或键盘走到时占时间的位置。 -->
                                <template v-if="hasOps(contact)" #ops>
                                    <Tooltip v-if="contact.tree != null" :text="t('messages.tree.newChat')" side="top">
                                        <IconButton
                                            :icon-class="contact.tree.creating ? 'i-lucide-loader-circle animate-spin' : 'i-lucide-plus'"
                                            size="xs"
                                            :aria-label="t('messages.tree.newChatFor', {name: contact.name})"
                                            :aria-disabled="contact.tree.creating ? 'true' : undefined"
                                            :disabled="contact.tree.creating"
                                            :data-messages-contact-new-chat="contact.key"
                                            :data-chat-new="contact.key"
                                            @click="contact.tree.creating || emit('tree', contact.key, {type: 'chat.create'})"
                                        />
                                    </Tooltip>
                                    <IconButton
                                        v-if="canPin(contact)"
                                        icon-class="i-lucide-ellipsis"
                                        size="xs"
                                        :title="t('messages.more')"
                                        :aria-label="t('messages.more')"
                                        aria-haspopup="menu"
                                        :aria-expanded="menuOpen && menu?.key === contact.key && menu.part === 'more' ? 'true' : 'false'"
                                        :data-messages-contact-more="contact.key"
                                        @click="onMoreClick($event, contact.key)"
                                    />
                                </template>
                            </AgentSessionRow>
                            <p v-if="contact.tree != null && !contact.tree.open && contact.tree.problem !== null" class="acv-messages-list__tree-problem" role="alert" data-chat-tree-problem>{{ contact.tree.problem }}</p>
                            <Collapsible v-if="contact.tree != null" :open="contact.tree.open">
                                <AgentChatTree :name="contact.name" :tree="contact.tree" :selected-session="props.selectedSession" :highlight-work="props.highlightWork" :now="props.now" :locale="props.locale" @action="emit('tree', contact.key, $event)" />
                            </Collapsible>
                            </template>
                        </div>
                    </TransitionGroup>
                </template>
                <p v-if="allReady && total === 0" class="acv-messages-list__empty" data-messages-empty>{{ t("messages.empty") }}</p>
                <p v-else-if="total > 0 && matched === 0" class="acv-messages-list__empty" data-messages-no-match>{{ t("messages.noMatchAll") }}</p>
            </div>
        </component>
        <Teleport v-if="focused !== null && focused.tree != null && props.toolsTarget !== null" :to="props.toolsTarget">
            <IconButton
                :icon-class="focused.tree.creating ? 'i-lucide-loader-circle animate-spin' : 'i-lucide-square-pen'"
                size="xs"
                :title="t('hub.newChatWith', {name: focused.name})"
                :aria-label="t('hub.newChatWith', {name: focused.name})"
                :disabled="focused.tree.creating"
                data-focus-new-chat
                @click="emit('tree', focused.key, {type: 'chat.create'})"
            />
        </Teleport>
        <ContextMenu :open="menuOpen" :x="menu?.x ?? 0" :y="menu?.y ?? 0" :items="menuItems" :anchor="menu?.anchor ?? null" @request-close="onMenuClose" @closed="onMenuClosed" />
    </div>
</template>

<style scoped>
.acv-messages-list {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    font-size: var(--text-sm);
}

.acv-messages-list__top {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: 4px;
    padding: 6px 8px;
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

.acv-messages-list__item {
    position: relative;
}

/* 嵌在枢纽里：高度随内容，滚动、左右留白归外面。 */
.acv-messages-list.is-embedded {
    height: auto;
}

.is-embedded .acv-messages-list__page {
    padding: 4px 8px 10px;
}

.is-embedded .acv-messages-list__rows {
    overflow: visible;
    padding: 0;
}

/* 行换位置的过渡（`TransitionGroup` 的 move-class）；减少动效时令牌为 0，直接换位。 */
.acv-messages-list__item--moving {
    transition: transform var(--motion-move) var(--ease-layout);
}

.acv-messages-list__pin {
    flex-shrink: 0;
    width: 11px;
    height: 11px;
    margin-inline-start: 6px;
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

.acv-messages-list__tree-problem {
    margin: 0 8px 4px 47px;
    color: var(--status-danger);
    font-size: var(--text-xs);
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
