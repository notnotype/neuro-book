<script setup lang="ts">
/**
 * 反馈主浮动窗口原型（同名 .md；w00053 t11 第 1 轮）。
 * 单栏非模态 FloatingWindow，顶部用 Tabs 切四个去处：写反馈、草稿、已发送、Agent 遇到的问题。
 * 窗口本身不持有存储真相，所有写入事件交由宿主调用 model.ts 纯函数推进。
 */
import {
    AlertDialog,
    Badge,
    Button,
    Checkbox,
    CodeBlock,
    Collapsible,
    DropdownMenu,
    EmptyState,
    Field,
    FloatingWindow,
    IconButton,
    Input,
    SegmentedControl,
    Tabs,
    Textarea,
} from "@notnotype/nb-ui/components";
import type {
    BadgeTone,
    CodeBlockLine,
    DropdownMenuItemData,
    SegmentedControlOption,
    SegmentedControlValue,
    TabsItem,
} from "@notnotype/nb-ui/components";
import {computed, nextTick, ref, useId, watch} from "vue";

import {copyOf, formatTimestamp} from "./copy";
import {
    BODY_MAX_CODE_POINTS,
    CONTACT_MAX_CODE_POINTS,
    FEEDBACK_CATEGORIES,
    FEEDBACK_MESSAGE_PATH,
    PENDING_FEEDBACK_LIMIT,
    SENT_FEEDBACK_LIMIT,
    TITLE_MAX_CODE_POINTS,
    USER_DRAFT_CREATE_LIMIT,
    buildPreviewPayload,
    countCodePoints,
    countDraftsByOwner,
    formatPreviewJson,
    validateDraftForNext,
    type DraftFieldName,
    type DraftPatch,
    type FeedbackCategory,
    type FeedbackDraft,
    type FeedbackLocale,
    type FeedbackStoreState,
    type FeedbackTab,
    type IssuePrerequisite,
    type IssueReportStatus,
    type NetworkPrerequisite,
} from "./model";

export type ComposeStep = "edit" | "preview" | "result-recorded" | "result-uncertain";

type PendingConfirm =
    | {readonly kind: "abandon"; readonly messageId: string}
    | {readonly kind: "delete-draft"; readonly draftId: string}
    | {readonly kind: "delete-sent"; readonly messageId: string}
    | {readonly kind: "clear-issues"; readonly count: number};

const WINDOW_HEIGHT = 680;

defineOptions({inheritAttrs: false});

const props = withDefaults(defineProps<{
    state: FeedbackStoreState;
    activeTab: FeedbackTab;
    activeDraftId: string | null;
    /** 编辑器最后同步到的版本号，与 state 里草稿版本不同时进入冲突态。 */
    loadedDraftVersion: number | null;
    composeStep: ComposeStep;
    /** 进入预览步时记下的草稿版本；点发送时交回宿主校验。 */
    previewVersion: number | null;
    previewVersionChanged: boolean;
    /** 本次会话中刚从 Agent 归为用户的一份草稿 id，用于在状态轨简短标明。 */
    claimedDraftId: string | null;
    resultTitle: string;
    highlightedId: string | null;
    submitting: boolean;
    network: NetworkPrerequisite;
    issuePrerequisite: IssuePrerequisite;
    focusBodyOnOpen?: boolean;
    locale?: FeedbackLocale;
}>(), {
    focusBodyOnOpen: false,
    locale: "zh-CN",
});

const open = defineModel<boolean>("open", {required: true});

const emit = defineEmits<{
    (event: "update:activeTab", tab: FeedbackTab): void;
    (event: "create-draft"): void;
    (event: "open-draft", draftId: string): void;
    (event: "edit-draft", draftId: string, patch: DraftPatch): void;
    (event: "reload-draft", draftId: string): void;
    (event: "delete-draft", draftId: string): void;
    (event: "enter-preview"): void;
    (event: "leave-preview"): void;
    (event: "send-draft"): void;
    (event: "cancel-pending", messageId: string): void;
    (event: "abandon-pending", messageId: string): void;
    (event: "delete-sent", messageId: string): void;
    (event: "answer-issues", choice: "auto" | "never"): void;
    (event: "delete-issue", reportId: string): void;
    (event: "clear-issues"): void;
    (event: "closed"): void;
}>();

const t = computed(() => copyOf(props.locale));
const baseId = useId();
const scrollEl = ref<HTMLElement | null>(null);
const attemptedNext = ref(false);
const stepDirection = ref<"forward" | "back">("forward");
const confirmOpen = ref(false);
const pendingConfirm = ref<PendingConfirm | null>(null);
let pendingFocusSelector: string | null = null;

const stepOrder: Record<ComposeStep, number> = {
    edit: 0,
    preview: 1,
    "result-recorded": 2,
    "result-uncertain": 2,
};

watch(
    () => props.composeStep,
    (next, prev) => {
        stepDirection.value = stepOrder[next] >= stepOrder[prev] ? "forward" : "back";
        if (next !== "edit") attemptedNext.value = false;
        if (scrollEl.value !== null) scrollEl.value.scrollTop = 0;
        void nextTick(flushPendingFocus);
    },
);

watch(
    () => props.activeTab,
    () => {
        if (scrollEl.value !== null) scrollEl.value.scrollTop = 0;
        void nextTick(flushPendingFocus);
    },
);

watch(
    () => props.activeDraftId,
    () => {
        attemptedNext.value = false;
    },
);

const draftCounts = computed(() => countDraftsByOwner(props.state));
const userDraftsFull = computed(() => draftCounts.value.user >= USER_DRAFT_CREATE_LIMIT);
const pendingCount = computed(() => props.state.messages.pending.length);
const pendingFull = computed(() => pendingCount.value >= PENDING_FEEDBACK_LIMIT);
const totalDraftTabCount = computed(() => props.state.messages.drafts.length + pendingCount.value);

const activeDraft = computed<FeedbackDraft | null>(() =>
    props.activeDraftId === null
        ? null
        : (props.state.messages.drafts.find((item) => item.id === props.activeDraftId) ?? null),
);

const hasConflict = computed(
    () =>
        activeDraft.value !== null &&
        props.loadedDraftVersion !== null &&
        activeDraft.value.version !== props.loadedDraftVersion,
);

const tabItems = computed<TabsItem[]>(() => [
    {value: "compose", label: t.value.tabs.compose, id: `${baseId}-tab-compose`, controls: `${baseId}-panel-compose`, disabled: props.submitting},
    {value: "drafts", label: t.value.tabs.drafts, count: totalDraftTabCount.value, id: `${baseId}-tab-drafts`, controls: `${baseId}-panel-drafts`, disabled: props.submitting},
    {value: "sent", label: t.value.tabs.sent, count: props.state.messages.sent.length, id: `${baseId}-tab-sent`, controls: `${baseId}-panel-sent`, disabled: props.submitting},
    {value: "issues", label: t.value.tabs.issues, count: props.state.issueReports.reports.length, id: `${baseId}-tab-issues`, controls: `${baseId}-panel-issues`, disabled: props.submitting},
]);

