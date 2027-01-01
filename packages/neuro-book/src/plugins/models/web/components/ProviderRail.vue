<script setup lang="ts">
import type {SnapshotProvider} from "@notnotype/nb-models/contract";
import {Button, ContextMenu, Select, Tooltip} from "@notnotype/nb-ui/components";
import type {ContextMenuCloseReason, ContextMenuItem, SelectOption} from "@notnotype/nb-ui/components";
import {computed, nextTick, ref, useId} from "vue";

import type {SettingsSubViewItem} from "nbook/ui/settings/page-chrome";

import type {CheckState} from "../models-store";
import {providerStatusOf} from "../provider-status";
import {useModelsText} from "../text";
import ProviderIcon from "./ProviderIcon.vue";

/**
 * 服务商安静内侧栏（同名 .md，docs/specs/models/settings-pages.md 输出 1、11、12）：宽容器下左栏 184px，窄容器（≤ 740px）自动
 * 收成顶部 nb-ui Select 切换条 + “添加服务商”。支持右键菜单与上下键/Home/End/Delete 键盘导航。
 */
const props = withDefaults(defineProps<{
    providers: readonly SnapshotProvider[];
    /** 当前选中项：服务商 id、`"all"` 表示全部模型，或 `"sub:<id>"` 表示左栏顶部的子视图。 */
    selected: string;
    /** 左栏常驻并列的子视图（如“默认模型”“保护与压缩”），与“全部模型”一起排在服务商上方。 */
    subViews?: readonly SettingsSubViewItem[];
    checks?: ReadonlyMap<string, CheckState>;
    disabled?: boolean;
}>(), {subViews: () => [], checks: () => new Map(), disabled: false});

const emit = defineEmits<{
    (e: "select", id: string): void;
    (e: "select-sub", id: string): void;
    (e: "add"): void;
    (e: "rename", id: string): void;
    (e: "change-icon", id: string): void;
    (e: "duplicate", id: string): void;
    (e: "open-advanced", id: string): void;
    (e: "remove", id: string): void;
}>();

const ALL_ID = "all";
const SUB_PREFIX = "sub:";
const subKey = (id: string): string => `${SUB_PREFIX}${id}`;
const text = useModelsText();
const uid = useId();
const root = ref<HTMLElement | null>(null);

const totalEnabled = computed(() => props.providers.reduce((sum, provider) => sum + provider.enabledCount, 0));
const statuses = computed(() => new Map(props.providers.map((provider) => [provider.id, providerStatusOf(provider, props.checks, text)] as const)));

/** 窄容器切换下拉的选项：全部模型、左栏子视图（含红点提醒）、各家服务商。 */
const selectOptions = computed<SelectOption[]>(() => [
    ...(props.providers.length > 0 ? [{
        value: ALL_ID,
        label: text("list.all"),
        description: String(totalEnabled.value),
        iconClass: "i-lucide-layers",
    }] : []),
    ...props.subViews.map((item): SelectOption => ({
        value: subKey(item.id),
        label: item.label,
        ...(item.alert ? {description: item.alert, tone: "danger" as const} : {iconClass: item.icon}),
    })),
    ...props.providers.map((provider): SelectOption => {
        const status = statuses.value.get(provider.id)!;
        const tone = status.tone === "error" ? "danger" : status.tone === "warning" ? "warning" : status.tone === "ok" ? "success" : "neutral";
        return {
            value: provider.id,
            label: provider.name,
            description: status.troubled ? status.text : text("list.using", {count: provider.enabledCount}),
            tone,
        };
    }),
]);

function onNarrowSelect(value: string): void {
    if (value.startsWith(SUB_PREFIX)) emit("select-sub", value.slice(SUB_PREFIX.length));
    else emit("select", value);
}

// ---- 右键菜单 ----
const menuOpen = ref(false);
const menuPos = ref({x: 0, y: 0});
const menuTarget = ref<string | null>(null);

const menuItems = computed<ContextMenuItem[]>(() => {
    const id = menuTarget.value;
    if (id === null) return [];
    const target = props.providers.find((provider) => provider.id === id);
    const advancedLabel = target?.key.kind === "login" ? text("header.advancedLogin") : text("header.advanced");
    return [
        {label: text("header.rename"), iconClass: "i-lucide-pencil", disabled: props.disabled, action: () => emit("rename", id)},
        {label: text("header.changeIcon"), iconClass: "i-lucide-image", disabled: props.disabled, action: () => emit("change-icon", id)},
        {label: text("header.duplicate"), iconClass: "i-lucide-copy", disabled: props.disabled, action: () => emit("duplicate", id)},
        {label: advancedLabel, iconClass: "i-lucide-sliders-horizontal", action: () => emit("open-advanced", id)},
        {separator: true},
        {label: text("header.remove"), iconClass: "i-lucide-trash-2", tone: "danger", disabled: props.disabled, action: () => emit("remove", id)},
    ];
});

