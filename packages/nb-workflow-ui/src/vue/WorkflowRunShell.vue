<script setup lang="ts">
/**
 * 运行视图（同名 .md）：展开态为 40px 单层工作流页头（状态细标、单次完整标题、摘要、无底槽浮纸 ViewSwitch 与轻量动作）加活态拓扑图/耗时时间线与节点检视器；
 * 单步短流程收起态为一行紧凑胶囊。只认协议，不认任何流程；数据与动作全部由宿主给。宽窄按自己的宽度判断，不看窗口。
 */
import {computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch} from "vue";

import {Button, IconButton, ViewSwitch} from "@notnotype/nb-ui/components";
import type {WorkflowGraphNode, WorkflowGraphNodeDetail, WorkflowGraphSnapshot} from "@notnotype/nb-workflow/protocol";

import {formatCost, formatDuration, formatTokens} from "../format";
import {provideWorkflowText} from "./text";
import type {WorkflowDetailState, WorkflowRunTone, WorkflowRunView} from "./types";
import WorkflowLiveGraph from "./WorkflowLiveGraph.vue";
import WorkflowNodeInspector from "./WorkflowNodeInspector.vue";
import WorkflowRunCapsule from "./WorkflowRunCapsule.vue";
import WorkflowTimeline from "./WorkflowTimeline.vue";

const props = withDefaults(defineProps<{
    graph: WorkflowGraphSnapshot;
    title: string;
    tone: WorkflowRunTone;
    statusText?: string;
    /** 画布页头上的标题；不给时和胶囊用同一个。 */
    heading?: string;
    durationMs?: number | null;
    now?: number;
    tokens?: number | null;
    costUsd?: number | null;
    selected?: string | null;
    view?: WorkflowRunView;
    /** 展开还是只留胶囊；不给时单步的流程收起、其余展开，指定了节点就展开，之后跟着用户点的走。 */
    expanded?: boolean;
    detail?: WorkflowGraphNodeDetail | null;
    detailState?: WorkflowDetailState;
    stoppable?: boolean;
    stopping?: boolean;
    stopLabel?: string;
    stageLabels?: Readonly<Record<string, string>>;
    /** 没有注入翻译端口时用的语言。 */
    locale?: string;
}>(), {statusText: undefined, heading: undefined, durationMs: null, now: undefined, tokens: null, costUsd: null, selected: undefined, view: undefined, expanded: undefined, detail: null, detailState: "ready", stoppable: false, stopping: false, stopLabel: undefined, stageLabels: undefined, locale: undefined});
const emit = defineEmits<{
    (event: "update:selected", nodeId: string | null): void;
    (event: "update:view", view: WorkflowRunView): void;
    (event: "update:expanded", expanded: boolean): void;
    (event: "stop" | "retry-detail"): void;
}>();
defineSlots<{
    /** 顶栏最前面，例如返回按钮。 */
    lead?: () => unknown;
    /** 顶栏动作区，放宿主自己的轻量控件或按钮。 */
    "inline-dock"?: () => unknown;
    /** 图下面的产物。 */
    artifact?: () => unknown;
    /** 产物下面的动作；一直留在底边。 */
    actions?: () => unknown;
    /** 节点检视器底边固定动作区。 */
    "inspector-actions"?: (props: {node: WorkflowGraphNode; detail: WorkflowGraphNodeDetail | null}) => unknown;
}>();

const {t} = provideWorkflowText(() => props.locale);

/* ---------- 受控与自持：宿主给了就用宿主的 ---------- */

const ownSelected = ref<string | null>(null);
const ownView = ref<WorkflowRunView>("graph");
const ownExpanded = ref<boolean | null>(null);
const selected = computed(() => (props.selected === undefined ? ownSelected.value : props.selected));
const view = computed(() => props.view ?? ownView.value);
/** 没有循环、分支、批处理与人工门的短流程，一行就说完了；出错的除外，要看得到坏在哪一步。 */
const singleStep = computed(() => props.tone !== "failed" && props.graph.nodes.length <= 6 && (props.graph.loopStates?.length ?? 0) === 0 && props.graph.nodes.every((node) => node.kind !== "human_gate" && node.kind !== "batch") && props.graph.edges.every((edge) => edge.kind === "normal"));
const expanded = computed(() => props.expanded ?? ownExpanded.value ?? !singleStep.value);
/** 单步短流程或宿主显式受控展开态时提供收起按钮；常规多步运行页常驻展开，不因选中节点多出收起箭头。 */
const collapsible = computed(() => singleStep.value || props.expanded !== undefined);
// 宿主指定了节点（从卡片或胶囊的进度链点进来）：展开才看得到它。记成展开过，关掉检视器时图不跟着收起。
watch(() => props.selected ?? null, (id) => {
    if (id !== null) ownExpanded.value = true;
}, {immediate: true});

