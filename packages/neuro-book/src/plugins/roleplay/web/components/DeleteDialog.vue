<script setup lang="ts">
import {AlertDialog} from "@notnotype/nb-ui/components";

import {useRoleplayText} from "../text";

/** 删除前的确认（同名 .md）。 */
defineProps<{open: boolean; title: string; description: string}>();
const emit = defineEmits<{(e: "update:open", value: boolean): void; (e: "confirm"): void}>();
const text = useRoleplayText();
</script>

<template>
    <AlertDialog :open="open" :title="title" :description="description" :confirm-label="text('common.delete')" :cancel-label="text('common.cancel')" @update:open="(value: boolean) => emit('update:open', value)" @confirm="emit('confirm')" />
</template>
