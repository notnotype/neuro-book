<script setup lang="ts">
import {
    Checkbox,
    ChoiceGroup,
    Field,
    Input,
    ModalDialog,
    NumberInput,
    Select,
    Textarea,
    type ChoiceGroupOption,
    type ChoiceGroupValue,
} from "@notnotype/nb-ui/components";
import {computed, onBeforeUnmount, onMounted, ref, watch} from "vue";
import {useRouter} from "vue-router";
import {ApiError, getJson, sendJson} from "../host/api.js";
import {isEditableTarget} from "../host/shortcuts.js";
import {
    generateCommandId,
    pickDefaultNodeId,
    shouldAcceptSnapshot,
    type SwarmApiStateData,
    type SwarmCommandPayload,
    type SwarmCommandResponse,
} from "../host/swarm.js";
import LoadState from "../parts/LoadState.vue";
import SwarmChangeRequests, {type ChangeDecisionReceipt} from "../parts/SwarmChangeRequests.vue";
import SwarmCockpitBar from "../parts/SwarmCockpitBar.vue";
import SwarmCommandInbox from "../parts/SwarmCommandInbox.vue";
import SwarmTopologyView from "../parts/SwarmTopologyView.vue";
import SwarmVisualCompare from "../parts/SwarmVisualCompare.vue";

/**
 * 通用原生蜂群实时视觉总控页（`/swarm/:workId`）。
 * - 每 5 秒顺序轮询 `GET /api/swarm/:workId/state`，标签页隐藏自动暂停；
 * - 按 `runId + stateRevision` 拒收乱序回包；断线时保留最后画面并禁用危险控制按钮；
 * - 所有写操作统一走同源 `POST /api/swarm/:workId/command`（带 CSRF），严格透传 202 / 409 回执。
 */
const props = defineProps<{workId: string}>();
const router = useRouter();

const POLL_INTERVAL_MS = 5_000;

const data = ref<SwarmApiStateData | null>(null);
const loading = ref(true);
const loadError = ref<ApiError | null>(null);
const pollStatus = ref<"live" | "polling" | "paused_hidden" | "stale" | "error">("polling");
const pollError = ref<string | null>(null);
const lastSyncedAt = ref<string | null>(null);

const selectedNodeId = ref<string | null>(null);
const viewMode = ref<"dag" | "org">("dag");
const visualCompareRef = ref<InstanceType<typeof SwarmVisualCompare> | null>(null);

const busyIntent = ref<string | null>(null);
const busyRequestId = ref<string | null>(null);
const crReceipts = ref<Record<string, ChangeDecisionReceipt>>({});
const inboxSubmitting = ref(false);
const lastInboxReceipt = ref<{ok: boolean; httpStatus: number; text: string} | null>(null);

// ---- 新增需求弹窗（owner_feature / owner_core） ----
const injectOpen = ref(false);
const injectKind = ref<"owner_feature" | "owner_core">("owner_feature");
const injectTitle = ref("");
const injectDescription = ref("");
const injectTeamId = ref("");
const injectCalls = ref<string>("4");
const injectBackwardCompatible = ref(true);
const injectMigrationPlan = ref("");
const injectStatusError = ref("");
const injectBusy = ref(false);

const injectKindOptions: ChoiceGroupOption[] = [
    {value: "owner_feature", label: "业务新需求（owner_feature）", iconClass: "i-lucide-sparkles"},
    {value: "owner_core", label: "Tier 0 核心插单（owner_core）", iconClass: "i-lucide-layers"},
];
const teamSelectOptions = computed(() =>
    (data.value?.topology.organization.l1DomainTeams ?? []).map((t) => ({
        value: t.teamId,
        label: `${t.teamId} · ${t.name}`,
    })),
);
const injectDirty = computed(() =>
    injectTitle.value.trim() !== "" || injectDescription.value.trim() !== "" || injectMigrationPlan.value.trim() !== "",
);
const injectConfirmDisabled = computed(() => {
    if (!injectTitle.value.trim() || !injectDescription.value.trim()) return true;
    if (injectKind.value === "owner_core" && !injectBackwardCompatible.value && !injectMigrationPlan.value.trim()) return true;
    return false;
});

