<script setup lang="ts">
/**
 * 设置窗口“外部 Agent → Codex / Antigravity”本机程序管理子页（同名 .md；docs/specs/agent/external-sessions.md 输出 22、23）：
 * 头部状态与启用总开关、未安装指引与官方命令行受控登录、安静单行可展开的程序位置，以及带图标筛选和逐模型配置的无横线模型清单卡。
 */
import {agentRef} from "@notnotype/nb-agent-ui";
import {Button, Collapsible, FilterBar, IconButton, Input, Select, Switch, Tooltip} from "@notnotype/nb-ui/components";
import type {FilterBarOption, SelectOption} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, onMounted, ref, shallowRef, watch} from "vue";

import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import type {SettingsService} from "nbook/shared/settings";
import ProviderLogo from "nbook/ui/provider-icons/ProviderLogo.vue";
import {usePageChrome} from "nbook/ui/settings/page-chrome";
import {settingWriter} from "nbook/ui/settings/setting-write";

import type {CodexModel, ExternalRuntime} from "../../shared/external-chats";
import {agentSettings} from "../../shared/settings";
import type {ExternalModelsMap, ExternalModelSetting} from "../../shared/settings";
import type {CodexStatus} from "../codex-status";
import {EXTERNAL_RUNTIME_META} from "../external-chats";
import {maxUsedPercentOf} from "../external-quota-status";
import type {ModelPicks} from "../model-picks";
import {useAgentPageText} from "../text";

defineOptions({name: "CodexPage"});

const props = withDefaults(defineProps<{
    context: SettingsPageContext;
    settings: SettingsService;
    codex: CodexStatus;
    formatTime: (at: number) => string;
    runtime?: ExternalRuntime;
    picks?: Pick<ModelPicks, "current" | "star"> | null;
    copy?: (text: string) => Promise<boolean> | void;
}>(), {
    runtime: "codex",
    picks: null,
    copy: undefined,
});

const emit = defineEmits<{
    /** 打开官方的安装与登录说明。 */
    guide: [];
    /** 跳转查看双家额度总览。 */
    openUsage: [];
}>();

const text = useAgentPageText();
const port = useText();
const chrome = usePageChrome();
const writer = computed(() => settingWriter(props.context, props.settings, port));

const {
    codexEnabled,
    codexPath,
    codexModel,
    codexEffort,
    codexModels,
    antigravityEnabled,
    antigravityPath,
    antigravityModel,
    antigravityEffort,
    antigravityModels,
} = agentSettings.settings;

const meta = computed(() => EXTERNAL_RUNTIME_META[props.runtime]);
const iconId = computed(() => (props.runtime === "antigravity" ? "google-antigravity" : "openai-codex"));
const settingDefs = computed(() => (props.runtime === "antigravity"
    ? {enabled: antigravityEnabled, path: antigravityPath, model: antigravityModel, effort: antigravityEffort, models: antigravityModels}
    : {enabled: codexEnabled, path: codexPath, model: codexModel, effort: codexEffort, models: codexModels}));

onMounted(() => void props.codex.load());

const writable = computed(() => props.context.writable.value);
const hasEnabledSetting = computed(() => props.settings.declaration(settingDefs.value.enabled) !== null);
const runtimeEnabled = computed(() => (hasEnabledSetting.value ? props.settings.get(settingDefs.value.enabled) : true));

async function toggleRuntimeEnabled(next: boolean): Promise<void> {
    if (!writable.value || !hasEnabledSetting.value) return;
    await writer.value.write(settingDefs.value.enabled, next);
}

function goUsage(): void {
    if (chrome?.subView.value !== null && chrome?.subView.value !== undefined) {
        chrome.subView.value.select("usage");
    }
    emit("openUsage");
}

const overview = computed(() => props.codex.overview.value);
const loading = computed(() => props.codex.loading.value);
const loggingIn = computed(() => props.codex.loggingIn?.value ?? false);
const failure = computed(() => overview.value?.failure ?? props.codex.failure.value);
const usable = computed(() => overview.value !== null && failure.value === null);

// ─── 7 态清晰状态圆点与文案 ─────────────────────────────────────────────

const maxUsedPercent = computed(() => maxUsedPercentOf(overview.value));
const catalog = computed(() => (usable.value ? overview.value!.catalog : props.codex.catalog.value));
const rawModels = computed<readonly CodexModel[]>(() => (usable.value ? (catalog.value?.models ?? []) : []));

