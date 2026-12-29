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
    formatCommandError,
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
 * - 连接健康态（`connectionHealth`）与请求在途标志（`syncing`）分离，断线重连期间绝不误解锁写操作；
 * - 按 `runId + source + stateRevision` 拒收乱序与退步回包；
 * - 所有写操作统一走同源 `POST /api/swarm/:workId/command`（带 CSRF），按载荷签名复用 `commandId` 保障端到端幂等。
 */
const props = defineProps<{workId: string}>();
const router = useRouter();

const POLL_INTERVAL_MS = 5_000;

const data = ref<SwarmApiStateData | null>(null);
const loading = ref(true);
const loadError = ref<ApiError | null>(null);
// M1：健康态与在途标志分离
const connectionHealth = ref<"live" | "paused_hidden" | "stale" | "error">("live");
const syncing = ref(false);
const pollError = ref<string | null>(null);
const lastSyncedAt = ref<string | null>(null);

const selectedNodeId = ref<string | null>(null);
const viewMode = ref<"dag" | "org">("dag");
const visualCompareRef = ref<InstanceType<typeof SwarmVisualCompare> | null>(null);

const busyIntent = ref<string | null>(null);
const busyRequestId = ref<string | null>(null);
const crReceipts = ref<Record<string, ChangeDecisionReceipt>>({});
const inboxSubmitting = ref(false);
const inboxDraftResetTick = ref(0);
const lastInboxReceipt = ref<{ok: boolean; text: string} | null>(null);

/** M2：按动作与载荷签名缓存待发送的 `commandId`，失败重试复用同一键保障后端真幂等；成功或改载荷后自动换新。 */
const pendingCommandIds = new Map<string, string>();
function acquireIdempotentCommandId(slotKey: string, payloadSignature: string, prefix: string): {commandId: string; fullKey: string} {
    const fullKey = `${slotKey}::${payloadSignature}`;
    for (const key of pendingCommandIds.keys()) {
        if (key.startsWith(`${slotKey}::`) && key !== fullKey) {
            pendingCommandIds.delete(key);
        }
    }
    let id = pendingCommandIds.get(fullKey);
    if (!id) {
        id = generateCommandId(prefix);
        pendingCommandIds.set(fullKey, id);
    }
    return {commandId: id, fullKey};
}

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

// M1：写权限统一由连接健康态与隔离区状态决定
const canWrite = computed(() =>
    Boolean(data.value?.isolatedWritable)
    && connectionHealth.value !== "error"
    && connectionHealth.value !== "stale",
);
const writeDisabledReason = computed(() => {
    if (connectionHealth.value === "error" || connectionHealth.value === "stale") {
        return "轮询连接异常，已锁定写操作";
    }
    if (data.value && !data.value.isolatedWritable) {
        return "未配置隔离工作区，当前只读待命";
    }
    return null;
});

// S5：严格校验 1..64 整数席次，不静默篡改用户输入
const parsedInjectCalls = computed<number | null>(() => {
    const raw = injectCalls.value.trim();
    if (!/^\d+$/u.test(raw)) return null;
    const n = Number(raw);
    if (!Number.isInteger(n) || n < 1 || n > 64) return null;
    return n;
});

const injectDirty = computed(() =>
    injectTitle.value.trim() !== "" || injectDescription.value.trim() !== "" || injectMigrationPlan.value.trim() !== "",
);
// M1 + S5：弹窗提交按钮同时检查 canWrite 与席次整数合法性
const injectConfirmDisabled = computed(() => {
    if (!canWrite.value || injectBusy.value) return true;
    if (!injectTitle.value.trim() || !injectDescription.value.trim()) return true;
    if (parsedInjectCalls.value === null) return true;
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

// ---- 5 秒顺序轮询 + 可见性暂停 + 乱序拒收 + forceFresh ----
let unmounted = false;
let pollTimer: ReturnType<typeof setTimeout> | null = null;
let inFlightController: AbortController | null = null;
let inFlightPromise: Promise<void> | null = null;
let rerunAfterFlight = false;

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
        connectionHealth.value = "paused_hidden";
        return;
    }
    pollTimer = setTimeout(() => {
        void pollOnce();
    }, POLL_INTERVAL_MS);
}

