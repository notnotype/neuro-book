<script setup lang="ts">
import {CheckboxGroup, Textarea, RadioGroup} from "@notnotype/nb-ui/components";
import {computed} from "vue";
import {choiceOptionsWithOther, includesOtherValue} from "../../core/questions.js";
import type {VersionQuestion} from "../host/types.js";

/** 一道题的作答控件：单选、多选（默认附带「其他」自由输入）、确认、文字各一种。答复表单里待答的题与“改答”时用。契约见同名 .md。 */
const props = withDefaults(defineProps<{question: VersionQuestion; modelValue: unknown; otherText?: string}>(), {otherText: ""});
const emit = defineEmits<{"update:modelValue": [value: unknown]; "update:otherText": [value: string]}>();
const CONFIRM_OPTIONS = [{value: "true", label: "同意"}, {value: "false", label: "不同意"}];
const options = computed(() => choiceOptionsWithOther(props.question).map((option) => ({value: option.value, label: props.question.recommend.includes(option.value) ? `${option.label}（推荐）` : option.label})));
const showOtherInput = computed(() => includesOtherValue(props.question, props.modelValue));
</script>

<template>
    <div v-if="question.type === 'single' || question.type === 'multi'" class="flex flex-col gap-2">
        <RadioGroup v-if="question.type === 'single'" :model-value="typeof modelValue === 'string' ? modelValue : ''" :options="options" size="sm" @update:model-value="(value: string) => emit('update:modelValue', value)" />
        <CheckboxGroup v-else :model-value="Array.isArray(modelValue) ? (modelValue as string[]) : []" :options="options" @update:model-value="(value: string[]) => emit('update:modelValue', value)" />
        <Textarea v-if="showOtherInput" :model-value="otherText" :rows="2" :aria-label="`${question.label}：其他说明`" placeholder="请填写其他想法或补充说明（可选）" @update:model-value="(value: string) => emit('update:otherText', value)" />
    </div>
    <RadioGroup v-else-if="question.type === 'confirm'" :model-value="modelValue === undefined ? '' : String(modelValue)" :options="CONFIRM_OPTIONS" orientation="horizontal" size="sm" @update:model-value="(value: string) => emit('update:modelValue', value === 'true')" />
    <Textarea v-else :model-value="typeof modelValue === 'string' ? modelValue : ''" :rows="3" :aria-label="question.label" @update:model-value="(value: string) => emit('update:modelValue', value)" />
</template>
