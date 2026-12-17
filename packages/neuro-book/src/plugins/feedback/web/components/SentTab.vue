<script setup lang="ts">
/**
 * “已发送”页签（同名 .md；docs/specs/feedback/messages.md 输出 12、13、16、22）：上面“正在发送”（确认之后还没有定论的），下面已发送的列表。
 * 待发与已发送的动作都按草稿编号走：窗口看到的待发摘要里没有消息编号。放弃发送的确认就地展开在那一条下面，不弹对话框；
 * 从本机删除已发送记录弹 `AlertDialog`。
 */
import {AlertDialog, Badge, Button, Collapsible, DropdownMenu, EmptyState, IconButton, Spinner} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, ref, useId, watch} from "vue";

import {MAX_PENDING_MESSAGES, MAX_SENT_MESSAGES} from "../../shared/messages";
import {formatDay} from "../format";
import {useFeedbackWindow} from "../session-context";
import {useFeedbackText} from "../text";

const {session} = useFeedbackWindow();
const text = useFeedbackText();
const port = useText();
const pendingHeadingId = useId();
const sentHeadingId = useId();

const pending = computed(() => session.outbox.value.pending);
// 新的在上：服务端本来就按这个顺序给，这里不依赖它。
const sent = computed(() => [...session.outbox.value.sent].sort((a, b) => b.sentAt - a.sentAt));
const pendingFull = computed(() => pending.value.length >= MAX_PENDING_MESSAGES);
const sentFull = computed(() => sent.value.length >= MAX_SENT_MESSAGES);

const sentMenu = computed<DropdownMenuItemData[]>(() => [{id: "delete", label: text("window.sent.deleteLocal"), iconClass: "i-lucide-trash-2", tone: "danger"}]);

// 展开着放弃确认的那一条；它不在待发里了（别处处理了、已经发出去了）时收起。
const confirmingId = ref<string | null>(null);
watch(pending, (items) => {
    if (confirmingId.value !== null && !items.some((item) => item.draftId === confirmingId.value)) confirmingId.value = null;
});

const toggleConfirm = (id: string): void => {
    confirmingId.value = confirmingId.value === id ? null : id;
};

function abandon(id: string): void {
    confirmingId.value = null;
    void session.abandonPending(id);
}

const cancelSend = (id: string): void => void session.cancelPending(id);

const confirmOpen = ref(false);
const pendingDelete = ref<string | null>(null);

function onSentMenu(draftId: string, id: string): void {
    if (id !== "delete") return;
    pendingDelete.value = draftId;
    confirmOpen.value = true;
}

function confirmDelete(): void {
    const id = pendingDelete.value;
    pendingDelete.value = null;
    if (id !== null) void session.deleteSent(id);
}
</script>

