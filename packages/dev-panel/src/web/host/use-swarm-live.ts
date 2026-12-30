import {computed, nextTick, onScopeDispose, ref, shallowRef, watch, type ComputedRef, type Ref, type ShallowRef} from "vue";
import {ApiError, getJson} from "./api.js";
import {isEditableTarget} from "./shortcuts.js";
import type {SwarmGraphLayout, SwarmGraphNode} from "./swarm-graph.js";
import type {AgentTailData, DiffStatData} from "./types.js";

/**
 * `/now`（「此刻」）与 `/swarm/:workId`（蜂群总控台）共用的宿主级交互与按需实时取数控制器：
 * - 统一管理当前选中节点 / 专家团（`selectedId`）、L2 扩宽态（`460px ↔ 760px`）、待命计划展开集、分支折叠展开集与「等你拍板」全局多目标聚光；
 * - 轮询后若原选中节点 ID 变化（如 `agent:<sid>` 升级为编排节点 ID）先按 `sessionId` 自动续绑，若会话已结束或分支已合入则清除画布聚焦变暗并在 L2 内给出温和提示（M2）；
 * - 对选中节点的 `sessionId` 按需请求 `GET /api/now/agents/:sessionId/tail`，对 `checkoutKey` 按需请求 `GET /api/now/checkouts/:key/diff-stat`（带 30 秒 TTL 自动刷新，S10），
 *   使用独立 `AbortController` 拦截慢回包竞态；
 * - 精确限定键盘作用域（M6 + N5 + S7）：输入框内按键一律放行；`Esc` 在全部视图均可收起浮层与监视窗并归还焦点至触发元素；`↑/↓` 仅在图谱视图或 L2 监视窗已打开时切换节点。
 */

const SPACE_INTERACTIVE_SELECTOR =
    "button, a, summary, [role='button'], [role='radio'], [role='tab'], [role='menuitem'], [role='option'], [role='checkbox'], [role='switch']";
const ARROW_GROUP_SELECTOR = "[role='radiogroup'], [role='tablist'], [role='menu'], [role='listbox']";
const DIFF_CACHE_TTL_MS = 30_000;

export type SwarmLiveInspectorHandle = {
    flipOrOpenVisual: () => boolean;
    stepEvidence: (delta: -1 | 1) => boolean;
};

export type EndedTargetNotice = {
    title: string;
    workTag: string;
    detail: string;
};

export type SwarmLiveLayoutState = {
    expandedSquadIds: ReadonlySet<string>;
    expandedBranchSquadIds: ReadonlySet<string>;
    selectedId: string | null;
    diffByCheckoutKey: ReadonlyMap<string, DiffStatData>;
};

export type UseSwarmLiveOptions = {
    buildLayout: (state: SwarmLiveLayoutState) => SwarmGraphLayout;
    /** 页面主数据是否已加载（决定 Esc 是否生效，跨全部子视图均为 true）。 */
    pageReady: () => boolean;
    /** 当前是否处于活态图谱视图（未打开 L2 监视窗时，仅图谱视图响应 ↑/↓ 切换节点）。 */
    isGraphView: () => boolean;
    /** 选中或 ↑/↓ 切到某节点时微调画布平移以保证目标不被遮挡。 */
    onRevealTarget?: (targetId: string) => void;
    /** 全局展开/收起全部待命节点后重置视野居中。 */
    onFitAndCenter?: () => void;
    /** 绑定右侧 L2 监视窗实例以转发 `Space` 与左右切图。 */
    inspectorRef?: Ref<SwarmLiveInspectorHandle | null>;
    /** 若宿主另有打开的轻浮层（如运行状态与额度、变更申请），按 `Esc` 时优先关闭它。 */
    onCloseTopPopover?: () => boolean;
};

