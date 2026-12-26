/**
 * 第 24 轮的拍模型（w00039 t54）：拍是因果的基本单位。设计见本地 `designer/design-r24.md` 的“词”，第三段的改动见
 * `designer/brief-r24d.md`。
 *
 * - 拍（{@link Beat}）是故事里发生的一件事：一句话、确定度（定了、设想）、先后、时间说法、前因、标签（原来的剧情线）。
 * - 先后不挂章：每拍一个数字键（`Beat.at`），全书一个键空间，世界线的视图按键排出全序（键相同再按 id）。子世界线照常看到
 *   切口之前祖先线上的拍，键与本线的拍直接比。章是章节编排的事；因果网只用讲述推“已写、未写、未讲”。
 * - **因只能早于果**是硬规则：前因的键必须小于后果的键（同一组同时的拍之间不比）。接前因时排反了就把后果连同它排在前因之前的
 *   下游挪到前因之后（{@link connectCause}），挪一拍时夹在前因与后果之间（{@link moveBeatAt}）。
 * - “同时”不是先后，是一条 nb-time 说法（`after`，间隔恰为零）；因果网图里同时的一组占同一列。
 * - 一场戏（{@link BeatScene}）是一段连续的时间、一个地点里连着发生的几拍，由作者定，系统只提示（{@link findSceneSuggestions}）。
 *   因果网图里一场戏是它那一列里的一个竖排块，一拍一行（列怎么算见 {@link buildBeatColumns}）。
 * - 开端（`Beat.opening`）是作者标的故事开头：检查不报它“无根”。
 * - 讲述（{@link Telling}）是某拍讲在哪一章、章里第几、哪个视角、写没写；一拍可以讲几次，也可以不讲（暗线）。
 * - 时间用 `@notnotype/nb-time` 真算：说法降成约束、组网、求范围与打架；这里只把结果写成卡片与标尺上的字。
 *
 * 本文件只放类型与纯函数，不碰界面；排版在 `story-beat-graph.ts`，样本换算在 `story-beat-samples.ts`。
 */
import {
    assembleNetwork,
    compileCalendar,
    dateRange,
    DEFAULT_FUZZY,
    formatRange,
    lowerStatement,
    solveNetwork,
    type Calendar,
    type CompiledCalendar,
    type DateParts,
    type DayOne,
    type FuzzyTable,
    type Lowered,
    type Statement,
    type TimeNetwork,
    validateStatements,
} from "@notnotype/nb-time";
import {bt} from "./beat-text";

// ---------------------------------------------------------------------------
// 类型
// ---------------------------------------------------------------------------

export type BeatCertainty = "settled" | "idea";
/** 卡片的三种样子：已写（有一次讲述写进了正文）、未写（定了、还没写）、设想。由确定度与讲述推出，不存。 */
export type BeatLook = "written" | "unwritten" | "idea";

/** 解析不了的时间：只有原话，卡上照样显示，不进计算。 */
export interface BeatTimeQuote {
    readonly kind: "quote";
    readonly quote: string;
}

/** 拍上的一条时间：nb-time 的说法（可带原话 `quote`），或只有原话。 */
export type BeatTime = Statement | BeatTimeQuote;

export interface BeatCause {
    readonly beatId: string;
    /** 一句“为什么”。 */
    readonly note?: string;
    /** 跨世界线的前因：只写成一行引用，不画线、不比先后。 */
    readonly crossWorld?: boolean;
}

/**
 * 没有先后的拍留在作者建它的地方。不记像素：自动排版每次位置都不同，改一条前因、合成一场时列数也会变。记“在哪一拍附近”：
 * 先后轴上从 `nearBeatId` 所在那个节点往后 `dCol` 列（可以是小数、负数），横轴上按 `rel` 量 `dy` 像素：
 * - `edge`（缺省，样本与 Lab 场景开场的改动用）：离附近几列排好的卡最外缘（横向时从最下面一张卡的下边往下量、纵向时从最右边一张
 *   卡的右边往右量）；
 * - `card`（第八段，作者在画布上建的拍）：离 `nearBeatId` 那个节点自己的上边（纵向时左边）。`nearBeatId` 也没有先后时，先后轴上
 *   从它的卡往后 `dCol` 个列距。双击空白、`Tab` 建的拍就地出现，换版以后仍跟着它附近的那张卡。
 *
 * 排版时再推开到不压卡。`nearBeatId` 不在图上时放在前因后面。
 */
export interface BeatCanvasPos {
    readonly nearBeatId: string;
    readonly dCol: number;
    readonly dy: number;
    readonly rel?: "edge" | "card";
}

export interface Beat {
    readonly id: string;
    /** 一句话。 */
    readonly text: string;
    readonly description?: string;
    readonly certainty: BeatCertainty;
    /** 已记账（记为已发生；plot.beats 输出 3）。 */
    readonly booked?: boolean;
    /** 拍的性质（叙述免报“没有起因”；plot.beats 输出 19）。 */
    readonly nature?: "event" | "narration";
    /** 待定（Agent 写入冲突或没把握；plot.beats 术语，不进检查）。 */
    readonly held?: boolean;
    readonly heldReason?: string;
    readonly worldId: string;
    /** 切口之前的拍，子世界线照常看得到。 */
    readonly sharedInChildren?: boolean;
    /** 这一拍是某条子世界线的分叉处。 */
    readonly forkToWorldId?: string;
    /** 先后键：全书一个键空间，小的在前；null 是还没有先后（规划阶段）。 */
    readonly at: number | null;
    /** 内核原始先后键字符串（真世界投影时携带）。 */
    readonly rawAt?: string;
    /** 属于哪一场戏（至多一场）。 */
    readonly sceneId?: string;
    readonly when: readonly BeatTime[];
    readonly causes: readonly BeatCause[];
    /** 标签：原来的剧情线 id，只作颜色与筛选。 */
    readonly tags: readonly string[];
    readonly participants: readonly string[];
    /** 地点（第九段，编辑窗口里写）：不写时随它那一场的地点（`BeatScene.place`）。 */
    readonly place?: string;
    readonly canonChanges: readonly string[];
    /** 日常：不算未接因（docs/specs/plot/author-ui.md 的 `standalone`）。 */
    readonly standalone?: boolean;
    /**
     * 开端：作者标的故事开头那几拍，本来就没有前因，检查不报它“无根”。不由先后推：排在最前面的拍不一定是开端（前史式的背景
     * 也可以有前因），开端也不一定排在最前（几条线各有各的开头）。
     */
    readonly opening?: boolean;
    /** 结尾：作者标的故事收束拍，免报“写了没下文”（plot.beats 输出 4、19）。 */
    readonly ending?: boolean;
    readonly plantsForeshadow?: boolean;
    readonly paysOffBeatIds?: readonly string[];
    /** 待定决策的候选：属于哪个决策、哪个选项（一个选项可以有几拍）。 */
    readonly decisionId?: string;
    readonly decisionOptionId?: string;
    readonly discardedInDecisionId?: string;
    /** 没有先后的拍放在哪（见 {@link BeatCanvasPos}）；有先后的拍不用它。 */
    readonly canvasPos?: BeatCanvasPos;
}

/**
 * 一场戏：一段连续的时间、一个地点里连着发生的几拍，因果网这边存下来的一组拍，由作者定。拍属于哪一场记在拍上
 * （`Beat.sceneId`），一场戏里的拍按先后排；一场戏的拍都在同一条世界线上。
 */
export interface BeatScene {
    readonly id: string;
    readonly title: string;
    /** 地点（可选）。 */
    readonly place?: string;
}

export interface Telling {
    readonly id: string;
    readonly beatId: string;
    readonly chapterId: string;
    /** 章里第几，从 1 起。 */
    readonly order: number;
    readonly perspectiveId: string;
    /** 内核讲述来源：正文或细纲。 */
    readonly source?: "chapter" | "outline";
    readonly written: boolean;
    /** 来源是正文且在当前正文里生效定位（plot.beat-editor 输出 6：生效正文讲述不可“不讲了”）。 */
    readonly writtenEffective?: boolean;
    /** 失联的正文讲述原因（plot.chapter-arrange 输出 5）。 */
    readonly lostReason?: string;
    /** 内核讲述主序判定的补叙。 */
    readonly flashback?: boolean;
    /** 这次讲述前面有分场。 */
    readonly breakBefore: boolean;
}

/** 标签：原来的剧情线，只留名字与颜色（子线与剧情线图这一套不要）。 */
export interface BeatTag {
    readonly id: string;
    readonly name: string;
    readonly hue: string;
    readonly tier: "main" | "side";
    readonly hidden: boolean;
}

/** 一拍画出来的标签：按标注次序去掉隐藏的与读不到的。圆点取第一个的颜色，写名字也只写这些（plot.beats 输出 21）。 */
export function shownTagsOf(idx: BeatIndex, tags: readonly string[]): readonly BeatTag[] {
    return tags.flatMap((id) => {
        const tag = idx.tagById.get(id);
        return tag === undefined || tag.hidden ? [] : [tag];
    });
}

export interface BeatDecisionOption {
    readonly id: string;
    readonly label: string;
    readonly beatIds: readonly string[];
}

/** 待定决策：几个设想几选一；拍板后没选中的不显示。 */
export interface BeatDecision {
    readonly id: string;
    readonly question: string;
    readonly tagId: string | null;
    readonly dueLabel?: string;
    readonly options: readonly BeatDecisionOption[];
    readonly resolvedOptionId: string | null;
}

export interface BeatWorld {
    readonly id: string;
    readonly name: string;
    readonly parentId: string | null;
    /** 分叉处那一拍（父线上）。 */
    readonly forkBeatId: string | null;
}

export interface BeatVolume {
    readonly id: string;
    readonly order: number;
    readonly label: string;
    readonly title: string;
}

/** 章只给讲述用（讲在哪一章）；先后与因果网不挂章。 */
export interface BeatChapter {
    readonly id: string;
    readonly volumeId: string;
    /** 正文从 1 起；样本里还留着 order 为 0 的“前史”一章，没有讲述，因果网不用它。 */
    readonly order: number;
    readonly label: string;
    readonly shortLabel: string;
    readonly title: string;
}

export type PerspectiveLinkKind = "character" | "location" | "topic";

/** 精选低饱和矿物色（视角与标签数据色，非主题语义色）。 */
export const PERSPECTIVE_SWATCHES: readonly {readonly id: string; readonly label: string; readonly hue: string}[] = [
    {id: "indigo", get label() { return bt("indigo"); }, hue: "oklch(0.51 0.12 252)"},
    {id: "jade", get label() { return bt("pineGreen"); }, hue: "oklch(0.51 0.11 162)"},
    {id: "ochre", get label() { return bt("ochre"); }, hue: "oklch(0.55 0.12 68)"},
    {id: "plum", get label() { return bt("purple"); }, hue: "oklch(0.51 0.12 308)"},
    {id: "terracotta", get label() { return bt("terracotta"); }, hue: "oklch(0.54 0.13 32)"},
    {id: "teal", get label() { return bt("azurite"); }, hue: "oklch(0.52 0.10 205)"},
    {id: "olive", get label() { return bt("moss"); }, hue: "oklch(0.53 0.10 124)"},
    {id: "rose", get label() { return bt("rouge"); }, hue: "oklch(0.53 0.12 352)"},
];

export interface BeatPerspective {
    readonly id: string;
    readonly name: string;
    readonly hue: string;
    readonly order: number;
    /** 关联类型（可选，第 16 轮视角编辑窗口）：人物、地点或主题。 */
    readonly linkKind?: PerspectiveLinkKind;
    /** 关联对象名（可选）。 */
    readonly linkTarget?: string;
    /** 起始章（可选，只指向正文显示章；null 或未设表示不限，由首段推导）。 */
    readonly startChapterId?: string | null;
    /** 退役章（可选，只指向正文显示章；null 或未设表示仍活跃）。 */
    readonly retiredChapterId?: string | null;
}

/**
 * 时间设置：作品的历法（nb-time 的形状），另可给“第 1 天”是哪天。给了“第 1 天”时，第 1 天及以后的范围写成“第 N 天”；
 * 这只是写字的方式，计算照旧按历法。
 */
export interface BeatTimeSettings {
    readonly calendar: Calendar;
    readonly dayOne?: DayOne;
    /** 作品的模糊词表；没给时用内置的。 */
    readonly fuzzy?: FuzzyTable;
}

export interface BeatState {
    readonly bookTitle: string;
    readonly worlds: readonly BeatWorld[];
    readonly volumes: readonly BeatVolume[];
    readonly chapters: readonly BeatChapter[];
    readonly perspectives: readonly BeatPerspective[];
    readonly tags: readonly BeatTag[];
    readonly scenes: readonly BeatScene[];
    readonly beats: readonly Beat[];
    readonly tellings: readonly Telling[];
    readonly decisions: readonly BeatDecision[];
    readonly time: BeatTimeSettings;
    /** 条目 id 到名字：年龄说法里记的是条目 id，写成字时换成名字。 */
    readonly entryNames?: ReadonlyMap<string, string>;
    /**
     * 纵向手摆（第九段）：作者在一列里摆过的次序，一组是一列里的节点（拍卡是拍的 id，一场戏的块是 `scene:<场>`）从上到下（纵排时
     * 从左到右）。不记像素：排版时交给 elkjs 的半交互交叉最小化（`story-beat-graph.ts` 的 `pins`），手摆过的照这个次序、没摆过的照常
     * 由 elkjs 放，自动排版不推手摆过的卡。换了先后（换了列）的节点从这里拿掉；“重新整理”一次清掉（{@link clearCrossOrder}）。
     */
    readonly crossOrder?: readonly (readonly string[])[];
    /**
     * 刚从一场戏里拿出来的拍对（无序 `[a, b]`）：提示合成一场时不再把刚拿出的拍和原场残段合回去；重新合成一场时清掉涉及的拍对。
     */
    readonly noSuggestPairs?: readonly (readonly [string, string])[];
}

/**
 * 写入的结果：成功时给新状态与动了哪些拍（`touched`：记录变了的拍，按先后；编辑段靠它做过渡与锚定视野，正式实现的“只重排改动
 * 附近”也靠它，`r24-perf.txt` 第 6 节第 5 条）；拒绝时状态不变并给原因（界面原样显示）。
 */
export type BeatMutation =
    | {readonly ok: true; readonly state: BeatState; readonly message: string; readonly touched: readonly string[]}
    | {readonly ok: false; readonly state: BeatState; readonly reason: string};

// ---------------------------------------------------------------------------
// 索引
// ---------------------------------------------------------------------------

export interface BeatIndex {
    readonly state: BeatState;
    readonly chapterById: ReadonlyMap<string, BeatChapter>;
    readonly volumeById: ReadonlyMap<string, BeatVolume>;
    readonly beatById: ReadonlyMap<string, Beat>;
    readonly tagById: ReadonlyMap<string, BeatTag>;
    readonly perspectiveById: ReadonlyMap<string, BeatPerspective>;
    readonly worldById: ReadonlyMap<string, BeatWorld>;
    readonly decisionById: ReadonlyMap<string, BeatDecision>;
    readonly sceneById: ReadonlyMap<string, BeatScene>;
    /** 每场戏的拍（全部，含没先后的），按先后排，没先后的在最后。 */
    readonly beatsByScene: ReadonlyMap<string, readonly Beat[]>;
    /** 每拍的讲述，按章序、章里第几排好。 */
    readonly tellingsByBeat: ReadonlyMap<string, readonly Telling[]>;
    readonly compiled: CompiledCalendar;
}

export function buildBeatIndex(state: BeatState): BeatIndex {
    const chapterById = new Map(state.chapters.map((c) => [c.id, c]));
    const tellingsByBeat = new Map<string, Telling[]>();
    for (const t of state.tellings) {
        const list = tellingsByBeat.get(t.beatId) ?? [];
        list.push(t);
        tellingsByBeat.set(t.beatId, list);
    }
    for (const list of tellingsByBeat.values()) {
        list.sort((a, b) => (chapterById.get(a.chapterId)?.order ?? 0) - (chapterById.get(b.chapterId)?.order ?? 0) || a.order - b.order);
    }
    const beatsByScene = new Map<string, Beat[]>();
    for (const b of state.beats) {
        if (!b.sceneId) continue;
        (beatsByScene.get(b.sceneId) ?? beatsByScene.set(b.sceneId, []).get(b.sceneId)!).push(b);
    }
    for (const list of beatsByScene.values()) list.sort(compareBeatAt);
    return {
        state,
        chapterById,
        volumeById: new Map(state.volumes.map((v) => [v.id, v])),
        beatById: new Map(state.beats.map((b) => [b.id, b])),
        tagById: new Map(state.tags.map((t) => [t.id, t])),
        perspectiveById: new Map(state.perspectives.map((p) => [p.id, p])),
        worldById: new Map(state.worlds.map((w) => [w.id, w])),
        decisionById: new Map(state.decisions.map((d) => [d.id, d])),
        sceneById: new Map(state.scenes.map((s) => [s.id, s])),
        beatsByScene,
        tellingsByBeat,
        compiled: compileCalendar(state.time.calendar),
    };
}

export function chapterOrderOf(idx: BeatIndex, chapterId: string | null | undefined): number {
    if (!chapterId) return Number.POSITIVE_INFINITY;
    return idx.chapterById.get(chapterId)?.order ?? Number.POSITIVE_INFINITY;
}

// ---------------------------------------------------------------------------
// 先后：全序
// ---------------------------------------------------------------------------

const idCollator = new Intl.Collator("en", {numeric: true});

/** 新键之间的间隔：2 的幂，取中数时能多分几次还是精确的。 */
export const KEY_STEP = 1024;

/**
 * 两拍先后的全序：键小的在前，键相同再按 id；没先后的排在最后。返回负数是 a 在前；只有同一拍才返回 0。
 * “同时”不是先后相等：同时的两拍在全序里仍有前后，只是因果网图里放在同一列。
 */
export function compareBeatAt(a: Beat, b: Beat): number {
    const ka = a.at ?? Number.POSITIVE_INFINITY;
    const kb = b.at ?? Number.POSITIVE_INFINITY;
    if (ka !== kb) return ka < kb ? -1 : 1;
    return idCollator.compare(a.id, b.id);
}

// ---------------------------------------------------------------------------
// 讲述与卡片上的字
// ---------------------------------------------------------------------------

export function tellingsOf(idx: BeatIndex, beatId: string): readonly Telling[] {
    return idx.tellingsByBeat.get(beatId) ?? [];
}

export function beatLook(idx: BeatIndex, beat: Beat): BeatLook {
    if (beat.certainty === "idea") return "idea";
    return tellingsOf(idx, beat.id).some((t) => t.written) ? "written" : "unwritten";
}

export const BEAT_LOOK_LABEL: Readonly<Record<BeatLook, string>> = {get written() { return bt("written"); }, get unwritten() { return bt("unwritten"); }, get idea() { return bt("idea"); }};

/** 卡片底行讲述那一格：没讲过写“未讲”，讲过两次以上写“讲 N 次”，讲过一次不写（不写章）。 */
export function tellingNote(idx: BeatIndex, beatId: string): string {
    const n = tellingsOf(idx, beatId).length;
    if (n === 0) return bt("untold");
    return n > 1 ? bt("toldTimes", {count: n}) : "";
}

// ---------------------------------------------------------------------------
// 世界线：哪些拍看得到
// ---------------------------------------------------------------------------

/** `ancestorId` 是不是 `worldId` 的祖先（沿 parentId 往上，防环）。 */
export function isWorldAncestor(idx: BeatIndex, worldId: string, ancestorId: string): boolean {
    const seen = new Set<string>([worldId]);
    let cur = idx.worldById.get(worldId)?.parentId ?? null;
    while (cur && !seen.has(cur)) {
        if (cur === ancestorId) return true;
        seen.add(cur);
        cur = idx.worldById.get(cur)?.parentId ?? null;
    }
    return false;
}