function openContextMenu(event: MouseEvent, id: string): void {
    menuTarget.value = id;
    menuPos.value = {x: event.clientX, y: event.clientY};
    menuOpen.value = true;
}

function openContextMenuFromKeyboard(element: HTMLElement, id: string): void {
    const rect = element.getBoundingClientRect();
    menuTarget.value = id;
    menuPos.value = {x: Math.round(rect.left + rect.width / 2), y: Math.round(rect.bottom)};
    menuOpen.value = true;
}

let menuCloseReason: ContextMenuCloseReason | null = null;
function onMenuRequestClose(reason: ContextMenuCloseReason): void {
    menuCloseReason = reason;
}
function onMenuClosed(): void {
    const target = menuTarget.value;
    const reason = menuCloseReason;
    menuCloseReason = null;
    if (reason === "escape" || reason === "tab") {
        if (target !== null) focusItem(target);
    }
}

// ---- 键盘导航 ----
const navIds = computed(() => [
    ...(props.providers.length > 0 ? [ALL_ID] : []),
    ...props.subViews.map((item) => subKey(item.id)),
    ...props.providers.map((provider) => provider.id),
]);

function focusItem(id: string): void {
    const selector = id === ALL_ID
        ? "[data-provider-all]"
        : id.startsWith(SUB_PREFIX)
            ? `[data-models-nav="${CSS.escape(id.slice(SUB_PREFIX.length))}"]`
            : `[data-provider-item="${CSS.escape(id)}"] [data-provider-toggle]`;
    const button = root.value?.querySelector<HTMLElement>(selector);
    if (button !== null && button !== undefined && button.offsetParent !== null) {
        button.focus();
        return;
    }
    root.value?.querySelector<HTMLElement>("[data-provider-narrow-select]")?.focus();
}

function focusAdd(): void {
    const buttons = [...(root.value?.querySelectorAll<HTMLElement>("[data-provider-add]") ?? [])];
    const visible = buttons.find((button) => button.offsetParent !== null) ?? buttons[buttons.length - 1];
    visible?.focus();
}

defineExpose({focusItem, focusAdd});

async function onItemKeydown(event: KeyboardEvent, id: string): Promise<void> {
    const ids = navIds.value;
    const index = ids.indexOf(id);
    if (index < 0) return;
    if (event.key === "ArrowDown" || event.key === "ArrowUp" || event.key === "Home" || event.key === "End") {
        event.preventDefault();
        const nextIndex = event.key === "Home"
            ? 0
            : event.key === "End"
                ? ids.length - 1
                : (index + (event.key === "ArrowDown" ? 1 : -1) + ids.length) % ids.length;
        const nextId = ids[nextIndex]!;
        if (nextId.startsWith(SUB_PREFIX)) emit("select-sub", nextId.slice(SUB_PREFIX.length));
        else emit("select", nextId);
        await nextTick();
        focusItem(nextId);
        return;
    }
    const isProvider = id !== ALL_ID && !id.startsWith(SUB_PREFIX);
    if (event.key === "Delete" && isProvider && !props.disabled) {
        event.preventDefault();
        emit("remove", id);
        return;
    }
    if ((event.key === "ContextMenu" || (event.key === "F10" && event.shiftKey)) && isProvider) {
        event.preventDefault();
        if (event.currentTarget instanceof HTMLElement) openContextMenuFromKeyboard(event.currentTarget, id);
    }
}
</script>

