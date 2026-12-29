<script setup lang="ts">
/** 侧栏“设定”的外框（同名 .md）：看法切换、搜索、筛选、新建与图鉴墙入口；条目树由宿主放进默认插槽，命中也由宿主算。 */
import {computed, nextTick, shallowRef, useTemplateRef, watch} from "vue";

import {Button, FilterBar, IconButton, Input, Popover, Select, Switch, ViewSwitch} from "@notnotype/nb-ui/components";
import type {FilterBarOption, SelectOption, ViewSwitchOption} from "@notnotype/nb-ui/components";
import {playContentEnter} from "@notnotype/nb-ui/composables";

import type {ViewHeadSlots} from "nbook/plugins/workbench/shared/contracts";

import {filterCount, NO_FILTER} from "../../entry-catalog";
import type {EntriesMode, EntryFilter} from "../../entry-catalog";
import {ENTRIES_MODE_ICONS, FILTER_ALL_ICON, PRESENCE_FILTER_ICONS, resolveKindIcon} from "../../kind-icons";
import {useCanonText} from "../../text";

const props = withDefaults(defineProps<{
    mode: EntriesMode;
    finding: boolean;
    query: string;
    filter: EntryFilter;
    kinds: readonly {readonly kind: string; readonly count: number; readonly iconClass?: string}[];
    volumes: readonly {readonly title: string}[];
    hits: number | null;
    /** 条目总数；还没读全时为 null。 */
    total: number | null;
    linkable?: boolean;
    creatable?: boolean;
    blockedReason?: string;
    gallery?: {readonly active: boolean} | null;
    headSlots?: Pick<ViewHeadSlots, "start" | "title" | "end"> | null;
}>(), {linkable: false, creatable: false, blockedReason: "", gallery: null, headSlots: null});

const emit = defineEmits<{
    (event: "update:mode", value: EntriesMode): void;
    (event: "update:finding", value: boolean): void;
    (event: "update:query", value: string): void;
    (event: "update:filter", value: EntryFilter): void;
    /** 筛选的浮层开了、关了：宿主这时才去读整本书的条目。 */
    (event: "filtering", open: boolean): void;
    (event: "create"): void;
    (event: "open-first"): void;
    (event: "open-gallery"): void;
}>();

defineSlots<{default?(): unknown}>();

const text = useCanonText();

const modes = computed<ViewSwitchOption[]>(() => [
    {value: "tree", label: text("entriesPanel.tree"), iconClass: ENTRIES_MODE_ICONS.tree},
    {value: "kind", label: text("entriesPanel.byKind"), iconClass: ENTRIES_MODE_ICONS.kind},
]);

/* ---------- 换看法：内容从切换的方向进来，首次显示不播 ---------- */

const body = useTemplateRef<HTMLElement>("body");
watch(() => props.mode, (mode) => {
    if (body.value !== null) playContentEnter(body.value, {x: mode === "kind" ? 1 : -1});
}, {flush: "post"});

/* ---------- 搜索 ---------- */

const findBox = useTemplateRef<HTMLElement>("findBox");
const findButton = useTemplateRef<{$el: HTMLElement}>("findButton");
function toggleFind(): void {
    const open = !props.finding;
    emit("update:finding", open);
    if (open) void nextTick(() => findBox.value?.querySelector("input")?.focus());
}
function closeFind(): void {
    emit("update:finding", false);
    findButton.value?.$el.focus({preventScroll: true});
}

/* ---------- 筛选 ---------- */