/**
 * 一拍在某条世界线上看不看得到：本线的拍，加上祖先线上标了“子线共用”的拍（切口之前的共同过去）；落选的候选、
 * 拍板后没选中的选项不看。与旧的按场景的 `buildWorldGraph` 同一口径（只取 shared 与 native）。
 */
export function isBeatVisibleIn(idx: BeatIndex, beat: Beat, worldId: string): boolean {
    if (beat.discardedInDecisionId) return false;
    if (beat.decisionId) {
        const d = idx.decisionById.get(beat.decisionId);
        if (d?.resolvedOptionId && beat.decisionOptionId !== d.resolvedOptionId) return false;
    }
    if (beat.worldId === worldId) return true;
    return Boolean(beat.sharedInChildren) && isWorldAncestor(idx, worldId, beat.worldId);
}

/** 这条世界线上的一条前因（两端都看得到、不跨世界线）。 */
export interface BeatEdge {
    readonly id: string;
    readonly sourceId: string;
    readonly targetId: string;
    readonly note?: string;
}

/** 跨世界线（或前因在这条线上看不到）的前因：卡片里写成一行引用。 */
export interface CrossWorldRef {
    readonly beatId: string;
    readonly text: string;
    readonly worldId: string;
    readonly worldName: string;
    readonly note?: string;
}

export interface BeatWorldView {
    readonly worldId: string;
    /** 有先后的拍，按全序。 */
    readonly placed: readonly Beat[];
    /** 没有先后的拍，按 id。 */
    readonly unplaced: readonly Beat[];
    readonly byId: ReadonlyMap<string, Beat>;
    /** 有先后的拍在全序里的下标。 */
    readonly rank: ReadonlyMap<string, number>;
    readonly edges: readonly BeatEdge[];
    readonly edgeById: ReadonlyMap<string, BeatEdge>;
    readonly inEdges: ReadonlyMap<string, readonly BeatEdge[]>;
    readonly outEdges: ReadonlyMap<string, readonly BeatEdge[]>;
    readonly crossRefs: ReadonlyMap<string, readonly CrossWorldRef[]>;
    /** 从这一拍分出去的子世界线。 */
    readonly forks: ReadonlyMap<string, readonly BeatWorld[]>;
}

export function beatEdgeId(sourceId: string, targetId: string): string {
    return `${sourceId}->${targetId}`;
}

export function buildWorldView(idx: BeatIndex, worldId: string): BeatWorldView {
    const visible = idx.state.beats.filter((b) => isBeatVisibleIn(idx, b, worldId));
    const placed = visible.filter((b) => b.at !== null).sort(compareBeatAt);
    const unplaced = visible.filter((b) => b.at === null).sort((a, b) => idCollator.compare(a.id, b.id));
    const byId = new Map(visible.map((b) => [b.id, b]));
    const rank = new Map(placed.map((b, i) => [b.id, i]));
    const edges: BeatEdge[] = [];
    const inEdges = new Map<string, BeatEdge[]>();
    const outEdges = new Map<string, BeatEdge[]>();
    const crossRefs = new Map<string, CrossWorldRef[]>();
    for (const target of visible) {
        for (const cause of target.causes) {
            const source = idx.beatById.get(cause.beatId);
            if (!source) continue;
            if (cause.crossWorld || !byId.has(source.id)) {
                const world = idx.worldById.get(source.worldId);
                const list = crossRefs.get(target.id) ?? [];
                list.push({beatId: source.id, text: source.text, worldId: source.worldId, worldName: world?.name ?? source.worldId, ...(cause.note ? {note: cause.note} : {})});
                crossRefs.set(target.id, list);
                continue;
            }
            const edge: BeatEdge = {id: beatEdgeId(source.id, target.id), sourceId: source.id, targetId: target.id, ...(cause.note ? {note: cause.note} : {})};
            edges.push(edge);
            (inEdges.get(target.id) ?? inEdges.set(target.id, []).get(target.id)!).push(edge);
            (outEdges.get(source.id) ?? outEdges.set(source.id, []).get(source.id)!).push(edge);
        }
    }
    const forks = new Map<string, BeatWorld[]>();
    for (const w of idx.state.worlds) {
        if (w.parentId !== worldId || !w.forkBeatId || !byId.has(w.forkBeatId)) continue;
        (forks.get(w.forkBeatId) ?? forks.set(w.forkBeatId, []).get(w.forkBeatId)!).push(w);
    }
    return {worldId, placed, unplaced, byId, rank, edges, edgeById: new Map(edges.map((e) => [e.id, e])), inEdges, outEdges, crossRefs, forks};
}

// ---------------------------------------------------------------------------
// 同时
// ---------------------------------------------------------------------------

/** “同时”这条说法：`after`、起点对起点、间隔恰为零。 */
export function isSimultaneityStatement(t: BeatTime): t is Statement & {readonly kind: "after"; readonly of: string} {
    if (t.kind !== "after") return false;
    if ((t.edge ?? "start") !== "start" || t.gap === undefined || "word" in t.gap) return false;
    return (t.gap.min ?? 0) === 0 && t.gap.max === 0;
}

/** 写一条“和某拍同时”的说法。 */
export function simultaneityStatement(ofBeatId: string): Statement {
    return {kind: "after", of: ofBeatId, gap: {min: 0, max: 0, unit: "minute"}, basis: {kind: "author"}};
}

/**
 * 同时的组：用“同时”说法连在一起的有先后的拍（并查集）。返回拍 id 到组的代表（组里全序最前的那拍）；单独一拍不在表里。
 * `beats` 要按全序排好（世界线视图的 `placed`，或全书有先后的拍）；`inScope` 给了时只看这些拍。
 */
export function simultaneousGroupsOf(beats: readonly Beat[], inScope: (id: string) => boolean = () => true): ReadonlyMap<string, string> {
    const order = new Map<string, number>();
    beats.forEach((b, i) => {
        if (b.at !== null && inScope(b.id)) order.set(b.id, i);
    });
    const parent = new Map<string, string>();
    const find = (x: string): string => {
        let r = x;
        while (parent.get(r) !== r) r = parent.get(r)!;
        let c = x;
        while (parent.get(c) !== r) {
            const n = parent.get(c)!;
            parent.set(c, r);
            c = n;
        }
        return r;
    };
    for (const id of order.keys()) parent.set(id, id);
    for (const b of beats) {
        if (!order.has(b.id)) continue;
        for (const t of b.when) {
            if (!isSimultaneityStatement(t) || !order.has(t.of)) continue;
            const ra = find(b.id);
            const rb = find(t.of);
            if (ra === rb) continue;
            // 代表取全序靠前的那拍
            if (order.get(ra)! < order.get(rb)!) parent.set(rb, ra);
            else parent.set(ra, rb);
        }
    }
    const size = new Map<string, number>();
    for (const id of parent.keys()) size.set(find(id), (size.get(find(id)) ?? 0) + 1);
    const out = new Map<string, string>();
    for (const id of parent.keys()) {
        const r = find(id);
        if ((size.get(r) ?? 0) > 1) out.set(id, r);
    }
    return out;
}

/** 一条世界线上同时的组；`only` 给了时只看这些拍（筛选“只留这些”时）。 */
export function simultaneousGroups(view: BeatWorldView, only?: ReadonlySet<string>): ReadonlyMap<string, string> {
    return simultaneousGroupsOf(view.placed, only ? (id) => only.has(id) : undefined);
}

// ---------------------------------------------------------------------------
// 一场戏
// ---------------------------------------------------------------------------

/** 一场戏在一条世界线的视图里：有先后、在范围里的拍按先后排（没先后的拍不进块，照常画成虚线框的拍卡）。 */
export interface SceneUnit {
    readonly sceneId: string;
    readonly beatIds: readonly string[];
}

/** 这条世界线上看得到的每一场戏；`only` 给了时只算这些拍，一拍都不剩的场不列。 */
export function sceneUnits(view: BeatWorldView, only?: ReadonlySet<string>): ReadonlyMap<string, SceneUnit> {
    const out = new Map<string, {sceneId: string; beatIds: string[]}>();
    for (const b of view.placed) {
        if (!b.sceneId || (only && !only.has(b.id))) continue;
        (out.get(b.sceneId) ?? out.set(b.sceneId, {sceneId: b.sceneId, beatIds: []}).get(b.sceneId)!).beatIds.push(b.id);
    }
    return out;
}

/** 一段拍接在外面的前因：哪条前因（跨世界线的引用没有 edgeId）、接在第几拍（从 1 起）。 */
export interface SceneStrayLink {
    readonly edgeId: string | null;
    readonly beatId: string;
    readonly otherId: string;
    readonly index: number;
}

/**
 * 一段拍合成一张卡时丢不丢东西（{@link sceneShape}）：从外面进来的前因都接第一拍（进来几条都行）、出去的后果都从最后一拍出、
 * 里面相邻两拍之间有前因、里面的前因只有这几条（串成一条）。
 */
export interface SceneShape {
    readonly beatIds: readonly string[];
    readonly lossless: boolean;
    /** 从外面进来、接在第一拍以外的（含跨世界线的引用）。 */
    readonly strayIn: readonly SceneStrayLink[];
    /** 从最后一拍以外出去的。 */
    readonly strayOut: readonly SceneStrayLink[];
    /** 第 i 拍与第 i + 1 拍之间没有前因的 i（从 1 起）。 */
    readonly gaps: readonly number[];
    /** 里面不是相邻两拍之间的前因。 */
    readonly skips: readonly string[];
}

export function sceneShape(view: BeatWorldView, beatIds: readonly string[]): SceneShape {
    const pos = new Map(beatIds.map((id, i) => [id, i]));
    const last = beatIds.length - 1;
    const strayIn: SceneStrayLink[] = [];
    const strayOut: SceneStrayLink[] = [];
    const skips: string[] = [];
    const chain = new Set<number>();
    for (const id of beatIds) {
        const i = pos.get(id)!;
        for (const e of view.inEdges.get(id) ?? []) {
            const j = pos.get(e.sourceId);
            if (j === undefined) {
                if (i !== 0) strayIn.push({edgeId: e.id, beatId: id, otherId: e.sourceId, index: i + 1});
            } else if (j === i - 1) chain.add(j);
            else skips.push(e.id);
        }
        if (i !== 0) for (const r of view.crossRefs.get(id) ?? []) strayIn.push({edgeId: null, beatId: id, otherId: r.beatId, index: i + 1});
        if (i !== last) for (const e of view.outEdges.get(id) ?? []) if (!pos.has(e.targetId)) strayOut.push({edgeId: e.id, beatId: id, otherId: e.targetId, index: i + 1});
    }
    const gaps: number[] = [];
    for (let i = 0; i < last; i += 1) if (!chain.has(i)) gaps.push(i + 1);
    return {beatIds, lossless: strayIn.length === 0 && strayOut.length === 0 && gaps.length === 0 && skips.length === 0, strayIn, strayOut, gaps, skips};
}

function noSuggestKey(a: string, b: string): string {
    return a < b ? `${a}\0${b}` : `${b}\0${a}`;
}

function appendNoSuggestPairs(state: BeatState, pairs: readonly (readonly [string, string])[]): readonly (readonly [string, string])[] | undefined {
    if (pairs.length === 0) return state.noSuggestPairs;
    const seen = new Set((state.noSuggestPairs ?? []).map(([a, b]) => noSuggestKey(a, b)));
    const next: [string, string][] = (state.noSuggestPairs ?? []).map(([a, b]) => [a, b]);
    let added = false;
    for (const [a, b] of pairs) {
        if (a === b) continue;
        const norm: [string, string] = a < b ? [a, b] : [b, a];
        const k = noSuggestKey(norm[0], norm[1]);
        if (!seen.has(k)) {
            seen.add(k);
            next.push(norm);
            added = true;
        }
    }
    return added ? next : state.noSuggestPairs;
}

function ownDateTicks(idx: BeatIndex, beat: Beat): {readonly lo: number; readonly hi: number} | null {
    let lo = Number.NEGATIVE_INFINITY;
    let hi = Number.POSITIVE_INFINITY;
    let any = false;
    for (const t of beat.when) {
        if (t.kind !== "date") continue;
        const r = dateRange(idx.compiled, t);
        if ("invalid" in r) continue;
        any = true;
        lo = Math.max(lo, r.lo);
        hi = Math.min(hi, r.hi);
    }
    return any && lo <= hi ? {lo, hi} : null;
}

/** 一拍是否写了明确的时间说法（排除“同时”这条排版约束）。 */
function hasBeatTime(beat: Beat, times?: BeatTimes): boolean {
    if (beat.when.some((t) => !isSimultaneityStatement(t))) return true;
    return times?.byBeat.get(beat.id)?.state === "ok";
}

/** 一拍的 `lasts` 说法里明确给出的最短持续时长（tick）；没有为 0。 */
function minLastsTicks(idx: BeatIndex, beat: Beat): number {
    let maxLo = 0;
    for (const t of beat.when) {
        if (t.kind !== "lasts") continue;
        const lowered = lowerStatement(t, idx.compiled, idx.state.time.fuzzy ?? DEFAULT_FUZZY);
        if (lowered.kind !== "constraints") continue;
        for (const c of lowered.constraints) {
            if (c.from.kind === "event" && c.from.event === "self" && c.from.edge === "start" && c.to.kind === "event" && c.to.event === "self" && c.to.edge === "end" && Number.isFinite(c.lo)) {
                maxLo = Math.max(maxLo, c.lo);
            }
        }
    }
    return maxLo;
}

/** 两拍之间直接由 `after`/`before` 说法写明的最短间隔（tick）；没有为 0。 */
function minDirectGapTicks(idx: BeatIndex, a: Beat, b: Beat): number {
    let maxLo = 0;
    const inspect = (owner: Beat, otherId: string, kind: "after" | "before") => {
        for (const t of owner.when) {
            if (t.kind !== kind || t.of !== otherId || isSimultaneityStatement(t)) continue;
            const lowered = lowerStatement(t, idx.compiled, idx.state.time.fuzzy ?? DEFAULT_FUZZY);
            if (lowered.kind !== "constraints") continue;
            for (const c of lowered.constraints) {
                if (Number.isFinite(c.lo) && c.lo > 0) maxLo = Math.max(maxLo, c.lo);
            }
        }
    };
    inspect(b, a.id, "after");
    inspect(a, b.id, "before");
    return maxLo;
}

/**
 * 相邻两拍能不能被提示合成同一场戏（第十一段）：
 * - 刚从同一场拿出来的拍不再和原场残段合回去（`noSuggestPairs`）；
 * - 两边都写了地点且地点不同时不提示；
 * - 两边都写了时间，且求解区间间距、日期区间间距、直接相对间隔或任一方持续时长超过 1 天时不提示。
 */
function canPairForScene(a: Beat, b: Beat, noSuggest: ReadonlySet<string>, idx?: BeatIndex, times?: BeatTimes): boolean {
    if (noSuggest.has(noSuggestKey(a.id, b.id))) return false;
    const pa = a.place?.trim() ?? "";
    const pb = b.place?.trim() ?? "";
    if (pa && pb && pa !== pb) return false;
    if (idx && hasBeatTime(a, times) && hasBeatTime(b, times)) {
        const tpd = idx.compiled.ticksPerDay;
        const ta = times?.byBeat.get(a.id);
        const tb = times?.byBeat.get(b.id);
        if (ta?.state === "ok" && tb?.state === "ok" && ta.lo !== undefined && ta.hi !== undefined && tb.lo !== undefined && tb.hi !== undefined) {
            const gap = Math.max(0, tb.lo - ta.hi, ta.lo - tb.hi);
            if (gap > tpd) return false;
        }
        const da = ownDateTicks(idx, a);
        const db = ownDateTicks(idx, b);
        if (da && db) {
            const gap = Math.max(0, db.lo - da.hi, da.lo - db.hi);
            if (gap > tpd) return false;
        }
        if (minDirectGapTicks(idx, a, b) > tpd) return false;
        if (minLastsTicks(idx, a) > tpd || minLastsTicks(idx, b) > tpd) return false;
    }
    return true;
}

export interface SceneSuggestionOptions {
    readonly idx?: BeatIndex;
    readonly times?: BeatTimes;
}

/**
 * 提示合成一场：没归场的单线段——几拍一条前因接一条前因串起来、中间的拍只有这一进一出、不丢东西（{@link sceneShape}），
 * 都在同一条世界线上，至少两拍；并跳过时间相差超过一天（两边都写了时间时）、地点不同（两边都写了地点时）或刚从原场拿出来的拍对。
 * 只提示，作者确认了才合（{@link mergeIntoScene}）。按第一拍的先后排。
 */
export function findSceneSuggestions(view: BeatWorldView, only?: ReadonlySet<string>, options?: SceneSuggestionOptions): readonly (readonly string[])[] {
    const idx = options?.idx;
    const times = options?.times;
    const noSuggest = new Set((idx?.state.noSuggestPairs ?? []).map(([a, b]) => noSuggestKey(a, b)));
    const free = (b: Beat | undefined): b is Beat => Boolean(b && b.at !== null && !b.sceneId && view.rank.has(b.id) && (!only || only.has(b.id)));
    // 一拍接下一拍：它只有一条后果，那条后果只有它这一个前因（没有跨世界线的引用），两拍在同一条世界线上且满足时空与未刚拿出条件
    const nextOf = new Map<string, string>();
    const hasPrev = new Set<string>();
    for (const b of view.placed) {
        if (!free(b)) continue;
        const outs = view.outEdges.get(b.id) ?? [];
        if (outs.length !== 1) continue;
        const t = view.byId.get(outs[0]!.targetId);
        if (!free(t) || t.worldId !== b.worldId) continue;
        if ((view.inEdges.get(t.id)?.length ?? 0) !== 1 || (view.crossRefs.get(t.id)?.length ?? 0) > 0) continue;
        if (!canPairForScene(b, t, noSuggest, idx, times)) continue;
        nextOf.set(b.id, t.id);
        hasPrev.add(t.id);
    }
    const out: string[][] = [];
    for (const b of view.placed) {
        if (!nextOf.has(b.id) || hasPrev.has(b.id)) continue;
        const run = [b.id];
        for (let cur = nextOf.get(b.id); cur && !run.includes(cur); cur = nextOf.get(cur)) run.push(cur);
        if (run.length >= 2 && sceneShape(view, run).lossless) out.push(run);
    }
    return out;
}

/**
 * 把几拍合成一场戏（作者在提示上确认以后）：都要有先后、还没归场、在同一条世界线上、合起来不丢东西。新的一场排在
 * `scenes` 最后，id 不与已有的重复。
 */
