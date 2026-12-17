<script setup lang="ts">
import {computed, ref, watch} from "vue";

import {Splitter} from "@notnotype/nb-layout/vue";
import {Button, NotificationStack, SidePanel} from "@notnotype/nb-ui/components";

import type {FeedLayoutRegistration} from "cosmos/plugins/workbench-shell/shared/contracts";

import {feedCardTitle} from "../../shared/dto";
import type {Workbench} from "../state/workbench";
import {cosmosRef, useCosmosText} from "../text";
import CosmosMasthead from "./CosmosMasthead.vue";
import CosmosNavRail from "./CosmosNavRail.vue";
import FeedNotice from "./FeedNotice.vue";
import FeedSkeleton from "./FeedSkeleton.vue";
import OnboardingDialog from "./OnboardingDialog.vue";
import ChannelsPanel from "./panels/ChannelsPanel.vue";
import ResearchPanel from "./panels/ResearchPanel.vue";
import ReadingSheet from "./reading/ReadingSheet.vue";
import RecoveryBar from "./RecoveryBar.vue";

const props = defineProps<{
    workbench: Workbench;
    layouts: ReadonlyArray<FeedLayoutRegistration>;
}>();

const RAIL_COLLAPSED_PX = 56;
const RAIL_DEFAULT_PX = 220;

const text = useCosmosText();

const expanded = ref(false);
// 拖宽过的侧栏在收起再展开、窗口改变大小后都回到这个宽度。
const railWidth = ref(RAIL_DEFAULT_PX);
const panels = computed(() => [
    {
        id: "rail",
        sizing: "fixed" as const,
        defaultSizePx: railWidth.value,
        minSizePx: 196,
        maxSizePx: 272,
        // 收起态固定为 56px 图标轨，锁死收起状态禁止拖拽或键盘拉开；展开后允许在 min/max 区间内拖拽改宽。
        collapse: {collapsedSize: RAIL_COLLAPSED_PX, collapsed: !expanded.value, locked: true},
    },
    {id: "stage", sizing: "weight" as const, defaultSizePx: 960, minSizePx: 480},
]);

function onRailGesture(state: {readonly sizesPx: ReadonlyArray<number>; readonly collapsed: Readonly<Record<string, boolean>>}): void {
    const width = state.sizesPx[0];
    if (expanded.value && width !== undefined && width > RAIL_COLLAPSED_PX) railWidth.value = width;
}

const scrolled = ref(false);
const scroller = ref<HTMLElement | null>(null);

function onScroll(): void {
    scrolled.value = (scroller.value?.scrollTop ?? 0) > 4;
}

watch(() => props.workbench.channel.value, () => {
    if (scroller.value !== null) scroller.value.scrollTop = 0;
    scrolled.value = false;
});

// 顶栏的日期与“几分钟前”以最近一次值守状态为准。
const now = ref(Date.now());
watch([() => props.workbench.watchdog.value, () => props.workbench.tickets.value], () => {
    now.value = Date.now();
});

const layout = computed(() => props.layouts[0] ?? null);

const vocabIndex = computed(() => props.workbench.vocabIndex.value);

const researchContext = computed(() => {
    const request = props.workbench.reading.value;
    return request === null ? undefined : feedCardTitle(request.card);
});

function closePanel(open: boolean): void {
    if (!open) props.workbench.closePanel();
}

async function finishOnboarding(): Promise<void> {
    props.workbench.onboardingOpen.value = false;
    await props.workbench.reload();
}

function canRate(card: Parameters<Workbench["mute"]>[0]): boolean {
    return props.workbench.source.value?.canRate(card) === true;
}
</script>

