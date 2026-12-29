import {computed, onScopeDispose, ref, shallowRef, watch, type ComputedRef, type Ref, type ShallowRef} from "vue";
import {ApiError, getJson} from "./api.js";
import {isEditableTarget} from "./shortcuts.js";
import type {SwarmGraphLayout, SwarmGraphNode} from "./swarm-graph.js";
import type {AgentTailData, DiffStatData} from "./types.js";

/**
 * `/now`（「此刻」）与 `/swarm/:workId`（蜂群总控台）共用的宿主级交互与按需实时取数控制器：
 * - 统一管理当前选中节点 / 专家团（`selectedId`）、L2 扩宽态（`460px ↔ 760px`）、待命计划展开集与「等你拍板」循环聚光；
 * - 对选中节点的 `sessionId` 按需请求 `GET /api/now/agents/:sessionId/tail`，对 `checkoutKey` 按需请求 `GET /api/now/checkouts/:key/diff-stat`，
 *   使用独立 `AbortController` 拦截慢回包竞态，并将已采回的 `DiffStatData` 缓存在 `diffByCheckoutKey` 中反哺画布节点底注；
 * - 统一承载无遮罩键盘快捷键（`↑/↓` 沿图谱连巡、`Space` 0ms 原稿/实拍瞬切、`Esc` 收起浮层或监视窗），严格放行修饰键与输入/复合控件。
 */

const SPACE_INTERACTIVE_SELECTOR =
    "button, a, summary, [role='button'], [role='radio'], [role='tab'], [role='menuitem'], [role='option'], [role='checkbox'], [role='switch']";
const ARROW_GROUP_SELECTOR = "[role='radiogroup'], [role='tablist'], [role='menu'], [role='listbox']";

export type SwarmLiveInspectorHandle = {
    flipOrOpenVisual: () => boolean;
    stepEvidence: (delta: -1 | 1) => boolean;
};

export type UseSwarmLiveOptions = {
    layout: ComputedRef<SwarmGraphLayout>;
    /** 当前主视图是否启用键盘 `↑/↓` 连巡与 `Space` 瞬切。 */
    keyboardActive: () => boolean;
    /** 选中或连巡切到某节点时微调画布平移以保证目标在视野内。 */
    onRevealTarget?: (targetId: string) => void;
    /** 全局展开/收起全部待命节点后重置视野居中。 */
    onFitAndCenter?: () => void;
    /** 绑定右侧 L2 监视窗实例以转发 `Space` 与左右切图。 */
    inspectorRef?: Ref<SwarmLiveInspectorHandle | null>;
    /** 若宿主另有打开的轻浮层（如运行脉搏、原语申购），按 `Esc` 时优先关闭它。 */
    onCloseTopPopover?: () => boolean;
};

export type SwarmLiveController = {
    selectedId: Ref<string | null>;
    inspectorWide: Ref<boolean>;
    gateSpotlight: Ref<boolean>;
    expandedSquadIds: Ref<Set<string>>;
    diffByCheckoutKey: ShallowRef<Map<string, DiffStatData>>;
    tailData: Ref<AgentTailData | null>;
    tailLoading: Ref<boolean>;
    tailError: Ref<string | null>;
    currentDiffData: ComputedRef<DiffStatData | null>;
    diffLoading: Ref<boolean>;
    diffError: Ref<string | null>;
    copiedText: Ref<string | null>;
    selectTarget: (targetId: string | null, opts?: {reveal?: boolean}) => void;
    stepPatrol: (delta: -1 | 1) => void;
    toggleGateSpotlight: () => void;
    toggleSquadStandby: (squadId: string) => void;
    toggleAllStandby: () => void;
    refreshTail: () => void;
    refreshDiff: () => void;
    copyText: (text: string) => Promise<void>;
    handleKeydown: (event: KeyboardEvent) => void;
};

