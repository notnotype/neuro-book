<script setup lang="ts">
/**
 * FeedbackToolCards 的 Lab 场景夹具：卡片与 FeedbackWindow 共用同一份 model.ts 状态，
 * 点“审阅”会真正把 Agent 草稿归用户并打开浮动窗口，改标题或发送后卡片实时同步更新。
 */
import {Button, Select} from "@notnotype/nb-ui/components";
import {computed, onBeforeUnmount, ref, toRaw, watch} from "vue";

import {LabFixtureControls, type LabFixtureProps, useLabDataSink, useLabEventSink, useLabSubject} from "../../scene-kit";
import FeedbackToolCards from "./FeedbackToolCards.vue";
import FeedbackWindow, {type ComposeStep} from "./FeedbackWindowDraft.vue";
import StoreInspector from "./StoreInspector.vue";
import {
    abandonPendingFeedback,
    answerIssueReportsSetting,
    cancelPendingFeedback,
    clearIssueReports,
    confirmDraftToPending,
    createUserDraft,
    deleteDraft,
    deleteIssueReport,
    deleteSentFeedback,
    editDraft,
    flushPendingIssueReports,
    openDraftByUser,
    prepareNextStep,
    settlePendingFeedback,
    type DraftPatch,
    type FeedbackLocale,
    type FeedbackStoreState,
    type FeedbackTab,
    type IssuePrerequisite,
    type NetworkPrerequisite,
    type SendSimulationOutcome,
} from "./model";
import {buildToolCardsSample, type IssueRowSampleItem, type ToolCardSampleItem} from "./samples";
import {localeFromScene} from "./settings-bridge";

const props = defineProps<LabFixtureProps>();
const record = useLabEventSink();
const pushLabData = useLabDataSink();
const subject = useLabSubject<typeof FeedbackToolCards>(() => props.input);

const locale = computed<FeedbackLocale>(() => localeFromScene(props.scene));
const section = computed<"all" | "draft" | "issue">(() => {
    const raw = (subject.bindings.value as Partial<{section: "all" | "draft" | "issue"}>).section;
    return raw === "draft" || raw === "issue" ? raw : "all";
});

const state = ref<FeedbackStoreState>(buildToolCardsSample("zh-CN").built.state);
const draftCards = ref<readonly ToolCardSampleItem[]>([]);
const issueRows = ref<readonly IssueRowSampleItem[]>([]);

const windowOpen = ref(false);
const inspectorOpen = ref(false);
const activeTab = ref<FeedbackTab>("compose");
const activeDraftId = ref<string | null>(null);
const loadedDraftVersion = ref<number | null>(null);
const composeStep = ref<ComposeStep>("edit");
const previewVersion = ref<number | null>(null);
const previewVersionChanged = ref(false);
const claimedDraftId = ref<string | null>(null);
const resultTitle = ref("");
const highlightedId = ref<string | null>(null);
const submitting = ref(false);
const sendOutcome = ref<SendSimulationOutcome>("recorded");
const network = ref<NetworkPrerequisite>("ok");
const issuePrerequisite = ref<IssuePrerequisite>("ok");
const clockStep = ref(0);
let sendTimer: ReturnType<typeof setTimeout> | null = null;

function nextIso(): string {
    clockStep.value += 1;
    const base = Date.parse("2026-12-09T12:40:00Z");
    return new Date(base + clockStep.value * 1000).toISOString().replace(/\.\d{3}Z$/u, "Z");
}

function clearTimer(): void {
    if (sendTimer !== null) {
        clearTimeout(sendTimer);
        sendTimer = null;
    }
}