const filtering = shallowRef(false);
const filterButton = useTemplateRef<{$el: HTMLElement}>("filterButton");
watch(filtering, (open) => emit("filtering", open));
const used = computed(() => filterCount(props.filter));
const change = (part: Partial<EntryFilter>): void => emit("update:filter", {...props.filter, ...part});
function clearFilterFromStrip(): void {
    emit("update:filter", NO_FILTER);
    filterButton.value?.$el.focus({preventScroll: true});
    void nextTick(() => filterButton.value?.$el.focus({preventScroll: true}));
}
const kindOptions = computed<FilterBarOption[]>(() => [
    {value: null, label: text("entriesPanel.any"), iconClass: FILTER_ALL_ICON, ...(props.total === null ? {} : {count: props.total})},
    ...props.kinds.map(({kind, count, iconClass}) => ({
        value: kind,
        label: kind === "" ? text("entriesPanel.unsorted") : kind,
        iconClass: resolveKindIcon(kind, iconClass),
        count,
    })),
]);
const volumeOptions = computed<SelectOption[]>(() => [
    {value: "", label: text("entriesPanel.any")},
    ...props.volumes.map((volume, index) => ({value: String(index), label: volume.title})),
]);
const selectedVolume = computed(() => (props.filter.volume === null ? "" : String(props.filter.volume)));
const appearedOptions = computed<FilterBarOption[]>(() => [
    {value: null, label: text("entriesPanel.any"), iconClass: PRESENCE_FILTER_ICONS.all},
    {value: true, label: text("entriesPanel.appeared"), iconClass: PRESENCE_FILTER_ICONS.appeared},
    {value: false, label: text("entries.unappeared"), iconClass: PRESENCE_FILTER_ICONS.unappeared},
]);
const filterTitle = computed(() => (used.value === 0 ? text("entriesPanel.filter") : text("entriesPanel.filterUsed", {count: used.value})));
const filterSummary = computed(() => {
    if (used.value === 0) return "";
    const parts: string[] = [];
    if (props.filter.kind !== null) parts.push(props.filter.kind === "" ? text("entriesPanel.unsorted") : props.filter.kind);
    if (props.filter.volume !== null) parts.push(props.volumes[props.filter.volume]?.title ?? `${text("entriesPanel.volume")} ${String(props.filter.volume + 1)}`);
    if (props.filter.appeared !== null) parts.push(props.filter.appeared ? text("entriesPanel.appeared") : text("entries.unappeared"));
    if (props.filter.foreshadowed) parts.push(text("entriesPanel.foreshadowed"));
    return parts.join(" · ");
});
/** 离场收起过渡期间保留上一帧摘要与命中数，避免摘要条还没收完文字先变空。 */
const lastFilterSummary = shallowRef("");
const lastHitsLabel = shallowRef("");
watch(filterSummary, (summary) => {
    if (summary !== "") lastFilterSummary.value = summary;
}, {immediate: true});
watch([() => props.hits, () => props.total, used], ([hits, total, activeCount]) => {
    if (activeCount > 0 && total !== null && hits !== null) {
        lastHitsLabel.value = text("entriesPanel.hits", {count: hits, total});
    }
}, {immediate: true});
const shownFilterSummary = computed(() => filterSummary.value || lastFilterSummary.value);
const shownHitsLabel = computed(() => (props.total !== null && props.hits !== null ? text("entriesPanel.hits", {count: props.hits, total: props.total}) : lastHitsLabel.value));

/** 面板头里的位置；合同不带 DOM 类型，在这里认成元素。 */
const headAt = computed(() => {
    const slots = props.headSlots;
    return slots && slots.start instanceof HTMLElement && slots.title instanceof HTMLElement && slots.end instanceof HTMLElement ? {start: slots.start, title: slots.title, end: slots.end} : null;
});
</script>

