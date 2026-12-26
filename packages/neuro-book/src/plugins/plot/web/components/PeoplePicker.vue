<script setup lang="ts">
/**
 * “选要看的人”（docs/specs/plot/author-ui.md 输出 10）：一个按钮写“选要看的人（选中数 / 候选数）”，点了在弹层里多选。受控：选中的
 * 人由页面给，改了发 `update:modelValue`。选满以后没选中的停用；人多时可以搜；一个人都没有时给“新建人物”。
 */
import {computed, shallowRef} from "vue";

import {Button, CheckboxGroup, Input, Popover} from "@notnotype/nb-ui/components";

import {usePlotText} from "../text";

/** 候选多过这个数才有搜索框：几个人一眼看得完。 */
const SEARCH_FROM = 8;

const props = withDefaults(defineProps<{
    /** 候选的人：id 与名字，按显示的先后。 */
    candidates: readonly {readonly id: string; readonly name: string}[];
    /** 选中的人的 id。 */
    modelValue: readonly string[];
    /** 至多选几个；默认 12。 */
    max?: number;
    /** 一个人都没有时能不能从这里新建；默认 false。 */
    creatable?: boolean;
}>(), {max: 12, creatable: false});

const emit = defineEmits<{
    (event: "update:modelValue", value: string[]): void;
    (event: "create"): void;
}>();

const text = usePlotText();
const open = shallowRef(false);
const query = shallowRef("");
const full = computed(() => props.modelValue.length >= props.max);
const options = computed(() => {
    const wanted = query.value.trim().toLocaleLowerCase();
    return props.candidates
        .filter((candidate) => candidate.name.toLocaleLowerCase().includes(wanted))
        .map((candidate) => ({value: candidate.id, label: candidate.name, disabled: full.value && !props.modelValue.includes(candidate.id)}));
});
const setOpen = (value: boolean): void => {
    open.value = value;
    if (value) query.value = "";
};
const create = (): void => {
    open.value = false;
    emit("create");
};
</script>

<template>
    <Popover align="end" :open="open" :label="text('secrets.pickTitle')" @update:open="setOpen">
        <template #trigger>
            <Button size="sm" variant="ghost" data-people-picker>{{ text("secrets.pick", {chosen: props.modelValue.length, total: props.candidates.length}) }}</Button>
        </template>
        <div v-if="props.candidates.length === 0" class="flex w-64 flex-col items-start gap-2.5 p-3" data-people-empty>
            <p class="text-[length:var(--text-sm)] text-[var(--text-secondary)]">{{ text("secrets.pickEmpty") }}</p>
            <Button v-if="props.creatable" size="sm" variant="secondary" icon-class="i-lucide-plus" data-people-create @click="create">{{ text("secrets.pickCreate") }}</Button>
        </div>
        <div v-else class="flex max-h-80 w-64 flex-col gap-2 p-3" role="group" :aria-label="text('secrets.pickTitle')">
            <Input v-if="props.candidates.length > SEARCH_FROM" size="sm" :model-value="query" :placeholder="text('secrets.pickSearch')" :aria-label="text('secrets.pickSearch')" data-people-search @update:model-value="(value: string) => (query = value)" />
            <p class="text-[length:var(--text-xs)] text-[var(--text-muted)]">{{ text("secrets.pickLimit", {count: props.max}) }}</p>
            <div class="nb-ui-scrollbar-thin -mx-1 min-h-0 overflow-auto px-1 py-0.5">
                <CheckboxGroup v-if="options.length > 0" :model-value="[...props.modelValue]" :options="options" @update:model-value="(next: string[]) => emit('update:modelValue', next)" />
                <p v-else class="text-[length:var(--text-sm)] text-[var(--text-muted)]">{{ text("secrets.pickNoMatch") }}</p>
            </div>
        </div>
    </Popover>
</template>
