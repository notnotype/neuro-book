<script setup lang="ts">
/**
 * 右栏第一层区域切换栏（同名 .md，docs/specs/ui/workbench-layout.md 输出 50 的“右栏的顶头”）：
 * 仅在 IDE 模式右栏有 ≥2 个容器时显示，36px 紧凑轻薄工具面切换条，只显示容器/工具名，不混入 Bot 人名或头像。
 * 每一格都是原生拖动源与落点，标记与 `WorkbenchRegionStrip` 一致。
 */
import {Tooltip} from "@notnotype/nb-ui/components";
import {useLayoutExtent} from "@notnotype/nb-layout/vue";
import {nbTarget} from "@notnotype/nb-page-agent/attrs";
import {computed, ref, useTemplateRef, watch} from "vue";

import {AUXILIARY_HEADER_COMPACT_PX, AUXILIARY_HEADER_NARROW_PX, fitPinned, planAuxiliaryHeader} from "../auxiliary-header";
import type {AuxiliaryHeaderEntry} from "../auxiliary-header";
import {useEntryDragFlip} from "./use-drag-flip";
import WorkbenchViewsMenu from "./WorkbenchViewsMenu.vue";

defineOptions({name: "WorkbenchAuxiliaryHeader"});

const props = withDefaults(defineProps<{
    entries: ReadonlyArray<AuxiliaryHeaderEntry>;
    labels: {
        readonly group: string;
        readonly more: string;
        readonly moreCurrent: (name: string) => string;
        readonly moreWaiting: string;
        readonly waiting: (name: string, count: number) => string;
    } & InstanceType<typeof WorkbenchViewsMenu>["$props"]["labels"];
    /** 一行的搬家菜单开着。 */
    menuOpen?: boolean;
    dragHint?: string;
    /** 正被拖着的入口：留着位置、看不见。 */
    placeholder?: string | null;
    /** 拖着的视图放下会并进它。 */
    highlighted?: string | null;
}>(), {menuOpen: false, dragHint: "", placeholder: null, highlighted: null});

const emit = defineEmits<{
    (event: "select", id: string): void;
    (event: "context-menu", id: string, at: {readonly x: number; readonly y: number}): void;
    (event: "pin", id: string, on: boolean): void;
}>();

const PLACEHOLDER_ICON = "i-lucide-circle-help";
/** 两侧内边距、格与格的缝，同下面的样式。 */
const PAD_PX = 20;
const GAP_PX = 3;

const root = useTemplateRef<HTMLElement>("root");
const list = useTemplateRef<HTMLElement>("list");
const ruler = useTemplateRef<HTMLElement>("ruler");
const more = useTemplateRef<HTMLElement>("more");
const extent = useLayoutExtent(root);
/** 右栏收起的过渡里宽是 0：照显示着的时候画。 */
const width = computed<number | null>((last) => {
    const now = extent.value?.width ?? null;
    return now !== null && now > 0 ? now : last ?? null;
});
const narrow = computed(() => width.value !== null && width.value < AUXILIARY_HEADER_NARROW_PX);
const compact = computed(() => width.value !== null && width.value < AUXILIARY_HEADER_COMPACT_PX);

// ─── 基础席位与钉选测量 ──────────────────────────────────────────────────

const basePlan = computed(() => planAuxiliaryHeader(props.entries, Number.POSITIVE_INFINITY));
const baseIds = computed(() => {
    if (props.entries.length <= 2) return new Set(props.entries.map((entry) => entry.id));
    const primary = props.entries.filter((entry) => entry.role !== "tool");
    const lead = primary.length >= 2 ? primary : [...primary, ...props.entries.filter((entry) => !primary.includes(entry)).slice(0, 2 - primary.length)];
    return new Set(lead.map((entry) => entry.id));
});
const lead = computed(() => props.entries.filter((entry) => baseIds.value.has(entry.id)));
const pinned = computed(() => props.entries.filter((entry) => !baseIds.value.has(entry.id) && entry.pinned));
const pinnedRoom = ref(Number.POSITIVE_INFINITY);
const tight = ref(false);
function measure(): void {
    const host = ruler.value;
    if (host === null || width.value === null) return;
    if (narrow.value) {
        pinnedRoom.value = 0;
        tight.value = false;
        return;
    }
    const widths = (kind: string): number[] => [...host.querySelectorAll<HTMLElement>(`[data-ruler="${kind}"]`)].map((element) => element.offsetWidth);
    const taken = widths("lead").reduce((sum, value) => sum + value + GAP_PX, 0);
    const fitted = fitPinned(widths("pinned"), width.value - PAD_PX - taken, GAP_PX);
    pinnedRoom.value = fitted.count;
    tight.value = fitted.tight;
}
watch([width, () => [...lead.value, ...pinned.value].map((entry) => `${entry.id}:${entry.label}`).join("\n")], measure, {flush: "post", immediate: true});

