<script setup lang="ts">
/**
 * `key` 是同一份清单里稳定的身份（`v-for` 用它）；缺省用 `label`。键会随语言变，调用方要把行当同一行跟踪（过渡、测试定位）时写 `key`。
 * `value` 必填：没用值插槽时它就是显示的文字，用了值插槽时它仍是这一行的文字形态（给测试与无障碍读）。
 */
export type DescriptionItem = {key?: string; label: string; value: string; empty?: boolean};

const props = withDefaults(defineProps<{
    items: DescriptionItem[];
    columns?: 1 | 2;
    labelWidth?: string;
}>(), {
    columns: 1,
    labelWidth: "",
});

defineSlots<{
    /** 值格的内容；缺省显示 `item.value`。放链接、按钮等不是纯文字的值时用它。 */
    value?: (props: {item: DescriptionItem; index: number}) => unknown;
}>();
</script>

<template>
    <!-- 根是容器查询的容器：清单按自己所在容器的宽判断一列还是两列，不按视口。 -->
    <div class="nb-description-list">
        <dl class="nb-description-list__grid" :data-columns="props.columns" :style="props.labelWidth === '' ? undefined : {'--nb-description-label-width': props.labelWidth}">
            <template v-for="(item, index) in props.items" :key="item.key ?? item.label">
                <dt class="nb-description-list__key">{{ item.label }}</dt>
                <dd class="nb-description-list__value" :data-empty="item.empty === true ? '' : undefined"><slot name="value" :item="item" :index="index">{{ item.value }}</slot></dd>
            </template>
        </dl>
    </div>
</template>

<style scoped>
.nb-description-list {
    min-width: 0;
    container-type: inline-size;
}

/* 一列：键与值两个轨道；两列：键、值、键、值。键轨道宽按最长的键、至多占一行的 40%（两列时 30%），几行的键自然对齐成一列。 */
.nb-description-list__grid {
    display: grid;
    grid-template-columns: var(--nb-description-label-width, fit-content(40%)) minmax(0, 1fr);
    align-items: baseline;
    gap: var(--space-4) var(--space-5);
    margin: 0;
}

.nb-description-list__grid[data-columns="2"] {
    grid-template-columns:
        var(--nb-description-label-width, fit-content(30%)) minmax(0, 1fr)
        var(--nb-description-label-width, fit-content(30%)) minmax(0, 1fr);
    column-gap: var(--space-5);
}

@container (max-width: 359px) {
    .nb-description-list__grid[data-columns="2"] {
        grid-template-columns: var(--nb-description-label-width, fit-content(40%)) minmax(0, 1fr);
    }
}

.nb-description-list__key {
    margin: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
}

/* 值可选中复制：外层可能是 select-none（窗口、卡片），原文要能拷。 */
.nb-description-list__value {
    min-width: 0;
    margin: 0;
    color: var(--text-main);
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
    overflow-wrap: anywhere;
    user-select: text;
    white-space: pre-wrap;
}

.nb-description-list__value[data-empty] {
    color: var(--text-muted);
}
</style>
