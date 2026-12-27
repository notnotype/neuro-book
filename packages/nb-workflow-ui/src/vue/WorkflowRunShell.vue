<script setup lang="ts">
/**
 * 运行视图（同名 .md）：胶囊一行、图或时间线、检视器，外加三个给宿主放领域内容的插槽。只认协议，不认任何流程；数据与动作全部由宿主给。
 * 宽窄按自己的宽度判断，不看窗口：它常被放进侧栏。
 */
import {computed, onBeforeUnmount, onMounted, ref, useTemplateRef, watch} from "vue";

import {SegmentedControl} from "@notnotype/nb-ui/components";
import type {WorkflowGraphNodeDetail, WorkflowGraphSnapshot} from "@notnotype/nb-workflow/protocol";

import {formatCost, formatTokens} from "../format";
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
    /** 画布上的标题；不给时和胶囊用同一个。 */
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
    /** 紧跟胶囊的一行小东西，例如档位。 */
    "inline-dock"?: () => unknown;
    /** 图下面的产物。 */
    artifact?: () => unknown;
    /** 产物下面的动作；一直留在底边。 */
    actions?: () => unknown;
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
/** 不窄于这个宽度时检视器占一列，之间的盖在画布右边。 */
const COLUMN_FROM = 900;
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
const layoutMode = computed(() => (width.value > 0 && width.value < SHEET_BELOW ? "sheet" : width.value >= COLUMN_FROM ? "column" : "overlay"));

const views = computed(() => [{value: "graph", label: t("view.graph")}, {value: "timeline", label: t("view.timeline")}]);
const cached = computed(() => props.graph.nodes.filter((item) => item.cacheHit === true).length);
const facts = computed(() => [
    t("run.nodes", {count: props.graph.nodes.filter((item) => item.kind !== "terminal").length}),
    ...(cached.value > 0 ? [t("run.cached", {count: cached.value})] : []),
    ...(props.tokens !== null && props.tokens > 0 ? [t("run.tokens", {tokens: formatTokens(props.tokens)})] : []),
    ...(props.costUsd !== null ? [formatCost(props.costUsd)] : []),
]);

function onEscape(event: KeyboardEvent): void {
    if (node.value === null) return;
    event.stopPropagation();
    select(null);
}
</script>

<template>
    <div ref="root" class="run-shell" :data-mode="layoutMode" :data-expanded="expanded ? '' : undefined" data-workflow-shell @keydown.esc="onEscape">
        <div class="run-shell__bar">
            <!-- 返回按钮与胶囊是一组：窄处先压胶囊里的名字，不让按钮单独占一行。 -->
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
                    :expanded="expanded"
                    @select="selectFromChain"
                    @stop="emit('stop')"
                    @toggle="setExpanded(!expanded)"
                />
            </div>
            <slot name="inline-dock" />
            <SegmentedControl v-if="expanded" class="run-shell__views" size="sm" :model-value="view" :options="views" :aria-label="t('view.label')" data-workflow-views @update:model-value="setView" />
        </div>
        <div class="run-shell__stage" :data-inspecting="expanded && node !== null ? '' : undefined">
            <div class="run-shell__main">
                <Transition name="nb-ui-expand">
                    <div v-if="expanded" class="nb-ui-expand">
                        <section class="run-shell__board">
                            <header class="run-shell__head">
                                <h3 class="run-shell__heading">{{ heading ?? title }}</h3>
                                <p class="run-shell__facts"><span v-for="fact in facts" :key="fact">{{ fact }}</span></p>
                            </header>
                            <WorkflowLiveGraph v-if="view === 'graph'" :graph="graph" :selected="selected" :now="now" @select="select" />
                            <WorkflowTimeline v-else :graph="graph" :selected="selected" :now="now" :stage-labels="stageLabels" @select="select" />
                        </section>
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
                />
            </Transition>
        </div>
        <footer v-if="$slots.actions" class="run-shell__actions"><slot name="actions" /></footer>
    </div>
</template>

<style scoped>
.run-shell {
    position: relative;
    display: flex;
    overflow: hidden;
    flex-direction: column;
    gap: var(--space-5);
    box-sizing: border-box;
    min-width: 0;
    max-height: 100%;
    padding: var(--space-5);
    color: var(--text-main);
    font-family: var(--font-ui);
    font-size: var(--text-sm);
}

.run-shell[data-expanded],
.run-shell:has(.run-shell__artifact) {
    height: 100%;
}

.run-shell__bar {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-4);
    min-width: 0;
}

.run-shell__first {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
    max-width: 100%;
}

.run-shell__views {
    margin-inline-start: auto;
}

.run-shell__stage {
    display: grid;
    flex: 1 1 auto;
    grid-template-columns: minmax(0, 1fr) 0;
    min-height: 0;
    transition: grid-template-columns var(--motion-layout) var(--ease-layout), column-gap var(--motion-layout) var(--ease-layout);
}

.run-shell[data-mode="column"] .run-shell__stage[data-inspecting] {
    grid-template-columns: minmax(0, 1fr) 328px;
    column-gap: var(--space-6);
}

.run-shell__main {
    overflow: hidden auto;
    min-width: 0;
    min-height: 0;
}

.run-shell__board {
    overflow: hidden;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-window);
    background: color-mix(in srgb, var(--bg-panel) 62%, var(--bg-main));
}

.run-shell__head {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-1) var(--space-6);
    padding: var(--space-5) var(--space-6);
    border-bottom: 1px solid var(--border-color);
}

.run-shell__heading {
    margin: 0;
    font-family: var(--font-display);
    font-size: var(--text-lg);
    font-weight: var(--weight-strong);
    overflow-wrap: anywhere;
}

.run-shell__facts {
    display: flex;
    flex-wrap: wrap;
    gap: 0 var(--space-5);
    margin: 0;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

.run-shell__artifact {
    margin-top: var(--space-5);
}

.run-shell__artifact:first-child {
    margin-top: 0;
}

.run-shell__actions {
    display: flex;
    flex: none;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: var(--space-4);
}

/* 占一列时宽度先定死，列从 0 展开的途中里面的字不重新折行。 */
.run-shell__inspector {
    align-self: start;
    width: 328px;
    max-height: 100%;
}

.run-shell[data-mode="overlay"] .run-shell__inspector {
    position: absolute;
    z-index: 2;
    top: calc(var(--space-5) * 2 + 34px);
    right: var(--space-6);
    max-height: calc(100% - 34px - var(--space-5) * 3);
}

.run-shell[data-mode="sheet"] .run-shell__inspector {
    position: absolute;
    z-index: 3;
    inset: auto 0 0;
    width: auto;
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
    transform: translateX(16px);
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

    .run-shell-inspector-enter-from,
    .run-shell-inspector-leave-to,
    .run-shell[data-mode="sheet"] :is(.run-shell-inspector-enter-from, .run-shell-inspector-leave-to) {
        opacity: 0;
        transform: none;
    }
}
</style>
