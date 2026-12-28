<script setup lang="ts">
/**
 * 条目页的模块轻轨（同名 .md，docs/specs/canon/author-ui.md 输出 9、54）：一行横排的分页，后面跟“管理模块”与“更多”，右端是这一页的三种
 * 看法。分页全由宿主给，放不下的收进“更多 N”。受控。
 */
import {computed} from "vue";

import {DropdownMenu, IconButton, Tabs, ViewSwitch} from "@notnotype/nb-ui/components";
import type {TabsItem} from "@notnotype/nb-ui/components";

import {useCanonText} from "../../text";
import type {EntryTab} from "./entry-tabs";

const props = withDefaults(defineProps<{
    tabs: readonly EntryTab[];
    modelValue: string;
    /** 分页元素的 id 与它控制的面板 id：面板由外面画。 */
    tabId: (value: string) => string;
    panelId: string;
    /** 出“管理模块”。 */
    canManage?: boolean;
    /** 现在写不了的原因；非空时“管理模块”不可用、悬停写它。 */
    reason?: string;
    /** “更多”里的项。 */
    menu?: readonly {readonly id: string; readonly label: string; readonly iconClass?: string; readonly tone?: "danger"; readonly disabled?: boolean; readonly separator?: boolean}[];
    /** 这一页的几种看法；这一页没有看法时不给。 */
    looks?: readonly {readonly value: string; readonly label: string; readonly iconClass?: string}[];
    look?: string;
}>(), {canManage: false, reason: "", menu: () => [], looks: () => [], look: ""});
const emit = defineEmits<{
    (event: "update:modelValue", value: string): void;
    (event: "update:look", value: string): void;
    (event: "manage"): void;
    (event: "menu", id: string): void;
    /** 在一页上点了右键：视口里的坐标。 */
    (event: "context", value: string, at: {readonly x: number; readonly y: number}): void;
}>();

const text = useCanonText();
/** 第一个看法（附加分页、涉及情节）前画一条分隔。 */
const items = computed<TabsItem[]>(() => {
    const firstView = props.tabs.findIndex((item) => item.segment === "view");
    return props.tabs.map((item, index) => ({
        value: item.value,
        label: item.label,
        iconClass: item.iconClass,
        id: props.tabId(item.value),
        controls: props.panelId,
        ...(item.count === undefined ? {} : {count: item.count}),
        ...(index === firstView && index > 0 ? {attrs: {"data-segment-start": ""}} : {}),
    }));
});
const menuItems = computed(() => props.menu.map((item) => ({...item})));
const onContext = (event: MouseEvent): void => {
    const value = (event.target as Element | null)?.closest<HTMLElement>("[data-tab-value]")?.dataset.tabValue;
    if (value === undefined || !props.canManage) return;
    event.preventDefault();
    emit("context", value, {x: event.clientX, y: event.clientY});
};
</script>

<template>
    <div class="entry-rail">
        <div class="entry-rail__row">
            <div class="entry-rail__modules" @contextmenu="onContext">
                <Tabs class="entry-rail__tabs" size="sm" overflow="more" :baseline="false" plain-count :aria-label="text('entry.tabs.label')" :items="items" :model-value="props.modelValue" @update:model-value="(value: string) => emit('update:modelValue', value)" />
                <!-- 两个按钮在分页条外面：分页条里只能是分页（ARIA 的 tablist）。 -->
                <IconButton v-if="props.canManage" class="shrink-0" size="sm" icon-class="i-lucide-plus" :disabled="props.reason !== ''" :aria-label="text('properties.manage')" :title="props.reason || text('properties.manage')" aria-haspopup="dialog" data-add-component @click="emit('manage')" />
                <DropdownMenu v-if="menuItems.length > 0" align="end" :items="menuItems" @select="(id: string) => emit('menu', id)">
                    <IconButton class="shrink-0" size="sm" icon-class="i-lucide-ellipsis" :aria-label="text('entry.more')" :title="text('entry.more')" />
                </DropdownMenu>
            </div>
            <ViewSwitch v-if="props.looks.length > 0" class="entry-rail__looks" size="xs" :aria-label="text('entry.views.label')" :options="props.looks.map((item) => ({...item}))" :model-value="props.look || props.looks[0]!.value" data-entry-looks @update:model-value="(value) => emit('update:look', String(value))" />
        </div>
    </div>
</template>

<style scoped>
.entry-rail {
    container-type: inline-size;
}
.entry-rail__row {
    display: flex;
    min-height: 40px;
    align-items: center;
    justify-content: space-between;
    gap: 6px 16px;
}
.entry-rail__modules {
    display: flex;
    min-width: 0;
    flex: 1;
    align-items: center;
    gap: 4px;
}
.entry-rail__tabs {
    min-width: 0;
    flex: 0 1 auto;
}
.entry-rail__looks {
    flex-shrink: 0;
}
.entry-rail__tabs :deep([data-segment-start]) {
    position: relative;
    /* 间隔画成透明的边框：它算进标签自己的宽度，分页条量宽时不会漏掉。 */
    border-left: 17px solid transparent;
    background-clip: padding-box;
}
.entry-rail__tabs :deep([data-segment-start])::before {
    content: "";
    position: absolute;
    top: 30%;
    bottom: 30%;
    left: -9px;
    width: 1px;
    background: var(--divider);
}
/* 窄：分页占满一行，看法换到下一行，不挤分页。 */
@container (max-width: 560px) {
    .entry-rail__row {
        flex-direction: column;
        align-items: stretch;
        padding-bottom: 8px;
    }
    .entry-rail__modules {
        flex: none;
    }
    .entry-rail__looks {
        align-self: flex-start;
    }
}
</style>
