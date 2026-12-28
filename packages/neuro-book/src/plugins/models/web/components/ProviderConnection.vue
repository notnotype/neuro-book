<script setup lang="ts">
import type {SnapshotProvider, Template} from "@notnotype/nb-models/contract";
import {Button, Collapsible, IconButton, InfoTip, Input, Select, Tooltip} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, nextTick, onBeforeUnmount, ref, useId, watch} from "vue";

import {isCustomProxyAddress} from "nbook/plugins/network/shared/contracts";
import {fullTime} from "nbook/shared/short-time";

import type {CheckState} from "../models-store";
import {isProviderKeyReady, providerNeedsConnectionAttention, providerStatusOf} from "../provider-status";
import {useModelsText} from "../text";
import ApiDetectResults from "./ApiDetectResults.vue";
import type {ApiDetectState} from "./ApiDetectResults.vue";
import HeadersEditor from "./HeadersEditor.vue";

/**
 * 服务商连接区（同名 .md，docs/specs/models/settings-pages.md 输出 4、5、20、21、23）：
 * 健康时默认收成 1 行摘要；故障/缺密钥/拉取失败或外部定位时自动展开，错误旁直给“换一把”和“重新拉取”；
 * 密钥区常驻“清除”，输入时明确给“保存”“取消”，Esc 只取消本次输入绝不关设置窗口。
 */
export type ProviderProxy = {mode: "system"} | {mode: "direct"} | {mode: "custom"; url: string};
export type ProviderPatch = {
    name?: string;
    region?: string | null;
    baseUrl?: string | null;
    api?: "openai-completions" | "openai-responses" | "anthropic-messages" | "google-generative-ai" | null;
    auth?: "default" | "bearer" | "none";
    headers?: Record<string, string>;
    followSource?: boolean;
    proxy?: ProviderProxy | null;
};

const props = withDefaults(defineProps<{
    provider: SnapshotProvider;
    template?: Template | null;
    checks?: ReadonlyMap<string, CheckState>;
    disabled?: boolean;
    /** 布局画法（临时对比开关）：`"a"` 在暖白大卡内展开为微底色区，`"b"` 在窗口浅底上展开为标准暖白分组卡。 */
    layout?: "a" | "b";
    resetToken?: number;
    sourceError?: string;
    detect?: ApiDetectState;
    loginLink?: string;
    loginNotice?: string;
    loginBusy?: "login" | "logout" | null;
}>(), {template: null, checks: () => new Map(), disabled: false, layout: "b", resetToken: 0, sourceError: "", detect: () => ({status: "idle"}), loginLink: "", loginNotice: "", loginBusy: null});

const emit = defineEmits<{
    (e: "set-key", value: string): void;
    (e: "clear-key"): void;
    (e: "update", patch: ProviderPatch): void;
    (e: "refresh-source"): void;
    (e: "detect", model?: string): void;
    (e: "cancel-detect"): void;
    (e: "adopt", api: NonNullable<ProviderPatch["api"]>, connection: string): void;
    (e: "login"): void;
    (e: "cancel-login"): void;
    (e: "logout"): void;
}>();

const text = useModelsText();
const port = useText();
const id = useId();
const root = ref<HTMLElement | null>(null);

const login = computed(() => (props.provider.key.kind === "login" ? props.provider.key : null));
const keyless = computed(() => props.provider.auth === "none");
const keyReady = computed(() => isProviderKeyReady(props.provider));
const needsAttention = computed(() => providerNeedsConnectionAttention(props.provider, props.sourceError, props.checks));
const status = computed(() => providerStatusOf(props.provider, props.checks, text));

// 用户手动切换展开/收起；换服务商时立刻复位为按健康态决定，不把上一家的异常状态误判为当前家“刚修好”。
const manualExpanded = ref<boolean | null>(null);
const advancedOpen = ref(false);
watch([() => props.provider.id, needsAttention], ([id, troubled], [prevId, was]) => {
    if (id !== prevId) {
        manualExpanded.value = null;
        advancedOpen.value = false;
        showKeyDraft.value = false;
        return;
    }
    if (troubled && !was) manualExpanded.value = true;
    else if (!troubled && was && manualExpanded.value === null) manualExpanded.value = true;
});
// 协议检测结果出现时确保展开可见。
watch(() => props.detect.status, (detectStatus) => {
    if (detectStatus !== "idle") manualExpanded.value = true;
});
const expanded = computed(() => manualExpanded.value ?? needsAttention.value);

async function expandFromSummary(): Promise<void> {
    manualExpanded.value = true;
    await nextTick();
    const target = root.value?.querySelector<HTMLElement>(
        "[data-key-input] input, input[data-key-input], [data-login-start], [data-login-logout], [data-login-cancel], [data-url-input] input, input[data-url-input], [data-provider-advanced], [data-conn-collapse]",
    );
    target?.focus();
}

async function collapseFromButton(): Promise<void> {
    manualExpanded.value = false;
    await nextTick();
    root.value?.querySelector<HTMLElement>("[data-conn-summary]")?.focus();
}

