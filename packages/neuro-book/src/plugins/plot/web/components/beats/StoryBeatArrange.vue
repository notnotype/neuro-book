<script setup lang="ts">
/**
 * 章节编排视图（w00039 t54 第十一段）：以旧版定稿章节编排的整列面板、横向多视角矩阵、纵向视角线、
 * 按标签穿线、编辑视角窗口与实时让位手感为主，底层接入新模型（拍、讲述、一场戏、`story-beat-telling.ts`、
 * `story-beat-store.ts`），吸收第十段的讲述卡与键盘流。
 *
 * - **界面骨架**：顶栏三组（在看什么、怎么看、动作；不足 1080px 宽时中组收进“视图”浮层）；画布边贴两档章号条
 *   （`StoryBeatArrangeRuler`，横排贴底边、纵排贴右边、窄画布收成 12px 细轨，向因果网全书轨看齐）；横向支持单轴
 *   304px 整列面板与多视角矩阵（`StoryBeatArrangeHLanes`，虚拟化只挂视野内的章与道）；纵向为居中单流并可开关
 *   视角线窄槽（`StoryBeatArrangeRailGutter`）；画布上按需叠加按标签穿线层（`StoryBeatArrangeThreadOverlay`）；
 *   底部浮出因果浮条（`StoryBeatArrangeDock`）；右侧 `Splitter` 分区侧栏（`StoryBeatArrangeSide`：“还没讲的拍”+“视角”）；
 *   右/底停靠槽 `.sba-edit-dock` 停靠编辑一拍窗口；编辑视角窗口（`StoryBeatArrangePovEdit`）浮在页面上，两个同时只开一个。
 * - **三级选中**：采用定稿方案 A（与因果网同款同心实框），行、整卡、整章三级自成体系且安静不扰别处；
 *   键盘焦点外圈淡光仅在键盘操作时显现，点击空白可取消选中。
 * - **拖动与实时让位**：基于 nb-layout `useDragSession`，行、卡头（含多视角收起卡）、侧栏未讲拍、卡底展开未讲拍
 *   走同一条管线；多视角拖到别的视角道即切换视角；指针不动按放 `Alt`/`Ctrl` 即时切换挪与再讲。
 * - **双标签联动与往返跳转**：与因果网共用 `BeatStore` 状态、撤销栈与选中；在章节编排撤销因果网步骤时状态行标明来源；
 *   因果浮条、“另讲于”、跨章续讲细条、穿线视窗外跳转与侧栏视角跳转均记入返回栈，顶栏浮出返回键原路退回。
 */
import {computed, h, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, watch} from "vue";
import type {FunctionalComponent} from "vue";

import {MAIN_LINE} from "@notnotype/nb-canon/schema";
import {GREGORIAN} from "@notnotype/nb-time";
import type {DragEnd} from "@notnotype/nb-layout";
import {layoutMotionMs, Splitter, useDragSession, type DragQuery, type DragSessionOptions, type DragState, type SplitterPanelConfig} from "@notnotype/nb-layout/vue";
import {
    Button,
    ChoiceGroup,
    ContextMenu,
    DropdownMenu,
    IconButton,
    Input,
    Popover,
    QuickPick,
    ViewSwitch,
    type ChoiceGroupOption,
    type ContextMenuItem,
    type DropdownMenuItemData,
    type QuickPickItem,
    type SuggestionMenuGroup,
    type ViewSwitchOption,
} from "@notnotype/nb-ui/components";
import {NB_Z_INDEX} from "@notnotype/nb-ui/theme";

import {
    composeCreatePerspective,
    composeDeletePerspective,
    composeMergePerspective,
    composeReorderPerspectives,
    composeUpdatePerspective,
} from "../../../core/beats/catalog";
import {chapterTellingsView} from "../../../core/beats/read";
import {
    composeMoveTellings,
    composeRetellMany,
    composeSetTellingsPerspective,
    composeTellInChapter,
    composeToggleSceneBreak,
    composeUntellMany,
} from "../../../core/beats/tellings";
import type {PerspectiveLink} from "../../../core/beats/types";
import {ENTRY_TYPES} from "../../../shared/declarations";
import type {ArrangeAxis, AxisChapter} from "../../beats/arrange-axis";
import type {ArrangeIslandController} from "../../beats/arrange-island";
import {arrangeDirectionFor, arrangeSideFits, NARROW_WIDTH, SIDE_WIDTH} from "../../beats/arrange-defaults";
import {useRealBeatEditHost} from "../../beats/beat-edit-host";
import {ORIGIN_LABEL, type PlotBeatsSharedStore, type UndoStep} from "../../beats/shared-store";
import {
    allocateBeatLanes,
    buildArrangeDecor,
    buildCausalDock,
    buildFastPreviewArrange,
    computeCardLifecycles,
    computeContinuations,
    computePovSummaries,
    computeSceneUntold,
    computeTagSummaries,
    computeTagThread,
    firstTagHueOf,
    tagNamesOf,
    packBeatRailTracks,
    UNSET_POV_ID,
    type CausalDockItem,
    type CrossChapterLink,
    type PovSummary,
    type TagSummary,
} from "../../beats/story-beat-arrange-model";
import {buildFindIndex, EMPTY_QUERY, matchFind} from "../../beats/story-beat-find";
import {
    buildBeatIndex,
    buildWorldView,
    computeBeatChecks,
    PERSPECTIVE_SWATCHES,
    solveBeatTimes,
    tellingsOf,
    type Beat,
    type BeatChapter,
    type BeatIndex,
    type BeatMutation,
    type BeatState,
    type BeatTimes,
    type BeatVolume,
    type Telling,
} from "../../beats/story-beat-model";
import {
    addTellings,
    buildArrange,
    moveTellings,
    removeTellings,
    retellTellings,
    type ArrangeData,
    type PerspectiveInput,
    type PerspectivePatch,
    type TellAt,
    type TellCard,
} from "../../beats/story-beat-telling";
import StoryBeatArrangeCard from "./StoryBeatArrangeCard.vue";
import StoryBeatArrangeDock from "./StoryBeatArrangeDock.vue";
import StoryBeatArrangeHLanes from "./StoryBeatArrangeHLanes.vue";
import StoryBeatArrangePovEdit from "./StoryBeatArrangePovEdit.vue";
import StoryBeatArrangeRailGutter from "./StoryBeatArrangeRailGutter.vue";
import StoryBeatArrangeRuler from "./StoryBeatArrangeRuler.vue";
import StoryBeatArrangeSide, {type PoolFilter, type PoolRowInfo} from "./StoryBeatArrangeSide.vue";
import StoryBeatArrangeThreadOverlay from "./StoryBeatArrangeThreadOverlay.vue";
import StoryBeatNetEdit, {type EditPickAt} from "./StoryBeatNetEdit.vue";
import StoryBeatNetFind, {type FindPick} from "./StoryBeatNetFind.vue";
import {bt} from "../../beats/beat-text";
import {usePlotText} from "../../text";

export type ArrangeDir = "horizontal" | "vertical";
type DirChoice = "auto" | ArrangeDir;
export type ArrangeLayout = "single" | "lanes";

const props = withDefaults(
    defineProps<{
        store: PlotBeatsSharedStore;
        initialDirection?: DirChoice;
        initialLayout?: ArrangeLayout;
        initialLanesExpanded?: boolean;
        initialShowPovLine?: boolean;
        initialThreadTag?: string | null;
        initialSelected?: string | null;
        /** 侧栏开着还是收着；null 是作者还没动过，按可用宽度定（`arrangeSideFits`）。 */
        initialSideOpen?: boolean | null;
        initialChapter?: string | null;
        initialLegend?: boolean;
        readonly?: boolean;
        readonlyReason?: string | null;
        /** 节奏带开着没有；画什么由 `#rhythm` 插槽给，没给插槽时没有这一条，也没有开关。 */
        rhythmOpen?: boolean;
        /** `#strands` 贴章列的哪一边：编排景贴底边；IDE 里编辑区下面已有工作台的底部面板，贴上边，底部不叠两条。 */
        strandsEdge?: "top" | "bottom";
        /** 各章正文字数，写在横排的列头；没读到时为 null，列头不写。 */
        words?: ((chapter: string) => number | null) | null;
        /** 写到哪一章（章 id），横排的列头用朱砂标出。 */
        nowChapter?: string | null;
        /** 编排景的右岛（`beats/arrange-island.ts`）：`hosted` 时侧栏的内容放进右岛，自己不留侧栏。 */
        island?: ArrangeIslandController | null;
    }>(),
    {
        initialDirection: "auto",
        initialLayout: "single",
        initialLanesExpanded: false,
        initialShowPovLine: false,
        initialThreadTag: null,
        initialSelected: null,
        initialSideOpen: null,
        initialChapter: null,
        initialLegend: false,
        readonly: false,
        readonlyReason: null,
        rhythmOpen: false,
        strandsEdge: "bottom",
        words: null,
        nowChapter: null,
        island: null,
    },
);

const text = usePlotText();

const emit = defineEmits<{
    (event: "update:direction", dir: DirChoice): void;
    (event: "update:layout", layout: ArrangeLayout): void;
    /** 侧栏被打开或收起（不含挂载时按宽度定的那一次），宿主存下来，下次挂载经 `initialSideOpen` 交回。 */
    (event: "update:side-open", open: boolean): void;
    (event: "update:rhythm-open", open: boolean): void;
}>();

const slots = defineSlots<{
    /** 章号条与章列之间的一条（节奏带），只在横排有章时画。 */
    rhythm?(scope: {readonly axis: ArrangeAxis; readonly beats: (chapter: string) => number}): unknown;
    /** 跨章伏笔；贴章列的上边还是底边由 `strandsEdge` 定。 */
    strands?(scope: {readonly axis: ArrangeAxis}): unknown;
}>();

const uid = Math.random().toString(36).slice(2, 8);
const EDIT = {w: 432, gap: 12} as const;
/** 与因果网全书轨 `StoryBeatNetRail` 对齐的章号条尺寸：常规 46px，窄画布收成 12px 细轨。 */
const RULER = {size: 46, thin: 12} as const;
const COL_W = 304;
const COL_GAP = 14;
const VOL_GAP = 12;
const EMPTY_VOL_W = 228;
const ADD_TAIL_W = 136;
const BOARD_PAD_X = 16;

// ---------------------------------------------------------------------------
// 真实世界数据投影与时间缓存
// ---------------------------------------------------------------------------

const store = props.store;
const surfaceId = `arrange-${uid}`;
const EMPTY_BEAT_STATE: BeatState = {
    bookTitle: "",
    worlds: [{id: MAIN_LINE, get name() { return bt("mainLine"); }, parentId: null, forkBeatId: null}],
    volumes: [],
    chapters: [],
    perspectives: [],
    tags: [],
    scenes: [],
    beats: [],
    tellings: [],
    decisions: [],
    time: {calendar: GREGORIAN},
};
const beatState = computed<BeatState>(() => {
    void store.dataRevision.value;
    return store.beatState(MAIN_LINE) ?? EMPTY_BEAT_STATE;
});
const idx = computed(() => buildBeatIndex(beatState.value));
const data = computed(() => buildArrange(idx.value));
const hasChapters = computed(() => data.value.chapters.length > 0);
/** 全书有分卷或不止一条世界线时，所有章列统一保留顶层高度，让相邻列的列头底线齐平（承袭旧版 .sa-h-vol）。 */
const hasAnyTier1 = computed(() => beatState.value.volumes.length > 0 || beatState.value.worlds.length > 1);
const hasPerspectives = computed(() => beatState.value.perspectives.length > 0);

type TimeInputs = readonly [BeatState["beats"], BeatState["scenes"], BeatState["worlds"], BeatState["decisions"], BeatState["time"]];
let timesMemo: {readonly inputs: TimeInputs; readonly map: Map<string, BeatTimes>} | null = null;
function timesOfWorld(I: BeatIndex, worldId: string): BeatTimes {
    const st = I.state;
    const inputs: TimeInputs = [st.beats, st.scenes, st.worlds, st.decisions, st.time];
    if (!timesMemo || timesMemo.inputs.some((v, i) => v !== inputs[i])) timesMemo = {inputs, map: new Map()};
    let t = timesMemo.map.get(worldId);
    if (!t) {
        t = solveBeatTimes(I, buildWorldView(I, worldId));
        timesMemo.map.set(worldId, t);
    }
    return t;
}
function timeOf(I: BeatIndex, b: Beat): string | null {
    if (b.when.length === 0) return null;
    return timesOfWorld(I, b.worldId).byBeat.get(b.id)?.label ?? null;
}

// ---------------------------------------------------------------------------
// 尺寸、方向、侧栏、顶栏折叠
// ---------------------------------------------------------------------------

const rootRef = ref<HTMLElement | null>(null);
const splitRef = ref<InstanceType<typeof Splitter> | null>(null);
const canvasRef = ref<HTMLElement | null>(null);
const scrollRef = ref<HTMLElement | null>(null);
const hLanesRef = ref<InstanceType<typeof StoryBeatArrangeHLanes> | null>(null);
const sideRef = ref<InstanceType<typeof StoryBeatArrangeSide> | null>(null);
/** 侧栏放进右岛时包着它的元素：它不在根里面，拖动与按键另接一份。 */
const islandSideRef = ref<HTMLElement | null>(null);
const sideRoot = (): HTMLElement | null => islandSideRef.value ?? rootRef.value;
/** 侧栏画出来以后再做；右岛刚打开时要等它挂上，不止一次刷新。没等到就换了主意（收起、卸载）时不做。 */
function withSide(run: (side: InstanceType<typeof StoryBeatArrangeSide>) => void) {
    void nextTick(() => {
        if (sideRef.value) return run(sideRef.value);
        const stop = watch(sideRef, (side) => {
            if (!side) return;
            stop();
            void nextTick(() => sideRef.value && run(sideRef.value));
        });
    });
}
const ghostRef = ref<HTMLElement | null>(null);

const rootW = ref(1280);
/** 顶栏以下的整块地方，画布与侧栏都算在内；侧栏开合不改变它。 */
const areaW = ref(1280);
const areaH = ref(800);
const canvasW = ref(1000);
const canvasH = ref(800);
const viewW = ref(1000);
const viewH = ref(720);
const scrollX = ref(0);
const scrollY = ref(0);

const dirChoice = ref<DirChoice>(props.initialDirection);
// 自动方向看整块地方、不看画布：按画布算的话，打开侧栏画布变窄（窄版是变矮），方向会自己跳。
const dir = computed<ArrangeDir>(() => (dirChoice.value === "auto" ? arrangeDirectionFor(areaW.value, areaH.value) : dirChoice.value));
const directionOptions: (ViewSwitchOption & ChoiceGroupOption)[] = [
    {value: "auto", get label() { return bt("auto"); }},
    {value: "horizontal", get label() { return bt("horizontal"); }},
    {value: "vertical", get label() { return bt("vertical"); }},
];

const layout = ref<ArrangeLayout>(props.initialLayout);
const isLanes = computed(() => dir.value === "horizontal" && layout.value === "lanes" && hasPerspectives.value);
watch(dirChoice, (v) => emit("update:direction", v));
watch(layout, (v) => emit("update:layout", v));
const layoutOptions: (ViewSwitchOption & ChoiceGroupOption)[] = [
    {value: "single", get label() { return bt("singleColumn"); }},
    {value: "lanes", get label() { return bt("byPov"); }},
];
const lanesExpandedAll = ref<boolean>(props.initialLanesExpanded);
const expandedLaneCards = ref<ReadonlySet<string>>(new Set());
const collapsedLaneCards = ref<ReadonlySet<string>>(new Set());
function toggleLaneCardExpand(cardKey: string) {
    if (lanesExpandedAll.value) {
        const next = new Set(collapsedLaneCards.value);
        if (next.has(cardKey)) next.delete(cardKey);
        else next.add(cardKey);
        collapsedLaneCards.value = next;
    } else {
        const next = new Set(expandedLaneCards.value);
        if (next.has(cardKey)) next.delete(cardKey);
        else next.add(cardKey);
        expandedLaneCards.value = next;
    }
}
function toggleLanesExpandAll() {
    lanesExpandedAll.value = !lanesExpandedAll.value;
    expandedLaneCards.value = new Set();
    collapsedLaneCards.value = new Set();
}

const showPovLine = ref<boolean>(props.initialShowPovLine);
const threadTagId = ref<string | null>(props.initialThreadTag);
watch(idx, (I) => {
    if (threadTagId.value && !I.tagById.has(threadTagId.value)) threadTagId.value = null;
});

const pinnedPovId = ref<string | null>(null);
const hoveredPovId = ref<string | null>(null);
const activePovFocusId = computed<string | null>(() => hoveredPovId.value ?? pinnedPovId.value);
function togglePinPov(povId: string) {
    pinnedPovId.value = pinnedPovId.value === povId ? null : povId;
}

const narrow = computed(() => rootW.value < NARROW_WIDTH);
const ultraNarrow = computed(() => rootW.value > 0 && rootW.value < 380);
const narrowTopbar = computed(() => rootW.value < 1080);
/** 作者的选择，盖过 `sideFits`；null 是还没动过。 */
const sideChoice = ref<boolean | null>(props.initialSideOpen);
/** 缺省开不开，挂载时量到尺寸定一次：开着编排时窗口或旁边的栏变宽变窄，侧栏不自己开合。 */
const sideFits = ref(true);
/** 侧栏的内容在编排景的右岛里：这时“侧栏开着”就是右岛开着、停在未讲拍。 */
const sideHosted = computed(() => props.island?.hosted.value === true);
const poolHost = computed(() => {
    const host = sideHosted.value ? props.island?.poolHost.value : null;
    return host instanceof HTMLElement ? host : null;
});
const sideOpen = computed<boolean>({
    get: () => (sideHosted.value ? props.island!.visible.value && props.island!.tab.value === "pool" : (sideChoice.value ?? sideFits.value)),
    set: (open) => {
        if (sideHosted.value) {
            if (open) props.island!.show("pool");
            else props.island!.close();
            return;
        }
        if (open === sideOpen.value) return;
        sideChoice.value = open;
        emit("update:side-open", open);
    },
});
const splitMotion = ref(false);
const panels = computed<SplitterPanelConfig[]>(() => [
    {id: "canvas", label: bt("chapters2"), sizing: "weight", minSizePx: narrow.value ? 200 : 320, defaultSizePx: 1000},
    {id: "side", label: bt("arrangeSidePanel"), sizing: "fixed", minSizePx: 236, maxSizePx: 440, defaultSizePx: SIDE_WIDTH, collapse: {collapsed: sideHosted.value || !sideOpen.value, collapsedSize: 0}},
]);
function onSplitEnd(collapsed: Readonly<Record<string, boolean>> | undefined) {
    if (!sideHosted.value && collapsed && "side" in collapsed) sideOpen.value = !collapsed.side;
}

const viewPopoverOpen = ref(false);
const legendOpen = ref(props.initialLegend);
const legendBtnRef = ref<HTMLElement | null>(null);
const viewBtnRef = ref<HTMLElement | null>(null);
const legendAnchor = computed(() => (narrowTopbar.value ? viewBtnRef.value : legendBtnRef.value));

// ---------------------------------------------------------------------------
// 选中（两级：行 / 整卡 / 章头 / 卷 / 侧栏拍）
// ---------------------------------------------------------------------------

type Sel =
    | {readonly kind: "telling"; readonly id: string}
    | {readonly kind: "card"; readonly id: string}
    | {readonly kind: "chapter"; readonly id: string}
    | {readonly kind: "volume"; readonly id: string}
    | {readonly kind: "pool"; readonly id: string}
    | null;

const sel = shallowRef<Sel>(props.initialSelected ? {kind: "telling", id: props.initialSelected} : null);
const lastCanvasSel = shallowRef<Sel>(sel.value);
const dockDismissed = ref(false);
/** 是否由键盘操作驱动焦点：仅键盘走动时显现外圈焦点淡光，鼠标点击绝不出焦点光。 */
const kbdMode = ref(false);

watch(sel, (s, prev) => {
    if (s === null) lastCanvasSel.value = null;
    else if (s.kind !== "pool") lastCanvasSel.value = s;
    const prevKey = prev ? `${prev.kind}:${prev.id}` : "";
    const nextKey = s ? `${s.kind}:${s.id}` : "";
    if (prevKey !== nextKey) dockDismissed.value = false;
});

const selectedBeatId = computed<string | null>(() => {
    const s = sel.value;
    if (!s) return null;
    if (s.kind === "pool") return idx.value.beatById.has(s.id) ? s.id : null;
    // plot.beat-editor 输出 9：选中整张卡或整章时共用选中置空，因果浮条收起
    if (s.kind === "telling") return data.value.tellingById.get(s.id)?.beatId ?? null;
    return null;
});

const selectedChapterId = computed<string | null>(() => {
    const s = sel.value;
    if (s?.kind === "chapter") return s.id;
    if (s?.kind === "telling" || s?.kind === "card") return data.value.tellingById.get(s.id)?.chapterId ?? null;
    const last = lastCanvasSel.value;
    if (last?.kind === "chapter") return last.id;
    if (last?.kind === "telling" || last?.kind === "card") return data.value.tellingById.get(last.id)?.chapterId ?? null;
    return data.value.chapters[viewportRange.value.first]?.id ?? data.value.chapters[0]?.id ?? null;
});

/** 选中的那一拍讲在哪几章（标尺亮出落点）。 */
const selectedBeatChapters = computed<ReadonlySet<string>>(() => {
    const bid = selectedBeatId.value;
    if (!bid) return new Set();
    const out = new Set<string>();
    for (const t of tellingsOf(idx.value, bid)) {
        if (data.value.readIndex.has(t.id)) out.add(t.chapterId);
    }
    return out;
});

watch(
    () => [selectedBeatId.value, sel.value?.kind === "telling" ? sel.value.id : null] as const,
    ([bid, tid]) => {
        if (!bid) {
            if (store.selection.value.beatId !== null) store.clearSelection(surfaceId);
            return;
        }
        if (store.selection.value.beatId !== bid || (tid && store.selection.value.tellingId !== tid)) {
            store.select(bid, surfaceId, tid);
        }
    },
);

// ---------------------------------------------------------------------------
// 拖动预览（增量重算动到的章 + 单层空位 + FLIP 实时让位）
// ---------------------------------------------------------------------------

interface DragSrc {
    readonly kind: "rows" | "pool";
    readonly ids: readonly string[];
    readonly card: boolean;
    readonly texts: readonly string[];
    /** 卡底展开未讲拍起拖时带入该卡视角，落到本章末尾时自然续接。 */
    readonly preferredPov?: string;
    readonly w: number;
    readonly h: number;
}
type DragDrop =
    | {readonly kind: "tell"; readonly chapterId: string; readonly beforeId: string | null; readonly perspectiveId?: string}
    | {readonly kind: "untell"};
type DragMode = "move" | "retell" | "tell" | "untell";

const GHOST_PREFIX = "__drag_ghost__";
const ghostId = (i: number) => `${GHOST_PREFIX}${i}`;
const isGhost = (id: string) => id.startsWith(GHOST_PREFIX);

const altHeld = ref(false);
const dragActive = ref(false);
const ghostSettle = shallowRef<{readonly src: DragSrc} | null>(null);

function dragMode(src: DragSrc, drop: DragDrop | null, alt: boolean): DragMode {
    if (src.kind === "pool") return "tell";
    if (drop?.kind === "untell") return alt ? "retell" : "untell";
    return alt ? "retell" : "move";
}

interface Preview {
    readonly state: BeatState;
    readonly idx: BeatIndex;
    readonly data: ArrangeData;
    readonly holes: ReadonlySet<string>;
    readonly mode: DragMode;
    readonly refusal: string | null;
}

let dragMemo: {readonly key: string; readonly value: {readonly src: DragSrc; readonly drop: DragDrop | null}} | null = null;
const drag = computed(() => {
    const s = dragState.value;
    const next = s ? {src: s.source, drop: s.drop} : null;
    if (!next) {
        dragMemo = null;
        return null;
    }
    const key = `${JSON.stringify(next.src)}|${next.drop ? JSON.stringify(next.drop) : ""}`;
    if (dragMemo?.key === key) return dragMemo.value;
    dragMemo = {key, value: next};
    return next;
});

const preview = computed<Preview | null>(() => {
    const d = drag.value;
    if (!d || !d.drop) return null;
    const mode = dragMode(d.src, d.drop, altHeld.value);
    const s = beatState.value;
    const touched = new Set<string>();
    if (d.src.kind === "rows") {
        for (const id of d.src.ids) {
            const ch = data.value.tellingById.get(id)?.chapterId;
            if (ch) touched.add(ch);
        }
    }
    if (d.drop.kind === "tell") touched.add(d.drop.chapterId);

    let res: BeatMutation | null = null;
    let holes: string[] = [];
    if (mode === "untell") {
        res = removeTellings(s, d.src.ids);
    } else if (mode === "tell" && d.drop.kind === "tell") {
        const pov = d.drop.perspectiveId ?? d.src.preferredPov;
        res = addTellings(s, [{beatId: d.src.ids[0]!, id: ghostId(0), ...(pov !== undefined ? {perspectiveId: pov} : {})}], d.drop);
        holes = [ghostId(0)];
    } else if (mode === "retell" && d.drop.kind === "tell") {
        holes = d.src.ids.map((_, i) => ghostId(i));
        res = retellTellings(s, d.src.ids, d.drop, holes, d.drop.perspectiveId !== undefined ? {perspectiveId: d.drop.perspectiveId} : undefined);
    } else if (mode === "move" && d.drop.kind === "tell") {
        res = moveTellings(s, d.src.ids, d.drop, d.drop.perspectiveId !== undefined ? {perspectiveId: d.drop.perspectiveId} : undefined);
        holes = [...d.src.ids];
    }
    if (!res) return null;
    if (!res.ok) {
        if (res.reason === bt("sameAsBefore") || res.reason === bt("alreadyHere")) {
            return {state: s, idx: idx.value, data: data.value, holes: new Set(d.src.kind === "rows" && mode === "move" ? d.src.ids : []), mode, refusal: null};
        }
        return {state: s, idx: idx.value, data: data.value, holes: new Set(), mode, refusal: res.reason};
    }
    const fast = buildFastPreviewArrange(idx.value, data.value, res.state, touched);
    return {state: res.state, idx: fast.idx, data: fast.data, holes: new Set(holes), mode, refusal: null};
});

const shownIdx = computed(() => preview.value?.idx ?? idx.value);
const shownData = computed(() => preview.value?.data ?? data.value);
const holeIds = computed<ReadonlySet<string>>(() => preview.value?.holes ?? new Set());
const liftedIds = computed<ReadonlySet<string>>(() => {
    const d = drag.value;
    if (!d || d.src.kind !== "rows") return new Set();
    // 正在移动预览时，行本身已经变成落位虚线框；在还没找到落点、或按住 Alt 再讲一次时把原处淡出
    if (!d.drop || altHeld.value) return new Set(d.src.ids);
    return new Set();
});
const dragTargetChapterId = computed<string | null>(() => (drag.value?.drop?.kind === "tell" ? drag.value.drop.chapterId : null));
const dragTargetPovId = computed<string | null>(() => (drag.value?.drop?.kind === "tell" ? (drag.value.drop.perspectiveId ?? null) : null));

// ---------------------------------------------------------------------------
// 派生视图数据：装饰、跨章续讲、每场未讲拍、底部因果浮条、视角概览、泳道、视角线、标签穿线
// ---------------------------------------------------------------------------

const decor = computed(() => buildArrangeDecor(shownIdx.value, shownData.value, timeOf));
const continuations = computed(() => computeContinuations(shownIdx.value, shownData.value));
const sceneUntoldMap = computed(() => computeSceneUntold(shownData.value));
const povSummaries = computed(() => computePovSummaries(idx.value, data.value));
const totalTellings = computed(() => data.value.readIndex.size);

const laneAlloc = computed(() => allocateBeatLanes(shownIdx.value, shownData.value, activeNavChapter.value?.order ?? 1));
const cardLifecycles = computed(() => computeCardLifecycles(laneAlloc.value));
const railPacking = computed(() => packBeatRailTracks(laneAlloc.value.columns, pinnedPovId.value));
const povLineVisible = computed(() => dir.value === "vertical" && showPovLine.value && railPacking.value.tracks.length > 0);

const tagSummaries = computed(() => computeTagSummaries(idx.value, data.value));
const tagSummaryById = computed<ReadonlyMap<string, TagSummary>>(() => new Map(tagSummaries.value.map((t) => [t.id, t])));
const activeThread = computed(() => computeTagThread(shownIdx.value, shownData.value, threadTagId.value));
const activeThreadCardKeys = computed<ReadonlySet<string> | null>(() => (activeThread.value ? new Set(activeThread.value.refs.map((r) => r.cardKey)) : null));
const activeThreadHue = computed<string | null>(() => activeThread.value?.hue ?? null);
const selectedCardKey = computed<string | null>(() => {
    const s = sel.value;
    if (!s || (s.kind !== "telling" && s.kind !== "card")) return null;
    return shownData.value.cardOf.get(s.id)?.key ?? null;
});
const threadMenuItems = computed<DropdownMenuItemData[]>(() => {
    const items: DropdownMenuItemData[] = [];
    if (threadTagId.value) {
        items.push({id: "__clear__", label: bt("turnThreadsOff"), iconClass: "i-lucide-x"});
        items.push({id: "__sep__", label: "", separator: true});
    }
    for (const t of tagSummaries.value) {
        items.push({
            id: t.id,
            label: t.name,
            type: "radio",
            group: "thread",
            checked: threadTagId.value === t.id,
        });
    }
    return items;
});
function onThreadSelect(id: string) {
    if (id === "__clear__") threadTagId.value = null;
    else threadTagId.value = threadTagId.value === id ? null : id;
}
function onThreadJump(payload: {readonly cardKey: string; readonly firstTellingId: string; readonly chapterId: string; readonly fromCardKey: string | null}) {
    pushReturn();
    selectAndReveal({kind: "card", id: payload.firstTellingId}, false, true, true);
}
const threadMeasureKey = computed(() =>
    [
        dir.value,
        isLanes.value ? "lanes" : "single",
        povLineVisible.value ? "rail" : "norail",
        lanesExpandedAll.value ? "all" : "fold",
        expandedLaneCards.value.size,
        collapsedLaneCards.value.size,
        expandedUntoldCards.value.size,
        shownData.value.readIndex.size,
        shownData.value.chapters.length,
        isLanes.value ? Math.floor(Math.max(0, scrollX.value) / 360) : hWindowStep.value,
        visibleHSlots.value.length,
        visibleVChapters.value.start,
        visibleVChapters.value.end,
        drag.value ? previewSig.value : "",
        editInset.value,
        sideOpen.value ? "side" : "noside",
    ].join("|"),
);
function isCardPovDimmed(card: TellCard): boolean {
    const focus = activePovFocusId.value;
    if (!focus) return false;
    return (card.perspectiveId || UNSET_POV_ID) !== focus;
}

const chapterCounts = computed<ReadonlyMap<string, number>>(() => {
    const map = new Map<string, number>();
    for (const c of shownData.value.chapters) {
        let n = 0;
        for (const card of shownData.value.cards.get(c.id) ?? []) n += card.rows.length;
        map.set(c.id, n);
    }
    return map;
});

/** 各章已写的讲述数；一条都没写的章不在里面。 */
const writtenCounts = computed<ReadonlyMap<string, number>>(() => {
    const map = new Map<string, number>();
    for (const [chapter, cards] of shownData.value.cards) {
        let n = 0;
        for (const card of cards) for (const row of card.rows) if (row.telling.written) n += 1;
        if (n > 0) map.set(chapter, n);
    }
    return map;
});
const wordCountFormat = new Intl.NumberFormat();
const wordsText = (chapter: string): string => {
    const count = props.words?.(chapter) ?? null;
    return count === null || count === 0 ? "" : text("arrange.rhythm.words", {count, value: wordCountFormat.format(count)});
};

/** 卡底展开了“本场另有 N 拍没讲”的卡 key 集合（只展开点过的那几张）。 */
const expandedUntoldCards = ref<ReadonlySet<string>>(new Set());
function toggleCardUntold(cardKey: string) {
    const next = new Set(expandedUntoldCards.value);
    if (next.has(cardKey)) next.delete(cardKey);
    else next.add(cardKey);
    expandedUntoldCards.value = next;
}

