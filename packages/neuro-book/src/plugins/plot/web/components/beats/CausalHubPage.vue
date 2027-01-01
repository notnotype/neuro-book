<script setup lang="ts">
/**
 * 因果景的主画布（docs/specs/plot/causal-net.md 的“因果景的五个页签”）：一座岛，岛头左边五个页签，右边是当前页签自己的工具。
 * 不在因果景里时（IDE 模式、画布并排）只有网图，页签不出现；进出因果景网图的实例不重建，视野与选中都在。
 *
 * 五块第一次去到才挂上，之后保留组件实例：离场淡出完成后改为 `display: none` 移出样式、布局与循环动画树，避免后台页签拖慢前台画布；
 * 离场前拍下各滚动容器的偏移，切回摘掉 `display: none` 后同步恢复滚动位置，各子页签的 `ResizeObserver` 均忽略 0 宽高。
 */
import {computed, nextTick, onBeforeUnmount, onMounted, provide, reactive, shallowRef, watch} from "vue";
import type {Ref, ShallowRef} from "vue";

import SceneActionStrip from "nbook/ui/menus/SceneActionStrip.vue";
import {useSceneStageActions} from "nbook/ui/menus/scene-actions";

import type {CalendarDraftSlot, CanonReads} from "nbook/plugins/canon/shared/reads";
import {CAUSAL_SCENE_ID} from "../../../shared/scenes";

import type {PlotAuthorClient} from "../../author";
import type {CausalHubController} from "../../beats/causal-hub";
import type {PlotBeatsSharedStore} from "../../beats/shared-store";
import {HUB_TAB_KEY} from "../../hub-pane";
import {CAUSAL_HUB_TABS, newDecisionsState, newGoalsState, newLedgerState, newSecretsState, newTimelineState} from "../../pages";
import type {CausalHubTab, CausalNetPageState} from "../../pages";
import {usePlotText} from "../../text";
import type {TimelineAsk, TimelineJumps} from "../../timeline/jumps";
import DecisionsPage from "../DecisionsPage.vue";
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
    /** 待定与约束的条数与到期条数（供第六页签计数徽标与到期圆点）；未给或未读到时返回 null。 */
    decisionsStats?: () => {readonly pending: number; readonly overdue: number} | null;
}>();

const text = usePlotText();
const state = props.state;
const hosted = computed(() => props.hub.hosted.value);
const stageActions = useSceneStageActions(CAUSAL_SCENE_ID);
const tab = computed<CausalHubTab>(() => (hosted.value ? (state.tab ?? "net") : "net"));
provide(HUB_TAB_KEY, tab);
// 页面只在它是所在组的活动标签时挂着：挂着就报告前面是哪个页签，卸下清掉。
watch(tab, (now) => {
    props.hub.front.value = now;
}, {immediate: true});
onBeforeUnmount(() => {
    props.hub.front.value = null;
});
const PRIMARY_TABS = CAUSAL_HUB_TABS.slice(0, 5);
const decisionsCount = computed(() => props.decisionsStats?.() ?? null);
const decisionsPending = computed(() => decisionsCount.value?.pending ?? 0);
const decisionsOverdue = computed(() => decisionsCount.value?.overdue ?? 0);
const decisionsAriaLabel = computed(() => (decisionsOverdue.value > 0
    ? text("hub.decisionsAriaOverdue", {count: decisionsPending.value})
    : text("hub.decisionsAria", {count: decisionsPending.value})));

state.ledger ??= newLedgerState();
state.secrets ??= newSecretsState();
state.goals ??= newGoalsState();
state.timeline ??= newTimelineState();
state.decisions ??= newDecisionsState();

