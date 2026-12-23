<script setup lang="ts">
import type {ModelRow as ModelRowData, SnapshotProvider, Template} from "@notnotype/nb-models/contract";
import {Button, Collapsible, InfoTip, Input, Select, Switch} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, nextTick, ref, useId, watch} from "vue";

import {isCustomProxyAddress} from "nbook/plugins/network/shared/contracts";
import {fullTime} from "nbook/shared/short-time";

import type {CheckRun, CheckState} from "../models-store";
import {checkKey} from "../models-store";
import {useModelsText} from "../text";
import ApiDetectResults from "./ApiDetectResults.vue";
import type {ApiDetectState} from "./ApiDetectResults.vue";
import HeadersEditor from "./HeadersEditor.vue";
import ModelRow from "./ModelRow.vue";

/**
 * 一家服务商展开后的详情（docs/specs/models/settings-pages.md 输出 4 到 8）：密钥、地址、地区各一行，下面是模型；名字与图标、接口
 * 格式、代理这些不常动的收在“更多”里，最后是“去掉”。受控：改了什么就发对应的事件，写入由页面做；输入框在失焦或回车时才发
 * （改了就写，没有保存按钮）。
 */
type ProviderProxy = {mode: "system"} | {mode: "direct"} | {mode: "custom"; url: string};
type ProviderPatch = {name?: string; region?: string | null; baseUrl?: string | null; api?: "openai-completions" | "openai-responses" | "anthropic-messages" | "google-generative-ai" | null; auth?: "default" | "bearer" | "none"; headers?: Record<string, string>; followSource?: boolean; proxy?: ProviderProxy | null};

const props = withDefaults(defineProps<{
    provider: SnapshotProvider;
    /** 这家的模型行（`providerModels` 读完的）；还没读到时为空。 */
    rows?: readonly ModelRowData[];
    rowsLoading?: boolean;
    /** 读模型行失败的原因；没有为空。 */
    rowsFailure?: string;
    /** 这家的模板（地区与路由）；模板表还没读到时为 null。 */
    template?: Template | null;
    checks?: ReadonlyMap<string, CheckState>;
    /** 模型 id → 绑着它的角色名。 */
    roleUsage?: ReadonlyMap<string, readonly string[]>;
    disabled?: boolean;
    /** 变了就把输入框的草稿换回实际值（页面在写失败后加一）。 */
    resetToken?: number;
    /** 这家最近一次“没检成”的原因（服务停了、服务商不在了），写在模型列表头下；没有为空。 */
    checkError?: string;
    /** “重新拉取”没被受理的原因（没有可用的密钥、设置读不到），写在来源一行下面；没有为空。 */
    sourceError?: string;
    /** 这家的协议检测（页面持有，换服务商时回到 `idle`）。 */
    detect?: ApiDetectState;
    /** 进行中的“检测全部”的进度；没有为 null。 */
    checkRun?: CheckRun | null;
    /** 登录型服务商：浏览器没能打开授权页时的地址，显示成链接让用户自己点；没有为空。 */
    loginLink?: string;
    /** 登录型服务商：退出登录没能向 OpenAI 确认注销时的说明；没有为空。 */
    loginNotice?: string;
    /** 登录型服务商：页面发出、还没回来的登录或退出请求；期间按钮不再发请求，退出时状态行写“正在退出”。 */
    loginBusy?: "login" | "logout" | null;
}>(), {rows: () => [], rowsLoading: false, rowsFailure: "", template: null, checks: () => new Map(), roleUsage: () => new Map(), disabled: false, resetToken: 0, checkError: "", sourceError: "", detect: () => ({status: "idle"}), checkRun: null, loginLink: "", loginNotice: "", loginBusy: null});

const emit = defineEmits<{
    (e: "set-key", value: string): void;
    (e: "clear-key"): void;
    (e: "update", patch: ProviderPatch): void;
    (e: "toggle-model", id: string, enabled: boolean): void;
    (e: "check", id: string): void;
    (e: "check-all"): void;
    (e: "cancel-checks"): void;
    (e: "cancel-check", id: string): void;
    (e: "edit-model", id: string): void;
    (e: "add-model"): void;
    (e: "manage"): void;
    (e: "reload-rows"): void;
    /** 重新拉取这家的模型列表（结果经快照的 `source` 回来）。 */
    (e: "refresh-source"): void;
    /** 检测协议：地址框的草稿先交出去（发了 `update`），页面等写完再检测；`model` 是没有可用模型时用户填的。 */
    (e: "detect", model?: string): void;
    (e: "cancel-detect"): void;
    /** 改用检测通过的一种协议，带那一行的连接版本。 */
    (e: "adopt", api: NonNullable<ProviderPatch["api"]>, connection: string): void;
    /** 去掉这家；确认由页面做。 */
    (e: "remove"): void;
    /** 登录型服务商：开始登录或重新登录、取消进行中的登录、退出登录。 */
    (e: "login"): void;
    (e: "cancel-login"): void;
    (e: "logout"): void;
}>();

