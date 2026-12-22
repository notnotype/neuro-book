<script setup lang="ts">
/**
 * 设置窗口“问卷与反馈”一组的 Lab 场景。配置服务来自设置场景的局部宿主（用户层在内存里，页面拿到的是 `nbook.feedback` 自己的配置服务）；宿主读到的
 * 状态、正在取消的问卷与可不可写取场景的 props 层。写失败交给窗口的通知、“参加”“取消发送”改记进事件 tab。场景 id 里有两种要宿主
 * 配合：`invites-off` 开头的把用户层的“有问卷时邀请我”设成关，`write-failed` 让写都失败；`-english` 结尾的用英文界面。
 * “Agent 碰到问题时”与“记下的问题”接内存版的问题报告来源（`memory-issues.ts`）和真实的 `IssuesStore`，点选项走真实的回答；`issue-` 开头的场景定初值：
 * `issue-auto`、`issue-never` 已回答，`issue-blocked-<原因>` 前提不成立，其余没回答。
 */
import {Button} from "@notnotype/nb-ui/components";
import {onBeforeUnmount, ref} from "vue";

import {feedbackSettings} from "nbook/plugins/feedback/shared/contracts";
import type {SettingsPageContext} from "nbook/plugins/settings/web/contracts";
import {createSettingsHost} from "nbook/plugins/settings/web/lab/settings-host";

import {LabFixtureControls, type LabFixtureProps, useLabEventSink, useLabSubject} from "nbook/plugins/lab/web/scene-kit";

import type {IssueBlocked} from "../../shared/issues";
import SurveySettingsPage from "../components/SurveySettingsPage.vue";
import {IssuesStore} from "../issues";
import {useFeedbackText} from "../text";
import {createMemoryIssues} from "./memory-issues";
import {planFor} from "./window-samples";

const props = defineProps<LabFixtureProps>();
const record = useLabEventSink();
const subject = useLabSubject<typeof SurveySettingsPage>(() => props.input, ["join", "cancel", "open"]);
const scene = props.scene.replace(/-english$/u, "");

const BLOCKS: Readonly<Record<string, IssueBlocked>> = {"issue-blocked-dev": "dev", "issue-blocked-env": "env", "issue-blocked-basic-off": "basic-off", "issue-blocked-no-notice": "no-notice"};
const issuesApi = createMemoryIssues({setting: scene === "issue-auto" ? "auto" : scene === "issue-never" ? "never" : null, blocked: BLOCKS[scene] ?? null, reports: planFor("issues-list", "zh-CN").issues?.reports ?? []});
const issues = new IssuesStore({api: issuesApi, warn: (event, message) => record("warn", {event, message})});
void issues.start();
onBeforeUnmount(() => issues.stop());

const {invites} = feedbackSettings.settings;
const host = createSettingsHost({
    settings: [{plugin: "nbook.feedback", definition: invites}],
    sections: [],
    user: {values: scene.startsWith("invites-off") ? {[invites.key]: false} : {}},
    notify: (input) => record("notify", input),
    report: (message) => record("report", message),
});
onBeforeUnmount(() => host.dispose());
const settings = host.service("nbook.feedback");
const failing = ref(scene === "write-failed");
if (failing.value) host.user.failWrites("write-failed");
function toggleFailing(): void {
    failing.value = !failing.value;
    host.user.failWrites(failing.value ? "write-failed" : null);
}

const reportWriteFailure: SettingsPageContext["reportWriteFailure"] = (subject, failure) => record("reportWriteFailure", {subject, ...failure});

// 同宿主（`web/settings-page.ts`）：回答没写到服务端时交给窗口的写入失败通知。
const text = useFeedbackText();
async function answerIssueSetting(value: "auto" | "never"): Promise<void> {
    await issues.answer(value);
    if (issues.failure.value === "answer") reportWriteFailure(text("page.issues.title"), {reason: text("page.issues.writeFailed")});
}
</script>

<template>
    <div class="flex h-full w-full flex-col gap-3">
        <LabFixtureControls>
            <Button size="sm" variant="secondary" @click="toggleFailing">{{ failing ? "恢复写入" : "让写入失败" }}</Button>
        </LabFixtureControls>
        <div class="survey-settings-fixture">
            <SurveySettingsPage v-bind="subject.bindings.value" :settings="settings" :report-write-failure="reportWriteFailure" :issue-status="issues.status.value" :issue-counts="{total: issues.reports.value.length, pending: issues.pending.value.length}" can-open data-lab-subject @answer-issue-setting="(value) => void answerIssueSetting(value)" />
        </div>
    </div>
</template>

<style scoped>
.survey-settings-fixture {
    width: 100%;
    max-width: 720px;
    padding: 0 var(--space-5);
}
</style>
