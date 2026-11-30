<script setup lang="ts">
/**
 * 截止时刻的输入（同名 .md；计划第 2 节）：日期加“时:分”，本地时区输入，交出协议的 UTC 写法。
 */

import {DateInput, Input} from "@notnotype/nb-ui/components";
import {shallowRef, watch} from "vue";

import {useAdminText} from "../text";
import {DEFAULT_CLOSING_TIME, isLocalTime, localParts, utcFromLocal} from "./model";

const props = withDefaults(defineProps<{
    modelValue: string | null;
    id?: string;
    invalid?: boolean;
    disabled?: boolean;
}>(), {id: undefined, invalid: false, disabled: false});

const emit = defineEmits<{
    (event: "update:modelValue", value: string | null): void;
    (event: "update:typing", invalid: boolean): void;
}>();

const t = useAdminText();

const day = shallowRef<string | null>(null);
const time = shallowRef("");
const typingInvalid = shallowRef(false);
/** 这里最近交出去的值：外面的值等于它时是自己改的回声，不重写两个框。 */
let emitted: string | null | undefined;

watch(
    () => props.modelValue,
    (value) => {
        if (emitted !== undefined && value === emitted) return;
        emitted = undefined;
        const parts = value === null ? undefined : localParts(value);
        day.value = parts?.day ?? null;
        time.value = parts?.time ?? "";
        setTyping(false);
    },
    {immediate: true},
);

function setTyping(invalid: boolean): void {
    if (typingInvalid.value === invalid) return;
    typingInvalid.value = invalid;
    emit("update:typing", invalid);
}

function publish(): void {
    if (day.value === null) {
        setTyping(false);
        emitted = null;
        emit("update:modelValue", null);
        return;
    }
    const utc = utcFromLocal(day.value, time.value);
    if (utc === undefined) {
        setTyping(true);
        return;
    }
    setTyping(false);
    emitted = utc;
    emit("update:modelValue", utc);
}

function setDay(value: string | null): void {
    day.value = value;
    if (value === null) time.value = "";
    else if (time.value.trim() === "") time.value = DEFAULT_CLOSING_TIME;
    publish();
}

function setTime(value: string): void {
    time.value = value;
    if (day.value === null) {
        // 没有日期时，时刻只是先写着；写法照样要对。
        setTyping(value.trim() !== "" && !isLocalTime(value));
        return;
    }
    publish();
}
</script>

<template>
    <span class="closes-at">
        <DateInput :id="id" :model-value="day" size="md" :invalid="invalid" :disabled="disabled" @update:model-value="setDay" />
        <Input
            class="closes-at__time"
            :model-value="time"
            :placeholder="t('admin.surveys.editor.closesAtTime')"
            :aria-label="t('admin.surveys.editor.closesAtTime')"
            inputmode="numeric"
            :maxlength="5"
            :invalid="invalid || typingInvalid"
            :disabled="disabled"
            @update:model-value="setTime"
        />
    </span>
</template>

<style scoped>
.closes-at {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
}

.closes-at__time {
    flex: none;
    width: 84px;
}
</style>