async function pollOnce(options: {forceFresh?: boolean} = {}): Promise<void> {
    if (unmounted) return;
    if (inFlightPromise) {
        // S4：写命令 202 后若已有在途旧 GET，排一次立即补拉而不等下个 5s 周期
        if (options.forceFresh) rerunAfterFlight = true;
        return inFlightPromise;
    }
    clearPollTimer();
    syncing.value = true;
    const requestWorkId = props.workId;
    const controller = new AbortController();
    inFlightController = controller;

    const task = (async () => {
        try {
            const res = await getJson<SwarmApiStateData>(
                `/api/swarm/${encodeURIComponent(requestWorkId)}/state`,
                controller.signal,
            );
            if (unmounted || requestWorkId !== props.workId) return;
            const currentSnap = data.value
                ? {
                    runId: data.value.snapshot.runId,
                    stateRevision: data.value.snapshot.stateRevision,
                    updatedAt: data.value.snapshot.updatedAt,
                    source: data.value.source,
                }
                : null;
            const incomingSnap = {
                runId: res.data.snapshot.runId,
                stateRevision: res.data.snapshot.stateRevision,
                updatedAt: res.data.snapshot.updatedAt,
                source: res.data.source,
            };
            if (shouldAcceptSnapshot(currentSnap, incomingSnap)) {
                data.value = res.data;
                if (!selectedNodeId.value || !res.data.snapshot.nodes.some((n) => n.nodeId === selectedNodeId.value)) {
                    selectedNodeId.value = pickDefaultNodeId(res.data);
                }
            }
            loading.value = false;
            loadError.value = null;
            pollError.value = null;
            lastSyncedAt.value = new Date().toISOString();
            connectionHealth.value = document.visibilityState === "hidden" ? "paused_hidden" : "live";
        } catch (error) {
            if (unmounted || requestWorkId !== props.workId) return;
            if (error instanceof DOMException && error.name === "AbortError") return;
            const apiErr = error instanceof ApiError
                ? error
                : new ApiError(0, "network", error instanceof Error ? error.message : String(error));
            loading.value = false;
            if (!data.value) {
                loadError.value = apiErr;
            }
            pollError.value = apiErr.message;
            connectionHealth.value = apiErr.status === 0 ? "error" : "stale";
        } finally {
            if (inFlightController === controller) inFlightController = null;
            inFlightPromise = null;
            syncing.value = false;
            if (rerunAfterFlight && !unmounted && requestWorkId === props.workId) {
                rerunAfterFlight = false;
                void pollOnce();
            } else {
                scheduleNextPoll();
            }
        }
    })();

    inFlightPromise = task;
    return task;
}

function onVisibilityChange(): void {
    if (document.visibilityState === "hidden") {
        clearPollTimer();
        if (connectionHealth.value === "live") {
            connectionHealth.value = "paused_hidden";
        }
    } else {
        void pollOnce({forceFresh: true});
    }
}

// ---- M5：键盘快捷操作不劫持修饰键、ViewSwitch 漫游、按钮与弹层焦点 ----
const INTERACTIVE_KEY_GUARD = "button, a, summary, [role='radio'], [role='radiogroup'], [role='tab'], [role='tablist'], [role='menuitem'], [role='option'], [role='checkbox'], [role='switch'], [role='dialog'], [role='alertdialog']";

function onKeydown(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.isComposing || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
        return;
    }
    if (injectOpen.value) return;
    if (document.querySelector("[role='dialog'], [role='alertdialog']")) return;
    const target = event.target instanceof HTMLElement ? event.target : null;
    if (target && (isEditableTarget(target) || target.closest(INTERACTIVE_KEY_GUARD))) {
        return;
    }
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

