<script setup lang="ts">
/**
 * FeedbackWindow 的 Lab 场景夹具：从 Lab input 读取初始快照，随后由 model.ts 纯函数推进状态，
 * 模拟发送在途延迟与外部并发写入，在 LabFixtureControls 暴露发送结果、联网条件、报告前提与“数据”面板入口。
 */
import {Button, Select} from "@notnotype/nb-ui/components";
import {computed, onBeforeUnmount, ref, toRaw, watch} from "vue";

import {LabFixtureControls, type LabFixtureProps, useLabDataSink, useLabEventSink, useLabSubject} from "../../scene-kit";
import FeedbackWindow, {type ComposeStep} from "./FeedbackWindowDraft.vue";
import StoreInspector from "./StoreInspector.vue";
import {
    abandonPendingFeedback,
    answerIssueReportsSetting,
    bumpDraftExternally,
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
import {buildWindowSample} from "./samples";
import {localeFromScene} from "./settings-bridge";

const props = defineProps<LabFixtureProps>();
const record = useLabEventSink();
const pushLabData = useLabDataSink();
const subject = useLabSubject<typeof FeedbackWindow>(() => props.input);

const locale = computed<FeedbackLocale>(() => localeFromScene(props.scene));
const open = ref(true);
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
const focusBodyOnOpen = ref(false);

const sendOutcome = ref<SendSimulationOutcome>("recorded");
const network = ref<NetworkPrerequisite>("ok");
const issuePrerequisite = ref<IssuePrerequisite>("ok");
const clockStep = ref(0);
let sendTimer: ReturnType<typeof setTimeout> | null = null;

function nextIso(): string {
    clockStep.value += 1;
    const base = Date.parse("2026-12-09T12:31:00Z");
    return new Date(base + clockStep.value * 1000).toISOString().replace(/\.\d{3}Z$/u, "Z");
}

function clearTimer(): void {
    if (sendTimer !== null) {
        clearTimeout(sendTimer);
        sendTimer = null;
    }
}

const state = ref<FeedbackStoreState>(buildWindowSample("from-help", "zh-CN").state);

function cloneState(source: FeedbackStoreState): FeedbackStoreState {
    return JSON.parse(JSON.stringify(toRaw(source))) as FeedbackStoreState;
}

function initScene(): void {
    clearTimer();
    submitting.value = false;
    clockStep.value = 0;
    const b = subject.bindings.value as Partial<{
        state: FeedbackStoreState;
        activeTab: FeedbackTab;
        activeDraftId: string | null;
        loadedDraftVersion: number | null;
        composeStep: ComposeStep;
        previewVersion: number | null;
        previewVersionChanged: boolean;
        claimedDraftId: string | null;
        resultTitle: string;
        highlightedId: string | null;
        network: NetworkPrerequisite;
        issuePrerequisite: IssuePrerequisite;
        focusBodyOnOpen: boolean;
        open: boolean;
    }>;
    state.value = b.state !== undefined ? cloneState(b.state) : buildWindowSample("from-help", locale.value).state;
    activeDraftId.value = b.activeDraftId ?? null;
    loadedDraftVersion.value = b.loadedDraftVersion ?? null;
    activeTab.value = b.activeTab ?? "compose";
    composeStep.value = b.composeStep ?? "edit";
    previewVersion.value = b.previewVersion ?? null;
    previewVersionChanged.value = b.previewVersionChanged ?? false;
    claimedDraftId.value = b.claimedDraftId ?? null;
    resultTitle.value = b.resultTitle ?? "";
    highlightedId.value = b.highlightedId ?? null;
    focusBodyOnOpen.value = b.focusBodyOnOpen ?? false;
    network.value = b.network ?? "ok";
    issuePrerequisite.value = b.issuePrerequisite ?? "ok";
    sendOutcome.value = "recorded";
    open.value = b.open ?? true;
}

watch(() => props.scene, initScene, {immediate: true});
watch(state, (value) => pushLabData(value), {immediate: true});
onBeforeUnmount(clearTimer);

function syncLoadedVersion(draftId: string | null): void {
    const draft = draftId === null ? null : (state.value.messages.drafts.find((item) => item.id === draftId) ?? null);
    loadedDraftVersion.value = draft?.version ?? null;
}

function onCreateDraft(): void {
    const {state: next, result} = createUserDraft(state.value, nextIso());
    state.value = next;
    record("createDraft", result);
    if (result.ok) {
        activeDraftId.value = result.draft.id;
        loadedDraftVersion.value = result.draft.version;
        claimedDraftId.value = null;
        composeStep.value = "edit";
        previewVersion.value = null;
        previewVersionChanged.value = false;
        activeTab.value = "compose";
    }
}

function openFromHelpMenu(): void {
    open.value = true;
    focusBodyOnOpen.value = true;
    onCreateDraft();
    record("command.nbook.feedback.open");
}

function onOpenDraft(draftId: string): void {
    const {state: next, result} = openDraftByUser(state.value, draftId);
    state.value = next;
    record("openDraftByUser", result);
    if (result.ok) {
        activeDraftId.value = result.draft.id;
        loadedDraftVersion.value = result.draft.version;
        claimedDraftId.value = result.claimed ? result.draft.id : null;
        composeStep.value = "edit";
        previewVersion.value = null;
        previewVersionChanged.value = false;
        highlightedId.value = null;
        activeTab.value = "compose";
    }
}

function onEditDraft(draftId: string, patch: DraftPatch): void {
    const expected = loadedDraftVersion.value ?? 1;
    const prevOwner = state.value.messages.drafts.find((item) => item.id === draftId)?.owner;
    const {state: next, result} = editDraft(state.value, draftId, patch, expected, nextIso());
    state.value = next;
    if (result.ok) {
        loadedDraftVersion.value = result.draft.version;
        if (prevOwner === "agent" && result.draft.owner === "user") {
            claimedDraftId.value = result.draft.id;
            record("claimDraftOnEdit", {draftId});
        }
        // 在预览步切换“附上应用版本与环境”是用户主动修改，同步推进预览基准版本。
        if (composeStep.value === "preview") {
            previewVersion.value = result.draft.version;
            previewVersionChanged.value = false;
        }
    } else {
        record("editDraftRejected", result);
    }
}

function onReloadDraft(draftId: string): void {
    syncLoadedVersion(draftId);
    previewVersionChanged.value = false;
    record("reloadDraft", {draftId, version: loadedDraftVersion.value});
}

function onDeleteDraft(draftId: string): void {
    state.value = deleteDraft(state.value, draftId);
    if (activeDraftId.value === draftId) {
        activeDraftId.value = null;
        loadedDraftVersion.value = null;
        composeStep.value = "edit";
        previewVersion.value = null;
        previewVersionChanged.value = false;
    }
    record("deleteDraft", {draftId});
}

function onEnterPreview(): void {
    if (activeDraftId.value === null) return;
    const prepared = prepareNextStep(state.value, activeDraftId.value);
    record("prepareNextStep", {ok: prepared.ok});
    if (prepared.ok) {
        previewVersion.value = prepared.draftVersion;
        previewVersionChanged.value = false;
        composeStep.value = "preview";
    }
}

function onLeavePreview(): void {
    composeStep.value = "edit";
    previewVersionChanged.value = false;
    syncLoadedVersion(activeDraftId.value);
}

function onSendDraft(): void {
    if (submitting.value || activeDraftId.value === null || previewVersion.value === null) return;
    const confirmed = confirmDraftToPending(state.value, activeDraftId.value, previewVersion.value, network.value, nextIso());
    state.value = confirmed.state;
    record("confirmDraftToPending", confirmed.result);
    if (!confirmed.result.ok) {
        if (confirmed.result.code === "version-changed") {
            previewVersionChanged.value = true;
            // 界面随 state 刷新成最新全文后，把基准版本推进到这一屏正在展示的版本，用户再看一遍即可点发送。
            previewVersion.value = confirmed.result.current.version;
            loadedDraftVersion.value = confirmed.result.current.version;
        }
        return;
    }

    const queued = confirmed.result.pending;
    resultTitle.value = queued.payload.title;
    previewVersionChanged.value = false;
    submitting.value = true;
    const outcome = sendOutcome.value;
    clearTimer();
    sendTimer = setTimeout(() => {
        sendTimer = null;
        const settled = settlePendingFeedback(state.value, queued.messageId, outcome, nextIso(), {
            requestReachedNetwork: true,
        });
        state.value = settled.state;
        submitting.value = false;
        record("settlePendingFeedback", settled.result);
        if (!settled.result.ok) return;
        if (settled.result.outcome === "recorded") {
            activeDraftId.value = null;
            loadedDraftVersion.value = null;
            highlightedId.value = settled.result.sent.messageId;
            composeStep.value = "result-recorded";
        } else if (settled.result.outcome === "uncertain") {
            activeDraftId.value = null;
            loadedDraftVersion.value = null;
            highlightedId.value = settled.result.pending.messageId;
            composeStep.value = "result-uncertain";
        } else {
            activeDraftId.value = settled.result.draft.id;
            loadedDraftVersion.value = settled.result.draft.version;
            previewVersion.value = null;
            composeStep.value = "edit";
        }
    }, 450);
}

function onCancelPending(messageId: string): void {
    const {state: next, result} = cancelPendingFeedback(state.value, messageId, nextIso());
    state.value = next;
    record("cancelPendingFeedback", result);
    if (result.ok) highlightedId.value = result.draft.id;
}

function onAbandonPending(messageId: string): void {
    state.value = abandonPendingFeedback(state.value, messageId);
    record("abandonPendingFeedback", {messageId});
}

function onDeleteSent(messageId: string): void {
    state.value = deleteSentFeedback(state.value, messageId);
    record("deleteSentFeedback", {messageId});
}

function onAnswerIssues(choice: "auto" | "never"): void {
    let next = answerIssueReportsSetting(state.value, choice);
    if (choice === "auto") {
        next = flushPendingIssueReports(next, issuePrerequisite.value, sendOutcome.value, nextIso());
    }
    state.value = next;
    record("answerIssueReportsSetting", {choice});
}

function onDeleteIssue(reportId: string): void {
    state.value = deleteIssueReport(state.value, reportId);
    record("deleteIssueReport", {reportId});
}

function onClearIssues(): void {
    state.value = clearIssueReports(state.value);
    record("clearIssueReports");
}

function simulateExternalEdit(): void {
    if (activeDraftId.value === null) return;
    const note = locale.value === "en-US" ? "[Updated from another window]" : "［来自另一窗口的补充］";
    const {state: next, result} = bumpDraftExternally(state.value, activeDraftId.value, note, nextIso());
    state.value = next;
    record("simulateExternalEdit", result);
}

function simulateRetryFirstPending(): void {
    const target = state.value.messages.pending[0];
    if (target === undefined || network.value !== "ok") return;
    const {state: next, result} = settlePendingFeedback(state.value, target.messageId, sendOutcome.value, nextIso(), {
        requestReachedNetwork: true,
    });
    state.value = next;
    record("retryPendingFeedback", result);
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

const issuePrereqOptions = [
    {value: "ok", label: "报告前提：成立"},
    {value: "dev", label: "报告前提：开发构建"},
    {value: "env", label: "报告前提：环境变量关"},
    {value: "telemetry-off", label: "报告前提：基础统计已关"},
    {value: "notice-unseen", label: "报告前提：未看发送说明"},
];
</script>

<template>
    <div class="relative flex h-full w-full flex-col">
        <LabFixtureControls>
            <div class="fb-controls">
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
                <Select
                    :model-value="issuePrerequisite"
                    :options="issuePrereqOptions"
                    size="sm"
                    aria-label="问题报告前提"
                    @update:model-value="(value: string) => (issuePrerequisite = value as IssuePrerequisite)"
                />
                <Button
                    size="sm"
                    variant="secondary"
                    :disabled="activeDraftId === null || submitting"
                    data-sim-external-edit
                    @click="simulateExternalEdit"
                >模拟别处改草稿</Button>
                <Button
                    size="sm"
                    variant="secondary"
                    :disabled="state.messages.pending.length === 0 || network !== 'ok'"
                    data-sim-retry-pending
                    @click="simulateRetryFirstPending"
                >重试首条待发</Button>
                <Button size="sm" variant="secondary" data-sim-help-open @click="openFromHelpMenu">帮助：发送反馈</Button>
                <Button size="sm" variant="secondary" @click="open = true">显示窗口</Button>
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

        <FeedbackWindow
            v-model:open="open"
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
            :focus-body-on-open="focusBodyOnOpen"
            :locale="locale"
            data-lab-subject
            @create-draft="onCreateDraft"
            @open-draft="onOpenDraft"
            @edit-draft="onEditDraft"
            @reload-draft="onReloadDraft"
            @delete-draft="onDeleteDraft"
            @enter-preview="onEnterPreview"
            @leave-preview="onLeavePreview"
            @send-draft="onSendDraft"
            @cancel-pending="onCancelPending"
            @abandon-pending="onAbandonPending"
            @delete-sent="onDeleteSent"
            @answer-issues="onAnswerIssues"
            @delete-issue="onDeleteIssue"
            @clear-issues="onClearIssues"
        />

        <StoreInspector v-model:open="inspectorOpen" :state="state" :locale="locale" />
    </div>
</template>

<style scoped>
.fb-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
}
</style>
