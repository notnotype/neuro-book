<script setup lang="ts">
/** 名单顶上的搜索凹槽（同名 .md）：没有边框、只比纸面深一点点，聚焦时才抬成一张纸、出一圈细边。 */
import {ref} from "vue";

const props = defineProps<{modelValue: string; placeholder: string; label: string}>();
const emit = defineEmits<{"update:modelValue": [value: string]; keydown: [event: KeyboardEvent]}>();
defineSlots<{
    /** 框里右端：清空、筛选。 */
    suffix?(): unknown;
}>();

const inputRef = ref<HTMLInputElement | null>(null);
defineExpose({
    focus: (): void => {
        inputRef.value?.focus();
        inputRef.value?.select();
    },
});
</script>

<template>
    <div class="acv-search">
        <span class="i-lucide-search acv-search__icon" aria-hidden="true" />
        <input ref="inputRef" type="text" class="acv-search__input" :value="props.modelValue" :placeholder="props.placeholder" :aria-label="props.label" @input="emit('update:modelValue', ($event.target as HTMLInputElement).value)" @keydown="emit('keydown', $event)">
        <slot name="suffix" />
    </div>
</template>

<style scoped>
.acv-search {
    display: flex;
    flex: 1;
    align-items: center;
    gap: 7px;
    min-width: 0;
    height: 32px;
    padding: 0 4px 0 10px;
    border-radius: 9px;
    background: color-mix(in srgb, color-mix(in srgb, var(--status-warning) 30%, var(--text-main)) 3.5%, transparent);
    transition: background-color var(--motion-fast) var(--ease-layout), box-shadow var(--motion-fast) var(--ease-layout);
}

.acv-search:hover {
    background: color-mix(in srgb, color-mix(in srgb, var(--status-warning) 30%, var(--text-main)) 5.5%, transparent);
}

.acv-search:focus-within {
    background: var(--surface-elevated, var(--panel-surface));
}

.acv-search:has(.acv-search__input:focus) {
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text-main) 16%, transparent);
}

.acv-search__icon {
    flex-shrink: 0;
    width: 14px;
    height: 14px;
    color: var(--text-muted);
}

.acv-search__input {
    flex: 1;
    min-width: 0;
    height: 100%;
    padding: 0;
    border: 0;
    outline: none;
    background: none;
    color: var(--text-main);
    font-family: inherit;
    font-size: var(--text-sm);
}

.acv-search__input::placeholder {
    color: var(--text-muted);
}
</style>