const statusInfo = computed((): {readonly tone: "ok" | "warning" | "danger" | "muted"; readonly text: string} => {
    if (!runtimeEnabled.value) {
        return {tone: "muted", text: text("settingsPages.codex.status.disabled")};
    }
    if (props.codex.unreachable.value !== null) {
        return {tone: "danger", text: text("settingsPages.codex.unavailable")};
    }
    if (overview.value === null) {
        return loading.value
            ? {tone: "muted", text: text("settingsPages.codex.status.checking")}
            : {tone: "danger", text: text("settingsPages.codex.unavailable")};
    }
    if (failure.value !== null) {
        switch (failure.value.code) {
            case "not-installed":
                return {tone: "danger", text: text("settingsPages.codex.status.notInstalled")};
            case "invalid-path":
                return {tone: "danger", text: text("settingsPages.codex.status.invalidPath", {agent: meta.value.name})};
            case "not-logged-in": {
                const detail = failure.value.detail ?? "";
                const expired = /expir|invalid.*token|revok/iu.test(detail);
                return expired
                    ? {tone: "danger", text: text("settingsPages.codex.status.expired")}
                    : {tone: "warning", text: text("settingsPages.codex.status.notLoggedIn")};
            }
            case "usage-limit":
                return {tone: "danger", text: text("settingsPages.codex.status.quotaExhausted")};
            case "start-failed":
                return {tone: "danger", text: text("settingsPages.codex.status.startFailed")};
            default:
                return {tone: "danger", text: text(`externalChats.failure.${failure.value.code}.title`, {agent: meta.value.name})};
        }
    }
    if (maxUsedPercent.value !== null && maxUsedPercent.value >= 100) {
        return {tone: "danger", text: text("settingsPages.codex.status.quotaExhausted")};
    }
    if (rawModels.value.length === 0 && overview.value.account?.kind !== "other") {
        return {tone: "warning", text: text("settingsPages.codex.status.catalogFailed")};
    }
    return {tone: "ok", text: text("settingsPages.codex.status.ready")};
});

const problemNotice = computed((): string | null => {
    if (props.codex.unreachable.value !== null) {
        return text("settingsPages.codex.unreachable", {code: props.codex.unreachable.value});
    }
    const f = failure.value;
    if (f === null || f.code === "not-installed" || f.code === "not-logged-in") return null;
    return text(`externalChats.failure.${f.code}.message`, {agent: meta.value.name, loginCommand: meta.value.loginCommand});
});

// ─── 账号、安装引导与程序位置 ───────────────────────────────────────────

const account = computed(() => {
    const value = overview.value?.account;
    if (value == null) return null;
    const plan = value.plan === null || value.plan === "unknown"
        ? null
        : value.plan.split("_").map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
    const kindText = text(`settingsPages.codex.accountKinds.${value.kind}`);
    const planIncludesKind = plan !== null && plan.toLowerCase().includes(kindText.toLowerCase());
    return {
        email: value.email,
        plan: planIncludesKind ? plan! : [kindText, plan].filter((part) => part !== null).join(" "),
    };
});

const installCommand = computed((): string | null => {
    if (props.runtime === "codex") return "npm i -g @openai/codex";
    const isMac = typeof navigator !== "undefined" && /Mac/iu.test(navigator.userAgent || navigator.platform || "");
    return isMac ? "brew install --cask antigravity" : null;
});

const copiedKind = ref<"install" | "login" | null>(null);
async function copySnippet(kind: "install" | "login", snippet: string): Promise<void> {
    let ok = true;
    if (props.copy !== undefined) {
        const res = await props.copy(snippet);
        if (res === false) ok = false;
    } else if (typeof navigator !== "undefined" && navigator.clipboard !== undefined) {
        ok = await navigator.clipboard.writeText(snippet).then(() => true, () => false);
    }
    if (ok) {
        copiedKind.value = kind;
    }
}

async function handleLogin(): Promise<void> {
    await props.codex.login();
}

const configuredPath = computed(() => (
    props.settings.declaration(settingDefs.value.path) !== null
        ? props.settings.get(settingDefs.value.path).trim()
        : ""
));
const editingPath = ref(false);
const pathDraft = ref("");
const savingPath = ref(false);

watch(
    () => failure.value?.code,
    (code) => {
        if (code === "invalid-path") {
            pathDraft.value = configuredPath.value;
            editingPath.value = true;
        }
    },
    {immediate: true},
);

function togglePathEditor(): void {
    if (!editingPath.value) {
        pathDraft.value = configuredPath.value || (overview.value?.executable ?? "");
    }
    editingPath.value = !editingPath.value;
}

async function saveCustomPath(): Promise<void> {
    if (!writable.value || savingPath.value) return;
    savingPath.value = true;
    try {
        const next = pathDraft.value.trim();
        const saved = await writer.value.write(settingDefs.value.path, next);
        if (saved) {
            editingPath.value = false;
            await props.codex.load({reconnect: true});
        }
    } finally {
        savingPath.value = false;
    }
}

async function resetAutoPath(): Promise<void> {
    if (!writable.value || savingPath.value) return;
    pathDraft.value = "";
    if (configuredPath.value === "") return;
    savingPath.value = true;
    try {
        const saved = await writer.value.write(settingDefs.value.path, "");
        if (saved) {
            editingPath.value = false;
            await props.codex.load({reconnect: true});
        }
    } finally {
        savingPath.value = false;
    }
}

