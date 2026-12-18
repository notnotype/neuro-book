<script setup lang="ts">
import {Button, IconButton} from "@notnotype/nb-ui/components";

import type {
    BilibiliConfigPatch,
    BilibiliQrCodeView,
    BilibiliQrPollView,
} from "cosmos/plugins/collectors-bilibili/shared/contracts";
import type {XConfigPatch, XCredentialsInput} from "cosmos/plugins/collectors-x/shared/contracts";

import type {ChannelsSnapshot} from "../../data/source";
import type {ProbeState} from "../../state/workbench";
import {useCosmosText} from "../../text";
import BilibiliChannelCard from "./BilibiliChannelCard.vue";
import XChannelCard from "./XChannelCard.vue";

const props = defineProps<{
    snapshot: ChannelsSnapshot | null;
    failure: string;
    probes: Readonly<Record<string, ProbeState>>;
    syncing: boolean;
    now: number;
    requestBilibiliQr?: () => Promise<BilibiliQrCodeView>;
    pollBilibiliQr?: (qrcodeKey: string) => Promise<BilibiliQrPollView>;
}>();

const emit = defineEmits<{
    probe: [];
    sync: [];
    close: [];
    retry: [];
    bilibiliConfig: [patch: BilibiliConfigPatch];
    bilibiliProbe: [];
    bilibiliCollect: [];
    bilibiliLogout: [];
    xSaveCredentials: [input: XCredentialsInput];
    xConfig: [patch: XConfigPatch];
    xProbe: [];
    xCollect: [];
    xClear: [];
}>();

const text = useCosmosText();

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

const fallbackRequestQr = async (): Promise<BilibiliQrCodeView> => {
    throw new Error("B 站渠道未安装");
};
const fallbackPollQr = async (): Promise<BilibiliQrPollView> => {
    throw new Error("B 站渠道未安装");
};
</script>

