<script setup lang="ts">
/**
 * 一轮里的一块，按种类分派：思维链交给 `AgentChainBlock`，其余（回复气泡、人机交互控件、信息条目、分隔线、steer、
 * 错误）在这里画。
 */
import type {Component} from "vue";
import {CollapsibleCard, Spinner} from "@notnotype/nb-ui/components";
import type {Text} from "@notnotype/nb-ui/text";
import type {AgentConversationContext, AgentConversationServices} from "../../types";
import {rendererLabel, type AgentViewRegistry, type ToolRendererEntry} from "../../registry";
import type {ToolStep, TurnBlock, TurnStatus} from "../../conversation-turns";
import {formatSummaryAddresses, humanizeToolAction} from "../../tool-humanize";
import {toolCallPhase} from "../../tool-status";
import AgentMarkdown from "../parts/AgentMarkdown.vue";
import RenderGuard from "../parts/RenderGuard.vue";
import AgentToolDetail from "../tools/AgentToolDetail.vue";
import AgentChainBlock from "./AgentChainBlock.vue";
import AgentCompactionDetail from "./AgentCompactionDetail.vue";
import AgentDeliveryNotice from "./AgentDeliveryNotice.vue";
import AgentMessageAnnotations from "./AgentMessageAnnotations.vue";
import AgentModelSwitchTrace from "./AgentModelSwitchTrace.vue";
import AgentUserContent from "./AgentUserContent.vue";
import {useAgentRenderers, useAgentText} from "../host";
import {useOpenSet} from "../use-open-set";
import type {ViewAction} from "../view-action";

const props = defineProps<{
    block: TurnBlock;
    ctx: AgentConversationContext;
    services: AgentConversationServices;
    registry: AgentViewRegistry;
    turnStatus: TurnStatus;
    last: boolean;
    /** 运行中逐步展开（processDisclosure 为 live 且这一轮在运行）；交给思维链作为默认展开。 */
    live?: boolean;
}>();

const emit = defineEmits<{
    (e: "action", action: ViewAction): void;
}>();

const {t, text, locale} = useAgentText();
const renderers = useAgentRenderers();
/** 通用控件卡片、信息条目与分隔线的展开状态。 */
const openSet = useOpenSet();

/** 分隔线的正文只是把标签重说一遍时不值得点开。 */
function dividerHasBody(message: {label: Text; text: string; compaction?: unknown}): boolean {
    // 有压缩详情就能点开：整理工具结果的压缩没有摘要，详情是它唯一的内容。
    if (message.compaction !== undefined) return true;
    const body = message.text.trim();
    return body !== "" && body !== text(message.label).trim();
}

/** 步骤只带调用本身，渲染器按工具 id 与工具名向注册表查（插件登记的卡片只认工具 id）。 */
function rendererOf(step: ToolStep): ToolRendererEntry {
    return props.registry.resolveTool(step.call.name, step.call.toolId);
}

/** 节点组的组件：由组内第一条调用的渲染器声明 `groupNode`。 */
function groupNodeOf(steps: readonly ToolStep[]): Component | undefined {
    const first = steps[0];
    return first === undefined ? undefined : rendererOf(first).groupNode;
}

/** 节点的组件：渲染器自带的，或它指名的宿主注入组件（后台命令）；都没有时画通用卡片。 */
function nodeOf(step: ToolStep): Component | undefined {
    const renderer = rendererOf(step);
    if (renderer.node !== undefined) return renderer.node;
    return renderer.hostNode === undefined ? undefined : renderers.value[renderer.hostNode];
}

function cardStatus(step: ToolStep): "running" | "waiting" | "success" | "error" {
    const phase = toolCallPhase(step.call.status);
    if (phase === "running") return props.turnStatus === "waiting" ? "waiting" : "running";
    return phase === "error" ? "error" : "success";
}

function nodeTitle(step: ToolStep): string {
    const renderer = rendererOf(step);
    return renderer.id === "generic"
        ? humanizeToolAction(step.call.toolId, step.call.name, locale.value)
        : text(rendererLabel(renderer, step.call));
}