// ---- 模型列表来源（service.md“模型来源”）----
const source = computed(() => props.provider.source);
const blank = computed(() => props.provider.templateBaseUrl === null);
const timeOf = (at: number): string => fullTime(at, port.locale.value);
const sourceLine = computed((): {text: string; error: boolean} => {
    const state = source.value;
    if (state.refreshing) return {text: text("models.source.refreshing"), error: false};
    if (state.error !== null) {
        const reasonKey = state.error.reason;
        // 登录型服务商没有密钥：鉴权/无凭据失败改写登录失效或未登录，通用给 ChatGPT 与后续登录型服务商。
        const reason = login.value !== null && (reasonKey === "auth" || reasonKey === "no-credentials")
            ? text(`models.source.reasonsLogin.${reasonKey}`)
            : text(`models.source.reasons.${reasonKey}`);
        return {text: state.checkedAt === null ? text("models.source.failed", {reason}) : text("models.source.failedKept", {reason, time: timeOf(state.checkedAt)}), error: true};
    }
    if (state.state === "changed") return {text: text("models.source.changed"), error: false};
    if (state.state === "ok" && state.checkedAt !== null) return {text: text("models.source.ok", {time: timeOf(state.checkedAt)}), error: false};
    return {text: blank.value ? text("models.source.none") : text("models.source.catalog"), error: false};
});

/** 登录型服务商在报错条旁是否直给登录/重新登录按钮。 */
const loginAlertAction = computed((): string | null => {
    if (login.value === null || login.value.state === "pending") return null;
    if (source.value.error?.reason === "auth" || login.value.state === "expired") return text("connection.login.relogin");
    if (login.value.state === "signed-out") return text("connection.login.start");
    return null;
});

/** 故障条文案：优先展示拉取失败 / 未受理原因，其次登录或环境变量/密钥问题。 */
const alertBanner = computed((): {tone: "danger" | "warning"; message: string} | null => {
    if (props.sourceError !== "") return {tone: "danger", message: props.sourceError};
    if (sourceLine.value.error) return {tone: "danger", message: sourceLine.value.text};
    if (props.provider.key.kind === "env" && !props.provider.key.found) return {tone: "danger", message: text("connection.key.envMissing", {name: props.provider.key.name})};
    if (login.value !== null) {
        if (login.value.limited) return {tone: "danger", message: text("connection.login.limited")};
        if (login.value.state === "expired") return {tone: "danger", message: text("connection.login.expired")};
        if (login.value.error !== null && login.value.state !== "pending") return {tone: "danger", message: text(`connection.login.errors.${login.value.error}`)};
        if (login.value.state === "signed-out") return {tone: "warning", message: text("connection.login.signedOut")};
    }
    if (props.provider.key.kind === "none" && !keyless.value) return {tone: "warning", message: text("list.keyMissing")};
    if (status.value.troubled) return {tone: status.value.tone === "error" ? "danger" : "warning", message: status.value.text};
    return null;
});

// ---- 登录型（ChatGPT，输出 23）----
const USAGE_URL = "https://chatgpt.com/settings/usage";
function loginAction(): void {
    if (props.disabled || login.value === null || props.loginBusy !== null) return;
    if (login.value.state === "pending") emit("cancel-login");
    else emit("login");
}
function logoutAction(): void {
    if (!props.disabled && props.loginBusy === null) emit("logout");
}
watch(() => login.value?.state, async () => {
    const active = document.activeElement;
    if (active === null || (active.id !== `${id}-login` && active.id !== `${id}-logout`)) return;
    await nextTick();
    if (document.activeElement !== null && document.activeElement !== document.body) return;
    (document.getElementById(`${id}-login`) ?? document.getElementById(`${id}-logout`))?.focus();
}, {flush: "pre"});

// ---- 草稿辅助 ----
function draftField(current: () => string, draft: {value: string}) {
    let focused = false;
    let deferred = false;
    let lastSent: string | null = null;
    watch(current, (value) => {
        lastSent = null;
        if (focused) deferred = true;
        else draft.value = value;
    });
    return {
        focus: (): void => {
            focused = true;
        },
        blur: (): void => {
            focused = false;
            if (deferred) {
                deferred = false;
                draft.value = current();
            }
        },
        claim: (value: string): boolean => {
            if (value === current() || value === lastSent) return false;
            lastSent = value;
            return true;
        },
        reset: (): void => {
            lastSent = null;
            deferred = false;
            draft.value = current();
        },
    };
}

// ---- 密钥 ----
const keyCurrent = computed(() => (props.provider.key.kind === "env" ? `env:${props.provider.key.name}` : ""));
const keyDraft = ref(keyCurrent.value);
const keyField = draftField(() => keyCurrent.value, keyDraft);
const showKeyDraft = ref(false);
const keyDirty = computed(() => keyDraft.value.trim() !== keyCurrent.value);
const keyPlaceholder = computed(() => {
    switch (props.provider.key.kind) {
        case "stored": return text("connection.key.storedPlaceholder");
        case "keyless": return text("connection.key.keyless");
        default: return text("connection.key.empty");
    }
});
const keyProblem = computed(() => (props.provider.key.kind === "env" && !props.provider.key.found ? text("connection.key.envMissing", {name: props.provider.key.name}) : ""));
const keyNote = computed(() => (props.provider.key.kind === "env" && props.provider.key.found ? text("connection.key.envFound", {name: props.provider.key.name}) : ""));
const keyHasSaved = computed(() => props.provider.key.kind === "stored" || props.provider.key.kind === "env");

const keyRow = ref<HTMLElement | null>(null);
let unmounting = false;
onBeforeUnmount(() => {
    unmounting = true;
});