defineSlots<{
    /** “更多”里的第一行：名字与图标（`ProviderHeader`，要页面的重名表与图标表）。 */
    identity?(): unknown;
}>();

const text = useModelsText();
const id = useId();
const root = ref<HTMLElement | null>(null);

// ---- 模型列表的来源（service.md“模型来源”）----
const source = computed(() => props.provider.source);
// 登录型服务商重新登录期间旧的登录仍可能有效，但界面按状态说话：只有已登录算有凭据。
const keyReady = computed(() => props.provider.key.kind === "stored" || props.provider.key.kind === "keyless" || (props.provider.key.kind === "env" && props.provider.key.found) || (props.provider.key.kind === "login" && props.provider.key.state === "signed-in"));

// ---- 登录型服务商（docs/specs/models/settings-pages.md 输出 23）----
/** 用订阅账号登录的服务商：密钥一栏换成登录，地址、协议、地区与认证方式是定的，不显示。 */
const login = computed(() => (props.provider.key.kind === "login" ? props.provider.key : null));
const USAGE_URL = "https://chatgpt.com/settings/usage";
/** 登录与取消是同一个按钮，只换文字、图标与动作（换成另一个元素焦点会掉）。请求在途时不再发。 */
function loginAction(): void {
    if (login.value === null || props.loginBusy !== null) return;
    if (login.value.state === "pending") emit("cancel-login");
    else emit("login");
}
function logoutAction(): void {
    if (props.loginBusy === null) emit("logout");
}
/**
 * 登录成功后登录按钮让位给“退出登录”，退出后反过来：焦点在其中一个上时，交给换上来的那个，免得落到页面上。
 * 在 DOM 更新之前看焦点（`flush: "pre"`），更新后再交。
 */
watch(() => login.value?.state, async () => {
    const active = document.activeElement;
    if (active === null || (active.id !== `${id}-login` && active.id !== `${id}-logout`)) return;
    await nextTick();
    if (document.activeElement !== null && document.activeElement !== document.body) return;
    (document.getElementById(`${id}-login`) ?? document.getElementById(`${id}-logout`))?.focus();
}, {flush: "pre"});
const port = useText();
/** 时间按界面语言写（不跟浏览器的语言）。 */
const timeOf = (at: number): string => fullTime(at, port.locale.value);
/** 来源一行：在拉取、失败（有旧列表时写沿用哪次的）、改过要重拉、正常、还没有。 */
const sourceLine = computed((): {text: string; error: boolean} => {
    const state = source.value;
    if (state.refreshing) return {text: text("models.source.refreshing"), error: false};
    if (state.error !== null) {
        const reason = text(`models.source.reasons.${state.error.reason}`);
        return {text: state.checkedAt === null ? text("models.source.failed", {reason}) : text("models.source.failedKept", {reason, time: timeOf(state.checkedAt)}), error: true};
    }
    if (state.state === "changed") return {text: text("models.source.changed"), error: false};
    if (state.state === "ok" && state.checkedAt !== null) return {text: text("models.source.ok", {time: timeOf(state.checkedAt)}), error: false};
    return {text: blank.value ? text("models.source.none") : text("models.source.catalog"), error: false};
});

// ---- 密钥 ----
/** `env:` 引用不是密钥，照原样显示；存在库里的密钥不回到浏览器，框里是空的。 */
const keyCurrent = computed(() => (props.provider.key.kind === "env" ? `env:${props.provider.key.name}` : ""));
const keyDraft = ref(keyCurrent.value);

/**
 * 输入框的草稿与实际值（输出 16）：别处改了时，正在编辑的框不被打断，失焦后再换成实际值。`lastSent` 是最近一次交出去、还没在
 * 快照里回来的值，回车之后紧接着失焦不重复交。
 */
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
        /** 这个值该不该交：与实际值相同或刚交过时不交。 */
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
const keyField = draftField(() => keyCurrent.value, keyDraft);
const keyless = computed(() => props.provider.auth === "none");
const keyPlaceholder = computed(() => {
    switch (props.provider.key.kind) {
        case "stored": return text("connection.key.stored");
        case "keyless": return text("connection.key.keyless");
        default: return text("connection.key.empty");
    }
});
const keyProblem = computed(() => (props.provider.key.kind === "env" && !props.provider.key.found ? text("connection.key.envMissing", {name: props.provider.key.name}) : ""));
const keyNote = computed(() => (props.provider.key.kind === "env" && props.provider.key.found ? text("connection.key.envFound", {name: props.provider.key.name}) : ""));

/** 存着密钥时平时只写“存在这台电脑上”，点“换一把”才出现输入框；没有密钥与 `env:` 引用一直是输入框。 */
const replacingKey = ref(false);
const keyInputShown = computed(() => props.provider.key.kind !== "stored" || replacingKey.value);