export function mergeIntoScene(state: BeatState, beatIds: readonly string[], title: string): BeatMutation & {readonly sceneId?: string} {
    const idx = buildBeatIndex(state);
    const name = title.trim();
    if (!name) return {ok: false, state, reason: bt("aSceneNeedsAName")};
    if (beatIds.length < 2) return {ok: false, state, reason: bt("aSceneNeedsAtLeastTwo")};
    const beats = beatIds.map((id) => idx.beatById.get(id));
    if (beats.some((b) => !b)) return {ok: false, state, reason: bt("someOfTheseBeatsNoLonger")};
    const list = (beats as Beat[]).slice().sort(compareBeatAt);
    if (list.some((b) => b.at === null)) return {ok: false, state, reason: bt("beatsWithoutAnOrderCantBe")};
    if (list.some((b) => b.sceneId)) return {ok: false, state, reason: bt("someOfTheseBeatsAlreadyBelong")};
    const worldId = list[0]!.worldId;
    if (list.some((b) => b.worldId !== worldId)) return {ok: false, state, reason: bt("allBeatsInASceneMust")};
    const shape = sceneShape(buildWorldView(idx, worldId), list.map((b) => b.id));
    if (!shape.lossless) return {ok: false, state, reason: bt("mergingTheseBeatsWouldLoseA")};
    let n = state.scenes.length + 1;
    while (idx.sceneById.has(`sc${n}`)) n += 1;
    const sceneId = `sc${n}`;
    const ids = new Set(list.map((b) => b.id));
    const nextNoSuggest = state.noSuggestPairs?.filter(([a, b]) => !(ids.has(a) && ids.has(b)));
    return {
        ok: true,
        sceneId,
        touched: list.map((b) => b.id),
        message: bt("mergeIntoASceneBeats", {name, n: list.length}),
        state: {
            ...state,
            scenes: [...state.scenes, {id: sceneId, title: name}],
            beats: state.beats.map((b) => (ids.has(b.id) ? {...b, sceneId} : b)),
            ...(nextNoSuggest ? {noSuggestPairs: nextNoSuggest} : {}),
        },
    };
}

// ---------------------------------------------------------------------------
// 因果网图的列
// ---------------------------------------------------------------------------

export interface BeatColumn {
    readonly index: number;
    /** 这一列里的拍，按全序（含块里的拍）。 */
    readonly beatIds: readonly string[];
    /** 这一列有一组同时的拍。 */
    readonly simultaneous: boolean;
    /** 这一列是待定决策几个选项的同一步（几选一并排）。 */
    readonly decisionId: string | null;
    /** 占这一列的场（交叉剪辑、几选一时不止一场）。 */
    readonly sceneIds: readonly string[];
}

export interface BeatColumns {
    readonly columns: readonly BeatColumn[];
    readonly colOf: ReadonlyMap<string, number>;
}

export interface BeatColumnOptions {
    /** 只排这些拍（“只留这些”压缩列）。 */
    readonly only?: ReadonlySet<string>;
}

/**
 * 一拍一列，几种拍并进同一列（并查集，列按里面最前那拍的先后排）：
 * - 同时的一组；
 * - 待定决策几个选项的第 i 拍（不是“同时”，是几选一并排）；
 * - 一场戏占一列（竖排成一个块）：先后落在它第一拍与最后一拍之间的别的拍算作和这一场同时，进同一列；两场的先后有交叠
 *   （交叉剪辑）也就进了同一列，上下叠放。几选一的几个选项各是一场时，它们因此并在同一列里上下叠放。
 */
export function buildBeatColumns(view: BeatWorldView, options: BeatColumnOptions = {}): BeatColumns {
    const only = options.only;
    const items = view.placed.filter((b) => !only || only.has(b.id));
    const pos = new Map(items.map((b, i) => [b.id, i]));
    const parent = items.map((_, i) => i);
    const find = (x: number): number => {
        while (parent[x] !== x) {
            parent[x] = parent[parent[x]!]!;
            x = parent[x]!;
        }
        return x;
    };
    const union = (a: number, b: number) => {
        const ra = find(a);
        const rb = find(b);
        if (ra !== rb) parent[Math.max(ra, rb)] = Math.min(ra, rb);
    };
    const groups = simultaneousGroups(view, only);
    for (const [id, rep] of groups) union(pos.get(id)!, pos.get(rep)!);
    const stepLead = new Map<string, number>();
    const stepCounter = new Map<string, number>();
    const decisionStepped = new Set<number>();
    for (const b of items) {
        if (!b.decisionId || !b.decisionOptionId) continue;
        const optionKey = `${b.decisionId}:${b.decisionOptionId}`;
        const step = stepCounter.get(optionKey) ?? 0;
        stepCounter.set(optionKey, step + 1);
        const key = `${b.decisionId}:${step}`;
        const lead = stepLead.get(key);
        if (lead === undefined) stepLead.set(key, pos.get(b.id)!);
        else union(lead, pos.get(b.id)!);
        decisionStepped.add(pos.get(b.id)!);
    }
    for (const unit of sceneUnits(view, only).values()) {
        const lo = pos.get(unit.beatIds[0]!)!;
        const hi = pos.get(unit.beatIds.at(-1)!)!;
        for (let i = lo + 1; i <= hi; i += 1) union(lo, i);
    }
    const columns: {index: number; beatIds: string[]; simultaneous: boolean; decisionId: string | null; sceneIds: string[]}[] = [];
    const colOfRoot = new Map<number, number>();
    const colOf = new Map<string, number>();
    items.forEach((b, i) => {
        const root = find(i);
        let col = colOfRoot.get(root);
        if (col === undefined) {
            col = columns.length;
            colOfRoot.set(root, col);
            columns.push({index: col, beatIds: [], simultaneous: false, decisionId: null, sceneIds: []});
        }
        const c = columns[col]!;
        c.beatIds.push(b.id);
        if (groups.has(b.id)) c.simultaneous = true;
        if (decisionStepped.has(i) && !c.decisionId) c.decisionId = b.decisionId ?? null;
        if (b.sceneId && !c.sceneIds.includes(b.sceneId)) c.sceneIds.push(b.sceneId);
        colOf.set(b.id, col);
    });
    // 并查集的根是组里最前那拍，所以列已经按最前那拍的先后排好；几选一时一列里别的选项的拍晚于根，不影响次序
    return {columns, colOf};
}

// ---------------------------------------------------------------------------
// 检查
// ---------------------------------------------------------------------------

export interface TimeConflictItem {
    /** 打架的环涉及的拍，按全序。 */
    readonly beatIds: readonly string[];
    /** 环上说法的原话（没有原话的写说法的种类）。 */
    readonly quotes: readonly string[];
    /** 环上的说法：哪一拍的第几条（第九段：修正“按时间挪先后”要知道哪一条是两拍之间的关系）。 */
    readonly refs: readonly {readonly beatId: string; readonly index: number}[];
}

/** 四类检查。因只能早于果是硬规则（写入时就保证），所以没有“因晚于果”这一类。 */
export interface BeatChecks {
    /** 未接因：不是日常、既无前因也无后果。 */
    readonly unlinked: readonly string[];
    /** 无根：有后果没前因的链头（作者标了开端的不算）；只列出，不算问题。 */
    readonly rootless: readonly string[];
    /** 悬尾：已写的拍有前因没后果。 */
    readonly dangling: readonly string[];
    readonly timeConflicts: readonly TimeConflictItem[];
}

/**
 * 检查：沿用 docs/specs/plot/author-ui.md 模式 2 的判据（第 120 行），去掉其中的“非前史”：先后不分前史，排在最前面的那几拍
 * （背景）也照样算未接因与无根；故事开头本来就没有前因，由作者标“开端”（`Beat.opening`），无根跳过它。
 */
export function computeBeatChecks(idx: BeatIndex, view: BeatWorldView, times: BeatTimes): BeatChecks {
    const all = [...view.placed, ...view.unplaced];
    const hasIn = (id: string) => (view.inEdges.get(id)?.length ?? 0) > 0 || (view.crossRefs.get(id)?.length ?? 0) > 0;
    const hasOut = (id: string) => (view.outEdges.get(id)?.length ?? 0) > 0;
    const unlinked: string[] = [];
    const rootless: string[] = [];
    const dangling: string[] = [];
    for (const b of all) {
        if (b.held) continue;
        if (!b.standalone && !hasIn(b.id) && !hasOut(b.id)) unlinked.push(b.id);
        if (!hasIn(b.id) && hasOut(b.id) && !b.opening && b.nature !== "narration") rootless.push(b.id);
        if (beatLook(idx, b) === "written" && hasIn(b.id) && !hasOut(b.id) && !b.ending) dangling.push(b.id);
    }
    return {unlinked, rootless, dangling, timeConflicts: times.conflicts};
}

/** 一条前因违不违反“因只能早于果”：前因的键不小于后果的（同一组同时的、任一端没先后的不算）。自检与样本换算用。 */
export function violatesCauseOrder(source: Beat, target: Beat, groups: ReadonlyMap<string, string>): boolean {
    if (source.at === null || target.at === null) return false;
    const gs = groups.get(source.id);
    if (gs !== undefined && gs === groups.get(target.id)) return false;
    return compareBeatAt(source, target) > 0;
}

// ---------------------------------------------------------------------------
// 先后的写入（下一段编辑要接；这一段只用脚本自检）
// ---------------------------------------------------------------------------

/** 全书有先后的拍的键，从小到大（`exclude` 里的拍不算）。 */
function sortedKeys(state: BeatState, exclude?: ReadonlySet<string>): number[] {
    const keys: number[] = [];
    for (const b of state.beats) if (b.at !== null && !exclude?.has(b.id)) keys.push(b.at);
    return keys.sort((a, b) => a - b);
}

/** 键 `k` 之后紧挨着的下一个键（没有为 null）。 */
function nextKeyAfter(keys: readonly number[], k: number): number | null {
    let lo = 0;
    let hi = keys.length;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (keys[mid]! <= k) lo = mid + 1;
        else hi = mid;
    }
    return keys[lo] ?? null;
}

/** 键 `k` 之前紧挨着的上一个键（没有为 null）。 */
function prevKeyBefore(keys: readonly number[], k: number): number | null {
    let lo = 0;
    let hi = keys.length;
    while (lo < hi) {
        const mid = (lo + hi) >> 1;
        if (keys[mid]! < k) lo = mid + 1;
        else hi = mid;
    }
    return lo > 0 ? keys[lo - 1]! : null;
}

/**
 * 在 `a` 与 `b`（都不含）之间等分出 `n` 个键；`b` 为 null 时往后每隔 `KEY_STEP` 一个。分不开（浮点数用尽）时为 null。第九段拖进两列
 * 之间要用（分不开时先 {@link renumberKeys}），插在一拍旁边用 {@link insertKeyNextTo}。
 */
export function keysBetween(a: number, b: number | null, n: number): number[] | null {
    const out: number[] = [];
    for (let i = 1; i <= n; i += 1) out.push(b === null ? a + i * KEY_STEP : a + ((b - a) * i) / (n + 1));
    const ok = out.every((k, i) => k > (i === 0 ? a : out[i - 1]!) && (b === null || k < b));
    return ok ? out : null;
}

/** 全书的键重排成等间隔（保持全序）：取中数分不开时用。 */
export function renumberKeys(state: BeatState): BeatState {
    const placed = state.beats.filter((b) => b.at !== null).sort(compareBeatAt);
    const keyOf = new Map(placed.map((b, i) => [b.id, (i + 1) * KEY_STEP]));
    return {...state, beats: state.beats.map((b) => (keyOf.has(b.id) ? {...b, at: keyOf.get(b.id)!} : b))};
}

/**
 * 第一次讲到一拍、而它还没有先后时排一次：排在之前讲过的拍（讲述在这一次之前、这条世界线上看得到、有先后的）里最晚的那拍
 * 之后，紧挨着它；之前没讲过别的拍时排在这条世界线的最前面。只排这一次，以后与章无关（章节编排那一段在写第一次讲述时调用）。
 * 这拍已经有先后时原样返回它的键。
 */
export function firstTellingKey(state: BeatState, beatId: string, telling: Pick<Telling, "chapterId" | "order">): number | null {
    const idx = buildBeatIndex(state);
    const beat = idx.beatById.get(beatId);
    if (!beat) return null;
    if (beat.at !== null) return beat.at;
    const view = buildWorldView(idx, beat.worldId);
    const here = chapterOrderOf(idx, telling.chapterId);
    const before = (t: Telling) => {
        const c = chapterOrderOf(idx, t.chapterId);
        return c < here || (c === here && t.order < telling.order);
    };
    let latest: number | null = null;
    for (const b of view.placed) if (b.id !== beatId && tellingsOf(idx, b.id).some(before)) latest = latest === null ? b.at! : Math.max(latest, b.at!);
    const keys = sortedKeys(state, new Set([beatId]));
    if (latest === null) {
        const first = view.placed[0]?.at ?? null;
        if (first === null) return KEY_STEP;
        const prev = prevKeyBefore(keys, first);
        return prev === null ? first - KEY_STEP : (prev + first) / 2;
    }
    return keysBetween(latest, nextKeyAfter(keys, latest), 1)?.[0] ?? null;
}

/** 全书的前因反过来：拍 id 到以它为前因的拍（跨世界线的前因不比先后，不算）。 */
function effectsIndex(state: BeatState): Map<string, string[]> {
    const out = new Map<string, string[]>();
    for (const b of state.beats) for (const c of b.causes) if (!c.crossWorld) (out.get(c.beatId) ?? out.set(c.beatId, []).get(c.beatId)!).push(b.id);
    return out;
}

/**
 * 接 `cause` → `effectId` 而后果排在前因后面时要挪先后的拍：后果，它下游里排在前因之前的；挪的拍在一组“同时”里时，那一组里排在
 * 前因之前的一起挪（同时的几拍留在同一列，挪散了“同时”的说法还在、却画不到一列里），它们的下游同样。前因自己那一组不动。
 * 跟着同时组挪的拍在前因的上游时（它是前因的前因，又和后果同时）挪不了，是绕着“同时”成了环：`blocker` 是那一拍。
 */
function beatsToMove(
    idx: BeatIndex,
    effects: ReadonlyMap<string, readonly string[]>,
    groups: ReadonlyMap<string, string>,
    cause: Beat,
    effectId: string,
): {readonly ids: Set<string>; readonly blocker: Beat | null} {
    const early = (id: string) => {
        const b = idx.beatById.get(id);
        return Boolean(b && b.at !== null && compareBeatAt(b, cause) < 0);
    };
    const members = new Map<string, string[]>();
    for (const [id, g] of groups) (members.get(g) ?? members.set(g, []).get(g)!).push(id);
    const causeGroup = groups.get(cause.id);
    const out = new Set<string>();
    let blocker: Beat | null = null;
    const queue = [effectId];
    while (queue.length > 0) {
        const id = queue.pop()!;
        if (out.has(id)) continue;
        out.add(id);
        for (const t of effects.get(id) ?? []) if (!out.has(t) && early(t)) queue.push(t);
        const g = groups.get(id);
        if (g === undefined || g === causeGroup) continue;
        for (const other of members.get(g) ?? []) {
            if (out.has(other) || !early(other)) continue;
            if (!blocker && downstreamOf(effects, other).has(cause.id)) blocker = idx.beatById.get(other) ?? null;
            queue.push(other);
        }
    }
    return {ids: out, blocker};
}

/** 从 `fromId` 沿后果走到的所有拍（不含它自己）。 */
function downstreamOf(effects: ReadonlyMap<string, readonly string[]>, fromId: string): Set<string> {
    const seen = new Set<string>();
    const stack = [fromId];
    while (stack.length > 0) {
        const id = stack.pop()!;
        for (const t of effects.get(id) ?? []) {
            if (seen.has(t)) continue;
            seen.add(t);
            stack.push(t);
        }
    }
    return seen;
}

/**
 * 接一条前因（`causeId` 是 `effectId` 的前因）。因只能早于果：前因排在后果后面时，把后果连同它的下游里排在前因之前的那些
 * 一起挪到前因之后，紧挨着前因、保持它们之间原来的先后（挪后不会让它们的前因变晚于自己，下游里本来就在前因之后的仍在它们之后）；
 * 挪的拍在一组“同时”里时那一组一起挪（{@link beatsToMove}）。
 * 成环拒绝；前因在后果的世界线上看不到、但在它的祖先线上时记作跨世界线的前因，不比先后（回溯的人记得上一次）；前因在子孙线或
 * 旁支上（后果那条线看不到那条线）拒绝。同一组同时的两拍之间接前因不算违反，不挪。
 *
 * 两拍都没有先后、都记着“在哪一拍附近”（`rel: card`）且追到同一拍时，后果在先后轴上不在前因右边就把它挪到前因右边一列（`nudged`）：
 * 规划阶段的虚线框也照“因在前、果在后”排，免得线绕回来。
 */
export function connectCause(state: BeatState, causeId: string, effectId: string, note?: string): BeatMutation & {readonly moved?: readonly string[]; readonly nudged?: boolean} {
    const idx = buildBeatIndex(state);
    const cause = idx.beatById.get(causeId);
    const effect = idx.beatById.get(effectId);
    if (!cause || !effect) return {ok: false, state, reason: bt("theBeatNoLongerExists")};
    const refusal = linkRefusal(idx, cause, effect);
    if (refusal) return {ok: false, state, reason: refusal};
    const crossWorld = !isBeatVisibleIn(idx, cause, effect.worldId);
    const effects = effectsIndex(state);
    if (!crossWorld && downstreamOf(effects, effectId).has(causeId)) return {ok: false, state, reason: bt("thatMakesALoopTheCause")};
    const trimmed = note?.trim();
    const nudge = crossWorld ? null : freeNudge(idx, causeId, effectId);
    const withCause: BeatState = {
        ...state,
        beats: state.beats.map((b) =>
            b.id === effectId
                ? {...b, causes: [...b.causes, {beatId: causeId, ...(trimmed ? {note: trimmed} : {}), ...(crossWorld ? {crossWorld: true} : {})}], ...(nudge ? {canvasPos: nudge} : {})}
                : b,
        ),
    };
    const placedAll = withCause.beats.filter((b) => b.at !== null).sort(compareBeatAt);
    const groups = simultaneousGroupsOf(placedAll);
    if (crossWorld || !violatesCauseOrder(cause, effect, groups)) {
        return {ok: true, state: withCause, message: nudge ? bt("causeConnectedTheEffectMovedTo") : bt("causeConnected"), moved: [], touched: [effectId], ...(nudge ? {nudged: true} : {})};
    }
    const plan = beatsToMove(idx, effectsIndex(withCause), groups, cause, effectId);
    if (plan.blocker) return {ok: false, state, reason: bt("thatMakesALoopIsSimultaneous", {text: plan.blocker.text})};
    const movingIds = plan.ids;
    const moving = [...movingIds].map((id) => idx.beatById.get(id)!).sort(compareBeatAt);
    let base = withCause;
    let keys = keysBetween(cause.at!, nextKeyAfter(sortedKeys(base, movingIds), cause.at!), moving.length);
    if (!keys) {
        base = renumberKeys(base);
        const fresh = buildBeatIndex(base);
        keys = keysBetween(fresh.beatById.get(causeId)!.at!, nextKeyAfter(sortedKeys(base, movingIds), fresh.beatById.get(causeId)!.at!), moving.length);
        if (!keys) return {ok: false, state, reason: bt("thereIsNoRoomLeftBetween")};
    }
    const keyOf = new Map(moving.map((b, i) => [b.id, keys![i]!]));
    const split = detachSplitScenes({...base, beats: base.beats.map((b) => (keyOf.has(b.id) ? {...b, at: keyOf.get(b.id)!} : b))}, keyOf.keys());
    const left = split.left.length > 0 ? bt("beatsLeftTheirScene", {count: split.left.length}) : "";
    return {
        ok: true,
        state: split.state,
        message: (moving.length > 1 ? bt("causeConnectedTheEffectAnd", {count: moving.length - 1}) : bt("causeConnectedTheEffectMovedAfter")) + left,
        moved: moving.map((b) => b.id),
        // 后果多了一条前因，连同挪了先后的下游（moving 里有后果自己）；场散了时剩下的那一拍也算
        touched: [...moving.map((b) => b.id), ...split.dissolved],
    };
}

/**
 * 一场戏是连续的一段时间：挪了先后的几拍（`moved`）把一场拆开了（场里有的挪走了、有的没挪）时，挪走的离开那一场（留下的那一段仍
 * 连着），场里只剩一拍就散掉（同 {@link takeOutOfScene}）。整场一起挪的不动。不这样做的话，那一场的第一拍到最后一拍之间夹进了
 * 一大段，因果网图里会把这一段全并进它那一列。
 */
