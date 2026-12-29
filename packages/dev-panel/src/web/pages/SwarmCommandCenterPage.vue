<script setup lang="ts">
import {computed, inject, onBeforeUnmount, onMounted, ref, watch} from "vue";
import {useRouter} from "vue-router";
import {ApiError, getJson, sendJson} from "../host/api.js";
import {writeAppearance} from "../host/prefs.js";
import {SHELL_HEADER_KEY} from "../host/shell-header.js";
import {isEditableTarget} from "../host/shortcuts.js";
import {
    formatCommandError,
    generateCommandId,
    getChangeApprovalGate,
    isTerminalChangeStatus,
    pickDefaultNodeId,
    shouldAcceptSnapshot,
    type SwarmApiStateData,
    type SwarmCommandPayload,
    type SwarmCommandResponse,
    type SwarmMainViewMode,
} from "../host/swarm.js";
import {applyAppearance, currentTheme} from "../host/theme.js";
import LoadState from "../parts/LoadState.vue";
import SwarmChangeRequests, {type ChangeDecisionReceipt} from "../parts/SwarmChangeRequests.vue";
import SwarmCockpitBar from "../parts/SwarmCockpitBar.vue";
import SwarmCommandInbox from "../parts/SwarmCommandInbox.vue";
import SwarmTopologyView from "../parts/SwarmTopologyView.vue";
import SwarmVisualCompare from "../parts/SwarmVisualCompare.vue";

/**
 * 通用原生蜂群实时视觉总控台（`/swarm/:workId`，R2 融合定稿 Stage 2 实装）：
 * - 单骨架铺满视口（52px 器械顶栏 + 36px 单行态势/因果解读眉栏 + 唯一主滚动槽 + 右侧宽幅检视抽屉 + 贴底唯一毛玻璃指挥条）；
 * - 每 5 秒顺序轮询 `GET /api/swarm/:workId/state`（0ms 静默更新，隐藏标签页自动暂停）；
 * - 连接健康态（`connectionHealth`）与请求在途标志（`syncing`）分离，断线重连期间绝不误解锁写操作；
 * - 按 `runId + source + stateRevision` 拒收乱序与退步回包；
 * - 所有写动作走同源 `POST /api/swarm/:workId/command`，按动作+载荷签名复用 `commandId` 保障端到端真幂等。
 */
const props = defineProps<{workId: string}>();
const router = useRouter();
const shellHeader = inject(SHELL_HEADER_KEY, null);

const POLL_INTERVAL_MS = 5_000;

const data = ref<SwarmApiStateData | null>(null);
const loading = ref(true);
const loadError = ref<ApiError | null>(null);
const connectionHealth = ref<"live" | "paused_hidden" | "stale" | "error">("live");
const syncing = ref(false);
const pollError = ref<string | null>(null);
const lastSyncedAt = ref<string | null>(null);

const activeView = ref<SwarmMainViewMode>("swimlane");
const hoveredNodeId = ref<string | null>(null);
const selectedNodeId = ref<string | null>(null);
const drawerOpen = ref(false);
const openPopover = ref<"pulse" | "cr" | "receipts" | "cmdTarget" | null>(null);

const cmdTargetId = ref<string>("global");
const cmdPinnedManual = ref(false);

const visualCompareRef = ref<InstanceType<typeof SwarmVisualCompare> | null>(null);
const commandDockRef = ref<InstanceType<typeof SwarmCommandInbox> | null>(null);

const busyIntent = ref<string | null>(null);
const busyRequestId = ref<string | null>(null);
const crReceipts = ref<Record<string, ChangeDecisionReceipt>>({});
const inboxSubmitting = ref(false);
const inboxDraftResetTick = ref(0);
const lastInboxReceipt = ref<{ok: boolean; text: string} | null>(null);

let drawerReturnFocusEl: HTMLElement | null = null;
let popoverReturnFocusEl: HTMLElement | null = null;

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

const teamSelectOptions = computed(() =>
    (data.value?.topology.organization.l1DomainTeams ?? []).map((t) => ({
        value: t.teamId,
        label: `${t.teamId} · ${t.name}`,
    })),
);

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
const injectConfirmDisabled = computed(() => {
    if (!canWrite.value || injectBusy.value) return true;
    if (!injectTitle.value.trim() || !injectDescription.value.trim()) return true;
    if (parsedInjectCalls.value === null) return true;
    if (injectKind.value === "owner_core" && !injectBackwardCompatible.value && !injectMigrationPlan.value.trim()) return true;
    return false;
});

