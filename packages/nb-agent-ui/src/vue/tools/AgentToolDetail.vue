<script setup lang="ts">
import {computed} from "vue";
import {Collapsible} from "@notnotype/nb-ui/components";
import type {AgentConversationContext, AgentConversationServices, ToolCallView} from "../../types";
import type {AgentViewRegistry} from "../../registry";
import AgentCodeBlock from "../parts/AgentCodeBlock.vue";
import {jsonLines, textLines} from "../../tool-detail-lines";
import RenderGuard from "../parts/RenderGuard.vue";
import {useAgentText} from "../host";
import type {ViewAction} from "../view-action";

const props = defineProps<{
    call: ToolCallView;
    ctx: AgentConversationContext;
    services: AgentConversationServices;
    registry: AgentViewRegistry;
}>();

const emit = defineEmits<{
    (e: "action", action: ViewAction): void;
}>();

const {t, text, locale} = useAgentText();

const renderer = computed(() => props.registry.resolveTool(props.call.name, props.call.toolId));
const adapter = computed(() => renderer.value.detail ?? null);
/**
 * 没有详情组件时画渲染器给的 diff；给不出（null）时与没有适配一样，显示原始数据。参数只给了预览的（`argsPreview`）不画 diff：
 * 截短的内容会被画成改动。
 */
const diffLines = computed(() => (adapter.value === null && props.call.argsPreview !== true ? renderer.value.diff?.(props.call) ?? null : null));
const adapted = computed(() => adapter.value !== null || diffLines.value !== null);
</script>

<template>
    <div class="agent-tool-detail" :data-tool-call-id="props.call.invocation ?? props.call.id">
        <p v-if="props.call.failure !== undefined" class="agent-tool-detail__error" data-tool-failure>{{ text(props.call.failure) }}</p>
        <p v-if="props.call.error" :class="props.call.failure === undefined ? 'agent-tool-detail__error' : 'agent-tool-detail__raw'" data-tool-error>{{ props.call.error }}</p>
        <!-- 出错且没有结果时，适配内容没东西可画，附上原始参数以便看是什么参数导致的 -->
        <AgentCodeBlock
            v-if="adapted && props.call.error && !props.call.result"
            :label="t('toolDetail.args', {name: props.call.name})"
            :lines="jsonLines(props.call.args)"
        />
        <RenderGuard v-else-if="adapter" :source="`工具 ${props.call.name} 的详情组件`">
            <component :is="adapter" :call="props.call" :ctx="props.ctx" :services="props.services" :locale="locale" @action="emit('action', $event)" />
        </RenderGuard>
        <AgentCodeBlock
            v-else-if="diffLines !== null"
            :label="renderer.summary(props.call)"
            :lines="diffLines"
        />
        <!-- 没有适配的工具：原样显示参数与结果 -->
        <template v-else>
            <AgentCodeBlock :label="t('toolDetail.args', {name: props.call.name})" :lines="jsonLines(props.call.args)" />
            <AgentCodeBlock
                v-if="props.call.result"
                :label="t('toolDetail.result')"
                :lines="textLines(props.call.result.text)"
                :truncated="props.call.result.truncated"
            />
            <AgentCodeBlock
                v-if="props.call.result?.details !== undefined"
                :label="t('toolDetail.details')"
                :lines="jsonLines(props.call.result.details)"
            />
            <p v-if="!props.call.result && !props.call.error" class="agent-tool-detail__pending">{{ t("toolDetail.pending") }}</p>
        </template>
        <!--
            怎么放行的排在各分支之后（docs/specs/agent/conversation.md 输出 64）。详情开着时才到的，高度与透明度一起过渡，下面的内容滑开而不是跳一行；
            用 nb-ui 的 Collapsible 当受控的出现与消失（不给触发器），时长取 `--motion-move`，减弱动效时那个令牌为 0。首次挂载不做动画。
            根上的 6px 间距由 `.agent-tool-detail__approved` 的负外边距抵掉，行自己带上边距，免得没有这一行时底下多出一截空白。
        -->
        <Collapsible :open="props.call.approvedBy !== undefined" class="agent-tool-detail__approved">
            <p class="agent-tool-detail__approved-by" data-tool-approved-by>{{ props.call.approvedBy === undefined ? "" : text(props.call.approvedBy) }}</p>
        </Collapsible>
    </div>
</template>

<style scoped>
.agent-tool-detail {
    display: flex;
    flex-direction: column;
    gap: 6px;
    min-width: 0;
    padding: 2px 0 4px;
}

.agent-tool-detail__error {
    color: var(--status-danger);
    font-size: var(--text-xs);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
}

.agent-tool-detail__raw {
    color: var(--text-secondary);
    font-size: var(--text-xs);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
}

.agent-tool-detail__pending {
    color: var(--text-muted);
    font-size: var(--text-2xs);
}

.agent-tool-detail__approved {
    margin-top: -6px;
}

.agent-tool-detail__approved-by {
    margin: 0;
    padding-top: 6px;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    overflow-wrap: anywhere;
}
</style>