/** 通用控件卡片的副标题：Workflow 运行中时显示它正在做的事；剥离内部 URI 前缀。 */
function nodeSubtitle(step: ToolStep): string {
    const current = props.ctx.workflows[step.id]?.currentAction;
    if (current) return formatSummaryAddresses(current);
    const renderer = rendererOf(step);
    const raw = renderer.summary(step.call);
    if (renderer.id === "generic" && raw === step.call.name) return "";
    return formatSummaryAddresses(raw);
}

function nodeRawSubtitle(step: ToolStep): string | undefined {
    const current = props.ctx.workflows[step.id]?.currentAction;
    if (current) {
        return formatSummaryAddresses(current) !== current ? current : undefined;
    }
    const renderer = rendererOf(step);
    const raw = renderer.summary(step.call);
    if (renderer.id === "generic" && raw === step.call.name) return undefined;
    return formatSummaryAddresses(raw) !== raw ? raw : undefined;
}

/** 人机交互类节点（提问、切换模式）的副标题是自然语言句子，用正常界面字体，不用等宽字体。 */
function isProseNode(step: ToolStep): boolean {
    return rendererOf(step).category === "interact";
}
</script>

<template>
    <AgentChainBlock
        v-if="props.block.kind === 'chain'"
        :chain="props.block"
        :ctx="props.ctx"
        :services="props.services"
        :registry="props.registry"
        :turn-status="props.turnStatus"
        :last="props.last"
        :live="props.live"
        @action="emit('action', $event)"
    />

    <!-- Agent 说出的 content：浅暖纸气泡，附注在同一个气泡里；错误、轻痕、审批卡各有自己的形态，不进气泡 -->
    <div
        v-else-if="props.block.kind === 'content'"
        class="acv-block acv-reply"
        :data-final-reply="props.block.final || undefined"
        :data-intermediate="!props.block.final || undefined"
    >
        <AgentMarkdown :text="props.block.message.text" :resolve-asset="props.services.resolveMarkdownAsset" :streaming="props.block.message.status === 'streaming'" @action="emit('action', $event)" />
        <AgentMessageAnnotations :message="props.block.message" :ctx="props.ctx" :services="props.services" :registry="props.registry" @action="emit('action', $event)" />
    </div>

    <!-- 没有文字的助手消息上的附注：单独一块 -->
    <div v-else-if="props.block.kind === 'annotations'" class="acv-block" data-annotations>
        <AgentMessageAnnotations :message="props.block.message" :ctx="props.ctx" :services="props.services" :registry="props.registry" @action="emit('action', $event)" />
    </div>

    <!-- 同组批活（如 bot 聊天里派出去的活一批合成一条可展开进展） -->
    <div v-else-if="props.block.kind === 'nodeGroup'" class="acv-block" data-node-group :data-node-group-key="props.block.group">
        <RenderGuard v-if="groupNodeOf(props.block.steps)" :source="`工具组 ${props.block.group} 的节点组件`">
            <component
                :is="groupNodeOf(props.block.steps)"
                :calls="props.block.steps.map((step) => step.call)"
                :ctx="props.ctx"
                :services="props.services"
                :locale="locale"
                @action="emit('action', $event)"
            />
        </RenderGuard>
        <template v-else>
            <CollapsibleCard
                v-for="step in props.block.steps"
                :key="step.id"
                :class="{'acv-node-card--prose': isProseNode(step)}"
                :running-label="t('turn.running')"
                :icon="rendererOf(step).icon"
                :title="nodeTitle(step)"
                :subtitle="nodeSubtitle(step)"
                :subtitle-title="nodeRawSubtitle(step)"
                :status="cardStatus(step)"
                :expanded="openSet.isOpen(step.id)"
                @update:expanded="openSet.set(step.id, $event)"
            >
                <AgentToolDetail :call="step.call" :ctx="props.ctx" :services="props.services" :registry="props.registry" @action="emit('action', $event)" />
            </CollapsibleCard>
        </template>
    </div>

    <!-- 人机交互控件 -->
    <div v-else-if="props.block.kind === 'node'" class="acv-block" data-node>
        <RenderGuard v-if="nodeOf(props.block.step)" :source="`工具 ${props.block.step.call.name} 的节点组件`">
            <component
                :is="nodeOf(props.block.step)"
                :call="props.block.step.call"
                :ctx="props.ctx"
                :services="props.services"
                :locale="locale"
                @action="emit('action', $event)"
            />
        </RenderGuard>
        <CollapsibleCard
            v-else
            :class="{'acv-node-card--prose': isProseNode(props.block.step)}"
            :running-label="t('turn.running')"
            :icon="rendererOf(props.block.step).icon"
            :title="nodeTitle(props.block.step)"
            :subtitle="nodeSubtitle(props.block.step)"
            :subtitle-title="nodeRawSubtitle(props.block.step)"
            :status="cardStatus(props.block.step)"
            :expanded="openSet.isOpen(props.block.id)"
            @update:expanded="openSet.set(props.block.id, $event)"
        >
            <AgentToolDetail :call="props.block.step.call" :ctx="props.ctx" :services="props.services" :registry="props.registry" @action="emit('action', $event)" />
        </CollapsibleCard>
    </div>

    <!-- 信息条目：系统提醒、自定义消息，淡色一行，点开看全文 -->
    <div v-else-if="props.block.kind === 'notice'" class="acv-block" data-notice>
        <button
            type="button"
            class="acv-notice__row"
            :aria-expanded="openSet.isOpen(props.block.id)"
            @click="openSet.set(props.block.id, !openSet.isOpen(props.block.id))"
        >
            <span class="i-lucide-info acv-notice__icon" aria-hidden="true" />
            <span class="acv-notice__label">{{ text(props.block.message.label) }}</span>
            <span v-if="!openSet.isOpen(props.block.id)" class="acv-notice__text">{{ renderers.markdownPreview(props.block.message.text) }}</span>
            <span class="i-lucide-chevron-right acv-notice__chevron" aria-hidden="true" />
        </button>
        <AgentMarkdown v-if="openSet.isOpen(props.block.id)" class="acv-notice__body" :text="props.block.message.text" :resolve-asset="props.services.resolveMarkdownAsset" @action="emit('action', $event)" />
    </div>

    <!-- 分隔线：上下文压缩、分支摘要、重取开场、清空上下文；带摘要正文时标签可点开 -->
    <AgentModelSwitchTrace
        v-else-if="props.block.kind === 'divider' && props.block.message.modelSwitch !== undefined"
        :trace="props.block.message.modelSwitch"
        :enabled="(props.ctx.composer.handoff ?? null) === null && (props.ctx.composer.handoffQueued ?? null) === null && props.ctx.interaction.canChangeRuntime"
        @back="emit('action', {type: 'model.set', modelKey: $event})"
    />

    <div v-else-if="props.block.kind === 'divider'" class="acv-divider-block" data-divider>
        <p class="acv-divider">
            <button
                v-if="dividerHasBody(props.block.message)"
                type="button"
                class="acv-divider__toggle"
                :aria-expanded="openSet.isOpen(props.block.id)"
                @click="openSet.set(props.block.id, !openSet.isOpen(props.block.id))"
            >
                {{ text(props.block.message.label) }}<span class="i-lucide-chevron-right acv-notice__chevron" aria-hidden="true" />
            </button>
            <template v-else>{{ text(props.block.message.label) }}</template>
        </p>
        <AgentCompactionDetail v-if="openSet.isOpen(props.block.id) && props.block.message.compaction !== undefined" :detail="props.block.message.compaction" :currency="props.ctx.usage.currency" />
        <AgentMarkdown v-if="openSet.isOpen(props.block.id) && props.block.message.text.trim() !== ''" class="acv-divider__body" :text="props.block.message.text" :resolve-asset="props.services.resolveMarkdownAsset" @action="emit('action', $event)" />
    </div>

    <div v-else-if="props.block.kind === 'steer'" class="acv-block acv-steer">
        <span class="acv-steer__label">{{ props.block.message.author === undefined ? t("step.steer") : t("step.steerBy", {author: text(props.block.message.author.label)}) }}</span>
        <AgentUserContent
            class="acv-steer__content"
            :message="props.block.message"
            :resolve-attachment-url="props.services.resolveAttachmentUrl"
            @action="emit('action', $event)"
        />
        <Spinner v-if="props.block.message.delivery === 'pending'" class="acv-steer__pending" size="sm" :label="t('user.sending')" />
        <AgentDeliveryNotice
            v-if="props.block.message.delivery === 'unknown'"
            class="acv-steer__notice"
            @resend="emit('action', {type: 'message.resend', messageId: props.block.message.id})"
            @dismiss="emit('action', {type: 'message.dismiss', messageId: props.block.message.id})"
        />
    </div>

    <p v-else class="acv-block acv-bubble" data-error>
        <span class="acv-bubble__dot" aria-hidden="true" />
        <span class="acv-bubble__error-text">{{ text(props.block.message) }}</span>
    </p>
