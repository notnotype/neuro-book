<script setup lang="ts">
/**
 * 因果景的主画布（docs/specs/plot/causal-net.md 的“因果景的五个页签”）：一座岛，岛头左边五个页签，右边是当前页签自己的工具。
 * 不在因果景里时（IDE 模式、画布并排）只有网图，页签不出现；进出因果景网图的实例不重建，视野与选中都在。
 *
 * 五块第一次去到才挂上，之后一直留着：来回切不重读、不丢滚动位置。收起来的一块用 `visibility` 藏而不是 `display`：网图按容器
 * 量尺寸，量到 0 宽会换成窄版。
 */
import {computed, onBeforeUnmount, onMounted, provide, reactive, shallowRef, watch} from "vue";
import type {Ref, ShallowRef} from "vue";

import {SegmentedControl} from "@notnotype/nb-ui/components";

import type {CalendarDraftSlot, CanonReads} from "nbook/plugins/canon/shared/reads";

import type {PlotAuthorClient} from "../../author";
import type {CausalHubController} from "../../beats/causal-hub";
import type {PlotBeatsSharedStore} from "../../beats/shared-store";
import {HUB_TAB_KEY} from "../../hub-pane";
import {CAUSAL_HUB_TABS, newGoalsState, newLedgerState, newSecretsState, newTimelineState} from "../../pages";
import type {CausalHubTab, CausalNetPageState} from "../../pages";
import {usePlotText} from "../../text";
import type {TimelineAsk, TimelineJumps} from "../../timeline/jumps";
import GoalsPage from "../GoalsPage.vue";
import LedgerPage from "../LedgerPage.vue";
import SecretsPage from "../SecretsPage.vue";
import TimelinePage from "../timeline/TimelinePage.vue";
import CausalNetPage from "./CausalNetPage.vue";

const props = defineProps<{
    reads: CanonReads;
    client: PlotAuthorClient;
    beatsStore: PlotBeatsSharedStore;
    state: CausalNetPageState;
    hub: CausalHubController;
    open: (id: string) => void;
    openArrange: (chapterId?: string) => void;
    /** 打开新建条目的窗口。 */
    newEntry?: () => void;
    /** 时间轴那一页要的几样：去别处的动作、最近开着的正文、命令带来的定位、没存的历法草稿。 */
    timeline: {readonly jumps: TimelineJumps; readonly activeDocument: Readonly<Ref<string>>; readonly ask: ShallowRef<TimelineAsk | null>; readonly calendar?: CalendarDraftSlot};
}>();

const text = usePlotText();
const state = props.state;
const hosted = computed(() => props.hub.hosted.value);
const tab = computed<CausalHubTab>(() => (hosted.value ? (state.tab ?? "net") : "net"));
provide(HUB_TAB_KEY, tab);
const options = computed(() => CAUSAL_HUB_TABS.map((value) => ({value, label: text(`hub.tabs.${value}`)})));

state.ledger ??= newLedgerState();
state.secrets ??= newSecretsState();
state.goals ??= newGoalsState();
state.timeline ??= newTimelineState();

const visited = reactive(new Set<CausalHubTab>(["net", tab.value]));
watch(tab, (next) => visited.add(next));
const go = (next: CausalHubTab): void => {
    state.tab = next;
};
watch(() => props.hub.request.value, () => {
    const next = props.hub.take();
    if (next !== null) go(next);
}, {immediate: true});

/** 目标表里点“基于某个秘密”：换到知情表、滚到那一行。序号让同一个秘密连点两次也再滚一次。 */
const reveal = shallowRef<{readonly point: string; readonly token: number} | null>(null);
const revealSecret = (point: string): void => {
    reveal.value = {point, token: (reveal.value?.token ?? 0) + 1};
    go("secrets");
};

/**
 * 页签占多宽，各块的岛头就从多远开始（`--hub-start-pad`）。放不下时页签自己占一行：判据按岛的宽度，不按窗口（右边可能开着搭子）。
 */
const root = shallowRef<HTMLElement | null>(null);
const tabs = shallowRef<HTMLElement | null>(null);
const rootWidth = shallowRef(1200);
const tabsWidth = shallowRef(320);
const stacked = computed(() => rootWidth.value < 860);
let observer: ResizeObserver | null = null;
const measure = (): void => {
    if (root.value !== null && root.value.clientWidth > 0) rootWidth.value = root.value.clientWidth;
    if (tabs.value !== null && tabs.value.offsetWidth > 0) tabsWidth.value = tabs.value.offsetWidth;
};
onMounted(() => {
    measure();
    if (typeof ResizeObserver === "undefined") return;
    observer = new ResizeObserver(measure);
    if (root.value !== null) observer.observe(root.value);
});
watch(tabs, (element, before) => {
    if (before != null) observer?.unobserve(before);
    if (element !== null) observer?.observe(element);
    measure();
}, {flush: "post"});
onBeforeUnmount(() => observer?.disconnect());
const lead = computed(() => (stacked.value ? 12 : tabsWidth.value + 28));
const vars = computed(() => (hosted.value ? {"--hub-start-pad": `${lead.value}px`} : {}));
</script>