<template>
    <div ref="root" class="provider-rail-host">
        <!-- 窄容器顶部切换条（≤ 740px 显示） -->
        <div class="provider-rail-narrow" data-provider-narrow-bar>
            <Select
                class="provider-rail-narrow__select"
                :model-value="selected"
                :options="selectOptions"
                size="sm"
                :aria-label="text('list.selectLabel')"
                data-provider-narrow-select
                @update:model-value="onNarrowSelect"
            />
            <Button size="sm" variant="secondary" icon-class="i-lucide-plus" :disabled="disabled" data-provider-add @click="emit('add')">{{ text("list.add") }}</Button>
        </div>

        <!-- 宽容器第二层服务商名单（> 740px 显示）：行高、圆角与留白向左侧目录靠拢，选中态用暖白纸片区分层级，零竖线零横线 -->
        <aside class="provider-rail" :aria-label="text('list.railLabel')" data-provider-rail>
            <div class="provider-rail__list" role="list">
                <div v-if="providers.length > 0" role="listitem" class="provider-rail__entry" :class="{'provider-rail__entry--all': subViews.length === 0}">
                    <button
                        type="button"
                        class="provider-rail__item nb-ui-focus-ring-inset"
                        :class="{'provider-rail__item--active': selected === ALL_ID}"
                        :aria-current="selected === ALL_ID ? 'true' : undefined"
                        :aria-describedby="`${uid}-all-status`"
                        data-provider-all
                        @click="emit('select', ALL_ID)"
                        @keydown="onItemKeydown($event, ALL_ID)"
                    >
                        <span class="provider-rail__all-icon-box" aria-hidden="true">
                            <span class="i-lucide-layers provider-rail__all-icon" />
                        </span>
                        <span class="provider-rail__name">{{ text("list.all") }}</span>
                        <span class="provider-rail__count" aria-hidden="true">{{ totalEnabled }}</span>
                    </button>
                    <span :id="`${uid}-all-status`" class="sr-only">{{ text("list.using", {count: totalEnabled}) }}</span>
                </div>
                <div v-for="item in subViews" :key="item.id" role="listitem" class="provider-rail__entry">
                    <button
                        type="button"
                        class="provider-rail__item nb-ui-focus-ring-inset"
                        :class="{'provider-rail__item--active': selected === subKey(item.id)}"
                        :aria-current="selected === subKey(item.id) ? 'true' : undefined"
                        :aria-label="item.alert ? `${item.label}, ${item.alert}` : item.label"
                        :title="item.alert ?? undefined"
                        :data-models-nav="item.id"
                        @click="emit('select-sub', item.id)"
                        @keydown="onItemKeydown($event, subKey(item.id))"
                    >
                        <span class="provider-rail__all-icon-box" aria-hidden="true">
                            <span :class="item.icon" class="provider-rail__all-icon" />
                        </span>
                        <span class="provider-rail__name">{{ item.label }}</span>
                        <span
                            v-if="item.alert && selected !== subKey(item.id)"
                            class="provider-rail__alert-dot"
                            data-tone="danger"
                            data-nav-alert-dot
                            aria-hidden="true"
                        />
                    </button>
                </div>
                <p v-if="subViews.length > 0 && providers.length > 0" class="provider-rail__group-label">{{ text("list.title") }}</p>
                <div v-for="provider in providers" :key="provider.id" role="listitem" class="provider-rail__entry" :data-provider-item="provider.id">
                    <template v-for="status in [statuses.get(provider.id)!]" :key="provider.id">
                        <button
                            type="button"
                            class="provider-rail__item nb-ui-focus-ring-inset"
                            :class="{'provider-rail__item--active': selected === provider.id}"
                            :aria-current="selected === provider.id ? 'true' : undefined"
                            :aria-expanded="selected === provider.id ? 'true' : 'false'"
                            :aria-describedby="`${uid}-status-${provider.id}`"
                            data-provider-toggle
                            @click="emit('select', provider.id)"
                            @contextmenu.prevent="openContextMenu($event, provider.id)"
                            @keydown="onItemKeydown($event, provider.id)"
                        >
                            <ProviderIcon :icon="provider.icon" :template="provider.template" :name="provider.name" :size="20" />
                            <span class="provider-rail__name">{{ provider.name }}</span>
                            <Tooltip v-if="status.troubled" :text="status.text" side="right">
                                <span
                                    class="provider-rail__meta"
                                    :class="`provider-rail__meta--${status.tone}`"
                                    :data-tone="status.tone"
                                    data-provider-rail-status
                                    aria-hidden="true"
                                >
                                    <span :class="status.tone === 'error' ? 'i-lucide-circle-alert' : 'i-lucide-triangle-alert'" aria-hidden="true" />
                                </span>
                            </Tooltip>
                            <span
                                v-else
                                class="provider-rail__count"
                                :data-tone="status.tone"
                                data-provider-rail-status
                                aria-hidden="true"
                            >{{ provider.enabledCount }}</span>
                        </button>
                        <span
                            :id="`${uid}-status-${provider.id}`"
                            class="sr-only"
                            :data-tone="status.tone"
                            data-settings-disclosure-status
                        >{{ status.troubled ? status.text : text("list.using", {count: provider.enabledCount}) }}</span>
                    </template>
                </div>
            </div>
            <div class="provider-rail__foot">
                <Button class="provider-rail__add" size="sm" variant="secondary" icon-class="i-lucide-plus" :disabled="disabled" data-provider-add @click="emit('add')">{{ text("list.add") }}</Button>
            </div>
        </aside>

        <ContextMenu
            :open="menuOpen"
            :x="menuPos.x"
            :y="menuPos.y"
            :items="menuItems"
            @request-close="onMenuRequestClose"
            @update:open="(value: boolean) => (menuOpen = value)"
            @closed="onMenuClosed"
        />
    </div>