function onInjectKindChange(value: ChoiceGroupValue): void {
    if (value === "owner_feature" || value === "owner_core") injectKind.value = value;
}

function openInjectDialog(): void {
    injectStatusError.value = "";
    if (!injectTeamId.value && teamSelectOptions.value.length > 0) {
        injectTeamId.value = teamSelectOptions.value[0]!.value;
    }
    injectOpen.value = true;
}

function resetInjectForm(): void {
    injectTitle.value = "";
    injectDescription.value = "";
    injectMigrationPlan.value = "";
    injectBackwardCompatible.value = true;
    injectCalls.value = "4";
    injectStatusError.value = "";
}

// ---- 5 秒顺序轮询 + 可见性暂停 + 乱序拒收 ----
let unmounted = false;
let pollTimer: ReturnType<typeof setTimeout> | null = null;
let inFlightController: AbortController | null = null;
let inFlightPromise: Promise<void> | null = null;

function clearPollTimer(): void {
    if (pollTimer !== null) {
        clearTimeout(pollTimer);
        pollTimer = null;
    }
}

function scheduleNextPoll(): void {
    clearPollTimer();
    if (unmounted) return;
    if (document.visibilityState === "hidden") {
        pollStatus.value = "paused_hidden";
        return;
    }
    pollTimer = setTimeout(() => {
        void pollOnce();
    }, POLL_INTERVAL_MS);
}

async function pollOnce(): Promise<void> {
    if (unmounted) return;
    if (inFlightPromise) return inFlightPromise;
    clearPollTimer();
    pollStatus.value = "polling";
    const controller = new AbortController();
    inFlightController = controller;

    const task = (async () => {
        try {
            const res = await getJson<SwarmApiStateData>(
                `/api/swarm/${encodeURIComponent(props.workId)}/state`,
                controller.signal,
            );
            if (unmounted) return;
            const currentSnap = data.value?.snapshot ?? null;
            const incomingSnap = res.data.snapshot;
            if (shouldAcceptSnapshot(currentSnap, incomingSnap)) {
                data.value = res.data;
                if (!selectedNodeId.value || !incomingSnap.nodes.some((n) => n.nodeId === selectedNodeId.value)) {
                    selectedNodeId.value = pickDefaultNodeId(res.data);
                }
            }
            loading.value = false;
            loadError.value = null;
            pollError.value = null;
            lastSyncedAt.value = new Date().toISOString();
            pollStatus.value = "live";
        } catch (error) {
            if (unmounted) return;
            if (error instanceof DOMException && error.name === "AbortError") return;
            const apiErr = error instanceof ApiError
                ? error
                : new ApiError(0, "network", error instanceof Error ? error.message : String(error));
            loading.value = false;
            if (!data.value) {
                loadError.value = apiErr;
            }
            pollError.value = apiErr.message;
            pollStatus.value = apiErr.status === 0 ? "error" : "stale";
        } finally {
            if (inFlightController === controller) inFlightController = null;
            inFlightPromise = null;
            scheduleNextPoll();
        }
    })();

    inFlightPromise = task;
    return task;
}

function onVisibilityChange(): void {
    if (document.visibilityState === "hidden") {
        clearPollTimer();
        pollStatus.value = "paused_hidden";
    } else {
        void pollOnce();
    }
}

// ---- 键盘快捷操作：Space 0ms 瞬切，← / → 切图 ----
function onKeydown(event: KeyboardEvent): void {
    if (injectOpen.value) return;
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (target && (isEditableTarget(target) || target.closest("button, a, [role='radio'], [role='dialog']"))) {
        if (event.key === " ") return;
    }
    if (target && isEditableTarget(target)) return;
    if (event.key === " ") {
        event.preventDefault();
        visualCompareRef.value?.flipInstant();
    } else if (event.key === "ArrowLeft") {
        event.preventDefault();
        visualCompareRef.value?.stepEvidence(-1);
    } else if (event.key === "ArrowRight") {
        event.preventDefault();
        visualCompareRef.value?.stepEvidence(1);
    }
}

