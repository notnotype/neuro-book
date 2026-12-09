<script setup lang="ts">
/**
 * 共用评论线程列表与发表区（作品评论、章末评论、段评复用）。
 * - 全部交互控件消费 nb-ui（Textarea / Button / Badge / EmptyState / Separator）。
 * - 游客点击发表或提交回复时触发 `require-login` 弹出登录引导，不清空已输入草稿。
 * - 状态回执位于常驻固定高度行内（role="status"），出现与淡出均不推动周围内容。
 */
import {Badge, Button, EmptyState, Separator, Textarea, Tooltip} from "@notnotype/nb-ui/components";
import {computed, onBeforeUnmount, ref} from "vue";

import type {ReaderRole, SampleCommentThread} from "./model";

const props = withDefaults(
    defineProps<{
        /** 标识评论作用域（如 work / chapter / paragraph），用于稳定的 data-* 选择器。 */
        readonly scope: string;
        readonly threads: readonly SampleCommentThread[];
        readonly commentsEnabled: boolean;
        readonly role: ReaderRole;
        readonly placeholder?: string;
        readonly emptyTitle?: string;
        readonly emptyDescription?: string;
        readonly compact?: boolean;
        /** 段评抽屉将发表区固定在底栏时，由外部渲染输入框。 */
        readonly showComposer?: boolean;
    }>(),
    {
        placeholder: "写下读后想法…",
        emptyTitle: "还没有评论",
        emptyDescription: "写下第一条想法，与其他读者交流。",
        compact: false,
        showComposer: true,
    },
);

const draft = defineModel<string>("draft", {default: ""});

const emit = defineEmits<{
    (event: "submit", body: string): void;
    (event: "reply", payload: {readonly threadId: string; readonly replyToName?: string; readonly body: string}): void;
    (event: "require-login", reason: string): void;
}>();

const replyingThreadId = ref<string | null>(null);
const replyTargetName = ref<string | undefined>(undefined);
const replyDraft = ref("");
const statusText = ref("");
let statusTimer: ReturnType<typeof setTimeout> | null = null;

const canSubmitTop = computed(() => props.role === "guest" || draft.value.trim().length > 0);
const canSubmitReply = computed(() => props.role === "guest" || replyDraft.value.trim().length > 0);

function flashStatus(message: string): void {
    statusText.value = message;
    if (statusTimer !== null) clearTimeout(statusTimer);
    statusTimer = setTimeout(() => {
        statusText.value = "";
        statusTimer = null;
    }, 2400);
}

function handleTopSubmit(): void {
    if (props.role === "guest") {
        emit("require-login", "登录后即可发表评论");
        return;
    }
    const text = draft.value.trim();
    if (text.length === 0) return;
    emit("submit", text);
    draft.value = "";
    flashStatus("评论已发表");
}

function openReplyBox(threadId: string, targetName?: string): void {
    if (replyingThreadId.value === threadId && replyTargetName.value === targetName) {
        replyingThreadId.value = null;
        replyTargetName.value = undefined;
        replyDraft.value = "";
        return;
    }
    replyingThreadId.value = threadId;
    replyTargetName.value = targetName;
    replyDraft.value = "";
}

function cancelReply(): void {
    replyingThreadId.value = null;
    replyTargetName.value = undefined;
    replyDraft.value = "";
}

function handleReplySubmit(threadId: string): void {
    if (props.role === "guest") {
        emit("require-login", "登录后即可回复评论");
        return;
    }
    const text = replyDraft.value.trim();
    if (text.length === 0) return;
    emit("reply", {threadId, replyToName: replyTargetName.value, body: text});
    cancelReply();
    flashStatus("回复已发表");
}

onBeforeUnmount(() => {
    if (statusTimer !== null) clearTimeout(statusTimer);
});
</script>

