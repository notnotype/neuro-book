<script setup lang="ts">
import {computed, useId} from "vue";

import {Select, Switch} from "@notnotype/nb-ui/components";

import HeadersEditor from "../HeadersEditor.vue";
import {parseWindow} from "../../connect/format";
import {useModelsText} from "../../text";
import type {KeyDraft, ProxyChoice} from "../../connect/panel-state";

/**
 * 填密钥页的“更多”（同名 .md，connect.md 输出 5）：代理、接口地址与还原、接口格式与“测一下”、密钥怎么带、请求头、模型名与窗口、
 * 自动加入。各项只把改动交给面板状态（`set`），没改的项保持 null，接上时不写进设置。
 */
const props = defineProps<{
    draft: KeyDraft;
    /** 自己填地址的接法（本机、中转站）：地址在上面的表单里，这里不再列。 */
    ownAddress: boolean;
    /** 模板的缺省地址：改过时给“还原”。 */
    defaultUrl: string;
    /** 现在生效的接口格式与能选的格式。 */
    api: string;
    apis: readonly string[];
    /** 现在生效的认证方式与“自动加入”。 */
    auth: "default" | "bearer" | "none";
    autoAdd: boolean;
    headers: Readonly<Record<string, string>>;
    /** “测一下”的结果行；null 是没测过。 */
    detect: {readonly state: "running"} | {readonly state: "same"} | {readonly state: "switched"; readonly api: string} | {readonly state: "none"; readonly reason: string} | null;
}>();
const emit = defineEmits<{
    (e: "set", field: keyof KeyDraft, value: KeyDraft[keyof KeyDraft]): void;
    (e: "detect"): void;
}>();
const text = useModelsText();
const modelNameId = useId();
const modelWindowId = useId();
const windowBad = computed(() => props.draft.modelWindow.trim() !== "" && parseWindow(props.draft.modelWindow) === null);

const API_NAMES: Readonly<Record<string, string>> = {"openai-completions": "Chat Completions", "openai-responses": "Responses", "anthropic-messages": "Anthropic", "google-generative-ai": "Gemini"};
const proxyOptions = computed(() => (["app", "system", "custom", "direct"] as const).map((value) => ({value, label: text(`connect.more.proxies.${value}`)})));
const apiOptions = computed(() => props.apis.map((value) => ({value, label: API_NAMES[value] ?? value})));
const authOptions = computed(() => (["default", "bearer", "none"] as const).map((value) => ({value, label: text(`connect.more.auths.${value}`)})));
const detectText = computed(() => {
    const detect = props.detect;
    if (detect === null) return null;
    if (detect.state === "running") return text("connect.more.detecting");
    if (detect.state === "same") return text("connect.more.detectSame");
    if (detect.state === "switched") return text("connect.more.detectSwitched", {api: API_NAMES[detect.api] ?? detect.api});
    return text("connect.more.detectNone", {reason: detect.reason});
});
</script>

