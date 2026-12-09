<script setup lang="ts">
/**
 * 叠在控件右上角的计数或圆点（同名 .md）。单格网格叠放，不用绝对定位：外层成了定位祖先，里面控件的 `offsetTop` 就换了参照
 * （设计语言“踩过的坑”第 71 条）。角标的颜色与字形取 `Badge` 的实心样式，这里只管叠放、形状与出现消失的过渡。
 */
import {computed} from "vue";

import Badge from "./Badge.vue";
import type {BadgeTone} from "./Badge.vue";

const props = withDefaults(defineProps<{
    count?: number | null;
    dot?: boolean;
    max?: number;
    tone?: BadgeTone;
}>(), {
    count: null,
    dot: false,
    max: 99,
    tone: "accent",
});

defineSlots<{default(): unknown}>();

const text = computed(() => (props.count === null ? "" : props.count > props.max ? `${props.max}+` : String(props.count)));
const shown = computed(() => props.dot || props.count !== null);
</script>

<template>
    <span class="nb-corner-badge">
        <slot />
        <Transition name="nb-corner-badge">
            <Badge
                v-if="shown"
                size="sm"
                variant="solid"
                :tone="props.tone"
                class="nb-corner-badge__mark"
                :class="{'nb-corner-badge__mark--dot': props.dot}"
                aria-hidden="true"
                data-nb-corner-badge-mark
            >{{ props.dot ? "" : text }}</Badge>
        </Transition>
    </span>
</template>

<style scoped>
.nb-corner-badge {
    display: inline-grid;
    vertical-align: middle;
}

.nb-corner-badge > * {
    grid-area: 1 / 1;
}

/* 向外移出三成：压着角，不盖住控件中间的字与图标；一行 44px、控件 28px 的工具条里上沿还留 2px，不贴到边。不接指针，点它就是点下面的控件。 */
.nb-corner-badge__mark {
    align-self: start;
    justify-self: end;
    z-index: 1;
    justify-content: center;
    min-width: calc(var(--control-h-sm) * 0.68);
    border-radius: 999px;
    font-variant-numeric: tabular-nums;
    pointer-events: none;
    translate: 30% -30%;
}

.nb-corner-badge__mark--dot {
    width: 8px;
    min-width: 8px;
    height: 8px;
    padding: 0;
}

.nb-corner-badge-enter-active,
.nb-corner-badge-leave-active {
    transition:
        opacity var(--motion-fast) var(--ease-layout),
        scale var(--motion-fast) var(--ease-layout);
}

.nb-corner-badge-enter-from,
.nb-corner-badge-leave-to {
    opacity: 0;
    scale: 0.5;
}

@media (prefers-reduced-motion: reduce) {
    .nb-corner-badge-enter-from,
    .nb-corner-badge-leave-to {
        scale: 1;
    }
}
</style>
