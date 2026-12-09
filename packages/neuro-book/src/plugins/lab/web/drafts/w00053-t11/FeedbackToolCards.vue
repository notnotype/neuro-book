<script setup lang="ts">
/**
 * 对话里的两种反馈工具卡片原型（同名 .md；w00053 t11 第 1 轮）：
 * 1. feedback_draft 卡片：基于 nb-ui CollapsibleCard（常显），展示标题、正文前两行弱色、右侧“审阅”或状态动作。
 *    状态直接由 lookupDraftCardState 按草稿编号从 state 推导：草稿、正在发送、已发送、草稿已不在（另有工具失败态）。
 * 2. report_issue 行：基于 nb-ui CollapsibleRow（默认一行“向开发者报告了一个问题”），展开后看工具名与脱敏简述。
 */
import {Badge, Button, CollapsibleCard, CollapsibleRow} from "@notnotype/nb-ui/components";
import type {CollapsibleCardStatus} from "@notnotype/nb-ui/components";
import {computed, reactive, watch} from "vue";

import {copyOf} from "./copy";
import {lookupDraftCardState, type FeedbackLocale, type FeedbackStoreState} from "./model";
import type {IssueRowSampleItem, ToolCardSampleItem} from "./samples";

const props = withDefaults(defineProps<{
    state: FeedbackStoreState;
    draftCards: readonly ToolCardSampleItem[];
    issueRows: readonly IssueRowSampleItem[];
    section?: "all" | "draft" | "issue";
    locale?: FeedbackLocale;
}>(), {
    section: "all",
    locale: "zh-CN",
});

const emit = defineEmits<{
    (event: "open-draft", draftId: string): void;
    (event: "open-pending", draftId: string): void;
    (event: "open-sent", draftId: string): void;
}>();

const t = computed(() => copyOf(props.locale));
const expandedMap = reactive<Record<string, boolean>>({});

watch(
    () => props.issueRows,
    (rows) => {
        for (const row of rows) {
            if (expandedMap[row.id] === undefined) {
                expandedMap[row.id] = row.defaultExpanded;
            }
        }
    },
    {immediate: true},
);

function resolveDraftCard(card: ToolCardSampleItem) {
    if (card.errorCode !== undefined) {
        return {
            kind: "error" as const,
            title: card.fallbackTitle,
            body: card.errorMessage ?? card.errorCode,
            cardStatus: "error" as CollapsibleCardStatus,
        };
    }
    const found = lookupDraftCardState(props.state, card.draftId);
    if (found.status === "draft") {
        return {
            kind: "draft" as const,
            title: found.draft.title || t.value.drafts.untitled,
            body: found.draft.body,
            cardStatus: "neutral" as CollapsibleCardStatus,
        };
    }
    if (found.status === "pending") {
        return {
            kind: "pending" as const,
            title: found.pending.payload.title,
            body: found.pending.payload.body,
            cardStatus: "running" as CollapsibleCardStatus,
        };
    }
    if (found.status === "sent") {
        return {
            kind: "sent" as const,
            title: found.sent.title,
            body: card.fallbackBody,
            cardStatus: "success" as CollapsibleCardStatus,
        };
    }
    return {
        kind: "missing" as const,
        title: card.fallbackTitle,
        body: card.fallbackBody,
        cardStatus: "neutral" as CollapsibleCardStatus,
    };
}

function activateDraftCard(card: ToolCardSampleItem): void {
    const resolved = resolveDraftCard(card);
    if (resolved.kind === "draft") emit("open-draft", card.draftId);
    else if (resolved.kind === "pending") emit("open-pending", card.draftId);
    else if (resolved.kind === "sent") emit("open-sent", card.draftId);
}
</script>

