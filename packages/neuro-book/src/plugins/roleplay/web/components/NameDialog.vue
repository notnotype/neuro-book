<script setup lang="ts">
import {Field, FloatingWindow, Input} from "@notnotype/nb-ui/components";
import {ref, watch} from "vue";

import {NAME_MAX} from "../../shared/contracts";
import {useRoleplayText} from "../text";

/** 改名（同名 .md）。 */
const props = defineProps<{open: boolean; name: string}>();
const emit = defineEmits<{(e: "update:open", value: boolean): void; (e: "confirm", name: string): void}>();
const text = useRoleplayText();
const draft = ref(props.name);
watch(() => [props.open, props.name], () => (draft.value = props.name));

function confirm(): void {
    const next = draft.value.trim();
    if (next !== "") emit("confirm", next);
}
</script>

<template>
    <FloatingWindow :open="open" size="sm" :title="text('confirm.renameTitle')" :confirm-label="text('common.save')" show-cancel :cancel-label="text('common.cancel')" :confirm-disabled="draft.trim() === ''" :dirty="draft !== name" @update:open="(value: boolean) => emit('update:open', value)" @confirm="confirm">
        <form @submit.prevent="confirm">
            <Field :label="text('confirm.nameLabel')"><Input v-model="draft" :maxlength="NAME_MAX" data-rp-name /></Field>
        </form>
    </FloatingWindow>
</template>
