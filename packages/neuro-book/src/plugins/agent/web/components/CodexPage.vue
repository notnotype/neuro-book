<script setup lang="ts">
/**
 * 设置窗口“外部 Agent”页上方的外部引擎管理分区（同名 .md；docs/specs/agent/external-sessions.md 输出 22、23）：Codex 与 Antigravity 各挂
 * 一份，展示能不能用、账号、程序位置、新对话默认的模型与思考等级、还剩多少额度。
 */
import {Badge, Button, Select} from "@notnotype/nb-ui/components";
import {agentRef} from "@notnotype/nb-agent-ui";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, onMounted} from "vue";

import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import type {SettingsService} from "nbook/shared/settings";
import SettingsActionRow from "nbook/ui/settings/SettingsActionRow.vue";
import SettingsFieldRow from "nbook/ui/settings/SettingsFieldRow.vue";
import SettingsGroup from "nbook/ui/settings/SettingsGroup.vue";

import {resolveRuntime} from "../../shared/external-chats";
import type {ExternalRuntime} from "../../shared/external-chats";
import {agentSettings} from "../../shared/settings";
import type {CodexStatus} from "../codex-status";
import {EXTERNAL_RUNTIME_META} from "../external-chats";
import {useAgentPageText} from "../text";
import CodexUsage from "./CodexUsage.vue";

defineOptions({name: "CodexPage"});

const props = withDefaults(defineProps<{
    context: SettingsPageContext;
    settings: SettingsService;
    codex: CodexStatus;
    formatTime: (at: number) => string;
    runtime?: ExternalRuntime;
}>(), {
    runtime: "codex",
});

const emit = defineEmits<{
    /** 打开官方的安装与登录说明。 */
    guide: [];
}>();

const text = useAgentPageText();
const port = useText();
const {codexPath, codexModel, codexEffort, antigravityPath, antigravityModel, antigravityEffort} = agentSettings.settings;

const meta = computed(() => EXTERNAL_RUNTIME_META[props.runtime]);
const settingDefs = computed(() => (props.runtime === "antigravity"
    ? {path: antigravityPath, model: antigravityModel, effort: antigravityEffort}
    : {path: codexPath, model: codexModel, effort: codexEffort}));

// 之后换了程序的位置，由窗口那一份状态自己重问（external-chats.ts）。
onMounted(() => void props.codex.load());

const overview = computed(() => props.codex.overview.value);
const loading = computed(() => props.codex.loading.value);
const failure = computed(() => overview.value?.failure ?? null);
const usable = computed(() => overview.value !== null && failure.value === null);

// ─── 状态与账号 ─────────────────────────────────────────────────────────

const state = computed((): {readonly tone: "neutral" | "success" | "danger"; readonly text: string} => {
    if (overview.value === null) return loading.value ? {tone: "neutral", text: text("settingsPages.codex.checking")} : {tone: "danger", text: text("settingsPages.codex.unavailable")};
    return failure.value === null
        ? {tone: "success", text: text("settingsPages.codex.ready")}
        : {tone: "danger", text: text(`externalChats.failure.${failure.value.code}.title`, {agent: meta.value.name})};
});
/** 空串占住一行：查到之后行不变高。 */
const program = computed(() => {
    const {executable, version} = overview.value ?? {};
    return [executable, version == null ? null : text("settingsPages.codex.version", {version})].filter((part) => part != null).join(" · ");
});
const problem = computed(() => {
    if (props.codex.unreachable.value !== null) return text("settingsPages.codex.unreachable", {code: props.codex.unreachable.value});
    return failure.value === null ? null : text(`externalChats.failure.${failure.value.code}.message`, {agent: meta.value.name, loginCommand: meta.value.loginCommand});
});
const account = computed(() => {
    const value = overview.value?.account;
    if (value == null) return null;
    const plan = value.plan === null || value.plan === "unknown" ? null : value.plan.split("_").map((word) => word.charAt(0).toUpperCase() + word.slice(1)).join(" ");
    const kindText = text(`settingsPages.codex.accountKinds.${value.kind}`);
    const planIncludesKind = plan !== null && plan.toLowerCase().includes(kindText.toLowerCase());
    return {email: value.email, kind: planIncludesKind ? plan! : [kindText, plan].filter((part) => part !== null).join(" ")};
});

// ─── 新对话默认 ─────────────────────────────────────────────────────────

const catalog = computed(() => (usable.value ? overview.value!.catalog : null));
const models = computed(() => catalog.value?.models ?? []);
const nameOf = (id: string | null): string => models.value.find((model) => model.id === id)?.name ?? id ?? "";
const LEVELS = ["off", "minimal", "low", "medium", "high", "xhigh", "max"] as const;
/** 以后加的等级没有译名，照原样写；ACP 的 `none` 同 `off`。 */
const levelName = (level: string): string => {
    const normalized = level === "none" ? "off" : level;
    const known = LEVELS.find((name) => name === normalized);
    return known === undefined ? level : port.t(agentRef(`composer.thinking.${known}`));
};

const chosen = computed(() => ({model: props.settings.get(settingDefs.value.model) || null, effort: props.settings.get(settingDefs.value.effort) || null}));
/** 新对话实际用的；没有清单时为 null。 */
const effective = computed(() => (models.value.length === 0 ? null : resolveRuntime(catalog.value!, [chosen.value])));
const follow = (name: string | null): {value: string; label: string} => ({
    value: "",
    label: name === null ? text("settingsPages.codex.follow", {agent: meta.value.name}) : text("settingsPages.codex.followNamed", {agent: meta.value.name, name}),
});
/** 存着的那个不在清单里时也列出来：看得到自己选的是什么，换掉由用户决定。 */
const withStored = (options: {value: string; label: string}[], stored: string | null, label: (value: string) => string): {value: string; label: string}[] => (stored === null || options.some(({value}) => value === stored) ? options : [...options, {value: stored, label: label(stored)}]);