<template>
    <div class="fb-cards" data-feedback-tool-cards>
        <section v-if="section === 'all' || section === 'draft'" class="fb-cards__section">
            <h3 class="fb-cards__heading">{{ t.cards.draftHeading }}</h3>
            <div class="fb-cards__stack">
                <div v-for="card in draftCards" :key="card.id" class="fb-cards__case" :data-draft-card="card.id" :data-card-state="resolveDraftCard(card).kind">
                    <span class="fb-cards__caption">{{ t.cards.stateLabels[card.id] ?? card.id }}</span>
                    <CollapsibleCard
                        icon="i-lucide-message-square-text"
                        :title="resolveDraftCard(card).title"
                        :status="resolveDraftCard(card).cardStatus"
                        class="fb-draft-card"
                        :class="{'is-missing': resolveDraftCard(card).kind === 'missing'}"
                    >
                        <template #actions>
                            <div class="fb-draft-card__actions">
                                <Button
                                    v-if="resolveDraftCard(card).kind === 'draft'"
                                    size="xs"
                                    variant="secondary"
                                    data-card-review
                                    @click="activateDraftCard(card)"
                                >{{ t.cards.review }}</Button>
                                <Button
                                    v-else-if="resolveDraftCard(card).kind === 'pending'"
                                    size="xs"
                                    variant="ghost"
                                    data-card-open-pending
                                    @click="activateDraftCard(card)"
                                >{{ t.cards.pending }}</Button>
                                <Button
                                    v-else-if="resolveDraftCard(card).kind === 'sent'"
                                    size="xs"
                                    variant="ghost"
                                    data-card-open-sent
                                    @click="activateDraftCard(card)"
                                >{{ t.cards.sent }}</Button>
                                <Badge v-else-if="resolveDraftCard(card).kind === 'missing'" tone="neutral" variant="soft" size="sm">
                                    {{ t.cards.missing }}
                                </Badge>
                                <Badge v-else tone="danger" variant="soft" size="sm">
                                    {{ t.cards.failed }}
                                </Badge>
                            </div>
                        </template>

                        <p class="fb-draft-card__excerpt" :class="{'is-error': resolveDraftCard(card).kind === 'error'}">
                            {{ resolveDraftCard(card).body }}
                        </p>
                    </CollapsibleCard>
                </div>
            </div>
        </section>

        <section v-if="section === 'all' || section === 'issue'" class="fb-cards__section">
            <h3 class="fb-cards__heading">{{ t.cards.issueHeading }}</h3>
            <div class="fb-cards__stack">
                <div v-for="row in issueRows" :key="row.id" class="fb-cards__case" :data-issue-row="row.id">
                    <span class="fb-cards__caption">{{ t.cards.stateLabels[row.id] ?? row.id }}</span>
                    <CollapsibleRow
                        icon="i-lucide-flag"
                        :label="t.cards.reportLine"
                        :detail="row.errorCode !== undefined ? row.errorCode : ''"
                        :status="row.errorCode !== undefined ? 'error' : 'done'"
                        :expanded="Boolean(expandedMap[row.id])"
                        @update:expanded="(value: boolean) => (expandedMap[row.id] = value)"
                    >
                        <dl v-if="row.errorCode === undefined" class="fb-issue-detail">
                            <div class="fb-issue-detail__row">
                                <dt>{{ t.cards.reportTool }}</dt>
                                <dd><code>{{ row.tool }}</code></dd>
                            </div>
                            <div class="fb-issue-detail__row">
                                <dt>{{ t.cards.reportIssue }}</dt>
                                <dd>{{ row.issue }}</dd>
                            </div>
                        </dl>
                        <p v-else class="fb-issue-detail__error">{{ row.errorMessage }}</p>
                    </CollapsibleRow>
                </div>
            </div>
        </section>
    </div>
</template>

<style scoped>
.fb-cards {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
    width: 100%;
    max-width: 560px;
}

.fb-cards__section {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
}

.fb-cards__heading {
    margin: 0;
    padding-bottom: var(--space-2);
    border-bottom: var(--border-w) solid var(--divider);
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    color: var(--text-secondary);
}

.fb-cards__stack {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
}

.fb-cards__case {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
}

.fb-cards__caption {
    font-size: var(--text-2xs);
    color: var(--text-muted);
}

.fb-draft-card__actions {
    display: inline-flex;
    align-items: center;
    justify-content: flex-end;
}

/* 同列表内五张卡片的正文区统一两行高，避免状态切换时高度跳动。 */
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
}

.fb-draft-card__excerpt.is-error {
    color: var(--status-danger);
}

.fb-draft-card.is-missing {
    opacity: 0.72;
}

.fb-issue-detail {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    margin: 0;
    padding: var(--space-1) 0;
    font-size: var(--text-xs);
    line-height: 1.5;
}

.fb-issue-detail__row {
    display: grid;
    grid-template-columns: 56px minmax(0, 1fr);
    gap: var(--space-2);
}

.fb-issue-detail__row dt {
    color: var(--text-muted);
}

.fb-issue-detail__row dd {
    margin: 0;
    min-width: 0;
    color: var(--text-secondary);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
}

.fb-issue-detail__row code {
    font-family: var(--font-mono);
    color: var(--text-main);
}

.fb-issue-detail__error {
    margin: 0;
    padding: var(--space-1) 0;
    font-size: var(--text-xs);
    color: var(--status-danger);
}
</style>
