<script setup lang="ts">
/**
 * 待处理视图的骨架（同名 .md；docs/specs/canon/author-ui.md 输出 23）。受控：各组的行、展开、选中与详情都由宿主给。
 */
import {computed, nextTick, ref, watch} from "vue";

import {Button, OverlayScrollbar} from "@notnotype/nb-ui/components";

import type {PendingDetailModel, PendingGroup, PendingRow, PendingTarget} from "../../pending";
import {rovingKeydown, tabbableRow} from "../../roving";
import {useCanonText} from "../../text";
import PendingDetail from "./PendingDetail.vue";
import WorldStatus from "../entry-page/WorldStatus.vue";

export interface PendingGroupState {
    readonly rows: readonly PendingRow[];
    readonly count: number | null;
    readonly loading: boolean;
    readonly more: boolean;
}

const GROUPS: readonly PendingGroup[] = ["pending", "hints", "handled"];

const props = withDefaults(defineProps<{
    groups: Readonly<Record<PendingGroup, PendingGroupState>>;
    expanded: readonly PendingGroup[];
    selected?: {readonly group: PendingGroup; readonly key: string} | null;
    detail?: PendingDetailModel | null;
    notes?: readonly string[];
    holder?: string;
    disconnected?: boolean;
    readOnly?: string;
}>(), {selected: null, detail: null, notes: () => [], holder: "", disconnected: false, readOnly: ""});

const emit = defineEmits<{
    (event: "update:expanded", value: PendingGroup[]): void;
    (event: "select", group: PendingGroup, key: string): void;
    (event: "more", group: PendingGroup): void;
    (event: "open", target: PendingTarget): void;
    (event: "open-chapter", chapter: string): void;
    (event: "break-exclusive"): void;
    (event: "retry"): void;
}>();

const text = useCanonText();
const list = ref<HTMLElement | null>(null);
const listScroller = ref<HTMLElement | null>(null);
const detailScroller = ref<HTMLElement | null>(null);

/** 行的键在三组里各自唯一；`data-row` 带上组，焦点移动按它找行（逐个比 `dataset`，键里可能有引号，不拼选择器）。 */
const rowId = (group: PendingGroup, key: string): string => `${group}:${key}`;
const shownRows = computed(() => GROUPS.filter((group) => props.expanded.includes(group)).flatMap((group) => props.groups[group].rows.map((row) => rowId(group, row.key))));
const tabbable = computed(() => tabbableRow(shownRows.value, props.selected === null ? null : rowId(props.selected.group, props.selected.key)));
const isSelected = (group: PendingGroup, key: string): boolean => props.selected?.group === group && props.selected.key === key;

// 焦点在列表里时选中的那一行消失（世界变了、宿主换了选中）：焦点落到了页面上，移到新选中的那一行，键盘还能接着移。
let focusInList = false;
const onListFocusIn = (): void => {
    focusInList = true;
};
const onListFocusOut = (event: FocusEvent): void => {
    focusInList = event.relatedTarget instanceof Node && list.value?.contains(event.relatedTarget) === true;
};
watch(() => props.selected, async (selected) => {
    if (!focusInList || selected === null) return;
    await nextTick();
    const active = document.activeElement;
    if (active !== null && active !== document.body && list.value?.contains(active) === true) return;
    const id = rowId(selected.group, selected.key);
    [...(list.value?.querySelectorAll<HTMLElement>("[data-row]") ?? [])].find((row) => row.dataset.row === id)?.focus();
});

function toggle(group: PendingGroup): void {
    emit("update:expanded", props.expanded.includes(group) ? props.expanded.filter((item) => item !== group) : [...props.expanded, group]);
}
</script>

