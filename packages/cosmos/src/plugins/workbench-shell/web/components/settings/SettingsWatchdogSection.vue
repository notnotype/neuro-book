<script setup lang="ts">
import {computed, ref, watch} from "vue";

import {Button, Input, Select, Switch} from "@notnotype/nb-ui/components";

import type {WatchdogRuleKind} from "cosmos/plugins/watchdog/shared/contracts";

import type {Workbench} from "../../state/workbench";
import {useCosmosText} from "../../text";

const props = defineProps<{
    workbench: Workbench;
    now: number;
}>();

const text = useCosmosText();

const watchdog = computed(() => props.workbench.watchdog.value);
const rules = computed(() => props.workbench.watchdogRules.value);
const emailConfig = computed(() => props.workbench.emailConfig.value);
const emailProbe = computed(() => props.workbench.emailProbe.value);

// 新增规则表单
const ruleName = ref("");
const ruleKind = ref<WatchdogRuleKind>("keyword");
const rulePattern = ref("");
const addingRule = ref(false);

const kindOptions = computed(() => [
    {value: "keyword", label: text.t("settings.watchdog.kindKeyword")},
    {value: "mention", label: text.t("settings.watchdog.kindMention")},
    {value: "regex", label: text.t("settings.watchdog.kindRegex")},
    {value: "semantic", label: text.t("settings.watchdog.kindSemantic")},
]);

const canAddRule = computed(() =>
    ruleName.value.trim() !== ""
    && (ruleKind.value === "mention" || rulePattern.value.trim() !== "")
    && !addingRule.value,
);

async function onAddRule(): Promise<void> {
    if (!canAddRule.value) return;
    addingRule.value = true;
    try {
        const ok = await props.workbench.addWatchdogRule({
            name: ruleName.value.trim(),
            kind: ruleKind.value,
            pattern: ruleKind.value === "mention" ? "" : rulePattern.value.trim(),
            severity: "watch",
            enabled: true,
        });
        if (ok) {
            ruleName.value = "";
            rulePattern.value = "";
        }
    } finally {
        addingRule.value = false;
    }
}

// SMTP 邮件告警配置表单
const smtpHost = ref("");
const smtpPort = ref("465");
const smtpSecurity = ref<"tls" | "starttls" | "none">("tls");
const smtpFrom = ref("");
const smtpTo = ref("");
const smtpUser = ref("");
const smtpPass = ref("");
const smtpSaving = ref(false);
const smtpProbing = ref(false);
const smtpTesting = ref(false);

const securityOptions = [
    {value: "tls", label: "TLS / SSL (465)"},
    {value: "starttls", label: "STARTTLS (587)"},
    {value: "none", label: "None (仅本机回环)"},
] as const;

watch(
    emailConfig,
    (cfg) => {
        if (cfg === null) return;
        if (smtpHost.value === "" && cfg.host) smtpHost.value = cfg.host;
        if (cfg.port !== null && smtpPort.value === "465" && cfg.port !== 465) smtpPort.value = String(cfg.port);
        smtpSecurity.value = cfg.security;
        if (smtpFrom.value === "" && cfg.from) smtpFrom.value = cfg.from;
        if (smtpTo.value === "" && cfg.to.length > 0) smtpTo.value = cfg.to.join(", ");
    },
    {immediate: true},
);

const canSaveSmtp = computed(() => {
    const port = Number.parseInt(smtpPort.value.trim(), 10);
    const recipients = smtpTo.value.split(",").map((entry) => entry.trim()).filter((entry) => entry !== "");
    return smtpHost.value.trim() !== ""
        && Number.isInteger(port) && port >= 1 && port <= 65535
        && smtpFrom.value.trim().length >= 3
        && recipients.length > 0
        && !smtpSaving.value;
});

async function onSaveSmtp(): Promise<void> {
    if (!canSaveSmtp.value) return;
    const port = Number.parseInt(smtpPort.value.trim(), 10);
    const to = smtpTo.value.split(",").map((entry) => entry.trim()).filter((entry) => entry !== "");
    const username = smtpUser.value.trim();
    const password = smtpPass.value.trim();
    // 密码不留在页面内存
    smtpPass.value = "";
    smtpSaving.value = true;
    try {
        await props.workbench.saveEmailConfig({
            host: smtpHost.value.trim(),
            port,
            security: smtpSecurity.value,
            from: smtpFrom.value.trim(),
            to,
            ...(username !== "" && password !== "" ? {username, password} : {}),
        });
    } finally {
        smtpSaving.value = false;
    }
}

async function onProbeSmtp(): Promise<void> {
    smtpProbing.value = true;
    try {
        await props.workbench.probeEmail();
    } finally {
        smtpProbing.value = false;
    }
}