const locationTitle = computed(() => {
    const version = overview.value?.version ?? null;
    const isCustom = configuredPath.value !== "";
    if (version !== null && version !== "") {
        return isCustom
            ? text("settingsPages.codex.location.customWithVersion", {version})
            : text("settingsPages.codex.location.autoWithVersion", {version});
    }
    return isCustom
        ? text("settingsPages.codex.location.custom")
        : text("settingsPages.codex.location.auto");
});

const locationPath = computed(() => (
    configuredPath.value !== ""
        ? configuredPath.value
        : overview.value?.executable ?? text("settingsPages.codex.location.autoPlaceholder")
));

// ─── 模型清单（筛选、搜索、标星、思考档、启用开关） ─────────────────────

const LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
function levelName(level: string): string {
    const normalized = level === "none" ? "off" : level;
    const known = LEVELS.find((name) => name === normalized);
    return known === undefined ? level : port.t(agentRef(`composer.thinking.${known}`));
}

const hasModelsSetting = computed(() => props.settings.declaration(settingDefs.value.models) !== null);
const localModelOverrides = shallowRef<ExternalModelsMap>({});
const modelOverrides = computed<ExternalModelsMap>(() => (
    hasModelsSetting.value ? props.settings.get(settingDefs.value.models) : localModelOverrides.value
));

const localStars = shallowRef<ReadonlySet<string>>(new Set());
function starKeyOf(modelId: string): string {
    return `external:${props.runtime}/${modelId}`;
}
function isModelStarred(modelId: string): boolean {
    const key = starKeyOf(modelId);
    if (props.picks !== null) return props.picks.current().starred.includes(key);
    return localStars.value.has(key);
}
function toggleModelStar(modelId: string): void {
    const next = !isModelStarred(modelId);
    const key = starKeyOf(modelId);
    if (props.picks !== null) {
        props.picks.star(key, next);
        return;
    }
    const copy = new Set(localStars.value);
    if (next) copy.add(key);
    else copy.delete(key);
    localStars.value = copy;
}

function isModelEnabled(modelId: string): boolean {
    return modelOverrides.value[modelId]?.enabled !== false;
}

function effectiveModelEffort(model: CodexModel): string {
    const preferred = modelOverrides.value[model.id]?.defaultEffort;
    if (preferred !== undefined && preferred !== "" && model.efforts.includes(preferred)) return preferred;
    if (model.defaultEffort !== null && model.efforts.includes(model.defaultEffort)) return model.defaultEffort;
    return model.efforts[0] ?? "";
}

async function patchModelSetting(modelId: string, patch: Partial<ExternalModelSetting>): Promise<void> {
    if (!writable.value) return;
    const currentMap = modelOverrides.value;
    const existing = currentMap[modelId] ?? {};
    const merged: ExternalModelSetting = {
        ...(existing.enabled === undefined ? {} : {enabled: existing.enabled}),
        ...(existing.defaultEffort === undefined ? {} : {defaultEffort: existing.defaultEffort}),
        ...patch,
    };
    const nextMap: Record<string, ExternalModelSetting> = {...currentMap};
    if (merged.enabled !== false && (merged.defaultEffort === undefined || merged.defaultEffort === "")) {
        delete nextMap[modelId];
    } else {
        nextMap[modelId] = {
            ...(merged.enabled === false ? {enabled: false} : {}),
            ...(merged.defaultEffort !== undefined && merged.defaultEffort !== "" ? {defaultEffort: merged.defaultEffort} : {}),
        };
    }
    if (!hasModelsSetting.value) {
        localModelOverrides.value = nextMap;
        return;
    }
    await writer.value.write(settingDefs.value.models, nextMap);
}

type ModelFilter = "all" | "reasoning" | "vision" | "enabled" | "starred" | "no_vision";
const modelFilter = ref<ModelFilter>("all");
const modelQuery = ref("");

const enrichedModels = computed(() => rawModels.value.map((model) => {
    const enabled = isModelEnabled(model.id);
    const starred = isModelStarred(model.id);
    const reasoning = model.efforts.length > 0;
    const vision = model.supportsImages !== false;
    const effortOptions: SelectOption[] = model.efforts.map((lv) => ({
        value: lv,
        label: text("settingsPages.codex.catalog.effortPrefix", {level: levelName(lv)}),
    }));
    return {
        model,
        enabled,
        starred,
        reasoning,
        vision,
        explicitVision: model.supportsImages === true,
        explicitNoVision: model.supportsImages === false,
        effortValue: effectiveModelEffort(model),
        effortOptions,
    };
}));

const enabledModelsCount = computed(() => enrichedModels.value.filter((row) => row.enabled).length);

