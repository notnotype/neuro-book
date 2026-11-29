<script setup lang="ts">
/**
 * 内置标签 `StatBar` 的界面（docs/specs/canon/tags.md 输出 7）：把一个数和它的上限画成一条进度条。外框、选中、读屏名由宿主的小块
 * 给，这里只画里面；整块对读屏隐藏（小块的读屏名就是描述）。
 */
import {computed} from "vue";

import {Progress} from "@notnotype/nb-ui/components";

import type {TagViewProps} from "../../tag-kit";
import {useCanonText} from "../../text";
import {barShape} from "./tag-numbers";

const props = defineProps<TagViewProps>();
const text = useCanonText();

const current = computed(() => props.values[props.attributes.of ?? ""]);
const max = computed(() => (props.attributes.max === undefined ? null : props.values[props.attributes.max]));
const shape = computed(() => (props.state === "pending" ? null : barShape(current.value, max.value)));
/** 名字：写了 `label` 用它，否则用字段的显示名；值还没回来、又没写 `label` 时不写名字（不拿地址顶替）。 */
const name = computed(() => props.attributes.label ?? current.value?.label ?? "");
const DASH = "—";
const numbers = computed(() => {
    if (props.state === "pending") return "";
    const now = current.value === undefined || current.value.unknown === true ? DASH : current.value.display;
    if (max.value === null) return now;
    const top = max.value === undefined || max.value.unknown === true ? DASH : max.value.display;
    return `${now}/${top}`;
});
</script>

<template>
    <span class="stat-bar" :class="[`stat-bar--${props.display}`, {'stat-bar--pending': props.state === 'pending'}]" aria-hidden="true" data-tag-view="StatBar">
        <template v-if="shape?.kind === 'text'">
            <span class="stat-bar__name">{{ name }}</span>
            <span class="stat-bar__numbers">{{ current?.display }}</span>
        </template>
        <template v-else>
            <span v-if="props.display === 'block'" class="stat-bar__head">
                <span class="stat-bar__name">{{ name }}</span>
                <span class="stat-bar__numbers">{{ numbers }}<span v-if="shape?.kind === 'no-max'" class="stat-bar__note">{{ text("tags.noMax") }}</span></span>
            </span>
            <span v-else-if="name !== ''" class="stat-bar__name">{{ name }}</span>
            <Progress v-if="shape?.kind === 'ratio'" class="stat-bar__track" :size="props.display === 'block' ? 'md' : 'sm'" :model-value="shape.ratio * 100" :max="100" :data-over="shape.over ? '' : undefined" />
            <span v-else class="stat-bar__track stat-bar__track--empty" :data-shape="shape?.kind ?? 'pending'" />
            <span v-if="props.display === 'inline'" class="stat-bar__numbers">{{ numbers }}</span>
        </template>
    </span>
</template>

<style scoped>
.stat-bar {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    max-width: 100%;
    font-variant-numeric: tabular-nums;
}
.stat-bar--block {
    display: flex;
    flex-direction: column;
    align-items: stretch;
    gap: var(--space-1);
    width: 100%;
}
.stat-bar__head {
    display: flex;
    align-items: baseline;
    justify-content: space-between;
    gap: var(--space-2);
    min-width: 0;
}
.stat-bar__name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
}
.stat-bar--inline .stat-bar__name {
    max-width: 8em;
}
.stat-bar__numbers {
    white-space: nowrap;
}
.stat-bar__note {
    margin-inline-start: var(--space-1);
    color: var(--text-muted);
}
.stat-bar--inline .stat-bar__track {
    flex: 0 0 auto;
    width: 56px;
}
.stat-bar--block .stat-bar__track {
    width: 100%;
}
/* 算不出比例：虚线的空轨道，不画成“0”。 */
.stat-bar__track--empty {
    display: block;
    height: 6px;
    border: 1px dashed color-mix(in srgb, var(--text-main) 35%, transparent);
    border-radius: var(--radius-pill);
}
.stat-bar--block .stat-bar__track--empty {
    height: 10px;
}
.stat-bar__track--empty[data-shape="pending"] {
    border-style: solid;
    border-color: transparent;
    background: color-mix(in srgb, var(--text-main) 8%, transparent);
}
.stat-bar--pending .stat-bar__numbers {
    min-width: 3em;
}
</style>
