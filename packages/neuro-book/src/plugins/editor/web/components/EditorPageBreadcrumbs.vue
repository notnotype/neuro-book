<script setup lang="ts">
/** 页面标签的面包屑：各段由页面给出，带命令的可以点。说明见同名 `.md`。 */
import {computed, ref, watch} from "vue";

import {useEditorText} from "../text";
import type {PageCrumbItem} from "../pages";
import {useCrumbFit} from "./crumb-fit";

const props = withDefaults(defineProps<{items: ReadonlyArray<PageCrumbItem>; focusSeq?: number}>(), {focusSeq: 0});
const emit = defineEmits<{(event: "escape"): void}>();

const t = useEditorText();
const nav = ref<HTMLElement | null>(null);
/** 可点的段的下标（最后一段是当前页，不可点）。 */
const runnable = computed(() => props.items.flatMap((item, index) => (item.run !== undefined && index < props.items.length - 1 ? [index] : [])));
/** roving tabindex：在 Tab 顺序里的那一段；它不再可点时回到第一个可点的。 */
const focused = ref(-1);
const tabStop = computed(() => (shownRunnable.value.includes(focused.value) ? focused.value : shownRunnable.value[0] ?? -1));

/** 放不下时先收中间的段，再只留最后一段（输出 60）；最后一段不可点，那时没有可点的段。 */
const roleOf = (index: number): "edge" | "middle" | "last" => (index === props.items.length - 1 ? "last" : index === 0 ? "edge" : "middle");
const fit = useCrumbFit({
    nav,
    content: () => props.items.map((item) => item.label).join("\n"),
    changed: () => {
        if (nav.value?.contains(document.activeElement) !== true || shownRunnable.value.includes(focused.value)) return;
        const next = shownRunnable.value.at(-1);
        if (next === undefined) emit("escape");
        else focusAt(next);
    },
});
/** 看得见的可点的段。 */
const shownRunnable = computed(() => runnable.value.filter((index) => fit.value === "all" || (fit.value === "ends" && roleOf(index) === "edge")));

function focusAt(index: number): void {
    focused.value = index;
    nav.value?.querySelector<HTMLElement>(`[data-page-crumb="${String(index)}"]`)?.focus();
}

function onKeydown(event: KeyboardEvent, index: number): void {
    const stops = shownRunnable.value;
    const at = stops.indexOf(index);
    const target = event.key === "ArrowLeft" ? stops[at - 1] : event.key === "ArrowRight" ? stops[at + 1] : event.key === "Home" ? stops[0] : event.key === "End" ? stops.at(-1) : undefined;
    if (target !== undefined) {
        event.preventDefault();
        focusAt(target);
    } else if (event.key === "Escape") {
        event.preventDefault();
        emit("escape");
    }
}

// 命令 `focus-breadcrumbs`：焦点放到最后一个可点的段。
watch(() => props.focusSeq, (next, previous) => {
    const last = shownRunnable.value.at(-1);
    if (next !== previous && next > 0 && last !== undefined) focusAt(last);
});
</script>

<template>
    <nav v-if="items.length > 0" ref="nav" class="editor-page-crumbs" :aria-label="t('crumbs.pageLabel')" data-editor-page-breadcrumbs>
        <div class="editor-page-crumbs__row" data-crumb-row>
            <template v-for="(item, index) in items" :key="index">
                <span v-if="index === 1 && items.length > 2" data-crumb="more" class="editor-page-crumbs__more" :title="items.map((segment) => segment.label).join(' › ')" aria-hidden="true">
                    <span class="i-lucide-chevron-right editor-page-crumbs__separator"></span>
                    <span>…</span>
                </span>
                <span v-if="index > 0" :data-crumb="roleOf(index)" data-crumb-arrow class="i-lucide-chevron-right editor-page-crumbs__separator" aria-hidden="true"></span>
                <button
                    v-if="runnable.includes(index)"
                    type="button"
                    class="editor-page-crumbs__segment is-action nb-ui-focus-ring-inset"
                    :data-crumb="roleOf(index)"
                    :tabindex="tabStop === index ? 0 : -1"
                    :title="item.label"
                    :data-page-crumb="index"
                    @click="item.run?.()"
                    @focus="focused = index"
                    @keydown="(event: KeyboardEvent) => onKeydown(event, index)"
                >
                    <span>{{ item.label }}</span>
                </button>
                <span v-else class="editor-page-crumbs__segment" :data-crumb="roleOf(index)" :title="item.label" :aria-current="index === items.length - 1 ? 'page' : undefined" :data-page-crumb="index">
                    <span>{{ item.label }}</span>
                </span>
            </template>
        </div>
    </nav>
</template>

<style scoped>
/* 尺寸与文件的面包屑（EditorBreadcrumbs）一致：两种标签来回切时这一行不跳。 */
.editor-page-crumbs {
    min-width: 0;
    height: 32px;
    padding-inline: 10px;
    overflow: hidden;
    font-size: var(--text-xs);
    color: var(--text-secondary);
    background: var(--panel-surface);
    white-space: nowrap;
}

.editor-page-crumbs__row {
    display: flex;
    align-items: center;
    gap: 2px;
    width: max-content;
    height: 100%;
}

.editor-page-crumbs__more {
    align-items: center;
    gap: 6px;
    padding-right: 4px;
    color: var(--text-muted);
}

.editor-page-crumbs__separator {
    flex: none;
    width: 14px;
    height: 14px;
    color: var(--text-muted);
}

.editor-page-crumbs__segment {
    display: flex;
    flex: none;
    align-items: center;
    height: 24px;
    padding-inline: 4px;
    border-radius: 6px;
}

.editor-page-crumbs__segment.is-action:hover {
    color: var(--text-main);
    background: var(--bg-hover);
}

.editor-page-crumbs__segment[aria-current="page"] {
    color: var(--text-main);
}
</style>