</template>

<style scoped>
.provider-rail-host {
    display: flex;
    min-height: 0;
    flex-shrink: 0;
}

.provider-rail-narrow {
    display: none;
    width: 100%;
    align-items: center;
    gap: var(--space-3);
    padding: 0 0 var(--space-3);
    border-bottom: var(--border-w) solid var(--divider);
}

.provider-rail-narrow__select {
    min-width: 0;
    flex: 1;
}

/* 宽屏第二层服务商名单：透明底、零竖线、零横线，靠行高 36px 与圆角对齐左侧目录，选中态用暖白纸片区分第二层。 */
.provider-rail {
    position: relative;
    display: flex;
    width: 180px;
    min-height: 0;
    flex-direction: column;
    padding: 0;
    user-select: none;
}

.provider-rail__list {
    display: flex;
    min-height: 0;
    flex: 1;
    flex-direction: column;
    gap: 2px;
    padding: 2px 3px var(--space-3);
    overflow-y: auto;
    scrollbar-width: none;
}

.provider-rail__entry {
    min-width: 0;
}

.provider-rail__entry--all {
    margin-bottom: 10px;
}

.provider-rail__group-label {
    margin: 12px 0 4px;
    padding: 0 10px;
    font-size: 11px;
    font-weight: var(--weight-medium);
    line-height: 16px;
    color: var(--text-muted);
    user-select: none;
}

.provider-rail__alert-dot {
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
    background: var(--status-danger);
    flex: none;
}

.provider-rail__item {
    display: flex;
    width: 100%;
    height: 36px;
    align-items: center;
    gap: 10px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-secondary);
    font: inherit;
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    text-align: left;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout), box-shadow var(--motion-fast) var(--ease-layout);
}

.provider-rail__item:hover {
    background: color-mix(in srgb, var(--text-main) 5%, transparent);
    color: var(--text-main);
}

/* 第二层选中态：浮起的暖白纸片（与顶部分段控件里的纸片同款），与左侧目录的强调色实底区分层级。 */
.provider-rail__item--active {
    background: var(--panel-surface);
    color: var(--text-main);
    font-weight: var(--weight-strong);
    box-shadow: 0 0 0 var(--border-w) var(--divider), 0 1px 2px color-mix(in srgb, var(--shadow-color) 7%, transparent);
}

.provider-rail__item--active:hover {
    background: var(--panel-surface);
}

.provider-rail__all-icon-box {
    display: inline-flex;
    width: 20px;
    height: 20px;
    flex: none;
    align-items: center;
    justify-content: center;
}

.provider-rail__all-icon {
    width: 16px;
    height: 16px;
    flex: none;
    color: var(--text-muted);
}

.provider-rail__item--active .provider-rail__all-icon {
    color: var(--text-main);
}

.provider-rail__name {
    min-width: 0;
    flex: 1;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.provider-rail__count {
    flex: none;
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.provider-rail__meta {
    display: inline-flex;
    flex: none;
    align-items: center;
    font-size: 14px;
}

.provider-rail__meta--warning {
    color: var(--status-warning);
}

.provider-rail__meta--error {
    color: var(--status-danger);
}

.provider-rail__foot {
    flex: none;
    padding-top: var(--space-2);
}

.provider-rail__add {
    width: 100%;
    justify-content: center;
}

.sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
}

/* 父容器（ProvidersPage）不宽于 740px（1100 宽与 720 宽设置窗口）时，内侧栏收成顶部下拉切换条。 */
@container (max-width: 740px) {
    .provider-rail-host {
        width: 100%;
    }

    .provider-rail {
        display: none;
    }

    .provider-rail-narrow {
        display: flex;
    }
}
</style>
