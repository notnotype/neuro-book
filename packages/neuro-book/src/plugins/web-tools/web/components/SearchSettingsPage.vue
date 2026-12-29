<script setup lang="ts">
import {Button, ChoiceGroup, Collapsible, Input, NumberInput, TagInput} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, nextTick, onMounted, reactive, ref, watch} from "vue";

import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import type {SettingDefinition, SettingsFailure, SettingsService} from "nbook/shared/settings";
import ProviderLogo from "nbook/ui/provider-icons/ProviderLogo.vue";
import {settingsFailureText} from "nbook/ui/settings/setting-text";
import SettingsActionRow from "nbook/ui/settings/SettingsActionRow.vue";
import SettingsDisclosureRow from "nbook/ui/settings/SettingsDisclosureRow.vue";
import SettingsGroup from "nbook/ui/settings/SettingsGroup.vue";
import SettingsRow from "nbook/ui/settings/SettingsRow.vue";

import {PROVIDER_LABELS, WEB_PROVIDERS} from "../../shared/contracts";
import type {WebProviderId} from "../../shared/contracts";
import {MAX_BLOCKED_SITES, RESULT_COUNT_MAX, RESULT_COUNT_MIN, webSettings} from "../../shared/settings";
import {normalizeSite} from "../../shared/sites";
import type {SearchStore, WebFailure} from "../search-store";
import {failureDetail, failureReason, useWebText} from "../text";
import ApiKeyField from "./ApiKeyField.vue";

/**
 * “本领与联网”页的“上网查资料”一组（docs/specs/web/settings-page.md）：一张卡片，先选用谁搜，密钥、检测、接口地址都跟着选的那家
 * 换。密钥与检测在数据模块里，各设置项经传入的配置服务读写用户层，写失败都交给窗口通知。
 *
 * “等着启用”（输出 11）只在页面里：选了一家没密钥的、而使用中的那家能用时，先不写设置，卡片换成这家、焦点进它的密钥框，等这家的
 * 密钥写入成功再写；选回使用中的那家、清除这家的密钥时作废，页面卸载时随之丢掉。
 */
const props = defineProps<{
    store: SearchStore;
    settings: SettingsService;
    writable: boolean;
    reportWriteFailure: SettingsPageContext["reportWriteFailure"];
}>();

const text = useWebText();
const port = useText();
const {provider: providerSetting, resultCount, blockedSites, tavilySearchDepth, deepseekBaseUrl, tavilyBaseUrl} = webSettings.settings;
const BASE_URLS: Readonly<Record<WebProviderId, SettingDefinition<string>>> = {deepseek: deepseekBaseUrl, tavily: tavilyBaseUrl};

onMounted(() => void props.store.start());

const disabled = computed(() => !props.store.available.value || !props.writable);
const keysUnreadable = computed(() => props.store.statusFailure.value?.code === "credentials-unavailable");

function keyState(provider: WebProviderId): "loading" | "set" | "unset" {
    const status = props.store.status.value;
    // 没取到状态时不说“未设置”（输出 2）；只有密钥文件读不了时按未设置画：在这里写入会覆盖它。
    if (status === null) return keysUnreadable.value ? "unset" : "loading";
    return status.providers[provider].hasKey ? "set" : "unset";
}

// ---- 写设置 ----
function reportSettingFailure(subject: string, code: SettingsFailure, detail: string): void {
    props.reportWriteFailure(subject, {reason: settingsFailureText(code, port), detail, uncertain: code === "unknown-outcome"});
}
async function write<T>(setting: SettingDefinition<T>, subject: string, value: T | undefined): Promise<boolean> {
    const result = await props.settings.update(setting, value as never, {layer: "user"});
    if (!result.ok) reportSettingFailure(subject, result.code, result.detail);
    return result.ok;
}
const settingTitle = (setting: SettingDefinition<unknown>): string => {
    const title = props.settings.declaration(setting)?.title;
    return title === undefined ? setting.key : port.t(title);
};

