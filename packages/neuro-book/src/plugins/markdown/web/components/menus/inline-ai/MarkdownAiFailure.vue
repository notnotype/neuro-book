<script setup lang="ts">
/** 没写成时的一行原因（同名 .md）。 */
import {Button} from "@notnotype/nb-ui/components";
import {computed, ref, watch} from "vue";

import type {InlineFailure} from "nbook/plugins/inline-ai/shared/contracts";
import {usePluginText} from "nbook/shared/use-plugin-text";

import type zhCN from "../../../../locales/zh-CN.json";

const props = withDefaults(defineProps<{
    failure: InlineFailure | null;
    /** 整章的稿自己带着说法时照写它的。 */
    message?: string | undefined;
    /** 要去设置里才解决得了；不给时按 `failure` 判断。 */
    fixable?: boolean | undefined;
    /** 稿放不进正文了：给一个复制它的按钮；没有为 null。 */
    copy?: string | null;
}>(), {message: undefined, fixable: undefined, copy: null});
const emit = defineEmits<{(event: "settings"): void}>();
const text = usePluginText<typeof zhCN>("nbook.markdown");
/** 在设置里才能解决的几类；其余的再试一次就行，不引人去设置。 */
const fixable = computed(() => props.fixable ?? (props.failure === "unconfigured" || props.failure === "unusable" || props.failure === "auth" || props.failure === "quota"));
const message = computed(() => props.message ?? (props.failure === null ? "" : text(`ai.failure.${props.failure}`)));
const outcome = ref<"copied" | "failed" | null>(null);
watch(() => props.copy, () => void (outcome.value = null));
async function copyDraft(): Promise<void> {
    try {
        await navigator.clipboard.writeText(props.copy ?? "");
        outcome.value = "copied";
    } catch {
        // 浏览器没给剪贴板（没授权、页面不在前台）。
        outcome.value = "failed";
    }
}
</script>

<template>
    <div class="markdown-ai-failure" role="alert" :data-inline-ai-failure="props.failure ?? ''">
        <span class="i-lucide-circle-alert" aria-hidden="true" />
        <span class="min-w-0">{{ message }}</span>
        <Button v-if="fixable" size="xs" variant="accent" class="markdown-ai-failure__settings" data-inline-ai-settings @click="emit('settings')">{{ text("ai.settings") }}</Button>
        <Button v-if="props.copy" size="xs" variant="accent" :icon-class="outcome === 'copied' ? 'i-lucide-check' : 'i-lucide-copy'" class="markdown-ai-failure__settings" data-inline-ai-failure-copy @mousedown.prevent @click="copyDraft">{{ text(outcome === "copied" ? "ai.lost.copied" : outcome === "failed" ? "ai.lost.failed" : "ai.chapter.copy") }}</Button>
    </div>
</template>

<style scoped>
.markdown-ai-failure {
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 6px 10px 7px 37px;
    background: color-mix(in srgb, var(--status-danger) 8%, transparent);
    color: var(--status-danger);
    font-size: var(--text-xs);
    line-height: 18px;
}

.markdown-ai-failure > :first-child {
    flex-shrink: 0;
    width: 13px;
    height: 13px;
}

.markdown-ai-failure__settings {
    margin-inline-start: auto;
}
</style>
