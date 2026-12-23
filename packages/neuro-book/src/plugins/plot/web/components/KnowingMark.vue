<script setup lang="ts">
/** 一个人对一件事知道多少的小记号：一枚圆点加一句话。知情表的格子、因果网图演员视角的拍共用，颜色与形状见 `KnowingMark.md`。 */
import type {AuthorDegree} from "../../core/author/knowing";

const props = withDefaults(defineProps<{
    degree: AuthorDegree;
    /** 写在圆点后面的字；程度本身的说法由调用方按保密档给（`labels.ts` 的 `degreeLabel`）。 */
    label: string;
    /** 跟着周围的小字走（卡片上），不加粗。 */
    quiet?: boolean;
}>(), {quiet: false});
</script>

<template>
    <span class="km" :class="{'is-quiet': props.quiet}" :data-degree="props.degree">
        <span class="km-dot" aria-hidden="true" />
        <span class="km-label">{{ props.label }}</span>
    </span>
</template>

<style scoped>
.km {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    max-width: 100%;
    color: var(--accent-text);
    font-weight: var(--weight-medium);
}
.km-dot {
    box-sizing: border-box;
    flex: none;
    width: 7px;
    height: 7px;
    border-radius: var(--radius-pill);
    background: currentcolor;
}
.km-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.km[data-degree="misbelieves"],
.km[data-degree="suspects"] {
    color: var(--status-warning);
}
.km[data-degree="suspects"] .km-dot,
.km[data-degree="forgot"] .km-dot {
    border: 1.5px solid currentcolor;
    background: transparent;
}
.km[data-degree="forgot"],
.km[data-degree="unset"] {
    color: var(--text-secondary);
}
/* 不知道、没有记录：字退到背景里，不画点，一眼扫过去只剩知道点什么的人 */
.km[data-degree="unaware"],
.km[data-degree="none"] {
    color: var(--text-muted);
    font-weight: var(--weight-normal, 400);
}
.km[data-degree="unaware"] .km-dot,
.km[data-degree="none"] .km-dot {
    display: none;
}
.km.is-quiet {
    gap: 4px;
    font-weight: var(--weight-medium);
}
.km.is-quiet .km-dot {
    width: 6px;
    height: 6px;
}
</style>
