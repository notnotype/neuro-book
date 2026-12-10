<script setup lang="ts">
import {AlertDialog, Badge, Button, EmptyState, Textarea} from "@notnotype/nb-ui/components";
import type {CommentReplyItem, CommentThreadItem, PlaceholderReason} from "@notnotype/nb-site-novels-contract/constants";
import {computed, ref, watch} from "vue";

import {useAppContext} from "../app-context";
import {useNovelsText} from "../text";
const props = withDefaults(
    defineProps<{
        readonly threads: readonly CommentThreadItem[];
        readonly total: number;
        readonly nextCursor: string | null;
        readonly loading: boolean;
        readonly loadingMore: boolean;
        readonly commentsEnabled: boolean;
        readonly workAuthorId: number;
        readonly draftValue?: string;
        readonly submitting?: boolean;
        readonly statusMessage?: string;
        readonly statusTone?: "neutral" | "warning" | "error";
        readonly statusActionLabel?: string;
        readonly listError?: string;
        readonly showComposer?: boolean;
        readonly showDetachedQuote?: boolean;
        readonly placeholderText?: string;
        readonly emptyTitle?: string;
        readonly emptyDescription?: string;
        readonly compact?: boolean;
    }>(),
    {
        draftValue: "",
        submitting: false,
        statusMessage: "",
        statusTone: "neutral",
        statusActionLabel: "",
        listError: "",
        showComposer: true,
        showDetachedQuote: false,
        placeholderText: "",
        emptyTitle: "",
        emptyDescription: "",
        compact: false,
    },
);
const emit = defineEmits<{
    (e: "update:draftValue", value: string): void;
    (e: "submitThread"): void;
    (
        e: "submitReply",
        payload: {
            parentId: string;
            replyToCommentId?: string;
            body: string;
            onSuccess: () => void;
            onSettled?: () => void;
        },
    ): void;
    (e: "loadMore"): void;
    (e: "retryList"): void;
    (e: "deleteComment", commentId: string): void;
    (e: "togglePin", payload: {commentId: string; pinned: boolean}): void;
    (e: "hideComment", commentId: string): void;
    (e: "adminRemove", commentId: string): void;
    (e: "statusAction"): void;
    (e: "loginWithDraft", draft: string): void;
}>();

const ctx = useAppContext();
const t = useNovelsText();

const replyingTarget = ref<{parentId: string; replyToCommentId?: string; replyToName?: string} | null>(null);
const replyDraft = ref("");
const replySubmitting = ref(false);
const expandedReplies = ref<Record<string, {items: CommentReplyItem[]; nextCursor: string | null; loading: boolean}>>({});
const pendingConfirm = ref<{kind: "delete" | "hide" | "adminRemove"; commentId: string} | null>(null);
watch(
    () => props.threads,
    () => {
        expandedReplies.value = {};
    },
);
const pendingConfirmOpen = ref(false);
const currentUserId = computed(() => ctx.user.value?.id ?? null);
const isAdmin = computed(() => ctx.user.value?.role === "admin");
const isWorkAuthor = computed(() => currentUserId.value !== null && currentUserId.value === props.workAuthorId);

function canDeleteThread(item: CommentThreadItem): boolean {
    return !item.isPlaceholder && currentUserId.value !== null && item.author?.id === currentUserId.value;
}

function canHideThread(item: CommentThreadItem): boolean {
    return !item.isPlaceholder && isWorkAuthor.value && item.author?.id !== currentUserId.value;
}

function canPinThread(item: CommentThreadItem): boolean {
    return !item.isPlaceholder && isWorkAuthor.value;
}

function canAdminRemoveThread(item: CommentThreadItem): boolean {
    return !item.isPlaceholder && isAdmin.value;
}

function canDeleteReply(item: CommentReplyItem): boolean {
    return currentUserId.value !== null && item.author.id === currentUserId.value;
}