const filterOptions = computed<FilterBarOption[]>(() => {
    const list = enrichedModels.value;
    return [
        {value: "all", label: text("settingsPages.codex.catalog.filters.all"), iconClass: "i-lucide-layout-grid", count: list.length},
        {value: "reasoning", label: text("settingsPages.codex.catalog.filters.reasoning"), iconClass: "i-lucide-brain", count: list.filter((r) => r.reasoning).length},
        {value: "vision", label: text("settingsPages.codex.catalog.filters.vision"), iconClass: "i-lucide-eye", count: list.filter((r) => r.vision).length},
        {value: "enabled", label: text("settingsPages.codex.catalog.filters.enabled"), iconClass: "i-lucide-check", count: list.filter((r) => r.enabled).length},
        {value: "starred", label: text("settingsPages.codex.catalog.filters.starred"), iconClass: "i-lucide-star", count: list.filter((r) => r.starred).length},
        {value: "no_vision", label: text("settingsPages.codex.catalog.filters.noVision"), iconClass: "i-lucide-image-off", count: list.filter((r) => r.explicitNoVision).length},
    ];
});

const filteredModels = computed(() => {
    const q = modelQuery.value.trim().toLowerCase();
    const flt = modelFilter.value;
    return enrichedModels.value.filter((row) => {
        if (q !== "" && !row.model.name.toLowerCase().includes(q) && !row.model.id.toLowerCase().includes(q)) return false;
        if (flt === "reasoning") return row.reasoning;
        if (flt === "vision") return row.vision;
        if (flt === "enabled") return row.enabled;
        if (flt === "starred") return row.starred;
        if (flt === "no_vision") return row.explicitNoVision;
        return true;
    });
});

function clearFilters(): void {
    modelFilter.value = "all";
    modelQuery.value = "";
}
</script>

