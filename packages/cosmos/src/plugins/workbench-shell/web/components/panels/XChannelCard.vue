<script setup lang="ts">
import {computed, ref} from "vue";

import {Button, Checkbox, Input} from "@notnotype/nb-ui/components";

import type {XConfigPatch, XCredentialsInput, XStatusView} from "cosmos/plugins/collectors-x/shared/contracts";

import type {ProbeState} from "../../state/workbench";
import {useCosmosText} from "../../text";

const props = defineProps<{
    status: XStatusView;
    probe?: ProbeState;
    now: number;
}>();

const emit = defineEmits<{
    saveCredentials: [input: XCredentialsInput];
    updateConfig: [patch: XConfigPatch];
    probe: [];
    collect: [];
    clear: [];
}>();

const text = useCosmosText();

const authToken = ref("");
const ct0 = ref("");
const proxyUrl = ref("");

const canSave = computed(() => authToken.value.trim().length >= 4 && ct0.value.trim().length >= 4);

const statusLabel = computed(() => {
    if (!props.status.configured) return text.t("channels.xUnconfigured");
    return props.status.screenName
        ? text.t("channels.xConfigured", {user: props.status.screenName})
        : text.t("channels.xConfiguredAnon");
});

function probeText(state: ProbeState): string {
    if (state.phase === "probing") return text.t("channels.probing");
    return state.outcome.ok ? text.t("channels.ok", {n: state.outcome.latencyMs}) : text.t("channels.bad", {reason: state.outcome.message});
}

function probeClass(state: ProbeState): string {
    if (state.phase === "probing") return "cosmos-pill-clay";
    return state.outcome.ok ? "cosmos-pill-pine" : "cosmos-pill-clay";
}

function lastRun(at: number | null): string {
    return at === null ? text.t("channels.never") : text.t("channels.lastRun", {time: text.ago(at, props.now)});
}

function onSave(): void {
    if (!canSave.value) return;
    const payload: XCredentialsInput = {
        authToken: authToken.value.trim(),
        ct0: ct0.value.trim(),
        ...(proxyUrl.value.trim() !== "" ? {proxyUrl: proxyUrl.value.trim()} : {}),
    };
    // 提交后立即清空本地明文输入，避免凭据停留在页面内存或 DOM 中。
    authToken.value = "";
    ct0.value = "";
    proxyUrl.value = "";
    emit("saveCredentials", payload);
}
</script>

<template>
    <article class="flex flex-col gap-3 rounded-[var(--radius-panel)] p-3" style="background: var(--bg-subtle);" data-cosmos-channel-x>
        <div class="flex flex-wrap items-center gap-2">
            <span class="cosmos-pill" :class="props.status.configured && !props.status.paused ? 'cosmos-pill-pine' : props.status.paused ? 'cosmos-pill-clay' : ''">
                {{ statusLabel }}
            </span>
            <span
                v-if="props.probe"
                class="cosmos-pill ml-auto transition-colors duration-[var(--motion-base)]"
                :class="probeClass(props.probe)"
                data-cosmos-probe="x"
                :data-phase="props.probe.phase"
            >
                {{ probeText(props.probe) }}
            </span>
        </div>

        <p
            v-if="props.status.paused && props.status.pausedReason"
            role="alert"
            class="rounded-[var(--radius-sm)] px-2.5 py-2 text-xs leading-relaxed"
            style="background: var(--status-warning-bg, var(--bg-panel)); color: var(--status-warning, var(--status-danger));"
            data-cosmos-x-paused
        >
            {{ text.t("channels.xPaused", {reason: props.status.pausedReason}) }}
        </p>

        <div class="flex flex-col gap-2">
            <Input
                v-model="authToken"
                size="sm"
                type="password"
                autocomplete="off"
                :placeholder="text.t('channels.xAuthToken')"
                data-cosmos-x-auth-token
            />
            <Input
                v-model="ct0"
                size="sm"
                type="password"
                autocomplete="off"
                :placeholder="text.t('channels.xCt0')"
                data-cosmos-x-ct0
            />
            <Input
                v-model="proxyUrl"
                size="sm"
                type="text"
                autocomplete="off"
                :placeholder="text.t('channels.xProxy')"
                data-cosmos-x-proxy
            />
            <div class="flex items-center gap-2">
                <Button size="xs" variant="primary" :disabled="!canSave" data-cosmos-x-save @click="onSave">
                    {{ text.t("channels.xSaveCreds") }}
                </Button>
                <span v-if="props.status.proxyHost" class="truncate font-[family-name:var(--font-mono)] text-[length:var(--text-2xs)]" style="color: var(--text-muted);">
                    {{ props.status.proxyHost }}
                </span>
            </div>
        </div>

        <div class="flex flex-col gap-1.5">
            <Checkbox
                size="sm"
                :model-value="props.status.forYouEnabled"
                :label="text.t('channels.xForYou')"
                data-cosmos-x-for-you
                @update:model-value="(val) => emit('updateConfig', {forYouEnabled: val})"
            />
            <Checkbox
                size="sm"
                :model-value="props.status.followingEnabled"
                :label="text.t('channels.xFollowing')"
                data-cosmos-x-following
                @update:model-value="(val) => emit('updateConfig', {followingEnabled: val})"
            />
        </div>

        <div v-if="props.status.streams.length > 0" class="flex flex-col gap-1">
            <p v-for="stream in props.status.streams" :key="stream.id" class="truncate text-[length:var(--text-2xs)]" style="color: var(--text-muted);">
                {{ stream.name }} · {{ lastRun(stream.lastRunAt) }} · {{ text.t("channels.items", {n: stream.itemCount}) }}
            </p>
        </div>

        <div v-if="props.status.configured" class="flex flex-wrap items-center gap-2 pt-1">
            <Button size="xs" variant="subtle" icon-class="i-lucide-activity" data-cosmos-x-probe @click="emit('probe')">
                {{ text.t("channels.probe") }}
            </Button>
            <Button size="xs" variant="subtle" icon-class="i-lucide-refresh-cw" :disabled="props.status.paused" data-cosmos-x-collect @click="emit('collect')">
                {{ text.t("channels.xCollect") }}
            </Button>
            <Button size="xs" variant="ghost" class="ml-auto" data-cosmos-x-clear @click="emit('clear')">
                {{ text.t("channels.xClearCreds") }}
            </Button>
        </div>
    </article>
</template>