/** 聚焦密钥框（页面打开时定位、点“换一把”用）；登录型服务商聚焦登录按钮（登录中时是“取消登录”）；不要密钥的与已登录的什么都不做。 */
async function focusKey(): Promise<void> {
    if (props.provider.key.kind === "stored") replacingKey.value = true;
    await nextTick();
    root.value?.querySelector<HTMLElement>("[data-key-input] input, input[data-key-input], [data-login-start], [data-login-cancel]")?.focus();
}
defineExpose({focusKey});

function commitKey(): void {
    const value = keyDraft.value.trim();
    if (value === "" || !keyField.claim(value)) return;
    emit("set-key", value);
    // 原文密钥写完就不留在浏览器里（输出“边界”一节）。
    if (!value.startsWith("env:")) keyDraft.value = "";
}
/** 回车：交出去，收起输入框，焦点回到“换一把”。写失败时密钥没有变，行里照样是“存在这台电脑上”，失败由窗口通知。 */
async function submitKey(): Promise<void> {
    const sent = keyDraft.value.trim() !== "";
    commitKey();
    if (!sent || !replacingKey.value) return;
    replacingKey.value = false;
    await nextTick();
    root.value?.querySelector<HTMLElement>("[data-key-replace]")?.focus();
}
/** 焦点离开整行（不是去了同一行的“清除”）才收起输入框。 */
function leaveKeyRow(event: FocusEvent): void {
    if (event.currentTarget instanceof HTMLElement && event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget)) return;
    replacingKey.value = false;
}
function clearKey(): void {
    replacingKey.value = false;
    emit("clear-key");
}

// ---- 地址与接口 ----
const ENDPOINT: Record<string, string> = {"openai-completions": "/chat/completions", "openai-responses": "/responses", "anthropic-messages": "/v1/messages", "google-generative-ai": "/models/<模型>:streamGenerateContent"};
const effectiveUrl = computed(() => props.provider.baseUrl ?? props.provider.templateBaseUrl ?? "");
const blank = computed(() => props.provider.templateBaseUrl === null);
const urlDraft = ref(effectiveUrl.value);
const urlField = draftField(() => effectiveUrl.value, urlDraft);
/** 地址写不对时原位写原因、不写进设置（http 或 https，能解析）。 */
const urlProblem = ref("");

const validUrl = (value: string): boolean => {
    try {
        const parsed = new URL(value);
        return parsed.protocol === "http:" || parsed.protocol === "https:";
    } catch {
        return false;
    }
};
/**
 * 改过模板的地址：只给“还原地址”，界面上不解释后果（设计语言“界面不靠说明文字解释自己”）。后果写在这里给维护者：改了地址或
 * 接口格式以后，请求按通用协议发送（中性身份 `nbook-compatible`，不再带这家服务商的专用处理），模型的能力与单价仍按模板的目录
 * （docs/specs/models/service.md 输出 21）。
 */
const overridden = computed(() => !blank.value && props.provider.baseUrl !== null && props.provider.baseUrl !== props.provider.templateBaseUrl && props.provider.region === null);
const requestUrl = computed(() => `${effectiveUrl.value.replace(/\/$/u, "")}${ENDPOINT[props.provider.api ?? ""] ?? ""}`);

