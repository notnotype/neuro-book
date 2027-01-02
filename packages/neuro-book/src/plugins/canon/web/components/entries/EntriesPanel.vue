<script setup lang="ts">
/** 侧栏“设定”的外框（同名 .md）：一行头（标题、看法切换、搜索、筛选、新建）、图鉴墙入口卡与条目树的位置；树由宿主放进默认插槽，命中也由宿主算。 */
import {computed, nextTick, shallowRef, useTemplateRef, watch} from "vue";
import type {Ref} from "vue";

import {Button, ContextMenu, FilterBar, IconButton, Popover, Select, Switch} from "@notnotype/nb-ui/components";
import type {ContextMenuCloseReason, ContextMenuItem, FilterBarOption, SelectOption} from "@notnotype/nb-ui/components";
import {playContentEnter} from "@notnotype/nb-ui/composables";

import type {ViewHeadSlots} from "nbook/plugins/workbench/shared/contracts";
import "nbook/ui/sidebar/sidebar-paper.css";
import SidebarFind from "nbook/ui/sidebar/SidebarFind.vue";
import SidebarModes from "nbook/ui/sidebar/SidebarModes.vue";
import {useSidebarWidth} from "nbook/ui/sidebar/use-sidebar-width";

import {filterCount, NO_FILTER} from "../../entry-catalog";
import type {EntriesMode, EntryFilter} from "../../entry-catalog";
import {FILTER_ALL_ICON, PRESENCE_FILTER_ICONS, resolveKindIcon} from "../../kind-icons";
import {useCanonText} from "../../text";
import EntryCollage from "./EntryCollage.vue";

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
    headSlots?: Pick<ViewHeadSlots, "title" | "afterTitle" | "end"> | null;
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

const modes = computed(() => [
    {value: "tree", label: text("entriesPanel.tree")},
    {value: "kind", label: text("entriesPanel.byKind")},
]);

/* ---------- 换看法：内容从切换的方向进来，首次显示不播 ---------- */

const body = useTemplateRef<HTMLElement>("body");
watch(() => props.mode, (mode) => {
    if (body.value !== null) playContentEnter(body.value, {x: mode === "kind" ? 1 : -1});
}, {flush: "post"});

/* ---------- 窄栏：三枚按钮收进“更多” ---------- */

/** 标题后面还有看法切换，叠着时又有展开标记：比别的头早一点收。 */
const COMPACT_BELOW = 264;
const {compact} = useSidebarWidth(useTemplateRef<HTMLElement>("root"), COMPACT_BELOW);
const moreButton = useTemplateRef<{$el: HTMLElement}>("moreButton");
/** 一枚按钮的元素；它收进“更多”时是“更多”。 */
const toolOf = (button: Readonly<Ref<{$el: HTMLElement} | null>>): HTMLElement | null => (button.value ?? moreButton.value)?.$el ?? null;
const menu = shallowRef<{readonly x: number; readonly y: number} | null>(null);
function toggleMenu(): void {
    const box = moreButton.value?.$el.getBoundingClientRect();
    menu.value = menu.value !== null || box === undefined ? null : {x: box.left, y: box.bottom + 4};
}
/** 菜单里选的事等菜单收起以后再做：搜索框与筛选的浮层要自己拿焦点。 */
let chosen: (() => void) | null = null;
const menuItems = computed<ContextMenuItem[]>(() => [
    {label: text("entriesPanel.find"), iconClass: "i-lucide-search", action: () => { chosen = toggleFind; }},
    {label: filterTitle.value, iconClass: "i-lucide-funnel", action: () => { chosen = () => { filtering.value = true; }; }},
    ...(props.creatable ? [{label: text("entries.createEntry"), iconClass: "i-lucide-plus", ...(props.blockedReason === "" ? {} : {disabled: true, title: props.blockedReason}), action: () => { chosen = () => emit("create"); }}] : []),
]);
function closeMenu(reason: ContextMenuCloseReason): void {
    menu.value = null;
    if (reason !== "outside") moreButton.value?.$el.focus({preventScroll: true});
    const next = chosen;
    chosen = null;
    if (next !== null) void nextTick(next);
}

/* ---------- 搜索 ---------- */

const findBox = useTemplateRef<InstanceType<typeof SidebarFind>>("findBox");
const findButton = useTemplateRef<{$el: HTMLElement}>("findButton");
function toggleFind(): void {
    const open = !props.finding;
    emit("update:finding", open);
    if (open) void nextTick(() => findBox.value?.focus());
}
function closeFind(): void {
    emit("update:finding", false);
    toolOf(findButton)?.focus({preventScroll: true});
}