// ---- 顶栏动态汇总计数 ----
const visualNodesCount = computed(() => {
    if (!data.value) return 0;
    const cats = data.value.evidenceUrls.captureCategories;
    return data.value.snapshot.nodes.filter((n) =>
        (n.visualEvidence?.latestCaptures ?? []).some((c) => (cats[c.captureId] ?? "real") === "real"),
    ).length;
});

const crCounts = computed(() => {
    if (!data.value) return {ready: 0, audit: 0};
    const detailMap = new Map(data.value.changeRequestDetails.map((d) => [d.requestId, d]));
    let ready = 0;
    let audit = 0;
    for (const cr of data.value.snapshot.changeRequests) {
        if (isTerminalChangeStatus(cr.status)) continue;
        if (getChangeApprovalGate(cr, detailMap.get(cr.requestId)).canApprove) ready += 1;
        else audit += 1;
    }
    return {ready, audit};
});

const focusNodeId = computed(() =>
    hoveredNodeId.value ?? (drawerOpen.value ? selectedNodeId.value : null),
);

const canExpandNav = computed(() =>
    Boolean(shellHeader && (shellHeader.narrow.value || shellHeader.navFolded.value)),
);

function handleExpandNav(): void {
    if (!shellHeader) return;
    if (shellHeader.narrow.value) shellHeader.openDrawer();
    else shellHeader.expandNav();
}

function toggleAppearanceMode(): void {
    const next = currentTheme.value === "dark" ? "light" : "dark";
    writeAppearance(next);
    applyAppearance(next);
}

function togglePopover(name: "pulse" | "cr" | "receipts" | "cmdTarget"): void {
    if (openPopover.value === name) {
        openPopover.value = null;
    } else {
        popoverReturnFocusEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
        openPopover.value = name;
    }
}

function closePopover(restoreFocus = false): void {
    if (!openPopover.value) return;
    openPopover.value = null;
    if (restoreFocus && popoverReturnFocusEl) {
        popoverReturnFocusEl.focus({preventScroll: true});
    }
    popoverReturnFocusEl = null;
}