function canHideReply(item: CommentReplyItem): boolean {
    return isWorkAuthor.value && item.author.id !== currentUserId.value;
}

function placeholderForReason(reason: PlaceholderReason | null): string {
    if (reason === "deleted") return t("reader.placeholderDeleted");
    if (reason === "hidden") return t("reader.placeholderHidden");
    return t("reader.placeholderRemoved");
}

/** 头像只显示昵称首字；按码点取，避免把代理对拆成乱码。 */
function initialOf(name: string | undefined): string {
    return [...(name ?? "读者")][0] ?? "读";
}

function formatTime(iso: string): string {
    return iso.slice(0, 16).replace("T", " ");
}

function repliesFor(thread: CommentThreadItem): readonly CommentReplyItem[] {
    return expandedReplies.value[thread.id]?.items ?? thread.repliesPreview;
}

function hasMoreReplies(thread: CommentThreadItem): boolean {
    const exp = expandedReplies.value[thread.id];
    if (exp) return exp.nextCursor !== null;
    return thread.replyCount > thread.repliesPreview.length;
}

async function loadMoreReplies(thread: CommentThreadItem): Promise<void> {
    const existing = expandedReplies.value[thread.id];
    if (existing?.loading) return;
    expandedReplies.value = {
        ...expandedReplies.value,
        [thread.id]: {
            items: existing?.items ?? [...thread.repliesPreview],
            nextCursor: existing?.nextCursor ?? null,
            loading: true,
        },
    };
    const res = await ctx.api.listCommentReplies(thread.id, existing?.nextCursor ?? undefined);
    if (!res.ok) {
        expandedReplies.value = {
            ...expandedReplies.value,
            [thread.id]: {
                items: existing?.items ?? [...thread.repliesPreview],
                nextCursor: existing?.nextCursor ?? null,
                loading: false,
            },
        };
        return;
    }
    const merged = existing ? [...existing.items, ...res.value.items] : [...res.value.items];
    expandedReplies.value = {
        ...expandedReplies.value,
        [thread.id]: {
            items: merged,
            nextCursor: res.value.nextCursor,
            loading: false,
        },
    };
}

function openReply(parentId: string, replyTo?: CommentReplyItem): void {
    replyingTarget.value = {
        parentId,
        replyToCommentId: replyTo?.id,
        replyToName: replyTo?.author.displayName,
    };
    replyDraft.value = "";
}

function cancelReply(): void {
    replyingTarget.value = null;
    replyDraft.value = "";
}

function requestConfirm(kind: "delete" | "hide" | "adminRemove", commentId: string): void {
    pendingConfirm.value = {kind, commentId};
    pendingConfirmOpen.value = true;
}

function executePendingConfirm(): void {
    const target = pendingConfirm.value;
    pendingConfirmOpen.value = false;
    pendingConfirm.value = null;
    if (!target) return;
    if (target.kind === "delete") emit("deleteComment", target.commentId);
    else if (target.kind === "hide") emit("hideComment", target.commentId);
    else emit("adminRemove", target.commentId);
}

const confirmTitle = computed(() => {
    if (pendingConfirm.value?.kind === "delete") return "删除这条评论？";
    if (pendingConfirm.value?.kind === "hide") return "隐藏这条评论？";
    return "下架这条评论？";
});

const confirmDescription = computed(() => {
    if (pendingConfirm.value?.kind === "delete") return "删除后无法撤销；若下方有回复，原位置将保留匿名占位。";
    if (pendingConfirm.value?.kind === "hide") return "隐藏后读者不可见，你可随时在创作台作品设置中恢复显示。";
    return "下架后评论将对全站读者不可见，操作会写入管理员审计日志。";
});

const confirmLabel = computed(() => {
    if (pendingConfirm.value?.kind === "delete") return "确认删除";
    if (pendingConfirm.value?.kind === "hide") return "确认隐藏";
    return "确认下架";
});