const visited = reactive(new Set<CausalHubTab>(["net", tab.value]));
/** 已经完成离场淡出、切到 `display: none` 停放的后台页签。 */
const parked = reactive(new Set<CausalHubTab>());
/** 刚摘掉 `display: none`、还没等到 `nextTick` 恢复滚动偏移的页签：同一微任务内又被切走时不拿未恢复的 `0` 覆写 `savedScrolls`。 */
const waking = new Set<CausalHubTab>();
/** 视觉上挂 `.is-on`（不透明度 1）的页签；从 `display: none` 唤醒且有过渡时长时延一帧点亮，保证淡入不断裂。 */
const shown = shallowRef<CausalHubTab>(tab.value);
const paneEls = new Map<CausalHubTab, HTMLElement>();
const setPaneRef = (key: CausalHubTab, el: unknown): void => {
    if (el instanceof HTMLElement) paneEls.set(key, el);
    else paneEls.delete(key);
};
interface SavedScroll {
    readonly el: HTMLElement;
    readonly top: number;
    readonly left: number;
}
const savedScrolls = new Map<CausalHubTab, readonly SavedScroll[]>();
const leaveTimers = new Map<CausalHubTab, ReturnType<typeof setTimeout>>();
let enterFrame: number | null = null;

const firstDurationMs = (el: HTMLElement | undefined): number => {
    if (el === undefined || typeof getComputedStyle !== "function") return 0;
    const raw = getComputedStyle(el).transitionDuration.split(",")[0]?.trim() ?? "";
    if (raw === "") return 0;
    const parsed = Number.parseFloat(raw);
    if (!Number.isFinite(parsed) || parsed <= 0) return 0;
    return raw.endsWith("ms") ? parsed : parsed * 1000;
};

const snapshotScrolls = (key: CausalHubTab): void => {
    if (parked.has(key) || waking.has(key)) return;
    const pane = paneEls.get(key);
    if (pane === undefined) return;
    const items: SavedScroll[] = [];
    if (pane.scrollTop > 0 || pane.scrollLeft > 0) items.push({el: pane, top: pane.scrollTop, left: pane.scrollLeft});
    for (const el of pane.querySelectorAll<HTMLElement>("*")) {
        if (el.scrollTop > 0 || el.scrollLeft > 0) items.push({el, top: el.scrollTop, left: el.scrollLeft});
    }
    savedScrolls.set(key, items);
};

const restoreScrolls = (key: CausalHubTab): void => {
    const items = savedScrolls.get(key);
    if (items === undefined || items.length === 0) return;
    for (const item of items) {
        if (!item.el.isConnected) continue;
        if (item.top > 0) item.el.scrollTop = item.top;
        if (item.left > 0) item.el.scrollLeft = item.left;
    }
};

const clearLeave = (key: CausalHubTab): void => {
    const timer = leaveTimers.get(key);
    if (timer !== undefined) {
        clearTimeout(timer);
        leaveTimers.delete(key);
    }
};

const parkPane = (key: CausalHubTab): void => {
    clearLeave(key);
    waking.delete(key);
    if (tab.value !== key) parked.add(key);
};

const onPaneTransitionEnd = (key: CausalHubTab, event: TransitionEvent): void => {
    if (event.target !== event.currentTarget || event.propertyName !== "opacity") return;
    if (tab.value !== key) parkPane(key);
};

watch(tab, (next, prev) => {
    visited.add(next);
    if (enterFrame !== null) {
        cancelAnimationFrame(enterFrame);
        enterFrame = null;
    }
    if (prev !== undefined && prev !== next) snapshotScrolls(prev);
    clearLeave(next);
    const needsWake = parked.delete(next) || waking.has(next);
    if (needsWake) {
        waking.add(next);
        const wakeMs = firstDurationMs(paneEls.get(next));
        if (wakeMs <= 0) shown.value = next;
        void nextTick(() => {
            if (tab.value !== next) return;
            restoreScrolls(next);
            waking.delete(next);
            if (wakeMs > 0 && typeof requestAnimationFrame === "function") {
                enterFrame = requestAnimationFrame(() => {
                    enterFrame = null;
                    if (tab.value === next) shown.value = next;
                });
            } else {
                shown.value = next;
            }
        });
    } else {
        shown.value = next;
    }
    if (prev !== undefined && prev !== next) {
        const leaveMs = firstDurationMs(paneEls.get(prev));
        if (leaveMs <= 0) parkPane(prev);
        else leaveTimers.set(prev, setTimeout(() => parkPane(prev), leaveMs + 40));
    }
});