<template>
    <div class="codex-page" :data-codex-page="runtime">
        <!-- 1. 头部：图标 + 名称 + 7 态圆点状态 + 查看用量 + 启用总开关 + 重新检查 -->
        <header class="codex-page__header" data-codex-header>
            <ProviderLogo :id="iconId" :name="meta.name" :size="24" />
            <div class="codex-page__header-title">
                <h2>{{ meta.name }}</h2>
                <span class="codex-page__status" :class="`codex-page__status--${statusInfo.tone}`" data-codex-state>
                    <span class="codex-page__dot" :class="`codex-page__dot--${statusInfo.tone}`" aria-hidden="true" />
                    <span>{{ statusInfo.text }}</span>
                </span>
            </div>
            <div class="codex-page__header-actions">
                <Button size="sm" variant="ghost" icon-class="i-lucide-gauge" data-codex-go-usage @click="goUsage">
                    {{ text("settingsPages.codex.viewUsage") }}
                </Button>
                <label v-if="hasEnabledSetting" class="codex-page__enable-label">
                    <span>{{ runtimeEnabled ? text("settingsPages.codex.enabledLabel") : text("settingsPages.codex.disabledLabel") }}</span>
                    <Switch
                        size="sm"
                        :model-value="runtimeEnabled"
                        :disabled="!writable"
                        :aria-label="text('settingsPages.codex.toggleAgent', {agent: meta.name})"
                        data-codex-enable-switch
                        @update:model-value="toggleRuntimeEnabled"
                    />
                </label>
                <Button
                    size="sm"
                    variant="secondary"
                    icon-class="i-lucide-refresh-cw"
                    :loading="loading"
                    data-codex-recheck
                    @click="codex.load({reconnect: true})"
                >
                    {{ text("settingsPages.codex.recheck") }}
                </Button>
            </div>
        </header>

        <!-- 2. 账号、安装引导与程序位置卡 -->
        <section class="codex-page__card" data-codex-program>
            <!-- 未安装态：安装指引 + 命令复制 + 重新检测 + 手动填路径 + 官网链接 -->
            <div v-if="failure?.code === 'not-installed'" class="codex-page__row codex-page__row--stack" data-codex-not-installed>
                <div class="codex-page__row-label">
                    <strong>{{ text("settingsPages.codex.install.missingTitle", {agent: meta.name}) }}</strong>
                    <span>{{ text("settingsPages.codex.install.missingHint") }}</span>
                </div>
                <div v-if="installCommand !== null" class="codex-page__cmd-box">
                    <code>{{ installCommand }}</code>
                    <Button size="xs" variant="ghost" data-codex-copy-install @click="copySnippet('install', installCommand)">
                        <span class="codex-page__swap">
                            <span :class="{'is-hidden': copiedKind === 'install'}">{{ text("settingsPages.codex.install.copy") }}</span>
                            <span :class="{'is-hidden': copiedKind !== 'install'}" :aria-hidden="copiedKind !== 'install'">{{ text("settingsPages.codex.install.copied") }}</span>
                        </span>
                    </Button>
                </div>
                <div class="codex-page__install-actions">
                    <Button size="sm" variant="primary" :loading="loading" @click="codex.load({reconnect: true})">
                        {{ text("settingsPages.codex.install.detect") }}
                    </Button>
                    <Button size="sm" variant="secondary" data-codex-toggle-path @click="togglePathEditor">
                        {{ editingPath ? text("settingsPages.codex.location.collapse") : text("settingsPages.codex.install.manualPath") }}
                    </Button>
                    <Button size="sm" variant="ghost" icon-class="i-lucide-external-link" data-codex-guide @click="emit('guide')">
                        {{ text("externalChats.guide") }}
                    </Button>
                </div>
            </div>

            <!-- 已安装但未登录：官方受控登录按钮 + 终端命令参考 -->
            <div v-else-if="failure?.code === 'not-logged-in'" class="codex-page__row" data-codex-login-row>
                <div class="codex-page__row-label">
                    <strong>{{ text("settingsPages.codex.auth.notLoggedInTitle") }}</strong>
                    <span>{{ text("settingsPages.codex.auth.notLoggedInHint", {command: meta.loginCommand}) }}</span>
                </div>
                <div class="codex-page__row-actions">
                    <Button
                        size="sm"
                        variant="ghost"
                        icon-class="i-lucide-copy"
                        data-codex-copy-login
                        @click="copySnippet('login', meta.loginCommand)"
                    >
                        <span class="codex-page__swap">
                            <span :class="{'is-hidden': copiedKind === 'login'}">{{ meta.loginCommand }}</span>
                            <span :class="{'is-hidden': copiedKind !== 'login'}" :aria-hidden="copiedKind !== 'login'">{{ text("settingsPages.codex.install.copied") }}</span>
                        </span>
                    </Button>
                    <Button
                        size="sm"
                        variant="primary"
                        :loading="loggingIn"
                        data-codex-login
                        @click="handleLogin"
                    >
                        {{ loggingIn ? text("settingsPages.codex.auth.loggingIn") : text("settingsPages.codex.auth.loginAction") }}
                    </Button>
                </div>
            </div>

            <!-- 已登录账号行 -->
            <div v-else-if="account !== null" class="codex-page__row" data-codex-account>
                <div class="codex-page__row-label">
                    <strong>{{ account.email ?? account.plan }}</strong>
                    <span>
                        {{ account.email !== null && account.plan !== ""
                            ? text("settingsPages.codex.auth.localLoginMeta", {plan: account.plan})
                            : text("settingsPages.codex.auth.localLoginOnly") }}
                    </span>
                </div>
                <span v-if="account.plan !== ''" class="codex-page__plan-pill">{{ account.plan }}</span>
            </div>

            <!-- 路径无效、启动失败或未连通说明 -->
            <p v-if="problemNotice !== null" class="codex-page__problem" role="alert" data-codex-problem>
                {{ problemNotice }}
            </p>

            <!-- 安静单行的程序位置与折叠编辑 -->
            <div v-if="failure?.code !== 'not-installed' || configuredPath !== '' || editingPath" class="codex-page__row codex-page__location" data-codex-location>
                <div class="codex-page__row-label">
                    <strong>{{ locationTitle }}</strong>
                    <span class="codex-page__mono">{{ locationPath }}</span>
                </div>
                <Button
                    v-if="failure?.code !== 'not-installed'"
                    size="sm"
                    variant="ghost"
                    :disabled="!writable"
                    data-codex-toggle-path
                    @click="togglePathEditor"
                >
                    {{ editingPath ? text("settingsPages.codex.location.collapse") : text("settingsPages.codex.location.edit") }}
                </Button>
            </div>

            <Collapsible :open="editingPath">
                <form class="codex-page__path-editor" data-codex-path-editor @submit.prevent="saveCustomPath">
                    <div class="codex-page__path-box">
                        <Input
                            v-model="pathDraft"
                            size="sm"
                            class="codex-page__path-input"
                            :disabled="!writable || savingPath"
                            :placeholder="text('settingsPages.codex.location.inputPlaceholder')"
                            :aria-label="text('settings.codexPath.title')"
                            data-codex-path-input
                        />
                        <button
                            v-if="configuredPath !== '' || pathDraft.trim() !== ''"
                            type="button"
                            class="codex-page__path-reset nb-ui-focus-ring"
                            :disabled="!writable || savingPath"
                            data-codex-reset-path
                            @click="resetAutoPath"
                        >
                            {{ text("settingsPages.codex.location.resetAuto") }}
                        </button>
                    </div>
                    <Button
                        type="submit"
                        size="sm"
                        variant="primary"
                        :disabled="!writable || savingPath"
                        :loading="savingPath"
                        data-codex-save-path
                    >
                        {{ text("settingsPages.codex.location.save") }}
                    </Button>
                </form>
            </Collapsible>
        </section>

        <!-- 3. 模型清单卡（无行间横线，支持搜索、带图标筛选、标星、思考档下拉与逐模型开关） -->
        <section class="codex-page__catalog-block" data-codex-catalog>
            <div class="codex-page__catalog-head">
                <h3>{{ text("settingsPages.codex.catalog.title") }}</h3>
                <span v-if="rawModels.length > 0" class="codex-page__catalog-meta">
                    {{ text("settingsPages.codex.catalog.count", {enabled: enabledModelsCount, total: rawModels.length}) }}
                    <template v-if="overview !== null">
                        · {{ text("settingsPages.codex.catalog.fetchedAt", {time: formatTime(overview.at)}) }}
                    </template>
                </span>
                <Tooltip :text="text('settingsPages.codex.catalog.refresh')">
                    <IconButton
                        size="sm"
                        variant="default"
                        icon-class="i-lucide-refresh-cw"
                        class="codex-page__catalog-refresh"
                        :aria-label="text('settingsPages.codex.catalog.refresh')"
                        :disabled="loading"
                        data-codex-refresh-models
                        @click="codex.load()"
                    />
                </Tooltip>
            </div>

            <div v-if="rawModels.length > 0" class="codex-page__toolbar">
                <FilterBar
                    v-model="modelFilter"
                    class="codex-page__filter-bar"
                    size="sm"
                    :options="filterOptions"
                    :aria-label="text('settingsPages.codex.catalog.filters.ariaLabel')"
                    data-codex-filter-bar
                />
                <Input
                    v-model="modelQuery"
                    size="sm"
                    class="codex-page__search"
                    :placeholder="text('settingsPages.codex.catalog.searchPlaceholder')"
                    :aria-label="text('settingsPages.codex.catalog.searchPlaceholder')"
                    data-codex-model-search
                />
            </div>

            <div class="codex-page__models-card">
                <div
                    v-if="loading && rawModels.length === 0"
                    class="codex-page__empty"
                    role="status"
                    aria-busy="true"
                    data-codex-catalog-loading
                >
                    <span class="i-lucide-loader-circle codex-page__spin" aria-hidden="true" />
                    <span>{{ text("settingsPages.codex.catalog.loading") }}</span>
                </div>

                <div
                    v-else-if="!usable"
                    class="codex-page__empty"
                    role="status"
                    data-codex-catalog-unready
                >
                    <span>{{ text("settingsPages.codex.catalog.notReady") }}</span>
                </div>

                <div
                    v-else-if="rawModels.length === 0 && account !== null && overview?.account?.kind === 'other'"
                    class="codex-page__empty"
                    role="status"
                >
                    <span>{{ text("settingsPages.codex.catalog.customProvider") }}</span>
                </div>

                <div
                    v-else-if="rawModels.length === 0"
                    class="codex-page__empty"
                    role="alert"
                    data-codex-catalog-failed
                >
                    <span>{{ text("settingsPages.codex.catalog.failed") }}</span>
                    <Button size="sm" variant="secondary" @click="codex.load({reconnect: true})">
                        {{ text("settingsPages.codex.catalog.retry") }}
                    </Button>
                </div>

                <div
                    v-else-if="filteredModels.length === 0"
                    class="codex-page__empty"
                    role="status"
                    data-codex-catalog-filtered-empty
                >
                    <span>{{ text("settingsPages.codex.catalog.filteredEmpty") }}</span>
                    <Button size="xs" variant="secondary" data-codex-clear-filter @click="clearFilters">
                        {{ text("settingsPages.codex.catalog.clearFilter") }}
                    </Button>
                </div>

                <ul v-else class="codex-page__model-list">
                    <li
                        v-for="row in filteredModels"
                        :key="row.model.id"
                        class="codex-page__model-row"
                        :class="{'codex-page__model-row--off': !row.enabled || !runtimeEnabled}"
                        :data-codex-model-row="row.model.id"
                    >
                        <div class="codex-page__model-ident">
                            <button
                                type="button"
                                class="codex-page__star nb-ui-focus-ring"
                                :class="{'codex-page__star--on': row.starred}"
                                :aria-pressed="row.starred ? 'true' : 'false'"
                                :aria-label="row.starred ? text('settingsPages.codex.catalog.unstar') : text('settingsPages.codex.catalog.star')"
                                :title="row.starred ? text('settingsPages.codex.catalog.unstar') : text('settingsPages.codex.catalog.star')"
                                :data-codex-star="row.model.id"
                                @click="toggleModelStar(row.model.id)"
                            >
                                <span class="i-lucide-star codex-page__star-icon" aria-hidden="true" />
                            </button>
                            <div class="codex-page__model-names">
                                <span class="codex-page__model-name">{{ row.model.name }}</span>
                                <span v-if="row.model.id !== row.model.name" class="codex-page__model-id">{{ row.model.id }}</span>
                            </div>
                        </div>

                        <div class="codex-page__model-caps">
                            <Tooltip v-if="row.reasoning" :text="text('settingsPages.codex.catalog.capReasoning')">
                                <span class="i-lucide-brain codex-page__cap-icon" aria-hidden="true" />
                            </Tooltip>
                            <Tooltip v-if="row.explicitVision" :text="text('settingsPages.codex.catalog.capVision')">
                                <span class="i-lucide-eye codex-page__cap-icon" aria-hidden="true" />
                            </Tooltip>
                            <Tooltip v-else-if="row.explicitNoVision" :text="text('settingsPages.codex.catalog.capNoVision')">
                                <span class="i-lucide-image-off codex-page__cap-icon codex-page__cap-icon--muted" aria-hidden="true" />
                            </Tooltip>
                        </div>

                        <div class="codex-page__model-effort">
                            <Select
                                v-if="row.reasoning"
                                size="sm"
                                class="codex-page__effort-select"
                                :model-value="row.effortValue"
                                :options="row.effortOptions"
                                :disabled="!writable || !runtimeEnabled || !row.enabled"
                                :aria-label="`${row.model.name} ${text('settings.codexEffort.title')}`"
                                :data-codex-model-effort="row.model.id"
                                @update:model-value="(val) => void patchModelSetting(row.model.id, {defaultEffort: String(val)})"
                            />
                            <span v-else class="codex-page__no-effort">{{ text("settingsPages.codex.catalog.noEffortShort") }}</span>
                        </div>

                        <div class="codex-page__model-switch">
                            <Switch
                                size="sm"
                                :model-value="row.enabled && runtimeEnabled"
                                :disabled="!writable || !runtimeEnabled"
                                :aria-label="text('settingsPages.codex.catalog.enableModel', {name: row.model.name})"
                                :data-codex-model-switch="row.model.id"
                                @update:model-value="(val) => void patchModelSetting(row.model.id, {enabled: val})"
                            />
                        </div>
                    </li>
                </ul>
            </div>
        </section>
    </div>