const modelOptions = computed(() => withStored([
    follow(effective.value === null ? null : nameOf(resolveRuntime(catalog.value!, []).model)),
    ...models.value.map(({id, name}) => ({value: id, label: name})),
], chosen.value.model, nameOf));
const efforts = computed(() => models.value.find(({id}) => id === effective.value?.model)?.efforts ?? []);
const effortOptions = computed(() => {
    const followed = effective.value === null || efforts.value.length === 0 ? null : resolveRuntime(catalog.value!, [{model: effective.value.model, effort: null}]).effort;
    return withStored([follow(followed === null ? null : levelName(followed)), ...efforts.value.map((level) => ({value: level, label: levelName(level)}))], chosen.value.effort, levelName);
});
const unavailable = computed(() => (models.value.length === 0 ? text("settingsPages.codex.needsCodex", {agent: meta.value.name}) : null));
const effortInactive = computed(() => unavailable.value ?? (efforts.value.length === 0 ? text("settingsPages.codex.noEffort", {name: nameOf(effective.value!.model)}) : null));
const modelNote = computed(() => (effective.value !== null && chosen.value.model !== null && effective.value.model !== chosen.value.model ? text("settingsPages.codex.missingModel", {name: nameOf(effective.value.model)}) : null));
const effortNote = computed(() => {
    const {effort} = effective.value ?? {effort: null};
    return effort !== null && chosen.value.effort !== null && effort !== chosen.value.effort ? text("settingsPages.codex.missingEffort", {name: nameOf(effective.value!.model), effort: levelName(effort)}) : null;
});
</script>

<template>
    <div class="codex-page" :data-codex-page="runtime">
        <SettingsGroup :title="meta.name">
            <SettingsActionRow v-slot="action" :title="text('settingsPages.codex.program')" :description="program" :status="problem" tone="danger" data-codex-program>
                <Badge :tone="state.tone" variant="soft" data-codex-state>{{ state.text }}</Badge>
                <Button v-if="failure?.code === 'not-installed'" size="sm" variant="ghost" :aria-describedby="action.describedby" data-codex-guide @click="emit('guide')">{{ text("externalChats.guide") }}</Button>
                <Button size="sm" variant="secondary" icon-class="i-lucide-refresh-cw" :loading="loading" :aria-describedby="action.describedby" data-codex-recheck @click="codex.load({reconnect: true})">{{ text("settingsPages.codex.recheck") }}</Button>
            </SettingsActionRow>
            <SettingsActionRow v-if="account !== null" :title="text('settingsPages.codex.account')" :description="account.email" data-codex-account>
                <span class="codex-page__plan">{{ account.kind }}</span>
            </SettingsActionRow>
            <SettingsFieldRow :context="context" :settings="settings" :setting="settingDefs.path" />
        </SettingsGroup>

        <SettingsGroup :title="text('settingsPages.codex.defaults')">
            <SettingsFieldRow :context="context" :settings="settings" :setting="settingDefs.model" :inactive="unavailable">
                <template #default="field">
                    <Select :id="field.id" :model-value="field.value" :options="modelOptions" :disabled="field.disabled" :width="240" :aria-describedby="field.describedby" data-codex-model @update:model-value="(value) => field.write(value)" />
                </template>
                <template v-if="modelNote !== null" #below><p class="codex-page__note" role="status">{{ modelNote }}</p></template>
            </SettingsFieldRow>
            <SettingsFieldRow :context="context" :settings="settings" :setting="settingDefs.effort" :inactive="effortInactive">
                <template #default="field">
                    <Select :id="field.id" :model-value="field.value" :options="effortOptions" :disabled="field.disabled" :width="240" :aria-describedby="field.describedby" data-codex-effort @update:model-value="(value) => field.write(value)" />
                </template>
                <template v-if="effortNote !== null" #below><p class="codex-page__note" role="status">{{ effortNote }}</p></template>
            </SettingsFieldRow>
        </SettingsGroup>

        <SettingsGroup v-if="usable" :title="text('externalChats.usage.title', {agent: meta.name})">
            <template #actions>
                <span class="codex-page__time">{{ text("externalChats.usage.updatedAt", {time: formatTime(overview!.at)}) }}</span>
                <Button size="sm" variant="ghost" icon-class="i-lucide-refresh-cw" :loading="loading" data-codex-usage-refresh @click="codex.load()">{{ text("externalChats.usage.refresh") }}</Button>
            </template>
            <CodexUsage class="codex-page__usage" :overview="overview" :format-time="formatTime" :runtime="runtime" />
        </SettingsGroup>
    </div>
</template>

<style scoped>
.codex-page__plan {
    font-size: var(--text-sm);
    color: var(--text-secondary);
    user-select: text;
}

.codex-page__note {
    margin: 0;
    padding-top: var(--space-3);
    font-size: var(--text-xs);
    line-height: 18px;
    color: color-mix(in srgb, var(--status-warning) 65%, var(--text-main));
    user-select: text;
}

.codex-page__time {
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.codex-page__usage {
    padding-block: var(--space-6);
}
</style>
