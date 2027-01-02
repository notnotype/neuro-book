<script setup lang="ts">
/** “每行几个字”的减、数字、加（同名 .md）：标签栏“正文标记”弹层与设置页共用。 */
import {NumberInput} from "@notnotype/nb-ui/components";
import {computed, ref, watch} from "vue";

import {LINE_CHARS_IDE, LINE_CHARS_MAX, LINE_CHARS_MIN, LINE_CHARS_WRITING, toLineChars} from "nbook/shared/line-chars";
import type {LineChars} from "nbook/shared/line-chars";

const props = defineProps<{
    /** null 是没设过：框里空着写 `unsetText`。 */
    value: LineChars | null;
    /** 铺满时框里写的字。 */
    fullText: string;
    unsetText?: string;
    disabled?: boolean;
    id?: string;
    label?: string;
    labelledby?: string;
    describedby?: string;
}>();
const emit = defineEmits<{update: [value: LineChars]}>();

/** 上限的下一格就是铺满：从铺满按减回到 60，从 60 按加到铺满。 */
const FULL = LINE_CHARS_MAX + 1;
/** 没设过时按加、减从这里起：两种缺省（34 与 36）中间。 */
const UNSET_BASE = (LINE_CHARS_WRITING + LINE_CHARS_IDE) / 2;
/** 打到一半（“3”还不到 20）的字：先留在框里，回车或焦点离开再收进范围。 */
const draft = ref<string | null>(null);
watch(() => props.value, () => {
    draft.value = null;
});
const shown = computed(() => draft.value ?? (props.value === null ? "" : String(props.value === "full" ? FULL : props.value)));

function typed(raw: string): void {
    const digits = raw.replace(/\D/gu, "");
    const count = digits === "" ? Number.NaN : Number(digits);
    draft.value = digits;
    if (count >= LINE_CHARS_MIN && count <= FULL) apply(count);
}
function apply(count: number): void {
    draft.value = null;
    const next = toLineChars(count);
    if (next !== props.value) emit("update", next);
}
function settle(): void {
    if (draft.value === null) return;
    if (draft.value === "") draft.value = null;
    else apply(Number(draft.value));
}
</script>

<template>
    <div class="line-chars-input" @focusout="settle">
        <NumberInput
            :id="id"
            size="sm"
            :model-value="shown"
            :min="String(LINE_CHARS_MIN)"
            :max="String(FULL)"
            :max-text="fullText"
            :placeholder="unsetText"
            :step-from="String(UNSET_BASE)"
            :disabled="disabled"
            :aria-label="label"
            :aria-labelledby="labelledby"
            :aria-describedby="describedby"
            data-line-chars-input
            @update:model-value="typed"
            @submit="settle"
        />
    </div>
</template>

<style scoped>
.line-chars-input {
    width: 108px;
}
</style>