<template>
    <div class="pending-view" data-pending-view>
        <WorldStatus class="pending-view__world" :disconnected="props.disconnected" :read-only="props.readOnly" @retry="emit('retry')" />
        <div v-if="props.holder !== ''" class="pending-view__note pending-view__busy" data-pending-busy>
            <span class="i-lucide-lock pending-view__note-icon" aria-hidden="true" />
            <span role="status">{{ text("pending.busy", {holder: props.holder}) }}</span>
            <Button size="xs" focus-ring="inset" variant="ghost" data-pending-break @click="emit('break-exclusive')">{{ text("pending.breakExclusive.action") }}</Button>
        </div>
        <p v-for="(note, index) in props.notes" :key="index" class="pending-view__note" role="status" data-pending-incomplete>
            <span class="i-lucide-info pending-view__note-icon" aria-hidden="true" />
            <span class="min-w-0">{{ note }}</span>
        </p>
        <div class="pending-view__body">
            <div class="pending-view__pane pending-view__pane--list">
                <div ref="listScroller" class="pending-view__scroll">
                    <div ref="list" @keydown="rovingKeydown($event, list)" @focusin="onListFocusIn" @focusout="onListFocusOut">
                        <section v-for="group in GROUPS" :key="group" class="pending-view__group" :data-pending-group="group">
                            <button
                                type="button"
                                class="pending-view__toggle nb-ui-focus-ring-inset"
                                :aria-expanded="props.expanded.includes(group)"
                                data-pending-toggle
                                @click="toggle(group)"
                            >
                                <span class="i-lucide-chevron-down pending-view__chevron" aria-hidden="true" />
                                <span>{{ text(`pending.groups.${group}`) }}</span>
                                <span v-if="props.groups[group].count !== null" class="pending-view__count" data-pending-count>{{ props.groups[group].count }}</span>
                            </button>
                            <template v-if="props.expanded.includes(group)">
                                <p v-if="props.groups[group].loading && props.groups[group].rows.length === 0" class="pending-view__grid pending-view__state" aria-busy="true">
                                    <span class="pending-view__icon"><span class="i-lucide-loader-circle pending-view__spin" aria-hidden="true" /></span>
                                    <span>{{ text("pending.loading") }}</span>
                                </p>
                                <p v-else-if="props.groups[group].rows.length === 0" class="pending-view__grid pending-view__state" data-pending-empty>
                                    <span class="pending-view__icon"><span class="i-lucide-check pending-view__empty-mark" aria-hidden="true" /></span>
                                    <span>{{ text(`pending.empty.${group}`) }}</span>
                                </p>
                                <ul v-else class="pending-view__rows" :aria-label="text(`pending.groups.${group}`)">
                                    <li
                                        v-for="row in props.groups[group].rows"
                                        :key="row.key"
                                        class="pending-view__grid pending-view__row nb-ui-focus-ring-inset"
                                        :data-row="rowId(group, row.key)"
                                        :tabindex="tabbable === rowId(group, row.key) ? 0 : -1"
                                        :aria-current="isSelected(group, row.key) ? 'true' : undefined"
                                        data-pending-row
                                        @focusin="emit('select', group, row.key)"
                                    >
                                        <span class="pending-view__icon"><span class="pending-view__dot" role="img" :aria-label="text(`pending.groups.${group}`)" :title="text(`pending.groups.${group}`)" data-pending-mark /></span>
                                        <span class="pending-view__row-text" :title="row.text" data-pending-row-text>{{ row.text }}</span>
                                        <span v-if="row.place !== ''" class="pending-view__row-place" :title="row.place" data-pending-row-place>{{ row.place }}</span>
                                    </li>
                                </ul>
                                <div v-if="props.groups[group].more" class="pending-view__more">
                                    <Button size="xs" variant="ghost" focus-ring="inset" data-pending-more @click="emit('more', group)">{{ text("pending.more") }}</Button>
                                </div>
                            </template>
                        </section>
                    </div>
                </div>
                <OverlayScrollbar :target="listScroller" />
            </div>
            <div class="pending-view__pane pending-view__pane--detail" :aria-label="text('pending.detail.label')" role="region">
                <div ref="detailScroller" class="pending-view__scroll pending-view__scroll--detail">
                    <PendingDetail v-if="props.detail !== null" :detail="props.detail" @open="emit('open', $event)" @open-chapter="emit('open-chapter', $event)" />
                    <div v-else class="pending-view__blank" data-pending-no-selection>
                        <span class="i-lucide-text-select pending-view__blank-icon" aria-hidden="true" />
                        <p class="pending-view__blank-text">{{ text("pending.noSelection") }}</p>
                    </div>
                </div>
                <OverlayScrollbar :target="detailScroller" />
            </div>
        </div>
    </div>
</template>

<style scoped>
.pending-view {
    display: flex;
    flex-direction: column;
    height: 100%;
    min-height: 0;
    background: var(--panel-surface);
    container-type: inline-size;
}

.pending-view__world {
    padding-inline: calc(var(--view-inset-inline, 10px) + 10px);
}

.pending-view__note {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    align-items: center;
    gap: 8px;
    min-height: 28px;
    margin: 0;
    padding-inline: calc(var(--view-inset-inline, 10px) + 10px);
    color: var(--text-secondary);
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
}

.pending-view__note-icon {
    flex: none;
    width: 13px;
    height: 13px;
    color: var(--text-muted);
}

.pending-view__busy .pending-view__note-icon {
    color: var(--status-warning);
}

/* 窄时上下排、各占一半；宽 640 像素以上左右排（输出 23）。 */
.pending-view__body {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    min-height: 0;
}

.pending-view__pane {
    position: relative;
    flex: 1 1 0;
    min-height: 0;
    min-width: 0;
}

.pending-view__pane--detail {
    border-top: var(--border-w) solid var(--divider);
}

