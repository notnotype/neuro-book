<script setup lang="ts">
/**
 * 反馈窗口的 Lab 场景：会话与服务端都不在场景输入里（输入只能是 JSON），夹具按场景 id 从 `window-samples.ts` 取样本，建一份内存版
 * `MessagesApi` 与真实的 `FeedbackSession`，把窗口开到场景要的样子。控件改发送结局、联网前提，模拟别处改草稿与断线。
 * “重置”整份重建；窗口里的所有动作都是真实会话在内存 API 上走的路径。“Agent 遇到的问题”页接内存版的问题报告来源（`memory-issues.ts`）：
 * 控件改前提、模拟设置页回答、模拟 Agent 记下一份新报告。
 */
import {Button, Select} from "@notnotype/nb-ui/components";
import {onBeforeUnmount, ref, shallowRef} from "vue";

import {LabFixtureControls, type LabFixtureProps, useLabEventSink, useLabSubject} from "nbook/plugins/lab/web/scene-kit";

import type {IssueBlocked} from "../../shared/issues";
import FeedbackWindow from "../components/FeedbackWindow.vue";
import {IssuesStore} from "../issues";
import {FeedbackSession} from "../session";
import {MemoryMessagesApi} from "./memory-api";
import type {MemoryConfirmOutcome} from "./memory-api";
import {sceneLocale} from "./feedback-text";
import {createMemoryIssues, issueView} from "./memory-issues";
import type {MemoryIssues} from "./memory-issues";
import {planFor, SAMPLE_NOW, sampleEnvironment, sampleSessionTitle} from "./window-samples";

const props = defineProps<LabFixtureProps>();
const record = useLabEventSink();
const subject = useLabSubject<typeof FeedbackWindow>(() => props.input, ["closed"]);

// 场景 id 以 `english` 结尾的用英文样本与英文界面（与 `withFeedbackText` 同一判据）。
const language = sceneLocale(props.scene) === "en-US" ? "en-US" : "zh-CN";
const environment = sampleEnvironment(language);
const sessionTitle = sampleSessionTitle(language);

const api = shallowRef<MemoryMessagesApi | null>(null);
const session = shallowRef<FeedbackSession | null>(null);
const issuesApi = shallowRef<MemoryIssues | null>(null);
const issues = shallowRef<IssuesStore | null>(null);
const blocked = ref<IssueBlocked | "ok">("ok");
const outcome = ref<MemoryConfirmOutcome>("recorded");
const network = ref<"ok" | "dev" | "env">("ok");
const disconnected = ref(false);
const generation = ref(0);
/** “读取中”场景里被暂停的第一次读；“读取完成”放行。 */
const releases = shallowRef<ReadonlyArray<() => void>>([]);

/** 整份重建：新的内存 API、新的会话，窗口换一份 key 重新挂。 */
async function boot(): Promise<void> {
    await session.value?.stop();
    issues.value?.stop();
    const plan = planFor(props.scene, language);
    // 保存与发送慢一点，“保存中…”和提交中的加载态才看得见。
    const memory = new MemoryMessagesApi({seed: plan.seed, latency: {save: 250, confirm: 900}});
    memory.network = plan.network;
    memory.confirmOutcome = plan.confirmOutcome;
    outcome.value = plan.confirmOutcome;
    network.value = plan.network;
    disconnected.value = false;
    const created = new FeedbackSession({api: memory, environment: () => ({...environment}), warn: (event, message) => record("warn", {event, message})});
    const memoryIssues = createMemoryIssues(plan.issues);
    const store = new IssuesStore({api: memoryIssues, warn: (event, message) => record("warn", {event, message})});
    releases.value = plan.startup === "loading" ? [memory.holdIndex(), memoryIssues.holdReads()] : [];
    if (plan.startup === "failed") {
        memory.broken = true;
        memoryIssues.failCalls(true);
        disconnected.value = true;
    }
    const started = Promise.all([created.start(), store.start()]);
    // 读取中的场景不等读完：窗口先开着，读取被暂停。
    if (plan.startup !== "loading") await started;
    await plan.open(created, memory);
    blocked.value = memoryIssues.current.blocked ?? "ok";
    api.value = memory;
    issuesApi.value = memoryIssues;
    issues.value = store;
    session.value = created;
    generation.value += 1;
    subject.write("model", "open", true);
}
void boot();
onBeforeUnmount(() => {
    issues.value?.stop();
    void session.value?.stop();
});