function select(id: string | null): void {
    ownSelected.value = id;
    emit("update:selected", id);
}
function setView(value: unknown): void {
    ownView.value = value as WorkflowRunView;
    emit("update:view", ownView.value);
}
function setExpanded(value: boolean): void {
    ownExpanded.value = value;
    emit("update:expanded", value);
}
/** 从胶囊的进度链选节点：收着时先展开，检视器才有地方。 */
function selectFromChain(id: string): void {
    if (!expanded.value) setExpanded(true);
    select(id);
}

const node = computed(() => props.graph.nodes.find((candidate) => candidate.nodeId === selected.value) ?? null);
// 帧太大时后端会把旧节点折掉：选中的没了就放开，不留一个打不开的选中。
watch(node, (found) => {
    if (found === null && selected.value !== null) select(null);
});

/* ---------- 宽窄 ---------- */

/** 窄于这个宽度时检视器从底边升起。 */
const SHEET_BELOW = 640;
/** 达到这个宽度时右侧检视器取宽档列宽；640–879 之间取紧凑列宽并排，避免盖住拓扑节点。 */
const WIDE_COLUMN_FROM = 880;
const root = useTemplateRef<HTMLElement>("root");
const width = ref(0);
let observer: ResizeObserver | null = null;
onMounted(() => {
    const element = root.value!;
    width.value = element.clientWidth;
    if (typeof ResizeObserver === "undefined") return;
    observer = new ResizeObserver(() => {
        width.value = element.clientWidth;
    });
    observer.observe(element);
});
onBeforeUnmount(() => observer?.disconnect());
const layoutMode = computed(() => (width.value > 0 && width.value < SHEET_BELOW ? "sheet" : width.value >= WIDE_COLUMN_FROM ? "wide" : "column"));

const views = computed(() => [
    {value: "graph", label: t("view.graph"), iconClass: "i-lucide-workflow"},
    {value: "timeline", label: t("view.timeline"), iconClass: "i-lucide-chart-no-axes-gantt"},
]);
const nonTerminalCount = computed(() => props.graph.nodes.filter((item) => item.kind !== "terminal").length);
const cached = computed(() => props.graph.nodes.filter((item) => item.cacheHit === true).length);
const primaryFacts = computed(() => [
    t("run.nodes", {count: nonTerminalCount.value}),
    ...(props.durationMs !== null ? [formatDuration(props.durationMs)] : []),
]);
const cacheFact = computed(() => (cached.value > 0 ? t("run.cached", {count: cached.value}) : null));
const costFact = computed(() => (props.costUsd !== null ? formatCost(props.costUsd) : null));
const tokenFact = computed(() => (props.tokens !== null && props.tokens > 0 ? t("run.tokens", {tokens: formatTokens(props.tokens)}) : null));

function onEscape(event: KeyboardEvent): void {
    if (node.value === null) return;
    event.stopPropagation();
    select(null);
}
</script>