watch(hosted, (on) => {
    if (on) return;
    if (enterFrame !== null) {
        cancelAnimationFrame(enterFrame);
        enterFrame = null;
    }
    for (const key of [...leaveTimers.keys()]) clearLeave(key);
    parked.clear();
    waking.clear();
    savedScrolls.clear();
    for (const key of [...visited]) if (key !== "net") visited.delete(key);
    shown.value = "net";
});
const go = (next: CausalHubTab): void => {
    state.tab = next;
};
watch(() => props.hub.request.value, () => {
    const next = props.hub.take();
    if (next !== null) go(next);
}, {immediate: true, flush: "sync"});

/** 六页签键盘漫游：左右方向键循环、Home/End 到两端、激活同时移动焦点。 */
const onTabsKeydown = (event: KeyboardEvent): void => {
    const currentIndex = CAUSAL_HUB_TABS.indexOf(tab.value);
    let targetIndex = -1;
    if (event.key === "ArrowRight") targetIndex = (currentIndex + 1) % CAUSAL_HUB_TABS.length;
    else if (event.key === "ArrowLeft") targetIndex = (currentIndex - 1 + CAUSAL_HUB_TABS.length) % CAUSAL_HUB_TABS.length;
    else if (event.key === "Home") targetIndex = 0;
    else if (event.key === "End") targetIndex = CAUSAL_HUB_TABS.length - 1;
    else return;
    event.preventDefault();
    const next = CAUSAL_HUB_TABS[targetIndex]!;
    go(next);
    void nextTick(() => {
        tabs.value?.querySelector<HTMLButtonElement>(`button[data-value="${next}"]`)?.focus();
    });
};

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
const actionsEl = shallowRef<HTMLElement | null>(null);
const rootWidth = shallowRef(1200);
const tabsWidth = shallowRef(320);
const actionsWidth = shallowRef(0);
const stacked = computed(() => rootWidth.value < 860);
/** 首次冷切因果景时把重图谱画布延后一帧挂载，让点击切景后下一帧立刻呈现页面骨架。 */
const canvasReady = shallowRef(typeof requestAnimationFrame !== "function");
let canvasReadyFrame = 0;
let observer: ResizeObserver | null = null;
let measureFrame = 0;
let pendingRootW: number | undefined;
let pendingTabsW: number | undefined;
let pendingActionsW: number | undefined;
const applyMeasured = (): void => {
    measureFrame = 0;
    if (pendingRootW !== undefined) {
        if (pendingRootW > 0) rootWidth.value = pendingRootW;
        pendingRootW = undefined;
    } else if (root.value !== null && root.value.clientWidth > 0) {
        rootWidth.value = root.value.clientWidth;
    }
    if (pendingTabsW !== undefined) {
        if (pendingTabsW > 0) tabsWidth.value = pendingTabsW;
        pendingTabsW = undefined;
    } else if (tabs.value !== null && tabs.value.offsetWidth > 0) {
        tabsWidth.value = tabs.value.offsetWidth;
    }
    if (pendingActionsW !== undefined) {
        actionsWidth.value = pendingActionsW;
        pendingActionsW = undefined;
    } else if (actionsEl.value !== null) {
        actionsWidth.value = actionsEl.value.offsetWidth;
    } else {
        actionsWidth.value = 0;
    }
};
const scheduleMeasure = (entries?: ReadonlyArray<ResizeObserverEntry>): void => {
    if (entries !== undefined) {
        for (const entry of entries) {
            if (entry.target === root.value) pendingRootW = Math.round(entry.contentRect.width);
            else if (entry.target === tabs.value) pendingTabsW = Math.round(entry.borderBoxSize?.[0]?.inlineSize ?? entry.contentRect.width);
            else if (entry.target === actionsEl.value) pendingActionsW = Math.round(entry.borderBoxSize?.[0]?.inlineSize ?? entry.contentRect.width);
        }
    }
    if (typeof requestAnimationFrame !== "function") {
        applyMeasured();
        return;
    }
    if (!measureFrame) measureFrame = requestAnimationFrame(applyMeasured);
};
onMounted(() => {
    if (!canvasReady.value) {
        canvasReadyFrame = requestAnimationFrame(() => {
            canvasReadyFrame = 0;
            canvasReady.value = true;
        });
    }
    if (typeof ResizeObserver === "undefined") {
        applyMeasured();
        return;
    }
    observer = new ResizeObserver((entries) => scheduleMeasure(entries));
    if (root.value !== null) observer.observe(root.value);
    if (tabs.value !== null) observer.observe(tabs.value);
    if (actionsEl.value !== null) observer.observe(actionsEl.value);
});
watch(tabs, (element, before) => {
    if (before != null) observer?.unobserve(before);
    if (element !== null) observer?.observe(element);
    if (element !== null && observer === null) applyMeasured();
}, {flush: "post"});
watch(actionsEl, (element, before) => {
    if (before != null) observer?.unobserve(before);
    if (element !== null) observer?.observe(element);
    applyMeasured();
}, {flush: "post"});
onBeforeUnmount(() => {
    observer?.disconnect();
    if (measureFrame) cancelAnimationFrame(measureFrame);
    if (canvasReadyFrame) cancelAnimationFrame(canvasReadyFrame);
    if (enterFrame !== null) cancelAnimationFrame(enterFrame);
    for (const timer of leaveTimers.values()) clearTimeout(timer);
    leaveTimers.clear();
});
const lead = computed(() => (stacked.value ? 12 : tabsWidth.value + 28));
const endPad = computed(() => (stageActions.actions.value.length === 0 ? 12 : Math.max(12, actionsWidth.value + 20)));
const vars = computed(() => (hosted.value ? {"--hub-start-pad": `${lead.value}px`, "--hub-end-pad": `${endPad.value}px`} : {}));
</script>

