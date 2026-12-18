/**
 * 引擎的输入与读取结果（docs/specs/canon/model.md）。整本重算的参照实现（reference.ts）与增量引擎实现同一个
 * `Engine` 接口，差分测试比较两者对同一份输入的全部读取结果，所以这里的结果类型必须是纯数据、可以逐字比较。
 */

import type {ComponentRegistry} from "../components/registry";
import type {ChapterOrder, Rank} from "../core/position";
import type {MainOrder, TellingClass} from "../order/main-order";
import type {Address, Block, Check, Entry, ObjectRef, Decision, Point, ReadPosition, PluginRecord, StoryChange, Suggestion} from "../core/schema";

/** 引擎认的位置：读取位置（按讲述主序换算），或已经换算好的先后上的点（`resolve` 的结果，`core/position.ts` 的 `Rank`）。 */
export type At = ReadPosition | Rank;

/** 位置换算失败：章不在章序里；某一拍之前、之后所指的那一拍没有先后或不在这条线的视图里（model.md 输出 44）。 */
export type PositionFailure = "chapter-not-found" | "position-invalid";

/** 内存里的世界：重放日志得到的五种对象，加上每个对象由哪个版本新建（写入先后，版本冲突与还原用）。 */
export interface WorldData {
    readonly version: number;
    readonly entries: ReadonlyMap<string, Entry>;
    readonly changes: ReadonlyMap<string, StoryChange>;
    readonly checks: ReadonlyMap<string, Check>;
    readonly decisions: ReadonlyMap<string, Decision>;
    readonly suggestions: ReadonlyMap<string, Suggestion>;
    /** 插件记录（model.md 输出 47）：引擎不读，只随世界一起存。 */
    readonly records: ReadonlyMap<string, PluginRecord>;
    readonly createdAt: ReadonlyMap<string, number>;
    /**
     * 线层合成的“带过去的值”事件（canon/worldlines.md 输出 6）：事件 id 到它挂靠的切口变更 id。它们的位置是切口之后（侧 +2），
     * 比切口的“之后”点与挂在那里的核对点都晚；只出现在子线引擎的输入里。
     */
    readonly carryCut?: ReadonlyMap<string, string>;
}

/** 语义档归纳的输入；宿主按它的摘要查归纳缓存（project.md 输出 12）。 */
export interface ReductionInput {
    readonly type: string;
    readonly field: string;
    readonly label: string;
    readonly kind: string;
    readonly unit?: string;
    readonly anchor: string | null;
    readonly events: readonly string[];
}

/** 查归纳缓存；没有返回 undefined。必须是纯函数：同一输入同一次计算里返回同一结果。 */
export type ReductionLookup = (input: ReductionInput) => string | undefined;

export interface EngineInputs {
    readonly world: WorldData;
    readonly order: ChapterOrder;
    readonly registry: ComponentRegistry;
    readonly reductions: ReductionLookup;
}

export type Mode = "actual" | "planned";

/** 一个补丁、一条变更套不上的原因（model.md 输出 7、失败与恢复）。 */
export type ApplyFailure = "entry-missing" | "element-missing" | "type-mismatch" | "unknown-value" | "constraint-violated" | "number-out-of-range" | "invalid-asset-path";

export interface IncompleteMark {
    readonly change: string;
    /** `carried-incomplete`：带过去的值在父线上不完整或在这条线上套不上（canon/worldlines.md 输出 6），`change` 是定义这条线的分叉。 */
    readonly reason: ApplyFailure | "carried-incomplete";
}

export interface FieldState {
    readonly value: unknown;
    /** 显示名与字段 id 不同时才有（components.md 输出 8）。 */
    readonly label?: string;
    readonly incomplete?: IncompleteMark;
    /** 语义档有事件、缓存里没有归纳（model.md 输出 9）。 */
    readonly notReduced?: true;
    /** 带语义档子字段的列表：还没归纳的是哪几个元素（元素的 id），没归纳的只是这几行（components.md 输出 20）。 */
    readonly notReducedElements?: readonly string[];
    /** 未归纳时的起点与之后事件的条数：带来的变化存这一份，不存拼起来的全文（revisions.md 输出 6）。 */
    readonly unreduced?: {readonly anchor: string | null; readonly events: number};
    /** 这个位置之前最近一次对这个地址的核对不符时，正文写的数（输出 11）。 */
    readonly textSays?: number;
    /** 最近一次定下这个字段的那一步（project.md 输出 32）；只在调用方要了的时候由世界服务补上，引擎不给。 */
    readonly changedAt?: ChangedAt;
}