<template>
    <div ref="root" class="run-shell" :data-mode="layoutMode" :data-expanded="expanded ? '' : undefined" data-workflow-shell @keydown.esc="onEscape">
        <header v-if="expanded" class="run-shell__header" :data-tone="tone" data-workflow-header>
            <div class="run-shell__head-left">
                <slot name="lead" />
                <span class="run-shell__status-tag" :data-tone="tone" role="status">
                    <span class="run-shell__pip" :class="{'run-shell__pip--live': tone === 'waiting' || tone === 'running'}" aria-hidden="true"></span>
                    <span>{{ statusText ?? t(`run.${tone}`) }}</span>
                </span>
                <h2 class="run-shell__title" :title="heading ?? title">{{ heading ?? title }}</h2>
                <template v-if="primaryFacts.length > 0 || cacheFact !== null || costFact !== null || tokenFact !== null">
                    <span class="run-shell__sep" aria-hidden="true"></span>
                    <p class="run-shell__facts">
                        <template v-for="(fact, idx) in primaryFacts" :key="`p:${fact}`">
                            <span v-if="idx > 0" class="run-shell__dot-sep" aria-hidden="true">·</span>
                            <span>{{ fact }}</span>
                        </template>
                        <span v-if="cacheFact !== null" class="run-shell__facts-cache">
                            <span class="run-shell__dot-sep" aria-hidden="true">·</span>
                            <span>{{ cacheFact }}</span>
                        </span>
                        <span v-if="costFact !== null" class="run-shell__facts-cost">
                            <span class="run-shell__dot-sep" aria-hidden="true">·</span>
                            <span>{{ costFact }}</span>
                        </span>
                        <span v-if="tokenFact !== null" class="run-shell__facts-tokens">
                            <span class="run-shell__dot-sep" aria-hidden="true">·</span>
                            <span>{{ tokenFact }}</span>
                        </span>
                    </p>
                </template>
            </div>

            <div class="run-shell__head-right">
                <ViewSwitch
                    class="run-shell__views"
                    size="xs"
                    :model-value="view"
                    :options="views"
                    :aria-label="t('view.label')"
                    data-workflow-views
                    @update:model-value="setView"
                />
                <template v-if="$slots['inline-dock'] || stoppable || collapsible">
                    <span class="run-shell__sep" aria-hidden="true"></span>
                    <slot name="inline-dock" />
                    <Button v-if="stoppable" size="xs" variant="ghost" :loading="stopping" data-workflow-stop @click="emit('stop')">{{ stopLabel ?? t("run.stop") }}</Button>
                    <IconButton
                        v-if="collapsible"
                        size="xs"
                        icon-class="i-lucide-chevron-up"
                        :title="t('run.collapse')"
                        :aria-expanded="true"
                        data-workflow-toggle
                        @click="setExpanded(false)"
                    />
                </template>
            </div>
        </header>

        <div v-else class="run-shell__bar">
            <div class="run-shell__first">
                <slot name="lead" />
                <WorkflowRunCapsule
                    :title="title"
                    :tone="tone"
                    :status-text="statusText"
                    :graph="graph"
                    :duration-ms="durationMs"
                    :selected="selected"
                    :stoppable="stoppable"
                    :stopping="stopping"
                    :stop-label="stopLabel"
                    :expanded="false"
                    @select="selectFromChain"
                    @stop="emit('stop')"
                    @toggle="setExpanded(true)"
                />
            </div>
            <slot name="inline-dock" />
        </div>

        <div class="run-shell__stage" :data-inspecting="expanded && node !== null ? '' : undefined">
            <div class="run-shell__main" :data-has-artifact="$slots.artifact ? '' : undefined">
                <Transition name="nb-ui-expand">
                    <div v-if="expanded" class="run-shell__canvas-wrap nb-ui-expand">
                        <WorkflowLiveGraph v-if="view === 'graph'" :graph="graph" :selected="selected" :now="now" @select="select" />
                        <WorkflowTimeline v-else :graph="graph" :selected="selected" :now="now" :stage-labels="stageLabels" @select="select" />
                    </div>
                </Transition>
                <div v-if="$slots.artifact" class="run-shell__artifact"><slot name="artifact" /></div>
            </div>
            <Transition name="run-shell-scrim">
                <div v-if="expanded && node !== null && layoutMode === 'sheet'" class="run-shell__scrim" data-workflow-scrim @click="select(null)"></div>
            </Transition>
            <Transition name="run-shell-inspector">
                <WorkflowNodeInspector
                    v-if="expanded && node !== null"
                    :key="layoutMode === 'sheet' ? 'sheet' : 'island'"
                    class="run-shell__inspector"
                    :node="node"
                    :detail="detail"
                    :state="detailState"
                    :placement="layoutMode === 'sheet' ? 'sheet' : 'island'"
                    :now="now"
                    @close="select(null)"
                    @retry="emit('retry-detail')"
                >
                    <template v-if="$slots['inspector-actions']" #foot="slotProps">
                        <slot name="inspector-actions" v-bind="slotProps" />
                    </template>
                </WorkflowNodeInspector>
            </Transition>
        </div>
        <footer v-if="$slots.actions" class="run-shell__actions"><slot name="actions" /></footer>
    </div>
</template>

<style scoped>
.run-shell {
    container-type: inline-size;
    position: relative;
    display: flex;
    overflow: hidden;
    flex-direction: column;
    gap: var(--space-4);
    box-sizing: border-box;
    min-width: 0;
    max-height: 100%;
    padding: var(--space-4) var(--space-5);
    background: var(--bg-panel);
    color: var(--text-main);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
}