function openInspector(nodeId: string): void {
    if (!drawerOpen.value) {
        drawerReturnFocusEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    selectedNodeId.value = nodeId;
    drawerOpen.value = true;
    openPopover.value = null;
    if (!cmdPinnedManual.value) {
        cmdTargetId.value = nodeId;
    }
}

function closeInspector(restoreFocus = false): void {
    if (!drawerOpen.value) return;
    drawerOpen.value = false;
    if (!cmdPinnedManual.value) {
        cmdTargetId.value = "global";
    }
    if (restoreFocus && drawerReturnFocusEl) {
        drawerReturnFocusEl.focus({preventScroll: true});
    }
    drawerReturnFocusEl = null;
}

function handlePickCommandTarget(targetId: string, manualPin: boolean): void {
    cmdTargetId.value = targetId;
    cmdPinnedManual.value = manualPin;
    openPopover.value = null;
}

function openInjectDialog(): void {
    if (!canWrite.value) return;
    openPopover.value = null;
    injectStatusError.value = "";
    if (!injectTeamId.value && teamSelectOptions.value.length > 0) {
        injectTeamId.value = teamSelectOptions.value[0]!.value;
    }
    injectOpen.value = true;
}

function closeInjectDialog(): void {
    if (injectBusy.value) return;
    injectOpen.value = false;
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
                if (cmdTargetId.value !== "global" && !res.data.snapshot.nodes.some((n) => n.nodeId === cmdTargetId.value)) {
                    cmdTargetId.value = "global";
                    cmdPinnedManual.value = false;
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

// ---- M5：全局键盘快捷导航守卫（绝不劫持 Alt+←，严格过滤输入框与控件焦点） ----
const INTERACTIVE_KEY_GUARD = "button, a, summary, [role='radio'], [role='radiogroup'], [role='tab'], [role='tablist'], [role='menuitem'], [role='option'], [role='checkbox'], [role='switch'], [role='dialog'], [role='alertdialog']";

function onDocumentClick(): void {
    if (openPopover.value) {
        closePopover(false);
    }
}

function onKeydown(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.isComposing) return;

    // 唯一允许的修饰键快捷：⌘K / Ctrl+K 聚焦底部悬浮指挥条
    if ((event.metaKey || event.ctrlKey) && !event.altKey && !event.shiftKey && event.key.toLowerCase() === "k") {
        if (!injectOpen.value && !document.querySelector("[role='dialog'], [role='alertdialog']")) {
            event.preventDefault();
            commandDockRef.value?.focusInput();
        }
        return;
    }

    // 任何带 Alt / Ctrl / Meta 的按键一律原样放行给浏览器（绝不劫持 Alt+← 返回键！）
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
        return;
    }

    if (event.key === "Escape") {
        if (injectOpen.value) {
            event.preventDefault();
            closeInjectDialog();
            return;
        }
        if (openPopover.value) {
            event.preventDefault();
            closePopover(true);
            return;
        }
        if (drawerOpen.value) {
            event.preventDefault();
            closeInspector(true);
            return;
        }
        if (commandDockRef.value?.isInputFocused()) {
            commandDockRef.value.blurInput();
            return;
        }
    }

    if (injectOpen.value) return;
    if (document.querySelector("[role='dialog'], [role='alertdialog']")) return;

    const target = event.target instanceof HTMLElement ? event.target : null;
    if (target && (isEditableTarget(target) || target.closest(INTERACTIVE_KEY_GUARD))) {
        return;
    }

    if (drawerOpen.value) {
        if (event.key === " ") {
            event.preventDefault();
            visualCompareRef.value?.flipInstant();
        } else if (event.key === "ArrowUp") {
            event.preventDefault();
            visualCompareRef.value?.stepNode(-1);
        } else if (event.key === "ArrowDown") {
            event.preventDefault();
            visualCompareRef.value?.stepNode(1);
        } else if (event.key === "ArrowLeft") {
            event.preventDefault();
            if (!visualCompareRef.value?.stepEvidence(-1)) {
                visualCompareRef.value?.stepNode(-1);
            }
        } else if (event.key === "ArrowRight") {
            event.preventDefault();
            if (!visualCompareRef.value?.stepEvidence(1)) {
                visualCompareRef.value?.stepNode(1);
            }
        }
    }
}

onMounted(() => {
    void pollOnce();
    document.addEventListener("visibilitychange", onVisibilityChange);
    document.addEventListener("click", onDocumentClick);
    window.addEventListener("keydown", onKeydown);
});

onBeforeUnmount(() => {
    unmounted = true;
    clearPollTimer();
    inFlightController?.abort();
    document.removeEventListener("visibilitychange", onVisibilityChange);
    document.removeEventListener("click", onDocumentClick);
    window.removeEventListener("keydown", onKeydown);
});

watch(() => props.workId, () => {
    clearPollTimer();
    rerunAfterFlight = false;
    inFlightController?.abort();
    inFlightController = null;
    inFlightPromise = null;
    data.value = null;
    hoveredNodeId.value = null;
    selectedNodeId.value = null;
    drawerOpen.value = false;
    openPopover.value = null;
    cmdTargetId.value = "global";
    cmdPinnedManual.value = false;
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
            if (status === 0) {
                connectionHealth.value = "error";
                pollError.value = error.message;
            } else if (status === 409) {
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
            ? {ok: true, text: paused ? "✓ 已收件：恢复调度" : "✓ 已收件：暂停调度"}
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
            ? {ok: true, text: `✓ 已收件：${intent === "pause" ? "暂停" : "恢复"} ${nodeId}`}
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
            ? {ok: true, text: "✓ 已收件：批准终审合入"}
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
            inboxDraftResetTick.value += 1;
        }
        lastInboxReceipt.value = res.ok
            ? {ok: true, text: payload.targetNodeId ? `✓ 已收件（${payload.targetNodeId}）` : "✓ 已收件（全局）"}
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
        lastInboxReceipt.value = {ok: true, text: `✓ 已收件新需求：${proposal.title}`};
        resetInjectForm();
        injectOpen.value = false;
    } finally {
        injectBusy.value = false;
    }
}

const navigate = (href: string) => void router.push(href);
</script>

<template>
    <div class="swarm-shell" data-testid="swarm-command-center">
        <div v-if="!data" class="mx-auto flex h-full w-full max-w-[960px] items-center justify-center p-6">
            <LoadState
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
        </div>

        <template v-else>
            <!-- 1. 单条器械顶栏 + 运行脉搏轻浮层 + 36px 态势与因果解读眉栏 -->
            <SwarmCockpitBar
                v-model:active-view="activeView"
                :data="data"
                :focus-node-id="focusNodeId"
                :visual-nodes-count="visualNodesCount"
                :ready-cr-count="crCounts.ready"
                :audit-cr-count="crCounts.audit"
                :open-popover="openPopover"
                :appearance="currentTheme"
                :can-expand-nav="canExpandNav"
                :connection-health="connectionHealth"
                :syncing="syncing"
                :last-synced-at="lastSyncedAt"
                :poll-error="pollError"
                :can-write="canWrite"
                :write-disabled-reason="writeDisabledReason"
                @toggle-popover="togglePopover"
                @toggle-appearance="toggleAppearanceMode"
                @expand-nav="handleExpandNav"
                @navigate="navigate"
                @refresh="void pollOnce({forceFresh: true})"
                @open-inject="openInjectDialog"
            />

            <!-- 2. 顶栏右锚定浮层 B：S06 原语申购与变更审批双分组浮层 -->
            <SwarmChangeRequests
                :data="data"
                :open="openPopover === 'cr'"
                :can-decide="canWrite"
                :disabled-reason="writeDisabledReason"
                :busy-request-id="busyRequestId"
                :receipts="crReceipts"
                @decide="(payload) => void handleChangeDecision(payload)"
                @inspect-node="openInspector"
            />

            <!-- 3. 主画布区域（并行泳道 + 走廊贝塞尔连线 + 1:1 总装站台 / 视觉展板 / 四级架构） -->
            <SwarmTopologyView
                :data="data"
                :active-view="activeView"
                :selected-node-id="selectedNodeId"
                :drawer-open="drawerOpen"
                :hovered-node-id="hoveredNodeId"
                :can-write="canWrite"
                :write-disabled-reason="writeDisabledReason"
                :busy-intent="busyIntent"
                @hover-node="(id) => (hoveredNodeId = id)"
                @inspect-node="openInspector"
                @switch-view="(v) => (activeView = v)"
                @approve-final-merge="void approveFinalMerge()"
            />

            <!-- 4. 右侧滑出宽幅实景检视抽屉（690px ⇄ 1060px 扩宽审片 + ↑/↓ 连翻 + 16:10 0ms 瞬切舞台 + L2 标签） -->
            <SwarmVisualCompare
                ref="visualCompareRef"
                :data="data"
                :open="drawerOpen"
                :node-id="selectedNodeId"
                :can-control="canWrite"
                :disabled-reason="writeDisabledReason"
                :busy-intent="busyIntent"
                :busy-request-id="busyRequestId"
                @close="closeInspector(true)"
                @select-node="openInspector"
                @node-pause="(id) => void sendNodePauseResume(id, 'pause')"
                @node-resume="(id) => void sendNodePauseResume(id, 'resume')"
                @approve-cr="(payload) => void handleChangeDecision(payload)"
                @open-all-crs="openPopover = 'cr'"
                @approve-final-merge="void approveFinalMerge()"
            />

            <!-- 5. S09 贴底居中唯一纸墨毛玻璃指挥条（⌘K 聚焦） -->
            <SwarmCommandInbox
                ref="commandDockRef"
                :data="data"
                :target-id="cmdTargetId"
                :open-popover="openPopover"
                :can-write="canWrite"
                :disabled-reason="writeDisabledReason"
                :submitting="inboxSubmitting"
                :busy-intent="busyIntent"
                :draft-reset-tick="inboxDraftResetTick"
                :last-receipt="lastInboxReceipt"
                @toggle-popover="togglePopover"
                @pick-target="handlePickCommandTarget"
                @send-feedback="(payload) => void handleSendFeedback(payload)"
                @toggle-global-pause="void toggleGlobalPause()"
                @node-pause="(id) => void sendNodePauseResume(id, 'pause')"
                @node-resume="(id) => void sendNodePauseResume(id, 'resume')"
            />
        </template>

        <!-- 6. R2 居中派发新需求弹窗骨架（Commit 2 归一化为 nb-ui ModalDialog） -->
        <div
            v-if="injectOpen"
            class="r2-modal-backdrop"
            role="dialog"
            aria-modal="true"
            aria-labelledby="swarm-inject-dialog-title"
            @click.self="!injectDirty && closeInjectDialog()"
        >
            <div class="r2-modal-dialog">
                <h2 id="swarm-inject-dialog-title" class="font-serif-title m-0 text-[17px] font-semibold text-[var(--text-main)]">
                    派发新需求
                </h2>
                <p class="mt-1 mb-4 text-[12.5px] text-[var(--text-secondary)]">
                    提交后写入隔离命令收件箱，自动织入对应战队泳道与上下游依赖链。
                </p>

                <form class="space-y-3.5" novalidate @submit.prevent="void submitInjectProposal()">
                    <div>
                        <div class="mb-1.5 text-[12px] font-medium text-[var(--text-secondary)]">热变更接入方式</div>
                        <div class="grid grid-cols-2 gap-2.5" role="radiogroup" aria-label="热变更接入方式">
                            <button
                                type="button"
                                role="radio"
                                class="choice-card"
                                :aria-checked="injectKind === 'owner_feature'"
                                @click="injectKind = 'owner_feature'"
                            >
                                <div class="flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--text-main)]">
                                    <span class="i-lucide-git-fork size-3.5 text-[var(--accent-text)]" aria-hidden="true" />
                                    <span>独立新模块</span>
                                </div>
                                <div class="mt-0.5 text-[11.5px] text-[var(--text-muted)]">并行热插，独占子目录不阻塞他席</div>
                            </button>
                            <button
                                type="button"
                                role="radio"
                                class="choice-card"
                                :aria-checked="injectKind === 'owner_core'"
                                @click="injectKind = 'owner_core'"
                            >
                                <div class="flex items-center gap-1.5 text-[12.5px] font-semibold text-[var(--text-main)]">
                                    <span class="i-lucide-layers size-3.5 text-[var(--status-warning)]" aria-hidden="true" />
                                    <span>改核心底座</span>
                                </div>
                                <div class="mt-0.5 text-[11.5px] text-[var(--text-muted)]">高优单写，合入主线后同步下游</div>
                            </button>
                        </div>
                    </div>

                    <div>
                        <label for="swarm-demand-title" class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]">需求标题</label>
                        <input
                            id="swarm-demand-title"
                            v-model="injectTitle"
                            type="text"
                            class="nb-field-input"
                            placeholder="例如：角色关系图谱导出高清长图"
                        />
                    </div>

                    <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                        <div>
                            <label for="swarm-demand-team" class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]">指派战队</label>
                            <select id="swarm-demand-team" v-model="injectTeamId" class="nb-field-input">
                                <option v-for="opt in teamSelectOptions" :key="opt.value" :value="opt.value">{{ opt.label }}</option>
                            </select>
                        </div>
                        <div>
                            <label for="swarm-demand-calls" class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]">预计席次（1–64）</label>
                            <input id="swarm-demand-calls" v-model="injectCalls" type="text" inputmode="numeric" class="nb-field-input tabular" />
                        </div>
                    </div>

                    <div>
                        <label for="swarm-demand-desc" class="mb-1 block text-[12px] font-medium text-[var(--text-secondary)]">目标与验收要求</label>
                        <textarea
                            id="swarm-demand-desc"
                            v-model="injectDescription"
                            rows="2"
                            class="nb-field-input resize-none"
                            placeholder="说明目标界面与关键交互，完成后附上 2× 真机实拍供对照"
                        />
                    </div>

                    <div class="rounded-[var(--radius-control)] border border-[var(--divider)] bg-[var(--bg-subtle)] p-2.5">
                        <label class="flex items-center justify-between gap-2 text-[12px] text-[var(--text-main)]">
                            <span class="flex items-center gap-2">
                                <input v-model="injectBackwardCompatible" type="checkbox" :disabled="injectKind !== 'owner_core'" />
                                <span>向后兼容现有业务战队接口</span>
                            </span>
                            <span v-if="injectKind !== 'owner_core'" class="text-[11px] text-[var(--text-muted)]">仅核心插单适用</span>
                        </label>
                        <input
                            v-model="injectMigrationPlan"
                            type="text"
                            :disabled="injectKind !== 'owner_core' || injectBackwardCompatible"
                            placeholder="取消向后兼容时，请填写受影响战队的同步迁移方案"
                            class="nb-field-input mt-2 disabled:opacity-50"
                        />
                    </div>

                    <div class="flex items-center justify-between gap-3 pt-2">
                        <span class="text-[11.5px]" :class="injectStatusError ? 'text-[var(--status-danger)]' : 'text-[var(--text-muted)]'" role="status">
                            {{ injectStatusError || (parsedInjectCalls === null ? "请输入 1 到 64 之间的整数席次" : "填写标题与验收要求后即可派发") }}
                        </span>
                        <div class="flex items-center gap-2">
                            <button type="button" class="modal-btn modal-btn-quiet" @click="closeInjectDialog">取消</button>
                            <button type="submit" class="modal-btn modal-btn-primary" :disabled="injectConfirmDisabled">
                                {{ injectBusy ? "派发中…" : "派发入列" }}
                            </button>
                        </div>
                    </div>
                </form>
            </div>
        </div>
    </div>