function detachSplitScenes(state: BeatState, moved: Iterable<string>): {readonly state: BeatState; readonly left: readonly string[]; readonly dissolved: readonly string[]} {
    const movedSet = new Set(moved);
    const bySceneAll = new Map<string, Beat[]>();
    for (const b of state.beats) if (b.sceneId) (bySceneAll.get(b.sceneId) ?? bySceneAll.set(b.sceneId, []).get(b.sceneId)!).push(b);
    const leave = new Set<string>();
    const dissolve = new Set<string>();
    const dissolvedBeats: string[] = [];
    for (const [sceneId, list] of bySceneAll) {
        const gone = list.filter((b) => movedSet.has(b.id));
        if (gone.length === 0 || gone.length === list.length) continue;
        for (const b of gone) leave.add(b.id);
        const rest = list.filter((b) => !movedSet.has(b.id));
        if (rest.length <= 1) {
            dissolve.add(sceneId);
            for (const b of rest) dissolvedBeats.push(b.id);
        }
    }
    if (leave.size === 0) return {state, left: [], dissolved: []};
    return {
        state: {
            ...state,
            scenes: state.scenes.filter((sc) => !dissolve.has(sc.id)),
            beats: state.beats.map((b) => (leave.has(b.id) || (b.sceneId && dissolve.has(b.sceneId)) ? withoutScene(b) : b)),
        },
        left: [...leave],
        dissolved: dissolvedBeats,
    };
}

/**
 * 一拍的先后能去的范围（键，开区间）：不早于它最晚的前因、不晚于它最早的后果。同一组同时的、没先后的、跨世界线的不算。
 * `afterId`、`beforeId` 是卡住两头的那两拍。
 */
export interface BeatAtRange {
    readonly after: number | null;
    readonly afterId: string | null;
    readonly before: number | null;
    readonly beforeId: string | null;
}

export function beatAtRange(state: BeatState, beatId: string): BeatAtRange {
    const idx = buildBeatIndex(state);
    const beat = idx.beatById.get(beatId);
    const none: BeatAtRange = {after: null, afterId: null, before: null, beforeId: null};
    if (!beat) return none;
    const groups = simultaneousGroupsOf(state.beats.filter((b) => b.at !== null).sort(compareBeatAt));
    const sameGroup = (id: string) => groups.get(id) !== undefined && groups.get(id) === groups.get(beatId);
    let after: Beat | null = null;
    for (const c of beat.causes) {
        const b = idx.beatById.get(c.beatId);
        if (!b || c.crossWorld || b.at === null || sameGroup(b.id)) continue;
        if (!after || compareBeatAt(b, after) > 0) after = b;
    }
    let before: Beat | null = null;
    for (const id of effectsIndex(state).get(beatId) ?? []) {
        const b = idx.beatById.get(id);
        if (!b || b.at === null || sameGroup(b.id)) continue;
        if (!before || compareBeatAt(b, before) < 0) before = b;
    }
    return {after: after?.at ?? null, afterId: after?.id ?? null, before: before?.at ?? null, beforeId: before?.id ?? null};
}

/**
 * 挪一拍的先后到 `desiredKey`：超出 {@link beatAtRange} 时夹到边上（紧挨着最晚的前因之后，或最早的后果之前）。
 * `clamped` 是有没有夹。键与别的拍相同时取它与下一个键的中数，免得两拍键相同。
 */
export function moveBeatAt(state: BeatState, beatId: string, desiredKey: number): BeatMutation & {readonly key?: number; readonly clamped?: boolean} {
    const idx = buildBeatIndex(state);
    if (!idx.beatById.has(beatId)) return {ok: false, state, reason: bt("theBeatNoLongerExists")};
    const range = beatAtRange(state, beatId);
    const keys = sortedKeys(state, new Set([beatId]));
    let key = desiredKey;
    let clamped = false;
    if (range.after !== null && key <= range.after) {
        key = keysBetween(range.after, nextKeyAfter(keys, range.after), 1)?.[0] ?? Number.NaN;
        clamped = true;
    } else if (range.before !== null && key >= range.before) {
        const prev = prevKeyBefore(keys, range.before);
        key = prev === null ? range.before - KEY_STEP : (keysBetween(prev, range.before, 1)?.[0] ?? Number.NaN);
        clamped = true;
    } else if (keys.includes(key)) key = keysBetween(key, nextKeyAfter(keys, key), 1)?.[0] ?? Number.NaN;
    if (!Number.isFinite(key)) return {ok: false, state, reason: bt("thereIsNoRoomLeftBetween")};
    return {ok: true, state: {...state, beats: state.beats.map((b) => (b.id === beatId ? {...b, at: key} : b))}, message: clamped ? bt("thatWasOutsideItsCausesAnd") : bt("moved"), key, clamped, touched: [beatId]};
}

// ---------------------------------------------------------------------------
// 编辑（第八段）：建一拍、改一句话、删一拍、接与解前因、为什么、开端、加进一场与拿出一场
// ---------------------------------------------------------------------------
//
// 都是纯函数，返回 `BeatMutation`：成功时带新状态、一句结果与动了哪些拍（`touched`，宿主拿它定过渡、锚定视野与撤销时回到哪里）；
// 被拒时状态不变、带一句原因，界面原样显示。先后键只在这里分配：宿主不碰键，也不把一次排版里的列号写进模型（列号换一版就变，
// `r24-perf.txt` 第 6 节末尾）。

/**
 * 在 `anchorId` 紧挨着的后面（`after`）或前面（`before`）取一个新键；`exclude` 里的拍不算（挪的那一拍自己）。浮点数分不开时把
 * 全书的键重排成等间隔（{@link renumberKeys}）再取，所以可能连状态一起换掉。`anchorId` 没有先后时为 null。
 */
export function insertKeyNextTo(state: BeatState, anchorId: string, side: "after" | "before", exclude: ReadonlySet<string> = new Set()): {readonly state: BeatState; readonly key: number} | null {
    const pick = (s: BeatState): number | null => {
        const anchor = s.beats.find((b) => b.id === anchorId);
        if (!anchor || anchor.at === null) return null;
        const keys = sortedKeys(s, exclude);
        if (side === "after") return keysBetween(anchor.at, nextKeyAfter(keys, anchor.at), 1)?.[0] ?? null;
        const prev = prevKeyBefore(keys, anchor.at);
        return prev === null ? anchor.at - KEY_STEP : (keysBetween(prev, anchor.at, 1)?.[0] ?? null);
    };
    const key = pick(state);
    if (key !== null) return {state, key};
    const anchorAt = state.beats.find((b) => b.id === anchorId)?.at;
    if (anchorAt === undefined || anchorAt === null) return null;
    const renumbered = renumberKeys(state);
    const again = pick(renumbered);
    return again === null ? null : {state: renumbered, key: again};
}

/** 下一个没用过的拍 id（`n` 加序号）。 */
export function nextBeatId(state: BeatState): string {
    const used = new Set(state.beats.map((b) => b.id));
    let n = state.beats.length + 1;
    while (used.has(`n${n}`)) n += 1;
    return `n${n}`;
}

/**
 * 新拍放在哪：
 * - `after` / `before`：先后紧挨在 `beatId` 之后（之前）；`joinScene` 时进它那一场（排在它下一行或上一行），它不在场里或在别的
 *   世界线上（祖先线上的拍）时不进场。不进场时不落进哪一场的跨度里：它在一场里、或落在几场交叠的跨度里时，紧挨在整串的最后一拍
 *   之后（第一拍之前），见“一场戏在先后上连着”。
 * - `free`：没有先后，放在画布上的这里（{@link BeatCanvasPos}）；`canvasPos` 为 null 是空书的第一拍，没有参照，排版时放在开头。
 */
export type BeatPlacement =
    | {readonly kind: "after" | "before"; readonly beatId: string; readonly joinScene: boolean}
    | {readonly kind: "free"; readonly canvasPos: BeatCanvasPos | null};

export interface NewBeat {
    /** 一句话；可以先空着（建出来就进入打字状态，宿主提交时用 {@link updateBeatText} 写上，空着提交就撤回）。 */
    readonly text: string;
    /** 作者正在看的世界线。新拍归哪条线见 {@link createBeat}。 */
    readonly worldId: string;
    readonly placement: BeatPlacement;
    /** 新拍的前因（`Tab` 建后果时是选中的那一拍）。 */
    readonly causes?: readonly string[];
    /** 以新拍为前因的拍（`Shift+Tab` 建前因时是选中的那一拍）。 */
    readonly effectOf?: readonly string[];
    readonly participants?: readonly string[];
    readonly tags?: readonly string[];
    /** 指定 id（样本用）；缺省取 {@link nextBeatId}。 */
    readonly id?: string;
}

/**
 * 建一拍：缺省“定了”，样子是“未写”（没有讲述）；设想由作者在编辑窗口里改（`brief-r24b.md` 主会话定的第 4 条）。前因、后果都守
 * “因只能早于果”：有先后时前因要排在它前面、后果排在它后面，排反了拒绝（建后果、建前因、建同一个前因的那一拍都不会排反，
 * 只有调用方给错了位置才会）。跨世界线的照 {@link connectCause}。
 *
 * 新拍归哪条世界线（{@link homeWorldOf}）：没先后的归作者正在看的那条；紧挨着一拍建的跟着那一拍走——在子线的图里给切口之前的
 * 共同过去（祖先线上、子线共用的拍）加一拍，加的也是共同过去，归那一拍的线、子线共用，这样它进得了那一拍的场，几条线都看得到；
 * 紧接在分叉那一拍之后的，是分出去的那条线自己的。
 */
export function createBeat(state: BeatState, input: NewBeat): BeatMutation & {readonly beatId?: string} {
    const idx = buildBeatIndex(state);
    if (!idx.worldById.has(input.worldId)) return {ok: false, state, reason: bt("thereIsNoSuchWorldLine")};
    const id = input.id ?? nextBeatId(state);
    if (idx.beatById.has(id)) return {ok: false, state, reason: bt("thisIdAlreadyExists")};
    let base = state;
    let at: number | null = null;
    let sceneId: string | undefined;
    let canvasPos: BeatCanvasPos | undefined;
    const p = input.placement;
    let home = {worldId: input.worldId, shared: false};
    if (p.kind === "free") {
        if (p.canvasPos && !idx.beatById.has(p.canvasPos.nearBeatId)) return {ok: false, state, reason: bt("theNearbyBeatNoLongerExists")};
        canvasPos = p.canvasPos ?? undefined;
    } else {
        const anchor = idx.beatById.get(p.beatId);
        if (!anchor) return {ok: false, state, reason: bt("theBeatNoLongerExists")};
        if (anchor.at === null) return {ok: false, state, reason: bt("thisBeatHasNoOrderYet")};
        home = homeWorldOf(idx, input.worldId, anchor, p.kind);
        const joins = p.joinScene && Boolean(anchor.sceneId) && anchor.worldId === home.worldId;
        // 不进场的拍不落进哪一场的跨度里（见“一场戏在先后上连着”）：紧挨着的那一拍在一场里、或落在几场交叠的跨度里时，挪到整串之后
        // （建前因时之前）。第八段只看它自己那一场，另起一场时还会落进交叠着的别的场里（r24i 走查第 2 处）
        const slotAnchor = joins ? anchor : slotOutsideScenes(idx, input.worldId, anchor, p.kind);
        const slot = insertKeyNextTo(state, slotAnchor.id, p.kind);
        if (!slot) return {ok: false, state, reason: bt("thereIsNoRoomLeftBetween")};
        base = slot.state;
        at = slot.key;
        if (joins) sceneId = anchor.sceneId;
    }
    const causes: BeatCause[] = [];
    for (const cid of input.causes ?? []) {
        const c = idx.beatById.get(cid);
        if (!c) return {ok: false, state, reason: bt("theCauseNoLongerExists")};
        const crossWorld = !isBeatVisibleIn(idx, c, home.worldId);
        if (!crossWorld && at !== null && c.at !== null && c.at >= at) return {ok: false, state, reason: bt("theCauseComesAfterTheNew", {text: c.text})};
        causes.push({beatId: cid, ...(crossWorld ? {crossWorld: true} : {})});
    }
    const effectOf = new Set(input.effectOf ?? []);
    for (const eid of effectOf) {
        const e = idx.beatById.get(eid);
        if (!e) return {ok: false, state, reason: bt("theEffectNoLongerExists")};
        if (at !== null && e.at !== null && e.at <= at) return {ok: false, state, reason: bt("theEffectComesBeforeTheNew", {text: e.text})};
    }
    const beat: Beat = {
        id,
        text: input.text.trim(),
        certainty: "settled",
        worldId: home.worldId,
        ...(home.shared ? {sharedInChildren: true} : {}),
        at,
        ...(sceneId ? {sceneId} : {}),
        when: [],
        causes,
        tags: [...(input.tags ?? [])],
        participants: [...(input.participants ?? [])],
        canonChanges: [],
        ...(canvasPos ? {canvasPos} : {}),
    };
    const beats = base.beats.map((b) => (effectOf.has(b.id) ? {...b, causes: [...b.causes, {beatId: id, ...(isBeatVisibleIn(idx, beat, b.worldId) ? {} : {crossWorld: true})}]} : b));
    return {ok: true, beatId: id, state: {...base, beats: [...beats, beat]}, message: bt("beatCreated"), touched: [id, ...effectOf]};
}

/**
 * 紧挨着 `anchor` 建的拍归哪条世界线（`viewWorldId` 是作者正在看的那条）：
 * - `anchor` 是这条线自己的：归这条线。
 * - `anchor` 是祖先线上、这条线也看得到的（共同过去）：归 `anchor` 那条线、子线共用（`shared`）；但紧接在分叉那一拍之后
 *   （`after`）的，是从那里分出去、通到正在看的这条线的那条子线自己的（它不是共同过去，是回溯以后的事）。
 */
export function homeWorldOf(idx: BeatIndex, viewWorldId: string, anchor: Beat, side: "after" | "before"): {readonly worldId: string; readonly shared: boolean} {
    if (anchor.worldId === viewWorldId) return {worldId: viewWorldId, shared: false};
    if (side === "after") {
        // 从正在看的这条线往上找到 anchor 那条线的直接子线：它要是从 anchor 分出去的，新拍归它
        let child = viewWorldId;
        for (let guard = 0; guard < 32; guard += 1) {
            const parent = idx.worldById.get(child)?.parentId ?? null;
            if (!parent || parent === anchor.worldId) break;
            child = parent;
        }
        const w = idx.worldById.get(child);
        if (w?.parentId === anchor.worldId && w.forkBeatId === anchor.id) return {worldId: child, shared: child !== viewWorldId};
    }
    // 正在看的这条线是 anchor 那条线的子孙（anchor 在这里看得到）：新拍要子线共用才看得到。`sharedInChildren` 不分先后，anchor 那条线
    // 别的子线（不在这条谱系上的）也会看到它，与样本里共同过去的拍同一个口径（模型缺口，见第八段报告）
    return {worldId: anchor.worldId, shared: true};
}

/** 改一句话（空着不行）。只改字，排版不变（宿主据此不重排）。 */
export function updateBeatText(state: BeatState, beatId: string, text: string): BeatMutation {
    const beat = state.beats.find((b) => b.id === beatId);
    if (!beat) return {ok: false, state, reason: bt("theBeatNoLongerExists")};
    const t = text.trim();
    if (!t) return {ok: false, state, reason: bt("aBeatNeedsASentence")};
    if (t === beat.text) return {ok: false, state, reason: bt("sameAsBefore")};
    return {ok: true, state: {...state, beats: state.beats.map((b) => (b.id === beatId ? {...b, text: t} : b))}, message: bt("sentenceChanged"), touched: [beatId]};
}

const withoutScene = (b: Beat): Beat => {
    const copy: {-readonly [K in keyof Beat]?: Beat[K]} = {...b};
    delete copy.sceneId;
    return copy as Beat;
};

/**
 * 删一拍：连带它的前因（记在它身上）与指向它的前因（别的拍以它为前因），它的讲述也一起删（可撤销，不另弹确认：设计语言“确认框只给
 * 意外又不可逆的后果”）。拒绝：它是某条子世界线回溯出去的地方（删了那条线就没有切口）。连带改的：
 * - 别的拍以它为参照的时间说法：“同时”改指向组里留下的、全序最早的那一拍（这一组不散）；别的（几天后、之前）有原话的留成原话，
 *   没有原话的去掉——参照没了，这条说法算不出来。
 * - 别的没先后的拍记着“在它附近”：两拍都按卡量（`rel: card`）时接到它的参照上、偏移相加；否则去掉，排版时按前因放。
 * - 它那一场只剩它一拍时这一场也去掉（还剩一拍的场照样留着：删的是拍，不是场；拿出一拍时才散，见 {@link takeOutOfScene}）。
 * - 待定决策里它所在的选项去掉它；伏笔回收的引用去掉它。
 */
export function deleteBeat(state: BeatState, beatId: string): BeatMutation {
    const idx = buildBeatIndex(state);
    const beat = idx.beatById.get(beatId);
    if (!beat) return {ok: false, state, reason: bt("theBeatNoLongerExists")};
    const fork = state.worlds.find((w) => w.forkBeatId === beatId);
    if (fork) return {ok: false, state, reason: bt("forksBackFromThisBeatDeleting", {name: fork.name})};
    const groups = simultaneousGroupsOf(state.beats.filter((b) => b.at !== null).sort(compareBeatAt));
    const rep = groups.get(beatId);
    const heir = rep === undefined ? null : ([...groups].filter(([id, r]) => r === rep && id !== beatId).map(([id]) => idx.beatById.get(id)!).sort(compareBeatAt)[0]?.id ?? null);
    const effects = state.beats.filter((b) => b.causes.some((c) => c.beatId === beatId)).map((b) => b.id);
    const pos = beat.canvasPos;
    const fixWhen = (b: Beat): readonly BeatTime[] =>
        b.when.flatMap((t): BeatTime[] => {
            if (t.kind !== "after" && t.kind !== "before") return [t];
            if (t.of !== beatId) return [t];
            if (isSimultaneityStatement(t) && heir && heir !== b.id) return [{...t, of: heir}];
            return t.quote ? [{kind: "quote", quote: t.quote}] : [];
        });
    const beats = state.beats
        .filter((b) => b.id !== beatId)
        .map((b): Beat => {
            let next = b;
            if (b.causes.some((c) => c.beatId === beatId)) next = {...next, causes: b.causes.filter((c) => c.beatId !== beatId)};
            if (b.when.some((t) => (t.kind === "after" || t.kind === "before") && t.of === beatId)) next = {...next, when: fixWhen(b)};
            if (b.paysOffBeatIds?.includes(beatId)) next = {...next, paysOffBeatIds: b.paysOffBeatIds.filter((x) => x !== beatId)};
            if (b.canvasPos?.nearBeatId === beatId) {
                const own = b.canvasPos;
                if (pos && (pos.rel ?? "edge") === "card" && (own.rel ?? "edge") === "card") next = {...next, canvasPos: {nearBeatId: pos.nearBeatId, dCol: pos.dCol + own.dCol, dy: pos.dy + own.dy, rel: "card"}};
                else {
                    const copy: {-readonly [K in keyof Beat]?: Beat[K]} = {...next};
                    delete copy.canvasPos;
                    next = copy as Beat;
                }
            }
            return next;
        });
    const sceneGone = beat.sceneId && !beats.some((b) => b.sceneId === beat.sceneId);
    const links = beat.causes.length + effects.length;
    return {
        ok: true,
        state: {
            ...state,
            beats,
            scenes: sceneGone ? state.scenes.filter((s) => s.id !== beat.sceneId) : state.scenes,
            tellings: state.tellings.filter((t) => t.beatId !== beatId),
            decisions: state.decisions.map((d) => (d.options.some((o) => o.beatIds.includes(beatId)) ? {...d, options: d.options.map((o) => ({...o, beatIds: o.beatIds.filter((x) => x !== beatId)}))} : d)),
        },
        message: links > 0 ? bt("beatDeletedWithCausalLinks", {count: links}) : bt("beatDeleted"),
        // 删掉的那一拍排在最前：撤销时视野回到它；之后是少了一条前因的后果
        touched: [beatId, ...effects],
    };
}