const plan = computed(() => (props.entries.length <= 2 ? basePlan.value : planAuxiliaryHeader(props.entries, pinnedRoom.value)));

// ─── 各格交互 ─────────────────────────────────────────────────────────────

const textOf = (entry: AuxiliaryHeaderEntry): string => (narrow.value ? entry.shortLabel ?? entry.label : entry.label);
const nameOf = (entry: AuxiliaryHeaderEntry): string => (entry.waiting > 0 ? props.labels.waiting(entry.label, entry.waiting) : entry.label);

function onTab(entry: AuxiliaryHeaderEntry): void {
    menuShown.value = false;
    if (!entry.pressed) emit("select", entry.id);
}

/** 菜单键没有可靠的指针坐标：开在这一格下面。 */
function onContextMenu(event: MouseEvent, id: string | null): void {
    event.preventDefault();
    if (id === null) return;
    if (event.button === 0 && event.clientX === 0 && event.clientY === 0) {
        const rect = (event.currentTarget as HTMLElement).getBoundingClientRect();
        emit("context-menu", id, {x: rect.left, y: rect.bottom});
        return;
    }
    emit("context-menu", id, {x: event.clientX, y: event.clientY});
}

/** 这一行里左右方向键走；上下留给浮层。Tab 照旧逐个停。 */
function onKeydown(event: KeyboardEvent): void {
    if (event.altKey || event.ctrlKey || event.metaKey || event.defaultPrevented) return;
    const buttons = [...(list.value?.querySelectorAll<HTMLElement>("[data-auxiliary-tab]") ?? [])];
    const at = buttons.indexOf(event.target as HTMLElement);
    if (at === -1) return;
    const next = event.key === "ArrowRight" ? buttons[at + 1] : event.key === "ArrowLeft" ? buttons[at - 1] : event.key === "Home" ? buttons[0] : event.key === "End" ? buttons.at(-1) : undefined;
    if (next === undefined) return;
    event.preventDefault();
    next.focus();
}

useEntryDragFlip({
    container: list,
    keys: () => plan.value.tabs.map((entry) => entry.id),
    active: () => props.placeholder !== null,
    excludeKey: () => props.placeholder,
    moveClass: "workbench-auxiliary-header__frame--moving",
});

// ─── “更多”浮层 ──────────────────────────────────────────────────────────

const menuShown = ref(false);
watch(() => props.placeholder, (dragging) => {
    if (dragging !== null) menuShown.value = false;
});
</script>

