<script setup lang="ts">
import type {HTMLAttributes} from "vue";
/**
 * 一维分隔面板：自建一份手势 scope，用纯函数在自己身上求解，发 `gesture-*` 与 `layout`。Grid 不用它，叶与分隔线由 `NestedGrid`
 * 直接摆放，两边共用的是 `SashHandle`。
 *
 * 几何一律 CSS px：`sizesPx` 与 `panels` 同序，合计等于面板空间（不含 sash 占用）。没有百分比往返。
 */
import {computed, nextTick, onBeforeUnmount, provide, ref, shallowRef, useId, watch} from "vue";
import {allocateSashPanels, type SashPanel} from "../grid-geometry";
import {DEFAULT_SASH_SIZE} from "../grid-rects";
import {ariaMax, panelBounds, sashPanelsOfConfig} from "./grid-splitter";
import type {SplitterPanelConfig} from "./grid-splitter";
import SashHandle from "./SashHandle.vue";
import {SASH_GESTURE_SCOPE_KEY} from "./sash-scope";
import {createSplitterSession, type SplitterGestureChange} from "../splitter-session";
import {layoutDurationMs} from "./layout-vars";
import {useLayoutExtent} from "./useLayoutExtent";
import {useLayoutText} from "./layout-text";
import {useSashSnap} from "./useSashSnap";
import {useSashGesture} from "./useSashGesture";
import type {SashGestureBinding, SashGestureHost} from "../sash-gesture";
import type {SplitterGestureCancellation, SplitterGestureState} from "../splitter-gesture";
import type {GridAxis, GridExtent} from "../grid-types";

const props = withDefaults(defineProps<{
    direction?: "horizontal" | "vertical";
    disabled?: boolean;
    panels?: SplitterPanelConfig[];
    /** 每条边界的主轴 px 占用；缺项 1px，0 表示不可交互的接缝。 */
    sashSizes?: readonly number[];
    /** 受控呈现 px（合计 = 面板空间，不含 sash）。缺省时组件在自己的 scope 内分配。 */
    sizesPx?: readonly number[];
} & /* @vue-ignore */ HTMLAttributes>(), {
    direction: "horizontal",
    disabled: false,
    panels: () => [],
    sashSizes: () => [],
    sizesPx: undefined,
});

const emit = defineEmits<{
    (e: "layout", sizesPx: readonly number[]): void;
    (e: "gesture-start", state: SplitterGestureState): void;
    (e: "gesture-update", state: SplitterGestureState): void;
    (e: "gesture-end", state: SplitterGestureState): void;
    (e: "gesture-cancel", info: SplitterGestureCancellation): void;
    (e: "motion-start", panelIds: readonly string[]): void;
    (e: "motion-end", panelIds: readonly string[]): void;
}>();

defineSlots<Record<`panel-${string}`, (props: {panel: SplitterPanelConfig; index: number}) => unknown> & {default(): unknown}>();

/** 分隔线身份（`data-sash`、会话）里的分支 id：独立的 Splitter 只有这一个。 */
const BRANCH_ID = "panels";

const text = useLayoutText();
const axis = computed<GridAxis>(() => props.direction === "horizontal" ? "width" : "height");
const panelIds = computed(() => props.panels.map((panel, index) => panel.id ?? `panel-${index}`));
const panelIdsKey = computed(() => panelIds.value.join("|"));
/** 分隔线读屏名称里的显示名：面板配置的 `label`，没给或空串时用面板 id。 */
const panelLabels = computed(() => props.panels.map((panel, index) => (panel.label === undefined || panel.label === "" ? panelIds.value[index]! : panel.label)));
const instanceId = useId();
const domPanelIds = computed(() => panelIds.value.map((id) => `${instanceId}-${id}`));