/** 最近一次定下一个字段的值的那一步与它的位置：一条剧情变更（先后键与线），或给语义档起点的核对点（它的点）。 */
export type ChangedAt =
    | {readonly by: "change"; readonly id: string; readonly key: string | null; readonly line?: string}
    | {readonly by: "check"; readonly id: string; readonly place: Point};

export interface NamespaceView {
    readonly type: string;
    readonly version: number;
    /** 版本对不上或类型不在时只读（components.md 输出 11、12）。 */
    readonly readOnly?: "component-version-unsupported" | "component-unknown";
    readonly fields: Readonly<Record<string, FieldState>>;
}

/** 这个位置上还没启用、之后某条变更会启用的命名空间（components.md 输出 6）。 */
export interface UpcomingNamespace {
    readonly namespace: string;
    /** 启用它的那条剧情变更与它的先后键、线。 */
    readonly from: {readonly change: string; readonly key: string; readonly line?: string};
    readonly fields: Readonly<Record<string, unknown>>;
}

export interface EntryView {
    readonly id: string;
    readonly deleted: boolean;
    readonly appeared: boolean;
    readonly name: string;
    readonly aliases: readonly string[];
    readonly summary: string;
    readonly text: readonly Block[];
    readonly namespaces: Readonly<Record<string, NamespaceView>>;
    readonly upcoming: readonly UpcomingNamespace[];
    readonly components: readonly string[];
    /** 去掉过的模块（数据还在，可以加回来，components.md 输出 7）；没有时不写。 */
    readonly removedComponents?: readonly {readonly namespace: string; readonly type: string}[];
}

export interface ChangeOutcome {
    readonly applied: boolean;
    readonly reason?: ApplyFailure;
    /** 套不上时是哪个补丁（下标）。 */
    readonly failedPatch?: number;
}

/** 事件在全序里的位置（先后键加侧与 id，见 `core/position.ts`）。 */
export type EventKey = Rank;

export type OriginStep =
    | {readonly kind: "init"; readonly value: unknown; readonly basis?: unknown}
    /** 剧情变更的一步带那条变更的先后键与线（没有键的合成事件没有 `at`，主线不写 `line`），model.md 输出 37。 */
    | {readonly kind: "patch"; readonly change: string; readonly op: string; readonly result: unknown; readonly basis?: unknown; readonly at?: string; readonly line?: string}
    /** 核对点的一步带它的点（`place`）。 */
    | {readonly kind: "check"; readonly check: string; readonly written: number; readonly result: "ok" | "mismatch" | "skipped" | "anchor"; readonly point: Point}
    | {readonly kind: "reduce"; readonly anchor: string | null; readonly events: readonly string[]; readonly cached: boolean}
    /** 从父线带过来（canon/worldlines.md 输出 6）：只由线层给出，引擎给的是这个合成事件的 `patch` 一步。 */
    | {readonly kind: "carried"; readonly fork: string; readonly line: string; readonly change: string; readonly value: unknown; readonly key: EventKey | null};

/**
 * 来历的一页（project.md 方法表 `origins`、model.md 输出 37）：`steps` 从最近一步往前，跳过 `offset` 步以后最多 `limit` 步；
 * `total` 是初值与归纳以外的步数；初值与归纳两步在页外，没有时为 null。
 */
export interface OriginsPage {
    readonly steps: readonly OriginStep[];
    readonly total: number;
    readonly initial: OriginStep | null;
    readonly reduced: OriginStep | null;
}

export type PendingItem =
    | {readonly kind: "check-mismatch"; readonly check: string; readonly at: Address; readonly computed: number; readonly written: number; readonly suspects: readonly string[]}
    | {readonly kind: "cannot-apply"; readonly root: string; readonly changes: readonly string[]}
    | {readonly kind: "held"; readonly change: string; readonly reason: "conflict" | "unsure"}
    /** 点落空（model.md 输出 45）：核对点的 `place` 或条目的 `appears` 所指的变更没有先后，或不在这条线的视图里。 */
    | {readonly kind: "point-lost"; readonly ref: ObjectRef; readonly reason: "unordered" | "not-in-view"};