function focusKeyInput(): void {
    document.getElementById(`${id}-key`)?.focus();
}

function commitKey(): void {
    if (unmounting || props.disabled) return;
    const value = keyDraft.value.trim();
    if (value === "" || !keyField.claim(value)) return;
    emit("set-key", value);
    // 原文密钥写完就不留在浏览器里（输出“边界”一节）。
    if (!value.startsWith("env:")) {
        keyDraft.value = "";
        showKeyDraft.value = false;
    }
}

/**
 * 焦点离开整条密钥控件行（含保存、取消、显示密钥、清除）才提交：
 * Tab 顺序经过行内按钮不提前提交、不丢焦点；切去别的家或组件正在卸载时不自动保存，也不把草稿带到别家。
 */
function onKeyRowFocusOut(event: FocusEvent): void {
    if (unmounting || props.disabled) return;
    const next = event.relatedTarget;
    if (next instanceof Node && keyRow.value?.contains(next) === true) return;
    if (next instanceof Element && next.closest("[data-provider-rail], [data-provider-narrow-bar]") !== null) {
        keyField.blur();
        return;
    }
    commitKey();
    keyField.blur();
}

async function submitKey(): Promise<void> {
    if (props.disabled) return;
    const fromAction = document.activeElement?.closest("[data-key-save]") !== null;
    commitKey();
    if (fromAction) {
        await nextTick();
        focusKeyInput();
    }
}

/** Esc 与“取消”：只取消本次密钥输入、恢复原值，阻止事件冒泡，绝不关闭设置窗口。 */
async function cancelKeyEdit(): Promise<void> {
    const fromAction = document.activeElement?.closest("[data-key-cancel]") !== null;
    keyField.reset();
    showKeyDraft.value = false;
    if (fromAction) {
        await nextTick();
        focusKeyInput();
    }
}

async function clearKey(): Promise<void> {
    if (props.disabled) return;
    const fromAction = document.activeElement?.closest("[data-key-clear]") !== null;
    keyField.reset();
    showKeyDraft.value = false;
    emit("clear-key");
    if (fromAction) {
        await nextTick();
        focusKeyInput();
    }
}