export type SwarmLiveController = {
    layout: ComputedRef<SwarmGraphLayout>;
    selectedId: Ref<string | null>;
    endedTargetNotice: Ref<EndedTargetNotice | null>;
    inspectorWide: Ref<boolean>;
    gateSpotlight: Ref<boolean>;
    expandedSquadIds: Ref<Set<string>>;
    expandedBranchSquadIds: Ref<Set<string>>;
    diffByCheckoutKey: ShallowRef<Map<string, DiffStatData>>;
    tailData: Ref<AgentTailData | null>;
    tailLoading: Ref<boolean>;
    tailError: Ref<string | null>;
    currentDiffData: ComputedRef<DiffStatData | null>;
    currentDiffFetchedAt: ComputedRef<string | null>;
    diffLoading: Ref<boolean>;
    diffError: Ref<string | null>;
    copiedText: Ref<string | null>;
    selectTarget: (targetId: string | null, opts?: {reveal?: boolean}) => void;
    closeInspector: (restoreFocus?: boolean) => void;
    stepPatrol: (delta: -1 | 1) => void;
    toggleGateSpotlight: () => void;
    toggleSquadStandby: (squadId: string) => void;
    toggleSquadBranches: (baseSquadId: string) => void;
    toggleAllStandby: () => void;
    refreshTail: () => void;
    refreshDiff: () => void;
    copyText: (text: string) => Promise<void>;
    handleKeydown: (event: KeyboardEvent) => void;
    /** 供宿主在切换作用域/视图或主动收起分组时包裹状态变更，同步换算或静默清空选中，绝不误报“会话已结束”（R1）。 */
    runUserLayoutChange: (mutate: () => void) => void;
};

function stripWorkPrefix(id: string): string {
    const sep = id.indexOf("::");
    return sep >= 0 ? id.slice(sep + 2) : id;
}

function isTargetInLayout(layout: SwarmGraphLayout, targetId: string): boolean {
    if (targetId.startsWith("squad:")) {
        const sqId = targetId.slice(6);
        return layout.placedSquads.some((s) => s.id === sqId);
    }
    return layout.placedNodes.has(targetId);
}

