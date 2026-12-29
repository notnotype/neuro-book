<script setup lang="ts">
/** 节点检视器（同名 .md）：一个节点的元信息、用量、输入输出与批处理子项。放在哪由宿主定，`placement` 只换外形与关闭手势。 */
import {computed, onMounted, ref, useTemplateRef, watch} from "vue";

import {Button, IconButton, ViewSwitch} from "@notnotype/nb-ui/components";
import type {WorkflowGraphBatchItem, WorkflowGraphNode, WorkflowGraphNodeDetail} from "@notnotype/nb-workflow/protocol";

import {formatCost, formatDuration, formatTokens} from "../format";
import {useWorkflowText} from "./text";
import {BOLT_PATH, elapsedOf, KIND_TEXT, nodeTone, TONE_TEXT} from "./types";
import type {WorkflowDetailState} from "./types";

const props = withDefaults(defineProps<{
    /** 图上的这个节点：详情还没读到时先显示它。 */
    node: WorkflowGraphNode;
    detail?: WorkflowGraphNodeDetail | null;
    state?: WorkflowDetailState;
    /** `island` 是右侧列/浮岛，`sheet` 是窄处从底边升起的一张。 */
    placement?: "island" | "sheet";
    now?: number;
}>(), {detail: null, state: "ready", placement: "island", now: undefined});
const emit = defineEmits<{(event: "close" | "retry"): void}>();

const {t} = useWorkflowText();
const root = useTemplateRef<HTMLElement>("root");
/** 换了节点但旧详情还在的那一刻不显示旧的。 */
const current = computed(() => (props.detail?.node.nodeId === props.node.nodeId ? props.detail : null));
const tone = computed(() => nodeTone(props.node, props.node.status));
const elapsed = computed(() => elapsedOf(props.node, props.now ?? 0));
const usage = computed(() => current.value?.usage ?? null);
const costText = computed(() => {
    const cost = usage.value?.costUsd;
    if (cost === undefined || cost === null) return null;
    return usage.value!.costComplete ? formatCost(cost) : t("inspector.costPartial", {cost: formatCost(cost)});
});

const previews = computed(() => {
    const detail = current.value;
    if (detail === null) return [];
    return ([
        ["error", "inspector.error", detail.error],
        ["input", "inspector.input", detail.inputPreview],
        ["stream", "inspector.stream", props.node.status === "running" ? detail.streamPreview : undefined],
        ["output", "inspector.output", detail.outputPreview],
    ] as const).filter((entry) => entry[2] !== undefined && entry[2] !== "");
});

/* ---------- 批处理子项 ---------- */

const picked = ref<"all" | "flagged" | null>(null);
const items = computed(() => current.value?.batchItems ?? []);
/** 待核的是作了标记的与失败的：两种都要人去看一眼。 */
const needsLook = (item: WorkflowGraphBatchItem): boolean => item.flagged === true || item.status === "failed";
const flagged = computed(() => items.value.filter(needsLook));
/** 有待核的先只看待核的：几十项里要人处理的往往就一两项。用户点过就听用户的。 */
const filter = computed(() => picked.value ?? (flagged.value.length > 0 ? "flagged" : "all"));
const shownItems = computed(() => (filter.value === "all" ? items.value : flagged.value));
const filters = computed(() => [
    {value: "all", label: t("inspector.all"), count: items.value.length},
    {value: "flagged", label: t("inspector.flagged"), count: flagged.value.length},
]);
watch(() => props.node.nodeId, () => {
    picked.value = null;
});

// 从底边升起时把焦点接过来，Escape 才有人收；右侧列/浮岛不抢焦点，用户可能正用键盘在图上走。
onMounted(() => {
    if (props.placement === "sheet") root.value?.focus({preventScroll: true});
});
</script>

