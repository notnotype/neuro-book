<script setup lang="ts">
import {computed} from "vue";

import {Button, Popover} from "@notnotype/nb-ui/components";

import type {WatchdogStatusView} from "cosmos/plugins/workbench-shell/shared/dto";

import type {Ticket} from "../state/workbench";
import {useCosmosText} from "../text";

const props = defineProps<{
    status: WatchdogStatusView | null;
    tickets: ReadonlyArray<Ticket>;
    now: number;
}>();

const emit = defineEmits<{
    resolve: [ids: string[] | "all"];
    refresh: [];
    opened: [];
}>();

const text = useCosmosText();

const openIds = computed(() => props.tickets.filter((ticket) => !ticket.resolved).map((ticket) => ticket.alert.id));
// 列表一次只取最近的一批；取满时总数以值守状态为准。
const openCount = computed(() => Math.max(openIds.value.length, openIds.value.length < 20 ? 0 : (props.status?.openAlerts ?? 0)));
const mood = computed(() => {
    if (props.status === null) return "absent";
    if (props.status.state === "degraded") return "degraded";
    return openIds.value.length > 0 ? "pending" : "clear";
});
const label = computed(() => {
    switch (mood.value) {
        case "absent":
            return text.t("watchdog.absent");
        case "degraded":
            return text.t("watchdog.degraded");
        case "pending":
            return text.t("watchdog.pending", {n: openCount.value});
        default:
            return text.t(props.status?.state === "idle" ? "watchdog.idle" : "watchdog.clear");
    }
});
const tone = computed(() => {
    if (mood.value === "clear") return {background: "var(--status-success-bg)", color: "var(--status-success)", borderColor: "var(--border-accent)"};
    if (mood.value === "absent") return {background: "var(--bg-subtle)", color: "var(--text-muted)", borderColor: "transparent"};
    return {background: "var(--cosmos-clay-bg)", color: "var(--cosmos-clay)", borderColor: "transparent"};
});

const CHANNEL_STATUS = {healthy: "watchdog.healthy", standby: "watchdog.standby", degraded: "watchdog.down"} as const;
</script>

<template>
    <Popover align="end" :title="text.t('watchdog.title')" content-class="cosmos-solid w-[344px]" @update:open="(open: boolean) => open && emit('opened')">
        <template #trigger>
            <button
                type="button"
                class="flex h-8 items-center gap-2 rounded-[var(--radius-pill)] border px-3 text-xs font-medium transition-colors duration-[var(--motion-move)] ease-[var(--ease-layout)] disabled:cursor-default"
                :style="tone"
                :disabled="props.status === null"
                :data-cosmos-watchdog="mood"
            >
                <span v-if="mood === 'clear'" class="i-lucide-shield-check size-3.5" />
                <span v-else class="cosmos-live-dot" :data-pulse="mood === 'pending' || mood === 'degraded'" />
                <span class="whitespace-nowrap">{{ label }}</span>
            </button>
        </template>

        <template #header-extra>
            <span v-if="props.status !== null" class="text-[length:var(--text-2xs)]" style="color: var(--text-muted);">
                {{ text.t("watchdog.lastBeat", {time: text.ago(Date.parse(props.status.lastBeatIso), props.now)}) }}
            </span>
        </template>

        <div v-if="props.status !== null" class="flex flex-col gap-3" data-cosmos-watchdog-panel>
            <ul class="flex flex-wrap gap-1.5">
                <li v-for="channel in props.status.channels" :key="channel.id" class="cosmos-pill" :class="channel.status === 'degraded' ? 'cosmos-pill-clay' : channel.status === 'healthy' ? 'cosmos-pill-pine' : ''" :title="channel.detail">
                    {{ channel.name }} · {{ text.t(CHANNEL_STATUS[channel.status]) }}
                </li>
            </ul>

            <p v-if="props.tickets.length === 0" class="py-2 text-center text-xs" style="color: var(--text-muted);">{{ text.t("watchdog.noTickets") }}</p>
            <ul v-else class="flex max-h-64 flex-col gap-1.5 overflow-y-auto" :aria-label="text.t('watchdog.tickets')">
                <li
                    v-for="ticket in props.tickets"
                    :key="ticket.alert.id"
                    class="flex items-start gap-2 rounded-[var(--radius-panel)] p-2.5 transition-opacity duration-[var(--motion-move)]"
                    :class="ticket.resolved ? 'opacity-60' : ''"
                    style="background: var(--bg-subtle);"
                    :data-cosmos-ticket="ticket.alert.id"
                    :data-resolved="ticket.resolved"
                >
                    <div class="min-w-0 flex-1">
                        <div class="truncate text-xs font-semibold" style="color: var(--text-main);">{{ ticket.alert.ruleName }}</div>
                        <div class="mt-0.5 line-clamp-2 text-xs" style="color: var(--text-secondary);">{{ ticket.alert.excerpt }}</div>
                        <div class="mt-1 truncate text-[length:var(--text-2xs)]" style="color: var(--text-muted);">{{ ticket.alert.groupAlias }} · {{ text.ago(ticket.alert.createdAt, props.now) }}</div>
                    </div>
                    <span v-if="ticket.resolved" class="shrink-0 text-[length:var(--text-2xs)]" style="color: var(--status-success);">{{ text.t("watchdog.resolved") }}</span>
                    <Button v-else size="xs" variant="subtle" data-cosmos-ticket-resolve @click="emit('resolve', [ticket.alert.id])">{{ text.t("watchdog.resolve") }}</Button>
                </li>
            </ul>

            <div class="flex items-center justify-between gap-2">
                <Button size="sm" variant="ghost" icon-class="i-lucide-refresh-cw" data-cosmos-watchdog-refresh @click="emit('refresh')">{{ text.t("watchdog.refresh") }}</Button>
                <Button size="sm" variant="primary" :disabled="openIds.length === 0" data-cosmos-resolve-all @click="emit('resolve', 'all')">{{ text.t("watchdog.resolveAll") }}</Button>
            </div>
        </div>
    </Popover>
</template>