// S4：切 workId 时中止旧请求并清空局部回执与幂等缓存
watch(() => props.workId, () => {
    clearPollTimer();
    rerunAfterFlight = false;
    inFlightController?.abort();
    inFlightController = null;
    inFlightPromise = null;
    data.value = null;
    selectedNodeId.value = null;
    loading.value = true;
    loadError.value = null;
    pollError.value = null;
    connectionHealth.value = "live";
    crReceipts.value = {};
    lastInboxReceipt.value = null;
    pendingCommandIds.clear();
    void pollOnce();
});

async function dispatchCommand(payload: SwarmCommandPayload): Promise<{ok: true; httpStatus: number; data: SwarmCommandResponse} | {ok: false; httpStatus: number; message: string}> {
    try {
        const res = await sendJson<SwarmCommandResponse>(
            "POST",
            `/api/swarm/${encodeURIComponent(props.workId)}/command`,
            payload,
        );
        void pollOnce({forceFresh: true});
        return {ok: true, httpStatus: 202, data: res.data};
    } catch (error) {
        if (error instanceof ApiError) {
            const status = error.status || 0;
            // M1：网络断开立即把健康态置为 error 锁死危险控制
            if (status === 0) {
                connectionHealth.value = "error";
                pollError.value = error.message;
            } else if (status === 409) {
                // 冲突/过期后立即强制拉取最新快照，方便用户核对
                void pollOnce({forceFresh: true});
            }
            return {ok: false, httpStatus: status, message: formatCommandError(status, error.message)};
        }
        connectionHealth.value = "error";
        pollError.value = error instanceof Error ? error.message : String(error);
        return {ok: false, httpStatus: 0, message: formatCommandError(0, pollError.value)};
    }
}

async function toggleGlobalPause(): Promise<void> {
    if (!data.value || !canWrite.value || busyIntent.value) return;
    const paused = data.value.snapshot.lifecyclePhase === "paused";
    const intent = paused ? "resume" : "pause";
    const {commandId, fullKey} = acquireIdempotentCommandId(
        "global-pause",
        `${data.value.snapshot.runId}:${data.value.snapshot.stateRevision}:${intent}`,
        intent,
    );
    busyIntent.value = intent;
    try {
        const res = await dispatchCommand({
            commandId,
            intent,
            targetNodeId: null,
            message: paused ? "主人指令：全局恢复蜂群调度" : "主人指令：全局暂停新派发",
        });
        if (res.ok) pendingCommandIds.delete(fullKey);
        lastInboxReceipt.value = res.ok
            ? {ok: true, text: paused ? "已收件：全局恢复调度" : "已收件：全局暂停新派发"}
            : {ok: false, text: res.message};
    } finally {
        busyIntent.value = null;
    }
}

async function sendNodePauseResume(nodeId: string, intent: "pause" | "resume"): Promise<void> {
    if (!data.value || !canWrite.value || busyIntent.value) return;
    const {commandId, fullKey} = acquireIdempotentCommandId(
        `node-${nodeId}`,
        `${data.value.snapshot.runId}:${data.value.snapshot.stateRevision}:${intent}`,
        `${intent}-${nodeId}`,
    );
    busyIntent.value = `node-${intent}:${nodeId}`;
    try {
        const res = await dispatchCommand({
            commandId,
            intent,
            targetNodeId: nodeId,
            message: intent === "pause" ? `主人指令：暂停节点 ${nodeId}` : `主人指令：恢复节点 ${nodeId}`,
        });
        if (res.ok) pendingCommandIds.delete(fullKey);
        lastInboxReceipt.value = res.ok
            ? {ok: true, text: `已收件：${intent === "pause" ? "暂停" : "恢复"} ${nodeId}`}
            : {ok: false, text: res.message};
    } finally {
        busyIntent.value = null;
    }
}

