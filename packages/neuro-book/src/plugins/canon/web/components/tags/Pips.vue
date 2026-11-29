<script setup lang="ts">
/**
 * 内置标签 `Pips` 的界面（docs/specs/canon/tags.md 输出 7）：一排圆点，亮着的实心、没亮的空心，看得出总数；放不下时折成一个点加
 * “亮/总”。外框、选中、读屏名由宿主的小块给，这里只画里面，整块对读屏隐藏。
 */
import {computed} from "vue";

import type {TagViewProps} from "../../tag-kit";
import {litPips, pipCount, PIPS_FOLD_AT} from "./tag-numbers";

const props = defineProps<TagViewProps>();

const count = computed(() => pipCount(props.attributes.count));
const current = computed(() => props.values[props.attributes.of ?? ""]);
/** 亮几个；值还没回来、读不到时为 null（空心虚线）。 */
const lit = computed(() => (props.state === "pending" ? null : litPips(current.value, count.value)));
const folded = computed(() => count.value > PIPS_FOLD_AT[props.display]);
const name = computed(() => props.attributes.label ?? current.value?.label ?? "");
/** 一个点的样子：值没回来是同尺寸的淡灰骨架，读不到是虚线空圈，其余按亮没亮。 */
const dotClass = (index: number): string => (props.state === "pending" ? "pips__dot--pending" : lit.value === null ? "pips__dot--unknown" : index <= lit.value ? "pips__dot--on" : "");
</script>

<template>
    <span class="pips" :class="`pips--${props.display}`" aria-hidden="true" data-tag-view="Pips" :data-pips-lit="lit ?? undefined">
        <span v-if="name !== ''" class="pips__name">{{ name }}</span>
        <span v-if="folded" class="pips__row">
            <span class="pips__dot" :class="dotClass(1)" />
            <span class="pips__count">{{ lit ?? "—" }}/{{ count }}</span>
        </span>
        <span v-else class="pips__row">
            <span v-for="index in count" :key="index" class="pips__dot" :class="dotClass(index)" />
        </span>
    </span>
</template>

<style scoped>
.pips {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    max-width: 100%;
    font-variant-numeric: tabular-nums;
    --pip: 7px;
}
.pips--block {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-1) var(--space-2);
    --pip: 10px;
}
.pips__name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
}
.pips--inline .pips__name {
    max-width: 8em;
}
.pips__row {
    display: inline-flex;
    align-items: center;
    gap: calc(var(--pip) / 2);
}
.pips__dot {
    width: var(--pip);
    height: var(--pip);
    border-radius: var(--radius-pill);
    border: 1.5px solid var(--accent-main);
    background: transparent;
    transition: background-color var(--motion-fast) var(--ease-layout);
}
.pips__dot--on {
    background: var(--accent-main);
}
.pips__dot--pending {
    border-color: transparent;
    background: color-mix(in srgb, var(--text-main) 10%, transparent);
}
.pips__dot--unknown {
    border-style: dashed;
    border-color: color-mix(in srgb, var(--text-main) 35%, transparent);
}
@media (prefers-reduced-motion: reduce) {
    .pips__dot {
        transition: none;
    }
}
</style>
