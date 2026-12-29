<script setup lang="ts">
/**
 * “Agent 遇到的问题”页签（同名 .md；docs/specs/feedback/issue-reports.md 输出 7、8、9、10）：发送设置的现状（设置还没回答而有待发的报告
 * 时是询问页）加上报告列表。数据与动作都在外壳注入的 `IssuesStore`，这里不碰远程。
 * 单份删除不确认；全部清空先弹 `AlertDialog`。
 */
import {AlertDialog, Badge, Button, EmptyState, Spinner} from "@notnotype/nb-ui/components";
import type {BadgeTone} from "@notnotype/nb-ui/components";
import {useText} from "@notnotype/nb-ui/text-port";
import {computed, ref, useId} from "vue";

import type {IssueView} from "../../shared/issues";
import {formatMoment} from "../format";
import {ISSUE_REASON_KEY} from "../issues";
import {useIssuesStore} from "../session-context";
import {useFeedbackText} from "../text";

const store = useIssuesStore();
const text = useFeedbackText();
const port = useText();

const reasonId = `${useId()}-issues-reason`;
const listHeadingId = useId();
const reports = store.reports;
const status = store.status;
/** 第一份列表读到之前是读取中，读不到是失败（重试）；读到之后断线仍画旧的列表。 */
const loadState = computed<"loading" | "failed" | "ready">(() => (store.loaded.value ? "ready" : store.disconnected.value ? "failed" : "loading"));
const pending = store.pending;

const STATUS_TONE: Record<IssueView["status"], BadgeTone> = {pending: "warning", sent: "success", never: "neutral", rejected: "danger"};

/** 设置没回答、有待发的报告：询问页，让用户在看着这些报告的时候回答。 */
const inquiring = computed(() => status.value !== null && status.value.setting === null && pending.value.length > 0);
const blocked = computed(() => status.value?.blocked ?? null);
const reason = computed(() => (blocked.value === null ? "" : text(ISSUE_REASON_KEY[blocked.value])));
const settingLabel = computed(() => {
    const setting = status.value?.setting ?? null;
    return setting === null ? "" : text(`window.issues.setting.${setting}`);
});
const settingAttr = computed(() => status.value === null ? undefined : (status.value.setting ?? "unasked"));
/** 顶部块的两种画法各有各的 key：互换时淡变。 */
const topKey = computed(() => (inquiring.value ? "inquiry" : "status"));
const topVisible = computed(() => status.value !== null && (inquiring.value || settingLabel.value !== "" || reason.value !== "" || reports.value.length > 0));

/** 简述里的占位（`<path>`、`<url>` 这类）画成等宽小块。 */
const PLACEHOLDER = /(<(?:state|tmp|project|user|email|path|url|secret|引文)>)/u;
function segmentsOf(issue: string): ReadonlyArray<{readonly text: string; readonly code: boolean}> {
    return issue.split(PLACEHOLDER).filter((part) => part !== "").map((part) => ({text: part, code: PLACEHOLDER.test(part)}));
}

function environmentLine(report: IssueView): string {
    const {appVersion, channel, form, os, locale} = report.environment;
    return [appVersion, text(`environment.channels.${channel}`), text(`environment.forms.${form}`), text(`environment.oses.${os}`), text(`environment.locales.${locale}`)].join(" · ");
}

function hasStructuredDetails(report: IssueView): boolean {
    return report.expected !== undefined || report.steps !== undefined || (report.recentErrors !== undefined && report.recentErrors.length > 0);
}

function formatAge(ageSec: number): string {
    if (ageSec < 60) return text("window.issues.age.seconds", {count: ageSec});
    if (ageSec < 3600) return text("window.issues.age.minutes", {count: Math.floor(ageSec / 60)});
    return text("window.issues.age.hours", {count: Math.floor(ageSec / 3600)});
}