/** 底部因果浮条：只在选中一拍（讲述行或侧栏拍）且未手动收起时显示；选中章头或整卡时不出。 */
const causalDock = computed(() => {
    if (dockDismissed.value) return null;
    const s = sel.value;
    if (!s || (s.kind !== "telling" && s.kind !== "pool")) return null;
    const bid = selectedBeatId.value;
    if (!bid) return null;
    const activeTellingId = s.kind === "telling" ? s.id : null;
    return buildCausalDock(idx.value, data.value, bid, activeTellingId);
});
const rulerThin = computed(() => narrow.value);
const rulerInset = computed(() => (hasChapters.value ? (rulerThin.value ? RULER.thin : RULER.size) : 0));
/** 横排时章号条在章列上面，紧挨着与它同一条横轴的节奏带与章列；纵排贴右边。 */
const rulerTop = computed(() => (dir.value === "horizontal" ? rulerInset.value : 0));
const rulerRight = computed(() => (dir.value === "vertical" ? rulerInset.value : 0));
const dockCompact = computed(() => canvasW.value - rulerRight.value - (editOpen.value && dockSide.value === "right" ? editInset.value : 0) <= 820);
const measuredDockH = ref(0);
function measureCausalDockHeight() {
    const el = canvasRef.value?.querySelector<HTMLElement>("[data-ba-causal-dock]");
    measuredDockH.value = el ? Math.ceil(el.offsetHeight) : 0;
}
/** 穿线层与出屏跳钮距舞台底部的预留高度：按底部因果浮条实测高度让位，窄屏两行时不压住跳钮。 */
const threadDockReservePx = computed(() => {
    if (!causalDock.value) return 0;
    if (measuredDockH.value > 0) return measuredDockH.value + 14;
    return dockCompact.value ? 112 : 60;
});

// ---------------------------------------------------------------------------
// 横向定宽槽位与虚拟化（长书 200 章只挂视野里约 8 列）
// ---------------------------------------------------------------------------

type HSlot =
    | {readonly kind: "chapter"; readonly key: string; readonly chapter: BeatChapter; readonly volume: BeatVolume | null; readonly isVolFirst: boolean; readonly index: number; readonly x: number; readonly w: number}
    | {readonly kind: "empty-vol"; readonly key: string; readonly volume: BeatVolume; readonly x: number; readonly w: number}
    | {readonly kind: "add-tail"; readonly key: string; readonly volumeId: string | null; readonly x: number; readonly w: number};

const hBoard = computed(() => {
    const D = shownData.value;
    const slots: HSlot[] = [];
    const byChapter = new Map<string, Extract<HSlot, {kind: "chapter"}>>();
    let x = BOARD_PAD_X;
    let chIdx = 0;

    for (let gi = 0; gi < D.groups.length; gi += 1) {
        const g = D.groups[gi]!;
        if (gi > 0) x += VOL_GAP;
        if (g.chapters.length === 0 && g.volume) {
            slots.push({kind: "empty-vol", key: `empty-vol-${g.volume.id}`, volume: g.volume, x, w: EMPTY_VOL_W});
            x += EMPTY_VOL_W + COL_GAP;
            continue;
        }
        g.chapters.forEach((ch, ci) => {
            const slot: Extract<HSlot, {kind: "chapter"}> = {
                kind: "chapter",
                key: ch.id,
                chapter: ch,
                volume: g.volume,
                isVolFirst: ci === 0 && g.volume !== null,
                index: chIdx,
                x,
                w: COL_W,
            };
            slots.push(slot);
            byChapter.set(ch.id, slot);
            x += COL_W + COL_GAP;
            chIdx += 1;
        });
    }

    if (D.chapters.length > 0) {
        const lastVol = D.groups.at(-1)?.volume?.id ?? null;
        slots.push({kind: "add-tail", key: "add-tail", volumeId: lastVol, x, w: ADD_TAIL_W});
        x += ADD_TAIL_W;
    }

    return {slots, byChapter, totalW: Math.max(x + BOARD_PAD_X, 320)};
});

/** 章号条。视野每滚一格都变，由它自己读：写进这个组件的模板，横滚一格就要把整个画布重画一遍。 */
type RulerProps = InstanceType<typeof StoryBeatArrangeRuler>["$props"];
type RulerRest = Omit<RulerProps, "viewportFirst" | "viewportLast" | "viewportStartRatio" | "viewportSpanRatio"> & {readonly onJumpVolume?: (volumeId: string) => void};
const ViewportRuler: FunctionalComponent<RulerRest> = (_, {attrs}) => {
    const {first, last, startRatio, spanRatio} = viewportRange.value;
    return h(StoryBeatArrangeRuler, {...(attrs as unknown as RulerProps), viewportFirst: first, viewportLast: last, viewportStartRatio: startRatio, viewportSpanRatio: spanRatio});
};
ViewportRuler.inheritAttrs = false;

/** 多视角左边吸住的视角名一列的宽，与 `StoryBeatArrangeHLanes` 的行头一致。 */
const LANE_HEAD_W = 216;
/**
 * 各章在横轴上的位置，不含横滚，滚动时不重算。多视角的位置在 `StoryBeatArrangeHLanes` 里算：`chapterBounds` 读的是它的 computed，
 * 一章有了卡、列变宽时这里照样重算；它还没挂上时 `hLanesRef` 是 null，挂上后再算一次。
 */
const axisChapters = computed<readonly AxisChapter[]>(() =>
    dir.value !== "horizontal"
        ? []
        : shownData.value.chapters.flatMap((chapter): AxisChapter[] => {
              const box = isLanes.value ? (hLanesRef.value?.chapterBounds(chapter.id) ?? null) : (hBoard.value.byChapter.get(chapter.id) ?? null);
              return box === null ? [] : [{id: chapter.id, order: chapter.order, title: chapter.title, volumeId: chapter.volumeId, x: box.x, w: box.w}];
          }),
);
/** 画布此刻真正的横滚量。与 `scrollX` 分开：直接跳转时 `scrollX` 先写成要去的位置，浏览器取整、夹住以后可能差一点。 */
const boardX = ref(0);
/** 交给节奏带与跨章伏笔的横轴。对象身份不变、各项现读：谁读了横滚量谁跟着动，这个组件（连同视野里的章列）不因横滚重画。 */
const axis: ArrangeAxis = {
    get chapters() {
        return axisChapters.value;
    },
    get scrollX() {
        return boardX.value;
    },
    get viewW() {
        return viewW.value;
    },
    get coveredLeft() {
        return isLanes.value ? LANE_HEAD_W : 0;
    },
    get horizontal() {
        return dir.value === "horizontal";
    },
};
const hasRhythm = computed(() => slots.rhythm !== undefined && hasChapters.value && dir.value === "horizontal");
const rhythmShown = computed(() => props.rhythmOpen && hasRhythm.value);
/** 节奏带与跨章伏笔的平移层同步监听 `axis.scrollX`（`axis-planes.ts`），在滚动事件里就写好，与章列同一帧。 */
function syncAxis() {
    boardX.value = scrollRef.value?.scrollLeft ?? 0;
}
/** 在节奏带、伏笔弦上横着滚（或按住 Shift 滚），滚的是章列。 */
function onAxisWheel(e: WheelEvent) {
    const delta = e.shiftKey && e.deltaX === 0 ? e.deltaY : e.deltaX;
    if (dir.value !== "horizontal" || !scrollRef.value || delta === 0 || (!e.shiftKey && Math.abs(e.deltaX) <= Math.abs(e.deltaY))) return;
    e.preventDefault();
    scrollRef.value.scrollLeft += delta;
}

const EMPTY_CARDS: readonly TellCard[] = [];
const EMPTY_UNTOLD: readonly Beat[] = [];

/** 横向虚拟化按整列宽分桶：子列级滚动不反复重算挂载清单，减少长书平滚时的 Vue diff 开销。 */
const hWindowStep = computed(() => Math.floor(scrollX.value / (COL_W + COL_GAP)));
const visibleHSlots = computed<readonly HSlot[]>(() => {
    const all = hBoard.value.slots;
    if (all.length <= 24) return all;
    const anchorX = hWindowStep.value * (COL_W + COL_GAP);
    const buf = Math.max(460, viewW.value * 0.45);
    const left = anchorX - buf;
    const right = anchorX + viewW.value + COL_W + buf;
    const keepCh = new Set<string>();
    if (selectedChapterId.value) keepCh.add(selectedChapterId.value);
    if (renaming.value?.kind === "chapter") keepCh.add(renaming.value.id);
    if (dragTargetChapterId.value) keepCh.add(dragTargetChapterId.value);
    if (drag.value?.src.kind === "rows") {
        for (const id of drag.value.src.ids) {
            const c = data.value.tellingById.get(id)?.chapterId;
            if (c) keepCh.add(c);
        }
    }
    const keepVols = new Set<string>();
    if (renaming.value?.kind === "volume") keepVols.add(renaming.value.id);
    if (sel.value?.kind === "volume") keepVols.add(sel.value.id);
    return all.filter((s) => {
        if (s.x + s.w >= left && s.x <= right) return true;
        if (s.kind === "chapter" && keepCh.has(s.chapter.id)) return true;
        if (s.kind === "empty-vol" && keepVols.has(s.volume.id)) return true;
        return false;
    });
});

// 纵向长书窗口化：45 章以内全画，超过 45 章按锚点周围渲染 24 章（标尺与跳章可直达任意章）
const vAnchorIdx = ref(0);
const visibleVChapters = computed(() => {
    const chs = shownData.value.chapters;
    if (chs.length <= 45) return {start: 0, end: chs.length, list: chs};
    const start = Math.max(0, Math.min(chs.length - 24, vAnchorIdx.value - 8));
    const end = Math.min(chs.length, start + 24);
    return {start, end, list: chs.slice(start, end)};
});

// 标尺视野范围计算
const viewportRange = computed(() => {
    const chs = data.value.chapters;
    const n = chs.length;
    if (n === 0) return {first: 0, last: 0, startRatio: 0, spanRatio: 1};
    if (dir.value === "horizontal") {
        if (isLanes.value && hLanesRef.value) return hLanesRef.value.visibleChapterRange();
        const left = scrollX.value;
        const right = scrollX.value + Math.max(1, viewW.value);
        let first = -1;
        let last = -1;
        for (const s of hBoard.value.slots) {
            if (s.kind !== "chapter") continue;
            if (s.x + s.w > left + 24 && s.x < right - 24) {
                if (first < 0) first = s.index;
                last = s.index;
            }
        }
        if (first < 0) {
            first = Math.max(0, Math.min(n - 1, Math.floor(left / (COL_W + COL_GAP))));
            last = first;
        }
        const total = Math.max(1, hBoard.value.totalW);
        return {
            first,
            last,
            startRatio: Math.max(0, Math.min(1, left / total)),
            spanRatio: Math.max(0.02, Math.min(1, viewW.value / total)),
        };
    }
    // 纵向模式：45 章以内按真实像素滚动比例驱动视野框，超过 45 章按窗口章序号推算
    const first = Math.max(0, Math.min(n - 1, vVisibleFirst.value));
    const last = Math.max(first, Math.min(n - 1, vVisibleLast.value));
    // 长书用不到总高，不读：读它会当场排一次版。
    const sh = n <= 45 ? (scrollRef.value?.scrollHeight ?? 0) : 0;
    if (sh > viewH.value + 1) {
        return {
            first,
            last,
            startRatio: Math.max(0, Math.min(1, scrollY.value / sh)),
            spanRatio: Math.max(0.04, Math.min(1, viewH.value / sh)),
        };
    }
    return {
        first,
        last,
        startRatio: first / Math.max(1, n),
        spanRatio: Math.max(1 / Math.max(1, n), (last - first + 1) / Math.max(1, n)),
    };
});

const vVisibleFirst = ref(0);
const vVisibleLast = ref(0);
function updateVerticalVisible() {
    if (dir.value !== "vertical") return;
    const sc = scrollRef.value;
    if (!sc) return;
    const sr = sc.getBoundingClientRect();
    const els = sc.querySelectorAll<HTMLElement>("[data-ba-v-chapter-idx]");
    let first = -1;
    let last = -1;
    els.forEach((el) => {
        const r = el.getBoundingClientRect();
        if (r.bottom > sr.top + 8 && r.top < sr.bottom - 8) {
            const i = Number(el.dataset.baVChapterIdx);
            if (!Number.isNaN(i)) {
                if (first < 0 || i < first) first = i;
                if (i > last) last = i;
            }
        }
    });
    if (first >= 0) {
        vVisibleFirst.value = first;
        vVisibleLast.value = last;
    }
}

const activeNavChapter = computed<BeatChapter | null>(() => {
    const id = selectedChapterId.value;
    if (id) {
        const ch = idx.value.chapterById.get(id);
        if (ch) return ch;
    }
    return data.value.chapters[viewportRange.value.first] ?? data.value.chapters[0] ?? null;
});

const currentChapterShort = computed<string | null>(() => activeNavChapter.value?.label ?? null);

// ---------------------------------------------------------------------------
// 滚动、视野锚定与往返返回栈
// ---------------------------------------------------------------------------

interface ScrollSnap {
    readonly x: number;
    readonly y: number;
    readonly colScrolls: ReadonlyMap<string, number>;
    readonly sel: Sel;
}

interface ReturnSpot {
    readonly label: string;
    readonly snap: ScrollSnap;
}

const returnStack = ref<readonly ReturnSpot[]>([]);

function snapshotScrolls(overrideSel?: Sel): ScrollSnap {
    const colScrolls = new Map<string, number>();
    rootRef.value?.querySelectorAll<HTMLElement>("[data-ba-col-body]").forEach((el) => {
        const id = el.dataset.baColBody;
        if (id && el.scrollTop > 0) colScrolls.set(id, el.scrollTop);
    });
    return {
        x: scrollRef.value?.scrollLeft ?? scrollX.value,
        y: scrollRef.value?.scrollTop ?? scrollY.value,
        colScrolls,
        sel: overrideSel !== undefined ? overrideSel : sel.value,
    };
}

function restoreScrolls(snap: ScrollSnap) {
    sel.value = snap.sel;
    const sc = scrollRef.value;
    if (sc) {
        sc.scrollLeft = snap.x;
        sc.scrollTop = snap.y;
        scrollX.value = snap.x;
        scrollY.value = snap.y;
    }
    void nextTick(() => {
        rootRef.value?.querySelectorAll<HTMLElement>("[data-ba-col-body]").forEach((el) => {
            const id = el.dataset.baColBody;
            if (!id) return;
            el.scrollTop = snap.colScrolls.get(id) ?? 0;
        });
    });
}

function pushReturn() {
    const s = sel.value;
    let label = activeNavChapter.value?.label ?? bt("justNow");
    if (s?.kind === "pool") label = bt("sidePanel");
    else if (s?.kind === "telling" || s?.kind === "card") {
        const chId = data.value.tellingById.get(s.id)?.chapterId;
        const ch = chId ? idx.value.chapterById.get(chId) : undefined;
        if (ch) label = ch.label;
    }
    const next = [...returnStack.value, {label, snap: snapshotScrolls()}];
    returnStack.value = next.length > 12 ? next.slice(next.length - 12) : next;
}

function popReturn() {
    if (returnStack.value.length === 0) return;
    const top = returnStack.value[returnStack.value.length - 1]!;
    returnStack.value = returnStack.value.slice(0, -1);
    restoreScrolls(top.snap);
    if (top.snap.sel?.kind === "pool") {
        sideOpen.value = true;
        withSide((side) => side.scrollTo(top.snap.sel!.id));
    }
    focusSelSoon();
}

function motionMs(): number {
    return rootRef.value ? layoutMotionMs(rootRef.value) : 0;
}

function scrollToChapter(chapterId: string, smooth = true) {
    const sc = scrollRef.value;
    if (!sc) return;
    const useSmooth = smooth && motionMs() > 0;
    if (dir.value === "horizontal") {
        if (isLanes.value && hLanesRef.value) {
            const bounds = hLanesRef.value.chapterBounds(chapterId);
            if (!bounds) return;
            const total = hLanesRef.value.totalWidth();
            const targetX = Math.max(0, Math.min(Math.max(0, total - sc.clientWidth), bounds.x - 228));
            sc.scrollTo({left: targetX, behavior: useSmooth ? "smooth" : "instant"});
            if (!useSmooth) scrollX.value = targetX;
            return;
        }
        const slot = hBoard.value.byChapter.get(chapterId);
        if (!slot) return;
        const targetX = Math.max(0, Math.min(Math.max(0, hBoard.value.totalW - sc.clientWidth), slot.x - 20));
        sc.scrollTo({left: targetX, behavior: useSmooth ? "smooth" : "instant"});
        if (!useSmooth) scrollX.value = targetX;
        return;
    }
    const chIdx = data.value.chapters.findIndex((c) => c.id === chapterId);
    if (chIdx < 0) return;
    vAnchorIdx.value = chIdx;
    void nextTick(() => {
        const el = sc.querySelector<HTMLElement>(`[data-ba-v-chapter="${CSS.escape(chapterId)}"]`);
        el?.scrollIntoView({block: "start", behavior: useSmooth ? "smooth" : "instant"});
        updateVerticalVisible();
    });
}

function scrollToVolume(volumeId: string, smooth = true) {
    const sc = scrollRef.value;
    if (!sc) return;
    const useSmooth = smooth && motionMs() > 0;
    if (dir.value === "horizontal") {
        const slot = hBoard.value.slots.find(
            (s) => (s.kind === "empty-vol" && s.volume.id === volumeId) || (s.kind === "chapter" && s.isVolFirst && s.volume?.id === volumeId),
        );
        if (!slot) return;
        const maxScroll = Math.max(0, hBoard.value.totalW - sc.clientWidth);
        const targetX =
            slot.kind === "empty-vol"
                ? Math.max(0, Math.min(maxScroll, slot.x + slot.w - sc.clientWidth + 140))
                : Math.max(0, Math.min(maxScroll, slot.x - 20));
        sc.scrollTo({left: targetX, behavior: useSmooth ? "smooth" : "instant"});
        if (!useSmooth) scrollX.value = targetX;
        return;
    }
    if (data.value.chapters.length > 0) vAnchorIdx.value = Math.max(0, data.value.chapters.length - 1);
    void nextTick(() => {
        const el = sc.querySelector<HTMLElement>(`[data-ba-volume-head="${CSS.escape(volumeId)}"]`);
        el?.scrollIntoView({block: "nearest", behavior: useSmooth ? "smooth" : "instant"});
        updateVerticalVisible();
    });
}

function revealChapter(chapterId: string, smooth = true) {
    const sc = scrollRef.value;
    if (!sc) return;
    if (dir.value === "horizontal") {
        if (isLanes.value && hLanesRef.value) {
            const bounds = hLanesRef.value.chapterBounds(chapterId);
            if (!bounds) return;
            const left = sc.scrollLeft;
            const right = left + sc.clientWidth;
            if (bounds.x >= left + 224 && bounds.x + bounds.w <= right - 8) return;
            scrollToChapter(chapterId, smooth);
            return;
        }
        const slot = hBoard.value.byChapter.get(chapterId);
        if (!slot) return;
        const left = sc.scrollLeft;
        const right = left + sc.clientWidth;
        if (slot.x >= left + 8 && slot.x + slot.w <= right - 8) return;
        scrollToChapter(chapterId, smooth);
    } else {
        scrollToChapter(chapterId, smooth);
    }
}

function revealTelling(tellingId: string, smooth = true, center = false) {
    const t = shownData.value.tellingById.get(tellingId) ?? data.value.tellingById.get(tellingId);
    if (!t) return;
    const sc = scrollRef.value;
    if (!sc) return;
    const useSmooth = smooth && motionMs() > 0;

    if (dir.value === "horizontal") {
        if (isLanes.value && hLanesRef.value) {
            const cardKey = shownData.value.cardOf.get(tellingId)?.key ?? data.value.cardOf.get(tellingId)?.key;
            const bounds = (cardKey ? hLanesRef.value.cardBounds(cardKey) : null) ?? hLanesRef.value.chapterBounds(t.chapterId);
            let targetX: number | null = null;
            if (bounds) {
                const total = hLanesRef.value.totalWidth();
                const maxScrollX = Math.max(0, total - sc.clientWidth);
                const left = sc.scrollLeft;
                const right = left + sc.clientWidth;
                const visW = Math.max(1, sc.clientWidth - 216);
                const outOfX = bounds.x < left + 224 || bounds.x + bounds.w > right - 8;
                if (outOfX || center) {
                    const rawX = center
                        ? bounds.x + bounds.w / 2 - (216 + visW / 2)
                        : bounds.x < left + 224 || bounds.w > visW - 24
                          ? bounds.x - 228
                          : bounds.x + bounds.w - sc.clientWidth + 20;
                    targetX = Math.max(0, Math.min(maxScrollX, rawX));
                }
            }

            const findTargetEl = () =>
                rootRef.value?.querySelector<HTMLElement>(`[data-ba-row="${CSS.escape(tellingId)}"]`) ??
                (cardKey ? rootRef.value?.querySelector<HTMLElement>(`[data-ba-card="${CSS.escape(cardKey)}"]`) : null);
            const computeTargetY = (target: HTMLElement): number | null => {
                const sr = sc.getBoundingClientRect();
                const tr = target.getBoundingClientRect();
                const topPad = 68;
                const botPad = causalDock.value ? 88 : 20;
                if (tr.top < sr.top + topPad) return Math.max(0, sc.scrollTop - (sr.top + topPad - tr.top));
                if (tr.bottom > sr.bottom - botPad) return sc.scrollTop + (tr.bottom - (sr.bottom - botPad));
                return null;
            };

            // 多视角模式横纵共用同一滚动容器 sc：已挂载目标在同一次 scrollTo 里合并 left/top，
            // 避免 nextTick 改 scrollTop 同步打断刚发起的平滑横滚。
            const mountedTarget = findTargetEl();
            const targetY = mountedTarget ? computeTargetY(mountedTarget) : null;
            if (targetX !== null || targetY !== null) {
                const opts: ScrollToOptions = {behavior: useSmooth ? "smooth" : "instant"};
                if (targetX !== null) opts.left = targetX;
                if (targetY !== null) opts.top = targetY;
                sc.scrollTo(opts);
                if (!useSmooth) {
                    if (targetX !== null) scrollX.value = targetX;
                    if (targetY !== null) scrollY.value = targetY;
                }
            }

            if (!mountedTarget) {
                const adjustAfterMount = () => {
                    const el = findTargetEl();
                    if (!el) return;
                    const y = computeTargetY(el);
                    if (y === null) return;
                    sc.scrollTo({top: y, behavior: useSmooth ? "smooth" : "instant"});
                    if (!useSmooth) scrollY.value = y;
                };
                if (!useSmooth || targetX === null) {
                    void nextTick(adjustAfterMount);
                } else {
                    let settled = false;
                    const finish = () => {
                        if (settled) return;
                        settled = true;
                        sc.removeEventListener("scrollend", finish);
                        window.clearTimeout(fallbackTimer);
                        void nextTick(adjustAfterMount);
                    };
                    sc.addEventListener("scrollend", finish, {once: true});
                    const fallbackTimer = window.setTimeout(finish, 520);
                }
            }
            return;
        }
        const slot = hBoard.value.byChapter.get(t.chapterId);
        if (slot) {
            const left = sc.scrollLeft;
            const right = left + sc.clientWidth;
            const outOfX = slot.x < left + 8 || slot.x + slot.w > right - 8;
            if (outOfX || center) {
                const targetX = center
                    ? Math.max(0, Math.min(Math.max(0, hBoard.value.totalW - sc.clientWidth), slot.x + slot.w / 2 - sc.clientWidth / 2))
                    : slot.x < left + 8
                      ? Math.max(0, slot.x - 20)
                      : Math.min(Math.max(0, hBoard.value.totalW - sc.clientWidth), slot.x + slot.w - sc.clientWidth + 20);
                sc.scrollTo({left: targetX, behavior: useSmooth ? "smooth" : "instant"});
                if (!useSmooth) scrollX.value = targetX;
            }
        }
        // 等可能刚虚拟挂载上的列渲染出来，再调列内纵滚（底部留 84px 让开因果浮条）
        void nextTick(() => {
            const colBody = rootRef.value?.querySelector<HTMLElement>(`[data-ba-col-body="${CSS.escape(t.chapterId)}"]`);
            const row = colBody?.querySelector<HTMLElement>(`[data-ba-row="${CSS.escape(tellingId)}"]`);
            if (!colBody || !row) return;
            const cr = colBody.getBoundingClientRect();
            const rr = row.getBoundingClientRect();
            const topPad = 14;
            const botPad = causalDock.value ? 86 : 18;
            if (rr.top < cr.top + topPad) {
                colBody.scrollTop = Math.max(0, colBody.scrollTop - (cr.top + topPad - rr.top));
            } else if (rr.bottom > cr.bottom - botPad) {
                colBody.scrollTop += rr.bottom - (cr.bottom - botPad);
            }
        });
        return;
    }

    const chIdx = data.value.chapters.findIndex((c) => c.id === t.chapterId);
    if (chIdx >= 0) vAnchorIdx.value = chIdx;
    void nextTick(() => {
        const row = sc.querySelector<HTMLElement>(`[data-ba-row="${CSS.escape(tellingId)}"]`);
        if (!row) return;
        const sr = sc.getBoundingClientRect();
        const rr = row.getBoundingClientRect();
        const botPad = causalDock.value ? 92 : 24;
        if (center || rr.top < sr.top + 20 || rr.bottom > sr.bottom - botPad) {
            const targetY = sc.scrollTop + (rr.top - sr.top) - Math.max(24, (sr.height - botPad) / 3);
            sc.scrollTo({top: Math.max(0, targetY), behavior: useSmooth ? "smooth" : "instant"});
        }
    });
}

function selectAndReveal(next: Sel, focus = true, smooth = true, center = false) {
    sel.value = next;
    if (next?.kind === "telling" || next?.kind === "card") revealTelling(next.id, smooth, center);
    else if (next?.kind === "chapter") revealChapter(next.id, smooth);
    else if (next?.kind === "volume") scrollToVolume(next.id, smooth);
    else if (next?.kind === "pool") {
        sideOpen.value = true;
        withSide((side) => side.scrollTo(next.id));
    }
    if (focus) focusSelSoon();
}

function onBoardScroll() {
    const sc = scrollRef.value;
    if (!sc) return;
    scrollX.value = sc.scrollLeft;
    scrollY.value = sc.scrollTop;
    syncAxis();
    if (dir.value === "vertical") updateVerticalVisible();
}

function onRulerJump(chapterId: string) {
    scrollToChapter(chapterId, true);
}

/** 卷名：跳到这一卷的第一章；空卷没有章，滚到它的占位。 */
function onRulerJumpVolume(volumeId: string) {
    const first = data.value.chapters.find((chapter) => chapter.volumeId === volumeId);
    if (first) scrollToChapter(first.id, true);
    else scrollToVolume(volumeId, true);
}

function onRulerScrub(ratio: number) {
    const sc = scrollRef.value;
    if (!sc) return;
    const clamped = Math.max(0, Math.min(1, ratio));
    if (dir.value === "horizontal") {
        const total = isLanes.value && hLanesRef.value ? hLanesRef.value.totalWidth() : hBoard.value.totalW;
        const max = Math.max(0, total - sc.clientWidth);
        const target = clamped * max;
        sc.scrollLeft = target;
        scrollX.value = target;
    } else {
        const chs = data.value.chapters;
        if (chs.length === 0) return;
        if (chs.length <= 45) {
            const max = Math.max(0, sc.scrollHeight - sc.clientHeight);
            const target = clamped * max;
            sc.scrollTop = target;
            scrollY.value = target;
            updateVerticalVisible();
            return;
        }
        const targetIdx = Math.max(0, Math.min(chs.length - 1, Math.round(clamped * (chs.length - 1))));
        scrollToChapter(chs[targetIdx]!.id, false);
    }
}

function stepChapterNav(delta: -1 | 1) {
    const chs = data.value.chapters;
    if (chs.length === 0) return;
    const curId = activeNavChapter.value?.id;
    const i = curId ? chs.findIndex((c) => c.id === curId) : 0;
    const next = chs[Math.max(0, Math.min(chs.length - 1, i + delta))];
    if (!next) return;
    goChapter(next.id);
}

/** 选中一章并滚过去；右岛里的“本章剧情”换章也走它。 */
function goChapter(chapterId: string) {
    sel.value = {kind: "chapter", id: chapterId};
    scrollToChapter(chapterId, true);
}

const activeChapterId = computed<string | null>(() => activeNavChapter.value?.id ?? null);
/** 一章里讲了几拍（同一拍讲两次算两次），节奏带用。 */
const beatsIn = (chapterId: string): number => (data.value.cards.get(chapterId) ?? []).reduce((sum, card) => sum + card.rows.length, 0);
const untoldCount = computed(() => data.value.untold.length);
defineExpose({goChapter, scrollToChapter, activeChapterId, untoldCount});

// ---------------------------------------------------------------------------
// 写入、撤销/重做、状态提示、跨标签同步
// ---------------------------------------------------------------------------

const recent = ref<ReadonlySet<string>>(new Set());
let recentTimer: ReturnType<typeof setTimeout> | null = null;
function markRecent(ids: Iterable<string>) {
    recent.value = new Set(ids);
    if (recentTimer !== null) clearTimeout(recentTimer);
    recentTimer = setTimeout(() => {
        recent.value = new Set();
        recentTimer = null;
    }, 1100);
}

const status = shallowRef<{readonly text: string; readonly token: number} | null>(null);
let statusTimer: ReturnType<typeof setTimeout> | null = null;
let statusSeq = 0;
function showStatus(text: string) {
    if (!text) return;
    status.value = {text, token: (statusSeq += 1)};
    if (statusTimer !== null) clearTimeout(statusTimer);
    statusTimer = setTimeout(() => {
        status.value = null;
        statusTimer = null;
    }, 3200);
}

const refusal = shallowRef<{readonly text: string; readonly token: number} | null>(null);
let refusalTimer: ReturnType<typeof setTimeout> | null = null;
let refusalSeq = 0;
function showRefusal(text: string) {
    refusal.value = {text, token: (refusalSeq += 1)};
    if (refusalTimer !== null) clearTimeout(refusalTimer);
    refusalTimer = setTimeout(() => {
        refusal.value = null;
        refusalTimer = null;
    }, 3600);
}

interface UndoSnapDetail {
    readonly before: ScrollSnap;
    after: ScrollSnap;
}
let dragOrigin: ScrollSnap | null = null;

function guardWritable(): boolean {
    if (!props.readonly) return true;
    showRefusal(props.readonlyReason || bt("readOnlyNothingCanBeChanged"));
    return false;
}

function volumeIndexOf(volumeId: string | null | undefined): number | null {
    if (!volumeId) return null;
    const i = beatState.value.volumes.findIndex((v) => v.id === volumeId);
    return i >= 0 ? i : null;
}

function paletteIdOfHue(hue: string | undefined): string {
    if (!hue) return PERSPECTIVE_SWATCHES[0]!.id;
    const found = PERSPECTIVE_SWATCHES.find((s) => s.hue === hue || s.id === hue);
    return found?.id ?? PERSPECTIVE_SWATCHES[0]!.id;
}

function toKernelPerspectiveLink(linkKind?: PerspectiveInput["linkKind"], linkTarget?: string): PerspectiveLink | null {
    const trimmed = (linkTarget ?? "").trim();
    if (!trimmed) return null;
    if (linkKind === "topic") return {kind: "theme", text: trimmed};
    const snap = store.snapshot.value;
    if (linkKind === "character") {
        const matched = snap?.entries.find((e) => e.name === trimmed && (e.kind === ENTRY_TYPES.person || e.kind === "人物"));
        return matched ? {kind: "person", entry: matched.id} : {kind: "theme", text: trimmed};
    }
    if (linkKind === "location") {
        const matched = snap?.entries.find((e) => e.name === trimmed && (e.kind === "地点" || e.kind === "place"));
        return matched ? {kind: "place", entry: matched.id} : {kind: "theme", text: trimmed};
    }
    return {kind: "theme", text: trimmed};
}

function insertIndexFor(view: NonNullable<ReturnType<PlotBeatsSharedStore["canonView"]>>, chapterId: string, beforeId: string | null, excludeTellingIds?: ReadonlySet<string>): number | undefined {
    if (beforeId === null) return undefined;
    const raw = chapterTellingsView(view, chapterId);
    const list = excludeTellingIds ? raw.filter((e) => !excludeTellingIds.has(e.telling.id)) : raw;
    const pos = list.findIndex((e) => e.telling.id === beforeId);
    return pos >= 0 ? pos : undefined;
}

const canUndo = computed(() => !props.readonly && store.past.value.length > 0);
const canRedo = computed(() => !props.readonly && store.future.value.length > 0);

function doUndo() {
    if (!canUndo.value) return;
    closeTransient();
    void store.undo("chapter-arrange");
}
function doRedo() {
    if (!canRedo.value) return;
    closeTransient();
    void store.redo("chapter-arrange");
}