const categoryOptions = computed<SegmentedControlOption[]>(() =>
    FEEDBACK_CATEGORIES.map((value) => ({value, label: t.value.categories[value]})),
);

const validation = computed(() => (activeDraft.value === null ? null : validateDraftForNext(activeDraft.value)));

const titleCount = computed(() => (activeDraft.value === null ? 0 : countCodePoints(activeDraft.value.title.trim())));
const bodyCount = computed(() => (activeDraft.value === null ? 0 : countCodePoints(activeDraft.value.body.trim())));
const contactCount = computed(() => (activeDraft.value === null ? 0 : countCodePoints(activeDraft.value.contact.trim())));

function fieldErrorText(field: DraftFieldName): string {
    if (validation.value === null) return "";
    const issue = validation.value.errors[field];
    if (issue === null) return "";
    if (!attemptedNext.value && issue === "required") return "";
    return t.value.validation(field, issue);
}

const titleErrorText = computed(() => fieldErrorText("title"));
const bodyErrorText = computed(() => fieldErrorText("body"));
const contactErrorText = computed(() => fieldErrorText("contact"));

const composeMeta = computed<{readonly key: string; readonly tone: "muted" | "danger" | "accent"; readonly text: string}>(() => {
    const draft = activeDraft.value;
    if (draft === null) return {key: "empty", tone: "muted", text: ""};
    if (hasConflict.value) return {key: "conflict", tone: "danger", text: t.value.compose.conflictNotice};
    if (composeValidationError.value !== "") {
        return {key: `err-${composeValidationError.value}`, tone: "danger", text: composeValidationError.value};
    }
    if (draft.returnedReason === "payload_too_large") return {key: "too-large", tone: "danger", text: t.value.compose.returnedTooLarge};
    if (draft.returnedReason === "invalid_message") return {key: "invalid", tone: "danger", text: t.value.compose.returnedInvalid};
    if (draft.owner === "agent") return {key: `agent-${draft.version}`, tone: "accent", text: t.value.compose.agentUnclaimed(draft.version)};
    if (props.claimedDraftId === draft.id) return {key: `claimed-${draft.version}`, tone: "muted", text: t.value.compose.claimedNotice(draft.version)};
    return {key: `saved-${draft.version}`, tone: "muted", text: t.value.compose.savedVersion(draft.version)};
});

const composeMenuItems = computed<DropdownMenuItemData[]>(() => [
    {id: "delete", label: t.value.compose.deleteDraft, iconClass: "i-lucide-trash-2", tone: "danger", disabled: props.submitting},
]);

const draftRowMenuItems = computed<DropdownMenuItemData[]>(() => [
    {id: "open", label: t.value.drafts.openDraft, iconClass: "i-lucide-pencil"},
    {id: "delete", label: t.value.drafts.deleteDraft, iconClass: "i-lucide-trash-2", tone: "danger"},
]);

const sentRowMenuItems = computed<DropdownMenuItemData[]>(() => [
    {id: "delete", label: t.value.sent.deleteLocal, iconClass: "i-lucide-trash-2", tone: "danger"},
]);

const previewPayload = computed(() =>
    activeDraft.value === null ? null : buildPreviewPayload(activeDraft.value, props.state.environment),
);

const previewRawLines = computed<CodeBlockLine[]>(() => {
    if (previewPayload.value === null) return [];
    const lines = formatPreviewJson(previewPayload.value).split("\n");
    const envStart = lines.findIndex((line) => line.startsWith("  \"environment\""));
    return lines.map((text, index) =>
        envStart >= 0 && index >= envStart && index < lines.length - 1 ? {text, tone: "added"} : {text},
    );
});

const environmentRows = computed(() => {
    const env = props.state.environment;
    return [
        {name: "appVersion", label: t.value.envLabels.appVersion, value: env.appVersion},
        {name: "channel", label: t.value.envLabels.channel, value: t.value.envValues.channels[env.channel]},
        {name: "form", label: t.value.envLabels.form, value: t.value.envValues.forms[env.form]},
        {name: "os", label: t.value.envLabels.os, value: t.value.envValues.oses[env.os]},
        {name: "locale", label: t.value.envLabels.locale, value: t.value.envValues.locales[env.locale]},
    ];
});

const previewGate = computed<{readonly key: string; readonly tone: "danger" | "warning"; readonly text: string; readonly linkPending: boolean} | null>(() => {
    if (props.network !== "ok") {
        return {key: `net-${props.network}`, tone: "warning", text: t.value.networkReasons[props.network], linkPending: false};
    }
    if (pendingFull.value) {
        return {key: "pending-full", tone: "warning", text: t.value.preview.pendingFull, linkPending: true};
    }
    if (props.previewVersionChanged) {
        return {key: "version-changed", tone: "danger", text: t.value.preview.versionChanged, linkPending: false};
    }
    return null;
});

const sendDisabled = computed(
    () => activeDraft.value === null || props.submitting || props.network !== "ok" || pendingFull.value,
);

/** 编辑步首条需展示的校验文字，统一渲染在正文顶部固定状态槽，宽窄屏一致且不与预览区重复。 */
const composeValidationError = computed(() => {
    if (props.activeTab !== "compose" || props.composeStep !== "edit" || activeDraft.value === null) return "";
    if (validation.value === null || validation.value.firstField === null || validation.value.firstIssue === null) return "";
    if (!attemptedNext.value && validation.value.firstIssue === "required") return "";
    return t.value.validation(validation.value.firstField, validation.value.firstIssue);
});

const orderedReports = computed(() => {
    const reports = [...props.state.issueReports.reports];
    if (props.state.issueReports.setting === "unasked") {
        reports.sort((a, b) => Number(b.status === "pending") - Number(a.status === "pending"));
    }
    return reports;
});

const pendingIssueCount = computed(
    () => props.state.issueReports.reports.filter((report) => report.status === "pending").length,
);

const issueStatusTone: Record<IssueReportStatus, BadgeTone> = {
    pending: "warning",
    sent: "success",
    disabled: "neutral",
    rejected: "danger",
};

const confirmCopy = computed(() => {
    const target = pendingConfirm.value;
    if (target === null) return {title: "", description: "", confirmLabel: t.value.confirms.deleteDraftConfirm};
    if (target.kind === "abandon") {
        return {title: t.value.confirms.abandonTitle, description: t.value.confirms.abandonDescription, confirmLabel: t.value.confirms.abandonConfirm};
    }
    if (target.kind === "delete-draft") {
        return {title: t.value.confirms.deleteDraftTitle, description: t.value.confirms.deleteDraftDescription, confirmLabel: t.value.confirms.deleteDraftConfirm};
    }
    if (target.kind === "delete-sent") {
        return {title: t.value.confirms.deleteSentTitle, description: t.value.confirms.deleteSentDescription, confirmLabel: t.value.confirms.deleteSentConfirm};
    }
    return {
        title: t.value.confirms.clearIssuesTitle(target.count),
        description: t.value.confirms.clearIssuesDescription,
        confirmLabel: t.value.confirms.clearIssuesConfirm,
    };
});