<template>
    <div class="more">
        <div class="more__row">
            <span class="more__label">{{ text("connect.more.proxy") }}</span>
            <Select :model-value="draft.proxy ?? 'app'" :options="proxyOptions" size="sm" :aria-label="text('connect.more.proxy')" data-connect-more="proxy" @update:model-value="emit('set', 'proxy', $event as ProxyChoice)" />
            <template v-if="draft.proxy === 'custom'">
                <input class="connect-field more__wide" :value="draft.proxyUrl" placeholder="http://127.0.0.1:7890" :aria-label="text('connect.more.proxyUrl')" spellcheck="false" data-connect-more="proxyUrl" @input="emit('set', 'proxyUrl', ($event.target as HTMLInputElement).value)">
                <span class="more__hint more__wide">{{ text("connect.more.proxyHint") }}</span>
            </template>
        </div>
        <div v-if="!ownAddress" class="more__row">
            <span class="more__label">{{ text("connect.more.address") }}</span>
            <div class="more__pair">
                <input class="connect-field" :value="draft.url" :aria-label="text('connect.more.address')" spellcheck="false" data-connect-more="url" @input="emit('set', 'url', ($event.target as HTMLInputElement).value)">
                <button v-if="draft.url.trim() !== defaultUrl" type="button" class="connect-icon nb-focus-ring" :aria-label="text('connect.more.restore')" :title="text('connect.more.restore')" @click="emit('set', 'url', defaultUrl)">
                    <span class="i-lucide-undo-2 size-3.5" aria-hidden="true" />
                </button>
            </div>
        </div>
        <div class="more__row">
            <span class="more__label">{{ text("connect.more.api") }}</span>
            <Select :model-value="api" :options="apiOptions" size="sm" :aria-label="text('connect.more.api')" data-connect-more="api" @update:model-value="emit('set', 'api', $event)" />
            <span class="more__hint more__wide" role="status">
                <button type="button" class="more__link nb-focus-ring" :disabled="detect?.state === 'running'" data-connect-detect @click="emit('detect')">{{ text("connect.more.detect") }}</button>
                <span v-if="detectText !== null" data-connect-detect-result>{{ detectText }}</span>
            </span>
        </div>
        <div class="more__row">
            <span class="more__label">{{ text("connect.more.auth") }}</span>
            <Select :model-value="auth" :options="authOptions" size="sm" :aria-label="text('connect.more.auth')" data-connect-more="auth" @update:model-value="emit('set', 'auth', $event as KeyDraft['auth'])" />
            <span class="more__hint more__wide">{{ text("connect.more.envHint") }}</span>
        </div>
        <div class="more__row">
            <span class="more__label">{{ text("connect.more.headers") }}</span>
            <HeadersEditor class="more__wide-col" :headers="headers" @commit="emit('set', 'headers', $event)" />
        </div>
        <div class="more__row">
            <label class="more__label" :for="modelNameId">{{ text("connect.more.model") }}</label>
            <input :id="modelNameId" class="connect-field" :value="draft.modelName" :placeholder="text('connect.more.modelPlaceholder')" spellcheck="false" data-connect-more="model" @input="emit('set', 'modelName', ($event.target as HTMLInputElement).value)">
        </div>
        <div class="more__row">
            <label class="more__label" :for="modelWindowId">{{ text("connect.more.window") }}</label>
            <input
                :id="modelWindowId"
                class="connect-field"
                :class="{'connect-field--bad': windowBad}"
                :value="draft.modelWindow"
                :placeholder="text('connect.more.windowPlaceholder')"
                :aria-invalid="windowBad || undefined"
                autocomplete="off"
                data-connect-more="window"
                @input="emit('set', 'modelWindow', ($event.target as HTMLInputElement).value)"
            >
        </div>
        <div class="more__row more__row--switch">
            <span class="more__label">{{ text("connect.more.autoAdd") }}</span>
            <Switch :model-value="autoAdd" :aria-label="text('connect.more.autoAdd')" data-connect-more="autoAdd" @update:model-value="emit('set', 'autoAdd', $event)" />
        </div>
    </div>
</template>

<style scoped>
.more {
    display: grid;
    gap: 12px;
    padding: 8px 0 4px;
}
.more__row {
    display: grid;
    grid-template-columns: 76px minmax(0, 1fr);
    column-gap: 10px;
    row-gap: 6px;
    align-items: center;
}
.more__row--switch {
    grid-template-columns: minmax(0, 1fr) auto;
    min-height: 32px;
}
.more__label {
    font-size: var(--text-xs);
    color: var(--text-secondary);
}
.more__wide,
.more__wide-col {
    grid-column: 2;
}
.more__pair {
    display: flex;
    align-items: center;
    gap: 4px;
}
.more__hint {
    display: flex;
    flex-wrap: wrap;
    gap: 10px;
    font-size: var(--text-xs);
    color: var(--text-muted);
}
.more__link {
    border-radius: var(--radius-inline);
    color: var(--accent-text);
}
.more__link:disabled {
    color: var(--text-muted);
}
</style>
