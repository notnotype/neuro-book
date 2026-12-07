<script setup lang="ts">
import {Badge, Button, EmptyState, Textarea} from "@notnotype/nb-ui/components";
import type {CommentReplyItem, CommentThreadItem} from "@notnotype/nb-site-novels-contract/constants";
import {computed, ref} from "vue";

import {useAppContext} from "../app-context";
import {useNovelsText} from "../text";

const props = withDefaults(
    defineProps<{
        readonly threads: readonly CommentThreadItem[];
        readonly total?: number;
        readonly nextCursor?: string | null;
        readonly loading?: boolean;
        readonly loadingMore?: boolean;
        readonly commentsEnabled: boolean;
        readonly workAuthorId: number;
        readonly allowNewThread?: boolean;
        readonly draftValue?: string;
        readonly submitting?: boolean;
        readonly statusMessage?: string;
        readonly statusTone?: "neutral" | "error" | "warning";
    }>(),
    {
        total: 0,
        nextCursor: null,
        loading: false,
        loadingMore: false,
        allowNewThread: true,
        draftValue: "",
        submitting: false,
        statusMessage: "",
        statusTone: "neutral",
    },
);

const emit = defineEmits<{
    (e: "update:draftValue", value: string): void;
    (e: "submitThread"): void;
    (e: "submitReply", payload: {parentId: string; replyToCommentId?: string; body: string; onSuccess: () => void}): void;
    (e: "loadMore"): void;
    (e: "deleteComment", commentId: string): void;
    (e: "togglePin", payload: {commentId: string; pinned: boolean}): void;
    (e: "hideComment", commentId: string): void;
    (e: "adminRemove", commentId: string): void;
    (e: "loginWithDraft", draft: string): void;
}>();

const ctx = useAppContext();
const t = useNovelsText();

const expandedReplies = ref<Record<string, CommentReplyItem[]>>({});
const loadingReplies = ref<Record<string, boolean>>({});
const replyingTo = ref<{parentId: string; replyToCommentId?: string; targetName: string} | null>(null);
const replyDraft = ref("");

const currentUser = computed(() => ctx.user.value);
const isWorkAuthor = computed(() => currentUser.value !== null && currentUser.value.id === props.workAuthorId);
const isAdmin = computed(() => currentUser.value?.role === "admin");

function placeholderText(reason: CommentThreadItem["placeholderReason"]): string {
    if (reason === "hidden") return t("reader.placeholderHidden");
    if (reason === "removed") return t("reader.placeholderRemoved");
    return t("reader.placeholderDeleted");
}

function repliesFor(thread: CommentThreadItem): readonly CommentReplyItem[] {
    return expandedReplies.value[thread.id] ?? thread.repliesPreview;
}

async function expandReplies(thread: CommentThreadItem): Promise<void> {
    if (loadingReplies.value[thread.id]) return;
    loadingReplies.value = {...loadingReplies.value, [thread.id]: true};
    const res = await ctx.api.listCommentReplies(thread.id);
    loadingReplies.value = {...loadingReplies.value, [thread.id]: false};
    if (res.ok) {
        expandedReplies.value = {...expandedReplies.value, [thread.id]: [...res.value.items]};
    }
}

function startReply(parentId: string, targetName: string, replyToCommentId?: string): void {
    replyingTo.value = {parentId, replyToCommentId, targetName};
    replyDraft.value = "";
}

function submitReply(): void {
    if (!replyingTo.value || replyDraft.value.trim() === "") return;
    const target = replyingTo.value;
    const body = replyDraft.value.trim();
    emit("submitReply", {
        parentId: target.parentId,
        replyToCommentId: target.replyToCommentId,
        body,
        onSuccess: () => {
            if (replyingTo.value?.parentId === target.parentId) {
                replyDraft.value = "";
                replyingTo.value = null;
            }
        },
    });
}
</script>