/** 解除一条前因。 */
export function removeCause(state: BeatState, causeId: string, effectId: string): BeatMutation {
    const effect = state.beats.find((b) => b.id === effectId);
    if (!effect) return {ok: false, state, reason: bt("theBeatNoLongerExists")};
    if (!effect.causes.some((c) => c.beatId === causeId)) return {ok: false, state, reason: bt("thereIsNoSuchCause")};
    return {ok: true, state: {...state, beats: state.beats.map((b) => (b.id === effectId ? {...b, causes: b.causes.filter((c) => c.beatId !== causeId)} : b))}, message: bt("causeDisconnected"), touched: [effectId, causeId]};
}

/** 写或改一条前因的“为什么”；空着是去掉。 */
export function setCauseNote(state: BeatState, causeId: string, effectId: string, note: string): BeatMutation {
    const effect = state.beats.find((b) => b.id === effectId);
    const cause = effect?.causes.find((c) => c.beatId === causeId);
    if (!effect || !cause) return {ok: false, state, reason: bt("thereIsNoSuchCause")};
    const t = note.trim();
    if ((cause.note ?? "") === t) return {ok: false, state, reason: bt("sameAsBefore")};
    const causes = effect.causes.map((c): BeatCause => {
        if (c.beatId !== causeId) return c;
        if (t) return {...c, note: t};
        const copy: {-readonly [K in keyof BeatCause]?: BeatCause[K]} = {...c};
        delete copy.note;
        return copy as BeatCause;
    });
    return {ok: true, state: {...state, beats: state.beats.map((b) => (b.id === effectId ? {...b, causes} : b))}, message: t ? bt("reasonWritten") : bt("reasonRemoved"), touched: [effectId]};
}

/** 标开端、去掉开端（检查不报开端“无根”）。已经是那样时拒绝，免得撤销栈里多一步什么都没改的。 */
export function setOpening(state: BeatState, beatId: string, opening: boolean): BeatMutation {
    const beat = state.beats.find((b) => b.id === beatId);
    if (!beat) return {ok: false, state, reason: bt("theBeatNoLongerExists")};
    if (Boolean(beat.opening) === opening) return {ok: false, state, reason: opening ? bt("itIsAlreadyAnOpening") : bt("itWasntAnOpening")};
    const beats = state.beats.map((b): Beat => {
        if (b.id !== beatId) return b;
        if (opening) return {...b, opening: true};
        const copy: {-readonly [K in keyof Beat]?: Beat[K]} = {...b};
        delete copy.opening;
        return copy as Beat;
    });
    return {ok: true, state: {...state, beats}, message: opening ? bt("markedAsOpening") : bt("openingMarkRemoved"), touched: [beatId]};
}

/**
 * 把一拍的后果（连同下游）里排在它前面的挪到它后面、紧挨着它，保持它们之间原来的先后（与 {@link connectCause} 挪后果同一个做法）。
 * 一拍的先后往后挪了以后用。
 */
function pushDownstreamAfter(state: BeatState, beatId: string): {readonly state: BeatState; readonly moved: readonly string[]} | null {
    const idx = buildBeatIndex(state);
    const head = idx.beatById.get(beatId);
    if (!head || head.at === null) return {state, moved: []};
    const groups = simultaneousGroupsOf(state.beats.filter((b) => b.at !== null).sort(compareBeatAt));
    const sameGroup = (id: string) => groups.get(id) !== undefined && groups.get(id) === groups.get(beatId);
    const moving = [...downstreamOf(effectsIndex(state), beatId)]
        .map((id) => idx.beatById.get(id)!)
        .filter((b) => b.at !== null && !sameGroup(b.id) && compareBeatAt(b, head) < 0)
        .sort(compareBeatAt);
    if (moving.length === 0) return {state, moved: []};
    const ids = new Set(moving.map((b) => b.id));
    let base = state;
    let keys = keysBetween(head.at, nextKeyAfter(sortedKeys(base, ids), head.at), moving.length);
    if (!keys) {
        base = renumberKeys(base);
        const at = base.beats.find((b) => b.id === beatId)!.at!;
        keys = keysBetween(at, nextKeyAfter(sortedKeys(base, ids), at), moving.length);
        if (!keys) return null;
    }
    const keyOf = new Map(moving.map((b, i) => [b.id, keys![i]!]));
    const split = detachSplitScenes({...base, beats: base.beats.map((b) => (keyOf.has(b.id) ? {...b, at: keyOf.get(b.id)!} : b))}, keyOf.keys());
    return {state: split.state, moved: [...moving.map((b) => b.id), ...split.dissolved]};
}

/**
 * 加进一场：`beatId` 进 `afterBeatId` 那一场，先后紧挨在它之后（排在它下一行）。拒绝：那一拍不在场里、两拍不在同一条世界线上、
 * 这一拍的前因排在那一拍之后（进去就因晚于果了）。这一拍的后果排在新位置前面的，连同下游挪到它后面（同 {@link connectCause}）。
 * 这一拍原来在别的场里时离开那一场，那一场只剩一拍就散掉（同 {@link takeOutOfScene}）。“同时”的说法跟着先后走：挪进场里就不再
 * 和原来那一组同时，它自己的“同时”说法去掉。
 */
export function addToScene(state: BeatState, beatId: string, afterBeatId: string): BeatMutation {
    const idx = buildBeatIndex(state);
    const beat = idx.beatById.get(beatId);
    const after = idx.beatById.get(afterBeatId);
    if (!beat || !after) return {ok: false, state, reason: bt("theBeatNoLongerExists")};
    const refusal = sceneJoinRefusal(idx, beat, after);
    if (refusal) return {ok: false, state, reason: refusal};
    const sceneId = after.sceneId!;
    const slot = insertKeyNextTo(state, afterBeatId, "after", new Set([beatId]));
    if (!slot) return {ok: false, state, reason: bt("thereIsNoRoomLeftBetween")};
    const oldScene = beat.sceneId && beat.sceneId !== sceneId ? beat.sceneId : null;
    const oldRest = oldScene ? state.beats.filter((b) => b.sceneId === oldScene && b.id !== beatId) : [];
    const dissolve = oldScene !== null && oldRest.length <= 1;
    let next: BeatState = {
        ...slot.state,
        scenes: dissolve ? slot.state.scenes.filter((s) => s.id !== oldScene) : slot.state.scenes,
        beats: slot.state.beats.map((b): Beat => {
            if (b.id === beatId) {
                const copy: {-readonly [K in keyof Beat]?: Beat[K]} = {...b, at: slot.key, sceneId, when: b.when.filter((t) => !isSimultaneityStatement(t))};
                delete copy.canvasPos;
                return copy as Beat;
            }
            if (dissolve && b.sceneId === oldScene) return withoutScene(b);
            return b;
        }),
    };
    const pushed = pushDownstreamAfter(next, beatId);
    if (!pushed) return {ok: false, state, reason: bt("thereIsNoRoomLeftBetween")};
    next = pushed.state;
    const title = idx.sceneById.get(sceneId)?.title ?? "";
    return {
        ok: true,
        state: next,
        message: pushed.moved.length > 0 ? bt("addedToTheEffectAndDownstream", {title, count: pushed.moved.length}) : bt("addedTo", {title}),
        touched: [beatId, ...pushed.moved, ...(dissolve ? oldRest.map((b) => b.id) : [])],
    };
}

/** 加进一场为什么不行（null 是可以）；挑一行时逐个看候选用，与 {@link addToScene} 同一个判断。 */
export function sceneJoinRefusal(idx: BeatIndex, beat: Beat, after: Beat): string | null {
    if (after.id === beat.id) return bt("thatIsThisBeat");
    if (!after.sceneId || after.at === null) return bt("notInAnyScene");
    if (after.worldId !== beat.worldId) return bt("onAnotherWorldLine");
    const rows = idx.beatsByScene.get(after.sceneId) ?? [];
    if (beat.sceneId === after.sceneId && rows[rows.findIndex((b) => b.id === after.id) + 1]?.id === beat.id) return bt("alreadyRightBelowIt");
    for (const c of beat.causes) {
        const src = idx.beatById.get(c.beatId);
        if (!src || c.crossWorld || src.at === null || src.id === after.id) continue;
        if (compareBeatAt(src, after) > 0) return bt("theCauseComesAfterIt", {text: src.text});
    }
    return null;
}

// ---------------------------------------------------------------------------
// 一场戏在先后上连着（第九段）
// ---------------------------------------------------------------------------
//
// 一场戏是一段连续的时间、一个地点里连着发生的几拍。规则：**一场戏的跨度里（先后落在它第一拍与最后一拍之间）只放这一场自己的拍、
// 与它某一拍“同时”的拍、别的场的拍（交叉剪辑）**；别的拍不进这段跨度。第八段以前没有这条，拿出中间一行以后它的先后仍在这一场里，
// 画在块下面同一列、线从块右边绕回来；另起一场（`Ctrl+回车`）时新拍落进同一列别的场的跨度里，线从右边绕进去（r24i 走查第 2、3 处）。
// 写入按这条规则挑位置：
// - 不进场的新拍、插在两列之间的拍：落进某场的跨度时挪到那一场之后（建前因、插在前面时之前），几场交叠时挪出整串（`slotOutsideScenes`）；
// - 拿出一行（`takeOutOfScene`）：第一行、最后一行不挪；中间一行在场里没有下游时放到这一场之后，没有上游时放到之前（离原位近的那头
//   优先）；前后都连着这一场的拍（先后只能在两者之间）时，这一场在它那里断开成两场，它排在两段之间；
// - 拖动（`placeBeat`）：落点只有“插在两列之间”“和某一拍同时”“进某一场”三种，没有落在别的场跨度里又不同时、不进场的位置。

/** 一场戏在先后上的跨度：有先后的拍里第一拍与最后一拍（至少两拍）。 */
interface SceneSpan {
    readonly sceneId: string;
    readonly first: Beat;
    readonly last: Beat;
}

function sceneSpansOf(idx: BeatIndex, worldId: string, skip?: string): SceneSpan[] {
    const out: SceneSpan[] = [];
    for (const [sceneId, list] of idx.beatsByScene) {
        if (sceneId === skip) continue;
        const rows = list.filter((b) => b.at !== null);
        if (rows.length < 2 || !isBeatVisibleIn(idx, rows[0]!, worldId)) continue;
        out.push({sceneId, first: rows[0]!, last: rows.at(-1)!});
    }
    return out;
}

/**
 * 不进场的拍要紧挨着 `anchor` 放（`after` 在它后面、`before` 在它前面）时实际挨着哪一拍：`anchor` 落在某场的跨度里（含它就是那场的
 * 一拍）就换成那一场的最后一拍（`before` 时第一拍），几场交叠时一直挪到整串之外。`skip` 是不算的那一场（整场挪动时它自己）。
 */
function slotOutsideScenes(idx: BeatIndex, worldId: string, anchor: Beat, side: "after" | "before", skip?: string): Beat {
    const spans = sceneSpansOf(idx, worldId, skip);
    let cur = anchor;
    for (let guard = 0; guard < 64; guard += 1) {
        const hit = spans.find((s) => (side === "after" ? compareBeatAt(s.first, cur) <= 0 && compareBeatAt(cur, s.last) < 0 : compareBeatAt(s.first, cur) < 0 && compareBeatAt(cur, s.last) <= 0));
        if (!hit) return cur;
        cur = side === "after" ? hit.last : hit.first;
    }
    return cur;
}

/** 从 `fromId` 沿前因往上走到的所有拍（不含它自己；跨世界线的前因不走）。 */
function upstreamOf(idx: BeatIndex, fromId: string): Set<string> {
    const seen = new Set<string>();
    const stack = [fromId];
    while (stack.length > 0) {
        const id = stack.pop()!;
        for (const c of idx.beatById.get(id)?.causes ?? []) {
            if (c.crossWorld || seen.has(c.beatId)) continue;
            seen.add(c.beatId);
            stack.push(c.beatId);
        }
    }
    return seen;
}

/** 拿出一行以后它去哪（{@link takeOutPlan}）：菜单与“这一拍”页签据此写后果。 */
export type TakeOutPlan =
    /** 第一行、最后一行（或没先后的）：先后不变，本来就在剩下那几行的跨度外。 */
    | {readonly kind: "edge"}
    /** 中间一行：挪到这一场之后（在场里没有下游）或之前（在场里没有上游）。 */
    | {readonly kind: "after" | "before"}
    /** 中间一行、前后都连着这一场的拍：这一场在它那里断开成两场（前一段原名，后一段「原名（续）」）；head、tail 是两段的行数，不到两行的那段散掉。 */
    | {readonly kind: "split"; readonly head: number; readonly tail: number}
    /** 场里只剩一拍：散掉。 */
    | {readonly kind: "dissolve"};

export function takeOutPlan(state: BeatState, beatId: string): TakeOutPlan | null {
    const idx = buildBeatIndex(state);
    const beat = idx.beatById.get(beatId);
    if (!beat?.sceneId) return null;
    const all = idx.beatsByScene.get(beat.sceneId) ?? [];
    if (all.length <= 2) return {kind: "dissolve"};
    const rows = all.filter((b) => b.at !== null);
    const i = rows.findIndex((b) => b.id === beatId);
    if (beat.at === null || i <= 0 || i === rows.length - 1) return {kind: "edge"};
    const rest = rows.filter((b) => b.id !== beatId);
    const down = downstreamOf(effectsIndex(state), beatId);
    const groups = simultaneousGroupsOf(state.beats.filter((b) => b.at !== null).sort(compareBeatAt));
    const sameGroup = (id: string) => groups.get(id) !== undefined && groups.get(id) === groups.get(beatId);
    const canAfter = !rest.some((b) => down.has(b.id));
    // 放到之前：它的前因都要排在这一场第一拍之前（前因在场里、或夹在中间别的场里时放不过去）
    const canBefore = beat.causes.every((c) => {
        const src = idx.beatById.get(c.beatId);
        return !src || c.crossWorld || src.at === null || sameGroup(src.id) || compareBeatAt(src, rows[0]!) < 0;
    });
    if (canAfter && canBefore) return {kind: i >= rows.length / 2 ? "after" : "before"};
    if (canAfter) return {kind: "after"};
    if (canBefore) return {kind: "before"};
    return {kind: "split", head: i, tail: rows.length - 1 - i};
}

/**
 * 从一场里拿出一拍（第九段按“一场戏在先后上连着”改）：去向见 {@link takeOutPlan}。挪到之后、之前时紧挨着这一场的最后一拍（第一拍），
 * 交叠着别的场时挪出整串；断开时后一段是新的一场，只剩一拍的那一段散掉。“同时”的说法跟着先后走：挪了先后的拍不再和原来那一组同时。
 */
export function takeOutOfScene(state: BeatState, beatId: string): BeatMutation & {readonly plan?: TakeOutPlan["kind"]} {
    const idx = buildBeatIndex(state);
    const beat = idx.beatById.get(beatId);
    if (!beat) return {ok: false, state, reason: bt("theBeatNoLongerExists")};
    if (!beat.sceneId) return {ok: false, state, reason: bt("thisBeatIsNotInAny")};
    const plan = takeOutPlan(state, beatId)!;
    const sceneId = beat.sceneId;
    const title = idx.sceneById.get(sceneId)?.title ?? "";
    const all = idx.beatsByScene.get(sceneId) ?? [];
    const rest = all.filter((b) => b.id !== beatId);
    const noSuggestPairs = appendNoSuggestPairs(state, rest.map((other): [string, string] => [beatId, other.id]));
    if (plan.kind === "dissolve" || plan.kind === "edge") {
        const dissolve = plan.kind === "dissolve";
        return {
            ok: true,
            plan: plan.kind,
            state: {
                ...state,
                scenes: dissolve ? state.scenes.filter((s) => s.id !== sceneId) : state.scenes,
                beats: state.beats.map((b) => (b.id === beatId || (dissolve && b.sceneId === sceneId) ? withoutScene(b) : b)),
                ...(noSuggestPairs ? {noSuggestPairs} : {}),
            },
            message: dissolve ? bt("takenOutHadOneBeatLeft", {title}) : bt("takenOutOf", {title}),
            touched: [beatId, ...(dissolve ? rest.map((b) => b.id) : [])],
        };
    }
    if (plan.kind === "split") {
        const rows = all.filter((b) => b.at !== null);
        const i = rows.findIndex((b) => b.id === beatId);
        const head = rows.slice(0, i);
        const tail = rows.slice(i + 1);
        let n = state.scenes.length + 1;
        while (idx.sceneById.has(`sc${n}`)) n += 1;
        const tailId = `sc${n}`;
        const place = idx.sceneById.get(sceneId)?.place;
        const headIds = new Set(head.map((b) => b.id));
        const tailIds = new Set(tail.map((b) => b.id));
        const keepHead = head.length >= 2;
        const keepTail = tail.length >= 2;
        const scenes = [...state.scenes.filter((s) => s.id !== sceneId || keepHead), ...(keepTail ? [{id: tailId, title: bt("cont", {title}), ...(place ? {place} : {})}] : [])];
        const beats = state.beats.map((b): Beat => {
            if (b.id === beatId) return withoutScene(b);
            if (headIds.has(b.id) && !keepHead) return withoutScene(b);
            if (tailIds.has(b.id)) return keepTail ? {...b, sceneId: tailId} : withoutScene(b);
            return b;
        });
        const message = keepHead && keepTail ? bt("takenOutSplitIntoTwoScenes", {title}) : keepHead || keepTail ? bt("takenOutSplitThereAndThe", {title}) : bt("takenOutSplitIntoSingleBeats", {title});
        return {
            ok: true,
            plan: "split",
            state: {...state, scenes, beats, ...(noSuggestPairs ? {noSuggestPairs} : {})},
            message,
            touched: [beatId, ...(keepHead ? [] : head.map((b) => b.id)), ...tail.map((b) => b.id)],
        };
    }
    // 挪到这一场之后（之前）：先离开这一场与它的“同时”组，再紧挨着剩下那几行的最后一拍（第一拍）放，交叠着别的场时挪出整串
    const detached = detachBeat(state, beatId, false).state;
    const idx2 = buildBeatIndex(detached);
    const rows2 = (idx2.beatsByScene.get(sceneId) ?? []).filter((b) => b.at !== null);
    const edge = plan.kind === "after" ? rows2.at(-1)! : rows2[0]!;
    const slot = slotOutsideScenes(idx2, beat.worldId, edge, plan.kind);
    const key = insertKeyNextTo(detached, slot.id, plan.kind, new Set([beatId]));
    if (!key) return {ok: false, state, reason: bt("thereIsNoRoomLeftBetween")};
    const nextNoSuggest = appendNoSuggestPairs(key.state, rest.map((other): [string, string] => [beatId, other.id]));
    return {
        ok: true,
        plan: plan.kind,
        state: {...key.state, beats: key.state.beats.map((b) => (b.id === beatId ? {...b, at: key.key} : b)), ...(nextNoSuggest ? {noSuggestPairs: nextNoSuggest} : {})},
        message: plan.kind === "after" ? bt("takenOutOfAndMovedAfter", {title}) : bt("takenOutOfAndMovedBefore", {title}),
        touched: [beatId],
    };
}

