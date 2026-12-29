<script setup lang="ts">
import {ChoiceGroup} from "@notnotype/nb-ui/components";
import type {ChoiceGroupOption} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import type {Mode} from "../../shared/contracts";
import {useRoleplayText} from "../text";

/** 先写正文还是先推演（同名 .md）。ChoiceGroup 拿 title 当可访问名，所以两句提示都以看得见的名字开头。 */
defineProps<{mode: Mode; locked?: boolean}>();
const emit = defineEmits<{(e: "mode", mode: Mode): void}>();

const text = useRoleplayText();
const options = computed<ChoiceGroupOption[]>(() => (["narrate", "simulate"] as const).map((value) => ({value, label: text(`mode.${value}`), title: text(`mode.${value}Hint`)})));
</script>

<template>
    <ChoiceGroup :model-value="mode" :options="options" size="sm" full-width :disabled="locked" :aria-label="text('mode.title')" data-rp-mode @update:model-value="(value) => emit('mode', value as Mode)" />
</template>