function flushPendingFocus(): void {
    if (pendingFocusSelector === null || scrollEl.value === null) return;
    const element = scrollEl.value.querySelector<HTMLElement>(pendingFocusSelector);
    if (element === null) return;
    element.focus();
    pendingFocusSelector = null;
}

function focusField(selector: string): void {
    pendingFocusSelector = selector;
    void nextTick(flushPendingFocus);
}

function selectTab(value: string): void {
    if (value === "compose" || value === "drafts" || value === "sent" || value === "issues") {
        emit("update:activeTab", value);
    }
}

function requestNewDraft(): void {
    emit("create-draft");
    focusField("[data-feedback-body]");
}

function patchActive(patch: DraftPatch): void {
    if (activeDraft.value === null || hasConflict.value || props.submitting) return;
    emit("edit-draft", activeDraft.value.id, patch);
}

function onCategoryChange(value: SegmentedControlValue): void {
    if (value === "problem" || value === "suggestion" || value === "other") {
        patchActive({category: value as FeedbackCategory});
    }
}

function requestNext(): void {
    if (activeDraft.value === null || hasConflict.value) return;
    const check = validateDraftForNext(activeDraft.value);
    if (!check.valid) {
        attemptedNext.value = true;
        const selectorMap: Record<DraftFieldName, string> = {
            title: "[data-feedback-title]",
            body: "[data-feedback-body]",
            contact: "[data-feedback-contact]",
        };
        if (check.firstField !== null) focusField(selectorMap[check.firstField]);
        return;
    }
    attemptedNext.value = false;
    emit("enter-preview");
}

function requestDeleteDraft(draft: FeedbackDraft): void {
    const isBlank =
        draft.title.trim() === "" &&
        draft.body.trim() === "" &&
        draft.contact.trim() === "" &&
        !draft.includeEnvironment;
    if (isBlank) {
        emit("delete-draft", draft.id);
        return;
    }
    pendingConfirm.value = {kind: "delete-draft", draftId: draft.id};
    confirmOpen.value = true;
}

function onComposeMenuSelect(id: string): void {
    if (id === "delete" && activeDraft.value !== null) {
        requestDeleteDraft(activeDraft.value);
    }
}

function onDraftRowMenuSelect(draft: FeedbackDraft, id: string): void {
    if (id === "open") {
        emit("open-draft", draft.id);
    } else if (id === "delete") {
        requestDeleteDraft(draft);
    }
}

function onSentRowMenuSelect(messageId: string, id: string): void {
    if (id === "delete") {
        pendingConfirm.value = {kind: "delete-sent", messageId};
        confirmOpen.value = true;
    }
}

function requestAbandonPending(messageId: string): void {
    pendingConfirm.value = {kind: "abandon", messageId};
    confirmOpen.value = true;
}

function requestClearIssues(): void {
    const count = props.state.issueReports.reports.length;
    if (count === 0) return;
    pendingConfirm.value = {kind: "clear-issues", count};
    confirmOpen.value = true;
}

function executeConfirm(): void {
    const target = pendingConfirm.value;
    pendingConfirm.value = null;
    if (target === null) return;
    if (target.kind === "abandon") emit("abandon-pending", target.messageId);
    else if (target.kind === "delete-draft") emit("delete-draft", target.draftId);
    else if (target.kind === "delete-sent") emit("delete-sent", target.messageId);
    else emit("clear-issues");
}

function cancelConfirm(): void {
    pendingConfirm.value = null;
}

function draftMetaText(draft: FeedbackDraft): string {
    const category = t.value.categories[draft.category];
    const source =
        draft.owner === "agent"
            ? (draft.sourceSessionTitle ?? t.value.drafts.deletedSession)
            : (draft.sourceSessionTitle ?? t.value.drafts.ownerUser);
    return `${category} · v${draft.version} · ${source}`;
}

function formatEnvSummary(report: FeedbackStoreState["issueReports"]["reports"][number]): string {
    const env = report.environment;
    return `${env.appVersion} · ${env.channel} · ${env.form} · ${env.os} · ${env.locale} · ${report.profile}`;
}
</script>