const sashSizes = computed(() => {
    const boundaryCount = Math.max(0, props.panels.length - 1);
    if (props.sashSizes.length > boundaryCount) {
        console.warn(`[nb-layout/Splitter] sashSizes has ${props.sashSizes.length} entries for ${boundaryCount} boundaries; extra entries are ignored.`);
    }
    return Array.from({length: boundaryCount}, (_, index) => {
        const size = props.sashSizes[index] ?? DEFAULT_SASH_SIZE;
        if (Number.isFinite(size) && size >= 0) {
            return size;
        }
        console.warn(`[nb-layout/Splitter] sashSizes[${index}] must be a finite non-negative number; using ${DEFAULT_SASH_SIZE}px.`);
        return DEFAULT_SASH_SIZE;
    });
});
const sashTotal = computed(() => sashSizes.value.reduce((sum, size) => sum + size, 0));
const sashSizesKey = computed(() => sashSizes.value.join(","));

/** 面板配置 → 会话/aria 共用的 SashPanel；尺寸取当前呈现。 */
const sashPanels = computed<SashPanel[]>(() => sashPanelsOfConfig(props.panels, renderedSizes.value));

const rootEl = ref<HTMLElement | null>(null);
/** 主轴承载尺寸：与 Grid 会话共用同一份**布局盒**测量（变换后的 rect 不是分配依据）。 */
const measuredExtent = useLayoutExtent(rootEl);
const measuredMain = computed(() => {
    const extent = measuredExtent.value;
    if (extent === null) {
        return 0;
    }
    return axis.value === "width" ? extent.width : extent.height;
});

const localSizes = ref<number[]>([]);
let localSnapshot: readonly number[] | null = null;
let lastState: SplitterGestureState | null = null;
let sessionCounter = 0;

const localHost: SashGestureHost<SplitterGestureState, SplitterGestureChange> = {
    begin(input) {
        const sashIndex = input.sashes[0]?.index;
        if (sashIndex === undefined || props.panels.length < 2) {
            return null;
        }
        const baselinePx = renderedSizes.value;
        if (baselinePx.length !== props.panels.length) {
            return null;
        }
        sessionCounter += 1;
        const session = createSplitterSession({
            sessionId: `${instanceId}-${sessionCounter}`,
            contextKey: BRANCH_ID,
            source: input.source,
            revision: 0,
            branchId: BRANCH_ID,
            axis: axis.value,
            ids: panelIds.value,
            panels: sashPanels.value,
            baselinePx,
            sashIndex,
            extent: extentOf(),
        });
        localSnapshot = [...baselinePx];
        lastState = null;
        const label = sashLabel(sashIndex);
        emit("gesture-start", {
            source: input.source,
            sash: label,
            active: [],
            compensated: [],
            sizesPx: [...baselinePx],
            collapsed: {},
        });
        return {
            session,
            onPreview: (state) => {
                if (state === null) {
                    if (localSnapshot !== null) {
                        localSizes.value = [...localSnapshot];
                        // 预览回到了起点（拖出去又拖回来）：呈现变了，也发一次，宿主跟着预览画的东西（例如按收起状态换内容）才回得来。
                        // 从没离开过起点时不发。
                        if (lastState !== null) emit("gesture-update", {source: input.source, sash: label, active: [], compensated: [], sizesPx: [...localSnapshot], collapsed: {}});
                    }
                    lastState = null;
                    return;
                }
                lastState = state;
                localSizes.value = [...state.sizesPx];
                emit("gesture-update", state);
            },
            onCommit: () => {
                markGestureEnded();
                if (lastState !== null) {
                    emit("gesture-end", lastState);
                }
                localSnapshot = null;
                lastState = null;
                return {ok: true};
            },
            onCancel: (info) => {
                markGestureEnded();
                emit("gesture-cancel", {source: input.source, sash: label, reason: info.reason});
                localSnapshot = null;
                lastState = null;
            },
        } satisfies SashGestureBinding<SplitterGestureState, SplitterGestureChange>;
    },
};