<template>
    <div ref="root" class="chp" :class="{'is-hosted': hosted, 'is-stacked': hosted && stacked}" :style="vars" :data-causal-hub="hosted ? tab : undefined">
        <div v-if="hosted" class="chp-bar">
            <div ref="tabs" class="chp-tabs">
                <SegmentedControl size="sm" :aria-label="text('hub.label')" :options="options" :model-value="tab" data-causal-hub-tabs @update:model-value="(value) => go(value as CausalHubTab)" />
            </div>
        </div>
        <div class="chp-panes">
            <section class="chp-pane" :class="{'is-on': tab === 'net'}" :inert="tab !== 'net'" :aria-label="hosted ? text('hub.tabs.net') : undefined" data-causal-hub-pane="net">
                <CausalNetPage :reads="props.reads" :client="props.client" :beats-store="props.beatsStore" :state="state" :hub="hosted" :open-arrange="props.openArrange" />
            </section>
            <template v-if="hosted">
                <section v-if="visited.has('ledger')" class="chp-pane" :class="{'is-on': tab === 'ledger'}" :inert="tab !== 'ledger'" :aria-label="text('hub.tabs.ledger')" data-causal-hub-pane="ledger">
                    <LedgerPage hub :reads="props.reads" :client="props.client" :state="state.ledger!" :open="props.open" :open-chapter="props.openArrange" />
                </section>
                <section v-if="visited.has('secrets')" class="chp-pane" :class="{'is-on': tab === 'secrets'}" :inert="tab !== 'secrets'" :aria-label="text('hub.tabs.secrets')" data-causal-hub-pane="secrets">
                    <SecretsPage hub :reads="props.reads" :client="props.client" :state="state.secrets!" :open="props.open" :new-entry="props.newEntry" :reveal="reveal" />
                </section>
                <section v-if="visited.has('goals')" class="chp-pane" :class="{'is-on': tab === 'goals'}" :inert="tab !== 'goals'" :aria-label="text('hub.tabs.goals')" data-causal-hub-pane="goals">
                    <GoalsPage hub :reads="props.reads" :client="props.client" :state="state.goals!" :open="props.open" @reveal-secret="revealSecret" />
                </section>
                <section v-if="visited.has('timeline')" class="chp-pane" :class="{'is-on': tab === 'timeline'}" :inert="tab !== 'timeline'" :aria-label="text('hub.tabs.timeline')" data-causal-hub-pane="timeline">
                    <TimelinePage :lead="lead" :reads="props.reads" :client="props.client" :beats-store="props.beatsStore" :state="state.timeline!" :jumps="props.timeline.jumps" :active-document="props.timeline.activeDocument" :ask="props.timeline.ask" :calendar="props.timeline.calendar" />
                </section>
            </template>
        </div>
    </div>
</template>

<style scoped>
.chp {
    position: relative;
    display: flex;
    width: 100%;
    height: 100%;
    min-height: 0;
    flex-direction: column;
    background: var(--bg-main);
}
/* 页签与各块自己的岛头同一条 46px：页签浮在上面，各块的岛头按 `--hub-start-pad` 让开 */
.chp-bar {
    position: absolute;
    z-index: 8;
    top: 0;
    left: 0;
    display: flex;
    height: 46px;
    align-items: center;
    padding-left: 12px;
}
.chp.is-stacked .chp-bar {
    position: relative;
    flex: none;
    height: 44px;
    padding: 4px 12px 0;
}
.chp.is-stacked .chp-tabs {
    width: 100%;
}
.chp.is-stacked .chp-tabs :deep([role="radiogroup"]) {
    width: 100%;
}
.chp-panes {
    position: relative;
    min-height: 0;
    flex: 1 1 auto;
}
.chp-pane {
    position: absolute;
    inset: 0;
    overflow: hidden;
    opacity: 0;
    visibility: hidden;
    transition:
        opacity var(--motion-fast) var(--ease-layout),
        visibility 0s linear var(--motion-fast);
}
.chp-pane.is-on {
    opacity: 1;
    visibility: visible;
    transition:
        opacity var(--motion-base) var(--ease-layout),
        visibility 0s;
}
</style>