// ---- 用谁搜（输出 11） ----
const using = computed(() => props.settings.get(providerSetting));
/** 等着启用的那家；不在等时为 null。 */
const pending = ref<WebProviderId | null>(null);
/** 正在写进设置的那家：写完之前卡片已经换成它。 */
const switching = ref<WebProviderId | null>(null);
/** 卡片此刻写的是哪一家。 */
const shown = computed(() => switching.value ?? pending.value ?? using.value);
const providerOptions = WEB_PROVIDERS.map((provider) => ({value: provider, label: PROVIDER_LABELS[provider]}));
const keyField = ref<{focus(): void} | null>(null);

async function useProvider(provider: WebProviderId): Promise<void> {
    switching.value = provider;
    await write(providerSetting, settingTitle(providerSetting), provider);
    if (switching.value === provider) switching.value = null;
}
async function choose(provider: WebProviderId): Promise<void> {
    if (provider === shown.value) return;
    pending.value = null;
    if (provider === using.value && switching.value === null) return;
    if (keyState(provider) !== "set" && keyState(using.value) === "set") {
        pending.value = provider;
        await nextTick();
        keyField.value?.focus();
        return;
    }
    await useProvider(provider);
}

// ---- 密钥与检测 ----
/** 框里有失焦就会交出的输入。第一次填写时还没有密钥，点“检测”先让框失焦写入，数据模块让检测排在这次写入后面（输出 8）。 */
const draftPending = ref(false);
const checking = (provider: WebProviderId): boolean => props.store.checks.get(provider)?.status === "running";
const canCheck = (provider: WebProviderId): boolean => !disabled.value && !checking(provider) && (keyState(provider) === "set" || draftPending.value || props.store.writing.has(provider));

const formatTime = (at: number): string => new Date(at).toLocaleTimeString(undefined, {hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false});
/** 检测那一行下面的状态；没检测过时为 null。 */
function checkStatus(provider: WebProviderId): {readonly tone: "info" | "success" | "danger"; readonly text: string} | null {
    const state = props.store.checks.get(provider);
    if (state === undefined) return null;
    if (state.status === "running") return {tone: "info", text: text("check.running")};
    const label = PROVIDER_LABELS[provider];
    // 检测不保存东西：结果未知时不借写入的说法（“可能没有保存”），只说不确定发没发出去（发出去了就计过一次费）。
    if (state.status === "error") return {tone: "danger", text: state.failure.code === "unknown-outcome" ? text("check.unknown") : text("check.notRun", {reason: failureReason(port, state.failure, label)})};
    if (state.result.ok) return {tone: "success", text: text("check.passed", {time: formatTime(state.at)})};
    return {tone: "danger", text: text("check.failed", {reason: failureReason(port, {code: state.result.code, detail: state.result.detail}, label)})};
}

/** 密钥那一行下面的状态：等着启用时写怎么启用；使用中却没有密钥时写“未填写”（输出 11）。 */
function keyNotice(provider: WebProviderId): string | undefined {
    if (pending.value === provider) return text("key.pendingUse", {provider: PROVIDER_LABELS[provider], using: PROVIDER_LABELS[using.value]});
    if (provider === using.value && keyState(provider) === "unset") return text("key.missing");
    return undefined;
}

async function written(provider: WebProviderId, action: "set" | "clear", result: Promise<{readonly ok: true} | {readonly ok: false; readonly failure: WebFailure}>): Promise<void> {
    const outcome = await result;
    if (outcome.ok) {
        if (pending.value !== provider) return;
        // 等着启用的那家有了密钥：替人把它设成使用中（输出 11）；清除了它的密钥则等待作废。先记下正在写它，卡片不闪回原来那家。
        const switched = action === "set" ? useProvider(provider) : Promise.resolve();
        pending.value = null;
        await switched;
        return;
    }
    const label = PROVIDER_LABELS[provider];
    const reason = text("writeFailed", {reason: failureReason(port, outcome.failure, label)});
    props.reportWriteFailure(text("subject.key", {provider: label}), {reason, ...failureDetail(outcome.failure), uncertain: outcome.failure.code === "unknown-outcome"});
}

