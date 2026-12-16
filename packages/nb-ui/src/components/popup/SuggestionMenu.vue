<script setup lang="ts">
import {computed, mergeProps, nextTick, onBeforeUnmount, ref, useId, watch} from "vue";
import {PopoverContent, PopoverPortal, PopoverRoot} from "reka-ui";
import Kbd from "../display/Kbd.vue";
import Spinner from "../display/Spinner.vue";
import Tooltip from "../feedback/Tooltip.vue";
import MenuRow from "./MenuRow.vue";
import PopupScrollbar from "./PopupScrollbar.vue";
import {usePopoverLayer} from "../../composables/usePopoverLayer";
import {usePopupScroll} from "../../composables/usePopupScroll";
import {toCollisionBoundary, toPopoverReference, type PopoverCollisionBoundary} from "./popover-anchor";
import {suggestionOptionId, type SuggestionMenuAnchor, type SuggestionMenuGroup, type SuggestionMenuItem, type SuggestionSide} from "./suggestion-menu";

/**
 * 输入时弹出的候选菜单，焦点留在输入处（行为见同名 `.md`）。
 *
 * 定位走 reka 的 Popover 原语（底下是 floating-ui），与 DropdownMenu 同一套：传送、碰撞夹紧，以及
 * `--reka-popper-available-*` 给外框收矮、收窄；它也把浮层登记为一层，模态 `Dialog` 里照样能接收指针。
 * reka 不公开更底层的 Popper 原语，所以 Popover 给内容写死的三个属性在挂上后去掉，见 `stripDialogSemantics`。
 *
 * 锚点一律换成虚拟锚点并逐帧更新（`updatePositionStrategy: "always"`）：光标的矩形在同一个输入框里变化时，
 * floating-ui 的 autoUpdate 观察不到任何元素变化，只有逐帧读才跟得上。
 */
// 根是 PopoverRoot（不渲染元素），内容又传送出去：调用方的属性要自己接到外框上。
defineOptions({inheritAttrs: false});

const props = withDefaults(defineProps<{
    groups: readonly SuggestionMenuGroup[];
    activeId: string | null;
    anchor?: SuggestionMenuAnchor | null;
    id?: string;
    label?: string;
    /** 列表名字来源的元素 id；与 `label` 二选一，给了 `label` 时不用它。 */
    labelledby?: string;
    loading?: boolean;
    loadingText?: string;
    emptyText?: string;
    side?: SuggestionSide;
    matchAnchorWidth?: boolean;
    sideOffset?: number;
    teleportTarget?: string;
    collisionBoundary?: PopoverCollisionBoundary;
}>(), {
    anchor: null,
    id: undefined,
    label: undefined,
    labelledby: undefined,
    loading: false,
    loadingText: "",
    emptyText: "",
    side: "auto",
    matchAnchorWidth: false,
    sideOffset: 6,
    teleportTarget: undefined,
    collisionBoundary: null,
});

const emit = defineEmits<{
    (e: "select", id: string): void;
    (e: "highlight", id: string): void;
}>();

defineSlots<{
    header?: () => unknown;
    /** 替换名称格（同名 .md 的“行的内容”）；`active` 是这一项当前是不是高亮项。内容要轻：上下键连按时每行都要重算。 */
    "item-label"?: (props: {item: SuggestionMenuItem; active: boolean}) => unknown;
}>();

/** 夹进窗口时四边留的距离，与可用空间的计算是同一个数。 */
const COLLISION_PADDING = 12;
/** `side: "auto"` 时偏好的下方至少要有这么高，否则上方更宽就翻上去。 */
const MIN_SIDE_SPACE = 96;

const generatedId = useId();
const menuId = computed(() => props.id ?? `nb-suggestion-${generatedId}`);
const {zIndex} = usePopoverLayer();
const scroll = usePopupScroll();

const reference = computed(() => toPopoverReference(props.anchor));
const boundary = computed(() => toCollisionBoundary(props.collisionBoundary));

