<script setup lang="ts">
/**
 * 第 24 轮因果网图（w00039 t54 第五到八段：“看”的成品与编辑的第一段）。一张全书大图：先后从左到右（横向）或从上到下（纵向），另一个
 * 方向没有含义。只有两个轴：当前世界线、世界线里的先后（时间、先后、同时）；不和章关联，章是章节编排的事。
 *
 * - 一拍一列，同时的一组占同一列；一场戏是它那一列里的一个竖排块（标题条下面一拍一行，总是展开）。排版交给 elkjs 的分层算法
 *   （列号就是分区），在 Worker 里跑，结果按样本版本、世界线、方向、“只留这些”缓存。画法见 `story-beat-graph.ts` 开头。
 * - 还会重排的只有改模型（合成一场、撤销、重做）、换世界线、换排法与“只留这些”。换版的过渡只动合成层（见“换版的过渡”）。
 * - 不画成整条线的连接一律是引用节点：回溯（换一张图）、跨世界线的前因、跨过 12 列以上的前因。
 * - **查找**（第五段）：顶栏常驻的查找框（`StoryBeatNetFind`）把搜索、筛选、检查、没先后、上下游合成一件事：一组条件 → 一批拍
 *   （`story-beat-find.ts`）。结果进右边的侧栏（`StoryBeatNetSide`：结果、大纲、检查、这一拍），图上“标出 / 淡化其余 / 只留这些”。
 * - **落点**：所有跳转都经 `land`，按 `story-beat-landing.ts` 的规则算视野（可用区扣掉标尺、侧栏与贴边的两条：选中栏、全书轨）。
 * - **全书轨**（第七段，取代缩略条）：贴画布边占自己的一条（`StoryBeatNetRail`，算在 `story-beat-rail.ts`）；选中栏是它上面的
 *   一条。子世界线的标尺多一行（一栏）写哪一段是从哪条线继承来的（`worldBands`），换线时选中的拍留着（`goToWorld`）。
 * - **键盘**：画布在 Tab 顺序里只占一站（roving tabindex），键盘焦点就是选中的那一拍；方向键沿前因后果与同一列走；`F6` 在顶栏、
 *   查找框、画布、侧栏、全书轨之间换；`F8` 走检查；`Alt+←`、`Alt+→` 在任何区域都能用。画布里的 `Tab` 是建拍（第八段），离开画布用 `F6`。
 * - **编辑**（第八段，见“编辑”一节）：建拍（`Tab`、`Shift+Tab`、回车、`Ctrl+回车`、双击空白、拖连接点松在空白处）、接因果（拖连接点、
 *   `L` 与 `Shift+L` 在查找框里挑一拍）、改一句话（`F2`）、删一拍、解除前因与写“为什么”（右键一条线、“这一拍”页签）、开端、加进一场与
 *   拿出一场、检查里的修正。写入都是 `story-beat-model.ts` 的纯函数，经 `commitWrite` 进撤销栈；撤销、重做连带世界线、选中与视野。
 * - 只画看得见的那一部分：节点按列（二分找先后轴上落在视野里的列），线、框与引用节点按包围盒；选中的那一拍总挂着（它是 Tab 停靠点）。
 *
 * 改先后（拖动）、编辑一拍的窗口与时间栏、纵向手摆是第九段：接入点见本目录 `StoryBeatNet.md` 的“给下一段”。
 */
import {computed, nextTick, onBeforeUnmount, onMounted, ref, shallowRef, toRaw, watch} from "vue";

import {MAIN_LINE} from "@notnotype/nb-canon/schema";
import {GREGORIAN} from "@notnotype/nb-time";
import {layoutMotionMs} from "@notnotype/nb-layout/vue";
import {
    AnchoredPopover,
    Button,
    ContextMenu,
    DropdownMenu,
    IconButton,
    Input,
    Popover,
    SegmentedControl,
    type ContextMenuItem,
    type DropdownMenuItemData,
    type SegmentedControlOption,
    type SuggestionMenuGroup,
} from "@notnotype/nb-ui/components";

import type {ActorMarks, ActorSecret, BeatActorNote} from "../../beats/actor-lens";
import {
    composeAddCause,
    composeCreateBeat,
    composeDeleteBeat,
    composeRemoveCause,
    composeReorderBeat,
    composeReorderScene,
    composeSetBeatFlags,
    composeSetBeatText,
    composeSetBeatWhen,
    composeSetCauseNote,
    composeSetSimultaneous,
} from "../../../core/beats/beats";
import {composeAddToScene, composeJoinScene, composeRemoveFromScene, previewRemoveFromScene} from "../../../core/beats/scenes";
import type {BeatComposeResult, BeatStatement} from "../../../core/beats/types";
import {linePlacementOf, resetCanvasPlacement} from "../../../shared/beats";
import {useRealBeatEditHost} from "../../beats/beat-edit-host";
import type {PlotBeatsSharedStore, UndoStep} from "../../beats/shared-store";
import StoryBeatNetCard, {type BeatCardTag} from "./StoryBeatNetCard.vue";
import StoryBeatNetEdit, {type EditPickAt} from "./StoryBeatNetEdit.vue";
import StoryBeatNetFind, {type FindPick} from "./StoryBeatNetFind.vue";
import StoryBeatNetInline from "./StoryBeatNetInline.vue";
import StoryBeatNetLegend, {type LegendTag} from "./StoryBeatNetLegend.vue";
import StoryBeatNetPeek, {type BeatPeekBeat, type BeatPeekData} from "./StoryBeatNetPeek.vue";
import StoryBeatNetRail, {type RailBeatInfo, type RailMarks, type RailStep} from "./StoryBeatNetRail.vue";
import StoryBeatNetRefNode, {type RefItemView} from "./StoryBeatNetRefNode.vue";
import StoryBeatNetSceneCard, {type SceneBlockRow} from "./StoryBeatNetSceneCard.vue";
import StoryBeatNetSide, {
    type BeatLink,
    type BeatPanel,
    type BeatTreeNode,
    type CheckAction,
    type CheckRow,
    type ChecksData,
    type FindMode,
    type OutlineData,
    type OutlineRow,
    type ResultRow,
    type ResultsData,
    type SideList,
    type SideTab,
    type TextPart,
} from "./StoryBeatNetSide.vue";
import {beatLayoutCacheStats, cachedBeatLayout, computeBeatLayout, layoutStoreKey} from "../../beats/story-beat-elk";
import {
    addChip,
    buildFindIndex,
    buildOutline,
    buildProblemSections,
    chipText,
    EMPTY_QUERY,
    findSuggestions,
    groupHits,
    hitSummary,
    isQueryEmpty,
    matchFind,
    parseFindTime,
    PROBLEM_COUNTED,
    PROBLEM_HINT,
    PROBLEM_LABEL,
    queryKey,
    rangeChip,
    type FindChip,
    type FindIndex,
    type FindKind,
    type FindProblem,
    type FindQuery,
    type FindStatus,
    type HitGroup,
} from "../../beats/story-beat-find";
import {landingViewport, type LandingTarget, type ScreenArea, type Viewport} from "../../beats/story-beat-landing";
import {
    beatRulerSegments,
    boxOfBeat,
    buildBeatGraph,
    CARD,
    columnAtFlow,
    flowPitch,
    FRAME,
    rowBoxOf,
    sampleGeometry,
    SCENE_BLOCK,
    sceneRowPortY,
    type BeatDirection,
    type BeatEdgePath,
    type BeatFrameBox,
    type BeatLayout,
    type BeatNodeBox,
    type BeatRefBox,
    type BeatRefItem,
    type BeatRefSpec,
    type Rect,
    type RulerSegment,
} from "../../beats/story-beat-graph";
import {
    BEAT_LOOK_LABEL,
    beatEdgeId,
    beatLook,
    buildBeatIndex,
    buildWorldView,
    causalChain,
    causalLayers,
    compareBeatAt,
    computeBeatChecks,
    connectPaths,
    createBeat,
    findSceneSuggestions,
    isBeatVisibleIn,
    isSimultaneityStatement,
    isWorldAncestor,
    linkChecker,
    moveByTime,
    placeBeat,
    placeChecker,
    placeScene,
    sceneJoinRefusal,
    sceneUnits,
    setCrossOrder,
    shownTagsOf,
    solveBeatTimes,
    tellingNote,
    tellingsOf,
    timeConflictLink,
    type Beat,
    type BeatCanvasPos,
    type BeatIndex,
    type BeatMutation,
    type BeatSlot,
    type BeatState,
    type BeatTimes,
    type BeatWorldView,
    type CausalDirection,
    type LinkCheck,
    type NewBeat,
    type PlaceMutation,
    type TimeConflictItem,
} from "../../beats/story-beat-model";
import {railBase, railWindow, type RailMarkInput} from "../../beats/story-beat-rail";
import {bt} from "../../beats/beat-text";

type DirectionChoice = "auto" | BeatDirection;
type LayerMode = "direct" | CausalDirection;

/** Lab 场景给的查找芯片：时间写字（打开时按 nb-time 换成范围），范围写拍与方向。 */
type InitialChip =
    | {readonly kind: "person" | "tag" | "scene" | "place"; readonly id: string}
    | {readonly kind: "status"; readonly id: FindStatus}
    | {readonly kind: "problem"; readonly id: FindProblem}
    | {readonly kind: "time"; readonly text: string}
    | {readonly kind: "range"; readonly beatId: string; readonly dir: CausalDirection; readonly depth: number};

const props = withDefaults(
    defineProps<{
        /** 窗口级共用拍状态商店（与章节编排共用，负责真实世界读写、真修订撤销栈与后端摆放存储）。 */
        store: PlotBeatsSharedStore;
        initialWorld?: string | null;
        /** 自动：画布宽的横向、窄的纵向，画布尺寸变了跟着变。 */
        initialDirection?: DirectionChoice;
        initialSelectedId?: string | null;
        initialFocusBeatId?: string | null;
        initialZoom?: number | null;
        initialLayers?: {readonly dir: CausalDirection; readonly depth: number} | null;
        initialFind?: {readonly chips?: readonly InitialChip[]; readonly text?: string; readonly allOf?: readonly FindKind[]; readonly mode?: FindMode; readonly step?: number} | null;
        initialSide?: SideTab | null;
        initialCheck?: string | null;
        initialCheckSection?: FindProblem | null;
        initialChainTo?: string | null;
        initialKeyboard?: boolean;
        initialMergeOpen?: boolean;
        initialHoverEdge?: string | null;
        initialHoverRef?: string | null;
        initialLegend?: boolean;
        initialChainPick?: boolean;
        initialWorldMenu?: boolean;
        initialRailHover?: number | null;
        initialSwitchWorld?: string | null;
        /** 只读模式（世界断开、只读或别人独占时为真）。 */
        readonly?: boolean;
        readonlyReason?: string | null;
        /** 嵌入 `PlotCanvasOverlay` 单视图浮层：顶栏承接 `#head-start`/`#head-end` 融合为单层 44px。 */
        embedded?: boolean;
        /** 因果景的枢纽里：岛头左边留给五个页签（`--hub-start-pad`），工具按宽度收进“更多”，右边另给 `hub-tools` 插槽。 */
        hub?: boolean;
        /** 在枢纽里是否处于前台；退居后台时推迟重排与跟随选中，并收起传送到顶层的临时浮层。 */
        active?: boolean;
        /** 窗口当前的世界线（顶栏的胶囊）：变了图跟着换；图上自己换线时发 `update:world`，由宿主写回去。 */
        line?: string | null;
        /** 演员视角：选中的人与他在有关的拍上知道多少（`beats/actor-lens.ts`）；没选为 null。 */
        actor?: {readonly name: string; readonly marks: ActorMarks; readonly note: (marks: readonly ActorSecret[]) => BeatActorNote | null; readonly describe: (mark: ActorSecret) => {readonly name: string; readonly label: string}} | null;
        /** 双视图对照模式下的轻条顶栏（34px 透明底），降低多顶栏叠层视觉重量。 */
        compactHead?: boolean;
    }>(),
    {
        initialWorld: null,
        initialDirection: "auto",
        initialSelectedId: null,
        initialFocusBeatId: null,
        initialZoom: null,
        initialLayers: null,
        initialFind: null,
        initialSide: null,
        initialCheck: null,
        initialCheckSection: null,
        initialChainTo: null,
        initialKeyboard: false,
        initialMergeOpen: false,
        initialHoverEdge: null,
        initialHoverRef: null,
        initialLegend: false,
        initialChainPick: false,
        initialWorldMenu: false,
        initialRailHover: null,
        initialSwitchWorld: null,
        readonly: false,
        readonlyReason: null,
        embedded: false,
        compactHead: false,
        hub: false,
        active: true,
        line: null,
        actor: null,
    },
);

const emit = defineEmits<{
    (event: "update:world", worldId: string): void;
    (event: "update:direction", dir: DirectionChoice): void;
    (event: "open-arrange", chapterId?: string): void;
}>();

/** 横向时标尺贴顶（一行时间），纵向时贴左（一栏）。子世界线另多一行（一栏）写哪一段与哪条线相同（`worldBands`）。 */
const RULER_H = 28;
const RULER_W = 72;
const WORLD_ROW = 20;
/**
 * 贴边的两条（屏幕像素）：全书轨横排贴下沿、纵排贴右边，窄画布里收成细轨（悬停才展开）；选中栏横排时在全书轨上面、纵排时贴
 * 画布下沿，窄画布里分两行。两条都占自己的一条、不浮在内容上，可用区扣掉它们（F15）。
 */
const RAIL = {size: 46, thin: 12} as const;
const SELROW = {h: 40, narrow: 70} as const;
/** 侧栏贴右边时的宽度；窄画布（`narrow`）里改成从下往上拉的抽屉。 */
const SIDE_W = 348;
/** 抽屉浮在画布上，四边留的空。 */
const SIDE_GAP = 12;
/**
 * 缩放范围：卡上 13 像素的字缩到 0.6 是 8 像素，再小就读不清了。打开时不低于 `readable`（标题 11 像素、正文 9 像素多，第二段
 * 走查看到 0.6 打开时字读不清）：放不下就让视野停在选中的拍附近，不为了全放下而缩小。横向打开用原大，纵向用 `readable`。
 */
const ZOOM = {min: 0.6, max: 1.6, horizontal: 1, vertical: 0.85, readable: 0.85} as const;
/** 视野外多画这么多屏幕像素，平移时边上不露白。 */
const CULL_MARGIN = 260;
/** 两列之间的空隙（与 `story-beat-graph.ts` 的层间距一致），标尺的格从空隙中间分开。 */
const COLUMN_GAP = 56;
/** 结果多于这么多条、组也多时，组缺省收起，只展开视野附近的组。 */
const RESULT_FOLD = 60;

const uid = Math.random().toString(36).slice(2, 8);
const markerId = (name: string) => `bn-${uid}-${name}`;

// ---------------------------------------------------------------------------
// 数据（由共用商店 `PlotBeatsSharedStore` 提供真实世界投影；打字建拍期间用 `draftOverlay` 呈现纯画布草稿）
// ---------------------------------------------------------------------------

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

const store = props.store;
const surfaceId = "causal-net";
const worldId = ref<string>(props.initialWorld ?? MAIN_LINE);
watch(worldId, (w) => emit("update:world", w));

/** 打字建拍期间的画布草稿状态（不在世界里，Esc 直接丢弃不进撤销栈；plot.causal-net 输出 17）。 */
const draftOverlay = shallowRef<BeatState | null>(null);
const draftShapeSeq = ref(0);

const beatState = computed<BeatState>((previous) => {
    if (draftOverlay.value !== null) return draftOverlay.value;
    if (!props.active && previous !== undefined) return previous;
    void store.dataRevision.value;
    return store.beatState(worldId.value) ?? EMPTY_BEAT_STATE;
});

/** 状态的排版形状版本：结构变化递增，只改字/只改讲述不递增（沿用上一版 ELK 排版）。 */
const stateVersion = computed<number>((previous) => {
    if (draftOverlay.value !== null) return -draftShapeSeq.value;
    if (!props.active && previous !== undefined) return previous;
    return store.shapeVersion.value;
});

/** 一步写入：叫什么、动了哪些拍、改之前在哪（世界线、选中、视野：撤销回到这里）、改完选中哪一拍（重做选回它）。 */
interface EditStep {
    readonly label: string;
    readonly touched: readonly string[];
    readonly worldId: string;
    readonly before: HistoryEntry;
    readonly afterSelected: string | null;
    readonly view?: StepView;
}
interface StepView {
    readonly kind: "anchor" | "follow";
    readonly beatId: string;
    readonly reveal?: string;
    readonly from?: Viewport;
}
const past = store.past;
const future = store.future;
const storeKey = layoutStoreKey(toRaw(store));
const datasetKey = computed(() => `${storeKey}:${store.snapshot.value?.stamp.inputDigest ?? "live"}:${worldId.value}`);
const idx = computed(() => buildBeatIndex(beatState.value));
const view = computed(() => buildWorldView(idx.value, worldId.value));
const times = computed(() => solveBeatTimes(idx.value, view.value));
const checks = computed(() => computeBeatChecks(idx.value, view.value, times.value));
const checkTotal = computed(() => checks.value.unlinked.length + checks.value.dangling.length + checks.value.timeConflicts.length);
const isEmptyLine = computed(() => Boolean(store.snapshot.value) && view.value.placed.length === 0 && view.value.unplaced.length === 0 && draftOverlay.value === null);

// 当前看的线被删除或不可见时，按 plot.causal-net 失败与恢复回到主线并写提示
watch(
    () => store.snapshot.value?.lines,
    (lines) => {
        if (!lines || worldId.value === MAIN_LINE) return;
        if (!lines.some((l) => l.id === worldId.value)) {
            worldId.value = MAIN_LINE;
            if (props.active) store.showNotice(bt("theLineYouWereViewingNo"), {tone: "warn"});
        }
    },
);

// ---------------------------------------------------------------------------
// 查找：条件 → 一批拍（见 story-beat-find.ts）
// ---------------------------------------------------------------------------

/** 索引按模型的版本与世界线建一次；打字时只在它上面做集合运算与子串查找。 */
const findIndex = computed<FindIndex>(() => buildFindIndex(idx.value, view.value, times.value, checks.value));

function initialQuery(): FindQuery {
    const f = props.initialFind;
    if (!f) return EMPTY_QUERY;
    const index = buildFindIndex(idx.value, view.value, times.value, checks.value);
    let q: FindQuery = {chips: [], text: f.text ?? "", allOf: [...(f.allOf ?? [])]};
    for (const c of f.chips ?? []) {
        let chip: FindChip | null;
        if (c.kind === "time") chip = parseFindTime(idx.value, index.anchor, c.text, true)?.chip ?? null;
        else if (c.kind === "range") chip = rangeChip(c.beatId, c.dir, c.depth);
        else chip = c as FindChip;
        if (chip) q = addChip(q, chip);
    }
    return q;
}

const findQuery = shallowRef<FindQuery>(initialQuery());
const findMode = ref<FindMode>(props.initialFind?.mode ?? "mark");
const hasFind = computed(() => !isQueryEmpty(findQuery.value));
const findMatch = computed(() => matchFind(findIndex.value, findQuery.value));

/**
 * 打字停下约 300 毫秒以后的查询：“只留这些”要重排（霜钟录整图 2 秒），路过的路径要从每个命中的拍走一遍，都跟它，不跟每个按键。
 * 命中本身（标出）跟着每个按键。
 */
const settledQuery = shallowRef<FindQuery>(findQuery.value);
let settleTimer: ReturnType<typeof setTimeout> | null = null;
watch(findQuery, (q) => {
    if (settleTimer !== null) clearTimeout(settleTimer);
    settleTimer = setTimeout(() => {
        settleTimer = null;
        settledQuery.value = q;
    }, 300);
});
const settledMatch = computed(() => (isQueryEmpty(settledQuery.value) ? null : matchFind(findIndex.value, settledQuery.value)));
/** 淡化其余：路过的拍与亮着的前因。 */
const dimPaths = computed(() => (findMode.value === "dim" && settledMatch.value && settledMatch.value.ids.length > 0 ? connectPaths(view.value, settledMatch.value.set) : null));
/**
 * 只留这些：只排命中的拍；一条都没命中时不换（不给一张空图）。刚建的拍不在条件里时也临时留着（`keepShown`，r24-ux 第 5 节第 7 条），
 * 条件一变就不留了。
 */
const keepShown = shallowRef<ReadonlySet<string>>(new Set());
watch(settledQuery, () => {
    if (keepShown.value.size > 0) keepShown.value = new Set();
});
const onlySet = computed<ReadonlySet<string> | undefined>(() => {
    if (findMode.value !== "only" || !settledMatch.value || settledMatch.value.ids.length === 0) return undefined;
    const base = settledMatch.value.set;
    const extra = [...keepShown.value].filter((id) => view.value.byId.has(id) && !base.has(id));
    return extra.length === 0 ? base : new Set([...base, ...extra]);
});
const onlyPaths = computed(() => (onlySet.value ? connectPaths(view.value, onlySet.value) : null));
const onlyKey = computed(() => (onlySet.value ? `${queryKey(settledQuery.value)}${keepShown.value.size > 0 ? `+${[...keepShown.value].join(",")}` : ""}` : ""));

/** 查找命中（图上的淡强调底）；挑一拍打了字时换成能接的候选。 */
const findHit = (id: string) => findMode.value !== "only" && (pickHitSet.value ? pickHitSet.value.has(id) : findMatch.value.set.has(id));
/** 命中里只是“可能”在时间条件那一段里的（图上虚的一圈，和一定的分得开）。 */
const findMaybe = (id: string) => findMode.value !== "only" && findMatch.value.maybe.has(id);
const findPassing = (id: string) => Boolean(dimPaths.value?.passing.has(id)) && !findMatch.value.set.has(id);

// ---- 一场戏：提示合成一场的段、看得到的场数 ----
const suggestions = computed(() => findSceneSuggestions(view.value, onlySet.value, {idx: idx.value, times: times.value}));
const sceneCount = computed(() => sceneUnits(view.value).size);

// ---------------------------------------------------------------------------
// 画布尺寸、方向与侧栏
// ---------------------------------------------------------------------------

const rootRef = ref<HTMLElement | null>(null);
const canvasRef = ref<HTMLElement | null>(null);
const worldRef = ref<HTMLElement | null>(null);
const findRef = ref<InstanceType<typeof StoryBeatNetFind> | null>(null);
const sideRef = ref<InstanceType<typeof StoryBeatNetSide> | null>(null);
const canvasW = ref(1200);
const canvasH = ref(800);
const rootW = ref(1200);
const bodyH = ref(800);
const mounted = ref(false);

const dirChoice = ref<DirectionChoice>(props.initialDirection);
watch(dirChoice, (d) => emit("update:direction", d));
const dir = computed<BeatDirection>(() => (dirChoice.value === "auto" ? (canvasW.value >= canvasH.value ? "horizontal" : "vertical") : dirChoice.value));
const directionOptions: SegmentedControlOption[] = [
    {value: "auto", get label() { return bt("auto"); }},
    {value: "horizontal", get label() { return bt("horizontal"); }},
    {value: "vertical", get label() { return bt("vertical"); }},
];
const hubDirectionOptions: SegmentedControlOption[] = directionOptions.slice(1);
const narrow = computed(() => rootW.value < 760);
/** 全书轨收成一条细线、不带缩放按钮：只在手机那样窄的时候。两张画布并排的半宽放得下它和缩放按钮。 */
const railThin = computed(() => rootW.value < 520);

const sideOpen = ref(Boolean(props.initialSide) || !isQueryEmpty(findQuery.value) || Boolean(props.initialCheck) || Boolean(props.initialChainTo));
const sideTab = ref<SideTab>(props.initialSide ?? (props.initialCheck ? "checks" : props.initialChainTo ? "beat" : "results"));
const drawerH = ref(380);
/** 侧栏占掉画布右边（贴右边时）或下边（抽屉时）多少。 */
const sideRight = computed(() => (sideOpen.value && !narrow.value ? SIDE_W + SIDE_GAP * 2 : 0));
const sideBottom = computed(() => (sideOpen.value && narrow.value ? drawerH.value : 0));
/** 编辑一拍的窗口（第九段）开着时占掉画布的一条：宽画布在右边（窗口宽加两边的空），窄画布在下面一截。见“编辑（第九段）”。 */
const EDIT = {w: 432, gap: 12} as const;
const editOpen = computed(() => store.editWindow.value.open && store.editWindow.value.owner === "causal-net");
const editInset = computed(() => (editOpen.value ? (narrow.value ? Math.round(bodyH.value * 0.54) : EDIT.w + EDIT.gap * 2) : 0));
/**
 * 根上的样式变量。给同一个对象（computed）：Vue 重画根时对新的样式对象会把每个键都重新设一遍，根上设自定义属性会让整棵子树
 * 重算样式；打字时根每个键都要重画（结果数、命中），霜钟录上这一项一次十来毫秒。侧栏占掉的边（会变的）不放在根上，只给浮在
 * 画布上、要让开它的几样（选中栏、全书轨、转圈），连同全书轨与标尺占的宽度。
 */
const rootStyle = {"--bn-frame-title": `${FRAME.title}px`, "--bn-frame-side": `${FRAME.side}px`};
const sideVars = computed(() => ({
    "--bn-side-right": `${sideRight.value}px`,
    "--bn-side-bottom": `${sideBottom.value}px`,
    "--bn-rail": `${railInset()}px`,
    "--bn-ruler-top": `${rulerSize.value.h}px`,
}));

// ---------------------------------------------------------------------------
// 排版：请求与提交
// ---------------------------------------------------------------------------

/** 画在画布上的那一版：世界线、视图与排版是同一次请求的，换世界线时旧的一版留着，直到新的排好。 */
interface Drawing {
    readonly key: string;
    readonly worldId: string;
    readonly view: BeatWorldView;
    readonly times: BeatTimes;
    readonly layout: BeatLayout;
    /** elkjs 在 Worker 里花的时间与主线程上读结果花的时间（毫秒）；从缓存取的为 null。 */
    readonly elkMs: number | null;
    readonly readMs: number | null;
}

const spec = computed(() => buildBeatGraph(idx.value, view.value, {only: onlySet.value, via: onlyPaths.value?.via, suggestions: suggestions.value}));
/** 排版缓存的键；“只留这些”的那一段放在 `#only=` 后面（查询的键自己带竖线），换版时据此认出“只差只留这些”。 */
const layoutKey = computed(() => `${datasetKey.value}|v${stateVersion.value}|${worldId.value}|${dir.value}#only=${onlyKey.value}`);
const drawing = shallowRef<Drawing | null>(null);
const rulerData = computed(() => (drawing.value ? beatRulerSegments(idx.value, drawing.value.layout.spec.columns, drawing.value.times) : []));
/** 整张图一个时间都没有（霜钟录）时不画标尺，那一条边也不让出来：空着的一条像没加载完。 */
const hasRuler = computed(() => rulerData.value.length > 0);

/** 子世界线的图里的一段：哪几列是从哪条线继承来的，哪几列是这条线自己的（F9 第 1 条）。 */
interface WorldBand {
    readonly key: string;
    readonly worldId: string;
    readonly own: boolean;
    readonly label: string;
    /** 先后轴上的起止（世界坐标）：两段之间各取一半空隙。 */
    readonly start: number;
    readonly end: number;
}
/**
 * 按列算每条线的拍占哪几列，从早到晚排成几段（样本里继承来的拍在先后上连成一段，切口之后是这条线自己的）。只有一条线时为空。
 * 标尺多一行（纵向时一栏）写“与「主线」相同”“只在「第二次的清晨」”；图上继承来的几段铺一层很淡的底，切口处一道虚线。卡本身
 * 不加记号（F9：免得到处是记号）。
 */
const worldBands = computed<WorldBand[]>(() => {
    const s = drawing.value;
    if (!s) return [];
    const colOf = s.layout.spec.columns.colOf;
    const range = new Map<string, {c0: number; c1: number}>();
    for (const b of s.view.placed) {
        const c = colOf.get(b.id);
        if (c === undefined) continue;
        const r = range.get(b.worldId);
        if (r) {
            r.c0 = Math.min(r.c0, c);
            r.c1 = Math.max(r.c1, c);
        } else range.set(b.worldId, {c0: c, c1: c});
    }
    if (range.size < 2) return [];
    const bands = s.layout.bands;
    const list = [...range.entries()].sort((a, b) => a[1].c0 - b[1].c0);
    return list.map(([wid, r], i): WorldBand => {
        const own = wid === s.worldId;
        const name = idx.value.worldById.get(wid)?.name ?? wid;
        const prev = list[i - 1]?.[1];
        const next = list[i + 1]?.[1];
        const start = prev ? (bands[prev.c1]!.end + bands[r.c0]!.start) / 2 : bands[r.c0]!.start - COLUMN_GAP;
        const end = next ? (bands[r.c1]!.end + bands[next.c0]!.start) / 2 : bands[r.c1]!.end + COLUMN_GAP;
        return {key: wid, worldId: wid, own, label: own ? bt("onlyOn", {name}) : bt("sameAs", {name}), start, end};
    });
});
/** 标尺占多宽（屏幕像素）：时间一行（一栏）加上子世界线的那一行（一栏）。 */
const rulerSize = computed(() => {
    const world = worldBands.value.length > 0 ? WORLD_ROW : 0;
    return {h: (hasRuler.value ? RULER_H : 0) + world, v: (hasRuler.value ? RULER_W : 0) + world, world};
});
/** 标尺的样式变量；纵向时标尺那一栏到选中栏为止（选中栏贴下沿，两条不叠）。 */
const rulerVars = computed(() => ({
    "--bn-ruler-size": `${drawing.value?.layout.dir === "vertical" ? rulerSize.value.v : rulerSize.value.h}px`,
    "--bn-world-row": `${rulerSize.value.world}px`,
    "--bn-sel": `${selectedBeat.value ? (narrow.value ? SELROW.narrow : SELROW.h) : 0}px`,
    "--bn-side-bottom": `${sideBottom.value}px`,
}));
const layoutBusy = ref(false);
/** 排版缓存里有几份、合计多大（给验证读，见 `story-beat-elk.ts` 的限额）。 */
const layoutCache = shallowRef({count: 0, weight: 0});
const layoutError = ref<string | null>(null);
let requestSeq = 0;

/**
 * 提交新的一版时视野落在哪：打开、跳转、换世界线时把某拍放进视野（落点规则）；返回时回到原来的视野；合成一场（与撤销、重做）时
 * 那几拍的第一拍在屏幕上不动；“只留这些”换版时先后轴上锚点不动、另一轴重新对准内容。
 */
type Focus =
    | {readonly kind: "center"; readonly beatId: string}
    | {readonly kind: "restore"; readonly vp: Viewport; readonly dir: BeatDirection; readonly beatId: string | null}
    /**
     * 那一拍在屏幕上不动（合成一场、写入）；`reveal` 是要放进视野的那一拍（新建的拍落在屏外时跟过去），`before` 给了时新拍原来整个在屏外就压一条
     * 导航历史；`focus` 时把键盘焦点交给 `beatId`。
     */
    | {readonly kind: "anchor"; readonly beatId: string; readonly reveal?: string; readonly before?: HistoryEntry; readonly focus?: boolean}
    /** 视野跟着这一拍过去（挪了先后的后果、加进远处的一场）：从“画面没动”出发把它（与 `also`）放进视野，跟过去了就压一条导航历史（`before` 给了时）。 */
    | {readonly kind: "follow"; readonly beatId: string; readonly also?: string; readonly before?: HistoryEntry}
    /** 重做：从改之前的视野出发，把那一步动了的那一拍放进视野。 */
    | {readonly kind: "revealFrom"; readonly vp: Viewport; readonly dir: BeatDirection; readonly beatId: string | null};
let pendingFocus: Focus | null = null;

async function requestLayout(): Promise<void> {
    if (!mounted.value) return;
    const key = layoutKey.value;
    if (drawing.value?.key === key) {
        // 画着的就是这一版（建拍打到一半按 Esc、撤销回到上一版）：还在 Worker 里排的那一版作废，不然它排完会盖掉这一版、停在 stale
        requestSeq += 1;
        layoutBusy.value = false;
        return;
    }
    const req = {key, worldId: worldId.value, view: view.value, times: times.value, spec: spec.value, dir: dir.value};
    const seq = (requestSeq += 1);
    const hit = cachedBeatLayout(key, req.spec);
    if (hit) {
        layoutBusy.value = false;
        commitDrawing({key, worldId: req.worldId, view: req.view, times: req.times, layout: hit, elkMs: null, readMs: null});
        return;
    }
    layoutBusy.value = true;
    layoutError.value = null;
    try {
        const res = await computeBeatLayout(key, req.spec, req.dir);
        if (seq !== requestSeq) return;
        commitDrawing({key, worldId: req.worldId, view: req.view, times: req.times, layout: res.layout, elkMs: res.elkMs, readMs: res.readMs});
    } catch (error) {
        if (seq === requestSeq) layoutError.value = error instanceof Error ? error.message : String(error);
    } finally {
        if (seq === requestSeq) layoutBusy.value = false;
    }
}

watch([layoutKey, () => props.active], () => {
    if (props.active && drawing.value?.key !== layoutKey.value) void requestLayout();
});

/** 两版只差“只留这些”（同一个样本版本、世界线与方向）：换版时先后轴锚点不动、另一轴重新对准内容。 */
const onlySwitch = (prev: Drawing, next: Drawing) => prev.key !== next.key && prev.key.split("#only=")[0] === next.key.split("#only=")[0];

function commitDrawing(next: Drawing): void {
    const prev = drawing.value;
    const prevVp = {...vp.value};
    // 过渡的起点：旧的一版在屏幕上的样子，要在换掉 drawing 之前取（见“换版的过渡”）
    const from = prev ? captureTransition(prev, prevVp, next) : null;
    // 焦点在图里的元素上、换版后那个元素没了（撤销合成时那一行）：交还给画布，`Ctrl+Z`、`Alt+←` 照样收得到
    const hadFocus = Boolean(rootRef.value?.contains(document.activeElement));
    // 打开时的缩放按方向取（场景给了就用场景的，但不低于读得清的那一档）；之后换版不改缩放
    const z = prev ? vp.value.z : Math.max(ZOOM.readable, props.initialZoom ?? ZOOM[next.layout.dir]);
    const focus = pendingFocus;
    pendingFocus = null;
    const target = viewportFor(focus, prev, next, z);
    // 压不压导航历史拿“画面没动”的那个视野比，不拿换版前的视野数值比：换了一版，世界坐标整个变了（建拍时块往下挪了 400 像素，
    // 拍在屏幕上没动，按数值比却算“跟过去了”，r24i 走查）
    const stay = prev && (focus?.kind === "follow" || focus?.kind === "anchor") ? stayViewport(focus, prev, next, z) : prevVp;
    if (selectedId.value && !next.view.byId.has(selectedId.value)) selectedId.value = null;
    drawing.value = next;
    layoutCache.value = beatLayoutCacheStats();
    stopAnimation();
    vp.value = clampVp(target, next.layout);
    const followFrom = focus?.kind === "follow" || focus?.kind === "anchor" ? focus.before : undefined;
    if (followFrom && focus) recordFollow(followFrom, focus, stay, vp.value, next.layout);
    if (from) playTransition(from, next);
    armPulse();
    if (focus?.kind === "anchor" && focus.focus) moveFocusSoon(focus.beatId);
    else if (hadFocus) {
        void nextTick(() => {
            if (!rootRef.value?.contains(document.activeElement)) focusCanvasQuietly();
        });
    }
}

/** 新的一版提交（或不重排的写入、撤销）时视野落在哪（`Focus` 的几种见上）。 */
function viewportFor(focus: Focus | null, prev: Drawing | null, next: Drawing, z: number): Viewport {
    const area = availableArea(next.layout.dir);
    const reveal = (id: string | null | undefined, base: Viewport): Viewport => (id && rowBoxOf(next.layout, id) ? landingViewport(next.layout, {kind: "beat", beatId: id, mode: "reveal"}, area, base, z) : base);
    if (focus?.kind === "restore" && focus.dir === next.layout.dir) return focus.vp;
    if (focus?.kind === "revealFrom") return reveal(focus.beatId, focus.dir === next.layout.dir ? focus.vp : vp.value);
    if (focus?.kind === "follow") {
        // 跟过去（挪了先后的后果）：从“画面没动”出发，把它和接线的另一头（`also`，没给时是选中的那一拍）一起放进视野，放不下才只管它
        const stay = prev ? stayViewport(focus, prev, next, z) : vp.value;
        const other = focus.also ?? (selectedId.value && selectedId.value !== focus.beatId ? selectedId.value : null);
        return (other ? nudgeToShow(next.layout, [other, focus.beatId], area, stay, z) : null) ?? reveal(focus.beatId, stay);
    }
    if (focus?.kind === "anchor" && prev) {
        // 合成一场、写入：那一拍左上角不动（两版都有它时），再确认它（或新建的那一拍）看得见。建拍时新拍和建它的那一拍都要在
        // 视野里，能少挪就少挪；两拍放不进一屏才按落点规则只管新拍（落点的“放进视野”会把新拍挪到中间，建它的那一拍常被挤出去）
        const stay = stayViewport(focus, prev, next, z);
        const both = focus.reveal && focus.reveal !== focus.beatId ? nudgeToShow(next.layout, [focus.beatId, focus.reveal], area, stay, z) : null;
        return both ?? reveal(focus.reveal ?? focus.beatId, stay);
    }
    const focusId = focus?.kind === "center" || focus?.kind === "restore" ? focus.beatId : null;
    if (focusId && rowBoxOf(next.layout, focusId)) return landingViewport(next.layout, {kind: "beat", beatId: focusId, mode: "center"}, area, vp.value, z);
    if (prev) {
        const anchored = anchoredViewport(prev, next, z, null);
        if (onlySwitch(prev, next)) {
            // 只留这些：先后轴保持锚点不动，另一轴按“没有目标拍”的规则重新对准内容
            const H = next.layout.dir === "horizontal";
            const flowCenter = H ? (area.x0 + area.x1) / 2 : (area.y0 + area.y1) / 2;
            const at = (flowCenter - (H ? anchored.x : anchored.y)) / z;
            return landingViewport(next.layout, {kind: "flow", at}, area, anchored, z);
        }
        const keep = selectedId.value && rowBoxOf(next.layout, selectedId.value) ? selectedId.value : null;
        return keep ? landingViewport(next.layout, {kind: "beat", beatId: keep, mode: "reveal"}, area, anchored, z) : anchored;
    }
    return initialViewport(next, z);
}

/**
 * 只改字的写入不重排（`shapeSafe`）：排版的键没变，画着的这一版换上新的视图与时间就是（一句话、开端、“为什么”从视图里读；引用节点
 * 上对方的一句话也从模型读，见 `refItemsOf`）。
 */
watch(view, (v) => {
    const d = drawing.value;
    if (d && d.key === layoutKey.value && d.worldId === v.worldId && d.view !== v && v.byId.size === d.view.byId.size) {
        drawing.value = {...d, view: v, times: times.value};
    }
});

// ---------------------------------------------------------------------------
// 视口
// ---------------------------------------------------------------------------

const vp = ref<Viewport>({x: 0, y: 0, z: Math.max(ZOOM.readable, props.initialZoom ?? ZOOM.horizontal)});
const isPanning = ref(false);

/**
 * 画布那一层只在视野正在动（平移、缩放、视野动画）时挂 `will-change: transform`，停下约 150 毫秒后摘掉。
 * 一直挂着时，Chrome 只在开始时把这一层栅格化一次，之后位移差半像素、缩放变了都拿旧图挪，卡上的字就糊；
 * 摘掉以后浏览器按当前位置与缩放重画一次。位移另按设备像素取整（`worldTransform`），停下时落在整像素上。
 * 停下的那一刻另记一份“静止的视野”（`quietVp`）：大纲跟着滚、结果的组展开哪几个、屏外几拍这些按它算，平移时不逐帧重算。
 */
const isMoving = ref(false);
const quietVp = shallowRef<Viewport>(vp.value);
let movingTimer: ReturnType<typeof setTimeout> | null = null;
watch(
    () => [vp.value.x, vp.value.y, vp.value.z] as const,
    () => {
        isMoving.value = true;
        if (movingTimer !== null) clearTimeout(movingTimer);
        movingTimer = setTimeout(() => {
            movingTimer = null;
            isMoving.value = false;
            quietVp.value = {...vp.value};
        }, 150);
    },
);
const snapPx = (v: number) => {
    const dpr = typeof window === "undefined" ? 1 : window.devicePixelRatio || 1;
    return Math.round(v * dpr) / dpr;
};
const worldTransform = computed(() => `translate(${snapPx(vp.value.x)}px, ${snapPx(vp.value.y)}px) scale(${vp.value.z})`);

/**
 * 画布上被盖住的边：标尺（横向贴顶、纵向贴左）、侧栏（贴右边，或窄画布里的抽屉在底下），以及贴边的两条：全书轨（横向贴下沿、
 * 纵向贴右边）与选中栏（有选中时；横向在全书轨上面，纵向贴下沿）。落点、居中、夹视野都按去掉这几条边以后的那一块（可用区）算。
 */
/** 全书轨占的那一条；整本书一拍有先后的都没有（新书规划）时没有轨，那一条也不让出来。 */
function railInset(): number {
    return rail.value ? (railThin.value ? RAIL.thin : RAIL.size) : 0;
}
function insetOf(d: BeatDirection) {
    const rail = railInset();
    const sel = selectedBeat.value ? (narrow.value ? SELROW.narrow : SELROW.h) : 0;
    const editRight = narrow.value ? 0 : editInset.value;
    const editBottom = narrow.value ? editInset.value : 0;
    if (d === "horizontal") return {left: 0, top: rulerSize.value.h, right: sideRight.value + editRight, bottom: sideBottom.value + rail + sel + editBottom};
    return {left: rulerSize.value.v, top: 0, right: rail + sideRight.value + editRight, bottom: sideBottom.value + sel + editBottom};
}

/** 可用区（屏幕坐标）。 */
function availableArea(d: BeatDirection = drawing.value?.layout.dir ?? dir.value): ScreenArea {
    const ins = insetOf(d);
    return {x0: ins.left, y0: ins.top, x1: canvasW.value - ins.right, y1: canvasH.value - ins.bottom};
}

/**
 * 不让内容整个跑出画布。先后轴上两头各最多留一截（`pad`），放得下时居中。横轴松一些：两头各至少留在画布里三成——全书的横轴范围
 * 是所有列里最宽处撑出来的，局部往往只用了其中一段，要能把这一段挪到画布中间（见落点规则）。整张图在横轴上放得下时也这样，不强行
 * 把整张图居中：居中整张图会把局部的内容推到一边（第四段走查看到“只留这些”打开时上面空了一半）。
 */
function clampFlow(pos: number, size: number, start: number, end: number, pad: number): number {
    const avail = end - start;
    if (size <= avail) return start + (avail - size) / 2;
    return Math.max(end - size - pad, Math.min(start + pad, pos));
}

function clampCross(pos: number, size: number, start: number, end: number): number {
    const avail = end - start;
    return Math.max(start - size + avail * 0.3, Math.min(end - avail * 0.3, pos));
}

function clampVp(v: Viewport, layout: BeatLayout | null = drawing.value?.layout ?? null): Viewport {
    if (!layout) return v;
    const b = availableArea(layout.dir);
    if (layout.dir === "horizontal") return {x: clampFlow(v.x, layout.width * v.z, b.x0, b.x1, 160), y: clampCross(v.y, layout.height * v.z, b.y0, b.y1), z: v.z};
    return {x: clampCross(v.x, layout.width * v.z, b.x0, b.x1), y: clampFlow(v.y, layout.height * v.z, b.y0, b.y1, 160), z: v.z};
}

/** 可用区的中心（屏幕坐标）。 */
function contentCenter(d: BeatDirection) {
    const b = availableArea(d);
    return {x: (b.x0 + b.x1) / 2, y: (b.y0 + b.y1) / 2};
}

/**
 * 换一版时的视野：`anchorBeat`（合成一场的那几拍的第一拍）左上角在屏幕上不动；没给时取选中的拍（没有选中时取旧画面上离中心
 * 最近、两版都有的那拍）的中心不动。位置按那一拍自己（块里的那一行）算。它原来在画布外面或贴着边时收进来，整个都在画布里。
 */
function anchoredViewport(prev: Drawing, next: Drawing, z: number, anchorBeat: string | null): Viewport {
    const sel = selectedId.value;
    let anchorId = anchorBeat;
    if (!anchorId && sel && rowBoxOf(prev.layout, sel) && rowBoxOf(next.layout, sel)) anchorId = sel;
    if (!anchorId) {
        const c = contentCenter(prev.layout.dir);
        let best = Number.POSITIVE_INFINITY;
        for (const node of visibleNodes.value) {
            for (const beatId of node.beatIds) {
                const box = rowBoxOf(prev.layout, beatId);
                if (!box || !rowBoxOf(next.layout, beatId)) continue;
                const d = Math.hypot((box.x + box.w / 2) * z + vp.value.x - c.x, (box.y + box.h / 2) * z + vp.value.y - c.y);
                if (d < best) {
                    best = d;
                    anchorId = beatId;
                }
            }
        }
    }
    if (!anchorId) return initialViewport(next, z);
    const pb = rowBoxOf(prev.layout, anchorId);
    const nb = rowBoxOf(next.layout, anchorId);
    if (!pb || !nb) return initialViewport(next, z);
    const vb = availableArea(next.layout.dir);
    if (anchorBeat) {
        // 合成一场、撤销：左上角对齐，再收进画布
        const sx = Math.max(vb.x0 + 16, Math.min(vb.x1 - nb.w * z - 16, pb.x * z + vp.value.x));
        const sy = Math.max(vb.y0 + 16, Math.min(vb.y1 - nb.h * z - 16, pb.y * z + vp.value.y));
        return {x: sx - nb.x * z, y: sy - nb.y * z, z};
    }
    const halfW = (nb.w * z) / 2 + 16;
    const halfH = (nb.h * z) / 2 + 16;
    const sx = Math.max(vb.x0 + halfW, Math.min(vb.x1 - halfW, (pb.x + pb.w / 2) * z + vp.value.x));
    const sy = Math.max(vb.y0 + halfH, Math.min(vb.y1 - halfH, (pb.y + pb.h / 2) * z + vp.value.y));
    return {x: sx - (nb.x + nb.w / 2) * z, y: sy - (nb.y + nb.h / 2) * z, z};
}

/**
 * 换版时“画面没动”的视野：锚定的那一拍（两版都有它时）、否则选中的或画布中间那一拍在屏幕上不动。跟过去（挪了先后的后果）时
 * 不拿挪走的拍当锚：选中的常就是被挪走的后果，拿它当锚等于已经跟过去了，算不出跟了多远（r24i 量到跟了 1168 像素没压历史）；
 * 取画布中间离得最近、两版都有、这次没动的那一拍。
 */
function stayViewport(focus: Focus, prev: Drawing, next: Drawing, z: number): Viewport {
    if (focus.kind === "follow") {
        const moved = recent.value.ids;
        const c = contentCenter(prev.layout.dir);
        let best: string | null = null;
        let bestD = Number.POSITIVE_INFINITY;
        for (const node of visibleNodes.value) {
            for (const beatId of node.beatIds) {
                if (moved.has(beatId)) continue;
                const box = rowBoxOf(prev.layout, beatId);
                if (!box || !rowBoxOf(next.layout, beatId)) continue;
                const d = Math.hypot((box.x + box.w / 2) * z + vp.value.x - c.x, (box.y + box.h / 2) * z + vp.value.y - c.y);
                if (d < bestD) {
                    bestD = d;
                    best = beatId;
                }
            }
        }
        return anchoredViewport(prev, next, z, best);
    }
    const id = focus.kind === "anchor" && rowBoxOf(prev.layout, focus.beatId) && rowBoxOf(next.layout, focus.beatId) ? focus.beatId : null;
    return anchoredViewport(prev, next, z, id);
}

/**
 * 从 `base` 挪最少的一段，让这几拍（行或拍卡）都离可用区四边至少 24 像素；它们合起来比可用区还大时为 null（交给落点规则）。
 */
function nudgeToShow(L: BeatLayout, beatIds: readonly string[], area: ScreenArea, base: Viewport, z: number): Viewport | null {
    const boxes = beatIds.map((id) => rowBoxOf(L, id)).filter((b): b is Rect => Boolean(b));
    if (boxes.length === 0) return null;
    const PAD = 24;
    const x0 = Math.min(...boxes.map((b) => b.x)) * z + base.x;
    const y0 = Math.min(...boxes.map((b) => b.y)) * z + base.y;
    const x1 = Math.max(...boxes.map((b) => b.x + b.w)) * z + base.x;
    const y1 = Math.max(...boxes.map((b) => b.y + b.h)) * z + base.y;
    if (x1 - x0 + 2 * PAD > area.x1 - area.x0 || y1 - y0 + 2 * PAD > area.y1 - area.y0) return null;
    const shift = (lo: number, hi: number, a0: number, a1: number) => (lo < a0 + PAD ? a0 + PAD - lo : hi > a1 - PAD ? a1 - PAD - hi : 0);
    return {x: base.x + shift(x0, x1, area.x0, area.x1), y: base.y + shift(y0, y1, area.y0, area.y1), z};
}

/** 没有选中时停在“写到哪了”：写进了正文的拍里先后最晚的那拍。 */
function initialViewport(next: Drawing, z: number): Viewport {
    const focus = props.initialFocusBeatId ?? selectedId.value;
    const area = availableArea(next.layout.dir);
    if (focus && rowBoxOf(next.layout, focus)) return landingViewport(next.layout, {kind: "beat", beatId: focus, mode: "center"}, area, vp.value, z);
    const latest = [...next.view.placed].reverse().find((b) => tellingsOf(idx.value, b.id).some((t) => t.written)) ?? next.view.placed[0];
    return latest && rowBoxOf(next.layout, latest.id) ? landingViewport(next.layout, {kind: "beat", beatId: latest.id, mode: "center"}, area, vp.value, z) : {x: 0, y: 0, z};
}

const prefersReducedMotion = () => typeof window !== "undefined" && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
const motionMs = () => (rootRef.value && !prefersReducedMotion() ? layoutMotionMs(rootRef.value) : 0);

let animFrame: number | null = null;
let animTarget: Viewport | null = null;
function stopAnimation() {
    if (animFrame !== null) cancelAnimationFrame(animFrame);
    animFrame = null;
    animTarget = null;
    zoomTarget = null;
}

/** 视野平滑挪到目标（按 rAF 插值，裁剪与标尺跟着每一帧走）；减弱动效时直接到。 */
function animateVp(target: Viewport) {
    stopAnimation();
    const to = clampVp(target);
    const duration = motionMs();
    if (!mounted.value || duration <= 0) {
        vp.value = to;
        return;
    }
    const from = {...vp.value};
    const t0 = performance.now();
    animTarget = to;
    const step = (now: number) => {
        const k = Math.min(1, (now - t0) / duration);
        const e = 1 - (1 - k) ** 3;
        vp.value = {x: from.x + (to.x - from.x) * e, y: from.y + (to.y - from.y) * e, z: from.z + (to.z - from.z) * e};
        animFrame = k < 1 ? requestAnimationFrame(step) : null;
        if (k >= 1) animTarget = null;
    };
    animFrame = requestAnimationFrame(step);
}

/**
 * 落点：所有跳转（结果、大纲、检查、这一拍、引用节点、因果链、键盘移动、返回、合成一场与撤销）都从这里算视野
 * （规则见 `story-beat-landing.ts`），夹边以后平滑挪过去。排版要换时不在这里，等新的一版提交（`pendingFocus`）。
 * 从正在进行的视野动画的终点算起：连着按方向键时，第二步不按半路的位置算。返回目标视野。
 */
function land(target: LandingTarget): Viewport | null {
    const s = drawing.value;
    if (!s) return null;
    const from = animTarget ?? vp.value;
    const to = clampVp(landingViewport(s.layout, target, availableArea(s.layout.dir), from), s.layout);
    if (Math.abs(to.x - from.x) < 0.5 && Math.abs(to.y - from.y) < 0.5 && to.z === from.z) return to;
    animateVp(to);
    return to;
}

/**
 * 滚轮缩放：每一格只改目标倍数，每帧往目标靠一截（指针下的那一点不动），连着滚时是一段平滑的缩放，不是一跳一跳的。
 */
let zoomTarget: {z: number; sx: number; sy: number} | null = null;
function zoomTo(z: number, sx: number, sy: number) {
    const target = Math.max(ZOOM.min, Math.min(ZOOM.max, z));
    if (prefersReducedMotion() || !mounted.value) {
        const v = vp.value;
        vp.value = clampVp({x: sx - ((sx - v.x) / v.z) * target, y: sy - ((sy - v.y) / v.z) * target, z: target});
        return;
    }
    const running = zoomTarget !== null && animFrame !== null;
    if (!running) stopAnimation();
    zoomTarget = {z: target, sx, sy};
    if (running) return;
    const step = () => {
        const t = zoomTarget;
        if (!t) return;
        const v = vp.value;
        const nz = Math.abs(t.z - v.z) < 0.002 ? t.z : v.z + (t.z - v.z) * 0.32;
        const wx = (t.sx - v.x) / v.z;
        const wy = (t.sy - v.y) / v.z;
        vp.value = clampVp({x: t.sx - wx * nz, y: t.sy - wy * nz, z: nz});
        if (nz === t.z) {
            zoomTarget = null;
            animFrame = null;
            return;
        }
        animFrame = requestAnimationFrame(step);
    };
    animFrame = requestAnimationFrame(step);
}

function zoomBy(factor: number) {
    const c = contentCenter(drawing.value?.layout.dir ?? dir.value);
    zoomTo((zoomTarget?.z ?? vp.value.z) * factor, c.x, c.y);
}

function onWheel(ev: WheelEvent) {
    const rect = canvasRef.value?.getBoundingClientRect();
    if (!rect || !drawing.value) return;
    ev.preventDefault();
    const sx = ev.clientX - rect.left;
    const sy = ev.clientY - rect.top;
    // 与第 23 轮同一约定：竖着滚是缩放；横着滚（触控板）或按住 Shift 是平移，Shift 时沿先后轴走
    if (ev.ctrlKey || ev.metaKey || (!ev.shiftKey && Math.abs(ev.deltaX) < 1)) {
        zoomTo((zoomTarget?.z ?? vp.value.z) * (ev.deltaY < 0 ? 1.12 : 1 / 1.12), sx, sy);
        return;
    }
    stopAnimation();
    const v = vp.value;
    const H = drawing.value.layout.dir === "horizontal";
    const along = ev.shiftKey && Math.abs(ev.deltaX) < 1 ? ev.deltaY : 0;
    const dx = ev.shiftKey ? (H ? along || ev.deltaX : 0) : ev.deltaX;
    const dy = ev.shiftKey ? (H ? 0 : along || ev.deltaX) : ev.deltaY;
    vp.value = clampVp({x: v.x - dx, y: v.y - dy, z: v.z});
}

/** 按下的地方：拖动是平移；没拖动就松开是点击（点在一条线上时跳到它的另一头，点在空白处取消选中）。 */
let panStart: {px: number; py: number; vx: number; vy: number; moved: boolean; id: number; edgeId: string | null} | null = null;
function onCanvasPointerDown(ev: PointerEvent) {
    if (ev.button !== 0 || !drawing.value) return;
    const target = ev.target as Element | null;
    // 卡片、引用节点、框上的控件与浮层上按下不平移
    if (target?.closest("[data-node-id], [data-ref-id], [data-bn-control], [data-frame-control]")) return;
    // 拦住默认行为：不拦时拖动会顺带选中标尺等处的字，下一次在选区附近按下，浏览器转去拖那段文字
    // （dragstart → pointercancel），平移只走第一步。拦了以后点画布不会自动拿焦点，快捷键绑在根上，要手动交给画布。
    ev.preventDefault();
    canvasRef.value?.focus({preventScroll: true});
    stopAnimation();
    const edgeId = target?.closest<SVGElement>("[data-edge-hit]")?.dataset.edgeHit ?? null;
    panStart = {px: ev.clientX, py: ev.clientY, vx: vp.value.x, vy: vp.value.y, moved: false, id: ev.pointerId, edgeId};
    canvasRef.value?.setPointerCapture(ev.pointerId);
}
function onCanvasPointerMove(ev: PointerEvent) {
    if (linkDrag.value && ev.pointerId === linkDrag.value.pointerId) {
        updateLinkDrag(ev.clientX, ev.clientY);
        return;
    }
    if (beatDrag.value && ev.pointerId === beatDrag.value.pointerId && !beatDrag.value.settling) {
        updateBeatDrag(ev.clientX, ev.clientY);
        return;
    }
    if (!panStart || ev.pointerId !== panStart.id) return;
    const dx = ev.clientX - panStart.px;
    const dy = ev.clientY - panStart.py;
    if (!panStart.moved && Math.hypot(dx, dy) < 4) return;
    panStart.moved = true;
    isPanning.value = true;
    hoveredEdge.value = null;
    closePeek();
    vp.value = clampVp({x: panStart.vx + dx, y: panStart.vy + dy, z: vp.value.z});
}
function onCanvasPointerUp(ev: PointerEvent) {
    if (linkDrag.value && ev.pointerId === linkDrag.value.pointerId) {
        if (ev.type === "pointerup") updateLinkDrag(ev.clientX, ev.clientY);
        finishLinkDrag(ev.type !== "pointerup");
        return;
    }
    const bd = beatDrag.value;
    if (bd && ev.pointerId === bd.pointerId && !bd.settling) {
        // 没拖开就松手是一次点击（点击照常选中，这里只收起按下时记的那一份）；指针丢了（pointercancel）是放弃
        if (!bd.active) beatDrag.value = null;
        else {
            if (ev.type === "pointerup") updateBeatDrag(ev.clientX, ev.clientY);
            finishBeatDrag(ev.type !== "pointerup");
        }
        return;
    }
    if (!panStart || ev.pointerId !== panStart.id) return;
    const wasClick = !panStart.moved;
    const edgeId = panStart.edgeId;
    panStart = null;
    isPanning.value = false;
    canvasRef.value?.releasePointerCapture(ev.pointerId);
    if (!wasClick) return;
    const rect = canvasRef.value?.getBoundingClientRect();
    if (edgeId && rect && ev.type === "pointerup") jumpAlongEdge(edgeId, ev.clientX - rect.left, ev.clientY - rect.top);
    else selectBeat(null);
}

// ---------------------------------------------------------------------------
// 换版的过渡
// ---------------------------------------------------------------------------
//
// 还会重排的只有改模型（合成一场、撤销、重做）、换世界线、换排法与“只留这些”。上一段逐帧改一个进度、让 Vue 重算所有卡与线，
// 霜钟录上一次过渡要重算几百个节点几十帧；这里只动合成层，过渡期间 Vue 不做事：
// 1. `captureTransition`（换掉 drawing 之前）：按旧的一版与旧视野算出旧视野里每一拍（块里的行、拍卡）、每个节点、每个引用节点
//    在画布上的位置；旧画面整层拷一份残影，里面新的一版也有的节点藏起来，剩下只在旧版里有的节点与旧的线、标注。
// 2. `playTransition`（新的一版挂上以后）：视野里挂着的节点、引用节点与框用 Web Animations 从旧位置滑到新位置（只动 transform）；
//    新出现的块里的行从它们原来的位置（别处的拍卡、别的块里的行）滑进来，块的外壳淡入；旧位置在旧视野外的、或没有旧位置的
//    直接到位并淡入。残影淡出；新的线与标注等卡到得差不多了再淡入。视野外的节点没挂在页面上，不做动画。
// 动画都是合成层上的 transform 与 opacity，平移、缩放照常（动画按世界坐标走，视野挪了也跟着）。

interface TransitionFrom {
    /** 旧的一版里在旧视野内的每一拍（行或拍卡）、节点、引用节点（按 `refMatchKey`）与框在画布上的矩形。 */
    readonly beats: ReadonlyMap<string, Rect>;
    /** 旧的一版里每个节点有哪几拍（块里新来的行另做过渡）。 */
    readonly nodeBeats: ReadonlyMap<string, readonly string[]>;
    /** 写入的换版（同一条世界线、同一个方向，不是只差“只留这些”）：线一条一条地过渡；别的换版整层淡入。 */
    readonly edit: boolean;
    /** 写入的换版：旧的一版每条线的路径（同一条线路径没变就留着不动，新接上的从前因那头画过去）。 */
    readonly edgeD: ReadonlyMap<string, string>;
    readonly nodes: ReadonlyMap<string, Rect>;
    readonly refs: ReadonlyMap<string, Rect>;
    readonly frames: ReadonlyMap<string, Rect>;
    readonly ghost: HTMLElement | null;
}

const transitioning = ref(false);
let transitionTimer: ReturnType<typeof setTimeout> | null = null;
let transitionToken = 0;
const TRANSITION_EASING = "cubic-bezier(0.23, 1, 0.32, 1)";

function stopTransition() {
    if (transitionTimer !== null) clearTimeout(transitionTimer);
    transitionTimer = null;
    transitioning.value = false;
    for (const el of canvasRef.value?.querySelectorAll(".bn-ghost") ?? []) el.remove();
    const world = worldRef.value;
    if (world && typeof world.getAnimations === "function") for (const a of world.getAnimations({subtree: true})) a.cancel();
}

const toScreen = (r: Rect, v: Viewport): Rect => ({x: r.x * v.z + v.x, y: r.y * v.z + v.y, w: r.w * v.z, h: r.h * v.z});

function captureTransition(prev: Drawing, prevVp: Viewport, next: Drawing): TransitionFrom | null {
    const world = worldRef.value;
    if (!world || typeof world.animate !== "function" || !mounted.value || motionMs() <= 0) return null;
    stopTransition();
    const onCanvas = (r: Rect) => r.x + r.w > 0 && r.x < canvasW.value && r.y + r.h > 0 && r.y < canvasH.value;
    const beats = new Map<string, Rect>();
    const nodes = new Map<string, Rect>();
    const nodeBeats = new Map<string, readonly string[]>();
    for (const n of visibleNodes.value) {
        const sr = toScreen(n, prevVp);
        if (!onCanvas(sr)) continue;
        nodes.set(n.id, sr);
        nodeBeats.set(n.id, n.beatIds);
        if (n.rows) for (const r of n.rows) beats.set(r.beatId, toScreen(r, prevVp));
        else beats.set(n.id, sr);
    }
    const refs = new Map<string, Rect>();
    for (const r of visibleRefs.value) {
        const sr = toScreen(r, prevVp);
        if (onCanvas(sr)) refs.set(refMatchKey(r.ref), sr);
    }
    const frames = new Map<string, Rect>();
    for (const f of visibleFrames.value) frames.set(f.frame.id, toScreen(f, prevVp));
    const edit = prev.worldId === next.worldId && prev.layout.dir === next.layout.dir && !onlySwitch(prev, next);
    const edgeD = new Map<string, string>();
    if (edit) for (const e of prev.layout.edges) edgeD.set(e.id, e.d);
    // 残影：新的一版也有的节点、引用节点与框藏起来（它们在新画面里滑过去），留下只在旧版里有的与旧的线、标注
    const ghost = world.cloneNode(true) as HTMLElement;
    ghost.classList.add("bn-ghost");
    ghost.setAttribute("aria-hidden", "true");
    ghost.setAttribute("inert", "");
    for (const el of ghost.querySelectorAll<HTMLElement>("[data-node-id]")) if (next.layout.nodes.has(el.dataset.nodeId!)) el.style.visibility = "hidden";
    const nextRefKeys = new Set(next.layout.refs.map((r) => refMatchKey(r.ref)));
    for (const el of ghost.querySelectorAll<HTMLElement>("[data-ref-id]")) if (nextRefKeys.has(el.dataset.refKey ?? "")) el.style.visibility = "hidden";
    for (const el of ghost.querySelectorAll<HTMLElement>("[data-frame-id]")) if (next.layout.frames.some((f) => f.frame.id === el.dataset.frameId)) el.style.visibility = "hidden";
    // 写入时没变的线（同一条、路径一样）在新的一版里照常画着、不做过渡，残影里就不要它（否则淡出时叠成一深一浅两条）
    if (edit) {
        for (const el of ghost.querySelectorAll<SVGPathElement>("path.bn-edge[data-edge-id]")) {
            const id = el.getAttribute("data-edge-id");
            if (id && next.layout.edgeById.get(id)?.d === el.getAttribute("d")) el.style.visibility = "hidden";
        }
    }
    // 编辑用的东西（打字的那一格、连接点、拖着的线、被拒的原因）不进残影
    for (const el of ghost.querySelectorAll("[data-bn-typing], [data-bn-why-edit], [data-bn-port], [data-bn-linkline], [data-bn-target], [data-bn-refusal]")) el.remove();
    // 拷贝里的 id（箭头的 marker）与供测量用的 data 属性去掉，免得和活的一份混在一起
    for (const el of ghost.querySelectorAll("[id]")) el.removeAttribute("id");
    const dataAttrs = ["data-node-id", "data-beat-id", "data-ref-id", "data-edge-id", "data-conn-id", "data-frame-id", "data-bn-layer", "data-scene-row", "data-scene-id"];
    for (const el of ghost.querySelectorAll(dataAttrs.map((a) => `[${a}]`).join(","))) for (const a of dataAttrs) el.removeAttribute(a);
    ghost.removeAttribute("data-bn-layer");
    return {beats, nodeBeats, edit, edgeD, nodes, refs, frames, ghost};
}

/** 同一个引用节点换了宿主（合成一场时宿主从拍卡换成块）还认得出：种类加对方的几拍。 */
function refMatchKey(ref: BeatRefSpec): string {
    return `${ref.kind}:${ref.items.map((i) => i.beatId).sort().join(",")}`;
}

function playTransition(from: TransitionFrom, next: Drawing): void {
    const duration = motionMs();
    const token = (transitionToken += 1);
    transitioning.value = true;
    if (from.ghost && canvasRef.value && worldRef.value) {
        const ghost = from.ghost;
        canvasRef.value.insertBefore(ghost, worldRef.value);
        ghost.animate([{opacity: 1}, {opacity: 0}], {duration: Math.round(duration * 0.45), easing: "ease-out", fill: "forwards"}).finished.then(
            () => ghost.remove(),
            () => ghost.remove(),
        );
    }
    void nextTick(() => {
        const world = worldRef.value;
        if (!world || token !== transitionToken) return;
        const v = vp.value;
        const slide = (el: Element, now: Rect, old: Rect, fade: boolean) => {
            const dx = (old.x - now.x) / v.z;
            const dy = (old.y - now.y) / v.z;
            const frames: Keyframe[] = fade ? [{transform: `translate(${dx}px, ${dy}px)`, opacity: 0}, {transform: "none", opacity: 1}] : [{transform: `translate(${dx}px, ${dy}px)`}, {transform: "none"}];
            el.animate(frames, {duration, easing: TRANSITION_EASING});
        };
        const fadeIn = (el: Element, delay = 0.25) => el.animate([{opacity: 0}, {opacity: 0, offset: delay}, {opacity: 1}], {duration, easing: "ease-out"});
        const L = next.layout;
        for (const el of world.querySelectorAll<HTMLElement>(":scope > [data-node-id]")) {
            const n = L.nodes.get(el.dataset.nodeId!);
            if (!n) continue;
            const now = toScreen(n, v);
            const old = from.nodes.get(n.id);
            if (old) {
                slide(el, now, old, false);
                // 块里新来的行（建在场里的一拍、加进来的一拍）：从它原来的地方滑进来（块在动，扣掉块自己的那一段），没有原来的地方就淡入
                if (n.rows) {
                    const had = from.nodeBeats.get(n.id) ?? [];
                    for (const r of n.rows) {
                        if (had.includes(r.beatId)) continue;
                        const rowEl = el.querySelector(`[data-scene-row="${CSS.escape(r.beatId)}"]`);
                        if (!rowEl) continue;
                        const oldRow = from.beats.get(r.beatId);
                        const nowRow = toScreen(r, v);
                        if (oldRow) {
                            const dx = (oldRow.x - nowRow.x - (old.x - now.x)) / v.z;
                            const dy = (oldRow.y - nowRow.y - (old.y - now.y)) / v.z;
                            rowEl.animate([{transform: `translate(${dx}px, ${dy}px)`}, {transform: "none"}], {duration, easing: TRANSITION_EASING});
                        } else rowEl.animate([{opacity: 0, transform: "translateY(-6px)"}, {opacity: 1, transform: "none"}], {duration, delay: Math.round(duration * 0.3), easing: TRANSITION_EASING, fill: "backwards"});
                    }
                }
                continue;
            }
            // 新出现的节点：从它里面的拍原来的位置来
            if (n.rows) {
                const moved = n.rows.filter((r) => from.beats.has(r.beatId));
                if (moved.length === 0) {
                    fadeIn(el);
                    continue;
                }
                el.animate([{opacity: 0.35}, {opacity: 1}], {duration, easing: "ease-out"});
                for (const r of n.rows) {
                    const rowEl = el.querySelector(`[data-scene-row="${CSS.escape(r.beatId)}"]`);
                    const oldRow = from.beats.get(r.beatId);
                    if (rowEl && oldRow) slide(rowEl, toScreen(r, v), {...oldRow, y: oldRow.y + (oldRow.h - r.h * v.z) / 2}, false);
                }
                continue;
            }
            const oldBeat = from.beats.get(n.id);
            if (oldBeat) slide(el, now, oldBeat, true);
            else fadeIn(el);
        }
        for (const el of world.querySelectorAll<HTMLElement>(":scope > [data-ref-id]")) {
            const r = L.refById.get(el.dataset.refId!);
            if (!r) continue;
            const old = from.refs.get(refMatchKey(r.ref));
            if (old) slide(el, toScreen(r, v), old, false);
            else fadeIn(el);
        }
        for (const el of world.querySelectorAll<HTMLElement>(":scope > [data-frame-id], :scope > [data-decision]")) {
            const f = L.frames.find((x) => x.frame.id === el.dataset.frameId);
            const old = f ? from.frames.get(f.frame.id) : undefined;
            if (f && old) slide(el, toScreen(f, v), old, false);
            else fadeIn(el, 0.5);
        }
        // 线与标注：卡到得差不多了再淡入（旧的在残影里已经淡出）。写入时一条一条地看：路径没变的留着不动，变了的淡入，新接上的
        // 从前因那头画过去（看得出接上了哪一条）
        if (from.edit) {
            const drawOn = (el: SVGPathElement) => {
                const len = el.getTotalLength();
                if (!Number.isFinite(len) || len <= 0) return;
                el.animate([{strokeDasharray: `${len} ${len}`, strokeDashoffset: `${len}`}, {strokeDasharray: `${len} ${len}`, strokeDashoffset: "0"}], {
                    duration: Math.round(duration * 1.1),
                    delay: Math.round(duration * 0.4),
                    easing: TRANSITION_EASING,
                    fill: "backwards",
                });
            };
            for (const el of world.querySelectorAll<SVGPathElement>(":scope > [data-bn-lines] path.bn-edge[data-edge-id], :scope > [data-bn-lines] path.bn-conn")) {
                const id = el.getAttribute("data-edge-id");
                const old = id ? from.edgeD.get(id) : undefined;
                if (id && old === undefined) drawOn(el);
                else if (!id || old !== el.getAttribute("d")) fadeIn(el, 0.55);
            }
            for (const el of world.querySelectorAll(":scope > .bn-labels")) fadeIn(el, 0.55);
        } else for (const el of world.querySelectorAll(":scope > [data-bn-lines], :scope > .bn-labels")) fadeIn(el, 0.55);
        transitionTimer = setTimeout(() => {
            if (token === transitionToken) transitioning.value = false;
            transitionTimer = null;
        }, duration + 40);
    });
}

// ---------------------------------------------------------------------------
// 选中、上下游、因果链、导航历史
// ---------------------------------------------------------------------------

const selectedId = ref<string | null>(props.initialSelectedId);
/** 悬停的那一拍（块里的一行或拍卡）：接着它的线加深。 */
const hoveredBeat = ref<string | null>(null);
const layerMode = ref<LayerMode>(props.initialLayers?.dir ?? "direct");
const layerDepth = ref<number>(props.initialLayers?.depth ?? 1);
/** 选中的那一拍；刚建的拍排版还没出来时这一版里没有它，从当前的视图取（选中栏不闪）。 */
const selectedBeat = computed(() => (selectedId.value && drawing.value ? (drawing.value.view.byId.get(selectedId.value) ?? view.value.byId.get(selectedId.value) ?? null) : null));
/**
 * 因果链：选中一拍（`chainFrom`）后按住 Shift 点的另一拍（`chainTo`）。两头记下来，不跟着选中走：沿链一步步点过去时链还在，
 * 选中离开这条链时才收起。
 */
const chainFrom = ref<string | null>(props.initialChainTo ? props.initialSelectedId : null);
const chainTo = ref<string | null>(props.initialChainTo);
function clearChain() {
    chainFrom.value = null;
    chainTo.value = null;
}
/** 检查里走到的时间打架：两拍都亮、连它们的前因描警示色。 */
const conflictFocus = shallowRef<TimeConflictItem | null>(null);

let restoringHistory = false;
watch(selectedId, (id, prev) => {
    // 换了选中就回到“直接”，免得新选的拍一下子点亮好几层；因果链、走到的时间打架跟着收起
    if (restoringHistory || id === prev) return;
    if (prev !== null) layerMode.value = "direct";
    const onChain = chain.value ? chain.value.beatIds.includes(id ?? "") : id === chainFrom.value || id === chainTo.value;
    if (chainTo.value && !onChain) clearChain();
    if (conflictFocus.value && !(id && conflictFocus.value.beatIds.includes(id))) conflictFocus.value = null;
});

const chain = computed(() => {
    const s = drawing.value;
    const a = chainFrom.value;
    const b = chainTo.value;
    if (!s || !a || !b || !s.view.byId.has(a) || !s.view.byId.has(b)) return null;
    return causalChain(s.view, a, b);
});

/**
 * 选中带来的点亮：直接前因与后果（其余不淡）；上下游 N 层（其余淡化，记每拍在第几层）；因果链（链上的拍与前因，其余淡化）；
 * 检查里走到的时间打架（两拍与它们之间的前因，警示色）。拍与前因（拍到拍）的集合。
 */
const selectionLit = computed(() => {
    const s = drawing.value;
    const id = selectedId.value;
    if (!s || !id || !s.view.byId.has(id)) return null;
    if (chainFrom.value && chainTo.value && s.view.byId.has(chainFrom.value) && s.view.byId.has(chainTo.value)) {
        const c = chain.value;
        if (c) return {beats: new Set(c.beatIds), edges: new Set(c.edges.map((e) => e.id)), dimOthers: true, warn: false, depthOf: null};
        return {beats: new Set([chainFrom.value, chainTo.value]), edges: new Set<string>(), dimOthers: false, warn: false, depthOf: null};
    }
    const cf = conflictFocus.value;
    if (cf && cf.beatIds.includes(id)) {
        const set = new Set(cf.beatIds);
        const edges = s.view.edges.filter((e) => set.has(e.sourceId) && set.has(e.targetId));
        return {beats: set, edges: new Set(edges.map((e) => e.id)), dimOthers: false, warn: true, depthOf: null};
    }
    // 只是选中（“直接”）：别的拍都不点亮，只有选中的那一拍是选中的样子（开发者 12-15：选中一拍时前因后果跟着亮一圈，不喜欢）。连到它的线
    // 照旧比别的线显眼、线上写“为什么”、线出屏那一头贴签：这些说的是线，不是那一头的拍
    if (layerMode.value === "direct") {
        const edges = [...(s.view.inEdges.get(id) ?? []), ...(s.view.outEdges.get(id) ?? [])];
        return {beats: new Set([id]), edges: new Set(edges.map((e) => e.id)), dimOthers: false, warn: false, depthOf: null};
    }
    const layers = causalLayers(s.view, id, layerMode.value, layerDepth.value);
    return {beats: layers.beatIds, edges: layers.edgeIds, dimOthers: true, warn: false, depthOf: layers.depthOf};
});

/** 层数记号：上下游时亮的拍写第几层。 */
function layerMarkOf(id: string): string {
    const d = selectionLit.value?.depthOf?.get(id);
    if (!d) return "";
    return `${layerMode.value === "up" ? "↑" : "↓"}${d}`;
}

interface HistoryEntry {
    readonly worldId: string;
    readonly selectedId: string | null;
    readonly vp: Viewport;
    readonly dir: BeatDirection;
}
const backStack = ref<HistoryEntry[]>([]);
const forwardStack = ref<HistoryEntry[]>([]);

function snapshot(): HistoryEntry {
    return {worldId: drawing.value?.worldId ?? worldId.value, selectedId: selectedId.value, vp: {...(animTarget ?? vp.value)}, dir: drawing.value?.layout.dir ?? dir.value};
}
function pushBack(entry: HistoryEntry) {
    backStack.value = [...backStack.value.slice(-49), entry];
    forwardStack.value = [];
}

/**
 * 导航历史只记大跳（VS Code 的“后退”记大跳、不记小挪）：换了世界线，或选中换了、新选中离原来一屏以上（先后轴或另一轴上超过可用区
 * 的长度）；原来没有选中时看视野挪了多远。键盘、点选、跳转都走这里。
 */
function recordJump(before: HistoryEntry, target: Viewport | null) {
    if (restoringHistory) return;
    if (before.worldId !== worldId.value) {
        pushBack(before);
        return;
    }
    const s = drawing.value;
    if (!s) return;
    const area = availableArea(s.layout.dir);
    const W = area.x1 - area.x0;
    const Hh = area.y1 - area.y0;
    const z = vp.value.z;
    const a = before.selectedId ? rowBoxOf(s.layout, before.selectedId) : undefined;
    const b = selectedId.value ? rowBoxOf(s.layout, selectedId.value) : undefined;
    let far: boolean;
    if (a && b) far = Math.abs(a.x + a.w / 2 - (b.x + b.w / 2)) * z > W || Math.abs(a.y + a.h / 2 - (b.y + b.h / 2)) * z > Hh;
    else {
        const t = target ?? vp.value;
        far = Math.abs(t.x - before.vp.x) > W || Math.abs(t.y - before.vp.y) > Hh;
    }
    if (far) pushBack(before);
}

/**
 * 跳转以后把键盘焦点交给选中的那一拍（拍卡，或块里那一行；没有选中时交给画布）：被点的引用节点在换版后就没了，焦点掉到 body 上，
 * `Alt+←` 与 Esc 就收不到了。卡要等视野挪过去才挂上，所以逐帧找，最多等一秒半。
 */
let focusTarget: string | null = null;
/** 程序把焦点交还画布（换版后元素没了、返回到没有选中的地方）：画布不当成键盘 Tab 进来，不去选中视野中间那一拍。 */
let quietCanvasFocus = false;
function focusCanvasQuietly() {
    quietCanvasFocus = true;
    canvasRef.value?.focus({preventScroll: true});
    quietCanvasFocus = false;
}
/**
 * 键盘焦点交给这一拍（马上找它的元素，没画出来就一帧一帧等）。`quiet` 时它拿到焦点也不按落点规则放进视野：导航历史退回去时视野已经复原到那时的样子，
 * 那时选中的拍可能已经被挪走了（接前因挪了后果），不能再跟着焦点跳过去（r24i：`Alt+←` 落在挪走以后的后果上，不是接之前的地方）。
 */
let quietBeatFocus: string | null = null;
function moveFocusSoon(beatId: string | null, quiet = false) {
    const token = beatId ?? "";
    focusTarget = token;
    let tries = 0;
    const step = () => {
        if (focusTarget !== token) return;
        const el = beatId ? beatEl(beatId) : canvasRef.value;
        if (el) {
            if (beatId) {
                quietBeatFocus = quiet ? beatId : null;
                el.focus({preventScroll: true});
                quietBeatFocus = null;
            } else focusCanvasQuietly();
            focusTarget = null;
            return;
        }
        // 那一拍还没画出来（新拍的排版还在 Worker 里，打字快时回车比排版早）：焦点先交给画布，不掉到 body 上，Ctrl+Z、Tab 照样
        // 收得到（画布上的键按选中的那一拍算）；画出来以后再挪到它上面
        if (tries === 0 && !rootRef.value?.contains(document.activeElement)) focusCanvasQuietly();
        if ((tries += 1) < 90) requestAnimationFrame(step);
    };
    // 先试一次：那一拍已经在页面上时马上过去。等到下一帧的话，打字的一格收掉（Esc、回车）到下一帧之间焦点在 body 上，那时按的键
    // 没人收（r24i 量到 Esc 收掉改一句话以后焦点在 body）
    step();
}
function beatEl(beatId: string): HTMLElement | null {
    const esc = CSS.escape(beatId);
    return worldRef.value?.querySelector<HTMLElement>(`[data-beat-id="${esc}"] article, [data-scene-row="${esc}"]`) ?? null;
}

/**
 * 选中一拍（null 是取消选中）。`landMode` 给了时按落点规则把它放进视野：`center` 是跳转（结果、检查、大纲、引用），`reveal` 是
 * 键盘移动与 Tab 进来（只在出了可用区时挪）。按大跳的规则压导航历史。
 */
function selectBeat(id: string | null, landMode: "center" | "reveal" | null = null): void {
    const before = snapshot();
    selectedId.value = id;
    let target: Viewport | null = null;
    if (id && landMode) {
        if (layoutKey.value !== drawing.value?.key) pendingFocus = {kind: "center", beatId: id};
        else target = land({kind: "beat", beatId: id, mode: landMode});
    }
    recordJump(before, target);
}

/**
 * 跳到一拍：换到它看得到的世界线、选中并按落点规则放进视野。“只留这些”里没有它时先退出只留这些。`focus` 时把键盘焦点交给那一拍
 * （从画布上的引用节点跳时；从侧栏的列表走时焦点留在列表里）。
 */
function navigateTo(beatId: string, options: {focus?: boolean} = {}) {
    const beat = idx.value.beatById.get(beatId);
    if (!beat) return;
    const before = snapshot();
    if (!isBeatVisibleIn(idx.value, beat, worldId.value)) worldId.value = beat.worldId;
    if (onlySet.value && !onlySet.value.has(beatId)) findMode.value = "dim";
    refMenu.value = null;
    const keepConflict = conflictFocus.value;
    selectedId.value = beatId;
    conflictFocus.value = keepConflict && keepConflict.beatIds.includes(beatId) ? keepConflict : null;
    let target: Viewport | null = null;
    if (layoutKey.value !== drawing.value?.key) pendingFocus = {kind: "center", beatId};
    else target = land({kind: "beat", beatId, mode: "center"});
    recordJump(before, target);
    if (options.focus) moveFocusSoon(beatId);
}

// ---- 和章节编排共用选中（第十段，见 `story-beat-store.ts`） ----
//
// 这里选中一拍就写进商店；商店里的选中是别的标签改的，就跟过去：那一拍在这条世界线上看不到时换到它自己的那条线（选中的拍在别的
// 世界线上时因果网切到那条线，开发者 12-15），选中它、按落点规则放进视野（在屏里就不挪）。跟过去不抢键盘焦点（焦点在另一个标签里）。

const offHistory = store.onHistory(onStoreHistory);
let deferredSelection: {readonly beatId: string | null} | null = null;
let pendingExternalLine: string | null = null;
function applyPendingExternalLine() {
    if (!props.active || pendingExternalLine === null) return;
    if (pendingExternalLine !== props.line || pendingExternalLine === worldId.value) {
        pendingExternalLine = null;
        return;
    }
    if (beatState.value.worlds.some((w) => w.id === pendingExternalLine)) {
        const target = pendingExternalLine;
        pendingExternalLine = null;
        goToWorld(target, null);
    }
}
watch(selectedId, (id) => store.select(id, surfaceId));
watch(
    () => store.selection.value,
    (sel) => {
        if (sel.from === surfaceId) {
            deferredSelection = null;
            return;
        }
        if (!props.active) {
            deferredSelection = {beatId: sel.beatId};
            return;
        }
        followSelection(sel.beatId);
    },
);
watch(
    () => props.active,
    (now) => {
        if (!now) {
            settleEditors();
            editRef.value?.deactivate();
            stopAnimation();
            stopTransition();
            closePeek();
            legendOpen.value = false;
            moreMenuOpen.value = false;
            worldMenuOpen.value = false;
            refMenu.value = null;
            stepMenu.value = null;
            mergeDraft.value = null;
            menuEdge.value = null;
            return;
        }
        if (deferredSelection !== null) {
            const next = deferredSelection.beatId;
            deferredSelection = null;
            followSelection(next);
        }
        applyPendingExternalLine();
    },
);
watch(
    [() => store.pendingBeatJump.value, () => props.active],
    ([jump, active]) => {
        if (!active || !jump || !store.snapshot.value) return;
        store.consumeBeatJump(jump.token);
        const target = idx.value.beatById.get(jump.beatId);
        if (!target) {
            store.showNotice(bt("cantFindThisBeat"), {tone: "warn"});
            return;
        }
        const before = snapshot();
        const switched = !isBeatVisibleIn(idx.value, target, worldId.value);
        if (switched) worldId.value = target.worldId;
        if (onlySet.value && !onlySet.value.has(jump.beatId)) findMode.value = "dim";
        selectedId.value = jump.beatId;
        if (switched || layoutKey.value !== drawing.value?.key) {
            pushBack(before);
            pendingFocus = {kind: "center", beatId: jump.beatId};
        } else {
            const landed = land({kind: "beat", beatId: jump.beatId, mode: "center"});
            recordJump(before, landed);
        }
    },
    {immediate: true},
);
function followSelection(beatId: string | null) {
    if (beatId === selectedId.value) {
        if (beatId && drawing.value && layoutKey.value === drawing.value.key && drawing.value.view.byId.has(beatId)) land({kind: "beat", beatId, mode: "reveal"});
        return;
    }
    if (!beatId) {
        selectedId.value = null;
        return;
    }
    const beat = idx.value.beatById.get(beatId);
    if (!beat) return;
    const switched = !isBeatVisibleIn(idx.value, beat, worldId.value);
    if (switched) worldId.value = beat.worldId;
    if (onlySet.value && !onlySet.value.has(beatId)) findMode.value = "dim";
    refMenu.value = null;
    selectedId.value = beatId;
    // plot.beat-editor 输出 1：跟着章节编排的选中换线、平移不压因果网的导航历史
    if (layoutKey.value !== drawing.value?.key) pendingFocus = {kind: "center", beatId};
    else land({kind: "beat", beatId, mode: "reveal"});
}

function restore(entry: HistoryEntry) {
    restoringHistory = true;
    worldId.value = entry.worldId;
    selectedId.value = entry.selectedId;
    refMenu.value = null;
    if (layoutKey.value !== drawing.value?.key) pendingFocus = {kind: "restore", vp: entry.vp, dir: entry.dir, beatId: entry.selectedId};
    else if (entry.dir === drawing.value?.layout.dir) land({kind: "viewport", vp: entry.vp});
    else if (entry.selectedId) land({kind: "beat", beatId: entry.selectedId, mode: "center"});
    // 焦点在画布上（某一拍或画布本身）时跟着回去；在侧栏、查找框、全书轨里时留在原处。视野已经复原，焦点过去时不再挪视野
    if (focusOnCanvas()) moveFocusSoon(entry.selectedId, true);
    void nextTick(() => {
        restoringHistory = false;
    });
}

function goBack() {
    const entry = backStack.value.at(-1);
    if (!entry) return;
    backStack.value = backStack.value.slice(0, -1);
    forwardStack.value = [...forwardStack.value, snapshot()];
    restore(entry);
}

function goForward() {
    const entry = forwardStack.value.at(-1);
    if (!entry) return;
    forwardStack.value = forwardStack.value.slice(0, -1);
    backStack.value = [...backStack.value.slice(-49), snapshot()];
    restore(entry);
}

/**
 * 换到另一条世界线的图。给了 `beatId`（回溯节点、跨世界线的引用、结果里“别的世界线有”）时选中那一拍、放到中间。没给（顶栏的
 * 世界线菜单）时按 F9 第 3 条：选中的拍两条线都有就留着，位置不动（换版时 `anchoredViewport` 按它锚定）；没有就选切口那一拍
 * （`cutBeatOf`），屏里两条线都有的拍不动、再把它挪进可用区；没有选中时，屏里有两条线都有的拍就按它锚定，没有就把切口放到
 * 中间；连切口都没有才落到这条线的开头。
 */
function goToWorld(id: string, beatId: string | null) {
    if (id === worldId.value && !beatId) return;
    const from = drawing.value?.worldId ?? worldId.value;
    pushBack(snapshot());
    restoringHistory = true;
    worldId.value = id;
    refMenu.value = null;
    if (beatId) {
        selectedId.value = beatId;
        pendingFocus = {kind: "center", beatId};
    } else {
        const visibleIn = (beat: string) => {
            const b = idx.value.beatById.get(beat);
            return Boolean(b && isBeatVisibleIn(idx.value, b, id));
        };
        const sel = selectedId.value;
        if (!sel || !visibleIn(sel)) {
            const cut = cutBeatOf(from, id);
            const sharedOnScreen = !sel && visibleNodes.value.some((n) => n.beatIds.some(visibleIn));
            if (sel && cut) selectedId.value = cut;
            else if (!sharedOnScreen) {
                selectedId.value = null;
                const target = cut ?? buildWorldView(idx.value, id).placed[0]?.id ?? null;
                if (target) pendingFocus = {kind: "center", beatId: target};
            }
        }
    }
    void nextTick(() => {
        restoringHistory = false;
    });
    if (focusOnCanvas()) moveFocusSoon(beatId ?? selectedId.value);
}
/**
 * 从 `from` 换到 `to` 时选哪一拍当切口（与回溯引用节点点了去的是同一拍，r24c 第 3 节）：换到祖先线时是分叉的那一拍（祖先线上
 * 从这里回溯出去，“回溯自”点了去这一拍）；换到子孙线或旁支时是分开以后的第一拍（“回溯到”点了去这一拍）；两条线的拍一样时
 * 取两条线都有的最后一拍。
 */
function cutBeatOf(from: string, to: string): string | null {
    const I = idx.value;
    const visibleIn = (id: string, w: string) => {
        const b = I.beatById.get(id);
        return Boolean(b && isBeatVisibleIn(I, b, w));
    };
    if (isWorldAncestor(I, from, to)) {
        let child = from;
        for (let guard = 0; guard < 16; guard += 1) {
            const parent = I.worldById.get(child)?.parentId ?? null;
            if (!parent || parent === to) break;
            child = parent;
        }
        const fork = I.worldById.get(child)?.forkBeatId ?? null;
        if (fork && visibleIn(fork, to)) return fork;
    }
    const placed = buildWorldView(I, to).placed;
    const first = placed.find((b) => !isBeatVisibleIn(I, b, from));
    if (first) return first.id;
    let last: string | null = null;
    for (const b of placed) if (isBeatVisibleIn(I, b, from)) last = b.id;
    return last;
}
/** 键盘焦点在画布上：某一拍（行或拍卡）或画布本身（全书轨、缩放、选中栏虽然在画布里，不算）。 */
function focusOnCanvas(): boolean {
    const a = document.activeElement;
    return a === canvasRef.value || Boolean(a && canvasRef.value?.contains(a) && beatIdOfEl(a));
}

/** 子世界线里切口之后的第一拍（回溯到那条线时选中它）；没有就选分叉那一拍。 */
function firstBeatOfWorld(id: string): string | null {
    return buildWorldView(idx.value, id).placed.find((b) => b.worldId === id)?.id ?? null;
}

/** 点了一行或一张拍卡：按住 Shift 时是“到这一拍的因果链”，否则选中它。 */
function onBeatClick(id: string, ev: MouseEvent | KeyboardEvent) {
    // 挑一拍（L、加进一场）时点一拍是挑中它：接上，不换选中
    if (pick.value && "button" in ev) {
        choosePick(id);
        return;
    }
    if ((ev.shiftKey || chainPicking.value) && selectedId.value && id !== selectedId.value && "button" in ev) {
        chainPicking.value = false;
        chainFrom.value = selectedId.value;
        chainTo.value = id;
        openSide("beat");
        // 焦点跟着指针到了那一拍上：交还给选中的那一拍（焦点就是选中）
        moveFocusSoon(selectedId.value);
        return;
    }
    selectBeat(id);
}
/** 拍卡上按空格是选中（回车第八段起是建一拍，冒泡给画布的 `onCanvasKeydown`）。 */
function onCardKeydown(ev: KeyboardEvent, beatId: string) {
    if (ev.key !== " ") return;
    ev.preventDefault();
    selectBeat(beatId);
}

// ---- 合成一场 ----

const mergeDraft = shallowRef<{readonly frameId: string; readonly beatIds: readonly string[]; readonly anchor: HTMLElement} | null>(null);
const mergeTitle = ref("");
const mergeError = ref<string | null>(null);
function openMerge(frame: BeatFrameBox, ev: MouseEvent | null, anchorEl?: HTMLElement) {
    const anchor = anchorEl ?? (ev?.currentTarget as HTMLElement | undefined);
    if (!anchor) return;
    mergeDraft.value = {frameId: frame.frame.id, beatIds: frame.frame.beatIds, anchor};
    mergeTitle.value = "";
    mergeError.value = null;
}
async function confirmMerge() {
    const d = mergeDraft.value;
    if (!d || props.readonly) return;
    const before = snapshot();
    const title = mergeTitle.value.trim();
    const outcome = await store.runWorldWrite({
        label: bt("mergeIntoAScene2"),
        origin: "causal-net",
        line: worldId.value,
        detail: {
            label: bt("mergeIntoAScene2"),
            touched: [...d.beatIds],
            worldId: worldId.value,
            before,
            afterSelected: selectedId.value,
            view: {kind: "anchor", beatId: d.beatIds[0]!},
        } satisfies EditStep,
        compose: (ctx) => composeJoinScene(ctx, {beatIds: d.beatIds, ...(title ? {title} : {})}),
        prunePlacement: () => ({removeBeatIds: [...d.beatIds]}),
    });
    if (!outcome.ok) {
        mergeError.value = outcome.reason;
        return;
    }
    pendingFocus = {kind: "anchor", beatId: d.beatIds[0]!, focus: true};
    mergeDraft.value = null;
    markRecent(d.beatIds);
}
/** “这一拍”页签里的“合成一场…”：选中的拍在一段提示里时，把那一段放进视野、在它的入口上打开确认。 */
const selectedFrame = computed(() => (selectedId.value && drawing.value ? (drawing.value.layout.frames.find((f) => f.frame.beatIds.includes(selectedId.value!)) ?? null) : null));
function mergeSelected() {
    const f = selectedFrame.value;
    if (!f) return;
    land({kind: "beat", beatId: f.frame.beatIds[0]!, mode: "reveal"});
    let tries = 0;
    const step = () => {
        const el = worldRef.value?.querySelector<HTMLElement>(`[data-frame-id="${CSS.escape(f.frame.id)}"] [data-suggest-entry]`);
        if (el) openMerge(f, null, el);
        else if ((tries += 1) < 90) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
}

// ---------------------------------------------------------------------------
// 顶栏：世界线
// ---------------------------------------------------------------------------

const worldMenuItems = computed<DropdownMenuItemData[]>(() => {
    const depthOf = (id: string): number => {
        let d = 0;
        let cur = idx.value.worldById.get(id)?.parentId ?? null;
        while (cur && d < 8) {
            d += 1;
            cur = idx.value.worldById.get(cur)?.parentId ?? null;
        }
        return d;
    };
    return beatState.value.worlds.map((w) => ({id: w.id, type: "radio", group: "world", label: `${"　".repeat(depthOf(w.id))}${w.name}`, description: `${"　".repeat(depthOf(w.id))}${worldMenuMeta(w)}`, checked: w.id === worldId.value}));
});
watch(
    () => props.line,
    (line) => {
        pendingExternalLine = line !== null && line !== worldId.value ? line : null;
        applyPendingExternalLine();
    },
);
watch(() => beatState.value.worlds, applyPendingExternalLine);
const activeWorld = computed(() => idx.value.worldById.get(worldId.value) ?? null);
const worldMenuOpen = ref(false);

// ---------------------------------------------------------------------------
// 侧栏：结果、大纲、检查、这一拍
// ---------------------------------------------------------------------------

function openSide(tab: SideTab) {
    const wasOpen = sideOpen.value;
    const sideEl = rootRef.value?.querySelector<HTMLElement>("[data-bn-side]");
    const hadFocus = Boolean(sideEl?.contains(document.activeElement));
    sideTab.value = tab;
    sideOpen.value = true;
    if (!wasOpen) keepSelectedInArea();
    // 焦点在侧栏原来那个页签里（列表、按钮）：那一块藏起来了，焦点交给新页签的列表（没有列表就交给页签），F8、方向键接着能用
    if (hadFocus) {
        void nextTick(() => {
            const active = document.activeElement as HTMLElement | null;
            if (active && sideEl?.contains(active) && active.offsetParent !== null) return;
            const list = tab === "beat" ? null : sideRef.value?.listOf(tab);
            if (list) list.focus();
            else sideEl?.querySelector<HTMLElement>("[role='tab'][aria-selected='true']")?.focus();
        });
    }
}
function closeSide() {
    sideOpen.value = false;
    // 焦点在侧栏里：交还给画布（当前拍）
    if (rootRef.value?.querySelector("[data-bn-side]")?.contains(document.activeElement)) focusRegion("canvas");
}
function toggleSide() {
    if (sideOpen.value) closeSide();
    else openSide(sideTab.value);
}
/**
 * 侧栏打开、收起时画布可用区跟着变：选中的拍还在新的可用区里就不动（视野不跳），被盖住了才按落点规则挪。
 */
function keepSelectedInArea() {
    void nextTick(() => {
        const id = selectedId.value;
        if (id) land({kind: "beat", beatId: id, mode: "reveal"});
    });
}
watch([sideOpen, drawerH, narrow], () => {
    if (drawing.value) keepSelectedInArea();
});
// 选中栏是贴边的一条：点选一行时它升起来，可用区少了一条，那一行被它盖住时挪出来（没盖住不动）
watch(
    () => Boolean(selectedBeat.value),
    (has) => {
        if (has && drawing.value) keepSelectedInArea();
    },
);

// ---- 查找框 ----

function setQuery(q: FindQuery) {
    const wasEmpty = isQueryEmpty(findQuery.value);
    findQuery.value = q;
    resultCursor.value = null;
    // 第一次有了条件：侧栏打开到结果（已经开着就换到结果）。放到下一帧：这一个键只更新查找框与图上的命中，侧栏滑出、挂上结果
    // 的那一批活另成一个任务，打字不卡（霜钟录上两样合在一个任务里七十来毫秒）
    if (wasEmpty && !isQueryEmpty(q)) requestAnimationFrame(() => openSide("results"));
}

function leaveFind() {
    focusRegion("canvas");
}

// ---- 结果 ----

const resultCursor = ref<string | null>(null);
const resultGroups = computed<HitGroup[]>(() => groupHits(idx.value, findIndex.value, findMatch.value.ids));
/** 作者手动收起、展开过的组。 */
const groupOpen = ref(new Map<string, boolean>());
watch(findQuery, () => {
    groupOpen.value = new Map();
});

/** 静止的视野里看得见的拍（大纲高亮、结果的组展开哪几个、选中栏的“屏外”用）。平移时不逐帧算。 */
const quietVisibleBeats = computed(() => {
    const s = drawing.value;
    const out = new Set<string>();
    if (!s) return out;
    const v = quietVp.value;
    const area = availableArea(s.layout.dir);
    for (const n of s.layout.nodes.values()) {
        if (!rectOverlapsArea(n, v, area)) continue;
        for (const id of n.beatIds) out.add(id);
    }
    return out;
});
function rectOverlapsArea(r: Rect, v: Viewport, area: ScreenArea): boolean {
    const x0 = r.x * v.z + v.x;
    const y0 = r.y * v.z + v.y;
    return x0 + r.w * v.z > area.x0 && x0 < area.x1 && y0 + r.h * v.z > area.y0 && y0 < area.y1;
}

/** 结果很多时组缺省收起，只展开视野附近的组与当前那条所在的组；作者点过的照作者的。 */
function isGroupOpen(g: HitGroup): boolean {
    const set = groupOpen.value.get(g.key);
    if (set !== undefined) return set;
    if (findMatch.value.ids.length <= RESULT_FOLD || resultGroups.value.length <= 8) return true;
    if (resultCursor.value && g.ids.includes(resultCursor.value)) return true;
    return g.ids.some((id) => quietVisibleBeats.value.has(id));
}

/** 走的次序：列表里看到的次序（组按第一条命中排，组里按先后）。 */
const walkOrder = computed(() => resultGroups.value.flatMap((g) => g.ids));

function textParts(text: string, words: readonly string[]): TextPart[] {
    if (words.length === 0) return [{t: text, hl: false}];
    const lower = text.toLowerCase();
    const marks = new Array<boolean>(text.length).fill(false);
    for (const w of words) {
        let at = lower.indexOf(w);
        while (at >= 0) {
            for (let i = at; i < at + w.length; i += 1) marks[i] = true;
            at = lower.indexOf(w, at + w.length);
        }
    }
    const out: TextPart[] = [];
    for (let i = 0; i < text.length; ) {
        let j = i;
        while (j < text.length && marks[j] === marks[i]) j += 1;
        out.push({t: text.slice(i, j), hl: marks[i]!});
        i = j;
    }
    return out;
}

/** 一拍右边的例外：未写、设想、未讲、讲 N 次（已写、讲过一次不写）。 */
function exceptionOf(b: Beat): string {
    const look = beatLook(idx.value, b);
    const told = tellingNote(idx.value, b.id);
    return [look === "written" ? "" : BEAT_LOOK_LABEL[look], told].filter(Boolean).join(" · ");
}

const resultsData = computed<ResultsData>(() => {
    const q = findQuery.value;
    const has = !isQueryEmpty(q);
    const match = findMatch.value;
    const index = findIndex.value;
    const quick = has
        ? []
        : findSuggestions(idx.value, index, EMPTY_QUERY, null).flatMap((g) => g.items.map((s) => ({key: s.key, group: g.kind === "status" ? bt("status") : bt("problem"), label: s.label, count: s.count})));
    if (!has) return {hasQuery: false, total: 0, summary: "", position: null, mode: findMode.value, rows: [], activeKey: null, emptyText: null, others: [], quick};
    const persons = new Set(q.chips.filter((c) => c.kind === "person").map((c) => c.id));
    const rows: ResultRow[] = [];
    for (const g of resultGroups.value) {
        const open = isGroupOpen(g);
        rows.push({key: `g:${g.key}`, kind: "group", h: 28, expanded: open, title: g.title, meta: [g.place, g.time].filter(Boolean).join(" · "), count: g.ids.length});
        if (!open) continue;
        for (const id of g.ids) {
            const b = index.view.byId.get(id)!;
            const who = persons.size > 0 ? b.participants.filter((p) => persons.has(p)) : match.words.length > 0 ? b.participants.filter((p) => match.words.some((w) => p.toLowerCase().includes(w))) : [];
            const sub = who.length > 0 ? bt("participants2", {who: who.join(bt("text3"))}) : undefined;
            const meta = [match.maybe.has(id) ? bt("maybe") : "", exceptionOf(b)].filter(Boolean).join(" · ");
            rows.push({key: `b:${id}`, kind: "item", h: sub ? 44 : 30, title: b.text, parts: textParts(b.text, match.words), meta, ...(sub ? {sub} : {})});
        }
    }
    const i = resultCursor.value ? walkOrder.value.indexOf(resultCursor.value) : -1;
    let emptyText: string | null = null;
    let others: ResultsData["others"] = [];
    if (match.ids.length === 0) {
        const what = [...q.chips.map((c) => chipText(idx.value, c).value), q.text.trim()].filter(Boolean).join(" ");
        emptyText = bt("nothingFoundForYouCanSearch", {what});
        others = otherWorldHits.value;
    }
    const kept = [...keepShown.value].filter((id) => view.value.byId.has(id) && !match.set.has(id)).length;
    return {
        hasQuery: true,
        ...(kept > 0 && findMode.value !== "mark" ? {note: bt("newBeatsDontMatchTheConditions", {kept})} : {}),
        total: match.ids.length,
        summary: hitSummary(idx.value, index, match.ids, match.maybe),
        position: match.ids.length > 0 ? `${i >= 0 ? i + 1 : "–"} / ${match.ids.length}` : null,
        mode: findMode.value,
        rows,
        activeKey: activeResultKey.value ?? (resultCursor.value ? `b:${resultCursor.value}` : null),
        emptyText,
        others,
        quick,
    };
});
/** 列表里键盘停着的组头（组头不跳，只收起展开）。 */
const activeResultKey = ref<string | null>(null);

/**
 * 没结果时别的世界线有没有：同一组条件在别的世界线的索引上再跑一遍（只在没结果时算）。别的世界线的索引按模型的版本建一次、
 * 存在这里，打字时不重建。
 */
let otherIndexFor: BeatIndex | null = null;
const otherIndexes = new Map<string, FindIndex>();
function indexOfWorld(id: string): FindIndex {
    if (otherIndexFor !== idx.value) {
        otherIndexFor = idx.value;
        otherIndexes.clear();
    }
    let index = otherIndexes.get(id);
    if (!index) {
        const v = buildWorldView(idx.value, id);
        const t = solveBeatTimes(idx.value, v);
        index = buildFindIndex(idx.value, v, t, computeBeatChecks(idx.value, v, t));
        otherIndexes.set(id, index);
    }
    return index;
}
const otherWorldHits = computed(() => {
    const out: {worldId: string; name: string; count: number}[] = [];
    for (const w of beatState.value.worlds) {
        if (w.id === worldId.value) continue;
        const n = matchFind(indexOfWorld(w.id), findQuery.value).ids.length;
        if (n > 0) out.push({worldId: w.id, name: w.name, count: n});
    }
    return out;
});

function goResult(id: string) {
    resultCursor.value = id;
    activeResultKey.value = null;
    const g = resultGroups.value.find((x) => x.ids.includes(id));
    if (g && !isGroupOpen(g)) groupOpen.value = new Map(groupOpen.value).set(g.key, true);
    if (!sideOpen.value) openSide("results");
    navigateTo(id);
}

function stepResults(d: 1 | -1) {
    const ids = walkOrder.value;
    if (ids.length === 0) return;
    const cur = resultCursor.value ?? selectedId.value;
    const i = cur ? ids.indexOf(cur) : -1;
    const next = i < 0 ? (d > 0 ? 0 : ids.length - 1) : (i + d + ids.length) % ids.length;
    if (sideTab.value !== "results") openSide("results");
    goResult(ids[next]!);
}

// 选中一拍时，它在结果里就把当前那条对上（点画布上的卡也算）
watch(selectedId, (id) => {
    if (id && findMatch.value.set.has(id)) resultCursor.value = id;
});

// ---- 检查 ----

const problemSections = computed(() => buildProblemSections(view.value, checks.value));
const problemItems = computed(() => new Map(problemSections.value.flatMap((s) => s.items).map((i) => [i.key, i])));
/** 节缺省展开，“没有起因”缺省收起（供参考、不算问题）。 */
const checkOpen = ref(new Map<string, boolean>());
const isCheckOpen = (p: FindProblem) => checkOpen.value.get(p) ?? p !== "rootless";
const checkCursor = ref<string | null>(null);
const activeCheckKey = ref<string | null>(null);
const visitedChecks = ref(new Set<string>());
const checkOrder = computed(() => problemSections.value.flatMap((s) => s.items.map((i) => i.key)));

function beatTextOf(id: string) {
    return idx.value.beatById.get(id)?.text ?? id;
}
function sceneNameOf(id: string): string {
    const b = idx.value.beatById.get(id);
    if (!b) return "";
    if (b.at === null) return bt("noOrder");
    const scene = b.sceneId ? idx.value.sceneById.get(b.sceneId) : undefined;
    return scene ? [scene.title, scene.place].filter(Boolean).join(" · ") : bt("notInAScene");
}

const checksData = computed<ChecksData>(() => {
    const rows: CheckRow[] = [];
    for (const sec of problemSections.value) {
        if (sec.items.length === 0) continue;
        const open = isCheckOpen(sec.problem);
        rows.push({key: sec.problem, kind: "group", h: 30, expanded: open, title: PROBLEM_LABEL[sec.problem], meta: PROBLEM_HINT[sec.problem], count: sec.items.length, counted: PROBLEM_COUNTED[sec.problem]});
        if (!open) continue;
        for (const item of sec.items) {
            const visited = visitedChecks.value.has(item.key) && item.key !== checkCursor.value;
            if (item.conflict) {
                const lines = item.conflict.beatIds.map((id) => ({text: beatTextOf(id), time: findIndex.value.times.byBeat.get(id)?.label ?? bt("noTimeWritten")}));
                // 走到的那一处下面是修正（第九段）：按时间挪先后、改其中一拍的时间；几个按钮放不下一排时换行，行高按两排算
                const actions = item.key === checkCursor.value ? timeFixActions(item.conflict) : [];
                rows.push({key: item.key, kind: "item", h: 18 * lines.length + 26 + (actions.length > 0 ? 64 : 0), title: lines.map((l) => l.text).join(bt("text3")), meta: bt("basedOn", {value: item.conflict.quotes.join(" · ")}), lines, visited, ...(actions.length > 0 ? {actions} : {})});
            } else {
                const actions = item.key === checkCursor.value ? FIX_ACTIONS[item.problem] : [];
                rows.push({key: item.key, kind: "item", h: actions.length > 0 ? 76 : 44, title: beatTextOf(item.beatId), meta: sceneNameOf(item.beatId), visited, ...(actions.length > 0 ? {actions} : {})});
            }
        }
    }
    const i = checkCursor.value ? checkOrder.value.indexOf(checkCursor.value) : -1;
    // 走到第几处按全部五节数（F8 走全部五节）；页签头上同时写“要处理几处、供参考几处”，两个数加起来就是走的总数，不看混
    const listed = checkOrder.value.length - problemSections.value.filter((x) => PROBLEM_COUNTED[x.problem]).reduce((n, x) => n + x.items.length, 0);
    return {rows, activeKey: activeCheckKey.value ?? checkCursor.value, position: checkOrder.value.length > 0 ? `${i >= 0 ? i + 1 : "–"} / ${checkOrder.value.length}` : null, total: checkTotal.value, listed};
});

function goCheck(key: string) {
    const item = problemItems.value.get(key);
    if (!item) return;
    checkCursor.value = key;
    activeCheckKey.value = null;
    visitedChecks.value = new Set(visitedChecks.value).add(key);
    if (!isCheckOpen(item.problem)) checkOpen.value = new Map(checkOpen.value).set(item.problem, true);
    if (!sideOpen.value || sideTab.value !== "checks") openSide("checks");
    conflictFocus.value = item.conflict ?? null;
    navigateTo(item.beatId);
}

function stepChecks(d: 1 | -1) {
    const keys = checkOrder.value;
    if (keys.length === 0) return;
    const i = checkCursor.value ? keys.indexOf(checkCursor.value) : -1;
    goCheck(keys[i < 0 ? (d > 0 ? 0 : keys.length - 1) : (i + d + keys.length) % keys.length]!);
}

/**
 * 图上的问题记号（与选中栏的问题按钮）：点开是修正动作的小窗（第八段，r24-ux 第 5 节第 4 条），小窗里另有“在检查里看”。`anchor`
 * 不给时找那一行上的记号。
 */
/**
 * 点问题记号：修正动作的弹层挂在图上那一拍的整行（竖排块里）或整张拍卡上，落在它下面、右边对齐，不盖住这一拍的字（挂在记号上时
 * 弹层压着拍卡的下半截，r24i 走查看到）。选中条上的记号按钮自己给 `anchor`。
 */
function onProblemMark(beatId: string, anchor?: HTMLElement | null) {
    const el = anchor ?? beatEl(beatId);
    if (!el) {
        openCheckOf(beatId);
        return;
    }
    settleEditors();
    if (selectedId.value !== beatId) selectBeat(beatId);
    fixPop.value = {beatId, anchor: el};
}

/** 一拍上算进检查的问题（图上记号的悬停字）。 */
function problemTextOf(id: string): string {
    const list = (findIndex.value.problemsOf.get(id) ?? []).filter((p) => PROBLEM_COUNTED[p]);
    return list.map((p) => bt("text2", {code: PROBLEM_LABEL[p], detail: PROBLEM_HINT[p]})).join("\n");
}

// ---- 大纲 ----

const outlineCursor = ref<string | null>(null);
/** 大纲只在它的页签看得到时才算（跟着画布滚，看不到时不必）。 */
const outlineVisible = computed(() => sideOpen.value && sideTab.value === "outline");
const outlineGroups = computed(() => {
    const s = drawing.value;
    if (!s || !outlineVisible.value) return [];
    return buildOutline(idx.value, s.view, s.layout.spec.columns, s.layout.spec.nodeOfBeat, rulerData.value, findIndex.value.problemsOf);
});
const outlineData = computed<OutlineData>(() => {
    const vis = quietVisibleBeats.value;
    const rows: OutlineRow[] = [];
    for (const g of outlineGroups.value) {
        rows.push({key: `og:${g.key}`, kind: "group", h: 32, option: false, title: g.title, meta: g.meta});
        for (const it of g.items) {
            const meta = it.kind === "scene" ? [it.place, bt("beats", {count: it.beats}), it.unwritten > 0 ? bt("unwritten2", {unwritten: it.unwritten}) : ""].filter(Boolean).join(" · ") : exceptionOf(idx.value.beatById.get(it.beatId)!) || bt("notInAScene");
            rows.push({key: `o:${it.key}`, kind: "item", h: 44, title: it.title, meta, scene: it.kind === "scene", problems: it.problems, visible: vis.has(it.beatId)});
        }
    }
    return {rows, activeKey: outlineCursor.value};
});
const outlineBeatOf = computed(() => new Map<string, string>(outlineGroups.value.flatMap((g) => g.items.map((i): [string, string] => [`o:${i.key}`, i.beatId]))));
let outlineTouchedAt = 0;
function goOutline(key: string) {
    const beatId = outlineBeatOf.value.get(key);
    if (!beatId) return;
    outlineCursor.value = key;
    outlineTouchedAt = performance.now();
    navigateTo(beatId);
}
// 平移画布时大纲跟着滚：把视野里第一项滚到列表中间（作者刚在大纲里点过的两秒内不动）
watch(quietVisibleBeats, () => {
    if (!outlineVisible.value || performance.now() - outlineTouchedAt < 2000) return;
    const first = outlineData.value.rows.find((r) => r.kind === "item" && r.visible);
    if (first) sideRef.value?.listOf("outline")?.scrollToKey(first.key, "center");
});

// ---- 这一拍 ----

const beatPanel = computed<BeatPanel | null>(() => {
    const s = drawing.value;
    const id = selectedId.value;
    const b = id ? s?.view.byId.get(id) : undefined;
    if (!s || !id || !b) return null;
    const t = s.times.byBeat.get(id);
    const scene = b.sceneId ? idx.value.sceneById.get(b.sceneId) : undefined;
    const link = (other: string, why: string | undefined): BeatLink => ({beatId: other, text: beatTextOf(other), why: why ?? ""});
    const causes = [...(s.view.inEdges.get(id) ?? []).map((e) => link(e.sourceId, e.note)), ...(s.view.crossRefs.get(id) ?? []).map((r): BeatLink => ({beatId: r.beatId, text: r.text, why: r.note ?? "", world: r.worldName}))];
    const effects = (s.view.outEdges.get(id) ?? []).map((e) => link(e.targetId, e.note));
    const forks = (s.view.forks.get(id) ?? []).map((w) => ({worldId: w.id, name: w.name, beatId: firstBeatOfWorld(w.id) ?? id}));
    const tree: BeatTreeNode[] = [];
    if (layerMode.value !== "direct") {
        // 缩进树：广度优先记每拍第一次是从哪一拍走到的，再按这个父子关系深度优先排开
        const up = layerMode.value === "up";
        const parent = new Map<string, {from: string; why: string}>();
        const depth = new Map<string, number>([[id, 0]]);
        let frontier = [id];
        for (let d = 0; d < layerDepth.value && frontier.length > 0; d += 1) {
            const next: string[] = [];
            for (const cur of frontier) {
                for (const e of (up ? s.view.inEdges.get(cur) : s.view.outEdges.get(cur)) ?? []) {
                    const other = up ? e.sourceId : e.targetId;
                    if (depth.has(other)) continue;
                    depth.set(other, d + 1);
                    parent.set(other, {from: cur, why: e.note ?? ""});
                    next.push(other);
                }
            }
            frontier = next;
        }
        const children = new Map<string, string[]>();
        for (const [child, p] of parent) (children.get(p.from) ?? children.set(p.from, []).get(p.from)!).push(child);
        const walk = (cur: string) => {
            for (const c of children.get(cur) ?? []) {
                const d = depth.get(c)!;
                tree.push({beatId: c, text: beatTextOf(c), why: parent.get(c)!.why, depth: d, mark: `${up ? "↑" : "↓"}${d}`});
                walk(c);
            }
        };
        walk(id);
    }
    let chainView: BeatPanel["chain"] = null;
    if (chainFrom.value && chainTo.value && s.view.byId.has(chainTo.value)) {
        const c = chain.value;
        chainView = {
            from: beatTextOf(chainFrom.value),
            target: beatTextOf(chainTo.value),
            steps: c ? c.beatIds.map((bid, i) => ({beatId: bid, text: beatTextOf(bid), why: i > 0 ? (c.edges[i - 1]!.note ?? "") : ""})) : null,
        };
    }
    const problems = (findIndex.value.problemsOf.get(id) ?? []).map((p) => {
        const item = [...problemItems.value.values()].find((i) => i.problem === p && (i.beatId === id || i.conflict?.beatIds.includes(id)));
        return {key: item?.key ?? `${p}:${id}`, label: PROBLEM_LABEL[p], hint: PROBLEM_HINT[p]};
    });
    const actorMarksHere = props.actor?.marks.get(id) ?? [];
    return {
        beatId: id,
        text: b.text,
        actor: props.actor && actorMarksHere.length > 0 ? {name: props.actor.name, secrets: actorMarksHere.map((mark) => ({point: mark.point, degree: mark.degree, belief: mark.belief, ...props.actor!.describe(mark)}))} : null,
        opening: Boolean(b.opening),
        sceneTitle: scene?.title ?? null,
        scene: scene ? [scene.title, scene.place].filter(Boolean).join(" · ") : b.at === null ? bt("noOrder") : bt("notInAScene"),
        time: t?.label ?? "",
        timeConflict: t?.state === "conflict",
        look: BEAT_LOOK_LABEL[beatLook(idx.value, b)],
        told: tellingNote(idx.value, id) || bt("toldOnce2"),
        tags: cardTags(b).map((x) => ({name: x.name, hue: x.hue})),
        people: b.participants,
        description: b.description ?? "",
        problems,
        causes,
        effects,
        forks,
        layerMode: layerMode.value,
        layerDepth: layerDepth.value,
        tree,
        chain: chainView,
        canMerge: Boolean(selectedFrame.value),
    };
});

function onSideActivate(list: SideList, key: string) {
    if (list === "results") {
        if (key.startsWith("b:")) goResult(key.slice(2));
        else activeResultKey.value = key;
    } else if (list === "checks") {
        if (problemItems.value.has(key)) goCheck(key);
        else activeCheckKey.value = key;
    } else goOutline(key);
}
function onSideToggle(list: SideList, key: string, open: boolean) {
    if (list === "results") groupOpen.value = new Map(groupOpen.value).set(key.slice(2), open);
    else if (list === "checks") checkOpen.value = new Map(checkOpen.value).set(key, open);
}
function onSideStep(list: SideList, d: 1 | -1) {
    if (list === "results") stepResults(d);
    else if (list === "checks") stepChecks(d);
}
function onQuick(key: string) {
    const s = findSuggestions(idx.value, findIndex.value, EMPTY_QUERY, null)
        .flatMap((g) => g.items)
        .find((x) => x.key === key);
    if (s) setQuery(addChip(findQuery.value, s.chip));
}
function onSideLayer(mode: LayerMode, depth: number) {
    layerMode.value = mode;
    layerDepth.value = depth;
}

// ---------------------------------------------------------------------------
// 画布：只画看得见的
// ---------------------------------------------------------------------------

const viewRect = computed(() => {
    const v = vp.value;
    const m = CULL_MARGIN;
    return {x0: (-v.x - m) / v.z, x1: (canvasW.value - v.x + m) / v.z, y0: (-v.y - m) / v.z, y1: (canvasH.value - v.y + m) / v.z};
});
const intersects = (r: {x0: number; x1: number; y0: number; y1: number}, b: Rect) => b.x <= r.x1 && b.x + b.w >= r.x0 && b.y <= r.y1 && b.y + b.h >= r.y0;

/** 视野里的节点；选中那一拍的节点总挂着（它是画布在 Tab 顺序里的那一站，平移出视野以后键盘焦点也不丢）。 */
const visibleNodes = computed<BeatNodeBox[]>(() => {
    const s = drawing.value;
    if (!s) return [];
    const L = s.layout;
    const r = viewRect.value;
    const H = L.dir === "horizontal";
    const f0 = H ? r.x0 : r.y0;
    const f1 = H ? r.x1 : r.y1;
    // 列按先后轴排好了：二分找第一列落进视野的
    let lo = 0;
    let hi = L.bands.length;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (L.bands[mid]!.end < f0) lo = mid + 1;
        else hi = mid;
    }
    const out: BeatNodeBox[] = [];
    const seen = new Set<string>();
    for (let c = lo; c < L.bands.length && L.bands[c]!.start <= f1; c += 1) {
        for (const id of L.spec.columns.columns[c]!.beatIds) {
            const nodeId = L.spec.nodeOfBeat.get(id) ?? id;
            if (seen.has(nodeId)) continue;
            seen.add(nodeId);
            const box = L.nodes.get(nodeId);
            if (box && intersects(r, box)) out.push(box);
        }
    }
    for (const u of L.spec.unplaced) {
        const box = L.nodes.get(u.id);
        if (box && intersects(r, box)) out.push(box);
    }
    const sel = selectedId.value ? boxOfBeat(L, selectedId.value) : undefined;
    if (sel && !out.includes(sel)) {
        // 插在它按列的位置上，不放在最后：等视野挪过去它照常进了列的那一段时，次序不变，Vue 不挪这个元素（挪了焦点就丢了）
        const order = nodeOrder.value;
        const at = out.findIndex((n) => (order.get(n.id) ?? Infinity) > (order.get(sel.id) ?? Infinity));
        out.splice(at < 0 ? out.length : at, 0, sel);
    }
    return out;
});
/** 节点按列的次序（与上面逐列找出来的次序一致；没先后的拍在最后）。 */
const nodeOrder = computed(() => {
    const out = new Map<string, number>();
    const L = drawing.value?.layout;
    if (!L) return out;
    for (const c of L.spec.columns.columns) for (const id of c.beatIds) {
        const nodeId = L.spec.nodeOfBeat.get(id) ?? id;
        if (!out.has(nodeId)) out.set(nodeId, out.size);
    }
    for (const u of L.spec.unplaced) if (!out.has(u.id)) out.set(u.id, out.size);
    return out;
});

const visibleRefs = computed<BeatRefBox[]>(() => (drawing.value ? drawing.value.layout.refs.filter((r) => intersects(viewRect.value, r)) : []));
const visibleEdges = computed<BeatEdgePath[]>(() => (drawing.value ? drawing.value.layout.edges.filter((e) => intersects(viewRect.value, e.bbox)) : []));
const visibleConnectors = computed<BeatEdgePath[]>(() => (drawing.value ? drawing.value.layout.connectors.filter((e) => intersects(viewRect.value, e.bbox)) : []));
const visibleFrames = computed<BeatFrameBox[]>(() => (drawing.value ? drawing.value.layout.frames.filter((f) => intersects(viewRect.value, f)) : []));

const edgeTouches = (e: BeatEdgePath, beatId: string) => e.members.some((m) => m.sourceBeatId === beatId || m.targetBeatId === beatId);
const edgeLit = (e: BeatEdgePath) => Boolean(selectionLit.value && e.members.some((m) => selectionLit.value!.edges.has(m.id)));

/** 远距前因平时只画两头的引用节点：选中任一端、或在点亮的上下游与因果链里时整条画出。 */
const shownLongEdges = computed<BeatEdgePath[]>(() => {
    const s = drawing.value;
    const lit = selectionLit.value;
    if (!s || !lit) return [];
    const sel = selectedId.value!;
    return s.layout.longEdges.filter((e) => (edgeTouches(e, sel) || ((lit.dimOthers || lit.warn) && edgeLit(e))) && intersects(viewRect.value, e.bbox));
});

/** 待定决策的框：几个选项（各是一场时是同一列里上下叠着的几个块，否则是拍卡）框在一起，写“几选一”。 */
const decisionFrames = computed(() => {
    const s = drawing.value;
    if (!s) return [];
    const out: {id: string; x: number; y: number; w: number; h: number; label: string}[] = [];
    for (const d of beatState.value.decisions) {
        if (d.resolvedOptionId) continue;
        const rects = new Map<string, Rect>();
        for (const o of d.options) {
            for (const id of o.beatIds) {
                const b = boxOfBeat(s.layout, id);
                if (b && !b.unplaced) rects.set(b.id, b);
            }
        }
        if (rects.size === 0) continue;
        const list = [...rects.values()];
        // 上边多留一点：“几选一”的标签骑在框的上边，不压块的标题条
        const x0 = Math.min(...list.map((b) => b.x)) - 6;
        const y0 = Math.min(...list.map((b) => b.y)) - 10;
        const x1 = Math.max(...list.map((b) => b.x + b.w)) + 6;
        const y1 = Math.max(...list.map((b) => b.y + b.h)) + 6;
        const frame = {id: d.id, x: x0, y: y0, w: x1 - x0, h: y1 - y0, label: bt("oneOf", {n: d.options.length, question: d.question})};
        if (intersects(viewRect.value, frame)) out.push(frame);
    }
    return out;
});

// ---- 每一拍的显示状态：块里一行一行地算，块的外壳只在每一行都淡了时跟着淡 ----
function isBeatDimmed(id: string): boolean {
    if (selectionLit.value?.dimOthers && !selectionLit.value.beats.has(id)) return true;
    return findMode.value === "dim" && findMatch.value.ids.length > 0 && !findMatch.value.set.has(id) && !dimPaths.value?.passing.has(id);
}
function isBeatLit(id: string): boolean {
    if (id === selectedId.value) return false;
    return Boolean(selectionLit.value?.beats.has(id));
}
/** 块：每一行都淡了才算淡；有一行亮就算亮（给测量用的 data 属性）。 */
const isNodeDimmed = (n: {readonly beatIds: readonly string[]}) => n.beatIds.length > 0 && n.beatIds.every(isBeatDimmed);
const isNodeLit = (n: {readonly beatIds: readonly string[]}) => n.beatIds.some(isBeatLit);
/** 块里被上下游（或直接前因后果）点亮的行数，不算选中的那行。 */
const litCountOf = (n: BeatNodeBox) => n.beatIds.filter(isBeatLit).length;
const isWarnBeat = (id: string) => Boolean(selectionLit.value?.warn && selectionLit.value.beats.has(id));

function edgeClass(e: BeatEdgePath) {
    const lit = edgeLit(e);
    const m = findMatch.value;
    const paths = dimPaths.value;
    const findDim = findMode.value === "dim" && m.ids.length > 0 && !e.members.some((x) => paths?.litEdges.has(x.id) || (m.set.has(x.sourceBeatId) && m.set.has(x.targetBeatId)));
    const hover = hoveredBeat.value;
    return {
        "is-lit": lit && !selectionLit.value?.warn,
        "is-warn": lit && Boolean(selectionLit.value?.warn),
        "is-dim": (selectionLit.value?.dimOthers && !lit) || findDim,
        "is-via": e.via !== undefined,
        "is-hover": hover !== null && edgeTouches(e, hover),
        "is-hover-line": hoveredEdge.value === e.id || menuEdge.value === e.id,
    };
}
function edgeMarker(e: BeatEdgePath): string {
    if (edgeLit(e)) return `url(#${markerId(selectionLit.value?.warn ? "warn" : "lit")})`;
    return `url(#${markerId("arrow")})`;
}

/** 引用节点的短线跟着它所属的那一拍：选中时亮、淡化时淡、悬停时加深。 */
const refHostBeatOf = (e: BeatEdgePath) => drawing.value?.layout.refById.get(e.refId ?? "")?.ref.hostBeatId ?? "";
function connectorClass(e: BeatEdgePath) {
    const host = refHostBeatOf(e);
    return {"is-lit": host === selectedId.value, "is-dim": Boolean(host && isBeatDimmed(host)), "is-hover": host === hoveredBeat.value};
}

/**
 * 选中时直接前因与后果、因果链上的“为什么”（几条合成一条时写第一条有“为什么”的）。放在线上不压卡、不压别的线、不压别的标签的地方
 * （F12）：沿着这条线的直段试几个位置，离线的中点近的优先；都放不下时在线上画一个小记号（`dot`），悬停那条线看全文。
 */
interface WhyLabel {
    readonly id: string;
    readonly x: number;
    readonly y: number;
    readonly text: string;
    readonly dot: boolean;
}
const WHY = {h: 18, maxW: 168, dot: 14} as const;
const whyWidth = (text: string) => {
    let w = 14;
    for (const ch of text) w += ch.charCodeAt(0) < 0x2000 ? 6.6 : 11;
    return Math.min(WHY.maxW, Math.round(w));
};
const whyLabels = computed<WhyLabel[]>(() => {
    const s = drawing.value;
    const lit = selectionLit.value;
    if (!s || !lit || (lit.dimOthers && !chainTo.value)) return [];
    const lines = [...visibleEdges.value, ...shownLongEdges.value, ...visibleConnectors.value];
    const boxes: Rect[] = [...visibleNodes.value, ...visibleRefs.value];
    const placed: Rect[] = [];
    const hitsBox = (r: Rect, list: readonly Rect[]) => list.some((b) => r.x < b.x + b.w && b.x < r.x + r.w && r.y < b.y + b.h && b.y < r.y + r.h);
    const hitsLine = (r: Rect, self: BeatEdgePath) =>
        lines.some((e) => {
            if (e === self || e.bbox.x > r.x + r.w || e.bbox.x + e.bbox.w < r.x || e.bbox.y > r.y + r.h || e.bbox.y + e.bbox.h < r.y) return false;
            return e.segs.some((g) => {
                const x0 = Math.min(g.a.x, g.b.x);
                const x1 = Math.max(g.a.x, g.b.x);
                const y0 = Math.min(g.a.y, g.b.y);
                const y1 = Math.max(g.a.y, g.b.y);
                return x0 < r.x + r.w && x1 > r.x && y0 < r.y + r.h && y1 > r.y;
            });
        });
    // 字要整个落在可用区里（r24-exit：屏边那条线的字被视口截掉一截）。按静止的视野算：平移时字跟着线走，停下再挑位置
    const qv = quietVp.value;
    const area = availableArea(s.layout.dir);
    const inArea = (r: Rect) => {
        const sr = toScreen(r, qv);
        return sr.x >= area.x0 + 4 && sr.y >= area.y0 + 4 && sr.x + sr.w <= area.x1 - 4 && sr.y + sr.h <= area.y1 - 4;
    };
    // 一段直线落在可用区里的那一截（参数 t 的范围，按屏幕坐标裁）；整段在外面为 null
    const visiblePart = (a: {x: number; y: number}, b: {x: number; y: number}): [number, number] | null => {
        let t0 = 0;
        let t1 = 1;
        const ax = a.x * qv.z + qv.x;
        const ay = a.y * qv.z + qv.y;
        const dx = (b.x - a.x) * qv.z;
        const dy = (b.y - a.y) * qv.z;
        for (const [p, q] of [[-dx, ax - area.x0], [dx, area.x1 - ax], [-dy, ay - area.y0], [dy, area.y1 - ay]] as const) {
            if (Math.abs(p) < 1e-9) {
                if (q < 0) return null;
                continue;
            }
            const t = q / p;
            if (p < 0) t0 = Math.max(t0, t);
            else t1 = Math.min(t1, t);
            if (t0 > t1) return null;
        }
        return [t0, t1];
    };
    const out: WhyLabel[] = [];
    for (const e of [...visibleEdges.value, ...shownLongEdges.value]) {
        const note = e.members.map((m) => (lit.edges.has(m.id) ? s.view.edgeById.get(m.id)?.note : undefined)).find(Boolean);
        if (!note) continue;
        const w = whyWidth(note);
        // 候选：每一段直线落在可用区里的那一截上几处（横段上字沿着线放，竖段上字骑在线上）；按离整条线中点的远近排
        const cands: {x: number; y: number}[] = [];
        for (const g of e.segs) {
            if (g.k !== "L") continue;
            const part = visiblePart(g.a, g.b);
            if (!part) continue;
            const [t0, t1] = part;
            for (const f of [0.5, 0.3, 0.7, 0.15, 0.85]) {
                const t = t0 + (t1 - t0) * f;
                cands.push({x: g.a.x + (g.b.x - g.a.x) * t, y: g.a.y + (g.b.y - g.a.y) * t});
            }
        }
        cands.sort((a, b) => Math.hypot(a.x - e.mid.x, a.y - e.mid.y) - Math.hypot(b.x - e.mid.x, b.y - e.mid.y));
        let at: {x: number; y: number} | null = null;
        for (const c of cands) {
            const r = {x: c.x - w / 2 - 2, y: c.y - WHY.h / 2 - 1, w: w + 4, h: WHY.h + 2};
            if (!inArea(r) || hitsBox(r, boxes) || hitsBox(r, placed) || hitsLine(r, e)) continue;
            at = c;
            placed.push(r);
            out.push({id: e.id, x: c.x, y: c.y, text: note, dot: false});
            break;
        }
        if (at) continue;
        // 放不下整句：线上一个小记号（只躲卡与别的记号）
        for (const c of cands) {
            const r = {x: c.x - WHY.dot / 2, y: c.y - WHY.dot / 2, w: WHY.dot, h: WHY.dot};
            if (!inArea(r) || hitsBox(r, boxes) || hitsBox(r, placed)) continue;
            placed.push(r);
            out.push({id: e.id, x: c.x, y: c.y, text: note, dot: true});
            break;
        }
    }
    return out;
});

const viaLabels = computed(() => [...visibleEdges.value, ...shownLongEdges.value].filter((e) => e.via !== undefined));

/**
 * 拍画出来的标签（没隐藏的，颜色与名字），按拍缓存到模型变了为止：平移、缩放时模板每帧重算一遍，每次给拍卡一个新数组，拍卡就跟着每帧重画。
 */
let tagCacheFor: BeatIndex | null = null;
let tagCache = new Map<string, BeatCardTag[]>();
function cardTags(b: Beat): BeatCardTag[] {
    if (tagCacheFor !== idx.value) {
        tagCacheFor = idx.value;
        tagCache = new Map();
    }
    let tags = tagCache.get(b.id);
    if (!tags) {
        tags = shownTagsOf(idx.value, b.tags).map((t) => ({id: t.id, name: t.name, hue: t.hue}));
        tagCache.set(b.id, tags);
    }
    return tags;
}
const timeOf = (id: string) => drawing.value?.times.byBeat.get(id);
/** 在场的人物：前两个，多的写“等 N 人”。 */
function peopleText(b: Beat): string {
    const n = b.participants.length;
    if (n === 0) return "";
    return n <= 2 ? b.participants.join(bt("text3")) : bt("andOthers2", {value: b.participants.slice(0, 2).join(bt("text3")), n});
}
const drawnBeat = (id: string) => drawing.value!.view.byId.get(id)!;

// ---- 键盘焦点 ----

/** 最近一次输入是键盘（焦点环只在这时画）：在画布、侧栏里按下指针时清掉。 */
const kbdMode = ref(props.initialKeyboard);
/** 有 DOM 焦点的那一拍（块里的一行或拍卡）。 */
const focusedBeat = ref<string | null>(null);

/** 演员视角：这一拍上写的一条；没选人、与秘密无关的拍为 null，照常画。 */
function actorOf(id: string): BeatActorNote | null {
    const marks = props.actor?.marks.get(id);
    return marks === undefined || marks.length === 0 ? null : props.actor!.note(marks);
}

/** 一拍会变的显示状态（选中、点亮、淡化、命中、路过、警示、层数、停靠点、焦点环）：块按它判断要不要换一份行。 */
function flagsOf(id: string) {
    const f = {
        selected: id === selectedId.value,
        lit: isBeatLit(id),
        dimmed: isBeatDimmed(id),
        hit: findHit(id),
        maybe: findMaybe(id),
        passing: findPassing(id),
        warn: isWarnBeat(id),
        layerMark: layerMarkOf(id),
        touched: hoverEnds.value.has(id),
        tabStop: id === selectedId.value,
        // 先比焦点：只有焦点那一拍才读键盘模式，按键切换模式时别的块不重算
        kbd: focusedBeat.value === id && kbdMode.value,
        recent: recent.value.pulse.has(id),
        actor: actorOf(id),
    };
    const key = `${f.actor?.title ?? ""}/${+f.selected}${+f.lit}${+f.dimmed}${+f.hit}${+f.maybe}${+f.passing}${+f.warn}${+f.tabStop}${+f.kbd}${+f.touched}${+f.recent}${f.layerMark}`;
    return {f, key};
}

/** 每个块里一行一行不随选中、查找变的部分（一句话、样子、时间、讲述、问题……），跟着排版与模型算一次。 */
const staticRows = computed(() => {
    const s = drawing.value;
    const out = new Map<string, Omit<SceneBlockRow, "selected" | "lit" | "dimmed" | "hit" | "maybe" | "passing" | "warn" | "layerMark" | "touched" | "tabStop" | "kbd" | "recent" | "actor">[]>();
    if (!s) return out;
    for (const n of s.layout.nodes.values()) {
        if (!n.rows) continue;
        out.set(
            n.id,
            n.beatIds.map((id, i) => {
                const b = s.view.byId.get(id)!;
                const t = s.times.byBeat.get(id);
                const prevLabel = i > 0 ? (s.times.byBeat.get(n.beatIds[i - 1]!)?.label ?? null) : null;
                const people = peopleText(b);
                const prevPeople = i > 0 ? peopleText(s.view.byId.get(n.beatIds[i - 1]!)!) : "";
                const tags = cardTags(b);
                return {
                    beatId: id,
                    text: b.text,
                    ...(b.description ? {description: b.description} : {}),
                    look: beatLook(idx.value, b),
                    ...(tags[0] ? {tagHue: tags[0].hue, tagNames: tags.map((x) => x.name).join(bt("text3"))} : {}),
                    // 时间打架的拍总写时间（不因和上一行一样省掉）：记号要跟着它
                    timeLabel: t?.label && (t.label !== prevLabel || t.state === "conflict") ? t.label : null,
                    timeIsQuote: t?.quoteOnly ?? false,
                    timeConflict: t?.state === "conflict",
                    tellNote: tellingNote(idx.value, id),
                    // 人物和上一行一样时不写（同一场里常是同几个人）
                    people: people !== prevPeople ? people : "",
                    opening: b.opening ?? false,
                    standalone: b.standalone ?? false,
                    linkedNext: n.links?.[i] ?? false,
                    problems: problemTextOf(id),
                };
            }),
        );
    }
    return out;
});

/**
 * 每个块里一行一行要画的东西（`StoryBeatNetSceneCard` 的 rows），只算视野里的块。按块缓存：会变的显示状态没变时给回同一个数组，
 * 平移、缩放、打字时 Vue 不重画这个块。
 */
let rowCache = new Map<string, {key: string; rows: SceneBlockRow[]}>();
let rowCacheFor: object | null = null;
const blockRows = computed(() => {
    const st = staticRows.value;
    if (rowCacheFor !== st) {
        rowCacheFor = st;
        rowCache = new Map();
    }
    const out = new Map<string, SceneBlockRow[]>();
    for (const n of visibleNodes.value) {
        const base = st.get(n.id);
        if (!base) continue;
        const flags = base.map((r) => flagsOf(r.beatId));
        const key = flags.map((x) => x.key).join("|");
        const hit = rowCache.get(n.id);
        if (hit && hit.key === key) {
            out.set(n.id, hit.rows);
            continue;
        }
        const rows = base.map((r, i) => ({...r, ...flags[i]!.f}));
        rowCache.set(n.id, {key, rows});
        out.set(n.id, rows);
    }
    return out;
});

// ---- 引用节点（第六段：写清楚那一头是什么、在哪、多远、为什么接到这里） ----

const sceneTitleOf = (b: Beat) => (b.sceneId ? (idx.value.sceneById.get(b.sceneId)?.title ?? "") : "");
/** 每条世界线自己的拍数（不算从祖先线继承来的、落选的候选）。 */
const ownBeatCount = computed(() => {
    const out = new Map<string, number>();
    for (const b of idx.value.state.beats) if (!b.discardedInDecisionId) out.set(b.worldId, (out.get(b.worldId) ?? 0) + 1);
    return out;
});
/** 另一条世界线和当前这条的关系。 */
function worldRelation(otherId: string): string {
    const cur = drawing.value?.worldId ?? worldId.value;
    if (otherId === cur) return bt("thisLine");
    if (isWorldAncestor(idx.value, cur, otherId)) return bt("ancestorLine");
    if (isWorldAncestor(idx.value, otherId, cur)) return bt("childLine");
    return bt("sideLine");
}
/** 远处的那一拍多远：有时间写时间，没有写隔几列。 */
function farOf(item: BeatRefItem): string {
    return timeOf(item.beatId)?.label ?? (item.span !== undefined ? bt("columnsAway", {span: item.span}) : "");
}

/** 引用节点上一条一条写什么（按这一版排版缓存：平移时不给新数组，节点不重画）。 */
let refViewFor: object | null = null;
let refViewCache = new Map<string, RefItemView[]>();
function refItemsOf(ref: BeatRefSpec): RefItemView[] {
    if (refViewFor !== drawing.value) {
        refViewFor = drawing.value;
        refViewCache = new Map();
    }
    let views = refViewCache.get(ref.id);
    if (views) return views;
    const merged = ref.items.length > 1 && ref.kind !== "fork-to" && ref.kind !== "fork-from";
    views = ref.items.map((item): RefItemView => {
        const b = idx.value.beatById.get(item.beatId);
        const text = b?.text ?? item.text;
        if (ref.kind === "fork-to") return {beatId: item.beatId, text: bt("forksBackTo", {name: ref.worldName ?? ""}), meta: bt("forksFromThisBeatBeatsOn", {value: ownBeatCount.value.get(ref.worldId ?? "") ?? 0})};
        if (ref.kind === "fork-from") {
            const child = idx.value.state.worlds.find((w) => w.forkBeatId === item.beatId && w.parentId === ref.worldId);
            // 节点在子线切口之后的第一拍前面；子线不是当前这条时（在子孙线的图里看祖先线的切口）写出名字，免得“这条线”指错
            const own = ownBeatCount.value.get(child?.id ?? "") ?? 0;
            const whose = !child || child.id === (drawing.value?.worldId ?? worldId.value) ? bt("thisLine") : bt("quoted", {value: child.name});
            return {beatId: item.beatId, text: bt("forkedBackFrom", {worldName: ref.worldName ?? ""}), meta: bt("forkedFrom", {text}), sub: bt("beatsOfItsOwn", {whose, own})};
        }
        const note = item.note ? {note: item.note} : {};
        if (ref.kind === "cross") {
            const w = idx.value.worldById.get(item.worldId);
            const meta = merged ? [w?.name ?? item.worldId] : [bt("on", {value: w?.name ?? item.worldId}), worldRelation(item.worldId), b ? exceptionOf(b) : ""];
            return {beatId: item.beatId, text, meta: meta.filter(Boolean).join(" · "), ...note};
        }
        const meta = merged ? [farOf(item), b ? exceptionOf(b) : ""] : [b ? sceneTitleOf(b) || bt("notInAScene") : "", farOf(item), b ? exceptionOf(b) : ""];
        return {beatId: item.beatId, text, meta: meta.filter(Boolean).join(" · "), ...note};
    });
    refViewCache.set(ref.id, views);
    return views;
}
function refHeadOf(ref: BeatRefSpec): string {
    const n = ref.items.length;
    if (ref.kind === "long-in") return bt("causes", {n});
    if (ref.kind === "long-out") return bt("effects", {n});
    return bt("causesOnOtherWorldLines", {n});
}
function refLit(ref: BeatRefSpec): boolean {
    const sel = selectedId.value;
    return Boolean(sel && (ref.hostBeatId === sel || ref.items.some((i) => i.beatId === sel)));
}
const refDimmed = (ref: BeatRefSpec) => isBeatDimmed(ref.hostBeatId);

/** 合成的引用多于三条时“另 N 条”列出全部，点一条跳过去。 */
const refMenu = shallowRef<{readonly ref: BeatRefSpec; readonly anchor: HTMLElement} | null>(null);
function onRefActivate(ref: BeatRefSpec, beatId: string | null, ev: MouseEvent) {
    closePeek();
    if (ref.kind === "fork-to") {
        goToWorld(ref.worldId!, firstBeatOfWorld(ref.worldId!) ?? ref.items[0]!.beatId);
        moveFocusSoon(firstBeatOfWorld(ref.worldId!) ?? ref.items[0]!.beatId);
        return;
    }
    if (ref.kind === "fork-from") {
        goToWorld(ref.worldId!, ref.items[0]!.beatId);
        moveFocusSoon(ref.items[0]!.beatId);
        return;
    }
    if (beatId === null) {
        const anchor = (ev.currentTarget as HTMLElement | null)?.closest<HTMLElement>(".bn-ref-slot") ?? (ev.currentTarget as HTMLElement);
        refMenu.value = refMenu.value?.ref.id === ref.id ? null : {ref, anchor};
        return;
    }
    navigateTo(beatId, {focus: true});
}

// ---- 悬停预览：引用节点的一条、一条线、线出屏那一头的签 ----

/** 悬停到弹出：比原生提示快一点，掠过时不弹。 */
const PEEK_DELAY = 260;
type PeekAnchor = Element | {getBoundingClientRect: () => DOMRect; contextElement?: Element};
const peek = shallowRef<{readonly key: string; readonly anchor: PeekAnchor; readonly data: BeatPeekData; readonly side: "top" | "bottom"} | null>(null);
let peekTimer: ReturnType<typeof setTimeout> | null = null;
function clearPeekTimer() {
    if (peekTimer !== null) clearTimeout(peekTimer);
    peekTimer = null;
}
/** 已经开着一个预览时换到另一个不再等（沿着一列引用节点扫过去时跟手）。 */
function showPeek(key: string, make: () => {anchor: PeekAnchor; data: BeatPeekData; side?: "top" | "bottom"} | null) {
    clearPeekTimer();
    if (peek.value?.key === key) return;
    const open = () => {
        peekTimer = null;
        const m = make();
        peek.value = m ? {key, anchor: m.anchor, data: m.data, side: m.side ?? "bottom"} : null;
    };
    if (peek.value) open();
    else peekTimer = setTimeout(open, PEEK_DELAY);
}
function closePeekSoon() {
    clearPeekTimer();
    peekTimer = setTimeout(() => {
        peekTimer = null;
        peek.value = null;
    }, 90);
}
function closePeek() {
    clearPeekTimer();
    peek.value = null;
}

/** 预览里一拍的样子：一句话、场与地点、时间、写没写、讲了几次、人物、标签、描述。 */
function peekBeatOf(id: string): BeatPeekBeat | undefined {
    const b = idx.value.beatById.get(id);
    if (!b) return undefined;
    const scene = b.sceneId ? idx.value.sceneById.get(b.sceneId) : undefined;
    const n = tellingsOf(idx.value, id).length;
    const meta = [scene?.title, scene?.place, timeOf(id)?.label, BEAT_LOOK_LABEL[beatLook(idx.value, b)], n === 0 ? bt("untold") : bt("toldTimes2", {count: n})].filter(Boolean).join(" · ");
    return {text: b.text, ...(b.description ? {description: b.description} : {}), meta, participants: b.participants, tags: cardTags(b).map((t) => ({name: t.name, hue: t.hue}))};
}

function onRefPeek(ref: BeatRefSpec, beatId: string | null, el: HTMLElement | null) {
    if (!beatId || !el) {
        closePeekSoon();
        return;
    }
    showPeek(`ref:${ref.id}:${beatId}`, () => {
        const item = ref.items.find((i) => i.beatId === beatId);
        if (!item) return null;
        let relation: string;
        let shown = beatId;
        if (ref.kind === "fork-to") {
            shown = firstBeatOfWorld(ref.worldId!) ?? beatId;
            relation = bt("forksBackToBeatsOfIts", {worldName: ref.worldName ?? "", value: ownBeatCount.value.get(ref.worldId ?? "") ?? 0});
        } else if (ref.kind === "fork-from") relation = bt("forkedBackFromForksAtThis", {worldName: ref.worldName ?? ""});
        else if (ref.kind === "cross") relation = bt("causeOn", {value: idx.value.worldById.get(item.worldId)?.name ?? item.worldId, worldRelation: worldRelation(item.worldId)});
        else relation = bt("columnsAway2", {value: ref.kind === "long-in" ? bt("cause") : bt("effect"), span: item.span ?? 0});
        const beat = peekBeatOf(shown);
        return {anchor: el, data: {relation, ...(beat ? {beat} : {}), ...(item.note ? {note: item.note} : {})}};
    });
}

// ---- 线：悬停、点了跳到另一头、出屏那一头的签（F7） ----

/** 悬停的那条线（前因的线、场里的小括弧、远距前因的整条）：整条与两头的行加深。 */
const hoveredEdge = ref<string | null>(null);
/** 右键一条线时菜单说的是哪一条：菜单开着时那条线照悬停的样子亮着（第八段走查：看不出菜单说的是哪一条）。 */
const menuEdge = ref<string | null>(null);
const hoverEnds = computed(() => {
    const id = hoveredEdge.value ?? menuEdge.value;
    const e = id ? drawing.value?.layout.edgeById.get(id) : undefined;
    return new Set(e ? e.members.flatMap((m) => [m.sourceBeatId, m.targetBeatId]) : []);
});
/** 一拍在这一版排版里落在第几列（没先后的为 null）：两头隔几列用。 */
const colOfBeat = (id: string) => drawing.value?.layout.spec.columns.colOf.get(id) ?? null;
function spanBetween(a: string, b: string): number | null {
    const ca = colOfBeat(a);
    const cb = colOfBeat(b);
    return ca === null || cb === null ? null : Math.abs(cb - ca);
}
function endMeta(id: string, other: string): string {
    const b = idx.value.beatById.get(id);
    const span = spanBetween(id, other);
    return [b ? sceneTitleOf(b) : "", timeOf(id)?.label ?? (span !== null ? bt("columnsAway", {span}) : "")].filter(Boolean).join(" · ");
}

function onEdgeEnter(e: BeatEdgePath, ev: PointerEvent) {
    if (isPanning.value) return;
    hoveredEdge.value = e.id;
    const m = e.members[0];
    if (!m) return;
    // 预览贴在指针那一点（线很长，贴整条线的外框会飘得很远）
    const x = ev.clientX;
    const y = ev.clientY;
    const rect = () => new DOMRect(x - 1, y - 1, 2, 2);
    showPeek(`edge:${e.id}`, () => ({
        anchor: {getBoundingClientRect: rect, ...(canvasRef.value ? {contextElement: canvasRef.value} : {})},
        data: {
            pair: {from: beatTextOf(m.sourceBeatId), to: beatTextOf(m.targetBeatId), fromMeta: endMeta(m.sourceBeatId, m.targetBeatId), toMeta: endMeta(m.targetBeatId, m.sourceBeatId)},
            ...(m.via !== undefined ? {relation: bt("passesThroughBeatsHiddenByOnly", {via: m.via})} : {}),
            ...(drawing.value?.view.edgeById.get(m.id)?.note ? {note: drawing.value.view.edgeById.get(m.id)!.note!} : {}),
        },
        side: "top",
    }));
}
function onEdgeLeave() {
    hoveredEdge.value = null;
    closePeekSoon();
}

/**
 * 点一条线跳到另一头：选中的拍是一头时跳到另一头；都不是时跳到离点的地方远的那一头（看不见的那一头）。压导航历史（大跳时）。
 */
function jumpAlongEdge(edgeId: string, sx: number, sy: number) {
    const s = drawing.value;
    const e = s?.layout.edgeById.get(edgeId);
    const m = e?.members[0];
    if (!s || !m) return;
    const sel = selectedId.value;
    let to: string;
    if (sel === m.sourceBeatId) to = m.targetBeatId;
    else if (sel === m.targetBeatId) to = m.sourceBeatId;
    else {
        const wx = (sx - vp.value.x) / vp.value.z;
        const wy = (sy - vp.value.y) / vp.value.z;
        const dist = (id: string) => {
            const r = rowBoxOf(s.layout, id);
            return r ? Math.hypot(r.x + r.w / 2 - wx, r.y + r.h / 2 - wy) : 0;
        };
        to = dist(m.sourceBeatId) >= dist(m.targetBeatId) ? m.sourceBeatId : m.targetBeatId;
    }
    closePeek();
    hoveredEdge.value = null;
    navigateTo(to, {focus: true});
}

/** 线的采样点（世界坐标），按排版缓存。 */
const edgeSamples = new WeakMap<BeatEdgePath, readonly {readonly x: number; readonly y: number}[]>();
function samplesOf(e: BeatEdgePath) {
    let pts = edgeSamples.get(e);
    if (!pts) edgeSamples.set(e, (pts = sampleGeometry(e.segs)));
    return pts;
}

interface ExitTag {
    readonly key: string;
    readonly beatId: string;
    readonly otherId: string;
    readonly role: string;
    readonly side: "left" | "right" | "top" | "bottom";
    /** 签贴在可用区边上的那一点（画布里的屏幕坐标）。 */
    readonly x: number;
    readonly y: number;
    readonly text: string;
    readonly meta: string;
    readonly hover: boolean;
    /** 整张签放不下（沿着边都压卡）时只留一个箭头，悬停看是谁。 */
    readonly compact: boolean;
}
const EXIT_TAG = {w: 196, h: 38, gap: 6, compact: 28} as const;

/**
 * 线出了可用区的那一头：在线出可用区的那一点贴着边放一个签，写那一头是谁、多远，点了跳过去（地图应用里屏外目标的方向签）。
 * 悬停的那条线给；选中一拍时它的直接前因与后果常驻。几张签挤在同一边时顺着边错开。
 */
const exitTags = computed<ExitTag[]>(() => {
    const s = drawing.value;
    if (!s) return [];
    const L = s.layout;
    const v = vp.value;
    const area = availableArea(L.dir);
    const cand: {e: BeatEdgePath; hover: boolean}[] = [];
    if (hoveredEdge.value) {
        const e = L.edgeById.get(hoveredEdge.value);
        if (e && e.kind !== "connector") cand.push({e, hover: true});
    }
    const sel = selectedId.value;
    const lit = selectionLit.value;
    if (sel && lit && !lit.dimOthers && !lit.warn) {
        for (const e of [...visibleEdges.value, ...shownLongEdges.value]) if (e.kind !== "inner" && edgeTouches(e, sel) && !cand.some((c) => c.e.id === e.id)) cand.push({e, hover: false});
    }
    const inside = (p: {x: number; y: number}) => p.x >= area.x0 && p.x <= area.x1 && p.y >= area.y0 && p.y <= area.y1;
    const out: ExitTag[] = [];
    for (const {e, hover} of cand) {
        const m = e.members[0];
        if (!m) continue;
        const pts = samplesOf(e).map((p) => ({x: p.x * v.z + v.x, y: p.y * v.z + v.y}));
        for (const end of ["source", "target"] as const) {
            const beatId = end === "source" ? m.sourceBeatId : m.targetBeatId;
            const otherId = end === "source" ? m.targetBeatId : m.sourceBeatId;
            const r = rowBoxOf(L, beatId);
            if (!r) continue;
            const c = {x: (r.x + r.w / 2) * v.z + v.x, y: (r.y + r.h / 2) * v.z + v.y};
            if (inside(c)) continue;
            // 从这一头往回走，找第一个落进可用区的点；它和前一个点之间就是线出可用区的地方
            const seq = end === "source" ? pts : [...pts].reverse();
            const k = seq.findIndex(inside);
            if (k <= 0) continue;
            const a = seq[k]!;
            const b = seq[k - 1]!;
            // 二分逼近边界
            let lo = 0;
            let hi = 1;
            for (let i = 0; i < 12; i += 1) {
                const mid = (lo + hi) / 2;
                if (inside({x: a.x + (b.x - a.x) * mid, y: a.y + (b.y - a.y) * mid})) lo = mid;
                else hi = mid;
            }
            const p = {x: a.x + (b.x - a.x) * lo, y: a.y + (b.y - a.y) * lo};
            const over = {left: area.x0 - b.x, right: b.x - area.x1, top: area.y0 - b.y, bottom: b.y - area.y1};
            const side = (Object.entries(over) as [ExitTag["side"], number][]).sort((x, y) => y[1] - x[1])[0]![0];
            const span = spanBetween(beatId, otherId);
            out.push({
                key: `${e.id}:${end}`,
                beatId,
                otherId,
                role: end === "source" ? bt("cause") : bt("effect"),
                side,
                x: p.x,
                y: p.y,
                text: beatTextOf(beatId),
                meta: [end === "source" ? bt("cause") : bt("effect"), timeOf(beatId)?.label ?? (span !== null ? bt("columnsAway", {span}) : "")].filter(Boolean).join(" · "),
                hover,
                compact: false,
            });
        }
    }
    // 签贴着边，一张张放：沿着边从线出去的那一点往两边找，挑第一处不压卡、不压已放的签的地方（F15：贴边的东西不压内容）。整条边
    // 都压卡时换成只有箭头的小签再找一遍；还放不下就不放（那条线照样能悬停、能点）
    const nodeRects = [...visibleNodes.value, ...visibleRefs.value].map((r) => ({x: r.x * v.z + v.x, y: r.y * v.z + v.y, w: r.w * v.z, h: r.h * v.z}));
    const overlaps = (a: Rect, b: Rect, pad = 0) => a.x < b.x + b.w + pad && b.x < a.x + a.w + pad && a.y < b.y + b.h + pad && b.y < a.y + a.h + pad;
    const placedTags: Rect[] = [];
    const placed: ExitTag[] = [];
    for (const t of out) {
        const along = t.side === "left" || t.side === "right" ? "y" : "x";
        const reach = along === "y" ? area.y1 - area.y0 : area.x1 - area.x0;
        let done: ExitTag | null = null;
        for (const compact of [false, true]) {
            for (let d = 0; d <= reach && !done; d += 12) {
                for (const sgn of d === 0 ? [1] : [-1, 1]) {
                    const moved: ExitTag = along === "y" ? {...t, y: t.y + sgn * d, compact} : {...t, x: t.x + sgn * d, compact};
                    const r = exitTagRect(moved, area);
                    if (nodeRects.some((n) => overlaps(r, n)) || placedTags.some((p) => overlaps(r, p, EXIT_TAG.gap))) continue;
                    done = moved;
                    placedTags.push(r);
                    break;
                }
            }
            if (done) break;
        }
        if (done) placed.push(done);
    }
    return placed;
});
/** 签的矩形：贴着可用区那一边，往里收一点；沿着边不出可用区。 */
function exitTagRect(t: Pick<ExitTag, "side" | "x" | "y" | "compact">, a: ScreenArea): Rect {
    const m = 8;
    const w = t.compact ? EXIT_TAG.compact : EXIT_TAG.w;
    const h = t.compact ? EXIT_TAG.compact : EXIT_TAG.h;
    let left: number;
    let top: number;
    if (t.side === "left" || t.side === "right") {
        left = t.side === "left" ? a.x0 + m : a.x1 - m - w;
        top = Math.max(a.y0 + m, Math.min(a.y1 - m - h, t.y - h / 2));
    } else {
        top = t.side === "top" ? a.y0 + m : a.y1 - m - h;
        left = Math.max(a.x0 + m, Math.min(a.x1 - m - w, t.x - w / 2));
    }
    return {x: left, y: top, w, h};
}
function exitTagStyle(t: ExitTag) {
    const r = exitTagRect(t, availableArea());
    return {left: `${Math.round(r.x)}px`, top: `${Math.round(r.y)}px`, width: `${r.w}px`, height: `${r.h}px`};
}
const EXIT_ICON: Readonly<Record<ExitTag["side"], string>> = {left: "i-lucide-arrow-left", right: "i-lucide-arrow-right", top: "i-lucide-arrow-up", bottom: "i-lucide-arrow-down"};
function onExitPeek(t: ExitTag | null, el: HTMLElement | null) {
    if (!t || !el) {
        closePeekSoon();
        return;
    }
    showPeek(`exit:${t.key}`, () => {
        const beat = peekBeatOf(t.beatId);
        const span = spanBetween(t.beatId, t.otherId);
        return {anchor: el, data: {relation: bt("clickToJumpThere2", {role: t.role, value: span !== null ? bt("columnsAway3", {span}) : ""}), ...(beat ? {beat} : {})}};
    });
}

// ---------------------------------------------------------------------------
// 标尺（屏幕坐标：横向贴顶，纵向贴左）：只写时间
// ---------------------------------------------------------------------------

interface ScreenSeg {
    readonly key: string;
    /** 先后轴上的起点与长度（屏幕像素）。 */
    readonly start: number;
    readonly size: number;
    readonly label: string;
    /** 字的偏移：段的起点滚出画布时字贴在画布边上（像表格冻结的表头），段比字长时才跟着走。 */
    readonly textOffset: number;
}

const rulerSegs = computed<ScreenSeg[]>(() => {
    const s = drawing.value;
    if (!s) return [];
    const L = s.layout;
    const H = L.dir === "horizontal";
    const z = vp.value.z;
    const off = H ? vp.value.x : vp.value.y;
    const viewStart = 0;
    const viewEnd = H ? canvasW.value : canvasH.value;
    // 字的长度按字数估：横向时是宽度，纵向时是高度（时间栏 72 像素宽，长的折成两行）
    const textSize = (seg: RulerSegment) => (H ? seg.label.length * 11 + 12 : seg.label.length > 5 ? 44 : 26);
    const out: ScreenSeg[] = [];
    for (const seg of rulerData.value) {
        const a = L.bands[seg.start];
        const b = L.bands[seg.end];
        if (!a || !b) continue;
        const start = (a.start - COLUMN_GAP / 2) * z + off;
        const size = (b.end - a.start + COLUMN_GAP) * z;
        if (start + size < viewStart || start > viewEnd) continue;
        out.push({key: seg.key, start, size, label: seg.label, textOffset: Math.max(0, Math.min(viewStart - start, size - textSize(seg)))});
    }
    return out;
});

/** 标尺上子世界线的那一行（屏幕坐标）：一段一格，字贴着画布边走（同时间的格）。 */
const worldSegs = computed(() => {
    const s = drawing.value;
    if (!s || worldBands.value.length === 0) return [];
    const H = s.layout.dir === "horizontal";
    const z = vp.value.z;
    const off = H ? vp.value.x : vp.value.y;
    const viewEnd = H ? canvasW.value : canvasH.value;
    return worldBands.value.flatMap((w) => {
        const start = w.start * z + off;
        const size = (w.end - w.start) * z;
        if (start + size < 0 || start > viewEnd) return [];
        const textSize = w.label.length * 12 + 20;
        return [{key: w.key, own: w.own, label: w.label, start, size, textOffset: Math.max(0, Math.min(-start, size - textSize))}];
    });
});

// ---------------------------------------------------------------------------
// 全书轨（第七段，取代缩略条）：贴画布边的一条，画疏密、时间或地标、几类标记与视野框（`StoryBeatNetRail`、`story-beat-rail.ts`）。
// 三份分开算：`rail` 跟排版与模型、`railMarks` 跟查询、检查与选中、`railWin` 跟视野；平移时只有 `railWin` 重算。
// ---------------------------------------------------------------------------

const rail = computed(() => {
    const s = drawing.value;
    if (!s || s.layout.bands.length === 0) return null;
    return railBase(idx.value, s.view, s.layout, s.times, rulerData.value, findIndex.value.problemsOf, findIndex.value.anchor);
});

const NO_MARKS: RailMarks = {hits: [], current: null, time: [], unlinked: [], dangling: [], unplaced: [], recent: [], lit: null, selected: null};
const railMarks = computed<RailMarks>(() => {
    const base = rail.value;
    const s = drawing.value;
    if (!base || !s) return NO_MARKS;
    const at = (id: string): RailMarkInput | null => {
        const a = base.beatAt.get(id);
        return a === undefined ? null : {beatId: id, at: a};
    };
    const list = (ids: Iterable<string>) => {
        const out: RailMarkInput[] = [];
        for (const id of ids) {
            const m = at(id);
            if (m) out.push(m);
        }
        return out;
    };
    // “只留这些”里留下的都是命中的：不再画命中的刻度（轨上的疏密就是它们）
    const hits = hasFind.value && findMode.value !== "only" ? list(findMatch.value.ids) : [];
    const problems = findIndex.value.byProblem;
    const lit = selectionLit.value;
    let litRange: RailMarks["lit"] = null;
    if (lit && lit.beats.size > 1) {
        let lo = 1;
        let hi = 0;
        for (const id of lit.beats) {
            const a = base.beatAt.get(id);
            if (a === undefined) continue;
            lo = Math.min(lo, a);
            hi = Math.max(hi, a);
        }
        if (hi >= lo) litRange = {from: lo, to: hi, count: lit.beats.size};
    }
    return {
        hits,
        // 挑一拍时“正走到的这条”是候选里当前那一条：看得出它在全书哪里
        current: pick.value && pickActive.value ? at(pickActive.value) : hasFind.value && resultCursor.value ? at(resultCursor.value) : null,
        time: list(problems.get("time") ?? []),
        unlinked: list(problems.get("unlinked") ?? []),
        dangling: list(problems.get("dangling") ?? []),
        unplaced: list(s.view.unplaced.map((b) => b.id)),
        recent: list(recent.value.ids),
        lit: litRange,
        selected: selectedId.value ? at(selectedId.value) : null,
    };
});

/** 视野框：可用区在先后轴上的两头，框里写当前时间段（没有时间的书写地标）。 */
const railWin = computed(() => {
    const base = rail.value;
    const s = drawing.value;
    if (!base || !s) return null;
    const H = s.layout.dir === "horizontal";
    const area = availableArea(s.layout.dir);
    const v = vp.value;
    const w0 = H ? (area.x0 - v.x) / v.z : (area.y0 - v.y) / v.z;
    const w1 = H ? (area.x1 - v.x) / v.z : (area.y1 - v.y) / v.z;
    return railWindow(idx.value, base, w0, w1);
});

/** 子世界线：轨上继承来的那几段（与标尺那一行同一份 `worldBands`）。 */
const railInherited = computed(() => {
    const base = rail.value;
    if (!base) return [];
    const frac = (f: number) => Math.max(0, Math.min(1, (f - base.start) / base.len));
    return worldBands.value.filter((w) => !w.own).map((w) => ({from: frac(w.start), to: frac(w.end), label: w.label}));
});

/** 悬停标记时提示卡里写的：一句话，下面一行场名与时间。 */
function railDescribe(beatId: string): RailBeatInfo | null {
    const b = idx.value.beatById.get(beatId);
    if (!b) return null;
    const scene = b.sceneId ? (idx.value.sceneById.get(b.sceneId)?.title ?? "") : "";
    return {text: b.text, meta: [scene, timeOf(beatId)?.label ?? ""].filter(Boolean).join(" · ")};
}

/** 先后轴上的 `f`（世界坐标）放到可用区中间：点一处、松手、键盘按落点规则对准那里的内容（屏里至少一个块），拖着走时另一轴不动。 */
function railCenter(f: number, landIt: boolean) {
    const s = drawing.value;
    if (!s) return;
    if (landIt) {
        land({kind: "flow", at: f});
        return;
    }
    const c = contentCenter(s.layout.dir);
    const v = vp.value;
    stopAnimation();
    vp.value = clampVp(s.layout.dir === "horizontal" ? {x: c.x - f * v.z, y: v.y, z: v.z} : {x: v.x, y: c.y - f * v.z, z: v.z});
}
const railFlow = (at: number) => (rail.value ? rail.value.start + at * rail.value.len : 0);
function onRailJump(at: number) {
    pushBack(snapshot());
    railCenter(railFlow(at), true);
}
function onRailDragStart() {
    pushBack(snapshot());
}
function onRailDrag(at: number) {
    railCenter(railFlow(at), false);
}
function onRailDragEnd(at: number) {
    railCenter(railFlow(at), true);
}
function onRailMark(beatId: string) {
    navigateTo(beatId);
}
/**
 * 键盘：方向键一屏、Shift 加方向键一成、Home、End（从正在进行的视野动画的终点算，连按时一步一屏）。连按只压一条导航历史：
 * 停下 1.2 秒才算这一串完了，之后再按是新的一串。
 */
let railBurst: ReturnType<typeof setTimeout> | null = null;
function onRailStep(step: RailStep) {
    const base = rail.value;
    const s = drawing.value;
    if (!base || !s) return;
    const H = s.layout.dir === "horizontal";
    const v = animTarget ?? vp.value;
    const area = availableArea(s.layout.dir);
    const center = H ? ((area.x0 + area.x1) / 2 - v.x) / v.z : ((area.y0 + area.y1) / 2 - v.y) / v.z;
    const page = (H ? area.x1 - area.x0 : area.y1 - area.y0) / v.z;
    let f = step.kind === "home" ? base.start : step.kind === "end" ? base.start + base.len : center + step.dir * (step.kind === "page" ? page : base.len * 0.1);
    f = Math.max(base.start, Math.min(base.start + base.len, f));
    if (railBurst === null) pushBack(snapshot());
    else clearTimeout(railBurst);
    railBurst = setTimeout(() => (railBurst = null), 1200);
    railCenter(f, true);
}

// ---------------------------------------------------------------------------
// 选中栏：上游、下游、数目与屏外
// ---------------------------------------------------------------------------

const layerOptions: SegmentedControlOption[] = [
    {value: "direct", get label() { return bt("direct"); }},
    {value: "up", get label() { return bt("upstream"); }},
    {value: "down", get label() { return bt("downstream"); }},
];
const depthOptions: SegmentedControlOption[] = [1, 2, 3].map((n) => ({value: n, get label() { return bt("levels", {n}); }}));

/** 选中栏的数：“上游 3 层 · 10 拍 · 屏外 8”（直接时不写）。屏外按静止的视野算。 */
const layerStats = computed(() => {
    const s = drawing.value;
    const lit = selectionLit.value;
    if (!s || !lit || layerMode.value === "direct" || chainTo.value || lit.warn) return null;
    const ids = [...lit.beats].filter((id) => id !== selectedId.value);
    const area = availableArea(s.layout.dir);
    const off = ids.filter((id) => {
        const r = rowBoxOf(s.layout, id);
        return !r || !rectOverlapsArea(r, quietVp.value, area);
    }).length;
    return {count: ids.length, off};
});
const selectedProblems = computed(() => (selectedId.value ? (findIndex.value.problemsOf.get(selectedId.value) ?? []).filter((p) => PROBLEM_COUNTED[p]) : []));

// ---------------------------------------------------------------------------
// 键盘：区域（F6）、画布里的方向键、全局快捷键
// ---------------------------------------------------------------------------

type Region = "head" | "find" | "canvas" | "side" | "map";
const REGIONS: readonly Region[] = ["head", "find", "canvas", "side", "map"];

/** 把焦点交给一个区域；那个区域现在没有（侧栏收着）时返回 false。 */
function focusRegion(r: Region): boolean {
    const root = rootRef.value;
    if (!root) return false;
    switch (r) {
        case "head":
            root.querySelector<HTMLElement>("[data-bn-world]")?.focus();
            return true;
        case "find":
            findRef.value?.focus();
            return true;
        case "canvas": {
            const id = selectedId.value;
            if (id) {
                land({kind: "beat", beatId: id, mode: "reveal"});
                moveFocusSoon(id);
            } else canvasRef.value?.focus({preventScroll: true});
            return true;
        }
        case "side": {
            if (!sideOpen.value) return false;
            root.querySelector<HTMLElement>("[data-bn-side] [role='tab'][aria-selected='true']")?.focus();
            return true;
        }
        case "map": {
            const el = root.querySelector<HTMLElement>("[data-bn-rail-track]");
            el?.focus();
            return Boolean(el);
        }
    }
}

function cycleRegion(d: 1 | -1) {
    const cur = (document.activeElement?.closest<HTMLElement>("[data-bn-region]")?.dataset.bnRegion ?? "canvas") as Region;
    const i = Math.max(0, REGIONS.indexOf(cur));
    for (let k = 1; k <= REGIONS.length; k += 1) {
        if (focusRegion(REGIONS[(i + d * k + REGIONS.length * 2) % REGIONS.length]!)) return;
    }
}

/** 全局快捷键（捕获阶段，在侧栏的页签、分段控件自己的方向键之前）：`Alt+←`、`Alt+→`、`F6`、`F8`、`Ctrl+F`。 */
function onRootKeydownCapture(ev: KeyboardEvent) {
    if (!kbdMode.value) kbdMode.value = true;
    if (ev.altKey && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey && (ev.key === "ArrowLeft" || ev.key === "ArrowRight")) {
        ev.preventDefault();
        ev.stopPropagation();
        if (ev.key === "ArrowLeft") goBack();
        else goForward();
        return;
    }
    if (ev.key === "F6") {
        ev.preventDefault();
        ev.stopPropagation();
        cycleRegion(ev.shiftKey ? -1 : 1);
        return;
    }
    if (ev.key === "F8") {
        ev.preventDefault();
        ev.stopPropagation();
        stepChecks(ev.shiftKey ? -1 : 1);
        return;
    }
    if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && ev.key.toLowerCase() === "f") {
        ev.preventDefault();
        ev.stopPropagation();
        findRef.value?.focus();
    }
}

function isTyping(el: EventTarget | null) {
    return Boolean((el as Element | null)?.closest?.("input, textarea, [contenteditable='true']"));
}

function onRootKeydown(ev: KeyboardEvent) {
    if (ev.key === "/" && !ev.ctrlKey && !ev.metaKey && !ev.altKey && !isTyping(ev.target)) {
        ev.preventDefault();
        findRef.value?.focus();
        return;
    }
    if (!ev.ctrlKey && !ev.metaKey && !ev.altKey && !isTyping(ev.target)) {
        // ? 图例与按键；Shift+2 放下选中的这几拍、Shift+0 回到 100%（Figma 的同一组键）。按 code 认：Shift 时 key 是符号
        if (ev.key === "?") {
            ev.preventDefault();
            toggleLegend();
            return;
        }
        if (ev.shiftKey && ev.code === "Digit2") {
            ev.preventDefault();
            fitSelection();
            return;
        }
        if (ev.shiftKey && ev.code === "Digit0") {
            ev.preventDefault();
            zoomReset();
            return;
        }
    }
    if ((ev.ctrlKey || ev.metaKey) && !ev.altKey && ev.key.toLowerCase() === "z" && !isTyping(ev.target)) {
        ev.preventDefault();
        if (ev.shiftKey) redo();
        else undo();
        return;
    }
    // 编辑窗口里的键归窗口（Esc 关窗、方向键在分段控件里走），不当成画布的快捷键
    if ((ev.target as Element | null)?.closest?.("[data-bn-edit]")) return;
    if (ev.key === "Escape" && beatDrag.value?.active) {
        finishBeatDrag(true);
        return;
    }
    // 编辑一拍的窗口（第九段）：Alt+回车（“属性”的老习惯；回车已经是建拍）
    if (ev.altKey && !ev.ctrlKey && !ev.metaKey && ev.key === "Enter" && selectedId.value && !typing.value && !isTyping(ev.target)) {
        ev.preventDefault();
        if (editOpen.value) void editRef.value?.focusField("text");
        else openEdit(selectedId.value);
        return;
    }
    // 编辑（第八段）：F2 改一句话、L 接前因、Shift+L 接后果，对着选中的那一拍；不在输入框里时在哪个区域都能按
    if (!ev.ctrlKey && !ev.metaKey && !ev.altKey && !isTyping(ev.target) && selectedId.value && !typing.value) {
        if (ev.key === "F2") {
            ev.preventDefault();
            startRename(selectedId.value);
            return;
        }
        if (ev.code === "KeyL") {
            ev.preventDefault();
            startPick(ev.shiftKey ? "effect" : "cause", selectedId.value);
            return;
        }
    }
    if (ev.key === "Escape" && linkDrag.value) {
        finishLinkDrag(true);
        return;
    }
    if (ev.key === "Escape" && pick.value) {
        endPick(true);
        return;
    }
    if (ev.key === "Escape" && !refMenu.value && !mergeDraft.value && !stepMenu.value) {
        if (chainPicking.value) chainPicking.value = false;
        else if (chainTo.value) clearChain();
        else if (selectedId.value) selectBeat(null);
    }
}

function onRootPointerDown(ev: PointerEvent) {
    if ((ev.target as Element | null)?.closest("[data-bn-region='canvas'], [data-bn-region='side']")) kbdMode.value = false;
}

/** 元素属于哪一拍：块里的一行（行里的字、记号也算那一行；右键常落在字上，r24i 量到右键一行出的是空白的菜单）或拍卡。 */
const beatIdOfEl = (el: EventTarget | null): string | null => {
    const e = el as HTMLElement | null;
    if (!e?.closest) return null;
    return e.closest<HTMLElement>("[data-scene-row]")?.dataset.sceneRow ?? e.closest<HTMLElement>("[data-beat-id]")?.dataset.beatId ?? null;
};

/**
 * 一行（拍卡）拿到焦点：焦点就是选中；Tab 进来时它可能在屏外，按落点规则放进视野。指针按下带来的焦点不在这里选中（点击自己会
 * 选中，按住 Shift 点是“到这一拍的因果链”，不换选中）。
 */
function onBeatFocus(id: string) {
    focusedBeat.value = id;
    if (!kbdMode.value || quietBeatFocus === id) return;
    if (selectedId.value !== id) selectBeat(id, "reveal");
    else land({kind: "beat", beatId: id, mode: "reveal"});
}
function onCanvasFocusOut(ev: FocusEvent) {
    const next = ev.relatedTarget as HTMLElement | null;
    if (!next || !beatIdOfEl(next)) focusedBeat.value = null;
}

/** 画布本身拿到焦点（没有选中时它是那一站）：键盘进来的就落在视野中间那一拍上。 */
function onCanvasFocus(ev: FocusEvent) {
    if (ev.target !== canvasRef.value || quietCanvasFocus || !kbdMode.value || selectedId.value) return;
    const id = centerBeat();
    if (!id) return;
    selectBeat(id, "reveal");
    moveFocusSoon(id);
}

/** 可用区中心最近的那一拍。 */
function centerBeat(): string | null {
    const s = drawing.value;
    if (!s) return null;
    const c = contentCenter(s.layout.dir);
    const v = vp.value;
    let best: string | null = null;
    let bestD = Number.POSITIVE_INFINITY;
    for (const n of visibleNodes.value) {
        for (const r of n.rows ?? [{...n, beatId: n.id}]) {
            const d = Math.hypot((r.x + r.w / 2) * v.z + v.x - c.x, (r.y + r.h / 2) * v.z + v.y - c.y);
            if (d < bestD) {
                bestD = d;
                best = r.beatId;
            }
        }
    }
    return best;
}

/**
 * 沿前因（`up`）或后果（`down`）走一步：几条时先走“同一行接着的”那条（另一轴上离这一行最近的），Shift 加方向键弹出选择。
 * 只走这一版图上有的拍（“只留这些”里被藏起来的不走）。
 */
function causalNeighbors(id: string, d: CausalDirection): string[] {
    const s = drawing.value;
    if (!s) return [];
    const edges = (d === "up" ? s.view.inEdges.get(id) : s.view.outEdges.get(id)) ?? [];
    return edges.map((e) => (d === "up" ? e.sourceId : e.targetId)).filter((x) => rowBoxOf(s.layout, x));
}
function stepCausal(id: string, d: CausalDirection): string | null {
    const s = drawing.value;
    const here = s ? rowBoxOf(s.layout, id) : undefined;
    if (!s || !here) return null;
    const H = s.layout.dir === "horizontal";
    const cross = (r: Rect) => (H ? r.y + r.h / 2 : r.x + r.w / 2);
    const flow = (r: Rect) => (H ? r.x + r.w / 2 : r.y + r.h / 2);
    let best: string | null = null;
    let bestScore = Number.POSITIVE_INFINITY;
    for (const other of causalNeighbors(id, d)) {
        const r = rowBoxOf(s.layout, other)!;
        const score = Math.abs(cross(r) - cross(here)) * 4 + Math.abs(flow(r) - flow(here));
        if (score < bestScore) {
            bestScore = score;
            best = other;
        }
    }
    return best;
}

/** 在同一列里走一步：块里先走上一行、下一行，到头了走到同一列里相邻的那个节点（往后落在它第一行、往前落在它最后一行）。 */
function stepColumn(id: string, d: 1 | -1): string | null {
    const s = drawing.value;
    const node = s ? boxOfBeat(s.layout, id) : undefined;
    if (!s || !node) return null;
    const i = node.beatIds.indexOf(id);
    if (node.beatIds[i + d]) return node.beatIds[i + d]!;
    if (node.col < 0) return null;
    const H = s.layout.dir === "horizontal";
    const cross = (r: Rect) => (H ? r.y : r.x);
    const ids = new Set<string>();
    for (const b of s.layout.spec.columns.columns[node.col]!.beatIds) ids.add(s.layout.spec.nodeOfBeat.get(b) ?? b);
    const nodes = [...ids].map((nid) => s.layout.nodes.get(nid)).filter((n): n is BeatNodeBox => Boolean(n)).sort((a, b) => cross(a) - cross(b));
    const next = nodes[nodes.indexOf(node) + d];
    if (!next) return null;
    return d > 0 ? next.beatIds[0]! : next.beatIds.at(-1)!;
}

/** Shift 加方向键：前因（后果）有几条时弹一个小的选择。 */
const stepMenu = shallowRef<{readonly anchor: HTMLElement; readonly from: string; readonly dir: CausalDirection; readonly ids: readonly string[]} | null>(null);
function pickStep(id: string) {
    stepMenu.value = null;
    selectBeat(id, "reveal");
    moveFocusSoon(id);
}
function closeStepMenu() {
    const from = stepMenu.value?.from ?? null;
    stepMenu.value = null;
    if (from) moveFocusSoon(from);
}
function onStepMenuKeydown(ev: KeyboardEvent) {
    if (ev.key !== "ArrowDown" && ev.key !== "ArrowUp") return;
    ev.preventDefault();
    const items = [...((ev.currentTarget as HTMLElement).querySelectorAll<HTMLElement>("[data-step-item]") ?? [])];
    const i = items.indexOf(document.activeElement as HTMLElement);
    items[(i + (ev.key === "ArrowDown" ? 1 : -1) + items.length) % items.length]?.focus();
}

function onCanvasKeydown(ev: KeyboardEvent) {
    const id = beatIdOfEl(ev.target);
    if (!id || !drawing.value) return;
    // 建拍（第八段）：Tab 建后果、Shift+Tab 建前因、回车再建一拍同一个前因、Ctrl+回车建后果另起一场；Delete 删掉这一拍
    if (ev.key === "Tab" && !ev.altKey && !ev.ctrlKey && !ev.metaKey) {
        ev.preventDefault();
        startCreate(ev.shiftKey ? "cause" : "effect", id);
        return;
    }
    if (ev.key === "Enter" && !ev.altKey && !ev.shiftKey) {
        ev.preventDefault();
        startCreate(ev.ctrlKey || ev.metaKey ? "scene" : "sibling", id);
        return;
    }
    if ((ev.key === "Delete" || ev.key === "Backspace") && !ev.altKey && !ev.ctrlKey && !ev.metaKey && !ev.shiftKey) {
        ev.preventDefault();
        deleteBeatNow(id);
        return;
    }
    if (ev.altKey || ev.ctrlKey || ev.metaKey) return;
    const H = drawing.value.layout.dir === "horizontal";
    const causeKey = H ? "ArrowLeft" : "ArrowUp";
    const effectKey = H ? "ArrowRight" : "ArrowDown";
    const prevKey = H ? "ArrowUp" : "ArrowLeft";
    const nextKey = H ? "ArrowDown" : "ArrowRight";
    let next: string | null = null;
    if (ev.key === causeKey || ev.key === effectKey) {
        const d: CausalDirection = ev.key === causeKey ? "up" : "down";
        ev.preventDefault();
        if (ev.shiftKey) {
            const ids = causalNeighbors(id, d);
            if (ids.length > 0) stepMenu.value = {anchor: ev.target as HTMLElement, from: id, dir: d, ids};
            return;
        }
        next = stepCausal(id, d);
    } else if (ev.key === prevKey || ev.key === nextKey) {
        ev.preventDefault();
        next = stepColumn(id, ev.key === nextKey ? 1 : -1);
    } else return;
    if (!next) return;
    selectBeat(next, "reveal");
    moveFocusSoon(next);
}

// ---------------------------------------------------------------------------
// 图例与按键、缩放的百分比与“放下选中的”、因果链的入口（第六段：熟练手一眼看得出怎么用）
// ---------------------------------------------------------------------------

const legendOpen = ref(false);
const legendAnchor = ref<HTMLElement | null>(null);
function toggleLegend() {
    legendOpen.value = !legendOpen.value;
}

/**
 * 窄顶栏（F14）：世界线写名字、检查写字加数，不挤成只剩图标；放不下的撤销、重做、排法、图例收进“更多”。
 */
const moreAnchor = ref<HTMLElement | null>(null);
const moreMenuOpen = ref(false);
/**
 * 窄画布里全书轨是细轨、放不下缩放，缩放也在这里（滚轮、Shift+0 照样能用）。排法收成一个子菜单：nb-ui 的菜单超过 8 项时截在
 * 第 9 项中间提示还能滚，摊开三项排法时最后的“图例与按键”只露出半行。
 */
const moreMenuItems = computed<DropdownMenuItemData[]>(() => [
    {id: "undo", label: bt("undo2"), shortcut: "Ctrl+Z", disabled: past.value.length === 0},
    {id: "redo", label: bt("redo"), shortcut: "Ctrl+Shift+Z", disabled: future.value.length === 0},
    ...(props.hub && worldMenuItems.value.length > 1 ? [{id: "world", label: bt("worldLine", {world: activeWorld.value?.name ?? worldId.value}), children: worldMenuItems.value.map((item): DropdownMenuItemData => ({...item, id: `world:${item.id}`}))}] : []),
    ...(props.hub ? [{id: "back", label: bt("goBack2"), shortcut: "Alt+←", disabled: backStack.value.length === 0}] : []),
    {id: "sep-dir", label: "", separator: true},
    {
        id: "dir",
        label: bt("layout2", {value: directionOptions.find((o) => o.value === dirChoice.value)?.label ?? String(dirChoice.value)}),
        children: directionOptions.map((o): DropdownMenuItemData => ({id: `dir:${String(o.value)}`, type: "radio", group: "direction", label: o.label ?? String(o.value), checked: o.value === dirChoice.value})),
    },
    {id: "reorganize", label: bt("tidyClearHandArrangement"), disabled: !hasHandOrder.value},
    {id: "sep-zoom", label: "", separator: true},
    {id: "zoom-in", label: bt("zoomIn"), disabled: vp.value.z >= ZOOM.max - 0.001},
    {id: "zoom-out", label: bt("zoomOut"), disabled: vp.value.z <= ZOOM.min + 0.001},
    {id: "zoom-reset", label: bt("backTo100Now", {zoomPercent: zoomPercent.value}), shortcut: "Shift+0"},
    {id: "sep-legend", label: "", separator: true},
    {id: "legend", label: bt("legendAndKeys"), shortcut: "?"},
]);
function onMoreSelect(id: string) {
    if (id === "undo") undo();
    else if (id === "back") goBack();
    else if (id.startsWith("world:")) goToWorld(id.slice(6), null);
    else if (id === "redo") redo();
    else if (id === "legend") legendOpen.value = true;
    else if (id === "zoom-in") zoomBy(1.2);
    else if (id === "zoom-out") zoomBy(1 / 1.2);
    else if (id === "zoom-reset") zoomReset();
    else if (id === "reorganize") reorganize();
    else if (id.startsWith("dir:")) dirChoice.value = id.slice(4) as DirectionChoice;
}
/** 圆点的图例：这条世界线上用到的标签（按拍数）与颜色。隐藏的标签不画圆点，也不列在这里；查找里仍能按它找。 */
const legendTags = computed<LegendTag[]>(() => {
    const counts = new Map(findIndex.value.tags.map((t) => [t.id, t.count]));
    return shownTagsOf(idx.value, [...counts.keys()]).map((t) => ({id: t.id, name: t.name, hue: t.hue, count: counts.get(t.id)!})).sort((a, b) => b.count - a.count);
});
function onLegendTag(id: string) {
    legendOpen.value = false;
    setQuery(addChip(findQuery.value, {kind: "tag", id}));
}

const zoomPercent = computed(() => `${Math.round(vp.value.z * 100)}%`);
/** 回到 100%：以可用区中心为准缩放（有选中时以它为准）。 */
function zoomReset() {
    const s = drawing.value;
    if (!s) return;
    const sel = selectedId.value ? rowBoxOf(s.layout, selectedId.value) : undefined;
    if (sel) {
        const sx = (sel.x + sel.w / 2) * vp.value.z + vp.value.x;
        const sy = (sel.y + sel.h / 2) * vp.value.z + vp.value.y;
        zoomTo(1, sx, sy);
        return;
    }
    const c = contentCenter(s.layout.dir);
    zoomTo(1, c.x, c.y);
}
/**
 * 放下选中的这几拍（F16）：选中那一拍与它点亮的一组（直接前因后果、上下游、因果链）整个放进可用区，缩放夹在读得清的范围里；
 * 放不下时按最小的那一档、以选中的那一拍为中心。没有选中时放下查找命中里视野附近的一段（没有就不动）。
 */
function fitSelection() {
    const s = drawing.value;
    if (!s) return;
    // “直接”时只有选中的那一拍亮着，放下的是它与连到它的线的另一头（线是显眼的，整条放进来）
    const lit = selectionLit.value;
    const ends = lit && layerMode.value === "direct" && !chainTo.value && !lit.warn ? [...lit.edges].flatMap((e) => {
        const edge = s.view.edgeById.get(e);
        return edge ? [edge.sourceId, edge.targetId] : [];
    }) : [];
    const ids = selectedId.value ? [...new Set([...(lit?.beats ?? [selectedId.value]), ...ends])] : [];
    const boxes = ids.map((id) => rowBoxOf(s.layout, id)).filter((r): r is Rect => Boolean(r));
    if (boxes.length === 0) return;
    const x0 = Math.min(...boxes.map((r) => r.x)) - 24;
    const y0 = Math.min(...boxes.map((r) => r.y)) - 24;
    const x1 = Math.max(...boxes.map((r) => r.x + r.w)) + 24;
    const y1 = Math.max(...boxes.map((r) => r.y + r.h)) + 24;
    const a = availableArea(s.layout.dir);
    const z = Math.max(ZOOM.min, Math.min(1.2, (a.x1 - a.x0) / (x1 - x0), (a.y1 - a.y0) / (y1 - y0)));
    const sel = selectedId.value ? rowBoxOf(s.layout, selectedId.value) : undefined;
    const fits = (x1 - x0) * z <= a.x1 - a.x0 + 1 && (y1 - y0) * z <= a.y1 - a.y0 + 1;
    const cx = fits || !sel ? (x0 + x1) / 2 : sel.x + sel.w / 2;
    const cy = fits || !sel ? (y0 + y1) / 2 : sel.y + sel.h / 2;
    animateVp({x: (a.x0 + a.x1) / 2 - cx * z, y: (a.y0 + a.y1) / 2 - cy * z, z});
}

/** 因果链的入口：选中栏的“因果链”按下以后，再点一拍就是它（和按住 Shift 点一样）。 */
const chainPicking = ref(false);
watch(selectedId, () => (chainPicking.value = false));

/** 世界线菜单：每项写回溯自哪一拍、自己几拍（F17）。 */
const worldMenuMeta = (w: {readonly id: string; readonly parentId: string | null; readonly forkBeatId: string | null}) => {
    const own = ownBeatCount.value.get(w.id) ?? 0;
    if (!w.parentId) return bt("beats", {count: own});
    const fork = w.forkBeatId ? idx.value.beatById.get(w.forkBeatId)?.text : undefined;
    return bt("forkedBackFromBeatsOfIts", {fork: fork ?? idx.value.worldById.get(w.parentId)?.name ?? w.parentId, own});
};

// ---------------------------------------------------------------------------
// 编辑（第八段）：写入与撤销、建拍、接因果、挑一拍、开端、加进一场与拿出一场、检查里的修正
// ---------------------------------------------------------------------------
//
// 写入都是 `story-beat-model.ts` 的纯函数，经 `commitWrite` 落到状态上：
// - 被拒时状态不变，原因显示在操作的地方（那一行上面的小签，`showRefusal`），不弹窗。
// - 成功时改之前的状态连同那时的世界线、选中与视野进撤销栈；刚改过的几拍亮一下（`recent.pulse`）、全书轨上留标记（`recent.ids`，
//   到下一次写入为止）；视野按 `view`：缺省锚定（touched 的第一拍在屏幕上不动），`follow` 跟过去（挪了先后的后果、新拍落在屏外），
//   跟过去时压一条导航历史，`Alt+←` 回到改之前的地方（见 `recordFollow`）。
// - 只改字的写入（一句话、开端、普通前因的“为什么”）沿用上一份排版（`shapeSafe`），换版时不重排。
//
// 建拍先把一拍空着建进状态（草稿，不进撤销栈：排版要先知道它在哪），盖一格输入在它那一行上就地打字；回车把字写上，连同建拍算一步
// （撤销栈里记的是建之前的状态）；Esc 回到建之前（排版缓存里还有那一份，不重排）。打字时 `Tab`、`Shift+Tab`、`Ctrl+回车` 是先提交、
// 再从刚建的这一拍接着建，只用键盘一口气建一条链。

/** 刚改过的几拍：一亮（`pulse`，排版出来以后 1.5 秒退掉）与全书轨上的标记（`ids`，到下一次写入为止）。 */
const recent = shallowRef<{readonly ids: ReadonlySet<string>; readonly pulse: ReadonlySet<string>}>({ids: new Set(), pulse: new Set()});
let pulseTimer: ReturnType<typeof setTimeout> | null = null;
/** 亮一下要等那几拍挂到页面上（重排完）再计时：霜钟录重排两秒，在写入时计时的话挂上时已经退了。 */
let pulseArmed = false;
function markRecent(ids: readonly string[]) {
    const set = new Set(ids);
    recent.value = {ids: set, pulse: set};
    pulseArmed = true;
}
function armPulse() {
    if (!pulseArmed) return;
    pulseArmed = false;
    if (pulseTimer !== null) clearTimeout(pulseTimer);
    pulseTimer = setTimeout(() => {
        pulseTimer = null;
        recent.value = {ids: recent.value.ids, pulse: new Set()};
    }, 1500);
}

/** 被拒的原因：贴在那一拍上面（拍没画出来时贴在画布顶上），三秒多一点退掉；读屏念出来。 */
const refusal = shallowRef<{readonly beatId: string | null; readonly text: string; readonly token: number} | null>(null);
let refusalTimer: ReturnType<typeof setTimeout> | null = null;
function showRefusal(beatId: string | null, text: string) {
    refusal.value = {beatId, text, token: (refusal.value?.token ?? 0) + 1};
    if (refusalTimer !== null) clearTimeout(refusalTimer);
    refusalTimer = setTimeout(() => {
        refusalTimer = null;
        refusal.value = null;
    }, 3400);
}
/** 原因贴在哪（世界坐标，那一行上边的中点）；拍不在图上时为 null（贴在画布顶上）。 */
const refusalAt = computed(() => {
    const r = refusal.value;
    const s = drawing.value;
    const box = r?.beatId && s ? rowBoxOf(s.layout, r.beatId) : undefined;
    return box ? {x: box.x + box.w / 2, y: box.y} : null;
});

interface WriteOptions {
    /** 撤销栈里这一步叫什么。 */
    readonly label: string;
    /** 改完选中哪一拍（不给不变）。 */
    readonly select?: string | null;
    /** 视野：`anchor`（缺省）锚定不动，`follow` 跟过去，`none` 不管。 */
    readonly view?: "anchor" | "follow" | "none";
    /** 锚定或跟过去的那一拍（不给取 touched 的第一拍）。 */
    readonly anchorId?: string | null;
    readonly shapeSafe?: boolean;
    /** 并进上一步（接上前因以后写的“为什么”）。 */
    readonly merge?: boolean;
    /** 被拒时原因贴在哪一拍上（不给贴在选中的那一拍上）。 */
    readonly refuseAt?: string | null;
    /** 跟过去时一起放进视野的另一拍（接线的另一头）；锚定时是要放进视野的那一拍（拖动改先后挪走的那一拍，原来在屏外时压一条历史）。 */
    readonly alsoShow?: string;
    /** 撤销回到的视野（缺省是写入时的）：拖动时贴边自动平移过，撤销要回到按下时的地方。 */
    readonly viewBefore?: Viewport;
}

interface RealWriteOptions {
    readonly label: string;
    readonly select?: string | null;
    readonly view?: "anchor" | "follow" | "none";
    readonly anchorId?: string | null;
    readonly shapeSafe?: boolean;
    readonly refuseAt?: string | null;
    readonly alsoShow?: string;
    readonly viewBefore?: Viewport;
    readonly touched?: readonly string[];
    readonly compose: Parameters<PlotBeatsSharedStore["runWorldWrite"]>[0]["compose"];
    readonly prunePlacement?: Parameters<PlotBeatsSharedStore["runWorldWrite"]>[0]["prunePlacement"];
}

async function runRealWrite(o: RealWriteOptions): Promise<{readonly ok: true; readonly createdRealId?: string; readonly movedCount: number} | {readonly ok: false}> {
    if (props.readonly) {
        showRefusal(o.refuseAt === undefined ? selectedId.value : o.refuseAt, props.readonlyReason || bt("readOnlyNothingCanBeChanged"));
        return {ok: false};
    }
    const before = o.viewBefore ? {...snapshot(), vp: {...o.viewBefore}} : snapshot();
    const afterSelected = o.select === undefined ? selectedId.value : o.select;
    const anchor = o.anchorId === undefined ? (o.touched?.[0] ?? null) : o.anchorId;
    const viewKind = o.view ?? "anchor";
    const stepView: StepView | undefined = viewKind === "none" || !anchor ? undefined : {kind: viewKind, beatId: anchor, ...(o.alsoShow ? {reveal: o.alsoShow} : {}), ...(o.viewBefore ? {from: {...(animTarget ?? vp.value)}} : {})};
    const detail: EditStep = {
        label: o.label,
        touched: o.touched ?? (anchor ? [anchor] : []),
        worldId: worldId.value,
        before,
        afterSelected,
        ...(stepView ? {view: stepView} : {}),
    };
    const outcome = await store.runWorldWrite({
        label: o.label,
        origin: "causal-net",
        line: worldId.value,
        shapeSafe: o.shapeSafe === true,
        detail,
        compose: o.compose,
        ...(o.prunePlacement ? {prunePlacement: o.prunePlacement} : {}),
    });
    if (!outcome.ok) {
        showRefusal(o.refuseAt === undefined ? selectedId.value : o.refuseAt, outcome.reason);
        return {ok: false};
    }
    const createdRealId = outcome.createdId ? outcome.ids[outcome.createdId] : undefined;
    const movedIds = outcome.receipt.moved?.map((m) => m.change) ?? [];
    const touched = [...new Set([...(o.touched ?? []), ...(createdRealId ? [createdRealId] : []), ...movedIds])];
    const nextSel = o.select === undefined ? (createdRealId ?? selectedId.value) : o.select;
    if (nextSel !== selectedId.value) selectedId.value = nextSel;
    markRecent(touched);
    const resolvedAnchor = anchor ?? createdRealId ?? null;
    if (viewKind === "none" || !resolvedAnchor) {
        if (layoutKey.value === drawing.value?.key) armPulse();
        return {ok: true, ...(createdRealId ? {createdRealId} : {}), movedCount: movedIds.length};
    }
    const revealTarget = o.alsoShow ?? createdRealId;
    focusAfter(
        viewKind === "follow"
            ? {kind: "follow", beatId: resolvedAnchor, before, ...(revealTarget ? {also: revealTarget} : {})}
            : {kind: "anchor", beatId: resolvedAnchor, ...(revealTarget ? {reveal: revealTarget, before} : {})},
    );
    return {ok: true, ...(createdRealId ? {createdRealId} : {}), movedCount: movedIds.length};
}

/**
 * 写入、撤销以后视野去哪：要重排时等新的一版提交（`pendingFocus`），不重排（只改字）时现在就挪。
 */
function focusAfter(f: Focus) {
    const s = drawing.value;
    if (!s || layoutKey.value !== s.key) {
        pendingFocus = f;
        return;
    }
    const from = {...(animTarget ?? vp.value)};
    const to = clampVp(viewportFor(f, s, s, from.z), s.layout);
    const before = f.kind === "follow" || f.kind === "anchor" ? f.before : undefined;
    if (before) recordFollow(before, f, from, to, s.layout);
    if (Math.abs(to.x - from.x) > 0.5 || Math.abs(to.y - from.y) > 0.5 || Math.abs(to.z - from.z) > 0.001) animateVp(to);
    if (f.kind === "anchor" && f.focus) moveFocusSoon(f.beatId);
    armPulse();
}

/**
 * 写入以后视野跟过去了，压一条导航历史，`Alt+←` 回到改之前的地方。算不算跟过去（`stay` 是“画面没动”的视野，见 `stayViewport`）：
 * 挪了先后的后果——跟着挪了 24 像素以上（r24-ux 第 5 节第 3 条：跟过去就压，不看远近；原来按半屏算，挪 657 像素的没压，`Alt+←`
 * 回不去）；建拍——新拍在“画面没动”时整个落在可用区外（第 6 条：落在屏外才算跟过去，贴边挪几十像素放进来不算）。
 */
function recordFollow(before: HistoryEntry, focus: Focus, stay: Viewport, to: Viewport, L: BeatLayout) {
    if (Math.hypot(to.x - stay.x, to.y - stay.y) <= 24) return;
    if (focus.kind === "follow") {
        pushBack(before);
        return;
    }
    if (focus.kind !== "anchor" || !focus.reveal) return;
    const r = rowBoxOf(L, focus.reveal);
    if (!r) return;
    const a = availableArea(L.dir);
    const x0 = r.x * stay.z + stay.x;
    const y0 = r.y * stay.z + stay.y;
    const x1 = x0 + r.w * stay.z;
    const y1 = y0 + r.h * stay.z;
    if (x1 <= a.x0 || x0 >= a.x1 || y1 <= a.y0 || y0 >= a.y1) pushBack(before);
}

/**
 * 撤销：回到改之前的状态（排版缓存里还有那一份就不重排），也回到改之前的地方——那时的世界线、选中与视野。打字建拍的草稿还开着时
 * 先撤回草稿。
 */
function undo() {
    if (typing.value?.mode === "create") {
        cancelTyping();
        return;
    }
    closeEditors();
    void store.undo("causal-net");
}

function onStoreHistory(kind: "undo" | "redo", step: UndoStep) {
    if (kind === "undo") afterUndo(step);
    else afterRedo(step);
}

function dropEditors() {
    closeEditors();
    draftOverlay.value = null;
    typing.value = null;
    typingText.value = "";
}

function afterUndo(step: UndoStep) {
    if (step.origin !== "causal-net") dropEditors();
    const detail = step.detail as EditStep | undefined;
    if (detail?.touched) {
        markRecent(detail.touched.filter((id) => beatState.value.beats.some((b) => b.id === id)));
    }
    if (step.origin !== "causal-net" || !detail?.before) return;
    const b = detail.before;
    const canvasFocus = focusOnCanvas() || document.activeElement === document.body;
    restoringHistory = true;
    worldId.value = b.worldId;
    selectedId.value = b.selectedId && idx.value.beatById.has(b.selectedId) ? b.selectedId : null;
    void nextTick(() => {
        restoringHistory = false;
    });
    focusAfter({kind: "restore", vp: b.vp, dir: b.dir, beatId: selectedId.value});
    if (canvasFocus) moveFocusSoon(selectedId.value);
}

function redo() {
    if (typing.value) return;
    closeEditors();
    void store.redo("causal-net");
}

function afterRedo(step: UndoStep) {
    if (step.origin !== "causal-net") dropEditors();
    const detail = step.detail as EditStep | undefined;
    const alive = (detail?.touched ?? []).filter((id) => beatState.value.beats.some((b) => b.id === id));
    markRecent(alive);
    if (step.origin !== "causal-net" || !detail?.before) return;
    const canvasFocus = focusOnCanvas() || document.activeElement === document.body;
    const b = detail.before;
    const v = detail.view;
    const inPlace = worldId.value === b.worldId && (drawing.value?.layout.dir ?? dir.value) === b.dir;
    restoringHistory = true;
    worldId.value = b.worldId;
    selectedId.value = detail.afterSelected && idx.value.beatById.has(detail.afterSelected) ? detail.afterSelected : (alive[0] ?? null);
    void nextTick(() => {
        restoringHistory = false;
    });
    if (inPlace && v?.from) {
        stopAnimation();
        vp.value = {...v.from};
    }
    if (inPlace && v) focusAfter(v.kind === "follow" ? {kind: "follow", beatId: v.beatId, ...(v.reveal ? {also: v.reveal} : {})} : {kind: "anchor", beatId: v.beatId, ...(v.reveal ? {reveal: v.reveal} : {})});
    else focusAfter({kind: "revealFrom", vp: b.vp, dir: b.dir, beatId: alive[0] ?? selectedId.value});
    if (canvasFocus) moveFocusSoon(selectedId.value);
}

// ---- 建拍：选中一拍按 Tab、Shift+Tab、回车、Ctrl+回车；双击空白；拖连接点松在空白处 ----

type CreateHow = "effect" | "cause" | "sibling" | "scene";

/** 正在打字的那一拍：建一拍（草稿）或改一句话。 */
interface Typing {
    readonly beatId: string;
    readonly mode: "create" | "rename";
    readonly before: HistoryEntry;
    readonly from: string | null;
    readonly how: CreateHow | "free";
    readonly guess: (Rect & {readonly size: "row" | "card"}) | null;
    /** 建拍提交时要写入真实世界的元数据（草稿期间不触碰世界）。 */
    readonly createSpec?: {
        readonly relativeTo?: {readonly beatId: string; readonly direction: "after" | "before"; readonly joinScene?: boolean};
        readonly causes?: readonly string[];
        readonly effectOf?: string;
        readonly canvasPos?: BeatCanvasPos | null;
    };
}
const typing = shallowRef<Typing | null>(null);
const typingText = ref("");
const inlineRef = ref<InstanceType<typeof StoryBeatNetInline> | null>(null);
/** 上一格输入在哪（世界坐标）：连着按 Tab 建一条链时，新的一拍还没排出来，估的位置从这里往后挪。 */
let lastTypingBox: (Rect & {readonly size: "row" | "card"}) | null = null;

/** 新拍放在哪、前因后果是谁（规则见 `StoryBeatNet.md` 的“建拍”）。 */
function newBeatInput(how: CreateHow, from: Beat): NewBeat {
    const w = drawing.value?.worldId ?? worldId.value;
    const links = how === "cause" ? {effectOf: [from.id]} : how === "sibling" ? {causes: from.causes.map((c) => c.beatId)} : {causes: [from.id]};
    if (from.at === null) {
        // 规划阶段：没有先后，新拍也没有；后果放在右边一列、前因左边一列、同一个前因的放在下面
        const canvasPos: BeatCanvasPos =
            how === "cause" ? {nearBeatId: from.id, dCol: -1, dy: 0, rel: "card"} : how === "sibling" ? {nearBeatId: from.id, dCol: 0, dy: CARD.h + 28, rel: "card"} : {nearBeatId: from.id, dCol: 1, dy: 0, rel: "card"};
        return {text: "", worldId: w, placement: {kind: "free", canvasPos}, ...links};
    }
    // 有先后：紧挨着它；Tab、Shift+Tab、回车进它那一场（一场戏是连续的一段时间），Ctrl+回车不进
    const side = how === "cause" ? "before" : "after";
    return {text: "", worldId: w, placement: {kind: side, beatId: from.id, joinScene: how !== "scene"}, ...links};
}

/** 排版没出来之前输入放在哪：竖排块里是下一行（前因是这一行的位置），拍卡是右边一列、左边一列、下面。 */
function guessBox(how: CreateHow, from: Beat): (Rect & {readonly size: "row" | "card"}) | null {
    const s = drawing.value;
    const node = s ? boxOfBeat(s.layout, from.id) : undefined;
    const r = s ? rowBoxOf(s.layout, from.id) : undefined;
    if (!s || !node || !r) {
        const last = lastTypingBox;
        if (!last) return null;
        const H = (s?.layout.dir ?? dir.value) === "horizontal";
        if (last.size === "row") return how === "cause" ? last : {...last, y: last.y + SCENE_BLOCK.row};
        const step = H ? {x: CARD.w + COLUMN_GAP, y: 0} : {x: 0, y: CARD.h + COLUMN_GAP};
        if (how === "sibling") return H ? {...last, y: last.y + CARD.h + 28} : {...last, x: last.x + CARD.w + 28};
        return how === "cause" ? {...last, x: last.x - step.x, y: last.y - step.y} : {...last, x: last.x + step.x, y: last.y + step.y};
    }
    const H = s.layout.dir === "horizontal";
    if (node.rows && from.at !== null && how !== "scene") return how === "cause" ? {...r, h: SCENE_BLOCK.row, size: "row"} : {x: r.x, y: r.y + r.h, w: r.w, h: SCENE_BLOCK.row, size: "row"};
    const card = {w: CARD.w, h: CARD.h, size: "card" as const};
    if (how === "sibling") return H ? {x: node.x, y: node.y + node.h + 28, ...card} : {x: node.x + node.w + 28, y: node.y, ...card};
    if (how === "cause") return H ? {x: node.x - CARD.w - COLUMN_GAP, y: r.y, ...card} : {x: r.x, y: node.y - CARD.h - COLUMN_GAP, ...card};
    return H ? {x: node.x + node.w + COLUMN_GAP, y: r.y, ...card} : {x: r.x, y: node.y + node.h + COLUMN_GAP, ...card};
}

function beginDraft(
    res: BeatMutation & {readonly beatId?: string},
    from: string | null,
    how: CreateHow | "free",
    guess: Typing["guess"],
    createSpec?: Typing["createSpec"],
): boolean {
    if (props.readonly) {
        showRefusal(from, props.readonlyReason || bt("readOnlyCantCreateBeatsRight"));
        return false;
    }
    if (!res.ok || !res.beatId) {
        showRefusal(from, res.ok ? bt("cantCreateIt") : res.reason);
        return false;
    }
    const before = snapshot();
    if (onlySet.value) keepShown.value = new Set([...keepShown.value, res.beatId]);
    focusTarget = null;
    draftShapeSeq.value += 1;
    draftOverlay.value = res.state;
    selectedId.value = res.beatId;
    typing.value = {beatId: res.beatId, mode: "create", before, from, how, guess, ...(createSpec ? {createSpec} : {})};
    typingText.value = "";
    focusAfter(from ? {kind: "anchor", beatId: from, reveal: res.beatId, before} : {kind: "anchor", beatId: res.beatId, before});
    return true;
}

function startCreate(how: CreateHow, fromId: string) {
    if (!settleEditors()) return;
    const from = idx.value.beatById.get(fromId);
    if (!from) return;
    const input = newBeatInput(how, from);
    const createSpec: Typing["createSpec"] = {
        ...(input.placement.kind === "free"
            ? {canvasPos: input.placement.canvasPos}
            : {relativeTo: {beatId: input.placement.beatId, direction: input.placement.kind, joinScene: input.placement.joinScene}}),
        ...(input.causes && input.causes.length > 0 ? {causes: [...input.causes]} : {}),
        ...(input.effectOf && input.effectOf.length > 0 ? {effectOf: input.effectOf[0]} : {}),
    };
    beginDraft(createBeat(beatState.value, input), fromId, how, guessBox(how, from), createSpec);
}

function createFreeAt(wx: number, wy: number, causes: readonly string[]) {
    if (!settleEditors()) return;
    const s = drawing.value;
    const targetWorld = s?.worldId ?? worldId.value;
    const x = wx - CARD.w / 2;
    const y = wy - CARD.h / 2;
    const canvasPos = s ? canvasPosAt(s.layout, x, y) : null;
    const res = createBeat(beatState.value, {text: "", worldId: targetWorld, placement: {kind: "free", canvasPos}, causes: [...causes]});
    beginDraft(res, causes[0] ?? null, "free", {x, y, w: CARD.w, h: CARD.h, size: "card"}, {
        ...(causes.length > 0 ? {causes: [...causes]} : {}),
        canvasPos,
    });
}

/** 空线主按钮「建第一拍」（plot.causal-net 状态表）。 */
function createFirstBeat() {
    if (props.readonly) return;
    const res = createBeat(beatState.value, {text: "", worldId: worldId.value, placement: {kind: "free", canvasPos: null}});
    beginDraft(res, null, "free", {x: 80, y: 80, w: CARD.w, h: CARD.h, size: "card"}, {canvasPos: null});
}

/** 枢纽岛头的「记一拍」：空线上是第一拍，否则在看得见的画布正中建一拍，不接到任何拍上（与双击空白处同一条路）。 */
function recordBeat() {
    if (props.readonly) return;
    if (isEmptyLine.value || !drawing.value) {
        createFirstBeat();
        return;
    }
    const a = availableArea();
    createFreeAt(((a.x0 + a.x1) / 2 - vp.value.x) / vp.value.z, ((a.y0 + a.y1) / 2 - vp.value.y) / vp.value.z, []);
}

/** 世界坐标里一张卡的左上角 `(x, y)` 换成“在哪一拍附近”：离它最近的节点，先后轴上隔几列、横轴上离那个节点的上边（左边）多远。 */
function canvasPosAt(L: BeatLayout, x: number, y: number): BeatCanvasPos | null {
    let best: BeatNodeBox | null = null;
    let bestD = Number.POSITIVE_INFINITY;
    for (const n of L.nodes.values()) {
        const d = Math.hypot(n.x + n.w / 2 - (x + CARD.w / 2), n.y + n.h / 2 - (y + CARD.h / 2));
        if (d < bestD) {
            bestD = d;
            best = n;
        }
    }
    if (!best) return null;
    const H = L.dir === "horizontal";
    const f = H ? x : y;
    const nodeFlow = H ? best.x : best.y;
    const dCol = best.unplaced ? (f - nodeFlow) / flowPitch(L.bands) : columnAtFlow(L.bands, f) - best.col;
    return {nearBeatId: best.beatIds[0]!, dCol: Math.round(dCol * 100) / 100, dy: Math.round((H ? y : x) - (H ? best.y : best.x)), rel: "card"};
}

function startRename(beatId: string) {
    if (props.readonly || !settleEditors()) return;
    const b = idx.value.beatById.get(beatId);
    if (!b || !drawing.value?.view.byId.has(beatId)) return;
    focusTarget = null;
    if (selectedId.value !== beatId) selectBeat(beatId);
    land({kind: "beat", beatId, mode: "reveal"});
    typing.value = {beatId, mode: "rename", before: snapshot(), from: beatId, how: "free", guess: null};
    typingText.value = b.text;
}

async function commitTyping(next?: CreateHow, focus = true) {
    const t = typing.value;
    if (!t) return;
    const text = typingText.value.trim();
    if (t.mode === "rename") {
        typing.value = null;
        if (text && text !== idx.value.beatById.get(t.beatId)?.text) {
            await runRealWrite({
                label: bt("editSentence"),
                shapeSafe: true,
                view: "none",
                refuseAt: t.beatId,
                touched: [t.beatId],
                compose: (ctx) => composeSetBeatText(ctx, t.beatId, text),
            });
        }
        if (next) startCreate(next, t.beatId);
        else if (focus) moveFocusSoon(t.beatId);
        return;
    }
    if (!text) {
        cancelTyping(focus);
        return;
    }
    const spec = t.createSpec;
    lastTypingBox = typingBox.value;
    typing.value = null;

    const outcome = await runRealWrite({
        label: bt("createABeat"),
        select: null,
        view: "anchor",
        anchorId: t.from ?? null,
        refuseAt: t.from ?? null,
        touched: t.how === "cause" && t.from ? [t.from] : [],
        compose: (ctx) => {
            const built = composeCreateBeat(ctx, {
                text,
                ...(spec?.relativeTo ? {relativeTo: spec.relativeTo} : {}),
                ...(spec?.causes && spec.causes.length > 0 ? {causedBy: spec.causes.map((change) => ({change}))} : {}),
            });
            if (!built.ok || !built.createdId || !spec?.effectOf) return built;
            const effectStored = ctx.view.object({kind: "change", id: spec.effectOf}) as {readonly causedBy?: readonly {readonly change: string; readonly note?: string}[]} | undefined;
            if (!effectStored) return built;
            const nextCausedBy = [...(effectStored.causedBy ?? []), {change: built.createdId}];
            return {
                ...built,
                puts: [
                    ...built.puts,
                    {ref: {kind: "change", id: spec.effectOf}, after: {...effectStored, causedBy: nextCausedBy}},
                ],
            };
        },
    });
    if (!outcome.ok) {
        // 被拒时留在草稿并显示原因，作者改好再提交（plot.causal-net 输出 17）
        typing.value = t;
        typingText.value = text;
        return;
    }
    draftOverlay.value = null;
    const realId = outcome.createdRealId;
    if (realId) {
        if (keepShown.value.has(t.beatId)) {
            keepShown.value = new Set([...keepShown.value].filter((id) => id !== t.beatId).concat(realId));
        }
        if (spec?.canvasPos) {
            const line = worldId.value;
            const pos = spec.canvasPos;
            const snap = store.snapshot.value;
            if (snap) {
                const prevLine = linePlacementOf(snap.placement, line);
                await store.runPlacementWrite({
                    label: bt("placeTheNewBeat"),
                    origin: "causal-net",
                    mutate: (cur) => ({
                        shape: 1,
                        lines: {
                            ...cur.lines,
                            [line]: {
                                crossOrder: prevLine.crossOrder,
                                freePositions: {...prevLine.freePositions, [realId]: pos},
                            },
                        },
                    }),
                });
            }
        }
        selectedId.value = realId;
        if (next) startCreate(next, realId);
        else if (focus) moveFocusSoon(realId);
    }
}

function cancelTyping(focus = true) {
    const t = typing.value;
    if (!t) return;
    typing.value = null;
    if (t.mode === "create") {
        if (keepShown.value.has(t.beatId)) keepShown.value = new Set([...keepShown.value].filter((id) => id !== t.beatId));
        draftOverlay.value = null;
        selectedId.value = t.before.selectedId;
        focusAfter({kind: "restore", vp: t.before.vp, dir: t.before.dir, beatId: t.before.selectedId});
        if (focus) moveFocusSoon(t.before.selectedId);
        return;
    }
    if (focus) moveFocusSoon(t.beatId);
}

/** 输入失焦：切到别的窗口不算；焦点到了页面别处时有字就提交、空着就撤回，焦点不拽回来。 */
function onTypingBlur() {
    setTimeout(() => {
        if (!typing.value || !document.hasFocus()) return;
        if (rootRef.value?.querySelector("[data-bn-typing]")?.contains(document.activeElement)) return;
        if (typingText.value.trim()) commitTyping(undefined, false);
        else cancelTyping(false);
    }, 0);
}

/** 输入盖在哪（世界坐标）：那一拍排出来了就是它那一行（拍卡），还没排出来时是估的位置。 */
const typingBox = computed<(Rect & {readonly size: "row" | "card"}) | null>(() => {
    const t = typing.value;
    const s = drawing.value;
    if (!t || !s) return null;
    const node = boxOfBeat(s.layout, t.beatId);
    const r = rowBoxOf(s.layout, t.beatId);
    if (node && r && s.view.byId.has(t.beatId)) return {x: r.x, y: r.y, w: r.w, h: r.h, size: node.rows ? "row" : "card"};
    return t.guess;
});
const typingMeta = computed(() => {
    const t = typing.value;
    if (!t) return "";
    if (t.mode === "rename") return bt("editSentence");
    const from = t.from ? bt("quoted", {value: beatTextOf(t.from)}) : "";
    switch (t.how) {
        case "effect":
            return bt("effectOf", {from});
        case "cause":
            return bt("causeOf", {from});
        case "sibling":
            return from ? bt("sameCauseAs", {from}) : bt("newBeat");
        case "scene":
            return bt("effectOfNewScene", {from});
        default:
            return from ? bt("effectOfNoOrderYet", {from}) : bt("noOrder");
    }
});

// ---- 接因果：拖连接点、挑一拍（L、Shift+L）、“为什么” ----

/** 一拍的连接点（世界坐标）：出线在右边、进线在左边，竖排块里在那一行第一行字的高度（和线头同一个高度）。 */
function portOf(L: BeatLayout, id: string, side: "in" | "out"): {readonly x: number; readonly y: number} | null {
    const node = boxOfBeat(L, id);
    const r = rowBoxOf(L, id);
    if (!node || !r) return null;
    const row = node.rows?.find((x) => x.beatId === id);
    return {x: side === "out" ? r.x + r.w : r.x, y: row ? node.y + sceneRowPortY(row.index) : r.y + r.h / 2};
}

/** 指针在连接点上（离开那一行到圆点上时那一行的悬停没了，靠它留着）。 */
const portHover = ref<string | null>(null);
/** 拖连接点：从哪一拍、指针在世界坐标里的哪里、指针下是哪一拍。`pointerId` 为 -1 是 Lab 场景摆出来的样子（不跟指针）。 */
const linkDrag = shallowRef<{readonly from: string; readonly pointerId: number; readonly x: number; readonly y: number; readonly cx: number; readonly cy: number; readonly over: string | null; readonly moved: boolean} | null>(null);
/** 拖的是哪一拍（单拿出来：指针每动一下 linkDrag 都换，判断能不能接的那一份只跟着起点算一次）。 */
const linkDragFrom = ref<string | null>(null);
const dragCheck = computed(() => (linkDragFrom.value ? linkChecker(beatState.value, linkDragFrom.value, "effect") : null));

/** 悬停的那一拍与选中的那一拍右边各一个连接点；拖着时只留起点那一个；打字、挑一拍、写为什么时不出。 */
const ports = computed(() => {
    const s = drawing.value;
    if (!s || typing.value || pick.value || whyEdit.value) return [];
    const d = linkDrag.value;
    const ids = d ? [d.from] : [...new Set([portHover.value, hoveredBeat.value, selectedId.value].filter((x): x is string => Boolean(x)))];
    const out: {readonly beatId: string; readonly x: number; readonly y: number; readonly active: boolean}[] = [];
    for (const id of ids) {
        if (!s.view.byId.has(id)) continue;
        const p = portOf(s.layout, id, "out");
        if (p) out.push({beatId: id, x: p.x, y: p.y, active: Boolean(d) || id === portHover.value});
    }
    return out;
});

/** 世界坐标里指针下的那一拍（块里按行分；在标题条上算第一行）。 */
function hitBeatAt(wx: number, wy: number): string | null {
    for (const n of visibleNodes.value) {
        if (wx < n.x - 4 || wx > n.x + n.w + 4 || wy < n.y - 4 || wy > n.y + n.h + 4) continue;
        if (!n.rows) return n.id;
        let row = n.rows[0]!;
        for (const r of n.rows) if (wy >= r.y) row = r;
        return row.beatId;
    }
    return null;
}

function toWorld(cx: number, cy: number): {x: number; y: number; sx: number; sy: number} {
    const rect = canvasRef.value?.getBoundingClientRect();
    const sx = cx - (rect?.left ?? 0);
    const sy = cy - (rect?.top ?? 0);
    return {x: (sx - vp.value.x) / vp.value.z, y: (sy - vp.value.y) / vp.value.z, sx, sy};
}

function onPortDown(beatId: string, ev: PointerEvent) {
    if (ev.button !== 0) return;
    ev.preventDefault();
    ev.stopPropagation();
    if (!settleEditors()) return;
    const w = toWorld(ev.clientX, ev.clientY);
    stopAnimation();
    closePeek();
    hoveredEdge.value = null;
    linkDragFrom.value = beatId;
    linkDrag.value = {from: beatId, pointerId: ev.pointerId, x: w.x, y: w.y, cx: ev.clientX, cy: ev.clientY, over: null, moved: false};
    canvasRef.value?.setPointerCapture(ev.pointerId);
}

/** 指针动了：更新线头与指针下那一拍；贴近可用区的边时自动平移（`autopan`）。 */
function updateLinkDrag(cx: number, cy: number) {
    const d = linkDrag.value;
    if (!d) return;
    const w = toWorld(cx, cy);
    const moved = d.moved || Math.hypot(cx - d.cx, cy - d.cy) > 4;
    const over = hitBeatAt(w.x, w.y);
    linkDrag.value = {...d, x: w.x, y: w.y, cx, cy, moved, over: over === d.from ? null : over};
    if (autopanFrame === null) autopanFrame = requestAnimationFrame(autopanStep);
}

let autopanFrame: number | null = null;
/** 拖着线头贴近可用区的边：视野往那边走，越贴越快（48 像素以内开始，最快一帧 18 像素）；指针不动时线头跟着世界走。 */
function autopanStep() {
    autopanFrame = null;
    const d = linkDrag.value;
    const rect = canvasRef.value?.getBoundingClientRect();
    if (!d || !rect || d.pointerId < 0) return;
    const a = availableArea();
    const sx = d.cx - rect.left;
    const sy = d.cy - rect.top;
    const EDGE = 48;
    const MAX = 18;
    const speed = (dist: number) => (dist < EDGE ? MAX * Math.min(1.5, 1 - dist / EDGE) : 0);
    const vx = speed(sx - a.x0) - speed(a.x1 - sx);
    const vy = speed(sy - a.y0) - speed(a.y1 - sy);
    if (Math.abs(vx) < 0.01 && Math.abs(vy) < 0.01) return;
    vp.value = clampVp({x: vp.value.x + vx, y: vp.value.y + vy, z: vp.value.z});
    const w = toWorld(d.cx, d.cy);
    const over = hitBeatAt(w.x, w.y);
    linkDrag.value = {...d, x: w.x, y: w.y, over: over === d.from ? null : over};
    autopanFrame = requestAnimationFrame(autopanStep);
}

function stopLinkDrag() {
    const d = linkDrag.value;
    linkDrag.value = null;
    linkDragFrom.value = null;
    if (autopanFrame !== null) cancelAnimationFrame(autopanFrame);
    autopanFrame = null;
    if (d && d.pointerId >= 0 && canvasRef.value?.hasPointerCapture(d.pointerId)) canvasRef.value.releasePointerCapture(d.pointerId);
}

/** 松手：落在一拍上是接成它的前因（接不了就在那里写原因）；拖了一段落在空白处是在那里建一拍、接成它的前因；没拖开是放下。 */
function finishLinkDrag(cancelled: boolean) {
    const d = linkDrag.value;
    const check = dragCheck.value;
    stopLinkDrag();
    if (!d || cancelled || !d.moved) return;
    if (d.over) {
        const c = check?.(d.over);
        if (!c) return;
        if (c.reason) {
            showRefusal(d.over, c.reason);
            return;
        }
        connectAndAskWhy(d.from, d.over, d.from);
        return;
    }
    const a = availableArea();
    const s = toWorld(d.cx, d.cy);
    const start = portOf(drawing.value!.layout, d.from, "out");
    const far = start ? Math.hypot(s.x - start.x, s.y - start.y) * vp.value.z > 60 : false;
    if (far && s.sx > a.x0 && s.sx < a.x1 && s.sy > a.y0 && s.sy < a.y1) createFreeAt(s.x, s.y, [d.from]);
}

/**
 * 接一条前因（拖连接点、挑一拍、检查里的修正都走这里）：接上以后原地出一行“为什么”（可填可跳过，填了并进这一步）。前因排在后果
 * 后面时照硬规则把后果连同下游挪到前因之后，视野跟着后果过去；不挪时画面不动。`keep` 是接完选中的那一拍。
 */
async function connectAndAskWhy(causeId: string, effectId: string, keep: string) {
    const outcome = await runRealWrite({
        label: bt("connectCause"),
        select: keep,
        view: "follow",
        anchorId: effectId,
        refuseAt: effectId,
        alsoShow: causeId,
        touched: [causeId, effectId],
        compose: (ctx, previewer) => composeAddCause(ctx, {effectId, causeId}, previewer),
    });
    if (!outcome.ok) return;
    whyEdit.value = {causeId, effectId, merge: true};
    whyText.value = "";
}

/** 挑一拍：选中一拍按 `L`（接前因）、`Shift+L`（接后果），或“加进一场…”（挑一行，接在它后面）。查找框换成挑一拍的样子。 */
type PickKind = "cause" | "effect" | "scene" | "after" | "before" | "same";
const PICK_LABEL: Readonly<Record<PickKind, string>> = {get cause() { return bt("connectCause"); }, get effect() { return bt("connectEffect2"); }, get scene() { return bt("addToAScene"); }, get after() { return bt("placeItAfterWhichBeat2"); }, get before() { return bt("placeItBeforeWhichBeat2"); }, get same() { return bt("simultaneousWithWhichBeat"); }};
const PICK_ICON: Readonly<Record<PickKind, string>> = {cause: "i-lucide-corner-down-right", effect: "i-lucide-corner-down-left", scene: "i-lucide-group", after: "i-lucide-arrow-right", before: "i-lucide-arrow-left", same: "i-lucide-equal"};
const isOrderPick = (k: PickKind): k is "after" | "before" | "same" => k === "after" || k === "before" || k === "same";
/** 挑一拍：对着哪一拍挑什么；`where` 是输入框在哪（顶栏的查找框，或编辑窗口里那一栏，第九段）。 */
const pick = shallowRef<{readonly kind: PickKind; readonly beatId: string; readonly where: "find" | "edit"} | null>(null);
const pickText = ref("");
const pickActive = ref<string | null>(null);

/** 这一次挑一拍的判断（下游、上游只走一遍；加进一场逐个看 `sceneJoinRefusal`）。 */
const pickCheck = computed<((id: string) => LinkCheck) | null>(() => {
    const p = pick.value;
    if (!p) return null;
    if (isOrderPick(p.kind)) {
        // 先后一栏（第九段）：前因后果与上下游只取一次，逐个候选判断（同 placeBeat）
        const check = placeChecker(beatState.value, p.beatId, worldId.value);
        const kind = p.kind;
        return (id) => ({reason: check(kind, id).reason, moves: 0});
    }
    if (p.kind !== "scene") return linkChecker(beatState.value, p.beatId, p.kind);
    const I = idx.value;
    const beat = I.beatById.get(p.beatId);
    return (id) => {
        const other = I.beatById.get(id);
        return {reason: !beat || !other ? bt("theBeatNoLongerExists") : sceneJoinRefusal(I, beat, other), moves: 0};
    };
});

interface PickCandidate {
    readonly id: string;
    readonly text: string;
    readonly meta: string;
    readonly reason: string | null;
}

/**
 * 候选：打了字按查找的全文匹配（一句话、描述、场名、地点、人物、标签），没打字时列这一拍附近的（前因往前找、后果往后找，加进一场
 * 两边都找）。能接的在前，按离这一拍的远近（前因在前面的、后果在后面的先列）；接不了的在后，灰着写原因。最多 40 条。
 */
/** 挑一拍的全部候选：能接的按离这一拍的远近排，接不了的另一组（带原因）。 */
const pickAll = computed<{readonly ok: readonly PickCandidate[]; readonly no: readonly PickCandidate[]}>(() => {
    const p = pick.value;
    const check = pickCheck.value;
    if (!p || !check) return {ok: [], no: []};
    const index = findIndex.value;
    const text = pickText.value.trim();
    const at = index.orderOf.get(p.beatId) ?? 0;
    let ids: readonly string[];
    if (text) ids = matchFind(index, {chips: [], text, allOf: []}).ids;
    else {
        const before = index.order.slice(Math.max(0, at - 16), at).reverse();
        const after = index.order.slice(at + 1, at + 17);
        ids = p.kind === "cause" ? before : p.kind === "effect" ? after : before.flatMap((id, i) => [id, ...(after[i] ? [after[i]!] : [])]);
    }
    if (p.kind === "scene") ids = ids.filter((id) => Boolean(idx.value.beatById.get(id)?.sceneId));
    const dist = (id: string) => {
        const d = (index.orderOf.get(id) ?? 0) - at;
        const wrong = p.kind === "cause" ? d > 0 : p.kind === "effect" ? d < 0 : false;
        return Math.abs(d) + (wrong ? 1e6 : 0);
    };
    const list = ids.filter((id) => id !== p.beatId).map((id): PickCandidate & {readonly d: number} => {
        const c = check(id);
        return {id, text: beatTextOf(id), meta: pickMeta(id, c), reason: c.reason, d: dist(id)};
    });
    return {ok: list.filter((c) => !c.reason).sort((a, b) => a.d - b.d), no: list.filter((c) => c.reason)};
});
/**
 * 列出来的候选：最多 40 条，接不了的至少留 8 条的位置——打一个人名能接的常有四五十拍，全给能接的会把灰着的整组挤掉，看不出想接的
 * 那一拍为什么不在（r24i 走查：打“星瑾”只见能接的）。
 */
const PICK_SHOWN = 40;
const PICK_NO_SHOWN = 8;
const pickCandidates = computed<PickCandidate[]>(() => {
    const {ok, no} = pickAll.value;
    const noShown = no.slice(0, Math.max(PICK_NO_SHOWN, PICK_SHOWN - ok.length));
    return [...ok.slice(0, PICK_SHOWN - noShown.length), ...noShown];
});
function pickMeta(id: string, c: LinkCheck): string {
    if (c.reason) return c.reason;
    const b = idx.value.beatById.get(id);
    const parts = [b ? sceneTitleOf(b) : "", timeOf(id)?.label ?? "", c.moves > 0 ? bt("connectingMovesBeats", {count: c.moves}) : ""].filter(Boolean);
    return parts.join(" · ") || (b?.at === null ? bt("noOrder") : bt("notInAScene"));
}
/** 打了字时图上标出能接的候选（和查找命中同一个样子）；没打字时不标。 */
const pickHitSet = computed(() => (pick.value && pickText.value.trim() ? new Set(pickAll.value.ok.map((c) => c.id)) : null));
watch(pickCandidates, (list) => {
    const ok = list.filter((c) => !c.reason);
    if (pickActive.value && ok.some((c) => c.id === pickActive.value)) return;
    pickActive.value = ok[0]?.id ?? null;
});

const pickView = computed<FindPick | null>(() => {
    const p = pick.value;
    if (!p) return null;
    const list = pickCandidates.value;
    const ok = list.filter((c) => !c.reason);
    const no = list.filter((c) => c.reason);
    const groups: SuggestionMenuGroup[] = [];
    if (ok.length > 0) groups.push({id: "ok", items: ok.map((c) => ({id: c.id, label: c.text, hint: c.meta}))});
    if (no.length > 0) groups.push({id: "no", label: isOrderPick(p.kind) ? bt("cantGoHere") : bt("cantConnect"), items: no.map((c) => ({id: c.id, label: c.text, hint: c.reason ?? "", disabled: true}))});
    // 编辑窗口里挑的：窗口就是那一拍的，芯片不再写它；“先后”一栏数的是能放的
    const inEdit = p.where === "edit";
    return {label: PICK_LABEL[p.kind], icon: PICK_ICON[p.kind], target: inEdit ? "" : beatTextOf(p.beatId), text: pickText.value, groups, activeId: pickActive.value, count: pickAll.value.ok.length, ...(isOrderPick(p.kind) ? {unit: bt("canGoHere")} : {})};
});

function startPick(kind: PickKind, beatId: string, where: "find" | "edit" = "find") {
    if (!settleEditors()) return;
    if (!idx.value.beatById.has(beatId)) return;
    if (selectedId.value !== beatId) selectBeat(beatId);
    pick.value = {kind, beatId, where: where === "edit" && editOpen.value ? "edit" : "find"};
    pickText.value = "";
    pickActive.value = null;
    void nextTick(() => (pick.value?.where === "edit" ? editFindRef.value?.focus() : findRef.value?.focus()));
}
function endPick(returnFocus = true) {
    const p = pick.value;
    pick.value = null;
    pickText.value = "";
    pickActive.value = null;
    if (returnFocus && p) {
        if (p.where === "edit" && editOpen.value) focusEditField(p.kind);
        else moveFocusSoon(p.beatId);
    }
}
/** 编辑窗口里那一栏的第一个按钮拿焦点（挑完、不挑了以后回到窗口里，不跳到画布上）。 */
function focusEditField(kind: PickKind) {
    const field = kind === "cause" || kind === "effect" || kind === "scene" ? kind : "order";
    void nextTick(() => document.querySelector<HTMLElement>(`[data-bn-edit] [data-edit-field="${field}"] button`)?.focus());
}
function onPickMove(d: 1 | -1) {
    const ok = pickCandidates.value.filter((c) => !c.reason);
    if (ok.length === 0) return;
    const i = ok.findIndex((c) => c.id === pickActive.value);
    pickActive.value = ok[i < 0 ? (d > 0 ? 0 : ok.length - 1) : (i + d + ok.length) % ok.length]!.id;
}
/** 挑中一拍：接上（加进一场是进那一场、排在那一行后面），不是跳过去。接不了的不接，原因写在那一拍上。 */
async function choosePick(id: string | null) {
    const p = pick.value;
    if (!p || !id) return;
    const c = pickCheck.value?.(id);
    if (!c) return;
    if (c.reason) {
        showRefusal(id, c.reason);
        return;
    }
    endPick(false);
    const back = () => (p.where === "edit" && editOpen.value ? focusEditField(p.kind) : moveFocusSoon(p.beatId));
    if (p.kind === "scene") {
        const targetScene = idx.value.beatById.get(id)?.sceneId;
        if (!targetScene) return;
        const outcome = await runRealWrite({
            label: bt("addToAScene"),
            select: p.beatId,
            view: "follow",
            anchorId: p.beatId,
            refuseAt: p.beatId,
            alsoShow: id,
            touched: [p.beatId, id],
            compose: (ctx, previewer) => composeAddToScene(ctx, {beatId: p.beatId, sceneId: targetScene, position: {after: id}}, previewer),
        });
        if (outcome.ok) back();
        return;
    }
    if (isOrderPick(p.kind)) {
        const orderKind = p.kind;
        const outcome = await runRealWrite({
            label: orderKind === "same" ? bt("makeSimultaneous") : bt("changeOrder"),
            select: p.beatId,
            view: "follow",
            anchorId: p.beatId,
            alsoShow: id,
            refuseAt: p.beatId,
            touched: [p.beatId, id],
            compose: (ctx) =>
                orderKind === "same"
                    ? composeSetSimultaneous(ctx, p.beatId, id)
                    : composeReorderBeat(ctx, p.beatId, orderKind === "after" ? {kind: "after", beatId: id} : {kind: "before", beatId: id}),
        });
        if (outcome.ok) back();
        return;
    }
    if (p.where === "edit") {
        const [causeId, effectId] = p.kind === "cause" ? [id, p.beatId] : [p.beatId, id];
        const outcome = await runRealWrite({
            label: bt("connectCause"),
            select: p.beatId,
            view: "follow",
            anchorId: effectId,
            refuseAt: effectId,
            alsoShow: causeId,
            touched: [causeId, effectId],
            compose: (ctx, previewer) => composeAddCause(ctx, {effectId, causeId}, previewer),
        });
        if (outcome.ok) back();
        return;
    }
    if (p.kind === "cause") void connectAndAskWhy(id, p.beatId, p.beatId);
    else void connectAndAskWhy(p.beatId, id, p.beatId);
}

/** 挑一拍与拖连接点时指针下的那一拍：描一圈（能接强调色、接不了警示色），接不了写原因、要挪先后写挪几拍。 */
const targetHint = computed(() => {
    const s = drawing.value;
    const d = linkDrag.value;
    const id = d ? d.over : pick.value ? hoveredBeat.value : null;
    if (!s || !id || (pick.value && id === pick.value.beatId)) return null;
    const box = rowBoxOf(s.layout, id);
    const check = d ? dragCheck.value?.(id) : pickCheck.value?.(id);
    if (!box || !check) return null;
    const label = check.reason ?? (check.moves > 0 ? bt("connectingMovesBeats", {count: check.moves}) : "");
    return {id, box, ok: !check.reason, label};
});

/** 拖连接点时从起点到指针（停在能接的那一拍上时接到它的进线那一头）、挑一拍时从当前那一条到这一拍的预览线。 */
const linkPreview = computed(() => {
    const s = drawing.value;
    if (!s) return null;
    const curve = (a: {x: number; y: number}, b: {x: number; y: number}) => {
        const k = Math.max(36, Math.abs(b.x - a.x) / 2);
        return `M ${a.x} ${a.y} C ${a.x + k} ${a.y}, ${b.x - k} ${b.y}, ${b.x} ${b.y}`;
    };
    const d = linkDrag.value;
    if (d) {
        const a = portOf(s.layout, d.from, "out");
        if (!a) return null;
        const h = targetHint.value;
        const b = h?.ok ? portOf(s.layout, h.id, "in") : null;
        return {d: curve(a, b ?? {x: d.x, y: d.y}), ok: !h || h.ok};
    }
    const p = pick.value;
    const act = pickActive.value;
    if (!p || !act || p.kind === "scene" || isOrderPick(p.kind)) return null;
    const [c, e] = p.kind === "cause" ? [act, p.beatId] : [p.beatId, act];
    const a = portOf(s.layout, c, "out");
    const b = portOf(s.layout, e, "in");
    return a && b ? {d: curve(a, b), ok: true} : null;
});

// ---- 为什么：接上以后原地一行，右键一条线、“这一拍”页签、点线上的“为什么”也能改 ----

const whyEdit = shallowRef<{readonly causeId: string; readonly effectId: string; readonly merge: boolean} | null>(null);
const whyText = ref("");
/** 打“为什么”那一格的大小（世界坐标），与 .bn-whyedit 一致。 */
const WHY_EDIT = {w: 220, h: 26} as const;
/**
 * “为什么”那一格放在哪（世界坐标，格子的中心）：先在那条线上找一处整格不压卡的地方，离线的中点越近越好（和线上的“为什么”同一套
 * 挑法）；两拍挨着、线太短放不下时，放到后果那一块的上沿或前因那一块的下沿；都压卡才退回线的中点。线没画出来时在后果那一行的左边。
 */
const whyAt = computed(() => {
    const w = whyEdit.value;
    const s = drawing.value;
    if (!w || !s) return null;
    const id = beatEdgeId(w.causeId, w.effectId);
    const path = [...s.layout.edges, ...s.layout.longEdges].find((e) => e.members.some((m) => m.id === id));
    if (!path) {
        const r = rowBoxOf(s.layout, w.effectId);
        return r ? {x: r.x - WHY_EDIT.w / 2 - 8, y: portOf(s.layout, w.effectId, "in")?.y ?? r.y + r.h / 2} : null;
    }
    const boxes: Rect[] = [...s.layout.nodes.values(), ...s.layout.refs];
    const free = (c: {x: number; y: number}) => {
        const r = {x: c.x - WHY_EDIT.w / 2 - 4, y: c.y - WHY_EDIT.h / 2 - 2, w: WHY_EDIT.w + 8, h: WHY_EDIT.h + 4};
        return !boxes.some((b) => r.x < b.x + b.w && b.x < r.x + r.w && r.y < b.y + b.h && b.y < r.y + r.h);
    };
    const near = (a: {x: number; y: number}, b: {x: number; y: number}) => Math.hypot(a.x - path.mid.x, a.y - path.mid.y) - Math.hypot(b.x - path.mid.x, b.y - path.mid.y);
    const onLine: {x: number; y: number}[] = [];
    for (const g of path.segs) {
        if (g.k !== "L") continue;
        for (const t of [0.5, 0.3, 0.7, 0.15, 0.85]) onLine.push({x: g.a.x + (g.b.x - g.a.x) * t, y: g.a.y + (g.b.y - g.a.y) * t});
    }
    const hit = onLine.sort(near).find(free);
    if (hit) return hit;
    const beside: {x: number; y: number}[] = [];
    const eb = boxOfBeat(s.layout, w.effectId);
    const cb = boxOfBeat(s.layout, w.causeId);
    if (eb) beside.push({x: eb.x + eb.w / 2, y: eb.y - WHY_EDIT.h / 2 - 8});
    if (cb) beside.push({x: cb.x + cb.w / 2, y: cb.y + cb.h + WHY_EDIT.h / 2 + 8});
    if (eb) beside.push({x: eb.x + eb.w / 2, y: eb.y + eb.h + WHY_EDIT.h / 2 + 8});
    if (cb) beside.push({x: cb.x + cb.w / 2, y: cb.y - WHY_EDIT.h / 2 - 8});
    return beside.find(free) ?? path.mid;
});
function openWhy(causeId: string, effectId: string) {
    if (!settleEditors()) return;
    const note = idx.value.beatById.get(effectId)?.causes.find((c) => c.beatId === causeId)?.note ?? "";
    whyEdit.value = {causeId, effectId, merge: false};
    whyText.value = note;
    land({kind: "beat", beatId: effectId, mode: "reveal"});
}
/** 只改字的“为什么”不重排；远距前因、跨世界线的前因画成引用节点，有没有“为什么”节点高矮不同，要重排。 */
function noteShapeSafe(causeId: string, effectId: string): boolean {
    const id = beatEdgeId(causeId, effectId);
    if (spec.value.longEdges.some((e) => e.members.some((m) => m.id === id))) return false;
    return !view.value.crossRefs.get(effectId)?.some((r) => r.beatId === causeId);
}
function commitWhy() {
    const w = whyEdit.value;
    if (!w) return;
    whyEdit.value = null;
    const text = whyText.value.trim();
    const cur = idx.value.beatById.get(w.effectId)?.causes.find((c) => c.beatId === w.causeId)?.note ?? "";
    if (text !== cur) {
        void runRealWrite({
            label: bt("writeTheReason"),
            shapeSafe: noteShapeSafe(w.causeId, w.effectId),
            view: "none",
            refuseAt: w.effectId,
            touched: [w.causeId, w.effectId],
            compose: (ctx) => composeSetCauseNote(ctx, w.effectId, w.causeId, text || null),
        });
    }
    moveFocusSoon(selectedId.value);
}
function skipWhy() {
    whyEdit.value = null;
    moveFocusSoon(selectedId.value);
}

/** 解除一条前因：画面不动，两头亮一下。 */
function unlink(causeId: string, effectId: string) {
    closeEditors();
    void runRealWrite({
        label: bt("disconnectCause"),
        view: "anchor",
        anchorId: selectedId.value === causeId ? causeId : effectId,
        refuseAt: effectId,
        touched: [causeId, effectId],
        compose: (ctx) => composeRemoveCause(ctx, effectId, causeId),
    });
}

// ---- 开端、场、删 ----

function toggleOpening(beatId: string) {
    const b = idx.value.beatById.get(beatId);
    if (!b) return;
    void runRealWrite({
        label: b.opening ? bt("unmarkOpening") : bt("markOpening"),
        shapeSafe: true,
        view: "none",
        refuseAt: beatId,
        touched: [beatId],
        compose: (ctx) => composeSetBeatFlags(ctx, beatId, {opening: !b.opening}),
    });
}
async function takeOut(beatId: string): Promise<boolean> {
    closeEditors();
    const b = idx.value.beatById.get(beatId);
    const sceneId = b?.sceneId ?? null;
    const peers = sceneId ? (idx.value.beatsByScene.get(sceneId) ?? []).filter((x) => x.id !== beatId) : [];
    const rest = peers.find((x) => x.at !== null);
    const outcome = await runRealWrite({
        label: bt("takeOutOfScene"),
        select: beatId,
        view: "anchor",
        anchorId: rest?.id ?? beatId,
        alsoShow: beatId,
        refuseAt: beatId,
        touched: [beatId],
        compose: (ctx) => composeRemoveFromScene(ctx, beatId),
        prunePlacement: (ok) => ({
            removeBeatIds: [beatId],
            ...(ok.receipt.dissolvedScenes && ok.receipt.dissolvedScenes.length > 0 ? {removeSceneIds: [...ok.receipt.dissolvedScenes]} : {}),
        }),
    });
    if (outcome.ok) {
        for (const peer of peers) store.dismissJoinPair(beatId, peer.id);
    }
    return outcome.ok;
}
/** 删一拍：删完选中它旁边的一拍（同一场的上一行或下一行、前因、后果），焦点跟过去，不丢到 body 上。 */
async function deleteBeatNow(beatId: string) {
    closeEditors();
    const s = drawing.value;
    const node = s ? boxOfBeat(s.layout, beatId) : undefined;
    const i = node?.rows ? node.beatIds.indexOf(beatId) : -1;
    const sibling = node?.rows && i >= 0 ? (node.beatIds[i - 1] ?? node.beatIds[i + 1] ?? null) : null;
    const neighbor = sibling ?? s?.view.inEdges.get(beatId)?.[0]?.sourceId ?? s?.view.outEdges.get(beatId)?.[0]?.targetId ?? null;
    const outcome = await runRealWrite({
        label: bt("deleteABeat"),
        select: neighbor,
        view: neighbor ? "anchor" : "none",
        anchorId: neighbor,
        refuseAt: beatId,
        touched: [beatId, ...(neighbor ? [neighbor] : [])],
        compose: (ctx) => composeDeleteBeat(ctx, beatId),
        prunePlacement: (ok) => ({
            removeBeatIds: [beatId],
            ...(ok.receipt.dissolvedScenes && ok.receipt.dissolvedScenes.length > 0 ? {removeSceneIds: [...ok.receipt.dissolvedScenes]} : {}),
        }),
    });
    if (outcome.ok) moveFocusSoon(neighbor);
}

/** 打字、挑一拍、写为什么、拖连接点、菜单与修正的小窗：要开新的编辑前先把手上的收掉（打字有字就提交）。 */
function settleEditors(): boolean {
    if (typing.value) commitTyping(undefined, false);
    if (whyEdit.value) commitWhy();
    if (pick.value) endPick(false);
    if (linkDrag.value) stopLinkDrag();
    if (beatDrag.value && !beatDrag.value.active) beatDrag.value = null;
    ctxMenu.value = null;
    fixPop.value = null;
    return true;
}
/** 撤销、重做前：不提交，直接收掉。 */
function closeEditors() {
    whyEdit.value = null;
    if (pick.value) endPick(false);
    if (linkDrag.value) stopLinkDrag();
    if (beatDrag.value?.active && !beatDrag.value.settling) finishBeatDrag(true);
    ctxMenu.value = null;
    fixPop.value = null;
}

// ---- 菜单：右键一拍、一条线、空白处；选中栏的“编辑” ----

interface MenuEntry {
    readonly id: string;
    readonly label: string;
    readonly shortcut?: string;
    readonly iconClass?: string;
    readonly tone?: "neutral" | "danger";
    readonly disabled?: boolean;
    readonly title?: string;
    readonly separator?: boolean;
    readonly children?: readonly MenuEntry[];
}

/** 一拍的编辑菜单：右键与选中栏的“编辑”同一份（项写快捷键，熟练手看一眼就记住）。 */
function beatMenuEntries(beatId: string): MenuEntry[] {
    const b = idx.value.beatById.get(beatId);
    if (!b) return [];
    const scene = b.sceneId ? idx.value.sceneById.get(b.sceneId) : undefined;
    const fork = beatState.value.worlds.find((w) => w.forkBeatId === beatId);
    return [
        {id: "edit", label: bt("editThisBeat"), iconClass: "i-lucide-square-pen", shortcut: "Alt+Enter"},
        {id: "sep-0", label: "", separator: true},
        {
            id: "create",
            label: bt("createABeat"),
            iconClass: "i-lucide-plus",
            children: [
                {id: "create:effect", label: bt("newEffect"), shortcut: "Tab"},
                {id: "create:cause", label: bt("newCause"), shortcut: "Shift+Tab"},
                {id: "create:sibling", label: bt("newBeatWithTheSameCause2"), shortcut: "Enter"},
                {id: "create:scene", label: bt("newEffectInANewScene"), shortcut: "Ctrl+Enter", disabled: !scene, ...(scene ? {} : {title: bt("notInASceneSoThis")})},
            ],
        },
        {id: "pick:cause", label: bt("connectCause2"), iconClass: "i-lucide-corner-down-right", shortcut: "L"},
        {id: "pick:effect", label: bt("connectEffect"), iconClass: "i-lucide-corner-down-left", shortcut: "Shift+L"},
        {id: "sep-1", label: "", separator: true},
        {id: "rename", label: bt("editSentence"), iconClass: "i-lucide-pencil", shortcut: "F2"},
        {id: "opening", label: b.opening ? bt("unmarkOpening") : bt("markAsOpening"), iconClass: "i-lucide-flag"},
        scene ? {id: "take-out", label: takeOutLabel(beatId) ?? bt("takeItOutOf", {title: scene.title}), iconClass: "i-lucide-ungroup"} : {id: "pick:scene", label: bt("addToAScene2"), iconClass: "i-lucide-group"},
        {id: "sep-2", label: "", separator: true},
        {id: "delete", label: bt("deleteThisBeat"), iconClass: "i-lucide-trash-2", shortcut: "Delete", tone: "danger", disabled: Boolean(fork), ...(fork ? {title: bt("forksBackFromThisBeat", {name: fork.name})} : {})},
    ];
}
function onBeatMenu(beatId: string, id: string) {
    if (id === "edit") openEdit(beatId);
    else if (id.startsWith("create:")) startCreate(id.slice(7) as CreateHow, beatId);
    else if (id.startsWith("pick:")) startPick(id.slice(5) as PickKind, beatId);
    else if (id === "rename") startRename(beatId);
    else if (id === "opening") toggleOpening(beatId);
    else if (id === "take-out") takeOut(beatId);
    else if (id === "delete") deleteBeatNow(beatId);
}
function toContextItems(list: readonly MenuEntry[], run: (id: string) => void): ContextMenuItem[] {
    return list.map((e): ContextMenuItem => {
        if (e.separator) return {separator: true};
        return {
            label: e.label,
            ...(e.iconClass ? {iconClass: e.iconClass} : {}),
            ...(e.shortcut ? {shortcut: e.shortcut} : {}),
            ...(e.tone ? {tone: e.tone} : {}),
            ...(e.disabled ? {disabled: true} : {}),
            ...(e.title ? {title: e.title} : {}),
            ...(e.children ? {children: toContextItems(e.children, run)} : {action: () => run(e.id)}),
        };
    });
}
function toDropdownItems(list: readonly MenuEntry[]): DropdownMenuItemData[] {
    return list.map((e): DropdownMenuItemData => ({
        id: e.id,
        label: e.label,
        ...(e.separator ? {separator: true} : {}),
        ...(e.iconClass ? {iconClass: e.iconClass} : {}),
        ...(e.shortcut ? {shortcut: e.shortcut} : {}),
        ...(e.tone ? {tone: e.tone} : {}),
        ...(e.disabled ? {disabled: true} : {}),
        ...(e.title ? {title: e.title} : {}),
        ...(e.children ? {children: toDropdownItems(e.children)} : {}),
    }));
}
const selbarMenuItems = computed(() => (selectedId.value ? toDropdownItems(beatMenuEntries(selectedId.value)) : []));

const ctxMenu = shallowRef<{readonly x: number; readonly y: number; readonly items: ContextMenuItem[]; readonly beatId: string | null} | null>(null);
function openBeatMenu(beatId: string, x: number, y: number) {
    settleEditors();
    if (selectedId.value !== beatId) selectBeat(beatId);
    ctxMenu.value = {x, y, beatId, items: toContextItems(beatMenuEntries(beatId), (id) => onBeatMenu(beatId, id))};
}
function edgeMenuItems(e: BeatEdgePath): ContextMenuItem[] {
    const m = e.members[0];
    if (!m) return [];
    const real = e.members.length === 1 && m.via === undefined && Boolean(drawing.value?.view.edgeById.has(m.id));
    const note = drawing.value?.view.edgeById.get(m.id)?.note;
    const cut = (t: string) => (t.length > 12 ? `${t.slice(0, 12)}…` : t);
    return [
        ...(real
            ? [
                  {label: note ? bt("editReason2") : bt("writeAReason"), iconClass: "i-lucide-quote", action: () => openWhy(m.sourceBeatId, m.targetBeatId)},
                  {label: bt("disconnectThisCause"), iconClass: "i-lucide-unlink", tone: "danger" as const, action: () => unlink(m.sourceBeatId, m.targetBeatId)},
                  {separator: true},
              ]
            : []),
        {label: bt("jumpToCause", {cut: cut(beatTextOf(m.sourceBeatId))}), iconClass: "i-lucide-arrow-left", action: () => navigateTo(m.sourceBeatId, {focus: true})},
        {label: bt("jumpToEffect", {cut: cut(beatTextOf(m.targetBeatId))}), iconClass: "i-lucide-arrow-right", action: () => navigateTo(m.targetBeatId, {focus: true})},
    ];
}
/** 右键：一拍、一条线是它们的菜单；空白处是“在这里建一拍”（双击也是）。 */
function onCanvasContextMenu(ev: MouseEvent) {
    const t = ev.target as Element | null;
    if (t?.closest("[data-bn-inline], [data-ref-id], [data-bn-control]")) return;
    ev.preventDefault();
    const edgeId = t?.closest<SVGElement>("[data-edge-hit]")?.dataset.edgeHit;
    const beatId = beatIdOfEl(t);
    if (beatId) {
        openBeatMenu(beatId, ev.clientX, ev.clientY);
        return;
    }
    const e = edgeId ? drawing.value?.layout.edgeById.get(edgeId) : undefined;
    if (e) {
        settleEditors();
        ctxMenu.value = {x: ev.clientX, y: ev.clientY, beatId: null, items: edgeMenuItems(e)};
        menuEdge.value = e.id;
        return;
    }
    const w = toWorld(ev.clientX, ev.clientY);
    settleEditors();
    ctxMenu.value = {x: ev.clientX, y: ev.clientY, beatId: null, items: [{label: bt("createABeatHere"), iconClass: "i-lucide-plus", shortcut: bt("doubleClick"), action: () => createFreeAt(w.x, w.y, [])}]};
}
/** 菜单关了：没选（点外面、Esc）时焦点回到那一拍；选了的项可能已经把焦点交给了输入，等一下，还在菜单里或掉在 body 上才还。 */
function onCtxClose(reason: string) {
    const back = ctxMenu.value?.beatId ?? selectedId.value;
    ctxMenu.value = null;
    menuEdge.value = null;
    if (reason === "outside") return;
    setTimeout(() => {
        const a = document.activeElement;
        if (typing.value || pick.value || whyEdit.value) return;
        if (!a || a === document.body || a.closest(".nb-ui-menu-surface")) moveFocusSoon(back);
    }, 0);
}
/** 双击一拍：打开编辑这一拍的窗口（第九段）；双击空白处：在那里建一拍。 */
function onCanvasDblClick(ev: MouseEvent) {
    const t = ev.target as Element | null;
    const beatId = t?.closest("[data-row-problem-mark], [data-card-problem-mark], [data-bn-port]") ? null : beatIdOfEl(t);
    if (beatId) {
        openEdit(beatId);
        return;
    }
    if (t?.closest("[data-node-id], [data-ref-id], [data-bn-control], [data-frame-control], [data-bn-inline], [data-edge-hit]")) return;
    const w = toWorld(ev.clientX, ev.clientY);
    createFreeAt(w.x, w.y, []);
}

// ---- 检查里的修正：图上的问题记号点开、检查里走到的那一条下面 ----

/** 每类问题的修正动作；时间打架的随那一处而定（`timeFixActions`：按时间挪先后、改其中一拍的时间）。 */
const FIX_ACTIONS: Readonly<Record<FindProblem, readonly CheckAction[]>> = {
    time: [],
    unlinked: [
        {id: "cause", get label() { return bt("connectCause2"); }, icon: "i-lucide-corner-down-right", kbd: "L"},
        {id: "effect", get label() { return bt("connectEffect"); }, icon: "i-lucide-corner-down-left", kbd: "Shift L"},
    ],
    dangling: [{id: "effect", get label() { return bt("connectEffect"); }, icon: "i-lucide-corner-down-left", kbd: "Shift L"}],
    rootless: [
        {id: "opening", get label() { return bt("markAsOpening"); }, icon: "i-lucide-flag"},
        {id: "cause", get label() { return bt("connectCause2"); }, icon: "i-lucide-corner-down-right", kbd: "L"},
    ],
    unplaced: [],
};
const fixPop = shallowRef<{readonly beatId: string; readonly anchor: HTMLElement} | null>(null);
/** 小窗里列的：这一拍的问题（算进检查的，加上“没有起因”），每类下面是它的修正动作。 */
const fixItems = computed(() => {
    const f = fixPop.value;
    if (!f) return [];
    const list = (findIndex.value.problemsOf.get(f.beatId) ?? []).filter((p) => PROBLEM_COUNTED[p] || p === "rootless");
    return list.map((p) => {
        const c = p === "time" ? conflictOf(f.beatId) : null;
        return {problem: p, label: PROBLEM_LABEL[p], hint: PROBLEM_HINT[p], actions: c ? timeFixActions(c) : FIX_ACTIONS[p]};
    });
});
function runFix(beatId: string, action: string, conflict: TimeConflictItem | null = null) {
    fixPop.value = null;
    if (action === "order") {
        const c = conflict ?? conflictOf(beatId);
        if (c) fixTimeByOrder(c);
        return;
    }
    if (action.startsWith("time:")) {
        openEdit(action.slice(5), "time");
        return;
    }
    if (action === "cause" || action === "effect") startPick(action, beatId);
    else if (action === "opening") {
        const b = idx.value.beatById.get(beatId);
        if (b && !b.opening) toggleOpening(beatId);
        // 检查里那一条随之不在了（按钮跟着没了）：焦点交给图上这一拍，不掉到 body 上，Ctrl+Z 照样收得到
        moveFocusSoon(beatId);
    }
}
function onCheckFix(key: string, action: string) {
    const item = problemItems.value.get(key);
    if (item) runFix(item.beatId, action, item.conflict ?? null);
}
function openCheckOf(beatId: string) {
    fixPop.value = null;
    const item = [...problemItems.value.values()].find((i) => PROBLEM_COUNTED[i.problem] && (i.beatId === beatId || i.conflict?.beatIds.includes(beatId)));
    if (item) goCheck(item.key);
}

/** “这一拍”页签上的编辑入口。 */
function onSideEdit(action: "edit" | "rename" | "opening" | "pick-cause" | "pick-effect" | "pick-scene" | "take-out" | "create-effect") {
    const id = selectedId.value;
    if (!id) return;
    if (action === "edit") openEdit(id);
    else if (action === "rename") startRename(id);
    else if (action === "opening") toggleOpening(id);
    else if (action === "take-out") takeOut(id);
    else if (action === "create-effect") startCreate("effect", id);
    else startPick(action.slice(5) as PickKind, id);
}

// ---------------------------------------------------------------------------
// 编辑（第九段）：编辑一拍的窗口、时间栏、拖动改先后、纵向手摆、时间打架的修正
// ---------------------------------------------------------------------------

// ---- 编辑一拍的窗口 ----
//
// 不挡页面的 `FloatingWindow`（`StoryBeatNetEdit`），居中在画布右边留出的一条（`editDock`；窄画布里是下半截）里：窗口传送到这一条里，
// 可用区扣掉它，正在改的那一拍按落点规则留在左边看得见的地方，改一处画布上马上看得到。窗口跟着选中走（开着时点别的拍，换成那一拍），
// 取消选中时关上。每一处写入是撤销栈里的一步（经 `commitWrite`）；只改这一拍自己字段的不重排（`shapeSafe`）。

const editRef = ref<InstanceType<typeof StoryBeatNetEdit> | null>(null);
const editFindRef = ref<InstanceType<typeof StoryBeatNetFind> | null>(null);
const editDockId = `bn-edit-dock-${uid}`;
/** Lab 场景：打开时时间栏里已经打了的字。 */
const editTimeText = ref<string | undefined>(undefined);
/** 窗口传送进去的那一条：宽画布贴右边（侧栏左边、纵排时全书轨左边），窄画布是下面那一截。窗口在这一条里居中。 */
const editDockStyle = computed(() => {
    const L = drawing.value?.layout.dir ?? dir.value;
    const sel = selectedBeat.value ? (narrow.value ? SELROW.narrow : SELROW.h) : 0;
    const rail = railInset();
    if (narrow.value) return {left: "0px", right: "0px", bottom: `${sideBottom.value + (L === "horizontal" ? rail : 0) + sel}px`, height: `${editInset.value}px`};
    return {top: `${rulerSize.value.h}px`, right: `${sideRight.value + (L === "vertical" ? rail : 0)}px`, bottom: `${sideBottom.value + (L === "horizontal" ? rail : 0) + sel}px`, width: `${editInset.value}px`};
});

/** 窗口最高多高：那一条的高（宽画布是画布高扣掉标尺与贴边的两条，窄画布是下面那一截）减上下各一点空。 */
const editMaxH = computed(() => {
    const L = drawing.value?.layout.dir ?? dir.value;
    const sel = selectedBeat.value ? (narrow.value ? SELROW.narrow : SELROW.h) : 0;
    const h = narrow.value ? editInset.value : canvasH.value - rulerSize.value.h - sideBottom.value - (L === "horizontal" ? railInset() : 0) - sel;
    return Math.max(240, h - 2 * EDIT.gap);
});

function openEdit(beatId: string, field: "text" | "time" = "text") {
    settleEditors();
    if (!idx.value.beatById.has(beatId)) return;
    const wasOpen = editOpen.value;
    if (selectedId.value !== beatId) selectBeat(beatId);
    store.openBeatEditor("causal-net", beatId, field);
    // 窗口占了右边一条：那一拍被盖住时挪出来（可用区下一帧才扣掉窗口那一条）
    void nextTick(() => {
        land({kind: "beat", beatId, mode: "reveal"});
        if (field === "time" || wasOpen) void editRef.value?.focusField(field);
    });
}
function closeEdit() {
    if (!editOpen.value) return;
    editRef.value?.flush();
    store.closeBeatEditor();
    editTimeText.value = undefined;
    if (pick.value?.where === "edit") endPick(false);
    // 关窗以后焦点回到那一拍：窗口把焦点还给打开前的元素，那个元素可能已经随重排换掉了（掉在 body 上，Ctrl+Z 没人收）
    const back = selectedId.value;
    let tries = 0;
    const step = () => {
        const a = document.activeElement;
        if (!a || a === document.body) moveFocusSoon(back);
        else if ((tries += 1) < 40) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
}
watch(selectedId, (id) => {
    if (!id && editOpen.value) closeEdit();
});
watch(
    () => store.editWindow.value,
    (win) => {
        if (!win.open || win.owner !== "causal-net") return;
        const targetBeat = store.selection.value.beatId;
        if (targetBeat && selectedId.value !== targetBeat) selectedId.value = targetBeat;
        if (win.focusField) void nextTick(() => editRef.value?.focusField(win.focusField!));
    },
);

/** 拿出一场的那一项写成什么（菜单与窗口同一句）：按真实世界视图预览拆场/挪出。 */
function takeOutLabel(beatId: string): string | null {
    const b = idx.value.beatById.get(beatId);
    const scene = b?.sceneId ? idx.value.sceneById.get(b.sceneId) : undefined;
    if (!scene) return null;
    const canonView = store.canonView(worldId.value);
    if (canonView) {
        const plan = previewRemoveFromScene({view: canonView}, beatId);
        if (plan?.mode === "split") return bt("takenOutSplitsHere", {title: scene.title});
        if (plan?.mode === "after") return bt("takeItOutOfAndMove", {title: scene.title});
        if (plan?.mode === "before") return bt("takeItOutOfAndMove2", {title: scene.title});
    }
    return bt("takeItOutOf", {title: scene.title});
}

const realEditHost = useRealBeatEditHost({
    store,
    origin: "causal-net",
    worldId,
    beatId: computed(() => (editOpen.value ? selectedId.value : null)),
    state: beatState,
    idx,
    view,
    times,
    onStartPick: (kind, beatId) => startPick(kind, beatId, "edit"),
    onGoBeat: (beatId) => navigateTo(beatId),
    onRestoreDraft: (field, value) => void nextTick(() => editRef.value?.restoreDraft(field, value)),
});

/** 挑一拍开在窗口里时输入框放在哪一栏。 */
const editPickAt = computed<EditPickAt>(() => {
    const p = pick.value;
    if (!p || p.where !== "edit") return null;
    return p.kind === "cause" || p.kind === "effect" ? p.kind : p.kind === "scene" ? "scene" : "order";
});

// ---- 拖动改先后与纵向手摆 ----
//
// 同一次拖动：拿起一张拍卡、块里的一行或一场的标题条（按下后挪 6 像素以上才算拖，没挪就是点击）。落点由指针在先后轴上的位置定：
// - 落在自己那一列：只是摆放（纵向手摆），在那一列的几个节点之间出一道插入线，不改先后——“只想上下挪一下”不会误改先后；块里的一行
//   落在自己那一块里是在场里换次序，落在自己那一列块外面是拿出这一场；
// - 落在别的列：和那一列同时（那一列亮起来；指针下是拍卡时和它同时，空着的地方和那一列最前的一拍同时）；落在别的块上是进那一场
//   （块里两行之间一道插入线）；
// - 落在两列之间：插进去（两列之间一道竖的插入线）；
// - 没先后的拍（虚线框）拖到排好的那一片外面：随便摆，不写先后。
// 拖不过前因与后果（`placeBeat` 拒绝时给 `blockedBy`）：停在能落的最远处（挡着它的那一拍那一列的边上），挡着的那一拍描警示色。
// 拖的时候只做轻的预览：虚影跟着指针、落点的线与亮的列、一句话写会落在哪；一次落点换了才问一次模型（`placeBeat` 算一遍），
// 不重排。松手才写进模型、交给 elkjs 重排（星瑕 1 到 5 秒），排出来以前虚影停在松手的地方；排出来以后照换版的过渡滑过去。`Esc` 放弃。

type DragSource =
    | {readonly kind: "beat"; readonly beatId: string; readonly nodeId: string; readonly row: boolean; readonly unplaced: boolean}
    | {readonly kind: "scene"; readonly sceneId: string; readonly nodeId: string; readonly beatId: string};
type DropTarget =
    | {readonly kind: "hand"; readonly order: readonly string[]; readonly line: Rect}
    | {readonly kind: "slot"; readonly slot: BeatSlot; readonly line: Rect | null; readonly band: Rect | null}
    | {readonly kind: "takeout"; readonly band: Rect}
    | {readonly kind: "free"; readonly canvasPos: BeatCanvasPos}
    | {readonly kind: "stay"};
interface DropView {
    readonly key: string;
    readonly target: DropTarget;
    readonly ok: boolean;
    readonly label: string;
    /** 挡着的那一拍（拖不过前因、后果时）。 */
    readonly blocker: string | null;
}
interface BeatDragState {
    readonly source: DragSource;
    /** -1：Lab 场景摆出来的样子（不跟指针）。 */
    readonly pointerId: number;
    readonly cx0: number;
    readonly cy0: number;
    /** 按下的地方离拿起的那一块左上角多远（世界坐标）：虚影跟着指针走，按住的那一点一直在指针下面。 */
    readonly grab: {readonly dx: number; readonly dy: number};
    readonly box: {readonly x: number; readonly y: number; readonly w: number; readonly h: number};
    readonly text: string;
    readonly x: number;
    readonly y: number;
    readonly cx: number;
    readonly cy: number;
    readonly active: boolean;
    readonly drop: DropView | null;
    /** 松手了，等新的一版排出来（虚影停在松手的地方）。 */
    readonly settling: boolean;
    /** 按下时的视野：拖着贴边会自动平移，撤销回到拖之前的地方，不是松手时平移到的地方。 */
    readonly vp0: Viewport;
}
const beatDrag = shallowRef<BeatDragState | null>(null);
let settleDropTimer: ReturnType<typeof setTimeout> | null = null;

/** 按下一张拍卡、块里的一行或一场的标题条：记下来，挪开 6 像素以上才算拖（见 `updateBeatDrag`）。 */
function onNodePointerDown(n: BeatNodeBox, ev: PointerEvent) {
    if (props.readonly) return;
    if (ev.button !== 0 || ev.altKey || ev.ctrlKey || ev.metaKey || ev.shiftKey || !drawing.value) return;
    if (typing.value || pick.value || linkDrag.value || whyEdit.value || beatDrag.value?.settling) return;
    const t = ev.target as Element;
    if (t.closest("[data-row-problem-mark], [data-card-problem-mark], [data-bn-port], button, input, textarea, [data-bn-control]")) return;
    const L = drawing.value.layout;
    let source: DragSource;
    let box: Rect | undefined;
    let text = "";
    if (n.kind === "scene") {
        const rowEl = t.closest<HTMLElement>("[data-scene-row]");
        if (rowEl?.dataset.sceneRow) {
            source = {kind: "beat", beatId: rowEl.dataset.sceneRow, nodeId: n.id, row: true, unplaced: false};
            box = rowBoxOf(L, rowEl.dataset.sceneRow);
            text = beatTextOf(rowEl.dataset.sceneRow);
        } else if (t.closest(".bns-head") && n.sceneId) {
            source = {kind: "scene", sceneId: n.sceneId, nodeId: n.id, beatId: n.beatIds[0]!};
            box = n;
            text = idx.value.sceneById.get(n.sceneId)?.title ?? "";
        } else return;
    } else {
        source = {kind: "beat", beatId: n.id, nodeId: n.id, row: false, unplaced: n.unplaced};
        box = n;
        text = beatTextOf(n.id);
    }
    if (!box) return;
    const w = toWorld(ev.clientX, ev.clientY);
    beatDrag.value = {source, pointerId: ev.pointerId, cx0: ev.clientX, cy0: ev.clientY, grab: {dx: w.x - box.x, dy: w.y - box.y}, box: {x: box.x, y: box.y, w: box.w, h: box.h}, text, x: w.x, y: w.y, cx: ev.clientX, cy: ev.clientY, active: false, drop: null, settling: false, vp0: {...vp.value}};
}

function updateBeatDrag(cx: number, cy: number) {
    const d = beatDrag.value;
    if (!d || d.settling) return;
    const active = d.active || Math.hypot(cx - d.cx0, cy - d.cy0) > 6;
    if (!active) return;
    if (!d.active) {
        // 拖起来了：指针交给画布（松手在哪都收得到），收掉悬停预览。不在这时换选中：选中栏升起来会把盖住的那一行挪出来，视野一动，
        // 虚影就不在指针下面了（松手写进去时再选中挪的那一拍）
        if (d.pointerId >= 0) canvasRef.value?.setPointerCapture(d.pointerId);
        window.getSelection()?.removeAllRanges();
        closePeek();
        hoveredEdge.value = null;
        settleEditors();
    }
    const w = toWorld(cx, cy);
    const next = {...d, x: w.x, y: w.y, cx, cy, active: true};
    beatDrag.value = {...next, drop: dropAt(next)};
    if (d.pointerId >= 0 && dragPanFrame === null) dragPanFrame = requestAnimationFrame(dragPanStep);
}

let dragPanFrame: number | null = null;
/** 拖着贴近可用区的边：视野往那边走（同拖连接点的 `autopanStep`），落点跟着重算。 */
function dragPanStep() {
    dragPanFrame = null;
    const d = beatDrag.value;
    const rect = canvasRef.value?.getBoundingClientRect();
    if (!d || !d.active || d.settling || !rect || d.pointerId < 0) return;
    const a = availableArea();
    const sx = d.cx - rect.left;
    const sy = d.cy - rect.top;
    const EDGE = 48;
    const MAX = 18;
    const speed = (dist: number) => (dist < EDGE ? MAX * Math.min(1.5, 1 - dist / EDGE) : 0);
    const vx = speed(sx - a.x0) - speed(a.x1 - sx);
    const vy = speed(sy - a.y0) - speed(a.y1 - sy);
    if (Math.abs(vx) < 0.01 && Math.abs(vy) < 0.01) return;
    vp.value = clampVp({x: vp.value.x + vx, y: vp.value.y + vy, z: vp.value.z});
    const w = toWorld(d.cx, d.cy);
    const next = {...d, x: w.x, y: w.y};
    beatDrag.value = {...next, drop: dropAt(next)};
    dragPanFrame = requestAnimationFrame(dragPanStep);
}

/** 一列里的节点（拍卡、块），按横轴排（横排从上到下、纵排从左到右）。 */
function columnNodes(L: BeatLayout, col: number): BeatNodeBox[] {
    const ids = new Set<string>();
    for (const b of L.spec.columns.columns[col]?.beatIds ?? []) ids.add(L.spec.nodeOfBeat.get(b) ?? b);
    const H = L.dir === "horizontal";
    return [...ids]
        .map((id) => L.nodes.get(id))
        .filter((n): n is BeatNodeBox => Boolean(n))
        .sort((a, b) => (H ? a.y - b.y : a.x - b.x));
}

/**
 * 指针在哪是什么落点（规则见本节开头），再问一次模型能不能落（落点没变时用上一次的结果）。拖不过前因、后果时换成挡着的那一拍
 * 那一列边上（能落的最远处），`blocker` 记下是谁挡的。
 */
function dropAt(d: BeatDragState): DropView {
    const s = drawing.value!;
    const L = s.layout;
    const H = L.dir === "horizontal";
    const f = H ? d.x : d.y;
    const c = H ? d.y : d.x;
    const src = d.source;
    const srcNode = L.nodes.get(src.nodeId);
    const srcCol = srcNode?.col ?? -1;
    const bands = L.bands;
    const unplaced = src.kind === "beat" && src.unplaced;
    const flowRect = (f0: number, f1: number, c0: number, c1: number): Rect => (H ? {x: f0, y: c0, w: f1 - f0, h: c1 - c0} : {x: c0, y: f0, w: c1 - c0, h: f1 - f0});
    // 插入线只画指针附近一段（整列那么长时眼睛找不到它在哪一行附近）；亮起来的那一列画整列
    const crossLo = Math.max(L.crossStart - 12, c - 220);
    const crossHi = Math.min(L.crossEnd + 12, c + 220);
    // 没先后的拍拖到排好的那一片外面（或这本书还一拍都没排）：随便摆
    if (unplaced && (bands.length === 0 || c < L.crossStart - 70 || c > L.crossEnd + 70)) {
        const pos = freePosAt(L, d.x - d.grab.dx, d.y - d.grab.dy, src.beatId);
        return pos ? finish(d, {kind: "free", canvasPos: pos}, "free") : finish(d, {kind: "stay"}, "stay");
    }
    if (bands.length === 0) return finish(d, {kind: "stay"}, "stay");
    // 先后轴上：一列里、两列之间。别的列离边 22 像素以内就算两列之间（好瞄准插入线）；自己那一列要出了边才算，
    // 不然纵排时按着块头（就在那一列的上边沿）往旁边拖、横排时按着卡片左沿拖，一动就成了“插到两列之间”
    const EDGE = 22;
    const margin = (i: number) => (i === srcCol && !unplaced ? 6 : -EDGE);
    let col = -1;
    let gap = -2;
    if (f < bands[0]!.start - margin(0)) gap = -1;
    else {
        for (let i = 0; i < bands.length; i += 1) {
            const b = bands[i]!;
            if (f >= b.start - margin(i) && f <= b.end + margin(i)) {
                col = i;
                break;
            }
            if (f > b.end + margin(i) && (i === bands.length - 1 || f < bands[i + 1]!.start - margin(i + 1))) {
                gap = i;
                break;
            }
        }
    }
    const gapLine = (g: number): Rect => {
        const at = g < 0 ? bands[0]!.start - COLUMN_GAP / 2 : g >= bands.length - 1 ? bands.at(-1)!.end + COLUMN_GAP / 2 : (bands[g]!.end + bands[g + 1]!.start) / 2;
        return flowRect(at - 1.5, at + 1.5, crossLo, crossHi);
    };
    const colBand = (k: number): Rect => flowRect(bands[k]!.start - 6, bands[k]!.end + 6, L.crossStart - 12, L.crossEnd + 12);
    const columnIds = (k: number) => (L.spec.columns.columns[k]?.beatIds ?? []).filter((id) => id !== src.beatId && !(src.kind === "scene" && idx.value.beatById.get(id)?.sceneId === src.sceneId));
    const gapTarget = (g: number): DropTarget | null => {
        const before = g < 0;
        const ids = columnIds(before ? 0 : g);
        const anchor = before ? ids[0] : ids.at(-1);
        return anchor ? {kind: "slot", slot: {kind: before ? "before" : "after", beatId: anchor}, line: gapLine(g), band: null} : null;
    };
    const hitNode = (k: number) => columnNodes(L, k).find((n) => n.id !== src.nodeId && (H ? c >= n.y - 4 && c <= n.y + n.h + 4 : c >= n.x - 4 && c <= n.x + n.w + 4) && (H ? d.x >= n.x - 8 && d.x <= n.x + n.w + 8 : d.y >= n.y - 8 && d.y <= n.y + n.h + 8));
    let target: DropTarget | null = null;
    if (col >= 0 && col === srcCol && !unplaced) {
        if (src.kind === "beat" && src.row) {
            // 块里的一行：在自己那一块上是在场里换次序，在自己那一列块外面是拿出这一场
            const own = srcNode!;
            const inOwn = H ? c >= own.y - 6 && c <= own.y + own.h + 6 : d.x >= own.x - 6 && d.x <= own.x + own.w + 6;
            target = inOwn ? rowTarget(own, d.y, src.beatId) : {kind: "takeout", band: colBand(col)};
        } else target = handTarget(L, col, src.nodeId, c);
    } else if (col >= 0) {
        const under = hitNode(col);
        if (under?.kind === "scene" && src.kind === "beat") target = rowTarget(under, d.y, src.beatId);
        else {
            const ids = columnIds(col);
            const x = under ? under.beatIds[0]! : ids[0];
            target = x ? {kind: "slot", slot: {kind: "same", beatId: x}, line: null, band: colBand(col)} : null;
        }
    } else if (gap >= -1) {
        // 一张孤零零的拍卡在自己那一列两边的空隙里：先后不变，当作摆在原处
        const lone = src.kind === "beat" && !src.row && !unplaced && srcCol >= 0 && (L.spec.columns.columns[srcCol]?.beatIds.length ?? 0) === 1;
        target = lone && (gap === srcCol || gap === srcCol - 1) ? {kind: "stay"} : gapTarget(gap);
    }
    if (!target) return finish(d, {kind: "stay"}, "stay");
    return finish(d, target, dropKey(target));
}
function dropKey(t: DropTarget): string {
    if (t.kind === "slot") return `slot:${JSON.stringify(t.slot)}`;
    if (t.kind === "hand") return `hand:${t.order.join(",")}`;
    if (t.kind === "free") return `free:${t.canvasPos.nearBeatId}:${Math.round(t.canvasPos.dCol * 4)}:${Math.round(t.canvasPos.dy / 24)}`;
    return t.kind;
}
/** 块里两行之间：按指针的上下（块里的行总是从上往下排）落在哪一行之前、之后。 */
function rowTarget(node: BeatNodeBox, y: number, beatId: string): DropTarget | null {
    const rows = (node.rows ?? []).filter((r) => r.beatId !== beatId);
    if (rows.length === 0) return null;
    let k = rows.findIndex((r) => y < r.y + r.h / 2);
    if (k < 0) k = rows.length;
    const side = k === rows.length ? "after" : "before";
    const anchor = side === "after" ? rows.at(-1)! : rows[k]!;
    const at = side === "after" ? anchor.y + anchor.h : anchor.y;
    return {kind: "slot", slot: {kind: "row", beatId: anchor.beatId, side}, line: {x: node.x + 6, y: at - 1.5, w: node.w - 12, h: 3}, band: null};
}
/** 自己那一列里：按指针在横轴上的位置插进几个节点之间（纵向手摆）。 */
function handTarget(L: BeatLayout, col: number, nodeId: string, c: number): DropTarget {
    const H = L.dir === "horizontal";
    const nodes = columnNodes(L, col);
    const others = nodes.filter((n) => n.id !== nodeId);
    let k = others.findIndex((n) => c < (H ? n.y + n.h / 2 : n.x + n.w / 2));
    if (k < 0) k = others.length;
    const order = [...others.slice(0, k).map((n) => n.id), nodeId, ...others.slice(k).map((n) => n.id)];
    if (order.join(",") === nodes.map((n) => n.id).join(",")) return {kind: "stay"};
    const prev = others[k - 1];
    const next = others[k];
    const at = prev && next ? (H ? (prev.y + prev.h + next.y) / 2 : (prev.x + prev.w + next.x) / 2) : prev ? (H ? prev.y + prev.h + 10 : prev.x + prev.w + 10) : next ? (H ? next.y - 10 : next.x - 10) : c;
    const band = L.bands[col]!;
    return {kind: "hand", order, line: H ? {x: band.start, y: at - 1.5, w: band.end - band.start, h: 3} : {x: at - 1.5, y: band.start, w: 3, h: band.end - band.start}};
}
/** 随便摆的地方记成“在哪一拍附近”（同双击空白建拍的 `canvasPosAt`），不拿它自己、也不拿参照链里追到它的拍当参照（会成环）。 */
function freePosAt(L: BeatLayout, x: number, y: number, beatId: string): BeatCanvasPos | null {
    const refersTo = (id: string): boolean => {
        let cur = idx.value.beatById.get(id);
        for (let g = 0; cur && g < 32; g += 1) {
            if (cur.id === beatId) return true;
            if (cur.at !== null || !cur.canvasPos) return false;
            cur = idx.value.beatById.get(cur.canvasPos.nearBeatId);
        }
        return false;
    };
    let best: BeatNodeBox | null = null;
    let bestD = Number.POSITIVE_INFINITY;
    for (const n of L.nodes.values()) {
        if (n.id === beatId || n.beatIds.some(refersTo)) continue;
        const dd = Math.hypot(n.x + n.w / 2 - (x + CARD.w / 2), n.y + n.h / 2 - (y + CARD.h / 2));
        if (dd < bestD) {
            bestD = dd;
            best = n;
        }
    }
    if (!best) return null;
    const H = L.dir === "horizontal";
    const f = H ? x : y;
    const dCol = best.unplaced ? (f - (H ? best.x : best.y)) / flowPitch(L.bands) : columnAtFlow(L.bands, f) - best.col;
    return {nearBeatId: best.beatIds[0]!, dCol: Math.round(dCol * 100) / 100, dy: Math.round((H ? y : x) - (H ? best.y : best.x)), rel: "card"};
}

/** 一个落点问模型：能落就写一句会怎样；拖不过前因后果时换到挡着的那一拍那一列边上再问一次。落点没变时用上一次的。 */
function finish(d: BeatDragState, target: DropTarget, key: string): DropView {
    if (d.drop && d.drop.key === key) return d.drop;
    const src = d.source;
    const L = drawing.value!.layout;
    if (target.kind === "stay") return {key, target, ok: false, label: bt("noChange"), blocker: null};
    if (target.kind === "free") return {key, target, ok: true, label: bt("placeHereNoOrder"), blocker: null};
    if (target.kind === "hand") return {key, target, ok: true, label: bt("placeHereTheOrderStays"), blocker: null};
    if (target.kind === "takeout") return {key, target, ok: true, label: src.kind === "beat" ? (takeOutLabel(src.beatId) ?? bt("takeOutOfScene")) : "", blocker: null};
    const ask = (slot: BeatSlot): PlaceMutation =>
        src.kind === "scene" ? placeScene(beatState.value, src.sceneId, slot as {kind: "after" | "before" | "same"; beatId: string}, worldId.value) : placeBeat(beatState.value, src.beatId, slot, worldId.value);
    const res = ask(target.slot);
    if (res.ok) return sameSpot(res.state, src) ? {key, target: {kind: "stay"}, ok: false, label: bt("theOrderStays"), blocker: null} : {key, target, ok: true, label: slotLabel(target.slot, src), blocker: null};
    if (!res.blockedBy) return {key, target, ok: false, label: res.reason, blocker: null};
    // 拖不过前因（后果）：停在挡着的那一拍那一列的后边（前边）；挡着的就在要进的那一块里时停在它下一行（上一行）。指针下挡着的不一定
    // 是真正卡住的那一拍（例如整场往前拖、指针停在上游某一列上时报的是那一列；真正卡住的是更晚的一条场外前因），所以挪过去再问一次，
    // 换成新报的那一拍再挪，直到放得下（最多几轮）
    const movers = src.kind === "scene" ? beatState.value.beats.filter((b) => b.sceneId === src.sceneId && b.at !== null).sort(compareBeatAt) : [idx.value.beatById.get(src.beatId)].filter((b): b is Beat => Boolean(b));
    const head = movers[0];
    const clampAt = (blockedBy: string): {readonly clamp: DropTarget | null; readonly isCause: boolean} => {
        const blocker = idx.value.beatById.get(blockedBy);
        // 挡着的在前面（前因、上游）还是后面：都有先后时比键，拿起的没先后（虚线框）时看它是不是前因
        const isCause = blocker && head && blocker.at !== null && head.at !== null ? compareBeatAt(blocker, head) < 0 : movers.some((b) => b.causes.some((c) => c.beatId === blockedBy));
        const bCol = L.spec.columns.colOf.get(blockedBy);
        if (target.slot.kind === "row" && blocker?.sceneId && blocker.sceneId === idx.value.beatById.get(target.slot.beatId)?.sceneId) {
            const node = boxOfBeat(L, blockedBy);
            const r = node?.rows?.find((x) => x.beatId === blockedBy);
            return {isCause, clamp: node && r ? {kind: "slot", slot: {kind: "row", beatId: blockedBy, side: isCause ? "after" : "before"}, line: {x: node.x + 6, y: (isCause ? r.y + r.h : r.y) - 1.5, w: node.w - 12, h: 3}, band: null} : null};
        }
        if (bCol === undefined) return {isCause, clamp: null};
        const g = isCause ? bCol : bCol - 1;
        const ids = (L.spec.columns.columns[bCol]?.beatIds ?? []).filter((id) => id !== src.beatId);
        const anchor = isCause ? ids.at(-1) : ids[0];
        const H = L.dir === "horizontal";
        const bands = L.bands;
        const at = g < 0 ? bands[0]!.start - COLUMN_GAP / 2 : g >= bands.length - 1 ? bands.at(-1)!.end + COLUMN_GAP / 2 : (bands[g]!.end + bands[g + 1]!.start) / 2;
        const cc = H ? d.y : d.x;
        const c0 = Math.max(L.crossStart - 12, cc - 220);
        const c1 = Math.min(L.crossEnd + 12, cc + 220);
        return {isCause, clamp: anchor ? {kind: "slot", slot: {kind: isCause ? "after" : "before", beatId: anchor}, line: H ? {x: at - 1.5, y: c0, w: 3, h: c1 - c0} : {x: c0, y: at - 1.5, w: c1 - c0, h: 3}, band: null} : null};
    };
    let blockedBy = res.blockedBy;
    for (let round = 0; round < 4; round += 1) {
        const {clamp, isCause} = clampAt(blockedBy);
        if (!clamp || clamp.kind !== "slot") break;
        const again = ask(clamp.slot);
        const blocker = idx.value.beatById.get(blockedBy);
        const side = isCause ? bt("cause") : bt("effect");
        const who = blocker ? bt("text11", {side, text: blocker.text}) : side;
        if (again.ok && !sameSpot(again.state, src)) return {key, target: clamp, ok: true, label: bt("thisIsAsFarAsIt", {who}), blocker: blockedBy};
        // 最远处就是它原来的地方：动不了，挡着的那一拍照样描出来
        if (again.ok) return {key, target: {kind: "stay"}, ok: false, label: bt("thatsTheEndIsInThe", {who}), blocker: blockedBy};
        if (!again.blockedBy || again.blockedBy === blockedBy) break;
        blockedBy = again.blockedBy;
    }
    return {key, target, ok: false, label: res.reason, blocker: res.blockedBy};
}
/**
 * 落下以后先后没变（前后紧挨着的还是那两拍、还在那一场、还和那几拍同时）：拖了一下又放回原处，或拖不过前因后果时最远处就是原处。
 * 整场挪时看第一拍前面那一拍与最后一拍后面那一拍。
 */
function sameSpot(next: BeatState, src: DragSource): boolean {
    const ids = src.kind === "scene" ? beatState.value.beats.filter((b) => b.sceneId === src.sceneId && b.at !== null).map((b) => b.id) : [src.beatId];
    const spot = (st: BeatState) => {
        const order = st.beats.filter((b) => b.at !== null).sort(compareBeatAt);
        const i = order.findIndex((b) => b.id === ids[0]);
        const j = order.findIndex((b) => b.id === ids.at(-1));
        const me = st.beats.find((b) => b.id === ids[0]);
        if (i < 0 || !me) return "none";
        return `${order[i - 1]?.id ?? ""}|${order[j + 1]?.id ?? ""}|${me.sceneId ?? ""}|${JSON.stringify(me.when.filter((t) => isSimultaneityStatement(t)))}`;
    };
    return spot(next) === spot(beatState.value);
}
function slotLabel(slot: BeatSlot, src: DragSource): string {
    const t = (id: string) => bt("quoted", {value: beatTextOf(id)});
    if (slot.kind === "after" || slot.kind === "before") return src.kind === "beat" && src.unplaced ? bt("insertHereAndSetItsOrder") : bt("insertHere");
    if (slot.kind === "same") return src.kind === "scene" ? bt("startTogetherWith", {t: t(slot.beatId)}) : bt("simultaneousWith", {anchorText: t(slot.beatId)});
    if (slot.kind === "row") {
        const anchor = idx.value.beatById.get(slot.beatId);
        const mover = src.kind === "beat" ? idx.value.beatById.get(src.beatId) : undefined;
        if (anchor?.sceneId && anchor.sceneId === mover?.sceneId) return bt("moveHereWithinTheScene");
        return bt("join", {value: anchor?.sceneId ? (idx.value.sceneById.get(anchor.sceneId)?.title ?? "") : ""});
    }
    return "";
}

/** 松手：落得下就经真实世界或摆放存储写进去（视野锚定落点那一拍、把挪的那一拍放进视野）；落不下写原因；`cancel` 是放弃。 */
async function finishBeatDrag(cancel: boolean) {
    const d = beatDrag.value;
    if (dragPanFrame !== null) cancelAnimationFrame(dragPanFrame);
    dragPanFrame = null;
    if (d && d.pointerId >= 0 && canvasRef.value?.hasPointerCapture(d.pointerId)) canvasRef.value.releasePointerCapture(d.pointerId);
    if (!d || !d.active || d.settling) {
        if (d && !d.settling) beatDrag.value = null;
        return;
    }
    const drop = d.drop;
    if (cancel || !drop || drop.target.kind === "stay" || props.readonly) {
        beatDrag.value = null;
        return;
    }
    if (!drop.ok) {
        beatDrag.value = null;
        showRefusal(drop.blocker ?? d.source.beatId, drop.label);
        return;
    }
    const src = d.source;
    const moved = src.beatId;
    const t = drop.target;
    const before: HistoryEntry = {...snapshot(), vp: {...d.vp0}};

    // 排出来以前虚影停在松手的地方，新的一版提交时（见下面的 watch(drawing)）或失败时收起
    beatDrag.value = {...d, settling: true};
    if (settleDropTimer !== null) clearTimeout(settleDropTimer);
    settleDropTimer = setTimeout(() => {
        settleDropTimer = null;
        if (beatDrag.value?.settling) beatDrag.value = null;
    }, 8000);

    let ok = false;
    if (t.kind === "hand") {
        const neighbor = t.order.find((id) => id !== src.nodeId);
        const anchorBeat = neighbor ? (drawing.value?.layout.nodes.get(neighbor)?.beatIds[0] ?? null) : null;
        const computedOrder = setCrossOrder(beatState.value, t.order, src.nodeId);
        if (!computedOrder.ok) {
            showRefusal(moved, computedOrder.reason);
        } else {
            const nextCrossOrder = (computedOrder.state.crossOrder ?? []).map((list) => [...list]);
            const line = worldId.value;
            const res = await store.runPlacementWrite({
                label: bt("arrangeByHand"),
                origin: "causal-net",
                detail: {
                    label: bt("arrangeByHand"),
                    touched: [moved],
                    worldId: line,
                    before,
                    afterSelected: selectedId.value,
                    view: {kind: "anchor", beatId: anchorBeat ?? moved, reveal: moved},
                } satisfies EditStep,
                mutate: (cur) => {
                    const prevLine = linePlacementOf(cur, line);
                    return {
                        ...cur,
                        lines: {
                            ...cur.lines,
                            [line]: {
                                crossOrder: nextCrossOrder,
                                freePositions: {...prevLine.freePositions},
                            },
                        },
                    };
                },
            });
            if (res.ok) {
                pendingFocus = {kind: "anchor", beatId: anchorBeat ?? moved, reveal: moved};
                markRecent([moved]);
                ok = true;
            } else {
                showRefusal(moved, res.reason);
            }
        }
    } else if (t.kind === "slot") {
        const slot = t.slot;
        const anchorId = "beatId" in slot ? slot.beatId : moved;
        const outcome = await runRealWrite({
            label: src.kind === "scene" ? bt("moveTheWholeScene") : bt("changeOrder"),
            select: src.kind === "scene" ? selectedId.value : moved,
            view: "anchor",
            anchorId,
            alsoShow: moved,
            refuseAt: moved,
            viewBefore: d.vp0,
            touched: [moved],
            compose: (ctx, previewer) => {
                if (src.kind === "scene") {
                    if (slot.kind === "before") return composeReorderScene(ctx, src.sceneId, {kind: "before", beatId: slot.beatId});
                    if (slot.kind === "after" || slot.kind === "same") return composeReorderScene(ctx, src.sceneId, {kind: "after", beatId: slot.beatId});
                    return {ok: false, code: "invalid-input"};
                }
                if (slot.kind === "same") return composeSetSimultaneous(ctx, src.beatId, slot.beatId);
                if (slot.kind === "row") {
                    const targetBeat = idx.value.beatById.get(slot.beatId);
                    const moverBeat = idx.value.beatById.get(src.beatId);
                    if (targetBeat?.sceneId && targetBeat.sceneId === moverBeat?.sceneId) {
                        return composeReorderBeat(ctx, src.beatId, {kind: slot.side, beatId: slot.beatId});
                    }
                    if (!targetBeat?.sceneId) return {ok: false, code: "scene-line"};
                    return composeAddToScene(
                        ctx,
                        {beatId: src.beatId, sceneId: targetBeat.sceneId, position: slot.side === "after" ? {after: slot.beatId} : {before: slot.beatId}},
                        previewer,
                    );
                }
                if (slot.kind === "after" || slot.kind === "before") return composeReorderBeat(ctx, src.beatId, {kind: slot.kind, beatId: slot.beatId});
                if (slot.kind === "first") return composeReorderBeat(ctx, src.beatId, {kind: "start"});
                return composeReorderBeat(ctx, src.beatId, {kind: "unplaced"});
            },
        });
        ok = outcome.ok;
    } else if (t.kind === "takeout") {
        ok = await takeOut(moved);
    } else if (t.kind === "free") {
        const line = worldId.value;
        const pos = t.canvasPos;
        const res = await store.runPlacementWrite({
            label: bt("moved3"),
            origin: "causal-net",
            detail: {
                label: bt("moved3"),
                touched: [moved],
                worldId: line,
                before,
                afterSelected: moved,
                view: {kind: "anchor", beatId: pos.nearBeatId, reveal: moved},
            } satisfies EditStep,
            mutate: (cur) => {
                const prevLine = linePlacementOf(cur, line);
                return {
                    ...cur,
                    lines: {
                        ...cur.lines,
                        [line]: {
                            crossOrder: prevLine.crossOrder.map((list) => [...list]),
                            freePositions: {...prevLine.freePositions, [moved]: pos},
                        },
                    },
                };
            },
        });
        if (res.ok) {
            selectedId.value = moved;
            pendingFocus = {kind: "anchor", beatId: pos.nearBeatId, reveal: moved};
            markRecent([moved]);
            ok = true;
        } else {
            showRefusal(moved, res.reason);
        }
    }
    if (!ok) {
        beatDrag.value = null;
    }
}
watch(drawing, () => {
    if (beatDrag.value?.settling) beatDrag.value = null;
});
/** 拖着的那一块的虚影（世界坐标）。 */
const ghostAt = computed(() => {
    const d = beatDrag.value;
    if (!d || !d.active) return null;
    return {x: d.x - d.grab.dx, y: d.y - d.grab.dy, w: d.box.w, h: d.box.h};
});
/** 挡着的那一拍（描警示色，上面一行字）。 */
const dropBlocker = computed(() => {
    const id = beatDrag.value?.active && !beatDrag.value.settling ? beatDrag.value.drop?.blocker : null;
    const s = drawing.value;
    const box = id && s ? rowBoxOf(s.layout, id) : undefined;
    return id && box ? {id, box} : null;
});

const rectStyle = (r: {readonly x: number; readonly y: number; readonly w: number; readonly h: number}) => ({left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px`});
/** 落点画成什么：一道插入线（两列之间、块里两行之间、手摆），或亮起来的那一列（同时、拿出这一场）。 */
const dragDropBox = computed<{readonly kind: "line" | "band"; readonly rect: Rect} | null>(() => {
    const t = beatDrag.value?.drop?.target;
    if (!t) return null;
    if (t.kind === "hand") return {kind: "line", rect: t.line};
    if (t.kind === "slot") return t.line ? {kind: "line", rect: t.line} : t.band ? {kind: "band", rect: t.band} : null;
    if (t.kind === "takeout") return {kind: "band", rect: t.band};
    return null;
});

/** 重新整理：一次清掉当前世界线的手摆（可撤销）；画面锚在选中的那一拍（没有就是中间那一拍）上。 */
async function reorganize() {
    if (props.readonly || !hasHandOrder.value) return;
    const anchor = selectedId.value ?? centerBeat();
    const line = worldId.value;
    const before = snapshot();
    const res = await store.runPlacementWrite({
        label: bt("tidy"),
        origin: "causal-net",
        detail: {
            label: bt("tidy"),
            touched: anchor ? [anchor] : [],
            worldId: line,
            before,
            afterSelected: selectedId.value,
            ...(anchor ? {view: {kind: "anchor", beatId: anchor}} : {}),
        } satisfies EditStep,
        mutate: (cur) => resetCanvasPlacement(cur, {line}),
    });
    if (res.ok && anchor) {
        pendingFocus = {kind: "anchor", beatId: anchor};
    } else if (!res.ok) {
        showRefusal(anchor, res.reason);
    }
}
const hasHandOrder = computed(() => (beatState.value.crossOrder?.length ?? 0) > 0);

// ---- 时间打架的修正 ----

/** 一处时间打架能做的修正：按时间挪先后（打架的环里有两拍之间的关系时）、改其中一拍的时间（打开编辑窗口停在时间栏）。 */
function timeFixActions(c: TimeConflictItem): CheckAction[] {
    const out: CheckAction[] = [];
    if (timeConflictLink(beatState.value, c)) out.push({id: "order", label: bt("moveByTime"), icon: "i-lucide-arrow-left-right"});
    const cut = (t: string) => (t.length > 7 ? `${t.slice(0, 7)}…` : t);
    for (const id of c.beatIds.slice(0, 2)) out.push({id: `time:${id}`, label: bt("editTheTimeOf", {cut: cut(beatTextOf(id))}), icon: "i-lucide-clock"});
    return out;
}
function conflictOf(beatId: string): TimeConflictItem | null {
    return times.value.conflicts.find((c) => c.beatIds.includes(beatId)) ?? null;
}
/** 按时间挪先后：先预演验证可行，再经真实世界写入去掉冲突关系并按时间挪到目标先后。 */
async function fixTimeByOrder(c: TimeConflictItem) {
    if (props.readonly) return;
    const link = timeConflictLink(beatState.value, c);
    if (!link) return;
    const preview = moveByTime(beatState.value, worldId.value, c);
    if (!preview.ok) {
        showRefusal(link.beatId, preview.reason);
        return;
    }
    const beat = idx.value.beatById.get(link.beatId);
    if (!beat) return;
    const nextOwnWhen = beat.when
        .filter((t, i) => i !== link.index && !isSimultaneityStatement(t))
        .map((t): BeatStatement => (t.kind === "quote" ? {kind: "quote", quote: t.quote, basis: {kind: "author"}} : (t as unknown as BeatStatement)));
    // 比对预演前后顺序是否发生变化，若变化则找到预演后紧邻的锚点拍
    const prevOrdered = beatState.value.beats.filter((b) => b.at !== null).sort((a, b) => a.at! - b.at!);
    const nextOrdered = preview.state.beats.filter((b) => b.at !== null).sort((a, b) => a.at! - b.at!);
    const prevIdx = prevOrdered.findIndex((b) => b.id === link.beatId);
    const nextIdx = nextOrdered.findIndex((b) => b.id === link.beatId);
    const movedInOrder = prevIdx !== nextIdx && nextIdx >= 0;
    const anchorAfter = nextIdx > 0 ? nextOrdered[nextIdx - 1]!.id : null;
    const anchorBefore = nextIdx + 1 < nextOrdered.length ? nextOrdered[nextIdx + 1]!.id : null;

    await runRealWrite({
        label: bt("moveByTime"),
        select: link.beatId,
        view: "anchor",
        anchorId: link.otherId,
        refuseAt: link.beatId,
        touched: [link.beatId, link.otherId],
        compose: (ctx) => {
            if (!movedInOrder) return composeSetBeatWhen(ctx, link.beatId, nextOwnWhen);
            const target = anchorBefore ? ({kind: "before", beatId: anchorBefore} as const) : anchorAfter ? ({kind: "after", beatId: anchorAfter} as const) : ({kind: "start"} as const);
            const reordered = composeReorderBeat(ctx, link.beatId, target);
            if (!reordered.ok) return reordered;
            // 同时在同一批 puts 里去掉那条引起时间冲突的非同时说法
            const nextPuts = reordered.puts.map((put) => {
                if (put.ref.kind !== "change" || put.ref.id !== link.beatId || !put.after || typeof put.after !== "object") return put;
                const draft = {...(put.after as Record<string, unknown>)};
                if (nextOwnWhen.length === 0) delete draft.when;
                else draft.when = nextOwnWhen;
                return {...put, after: draft};
            });
            return {...reordered, puts: nextPuts};
        },
    });
    conflictFocus.value = null;
}

// ---------------------------------------------------------------------------
// 挂载
// ---------------------------------------------------------------------------

let resizeObserver: ResizeObserver | null = null;
onMounted(() => {
    const el = canvasRef.value;
    const root = rootRef.value;
    if (el && root) {
        const measure = () => {
            if (el.clientWidth > 0 && el.clientHeight > 0) {
                canvasW.value = el.clientWidth;
                canvasH.value = el.clientHeight;
                bodyH.value = el.parentElement && el.parentElement.clientHeight > 0 ? el.parentElement.clientHeight : el.clientHeight;
            }
            if (root.clientWidth > 0) rootW.value = root.clientWidth;
        };
        measure();
        drawerH.value = Math.round(bodyH.value * 0.44);
        resizeObserver = new ResizeObserver(() => {
            if (el.clientWidth <= 0 || el.clientHeight <= 0) return;
            measure();
            if (drawing.value) vp.value = clampVp(vp.value);
        });
        resizeObserver.observe(el);
        resizeObserver.observe(root);
    }
    mounted.value = true;
    if (props.initialFocusBeatId ?? props.initialSelectedId) pendingFocus = {kind: "center", beatId: (props.initialFocusBeatId ?? props.initialSelectedId)!};
    // 共用商店里已经有选中的拍（别的标签改的，或切出场景重建回来）：跟过去；没有时把自己开场选中的写进去
    const shared = store.selection.value;
    if (shared.beatId && (shared.from !== surfaceId || !selectedId.value)) {
        if (props.active) followSelection(shared.beatId);
        else deferredSelection = {beatId: shared.beatId};
    } else if (selectedId.value) store.select(selectedId.value, surfaceId);
    if (props.active) void requestLayout();
});
onBeforeUnmount(() => {
    offHistory();
    stopAnimation();
    stopTransition();
    stopLinkDrag();
    if (pulseTimer !== null) clearTimeout(pulseTimer);
    if (refusalTimer !== null) clearTimeout(refusalTimer);
    resizeObserver?.disconnect();
    if (movingTimer !== null) clearTimeout(movingTimer);
    if (settleTimer !== null) clearTimeout(settleTimer);
    if (settleDropTimer !== null) clearTimeout(settleDropTimer);
    if (dragPanFrame !== null) cancelAnimationFrame(dragPanFrame);
});

const stopFirst = watch(drawing, (d) => {
    if (!d) return;
    stopFirst();
    if (props.initialFind?.step) {
        const id = walkOrder.value[props.initialFind.step - 1];
        if (id) goResult(id);
    }
    if (props.initialCheck) goCheck(props.initialCheck);
    if (props.initialCheckSection) {
        void nextTick(() => sideRef.value?.listOf("checks")?.scrollToKey(props.initialCheckSection!, "nearest"));
        activeCheckKey.value = props.initialCheckSection;
    }
    if (props.initialKeyboard && selectedId.value) moveFocusSoon(selectedId.value);
    if (props.initialLegend) legendOpen.value = true;
    if (props.initialChainPick && selectedId.value) chainPicking.value = true;
    if (props.initialWorldMenu) worldMenuOpen.value = true;
    if (props.initialSwitchWorld) void nextTick(() => goToWorld(props.initialSwitchWorld!, null));
});

const initialRailHoverOnce = ref(props.initialRailHover);
watch(drawing, (d, prev) => {
    if (prev && d && prev.layout.dir !== d.layout.dir) initialRailHoverOnce.value = null;
});

/** 可用区（画布里的屏幕坐标），给验证量落点用。 */
const areaAttr = computed(() => {
    const a = availableArea();
    return [a.x0, a.y0, a.x1, a.y1].map(Math.round).join(",");
});
const mountedCardCount = computed(() => visibleNodes.value.length);
const mountedBlocks = computed(() => visibleNodes.value.filter((n) => n.kind === "scene").length);
/** 有问题记号的拍（图上，含屏外）：验证“记号数与检查数一致”用。 */
const problemBeatCount = computed(() => [...findIndex.value.problemsOf.entries()].filter(([, ps]) => ps.some((p) => PROBLEM_COUNTED[p])).length);
</script>


<template>
    <div
        data-own-find
        ref="rootRef"
        class="bn"
        :class="{'is-narrow': narrow, 'is-embedded': props.embedded, 'is-compact-head': props.compactHead}"
        :style="rootStyle"
        data-beat-net
        :data-dir="drawing?.layout.dir ?? dir"
        :data-dir-choice="dirChoice"
        :data-world="worldId"
        :data-scene-world="drawing?.worldId"
        :data-layout-busy="layoutBusy || undefined"
        :data-layout-ready="drawing ? (drawing.key === layoutKey ? 'true' : 'stale') : undefined"
        :data-morphing="transitioning ? 'true' : undefined"
        :data-elk-ms="drawing?.elkMs ?? undefined"
        :data-read-ms="drawing?.readMs ?? undefined"
        :data-zoom="vp.z.toFixed(3)"
        :data-selected="selectedId ?? undefined"
        :data-col-count="drawing?.layout.bands.length"
        :data-node-count="drawing?.layout.nodes.size"
        :data-ref-count="drawing?.layout.refs.length"
        :data-long-count="drawing?.layout.longEdges.length"
        :data-frame-count="drawing?.layout.frames.length"
        :data-placed-count="view.placed.length"
        :data-unplaced-count="view.unplaced.length"
        :data-scene-count="sceneCount"
        :data-suggest-count="suggestions.length"
        :data-mounted-count="mountedCardCount"
        :data-mounted-blocks="mountedBlocks"
        :data-rootless-count="checks.rootless.length"
        :data-check-total="checkTotal"
        :data-area="areaAttr"
        :data-problem-beats="problemBeatCount"
        :data-find-mode="hasFind ? findMode : undefined"
        :data-find-count="hasFind ? findMatch.ids.length : undefined"
        :data-find-passing="dimPaths ? dimPaths.passing.size : undefined"
        :data-only-count="onlySet?.size"
        :data-lit-count="selectionLit ? [...selectionLit.beats].filter((id) => id !== selectedId).length : undefined"
        :data-via-count="onlyPaths ? onlyPaths.via.length : undefined"
        :data-chain="chainTo ?? undefined"
        :data-chain-steps="chain ? chain.edges.length : chainTo ? 'none' : undefined"
        :data-history="backStack.length"
        :data-forward="forwardStack.length"
        :data-side-open="sideOpen ? 'true' : undefined"
        :data-side-tab="sideTab"
        :data-focused-beat="focusedBeat ?? undefined"
        :data-state-version="stateVersion"
        :data-layout-cache="`${layoutCache.count}/${layoutCache.weight}`"
        :data-past="past.length"
        :data-future="future.length"
        :data-typing="typing ? `${typing.mode}:${typing.beatId}` : undefined"
        :data-pick="pick ? `${pick.kind}:${pick.beatId}` : undefined"
        :data-pick-active="pick ? (pickActive ?? '') : undefined"
        :data-link-drag="linkDrag ? `${linkDrag.from}>${linkDrag.over ?? ''}` : undefined"
        :data-why-edit="whyEdit ? `${whyEdit.causeId}>${whyEdit.effectId}` : undefined"
        :data-refusal="refusal?.text"
        :data-recent="recent.ids.size > 0 ? [...recent.ids].join(',') : undefined"
        :data-beat-drag="beatDrag?.active ? (beatDrag.settling ? 'settling' : beatDrag.source.kind === 'scene' ? `scene:${beatDrag.source.sceneId}` : beatDrag.source.beatId) : undefined"
        :data-drop="beatDrag?.active && beatDrag.drop ? beatDrag.drop.target.kind : undefined"
        :data-drop-ok="beatDrag?.active && beatDrag.drop ? String(beatDrag.drop.ok) : undefined"
        :data-edit-open="editOpen && selectedId ? selectedId : undefined"
        :data-hand-count="beatState.crossOrder?.length || undefined"
        @keydown.capture="onRootKeydownCapture"
        @keydown="onRootKeydown"
        @pointerdown.capture="onRootPointerDown"
    >
        <!-- 因果景枢纽里的岛头：左边留给五个页签，其余按宽度收进“更多”；世界线跟着顶栏的胶囊，只在“更多”里再给一份 -->
        <header v-if="props.hub" class="bn-head is-hub" data-bn-region="head">
            <div class="bn-head-group is-start">
                <div class="bn-find-slot" data-bn-region="find">
                    <StoryBeatNetFind
                        ref="findRef"
                        :idx="idx"
                        :index="findIndex"
                        :query="findQuery"
                        :count="hasFind ? findMatch.ids.length : null"
                        :maybe="hasFind ? findMatch.maybe.size : 0"
                        :selected-id="selectedId"
                        :pick="pick?.where === 'find' ? pickView : null"
                        @update:query="setQuery"
                        @walk="stepResults"
                        @leave="leaveFind"
                        @pick-text="(t: string) => (pickText = t)"
                        @pick-move="onPickMove"
                        @pick-choose="choosePick"
                        @pick-highlight="(id: string) => (pickActive = id)"
                        @pick-cancel="endPick(true)"
                    />
                </div>
            </div>
            <div class="bn-head-group is-end">
                <slot name="hub-tools" :compact="rootW < 1120" />
                <SegmentedControl
                    v-if="rootW >= 1240"
                    :model-value="drawing?.layout.dir ?? dir"
                    :options="hubDirectionOptions"
                    size="sm"
                    :aria-label="bt('layout3')"
                    data-bn-direction
                    @update:model-value="(v) => (dirChoice = v as DirectionChoice)"
                />
                <button
                    type="button"
                    class="bn-checks nb-ui-focus-ring-offset"
                    :class="{'is-warn': checkTotal > 0}"
                    :aria-pressed="sideOpen && sideTab === 'checks'"
                    :title="bt('checksToFixF8ForThe', {checkTotal})"
                    data-bn-checks-trigger
                    @click="sideOpen && sideTab === 'checks' ? closeSide() : openSide('checks')"
                >
                    <span class="bn-checks-dot" aria-hidden="true" />
                    <span>{{ bt("checks") }}</span>
                    <span class="bn-checks-num" data-check-total>{{ checkTotal }}</span>
                </button>
                <Button
                    v-if="rootW >= 1000"
                    size="sm"
                    :variant="sideOpen && sideTab === 'beat' ? 'secondary' : 'ghost'"
                    focus-ring="inset"
                    icon-class="i-lucide-panel-right"
                    :aria-pressed="sideOpen && sideTab === 'beat'"
                    data-bn-side-toggle
                    @click="sideOpen && sideTab === 'beat' ? closeSide() : openSide('beat')"
                >{{ bt("thisBeat") }}</Button>
                <IconButton v-else size="sm" focus-ring="inset" icon-class="i-lucide-panel-right" :aria-label="sideOpen ? bt('closeDrawer') : bt('openDrawer')" :title="sideOpen ? bt('closeDrawer') : bt('openDrawer')" :aria-pressed="sideOpen" data-bn-side-toggle @click="toggleSide" />
                <template v-if="rootW >= 1120">
                    <IconButton size="sm" focus-ring="inset" icon-class="i-lucide-undo" :aria-label="bt('undo2')" :title="bt('undoCtrlZ')" :disabled="props.readonly || past.length === 0" data-bn-undo @click="undo" />
                    <IconButton size="sm" focus-ring="inset" icon-class="i-lucide-redo" :aria-label="bt('redo')" :title="bt('redoCtrlShiftZ')" :disabled="props.readonly || future.length === 0" data-bn-redo @click="redo" />
                </template>
                <span ref="moreAnchor" class="bn-legend-anchor">
                    <DropdownMenu v-model:open="moreMenuOpen" :items="moreMenuItems" align="end" @select="onMoreSelect">
                        <IconButton size="sm" focus-ring="inset" icon-class="i-lucide-ellipsis" :aria-label="bt('more2')" :title="bt('moreLayoutWorldLinesZoomLegend')" data-bn-more />
                    </DropdownMenu>
                </span>
                <!-- 空线上“建第一拍”已经是主按钮，这里不再放一颗 -->
                <template v-if="!isEmptyLine">
                    <Button v-if="!narrow" size="sm" variant="primary" icon-class="i-lucide-plus" :disabled="props.readonly" :title="props.readonlyReason ?? undefined" data-bn-record @click="recordBeat">{{ bt("newBeat2") }}</Button>
                    <IconButton v-else size="sm" variant="primary" icon-class="i-lucide-plus" :aria-label="bt('newBeat2')" :title="props.readonlyReason ?? bt('newBeat2')" :disabled="props.readonly" data-bn-record @click="recordBeat" />
                </template>
            </div>
        </header>
        <header v-else class="bn-head" data-bn-region="head" :data-plot-canvas-head="props.embedded ? '' : undefined">
            <div class="bn-head-group is-start">
                <template v-if="$slots['head-start']">
                    <slot name="head-start" />
                    <span class="bn-sep" aria-hidden="true" />
                </template>
                <DropdownMenu v-model:open="worldMenuOpen" :items="worldMenuItems" align="start" @select="(id: string) => goToWorld(id, null)">
                    <Button size="sm" variant="ghost" focus-ring="inset" icon-class="i-lucide-git-branch" :title="bt('worldLine', {world: activeWorld?.name ?? worldId})" :aria-label="bt('worldLine', {world: activeWorld?.name ?? worldId})" data-bn-world>
                        <span class="bn-world-name">{{ activeWorld?.name ?? worldId }}</span>
                    </Button>
                </DropdownMenu>

                <span class="bn-sep" aria-hidden="true" />

                <!-- 查找：一句话加条件芯片，结果进右边的侧栏（替掉原来的搜索、筛选） -->
                <div class="bn-find-slot" data-bn-region="find">
                    <StoryBeatNetFind
                        ref="findRef"
                        :idx="idx"
                        :index="findIndex"
                        :query="findQuery"
                        :count="hasFind ? findMatch.ids.length : null"
                        :maybe="hasFind ? findMatch.maybe.size : 0"
                        :selected-id="selectedId"
                        :pick="pick?.where === 'find' ? pickView : null"
                        @update:query="setQuery"
                        @walk="stepResults"
                        @leave="leaveFind"
                        @pick-text="(t: string) => (pickText = t)"
                        @pick-move="onPickMove"
                        @pick-choose="choosePick"
                        @pick-highlight="(id: string) => (pickActive = id)"
                        @pick-cancel="endPick(true)"
                    />
                </div>
            </div>

            <div class="bn-head-group is-end">
                <!-- 图例与按键：圆点是哪个标签、几种样子与线、记号、全部快捷键（窄顶栏里收进“更多”） -->
                <span v-if="!narrow" ref="legendAnchor" class="bn-legend-anchor">
                    <Button size="sm" :variant="legendOpen ? 'secondary' : 'ghost'" focus-ring="inset" icon-class="i-lucide-map" :aria-label="bt('legendAndKeys')" :title="bt('legendAndKeys2')" :aria-expanded="legendOpen" aria-haspopup="dialog" data-bn-legend-trigger @click="toggleLegend">
                        <span class="bn-btn-text">{{ bt("legend") }}</span>
                    </Button>
                </span>
                <!-- 检查：数字是要处理的（没有起因、没排先后供参考、不算）；点了打开侧栏的检查页签 -->
                <Button
                    size="sm"
                    :variant="sideOpen && sideTab === 'checks' ? 'secondary' : 'ghost'"
                    focus-ring="inset"
                    icon-class="i-lucide-list-checks"
                    :class="{'is-warn': checkTotal > 0}"
                    :aria-label="bt('checks')"
                    :title="bt('checksToFixF8ForThe', {checkTotal})"
                    :aria-pressed="sideOpen && sideTab === 'checks'"
                    data-bn-checks-trigger
                    @click="sideOpen && sideTab === 'checks' ? closeSide() : openSide('checks')"
                >
                    <span class="bn-btn-text">{{ bt("checks") }}</span>
                    <span v-if="checkTotal > 0" class="bn-warn-dot" aria-hidden="true" />
                    <span class="bn-num" data-check-total>{{ checkTotal }}</span>
                </Button>

                <span class="bn-sep" aria-hidden="true" />
                <!-- 排法：窄的顶栏里收进“更多” -->
                <SegmentedControl
                    v-if="!narrow"
                    :model-value="dirChoice"
                    :options="directionOptions"
                    size="xs"
                    variant="raised"
                    :aria-label="bt('layout3')"
                    class="bn-direction"
                    data-bn-direction
                    @update:model-value="(v) => (dirChoice = v as DirectionChoice)"
                />
                <IconButton v-if="!narrow" size="sm" focus-ring="inset" icon-class="i-lucide-wand-sparkles" :aria-label="bt('tidy')" :title="hasHandOrder ? bt('tidyClearHandArrangementColumns', {count: beatState.crossOrder?.length ?? 0}) : bt('tidyNothingWasArrangedByHand')" :disabled="props.readonly || !hasHandOrder" data-bn-reorganize @click="reorganize" />
                <span v-if="!narrow" class="bn-sep" aria-hidden="true" />
                <IconButton size="sm" focus-ring="inset" icon-class="i-lucide-arrow-left" :aria-label="bt('back')" :title="bt('backAlt')" :disabled="backStack.length === 0" data-bn-back @click="goBack" />
                <template v-if="!narrow">
                    <IconButton size="sm" focus-ring="inset" icon-class="i-lucide-undo" :aria-label="bt('undo2')" :title="bt('undoCtrlZ')" :disabled="props.readonly || past.length === 0" data-bn-undo @click="undo" />
                    <IconButton size="sm" focus-ring="inset" icon-class="i-lucide-redo" :aria-label="bt('redo')" :title="bt('redoCtrlShiftZ')" :disabled="props.readonly || future.length === 0" data-bn-redo @click="redo" />
                </template>
                <span v-else ref="moreAnchor" class="bn-legend-anchor">
                    <DropdownMenu v-model:open="moreMenuOpen" :items="moreMenuItems" align="end" @select="onMoreSelect">
                        <IconButton size="sm" focus-ring="inset" icon-class="i-lucide-ellipsis" :aria-label="bt('more2')" :title="bt('moreUndoRedoLayoutZoomLegend')" data-bn-more />
                    </DropdownMenu>
                </span>
                <span class="bn-sep" aria-hidden="true" />
                <IconButton
                    size="sm"
                    focus-ring="inset"
                    :icon-class="narrow ? (sideOpen ? 'i-lucide-panel-bottom-close' : 'i-lucide-panel-bottom-open') : sideOpen ? 'i-lucide-panel-right-close' : 'i-lucide-panel-right-open'"
                    :aria-label="sideOpen ? bt('collapseSidePanel') : bt('openSidePanel')"
                    :title="sideOpen ? bt('collapseSidePanel') : bt('openSidePanel')"
                    :aria-pressed="sideOpen"
                    data-bn-side-toggle
                    @click="toggleSide"
                />
                <template v-if="$slots['head-end']">
                    <span class="bn-sep" aria-hidden="true" />
                    <slot name="head-end" />
                </template>
            </div>
        </header>

        <div class="bn-body">
        <!-- 画布在 Tab 顺序里只占一站：有选中时那一拍是停靠点（画布本身不进 Tab 顺序），没有选中时画布本身是，键盘进来落在视野中间那一拍 -->
        <div
            ref="canvasRef"
            class="bn-canvas"
            :tabindex="selectedBeat ? -1 : 0"
            :class="[`is-${drawing?.layout.dir ?? dir}`, {'is-panning': isPanning, 'is-picking': chainPicking, 'is-linking': Boolean(pick || linkDrag), 'is-dragging': Boolean(beatDrag?.active && !beatDrag.settling)}]"
            :aria-label="bt('causalNetGraph')"
            data-bn-canvas
            data-bn-region="canvas"
            @wheel="onWheel"
            @pointerdown="onCanvasPointerDown"
            @pointermove="onCanvasPointerMove"
            @pointerup="onCanvasPointerUp"
            @pointercancel="onCanvasPointerUp"
            @lostpointercapture="onCanvasPointerUp"
            @keydown="onCanvasKeydown"
            @focus="onCanvasFocus"
            @focusout="onCanvasFocusOut"
            @contextmenu="onCanvasContextMenu"
            @dblclick="onCanvasDblClick"
        >
            <!-- 拖着改先后时盖一层：指针一路是“抓着”，下面的卡、按钮不出悬停样子（指针事件照旧交给画布，见 setPointerCapture） -->
            <div v-if="beatDrag?.active && !beatDrag.settling" class="bn-drag-shield" aria-hidden="true" />
            <Transition name="bn-appear">
                <div
                    v-if="drawing"
                    ref="worldRef"
                    class="bn-world"
                    data-bn-layer
                    :data-layout-dir="drawing.layout.dir"
                    :class="{'is-moving': isMoving}"
                    :style="{transform: worldTransform}"
                >
                    <!-- 子世界线：继承来的几段铺一层很淡的底，段与段之间（切口）一道虚线 -->
                    <div
                        v-for="w in worldBands"
                        :key="`wb${w.key}`"
                        class="bn-worldband"
                        :class="[`is-${drawing.layout.dir}`, {'is-own': w.own}]"
                        :style="drawing.layout.dir === 'horizontal' ? {left: `${w.start}px`, width: `${w.end - w.start}px`, top: '-2000px', height: `${drawing.layout.height + 4000}px`} : {top: `${w.start}px`, height: `${w.end - w.start}px`, left: '-2000px', width: `${drawing.layout.width + 4000}px`}"
                        :data-world-band="w.worldId"
                        :data-world-own="w.own || undefined"
                        aria-hidden="true"
                    />
                    <!-- 提示合成一场的一段：虚线框，左上角是入口（纵向时在左边一栏） -->
                    <div
                        v-for="f in visibleFrames"
                        :key="f.frame.id"
                        class="bn-frame"
                        :class="[`is-${drawing.layout.dir}`, {'is-dimmed': f.frame.beatIds.every(isBeatDimmed)}]"
                        :style="{left: `${f.x}px`, top: `${f.y}px`, width: `${f.w}px`, height: `${f.h}px`}"
                        :data-frame-id="f.frame.id"
                        :data-frame-beats="f.frame.beatIds.join(',')"
                    >
                        <div class="bn-frame-head">
                            <IconButton
                                v-if="drawing.layout.dir === 'vertical'"
                                size="xs"
                                variant="accent"
                                focus-ring="inset"
                                tabindex="-1"
                                icon-class="i-lucide-combine"
                                :aria-label="bt('mergeIntoAScene2')"
                                :title="bt('mergeIntoAScene2')"
                                data-frame-control
                                data-suggest-entry
                                @click.stop="openMerge(f, $event)"
                            />
                            <Button v-else size="xs" variant="ghost" focus-ring="inset" icon-class="i-lucide-combine" class="bn-suggest-entry" tabindex="-1" data-frame-control data-suggest-entry @click.stop="openMerge(f, $event)">{{ bt("mergeIntoAScene2") }}</Button>
                        </div>
                    </div>
                    <div
                        v-for="f in decisionFrames"
                        :key="f.id"
                        class="bn-decision"
                        :style="{left: `${f.x}px`, top: `${f.y}px`, width: `${f.w}px`, height: `${f.h}px`}"
                        :data-decision="f.id"
                    >
                        <span class="bn-decision-label">{{ f.label }}</span>
                    </div>
                    <svg class="bn-svg" :width="drawing.layout.width" :height="drawing.layout.height" aria-hidden="true" data-bn-lines>
                        <defs>
                            <marker :id="markerId('arrow')" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="9" markerHeight="9" orient="auto-start-reverse"><path d="M 1 1.2 L 9 5 L 1 8.8 z" class="bn-marker" /></marker>
                            <marker :id="markerId('lit')" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="10" markerHeight="10" orient="auto-start-reverse"><path d="M 1 1.2 L 9 5 L 1 8.8 z" class="bn-marker-lit" /></marker>
                            <marker :id="markerId('warn')" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="10" markerHeight="10" orient="auto-start-reverse"><path d="M 1 1.2 L 9 5 L 1 8.8 z" class="bn-marker-warn" /></marker>
                            <marker :id="markerId('conn')" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 1 1.2 L 9 5 L 1 8.8 z" class="bn-marker-conn" /></marker>
                            <marker :id="markerId('link')" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="10" markerHeight="10" orient="auto-start-reverse"><path d="M 1 1.2 L 9 5 L 1 8.8 z" class="bn-marker-link" /></marker>
                            <marker :id="markerId('link-no')" viewBox="0 0 10 10" refX="9" refY="5" markerUnits="userSpaceOnUse" markerWidth="10" markerHeight="10" orient="auto-start-reverse"><path d="M 1 1.2 L 9 5 L 1 8.8 z" class="bn-marker-link-no" /></marker>
                        </defs>
                        <path
                            v-for="e in visibleConnectors"
                            :key="e.id"
                            :d="e.d"
                            class="bn-conn"
                            :class="connectorClass(e)"
                            :marker-end="`url(#${markerId('conn')})`"
                            :data-conn-id="e.id"
                        />
                        <path
                            v-for="e in visibleEdges"
                            :key="e.id"
                            :d="e.d"
                            class="bn-edge"
                            :class="[edgeClass(e), {'is-inner': e.kind === 'inner'}]"
                            :marker-end="edgeMarker(e)"
                            :data-edge-id="e.id"
                            :data-edge-source="e.sourceId"
                            :data-edge-target="e.targetId"
                            :data-edge-members="e.members.length"
                            :data-edge-span="e.span"
                            :data-edge-via="e.via"
                            :data-edge-lit="edgeLit(e) || undefined"
                        />
                        <!-- 线的悬停与点击：每条线一条透明的粗线接指针（线本身太细，难点中）；点了跳到另一头 -->
                        <g class="bn-edge-hits">
                            <path
                                v-for="e in [...visibleEdges, ...shownLongEdges]"
                                :key="`hit${e.id}`"
                                :d="e.d"
                                class="bn-edge-hit"
                                :data-edge-hit="e.id"
                                @pointerenter="onEdgeEnter(e, $event)"
                                @pointerleave="onEdgeLeave"
                            />
                        </g>
                        <g class="bn-long-edges">
                            <path
                                v-for="e in shownLongEdges"
                                :key="e.id"
                                :d="e.d"
                                class="bn-edge is-long"
                                :class="edgeClass(e)"
                                :marker-end="edgeMarker(e)"
                                :data-edge-id="e.id"
                                :data-edge-span="e.span"
                                data-edge-long
                                :data-edge-lit="edgeLit(e) || undefined"
                            />
                        </g>
                    </svg>
                    <div class="bn-labels">
                        <span v-for="e in viaLabels" :key="`v${e.id}`" class="bn-via" :style="{left: `${e.mid.x}px`, top: `${e.mid.y}px`}" :data-via-label="e.id">{{ bt("viaBeats", {count: e.via ?? 0}) }}</span>
                        <span v-for="w in whyLabels" :key="`w${w.id}`" class="bn-why" :class="{'is-dot': w.dot}" :style="{left: `${w.x}px`, top: `${w.y}px`}" :data-why="w.id" :data-why-dot="w.dot || undefined" :title="w.dot ? bt('why', {text: w.text}) : undefined"><span v-if="w.dot" class="i-lucide-quote bn-why-ico" aria-hidden="true" /><template v-else>{{ w.text }}</template></span>
                    </div>
                    <div
                        v-for="n in visibleNodes"
                        :key="n.id"
                        class="bn-card-slot"
                        :class="{'is-scene': n.kind === 'scene', 'is-drag-src': beatDrag?.active && beatDrag.source.nodeId === n.id && !(beatDrag.source.kind === 'beat' && beatDrag.source.row)}"
                        :style="{left: `${n.x}px`, top: `${n.y}px`, width: `${n.w}px`, height: `${n.h}px`}"
                        :data-node-id="n.id"
                        :data-beat-id="n.kind === 'beat' ? n.id : undefined"
                        :data-scene-id="n.kind === 'scene' ? n.sceneId : undefined"
                        :data-scene-beats="n.kind === 'scene' ? n.beatIds.join(',') : undefined"
                        :data-lit-beats="n.kind === 'scene' ? litCountOf(n) : undefined"
                        :data-col="n.col"
                        :data-world-x="Math.round(n.x)"
                        :data-world-y="Math.round(n.y)"
                        :data-lit="isNodeLit(n) || undefined"
                        :data-dim="isNodeDimmed(n) || undefined"
                        @pointerdown="onNodePointerDown(n, $event)"
                    >
                        <StoryBeatNetCard
                            v-if="n.kind === 'beat'"
                            :text="drawnBeat(n.id).text"
                            :description="drawnBeat(n.id).description"
                            :look="beatLook(idx, drawnBeat(n.id))"
                            :tags="cardTags(drawnBeat(n.id))"
                            :tell-note="tellingNote(idx, n.id)"
                            :time-label="timeOf(n.id)?.label ?? null"
                            :time-is-quote="timeOf(n.id)?.quoteOnly ?? false"
                            :standalone="drawnBeat(n.id).standalone ?? false"
                            :opening="drawnBeat(n.id).opening ?? false"
                            :unplaced="n.unplaced"
                            :selected="n.id === selectedId"
                            :lit="isBeatLit(n.id)"
                            :dimmed="isBeatDimmed(n.id)"
                            :hit="findHit(n.id)"
                            :maybe="findMaybe(n.id)"
                            :passing="findPassing(n.id)"
                            :warn="isWarnBeat(n.id)"
                            :layer-mark="layerMarkOf(n.id)"
                            :problems="problemTextOf(n.id)"
                            :time-conflict="timeOf(n.id)?.state === 'conflict'"
                            :tab-stop="n.id === selectedId"
                            :kbd="focusedBeat === n.id && kbdMode"
                            :people="peopleText(drawnBeat(n.id))"
                            :actor="actorOf(n.id)"
                            :touched="hoverEnds.has(n.id)"
                            :recent="recent.pulse.has(n.id)"
                            @click.stop="(ev: MouseEvent) => onBeatClick(n.id, ev)"
                            @keydown="onCardKeydown($event, n.id)"
                            @focus="onBeatFocus(n.id)"
                            @problem="onProblemMark(n.id)"
                            @mouseenter="hoveredBeat = n.id"
                            @mouseleave="hoveredBeat = null"
                        />
                        <StoryBeatNetSceneCard
                            v-else
                            :title="idx.sceneById.get(n.sceneId!)?.title ?? n.sceneId ?? ''"
                            :place="idx.sceneById.get(n.sceneId!)?.place ?? ''"
                            :rows="blockRows.get(n.id) ?? []"
                            @select="onBeatClick"
                            @focus="onBeatFocus"
                            @problem="onProblemMark"
                            @hover="(id: string | null) => (hoveredBeat = id)"
                        />
                    </div>
                    <div
                        v-for="r in visibleRefs"
                        :key="r.ref.id"
                        class="bn-ref-slot"
                        :style="{left: `${r.x}px`, top: `${r.y}px`, width: `${r.w}px`, height: `${r.h}px`}"
                        :data-ref-id="r.ref.id"
                        :data-ref-kind="r.ref.kind"
                        :data-ref-host="r.ref.hostId"
                        :data-ref-host-beat="r.ref.hostBeatId"
                        :data-ref-key="refMatchKey(r.ref)"
                        :data-ref-items="r.ref.items.map((i) => i.beatId).join(',')"
                        :data-ref-edges="r.ref.items.map((i) => i.edgeId ?? '').filter(Boolean).join(',') || undefined"
                    >
                        <StoryBeatNetRefNode
                            :kind="r.ref.kind"
                            :horizontal="drawing.layout.dir === 'horizontal'"
                            :items="refItemsOf(r.ref)"
                            :earlier="r.ref.otherEarlier ?? r.ref.side === 'before'"
                            :head="refHeadOf(r.ref)"
                            :lit="refLit(r.ref)"
                            :dimmed="refDimmed(r.ref)"
                            :open="refMenu?.ref.id === r.ref.id"
                            @activate="(id: string | null, ev: MouseEvent) => onRefActivate(r.ref, id, ev)"
                            @peek="(id: string | null, el: HTMLElement | null) => onRefPeek(r.ref, id, el)"
                        />
                    </div>

                    <!-- 编辑（第八段）：挑一拍与拖连接点时指针下的那一拍、预览线、连接点、就地打字、“为什么”、被拒的原因 -->
                    <div
                        v-if="targetHint"
                        class="bn-target"
                        :class="targetHint.ok ? 'is-ok' : 'is-no'"
                        :style="{left: `${targetHint.box.x}px`, top: `${targetHint.box.y}px`, width: `${targetHint.box.w}px`, height: `${targetHint.box.h}px`}"
                        aria-hidden="true"
                        data-bn-target
                        :data-target-beat="targetHint.id"
                        :data-target-ok="targetHint.ok ? 'true' : 'false'"
                    >
                        <span v-if="targetHint.label" class="bn-target-label">
                            <span v-if="!targetHint.ok" class="i-lucide-ban bn-target-ico" />
                            {{ targetHint.label }}
                        </span>
                    </div>
                    <svg v-if="linkPreview" class="bn-linkline" :width="drawing.layout.width" :height="drawing.layout.height" aria-hidden="true" data-bn-linkline>
                        <path :d="linkPreview.d" class="bn-linkline-path" :class="{'is-no': !linkPreview.ok}" :marker-end="`url(#${markerId(linkPreview.ok ? 'link' : 'link-no')})`" />
                    </svg>
                    <span
                        v-for="p in ports"
                        :key="`port${p.beatId}`"
                        class="bn-port"
                        :class="{'is-active': p.active}"
                        :style="{left: `${p.x}px`, top: `${p.y}px`}"
                        :title="bt('dragToAnotherBeatToMake')"
                        aria-hidden="true"
                        data-bn-port
                        :data-port-beat="p.beatId"
                        @pointerdown="onPortDown(p.beatId, $event)"
                        @pointerenter="portHover = p.beatId"
                        @pointerleave="portHover = null"
                    />
                    <div
                        v-if="typing && typingBox"
                        :key="`typing${typing.beatId}`"
                        class="bn-typing"
                        :style="{transform: `translate(${typingBox.x}px, ${typingBox.y}px)`, width: `${typingBox.w}px`, height: `${typingBox.h}px`}"
                        data-bn-typing
                        :data-typing-beat="typing.beatId"
                    >
                        <StoryBeatNetInline
                            ref="inlineRef"
                            v-model="typingText"
                            kind="beat"
                            :size="typingBox.size"
                            :label="typing.mode === 'rename' ? bt('editSentence') : bt('newBeatOneSentence')"
                            :placeholder="typing.mode === 'rename' ? (idx.beatById.get(typing.beatId)?.text ?? '') : bt('whatHappensInThisBeat')"
                            :meta="typingMeta"
                            :select-all="typing.mode === 'rename'"
                            @commit="commitTyping()"
                            @cancel="cancelTyping()"
                            @next="(how: CreateHow) => commitTyping(how)"
                            @blur="onTypingBlur"
                        />
                    </div>
                    <div v-if="whyEdit && whyAt" :key="`why${whyEdit.causeId}>${whyEdit.effectId}`" class="bn-whyedit" :style="{transform: `translate(${whyAt.x}px, ${whyAt.y}px)`}" data-bn-why-edit>
                        <StoryBeatNetInline v-model="whyText" kind="why" :label="bt('why2')" :placeholder="bt('whyOptional2')" @commit="commitWhy" @cancel="skipWhy" @blur="commitWhy" />
                    </div>
                    <Transition name="bn-fade">
                        <div v-if="refusal && refusalAt" :key="refusal.token" class="bn-refusal" :style="{left: `${refusalAt.x}px`, top: `${refusalAt.y}px`}" role="status" data-bn-refusal>
                            <span class="i-lucide-ban bn-refusal-ico" aria-hidden="true" />{{ refusal.text }}
                        </div>
                    </Transition>

                    <!-- 拖动改先后与手摆（第九段）：落点（两列之间与块里两行之间的插入线、亮起来的那一列、手摆的插入线）、挡着的那一拍、原来的地方、虚影 -->
                    <template v-if="beatDrag?.active">
                        <div v-if="dragDropBox && !beatDrag.settling" class="bn-drop" :class="[`is-${dragDropBox.kind}`, {'is-no': !beatDrag.drop?.ok, 'is-over': (beatDrag.drop?.target.kind === 'hand' && drawing?.layout.dir === 'horizontal') || (beatDrag.drop?.target.kind === 'slot' && beatDrag.drop.target.slot.kind === 'row')}]" :style="rectStyle(dragDropBox.rect)" aria-hidden="true" data-bn-drop-mark :data-drop-mark="dragDropBox.kind" />
                        <div v-if="dropBlocker" class="bn-blocker" :style="rectStyle(dropBlocker.box)" aria-hidden="true" data-bn-blocker :data-blocker-beat="dropBlocker.id" />
                        <div v-if="!beatDrag.settling" class="bn-dragfrom" :class="{'is-row': beatDrag.source.kind === 'beat' && beatDrag.source.row}" :style="rectStyle(beatDrag.box)" aria-hidden="true" />
                        <div
                            v-if="ghostAt"
                            class="bn-lift"
                            :class="{'is-settling': beatDrag.settling, 'is-scene': beatDrag.source.kind === 'scene', 'is-row': beatDrag.source.kind === 'beat' && beatDrag.source.row, 'is-unplaced': beatDrag.source.kind === 'beat' && beatDrag.source.unplaced && !(beatDrag.drop?.ok && beatDrag.drop.target.kind === 'slot')}"
                            :style="{transform: `translate(${ghostAt.x}px, ${ghostAt.y}px) rotate(${beatDrag.settling ? 0 : -1}deg)`, width: `${ghostAt.w}px`, height: `${beatDrag.source.kind === 'scene' ? 44 : Math.min(ghostAt.h, 120)}px`}"
                            aria-hidden="true"
                            data-bn-lift
                        >
                            <span class="bn-lift-text">{{ beatDrag.text }}</span>
                            <span v-if="beatDrag.source.kind === 'scene'" class="bn-lift-count">{{ bt("beats", {count: idx.beatsByScene.get(beatDrag.source.sceneId)?.length ?? 0}) }}</span>
                            <span v-if="beatDrag.drop && !beatDrag.settling" class="bn-lift-label" :class="{'is-no': !beatDrag.drop.ok && beatDrag.drop.target.kind !== 'stay', 'is-quiet': beatDrag.drop.target.kind === 'stay', 'is-clamped': Boolean(beatDrag.drop.blocker && beatDrag.drop.ok)}" data-bn-drop-label>
                                <span v-if="beatDrag.drop.blocker" class="i-lucide-octagon-minus bn-lift-ico" />{{ beatDrag.drop.label }}
                            </span>
                        </div>
                    </template>
                </div>
            </Transition>
            <!-- 被拒的那一拍不在图上时：原因贴在画布顶上 -->
            <Transition name="bn-fade">
                <div v-if="refusal && !refusalAt" :key="refusal.token" class="bn-refusal is-screen" :style="sideVars" role="status" data-bn-refusal>
                    <span class="i-lucide-ban bn-refusal-ico" aria-hidden="true" />{{ refusal.text }}
                </div>
            </Transition>

            <!-- 排版没出来之前：骨架 -->
            <Transition name="bn-fade">
                <div v-if="!drawing && !layoutError && !isEmptyLine" class="bn-loading" data-bn-loading>
                    <div class="bn-loading-graph" :class="`is-${dir}`">
                        <div v-for="i in 7" :key="i" class="bn-loading-card bn-skel-block" :class="`is-${i}`" :style="{width: `${CARD.w * 0.62}px`, height: `${CARD.h * 0.62}px`}" aria-hidden="true" />
                    </div>
                </div>
            </Transition>
            <!-- 空线引导：这条线还没有拍时，直接提供建第一拍入口 -->
            <div v-if="isEmptyLine && !layoutBusy && !layoutError" class="bn-empty-line" data-bn-control data-bn-empty-line>
                <p class="bn-empty-title">{{ bt("noBeatsOnThisWorldLine") }}</p>
                <p class="bn-empty-hint">{{ bt("createTheFirstOneOrDouble") }}</p>
                <Button size="sm" variant="primary" icon-class="i-lucide-plus" :disabled="props.readonly" data-bn-create-first @click="createFirstBeat">{{ bt("createTheFirstBeat") }}</Button>
            </div>
            <!-- 状态行提示（撤销/重做/跨页或被拒带操作提示） -->
            <Transition name="bn-fade">
                <div v-if="store.notice.value" class="bn-notice" :class="`is-${store.notice.value.tone}`" :style="sideVars" role="status" aria-live="polite" data-bn-control data-bn-notice>
                    <span class="bn-notice-text">{{ store.notice.value.text }}</span>
                    <Button v-if="store.notice.value.action" size="xs" variant="secondary" data-bn-notice-action @click="store.notice.value.action!.run()">{{ store.notice.value.action.label }}</Button>
                    <IconButton size="xs" focus-ring="inset" icon-class="i-lucide-x" :aria-label="bt('dismiss')" @click="store.clearNotice(store.notice.value.id)" />
                </div>
            </Transition>
            <!-- 换一版时：旧的一版照常能看能点，右上角转着 -->
            <Transition name="bn-fade">
                <div v-if="drawing && layoutBusy" class="bn-busy" :style="sideVars" data-bn-busy>
                    <span class="i-lucide-loader-2 bn-spin" aria-hidden="true" />
                    <span>{{ bt("layingOut") }}</span>
                </div>
            </Transition>
            <div v-if="layoutError" class="bn-error" data-bn-control data-bn-error>
                <span class="i-lucide-triangle-alert bn-error-ico" aria-hidden="true" />
                <span class="bn-error-text">{{ bt("couldntLayOutTheGraph", {layoutError}) }}</span>
                <Button size="xs" variant="secondary" @click="requestLayout">{{ bt("tryAgain") }}</Button>
            </div>

            <!-- 标尺：写时间（横向贴顶一行，纵向贴左一栏），没有时间的地方空着；子世界线另多一行写哪一段与哪条线相同 -->
            <div v-if="drawing && (hasRuler || worldBands.length > 0)" class="bn-ruler" :class="`is-${drawing.layout.dir}`" :style="rulerVars" aria-hidden="true" data-bn-ruler>
                <span
                    v-for="w in worldSegs"
                    :key="w.key"
                    class="bn-ruler-world"
                    :class="{'is-own': w.own}"
                    :style="drawing.layout.dir === 'horizontal' ? {left: `${w.start}px`, width: `${w.size}px`} : {top: `${w.start}px`, height: `${w.size}px`}"
                    :data-ruler-world="w.key"
                >
                    <span class="bn-ruler-world-text" :style="{transform: drawing.layout.dir === 'horizontal' ? `translateX(${w.textOffset}px)` : `translateY(${w.textOffset}px)`}">{{ w.label }}</span>
                </span>
                <span
                    v-for="s in rulerSegs"
                    :key="s.key"
                    class="bn-ruler-seg"
                    :style="drawing.layout.dir === 'horizontal' ? {left: `${s.start}px`, width: `${s.size}px`} : {top: `${s.start}px`, height: `${s.size}px`}"
                    :data-ruler-time="s.label"
                >
                    <span class="bn-ruler-text" :style="{transform: drawing.layout.dir === 'horizontal' ? `translateX(${s.textOffset}px)` : `translateY(${s.textOffset}px)`}">{{ s.label }}</span>
                </span>
            </div>

            <!-- 线出了可用区的那一头：贴着边的签，写那一头是谁、多远，点了跳过去 -->
            <div class="bn-exits" :class="{'is-moving': isMoving}">
                <div
                    v-for="t in exitTags"
                    :key="t.key"
                    class="bn-exit"
                    :class="[`is-${t.side}`, {'is-hover': t.hover, 'is-compact': t.compact}]"
                    :style="exitTagStyle(t)"
                    :title="t.compact ? bt('text2', {code: t.role, detail: t.text}) : undefined"
                    role="button"
                    tabindex="-1"
                    :aria-label="bt('jumpThere', {role: t.role, text: t.text})"
                    data-bn-control
                    :data-exit-beat="t.beatId"
                    :data-exit-side="t.side"
                    @click.stop="navigateTo(t.beatId, {focus: true})"
                    @mouseenter="onExitPeek(t, $event.currentTarget as HTMLElement)"
                    @mouseleave="onExitPeek(null, null)"
                >
                    <span class="bn-exit-ico" :class="EXIT_ICON[t.side]" aria-hidden="true" />
                    <span v-if="!t.compact" class="bn-exit-body">
                        <span class="bn-exit-text">{{ t.text }}</span>
                        <span class="bn-exit-meta">{{ t.meta }}</span>
                    </span>
                </div>
            </div>

            <!-- 选中栏：贴边的一条（横排在全书轨上面，纵排贴下沿），占自己的一条；窄画布里分两行 -->
            <Transition name="bn-rise">
                <div
                    v-if="selectedBeat"
                    class="bn-selbar"
                    :class="[`is-${drawing?.layout.dir ?? dir}`, {'is-narrow': narrow, 'is-corner': sideRight === 0 && !editOpen}]"
                    :style="sideVars"
                    data-bn-control
                    data-bn-selbar
                >
                    <div class="bn-selbar-main">
                        <span class="bn-selbar-dot" aria-hidden="true" />
                        <span class="bn-selbar-text" :class="{'is-draft': typing?.beatId === selectedBeat.id && typing.mode === 'create'}" :title="selectedBeat.text" data-bn-selbar-text>{{ typing?.beatId === selectedBeat.id ? typingText || bt("newBeat") : selectedBeat.text }}</span>
                        <Button v-if="selectedProblems.length > 0" size="xs" variant="ghost" icon-class="i-lucide-triangle-alert" class="bn-selbar-problem" :title="selectedProblems.map((p) => PROBLEM_HINT[p]).join(bt('text12'))" data-bn-selbar-problem @click="onProblemMark(selectedBeat.id, $event.currentTarget as HTMLElement)">
                            {{ PROBLEM_LABEL[selectedProblems[0]!] }}
                        </Button>
                    </div>
                    <div class="bn-selbar-tools">
                        <!-- 编辑：建拍、接因果、改一句话、开端、场、删（同右键一拍的菜单，项上写快捷键） -->
                        <DropdownMenu :items="selbarMenuItems" align="end" side="top" @select="(id: string) => onBeatMenu(selectedBeat!.id, id)">
                            <IconButton v-if="narrow" size="xs" focus-ring="inset" icon-class="i-lucide-pencil" :aria-label="bt('editThisBeat2')" :title="bt('editThisBeatOrRightClick')" data-bn-selbar-edit />
                            <Button v-else size="xs" variant="ghost" focus-ring="inset" icon-class="i-lucide-pencil" class="bn-selbar-edit" :title="bt('editThisBeatOrRightClick')" data-bn-selbar-edit>{{ bt("edit") }}</Button>
                        </DropdownMenu>
                        <span class="bn-selbar-sep" aria-hidden="true" />
                        <template v-if="chainTo">
                            <span class="bn-selbar-stat" data-bn-selbar-chain>{{ chain ? bt("causalChainSteps", {count: chain.edges.length}) : bt("noCausalChain") }}</span>
                            <IconButton size="xs" focus-ring="inset" icon-class="i-lucide-route-off" :aria-label="bt('closeCausalChain')" :title="bt('closeCausalChainEsc')" @click="clearChain" />
                        </template>
                        <template v-else-if="chainPicking">
                            <span class="bn-selbar-stat is-picking" data-bn-chain-picking>{{ bt("clickAnotherBeat") }}</span>
                            <Button size="xs" variant="ghost" focus-ring="inset" :title="bt('stopLookingForACausalChain')" data-bn-chain-cancel @click="chainPicking = false">{{ bt("cancel") }}</Button>
                        </template>
                        <template v-else>
                            <SegmentedControl :model-value="layerMode" :options="layerOptions" size="xs" variant="raised" :aria-label="bt('lit')" data-bn-layer-mode @update:model-value="(v) => (layerMode = v as LayerMode)" />
                            <Transition name="bn-fade">
                                <SegmentedControl v-if="layerMode !== 'direct'" :model-value="layerDepth" :options="depthOptions" size="xs" variant="raised" :aria-label="bt('levels2')" data-bn-layer-depth @update:model-value="(v) => (layerDepth = Number(v))" />
                            </Transition>
                            <Transition name="bn-fade">
                                <span v-if="layerStats" class="bn-selbar-stat" data-bn-layer-stats>
                                    <span>{{ bt("beats", {count: layerStats.count}) }}</span>
                                    <Button v-if="layerStats.off > 0" size="xs" variant="ghost" class="bn-selbar-off" :data-bn-layer-off="layerStats.off" @click="openSide('beat')">{{ bt("offScreen", {off: layerStats.off}) }}</Button>
                                </span>
                            </Transition>
                            <span class="bn-selbar-sep" aria-hidden="true" />
                            <Button size="xs" variant="ghost" icon-class="i-lucide-route" class="bn-selbar-chain" :title="bt('causalChainClickAnotherBeatTo')" data-bn-chain-pick @click="chainPicking = true">{{ bt("causalChain") }}</Button>
                        </template>
                        <IconButton size="xs" focus-ring="inset" icon-class="i-lucide-focus" :aria-label="bt('fitTheSelectedBeats')" :title="bt('fitTheSelectedBeatsShift2')" data-bn-zoom-fit @click="fitSelection" />
                    </div>
                    <IconButton size="xs" focus-ring="inset" icon-class="i-lucide-x" class="bn-selbar-close" :aria-label="bt('clearSelection')" :title="bt('clearSelectionEsc')" @click="selectBeat(null)" />
                </div>
            </Transition>

            <!-- 全书轨：横排贴下沿、纵排贴右边；缩放在它的一头 -->
            <StoryBeatNetRail
                v-if="rail && drawing"
                class="bn-rail"
                :class="`is-${drawing.layout.dir}`"
                :style="sideVars"
                :orientation="drawing.layout.dir"
                :thin="railThin"
                :base="rail"
                :marks="railMarks"
                :window="railWin"
                :describe="railDescribe"
                :inherited="railInherited"
                :initial-hover="initialRailHoverOnce"
                @jump="onRailJump"
                @dragstart="onRailDragStart"
                @drag="onRailDrag"
                @dragend="onRailDragEnd"
                @mark="onRailMark"
                @step="onRailStep"
            >
                <template v-if="!railThin" #tools>
                    <IconButton size="xs" focus-ring="inset" icon-class="i-lucide-minus" :aria-label="bt('zoomOut')" :title="bt('zoomOutScrollDown')" :disabled="vp.z <= ZOOM.min + 0.001" data-bn-zoom-out @click="zoomBy(1 / 1.2)" />
                    <Button size="xs" variant="ghost" focus-ring="inset" class="bn-zoom-pct" :aria-label="bt('zoomClickFor100', {zoomPercent})" :title="bt('backTo100Shift0')" data-bn-zoom-reset @click="zoomReset">{{ zoomPercent }}</Button>
                    <IconButton size="xs" focus-ring="inset" icon-class="i-lucide-plus" :aria-label="bt('zoomIn')" :title="bt('zoomInScrollUp')" :disabled="vp.z >= ZOOM.max - 0.001" data-bn-zoom-in @click="zoomBy(1.2)" />
                </template>
            </StoryBeatNetRail>
        </div>

        <!-- 侧栏：结果、大纲、检查、这一拍（宽的画布贴右边，窄的从下往上拉） -->
        <StoryBeatNetSide
            ref="sideRef"
            :open="sideOpen"
            :tab="sideTab"
            :drawer="narrow"
            :width="SIDE_W"
            :top="rulerSize.h + SIDE_GAP"
            :readonly="props.readonly"
            :drawer-h="drawerH"
            :results="resultsData"
            :outline="outlineData"
            :checks="checksData"
            :beat="beatPanel"
            :check-total="checkTotal"
            @update:tab="(t: SideTab) => openSide(t)"
            @close="closeSide"
            @update:drawer-h="(h: number) => (drawerH = h)"
            @activate="onSideActivate"
            @toggle="onSideToggle"
            @step="onSideStep"
            @mode="(m: FindMode) => (findMode = m)"
            @quick="onQuick"
            @world="goToWorld"
            @go="(id: string) => navigateTo(id)"
            @problem="goCheck"
            @layer="onSideLayer"
            @merge="mergeSelected"
            @chain-clear="clearChain"
            @fix="onCheckFix"
            @edit="onSideEdit"
            @why="openWhy"
            @unlink="unlink"
        />

        <!-- 编辑一拍的窗口（第九段）：传送进画布右边（窄画布下面）留出的这一条，居中在这里，不挡正在改的那一拍 -->
        <div :id="editDockId" class="bn-edit-dock" :class="{'is-narrow': narrow, 'is-open': editOpen}" :style="editDockStyle" data-bn-edit-dock />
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
            :initial-time-text="editTimeText"
            :tellings="realEditHost.tellings.value"
            :perspectives="realEditHost.perspectives.value"
            :telling-go="store.arrangeOpen.value"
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
            @telling-go="(tid: string) => { realEditHost.handlers.tellingGo(tid); const ch = idx.state.tellings.find((t) => t.id === tid)?.chapterId; emit('open-arrange', ch); }"
            @telling-perspective="realEditHost.handlers.tellingPerspective"
            @telling-remove="realEditHost.handlers.tellingRemove"
        >
            <template #pick>
                <StoryBeatNetFind
                    ref="editFindRef"
                    :idx="idx"
                    :index="findIndex"
                    :query="EMPTY_QUERY"
                    :count="null"
                    :selected-id="selectedId"
                    :pick="pickView"
                    @pick-text="(t: string) => (pickText = t)"
                    @pick-move="onPickMove"
                    @pick-choose="choosePick"
                    @pick-highlight="(id: string) => (pickActive = id)"
                    @pick-cancel="endPick(true)"
                />
            </template>
        </StoryBeatNetEdit>
        </div>

        <!-- 图例与按键 -->
        <Popover :open="legendOpen" :anchor="narrow || props.hub ? moreAnchor : legendAnchor" side="bottom" align="end" :label="bt('legendAndKeys')" @update:open="(v) => (legendOpen = v)">
            <StoryBeatNetLegend :tags="legendTags" @tag="onLegendTag" />
        </Popover>

        <!-- 悬停预览：引用节点的一条、一条线、出屏的签；不抢焦点，只显示 -->
        <AnchoredPopover :open="Boolean(peek)" :anchor="peek?.anchor ?? null" :side="peek?.side ?? 'bottom'" align="start" :side-offset="6">
            <StoryBeatNetPeek v-if="peek" :data="peek.data" />
        </AnchoredPopover>

        <!-- 合成的远距引用：列出每一条，点了跳过去 -->
        <Popover :open="Boolean(refMenu)" :anchor="refMenu?.anchor ?? null" side="bottom" align="start" :label="bt('distantCauses')" @update:open="(v) => !v && (refMenu = null)">
            <div v-if="refMenu" class="bn-pop" data-bn-ref-menu>
                <ul class="bn-list nb-ui-scrollbar-thin">
                    <li v-for="item in refMenu.ref.items" :key="item.beatId">
                        <Button size="sm" variant="ghost" block focus-ring="inset" class="bn-row" :data-ref-menu-item="item.beatId" @click="navigateTo(item.beatId, {focus: true})">
                            <span class="bn-row-title">{{ item.text }}</span>
                            <span class="bn-row-meta">{{ timeOf(item.beatId)?.label ?? "" }}</span>
                        </Button>
                    </li>
                </ul>
            </div>
        </Popover>

        <!-- Shift 加方向键：前因（后果）有几条时选一条走过去 -->
        <Popover :open="Boolean(stepMenu)" :anchor="stepMenu?.anchor ?? null" side="bottom" align="start" :label="stepMenu?.dir === 'up' ? bt('goToWhichCause') : bt('goToWhichEffect')" @update:open="(v) => !v && closeStepMenu()">
            <div v-if="stepMenu" class="bn-pop" data-bn-step-menu @keydown="onStepMenuKeydown">
                <div class="bn-pop-head">
                    <span>{{ stepMenu.dir === "up" ? bt("cause") : bt("effect") }}</span>
                    <span class="bn-num">{{ stepMenu.ids.length }}</span>
                </div>
                <ul class="bn-list nb-ui-scrollbar-thin">
                    <li v-for="(id, i) in stepMenu.ids" :key="id">
                        <Button size="sm" variant="ghost" block focus-ring="inset" class="bn-row" :autofocus="i === 0" :data-step-item="id" @click="pickStep(id)">
                            <span class="bn-row-title">{{ beatTextOf(id) }}</span>
                            <span class="bn-row-meta">{{ timeOf(id)?.label ?? "" }}</span>
                        </Button>
                    </li>
                </ul>
            </div>
        </Popover>

        <!-- 右键一拍、一条线、空白处的菜单 -->
        <ContextMenu :open="Boolean(ctxMenu)" :x="ctxMenu?.x ?? 0" :y="ctxMenu?.y ?? 0" :items="ctxMenu?.items ?? []" @request-close="onCtxClose" @update:open="(v: boolean) => !v && (ctxMenu = null)" />

        <!-- 问题记号点开：这一拍的问题与修正动作（时间打架的修正在第九段） -->
        <Popover :open="Boolean(fixPop)" :anchor="fixPop?.anchor ?? null" side="bottom" align="end" :label="bt('fix')" @update:open="(v) => !v && (fixPop = null)">
            <div v-if="fixPop" class="bn-pop bn-fix" data-bn-fix>
                <section v-for="f in fixItems" :key="f.problem" class="bn-fix-sec" :data-fix-problem="f.problem">
                    <div class="bn-fix-head" :title="f.hint"><span class="i-lucide-triangle-alert bn-fix-ico" aria-hidden="true" />{{ f.label }}</div>
                    <div v-if="f.actions.length > 0" class="bn-fix-actions">
                        <Button v-for="a in f.actions" :key="a.id" size="sm" variant="secondary" :icon-class="a.icon" :title="a.kbd ? `${a.label} (${a.kbd})` : a.label" :data-fix-action="a.id" @click="runFix(fixPop.beatId, a.id)">
                            {{ a.label }}<kbd v-if="a.kbd" class="bn-fix-kbd">{{ a.kbd }}</kbd>
                        </Button>
                    </div>
                </section>
                <div class="bn-fix-foot">
                    <Button size="xs" variant="ghost" icon-class="i-lucide-list-checks" data-fix-check @click="openCheckOf(fixPop.beatId)">{{ bt("seeItInChecks") }}</Button>
                </div>
            </div>
        </Popover>

        <!-- 合成一场：确认才合 -->
        <Popover :open="Boolean(mergeDraft)" :anchor="mergeDraft?.anchor ?? null" side="left" align="start" :label="bt('mergeIntoAScene2')" @update:open="(v) => !v && (mergeDraft = null)">
            <form v-if="mergeDraft" class="bn-pop bn-merge" data-bn-merge @submit.prevent="confirmMerge">
                <div class="bn-pop-head">
                    <span>{{ bt("mergeIntoAScene2") }}</span>
                    <span class="bn-num">{{ bt("beats", {count: mergeDraft.beatIds.length}) }}</span>
                </div>
                <ol class="bn-merge-beats">
                    <li v-for="id in mergeDraft.beatIds" :key="id">
                        <span class="bn-merge-dot" :class="`is-${beatLook(idx, idx.beatById.get(id)!)}`" aria-hidden="true" />
                        <span class="bn-merge-text">{{ beatTextOf(id) }}</span>
                    </li>
                </ol>
                <Input v-model="mergeTitle" size="sm" :placeholder="bt('whatIsThisSceneCalled')" :aria-label="bt('nameOfThisScene')" data-bn-merge-title />
                <Transition name="bn-fade">
                    <p v-if="mergeError" class="bn-merge-error" role="alert">{{ mergeError }}</p>
                </Transition>
                <div class="bn-merge-actions">
                    <Button size="sm" variant="ghost" data-bn-merge-cancel @click="mergeDraft = null">{{ bt("cancel") }}</Button>
                    <Button size="sm" variant="primary" type="submit" :disabled="!mergeTitle.trim()" data-bn-merge-confirm>{{ bt("merge") }}</Button>
                </div>
            </form>
        </Popover>
    </div>
</template>

<style scoped>
.bn {
    position: relative;
    display: flex;
    flex-direction: column;
    width: 100%;
    height: 100%;
    min-height: 0;
    overflow: hidden;
    background: var(--bg-main);
    color: var(--text-main);
    font-family: var(--font-ui);
}

/* ---- 顶栏 ---- */
.bn-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 12px;
    height: 44px;
    min-height: 44px;
    padding: 0 12px;
    background: var(--shell-tool-surface, var(--bg-panel));
    border-bottom: var(--border-w) solid var(--divider);
    flex-shrink: 0;
}

.bn.is-embedded .bn-head {
    padding-left: var(--pco-head-start-pad, 232px);
    padding-right: var(--pco-head-end-pad, 108px);
}

.bn.is-compact-head .bn-head {
    height: 34px;
    min-height: 34px;
    gap: 6px;
    padding: 0 10px;
    background: transparent;
    border-bottom-color: color-mix(in srgb, var(--divider) 70%, transparent);
}

/* 因果景的枢纽：岛头与页签同一条 46px，底线两端缩进（不像工具栏那样通到边） */
.bn-head.is-hub {
    position: relative;
    height: 46px;
    min-height: 46px;
    padding-left: var(--hub-start-pad, 12px);
    border-bottom: 0;
    background: transparent;
}

.bn-head.is-hub::after {
    content: "";
    position: absolute;
    right: 14px;
    bottom: 0;
    left: 14px;
    border-bottom: var(--border-w) solid var(--divider);
}

.bn-head.is-hub .bn-find-slot {
    max-width: 320px;
}

.bn-checks {
    display: inline-flex;
    height: var(--control-h-sm);
    align-items: center;
    gap: 6px;
    padding: 0 10px;
    border-radius: var(--radius-pill);
    color: var(--text-secondary);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    white-space: nowrap;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}

.bn-checks:hover,
.bn-checks[aria-pressed="true"] {
    background: var(--bg-hover);
    color: var(--text-main);
}

.bn-checks.is-warn {
    background: var(--status-warning-bg);
    color: var(--status-warning);
}

.bn-checks.is-warn:hover,
.bn-checks.is-warn[aria-pressed="true"] {
    background: color-mix(in srgb, var(--status-warning) 20%, transparent);
}

.bn-checks-dot {
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
    background: currentcolor;
}

.bn-checks:not(.is-warn) .bn-checks-dot {
    display: none;
}

.bn-checks-num {
    font-variant-numeric: tabular-nums;
}

.bn.is-narrow .bn-head {
    gap: 6px;
    padding: 0 8px;
}

.bn-head-group {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
}

.bn.is-narrow .bn-head-group {
    gap: 2px;
}

.bn-head-group.is-start {
    flex: 1 1 auto;
}

.bn-head-group.is-end {
    flex-shrink: 0;
}

/* 查找框：顶栏左边常驻，随顶栏宽度伸缩（窄时也给它留够打字的地方） */
.bn-find-slot {
    flex: 1 1 auto;
    min-width: 160px;
    max-width: 560px;
}

.bn.is-narrow .bn-find-slot {
    min-width: 120px;
}

.bn-sep {
    width: var(--border-w);
    height: 20px;
    background: var(--divider);
    margin: 0 4px;
    flex-shrink: 0;
}

.bn.is-narrow .bn-sep {
    margin: 0 2px;
}

.bn-world-name {
    max-width: 160px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

/* 窄的顶栏（F14）：世界线照样写名字（短一点），检查照样写字；放不下的撤销、重做、排法、图例收进“更多” */
.bn.is-narrow .bn-world-name {
    max-width: 104px;
}

.bn-inline {
    display: inline-flex;
}

.bn-warn-dot {
    width: 5px;
    height: 5px;
    border-radius: var(--radius-pill);
    background: var(--status-warning);
    flex: none;
}

.bn-num {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    min-width: 16px;
    padding: 0 4px;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--text-main) 6%, transparent);
    font-size: var(--text-2xs);
    font-variant-numeric: tabular-nums;
    color: var(--text-secondary);
    margin-left: 2px;
}

.is-warn .bn-num {
    color: var(--status-warning);
    background: var(--status-warning-bg);
    font-weight: var(--weight-medium);
}

/* ---- 弹出面板 ---- */
.bn-pop {
    width: min(320px, calc(100vw - 32px));
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.bn-pop.is-wide {
    width: min(400px, calc(100vw - 32px));
    max-height: min(560px, calc(100vh - 120px));
    overflow-y: auto;
}

.bn-pop-head {
    display: flex;
    align-items: center;
    justify-content: space-between;
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    color: var(--text-secondary);
    padding: 4px 4px;
    border-bottom: var(--border-w) solid var(--divider);
}

.bn-pop-head.is-quiet {
    font-weight: var(--weight-medium);
    color: var(--text-muted);
}

/* 一行 29 像素（28 的按钮加 1 的间隔）；高度停在半行上：最后那行露一半，看得出下面还有、能滚 */
.bn-list {
    list-style: none;
    margin: 0;
    padding: 0;
    max-height: calc(29px * 10.5);
    overflow-y: auto;
    display: flex;
    flex-direction: column;
    gap: 1px;
}

.bn-row {
    justify-content: space-between;
    gap: 10px;
    padding: 0 8px;
}

.bn-row-title {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    color: var(--text-main);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
    text-align: left;
}

.bn-row-ico {
    color: var(--text-muted);
    flex: none;
}

.bn-row-meta {
    font-size: var(--text-2xs);
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
    flex-shrink: 1;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    max-width: 45%;
}

/* ---- 画布与侧栏：侧栏浮在画布上（贴右边或从底下拉出），画布不跟着改尺寸，可用区由落点规则扣掉 ---- */
.bn-body {
    position: relative;
    display: flex;
    flex: 1 1 auto;
    min-height: 0;
    overflow: hidden;
}

.bn-canvas {
    position: relative;
    flex: 1 1 auto;
    min-height: 0;
    overflow: hidden;
    cursor: grab;
    touch-action: none;
    user-select: none;
    background-color: var(--bg-main);
    background-image: radial-gradient(circle, color-mix(in srgb, var(--text-muted) 16%, transparent) 1px, transparent 1px);
    background-size: 20px 20px;
}

.bn-canvas.is-panning {
    cursor: grabbing;
}

.bn-canvas:focus {
    outline: none;
}

/* 没有选中时键盘 Tab 到画布：画布本身先拿到焦点，马上交给视野中间那一拍；这一瞬间不画框 */
.bn-canvas:focus-visible {
    outline: none;
}

.bn-world {
    position: absolute;
    left: 0;
    top: 0;
    transform-origin: 0 0;
}

.bn-world.is-moving {
    will-change: transform;
}

/* 换版时旧画面的残影：不接事件，在活的一层下面淡出（见“换版的过渡”）；残影里的旧长线与标签不再重播入场淡入 */
.bn-ghost {
    pointer-events: none;
}

.bn-ghost .bn-edge.is-long,
.bn-ghost .bn-why {
    animation: none;
}

.bn-svg {
    position: absolute;
    left: 0;
    top: 0;
    overflow: visible;
    pointer-events: none;
}

.bn-appear-enter-active {
    transition: opacity var(--motion-move) var(--ease-layout);
}

.bn-appear-enter-from {
    opacity: 0;
}

/* ---- 连线 ---- */
.bn-edge {
    fill: none;
    stroke: var(--text-muted);
    stroke-width: 1.4px;
    stroke-linejoin: round;
    vector-effect: non-scaling-stroke;
    opacity: 0.5;
    transition:
        opacity var(--motion-base) var(--ease-layout),
        stroke var(--motion-fast) var(--ease-layout),
        stroke-width var(--motion-fast) var(--ease-layout);
}

.bn-edge.is-hover {
    opacity: 0.85;
}

/* 悬停的那一条：整条加深加粗（两头的行另有一圈） */
.bn-edge.is-hover-line {
    stroke: var(--text-secondary);
    stroke-width: 2.2px;
    opacity: 1;
}

.bn-edge.is-lit.is-hover-line {
    stroke: var(--accent-main);
    stroke-width: 2.8px;
}

/* 接指针的透明粗线：线本身 1.4 像素，难点中；只有它接事件（画线的那层不接） */
.bn-edge-hit {
    fill: none;
    stroke: transparent;
    stroke-width: 10px;
    vector-effect: non-scaling-stroke;
    pointer-events: stroke;
    cursor: pointer;
}

.bn-canvas.is-panning .bn-edge-hit {
    cursor: inherit;
}

.bn-edge.is-lit {
    stroke: var(--accent-main);
    stroke-width: 2.2px;
    opacity: 1;
}

.bn-edge.is-dim {
    opacity: 0.12;
}

/* 检查里走到的时间打架：连着两拍的前因描警示色 */
.bn-edge.is-warn {
    stroke: var(--status-warning);
    stroke-width: 2.2px;
    opacity: 1;
}

.bn-edge.is-via {
    stroke-dasharray: 3 4;
    opacity: 0.75;
}

.bn-edge.is-long {
    animation: bn-fade-in var(--motion-base) var(--ease-layout);
}

.bn-marker {
    fill: color-mix(in srgb, var(--text-muted) 72%, transparent);
}

.bn-marker-lit {
    fill: var(--accent-main);
}

.bn-marker-warn {
    fill: var(--status-warning);
}

.bn-marker-conn {
    fill: color-mix(in srgb, var(--text-muted) 70%, transparent);
}

/* 引用节点的短线：点线，和前因一眼分得清 */
.bn-conn {
    fill: none;
    stroke: var(--text-muted);
    stroke-width: 1.2px;
    stroke-dasharray: 2 3;
    stroke-linecap: round;
    vector-effect: non-scaling-stroke;
    opacity: 0.6;
    transition:
        opacity var(--motion-base) var(--ease-layout),
        stroke var(--motion-fast) var(--ease-layout);
}

.bn-conn.is-hover {
    opacity: 0.9;
}

.bn-conn.is-lit {
    stroke: var(--accent-main);
    opacity: 1;
}

.bn-conn.is-dim {
    opacity: 0.14;
}

.bn-via,
.bn-why {
    position: absolute;
    z-index: 3;
    translate: -50% -50%;
    padding: 0 6px;
    border-radius: var(--radius-pill);
    border: var(--border-w) solid var(--divider);
    background: var(--bg-panel);
    font-size: var(--text-2xs);
    line-height: 16px;
    color: var(--text-secondary);
    white-space: nowrap;
    pointer-events: none;
    font-variant-numeric: tabular-nums;
    transition: opacity var(--motion-base) var(--ease-layout);
}

.bn-why {
    max-width: 180px;
    overflow: hidden;
    text-overflow: ellipsis;
    border-color: color-mix(in srgb, var(--accent-main) 45%, var(--divider));
    color: var(--text-main);
    animation: bn-fade-in var(--motion-base) var(--ease-layout);
}

/* 放不下整句的“为什么”：线上一个小记号，悬停那条线看全文 */
.bn-why.is-dot {
    display: grid;
    place-items: center;
    width: 14px;
    height: 14px;
    padding: 0;
    pointer-events: auto;
    cursor: help;
}

.bn-why-ico {
    width: 8px;
    height: 8px;
    color: var(--accent-text);
}

.bn-labels {
    position: absolute;
    left: 0;
    top: 0;
}

/* ---- 线出了可用区的那一头：贴边的签（屏幕坐标，不跟着缩放） ---- */
.bn-exits {
    position: absolute;
    inset: 0;
    z-index: 4;
    pointer-events: none;
}

.bn-exit {
    position: absolute;
    box-sizing: border-box;
    display: flex;
    align-items: center;
    gap: 7px;
    padding: 0 10px 0 8px;
    border-radius: var(--radius-control);
    border: var(--border-w) solid var(--border-color);
    background: var(--bg-panel);
    box-shadow: 0 2px 8px -2px color-mix(in srgb, var(--shadow-color) 18%, transparent);
    color: var(--text-secondary);
    pointer-events: auto;
    cursor: pointer;
    transition:
        border-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout),
        left var(--motion-fast) var(--ease-layout),
        top var(--motion-fast) var(--ease-layout);
    animation: bn-fade-in var(--motion-base) var(--ease-layout);
}

/* 平移与缩放期间贴边签随视野逐帧走，不对 left/top 起布局过渡 */
.bn-exits.is-moving .bn-exit {
    transition:
        border-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout);
}

.bn-exit:hover {
    border-color: var(--border-strong);
    color: var(--text-main);
}

.bn-exit.is-hover {
    border-color: var(--border-strong);
}

.bn-exit.is-right,
.bn-exit.is-bottom {
    flex-direction: row-reverse;
    padding: 0 8px 0 10px;
    text-align: right;
}

/* 只有箭头的小签（整张签沿着边都压卡时） */
.bn-exit.is-compact {
    justify-content: center;
    padding: 0;
}

.bn-exit-ico {
    flex: none;
    width: 13px;
    height: 13px;
    color: var(--text-muted);
}

.bn-exit-body {
    display: flex;
    flex-direction: column;
    min-width: 0;
    flex: 1 1 auto;
}

.bn-exit-text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--font-display);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    line-height: 17px;
    color: var(--text-main);
}

.bn-exit-meta {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-size: var(--text-2xs);
    line-height: 14px;
    color: var(--text-muted);
    font-variant-numeric: tabular-nums;
}

/* ---- 子世界线：继承来的几段铺一层很淡的底，段与段之间（切口）一道虚线（世界坐标，跟着缩放；不接指针） ---- */
.bn-worldband {
    position: absolute;
    box-sizing: border-box;
    pointer-events: none;
    background: color-mix(in srgb, var(--text-muted) 5%, transparent);
}

.bn-worldband.is-horizontal:not(.is-own) {
    border-right: 1.5px dashed color-mix(in srgb, var(--text-muted) 50%, transparent);
}

.bn-worldband.is-vertical:not(.is-own) {
    border-bottom: 1.5px dashed color-mix(in srgb, var(--text-muted) 50%, transparent);
}

.bn-worldband.is-own {
    background: none;
}

/* ---- 提示合成一场的一段：强调色虚线框 ---- */
.bn-frame {
    position: absolute;
    box-sizing: border-box;
    border: 1.5px dashed color-mix(in srgb, var(--accent-main) 42%, transparent);
    border-radius: calc(var(--radius-panel) + 4px);
    background: color-mix(in srgb, var(--accent-bg) 18%, transparent);
    pointer-events: none;
    transition: opacity var(--motion-base) var(--ease-layout);
}

.bn-frame.is-dimmed {
    opacity: 0.4;
}

/* 入口：横向时在上面那一条（FRAME.title 高），纵向时在左边一栏（FRAME.side 宽），都是排版时 elkjs 让出来的地方；
   两个尺寸由根上的 --bn-frame-title、--bn-frame-side 从 story-beat-graph.ts 传进来 */
.bn-frame-head {
    position: absolute;
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    pointer-events: auto;
}

.bn-frame.is-horizontal .bn-frame-head {
    left: 0;
    right: 0;
    top: 0;
    height: var(--bn-frame-title);
    padding: 0 3px 0 11px;
}

.bn-frame.is-vertical .bn-frame-head {
    left: 0;
    top: 0;
    bottom: 0;
    width: var(--bn-frame-side);
    flex-direction: column;
    padding: 2px 0 8px;
}

.bn-suggest-entry {
    color: var(--accent-text);
    margin-left: -6px;
}

/* ---- 合成一场的确认 ---- */
.bn-merge {
    width: min(280px, calc(100vw - 32px));
    gap: 8px;
}

.bn-merge-beats {
    display: flex;
    flex-direction: column;
    gap: 2px;
    margin: 0;
    padding: 0 4px;
    list-style: none;
}

.bn-merge-beats li {
    display: flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
    font-size: var(--text-xs);
    color: var(--text-secondary);
    line-height: 20px;
}

.bn-merge-text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.bn-merge-dot {
    flex: none;
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
    box-sizing: border-box;
}

.bn-merge-dot.is-written {
    background: var(--text-secondary);
}

.bn-merge-dot.is-unwritten {
    border: 1.5px solid var(--text-muted);
}

.bn-merge-dot.is-idea {
    background: color-mix(in srgb, var(--accent-main) 70%, transparent);
}

.bn-merge-error {
    margin: 0;
    font-size: var(--text-xs);
    color: var(--status-danger);
}

.bn-merge-actions {
    display: flex;
    justify-content: flex-end;
    gap: 6px;
}

/* ---- 卡片与引用节点 ---- */
.bn-card-slot,
.bn-ref-slot {
    position: absolute;
}

/* 块在线的上面：线头停在块边上，不压进行里 */
.bn-card-slot.is-scene {
    z-index: 1;
}

.bn-decision {
    position: absolute;
    border: var(--border-w) dashed color-mix(in srgb, var(--accent-main) 50%, var(--border-strong));
    border-radius: calc(var(--radius-panel) + 8px);
    background: color-mix(in srgb, var(--accent-bg) 16%, transparent);
    pointer-events: none;
}

/* 几选一的标签骑在框的上边：框里各选项的框自己的标题在里面，不和它挤 */
.bn-decision-label {
    position: absolute;
    left: 14px;
    top: 0;
    translate: 0 -50%;
    padding: 0 7px;
    border-radius: var(--radius-pill);
    border: var(--border-w) solid color-mix(in srgb, var(--accent-main) 40%, var(--border-color));
    background: var(--bg-panel);
    font-size: var(--text-2xs);
    line-height: 16px;
    color: var(--accent-text);
    white-space: nowrap;
}

/* ---- 加载 ---- */
.bn-loading {
    position: absolute;
    inset: 0;
    display: grid;
    place-items: center;
    pointer-events: none;
}

.bn-loading-graph {
    display: grid;
    grid-template-columns: repeat(4, auto);
    gap: 22px 34px;
    opacity: 0.8;
}

.bn-loading-graph.is-vertical {
    grid-template-columns: repeat(2, auto);
}

.bn-loading-card {
    border-radius: var(--radius-panel);
    border: var(--border-w) solid var(--border-color);
    background-color: var(--bg-panel);
}

.bn-loading-graph.is-horizontal .bn-loading-card.is-2,
.bn-loading-graph.is-horizontal .bn-loading-card.is-6 {
    translate: 0 26px;
}

.bn-loading-graph.is-vertical .bn-loading-card.is-2,
.bn-loading-graph.is-vertical .bn-loading-card.is-4,
.bn-loading-graph.is-vertical .bn-loading-card.is-6 {
    translate: 26px 0;
}

.bn-busy {
    position: absolute;
    right: calc(14px + var(--bn-side-right));
    top: calc(var(--bn-ruler-top) + 10px);
    z-index: 5;
    display: grid;
    place-items: center;
    width: 30px;
    height: 30px;
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-pill);
    background: var(--bg-panel);
    box-shadow: var(--elevation-popover);
    pointer-events: none;
}

.bn-canvas.is-vertical .bn-busy {
    top: 14px;
    right: calc(var(--bn-rail) + 12px + var(--bn-side-right));
}

.bn-error {
    position: absolute;
    left: 50%;
    top: 50%;
    translate: -50% -50%;
    z-index: 6;
    display: flex;
    align-items: center;
    gap: 8px;
    padding: 8px 10px 8px 12px;
    border: var(--border-w) solid color-mix(in srgb, var(--status-danger) 40%, var(--border-color));
    border-radius: var(--radius-panel);
    background: var(--bg-panel);
    box-shadow: var(--elevation-popover);
    font-size: var(--text-xs);
    cursor: default;
}

.bn-error-ico {
    color: var(--status-danger);
    width: 14px;
    height: 14px;
}

/* ---- 标尺：只写时间 ---- */
.bn-ruler {
    position: absolute;
    z-index: 4;
    background: var(--bg-panel);
    pointer-events: none;
    overflow: hidden;
}

.bn-ruler.is-horizontal {
    left: 0;
    right: 0;
    top: 0;
    height: var(--bn-ruler-size);
    border-bottom: var(--border-w) solid var(--divider);
}

.bn-ruler.is-vertical {
    left: 0;
    top: 0;
    bottom: calc(var(--bn-sel) + var(--bn-side-bottom));
    width: var(--bn-ruler-size);
    transition: bottom var(--motion-base) var(--ease-layout);
    border-right: var(--border-w) solid var(--divider);
}

/* 时间的段：圆角淡底，相邻的段之间留一道缝 */
.bn-ruler-seg {
    position: absolute;
    display: flex;
    overflow: hidden;
    border-radius: 3px;
    background: color-mix(in srgb, var(--text-muted) 9%, transparent);
}

.bn-ruler.is-horizontal .bn-ruler-seg {
    top: calc(var(--bn-world-row) + 4px);
    bottom: 4px;
    align-items: center;
    box-shadow: inset 1px 0 0 var(--bg-panel), inset -1px 0 0 var(--bg-panel);
}

.bn-ruler.is-vertical .bn-ruler-seg {
    left: calc(var(--bn-world-row) + 5px);
    right: 5px;
    align-items: flex-start;
    box-shadow: inset 0 1px 0 var(--bg-panel), inset 0 -1px 0 var(--bg-panel);
}

.bn-ruler-text {
    white-space: nowrap;
    font-variant-numeric: tabular-nums;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    color: var(--text-main);
}

.bn-ruler.is-horizontal .bn-ruler-text {
    padding: 0 7px;
}

.bn-ruler.is-vertical .bn-ruler-text {
    padding: 6px 6px;
    white-space: normal;
    line-height: 1.3;
    word-break: keep-all;
}

/*
 * 子世界线的那一行（纵向时一栏）：继承来的几段斜纹淡底、淡字写“与「主线」相同”；这条线自己的那一段不加底，字深一档。
 * 段与段之间（切口）一道虚线，和图上那道对齐。
 */
.bn-ruler-world {
    position: absolute;
    box-sizing: border-box;
    display: flex;
    overflow: hidden;
    color: var(--text-muted);
    font-size: var(--text-2xs);
    background: repeating-linear-gradient(135deg, color-mix(in srgb, var(--text-muted) 16%, transparent) 0 1px, transparent 1px 6px);
}

.bn-ruler-world.is-own {
    background: none;
    color: var(--text-secondary);
    font-weight: var(--weight-medium);
}

.bn-ruler.is-horizontal .bn-ruler-world {
    top: 0;
    height: var(--bn-world-row);
    align-items: center;
    border-bottom: var(--border-w) solid var(--divider);
}

.bn-ruler.is-horizontal .bn-ruler-world:not(.is-own) {
    border-right: 1px dashed color-mix(in srgb, var(--text-muted) 60%, transparent);
}

.bn-ruler.is-vertical .bn-ruler-world {
    left: 0;
    width: var(--bn-world-row);
    justify-content: center;
    border-right: var(--border-w) solid var(--divider);
}

.bn-ruler.is-vertical .bn-ruler-world:not(.is-own) {
    border-bottom: 1px dashed color-mix(in srgb, var(--text-muted) 60%, transparent);
}

.bn-ruler-world-text {
    flex: none;
    white-space: nowrap;
    padding: 0 8px;
    line-height: var(--bn-world-row);
}

.bn-ruler.is-vertical .bn-ruler-world-text {
    writing-mode: vertical-rl;
    padding: 8px 0;
}

/* ---- 贴边的两条：选中栏与全书轨，占自己的一条（可用区扣掉它们）；侧栏开着时让到它旁边（贴右边时往左、抽屉时往上） ---- */
.bn-selbar,
.bn-rail {
    transition:
        left var(--motion-layout) var(--ease-layout),
        right var(--motion-layout) var(--ease-layout),
        bottom var(--motion-layout) var(--ease-layout),
        height var(--motion-fast) var(--ease-layout),
        width var(--motion-fast) var(--ease-layout);
}

/* 全书轨的位置（里面的排法在 StoryBeatNetRail）：横排贴下沿，纵排贴右边 */
.bn-rail.is-horizontal {
    left: 0;
    right: var(--bn-side-right);
    bottom: var(--bn-side-bottom);
}

.bn-rail.is-vertical {
    top: 0;
    right: var(--bn-side-right);
    bottom: var(--bn-side-bottom);
}

/* 选中栏：横排在全书轨上面一条，纵排贴画布下沿（到全书轨为止）；和全书轨同一个面，中间一道细线 */
.bn-selbar {
    position: absolute;
    z-index: 5;
    box-sizing: border-box;
    display: flex;
    align-items: center;
    gap: 10px;
    height: 40px;
    padding: 0 8px 0 14px;
    background: var(--bg-panel);
    border-top: var(--border-w) solid var(--divider);
    cursor: default;
}

/* 右端贴着画布边时，关闭键让开右下角收着的写作搭子 */
.bn-selbar.is-corner {
    padding-right: max(8px, var(--workbench-corner-reserve, 0px));
}

.bn-selbar.is-horizontal {
    left: 0;
    right: var(--bn-side-right);
    bottom: calc(var(--bn-side-bottom) + var(--bn-rail));
}

.bn-selbar.is-vertical {
    left: 0;
    right: calc(var(--bn-side-right) + var(--bn-rail));
    bottom: var(--bn-side-bottom);
}

/* 窄画布（F14）：两行，第一行这一拍的一句话（读得全），第二行点亮的几个控件 */
.bn-selbar.is-narrow {
    display: grid;
    grid-template-columns: minmax(0, 1fr) auto;
    grid-template-areas:
        "main close"
        "tools tools";
    align-content: center;
    row-gap: 4px;
    column-gap: 6px;
    height: 70px;
    padding: 0 6px 0 12px;
}

.bn-selbar-main {
    display: flex;
    flex: 0 1 auto;
    align-items: center;
    gap: 8px;
    min-width: 0;
    grid-area: main;
}

.bn-selbar-tools {
    display: flex;
    flex: none;
    align-items: center;
    gap: 6px;
    min-width: 0;
    grid-area: tools;
}

.bn-selbar-close {
    margin-left: auto;
    grid-area: close;
}

/* 这一拍：和图上选中的那一圈同一个强调色 */
.bn-selbar-dot {
    flex: none;
    width: 7px;
    height: 7px;
    border-radius: 50%;
    background: var(--accent-main);
}

.bn-selbar-text {
    min-width: 0;
    max-width: 340px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    font-family: var(--font-display);
    font-size: var(--text-sm);
    font-weight: var(--weight-medium);
    color: var(--text-main);
}

.bn-selbar.is-narrow .bn-selbar-text {
    max-width: none;
}

.bn-selbar-sep {
    flex: none;
    width: var(--border-w);
    height: 16px;
    background: var(--divider);
}

.bn-selbar-stat {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 2px;
    font-size: var(--text-xs);
    color: var(--text-secondary);
    font-variant-numeric: tabular-nums;
    white-space: nowrap;
}

.bn-selbar-off {
    color: var(--accent-text);
}

.bn-selbar-problem {
    flex: none;
    color: var(--status-warning);
}

.bn-selbar-chain {
    flex: none;
}

.bn-selbar-stat.is-picking {
    color: var(--accent-text);
    font-weight: var(--weight-medium);
}

/* 缩放的百分比：等宽数字，点了回到 100%（纵排时全书轨那一栏窄，去掉最小宽度） */
.bn-zoom-pct {
    min-width: 44px;
    justify-content: center;
    font-variant-numeric: tabular-nums;
}

.bn-rail.is-vertical .bn-zoom-pct {
    min-width: 0;
    padding: 0 2px;
}

.bn-legend-anchor {
    display: inline-flex;
}

/* 找因果链：点下一拍之前画布上是十字光标 */
.bn-canvas.is-picking .bn-card-slot {
    cursor: crosshair;
}

/* ---- 编辑（第八段） ---- */

/* 挑一拍、拖连接点：画布上是十字光标 */
.bn-canvas.is-linking,
.bn-canvas.is-linking .bn-card-slot {
    cursor: crosshair;
}

/* 连接点：悬停的那一拍与选中的那一拍右边一个小圆点（出线那一边、第一行字的高度），按住拖到另一拍 */
.bn-port {
    position: absolute;
    z-index: 6;
    width: 12px;
    height: 12px;
    translate: -50% -50%;
    box-sizing: border-box;
    border-radius: var(--radius-pill);
    border: 1.5px solid var(--accent-main);
    background: var(--bg-panel);
    box-shadow: 0 1px 3px color-mix(in srgb, var(--shadow-color) 20%, transparent);
    cursor: crosshair;
    touch-action: none;
    transition:
        scale var(--motion-fast) var(--ease-layout),
        background-color var(--motion-fast) var(--ease-layout);
    animation: bn-port-in var(--motion-fast) var(--ease-layout);
}

.bn-port:hover,
.bn-port.is-active {
    scale: 1.3;
    background: var(--accent-main);
}

@keyframes bn-port-in {
    from {
        opacity: 0;
        scale: 0.4;
    }
}

/* 拖着的线与挑一拍的预览：强调色虚线；接不了时警示色 */
.bn-linkline {
    position: absolute;
    left: 0;
    top: 0;
    z-index: 5;
    overflow: visible;
    pointer-events: none;
}

.bn-linkline-path {
    fill: none;
    stroke: var(--accent-main);
    stroke-width: 1.8;
    stroke-dasharray: 6 4;
    stroke-linecap: round;
}

.bn-linkline-path.is-no {
    stroke: var(--status-warning);
}

.bn-marker-link {
    fill: var(--accent-main);
}

.bn-marker-link-no {
    fill: var(--status-warning);
}

/* 指针下的那一拍：能接是强调色一圈，接不了是警示色一圈，原因写在它上面 */
.bn-target {
    position: absolute;
    z-index: 4;
    box-sizing: border-box;
    border-radius: var(--radius-panel);
    pointer-events: none;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

.bn-target.is-ok {
    box-shadow:
        0 0 0 2px var(--accent-main),
        0 0 0 6px color-mix(in srgb, var(--accent-main) 18%, transparent);
}

.bn-target.is-no {
    box-shadow: 0 0 0 2px var(--status-warning);
    background: color-mix(in srgb, var(--status-warning) 6%, transparent);
}

.bn-target-label,
.bn-refusal {
    position: absolute;
    display: inline-flex;
    align-items: center;
    gap: 5px;
    max-width: 280px;
    padding: 3px 9px;
    border-radius: var(--radius-control);
    font-size: var(--text-xs);
    line-height: 18px;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    pointer-events: none;
}

.bn-target-label {
    left: 50%;
    bottom: calc(100% + 8px);
    translate: -50% 0;
    background: var(--bg-panel);
    color: var(--text-secondary);
    box-shadow: 0 4px 14px -4px color-mix(in srgb, var(--shadow-color) 30%, transparent);
    border: var(--border-w) solid var(--border-color);
}

.bn-target.is-no .bn-target-label {
    color: var(--status-warning);
    border-color: color-mix(in srgb, var(--status-warning) 45%, var(--border-color));
}

.bn-target-ico,
.bn-refusal-ico {
    flex: none;
    width: 12px;
    height: 12px;
}

/* 就地打字：盖在那一行（拍卡）上，排版出来时滑到真的位置 */
.bn-typing {
    position: absolute;
    left: 0;
    top: 0;
    z-index: 7;
    transition:
        transform var(--motion-layout) var(--ease-layout),
        width var(--motion-layout) var(--ease-layout),
        height var(--motion-layout) var(--ease-layout);
}

/* 线上的“为什么”：和线上的字同一个位置（中点） */
.bn-whyedit {
    position: absolute;
    left: 0;
    top: 0;
    z-index: 7;
    width: 220px;
    height: 26px;
    margin: -13px 0 0 -110px;
    transition: transform var(--motion-layout) var(--ease-layout);
}

/* 被拒的原因：贴在那一拍上面，警示色；不接指针 */
.bn-refusal {
    z-index: 8;
    translate: -50% calc(-100% - 8px);
    background: color-mix(in srgb, var(--status-warning) 12%, var(--bg-panel));
    color: var(--text-main);
    border: var(--border-w) solid color-mix(in srgb, var(--status-warning) 55%, var(--border-color));
    box-shadow: 0 6px 18px -6px color-mix(in srgb, var(--shadow-color) 35%, transparent);
}

.bn-refusal .bn-refusal-ico {
    color: var(--status-warning);
}

.bn-refusal.is-screen {
    top: calc(var(--bn-ruler-top) + 12px);
    left: calc((100% - var(--bn-side-right)) / 2);
    translate: -50% 0;
}

/* 修正的小窗：一类问题一节，节名写问题，下面是按钮 */
.bn-fix {
    width: min(300px, calc(100vw - 32px));
    gap: 10px;
}

.bn-fix-sec {
    display: flex;
    flex-direction: column;
    gap: 6px;
}

.bn-fix-head {
    display: flex;
    align-items: center;
    gap: 6px;
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    color: var(--text-main);
}

.bn-fix-ico {
    width: 12px;
    height: 12px;
    color: var(--status-warning);
}

.bn-fix-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
}

.bn-fix-kbd {
    margin-left: 6px;
}

.bn-fix-foot {
    display: flex;
    justify-content: flex-end;
    padding-top: 4px;
    border-top: var(--border-w) solid var(--divider);
}

.bn-selbar-text.is-draft {
    color: var(--text-muted);
}

/* 选中栏从全书轨后面升起来 */
.bn-rise-enter-active,
.bn-rise-leave-active {
    transition:
        opacity var(--motion-base) var(--ease-layout),
        transform var(--motion-base) var(--ease-layout);
}

.bn-rise-enter-from,
.bn-rise-leave-to {
    opacity: 0;
    transform: translateY(10px);
}

/* ---- 通用过渡 ---- */
@keyframes bn-fade-in {
    from {
        opacity: 0;
    }
}

.bn-fade-enter-active,
.bn-fade-leave-active {
    transition: opacity var(--motion-base) var(--ease-layout);
}

.bn-fade-enter-from,
.bn-fade-leave-to {
    opacity: 0;
}

/* ---- 第九段：拖动改先后与手摆、编辑窗口那一条 ---- */

.bn-card-slot.is-drag-src {
    opacity: 0.32;
    transition: opacity var(--motion-fast) var(--ease-layout);
}

/* 光标用一层盖板给，不写 `.is-dragging *`：那样每次重算样式都要拿画布里每个元素去比（霜钟录查找第一个键多 27 毫秒） */
.bn-canvas.is-dragging {
    user-select: none;
}

.bn-drag-shield {
    position: absolute;
    inset: 0;
    z-index: 30;
    cursor: grabbing;
}

.bn-drop {
    position: absolute;
    z-index: 5;
    box-sizing: border-box;
    pointer-events: none;
    transition:
        left var(--motion-fast) var(--ease-layout),
        top var(--motion-fast) var(--ease-layout),
        width var(--motion-fast) var(--ease-layout),
        height var(--motion-fast) var(--ease-layout),
        background-color var(--motion-fast) var(--ease-layout);
}

.bn-drop.is-line {
    border-radius: 2px;
    background: var(--accent-main);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--accent-main) 20%, transparent);
}

.bn-drop.is-band {
    border: 1.5px dashed color-mix(in srgb, var(--accent-main) 55%, transparent);
    border-radius: var(--radius-panel);
    background: color-mix(in srgb, var(--accent-main) 7%, transparent);
}

/* 横排手摆、块里两行之间的线是横的、和虚影一样宽、就在指针那里，压在虚影下面就整条看不见了，所以压在上面；两列之间的线、纵排手摆的线
   和虚影交叉，虚影只盖住一截，留在下面（压在上面会穿过虚影上的字） */
.bn-drop.is-line.is-over {
    z-index: 9;
}

.bn-drop.is-no.is-line {
    background: var(--status-warning);
    box-shadow: 0 0 0 3px color-mix(in srgb, var(--status-warning) 20%, transparent);
}

.bn-drop.is-no.is-band {
    border-color: color-mix(in srgb, var(--status-warning) 55%, transparent);
    background: color-mix(in srgb, var(--status-warning) 6%, transparent);
}

.bn-blocker {
    position: absolute;
    z-index: 5;
    box-sizing: border-box;
    border-radius: var(--radius-panel);
    pointer-events: none;
    box-shadow:
        0 0 0 2px var(--status-warning),
        0 0 0 6px color-mix(in srgb, var(--status-warning) 16%, transparent);
}

.bn-dragfrom {
    position: absolute;
    z-index: 4;
    box-sizing: border-box;
    border: 1.5px dashed color-mix(in srgb, var(--text-muted) 55%, transparent);
    border-radius: var(--radius-panel);
    pointer-events: none;
}

.bn-dragfrom.is-row {
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--bg-main) 55%, transparent);
}

.bn-lift {
    position: absolute;
    top: 0;
    left: 0;
    z-index: 8;
    box-sizing: border-box;
    display: flex;
    align-items: flex-start;
    padding: 9px 13px;
    border: 1.5px solid var(--accent-main);
    border-radius: var(--radius-panel);
    background: color-mix(in srgb, var(--bg-panel) 94%, transparent);
    box-shadow: 0 14px 30px -10px color-mix(in srgb, var(--shadow-color) 45%, transparent);
    font-size: var(--text-sm);
    line-height: 20px;
    color: var(--text-main);
    pointer-events: none;
    transition: opacity var(--motion-base) var(--ease-layout);
}

.bn-lift.is-row {
    padding: 4px 10px;
    border-radius: var(--radius-control);
}

.bn-lift.is-scene {
    font-weight: var(--weight-strong);
}

.bn-lift.is-unplaced {
    border-style: dashed;
}

.bn-lift.is-settling {
    opacity: 0.55;
    border-color: color-mix(in srgb, var(--accent-main) 50%, transparent);
}

.bn-lift-count {
    flex: none;
    margin-left: auto;
    padding-left: 10px;
    font-size: var(--text-xs);
    font-weight: var(--weight-normal);
    color: var(--text-muted);
}

.bn-lift-text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.bn-lift-label {
    position: absolute;
    left: -2px;
    bottom: calc(100% + 7px);
    display: inline-flex;
    align-items: center;
    gap: 5px;
    max-width: 340px;
    padding: 3px 9px;
    border: var(--border-w) solid color-mix(in srgb, var(--accent-main) 40%, var(--border-color));
    border-radius: var(--radius-control);
    background: var(--bg-panel);
    box-shadow: 0 4px 14px -4px color-mix(in srgb, var(--shadow-color) 30%, transparent);
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    line-height: 18px;
    color: var(--accent-text);
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
}

.bn-lift-label.is-clamped,
.bn-lift-label.is-no {
    border-color: color-mix(in srgb, var(--status-warning) 50%, var(--border-color));
    color: var(--status-warning);
}

.bn-lift-label.is-quiet {
    border-color: var(--border-color);
    color: var(--text-muted);
    font-weight: var(--weight-normal);
}

.bn-lift-ico {
    flex: none;
    width: 12px;
    height: 12px;
}

/* 编辑窗口传送进来的这一条：自己不接指针（不挡画布），里面的窗口接；transform 让窗口的 fixed 定位按这一条算（居中在这里） */
.bn-edit-dock {
    position: absolute;
    z-index: 30;
    pointer-events: none;
    transform: translateZ(0);
}

.bn-edit-dock.is-narrow {
    top: auto;
}

.bn-skel-block {
    border-radius: var(--radius-panel);
    background: color-mix(in srgb, var(--text-muted) 12%, var(--bg-panel));
    animation: bn-pulse 1.4s ease-in-out infinite;
}

.bn-spin {
    display: inline-block;
    width: 14px;
    height: 14px;
    animation: bn-spin 0.9s linear infinite;
}

.bn-empty-line {
    position: absolute;
    inset: 0;
    z-index: 6;
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 8px;
    padding: 24px;
    text-align: center;
}

.bn-empty-title {
    margin: 0;
    font-size: var(--text-md);
    font-weight: var(--weight-medium);
    color: var(--text-main);
}

.bn-empty-hint {
    margin: 0 0 6px;
    font-size: var(--text-sm);
    color: var(--text-muted);
}

.bn-notice {
    position: absolute;
    top: 38px;
    left: 50%;
    transform: translateX(-50%);
    z-index: 18;
    display: inline-flex;
    align-items: center;
    gap: 8px;
    max-width: min(560px, calc(100% - 32px));
    padding: 6px 10px 6px 12px;
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-control);
    background: var(--bg-panel);
    box-shadow: 0 6px 18px -6px color-mix(in srgb, var(--shadow-color) 28%, transparent);
    font-size: var(--text-xs);
    color: var(--text-main);
}

.bn-notice.is-warn {
    border-color: color-mix(in srgb, var(--status-warning) 55%, var(--border-color));
}

.bn-notice-text {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.bn-fix-kbd {
    display: inline-block;
    margin-left: 4px;
    padding: 0 4px;
    border: var(--border-w) solid var(--border-color);
    border-radius: var(--radius-inline);
    background: var(--bg-main);
    font-family: var(--font-ui);
    font-size: var(--text-2xs);
    line-height: 16px;
    color: var(--text-muted);
}

@keyframes bn-pulse {
    0%, 100% { opacity: 0.55; }
    50% { opacity: 0.9; }
}

@keyframes bn-spin {
    from { transform: rotate(0deg); }
    to { transform: rotate(360deg); }
}

@media (prefers-reduced-motion: reduce) {
    .bn-drop,
    .bn-lift,
    .bn-skel-block,
    .bn-spin {
        transition: none;
        animation: none;
    }
}
</style>