</template>

<style scoped>
/*
 * 各块左缩进 --nb-agent-block-indent，与角色名对齐；值由 AgentConversationTurn 声明（整轮展开时在过程容器里改小），
 * 单独挂载没有它时按 24px。思维链的缩进在 AgentChainBlock。
 */
.acv-block {
    min-width: 0;
    margin-left: var(--nb-agent-block-indent, 24px);
}

/* 提问等自然语言交互节点用正常界面字体，避免中文在等宽字体下字距发散。 */
.acv-node-card--prose :deep(.nb-collapsible-card__subtitle) {
    font-family: var(--font-ui);
    font-size: var(--text-xs);
}

/*
 * 助手的回复气泡：底色比用户气泡浅一档，靠淡描边与一层薄影从纸面浮起。宽度随内容，短句不拉满整行；上限要减掉左缩进：
 * 代码块、表格自己横向滚动，但它们的最小内容宽仍会把气泡撑出列外。
 */
.acv-reply {
    align-self: flex-start;
    box-sizing: border-box;
    max-width: calc(100% - var(--nb-agent-block-indent, 24px));
    padding: 10px 14px;
    border: var(--border-w, 1px) solid color-mix(in srgb, var(--divider) 62%, transparent);
    border-radius: var(--nb-agent-bubble-radius, var(--radius-panel));
    background: color-mix(in srgb, var(--surface-subtle-on-paper, var(--bg-subtle)) 42%, var(--panel-surface));
    box-shadow: 0 1px 3px color-mix(in srgb, var(--shadow-color) 5%, transparent);
    color: var(--text-main);
    font-size: var(--text-md);
    line-height: 1.7;
}

