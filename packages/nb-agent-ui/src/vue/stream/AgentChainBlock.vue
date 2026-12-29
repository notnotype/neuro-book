<script setup lang="ts">
/**
 * 一条思维链：一行摘要（`AgentChainSummary`），展开后步骤挂在从图标垂下的竖线上。步骤按种类分给工具组、
 * `AgentToolStepRow`、卡片、`AgentTextStepRow` 与并入的中间 content。链、组、卡片与各步骤行的展开状态都在这里按 id 记，
 * 思维链重新分组（步骤换了位置、换了实例）时不丢。
 */
import {Collapsible, CollapsibleCard, CollapsibleRow} from "@notnotype/nb-ui/components";
import type {AgentConversationContext, AgentConversationServices, ToolCallView} from "../../types";
import {presentationOf, rendererLabel, type AgentViewRegistry, type ToolRendererEntry} from "../../registry";
import {childFiles, notableChildren, type ChainBlock, type ToolStep, type TurnStatus} from "../../conversation-turns";
import {describeChain, describeChildren, formatDuration} from "../../process-summary";
import {formatSummaryAddresses, humanizeToolAction} from "../../tool-humanize";
import {toolCallPhase} from "../../tool-status";
import AgentMarkdown from "../parts/AgentMarkdown.vue";
import AgentToolDetail from "../tools/AgentToolDetail.vue";
import AgentChainSummary from "./AgentChainSummary.vue";
import AgentMessageAnnotations from "./AgentMessageAnnotations.vue";
import AgentTextStepRow from "./AgentTextStepRow.vue";
import AgentToolStepRow from "./AgentToolStepRow.vue";
import {useAgentText} from "../host";
import {useOpenSet} from "../use-open-set";
import type {ViewAction} from "../view-action";

const props = defineProps<{
    chain: ChainBlock;
    ctx: AgentConversationContext;
    services: AgentConversationServices;
    registry: AgentViewRegistry;
    turnStatus: TurnStatus;
    /** 是这一轮的最后一块：运行中时摘要行转圈，即使没有工具在跑（模型在思考或生成）。 */
    last: boolean;
    /** 运行中逐步展开：思维链与工具组默认展开，逐步列出每一步；用户点过的以用户为准。卡片与思考仍折叠。 */
    live: boolean;
}>();

const emit = defineEmits<{
    (e: "action", action: ViewAction): void;
}>();

const {t, text, locale} = useAgentText();
const openSet = useOpenSet();

function rendererOf(step: ToolStep): ToolRendererEntry {
    return props.registry.resolveTool(step.call.name, step.call.toolId);
}

function toolLabel(renderer: ToolRendererEntry, call: ToolCallView): string {
    return renderer.id === "generic"
        ? humanizeToolAction(call.toolId, call.name, locale.value)
        : text(rendererLabel(renderer, call));
}

function toolRawSummary(renderer: ToolRendererEntry, call: ToolCallView): string {
    const raw = renderer.summary(call);
    return renderer.id === "generic" && raw === call.name ? "" : raw;
}

function toolDisplaySummary(renderer: ToolRendererEntry, call: ToolCallView): string {
    return formatSummaryAddresses(toolRawSummary(renderer, call));
}

function toolDetailTitle(renderer: ToolRendererEntry, call: ToolCallView): string | undefined {
    const raw = toolRawSummary(renderer, call);
    const formatted = formatSummaryAddresses(raw);
    return formatted !== raw ? raw : undefined;
}

/** 运行中的思维链摘要行换成正在执行的那一步，让人知道没有卡住。 */
function chainLabel(): string {
    const active = props.chain.active;
    if (active !== null) {
        const renderer = rendererOf(active);
        return `${toolLabel(renderer, active.call)} ${toolDisplaySummary(renderer, active.call)}`.trim();
    }
    return describeChain(props.chain.summary).parts.map(text).join(" · ");
}

/** 思维链摘要悬停提示：保留未剥离前缀的原始地址，方便核对同名文件。 */
function chainRawLabel(): string {
    const active = props.chain.active;
    if (active !== null) {
        const renderer = rendererOf(active);
        return `${toolLabel(renderer, active.call)} ${toolRawSummary(renderer, active.call)}`.trim();
    }
    return chainLabel();
}

function chainAlert(): string {
    const alert = describeChain(props.chain.summary).alert;
    return alert === null ? "" : text(alert);
}

/** 子调用画成思维链里的一行，与别的步骤同一个组件；展开状态按子调用的 id 记。 */
function childStep(parent: ToolStep, child: ToolCallView): ToolStep {
    return {kind: "tool", id: child.id, messageId: parent.messageId, call: child};
}

/**
 * 卡片的副标题（docs/specs/ui/agent-conversation-view.md“有子调用的调用”与下一条）：工具的摘要；运行中、已经开始执行的接上已用时
 * （从开始执行算起，含等审批的时间）；有子调用时接上计数，运行中写已做几次操作与正在调的那一个（最近受理、还没有结果的）。
 * 已用时放在副标题里而不是头部右侧：跑完时它消失，头部右侧的状态图标与箭头不挪位置。
 */