const offHistory = store.onHistory((kind, step: UndoStep, callerOrigin) => {
    if (step.origin === "chapter-arrange") {
        const mark = step.detail as UndoSnapDetail | undefined;
        if (mark) {
            restoreScrolls(kind === "undo" ? mark.before : mark.after);
            focusSelSoon();
        }
        return;
    }
    if (callerOrigin === "chapter-arrange") {
        showStatus(bt("text6", {value: kind === "undo" ? bt("undo2") : bt("redo"), chapterLabel: ORIGIN_LABEL[step.origin], text: step.label}));
    }
});

// ---------------------------------------------------------------------------
// 真实世界与活页夹业务写操作
// ---------------------------------------------------------------------------

function rowsOfCard(tellingId: string): string[] {
    return data.value.cardOf.get(tellingId)?.rows.map((r) => r.telling.id) ?? [tellingId];
}

function currentSpot(): TellAt | null {
    const s = lastCanvasSel.value ?? sel.value;
    if (s?.kind === "telling" || s?.kind === "card") {
        const t = data.value.tellingById.get(s.id);
        if (t) {
            const ids = s.kind === "card" ? rowsOfCard(s.id) : [s.id];
            const lastId = ids[ids.length - 1]!;
            const seq = (data.value.cards.get(t.chapterId) ?? []).flatMap((c) => c.rows.map((r) => r.telling.id));
            const i = seq.indexOf(lastId);
            return {chapterId: t.chapterId, beforeId: i >= 0 && i + 1 < seq.length ? seq[i + 1]! : null};
        }
    }
    const chId = selectedChapterId.value;
    return chId ? {chapterId: chId, beforeId: null} : null;
}

async function tellAt(beatId: string, at: TellAt, opts?: {readonly perspectiveId?: string; readonly keepFocus?: boolean}): Promise<boolean> {
    if (!guardWritable()) return false;
    if (store.pendingChapterOps.value.has(at.chapterId)) {
        showRefusal(bt("thisChapterIsBeingChangedPlease"));
        return false;
    }
    const before = dragOrigin ?? snapshotScrolls();
    const detail: UndoSnapDetail = {before, after: before};
    const prevTellingIds = new Set(beatState.value.tellings.filter((t) => t.beatId === beatId).map((t) => t.id));
    const outcome = await store.runWorldWrite({
        label: bt("tellABeat"),
        origin: "chapter-arrange",
        line: MAIN_LINE,
        shapeSafe: true,
        detail,
        compose: (ctx, previewer) =>
            composeTellInChapter(
                ctx,
                {
                    beatId,
                    chapter: at.chapterId,
                    insertIndex: insertIndexFor(ctx.view, at.chapterId, at.beforeId),
                    ...(opts?.perspectiveId !== undefined ? {perspective: opts.perspectiveId || null} : {}),
                },
                previewer,
            ),
    });
    if (!outcome.ok) {
        showRefusal(outcome.reason);
        return false;
    }
    const createdTelling = beatState.value.tellings.find((t) => t.beatId === beatId && !prevTellingIds.has(t.id));
    const tid = createdTelling?.id;
    if (tid) {
        if (!opts?.keepFocus) sel.value = {kind: "telling", id: tid};
        detail.after = snapshotScrolls(sel.value);
        markRecent([tid]);
        void nextTick(() => revealTelling(tid, true));
        if (!opts?.keepFocus) focusSelSoon();
    }
    return true;
}

async function moveTo(ids: readonly string[], at: TellAt, asCard: boolean, perspectiveId?: string): Promise<boolean> {
    if (!guardWritable()) return false;
    if (store.pendingChapterOps.value.has(at.chapterId)) {
        showRefusal(bt("thisChapterIsBeingChangedPlease"));
        return false;
    }
    const items = ids.flatMap((id) => {
        const t = data.value.tellingById.get(id);
        return t ? [{changeId: t.beatId, tellingId: t.id, oldChapter: t.chapterId, source: t.source, written: t.written}] : [];
    });
    if (items.length === 0) return false;
    // plot.chapter-arrange 输出 13 / 验收 3：已写进正文的讲述只能在本章内挪
    if (items.some((i) => (i.source === "chapter" || i.written) && i.oldChapter !== at.chapterId)) {
        showRefusal(bt("alreadyWrittenInTheProseIt"));
        return false;
    }
    const before = dragOrigin ?? snapshotScrolls();
    const detail: UndoSnapDetail = {before, after: before};
    const changingPov = perspectiveId !== undefined && ids.some((id) => data.value.tellingById.get(id)?.perspectiveId !== perspectiveId);
    const movingIdSet = new Set(ids);
    const outcome = await store.runWorldWrite({
        label: changingPov ? (asCard ? bt("moveCardAndChangePov") : bt("changePov2")) : asCard ? bt("moveACard") : bt("moveATelling"),
        origin: "chapter-arrange",
        line: MAIN_LINE,
        shapeSafe: true,
        detail,
        compose: (ctx) =>
            composeMoveTellings(ctx, {
                items: items.map(({changeId, tellingId}) => ({changeId, tellingId})),
                toChapter: at.chapterId,
                insertIndex: insertIndexFor(ctx.view, at.chapterId, at.beforeId, movingIdSet),
                ...(perspectiveId !== undefined ? {perspective: perspectiveId || null} : {}),
            }),
    });
    if (!outcome.ok) {
        showRefusal(outcome.reason);
        return false;
    }
    const nextSel: Sel = {kind: asCard ? "card" : "telling", id: ids[0]!};
    sel.value = nextSel;
    detail.after = snapshotScrolls(nextSel);
    markRecent(ids);
    void nextTick(() => revealTelling(ids[0]!, true));
    return true;
}

async function retellTo(ids: readonly string[], at: TellAt, asCard: boolean, perspectiveId?: string): Promise<boolean> {
    if (!guardWritable()) return false;
    const srcTellings = ids.flatMap((id) => {
        const t = data.value.tellingById.get(id);
        return t ? [t] : [];
    });
    if (srcTellings.length === 0) return false;
    const before = dragOrigin ?? snapshotScrolls();
    const detail: UndoSnapDetail = {before, after: before};
    const prevIds = new Set(beatState.value.tellings.map((t) => t.id));
    const outcome = await store.runWorldWrite({
        label: asCard ? bt("tellACardAgain") : bt("tellAgain"),
        origin: "chapter-arrange",
        line: MAIN_LINE,
        shapeSafe: true,
        detail,
        compose: (ctx, previewer) => {
            const insertIdx = insertIndexFor(ctx.view, at.chapterId, at.beforeId);
            if (srcTellings.length === 1) {
                const one = srcTellings[0]!;
                return composeTellInChapter(
                    ctx,
                    {
                        beatId: one.beatId,
                        chapter: at.chapterId,
                        insertIndex: insertIdx,
                        perspective: perspectiveId !== undefined ? perspectiveId || null : one.perspectiveId || null,
                    },
                    previewer,
                );
            }
            return composeRetellMany(ctx, {
                items: srcTellings.map((t) => ({changeId: t.beatId, perspectiveId: t.perspectiveId || null})),
                chapter: at.chapterId,
                insertIndex: insertIdx,
                ...(perspectiveId !== undefined ? {perspective: perspectiveId || null} : {}),
            });
        },
    });
    if (!outcome.ok) {
        showRefusal(outcome.reason);
        return false;
    }
    const created = beatState.value.tellings.filter((t) => !prevIds.has(t.id)).map((t) => t.id);
    if (created[0]) {
        const nextSel: Sel = {kind: asCard ? "card" : "telling", id: created[0]};
        sel.value = nextSel;
        detail.after = snapshotScrolls(nextSel);
        markRecent(created);
        void nextTick(() => revealTelling(created[0]!, true));
    }
    return true;
}

async function untell(ids: readonly string[]): Promise<boolean> {
    if (!guardWritable()) return false;
    const items = ids.flatMap((id) => {
        const t = data.value.tellingById.get(id);
        return t ? [{changeId: t.beatId, tellingId: t.id}] : [];
    });
    if (items.length === 0) return false;
    const first = data.value.tellingById.get(ids[0]!);
    const chId = first?.chapterId ?? null;
    const seq = chId ? (data.value.cards.get(chId) ?? []).flatMap((c) => c.rows.map((r) => r.telling.id)) : [];
    const idSet = new Set(ids);
    const idxFirst = seq.findIndex((id) => idSet.has(id));
    const afterSeq = seq.filter((id) => !idSet.has(id));
    const fallbackRow = afterSeq[Math.min(Math.max(0, idxFirst), afterSeq.length - 1)] ?? null;
    const before = dragOrigin ?? snapshotScrolls();
    const detail: UndoSnapDetail = {before, after: before};
    const outcome = await store.runWorldWrite({
        label: ids.length > 1 ? bt("untell2", {n: ids.length}) : bt("untell"),
        origin: "chapter-arrange",
        line: MAIN_LINE,
        shapeSafe: true,
        detail,
        compose: (ctx) => composeUntellMany(ctx, items),
    });
    if (!outcome.ok) {
        showRefusal(outcome.reason);
        return false;
    }
    const nextSel: Sel = fallbackRow ? {kind: "telling", id: fallbackRow} : chId ? {kind: "chapter", id: chId} : null;
    sel.value = nextSel;
    detail.after = snapshotScrolls(nextSel);
    if (first?.beatId) markRecent([first.beatId]);
    focusSelSoon();
    return true;
}

async function setPerspectiveForTellings(ids: readonly string[], perspectiveId: string, povName: string): Promise<boolean> {
    if (!guardWritable()) return false;
    const items = ids.flatMap((id) => {
        const t = data.value.tellingById.get(id);
        return t ? [{changeId: t.beatId, tellingId: t.id}] : [];
    });
    if (items.length === 0) return false;
    const before = snapshotScrolls();
    const detail: UndoSnapDetail = {before, after: before};
    const outcome = await store.runWorldWrite({
        label: bt("changePovTo", {povName}),
        origin: "chapter-arrange",
        line: MAIN_LINE,
        shapeSafe: true,
        detail,
        compose: (ctx) => composeSetTellingsPerspective(ctx, items, perspectiveId || null),
    });
    if (!outcome.ok) {
        showRefusal(outcome.reason);
        return false;
    }
    markRecent(ids);
    return true;
}

async function toggleBreak(tellingId: string): Promise<boolean> {
    if (!guardWritable()) return false;
    const t = data.value.tellingById.get(tellingId);
    if (!t) return false;
    const before = snapshotScrolls();
    const detail: UndoSnapDetail = {before, after: before};
    const outcome = await store.runWorldWrite({
        label: t.breakBefore ? bt("removeSceneBreak") : bt("addASceneBreakHere"),
        origin: "chapter-arrange",
        line: MAIN_LINE,
        shapeSafe: true,
        detail,
        compose: (ctx) => composeToggleSceneBreak(ctx, t.chapterId, t.beatId, t.id, !t.breakBefore),
    });
    if (!outcome.ok) {
        showRefusal(outcome.reason);
        return false;
    }
    if (!outcome.noop) markRecent([tellingId]);
    focusSelSoon();
    return true;
}

async function newChapter(volumeId: string | null, beforeChapterId: string | null, title = "", openRename = true, afterChapterId: string | null = null): Promise<string | null> {
    if (!guardWritable()) return null;
    const before = snapshotScrolls();
    const detail: UndoSnapDetail = {before, after: before};
    const volIdx = volumeIndexOf(volumeId);
    const outcome = await store.runBinderWrite({
        label: bt("newChapter"),
        origin: "chapter-arrange",
        detail,
        run: (client) =>
            client.beats("createChapter", {
                ...(title.trim() ? {title: title.trim()} : {}),
                ...(volIdx === null ? {} : {volumeIndex: volIdx}),
                ...(beforeChapterId ? {beforeChapterId} : {}),
                ...(afterChapterId ? {afterChapterId} : {}),
            }),
    });
    if (!outcome.ok) {
        showRefusal(outcome.reason);
        return null;
    }
    const cid = outcome.chapterId ?? data.value.chapters.at(-1)?.id ?? null;
    if (cid) {
        sel.value = {kind: "chapter", id: cid};
        detail.after = snapshotScrolls(sel.value);
        markRecent([cid]);
        void nextTick(() => {
            scrollToChapter(cid, true);
            if (openRename) startRename("chapter", cid, true);
            else focusSelSoon();
        });
    }
    return cid;
}

function newChapterAfterSelected() {
    if (!hasChapters.value) {
        void newChapter(null, null);
        return;
    }
    const curId = activeNavChapter.value?.id;
    const cur = curId ? idx.value.chapterById.get(curId) : undefined;
    if (!cur) {
        void newChapter(null, null);
        return;
    }
    const volId = idx.value.volumeById.has(cur.volumeId) && idx.value.volumeById.get(cur.volumeId)!.order > 0 ? cur.volumeId : null;
    void newChapter(volId, null, "", true, cur.id);
}

async function newVolume(beforeVolumeId: string | null, title = "", openRename = true, smooth = true): Promise<string | null> {
    if (!guardWritable()) return null;
    const before = snapshotScrolls();
    const detail: UndoSnapDetail = {before, after: before};
    const beforeIdx = volumeIndexOf(beforeVolumeId);
    const outcome = await store.runBinderWrite({
        label: bt("newVolume"),
        origin: "chapter-arrange",
        detail,
        run: (client) =>
            client.beats("createVolume", {
                ...(title.trim() ? {title: title.trim()} : {}),
                ...(beforeIdx === null ? {} : {beforeVolumeIndex: beforeIdx}),
            }),
    });
    if (!outcome.ok) {
        showRefusal(outcome.reason);
        return null;
    }
    const vid = outcome.volumeId ?? beatState.value.volumes.at(-1)?.id ?? null;
    if (vid) {
        sel.value = {kind: "volume", id: vid};
        detail.after = snapshotScrolls(sel.value);
        void nextTick(() => {
            scrollToVolume(vid, !openRename && smooth);
            if (openRename) startRename("volume", vid, true);
        });
    }
    return vid;
}

async function moveChapterStep(chapterId: string, delta: -1 | 1): Promise<boolean> {
    if (!guardWritable()) return false;
    const chs = data.value.chapters;
    const i = chs.findIndex((c) => c.id === chapterId);
    const target = chs[i + delta];
    if (i < 0 || !target) return false;
    const beforeId = delta < 0 ? target.id : (chs[i + 2]?.id ?? null);
    const targetVolIdx = volumeIndexOf(target.volumeId);
    const before = snapshotScrolls();
    const detail: UndoSnapDetail = {before, after: before};
    const outcome = await store.runBinderWrite({
        label: bt("reorderChapters"),
        origin: "chapter-arrange",
        chapterId,
        detail,
        run: (client) =>
            client.beats("moveChapter", {
                chapterId,
                volumeIndex: targetVolIdx,
                beforeChapterId: beforeId,
            }),
    });
    if (!outcome.ok) {
        showRefusal(outcome.reason);
        return false;
    }
    sel.value = {kind: "chapter", id: chapterId};
    detail.after = snapshotScrolls(sel.value);
    void nextTick(() => {
        revealChapter(chapterId, true);
        focusSelSoon();
    });
    return true;
}

async function moveChapterToVolume(chapterId: string, volumeId: string): Promise<boolean> {
    if (!guardWritable()) return false;
    const volIdx = volumeIndexOf(volumeId);
    if (volIdx === null) return false;
    const before = snapshotScrolls();
    const detail: UndoSnapDetail = {before, after: before};
    const outcome = await store.runBinderWrite({
        label: bt("reorderChapters"),
        origin: "chapter-arrange",
        chapterId,
        detail,
        run: (client) => client.beats("moveChapter", {chapterId, volumeIndex: volIdx, beforeChapterId: null}),
    });
    if (!outcome.ok) {
        showRefusal(outcome.reason);
        return false;
    }
    sel.value = {kind: "chapter", id: chapterId};
    detail.after = snapshotScrolls(sel.value);
    void nextTick(() => revealChapter(chapterId));
    return true;
}

async function removeChapter(chapterId: string): Promise<boolean> {
    if (!guardWritable()) return false;
    const chs = data.value.chapters;
    const i = chs.findIndex((c) => c.id === chapterId);
    const nextCh = chs[i + 1] ?? chs[i - 1] ?? null;
    const before = snapshotScrolls();
    const detail: UndoSnapDetail = {before, after: before};
    const outcome = await store.deleteChapterPaired(chapterId, "chapter-arrange", detail);
    if (!outcome.ok) {
        showRefusal(outcome.reason);
        return false;
    }
    sel.value = nextCh ? {kind: "chapter", id: nextCh.id} : null;
    detail.after = snapshotScrolls(sel.value);
    focusSelSoon();
    return true;
}

async function moveVolumeStep(volumeId: string, beforeVolumeId: string | null): Promise<boolean> {
    if (!guardWritable()) return false;
    const volIdx = volumeIndexOf(volumeId);
    if (volIdx === null) return false;
    const beforeIdx = volumeIndexOf(beforeVolumeId);
    const outcome = await store.runBinderWrite({
        label: bt("reorderVolumes"),
        origin: "chapter-arrange",
        run: (client) => client.beats("moveVolume", {volumeIndex: volIdx, beforeVolumeIndex: beforeIdx}),
    });
    if (!outcome.ok) {
        showRefusal(outcome.reason);
        return false;
    }
    return true;
}

async function removeVolume(volumeId: string): Promise<boolean> {
    if (!guardWritable()) return false;
    const volIdx = volumeIndexOf(volumeId);
    if (volIdx === null) return false;
    const outcome = await store.runBinderWrite({
        label: bt("deleteVolume"),
        origin: "chapter-arrange",
        run: (client) => client.beats("deleteVolume", {volumeIndex: volIdx}),
    });
    if (!outcome.ok) {
        showRefusal(outcome.reason);
        return false;
    }
    return true;
}

function onTellCardUntold(payload: {beatId: string; card: TellCard}) {
    const chId = payload.card.chapterId;
    const lastRow = payload.card.rows[payload.card.rows.length - 1];
    const seq = (data.value.cards.get(chId) ?? []).flatMap((c) => c.rows.map((r) => r.telling.id));
    const idxLast = lastRow ? seq.indexOf(lastRow.telling.id) : -1;
    const beforeId = idxLast >= 0 && idxLast + 1 < seq.length ? seq[idxLast + 1]! : null;
    void tellAt(payload.beatId, {chapterId: chId, beforeId}, {perspectiveId: payload.card.perspectiveId});
}

// ---------------------------------------------------------------------------
// 跳转（带返回栈）
// ---------------------------------------------------------------------------

function onDockJump(item: CausalDockItem) {
    pushReturn();
    if (item.told && item.tellingId) {
        selectAndReveal({kind: "telling", id: item.tellingId}, true, true);
    } else {
        sideOpen.value = true;
        sel.value = {kind: "pool", id: item.beatId};
        withSide((side) => {
            side.scrollTo(item.beatId);
            side.focusRow(item.beatId);
        });
    }
}

function onContinueJump(link: CrossChapterLink) {
    pushReturn();
    selectAndReveal({kind: "telling", id: link.targetTellingId}, true, true);
}

function goElsewhere(tellingId: string) {
    const d = decor.value.rows.get(tellingId);
    if (!d || d.others.length === 0) return;
    const here = data.value.readIndex.get(tellingId) ?? 0;
    const next = d.others.find((t) => (data.value.readIndex.get(t.id) ?? 0) > here) ?? d.others[0]!;
    pushReturn();
    selectAndReveal({kind: "telling", id: next.id}, true, true);
}

function onPovJump(pov: PovSummary) {
    if (!pov.firstTellingId) return;
    pushReturn();
    selectAndReveal({kind: "telling", id: pov.firstTellingId}, true, true);
}

// ---------------------------------------------------------------------------
// 统一拖动会话 + FLIP 实时让位 + 静止 Alt 切换
// ---------------------------------------------------------------------------

function textsOf(ids: readonly string[], pool: boolean): string[] {
    if (pool) return [idx.value.beatById.get(ids[0]!)?.text ?? ""];
    return ids.map((id) => idx.value.beatById.get(data.value.tellingById.get(id)?.beatId ?? "")?.text ?? "");
}

function dragSourceAt(target: Element): DragSrc | null {
    if (renaming.value || target.closest("button, input, textarea, [role='menu'], [role='separator'], [data-ba-nodrag]")) return null;
    const row = target.closest<HTMLElement>("[data-ba-row]");
    const head = row ? null : target.closest<HTMLElement>("[data-ba-card-head]");
    const pool = row || head ? null : target.closest<HTMLElement>("[data-ba-pool-row]");
    const el = row ?? head ?? pool;
    if (!el) return null;
    const id = row?.dataset.baRow ?? head?.dataset.baCardFirst ?? pool?.dataset.baPoolRow ?? "";
    if (!id || isGhost(id)) return null;
    const card = Boolean(head);
    const ids = pool ? [id] : card ? rowsOfCard(id) : [id];
    const preferredPov = pool?.dataset.baCardUntoldPov || undefined;
    const box = card ? (el.closest<HTMLElement>("[data-ba-card]") ?? el).getBoundingClientRect() : el.getBoundingClientRect();
    return {kind: pool ? "pool" : "rows", ids, card, texts: textsOf(ids, Boolean(pool)), preferredPov, w: Math.min(box.width, 304), h: box.height};
}

let grab = {x: 18, y: 12};
let lastPointer = {x: 0, y: 0};
let lastFlipKey = "";
let pendingFlip: Map<string, number> | null = null;

function captureFlipRects(chapters: ReadonlySet<string>) {
    if (isLanes.value || motionMs() === 0 || chapters.size === 0) return;
    const map = new Map<string, number>();
    const root = rootRef.value;
    if (!root) return;
    for (const chId of chapters) {
        const scope = root.querySelector<HTMLElement>(`[data-ba-chapter-col="${CSS.escape(chId)}"], [data-ba-v-chapter="${CSS.escape(chId)}"]`);
        if (!scope) continue;
        scope.querySelectorAll<HTMLElement>("[data-ba-row]").forEach((el) => {
            const id = el.dataset.baRow;
            if (id && !isGhost(id)) map.set(id, el.getBoundingClientRect().top);
        });
    }
    if (map.size > 0) pendingFlip = map;
}

function playFlip(before: Map<string, number>) {
    const ms = motionMs();
    const root = rootRef.value;
    if (!root || ms === 0) return;
    const moved: {el: HTMLElement; dy: number}[] = [];
    for (const [id, oldTop] of before) {
        if (holeIds.value.has(id)) continue;
        const el = root.querySelector<HTMLElement>(`[data-ba-row="${CSS.escape(id)}"]`);
        if (!el) continue;
        const dy = oldTop - el.getBoundingClientRect().top;
        if (Math.abs(dy) >= 2 && Math.abs(dy) < 520) moved.push({el, dy});
    }
    if (moved.length === 0) return;
    for (const m of moved) {
        m.el.style.transition = "none";
        m.el.style.transform = `translateY(${m.dy}px)`;
    }
    // 单次强制回流让初始偏移生效，随后平滑过渡到新位置
    void root.offsetHeight;
    for (const m of moved) {
        m.el.style.transition = `transform ${ms}ms var(--ease-layout, cubic-bezier(0.22, 1, 0.36, 1))`;
        m.el.style.transform = "";
    }
    setTimeout(() => {
        for (const m of moved) {
            m.el.style.transition = "";
            m.el.style.transform = "";
        }
    }, ms + 40);
}

function touchedChaptersFor(src: DragSrc, curDrop: DragDrop | null, nextDrop: DragDrop | null): Set<string> {
    const out = new Set<string>();
    if (src.kind === "rows") {
        for (const id of src.ids) {
            const c = data.value.tellingById.get(id)?.chapterId;
            if (c) out.add(c);
        }
    }
    if (curDrop?.kind === "tell") out.add(curDrop.chapterId);
    if (nextDrop?.kind === "tell") out.add(nextDrop.chapterId);
    return out;
}

/** 影子的坐标原点：平时是根；侧栏在右岛里时影子要跨过根的边，挂在 body 上按视口算。 */
function ghostOrigin(): {readonly left: number; readonly top: number} | null {
    return sideHosted.value ? {left: 0, top: 0} : (rootRef.value?.getBoundingClientRect() ?? null);
}

function placeGhost(p: {x: number; y: number}) {
    const g = ghostRef.value;
    const root = ghostOrigin();
    if (!g || !root) return;
    g.style.transform = `translate3d(${Math.round(p.x - root.left - grab.x)}px, ${Math.round(p.y - root.top - grab.y)}px, 0)`;
}

function dragActivate(source: DragSrc, keyboard: boolean, at: {readonly pressed: {x: number; y: number}; readonly point: {x: number; y: number}} | null): boolean {
    if (keyboard || !at) return false;
    closeTransient();
    const el =
        source.kind === "pool"
            ? sideRoot()?.querySelector<HTMLElement>(`[data-ba-pool-row="${CSS.escape(source.ids[0]!)}"]`)
            : rootRef.value?.querySelector<HTMLElement>(source.card ? `[data-ba-card="${CSS.escape(data.value.cardOf.get(source.ids[0]!)?.key ?? "")}"]` : `[data-ba-row="${CSS.escape(source.ids[0]!)}"]`);
    const r = el?.getBoundingClientRect();
    grab = r ? {x: Math.min(at.pressed.x - r.left, 280), y: Math.max(8, Math.min(at.pressed.y - r.top, 44))} : {x: 20, y: 12};
    dragOrigin = snapshotScrolls();
    lastPointer = at.point;
    lastFlipKey = "";
    startModifierWatch();
    void nextTick(() => placeGhost(at.point));
    return true;
}

function hoveredChapterIdAt(p: {x: number; y: number}): string | null {
    const root = rootRef.value;
    if (!root) return null;
    const selAttr = dir.value === "horizontal" ? "[data-ba-chapter-col]" : "[data-ba-v-chapter]";
    const cols = root.querySelectorAll<HTMLElement>(selAttr);
    let bestId: string | null = null;
    let bestDist = Infinity;
    cols.forEach((el) => {
        const r = el.getBoundingClientRect();
        const id = dir.value === "horizontal" ? el.dataset.baChapterCol : el.dataset.baVChapter;
        if (!id) return;
        if (p.x >= r.left && p.x <= r.right && p.y >= r.top && p.y <= r.bottom) {
            bestId = id;
            bestDist = 0;
            return;
        }
        // 列间缝隙里容忍 28px 吸向最近一列，避免拖动经过列缝时预览闪烁
        if (dir.value === "horizontal" && p.y >= r.top - 12 && p.y <= r.bottom + 12) {
            const dx = p.x < r.left ? r.left - p.x : p.x - r.right;
            if (dx < 28 && dx < bestDist) {
                bestDist = dx;
                bestId = id;
            }
        }
    });
    return bestId;
}

function judgeDrop(src: DragSrc, p: {x: number; y: number}, top: Element | null): DragDrop | null {
    // 落到侧栏“还没讲的拍”是不讲了（仅画布上的行/卡；按住 Alt 再讲一次时不进侧栏）
    if (src.kind === "rows" && !altHeld.value) {
        const poolEl = sideRoot()?.querySelector<HTMLElement>("[data-ba-pool]");
        const pr = poolEl?.getBoundingClientRect();
        if (top?.closest("[data-ba-pool]") || (pr && p.x >= pr.left && p.x <= pr.right && p.y >= pr.top && p.y <= pr.bottom)) {
            return {kind: "untell"};
        }
    }
    const canvas = canvasRef.value?.getBoundingClientRect();
    if (!canvas || p.x < canvas.left || p.x > canvas.right || p.y < canvas.top || p.y > canvas.bottom) return null;

    // 横向多视角：按纵坐标锁定目标视角道，再按横坐标锁定目标章与插入位（落到别的道即改视角）
    if (isLanes.value) {
        const root = rootRef.value;
        if (!root) return null;
        const heads = [...root.querySelectorAll<HTMLElement>("[data-ba-lane-head]")];
        if (heads.length === 0) return null;
        let targetHead: HTMLElement | null = null;
        let bestY = Infinity;
        for (const h of heads) {
            const r = h.getBoundingClientRect();
            if (p.y >= r.top && p.y <= r.bottom) {
                targetHead = h;
                bestY = 0;
                break;
            }
            const dy = p.y < r.top ? r.top - p.y : p.y - r.bottom;
            if (dy < 24 && dy < bestY) {
                bestY = dy;
                targetHead = h;
            }
        }
        if (!targetHead) return null;
        const laneIdx = Number(targetHead.dataset.baLaneIndex);
        if (Number.isNaN(laneIdx)) return null;
        if (p.x < targetHead.getBoundingClientRect().right) return null;

        const slots = [...root.querySelectorAll<HTMLElement>(`[data-ba-lane-slot][data-ba-lane-index="${laneIdx}"]`)]
            .map((el) => ({el, rect: el.getBoundingClientRect()}))
            .sort((a, b) => a.rect.left - b.rect.left);
        if (slots.length === 0) return null;

        const chBounds = new Map<string, {left: number; right: number; slots: typeof slots}>();
        for (const s of slots) {
            const cid = s.el.dataset.baLaneChapter;
            if (!cid) continue;
            const cur = chBounds.get(cid);
            if (!cur) chBounds.set(cid, {left: s.rect.left, right: s.rect.right, slots: [s]});
            else {
                cur.left = Math.min(cur.left, s.rect.left);
                cur.right = Math.max(cur.right, s.rect.right);
                cur.slots.push(s);
            }
        }
        let chId: string | null = null;
        let bestX = Infinity;
        for (const [cid, b] of chBounds) {
            if (p.x >= b.left && p.x <= b.right) {
                chId = cid;
                bestX = 0;
                break;
            }
            const dx = p.x < b.left ? b.left - p.x : p.x - b.right;
            if (dx < 24 && dx < bestX) {
                bestX = dx;
                chId = cid;
            }
        }
        if (!chId) return null;

        const chSlots = chBounds.get(chId)!.slots;
        const hitSlot = chSlots.find((s) => p.x >= s.rect.left && p.x <= s.rect.right) ?? chSlots[0]!;
        const rawPov = hitSlot.el.dataset.baLanePov ?? targetHead.dataset.baLanePov ?? "";
        const perspectiveId = rawPov === UNSET_POV_ID ? "" : rawPov || undefined;

        const exclude = new Set<string>([...holeIds.value, ...(src.kind === "rows" && !altHeld.value ? src.ids : [])]);
        const cardsInCh = shownData.value.cards.get(chId) ?? [];
        for (const s of chSlots) {
            const slotKey = s.el.dataset.baLaneSlot ?? "";
            const card = cardsInCh.find((c) => c.key === slotKey);
            if (!card) continue;
            if (card.rows.every((r) => exclude.has(r.telling.id))) continue;
            const midX = (s.rect.left + s.rect.right) / 2;
            if (p.x < midX) {
                const firstReal = card.rows.find((row) => !exclude.has(row.telling.id));
                if (firstReal) return {kind: "tell", chapterId: chId, beforeId: firstReal.telling.id, perspectiveId};
            }
        }
        return {kind: "tell", chapterId: chId, beforeId: null, perspectiveId};
    }

    const chId = hoveredChapterIdAt(p);
    if (!chId) return null;

    const scope = rootRef.value?.querySelector<HTMLElement>(dir.value === "horizontal" ? `[data-ba-col-body="${CSS.escape(chId)}"]` : `[data-ba-v-chapter="${CSS.escape(chId)}"]`);
    if (!scope) return {kind: "tell", chapterId: chId, beforeId: null};

    const exclude = new Set<string>([...holeIds.value, ...(src.kind === "rows" && !altHeld.value ? src.ids : [])]);

    if (src.card) {
        // 整卡拖动只落在卡与卡之间，跳过自身空位卡，避免来回抖动
        const cardEls = scope.querySelectorAll<HTMLElement>("[data-ba-card]");
        for (const cel of cardEls) {
            const key = cel.dataset.baCard;
            if (!key) continue;
            const card = shownData.value.cards.get(chId)?.find((c) => c.key === key);
            if (!card) continue;
            if (card.rows.every((r) => exclude.has(r.telling.id))) continue;
            const r = cel.getBoundingClientRect();
            if (p.y < (r.top + r.bottom) / 2) {
                const firstReal = card.rows.find((row) => !exclude.has(row.telling.id));
                if (firstReal) return {kind: "tell", chapterId: chId, beforeId: firstReal.telling.id};
            }
        }
        return {kind: "tell", chapterId: chId, beforeId: null};
    }

    // 单行 / 侧栏拍拖动：对照非空位行的中线判定插入点（不抖动）
    const rowEls = scope.querySelectorAll<HTMLElement>("[data-ba-row]");
    for (const rel of rowEls) {
        const id = rel.dataset.baRow;
        if (!id || exclude.has(id)) continue;
        const r = rel.getBoundingClientRect();
        if (p.y < (r.top + r.bottom) / 2) return {kind: "tell", chapterId: chId, beforeId: id};
    }
    return {kind: "tell", chapterId: chId, beforeId: null};
}