const scope = useSashGesture<SplitterGestureState, SplitterGestureChange>({
    host: () => localHost,
    root: rootEl,
    disabled: () => props.disabled,
});
provide(SASH_GESTURE_SCOPE_KEY, scope);
const snapHost = useSashSnap(rootEl);

function extentOf(): GridExtent {
    const main = measuredMain.value || renderedSizes.value.reduce((sum, value) => sum + value, 0) + sashTotal.value;
    return axis.value === "width" ? {width: main, height: 0} : {width: 0, height: main};
}

/** 容器可用长度：`ariaMax` 的上限；没量到时退回当前呈现合计加接缝。 */
const availableMain = computed(() => measuredMain.value || renderedSizes.value.reduce((sum, value) => sum + value, 0) + sashTotal.value);

/** 受控：宿主发布的 px 就是唯一事实；独立：本组件的分配结果。 */
const renderedSizes = computed<number[]>(() => {
    const count = props.panels.length;
    const published = props.sizesPx;
    if (published !== undefined && published.length === count) {
        return published.map((size) => Math.max(0, Number.isFinite(size) ? size : 0));
    }
    if (localSizes.value.length === count) {
        return localSizes.value;
    }
    return allocateLocal();
});

function allocateLocal(): number[] {
    if (props.panels.length === 0) {
        return [];
    }
    const declared = props.panels.reduce((sum, panel) => sum + Math.max(0, panel.defaultSizePx ?? 0), 0);
    const available = Math.max(0, (measuredMain.value || declared) - sashTotal.value);
    return allocateSashPanels(sashPanelsOfConfig(props.panels), available);
}

/**
 * 停放（同网格的叶，docs/specs/ui/nested-grid.md 输出 116）：面板收到零之后内容不卸载，保持最后一个非零尺寸、不可交互，
 * 收起的过渡走完再隐藏。重新有尺寸时内容不用从零重排，收着的侧栏也不在 Tab 顺序与读屏树里，
 * 里面嵌套的 Splitter 量到的容器不变、不重新分配。
 *
 * 算停放的零：曾经有过尺寸，或者宿主声明了收起。挂载时还没量到容器、按声明分到零的面板不算，否则 `onMounted` 里的
 * `focus()` 会因为 `inert` 静默失败。拖动的预览不停放，往零拖过阈值又拖回来内容不闪；落账时（`scope.active` 清空）才停。
 * 从零往外拉时预览里就解除，内容跟着出来。
 */
const ZERO_PX = 0.01;
type PanelContentLock = {sizePx: number; anchorEnd: boolean};
/** 面板最后一个非零的主轴尺寸，按面板 id 记；面板不在了就删。 */
const lastNonZero = new Map<string, number>();
const parked = shallowRef<ReadonlySet<string>>(new Set());
/** 停放着的面板内容的主轴尺寸（即最后一个非零尺寸）；没有过尺寸的不在里面，内容跟着外框是零。 */
const parkedContentSize = shallowRef<ReadonlyMap<string, number>>(new Map());
/** 过渡里穿过零的面板（按序号，同 `collapseMotion`）：内容的尺寸与贴哪条边。过渡结束清空。 */
const motionContent = shallowRef<ReadonlyMap<number, PanelContentLock>>(new Map());

function updateParking(): void {
    const sizes = renderedSizes.value;
    const ids = panelIds.value;
    const alive = new Set(ids);
    for (const id of lastNonZero.keys()) {
        if (!alive.has(id)) lastNonZero.delete(id);
    }
    const zero = new Set<string>();
    const contentSizes = new Map<string, number>();
    sizes.forEach((size, index) => {
        const id = ids[index]!;
        if (size > ZERO_PX) {
            lastNonZero.set(id, size);
            return;
        }
        const last = lastNonZero.get(id);
        if (last !== undefined) contentSizes.set(id, last);
        if (last !== undefined || props.panels[index]?.collapse?.collapsed === true) zero.add(id);
    });
    parkedContentSize.value = contentSizes;
    if (!scope.dragging && scope.active.size === 0) {
        parked.value = zero;
        return;
    }
    const still = [...parked.value].filter((id) => zero.has(id));
    if (still.length !== parked.value.size) parked.value = new Set(still);
}