<template>
    <div class="comments-block">
        <!-- 发评区：固定结构，无 Banner 插拔位移 -->
        <div v-if="props.allowNewThread" class="comments-composer">
            <template v-if="!props.commentsEnabled">
                <p class="comments-closed">{{ t("work.commentsClosed") }}</p>
            </template>
            <template v-else-if="ctx.sessionState.value === 'authenticated'">
                <Textarea
                    :model-value="props.draftValue"
                    :placeholder="t('reader.commentPlaceholder')"
                    :rows="3"
                    data-comment-input
                    @update:model-value="emit('update:draftValue', $event)"
                />
                <div class="comments-composer__footer">
                    <div class="comments-status-slot" :data-tone="props.statusTone">
                        <span v-if="props.statusMessage">{{ props.statusMessage }}</span>
                    </div>
                    <Button
                        variant="primary"
                        size="sm"
                        :disabled="props.submitting || props.draftValue.trim() === ''"
                        data-comment-submit
                        @click="emit('submitThread')"
                    >
                        {{ t("reader.submitComment") }}
                    </Button>
                </div>
            </template>
            <template v-else-if="ctx.sessionState.value === 'consent_required'">
                <div class="comments-composer__footer">
                    <span class="comments-login-hint">{{ t("session.consentDesc") }}</span>
                    <a v-if="ctx.meta.value" :href="ctx.meta.value.accountUrl" class="comments-link-btn" rel="noopener">
                        {{ t("session.consentAction") }}
                    </a>
                </div>
            </template>
            <template v-else-if="ctx.sessionState.value === 'unavailable'">
                <div class="comments-composer__footer">
                    <span class="comments-login-hint">{{ t("session.unavailableNotice") }}</span>
                    <Button variant="subtle" size="sm" @click="ctx.refreshSession()">{{ t("common.retry") }}</Button>
                </div>
            </template>
            <template v-else-if="ctx.sessionState.value === 'loading'">
                <p class="comments-closed">{{ t("common.loading") }}</p>
            </template>
            <template v-else-if="ctx.sessionState.value === 'banned'">
                <p class="comments-closed">{{ t("session.bannedDesc") }}</p>
            </template>
            <template v-else>
                <Textarea
                    :model-value="props.draftValue"
                    :placeholder="t('reader.commentPlaceholder')"
                    :rows="2"
                    @update:model-value="emit('update:draftValue', $event)"
                />
                <div class="comments-composer__footer">
                    <span class="comments-login-hint">{{ t("session.loginRequired") }}</span>
                    <Button
                        variant="secondary"
                        size="sm"
                        @click="emit('loginWithDraft', props.draftValue)"
                    >
                        {{ t("session.loginToContinue") }}
                    </Button>
                </div>
            </template>
        </div>

        <p v-if="props.loading" class="comments-loading">{{ t("common.loading") }}</p>
        <EmptyState
            v-else-if="props.threads.length === 0"
            :title="t('common.empty')"
            description="成为第一位留下批注或感想的读者。"
        />

        <ul v-else class="comments-list">
            <li v-for="thread in props.threads" :key="thread.id" class="comment-card" :data-comment-id="thread.id">
                <div v-if="thread.anchorQuote" class="comment-quote">
                    「{{ thread.anchorQuote }}」
                </div>

                <div class="comment-head">
                    <div class="comment-author">
                        <span class="comment-author__name">
                            {{ thread.isPlaceholder ? "—" : (thread.author?.displayName ?? "读者") }}
                        </span>
                        <Badge v-if="thread.pinned" tone="accent" size="sm">{{ t("reader.pinnedBadge") }}</Badge>
                        <Badge v-if="thread.anchorState === 'detached'" tone="neutral" size="sm">改稿前</Badge>
                    </div>
                    <time class="comment-time">{{ thread.createdAt.slice(0, 16).replace("T", " ") }}</time>
                </div>

                <p v-if="thread.isPlaceholder" class="comment-placeholder">
                    {{ placeholderText(thread.placeholderReason) }}
                </p>
                <p v-else class="comment-body">{{ thread.body }}</p>

                <div class="comment-actions">
                    <Button
                        v-if="props.commentsEnabled && ctx.sessionState.value === 'authenticated' && !thread.isPlaceholder"
                        variant="ghost"
                        size="sm"
                        @click="startReply(thread.id, thread.author?.displayName ?? '读者')"
                    >
                        {{ t("reader.reply") }}
                    </Button>
                    <Button
                        v-if="isWorkAuthor && !thread.isPlaceholder"
                        variant="ghost"
                        size="sm"
                        @click="emit('togglePin', {commentId: thread.id, pinned: thread.pinned})"
                    >
                        {{ thread.pinned ? t("reader.unpin") : t("reader.pin") }}
                    </Button>
                    <Button
                        v-if="isWorkAuthor && !thread.isPlaceholder"
                        variant="ghost"
                        size="sm"
                        @click="emit('hideComment', thread.id)"
                    >
                        {{ t("reader.hide") }}
                    </Button>
                    <Button
                        v-if="currentUser && thread.author && currentUser.id === thread.author.id && !thread.isPlaceholder"
                        variant="ghost"
                        size="sm"
                        @click="emit('deleteComment', thread.id)"
                    >
                        {{ t("common.delete") }}
                    </Button>
                    <Button
                        v-if="isAdmin && !thread.isPlaceholder"
                        variant="ghost"
                        size="sm"
                        @click="emit('adminRemove', thread.id)"
                    >
                        {{ t("reader.adminRemove") }}
                    </Button>
                </div>

                <!-- 楼内回复 -->
                <div v-if="repliesFor(thread).length > 0" class="comment-replies">
                    <div v-for="rep in repliesFor(thread)" :key="rep.id" class="comment-reply">
                        <div class="comment-head">
                            <span class="comment-author__name">
                                {{ rep.author.displayName }}
                                <span v-if="rep.replyToAuthor" class="comment-reply-target">
                                    回复 {{ rep.replyToAuthor.displayName }}
                                </span>
                            </span>
                            <time class="comment-time">{{ rep.createdAt.slice(0, 16).replace("T", " ") }}</time>
                        </div>
                        <p class="comment-body">{{ rep.body }}</p>
                        <div class="comment-actions">
                            <Button
                                v-if="props.commentsEnabled && ctx.sessionState.value === 'authenticated'"
                                variant="ghost"
                                size="sm"
                                @click="startReply(thread.id, rep.author.displayName, rep.id)"
                            >
                                {{ t("reader.reply") }}
                            </Button>
                            <Button
                                v-if="isWorkAuthor"
                                variant="ghost"
                                size="sm"
                                @click="emit('hideComment', rep.id)"
                            >
                                {{ t("reader.hide") }}
                            </Button>
                            <Button
                                v-if="currentUser && currentUser.id === rep.author.id"
                                variant="ghost"
                                size="sm"
                                @click="emit('deleteComment', rep.id)"
                            >
                                {{ t("common.delete") }}
                            </Button>
                            <Button
                                v-if="isAdmin"
                                variant="ghost"
                                size="sm"
                                @click="emit('adminRemove', rep.id)"
                            >
                                {{ t("reader.adminRemove") }}
                            </Button>
                        </div>
                    </div>

                    <Button
                        v-if="thread.replyCount > repliesFor(thread).length"
                        variant="ghost"
                        size="sm"
                        :disabled="loadingReplies[thread.id]"
                        @click="expandReplies(thread)"
                    >
                        展开全部 {{ thread.replyCount }} 条回复
                    </Button>
                </div>

                <!-- 回复输入框 -->
                <div v-if="replyingTo && replyingTo.parentId === thread.id" class="comment-reply-form">
                    <Textarea
                        v-model="replyDraft"
                        :placeholder="t('reader.replyPlaceholder', {name: replyingTo.targetName})"
                        :rows="2"
                    />
                    <div class="comment-reply-form__actions">
                        <Button variant="ghost" size="sm" @click="replyingTo = null">{{ t("common.cancel") }}</Button>
                        <Button variant="primary" size="sm" :disabled="replyDraft.trim() === ''" @click="submitReply">
                            {{ t("reader.reply") }}
                        </Button>
                    </div>
                </div>
            </li>
        </ul>

        <div v-if="props.nextCursor" class="comments-more">
            <Button variant="secondary" size="sm" :disabled="props.loadingMore" @click="emit('loadMore')">
                {{ t("common.loadMore") }}
            </Button>
        </div>
    </div>