<template>
    <div class="entries-panel" data-entries-panel :data-mode="props.mode">
        <!-- 面板头给了位置就送进去，没有时画在自己顶上；同一份内容，两处不会同时在。 -->
        <header v-show="headAt === null" class="entries-panel__head">
            <Teleport :to="headAt?.start ?? 'body'" :disabled="headAt === null">
                <ViewSwitch class="entries-panel__modes" size="xs" focus-ring="inset" :aria-label="text('entriesPanel.modes')" :options="modes" :model-value="props.mode" data-entries-modes @update:model-value="(value) => emit('update:mode', value as EntriesMode)" />
            </Teleport>
            <Teleport :to="headAt?.title ?? 'body'" :disabled="headAt === null">
                <span class="sr-only">{{ text("views.entries.title") }}</span>
            </Teleport>
            <span class="min-w-0 flex-1"></span>
            <div class="entries-panel__actions" data-entries-actions>
                <Teleport :to="headAt?.end ?? 'body'" :disabled="headAt === null">
                    <IconButton ref="findButton" size="xs" icon-class="i-lucide-search" :aria-pressed="props.finding" :aria-label="text('entriesPanel.find')" :title="text('entriesPanel.find')" class="nbook-toggle" data-entries-find @click="toggleFind" />
                    <span class="entries-panel__filter-trigger">
                        <Popover v-model:open="filtering" align="start" :title="text('entriesPanel.filterTitle')" content-class="w-[min(22rem,calc(100vw-24px))]">
                            <template #trigger>
                                <IconButton ref="filterButton" size="xs" icon-class="i-lucide-list-filter" :aria-pressed="used > 0" :aria-label="filterTitle" :title="filterTitle" class="nbook-toggle" data-entries-filter />
                            </template>
                            <template #header-extra>
                                <span v-if="props.total !== null" class="tabular-nums" data-entries-hits>{{ text("entriesPanel.hits", {count: props.hits ?? props.total, total: props.total}) }}</span>
                            </template>
                            <div class="entries-panel__filters" data-entries-filters>
                                <div class="entries-panel__group">
                                    <span class="entries-panel__label">{{ text("entriesPanel.kind") }}</span>
                                    <FilterBar size="sm" hide-empty :aria-label="text('entriesPanel.kind')" :options="kindOptions" :model-value="props.filter.kind" data-filter="kind" @update:model-value="(value) => change({kind: value as string | null})" />
                                </div>
                                <div v-if="props.volumes.length > 1" class="entries-panel__group">
                                    <span class="entries-panel__label">{{ text("entriesPanel.volume") }}</span>
                                    <Select size="sm" :aria-label="text('entriesPanel.volume')" :options="volumeOptions" :model-value="selectedVolume" data-filter="volume" @update:model-value="(value: string) => change({volume: value === '' ? null : Number(value)})" />
                                </div>
                                <div class="entries-panel__group">
                                    <span class="entries-panel__label">{{ text("entriesPanel.presence") }}</span>
                                    <FilterBar size="sm" :aria-label="text('entriesPanel.presence')" :options="appearedOptions" :model-value="props.filter.appeared" data-filter="appeared" @update:model-value="(value) => change({appeared: value as boolean | null})" />
                                </div>
                                <Switch v-if="props.linkable" class="w-full justify-between" size="sm" label-position="start" :label="text('entriesPanel.foreshadowed')" :model-value="props.filter.foreshadowed" data-filter="foreshadowed" @update:model-value="(value: boolean) => change({foreshadowed: value})" />
                            </div>
                            <template #footer-leading>
                                <Button size="sm" variant="ghost" :disabled="used === 0" data-filter-clear @click="emit('update:filter', NO_FILTER)">{{ text("entriesPanel.clear") }}</Button>
                            </template>
                        </Popover>
                        <span class="entries-panel__filter-dot" :data-active="used > 0 ? '' : undefined" aria-hidden="true" />
                    </span>
                    <IconButton v-if="props.creatable" size="xs" icon-class="i-lucide-plus" :disabled="props.blockedReason !== ''" :aria-label="text('entries.createEntry')" :title="props.blockedReason || text('entries.createEntry')" data-entries-create @click="emit('create')" />
                </Teleport>
            </div>
        </header>
        <Transition name="nb-ui-expand">
            <div v-if="props.finding" class="nb-ui-expand flex-none">
                <div>
                    <div ref="findBox" class="entries-panel__find" @keydown.esc.stop.prevent="closeFind" @keydown.enter.prevent="emit('open-first')">
                        <Input
                            type="text"
                            size="sm"
                            clearable
                            icon-class="i-lucide-search"
                            :model-value="props.query"
                            :clear-label="text('entriesPanel.findClear')"
                            :placeholder="text('entriesPanel.findPlaceholder')"
                            :aria-label="text('entriesPanel.find')"
                            data-entries-find-input
                            @update:model-value="(value) => emit('update:query', String(value ?? ''))"
                        />
                    </div>
                </div>
            </div>
        </Transition>
        <Transition name="nb-ui-expand">
            <div v-if="used > 0 && props.hits !== 0" class="nb-ui-expand flex-none">
                <div>
                    <div class="entries-panel__active-filter" role="status" data-entries-active-filter>
                        <span class="entries-panel__active-text" :title="shownFilterSummary">{{ shownFilterSummary }}</span>
                        <span v-if="shownHitsLabel !== ''" class="entries-panel__active-hits">{{ shownHitsLabel }}</span>
                        <button type="button" class="entries-panel__active-clear nb-ui-focus-ring" data-entries-filter-reset @click="clearFilterFromStrip">{{ text("entriesPanel.clear") }}</button>
                    </div>
                </div>
            </div>
        </Transition>
        <div ref="body" class="entries-panel__body">
            <div v-if="props.hits === 0" class="entries-panel__none" role="status" data-entries-none>
                <p class="m-0">{{ props.query.trim() === "" ? text("entriesPanel.noneFiltered") : text("entriesPanel.none", {query: props.query.trim()}) }}</p>
                <Button v-if="used > 0" size="sm" variant="secondary" @click="emit('update:filter', NO_FILTER)">{{ text("entriesPanel.clear") }}</Button>
            </div>
            <slot v-else />
        </div>
        <footer v-if="props.gallery !== null" class="entries-panel__foot">
            <button type="button" class="entries-panel__gallery nb-ui-focus-ring" :aria-current="props.gallery.active ? 'page' : undefined" data-entries-gallery @click="emit('open-gallery')">
                <span class="i-lucide-layout-grid size-4 shrink-0" aria-hidden="true"></span>
                <span class="min-w-0 flex-1 truncate text-left">{{ text("entriesPanel.gallery") }}</span>
                <span v-if="props.total !== null && props.total > 0" class="entries-panel__gallery-count">{{ props.total }}</span>
            </button>
        </footer>
    </div>