/**
 * 收起与展开的过渡（只在程序翻 `collapse.collapsed` 时发生，同 Spec ui/nested-grid 输出 35、36）。
 *
 * 一次收起让出的空间由别的面板吸收，所以只让翻了标记的面板过渡会让邻居第一帧就到终点：收起时被挤出根容器、展开时露空白。
 * 因此这一轮呈现尺寸变了的面板都带 `data-animating`，走同一时长与曲线，每一帧各面板之和都等于容器。
 *
 * 先后：宿主翻标记（`collapseSignature` 变）在前，新尺寸在后。受控模式宿主同一轮发布 `sizesPx`；独立模式由下面的重新分配 watch
 * 在同一轮刷新里算出新尺寸。所以翻标记只“上膛”（`motionArmed`），谁先发现尺寸变了谁落标记，上膛到本轮刷新结束为止；
 * 过了这一轮才变的尺寸（容器尺寸变化、宿主单独改 `sizesPx`）不过渡。手势里、手势刚结束的同一轮里宿主据 `gesture-*` 翻标记也不过渡。
 * 每块面板自己的尺寸过渡结束（`transitionend`）就出列，都出列了摘标记：留着的话之后的容器尺寸变化也会过渡。
 * 不按时长掐表：主线程忙时过渡晚几十毫秒才起步（浏览器在样式算出来的那一帧才开始计时），到点摘标记时还没走完，最后一截直接跳到终点。
 * 过渡根本没跑起来（面板被隐藏、刚挂上）时等不到事件，兜底计时到了也摘。减少动效时时长为 0，不落标记。
 */
const collapseMotion = ref<ReadonlySet<number>>(new Set());
/** 落了标记、还没等到自己尺寸过渡结束的面板。 */
let motionPending = new Set<number>();
let motionFallbackTimer: ReturnType<typeof setTimeout> | null = null;
/** 兜底计时等到下一帧才开始算：在那之前排着的长任务不占过渡的时长。 */
let motionFallbackFrame: number | null = null;
/** 面板的尺寸写在 `flex` 与 `width`/`height` 上，这几项的过渡结束才算尺寸到位。 */
const MOTION_SIZE_PROPERTIES: ReadonlySet<string> = new Set(["flex-basis", "width", "height"]);
let motionArmed = false;
let gestureJustEnded = false;
/** 上一次看到的呈现尺寸：翻标记那一轮拿它对比，找出尺寸会变的面板。 */
let lastRenderedSizes: readonly number[] = [];

function renderedCollapsed(index: number): boolean {
    const panel = props.panels[index];
    return panel?.collapse?.collapsed === true;
}

function collapseSignature(): string {
    return props.panels.map((panel) => panel.collapse?.collapsed === true ? "1" : "0").join("");
}

/** 手势提交或取消：宿主多半在 `gesture-end` 里同步翻收起标记，那一轮刷新结束前都算手势的落账，不过渡。 */
function markGestureEnded(): void {
    gestureJustEnded = true;
    void nextTick(() => {
        gestureJustEnded = false;
    });
}

/** `announce` 为假只在卸载时：宿主多半也在卸载，不再通知。 */
function clearCollapseMotion(announce = true): void {
    if (motionFallbackFrame !== null) {
        cancelAnimationFrame(motionFallbackFrame);
        motionFallbackFrame = null;
    }
    if (motionFallbackTimer !== null) {
        clearTimeout(motionFallbackTimer);
        motionFallbackTimer = null;
    }
    motionPending = new Set();
    const ended = collapseMotion.value;
    if (ended.size === 0) {
        return;
    }
    collapseMotion.value = new Set();
    motionContent.value = new Map();
    if (announce) {
        emit("motion-end", motionPanelIds(ended));
    }
}