// ---- 接口地址、地区、格式与代理 ----
const ENDPOINT: Record<string, string> = {"openai-completions": "/chat/completions", "openai-responses": "/responses", "anthropic-messages": "/v1/messages", "google-generative-ai": "/models/<模型>:streamGenerateContent"};
const effectiveUrl = computed(() => props.provider.baseUrl ?? props.provider.templateBaseUrl ?? "");
const urlDraft = ref(effectiveUrl.value);
const urlField = draftField(() => effectiveUrl.value, urlDraft);
const urlProblem = ref("");
const validUrl = (value: string): boolean => {
    try {
        const parsed = new URL(value);
        return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch {
        return false;
    }
};
const overridden = computed(() => !blank.value && props.provider.baseUrl !== null && props.provider.baseUrl !== props.provider.templateBaseUrl && props.provider.region === null);
const requestUrl = computed(() => `${effectiveUrl.value.replace(/\/$/u, "")}${ENDPOINT[props.provider.api ?? ""] ?? ""}`);

function commitUrl(): void {
    if (unmounting || props.disabled) return;
    const value = urlDraft.value.trim();
    if (value === "") {
        urlProblem.value = "";
        urlDraft.value = effectiveUrl.value;
        return;
    }
    if (!validUrl(value)) {
        urlProblem.value = text("connection.url.invalid");
        return;
    }
    urlProblem.value = "";
    if (!urlField.claim(value)) return;
    emit("update", {baseUrl: !blank.value && value === props.provider.templateBaseUrl ? null : value});
}

function cancelUrlEdit(): void {
    urlField.reset();
    urlProblem.value = "";
}

const API_OPTIONS = [
    {value: "openai-completions", label: "OpenAI Chat Completions"},
    {value: "openai-responses", label: "OpenAI Responses"},
    {value: "anthropic-messages", label: "Anthropic Messages"},
    {value: "google-generative-ai", label: "Google Gemini"},
];
const apiLabel = computed(() => API_OPTIONS.find((option) => option.value === (props.provider.api ?? "openai-completions"))?.label ?? "OpenAI Chat Completions");
const regionOptions = computed(() => (props.template?.regions ?? []).map((region) => ({value: region.id, label: region.id === "global" || region.id === "cn" ? text(`connect.key.regions.${region.id}`) : region.id})));
const currentRegionLabel = computed(() => {
    if (regionOptions.value.length === 0) return "";
    const selectedRegion = props.provider.region ?? regionOptions.value[0]!.value;
    return regionOptions.value.find((item) => item.value === selectedRegion)?.label ?? "";
});

function changeApi(value: string): void {
    if (props.disabled) return;
    const api = value as NonNullable<ProviderPatch["api"]>;
    emit("update", {api: !blank.value && api === props.provider.templateApi ? null : api});
}

const proxyOptions = computed(() => (["app", "system", "custom", "direct"] as const).map((value) => ({value, label: text(`connection.proxy.modes.${value}`)})));
const choosingCustom = ref(false);
const proxyMode = computed(() => (choosingCustom.value ? "custom" : props.provider.proxy?.mode ?? "app"));
const proxyCurrent = computed(() => (props.provider.proxy?.mode === "custom" ? props.provider.proxy.url : ""));
const proxyDraft = ref(proxyCurrent.value);
const proxyField = draftField(() => proxyCurrent.value, proxyDraft);
const proxyProblem = ref("");
watch(() => props.provider.proxy, () => {
    choosingCustom.value = false;
});
function changeProxyMode(value: string): void {
    if (props.disabled) return;
    proxyProblem.value = "";
    if (value === "custom") {
        if (props.provider.proxy?.mode === "custom") return;
        choosingCustom.value = true;
        wantProxyFocus = true;
        return;
    }
    choosingCustom.value = false;
    emit("update", {proxy: value === "app" ? null : {mode: value as "system" | "direct"}});
}
let wantProxyFocus = false;
function proxyInputMounted(): void {
    if (!wantProxyFocus) return;
    wantProxyFocus = false;
    requestAnimationFrame(() => document.getElementById(`${id}-proxy`)?.focus());
}
function commitProxy(): void {
    if (unmounting || props.disabled) return;
    const value = proxyDraft.value.trim();
    if (value === "") {
        proxyProblem.value = "";
        proxyDraft.value = proxyCurrent.value;
        return;
    }
    if (!isCustomProxyAddress(value)) {
        proxyProblem.value = text("connection.proxy.invalid");
        return;
    }
    proxyProblem.value = "";
    if (!proxyField.claim(value)) return;
    emit("update", {proxy: {mode: "custom", url: value}});
}

// ---- 协议检测 ----
const detecting = computed(() => props.detect.status === "running");
function startDetect(): void {
    if (props.disabled) return;
    commitUrl();
    if (urlProblem.value !== "") {
        document.getElementById(`${id}-url`)?.focus();
        return;
    }
    emit("detect");
}
async function detectWith(model: string): Promise<void> {
    if (props.disabled) return;
    emit("detect", model);
    await nextTick();
    document.getElementById(`${id}-detect`)?.focus();
}

const authOptions = computed(() => [
    {value: "default", label: text("connection.auth.default")},
    {value: "bearer", label: text("connection.auth.bearer")},
    {value: "none", label: text("connection.auth.none")},
]);

watch(() => props.disabled, (off) => {
    if (!off) return;
    keyField.reset();
    showKeyDraft.value = false;
    urlField.reset();
    urlProblem.value = "";
    proxyField.reset();
    proxyProblem.value = "";
    choosingCustom.value = false;
});

watch(() => props.resetToken, () => {
    keyField.reset();
    urlField.reset();
    urlProblem.value = "";
    proxyField.reset();
    proxyProblem.value = "";
    choosingCustom.value = false;
});

// ---- 1 行折叠摘要内容 ----
const summaryAuth = computed(() => {
    if (login.value !== null) {
        return login.value.account === null ? text("connection.summary.signedInNoAccount") : text("connection.summary.signedIn", {account: login.value.account});
    }
    if (keyless.value || props.provider.key.kind === "keyless") return text("connection.summary.keyless");
    if (props.provider.key.kind === "env") return text("connection.summary.env", {name: props.provider.key.name});
    if (props.provider.key.kind === "stored") return text("connection.summary.keyStored");
    return text("connection.summary.keyMissing");
});
const summaryHost = computed(() => effectiveUrl.value.replace(/^https?:\/\//u, ""));

// ---- 外部暴露方法 ----
async function focusKey(): Promise<void> {
    manualExpanded.value = true;
    await nextTick();
    const target = root.value?.querySelector<HTMLElement>("[data-key-input] input, input[data-key-input], [data-login-start], [data-login-cancel]");
    target?.focus();
    if (target instanceof HTMLInputElement) target.select();
}

async function openAdvanced(): Promise<void> {
    manualExpanded.value = true;
    advancedOpen.value = true;
    await nextTick();
    root.value?.querySelector<HTMLElement>("[data-provider-advanced]")?.scrollIntoView({block: "nearest"});
}

defineExpose({focusKey, openAdvanced});
</script>

<template>
    <section ref="root" class="provider-conn" :class="`provider-conn--${layout}`" :data-conn-open="expanded ? '' : undefined">
        <!-- 健康默认态：1 行可点击摘要，把垂直高度让给模型列表 -->
        <button
            v-if="!expanded"
            type="button"
            class="provider-conn__summary nb-ui-focus-ring"
            aria-expanded="false"
            data-conn-summary
            @click="expandFromSummary"
        >
            <span class="provider-conn__summary-items">
                <span class="provider-conn__summary-auth">{{ summaryAuth }}</span>
                <span v-if="login === null && summaryHost !== ''" class="provider-conn__summary-host">{{ summaryHost }}</span>
                <span v-if="login === null" class="provider-conn__summary-fmt">{{ apiLabel }}</span>
                <span v-if="currentRegionLabel !== ''" class="provider-conn__summary-meta">{{ currentRegionLabel }}</span>
                <span v-if="provider.proxy?.mode === 'custom'" class="provider-conn__summary-meta">{{ text("connection.summary.customProxy") }}</span>
            </span>
            <span class="provider-conn__summary-toggle">
                <span>{{ text("connection.expand") }}</span>
                <span class="i-lucide-chevron-down" aria-hidden="true" />
            </span>
        </button>

        <!-- 展开态：故障自动展开或手动点击展开 -->
        <div v-else class="provider-conn__panel" data-conn-expanded>
            <!-- 故障横幅：报错旁直接放“换一把”与“重新拉取” -->
            <div v-if="alertBanner !== null" class="provider-conn__alert" :class="`provider-conn__alert--${alertBanner.tone}`" role="alert" data-conn-alert>
                <span class="provider-conn__alert-main">
                    <span :class="alertBanner.tone === 'danger' ? 'i-lucide-circle-alert' : 'i-lucide-triangle-alert'" class="provider-conn__alert-icon" aria-hidden="true" />
                    <span data-source-problem>{{ alertBanner.message }}</span>
                </span>
                <span class="provider-conn__alert-actions">
                    <Button v-if="loginAlertAction !== null" size="xs" variant="secondary" icon-class="i-lucide-log-in" :disabled="disabled || loginBusy !== null" data-conn-relogin @click="emit('login')">{{ loginAlertAction }}</Button>
                    <Button v-if="login === null && !keyless" size="xs" variant="secondary" :disabled="disabled" data-conn-fix-key @click="focusKey">{{ text("connection.key.replace") }}</Button>
                    <Button v-if="keyReady" size="xs" variant="secondary" icon-class="i-lucide-refresh-cw" :disabled="disabled" data-conn-pull @click="emit('refresh-source')">{{ text("models.source.refresh") }}</Button>
                </span>
            </div>

            <!-- ChatGPT 登录型 -->
            <div v-if="login !== null" class="provider-conn__block" :data-login-state="login.state">
                <div class="provider-conn__row">
                    <span class="provider-conn__label">{{ text("connection.login.label") }}<InfoTip :text="text('connection.login.hint')" data-login-hint /></span>
                    <div class="provider-conn__field provider-conn__field--login">
                        <p class="provider-conn__login-status" aria-live="polite" data-login-status>
                            <template v-if="loginBusy === 'logout'">{{ text("connection.login.signingOut") }}</template>
                            <template v-else-if="login.state === 'signed-in'">{{ login.account === null ? text("connection.login.signedInNoAccount") : text("connection.login.signedIn", {account: login.account}) }}</template>
                            <template v-else-if="login.state === 'pending'">{{ text("connection.login.pending") }}</template>
                            <template v-else-if="login.state === 'expired'">{{ text("connection.login.expired") }}</template>
                            <template v-else>{{ text("connection.login.signedOut") }}</template>
                        </p>
                        <Button v-if="login.state === 'signed-in'" :id="`${id}-logout`" size="sm" variant="ghost" :disabled="disabled" :aria-busy="loginBusy === 'logout'" data-login-logout @click="logoutAction">{{ text("connection.login.logout") }}</Button>
                        <Button
                            v-else
                            :id="`${id}-login`"
                            size="sm"
                            :variant="login.state === 'pending' ? 'secondary' : 'primary'"
                            :icon-class="login.state === 'pending' ? 'i-lucide-square' : 'i-lucide-log-in'"
                            :disabled="disabled"
                            :aria-busy="loginBusy === 'login'"
                            :data-login-cancel="login.state === 'pending' ? '' : undefined"
                            :data-login-start="login.state === 'pending' ? undefined : ''"
                            @click="loginAction"
                        >{{ login.state === "pending" ? text("connection.login.cancel") : login.state === "expired" ? text("connection.login.relogin") : text("connection.login.start") }}</Button>
                    </div>
                </div>
                <p v-if="login.state === 'pending' && loginLink !== ''" class="provider-conn__hint"><a class="provider-conn__link nb-ui-focus-ring" :href="loginLink" target="_blank" rel="noopener noreferrer" data-login-link>{{ text("connection.login.reopen") }}</a></p>
                <p v-if="login.error !== null && login.state !== 'pending'" class="provider-conn__hint provider-conn__hint--error" role="alert" data-login-error>{{ text(`connection.login.errors.${login.error}`) }}</p>
                <p v-if="login.limited" class="provider-conn__hint provider-conn__hint--error" role="alert" data-login-limited>
                    {{ text("connection.login.limited") }}
                    <a class="provider-conn__link nb-ui-focus-ring" :href="USAGE_URL" target="_blank" rel="noopener noreferrer" data-login-usage>{{ text("connection.login.manageUsage") }}</a>
                </p>
                <p v-if="loginNotice !== ''" class="provider-conn__hint" role="status" data-login-notice>{{ loginNotice }}</p>
            </div>

            <!-- API 密钥行：常驻可贴、常驻“清除”，Esc 仅取消本次输入不关窗 -->
            <div v-else-if="!keyless" class="provider-conn__block">
                <div class="provider-conn__row">
                    <span class="provider-conn__label"><label :for="`${id}-key`">{{ text("connection.key.label") }}</label><InfoTip :text="text('connection.key.hint')" data-key-hint /></span>
                    <div ref="keyRow" class="provider-conn__field" data-key-row @focusout="onKeyRowFocusOut">
                        <span v-if="provider.key.kind === 'stored'" class="sr-only" data-key-stored>{{ text("connection.key.saved") }}</span>
                        <Input
                            :id="`${id}-key`"
                            v-model="keyDraft"
                            class="provider-conn__input-grow"
                            :type="keyDraft.startsWith('env:') || showKeyDraft ? 'text' : 'password'"
                            size="sm"
                            :placeholder="keyPlaceholder"
                            :invalid="keyProblem !== ''"
                            :disabled="disabled"
                            autocomplete="off"
                            :aria-describedby="keyProblem !== '' ? `${id}-key-problem` : undefined"
                            data-key-input
                            @focusin="keyField.focus"
                            @keydown.enter="submitKey"
                            @keydown.esc.prevent.stop="cancelKeyEdit"
                        />
                        <template v-if="keyDirty">
                            <Button size="sm" variant="primary" :disabled="disabled" data-key-save @mousedown.prevent @click="submitKey">{{ text("connection.key.save") }}</Button>
                            <Button size="sm" variant="ghost" data-key-cancel @mousedown.prevent @click="cancelKeyEdit">{{ text("connection.key.cancel") }}</Button>
                        </template>
                        <Tooltip v-if="keyDraft !== '' && !keyDraft.startsWith('env:')" :text="text(showKeyDraft ? 'connection.key.hide' : 'connection.key.show')">
                            <IconButton
                                size="xs"
                                :icon-class="showKeyDraft ? 'i-lucide-eye-off' : 'i-lucide-eye'"
                                :aria-label="text(showKeyDraft ? 'connection.key.hide' : 'connection.key.show')"
                                data-key-toggle-show
                                @mousedown.prevent
                                @click="showKeyDraft = !showKeyDraft"
                            />
                        </Tooltip>
                        <Button
                            v-if="keyHasSaved"
                            size="sm"
                            variant="danger-ghost"
                            :disabled="disabled"
                            data-key-clear
                            @mousedown.prevent
                            @click="clearKey"
                        >{{ text("connection.key.clear") }}</Button>
                    </div>
                </div>
                <p v-if="keyProblem !== ''" :id="`${id}-key-problem`" class="provider-conn__hint provider-conn__hint--error" role="alert" data-key-problem>{{ keyProblem }}</p>
                <p v-else-if="keyNote !== ''" class="provider-conn__hint">{{ keyNote }}</p>
            </div>

            <!-- 接口地址、地区与接口格式 + 检测协议 -->
            <template v-if="login === null">
                <div class="provider-conn__block">
                    <div class="provider-conn__row">
                        <span class="provider-conn__label"><label :for="`${id}-url`">{{ text("connection.url.label") }}</label><InfoTip :text="text('connection.url.hint', {url: requestUrl})" data-url-hint /></span>
                        <div class="provider-conn__field">
                            <Input
                                :id="`${id}-url`"
                                v-model="urlDraft"
                                class="provider-conn__input-grow"
                                size="sm"
                                :disabled="disabled"
                                :invalid="urlProblem !== ''"
                                :aria-describedby="urlProblem !== '' ? `${id}-url-problem` : undefined"
                                data-url-input
                                @focusin="urlField.focus"
                                @focusout="commitUrl(); urlField.blur()"
                                @keydown.enter="commitUrl"
                                @keydown.esc.prevent.stop="cancelUrlEdit"
                            />
                            <Button v-if="overridden" size="sm" variant="ghost" :disabled="disabled" data-url-restore @click="emit('update', {baseUrl: null})">{{ text("connection.url.restore") }}</Button>
                            <div v-if="regionOptions.length > 0" class="provider-conn__region">
                                <Select
                                    :model-value="provider.region ?? regionOptions[0]!.value"
                                    :options="regionOptions"
                                    size="sm"
                                    :disabled="disabled"
                                    :aria-label="text('connection.region.label')"
                                    data-region-select
                                    @update:model-value="(value: string) => emit('update', {region: value})"
                                />
                            </div>
                        </div>
                    </div>
                    <p v-if="urlProblem !== ''" :id="`${id}-url-problem`" class="provider-conn__hint provider-conn__hint--error" role="alert" data-url-problem>{{ urlProblem }}</p>
                </div>

                <div class="provider-conn__block">
                    <div class="provider-conn__row">
                        <span class="provider-conn__label">{{ text("connection.api.label") }}</span>
                        <div class="provider-conn__field">
                            <div class="provider-conn__select">
                                <Select :model-value="provider.api ?? 'openai-completions'" :options="API_OPTIONS" size="sm" :disabled="disabled" :aria-label="text('connection.api.label')" data-api-select @update:model-value="changeApi" />
                            </div>
                            <Button
                                :id="`${id}-detect`"
                                size="sm"
                                variant="secondary"
                                icon-class="i-lucide-radar"
                                :disabled="!detecting && (disabled || !keyReady)"
                                :data-api-detect-cancel="detecting ? '' : undefined"
                                :data-api-detect-start="detecting ? undefined : ''"
                                @click="detecting ? emit('cancel-detect') : startDetect()"
                            >{{ detecting ? text("connection.detect.cancel") : text("connection.detect.button") }}</Button>
                        </div>
                    </div>
                    <p v-if="!keyReady && !detecting" class="provider-conn__hint" data-api-detect-needs-key>{{ text("connection.detect.needsKey") }}</p>
                    <ApiDetectResults :state="detect" :connection="provider.connection" :disabled="disabled" @adopt="(api, connection) => emit('adopt', api, connection)" @detect="detectWith" />
                </div>
            </template>

            <!-- 底部：认证、代理与请求头（可折叠） + 收起按钮 -->
            <div class="provider-conn__foot">
                <button
                    type="button"
                    class="provider-conn__adv-trigger nb-ui-focus-ring"
                    :aria-expanded="advancedOpen"
                    data-provider-advanced
                    @click="advancedOpen = !advancedOpen"
                >
                    <span :class="advancedOpen ? 'i-lucide-chevron-down' : 'i-lucide-chevron-right'" aria-hidden="true" />
                    <span>{{ login === null ? text("connection.advancedSection") : text("connection.advancedSectionLogin") }}</span>
                </button>
                <Button v-if="!needsAttention" size="xs" variant="ghost" icon-class="i-lucide-chevron-up" data-conn-collapse @click="collapseFromButton">{{ text("connection.collapse") }}</Button>
            </div>

            <Collapsible :open="advancedOpen">
                <div class="provider-conn__adv">
                    <div v-if="login === null" class="provider-conn__row">
                        <span class="provider-conn__label">{{ text("connection.auth.label") }}<InfoTip :text="text('connection.auth.hint')" data-auth-hint /></span>
                        <div class="provider-conn__field">
                            <div class="provider-conn__select">
                                <Select :model-value="provider.auth" :options="authOptions" size="sm" :disabled="disabled" :aria-label="text('connection.auth.label')" @update:model-value="(value: string) => emit('update', {auth: value as ProviderPatch['auth']})" />
                            </div>
                        </div>
                    </div>

                    <div class="provider-conn__block">
                        <div class="provider-conn__row">
                            <span class="provider-conn__label">{{ text("connection.proxy.label") }}</span>
                            <div class="provider-conn__field">
                                <div class="provider-conn__select">
                                    <Select :model-value="proxyMode" :options="proxyOptions" size="sm" :disabled="disabled" :aria-label="text('connection.proxy.label')" data-proxy-select @update:model-value="changeProxyMode" />
                                </div>
                            </div>
                        </div>
                        <Collapsible :open="proxyMode === 'custom'">
                            <div class="provider-conn__row provider-conn__row--nested">
                                <label class="provider-conn__label" :for="`${id}-proxy`">{{ text("connection.proxy.url") }}</label>
                                <div class="provider-conn__field">
                                    <Input
                                        :id="`${id}-proxy`"
                                        v-model="proxyDraft"
                                        class="provider-conn__input-grow"
                                        size="sm"
                                        :placeholder="text('connection.proxy.placeholder')"
                                        :disabled="disabled"
                                        :invalid="proxyProblem !== ''"
                                        :aria-describedby="proxyProblem !== '' ? `${id}-proxy-problem` : undefined"
                                        data-proxy-input
                                        @vue:mounted="proxyInputMounted"
                                        @focusin="proxyField.focus"
                                        @focusout="commitProxy(); proxyField.blur()"
                                        @keydown.enter="commitProxy"
                                        @keydown.esc.prevent.stop="proxyField.reset(); proxyProblem = ''"
                                    />
                                </div>
                            </div>
                        </Collapsible>
                        <p v-if="proxyProblem !== ''" :id="`${id}-proxy-problem`" class="provider-conn__hint provider-conn__hint--error" role="alert" data-proxy-problem>{{ proxyProblem }}</p>
                    </div>

                    <div v-if="login === null" class="provider-conn__row provider-conn__row--top">
                        <span class="provider-conn__label">{{ text("connection.headers.label") }}<InfoTip :text="text('connection.headers.hint')" data-headers-hint /></span>
                        <div class="provider-conn__field provider-conn__field--wide">
                            <HeadersEditor :key="resetToken" :headers="provider.headers" :disabled="disabled" @commit="(headers) => emit('update', {headers})" />
                        </div>
                    </div>

                    <div class="provider-conn__block">
                        <div class="provider-conn__row" data-source-status>
                            <span class="provider-conn__label">{{ text("models.source.title") }}</span>
                            <div class="provider-conn__field provider-conn__field--source">
                                <p class="provider-conn__source-text" :class="{'provider-conn__hint--error': sourceLine.error}" aria-live="polite">{{ sourceLine.text }}</p>
                                <Button size="sm" variant="secondary" :disabled="disabled || !keyReady" data-source-refresh @click="emit('refresh-source')">{{ text("models.source.refresh") }}</Button>
                            </div>
                        </div>
                        <p v-if="!keyReady" class="provider-conn__hint" data-source-needs-key>{{ login === null ? text("models.source.needsKey") : text("models.source.needsLogin") }}</p>
                        <p v-if="sourceError !== ''" class="provider-conn__hint provider-conn__hint--error" role="alert" data-source-error>{{ sourceError }}</p>
                    </div>
                </div>
            </Collapsible>
        </div>
    </section>
</template>

<style scoped>
.provider-conn {
    flex: none;
}

/* 健康默认态：融入服务商身份层的安静行内副标题条（零边框、零嵌套白卡片），悬停浮出轻圆角底提示可展开。 */
.provider-conn__summary {
    display: flex;
    width: 100%;
    min-height: 26px;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    padding: 2px 6px 2px 2px;
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.provider-conn--a .provider-conn__summary {
    width: calc(100% + 12px);
    margin-inline: -6px;
    padding: 2px 6px;
}

.provider-conn__summary:hover {
    background: color-mix(in srgb, var(--text-main) 5%, transparent);
}

.provider-conn__summary-items {
    display: flex;
    min-width: 0;
    flex: 1;
    align-items: center;
    gap: 10px;
    overflow: hidden;
    font-size: var(--text-xs);
    line-height: 18px;
    color: var(--text-muted);
}

.provider-conn__summary-auth {
    flex: none;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-secondary);
    white-space: nowrap;
}

.provider-conn__summary-host {
    min-width: 0;
    overflow: hidden;
    font-family: var(--font-mono);
    text-overflow: ellipsis;
    white-space: nowrap;
    color: color-mix(in srgb, var(--text-muted) 86%, transparent);
}

.provider-conn__summary-fmt,
.provider-conn__summary-meta {
    flex: none;
    white-space: nowrap;
    color: color-mix(in srgb, var(--text-muted) 82%, transparent);
}

.provider-conn__summary-toggle {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: var(--space-1);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-muted);
    white-space: nowrap;
    transition: color var(--motion-fast) var(--ease-layout);
}

.provider-conn__summary:hover .provider-conn__summary-toggle,
.provider-conn__summary:focus-visible .provider-conn__summary-toggle {
    color: var(--accent-text);
}

/* 展开态：画法乙直接是标准 SettingsGroup 暖白分组卡；画法甲已在暖白大卡内部，改用柔和浅底色区块，避免卡里套卡。 */
.provider-conn__panel {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    margin-top: var(--space-2);
    padding: 14px var(--space-5);
    border-radius: var(--radius-panel);
    background: var(--panel-surface);
    box-shadow: 0 0 0 var(--border-w) var(--divider), 0 1px 3px color-mix(in srgb, var(--shadow-color) 9%, transparent);
}

.provider-conn--a .provider-conn__panel {
    margin-top: var(--space-2);
    padding: 12px 14px;
    border-radius: calc(var(--radius-panel) - 4px);
    background: color-mix(in srgb, var(--bg-sidebar) 56%, var(--panel-surface));
    box-shadow: 0 0 0 var(--border-w) color-mix(in srgb, var(--divider) 85%, transparent);
}

.provider-conn__alert {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2) var(--space-3);
    padding: var(--space-2) var(--space-3);
    border: var(--border-w) solid color-mix(in srgb, var(--conn-alert-color) 32%, transparent);
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--conn-alert-color) 10%, transparent);
    font-size: var(--text-xs);
    line-height: 18px;
    color: var(--text-main);
    user-select: text;
}