function sendReply(): void {
    if (!replyingTarget.value || replyDraft.value.trim() === "" || replySubmitting.value) return;
    const targetParentId = replyingTarget.value.parentId;
    const targetReplyToId = replyingTarget.value.replyToCommentId;
    const body = replyDraft.value.trim();
    replySubmitting.value = true;
    emit("submitReply", {
        parentId: targetParentId,
        replyToCommentId: targetReplyToId,
        body,
        onSuccess: () => {
            replySubmitting.value = false;
            if (replyingTarget.value?.parentId === targetParentId) {
                cancelReply();
            }
        },
        onSettled: () => {
            replySubmitting.value = false;
        },
    });
}
</script>

<template>
    <div class="ctl" :class="{'ctl--compact': compact}">
        <div v-if="showComposer" class="ctl-composer">
            <template v-if="!commentsEnabled">
                <p class="ctl-disabled">{{ t("work.commentsClosed") }}</p>
            </template>
            <template v-else-if="ctx.sessionState.value === 'authenticated'">
                <Textarea
                    :model-value="draftValue"
                    :placeholder="placeholderText || t('reader.commentPlaceholder')"
                    :rows="compact ? 2 : 3"
                    data-comment-input
                    @update:model-value="emit('update:draftValue', $event)"
                />
                <div
                    class="ctl-status-rail"
                    :class="{
                        'ctl-status-rail--warning': statusTone === 'warning' && statusMessage,
                        'ctl-status-rail--error': statusTone === 'error' && statusMessage,
                    }"
                    :role="statusTone === 'error' && statusMessage ? 'alert' : 'status'"
                    aria-live="polite"
                >
                    <span class="ctl-status-text">
                        {{ statusMessage || "" }}
                    </span>
                    <div class="ctl-status-actions">
                        <Button
                            v-if="statusActionLabel"
                            variant="secondary"
                            size="sm"
                            data-comment-status-action
                            @click="emit('statusAction')"
                        >
                            {{ statusActionLabel }}
                        </Button>
                        <Button
                            variant="primary"
                            size="sm"
                            :disabled="submitting || draftValue.trim() === ''"
                            data-comment-submit
                            @click="emit('submitThread')"
                        >
                            {{ submitting ? t("common.saving") : t("reader.submitComment") }}
                        </Button>
                    </div>
                </div>
            </template>
            <template v-else-if="ctx.sessionState.value === 'anonymous'">
                <Textarea
                    :model-value="draftValue"
                    :placeholder="placeholderText || t('reader.commentPlaceholder')"
                    :rows="2"
                    data-comment-input
                    @update:model-value="emit('update:draftValue', $event)"
                />
                <div class="ctl-status-rail">
                    <span class="ctl-status-text">{{ t("session.loginToContinue") }}</span>
                    <Button
                        variant="secondary"
                        size="sm"
                        data-comment-login
                        @click="emit('loginWithDraft', draftValue)"
                    >
                        {{ t("brand.login") }}
                    </Button>
                </div>
            </template>
            <template v-else-if="ctx.sessionState.value === 'consent_required'">
                <p class="ctl-disabled">{{ t("session.consentTitle") }}</p>
            </template>
            <template v-else-if="ctx.sessionState.value === 'banned'">
                <p class="ctl-disabled">{{ t("session.bannedTitle") }}</p>
            </template>
            <template v-else-if="ctx.sessionState.value === 'unavailable'">
                <div class="ctl-status-rail">
                    <span class="ctl-status-text">{{ t("session.unavailableNotice") }}</span>
                    <Button variant="secondary" size="sm" @click="ctx.refreshSession()">{{ t("common.retry") }}</Button>
                </div>
            </template>
            <template v-else>
                <p class="ctl-disabled">{{ t("common.loading") }}</p>
            </template>
        </div>

        <p v-if="loading" class="ctl-loading">{{ t("common.loading") }}</p>

        <EmptyState
            v-else-if="listError && threads.length === 0"
            icon-class="i-lucide-circle-alert"
            :title="listError"
        >
            <template #action>
                <Button variant="secondary" size="sm" @click="emit('retryList')">{{ t("common.retry") }}</Button>
            </template>
        </EmptyState>

        <EmptyState
            v-else-if="threads.length === 0"
            icon-class="i-lucide-message-square-plus"
            :title="emptyTitle || t('common.empty')"
            :description="emptyDescription || undefined"
        />
        <ol v-else class="ctl-list">
            <li v-for="thread in threads" :key="thread.id" class="ctl-thread" :data-comment-id="thread.id">
                <span class="ctl-avatar select-none" :class="{'ctl-avatar--system': thread.isPlaceholder}" aria-hidden="true">
                    {{ thread.isPlaceholder ? "系" : initialOf(thread.author?.displayName) }}
                </span>
                <div class="ctl-main">
                    <blockquote v-if="showDetachedQuote && thread.anchorQuote" class="ctl-quote">
                        <span>{{ thread.anchorQuote }}</span>
                    </blockquote>

                    <div class="ctl-head">
                        <span class="ctl-author">
                            {{ !thread.isPlaceholder ? (thread.author?.displayName ?? "读者") : "系统" }}
                        </span>
                        <Badge
                            v-if="!thread.isPlaceholder && thread.author?.id === workAuthorId"
                            size="sm"
                            variant="outline"
                            tone="accent"
                        >
                            作者
                        </Badge>
                        <Badge v-if="thread.pinned" size="sm" variant="soft" tone="accent">
                            {{ t("reader.pinnedBadge") }}
                        </Badge>
                        <span class="ctl-time tabular-nums">{{ formatTime(thread.createdAt) }}</span>
                    </div>

                    <p v-if="thread.isPlaceholder" class="ctl-placeholder">
                        {{ placeholderForReason(thread.placeholderReason) }}
                    </p>
                    <p v-else class="ctl-body select-text">{{ thread.body }}</p>

                    <div class="ctl-actions">
                        <Button
                            v-if="commentsEnabled && ctx.sessionState.value === 'authenticated' && !thread.isPlaceholder"
                            variant="ghost"
                            size="xs"
                            @click="openReply(thread.id)"
                        >
                            {{ t("reader.reply") }}
                        </Button>
                        <Button
                            v-if="canPinThread(thread)"
                            variant="ghost"
                            size="xs"
                            @click="emit('togglePin', {commentId: thread.id, pinned: thread.pinned})"
                        >
                            {{ thread.pinned ? t("reader.unpin") : t("reader.pin") }}
                        </Button>
                        <Button v-if="canHideThread(thread)" variant="ghost" size="xs" @click="requestConfirm('hide', thread.id)">
                            {{ t("reader.hide") }}
                        </Button>
                        <Button v-if="canDeleteThread(thread)" variant="danger-ghost" size="xs" @click="requestConfirm('delete', thread.id)">
                            {{ t("common.delete") }}
                        </Button>
                        <Button
                            v-if="canAdminRemoveThread(thread)"
                            variant="danger-ghost"
                            size="xs"
                            @click="requestConfirm('adminRemove', thread.id)"
                        >
                            {{ t("reader.adminRemove") }}
                        </Button>
                    </div>

                    <!-- 二级回复 -->
                    <ol v-if="repliesFor(thread).length > 0" class="ctl-replies">
                        <li v-for="rep in repliesFor(thread)" :key="rep.id" class="ctl-reply" :data-comment-id="rep.id">
                            <span class="ctl-avatar ctl-avatar--sm select-none" aria-hidden="true">
                                {{ initialOf(rep.author.displayName) }}
                            </span>
                            <div class="ctl-main">
                                <div class="ctl-head">
                                    <span class="ctl-author">{{ rep.author.displayName }}</span>
                                    <Badge
                                        v-if="rep.author.id === workAuthorId"
                                        size="sm"
                                        variant="outline"
                                        tone="accent"
                                    >
                                        作者
                                    </Badge>
                                    <span v-if="rep.replyToAuthor" class="ctl-reply-to">
                                        回复 {{ rep.replyToAuthor.displayName }}
                                    </span>
                                    <span class="ctl-time tabular-nums">{{ formatTime(rep.createdAt) }}</span>
                                </div>
                                <p class="ctl-body select-text">{{ rep.body }}</p>
                                <div class="ctl-actions">
                                    <Button
                                        v-if="commentsEnabled && ctx.sessionState.value === 'authenticated'"
                                        variant="ghost"
                                        size="xs"
                                        @click="openReply(thread.id, rep)"
                                    >
                                        {{ t("reader.reply") }}
                                    </Button>
                                    <Button v-if="canHideReply(rep)" variant="ghost" size="xs" @click="requestConfirm('hide', rep.id)">
                                        {{ t("reader.hide") }}
                                    </Button>
                                    <Button v-if="canDeleteReply(rep)" variant="danger-ghost" size="xs" @click="requestConfirm('delete', rep.id)">
                                        {{ t("common.delete") }}
                                    </Button>
                                    <Button v-if="isAdmin" variant="danger-ghost" size="xs" @click="requestConfirm('adminRemove', rep.id)">
                                        {{ t("reader.adminRemove") }}
                                    </Button>
                                </div>
                            </div>
                        </li>
                    </ol>

                    <Button
                        v-if="hasMoreReplies(thread)"
                        class="ctl-more-replies"
                        variant="accent"
                        size="xs"
                        :disabled="expandedReplies[thread.id]?.loading"
                        @click="loadMoreReplies(thread)"
                    >
                        {{ expandedReplies[thread.id]?.loading ? t("common.loading") : `展开更多回复（共 ${thread.replyCount} 条）` }}
                    </Button>

                    <div v-if="replyingTarget?.parentId === thread.id" class="ctl-reply-box">
                        <Textarea
                            v-model="replyDraft"
                            :rows="2"
                            :placeholder="replyingTarget.replyToName ? t('reader.replyPlaceholder', {name: replyingTarget.replyToName}) : t('reader.commentPlaceholder')"
                        />
                        <div class="ctl-reply-actions">
                            <Button variant="ghost" size="sm" @click="cancelReply">{{ t("common.cancel") }}</Button>
                            <Button
                                variant="primary"
                                size="sm"
                                :disabled="replySubmitting || replyDraft.trim() === ''"
                                @click="sendReply"
                            >
                                {{ t("reader.submitComment") }}
                            </Button>
                        </div>
                    </div>
                </div>
            </li>
        </ol>

        <div v-if="nextCursor && !loading" class="ctl-more">
            <Button variant="secondary" size="sm" :disabled="loadingMore" @click="emit('loadMore')">
                {{ loadingMore ? t("common.loading") : t("common.loadMore") }}
            </Button>
        </div>

        <AlertDialog
            :open="pendingConfirmOpen"
            :title="confirmTitle"
            :description="confirmDescription"
            :confirm-label="confirmLabel"
            cancel-label="取消"
            tone="danger"
            @update:open="(v) => { pendingConfirmOpen = v; }"
            @cancel="pendingConfirm = null"
            @confirm="executePendingConfirm"
        />
    </div>
