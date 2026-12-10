<script setup lang="ts">
import {
    PopoverArrow,
    PopoverClose,
    PopoverContent,
    PopoverPortal,
    PopoverRoot,
    PopoverTrigger,
} from "reka-ui";
import {computed, ref, watch} from "vue";
import {usePopoverLayer} from "../../composables/usePopoverLayer";
import {elementOf} from "../../utils/element-of";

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
    collisionBoundary?: Element | readonly Element[] | null;
    /** 面板（读屏当作对话框）的可读名字。默认不给。 */
    label?: string;
}>(), {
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
});

/** reka 要的是可变的数组；这里给它一份。 */
const boundary = computed(() => (props.collisionBoundary === null ? undefined : props.collisionBoundary instanceof Element ? props.collisionBoundary : [...props.collisionBoundary]));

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
    if (!event.defaultPrevented) interactedOutside = true;
}

const triggerRef = ref<HTMLElement | null>(null);
function setTriggerRef(element: unknown): void {
    triggerRef.value = elementOf(element);
}

/**
 * 关掉后把焦点还给锚点（或触发器）：Escape 关的、宿主改 `open` 关的（例如浮层里提交之后）都还；点外面关掉的不还，焦点留在
 * 用户点的地方（ui-development-spec 第 5 节第 5 条）。不用 reka 的还法：它不看焦点在哪就还，宿主关掉浮层后又打开了别的东西
 * 时会被抢走；所以等一个宏任务，焦点还丢着（在 body 上或随浮层一起没了）才还。
 */
let interactedOutside = false;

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
            <PopoverContent
                :side="props.side"
                :side-offset="props.sideOffset"
                :align="props.align"
                :avoid-collisions="props.avoidCollisions"
                :collision-boundary="boundary"
                :reference="props.reference ?? props.anchor ?? undefined"
                :aria-label="props.label"
                :style="{
                    zIndex: popoverZIndex,
                }"
                class="nb-ui-popover-surface nb-ui-popover-motion relative p-3 text-[var(--text-main)] outline-none select-none max-w-[calc(100vw-32px)]"
                :class="props.contentClass"
                @close-auto-focus="onCloseAutoFocus"
                @interact-outside="onInteractOutside"
            >
                <slot />

                <PopoverArrow
                    v-if="props.arrow"
                    class="fill-[color-mix(in_srgb,var(--bg-panel)_85%,transparent)] stroke-[color-mix(in_srgb,var(--text-main)_10%,transparent)] stroke-[1px]"
                />
            </PopoverContent>
        </PopoverPortal>
    </PopoverRoot>
</template>
