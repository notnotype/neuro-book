<script setup lang="ts">
/**
 * 右栏的顶头（同名 .md，docs/specs/ui/workbench-layout.md 输出 50 的“右栏的顶头”）：一行三格加右端，IDE 布局的右栏只有它，没有竖排的入口。
 * 每一项都是拖动源与落点，标记和 `WorkbenchRegionStrip` 相同，拖动会话按同一套规则量它。
 */
import {IconButton, Popover, Tooltip} from "@notnotype/nb-ui/components";
import {useLayoutExtent} from "@notnotype/nb-layout/vue";
import {nbTarget} from "@notnotype/nb-page-agent/attrs";
import {computed, nextTick, onBeforeUnmount, ref, useTemplateRef, watch} from "vue";

import {entryCountText} from "../../shared/entry-count";
import {AUXILIARY_HEADER_COMPACT_PX, AUXILIARY_HEADER_NARROW_PX, fitPinned, planAuxiliaryHeader} from "../auxiliary-header";
import type {AuxiliaryHeaderEntry} from "../auxiliary-header";
import {useEntryDragFlip} from "./use-drag-flip";
import WorkbenchViewsMenu from "./WorkbenchViewsMenu.vue";

/** 名单浮层里给消息视图的几个位置：视图把名单送进 `head`、`main`，把当前 Bot 的几个面送进 `after`。 */
export interface RosterElements {
    readonly head: HTMLElement;
    readonly main: HTMLElement;
    readonly foot: HTMLElement;
    readonly after: HTMLElement;
}

defineOptions({name: "WorkbenchAuxiliaryHeader"});

const props = withDefaults(defineProps<{
    entries: ReadonlyArray<AuxiliaryHeaderEntry>;
    labels: {
        readonly group: string;
        readonly more: string;
        readonly moreCurrent: (name: string) => string;
        readonly moreWaiting: string;
        readonly waiting: (name: string, count: number) => string;
        readonly roster: string;
        readonly backToChat: string;
    } & InstanceType<typeof WorkbenchViewsMenu>["$props"]["labels"];
    /** 对话的名单能不能开（消息视图把名单借出来了）；不能时点当前 Bot 不做什么，也不画箭头。 */
    roster?: boolean;
    rosterOpen?: boolean;
    /** 一行的搬家菜单开着。 */
    menuOpen?: boolean;
    dragHint?: string;
    /** 正被拖着的入口：留着位置、看不见。 */
    placeholder?: string | null;
    /** 拖着的视图放下会并进它。 */
    highlighted?: string | null;
}>(), {roster: false, rosterOpen: false, menuOpen: false, dragHint: "", placeholder: null, highlighted: null});

const emit = defineEmits<{
    (event: "select", id: string): void;
    (event: "context-menu", id: string, at: {readonly x: number; readonly y: number}): void;
    (event: "pin", id: string, on: boolean): void;
    (event: "update:roster-open", open: boolean): void;
    /** 名单浮层的位置挂上或拆掉（null）。 */
    (event: "roster-elements", elements: RosterElements | null): void;
}>();

