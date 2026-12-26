<script setup lang="ts">
import {computed, useId} from "vue";

import {SearchSelect} from "@notnotype/nb-ui/components";

import type {ConnectFailureCode} from "../../../shared/contracts";
import {parseWindow} from "../../connect/format";
import {useModelsText} from "../../text";

/**
 * 接不上时的说明（同名 .md，connect.md 输出 10）：一句原因、一句怎么办、旁边一个去处，能展开看“他们的原话”。用户能补好或等好的
 * 用提醒色，密钥不对、地址不对用错误色。连不上时当场给一格代理地址；不知道一次能读多少时当场给一格填，几个模型都缺时先选哪一个。主按钮在填密钥页上，这里不画。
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
    /** 失败为 `window` 时同样缺窗口的模型；多于一个时能换。 */
    incomplete: readonly string[];
    modelWindow: string;
}>();
const emit = defineEmits<{
    (e: "update:proxyUrl", value: string): void;
    (e: "update:model", value: string): void;
    (e: "update:modelWindow", value: string): void;
}>();
const text = useModelsText();
const windowHintId = useId();

const modelOptions = computed(() => props.incomplete.map((id) => ({value: id, label: id})));
/** 填了却读不懂：空着不算错，只是还没填。 */
const windowBad = computed(() => props.modelWindow.trim() !== "" && parseWindow(props.modelWindow) === null);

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
        <div v-if="failure === 'window'" class="note__window">
            <SearchSelect
                v-if="incomplete.length > 1"
                :model-value="model"
                :options="modelOptions"
                :aria-label="text('connect.more.model')"
                :empty-text="text('connect.model.none')"
                data-connect-failure-model
                @update:model-value="emit('update:model', $event)"
            />
            <input
                class="connect-field"
                :class="{'connect-field--bad': windowBad}"
                :value="modelWindow"
                :aria-label="text('connect.more.window')"
                :aria-invalid="windowBad || undefined"
                :aria-describedby="windowHintId"
                autocomplete="off"
                spellcheck="false"
                data-connect-failure-window
                @input="emit('update:modelWindow', ($event.target as HTMLInputElement).value)"
            >
            <!-- 提示与出错同一行换字，出错时不推动下面的按钮。 -->
            <p :id="windowHintId" class="note__hint" :class="{'note__hint--bad': windowBad}">{{ text(windowBad ? "connect.failure.window.invalid" : "connect.failure.window.hint") }}</p>
        </div>
        <div v-if="link !== null || (raw !== null && raw !== '')" class="note__end">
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
.note__window {
    display: grid;
    gap: 6px;
    margin-top: 10px;
}
.note__hint {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--text-muted);
}
.note__hint--bad {
    color: var(--status-danger);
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