function dragResolve(src: DragSrc, p: {x: number; y: number}, top: Element | null): DragDrop | null {
    lastPointer = p;
    const curDrop = dragState.value?.drop ?? null;
    const nextDrop = judgeDrop(src, p, top);
    const nextKey = `${nextDrop ? (nextDrop.kind === "untell" ? "untell" : `${nextDrop.chapterId}:${nextDrop.beforeId ?? ""}:${nextDrop.perspectiveId ?? ""}`) : "none"}|${altHeld.value ? "1" : "0"}`;
    if (nextKey !== lastFlipKey) {
        lastFlipKey = nextKey;
        captureFlipRects(touchedChaptersFor(src, curDrop, nextDrop));
    }
    placeGhost(p);
    return nextDrop;
}

function dragCommit(src: DragSrc, drop: DragDrop) {
    try {
        const mode = dragMode(src, drop, altHeld.value);
        if (drop.kind === "untell") {
            if (mode === "untell") untell(src.ids);
            return;
        }
        if (mode === "tell") {
            tellAt(src.ids[0]!, drop, {perspectiveId: drop.perspectiveId ?? src.preferredPov});
        } else if (mode === "retell") {
            retellTo(src.ids, drop, src.card, drop.perspectiveId);
        } else if (mode === "move") {
            const res = moveTellings(beatState.value, src.ids, drop, drop.perspectiveId !== undefined ? {perspectiveId: drop.perspectiveId} : undefined);
            if (!res.ok && (res.reason === bt("sameAsBefore") || res.reason === bt("alreadyHere"))) return;
            moveTo(src.ids, drop, src.card, drop.perspectiveId);
        }
    } finally {
        dragOrigin = null;
        altHeld.value = false;
    }
}

let suppressBlankClick = false;
function dragEnded(committed: boolean, src: DragSrc) {
    // 注意：nb-layout 收场先调 onActiveChange(false) 与 onEnd，后调 commit；所以已提交时保留 dragOrigin 与 altHeld 给 commit！
    if (!committed) {
        dragOrigin = null;
        altHeld.value = false;
    }
    suppressBlankClick = true;
    setTimeout(() => {
        suppressBlankClick = false;
    }, 0);
    ghostSettle.value = {src};
    focusSelSoon();
    void nextTick(() => {
        const g = ghostRef.value;
        const root = ghostOrigin();
        const target = committed
            ? sel.value && (sel.value.kind === "telling" || sel.value.kind === "card")
                ? rowEl(sel.value.id)
                : null
            : src.kind === "pool"
              ? sideRoot()?.querySelector<HTMLElement>(`[data-ba-pool-row="${CSS.escape(src.ids[0]!)}"]`)
              : rowEl(src.ids[0]!);
        const r = target?.getBoundingClientRect();
        const ms = motionMs();
        if (!g || !root || !r || ms === 0) {
            ghostSettle.value = null;
            return;
        }
        g.style.transition = `transform ${ms}ms var(--ease-layout, cubic-bezier(0.22, 1, 0.36, 1)), opacity ${ms}ms var(--ease-layout, ease)`;
        g.style.transform = `translate3d(${Math.round(r.left - root.left)}px, ${Math.round(r.top - root.top)}px, 0)`;
        g.style.opacity = "0";
        setTimeout(() => {
            ghostSettle.value = null;
        }, ms + 30);
    });
}

const dragOptions = () => ({
    sourceAt: dragSourceAt,
    activate: dragActivate,
    commitsUnderPointer: () => true,
    resolve: (q: DragQuery<DragSrc, never>) => dragResolve(q.source, q.point, q.top),
    actionKey: (d: DragDrop) => (d.kind === "untell" ? "untell" : `tell:${d.chapterId}:${d.beforeId ?? ""}:${d.perspectiveId ?? ""}`),
    commit: (drop: DragDrop, source: DragSrc) => dragCommit(source, drop),
    onActiveChange: (active: boolean) => {
        dragActive.value = active;
        if (!active) stopModifierWatch();
    },
    onEnd: (end: DragEnd, last: DragState<DragSrc, DragDrop>) => dragEnded(end.kind === "committed", last.source),
    autoScroll: {
        edgePx: 54,
        maxStepPx: 22,
        containers: ({point}) => {
            const list: HTMLElement[] = [];
            const sc = scrollRef.value;
            const c = canvasRef.value?.getBoundingClientRect();
            if (sc && c && point.x >= c.left && point.x <= c.right && point.y >= c.top && point.y <= c.bottom) {
                list.push(sc);
                if (dir.value === "horizontal") {
                    const chId = hoveredChapterIdAt(point);
                    const colBody = chId ? rootRef.value?.querySelector<HTMLElement>(`[data-ba-col-body="${CSS.escape(chId)}"]`) : null;
                    if (colBody) list.push(colBody);
                }
            }
            return list;
        },
    },
} satisfies Omit<DragSessionOptions<DragSrc, DragDrop, never>, "root">);
const canvasDrag = useDragSession<DragSrc, DragDrop>(rootRef, dragOptions);
/** 会话只认根里面的来源；侧栏在右岛里时不在根里，给它单独一场，判定与提交是同一套。两场不会同时在拖。 */
const islandDrag = useDragSession<DragSrc, DragDrop>(islandSideRef, dragOptions);
const dragState = computed(() => canvasDrag.state.value ?? islandDrag.state.value);

const previewSig = computed(() => {
    const d = drag.value;
    if (!d) return "";
    const dropStr = d.drop ? (d.drop.kind === "untell" ? "untell" : `${d.drop.chapterId}:${d.drop.beforeId ?? ""}:${d.drop.perspectiveId ?? ""}`) : "none";
    return `${dropStr}|${altHeld.value ? "1" : "0"}`;
});
watch(
    previewSig,
    () => {
        const snap = pendingFlip;
        pendingFlip = null;
        if (snap) void nextTick(() => playFlip(snap));
    },
    {flush: "post"},
);

let watchingMod = false;
function onModifierEvent(ev: KeyboardEvent | PointerEvent) {
    const nextAlt = ev.altKey || ev.ctrlKey;
    if (nextAlt !== altHeld.value) {
        const s = dragState.value;
        if (s) captureFlipRects(touchedChaptersFor(s.source, s.drop, s.drop));
        altHeld.value = nextAlt;
    }
}
function startModifierWatch() {
    if (watchingMod) return;
    watchingMod = true;
    window.addEventListener("keydown", onModifierEvent, true);
    window.addEventListener("keyup", onModifierEvent, true);
    window.addEventListener("pointermove", onModifierEvent, true);
}
function stopModifierWatch() {
    if (!watchingMod) return;
    watchingMod = false;
    window.removeEventListener("keydown", onModifierEvent, true);
    window.removeEventListener("keyup", onModifierEvent, true);
    window.removeEventListener("pointermove", onModifierEvent, true);
}

const dragKind = computed<DragMode | null>(() => {
    const d = drag.value;
    return d ? dragMode(d.src, d.drop, altHeld.value) : null;
});

const dragLabel = computed(() => {
    const d = drag.value;
    if (!d) return "";
    const p = preview.value;
    if (p?.refusal) return p.refusal;
    const mode = dragMode(d.src, d.drop, altHeld.value);
    if (!d.drop) return d.src.kind === "rows" ? (altHeld.value ? bt("tellAgainDragIntoAChapter") : bt("dragIntoAChapterOrBack")) : bt("dragIntoAChapterToTell");
    if (d.drop.kind === "untell") return mode === "untell" ? (d.src.ids.length > 1 ? bt("untellTellings", {count: d.src.ids.length}) : bt("untellBackToUntoldBeats")) : "";
    const where = idx.value.chapterById.get(d.drop.chapterId)?.label ?? "";
    const targetPovId = d.drop.perspectiveId;
    const targetPovName = targetPovId !== undefined ? (targetPovId ? (idx.value.perspectiveById.get(targetPovId)?.name ?? targetPovId) : bt("noPov")) : null;
    const changingPov =
        targetPovId !== undefined && d.src.kind === "rows" && d.src.ids.some((id) => data.value.tellingById.get(id)?.perspectiveId !== targetPovId);
    if (mode === "tell") return targetPovName && isLanes.value ? bt("tellIn", {where, targetPovName}) : bt("tellIn2", {where});
    if (mode === "retell") return changingPov && targetPovName ? bt("tellAgain2", {where, targetPovName}) : bt("tellAgain3", {where});
    if (p && p.holes.size > 0 && p.state === beatState.value) return bt("putItBack");
    const fromCh = data.value.tellingById.get(d.src.ids[0]!)?.chapterId;
    if (changingPov && targetPovName) {
        return fromCh === d.drop.chapterId ? bt("changePovTo2", {targetPovName}) : bt("moveToChangeTo", {where, targetPovName});
    }
    return fromCh === d.drop.chapterId ? bt("reorderIn", {where}) : bt("moveTo", {where});
});

// ---------------------------------------------------------------------------
// 键盘导航与快捷键
// ---------------------------------------------------------------------------

type NavItem = {readonly kind: "chapter" | "card" | "telling"; readonly id: string; readonly chapterId: string};
const navItems = computed<NavItem[]>(() => {
    const D = data.value;
    const out: NavItem[] = [];
    for (const c of D.chapters) {
        out.push({kind: "chapter", id: c.id, chapterId: c.id});
        for (const card of D.cards.get(c.id) ?? []) {
            if (card.sceneId) out.push({kind: "card", id: card.rows[0]!.telling.id, chapterId: c.id});
            for (const r of card.rows) out.push({kind: "telling", id: r.telling.id, chapterId: c.id});
        }
    }
    return out;
});

const canvasTabStop = computed<{readonly kind: "chapter" | "card" | "telling"; readonly id: string} | null>(() => {
    const s = sel.value;
    if (s && (s.kind === "chapter" || s.kind === "card" || s.kind === "telling")) {
        if (s.kind === "card") {
            const first = data.value.cardOf.get(s.id)?.rows[0]?.telling.id;
            if (first) return {kind: "card", id: first};
        }
        return s;
    }
    const first = navItems.value[0];
    return first ? {kind: first.kind, id: first.id} : null;
});

function rowEl(id: string): HTMLElement | null {
    const root = rootRef.value;
    if (!root) return null;
    const direct = root.querySelector<HTMLElement>(`[data-ba-row="${CSS.escape(id)}"]`);
    if (direct) return direct;
    const cardKey = data.value.cardOf.get(id)?.key;
    return cardKey ? root.querySelector<HTMLElement>(`[data-ba-card-head="${CSS.escape(cardKey)}"], [data-ba-card="${CSS.escape(cardKey)}"]`) : null;
}

function selEl(s: Sel): HTMLElement | null {
    const root = rootRef.value;
    if (!root || !s) return null;
    if (s.kind === "telling") return rowEl(s.id);
    if (s.kind === "card") return root.querySelector<HTMLElement>(`[data-ba-card-head="${CSS.escape(data.value.cardOf.get(s.id)?.key ?? s.id)}"]`);
    if (s.kind === "chapter") return root.querySelector<HTMLElement>(`[data-ba-chapter-head="${CSS.escape(s.id)}"]`);
    if (s.kind === "volume") return root.querySelector<HTMLElement>(`[data-ba-volume-head="${CSS.escape(s.id)}"]`);
    return null;
}

let focusToken = 0;
function focusSelSoon() {
    const token = (focusToken += 1);
    void nextTick(() => focusSelStep(token));
}
function focusSelStep(token: number) {
    let tries = 0;
    const step = () => {
        if (token !== focusToken) return;
        const s = sel.value;
        if (s?.kind === "pool") {
            sideRef.value?.focusRow(s.id);
            return;
        }
        const el = selEl(s);
        if (el) {
            el.focus({preventScroll: true});
            return;
        }
        if (tries === 0 && !rootRef.value?.contains(document.activeElement)) {
            scrollRef.value?.focus({preventScroll: true});
        }
        if (!s) return;
        if ((tries += 1) < 40) requestAnimationFrame(step);
    };
    step();
}

function isTypingTarget(el: EventTarget | null): boolean {
    if (!(el instanceof HTMLElement)) return false;
    return Boolean(el.closest("input, textarea, [contenteditable='true'], [role='combobox']"));
}

function moveTellingByStep(delta: -1 | 1) {
    const s = sel.value;
    if (!s || (s.kind !== "telling" && s.kind !== "card")) return;
    const ids = s.kind === "card" ? rowsOfCard(s.id) : [s.id];
    const t = data.value.tellingById.get(ids[0]!);
    if (!t) return;
    const chCards = data.value.cards.get(t.chapterId) ?? [];
    if (s.kind === "card") {
        const ci = chCards.findIndex((c) => c.rows[0]?.telling.id === ids[0]);
        if (ci < 0) return;
        const targetIdx = ci + delta;
        if (targetIdx < 0 || targetIdx >= chCards.length) return;
        const beforeId = delta < 0 ? chCards[targetIdx]!.rows[0]!.telling.id : (chCards[targetIdx + 1]?.rows[0]?.telling.id ?? null);
        moveTo(ids, {chapterId: t.chapterId, beforeId}, true);
        focusSelSoon();
        return;
    }
    const seq = chCards.flatMap((c) => c.rows.map((r) => r.telling.id));
    const ri = seq.indexOf(ids[0]!);
    if (ri < 0) return;
    const targetIdx = ri + delta;
    if (targetIdx < 0 || targetIdx >= seq.length) return;
    const beforeId = delta < 0 ? seq[targetIdx]! : (seq[targetIdx + 1] ?? null);
    moveTo(ids, {chapterId: t.chapterId, beforeId}, false);
    focusSelSoon();
}

function moveTellingAcrossChapter(delta: -1 | 1) {
    const s = sel.value;
    if (!s || (s.kind !== "telling" && s.kind !== "card")) return;
    const ids = s.kind === "card" ? rowsOfCard(s.id) : [s.id];
    const t = data.value.tellingById.get(ids[0]!);
    if (!t) return;
    const chs = data.value.chapters;
    const ci = chs.findIndex((c) => c.id === t.chapterId);
    const targetCh = chs[ci + delta];
    if (!targetCh) return;
    moveTo(ids, {chapterId: targetCh.id, beforeId: null}, s.kind === "card");
    focusSelSoon();
}

function cycleRegion(reverse: boolean) {
    const root = rootRef.value;
    if (!root) return;
    const regions: HTMLElement[] = [];
    const head = root.querySelector<HTMLElement>("[data-ba-region='head']");
    const canvas = root.querySelector<HTMLElement>("[data-ba-region='canvas']");
    const ruler = hasChapters.value ? root.querySelector<HTMLElement>("[data-ba-region='ruler']") : null;
    const side = sideOpen.value ? (sideRoot()?.querySelector<HTMLElement>("[data-ba-region='side']") ?? null) : null;
    if (head) regions.push(head);
    if (canvas) regions.push(canvas);
    if (ruler) regions.push(ruler);
    if (side) regions.push(side);
    if (regions.length === 0) return;
    const cur = regions.findIndex((r) => r.contains(document.activeElement));
    const next = regions[(cur + (reverse ? -1 : 1) + regions.length) % regions.length]!;
    if (next === side) {
        sideRef.value?.focusRow(sel.value?.kind === "pool" ? sel.value.id : null);
    } else if (next === ruler) {
        ruler.querySelector<HTMLElement>("[data-ba-ruler-track]")?.focus({preventScroll: true});
    } else if (next === canvas) {
        if (sel.value && sel.value.kind !== "pool") focusSelSoon();
        else if (navItems.value[0]) selectAndReveal({kind: navItems.value[0].kind, id: navItems.value[0].id}, true);
        else scrollRef.value?.focus({preventScroll: true});
    } else {
        const btn = next.querySelector<HTMLElement>("button:not([disabled]), [tabindex='0']");
        btn?.focus({preventScroll: true});
    }
}

function onRootKeydown(e: KeyboardEvent) {
    if (e.key !== "Shift" && e.key !== "Control" && e.key !== "Alt" && e.key !== "Meta" && !isTypingTarget(e.target)) {
        kbdMode.value = true;
    }
    if (e.key === "F6") {
        e.preventDefault();
        cycleRegion(e.shiftKey);
        return;
    }
    const mod = e.ctrlKey || e.metaKey;
    if (mod && !e.altKey && (e.key === "z" || e.key === "Z")) {
        if (isTypingTarget(e.target)) return;
        e.preventDefault();
        if (e.shiftKey) doRedo();
        else doUndo();
        return;
    }
    if (mod && !e.altKey && (e.key === "y" || e.key === "Y")) {
        if (isTypingTarget(e.target)) return;
        e.preventDefault();
        doRedo();
        return;
    }
    if (mod && !e.altKey && (e.key === "g" || e.key === "G")) {
        e.preventDefault();
        if (hasChapters.value) openPick("jump", []);
        return;
    }
    if (e.key === "Escape") {
        if (renaming.value) {
            e.preventDefault();
            cancelRename();
            return;
        }
        if (povEditOpen.value) {
            e.preventDefault();
            closePovEdit();
            return;
        }
        if (editOpen.value) {
            e.preventDefault();
            closeEdit();
            return;
        }
        if (legendOpen.value) {
            e.preventDefault();
            legendOpen.value = false;
            return;
        }
        if (viewPopoverOpen.value) {
            e.preventDefault();
            viewPopoverOpen.value = false;
            return;
        }
        if (causalDock.value) {
            e.preventDefault();
            dockDismissed.value = true;
            return;
        }
        if (pinnedPovId.value !== null) {
            e.preventDefault();
            pinnedPovId.value = null;
            return;
        }
        if (sel.value !== null) {
            e.preventDefault();
            sel.value = null;
            kbdMode.value = false;
            store.select(null, surfaceId, null);
        }
        return;
    }

    // 子控件已处理、或改名/输入框/弹窗/侧栏聚焦时不抢单键快捷键
    if (e.defaultPrevented) return;
    if (isTypingTarget(e.target) || renaming.value || editOpen.value || povEditOpen.value || chapterPick.value || colAddChapterId.value || ctxMenu.value) return;
    if (sideRoot()?.querySelector("[data-ba-region='side']")?.contains(e.target as Node)) return;

    if (e.key === "?" || (e.key === "/" && e.shiftKey)) {
        e.preventDefault();
        legendOpen.value = !legendOpen.value;
        return;
    }

    const s = sel.value;
    // Alt + 方向键：挪讲述或调章序
    if (e.altKey && !mod && (e.key === "ArrowUp" || e.key === "ArrowDown" || e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        e.preventDefault();
        if (s?.kind === "chapter") {
            if (e.key === "ArrowLeft" || e.key === "ArrowUp") moveChapterStep(s.id, -1);
            else moveChapterStep(s.id, 1);
            return;
        }
        if (s?.kind === "telling" || s?.kind === "card") {
            if (e.key === "ArrowUp") moveTellingByStep(-1);
            else if (e.key === "ArrowDown") moveTellingByStep(1);
            else if (e.key === "ArrowLeft") moveTellingAcrossChapter(-1);
            else if (e.key === "ArrowRight") moveTellingAcrossChapter(1);
        }
        return;
    }

    // 方向键走：上下同章逐项，左右跨章
    if (!e.altKey && !mod && (e.key === "ArrowUp" || e.key === "ArrowDown" || e.key === "ArrowLeft" || e.key === "ArrowRight")) {
        if (!rootRef.value?.querySelector("[data-ba-region='canvas']")?.contains(document.activeElement)) return;
        e.preventDefault();
        const items = navItems.value;
        if (items.length === 0) return;
        if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            const curIdx = items.findIndex((n) => s && n.kind === s.kind && n.id === (s.kind === "card" ? data.value.cardOf.get(s.id)?.rows[0]?.telling.id : s.id));
            const nextIdx = curIdx < 0 ? 0 : Math.max(0, Math.min(items.length - 1, curIdx + (e.key === "ArrowDown" ? 1 : -1)));
            const target = items[nextIdx]!;
            selectAndReveal({kind: target.kind, id: target.id}, true, false);
        } else {
            const chs = data.value.chapters;
            const curCh = selectedChapterId.value;
            const ci = curCh ? chs.findIndex((c) => c.id === curCh) : 0;
            const nextCh = chs[Math.max(0, Math.min(chs.length - 1, ci + (e.key === "ArrowRight" ? 1 : -1)))];
            if (!nextCh) return;
            const firstRow = data.value.cards.get(nextCh.id)?.[0]?.rows[0]?.telling.id;
            if (s?.kind === "chapter" || !firstRow) selectAndReveal({kind: "chapter", id: nextCh.id}, true, false);
            else selectAndReveal({kind: "telling", id: firstRow}, true, false);
        }
        return;
    }

    if (e.altKey || mod) return;

    if (e.key === "Enter") {
        if (s?.kind === "chapter") {
            e.preventDefault();
            startRename("chapter", s.id);
        } else if (s?.kind === "telling" || s?.kind === "card") {
            e.preventDefault();
            openEdit();
        }
        return;
    }
    if (e.key === "F2") {
        const cid = selectedChapterId.value;
        if (cid) {
            e.preventDefault();
            startRename("chapter", cid);
        }
        return;
    }
    if (e.key === "d" || e.key === "D") {
        if (s?.kind === "telling" || s?.kind === "card") {
            e.preventDefault();
            openPick("retell", s.kind === "card" ? rowsOfCard(s.id) : [s.id]);
        }
        return;
    }
    if (e.key === "m" || e.key === "M") {
        if (s?.kind === "telling" || s?.kind === "card") {
            e.preventDefault();
            openPick("move", s.kind === "card" ? rowsOfCard(s.id) : [s.id]);
        }
        return;
    }
    if (e.key === "s" || e.key === "S") {
        if (s?.kind === "telling" || s?.kind === "card") {
            e.preventDefault();
            toggleBreak(s.kind === "card" ? rowsOfCard(s.id)[0]! : s.id);
        }
        return;
    }
    if (e.key === "Delete" || e.key === "Backspace") {
        if (s?.kind === "telling" || s?.kind === "card") {
            e.preventDefault();
            untell(s.kind === "card" ? rowsOfCard(s.id) : [s.id]);
        } else if (s?.kind === "chapter") {
            e.preventDefault();
            removeChapter(s.id);
        }
    }
}

// ---------------------------------------------------------------------------
// 菜单（顶栏新建、行/卡/章/卷/侧栏右键菜单）
// ---------------------------------------------------------------------------

const newMenuItems = computed<DropdownMenuItemData[]>(() => {
    const cur = activeNavChapter.value;
    return [
        {
            id: "chapter",
            label: cur ? bt("newChapterAfter", {label: cur.label}) : bt("createChapter1"),
            iconClass: "i-lucide-file-plus-2",
        },
        {
            id: "volume",
            label: bt("newVolume"),
            iconClass: "i-lucide-library",
        },
    ];
});
function onNewMenuSelect(id: string) {
    if (id === "chapter") newChapterAfterSelected();
    else if (id === "volume") newVolume(null);
}

const ctxMenu = shallowRef<{readonly x: number; readonly y: number; readonly items: ContextMenuItem[]} | null>(null);
function openMenuAt(x: number, y: number, items: ContextMenuItem[]) {
    ctxMenu.value = {x, y, items};
}
function onCtxClose() {
    ctxMenu.value = null;
    // ContextMenu 选中项关闭后焦点偶发落到 body，这里兜底还给选中元素
    setTimeout(() => {
        if (!document.activeElement || document.activeElement === document.body || document.activeElement.closest("[role='menu']")) {
            if (!renaming.value && !chapterPick.value && !colAddChapterId.value && !editOpen.value && !povEditOpen.value) focusSelSoon();
        }
    }, 0);
}

function rowMenu(tellingId: string, asCard: boolean): ContextMenuItem[] {
    const ids = asCard ? rowsOfCard(tellingId) : [tellingId];
    const t = data.value.tellingById.get(ids[0]!);
    const povs = beatState.value.perspectives.slice().sort((a, b) => a.order - b.order);
    const hasEffectiveWritten = ids.some((id) => data.value.tellingById.get(id)?.writtenEffective === true);
    return [
        {label: bt("editThisBeat"), iconClass: "i-lucide-pencil", shortcut: bt("enter"), action: () => openEdit()},
        {separator: true},
        {label: asCard ? bt("moveTheWholeCardTo") : bt("moveTo2"), iconClass: "i-lucide-arrow-right-left", shortcut: "M", disabled: props.readonly, action: () => openPick("move", ids)},
        {label: asCard ? bt("tellTheWholeCardAgainIn") : bt("tellAgainIn"), iconClass: "i-lucide-copy-plus", shortcut: "D", disabled: props.readonly, action: () => openPick("retell", ids)},
        ...(povs.length > 0
            ? [
                  {
                      label: bt("changePov2"),
                      iconClass: "i-lucide-eye",
                      disabled: props.readonly,
                      children: povs.map((p) => ({
                          label: p.name,
                          action: () => void setPerspectiveForTellings(ids, p.id, p.name),
                      })),
                  } satisfies ContextMenuItem,
              ]
            : []),
        {label: t?.breakBefore ? bt("removeTheSceneBreakBeforeIt") : bt("addASceneBreakBeforeIt"), iconClass: "i-lucide-separator-horizontal", shortcut: "S", disabled: props.readonly, action: () => void toggleBreak(ids[0]!)},
        {separator: true},
        {
            label: asCard ? bt("untellThese", {n: ids.length}) : bt("untell"),
            iconClass: "i-lucide-undo-2",
            shortcut: "Del",
            tone: "danger",
            disabled: props.readonly || hasEffectiveWritten,
            title: hasEffectiveWritten ? bt("thisPartIsAlreadyWrittenIn") : "",
            action: () => void untell(ids),
        },
    ];
}

function chapterMenu(chapterId: string): ContextMenuItem[] {
    const D = data.value;
    const ci = D.chapters.findIndex((c) => c.id === chapterId);
    const ch = D.chapters[ci];
    const vols = D.groups.filter((g) => g.volume && g.volume.id !== ch?.volumeId);
    const busyCh = props.readonly || store.pendingChapterOps.value.has(chapterId);
    return [
        {label: bt("tellABeatInThisChapter2"), iconClass: "i-lucide-plus", disabled: busyCh || D.untold.length === 0, action: () => openColAddPick(chapterId)},
        {label: bt("renameChapter"), iconClass: "i-lucide-text-cursor-input", shortcut: "F2", disabled: busyCh, action: () => startRename("chapter", chapterId)},
        {label: bt("addAChapterAfter"), iconClass: "i-lucide-file-plus-2", disabled: props.readonly, action: () => {
            sel.value = {kind: "chapter", id: chapterId};
            newChapterAfterSelected();
        }},
        {separator: true},
        {label: bt("moveBack"), iconClass: "i-lucide-arrow-left", shortcut: "Alt+←", disabled: busyCh || ci <= 0, action: () => void moveChapterStep(chapterId, -1)},
        {label: bt("moveForward"), iconClass: "i-lucide-arrow-right", shortcut: "Alt+→", disabled: busyCh || ci < 0 || ci >= D.chapters.length - 1, action: () => void moveChapterStep(chapterId, 1)},
        ...(vols.length > 0
            ? [
                  {
                      label: bt("moveToAnotherVolume"),
                      iconClass: "i-lucide-folder-input",
                      disabled: busyCh,
                      children: vols.map((v) => ({
                          label: `${v.volume!.label}${v.volume!.title ? ` ${v.volume!.title}` : ""}`,
                          action: () => void moveChapterToVolume(chapterId, v.volume!.id),
                      })),
                  } satisfies ContextMenuItem,
              ]
            : []),
        {separator: true},
        {label: bt("deleteThisChapter"), iconClass: "i-lucide-trash-2", tone: "danger", disabled: busyCh, action: () => void removeChapter(chapterId)},
    ];
}

function volumeMenu(volumeId: string): ContextMenuItem[] {
    const groups = data.value.groups.filter((g) => g.volume);
    const i = groups.findIndex((g) => g.volume!.id === volumeId);
    const g = groups[i];
    return [
        {label: bt("renameVolume"), iconClass: "i-lucide-text-cursor-input", disabled: props.readonly, action: () => startRename("volume", volumeId)},
        {label: bt("addAChapterAtTheEnd"), iconClass: "i-lucide-plus", disabled: props.readonly, action: () => void newChapter(volumeId, null)},
        {label: bt("addAVolumeAfter"), iconClass: "i-lucide-library", disabled: props.readonly, action: () => void newVolume(groups[i + 1]?.volume?.id ?? null)},
        {separator: true},
        {label: bt("moveBack"), iconClass: "i-lucide-arrow-left", disabled: props.readonly || i <= 0, action: () => void moveVolumeStep(volumeId, groups[i - 1]?.volume?.id ?? null)},
        {label: bt("moveForward"), iconClass: "i-lucide-arrow-right", disabled: props.readonly || i < 0 || i >= groups.length - 1, action: () => void moveVolumeStep(volumeId, groups[i + 2]?.volume?.id ?? null)},
        {separator: true},
        {
            label: bt("deleteThisVolume"),
            iconClass: "i-lucide-trash-2",
            tone: "danger",
            disabled: props.readonly || (g?.chapters.length ?? 0) > 0,
            title: (g?.chapters.length ?? 0) > 0 ? bt("thisVolumeStillHasChaptersMove") : "",
            action: () => void removeVolume(volumeId),
        },
    ];
}

function onRowContext(payload: {event: MouseEvent; tellingId: string}) {
    payload.event.preventDefault();
    sel.value = {kind: "telling", id: payload.tellingId};
    openMenuAt(payload.event.clientX, payload.event.clientY, rowMenu(payload.tellingId, false));
}
function onCardContext(payload: {event: MouseEvent; tellingId: string}) {
    payload.event.preventDefault();
    sel.value = {kind: "card", id: payload.tellingId};
    openMenuAt(payload.event.clientX, payload.event.clientY, rowMenu(payload.tellingId, true));
}
function onChapterMenu(ev: MouseEvent, chapterId: string) {
    ev.preventDefault();
    sel.value = {kind: "chapter", id: chapterId};
    const r = (ev.currentTarget as HTMLElement | null)?.getBoundingClientRect();
    openMenuAt(ev.type === "contextmenu" || !r ? ev.clientX : r.left, ev.type === "contextmenu" || !r ? ev.clientY : r.bottom + 4, chapterMenu(chapterId));
}
function onVolumeMenu(ev: MouseEvent, volumeId: string) {
    ev.preventDefault();
    const r = (ev.currentTarget as HTMLElement | null)?.getBoundingClientRect();
    openMenuAt(ev.type === "contextmenu" || !r ? ev.clientX : r.left, ev.type === "contextmenu" || !r ? ev.clientY : r.bottom + 4, volumeMenu(volumeId));
}
function onPoolMenu(beatId: string, x: number, y: number) {
    sel.value = {kind: "pool", id: beatId};
    const spot = currentSpot();
    const ch = spot ? idx.value.chapterById.get(spot.chapterId) : undefined;
    openMenuAt(x, y, [
        {label: ch ? bt("tellIn2", {where: ch.label}) : bt("tellInTheCurrentChapter"), iconClass: "i-lucide-arrow-left-to-line", shortcut: bt("enter"), disabled: !spot, action: () => spot && tellAt(beatId, spot)},
        {label: bt("tellIn3"), iconClass: "i-lucide-list", shortcut: "T", disabled: !hasChapters.value, action: () => openPick("tell", [beatId])},
        {separator: true},
        {label: bt("editThisBeat"), iconClass: "i-lucide-pencil", shortcut: bt("altEnter"), action: () => openEdit()},
    ]);
}

// ---------------------------------------------------------------------------
// 挑一章 QuickPick（跳到、讲进、再讲一次到、挪到）
// ---------------------------------------------------------------------------

type PickMode = "tell" | "retell" | "move" | "jump";
const chapterPick = shallowRef<{readonly mode: PickMode; readonly ids: readonly string[]} | null>(null);
const pickQuery = ref("");
const pickActive = ref<string | null>(null);
const PICK_TITLE: Readonly<Record<PickMode, string>> = {get tell() { return bt("whichChapterToTellItIn"); }, get retell() { return bt("whichChapterToTellItIn2"); }, get move() { return bt("whichChapterToMoveItTo"); }, get jump() { return bt("whichChapterToJumpTo"); }};