function motionPanelIds(indexes: ReadonlySet<number>): string[] {
    return [...indexes].sort((a, b) => a - b).map((index) => panelIds.value[index] ?? `panel-${index}`);
}

/**
 * 面板自己的尺寸过渡结束：出列，都出列了摘标记。面板里的内容（嵌套的 Splitter、宿主自己的过渡）冒上来的不算。
 * 不听 `transitioncancel`：过渡中又翻一次收起时，旧过渡被新目标替换、晚一帧才发取消，那时这块已经为新过渡重新入列。
 */
function onPanelTransitionEnd(event: TransitionEvent, index: number): void {
    if (event.target !== event.currentTarget || !MOTION_SIZE_PROPERTIES.has(event.propertyName)) {
        return;
    }
    if (motionPending.delete(index) && motionPending.size === 0) {
        clearCollapseMotion();
    }
}

/** 上膛着的话，对比上一次的呈现尺寸，把变了的面板落成标记；还没变（独立模式的新尺寸在后面）就继续等。 */
function settleCollapseMotion(): void {
    if (!motionArmed) {
        return;
    }
    const current = renderedSizes.value;
    if (current.length !== lastRenderedSizes.length) {
        return;
    }
    const moving = current.flatMap((size, index) => Math.abs(size - lastRenderedSizes[index]!) > 0.01 ? [index] : []);
    if (moving.length === 0) {
        return;
    }
    motionArmed = false;
    const root = rootEl.value;
    // 没有挂上的根量不到时长；时长为 0（减少动效）时直接到位。
    const duration = root === null ? 0 : layoutDurationMs(root, "--nb-layout-motion-move");
    if (duration <= 0) {
        // 不过渡也是一次收起或展开落定：等 `motion-end` 再重量的宿主照样要这次通知，新尺寸渲染之后发；没有开始，不发 `motion-start`。
        if (root !== null) {
            const ids = motionPanelIds(new Set(moving));
            void nextTick(() => emit("motion-end", ids));
        }
        return;
    }
    // 上一次的过渡还没跑完时并上它的面板：摘掉标记会让它们当场跳到终点。并进去的不再发 `motion-start`。
    const starting = collapseMotion.value.size === 0;
    collapseMotion.value = new Set([...collapseMotion.value, ...moving]);
    motionContent.value = new Map([...motionContent.value, ...zeroCrossingContent(moving, current)]);
    motionPending = new Set([...motionPending, ...moving]);
    if (motionFallbackTimer !== null) {
        clearTimeout(motionFallbackTimer);
        motionFallbackTimer = null;
    }
    if (motionFallbackFrame !== null) {
        cancelAnimationFrame(motionFallbackFrame);
    }
    // 浏览器在下一帧算样式时才开始过渡；点完后主线程忙上几百毫秒时，从改动那一刻掐表会在过渡走完前到点。
    // 从下一帧算起再多留一倍时长加 200 毫秒（过渡走完后要再等一帧才发事件），正常的过渡总是先等到事件。
    motionFallbackFrame = requestAnimationFrame(() => {
        motionFallbackFrame = null;
        motionFallbackTimer = setTimeout(clearCollapseMotion, duration * 2 + 200);
    });
    if (starting) {
        emit("motion-start", motionPanelIds(collapseMotion.value));
    }
}

/**
 * 过渡里尺寸收到零或从零长出来的面板，内容不跟着外框逐帧变：收到零的保持最后一个非零尺寸，从零长出来的直接取终点尺寸，
 * 外框裁着它。内容贴着在动的那条边（起点没动就是终点那条边在动），整块滑进滑出，不是被一点点切掉。
 * 两头都不是零的面板（吸收空间的邻居）照常跟着外框排，宿主要省掉逐帧重算时据 `motion-start`、`motion-end` 自己停。
 */
