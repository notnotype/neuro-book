<script setup lang="ts">
/**
 * FeedbackSettingsView 的 Lab 场景夹具：接入真实内存版 SettingsHost 以渲染 SettingsRow，
 * 同步调用 model.ts 纯函数变更报告设置与待发报告状态，并提供可收起“数据”面板。
 */
import {Button, Select} from "@notnotype/nb-ui/components";
import {computed, onBeforeUnmount, ref, watch} from "vue";

import {createSettingsHost} from "nbook/plugins/settings/web/lab/settings-host";

import {LabFixtureControls, type LabFixtureProps, useLabDataSink, useLabEventSink, useLabSubject} from "../../scene-kit";
import FeedbackSettingsView from "./FeedbackSettingsView.vue";
import StoreInspector from "./StoreInspector.vue";
import {
    answerIssueReportsSetting,
    cancelPrototypeSurvey,
    flushPendingIssueReports,
    type FeedbackLocale,
    type FeedbackStoreState,
    type IssuePrerequisite,
    type IssueReportSetting,
    type NetworkPrerequisite,
    type SendSimulationOutcome,
} from "./model";
import {buildSettingsSample} from "./samples";
import {DRAFT_FEEDBACK_PLUGIN, draftFeedbackSettings, localeFromScene} from "./settings-bridge";

const props = defineProps<LabFixtureProps>();
const record = useLabEventSink();
const pushLabData = useLabDataSink();
const subject = useLabSubject<typeof FeedbackSettingsView>(() => props.input);

const locale = computed<FeedbackLocale>(() => localeFromScene(props.scene));
const {issueReports, invites} = draftFeedbackSettings.settings;

const host = createSettingsHost({
    settings: [
        {plugin: DRAFT_FEEDBACK_PLUGIN, definition: issueReports},
        {plugin: DRAFT_FEEDBACK_PLUGIN, definition: invites},
    ],
    sections: [],
    user: {},
    notify: (input) => record("notify", input),
    report: (message) => record("report", message),
});
onBeforeUnmount(() => host.dispose());
const settings = host.service(DRAFT_FEEDBACK_PLUGIN);

const state = ref<FeedbackStoreState>(buildSettingsSample("unasked", "zh-CN"));
const sendOutcome = ref<SendSimulationOutcome>("recorded");
const surveyNetwork = ref<NetworkPrerequisite>("ok");
const issuePrerequisite = ref<IssuePrerequisite>("ok");
const inspectorOpen = ref(false);

/** 仅将偏离默认的值写入内存 user 层，避免“没问过”和默认开启的开关出现“已修改”圆点与恢复按钮。 */
function writeInitialUserLayer(next: FeedbackStoreState): void {
    const values: Record<string, unknown> = {};
    if (next.issueReports.setting !== "unasked") values[issueReports.key] = next.issueReports.setting;
    if (!next.surveyInvites) values[invites.key] = false;
    host.user.setText(Object.keys(values).length === 0 ? "{}\n" : `${JSON.stringify(values, null, 4)}\n`);
}

function initScene(): void {
    const b = subject.bindings.value as Partial<{
        issueSetting: IssueReportSetting;
        issuePrerequisite: IssuePrerequisite;
        surveyNetwork: NetworkPrerequisite;
    }>;
    const initialSetting = b.issueSetting ?? "unasked";
    const built = buildSettingsSample(initialSetting, locale.value);
    state.value = built;
    issuePrerequisite.value = b.issuePrerequisite ?? "ok";
    surveyNetwork.value = b.surveyNetwork ?? "ok";
    sendOutcome.value = "recorded";
    writeInitialUserLayer(built);
}

watch(() => props.scene, initScene, {immediate: true});
watch(state, (value) => pushLabData(value), {immediate: true});
watch(
    () => settings.inspect(issueReports).user,
    (layer) => {
        if (layer.status === "ok" && !Object.hasOwn(layer, "value") && state.value.issueReports.setting !== "unasked") {
            state.value = {
                ...state.value,
                issueReports: {...state.value.issueReports, setting: "unasked"},
            };
            record("resetIssueReportsSetting");
        }
    },
    {deep: true},
);