/**
 * 一拍要换先后（拖动、“先后”一栏、按时间挪）之前先放开原来的位置：离开它的“同时”组（别的拍以它为参照的“同时”改指向组里留下的、
 * 全序最早的那一拍，只剩那一拍自己时去掉），离开它那一场（`keepScene` 时不离开；场里只剩一拍就散掉），从手摆的次序里拿掉。
 */
function detachBeat(state: BeatState, beatId: string, keepScene: boolean): {readonly state: BeatState; readonly dissolved: readonly string[]; readonly leftScene: string | null} {
    const idx = buildBeatIndex(state);
    const beat = idx.beatById.get(beatId);
    if (!beat) return {state, dissolved: [], leftScene: null};
    const groups = simultaneousGroupsOf(state.beats.filter((b) => b.at !== null).sort(compareBeatAt));
    const rep = groups.get(beatId);
    const heir = rep === undefined ? null : ([...groups].filter(([id, r]) => r === rep && id !== beatId).map(([id]) => idx.beatById.get(id)!).sort(compareBeatAt)[0]?.id ?? null);
    const sceneId = !keepScene && beat.sceneId ? beat.sceneId : null;
    const sceneRest = sceneId ? (idx.beatsByScene.get(sceneId) ?? []).filter((b) => b.id !== beatId) : [];
    const dissolve = sceneId !== null && sceneRest.length <= 1;
    const beats = state.beats.map((b): Beat => {
        if (b.id === beatId) {
            const own = b.when.filter((t) => !isSimultaneityStatement(t));
            const next = own.length === b.when.length ? b : {...b, when: own};
            return sceneId ? withoutScene(next) : next;
        }
        let next = b;
        if (b.when.some((t) => isSimultaneityStatement(t) && t.of === beatId)) {
            next = {...next, when: b.when.flatMap((t): BeatTime[] => (isSimultaneityStatement(t) && t.of === beatId ? (heir && heir !== b.id ? [{...t, of: heir}] : []) : [t]))};
        }
        if (dissolve && b.sceneId === sceneId) next = withoutScene(next);
        return next;
    });
    const crossOrder = state.crossOrder?.map((l) => l.filter((id) => id !== beatId)).filter((l) => l.length >= 2);
    const noSuggestPairs = sceneId ? appendNoSuggestPairs(state, sceneRest.map((other): [string, string] => [beatId, other.id])) : state.noSuggestPairs;
    return {
        state: {
            ...state,
            beats,
            scenes: dissolve ? state.scenes.filter((s) => s.id !== sceneId) : state.scenes,
            ...(state.crossOrder ? {crossOrder: crossOrder ?? []} : {}),
            ...(noSuggestPairs ? {noSuggestPairs} : {}),
        },
        dissolved: dissolve ? sceneRest.map((b) => b.id) : [],
        leftScene: sceneId,
    };
}

// ---------------------------------------------------------------------------
// 改先后（第九段）：拖动、“先后”一栏、按时间挪
// ---------------------------------------------------------------------------

/**
 * 一拍换到哪（拖动的落点与“先后”一栏都折成这几种，不出现列号：列号只在一次排版里有效）：
 * - `after` / `before`：紧挨在那一拍之后（之前），不进场；落进某场的跨度时挪到那一场之后（之前）。拖到两列之间时宿主给前一列里最晚的
 *   那一拍（`after`）。
 * - `same`：和那一拍同时（写一条“同时”的说法，进它那一组、那一列）。
 * - `row`：进那一拍那一场，排在它之后（之前）：拖进一个块、在场里换次序。
 * - `first`：这条世界线上还没有排了先后的拍时，排成第一拍（规划阶段的第一次定先后）。
 * - `none`：没先后（变回虚线框），`canvasPos` 是放在哪（不给时放在最晚的前因右边一列，没有前因时放在原来前一拍的下面）。
 */
export type BeatSlot =
    | {readonly kind: "after" | "before"; readonly beatId: string}
    | {readonly kind: "same"; readonly beatId: string}
    | {readonly kind: "row"; readonly beatId: string; readonly side: "after" | "before"}
    | {readonly kind: "first"}
    | {readonly kind: "none"; readonly canvasPos?: BeatCanvasPos | null};

/** 换先后被挡住时是谁挡的（拖动时宿主在那一拍上描警示色）。 */
export type PlaceMutation = BeatMutation & {readonly blockedBy?: string};

/**
 * 换一拍的先后。因只能早于果是硬规则，前因与后果都挡着：新位置要晚于它每一条前因、早于它每一条后果（跨世界线的、没先后的不算），
 * 越过了就拒绝，`blockedBy` 是挡着的那一拍（拖动时停在能落的最远处，那里看得出是谁挡的）。后果不跟着挪：一次拖动只动作者拿起的
 * 那一拍（或那一场），后果跟着挪会连带把别的场拆开，看不出会挪到哪。“同时”的对象不能是它的上游或下游。
 * 换了先后就离开原来的“同时”组与那一场（在场里换次序除外），见 {@link detachBeat}；手摆的次序里拿掉它（换了列）。
 */
export function placeBeat(state: BeatState, beatId: string, slot: BeatSlot, worldId: string): PlaceMutation {
    const idx0 = buildBeatIndex(state);
    const beat = idx0.beatById.get(beatId);
    if (!beat) return {ok: false, state, reason: bt("theBeatNoLongerExists")};
    const anchor0 = "beatId" in slot ? idx0.beatById.get(slot.beatId) : undefined;
    if ("beatId" in slot) {
        if (!anchor0) return {ok: false, state, reason: bt("thatBeatNoLongerExists")};
        if (anchor0.id === beatId) return {ok: false, state, reason: bt("thatIsThisBeat")};
        if (anchor0.at === null) return {ok: false, state, reason: bt("hasNoOrderYet", {text: anchor0.text})};
        if (!isBeatVisibleIn(idx0, anchor0, worldId)) return {ok: false, state, reason: bt("isNotOnThisWorldLine", {text: anchor0.text})};
    }
    const down = downstreamOf(effectsIndex(state), beatId);
    const up = upstreamOf(idx0, beatId);
    if (anchor0 && slot.kind === "same") {
        const groups = simultaneousGroupsOf(state.beats.filter((b) => b.at !== null).sort(compareBeatAt));
        const g = groups.get(anchor0.id);
        const members = g === undefined ? [anchor0.id] : [...groups].filter(([, r]) => r === g).map(([id]) => id);
        const bad = members.find((id) => id !== beatId && (up.has(id) || down.has(id)));
        if (bad) return {ok: false, state, reason: up.has(bad) ? bt("isItsCauseTheyCantBe", {value: idx0.beatById.get(bad)!.text}) : bt("isItsEffectTheyCantBe", {value: idx0.beatById.get(bad)!.text}), blockedBy: bad};
    }
    if (slot.kind === "row") {
        if (!anchor0!.sceneId) return {ok: false, state, reason: bt("notInAnyScene")};
        if (anchor0!.worldId !== beat.worldId) return {ok: false, state, reason: bt("thatSceneIsOnAnotherWorld")};
    }
    const sameScene = slot.kind === "row" && anchor0!.sceneId === beat.sceneId;
    const det = detachBeat(state, beatId, sameScene);
    let s = det.state;
    let at: number | null = null;
    let sceneId: string | undefined = sameScene ? beat.sceneId : undefined;
    let extraWhen: BeatTime | null = null;
    let canvasPos: BeatCanvasPos | undefined;
    const exclude = new Set([beatId]);
    const idx = buildBeatIndex(s);
    const anchor = anchor0 ? idx.beatById.get(anchor0.id)! : null;
    // 挑的那一拍在一场中间（或几场交叠的跨度里）时实际挨着的是整串的头尾，消息要说清楚，不然作者以为落在了挑的地方
    let movedOut: string | null = null;
    switch (slot.kind) {
        case "after":
        case "before": {
            const near = slotOutsideScenes(idx, worldId, anchor!, slot.kind);
            if (near.id !== anchor!.id) movedOut = idx.sceneById.get(anchor!.sceneId ?? near.sceneId ?? "")?.title ?? null;
            const r = insertKeyNextTo(s, near.id, slot.kind, exclude);
            if (!r) return {ok: false, state, reason: bt("thereIsNoRoomLeftBetween")};
            s = r.state;
            at = r.key;
            break;
        }
        case "same": {
            const groups = simultaneousGroupsOf(s.beats.filter((b) => b.at !== null && b.id !== beatId).sort(compareBeatAt));
            const g = groups.get(anchor!.id);
            const members = g === undefined ? [anchor!] : [...groups].filter(([, r]) => r === g).map(([id]) => idx.beatById.get(id)!).sort(compareBeatAt);
            const r = insertKeyNextTo(s, members.at(-1)!.id, "after", exclude);
            if (!r) return {ok: false, state, reason: bt("thereIsNoRoomLeftBetween")};
            s = r.state;
            at = r.key;
            extraWhen = simultaneityStatement(g ?? anchor!.id);
            break;
        }
        case "row": {
            const r = insertKeyNextTo(s, anchor!.id, slot.side, exclude);
            if (!r) return {ok: false, state, reason: bt("thereIsNoRoomLeftBetween")};
            s = r.state;
            at = r.key;
            sceneId = anchor!.sceneId;
            break;
        }
        case "first": {
            const view = buildWorldView(idx, worldId);
            if (view.placed.some((b) => b.id !== beatId)) return {ok: false, state, reason: bt("thisWorldLineAlreadyHasOrdered")};
            const keys = sortedKeys(s, exclude);
            at = keys.length > 0 ? keys.at(-1)! + KEY_STEP : KEY_STEP;
            break;
        }
        case "none": {
            if (beat.at === null) return {ok: false, state, reason: bt("itHadNoOrderToBegin")};
            canvasPos = slot.canvasPos ?? defaultFreePos(idx, beat, worldId);
            break;
        }
    }
    if (at !== null) {
        const placed = s.beats.find((b) => b.id === beatId)!;
        const probe = {...placed, at};
        // 前因都要在它前面、后果都要在它后面（“同时”的那一组里不比：上面已经拒了组里有上下游的）
        let blocker: Beat | null = null;
        let late = true;
        for (const c of beat.causes) {
            const src = idx.beatById.get(c.beatId);
            if (!src || c.crossWorld || src.at === null) continue;
            if (compareBeatAt(src, probe) > 0 && (!blocker || compareBeatAt(src, blocker) > 0)) blocker = src;
        }
        if (!blocker) {
            late = false;
            for (const b of s.beats) {
                if (b.at === null || b.id === beatId || !b.causes.some((c) => c.beatId === beatId && !c.crossWorld)) continue;
                if (compareBeatAt(b, probe) < 0 && (!blocker || compareBeatAt(b, blocker) < 0)) blocker = b;
            }
        }
        if (blocker) return {ok: false, state, reason: late ? bt("cantGoBeforeItsCause", {text: blocker.text}) : bt("cantGoAfterItsEffect", {text: blocker.text}), blockedBy: blocker.id};
    }
    const beats = s.beats.map((b): Beat => {
        if (b.id !== beatId) return b;
        const copy: {-readonly [K in keyof Beat]?: Beat[K]} = {...b, at, when: extraWhen ? [...b.when, extraWhen] : b.when};
        if (sceneId) copy.sceneId = sceneId;
        else delete copy.sceneId;
        if (canvasPos) copy.canvasPos = canvasPos;
        else delete copy.canvasPos;
        return copy as Beat;
    });
    const anchorText = anchor0 ? bt("quoted", {value: anchor0.text}) : "";
    const side = slot.kind === "before" ? bt("before") : bt("after2");
    const message =
        (slot.kind === "after" || slot.kind === "before") && movedOut !== null ? bt("isInTheMiddleOfMoved", {anchorText, movedOut, side})
        : slot.kind === "after" || slot.kind === "before" ? bt("moved2", {anchorText, side})
        : slot.kind === "same" ? bt("simultaneousWith", {anchorText})
        : slot.kind === "row" ? (sameScene ? bt("reorderedWithinTheScene") : bt("joined", {value: idx.sceneById.get(sceneId ?? "")?.title ?? ""}))
        : slot.kind === "first" ? bt("placedInOrder")
        : bt("orderRemoved");
    return {ok: true, state: {...s, beats}, message, touched: [beatId, ...det.dissolved]};
}

/**
 * 挑一拍“放在它之后、之前、和它同时”时逐个候选的判断：查找框里每打一个字都要重算一遍候选，不能每个都整份算一遍 {@link placeBeat}，
 * 所以前因、后果与上下游只取一次。判断与 placeBeat 相同（第九段在星瑕 r2 上逐个候选对过）。
 */
export function placeChecker(state: BeatState, beatId: string, worldId: string): (kind: "after" | "before" | "same", otherId: string) => {readonly reason: string | null; readonly blockedBy: string | null} {
    const idx0 = buildBeatIndex(state);
    const beat = idx0.beatById.get(beatId);
    const idx = beat ? buildBeatIndex(detachBeat(state, beatId, false).state) : idx0;
    const up = beat ? upstreamOf(idx0, beatId) : new Set<string>();
    const down = downstreamOf(effectsIndex(state), beatId);
    let maxCause: Beat | null = null;
    for (const c of beat?.causes ?? []) {
        const src = idx.beatById.get(c.beatId);
        if (src && !c.crossWorld && src.at !== null && (!maxCause || compareBeatAt(src, maxCause) > 0)) maxCause = src;
    }
    let minEffect: Beat | null = null;
    for (const b of idx.state.beats) {
        if (b.at === null || b.id === beatId || !b.causes.some((c) => c.beatId === beatId && !c.crossWorld)) continue;
        if (!minEffect || compareBeatAt(b, minEffect) < 0) minEffect = b;
    }
    const groups = simultaneousGroupsOf(idx.state.beats.filter((b) => b.at !== null && b.id !== beatId).sort(compareBeatAt));
    return (kind, otherId) => {
        const x = idx.beatById.get(otherId);
        if (!beat || !x) return {reason: bt("theBeatNoLongerExists"), blockedBy: null};
        if (x.id === beatId) return {reason: bt("thatIsThisBeat"), blockedBy: null};
        if (x.at === null) return {reason: bt("itHasNoOrderYet"), blockedBy: null};
        if (!isBeatVisibleIn(idx, x, worldId)) return {reason: bt("notOnThisWorldLine"), blockedBy: null};
        let near: Beat;
        if (kind === "same") {
            const g = groups.get(x.id);
            const members = g === undefined ? [x] : [...groups].filter(([, r]) => r === g).map(([id]) => idx.beatById.get(id)!).sort(compareBeatAt);
            const bad = members.find((m) => up.has(m.id) || down.has(m.id));
            if (bad) return {reason: up.has(bad.id) ? bt("isItsCauseTheyCantBe", {value: bad.text}) : bt("isItsEffectTheyCantBe", {value: bad.text}), blockedBy: bad.id};
            near = members.at(-1)!;
        } else near = slotOutsideScenes(idx, worldId, x, kind);
        // 新位置紧挨在 near 之后（之前）：前因要不晚于 near（之前时早于 near），后果要晚于 near（之前时不早于 near）
        const after = kind !== "before";
        if (maxCause && (after ? compareBeatAt(maxCause, near) > 0 : compareBeatAt(maxCause, near) >= 0)) return {reason: bt("cantGoBeforeItsCause", {text: maxCause.text}), blockedBy: maxCause.id};
        if (minEffect && (after ? compareBeatAt(minEffect, near) <= 0 : compareBeatAt(minEffect, near) < 0)) return {reason: bt("cantGoAfterItsEffect", {text: minEffect.text}), blockedBy: minEffect.id};
        return {reason: null, blockedBy: null};
    };
}

/** 变回没先后时放在哪：最晚的前因右边一列；没有前因时放在原来先后里前一拍的下面（再没有就放在后一拍的下面）。 */
function defaultFreePos(idx: BeatIndex, beat: Beat, worldId: string): BeatCanvasPos | undefined {
    let cause: Beat | null = null;
    for (const c of beat.causes) {
        const src = idx.beatById.get(c.beatId);
        if (src && !c.crossWorld && (!cause || compareBeatAt(src, cause) > 0)) cause = src;
    }
    if (cause) return {nearBeatId: cause.id, dCol: 1, dy: 0, rel: "card"};
    const view = buildWorldView(idx, worldId);
    const i = view.placed.findIndex((b) => b.id === beat.id);
    const near = view.placed[i - 1] ?? view.placed[i + 1];
    return near ? {nearBeatId: near.id, dCol: 0, dy: 130, rel: "card"} : undefined;
}

/**
 * 整场一起挪（拖场卡的标题条）：场里每一拍按原来的次序换到新位置，`same` 时第一拍和那一拍同时。场外的前因都要在这一场之前、
 * 场外的后果都要在这一场之后，越过了拒绝（`blockedBy`，同 {@link placeBeat}）。场里的拍原来和场外的拍“同时”的不再同时；手摆的次序里拿掉这个块。
 */