<template>
    <aside
        ref="root"
        class="inspector"
        :class="placement === 'sheet' ? 'nb-surface-glass-elevated' : 'inspector--island'"
        tabindex="-1"
        :aria-label="t('inspector.label')"
        :data-placement="placement"
        :data-tone="tone"
        :data-workflow-inspector="node.nodeId"
        @keydown.esc.stop="emit('close')"
    >
        <span v-if="placement === 'sheet'" class="inspector__grip" aria-hidden="true"></span>
        <header class="inspector__head">
            <div class="inspector__heading">
                <h3 class="inspector__title">{{ node.label }}</h3>
                <p class="inspector__facts">
                    <span class="inspector__chip">{{ node.actorTag ?? t(KIND_TEXT[node.kind]) }}</span>
                    <span v-if="node.actorTag !== undefined">{{ t(KIND_TEXT[node.kind]) }}</span>
                    <span v-if="node.round > 0">{{ t("inspector.round", {round: node.round}) }}</span>
                    <span class="inspector__status">{{ t(TONE_TEXT[tone]) }}</span>
                    <span v-if="node.cacheHit" class="inspector__cache"><svg class="inspector__bolt" viewBox="0 0 16 16" aria-hidden="true"><path :d="BOLT_PATH" /></svg>{{ t("node.cacheHit") }}</span>
                </p>
            </div>
            <IconButton size="xs" icon-class="i-lucide-x" :title="t('inspector.close')" data-workflow-inspector-close @click="emit('close')" />
        </header>

        <div class="inspector__body">
            <dl class="inspector__grid">
                <div v-if="node.resolvedModel !== undefined"><dt>{{ t("inspector.model") }}</dt><dd class="inspector__mono">{{ node.resolvedModel }}</dd></div>
                <div><dt>{{ t("inspector.duration") }}</dt><dd>{{ elapsed === null ? (tone === "waiting" ? t(TONE_TEXT[tone]) : t("inspector.none")) : formatDuration(elapsed) }}</dd></div>
                <div v-if="usage !== null">
                    <dt>{{ t("inspector.usage") }}</dt>
                    <dd>{{ formatTokens(usage.inputTokens) }} / {{ formatTokens(usage.outputTokens) }}<small v-if="usage.cachedTokens > 0">{{ t("inspector.cached", {tokens: formatTokens(usage.cachedTokens)}) }}</small></dd>
                </div>
                <div v-if="costText !== null"><dt>{{ t("inspector.cost") }}</dt><dd>{{ costText }}</dd></div>
            </dl>

            <p v-if="current === null && state === 'loading'" class="inspector__note" role="status">{{ t("inspector.loading") }}</p>
            <div v-else-if="current === null && state === 'failed'" class="inspector__note" role="alert" data-workflow-detail-failed>
                <span>{{ t("inspector.failed") }}</span>
                <Button size="xs" variant="secondary" @click="emit('retry')">{{ t("inspector.retry") }}</Button>
            </div>

            <section v-if="items.length > 0" class="inspector__section" data-workflow-batch>
                <div class="inspector__section-head">
                    <h4>{{ t("inspector.items", {count: items.length}) }}</h4>
                    <ViewSwitch size="xs" :model-value="filter" :options="filters" :aria-label="t('inspector.items', {count: items.length})" data-workflow-batch-filter @update:model-value="(value) => (picked = value as 'all' | 'flagged')" />
                </div>
                <p v-if="shownItems.length === 0" class="inspector__note">{{ t("inspector.noFlagged") }}</p>
                <ul v-else class="inspector__items">
                    <li v-for="item in shownItems" :key="item.key" class="inspector__item" :data-tone="item.status" :data-flagged="needsLook(item) ? '' : undefined" :data-workflow-batch-item="item.key">
                        <span class="inspector__dot" aria-hidden="true"></span>
                        <span class="inspector__item-name" :title="item.label">{{ item.label }}</span>
                        <span class="inspector__item-time">{{ item.status !== "completed" ? t(TONE_TEXT[item.status]) : item.flagged === true ? t("inspector.conflict") : item.durationMs === undefined ? "" : formatDuration(item.durationMs) }}</span>
                        <span v-if="needsLook(item) && (item.error ?? item.ioPreview)" class="inspector__item-note">{{ item.error ?? item.ioPreview }}</span>
                    </li>
                </ul>
            </section>

            <section v-if="current?.findings !== undefined && current.findings.length > 0" class="inspector__section">
                <h4>{{ t("inspector.findings") }}</h4>
                <ul class="inspector__findings">
                    <li v-for="finding in current.findings" :key="finding.findingId" class="inspector__finding" :data-severity="finding.severity">
                        <div class="inspector__finding-head">
                            <span class="inspector__finding-pip" aria-hidden="true"></span>
                            <span class="inspector__severity">{{ t(`severity.${finding.severity}`) }}</span>
                            <span class="inspector__verified">{{ t(finding.verified ? "inspector.verified" : "inspector.unverified") }}</span>
                        </div>
                        <div class="inspector__finding-text">{{ finding.summary }}</div>
                    </li>
                </ul>
            </section>

            <section v-for="[key, label, text] in previews" :key="key" class="inspector__section" :data-workflow-preview="key">
                <h4>{{ t(label) }}</h4>
                <p class="inspector__preview" :data-kind="key">{{ text }}</p>
            </section>
            <slot :node="node" :detail="current" />
        </div>
        <footer v-if="$slots.foot" class="inspector__foot">
            <slot name="foot" :node="node" :detail="current" />
        </footer>
    </aside>
