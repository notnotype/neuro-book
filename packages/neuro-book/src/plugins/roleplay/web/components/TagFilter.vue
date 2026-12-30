<script setup lang="ts">
import {useRoleplayText} from "../text";

/** 按标签筛卡（同名 .md）。空串是全部。 */
const props = defineProps<{modelValue: string; tags: readonly string[]}>();
const emit = defineEmits<{(e: "update:modelValue", value: string): void}>();
const text = useRoleplayText();
</script>

<template>
    <div v-if="tags.length > 0" class="rp-tags" role="group">
        <button v-for="tag in ['', ...tags]" :key="tag" type="button" class="rp-tags__item nb-ui-focus-ring" :class="{'is-on': tag === props.modelValue}" :aria-pressed="tag === props.modelValue" @click="emit('update:modelValue', tag === props.modelValue ? '' : tag)">{{ tag === "" ? text("library.all") : tag }}</button>
    </div>
</template>

<style scoped>
.rp-tags {
    display: flex;
    flex-wrap: wrap;
    gap: 6px 2px;
    overflow: hidden;
    /* 两行；四周留出聚焦光晕的位置，免得被自己裁掉。 */
    max-height: 66px;
    padding: 4px;
    min-width: 0;
}

.rp-tags__item {
    overflow: hidden;
    max-width: 140px;
    height: 24px;
    padding: 0 8px;
    border-radius: var(--radius-tag);
    font-size: var(--text-xs);
    color: var(--text-secondary);
    text-overflow: ellipsis;
    white-space: nowrap;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.rp-tags__item:hover {
    background: var(--bg-hover);
    color: var(--text-main);
}

.rp-tags__item.is-on {
    background: var(--accent-bg);
    color: var(--accent-text);
}
</style>