.run-shell[data-expanded] {
    gap: 0;
    height: 100%;
    padding: 0;
}

.run-shell:has(.run-shell__artifact) {
    height: 100%;
}

/* ---------- 40px 单层工作流页头 ---------- */

.run-shell__header {
    position: relative;
    display: flex;
    flex: none;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    min-width: 0;
    height: 40px;
    padding: 0 var(--space-4) 0 var(--space-5);
    background: var(--bg-panel);
}

.run-shell__header::after {
    content: "";
    position: absolute;
    inset-inline: var(--space-5);
    bottom: 0;
    height: var(--border-w);
    background: color-mix(in srgb, var(--divider) 72%, transparent);
    pointer-events: none;
}

.run-shell__head-left {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
    overflow: hidden;
}

.run-shell__status-tag {
    --tag-ink: var(--status-info);
    --tag-bg: color-mix(in srgb, var(--status-info) 12%, transparent);
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 5px;
    height: 21px;
    padding: 0 7px;
    border-radius: var(--radius-tag);
    background: var(--tag-bg);
    color: var(--tag-ink);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    white-space: nowrap;
    user-select: none;
}

.run-shell__status-tag[data-tone="waiting"] {
    --tag-ink: var(--status-warning);
    --tag-bg: color-mix(in srgb, var(--status-warning) 12%, transparent);
}

.run-shell__status-tag[data-tone="completed"] {
    --tag-ink: var(--status-success);
    --tag-bg: color-mix(in srgb, var(--status-success) 12%, transparent);
}

.run-shell__status-tag[data-tone="failed"] {
    --tag-ink: var(--status-danger);
    --tag-bg: color-mix(in srgb, var(--status-danger) 12%, transparent);
}

.run-shell__status-tag[data-tone="stopped"] {
    --tag-ink: var(--text-secondary);
    --tag-bg: color-mix(in srgb, var(--text-main) 7%, transparent);
}

.run-shell__pip {
    flex: none;
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
    background: currentColor;
}

.run-shell__status-tag[data-tone="waiting"] .run-shell__pip {
    border-radius: calc(var(--radius-inline) * 0.5);
    transform: rotate(45deg);
}

@keyframes run-shell-pulse {
    0%, 100% {
        opacity: 1;
    }
    50% {
        opacity: 0.42;
    }
}

.run-shell__pip--live {
    animation: run-shell-pulse calc(var(--motion-enter) * 6) var(--ease-loop) infinite;
}