</template>

<style scoped>
.inspector {
    --tone: var(--status-success);
    display: flex;
    overflow: hidden;
    flex-direction: column;
    min-height: 0;
    border-radius: var(--radius-panel);
    outline: none;
    color: var(--text-main);
    font-size: var(--text-xs);
}

.inspector--island {
    border: var(--border-w) solid var(--border-color);
    background: var(--bg-panel);
}

.inspector[data-placement="sheet"] {
    border-radius: var(--radius-window) var(--radius-window) 0 0;
}

.inspector[data-tone="running"],
.inspector__item[data-tone="running"] {
    --tone: var(--status-info);
}

.inspector[data-tone="waiting"] {
    --tone: var(--status-warning);
}

.inspector[data-tone="failed"],
.inspector__item[data-flagged] {
    --tone: var(--status-danger);
}

.inspector:is([data-tone="pending"], [data-tone="skipped"], [data-tone="cancelled"], [data-tone="rolled_back"]) {
    --tone: var(--text-muted);
}

.inspector__grip {
    flex: none;
    align-self: center;
    width: 32px;
    height: 4px;
    margin-top: var(--space-3);
    border-radius: var(--radius-pill);
    background: var(--border-strong);
}

.inspector__head {
    display: flex;
    flex: none;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--space-3);
    padding: 11px 11px 8px 14px;
}

.inspector__heading {
    flex: 1;
    min-width: 0;
}

.inspector__title {
    margin: 0;
    overflow-wrap: anywhere;
    color: var(--text-main);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    line-height: 1.38;
}

.inspector__facts {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-3);
    margin: 3px 0 0;
    color: var(--text-muted);
    font-size: var(--text-2xs);
}

.inspector__chip {
    padding: 1px 6px;
    border-radius: var(--radius-inline);
    background: var(--accent-bg);
    color: var(--accent-text);
    font-weight: var(--weight-medium);
}

.inspector__status {
    color: var(--tone);
    font-weight: var(--weight-strong);
}

.inspector__cache {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    color: var(--status-success);
}

.inspector__dot {
    flex: none;
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
    background: var(--tone);
}

.inspector__bolt {
    width: 11px;
    height: 11px;
    fill: var(--status-success);
}

.inspector__body {
    display: flex;
    overflow: hidden auto;
    flex: 1;
    flex-direction: column;
    gap: 10px;
    min-height: 0;
    padding: 0 11px 12px 14px;
    overscroll-behavior: contain;
}

.inspector__grid {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 6px 8px;
    margin: 0;
    padding: 7px 9px;
    border-radius: var(--radius-control);
    background: var(--bg-sidebar);
}

.inspector__grid dt {
    margin: 0;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    font-weight: var(--weight-normal);
    line-height: 1.3;
}

.inspector__grid dd {
    margin: 1px 0 0;
    overflow-wrap: anywhere;
    color: var(--text-main);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    font-variant-numeric: tabular-nums;
    line-height: 1.35;
}

.inspector__grid small {
    display: block;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    font-weight: var(--weight-normal);
}

