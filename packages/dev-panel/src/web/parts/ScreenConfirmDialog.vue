<script setup lang="ts">
import {AlertDialog} from "@notnotype/nb-ui/components";

/** 打字或按键之前的第二步：先看屏幕末尾再确认；契约见同名 .md。 */
defineProps<{
    open: boolean;
    title: string;
    message: string;
    screen: string | null;
    confirmLabel: string;
    /** 确认后的请求：resolve `null` 关框，resolve 字符串留着并写出原因；进行中框里等着。 */
    run: () => Promise<string | null>;
}>();
const emit = defineEmits<{cancel: []}>();
</script>

<template>
    <AlertDialog :open="open" :title="title" :confirm-label="confirmLabel" :run="run" @cancel="emit('cancel')">
        <template #description>
            <div class="flex flex-col gap-3">
                <p>{{ message }}</p>
                <pre v-if="screen !== null" class="max-h-80 overflow-auto rounded-[var(--radius-control)] p-2 nbdev-pre" aria-label="会话屏幕末尾">{{ screen }}</pre>
                <p class="nbdev-empty" v-else>读不到屏幕</p>
            </div>
        </template>
    </AlertDialog>
</template>
