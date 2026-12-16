<script setup lang="ts">
/**
 * “草稿”页签（同名 .md；docs/specs/feedback/messages.md 输出 15 到 17）：用户的草稿与 Agent 起草的草稿一张列表，只放草稿，
 * 正在发送的反馈在“已发送”页签。打开与删除都走会话；删除前的确认框在这里。
 */
import {AlertDialog, Badge, Button, DropdownMenu, EmptyState, IconButton, Spinner} from "@notnotype/nb-ui/components";
import type {DropdownMenuItemData} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, ref, useId} from "vue";

import {MAX_USER_DRAFTS} from "../../shared/messages";
import type {DraftSummary} from "../../shared/messages";
import {formatMoment} from "../format";
import {requestFieldFocus, useFeedbackWindow} from "../session-context";
import {useFeedbackText} from "../text";

const {session, sessionTitle} = useFeedbackWindow();
const text = useFeedbackText();
const port = useText();
const headingId = useId();

const drafts = computed(() => session.drafts.value);
const userDraftCount = computed(() => drafts.value.filter((draft) => draft.owner === "user").length);
const full = computed(() => userDraftCount.value >= MAX_USER_DRAFTS);

const menuItems = computed<DropdownMenuItemData[]>(() => [
    {id: "open", label: text("window.drafts.open"), iconClass: "i-lucide-pencil"},
    {id: "delete", label: text("window.drafts.delete"), iconClass: "i-lucide-trash-2", tone: "danger"},
]);

/** 来源一栏：Agent 起草的写来源对话的标题（对话已删了写“来自一次已删除的对话”），用户自己的写“我的草稿”。 */
function sourceOf(draft: DraftSummary): {readonly label: string; readonly agent: boolean} {
    if (draft.sessionId === null) return {label: text("window.drafts.ownerUser"), agent: false};
    return {label: sessionTitle(draft.sessionId) ?? text("window.drafts.deletedSession"), agent: true};
}

async function create(): Promise<void> {
    await session.enter({kind: "new"});
    requestFieldFocus(session, "body");
}

const open = (id: string): void => void session.enter({kind: "draft", id});

const confirmOpen = ref(false);
const pendingDelete = ref<string | null>(null);

/** 没编辑过、标题与摘录都空的草稿（新建后没动过）：没有可丢的东西，不确认。 */
function isBlank(draft: DraftSummary): boolean {
    return !draft.edited && draft.title.trim() === "" && draft.excerpt.trim() === "";
}

function askDelete(draft: DraftSummary): void {
    if (isBlank(draft)) {
        void session.deleteDraft(draft.id);
        return;
    }
    pendingDelete.value = draft.id;
    confirmOpen.value = true;
}

function confirmDelete(): void {
    const id = pendingDelete.value;
    pendingDelete.value = null;
    if (id !== null) void session.deleteDraft(id);
}

function onMenu(draft: DraftSummary, id: string): void {
    if (id === "open") open(draft.id);
    else if (id === "delete") askDelete(draft);
}
</script>