</template>

<style scoped>
.swarm-shell {
    display: flex;
    flex-direction: column;
    height: 100%;
    width: 100%;
    overflow: hidden;
    background-color: var(--bg-main);
    color: var(--text-main);
}
.font-serif-title {
    font-family: var(--font-display);
}
.tabular {
    font-variant-numeric: tabular-nums;
}

.r2-modal-backdrop {
    position: fixed;
    inset: 0;
    z-index: 50;
    background-color: var(--overlay-bg);
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 20px;
}
.r2-modal-dialog {
    width: min(512px, 100%);
    background-color: var(--dialog-surface, var(--bg-panel));
    backdrop-filter: var(--overlay-blur, blur(8px));
    -webkit-backdrop-filter: var(--overlay-blur, blur(8px));
    border-radius: var(--radius-dialog);
    border: 1px solid var(--border-color);
    box-shadow: var(--elevation-dialog);
    padding: 22px 24px 20px;
}
.choice-card {
    padding: 10px 12px;
    border-radius: calc(var(--radius-button-md) + 1px);
    border: 1px solid var(--border-color);
    background-color: var(--bg-subtle);
    text-align: left;
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}
.choice-card[aria-checked="true"] {
    background-color: var(--bg-panel);
    border-color: var(--accent-main);
    box-shadow: 0 0 0 1px var(--accent-main);
}
.nb-field-input {
    width: 100%;
    background-color: var(--bg-input);
    color: var(--text-main);
    border: 1px solid var(--border-color);
    border-radius: var(--radius-control);
    padding: 7px 10px;
    font-size: 13px;
    line-height: 1.45;
    transition: border-color var(--motion-fast) var(--ease-layout);
}
.nb-field-input:hover:not(:disabled) {
    border-color: var(--border-strong);
}
.nb-field-input:focus {
    outline: 2px solid var(--accent-main);
    outline-offset: 1px;
    border-color: var(--accent-main);
}
.modal-btn {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    height: 32px;
    padding: 0 14px;
    border-radius: var(--radius-button-md);
    border: 1px solid transparent;
    font-size: 12.5px;
    font-weight: 500;
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        opacity var(--motion-fast) var(--ease-layout);
}
.modal-btn:disabled {
    opacity: 0.45;
    cursor: not-allowed;
}
.modal-btn-quiet {
    background-color: transparent;
    color: var(--text-secondary);
}
.modal-btn-quiet:hover {
    background-color: color-mix(in srgb, var(--text-main) 6%, transparent);
    color: var(--text-main);
}
.modal-btn-primary {
    background-color: var(--accent-main);
    color: var(--text-inverse);
}
.modal-btn-primary:hover:not(:disabled) {
    background-color: color-mix(in srgb, var(--accent-main) 90%, var(--text-main));
}
</style>