export function placeScene(state: BeatState, sceneId: string, slot: {readonly kind: "after" | "before" | "same"; readonly beatId: string}, worldId: string, renumbered = false): PlaceMutation {
    const idx0 = buildBeatIndex(state);
    const rows0 = (idx0.beatsByScene.get(sceneId) ?? []).filter((b) => b.at !== null);
    if (rows0.length === 0) return {ok: false, state, reason: bt("thisSceneHasNoOrderedBeats")};
    const anchor0 = idx0.beatById.get(slot.beatId);
    if (!anchor0 || anchor0.at === null) return {ok: false, state, reason: bt("thatBeatNoLongerExists")};
    if (anchor0.sceneId === sceneId) return {ok: false, state, reason: bt("itIsInsideThisScene")};
    const ids = new Set(rows0.map((b) => b.id));
    const effects = effectsIndex(state);
    const down = new Set<string>();
    const up = new Set<string>();
    for (const r of rows0) {
        for (const id of downstreamOf(effects, r.id)) if (!ids.has(id)) down.add(id);
        for (const id of upstreamOf(idx0, r.id)) if (!ids.has(id)) up.add(id);
    }
    // 和它同时：它不能是这一场的上下游（之后、之前由下面的前因后果的键挡）
    if (slot.kind === "same" && (up.has(anchor0.id) || down.has(anchor0.id))) return {ok: false, state, reason: up.has(anchor0.id) ? bt("isUpstreamOfThisSceneThey", {text: anchor0.text}) : bt("isDownstreamOfThisSceneThey", {text: anchor0.text}), blockedBy: anchor0.id};
    // 放开场里每一拍和场外的“同时”（场里的拍互相同时的少见，一起放开）
    let s = state;
    for (const r of rows0) s = detachBeat(s, r.id, true).state;
    s = {...s, ...(s.crossOrder ? {crossOrder: s.crossOrder.map((l) => l.filter((id) => id !== `scene:${sceneId}`)).filter((l) => l.length >= 2)} : {})};
    const idx = buildBeatIndex(s);
    const anchor = idx.beatById.get(anchor0.id)!;
    let lo: number;
    let hi: number | null;
    let extraWhen: BeatTime | null = null;
    if (slot.kind === "same") {
        const groups = simultaneousGroupsOf(s.beats.filter((b) => b.at !== null && !ids.has(b.id)).sort(compareBeatAt));
        const g = groups.get(anchor.id);
        const last = g === undefined ? anchor : [...groups].filter(([, r]) => r === g).map(([id]) => idx.beatById.get(id)!).sort(compareBeatAt).at(-1)!;
        lo = last.at!;
        hi = nextKeyAfter(sortedKeys(s, ids), lo);
        extraWhen = simultaneityStatement(g ?? anchor.id);
    } else {
        const near = slotOutsideScenes(idx, worldId, anchor, slot.kind, sceneId);
        const keys = sortedKeys(s, ids);
        if (slot.kind === "after") {
            lo = near.at!;
            hi = nextKeyAfter(keys, lo);
        } else {
            hi = near.at!;
            lo = prevKeyBefore(keys, hi) ?? hi - (rows0.length + 1) * KEY_STEP;
        }
    }
    const fresh = keysBetween(lo, hi, rows0.length);
    if (!fresh) return renumbered ? {ok: false, state, reason: bt("thereIsNoRoomLeftBetween")} : placeScene(renumberKeys(state), sceneId, slot, worldId, true);
    const keyOf = new Map(rows0.map((b, i) => [b.id, fresh![i]!]));
    let blocker: Beat | null = null;
    let late = true;
    for (const r of rows0) {
        const probe = {...r, at: keyOf.get(r.id)!};
        for (const c of r.causes) {
            const src = idx.beatById.get(c.beatId);
            if (!src || ids.has(src.id) || c.crossWorld || src.at === null) continue;
            if (compareBeatAt(src, probe) > 0 && (!blocker || compareBeatAt(src, blocker) > 0)) blocker = src;
        }
    }
    if (!blocker) {
        late = false;
        const lastKey = Math.max(...keyOf.values());
        for (const b of s.beats) {
            if (b.at === null || ids.has(b.id) || !b.causes.some((c) => ids.has(c.beatId) && !c.crossWorld)) continue;
            if (b.at < lastKey && (!blocker || compareBeatAt(b, blocker) < 0)) blocker = b;
        }
    }
    if (blocker) return {ok: false, state, reason: late ? bt("cantGoBeforeItsCause", {text: blocker.text}) : bt("cantGoAfterItsEffect", {text: blocker.text}), blockedBy: blocker.id};
    const first = rows0[0]!.id;
    const beats = s.beats.map((b) => (keyOf.has(b.id) ? {...b, at: keyOf.get(b.id)!, ...(b.id === first && extraWhen ? {when: [...b.when, extraWhen]} : {})} : b));
    const title = idx.sceneById.get(sceneId)?.title ?? "";
    const message = slot.kind === "same" ? bt("andStartTogether", {title, text: anchor0.text}) : slot.kind === "after" ? bt("movedAfter", {title, text: anchor0.text}) : bt("movedBefore", {title, text: anchor0.text});
    return {ok: true, state: {...s, beats}, message, touched: rows0.map((b) => b.id)};
}

/** 没先后的拍在画布上挪了地方（随便摆，不写先后）。 */
export function moveFreeBeat(state: BeatState, beatId: string, canvasPos: BeatCanvasPos): BeatMutation {
    const beat = state.beats.find((b) => b.id === beatId);
    if (!beat) return {ok: false, state, reason: bt("theBeatNoLongerExists")};
    if (beat.at !== null) return {ok: false, state, reason: bt("thisBeatHasAnOrderAnd")};
    if (canvasPos.nearBeatId === beatId) return {ok: false, state, reason: bt("itCantBeItsOwnReference")};
    return {ok: true, state: {...state, beats: state.beats.map((b) => (b.id === beatId ? {...b, canvasPos} : b))}, message: bt("moved3"), touched: [beatId]};
}

// ---------------------------------------------------------------------------
// 纵向手摆（第九段）
// ---------------------------------------------------------------------------

/**
 * 作者在一列里手摆了次序：`nodeIds` 是那一列的节点从上到下（纵排时从左到右）的新次序（拍卡是拍的 id，块是 `scene:<场>`），整列都记下
 * （elkjs 的半交互交叉最小化只比都有位置的节点，只记挪的那一张定不住它和邻卡的次序）。这几个节点原来在别的手摆次序里的拿掉。
 * `moved` 是作者挪的那个节点（亮一下）。次序没变时拒绝。只是摆放，不碰先后。
 */
export function setCrossOrder(state: BeatState, nodeIds: readonly string[], moved: string): BeatMutation {
    if (nodeIds.length < 2) return {ok: false, state, reason: bt("itIsAloneInThisColumn")};
    const before = state.crossOrder ?? [];
    if (before.some((l) => l.length === nodeIds.length && l.every((id, i) => id === nodeIds[i]))) return {ok: false, state, reason: bt("theOrderDidntChange")};
    const set = new Set(nodeIds);
    const rest = before.map((l) => l.filter((id) => !set.has(id))).filter((l) => l.length >= 2);
    const touched = moved.startsWith("scene:") ? state.beats.filter((b) => b.sceneId === moved.slice(6) && b.at !== null).map((b) => b.id) : [moved];
    return {ok: true, state: {...state, crossOrder: [...rest, [...nodeIds]]}, message: bt("thisColumnIsNowArrangedBy"), touched};
}

/** 重新整理：一次清掉手摆（可撤销）。 */
export function clearCrossOrder(state: BeatState): BeatMutation {
    const n = state.crossOrder?.length ?? 0;
    if (n === 0) return {ok: false, state, reason: bt("nothingWasArrangedByHand")};
    const touched = [...new Set(state.crossOrder!.flat())].flatMap((id) => (id.startsWith("scene:") ? state.beats.filter((b) => b.sceneId === id.slice(6) && b.at !== null).map((b) => b.id) : [id]));
    return {ok: true, state: {...state, crossOrder: []}, message: bt("tidiedHandArrangedColumnsCleared", {count: n}), touched};
}

// ---------------------------------------------------------------------------
// 编辑一拍的字段（第九段的编辑窗口）
// ---------------------------------------------------------------------------
//
// 都只改这一拍自己的字段，不碰先后与前因（宿主据此不重排：拍卡与行的尺寸是定的）。和原来一样时拒绝，免得撤销栈里多一步什么都没改的。

function patchBeat(state: BeatState, beatId: string, patch: (b: Beat) => Beat | null, message: string): BeatMutation {
    const beat = state.beats.find((b) => b.id === beatId);
    if (!beat) return {ok: false, state, reason: bt("theBeatNoLongerExists")};
    const next = patch(beat);
    if (!next || JSON.stringify(next) === JSON.stringify(beat)) return {ok: false, state, reason: bt("sameAsBefore")};
    return {ok: true, state: {...state, beats: state.beats.map((b) => (b.id === beatId ? next : b))}, message, touched: [beatId]};
}

const withField = <K extends keyof Beat>(b: Beat, key: K, value: Beat[K] | undefined): Beat => {
    const copy: {-readonly [P in keyof Beat]?: Beat[P]} = {...b};
    if (value === undefined || (typeof value === "string" && value === "")) delete copy[key];
    else copy[key] = value;
    return copy as Beat;
};
const cleanList = (list: readonly string[]) => [...new Set(list.map((x) => x.trim()).filter(Boolean))];

export function setCertainty(state: BeatState, beatId: string, certainty: BeatCertainty): BeatMutation {
    return patchBeat(state, beatId, (b) => ({...b, certainty}), certainty === "idea" ? bt("markedAsIdea") : bt("markedAsSettled"));
}
export function setDescription(state: BeatState, beatId: string, text: string): BeatMutation {
    const t = text.trim();
    return patchBeat(state, beatId, (b) => withField(b, "description", t || undefined), t ? bt("descriptionChanged") : bt("descriptionRemoved"));
}
export function setParticipants(state: BeatState, beatId: string, list: readonly string[]): BeatMutation {
    return patchBeat(state, beatId, (b) => ({...b, participants: cleanList(list)}), bt("participantsChanged"));
}
/** 地点：空着是跟着它那一场的地点。 */
export function setPlace(state: BeatState, beatId: string, place: string): BeatMutation {
    const t = place.trim();
    return patchBeat(state, beatId, (b) => withField(b, "place", t || undefined), t ? bt("placeChanged") : bt("thePlaceFollowsTheScene"));
}
/** 标签：只认已有的标签（按 id）；不认的拒绝。 */
export function setTags(state: BeatState, beatId: string, tagIds: readonly string[]): BeatMutation {
    const known = new Set(state.tags.map((t) => t.id));
    const bad = tagIds.find((id) => !known.has(id));
    if (bad) return {ok: false, state, reason: bt("thereIsNoTag", {name: bad})};
    return patchBeat(state, beatId, (b) => ({...b, tags: cleanList(tagIds)}), bt("tagsChanged"));
}
export function setCanonChanges(state: BeatState, beatId: string, list: readonly string[]): BeatMutation {
    return patchBeat(state, beatId, (b) => ({...b, canonChanges: cleanList(list)}), bt("worldChangesUpdated"));
}

/**
 * 时间（时间栏）：换掉这一拍除“同时”以外的时间说法（“同时”跟着先后走，在“先后”一栏改）。说法本身的校验交给 nb-time 的
 * `validateStatements`，不成立的拒绝并写原因；只有原话的（`quote`）照存，不进计算。
 */
export function setBeatWhen(state: BeatState, beatId: string, when: readonly BeatTime[]): BeatMutation {
    const beat = state.beats.find((b) => b.id === beatId);
    if (!beat) return {ok: false, state, reason: bt("theBeatNoLongerExists")};
    const statements = when.filter((t): t is Statement => t.kind !== "quote");
    const problems = validateStatements(statements, state.time.calendar, beatId);
    if (problems.length > 0) return {ok: false, state, reason: bt("thisTimeIsntValid", {value: problems[0]!.message})};
    for (const t of statements) {
        if ((t.kind === "after" || t.kind === "before") && !state.beats.some((b) => b.id === t.of)) return {ok: false, state, reason: bt("theBeatItRefersToNo")};
    }
    const same = beat.when.filter((t) => isSimultaneityStatement(t));
    const n = when.length - beat.when.filter((t) => !isSimultaneityStatement(t)).length;
    return patchBeat(state, beatId, (b) => ({...b, when: [...same, ...when]}), n > 0 ? bt("timeAdded") : n < 0 ? bt("timeRemoved") : bt("timeChanged"));
}

// ---------------------------------------------------------------------------
// 时间与先后（第九段）：写时间的地方就看得出冲突；时间打架按时间挪先后
// ---------------------------------------------------------------------------

/**
 * 时间与先后对不上的地方（不是 nb-time 的“打架”：先后与前因不进时间网络，这里拿算出的范围比）：比它的前因早、比它的后果晚、
 * 排在一拍后面时间却一定比它早（排在前面却一定比它晚）。只看算出了范围的拍，各类只给最近的一拍。
 */
export interface TimeOrderIssue {
    readonly otherId: string;
    readonly relation: "cause" | "effect" | "earlier" | "later";
}

export function timeOrderIssues(view: BeatWorldView, times: BeatTimes, beatId: string): TimeOrderIssue[] {
    const me = times.byBeat.get(beatId);
    const beat = view.byId.get(beatId);
    if (!beat || me?.state !== "ok" || me.lo === undefined || me.hi === undefined) return [];
    const range = (id: string) => {
        const t = times.byBeat.get(id);
        return t?.state === "ok" && t.lo !== undefined && t.hi !== undefined ? {lo: t.lo, hi: t.hi} : null;
    };
    const out: TimeOrderIssue[] = [];
    const cause = beat.causes.map((c) => c.beatId).find((id) => {
        const r = range(id);
        return r !== null && r.lo > me.hi!;
    });
    if (cause) out.push({otherId: cause, relation: "cause"});
    const effect = (view.outEdges.get(beatId) ?? []).map((e) => e.targetId).find((id) => {
        const r = range(id);
        return r !== null && r.hi < me.lo!;
    });
    if (effect) out.push({otherId: effect, relation: "effect"});
    const i = view.rank.get(beatId);
    if (i !== undefined) {
        for (let k = i - 1; k >= 0; k -= 1) {
            const p = view.placed[k]!;
            const r = range(p.id);
            if (r && r.lo > me.hi && p.id !== cause) {
                out.push({otherId: p.id, relation: "earlier"});
                break;
            }
        }
        for (let k = i + 1; k < view.placed.length; k += 1) {
            const n = view.placed[k]!;
            const r = range(n.id);
            if (r && r.hi < me.lo && n.id !== effect) {
                out.push({otherId: n.id, relation: "later"});
                break;
            }
        }
    }
    return out;
}

/** 时间打架里能按时间挪先后的那一条：哪一拍的哪一条说法是两拍之间的关系（“同时”、之后、之前）。没有时为 null。 */
export function timeConflictLink(state: BeatState, item: TimeConflictItem): {readonly beatId: string; readonly index: number; readonly otherId: string} | null {
    for (const ref of item.refs) {
        const t = state.beats.find((b) => b.id === ref.beatId)?.when[ref.index];
        if (t && (t.kind === "after" || t.kind === "before")) return {beatId: ref.beatId, index: ref.index, otherId: t.of};
    }
    return null;
}

/**
 * 时间打架的修正“按时间挪先后”：打架的环里有一条两拍之间的关系（多是“同时”）时，去掉它，再按这一拍自己写的时间换先后——排到时间
 * 一定比它晚的第一拍之前（没有就排到一定比它早的最后一拍之后），越过前因后果时拒绝（同 {@link placeBeat}）。去掉以后时间与先后本来就
 * 对得上时只去掉那一条。
 */
export function moveByTime(state: BeatState, worldId: string, item: TimeConflictItem): PlaceMutation {
    const link = timeConflictLink(state, item);
    if (!link) return {ok: false, state, reason: bt("thisConflictHasNoRelationBetween")};
    const beat = state.beats.find((b) => b.id === link.beatId)!;
    const removed = beat.when[link.index]!;
    const label = isSimultaneityStatement(removed) ? bt("simultaneous") : (removed.quote ?? (removed.kind === "after" ? bt("kindAfter") : bt("kindBefore")));
    const s1: BeatState = {...state, beats: state.beats.map((b) => (b.id === beat.id ? {...b, when: b.when.filter((_, i) => i !== link.index)} : b))};
    const idx = buildBeatIndex(s1);
    const view = buildWorldView(idx, worldId);
    const times = solveBeatTimes(idx, view);
    const me = times.byBeat.get(beat.id);
    if (me?.state !== "ok" || me.lo === undefined || me.hi === undefined) return {ok: false, state, reason: bt("withoutTheTimeOfCantBe", {label, text: beat.text})};
    const range = (id: string) => {
        const t = times.byBeat.get(id);
        return t?.state === "ok" && t.lo !== undefined && t.hi !== undefined ? t : null;
    };
    const later = view.placed.find((b) => b.id !== beat.id && (range(b.id)?.lo ?? Number.NEGATIVE_INFINITY) > me.hi!);
    const earlier = [...view.placed].reverse().find((b) => b.id !== beat.id && (range(b.id)?.hi ?? Number.POSITIVE_INFINITY) < me.lo!);
    // 去掉以后它的先后已经和时间对得上（不晚于时间一定比它晚的、不早于时间一定比它早的）就不挪
    const pos = {...beat, at: beat.at};
    const tooLate = beat.at !== null && later !== undefined && compareBeatAt(pos, later) > 0;
    const tooEarly = beat.at !== null && earlier !== undefined && compareBeatAt(pos, earlier) < 0;
    if (!tooLate && !tooEarly) return {ok: true, state: s1, message: bt("removed", {label}), touched: [beat.id, link.otherId]};
    const slot: BeatSlot = tooLate ? {kind: "before", beatId: later!.id} : {kind: "after", beatId: earlier!.id};
    const res = placeBeat(s1, beat.id, slot, worldId);
    if (!res.ok) return {...res, state};
    return {...res, message: bt("removedByTime", {label, message: res.message}), touched: [...res.touched, link.otherId]};
}

/**
 * 接一条前因为什么不行（null 是可以；成环另算，要走下游，见 {@link connectCause} 与 {@link linkChecker}）：前因是自己、已经接过、
 * 前因在后果那条线看不到的世界线上（子孙线、旁支），或是同一条线上看不到的（落选的候选）。前因在祖先线上只是跨世界线，不拒绝。
 */
function linkRefusal(idx: BeatIndex, cause: Beat, effect: Beat): string | null {
    if (cause.id === effect.id) return bt("aBeatCantBeItsOwn");
    if (effect.causes.some((c) => c.beatId === cause.id)) return bt("thisCauseIsAlreadyConnected");
    if (isBeatVisibleIn(idx, cause, effect.worldId)) return null;
    if (cause.worldId === effect.worldId) return bt("anOptionThatWasntChosenCant");
    if (isWorldAncestor(idx, effect.worldId, cause.worldId)) return null;
    const cw = idx.worldById.get(cause.worldId)?.name ?? cause.worldId;
    const ew = idx.worldById.get(effect.worldId)?.name ?? effect.worldId;
    return bt("theCauseExistsOnlyOnWhere", {cw, ew});
}

/** 挑一拍接因果时逐个候选的结果：为什么不行（null 是可以），接上以后要挪先后的拍数（后果连同下游；0 是不挪）。 */
export interface LinkCheck {
    readonly reason: string | null;
    readonly moves: number;
}

/**
 * 挑前因（`role: "cause"`：`fixedId` 是后果，逐个看候选能不能当它的前因）或挑后果（`role: "effect"`：`fixedId` 是前因）用：下游、上游
 * 只走一遍，候选多时不必每个都建索引（查找框里每打一个字都要重算一遍候选）。判断与 {@link connectCause} 相同。
 */
export function linkChecker(state: BeatState, fixedId: string, role: "cause" | "effect"): (otherId: string) => LinkCheck {
    const idx = buildBeatIndex(state);
    const fixed = idx.beatById.get(fixedId);
    const effects = effectsIndex(state);
    const groups = simultaneousGroupsOf(state.beats.filter((b) => b.at !== null).sort(compareBeatAt));
    // 后果定了：它的下游不能当前因；前因定了：它的上游不能当后果（都是成环）
    const down = fixed && role === "cause" ? downstreamOf(effects, fixedId) : new Set<string>();
    const up = new Set<string>();
    if (fixed && role === "effect") {
        const stack = [fixedId];
        while (stack.length > 0) {
            const id = stack.pop()!;
            for (const c of idx.beatById.get(id)?.causes ?? []) {
                if (c.crossWorld || up.has(c.beatId)) continue;
                up.add(c.beatId);
                stack.push(c.beatId);
            }
        }
    }
    return (otherId) => {
        const other = idx.beatById.get(otherId);
        if (!fixed || !other) return {reason: bt("theBeatNoLongerExists"), moves: 0};
        const cause = role === "cause" ? other : fixed;
        const effect = role === "cause" ? fixed : other;
        const refusal = linkRefusal(idx, cause, effect);
        if (refusal) return {reason: refusal, moves: 0};
        const cross = !isBeatVisibleIn(idx, cause, effect.worldId);
        if (!cross && (role === "cause" ? down.has(otherId) : up.has(otherId))) return {reason: role === "cause" ? bt("thatMakesALoopItIs") : bt("thatMakesALoopItIs2"), moves: 0};
        if (cross || !violatesCauseOrder(cause, effect, groups)) return {reason: null, moves: 0};
        const plan = beatsToMove(idx, effects, groups, cause, effect.id);
        if (plan.blocker) return {reason: bt("thatMakesALoopIsSimultaneous", {text: plan.blocker.text}), moves: 0};
        return {reason: null, moves: plan.ids.size};
    };
}

/**
 * 没先后的拍记着“在哪一拍附近”（`rel: card`）时，沿着它追到最后一个参照：参照那一拍与累计的列偏移；追不下去（参照是有先后的拍、
 * 或按最外缘量的）就停在那里。走过的拍按顺序给出（判断挪后果会不会连前因一起挪）。
 */