<template>
    <div ref="root" class="chp" :class="{'is-hosted': hosted, 'is-stacked': hosted && stacked}" :style="vars" :data-causal-hub="hosted ? tab : undefined">
        <div v-if="hosted" class="chp-bar">
            <div ref="tabs" class="chp-tabs">
                <div
                    role="tablist"
                    class="chp-tablist select-none"
                    :aria-label="text('hub.label')"
                    data-causal-hub-tabs
                    @keydown="onTabsKeydown"
                >
                    <button
                        v-for="value in PRIMARY_TABS"
                        :key="value"
                        type="button"
                        role="tab"
                        class="chp-tab nb-ui-focus-ring-inset"
                        :class="{'nb-ui-plate is-selected': tab === value}"
                        :aria-selected="tab === value"
                        :tabindex="tab === value ? 0 : -1"
                        :data-value="value"
                        :data-causal-hub-tab="value"
                        :title="text(`hub.tabs.${value}`)"
                        @click="go(value)"
                    >
                        <span v-if="value === 'net'" class="i-lucide-git-fork chp-tab-ico" aria-hidden="true" />
                        <span class="nb-ui-bold-stable" :data-label="text(`hub.tabs.${value}`)">
                            <span>{{ text(`hub.tabs.${value}`) }}</span>
                        </span>
                    </button>
                    <span class="chp-tabs-sep" aria-hidden="true" />
                    <button
                        type="button"
                        role="tab"
                        class="chp-tab chp-tab--decisions nb-ui-focus-ring-inset"
                        :class="{'nb-ui-plate is-selected': tab === 'decisions'}"
                        :aria-selected="tab === 'decisions'"
                        :tabindex="tab === 'decisions' ? 0 : -1"
                        :aria-label="decisionsAriaLabel"
                        :title="decisionsAriaLabel"
                        data-value="decisions"
                        data-causal-hub-tab="decisions"
                        @click="go('decisions')"
                    >
                        <span class="i-lucide-circle-help chp-tab-ico" aria-hidden="true" />
                        <span class="nb-ui-bold-stable" :data-label="text('hub.tabs.decisions')">
                            <span>{{ text("hub.tabs.decisions") }}</span>
                        </span>
                        <span v-if="decisionsPending > 0" class="chp-dec-badge" data-causal-decisions-badge aria-hidden="true">
                            <span v-if="decisionsOverdue > 0" class="chp-dec-dot" data-causal-decisions-overdue />
                            <span>{{ decisionsPending > 99 ? "99+" : decisionsPending }}</span>
                        </span>
                    </button>
                </div>
            </div>
        </div>
        <div v-if="hosted && stageActions.actions.value.length > 0" ref="actionsEl" class="chp-actions">
            <SceneActionStrip :actions="stageActions.actions.value" :compact="stacked" divider @run="stageActions.run" />
        </div>
        <div class="chp-panes">
            <section
                v-show="tab === 'net' || !parked.has('net')"
                :ref="(el) => setPaneRef('net', el)"
                class="chp-pane"
                :class="{'is-on': tab === 'net' && shown === 'net', 'is-parked': tab !== 'net' && parked.has('net')}"
                :inert="tab !== 'net'"
                :aria-label="hosted ? text('hub.tabs.net') : undefined"
                data-causal-hub-pane="net"
                @transitionend="onPaneTransitionEnd('net', $event)"
            >
                <CausalNetPage v-if="canvasReady" :reads="props.reads" :client="props.client" :beats-store="props.beatsStore" :state="state" :hub="hosted" :open-arrange="props.openArrange" />
            </section>
            <template v-if="hosted">
                <section
                    v-if="visited.has('ledger')"
                    v-show="tab === 'ledger' || !parked.has('ledger')"
                    :ref="(el) => setPaneRef('ledger', el)"
                    class="chp-pane"
                    :class="{'is-on': tab === 'ledger' && shown === 'ledger', 'is-parked': tab !== 'ledger' && parked.has('ledger')}"
                    :inert="tab !== 'ledger'"
                    :aria-label="text('hub.tabs.ledger')"
                    data-causal-hub-pane="ledger"
                    @transitionend="onPaneTransitionEnd('ledger', $event)"
                >
                    <LedgerPage hub :reads="props.reads" :client="props.client" :state="state.ledger!" :open="props.open" :open-chapter="props.openArrange" />
                </section>
                <section
                    v-if="visited.has('secrets')"
                    v-show="tab === 'secrets' || !parked.has('secrets')"
                    :ref="(el) => setPaneRef('secrets', el)"
                    class="chp-pane"
                    :class="{'is-on': tab === 'secrets' && shown === 'secrets', 'is-parked': tab !== 'secrets' && parked.has('secrets')}"
                    :inert="tab !== 'secrets'"
                    :aria-label="text('hub.tabs.secrets')"
                    data-causal-hub-pane="secrets"
                    @transitionend="onPaneTransitionEnd('secrets', $event)"
                >
                    <SecretsPage hub :reads="props.reads" :client="props.client" :state="state.secrets!" :open="props.open" :new-entry="props.newEntry" :reveal="reveal" />
                </section>
                <section
                    v-if="visited.has('goals')"
                    v-show="tab === 'goals' || !parked.has('goals')"
                    :ref="(el) => setPaneRef('goals', el)"
                    class="chp-pane"
                    :class="{'is-on': tab === 'goals' && shown === 'goals', 'is-parked': tab !== 'goals' && parked.has('goals')}"
                    :inert="tab !== 'goals'"
                    :aria-label="text('hub.tabs.goals')"
                    data-causal-hub-pane="goals"
                    @transitionend="onPaneTransitionEnd('goals', $event)"
                >
                    <GoalsPage hub :reads="props.reads" :client="props.client" :state="state.goals!" :open="props.open" @reveal-secret="revealSecret" />
                </section>
                <section
                    v-if="visited.has('timeline')"
                    v-show="tab === 'timeline' || !parked.has('timeline')"
                    :ref="(el) => setPaneRef('timeline', el)"
                    class="chp-pane"
                    :class="{'is-on': tab === 'timeline' && shown === 'timeline', 'is-parked': tab !== 'timeline' && parked.has('timeline')}"
                    :inert="tab !== 'timeline'"
                    :aria-label="text('hub.tabs.timeline')"
                    data-causal-hub-pane="timeline"
                    @transitionend="onPaneTransitionEnd('timeline', $event)"
                >
                    <TimelinePage :lead="lead" :reads="props.reads" :client="props.client" :beats-store="props.beatsStore" :state="state.timeline!" :jumps="props.timeline.jumps" :active-document="props.timeline.activeDocument" :ask="props.timeline.ask" :calendar="props.timeline.calendar" />
                </section>
                <section
                    v-if="visited.has('decisions')"
                    v-show="tab === 'decisions' || !parked.has('decisions')"
                    :ref="(el) => setPaneRef('decisions', el)"
                    class="chp-pane"
                    :class="{'is-on': tab === 'decisions' && shown === 'decisions', 'is-parked': tab !== 'decisions' && parked.has('decisions')}"
                    :inert="tab !== 'decisions'"
                    :aria-label="text('hub.tabs.decisions')"
                    data-causal-hub-pane="decisions"
                    @transitionend="onPaneTransitionEnd('decisions', $event)"
                >
                    <DecisionsPage hub :reads="props.reads" :client="props.client" :state="state.decisions!" :open="props.open" />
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
    background: var(--bg-panel);
}
/* 页签与场景动作和各块自己的岛头同一条 46px：左右两端浮在上面、中间透传，各块的岛头按 `--hub-start-pad` 与 `--hub-end-pad` 让开 */
.chp-bar {
    position: absolute;
    z-index: 8;
    top: 0;
    right: 0;
    left: 0;
    display: flex;
    height: 46px;
    align-items: center;
    padding: 0 12px;
    pointer-events: none;
}
.chp-tabs,
.chp-actions {
    pointer-events: auto;
}
.chp-actions {
    position: absolute;
    z-index: 9;
    top: 0;
    right: 12px;
    display: inline-flex;
    height: 46px;
    flex: none;
    align-items: center;
}
.chp-tablist {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    min-width: 0;
}
.chp-tab {
    position: relative;
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    gap: 5px;
    height: 27px;
    padding: 0 9px;
    border-width: var(--border-w);
    border-style: solid;
    border-radius: var(--radius-button-md);
    color: var(--text-secondary);
    font-family: var(--font-ui);
    font-size: 12.5px;
    font-weight: var(--weight-medium);
    line-height: 1;
    white-space: nowrap;
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}
.chp-tab:not(.is-selected) {
    border-color: transparent;
    background: transparent;
}
.chp-tab:not(.is-selected):hover {
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
    color: var(--text-main);
}
.chp-tab.is-selected {
    color: var(--text-main);
    font-weight: var(--weight-strong);
}
.chp-tab-ico {
    width: 14px;
    height: 14px;
    flex: none;
    color: var(--text-muted);
    transition: color var(--motion-fast) var(--ease-layout);
}
.chp-tab:hover .chp-tab-ico {
    color: var(--text-secondary);
}
.chp-tab.is-selected .chp-tab-ico {
    color: var(--accent-main);
}
.chp-tabs-sep {
    flex: none;
    width: var(--border-w);
    height: 13px;
    margin-inline: 4px;
    background: var(--border-strong);
    opacity: 0.55;
}
.chp-dec-badge {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 4px;
    height: 16px;
    padding: 0 5px;
    border-radius: var(--radius-pill);
    background: var(--status-warning-bg);
    color: var(--status-warning);
    font-size: 11px;
    font-weight: var(--weight-strong);
    font-variant-numeric: tabular-nums;
    line-height: 1;
}
.chp-dec-dot {
    width: 5px;
    height: 5px;
    flex: none;
    border-radius: var(--radius-pill);
    background: var(--status-warning);
}
.chp:not(.is-stacked) .chp-tabs [data-value="net"] {
    margin-right: 4px;
}
.chp.is-stacked .chp-bar {
    position: relative;
    flex: none;
    height: 44px;
    padding: 4px 12px 0;
    pointer-events: auto;
}
.chp.is-stacked .chp-actions {
    top: 44px;
}
.chp.is-stacked .chp-tabs {
    min-width: 0;
    flex: 1 1 auto;
    overflow-x: auto;
    scrollbar-width: none;
}
.chp.is-stacked .chp-tabs::-webkit-scrollbar {
    display: none;
}
.chp.is-stacked .chp-tab {
    padding: 0 8px;
}
@media (prefers-reduced-motion: reduce) {
    .chp-tab,
    .chp-tab-ico {
        transition: none;
    }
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
.chp-pane.is-parked {
    display: none;
}
</style>
