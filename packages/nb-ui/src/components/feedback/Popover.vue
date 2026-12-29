<script setup lang="ts">
import {
    PopoverArrow,
    PopoverClose,
    PopoverContent,
    PopoverPortal,
    PopoverRoot,
    PopoverTrigger,
} from "reka-ui";
import type {HTMLAttributes} from "vue";
import {computed, mergeProps, onBeforeUnmount, ref, useId, useSlots, watch} from "vue";
import {usePopoverLayer} from "../../composables/usePopoverLayer";
import {cn} from "../../utils/cn";
import type {ClassValue} from "../../utils/cn";
import {elementOf} from "../../utils/element-of";
import {toCollisionBoundary, type PopoverCollisionBoundary} from "../popup/popover-anchor";

defineOptions({inheritAttrs: false});

const {zIndex: popoverZIndex} = usePopoverLayer();

/** 定位用的参照：一块会随滚动变的矩形（floating-ui 的虚拟元素）。 */
export interface PopoverReference {
    getBoundingClientRect(): DOMRect;
    readonly contextElement?: Element;
}


const props = withDefaults(defineProps<{
    open?: boolean;
    defaultOpen?: boolean;
    side?: "top" | "right" | "bottom" | "left";
    sideOffset?: number;
    align?: "start" | "center" | "end";
    avoidCollisions?: boolean;
    modal?: boolean;
    contentClass?: string;
    arrow?: boolean;
    /**
     * 锚在调用方给的元素上，不用 `trigger` 插槽（同名 .md 的“锚在外部元素上”）：开关只由 `open` 决定，按 Escape 关掉后焦点回到它，
     * 在它上面按下不算点外面。默认不给。
     */
    anchor?: HTMLElement | null;
    /**
     * 定位用的矩形，代替 `anchor` 的外框（同名 .md 的“锚在外部元素上”）：锚点高到贴着它放不下面板时，调用方改贴锚点里的一小块。
     * 只管定位；焦点还给谁、按在哪里不算点外面仍看 `anchor`。默认不给。
     */
    reference?: PopoverReference | null;
    /**
     * 避让时以哪块区域为界（缺省是视口）：浮层不越出这块元素，例如编辑区里的浮层不盖到侧栏上。只在 `avoidCollisions` 时起作用。
     */
    collisionBoundary?: PopoverCollisionBoundary;
    /** 面板（读屏当作对话框）的可读名字。默认不给；没给时用 `title` 的文字。 */
    label?: string;
    /** 头左侧的标题；给了它（或 `header-extra`、`footer`、`footer-leading` 之一）面板就分成头、身、脚三段（同名 .md 的“头、身、脚”）。 */
    title?: string;
} & /* @vue-ignore */ HTMLAttributes>(), {
    open: undefined,
    defaultOpen: false,
    side: "bottom",
    sideOffset: 6,
    align: "center",
    avoidCollisions: true,
    modal: false,
    contentClass: "",
    arrow: false,
    anchor: undefined,
    reference: null,
    collisionBoundary: null,
    label: undefined,
    title: undefined,
});

const slots = useSlots();
function omitClass(attrs: Record<string, unknown>): Record<string, unknown> {
    const rest: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(attrs)) {
        if (key !== "class" && value !== undefined) rest[key] = value;
    }
    return rest;
}
// `useSlots()` 给的对象不是响应式的，放进 computed 会一直停在第一次的结果（打开后才给 `footer` 时脚不出现）：每次渲染现取。
const hasHead = (): boolean => (props.title !== undefined && props.title !== "") || slots["header-extra"] !== undefined;
const hasFoot = (): boolean => slots.footer !== undefined || slots["footer-leading"] !== undefined;
/**
 * 结构模式：头、身、脚任一给了就是，根上不再有 `p-3`，内边距归身，头脚通栏。根排成纵列、只有身能缩：调用方在
 * `contentClass` 里限了最大高度时，身在头脚之间滚动，脚不被挤出面板。
 */
const structured = (): boolean => hasHead() || hasFoot();
const contentMergedClass = (extraClass: unknown): string =>
    cn(
        "nb-ui-popover-surface nb-surface-glass-elevated nb-ui-popover-motion relative text-[var(--text-main)] outline-none select-none max-w-[calc(100vw-32px)]",
        structured() ? "flex flex-col" : "p-3",
        props.arrow ? "nb-popover--arrow" : "",
        props.contentClass,
        extraClass as ClassValue,
    );