<template>
    <FloatingWindow
        v-bind="$attrs"
        v-model:open="open"
        size="md"
        :height="WINDOW_HEIGHT"
        :title="t.windowTitle"
        :closable="true"
        :dirty="false"
        :busy="submitting"
        :flush="true"
        :initial-focus="focusBodyOnOpen && activeTab === 'compose' && composeStep === 'edit' ? '[data-feedback-body]' : '[data-feedback-scroll]'"
        body-class="fb-win-body"
        class="fb-win-surface"
        data-feedback-window
        :data-active-tab="activeTab"
        :data-compose-step="composeStep"
        @closed="emit('closed')"
    >
        <template #header-extra>
            <Transition name="fb-fade" mode="out-in">
                <span v-if="activeTab === 'compose' && composeStep === 'preview'" key="preview" class="fb-win__header-note">
                    {{ t.preview.stepTag }}
                </span>
            </Transition>
        </template>

        <div class="fb-win__tabs" data-feedback-tabs>
            <Tabs
                :model-value="activeTab"
                :items="tabItems"
                :aria-label="t.tabsLabel"
                size="md"
                overflow="scroll"
                @update:model-value="selectTab"
            />
        </div>

        <div ref="scrollEl" class="fb-win__scroll" tabindex="-1" data-feedback-scroll>
            <Transition name="nb-ui-switch" mode="out-in" @after-enter="flushPendingFocus">
                <!-- 写反馈 -->
                <div
                    v-if="activeTab === 'compose'"
                    :id="`${baseId}-panel-compose`"
                    key="compose"
                    role="tabpanel"
                    :aria-labelledby="`${baseId}-tab-compose`"
                    class="fb-pane fb-pane--compose"
                >
                    <Transition :name="stepDirection === 'forward' ? 'fb-step-forward' : 'fb-step-back'" mode="out-in" @after-enter="flushPendingFocus">
                        <!-- 步骤 1：编辑 -->
                        <div v-if="composeStep === 'edit' && activeDraft !== null" :key="`edit-${activeDraft.id}`" class="fb-compose" data-compose-view="edit">
                            <div class="fb-compose__meta">
                                <Transition name="fb-fade" mode="out-in">
                                    <span
                                        :key="composeMeta.key"
                                        class="fb-compose__status"
                                        :class="`is-${composeMeta.tone}`"
                                        :role="composeMeta.tone === 'danger' ? 'alert' : 'status'"
                                        :title="composeMeta.text"
                                        data-compose-status
                                    >
                                        <span v-if="composeMeta.tone === 'danger'" class="i-lucide-circle-alert fb-compose__status-icon" aria-hidden="true" />
                                        <span class="truncate">{{ composeMeta.text }}</span>
                                    </span>
                                </Transition>
                                <div class="fb-compose__meta-actions">
                                    <Button
                                        v-if="hasConflict"
                                        size="xs"
                                        variant="secondary"
                                        data-feedback-reload
                                        @click="emit('reload-draft', activeDraft.id)"
                                    >{{ t.compose.reloadDraft }}</Button>
                                    <Button
                                        size="xs"
                                        variant="ghost"
                                        icon-class="i-lucide-plus"
                                        :disabled="submitting || userDraftsFull"
                                        :title="userDraftsFull ? t.compose.userLimitShort : undefined"
                                        data-feedback-new
                                        @click="requestNewDraft"
                                    >{{ t.compose.newDraft }}</Button>
                                    <DropdownMenu :items="composeMenuItems" align="end" @select="onComposeMenuSelect">
                                        <IconButton
                                            size="xs"
                                            icon-class="i-lucide-ellipsis"
                                            :aria-label="t.compose.moreActions"
                                            :disabled="submitting"
                                            data-feedback-more
                                        />
                                    </DropdownMenu>
                                </div>
                            </div>

                            <div class="fb-compose__fields">
                                <Field group :label="t.compose.categoryLabel" size="sm">
                                    <SegmentedControl
                                        :model-value="activeDraft.category"
                                        :options="categoryOptions"
                                        size="sm"
                                        :disabled="submitting || hasConflict"
                                        data-feedback-category
                                        @update:model-value="onCategoryChange"
                                    />
                                </Field>

                                <Field :label="t.compose.titleLabel" required size="sm" :error="titleErrorText">
                                    <template #label-extra>
                                        <span class="fb-counter" :class="{'is-over': titleCount > TITLE_MAX_CODE_POINTS}">
                                            {{ titleCount }} / {{ TITLE_MAX_CODE_POINTS }}
                                        </span>
                                    </template>
                                    <Input
                                        :model-value="activeDraft.title"
                                        :placeholder="t.compose.titlePlaceholder"
                                        :disabled="submitting || hasConflict"
                                        data-feedback-title
                                        @update:model-value="(value: string) => patchActive({title: value})"
                                    />
                                </Field>

                                <Field :label="t.compose.bodyLabel" required size="sm" :error="bodyErrorText">
                                    <template #label-extra>
                                        <span class="fb-counter" :class="{'is-over': bodyCount > BODY_MAX_CODE_POINTS}">
                                            {{ bodyCount }} / {{ BODY_MAX_CODE_POINTS }}
                                        </span>
                                    </template>
                                    <Textarea
                                        :model-value="activeDraft.body"
                                        :rows="5"
                                        :placeholder="t.compose.bodyPlaceholder"
                                        :disabled="submitting || hasConflict"
                                        data-feedback-body
                                        @update:model-value="(value: string) => patchActive({body: value})"
                                    />
                                </Field>

                                <Field :label="t.compose.contactLabel" size="sm" :description="t.compose.contactHint" :error="contactErrorText">
                                    <template #label-extra>
                                        <span class="fb-counter" :class="{'is-over': contactCount > CONTACT_MAX_CODE_POINTS}">
                                            {{ contactCount }} / {{ CONTACT_MAX_CODE_POINTS }}
                                        </span>
                                    </template>
                                    <Input
                                        :model-value="activeDraft.contact"
                                        :placeholder="t.compose.contactPlaceholder"
                                        :disabled="submitting || hasConflict"
                                        data-feedback-contact
                                        @update:model-value="(value: string) => patchActive({contact: value})"
                                    />
                                </Field>

                                <div class="fb-env-inline">
                                    <Checkbox
                                        :model-value="activeDraft.includeEnvironment"
                                        :label="t.compose.includeEnv"
                                        :disabled="submitting || hasConflict"
                                        data-feedback-compose-env
                                        @update:model-value="(value: boolean) => patchActive({includeEnvironment: value})"
                                    />
                                </div>
                            </div>
                        </div>

                        <!-- 步骤 1 空态（满 20 份或无当前草稿） -->
                        <div v-else-if="composeStep === 'edit'" key="edit-empty" class="fb-center-state" data-compose-view="empty">
                            <EmptyState
                                :icon-class="userDraftsFull ? 'i-lucide-file-warning' : 'i-lucide-message-square-plus'"
                                :title="userDraftsFull ? t.compose.fullTitle : t.compose.noActiveTitle"
                                :description="userDraftsFull ? t.compose.fullDescription : ''"
                            >
                                <template #action>
                                    <Button v-if="userDraftsFull" variant="secondary" @click="selectTab('drafts')">
                                        {{ t.compose.viewDrafts }}
                                    </Button>
                                    <Button v-else variant="primary" @click="requestNewDraft">
                                        {{ t.compose.noActiveAction }}
                                    </Button>
                                </template>
                            </EmptyState>
                        </div>

                        <!-- 步骤 2：预览将要发送的全文 -->
                        <div v-else-if="composeStep === 'preview' && activeDraft !== null" key="preview" class="fb-preview" data-compose-view="preview">
                            <dl class="fb-preview__meta" :aria-label="t.preview.summaryHeading">
                                <div class="fb-preview__meta-item">
                                    <dt>{{ t.compose.categoryLabel }}</dt>
                                    <dd>{{ t.categories[activeDraft.category] }}</dd>
                                </div>
                                <div class="fb-preview__meta-item">
                                    <dt>{{ t.compose.contactLabel }}</dt>
                                    <dd :class="{'is-empty': activeDraft.contact.trim() === ''}">
                                        {{ activeDraft.contact.trim() || t.preview.emptyContact }}
                                    </dd>
                                </div>
                            </dl>

                            <section class="fb-preview__env" data-feedback-env-box>
                                <Checkbox
                                    :model-value="activeDraft.includeEnvironment"
                                    :label="t.preview.includeEnv"
                                    :disabled="submitting"
                                    data-feedback-preview-env
                                    @update:model-value="(value: boolean) => patchActive({includeEnvironment: value})"
                                />
                                <Collapsible :open="activeDraft.includeEnvironment">
                                    <dl class="fb-preview__env-grid">
                                        <div v-for="row in environmentRows" :key="row.name">
                                            <dt>{{ row.label }}</dt>
                                            <dd>{{ row.value }}</dd>
                                        </div>
                                    </dl>
                                </Collapsible>
                            </section>

                            <p v-if="activeDraft.body.trim() !== ''" class="fb-preview__notice">{{ t.preview.notice }}</p>

                            <section class="fb-preview__block fb-preview__raw">
                                <h3 class="fb-preview__label">{{ t.preview.rawHeading }}</h3>
                                <CodeBlock :lines="previewRawLines" :label="`POST ${FEEDBACK_MESSAGE_PATH}`" data-feedback-raw />
                            </section>

                            <!-- 固定占高槽：展示联网不可用、待发满 5 份或预览期版本变化，不推动上方内容。 -->
                            <div class="fb-preview__gate" :role="previewGate?.tone === 'danger' ? 'alert' : 'status'" data-feedback-preview-gate>
                                <Transition name="fb-fade" mode="out-in">
                                    <div v-if="previewGate !== null" :key="previewGate.key" class="fb-preview__gate-inner" :class="`is-${previewGate.tone}`">
                                        <span class="i-lucide-circle-alert fb-compose__status-icon" aria-hidden="true" />
                                        <span class="fb-preview__gate-text">{{ previewGate.text }}</span>
                                        <Button
                                            v-if="previewGate.linkPending"
                                            variant="accent"
                                            size="xs"
                                            data-feedback-goto-pending
                                            @click="selectTab('drafts')"
                                        >{{ t.preview.viewPending }}</Button>
                                    </div>
                                </Transition>
                            </div>
                        </div>

                        <!-- 步骤 3：发送结果 -->
                        <div v-else :key="composeStep" class="fb-center-state" :data-compose-view="composeStep">
                            <div class="fb-result" role="status" aria-atomic="true">
                                <span
                                    class="fb-result__stamp"
                                    :class="composeStep === 'result-recorded' ? 'is-success' : 'is-warning'"
                                    aria-hidden="true"
                                >
                                    <span :class="composeStep === 'result-recorded' ? 'i-lucide-check' : 'i-lucide-clock-3'" />
                                </span>
                                <h2>{{ composeStep === "result-recorded" ? t.result.recorded : t.result.uncertain }}</h2>
                                <p>{{ resultTitle }}</p>
                            </div>
                        </div>
                    </Transition>
                </div>

                <!-- 草稿（含顶部的待发送分组） -->
                <div
                    v-else-if="activeTab === 'drafts'"
                    :id="`${baseId}-panel-drafts`"
                    key="drafts"
                    role="tabpanel"
                    :aria-labelledby="`${baseId}-tab-drafts`"
                    class="fb-pane"
                    data-tab-panel="drafts"
                >
                    <div v-if="state.messages.pending.length === 0 && state.messages.drafts.length === 0" class="fb-center-state">
                        <EmptyState icon-class="i-lucide-file-text" :title="t.drafts.emptyTitle">
                            <template #action>
                                <Button variant="primary" @click="requestNewDraft">{{ t.drafts.emptyAction }}</Button>
                            </template>
                        </EmptyState>
                    </div>
                    <div v-else class="fb-list-groups">
                        <Collapsible :open="state.messages.pending.length > 0">
                            <section class="fb-group fb-group--pending" data-pending-section>
                                <div class="fb-group__head">
                                    <h3 class="fb-group__title">{{ t.drafts.pendingHeading }}</h3>
                                    <span class="fb-group__count">{{ pendingCount }} / {{ PENDING_FEEDBACK_LIMIT }}</span>
                                </div>
                                <TransitionGroup name="fb-row" tag="ul" class="fb-rows">
                                    <li
                                        v-for="item in state.messages.pending"
                                        :key="item.messageId"
                                        class="fb-row fb-row--pending"
                                        :data-pending-id="item.messageId"
                                        :data-draft-ref="item.draftId"
                                        :data-request-sent="item.requestSent ? 'true' : 'false'"
                                        :data-highlighted="highlightedId === item.draftId || highlightedId === item.messageId ? '' : undefined"
                                    >
                                        <div class="fb-row__main">
                                            <span class="fb-row__title" :title="item.payload.title">{{ item.payload.title }}</span>
                                            <span class="fb-row__sub">
                                                {{ t.categories[item.payload.category] }} · {{ item.requestSent ? t.drafts.pendingSentMeta : t.drafts.pendingUnsentMeta }}
                                            </span>
                                        </div>
                                        <div class="fb-row__badge-col">
                                            <Badge tone="warning" variant="soft" size="sm">{{ t.drafts.pendingBadge }}</Badge>
                                        </div>
                                        <div class="fb-row__action-col">
                                            <Button
                                                v-if="!item.requestSent"
                                                size="xs"
                                                variant="secondary"
                                                data-pending-cancel
                                                @click="emit('cancel-pending', item.messageId)"
                                            >{{ t.drafts.cancelSend }}</Button>
                                            <Button
                                                v-else
                                                size="xs"
                                                variant="subtle"
                                                data-pending-abandon
                                                @click="requestAbandonPending(item.messageId)"
                                            >{{ t.drafts.abandonSend }}</Button>
                                        </div>
                                    </li>
                                </TransitionGroup>
                            </section>
                        </Collapsible>

                        <section class="fb-group" data-drafts-section>
                            <div class="fb-group__head">
                                <h3 class="fb-group__title">{{ t.drafts.draftsHeading }}</h3>
                                <span class="fb-group__count">{{ t.drafts.countSummary(draftCounts.user, draftCounts.agent) }}</span>
                                <Button
                                    class="fb-group__head-action"
                                    size="xs"
                                    variant="ghost"
                                    icon-class="i-lucide-plus"
                                    :disabled="userDraftsFull"
                                    :title="userDraftsFull ? t.compose.userLimitShort : undefined"
                                    data-drafts-new
                                    @click="requestNewDraft"
                                >{{ t.compose.newDraft }}</Button>
                            </div>
                            <TransitionGroup name="fb-row" tag="ul" class="fb-rows">
                                <li
                                    v-for="draft in state.messages.drafts"
                                    :key="draft.id"
                                    class="fb-row fb-row--draft"
                                    :data-draft-id="draft.id"
                                    :data-draft-owner="draft.owner"
                                    :data-highlighted="highlightedId === draft.id ? '' : undefined"
                                >
                                    <button
                                        type="button"
                                        class="fb-row__trigger nb-ui-focus-ring-inset"
                                        @click="emit('open-draft', draft.id)"
                                    >
                                        <span class="fb-row__title" :class="{'is-empty': draft.title.trim() === ''}" :title="draft.title.trim() || t.drafts.untitled">
                                            {{ draft.title.trim() || t.drafts.untitled }}
                                        </span>
                                        <span class="fb-row__sub">{{ draftMetaText(draft) }}</span>
                                    </button>
                                    <div class="fb-row__tag-col">
                                        <Badge v-if="draft.returnedReason !== null" tone="danger" variant="soft" size="sm">
                                            {{ t.drafts.needsEditBadge }}
                                        </Badge>
                                        <Badge v-else-if="draft.owner === 'agent'" tone="neutral" variant="outline" size="sm">
                                            {{ t.drafts.agentBadge }}
                                        </Badge>
                                    </div>
                                    <div class="fb-row__menu-col">
                                        <DropdownMenu :items="draftRowMenuItems" align="end" @select="(id: string) => onDraftRowMenuSelect(draft, id)">
                                            <IconButton size="xs" icon-class="i-lucide-ellipsis" :aria-label="t.drafts.rowActions" />
                                        </DropdownMenu>
                                    </div>
                                </li>
                            </TransitionGroup>
                        </section>
                    </div>
                </div>

                <!-- 已发送 -->
                <div
                    v-else-if="activeTab === 'sent'"
                    :id="`${baseId}-panel-sent`"
                    key="sent"
                    role="tabpanel"
                    :aria-labelledby="`${baseId}-tab-sent`"
                    class="fb-pane"
                    data-tab-panel="sent"
                >
                    <div v-if="state.messages.sent.length === 0" class="fb-center-state">
                        <EmptyState icon-class="i-lucide-send" :title="t.sent.emptyTitle">
                            <template #action>
                                <Button variant="secondary" :disabled="userDraftsFull" @click="requestNewDraft">
                                    {{ t.sent.emptyAction }}
                                </Button>
                            </template>
                        </EmptyState>
                    </div>
                    <section v-else class="fb-group">
                        <div class="fb-group__head">
                            <h3 class="fb-group__title">{{ t.sent.heading }}</h3>
                            <span class="fb-group__count">{{ state.messages.sent.length }} / {{ SENT_FEEDBACK_LIMIT }}</span>
                        </div>
                        <TransitionGroup name="fb-row" tag="ul" class="fb-rows">
                            <li
                                v-for="item in state.messages.sent"
                                :key="item.messageId"
                                class="fb-row fb-row--sent"
                                :data-sent-id="item.messageId"
                                :data-draft-ref="item.draftId"
                                :data-highlighted="highlightedId === item.draftId || highlightedId === item.messageId ? '' : undefined"
                            >
                                <div class="fb-row__main">
                                    <span class="fb-row__title" :title="item.title">{{ item.title }}</span>
                                    <span class="fb-row__sub">{{ t.categories[item.category] }} · {{ item.draftId }}</span>
                                </div>
                                <span class="fb-row__date">{{ item.sentDate }}</span>
                                <div class="fb-row__menu-col">
                                    <DropdownMenu :items="sentRowMenuItems" align="end" @select="(id: string) => onSentRowMenuSelect(item.messageId, id)">
                                        <IconButton size="xs" icon-class="i-lucide-ellipsis" :aria-label="t.sent.rowActions" />
                                    </DropdownMenu>
                                </div>
                            </li>
                        </TransitionGroup>
                    </section>
                </div>

                <!-- Agent 遇到的问题 -->
                <div
                    v-else
                    :id="`${baseId}-panel-issues`"
                    key="issues"
                    role="tabpanel"
                    :aria-labelledby="`${baseId}-tab-issues`"
                    class="fb-pane fb-issues"
                    data-tab-panel="issues"
                >
                    <Transition name="fb-fade" mode="out-in">
                        <section
                            v-if="state.issueReports.setting === 'unasked'"
                            key="unasked"
                            class="fb-issues__prompt"
                            data-issues-prompt
                        >
                            <div class="fb-issues__prompt-head">
                                <p class="fb-issues__prompt-title">{{ t.issues.promptHeading }}</p>
                                <Button
                                    class="fb-issues__prompt-clear"
                                    size="xs"
                                    variant="ghost"
                                    :disabled="state.issueReports.reports.length === 0"
                                    data-issues-clear
                                    @click="requestClearIssues"
                                >{{ t.issues.clearAll }}</Button>
                            </div>
                            <p class="fb-issues__prompt-sub">
                                <Badge tone="neutral" variant="outline" size="sm" data-issues-setting-badge>
                                    {{ t.issues.settingValues.unasked }}
                                </Badge>
                                <span>{{ issuePrerequisite !== "ok" ? t.issueReasons[issuePrerequisite] : t.issues.promptPendingCount(pendingIssueCount) }}</span>
                            </p>
                            <div class="fb-issues__prompt-actions">
                                <Button
                                    size="sm"
                                    variant="secondary"
                                    :disabled="issuePrerequisite !== 'ok'"
                                    data-issues-choose-never
                                    @click="emit('answer-issues', 'never')"
                                >{{ t.issues.neverSend }}</Button>
                                <Button
                                    size="sm"
                                    variant="secondary"
                                    :disabled="issuePrerequisite !== 'ok'"
                                    data-issues-choose-auto
                                    @click="emit('answer-issues', 'auto')"
                                >{{ t.issues.autoSend }}</Button>
                            </div>
                        </section>

                        <div v-else :key="state.issueReports.setting" class="fb-issues__toolbar" data-issues-toolbar>
                            <div class="fb-issues__setting">
                                <span class="fb-issues__setting-label">{{ t.issues.settingLabel }}</span>
                                <Badge
                                    :tone="state.issueReports.setting === 'auto' ? 'success' : 'neutral'"
                                    variant="soft"
                                    size="sm"
                                    data-issues-setting-badge
                                >{{ t.issues.settingValues[state.issueReports.setting] }}</Badge>
                                <span v-if="issuePrerequisite !== 'ok'" class="fb-issues__reason" data-issues-prereq-reason>
                                    {{ t.issueReasons[issuePrerequisite] }}
                                </span>
                            </div>
                            <Button
                                size="xs"
                                variant="subtle"
                                :disabled="state.issueReports.reports.length === 0"
                                data-issues-clear
                                @click="requestClearIssues"
                            >{{ t.issues.clearAll }}</Button>
                        </div>
                    </Transition>

                    <div v-if="orderedReports.length === 0" class="fb-center-state">
                        <EmptyState icon-class="i-lucide-flag" :title="t.issues.emptyTitle" />
                    </div>
                    <TransitionGroup v-else name="fb-row" tag="ul" class="fb-issue-list">
                        <li
                            v-for="report in orderedReports"
                            :key="report.reportId"
                            class="fb-issue-item"
                            :data-issue-id="report.reportId"
                            :data-issue-status="report.status"
                        >
                            <div class="fb-issue-item__head">
                                <div class="fb-issue-item__meta">
                                    <code class="fb-issue-item__tool">{{ report.tool }}</code>
                                    <span class="fb-issue-item__time">{{ formatTimestamp(report.recordedAt) }}</span>
                                </div>
                                <div class="fb-issue-item__status-col">
                                    <Badge :tone="issueStatusTone[report.status]" variant="soft" size="sm">
                                        {{ t.issues.statuses[report.status] }}
                                    </Badge>
                                </div>
                                <IconButton
                                    size="xs"
                                    variant="danger"
                                    icon-class="i-lucide-trash-2"
                                    :aria-label="t.issues.deleteOne"
                                    data-issue-delete
                                    @click="emit('delete-issue', report.reportId)"
                                />
                            </div>
                            <p class="fb-issue-item__body" :class="{'is-empty': report.disabledReason === 'redact-failed'}">
                                {{ report.disabledReason === "redact-failed" ? t.issues.redactFailed : report.issue }}
                            </p>
                            <p class="fb-issue-item__env">{{ formatEnvSummary(report) }}</p>
                        </li>
                    </TransitionGroup>
                </div>
            </Transition>
        </div>

        <template #status>
            <span v-if="activeTab === 'compose' && composeStep === 'edit' && userDraftsFull" class="fb-footer-hint">
                {{ t.compose.userLimitShort }}
            </span>
        </template>

        <template #footer="{cancel, fillsRow}">
            <template v-if="activeTab === 'compose' && composeStep === 'edit' && activeDraft !== null">
                <Button variant="secondary" :class="fillsRow ? 'flex-1' : ''" @click="cancel">{{ t.compose.close }}</Button>
                <Button
                    variant="primary"
                    :class="fillsRow ? 'flex-1' : ''"
                    :disabled="hasConflict"
                    data-feedback-next
                    @click="requestNext"
                >{{ t.compose.next }}</Button>
            </template>
            <template v-else-if="activeTab === 'compose' && composeStep === 'preview' && activeDraft !== null">
                <Button
                    variant="secondary"
                    :class="fillsRow ? 'flex-1' : ''"
                    :disabled="submitting"
                    data-feedback-back
                    @click="emit('leave-preview')"
                >{{ t.preview.back }}</Button>
                <Button
                    variant="primary"
                    :class="fillsRow ? 'flex-1' : ''"
                    :disabled="sendDisabled"
                    :loading="submitting"
                    data-feedback-send
                    @click="emit('send-draft')"
                >{{ t.preview.send }}</Button>
            </template>
            <template v-else-if="activeTab === 'compose' && composeStep === 'result-recorded'">
                <Button variant="secondary" :class="fillsRow ? 'flex-1' : ''" data-feedback-view-sent @click="selectTab('sent')">
                    {{ t.result.viewSent }}
                </Button>
                <Button variant="primary" :class="fillsRow ? 'flex-1' : ''" data-feedback-done @click="open = false">
                    {{ t.result.done }}
                </Button>
            </template>
            <template v-else-if="activeTab === 'compose' && composeStep === 'result-uncertain'">
                <Button variant="secondary" :class="fillsRow ? 'flex-1' : ''" data-feedback-view-pending @click="selectTab('drafts')">
                    {{ t.result.viewPending }}
                </Button>
                <Button variant="primary" :class="fillsRow ? 'flex-1' : ''" data-feedback-done @click="open = false">
                    {{ t.result.done }}
                </Button>
            </template>
            <Button v-else variant="secondary" :class="fillsRow ? 'flex-1' : ''" @click="cancel">{{ t.compose.close }}</Button>
        </template>
    </FloatingWindow>

    <AlertDialog
        v-model:open="confirmOpen"
        tone="danger"
        :title="confirmCopy.title"
        :description="confirmCopy.description"
        :cancel-label="t.confirms.cancel"
        :confirm-label="confirmCopy.confirmLabel"
        @confirm="executeConfirm"
        @cancel="cancelConfirm"
    />