/**
 * 一个地址在某一刻的原始状态，带过去的值用（canon/worldlines.md 输出 6）：值（语义档是起点，不是拼起来的文字）、这个地址下面每个
 * 语义档路径在起点之后的事件、是否不完整。
 */
export interface CarrySlot {
    readonly value: unknown;
    readonly events: Readonly<Record<string, readonly string[]>>;
    readonly incomplete: boolean;
}

/** 最近一次定下一个字段的值的那一步（project.md 输出 32）：一条套上了的剧情变更，或给语义档起点的核对点。 */
export type TouchedBy = {readonly kind: "patch"; readonly change: string} | {readonly kind: "check"; readonly check: string};

/** 引擎对外回答的问题；两种实现对同一输入的回答必须逐字相同。位置参数认读取位置或已换算的点（`At`）。 */
export interface Engine {
    /** 读取位置换算成先后上的点（model.md 输出 44）；失败时给原因。 */
    resolve(position: At): Rank | PositionFailure;
    /** 这条线视图里一条讲述的分类（model.md 输出 43）：候选讲述是主序、补叙或预叙，读取位置的讲述是并入或没并入，别的为 undefined。 */
    classify(tellingId: string): TellingClass | undefined;
    /**
     * 这条线视图的讲述主序（model.md 输出 43）：一拍的章、读取位置的换算（不含子线带过去的抬升，那只给读值用）都从它取。随这个引擎实例对应的世界
     * 版本与章序不变，返回的对象只读。
     */
    mainOrder(): MainOrder;
    entry(id: string, position: At, mode: Mode): EntryView | null | PositionFailure;
    origins(address: Address, position: At, mode: Mode): readonly OriginStep[] | PositionFailure;
    /** `origins` 的一页（口径与先后相同）：常出场的数值字段有几千步，界面一次只看一页，不必为一页算出整条。 */
    originsPage(address: Address, position: At, mode: Mode, offset: number, limit: number): OriginsPage | PositionFailure;
    /**
     * 这个位置之前，这个条目的每个字段（键见 `fieldPath`）最近一次是被谁定下的；只由初值给出的字段不在结果里。与来历同一个口径：
     * 整条变更套上了、补丁碰到这个字段（含元素与子字段）就算；精确档的核对点不改值，不算。只看事件、不复制值，所以比取来历便宜得多。
     */
    lastTouched(entry: string, position: At, mode: Mode): Readonly<Record<string, TouchedBy>> | PositionFailure;
    outcome(change: string): ChangeOutcome | undefined;
    /**
     * 一条剧情变更在这个模式的事件序列里的位置，与计算用的先后相同。不是这个模式的成员（设想、待定、已撤销的，实际模式下没记账的）
     * 或没有先后的为 null。插件按它比较两件事的先后。
     */
    eventKey(change: string, mode: Mode): EventKey | null;
    /** 待处理（model.md 输出 16）；按计划模式时核对点、套不上与嫌疑区间都算上没记账的成员。缺省实际模式。 */
    pending(position: At, mode?: Mode): readonly PendingItem[] | PositionFailure;
    /**
     * 某一章涉及的条目（model.md 输出 20）：这条线视图里在这一章有讲述、属于这个模式的成员的剧情变更涉及的条目、参与者与补丁地址，
     * 加上讲述在这一章的核对点的条目。缺省实际模式。
     */
    chapterEntries(chapter: string, mode?: Mode): readonly string[];
    /**
     * 实际模式下，全序不晚于这条变更（含它自己；与它在不在事件序列里无关）的那一刻，这个地址的原始状态。变更不存在或没有
     * 先后键、条目不在（或已删除）时为 null。
     */
    slotAfter(change: string, at: Address): CarrySlot | null;
    /** 实际模式下，同一个全序点上（含这条变更自己）一个地址的来历，含那一刻的归纳步（worldlines 输出 6 的“接着看父线上的来历”）；变更不存在或没有先后键时为 null。 */
    originsAfter(change: string, at: Address): readonly OriginStep[] | null;
}
