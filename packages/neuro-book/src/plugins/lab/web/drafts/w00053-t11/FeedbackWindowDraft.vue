<script setup lang="ts">
/**
 * 反馈主浮动窗口原型（同名 .md；w00053 t11 第 3 轮）。
 * 单栏非模态 flush FloatingWindow，顶部使用贴边 Tabs（弱色数字计数）切四个分区：
 * 写反馈（信笺编辑 → 清样确认 → 结果）、草稿（仅草稿）、已发送（顶部含正在发送分组）、Agent 遇到的问题。
 * 窗口本身不持有存储真相，所有写入事件交由宿主调用 model.ts 纯函数推进。
 */
import {
    AlertDialog,
    Badge,
    Button,
    Checkbox,
    CodeBlock,
    Collapsible,
    CollapsibleCard,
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
import {computed, nextTick, onBeforeUnmount, ref, useId, watch} from "vue";

import {copyOf, formatShortTimestamp} from "./copy";
import {
    BODY_MAX_CODE_POINTS,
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
    | {readonly kind: "delete-draft"; readonly draftId: string}
    | {readonly kind: "delete-sent"; readonly messageId: string}
    | {readonly kind: "clear-issues"; readonly count: number};

interface TextSegment {
    readonly text: string;
    readonly code: boolean;
}

const WINDOW_HEIGHT = 680;
const TITLE_COUNTER_THRESHOLD = 70;
const BODY_COUNTER_THRESHOLD = 3500;
const AUTOSAVE_SETTLE_MS = 420;
const PLACEHOLDER_TOKEN_RE = /(<[a-z-]+>(?:\/<[a-z-]+>)*)/gu;

defineOptions({inheritAttrs: false});

const props = withDefaults(defineProps<{
    state: FeedbackStoreState;
    activeTab: FeedbackTab;
    activeDraftId: string | null;
    /** 编辑器最后同步到的版本号，与 state 里草稿版本不同时提示重新载入。 */
    loadedDraftVersion: number | null;
    composeStep: ComposeStep;
    /** 进入预览步时记下的草稿版本；点发送时交回宿主校验。 */
    previewVersion: number | null;
    previewVersionChanged: boolean;
    /** 本次会话中刚从 Agent 归为用户的一份草稿 id，用于在作者动手输入前保留“AI 助手起草”标记。 */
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
const bodyScrolled = ref(false);
const attemptedNext = ref(false);
const rawExpanded = ref(false);
const confirmAbandonId = ref<string | null>(null);
const stepDirection = ref<"forward" | "back">("forward");
const savingState = ref<"saved" | "saving">("saved");
const editedDraftIds = ref<ReadonlySet<string>>(new Set());
const confirmOpen = ref(false);
const pendingConfirm = ref<PendingConfirm | null>(null);
let pendingFocusSelector: string | null = null;
let autosaveTimer: ReturnType<typeof setTimeout> | null = null;

const stepOrder: Record<ComposeStep, number> = {
    edit: 0,
    preview: 1,
    "result-recorded": 2,
    "result-uncertain": 2,
};

function clearAutosaveTimer(): void {
    if (autosaveTimer !== null) {
        clearTimeout(autosaveTimer);
        autosaveTimer = null;
    }
}

function pulseAutosave(): void {
    savingState.value = "saving";
    clearAutosaveTimer();
    autosaveTimer = setTimeout(() => {
        autosaveTimer = null;
        savingState.value = "saved";
    }, AUTOSAVE_SETTLE_MS);
}

onBeforeUnmount(clearAutosaveTimer);

function resetScrollTop(): void {
    if (scrollEl.value !== null) scrollEl.value.scrollTop = 0;
    bodyScrolled.value = false;
}

watch(
    () => props.composeStep,
    (next, prev) => {
        stepDirection.value = stepOrder[next] >= stepOrder[prev] ? "forward" : "back";
        if (next !== "edit") attemptedNext.value = false;
        if (next !== "preview") rawExpanded.value = false;
        resetScrollTop();
        void nextTick(flushPendingFocus);
    },
);

watch(
    () => props.activeTab,
    () => {
        confirmAbandonId.value = null;
        resetScrollTop();
        void nextTick(flushPendingFocus);
    },
);

watch(
    () => props.activeDraftId,
    () => {
        attemptedNext.value = false;
        rawExpanded.value = false;
        clearAutosaveTimer();
        savingState.value = "saved";
        editedDraftIds.value = new Set();
    },
);

// 场景重置使版本号回退或不变且草稿快照替换时，清空本地已输入标记以恢复初始“AI 助手起草”态。
watch(
    () => props.loadedDraftVersion,
    (next, prev) => {
        if (next === null || (prev !== null && next <= prev)) {
            editedDraftIds.value = new Set();
        }
    },
);

watch(
    () => props.state.messages.pending,
    (items) => {
        if (confirmAbandonId.value !== null && !items.some((item) => item.messageId === confirmAbandonId.value)) {
            confirmAbandonId.value = null;
        }
    },
);

const draftCounts = computed(() => countDraftsByOwner(props.state));
const userDraftsFull = computed(() => draftCounts.value.user >= USER_DRAFT_CREATE_LIMIT);
const pendingCount = computed(() => props.state.messages.pending.length);
const pendingFull = computed(() => pendingCount.value >= PENDING_FEEDBACK_LIMIT);
const sentFull = computed(() => props.state.messages.sent.length >= SENT_FEEDBACK_LIMIT);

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

/** “草稿”页签只数草稿；各页签始终带弱色等宽数字，避免数量从 0 变 1 时推动相邻页签。 */
const tabItems = computed<TabsItem[]>(() => [
    {value: "compose", label: t.value.tabs.compose, id: `${baseId}-tab-compose`, controls: `${baseId}-panel-compose`, disabled: props.submitting},
    {value: "drafts", label: t.value.tabs.drafts, count: props.state.messages.drafts.length, id: `${baseId}-tab-drafts`, controls: `${baseId}-panel-drafts`, disabled: props.submitting},
    {value: "sent", label: t.value.tabs.sent, count: props.state.messages.sent.length, id: `${baseId}-tab-sent`, controls: `${baseId}-panel-sent`, disabled: props.submitting},
    {value: "issues", label: t.value.tabs.issues, count: props.state.issueReports.reports.length, id: `${baseId}-tab-issues`, controls: `${baseId}-panel-issues`, disabled: props.submitting},
]);

const categoryOptions = computed<SegmentedControlOption[]>(() =>
    FEEDBACK_CATEGORIES.map((value) => ({value, label: t.value.categories[value]})),
);

const showAiDraftBadge = computed(() => {
    const draft = activeDraft.value;
    if (draft === null || editedDraftIds.value.has(draft.id)) return false;
    return draft.owner === "agent" || props.claimedDraftId === draft.id;
});

const validation = computed(() => (activeDraft.value === null ? null : validateDraftForNext(activeDraft.value)));

const titleCount = computed(() => (activeDraft.value === null ? 0 : countCodePoints(activeDraft.value.title.trim())));
const bodyCount = computed(() => (activeDraft.value === null ? 0 : countCodePoints(activeDraft.value.body.trim())));
const showTitleCount = computed(() => titleCount.value >= TITLE_COUNTER_THRESHOLD);
const showBodyCount = computed(() => bodyCount.value >= BODY_COUNTER_THRESHOLD);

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

const composeValidationError = computed(() => {
    if (props.activeTab !== "compose" || props.composeStep !== "edit" || activeDraft.value === null) return "";
    if (validation.value === null || validation.value.firstField === null || validation.value.firstIssue === null) return "";
    if (!attemptedNext.value && validation.value.firstIssue === "required") return "";
    return t.value.validation(validation.value.firstField, validation.value.firstIssue);
});

const showWindowFooter = computed(
    () =>
        props.activeTab === "compose" &&
        activeDraft.value !== null &&
        (props.composeStep === "edit" || props.composeStep === "preview"),
);

const footerStatusState = computed<{readonly text: string; readonly action?: string}>(() => {
    if (props.activeTab !== "compose" || activeDraft.value === null) return {text: ""};
    if (props.composeStep === "edit") {
        if (hasConflict.value) return {text: t.value.compose.conflictNotice, action: t.value.compose.reloadDraft};
        if (composeValidationError.value !== "") return {text: composeValidationError.value};
        if (activeDraft.value.returnedReason === "payload_too_large") return {text: t.value.compose.returnedTooLarge};
        if (activeDraft.value.returnedReason === "invalid_message") return {text: t.value.compose.returnedInvalid};
        return {text: ""};
    }
    if (props.composeStep === "preview") {
        if (props.network !== "ok") return {text: t.value.networkReasons[props.network]};
        if (pendingFull.value) return {text: t.value.preview.pendingFull, action: t.value.preview.viewPending};
        if (props.previewVersionChanged) return {text: t.value.preview.versionChanged};
    }
    return {text: ""};
});

const sendDisabled = computed(
    () => activeDraft.value === null || props.submitting || props.network !== "ok" || pendingFull.value,
);

const inlineLabelWidth = computed(() => (props.locale === "en-US" ? "4.5rem" : "3.75rem"));
const proofLabelWidth = computed(() => (props.locale === "en-US" ? "4.25rem" : "3.75rem"));
const envLabelWidth = computed(() => (props.locale === "en-US" ? "6.75rem" : "4rem"));

type DraftDescriptionItem = {label: string; value: string; empty?: boolean};

const proofItems = computed<DraftDescriptionItem[]>(() => {
    const draft = activeDraft.value;
    if (draft === null) return [];
    const contact = draft.contact.trim();
    return [
        {label: t.value.compose.categoryLabel, value: t.value.categories[draft.category]},
        {label: t.value.compose.titleLabel, value: draft.title.trim()},
        {label: t.value.compose.bodyLabel, value: draft.body.trim()},
        {label: t.value.compose.contactLabel, value: contact || t.value.preview.emptyContact, empty: contact === ""},
    ];
});

const environmentItems = computed<DraftDescriptionItem[]>(() => {
    const env = props.state.environment;
    return [
        {label: t.value.envLabels.appVersion, value: env.appVersion},
        {label: t.value.envLabels.channel, value: t.value.envValues.channels[env.channel]},
        {label: t.value.envLabels.form, value: t.value.envValues.forms[env.form]},
        {label: t.value.envLabels.os, value: t.value.envValues.oses[env.os]},
        {label: t.value.envLabels.locale, value: t.value.envValues.locales[env.locale]},
    ];
});

const previewPayload = computed(() =>
    activeDraft.value === null ? null : buildPreviewPayload(activeDraft.value, props.state.environment),
);

const previewRawLines = computed<CodeBlockLine[]>(() => {
    if (previewPayload.value === null) return [];
    return formatPreviewJson(previewPayload.value)
        .split("\n")
        .map((text) => ({text}));
});

const orderedSent = computed(() =>
    [...props.state.messages.sent].sort((a, b) => b.sentDate.localeCompare(a.sentDate)),
);

const orderedReports = computed(() => {
    const reports = [...props.state.issueReports.reports];
    if (props.state.issueReports.setting === "unasked") {
        reports.sort((a, b) => Number(b.status === "pending") - Number(a.status === "pending"));
    }
    return reports;
});

const issueStatusTone: Record<IssueReportStatus, BadgeTone> = {
    pending: "warning",
    sent: "success",
    disabled: "neutral",
    rejected: "danger",
};

const draftRowMenuItems = computed<DropdownMenuItemData[]>(() => [
    {id: "open", label: t.value.drafts.openDraft, iconClass: "i-lucide-pencil"},
    {id: "delete", label: t.value.drafts.deleteDraft, iconClass: "i-lucide-trash-2", tone: "danger"},
]);

const sentRowMenuItems = computed<DropdownMenuItemData[]>(() => [
    {id: "delete", label: t.value.sent.deleteLocal, iconClass: "i-lucide-trash-2", tone: "danger"},
]);

const confirmCopy = computed(() => {
    const target = pendingConfirm.value;
    if (target === null) return {title: "", description: "", confirmLabel: t.value.confirms.deleteDraftConfirm};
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

function onScroll(): void {
    bodyScrolled.value = (scrollEl.value?.scrollTop ?? 0) > 0;
}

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

function markDraftEdited(draftId: string): void {
    if (editedDraftIds.value.has(draftId)) return;
    const next = new Set(editedDraftIds.value);
    next.add(draftId);
    editedDraftIds.value = next;
}

function patchActive(patch: DraftPatch, fromTextInput = false): void {
    if (activeDraft.value === null || hasConflict.value || props.submitting) return;
    if (fromTextInput) markDraftEdited(activeDraft.value.id);
    if (props.composeStep === "edit") pulseAutosave();
    emit("edit-draft", activeDraft.value.id, patch);
}

function onCategoryChange(value: SegmentedControlValue): void {
    if (value === "problem" || value === "suggestion" || value === "other") {
        patchActive({category: value as FeedbackCategory});
    }
}

function onFooterStatusAction(): void {
    if (props.activeTab === "compose" && props.composeStep === "edit" && hasConflict.value && activeDraft.value !== null) {
        emit("reload-draft", activeDraft.value.id);
        return;
    }
    if (props.activeTab === "compose" && props.composeStep === "preview" && pendingFull.value) {
        selectTab("sent");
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

function toggleAbandonConfirm(messageId: string): void {
    confirmAbandonId.value = confirmAbandonId.value === messageId ? null : messageId;
}

function confirmAbandonPending(messageId: string): void {
    confirmAbandonId.value = null;
    emit("abandon-pending", messageId);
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
    if (target.kind === "delete-draft") emit("delete-draft", target.draftId);
    else if (target.kind === "delete-sent") emit("delete-sent", target.messageId);
    else emit("clear-issues");
}

function cancelConfirm(): void {
    pendingConfirm.value = null;
}

function draftSourceLabel(draft: FeedbackDraft): string {
    if (draft.owner === "agent") return draft.sourceSessionTitle ?? t.value.drafts.deletedSession;
    return draft.sourceSessionTitle ?? t.value.drafts.ownerUser;
}

function formatEnvSummary(report: FeedbackStoreState["issueReports"]["reports"][number]): string {
    const env = report.environment;
    const values = t.value.envValues;
    return `${env.appVersion} · ${values.channels[env.channel]} · ${values.forms[env.form]} · ${values.oses[env.os]} · ${values.locales[env.locale]}`;
}

function splitIssueSegments(message: string): TextSegment[] {
    const parts = message.split(PLACEHOLDER_TOKEN_RE);
    return parts
        .filter((part) => part !== "")
        .map((part) => ({text: part, code: part.startsWith("<") && part.endsWith(">")}));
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
        :show-footer="showWindowFooter"
        :status="footerStatusState.text"
        :status-action="footerStatusState.action"
        :initial-focus="focusBodyOnOpen && activeTab === 'compose' && composeStep === 'edit' ? '[data-feedback-body]' : '[data-feedback-scroll]'"
        header-class="fb-win-header"
        body-class="fb-win-body"
        class="fb-win-surface"
        data-feedback-window
        :data-active-tab="activeTab"
        :data-compose-step="composeStep"
        @status-action="onFooterStatusAction"
        @closed="emit('closed')"
    >
        <div class="fb-win__tabs" :class="{'is-scrolled': bodyScrolled}" data-feedback-tabs>
            <Tabs
                :model-value="activeTab"
                :items="tabItems"
                :aria-label="t.tabsLabel"
                size="md"
                :baseline="false"
                flush
                plain-count
                overflow="scroll"
                @update:model-value="selectTab"
            />
        </div>

        <div ref="scrollEl" class="fb-win__scroll" tabindex="-1" data-feedback-scroll @scroll="onScroll">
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
                        <!-- 步骤 1：信笺编辑 -->
                        <div
                            v-if="composeStep === 'edit' && activeDraft !== null"
                            :key="`edit-${activeDraft.id}`"
                            class="fb-compose"
                            :style="{'--fb-label-w': inlineLabelWidth}"
                            data-compose-view="edit"
                        >
                            <div class="fb-compose__top">
                                <SegmentedControl
                                    :model-value="activeDraft.category"
                                    :options="categoryOptions"
                                    size="sm"
                                    :aria-label="t.compose.categoryLabel"
                                    :disabled="submitting || hasConflict"
                                    data-feedback-category
                                    @update:model-value="onCategoryChange"
                                />
                                <Transition name="fb-fade">
                                    <Badge
                                        v-if="showAiDraftBadge"
                                        tone="accent"
                                        variant="soft"
                                        size="sm"
                                        icon-class="i-lucide-sparkles"
                                        class="shrink-0"
                                        data-feedback-ai-badge
                                    >{{ t.compose.aiDrafted }}</Badge>
                                </Transition>
                            </div>

                            <div class="fb-compose__title-row">
                                <Field class="fb-compose__title-field" :label="t.compose.titleLabel" required hide-label :error="titleErrorText">
                                    <Input
                                        variant="inline"
                                        :model-value="activeDraft.title"
                                        :placeholder="t.compose.titlePlaceholder"
                                        :disabled="submitting || hasConflict"
                                        autocomplete="off"
                                        data-feedback-title
                                        @update:model-value="(value: string) => patchActive({title: value}, true)"
                                    />
                                </Field>
                                <Transition name="fb-fade">
                                    <span
                                        v-if="showTitleCount"
                                        class="fb-counter"
                                        :class="{'is-over': titleCount > TITLE_MAX_CODE_POINTS}"
                                        data-feedback-title-count
                                    >{{ titleCount }}/{{ TITLE_MAX_CODE_POINTS }}</span>
                                </Transition>
                            </div>

                            <Field class="fb-compose__body-field" :label="t.compose.bodyLabel" required hide-label :error="bodyErrorText">
                                <Textarea
                                    class="fb-compose__textarea"
                                    variant="bare"
                                    line-height="1.75"
                                    :model-value="activeDraft.body"
                                    :placeholder="t.compose.bodyPlaceholder"
                                    :disabled="submitting || hasConflict"
                                    data-feedback-body
                                    @update:model-value="(value: string) => patchActive({body: value}, true)"
                                />
                            </Field>

                            <div class="fb-compose__body-foot">
                                <Transition name="fb-fade">
                                    <span
                                        v-if="showBodyCount"
                                        class="fb-counter"
                                        :class="{'is-over': bodyCount > BODY_MAX_CODE_POINTS}"
                                        data-feedback-body-count
                                    >{{ bodyCount }}/{{ BODY_MAX_CODE_POINTS }}</span>
                                </Transition>
                            </div>

                            <div class="fb-compose__extras">
                                <Field
                                    :label="t.compose.contactLabel"
                                    size="sm"
                                    layout="inline"
                                    :label-width="inlineLabelWidth"
                                    :description="t.compose.contactHint"
                                    :error="contactErrorText"
                                >
                                    <Input
                                        :model-value="activeDraft.contact"
                                        size="md"
                                        :placeholder="t.compose.contactPlaceholder"
                                        :disabled="submitting || hasConflict"
                                        data-feedback-contact
                                        @update:model-value="(value: string) => patchActive({contact: value}, true)"
                                    />
                                </Field>
                                <div class="fb-compose__env-row">
                                    <Checkbox
                                        :model-value="activeDraft.includeEnvironment"
                                        :label="t.compose.includeEnv"
                                        label-tone="secondary"
                                        :disabled="submitting || hasConflict"
                                        data-feedback-compose-env
                                        @update:model-value="(value: boolean) => patchActive({includeEnvironment: value})"
                                    />
                                </div>
                            </div>
                        </div>

                        <!-- 步骤 1 空态（用户草稿满 20 份或无当前草稿） -->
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

                        <!-- 步骤 2：清样确认 -->
                        <div v-else-if="composeStep === 'preview' && activeDraft !== null" key="preview" class="fb-preview" data-compose-view="preview">
                            <section class="fb-proof" :aria-label="t.preview.summaryHeading" data-feedback-preview-proof>
                                <div class="fb-proof__summary">
                                    <dl class="grid items-baseline gap-x-4 gap-y-2 m-0" :style="{gridTemplateColumns: `${proofLabelWidth} minmax(0, 1fr)`}">
                                        <template v-for="item in proofItems" :key="item.label">
                                            <dt class="m-0 text-xs text-[var(--text-muted)]">{{ item.label }}</dt>
                                            <dd class="m-0 min-w-0 text-sm text-[var(--text-main)]" :class="item.empty ? 'text-[var(--text-muted)]' : ''">{{ item.value }}</dd>
                                        </template>
                                    </dl>
                                </div>
                                <div class="fb-proof__env" data-feedback-env-box>
                                    <Checkbox
                                        :model-value="activeDraft.includeEnvironment"
                                        :label="t.preview.includeEnv"
                                        :disabled="submitting"
                                        data-feedback-preview-env
                                        @update:model-value="(value: boolean) => patchActive({includeEnvironment: value})"
                                    />
                                    <Collapsible :open="activeDraft.includeEnvironment">
                                        <div class="fb-proof__env-list" data-feedback-env-list>
                                            <dl class="grid grid-cols-2 items-baseline gap-x-4 gap-y-2 m-0">
                                                <div v-for="item in environmentItems" :key="item.label" class="grid items-baseline gap-x-3" :style="{gridTemplateColumns: `${envLabelWidth} minmax(0, 1fr)`}">
                                                    <dt class="m-0 text-xs text-[var(--text-muted)]">{{ item.label }}</dt>
                                                    <dd class="m-0 min-w-0 text-sm text-[var(--text-main)]">{{ item.value }}</dd>
                                                </div>
                                            </dl>
                                        </div>
                                    </Collapsible>
                                </div>
                            </section>

                            <p class="fb-preview__destination" data-feedback-destination>
                                <span class="i-lucide-globe fb-preview__destination-icon" aria-hidden="true" />
                                <span>{{ t.preview.destination }}</span>
                            </p>

                            <CollapsibleCard
                                v-model:expanded="rawExpanded"
                                :title="t.preview.rawHeading"
                                flush
                                data-feedback-raw-card
                            >
                                <CodeBlock
                                    :lines="previewRawLines"
                                    :label="`POST ${FEEDBACK_MESSAGE_PATH}`"
                                    wrap
                                    bare
                                    data-feedback-raw
                                />
                            </CollapsibleCard>
                        </div>

                        <!-- 步骤 3：发送结果 -->
                        <div v-else :key="composeStep" class="fb-center-state" :data-compose-view="composeStep">
                            <div class="fb-result" role="status" aria-atomic="true">
                                <span
                                    class="fb-result__icon"
                                    :class="composeStep === 'result-recorded' ? 'is-recorded' : 'is-uncertain'"
                                    aria-hidden="true"
                                >
                                    <span :class="composeStep === 'result-recorded' ? 'i-lucide-circle-check' : 'i-lucide-clock-3'" />
                                </span>
                                <h2 class="fb-result__title">
                                    {{ composeStep === "result-recorded" ? t.result.recorded : t.result.uncertain }}
                                </h2>
                                <p v-if="resultTitle !== ''" class="fb-result__sub">{{ resultTitle }}</p>
                                <div class="fb-result__actions">
                                    <Button
                                        v-if="composeStep === 'result-recorded'"
                                        variant="secondary"
                                        data-feedback-view-sent
                                        @click="selectTab('sent')"
                                    >{{ t.result.viewSent }}</Button>
                                    <Button
                                        v-else
                                        variant="secondary"
                                        data-feedback-view-pending
                                        @click="selectTab('sent')"
                                    >{{ t.result.viewPending }}</Button>
                                    <Button variant="primary" data-feedback-done @click="open = false">
                                        {{ t.result.done }}
                                    </Button>
                                </div>
                            </div>
                        </div>
                    </Transition>
                </div>

                <!-- 草稿（仅草稿，不混入正在发送） -->
                <div
                    v-else-if="activeTab === 'drafts'"
                    :id="`${baseId}-panel-drafts`"
                    key="drafts"
                    role="tabpanel"
                    :aria-labelledby="`${baseId}-tab-drafts`"
                    class="fb-pane fb-pane--list"
                    data-tab-panel="drafts"
                >
                    <div v-if="state.messages.drafts.length === 0" class="fb-center-state">
                        <EmptyState icon-class="i-lucide-file-text" :title="t.drafts.emptyTitle">
                            <template #action>
                                <Button variant="primary" :disabled="userDraftsFull" @click="requestNewDraft">
                                    {{ t.drafts.emptyAction }}
                                </Button>
                            </template>
                        </EmptyState>
                    </div>
                    <section v-else class="flex flex-col" data-drafts-section>
                        <header class="mb-2 flex min-h-6 items-center gap-2">
                            <h3 class="m-0 text-xs font-medium text-[var(--text-muted)]">{{ t.drafts.draftsHeading }}</h3>
                            <div class="ml-auto flex items-center gap-2">
                                <span v-if="userDraftsFull" class="fb-limit-note" data-drafts-limit>
                                    {{ t.drafts.limitReached }}
                                </span>
                                <Button
                                    size="xs"
                                    variant="secondary"
                                    icon-class="i-lucide-plus"
                                    :disabled="userDraftsFull"
                                    :title="userDraftsFull ? t.compose.userLimitShort : undefined"
                                    data-drafts-new
                                    @click="requestNewDraft"
                                >{{ t.compose.newDraft }}</Button>
                            </div>
                        </header>
                        <TransitionGroup name="fb-row" tag="div" role="list">
                            <div
                                v-for="draft in state.messages.drafts"
                                :key="draft.id"
                                role="listitem"
                                class="relative flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-[var(--divider)] py-3 last:border-b-0 hover:bg-[var(--overlay-item-active)]"
                                :class="{'fb-row-highlight': highlightedId === draft.id}"
                                :data-draft-id="draft.id"
                                :data-draft-owner="draft.owner"
                                :data-highlighted="highlightedId === draft.id ? '' : undefined"
                            >
                                <button type="button" class="flex min-w-0 flex-1 flex-col gap-1 border-0 bg-transparent p-0 text-left cursor-pointer" @click="emit('open-draft', draft.id)">
                                    <span
                                        class="fb-row-title text-sm text-[var(--text-main)]"
                                        :class="{'is-empty': draft.title.trim() === ''}"
                                        :title="draft.title.trim() || t.drafts.untitled"
                                    >{{ draft.title.trim() || t.drafts.untitled }}</span>
                                    <span class="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
                                        <Badge tone="neutral" variant="soft" size="sm">{{ t.categories[draft.category] }}</Badge>
                                        <Badge v-if="draft.returnedReason !== null" tone="danger" variant="soft" size="sm">
                                            {{ t.drafts.needsEditBadge }}
                                        </Badge>
                                        <span class="fb-draft-source" :class="{'is-agent': draft.owner === 'agent'}">
                                            <span
                                                v-if="draft.owner === 'agent' || draft.sourceSessionTitle !== null"
                                                class="i-lucide-sparkles fb-draft-source__icon"
                                                aria-hidden="true"
                                            />
                                            <span class="truncate">{{ draftSourceLabel(draft) }}</span>
                                        </span>
                                    </span>
                                </button>
                                <div class="ml-auto flex shrink-0 items-center gap-3">
                                    <span class="text-xs tabular-nums text-[var(--text-muted)]">{{ formatShortTimestamp(draft.updatedAt) }}</span>
                                    <DropdownMenu :items="draftRowMenuItems" align="end" @select="(id: string) => onDraftRowMenuSelect(draft, id)">
                                        <IconButton size="xs" icon-class="i-lucide-ellipsis" :aria-label="t.drafts.rowActions" />
                                    </DropdownMenu>
                                </div>
                            </div>
                        </TransitionGroup>
                    </section>
                </div>

                <!-- 已发送（顶部含正在发送分组） -->
                <div
                    v-else-if="activeTab === 'sent'"
                    :id="`${baseId}-panel-sent`"
                    key="sent"
                    role="tabpanel"
                    :aria-labelledby="`${baseId}-tab-sent`"
                    class="fb-pane fb-pane--list"
                    data-tab-panel="sent"
                >
                    <div v-if="state.messages.pending.length === 0 && orderedSent.length === 0" class="fb-center-state">
                        <EmptyState icon-class="i-lucide-send" :title="t.sent.emptyTitle">
                            <template #action>
                                <Button variant="secondary" :disabled="userDraftsFull" @click="requestNewDraft">
                                    {{ t.sent.emptyAction }}
                                </Button>
                            </template>
                        </EmptyState>
                    </div>
                    <div v-else class="fb-sent-stack">
                        <Collapsible :open="state.messages.pending.length > 0">
                            <div class="fb-pending-wrap">
                                <section class="flex flex-col" data-pending-section>
                                    <header class="mb-2 flex min-h-6 items-center gap-2">
                                        <h3 class="m-0 text-xs font-medium text-[var(--text-muted)]">{{ t.sent.pendingHeading }}</h3>
                                        <span v-if="pendingFull" class="fb-limit-note ml-auto" data-pending-limit>{{ t.sent.pendingLimitReached }}</span>
                                    </header>
                                    <TransitionGroup name="fb-row" tag="div" role="list" class="fb-pending-box">
                                        <div
                                            v-for="item in state.messages.pending"
                                            :key="item.messageId"
                                            class="fb-pending-entry"
                                            :class="{'fb-row-highlight': highlightedId === item.draftId || highlightedId === item.messageId}"
                                            :data-pending-id="item.messageId"
                                            :data-draft-ref="item.draftId"
                                            :data-request-sent="item.requestSent ? 'true' : 'false'"
                                            :data-highlighted="highlightedId === item.draftId || highlightedId === item.messageId ? '' : undefined"
                                        >
                                            <div role="listitem" class="flex flex-wrap items-center gap-x-4 gap-y-1 py-3">
                                                <div class="flex min-w-0 flex-1 flex-col gap-1">
                                                    <span class="fb-row-title text-sm text-[var(--text-main)]" :title="item.payload.title">{{ item.payload.title }}</span>
                                                    <span class="flex flex-wrap items-center gap-2 text-xs text-[var(--text-muted)]">
                                                        <Badge tone="neutral" variant="soft" size="sm">{{ t.categories[item.payload.category] }}</Badge>
                                                        <span class="fb-pending-state">
                                                            <span
                                                                class="fb-pending-dot"
                                                                :class="item.requestSent ? 'is-sent' : 'is-queued'"
                                                                aria-hidden="true"
                                                            />
                                                            <span>{{ item.requestSent ? t.sent.pendingSentMeta : t.sent.pendingUnsentMeta }}</span>
                                                        </span>
                                                    </span>
                                                </div>
                                                <div class="ml-auto flex shrink-0 items-center gap-2">
                                                    <Button
                                                        v-if="!item.requestSent"
                                                        size="xs"
                                                        variant="secondary"
                                                        data-pending-cancel
                                                        @click="emit('cancel-pending', item.messageId)"
                                                    >{{ t.sent.cancelSend }}</Button>
                                                    <Button
                                                        v-else
                                                        size="xs"
                                                        variant="secondary"
                                                        :aria-expanded="confirmAbandonId === item.messageId"
                                                        data-pending-abandon
                                                        @click="toggleAbandonConfirm(item.messageId)"
                                                    >{{ t.sent.abandonSend }}</Button>
                                                </div>
                                            </div>
                                            <Collapsible v-if="item.requestSent" :open="confirmAbandonId === item.messageId">
                                                <div class="fb-inline-confirm" data-pending-confirm>
                                                    <span class="fb-inline-confirm__text">{{ t.sent.abandonInlinePrompt }}</span>
                                                    <div class="fb-inline-confirm__actions">
                                                        <Button
                                                            size="xs"
                                                            variant="ghost"
                                                            data-pending-keep
                                                            @click="confirmAbandonId = null"
                                                        >{{ t.sent.abandonKeep }}</Button>
                                                        <Button
                                                            size="xs"
                                                            variant="danger"
                                                            data-pending-confirm-btn
                                                            @click="confirmAbandonPending(item.messageId)"
                                                        >{{ t.sent.abandonConfirm }}</Button>
                                                    </div>
                                                </div>
                                            </Collapsible>
                                        </div>
                                    </TransitionGroup>
                                </section>
                            </div>
                        </Collapsible>

                        <section class="flex flex-col" data-sent-section>
                            <header class="mb-2 flex min-h-6 items-center gap-2">
                                <h3 class="m-0 text-xs font-medium text-[var(--text-muted)]">{{ t.sent.heading }}</h3>
                                <span v-if="sentFull" class="fb-limit-note ml-auto" data-sent-limit>{{ t.sent.limitReached }}</span>
                            </header>
                            <p v-if="orderedSent.length === 0" class="fb-inline-empty">{{ t.sent.emptyTitle }}</p>
                            <TransitionGroup v-else name="fb-row" tag="div" role="list">
                                <div
                                    v-for="item in orderedSent"
                                    :key="item.messageId"
                                    role="listitem"
                                    class="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-[var(--divider)] py-3 last:border-b-0"
                                    :class="{'fb-row-highlight': highlightedId === item.draftId || highlightedId === item.messageId}"
                                    :data-sent-id="item.messageId"
                                    :data-draft-ref="item.draftId"
                                    :data-highlighted="highlightedId === item.draftId || highlightedId === item.messageId ? '' : undefined"
                                >
                                    <div class="flex min-w-0 flex-1 flex-col gap-1">
                                        <span class="fb-row-title fb-row-title--archived text-sm text-[var(--text-main)]" :title="item.title">{{ item.title }}</span>
                                        <span class="fb-sent-sub text-xs text-[var(--text-muted)]">
                                            <Badge tone="neutral" variant="soft" size="sm" class="shrink-0">{{ t.categories[item.category] }}</Badge>
                                            <span v-if="item.bodyPreview !== ''" class="fb-sent-preview" :title="item.bodyPreview">
                                                {{ item.bodyPreview }}
                                            </span>
                                        </span>
                                    </div>
                                    <div class="ml-auto flex shrink-0 items-center gap-3">
                                        <span class="text-xs tabular-nums text-[var(--text-muted)]">{{ item.sentDate }}</span>
                                        <DropdownMenu :items="sentRowMenuItems" align="end" @select="(id: string) => onSentRowMenuSelect(item.messageId, id)">
                                            <IconButton size="xs" icon-class="i-lucide-ellipsis" :aria-label="t.sent.rowActions" />
                                        </DropdownMenu>
                                    </div>
                                </div>
                            </TransitionGroup>
                        </section>
                    </div>
                </div>

                <!-- Agent 遇到的问题 -->
                <div
                    v-else
                    :id="`${baseId}-panel-issues`"
                    key="issues"
                    role="tabpanel"
                    :aria-labelledby="`${baseId}-tab-issues`"
                    class="fb-pane fb-pane--list fb-issues"
                    data-tab-panel="issues"
                >
                    <Transition name="fb-fade" mode="out-in">
                        <section
                            v-if="state.issueReports.setting === 'unasked'"
                            key="unasked"
                            class="fb-issues__prompt"
                            data-issues-prompt
                        >
                            <p class="fb-issues__prompt-title">{{ t.issues.promptHeading }}</p>
                            <p
                                v-if="issuePrerequisite !== 'ok'"
                                :id="`${baseId}-issues-reason`"
                                class="fb-issues__reason"
                                data-issues-prereq-reason
                            >
                                {{ t.issueReasons[issuePrerequisite] }}
                            </p>
                            <div class="fb-issues__prompt-actions">
                                <div class="fb-issues__choices">
                                    <Button
                                        size="sm"
                                        variant="secondary"
                                        :disabled="issuePrerequisite !== 'ok'"
                                        :aria-describedby="issuePrerequisite !== 'ok' ? `${baseId}-issues-reason` : undefined"
                                        data-issues-choose-never
                                        @click="emit('answer-issues', 'never')"
                                    >{{ t.issues.neverSend }}</Button>
                                    <Button
                                        size="sm"
                                        variant="secondary"
                                        :disabled="issuePrerequisite !== 'ok'"
                                        :aria-describedby="issuePrerequisite !== 'ok' ? `${baseId}-issues-reason` : undefined"
                                        data-issues-choose-auto
                                        @click="emit('answer-issues', 'auto')"
                                    >{{ t.issues.autoSend }}</Button>
                                </div>
                                <Button
                                    v-if="state.issueReports.reports.length > 0"
                                    class="fb-issues__clear"
                                    size="xs"
                                    variant="ghost"
                                    data-issues-clear
                                    @click="requestClearIssues"
                                >{{ t.issues.clearAll }}</Button>
                            </div>
                        </section>

                        <div v-else :key="state.issueReports.setting" class="fb-issues__toolbar" data-issues-toolbar>
                            <div class="fb-issues__setting">
                                <span class="fb-issues__setting-text" data-issues-setting-label>
                                    {{ t.issues.settingBanner[state.issueReports.setting] }}
                                </span>
                                <span v-if="issuePrerequisite !== 'ok'" class="fb-issues__reason" data-issues-prereq-reason>
                                    {{ t.issueReasons[issuePrerequisite] }}
                                </span>
                            </div>
                            <Button
                                v-if="state.issueReports.reports.length > 0"
                                size="xs"
                                variant="ghost"
                                class="fb-issues__clear"
                                data-issues-clear
                                @click="requestClearIssues"
                            >{{ t.issues.clearAll }}</Button>
                        </div>
                    </Transition>

                    <div v-if="orderedReports.length === 0" class="fb-center-state">
                        <EmptyState icon-class="i-lucide-flag" :title="t.issues.emptyTitle" />
                    </div>
                    <section v-else class="flex flex-col" data-issues-section>
                        <header class="mb-2 flex min-h-6 items-center gap-2">
                            <h3 class="m-0 text-xs font-medium text-[var(--text-muted)]">{{ t.issues.listHeading }}</h3>
                        </header>
                        <TransitionGroup name="fb-row" tag="div" role="list">
                            <div
                                v-for="report in orderedReports"
                                :key="report.reportId"
                                role="listitem"
                                class="flex flex-wrap items-center gap-x-4 gap-y-1 border-b border-[var(--divider)] py-3 last:border-b-0"
                                :data-issue-id="report.reportId"
                                :data-issue-status="report.status"
                            >
                                <div class="flex min-w-0 flex-1 flex-col gap-1">
                                    <span class="fb-issue-head">
                                        <code class="fb-issue-tool">{{ report.tool }}</code>
                                        <Badge :tone="issueStatusTone[report.status]" variant="soft" size="sm">
                                            {{ t.issues.statuses[report.status] }}
                                        </Badge>
                                    </span>
                                    <span class="fb-issue-detail">
                                        <span class="fb-issue-message" :class="{'is-empty': report.disabledReason === 'redact-failed'}">
                                            <template v-if="report.disabledReason === 'redact-failed'">
                                                {{ t.issues.redactFailed }}
                                            </template>
                                            <template v-else>
                                                <template v-for="(seg, index) in splitIssueSegments(report.issue)" :key="index">
                                                    <code v-if="seg.code" class="fb-inline-code">{{ seg.text }}</code>
                                                    <template v-else>{{ seg.text }}</template>
                                                </template>
                                            </template>
                                        </span>
                                        <span class="fb-issue-env">{{ formatEnvSummary(report) }}</span>
                                    </span>
                                </div>
                                <div class="ml-auto flex shrink-0 items-center gap-3">
                                    <span class="text-xs tabular-nums text-[var(--text-muted)]">{{ formatShortTimestamp(report.recordedAt) }}</span>
                                    <Button
                                        size="xs"
                                        variant="ghost"
                                        class="fb-danger-ghost"
                                        :aria-label="t.issues.deleteOne"
                                        data-issue-delete
                                        @click="emit('delete-issue', report.reportId)"
                                    >{{ t.issues.deleteShort }}</Button>
                                </div>
                            </div>
                        </TransitionGroup>
                    </section>
                </div>
            </Transition>
        </div>

        <template #footer-leading="{fillsRow}">
            <Button
                v-if="activeTab === 'compose' && composeStep === 'preview' && activeDraft !== null"
                variant="secondary"
                :class="fillsRow ? 'flex-1' : ''"
                :disabled="submitting"
                data-feedback-back
                @click="emit('leave-preview')"
            >{{ t.preview.back }}</Button>
        </template>

        <template #status>
            <Transition name="fb-fade" mode="out-in">
                <span
                    v-if="activeTab === 'compose' && composeStep === 'edit' && activeDraft !== null"
                    :key="savingState"
                    data-feedback-autosave
                >{{ savingState === "saving" ? t.compose.saving : t.compose.saved }}</span>
            </Transition>
        </template>

        <template #footer="{cancel, fillsRow}">
            <template v-if="activeTab === 'compose' && composeStep === 'edit' && activeDraft !== null">
                <Button :variant="fillsRow ? 'secondary' : 'ghost'" :class="fillsRow ? 'flex-1' : ''" @click="cancel">
                    {{ t.compose.close }}
                </Button>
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
                    variant="primary"
                    :class="fillsRow ? 'flex-1' : ''"
                    :disabled="sendDisabled"
                    :loading="submitting"
                    data-feedback-send
                    @click="emit('send-draft')"
                >{{ t.preview.send }}</Button>
            </template>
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
    --fb-pad-x: 20px;
    --nb-dialog-pad-inline: var(--fb-pad-x);
    container-type: inline-size;
}

:global(.fb-win-header) {
    background: var(--strip-surface);
}

:global(.fb-win-body) {
    display: flex;
    flex-direction: column;
    overflow: hidden;
}

.fb-win__tabs {
    flex-shrink: 0;
    padding-inline: var(--fb-pad-x);
    background: var(--strip-surface);
    border-bottom: var(--border-w) solid var(--divider);
    transition: box-shadow var(--motion-fast) var(--ease-layout);
}

.fb-win__tabs.is-scrolled {
    box-shadow: 0 1px 0 var(--divider);
}

.fb-win__scroll {
    display: flex;
    flex: 1;
    flex-direction: column;
    min-height: 0;
    overflow-y: auto;
    outline: none;
}

.fb-pane {
    display: flex;
    flex: 1 0 auto;
    flex-direction: column;
    min-width: 0;
}

.fb-pane--list {
    padding: var(--space-6) var(--fb-pad-x) var(--space-7);
}

.fb-center-state {
    display: flex;
    flex: 1 0 auto;
    align-items: center;
    justify-content: center;
    padding: var(--space-7) var(--fb-pad-x);
}

/* ---- 写反馈：信笺 ---- */
.fb-compose {
    display: flex;
    flex: 1 0 auto;
    flex-direction: column;
    min-height: 100%;
    padding: var(--space-5) var(--fb-pad-x) var(--space-3);
}

.fb-compose__top {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3) var(--space-4);
    min-height: var(--control-h-sm);
    margin-bottom: var(--space-5);
}

.fb-compose__title-row {
    display: flex;
    align-items: center;
    gap: var(--space-5);
    padding-bottom: var(--space-4);
    border-bottom: var(--border-w) solid var(--divider);
}

.fb-compose__title-field {
    flex: 1;
    min-width: 0;
    font-size: var(--text-lg);
    font-weight: var(--weight-strong);
    line-height: var(--leading-tight);
}

.fb-compose__body-field {
    display: flex;
    flex: 1 1 auto;
    flex-direction: column;
    min-height: 88px;
    padding-top: var(--space-4);
}

.fb-compose__textarea {
    flex: 1 1 auto;
    min-height: 76px;
}

.fb-compose__body-foot {
    display: flex;
    flex-shrink: 0;
    justify-content: flex-end;
    align-items: center;
    height: 16px;
}

.fb-counter {
    flex-shrink: 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
    font-variant-numeric: tabular-nums;
    line-height: 1;
}

.fb-counter.is-over {
    color: var(--status-danger);
    font-weight: var(--weight-medium);
}

.fb-compose__extras {
    display: flex;
    flex-shrink: 0;
    flex-direction: column;
    gap: var(--space-3);
    padding-top: var(--space-4);
    border-top: var(--border-w) solid var(--divider);
}

.fb-compose__env-row {
    padding-left: calc(var(--fb-label-w, 3.75rem) + var(--space-4));
}

@container (max-width: 390px) {
    .fb-compose__title-field {
        font-size: var(--text-md);
    }

    .fb-compose__env-row {
        padding-left: 0;
    }
}

/* ---- 发送前确认：清样 ---- */
.fb-preview {
    display: flex;
    flex-direction: column;
    gap: var(--space-5);
    padding: var(--space-6) var(--fb-pad-x) var(--space-6);
}

.fb-proof {
    min-width: 0;
    overflow: hidden;
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-control);
    background: var(--control-surface);
}

.fb-proof__summary {
    padding: var(--space-5) var(--space-6);
}

.fb-proof__env {
    padding: var(--space-5) var(--space-6);
    border-top: var(--border-w) solid var(--divider);
    background: var(--strip-surface);
}

.fb-proof__env-list {
    padding-top: var(--space-4);
    padding-left: 24px;
}

@container (max-width: 390px) {
    .fb-proof__env-list {
        padding-left: 0;
    }
}

.fb-preview__destination {
    display: flex;
    align-items: flex-start;
    gap: var(--space-3);
    margin: 0;
    padding-inline: var(--space-1);
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
}

.fb-preview__destination-icon {
    flex-shrink: 0;
    width: 14px;
    height: 14px;
    margin-top: 2px;
}

/* ---- 发送结果 ---- */
.fb-result {
    display: flex;
    flex-direction: column;
    align-items: center;
    max-width: 340px;
    text-align: center;
}

.fb-result__icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    margin-bottom: var(--space-5);
    font-size: 36px;
}

.fb-result__icon.is-recorded {
    color: var(--accent-text);
}

.fb-result__icon.is-uncertain {
    color: var(--status-warning);
}

.fb-result__title {
    margin: 0;
    color: var(--text-main);
    font-size: var(--text-lg);
    font-weight: var(--weight-strong);
    line-height: var(--leading-tight);
}

.fb-result__sub {
    margin: var(--space-3) 0 0;
    color: var(--text-secondary);
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
    overflow-wrap: anywhere;
}

.fb-result__actions {
    display: flex;
    flex-wrap: wrap;
    justify-content: center;
    gap: var(--space-4);
    margin-top: var(--space-7);
}

/* ---- 列表通用 ---- */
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

.fb-row-title.is-empty {
    color: var(--text-muted);
    font-weight: var(--weight-normal);
}

.fb-row-title--archived {
    font-weight: var(--weight-normal);
}

.fb-row-highlight {
    background: color-mix(in srgb, var(--accent-main) 8%, transparent);
}

.fb-draft-source {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    min-width: 0;
    color: var(--text-muted);
}

.fb-draft-source.is-agent {
    color: var(--text-secondary);
}

.fb-draft-source__icon {
    flex-shrink: 0;
    width: 12px;
    height: 12px;
    color: var(--accent-text);
}

/* ---- 已发送与正在发送 ---- */
.fb-sent-stack {
    display: flex;
    flex-direction: column;
    min-width: 0;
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

.fb-pending-dot.is-sent {
    background: var(--accent-main);
}

.fb-pending-dot.is-queued {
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

.fb-sent-preview {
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

/* ---- Agent 遇到的问题 ---- */
.fb-issues {
    gap: var(--space-6);
}

.fb-issues__prompt {
    padding: var(--space-5) var(--space-6);
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-control);
    background: var(--strip-surface);
}

.fb-issues__prompt-title {
    margin: 0;
    color: var(--text-main);
    font-size: var(--text-sm);
    line-height: var(--leading-ui);
}

.fb-issues__prompt-actions {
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

.fb-issues__toolbar {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-3) var(--space-4);
    padding: var(--space-4) var(--space-6);
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-control);
    background: var(--strip-surface);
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

.fb-issues__reason {
    margin: var(--space-2) 0 0;
    color: var(--text-muted);
    font-size: var(--text-xs);
    line-height: var(--leading-ui);
}

.fb-issues__toolbar .fb-issues__reason {
    margin: 0;
}

.fb-issues__clear,
.fb-danger-ghost {
    color: var(--status-danger);
}

.fb-issues__clear {
    margin-left: auto;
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
    overflow-wrap: anywhere;
}

.fb-issue-message.is-empty {
    color: var(--text-muted);
}

.fb-inline-code {
    padding: 0 var(--space-2);
    border-radius: var(--space-2);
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
    .fb-row-title {
        white-space: normal;
        overflow: visible;
        text-overflow: clip;
    }

    .fb-issues__choices {
        display: flex;
        flex: 1 0 100%;
        flex-wrap: wrap;
    }
}

/* ---- 过渡 ---- */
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
    transition: opacity var(--motion-base) var(--ease-layout), transform var(--motion-base) var(--ease-layout);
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
    transition: opacity var(--motion-fast) var(--ease-layout), transform var(--motion-fast) var(--ease-layout);
}

.fb-row-enter-from,
.fb-row-leave-to {
    opacity: 0;
    transform: translateY(-4px);
}

@media (prefers-reduced-motion: reduce) {
    .fb-step-forward-enter-from,
    .fb-step-forward-leave-to,
    .fb-step-back-enter-from,
    .fb-step-back-leave-to,
    .fb-row-enter-from,
    .fb-row-leave-to {
        transform: none;
    }
}
</style>