/* 暗色里深浅差压得很近：助手气泡退到只比纸面亮一点，靠描边成形；用户气泡在 AgentConversationTurn 里提一档。 */
:root[data-nb-appearance="dark"] .acv-reply {
    border-color: color-mix(in srgb, var(--text-main) 9%, transparent);
    background: color-mix(in srgb, var(--text-main) 2.5%, var(--panel-surface));
}

/* Markdown 引擎第一次用时才加载，加载前正文是空的：不先露出一个只有内边距的小空泡。 */
.acv-reply:has(> .agent-markdown > :empty:only-child) {
    visibility: hidden;
}

/* 代码底色按气泡的底淡淡压一层：缺省那档是给白纸正文用的，放进暖底里会成一块重灰。 */
.acv-reply :deep(.nb-markdown :is(pre, :not(pre) > code)) {
    background: color-mix(in srgb, var(--text-main) 5%, transparent);
}

/* 代码块里的 code 不再套行内代码的底与内边距：叠成两层底，首行还会被顶进去一截。 */
.acv-reply :deep(.nb-markdown pre code) {
    padding: 0;
    background: none;
}

/* 运行中的中间 content：比最终回复轻一级，结束后并入思维链。 */
.acv-reply[data-intermediate] {
    border-color: transparent;
    box-shadow: none;
    color: var(--text-secondary);
}