const pickItems = computed<QuickPickItem[]>(() => {
    const q = pickQuery.value.trim();
    const D = data.value;
    const from = chapterPick.value?.ids[0] ? D.tellingById.get(chapterPick.value.ids[0])?.chapterId : null;
    return D.groups.flatMap((g) =>
        g.chapters
            .filter((c) => !q || `${c.label}${c.title}${c.order}`.includes(q))
            .map((c) => ({
                id: c.id,
                label: `${c.label}${c.title ? `  ${c.title}` : ""}`,
                category: g.volume ? `${g.volume.label}${g.volume.title ? ` ${g.volume.title}` : ""}` : "",
                description: bt("tellings4", {value: (D.cards.get(c.id) ?? []).reduce((n, card) => n + card.rows.length, 0), value2: c.id === from ? bt("itIsHereNow") : ""}),
            })),
    );
});
watch(pickItems, (list) => {
    if (!list.some((x) => x.id === pickActive.value)) pickActive.value = list[0]?.id ?? null;
});

function openPick(mode: PickMode, ids: readonly string[]) {
    if (!hasChapters.value) return;
    ctxMenu.value = null;
    colAddChapterId.value = null;
    chapterPick.value = {mode, ids};
    pickQuery.value = "";
    const cur = mode === "jump" ? activeNavChapter.value?.id : ids[0] ? data.value.tellingById.get(ids[0])?.chapterId : undefined;
    pickActive.value = cur ?? data.value.chapters[0]?.id ?? null;
}

function acceptPick(chapterId: string) {
    const p = chapterPick.value;
    chapterPick.value = null;
    if (!p) return;
    const at: TellAt = {chapterId, beforeId: null};
    const asCard = sel.value?.kind === "card";
    if (p.mode === "jump") {
        sel.value = {kind: "chapter", id: chapterId};
        scrollToChapter(chapterId, true);
        focusSelSoon();
    } else if (p.mode === "tell") {
        tellAt(p.ids[0]!, at);
    } else if (p.mode === "retell") {
        retellTo(p.ids, at, asCard);
    } else {
        moveTo(p.ids, at, asCard);
    }
    if (p.mode !== "jump") focusSelSoon();
}

// ---------------------------------------------------------------------------
// 列头“+”往这章讲进一拍 QuickPick（从还没讲的拍里挑）
// ---------------------------------------------------------------------------

const colAddChapterId = ref<string | null>(null);
const colAddQuery = ref("");
const colAddActive = ref<string | null>(null);

const colAddTitle = computed(() => {
    const ch = colAddChapterId.value ? idx.value.chapterById.get(colAddChapterId.value) : undefined;
    return ch ? bt("tellABeatIn", {label: ch.label}) : bt("tellABeatInThisChapter");
});

const colAddItems = computed<QuickPickItem[]>(() => {
    const q = colAddQuery.value.trim().toLowerCase();
    const I = idx.value;
    const manyWorlds = new Set(data.value.untold.map((b) => b.worldId)).size > 1;
    return data.value.untold
        .filter((b) => {
            if (!q) return true;
            const sceneTitle = b.sceneId ? (I.sceneById.get(b.sceneId)?.title ?? "") : "";
            const worldName = I.worldById.get(b.worldId)?.name ?? "";
            return `${b.text} ${sceneTitle} ${worldName}`.toLowerCase().includes(q);
        })
        .map((b) => {
            const scene = b.sceneId ? I.sceneById.get(b.sceneId) : undefined;
            const t = timeOf(I, b);
            const descParts = [scene?.title ?? "", t ?? "", b.certainty === "idea" ? bt("idea") : "", b.at === null ? bt("noOrder2") : ""].filter(Boolean);
            return {
                id: b.id,
                label: b.text,
                category: manyWorlds ? (I.worldById.get(b.worldId)?.name ?? "") : "",
                description: descParts.join(" · ") || bt("notInAScene"),
            };
        });
});
watch(colAddItems, (list) => {
    if (!list.some((x) => x.id === colAddActive.value)) colAddActive.value = list[0]?.id ?? null;
});

function openColAddPick(chapterId: string) {
    ctxMenu.value = null;
    chapterPick.value = null;
    colAddChapterId.value = chapterId;
    colAddQuery.value = "";
    colAddActive.value = colAddItems.value[0]?.id ?? null;
}

function acceptColAddPick(beatId: string) {
    const chId = colAddChapterId.value;
    colAddChapterId.value = null;
    if (!chId) return;
    tellAt(beatId, {chapterId: chId, beforeId: null});
}

// ---------------------------------------------------------------------------
// 就地改名（章名与卷名）
// ---------------------------------------------------------------------------

const renaming = shallowRef<{readonly kind: "chapter" | "volume"; readonly id: string; readonly fresh: boolean} | null>(null);
const renameText = ref("");

function startRename(kind: "chapter" | "volume", id: string, fresh = false) {
    ctxMenu.value = null;
    if (!guardWritable()) return;
    if (kind === "chapter" && store.pendingChapterOps.value.has(id)) {
        showRefusal(bt("thisChapterIsBeingSavedPlease"));
        return;
    }
    const cur = kind === "chapter" ? idx.value.chapterById.get(id)?.title : idx.value.volumeById.get(id)?.title;
    renameText.value = cur ?? "";
    renaming.value = {kind, id, fresh};
    if (kind === "chapter") revealChapter(id, false);
    void nextTick(() => {
        const el = rootRef.value?.querySelector<HTMLInputElement>("[data-ba-rename] input, input[data-ba-rename]");
        el?.focus({preventScroll: true});
        el?.select();
    });
}
async function commitRename() {
    const r = renaming.value;
    if (!r) return;
    renaming.value = null;
    const nextTitle = renameText.value.trim();
    const cur = r.kind === "chapter" ? (idx.value.chapterById.get(r.id)?.title ?? "") : (idx.value.volumeById.get(r.id)?.title ?? "");
    if (!nextTitle || nextTitle === cur.trim()) {
        focusSelSoon();
        return;
    }
    if (!guardWritable()) {
        focusSelSoon();
        return;
    }
    if (r.kind === "chapter") {
        const outcome = await store.runBinderWrite({
            label: bt("renameChapter"),
            origin: "chapter-arrange",
            chapterId: r.id,
            run: (client) => client.beats("renameChapter", {chapterId: r.id, title: nextTitle}),
        });
        if (!outcome.ok) showRefusal(outcome.reason);
    } else {
        const volIdx = volumeIndexOf(r.id);
        if (volIdx !== null) {
            const outcome = await store.runBinderWrite({
                label: bt("renameVolume"),
                origin: "chapter-arrange",
                run: (client) => client.beats("renameVolume", {volumeIndex: volIdx, title: nextTitle}),
            });
            if (!outcome.ok) showRefusal(outcome.reason);
        }
    }
    focusSelSoon();
}
function cancelRename() {
    if (!renaming.value) return;
    renaming.value = null;
    focusSelSoon();
}
function onRenameKey(e: KeyboardEvent) {
    if (e.key === "Enter") {
        e.preventDefault();
        commitRename();
    } else if (e.key === "Escape") {
        e.preventDefault();
        cancelRename();
    }
}

function closeTransient() {
    ctxMenu.value = null;
    if (renaming.value) commitRename();
}

// ---------------------------------------------------------------------------
// 编辑一拍窗口（停在 .sba-edit-dock）与编辑视角窗口（浮在页面上，不占画布）：同时只开一个
// ---------------------------------------------------------------------------

const editOpen = computed(() => store.editWindow.value.open && store.editWindow.value.owner === "chapter-arrange");
const povEditOpen = ref(false);
const povEditId = ref<string | null>(null);
const povDeleteRefusal = ref<string | null>(null);
const povSaveError = ref<string | null>(null);
const povMergeOpen = ref(false);

const editRef = ref<InstanceType<typeof StoryBeatNetEdit> | null>(null);
const editFindRef = ref<InstanceType<typeof StoryBeatNetFind> | null>(null);
const editDockId = `ba-edit-dock-${uid}`;
const editBeatId = computed(() => (editOpen.value ? (selectedBeatId.value ?? store.selection.value.beatId) : null));
const editWorldId = computed(() => {
    const bid = editBeatId.value;
    return (bid ? idx.value.beatById.get(bid)?.worldId : null) ?? MAIN_LINE;
});
const editWorldView = computed(() => buildWorldView(idx.value, editWorldId.value));
const editTimes = computed(() => timesOfWorld(idx.value, editWorldId.value));
const dockSide = computed<"right" | "bottom">(() => (canvasW.value >= 980 ? "right" : "bottom"));
const editInset = computed(() =>
    editOpen.value ? (dockSide.value === "right" ? EDIT.w + EDIT.gap * 2 : Math.round(Math.max(240, canvasH.value - rulerTop.value) * 0.52)) : 0,
);
const dockStyle = computed(() =>
    dockSide.value === "right"
        ? {top: `${rulerTop.value}px`, right: `${rulerRight.value}px`, bottom: "0px", width: `${editInset.value}px`}
        : {left: "0px", right: `${rulerRight.value}px`, bottom: "0px", height: `${editInset.value}px`},
);
const stageStyle = computed(() => ({
    marginRight: `${rulerRight.value + (dockSide.value === "right" ? editInset.value : 0)}px`,
    marginTop: `${rulerTop.value}px`,
    marginBottom: `${dockSide.value === "bottom" ? editInset.value : 0}px`,
}));
const editMaxH = computed(() => Math.max(240, (dockSide.value === "right" ? canvasH.value - rulerTop.value : editInset.value) - 2 * EDIT.gap));

type EditPickKind = "cause" | "effect" | "scene" | "after" | "before" | "same";
const editPick = shallowRef<{readonly kind: EditPickKind; readonly beatId: string} | null>(null);
const editPickText = ref("");
const editPickActive = ref<string | null>(null);

const editChecks = computed(() => computeBeatChecks(idx.value, editWorldView.value, editTimes.value));
const editFindIndex = computed(() => buildFindIndex(idx.value, editWorldView.value, editTimes.value, editChecks.value));
const editPickAt = computed<EditPickAt>(() => {
    const p = editPick.value;
    if (!p) return null;
    return p.kind === "cause" || p.kind === "effect" ? p.kind : p.kind === "scene" ? "scene" : "order";
});
const editPickHits = computed(() => {
    const p = editPick.value;
    if (!p) return [] as readonly {readonly id: string; readonly label: string; readonly hint: string}[];
    const index = editFindIndex.value;
    const text = editPickText.value.trim();
    const at = index.orderOf.get(p.beatId) ?? 0;
    let ids: readonly string[];
    if (text) {
        ids = matchFind(index, {chips: [], text, allOf: []}).ids;
    } else {
        const before = index.order.slice(Math.max(0, at - 16), at).reverse();
        const after = index.order.slice(at + 1, at + 17);
        ids = p.kind === "cause" ? before : p.kind === "effect" ? after : before.flatMap((id, i) => [id, ...(after[i] ? [after[i]!] : [])]);
    }
    if (p.kind === "scene") ids = ids.filter((id) => Boolean(idx.value.beatById.get(id)?.sceneId));
    return ids
        .filter((id) => id !== p.beatId)
        .slice(0, 40)
        .map((id) => {
            const b = idx.value.beatById.get(id);
            const sceneTitle = b?.sceneId ? (idx.value.sceneById.get(b.sceneId)?.title ?? "") : "";
            const whenLabel = b ? (timeOf(idx.value, b) ?? "") : "";
            const hint = [sceneTitle, whenLabel].filter(Boolean).join(" · ") || (b?.at === null ? bt("noOrder") : bt("notInAScene"));
            return {id, label: b?.text ?? id, hint};
        });
});
const editPickView = computed<FindPick | null>(() => {
    const p = editPick.value;
    if (!p) return null;
    const labels: Record<EditPickKind, string> = {
        cause: bt("pickACause"),
        effect: bt("pickAnEffect"),
        scene: bt("pickABeatInAScene"),
        after: bt("placeItAfterWhichBeat"),
        before: bt("placeItBeforeWhichBeat"),
        same: bt("simultaneousWithWhichBeat"),
    };
    const icons: Record<EditPickKind, string> = {
        cause: "i-lucide-arrow-left",
        effect: "i-lucide-arrow-right",
        scene: "i-lucide-layers",
        after: "i-lucide-arrow-down-right",
        before: "i-lucide-arrow-up-left",
        same: "i-lucide-equal",
    };
    const hits = editPickHits.value;
    const groups: SuggestionMenuGroup[] = hits.length > 0 ? [{id: "ok", items: hits.map((h) => ({id: h.id, label: h.label, hint: h.hint}))}] : [];
    const isOrder = p.kind === "after" || p.kind === "before" || p.kind === "same";
    return {
        label: labels[p.kind],
        icon: icons[p.kind],
        target: "",
        text: editPickText.value,
        groups,
        activeId: editPickActive.value,
        count: hits.length,
        ...(isOrder ? {unit: bt("canGoHere")} : {}),
    };
});

function startEditPick(kind: EditPickKind, beatId: string) {
    editPick.value = {kind, beatId};
    editPickText.value = "";
    editPickActive.value = null;
    void nextTick(() => editFindRef.value?.focus());
}
function endEditPick() {
    editPick.value = null;
    editPickText.value = "";
    editPickActive.value = null;
}
function moveEditPick(delta: 1 | -1) {
    const hits = editPickHits.value;
    if (hits.length === 0) return;
    const i = editPickActive.value ? hits.findIndex((h) => h.id === editPickActive.value) : -1;
    const next = hits[(i + delta + hits.length) % hits.length]!;
    editPickActive.value = next.id;
}
async function chooseEditPick(targetBeatId: string | null) {
    const p = editPick.value;
    if (!p || !targetBeatId) return;
    endEditPick();
    const res = await realEditHost.handlers.commitPick(p.kind, p.beatId, targetBeatId);
    if (!res.ok) showRefusal(res.reason);
}

const realEditHost = useRealBeatEditHost({
    store,
    origin: "chapter-arrange",
    worldId: editWorldId,
    beatId: editBeatId,
    state: beatState,
    idx,
    view: editWorldView,
    times: editTimes,
    onStartPick: (kind, beatId) => startEditPick(kind, beatId),
    onGoBeat: (beatId) => goToBeat(beatId),
    onRestoreDraft: (field, value) => void nextTick(() => editRef.value?.restoreDraft(field, value)),
    onTellingAdd: (beatId) => {
        const s = sel.value;
        if (s?.kind === "telling") openPick("retell", [s.id]);
        else openPick("tell", [beatId]);
    },
});

const povPeopleOptions = computed(() => {
    const snap = store.snapshot.value;
    if (!snap) return [];
    return snap.entries.filter((e) => e.kind === ENTRY_TYPES.person || e.kind === "人物").map((e) => e.name);
});
const povPlaceOptions = computed(() => {
    const snap = store.snapshot.value;
    if (!snap) return [];
    return snap.entries.filter((e) => e.kind === "地点" || e.kind === "place").map((e) => e.name);
});

function openEdit() {
    const bid = selectedBeatId.value;
    if (!bid) return;
    ctxMenu.value = null;
    if (povEditOpen.value) closePovEdit();
    store.openBeatEditor("chapter-arrange", bid, "text");
    void nextTick(() => {
        const s = sel.value;
        if (s?.kind === "telling" || s?.kind === "card") revealTelling(s.id, true);
    });
}
function closeEdit() {
    if (!editOpen.value) return;
    editRef.value?.flush();
    endEditPick();
    store.closeBeatEditor();
    focusSelSoon();
}
watch(selectedBeatId, (id) => {
    if (!id && editOpen.value) closeEdit();
    if (editPick.value) endEditPick();
});
watch(
    () => store.editWindow.value,
    (win, prev) => {
        // 如果编辑窗口从章节编排移到因果网，先刷盘未提交输入
        if (prev?.open && prev.owner === "chapter-arrange" && (!win.open || win.owner !== "chapter-arrange")) {
            editRef.value?.flush();
            endEditPick();
        }
        if (win.open && win.owner === "chapter-arrange") {
            if (povEditOpen.value) closePovEdit();
            if (win.focusField) void nextTick(() => editRef.value?.focusField(win.focusField!));
        }
    },
);

function openNewPov() {
    if (!guardWritable()) return;
    ctxMenu.value = null;
    if (editOpen.value) closeEdit();
    povEditId.value = null;
    povDeleteRefusal.value = null;
    povSaveError.value = null;
    povMergeOpen.value = false;
    povEditOpen.value = true;
}
function openEditPov(povId: string) {
    if (!idx.value.perspectiveById.has(povId)) return;
    ctxMenu.value = null;
    if (editOpen.value) closeEdit();
    povEditId.value = povId;
    povDeleteRefusal.value = null;
    povSaveError.value = null;
    povMergeOpen.value = false;
    povEditOpen.value = true;
}
function closePovEdit() {
    if (!povEditOpen.value) return;
    povEditOpen.value = false;
    povEditId.value = null;
    povDeleteRefusal.value = null;
    povSaveError.value = null;
    povMergeOpen.value = false;
    focusSelSoon();
}
watch(
    () => beatState.value.perspectives,
    () => {
        if (povEditOpen.value && povEditId.value && !idx.value.perspectiveById.has(povEditId.value)) {
            closePovEdit();
        }
    },
);

async function onCreatePov(input: PerspectiveInput) {
    if (!guardWritable()) return;
    povSaveError.value = null;
    const link = toKernelPerspectiveLink(input.linkKind, input.linkTarget);
    const outcome = await store.runWorldWrite({
        label: bt("newPov2", {value: input.name.trim()}),
        origin: "chapter-arrange",
        line: MAIN_LINE,
        shapeSafe: true,
        compose: (ctx) =>
            composeCreatePerspective(ctx, {
                name: input.name,
                color: paletteIdOfHue(input.hue),
                ...(link ? {link} : {}),
                ...(input.startChapterId ? {start: input.startChapterId} : {}),
                ...(input.retiredChapterId ? {retired: input.retiredChapterId} : {}),
            }),
    });
    if (!outcome.ok) {
        povSaveError.value = outcome.reason;
        return;
    }
    closePovEdit();
}

async function onSavePov(povId: string, patch: PerspectivePatch) {
    if (!guardWritable()) return;
    povSaveError.value = null;
    const link = patch.linkKind !== undefined || patch.linkTarget !== undefined ? toKernelPerspectiveLink(patch.linkKind, patch.linkTarget) : undefined;
    const outcome = await store.runWorldWrite({
        label: bt("editPov3"),
        origin: "chapter-arrange",
        line: MAIN_LINE,
        shapeSafe: true,
        compose: (ctx) =>
            composeUpdatePerspective(ctx, povId, {
                ...(patch.name !== undefined ? {name: patch.name} : {}),
                ...(patch.hue !== undefined ? {color: paletteIdOfHue(patch.hue)} : {}),
                ...(link !== undefined ? {link} : {}),
                ...(patch.startChapterId !== undefined ? {start: patch.startChapterId} : {}),
                ...(patch.retiredChapterId !== undefined ? {retired: patch.retiredChapterId} : {}),
            }),
    });
    if (!outcome.ok) {
        povSaveError.value = outcome.reason;
        return;
    }
    closePovEdit();
}

async function onDeletePov(povId: string) {
    if (!guardWritable()) return;
    povDeleteRefusal.value = null;
    const outcome = await store.runWorldWrite({
        label: bt("deletePov2"),
        origin: "chapter-arrange",
        line: MAIN_LINE,
        shapeSafe: true,
        compose: (ctx) => composeDeletePerspective(ctx, povId),
    });
    if (!outcome.ok) {
        povDeleteRefusal.value = outcome.reason;
        if (outcome.code === "perspective-in-use") povMergeOpen.value = true;
        return;
    }
    closePovEdit();
}

async function onMergePov(sourceId: string, targetId: string) {
    if (!guardWritable()) return;
    povDeleteRefusal.value = null;
    const outcome = await store.runWorldWrite({
        label: bt("mergeAndDeletePov"),
        origin: "chapter-arrange",
        line: MAIN_LINE,
        shapeSafe: true,
        compose: (ctx) => composeMergePerspective(ctx, sourceId, targetId),
    });
    if (!outcome.ok) {
        povDeleteRefusal.value = outcome.reason;
        return;
    }
    closePovEdit();
}

async function onMovePov(povId: string, delta: -1 | 1) {
    if (!guardWritable()) return;
    const ordered = beatState.value.perspectives.slice().sort((a, b) => a.order - b.order);
    const i = ordered.findIndex((p) => p.id === povId);
    const targetIdx = i + delta;
    if (i < 0 || targetIdx < 0 || targetIdx >= ordered.length) return;
    const ids = ordered.map((p) => p.id);
    const [moved] = ids.splice(i, 1);
    ids.splice(targetIdx, 0, moved!);
    const outcome = await store.runWorldWrite({
        label: bt("reorderPovs"),
        origin: "chapter-arrange",
        line: MAIN_LINE,
        shapeSafe: true,
        compose: (ctx) => composeReorderPerspectives(ctx, ids),
    });
    if (!outcome.ok) showRefusal(outcome.reason);
}

function goToBeat(beatId: string) {
    pushReturn();
    followSelection(beatId, null);
    store.select(beatId, surfaceId, sel.value?.kind === "telling" ? sel.value.id : null);
}

// ---------------------------------------------------------------------------
// 双标签选中跟随（不抢焦点）
// ---------------------------------------------------------------------------

function followSelection(beatId: string | null, tellingId: string | null) {
    if (!beatId) {
        if (sel.value && sel.value.kind !== "chapter" && sel.value.kind !== "volume") sel.value = null;
        return;
    }
    const D = data.value;
    const list = tellingsOf(idx.value, beatId).filter((t) => D.readIndex.has(t.id));
    if (list.length === 0) {
        if (!D.untold.some((b) => b.id === beatId)) return;
        sel.value = {kind: "pool", id: beatId};
        sideOpen.value = true;
        withSide((side) => side.scrollTo(beatId));
        return;
    }
    let pick = tellingId ? list.find((t) => t.id === tellingId) : undefined;
    if (!pick && (sel.value?.kind === "telling" || sel.value?.kind === "card")) pick = list.find((t) => t.id === sel.value!.id);
    if (!pick) {
        const center = (viewportRange.value.first + viewportRange.value.last) / 2;
        const chIndex = (t: Telling) => hBoard.value.byChapter.get(t.chapterId)?.index ?? 0;
        pick = list.reduce((a, b) => (Math.abs(chIndex(b) - center) < Math.abs(chIndex(a) - center) ? b : a));
    }
    sel.value = {kind: "telling", id: pick.id};
    void nextTick(() => revealTelling(pick!.id, true, true));
}

watch(
    () => store.selection.value,
    (s) => {
        if (s.from !== surfaceId) followSelection(s.beatId, s.tellingId);
    },
);

// ---------------------------------------------------------------------------
// 侧栏回调
// ---------------------------------------------------------------------------

function poolInfo(b: Beat): PoolRowInfo {
    const I = idx.value;
    const scene = b.sceneId ? I.sceneById.get(b.sceneId) : undefined;
    const time = timeOf(I, b);
    const parts = [scene?.title ?? "", time ?? "", b.certainty === "idea" ? bt("idea") : ""].filter(Boolean);
    return {
        meta: parts.join(" · ") || (b.at === null ? "" : bt("notInAScene")),
        idea: b.certainty === "idea",
        unplaced: b.at === null,
        tagHue: firstTagHueOf(I, b.tags),
        tagNames: tagNamesOf(I, b.tags),
    };
}

function onPoolTell(beatId: string) {
    const spot = currentSpot();
    if (!spot) {
        showRefusal(bt("noChaptersYetCreateChapter1"));
        return;
    }
    const keep = document.activeElement;
    const inSide = keep instanceof HTMLElement && Boolean(sideRoot()?.querySelector("[data-ba-region='side']")?.contains(keep));
    const listed = [...(sideRoot()?.querySelectorAll<HTMLElement>("[data-ba-pool] [data-ba-pool-row]") ?? [])].map((el) => el.getAttribute("data-ba-pool-row")!);
    const at = listed.indexOf(beatId);
    tellAt(beatId, spot, {keepFocus: inSide});
    if (inSide) {
        const rest = listed.filter((id) => id !== beatId);
        const next = rest[Math.min(Math.max(at, 0), rest.length - 1)] ?? null;
        if (next) sideRef.value?.focusRow(next);
        else focusSelSoon();
    }
}

const poolSelected = computed(() => (sel.value?.kind === "pool" ? sel.value.id : null));
const poolOver = computed(() => dragState.value?.drop?.kind === "untell");
const poolDropping = computed(() => drag.value?.src.kind === "rows" && !altHeld.value);
const liftedPool = computed(() => (drag.value?.src.kind === "pool" ? drag.value.src.ids[0]! : null));

/** 侧栏画在自己的分栏里还是右岛里，属性与监听是同一份。 */
const sideProps = computed(() => ({
    idx: idx.value,
    untold: data.value.untold,
    info: poolInfo,
    perspectives: povSummaries.value,
    currentChapterShort: currentChapterShort.value,
    selectedId: poolSelected.value,
    dropping: poolDropping.value,
    over: poolOver.value,
    recent: recent.value,
    lifted: liftedPool.value,
    editingPovId: povEditOpen.value ? povEditId.value : null,
    onSelect: (id: string) => (sel.value = {kind: "pool", id}),
    onOpen: (id: string) => {
        sel.value = {kind: "pool", id};
        openEdit();
    },
    onTell: onPoolTell,
    onPick: (id: string) => openPick("tell", [id]),
    onMenu: onPoolMenu,
    onJumpPov: onPovJump,
    onNewPov: openNewPov,
    onEditPov: openEditPov,
    onMovePov: (povId: string, delta: -1 | 1) => void onMovePov(povId, delta),
}));

const activeNotice = computed(() => store.notice.value ?? (status.value ? {id: status.value.token, text: status.value.text, tone: "info" as const} : null));

// ---------------------------------------------------------------------------
// 图例与按键表
// ---------------------------------------------------------------------------

const KEYS: readonly {readonly keys: string; readonly what: string}[] = [
    {keys: "↑ ↓ ← →", get what() { return bt("moveAroundUpAndDownBy"); }},
    {keys: "Alt+↑ ↓", get what() { return bt("moveThisTellingTheWholeCard"); }},
    {keys: "Alt+← →", get what() { return bt("moveToThePreviousOrNext"); }},
    {get keys() { return bt("drag"); }, get what() { return bt("moveARowIsOneTelling"); }},
    {get keys() { return bt("altDrag"); }, get what() { return bt("tellAgainCtrlWorksToo"); }},
    {keys: "D", get what() { return bt("tellAgainIn"); }},
    {keys: "M", get what() { return bt("moveTo2"); }},
    {keys: "S", get what() { return bt("addOrRemoveASceneBreak"); }},
    {keys: "Delete", get what() { return bt("untellDeletesTheChapterOnA"); }},
    {get keys() { return bt("enter"); }, get what() { return bt("editThisBeatRenamesTheChapter"); }},
    {keys: "F2", get what() { return bt("renameChapter"); }},
    {get keys() { return bt("sidePanelEnter"); }, get what() { return bt("tellInTheCurrentChapterAnd"); }},
    {get keys() { return bt("sidePanelT"); }, get what() { return bt("tellIn3"); }},
    {keys: "Ctrl+G", get what() { return bt("whichChapterToJumpTo"); }},
    {keys: "Ctrl+Z", get what() { return bt("undoCtrlShiftZToRedo"); }},
    {keys: "F6", get what() { return bt("switchBetweenToolbarCanvasChapter"); }},
];

// ---------------------------------------------------------------------------
// 根 data-* 属性与挂载、Lab 脚本
// ---------------------------------------------------------------------------

const ready = ref(false);
const rootData = computed(() => ({
    "data-ba-ready": ready.value ? "true" : "false",
    "data-ba-dir": dir.value,
    "data-ba-layout": isLanes.value ? "lanes" : "single",
    "data-ba-povline": povLineVisible.value ? "true" : "false",
    "data-ba-thread": threadTagId.value ?? "",
    "data-ba-sel": sel.value ? `${sel.value.kind}:${sel.value.id}` : "",
    "data-ba-kbd": kbdMode.value ? "true" : "false",
    "data-ba-past": String(store.past.value.length),
    "data-ba-drag": dragKind.value ?? "",
    "data-ba-drop": drag.value?.drop ? (drag.value.drop.kind === "untell" ? "untell" : `${drag.value.drop.chapterId}:${drag.value.drop.beforeId ?? ""}${drag.value.drop.perspectiveId !== undefined ? `:${drag.value.drop.perspectiveId}` : ""}`) : "",
    "data-ba-alt": altHeld.value ? "true" : "false",
    "data-ba-edit-open": editOpen.value ? "true" : "false",
    "data-ba-pov-edit-open": povEditOpen.value ? "true" : "false",
    "data-ba-chapters": String(data.value.chapters.length),
    "data-ba-compact-head": narrowTopbar.value ? "true" : "false",
}));

let resizeObserver: ResizeObserver | null = null;
let resizeFrame = 0;
let pendingSizes = new Map<Element, {readonly width: number; readonly height: number}>();
const frames = (n: number) =>
    new Promise<void>((resolve) => {
        let left = n;
        const step = () => ((left -= 1) <= 0 ? resolve() : requestAnimationFrame(step));
        requestAnimationFrame(step);
    });

function applyObservedSizes(observed: ReadonlyMap<Element, {readonly width: number; readonly height: number}>): void {
    const root = rootRef.value;
    const canvas = canvasRef.value;
    const sc = scrollRef.value;
    const area = splitRef.value?.$el as HTMLElement | undefined;

    const rootSize = root ? observed.get(root) : undefined;
    const rw = rootSize ? rootSize.width : root?.clientWidth ?? 0;
    if (rw > 0) rootW.value = rw;

    const areaSize = area ? observed.get(area) : undefined;
    const aw = areaSize ? areaSize.width : area?.clientWidth ?? 0;
    const ah = areaSize ? areaSize.height : area?.clientHeight ?? 0;
    if (aw > 0 && ah > 0) {
        areaW.value = aw;
        areaH.value = ah;
    }

    const canvasSize = canvas ? observed.get(canvas) : undefined;
    const cw = canvasSize ? canvasSize.width : canvas?.clientWidth ?? 0;
    const ch = canvasSize ? canvasSize.height : canvas?.clientHeight ?? 0;
    if (cw > 0 && ch > 0) {
        canvasW.value = cw;
        canvasH.value = ch;
    }

    const scSize = sc ? observed.get(sc) : undefined;
    const vw = scSize ? scSize.width : sc?.clientWidth ?? 0;
    const vh = scSize ? scSize.height : sc?.clientHeight ?? 0;
    if (vw > 0 && vh > 0) {
        viewW.value = vw;
        viewH.value = vh;
    }
    measureCausalDockHeight();
    syncAxis();
}

function measureLayout() {
    applyObservedSizes(new Map());
}

function onResizeEntries(entries: ReadonlyArray<ResizeObserverEntry>): void {
    for (const entry of entries) {
        const w = Math.round(entry.contentRect.width);
        const h = Math.round(entry.contentRect.height);
        pendingSizes.set(entry.target, {width: w, height: h});
    }
    if (typeof requestAnimationFrame !== "function") {
        const snapshot = pendingSizes;
        pendingSizes = new Map();
        applyObservedSizes(snapshot);
        return;
    }
    if (!resizeFrame) {
        resizeFrame = requestAnimationFrame(() => {
            resizeFrame = 0;
            const snapshot = pendingSizes;
            pendingSizes = new Map();
            applyObservedSizes(snapshot);
        });
    }
}

function onRootPointerDown(ev: PointerEvent) {
    kbdMode.value = false;
    const t = ev.target as HTMLElement | null;
    if (renaming.value && !t?.closest("[data-ba-rename]")) commitRename();
}

function onScrollClick(ev: MouseEvent) {
    if (suppressBlankClick || dragActive.value) return;
    const t = ev.target as HTMLElement | null;
    if (!t) return;
    if (
        t.closest(
            "[data-ba-row], [data-ba-card-head], [data-ba-chapter-head], [data-ba-lane-chapter-head], [data-ba-lane-head], [data-ba-volume-head], [data-ba-empty], [data-ba-card-untold-row], [data-ba-nodrag], [data-ba-add], button, input, a",
        )
    ) {
        return;
    }
    if (sel.value !== null) {
        sel.value = null;
        kbdMode.value = false;
        store.select(null, surfaceId, null);
    }
}

watch(scrollRef, (el, prev) => {
    if (prev) resizeObserver?.unobserve(prev);
    if (el) {
        resizeObserver?.observe(el);
        measureLayout();
    }
});

watch([dir, rulerInset, editInset, causalDock, dockCompact], () => {
    void nextTick(() => {
        measureLayout();
        if (dir.value === "vertical") updateVerticalVisible();
    });
});