// ---- 接口地址（输出 13） ----
/** 用户层里这一项写了的值；没写、层不可用时为 undefined。 */
function userValue<T>(setting: SettingDefinition<T>): unknown {
    const layer = props.settings.inspect(setting).user;
    return layer.status === "ok" || layer.status === "invalid" ? layer.value : undefined;
}
/** 改过的默认展开；之后按用户的开合。 */
const addressOpen = reactive<Record<WebProviderId, boolean>>({deepseek: userValue(deepseekBaseUrl) !== undefined, tavily: userValue(tavilyBaseUrl) !== undefined});

/** 接口地址要能解析成 http 或 https 网址、带主机、不含空白（输出 13）。 */
function isHttpUrl(value: string): boolean {
    if (/\s/u.test(value)) return false;
    try {
        const url = new URL(value);
        return (url.protocol === "http:" || url.protocol === "https:") && url.hostname !== "";
    } catch {
        return false;
    }
}

/** 接口地址框里的草稿：改过、还没交出去时不被设置的变化打断；失焦或回车时交出。 */
const urlDraft = ref<string | null>(null);
const urlProblem = ref("");
const urlValue = computed(() => urlDraft.value ?? (userValue(BASE_URLS[shown.value]) as string | undefined) ?? "");
function commitUrl(provider: WebProviderId): void {
    const draft = urlDraft.value;
    if (draft === null) return;
    const value = draft.trim();
    if (value !== "" && !isHttpUrl(value)) {
        urlProblem.value = text("advanced.urlInvalid");
        return;
    }
    urlProblem.value = "";
    urlDraft.value = null;
    // 清空：去掉用户层的值，回到缺省地址。
    void write(BASE_URLS[provider], settingTitle(BASE_URLS[provider]), value === "" ? undefined : value);
}
const depthOptions = computed(() => [
    {value: "basic", label: text("settings.tavilySearchDepth.choices.basic.title")},
    {value: "advanced", label: text("settings.tavilySearchDepth.choices.advanced.title")},
]);

// ---- 每次看几条、不去这些网站（输出 12） ----
const countDraft = ref<string | null>(null);
const countProblem = ref("");
const countValue = computed(() => countDraft.value ?? String(props.settings.get(resultCount)));
function editCount(value: string): void {
    countDraft.value = value;
    const parsed = Number(value);
    if (!Number.isInteger(parsed) || parsed < RESULT_COUNT_MIN || parsed > RESULT_COUNT_MAX) {
        countProblem.value = text("rules.countInvalid", {min: RESULT_COUNT_MIN, max: RESULT_COUNT_MAX});
        return;
    }
    countProblem.value = "";
    void write(resultCount, settingTitle(resultCount), parsed).then(() => {
        if (countDraft.value === value) countDraft.value = null;
    });
}

const blockedProblem = ref("");
const blocked = computed(() => props.settings.get(blockedSites));
/**
 * 标签输入交来的整串：一项里有空白（粘贴了几行或几个空格隔开的域名）时先拆开，再逐项归一化（shared/sites.ts）。有一项不像域名、
 * 或多于上限时原位提示、整串不写（输出 12）。
 */
function editBlocked(values: readonly string[]): void {
    const next: string[] = [];
    for (const value of values.flatMap((item) => item.split(/\s+/u)).filter((item) => item !== "")) {
        const site = normalizeSite(value);
        if (site === null) {
            blockedProblem.value = text("rules.blockedInvalid", {value});
            return;
        }
        if (!next.includes(site)) next.push(site);
    }
    if (next.length > MAX_BLOCKED_SITES) {
        blockedProblem.value = text("rules.blockedTooMany", {max: MAX_BLOCKED_SITES});
        return;
    }
    blockedProblem.value = "";
    void write(blockedSites, settingTitle(blockedSites), next);
}

