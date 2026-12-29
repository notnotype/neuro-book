<script setup lang="ts">
import {computed} from "vue";
import {Collapsible} from "@notnotype/nb-ui/components";
import type {AgentConversationContext, AgentConversationServices, ToolCallView, ToolResultImageView} from "../../types";
import type {AgentViewRegistry} from "../../registry";
import AgentCodeBlock from "../parts/AgentCodeBlock.vue";
import {formatSummaryAddresses} from "../../tool-humanize";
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
const resultImages = computed<readonly ToolResultImageView[]>(() => props.call.result?.images ?? []);

function imageUrl(locator: string): string | null {
    return props.services.resolveAttachmentUrl?.(locator, "thumbnail") ?? null;
}

function imageLabel(image: ToolResultImageView, index: number): string {
    return image.name || renderer.value.summary(props.call) || t("imagePreview.image", {number: index + 1});
}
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
            :label="formatSummaryAddresses(renderer.summary(props.call))"
            :label-title="renderer.summary(props.call)"
            :lines="diffLines"
        />
        <!-- 没有适配的工具：原样显示参数与结果 -->
        <template v-else>
            <AgentCodeBlock :label="t('toolDetail.args', {name: props.call.name})" :lines="jsonLines(props.call.args)" />
            <AgentCodeBlock
                v-if="props.call.result && (props.call.result.text.trim() !== '' || resultImages.length === 0)"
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
        <div v-if="resultImages.length > 0" class="agent-tool-detail__images" data-tool-images>
            <template v-for="(image, index) in resultImages" :key="image.locator">
                <button
                    v-if="imageUrl(image.locator) !== null"
                    type="button"
                    class="agent-tool-detail__image-button"
                    :title="imageLabel(image, index)"
                    :aria-label="imageLabel(image, index)"
                    data-tool-image
                    @click="emit('action', {type: 'image.preview', image: {locator: image.locator, name: imageLabel(image, index)}})"
                >
                    <img
                        class="agent-tool-detail__image"
                        :src="imageUrl(image.locator)!"
                        :alt="imageLabel(image, index)"
                        width="88"
                        height="88"
                        loading="lazy"
                        decoding="async"
                    >
                </button>
                <span v-else class="agent-tool-detail__image agent-tool-detail__image--missing" :title="imageLabel(image, index)" data-tool-image-missing>
                    <span class="i-lucide-image-off agent-tool-detail__missing-icon" aria-hidden="true" />
                    {{ t("user.attachmentUnavailable") }}
                </span>
            </template>
        </div>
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

.agent-tool-detail__images {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    min-width: 0;
}

.agent-tool-detail__image-button {
    flex-shrink: 0;
    padding: 0;
    border: 0;
    border-radius: var(--radius-control);
    background: none;
    cursor: zoom-in;
    transition: transform var(--motion-fast) var(--ease-layout);
}

.agent-tool-detail__image-button:active {
    transform: scale(0.97);
}

.agent-tool-detail__image-button:focus-visible {
    outline: 2px solid var(--focus-outline);
    outline-offset: 2px;
}

.agent-tool-detail__image {
    flex-shrink: 0;
    width: 88px;
    height: 88px;
    border: var(--border-w, 1px) solid var(--divider);
    border-radius: var(--radius-control);
    background: var(--bg-subtle);
    object-fit: cover;
}

.agent-tool-detail__image--missing {
    display: inline-flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 4px;
    color: var(--text-muted);
    font-size: var(--text-2xs);
}

.agent-tool-detail__missing-icon {
    width: 16px;
    height: 16px;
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
