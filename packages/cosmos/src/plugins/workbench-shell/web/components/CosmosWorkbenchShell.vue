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
import CompanionPanel from "./panels/CompanionPanel.vue";
import ResearchPanel from "./panels/ResearchPanel.vue";
import ReadingSheet from "./reading/ReadingSheet.vue";
import RecoveryBar from "./RecoveryBar.vue";

const props = defineProps<{
    workbench: Workbench;
    layouts: ReadonlyArray<FeedLayoutRegistration>;
}>();

const RAIL_COLLAPSED_PX = 56;
const RAIL_DEFAULT_PX = 228;
const ISLAND_GUTTER_PX = 10;

const text = useCosmosText();

const expanded = ref(false);
const resizing = ref(false);
// 拖宽过的侧栏在收起再展开、窗口改变大小后都回到这个宽度。
const railWidth = ref(RAIL_DEFAULT_PX);
const panels = computed(() => [
    {
        id: "rail",
        sizing: "fixed" as const,
        defaultSizePx: railWidth.value,
        minSizePx: 196,
        maxSizePx: 320,
        overflow: "visible" as const,
        // 收起态固定为 56px 图标浮岛，锁死收起状态禁止拖拽或键盘拉开；展开后允许在 196..320px 间拖拽改宽。
        collapse: {collapsedSize: RAIL_COLLAPSED_PX, collapsed: !expanded.value, locked: true},
    },
    {id: "stage", sizing: "weight" as const, defaultSizePx: 960, minSizePx: 480, overflow: "visible" as const},
]);

function onRailGesture(state: {readonly sizesPx: ReadonlyArray<number>; readonly collapsed: Readonly<Record<string, boolean>>}): void {
    resizing.value = false;
    const width = state.sizesPx[0];
    if (expanded.value && width !== undefined && width > RAIL_COLLAPSED_PX) railWidth.value = width;
}

function openVocabPractice(event: Event): void {
    const vocabCard = props.workbench.allCards.value.find((card) => card.kind === "vocab_app");
    if (vocabCard === undefined) return;
    props.workbench.closePanel();
    const target = event.currentTarget instanceof HTMLElement ? event.currentTarget.getBoundingClientRect() : null;
    props.workbench.open(vocabCard, target === null ? null : {left: target.left, top: target.top, width: target.width, height: target.height});
}

const scrolled = ref(false);
const scroller = ref<HTMLElement | null>(null);

function onScroll(): void {
    scrolled.value = (scroller.value?.scrollTop ?? 0) > 8;
}

watch(() => props.workbench.channel.value, () => {
    if (scroller.value !== null) scroller.value.scrollTop = 0;
    scrolled.value = false;
});

// 刊头日期与“几分钟前”以最近一次值守状态为准。
const now = ref(Date.now());
watch([() => props.workbench.watchdog.value, () => props.workbench.tickets.value], () => {
    now.value = Date.now();
});

const today = computed(() => new Intl.DateTimeFormat(text.locale, {year: "numeric", month: "long", day: "numeric", weekday: "long"}).format(now.value));
const channelDegraded = computed(() => props.workbench.watchdog.value?.state === "degraded");
const layout = computed(() => props.layouts[0] ?? null);
const vocabIndex = computed(() => props.workbench.vocabIndex.value);
const hasSearch = computed(() => props.workbench.searchQuery.value.trim() !== "");

const researchContext = computed(() => {
    const request = props.workbench.reading.value;
    return request === null ? undefined : feedCardTitle(request.card);
});