const answer = (value: "auto" | "never"): void => void store.answer(value);
const remove = (reportId: string): void => void store.remove(reportId);

const clearOpen = ref(false);
/** 弹出确认时的份数：确认框开着期间列表变了，标题不跟着跳。 */
const clearCount = ref(0);
function requestClear(): void {
    clearCount.value = reports.value.length;
    clearOpen.value = true;
}
const confirmClear = (): void => void store.clear();
</script>

<template>
    <div class="fb-issues" data-feedback-issues-tab>
        <Transition name="fb-fade" mode="out-in">
            <section v-if="inquiring" :key="topKey" class="fb-issues__block" :data-feedback-issue-setting="settingAttr">
                <p class="fb-issues__prompt">{{ text("window.issues.promptHeading") }}</p>
                <p v-if="blocked !== null" :id="reasonId" class="fb-issues__reason" :data-feedback-issue-block="blocked">{{ reason }}</p>
                <div class="fb-issues__actions">
                    <div class="fb-issues__choices">
                        <!-- 顺序同设置页的发送设置行与 Spec（issue-reports.md 输出 8、9）：自动发送在前。 -->
                        <Button size="sm" variant="secondary" :disabled="blocked !== null" :aria-describedby="blocked !== null ? reasonId : undefined" data-feedback-issue-choice="auto" @click="answer('auto')">{{ text("issues.autoSend") }}</Button>
                        <Button size="sm" variant="secondary" :disabled="blocked !== null" :aria-describedby="blocked !== null ? reasonId : undefined" data-feedback-issue-choice="never" @click="answer('never')">{{ text("issues.neverSend") }}</Button>
                    </div>
                    <Button v-if="reports.length > 0" class="fb-issues__clear" size="xs" variant="ghost" data-feedback-issue-clear @click="requestClear">{{ text("window.issues.clearAll") }}</Button>
                </div>
            </section>
            <div v-else-if="topVisible" :key="topKey" class="fb-issues__block fb-issues__block--row" :data-feedback-issue-setting="settingAttr">
                <div class="fb-issues__setting">
                    <span v-if="settingLabel !== ''" class="fb-issues__setting-text">{{ settingLabel }}</span>
                    <span v-if="blocked !== null" class="fb-issues__reason fb-issues__reason--inline" :data-feedback-issue-block="blocked">{{ reason }}</span>
                </div>
                <Button v-if="reports.length > 0" class="fb-issues__clear" size="xs" variant="ghost" data-feedback-issue-clear @click="requestClear">{{ text("window.issues.clearAll") }}</Button>
            </div>
        </Transition>

        <div v-if="loadState !== 'ready'" class="fb-issues__empty" :data-feedback-load-state="loadState">
            <EmptyState v-if="loadState === 'loading'" role="status" :title="text('window.issues.loading')">
                <template #icon><Spinner size="sm" :label="text('window.issues.loading')" /></template>
            </EmptyState>
            <EmptyState v-else role="alert" icon-class="i-lucide-cloud-off" :title="text('window.issues.failedTitle')">
                <template #action>
                    <Button variant="secondary" data-feedback-retry @click="store.retry()">{{ text("window.retry") }}</Button>
                </template>
            </EmptyState>
        </div>
        <div v-else-if="reports.length === 0" class="fb-issues__empty">
            <EmptyState icon-class="i-lucide-flag" :title="text('window.issues.emptyTitle')" />
        </div>
        <section v-else-if="reports.length > 0" class="fb-list-group">
            <header class="fb-list-group__header">
                <h3 :id="listHeadingId" class="fb-list-group__title">{{ text("window.issues.listHeading") }}</h3>
            </header>
            <div role="list" :aria-labelledby="listHeadingId">
                <TransitionGroup name="fb-row" tag="div">
                    <div
                        v-for="report in reports"
                        :key="report.reportId"
                        class="fb-list-row fb-list-row--bleed fb-list-row--divider"
                        role="listitem"
                        :data-feedback-issue="report.reportId"
                        :data-status="report.status"
                    >
                        <div class="fb-list-row__main">
                            <span class="fb-list-row__title">
                                <span class="fb-issue-head">
                                    <code class="fb-issue-tool">{{ report.tool }}</code>
                                    <span v-if="report.category !== undefined" class="fb-issue-category" data-feedback-issue-category>{{ text(`window.issues.categories.${report.category}`) }}</span>
                                    <code v-if="report.errorCode !== undefined" class="fb-issue-error-code" data-feedback-issue-error-code>{{ report.errorCode }}</code>
                                    <Badge :tone="STATUS_TONE[report.status]" variant="soft" size="sm">{{ text(`window.issues.statuses.${report.status}`) }}</Badge>
                                </span>
                            </span>
                            <span class="fb-list-row__subtitle">
                                <span class="fb-issue-detail">
                                    <span v-if="report.redactionFailed" class="fb-issue-message fb-issue-message--empty" data-feedback-issue-redact-failed>{{ text("window.issues.redactFailed") }}</span>
                                    <template v-else>
                                        <span class="fb-issue-message">
                                            <template v-for="(part, index) in segmentsOf(report.issue)" :key="index">
                                                <code v-if="part.code" class="fb-inline-code">{{ part.text }}</code>
                                                <template v-else>{{ part.text }}</template>
                                            </template>
                                        </span>
                                        <dl v-if="hasStructuredDetails(report)" class="fb-issue-fields" data-feedback-issue-fields>
                                            <div v-if="report.expected !== undefined" class="fb-issue-field">
                                                <dt class="fb-issue-field__label">{{ text("window.issues.fields.expected") }}</dt>
                                                <dd class="fb-issue-field__value" data-feedback-issue-expected>
                                                    <template v-for="(part, index) in segmentsOf(report.expected)" :key="index">
                                                        <code v-if="part.code" class="fb-inline-code">{{ part.text }}</code>
                                                        <template v-else>{{ part.text }}</template>
                                                    </template>
                                                </dd>
                                            </div>
                                            <div v-if="report.steps !== undefined" class="fb-issue-field">
                                                <dt class="fb-issue-field__label">{{ text("window.issues.fields.steps") }}</dt>
                                                <dd class="fb-issue-field__value" data-feedback-issue-steps>
                                                    <template v-for="(part, index) in segmentsOf(report.steps)" :key="index">
                                                        <code v-if="part.code" class="fb-inline-code">{{ part.text }}</code>
                                                        <template v-else>{{ part.text }}</template>
                                                    </template>
                                                </dd>
                                            </div>
                                            <div v-if="report.recentErrors !== undefined && report.recentErrors.length > 0" class="fb-issue-field">
                                                <dt class="fb-issue-field__label">{{ text("window.issues.fields.recentErrors") }}</dt>
                                                <dd class="fb-issue-field__value" data-feedback-issue-recent-errors>
                                                    <ul class="fb-issue-recent-list">
                                                        <li v-for="(item, index) in report.recentErrors" :key="index" class="fb-issue-recent-item">
                                                            <code class="fb-inline-code">{{ item.tool }}</code>
                                                            <code class="fb-inline-code">{{ item.code }}</code>
                                                            <span class="fb-issue-recent-age">{{ formatAge(item.ageSec) }}</span>
                                                        </li>
                                                    </ul>
                                                </dd>
                                            </div>
                                        </dl>
                                    </template>
                                    <span class="fb-issue-env">{{ environmentLine(report) }}</span>
                                </span>
                            </span>
                        </div>
                        <div class="fb-list-row__side">
                            <span class="fb-list-row__meta">{{ formatMoment(report.at, port.locale.value) }}</span>
                            <span class="fb-list-row__actions">
                                <Button size="xs" variant="ghost" class="fb-issues__danger" :aria-label="text('window.issues.deleteOne')" data-feedback-issue-delete @click="remove(report.reportId)">{{ text("window.issues.delete") }}</Button>
                            </span>
                        </div>
                    </div>
                </TransitionGroup>
            </div>
        </section>

        <AlertDialog
            v-model:open="clearOpen"
            tone="danger"
            :title="text('window.confirms.clearIssuesTitle', {count: clearCount})"
            :description="text('window.confirms.clearIssuesDescription')"
            :cancel-label="text('window.confirms.cancel')"
            :confirm-label="text('window.confirms.clearIssuesConfirm')"
            @confirm="confirmClear"
        />
    </div>