const bodyRef = ref<HTMLElement | null>(null);

const TABBABLE = "input:not([disabled]):not([type='hidden']), textarea:not([disabled]), select:not([disabled]), button:not([disabled]), a[href], [contenteditable]:not([contenteditable='false']), [tabindex]:not([tabindex='-1'])";
/**
 * 结构模式下初始焦点优先落在身里：reka 按 DOM 顺序聚焦第一个可聚焦元素，头右侧要是放了按钮，焦点就落在那里，
 * 而不是身里的字段。身里没有可聚焦元素时仍交给 reka。
 */
function onOpenAutoFocus(event: Event): void {
    if (!structured()) return;
    // 跳过退出 Tab 顺序的（漫游组里的非当前项）；看不见的元素 `focus()` 不起作用，接着试下一个；一个都没接住就交给 reka。
    for (const target of bodyRef.value?.querySelectorAll<HTMLElement>(TABBABLE) ?? []) {
        if (target.getAttribute("tabindex") === "-1") continue;
        target.focus({preventScroll: true});
        if (document.activeElement !== target) continue;
        event.preventDefault();
        return;
    }
}

const titleId = useId();
/** 面板里的一个空占位，用来找到上游渲染的面板元素。 */
const marker = ref<HTMLElement | null>(null);
/**
 * 上游在面板上写死指向触发器的 `aria-labelledby`，它压过 `aria-label`，传属性盖不掉，只能在元素上改：给了 `label` 时摘掉，
 * 只给 `title` 时指向标题。触发器 id 不变，上游重渲染不会把它写回来。
 */
watch([marker, () => props.label, () => props.title], () => {
    const panel = marker.value?.closest("[role='dialog']");
    if (!panel) return;
    if (props.label !== undefined) panel.removeAttribute("aria-labelledby");
    else if (props.title) panel.setAttribute("aria-labelledby", titleId);
}, {flush: "post"});

/** reka 要的是可变的数组；这里给它一份。 */
const boundary = computed(() => toCollisionBoundary(props.collisionBoundary));

const emit = defineEmits<{
    (e: "update:open", value: boolean): void;
}>();

/**
 * 锚点由调用方渲染，它的点击也由调用方处理（例如切换 `open`）：在它上面按下不当作点外面，否则原语先关掉、点击又打开，
 * 再点一次关不掉。
 */
function onInteractOutside(event: Event): void {
    const target = event.target;
    if (props.anchor != null && target instanceof Node && props.anchor.contains(target)) event.preventDefault();
    if (!event.defaultPrevented) {
        interactedOutside = true;
        // 外部交互被宿主拦下（例如子菜单抢走焦点但浮层仍保持打开）：下一宏任务若仍 open，复位标记以免后续点选行项关闭时不还焦点。
        if (resetOutsideTimer !== null) clearTimeout(resetOutsideTimer);
        resetOutsideTimer = setTimeout(() => {
            resetOutsideTimer = null;
            if (props.open === true) interactedOutside = false;
        }, 0);
    }
}

const triggerRef = ref<HTMLElement | null>(null);
function setTriggerRef(element: unknown): void {
    triggerRef.value = elementOf(element);
}

/**
 * 关掉后把焦点还给锚点（或触发器）：Escape 关的、宿主改 `open` 关的（例如浮层里提交之后）都还；点外面关掉的不还，焦点留在
 * 用户点的地方（ui-development-spec 第 5 节第 5 条）。不用 reka 的还法：它不看焦点在哪就还，宿主关掉浮层后又打开了别的东西
 * 时会被抢走；所以等一个宏任务，焦点还丢着（在 body 上或随浮层一起没了）才还。
 * 点了外面、调用方却没让它关的（从浮层里开的菜单拿走焦点也算点外面），记号会留着，所以在仍 open 的下一宏任务、重新聚焦内容或按 Escape 时清掉。
 */
