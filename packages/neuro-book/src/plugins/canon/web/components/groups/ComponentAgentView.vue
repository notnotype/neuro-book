<script setup lang="ts">
/**
 * 模块分页的“AI视图”（同名 .md，docs/specs/canon/author-ui.md 输出 54）：字由宿主用 `canon/shared/agent-fields.ts` 的
 * `fieldsText` 写好，和后端 `canon_read` 给模型的是同一个函数写的；这里只显示。
 */
import {onBeforeUnmount, shallowRef, watch} from "vue";

import {Button} from "@notnotype/nb-ui/components";

import {useCanonText} from "../../text";

const props = withDefaults(defineProps<{
    text: string;
    position: string;
    loading?: boolean;
    failed?: string | null;
}>(), {loading: false, failed: null});

const emit = defineEmits<{
    (event: "retry"): void;
}>();

const text = useCanonText();
/** 复制的结果写在按钮上，过一会儿变回去；换了内容立刻变回去。 */
const copied = shallowRef<"idle" | "done" | "failed">("idle");
let timer: ReturnType<typeof setTimeout> | null = null;
const settle = (state: "idle" | "done" | "failed"): void => {
    if (timer !== null) clearTimeout(timer);
    timer = state === "idle" ? null : setTimeout(() => settle("idle"), 2000);
    copied.value = state;
};
const copy = async (): Promise<void> => {
    try {
        await navigator.clipboard.writeText(props.text);
        settle("done");
    } catch {
        // 浏览器不给写剪贴板（没有权限、不是安全来源）：按钮上写明，作者可以自己选中复制。
        settle("failed");
    }
};
watch(() => props.text, () => settle("idle"));
onBeforeUnmount(() => {
    if (timer !== null) clearTimeout(timer);
});
</script>

<template>
    <div data-agent-view>
        <div class="mb-2 flex min-h-8 items-center justify-between gap-3">
            <p class="m-0 text-[length:var(--text-xs)] text-[var(--text-muted)]">{{ text("entry.views.agentPosition", {position: props.position}) }}</p>
            <Button v-if="!props.loading && props.failed === null" size="sm" variant="ghost" data-agent-copy @click="copy()">
                <span :class="copied === 'done' ? 'i-lucide-check' : 'i-lucide-copy'" class="size-3.5" aria-hidden="true" /><span role="status">{{ text(copied === "done" ? "entry.views.copied" : copied === "failed" ? "entry.views.copyFailed" : "entry.views.copy") }}</span>
            </Button>
        </div>
        <p v-if="props.failed !== null" role="alert" class="flex items-center gap-2 text-[length:var(--text-sm)] text-[var(--status-warning)]">
            <span>{{ text("entry.views.failed", {reason: props.failed}) }}</span>
            <Button size="sm" variant="ghost" @click="emit('retry')">{{ text("entry.views.retry") }}</Button>
        </p>
        <p v-else-if="props.loading" class="m-0 text-[length:var(--text-sm)] text-[var(--text-muted)]">{{ text("entries.loading") }}</p>
        <pre v-else class="component-agent-view__text" data-agent-text>{{ props.text }}</pre>
    </div>
</template>

<style scoped>
.component-agent-view__text {
    margin: 0;
    padding: 12px 14px;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-control);
    background: var(--bg-subtle);
    color: var(--text-main);
    font-family: var(--font-mono);
    font-size: var(--text-sm);
    line-height: 1.7;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    user-select: text;
}
</style>