function initScene(): void {
    clearTimer();
    submitting.value = false;
    clockStep.value = 0;
    const b = subject.bindings.value as Partial<{
        state: FeedbackStoreState;
        draftCards: readonly ToolCardSampleItem[];
        issueRows: readonly IssueRowSampleItem[];
    }>;
    if (b.state !== undefined && b.draftCards !== undefined && b.issueRows !== undefined) {
        state.value = JSON.parse(JSON.stringify(toRaw(b.state))) as FeedbackStoreState;
        draftCards.value = b.draftCards;
        issueRows.value = b.issueRows;
    } else {
        const sample = buildToolCardsSample(locale.value);
        state.value = sample.built.state;
        draftCards.value = sample.draftCards;
        issueRows.value = sample.issueRows;
    }
    windowOpen.value = false;
    activeTab.value = "compose";
    activeDraftId.value = null;
    loadedDraftVersion.value = null;
    composeStep.value = "edit";
    previewVersion.value = null;
    previewVersionChanged.value = false;
    claimedDraftId.value = null;
    resultTitle.value = "";
    highlightedId.value = null;
}

watch(() => props.scene, initScene, {immediate: true});
watch(state, (value) => pushLabData(value), {immediate: true});
onBeforeUnmount(clearTimer);

function onOpenDraft(draftId: string): void {
    const {state: next, result} = openDraftByUser(state.value, draftId);
    state.value = next;
    record("openDraftFromCard", result);
    if (result.ok) {
        activeDraftId.value = result.draft.id;
        loadedDraftVersion.value = result.draft.version;
        claimedDraftId.value = result.claimed ? result.draft.id : null;
        composeStep.value = "edit";
        previewVersion.value = null;
        previewVersionChanged.value = false;
        activeTab.value = "compose";
        windowOpen.value = true;
    }
}

function onOpenPending(draftId: string): void {
    highlightedId.value = draftId;
    activeTab.value = "sent";
    windowOpen.value = true;
    record("openPendingFromCard", {draftId});
}

function onOpenSent(draftId: string): void {
    highlightedId.value = draftId;
    activeTab.value = "sent";
    windowOpen.value = true;
    record("openSentFromCard", {draftId});
}

function onCreateDraft(): void {
    const {state: next, result} = createUserDraft(state.value, nextIso());
    state.value = next;
    if (result.ok) {
        activeDraftId.value = result.draft.id;
        loadedDraftVersion.value = result.draft.version;
        claimedDraftId.value = null;
        composeStep.value = "edit";
        activeTab.value = "compose";
    }
}

function onEditDraft(draftId: string, patch: DraftPatch): void {
    const {state: next, result} = editDraft(state.value, draftId, patch, loadedDraftVersion.value ?? 1, nextIso());
    state.value = next;
    if (result.ok) {
        loadedDraftVersion.value = result.draft.version;
        if (composeStep.value === "preview") previewVersion.value = result.draft.version;
    }
}

function onEnterPreview(): void {
    if (activeDraftId.value === null) return;
    const prepared = prepareNextStep(state.value, activeDraftId.value);
    if (prepared.ok) {
        previewVersion.value = prepared.draftVersion;
        composeStep.value = "preview";
    }
}

function onSendDraft(): void {
    if (submitting.value || activeDraftId.value === null || previewVersion.value === null) return;
    const confirmed = confirmDraftToPending(state.value, activeDraftId.value, previewVersion.value, network.value, nextIso());
    state.value = confirmed.state;
    if (!confirmed.result.ok) return;
    const queued = confirmed.result.pending;
    resultTitle.value = queued.payload.title;
    submitting.value = true;
    const outcome = sendOutcome.value;
    clearTimer();
    sendTimer = setTimeout(() => {
        sendTimer = null;
        const settled = settlePendingFeedback(state.value, queued.messageId, outcome, nextIso(), {requestReachedNetwork: true});
        state.value = settled.state;
        submitting.value = false;
        if (!settled.result.ok) return;
        if (settled.result.outcome === "recorded") {
            activeDraftId.value = null;
            loadedDraftVersion.value = null;
            composeStep.value = "result-recorded";
        } else if (settled.result.outcome === "uncertain") {
            activeDraftId.value = null;
            loadedDraftVersion.value = null;
            composeStep.value = "result-uncertain";
        } else {
            activeDraftId.value = settled.result.draft.id;
            loadedDraftVersion.value = settled.result.draft.version;
            composeStep.value = "edit";
        }
    }, 450);
}