onMounted(() => {
    const root = rootRef.value;
    const canvas = canvasRef.value;
    const sc = scrollRef.value;
    measureLayout();
    sideFits.value = arrangeSideFits(areaW.value, areaH.value);
    resizeObserver = new ResizeObserver(onResizeEntries);
    if (root) resizeObserver.observe(root);
    const area = splitRef.value?.$el as HTMLElement | undefined;
    if (area) resizeObserver.observe(area);
    if (canvas) resizeObserver.observe(canvas);
    if (sc) resizeObserver.observe(sc);

    if (root) {
        Object.defineProperty(root, "__beatArrangeProbe", {
            configurable: true,
            value: {
                state: () => beatState.value,
                sel: () => sel.value,
                scroll: () => ({x: scrollRef.value?.scrollLeft ?? 0, y: scrollRef.value?.scrollTop ?? 0}),
                colScrolls: () => {
                    const out: Record<string, number> = {};
                    root.querySelectorAll<HTMLElement>("[data-ba-col-body]").forEach((el) => {
                        const id = el.dataset.baColBody;
                        if (id) out[id] = el.scrollTop;
                    });
                    return out;
                },
                dir: () => dir.value,
                layout: () => (isLanes.value ? "lanes" : "single"),
                povLine: () => povLineVisible.value,
                threadTag: () => threadTagId.value,
                povEditOpen: () => povEditOpen.value,
                lanesStats: () => hLanesRef.value?.probeStats() ?? null,
                drag: () => (drag.value ? {src: drag.value.src.ids, kind: dragKind.value, drop: drag.value.drop, label: dragLabel.value} : null),
                dock: () => causalDock.value,
                returnStack: () => returnStack.value.map((r) => r.label),
                continuations: () => ({
                    prev: [...continuations.value.prevByCardKey.entries()].map(([k, v]) => [k, v.chapterId]),
                    next: [...continuations.value.nextByCardKey.entries()].map(([k, v]) => [k, v.chapterId]),
                }),
                data: () => {
                    const D = data.value;
                    return {
                        chapters: D.chapters.map((c) => ({
                            id: c.id,
                            label: c.label,
                            title: c.title,
                            volumeId: c.volumeId,
                            cards: (D.cards.get(c.id) ?? []).map((card) => ({
                                key: card.key,
                                sceneId: card.sceneId,
                                pov: card.perspectiveId,
                                breakBefore: card.breakBefore,
                                rows: card.rows.map((r) => r.telling.id),
                            })),
                        })),
                        flashback: [...D.flashback.keys()],
                        untold: D.untold.map((b) => b.id),
                        worldCount: D.worldCount,
                    };
                },
            },
        });
    }

    store.setArrangeOpen(true);
    const shared = store.selection.value;
    if (shared.beatId && shared.from !== surfaceId && !props.initialSelected) followSelection(shared.beatId, shared.tellingId);
    else if (sel.value && selectedBeatId.value) store.select(selectedBeatId.value, surfaceId, sel.value.kind === "telling" ? sel.value.id : null);

    const pendingCh = store.pendingChapterJump.value;
    const initialTargetChapter = pendingCh?.chapterId ?? props.initialChapter;
    if (pendingCh) store.consumeChapterJump(pendingCh.token);

    void nextTick(async () => {
        await frames(2);
        if (initialTargetChapter) scrollToChapter(initialTargetChapter, false);
        const s = sel.value;
        if (s?.kind === "telling") revealTelling(s.id, false, true);
        if (dir.value === "vertical") updateVerticalVisible();
        ready.value = true;
    });
});

watch(
    () => store.pendingChapterJump.value,
    (jump) => {
        if (!jump) return;
        store.consumeChapterJump(jump.token);
        void nextTick(() => scrollToChapter(jump.chapterId, true));
    },
);

onBeforeUnmount(() => {
    store.setArrangeOpen(false);
    if (editOpen.value) {
        editRef.value?.flush();
        store.closeBeatEditor();
    }
    offHistory();
    resizeObserver?.disconnect();
    if (resizeFrame) {
        cancelAnimationFrame(resizeFrame);
        resizeFrame = 0;
    }
    pendingSizes.clear();
    stopModifierWatch();
    if (recentTimer !== null) clearTimeout(recentTimer);
    if (refusalTimer !== null) clearTimeout(refusalTimer);
    if (statusTimer !== null) clearTimeout(statusTimer);
});

watch([dir, layout], () => {
    void nextTick(() => {
        measureLayout();
        const s = sel.value;
        if (s?.kind === "telling" || s?.kind === "card") revealTelling(s.id, false);
        else if (s?.kind === "chapter") revealChapter(s.id, false);
        else if (activeNavChapter.value) scrollToChapter(activeNavChapter.value.id, false);
        if (dir.value === "vertical") updateVerticalVisible();
    });
});

function isVolFirstInList(chs: readonly BeatChapter[], i: number): BeatVolume | null {
    const c = chs[i]!;
    const v = idx.value.volumeById.get(c.volumeId);
    if (!v || v.order <= 0) return null;
    if (i === 0) return v;
    return chs[i - 1]!.volumeId !== c.volumeId ? v : null;
}

function onCardSelect(tellingId: string) {
    sel.value = {kind: "card", id: tellingId};
}
function onRowSelect(tellingId: string) {
    sel.value = {kind: "telling", id: tellingId};
}
function onOpenEdit(tellingId: string, _asCard: boolean) {
    sel.value = {kind: "telling", id: tellingId};
    openEdit();
}
function onChapterHeadClick(chapterId: string) {
    sel.value = {kind: "chapter", id: chapterId};
}
</script>