</template>

<style scoped>
.codex-page {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 20px;
    container-type: inline-size;
}

.codex-page__header {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: 12px;
}

.codex-page__header-title {
    display: flex;
    min-width: 0;
    flex: 1 1 160px;
    align-items: center;
    gap: 10px;
}

.codex-page__header-title h2 {
    margin: 0;
    font-size: var(--text-lg);
    font-weight: var(--weight-strong);
    line-height: 24px;
    color: var(--text-main);
}

.codex-page__status {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-secondary);
}

.codex-page__status--warning {
    color: var(--status-warning);
}

.codex-page__status--danger {
    color: var(--status-danger);
}

.codex-page__status--muted {
    color: var(--text-muted);
}

.codex-page__dot {
    width: 7px;
    height: 7px;
    flex-shrink: 0;
    border-radius: var(--radius-pill);
}

.codex-page__dot--ok {
    background: var(--status-success);
}

.codex-page__dot--warning {
    background: var(--status-warning);
}

.codex-page__dot--danger {
    background: var(--status-danger);
}

.codex-page__dot--muted {
    background: color-mix(in srgb, var(--text-muted) 45%, transparent);
}

.codex-page__header-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
    margin-left: auto;
}

.codex-page__enable-label {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    font-size: var(--text-xs);
    color: var(--text-secondary);
    cursor: pointer;
    user-select: none;
}