const outcomeOptions = [
    {value: "recorded", label: "发送结果：记入"},
    {value: "uncertain", label: "发送结果：结果不明"},
    {value: "invalid", label: "发送结果：不合格"},
];

const networkOptions = [
    {value: "ok", label: "联网条件：成立"},
    {value: "dev", label: "联网条件：开发构建"},
    {value: "env", label: "联网条件：环境变量关"},
];
</script>

<template>
    <div class="fb-cards-fixture">
        <LabFixtureControls>
            <div class="fb-cards-controls">
                <Select
                    :model-value="sendOutcome"
                    :options="outcomeOptions"
                    size="sm"
                    aria-label="这次发送的结果"
                    @update:model-value="(value: string) => (sendOutcome = value as SendSimulationOutcome)"
                />
                <Select
                    :model-value="network"
                    :options="networkOptions"
                    size="sm"
                    aria-label="联网条件成立否"
                    @update:model-value="(value: string) => (network = value as NetworkPrerequisite)"
                />
                <Button
                    size="sm"
                    :variant="inspectorOpen ? 'accent' : 'secondary'"
                    icon-class="i-lucide-braces"
                    data-toggle-inspector
                    @click="inspectorOpen = !inspectorOpen"
                >{{ inspectorOpen ? "收起数据" : "数据" }}</Button>
                <Button size="sm" variant="ghost" @click="initScene">重置</Button>
            </div>
        </LabFixtureControls>

        <FeedbackToolCards
            :state="state"
            :draft-cards="draftCards"
            :issue-rows="issueRows"
            :section="section"
            :locale="locale"
            data-lab-subject
            @open-draft="onOpenDraft"
            @open-pending="onOpenPending"
            @open-sent="onOpenSent"
        />

        <FeedbackWindow
            v-model:open="windowOpen"
            v-model:active-tab="activeTab"
            :state="state"
            :active-draft-id="activeDraftId"
            :loaded-draft-version="loadedDraftVersion"
            :compose-step="composeStep"
            :preview-version="previewVersion"
            :preview-version-changed="previewVersionChanged"
            :claimed-draft-id="claimedDraftId"
            :result-title="resultTitle"
            :highlighted-id="highlightedId"
            :submitting="submitting"
            :network="network"
            :issue-prerequisite="issuePrerequisite"
            :locale="locale"
            @create-draft="onCreateDraft"
            @open-draft="onOpenDraft"
            @edit-draft="onEditDraft"
            @reload-draft="(id) => (loadedDraftVersion = state.messages.drafts.find((d) => d.id === id)?.version ?? null)"
            @delete-draft="(id) => {state = deleteDraft(state, id); if (activeDraftId === id) {activeDraftId = null; loadedDraftVersion = null;}}"
            @enter-preview="onEnterPreview"
            @leave-preview="composeStep = 'edit'"
            @send-draft="onSendDraft"
            @cancel-pending="(id) => (state = cancelPendingFeedback(state, id, nextIso()).state)"
            @abandon-pending="(id) => (state = abandonPendingFeedback(state, id))"
            @delete-sent="(id) => (state = deleteSentFeedback(state, id))"
            @answer-issues="(choice) => (state = choice === 'auto' ? flushPendingIssueReports(answerIssueReportsSetting(state, choice), issuePrerequisite, sendOutcome, nextIso()) : answerIssueReportsSetting(state, choice))"
            @delete-issue="(id) => (state = deleteIssueReport(state, id))"
            @clear-issues="state = clearIssueReports(state)"
        />

        <StoreInspector v-model:open="inspectorOpen" :state="state" :locale="locale" />
    </div>
</template>

<style scoped>
.fb-cards-fixture {
    width: 100%;
    max-width: 584px;
    padding: var(--space-3);
}

.fb-cards-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
}
</style>