</template>

<style scoped>
.entries-panel {
    display: flex;
    height: 100%;
    min-height: 0;
    min-width: 0;
    flex-direction: column;
    color: var(--text-main);
}

.entries-panel__head {
    container-type: inline-size;
    display: flex;
    /* 与接管面板头保持一致：单行排版，窄栏时左端切换条收敛与截断，右端三枚操作按钮成组不折行。 */
    flex-wrap: nowrap;
    flex-shrink: 0;
    align-items: center;
    min-width: 0;
    gap: var(--space-1);
    padding: var(--space-2) var(--space-2) var(--space-1);
}

.entries-panel__actions {
    display: inline-flex;
    flex: 0 0 auto;
    align-items: center;
    gap: var(--space-1);
}

.entries-panel__filter-trigger {
    position: relative;
    display: inline-flex;
}

.entries-panel__filter-dot {
    position: absolute;
    top: 3px;
    right: 3px;
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
    background: var(--accent-main);
    box-shadow: 0 0 0 1.5px var(--bg-sidebar);
    opacity: 0;
    pointer-events: none;
    transform: scale(0.4);
    transition: opacity var(--motion-fast) var(--ease-layout), transform var(--motion-move) var(--ease-layout);
}

.entries-panel__filter-dot[data-active] {
    opacity: 1;
    transform: none;
}

/* 送进面板头时它前面没有别的东西：与下面条目树的行首留一样的边；窄栏里允许收缩，绝不把右端按钮顶出裁切。 */
.entries-panel__modes {
    flex: 0 1 auto;
    min-width: 0;
    margin-inline-start: var(--space-2);
}

.entries-panel__modes :deep([role="radio"]) {
    overflow: hidden;
}

/* 零跳动占位（inline-grid）默认轨道按 max-content 撑开：极窄侧栏下改用 minmax(0, 1fr) 让文字安全截断而不溢出。 */
.entries-panel__modes :deep(.nb-ui-bold-stable) {
    max-width: 100%;
    grid-template-columns: minmax(0, 1fr);
}