<template>
    <div class="fb-drafts" data-feedback-drafts>
        <!-- 第一份摘要还没读到、或读不到：不能画成“还没有草稿”（草稿其实在，只是没读到）。 -->
        <div v-if="session.indexState.value !== 'ready'" class="fb-drafts__empty" :data-feedback-load-state="session.indexState.value">
            <EmptyState v-if="session.indexState.value === 'loading'" role="status" :title="text('window.drafts.loading')">
                <template #icon><Spinner size="sm" :label="text('window.drafts.loading')" /></template>
            </EmptyState>
            <EmptyState v-else role="alert" icon-class="i-lucide-cloud-off" :title="text('window.drafts.failedTitle')">
                <template #action>
                    <Button variant="secondary" data-feedback-retry @click="session.retryIndex()">{{ text("window.retry") }}</Button>
                </template>
            </EmptyState>
        </div>
        <div v-else-if="drafts.length === 0" class="fb-drafts__empty">
            <EmptyState icon-class="i-lucide-file-text" :title="text('window.drafts.emptyTitle')">
                <template #action>
                    <Button variant="primary" :disabled="full" data-feedback-new @click="create">{{ text("window.compose.newDraft") }}</Button>
                </template>
            </EmptyState>
        </div>
        <section v-else class="fb-list-group">
            <header class="fb-list-group__header">
                <h3 :id="headingId" class="fb-list-group__title">{{ text("window.drafts.heading") }}</h3>
                <span class="fb-list-group__actions">
                    <span v-if="full" class="fb-limit-note" data-feedback-drafts-limit>{{ text("window.drafts.limitReached", {max: MAX_USER_DRAFTS}) }}</span>
                    <Button size="xs" variant="secondary" icon-class="i-lucide-plus" :disabled="full" :title="full ? text('window.compose.userLimitShort', {max: MAX_USER_DRAFTS}) : undefined" data-feedback-new @click="create">{{ text("window.compose.newDraft") }}</Button>
                </span>
            </header>
            <div role="list" :aria-labelledby="headingId">
                <TransitionGroup name="fb-row" tag="div">
                    <div
                        v-for="draft in drafts"
                        :key="draft.id"
                        class="fb-list-row fb-list-row--interactive fb-list-row--bleed fb-list-row--divider"
                        role="listitem"
                        :data-feedback-draft="draft.id"
                        :data-owner="draft.owner"
                    >
                        <button type="button" class="fb-list-row__main" @click="open(draft.id)">
                            <span class="fb-list-row__title">
                                <span class="fb-row-title" :data-empty="draft.title.trim() === '' ? '' : undefined" :title="draft.title.trim() || text('window.drafts.untitled')">{{ draft.title.trim() || text("window.drafts.untitled") }}</span>
                            </span>
                            <span class="fb-list-row__subtitle">
                                <Badge tone="neutral" variant="soft" size="sm">{{ text(`window.categories.${draft.category}`) }}</Badge>
                                <Badge v-if="draft.returnedReason !== null" tone="danger" variant="soft" size="sm">{{ text("window.drafts.needsEdit") }}</Badge>
                                <span class="fb-source" :data-agent="sourceOf(draft).agent ? '' : undefined">
                                    <span v-if="sourceOf(draft).agent" class="i-lucide-sparkles fb-source__icon" aria-hidden="true" />
                                    <span class="truncate">{{ sourceOf(draft).label }}</span>
                                </span>
                            </span>
                        </button>
                        <div class="fb-list-row__side">
                            <span class="fb-list-row__meta">{{ formatMoment(draft.updatedAt, port.locale.value) }}</span>
                            <span class="fb-list-row__actions">
                                <DropdownMenu :items="menuItems" align="end" @select="(id: string) => onMenu(draft, id)">
                                    <IconButton size="xs" icon-class="i-lucide-ellipsis" :aria-label="text('window.drafts.rowActions')" />
                                </DropdownMenu>
                            </span>
                        </div>
                    </div>
                </TransitionGroup>
            </div>
        </section>

        <AlertDialog
            v-model:open="confirmOpen"
            tone="danger"
            :title="text('window.confirms.deleteDraftTitle')"
            :description="text('window.confirms.deleteDraftDescription')"
            :cancel-label="text('window.confirms.cancel')"
            :confirm-label="text('window.confirms.deleteDraftConfirm')"
            @confirm="confirmDelete"
            @cancel="pendingDelete = null"
        />
    </div>
</template>

<style scoped>
.fb-drafts {
    display: flex;
    flex: 1 0 auto;
    flex-direction: column;
    min-width: 0;
    padding: var(--space-6) var(--fb-pad-x) var(--space-7);
}

.fb-drafts__empty {
    display: flex;
    flex: 1 0 auto;
    align-items: center;
    justify-content: center;
    padding: var(--space-7) 0;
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
    gap: var(--space-3);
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
    transition: background-color var(--motion-fast) var(--ease-layout);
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

.fb-list-row--interactive:hover {
    background: var(--overlay-item-active);
}

.fb-list-row__main {
    display: flex;
    flex: 1 1 14rem;
    flex-direction: column;
    gap: var(--space-2);
    min-width: 0;
    padding: 0;
    border: 0;
    background: transparent;
    color: var(--text-main);
    text-align: left;
    cursor: pointer;
    outline: none;
}

.fb-list-row__main::after {
    content: "";
    position: absolute;
    inset: 0;
}

.fb-list-row--interactive:has(.fb-list-row__main:focus-visible) {
    box-shadow: inset 0 0 0 1.5px var(--focus-outline);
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
    position: relative;
    z-index: 1;
    display: flex;
    align-items: center;
    gap: var(--space-2);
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

.fb-row-title[data-empty] {
    color: var(--text-muted);
    font-weight: var(--weight-normal);
}

.fb-source {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
    color: var(--text-muted);
}

.fb-source[data-agent] {
    color: var(--text-secondary);
}

.fb-source__icon {
    flex-shrink: 0;
    width: 12px;
    height: 12px;
    color: var(--accent-text);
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
