<script setup lang="ts">
/**
 * “消息”视图的列表（同名 .md）：bot、会话两页，底部是切页的导航（docs/specs/agent/conversation.md 输出 57 的“展开”）。bot 一页是联系人，
 * 会话一页是宿主经插槽给的会话面板。纯受控；bot 页的搜索词宿主不绑时自己记。
 */
import {computed, nextTick, onBeforeUpdate, onUpdated, ref, shallowRef, watch} from "vue";
import {Badge, Button, ContextMenu, IconButton, Input} from "@notnotype/nb-ui/components";
import type {ContextMenuCloseReason, ContextMenuItem} from "@notnotype/nb-ui/components";

import {formatListTime} from "../../format";
import type {AgentLocale, MessagesContact, MessagesContactSection} from "../../types";
import {provideAgentText} from "../text";

const props = withDefaults(defineProps<{
    tab: "bot" | "sessions";
    sections: readonly MessagesContactSection[];
    selectedContact: string | null;
    now: number;
    locale?: AgentLocale;
}>(), {locale: undefined});

const emit = defineEmits<{
    "update:tab": [tab: "bot" | "sessions"];
    "open-contact": [key: string];
    "retry-contacts": [sectionKey: string];
    "escape-search": [];
    /**
     * 置顶菜单里选了“置顶”（true）或“取消置顶”：宿主调置顶、按新次序交回 `sections`，这里不改次序。这次置顶有了结果（成功、失败、
     * 没有变化）时宿主调 `settled`；成功的，调之前新次序已经交回。
     */
    "pin-contact": [key: string, pinned: boolean, settled: () => void];
}>();

/** bot 页的搜索词：宿主绑了就由宿主记（视图段收起时列表拿掉，搜索词不能跟着丢），不绑时这里记。 */
const query = defineModel<string>("botQuery", {default: ""});

defineSlots<{sessions(): unknown}>();

const {t, locale} = provideAgentText(() => props.locale);

/** 每个挂上的列表一组面板 id：标签的 `aria-controls` 与面板的 `aria-labelledby` 对上。 */
const ids = `acv-messages-${Math.random().toString(36).slice(2, 8)}`;

const unreadTotal = computed(() => props.sections.reduce((sum, section) => sum + section.contacts.reduce((inner, contact) => inner + (contact.unread ?? 0), 0), 0));
const anyWaiting = computed(() => props.sections.some((section) => section.contacts.some((contact) => contact.activity === "waiting")));

/** 按名字筛（大小写不分）；段的状态照旧画。 */
const shown = computed(() => {
    const needle = query.value.trim().toLocaleLowerCase();
    return props.sections.map((section) => ({...section, contacts: needle === "" ? section.contacts : section.contacts.filter((contact) => contact.name.toLocaleLowerCase().includes(needle))}));
});
const allReady = computed(() => props.sections.every((section) => section.state.kind === "ready"));
const tabs = computed(() => [
    {value: "bot" as const, label: t("messages.tabBot"), icon: "i-lucide-bot", id: `${ids}-tab-bot`, controls: `${ids}-page-bot`},
    {value: "sessions" as const, label: t("messages.tabSessions"), icon: "i-lucide-history", id: `${ids}-tab-sessions`, controls: `${ids}-page-sessions`},
]);
/** 导航项的读屏名：Bot 一项带上未读合计或“等你处理”（角标本身对读屏藏着）。 */
function navLabel(item: {readonly value: "bot" | "sessions"; readonly label: string}): string | undefined {
    if (item.value !== "bot") return undefined;
    if (anyWaiting.value) return t("messages.contactWaiting", {name: item.label});
    return unreadTotal.value > 0 ? t("messages.contactUnread", {name: item.label, count: unreadTotal.value}) : undefined;
}
const tablistRef = ref<HTMLElement | null>(null);
/** 刚换到的那一页：只有它淡入一次。挂在常驻样式上的话，外框每次显示列表（展开侧轨）当前页都会再淡入。 */
const entering = ref<"bot" | "sessions" | null>(null);
watch(() => props.tab, (tab) => {
    entering.value = tab;
});