onMounted(() => {
    void pollOnce();
    document.addEventListener("visibilitychange", onVisibilityChange);
    window.addEventListener("keydown", onKeydown);
});

onBeforeUnmount(() => {
    unmounted = true;
    clearPollTimer();
    inFlightController?.abort();
    document.removeEventListener("visibilitychange", onVisibilityChange);
    window.removeEventListener("keydown", onKeydown);
});

watch(() => props.workId, () => {
    data.value = null;
    selectedNodeId.value = null;
    loading.value = true;
    loadError.value = null;
    pollError.value = null;
    void pollOnce();
});

const canWrite = computed(() =>
    Boolean(data.value?.isolatedWritable) && pollStatus.value !== "error" && pollStatus.value !== "stale",
);

async function dispatchCommand(payload: SwarmCommandPayload): Promise<{ok: true; httpStatus: number; data: SwarmCommandResponse} | {ok: false; httpStatus: number; message: string}> {
    try {
        const res = await sendJson<SwarmCommandResponse>(
            "POST",
            `/api/swarm/${encodeURIComponent(props.workId)}/command`,
            payload,
        );
        void pollOnce();
        return {ok: true, httpStatus: 202, data: res.data};
    } catch (error) {
        if (error instanceof ApiError) {
            return {ok: false, httpStatus: error.status || 0, message: error.message};
        }
        return {ok: false, httpStatus: 0, message: error instanceof Error ? error.message : String(error)};
    }
}

async function toggleGlobalPause(): Promise<void> {
    if (!data.value || !canWrite.value) return;
    const paused = data.value.snapshot.lifecyclePhase === "paused";
    const intent = paused ? "resume" : "pause";
    busyIntent.value = intent;
    try {
        const res = await dispatchCommand({
            commandId: generateCommandId(intent),
            intent,
            targetNodeId: null,
            message: paused ? "主人指令：全局恢复蜂群调度" : "主人指令：全局暂停新派发",
        });
        lastInboxReceipt.value = res.ok
            ? {ok: true, httpStatus: res.httpStatus, text: `已收件（${paused ? "全局恢复" : "全局暂停"}）`}
            : {ok: false, httpStatus: res.httpStatus, text: res.message};
    } finally {
        busyIntent.value = null;
    }
}

async function sendNodePauseResume(nodeId: string, intent: "pause" | "resume"): Promise<void> {
    if (!canWrite.value) return;
    busyIntent.value = `node-${intent}:${nodeId}`;
    try {
        const res = await dispatchCommand({
            commandId: generateCommandId(`${intent}-${nodeId}`),
            intent,
            targetNodeId: nodeId,
            message: intent === "pause" ? `主人指令：暂停节点 ${nodeId}` : `主人指令：恢复节点 ${nodeId}`,
        });
        lastInboxReceipt.value = res.ok
            ? {ok: true, httpStatus: res.httpStatus, text: `已收件（${intent === "pause" ? "暂停" : "恢复"} ${nodeId}）`}
            : {ok: false, httpStatus: res.httpStatus, text: res.message};
    } finally {
        busyIntent.value = null;
    }
}