defineSlots<{
    /** 并进这一行的头：视图的动作。 */
    default?(): unknown;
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

// ─── 钉着的放得下几个 ────────────────────────────────────────────────────

const lead = computed(() => props.entries.filter((entry) => entry.role !== "tool"));
const pinned = computed(() => props.entries.filter((entry) => entry.role === "tool" && entry.pinned));
const pinnedRoom = ref(Number.POSITIVE_INFINITY);
/** 钉着的露出来之后剩得不多：“更多”只画图标，不另给“回到对话”（点当前对话也回得去）。只看宽度，不看此刻是哪个视图，切换时不变。 */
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

const plan = computed(() => planAuxiliaryHeader(props.entries, pinnedRoom.value));
const tools = computed(() => props.entries.filter((entry) => entry.role === "tool"));
const bot = computed(() => props.entries.find((entry) => entry.role === "bot") ?? null);
/** 右端的“回到对话”：看着别的工具时才有。 */
const backToChat = computed(() => (!tight.value && bot.value !== null && props.entries.some((entry) => entry.pressed && entry.role === "tool") ? bot.value : null));

// ─── 各格 ─────────────────────────────────────────────────────────────────

const textOf = (entry: AuxiliaryHeaderEntry): string => (narrow.value ? entry.shortLabel ?? entry.label : entry.label);
const nameOf = (entry: AuxiliaryHeaderEntry): string => (entry.waiting > 0 ? props.labels.waiting(entry.label, entry.waiting) : entry.label);
/** 和格子上写的字一样时不弹。 */
const tipOf = (entry: AuxiliaryHeaderEntry): string => (entry.pressed && opensRoster(entry) ? props.labels.roster : entry.tooltip);
const opensRoster = (entry: AuxiliaryHeaderEntry): boolean => entry.role === "bot" && props.roster;

/** 有头像的地址加载不出来：画图标。换了地址再试。 */
const brokenAvatar = ref<string | null>(null);
const avatarOf = (entry: AuxiliaryHeaderEntry): string | null => (entry.avatar === null || entry.avatar === brokenAvatar.value ? null : entry.avatar);

function onTab(entry: AuxiliaryHeaderEntry): void {
    menuShown.value = false;
    if (entry.pressed && opensRoster(entry)) emit("update:roster-open", !props.rosterOpen);
    else emit("select", entry.id);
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

// ─── 浮层 ─────────────────────────────────────────────────────────────────

const menuShown = ref(false);
watch(() => props.rosterOpen, (open) => {
    if (open) menuShown.value = false;
});
// 拖起来就收：浮层盖着落点。
watch(() => props.placeholder, (dragging) => {
    if (dragging === null) return;
    menuShown.value = false;
    emit("update:roster-open", false);
});

const botButton = computed<HTMLElement | null>(() => {
    void plan.value;
    return props.rosterOpen ? list.value?.querySelector<HTMLElement>('[data-auxiliary-role="bot"]') ?? null : null;
});
const rosterHead = ref<HTMLElement | null>(null);
const rosterMain = ref<HTMLElement | null>(null);
const rosterFoot = ref<HTMLElement | null>(null);
const rosterAfter = ref<HTMLElement | null>(null);
/** 浮层收起时先淡出再拆：位置到拆掉才收回，名单不在淡出前先空掉。 */
watch([rosterHead, rosterMain, rosterFoot, rosterAfter], ([head, main, foot, after]) => {
    const elements = head !== null && main !== null && foot !== null && after !== null ? {head, main, foot, after} : null;
    emit("roster-elements", elements);
    // 名单是视图随后送进来的，浮层打开那一刻里面还没有能聚焦的东西。
    if (elements !== null) void nextTick(() => nextTick(() => {
        if (document.activeElement?.closest("[data-auxiliary-roster]") != null && !elements.head.contains(document.activeElement)) elements.head.querySelector("input")?.focus({preventScroll: true});
    }));
}, {flush: "post"});
onBeforeUnmount(() => emit("roster-elements", null));
</script>

<template>
    <div ref="root" class="workbench-auxiliary-header" data-region-strip="auxiliarybar" data-auxiliary-header :data-narrow="narrow ? '' : undefined" :data-compact="compact ? '' : undefined">
        <div class="workbench-auxiliary-header__row">
            <div ref="list" class="workbench-auxiliary-header__nav" role="group" :aria-label="labels.group" data-region-entries @keydown="onKeydown">
                <div v-for="entry in plan.tabs" :key="entry.id" :data-flip-key="entry.id" class="workbench-auxiliary-header__frame" data-entry-frame :class="{'workbench-auxiliary-header__frame--placeholder': entry.id === placeholder}" :aria-hidden="entry.id === placeholder ? 'true' : undefined">
                    <Tooltip :text="tipOf(entry)" :disabled="tipOf(entry) === textOf(entry) && !compact || menuShown || rosterOpen" side="bottom">
                        <button
                            type="button"
                            class="workbench-auxiliary-header__tab nb-ui-focus-ring"
                            :class="[`workbench-auxiliary-header__tab--${entry.role}`, {'workbench-auxiliary-header__tab--on': entry.pressed, 'workbench-auxiliary-header__tab--merge': entry.id === highlighted}]"
                            :aria-pressed="entry.pressed"
                            :aria-label="nameOf(entry)"
                            :aria-description="dragHint === '' ? undefined : dragHint"
                            :aria-haspopup="opensRoster(entry) ? 'dialog' : undefined"
                            :aria-expanded="opensRoster(entry) ? rosterOpen : undefined"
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
                            <span class="workbench-auxiliary-header__mark" :class="{'workbench-auxiliary-header__mark--avatar': entry.role === 'bot'}">
                                <img v-if="avatarOf(entry) !== null" :src="avatarOf(entry)!" alt="" class="workbench-auxiliary-header__avatar" draggable="false" @error="brokenAvatar = entry.avatar">
                                <span v-else class="workbench-auxiliary-header__icon" :class="entry.icon ?? PLACEHOLDER_ICON" aria-hidden="true"></span>
                                <span v-if="entry.role === 'bot' && entry.waiting > 0" class="workbench-auxiliary-header__count" aria-hidden="true" data-auxiliary-waiting>{{ entryCountText(entry.waiting) }}</span>
                                <span v-else-if="entry.waiting > 0" class="workbench-auxiliary-header__corner" aria-hidden="true" data-auxiliary-waiting></span>
                            </span>
                            <span class="workbench-auxiliary-header__label" :data-label="textOf(entry)"><span>{{ textOf(entry) }}</span></span>
                            <span v-if="opensRoster(entry)" class="workbench-auxiliary-header__chevron i-lucide-chevron-down" aria-hidden="true"></span>
                        </button>
                    </Tooltip>
                </div>
                <div v-if="tools.length > 0" class="workbench-auxiliary-header__frame workbench-auxiliary-header__frame--more" data-entry-frame :class="{'workbench-auxiliary-header__frame--placeholder': plan.current !== null && plan.current.id === placeholder}">
                    <Tooltip :text="plan.current === null ? labels.more : labels.moreCurrent(plan.current.tooltip)" :disabled="menuShown || rosterOpen" side="bottom">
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
                                <span class="workbench-auxiliary-header__icon" :class="plan.current === null ? 'i-lucide-layout-grid' : plan.current.icon ?? PLACEHOLDER_ICON" aria-hidden="true"></span>
                                <span v-if="plan.waiting" class="workbench-auxiliary-header__corner" aria-hidden="true" data-auxiliary-more-waiting></span>
                            </span>
                            <span v-if="plan.current !== null && !tight" class="workbench-auxiliary-header__label" :data-label="textOf(plan.current)"><span>{{ textOf(plan.current) }}</span></span>
                            <span v-if="!tight" class="workbench-auxiliary-header__chevron i-lucide-chevron-down" aria-hidden="true"></span>
                        </button>
                    </Tooltip>
                </div>
            </div>
            <div class="workbench-auxiliary-header__end">
                <slot></slot>
                <IconButton v-if="backToChat !== null" size="sm" icon-class="i-lucide-message-square" :title="labels.backToChat" :aria-label="labels.backToChat" class="workbench-auxiliary-header__act" data-auxiliary-back @click="emit('select', backToChat.id)" />
            </div>
        </div>
        <!-- 量尺：露着的与钉着的各格该有多宽，不占位置，不进可访问树。 -->
        <div ref="ruler" class="workbench-auxiliary-header__ruler" aria-hidden="true">
            <span v-for="entry in [...lead, ...pinned]" :key="entry.id" class="workbench-auxiliary-header__tab" :class="`workbench-auxiliary-header__tab--${entry.role}`" :data-ruler="entry.role === 'tool' ? 'pinned' : 'lead'">
                <span class="workbench-auxiliary-header__mark" :class="{'workbench-auxiliary-header__mark--avatar': entry.role === 'bot'}"><span class="workbench-auxiliary-header__icon"></span></span>
                <span class="workbench-auxiliary-header__label" :data-label="entry.label"></span>
                <span v-if="opensRoster(entry)" class="workbench-auxiliary-header__chevron"></span>
            </span>
        </div>
        <WorkbenchViewsMenu
            v-model:open="menuShown"
            :anchor="more"
            :boundary="root"
            :entries="tools"
            :labels="labels"
            :menu-open="menuOpen"
            @select="(id: string) => emit('select', id)"
            @pin="(id: string, on: boolean) => emit('pin', id, on)"
            @context-menu="(id: string, at: {readonly x: number; readonly y: number}) => emit('context-menu', id, at)"
        />
        <Popover
            :open="rosterOpen && botButton !== null"
            :anchor="botButton"
            side="bottom"
            align="start"
            :side-offset="6"
            :label="labels.roster"
            content-class="workbench-auxiliary-roster"
            data-auxiliary-roster
            @update:open="(open: boolean) => emit('update:roster-open', open)"
        >
            <div class="workbench-auxiliary-roster__box">
                <!-- 当前 Bot 的几个面：选了就看那一面，浮层收起。 -->
                <div ref="rosterAfter" class="workbench-auxiliary-roster__faces" data-auxiliary-roster-faces @click="emit('update:roster-open', false)"></div>
                <div ref="rosterHead" class="workbench-auxiliary-roster__head"></div>
                <div ref="rosterMain" class="workbench-auxiliary-roster__main"></div>
                <div ref="rosterFoot" hidden></div>
            </div>
        </Popover>
    </div>
</template>

<!-- 浮层送到页面根上，外框的类不带本组件的作用域。 -->
<style>
.workbench-auxiliary-roster {
    width: min(332px, calc(100vw - 20px));
    height: min(576px, calc(var(--reka-popover-content-available-height) - 30px));
    min-height: 240px;
    padding: 0;
    border-radius: 14px;
    overflow: hidden;
}

.workbench-auxiliary-roster__box {
    display: flex;
    flex-direction: column;
    height: 100%;
}

.workbench-auxiliary-roster__faces:not(:empty) {
    display: flex;
    flex: none;
    padding: 8px 10px 0;
}

/* 对话头在标题与切换之间画的分隔线，这里没有标题。 */
.workbench-auxiliary-roster__faces > [aria-hidden="true"]:empty {
    display: none;
}

.workbench-auxiliary-roster__head:not(:empty) {
    display: flex;
    flex: none;
    align-items: center;
    padding: 8px 10px 4px;
}

.workbench-auxiliary-roster__main {
    display: flex;
    flex: 1 1 0;
    flex-direction: column;
    min-height: 0;
}
</style>

<style scoped>
/* 量宽的就是根：根上没有内边距。 */
.workbench-auxiliary-header {
    position: relative;
    width: 100%;
    height: 100%;
    min-width: 0;
    user-select: none;
}

.workbench-auxiliary-header::after {
    position: absolute;
    right: 14px;
    bottom: 0;
    left: 14px;
    height: 1px;
    background: var(--divider);
    content: "";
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
    flex: 0 1 auto;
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
    /* 拖着排序时它由宿主写位移跟手，不参与换位过渡。 */
    transform: none !important;
}

.workbench-auxiliary-header__tab {
    position: relative;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    height: 32px;
    padding: 0 9px;
    border-radius: 9px;
    color: var(--text-secondary);
    font-size: 13px;
    font-weight: 500;
    white-space: nowrap;
    /* 每一格都是拖动源：触摸按住起拖。 */
    touch-action: none;
    transition: background-color var(--motion-fast), color var(--motion-fast), box-shadow var(--motion-fast);
}

.workbench-auxiliary-header__tab:hover {
    background: color-mix(in srgb, var(--text-main) 5.5%, transparent);
    color: var(--text-main);
}

.workbench-auxiliary-header__tab--bot {
    gap: 9px;
    max-width: 148px;
    padding: 0 8px 0 5px;
}

.workbench-auxiliary-header__tab--more {
    gap: 4px;
    max-width: 126px;
    padding: 0 7px;
}

/* 选中的单独浮起，没有底槽。 */
.workbench-auxiliary-header__tab--on,
.workbench-auxiliary-header__tab--on:hover {
    background: var(--surface-elevated, var(--panel-surface));
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--text-main) 9%, transparent), 0 1px 2px color-mix(in srgb, var(--shadow-color) 6%, transparent);
    color: var(--text-main);
    font-weight: 600;
}