.provider-conn__alert--danger {
    --conn-alert-color: var(--status-danger);
}

.provider-conn__alert--warning {
    --conn-alert-color: var(--status-warning);
}

.provider-conn__alert-main {
    display: flex;
    min-width: 0;
    flex: 1 1 200px;
    align-items: center;
    gap: var(--space-2);
}

.provider-conn__alert-icon {
    flex: none;
    font-size: 14px;
    color: var(--conn-alert-color);
}

.provider-conn__alert-actions {
    display: flex;
    flex: none;
    align-items: center;
    gap: var(--space-2);
}

.provider-conn__block {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
}

.provider-conn__row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-4);
    font-size: var(--text-sm);
}

.provider-conn__row--nested {
    margin-top: var(--space-2);
}

.provider-conn__row--top {
    align-items: flex-start;
}

.provider-conn__label {
    display: inline-flex;
    width: 108px;
    flex: none;
    align-items: center;
    gap: 2px;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    white-space: nowrap;
    color: var(--text-secondary);
    user-select: none;
}

.provider-conn__row--top > .provider-conn__label {
    padding-top: 6px;
}

.provider-conn__field {
    display: flex;
    min-width: 0;
    flex: 1 1 240px;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
}

.provider-conn__field--login,
.provider-conn__field--source {
    justify-content: space-between;
}

