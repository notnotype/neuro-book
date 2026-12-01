<script setup lang="ts">
/** “Bot”页的左列（同名 .md）：行与键盘照 Profile 页的左栏。 */
import {nextTick, ref} from "vue";

import {useBotsPageText} from "../text";
import BotAvatar from "./BotAvatar.vue";

export interface BotRailItem {
    readonly id: string;
    readonly name: string;
    readonly avatar: string | null;
}

const props = defineProps<{
    items: readonly BotRailItem[];
    current: string;
}>();

const emit = defineEmits<{
    (event: "select", id: string): void;
}>();

const t = useBotsPageText();
const root = ref<HTMLElement | null>(null);

function onKeydown(event: KeyboardEvent): void {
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
        <button
            v-for="item in items"
            :key="item.id"
            type="button"
            class="bot-rail__item nb-ui-focus-ring-inset"
            :aria-current="item.id === current ? 'page' : undefined"
            :tabindex="item.id === current ? 0 : -1"
            :title="item.name"
            :data-bot-rail-item="item.id"
            @click="emit('select', item.id)"
        >
            <BotAvatar :src="item.avatar" :name="item.name" :size="18" />
            <span class="bot-rail__name">{{ item.name }}</span>
        </button>
    </nav>
</template>

<style scoped>
.bot-rail {
    display: flex;
    width: 164px;
    flex-shrink: 0;
    flex-direction: column;
    gap: 2px;
    /* 底部留白：滚到底时最后一行的聚焦光晕不被滚动区裁掉。 */
    padding: 0 var(--space-3) var(--space-2) var(--space-2);
    overflow-y: auto;
    border-right: var(--border-w) solid var(--divider);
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

.bot-rail__name {
    min-width: 0;
    flex: 1;
    overflow: hidden;
    white-space: nowrap;
    text-overflow: ellipsis;
}
</style>