<template>
    <div
        ref="rootRef"
        class="sba"
        :class="[
            `is-${dir}`,
            {'is-narrow': narrow, 'is-ultra-narrow': ultraNarrow, 'is-dragging': Boolean(drag), 'is-kbd-mode': kbdMode, 'is-hosted': sideHosted},
        ]"
        tabindex="-1"
        data-story-beat-arrange
        v-bind="rootData"
        @keydown="onRootKeydown"
        @pointerdown.capture="onRootPointerDown"
    >
        <!-- 顶栏三组（承袭旧版 .sa-head：左组在看什么、中组怎么看、右组动作；不足 1080 宽时中组收进“视图”） -->
        <header class="sba-head" data-ba-region="head">
            <!-- 左组：返回键 + 章导航 + 静态计数（截图点击点） -->
            <div class="sba-head-group is-context">
                <Transition name="sba-fade">
                    <Button
                        v-if="returnStack.length > 0"
                        size="xs"
                        variant="ghost"
                        focus-ring="inset"
                        icon-class="i-lucide-arrow-left"
                        class="sba-return-btn"
                        :title="bt('backTo', {value: returnStack[returnStack.length - 1]!.label})"
                        data-ba-return
                        @click="popReturn"
                        >{{ bt("backTo2", {value: returnStack[returnStack.length - 1]!.label}) }}</Button
                    >
                </Transition>

                <div v-if="hasChapters" class="sba-ch-nav">
                    <IconButton
                        size="xs"
                        focus-ring="inset"
                        icon-class="i-lucide-chevron-left"
                        :aria-label="bt('previousChapter')"
                        :title="bt('previousChapter')"
                        :disabled="!activeNavChapter || activeNavChapter.order <= 1"
                        data-ba-ch-prev
                        @click="stepChapterNav(-1)"
                    />
                    <Button
                        size="xs"
                        variant="ghost"
                        focus-ring="inset"
                        class="sba-ch-jump"
                        :title="bt('jumpToAChapterCtrlG')"
                        data-ba-jump
                        @click="openPick('jump', [])"
                    >
                        <span class="sba-ch-jump-n">{{ activeNavChapter?.label }}</span>
                        <span v-if="activeNavChapter?.title" class="sba-ch-jump-t">{{ activeNavChapter.title }}</span>
                        <span class="i-lucide-chevrons-up-down sba-ch-jump-ico" aria-hidden="true" />
                    </Button>
                    <IconButton
                        size="xs"
                        focus-ring="inset"
                        icon-class="i-lucide-chevron-right"
                        :aria-label="bt('nextChapter')"
                        :title="bt('nextChapter')"
                        :disabled="!activeNavChapter || activeNavChapter.order >= data.chapters.length"
                        data-ba-ch-next
                        @click="stepChapterNav(1)"
                    />
                </div>
                <span v-else class="sba-book-name">{{ beatState.bookTitle }}</span>

                <!-- 静态摘要标签 -->
                <span class="sba-stats" :title="beatState.bookTitle">
                    {{ hasChapters ? bt("chaptersTellings", {n: data.chapters.length, totalTellings}) : bt("untold2", {n: data.untold.length}) }}
                </span>
                <!-- 任意视口宽度下都可见的非交互落点（窄屏 590 与分屏 800 也供截图工具点击等待就绪） -->
                <span class="sba-idle-anchor" data-ba-topbar-idle aria-hidden="true" />
            </div>

            <!-- 中组：怎么看（方向、单轴/多视角、视角线、按标签穿线、图例；不足 1080 宽收进“视图”浮层） -->
            <div class="sba-head-group is-view">
                <template v-if="!narrowTopbar">
                    <ViewSwitch :model-value="dirChoice" :options="directionOptions" size="sm" focus-ring="inset" :aria-label="bt('direction')" data-ba-dir-choice @update:model-value="(v) => (dirChoice = v as DirChoice)" />
                    <template v-if="dir === 'horizontal' && hasChapters && hasPerspectives">
                        <span class="sba-head-sep" aria-hidden="true" />
                        <ViewSwitch :model-value="layout" :options="layoutOptions" size="sm" focus-ring="inset" :aria-label="bt('horizontalLayout')" data-ba-layout-choice @update:model-value="(v) => (layout = v as ArrangeLayout)" />
                        <Button
                            v-if="isLanes"
                            size="xs"
                            variant="ghost"
                            focus-ring="inset"
                            :icon-class="lanesExpandedAll ? 'i-lucide-chevrons-down-up' : 'i-lucide-chevrons-up-down'"
                            :title="lanesExpandedAll ? bt('collapseAllCards') : bt('expandAllCards')"
                            data-ba-lanes-expand-all
                            @click="toggleLanesExpandAll"
                            >{{ lanesExpandedAll ? bt("collapseAll") : bt("expandAll") }}</Button
                        >
                    </template>
                    <Button
                        v-if="dir === 'vertical' && hasChapters && railPacking.tracks.length > 0"
                        size="xs"
                        :variant="showPovLine ? 'secondary' : 'ghost'"
                        focus-ring="inset"
                        icon-class="i-lucide-git-commit-vertical"
                        :aria-pressed="showPovLine"
                        class="nbook-toggle" data-ba-povline-toggle
                        @click="showPovLine = !showPovLine"
                        >{{ bt("povLines") }}</Button
                    >
                    <Button
                        v-if="hasRhythm"
                        size="xs"
                        :variant="props.rhythmOpen ? 'secondary' : 'ghost'"
                        focus-ring="inset"
                        icon-class="i-lucide-chart-column"
                        :aria-pressed="props.rhythmOpen"
                        :title="bt('wordsBeatsAndForeshadowingPer')"
                        class="nbook-toggle" data-ba-rhythm-toggle
                        @click="emit('update:rhythm-open', !props.rhythmOpen)"
                        >{{ bt("rhythmBand") }}</Button
                    >
                    <span v-if="hasChapters && tagSummaries.length > 0" class="sba-thread-ctrl">
                        <DropdownMenu :items="threadMenuItems" align="center" @select="onThreadSelect">
                            <Button
                                size="xs"
                                :variant="activeThread ? 'secondary' : 'ghost'"
                                focus-ring="inset"
                                class="sba-thread-btn"
                                :class="{'is-on': Boolean(activeThread)}"
                                :style="activeThread ? {'--thread-hue': activeThread.hue} : undefined"
                                data-ba-thread-btn
                            >
                                <span v-if="activeThread" class="sba-thread-dot" aria-hidden="true" />
                                <span v-else class="i-lucide-route sba-thread-ico" aria-hidden="true" />
                                <span class="sba-thread-lbl">{{ activeThread ? activeThread.tagName : bt("threads") }}</span>
                                <span class="i-lucide-chevron-down sba-thread-caret" aria-hidden="true" />
                            </Button>
                            <template #item-right="{item}">
                                <span v-if="tagSummaryById.has(item.id)" class="sba-thread-item-meta">
                                    <span class="sba-thread-item-dot" :style="{background: tagSummaryById.get(item.id)!.hue}" aria-hidden="true" />
                                    <span>{{ tagSummaryById.get(item.id)!.cardCount }}</span>
                                </span>
                            </template>
                        </DropdownMenu>
                        <IconButton
                            v-if="activeThread"
                            size="xs"
                            focus-ring="inset"
                            icon-class="i-lucide-x"
                            :aria-label="bt('turnThreadsOff')"
                            :title="bt('turnThreadsOff')"
                            data-ba-thread-clear
                            @click="threadTagId = null"
                        />
                    </span>
                    <span ref="legendBtnRef" class="sba-anchor-wrap">
                        <IconButton
                            size="xs"
                            focus-ring="inset"
                            icon-class="i-lucide-circle-help"
                            :aria-label="bt('legendAndKeys')"
                            :title="bt('legendAndKeys2')"
                            :aria-expanded="legendOpen"
                            data-ba-legend-toggle
                            @click="legendOpen = !legendOpen"
                        />
                    </span>
                </template>
                <span v-else ref="viewBtnRef" class="sba-anchor-wrap">
                    <Popover :open="viewPopoverOpen" side="bottom" align="center" :label="bt('viewOptions')" @update:open="(v: boolean) => (viewPopoverOpen = v)">
                        <template #trigger>
                            <Button size="xs" variant="ghost" focus-ring="inset" icon-class="i-lucide-sliders-horizontal" data-ba-view-btn>{{ bt("view") }}</Button>
                        </template>
                        <div class="sba-view-pop" data-ba-view-popover>
                            <div class="sba-view-row">
                                <span class="sba-view-label">{{ bt("direction") }}</span>
                                <ChoiceGroup :model-value="dirChoice" :options="directionOptions" size="sm" :aria-label="bt('direction')" data-ba-dir-choice @update:model-value="(v) => (dirChoice = v as DirChoice)" />
                            </div>
                            <div v-if="dir === 'horizontal' && hasChapters && hasPerspectives" class="sba-view-row">
                                <span class="sba-view-label">{{ bt("layout") }}</span>
                                <ChoiceGroup :model-value="layout" :options="layoutOptions" size="sm" :aria-label="bt('horizontalLayout')" data-ba-layout-choice @update:model-value="(v) => (layout = v as ArrangeLayout)" />
                            </div>
                            <div v-if="isLanes && hasChapters" class="sba-view-row">
                                <span class="sba-view-label">{{ bt("cardsByPov") }}</span>
                                <Button
                                    size="xs"
                                    variant="ghost"
                                    focus-ring="inset"
                                    :icon-class="lanesExpandedAll ? 'i-lucide-chevrons-down-up' : 'i-lucide-chevrons-up-down'"
                                    data-ba-lanes-expand-all
                                    @click="toggleLanesExpandAll"
                                    >{{ lanesExpandedAll ? bt("collapseAll") : bt("expandAll") }}</Button
                                >
                            </div>
                            <div v-if="dir === 'vertical' && hasChapters && railPacking.tracks.length > 0" class="sba-view-row">
                                <span class="sba-view-label">{{ bt("povLines") }}</span>
                                <Button
                                    size="xs"
                                    :variant="showPovLine ? 'secondary' : 'ghost'"
                                    focus-ring="inset"
                                    icon-class="i-lucide-git-commit-vertical"
                                    :aria-pressed="showPovLine"
                                    class="nbook-toggle" data-ba-povline-toggle
                                    @click="showPovLine = !showPovLine"
                                    >{{ showPovLine ? bt("on2") : bt("off") }}</Button
                                >
                            </div>
                            <div v-if="hasRhythm" class="sba-view-row">
                                <span class="sba-view-label">{{ bt("rhythmBand") }}</span>
                                <Button
                                    size="xs"
                                    :variant="props.rhythmOpen ? 'secondary' : 'ghost'"
                                    focus-ring="inset"
                                    icon-class="i-lucide-chart-column"
                                    :aria-pressed="props.rhythmOpen"
                                    class="nbook-toggle" data-ba-rhythm-toggle
                                    @click="emit('update:rhythm-open', !props.rhythmOpen)"
                                    >{{ props.rhythmOpen ? bt("on2") : bt("off") }}</Button
                                >
                            </div>
                            <div v-if="hasChapters && tagSummaries.length > 0" class="sba-view-row">
                                <span class="sba-view-label">{{ bt("threadByTag") }}</span>
                                <span class="sba-thread-ctrl">
                                    <DropdownMenu :items="threadMenuItems" align="end" @select="onThreadSelect">
                                        <Button
                                            size="xs"
                                            :variant="activeThread ? 'secondary' : 'ghost'"
                                            focus-ring="inset"
                                            class="sba-thread-btn"
                                            :class="{'is-on': Boolean(activeThread)}"
                                            :style="activeThread ? {'--thread-hue': activeThread.hue} : undefined"
                                            data-ba-thread-btn
                                        >
                                            <span v-if="activeThread" class="sba-thread-dot" aria-hidden="true" />
                                            <span v-else class="i-lucide-route sba-thread-ico" aria-hidden="true" />
                                            <span class="sba-thread-lbl">{{ activeThread ? activeThread.tagName : bt("chooseTags") }}</span>
                                            <span class="i-lucide-chevron-down sba-thread-caret" aria-hidden="true" />
                                        </Button>
                                        <template #item-right="{item}">
                                            <span v-if="tagSummaryById.has(item.id)" class="sba-thread-item-meta">
                                                <span class="sba-thread-item-dot" :style="{background: tagSummaryById.get(item.id)!.hue}" aria-hidden="true" />
                                                <span>{{ tagSummaryById.get(item.id)!.cardCount }}</span>
                                            </span>
                                        </template>
                                    </DropdownMenu>
                                    <IconButton
                                        v-if="activeThread"
                                        size="xs"
                                        focus-ring="inset"
                                        icon-class="i-lucide-x"
                                        :aria-label="bt('turnThreadsOff')"
                                        :title="bt('turnThreadsOff')"
                                        data-ba-thread-clear
                                        @click="threadTagId = null"
                                    />
                                </span>
                            </div>
                            <div class="sba-view-row">
                                <Button
                                    size="xs"
                                    variant="ghost"
                                    focus-ring="inset"
                                    icon-class="i-lucide-circle-help"
                                    data-ba-legend-toggle
                                    @click="viewPopoverOpen = false; legendOpen = true"
                                    >{{ bt("legendAndKeys") }}</Button
                                >
                            </div>
                        </div>
                    </Popover>
                </span>
            </div>

            <!-- 右组：撤销、重做、新建、侧栏开关（最右固定） -->
            <div class="sba-head-group is-actions">
                <IconButton size="xs" focus-ring="inset" icon-class="i-lucide-undo-2" :aria-label="bt('undo2')" :title="bt('undoCtrlZ')" :disabled="!canUndo" data-ba-undo @click="doUndo" />
                <IconButton size="xs" focus-ring="inset" icon-class="i-lucide-redo-2" :aria-label="bt('redo')" :title="bt('redoCtrlShiftZ')" :disabled="!canRedo" data-ba-redo @click="doRedo" />
                <DropdownMenu :items="newMenuItems" align="end" @select="onNewMenuSelect">
                    <Button size="xs" variant="primary" focus-ring="inset" icon-class="i-lucide-plus" :disabled="props.readonly" :aria-label="narrow ? bt('create') : undefined" data-ba-new>{{ narrow ? "" : bt("create") }}</Button>
                </DropdownMenu>
                <IconButton
                    v-if="!sideHosted"
                    size="xs"
                    focus-ring="inset"
                    :icon-class="narrow ? 'i-lucide-panel-bottom' : 'i-lucide-panel-right'"
                    :aria-label="sideOpen ? bt('collapseSidePanel') : bt('openSidePanel')"
                    :title="sideOpen ? bt('collapseSidePanel') : bt('openSidePanelUntold', {n: data.untold.length})"
                    :aria-pressed="sideOpen"
                    class="nbook-toggle" data-ba-side-toggle
                    @click="sideOpen = !sideOpen"
                />
            </div>
        </header>

        <!-- 章卷成对写一边失败时的可关闭横幅（plot.chapter-arrange 输出 20） -->
        <div v-if="store.pairBanner.value" class="sba-pair-banner" role="alert" data-ba-pair-banner>
            <span class="i-lucide-alert-triangle sba-pair-banner-ico" aria-hidden="true" />
            <span class="sba-pair-banner-text">{{ store.pairBanner.value }}</span>
            <IconButton size="xs" focus-ring="inset" icon-class="i-lucide-x" :aria-label="bt('dismiss')" @click="store.clearPairBanner()" />
        </div>

        <!-- 主区：横向 Splitter（窄屏退化为上下 Splitter） -->
        <Splitter
            ref="splitRef"
            class="sba-split"
            :direction="narrow ? 'vertical' : 'horizontal'"
            :panels="panels"
            :sash-sizes="[1]"
            @gesture-end="(e) => onSplitEnd(e.collapsed)"
            @motion-start="splitMotion = true"
            @motion-end="splitMotion = false"
        >
            <template #panel-canvas>
                <div ref="canvasRef" class="sba-canvas" data-ba-canvas>
                    <!-- 画布舞台：扣掉上/右章号条与编辑窗停靠位，因果浮条与滚动区都不被章号条或编辑窗遮挡 -->
                    <div class="sba-stage" :style="stageStyle" data-ba-region="canvas">
                        <Transition name="nb-ui-expand">
                            <div v-if="rhythmShown" class="nb-ui-expand sba-rhythm-slot">
                                <div class="sba-axis-clip" @wheel="onAxisWheel"><slot name="rhythm" :axis="axis" :beats="beatsIn" /></div>
                            </div>
                        </Transition>
                        <div v-if="hasChapters && $slots.strands && props.strandsEdge === 'top'" class="sba-strands-slot" data-ba-strands-edge="top" @wheel="onAxisWheel"><slot name="strands" :axis="axis" /></div>
                        <div class="sba-board">
                        <div
                            v-if="hasChapters"
                            ref="scrollRef"
                            class="sba-scroll"
                            :class="[`is-${dir}`, {'is-lanes': isLanes}]"
                            tabindex="-1"
                            data-ba-scroll
                            @scroll="onBoardScroll"
                            @click="onScrollClick"
                        >
                            <!-- 横向多视角矩阵（长书按水平可视区虚拟化只挂视野内的列与道） -->
                            <StoryBeatArrangeHLanes
                                v-if="isLanes"
                                ref="hLanesRef"
                                :idx="shownIdx"
                                :data="shownData"
                                :decor="decor"
                                :lanes="laneAlloc"
                                :lifecycles="cardLifecycles"
                                :continuations="continuations"
                                :scene-untold-map="sceneUntoldMap"
                                :expanded-untold-cards="expandedUntoldCards"
                                :chapter-counts="chapterCounts"
                                :has-any-tier1="hasAnyTier1"
                                :sel="sel"
                                :selected-chapter-id="selectedChapterId"
                                :kbd-mode="kbdMode"
                                :canvas-tab-stop="canvasTabStop"
                                :hole-ids="holeIds"
                                :lifted-ids="liftedIds"
                                :recent-ids="recent"
                                :drag-active="Boolean(drag)"
                                :drag-target-chapter-id="dragTargetChapterId"
                                :drag-target-pov-id="dragTargetPovId"
                                :renaming="renaming"
                                :rename-text="renameText"
                                :lanes-expanded-all="lanesExpandedAll"
                                :expanded-cards="expandedLaneCards"
                                :collapsed-cards="collapsedLaneCards"
                                :active-pov-focus-id="activePovFocusId"
                                :pinned-pov-id="pinnedPovId"
                                :editing-pov-id="povEditOpen ? povEditId : null"
                                :thread-card-keys="activeThreadCardKeys"
                                :thread-hue="activeThreadHue"
                                :scroll-x="scrollX"
                                :scroll-y="scrollY"
                                :view-w="viewW"
                                :view-h="viewH"
                                :suspend-measure="splitMotion"
                                :pending-chapter-ops="store.pendingChapterOps.value"
                                @select-chapter="onChapterHeadClick"
                                @select-card="onCardSelect"
                                @select-row="onRowSelect"
                                @open-edit="onOpenEdit"
                                @context-card="onCardContext"
                                @context-row="onRowContext"
                                @chapter-menu="onChapterMenu"
                                @volume-menu="onVolumeMenu"
                                @col-add="openColAddPick"
                                @add-chapter="(vid) => newChapter(vid, null)"
                                @start-rename="startRename"
                                @update:rename-text="(v) => (renameText = v)"
                                @rename-key="onRenameKey"
                                @commit-rename="commitRename"
                                @toggle-break="toggleBreak"
                                @go-elsewhere="goElsewhere"
                                @jump-link="onContinueJump"
                                @toggle-untold="toggleCardUntold"
                                @tell-untold="onTellCardUntold"
                                @toggle-expand="toggleLaneCardExpand"
                                @hover-pov="(id) => (hoveredPovId = id)"
                                @toggle-pin-pov="togglePinPov"
                                @edit-pov="openEditPov"
                            />

                            <!-- 横向单轴：独立纵滚 304px 整列面板（长书按水平可视区虚拟化挂载） -->
                            <div v-else-if="dir === 'horizontal'" class="sba-h-track" :style="{width: `${hBoard.totalW}px`}">
                                <template v-for="slot in visibleHSlots" :key="slot.key">
                                    <!-- 章列 -->
                                    <section
                                        v-if="slot.kind === 'chapter'"
                                        class="sba-h-col"
                                        :class="{
                                            'is-current': selectedChapterId === slot.chapter.id,
                                            'is-now': props.nowChapter === slot.chapter.id,
                                            'is-head-selected': sel?.kind === 'chapter' && sel.id === slot.chapter.id,
                                            'is-kbd': kbdMode && sel?.kind === 'chapter' && sel.id === slot.chapter.id,
                                            'is-drop-target': dragTargetChapterId === slot.chapter.id,
                                        }"
                                        :style="{left: `${slot.x}px`, width: `${slot.w}px`}"
                                        :data-ba-chapter-col="slot.chapter.id"
                                    >
                                        <!-- 列头三行：卷名与章号、章名、段数与字数 -->
                                        <header
                                            class="sba-col-head"
                                            :data-ba-chapter-head="slot.chapter.id"
                                            role="button"
                                            :tabindex="canvasTabStop?.kind === 'chapter' && canvasTabStop.id === slot.chapter.id ? 0 : -1"
                                            :aria-label="`${slot.chapter.label}${slot.chapter.title ? ` ${slot.chapter.title}` : ''}`"
                                            @click="onChapterHeadClick(slot.chapter.id)"
                                            @contextmenu="onChapterMenu($event, slot.chapter.id)"
                                        >
                                            <!-- 每卷第一章印卷名（不重复），后面跟章号；换世界线处印世界线小标 -->
                                            <div class="sba-col-tier1">
                                                <div
                                                    v-if="slot.isVolFirst && slot.volume"
                                                    class="sba-vol-tag"
                                                    :data-ba-volume-head="slot.volume.id"
                                                    @dblclick.stop="startRename('volume', slot.volume.id)"
                                                    @contextmenu.stop="onVolumeMenu($event, slot.volume.id)"
                                                >
                                                    <span class="sba-vol-n">{{ slot.volume.label }}</span>
                                                    <span v-if="renaming?.kind === 'volume' && renaming.id === slot.volume.id" class="sba-rename-wrap">
                                                        <Input
                                                            v-model="renameText"
                                                            size="sm"
                                                            variant="inline"
                                                            class="sba-rename is-vol"
                                                            :placeholder="bt('volumeTitle')"
                                                            :aria-label="bt('volumeTitle')"
                                                            data-ba-rename
                                                            @click.stop
                                                            @keydown="onRenameKey"
                                                            @blur="commitRename"
                                                        />
                                                    </span>
                                                    <span v-else-if="slot.volume.title" class="sba-vol-t">{{ slot.volume.title }}</span>
                                                </div>
                                                <span class="sba-col-num">{{ slot.chapter.label }}</span>
                                                <span
                                                    v-if="decor.chapterWorlds.get(slot.chapter.id)?.showOnHead"
                                                    class="sba-ch-world"
                                                    :title="bt('isToldFromHereOn', {value: decor.chapterWorlds.get(slot.chapter.id)!.worldName})"
                                                    data-ba-chapter-world
                                                >
                                                    <span class="i-lucide-git-branch sba-ch-world-ico" aria-hidden="true" />
                                                    {{ decor.chapterWorlds.get(slot.chapter.id)!.worldName }}
                                                </span>
                                                <span v-if="!(renaming?.kind === 'volume' && renaming.id === slot.volume?.id && slot.isVolFirst)" class="sba-col-ops">
                                                    <span v-if="store.pendingChapterOps.value.has(slot.chapter.id)" class="sba-col-pending" data-ba-ch-pending>{{ bt("editing") }}</span>
                                                    <span v-if="selectedChapterId === slot.chapter.id" class="sba-col-cur">{{ bt("current") }}</span>
                                                    <IconButton
                                                        size="xs"
                                                        focus-ring="inset"
                                                        icon-class="i-lucide-plus"
                                                        class="sba-col-op"
                                                        tabindex="-1"
                                                        :aria-label="bt('tellABeatInThisChapter')"
                                                        :title="bt('tellABeatIn', {label: slot.chapter.label})"
                                                        data-ba-nodrag
                                                        :data-ba-col-add="slot.chapter.id"
                                                        @click.stop="openColAddPick(slot.chapter.id)"
                                                    />
                                                    <IconButton
                                                        size="xs"
                                                        focus-ring="inset"
                                                        icon-class="i-lucide-ellipsis"
                                                        class="sba-col-op"
                                                        tabindex="-1"
                                                        :aria-label="bt('chapterActions')"
                                                        :title="bt('chapterActions')"
                                                        data-ba-nodrag
                                                        :data-ba-ch-more="slot.chapter.id"
                                                        @click.stop="onChapterMenu($event, slot.chapter.id)"
                                                    />
                                                </span>
                                            </div>

                                            <div class="sba-col-tier2">
                                                <span v-if="renaming?.kind === 'chapter' && renaming.id === slot.chapter.id" class="sba-rename-wrap">
                                                    <Input
                                                        v-model="renameText"
                                                        size="sm"
                                                        variant="inline"
                                                        class="sba-rename"
                                                        :placeholder="bt('chapterTitleOptional')"
                                                        :aria-label="bt('chapterTitle')"
                                                        data-ba-rename
                                                        @click.stop
                                                        @keydown="onRenameKey"
                                                        @blur="commitRename"
                                                    />
                                                </span>
                                                <span
                                                    v-else
                                                    class="sba-col-title"
                                                    :class="{'is-empty': !slot.chapter.title}"
                                                    :title="slot.chapter.title || bt('doubleClickToNameTheChapter')"
                                                    @dblclick.stop="startRename('chapter', slot.chapter.id)"
                                                    >{{ slot.chapter.title || bt("untitled") }}</span
                                                >
                                            </div>
                                            <div class="sba-col-tier3">
                                                    <span class="sba-col-count" :data-ba-ch-count="slot.chapter.id">{{ bt("tellings3", {count: chapterCounts.get(slot.chapter.id) ?? 0}) }}</span>
                                                <span v-if="writtenCounts.has(slot.chapter.id)" class="sba-col-written">{{ bt("writtenTellings", {count: writtenCounts.get(slot.chapter.id) ?? 0}) }}</span>
                                                <span class="sba-col-words">{{ wordsText(slot.chapter.id) }}</span>
                                            </div>
                                        </header>

                                        <!-- 独立纵滚卡片列表 -->
                                        <div class="sba-h-col-body" :data-ba-col-body="slot.chapter.id">
                                            <template v-if="(shownData.cards.get(slot.chapter.id) ?? EMPTY_CARDS).length > 0">
                                                <StoryBeatArrangeCard
                                                    v-for="(card, ci) in shownData.cards.get(slot.chapter.id) ?? EMPTY_CARDS"
                                                    :key="card.key"
                                                    :card="card"
                                                    :decor="decor.cards.get(card.key)!"
                                                    :row-decors="decor.rows"
                                                    :index-in-chapter="ci"
                                                    :selected-kind="sel?.kind === 'telling' || sel?.kind === 'card' ? sel.kind : null"
                                                    :selected-id="sel?.kind === 'telling' || sel?.kind === 'card' ? sel.id : null"
                                                    :kbd-mode="kbdMode"
                                                    :tab-stop-kind="canvasTabStop?.kind === 'telling' || canvasTabStop?.kind === 'card' ? canvasTabStop.kind : null"
                                                    :tab-stop-id="canvasTabStop?.kind === 'telling' || canvasTabStop?.kind === 'card' ? canvasTabStop.id : null"
                                                    :hole-ids="holeIds"
                                                    :lifted-ids="liftedIds"
                                                    :recent-ids="recent"
                                                    :prev-link="continuations.prevByCardKey.get(card.key) ?? null"
                                                    :next-link="continuations.nextByCardKey.get(card.key) ?? null"
                                                    :scene-untold="card.sceneId ? (sceneUntoldMap.get(card.sceneId) ?? EMPTY_UNTOLD) : EMPTY_UNTOLD"
                                                    :untold-expanded="expandedUntoldCards.has(card.key)"
                                                    :thread-matched="Boolean(activeThreadCardKeys && activeThreadCardKeys.has(card.key))"
                                                    :thread-dimmed="Boolean(activeThreadCardKeys && !activeThreadCardKeys.has(card.key))"
                                                    :thread-hue="activeThreadHue"
                                                    :pov-dimmed="isCardPovDimmed(card)"
                                                    @select-card="onCardSelect"
                                                    @select-row="onRowSelect"
                                                    @open-edit="onOpenEdit"
                                                    @context-card="onCardContext"
                                                    @context-row="onRowContext"
                                                    @toggle-break="toggleBreak"
                                                    @go-elsewhere="goElsewhere"
                                                    @jump-link="onContinueJump"
                                                    @toggle-untold="toggleCardUntold"
                                                    @tell-untold="onTellCardUntold"
                                                />
                                            </template>
                                            <div v-else class="sba-empty-col" :data-ba-empty="slot.chapter.id" @click="onChapterHeadClick(slot.chapter.id)">{{ bt("anEmptyChapter") }}</div>
                                        </div>
                                    </section>

                                    <!-- 新建的空卷占位列 -->
                                    <section
                                        v-else-if="slot.kind === 'empty-vol'"
                                        class="sba-empty-vol"
                                        :style="{left: `${slot.x}px`, width: `${slot.w}px`}"
                                        :data-ba-volume-head="slot.volume.id"
                                        @contextmenu="onVolumeMenu($event, slot.volume.id)"
                                    >
                                        <div class="sba-empty-vol-head">
                                            <span class="sba-vol-n">{{ slot.volume.label }}</span>
                                            <span v-if="renaming?.kind === 'volume' && renaming.id === slot.volume.id" class="sba-rename-wrap">
                                                <Input
                                                    v-model="renameText"
                                                    size="sm"
                                                    variant="inline"
                                                    class="sba-rename is-vol"
                                                    :placeholder="bt('volumeTitle')"
                                                    :aria-label="bt('volumeTitle')"
                                                    data-ba-rename
                                                    @click.stop
                                                    @keydown="onRenameKey"
                                                    @blur="commitRename"
                                                />
                                            </span>
                                            <span v-else class="sba-vol-t" @dblclick="startRename('volume', slot.volume.id)">{{ slot.volume.title || bt("untitled") }}</span>
                                            <IconButton
                                                v-if="!(renaming?.kind === 'volume' && renaming.id === slot.volume.id)"
                                                size="xs"
                                                focus-ring="inset"
                                                icon-class="i-lucide-ellipsis"
                                                :aria-label="bt('volumeActions')"
                                                @click="onVolumeMenu($event, slot.volume.id)"
                                            />
                                        </div>
                                        <div class="sba-empty-vol-body">
                                            <Button size="sm" variant="ghost" focus-ring="inset" icon-class="i-lucide-plus" :data-ba-add-chapter="slot.volume.id" @click="newChapter(slot.volume.id, null)">{{ bt("newChapter") }}</Button>
                                        </div>
                                    </section>

                                    <!-- 末尾“新增章”列 -->
                                    <div v-else-if="slot.kind === 'add-tail'" class="sba-add-tail" :style="{left: `${slot.x}px`, width: `${slot.w}px`}" data-ba-add>
                                        <Button size="sm" variant="ghost" focus-ring="inset" icon-class="i-lucide-plus" class="sba-add-tail-btn" :data-ba-add-chapter="slot.volumeId ?? ''" @click="newChapter(slot.volumeId, null)">{{ bt("addChapter") }}</Button>
                                    </div>
                                </template>
                            </div>

                            <!-- 纵向：居中 640px 单流（窄屏 590 宽或手动切纵向；可选开启左缘视角线窄槽） -->
                            <div v-else class="sba-v-stream" :class="{'has-rail': povLineVisible}" data-ba-v-stream>
                                <div v-if="visibleVChapters.start > 0" class="sba-v-window-hint">
                                    <Button size="xs" variant="ghost" icon-class="i-lucide-arrow-up" @click="vAnchorIdx = Math.max(0, visibleVChapters.start - 10)">{{ bt("showEarlierChapters1", {start: visibleVChapters.start}) }}</Button>
                                </div>

                                <template v-for="(ch, vi) in visibleVChapters.list" :key="ch.id">
                                    <!-- 卷头（每卷只在第一章印一次；视角线开启时与左轨无缝对齐） -->
                                    <div
                                        v-if="isVolFirstInList(visibleVChapters.list, vi)"
                                        class="sba-v-vol-wrap"
                                        :class="{'is-rail': povLineVisible}"
                                    >
                                        <StoryBeatArrangeRailGutter
                                            v-if="povLineVisible"
                                            mode="pass"
                                            pass-phase="before"
                                            :packing="railPacking"
                                            :lifecycles="cardLifecycles"
                                            :chapter-order="ch.order"
                                            :cards="shownData.cards.get(ch.id) ?? EMPTY_CARDS"
                                            :active-focus-pov-id="activePovFocusId"
                                            @hover-pov="(id) => (hoveredPovId = id)"
                                            @toggle-pov="togglePinPov"
                                        />
                                        <div
                                            class="sba-v-vol"
                                            :data-ba-volume-head="isVolFirstInList(visibleVChapters.list, vi)!.id"
                                            @dblclick="startRename('volume', isVolFirstInList(visibleVChapters.list, vi)!.id)"
                                            @contextmenu="onVolumeMenu($event, isVolFirstInList(visibleVChapters.list, vi)!.id)"
                                        >
                                            <span class="sba-vol-n">{{ isVolFirstInList(visibleVChapters.list, vi)!.label }}</span>
                                            <span v-if="renaming?.kind === 'volume' && renaming.id === isVolFirstInList(visibleVChapters.list, vi)!.id" class="sba-rename-wrap">
                                                <Input
                                                    v-model="renameText"
                                                    size="sm"
                                                    variant="inline"
                                                    class="sba-rename is-vol"
                                                    :placeholder="bt('volumeTitle')"
                                                    :aria-label="bt('volumeTitle')"
                                                    data-ba-rename
                                                    @keydown="onRenameKey"
                                                    @blur="commitRename"
                                                />
                                            </span>
                                            <span v-else class="sba-v-vol-title">{{ isVolFirstInList(visibleVChapters.list, vi)!.title }}</span>
                                            <IconButton
                                                size="xs"
                                                focus-ring="inset"
                                                icon-class="i-lucide-ellipsis"
                                                :aria-label="bt('volumeActions')"
                                                @click="onVolumeMenu($event, isVolFirstInList(visibleVChapters.list, vi)!.id)"
                                            />
                                        </div>
                                    </div>

                                    <section
                                        class="sba-v-ch"
                                        :class="{
                                            'is-rail': povLineVisible,
                                            'is-current': selectedChapterId === ch.id,
                                            'is-head-selected': sel?.kind === 'chapter' && sel.id === ch.id,
                                            'is-kbd': kbdMode && sel?.kind === 'chapter' && sel.id === ch.id,
                                            'is-drop-target': dragTargetChapterId === ch.id,
                                        }"
                                        :style="povLineVisible ? {'--rail-rows': String(3 + Math.max(1, (shownData.cards.get(ch.id) ?? EMPTY_CARDS).length))} : undefined"
                                        :data-ba-v-chapter="ch.id"
                                        :data-ba-v-chapter-idx="visibleVChapters.start + vi"
                                    >
                                        <template v-if="povLineVisible">
                                            <!-- 视角线模式：二列网格左轨右框，全部格显式定行，章边框与选中环精准叠盖右列 -->
                                            <div class="sba-v-ch-frame" aria-hidden="true" />
                                            <div class="sba-v-ch-ring" aria-hidden="true" />

                                            <StoryBeatArrangeRailGutter
                                                mode="pass"
                                                pass-phase="before"
                                                :style="{gridColumn: 1, gridRow: 1}"
                                                :packing="railPacking"
                                                :lifecycles="cardLifecycles"
                                                :chapter-order="ch.order"
                                                :cards="shownData.cards.get(ch.id) ?? EMPTY_CARDS"
                                                :active-focus-pov-id="activePovFocusId"
                                                @hover-pov="(id) => (hoveredPovId = id)"
                                                @toggle-pov="togglePinPov"
                                            />
                                            <header
                                                class="sba-v-ch-head"
                                                :style="{gridColumn: 2, gridRow: 1}"
                                                :data-ba-chapter-head="ch.id"
                                                role="button"
                                                :tabindex="canvasTabStop?.kind === 'chapter' && canvasTabStop.id === ch.id ? 0 : -1"
                                                @click="onChapterHeadClick(ch.id)"
                                                @contextmenu="onChapterMenu($event, ch.id)"
                                            >
                                                <span class="sba-col-num">{{ ch.label }}</span>
                                                <span v-if="renaming?.kind === 'chapter' && renaming.id === ch.id" class="sba-rename-wrap">
                                                    <Input
                                                        v-model="renameText"
                                                        size="sm"
                                                        variant="inline"
                                                        class="sba-rename"
                                                        :placeholder="bt('chapterTitleOptional')"
                                                        :aria-label="bt('chapterTitle')"
                                                        data-ba-rename
                                                        @click.stop
                                                        @keydown="onRenameKey"
                                                        @blur="commitRename"
                                                    />
                                                </span>
                                                <span v-else class="sba-col-title" :class="{'is-empty': !ch.title}" @dblclick.stop="startRename('chapter', ch.id)">{{ ch.title || bt("untitled") }}</span>
                                                <template v-if="!(renaming?.kind === 'chapter' && renaming.id === ch.id)">
                                                    <span v-if="decor.chapterWorlds.get(ch.id)?.showOnHead" class="sba-ch-world" data-ba-chapter-world>
                                                        <span class="i-lucide-git-branch sba-ch-world-ico" aria-hidden="true" />
                                                        {{ decor.chapterWorlds.get(ch.id)!.worldName }}
                                                    </span>
                                                    <span v-if="store.pendingChapterOps.value.has(ch.id)" class="sba-col-pending" data-ba-ch-pending>{{ bt("editing") }}</span>
                                                    <span v-if="selectedChapterId === ch.id" class="sba-col-cur">{{ bt("current") }}</span>
                                                    <span class="sba-col-count" :data-ba-ch-count="ch.id">{{ bt("tellings3", {count: chapterCounts.get(ch.id) ?? 0}) }}</span>
                                                    <IconButton size="xs" focus-ring="inset" icon-class="i-lucide-plus" :aria-label="bt('tellABeatInThisChapter')" data-ba-nodrag :data-ba-col-add="ch.id" @click.stop="openColAddPick(ch.id)" />
                                                    <IconButton size="xs" focus-ring="inset" icon-class="i-lucide-ellipsis" :aria-label="bt('chapterActions')" data-ba-nodrag :data-ba-ch-more="ch.id" @click.stop="onChapterMenu($event, ch.id)" />
                                                </template>
                                            </header>

                                            <StoryBeatArrangeRailGutter
                                                mode="gap"
                                                :gap-height="7"
                                                :card-index="0"
                                                :style="{gridColumn: 1, gridRow: 2}"
                                                :packing="railPacking"
                                                :lifecycles="cardLifecycles"
                                                :chapter-order="ch.order"
                                                :cards="shownData.cards.get(ch.id) ?? EMPTY_CARDS"
                                                :active-focus-pov-id="activePovFocusId"
                                                @hover-pov="(id) => (hoveredPovId = id)"
                                                @toggle-pov="togglePinPov"
                                            />
                                            <div class="sba-v-pad-top" :style="{gridColumn: 2, gridRow: 2}" aria-hidden="true" />

                                            <template v-if="(shownData.cards.get(ch.id) ?? EMPTY_CARDS).length > 0">
                                                <template v-for="(card, ci) in shownData.cards.get(ch.id) ?? EMPTY_CARDS" :key="card.key">
                                                    <StoryBeatArrangeRailGutter
                                                        mode="card"
                                                        :card-index="ci"
                                                        :card="card"
                                                        :style="{gridColumn: 1, gridRow: ci + 3}"
                                                        :packing="railPacking"
                                                        :lifecycles="cardLifecycles"
                                                        :chapter-order="ch.order"
                                                        :cards="shownData.cards.get(ch.id) ?? EMPTY_CARDS"
                                                        :active-focus-pov-id="activePovFocusId"
                                                        :is-selected="selectedCardKey === card.key"
                                                        :is-dimmed="isCardPovDimmed(card) || Boolean(activeThreadCardKeys && !activeThreadCardKeys.has(card.key))"
                                                        @hover-pov="(id) => (hoveredPovId = id)"
                                                        @toggle-pov="togglePinPov"
                                                    />
                                                    <div class="sba-v-card-cell" :style="{gridColumn: 2, gridRow: ci + 3}">
                                                        <StoryBeatArrangeCard
                                                            :card="card"
                                                            :decor="decor.cards.get(card.key)!"
                                                            :row-decors="decor.rows"
                                                            :index-in-chapter="ci"
                                                            :selected-kind="sel?.kind === 'telling' || sel?.kind === 'card' ? sel.kind : null"
                                                            :selected-id="sel?.kind === 'telling' || sel?.kind === 'card' ? sel.id : null"
                                                            :kbd-mode="kbdMode"
                                                            :tab-stop-kind="canvasTabStop?.kind === 'telling' || canvasTabStop?.kind === 'card' ? canvasTabStop.kind : null"
                                                            :tab-stop-id="canvasTabStop?.kind === 'telling' || canvasTabStop?.kind === 'card' ? canvasTabStop.id : null"
                                                            :hole-ids="holeIds"
                                                            :lifted-ids="liftedIds"
                                                            :recent-ids="recent"
                                                            :prev-link="continuations.prevByCardKey.get(card.key) ?? null"
                                                            :next-link="continuations.nextByCardKey.get(card.key) ?? null"
                                                            :scene-untold="card.sceneId ? (sceneUntoldMap.get(card.sceneId) ?? EMPTY_UNTOLD) : EMPTY_UNTOLD"
                                                            :untold-expanded="expandedUntoldCards.has(card.key)"
                                                            :thread-matched="Boolean(activeThreadCardKeys && activeThreadCardKeys.has(card.key))"
                                                            :thread-dimmed="Boolean(activeThreadCardKeys && !activeThreadCardKeys.has(card.key))"
                                                            :thread-hue="activeThreadHue"
                                                            :pov-dimmed="isCardPovDimmed(card)"
                                                            @select-card="onCardSelect"
                                                            @select-row="onRowSelect"
                                                            @open-edit="onOpenEdit"
                                                            @context-card="onCardContext"
                                                            @context-row="onRowContext"
                                                            @toggle-break="toggleBreak"
                                                            @go-elsewhere="goElsewhere"
                                                            @jump-link="onContinueJump"
                                                            @toggle-untold="toggleCardUntold"
                                                            @tell-untold="onTellCardUntold"
                                                        />
                                                    </div>
                                                </template>
                                            </template>
                                            <template v-else>
                                                <StoryBeatArrangeRailGutter
                                                    mode="pass"
                                                    pass-phase="before"
                                                    :style="{gridColumn: 1, gridRow: 3}"
                                                    :packing="railPacking"
                                                    :lifecycles="cardLifecycles"
                                                    :chapter-order="ch.order"
                                                    :cards="EMPTY_CARDS"
                                                    :active-focus-pov-id="activePovFocusId"
                                                    @hover-pov="(id) => (hoveredPovId = id)"
                                                    @toggle-pov="togglePinPov"
                                                />
                                                <div class="sba-v-card-cell" :style="{gridColumn: 2, gridRow: 3}">
                                                    <div class="sba-empty-col" :data-ba-empty="ch.id" @click="onChapterHeadClick(ch.id)">{{ bt("anEmptyChapter") }}</div>
                                                </div>
                                            </template>

                                            <StoryBeatArrangeRailGutter
                                                mode="pass"
                                                pass-phase="after"
                                                :fade-bottom="visibleVChapters.start + vi === shownData.chapters.length - 1"
                                                :style="{gridColumn: 1, gridRow: Math.max(1, (shownData.cards.get(ch.id) ?? EMPTY_CARDS).length) + 3}"
                                                :packing="railPacking"
                                                :lifecycles="cardLifecycles"
                                                :chapter-order="ch.order"
                                                :cards="shownData.cards.get(ch.id) ?? EMPTY_CARDS"
                                                :active-focus-pov-id="activePovFocusId"
                                                @hover-pov="(id) => (hoveredPovId = id)"
                                                @toggle-pov="togglePinPov"
                                            />
                                            <div
                                                class="sba-v-pad-bot"
                                                :style="{gridColumn: 2, gridRow: Math.max(1, (shownData.cards.get(ch.id) ?? EMPTY_CARDS).length) + 3}"
                                                aria-hidden="true"
                                            />
                                        </template>

                                        <template v-else>
                                            <header
                                                class="sba-v-ch-head"
                                                :data-ba-chapter-head="ch.id"
                                                role="button"
                                                :tabindex="canvasTabStop?.kind === 'chapter' && canvasTabStop.id === ch.id ? 0 : -1"
                                                @click="onChapterHeadClick(ch.id)"
                                                @contextmenu="onChapterMenu($event, ch.id)"
                                            >
                                                <span class="sba-col-num">{{ ch.label }}</span>
                                                <span v-if="renaming?.kind === 'chapter' && renaming.id === ch.id" class="sba-rename-wrap">
                                                    <Input
                                                        v-model="renameText"
                                                        size="sm"
                                                        variant="inline"
                                                        class="sba-rename"
                                                        :placeholder="bt('chapterTitleOptional')"
                                                        :aria-label="bt('chapterTitle')"
                                                        data-ba-rename
                                                        @click.stop
                                                        @keydown="onRenameKey"
                                                        @blur="commitRename"
                                                    />
                                                </span>
                                                <span v-else class="sba-col-title" :class="{'is-empty': !ch.title}" @dblclick.stop="startRename('chapter', ch.id)">{{ ch.title || bt("untitled") }}</span>
                                                <template v-if="!(renaming?.kind === 'chapter' && renaming.id === ch.id)">
                                                    <span v-if="decor.chapterWorlds.get(ch.id)?.showOnHead" class="sba-ch-world" data-ba-chapter-world>
                                                        <span class="i-lucide-git-branch sba-ch-world-ico" aria-hidden="true" />
                                                        {{ decor.chapterWorlds.get(ch.id)!.worldName }}
                                                    </span>
                                                    <span v-if="store.pendingChapterOps.value.has(ch.id)" class="sba-col-pending" data-ba-ch-pending>{{ bt("editing") }}</span>
                                                    <span v-if="selectedChapterId === ch.id" class="sba-col-cur">{{ bt("current") }}</span>
                                                    <span class="sba-col-count" :data-ba-ch-count="ch.id">{{ bt("tellings3", {count: chapterCounts.get(ch.id) ?? 0}) }}</span>
                                                    <IconButton size="xs" focus-ring="inset" icon-class="i-lucide-plus" :aria-label="bt('tellABeatInThisChapter')" data-ba-nodrag :data-ba-col-add="ch.id" @click.stop="openColAddPick(ch.id)" />
                                                    <IconButton size="xs" focus-ring="inset" icon-class="i-lucide-ellipsis" :aria-label="bt('chapterActions')" data-ba-nodrag :data-ba-ch-more="ch.id" @click.stop="onChapterMenu($event, ch.id)" />
                                                </template>
                                            </header>

                                            <div class="sba-v-ch-cards">
                                                <template v-if="(shownData.cards.get(ch.id) ?? EMPTY_CARDS).length > 0">
                                                    <StoryBeatArrangeCard
                                                        v-for="(card, ci) in shownData.cards.get(ch.id) ?? EMPTY_CARDS"
                                                        :key="card.key"
                                                        :card="card"
                                                        :decor="decor.cards.get(card.key)!"
                                                        :row-decors="decor.rows"
                                                        :index-in-chapter="ci"
                                                        :selected-kind="sel?.kind === 'telling' || sel?.kind === 'card' ? sel.kind : null"
                                                        :selected-id="sel?.kind === 'telling' || sel?.kind === 'card' ? sel.id : null"
                                                        :kbd-mode="kbdMode"
                                                        :tab-stop-kind="canvasTabStop?.kind === 'telling' || canvasTabStop?.kind === 'card' ? canvasTabStop.kind : null"
                                                        :tab-stop-id="canvasTabStop?.kind === 'telling' || canvasTabStop?.kind === 'card' ? canvasTabStop.id : null"
                                                        :hole-ids="holeIds"
                                                        :lifted-ids="liftedIds"
                                                        :recent-ids="recent"
                                                        :prev-link="continuations.prevByCardKey.get(card.key) ?? null"
                                                        :next-link="continuations.nextByCardKey.get(card.key) ?? null"
                                                        :scene-untold="card.sceneId ? (sceneUntoldMap.get(card.sceneId) ?? EMPTY_UNTOLD) : EMPTY_UNTOLD"
                                                        :untold-expanded="expandedUntoldCards.has(card.key)"
                                                        :thread-matched="Boolean(activeThreadCardKeys && activeThreadCardKeys.has(card.key))"
                                                        :thread-dimmed="Boolean(activeThreadCardKeys && !activeThreadCardKeys.has(card.key))"
                                                        :thread-hue="activeThreadHue"
                                                        :pov-dimmed="isCardPovDimmed(card)"
                                                        @select-card="onCardSelect"
                                                        @select-row="onRowSelect"
                                                        @open-edit="onOpenEdit"
                                                        @context-card="onCardContext"
                                                        @context-row="onRowContext"
                                                        @toggle-break="toggleBreak"
                                                        @go-elsewhere="goElsewhere"
                                                        @jump-link="onContinueJump"
                                                        @toggle-untold="toggleCardUntold"
                                                        @tell-untold="onTellCardUntold"
                                                    />
                                                </template>
                                                <div v-else class="sba-empty-col" :data-ba-empty="ch.id" @click="onChapterHeadClick(ch.id)">{{ bt("anEmptyChapter") }}</div>
                                            </div>
                                        </template>
                                    </section>

                                    <!-- 视角线模式下的章间 14px 衔接桥，保证竖轨跨章不留断口 -->
                                    <div
                                        v-if="povLineVisible && visibleVChapters.start + vi < shownData.chapters.length - 1"
                                        class="sba-v-rail-bridge"
                                        aria-hidden="true"
                                    >
                                        <StoryBeatArrangeRailGutter
                                            mode="pass"
                                            pass-phase="after"
                                            :packing="railPacking"
                                            :lifecycles="cardLifecycles"
                                            :chapter-order="ch.order"
                                            :cards="shownData.cards.get(ch.id) ?? EMPTY_CARDS"
                                            :active-focus-pov-id="activePovFocusId"
                                            @hover-pov="(id) => (hoveredPovId = id)"
                                            @toggle-pov="togglePinPov"
                                        />
                                        <span />
                                    </div>
                                </template>

                                <div v-if="visibleVChapters.end < shownData.chapters.length" class="sba-v-window-hint">
                                    <Button size="xs" variant="ghost" icon-class="i-lucide-arrow-down" @click="vAnchorIdx = Math.min(shownData.chapters.length - 1, visibleVChapters.end + 8)">{{ bt("showLaterChapters", {value: visibleVChapters.end + 1, n: shownData.chapters.length}) }}</Button>
                                </div>

                                <!-- 纵向模式下的空卷占位 -->
                                <template v-for="g in shownData.groups" :key="g.volume?.id ?? 'none'">
                                    <div
                                        v-if="g.volume && g.chapters.length === 0"
                                        class="sba-v-vol"
                                        :data-ba-volume-head="g.volume.id"
                                        @dblclick="startRename('volume', g.volume.id)"
                                        @contextmenu="onVolumeMenu($event, g.volume.id)"
                                    >
                                        <span class="sba-vol-n">{{ g.volume.label }}</span>
                                        <span v-if="renaming?.kind === 'volume' && renaming.id === g.volume.id" class="sba-rename-wrap">
                                            <Input
                                                v-model="renameText"
                                                size="sm"
                                                variant="inline"
                                                class="sba-rename is-vol"
                                                :placeholder="bt('volumeTitle')"
                                                :aria-label="bt('volumeTitle')"
                                                data-ba-rename
                                                @keydown="onRenameKey"
                                                @blur="commitRename"
                                            />
                                        </span>
                                        <span v-else class="sba-v-vol-title">{{ g.volume.title || bt("untitled") }}</span>
                                        <Button size="xs" variant="ghost" focus-ring="inset" icon-class="i-lucide-plus" :data-ba-add-chapter="g.volume.id" @click="newChapter(g.volume.id, null)">{{ bt("newChapter") }}</Button>
                                        <IconButton size="xs" focus-ring="inset" icon-class="i-lucide-ellipsis" :aria-label="bt('volumeActions')" @click="onVolumeMenu($event, g.volume.id)" />
                                    </div>
                                </template>

                                <div class="sba-v-add" data-ba-add>
                                    <Button size="sm" variant="ghost" focus-ring="inset" icon-class="i-lucide-plus" :data-ba-add-chapter="shownData.groups.at(-1)?.volume?.id ?? ''" @click="newChapter(shownData.groups.at(-1)?.volume?.id ?? null, null)">{{ bt("addChapter") }}</Button>
                                </div>
                            </div>
                        </div>

                        <!-- 空书（plot.chapter-arrange 输出 3） -->
                        <div v-else class="sba-emptybook" data-ba-emptybook>
                            <div class="sba-empty-box">
                                <span class="i-lucide-book-open sba-empty-ico" aria-hidden="true" />
                                <p class="sba-empty-title">{{ bt("noChaptersYet") }}</p>
                                <Button variant="primary" icon-class="i-lucide-plus" :disabled="props.readonly" data-ba-first-chapter @click="newChapter(null, null)">{{ bt("createChapter1") }}</Button>
                            </div>
                        </div>

                        <!-- 按标签穿线覆盖层（纯叠加不推开排版，单轴/多视角/纵排通用） -->
                        <StoryBeatArrangeThreadOverlay
                            v-if="hasChapters"
                            :thread="activeThread"
                            :chapters="shownData.chapters"
                            :cards-by-chapter="shownData.cards"
                            :scroll-el="scrollRef"
                            :direction="dir"
                            :layout="isLanes ? 'lanes' : 'single'"
                            :selected-card-key="selectedCardKey"
                            :measure-key="threadMeasureKey"
                            :dock-reserve-px="threadDockReservePx"
                            :sticky-left-px="isLanes ? 216 : 0"
                            :sticky-top-px="isLanes ? (hasAnyTier1 ? 66 : 46) : 0"
                            :suspend-measure="splitMotion"
                            @jump-to-card="onThreadJump"
                        />

                        <!-- 底部因果浮条（限定在画布宽度内，绝不越过侧栏或编辑窗） -->
                        <StoryBeatArrangeDock :dock="causalDock" :compact="dockCompact" @jump="onDockJump" @edit="openEdit" @close="dockDismissed = true" />

                        <!-- 状态行与拒绝提示 -->
                        <Transition name="sba-fade">
                            <div v-if="refusal" :key="refusal.token" class="sba-refuse" role="alert" data-ba-refusal>{{ refusal.text }}</div>
                        </Transition>
                        <div class="sba-status" :class="{'is-on': Boolean(activeNotice), 'has-dock': Boolean(causalDock), 'has-action': Boolean(activeNotice && 'action' in activeNotice && activeNotice.action)}" role="status" aria-live="polite" data-ba-status>
                            <span>{{ activeNotice?.text }}</span>
                            <Button
                                v-if="activeNotice && 'action' in activeNotice && activeNotice.action"
                                size="xs"
                                variant="secondary"
                                class="sba-status-action"
                                @click="activeNotice.action.run()"
                                >{{ activeNotice.action.label }}</Button
                            >
                        </div>
                        </div>
                        <div v-if="hasChapters && $slots.strands && props.strandsEdge === 'bottom'" class="sba-strands-slot" data-ba-strands-edge="bottom" @wheel="onAxisWheel"><slot name="strands" :axis="axis" /></div>
                    </div>

                    <!-- 编辑窗停靠位 -->
                    <div :id="editDockId" class="sba-edit-dock" :class="`is-${dockSide}`" :style="dockStyle" data-ba-edit-dock />

                    <!-- 全书章号条：横排贴画布上沿、纵排贴画布右边、窄画布收成 12px 细轨 -->
                    <ViewportRuler
                        v-if="hasChapters"
                        :orientation="dir"
                        :thin="rulerThin"
                        :groups="data.groups"
                        :chapters="data.chapters"
                        :chapter-counts="chapterCounts"
                        :selected-beat-chapters="selectedBeatChapters"
                        @jump="onRulerJump"
                        @jump-volume="onRulerJumpVolume"
                        @scrub="onRulerScrub"
                    />
                </div>
            </template>

            <template #panel-side>
                <StoryBeatArrangeSide v-if="!sideHosted" class="sba-side-pane" v-show="sideOpen || splitMotion" ref="sideRef" v-bind="sideProps" />
            </template>
        </Splitter>

        <!-- 编排景里侧栏的内容在右岛；目标元素由右岛给，右岛收着时没有，也就不画 -->
        <Teleport v-if="poolHost !== null" :to="poolHost">
            <div ref="islandSideRef" class="sba-island-side" @keydown="onRootKeydown" @pointerdown.capture="onRootPointerDown">
                <StoryBeatArrangeSide ref="sideRef" v-bind="sideProps" />
            </div>
        </Teleport>

        <!-- 拖动虚影 + 动作胶囊 -->
        <Teleport to="body" :disabled="!sideHosted">
            <div v-if="drag || ghostSettle" ref="ghostRef" class="sba-ghost" :class="[`is-${dragKind ?? 'none'}`, {'is-floating': sideHosted}]" :style="sideHosted ? {zIndex: NB_Z_INDEX.dragFeedback} : undefined" data-drag-feedback aria-hidden="true">
                <div class="sba-ghost-card">
                    <div class="sba-ghost-line">
                        <span v-if="dragKind === 'retell'" class="i-lucide-plus sba-ghost-plus" />
                        <span class="sba-ghost-text">{{ (drag ?? ghostSettle)!.src.texts[0] }}</span>
                    </div>
                    <span v-for="(t, i) in (drag ?? ghostSettle)!.src.texts.slice(1, 3)" :key="i" class="sba-ghost-text">{{ t }}</span>
                    <span v-if="(drag ?? ghostSettle)!.src.texts.length > 3" class="sba-ghost-more">{{ bt("inTotal", {drag: (drag ?? ghostSettle)!.src.texts.length}) }}</span>
                </div>
                <span v-if="drag" class="sba-ghost-label" :class="{'is-refused': Boolean(preview?.refusal)}" data-ba-drag-label>{{ dragLabel }}</span>
            </div>
        </Teleport>
        <div v-if="dragActive" class="sba-drag-shield" data-drag-feedback />

        <!-- 编辑一拍窗口（与因果网共用 StoryBeatNetEdit） -->
        <StoryBeatNetEdit
            ref="editRef"
            :open="editOpen"
            :data="realEditHost.panel.value"
            :pick-at="editPickAt"
            :dock="`#${editDockId}`"
            :width="EDIT.w"
            :max-height="editMaxH"
            :parse="realEditHost.parse"
            :preview="realEditHost.preview"
            :tellings="realEditHost.tellings.value"
            :perspectives="realEditHost.perspectives.value"
            telling-go
            telling-add
            :readonly="props.readonly"
            :readonly-reason="props.readonlyReason"
            :saving="store.busy.value"
            :field-errors="realEditHost.fieldErrors.value"
            @close="closeEdit"
            @text="realEditHost.handlers.text"
            @description="realEditHost.handlers.description"
            @certainty="realEditHost.handlers.certainty"
            @booked="realEditHost.handlers.booked"
            @opening="realEditHost.handlers.opening"
            @ending="realEditHost.handlers.ending"
            @standalone="realEditHost.handlers.standalone"
            @order="realEditHost.handlers.order"
            @take-out="realEditHost.handlers.takeOut"
            @join-scene="realEditHost.handlers.joinScene"
            @participants="realEditHost.handlers.participants"
            @place="realEditHost.handlers.place"
            @tags="realEditHost.handlers.tags"
            @tag-create-attach="realEditHost.handlers.tagCreateAttach"
            @tag-update="realEditHost.handlers.tagUpdate"
            @tag-delete="realEditHost.handlers.tagDelete"
            @time-add="realEditHost.handlers.timeAdd"
            @time-remove="realEditHost.handlers.timeRemove"
            @time-edge="realEditHost.handlers.timeEdge"
            @pick="realEditHost.handlers.pick"
            @why="realEditHost.handlers.why"
            @unlink="realEditHost.handlers.unlink"
            @go="realEditHost.handlers.go"
            @telling-go="(tid: string) => selectAndReveal({kind: 'telling', id: tid}, false, true)"
            @telling-perspective="realEditHost.handlers.tellingPerspective"
            @telling-remove="realEditHost.handlers.tellingRemove"
            @telling-add="realEditHost.handlers.tellingAdd"
        >
            <template #pick>
                <StoryBeatNetFind
                    ref="editFindRef"
                    :idx="idx"
                    :index="editFindIndex"
                    :query="EMPTY_QUERY"
                    :count="null"
                    :selected-id="editBeatId"
                    :pick="editPickView"
                    @pick-text="(t: string) => (editPickText = t)"
                    @pick-move="moveEditPick"
                    @pick-choose="chooseEditPick"
                    @pick-highlight="(id: string) => (editPickActive = id)"
                    @pick-cancel="endEditPick()"
                />
            </template>
        </StoryBeatNetEdit>

        <!-- 新建 / 编辑视角窗口：浮在页面上（视角不对着画布上的哪一张卡，不必为它让出一条），与编辑一拍窗口互斥 -->
        <StoryBeatArrangePovEdit
            :open="povEditOpen"
            :width="EDIT.w"
            :idx="idx"
            :pov-id="povEditId"
            :chapters="data.chapters"
            :delete-refusal="povDeleteRefusal"
            :save-error="povSaveError"
            :people-options="povPeopleOptions"
            :place-options="povPlaceOptions"
            :merge-open="povMergeOpen"
            @close="closePovEdit"
            @create="onCreatePov"
            @save="onSavePov"
            @delete="onDeletePov"
            @merge="onMergePov"
            @update:merge-open="(v: boolean) => (povMergeOpen = v)"
        />

        <ContextMenu :open="Boolean(ctxMenu)" :x="ctxMenu?.x ?? 0" :y="ctxMenu?.y ?? 0" :items="ctxMenu?.items ?? []" @request-close="onCtxClose" @update:open="(v: boolean) => !v && onCtxClose()" />

        <!-- 挑一章（跳到 / 讲进 / 再讲一次到 / 挪到） -->
        <QuickPick
            :open="Boolean(chapterPick)"
            :query="pickQuery"
            :items="pickItems"
            :active-id="pickActive"
            :title="chapterPick ? PICK_TITLE[chapterPick.mode] : ''"
            :placeholder="chapterPick ? bt('typeAChapterNumberOrTitle', {value: PICK_TITLE[chapterPick.mode]}) : bt('typeAChapterNumberOrTitle2')"
            :empty-text="bt('noSuchChapter')"
            :restore-focus="false"
            data-ba-chapter-pick
            @closed="focusSelSoon"
            @update:open="(v: boolean) => !v && (chapterPick = null)"
            @update:query="(q: string) => (pickQuery = q)"
            @update:active-id="(id: string | null) => (pickActive = id)"
            @accept="acceptPick"
        />

        <!-- 列头“+”往这章讲进一拍 -->
        <QuickPick
            :open="Boolean(colAddChapterId)"
            :query="colAddQuery"
            :items="colAddItems"
            :active-id="colAddActive"
            :title="colAddTitle"
            :placeholder="bt('findUntoldBeatsKeywordOrScene')"
            :empty-text="data.untold.length === 0 ? bt('everyBeatHasBeenTold') : bt('noMatchingBeats')"
            :restore-focus="false"
            data-ba-col-add-pick
            @closed="focusSelSoon"
            @update:open="(v: boolean) => !v && (colAddChapterId = null)"
            @update:query="(q: string) => (colAddQuery = q)"
            @update:active-id="(id: string | null) => (colAddActive = id)"
            @accept="acceptColAddPick"
        />

        <!-- 图例与按键表 -->
        <Popover :open="legendOpen" :anchor="legendAnchor" side="bottom" align="end" :label="bt('legendAndKeys')" @update:open="(v: boolean) => (legendOpen = v)">
            <div class="sba-legend" data-ba-legend>
                <section class="sba-legend-sec">
                    <h4 class="sba-legend-h">{{ bt("keys") }}</h4>
                    <dl class="sba-keys">
                        <template v-for="k in KEYS" :key="k.keys">
                            <dt><kbd class="sba-kbd">{{ k.keys }}</kbd></dt>
                            <dd>{{ k.what }}</dd>
                        </template>
                    </dl>
                </section>
            </div>
        </Popover>
    </div>