export function useSwarmLiveController(options: UseSwarmLiveOptions): SwarmLiveController {
    const selectedId = ref<string | null>(null);
    const endedTargetNotice = ref<EndedTargetNotice | null>(null);
    const inspectorWide = ref(false);
    const gateSpotlight = ref(false);
    const expandedSquadIds = ref<Set<string>>(new Set());
    const expandedBranchSquadIds = ref<Set<string>>(new Set());

    const diffByCheckoutKey = shallowRef<Map<string, DiffStatData>>(new Map());
    const diffFetchedIsoByKey = shallowRef<Map<string, string>>(new Map());
    const diffFetchedMsByKey = new Map<string, number>();

    const layout = computed<SwarmGraphLayout>(() =>
        options.buildLayout({
            expandedSquadIds: expandedSquadIds.value,
            expandedBranchSquadIds: expandedBranchSquadIds.value,
            selectedId: selectedId.value,
            diffByCheckoutKey: diffByCheckoutKey.value,
        }),
    );

    const tailData = ref<AgentTailData | null>(null);
    const tailLoading = ref(false);
    const tailError = ref<string | null>(null);
    const diffLoading = ref(false);
    const diffError = ref<string | null>(null);
    const copiedText = ref<string | null>(null);

    let tailController: AbortController | null = null;
    let diffController: AbortController | null = null;
    let copyTimer: ReturnType<typeof setTimeout> | null = null;
    let keyboardFocusActive = false;

    let lastSelectedMeta: {
        id: string;
        sessionId: string | null;
        swarmWorkId: string | null;
        swarmNodeId: string | null;
        squadWorkId: string | null;
        strippedSquadBaseId: string | null;
        title: string;
        workTag: string;
    } | null = null;
    let returnFocusTargetId: string | null = null;
    let returnFocusElement: HTMLElement | null = null;
    let userLayoutChangeDepth = 0;

    const onWindowPointerDown = () => {
        keyboardFocusActive = false;
    };
    if (typeof window !== "undefined") {
        window.addEventListener("pointerdown", onWindowPointerDown, true);
    }

    const selectedGraphNode = computed<SwarmGraphNode | null>(() => {
        const id = selectedId.value;
        if (!id || id.startsWith("squad:")) return null;
        return layout.value.placedNodes.get(id)?.node ?? null;
    });

    const activeSessionId = computed(() => selectedGraphNode.value?.sessionId ?? null);
    const activeCheckoutKey = computed(() => selectedGraphNode.value?.checkoutKey ?? null);

    const currentDiffData = computed<DiffStatData | null>(() => {
        const key = activeCheckoutKey.value;
        if (!key) return null;
        return diffByCheckoutKey.value.get(key) ?? null;
    });

    const currentDiffFetchedAt = computed<string | null>(() => {
        const key = activeCheckoutKey.value;
        if (!key) return null;
        return diffFetchedIsoByKey.value.get(key) ?? null;
    });

    function rememberSelectedMeta(curLayout: SwarmGraphLayout, id: string): void {
        if (id.startsWith("squad:")) {
            const sq = curLayout.placedSquads.find((s) => s.id === id.slice(6));
            if (sq) {
                lastSelectedMeta = {
                    id,
                    sessionId: null,
                    swarmWorkId: null,
                    swarmNodeId: null,
                    squadWorkId: sq.squad.workId,
                    strippedSquadBaseId: stripWorkPrefix(sq.squad.baseId),
                    title: sq.squad.name,
                    workTag: sq.squad.workTag,
                };
            }
            return;
        }
        const n = curLayout.placedNodes.get(id)?.node;
        if (n) {
            lastSelectedMeta = {
                id,
                sessionId: n.sessionId,
                swarmWorkId: n.swarmWorkId,
                swarmNodeId: n.swarmNodeId,
                squadWorkId: null,
                strippedSquadBaseId: null,
                title: n.title,
                workTag: n.workTag,
            };
        }
    }

    function captureTriggerElement(targetId: string): void {
        returnFocusTargetId = targetId;
        if (typeof document === "undefined") return;
        const active = document.activeElement;
        if (
            active instanceof HTMLElement
            && active !== document.body
            && !active.closest("[data-testid='swarm-live-inspector']")
        ) {
            returnFocusElement = active;
        }
    }

    function escapeAttr(val: string): string {
        if (typeof CSS !== "undefined" && typeof CSS.escape === "function") {
            return CSS.escape(val);
        }
        return val.replace(/["\\]/gu, "\\$&");
    }

    function isElementFocusableNow(el: HTMLElement | null): el is HTMLElement {
        if (!el || !el.isConnected || el.closest("[inert]")) return false;
        let cur: HTMLElement | null = el;
        while (cur) {
            const cs = getComputedStyle(cur);
            if (cs.display === "none" || cs.visibility === "hidden") return false;
            cur = cur.parentElement;
        }
        return true;
    }

    function restoreTriggerFocus(): void {
        if (typeof document === "undefined") return;
        const tid = returnFocusTargetId;
        const fallbackEl = returnFocusElement;
        void nextTick(() => {
            if (isElementFocusableNow(fallbackEl)) {
                fallbackEl.focus({preventScroll: true});
                return;
            }
            if (tid) {
                const selector = tid.startsWith("squad:")
                    ? `[data-select-squad="${escapeAttr(tid.slice(6))}"]`
                    : `[data-node-id="${escapeAttr(tid)}"]`;
                const nodeEl = document.querySelector<HTMLElement>(selector);
                if (isElementFocusableNow(nodeEl)) {
                    nodeEl.focus({preventScroll: true});
                }
            }
        });
    }

    function fetchTail(sessionId: string | null): void {
        tailController?.abort();
        tailController = null;
        tailError.value = null;
        if (!sessionId) {
            tailData.value = null;
            tailLoading.value = false;
            return;
        }
        const local = new AbortController();
        tailController = local;
        tailLoading.value = true;
        void (async () => {
            try {
                const res = await getJson<AgentTailData>(
                    `/api/now/agents/${encodeURIComponent(sessionId)}/tail`,
                    local.signal,
                );
                if (local.signal.aborted || activeSessionId.value !== sessionId) return;
                tailData.value = res.data;
            } catch (error) {
                if (local.signal.aborted || activeSessionId.value !== sessionId) return;
                if (error instanceof DOMException && error.name === "AbortError") return;
                tailError.value = error instanceof ApiError ? error.message : String(error);
            } finally {
                if (tailController === local) {
                    tailController = null;
                    tailLoading.value = false;
                }
            }
        })();
    }

    function isDiffFresh(checkoutKey: string): boolean {
        if (!diffByCheckoutKey.value.has(checkoutKey)) return false;
        const ts = diffFetchedMsByKey.get(checkoutKey) ?? 0;
        return Date.now() - ts < DIFF_CACHE_TTL_MS;
    }

    function fetchDiff(checkoutKey: string | null, force = false): void {
        diffController?.abort();
        diffController = null;
        diffError.value = null;
        if (!checkoutKey) {
            diffLoading.value = false;
            return;
        }
        if (!force && isDiffFresh(checkoutKey)) {
            diffLoading.value = false;
            return;
        }
        const local = new AbortController();
        diffController = local;
        diffLoading.value = true;
        void (async () => {
            try {
                const res = await getJson<DiffStatData>(
                    `/api/now/checkouts/${encodeURIComponent(checkoutKey)}/diff-stat`,
                    local.signal,
                );
                if (local.signal.aborted) return;
                const nowStamp = Date.now();
                diffFetchedMsByKey.set(checkoutKey, nowStamp);

                const nextMap = new Map(diffByCheckoutKey.value);
                nextMap.set(checkoutKey, res.data);
                diffByCheckoutKey.value = nextMap;

                const nextIso = new Map(diffFetchedIsoByKey.value);
                nextIso.set(checkoutKey, new Date(nowStamp).toISOString());
                diffFetchedIsoByKey.value = nextIso;
            } catch (error) {
                if (local.signal.aborted || activeCheckoutKey.value !== checkoutKey) return;
                if (error instanceof DOMException && error.name === "AbortError") return;
                diffError.value = error instanceof ApiError ? error.message : String(error);
            } finally {
                if (diffController === local) {
                    diffController = null;
                    diffLoading.value = false;
                }
            }
        })();
    }

    watch(activeSessionId, (sid, prevSid) => {
        if (sid !== prevSid) {
            tailData.value = null;
            fetchTail(sid);
        }
    });

    watch(activeCheckoutKey, (ckey, prevCkey) => {
        if (ckey !== prevCkey) {
            fetchDiff(ckey, false);
        } else if (ckey && !isDiffFresh(ckey)) {
            fetchDiff(ckey, true);
        }
    });

    function findReboundTargetId(nextLayout: SwarmGraphLayout): string | null {
        const meta = lastSelectedMeta;
        if (!meta) return null;
        if (meta.strippedSquadBaseId) {
            const matchedSquad = nextLayout.placedSquads.find(
                (ps) =>
                    ps.squad.workId === meta.squadWorkId
                    && stripWorkPrefix(ps.squad.baseId) === meta.strippedSquadBaseId,
            );
            return matchedSquad ? `squad:${matchedSquad.id}` : null;
        }
        if (meta.sessionId) {
            const bySession = nextLayout.nodeList.find((item) => item.node.sessionId === meta.sessionId);
            if (bySession) return bySession.id;
        }
        if (meta.swarmWorkId && meta.swarmNodeId) {
            const bySwarmNode = nextLayout.nodeList.find(
                (item) =>
                    item.node.swarmWorkId === meta.swarmWorkId
                    && item.node.swarmNodeId === meta.swarmNodeId,
            );
            if (bySwarmNode) return bySwarmNode.id;
        }
        return null;
    }

    function reconcileSelectionWithLayout(nextLayout: SwarmGraphLayout, isUserChange: boolean): void {
        const curId = selectedId.value;
        if (!curId) return;
        if (isTargetInLayout(nextLayout, curId)) {
            rememberSelectedMeta(nextLayout, curId);
            endedTargetNotice.value = null;
            return;
        }
        const reboundId = findReboundTargetId(nextLayout);
        if (reboundId) {
            selectedId.value = reboundId;
            returnFocusTargetId = reboundId;
            rememberSelectedMeta(nextLayout, reboundId);
            endedTargetNotice.value = null;
            return;
        }
        // R1：用户主动切作用域/视图、收起分支/待命节点，或单 Work 作用域尚在加载占位时，静默清空选中，绝不误报“该会话已结束”
        if (isUserChange || userLayoutChangeDepth > 0 || nextLayout.isPendingPlaceholder) {
            selectedId.value = null;
            lastSelectedMeta = null;
            endedTargetNotice.value = null;
            return;
        }
        const prevMeta = lastSelectedMeta;
        selectedId.value = null;
        lastSelectedMeta = null;
        endedTargetNotice.value = {
            title: prevMeta?.title ?? "原选中节点已结束",
            workTag: prevMeta?.workTag ?? "状态已更新",
            detail: "这张卡片已不在画布上（可能已收起、合入或结束），画布已恢复全景。",
        };
    }

    function runUserLayoutChange(mutate: () => void): void {
        userLayoutChangeDepth += 1;
        try {
            mutate();
            reconcileSelectionWithLayout(layout.value, true);
        } finally {
            userLayoutChangeDepth -= 1;
        }
    }

    // M2 + R1 + S10：每次图谱布局随轮询或异步详情更新时：
    // 1) 若原选中节点 ID 消失，优先按 sessionId / (swarmWorkId + swarmNodeId) 自动续绑；若属数据源轮询真实结束才在 L2 提示；
    // 2) 若当前打开的工作树改动统计已超过 30 秒 TTL，后台静默重取最新改动统计。
    watch(layout, (nextLayout) => {
        reconcileSelectionWithLayout(nextLayout, false);

        const ckey = activeCheckoutKey.value;
        if (ckey && !diffLoading.value && !isDiffFresh(ckey)) {
            fetchDiff(ckey, true);
        }
    });

    function selectTarget(targetId: string | null, opts: {reveal?: boolean} = {}): void {
        endedTargetNotice.value = null;
        if (!targetId) {
            selectedId.value = null;
            lastSelectedMeta = null;
            gateSpotlight.value = false;
            return;
        }
        captureTriggerElement(targetId);
        if (!layout.value.gateNodeIds.includes(targetId)) {
            gateSpotlight.value = false;
        }
        selectedId.value = targetId;
        rememberSelectedMeta(layout.value, targetId);
        if (opts.reveal) {
            options.onRevealTarget?.(targetId);
        }
        // 再次选中同一节点且缓存已过 30s TTL 时触发重取（S10）
        const ckey = layout.value.placedNodes.get(targetId)?.node.checkoutKey ?? null;
        if (ckey && !diffLoading.value && !isDiffFresh(ckey)) {
            fetchDiff(ckey, true);
        }
    }

    function closeInspector(restoreFocus = true): void {
        const hadOpen = selectedId.value !== null || endedTargetNotice.value !== null;
        selectedId.value = null;
        endedTargetNotice.value = null;
        lastSelectedMeta = null;
        gateSpotlight.value = false;
        if (restoreFocus && hadOpen) {
            restoreTriggerFocus();
        }
    }

    function stepPatrol(delta: -1 | 1): void {
        const order = layout.value.patrolOrderIds;
        if (order.length === 0) return;
        const curIdx = selectedId.value ? order.indexOf(selectedId.value) : -1;
        const nextIdx = curIdx < 0
            ? (delta > 0 ? 0 : order.length - 1)
            : (curIdx + delta + order.length) % order.length;
        gateSpotlight.value = false;
        endedTargetNotice.value = null;
        const target = order[nextIdx]!;
        returnFocusTargetId = target;
        selectedId.value = target;
        rememberSelectedMeta(layout.value, target);
        options.onRevealTarget?.(target);
    }

    // N2：点击「等你拍板 (N)」同时高亮画布上全部待拍板节点（对称开关），不因单设 selectedId 缩成只亮一个
    function toggleGateSpotlight(): void {
        const gates = layout.value.gateNodeIds;
        if (gates.length === 0) {
            gateSpotlight.value = false;
            return;
        }
        if (gateSpotlight.value) {
            gateSpotlight.value = false;
            return;
        }
        endedTargetNotice.value = null;
        selectedId.value = null;
        lastSelectedMeta = null;
        gateSpotlight.value = true;
        options.onRevealTarget?.(gates[0]!);
    }

    function toggleSquadStandby(squadId: string): void {
        const targetSquad = layout.value.placedSquads.find((ps) => ps.id === squadId);
        const isCurrentlyOpen = expandedSquadIds.value.has(squadId) || Boolean(targetSquad?.squad.expanded);
        const selectedInside = Boolean(selectedId.value && targetSquad?.memberIds.includes(selectedId.value));
        runUserLayoutChange(() => {
            const next = new Set(expandedSquadIds.value);
            if (isCurrentlyOpen) {
                next.delete(squadId);
                if (targetSquad) next.delete(targetSquad.squad.baseId);
                // N-S1：用户主动收起含选中节点的已完工组时，同步清空选中态避免 S4 保护机制阻止收起
                if (selectedInside && (targetSquad?.squad.foldedCompletedCount ?? 0) > 0) {
                    selectedId.value = null;
                    lastSelectedMeta = null;
                    endedTargetNotice.value = null;
                }
            } else {
                next.add(squadId);
            }
            expandedSquadIds.value = next;
        });
    }

    function toggleSquadBranches(baseSquadId: string): void {
        runUserLayoutChange(() => {
            const next = new Set(expandedBranchSquadIds.value);
            if (next.has(baseSquadId)) next.delete(baseSquadId);
            else next.add(baseSquadId);
            expandedBranchSquadIds.value = next;
        });
    }

    function toggleAllStandby(): void {
        const expandable = layout.value.placedSquads
            .filter((ps) => ps.squad.standbyCount > 0)
            .map((ps) => ps.id);
        if (expandable.length === 0) return;
        const allOpen = expandable.every((id) => expandedSquadIds.value.has(id));
        runUserLayoutChange(() => {
            // 只切换含待命节点的分组，不误收用户手动展开的已完工分组
            const next = new Set(expandedSquadIds.value);
            if (allOpen) {
                for (const id of expandable) next.delete(id);
            } else {
                for (const id of expandable) next.add(id);
            }
            expandedSquadIds.value = next;
        });
        options.onFitAndCenter?.();
    }

    function refreshTail(): void {
        fetchTail(activeSessionId.value);
    }

    function refreshDiff(): void {
        fetchDiff(activeCheckoutKey.value, true);
    }

    async function copyText(text: string): Promise<void> {
        if (!text) return;
        try {
            await navigator.clipboard.writeText(text);
            copiedText.value = text;
            if (copyTimer) clearTimeout(copyTimer);
            copyTimer = setTimeout(() => {
                copyTimer = null;
                if (copiedText.value === text) copiedText.value = null;
            }, 1800);
        } catch (error) {
            console.warn("复制到剪贴板失败", error);
        }
    }

    function handleKeydown(event: KeyboardEvent): void {
        if (event.defaultPrevented || event.isComposing) return;
        if (event.key === "Tab") {
            keyboardFocusActive = true;
            return;
        }
        if (!options.pageReady()) return;
        if (typeof document !== "undefined" && document.querySelector("[role='dialog'], [role='alertdialog']")) {
            return;
        }
        // 严格放行全部带修饰键的组合（绝不劫持浏览器返回 Alt+← 或全局搜索 ⌘K）
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
            return;
        }

        // N5：先检查输入框 / 文本域 / 可编辑区，输入框内按 Esc 或方向键一律交还给输入控件本身
        const target = event.target instanceof HTMLElement ? event.target : null;
        if (target && isEditableTarget(target)) {
            return;
        }

        // M6：Esc 在全部视图（含清单、视觉展板、四级架构、活态图谱）均可收起浮层与 L2 监视窗并归还焦点
        if (event.key === "Escape") {
            if (options.onCloseTopPopover?.()) {
                event.preventDefault();
                return;
            }
            if (selectedId.value !== null || endedTargetNotice.value !== null || gateSpotlight.value) {
                event.preventDefault();
                closeInspector(true);
                return;
            }
            return;
        }

        const inspectorOpen = selectedId.value !== null || endedTargetNotice.value !== null;

        // M6：↑/↓ 切换节点仅在图谱视图（isGraphView）或 L2 监视窗已打开时生效，绝不在未开窗的展板/架构/清单劫持页面滚动
        if (event.key === "ArrowUp" || event.key === "ArrowDown") {
            if (!options.isGraphView() && !inspectorOpen) return;
            if (target?.closest(ARROW_GROUP_SELECTOR)) return;
            event.preventDefault();
            stepPatrol(event.key === "ArrowUp" ? -1 : 1);
            return;
        }

        if (selectedId.value !== null && !selectedId.value.startsWith("squad:")) {
            if (event.key === " ") {
                if (target?.closest("[data-testid='swarm-stage-instant'], [data-testid='swarm-flip-hint']")) {
                    return;
                }
                const focusedCtrl = target?.closest(SPACE_INTERACTIVE_SELECTOR);
                if (keyboardFocusActive && focusedCtrl) {
                    return;
                }
                if (options.inspectorRef?.value?.flipOrOpenVisual()) {
                    event.preventDefault();
                }
                return;
            }
            if (event.key === "ArrowLeft" || event.key === "ArrowRight") {
                if (target?.closest(ARROW_GROUP_SELECTOR)) return;
                if (options.inspectorRef?.value?.stepEvidence(event.key === "ArrowLeft" ? -1 : 1)) {
                    event.preventDefault();
                }
            }
        }
    }

    onScopeDispose(() => {
        tailController?.abort();
        diffController?.abort();
        if (copyTimer) clearTimeout(copyTimer);
        if (typeof window !== "undefined") {
            window.removeEventListener("pointerdown", onWindowPointerDown, true);
        }
    });

    return {
        layout,
        selectedId,
        endedTargetNotice,
        inspectorWide,
        gateSpotlight,
        expandedSquadIds,
        expandedBranchSquadIds,
        diffByCheckoutKey,
        tailData,
        tailLoading,
        tailError,
        currentDiffData,
        currentDiffFetchedAt,
        diffLoading,
        diffError,
        copiedText,
        selectTarget,
        closeInspector,
        stepPatrol,
        toggleGateSpotlight,
        toggleSquadStandby,
        toggleSquadBranches,
        toggleAllStandby,
        refreshTail,
        refreshDiff,
        copyText,
        handleKeydown,
        runUserLayoutChange,
    };
}