/** 方向键、Home、End 换页并把焦点带过去（tablist 的约定：移到哪个就选中哪个）。 */
function onTabKeydown(event: KeyboardEvent): void {
    const index = tabs.value.findIndex((item) => item.value === props.tab);
    const last = tabs.value.length - 1;
    const next = event.key === "ArrowRight" ? (index === last ? 0 : index + 1) : event.key === "ArrowLeft" ? (index === 0 ? last : index - 1) : event.key === "Home" ? 0 : event.key === "End" ? last : null;
    if (next === null) return;
    event.preventDefault();
    const target = tabs.value[next]!;
    if (target.value !== props.tab) emit("update:tab", target.value);
    void nextTick(() => tablistRef.value?.querySelector<HTMLElement>(`#${target.id}`)?.focus());
}
const total = computed(() => props.sections.reduce((sum, section) => sum + section.contacts.length, 0));
const matched = computed(() => shown.value.reduce((sum, section) => sum + section.contacts.length, 0));

const rootRef = ref<HTMLElement | null>(null);

/** 这一页的搜索框：bot 页是自己的，会话页是插槽里会话面板的第一个输入框。 */
function searchOf(page: "bot" | "sessions"): HTMLInputElement | null {
    return rootRef.value?.querySelector<HTMLInputElement>(`[data-messages-page="${page}"] input`) ?? null;
}

defineExpose({focusSearch: (page: "bot" | "sessions") => searchOf(page)?.focus()});

/**
 * 搜索框里的 `Esc`（两页一样）：框里有字先清空，已空时交给宿主（把焦点交回聊天输入框）。会话页的搜索词在宿主，清空是在框上发一次 `input`，
 * 走它自己的 `v-model`，和用户删字一样。
 */
function onSearchKeydown(event: KeyboardEvent): void {
    const input = event.target;
    if (event.key !== "Escape" || event.defaultPrevented || !(input instanceof HTMLInputElement) || (input !== searchOf("bot") && input !== searchOf("sessions"))) return;
    event.preventDefault();
    event.stopPropagation();
    if (input.value !== "") {
        input.value = "";
        input.dispatchEvent(new Event("input", {bubbles: true}));
        return;
    }
    emit("escape-search");
}

const initial = (contact: MessagesContact): string => Array.from(contact.name.trim())[0] ?? "?";
/**
 * 取图失败的头像：联系人 key → 失败的那个地址。失败只算那一次加载：联系人的地址换了就拿掉，之后换回同一个地址（头像地址按内容定，
 * 恢复预设头像时会回到原来那个）照样重新取。
 */
const brokenAvatars = ref<ReadonlyMap<string, string>>(new Map());
const avatarOf = (contact: MessagesContact): string | null => (contact.avatar !== undefined && brokenAvatars.value.get(contact.key) !== contact.avatar ? contact.avatar : null);
/** 记出错的那个 `<img>` 的地址：出错晚于地址换掉才到时，它不是联系人此刻的头像，不记。 */
function markBroken(contact: MessagesContact, event: Event): void {
    const src = (event.target as HTMLImageElement).getAttribute("src");
    if (src === null || src !== contact.avatar) return;
    brokenAvatars.value = new Map([...brokenAvatars.value, [contact.key, src]]);
}
// getter 交回拼好的字符串：只在某个联系人的地址真变了时才跑。
watch(() => props.sections.flatMap((section) => section.contacts).map((contact) => `${contact.key}\n${contact.avatar ?? ""}`).join("\n"), () => {
    const current = new Map(props.sections.flatMap((section) => section.contacts).map((contact) => [contact.key, contact.avatar]));
    const kept = [...brokenAvatars.value].filter(([key, src]) => current.get(key) === src);
    if (kept.length !== brokenAvatars.value.size) brokenAvatars.value = new Map(kept);
});

// ─── 置顶菜单、换位时的焦点与过渡（docs/specs/agent/conversation.md 输出 53 的“置顶入口”“换位时的焦点与过渡”） ───