<template>
    <div class="fb-sent" data-feedback-sent-tab>
        <!-- 第一份摘要还没读到、或读不到：不能画成“还没有已发送的反馈”。 -->
        <div v-if="session.indexState.value !== 'ready'" class="fb-sent__empty" :data-feedback-load-state="session.indexState.value">
            <EmptyState v-if="session.indexState.value === 'loading'" role="status" :title="text('window.sent.loading')">
                <template #icon><Spinner size="sm" :label="text('window.sent.loading')" /></template>
            </EmptyState>
            <EmptyState v-else role="alert" icon-class="i-lucide-cloud-off" :title="text('window.sent.failedTitle')">
                <template #action>
                    <Button variant="secondary" data-feedback-retry @click="session.retryIndex()">{{ text("window.retry") }}</Button>
                </template>
            </EmptyState>
        </div>
        <div v-else-if="pending.length === 0 && sent.length === 0" class="fb-sent__empty">
            <EmptyState icon-class="i-lucide-send" :title="text('window.sent.emptyTitle')" />
        </div>
        <div v-else class="fb-sent__stack">
            <Collapsible :open="pending.length > 0">
                <div class="fb-pending-wrap">
                    <section class="fb-list-group">
                        <header class="fb-list-group__header">
                            <h3 :id="pendingHeadingId" class="fb-list-group__title">{{ text("window.sent.pendingHeading") }}</h3>
                            <span v-if="pendingFull" class="fb-list-group__actions">
                                <span class="fb-limit-note" data-feedback-pending-limit>{{ text("window.sent.pendingLimitReached", {max: MAX_PENDING_MESSAGES}) }}</span>
                            </span>
                        </header>
                        <div role="list" :aria-labelledby="pendingHeadingId">
                            <TransitionGroup name="fb-row" tag="div" class="fb-pending-box">
                                <div v-for="item in pending" :key="item.draftId" class="fb-pending-entry" :data-feedback-pending="item.draftId" :data-sent-ever="item.sentEver ? 'true' : 'false'">
                                    <div class="fb-list-row" role="listitem">
                                        <div class="fb-list-row__main">
                                            <span class="fb-list-row__title">
                                                <span class="fb-row-title" :title="item.title">{{ item.title }}</span>
                                            </span>
                                            <span class="fb-list-row__subtitle">
                                                <Badge tone="neutral" variant="soft" size="sm">{{ text(`window.categories.${item.category}`) }}</Badge>
                                                <span class="fb-pending-state">
                                                    <span class="fb-pending-dot" :data-kind="item.sentEver ? 'sent' : 'queued'" aria-hidden="true" />
                                                    <span>{{ item.sentEver ? text("window.sent.pendingSentMeta") : text("window.sent.pendingUnsentMeta") }}</span>
                                                </span>
                                            </span>
                                        </div>
                                        <div class="fb-list-row__side">
                                            <span class="fb-list-row__actions">
                                                <Button v-if="!item.sentEver" size="xs" variant="secondary" :disabled="!item.cancellable" data-feedback-cancel @click="cancelSend(item.draftId)">{{ text("window.sent.cancelSend") }}</Button>
                                                <Button v-else size="xs" variant="secondary" :aria-expanded="confirmingId === item.draftId" data-feedback-abandon @click="toggleConfirm(item.draftId)">{{ text("window.sent.abandonSend") }}</Button>
                                            </span>
                                        </div>
                                    </div>
                                    <Collapsible v-if="item.sentEver" :open="confirmingId === item.draftId">
                                        <div class="fb-inline-confirm" data-feedback-abandon-confirm>
                                            <span class="fb-inline-confirm__text">{{ text("window.sent.abandonPrompt") }}</span>
                                            <div class="fb-inline-confirm__actions">
                                                <Button size="xs" variant="ghost" data-feedback-abandon-keep @click="confirmingId = null">{{ text("window.sent.abandonKeep") }}</Button>
                                                <Button size="xs" variant="danger" data-feedback-abandon-ok @click="abandon(item.draftId)">{{ text("window.sent.abandonConfirm") }}</Button>
                                            </div>
                                        </div>
                                    </Collapsible>
                                </div>
                            </TransitionGroup>
                        </div>
                    </section>
                </div>
            </Collapsible>

            <section class="fb-list-group">
                <header class="fb-list-group__header">
                    <h3 :id="sentHeadingId" class="fb-list-group__title">{{ text("window.sent.heading") }}</h3>
                    <span v-if="sentFull" class="fb-list-group__actions">
                        <span class="fb-limit-note" data-feedback-sent-limit>{{ text("window.sent.limitReached", {max: MAX_SENT_MESSAGES}) }}</span>
                    </span>
                </header>
                <div role="list" :aria-labelledby="sentHeadingId">
                    <p v-if="sent.length === 0" class="fb-inline-empty">{{ text("window.sent.emptyTitle") }}</p>
                    <TransitionGroup v-else name="fb-row" tag="div">
                        <div
                            v-for="item in sent"
                            :key="item.messageId"
                            class="fb-list-row fb-list-row--bleed fb-list-row--divider"
                            role="listitem"
                            :data-feedback-sent="item.messageId"
                        >
                            <div class="fb-list-row__main">
                                <span class="fb-list-row__title">
                                    <span class="fb-row-title fb-row-title--archived" :title="item.title">{{ item.title }}</span>
                                </span>
                                <span class="fb-list-row__subtitle">
                                    <span class="fb-sent-sub">
                                        <Badge tone="neutral" variant="soft" size="sm" class="shrink-0">{{ text(`window.categories.${item.category}`) }}</Badge>
                                        <span v-if="item.excerpt !== ''" class="fb-sent-excerpt" :title="item.excerpt">{{ item.excerpt }}</span>
                                    </span>
                                </span>
                            </div>
                            <div class="fb-list-row__side">
                                <span class="fb-list-row__meta">{{ formatDay(item.sentAt, port.locale.value) }}</span>
                                <span class="fb-list-row__actions">
                                    <DropdownMenu :items="sentMenu" align="end" @select="(id: string) => onSentMenu(item.draftId, id)">
                                        <IconButton size="xs" icon-class="i-lucide-ellipsis" :aria-label="text('window.sent.rowActions')" />
                                    </DropdownMenu>
                                </span>
                            </div>
                        </div>
                    </TransitionGroup>
                </div>
            </section>
        </div>

        <AlertDialog
            v-model:open="confirmOpen"
            tone="danger"
            :title="text('window.confirms.deleteSentTitle')"
            :description="text('window.confirms.deleteSentDescription')"
            :cancel-label="text('window.confirms.cancel')"
            :confirm-label="text('window.confirms.deleteSentConfirm')"
            @confirm="confirmDelete"
            @cancel="pendingDelete = null"
        />
    </div>