async function handleChangeDecision(payload: {
    requestId: string;
    action: "approve" | "defer" | "reject";
    baseTopologyRevision: number;
    payloadDigest: string;
    title: string;
}): Promise<void> {
    if (!canWrite.value) return;
    busyRequestId.value = `${payload.requestId}:${payload.action}`;
    try {
        const intent = payload.action === "approve"
            ? "approve_change"
            : payload.action === "reject"
                ? "reject_change"
                : "feedback";
        const message = payload.action === "approve"
            ? `批准 ${payload.requestId}（${payload.title}）`
            : payload.action === "reject"
                ? `拒绝 ${payload.requestId}（${payload.title}）`
                : `暂缓 ${payload.requestId}（${payload.title}），转入后续候选池`;
        const res = await dispatchCommand({
            commandId: generateCommandId(`${payload.action}-${payload.requestId}`),
            intent,
            targetNodeId: null,
            changeRequestId: payload.requestId,
            baseTopologyRevision: payload.baseTopologyRevision,
            payloadDigest: payload.payloadDigest,
            message,
        });
        crReceipts.value = {
            ...crReceipts.value,
            [payload.requestId]: res.ok
                ? {status: "ok", httpStatus: 202, message: "已收件（等待 L0 校验应用）"}
                : {status: res.httpStatus === 409 ? "conflict" : "error", httpStatus: res.httpStatus, message: res.message},
        };
    } finally {
        busyRequestId.value = null;
    }
}

async function handleSendFeedback(payload: {targetNodeId: string | null; message: string}): Promise<void> {
    if (!canWrite.value) return;
    inboxSubmitting.value = true;
    try {
        const res = await dispatchCommand({
            commandId: generateCommandId("fb"),
            intent: "feedback",
            targetNodeId: payload.targetNodeId,
            message: payload.message,
        });
        lastInboxReceipt.value = res.ok
            ? {ok: true, httpStatus: 202, text: `已持久化入收件箱（${res.data.command.commandId}）`}
            : {ok: false, httpStatus: res.httpStatus, text: res.message};
    } finally {
        inboxSubmitting.value = false;
    }
}

async function submitInjectProposal(): Promise<void> {
    if (!canWrite.value || injectConfirmDisabled.value) return;
    injectBusy.value = true;
    injectStatusError.value = "";
    try {
        const intent = injectKind.value === "owner_core" ? "inject_core" : "inject_feature";
        const res = await dispatchCommand({
            commandId: generateCommandId(intent),
            intent,
            targetNodeId: null,
            baseTopologyRevision: data.value?.snapshot.topologyRevision ?? null,
            ownerProposal: {
                title: injectTitle.value.trim(),
                description: injectDescription.value.trim(),
                targetTeamId: injectTeamId.value || undefined,
                estimatedCalls: Number.isInteger(Number(injectCalls.value)) && Number(injectCalls.value) >= 1
                    ? Math.min(64, Number(injectCalls.value))
                    : 4,
                backwardCompatible: injectKind.value === "owner_core" ? injectBackwardCompatible.value : true,
                breakingMigrationPlan: injectKind.value === "owner_core" && !injectBackwardCompatible.value
                    ? injectMigrationPlan.value.trim()
                    : null,
            },
        });
        if (!res.ok) {
            injectStatusError.value = `HTTP ${res.httpStatus} · ${res.message}`;
            return;
        }
        lastInboxReceipt.value = {ok: true, httpStatus: 202, text: `已收件新需求：${injectTitle.value.trim()}`};
        resetInjectForm();
        injectOpen.value = false;
    } finally {
        injectBusy.value = false;
    }
}

const navigate = (href: string) => void router.push(href);
</script>