function toggleSidePanel(kind: "research" | "companion"): void {
    if (props.workbench.panel.value === kind) props.workbench.closePanel();
    else void props.workbench.openPanel(kind);
}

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
    <div class="cosmos-app-frame h-dvh w-full overflow-hidden select-none" :data-resizing="resizing || undefined" data-cosmos-workbench-shell>
        <Splitter
            class="cosmos-shell-splitter"
            :panels="panels"
            :sash-sizes="[ISLAND_GUTTER_PX]"
            :disabled="!expanded"
            @gesture-start="resizing = true"
            @gesture-end="onRailGesture"
            @gesture-cancel="resizing = false"
        >
            <template #panel-rail>
                <CosmosNavRail
                    :expanded="expanded"
                    :channel="props.workbench.channel.value"
                    :counts="props.workbench.counts.value"
                    :channel-degraded="channelDegraded"
                    @toggle="expanded = !expanded"
                    @select="(channel) => props.workbench.setChannel(channel)"
                    @channels="props.workbench.openPanel('channels')"
                    @onboarding="props.workbench.onboardingOpen.value = true"
                />
            </template>
            <template #panel-stage>
                <!-- 右侧主画廊大浮岛（22px 四角真圆角 + overflow: hidden）：去掉满宽顶栏，四角通透露白 -->
                <main class="cosmos-gallery-island isolate flex h-full min-w-0 flex-col" data-cosmos-stage>
                    <div ref="scroller" class="cosmos-scroll min-h-0 flex-1 overflow-x-hidden overflow-y-auto" data-cosmos-scroller @scroll.passive="onScroll">
                        <CosmosMasthead
                            :channel="props.workbench.channel.value"
                            :search-query="props.workbench.searchQuery.value"
                            :counts="props.workbench.counts.value"
                            :status="props.workbench.watchdog.value"
                            :tickets="props.workbench.tickets.value"
                            :appearance="props.workbench.appearance.value"
                            :scrolled="scrolled"
                            :syncing="props.workbench.syncing.value"
                            :offline="props.workbench.offline.value"
                            :companion-open="props.workbench.panel.value === 'companion'"
                            :research-open="props.workbench.panel.value === 'research'"
                            :now="now"
                            @select="(channel) => props.workbench.setChannel(channel)"
                            @search="(query) => props.workbench.setSearchQuery(query)"
                            @resolve="(ids) => props.workbench.resolve(ids)"
                            @watchdog-opened="props.workbench.pruneTickets()"
                            @refresh-watchdog="props.workbench.refreshWatchdog()"
                            @companion="toggleSidePanel('companion')"
                            @research="toggleSidePanel('research')"
                            @toggle-appearance="props.workbench.toggleAppearance()"
                        />

                        <div class="mx-auto w-full max-w-[1280px] px-7 pt-1 pb-12 select-text max-[1240px]:px-5">
                            <!-- 画廊开篇标题行：频道名 + 日期 + 渠道快捷状态胶囊 -->
                            <div class="mb-4 flex flex-wrap items-baseline justify-between gap-3 px-0.5">
                                <div class="flex min-w-0 flex-wrap items-baseline gap-3">
                                    <h1 class="cosmos-serif text-2xl leading-tight" style="color: var(--text-main);">{{ text.t(`channel.${props.workbench.channel.value}`) }}</h1>
                                    <span class="text-[13px] whitespace-nowrap" style="color: var(--text-muted);">{{ today }}</span>
                                </div>
                                <button
                                    type="button"
                                    class="inline-flex items-center gap-2 rounded-[var(--radius-pill)] px-3 py-1.5 text-xs transition-colors duration-[var(--motion-fast)] hover:bg-[var(--bg-hover)]"
                                    style="background: var(--bg-subtle); color: var(--text-secondary);"
                                    :title="text.t('masthead.channels')"
                                    data-cosmos-channels-toggle
                                    @click="props.workbench.openPanel('channels')"
                                >
                                    <span class="size-1.5 rounded-full" :style="{background: channelDegraded ? 'var(--cosmos-clay)' : 'var(--accent-main)'}" aria-hidden="true" />
                                    <span class="tabular-nums">{{ text.t("masthead.itemCount", {n: props.workbench.cards.value.length}) }}</span>
                                    <span class="i-lucide-radio-tower size-3.5" style="color: var(--text-muted);" aria-hidden="true" />
                                </button>
                            </div>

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
                            <FeedNotice
                                v-else-if="props.workbench.cards.value.length === 0 && hasSearch"
                                kind="empty"
                                :title="text.t('state.searchEmptyTitle')"
                                :detail="text.t('state.searchEmptyDesc')"
                            >
                                <Button variant="primary" data-cosmos-clear-search @click="props.workbench.setSearchQuery('')">{{ text.t("state.clearSearch") }}</Button>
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

        <SidePanel :open="props.workbench.panel.value === 'companion'" :label="text.t('companion.title')" width="380px" floating content-class="cosmos-solid cosmos-island-drawer" @update:open="closePanel">
            <CompanionPanel
                :vocab="props.workbench.vocab.value"
                :vocab-index="vocabIndex"
                :vocab-flipped="props.workbench.vocabFlipped.value"
                :vocab-saved="props.workbench.vocabSaved.value"
                :vocab-busy="props.workbench.vocabBusy.value"
                :status="props.workbench.watchdog.value"
                :tickets="props.workbench.tickets.value"
                :now="now"
                @close="props.workbench.closePanel()"
                @vocab-flip="(flipped: boolean) => (props.workbench.vocabFlipped.value = flipped)"
                @vocab-next="props.workbench.nextWord()"
                @vocab-reload="props.workbench.reloadVocab()"
                @vocab-review="props.workbench.reviewVocab"
                @vocab-practice="openVocabPractice"
                @resolve="(ids) => props.workbench.resolve(ids)"
                @refresh-watchdog="props.workbench.refreshWatchdog()"
                @open-research="props.workbench.openPanel('research')"
                @open-channels="props.workbench.openPanel('channels')"
            />
        </SidePanel>

        <SidePanel :open="props.workbench.panel.value === 'research'" :label="text.t('research.title')" width="420px" floating content-class="cosmos-solid cosmos-island-drawer" @update:open="closePanel">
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

        <SidePanel :open="props.workbench.panel.value === 'channels'" :label="text.t('channels.title')" width="440px" floating content-class="cosmos-solid cosmos-island-drawer" @update:open="closePanel">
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