<template>
    <div ref="root" class="workbench-auxiliary-header" data-region-strip="auxiliarybar" data-auxiliary-header :data-narrow="narrow ? '' : undefined" :data-compact="compact ? '' : undefined">
        <div class="workbench-auxiliary-header__row">
            <div ref="list" class="workbench-auxiliary-header__nav" role="group" :aria-label="labels.group" data-region-entries @keydown="onKeydown">
                <div v-for="entry in plan.tabs" :key="entry.id" :data-flip-key="entry.id" class="workbench-auxiliary-header__frame" data-entry-frame :class="{'workbench-auxiliary-header__frame--placeholder': entry.id === placeholder}" :aria-hidden="entry.id === placeholder ? 'true' : undefined">
                    <Tooltip :text="entry.tooltip" :disabled="(entry.tooltip === textOf(entry) && !compact) || menuShown" side="bottom">
                        <button
                            type="button"
                            class="workbench-auxiliary-header__tab nb-ui-focus-ring"
                            :class="[`workbench-auxiliary-header__tab--${entry.role}`, {'workbench-auxiliary-header__tab--on': entry.pressed, 'workbench-auxiliary-header__tab--merge': entry.id === highlighted}]"
                            :aria-pressed="entry.pressed"
                            :aria-label="nameOf(entry)"
                            :aria-description="dragHint === '' ? undefined : dragHint"
                            :data-region-entry="entry.id"
                            :data-tool-entry="entry.id"
                            :data-tool-view="entry.viewId ?? undefined"
                            :data-tool-merge="entry.id === highlighted ? '' : undefined"
                            :data-auxiliary-role="entry.role"
                            data-auxiliary-tab
                            v-bind="nbTarget('workbench.container', entry.id)"
                            @mousedown.prevent
                            @click="onTab(entry)"
                            @contextmenu="onContextMenu($event, entry.id)"
                        >
                            <span class="workbench-auxiliary-header__mark">
                                <span class="workbench-auxiliary-header__icon" :class="entry.icon ?? PLACEHOLDER_ICON" aria-hidden="true"></span>
                                <span v-if="entry.waiting > 0" class="workbench-auxiliary-header__corner" aria-hidden="true" data-auxiliary-waiting></span>
                            </span>
                            <span class="workbench-auxiliary-header__label" :data-label="textOf(entry)"><span>{{ textOf(entry) }}</span></span>
                        </button>
                    </Tooltip>
                </div>
                <div v-if="plan.menuEntries.length > 0" class="workbench-auxiliary-header__frame workbench-auxiliary-header__frame--more" data-entry-frame :class="{'workbench-auxiliary-header__frame--placeholder': plan.current !== null && plan.current.id === placeholder}">
                    <Tooltip :text="plan.current === null ? labels.more : labels.moreCurrent(plan.current.tooltip)" :disabled="menuShown" side="bottom">
                        <!-- 写着当前视图时它就是那个视图的入口：能拖、能右键。 -->
                        <button
                            ref="more"
                            type="button"
                            class="workbench-auxiliary-header__tab workbench-auxiliary-header__tab--more nb-ui-focus-ring"
                            :class="{'workbench-auxiliary-header__tab--on': plan.current !== null, 'workbench-auxiliary-header__tab--merge': plan.current !== null && plan.current.id === highlighted}"
                            :aria-label="plan.current !== null ? labels.moreCurrent(plan.current.label) : plan.waiting ? labels.moreWaiting : labels.more"
                            :aria-description="plan.current === null || dragHint === '' ? undefined : dragHint"
                            aria-haspopup="dialog"
                            :aria-expanded="menuShown"
                            :aria-pressed="plan.current === null ? undefined : true"
                            :data-region-entry="plan.current?.id"
                            :data-tool-entry="plan.current?.id"
                            :data-tool-view="plan.current?.viewId ?? undefined"
                            data-auxiliary-more
                            data-auxiliary-tab
                            v-bind="plan.current === null ? {} : nbTarget('workbench.container', plan.current.id)"
                            @mousedown.prevent
                            @click="menuShown = !menuShown"
                            @contextmenu="onContextMenu($event, plan.current?.id ?? null)"
                        >
                            <span class="workbench-auxiliary-header__mark">
                                <span class="workbench-auxiliary-header__icon" :class="plan.current === null ? 'i-lucide-ellipsis' : plan.current.icon ?? PLACEHOLDER_ICON" aria-hidden="true"></span>
                                <span v-if="plan.waiting" class="workbench-auxiliary-header__corner" aria-hidden="true" data-auxiliary-more-waiting></span>
                            </span>
                            <span v-if="plan.current !== null && !tight" class="workbench-auxiliary-header__label" :data-label="textOf(plan.current)"><span>{{ textOf(plan.current) }}</span></span>
                            <span v-if="plan.current !== null && !tight" class="workbench-auxiliary-header__chevron i-lucide-chevron-down" aria-hidden="true"></span>
                        </button>
                    </Tooltip>
                </div>
            </div>
        </div>
        <!-- 量尺：基础席与钉选项各自该占多宽，不占布局位置、不进可访问树。 -->
        <div ref="ruler" class="workbench-auxiliary-header__ruler" aria-hidden="true">
            <span v-for="entry in [...lead, ...pinned]" :key="entry.id" class="workbench-auxiliary-header__tab" :data-ruler="baseIds.has(entry.id) ? 'lead' : 'pinned'">
                <span class="workbench-auxiliary-header__mark"><span class="workbench-auxiliary-header__icon"></span></span>
                <span class="workbench-auxiliary-header__label" :data-label="entry.label"></span>
            </span>
        </div>
        <WorkbenchViewsMenu
            v-model:open="menuShown"
            :anchor="more"
            :boundary="root"
            :entries="plan.menuEntries"
            :labels="labels"
            :menu-open="menuOpen"
            @select="(id: string) => emit('select', id)"
            @pin="(id: string, on: boolean) => emit('pin', id, on)"
            @context-menu="(id: string, at: {readonly x: number; readonly y: number}) => emit('context-menu', id, at)"
        />
    </div>
</template>

<style scoped>
/* 量宽的就是根：根上没有内边距；微浅一阶工具面色阶承托浮起亮纸片，与下方第二层视图头靠色阶自然分层、不画层间硬线。 */
.workbench-auxiliary-header {
    position: relative;
    width: 100%;
    height: 100%;
    min-width: 0;
    background: color-mix(in srgb, var(--bg-subtle) 58%, var(--panel-surface, var(--bg-panel)));
    user-select: none;
}