function cardSubtitle(step: ToolStep): string {
    const running = toolCallPhase(step.call.status) === "running";
    const parts = [toolDisplaySummary(rendererOf(step), step.call)];
    const started = step.call.startedAt;
    if (running && started !== undefined) parts.push(formatDuration(Math.max(0, props.ctx.now - started)));
    const children = step.call.children ?? [];
    if (children.length > 0) {
        parts.push(...describeChildren(children.length, childFiles(step.call, props.registry), running).map(text));
        const active = running ? children.findLast((child) => toolCallPhase(child.status) === "running") : undefined;
        if (active !== undefined) {
            const renderer = props.registry.resolveTool(active.name, active.toolId);
            parts.push(`${toolLabel(renderer, active)} ${toolDisplaySummary(renderer, active)}`.trim());
        }
    }
    return parts.filter((part) => part !== "").join(" · ");
}

function cardRawSubtitle(step: ToolStep): string | undefined {
    const raw = toolRawSummary(rendererOf(step), step.call);
    const display = toolDisplaySummary(rendererOf(step), step.call);
    if (raw !== "" && raw !== display) return raw;
    const running = toolCallPhase(step.call.status) === "running";
    const children = step.call.children ?? [];
    if (running && children.length > 0) {
        const active = children.findLast((child) => toolCallPhase(child.status) === "running");
        if (active !== undefined) {
            const renderer = props.registry.resolveTool(active.name, active.toolId);
            const activeRaw = toolRawSummary(renderer, active);
            if (activeRaw !== "" && activeRaw !== formatSummaryAddresses(activeRaw)) return activeRaw;
        }
    }
    return undefined;
}

function cardStatus(step: ToolStep): "running" | "waiting" | "success" | "error" {
    const phase = toolCallPhase(step.call.status);
    if (phase === "running") return props.turnStatus === "waiting" ? "waiting" : "running";
    return phase === "error" ? "error" : "success";
}
</script>