.inspector__mono {
    font-family: var(--font-mono);
    font-size: var(--text-2xs);
    line-height: 1.45;
}

/* 分节的细线两头不顶边，和内容同宽。 */
.inspector__section {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding-top: 10px;
    border-block-start: var(--border-w) solid color-mix(in srgb, var(--divider) 72%, transparent);
}

.inspector__section-head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2) var(--space-3);
}

.inspector__section h4 {
    margin: 0;
    color: var(--text-main);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
}

.inspector__preview {
    max-height: 13em;
    margin: 0;
    padding: var(--space-3) 10px;
    overflow: auto;
    border-radius: var(--radius-control);
    background: var(--paper-surface);
    box-shadow: inset 0 0 0 var(--border-w) var(--border-color);
    color: var(--text-secondary);
    font-size: var(--text-xs);
    line-height: 1.58;
    overflow-wrap: anywhere;
    white-space: pre-wrap;
}

.inspector__preview[data-kind="error"] {
    color: var(--status-danger);
    box-shadow: inset 0 0 0 var(--border-w) color-mix(in srgb, var(--status-danger) 26%, var(--border-color));
}

.inspector__note {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3);
    margin: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
}

.inspector__items,
.inspector__findings {
    display: flex;
    flex-direction: column;
    margin: 0;
    padding: 0;
    list-style: none;
}

.inspector__items {
    border-radius: var(--radius-control);
    background: var(--paper-surface);
    box-shadow: inset 0 0 0 var(--border-w) var(--border-color);
    padding: 0 var(--space-3);
}

.inspector__item {
    --tone: var(--status-success);
    display: grid;
    grid-template-columns: auto minmax(0, 1fr) auto;
    align-items: center;
    gap: var(--space-1) var(--space-3);
    padding-block: var(--space-2);
    border-bottom: var(--border-w) solid color-mix(in srgb, var(--border-color) 60%, transparent);
}

.inspector__item:last-child {
    border-bottom: 0;
}

.inspector__item-name {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.inspector__item-time {
    color: var(--text-muted);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
}

.inspector__item[data-flagged] .inspector__item-name {
    font-weight: var(--weight-strong);
}

.inspector__item[data-flagged] .inspector__item-time {
    color: var(--status-danger);
}

.inspector__item-note {
    grid-column: 2 / -1;
    color: var(--status-danger);
    font-size: var(--text-2xs);
    line-height: 1.45;
    overflow-wrap: anywhere;
}

.inspector__findings {
    gap: 6px;
}

.inspector__finding {
    padding: 7px 9px;
    border-radius: var(--radius-control);
    background: var(--paper-surface);
    box-shadow: inset 0 0 0 var(--border-w) var(--border-color);
    line-height: 1.48;
}

.inspector__finding-head {
    display: flex;
    align-items: center;
    gap: 5px;
    margin-bottom: 2px;
}

.inspector__finding-pip {
    flex: none;
    width: 5px;
    height: 5px;
    border-radius: calc(var(--radius-inline) * 0.4);
    transform: rotate(45deg);
    background: var(--status-warning);
}

.inspector__finding[data-severity="blocker"] .inspector__finding-pip {
    background: var(--status-danger);
}

.inspector__severity {
    color: var(--text-main);
    font-size: var(--text-2xs);
    font-weight: var(--weight-strong);
}

.inspector__finding[data-severity="blocker"] .inspector__severity {
    color: var(--status-danger);
}

.inspector__verified {
    margin-inline-start: auto;
    color: var(--text-muted);
    font-size: var(--text-2xs);
}

.inspector__finding-text {
    color: var(--text-secondary);
    font-size: var(--text-xs);
}

.inspector__foot {
    position: relative;
    display: flex;
    flex: none;
    flex-wrap: wrap;
    align-items: center;
    justify-content: flex-end;
    gap: 6px;
    padding: 9px 11px 11px 14px;
}

.inspector__foot::before {
    content: "";
    position: absolute;
    top: 0;
    right: 12px;
    left: 15px;
    height: var(--border-w);
    background: color-mix(in srgb, var(--divider) 72%, transparent);
    pointer-events: none;
}
</style>