<template>
    <div
        class="nr-comments"
        :class="{'nr-comments--compact': compact}"
        :data-comments-scope="scope"
    >
        <!-- 顶部发表区 -->
        <div v-if="showComposer" class="nr-comments__composer">
            <div v-if="!commentsEnabled" class="nr-comments__closed" :data-comments-closed="scope">
                <span class="i-lucide-message-square-off nr-comments__closed-icon" aria-hidden="true" />
                <span>作者已关闭本作品评论</span>
            </div>
            <template v-else>
                <Textarea
                    v-model="draft"
                    :rows="compact ? 2 : 3"
                    :maxlength="500"
                    autosize
                    :max-rows="6"
                    :placeholder="placeholder"
                    :aria-label="placeholder"
                    :data-comment-input="scope"
                />
                <div class="nr-comments__composer-bar select-none">
                    <span class="nr-comments__status" role="status" aria-live="polite" :class="{'is-visible': statusText !== ''}">
                        {{ statusText }}
                    </span>
                    <div class="nr-comments__composer-actions">
                        <span class="nr-comments__count tabular-nums">{{ draft.length }} / 500</span>
                        <Tooltip text="请先输入评论内容" :disabled="canSubmitTop">
                            <span class="nr-comments__btn-wrap">
                                <Button
                                    variant="primary"
                                    size="sm"
                                    :disabled="!canSubmitTop"
                                    :data-comment-submit="scope"
                                    @click="handleTopSubmit"
                                >
                                    发表
                                </Button>
                            </span>
                        </Tooltip>
                    </div>
                </div>
            </template>
        </div>

        <!-- 评论列表 -->
        <EmptyState
            v-if="threads.length === 0 && (commentsEnabled || !showComposer)"
            :icon-class="commentsEnabled ? 'i-lucide-message-square' : 'i-lucide-message-square-off'"
            :title="commentsEnabled ? emptyTitle : '作者已关闭评论'"
            :description="commentsEnabled ? emptyDescription : ''"
            :data-comments-empty="scope"
        />

        <ol v-else-if="threads.length > 0" class="nr-comments__list" :data-comment-list="scope">
            <li v-for="(thread, index) in threads" :key="thread.id" class="nr-comments__item" :data-comment-id="thread.id">
                <Separator v-if="index > 0" />
                <article class="nr-thread">
                    <span class="nr-avatar select-none" aria-hidden="true">{{ thread.authorInitial }}</span>
                    <div class="nr-thread__main">
                        <div class="nr-thread__head select-none">
                            <span class="nr-thread__author">{{ thread.authorName }}</span>
                            <Badge v-if="thread.isAuthor" tone="accent" variant="soft" size="sm">作者</Badge>
                            <Badge v-if="thread.pinned" tone="neutral" variant="soft" size="sm">置顶</Badge>
                            <span class="nr-thread__date tabular-nums">{{ thread.createdAt }}</span>
                        </div>
                        <p class="nr-thread__body select-text">{{ thread.body }}</p>
                        <div v-if="commentsEnabled" class="nr-thread__actions select-none">
                            <Button
                                variant="ghost"
                                size="sm"
                                :data-comment-reply-trigger="thread.id"
                                @click="openReplyBox(thread.id)"
                            >
                                回复
                            </Button>
                        </div>

                        <!-- 行内回复框 -->
                        <div v-if="replyingThreadId === thread.id && commentsEnabled" class="nr-reply-box">
                            <Textarea
                                v-model="replyDraft"
                                :rows="2"
                                :maxlength="300"
                                autosize
                                :max-rows="4"
                                :placeholder="replyTargetName ? `回复 ${replyTargetName}…` : `回复 ${thread.authorName}…`"
                                :aria-label="replyTargetName ? `回复 ${replyTargetName}` : `回复 ${thread.authorName}`"
                                :data-reply-input="thread.id"
                            />
                            <div class="nr-reply-box__actions select-none">
                                <Button variant="ghost" size="sm" @click="cancelReply">取消</Button>
                                <Button
                                    variant="primary"
                                    size="sm"
                                    :disabled="!canSubmitReply"
                                    :data-reply-submit="thread.id"
                                    @click="handleReplySubmit(thread.id)"
                                >
                                    发送回复
                                </Button>
                            </div>
                        </div>

                        <!-- 楼中楼回复 -->
                        <ul v-if="thread.replies.length > 0" class="nr-replies">
                            <li v-for="reply in thread.replies" :key="reply.id" class="nr-reply" :data-reply-id="reply.id">
                                <span class="nr-avatar nr-avatar--sm select-none" aria-hidden="true">{{ reply.authorInitial }}</span>
                                <div class="nr-thread__main">
                                    <div class="nr-thread__head select-none">
                                        <span class="nr-thread__author">{{ reply.authorName }}</span>
                                        <Badge v-if="reply.isAuthor" tone="accent" variant="soft" size="sm">作者</Badge>
                                        <span v-if="reply.replyToName" class="nr-reply__to">回复 {{ reply.replyToName }}</span>
                                        <span class="nr-thread__date tabular-nums">{{ reply.createdAt }}</span>
                                    </div>
                                    <p class="nr-thread__body select-text">{{ reply.body }}</p>
                                </div>
                            </li>
                        </ul>
                    </div>
                </article>
            </li>
        </ol>
    </div>