/** 菜单能占的竖直范围：窗口与每个边界元素的交集。 */
function verticalLimits(): {top: number; bottom: number} {
    const elements = boundary.value instanceof Element ? [boundary.value] : boundary.value ?? [];
    return elements.map((element) => element.getBoundingClientRect()).reduce(
        (limits, rect) => ({top: Math.max(limits.top, rect.top), bottom: Math.min(limits.bottom, rect.bottom)}),
        {top: 0, bottom: window.innerHeight},
    );
}

/** 渲染用的分组：给每个可选项排上跨组累计的下标，与 `suggestionMenuOptions` 的顺序一致。 */
const rendered = computed(() => {
    let index = 0;
    return props.groups.map((group, groupIndex) => ({
        id: group.id,
        label: group.label,
        labelId: `${menuId.value}-group-${group.id}`,
        rows: group.items.map((item, itemIndex) => ({
            item,
            domId: item.disabled === true ? undefined : suggestionOptionId(menuId.value, index++),
            // 按位置派生，不拼项自己的 id：业务 id 可能带空格，`aria-describedby` 会把它拆开。禁用项没有选项 id，也要有说明。
            descriptionId: item.description === undefined ? undefined : `${menuId.value}-desc-${String(groupIndex)}-${String(itemIndex)}`,
        })),
    }));
});
/** 整个菜单（跨组）有一项带图标时，其余项也留出图标列，名称左边对齐。 */
const iconColumn = computed(() => props.groups.some((group) => group.items.some((item) => item.iconClass || item.imageUrl)));
const imageColumn = computed(() => props.groups.some((group) => group.items.some((item) => item.imageUrl)));
/** 同理：有一项带状态时每行行尾都留一个图标宽，名称与次要文字的右缘对齐。 */
const statusColumn = computed(() => props.groups.some((group) => group.items.some((item) => item.status !== undefined)));
/**
 * 有一项带 `activeHint` 时，每行都画一枚键帽占住那一列，只有带提示的当前行看得见：键帽多宽列就多宽，高亮换行时名称与
 * 次要文字不挪。自己没有提示的行借菜单里第一个提示占位。
 */
const placeholderHint = computed(() => props.groups.flatMap((group) => group.items).find((item) => item.activeHint !== undefined)?.activeHint);
const STATUS_TONE = {neutral: "text-[var(--text-secondary)]", warning: "text-[var(--status-warning)]", danger: "text-[var(--status-danger)]"} as const;
const empty = computed(() => !props.loading && props.groups.every((group) => group.items.length === 0));

function isActive(item: SuggestionMenuItem): boolean {
    return item.disabled !== true && item.id === props.activeId;
}

function onPointermove(item: SuggestionMenuItem): void {
    if (item.disabled === true || item.id === props.activeId) return;
    emit("highlight", item.id);
}

/**
 * `header` 里能接收焦点的元素（例如搜索框）照常按下；其余地方（项、行内插槽、内边距、标题、加载行）按下都不夺走输入处的焦点：
 * 放行范围只到 `header`，行内插槽里的按钮按下不移走焦点。
 */
const FOCUSABLE = "input, textarea, select, button, a[href], [contenteditable]:not([contenteditable='false']), [tabindex]:not([tabindex='-1'])";
function onSurfaceMousedown(event: MouseEvent): void {
    if (event.target instanceof Element && event.target.closest("[data-suggestion-menu-header]") !== null && event.target.closest(FOCUSABLE) !== null) return;
    event.preventDefault();
}

function onClick(item: SuggestionMenuItem): void {
    if (item.disabled !== true) emit("select", item.id);
}

// 视口也是来源：第一次打开时列表晚于打开那一拍才挂上，带着 `activeId` 打开时要等它出现再滚。
watch([() => props.activeId, () => scroll.viewport.value], async () => {
    await nextTick();
    const row = rendered.value.flatMap((group) => group.rows).find((entry) => isActive(entry.item));
    if (row?.domId !== undefined) scroll.reveal(document.getElementById(row.domId));
});

/*
 * `side: "auto"`：每帧按锚点上下的剩余空间选一侧。不交给 floating-ui 的 flip：flip 在整个菜单放不下时就翻，
 * 而这里要的是“下方还有 96px 就留在下方、由外框收矮”，翻转的门槛与菜单多高无关。
 */
const autoSide = ref<"top" | "bottom">("bottom");
let sideFrame: number | null = null;

