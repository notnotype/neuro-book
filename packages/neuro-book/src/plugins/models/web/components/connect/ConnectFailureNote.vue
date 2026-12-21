<script setup lang="ts">
import {computed} from "vue";

import type {ConnectFailureCode} from "../../../shared/contracts";
import {useModelsText} from "../../text";

/**
 * 接不上时的说明（同名 .md，connect.md 输出 10）：一句原因、一句怎么办、旁边一个去处，能展开看“他们的原话”。用户能补好或等好的
 * 用提醒色，密钥不对、地址不对用错误色。连不上时当场给一格代理地址。主按钮在填密钥页上，这里不画。
 */
const props = defineProps<{
    failure: ConnectFailureCode;
    raw: string | null;
    /** 这家的显示名。 */
    name: string;
    /** 有地区的模板：密钥不对时另说两个站的密钥不通用。 */
    regional: boolean;
    /** 要开代理才连得上的家。 */
    abroad: boolean;
    keyUrl: string | null;
    topUpUrl: string | null;
    /** 本机软件：名字、端口与下载页（不是本机时为 null）。 */
    local: {readonly name: string; readonly port: number; readonly download: string | null} | null;
    model: string;
    proxyUrl: string;
}>();
const emit = defineEmits<{(e: "update:proxyUrl", value: string): void}>();
const text = useModelsText();

const SOFT = new Set<ConnectFailureCode>(["quota", "network", "model", "busy", "local", "window", "unavailable"]);
const title = computed(() => text(`connect.failure.${props.failure}.title`, {name: props.name, model: props.model, app: props.local?.name ?? props.name}));
const body = computed(() => {
    if (props.failure === "auth" && props.regional) return text("connect.failure.auth.regionBody");
    if (props.failure === "network" && props.abroad) return text("connect.failure.network.abroadBody");
    return text(`connect.failure.${props.failure}.body`, {port: props.local?.port ?? 0});
});
const link = computed((): {readonly href: string; readonly label: string} | null => {
    if (props.failure === "auth" && props.keyUrl !== null) return {href: props.keyUrl, label: text("connect.failure.auth.link")};
    if (props.failure === "quota" && (props.topUpUrl ?? props.keyUrl) !== null) return {href: (props.topUpUrl ?? props.keyUrl)!, label: text("connect.failure.quota.link")};
    if (props.failure === "local" && props.local?.download !== null && props.local?.download !== undefined) return {href: props.local.download, label: text("connect.failure.local.link")};
    return null;
});
</script>

<template>
    <div class="note" :class="{'note--soft': SOFT.has(failure)}" :data-connect-failure-note="failure">
        <h4 class="note__title">{{ title }}</h4>
        <p class="note__body">{{ body }}</p>
        <input
            v-if="failure === 'network'"
            class="connect-field note__proxy"
            :value="proxyUrl"
            placeholder="http://127.0.0.1:7890"
            :aria-label="text('connect.more.proxyUrl')"
            spellcheck="false"
            data-connect-failure-proxy
            @input="emit('update:proxyUrl', ($event.target as HTMLInputElement).value)"
        >
        <div class="note__end">
            <a v-if="link !== null" class="note__link nb-focus-ring" :href="link.href" target="_blank" rel="noopener noreferrer">{{ link.label }}<span class="i-lucide-arrow-up-right size-3" aria-hidden="true" /></a>
            <details v-if="raw !== null && raw !== ''" class="note__raw">
                <summary class="nb-focus-ring">{{ text("connect.failure.raw") }}</summary>
                <code class="select-text">{{ raw }}</code>
            </details>
        </div>
    </div>
</template>

<style scoped>
.note {
    padding: 14px 0 4px;
}
.note__title {
    font-size: var(--text-sm);
    font-weight: 600;
    color: var(--status-danger);
}
.note--soft .note__title {
    color: var(--status-warning);
}
.note__body {
    margin-top: 3px;
    line-height: 1.65;
    color: var(--text-secondary);
    text-wrap: pretty;
}
.note__proxy {
    margin-top: 8px;
}
.note__end {
    display: flex;
    flex-wrap: wrap;
    align-items: flex-start;
    gap: 14px;
    margin-top: 10px;
    font-size: var(--text-xs);
}
.note__link {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    border-radius: var(--radius-inline);
    color: var(--accent-text);
}
.note__raw summary {
    cursor: pointer;
    border-radius: var(--radius-inline);
    color: var(--text-muted);
}
.note__raw code {
    display: block;
    margin-top: 6px;
    padding: 8px 10px;
    border-radius: var(--radius-control);
    background: var(--bg-subtle);
    font-family: var(--font-mono);
    font-size: var(--text-2xs);
    line-height: 1.6;
    color: var(--text-secondary);
    white-space: pre-wrap;
    word-break: break-all;
}
</style>