export function useSwarmLiveController(options: UseSwarmLiveOptions): SwarmLiveController {
    const selectedId = ref<string | null>(null);
    const inspectorWide = ref(false);
    const gateSpotlight = ref(false);
    const gateCycleIdx = ref(0);
    const expandedSquadIds = ref<Set<string>>(new Set());

    const diffByCheckoutKey = shallowRef<Map<string, DiffStatData>>(new Map());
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

    const onWindowPointerDown = () => {
        keyboardFocusActive = false;
    };
    if (typeof window !== "undefined") {
        window.addEventListener("pointerdown", onWindowPointerDown, true);
    }

    const selectedGraphNode = computed<SwarmGraphNode | null>(() => {
        const id = selectedId.value;
        if (!id || id.startsWith("squad:")) return null;
        return options.layout.value.placedNodes.get(id)?.node ?? null;
    });

    const activeSessionId = computed(() => selectedGraphNode.value?.sessionId ?? null);
    const activeCheckoutKey = computed(() => selectedGraphNode.value?.checkoutKey ?? null);

    const currentDiffData = computed<DiffStatData | null>(() => {
        const key = activeCheckoutKey.value;
        if (!key) return null;
        return diffByCheckoutKey.value.get(key) ?? null;
    });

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

    function fetchDiff(checkoutKey: string | null, force = false): void {
        diffController?.abort();
        diffController = null;
        diffError.value = null;
        if (!checkoutKey) {
            diffLoading.value = false;
            return;
        }
        if (!force && diffByCheckoutKey.value.has(checkoutKey)) {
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
                const nextMap = new Map(diffByCheckoutKey.value);
                nextMap.set(checkoutKey, res.data);
                diffByCheckoutKey.value = nextMap;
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
        }
    });

    function selectTarget(targetId: string | null, opts: {reveal?: boolean} = {}): void {
        if (!targetId) {
            selectedId.value = null;
            gateSpotlight.value = false;
            return;
        }
        if (!options.layout.value.gateNodeIds.includes(targetId)) {
            gateSpotlight.value = false;
        }
        selectedId.value = targetId;
        if (opts.reveal) {
            options.onRevealTarget?.(targetId);
        }
    }

    function stepPatrol(delta: -1 | 1): void {
        const order = options.layout.value.patrolOrderIds;
        if (order.length === 0) return;
        const curIdx = selectedId.value ? order.indexOf(selectedId.value) : -1;
        const nextIdx = curIdx < 0
            ? (delta > 0 ? 0 : order.length - 1)
            : (curIdx + delta + order.length) % order.length;
        gateSpotlight.value = false;
        const target = order[nextIdx]!;
        selectedId.value = target;
        options.onRevealTarget?.(target);
    }

    function toggleGateSpotlight(): void {
        const gates = options.layout.value.gateNodeIds;
        if (gates.length === 0) {
            gateSpotlight.value = false;
            return;
        }
        if (!gateSpotlight.value) {
            gateSpotlight.value = true;
            gateCycleIdx.value = 0;
            const first = gates[0]!;
            selectedId.value = first;
            options.onRevealTarget?.(first);
            return;
        }
        const nextIdx = gateCycleIdx.value + 1;
        if (nextIdx < gates.length) {
            gateCycleIdx.value = nextIdx;
            const nextGate = gates[nextIdx]!;
            selectedId.value = nextGate;
            options.onRevealTarget?.(nextGate);
            return;
        }
        gateSpotlight.value = false;
    }

    function toggleSquadStandby(squadId: string): void {
        const next = new Set(expandedSquadIds.value);
        if (next.has(squadId)) next.delete(squadId);
        else next.add(squadId);
        expandedSquadIds.value = next;
    }

    function toggleAllStandby(): void {
        const expandable = options.layout.value.placedSquads
            .filter((ps) => ps.squad.standbyCount > 0)
            .map((ps) => ps.id);
        if (expandable.length === 0) return;
        const allOpen = expandable.every((id) => expandedSquadIds.value.has(id));
        expandedSquadIds.value = allOpen ? new Set() : new Set(expandable);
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
        if (!options.keyboardActive()) return;
        if (typeof document !== "undefined" && document.querySelector("[role='dialog'], [role='alertdialog']")) {
            return;
        }
        if (event.key === "Tab") {
            keyboardFocusActive = true;
            return;
        }

        // 严格放行全部带修饰键的组合（绝不劫持浏览器返回 Alt+← 或全局搜索 ⌘K）
        if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) {
            return;
        }

        if (event.key === "Escape") {
            if (options.onCloseTopPopover?.()) {
                event.preventDefault();
                return;
            }
            if (selectedId.value !== null || gateSpotlight.value) {
                event.preventDefault();
                selectedId.value = null;
                gateSpotlight.value = false;
                return;
            }
        }

        const target = event.target instanceof HTMLElement ? event.target : null;
        if (target && isEditableTarget(target)) {
            return;
        }

        if (event.key === "ArrowUp" || event.key === "ArrowDown") {
            if (target?.closest(ARROW_GROUP_SELECTOR)) return;
            event.preventDefault();
            stepPatrol(event.key === "ArrowUp" ? -1 : 1);
            return;
        }

        if (selectedId.value !== null && !selectedId.value.startsWith("squad:")) {
            if (event.key === " ") {
                // 焦点本身就在瞬切舞台按钮上时交由按钮原生 Space 触发，避免同一次按键翻转两次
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
        selectedId,
        inspectorWide,
        gateSpotlight,
        expandedSquadIds,
        diffByCheckoutKey,
        tailData,
        tailLoading,
        tailError,
        currentDiffData,
        diffLoading,
        diffError,
        copiedText,
        selectTarget,
        stepPatrol,
        toggleGateSpotlight,
        toggleSquadStandby,
        toggleAllStandby,
        refreshTail,
        refreshDiff,
        copyText,
        handleKeydown,
    };
}