function trackSide(): void {
    const anchor = reference.value;
    if (anchor === undefined) {
        sideFrame = null;
        return;
    }
    const rect = anchor.getBoundingClientRect();
    const limits = verticalLimits();
    const below = limits.bottom - rect.bottom - props.sideOffset - COLLISION_PADDING;
    const above = rect.top - limits.top - props.sideOffset - COLLISION_PADDING;
    const next = below >= MIN_SIDE_SPACE || below >= above ? "bottom" : "top";
    if (next !== autoSide.value) autoSide.value = next;
    sideFrame = requestAnimationFrame(trackSide);
}

function stopTrackingSide(): void {
    if (sideFrame !== null) cancelAnimationFrame(sideFrame);
    sideFrame = null;
}

watch(() => [reference.value, props.side] as const, ([anchor, side]) => {
    stopTrackingSide();
    if (anchor !== undefined && side === "auto") trackSide();
}, {immediate: true});
onBeforeUnmount(stopTrackingSide);

const resolvedSide = computed(() => (props.side === "auto" ? autoSide.value : props.side));

const widthClass = computed(() => (props.matchAnchorWidth
    ? "w-[min(var(--reka-popper-anchor-width),var(--reka-popper-available-width))]"
    : "w-max min-w-[min(220px,var(--reka-popper-available-width))] max-w-[min(420px,var(--reka-popper-available-width))]"));

/**
 * Popover 给内容写死了 `role="dialog"`、指向触发器的 `aria-labelledby`（这里没有触发器，是悬空的引用）与焦点范围的
 * `tabindex="-1"`。候选菜单不是对话框，可访问的结构只有里面的 listbox，所以内容每次挂上后去掉这三个属性。Vue 只重写
 * 值变了的属性，这三个值不会变，去掉后不会被写回；reka 升级后若开始每次都写，`SuggestionMenu.test.ts` 会失败。
 */
function stripDialogSemantics(viewport: HTMLElement | null): void {
    const surface = viewport?.closest("[data-suggestion-menu]");
    for (const name of ["role", "aria-labelledby", "tabindex"]) surface?.removeAttribute(name);
}
watch(() => scroll.viewport.value, stripDialogSemantics, {flush: "post"});

defineExpose({
    /** 节点是否在浮层里（浮层传送出去了，不在宿主的 DOM 里）。 */
    contains(node: Node | null): boolean {
        const surface = scroll.viewport.value?.closest("[data-suggestion-menu]");
        return node !== null && surface !== null && surface !== undefined && surface.contains(node);
    },
});
</script>