function commitUrl(): void {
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

const API_OPTIONS = [
    {value: "openai-completions", label: "OpenAI Chat Completions"},
    {value: "openai-responses", label: "OpenAI Responses"},
    {value: "anthropic-messages", label: "Anthropic Messages"},
    {value: "google-generative-ai", label: "Google Gemini"},
];
const regionOptions = computed(() => (props.template?.regions ?? []).map((region) => ({value: region.id, label: region.id === "global" || region.id === "cn" ? text(`connect.key.regions.${region.id}`) : region.id})));
function changeApi(value: string): void {
    const api = value as NonNullable<ProviderPatch["api"]>;
    // 非空白模板改回模板的协议就清掉覆盖，回到“跟随模板”。
    emit("update", {api: !blank.value && api === props.provider.templateApi ? null : api});
}
// ---- 代理（docs/specs/network/egress.md）：跟着应用设置（不写）、跟随系统、自己填、不走代理 ----
const proxyOptions = computed(() => (["app", "system", "custom", "direct"] as const).map((value) => ({value, label: text(`connection.proxy.modes.${value}`)})));
/** 选了“自己填”、地址还没填：先停在“自己填”等地址，不写（写一个空地址没有意义，服务端也拒收）。 */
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
/**
 * 选了“自己填”后焦点交给地址框：等它挂上（`Collapsible` 打开后才有），再过一帧聚焦。下拉关上时会把焦点还给自己的触发器，
 * 同一帧里聚焦会被盖掉。
 */
let wantProxyFocus = false;
function proxyInputMounted(): void {
    if (!wantProxyFocus) return;
    wantProxyFocus = false;
    requestAnimationFrame(() => document.getElementById(`${id}-proxy`)?.focus());
}
function commitProxy(): void {
    const value = proxyDraft.value.trim();
    if (value === "") {
        // 已保存过地址的：清空不算改，框里换回实际的地址（同接口地址框）；还没填过的停在“自己填”等地址。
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
/** 只测已保存的配置：地址框里没交出去的草稿先交（页面等它写完）；草稿不合格时不检测，焦点回到地址框。 */
function startDetect(): void {
    commitUrl();
    if (urlProblem.value !== "") {
        document.getElementById(`${id}-url`)?.focus();
        return;
    }
    emit("detect");
}
/** 在结果块里填了模型 id 再检测：输入框随块换掉，焦点交给“测一下”（这时是“不测了”）。 */
async function detectWith(model: string): Promise<void> {
    emit("detect", model);
    await nextTick();
    document.getElementById(`${id}-detect`)?.focus();
}

const authOptions = computed(() => [
    {value: "default", label: text("connection.auth.default")},
    {value: "bearer", label: text("connection.auth.bearer")},
    {value: "none", label: text("connection.auth.none")},
]);

// 写失败：草稿回到实际值，请求头编辑器重建（没填完的行一起丢掉）。
watch(() => props.resetToken, () => {
    keyField.reset();
    urlField.reset();
    urlProblem.value = "";
    // 代理也回到实际值：写失败时框里不留没保存的地址，也不停在没写进去的“自己填”。
    proxyField.reset();
    proxyProblem.value = "";
    choosingCustom.value = false;
});

// ---- 模型 ----
/** 搜索时最多画这么多行；几百个模型的服务商不能整份渲染。 */
const SEARCH_LIMIT = 200;
/** 这么多以内不分系列、也不用搜索：一眼看得完。 */
const FLAT_LIMIT = 12;
const search = ref("");
const needle = computed(() => search.value.trim().toLowerCase());
const matched = computed(() => (needle.value === "" ? props.rows : props.rows.filter((row) => row.name.toLowerCase().includes(needle.value) || row.id.toLowerCase().includes(needle.value))));
const groups = computed(() => {
    const byGroup = new Map<string, ModelRowData[]>();
    for (const row of matched.value) byGroup.set(row.group, [...(byGroup.get(row.group) ?? []), row]);
    return [...byGroup].map(([group, models]) => ({group, models}));
});
/** 平铺：模型不多时不写系列的标题。 */
const flat = computed(() => props.rows.length <= FLAT_LIMIT);
/** 搜索时展开命中的组并限 200 行；不搜索时系列默认收起，收起的不渲染。 */
const shown = computed(() => {
    if (flat.value) return props.rows.length === 0 ? [] : [{group: "", models: [...props.rows], open: true, rows: groups.value.flatMap((group) => group.models)}];
    if (needle.value === "") return groups.value.map((group) => ({...group, open: isOpen(group.group), rows: isOpen(group.group) ? group.models : []}));
    let budget = SEARCH_LIMIT;
    return groups.value.map((group) => {
        const rows = group.models.slice(0, Math.max(0, budget));
        budget -= rows.length;
        return {...group, open: true, rows};
    }).filter((group) => group.rows.length > 0);
});
const hiddenCount = computed(() => (needle.value === "" ? 0 : Math.max(0, matched.value.length - SEARCH_LIMIT)));
const enabledCount = computed(() => props.provider.enabledCount);
/** 模型不多（30 个以内）时系列默认展开；更多的默认收起、收起的不渲染。用户点过的组按相反的来。 */
const AUTO_OPEN_LIMIT = 30;
/** 用户点过的组记下展开与否（不是“与默认相反”）：模型数跨过阈值时，点过的组不跟着翻。 */
const chosen = ref(new Map<string, boolean>());
const isOpen = (group: string): boolean => chosen.value.get(group) ?? props.rows.length <= AUTO_OPEN_LIMIT;
function fold(group: string): void {
    chosen.value = new Map([...chosen.value, [group, !isOpen(group)]]);
}
/** 检测全部的播报：只在开始与结束时各一句（进度每检完一个就变，放进播报区会一直插播）。 */
const checkAnnouncement = ref("");
watch(() => props.checkRun?.total ?? null, (total, before) => {
    if (total !== null && before === null) checkAnnouncement.value = text("models.checkStarted", {total: String(total)});
    else if (total === null && before !== null) checkAnnouncement.value = text("models.checkFinished");
});
const checking = computed(() => props.checkRun !== null || props.rows.some((model) => props.checks.get(checkKey(props.provider.id, model.id))?.status === "running"));
</script>

<template>
    <div ref="root" class="provider-detail" :data-provider-detail="provider.id">
        <div v-if="login !== null" class="provider-detail__item" :data-login-state="login.state">
            <div class="provider-detail__row">
                <span class="provider-detail__label">{{ text("connection.login.label") }}<InfoTip :text="text('connection.login.hint')" /></span>
                <div class="provider-detail__control">
                    <p class="provider-detail__value provider-detail__login-status" aria-live="polite" data-login-status>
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
                        :disabled="login.state !== 'pending' && disabled"
                        :aria-busy="loginBusy === 'login'"
                        :data-login-cancel="login.state === 'pending' ? '' : undefined"
                        :data-login-start="login.state === 'pending' ? undefined : ''"
                        @click="loginAction"
                    >{{ login.state === "pending" ? text("connection.login.cancel") : login.state === "expired" ? text("connection.login.relogin") : text("connection.login.start") }}</Button>
                </div>
            </div>
            <p v-if="login.state === 'pending' && loginLink !== ''" class="provider-detail__hint"><a class="provider-detail__link nb-ui-focus-ring" :href="loginLink" target="_blank" rel="noopener noreferrer" data-login-link>{{ text("connection.login.reopen") }}</a></p>
            <p v-if="login.error !== null && login.state !== 'pending'" class="provider-detail__hint provider-detail__hint--error" role="alert" data-login-error>{{ text(`connection.login.errors.${login.error}`) }}</p>
            <p v-if="login.limited" class="provider-detail__hint provider-detail__hint--error" role="alert" data-login-limited>
                {{ text("connection.login.limited") }}
                <a class="provider-detail__link nb-ui-focus-ring" :href="USAGE_URL" target="_blank" rel="noopener noreferrer" data-login-usage>{{ text("connection.login.manageUsage") }}</a>
            </p>
            <p v-if="loginNotice !== ''" class="provider-detail__hint" role="status" data-login-notice>{{ loginNotice }}</p>
        </div>
        <div v-else-if="!keyless" class="provider-detail__item">
            <div class="provider-detail__row">
                <span class="provider-detail__label"><label :for="keyInputShown ? `${id}-key` : undefined">{{ text("connection.key.label") }}</label><InfoTip :text="text('connection.key.hint')" /></span>
                <div v-if="keyInputShown" class="provider-detail__control" @focusout="leaveKeyRow">
                    <Button v-if="provider.key.kind === 'stored' || provider.key.kind === 'env'" size="sm" variant="ghost" :disabled="disabled" data-key-clear @click="clearKey">{{ text("connection.key.clear") }}</Button>
                    <Input
                        :id="`${id}-key`"
                        v-model="keyDraft"
                        class="provider-detail__input"
                        :type="keyDraft.startsWith('env:') ? 'text' : 'password'"
                        size="sm"
                        :placeholder="keyPlaceholder"
                        :invalid="keyProblem !== ''"
                        :disabled="disabled"
                        autocomplete="off"
                        :aria-describedby="keyProblem !== '' ? `${id}-key-problem` : undefined"
                        data-key-input
                        @focusin="keyField.focus"
                        @focusout="commitKey(); keyField.blur()"
                        @keydown.enter="submitKey"
                    />
                </div>
                <div v-else class="provider-detail__control">
                    <span class="provider-detail__value" data-key-stored>{{ text("connection.key.saved") }}</span>
                    <Button size="sm" variant="secondary" :disabled="disabled" data-key-replace @click="focusKey">{{ text("connection.key.replace") }}</Button>
                </div>
            </div>
            <p v-if="keyProblem !== ''" :id="`${id}-key-problem`" class="provider-detail__hint provider-detail__hint--error" role="alert" data-key-problem>{{ keyProblem }}</p>
            <p v-else-if="keyNote !== ''" class="provider-detail__hint">{{ keyNote }}</p>
        </div>
        <div v-if="login === null" class="provider-detail__item">
            <div class="provider-detail__row">
                <span class="provider-detail__label"><label :for="`${id}-url`">{{ text("connection.url.label") }}</label><InfoTip :text="text('connection.url.hint', {url: requestUrl})" /></span>
                <div class="provider-detail__control">
                    <Button v-if="overridden" size="sm" variant="ghost" :disabled="disabled" data-url-restore @click="emit('update', {baseUrl: null})">{{ text("connection.url.restore") }}</Button>
                    <Input
                        :id="`${id}-url`"
                        v-model="urlDraft"
                        class="provider-detail__input"
                        size="sm"
                        :disabled="disabled"
                        :invalid="urlProblem !== ''"
                        :aria-describedby="urlProblem !== '' ? `${id}-url-problem` : undefined"
                        data-url-input
                        @focusin="urlField.focus"
                        @focusout="commitUrl(); urlField.blur()"
                        @keydown.enter="commitUrl"
                    />
                </div>
            </div>
            <p v-if="urlProblem !== ''" :id="`${id}-url-problem`" class="provider-detail__hint provider-detail__hint--error" role="alert" data-url-problem>{{ urlProblem }}</p>
        </div>
        <div v-if="login === null && regionOptions.length > 0" class="provider-detail__item">
            <div class="provider-detail__row">
                <span class="provider-detail__label">{{ text("connection.region.label") }}</span>
                <div class="provider-detail__control">
                    <Select class="provider-detail__select" :model-value="provider.region ?? regionOptions[0]!.value" :options="regionOptions" size="sm" :disabled="disabled" :aria-label="text('connection.region.label')" data-region-select @update:model-value="(value: string) => emit('update', {region: value})" />
                </div>
            </div>
        </div>

        <section class="provider-detail__models" :aria-label="text('models.title')">
            <div class="provider-detail__models-head">
                <h4>{{ text("models.title") }}</h4>
                <Button size="sm" variant="ghost" :disabled="disabled" data-models-manage @click="emit('manage')">{{ text("models.manage") }}</Button>
                <Button size="sm" variant="ghost" :disabled="disabled" data-models-add @click="emit('add-model')">{{ text("models.add") }}</Button>
                <span class="sr-only" role="status" data-models-check-announce>{{ checkAnnouncement }}</span>
                <span v-if="checkRun !== null" class="provider-detail__muted" data-models-check-progress>{{ text("models.checkProgress", {done: String(checkRun.done), total: String(checkRun.total)}) }}</span>
                <Button v-if="checking" size="sm" variant="secondary" data-models-cancel @click="emit('cancel-checks')">{{ text("models.cancelChecks") }}</Button>
                <Button v-else size="sm" variant="secondary" :disabled="disabled || enabledCount === 0" data-models-check-all @click="emit('check-all')">{{ text("models.checkAll") }}</Button>
            </div>
            <p v-if="checkError !== ''" class="provider-detail__hint provider-detail__hint--error" role="alert" data-check-error>{{ checkError }}</p>
            <!-- 来源的正常情况在“更多”里；拉失败了要在这里也看得见，不用先展开。 -->
            <p v-if="sourceLine.error" class="provider-detail__hint provider-detail__hint--error" data-source-problem>{{ sourceLine.text }}</p>
            <p v-if="rowsFailure !== ''" class="provider-detail__hint provider-detail__hint--error" role="alert" data-rows-failure>{{ text("models.loadFailed", {reason: rowsFailure}) }} <button type="button" class="provider-detail__link nb-ui-focus-ring" @click="emit('reload-rows')">{{ text("models.retry") }}</button></p>
            <Input v-if="!flat" v-model="search" class="provider-detail__search" size="sm" icon-class="i-lucide-search" :placeholder="text('models.search')" :aria-label="text('models.search')" data-models-search />
            <p v-if="rowsLoading && rows.length === 0" class="provider-detail__empty">{{ text("models.loading") }}</p>
            <p v-else-if="rows.length === 0 && rowsFailure === ''" class="provider-detail__empty">{{ login === null ? text("models.empty") : text("models.emptyLogin") }}</p>
            <p v-else-if="needle !== '' && matched.length === 0" class="provider-detail__empty">{{ text("models.noMatch") }}</p>
            <section v-for="group in shown" :key="group.group" class="provider-detail__series">
                <button v-if="!flat" type="button" class="provider-detail__series-title nb-ui-focus-ring" :aria-expanded="group.open" :disabled="needle !== ''" @click="fold(group.group)">
                    <span class="i-lucide-chevron-right provider-detail__arrow" aria-hidden="true" />
                    {{ group.group }}<span class="provider-detail__series-count">{{ group.models.length }}</span>
                </button>
                <ul v-if="group.open" class="provider-detail__list">
                    <ModelRow
                        v-for="model in group.rows"
                        :key="model.id"
                        :model="model"
                        :check="checks.get(checkKey(provider.id, model.id))"
                        :roles="roleUsage.get(model.id) ?? []"
                        :disabled="disabled"
                        @toggle="(enabled) => emit('toggle-model', model.id, enabled)"
                        @check="emit('check', model.id)"
                        @cancel="emit('cancel-check', model.id)"
                        @edit="emit('edit-model', model.id)"
                    />
                </ul>
            </section>
            <p v-if="hiddenCount > 0" class="provider-detail__hint" data-models-more>{{ text("models.more", {count: hiddenCount}) }}</p>
        </section>

        <Collapsible class="provider-detail__more">
            <template #trigger>
                <button type="button" class="provider-detail__more-trigger nb-ui-focus-ring-inset" data-provider-advanced>
                    <span class="i-lucide-chevron-right provider-detail__arrow" aria-hidden="true" />{{ text("connection.advanced") }}
                </button>
            </template>
            <div class="provider-detail__more-body">
                <slot name="identity" />
                <div v-if="login === null" class="provider-detail__item">
                    <div class="provider-detail__row">
                        <span class="provider-detail__label">{{ text("connection.api.label") }}</span>
                        <div class="provider-detail__control">
                            <!--
                                检测进行中换成“不测了”：同一个按钮只换文字与动作（换成另一个元素焦点会掉），不停用。没有可用的密钥时停用，
                                原因写成看得见的字。
                            -->
                            <Button
                                :id="`${id}-detect`"
                                size="sm"
                                variant="secondary"
                                :disabled="!detecting && (disabled || !keyReady)"
                                :data-api-detect-cancel="detecting ? '' : undefined"
                                :data-api-detect-start="detecting ? undefined : ''"
                                @click="detecting ? emit('cancel-detect') : startDetect()"
                            >{{ detecting ? text("connection.detect.cancel") : text("connection.detect.button") }}</Button>
                            <Select class="provider-detail__select" :model-value="provider.api ?? 'openai-completions'" :options="API_OPTIONS" size="sm" :disabled="disabled" :aria-label="text('connection.api.label')" data-api-select @update:model-value="changeApi" />
                        </div>
                    </div>
                    <p v-if="!keyReady && !detecting" class="provider-detail__hint" data-api-detect-needs-key>{{ text("connection.detect.needsKey") }}</p>
                    <ApiDetectResults :state="detect" :connection="provider.connection" :disabled="disabled" @adopt="(api, connection) => emit('adopt', api, connection)" @detect="detectWith" />
                </div>
                <div v-if="login === null" class="provider-detail__item">
                    <div class="provider-detail__row">
                        <span class="provider-detail__label">{{ text("connection.auth.label") }}<InfoTip :text="text('connection.auth.hint')" /></span>
                        <div class="provider-detail__control">
                            <Select class="provider-detail__select" :model-value="provider.auth" :options="authOptions" size="sm" :disabled="disabled" :aria-label="text('connection.auth.label')" @update:model-value="(value: string) => emit('update', {auth: value as ProviderPatch['auth']})" />
                        </div>
                    </div>
                </div>
                <div class="provider-detail__item">
                    <div class="provider-detail__row">
                        <span class="provider-detail__label">{{ text("connection.proxy.label") }}</span>
                        <div class="provider-detail__control">
                            <Select class="provider-detail__select" :model-value="proxyMode" :options="proxyOptions" size="sm" :disabled="disabled" :aria-label="text('connection.proxy.label')" data-proxy-select @update:model-value="changeProxyMode" />
                        </div>
                    </div>
                    <Collapsible :open="proxyMode === 'custom'">
                        <div class="provider-detail__row">
                            <label class="provider-detail__label" :for="`${id}-proxy`">{{ text("connection.proxy.url") }}</label>
                            <div class="provider-detail__control">
                                <Input
                                    :id="`${id}-proxy`"
                                    v-model="proxyDraft"
                                    class="provider-detail__input"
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
                                />
                            </div>
                        </div>
                    </Collapsible>
                    <p v-if="proxyProblem !== ''" :id="`${id}-proxy-problem`" class="provider-detail__hint provider-detail__hint--error" role="alert" data-proxy-problem>{{ proxyProblem }}</p>
                </div>
                <div v-if="login === null" class="provider-detail__item">
                    <div class="provider-detail__row provider-detail__row--top">
                        <span class="provider-detail__label">{{ text("connection.headers.label") }}<InfoTip :text="text('connection.headers.hint')" /></span>
                        <div class="provider-detail__control provider-detail__control--wide">
                            <HeadersEditor :key="resetToken" :headers="provider.headers" :disabled="disabled" @commit="(headers) => emit('update', {headers})" />
                        </div>
                    </div>
                </div>
                <div class="provider-detail__item">
                    <div class="provider-detail__row" data-source-status>
                        <div class="provider-detail__source">
                            <span>{{ text("models.source.title") }}</span>
                            <p class="provider-detail__muted" :class="{'provider-detail__hint--error': sourceLine.error}" aria-live="polite">{{ sourceLine.text }}</p>
                        </div>
                        <div class="provider-detail__control">
                            <!-- 拉取进行中不停用：再点会与在途的那次合并，停用会让焦点掉到页面上。没有可用的密钥时停用，原因写成看得见的字。 -->
                            <Button size="sm" variant="secondary" :disabled="disabled || !keyReady" data-source-refresh @click="emit('refresh-source')">{{ text("models.source.refresh") }}</Button>
                        </div>
                    </div>
                    <p v-if="!keyReady" class="provider-detail__hint" data-source-needs-key>{{ login === null ? text("models.source.needsKey") : text("models.source.needsLogin") }}</p>
                    <p v-if="sourceError !== ''" class="provider-detail__hint provider-detail__hint--error" role="alert" data-source-error>{{ sourceError }}</p>
                </div>
                <div class="provider-detail__item">
                    <div class="provider-detail__row">
                        <span class="provider-detail__label">{{ text("models.follow.label") }}<InfoTip :text="text('models.follow.hint')" /></span>
                        <div class="provider-detail__control">
                            <Switch :model-value="provider.followSource" :disabled="disabled" :aria-label="text('models.follow.label')" data-follow-source @update:model-value="(value: boolean) => emit('update', {followSource: value})" />
                        </div>
                    </div>
                </div>
            </div>
        </Collapsible>
        <div class="provider-detail__foot">
            <Button size="sm" variant="danger-ghost" :disabled="disabled" data-provider-remove @click="emit('remove')">{{ text("remove.button", {name: provider.name}) }}</Button>
        </div>
    </div>
</template>

<style scoped>
/* 展开的内容挨着上面那一行，自己带左右内边距（所在的行铺满卡片宽度）。 */
.provider-detail {
    display: flex;
    flex-direction: column;
}

.provider-detail__item {
    padding-inline: var(--space-6);
}

.provider-detail__row {
    display: flex;
    min-height: 48px;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2) var(--space-7);
    padding-block: var(--space-3);
    font-size: var(--text-sm);
}

.provider-detail__row--top {
    align-items: flex-start;
}

.provider-detail__row--top > .provider-detail__label {
    min-height: var(--control-h-sm);
}

.provider-detail__label {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    font-weight: var(--weight-medium);
    color: var(--text-main);
}

.provider-detail__control {
    display: flex;
    min-width: 0;
    max-width: 100%;
    align-items: center;
    gap: var(--space-4);
    margin-left: auto;
}

.provider-detail__control--wide {
    flex: 0 1 440px;
}

.provider-detail__control--wide > * {
    flex: 1;
}

.provider-detail__input {
    width: 300px;
    min-width: 0;
    flex-shrink: 1;
}

.provider-detail__select {
    width: 224px;
    min-width: 0;
    flex-shrink: 1;
}

.provider-detail__value {
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

/* 账号要能复制；窄时先让状态折行，按钮不缩。 */
.provider-detail__login-status {
    min-width: 0;
    margin: 0;
    overflow-wrap: anywhere;
    user-select: text;
}

.provider-detail__source {
    display: flex;
    min-width: 0;
    flex: 1 1 200px;
    flex-direction: column;
    gap: var(--space-1);
    font-weight: var(--weight-medium);
}

.provider-detail__source p {
    margin: 0;
}

.provider-detail__link {
    padding: 0;
    border: 0;
    background: none;
    font-size: var(--text-xs);
    color: var(--accent-text);
    cursor: pointer;
}

.provider-detail__hint {
    margin: 0 0 var(--space-3);
    /* 提示与检查失败的原文要能复制（nb-ui 规范的“文字能否选中”）。 */
    user-select: text;
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    color: var(--text-muted);
}

.provider-detail__hint--error {
    color: var(--status-danger);
}

.provider-detail__muted {
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    color: var(--text-muted);
}

.provider-detail__models {
    padding: 0 var(--space-6) var(--space-4);
}

/* 按钮放不下时（窄窗口、英文）换到下一行，不撑出页面。 */
.provider-detail__models-head {
    display: flex;
    min-height: 48px;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-2) var(--space-3);
    padding-block: var(--space-3);
}

.provider-detail__models-head h4 {
    margin: 0 auto 0 0;
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
}

.provider-detail__search {
    margin-bottom: var(--space-3);
}

.provider-detail__empty {
    margin: var(--space-3) 0;
    font-size: var(--text-sm);
    color: var(--text-muted);
}

.provider-detail__series-title {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    padding: var(--space-3) 0;
    border: 0;
    border-radius: var(--radius-inline);
    background: none;
    font: inherit;
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    color: var(--text-secondary);
    cursor: pointer;
}

.provider-detail__series-count {
    font-weight: var(--weight-normal);
    color: var(--text-muted);
}

.provider-detail__arrow {
    width: 14px;
    height: 14px;
    transition: rotate var(--motion-move) var(--ease-layout);
}

[aria-expanded="true"] > .provider-detail__arrow {
    rotate: 90deg;
}

/* 勾选框与上面各行的标题左缘对齐：每一格自己的内边距从这里借出来。 */
.provider-detail__list {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: var(--space-1) var(--space-5);
    margin: 0 calc(-1 * var(--space-3));
    padding: 0;
    list-style: none;
}

@container (max-width: 560px) {
    .provider-detail__list {
        grid-template-columns: minmax(0, 1fr);
    }
}

.provider-detail__more {
    border-top: var(--border-w) solid var(--divider);
}

.provider-detail__more-trigger {
    display: flex;
    width: 100%;
    min-height: 40px;
    align-items: center;
    gap: var(--space-3);
    padding-inline: var(--space-6);
    border: 0;
    background: none;
    font: inherit;
    font-size: var(--text-sm);
    color: var(--text-secondary);
    cursor: pointer;
}

.provider-detail__more-trigger:hover {
    color: var(--text-main);
}

.provider-detail__foot {
    display: flex;
    justify-content: flex-end;
    padding: var(--space-2) var(--space-5) var(--space-5);
}
</style>
