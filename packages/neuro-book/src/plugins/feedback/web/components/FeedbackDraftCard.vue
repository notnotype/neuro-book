<script setup lang="ts">
/**
 * 对话里 `feedback_draft` 调用的卡片（同名 .md；docs/specs/feedback/messages.md 输出 7、23）：标题、正文前两行、右边随草稿去向变的动作。
 * 草稿编号取自工具结果的 `details.draft`；草稿此刻在哪里查共享的摘要（`../draft-index.ts`），打开窗口交给宿主（`../card-context.ts`）。
 *
 * 高度不随状态变：正文区固定两行；动作位换内容时只淡出淡入，不位移。按钮写动作（查看发送进度、查看已发送）；状态词“正在发送”只做头部的
 * 运行标签与状态图标，免得同一个词既像状态又像可点的按钮。
 */
import type {ToolCallView} from "@notnotype/nb-agent-ui";
import {Badge, Button, CollapsibleCard} from "@notnotype/nb-ui/components";
import type {CollapsibleCardStatus} from "@notnotype/nb-ui/components";
import {computed} from "vue";

import {useOpenFeedbackDraft} from "../card-context";
import {useDraftIndex} from "../draft-index";
import {useFeedbackText} from "../text";

type CardState = "running" | "loading" | "draft" | "pending" | "sent" | "missing" | "error";

const props = defineProps<{
    call: ToolCallView;
    /** 包装组件传来的会话编号；卡片不用它，声明出来是免得它落成根节点上的 attribute。 */
    sessionId?: string | null;
}>();

const text = useFeedbackText();
const index = useDraftIndex();
const open = useOpenFeedbackDraft();

/** 调用参数里的一个字符串字段；流式生成中可能缺或不是字符串。 */
function argText(key: "title" | "body"): string {
    const args = props.call.args;
    if (args === null || typeof args !== "object" || Array.isArray(args)) return "";
    const value = args[key];
    return typeof value === "string" ? value : "";
}

/** 工具成功时结果里的草稿编号（`backend/tools.ts` 的 `details: {draft}`）。 */
const draftId = computed<string | null>(() => {
    const details = props.call.result?.details;
    if (details === undefined || details === null || typeof details !== "object" || Array.isArray(details)) return null;
    return typeof details.draft === "string" ? details.draft : null;
});

const view = computed<{readonly state: CardState; readonly title: string; readonly body: string}>(() => {
    const call = props.call;
    const fallbackTitle = argText("title");
    const fallbackBody = argText("body");
    if (call.status === "streaming" || call.status === "running") {
        return {state: "running", title: fallbackTitle || text("tools.draftCard.running"), body: fallbackBody};
    }
    if (call.status !== "success") {
        return {state: "error", title: fallbackTitle || text("tools.draftCard.untitled"), body: call.error ?? call.result?.text ?? ""};
    }
    const id = draftId.value;
    if (id === null) return {state: "missing", title: fallbackTitle || text("tools.draftCard.untitled"), body: fallbackBody};
    const found = index.stateOf(id);
    switch (found.kind) {
        case "loading": return {state: "loading", title: fallbackTitle || text("tools.draftCard.untitled"), body: fallbackBody};
        case "missing": return {state: "missing", title: fallbackTitle || text("tools.draftCard.untitled"), body: fallbackBody};
        default: return {state: found.kind, title: found.title || fallbackTitle || text("tools.draftCard.untitled"), body: found.excerpt || fallbackBody};
    }
});

const cardStatus = computed<CollapsibleCardStatus>(() => {
    switch (view.value.state) {
        case "running":
        case "pending": return "running";
        case "sent": return "success";
        case "error": return "error";
        default: return "neutral";
    }
});

const runningLabel = computed(() => text(view.value.state === "pending" ? "tools.draftCard.pending" : "tools.draftCard.running"));
</script>

<template>
    <CollapsibleCard
        icon="i-lucide-message-square-text"
        :title="view.title"
        :status="cardStatus"
        :running-label="runningLabel"
        class="fb-draft-card"
        :class="{'is-missing': view.state === 'missing'}"
        data-feedback-card="draft"
        :data-state="view.state"
        :data-draft-id="draftId ?? undefined"
    >
        <template #actions>
            <Transition name="fb-draft-card-action" mode="out-in">
                <div :key="view.state" class="fb-draft-card__actions">
                    <Button v-if="view.state === 'draft'" size="xs" variant="secondary" data-feedback-card-review @click="draftId !== null && open(draftId)">
                        {{ text("tools.draftCard.review") }}
                    </Button>
                    <Button v-else-if="view.state === 'pending'" size="xs" variant="ghost" data-feedback-card-open @click="draftId !== null && open(draftId, 'sent')">
                        {{ text("tools.draftCard.viewPending") }}
                    </Button>
                    <Button v-else-if="view.state === 'sent'" size="xs" variant="ghost" data-feedback-card-open @click="draftId !== null && open(draftId, 'sent')">
                        {{ text("tools.draftCard.viewSent") }}
                    </Button>
                    <Badge v-else-if="view.state === 'missing'" tone="neutral" variant="soft" size="sm">{{ text("tools.draftCard.missing") }}</Badge>
                    <Badge v-else-if="view.state === 'error'" tone="danger" variant="soft" size="sm">{{ text("tools.draftCard.failed") }}</Badge>
                </div>
            </Transition>
        </template>

        <p class="fb-draft-card__excerpt" :class="{'is-error': view.state === 'error'}">{{ view.body }}</p>
    </CollapsibleCard>
</template>

<style scoped>
.fb-draft-card {
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.fb-draft-card.is-missing {
    opacity: 0.72;
}

.fb-draft-card__actions {
    display: inline-flex;
    align-items: center;
    justify-content: flex-end;
    padding-right: var(--space-1);
}

/* 动作位整体替换：旧的淡出、新的淡入，先出后入（mode out-in），不位移。 */
.fb-draft-card-action-enter-active,
.fb-draft-card-action-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.fb-draft-card-action-enter-from,
.fb-draft-card-action-leave-to {
    opacity: 0;
}

/* 正文固定两行高：状态切换时卡片高度不跳。 */
.fb-draft-card__excerpt {
    display: -webkit-box;
    -webkit-line-clamp: 2;
    -webkit-box-orient: vertical;
    overflow: hidden;
    min-height: calc(var(--text-xs) * 1.55 * 2);
    margin: 0;
    font-size: var(--text-xs);
    line-height: 1.55;
    color: var(--text-muted);
    overflow-wrap: anywhere;
    transition: color var(--motion-fast) var(--ease-layout);
}

.fb-draft-card__excerpt.is-error {
    color: var(--status-danger);
}
</style>