</template>

<style scoped>
.fb-sent {
    display: flex;
    flex: 1 0 auto;
    flex-direction: column;
    min-width: 0;
    padding: var(--space-6) var(--fb-pad-x) var(--space-7);
}

.fb-sent__empty {
    display: flex;
    flex: 1 0 auto;
    align-items: center;
    justify-content: center;
    padding: var(--space-7) 0;
}

.fb-sent__stack {
    display: flex;
    flex-direction: column;
    min-width: 0;
}

.fb-list-group__header {
    display: flex;
    align-items: center;
    gap: var(--space-3);
    min-height: 24px;
    margin-bottom: var(--space-2);
}

.fb-list-group__title {
    margin: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
}

.fb-list-group__actions {
    display: flex;
    align-items: center;
    margin-left: auto;
}

.fb-list-row {
    position: relative;
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-5);
    padding: var(--space-5) 0;
    border-radius: var(--radius-control);
}

.fb-list-row--bleed {
    margin-inline: calc(var(--space-4) * -1);
    padding-inline: var(--space-4);
}

.fb-list-row--divider:not(:last-child) {
    border-bottom: var(--border-w, 1px) solid var(--divider);
    border-bottom-left-radius: 0;
    border-bottom-right-radius: 0;
}

.fb-list-row__main {
    display: flex;
    flex: 1 1 14rem;
    flex-direction: column;
    gap: var(--space-2);
    min-width: 0;
    color: var(--text-main);
    text-align: left;
}

.fb-list-row__title {
    min-width: 0;
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
    overflow-wrap: anywhere;
}

.fb-list-row__subtitle {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2) var(--space-4);
    min-width: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
}

.fb-list-row__side {
    display: flex;
    flex: 0 0 auto;
    align-items: center;
    gap: var(--space-4);
    margin-left: auto;
}

.fb-list-row__meta {
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

.fb-list-row__actions {
    display: flex;
    align-items: center;
    gap: var(--space-2);
}

.fb-pending-wrap {
    padding-bottom: var(--space-7);
}

.fb-pending-box {
    overflow: hidden;
    padding-inline: var(--space-5);
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-control);
    background: var(--strip-surface);
}

.fb-pending-entry:not(:last-child) {
    border-bottom: var(--border-w) solid var(--divider);
}

.fb-limit-note {
    color: var(--status-danger);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

.fb-row-title {
    display: block;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.fb-row-title--archived {
    font-weight: var(--weight-normal);
}

.fb-pending-state {
    display: inline-flex;
    align-items: center;
    gap: var(--space-3);
    color: var(--text-secondary);
}

.fb-pending-dot {
    flex-shrink: 0;
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
}

.fb-pending-dot[data-kind="sent"] {
    background: var(--accent-main);
}

.fb-pending-dot[data-kind="queued"] {
    border: 1.5px solid var(--text-muted);
}

.fb-inline-confirm {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3) var(--space-4);
    padding: var(--space-4) 0 var(--space-5);
    border-top: var(--border-w) solid var(--divider);
}

.fb-inline-confirm__text {
    color: var(--status-danger);
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
}

.fb-inline-confirm__actions {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    gap: var(--space-3);
    margin-left: auto;
}

.fb-sent-sub {
    display: flex;
    align-items: center;
    gap: var(--space-4);
    width: 100%;
    min-width: 0;
}

.fb-sent-excerpt {
    min-width: 0;
    overflow: hidden;
    color: var(--text-muted);
    text-overflow: ellipsis;
    white-space: nowrap;
}

.fb-inline-empty {
    margin: 0;
    padding: var(--space-7) 0;
    color: var(--text-muted);
    font-size: var(--text-sm);
    text-align: center;
}

@container (max-width: 390px) {
    .fb-row-title {
        white-space: normal;
        overflow: visible;
        text-overflow: clip;
    }
}

.fb-row-enter-active,
.fb-row-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout), transform var(--motion-fast) var(--ease-layout);
}

.fb-row-enter-from,
.fb-row-leave-to {
    opacity: 0;
    transform: translateY(-4px);
}

@media (prefers-reduced-motion: reduce) {
    .fb-row-enter-from,
    .fb-row-leave-to {
        transform: none;
    }
}
</style>
