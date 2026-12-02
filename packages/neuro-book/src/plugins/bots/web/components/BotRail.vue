<script setup lang="ts">
/** “Bot”页的左列（同名 .md）：行与键盘照 Profile 页的左栏，右键菜单照“服务商与模型”的左栏。 */
import {Button, ContextMenu} from "@notnotype/nb-ui/components";
import type {ContextMenuCloseReason} from "@notnotype/nb-ui/components";
import {computed, nextTick, ref} from "vue";

import {useBotsPageText} from "../text";
import BotAvatar from "./BotAvatar.vue";

export interface BotRailItem {
    readonly id: string;
    readonly name: string;
    readonly avatar: string | null;
}

const props = withDefaults(defineProps<{
    items: readonly BotRailItem[];
    current: string;
    /** 还剩不止一个 bot：右键菜单的“删除 bot…”可用。 */
    removable?: boolean;
}>(), {removable: true});

const emit = defineEmits<{
    (event: "select", id: string): void;
    (event: "create"): void;
    (event: "remove", id: string): void;
}>();

const t = useBotsPageText();
const root = ref<HTMLElement | null>(null);

const itemOf = (id: string): HTMLElement | null => root.value?.querySelector<HTMLElement>(`[data-bot-rail-item="${CSS.escape(id)}"]`) ?? null;

// ---- 右键菜单（bots.md 输出 26）：只有一项“删除 bot…”，只剩一个时停用并提示原因 ----
const menu = ref<{readonly open: boolean; readonly x: number; readonly y: number; readonly id: string | null}>({open: false, x: 0, y: 0, id: null});
const menuItems = computed(() => [{
    label: t("remove.menu"),
    iconClass: "i-lucide-trash-2",
    tone: "danger" as const,
    disabled: !props.removable,
    ...(props.removable ? {} : {title: t("remove.keepOne")}),
    action: () => {
        if (menu.value.id !== null) emit("remove", menu.value.id);
    },
}]);

function openMenuAt(event: MouseEvent, id: string): void {
    event.preventDefault();
    menu.value = {open: true, x: event.clientX, y: event.clientY, id};
}

/** Escape、Tab 关掉菜单时焦点回到那一行；选了“删除”时交给确认框，点到别处时焦点已随用户走了。 */
function onMenuClose(reason: ContextMenuCloseReason): void {
    const id = menu.value.id;
    if (id === null || (reason !== "escape" && reason !== "tab")) return;
    void nextTick(() => itemOf(id)?.focus());
}

function onKeydown(event: KeyboardEvent): void {
    // 只管左栏的行：“新建 bot”按钮上的方向键不算左栏导航。
    if (!(event.target instanceof HTMLElement) || !event.target.hasAttribute("data-bot-rail-item")) return;
    if (event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) {
        event.preventDefault();
        const rect = event.target.getBoundingClientRect();
        menu.value = {open: true, x: rect.left + 24, y: rect.bottom, id: event.target.getAttribute("data-bot-rail-item")};
        return;
    }
    const ids = props.items.map((item) => item.id);
    const at = ids.indexOf(props.current);
    let next: number | null = null;
    if (event.key === "ArrowDown") next = Math.min(ids.length - 1, at + 1);
    else if (event.key === "ArrowUp") next = Math.max(0, at - 1);
    else if (event.key === "Home") next = 0;
    else if (event.key === "End") next = ids.length - 1;
    if (next === null) return;
    event.preventDefault();
    emit("select", ids[next]!);
    void nextTick(() => root.value?.querySelector<HTMLElement>("[aria-current='page']")?.focus());
}
</script>

<template>
    <nav ref="root" class="bot-rail" :aria-label="t('page.rail')" data-bot-rail @keydown="onKeydown">
        <!-- 行的出现与消失淡入淡出，其余行随之滑到新位置（减少动效时令牌为 0，直接换）。 -->
        <TransitionGroup tag="div" class="bot-rail__list" name="bot-rail-row">
            <button
                v-for="item in items"
                :key="item.id"
                type="button"
                class="bot-rail__item nb-ui-focus-ring-inset"
                :class="{'is-menu': menu.open && menu.id === item.id}"
                :aria-current="item.id === current ? 'page' : undefined"
                :tabindex="item.id === current ? 0 : -1"
                :title="item.name"
                :data-bot-rail-item="item.id"
                @click="emit('select', item.id)"
                @contextmenu="openMenuAt($event, item.id)"
            >
                <BotAvatar :src="item.avatar" :name="item.name" :size="18" />
                <span class="bot-rail__name">{{ item.name }}</span>
            </button>
        </TransitionGroup>
        <Button size="sm" variant="ghost" icon-class="i-lucide-plus" block data-bot-create="rail" @click="emit('create')">{{ t("page.create") }}</Button>
        <ContextMenu :open="menu.open" :x="menu.x" :y="menu.y" :items="menuItems" @request-close="onMenuClose" @update:open="(open: boolean) => (menu = {...menu, open})" />
    </nav>
</template>

<style scoped>
.bot-rail {
    display: flex;
    width: 164px;
    flex-shrink: 0;
    flex-direction: column;
    gap: var(--space-1);
    /* 底部留白：滚到底时最后一行的聚焦光晕不被滚动区裁掉。 */
    padding: 0 var(--space-3) var(--space-2) var(--space-2);
    overflow-y: auto;
    border-right: var(--border-w) solid var(--divider);
}

.bot-rail__list {
    position: relative;
    display: flex;
    flex-direction: column;
    gap: 2px;
}

/* 单行，高度同设置窗口左栏与 Profile 页的左栏。 */
.bot-rail__item {
    display: flex;
    width: 100%;
    min-height: var(--control-h-sm);
    flex-shrink: 0;
    align-items: center;
    gap: var(--space-2);
    padding: 0 var(--space-3);
    font-size: var(--text-sm);
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    color: inherit;
    text-align: left;
    cursor: pointer;
}

/* 设置窗口是玻璃面：悬停与当前项用半透明叠色，同窗口左栏。 */
.bot-rail__item:hover {
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
}

.bot-rail__item[aria-current="page"] {
    background: var(--overlay-item-active);
}

/* 右键菜单开着的那一行：同悬停，标出菜单是对哪一行的。 */
.bot-rail__item.is-menu {
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
}

.bot-rail-row-enter-active,
.bot-rail-row-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout);
}

/* 离开的行脱出排版，下面的行立刻开始往上滑，不等它淡完。 */
.bot-rail-row-leave-active {
    position: absolute;
    right: 0;
    left: 0;
}

.bot-rail-row-enter-from,
.bot-rail-row-leave-to {
    opacity: 0;
}

.bot-rail-row-move {
    transition: transform var(--motion-move) var(--ease-layout);
}

.bot-rail__name {
    min-width: 0;
    flex: 1;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
}
</style>
