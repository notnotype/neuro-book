<script setup lang="ts">
import {
    AlertDialog,
    Checkbox,
    ChoiceGroup,
    Field,
    Input,
    ModalDialog,
    NumberInput,
    Select,
    Textarea,
} from "@notnotype/nb-ui/components";
import {computed, inject, nextTick, onBeforeUnmount, onMounted, ref, watch, watchEffect} from "vue";
import {useRouter} from "vue-router";
import {ApiError, getJson, sendJson} from "../host/api.js";
import {writeAppearance} from "../host/prefs.js";
import {SHELL_HEADER_KEY} from "../host/shell-header.js";
import {isEditableTarget, wantsSwarmCommandFocus} from "../host/shortcuts.js";
import {
    findPendingFinalMerge,
    formatCommandError,
    generateCommandId,
    getChangeApprovalGate,
    isTerminalChangeStatus,
    pickDefaultNodeId,
    pruneStaleDecisionReceipts,
    shouldAcceptSnapshot,
    type ChangeDecisionReceipt,
    type SwarmApiStateData,
    type SwarmCommandPayload,
    type SwarmCommandResponse,
    type SwarmMainViewMode,
} from "../host/swarm.js";
import {applyAppearance, currentTheme} from "../host/theme.js";
import LoadState from "../parts/LoadState.vue";
import SwarmChangeRequests from "../parts/SwarmChangeRequests.vue";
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
const manualRefreshing = ref(false);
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
const finalMergeReceipt = ref<ChangeDecisionReceipt | null>(null);
const finalMergeConfirmOpen = ref(false);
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

const needsOwnerCount = computed(() => {
    const snap = data.value?.snapshot;
    if (!snap) return 0;
    if (snap.lifecyclePhase === "completed" || snap.lifecyclePhase === "aborted") return 0;
    return snap.cockpit.agents.needsOwner
        + crCounts.value.ready
        + (snap.lifecyclePhase === "awaiting_owner_merge" ? 1 : 0);
});

function toggleAppearanceMode(): void {
    if (shellHeader) {
        shellHeader.cycleAppearance();
        return;
    }
    const next = currentTheme.value === "dark" ? "light" : "dark";
    writeAppearance(next);
    applyAppearance(next);
}

