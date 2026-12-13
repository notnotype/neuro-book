<script setup lang="ts">
/**
 * 一个块读取失败时的错误行：对象写清（哪一块），带重试。`rate_limited` 时重试停用并倒数 `retryIn` 秒；旧内容由页面自己保留在上面。
 * 定高一行，所以出现与消失都不推动周围的内容（页面把它放在原本就留着的位置）。
 */
import {Button} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import {useAppContext} from "../app-context";
import type {MarketApiFailure} from "../http/api";
import {useMarketText} from "../text";

const props = defineProps<{
    /** 块名，进 `data-retry`。 */
    readonly block: string;
    readonly failure: MarketApiFailure | null;
    readonly retryIn: number;
    /** 这一块失败的说明，例如“没能读到插件目录。”。 */
    readonly title: string;
}>();
const emit = defineEmits<{(event: "retry"): void}>();

const ctx = useAppContext();
const t = useMarketText();
const detail = computed(() => {
    if (props.failure === null) return "";
    const {key, params} = ctx.failureText(props.failure);
    return t(key, params);
});
</script>

<template>
    <div class="market-block-error" role="alert" :data-block-error="block">
        <span class="i-lucide-circle-alert market-block-error__icon" aria-hidden="true" />
        <span class="market-block-error__text">{{ title }}{{ detail }}</span>
        <Button variant="subtle" size="sm" class="market-block-error__retry" :disabled="retryIn > 0" :data-retry="block" :data-retry-after="retryIn > 0 ? retryIn : undefined" @click="emit('retry')">
            {{ retryIn > 0 ? t("catalog.retryIn", {seconds: retryIn}) : t("catalog.retry") }}
        </Button>
    </div>
</template>

<style scoped>
/* 限流倒数每秒变一次。 */
.market-block-error__retry {
    font-variant-numeric: tabular-nums;
}

.market-block-error {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    box-sizing: border-box;
    min-height: 48px;
    padding: var(--space-2) var(--space-4);
    border: var(--border-w) solid var(--status-danger-border);
    border-radius: var(--radius-panel);
    background: var(--status-danger-bg);
    color: var(--text-main);
}

.market-block-error__icon {
    flex: none;
    color: var(--status-danger);
}

.market-block-error__text {
    flex: 1 1 auto;
    min-width: 0;
}
</style>