<template>
    <PopoverRoot :open="reference !== undefined" :modal="false">
        <PopoverPortal :to="props.teleportTarget ?? 'body'">
            <!-- v-bind 写在最前：调用方的属性盖不过后面这些定位与关闭的设定；mousedown 与调用方的监听合并。 -->
            <PopoverContent
                v-bind="mergeProps($attrs, {onMousedown: onSurfaceMousedown})"
                :reference="reference"
                :side="resolvedSide"
                align="start"
                :side-offset="props.sideOffset"
                :avoid-collisions="true"
                :side-flip="false"
                :collision-padding="COLLISION_PADDING"
                :collision-boundary="boundary"
                sticky="always"
                update-position-strategy="always"
                class="nb-ui-popover-surface nb-ui-menu-surface nb-ui-popover-motion nb-ui-popover-motion--enter-only relative flex max-h-[var(--reka-popper-available-height)] flex-col overflow-hidden text-[var(--text-main)] outline-none"
                :class="widthClass"
                :style="{zIndex}"
                data-suggestion-menu
                @open-auto-focus.prevent
                @close-auto-focus.prevent
                @escape-key-down.prevent
                @pointer-down-outside.prevent
                @focus-outside.prevent
                @interact-outside.prevent
            >
                <div v-if="$slots.header" class="shrink-0" data-suggestion-menu-header>
                    <slot name="header" />
                </div>
                <div
                    :id="menuId"
                    :ref="scroll.setViewport"
                    role="listbox"
                    :aria-label="props.label"
                    :aria-labelledby="props.label === undefined ? props.labelledby : undefined"
                    class="nb-ui-popover-scroll w-full"
                    :class="scroll.fadeClass.value"
                    :style="scroll.viewportStyle.value"
                    @scroll="scroll.onScroll"
                >
                    <div
                        v-for="group in rendered"
                        :key="group.id"
                        :role="group.label === undefined ? 'presentation' : 'group'"
                        :aria-labelledby="group.label === undefined ? undefined : group.labelId"
                    >
                        <div v-if="group.label !== undefined" :id="group.labelId" class="nb-ui-menu-label">{{ group.label }}</div>
                        <div
                            v-for="row in group.rows"
                            :id="row.domId"
                            :key="row.item.id"
                            role="option"
                            :class="['nb-ui-menu-item', {'nb-ui-menu-item--image': imageColumn, 'nb-ui-menu-item--described': row.item.description !== undefined}]"
                            :aria-selected="isActive(row.item) ? 'true' : 'false'"
                            :aria-disabled="row.item.disabled === true ? 'true' : undefined"
                            :aria-describedby="row.descriptionId"
                            :data-highlighted="isActive(row.item) ? '' : undefined"
                            :data-disabled="row.item.disabled === true ? '' : undefined"
                            @pointermove="onPointermove(row.item)"
                            @click="onClick(row.item)"
                        >
                            <MenuRow :label="row.item.label" :lead-column="iconColumn" :icon="row.item.iconClass" muted-icon :hint="row.item.hint" :description="row.item.description" :description-id="row.descriptionId">
                                <template v-if="$slots['item-label']" #label>
                                    <slot name="item-label" :item="row.item" :active="isActive(row.item)" />
                                </template>
                                <template v-if="row.item.imageUrl" #lead>
                                    <img :src="row.item.imageUrl" alt="" class="nb-ui-menu-item__image" draggable="false" data-suggestion-menu-image>
                                </template>
                                <template #trailing>
                                    <!-- 键帽只是提示，读屏不读：选择的方式宿主另有说明。 -->
                                    <span v-if="placeholderHint !== undefined" class="ml-2 flex min-w-5 shrink-0 items-center justify-end" aria-hidden="true" data-suggestion-menu-active-hint>
                                        <Kbd size="sm" family="ui" :style="isActive(row.item) && row.item.activeHint !== undefined ? undefined : {visibility: 'hidden'}">{{ row.item.activeHint ?? placeholderHint }}</Kbd>
                                    </span>
                                    <span v-if="statusColumn" class="ml-2 flex w-4 shrink-0 items-center justify-center" data-suggestion-menu-status>
                                        <template v-if="row.item.status !== undefined">
                                            <Tooltip :text="row.item.status.label">
                                                <!-- 不用 Spinner：它自带 role="status"，嵌在选项里会让读屏另报一次“正在加载”；意思由下面的 sr-only 读出。 -->
                                                <span :class="[row.item.status.busy === true ? 'i-lucide-loader-2 animate-spin' : row.item.status.iconClass, STATUS_TONE[row.item.status.tone ?? 'neutral'], 'h-3.5 w-3.5']" aria-hidden="true"></span>
                                            </Tooltip>
                                            <span class="sr-only">{{ row.item.status.label }}</span>
                                        </template>
                                    </span>
                                    <span v-if="row.item.checked === true" class="i-lucide-check h-3.5 w-3.5 shrink-0 text-[var(--text-secondary)]" aria-hidden="true" data-suggestion-menu-checked></span>
                                </template>
                            </MenuRow>
                        </div>
                    </div>
                    <div v-if="empty" class="px-[10px] py-[6px] text-[length:var(--text-xs)] leading-4 text-[var(--text-muted)]" data-suggestion-menu-empty>{{ props.emptyText }}</div>
                </div>
                <div
                    v-if="props.loading"
                    class="flex shrink-0 items-center gap-2 px-[10px] py-[6px] text-[length:var(--text-xs)] leading-4 text-[var(--text-muted)]"
                    role="status"
                    data-suggestion-menu-loading
                >
                    <Spinner size="sm" />
                    <span>{{ props.loadingText }}</span>
                </div>
                <PopupScrollbar :scroll="scroll" />
            </PopoverContent>
        </PopoverPortal>
    </PopoverRoot>
</template>