</template>

<style scoped>
:global(.fb-win-surface) {
    --fb-col-badge: 72px;
    --fb-col-action: 84px;
    --fb-col-tag: 68px;
}

:global(.fb-win-body) {
    display: flex;
    flex-direction: column;
    overflow: hidden;
    min-height: 0;
}

.fb-win__header-note {
    font-size: var(--text-xs);
    color: var(--text-muted);
    white-space: nowrap;
}

.fb-win__tabs {
    flex-shrink: 0;
    padding-inline: var(--panel-p);
}

.fb-win__scroll {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    padding: var(--space-4) var(--panel-p) var(--space-3);
    border-bottom: var(--border-w) solid var(--divider);
    outline: none;
}

.fb-pane {
    display: flex;
    flex-direction: column;
    min-height: 100%;
}

.fb-center-state {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    justify-content: center;
    min-height: 320px;
}

.fb-compose {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
}

.fb-compose__meta {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    min-height: 28px;
}

.fb-compose__status {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    min-width: 0;
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    line-height: var(--leading-ui);
}

.fb-compose__status.is-muted {
    color: var(--text-muted);
}

.fb-compose__status.is-accent {
    color: var(--accent-text);
}

.fb-compose__status.is-danger {
    color: var(--status-danger);
}

.fb-compose__status-icon {
    width: 14px;
    height: 14px;
    flex-shrink: 0;
}

