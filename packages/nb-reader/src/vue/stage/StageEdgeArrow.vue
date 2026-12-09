<script setup lang="ts">
/** 桌面分页的左右边缘翻页箭头：占位常驻、透明，鼠标移入边缘区或键盘聚焦时淡入。 */
import {IconButton, Tooltip} from "@notnotype/nb-ui/components";

defineProps<{
    readonly side: "prev" | "next";
    readonly disabled: boolean;
    /** 按钮的无障碍名称。 */
    readonly label: string;
    /** 悬停提示；比无障碍名称多说明“已是第一章第一页”这类到头的情况。 */
    readonly tooltip: string;
}>();

const emit = defineEmits<{
    (event: "activate"): void;
}>();
</script>

<template>
    <div class="nbr-edge" :class="`nbr-edge--${side}`" data-reader-interactive>
        <Tooltip :text="tooltip" :side="side === 'prev' ? 'right' : 'left'">
            <span class="nbr-edge__wrap">
                <IconButton
                    :icon-class="side === 'prev' ? 'i-lucide-chevron-left' : 'i-lucide-chevron-right'"
                    variant="secondary"
                    size="lg"
                    :disabled="disabled"
                    :aria-label="label"
                    :data-reader-edge="side"
                    @click.stop="emit('activate')"
                />
            </span>
        </Tooltip>
    </div>
</template>

<style scoped>
.nbr-edge {
    position: absolute;
    top: 0;
    bottom: 48px;
    z-index: 6;
    display: flex;
    align-items: center;
    justify-content: center;
    width: 68px;
    opacity: 0;
    user-select: none;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.nbr-edge--prev {
    left: 0;
}

.nbr-edge--next {
    right: 0;
}

.nbr-edge:hover,
.nbr-edge:focus-within {
    opacity: 1;
}

.nbr-edge__wrap {
    display: inline-flex;
}
</style>