// 将当前蜂群状态与 +新增需求 入口注册进主浮岛 44px 一体化岛头（零双层顶栏）
watchEffect(() => {
    if (!shellHeader) return;
    if (!data.value) {
        shellHeader.registerSwarmBridge(null);
        return;
    }
    shellHeader.registerSwarmBridge({
        workId: props.workId,
        title: data.value.topology.title || data.value.snapshot.title,
        lifecyclePhase: data.value.snapshot.lifecyclePhase,
        needsOwnerCount: needsOwnerCount.value,
        canWrite: canWrite.value,
        writeDisabledReason: writeDisabledReason.value,
        onOpenInject: openInjectDialog,
    });
});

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
    const wasOpen = drawerOpen.value;
    if (!wasOpen) {
        drawerReturnFocusEl = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    }
    selectedNodeId.value = nodeId;
    drawerOpen.value = true;
    openPopover.value = null;
    if (!cmdPinnedManual.value) {
        cmdTargetId.value = nodeId;
    }
    // R2-4：仅在抽屉从关闭变为打开时移焦至抽屉根，键盘在“上一席/下一席”连按 Enter 时不夺走焦点
    if (!wasOpen) {
        void nextTick(() => {
            visualCompareRef.value?.focusDrawer();
        });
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
                const prevSnap = data.value?.snapshot ?? null;
                const nextSnap = res.data.snapshot;
                // R2-2：runId / topologyRevision / lifecyclePhase 变化时清空旧回执；stateRevision 推进时剔除已终态失效回执
                if (
                    prevSnap
                    && (
                        prevSnap.runId !== nextSnap.runId
                        || prevSnap.topologyRevision !== nextSnap.topologyRevision
                        || prevSnap.lifecyclePhase !== nextSnap.lifecyclePhase
                    )
                ) {
                    crReceipts.value = {};
                    finalMergeReceipt.value = null;
                } else if (!prevSnap || prevSnap.stateRevision !== nextSnap.stateRevision) {
                    const pruned = pruneStaleDecisionReceipts(nextSnap, crReceipts.value, finalMergeReceipt.value);
                    crReceipts.value = pruned.crReceipts;
                    finalMergeReceipt.value = pruned.finalMergeReceipt;
                }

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

// ---- M3 & M5：全局键盘快捷导航守卫（绝不劫持 Alt+←，区分键盘 :focus-visible 按钮与方向键复合控件） ----
const SPACE_INTERACTIVE_SELECTOR = "button, a, summary, [role='button'], [role='radio'], [role='tab'], [role='menuitem'], [role='option'], [role='checkbox'], [role='switch']";
const ARROW_GROUP_SELECTOR = "[role='radiogroup'], [role='tablist'], [role='menu'], [role='listbox']";

async function handleManualRefresh(): Promise<void> {
    manualRefreshing.value = true;
    try {
        await pollOnce({forceFresh: true});
    } finally {
        manualRefreshing.value = false;
    }
}

function onDocumentClick(): void {
    if (openPopover.value) {
        closePopover(false);
    }
}

function onKeydown(event: KeyboardEvent): void {
    if (event.defaultPrevented || event.isComposing) return;

    // 模态框（含 ModalDialog 及其放弃确认框、终审合入 AlertDialog）打开期间，交由 nb-ui 原语处理焦点环与 Escape
    if (injectOpen.value || finalMergeConfirmOpen.value || document.querySelector("[role='dialog'], [role='alertdialog']")) {
        return;
    }

    // ⌘. / Ctrl+. 或 ⌘J / Ctrl+J 聚焦底部悬浮指挥条（与 App.vue 全局搜索 ⌘K / Ctrl+K 完全零冲突）
    const keyTarget = event.target instanceof HTMLElement ? event.target : null;
    if (wantsSwarmCommandFocus(event, keyTarget)) {
        event.preventDefault();
        commandDockRef.value?.focusInput();
        return;
    }

    // 任何带 Alt / Ctrl / Meta / Shift 的按键一律原样放行给浏览器（绝不劫持 Alt+← 返回键！）
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
        return;
    }

    if (event.key === "Escape") {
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

    const target = event.target instanceof HTMLElement ? event.target : null;
    if (target && isEditableTarget(target)) {
        return;
    }

    if (drawerOpen.value) {
        if (event.key === " ") {
            // M3：仅当键盘用户通过 Tab 使按钮/控件处于 :focus-visible 时放行原生 Space；鼠标点过留下的焦点一律响应 0ms 瞬切
            const focusedCtrl = target?.closest(SPACE_INTERACTIVE_SELECTOR);
            if (focusedCtrl && focusedCtrl.matches(":focus-visible")) {
                return;
            }
            event.preventDefault();
            visualCompareRef.value?.flipInstant();
            return;
        }
        if (event.key === "ArrowUp" || event.key === "ArrowDown" || event.key === "ArrowLeft" || event.key === "ArrowRight") {
            // M3：方向键仅对输入控件与 radiogroup / tablist / menu / listbox 复合选择控件放行
            if (target?.closest(ARROW_GROUP_SELECTOR)) {
                return;
            }
            event.preventDefault();
            if (event.key === "ArrowUp") {
                visualCompareRef.value?.stepNode(-1);
            } else if (event.key === "ArrowDown") {
                visualCompareRef.value?.stepNode(1);
            } else if (event.key === "ArrowLeft") {
                if (!visualCompareRef.value?.stepEvidence(-1)) {
                    visualCompareRef.value?.stepNode(-1);
                }
            } else if (event.key === "ArrowRight") {
                if (!visualCompareRef.value?.stepEvidence(1)) {
                    visualCompareRef.value?.stepNode(1);
                }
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
    shellHeader?.registerSwarmBridge(null);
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
    finalMergeReceipt.value = null;
    finalMergeConfirmOpen.value = false;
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

function requestApproveFinalMerge(): void {
    if (!data.value || !canWrite.value || busyIntent.value) return;
    if (findPendingFinalMerge(data.value.snapshot.ownerCommands, finalMergeReceipt.value)) return;
    finalMergeConfirmOpen.value = true;
}

async function runApproveFinalMerge(): Promise<string | null> {
    if (!data.value || !canWrite.value) {
        return writeDisabledReason.value ?? "当前为只读或连接异常态，无法提交终审合入";
    }
    if (busyIntent.value) {
        return "当前有其它指令正在提交，请稍候重试";
    }
    const existing = findPendingFinalMerge(data.value.snapshot.ownerCommands, finalMergeReceipt.value);
    if (existing) return null;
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
        if (res.ok) {
            pendingCommandIds.delete(fullKey);
            finalMergeReceipt.value = {
                status: "ok",
                httpStatus: 202,
                message: "已收件（批准终审合入），等待总装执行",
            };
            lastInboxReceipt.value = {ok: true, text: "✓ 已收件：批准终审合入"};
            return null;
        }
        finalMergeReceipt.value = {
            status: res.httpStatus === 409 ? "conflict" : "error",
            httpStatus: res.httpStatus,
            message: res.message,
        };
        lastInboxReceipt.value = {ok: false, text: res.message};
        return res.message;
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
            <h1 tabindex="-1" class="sr-only">{{ data.topology.title || data.snapshot.title }}</h1>

            <!-- 1. S01 紧凑视角切换与运行脉搏细带（顶栏身份与主按钮已合入主浮岛 44px 岛头） -->
            <SwarmCockpitBar
                v-model:active-view="activeView"
                :data="data"
                :focus-node-id="focusNodeId"
                :visual-nodes-count="visualNodesCount"
                :ready-cr-count="crCounts.ready"
                :audit-cr-count="crCounts.audit"
                :open-popover="openPopover"
                :appearance="currentTheme"
                :has-shell-header="Boolean(shellHeader)"
                :connection-health="connectionHealth"
                :manual-refreshing="manualRefreshing"
                :last-synced-at="lastSyncedAt"
                :poll-error="pollError"
                :can-write="canWrite"
                :write-disabled-reason="writeDisabledReason"
                @toggle-popover="togglePopover"
                @toggle-appearance="toggleAppearanceMode"
                @refresh="void handleManualRefresh()"
                @open-inject="openInjectDialog"
            />

            <!-- R2-5：主舞台相对容器（抽屉、遮罩、原语浮层与底部指挥条全部承载在控制条下方，零顶栏/眉栏遮挡） -->
            <div class="relative flex min-h-0 flex-1 flex-col overflow-hidden" data-testid="swarm-stage-body">
                <!-- 2. 原语申购与变更审批双分组浮层 -->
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
                    :final-merge-receipt="finalMergeReceipt"
                    @hover-node="(id) => (hoveredNodeId = id)"
                    @inspect-node="openInspector"
                    @switch-view="(v) => (activeView = v)"
                    @approve-final-merge="requestApproveFinalMerge"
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
                    :receipts="crReceipts"
                    :final-merge-receipt="finalMergeReceipt"
                    @close="closeInspector(true)"
                    @select-node="openInspector"
                    @node-pause="(id) => void sendNodePauseResume(id, 'pause')"
                    @node-resume="(id) => void sendNodePauseResume(id, 'resume')"
                    @approve-cr="(payload) => void handleChangeDecision(payload)"
                    @open-all-crs="openPopover = 'cr'"
                    @approve-final-merge="requestApproveFinalMerge"
                />

                <!-- 5. S09 贴底居中唯一纸墨毛玻璃指挥条（⌘. / Ctrl+. 聚焦） -->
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
            </div>
        </template>

        <!-- 6. L2 归一化派发新需求对话框（不覆写 ModalDialog 圆角/遮罩/投影/动效/焦点环/按钮顺序） -->
        <!-- 挡页面：网页表单，填写蜂群新需求或核心插单并持久化提交至隔离命令收件箱 -->
        <ModalDialog
            v-model:open="injectOpen"
            title="派发新需求"
            size="md"
            confirm-label="派发入列"
            show-cancel
            :dirty="injectDirty"
            :busy="injectBusy"
            :confirm-disabled="injectConfirmDisabled"
            :close-on-overlay="false"
            :status="injectStatusError || (!canWrite && writeDisabledReason ? writeDisabledReason : '')"
            @confirm="void submitInjectProposal()"
        >
            <form class="space-y-3.5" novalidate @submit.prevent="void submitInjectProposal()">
                <Field label="热变更接入方式" size="sm" group>
                    <ChoiceGroup
                        :model-value="injectKind"
                        size="md"
                        full-width
                        :disabled="injectBusy"
                        :options="[
                            {value: 'owner_feature', label: '独立新模块（并行热插）', iconClass: 'i-lucide-git-fork', testId: 'swarm-inject-kind-feature'},
                            {value: 'owner_core', label: '改核心底座（高优单写）', iconClass: 'i-lucide-layers', testId: 'swarm-inject-kind-core'},
                        ]"
                        @update:model-value="(val) => { if (val === 'owner_feature' || val === 'owner_core') injectKind = val; }"
                    />
                </Field>

                <Field label="需求标题" size="sm" required>
                    <Input
                        v-model="injectTitle"
                        :disabled="injectBusy"
                        :maxlength="140"
                        placeholder="例如：角色关系图谱导出高清长图"
                        data-testid="swarm-inject-title"
                    />
                </Field>

                <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <Field label="指派战队" size="sm">
                        <Select
                            v-model="injectTeamId"
                            :options="teamSelectOptions"
                            :disabled="injectBusy || teamSelectOptions.length === 0"
                            placeholder="自动分派"
                            data-testid="swarm-inject-team"
                        />
                    </Field>
                    <Field
                        label="预计席次（1–64）"
                        size="sm"
                        required
                        :error="parsedInjectCalls === null ? '请输入 1 到 64 之间的整数席次' : ''"
                    >
                        <NumberInput
                            v-model="injectCalls"
                            min="1"
                            max="64"
                            step="1"
                            :disabled="injectBusy"
                            data-testid="swarm-inject-calls"
                        />
                    </Field>
                </div>

                <Field label="目标与验收要求" size="sm" required>
                    <Textarea
                        v-model="injectDescription"
                        :rows="3"
                        :disabled="injectBusy"
                        :maxlength="2000"
                        placeholder="说明目标界面与关键交互，完成后附上 2× 真机实拍供对照"
                        data-testid="swarm-inject-desc"
                    />
                </Field>

                <!-- 固定占位兼容区：切换独立新模块/改核心底座时对话框外框尺寸 0px 跳变 -->
                <div class="space-y-2 rounded-[var(--radius-control)] border border-[var(--border-color)] bg-[var(--bg-subtle)] p-3">
                    <div class="flex items-center justify-between gap-2">
                        <Checkbox
                            v-model="injectBackwardCompatible"
                            size="sm"
                            :disabled="injectBusy || injectKind !== 'owner_core'"
                            label="向后兼容现有业务战队接口"
                        />
                        <span class="shrink-0 text-[11px] text-[var(--text-muted)]">
                            {{ injectKind === "owner_core" ? "核心插单必填" : "仅核心插单适用" }}
                        </span>
                    </div>
                    <Field label="非兼容同步迁移方案" size="sm" hide-label>
                        <Input
                            v-model="injectMigrationPlan"
                            size="sm"
                            :disabled="injectBusy || injectKind !== 'owner_core' || injectBackwardCompatible"
                            :maxlength="1000"
                            placeholder="取消向后兼容时，请填写受影响战队的同步迁移方案"
                            data-testid="swarm-inject-migration"
                        />
                    </Field>
                </div>
            </form>

            <template #status>
                <span>
                    {{ parsedInjectCalls === null ? "请输入 1 到 64 之间的整数席次" : "填写标题与验收要求后即可派发" }}
                </span>
            </template>
        </ModalDialog>

        <!-- 7. 批准总装终审合入不可逆二次确认框（缺省 danger 危险确认态，直白说明后果，零内部机制术语） -->
        <AlertDialog
            v-model:open="finalMergeConfirmOpen"
            title="批准总装分支终审合入？"
            :description="`批准后，总装分支（${data?.snapshot.integrationBranch.name ?? '总装主线'}）将在门禁校验通过后合入目标主线；合入后无法自动撤销。`"
            confirm-label="批准终审合入"
            cancel-label="取消"
            :run="runApproveFinalMerge"
        />
    </div>
</template>

<style scoped>
.swarm-shell {
    display: flex;
    flex-direction: column;
    height: 100%;
    width: 100%;
    overflow: hidden;
    background-color: var(--bg-panel);
    color: var(--text-main);
}
</style>