.fb-compose__meta-actions {
    display: inline-flex;
    align-items: center;
    gap: var(--space-1);
    flex-shrink: 0;
}

.fb-compose__fields {
    display: flex;
    flex-direction: column;
    gap: var(--space-4);
}

.fb-counter {
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
    transition: color var(--motion-fast) var(--ease-layout);
}

.fb-counter.is-over {
    color: var(--status-danger);
}

.fb-env-inline {
    padding-top: var(--space-1);
}

.fb-preview {
    display: flex;
    flex-direction: column;
    gap: var(--space-3);
}

.fb-preview__block {
    display: flex;
    flex-direction: column;
    gap: var(--space-1);
}

.fb-preview__label {
    margin: 0;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-muted);
}

.fb-preview__meta {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-2) var(--space-5);
    margin: 0;
    padding: 8px var(--space-3);
    border-radius: var(--radius-panel);
    background: var(--bg-subtle);
    font-size: var(--text-xs);
    line-height: 1.45;
}

.fb-preview__meta-item {
    display: inline-flex;
    align-items: baseline;
    gap: var(--space-2);
    min-width: 0;
}

.fb-preview__meta-item dt {
    color: var(--text-muted);
    flex-shrink: 0;
}

.fb-preview__meta-item dd {
    margin: 0;
    min-width: 0;
    font-weight: var(--weight-medium);
    overflow-wrap: anywhere;
}