</template>

<style scoped>
.ctl {
    display: flex;
    flex-direction: column;
    gap: 12px;
}

.ctl-composer {
    display: flex;
    flex-direction: column;
    gap: 8px;
    padding-bottom: 12px;
    border-bottom: 1px solid var(--divider);
}

.ctl-disabled,
.ctl-loading {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.ctl-status-rail {
    min-height: 36px;
    padding: 0 2px;
    border-radius: var(--radius-control);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
}

.ctl-status-rail--warning {
    padding: 4px 10px;
    background: var(--status-warning-bg);
    box-shadow: inset 3px 0 0 var(--status-warning);
    color: var(--status-warning);
}

.ctl-status-rail--error {
    padding: 4px 10px;
    background: var(--status-danger-bg);
    box-shadow: inset 3px 0 0 var(--status-danger);
    color: var(--status-danger);
}

.ctl-status-text {
    font-size: var(--text-xs);
    color: var(--text-muted);
    min-width: 0;
}

.ctl-status-rail--warning .ctl-status-text,
.ctl-status-rail--error .ctl-status-text {
    color: inherit;
    font-weight: 500;
}

.ctl-status-actions {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    flex-shrink: 0;
}

.ctl-list {
    list-style: none;
    margin: 0;
    padding: 0;
    display: flex;
    flex-direction: column;
}

.ctl-thread {
    padding: 11px 0;
    border-bottom: 1px solid var(--divider);
    display: grid;
    grid-template-columns: 32px minmax(0, 1fr);
    gap: 10px;
}

.ctl--compact .ctl-thread {
    grid-template-columns: 28px minmax(0, 1fr);
    gap: 8px;
}

.ctl-avatar {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    width: 32px;
    height: 32px;
    border-radius: var(--radius-pill);
    background-color: var(--bg-subtle);
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-weight: 500;
}

.ctl--compact .ctl-avatar,
.ctl-avatar--sm {
    width: 24px;
    height: 24px;
}

/* 占位态的头像退一档，避免“系”字抢过占位文字。 */
.ctl-avatar--system {
    color: var(--text-muted);
}

.ctl-main {
    display: flex;
    flex-direction: column;
    gap: 5px;
    min-width: 0;
}

.ctl-thread:last-child {
    border-bottom: 0;
}

.ctl-quote {
    margin: 0 0 6px;
    padding: 8px 12px;
    border-left: 2px solid var(--page-rule, var(--divider));
    background: color-mix(in srgb, var(--page-surface, var(--bg-panel)) 72%, transparent);
    font-family: var(--font-emphasis, var(--font-display));
    font-size: 13px;
    line-height: 1.62;
    color: var(--text-secondary);
}

.ctl-head {
    display: flex;
    align-items: center;
    gap: 6px;
    flex-wrap: wrap;
    font-size: var(--text-xs);
}

.ctl-author {
    font-weight: 500;
    color: var(--text-main);
}

.ctl-reply-to {
    font-size: var(--text-2xs);
    color: var(--text-muted);
}

.ctl-time {
    margin-left: auto;
    font-size: 11px;
    color: var(--text-muted);
}

.ctl-body {
    margin: 0;
    font-size: 13px;
    line-height: 1.66;
    color: var(--text-secondary);
    white-space: pre-wrap;
    overflow-wrap: break-word;
}

.ctl-placeholder {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--text-muted);
    font-style: italic;
}

/* 文字按钮自带左右内边距，向左收回，让首个按钮的字与正文左对齐。 */
.ctl-actions {
    display: flex;
    align-items: center;
    gap: 2px;
    flex-wrap: wrap;
    margin-left: -8px;
}

.ctl-more-replies {
    align-self: flex-start;
    margin-left: -8px;
}

.ctl-replies {
    list-style: none;
    margin: 6px 0 0 12px;
    padding: 0 0 0 12px;
    border-left: 1px solid var(--divider);
    display: flex;
    flex-direction: column;
    gap: 8px;
}

.ctl-reply {
    display: grid;
    grid-template-columns: 24px minmax(0, 1fr);
    gap: 8px;
}

.ctl-reply-box {
    margin-top: 6px;
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.ctl-reply-actions {
    display: flex;
    justify-content: flex-end;
    gap: 6px;
}

.ctl-more {
    display: flex;
    justify-content: center;
    padding-top: 4px;
}
</style>
