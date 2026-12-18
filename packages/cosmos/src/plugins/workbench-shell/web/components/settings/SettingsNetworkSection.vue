<script setup lang="ts">
import {computed, onMounted, reactive, ref, watch} from "vue";

import {Button, Input} from "@notnotype/nb-ui/components";

import {COSMOS_NETWORK_CHANNELS, PROXY_PROTOCOLS} from "cosmos/plugins/network/shared/contracts";
import type {
    ChannelProxyPolicy,
    CosmosNetworkChannel,
    CosmosNetworkConfigUpdateInput,
    GlobalProxyMode,
    ProxyProtocol,
} from "cosmos/plugins/network/shared/contracts";

import type {Workbench} from "../../state/workbench";
import {useCosmosText} from "../../text";

const props = defineProps<{
    workbench: Workbench;
}>();

const text = useCosmosText();
const config = computed(() => props.workbench.networkConfig.value);
const testResult = computed(() => props.workbench.networkTest.value);

const GLOBAL_MODES: ReadonlyArray<GlobalProxyMode> = ["system", "custom", "direct"];
const CHANNEL_POLICIES: ReadonlyArray<ChannelProxyPolicy> = ["global", "custom", "direct"];

const globalForm = reactive({
    mode: "system" as GlobalProxyMode,
    protocol: "http" as ProxyProtocol,
    host: "",
    port: "",
    username: "",
    password: "",
});

interface ChannelDraft {
    policy: ChannelProxyPolicy;
    protocol: ProxyProtocol;
    host: string;
    port: string;
    username: string;
    password: string;
}

const channelForms = reactive<Record<CosmosNetworkChannel, ChannelDraft>>({
    bilibili: {policy: "global", protocol: "http", host: "", port: "", username: "", password: ""},
    x: {policy: "global", protocol: "http", host: "", port: "", username: "", password: ""},
    rss: {policy: "global", protocol: "http", host: "", port: "", username: "", password: ""},
    media: {policy: "global", protocol: "http", host: "", port: "", username: "", password: ""},
});

const savingGlobal = ref(false);
const savingChannels = ref(false);
const initialized = ref(false);

function hydrateFromConfig(): void {
    const current = config.value;
    if (current === null) return;
    globalForm.mode = current.global.mode;
    globalForm.protocol = current.global.protocol;
    globalForm.host = current.global.host;
    globalForm.port = current.global.port === null ? "" : String(current.global.port);
    globalForm.username = current.global.username ?? "";
    globalForm.password = "";
    for (const ch of COSMOS_NETWORK_CHANNELS) {
        const entry = current.channels[ch];
        channelForms[ch].policy = entry.policy;
        channelForms[ch].protocol = entry.protocol;
        channelForms[ch].host = entry.host;
        channelForms[ch].port = entry.port === null ? "" : String(entry.port);
        channelForms[ch].username = entry.username ?? "";
        channelForms[ch].password = "";
    }
    initialized.value = true;
}

watch(
    config,
    (value) => {
        if (value !== null && !initialized.value) {
            hydrateFromConfig();
        }
    },
    {immediate: true},
);

onMounted(() => {
    void props.workbench.loadNetworkConfig();
});

function parsePort(raw: string): number | null {
    const trimmed = raw.trim();
    if (trimmed === "") return null;
    const num = Number(trimmed);
    return Number.isInteger(num) && num >= 1 && num <= 65535 ? num : null;
}

async function onSaveGlobal(clearCredentials = false): Promise<void> {
    if (savingGlobal.value) return;
    const password = globalForm.password;
    // 提交前立即清空页面密码框，绝不滞留明文
    globalForm.password = "";
    savingGlobal.value = true;
    try {
        const payload: CosmosNetworkConfigUpdateInput = {
            global: {
                mode: globalForm.mode,
                protocol: globalForm.protocol,
                host: globalForm.host.trim(),
                port: parsePort(globalForm.port),
                ...(clearCredentials
                    ? {clearCredentials: true}
                    : {
                        ...(globalForm.username.trim() !== "" ? {username: globalForm.username.trim()} : {}),
                        ...(password !== "" ? {password} : {}),
                    }),
            },
        };
        const ok = await props.workbench.saveNetworkConfig(payload);
        if (ok) hydrateFromConfig();
    } finally {
        savingGlobal.value = false;
    }
}