<template>
    <div class="acv-chain">
        <AgentChainSummary
            class="acv-chain__summary"
            :expanded="openSet.isOpen(props.chain.id, props.live)"
            :label="chainLabel()"
            :icon="props.chain.summary.thinking ? 'i-lucide-brain' : 'i-lucide-wrench'"
            :alert="chainAlert()"
            :running="props.chain.active !== null || (props.turnStatus === 'running' && props.last)"
            :title="chainRawLabel()"
            data-chain-summary
            @update:expanded="openSet.set(props.chain.id, $event)"
        />
        <div v-if="openSet.isOpen(props.chain.id, props.live)" class="acv-steps">
            <template v-for="entry in props.chain.entries" :key="entry.id">
                <template v-if="entry.kind === 'toolGroup'">
                    <CollapsibleRow
                        :running-label="t('turn.running')"
                        icon="i-lucide-layers"
                        :label="entry.phrases.map(text).join(t('stream.phraseSeparator'))"
                        :detail="entry.active ? toolDisplaySummary(rendererOf(entry.active), entry.active.call) : ''"
                        :detail-title="entry.active ? toolDetailTitle(rendererOf(entry.active), entry.active.call) : undefined"
                        :status="entry.active ? 'running' : 'done'"
                        :expanded="openSet.isOpen(entry.id, props.live)"
                        @update:expanded="openSet.set(entry.id, $event)"
                    >
                        <template v-for="item in entry.items" :key="item.id">
                            <AgentToolStepRow
                                v-if="item.kind === 'tool'"
                                :step="item"
                                :expanded="openSet.isOpen(item.id)"
                                :ctx="props.ctx"
                                :services="props.services"
                                :registry="props.registry"
                                @update:expanded="openSet.set(item.id, $event)"
                                @action="emit('action', $event)"
                            />
                            <AgentTextStepRow
                                v-else-if="item.kind === 'thinking'"
                                icon="i-lucide-brain"
                                :label="t('step.thinking')"
                                :text="item.text"
                                :services="props.services"
                                :expanded="openSet.isOpen(item.id)"
                                @update:expanded="openSet.set(item.id, $event)"
                                @action="emit('action', $event)"
                            />
                            <hr v-else class="acv-boundary">
                        </template>
                    </CollapsibleRow>
                    <!-- 组收起时，出错的项单独露出 -->
                    <template v-if="!openSet.isOpen(entry.id, props.live)">
                        <AgentToolStepRow
                            v-for="failed in entry.failed"
                            :key="failed.id"
                            class="acv-steps__nested"
                            :step="failed"
                            :expanded="openSet.isOpen(failed.id)"
                            :ctx="props.ctx"
                            :services="props.services"
                            :registry="props.registry"
                            @update:expanded="openSet.set(failed.id, $event)"
                            @action="emit('action', $event)"
                        />
                    </template>
                </template>
                <template v-else-if="entry.kind === 'tool' && presentationOf(rendererOf(entry), entry.call) === 'card'">
                    <CollapsibleCard
                        :running-label="t('turn.running')"
                        :icon="rendererOf(entry).icon"
                        :title="toolLabel(rendererOf(entry), entry.call)"
                        :subtitle="cardSubtitle(entry)"
                        :subtitle-title="cardRawSubtitle(entry)"
                        :status="cardStatus(entry)"
                        :expanded="openSet.isOpen(entry.id)"
                        @update:expanded="openSet.set(entry.id, $event)"
                    >
                        <AgentToolDetail :call="entry.call" :ctx="props.ctx" :services="props.services" :registry="props.registry" @action="emit('action', $event)" />
                        <!-- 展开后列出全部子调用，每个点开是它自己的详情 -->
                        <div v-if="entry.call.children?.length" class="acv-card__children" data-card-children>
                            <AgentToolStepRow
                                v-for="child in entry.call.children"
                                :key="child.id"
                                :step="childStep(entry, child)"
                                :expanded="openSet.isOpen(child.id)"
                                :ctx="props.ctx"
                                :services="props.services"
                                :registry="props.registry"
                                @update:expanded="openSet.set(child.id, $event)"
                                @action="emit('action', $event)"
                            />
                        </div>
                    </CollapsibleCard>
                    <!-- 卡片收起时，改了文件、出错、被拒、结果未知的子调用紧跟在下面露出：与卡片正文同一套高度过渡。卡片的正文要等动画结束才卸载，
                         所以收起的这一小段时间里两边同时在过渡（一边收、一边长），不是外面这些行整块先出现、卡片再慢慢收。 -->
                    <Collapsible :open="!openSet.isOpen(entry.id)">
                        <AgentToolStepRow
                            v-for="child in notableChildren(entry.call, props.registry)"
                            :key="child.id"
                            class="acv-steps__nested"
                            data-card-child
                            :step="childStep(entry, child)"
                            :expanded="openSet.isOpen(child.id)"
                            :ctx="props.ctx"
                            :services="props.services"
                            :registry="props.registry"
                            @update:expanded="openSet.set(child.id, $event)"
                            @action="emit('action', $event)"
                        />
                    </Collapsible>
                </template>
                <AgentToolStepRow
                    v-else-if="entry.kind === 'tool'"
                    :step="entry"
                    :expanded="openSet.isOpen(entry.id)"
                    :ctx="props.ctx"
                    :services="props.services"
                    :registry="props.registry"
                    @update:expanded="openSet.set(entry.id, $event)"
                    @action="emit('action', $event)"
                />
                <div v-else-if="entry.kind === 'text'" class="acv-narration">
                    <AgentMarkdown :text="entry.text" :resolve-asset="props.services.resolveMarkdownAsset" @action="emit('action', $event)" />
                    <AgentMessageAnnotations :message="entry.message" :ctx="props.ctx" :services="props.services" :registry="props.registry" @action="emit('action', $event)" />
                </div>
                <AgentTextStepRow
                    v-else-if="entry.kind === 'thinking'"
                    icon="i-lucide-brain"
                    :label="t('step.thinking')"
                    :text="entry.text"
                    :services="props.services"
                    :expanded="openSet.isOpen(entry.id)"
                    @update:expanded="openSet.set(entry.id, $event)"
                    @action="emit('action', $event)"
                />
                <AgentTextStepRow
                    v-else-if="entry.kind === 'prompt'"
                    icon="i-lucide-scroll-text"
                    :label="text(entry.message.label)"
                    :text="entry.message.text"
                    :services="props.services"
                    :expanded="openSet.isOpen(entry.id)"
                    @update:expanded="openSet.set(entry.id, $event)"
                    @action="emit('action', $event)"
                />
                <hr v-else class="acv-boundary">
            </template>
        </div>
    </div>
</template>

<style scoped>
/* 思维链摘要自带 4px 内边距，所以整块少缩进 4px，箭头落在角色名那条线上。 */
.acv-chain {
    display: flex;
    flex-direction: column;
    min-width: 0;
    margin-left: calc(var(--nb-agent-block-indent, 24px) - 4px);
}

.acv-chain__summary {
    align-self: flex-start;
    max-width: 100%;
    --nb-agent-summary-px: 4px;
}

.acv-steps {
    display: flex;
    flex-direction: column;
    gap: 2px;
    min-width: 0;
    margin: 4px 0 2px 14px;
    padding-left: 6px;
    --nb-collapsible-row-px: 6px;
}

.acv-steps__nested {
    padding-left: 20px;
}

/* 卡片正文里的子调用：与详情隔一道发丝线，行与思维链里的步骤行同一种。 */
.acv-card__children {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin-top: 8px;
    padding-top: 6px;
    border-top: var(--border-w, 1px) solid var(--divider);
    --nb-collapsible-row-px: 6px;
}

/* 同一条思维链里两条 assistant 消息之间的边界。 */
.acv-boundary {
    width: 24px;
    margin: 2px 6px;
    border: 0;
    border-top: var(--border-w, 1px) dashed var(--divider);
}

/* 并入思维链的中间 content 仍是 Agent 在对人说话，用浅底小气泡和正文色，和淡色的工具行拉开层级。 */
.acv-narration {
    margin: 4px 0;
    padding: 6px 10px;
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--text-main) 5%, transparent);
}
</style>