/*
 * 容器查询量的是面板头/独立头的 content-box 宽度（261px 场景侧栏下约 253.5px，275px 默认侧栏下约 267px）：
 * - > 280px（约 >= 288px 宽侧栏）：完整保留选项图标、文案与左缩进；
 * - <= 280px（261px 场景侧栏与 275px 默认侧栏，右端含搜索/筛选/新建/收起四枚按钮）：优先隐藏选项图标并收紧内边距至 --space-3（6px），
 *   确保“目录树 / 按分类”三字完整显示零省略，同时右端操作按钮全部可见；
 * - <= 216px（约 160–224px 极窄侧栏）：进一步收紧内边距至 --space-2（4px），放不下时安全截断文字，保证右端按钮始终不被顶出。
 */
@container (max-width: 280px) {
    .entries-panel__modes {
        margin-inline-start: 0;
    }

    .entries-panel__modes :deep([role="radio"]) {
        padding-inline: var(--space-3);
    }

    .entries-panel__modes :deep([role="radio"] > [aria-hidden="true"]) {
        display: none;
    }
}

@container (max-width: 216px) {
    .entries-panel__modes :deep([role="radio"]) {
        padding-inline: var(--space-2);
    }
}

.entries-panel__find {
    padding: 3px var(--space-3) var(--space-2);
}

.entries-panel__active-filter {
    display: flex;
    min-height: 28px;
    align-items: center;
    gap: var(--space-2);
    margin: 2px var(--space-3) var(--space-1);
    padding: 2px var(--space-1) 2px var(--space-3);
    border-radius: var(--radius-control);
    background: var(--accent-bg);
    color: var(--accent-text);
    font-size: var(--text-xs);
}

.entries-panel__active-text {
    min-width: 0;
    flex: 1;
    overflow: hidden;
    font-weight: var(--weight-medium);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.entries-panel__active-hits {
    flex-shrink: 0;
    opacity: 0.78;
    font-variant-numeric: tabular-nums;
}

.entries-panel__active-clear {
    display: inline-flex;
    min-width: 24px;
    min-height: 24px;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    padding-inline: var(--space-3);
    border-radius: max(2px, calc(var(--radius-control) - 2px));
    color: var(--accent-text);
    font-size: var(--text-2xs);
    font-weight: var(--weight-medium);
    transition: background-color var(--motion-fast) var(--ease-layout), outline-color var(--motion-fast) var(--ease-layout);
}

.entries-panel__active-clear:hover {
    background: color-mix(in srgb, var(--accent-main) 14%, transparent);
}

.entries-panel__body {
    display: flex;
    min-height: 0;
    flex: 1;
    flex-direction: column;
}

.entries-panel__none {
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: var(--space-3);
    padding: var(--space-3) var(--space-5);
    color: var(--text-muted);
    font-size: var(--text-sm);
}

.entries-panel__filters {
    display: flex;
    flex-direction: column;
    gap: 14px;
}

.entries-panel__group {
    display: flex;
    width: 100%;
    min-width: 0;
    flex-direction: column;
    align-items: stretch;
    gap: var(--space-2);
}

.entries-panel__label {
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.entries-panel__foot {
    position: relative;
    flex-shrink: 0;
    padding: var(--space-2);
}

/* 开放式发丝分隔线：两端各缩进 12px，不顶到侧栏卡片边缘。 */
.entries-panel__foot::before {
    content: "";
    position: absolute;
    top: 0;
    right: var(--space-3);
    left: var(--space-3);
    height: var(--border-w);
    background: color-mix(in srgb, var(--divider) 78%, transparent);
}

.entries-panel__gallery {
    display: flex;
    width: 100%;
    height: 30px;
    align-items: center;
    gap: var(--space-2);
    padding-inline: var(--space-3);
    border-radius: var(--radius-control);
    color: var(--text-secondary);
    font-size: var(--text-sm);
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout), outline-color var(--motion-fast) var(--ease-layout);
}

.entries-panel__gallery:hover {
    background: var(--bg-hover);
    color: var(--text-main);
}

.entries-panel__gallery[aria-current="page"] {
    background: var(--accent-bg);
    color: var(--accent-text);
    font-weight: var(--weight-medium);
}

.entries-panel__gallery-count {
    flex-shrink: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

.entries-panel__gallery[aria-current="page"] .entries-panel__gallery-count {
    color: inherit;
}

@media (prefers-reduced-motion: reduce) {
    .entries-panel__filter-dot {
        transform: none;
    }
}
</style>