const isPinned = (contact: MessagesContact): boolean => contact.pinnedAt !== undefined && contact.pinnedAt !== null;
const canPin = (contact: MessagesContact): boolean => contact.pinnable !== false;
const contactsByKey = computed(() => new Map(props.sections.flatMap((section) => section.contacts).map((contact) => [contact.key, contact])));

/** 行上的两个可聚焦元素：行本身与它的“更多”。菜单从哪个打开，关掉后焦点回到哪个；重排时焦点在哪个，排完放回哪个。 */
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
// 菜单开着时联系人没了（被删、宿主换了列表）或变成不能置顶：没有可选的项，关掉。
watch(() => menuOpen.value && openItems.value.length === 0, (gone) => {
    if (gone) closeMenu();
});

/** 不能置顶的行没有菜单：右键留给浏览器，按键不拦。 */
const pinnableKey = (key: string): boolean => {
    const contact = contactsByKey.value.get(key);
    return contact !== undefined && canPin(contact);
};
function onRowContextMenu(event: MouseEvent, key: string): void {
    if (!pinnableKey(key)) return;
    event.preventDefault();
    openMenu({key, part: "row", x: event.clientX, y: event.clientY, anchor: null});
}
/** 行上的 `ContextMenu` 键与 Shift+F10：菜单开在行的左下（同 models 的服务商左栏）。 */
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

/**
 * 菜单关掉：选了菜单项、`Esc`、`Tab` 时焦点回到打开它的那个元素（菜单卸掉时焦点落到 body，等它卸掉再给）；点到外面的，焦点已随用户走，不抢。
 * 宿主之后重排，焦点由下面的 `onUpdated` 跟着这个联系人走。
 */
function onMenuClose(reason: ContextMenuCloseReason): void {
    const opened = menu.value;
    closeMenu();
    if (opened === null || !opened.open || reason === "outside") return;
    void nextTick(() => partOf(opened.key, opened.part)?.focus({preventScroll: true}));
}

/**
 * 用户置顶或取消置顶的那一行：等 `sections` 里它的置顶状态变成选的那样（宿主重排之后）再滚进视野。收到消息引起的重排不滚。
 * 只等这一次置顶的结果：宿主调 `settled` 时成功的新次序已经交回（下一次重渲染就在这一轮刷新里），等这一轮刷新完还没滚到的
 * （失败、没有变化）作废，之后别的窗口、侧轨头像让这一行换位都不滚。
 */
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

/** 只滚列表区、贴最近的一边：按布局位置（`offsetTop`，不含移动过渡里的位移）算，过渡走完它就停在那里。 */
function revealRow(key: string): void {
    const scroller = rowsRef.value;
    const item = partOf(key, "row")?.parentElement ?? null;
    if (scroller === null || item === null) return;
    const top = item.offsetTop;
    const bottom = top + item.offsetHeight;
    const padding = Number.parseFloat(getComputedStyle(scroller).paddingTop) || 0;
    const target = top - padding < scroller.scrollTop ? top - padding : bottom + padding > scroller.scrollTop + scroller.clientHeight ? bottom + padding - scroller.clientHeight : null;
    if (target !== null) scroller.scrollTo({top: target, behavior: motionMs("--motion-move") > 0 ? "smooth" : "auto"});
}

/**
 * 行换位置时走不走移动的过渡：在每次重渲染之前（`onBeforeUpdate`，props 已是新的）拿这次要画的行与上一次画的比。
 * 行的集合变了、在搜索、第一次有最后一句话（之前每行的 `last` 都是 null：启动时数完未读的那一次整理）时直接换位。
 * `TransitionGroup` 按 `move-class` 有没有 `transform` 的过渡决定动不动，换成没有过渡的类就直接换。
 */