</template>

<style scoped>
.sba {
    position: relative;
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-height: 0;
    overflow: hidden;
    /* 画布统一消费与编辑区正文一致的洁净纸面（--panel-surface），章列微沉一档，拍卡在列内清晰浮出；穿线与视角轨描边取同一个底色。 */
    --sba-canvas: var(--panel-surface);
    /* 写到的那一章用朱砂，口径同节奏带与伏笔脉络轴。 */
    --sba-now: var(--status-danger);
    background: var(--sba-canvas);
    color: var(--text-main);
    font-family: var(--font-ui);
}
.sba:focus {
    outline: none;
}
/* 挂载时才量得到宽度、定下侧栏开不开；那一次直接就位，不播收起的过渡。 */
.sba[data-ba-ready="false"] {
    --nb-layout-motion-move: 0ms;
}

/* ---- 顶栏三组（承袭旧版 .sa-head） ---- */
.sba-head {
    display: flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
    height: 44px;
    padding: 0 12px;
    overflow: hidden;
    background: var(--panel-surface);
    border-bottom: var(--border-w) solid var(--divider);
    z-index: 10;
}
/* 编排景里它就是岛头：与画布同一张纸，底线两端缩进。 */
.sba.is-hosted .sba-head {
    position: relative;
    height: 46px;
    background: var(--sba-canvas);
    border-bottom: 0;
}
.sba.is-hosted .sba-head::after {
    content: "";
    position: absolute;
    right: 14px;
    bottom: 0;
    left: 14px;
    border-bottom: var(--border-w) solid var(--divider);
}
.sba-head-sep {
    width: var(--border-w);
    height: 18px;
    background: var(--divider);
    margin: 0 2px;
    flex-shrink: 0;
}
.sba-head-group {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
}
.sba-head-group.is-context {
    flex: 1 1 0;
}
.sba-head-group.is-view {
    flex: 0 0 auto;
}
.sba-head-group.is-actions {
    flex: 1 1 0;
    justify-content: flex-end;
}
.sba.is-narrow .sba-head {
    gap: 6px;
    padding: 0 8px;
}
.sba.is-narrow .sba-head-group.is-context {
    flex: 1 1 auto;
    overflow: hidden;
}
.sba.is-narrow .sba-head-group.is-actions {
    flex: 0 0 auto;
    gap: 3px;
}
.sba.is-narrow .sba-ch-nav {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
}
.sba.is-narrow .sba-ch-jump {
    flex: 0 1 auto;
    min-width: 0;
    max-width: 100%;
    overflow: hidden;
}
.sba.is-ultra-narrow .sba-head {
    gap: 4px;
    padding: 0 6px;
}
.sba.is-ultra-narrow .sba-ch-jump-t,
.sba.is-ultra-narrow [data-ba-undo],
.sba.is-ultra-narrow [data-ba-redo] {
    display: none;
}

.sba-return-btn {
    flex-shrink: 0;
    color: var(--accent-main);
    font-weight: var(--weight-medium);
}
.sba-ch-nav {
    display: inline-flex;
    align-items: center;
    gap: 2px;
    min-width: 0;
}
.sba-ch-jump {
    max-width: 220px;
    gap: 5px;
    padding: 0 7px;
}
.sba-ch-jump-n {
    flex-shrink: 0;
    font-weight: var(--weight-strong);
    font-variant-numeric: tabular-nums;
}
.sba-ch-jump-t {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--font-display);
    color: var(--text-secondary);
}
.sba-ch-jump-ico {
    flex-shrink: 0;
    width: 12px;
    height: 12px;
    color: var(--text-muted);
}
.sba-book-name {
    font-family: var(--font-display);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    color: var(--text-main);
}
.sba-stats {
    flex-shrink: 0;
    padding: 2px 7px;
    border-radius: var(--radius-control);
    color: var(--text-muted);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
    user-select: none;
}
.sba.is-narrow .sba-stats {
    display: none;
}
.sba-idle-anchor {
    display: inline-block;
    flex-shrink: 0;
    width: 8px;
    height: 20px;
}

.sba-anchor-wrap {
    display: inline-flex;
    align-items: center;
}
.sba-view-pop {
    display: flex;
    flex-direction: column;
    gap: 10px;
    min-width: 220px;
}
.sba-view-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
}
.sba-view-label {
    font-size: var(--text-xs);
    color: var(--text-secondary);
}
.sba-thread-ctrl {
    display: inline-flex;
    align-items: center;
    gap: 2px;
}
.sba-thread-btn {
    max-width: 156px;
    gap: 5px;
    padding: 0 7px;
}
.sba-thread-btn.is-on {
    border-color: color-mix(in srgb, var(--thread-hue, var(--accent-main)) 42%, var(--border-color));
    background: color-mix(in srgb, var(--thread-hue, var(--accent-main)) 11%, var(--bg-panel));
}
.sba-thread-dot {
    flex-shrink: 0;
    width: 8px;
    height: 8px;
    border-radius: var(--radius-pill);
    background: var(--thread-hue, var(--accent-main));
}
.sba-thread-ico {
    flex-shrink: 0;
    width: 13px;
    height: 13px;
    color: var(--text-secondary);
}
.sba-thread-lbl {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}
.sba-thread-caret {
    flex-shrink: 0;
    width: 12px;
    height: 12px;
    color: var(--text-muted);
}
.sba-thread-item-meta {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
}
.sba-thread-item-dot {
    width: 7px;
    height: 7px;
    border-radius: var(--radius-pill);
    flex-shrink: 0;
}

/* ---- 主区 ---- */
.sba-split {
    flex: 1 1 auto;
    min-height: 0;
}
.sba-canvas {
    position: relative;
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-height: 0;
    overflow: hidden;
    background: var(--sba-canvas);
}
/* 尺寸容器：跨章伏笔展开时按它的高收（`ArrangeStrands`）。 */
.sba-stage {
    position: relative;
    container-type: size;
    display: flex;
    flex-direction: column;
    flex: 1 1 auto;
    min-height: 0;
    overflow: hidden;
}
/* 章列与浮在它上面的东西（穿线、因果浮条、状态行）；节奏带在它上面，跨章伏笔在它上面或下面，不互相遮挡。 */
.sba-board {
    position: relative;
    flex: 1 1 0;
    min-height: 0;
    overflow: hidden;
}
.sba-rhythm-slot,
.sba-strands-slot {
    flex-shrink: 0;
}
.sba-axis-clip,
.sba-strands-slot {
    position: relative;
    min-width: 0;
    overflow: hidden;
}
/* 侧栏贴着纸面，靠细线与微温底区分。 */
.sba-side-pane {
    background: var(--panel-surface);
}
.sba-island-side {
    height: 100%;
    min-height: 0;
    outline: none;
}
.sba-scroll {
    position: absolute;
    inset: 0;
    overflow: auto;
    outline: none;
}
.sba-scroll.is-horizontal {
    overflow-x: auto;
    overflow-y: hidden;
}
.sba-scroll.is-horizontal.is-lanes {
    overflow-x: auto;
    overflow-y: auto;
}
.sba-scroll.is-vertical {
    overflow-x: hidden;
    overflow-y: auto;
}

/* ---- 横向：独立纵滚整列面板（承袭旧版 .sa-h-col） ---- */
.sba-h-track {
    position: relative;
    height: 100%;
    min-height: 100%;
}
/* 使用 left 定位而非 left:0 + translateX，避免点击或聚焦右侧列内按钮时浏览器按布局坐标 0 把横向滚动条拉回第 1 章 */
.sba-h-col {
    position: absolute;
    top: 12px;
    bottom: 12px;
    display: flex;
    flex-direction: column;
    contain: layout style;
    background: color-mix(in srgb, var(--bg-subtle) 64%, var(--panel-surface));
    border: 1px solid var(--border-color);
    border-radius: var(--radius-panel);
    transition:
        border-color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout),
        background-color var(--motion-fast) var(--ease-layout);
}
:root[data-nb-appearance="dark"] .sba-h-col {
    background: color-mix(in srgb, var(--bg-sidebar) 76%, var(--panel-surface));
}
/* 整章选中覆层常驻以平滑过渡；列身不设 overflow:hidden，免得描边与键盘光晕在圆角处被裁 */
.sba-h-col::after,
.sba-v-ch:not(.is-rail)::after {
    content: "";
    position: absolute;
    inset: -1px;
    border-radius: inherit;
    box-shadow: inset 0 0 0 0 transparent;
    pointer-events: none;
    z-index: 5;
    transition: box-shadow var(--motion-fast) var(--ease-layout);
}
/* “当前”章退回安静中性框，绝不与行/整卡的强调选中撞色抢层级 */
.sba-h-col.is-current:not(.is-head-selected):not(.is-drop-target),
.sba-v-ch:not(.is-rail).is-current:not(.is-head-selected):not(.is-drop-target) {
    border-color: var(--border-strong);
}

/* 写到的那一章：淡朱砂底与边；作者选中整章时让给强调色。 */
.sba-h-col.is-now:not(.is-head-selected):not(.is-drop-target) {
    border-color: color-mix(in srgb, var(--sba-now) 38%, var(--border-color));
    background: color-mix(in srgb, var(--sba-now) 4%, var(--bg-subtle));
}
.sba-h-col.is-now:not(.is-head-selected) .sba-col-num {
    color: var(--sba-now);
}
.sba-h-col.is-now .sba-col-num::before {
    content: "";
    display: inline-block;
    width: 6px;
    height: 6px;
    margin-right: 5px;
    border-radius: var(--radius-pill);
    background: var(--sba-now);
    vertical-align: 1px;
}

/* ---- 整章选中（方案 A，因果网同款）：2px 同心强调实框 + 章头浅底 + 极轻列身容器底 ---- */
.sba-h-col.is-head-selected:not(.is-drop-target),
.sba-v-ch:not(.is-rail).is-head-selected:not(.is-drop-target) {
    background: color-mix(in srgb, var(--accent-main) 2.5%, var(--bg-subtle));
    border-color: var(--accent-main);
}
.sba-h-col.is-head-selected:not(.is-drop-target)::after,
.sba-v-ch:not(.is-rail).is-head-selected:not(.is-drop-target)::after {
    box-shadow: inset 0 0 0 2px var(--accent-main);
}
.sba-h-col.is-head-selected .sba-col-head,
.sba-v-ch.is-head-selected .sba-v-ch-head {
    background: color-mix(in srgb, var(--accent-main) 11%, var(--bg-panel));
    border-bottom-color: color-mix(in srgb, var(--accent-main) 28%, var(--divider));
}
.sba-h-col.is-head-selected.is-kbd:not(.is-drop-target)::after,
.sba-v-ch:not(.is-rail).is-head-selected.is-kbd:not(.is-drop-target)::after,
.sba.is-kbd-mode .sba-h-col:not(.is-drop-target):has(.sba-col-head:focus-visible)::after,
.sba.is-kbd-mode .sba-v-ch:not(.is-rail):not(.is-drop-target):has(.sba-v-ch-head:focus-visible)::after {
    box-shadow:
        inset 0 0 0 2px var(--accent-main),
        0 0 0 3px color-mix(in srgb, var(--accent-main) 26%, transparent);
}

.sba-h-col.is-head-selected .sba-col-num,
.sba-v-ch.is-head-selected .sba-col-num {
    color: var(--accent-text);
}
.sba-h-col.is-head-selected .sba-col-cur,
.sba-v-ch.is-head-selected .sba-col-cur {
    background: color-mix(in srgb, var(--accent-main) 14%, transparent);
    color: var(--accent-text);
}

.sba-h-col.is-drop-target {
    border-color: var(--accent-main);
    background: color-mix(in srgb, var(--accent-main) 5%, var(--bg-subtle));
}

/* 列头与列身同一个底，靠两端缩进的细线分开，不另起一块色。 */
.sba-col-head {
    position: relative;
    flex-shrink: 0;
    display: flex;
    flex-direction: column;
    gap: 2px;
    padding: 7px 6px 9px 12px;
    border-radius: calc(var(--radius-panel) - 1px) calc(var(--radius-panel) - 1px) 0 0;
    outline: none;
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}
.sba-col-head::after {
    content: "";
    position: absolute;
    right: 12px;
    bottom: 0;
    left: 12px;
    border-bottom: var(--border-w) solid var(--divider);
}
.sba-col-tier1 {
    display: flex;
    align-items: center;
    gap: 7px;
    height: 24px;
}
.sba-col-ops {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 2px;
    margin-left: auto;
}
.sba-col-tier3 {
    display: flex;
    align-items: center;
    gap: 8px;
    min-height: 16px;
    padding-right: 6px;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
}
.sba-col-words {
    margin-left: auto;
    white-space: nowrap;
}
.sba-vol-tag {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
    font-size: var(--text-2xs);
    color: var(--text-muted);
}
.sba-vol-n {
    flex-shrink: 0;
    font-weight: var(--weight-strong);
    letter-spacing: 0.02em;
    color: var(--text-secondary);
}
.sba-vol-t {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    color: var(--text-muted);
}
.sba-ch-world {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 3px;
    padding: 0 5px;
    height: 17px;
    border-radius: var(--radius-inline);
    background: var(--bg-panel);
    border: 1px solid var(--border-color);
    color: var(--text-secondary);
    font-size: var(--text-2xs);
}
.sba-ch-world-ico {
    width: 11px;
    height: 11px;
    opacity: 0.78;
}

.sba-col-tier2 {
    display: flex;
    align-items: center;
    gap: 5px;
    min-height: 24px;
}
.sba-col-num {
    flex-shrink: 0;
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    font-variant-numeric: tabular-nums;
    color: var(--text-secondary);
    transition: color var(--motion-fast) var(--ease-layout);
}
.sba-col-title {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--font-display);
    font-size: var(--text-sm);
    font-weight: var(--weight-strong);
    color: var(--text-main);
}
.sba-col-title.is-empty {
    font-family: var(--font-ui);
    font-weight: var(--weight-normal);
    color: var(--text-muted);
}
.sba-col-tier2 .sba-col-title {
    font-size: var(--text-lg);
    line-height: 24px;
}
.sba-col-cur {
    flex-shrink: 0;
    padding: 0 5px;
    height: 17px;
    line-height: 17px;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--text-main) 7%, transparent);
    color: var(--text-secondary);
    font-size: var(--text-2xs);
    font-weight: var(--weight-medium);
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}
.sba-col-pending {
    flex-shrink: 0;
    padding: 0 5px;
    height: 17px;
    line-height: 17px;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--status-warning) 16%, transparent);
    color: var(--status-warning);
    font-size: var(--text-2xs);
    font-weight: var(--weight-medium);
}
.sba-col-count {
    flex-shrink: 0;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
}
.sba-col-op {
    flex-shrink: 0;
    color: var(--text-muted);
}
/* Input variant="inline" 两侧各向外借 --control-inline-px + border（9px），用容器限宽并留出两边余量免裁聚焦光晕 */
.sba-rename-wrap {
    display: block;
    flex: 1 1 0;
    min-width: 0;
    margin-inline: 10px 6px;
}
.sba-rename {
    min-width: 0;
}
.sba-rename.is-vol {
    max-width: none;
}

.sba-h-col-body {
    flex: 1 1 auto;
    min-height: 0;
    overflow-y: auto;
    padding: 9px 9px 76px;
    border-radius: 0 0 calc(var(--radius-panel) - 1px) calc(var(--radius-panel) - 1px);
    display: flex;
    flex-direction: column;
    gap: 2px;
}

.sba-empty-col {
    display: flex;
    align-items: center;
    justify-content: center;
    min-height: 76px;
    border: 1px dashed var(--border-color);
    border-radius: var(--radius-panel);
    color: var(--text-muted);
    font-size: var(--text-xs);
    cursor: pointer;
}

.sba-empty-vol {
    position: absolute;
    top: 12px;
    bottom: 12px;
    display: flex;
    flex-direction: column;
    border: 1px dashed var(--border-color);
    border-radius: var(--radius-panel);
    background: color-mix(in srgb, var(--bg-subtle) 60%, transparent);
}
.sba-empty-vol-head {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 8px 10px;
    border-bottom: 1px solid var(--divider);
    font-size: var(--text-xs);
}
.sba-empty-vol-body {
    flex: 1 1 auto;
    display: flex;
    align-items: center;
    justify-content: center;
}

.sba-add-tail {
    position: absolute;
    top: 12px;
    bottom: 12px;
    display: flex;
    align-items: flex-start;
    padding-top: 4px;
}
.sba-add-tail-btn {
    width: 100%;
    height: 44px;
    border: 1px dashed var(--border-color);
    border-radius: var(--radius-panel);
    color: var(--text-secondary);
}

/* ---- 纵向单流 ---- */
.sba-v-stream {
    max-width: 640px;
    margin: 0 auto;
    padding: 14px 14px 96px;
    display: flex;
    flex-direction: column;
    gap: 14px;
}
.sba-v-stream.has-rail {
    max-width: 720px;
    gap: 0;
}
.sba-v-window-hint {
    display: flex;
    justify-content: center;
    padding-bottom: 10px;
}
.sba-v-vol-wrap.is-rail {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: stretch;
}
.sba-v-vol-wrap.is-rail .sba-v-vol {
    margin-bottom: 8px;
}
.sba-v-vol {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 4px 2px;
    border-bottom: 1px solid var(--divider);
    font-size: var(--text-xs);
}
.sba-v-vol-title {
    flex: 1 1 auto;
    font-family: var(--font-display);
    color: var(--text-secondary);
}
.sba-v-ch {
    position: relative;
    display: flex;
    flex-direction: column;
    border: 1px solid var(--border-color);
    border-radius: var(--radius-panel);
    background: var(--bg-subtle);
    transition:
        border-color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout),
        background-color var(--motion-fast) var(--ease-layout);
}
.sba-v-ch.is-rail {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    align-items: stretch;
    border: none;
    border-radius: 0;
    background: transparent;
}
.sba-v-ch-frame {
    grid-column: 2;
    grid-row: 1 / span var(--rail-rows, 4);
    border: 1px solid var(--border-color);
    border-radius: var(--radius-panel);
    background: var(--bg-subtle);
    pointer-events: none;
    z-index: 0;
    transition:
        border-color var(--motion-fast) var(--ease-layout),
        background-color var(--motion-fast) var(--ease-layout);
}
.sba-v-ch-ring {
    grid-column: 2;
    grid-row: 1 / span var(--rail-rows, 4);
    border-radius: var(--radius-panel);
    box-shadow: inset 0 0 0 0 transparent;
    pointer-events: none;
    z-index: 5;
    transition: box-shadow var(--motion-fast) var(--ease-layout);
}
.sba-v-ch.is-rail.is-current:not(.is-head-selected):not(.is-drop-target) .sba-v-ch-frame {
    border-color: var(--border-strong);
}
.sba-v-ch.is-rail.is-head-selected:not(.is-drop-target) .sba-v-ch-frame {
    background: color-mix(in srgb, var(--accent-main) 2.5%, var(--bg-subtle));
    border-color: var(--accent-main);
}
.sba-v-ch.is-rail.is-head-selected:not(.is-drop-target) .sba-v-ch-ring {
    box-shadow: inset 0 0 0 2px var(--accent-main);
}
.sba-v-ch.is-rail.is-head-selected.is-kbd:not(.is-drop-target) .sba-v-ch-ring,
.sba.is-kbd-mode .sba-v-ch.is-rail:not(.is-drop-target):has(.sba-v-ch-head:focus-visible) .sba-v-ch-ring {
    box-shadow:
        inset 0 0 0 2px var(--accent-main),
        0 0 0 3px color-mix(in srgb, var(--accent-main) 26%, transparent);
}
.sba-v-ch.is-rail.is-drop-target .sba-v-ch-frame {
    border-color: var(--accent-main);
    background: color-mix(in srgb, var(--accent-main) 5%, var(--bg-subtle));
}
.sba-v-ch.is-rail .sba-v-ch-head {
    grid-column: 2;
    position: relative;
    z-index: 1;
    margin: 1px 1px 0;
}
.sba-v-pad-top {
    grid-column: 2;
    height: 7px;
    position: relative;
    z-index: 1;
}
.sba-v-pad-bot {
    grid-column: 2;
    height: 9px;
    position: relative;
    z-index: 1;
}
.sba-v-card-cell {
    grid-column: 2;
    position: relative;
    z-index: 1;
    padding: 1px 10px;
}
.sba-v-rail-bridge {
    display: grid;
    grid-template-columns: auto minmax(0, 1fr);
    height: 14px;
    flex-shrink: 0;
}
.sba-v-ch:not(.is-rail).is-drop-target {
    border-color: var(--accent-main);
    background: color-mix(in srgb, var(--accent-main) 5%, var(--bg-subtle));
}
.sba-v-ch-head {
    display: flex;
    align-items: center;
    gap: 6px;
    padding: 8px 10px;
    border-bottom: 1px solid var(--divider);
    border-radius: calc(var(--radius-panel) - 1px) calc(var(--radius-panel) - 1px) 0 0;
    background: color-mix(in srgb, var(--bg-panel) 55%, var(--bg-subtle));
    outline: none;
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}
.sba-v-ch-cards {
    padding: 8px 10px 10px;
    border-radius: 0 0 calc(var(--radius-panel) - 1px) calc(var(--radius-panel) - 1px);
    display: flex;
    flex-direction: column;
    gap: 2px;
}
.sba-v-add {
    display: flex;
    justify-content: center;
    padding: 4px 0 12px;
}

/* ---- 空书 ---- */
.sba-emptybook {
    position: absolute;
    inset: 0;
    display: flex;
    align-items: center;
    justify-content: center;
    padding: 32px;
}
.sba-empty-box {
    display: flex;
    flex-direction: column;
    align-items: center;
    gap: 12px;
    text-align: center;
}
.sba-empty-ico {
    width: 28px;
    height: 28px;
    color: var(--text-muted);
}
.sba-empty-title {
    margin: 0;
    font-size: var(--text-md);
    color: var(--text-secondary);
}
.sba-pair-banner {
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 6px 12px;
    border-bottom: var(--border-w) solid var(--status-warning-border);
    background: var(--status-warning-bg);
    color: var(--status-warning);
    font-size: var(--text-xs);
    flex-shrink: 0;
}
.sba-pair-banner-ico {
    width: 14px;
    height: 14px;
    flex: none;
}
.sba-pair-banner-text {
    flex: 1 1 auto;
    min-width: 0;
}
.sba-status.has-action {
    pointer-events: auto;
    display: inline-flex;
    align-items: center;
    gap: 8px;
}
.sba-status-action {
    flex-shrink: 0;
}
.sba-kbd {
    display: inline-block;
    padding: 1px 5px;
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-control);
    background: var(--bg-subtle);
    color: var(--text-secondary);
    font-family: var(--font-ui);
    font-size: var(--text-2xs);
    line-height: 1.4;
}

/* ---- 底部状态与拒绝提示 ---- */
.sba-refuse {
    position: absolute;
    top: 12px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 35;
    padding: 6px 12px;
    border-radius: var(--radius-control);
    border: 1px solid color-mix(in srgb, var(--status-danger) 35%, transparent);
    background: color-mix(in srgb, var(--status-danger) 12%, var(--bg-panel));
    color: var(--status-danger);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    box-shadow: 0 2px 8px color-mix(in srgb, var(--shadow-color) 14%, transparent);
    pointer-events: none;
}
.sba-status {
    position: absolute;
    left: 16px;
    bottom: 12px;
    z-index: 25;
    margin: 0;
    padding: 4px 10px;
    border-radius: var(--radius-control);
    background: var(--bg-panel);
    border: 1px solid var(--border-color);
    color: var(--text-secondary);
    font-size: var(--text-xs);
    box-shadow: 0 2px 8px color-mix(in srgb, var(--shadow-color) 12%, transparent);
    opacity: 0;
    pointer-events: none;
    transition:
        opacity var(--motion-fast) var(--ease-layout),
        bottom var(--motion-fast) var(--ease-layout);
}
.sba-status.is-on {
    opacity: 1;
}
.sba-status.has-dock {
    bottom: 66px;
}

/* ---- 编辑窗口停靠槽（transform 建立局部 fixed 包含块，使 FloatingWindow 居中停靠在槽内而不逸出到视口左上角） ---- */
.sba-edit-dock {
    position: absolute;
    pointer-events: none;
    z-index: 28;
    transform: translateZ(0);
}
.sba-edit-dock > * {
    pointer-events: auto;
}

/* ---- 拖动虚影与动作胶囊 ---- */
.sba-ghost {
    position: absolute;
    top: 0;
    left: 0;
    z-index: 50;
    display: flex;
    flex-direction: column;
    align-items: flex-start;
    gap: 5px;
    max-width: 296px;
    pointer-events: none;
    will-change: transform;
}
.sba-ghost-card {
    display: flex;
    flex-direction: column;
    gap: 3px;
    padding: 7px 10px;
    border-radius: var(--radius-panel);
    border: 1.5px solid var(--accent-main);
    background: var(--bg-panel);
    box-shadow: var(--elevation-dialog);
}
.sba-ghost.is-retell .sba-ghost-card {
    border-color: var(--status-info);
}
.sba-ghost.is-untell .sba-ghost-card {
    border-color: var(--status-warning);
}
.sba-ghost-line {
    display: flex;
    align-items: center;
    gap: 4px;
    min-width: 0;
}
.sba-ghost-plus {
    flex-shrink: 0;
    width: 13px;
    height: 13px;
    color: var(--status-info);
}
.sba-ghost-text {
    font-family: var(--font-display);
    font-size: var(--text-sm);
    color: var(--text-main);
    line-height: 1.35;
}
.sba-ghost-more {
    font-size: var(--text-2xs);
    color: var(--text-muted);
}
.sba-ghost-label {
    padding: 3px 9px;
    border-radius: var(--radius-pill);
    background: var(--accent-main);
    color: var(--text-inverse);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    box-shadow: 0 2px 8px color-mix(in srgb, var(--shadow-color) 16%, transparent);
    white-space: nowrap;
}
.sba-ghost.is-retell .sba-ghost-label {
    background: var(--status-info);
}
.sba-ghost.is-untell .sba-ghost-label {
    background: var(--status-warning);
}
.sba-ghost-label.is-refused {
    background: var(--status-danger);
}
/* 跨出编辑区拖（侧栏在右岛里）：挂在 body 上，压过岛与浮窗。 */
.sba-ghost.is-floating {
    position: fixed;
}
.sba-drag-shield {
    position: absolute;
    inset: 0;
    z-index: 45;
    cursor: grabbing;
}

/* ---- 图例与按键浮层 ---- */
.sba-legend {
    width: 310px;
    max-width: 82vw;
}
.sba-legend-h {
    margin: 0 0 8px;
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    color: var(--text-secondary);
}
.sba-keys {
    margin: 0;
    display: grid;
    grid-template-columns: auto 1fr;
    gap: 5px 10px;
    align-items: center;
    font-size: var(--text-xs);
}
.sba-keys dt {
    display: inline-flex;
    justify-content: flex-start;
}
.sba-keys dd {
    margin: 0;
    color: var(--text-secondary);
}

.sba-fade-enter-active,
.sba-fade-leave-active {
    transition: opacity var(--motion-fast) var(--ease-layout);
}
.sba-fade-enter-from,
.sba-fade-leave-to {
    opacity: 0;
}

@media (prefers-reduced-motion: reduce) {
    .sba-h-col,
    .sba-h-col::after,
    .sba-col-head,
    .sba-col-num,
    .sba-col-cur,
    .sba-v-ch,
    .sba-v-ch::after,
    .sba-v-ch-frame,
    .sba-v-ch-ring,
    .sba-v-ch-head,
    .sba-status,
    .sba-fade-enter-active,
    .sba-fade-leave-active {
        transition: none;
    }
}
</style>