/* ---------- 筛选 ---------- */

const filtering = shallowRef(false);
const filterButton = useTemplateRef<{$el: HTMLElement}>("filterButton");
watch(filtering, (open) => emit("filtering", open));
const used = computed(() => filterCount(props.filter));
const change = (part: Partial<EntryFilter>): void => emit("update:filter", {...props.filter, ...part});
function clearFilterFromStrip(): void {
    emit("update:filter", NO_FILTER);
    toolOf(filterButton)?.focus({preventScroll: true});
    void nextTick(() => toolOf(filterButton)?.focus({preventScroll: true}));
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
    return slots && slots.title instanceof HTMLElement && slots.afterTitle instanceof HTMLElement && slots.end instanceof HTMLElement ? {title: slots.title, after: slots.afterTitle, end: slots.end} : null;
});
</script>

<template>
    <div ref="root" class="entries-panel" data-entries-panel :data-mode="props.mode">
        <!-- 面板头给了位置就送进去，没有时画在自己顶上；同一份内容，两处不会同时在。 -->
        <header v-show="headAt === null" class="entries-panel__head">
            <Teleport :to="headAt?.title ?? 'body'" :disabled="headAt === null">
                <span class="entries-panel__title" data-entries-title>{{ text("views.entries.title") }}</span>
            </Teleport>
            <Teleport :to="headAt?.after ?? 'body'" :disabled="headAt === null">
                <SidebarModes class="entries-panel__modes" :label="text('entriesPanel.modes')" :options="modes" :model-value="props.mode" data-entries-modes @update:model-value="(value) => emit('update:mode', value as EntriesMode)" />
            </Teleport>
            <span class="min-w-0 flex-1"></span>
            <div class="entries-panel__actions" data-entries-actions>
                <Teleport :to="headAt?.end ?? 'body'" :disabled="headAt === null">
                    <IconButton v-if="!compact" ref="findButton" size="xs" icon-class="i-lucide-search" :aria-pressed="props.finding" :aria-label="text('entriesPanel.find')" :title="text('entriesPanel.find')" class="nbook-toggle entries-panel__tool" data-entries-find @click="props.finding ? closeFind() : toggleFind()" />
                    <span class="entries-panel__filter-trigger">
                        <!-- 窄栏里没有筛选按钮，浮层贴着“更多”。 -->
                        <Popover v-model:open="filtering" align="start" :anchor="compact ? moreButton?.$el ?? null : undefined" :title="text('entriesPanel.filterTitle')" content-class="w-[min(22rem,calc(100vw-24px))]">
                            <template #trigger>
                                <IconButton ref="filterButton" size="xs" icon-class="i-lucide-funnel" :aria-pressed="used > 0" :aria-label="filterTitle" :title="filterTitle" class="nbook-toggle entries-panel__tool" data-entries-filter />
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
                        <IconButton v-if="compact" ref="moreButton" size="xs" icon-class="i-lucide-ellipsis" aria-haspopup="menu" :aria-expanded="menu !== null" :aria-label="text('entriesPanel.more')" :title="text('entriesPanel.more')" class="entries-panel__tool" data-entries-more @click="toggleMenu" />
                        <span class="entries-panel__filter-dot" :data-active="used > 0 ? '' : undefined" aria-hidden="true" />
                    </span>
                    <IconButton v-if="props.creatable && !compact" size="xs" icon-class="i-lucide-plus" :disabled="props.blockedReason !== ''" :aria-label="text('entries.createEntry')" :title="props.blockedReason || text('entries.createEntry')" class="entries-panel__tool" data-entries-create @click="emit('create')" />
                    <!-- 搜索框盖在标题与看法切换上，右边的按钮不动。 -->
                    <SidebarFind
                        ref="findBox"
                        :model-value="props.query"
                        :open="props.finding"
                        :label="text('entriesPanel.find')"
                        :placeholder="text('entriesPanel.findPlaceholder')"
                        :close-label="text('entriesPanel.findClose')"
                        data-entries-find-input
                        @update:model-value="(value) => emit('update:query', value)"
                        @close="closeFind"
                        @submit="emit('open-first')"
                    />
                </Teleport>
            </div>
        </header>
        <ContextMenu v-if="menu !== null" :open="true" :x="menu.x" :y="menu.y" :items="menuItems" :anchor="moreButton?.$el ?? null" @request-close="closeMenu" />
        <!-- 图鉴墙：设定区顶上的一枚入口卡。 -->
        <button v-if="props.gallery !== null" type="button" class="entries-panel__gallery nb-ui-focus-ring" :aria-current="props.gallery.active ? 'page' : undefined" data-collage-scope data-entries-gallery @click="emit('open-gallery')">
            <EntryCollage />
            <span class="entries-panel__gallery-words">
                <span class="entries-panel__gallery-name">{{ text("entriesPanel.gallery") }}</span>
                <span class="entries-panel__gallery-count" data-entries-gallery-count>{{ props.total === null ? "" : text("entriesPanel.galleryCount", {count: props.total}) }}</span>
            </span>
            <span class="entries-panel__gallery-go i-lucide-arrow-right" aria-hidden="true"></span>
        </button>
        <div ref="body" class="entries-panel__body">
            <div v-if="props.hits === 0" class="entries-panel__none" role="status" data-entries-none>
                <p class="m-0">{{ props.query.trim() === "" ? text("entriesPanel.noneFiltered") : text("entriesPanel.none", {query: props.query.trim()}) }}</p>
                <Button v-if="used > 0" size="sm" variant="secondary" @click="emit('update:filter', NO_FILTER)">{{ text("entriesPanel.clear") }}</Button>
            </div>
            <slot v-else />
        </div>
        <!-- 已选条件写在树下面：出现时只缩短树的视口，条目不挪位。 -->
        <Transition name="nb-ui-expand">
            <div v-if="used > 0 && props.hits !== 0" class="nb-ui-expand flex-none">
                <div>
                    <div class="entries-panel__active-filter" role="status" data-entries-active-filter>
                        <span class="entries-panel__active-text" :title="shownFilterSummary">{{ shownFilterSummary }}</span>
                        <span v-if="shownHitsLabel !== ''" class="entries-panel__active-hits">{{ shownHitsLabel }}</span>
                        <button type="button" class="entries-panel__active-clear nb-ui-focus-ring-inset" data-entries-filter-reset @click="clearFilterFromStrip">{{ text("entriesPanel.clear") }}</button>
                    </div>
                </div>
            </div>
        </Transition>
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
    position: relative;
    display: flex;
    height: 36px;
    min-width: 0;
    flex: none;
    align-items: center;
    gap: var(--space-2);
    padding-inline: 16px var(--space-2);
    container-type: inline-size;
}