</template>

<style scoped>
.nr-comments {
    display: flex;
    flex-direction: column;
    gap: var(--space-6);
    width: 100%;
    min-width: 0;
}

.nr-comments--compact {
    gap: var(--space-5);
}

.nr-comments__composer {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
}

.nr-comments__composer-bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-4);
    min-height: var(--control-h-sm);
}

.nr-comments__status {
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    color: var(--text-secondary);
    opacity: 0;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.nr-comments__status.is-visible {
    opacity: 1;
}

.nr-comments__composer-actions {
    display: flex;
    align-items: center;
    gap: var(--space-5);
    margin-left: auto;
}

.nr-comments__count {
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    color: var(--text-muted);
    min-width: 56px;
    text-align: right;
}

.nr-comments__btn-wrap {
    display: inline-flex;
}

.nr-comments__closed {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    padding: var(--space-5) var(--space-6);
    border-radius: var(--radius-control);
    background-color: var(--bg-subtle);
    color: var(--text-secondary);
    font-size: var(--text-sm);
    font-weight: var(--weight-normal);
}

.nr-comments__closed-icon {
    flex: none;
    width: 16px;
    height: 16px;
    color: var(--text-muted);
}

.nr-comments__list {
    display: flex;
    flex-direction: column;
    margin: 0;
    padding: 0;
    list-style: none;
}

.nr-comments__item {
    display: flex;
    flex-direction: column;
}

.nr-thread {
    display: grid;
    grid-template-columns: 32px minmax(0, 1fr);
    gap: var(--space-5);
    padding: var(--space-6) 0;
}

.nr-comments--compact .nr-thread {
    grid-template-columns: 28px minmax(0, 1fr);
    gap: var(--space-4);
    padding: var(--space-5) 0;
}

.nr-comments__item:first-child .nr-thread {
    padding-top: var(--space-2);
}

.nr-avatar {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    border-radius: var(--radius-pill);
    background-color: var(--bg-subtle);
    color: var(--text-secondary);
    font-family: var(--font-ui);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
}

.nr-comments--compact .nr-avatar,
.nr-avatar--sm {
    width: 24px;
    height: 24px;
}

.nr-thread__main {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
    min-width: 0;
}

.nr-thread__head {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-4);
    line-height: 20px;
}

.nr-thread__author {
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    color: var(--text-main);
}

.nr-reply__to {
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    color: var(--text-muted);
}

.nr-thread__date {
    margin-left: auto;
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    color: var(--text-muted);
}

.nr-thread__body {
    margin: 0;
    max-width: 34em;
    font-family: var(--font-ui);
    font-size: var(--text-sm);
    font-weight: var(--weight-normal);
    line-height: var(--leading-ui);
    color: var(--text-main);
    overflow-wrap: anywhere;
}

.nr-thread__actions {
    display: flex;
    align-items: center;
    margin-left: calc(var(--space-4) * -1);
}

.nr-reply-box {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
    margin-top: var(--space-2);
}

.nr-reply-box__actions {
    display: flex;
    justify-content: flex-end;
    gap: var(--space-3);
}

.nr-replies {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
    margin: var(--space-3) 0 0;
    padding: var(--space-2) 0 var(--space-2) var(--space-6);
    border-left: var(--border-w) solid var(--divider);
    list-style: none;
}

.nr-reply {
    display: grid;
    grid-template-columns: 24px minmax(0, 1fr);
    gap: var(--space-4);
}
</style>