const OUTCOMES = [
    {value: "recorded", label: "发送结果：记入"},
    {value: "uncertain", label: "发送结果：结果不明"},
    {value: "returned", label: "发送结果：被退回"},
];
const NETWORKS = [
    {value: "ok", label: "联网条件：成立"},
    {value: "dev", label: "联网条件：开发构建"},
    {value: "env", label: "联网条件：环境变量关"},
];

function chooseOutcome(value: string): void {
    const found = OUTCOMES.find((option) => option.value === value);
    if (found === undefined || api.value === null) return;
    outcome.value = found.value as MemoryConfirmOutcome;
    api.value.confirmOutcome = outcome.value;
}

function chooseNetwork(value: string): void {
    const found = NETWORKS.find((option) => option.value === value);
    if (found === undefined || api.value === null) return;
    network.value = found.value as "ok" | "dev" | "env";
    api.value.network = network.value;
    // 联网前提是索引的一部分：断线重连的路径刚好重读它。
    api.value.reconnect();
}

const BLOCKS = [
    {value: "ok", label: "发送前提：成立"},
    {value: "dev", label: "发送前提：此构建不发送"},
    {value: "env", label: "发送前提：环境变量关"},
    {value: "basic-off", label: "发送前提：基础统计已关"},
    {value: "no-notice", label: "发送前提：没看过说明"},
];

function chooseBlocked(value: string): void {
    const found = BLOCKS.find((option) => option.value === value);
    if (found === undefined || issuesApi.value === null) return;
    blocked.value = found.value as IssueBlocked | "ok";
    issuesApi.value.setBlocked(blocked.value === "ok" ? null : blocked.value);
}

/** 像设置页的发送设置行那样回答（服务端监听设置，来源不分）。 */
const answerElsewhere = (): void => issuesApi.value?.setSetting("auto");

let recorded = 0;
/** 像 Agent 调了 `report_issue` 那样记下一份新报告。 */
function recordIssue(): void {
    recorded += 1;
    issuesApi.value?.record(issueView(`i-new-${recorded}`, {at: SAMPLE_NOW + recorded * 60_000, tool: "bash", issue: language === "en-US" ? "A newly recorded problem." : "刚记下的一个问题。", environment: {...environment}}));
}

function editElsewhere(): void {
    const id = session.value?.buffer.value?.id;
    if (id === undefined || api.value === null) return;
    api.value.editElsewhere(id, {body: language === "en-US" ? "Edited in another window." : "在另一个窗口里改过。"});
}

function toggleConnection(): void {
    if (api.value === null) return;
    disconnected.value = !disconnected.value;
    api.value.broken = disconnected.value;
    issuesApi.value?.failCalls(disconnected.value);
    if (!disconnected.value) {
        api.value.reconnect();
        issuesApi.value?.reconnect();
    }
}

function finishLoading(): void {
    for (const release of releases.value) release();
    releases.value = [];
}

const show = (): void => subject.write("model", "open", true);
</script>

<template>
    <div class="flex h-full w-full flex-col">
        <LabFixtureControls>
            <Select :model-value="outcome" :options="OUTCOMES" size="sm" aria-label="这次发送的结果" @update:model-value="chooseOutcome" />
            <Select :model-value="network" :options="NETWORKS" size="sm" aria-label="联网条件" @update:model-value="chooseNetwork" />
            <Select :model-value="blocked" :options="BLOCKS" size="sm" aria-label="发送前提" @update:model-value="chooseBlocked" />
            <Button size="sm" variant="secondary" data-sim-issue-answer @click="answerElsewhere">模拟设置页回答：自动发送</Button>
            <Button size="sm" variant="secondary" data-sim-issue-record @click="recordIssue">模拟 Agent 记下一份报告</Button>
            <Button size="sm" variant="secondary" :disabled="session === null" data-sim-external-edit @click="editElsewhere">模拟别处改草稿</Button>
            <Button size="sm" variant="secondary" :disabled="releases.length === 0" data-sim-finish-loading @click="finishLoading">读取完成</Button>
            <Button size="sm" variant="secondary" data-sim-disconnect @click="toggleConnection">{{ disconnected ? "恢复连接" : "断开连接" }}</Button>
            <Button size="sm" variant="secondary" @click="show">显示窗口</Button>
            <Button size="sm" variant="ghost" @click="boot">重置</Button>
        </LabFixtureControls>

        <FeedbackWindow v-if="session !== null" :key="generation" v-bind="subject.bindings.value" :session="session" :environment="() => environment" :session-title="sessionTitle" :issues="issues" data-lab-subject />
    </div>
</template>