async function onSaveChannels(clearChannel?: CosmosNetworkChannel): Promise<void> {
    if (savingChannels.value) return;
    savingChannels.value = true;
    try {
        const channelsPatch: NonNullable<CosmosNetworkConfigUpdateInput["channels"]> = {};
        for (const ch of COSMOS_NETWORK_CHANNELS) {
            const draft = channelForms[ch];
            const password = draft.password;
            draft.password = "";
            channelsPatch[ch] = {
                policy: draft.policy,
                protocol: draft.protocol,
                host: draft.host.trim(),
                port: parsePort(draft.port),
                ...(clearChannel === ch
                    ? {clearCredentials: true}
                    : {
                        ...(draft.username.trim() !== "" ? {username: draft.username.trim()} : {}),
                        ...(password !== "" ? {password} : {}),
                    }),
            };
        }
        const ok = await props.workbench.saveNetworkConfig({channels: channelsPatch});
        if (ok) hydrateFromConfig();
    } finally {
        savingChannels.value = false;
    }
}

async function onTest(channel: "global" | CosmosNetworkChannel): Promise<void> {
    await props.workbench.testNetwork({channel});
}
</script>

<template>
    <section class="flex flex-col gap-5" data-cosmos-settings-section="network">
        <!-- 1. 全局代理配置与一键测速 -->
        <article class="cosmos-settings-card">
            <div class="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h2 class="text-[length:var(--text-lg)] font-semibold leading-snug" style="color: var(--text-main);">
                        {{ text.t("settings.network.globalTitle") }}
                    </h2>
                    <p class="mt-1 text-[length:var(--text-xs)] leading-relaxed" style="color: var(--text-muted);">
                        {{ text.t("settings.network.globalSubtitle") }}
                    </p>
                </div>

                <div class="flex flex-wrap items-center gap-2">
                    <span
                        class="cosmos-pill font-medium"
                        :class="config?.global.mode === 'custom' ? 'cosmos-pill-pine' : ''"
                        data-cosmos-network-mode-badge
                    >
                        {{ text.t(`settings.network.mode.${config?.global.mode ?? globalForm.mode}`) }}
                    </span>
                    <span v-if="config?.global.hasCredentials" class="cosmos-pill cosmos-pill-pine" data-cosmos-network-global-secret>
                        {{ text.t("settings.network.credsEncrypted") }}
                    </span>
                </div>
            </div>

            <!-- 全局代理模式切换 -->
            <div class="cosmos-seg-tray self-start" role="group" :aria-label="text.t('settings.network.globalModeLabel')">
                <button
                    v-for="mode in GLOBAL_MODES"
                    :key="mode"
                    type="button"
                    class="cosmos-seg-option"
                    :data-active="globalForm.mode === mode"
                    :data-cosmos-network-mode="mode"
                    @click="globalForm.mode = mode"
                >
                    {{ text.t(`settings.network.mode.${mode}`) }}
                </button>
            </div>

            <!-- 进程环境变量代理提示 -->
            <div class="cosmos-settings-well flex flex-wrap items-center justify-between gap-2">
                <span class="text-[length:var(--text-xs)]" style="color: var(--text-secondary);">
                    {{
                        config?.env.detected
                            ? text.t("settings.network.envDetected", {key: config.env.envKey ?? "HTTP_PROXY", origin: config.env.origin ?? ""})
                            : text.t("settings.network.envNone")
                    }}
                </span>
                <span class="font-[family-name:var(--font-mono)] text-[length:var(--text-xs)]" style="color: var(--text-muted);">
                    HTTP_PROXY / HTTPS_PROXY
                </span>
            </div>

            <!-- 自定义全局代理表单 -->
            <form
                v-if="globalForm.mode === 'custom'"
                class="flex flex-col gap-3"
                data-cosmos-network-global-form
                @submit.prevent="void onSaveGlobal(false)"
            >
                <div class="grid grid-cols-1 gap-3 sm:grid-cols-[150px_1fr_120px]">
                    <label class="flex flex-col gap-1.5">
                        <span class="text-[length:var(--text-xs)] font-medium" style="color: var(--text-secondary);">
                            {{ text.t("settings.network.protocolLabel") }}
                        </span>
                        <select
                            v-model="globalForm.protocol"
                            class="h-9 rounded-[10px] border border-[var(--border-color)] px-2.5 text-[length:var(--cosmos-body-sm)]"
                            style="background: var(--bg-input); color: var(--text-main);"
                            data-cosmos-network-global-protocol
                        >
                            <option v-for="proto in PROXY_PROTOCOLS" :key="proto" :value="proto">{{ proto.toUpperCase() }}</option>
                        </select>
                    </label>
                    <label class="flex flex-col gap-1.5">
                        <span class="text-[length:var(--text-xs)] font-medium" style="color: var(--text-secondary);">
                            {{ text.t("settings.network.hostLabel") }}
                        </span>
                        <Input
                            v-model="globalForm.host"
                            autocomplete="off"
                            :placeholder="text.t('settings.network.hostPlaceholder')"
                            data-cosmos-network-global-host
                        />
                    </label>
                    <label class="flex flex-col gap-1.5">
                        <span class="text-[length:var(--text-xs)] font-medium" style="color: var(--text-secondary);">
                            {{ text.t("settings.network.portLabel") }}
                        </span>
                        <Input
                            v-model="globalForm.port"
                            autocomplete="off"
                            placeholder="7890"
                            data-cosmos-network-global-port
                        />
                    </label>
                </div>

                <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <label class="flex flex-col gap-1.5">
                        <span class="text-[length:var(--text-xs)] font-medium" style="color: var(--text-secondary);">
                            {{ text.t("settings.network.usernameLabel") }}
                        </span>
                        <Input
                            v-model="globalForm.username"
                            autocomplete="off"
                            :placeholder="text.t('settings.network.usernamePlaceholder')"
                            data-cosmos-network-global-user
                        />
                    </label>
                    <label class="flex flex-col gap-1.5">
                        <span class="text-[length:var(--text-xs)] font-medium" style="color: var(--text-secondary);">
                            {{ text.t("settings.network.passwordLabel") }}
                        </span>
                        <Input
                            v-model="globalForm.password"
                            type="password"
                            autocomplete="new-password"
                            :placeholder="config?.global.hasCredentials ? text.t('settings.network.passwordSavedPlaceholder') : text.t('settings.network.passwordPlaceholder')"
                            data-cosmos-network-global-pass
                        />
                    </label>
                </div>

                <div class="flex flex-wrap items-center gap-2 pt-1">
                    <Button size="sm" variant="primary" type="submit" :loading="savingGlobal" data-cosmos-network-global-save>
                        {{ text.t("settings.network.saveGlobal") }}
                    </Button>
                    <Button
                        v-if="config?.global.hasCredentials"
                        size="xs"
                        variant="subtle"
                        type="button"
                        data-cosmos-network-global-clear-creds
                        @click="void onSaveGlobal(true)"
                    >
                        {{ text.t("settings.network.clearCreds") }}
                    </Button>
                    <Button
                        size="sm"
                        variant="subtle"
                        type="button"
                        icon-class="i-lucide-gauge"
                        :loading="props.workbench.networkTesting.value"
                        data-cosmos-network-test-btn
                        @click="void onTest('global')"
                    >
                        {{ text.t("settings.network.testBtn") }}
                    </Button>
                </div>
            </form>

            <!-- 非自定义模式下的保存与一键测速 -->
            <div v-else class="flex flex-wrap items-center gap-2">
                <Button size="sm" variant="primary" :loading="savingGlobal" data-cosmos-network-global-save @click="void onSaveGlobal(false)">
                    {{ text.t("settings.network.saveGlobal") }}
                </Button>
                <Button
                    size="sm"
                    variant="subtle"
                    icon-class="i-lucide-gauge"
                    :loading="props.workbench.networkTesting.value"
                    data-cosmos-network-test-btn
                    @click="void onTest('global')"
                >
                    {{ text.t("settings.network.testBtn") }}
                </Button>
            </div>

            <!-- 测速结果反馈条 -->
            <div
                v-if="testResult !== null"
                class="cosmos-settings-well flex flex-wrap items-center justify-between gap-2"
                :style="testResult.ok ? {background: 'var(--accent-bg)', color: 'var(--accent-text)'} : {background: 'var(--cosmos-clay-bg)', color: 'var(--cosmos-clay)'}"
                data-cosmos-network-test-result
            >
                <div class="flex min-w-0 flex-wrap items-center gap-2">
                    <span class="size-4 shrink-0" :class="testResult.ok ? 'i-lucide-check-circle-2' : 'i-lucide-alert-circle'" aria-hidden="true" />
                    <span class="text-[length:var(--cosmos-body-sm)] font-medium">{{ testResult.message }}</span>
                    <span v-if="testResult.proxyOrigin" class="font-[family-name:var(--font-mono)] text-[length:var(--text-xs)]">
                        via {{ testResult.proxyOrigin }}
                    </span>
                </div>
                <span class="font-[family-name:var(--font-mono)] text-[length:var(--cosmos-body-sm)] font-semibold tabular-nums">
                    {{ testResult.latencyMs }} ms
                </span>
            </div>

            <!-- 回环铁律保护提示 -->
            <div class="cosmos-settings-well flex items-start gap-2.5" data-cosmos-network-loopback-guard>
                <span class="i-lucide-shield-check mt-0.5 size-4 shrink-0" style="color: var(--accent-main);" aria-hidden="true" />
                <div class="min-w-0">
                    <p class="text-[length:var(--cosmos-body-sm)] font-medium" style="color: var(--text-main);">
                        {{ text.t("settings.network.loopbackTitle") }}
                    </p>
                    <p class="mt-0.5 text-[length:var(--text-xs)] leading-relaxed" style="color: var(--text-muted);">
                        {{ text.t("settings.network.loopbackDesc") }}
                    </p>
                </div>
            </div>
        </article>

        <!-- 2. 分渠道分流配置（B 站 / X / RSS / 媒体缓存） -->
        <article class="cosmos-settings-card">
            <div class="flex flex-wrap items-start justify-between gap-3">
                <div>
                    <h2 class="text-[length:var(--text-lg)] font-semibold leading-snug" style="color: var(--text-main);">
                        {{ text.t("settings.network.channelsTitle") }}
                    </h2>
                    <p class="mt-1 text-[length:var(--text-xs)] leading-relaxed" style="color: var(--text-muted);">
                        {{ text.t("settings.network.channelsSubtitle") }}
                    </p>
                </div>
                <Button size="sm" variant="primary" :loading="savingChannels" data-cosmos-network-channels-save @click="void onSaveChannels()">
                    {{ text.t("settings.network.saveChannels") }}
                </Button>
            </div>

            <div class="flex flex-col gap-3">
                <div
                    v-for="ch in COSMOS_NETWORK_CHANNELS"
                    :key="ch"
                    class="cosmos-settings-well flex flex-col gap-3"
                    :data-cosmos-network-channel="ch"
                >
                    <div class="flex flex-wrap items-center justify-between gap-3">
                        <div class="min-w-0">
                            <div class="flex items-center gap-2">
                                <span class="text-[length:var(--cosmos-body-sm)] font-semibold" style="color: var(--text-main);">
                                    {{ text.t(`settings.network.channel.${ch}.title`) }}
                                </span>
                                <span v-if="config?.channels[ch].hasCredentials" class="cosmos-pill cosmos-pill-pine !py-0.5 text-[11px]">
                                    {{ text.t("settings.network.credsEncrypted") }}
                                </span>
                            </div>
                            <p class="mt-0.5 text-[length:var(--text-xs)]" style="color: var(--text-muted);">
                                {{ text.t(`settings.network.channel.${ch}.desc`) }}
                            </p>
                        </div>

                        <div class="flex flex-wrap items-center gap-2">
                            <div class="cosmos-seg-tray" style="background: var(--bg-main);" role="group" :aria-label="text.t(`settings.network.channel.${ch}.title`)">
                                <button
                                    v-for="policy in CHANNEL_POLICIES"
                                    :key="policy"
                                    type="button"
                                    class="cosmos-seg-option !h-[28px] !px-2.5"
                                    :data-active="channelForms[ch].policy === policy"
                                    :data-cosmos-channel-policy="`${ch}:${policy}`"
                                    @click="channelForms[ch].policy = policy"
                                >
                                    {{ text.t(`settings.network.policy.${policy}`) }}
                                </button>
                            </div>
                            <Button
                                size="xs"
                                variant="subtle"
                                :loading="props.workbench.networkTesting.value"
                                :data-cosmos-channel-test="ch"
                                @click="void onTest(ch)"
                            >
                                {{ text.t("settings.network.testShort") }}
                            </Button>
                        </div>
                    </div>

                    <!-- 独立代理表单 -->
                    <div v-if="channelForms[ch].policy === 'custom'" class="flex flex-col gap-2.5 rounded-[12px] p-3" style="background: var(--bg-panel);">
                        <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-[130px_1fr_108px]">
                            <select
                                v-model="channelForms[ch].protocol"
                                class="h-9 rounded-[10px] border border-[var(--border-color)] px-2.5 text-[length:var(--cosmos-body-sm)]"
                                style="background: var(--bg-input); color: var(--text-main);"
                                :aria-label="text.t('settings.network.protocolLabel')"
                            >
                                <option v-for="proto in PROXY_PROTOCOLS" :key="proto" :value="proto">{{ proto.toUpperCase() }}</option>
                            </select>
                            <Input
                                v-model="channelForms[ch].host"
                                autocomplete="off"
                                :placeholder="text.t('settings.network.hostPlaceholder')"
                                :data-cosmos-channel-host="ch"
                            />
                            <Input
                                v-model="channelForms[ch].port"
                                autocomplete="off"
                                placeholder="7890"
                                :data-cosmos-channel-port="ch"
                            />
                        </div>
                        <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                            <Input
                                v-model="channelForms[ch].username"
                                autocomplete="off"
                                :placeholder="text.t('settings.network.usernamePlaceholder')"
                                :data-cosmos-channel-user="ch"
                            />
                            <Input
                                v-model="channelForms[ch].password"
                                type="password"
                                autocomplete="new-password"
                                :placeholder="config?.channels[ch].hasCredentials ? text.t('settings.network.passwordSavedPlaceholder') : text.t('settings.network.passwordPlaceholder')"
                                :data-cosmos-channel-pass="ch"
                            />
                        </div>
                        <div v-if="config?.channels[ch].hasCredentials" class="flex justify-end">
                            <Button size="xs" variant="subtle" @click="void onSaveChannels(ch)">
                                {{ text.t("settings.network.clearCreds") }}
                            </Button>
                        </div>
                    </div>
                </div>
            </div>
        </article>
    </section>
</template>