let interactedOutside = false;
let resetOutsideTimer: ReturnType<typeof setTimeout> | null = null;
function onContentFocusin(): void {
    interactedOutside = false;
}
onBeforeUnmount(() => {
    if (resetOutsideTimer !== null) {
        clearTimeout(resetOutsideTimer);
        resetOutsideTimer = null;
    }
});

/**
 * 打开期间最后拿到的锚点。调用方常把 `open` 写成“记下的锚点不为空”，关掉时 anchor 跟着清空，到还焦点时 `props.anchor`
 * 已经是空的；所以打开时记下，还焦点时先看调用方还给不给，不给再用记下的。
 */
let openedAnchor: HTMLElement | null = null;
watch([() => props.open, () => props.anchor], ([open, anchor]) => {
    if (open === true && anchor) openedAnchor = anchor;
}, {immediate: true});

function onCloseAutoFocus(event: Event): void {
    event.preventDefault();
    const returnFocus = !interactedOutside;
    interactedOutside = false;
    const remembered = openedAnchor;
    openedAnchor = null;
    if (!returnFocus) return;
    setTimeout(() => {
        const active = document.activeElement;
        if (active === null || active === document.body || !active.isConnected) (props.anchor ?? remembered ?? triggerRef.value)?.focus({preventScroll: true});
    }, 0);
}
</script>

<template>
    <PopoverRoot
        :open="props.open"
        :default-open="props.defaultOpen"
        :modal="props.modal"
        @update:open="(val) => emit('update:open', val)"
    >
        <PopoverTrigger v-if="props.anchor === undefined" :ref="setTriggerRef" as-child>
            <slot name="trigger" />
        </PopoverTrigger>

        <PopoverPortal>
            <!-- Reka PopoverContent 未声明原生 focusin emit，经 mergeProps 合并透传监听以避开 checkUnknownEvents 报错并保留调用方 @focusin。 -->
            <PopoverContent
                v-bind="mergeProps(omitClass($attrs), {onFocusin: onContentFocusin})"
                :side="props.side"
                :side-offset="props.sideOffset"
                :align="props.align"
                :avoid-collisions="props.avoidCollisions"
                :collision-boundary="boundary"
                :reference="props.reference ?? props.anchor ?? undefined"
                :aria-label="props.label ?? (props.title || undefined)"
                :style="{
                    zIndex: popoverZIndex,
                    '--nb-popover-pad-inline': 'var(--space-6)',
                }"
                :class="contentMergedClass($attrs.class)"
                @close-auto-focus="onCloseAutoFocus"
                @open-auto-focus="onOpenAutoFocus"
                @interact-outside="onInteractOutside"
                @escape-key-down="interactedOutside = false"
            >
                <template v-if="structured()">
                    <div v-if="hasHead()" class="flex shrink-0 items-baseline gap-3 px-[var(--nb-popover-pad-inline)] pt-3" data-popover-head>
                        <span :id="titleId" class="min-w-0 flex-1 truncate text-[length:var(--text-sm)] [font-weight:var(--weight-strong)]">{{ props.title }}</span>
                        <span v-if="$slots['header-extra']" class="shrink-0 text-[length:var(--text-xs)] text-[var(--text-muted)]"><slot name="header-extra" /></span>
                    </div>
                    <div ref="bodyRef" class="min-h-0 overflow-y-auto overscroll-contain px-[var(--nb-popover-pad-inline)] py-3" data-popover-body><slot /></div>
                    <div v-if="hasFoot()" class="flex shrink-0 items-center gap-1.5 border-t-[length:var(--border-w)] border-[color:var(--divider)] px-[var(--nb-popover-pad-inline)] py-2.5" data-popover-foot>
                        <span v-if="$slots['footer-leading']" class="mr-auto flex min-w-0 items-center"><slot name="footer-leading" /></span>
                        <span v-if="$slots.footer" class="ml-auto flex shrink-0 items-center gap-1.5"><slot name="footer" /></span>
                    </div>
                </template>
                <slot v-else />

                <span v-if="props.label !== undefined || props.title" ref="marker" hidden />
                <PopoverArrow v-if="props.arrow" as-child>
                    <span class="nb-popover__arrow" aria-hidden="true"></span>
                </PopoverArrow>
            </PopoverContent>
        </PopoverPortal>
    </PopoverRoot>
</template>