.entries-panel__title {
    flex: none;
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    white-space: nowrap;
}

/* 图标比名称退后一档；按下的用它自己的强调色。 */
.entries-panel__tool:not([aria-pressed="true"], :hover) {
    color: var(--text-muted);
}

.entries-panel__actions {
    position: relative;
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
    box-shadow: 0 0 0 1.5px var(--shell-tool-surface);
    opacity: 0;
    pointer-events: none;
    transform: scale(0.4);
    transition: opacity var(--motion-fast) var(--ease-layout), transform var(--motion-move) var(--ease-layout);
}

.entries-panel__filter-dot[data-active] {
    opacity: 1;
    transform: none;
}

.entries-panel__active-filter {
    display: flex;
    min-height: 28px;
    align-items: center;
    gap: var(--space-2);
    margin: 4px 10px 8px;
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

/* 入口卡：平时一层浅纸，指过来提亮，正开着时浮起。 */
.entries-panel__gallery {
    display: flex;
    height: 62px;
    flex: none;
    align-items: center;
    gap: 12px;
    margin: 2px 10px 8px;
    padding: 0 12px 0 10px;
    border-radius: var(--radius-panel);
    background: var(--side-tile);
    text-align: left;
    transition: background-color var(--motion-fast) var(--ease-layout), box-shadow var(--motion-base) var(--ease-layout), outline-color var(--motion-fast) var(--ease-layout);
}

.entries-panel__gallery:hover {
    background: var(--bg-panel);
}

.entries-panel__gallery[aria-current="page"] {
    background: var(--bg-panel);
    box-shadow: var(--side-lift);
}

.entries-panel__gallery-words {
    display: grid;
    min-width: 0;
    flex: 1;
}

.entries-panel__gallery-name {
    overflow: hidden;
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    line-height: 20px;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.entries-panel__gallery[aria-current="page"] .entries-panel__gallery-name {
    color: var(--accent-text);
}

/* 还没数全时这一行留着，读到以后名字不跳。 */
.entries-panel__gallery-count {
    height: 18px;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    line-height: 18px;
}

.entries-panel__gallery-go {
    width: 14px;
    height: 14px;
    flex: none;
    color: var(--text-muted);
}

@media (prefers-reduced-motion: reduce) {
    .entries-panel__filter-dot {
        transform: none;
    }
}
</style>