<template>
    <div class="mx-auto flex w-full max-w-[1560px] flex-col gap-5 px-4 py-4 pb-16 sm:px-6" data-testid="swarm-command-center">
        <LoadState
            v-if="!data"
            :loading="loading"
            :error="loadError"
            :has-data="false"
            label="正在读取蜂群总控状态"
            :subject="`${props.workId} 的蜂群编排`"
            up-href="/"
            up-label="回到首页"
            @navigate="navigate"
            @retry="void pollOnce()"
        />

        <template v-else>
            <!-- 1. 全局驾驶舱顶栏与核心指标条 -->
            <SwarmCockpitBar
                :data="data"
                :poll-status="pollStatus"
                :last-synced-at="lastSyncedAt"
                :poll-error="pollError"
                :busy-intent="busyIntent"
                @navigate="navigate"
                @refresh="void pollOnce()"
                @toggle-pause="void toggleGlobalPause()"
                @open-inject="openInjectDialog"
            />

            <!-- 2. 三层单向 DAG 拓扑网 ⇄ 四级组织架构切换 + Merge Train -->
            <SwarmTopologyView
                v-model:mode="viewMode"
                :data="data"
                :selected-node-id="selectedNodeId"
                :can-inject="canWrite"
                @select-node="(id) => (selectedNodeId = id)"
                @open-inject="openInjectDialog"
            />

            <!-- 3. 节点检查器 + 横屏全宽 0ms 视觉证据对照墙 -->
            <SwarmVisualCompare
                v-if="selectedNodeId"
                ref="visualCompareRef"
                :data="data"
                :node-id="selectedNodeId"
                :can-control="canWrite"
                :busy-intent="busyIntent"
                @select-node="(id) => (selectedNodeId = id)"
                @node-pause="(id) => void sendNodePauseResume(id, 'pause')"
                @node-resume="(id) => void sendNodePauseResume(id, 'resume')"
            />

            <!-- 4. 变更提案 & 原语申购审批区 + 5. 主人随时插嘴 & 命令收件箱 -->
            <div class="grid grid-cols-1 gap-5 xl:grid-cols-12">
                <div class="min-w-0 xl:col-span-7">
                    <SwarmChangeRequests
                        :data="data"
                        :can-decide="canWrite"
                        :busy-request-id="busyRequestId"
                        :receipts="crReceipts"
                        @decide="(payload) => void handleChangeDecision(payload)"
                    />
                </div>
                <div class="min-w-0 xl:col-span-5">
                    <SwarmCommandInbox
                        :data="data"
                        :selected-node-id="selectedNodeId"
                        :can-write="canWrite"
                        :submitting="inboxSubmitting"
                        :last-receipt="lastInboxReceipt"
                        @send-feedback="(payload) => void handleSendFeedback(payload)"
                        @node-pause="(id) => void sendNodePauseResume(id, 'pause')"
                        @node-resume="(id) => void sendNodePauseResume(id, 'resume')"
                    />
                </div>
            </div>
        </template>

        <!-- 挡页面：网页表单，填写蜂群新需求或核心插单并持久化提交至隔离命令收件箱 -->
        <ModalDialog
            v-model:open="injectOpen"
            title="新增蜂群热插需求"
            size="md"
            confirm-label="提交至收件箱"
            show-cancel
            :dirty="injectDirty"
            :busy="injectBusy"
            :status="injectStatusError"
            :confirm-disabled="injectConfirmDisabled"
            :close-on-overlay="false"
            @confirm="void submitInjectProposal()"
        >
            <div class="flex flex-col gap-3.5">
                <Field label="变更类型" group>
                    <ChoiceGroup
                        :model-value="injectKind"
                        :options="injectKindOptions"
                        size="sm"
                        aria-label="选择变更类型"
                        @update:model-value="onInjectKindChange"
                    />
                </Field>

                <Field label="需求标题" required>
                    <Input v-model="injectTitle" placeholder="例：为写作景补齐段落字数悬浮统计" />
                </Field>

                <Field label="目标与验收说明" required>
                    <Textarea v-model="injectDescription" :rows="3" placeholder="写清改动范围、验收标准与参考原型" />
                </Field>

                <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Field label="归属战队">
                        <Select v-model="injectTeamId" :options="teamSelectOptions" />
                    </Field>
                    <Field label="预计消耗席次（从动态预留池划拨）">
                        <NumberInput v-model="injectCalls" min="1" max="64" />
                    </Field>
                </div>

                <template v-if="injectKind === 'owner_core'">
                    <Checkbox v-model="injectBackwardCompatible">向后兼容现有业务战队接口</Checkbox>
                    <Field v-if="!injectBackwardCompatible" label="破坏性迁移方案" required>
                        <Textarea v-model="injectMigrationPlan" :rows="2" placeholder="说明受影响战队如何同步迁移" />
                    </Field>
                </template>
            </div>
        </ModalDialog>
    </div>
</template>