.codex-page__card {
    display: flex;
    flex-direction: column;
    padding: 4px 16px;
    border-radius: var(--radius-panel);
    background: var(--panel-surface);
    box-shadow: 0 0 0 var(--border-w) var(--divider), 0 1px 2px color-mix(in srgb, var(--shadow-color) 6%, transparent);
}

.codex-page__row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3) var(--space-5);
    padding: 12px 0;
}

.codex-page__row + .codex-page__row {
    border-top: var(--border-w) solid var(--divider);
}

.codex-page__row--stack {
    flex-direction: column;
    align-items: stretch;
}

.codex-page__row--stack > .codex-page__row-label {
    flex: 0 0 auto;
}

.codex-page__row-label {
    display: flex;
    min-width: 0;
    flex: 1 1 200px;
    flex-direction: column;
    gap: 2px;
}

.codex-page__row-label strong {
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    line-height: 20px;
    color: var(--text-main);
}

.codex-page__row-label span {
    font-size: var(--text-xs);
    line-height: 18px;
    color: var(--text-muted);
    user-select: text;
}

.codex-page__mono {
    font-family: var(--font-mono);
    overflow-wrap: anywhere;
}

.codex-page__row-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
}

.codex-page__plan-pill {
    padding: 2px 9px;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--text-main) 5%, transparent);
    font-size: var(--text-xs);
    color: var(--text-secondary);
    user-select: text;
}

.codex-page__cmd-box {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    padding: 8px 10px 8px 12px;
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--text-main) 4.5%, transparent);
}

.codex-page__cmd-box code {
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    color: var(--text-main);
    overflow-wrap: anywhere;
    user-select: text;
}

.codex-page__swap {
    display: inline-grid;
}

.codex-page__swap > span {
    grid-area: 1 / 1;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.codex-page__swap > .is-hidden {
    opacity: 0;
}

.codex-page__install-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
}

.codex-page__problem {
    margin: 0;
    padding: 10px 0;
    border-top: var(--border-w) solid var(--divider);
    font-size: var(--text-xs);
    line-height: 18px;
    color: var(--status-danger);
    user-select: text;
}

.codex-page__path-editor {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    padding: 4px 0 14px;
}

.codex-page__path-box {
    position: relative;
    display: flex;
    min-width: 220px;
    flex: 1;
    align-items: center;
}

.codex-page__path-input {
    width: 100%;
}

.codex-page__path-input :deep(input) {
    padding-right: 76px;
    font-family: var(--font-mono);
}