function zeroCrossingContent(moving: readonly number[], current: readonly number[]): Array<[number, PanelContentLock]> {
    const startOf = (sizes: readonly number[], index: number): number => sizes.slice(0, index).reduce((sum, size) => sum + size, 0);
    return moving.flatMap((index): Array<[number, PanelContentLock]> => {
        const before = lastRenderedSizes[index] ?? 0;
        const after = current[index] ?? 0;
        const sizePx = after <= ZERO_PX ? lastNonZero.get(panelIds.value[index]!) ?? before : before <= ZERO_PX ? after : null;
        if (sizePx === null) {
            return [];
        }
        const anchorEnd = Math.abs(startOf(lastRenderedSizes, index) - startOf(current, index)) <= ZERO_PX;
        return [[index, {sizePx, anchorEnd}]];
    });
}

watch(collapseSignature, () => {
    if (scope.dragging || scope.active.size > 0 || gestureJustEnded) {
        return;
    }
    motionArmed = true;
    void nextTick(() => {
        motionArmed = false;
    });
    settleCollapseMotion();
});

watch(() => renderedSizes.value.join(","), () => {
    settleCollapseMotion();
    lastRenderedSizes = renderedSizes.value;
    updateParking();
}, {immediate: true});

watch(() => scope.active.size, (count) => {
    if (count > 0) {
        clearCollapseMotion();
    } else {
        // 手势落账：预览里收到零的面板这时才停放。
        updateParking();
    }
});

onBeforeUnmount(() => clearCollapseMotion(false));

const isControlled = computed(() => props.sizesPx !== undefined && props.sizesPx.length === props.panels.length);

/**
 * 约束语义（面板身份、上下界、分配策略、收起策略）变化会让进行中的手势基线作废；
 * **呈现 px 与收起状态不在其中**：手势预览每帧都会重发它们，把它们当外部变化会让拖动自己取消自己。
 * 同值重建得到同一个键，因此不取消——这正是「等值重建保留手势、真实约束变化取消」的判据。
 */
const panelConstraintsKey = computed(() => JSON.stringify(props.panels.map((panel, index) => [
    panel.id ?? `panel-${index}`,
    // 受控模式的 min/max 来自宿主发布的有效约束（随容器尺寸变化），把它当外部变化会让拖动自己取消自己；
    // 真正的约束变化由宿主递增 `revision` 让会话失效。独立模式没有宿主，这里必须看住声明的约束。
    isControlled.value ? null : panel.minSizePx ?? null,
    isControlled.value ? null : panel.maxSizePx ?? null,
    panel.sizing ?? null,
    panel.collapse?.collapsedSize ?? null,
    panel.collapse?.restoreSize ?? null,
    panel.collapse?.collapseThreshold ?? null,
    panel.collapse?.expandThreshold ?? null,
    panel.collapse?.locked === true,
])));

watch(() => [props.direction, panelIdsKey.value, panelConstraintsKey.value, isControlled.value ? null : sashSizesKey.value].join("|"), () => {
    scope.invalidate();
});

watch([measuredMain, sashSizesKey, panelIdsKey, () => props.panels], () => {
    if (isControlled.value) {
        return;
    }
    if (scope.dragging) {
        return;
    }
    const next = allocateLocal();
    if (next.length === localSizes.value.length && next.every((size, index) => size === localSizes.value[index])) {
        return;
    }
    localSizes.value = next;
    emit("layout", [...next]);
}, {deep: false});

/**
 * 这块面板此刻能不能因拖动而变尺寸：收着的只有没锁才能被拖开；展开着的有可动的区间，或能被拖收起（没锁）。
 * 收起而且锁住的（例如只剩标题行的分区）两样都不是。
 */
function panelCanChange(panel: SplitterPanelConfig): boolean {
    const collapse = panel.collapse;
    if (collapse?.collapsed === true) {
        return collapse.locked !== true;
    }
    const {low, high} = panelBounds(panel);
    return high > low || (collapse !== undefined && collapse.locked !== true);
}