const shownKeys = (): string => shown.value.flatMap((section) => section.contacts.map((contact) => contact.key)).sort().join("\n");
const anyLast = (): boolean => shown.value.some((section) => section.contacts.some((contact) => contact.last !== null));
let paintedKeys = shownKeys();
let paintedAnyLast = anyLast();
const animateMoves = ref(false);
/** 重排之前焦点在哪一行：浏览器里被搬动的节点会丢焦点，排完放回去。 */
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
    // 焦点还在原处（没被搬动）或已经去了别处的不动；落到 body 的才是随搬动丢的。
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
    <div ref="rootRef" class="acv-messages-list" data-messages-list @keydown="onSearchKeydown">
        <div v-show="props.tab === 'bot'" :id="`${ids}-page-bot`" class="acv-messages-list__page" :class="{'is-entering': entering === 'bot'}" role="tabpanel" :aria-labelledby="`${ids}-tab-bot`" data-messages-page="bot" @animationend.self="entering = null">
            <div class="acv-messages-list__search">
                <Input v-model="query" size="sm" icon-class="i-lucide-search" :placeholder="t('messages.searchHint')" :aria-label="t('messages.search')" data-messages-search />
            </div>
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
                            v-for="contact in section.contacts"
                            :key="contact.key"
                            class="acv-messages-list__item"
                            :class="{'is-menu': menuOpen && menu?.key === contact.key, 'is-pinnable': canPin(contact)}"
                        >
                            <button
                                type="button"
                                class="acv-messages-list__row"
                                :class="{'is-current': contact.key === props.selectedContact}"
                                :aria-current="contact.key === props.selectedContact ? 'true' : undefined"
                                :data-messages-contact="contact.key"
                                :data-contact-pinned="isPinned(contact) ? '' : undefined"
                                @click="emit('open-contact', contact.key)"
                                @contextmenu="onRowContextMenu($event, contact.key)"
                                @keydown="onRowKeydown($event, contact.key)"
                            >
                                <img v-if="avatarOf(contact) !== null" :src="avatarOf(contact)!" alt="" class="acv-messages-list__avatar" @error="markBroken(contact, $event)">
                                <span v-else class="acv-messages-list__avatar acv-messages-list__avatar--initial" aria-hidden="true">{{ initial(contact) }}</span>
                                <span class="acv-messages-list__body">
                                    <span class="acv-messages-list__line">
                                        <span class="acv-messages-list__name">{{ contact.name }}</span>
                                        <span class="acv-messages-list__meta">
                                            <Transition name="acv-messages-pin">
                                                <span v-if="isPinned(contact)" class="i-lucide-pin acv-messages-list__pin" aria-hidden="true" data-messages-pin />
                                            </Transition>
                                            <span v-if="isPinned(contact)" class="sr-only">{{ t("messages.pinned") }}</span>
                                            <span v-if="contact.last !== null" class="acv-messages-list__time">{{ formatListTime(contact.last.at, props.now, locale) }}</span>
                                        </span>
                                    </span>
                                    <span class="acv-messages-list__line">
                                        <span v-if="contact.activity === 'running'" class="acv-messages-list__second" data-activity="running">{{ t("messages.running") }}</span>
                                        <span v-else-if="contact.activity === 'waiting'" class="acv-messages-list__second" data-activity="waiting">{{ t("messages.waiting") }}</span>
                                        <span v-else-if="contact.last !== null" class="acv-messages-list__second">{{ contact.last.text }}</span>
                                        <span v-else class="acv-messages-list__second acv-messages-list__second--none">{{ t("messages.noMessage") }}</span>
                                        <Badge v-if="(contact.unread ?? 0) > 0" size="sm" tone="accent" class="acv-messages-list__unread" data-messages-unread>{{ contact.unread }}</Badge>
                                    </span>
                                </span>
                            </button>
                            <!-- 与行并列（按钮里不能套按钮）：悬停或聚焦这一行时露出，占时间的位置。 -->
                            <span v-if="canPin(contact)" class="acv-messages-list__more">
                                <IconButton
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
                        </div>
                    </TransitionGroup>
                </template>
                <p v-if="allReady && total === 0" class="acv-messages-list__empty" data-messages-empty>{{ t("messages.empty") }}</p>
                <p v-else-if="total > 0 && matched === 0" class="acv-messages-list__empty" data-messages-no-match>{{ t("messages.noMatch") }}</p>
            </div>
        </div>
        <div v-show="props.tab === 'sessions'" :id="`${ids}-page-sessions`" class="acv-messages-list__page" :class="{'is-entering': entering === 'sessions'}" role="tabpanel" :aria-labelledby="`${ids}-tab-sessions`" data-messages-page="sessions" @animationend.self="entering = null">
            <slot name="sessions" />
        </div>
        <ContextMenu :open="menuOpen" :x="menu?.x ?? 0" :y="menu?.y ?? 0" :items="menuItems" :anchor="menu?.anchor ?? null" @request-close="onMenuClose" @closed="onMenuClosed" />
        <!-- 图标同收着时底段的两项：展开的过渡里那两项移到这里（workbench-layout 输出 50 的“展开时的版式”）。 -->
        <div ref="tablistRef" class="acv-messages-list__nav" role="tablist" :aria-label="t('messages.list')" data-messages-nav @keydown="onTabKeydown">
            <button
                v-for="item in tabs"
                :id="item.id"
                :key="item.value"
                type="button"
                role="tab"
                class="acv-messages-list__tab nb-ui-focus-ring"
                :aria-selected="item.value === props.tab"
                :aria-controls="item.controls"
                :tabindex="item.value === props.tab ? 0 : -1"
                :aria-label="navLabel(item)"
                :data-messages-tab="item.value"
                @click="emit('update:tab', item.value)"
            >
                <span class="acv-messages-list__tab-icon" aria-hidden="true">
                    <span :class="item.icon" class="acv-messages-list__glyph" />
                    <template v-if="item.value === 'bot'">
                        <span
                            v-if="unreadTotal > 0"
                            class="acv-messages-list__summary"
                            data-messages-summary
                            :data-messages-summary-waiting="anyWaiting ? '' : undefined"
                        >{{ unreadTotal > 99 ? "99+" : unreadTotal }}</span>
                        <span v-else-if="anyWaiting" class="acv-messages-list__summary-dot" data-messages-summary data-messages-summary-waiting />
                    </template>
                </span>
                <span class="acv-messages-list__tab-label">{{ item.label }}</span>
            </button>
        </div>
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

