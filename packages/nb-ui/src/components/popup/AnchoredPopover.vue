<script setup lang="ts">
import {computed, shallowRef, useTemplateRef, watch} from "vue";
import {PopoverContent, PopoverPortal, PopoverRoot} from "reka-ui";

import {usePopoverLayer} from "../../composables/usePopoverLayer";
import {toCollisionBoundary, toPopoverReference} from "./popover-anchor";
import type {PopoverCollisionBoundary, PopoverReference} from "./popover-anchor";

/**
 * 贴在锚点旁边、不抢焦点的浮层（行为见同名 `.md`）。定位与 `SuggestionMenu` 同一套：虚拟锚点逐帧更新，所以选区的矩形变了
 * 也跟得上。reka 不公开更底层的 Popper 原语，Popover 写死的 `role="dialog"` 等三个属性在挂上后去掉。
 */
const props = withDefaults(defineProps<{
    open: boolean;
    anchor: Element | PopoverReference | null;
    side?: "top" | "bottom";
    /** 沿着锚点这一侧的对齐：`start` 是浮层左缘对着锚点左缘，缺省 `center`。 */
    align?: "start" | "center" | "end";
    sideOffset?: number;
    collisionBoundary?: PopoverCollisionBoundary;
    /** 不透明的底，不带背景模糊。里面有持续的动画时用：每一帧都要重算模糊，掉帧。 */
    solid?: boolean;
    /** 沿着对齐方向再挪多少，正数往右；缺省 0。 */
    alignOffset?: number;
    /** 加在外框上：这一处浮层自己的圆角、描边与投影。 */
    contentClass?: string;
}>(), {
    side: "top",
    align: "center",
    sideOffset: 8,
    collisionBoundary: null,
    solid: false,
    alignOffset: 0,
    contentClass: "",
});

defineSlots<{
    default?: () => unknown;
}>();

const {zIndex} = usePopoverLayer();
const reference = computed(() => toPopoverReference(props.anchor));
const visible = computed(() => props.open && reference.value !== undefined);
const boundary = computed(() => toCollisionBoundary(props.collisionBoundary));

/**
 * 退场动画期间外框停在关上那一刻的位置。宿主的锚点常跟着选区走，关的时候选区多半已经变了（点到别处、打字把选区换成光标），
 * 不冻住的话外框会一边淡出一边跳到新位置；锚点在关上时变成 null 也一样（没有锚点，原语把外框放到窗口角上）。
 * 开着时每次定位都重新量。
 */
const kept = shallowRef(reference.value);
watch(reference, (value) => {
    if (value !== undefined) kept.value = value;
});
let lastRect: DOMRect | null = null;
const positioned = computed<PopoverReference | undefined>(() => {
    const target = kept.value;
    if (target === undefined) return undefined;
    return {
        getBoundingClientRect: () => {
            if (visible.value || lastRect === null) lastRect = target.getBoundingClientRect();
            return lastRect;
        },
        ...(target.contextElement === undefined ? {} : {contextElement: target.contextElement}),
    };
});

const content = useTemplateRef<HTMLElement>("content");
watch(content, (element) => {
    for (const name of ["role", "aria-labelledby", "tabindex"]) element?.closest("[data-anchored-popover]")?.removeAttribute(name);
}, {flush: "post"});

const FOCUSABLE = "input, textarea, select, [contenteditable]:not([contenteditable='false'])";
function onMousedown(event: MouseEvent): void {
    if (event.target instanceof Element && event.target.closest(FOCUSABLE) !== null) return;
    event.preventDefault();
}

defineExpose({
    /** 节点是否在浮层里（浮层传送出去了，不在宿主的 DOM 里）。 */
    contains(node: Node | null): boolean {
        const surface = content.value?.closest("[data-anchored-popover]");
        return node !== null && surface !== null && surface !== undefined && surface.contains(node);
    },
});
</script>

<template>
    <PopoverRoot :open="visible" :modal="false">
        <PopoverPortal>
            <PopoverContent
                :reference="positioned"
                :side="props.side"
                :align="props.align"
                :side-offset="props.sideOffset"
                :align-offset="props.alignOffset"
                :avoid-collisions="true"
                :collision-padding="8"
                :collision-boundary="boundary"
                update-position-strategy="always"
                class="nb-ui-popover-surface nb-ui-popover-motion"
                :class="[{'nb-ui-popover-surface--solid': props.solid}, props.contentClass]"
                :style="{zIndex}"
                data-anchored-popover
                @open-auto-focus.prevent
                @close-auto-focus.prevent
                @escape-key-down.prevent
                @pointer-down-outside.prevent
                @focus-outside.prevent
                @interact-outside.prevent
                v-bind="{onMousedown}"
            >
                <div ref="content" class="contents">
                    <slot />
                </div>
            </PopoverContent>
        </PopoverPortal>
    </PopoverRoot>
</template>