</template>

<style scoped>
.comments-block {
    display: flex;
    flex-direction: column;
    gap: 14px;
}

.comments-composer {
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.comments-composer__footer {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-height: 36px;
}

.comments-status-slot {
    font-size: var(--text-xs);
    color: var(--text-secondary);
    min-height: 18px;
}

.comments-status-slot[data-tone="error"] {
    color: var(--color-danger);
}

.comments-closed,
.comments-login-hint,
.comments-loading {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.comments-link-btn {
    font-size: var(--text-xs);
    color: var(--accent);
    text-decoration: underline;
    text-underline-offset: 2px;
}

.comments-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.comment-card {
    padding: 12px 14px;
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-control);
    background: var(--bg-panel);
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.comment-quote {
    padding: 4px 8px;
    border-left: 2px solid var(--border-color);
    font-size: var(--text-xs);
    color: var(--text-secondary);
}

.comment-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
}

.comment-author {
    display: inline-flex;
    align-items: center;
    gap: 6px;
}

.comment-author__name {
    font-weight: 600;
    font-size: var(--text-sm);
    color: var(--text-main);
}

.comment-reply-target {
    font-weight: 400;
    color: var(--text-secondary);
    margin-left: 4px;
}

.comment-time {
    font-size: var(--text-xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

.comment-body {
    margin: 0;
    white-space: pre-wrap;
    word-break: break-word;
    line-height: 1.65;
    color: var(--text-main);
}

.comment-placeholder {
    margin: 0;
    font-style: italic;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.comment-actions {
    display: flex;
    align-items: center;
    gap: 4px;
    flex-wrap: wrap;
}

.comment-replies {
    margin-top: 4px;
    padding-left: 12px;
    border-left: 2px solid var(--border-color);
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.comment-reply {
    display: flex;
    flex-direction: column;
    gap: 4px;
}

.comment-reply-form {
    margin-top: 6px;
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.comment-reply-form__actions {
    display: flex;
    justify-content: flex-end;
    gap: 6px;
}

.comments-more {
    display: flex;
    justify-content: center;
}
</style>