/**
 * 每条分隔线是否已无从调整：它前面的面板（连同更远的兄弟，位移会传给它们）或后面的面板里没有一块能变，边界就挪不动。
 * 这样的线不接手势、不亮悬停线与光标，同 `disabled`；这是由面板配置推出的，不是宿主的停用声明。
 */
const sashInert = computed<boolean[]>(() => {
    const changeable = props.panels.map(panelCanChange);
    return Array.from({length: Math.max(0, props.panels.length - 1)}, (_, index) => (
        !changeable.slice(0, index + 1).some(Boolean) || !changeable.slice(index + 1).some(Boolean)
    ));
});

/** 主轴 px 的面板/分隔线样式；交叉轴由 flex 拉伸占满，不写尺寸。 */
function panelStyle(index: number): Record<string, string> {
    const size = `${renderedSizes.value[index] ?? 0}px`;
    return axis.value === "width"
        ? {width: size, flex: `0 0 ${size}`}
        : {height: size, flex: `0 0 ${size}`};
}

/**
 * 内容层缺省铺满面板（绝对定位 `inset: 0`）。主轴尺寸锁住时（过渡里穿过零、停放着）写死那一维，另一头放开，贴着起点或终点那条边。
 * 停放着而且过渡已经走完的隐藏：收起过渡里内容还要画着滑出去。
 */
function contentStyle(index: number): Record<string, string> {
    const id = panelIds.value[index]!;
    const lock = motionContent.value.get(index);
    const sizePx = lock?.sizePx ?? (renderedSizes.value[index]! <= ZERO_PX ? parkedContentSize.value.get(id) : undefined);
    const style: Record<string, string> = {};
    if (sizePx !== undefined) {
        const anchorEnd = lock?.anchorEnd === true;
        if (axis.value === "width") {
            style.width = `${sizePx}px`;
            style[anchorEnd ? "left" : "right"] = "auto";
        } else {
            style.height = `${sizePx}px`;
            style[anchorEnd ? "top" : "bottom"] = "auto";
        }
    }
    if (parked.value.has(id) && !collapseMotion.value.has(index)) {
        style.visibility = "hidden";
    }
    return style;
}

function sashStyle(index: number): Record<string, string> {
    const size = `${sashSizes.value[index] ?? DEFAULT_SASH_SIZE}px`;
    return axis.value === "width"
        ? {width: size, minWidth: size, flex: `0 0 ${size}`}
        : {height: size, minHeight: size, flex: `0 0 ${size}`};
}

/** 主动操作的 sash 稳定 id，形如 `outline~editor`；开始/更新/结束/取消共用它。 */
function sashLabel(index: number): string {
    const before = panelIds.value[index] ?? `panel-${index}`;
    const after = panelIds.value[index + 1] ?? `panel-${index + 1}`;
    return `${before}~${after}`;
}

watch(rootEl, (element) => {
    if (element === null) {
        return;
    }
    localSizes.value = isControlled.value ? [] : allocateLocal();
    snapHost.schedule();
}, {immediate: true});

/**
 * 装饰带的可用范围是前后相邻面板的当前呈现，厚度与方向也来自布局：任一变化都要重排几何，
 * 否则收起/展开后线会停在旧范围里，或被旧范围的负起点裁细。与拖动预览同频，只写装饰元素。
 */
watch([renderedSizes, sashSizes, () => props.direction], () => snapHost.schedule());

watch(() => props.disabled, (disabled) => {
    if (disabled) {
        scope.invalidate();
    }
});
</script>