.provider-conn__field--wide > * {
    flex: 1;
}

.provider-conn__input-grow {
    min-width: 160px;
    flex: 1;
}

.provider-conn__select {
    width: 240px;
    max-width: 100%;
    min-width: 160px;
    flex: 0 1 240px;
}

.provider-conn__region {
    width: 132px;
    max-width: 100%;
    min-width: 0;
    flex: none;
}

.provider-conn__login-status,
.provider-conn__source-text {
    min-width: 0;
    flex: 1 1 180px;
    margin: 0;
    font-size: var(--text-xs);
    line-height: 18px;
    color: var(--text-secondary);
    overflow-wrap: anywhere;
    user-select: text;
}

.provider-conn__hint {
    margin: 0;
    padding-left: calc(108px + var(--space-4));
    font-size: var(--text-xs);
    line-height: 18px;
    color: var(--text-muted);
    user-select: text;
}

.provider-conn__hint--error {
    color: var(--status-danger);
}

.provider-conn__link {
    color: var(--accent-text);
    text-decoration: underline;
    text-underline-offset: 2px;
}

.provider-conn__foot {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    padding-top: var(--space-1);
}

.provider-conn__adv-trigger {
    display: inline-flex;
    height: 24px;
    align-items: center;
    gap: var(--space-1);
    padding: 0 var(--space-2) 0 0;
    border: 0;
    border-radius: var(--radius-inline);
    background: transparent;
    font: inherit;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-secondary);
    cursor: pointer;
    transition: color var(--motion-fast) var(--ease-layout);
}

.provider-conn__adv-trigger:hover {
    color: var(--text-main);
}

.provider-conn__adv {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    padding-top: var(--space-2);
}

.sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
}

@container (max-width: 520px) {
    .provider-conn__summary-fmt,
    .provider-conn__summary-meta {
        display: none;
    }

    .provider-conn__hint {
        padding-left: 0;
    }
}
</style>