</template>

<style scoped>
.fb-issues {
    display: flex;
    flex: 1 0 auto;
    flex-direction: column;
    gap: var(--space-6);
    min-width: 0;
    padding: var(--space-6) var(--fb-pad-x) var(--space-7);
}

.fb-issues__block {
    padding: var(--space-5) var(--space-6);
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-control);
    background: var(--strip-surface);
}

.fb-issues__block--row {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3) var(--space-4);
    padding-block: var(--space-4);
}

.fb-issues__prompt {
    margin: 0;
    color: var(--text-main);
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
}

.fb-issues__reason {
    margin: var(--space-2) 0 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
}

.fb-issues__reason--inline {
    margin: 0;
}

.fb-issues__actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3) var(--space-4);
    margin-top: var(--space-5);
}

.fb-issues__choices {
    display: grid;
    grid-auto-columns: minmax(max-content, 1fr);
    grid-auto-flow: column;
    gap: var(--space-3);
}

.fb-issues__setting {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-2) var(--space-4);
    min-width: 0;
}

.fb-issues__setting-text {
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
}

.fb-issues__clear {
    margin-left: auto;
}

.fb-issues__clear,
.fb-issues__danger {
    color: var(--status-danger);
}

.fb-issues__empty {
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

.fb-issue-head {
    display: inline-flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-3);
}