.codex-page__path-reset {
    position: absolute;
    right: 6px;
    height: 22px;
    padding: 0 7px;
    border: 0;
    border-radius: var(--radius-inline);
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
    color: var(--text-secondary);
    font: inherit;
    font-size: var(--text-2xs);
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.codex-page__path-reset:hover:not(:disabled) {
    background: color-mix(in srgb, var(--text-main) 11%, transparent);
    color: var(--text-main);
}

.codex-page__catalog-block {
    display: flex;
    min-width: 0;
    flex-direction: column;
    gap: 10px;
}

.codex-page__catalog-head {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    padding: 0 2px;
}

.codex-page__catalog-head h3 {
    margin: 0;
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    color: var(--text-main);
}

.codex-page__catalog-meta {
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.codex-page__catalog-refresh {
    margin-left: auto;
}

.codex-page__toolbar {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: var(--space-3);
}

.codex-page__filter-bar {
    min-width: 0;
    flex: 1;
}

.codex-page__search {
    width: 176px;
    flex-shrink: 0;
}

.codex-page__models-card {
    padding: 6px;
    border-radius: var(--radius-panel);
    background: var(--panel-surface);
    box-shadow: 0 0 0 var(--border-w) var(--divider), 0 1px 2px color-mix(in srgb, var(--shadow-color) 6%, transparent);
}

.codex-page__empty {
    display: flex;
    min-height: 92px;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: var(--space-3);
    padding: var(--space-5);
    text-align: center;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.codex-page__spin {
    width: 18px;
    height: 18px;
    animation: codex-page-spin 1s linear infinite;
}

@keyframes codex-page-spin {
    to {
        transform: rotate(360deg);
    }
}

@media (prefers-reduced-motion: reduce) {
    .codex-page__spin {
        animation: none;
    }
}

.codex-page__model-list {
    display: flex;
    margin: 0;
    padding: 0;
    list-style: none;
    flex-direction: column;
    gap: 1px;
}

/* 与 ModelRow.vue 同款零横线 38px 紧凑行，靠圆角悬停底色与列轨对齐区分。 */
.codex-page__model-row {
    display: grid;
    min-height: 38px;
    grid-template-columns: minmax(0, 1fr) 44px 116px 36px;
    align-items: center;
    gap: 8px;
    padding: 3px 10px 3px 6px;
    border-radius: var(--radius-control);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.codex-page__model-row:hover {
    background: color-mix(in srgb, var(--text-main) 4.5%, transparent);
}

.codex-page__model-ident {
    display: flex;
    min-width: 0;
    align-items: center;
    gap: 6px;
}

.codex-page__star {
    display: inline-flex;
    width: 26px;
    height: 26px;
    flex: none;
    align-items: center;
    justify-content: center;
    border: 0;
    border-radius: var(--radius-inline);
    background: transparent;
    color: color-mix(in srgb, var(--text-muted) 55%, transparent);
    cursor: pointer;
    transition: color var(--motion-fast) var(--ease-layout), background-color var(--motion-fast) var(--ease-layout);
}

.codex-page__star:hover {
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
    color: var(--text-secondary);
}

.codex-page__star--on {
    color: var(--status-warning);
}

.codex-page__star--on:hover {
    color: var(--status-warning);
}

.codex-page__star-icon {
    width: 14px;
    height: 14px;
}

.codex-page__model-names {
    display: flex;
    min-width: 0;
    align-items: baseline;
    gap: 6px;
    overflow: hidden;
}

.codex-page__model-name {
    min-width: 0;
    overflow: hidden;
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    line-height: 20px;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-main);
}

.codex-page__model-row--off .codex-page__model-name {
    font-weight: var(--weight-normal);
    color: var(--text-muted);
}

.codex-page__model-id {
    flex: 0 1 auto;
    overflow: hidden;
    font-family: var(--font-mono);
    font-size: var(--text-2xs);
    line-height: 18px;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: color-mix(in srgb, var(--text-muted) 86%, transparent);
}

.codex-page__model-caps {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    gap: 5px;
    color: var(--text-muted);
    opacity: 0.65;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.codex-page__model-row:hover .codex-page__model-caps,
.codex-page__model-row:focus-within .codex-page__model-caps {
    opacity: 1;
}

.codex-page__cap-icon {
    width: 14px;
    height: 14px;
}

.codex-page__cap-icon--muted {
    opacity: 0.6;
}

.codex-page__model-effort {
    display: flex;
    align-items: center;
    justify-content: flex-end;
}

.codex-page__effort-select {
    width: 112px;
}

.codex-page__no-effort {
    padding-right: 6px;
    font-size: var(--text-xs);
    color: var(--text-muted);
    white-space: nowrap;
}

.codex-page__model-switch {
    display: flex;
    align-items: center;
    justify-content: flex-end;
}

@container (max-width: 520px) {
    .codex-page__toolbar {
        flex-wrap: wrap;
    }

    .codex-page__search {
        width: 100%;
    }

    .codex-page__model-id {
        display: none;
    }

    .codex-page__model-row {
        grid-template-columns: minmax(0, 1fr) 28px 104px 34px;
    }
}
</style>
