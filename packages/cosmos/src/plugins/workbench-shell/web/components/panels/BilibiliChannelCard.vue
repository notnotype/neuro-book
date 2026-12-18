<script setup lang="ts">
import {computed, onBeforeUnmount, ref} from "vue";

import {Button, Checkbox} from "@notnotype/nb-ui/components";

import type {
    BilibiliConfigPatch,
    BilibiliQrCodeView,
    BilibiliQrPollView,
    BilibiliStatusView,
} from "cosmos/plugins/collectors-bilibili/shared/contracts";

import type {ProbeState} from "../../state/workbench";
import {useCosmosText} from "../../text";

const props = defineProps<{
    status: BilibiliStatusView;
    probe?: ProbeState;
    now: number;
    requestQr: () => Promise<BilibiliQrCodeView>;
    pollQr: (qrcodeKey: string) => Promise<BilibiliQrPollView>;
}>();

const emit = defineEmits<{
    updateConfig: [patch: BilibiliConfigPatch];
    probe: [];
    collect: [];
    logout: [];
}>();

const text = useCosmosText();

const qr = ref<BilibiliQrCodeView | null>(null);
const qrStatus = ref<BilibiliQrPollView["status"] | null>(null);
const qrMessage = ref("");
const generatingQr = ref(false);
const collecting = ref(false);
let pollTimer: ReturnType<typeof setInterval> | null = null;

function stopPolling(): void {
    if (pollTimer !== null) {
        clearInterval(pollTimer);
        pollTimer = null;
    }
}

onBeforeUnmount(() => stopPolling());

const qrDataUrl = computed(() =>
    qr.value === null ? null : `data:image/svg+xml;charset=utf-8,${encodeURIComponent(qr.value.svg)}`,
);

const userLabel = computed(() => props.status.nickname ?? props.status.maskedUid ?? "Bilibili");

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

async function pollOnce(qrcodeKey: string): Promise<void> {
    try {
        const res = await props.pollQr(qrcodeKey);
        if (qr.value?.qrcodeKey !== qrcodeKey) return;
        qrStatus.value = res.status;
        qrMessage.value = res.message;
        if (res.status === "confirmed") {
            stopPolling();
            qr.value = null;
        } else if (res.status === "expired") {
            stopPolling();
        }
    } catch (error) {
        qrStatus.value = "error";
        qrMessage.value = error instanceof Error ? error.message : String(error);
    }
}

async function startQrLogin(): Promise<void> {
    if (generatingQr.value) return;
    stopPolling();
    generatingQr.value = true;
    qrMessage.value = "";
    try {
        const generated = await props.requestQr();
        qr.value = generated;
        qrStatus.value = "waiting";
        qrMessage.value = "";
        pollTimer = setInterval(() => {
            void pollOnce(generated.qrcodeKey);
        }, 2_000);
        void pollOnce(generated.qrcodeKey);
    } catch (error) {
        qrStatus.value = "error";
        qrMessage.value = error instanceof Error ? error.message : String(error);
    } finally {
        generatingQr.value = false;
    }
}

async function onCollect(): Promise<void> {
    collecting.value = true;
    try {
        emit("collect");
    } finally {
        collecting.value = false;
    }
}

function onLogout(): void {
    stopPolling();
    qr.value = null;
    qrStatus.value = null;
    qrMessage.value = "";
    emit("logout");
}
</script>

<template>
    <article class="flex flex-col gap-3 rounded-[var(--radius-panel)] p-3" style="background: var(--bg-subtle);" data-cosmos-channel-bilibili>
        <div class="flex flex-wrap items-center gap-2">
            <span class="cosmos-pill" :class="props.status.loggedIn ? 'cosmos-pill-pine' : ''">
                {{ props.status.loggedIn ? text.t("channels.bilibiliLoggedIn", {user: userLabel}) : text.t("channels.bilibiliLoggedOut") }}
            </span>
            <span
                v-if="props.probe"
                class="cosmos-pill ml-auto transition-colors duration-[var(--motion-base)]"
                :class="probeClass(props.probe)"
                data-cosmos-probe="bilibili"
                :data-phase="props.probe.phase"
            >
                {{ probeText(props.probe) }}
            </span>
        </div>

        <div v-if="qrDataUrl !== null" class="flex flex-col items-center gap-2 rounded-[var(--radius-panel)] p-3" style="background: var(--bg-panel);">
            <img :src="qrDataUrl" :alt="text.t('channels.bilibiliQrAlt')" class="size-40 rounded-[var(--radius-sm)]" data-cosmos-bilibili-qr>
            <p v-if="qrMessage !== ''" role="status" class="text-center text-xs" style="color: var(--text-secondary);" data-cosmos-bilibili-qr-status>{{ qrMessage }}</p>
            <Button size="xs" variant="subtle" :loading="generatingQr" data-cosmos-bilibili-qr-refresh @click="void startQrLogin()">
                {{ text.t("channels.bilibiliRefreshQr") }}
            </Button>
        </div>
        <p v-else-if="qrMessage !== ''" role="status" class="text-xs" style="color: var(--status-danger);">{{ qrMessage }}</p>

        <div class="flex flex-col gap-1.5">
            <Checkbox
                size="sm"
                :model-value="props.status.rcmdEnabled"
                :label="text.t('channels.bilibiliRcmd')"
                data-cosmos-bilibili-rcmd
                @update:model-value="(val) => emit('updateConfig', {rcmdEnabled: val})"
            />
            <Checkbox
                size="sm"
                :model-value="props.status.dynamicEnabled"
                :label="text.t('channels.bilibiliDynamic')"
                data-cosmos-bilibili-dynamic
                @update:model-value="(val) => emit('updateConfig', {dynamicEnabled: val})"
            />
            <Checkbox
                size="sm"
                :model-value="props.status.fetchAiSummary"
                :label="text.t('channels.bilibiliAiSummary')"
                data-cosmos-bilibili-ai
                @update:model-value="(val) => emit('updateConfig', {fetchAiSummary: val})"
            />
        </div>

        <div v-if="props.status.streams.length > 0" class="flex flex-col gap-1">
            <p v-for="stream in props.status.streams" :key="stream.id" class="truncate text-[length:var(--text-2xs)]" style="color: var(--text-muted);">
                {{ stream.name }} · {{ lastRun(stream.lastRunAt) }} · {{ text.t("channels.items", {n: stream.itemCount}) }}<template v-if="stream.lastError"> · {{ stream.lastError }}</template>
            </p>
        </div>

        <div class="flex flex-wrap items-center gap-2 pt-1">
            <Button v-if="!props.status.loggedIn" size="xs" variant="primary" icon-class="i-lucide-qr-code" :loading="generatingQr" data-cosmos-bilibili-scan @click="void startQrLogin()">
                {{ text.t("channels.bilibiliScanBtn") }}
            </Button>
            <template v-else>
                <Button size="xs" variant="subtle" icon-class="i-lucide-activity" data-cosmos-bilibili-probe @click="emit('probe')">
                    {{ text.t("channels.probe") }}
                </Button>
                <Button size="xs" variant="subtle" icon-class="i-lucide-refresh-cw" :loading="collecting" data-cosmos-bilibili-collect @click="void onCollect()">
                    {{ text.t("channels.bilibiliCollect") }}
                </Button>
                <Button size="xs" variant="ghost" class="ml-auto" data-cosmos-bilibili-logout @click="onLogout">
                    {{ text.t("channels.bilibiliLogout") }}
                </Button>
            </template>
        </div>
    </article>
</template>