async function onTestSmtp(): Promise<void> {
    smtpTesting.value = true;
    try {
        await props.workbench.sendTestEmail();
    } finally {
        smtpTesting.value = false;
    }
}

function kindLabel(kind: WatchdogRuleKind): string {
    switch (kind) {
        case "keyword":
            return text.t("settings.watchdog.kindKeyword");
        case "mention":
            return text.t("settings.watchdog.kindMention");
        case "regex":
            return text.t("settings.watchdog.kindRegex");
        case "semantic":
            return text.t("settings.watchdog.kindSemantic");
    }
}
</script>

<template>
    <section class="grid grid-cols-1 gap-5 lg:grid-cols-2" data-cosmos-settings-section="watchdog">
        <!-- 左卡：Watchdog 状态与规则管理 -->
        <article class="cosmos-settings-card">
            <div class="flex items-start justify-between gap-3">
                <div>
                    <h2 class="text-base font-semibold leading-snug" style="color: var(--text-main);">{{ text.t("settings.watchdog.rulesTitle") }}</h2>
                    <p class="mt-1 text-xs leading-relaxed" style="color: var(--text-muted);">{{ text.t("settings.watchdog.rulesSubtitle") }}</p>
                </div>
                <span class="cosmos-pill cosmos-pill-pine tabular-nums">
                    {{ text.t("settings.watchdog.ruleCount", {n: rules?.length ?? 0}) }}
                </span>
            </div>

            <div v-if="watchdog !== null" class="cosmos-settings-well flex flex-wrap items-center justify-between gap-2 text-xs">
                <span class="font-medium" style="color: var(--text-main);">{{ watchdog.summary }}</span>
                <span class="font-[family-name:var(--font-mono)] text-[11px]" style="color: var(--text-muted);">
                    {{ text.t("watchdog.lastBeat", {time: text.ago(Date.parse(watchdog.lastBeatIso), props.now)}) }}
                </span>
            </div>

            <div v-if="rules && rules.length > 0" class="flex flex-col gap-2">
                <div
                    v-for="rule in rules"
                    :key="rule.id"
                    class="cosmos-settings-well flex items-center justify-between gap-3"
                    :data-cosmos-watchdog-rule="rule.id"
                >
                    <div class="min-w-0 flex-1">
                        <div class="flex items-center gap-2">
                            <span class="truncate text-[length:var(--cosmos-body-sm)] font-medium" style="color: var(--text-main);">{{ rule.name }}</span>
                            <span class="cosmos-pill">{{ kindLabel(rule.kind) }}</span>
                        </div>
                        <p v-if="rule.pattern" class="mt-0.5 truncate font-[family-name:var(--font-mono)] text-[length:var(--text-xs)]" style="color: var(--text-muted);">{{ rule.pattern }}</p>
                    </div>
                    <div class="flex shrink-0 items-center gap-2">
                        <Switch
                            :model-value="rule.enabled"
                            :aria-label="rule.name"
                            @update:model-value="(val: boolean) => void props.workbench.updateWatchdogRule(rule.id, {enabled: val})"
                        />
                        <Button size="xs" variant="ghost" @click="void props.workbench.removeWatchdogRule(rule.id)">
                            {{ text.t("settings.watchdog.removeRule") }}
                        </Button>
                    </div>
                </div>
            </div>
            <p v-else class="cosmos-settings-well text-xs" style="color: var(--text-muted);">{{ text.t("settings.watchdog.emptyRules") }}</p>

            <form class="flex flex-col gap-2" @submit.prevent="void onAddRule()">
                <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
                    <Input v-model="ruleName" autocomplete="off" :placeholder="text.t('settings.watchdog.ruleNamePlaceholder')" data-cosmos-watchdog-rule-name />
                    <Select v-model="ruleKind" :options="kindOptions" />
                </div>
                <div class="flex items-center gap-2">
                    <Input
                        v-if="ruleKind !== 'mention'"
                        v-model="rulePattern"
                        class="flex-1"
                        autocomplete="off"
                        :placeholder="text.t('settings.watchdog.rulePatternPlaceholder')"
                        data-cosmos-watchdog-rule-pattern
                    />
                    <Button type="submit" size="sm" variant="primary" :disabled="!canAddRule" :loading="addingRule" data-cosmos-watchdog-rule-add>
                        {{ text.t("settings.watchdog.addRule") }}
                    </Button>
                </div>
            </form>

            <div class="mt-auto flex justify-end pt-1">
                <Button size="sm" variant="subtle" icon-class="i-lucide-refresh-cw" @click="void props.workbench.refreshWatchdog()">
                    {{ text.t("settings.watchdog.refreshNow") }}
                </Button>
            </div>
        </article>

        <!-- 右卡：SMTP 邮件告警通道 -->
        <article class="cosmos-settings-card">
            <div class="flex items-start justify-between gap-3">
                <div>
                    <h2 class="text-base font-semibold leading-snug" style="color: var(--text-main);">{{ text.t("settings.watchdog.smtpTitle") }}</h2>
                    <p class="mt-1 text-xs leading-relaxed" style="color: var(--text-muted);">{{ text.t("settings.watchdog.smtpSubtitle") }}</p>
                </div>
                <span class="cosmos-pill font-medium" :class="emailConfig?.configured ? 'cosmos-pill-pine' : ''">
                    {{ emailConfig?.configured ? text.t("settings.watchdog.smtpReady") : text.t("settings.watchdog.smtpUnset") }}
                </span>
            </div>

            <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-[1.4fr_0.7fr]">
                <label class="flex flex-col gap-1.5">
                    <span class="text-xs font-medium" style="color: var(--text-secondary);">{{ text.t("settings.watchdog.hostLabel") }}</span>
                    <Input v-model="smtpHost" autocomplete="off" placeholder="smtp.example.com" data-cosmos-smtp-host />
                </label>
                <label class="flex flex-col gap-1.5">
                    <span class="text-xs font-medium" style="color: var(--text-secondary);">{{ text.t("settings.watchdog.portLabel") }}</span>
                    <Input v-model="smtpPort" autocomplete="off" placeholder="465" data-cosmos-smtp-port />
                </label>
            </div>

            <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <label class="flex flex-col gap-1.5">
                    <span class="text-xs font-medium" style="color: var(--text-secondary);">{{ text.t("settings.watchdog.securityLabel") }}</span>
                    <Select v-model="smtpSecurity" :options="[...securityOptions]" />
                </label>
                <label class="flex flex-col gap-1.5">
                    <span class="text-xs font-medium" style="color: var(--text-secondary);">{{ text.t("settings.watchdog.fromLabel") }}</span>
                    <Input v-model="smtpFrom" autocomplete="off" placeholder="alerts@example.com" data-cosmos-smtp-from />
                </label>
            </div>

            <label class="flex flex-col gap-1.5">
                <span class="text-xs font-medium" style="color: var(--text-secondary);">{{ text.t("settings.watchdog.toLabel") }}</span>
                <Input v-model="smtpTo" autocomplete="off" placeholder="you@example.com" data-cosmos-smtp-to />
            </label>

            <div class="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                <label class="flex flex-col gap-1.5">
                    <span class="text-xs font-medium" style="color: var(--text-secondary);">{{ text.t("settings.watchdog.userLabel") }}</span>
                    <Input v-model="smtpUser" autocomplete="off" data-cosmos-smtp-user />
                </label>
                <label class="flex flex-col gap-1.5">
                    <span class="text-xs font-medium" style="color: var(--text-secondary);">{{ text.t("settings.watchdog.passLabel") }}</span>
                    <Input v-model="smtpPass" type="password" autocomplete="off" :placeholder="text.t('settings.watchdog.passPlaceholder')" data-cosmos-smtp-pass />
                </label>
            </div>

            <p
                v-if="emailProbe !== null"
                role="status"
                class="cosmos-settings-well text-xs"
                :style="{
                    background: emailProbe.ok ? 'var(--accent-bg)' : 'var(--cosmos-clay-bg)',
                    color: emailProbe.ok ? 'var(--accent-text)' : 'var(--cosmos-clay)',
                }"
                data-cosmos-smtp-probe-result
            >
                {{ emailProbe.ok ? text.t("settings.watchdog.smtpProbeOk", {ms: emailProbe.latencyMs}) : text.t("settings.watchdog.smtpProbeBad", {code: emailProbe.code ?? "error"}) }}
            </p>

            <div class="mt-auto flex flex-wrap items-center justify-end gap-2 pt-1">
                <Button size="sm" variant="subtle" :disabled="!canSaveSmtp" :loading="smtpSaving" data-cosmos-smtp-save @click="void onSaveSmtp()">
                    {{ text.t("settings.watchdog.saveSmtp") }}
                </Button>
                <Button size="sm" variant="subtle" :disabled="!emailConfig?.configured" :loading="smtpProbing" data-cosmos-smtp-probe @click="void onProbeSmtp()">
                    {{ text.t("settings.watchdog.probeSmtp") }}
                </Button>
                <Button size="sm" variant="primary" :disabled="!emailConfig?.configured" :loading="smtpTesting" data-cosmos-smtp-test @click="void onTestSmtp()">
                    {{ text.t("settings.watchdog.testSmtp") }}
                </Button>
            </div>
        </article>
    </section>
</template>