:root[data-nb-appearance="dark"] .workbench-auxiliary-header__tab--on {
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--text-main) 11%, transparent), 0 1px 3px color-mix(in srgb, var(--shadow-color) 35%, transparent);
}

.workbench-auxiliary-header__tab--merge,
.workbench-auxiliary-header__tab--merge:hover {
    background: var(--layout-merge-fill);
    box-shadow: inset 0 0 0 var(--layout-merge-border-width) var(--layout-merge-border);
}

/* 粗体的宽预先留好，选中时旁边的不挪。 */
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
    font-weight: 600;
    visibility: hidden;
    content: attr(data-label);
}

.workbench-auxiliary-header__mark {
    position: relative;
    display: grid;
    flex: none;
    place-items: center;
}

.workbench-auxiliary-header__mark--avatar {
    width: 22px;
    height: 22px;
}

.workbench-auxiliary-header__avatar {
    display: block;
    width: 100%;
    height: 100%;
    border-radius: 50%;
    background: var(--bg-subtle);
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--text-main) 11%, transparent);
    object-fit: cover;
}

:root[data-nb-appearance="dark"] .workbench-auxiliary-header__avatar {
    filter: brightness(0.93);
}

.workbench-auxiliary-header__icon {
    flex: none;
    width: 14px;
    height: 14px;
}