async function approveFinalMerge(): Promise<void> {
    if (!data.value || !canWrite.value || busyIntent.value) return;
    const {commandId, fullKey} = acquireIdempotentCommandId(
        "final-merge",
        `${data.value.snapshot.runId}:${data.value.snapshot.topologyRevision}`,
        "final-merge",
    );
    busyIntent.value = "approve_final_merge";
    try {
        const res = await dispatchCommand({
            commandId,
            intent: "approve_final_merge",
            targetNodeId: null,
            baseTopologyRevision: data.value.snapshot.topologyRevision,
            message: "主人指令：批准总装分支终审合入",
        });
        if (res.ok) pendingCommandIds.delete(fullKey);
        lastInboxReceipt.value = res.ok
            ? {ok: true, text: "已收件：批准终审合入"}
            : {ok: false, text: res.message};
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
    if (!canWrite.value || busyRequestId.value) return;
    // M4：暂缓走正式 defer_change 意图并严格绑定版本与摘要
    const intent = payload.action === "approve"
        ? "approve_change"
        : payload.action === "reject"
            ? "reject_change"
            : "defer_change";
    const actionLabel = payload.action === "approve" ? "批准" : payload.action === "reject" ? "拒绝" : "暂缓";
    const message = payload.action === "approve"
        ? `批准 ${payload.requestId}（${payload.title}）`
        : payload.action === "reject"
            ? `拒绝 ${payload.requestId}（${payload.title}）`
            : `暂缓 ${payload.requestId}（${payload.title}），转入后续候选池`;

    const {commandId, fullKey} = acquireIdempotentCommandId(
        `cr-${payload.requestId}`,
        `${intent}:${payload.baseTopologyRevision}:${payload.payloadDigest}`,
        `${payload.action}-${payload.requestId}`,
    );

    busyRequestId.value = `${payload.requestId}:${payload.action}`;
    try {
        const res = await dispatchCommand({
            commandId,
            intent,
            targetNodeId: null,
            changeRequestId: payload.requestId,
            baseTopologyRevision: payload.baseTopologyRevision,
            payloadDigest: payload.payloadDigest,
            message,
        });
        if (res.ok) pendingCommandIds.delete(fullKey);
        crReceipts.value = {
            ...crReceipts.value,
            [payload.requestId]: res.ok
                ? {status: "ok", httpStatus: 202, message: `已收件（${actionLabel}），等待处理`}
                : {status: res.httpStatus === 409 ? "conflict" : "error", httpStatus: res.httpStatus, message: res.message},
        };
    } finally {
        busyRequestId.value = null;
    }
}

async function handleSendFeedback(payload: {targetNodeId: string | null; message: string}): Promise<void> {
    if (!canWrite.value || inboxSubmitting.value) return;
    const {commandId, fullKey} = acquireIdempotentCommandId(
        "inbox-feedback",
        `${payload.targetNodeId ?? "global"}:${payload.message}`,
        "fb",
    );
    inboxSubmitting.value = true;
    try {
        const res = await dispatchCommand({
            commandId,
            intent: "feedback",
            targetNodeId: payload.targetNodeId,
            message: payload.message,
        });
        if (res.ok) {
            pendingCommandIds.delete(fullKey);
            // M2：仅 202 成功后才清空输入框草稿
            inboxDraftResetTick.value += 1;
        }
        lastInboxReceipt.value = res.ok
            ? {ok: true, text: payload.targetNodeId ? `已收件（发给 ${payload.targetNodeId}）` : "已收件（发给全局 L0）"}
            : {ok: false, text: res.message};
    } finally {
        inboxSubmitting.value = false;
    }
}

async function submitInjectProposal(): Promise<void> {
    if (!canWrite.value || injectConfirmDisabled.value || injectBusy.value) return;
    const calls = parsedInjectCalls.value;
    if (calls === null) return;
    const intent = injectKind.value === "owner_core" ? "inject_core" : "inject_feature";
    const proposal = {
        title: injectTitle.value.trim(),
        description: injectDescription.value.trim(),
        targetTeamId: injectTeamId.value || undefined,
        estimatedCalls: calls,
        backwardCompatible: injectKind.value === "owner_core" ? injectBackwardCompatible.value : true,
        breakingMigrationPlan: injectKind.value === "owner_core" && !injectBackwardCompatible.value
            ? injectMigrationPlan.value.trim()
            : null,
    };
    const {commandId, fullKey} = acquireIdempotentCommandId(
        "inject-proposal",
        JSON.stringify({intent, proposal}),
        intent,
    );

    injectBusy.value = true;
    injectStatusError.value = "";
    try {
        const res = await dispatchCommand({
            commandId,
            intent,
            targetNodeId: null,
            baseTopologyRevision: data.value?.snapshot.topologyRevision ?? null,
            ownerProposal: proposal,
        });
        if (!res.ok) {
            injectStatusError.value = res.message;
            return;
        }
        pendingCommandIds.delete(fullKey);
        lastInboxReceipt.value = {ok: true, text: `已收件新需求：${proposal.title}`};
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
            @retry="void pollOnce({forceFresh: true})"
        />

        <template v-else>
            <!-- 1. 全局驾驶舱顶栏与核心指标条 -->
            <SwarmCockpitBar
                :data="data"
                :connection-health="connectionHealth"
                :syncing="syncing"
                :last-synced-at="lastSyncedAt"
                :poll-error="pollError"
                :busy-intent="busyIntent"
                @navigate="navigate"
                @refresh="void pollOnce({forceFresh: true})"
                @toggle-pause="void toggleGlobalPause()"
                @open-inject="openInjectDialog"
            />

            <!-- 2. 三层单向 DAG 拓扑网 ⇄ 四级组织架构切换 + Merge Train -->
            <SwarmTopologyView
                v-model:mode="viewMode"
                :data="data"
                :selected-node-id="selectedNodeId"
                :can-inject="canWrite"
                :busy-intent="busyIntent"
                @select-node="(id) => (selectedNodeId = id)"
                @open-inject="openInjectDialog"
                @approve-final-merge="void approveFinalMerge()"
            />

            <!-- 3. 节点检查器 + 横屏全宽 0ms 视觉证据对照墙 -->
            <SwarmVisualCompare
                v-if="selectedNodeId"
                ref="visualCompareRef"
                :data="data"
                :node-id="selectedNodeId"
                :can-control="canWrite"
                :disabled-reason="writeDisabledReason"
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
                        :disabled-reason="writeDisabledReason"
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
                        :disabled-reason="writeDisabledReason"
                        :submitting="inboxSubmitting"
                        :busy-intent="busyIntent"
                        :draft-reset-tick="inboxDraftResetTick"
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
            :status="injectStatusError || (!canWrite && writeDisabledReason ? writeDisabledReason : '')"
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
                    <Field
                        label="预计消耗席次（1–64）"
                        :error="parsedInjectCalls === null ? '请输入 1 到 64 之间的整数' : undefined"
                    >
                        <NumberInput v-model="injectCalls" min="1" max="64" />
                    </Field>
                </div>

                <!-- S5：固定占位不随切换增删节点，消除弹窗高度与按钮跳变 -->
                <div class="flex flex-col gap-2.5 rounded-[var(--radius-control)] border border-[var(--divider)] bg-[var(--bg-subtle)] p-3">
                    <div class="flex items-center justify-between gap-2">
                        <Checkbox v-model="injectBackwardCompatible" :disabled="injectKind !== 'owner_core'">
                            向后兼容现有业务战队接口
                        </Checkbox>
                        <span v-if="injectKind !== 'owner_core'" class="text-[var(--text-2xs)] text-[var(--text-muted)]">仅核心插单适用</span>
                    </div>
                    <Field
                        label="破坏性迁移方案"
                        :required="injectKind === 'owner_core' && !injectBackwardCompatible"
                    >
                        <Textarea
                            v-model="injectMigrationPlan"
                            :rows="2"
                            :disabled="injectKind !== 'owner_core' || injectBackwardCompatible"
                            placeholder="取消兼容勾选时，说明受影响战队如何同步迁移"
                        />
                    </Field>
                </div>
            </div>
        </ModalDialog>
    </div>
</template>