.fb-preview__meta-item dd.is-empty {
    font-weight: var(--weight-normal);
    color: var(--text-muted);
}

.fb-preview__env {
    padding: 8px var(--space-3);
    border: var(--border-w) solid var(--divider);
    border-radius: var(--radius-panel);
}

.fb-preview__env-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(13.5em, 1fr));
    gap: var(--space-1) var(--space-5);
    margin: 0;
    padding-top: var(--space-2);
    padding-left: calc(18px + var(--space-2));
    font-size: var(--text-xs);
}

.fb-preview__env-grid > div {
    display: flex;
    gap: var(--space-3);
    min-width: 0;
}

.fb-preview__env-grid dt {
    flex-shrink: 0;
    min-width: 4.5em;
    color: var(--text-muted);
}

.fb-preview__env-grid dd {
    margin: 0;
    min-width: 0;
    font-variant-numeric: tabular-nums;
    overflow-wrap: anywhere;
}

.fb-preview__notice {
    max-width: 44em;
    margin: 0;
    font-size: var(--text-2xs);
    line-height: 1.45;
    color: var(--text-secondary);
}

.fb-preview__raw :deep(.nb-code-block) {
    font-size: var(--text-2xs);
}

.fb-preview__raw :deep(.nb-code-block__scroll) {
    max-height: 240px;
}

.fb-preview__gate {
    min-height: 24px;
    display: flex;
    align-items: center;
}

.fb-preview__gate-inner {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-1) var(--space-2);
    font-size: var(--text-xs);
    line-height: 1.4;
}

.fb-preview__gate-inner.is-warning {
    color: color-mix(in srgb, var(--status-warning) 65%, var(--text-main));
}

.fb-preview__gate-inner.is-danger {
    color: var(--status-danger);
}

.fb-preview__gate-text {
    min-width: 0;
}

.fb-result {
    display: flex;
    flex-direction: column;
    align-items: center;
    max-width: 34em;
    text-align: center;
}

.fb-result__stamp {
    display: grid;
    place-items: center;
    width: 44px;
    height: 44px;
    margin-bottom: var(--space-4);
    border-radius: 50%;
}