.run-shell__title {
    flex: 0 0 auto;
    max-width: 55%;
    margin: 0;
    overflow: hidden;
    color: var(--text-main);
    font-family: var(--font-display);
    font-size: var(--text-md);
    font-weight: var(--weight-strong);
    letter-spacing: 0.01em;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.run-shell__sep {
    flex: none;
    width: var(--border-w);
    height: 12px;
    background: var(--border-color);
}

.run-shell__facts {
    display: block;
    flex: 1 1 0;
    min-width: 0;
    margin: 0;
    overflow: hidden;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.run-shell__facts-cache,
.run-shell__facts-cost,
.run-shell__facts-tokens {
    display: inline;
}

.run-shell__dot-sep {
    margin-inline: 4px;
    color: color-mix(in srgb, var(--text-muted) 65%, transparent);
}

.run-shell__head-right {
    display: flex;
    flex: none;
    align-items: center;
    gap: 5px;
}

@container (max-width: 920px) {
    .run-shell__facts-tokens {
        display: none;
    }
}

@container (max-width: 780px) {
    .run-shell__facts-cost {
        display: none;
    }
}

@container (max-width: 720px) {
    .run-shell__facts-cache {
        display: none;
    }
}

@container (max-width: 520px) {
    .run-shell__title {
        flex: 1 1 auto;
        max-width: 100%;
    }

    .run-shell__facts,
    .run-shell__head-left > .run-shell__sep {
        display: none;
    }
}

/* ---------- 收起态单行顶栏 ---------- */

.run-shell__bar {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
    min-width: 0;
}

.run-shell__first {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
    max-width: 100%;
}

/* ---------- 主舞台与右侧检视器 ---------- */

.run-shell__stage {
    --inspector-w: 254px;
    position: relative;
    display: grid;
    flex: 1 1 auto;
    grid-template-columns: minmax(0, 1fr) 0;
    min-height: 0;
    transition: grid-template-columns var(--motion-layout) var(--ease-layout);
}

.run-shell[data-mode="wide"] .run-shell__stage {
    --inspector-w: 288px;
}

@container (max-width: 720px) {
    .run-shell__stage {
        --inspector-w: 232px;
    }
}

.run-shell:is([data-mode="column"], [data-mode="wide"]) .run-shell__stage[data-inspecting] {
    grid-template-columns: minmax(0, 1fr) var(--inspector-w);
}

.run-shell__main {
    display: flex;
    overflow: hidden auto;
    flex-direction: column;
    min-width: 0;
    min-height: 0;
}

.run-shell__canvas-wrap {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    min-height: 0;
}

.run-shell__main[data-has-artifact] .run-shell__canvas-wrap {
    flex: none;
}

.run-shell__artifact {
    position: relative;
    padding: var(--space-4) var(--space-5);
}

.run-shell__artifact::before {
    content: "";
    position: absolute;
    inset-inline: var(--space-5);
    top: 0;
    height: var(--border-w);
    background: color-mix(in srgb, var(--divider) 72%, transparent);
}

.run-shell:not([data-expanded]) .run-shell__artifact {
    padding: 0;
}

.run-shell:not([data-expanded]) .run-shell__artifact::before {
    display: none;
}

.run-shell__actions {
    position: relative;
    display: flex;
    flex: none;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-3);
    padding: var(--space-3) max(var(--space-5), var(--run-shell-corner-reserve, 0px)) var(--space-3) var(--space-5);
}

.run-shell[data-expanded] .run-shell__actions::before {
    content: "";
    position: absolute;
    inset-inline: var(--space-5);
    top: 0;
    height: var(--border-w);
    background: color-mix(in srgb, var(--divider) 72%, transparent);
    pointer-events: none;
}

.run-shell:not([data-expanded]) .run-shell__actions {
    padding: 0 var(--run-shell-corner-reserve, 0px) 0 0;
}

/* 占一列时宽度先定死，列从 0 展开的途中里面的字不重新折行；左缘一条上下留 14px 边距的细竖线分隔，不套双层外框。 */
.run-shell__inspector {
    position: relative;
    width: var(--inspector-w);
    height: 100%;
    max-height: 100%;
}

.run-shell:is([data-mode="column"], [data-mode="wide"]) .run-shell__inspector {
    border-radius: 0;
    border: 0;
    box-shadow: none;
    backdrop-filter: none;
    background-image: none;
    background-color: var(--bg-panel);
}

.run-shell:is([data-mode="column"], [data-mode="wide"]) .run-shell__inspector::before {
    content: "";
    position: absolute;
    top: 14px;
    bottom: 14px;
    left: 0;
    width: var(--border-w);
    background: color-mix(in srgb, var(--divider) 72%, transparent);
    pointer-events: none;
}

.run-shell[data-mode="sheet"] .run-shell__inspector {
    position: absolute;
    z-index: 3;
    inset: auto 0 0;
    width: auto;
    height: auto;
    max-height: 72%;
}

.run-shell__scrim {
    position: absolute;
    z-index: 2;
    inset: 0;
    background: var(--overlay-bg);
}

.run-shell-scrim-enter-active,
.run-shell-scrim-leave-active {
    transition: opacity var(--motion-base) var(--ease-layout);
}

.run-shell-scrim-enter-from,
.run-shell-scrim-leave-to {
    opacity: 0;
}

.run-shell-inspector-enter-active,
.run-shell-inspector-leave-active {
    transition: opacity var(--motion-base) var(--ease-layout), transform var(--motion-enter) var(--ease-layout);
}

.run-shell-inspector-enter-from,
.run-shell-inspector-leave-to {
    opacity: 0;
    transform: translateX(12px);
}

.run-shell[data-mode="sheet"] :is(.run-shell-inspector-enter-from, .run-shell-inspector-leave-to) {
    opacity: 1;
    transform: translateY(100%);
}

@media (prefers-reduced-motion: reduce) {
    .run-shell__stage,
    .run-shell-inspector-enter-active,
    .run-shell-inspector-leave-active {
        transition: opacity var(--motion-base) var(--ease-layout);
    }

    .run-shell__pip--live {
        animation: none;
    }

    .run-shell-inspector-enter-from,
    .run-shell-inspector-leave-to,
    .run-shell[data-mode="sheet"] :is(.run-shell-inspector-enter-from, .run-shell-inspector-leave-to) {
        opacity: 0;
        transform: none;
    }
}
</style>