<template>
    <section class="flex h-full min-h-0 flex-col gap-4 p-4" data-cosmos-channels>
        <header class="flex items-center gap-2">
            <span class="i-lucide-radio-tower size-4" style="color: var(--accent-text);" />
            <h2 class="cosmos-serif mr-auto text-base">{{ text.t("channels.title") }}</h2>
            <IconButton size="sm" icon-class="i-lucide-x" :title="text.t('channels.close')" data-cosmos-channels-close @click="emit('close')" />
        </header>

        <div v-if="props.failure !== ''" role="alert" class="flex flex-col items-start gap-2 text-xs" style="color: var(--status-danger);" data-cosmos-channels-failed>
            <span>{{ text.t("channels.failed", {reason: props.failure}) }}</span>
            <Button size="sm" variant="subtle" data-cosmos-channels-retry @click="emit('retry')">{{ text.t("state.retry") }}</Button>
        </div>
        <div v-if="props.snapshot === null && props.failure === ''" class="flex flex-col gap-3" role="status" aria-busy="true">
            <div v-for="index in 3" :key="index" class="cosmos-skeleton h-16" />
        </div>
        <div v-else-if="props.snapshot !== null" class="flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto">
            <section class="flex flex-col gap-2">
                <div class="flex items-center gap-2">
                    <h3 class="text-xs font-semibold" style="color: var(--text-muted);">{{ text.t("channels.rss") }}</h3>
                    <span v-if="props.snapshot.rss === null" class="cosmos-pill">{{ text.t("channels.absent") }}</span>
                </div>
                <article v-for="source in props.snapshot.rss ?? []" :key="source.id" class="flex flex-col gap-1.5 rounded-[var(--radius-panel)] p-3" style="background: var(--bg-subtle);">
                    <div class="flex items-center gap-2">
                        <span class="min-w-0 flex-1 truncate text-[13px] font-semibold">{{ source.name }}</span>
                        <span v-if="props.probes[source.id]" class="cosmos-pill transition-colors duration-[var(--motion-base)]" :class="probeClass(props.probes[source.id]!)" :data-cosmos-probe="source.id" :data-phase="props.probes[source.id]!.phase">{{ probeText(props.probes[source.id]!) }}</span>
                    </div>
                    <p class="truncate text-[length:var(--text-2xs)]" style="color: var(--text-muted);">{{ lastRun(source.lastRunAt) }}<template v-if="source.lastError"> · {{ source.lastError }}</template></p>
                </article>
            </section>

            <section class="flex flex-col gap-2">
                <div class="flex items-center gap-2">
                    <h3 class="text-xs font-semibold" style="color: var(--text-muted);">{{ text.t("channels.bilibili") }}</h3>
                    <span v-if="props.snapshot.bilibili === null" class="cosmos-pill">{{ text.t("channels.absent") }}</span>
                </div>
                <BilibiliChannelCard
                    v-if="props.snapshot.bilibili !== null"
                    :status="props.snapshot.bilibili"
                    :probe="props.probes['bilibili']"
                    :now="props.now"
                    :request-qr="props.requestBilibiliQr ?? fallbackRequestQr"
                    :poll-qr="props.pollBilibiliQr ?? fallbackPollQr"
                    @update-config="(patch) => emit('bilibiliConfig', patch)"
                    @probe="emit('bilibiliProbe')"
                    @collect="emit('bilibiliCollect')"
                    @logout="emit('bilibiliLogout')"
                />
            </section>

            <section class="flex flex-col gap-2">
                <div class="flex items-center gap-2">
                    <h3 class="text-xs font-semibold" style="color: var(--text-muted);">{{ text.t("channels.x") }}</h3>
                    <span v-if="props.snapshot.x === null" class="cosmos-pill">{{ text.t("channels.absent") }}</span>
                </div>
                <XChannelCard
                    v-if="props.snapshot.x !== null"
                    :status="props.snapshot.x"
                    :probe="props.probes['x']"
                    :now="props.now"
                    @save-credentials="(input) => emit('xSaveCredentials', input)"
                    @update-config="(patch) => emit('xConfig', patch)"
                    @probe="emit('xProbe')"
                    @collect="emit('xCollect')"
                    @clear="emit('xClear')"
                />
            </section>

            <section class="flex flex-col gap-2">
                <div class="flex items-center gap-2">
                    <h3 class="text-xs font-semibold" style="color: var(--text-muted);">{{ text.t("channels.qq") }}</h3>
                    <span v-if="props.snapshot.qqConnection === null" class="cosmos-pill">{{ text.t("channels.absent") }}</span>
                    <template v-else>
                        <span class="cosmos-pill">{{ text.t(props.snapshot.qqConnection.hasToken ? "channels.token" : "channels.noToken") }}</span>
                        <span v-if="props.probes['qq']" class="cosmos-pill ml-auto" :class="probeClass(props.probes['qq'])" data-cosmos-probe="qq" :data-phase="props.probes['qq'].phase">{{ probeText(props.probes['qq']) }}</span>
                    </template>
                </div>
                <article v-for="group in props.snapshot.qqGroups ?? []" :key="group.id" class="flex flex-col gap-1.5 rounded-[var(--radius-panel)] p-3" style="background: var(--bg-subtle);">
                    <div class="flex items-center gap-2">
                        <span class="min-w-0 flex-1 truncate text-[13px] font-semibold">{{ group.alias }}</span>
                        <span class="font-[family-name:var(--font-mono)] text-[length:var(--text-2xs)]" style="color: var(--text-muted);">{{ group.maskedId }}</span>
                    </div>
                    <p class="truncate text-[length:var(--text-2xs)]" style="color: var(--text-muted);">{{ lastRun(group.lastPolledAt) }} · {{ text.t("channels.count", {n: group.messageCount}) }}<template v-if="group.lastError"> · {{ group.lastError }}</template></p>
                </article>
            </section>
        </div>

        <footer class="mt-auto flex justify-end gap-2">
            <Button size="sm" variant="subtle" icon-class="i-lucide-activity" :disabled="props.snapshot === null" data-cosmos-probe-all @click="emit('probe')">{{ text.t("channels.probeAll") }}</Button>
            <Button size="sm" variant="primary" icon-class="i-lucide-refresh-cw" :loading="props.syncing" data-cosmos-sync @click="emit('sync')">{{ text.t("channels.sync") }}</Button>
        </footer>
    </section>
</template>