.fb-result__stamp > span {
    width: 22px;
    height: 22px;
}

.fb-result__stamp.is-success {
    background: color-mix(in srgb, var(--status-success) 14%, transparent);
    color: var(--status-success);
}

.fb-result__stamp.is-warning {
    background: color-mix(in srgb, var(--status-warning) 16%, transparent);
    color: var(--status-warning);
}

.fb-result h2 {
    margin: 0;
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
}

.fb-result p {
    margin: var(--space-1) 0 0;
    font-size: var(--text-xs);
    color: var(--text-muted);
    overflow-wrap: anywhere;
}

.fb-list-groups {
    display: flex;
    flex-direction: column;
}

.fb-group--pending {
    padding-bottom: var(--space-5);
}

.fb-group__head {
    display: flex;
    align-items: center;
    gap: var(--space-2);
    min-height: 28px;
    padding-bottom: var(--space-2);
    border-bottom: var(--border-w) solid var(--divider);
}

.fb-group__title {
    margin: 0;
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    color: var(--text-secondary);
}

.fb-group__count {
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
}

.fb-group__head-action {
    margin-left: auto;
}

.fb-rows {
    margin: 0;
    padding: 0;
    list-style: none;
}

.fb-row {
    display: grid;
    align-items: center;
    gap: var(--space-2);
    height: 58px;
    border-bottom: var(--border-w) solid var(--divider);
    border-radius: var(--radius-control);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.fb-row[data-highlighted] {
    background: var(--overlay-item-active);
}

.fb-row--pending {
    grid-template-columns: minmax(0, 1fr) var(--fb-col-badge) var(--fb-col-action);
    padding-inline: var(--space-1);
}

.fb-row--draft {
    grid-template-columns: minmax(0, 1fr) var(--fb-col-tag) 28px;
    padding-right: var(--space-1);
}

.fb-row--draft:hover {
    background: var(--overlay-item-active);
}

.fb-row--sent {
    grid-template-columns: minmax(0, 1fr) 84px 28px;
    padding-inline: var(--space-1);
}

.fb-row__trigger {
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 2px;
    min-width: 0;
    height: 100%;
    padding: 0 var(--space-1);
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: inherit;
    text-align: left;
    cursor: pointer;
}

.fb-row__main {
    display: flex;
    flex-direction: column;
    justify-content: center;
    gap: 2px;
    min-width: 0;
}

.fb-row__title {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    line-height: 1.4;
}

.fb-row__title.is-empty {
    font-weight: var(--weight-normal);
    color: var(--text-muted);
}

.fb-row__sub {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    line-height: 1.4;
    color: var(--text-muted);
}

.fb-row__badge-col,
.fb-row__tag-col,
.fb-row__action-col,
.fb-row__menu-col {
    display: flex;
    align-items: center;
    justify-content: flex-end;
    min-width: 0;
}

.fb-row__date {
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
    text-align: right;
    white-space: nowrap;
}

.fb-issues {
    gap: var(--space-4);
}

.fb-issues__prompt {
    display: flex;
    flex-direction: column;
    gap: var(--space-2);
    padding: var(--space-3) var(--space-4);
    border-radius: var(--radius-panel);
    background: var(--bg-subtle);
}

.fb-issues__prompt-head {
    display: flex;
    align-items: flex-start;
    justify-content: space-between;
    gap: var(--space-2);
}

.fb-issues__prompt-title {
    max-width: 34em;
    margin: 0;
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    line-height: 1.5;
}

.fb-issues__prompt-sub {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    max-width: 36em;
    margin: 0;
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    line-height: 1.5;
    color: var(--text-secondary);
}

.fb-issues__prompt-actions {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    padding-top: var(--space-1);
}

.fb-issues__prompt-clear {
    flex-shrink: 0;
}

.fb-issues__toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    min-height: 32px;
    padding-bottom: var(--space-2);
    border-bottom: var(--border-w) solid var(--divider);
}

.fb-issues__setting {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
}

.fb-issues__setting-label {
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-secondary);
}

.fb-issues__reason {
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.fb-issue-list {
    margin: 0;
    padding: 0;
    list-style: none;
}

.fb-issue-item {
    display: flex;
    flex-direction: column;
    gap: 6px;
    padding: var(--space-3) 0;
    border-bottom: var(--border-w) solid var(--divider);
}

.fb-issue-item__head {
    display: grid;
    grid-template-columns: minmax(0, 1fr) 82px 28px;
    align-items: center;
    gap: var(--space-2);
}

.fb-issue-item__meta {
    display: flex;
    flex-wrap: wrap;
    align-items: baseline;
    gap: 2px var(--space-2);
    min-width: 0;
}

.fb-issue-item__tool {
    font-family: var(--font-mono);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-main);
    overflow-wrap: anywhere;
}

.fb-issue-item__time {
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-muted);
    white-space: nowrap;
}

.fb-issue-item__status-col {
    display: flex;
    justify-content: flex-end;
}

.fb-issue-item__body {
    max-width: 34em;
    margin: 0;
    font-size: var(--text-sm);
    line-height: 1.5;
    white-space: pre-wrap;
    overflow-wrap: anywhere;
    color: var(--text-main);
}

.fb-issue-item__body.is-empty {
    color: var(--text-muted);
}

.fb-issue-item__env {
    margin: 0;
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    line-height: 1.4;
    color: var(--text-muted);
    overflow-wrap: anywhere;
}

.fb-footer-hint {
    font-size: var(--text-xs);
    color: var(--text-muted);
}

.fb-fade-enter-active,
.fb-fade-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.fb-fade-enter-from,
.fb-fade-leave-to {
    opacity: 0;
}

.fb-step-forward-enter-active,
.fb-step-forward-leave-active,
.fb-step-back-enter-active,
.fb-step-back-leave-active {
    transition:
        opacity var(--motion-fast) var(--ease-layout),
        transform var(--motion-fast) var(--ease-layout);
}

.fb-step-forward-enter-from,
.fb-step-back-leave-to {
    opacity: 0;
    transform: translateX(10px);
}

.fb-step-forward-leave-to,
.fb-step-back-enter-from {
    opacity: 0;
    transform: translateX(-10px);
}

.fb-row-enter-active,
.fb-row-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.fb-row-enter-from,
.fb-row-leave-to {
    opacity: 0;
}

.fb-row-move {
    transition: transform var(--motion-move) var(--ease-layout);
}

@media (prefers-reduced-motion: reduce) {
    .fb-step-forward-enter-from,
    .fb-step-forward-leave-to,
    .fb-step-back-enter-from,
    .fb-step-back-leave-to {
        transform: none;
    }
}

@media (max-width: 440px) {
    :global(.fb-win-surface) {
        --fb-col-badge: 64px;
        --fb-col-action: 82px;
        --fb-col-tag: 64px;
    }

    .fb-preview__row {
        grid-template-columns: minmax(0, 76px) minmax(0, 1fr);
    }

    .fb-row--sent {
        grid-template-columns: minmax(0, 1fr) 74px 28px;
    }
}
</style>
