<script setup lang="ts">
import {computed} from "vue";

import {Button, IconButton} from "@notnotype/nb-ui/components";

import type {VocabReviewChoice, VocabTodayView, WatchdogStatusView} from "cosmos/plugins/workbench-shell/shared/dto";

import type {Ticket} from "../../state/workbench";
import {useCosmosText} from "../../text";
import VocabFlipCard from "../feed/VocabFlipCard.vue";

const props = defineProps<{
    vocab: VocabTodayView | null;
    vocabIndex: number;
    vocabFlipped: boolean;
    vocabSaved: string;
    vocabBusy: boolean;
    status: WatchdogStatusView | null;
    tickets: ReadonlyArray<Ticket>;
    now: number;
}>();

const emit = defineEmits<{
    close: [];
    vocabFlip: [flipped: boolean];
    vocabNext: [];
    vocabReload: [];
    vocabReview: [choice: VocabReviewChoice];
    vocabPractice: [event: Event];
    resolve: [ids: string[] | "all"];
    refreshWatchdog: [];
    openResearch: [];
    openChannels: [];
}>();

const text = useCosmosText();

const openIds = computed(() => props.tickets.filter((ticket) => !ticket.resolved).map((ticket) => ticket.alert.id));
const CHANNEL_STATUS = {healthy: "watchdog.healthy", standby: "watchdog.standby", degraded: "watchdog.down"} as const;
</script>

<template>
    <!-- 右侧轻盈伴读浮岛：吸收 R11-C 高频伴读便捷度（3D 词卡 + Watchdog 巡检 + 研究 Bot 速达），默认收起不挤占主画廊 -->
    <section class="flex h-full min-h-0 flex-col" data-cosmos-companion>
        <header class="flex shrink-0 items-center justify-between gap-2 px-5 py-4" style="background: var(--bg-sidebar);">
            <div class="min-w-0">
                <h2 class="cosmos-serif truncate text-[17px]" style="color: var(--text-main);">{{ text.t("companion.title") }}</h2>
                <p class="truncate text-xs" style="color: var(--text-muted);">{{ text.t("companion.subtitle") }}</p>
            </div>
            <IconButton size="sm" icon-class="i-lucide-x" :title="text.t('companion.close')" data-cosmos-companion-close @click="emit('close')" />
        </header>

        <div class="cosmos-scroll flex min-h-0 flex-1 flex-col gap-5 overflow-y-auto px-5 py-4">
            <section class="flex flex-col gap-2.5">
                <h3 class="text-xs font-semibold" style="color: var(--text-muted);">{{ text.t("companion.vocabSection") }}</h3>
                <VocabFlipCard
                    :today="props.vocab"
                    :index="props.vocabIndex"
                    :flipped="props.vocabFlipped"
                    :saved="props.vocabSaved"
                    :busy="props.vocabBusy"
                    @flip="(flipped) => emit('vocabFlip', flipped)"
                    @next="emit('vocabNext')"
                    @review="(choice) => emit('vocabReview', choice)"
                    @practice="(event) => emit('vocabPractice', event)"
                    @reload="emit('vocabReload')"
                />
            </section>

            <section class="cosmos-card flex flex-col gap-3 p-4">
                <div class="flex items-center justify-between gap-2">
                    <h3 class="text-xs font-semibold" style="color: var(--text-main);">{{ text.t("companion.watchdogSection") }}</h3>
                    <span v-if="props.status !== null" class="text-[11px]" style="color: var(--text-muted);">
                        {{ text.t("watchdog.lastBeat", {time: text.ago(Date.parse(props.status.lastBeatIso), props.now)}) }}
                    </span>
                </div>

                <ul v-if="props.status !== null" class="flex flex-wrap gap-1.5">
                    <li
                        v-for="channel in props.status.channels"
                        :key="channel.id"
                        class="cosmos-pill"
                        :class="channel.status === 'degraded' ? 'cosmos-pill-clay' : channel.status === 'healthy' ? 'cosmos-pill-pine' : ''"
                        :title="channel.detail"
                    >{{ channel.name }} · {{ text.t(CHANNEL_STATUS[channel.status]) }}</li>
                </ul>

                <p v-if="props.tickets.length === 0" class="py-1 text-xs" style="color: var(--text-muted);">{{ text.t("watchdog.noTickets") }}</p>
                <ul v-else class="flex max-h-48 flex-col gap-1.5 overflow-y-auto">
                    <li
                        v-for="ticket in props.tickets"
                        :key="ticket.alert.id"
                        class="flex items-start gap-2 rounded-[12px] p-2.5"
                        :class="ticket.resolved ? 'opacity-60' : ''"
                        style="background: var(--bg-subtle);"
                    >
                        <div class="min-w-0 flex-1">
                            <div class="truncate text-xs font-semibold" style="color: var(--text-main);">{{ ticket.alert.ruleName }}</div>
                            <div class="mt-0.5 line-clamp-2 text-xs" style="color: var(--text-secondary);">{{ ticket.alert.excerpt }}</div>
                        </div>
                        <span v-if="ticket.resolved" class="shrink-0 text-[11px]" style="color: var(--status-success);">{{ text.t("watchdog.resolved") }}</span>
                        <Button v-else size="xs" variant="subtle" @click="emit('resolve', [ticket.alert.id])">{{ text.t("watchdog.resolve") }}</Button>
                    </li>
                </ul>

                <div class="flex items-center justify-between gap-2 pt-1">
                    <Button size="xs" variant="ghost" icon-class="i-lucide-refresh-cw" @click="emit('refreshWatchdog')">{{ text.t("watchdog.refresh") }}</Button>
                    <Button size="xs" variant="primary" :disabled="openIds.length === 0" @click="emit('resolve', 'all')">{{ text.t("watchdog.resolveAll") }}</Button>
                </div>
            </section>

            <section class="flex flex-col gap-2">
                <h3 class="text-xs font-semibold" style="color: var(--text-muted);">{{ text.t("companion.botSection") }}</h3>
                <Button variant="primary" icon-class="i-lucide-bot" data-cosmos-companion-bot @click="emit('openResearch')">{{ text.t("companion.openBot") }}</Button>
                <Button variant="subtle" icon-class="i-lucide-radio-tower" data-cosmos-companion-channels @click="emit('openChannels')">{{ text.t("companion.openChannels") }}</Button>
            </section>
        </div>
    </section>
</template>