.workbench-auxiliary-header__row {
    display: flex;
    align-items: center;
    gap: 4px;
    height: 100%;
    padding-inline: 10px;
}

.workbench-auxiliary-header__nav {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    gap: 3px;
    min-width: 0;
}

.workbench-auxiliary-header__frame {
    display: flex;
    flex: 0 0 auto;
    min-width: 0;
}

/* 挤的时候只让最后这一格缩：前面的不挪。 */
.workbench-auxiliary-header__frame--more {
    flex-shrink: 1;
}

.workbench-auxiliary-header__frame--moving {
    transition: transform var(--motion-move) var(--ease-layout);
}

.workbench-auxiliary-header__frame--placeholder {
    visibility: hidden;
    transform: none !important;
}

.workbench-auxiliary-header__tab {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
    height: 26px;
    padding: 0 9px;
    border-radius: var(--radius-control);
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    white-space: nowrap;
    touch-action: none;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}

.workbench-auxiliary-header__tab:hover {
    background: color-mix(in srgb, var(--text-main) 5.5%, transparent);
    color: var(--text-main);
}

.workbench-auxiliary-header__tab--more {
    gap: 4px;
    max-width: 128px;
    padding: 0 7px;
}

/* 选中项无底槽单独浮起为亮纸片。 */
.workbench-auxiliary-header__tab--on,
.workbench-auxiliary-header__tab--on:hover {
    background: var(--surface-elevated, var(--panel-surface));
    box-shadow:
        0 0 0 1px color-mix(in srgb, var(--text-main) 9%, transparent),
        0 1px 2px color-mix(in srgb, var(--shadow-color) 6%, transparent);
    color: var(--text-main);
    font-weight: var(--weight-strong);
}

:root[data-nb-appearance="dark"] .workbench-auxiliary-header__tab--on {
    box-shadow:
        0 0 0 1px color-mix(in srgb, var(--text-main) 12%, transparent),
        0 1px 3px color-mix(in srgb, var(--shadow-color) 35%, transparent);
}

.workbench-auxiliary-header__tab--merge,
.workbench-auxiliary-header__tab--merge:hover {
    background: var(--layout-merge-fill);
    box-shadow: inset 0 0 0 var(--layout-merge-border-width) var(--layout-merge-border);
}

/* 粗体的宽预先留好，选中切换时旁边一像素都不挪。 */
.workbench-auxiliary-header__label {
    display: inline-grid;
    min-width: 0;
}

.workbench-auxiliary-header__label > span {
    overflow: hidden;
    text-overflow: ellipsis;
}

.workbench-auxiliary-header__label::after {
    height: 0;
    overflow: hidden;
    font-weight: var(--weight-strong);
    visibility: hidden;
    content: attr(data-label);
}

.workbench-auxiliary-header__mark {
    position: relative;
    display: grid;
    flex: none;
    place-items: center;
}

.workbench-auxiliary-header__icon {
    flex: none;
    width: 14px;
    height: 14px;
}

.workbench-auxiliary-header__chevron {
    flex: none;
    width: 12px;
    height: 12px;
    color: var(--text-muted);
    transition: transform var(--motion-move) var(--ease-layout);
}

[aria-expanded="true"] > .workbench-auxiliary-header__chevron {
    transform: rotate(180deg);
}

/* 待处理提醒点挂在图标角上，不占流内宽度。 */
.workbench-auxiliary-header__corner {
    position: absolute;
    top: -2px;
    right: -3px;
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
    background: var(--status-warning-accent, var(--status-warning));
    box-shadow: 0 0 0 1.5px var(--shell-tool-surface, var(--bg-panel));
}

.workbench-auxiliary-header[data-narrow] .workbench-auxiliary-header__tab {
    gap: 4px;
    padding: 0 7px;
}

.workbench-auxiliary-header[data-narrow] .workbench-auxiliary-header__tab--more {
    max-width: 96px;
}

/* 最窄一档只剩图标，名字在悬停提示与可访问名称里。 */
.workbench-auxiliary-header[data-compact] .workbench-auxiliary-header__row .workbench-auxiliary-header__label {
    display: none;
}

.workbench-auxiliary-header__ruler {
    position: absolute;
    top: 0;
    left: 0;
    display: flex;
    height: 0;
    overflow: hidden;
    visibility: hidden;
    pointer-events: none;
}

.workbench-auxiliary-header__ruler > * {
    flex: none;
}
</style>
