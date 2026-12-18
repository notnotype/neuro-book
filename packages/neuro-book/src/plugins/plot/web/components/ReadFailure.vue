<script setup lang="ts">
/**
 * 剧情读取失败的那一条（docs/specs/plot/author-ui.md 输出 4 与失败与恢复）：写“剧情的数据读不出来”与服务给的说明，带“重试”。
 * 三张表与四个分页共用。没读到过时页面只有它；读到过的页面留着旧内容，它放在内容后面并吸在视口底部（canon/author-ui.md 输出 26）。
 */
import {Button} from "@notnotype/nb-ui/components";

import type {CanonFailure} from "nbook/plugins/canon/shared/contracts";

import {failureText} from "../page-shell";
import {usePlotText} from "../text";

const props = defineProps<{
    failure: CanonFailure;
}>();

const emit = defineEmits<{(event: "retry"): void}>();

const text = usePlotText();
</script>

<template>
    <div role="alert" class="read-failure sticky bottom-0 z-[1] flex flex-wrap items-center gap-x-3 gap-y-1 rounded-[var(--radius-control)] border px-3 py-1.5 text-[length:var(--text-xs)] text-[var(--text-main)]" data-read-failure>
        <span class="flex min-w-[min(12em,100%)] flex-1 items-start gap-2">
            <span class="i-lucide-circle-x mt-px size-3.5 shrink-0 text-[var(--status-danger)]" aria-hidden="true" />
            <span class="min-w-0 break-words">{{ failureText(props.failure, text) }}</span>
        </span>
        <Button variant="primary" size="sm" @click="emit('retry')">{{ text("page.retry") }}</Button>
    </div>
</template>

<style scoped>
/* 吸底时盖在内容上，底色要不透明。 */
.read-failure {
    border-color: color-mix(in srgb, var(--status-danger) 25%, transparent);
    background: color-mix(in srgb, var(--status-danger) 9%, var(--bg-panel));
}
</style>