@container (min-width: 640px) {
    .pending-view__body {
        flex-direction: row;
    }

    .pending-view__pane--list {
        flex: 0 0 44%;
        min-width: 240px;
    }

    .pending-view__pane--detail {
        border-top: 0;
        border-left: var(--border-w) solid var(--divider);
    }
}

.pending-view__scroll {
    height: 100%;
    overflow-y: auto;
    padding: 0 var(--view-inset-inline, 10px) var(--space-2);
}

.pending-view__scroll--detail {
    padding: 6px 16px 10px;
}

.pending-view__group + .pending-view__group {
    margin-top: var(--space-1);
}

/* 组头是一行小标题，比行矮一档，画法同“后台任务”的项目组头；箭头与行首的状态标记落在同一列。 */
.pending-view__toggle {
    display: grid;
    grid-template-columns: 18px auto minmax(0, 1fr);
    column-gap: 8px;
    align-items: center;
    justify-items: start;
    width: 100%;
    min-height: 28px;
    padding: 0 10px;
    border: 0;
    border-radius: var(--radius-button-md);
    background: none;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    text-align: start;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.pending-view__toggle:hover {
    background: color-mix(in srgb, var(--text-main) 5%, transparent);
}

.pending-view__chevron {
    width: 13px;
    height: 13px;
    justify-self: center;
    color: var(--text-muted);
    transition: transform var(--motion-move) var(--ease-layout);
}

.pending-view__toggle[aria-expanded="false"] .pending-view__chevron {
    transform: rotate(-90deg);
}

.pending-view__count {
    color: var(--text-muted);
    font-weight: var(--weight-normal);
    font-variant-numeric: tabular-nums;
}

.pending-view__grid {
    display: grid;
    grid-template-columns: 18px minmax(0, 1fr);
    column-gap: 8px;
    align-items: center;
    min-height: 36px;
    padding-inline: 10px;
    border-radius: var(--radius-button-md);
    line-height: var(--leading-ui);
}

.pending-view__icon {
    display: grid;
    place-items: center;
}

.pending-view__state {
    margin: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.pending-view__empty-mark {
    width: 13px;
    height: 13px;
}

.pending-view__spin {
    width: 13px;
    height: 13px;
    color: var(--status-info);
    animation: pending-view-spin calc(var(--motion-enter) * 3.6) linear infinite;
}

@keyframes pending-view-spin {
    to {
        transform: rotate(360deg);
    }
}

@media (prefers-reduced-motion: reduce) {
    .pending-view__spin {
        animation: none;
    }
}

.pending-view__rows {
    margin: 0;
    padding: 0;
    list-style: none;
}

/* 位置可以是“「一句话」”（最多 16 字）：最多占行宽的 34%，再长就截断，全文在悬停提示里；不封顶它会挤掉行文字。 */
.pending-view__row {
    grid-template-columns: 18px minmax(0, 1fr) fit-content(34%);
    color: var(--text-main);
    font-size: var(--text-sm);
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}

.pending-view__row:hover {
    background: color-mix(in srgb, var(--text-main) 5%, transparent);
}

/* 选中的一行同工作流列表的选中项：微抬的纸面加一圈细描边。 */
.pending-view__row[aria-current="true"],
.pending-view__row[aria-current="true"]:hover {
    background: var(--surface-subtle-on-paper, var(--bg-subtle));
    box-shadow: inset 0 0 0 var(--border-w) color-mix(in srgb, var(--border-strong) 55%, transparent);
}

/* 状态标记与“后台任务”同一套：待处理是带晕的橙点，只是提示是空心圈，已处理是绿点；读屏与悬停另有组名。 */
.pending-view__dot {
    width: 7px;
    height: 7px;
    border-radius: var(--radius-pill);
    box-shadow: inset 0 0 0 1.5px var(--text-muted);
}

[data-pending-group="pending"] .pending-view__dot {
    background: var(--status-warning);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--status-warning) 14%, transparent);
}

[data-pending-group="handled"] .pending-view__dot {
    background: var(--status-success);
    box-shadow: none;
}

.pending-view__row-text,
.pending-view__row-place {
    overflow: hidden;
    min-width: 0;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.pending-view__row-text {
    font-weight: var(--weight-medium);
    font-variant-numeric: tabular-nums;
}

.pending-view__row-place {
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

.pending-view__more {
    /* 按钮自己有 8px 内边距，减掉它文字才与行文字对齐。 */
    padding-inline-start: 28px;
}

.pending-view__blank {
    display: flex;
    min-height: 100%;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-2);
    color: var(--text-secondary);
    text-align: center;
}

.pending-view__blank-icon {
    width: 20px;
    height: 20px;
    color: var(--text-muted);
}

.pending-view__blank-text {
    margin: 0;
    font-size: var(--text-xs);
}
</style>