watch(
    () => settings.inspect(invites).user,
    (layer) => {
        if (layer.status === "ok" && !Object.hasOwn(layer, "value") && !state.value.surveyInvites) {
            state.value = {...state.value, surveyInvites: true};
            record("resetInvitesSetting", {value: true});
        }
    },
    {deep: true},
);

async function onChooseIssueSetting(choice: "auto" | "never"): Promise<void> {
    let next = answerIssueReportsSetting(state.value, choice);
    if (choice === "auto") {
        next = flushPendingIssueReports(next, issuePrerequisite.value, sendOutcome.value, "2026-12-09T12:35:00Z");
    }
    state.value = next;
    await settings.update(issueReports, choice, {layer: "user"});
    record("answerIssueReportsSetting", {choice});
}

async function onToggleInvites(value: boolean): Promise<void> {
    state.value = {...state.value, surveyInvites: value};
    await settings.update(invites, value, {layer: "user"});
    record("toggleInvites", {value});
}

function onCancelSurvey(surveyId: string): void {
    state.value = cancelPrototypeSurvey(state.value, surveyId);
    record("cancelSurvey", {surveyId});
}

const outcomeOptions = [
    {value: "recorded", label: "发送结果：记入"},
    {value: "uncertain", label: "发送结果：结果不明"},
    {value: "invalid", label: "发送结果：不合格"},
];

const issuePrereqOptions = [
    {value: "ok", label: "报告前提：成立"},
    {value: "dev", label: "报告前提：开发构建"},
    {value: "env", label: "报告前提：环境变量关"},
    {value: "telemetry-off", label: "报告前提：基础统计已关"},
    {value: "notice-unseen", label: "报告前提：未看发送说明"},
];

const networkOptions = [
    {value: "ok", label: "联网条件：成立"},
    {value: "dev", label: "联网条件：开发构建"},
    {value: "env", label: "联网条件：环境变量关"},
];
</script>

<template>
    <div class="fb-settings-fixture">
        <LabFixtureControls>
            <div class="fb-settings-controls">
                <Select
                    :model-value="sendOutcome"
                    :options="outcomeOptions"
                    size="sm"
                    aria-label="这次发送的结果"
                    @update:model-value="(value: string) => (sendOutcome = value as SendSimulationOutcome)"
                />
                <Select
                    :model-value="networkOptions.some((o) => o.value === surveyNetwork) ? surveyNetwork : 'ok'"
                    :options="networkOptions"
                    size="sm"
                    aria-label="联网条件成立否"
                    @update:model-value="(value: string) => (surveyNetwork = value as NetworkPrerequisite)"
                />
                <Select
                    :model-value="issuePrerequisite"
                    :options="issuePrereqOptions"
                    size="sm"
                    aria-label="报告前提"
                    @update:model-value="(value: string) => (issuePrerequisite = value as IssuePrerequisite)"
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

        <div class="fb-settings-fixture__inner" data-lab-subject>
            <FeedbackSettingsView
                :settings="settings"
                :issue-setting="state.issueReports.setting"
                :issue-prerequisite="issuePrerequisite"
                :survey-network="surveyNetwork"
                :surveys="state.surveys"
                :locale="locale"
                @choose-issue-setting="onChooseIssueSetting"
                @toggle-invites="onToggleInvites"
                @join-survey="(id) => record('joinSurvey', {surveyId: id})"
                @cancel-survey="onCancelSurvey"
            />
        </div>

        <StoreInspector v-model:open="inspectorOpen" :state="state" :locale="locale" />
    </div>
</template>

<style scoped>
.fb-settings-fixture {
    display: flex;
    justify-content: center;
    width: 100%;
    height: 100%;
    overflow-y: auto;
    padding: var(--space-6) var(--space-5);
}

.fb-settings-fixture__inner {
    width: 100%;
    max-width: 720px;
}

.fb-settings-controls {
    display: flex;
    flex-wrap: wrap;
    align-items: center;
    gap: var(--space-2);
}
</style>