.fb-issue-tool {
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    overflow-wrap: anywhere;
    user-select: text;
}

.fb-issue-category {
    color: var(--text-secondary);
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
}

.fb-issue-error-code {
    padding: 0 var(--space-2);
    border-radius: var(--radius-inline);
    background: var(--strip-surface);
    color: var(--status-danger);
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    overflow-wrap: anywhere;
    user-select: text;
}

.fb-issue-detail {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    width: 100%;
    min-width: 0;
}

.fb-issue-message {
    color: var(--text-main);
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    user-select: text;
}

.fb-issue-message--empty {
    color: var(--text-muted);
    user-select: none;
}

.fb-issue-fields {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    margin: var(--space-1) 0 0;
    padding-top: var(--space-2);
    border-top: var(--border-w, 1px) solid var(--divider);
    min-width: 0;
}

.fb-issue-field {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    min-width: 0;
}

.fb-issue-field__label {
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    line-height: var(--leading-ui);
}

.fb-issue-field__value {
    margin: 0;
    color: var(--text-secondary);
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    user-select: text;
}

.fb-issue-recent-list {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
    margin: 0;
    padding: 0;
    list-style: none;
}

.fb-issue-recent-item {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: var(--space-2);
    min-width: 0;
}

.fb-issue-recent-age {
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
}

.fb-inline-code {
    padding: 0 var(--space-2);
    border-radius: var(--radius-inline);
    background: var(--strip-surface);
    color: var(--text-secondary);
    font-family: var(--font-mono);
    font-size: var(--text-xs);
}

.fb-issue-env {
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    overflow-wrap: anywhere;
}

@container (max-width: 390px) {
    .fb-issues__choices {
        display: flex;
        flex: 1 0 100%;
        flex-wrap: wrap;
    }
}

.fb-fade-enter-active,
.fb-fade-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.fb-fade-enter-from,
.fb-fade-leave-to {
    opacity: 0;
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