/**
 * 粘贴几行：单行输入框会把换行直接去掉（`a.com⏎b.com` 变成 `a.comb.com`），所以在粘贴时先拿剪贴板原文按空白拆开，自己加进去；
 * 不含空白的照常交给标签输入（它按逗号、顿号拆）。
 */
function pasteBlocked(event: ClipboardEvent): void {
    const pasted = event.clipboardData?.getData("text/plain") ?? "";
    if (!/\s/u.test(pasted.trim())) return;
    event.preventDefault();
    editBlocked([...blocked.value, ...pasted.split(/[\s,，、]+/u)]);
}

// 换了一家：接口地址的草稿与原位提示不跨家留；密钥框随这家重建，框里没交出的输入也没了。
watch(shown, () => {
    urlDraft.value = null;
    urlProblem.value = "";
    draftPending.value = false;
});
// 设置的值从别处变了（设置行的“还原”、设置文件、另一个窗口）：框里的草稿与原位提示作废，跟着新值。
watch(() => props.settings.get(resultCount), () => {
    countDraft.value = null;
    countProblem.value = "";
});
// 没写成的输入在标签输入自己手里，跟着新值的是标签；这里只清原位提示。拼成串比较：取值可能每次是新数组。
watch(() => props.settings.get(blockedSites).join("\n"), () => {
    blockedProblem.value = "";
});
watch(() => props.settings.get(BASE_URLS[shown.value]), () => {
    urlDraft.value = null;
    urlProblem.value = "";
});
</script>