/* 底部导航：两项等分，图标在上、字在下，当前页强调色（只给当前项）。 */
.acv-messages-list__nav {
    display: flex;
    flex-shrink: 0;
    align-items: stretch;
    height: 52px;
    border-top: var(--border-w) solid var(--border-color);
    user-select: none;
}

.acv-messages-list__tab {
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    min-width: 0;
    padding: 0;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: var(--text-muted);
    font: inherit;
    font-size: var(--text-2xs);
    cursor: pointer;
    transition: color var(--motion-fast);
}

.acv-messages-list__tab:hover {
    color: var(--text-secondary);
}

.acv-messages-list__tab[aria-selected="true"] {
    color: var(--accent-text);
    font-weight: 600;
}

.acv-messages-list__tab-icon {
    position: relative;
    display: inline-flex;
}

.acv-messages-list__glyph {
    width: 18px;
    height: 18px;
}

.acv-messages-list__tab-label {
    max-width: 100%;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 未读合计：中性色的小胶囊（强调色只给当前项）；有等你处理时 warning 色、方角，不只靠颜色区分。 */
.acv-messages-list__summary {
    position: absolute;
    top: -5px;
    left: calc(100% - 4px);
    min-width: 15px;
    height: 15px;
    padding: 0 4px;
    border-radius: 8px;
    background: var(--text-secondary);
    color: var(--text-inverse);
    font-size: var(--text-2xs);
    font-weight: 600;
    line-height: 15px;
    text-align: center;
}

.acv-messages-list__summary[data-messages-summary-waiting] {
    border-radius: 4px;
    background: var(--status-warning);
}

.acv-messages-list__summary-dot {
    position: absolute;
    top: -2px;
    right: -3px;
    width: 9px;
    height: 9px;
    border: 2px solid var(--panel-surface);
    border-radius: 50%;
    background: var(--status-warning);
}

.acv-messages-list__page {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
}

/* 换页时新的一页淡入（只有透明度，减少动效时照常）。 */
.acv-messages-list__page.is-entering {
    animation: acv-messages-list-page-in var(--motion-base);
}

@keyframes acv-messages-list-page-in {
    from {
        opacity: 0;
    }
}

.acv-messages-list__search {
    flex-shrink: 0;
    /* 右端让出视图段画在列表区右上角的按钮（`--acv-list-inset-end`，缺省 0）。 */
    padding: 8px calc(8px + var(--acv-list-inset-end, 0px)) 4px 8px;
}

/* 定位上下文：置顶后滚进视野按行的 `offsetTop` 算。 */
.acv-messages-list__rows {
    position: relative;
    flex: 1;
    min-height: 0;
    overflow: auto;
    padding: 4px;
}

/* 一行：行本身与它的“更多”按钮并列。 */
.acv-messages-list__item {
    position: relative;
}

/* 行换位置的过渡（`TransitionGroup` 的 move-class）；减少动效时令牌为 0，直接换位。 */
.acv-messages-list__item--moving {
    transition: transform var(--motion-move) var(--ease-layout);
}

.acv-messages-list__row {
    display: flex;
    gap: 8px;
    width: 100%;
    padding: 6px 8px;
    border: 0;
    border-radius: 6px;
    background: none;
    color: inherit;
    font: inherit;
    text-align: left;
    cursor: pointer;
}

.acv-messages-list__item:hover .acv-messages-list__row,
.acv-messages-list__item.is-menu .acv-messages-list__row {
    background: var(--bg-hover);
}

.acv-messages-list__row.is-current {
    background: var(--accent-bg);
}

.acv-messages-list__avatar {
    flex-shrink: 0;
    width: 32px;
    height: 32px;
    border-radius: 50%;
    object-fit: cover;
}

.acv-messages-list__avatar--initial {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    background: var(--bg-subtle);
    color: var(--text-secondary);
}

.acv-messages-list__body {
    display: flex;
    flex: 1;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
}

.acv-messages-list__line {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
}

.acv-messages-list__name {
    flex: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 时间与它前面的图钉：悬停、聚焦这一行或菜单开着时让位给“更多”按钮。 */
.acv-messages-list__meta {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 4px;
    transition: opacity var(--motion-fast);
}

.acv-messages-list__time {
    color: var(--text-muted);
    font-size: var(--text-2xs);
}

.acv-messages-list__pin {
    width: 12px;
    height: 12px;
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
 * “更多”：悬停才出现，占时间的位置；键盘走到这一行时也要看得见（同会话面板的行）。看不见时不接指针：点在时间上的是这一行。
 * 没有悬停的设备（触屏）上一直露着，时间一直让位：否则既看不到入口，点行的右上角也不知道会开菜单。
 */
.acv-messages-list__more {
    position: absolute;
    top: 3px;
    right: 4px;
    opacity: 0;
    pointer-events: none;
    transition: opacity var(--motion-fast);
}

.acv-messages-list__item:hover .acv-messages-list__more,
.acv-messages-list__item:focus-within .acv-messages-list__more,
.acv-messages-list__item.is-menu .acv-messages-list__more {
    opacity: 1;
    pointer-events: auto;
}

/* 没有“更多”按钮（不能置顶）的行，时间不让位。 */
.acv-messages-list__item.is-pinnable:hover .acv-messages-list__meta,
.acv-messages-list__item.is-pinnable:focus-within .acv-messages-list__meta,
.acv-messages-list__item.is-menu .acv-messages-list__meta {
    opacity: 0;
}

@media (hover: none) {
    .acv-messages-list__more {
        opacity: 1;
        pointer-events: auto;
    }

    .acv-messages-list__item.is-pinnable .acv-messages-list__meta {
        opacity: 0;
    }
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
    color: var(--accent-text);
}

.acv-messages-list__second[data-activity="waiting"] {
    color: var(--status-warning);
}

.acv-messages-list__unread {
    flex-shrink: 0;
}

.acv-messages-list__empty {
    margin: 0;
    padding: 16px 8px;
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