/* 消息流里的克制故障记号：圆点 + 次级色清晰交代，不与底部悬浮故障纸签叠成两块大横幅。 */
.acv-bubble[data-error] {
    display: flex;
    align-items: flex-start;
    gap: 7px;
    margin-top: 0;
    margin-bottom: 0;
    padding: 2px 0;
    border: 0;
    background: transparent;
    color: var(--text-secondary);
    font-size: calc(var(--text-sm) - 1px);
    line-height: 1.55;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
}

.acv-bubble__dot {
    flex-shrink: 0;
    width: 6px;
    height: 6px;
    margin-top: 7px;
    border-radius: 50%;
    background: var(--status-danger);
}

.acv-bubble__error-text {
    min-width: 0;
    flex: 1 1 auto;
}

.acv-notice__row {
    display: flex;
    align-items: center;
    gap: 6px;
    width: 100%;
    min-width: 0;
    min-height: 20px;
    padding: 0 4px;
    margin-left: -4px;
    border-radius: var(--radius-control);
    color: var(--text-muted);
    font-size: var(--text-2xs);
    text-align: left;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.acv-notice__row:hover {
    background: var(--bg-hover);
    color: var(--text-secondary);
}

.acv-notice__chevron {
    flex-shrink: 0;
    width: 12px;
    height: 12px;
    opacity: 0.7;
    transition: transform var(--motion-move) var(--ease-layout);
}

[aria-expanded="true"] > .acv-notice__chevron {
    transform: rotate(90deg);
}

/* 全文与思考同一档：淡色小字，浅底圆角块，不抢正文注意力（无左边框色条）。 */
.acv-notice__body,
.acv-divider__body {
    margin: 4px 0 6px;
    padding: 8px 12px;
    border-radius: var(--radius-control);
    background: var(--bg-subtle);
    --nb-agent-markdown-color: var(--text-muted);
    --nb-agent-markdown-size: var(--text-xs);
}

.acv-divider__toggle {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    padding: 0 4px;
    border-radius: var(--radius-control);
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.acv-divider__toggle:hover {
    background: var(--bg-hover);
    color: var(--text-secondary);
}

.acv-divider__body {
    margin: 4px auto 0;
    max-width: 90%;
}

.acv-notice__icon {
    flex-shrink: 0;
    width: 12px;
    height: 12px;
}

.acv-notice__label {
    /* 标签通常是短词；压缩失败这类整句说明放在标签里，窄宽度下换行而不是把箭头挤出视区。 */
    flex: 0 1 auto;
    min-width: 0;
    overflow-wrap: anywhere;
    text-align: left;
}

.acv-notice__text {
    /* 正文预览先于标签收缩。 */
    flex: 0 100 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 标签、正文与发送中指示排成一行；投递未知的提示占满下一行。浅色圆角块，无左边框色条。 */
.acv-steer {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 4px 6px;
    padding: 6px 10px;
    border: var(--border-w, 1px) solid color-mix(in srgb, var(--accent-main) 18%, var(--divider));
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--accent-main) 5%, transparent);
    font-size: var(--text-sm);
}

.acv-steer__label {
    flex-shrink: 0;
    color: var(--text-muted);
    font-size: var(--text-2xs);
}

.acv-steer__content {
    flex: 1;
}

.acv-steer__pending {
    flex-shrink: 0;
    align-self: center;
}

.acv-steer__notice {
    flex-basis: 100%;
}

.acv-divider {
    display: flex;
    align-items: center;
    gap: 8px;
    color: var(--text-muted);
    font-size: var(--text-2xs);
}

.acv-divider::before,
.acv-divider::after {
    content: "";
    flex: 1;
    border-top: var(--border-w, 1px) solid var(--divider);
}
</style>