<template>
    <SettingsGroup :title="text('settingsPages.search.title')" :data-search-detail="shown" data-search-settings>
        <p v-if="!store.available.value" class="search-settings__notice" role="status" data-search-readonly>{{ text("readOnly") }}</p>
        <p v-else-if="keysUnreadable" class="search-settings__notice search-settings__notice--error" role="alert" data-search-keys-unreadable>{{ text("keysUnreadable") }}</p>

        <SettingsRow :settings="settings" :setting="providerSetting" layer="user">
            <template #default="row">
                <ChoiceGroup
                    :model-value="shown"
                    :options="providerOptions"
                    size="sm"
                    :aria-label="row.label"
                    :describedby="row.describedby"
                    :disabled="row.disabled || disabled"
                    data-search-provider
                    @update:model-value="(value) => choose(value as WebProviderId)"
                >
                    <template #option-prefix="{option}"><ProviderLogo :id="String(option.value)" :name="option.label ?? ''" :size="16" aria-hidden="true" /></template>
                </ChoiceGroup>
            </template>
        </SettingsRow>

        <ApiKeyField
            :key="shown"
            ref="keyField"
            :state="keyState(shown)"
            :service="PROVIDER_LABELS[shown]"
            :disabled="disabled"
            :tip="shown === 'deepseek' ? text('key.deepseekTip') : undefined"
            :notice="keyNotice(shown)"
            @set="(value) => written(shown, 'set', store.setKey(shown, value))"
            @clear="written(shown, 'clear', store.clearKey(shown))"
            @pending="(value) => (draftPending = value)"
        />

        <!-- 搜得多细只有 Tavily 有：和检测放在卡片的同一格里，收起时不多留一条行间的线。 -->
        <div>
            <SettingsActionRow
                :title="text('check.title')"
                :description="text('check.cost')"
                :status="checkStatus(shown)?.text ?? null"
                :tone="checkStatus(shown)?.tone ?? 'info'"
                data-search-check-row
            >
                <template #default="{describedby}">
                    <Button
                        size="sm"
                        variant="secondary"
                        :disabled="!canCheck(shown)"
                        :aria-label="text('check.actionFor', {provider: PROVIDER_LABELS[shown]})"
                        :aria-describedby="describedby"
                        data-search-check
                        @click="store.check(shown)"
                    >{{ checking(shown) ? text("check.running") : text("check.action") }}</Button>
                </template>
            </SettingsActionRow>
            <Collapsible :open="shown === 'tavily'">
                <SettingsRow class="search-settings__depth" :settings="settings" :setting="tavilySearchDepth" layer="user">
                    <template #default="row">
                        <ChoiceGroup
                            :model-value="row.value as string"
                            :options="depthOptions"
                            size="sm"
                            :aria-label="row.label"
                            :describedby="row.describedby"
                            :disabled="row.disabled || disabled"
                            data-search-depth
                            @update:model-value="(value) => write(tavilySearchDepth, row.label, value as 'basic' | 'advanced')"
                        />
                    </template>
                </SettingsRow>
            </Collapsible>
        </div>

        <SettingsRow :settings="settings" :setting="resultCount" layer="user">
            <template #default="row">
                <NumberInput
                    :id="row.id"
                    class="search-settings__number"
                    :model-value="countValue"
                    :min="String(RESULT_COUNT_MIN)"
                    :max="String(RESULT_COUNT_MAX)"
                    :invalid="countProblem !== ''"
                    :disabled="row.disabled || disabled"
                    :aria-describedby="row.describedby"
                    data-search-count
                    @update:model-value="editCount"
                />
            </template>
            <template v-if="countProblem !== ''" #below><p class="search-settings__problem" role="alert">{{ countProblem }}</p></template>
        </SettingsRow>

        <SettingsRow :settings="settings" :setting="blockedSites" layer="user" wide>
            <template #default="row">
                <div class="search-settings__blocked" @paste.capture="pasteBlocked">
                    <TagInput
                        :id="row.id"
                        :model-value="[...blocked]"
                        :placeholder="text('rules.blockedPlaceholder')"
                        :invalid="blockedProblem !== ''"
                        :disabled="row.disabled || disabled"
                        :aria-describedby="row.describedby"
                        data-search-blocked
                        @update:model-value="editBlocked"
                    />
                </div>
            </template>
            <template v-if="blockedProblem !== ''" #below><p class="search-settings__problem" role="alert">{{ blockedProblem }}</p></template>
        </SettingsRow>

        <SettingsDisclosureRow
            :title="text('advanced.title')"
            :description="settings.get(BASE_URLS[shown])"
            :open="addressOpen[shown]"
            :toggle-attrs="{'data-search-advanced': ''}"
            @toggle="addressOpen[shown] = !addressOpen[shown]"
        >
            <SettingsRow class="search-settings__address" :settings="settings" :setting="BASE_URLS[shown]" layer="user" wide>
                <template #default="row">
                    <Input
                        :id="row.id"
                        size="sm"
                        :model-value="urlValue"
                        :placeholder="settings.inspect(BASE_URLS[shown]).default"
                        :invalid="urlProblem !== ''"
                        :disabled="row.disabled || disabled"
                        :aria-describedby="row.describedby"
                        data-search-base-url
                        @update:model-value="(value) => (urlDraft = value)"
                        @keydown.enter="commitUrl(shown)"
                        @focusout="commitUrl(shown)"
                    />
                </template>
                <template v-if="urlProblem !== ''" #below><p class="search-settings__problem" role="alert">{{ urlProblem }}</p></template>
            </SettingsRow>
        </SettingsDisclosureRow>
    </SettingsGroup>
</template>

<style scoped>
.search-settings__notice {
    margin: 0;
    padding-block: var(--space-5);
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
    color: var(--text-secondary);
}

.search-settings__notice--error {
    color: var(--status-danger);
}

.search-settings__depth {
    border-top: var(--border-w) solid var(--divider);
}

.search-settings__blocked {
    width: 100%;
}

.search-settings__number {
    width: 120px;
}

.search-settings__address {
    padding: 0 var(--space-6) var(--space-6);
}

.search-settings__problem {
    margin: 0;
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    color: var(--status-danger);
}
</style>
