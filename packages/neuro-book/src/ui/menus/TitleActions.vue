<script setup lang="ts">
/** 标题行的动作（同名 .md）：一排 24px 图标按钮加“⋯”下拉，点了交给宿主执行。视图标题与编辑区标题共用。 */
import {DropdownMenu, IconButton} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";
import {nbTarget} from "@notnotype/nb-page-agent/attrs";
import {computed, ref, watch} from "vue";

import type {TitleActionsModel} from "./title-actions";

defineOptions({name: "TitleActions"});

const props = defineProps<{
    model: TitleActionsModel;
    /** 菜单身份（拥有者定：视图标题是视图、容器与模式、交付状态、代际）：变了就关掉打开着的“⋯”，之前的选择不执行。 */
    identity: string;
    /** “⋯”的可访问名称。 */
    moreLabel: string;
    /** “⋯”收起后焦点要不要还给它（`DropdownMenu` 的同名属性）；缺省还。 */
    returnFocus?: () => boolean;
}>();
const emit = defineEmits<{run: [key: string]}>();

const open = ref(false);
/** 打开时记下的身份；选择只在它与此刻相同时生效（菜单原语先报关闭、再报选择，所以关闭时不清）。 */
const origin = ref<string | null>(null);

const items = computed<DropdownMenuItemData[]>(() => props.model.menu.flatMap((section, index) => [
    ...(index > 0 ? [{label: "", id: `separator:${String(index)}`, separator: true}] : []),
    ...section.map((entry): DropdownMenuItemData => ({
        label: entry.title,
        id: entry.key,
        ...(entry.icon === null ? {} : {iconClass: entry.icon}),
        disabled: entry.disabledReason !== null,
        ...(entry.disabledReason === null ? {} : {title: entry.disabledReason}),
        ...(entry.pressed === undefined ? {} : {type: "checkbox" as const, checked: entry.pressed}),
        ...(entry.shortcut === undefined ? {} : {shortcut: entry.shortcut}),
    })),
]));

function setOpen(next: boolean): void {
    open.value = next;
    if (next) origin.value = props.identity;
}

watch(() => props.identity, () => {
    open.value = false;
    origin.value = null;
});

function select(key: string): void {
    const from = origin.value;
    origin.value = null;
    open.value = false;
    if (from !== null && from === props.identity) emit("run", key);
}
</script>

<template>
    <span class="title-actions">
        <span
            v-for="entry in model.buttons"
            :key="entry.key"
            class="title-actions__item"
            :title="entry.disabledReason ?? undefined"
        >
            <button
                v-if="entry.showLabel === true"
                type="button"
                class="title-actions__labeled nb-ui-focus-ring-inset"
                :class="{'is-pressed': entry.pressed === true, 'nbook-toggle': entry.pressed !== undefined}"
                :aria-label="entry.title"
                :title="entry.disabledReason ?? entry.title"
                :aria-pressed="entry.pressed"
                :disabled="entry.disabledReason !== null"
                :data-title-action="entry.command"
                v-bind="nbTarget('command', entry.command)"
                :data-title-action-key="entry.key"
                @click="emit('run', entry.key)"
            >
                <span v-if="entry.icon !== null" class="title-actions__labeled-icon" :class="entry.icon" aria-hidden="true"></span>
                <span class="title-actions__labeled-text" :data-label="entry.title"><span>{{ entry.title }}</span></span>
                <span v-if="entry.badge !== undefined" class="title-actions__labeled-badge">{{ entry.badge }}</span>
            </button>
            <IconButton
                v-else
                size="xs"
                :icon-class="entry.icon ?? ''"
                :aria-label="entry.title"
                :title="entry.disabledReason ?? entry.title"
                :aria-pressed="entry.pressed"
                :disabled="entry.disabledReason !== null"
                :data-title-action="entry.command"
                v-bind="nbTarget('command', entry.command)"
                :data-title-action-key="entry.key"
                :class="{'title-actions__badged': entry.badge !== undefined, 'nbook-toggle': entry.pressed !== undefined}"
                @click="emit('run', entry.key)"
            >{{ entry.badge }}</IconButton>
        </span>
        <DropdownMenu v-if="model.menu.length > 0" :items="items" :open="open" align="end" :return-focus="returnFocus" @update:open="setOpen" @select="select">
            <IconButton size="xs" icon-class="i-lucide-ellipsis" :aria-label="moreLabel" :title="moreLabel" data-title-actions-more />
        </DropdownMenu>
    </span>
</template>

<style scoped>
.title-actions {
    display: inline-flex;
    flex: 0 0 auto;
    align-items: center;
    gap: var(--space-1);
}

.title-actions__item {
    display: inline-flex;
    align-items: center;
}

.title-actions__labeled {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 24px;
    padding-inline: 7px;
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-secondary);
    font-family: inherit;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    white-space: nowrap;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.title-actions__labeled:hover:not(:disabled) {
    background: var(--bg-hover);
    color: var(--text-main);
}

.title-actions__labeled.is-pressed {
    background: var(--accent-bg);
    color: var(--accent-text);
    font-weight: var(--weight-strong);
}

.title-actions__labeled:disabled {
    opacity: 0.45;
    cursor: not-allowed;
}

.title-actions__labeled-icon {
    flex: none;
    width: 13px;
    height: 13px;
}

.title-actions__labeled-text {
    display: inline-grid;
}

.title-actions__labeled-text::after {
    height: 0;
    overflow: hidden;
    font-weight: var(--weight-strong);
    visibility: hidden;
    content: attr(data-label);
}

.title-actions__labeled-badge {
    font-variant-numeric: tabular-nums;
}

/* 图标后面跟着数字的按钮：比 24px 宽，宽度的预算见 `title-actions.ts` 的 `BADGE_EXTRA_PX`。 */
.title-actions__badged {
    width: auto;
    min-width: 24px;
    padding-inline: 4px;
    gap: 2px;
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}
</style>
