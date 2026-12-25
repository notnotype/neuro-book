<script setup lang="ts">
import {Button, Input, Popover} from "@notnotype/nb-ui/components";
import {computed, ref, watch} from "vue";

import {STATE_TEXT_MAX} from "../../shared/state";
import type {StateValue} from "../../shared/state";
import {useRoleplayText} from "../text";

/** 状态里能就地改的一项（同名 .md）。 */
const props = withDefaults(defineProps<{
    label: string;
    value: StateValue | null;
    max?: number | null;
    changed?: boolean;
    /** 只能填数。 */
    numeric?: boolean;
    /** 有上限可填。 */
    limited?: boolean;
    removable?: boolean;
    locked?: boolean;
}>(), {max: null, changed: false, numeric: false, limited: false, removable: false, locked: false});

const emit = defineEmits<{
    (e: "save", value: string, max: string): void;
    (e: "revert"): void;
    (e: "remove"): void;
}>();

const text = useRoleplayText();
const open = ref(false);
const value = ref("");
const max = ref("");
// 和服务端收的一样：至多十一位整数、四位小数。
const NUMBER = /^[+-]?\d{1,11}(?:\.\d{1,4})?$/u;
/** 有上限的一项也认 `65/100` 这样连着写的。 */
const typed = computed(() => {
    const [now = "", most] = props.limited ? value.value.split(/[/／]/u) : [value.value];
    return {value: now.trim(), max: (most ?? max.value).trim()};
});
const valid = computed(() => (!props.numeric || NUMBER.test(typed.value.value)) && (typed.value.max === "" || (NUMBER.test(typed.value.max) && Number(typed.value.max) > 0)));
watch(open, (now) => {
    if (!now) return;
    value.value = props.value === null ? "" : String(props.value);
    max.value = props.max === null ? "" : String(props.max);
});

function save(): void {
    if (!valid.value || props.locked) return;
    open.value = false;
    emit("save", typed.value.value, typed.value.max);
}
function leave(event: "revert" | "remove"): void {
    open.value = false;
    if (event === "revert") emit("revert");
    else emit("remove");
}
</script>

<template>
    <Popover v-model:open="open" align="end" :label="text('state.edit', {name: label})">
        <template #trigger>
            <button type="button" class="rp-cell nb-ui-focus-ring" :class="{'is-changed': changed, 'is-open': open}" :disabled="locked" :aria-label="text('state.editNow', {name: label, value: value === null || value === '' ? text('state.none') : String(value)})" :data-rp-cell="label" :data-changed="changed || undefined"><slot /></button>
        </template>
        <form class="rp-cell__form" @submit.prevent="save">
            <div class="rp-cell__inputs">
                <Input v-model="value" size="sm" :maxlength="STATE_TEXT_MAX" :aria-label="label" :invalid="!valid" data-rp-cell-value />
                <template v-if="limited"><span aria-hidden="true">/</span><Input v-model="max" size="sm" :maxlength="16" :placeholder="text('state.max')" :aria-label="text('state.max')" class="rp-cell__max" /></template>
                <Button size="sm" variant="primary" type="submit" :disabled="!valid || locked" data-rp-cell-save>{{ text("state.save") }}</Button>
            </div>
            <div v-if="changed || removable" class="rp-cell__more">
                <Button v-if="changed" size="xs" variant="ghost" icon-class="i-lucide-undo-2" data-rp-cell-revert @click="leave('revert')">{{ text("state.revert") }}</Button>
                <Button v-if="removable" size="xs" variant="ghost" icon-class="i-lucide-x" data-rp-cell-remove @click="leave('remove')">{{ text("state.remove") }}</Button>
            </div>
        </form>
    </Popover>
</template>

<style scoped>
.rp-cell {
    max-width: 100%;
    min-height: 24px;
    padding: 2px 6px;
    border-radius: var(--radius-control);
    text-align: inherit;
    overflow-wrap: anywhere;
    transition: background-color var(--motion-base) var(--ease-layout);
}

.rp-cell:hover:not(:disabled),
.rp-cell.is-open {
    background: var(--bg-hover);
}

.rp-cell.is-changed {
    background: var(--accent-bg);
}

.rp-cell__form {
    display: flex;
    flex-direction: column;
    gap: 6px;
    width: min(260px, 80vw);
}

.rp-cell__inputs {
    display: flex;
    align-items: center;
    gap: 6px;
}

.rp-cell__inputs > :first-child {
    flex: 1;
    min-width: 0;
}

.rp-cell__max {
    width: 64px;
}

.rp-cell__more {
    display: flex;
    gap: 4px;
}
</style>