<template>
    <div class="h-dvh w-full overflow-hidden" style="background: var(--bg-main); color: var(--text-main);" data-cosmos-workbench-shell>
        <Splitter class="cosmos-shell-splitter" :panels="panels" :disabled="!expanded" @gesture-end="onRailGesture">
            <template #panel-rail>
                <CosmosNavRail
                    :expanded="expanded"
                    :channel="props.workbench.channel.value"
                    :counts="props.workbench.counts.value"
                    @toggle="expanded = !expanded"
                    @select="(channel) => props.workbench.setChannel(channel)"
                    @channels="props.workbench.openPanel('channels')"
                    @onboarding="props.workbench.onboardingOpen.value = true"
                />
            </template>
            <template #panel-stage>
                <!-- 隔离层叠上下文：CosmosMasthead 的 z-10 仅作用于主栏内部，不压过左侧 Splitter 的悬停分割线（z-index: 1）。 -->
                <main class="isolate flex h-full min-w-0 flex-col" data-cosmos-stage>
                    <CosmosMasthead
                        :channel="props.workbench.channel.value"
                        :counts="props.workbench.counts.value"
                        :status="props.workbench.watchdog.value"
                        :tickets="props.workbench.tickets.value"
                        :appearance="props.workbench.appearance.value"
                        :scrolled="scrolled"
                        :syncing="props.workbench.syncing.value"
                        :offline="props.workbench.offline.value"
                        :now="now"
                        @select="(channel) => props.workbench.setChannel(channel)"
                        @resolve="(ids) => props.workbench.resolve(ids)"
                        @watchdog-opened="props.workbench.pruneTickets()"
                        @refresh-watchdog="props.workbench.refreshWatchdog()"
                        @research="props.workbench.openPanel('research')"
                        @channels="props.workbench.openPanel('channels')"
                        @toggle-appearance="props.workbench.toggleAppearance()"
                    />
                    <div ref="scroller" class="min-h-0 flex-1 overflow-x-hidden overflow-y-auto" data-cosmos-scroller @scroll.passive="onScroll">
                        <div class="mx-auto w-full max-w-[1440px] px-8 pt-3 pb-12 max-[1240px]:px-5">
                            <RecoveryBar
                                :phase="props.workbench.recovery.value"
                                :reason="props.workbench.recoveryReason.value"
                                @reconnect="props.workbench.reconnect()"
                                @dismiss="props.workbench.dismissRecovery()"
                            />
                            <FeedSkeleton v-if="props.workbench.phase.value === 'loading'" />
                            <FeedNotice v-else-if="props.workbench.phase.value === 'failed'" kind="failed" :title="text.t('state.failedTitle')" :detail="props.workbench.failure.value">
                                <Button variant="primary" icon-class="i-lucide-rotate-cw" data-cosmos-retry @click="props.workbench.reload()">{{ text.t("state.retry") }}</Button>
                            </FeedNotice>
                            <FeedNotice v-else-if="props.workbench.cards.value.length === 0" kind="empty" :title="text.t('state.emptyTitle')" :detail="text.t('state.emptyDesc')">
                                <Button v-if="props.workbench.channel.value !== 'all'" variant="subtle" data-cosmos-back-all @click="props.workbench.setChannel('all')">{{ text.t("state.backToAll") }}</Button>
                                <Button variant="subtle" icon-class="i-lucide-radio-tower" @click="props.workbench.openPanel('channels')">{{ text.t("state.checkChannels") }}</Button>
                                <Button variant="primary" icon-class="i-lucide-sparkles" @click="props.workbench.onboardingOpen.value = true">{{ text.t("nav.onboarding") }}</Button>
                            </FeedNotice>
                            <component
                                :is="layout.component"
                                v-else-if="layout !== null"
                                :cards="props.workbench.cards.value"
                                :all-cards="props.workbench.allCards.value"
                                :channel="props.workbench.channel.value"
                                :vocab="props.workbench.vocab.value"
                                :vocab-index="vocabIndex"
                                :vocab-flipped="props.workbench.vocabFlipped.value"
                                :vocab-saved="props.workbench.vocabSaved.value"
                                :vocab-busy="props.workbench.vocabBusy.value"
                                :can-rate="canRate"
                                @open="props.workbench.open"
                                @mute="props.workbench.mute"
                                @boost="props.workbench.boost"
                                @vocab-flip="(flipped: boolean) => (props.workbench.vocabFlipped.value = flipped)"
                                @vocab-next="props.workbench.nextWord()"
                                @vocab-reload="props.workbench.reloadVocab()"
                                @vocab-review="props.workbench.reviewVocab"
                            />
                        </div>
                    </div>
                </main>
            </template>
        </Splitter>

        <ReadingSheet :workbench="props.workbench" />

        <SidePanel :open="props.workbench.panel.value === 'research'" :label="text.t('research.title')" width="400px" floating content-class="cosmos-solid" @update:open="closePanel">
            <ResearchPanel
                :session="props.workbench.research"
                :editor="props.workbench.memoryEditor"
                :context="researchContext"
                @close="props.workbench.closePanel()"
                @saved="props.workbench.notifications.notify({tone: 'success', message: cosmosRef('toast.saved')})"
                @conflict="props.workbench.notifications.notify({tone: 'warning', message: cosmosRef('toast.conflict')})"
                @failed="(reason) => props.workbench.notifications.notify({tone: 'danger', message: reason})"
            />
        </SidePanel>

        <SidePanel :open="props.workbench.panel.value === 'channels'" :label="text.t('channels.title')" width="420px" floating content-class="cosmos-solid" @update:open="closePanel">
            <ChannelsPanel
                :snapshot="props.workbench.channels.value"
                :failure="props.workbench.channelsFailure.value"
                :probes="props.workbench.probes.value"
                :syncing="props.workbench.syncing.value"
                :now="now"
                :request-bilibili-qr="() => props.workbench.bilibiliQrCode()"
                :poll-bilibili-qr="(key) => props.workbench.bilibiliPollQr(key)"
                @retry="props.workbench.loadChannels()"
                @probe="props.workbench.probeChannels()"
                @sync="props.workbench.sync()"
                @bilibili-config="(patch) => void props.workbench.bilibiliUpdateConfig(patch)"
                @bilibili-probe="void props.workbench.bilibiliProbe()"
                @bilibili-collect="void props.workbench.bilibiliCollect()"
                @bilibili-logout="void props.workbench.bilibiliLogout()"
                @x-save-credentials="(input) => void props.workbench.xSetCredentials(input)"
                @x-config="(patch) => void props.workbench.xUpdateConfig(patch)"
                @x-probe="void props.workbench.xProbe()"
                @x-collect="void props.workbench.xCollect()"
                @x-clear="void props.workbench.xClearCredentials()"
                @close="props.workbench.closePanel()"
            />
        </SidePanel>

        <OnboardingDialog
            :open="props.workbench.onboardingOpen.value"
            :services="props.workbench.services"
            @close="props.workbench.onboardingOpen.value = false"
            @finished="finishOnboarding"
            @changed="props.workbench.reload()"
        />

        <NotificationStack :queue="props.workbench.notifications" position="bottom-right" />
    </div>
</template>