.workbench-auxiliary-header__chevron {
    flex: none;
    width: 13px;
    height: 13px;
    color: var(--text-muted);
    transition: transform var(--motion-move) var(--ease-layout);
}

[aria-expanded="true"] > .workbench-auxiliary-header__chevron {
    transform: rotate(180deg);
}

/* 件数挂在头像角上，不占这一行的宽。 */
.workbench-auxiliary-header__count {
    position: absolute;
    top: -5px;
    right: -6px;
    box-sizing: border-box;
    min-width: 14px;
    height: 14px;
    padding: 0 3px;
    border-radius: 7px;
    background: var(--status-warning-accent, var(--status-warning));
    box-shadow: 0 0 0 1.5px var(--bg-panel);
    color: var(--text-inverse);
    font-size: 10px;
    font-weight: 600;
    font-variant-numeric: tabular-nums;
    line-height: 14px;
    text-align: center;
}

.workbench-auxiliary-header__corner {
    position: absolute;
    top: -3px;
    right: -3px;
    width: 6px;
    height: 6px;
    border-radius: 50%;
    background: var(--status-warning-accent, var(--status-warning));
    box-shadow: 0 0 0 1.5px var(--bg-panel);
}

.workbench-auxiliary-header[data-narrow] .workbench-auxiliary-header__tab {
    gap: 4px;
    padding: 0 7px;
    font-size: 12.5px;
}

.workbench-auxiliary-header[data-narrow] .workbench-auxiliary-header__tab--bot {
    gap: 8px;
    max-width: 106px;
    padding: 0 6px 0 4px;
}

.workbench-auxiliary-header[data-narrow] .workbench-auxiliary-header__tab--more {
    max-width: 96px;
}

.workbench-auxiliary-header__end {
    display: flex;
    flex: 1 0 auto;
    align-items: center;
    align-self: stretch;
    justify-content: flex-end;
    gap: 2px;
    /* 视图送来的标题很长时自己截断，不把前面的格挤没。 */
    max-width: 50%;
}

/* 最窄的一档只剩图标，名字在提示与读屏名称里。 */
.workbench-auxiliary-header[data-compact] .workbench-auxiliary-header__row .workbench-auxiliary-header__label {
    display: none;
}

.workbench-auxiliary-header[data-compact] .workbench-auxiliary-header__end {
    flex-shrink: 1;
    min-width: 0;
    overflow: hidden;
}

.workbench-auxiliary-header__act {
    flex: none;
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