function freeColumn(idx: BeatIndex, beatId: string): {readonly root: string; readonly col: number; readonly path: readonly string[]} | null {
    let col = 0;
    const path: string[] = [];
    let cur = idx.beatById.get(beatId);
    while (cur && cur.at === null && cur.canvasPos && cur.canvasPos.rel === "card") {
        if (path.includes(cur.id)) return null;
        path.push(cur.id);
        col += cur.canvasPos.dCol;
        cur = idx.beatById.get(cur.canvasPos.nearBeatId);
    }
    return cur ? {root: cur.id, col, path} : null;
}

/** 接前因时两拍都没有先后：后果不在前因右边就挪到前因右边一列（见 {@link connectCause}）；不用挪、算不出时为 null。 */
function freeNudge(idx: BeatIndex, causeId: string, effectId: string): BeatCanvasPos | null {
    const effect = idx.beatById.get(effectId);
    if (!effect || effect.at !== null || effect.canvasPos?.rel !== "card") return null;
    const c = freeColumn(idx, causeId);
    const e = freeColumn(idx, effectId);
    // 前因记着“在后果附近”时挪后果会把前因一起挪走，永远追不上
    if (!c || !e || c.root !== e.root || c.path.includes(effectId)) return null;
    if (e.col > c.col) return null;
    return {...effect.canvasPos, dCol: effect.canvasPos.dCol + (c.col + 1 - e.col)};
}

// ---------------------------------------------------------------------------
// 上游、下游 N 层
// ---------------------------------------------------------------------------

export type CausalDirection = "up" | "down";

/**
 * 从一拍往上游（前因）或下游（后果）走 N 层：走到的拍（含起点）、经过的前因，以及每拍在第几层（起点为 0，按最短的那条路，
 * 同一拍从几条路走到时取最近的一层）。
 */
export function causalLayers(
    view: BeatWorldView,
    beatId: string,
    dir: CausalDirection,
    depth: number,
): {readonly beatIds: ReadonlySet<string>; readonly edgeIds: ReadonlySet<string>; readonly depthOf: ReadonlyMap<string, number>} {
    const depthOf = new Map<string, number>([[beatId, 0]]);
    const edgeIds = new Set<string>();
    let frontier = [beatId];
    for (let d = 0; d < depth && frontier.length > 0; d += 1) {
        const next: string[] = [];
        for (const id of frontier) {
            const edges = dir === "up" ? view.inEdges.get(id) : view.outEdges.get(id);
            for (const e of edges ?? []) {
                edgeIds.add(e.id);
                const other = dir === "up" ? e.sourceId : e.targetId;
                if (!depthOf.has(other)) {
                    depthOf.set(other, d + 1);
                    next.push(other);
                }
            }
        }
        frontier = next;
    }
    return {beatIds: new Set(depthOf.keys()), edgeIds, depthOf};
}

/** 层数记号拆开来画：箭头画成图标、读屏读“上游 2”。 */
export interface LayerMarkParts {
    readonly icon: string;
    readonly label: string;
    readonly depth: string;
}

/**
 * 层数记号在数据里写成 `↑2`、`↓1`（宿主比较、测试读的都是这个字），画的时候拆开：
 * 界面字体里的 ↑ 只有一笔细线，小字号下 `↑1` 读成“11”，所以箭头换成图标。
 */
export function layerMarkParts(mark: string): LayerMarkParts {
    const down = mark.startsWith("↓");
    return {icon: down ? "i-lucide-arrow-down" : "i-lucide-arrow-up", label: down ? bt("downstream") : bt("upstream"), depth: mark.slice(1)};
}

/**
 * 两拍之间最短的因果链：先找 `fromId` 沿后果走到 `toId` 的，没有再找反过来的（`toId` 在上游）。给出链上的拍（按因到果）与
 * 前因；两拍之间没有链时为 null。不限层数：一条世界线上的前因图不大，广度优先走一遍就是。
 */
export function causalChain(view: BeatWorldView, fromId: string, toId: string): {readonly beatIds: readonly string[]; readonly edges: readonly BeatEdge[]} | null {
    const walk = (a: string, b: string) => {
        const prev = new Map<string, BeatEdge>();
        const seen = new Set([a]);
        let frontier = [a];
        while (frontier.length > 0 && !seen.has(b)) {
            const next: string[] = [];
            for (const id of frontier) {
                for (const e of view.outEdges.get(id) ?? []) {
                    if (seen.has(e.targetId)) continue;
                    seen.add(e.targetId);
                    prev.set(e.targetId, e);
                    next.push(e.targetId);
                }
            }
            frontier = next;
        }
        if (!seen.has(b) || a === b) return null;
        const edges: BeatEdge[] = [];
        for (let cur = b; cur !== a; cur = prev.get(cur)!.sourceId) edges.push(prev.get(cur)!);
        edges.reverse();
        return {beatIds: [a, ...edges.map((e) => e.targetId)], edges};
    };
    return walk(fromId, toId) ?? walk(toId, fromId);
}

// ---------------------------------------------------------------------------
// 命中的拍之间的前因路径（查找的“淡化其余”与“只留这些”）
// ---------------------------------------------------------------------------

/** “只留这些”时经过被隐藏的拍的前因：画成虚线，写“经 N 拍”。 */
export interface ViaEdge {
    readonly id: string;
    readonly sourceId: string;
    readonly targetId: string;
    /** 中间经过几拍（最短的那条路）。 */
    readonly via: number;
}

export interface BeatPaths {
    /** 路过的拍：连接两件命中的事、中间经过的别人（不含命中的拍）。 */
    readonly passing: ReadonlySet<string>;
    /** 路径上的前因与两端都命中的前因。 */
    readonly litEdges: ReadonlySet<string>;
    /** 命中的拍之间经过别人的路径，各取最短的一条（“只留这些”画成虚线）。 */
    readonly via: readonly ViaEdge[];
}

/** 路径最多经过几拍：再远的不算“连着”，免得一个人名把整本书点亮。 */
export const PATH_LIMIT = 8;

/**
 * 命中的两拍之间经过别人的前因路径：从每拍沿后果走、只穿过没命中的拍，遇到命中的就停，最多经过 {@link PATH_LIMIT} 拍。
 * 查找“淡化其余”时路过的拍不淡（另画成虚的一圈），“只留这些”时整条路合成一条“经 N 拍”的虚线。
 */
export function connectPaths(view: BeatWorldView, matched: ReadonlySet<string>): BeatPaths {
    const passing = new Set<string>();
    const litEdges = new Set<string>();
    const via: ViaEdge[] = [];
    for (const start of matched) {
        // 广度优先：只穿过没命中的拍；prev 记路径，用来点亮路上的拍与前因
        const prev = new Map<string, BeatEdge>();
        const dist = new Map<string, number>([[start, 0]]);
        let frontier = [start];
        while (frontier.length > 0) {
            const next: string[] = [];
            for (const id of frontier) {
                for (const e of view.outEdges.get(id) ?? []) {
                    if (dist.has(e.targetId)) continue;
                    const d = dist.get(id)! + 1;
                    dist.set(e.targetId, d);
                    prev.set(e.targetId, e);
                    if (matched.has(e.targetId)) {
                        let cur = e.targetId;
                        while (cur !== start) {
                            const pe = prev.get(cur)!;
                            litEdges.add(pe.id);
                            if (!matched.has(pe.sourceId)) passing.add(pe.sourceId);
                            cur = pe.sourceId;
                        }
                        if (d > 1) via.push({id: `${start}~>${e.targetId}`, sourceId: start, targetId: e.targetId, via: d - 1});
                        continue;
                    }
                    if (d - 1 < PATH_LIMIT) next.push(e.targetId);
                }
            }
            frontier = next;
        }
    }
    return {passing, litEdges, via};
}

// ---------------------------------------------------------------------------
// 时间：nb-time 组网与求解，结果写成卡片与标尺上的字
// ---------------------------------------------------------------------------

export interface BeatTimeInfo {
    /**
     * 卡片上写的：算出的范围（“第 42 天”“约 2022.9 到 2022.11”“起点不知道”），算不出时写原话；都没有为 null。时间打架时
     * 写这一拍自己的日期说法单算出的范围（再不行写原话）：作者要看到两边各写了什么，打架的记号由界面另画。
     */
    readonly label: string | null;
    /** 标尺上写的：到天为止（“第 42 天”），时段不写；没有为 null。 */
    readonly rulerLabel: string | null;
    /** 写的是原话（没有算出范围）。 */
    readonly quoteOnly: boolean;
    readonly state: "ok" | "conflict" | "none";
    readonly lo?: number;
    readonly hi?: number;
}

export interface BeatTimes {
    readonly network: TimeNetwork;
    readonly byBeat: ReadonlyMap<string, BeatTimeInfo>;
    readonly conflicts: readonly TimeConflictItem[];
    /** 在历法里不成立的说法：拍 id 与原因。 */
    readonly invalid: readonly {readonly beatId: string; readonly reason: string}[];
}

const STATEMENT_KIND_LABEL: Readonly<Record<string, string>> = {get date() { return bt("date"); }, get after() { return bt("kindAfter"); }, get before() { return bt("kindBefore"); }, get lasts() { return bt("lasts"); }, get age() { return bt("age"); }, get birth() { return bt("birth"); }, get same() { return bt("simultaneous"); }};

/**
 * 一拍自己的日期说法单算出的范围（几条日期说法取交集），写成卡片上的字；没有日期说法、或几条自己就对不上时为 null。时间打架
 * 时网络给不出范围，卡上照样写作者给的时间。
 */
function ownDateLabel(idx: BeatIndex, beat: Beat, anchor: number | null): string | null {
    let lo = Number.NEGATIVE_INFINITY;
    let hi = Number.POSITIVE_INFINITY;
    let approx = false;
    let period: string | undefined;
    let any = false;
    for (const t of beat.when) {
        if (t.kind !== "date") continue;
        const r = dateRange(idx.compiled, t);
        if ("invalid" in r) continue;
        any = true;
        lo = Math.max(lo, r.lo);
        hi = Math.min(hi, r.hi);
        approx ||= t.approx === true;
        period ??= t.period;
    }
    if (!any || lo > hi) return null;
    return formatBeatRange(idx, lo, hi, anchor, approx, period).label;
}

function statementRef(beatId: string, index: number): string {
    return `${beatId}#${index}`;
}

/** “第 1 天”开头的绝对时间；没有设置时为 null。 */
export function dayOneTick(idx: BeatIndex): number | null {
    const d = idx.state.time.dayOne;
    if (!d) return null;
    const r = dateRange(idx.compiled, d);
    return "invalid" in r ? null : r.lo;
}

/**
 * 组网并求解一条世界线上的时间：这条线上看得到的拍都是事件（有先后的按全序排在前，没有锚的分量取最前的作参照），
 * 每条说法降成约束；只有原话的不进网络。
 */
export function solveBeatTimes(idx: BeatIndex, view: BeatWorldView): BeatTimes {
    const events = [...view.placed, ...view.unplaced];
    const loweredByRef = new Map<string, {beatId: string; quote?: string; kind: string}>();
    const assembled = assembleNetwork({
        events: events.map((b) => ({
            id: b.id,
            statements: b.when.flatMap((t, i): {ref: string; lowered: Lowered}[] => {
                if (t.kind === "quote") return [];
                const ref = statementRef(b.id, i);
                loweredByRef.set(ref, {beatId: b.id, ...(t.quote ? {quote: t.quote} : {}), kind: isSimultaneityStatement(t) ? "same" : t.kind});
                return [{ref, lowered: lowerStatement(t, idx.compiled, idx.state.time.fuzzy ?? DEFAULT_FUZZY)}];
            }),
        })),
        exists: (id) => idx.beatById.has(id),
        bodyOf: (entry) => entry,
    });
    const network = solveNetwork(assembled);
    const anchor = dayOneTick(idx);
    const byBeat = new Map<string, BeatTimeInfo>();
    for (const b of events) {
        const quote = b.when.find((t) => t.kind === "quote" || t.quote)?.quote ?? null;
        const approx = b.when.some((t) => t.kind === "date" && t.approx === true);
        const range = network.range(b.id);
        if (range.state === "conflict") {
            const own = ownDateLabel(idx, b, anchor);
            byBeat.set(b.id, {label: own ?? quote, rulerLabel: null, quoteOnly: own === null && quote !== null, state: "conflict"});
            continue;
        }
        if (range.state === "ok" && range.anchored) {
            const periodHint = b.when.find((t): t is Statement & {readonly kind: "date"} => t.kind === "date" && t.period !== undefined)?.period;
            const text = formatBeatRange(idx, range.lo, range.hi, anchor, approx, periodHint);
            byBeat.set(b.id, {label: text.label, rulerLabel: text.ruler, quoteOnly: false, state: "ok", lo: range.lo, hi: range.hi});
            continue;
        }
        byBeat.set(b.id, {label: quote, rulerLabel: null, quoteOnly: quote !== null, state: "none"});
    }
    const groupsRank = (id: string) => view.rank.get(id) ?? Number.POSITIVE_INFINITY;
    const conflicts: TimeConflictItem[] = network.conflicts.map((c) => ({
        beatIds: [...new Set(c.events)].sort((a, b) => groupsRank(a) - groupsRank(b)),
        quotes: c.refs.map((ref) => {
            const info = loweredByRef.get(ref);
            if (!info) return ref;
            return info.quote ?? STATEMENT_KIND_LABEL[info.kind] ?? info.kind;
        }),
        refs: c.refs.flatMap((ref) => {
            const cut = ref.lastIndexOf("#");
            return cut > 0 ? [{beatId: ref.slice(0, cut), index: Number(ref.slice(cut + 1))}] : [];
        }),
    }));
    const invalid = assembled.invalid.map((x) => ({beatId: x.event, reason: x.reason}));
    return {network, byBeat, conflicts, invalid};
}

/**
 * 把算出的范围写成字（只是写法，计算都在 nb-time）：给了“第 1 天”且范围不早于它时写“第 N 天”（同一天、正好是某个时段时
 * 带时段），否则按历法写到月或日（“2022.12.22 夜里”“约 2022.9 到 2022.11”）；只有一端时写“起点不知道”或“某时之后”。
 */
export function formatBeatRange(idx: BeatIndex, lo: number, hi: number, anchor: number | null, approx: boolean, periodHint?: string): {label: string; ruler: string} {
    const compiled = idx.compiled;
    const tpd = compiled.ticksPerDay;
    const tph = compiled.ticksPerHour;
    // 几个时段的钟点可以相同（午夜与子时）：这拍自己写了时段时先认它
    const periods = [...(compiled.calendar.periods ?? [])].sort((a, b) => Number(b.id === periodHint) - Number(a.id === periodHint));
    const periodOf = (dayStart: number) =>
        periods.find((p) => {
            const pLo = dayStart + p.from * tph;
            const pHi = (p.to > p.from ? dayStart + p.to * tph : dayStart + tpd + p.to * tph) - 1;
            return pLo === lo && pHi === hi;
        });
    const loFinite = Number.isFinite(lo);
    const hiFinite = Number.isFinite(hi);
    if (!loFinite && !hiFinite) return {label: bt("unknown"), ruler: ""};
    const prefix = approx ? bt("about") : "";
    if (anchor !== null && loFinite && lo >= anchor) {
        const dayLo = Math.floor((lo - anchor) / tpd) + 1;
        if (!hiFinite) return {label: bt("afterDay", {dayLo}), ruler: bt("fromDay", {dayLo})};
        // 先认时段：跨夜的时段（夜里、深夜）结束在第二天，范围跨两天，但它是这一天的时段
        const period = periodOf(anchor + (dayLo - 1) * tpd);
        if (period) return {label: bt("day2", {dayLo, name: period.name}), ruler: bt("day", {n: dayLo})};
        let dayHi = Math.floor((hi - anchor) / tpd) + 1;
        // 晚端正好是跨夜时段（夜里、深夜）的结束：那是前一天的时段，算前一天（“第 66 天”到“第 297 天夜里”写到 297，不写 298）
        if (dayHi > dayLo && periods.some((p) => !(p.to > p.from) && hi === anchor + (dayHi - 1) * tpd + p.to * tph - 1)) dayHi -= 1;
        if (dayLo !== dayHi) return {label: bt("dayTo2", {prefix, dayLo, dayHi}), ruler: bt("dayTo", {from: dayLo, to: dayHi})};
        return {label: bt("day", {n: dayLo}), ruler: bt("day", {n: dayLo})};
    }
    if (!loFinite) {
        const r = formatRange(compiled, hi, hi);
        return {label: bt("startUnknownNoLaterThan", {date: compactLevels(idx, r.from, "day")}), ruler: ""};
    }
    if (!hiFinite) {
        const r = formatRange(compiled, lo, lo);
        return {label: bt("after3", {date: compactLevels(idx, r.from, "day")}), ruler: ""};
    }
    const dayPeriod = periodOf(Math.floor(lo / tpd) * tpd);
    if (dayPeriod) {
        const text = compactLevels(idx, formatRange(compiled, lo, lo).from, "day");
        return {label: `${prefix}${text} ${dayPeriod.name}`, ruler: text};
    }
    const r = formatRange(compiled, lo, hi);
    if (r.level === null) {
        // 跨年：整年对整年写年，否则写到月
        const wholeYears = r.from?.month && r.to?.month && compiled.monthIndex(r.from.month.id) === 0 && r.from.day === 1 && compiled.monthIndex(r.to.month.id) === compiled.calendar.months.length - 1 && r.to.day === compiled.calendar.months.at(-1)!.days;
        const level = wholeYears ? "year" : "month";
        const span = (lead: string) => level === "year" ? bt("yearSpan", {prefix: lead, from: r.from?.year ?? "", to: r.to?.year ?? ""}) : bt("dateSpan", {prefix: lead, from: compactLevels(idx, r.from, level), to: compactLevels(idx, r.to, level)});
        return {label: span(prefix), ruler: span("")};
    }
    if (r.level === "year" || r.level === "month") {
        // formatRange 只拆到两端相同的那一级：同一年里跨了几个月时另取两端的月，整年（1 月到 12 月）才写年
        const fromM = compactLevels(idx, formatRange(compiled, lo, lo).from, "month");
        const toM = compactLevels(idx, formatRange(compiled, hi, hi).from, "month");
        const wholeYear = r.level === "year" && fromM.endsWith(".1") && toM.endsWith(`.${compiled.calendar.months.length}`) && formatRange(compiled, lo, lo).from?.day === 1;
        const span = (lead: string) => (wholeYear ? `${lead}${compactLevels(idx, r.from, "year")}` : fromM === toM ? `${lead}${fromM}` : bt("dateSpan", {prefix: lead, from: fromM, to: toM}));
        return {label: span(prefix), ruler: span("")};
    }
    // 同一天：带时段
    const dayText = compactLevels(idx, r.from, "day");
    const period = periodOf(Math.floor(lo / tpd) * tpd);
    return {label: `${prefix}${dayText}${period ? ` ${period.name}` : ""}`, ruler: dayText};
}

/** 按历法拆开的各级写成“2022.12.22”这种短写法（年.月.日；月写序号）。 */
function compactLevels(idx: BeatIndex, levels: {readonly year: number; readonly month?: {readonly id: string}; readonly day?: number} | undefined, level: "year" | "month" | "day"): string {
    if (!levels) return "";
    const year = `${levels.year}`;
    if (level === "year" || !levels.month) return bt("year", {year});
    const month = (idx.compiled.monthIndex(levels.month.id) ?? 0) + 1;
    if (level === "month" || levels.day === undefined) return `${year}.${month}`;
    return `${year}.${month}.${levels.day}`;
}
