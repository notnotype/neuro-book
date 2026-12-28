<script setup lang="ts">
import type {SnapshotProvider, Template} from "@notnotype/nb-models/contract";
import {Button, Collapsible, IconButton, InfoTip, Input, Select, Tooltip} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, nextTick, onBeforeUnmount, ref, useId, watch} from "vue";

import {isCustomProxyAddress} from "nbook/plugins/network/shared/contracts";
import {fullTime} from "nbook/shared/short-time";

import type {CheckState} from "../models-store";
import {readModelsPolishVariant} from "../polish-variant";
import type {ModelsPolishVariant} from "../polish-variant";
import {isProviderKeyReady, providerNeedsConnectionAttention, providerStatusOf} from "../provider-status";
import {useModelsText} from "../text";
import ApiDetectResults from "./ApiDetectResults.vue";
import type {ApiDetectState} from "./ApiDetectResults.vue";
import HeadersEditor from "./HeadersEditor.vue";

/**
 * 服务商连接区（同名 .md，docs/specs/models/settings-pages.md 输出 4、5、20、21、23）：
 * 支持评审期双方案（`?variant=a` 缺省 / `?variant=b`）：
 * - 平时态：方案 A 零副行，由头部“连接设置”触发；方案 B 呈现 1 张 40px 安静人话状态条，不暴露裸网址、协议或打码密钥。
 * - 展开/故障态：统一 2 列严丝合缝对齐表单，清除/保存/取消/眼睛落进密钥框尾，还原落进地址框尾，接口格式与检测协议合框；
 *   认证、代理、请求头与模型名单直接呈现实时值（方案 A 横向实时属性条，方案 B 纵向键值行），点哪项改哪项。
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

type AttrKey = "auth" | "proxy" | "headers";

const props = withDefaults(defineProps<{
    provider: SnapshotProvider;
    template?: Template | null;
    checks?: ReadonlyMap<string, CheckState>;
    disabled?: boolean;
    resetToken?: number;
    sourceError?: string;
    detect?: ApiDetectState;
    loginLink?: string;
    loginNotice?: string;
    loginBusy?: "login" | "logout" | null;
    /** 界面画法：`"a"` 缺省（头部入口 + 横向实时属性条）；`"b"`（人话状态卡 + 纵向键值行）。 */
    variant?: ModelsPolishVariant;
    /** 方案 A 下由头部承载收起态触发按钮，本组件收起时不渲染额外行。 */
    hideSummary?: boolean;
}>(), {
    template: null,
    checks: () => new Map(),
    disabled: false,
    resetToken: 0,
    sourceError: "",
    detect: () => ({status: "idle"}),
    loginLink: "",
    loginNotice: "",
    loginBusy: null,
    variant: () => readModelsPolishVariant(),
    hideSummary: false,
});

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
    (e: "state-change", state: {readonly open: boolean; readonly canCollapse: boolean}): void;
    (e: "focus-summary"): void;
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
const activeAttr = ref<AttrKey | null>(null);
watch([() => props.provider.id, needsAttention], ([providerId, troubled], [prevId, was]) => {
    if (providerId !== prevId) {
        manualExpanded.value = null;
        activeAttr.value = null;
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
const canCollapse = computed(() => !needsAttention.value);

watch([expanded, canCollapse], ([open, collapsible]) => {
    emit("state-change", {open, canCollapse: collapsible});
}, {immediate: true});

async function focusFirstExpandedControl(): Promise<void> {
    await nextTick();
    const target = root.value?.querySelector<HTMLElement>(
        "[data-key-input] input, input[data-key-input], [data-login-start], [data-login-logout], [data-login-cancel], [data-url-input] input, input[data-url-input], [data-conn-attr], [data-conn-collapse]",
    );
    target?.focus();
}

async function expandFromSummary(): Promise<void> {
    manualExpanded.value = true;
    await focusFirstExpandedControl();
}

async function collapseFromButton(): Promise<void> {
    if (!canCollapse.value) return;
    manualExpanded.value = false;
    activeAttr.value = null;
    await nextTick();
    if (props.hideSummary) emit("focus-summary");
    else root.value?.querySelector<HTMLElement>("[data-conn-summary]")?.focus();
}

async function toggleFromHeader(): Promise<void> {
    if (expanded.value) await collapseFromButton();
    else await expandFromSummary();
}

// ---- 接法识别（密钥 / 环境变量 / ChatGPT 账号 / 本机免密钥）----
const accessKind = computed<"login" | "keyless" | "env" | "apiKey">(() => {
    if (login.value !== null) return "login";
    if (keyless.value || props.provider.key.kind === "keyless") return "keyless";
    if (props.provider.key.kind === "env") return "env";
    return "apiKey";
});

const accessIcon = computed(() => {
    if (accessKind.value === "login") return "i-lucide-user-round-check";
    if (accessKind.value === "keyless") return "i-lucide-cpu";
    return "i-lucide-key-round";
});

const cardTitle = computed(() => text(`connection.cardTitle.${accessKind.value}`));

// 方案 B 平时态的一句人话状态：讲清接法与健康态，绝不裸排网址、协议或打码密钥。
const plainSummaryText = computed(() => {
    if (login.value !== null) {
        return login.value.account === null
            ? text("connection.plain.signedInNoAccount")
            : text("connection.plain.signedIn", {account: login.value.account});
    }
    if (keyless.value || props.provider.key.kind === "keyless") return text("connection.plain.keyless");
    if (props.provider.key.kind === "env") return text("connection.plain.env", {name: props.provider.key.name});
    return props.provider.proxy?.mode === "custom" ? text("connection.plain.storedProxy") : text("connection.plain.stored");
});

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

/** 故障条文案：优先展示拉取失败 / 未受理原因，其次非登录型的环境变量/密钥问题（登录本身的失效、未登录与额度用完直接落在下方账号行，不重复两遍）。 */
const alertBanner = computed((): {tone: "danger" | "warning"; message: string} | null => {
    if (props.sourceError !== "") return {tone: "danger", message: props.sourceError};
    if (sourceLine.value.error) return {tone: "danger", message: sourceLine.value.text};
    if (props.provider.key.kind === "env" && !props.provider.key.found) return {tone: "danger", message: text("connection.key.envMissing", {name: props.provider.key.name})};
    if (login.value !== null) return null;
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
const urlRow = ref<HTMLElement | null>(null);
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
 * 焦点离开整条密钥框（含框尾的眼睛、保存、取消、清除）才提交：
 * Tab 顺序经过框内操作不提前提交、不丢焦点；切去别的家或组件正在卸载时不自动保存，也不把草稿带到别家。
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

function onKeyEnter(event: KeyboardEvent): void {
    if (event.target instanceof HTMLInputElement) void submitKey();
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

function onUrlRowFocusOut(event: FocusEvent): void {
    if (unmounting || props.disabled) return;
    const next = event.relatedTarget;
    if (next instanceof Node && urlRow.value?.contains(next) === true) return;
    commitUrl();
    urlField.blur();
}

function onUrlEnter(event: KeyboardEvent): void {
    if (event.target instanceof HTMLInputElement) commitUrl();
}

function restoreUrl(): void {
    if (props.disabled) return;
    urlProblem.value = "";
    emit("update", {baseUrl: null});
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
const regionOptions = computed(() => (props.template?.regions ?? []).map((region) => ({value: region.id, label: region.id === "global" || region.id === "cn" ? text(`connect.key.regions.${region.id}`) : region.id})));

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

// ---- 认证、代理与请求头的实时值摘要（无需展开折叠区即可直接看见）----
const authSummary = computed(() => authOptions.value.find((option) => option.value === props.provider.auth)?.label ?? text("connection.auth.default"));
const proxySummary = computed(() => {
    if (proxyMode.value === "custom" && proxyCurrent.value !== "") return proxyCurrent.value.replace(/^https?:\/\//u, "");
    return proxyOptions.value.find((option) => option.value === proxyMode.value)?.label ?? text("connection.proxy.modes.app");
});
const headersCount = computed(() => Object.keys(props.provider.headers).length);
const headersSummary = computed(() => (headersCount.value === 0 ? text("connection.headers.none") : text("connection.headers.count", {count: headersCount.value})));

function toggleAttr(key: AttrKey): void {
    activeAttr.value = activeAttr.value === key ? null : key;
}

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
    activeAttr.value = login.value === null ? "auth" : "proxy";
    await nextTick();
    root.value?.querySelector<HTMLElement>("[data-conn-attrs]")?.scrollIntoView({block: "nearest"});
}

defineExpose({focusKey, openAdvanced, toggleFromHeader});
</script>

<template>
    <section
        v-if="expanded || !(variant === 'a' && hideSummary)"
        ref="root"
        class="provider-conn"
        :class="`provider-conn--${variant}`"
        :data-conn-open="expanded ? '' : undefined"
        :data-conn-variant="variant"
    >
        <!-- 健康默认态（方案 B 或独立预览）：1 张 40px 安静人话状态条，不裸排地址、协议与打码密钥 -->
        <button
            v-if="!expanded"
            type="button"
            class="provider-conn__plain-card nb-ui-focus-ring"
            aria-expanded="false"
            data-conn-summary
            @click="expandFromSummary"
        >
            <span class="provider-conn__plain-left">
                <span class="provider-conn__plain-badge" aria-hidden="true">
                    <span :class="accessIcon" class="provider-conn__plain-badge-icon" />
                </span>
                <span class="provider-conn__plain-text">{{ plainSummaryText }}</span>
            </span>
            <span class="provider-conn__plain-action">
                <span>{{ text("connection.edit") }}</span>
                <span class="i-lucide-chevron-right provider-conn__plain-chevron" aria-hidden="true" />
            </span>
        </button>

        <!-- 展开态：故障自动展开或手动点击展开 -->
        <div v-else class="provider-conn__panel" data-conn-expanded>
            <!-- 展开卡抬头：标明接入方式；方案 B 或无头部按钮时右端给“完成 / 收起” -->
            <div class="provider-conn__head">
                <span class="provider-conn__head-title">
                    <span :class="accessIcon" class="provider-conn__head-icon" aria-hidden="true" />
                    <span>{{ cardTitle }}</span>
                </span>
                <Button
                    v-if="canCollapse && !(variant === 'a' && hideSummary)"
                    size="xs"
                    variant="ghost"
                    data-conn-collapse
                    @click="collapseFromButton"
                >{{ variant === "b" ? text("connection.done") : text("connection.collapse") }}</Button>
            </div>

            <!-- 故障横幅：报错旁直接放“换一把 / 重新登录”与“重新拉取” -->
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

            <!-- 核心连接表单：严格 2 列对齐网格，所有框左右两端 0px 对齐 -->
            <div class="provider-conn__form">
                <!-- ChatGPT 登录型 -->
                <div v-if="login !== null" class="provider-conn__block" :data-login-state="login.state">
                    <div class="provider-conn__grid-row">
                        <span class="provider-conn__label">{{ text("connection.login.label") }}<InfoTip :text="text('connection.login.hint')" data-login-hint /></span>
                        <div class="provider-conn__field provider-conn__field--login">
                            <p class="provider-conn__login-status" :class="{'provider-conn__login-status--danger': login.state === 'expired'}" aria-live="polite" data-login-status>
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

                <!-- API 密钥行：眼睛、保存、取消、清除全部放进密钥框尾 #trailing，框左右两端与下方严格对齐 -->
                <div v-else-if="!keyless" class="provider-conn__block">
                    <div class="provider-conn__grid-row">
                        <span class="provider-conn__label"><label :for="`${id}-key`">{{ text("connection.key.label") }}</label><InfoTip :text="text('connection.key.hint')" data-key-hint /></span>
                        <div ref="keyRow" class="provider-conn__control-slot" data-key-row @focusout="onKeyRowFocusOut">
                            <span v-if="provider.key.kind === 'stored'" class="sr-only" data-key-stored>{{ text("connection.key.saved") }}</span>
                            <Input
                                :id="`${id}-key`"
                                v-model="keyDraft"
                                :type="keyDraft.startsWith('env:') || showKeyDraft ? 'text' : 'password'"
                                size="sm"
                                :placeholder="keyPlaceholder"
                                :invalid="keyProblem !== ''"
                                :disabled="disabled"
                                autocomplete="off"
                                :aria-describedby="keyProblem !== '' ? `${id}-key-problem` : undefined"
                                data-key-input
                                @focusin="keyField.focus"
                                @keydown.enter="onKeyEnter"
                                @keydown.esc.prevent.stop="cancelKeyEdit"
                            >
                                <template #trailing>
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
                                    <template v-if="keyDirty">
                                        <button
                                            type="button"
                                            class="provider-conn__infield-btn provider-conn__infield-btn--primary nb-ui-focus-ring"
                                            :disabled="disabled"
                                            data-key-save
                                            @mousedown.prevent
                                            @click="submitKey"
                                        >{{ text("connection.key.save") }}</button>
                                        <button
                                            type="button"
                                            class="provider-conn__infield-btn nb-ui-focus-ring"
                                            data-key-cancel
                                            @mousedown.prevent
                                            @click="cancelKeyEdit"
                                        >{{ text("connection.key.cancel") }}</button>
                                    </template>
                                    <button
                                        v-if="keyHasSaved"
                                        type="button"
                                        class="provider-conn__infield-btn provider-conn__infield-btn--danger nb-ui-focus-ring"
                                        :disabled="disabled"
                                        data-key-clear
                                        @mousedown.prevent
                                        @click="clearKey"
                                    >{{ text("connection.key.clear") }}</button>
                                </template>
                            </Input>
                        </div>
                    </div>
                    <p v-if="keyProblem !== ''" :id="`${id}-key-problem`" class="provider-conn__hint provider-conn__hint--error" role="alert" data-key-problem>{{ keyProblem }}</p>
                    <p v-else-if="keyNote !== ''" class="provider-conn__hint">{{ keyNote }}</p>
                </div>

                <!-- 接口地址（还原放进框尾）、地区（独立满宽行）、接口格式 + 检测协议（合框对齐） -->
                <template v-if="login === null">
                    <div class="provider-conn__block">
                        <div class="provider-conn__grid-row">
                            <span class="provider-conn__label"><label :for="`${id}-url`">{{ text("connection.url.label") }}</label><InfoTip :text="text('connection.url.hint', {url: requestUrl})" data-url-hint /></span>
                            <div ref="urlRow" class="provider-conn__control-slot" @focusout="onUrlRowFocusOut">
                                <Input
                                    :id="`${id}-url`"
                                    v-model="urlDraft"
                                    size="sm"
                                    :disabled="disabled"
                                    :invalid="urlProblem !== ''"
                                    :aria-describedby="urlProblem !== '' ? `${id}-url-problem` : undefined"
                                    data-url-input
                                    @focusin="urlField.focus"
                                    @keydown.enter="onUrlEnter"
                                    @keydown.esc.prevent.stop="cancelUrlEdit"
                                >
                                    <template v-if="overridden" #trailing>
                                        <button
                                            type="button"
                                            class="provider-conn__infield-btn nb-ui-focus-ring"
                                            :disabled="disabled"
                                            data-url-restore
                                            @mousedown.prevent
                                            @click="restoreUrl"
                                        >{{ text("connection.url.restore") }}</button>
                                    </template>
                                </Input>
                            </div>
                        </div>
                        <p v-if="urlProblem !== ''" :id="`${id}-url-problem`" class="provider-conn__hint provider-conn__hint--error" role="alert" data-url-problem>{{ urlProblem }}</p>
                    </div>

                    <div v-if="regionOptions.length > 0" class="provider-conn__block">
                        <div class="provider-conn__grid-row">
                            <span class="provider-conn__label">{{ text("connection.region.label") }}</span>
                            <div class="provider-conn__control-slot">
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

                    <div class="provider-conn__block">
                        <div class="provider-conn__grid-row">
                            <span class="provider-conn__label">{{ text("connection.api.label") }}</span>
                            <div class="provider-conn__control-slot">
                                <div class="provider-conn__combo nb-ui-control" :class="{'provider-conn__combo--disabled': disabled}" data-form-control-frame>
                                    <Select
                                        class="provider-conn__combo-select"
                                        :model-value="provider.api ?? 'openai-completions'"
                                        :options="API_OPTIONS"
                                        size="sm"
                                        :disabled="disabled"
                                        :aria-label="text('connection.api.label')"
                                        data-api-select
                                        @update:model-value="changeApi"
                                    />
                                    <span class="provider-conn__combo-sep" aria-hidden="true" />
                                    <button
                                        :id="`${id}-detect`"
                                        type="button"
                                        class="provider-conn__combo-action nb-ui-focus-ring"
                                        :class="{'provider-conn__combo-action--running': detecting}"
                                        :disabled="!detecting && (disabled || !keyReady)"
                                        :data-api-detect-cancel="detecting ? '' : undefined"
                                        :data-api-detect-start="detecting ? undefined : ''"
                                        @click="detecting ? emit('cancel-detect') : startDetect()"
                                    >
                                        <span :class="detecting ? 'i-lucide-square' : 'i-lucide-radar'" class="provider-conn__combo-action-icon" aria-hidden="true" />
                                        <span>{{ detecting ? text("connection.detect.cancel") : text("connection.detect.button") }}</span>
                                    </button>
                                </div>
                            </div>
                        </div>
                        <p v-if="!keyReady && !detecting" class="provider-conn__hint" data-api-detect-needs-key>{{ text("connection.detect.needsKey") }}</p>
                        <ApiDetectResults :state="detect" :connection="provider.connection" :disabled="disabled" @adopt="(api, connection) => emit('adopt', api, connection)" @detect="detectWith" />
                    </div>
                </template>
            </div>

            <!-- 第 5 处 · 方案 A：横向实时属性条（不点开就能看见各项当前值，点哪项在下方原地展开那一项） -->
            <div v-if="variant === 'a'" class="provider-conn__attrs-a" data-conn-attrs>
                <div class="provider-conn__strip">
                    <button
                        v-if="login === null"
                        type="button"
                        class="provider-conn__attr-pill nb-ui-focus-ring"
                        :class="{'provider-conn__attr-pill--active': activeAttr === 'auth'}"
                        :aria-expanded="activeAttr === 'auth' ? 'true' : 'false'"
                        data-conn-attr="auth"
                        @click="toggleAttr('auth')"
                    >
                        <span class="provider-conn__attr-k">{{ text("connection.auth.shortLabel") }}</span>
                        <span class="provider-conn__attr-v">{{ authSummary }}</span>
                        <span :class="activeAttr === 'auth' ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'" class="provider-conn__attr-caret" aria-hidden="true" />
                    </button>

                    <button
                        type="button"
                        class="provider-conn__attr-pill nb-ui-focus-ring"
                        :class="{'provider-conn__attr-pill--active': activeAttr === 'proxy'}"
                        :aria-expanded="activeAttr === 'proxy' ? 'true' : 'false'"
                        data-conn-attr="proxy"
                        @click="toggleAttr('proxy')"
                    >
                        <span class="provider-conn__attr-k">{{ text("connection.proxy.label") }}</span>
                        <span class="provider-conn__attr-v">{{ proxySummary }}</span>
                        <span :class="activeAttr === 'proxy' ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'" class="provider-conn__attr-caret" aria-hidden="true" />
                    </button>

                    <button
                        v-if="login === null"
                        type="button"
                        class="provider-conn__attr-pill nb-ui-focus-ring"
                        :class="{'provider-conn__attr-pill--active': activeAttr === 'headers'}"
                        :aria-expanded="activeAttr === 'headers' ? 'true' : 'false'"
                        data-conn-attr="headers"
                        @click="toggleAttr('headers')"
                    >
                        <span class="provider-conn__attr-k">{{ text("connection.headers.label") }}</span>
                        <span class="provider-conn__attr-v">{{ headersSummary }}</span>
                        <span :class="activeAttr === 'headers' ? 'i-lucide-chevron-up' : 'i-lucide-chevron-down'" class="provider-conn__attr-caret" aria-hidden="true" />
                    </button>
                </div>

                <!-- 模型名单独立占一行：左对齐标签与状态，右对齐重新拉取，避免长文案折行悬空。 -->
                <div class="provider-conn__strip-source" data-source-status>
                    <span class="provider-conn__strip-source-main">
                        <span class="provider-conn__strip-source-k">{{ text("models.source.title") }}</span>
                        <span class="provider-conn__strip-source-text" :class="{'provider-conn__hint--error': sourceLine.error}" aria-live="polite">{{ sourceLine.text }}</span>
                    </span>
                    <button
                        type="button"
                        class="provider-conn__strip-refresh nb-ui-focus-ring"
                        :disabled="disabled || !keyReady"
                        data-source-refresh
                        @click="emit('refresh-source')"
                    >
                        <span class="i-lucide-refresh-cw provider-conn__strip-refresh-icon" aria-hidden="true" />
                        <span>{{ text("models.source.refresh") }}</span>
                    </button>
                </div>

                <p v-if="!keyReady" class="provider-conn__strip-note" data-source-needs-key>{{ login === null ? text("models.source.needsKey") : text("models.source.needsLogin") }}</p>
                <p v-if="sourceError !== ''" class="provider-conn__strip-note provider-conn__hint--error" role="alert" data-source-error>{{ sourceError }}</p>

                <!-- 点中哪项就在条下方原地展开那一项，仍守 92px + 1fr 对齐网格 -->
                <div v-if="activeAttr !== null" class="provider-conn__attr-editor" :data-conn-attr-editor="activeAttr">
                    <div v-if="activeAttr === 'auth' && login === null" class="provider-conn__grid-row">
                        <span class="provider-conn__label">{{ text("connection.auth.label") }}<InfoTip :text="text('connection.auth.hint')" data-auth-hint /></span>
                        <div class="provider-conn__control-slot">
                            <Select :model-value="provider.auth" :options="authOptions" size="sm" :disabled="disabled" :aria-label="text('connection.auth.label')" data-auth-select @update:model-value="(value: string) => emit('update', {auth: value as ProviderPatch['auth']})" />
                        </div>
                    </div>

                    <div v-else-if="activeAttr === 'proxy'" class="provider-conn__block">
                        <div class="provider-conn__grid-row">
                            <span class="provider-conn__label">{{ text("connection.proxy.label") }}</span>
                            <div class="provider-conn__control-slot">
                                <Select :model-value="proxyMode" :options="proxyOptions" size="sm" :disabled="disabled" :aria-label="text('connection.proxy.label')" data-proxy-select @update:model-value="changeProxyMode" />
                            </div>
                        </div>
                        <Collapsible :open="proxyMode === 'custom'">
                            <div class="provider-conn__grid-row provider-conn__row--nested">
                                <label class="provider-conn__label" :for="`${id}-proxy`">{{ text("connection.proxy.url") }}</label>
                                <div class="provider-conn__control-slot">
                                    <Input
                                        :id="`${id}-proxy`"
                                        v-model="proxyDraft"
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

                    <div v-else-if="activeAttr === 'headers' && login === null" class="provider-conn__grid-row provider-conn__grid-row--top">
                        <span class="provider-conn__label">{{ text("connection.headers.label") }}<InfoTip :text="text('connection.headers.hint')" data-headers-hint /></span>
                        <div class="provider-conn__control-slot">
                            <HeadersEditor :key="resetToken" :headers="provider.headers" :disabled="disabled" @commit="(headers) => emit('update', {headers})" />
                        </div>
                    </div>
                </div>
            </div>

            <!-- 第 5 处 · 方案 B：ide-settings 同款纵向键值行，实时值始终可见，点哪一行原地展开哪一行 -->
            <div v-else class="provider-conn__attrs-b" data-conn-attrs>
                <!-- 认证方式 -->
                <div v-if="login === null" class="provider-conn__kv-row" :class="{'provider-conn__kv-row--editing': activeAttr === 'auth'}">
                    <span class="provider-conn__label">{{ text("connection.auth.label") }}<InfoTip :text="text('connection.auth.hint')" data-auth-hint /></span>
                    <div class="provider-conn__control-slot">
                        <button
                            v-if="activeAttr !== 'auth'"
                            type="button"
                            class="provider-conn__kv-trigger nb-ui-focus-ring"
                            aria-expanded="false"
                            data-conn-attr="auth"
                            @click="toggleAttr('auth')"
                        >
                            <span class="provider-conn__kv-val">{{ authSummary }}</span>
                            <span class="i-lucide-chevron-down provider-conn__attr-caret" aria-hidden="true" />
                        </button>
                        <div v-else class="provider-conn__kv-editor" data-conn-attr-editor="auth">
                            <Select :model-value="provider.auth" :options="authOptions" size="sm" :disabled="disabled" :aria-label="text('connection.auth.label')" data-auth-select @update:model-value="(value: string) => emit('update', {auth: value as ProviderPatch['auth']})" />
                        </div>
                    </div>
                </div>

                <!-- 代理 -->
                <div class="provider-conn__block">
                    <div class="provider-conn__kv-row" :class="{'provider-conn__kv-row--editing': activeAttr === 'proxy'}">
                        <span class="provider-conn__label">{{ text("connection.proxy.label") }}</span>
                        <div class="provider-conn__control-slot">
                            <button
                                v-if="activeAttr !== 'proxy'"
                                type="button"
                                class="provider-conn__kv-trigger nb-ui-focus-ring"
                                aria-expanded="false"
                                data-conn-attr="proxy"
                                @click="toggleAttr('proxy')"
                            >
                                <span class="provider-conn__kv-val">{{ proxySummary }}</span>
                                <span class="i-lucide-chevron-down provider-conn__attr-caret" aria-hidden="true" />
                            </button>
                            <div v-else class="provider-conn__kv-editor" data-conn-attr-editor="proxy">
                                <Select :model-value="proxyMode" :options="proxyOptions" size="sm" :disabled="disabled" :aria-label="text('connection.proxy.label')" data-proxy-select @update:model-value="changeProxyMode" />
                            </div>
                        </div>
                    </div>
                    <Collapsible :open="activeAttr === 'proxy' && proxyMode === 'custom'">
                        <div class="provider-conn__grid-row provider-conn__row--nested">
                            <label class="provider-conn__label" :for="`${id}-proxy`">{{ text("connection.proxy.url") }}</label>
                            <div class="provider-conn__control-slot">
                                <Input
                                    :id="`${id}-proxy`"
                                    v-model="proxyDraft"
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
                    <p v-if="activeAttr === 'proxy' && proxyProblem !== ''" :id="`${id}-proxy-problem`" class="provider-conn__hint provider-conn__hint--error" role="alert" data-proxy-problem>{{ proxyProblem }}</p>
                </div>

                <!-- 自定义请求头 -->
                <div v-if="login === null" class="provider-conn__kv-row" :class="{'provider-conn__kv-row--top': activeAttr === 'headers', 'provider-conn__kv-row--editing': activeAttr === 'headers'}">
                    <span class="provider-conn__label">{{ text("connection.headers.label") }}<InfoTip :text="text('connection.headers.hint')" data-headers-hint /></span>
                    <div class="provider-conn__control-slot">
                        <button
                            v-if="activeAttr !== 'headers'"
                            type="button"
                            class="provider-conn__kv-trigger nb-ui-focus-ring"
                            aria-expanded="false"
                            data-conn-attr="headers"
                            @click="toggleAttr('headers')"
                        >
                            <span class="provider-conn__kv-val">{{ headersSummary }}</span>
                            <span class="i-lucide-chevron-down provider-conn__attr-caret" aria-hidden="true" />
                        </button>
                        <div v-else class="provider-conn__kv-editor" data-conn-attr-editor="headers">
                            <HeadersEditor :key="resetToken" :headers="provider.headers" :disabled="disabled" @commit="(headers) => emit('update', {headers})" />
                        </div>
                    </div>
                </div>

                <!-- 模型名单来源（常驻展示状态 + 直接可点重新拉取） -->
                <div class="provider-conn__block">
                    <div class="provider-conn__kv-row" data-source-status>
                        <span class="provider-conn__label">{{ text("models.source.title") }}</span>
                        <div class="provider-conn__field provider-conn__field--source">
                            <p class="provider-conn__source-text" :class="{'provider-conn__hint--error': sourceLine.error}" aria-live="polite">{{ sourceLine.text }}</p>
                            <Button size="xs" variant="secondary" icon-class="i-lucide-refresh-cw" :disabled="disabled || !keyReady" data-source-refresh @click="emit('refresh-source')">{{ text("models.source.refresh") }}</Button>
                        </div>
                    </div>
                    <p v-if="!keyReady" class="provider-conn__hint" data-source-needs-key>{{ login === null ? text("models.source.needsKey") : text("models.source.needsLogin") }}</p>
                    <p v-if="sourceError !== ''" class="provider-conn__hint provider-conn__hint--error" role="alert" data-source-error>{{ sourceError }}</p>
                </div>
            </div>
        </div>
    </section>
</template>

<style scoped>
.provider-conn {
    flex: none;
}

/* 方案 B 平时态：40px 暖白人话状态条，与下方模型分组卡同材质，零裸地址/协议/打码密钥。 */
.provider-conn__plain-card {
    display: flex;
    width: 100%;
    min-height: 40px;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    padding: 6px 12px 6px 10px;
    border: 0;
    border-radius: var(--radius-panel);
    background: var(--panel-surface);
    box-shadow: 0 0 0 var(--border-w) var(--divider), 0 1px 3px color-mix(in srgb, var(--shadow-color) 8%, transparent);
    font: inherit;
    text-align: left;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), box-shadow var(--motion-fast) var(--ease-layout);
}

.provider-conn__plain-card:hover {
    background: color-mix(in srgb, var(--panel-surface) 94%, var(--text-main) 3%);
    box-shadow: 0 0 0 var(--border-w) color-mix(in srgb, var(--text-main) 18%, var(--divider)), 0 1px 3px color-mix(in srgb, var(--shadow-color) 10%, transparent);
}

.provider-conn__plain-left {
    display: flex;
    min-width: 0;
    flex: 1;
    align-items: center;
    gap: 10px;
}

.provider-conn__plain-badge {
    display: inline-flex;
    width: 24px;
    height: 24px;
    flex: none;
    align-items: center;
    justify-content: center;
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
    color: var(--text-secondary);
}

.provider-conn__plain-badge-icon {
    width: 13px;
    height: 13px;
}

.provider-conn__plain-text {
    min-width: 0;
    overflow: hidden;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    line-height: 18px;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-secondary);
}

.provider-conn__plain-action {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 3px;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-muted);
    white-space: nowrap;
    transition: color var(--motion-fast) var(--ease-layout);
}

.provider-conn__plain-chevron {
    width: 13px;
    height: 13px;
}

.provider-conn__plain-card:hover .provider-conn__plain-action,
.provider-conn__plain-card:focus-visible .provider-conn__plain-action {
    color: var(--accent-text);
}

/* 展开态：标准 SettingsGroup 同款暖白分组卡（圆角 12px、四边完整阴影描边）。 */
.provider-conn__panel {
    display: flex;
    flex-direction: column;
    gap: 12px;
    padding: 14px 18px 14px;
    border-radius: var(--radius-panel);
    background: var(--panel-surface);
    box-shadow: 0 0 0 var(--border-w) var(--divider), 0 1px 3px color-mix(in srgb, var(--shadow-color) 9%, transparent);
}

.provider-conn__head {
    display: flex;
    min-height: 24px;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
}

.provider-conn__head-title {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    color: var(--text-secondary);
    user-select: none;
}

.provider-conn__head-icon {
    width: 14px;
    height: 14px;
    color: var(--text-muted);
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

.provider-conn__form {
    display: flex;
    flex-direction: column;
    gap: 10px;
}

.provider-conn__block {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
}

/* 严格 2 列对齐网格：所有标签同宽、所有输入框与下拉左右两端 0.0px 对齐。 */
.provider-conn__grid-row,
.provider-conn__kv-row {
    display: grid;
    grid-template-columns: 92px minmax(0, 1fr);
    align-items: center;
    gap: 6px 14px;
    font-size: var(--text-sm);
}

.provider-conn__grid-row--top,
.provider-conn__kv-row--top {
    align-items: start;
}

.provider-conn__grid-row--top > .provider-conn__label,
.provider-conn__kv-row--top > .provider-conn__label {
    padding-top: 6px;
}

.provider-conn__row--nested {
    margin-top: var(--space-2);
}

.provider-conn__label {
    display: inline-flex;
    min-width: 0;
    align-items: center;
    gap: 2px;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    white-space: nowrap;
    color: var(--text-secondary);
    user-select: none;
}

.provider-conn__control-slot {
    min-width: 0;
    width: 100%;
}

.provider-conn__field {
    display: flex;
    min-width: 0;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
}

.provider-conn__field--login,
.provider-conn__field--source {
    justify-content: space-between;
}

/* 框尾操作钮（清除 / 保存 / 取消 / 还原地址）：同心落在 Input #trailing 内，不顶短输入框。 */
.provider-conn__infield-btn {
    display: inline-flex;
    height: 22px;
    align-items: center;
    padding: 0 7px;
    border: 0;
    border-radius: calc(var(--radius-control) - 2px);
    background: transparent;
    font: inherit;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    line-height: 1;
    color: var(--text-secondary);
    white-space: nowrap;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.provider-conn__infield-btn:hover:not(:disabled) {
    background: color-mix(in srgb, var(--text-main) 7%, transparent);
    color: var(--text-main);
}

.provider-conn__infield-btn--primary {
    background: var(--accent-main);
    color: var(--accent-on);
}

.provider-conn__infield-btn--primary:hover:not(:disabled) {
    background: var(--accent-hover);
    color: var(--accent-on);
}

.provider-conn__infield-btn--danger {
    color: var(--status-danger);
}

.provider-conn__infield-btn--danger:hover:not(:disabled) {
    background: color-mix(in srgb, var(--status-danger) 12%, transparent);
    color: var(--status-danger);
}

.provider-conn__infield-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
}

/* 接口格式 + 检测协议一体复合框：继承 .nb-ui-control 精确边色、内阴影与聚焦环，左右两端 0.0px 对齐。 */
.provider-conn__combo {
    display: flex;
    width: 100%;
    height: var(--control-h-sm);
    align-items: center;
    border-width: var(--border-w);
    border-style: solid;
    border-radius: var(--radius-control);
    background: var(--control-surface);
    overflow: hidden;
}

.provider-conn__combo--disabled {
    opacity: 0.6;
}

.provider-conn__combo :deep(.provider-conn__combo-select) {
    min-width: 0;
    flex: 1;
    height: 100%;
    border: 0 !important;
    border-radius: 0 !important;
    background: transparent !important;
    box-shadow: none !important;
}

.provider-conn__combo-sep {
    width: var(--border-w);
    height: 16px;
    flex: none;
    background: var(--divider);
}

.provider-conn__combo-action {
    display: inline-flex;
    height: 100%;
    flex: none;
    align-items: center;
    gap: 5px;
    padding: 0 11px;
    border: 0;
    background: transparent;
    font: inherit;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-secondary);
    white-space: nowrap;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.provider-conn__combo-action:hover:not(:disabled) {
    background: color-mix(in srgb, var(--text-main) 5%, transparent);
    color: var(--text-main);
}

.provider-conn__combo-action--running {
    color: var(--accent-text);
}

.provider-conn__combo-action:disabled {
    color: var(--text-muted);
    opacity: 0.52;
    cursor: not-allowed;
}

.provider-conn__combo-action-icon {
    width: 13px;
    height: 13px;
    flex: none;
}

.provider-conn__login-status,
.provider-conn__source-text {
    min-width: 0;
    flex: 1 1 160px;
    margin: 0;
    font-size: var(--text-xs);
    line-height: 18px;
    color: var(--text-secondary);
    overflow-wrap: anywhere;
    user-select: text;
}

.provider-conn__login-status--danger {
    color: var(--status-danger);
    font-weight: var(--weight-medium);
}

.provider-conn__hint {
    margin: 0;
    padding-left: calc(92px + 14px);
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

/* 方案 A：横向实时属性条 */
.provider-conn__attrs-a {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding-top: 10px;
    border-top: var(--border-w) solid color-mix(in srgb, var(--divider) 72%, transparent);
}

.provider-conn__strip {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 6px 8px;
}

.provider-conn__attr-pill {
    display: inline-flex;
    height: 26px;
    max-width: 100%;
    align-items: center;
    gap: 5px;
    padding: 0 8px;
    border: 0;
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--text-main) 4%, transparent);
    font: inherit;
    font-size: var(--text-xs);
    line-height: 18px;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.provider-conn__attr-pill:hover {
    background: color-mix(in srgb, var(--text-main) 8%, transparent);
}

.provider-conn__attr-pill--active {
    background: color-mix(in srgb, var(--accent-main) 12%, transparent);
}

.provider-conn__attr-k {
    color: var(--text-muted);
    white-space: nowrap;
}

.provider-conn__attr-v {
    max-width: 160px;
    overflow: hidden;
    font-weight: var(--weight-medium);
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-main);
}

.provider-conn__attr-pill--active .provider-conn__attr-k,
.provider-conn__attr-pill--active .provider-conn__attr-v,
.provider-conn__attr-pill--active .provider-conn__attr-caret {
    color: var(--accent-text);
}

.provider-conn__attr-caret {
    width: 12px;
    height: 12px;
    flex: none;
    color: var(--text-muted);
}

.provider-conn__strip-source {
    display: flex;
    width: 100%;
    min-width: 0;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    padding-top: 2px;
    font-size: var(--text-xs);
    line-height: 18px;
    color: var(--text-muted);
}

.provider-conn__strip-source-main {
    display: inline-flex;
    min-width: 0;
    flex: 1;
    align-items: center;
    gap: 8px;
}

.provider-conn__strip-source-k {
    flex: none;
    font-weight: var(--weight-medium);
    color: var(--text-secondary);
    user-select: none;
}

.provider-conn__strip-source-text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    user-select: text;
}

.provider-conn__strip-refresh {
    display: inline-flex;
    height: 24px;
    flex: none;
    align-items: center;
    gap: 4px;
    padding: 0 7px;
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    font: inherit;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-secondary);
    white-space: nowrap;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.provider-conn__strip-refresh:hover:not(:disabled) {
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
    color: var(--text-main);
}

.provider-conn__strip-refresh:disabled {
    opacity: 0.45;
    cursor: not-allowed;
}

.provider-conn__strip-refresh-icon {
    width: 12px;
    height: 12px;
}

.provider-conn__strip-note {
    margin: 0;
    font-size: var(--text-xs);
    line-height: 18px;
    color: var(--text-muted);
    user-select: text;
}

.provider-conn__attr-editor {
    padding-top: 8px;
    border-top: var(--border-w) dashed color-mix(in srgb, var(--divider) 72%, transparent);
}

/* 方案 B：ide-settings 同款纵向键值行 */
.provider-conn__attrs-b {
    display: flex;
    flex-direction: column;
    gap: 4px;
    padding-top: 10px;
    border-top: var(--border-w) solid color-mix(in srgb, var(--divider) 72%, transparent);
}

.provider-conn__kv-row {
    min-height: 32px;
}

.provider-conn__kv-trigger {
    display: flex;
    width: calc(100% + 9px);
    height: 30px;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    margin-left: -9px;
    padding: 0 4px 0 9px;
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    font: inherit;
    font-size: var(--text-xs);
    color: var(--text-main);
    text-align: left;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.provider-conn__kv-trigger:hover {
    background: color-mix(in srgb, var(--text-main) 5%, transparent);
}

.provider-conn__kv-val {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.provider-conn__kv-editor {
    width: 100%;
}

.sr-only {
    position: absolute;
    width: 1px;
    height: 1px;
    overflow: hidden;
    clip: rect(0 0 0 0);
}

@container (max-width: 520px) {
    .provider-conn__grid-row,
    .provider-conn__kv-row {
        grid-template-columns: minmax(0, 1fr);
        gap: 4px;
    }

    .provider-conn__hint {
        padding-left: 0;
    }

    .provider-conn__strip-source {
        width: 100%;
        justify-content: space-between;
        margin-left: 0;
    }
}
</style>
