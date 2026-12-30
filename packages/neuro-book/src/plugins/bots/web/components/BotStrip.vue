<script setup lang="ts">
/**
 * “Bot”页顶上的一排 Bot（同名 .md）：无底槽浮纸圆角方头像快切条，选中项呈温润浮纸高亮，
 * 文字按粗体预留宽确保切换时 0px 挪位，后面跟着“添一位”。
 */
import {Button} from "@notnotype/nb-ui/components";
import {computed, nextTick, ref} from "vue";

import {useBotsPageText} from "../text";
import BotAvatar from "./BotAvatar.vue";

export interface BotStripItem {
    readonly id: string;
    readonly name: string;
    readonly avatar: string | null;
}

const props = defineProps<{
    items: readonly BotStripItem[];
    current: string;
}>();

const emit = defineEmits<{
    (event: "select", id: string): void;
    (event: "create"): void;
}>();

const t = useBotsPageText();
const root = ref<HTMLElement | null>(null);

const selectedIndex = computed(() => props.items.findIndex((item) => item.id === props.current));
const tabStopId = computed(() => (selectedIndex.value >= 0 ? props.items[selectedIndex.value]!.id : (props.items[0]?.id ?? "")));

function focusItem(id: string): void {
    root.value?.querySelector<HTMLElement>(`[data-bot-strip] [data-value="${CSS.escape(id)}"]`)?.focus();
}

function onSelect(id: string): void {
    if (id !== props.current) emit("select", id);
}

function onKeydown(event: KeyboardEvent): void {
    const total = props.items.length;
    if (total <= 1) return;
    const currentIndex = Math.max(0, selectedIndex.value);
    let nextIndex = -1;
    if (event.key === "ArrowRight" || event.key === "ArrowDown") nextIndex = (currentIndex + 1) % total;
    else if (event.key === "ArrowLeft" || event.key === "ArrowUp") nextIndex = (currentIndex - 1 + total) % total;
    else if (event.key === "Home") nextIndex = 0;
    else if (event.key === "End") nextIndex = total - 1;
    else return;
    event.preventDefault();
    const target = props.items[nextIndex];
    if (target === undefined) return;
    onSelect(target.id);
    void nextTick(() => focusItem(target.id));
}

defineExpose({focusItem});
</script>

<template>
    <div ref="root" class="bot-strip">
        <div
            role="radiogroup"
            class="bot-strip__group"
            :aria-label="t('page.strip')"
            data-bot-strip
            @keydown="onKeydown"
        >
            <button
                v-for="item in items"
                :key="item.id"
                type="button"
                role="radio"
                class="bot-strip__item nb-ui-focus-ring"
                :class="{'is-active': item.id === current}"
                :data-value="item.id"
                :aria-checked="item.id === current ? 'true' : 'false'"
                :tabindex="item.id === tabStopId ? 0 : -1"
                :title="item.name"
                @click="onSelect(item.id)"
            >
                <BotAvatar :src="item.avatar" :name="item.name" :size="28" shape="square" />
                <span class="bot-strip__label" :data-label="item.name">
                    <span class="bot-strip__name">{{ item.name }}</span>
                </span>
            </button>
        </div>
        <Button size="touch" variant="ghost" class="bot-strip__add" data-bot-create="strip" @click="emit('create')">
            <span class="bot-strip__plus" aria-hidden="true"><span class="i-lucide-plus" /></span>{{ t("page.add") }}
        </Button>
    </div>
</template>

<style scoped>
.bot-strip {
    --bot-strip-radius: max(8px, calc(var(--radius-control) + 1px));
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-3);
}

.bot-strip__group {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px;
    min-width: 0;
}

.bot-strip__item {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 9px;
    max-width: min(220px, 100%);
    height: 44px;
    padding: 0 13px 0 7px;
    border: var(--border-w, 1px) solid transparent;
    border-radius: var(--bot-strip-radius);
    background: transparent;
    color: var(--text-secondary);
    font-family: inherit;
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    line-height: 1;
    cursor: pointer;
    user-select: none;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}

.bot-strip__item:hover {
    background: color-mix(in srgb, var(--text-main) 5%, transparent);
    color: var(--text-main);
}

/* 无底槽浮纸选中态：亮色浮起宣纸白面、暗色高一阶暖炭加细边轻阴影，与高频 Bot 小头像风格统一。 */
.bot-strip__item.is-active,
.bot-strip__item.is-active:hover {
    border-color: color-mix(in srgb, var(--text-main) 11%, transparent);
    background: var(--surface-elevated, var(--panel-surface));
    color: var(--text-main);
    font-weight: var(--weight-strong);
    box-shadow: 0 1px 3px color-mix(in srgb, var(--shadow-color) 10%, transparent);
}

:root[data-nb-appearance="dark"] .bot-strip__item.is-active,
:root[data-nb-appearance="dark"] .bot-strip__item.is-active:hover {
    border-color: color-mix(in srgb, var(--text-main) 14%, transparent);
    box-shadow:
        inset 0 1px 0 color-mix(in srgb, var(--text-main) 6%, transparent),
        0 1px 4px color-mix(in srgb, var(--shadow-color) 36%, transparent);
}

/* 粗体预留宽：选中切字重时不推挤相邻项（0px 挪位）。 */
.bot-strip__label {
    display: inline-grid;
    min-width: 0;
    align-items: center;
}

.bot-strip__name {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.bot-strip__label::after {
    content: attr(data-label);
    height: 0;
    overflow: hidden;
    visibility: hidden;
    font-weight: var(--weight-strong);
    white-space: nowrap;
    pointer-events: none;
    user-select: none;
}

/* 与左边圆角方头像同尺寸、同圆角的一圈虚线：空着的一个位子。 */
.bot-strip__plus {
    display: grid;
    width: 28px;
    height: 28px;
    place-items: center;
    border: var(--border-w) dashed color-mix(in srgb, currentcolor 55%, transparent);
    border-radius: 7px;
}

.bot-strip__add {
    padding-inline: var(--space-2) var(--space-4);
}

@media (prefers-reduced-motion: reduce) {
    .bot-strip__item {
        transition: none;
    }
}
</style>