<template>
    <div
        ref="rootEl"
        class="nb-splitter"
        :class="props.direction === 'vertical' ? 'nb-splitter--vertical' : 'nb-splitter--horizontal'"
        :data-splitter="BRANCH_ID"
        :data-splitter-axis="axis"
    >
        <template v-if="props.panels.length > 0">
            <template v-for="(panel, index) in props.panels" :key="panel.id || index">
                <div
                    :id="domPanelIds[index]"
                    class="nb-grid-panel"
                    :data-animating="scope.active.size === 0 && collapseMotion.has(index) ? 'true' : undefined"
                    :data-panel-id="panelIds[index]"
                    :data-overflow="panel.overflow === 'visible' ? 'visible' : undefined"
                    :data-state="renderedCollapsed(index) ? 'collapsed' : 'expanded'"
                    :style="panelStyle(index)"
                    @transitionend="onPanelTransitionEnd($event, index)"
                >
                    <div
                        class="nb-splitter-content"
                        :data-parked="parked.has(panelIds[index]!) ? 'true' : undefined"
                        :inert="parked.has(panelIds[index]!) || undefined"
                        :style="contentStyle(index)"
                    >
                        <slot :name="`panel-${panel.id || index}`" :panel="panel" :index="index" />
                    </div>
                </div>

                <SashHandle
                    v-if="index < props.panels.length - 1"
                    :branch-id="BRANCH_ID"
                    :index="index"
                    :axis="axis"
                    :size="sashSizes[index] ?? DEFAULT_SASH_SIZE"
                    :before-px="renderedSizes[index] ?? 0"
                    :after-px="renderedSizes[index + 1] ?? 0"
                    :disabled="props.disabled || sashInert[index] === true"
                    :ends="{start: null, end: null}"
                    :ariaLabel="text(axis === 'width' ? 'splitter.resizeWidth' : 'splitter.resizeHeight', {before: panelLabels[index] ?? '', after: panelLabels[index + 1] ?? ''})"
                    :ariaControls="domPanelIds[index]"
                    :ariaMin="Math.round(panelBounds(props.panels[index]).low)"
                    :ariaMax="ariaMax(props.panels[index], availableMain)"
                    :ariaNow="Math.round(renderedSizes[index] ?? 0)"
                    :ariaValueText="renderedCollapsed(index) ? text('splitter.collapsed') : text('splitter.pixels', {size: Math.round(renderedSizes[index] ?? 0)})"
                    :style="sashStyle(index)"
                />
            </template>
        </template>
        <template v-else>
            <slot />
        </template>
    </div>
</template>

<style scoped>
.nb-splitter {
    display: flex;
    width: 100%;
    height: 100%;
    overflow: hidden;
}

.nb-splitter--horizontal {
    flex-direction: row;
}

.nb-splitter--vertical {
    flex-direction: column;
}

.nb-grid-panel {
    position: relative;
    min-width: 0;
    min-height: 0;
    overflow: hidden;
    isolation: isolate;
}

/*
 * 缺省自成层叠上下文：内容里的层级（吸顶栏之类）出不了面板，压不到分隔线（层级 1）。内容要盖住相邻面板的不能隔离，
 * 包括就地渲染的 `position: fixed` 浮层：它不受 `overflow` 裁切，隔离之后却会被后面的面板与分隔线压住。
 */
.nb-grid-panel[data-overflow="visible"] {
    overflow: visible;
    isolation: auto;
}

/* 内容层：缺省铺满面板；停放与过渡里穿过零时由行内样式写死主轴尺寸。 */
.nb-splitter-content {
    position: absolute;
    inset: 0;
}

/* 收起/展开是控件形变，走 --nb-layout-motion-move；拖动中关闭，避免跟手延迟。 */
.nb-grid-panel[data-animating] {
    transition:
        flex-basis var(--nb-layout-motion-move, 280ms) var(--nb-layout-ease-layout, cubic-bezier(0.23, 1, 0.32, 1)),
        width var(--nb-layout-motion-move, 280ms) var(--nb-layout-ease-layout, cubic-bezier(0.23, 1, 0.32, 1)),
        height var(--nb-layout-motion-move, 280ms) var(--nb-layout-ease-layout, cubic-bezier(0.23, 1, 0.32, 1));
}
</style>
