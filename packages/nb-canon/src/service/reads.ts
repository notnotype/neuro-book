/**
 * 世界服务的列表读取（docs/specs/canon/project.md 方法表的 `changes`、`tellings`、`presence`、`decisions`）算出完整的结果，
 * 与给插件诊断的只读世界 `CanonReadView`（model.md “诊断的计算”）共用。分页、读取的戳与游标在 service.ts；这里只管
 * “在一份世界与正文快照上算出哪些、按什么先后”。
 *
 * 诊断在一次读取里同步调用：拿到的视图就是这次读取的世界与正文快照，读的过程中不会变。
 */

import {EMPTY_MARK_REGISTRY, markStatus, type MarkRegistry, type MarkType} from "../components/marks";
import {EMPTY_RECORD_REGISTRY} from "../components/records";
import {EMPTY_TAG_REGISTRY} from "../grammar/registry";
import {effectiveFields} from "../components/registry";
import {parsePath} from "../core/address";
import {deepFreeze} from "../core/freeze";
import {DEFAULT_TIME} from "../time/network";
import {answerTime, type TimeAnswer, type TimeQuery} from "../time/queries";
import {compareIds} from "../core/ids";
import {changeRank, compareRanks, defaultPosition, type ChapterOrder, type Rank} from "../core/position";
import type {BinderNode, Check, Address, Decision, Entry, FieldDeclaration, Fork, ObjectRef, Point, PluginRecord, ReadPosition, StoryChange, Telling} from "../core/schema";
import {canonicalJson, stableStringify} from "../core/stable-json";
import type {ChangeOutcome, EntryView, EventKey, Mode, OriginsPage, OriginStep, PositionFailure, WorldData} from "../engine/types";
import {renderEntryForAgent, renderEntryPlain, type PlainOptions} from "../render/entry";
import {aboutMatches} from "../world/decisions";
import {discardedBy} from "../world/certainty";
import {compareOccurrences, readBy, TellingLocator, type Located, type Occurrence, type TellingPosition} from "../world/tellings";
import type {World} from "../world/world";
import {changeLine, effectiveLine, lineTable, MAIN_LINE} from "../lines/table";
import type {LineView} from "../lines/set";
import {isLost, resolvePoint, type PointLost} from "../order/points";
import type {TellingClass} from "../order/main-order";

export interface ChangeFilter {
    readonly chapter?: string;
    readonly entry?: string;
    /**
     * 只列有改动落在这个命名空间下的（project.md 方法表 `changes`）：给了 `entry` 时只算这个条目上的改动，不给时算任何条目上的。
     * 只经参与、`involves` 涉及条目而没改它的变更不列。
     */
    readonly namespace?: string;
    readonly status?: "active" | "held" | "undone";
    readonly nature?: "event" | "narration";
    /** 确定度：定了（`settled`）或设想（`idea`）（project.md 输出 37）。 */
    readonly certainty?: "settled" | "idea";
    /** 已记账与否。 */
    readonly booked?: boolean;
    /** 有没有先后键。 */
    readonly ordered?: boolean;
    /**
     * 讲述：`none` 没有正文或细纲讲述（读取位置的讲述不算，model.md 输出 43）；`unwritten` 有正文或细纲讲述而没写；`written` 写了
     * （至少一条来源是正文的讲述在当前正文里能定位，输出 46）。
     */
    readonly told?: "none" | "unwritten" | "written";
    /** 落选与否（model.md 输出 48）。 */
    readonly discarded?: boolean;
    /** 所在的世界线（canon.worldlines 输出 5）。 */
    readonly placedOn?: string;
    /** 只列这条线视图里的（输出 2、3）。 */
    readonly inView?: string;
    /** 先后的范围：变更 id，按先后键的全序，`after` 不含、`through` 含；两头要是有先后的变更，没有先后的变更不在任何范围里（project.md 输出 37）。 */
    readonly range?: {readonly after?: string; readonly through?: string};
    /** 套没套上按哪条世界线算；缺省当前线（project.md 方法表 `changes`）。 */
    readonly worldline?: string;
    /**
     * 只列先后在这个读取位置之前、这个位置的线视图里的（project.md 输出 31）。不论生效状态；设想只在筛选写了 `certainty` 时列，
     * 没记账的只在按计划模式时列；没有先后的不列。位置的章或线读不到时一条也不列，由调用方先查。
     */
    readonly before?: {readonly position: ReadPosition; readonly mode: Mode};
    /** `desc` 从新到旧；缺省从旧到新。 */
    readonly order?: "asc" | "desc";
}

export interface TellingFilter {
    readonly from?: string;
    readonly to?: string;
    readonly entry?: string;
    readonly effective?: boolean;
    readonly until?: TellingPosition;
    readonly mark?: string;
    /** 候选讲述的“主序、补叙、预叙”按哪条线的视图算；缺省主线（model.md 输出 43）。 */
    readonly line?: string;
}

/**
 * 在场的一段（project.md 方法表 `presence`、model.md 输出 29）：先后上的两点，前一点不含、后一点含。每一点写成章（`from` 是这章的开头、
 * `to` 是这章的末尾，按这条线的讲述主序换算）或先后上的点（初值、某一拍之前、某一拍之后）；不写 `from` 从头，不写 `to` 到尾。
 */
export interface PresenceFilter {
    readonly from?: string | Point;
    readonly to?: string | Point;
    readonly mode?: Mode;
    /** 在哪条线的视图里算；缺省是当前线（project.md 方法表 `presence`）。 */
    readonly line?: string;
}

export interface DecisionFilter {
    readonly status?: Decision["status"];
    readonly about?: ObjectRef | {readonly kind: "chapter"; readonly id: string};
}

/**
 * 一条讲述的提示（model.md 输出 24、26、28、34）：失联、原句出现几次而没给 `nth`、带的标注只读（`mark` 是它在 `marks` 里的下标）；
 * 细纲讲述所在的章不在章序里（`telling-chapter-missing`）；同一章里章里第几与正文先后相反的后一条（`telling-order-mismatch`）。
 */
export interface TellingHint {
    readonly code: "telling-lost" | "duplicate-quote" | "mark-kind-unknown" | "mark-version-unsupported" | "telling-chapter-missing" | "telling-order-mismatch";
    readonly detail: string;
    readonly mark?: number;
}

export interface TellingItem {
    readonly telling: Telling;
    readonly owner: ObjectRef;
    /** 讲述在对象里的位置：`told`，或条目的 `retold["地址"]`。 */
    readonly path: string;
    readonly located: Located;
    /**
     * 这条讲述在这条线视图里的类别（model.md 输出 43）：候选讲述是主序、补叙或预叙，读取位置的讲述是并入主序还是没并入；
     * 其余的讲述（核对点、条目重述、来源不是正文与细纲的）没有这一项。章里第几就是 `telling.order`。
     */
    readonly class?: TellingClass;
    /** 细纲讲述所在的章已不在宿主给的章序里（输出 26）；不参与主序的换算。 */
    readonly chapterMissing?: true;
    readonly hints?: readonly TellingHint[];
}

/** 读取的戳（model.md 输出 36）：世界版本、正文快照的摘要、整份读取输入的摘要。 */
export interface ReadStamp {
    readonly version: number;
    readonly textDigest: string;
    readonly inputDigest: string;
}

/** 读取视图取正文与正文摘要的来源：世界服务给它的正文快照。 */
export interface ChapterTexts {
    text(chapter: string): string | undefined;
    digest(chapter: string): string | null;
}

/**
 * 给插件的只读世界（model.md “诊断的计算”）：同一份读取输入上的条目、剧情变更、讲述、在场与决策，不分页。插件只读它，
 * 不写世界；同一次读取里几个诊断共用一份。插件按 `stamp.inputDigest` 缓存自己算的东西。
 */
export interface CanonReadView {
    readonly version: number;
    readonly stamp: ReadStamp;
    /** 这份视图是哪条世界线的（canon/worldlines.md）。 */
    readonly line: string;
    /** 世界线的树（project 方法表的 `lines`）。 */
    lines(): readonly LineSummary[];
    /**
     * 同一份世界与读取输入上另一条线的视图（同一条线同一个对象）；线不存在或不可建时给 `line-not-found`，不可建的带原因。
     */
    onLine(line: string): CanonReadView | {readonly code: "line-not-found"; readonly reason?: string};
    /** 读取位置的线：位置写了线用写的，不写取那一章讲的线（活页夹，worldlines 输出 12）。 */
    positionLine(position: ReadPosition): string;
    /** 活页夹写的线实际读到的线（worldlines 输出 12、13）：不存在的线按主线。 */
    readingLine(line: string): string;
    /** 章序。 */
    readonly chapters: readonly string[];
    entry(id: string, position: ReadPosition, mode: Mode): EntryView | null | PositionFailure;
    /** 存下来的对象，没有时为 undefined。 */
    object(ref: ObjectRef): unknown;
    /** 存下来的全部条目（含墓碑）。 */
    entries(): readonly Entry[];
    changes(filter?: ChangeFilter): readonly StoryChange[];
    /** 存下来的全部剧情变更，不分线、不排序（判断依赖时要看全书；`changes` 带筛选与排序，一次要扫一遍再排一遍）。 */
    allChanges(): readonly StoryChange[];
    /** 存下来的全部核对点（它们的讲述也算读者读过，比较时点也决定本章涉及的条目）。 */
    allChecks(): readonly Check[];
    tellings(filter?: TellingFilter): readonly TellingItem[];
    presence(person: string, filter?: PresenceFilter): {readonly changes: readonly StoryChange[]; readonly uncast: number} | PositionFailure | "line-not-found";
    decisions(filter?: DecisionFilter): readonly Decision[];
    /** 一个种类的插件记录，按 id 的数值排；`includeDeleted` 不写时不含墓碑（model.md 输出 47）。种类不在或版本不对的记录照给，登记的状态用 `recordStatus` 查。 */
    records(kind: string, includeDeleted?: boolean): readonly PluginRecord[];
    /** 某一章涉及的条目（model.md 输出 20）。 */
    chapterEntries(chapter: string, mode?: Mode): readonly string[];
    /** 这一章活页夹分的段（没有分段时只有章开头那条线一段）：读者读到的正文按段落号落在哪条线上（canon.worldlines 输出 12、13）。 */
    chapterLines(chapter: string): readonly {readonly line: string; readonly from: number}[];
    /** 正文快照里这一章的正文（model.md 输出 20）；取不到时为 undefined。 */
    chapterText(chapter: string): string | undefined;
    /** 这一章正文的摘要；取不到时为 null。按章比“正文变了没有”不用自己再算。 */
    chapterTextDigest(chapter: string): string | null;
    /** 读取输入里登记与历法那一部分的摘要（不含世界、正文与插件数据）：插件判断依赖变没变时用。 */
    declarationsDigest(): string;
    /** 条目在读取位置上给 Agent 的渲染（canon.rendering 输出 7、8）：主文字块的带值写法；线读不到、条目不在时为 null。 */
    render(entry: string, position: ReadPosition, mode: Mode): ReturnType<typeof renderEntryForAgent>;
    /** 纯文字的渲染（canon.rendering 输出 15）：不回写的读者用，每块给出文字、读了谁、写了谁的名字与写不干净的地方；名字可由调用方给。 */
    renderPlain(entry: string, position: ReadPosition, mode: Mode, options?: PlainOptions): ReturnType<typeof renderEntryPlain>;
    /** 一个地址的来历（model.md 输出 15）：每一步是哪条变更、改后的值。列表的地址给出整个列表在每一步之后的值。 */
    origins(address: Address, position: ReadPosition, mode: Mode): readonly OriginStep[] | PositionFailure;
    /** 一条剧情变更这次套没套上；不在实际模式的事件里时为 undefined。 */
    outcome(change: string): ChangeOutcome | undefined;
    /** 一条剧情变更在这个模式的先后里的位置（与计算用的先后相同）；不进这个模式、没有先后的为 null。 */
    eventKey(change: string, mode: Mode): EventKey | null;
    /** 先后上的点（核对点的 `place`、条目的 `appears`）在这条线视图里的位置；所指的变更没有先后或不在视图里时点落空，给原因。 */
    pointKey(point: Point): EventKey | PointLost;
    /**
     * 一个读取位置的先后：键比它小的事件在这个位置之前（初值在一切之前，章首、章末由这一章的讲述换算，某一拍之前、之后在那一拍旁）。
     * 章不在章序里是 `chapter-not-found`，某一拍之前、之后所指的变更没有先后或不在视图里是 `position-invalid`。
     */
    positionKey(position: ReadPosition): EventKey | PositionFailure;
    /** 两个先后的比较。 */
    compareKeys(a: EventKey, b: EventKey): number;
    /** 一个条目在一个命名空间上的字段声明（类型固定的加实例上的）；类型不可用时为 undefined。 */
    fields(entry: string, namespace: string): readonly FieldDeclaration[] | undefined;
    /** 登记的标注种类（引用路径在 `refs`）；没登记时为 undefined。 */
    markType(kind: string): MarkType | undefined;
    /** 时间的查询（canon.time 输出 8），同步；剧情的诊断按需用。 */
    time(query: TimeQuery, mode: Mode): TimeAnswer;
}

/** 一条世界线在线树里的摘要（project 方法表的 `lines`）。 */
export interface LineSummary {
    readonly id: string;
    readonly name: string;
    readonly parent: string;
    /** 定义它的分叉。 */
    readonly fork: string;
    readonly type: Fork["type"];
    readonly who?: string;
    readonly cut: string;
    readonly trigger?: string;
    /** 回溯往回多久、带回去的字段、这条线怎么收（canon/worldlines.md 输入表）；分叉没写的不带。 */
    readonly back?: Fork["back"];
    readonly carry?: Fork["carry"];
    readonly end?: Fork["end"];
    readonly endAt?: string;
    readonly exists: boolean;
    /** 不可建的原因（canon/worldlines.md 输出 18）；可建时为 null。 */
    readonly unbuildable: string | null;
}

export function lineSummaries(world: World): LineSummary[] {
    return [...lineTable(world.data, world.options.order).lines.values()].map((entry) => {
        const {fork} = entry.fork;
        return {id: entry.id, name: fork.name, parent: entry.parent, fork: entry.fork.id, type: fork.type, ...(fork.who === undefined ? {} : {who: fork.who}), cut: fork.cut, ...(fork.trigger === undefined ? {} : {trigger: fork.trigger}), ...(fork.back === undefined ? {} : {back: fork.back}), ...(fork.carry === undefined ? {} : {carry: fork.carry}), ...(fork.end === undefined ? {} : {end: fork.end}), ...(fork.endAt === undefined ? {} : {endAt: fork.endAt}), exists: entry.exists, unbuildable: entry.unbuildable};
    }).sort((a, b) => compareIds(a.id, b.id));
}

/**
 * 一条线上的读取视图。`line` 必须是这份世界上可建的线（调用方先查）；`onLine` 由服务给，按线缓存视图对象。来历里这条线的合成事件
 * （带过去的值）那一步换成 `carried`。
 */
export function createReadView(world: World, locator: TellingLocator, stamp: ReadStamp, texts: ChapterTexts, line: string = MAIN_LINE, onLine: CanonReadView["onLine"] = () => ({code: "line-not-found"})): CanonReadView {
    const order = world.options.order;
    // 视图不拉住线视图与引擎：每次调用再取（LineSet 里有备忘），这样线集淘汰一条线时，缓存着的读取视图不会让它的引擎活下去
    // （worldlines 输出 9 的常驻名额）；被淘汰的线再被读到时重建。
    const lineView = (): LineView => world.line(line)!;
    // 视图本身、章序与戳都冻结：同一个视图对象会交给一份读取输入上的几个插件（服务的 `#readViewOf`），谁改了都会影响别人。
    const view: CanonReadView = {
        version: world.version,
        stamp: deepFreeze(stamp),
        line,
        lines: () => deepFreeze(lineSummaries(world)),
        onLine,
        positionLine: (position) => world.positionLine(position),
        readingLine: (other) => effectiveLine(lineTable(world.data, order), other),
        chapters: deepFreeze([...order.ids]),
        // 引擎算出的结果可能与引擎的快照共用对象：交出去之前深冻结（core/freeze.ts）。存下来的对象在世界表里已经冻过。
        entry: (id, position, mode) => deepFreeze(lineView().engine.entry(id, position, mode)),
        object: (ref) => world.object(ref),
        entries: () => [...world.data.entries.values()],
        // 这张视图是一条线的视图：默认只列这条线看得到的变更与讲述，套没套上与计划进展也按这条线算；要看别的线显式写筛选。
        changes: (filter = {}) => listChanges(world, {inView: line, worldline: line, ...filter}, locator),
        allChanges: () => [...world.data.changes.values()],
        allChecks: () => [...world.data.checks.values()],
        tellings: (filter = {}) => deepFreeze(listTellings(world, locator, {line, ...filter}).filter((item) => tellingInLine(world, line, item))),
        presence: (person, filter = {}) => listPresence(world, person, filter, undefined, line),
        decisions: (filter = {}) => listDecisions(world, filter),
        records: (kind, includeDeleted = false) => listRecords(world.data, kind, includeDeleted),
        chapterEntries: (chapter, mode = "actual") => deepFreeze(lineView().engine.chapterEntries(chapter, mode)),
        chapterLines: (chapter) => {
            const segments = world.options.chapterLines?.get(chapter);
            return deepFreeze(segments === undefined || segments.length === 0 ? [{line: world.positionLine({kind: "chapter", chapter, edge: "start"}), from: 1}] : segments.map((segment) => ({line: segment.line, from: segment.from})));
        },
        chapterText: (chapter) => texts.text(chapter),
        chapterTextDigest: (chapter) => texts.digest(chapter),
        declarationsDigest: () => world.options.digest(canonicalJson(declarationsInput(world))),
        // 与这张视图的别的读取一样按视图的线；位置里显式写了线才用位置的（回溯后那份简报里，主文字与字段值要出自同一条线）。
        render: (entry, position, mode) => deepFreeze(renderEntryForAgent(world, entry, position.line === undefined ? {...position, line} : position, mode)),
        renderPlain: (entry, position, mode, options) => deepFreeze(renderEntryPlain(world, entry, position.line === undefined ? {...position, line} : position, mode, options)),
        origins: (address, position, mode) => {
            const steps = lineView().engine.origins(address, position, mode);
            return deepFreeze(typeof steps === "string" ? steps : carriedSteps(world, line, steps));
        },
        outcome: (change) => deepFreeze(lineView().engine.outcome(change)),
        // 先后每次新算、不与引擎的快照共用对象，不冻结：剧情建知情索引时对每条变更取一次，冻结是这一步最大的开销。
        eventKey: (change, mode) => lineView().engine.eventKey(change, mode),
        pointKey: (point) => resolvePoint(lineView().records.changes, point),
        positionKey: (position) => lineView().engine.resolve(position),
        compareKeys: (a, b) => compareRanks(a, b),
        fields: (entry, namespace) => {
            const data = world.data.entries.get(entry)?.init.data[namespace];
            const type = world.options.registry.byNamespace(namespace);
            return data === undefined || type === undefined || type.id !== data.type ? undefined : deepFreeze(effectiveFields(type, data.declared));
        },
        markType: (kind) => deepFreeze((world.options.marks ?? EMPTY_MARK_REGISTRY).byKind(kind)),
        time: (query, mode) => deepFreeze(answerTime(world.time(mode, line), world.options.time ?? DEFAULT_TIME, world.data, query)),
    };
    return Object.freeze(view);
}

/** 来历里这条线的合成事件（从父线带过去的值）那一步换成 `carried`（worldlines 输出 6）；别的步原样。 */
function carriedSteps(world: World, line: string, steps: readonly OriginStep[]): OriginStep[] {
    const view = world.line(line)!;
    return steps.map((step) => {
        if (step.kind !== "patch" || !view.synthetic.has(step.change)) return step;
        const definer = [...lineTable(world.data, world.options.order).lines.values()].find((entry) => entry.fork.id === step.change)!;
        const {fork} = definer.fork;
        return {kind: "carried", fork: step.change, line: definer.parent, change: fork.trigger ?? fork.cut, value: step.result, key: view.engine.eventKey(step.change, "actual")};
    });
}

/**
 * 一条线上一个地址的来历的一页（服务的 `origins`）：引擎只为这一页取值，`carried` 与冻结也只做这一页。`line` 必须是这份世界上
 * 可建的线。
 */
export function originsPageOn(world: World, line: string, address: Address, position: ReadPosition, mode: Mode, offset: number, limit: number): OriginsPage | PositionFailure {
    const page = world.line(line)!.engine.originsPage(address, position, mode, offset, limit);
    // 初值与归纳两步不是补丁，`carried` 不换它们。
    return deepFreeze(typeof page === "string" ? page : {...page, steps: carriedSteps(world, line, page.steps)});
}

/**
 * 不经世界服务，由一份世界与一张正文表建只读视图（测试与别的宿主用）：讲述按这张表定位，戳按世界的摘要函数算，
 * 算法同世界服务（model.md 输出 36；插件的数据版本、历法与模糊词表都当作没有）。
 */
export function createWorldReadView(world: World, texts: ReadonlyMap<string, string>): CanonReadView {
    const order = world.options.order;
    const digestOf = (chapter: string) => (texts.has(chapter) ? world.options.digest(texts.get(chapter)!) : null);
    const stamp = readStampOf(world, digestOf, []);
    const locator = new TellingLocator((chapter) => texts.get(chapter), () => order);
    const chapterTexts: ChapterTexts = {text: (chapter) => texts.get(chapter), digest: digestOf};
    // 各条线的视图按线缓存，`onLine` 与世界服务给的同一规矩：线要在这个模式下存在、且可建。
    const views = new Map<string, CanonReadView>();
    const viewOn = (line: string): CanonReadView => {
        let view = views.get(line);
        if (view === undefined) {
            view = createReadView(world, locator, stamp, chapterTexts, line, onLine);
            views.set(line, view);
        }
        return view;
    };
    const onLine: CanonReadView["onLine"] = (other) => {
        const entry = lineTable(world.data, order).lines.get(other);
        if (other !== MAIN_LINE && (entry === undefined || !entry.exists)) return {code: "line-not-found"};
        if (entry?.unbuildable !== null && entry !== undefined) return {code: "line-not-found", reason: entry.unbuildable};
        return viewOn(other);
    };
    return viewOn(MAIN_LINE);
}

/**
 * 读取的戳（model.md 输出 36）：正文快照的摘要是按章序排的 `[[章 id, 正文的摘要或 null]]` 的规范 JSON 的摘要；读取输入的
 * 摘要覆盖世界版本、章序与各章讲的线、正文快照、三张登记的版本表、插件的数据版本、历法与模糊词表（后两样随阶段 C）、登记的标签。
 */
export function readStampOf(world: World, chapterDigest: (chapter: string) => string | null, pluginData: readonly (readonly [string, string])[], groups?: readonly BinderNode[]): ReadStamp {
    const ids = world.options.order.ids;
    const digest = world.options.digest;
    const textDigest = digest(canonicalJson(ids.map((id) => [id, chapterDigest(id)])));
    const hasGroups = groups !== undefined && groups.some((node) => node.kind === "group");
    const inputDigest = digest(canonicalJson({
        version: world.version,
        // 章讲的线：没写的章是 "main"，写了的按段给 `[[起讲的段号, 线], …]`（model.md 输出 36）。
        chapters: ids.map((id) => {
            const segments = world.options.chapterLines?.get(id);
            return [id, segments === undefined || segments.length === 0 ? "main" : segments.map((segment) => [segment.from, segment.line])];
        }),
        ...(hasGroups ? {groups: digest(canonicalJson(groups))} : {}),
        text: textDigest,
        pluginData: [...pluginData].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0)).map(([plugin, version]) => [plugin, version]),
        ...declarationsInput(world),
    }));
    return Object.freeze({version: world.version, textDigest, inputDigest});
}

/** 读取输入里登记与历法那一部分（model.md 输出 36）。 */
function declarationsInput(world: World) {
    const digest = world.options.digest;
    const time = world.options.time ?? DEFAULT_TIME;
    return {
        registry: {
            components: world.options.registry.versions.map(([id, version]) => [id, version]),
            // 没存版式的模块按类型此刻的默认版式画：默认版式变了，同一份世界的读取结果跟着变（t08）。
            layouts: world.options.registry.layouts.map(([id, layout]) => [id, digest(layout)]),
            marks: (world.options.marks ?? EMPTY_MARK_REGISTRY).versions.map(([id, version]) => [id, version]),
            records: (world.options.records ?? EMPTY_RECORD_REGISTRY).versions.map(([id, version]) => [id, version]),
            diagnostics: [...(world.options.diagnostics?.versions ?? [])].map(([id, version]) => [id, version]),
        },
        // 历法与词表按内容取摘要：作者改了历法没加版本号，缓存与游标照样作废。没给时用内置的那一份。
        // 第 1 天（canon.time 输出 20）算历法的一部分：换了它，“第 N 天”的读法与写法就变了。没有第 1 天时摘要与只有历法时相同。
        calendar: digest(canonicalJson(time.dayOne === undefined ? time.calendar : {calendar: time.calendar, dayOne: time.dayOne})),
        fuzzy: digest(canonicalJson(time.fuzzy)),
        // 登记的标签没有版本号，按登记表的摘要（tags.md 输出 4，含属性的先后）再取一次摘要，免得整份声明进每一次读取的摘要输入。
        tags: digest((world.options.tags ?? EMPTY_TAG_REGISTRY).digest),
    };
}

/** 一个种类的插件记录，按 id 的数值排（project.md 方法表 `records`）。 */
export function listRecords(data: Pick<WorldData, "records">, kind: string, includeDeleted: boolean): PluginRecord[] {
    return [...data.records.values()].filter((record) => record.kind === kind && (includeDeleted || record.deleted !== true)).sort((a, b) => compareIds(a.id, b.id));
}

/**
 * 列表的一页（project.md 输出 19）：游标是“读取输入的摘要:读取参数的摘要:偏移”，读取输入变了、或者拿着游标换了方法与筛选，
 * 得到 `cursor-stale`。`params` 是方法名与影响结果的参数（条数不算）。canon 与插件的列表共用它。
 */
export function pageOf<T>(stamp: ReadStamp, items: readonly T[], cursor: string | undefined, limit: number, params: {readonly method: string} & Readonly<Record<string, unknown>>, digest: (text: string) => string): {readonly items: readonly T[]; readonly next?: string} | "cursor-stale" {
    const paging = cursorPaging(stamp, cursor, params, digest);
    if (paging === "cursor-stale") return paging;
    const next = paging.next(limit, items.length);
    return {items: items.slice(paging.offset, paging.offset + limit), ...(next === undefined ? {} : {next})};
}

/**
 * `pageOf` 的两步，给不先列出全部的列表用（来历按页算）：由游标得到偏移（同样的作废规则），再按这一页的条数与总数给下一页的游标
 * （没有下一页时为 undefined）。
 */
export function cursorPaging(stamp: ReadStamp, cursor: string | undefined, params: {readonly method: string} & Readonly<Record<string, unknown>>, digest: (text: string) => string): {readonly offset: number; readonly next: (limit: number, total: number) => string | undefined} | "cursor-stale" {
    const query = digest(stableStringify(params));
    let offset = 0;
    if (cursor !== undefined) {
        const [input, bound, at, ...rest] = cursor.split(":");
        if (input !== stamp.inputDigest || bound !== query || rest.length > 0 || at === undefined || !/^\d+$/u.test(at)) return "cursor-stale";
        offset = Number(at);
    }
    return {offset, next: (limit, total) => (offset + limit < total ? `${stamp.inputDigest}:${query}:${String(offset + limit)}` : undefined)};
}

/** 剧情变更涉及这个条目：在 `involves` 里、是参与者（本体或马甲）、或补丁改到它（列表按条目筛时用）。 */
export function concerns(change: StoryChange, entry: string): boolean {
    return change.involves.includes(entry) || (change.cast ?? []).some((member) => member.who === entry || member.as === entry) || change.patches.some((patch) => patch.at.entry === entry);
}

/** 按先后键排（同一个键按 id）；没有先后键的排在最后，按 id。 */
function sortByOrder(changes: StoryChange[]): void {
    changes.sort((a, b) => {
        if (a.at === undefined || b.at === undefined) return a.at === b.at ? compareIds(a.id, b.id) : a.at === undefined ? 1 : -1;
        return a.at < b.at ? -1 : a.at > b.at ? 1 : compareIds(a.id, b.id);
    });
}

/**
 * 剧情变更（方法表 `changes`）：`entry` 筛涉及它的；`nature` 筛性质（没写的是 `event`）。按先后键排，没有先后的排在最后。
 */
export function listChanges(world: World, filter: ChangeFilter, locator: TellingLocator): StoryChange[] {
    const bounds = rangeBounds(world, filter.range);
    const before = filter.before === undefined ? undefined : beforeFilter(world, filter.before, filter.certainty !== undefined);
    const table = lineTable(world.data, world.options.order);
    // 按条目筛时从这个条目的、已按安放排好的那一组起筛（条目页的情节分页每次发布后都要读，全书有上万条），筛完仍是有序的；
    // 不按条目筛的照旧先筛后排：按章筛这类窄查询只排筛出来的几条。
    const candidates = filter.entry === undefined ? world.data.changes.values() : changesOfEntry(world, filter.entry);
    const matching = [...candidates].filter((change) =>
        (before === undefined || before(change)) &&
        (filter.placedOn === undefined || changeLine(change) === filter.placedOn) &&
        (filter.inView === undefined || table.visible(filter.inView, change.id)) &&
        (bounds === undefined || bounds(change)) &&
        (filter.chapter === undefined || change.told.some((telling) => telling.chapter === filter.chapter)) &&
        (filter.namespace === undefined || touchesNamespace(change, filter.namespace, filter.entry)) &&
        (filter.status === undefined || change.status === filter.status) &&
        (filter.nature === undefined || (change.nature ?? "event") === filter.nature) &&
        (filter.certainty === undefined || (change.certainty ?? "settled") === filter.certainty) &&
        (filter.booked === undefined || (change.booked === true) === filter.booked) &&
        (filter.ordered === undefined || (change.at !== undefined) === filter.ordered) &&
        (filter.told === undefined || toldState(change, locator) === filter.told) &&
        (filter.discarded === undefined || (discardedBy(world.data.decisions, change.id) !== undefined) === filter.discarded),
    );
    if (filter.entry === undefined) sortByOrder(matching);
    if (filter.order === "desc") matching.reverse();
    return matching;
}

/** `told` 筛选的口径：只看来源是正文或细纲的讲述；写了是至少一条正文讲述在当前正文里能定位。 */
function toldState(change: StoryChange, locator: TellingLocator): "none" | "unwritten" | "written" {
    if (isWritten(change, locator)) return "written";
    return change.told.some((telling) => telling.source === "chapter" || telling.source === "outline") ? "unwritten" : "none";
}

/** 写了（model.md 输出 46）：至少一条来源是正文的讲述在当前正文里能定位。 */
export function isWritten(change: StoryChange, locator: TellingLocator): boolean {
    return change.told.some((telling) => telling.source === "chapter" && locator.locate(telling).kind === "found");
}

/** `range` 筛选：两头是有先后键的变更，按键比；两头写了而对不上有先后的变更时一条也不在范围里。 */
function rangeBounds(world: World, range: ChangeFilter["range"]): ((change: StoryChange) => boolean) | undefined {
    if (range === undefined || (range.after === undefined && range.through === undefined)) return undefined;
    const keyOf = (id: string | undefined) => (id === undefined ? undefined : world.data.changes.get(id)?.at ?? null);
    const after = keyOf(range.after);
    const through = keyOf(range.through);
    if (after === null || through === null) return () => false;
    return (change) => change.at !== undefined && (after === undefined || change.at > after) && (through === undefined || change.at <= through);
}

/** `namespace` 筛选（见 `ChangeFilter.namespace`）：变更里有一处改动落在这个命名空间下（给了条目时只看这个条目上的改动）。 */
function touchesNamespace(change: StoryChange, namespace: string, entry: string | undefined): boolean {
    return change.patches.some((patch) => {
        if (entry !== undefined && patch.at.entry !== entry) return false;
        const parsed = parsePath(patch.at.path);
        return parsed?.root === "namespace" && parsed.namespace === namespace;
    });
}

/** 每条剧情变更涉及的条目（`concerns` 的口径），按变更对象缓存：发布时没改的变更沿用同一个对象，跨版本有效。 */
const concernedByChange = new WeakMap<StoryChange, readonly string[]>();

function concernedEntries(change: StoryChange): readonly string[] {
    let entries = concernedByChange.get(change);
    if (entries === undefined) {
        const cast = (change.cast ?? []).flatMap((member) => [member.who, member.as]).filter((id) => id !== undefined);
        entries = [...new Set([...change.involves, ...cast, ...change.patches.map((patch) => patch.at.entry)])];
        concernedByChange.set(change, entries);
    }
    return entries;
}

/**
 * 每个条目涉及的剧情变更，按安放的先后排好（同 `sortByOrder`）。按世界数据与章序缓存（世界每前进一个版本就是一份新的数据，
 * 章序调整换一个章序对象），分组一次建好，每个条目的那一组第一次用到时才排。调用方不得改返回的数组。
 */
const entryChanges = new WeakMap<WorldData, WeakMap<ChapterOrder, {readonly grouped: Map<string, StoryChange[]>; readonly sorted: Set<string>}>>();
const NO_CHANGES: readonly StoryChange[] = Object.freeze([]);

function changesOfEntry(world: World, entry: string): readonly StoryChange[] {
    const order = world.options.order;
    let byOrder = entryChanges.get(world.data);
    if (byOrder === undefined) entryChanges.set(world.data, (byOrder = new WeakMap()));
    let index = byOrder.get(order);
    if (index === undefined) {
        const grouped = new Map<string, StoryChange[]>();
        for (const change of world.data.changes.values()) {
            for (const id of concernedEntries(change)) {
                const list = grouped.get(id);
                if (list === undefined) grouped.set(id, [change]);
                else list.push(change);
            }
        }
        byOrder.set(order, (index = {grouped, sorted: new Set()}));
    }
    // 没有涉及它的变更（条目不存在、或从没被提到）：不为查询串留键，否则任意的 id 都会在这一版里常驻。
    const list = index.grouped.get(entry);
    if (list === undefined) return NO_CHANGES;
    // 这一组只在这里用：第一次用到时原地排序，不另留一份副本。
    if (!index.sorted.has(entry)) {
        sortByOrder(list);
        index.sorted.add(entry);
    }
    return list;
}

/** `before` 筛选（见 `ChangeFilter.before`）：返回“这条变更的先后在这个位置之前、在这条线视图里”的判断。 */
function beforeFilter(world: World, before: NonNullable<ChangeFilter["before"]>, withIdeas: boolean): (change: StoryChange) => boolean {
    const view = world.lineAt(before.position);
    const at = view?.engine.resolve(before.position);
    if (view === undefined || at === undefined || typeof at === "string") return () => false;
    const visible = view.records.changes;
    return (change) => {
        if (change.at === undefined || (change.certainty === "idea" && !withIdeas) || visible.get(change.id) === undefined) return false;
        if (change.certainty !== "idea" && before.mode !== "planned" && change.booked !== true) return false;
        return compareRanks(changeRank(change.id, change.at), at) < 0;
    };
}

/**
 * 讲述（model.md 输出 24 到 27）：每条带所在的对象、发生点或失联的原因。生效的按读的先后排（章序、段、段内偏移、讲述 id），
 * 其余排在后面（按对象、讲述 id）。`until` 只留在这个讲述位置读过的；`effective` 筛生效与否；`entry` 筛这个条目自己的、
 * 涉及它的剧情变更的、核对它的；`mark` 筛带这个种类标注的。
 */
export function listTellings(world: World, locator: TellingLocator, filter: TellingFilter): TellingItem[] {
    const order = world.options.order;
    const marks = world.options.marks ?? EMPTY_MARK_REGISTRY;
    const inRange = (chapter: string | undefined) => {
        if (filter.from === undefined && filter.to === undefined) return true;
        const index = chapter === undefined ? undefined : order.index(chapter);
        if (index === undefined) return false;
        return (filter.from === undefined || index >= (order.index(filter.from) ?? Infinity)) && (filter.to === undefined || index <= (order.index(filter.to) ?? -Infinity));
    };
    const classify = world.line(filter.line ?? MAIN_LINE)?.engine.classify;
    const mismatched = orderMismatches(world, locator);
    const items: TellingItem[] = [];
    const collect = (owner: ObjectRef, path: string, tellings: readonly Telling[], matches: boolean) => {
        if (filter.entry !== undefined && !matches) return;
        for (const telling of tellings) {
            if (!inRange(telling.chapter)) continue;
            if (filter.mark !== undefined && !(telling.marks ?? []).some((mark) => mark.kind === filter.mark)) continue;
            const located = locator.locate(telling);
            if (filter.effective !== undefined && filter.effective !== (located.kind === "found")) continue;
            if (filter.until !== undefined && (located.kind !== "found" || !readBy(order, located.occurrence, filter.until))) continue;
            const chapterMissing = owner.kind === "change" && telling.source === "outline" && telling.edge === undefined && telling.chapter !== undefined && order.index(telling.chapter) === undefined;
            const hints = tellingHints(marks, telling, located);
            if (chapterMissing) hints.push({code: "telling-chapter-missing", detail: telling.chapter!});
            if (mismatched.has(telling.id)) hints.push({code: "telling-order-mismatch", detail: telling.chapter!});
            const tellingClass = owner.kind === "change" ? classify?.(telling.id) : undefined;
            items.push({telling, owner, path, located, ...(tellingClass === undefined ? {} : {class: tellingClass}), ...(chapterMissing ? {chapterMissing: true as const} : {}), ...(hints.length === 0 ? {} : {hints})});
        }
    };
    for (const change of world.data.changes.values()) collect({kind: "change", id: change.id}, "told", change.told, filter.entry === undefined || concerns(change, filter.entry));
    for (const check of world.data.checks.values()) collect({kind: "check", id: check.id}, "told", [check.told], filter.entry === undefined || check.at.entry === filter.entry);
    for (const entry of world.data.entries.values()) for (const [address, tellings] of Object.entries(entry.retold ?? {})) collect({kind: "entry", id: entry.id}, `retold[${JSON.stringify(address)}]`, tellings, filter.entry === undefined || entry.id === filter.entry);
    items.sort((a, b) => {
        if (a.located.kind === "found" && b.located.kind === "found") return compareOccurrences(order, a.located.occurrence, b.located.occurrence) || compareIds(a.telling.id, b.telling.id);
        if (a.located.kind === "found") return -1;
        if (b.located.kind === "found") return 1;
        return a.owner.kind.localeCompare(b.owner.kind) || compareIds(a.owner.id, b.owner.id) || compareIds(a.telling.id, b.telling.id);
    });
    return items;
}

/**
 * 同一章里能定位的正文讲述，章里第几（`order`，再按讲述 id）的先后与发生点的先后相反时，给后一条（model.md 输出 26）：
 * 后一条的发生点在它前面某条的发生点之前。不看筛选与线，只看写下的讲述；不自动改章里第几。
 */
function orderMismatches(world: World, locator: TellingLocator): ReadonlySet<string> {
    const byChapter = new Map<string, {telling: Telling; occurrence: Occurrence}[]>();
    for (const change of world.data.changes.values()) {
        for (const telling of change.told) {
            if (telling.source !== "chapter" || telling.order === undefined || telling.chapter === undefined) continue;
            const located = locator.locate(telling);
            if (located.kind !== "found") continue;
            const list = byChapter.get(telling.chapter) ?? [];
            list.push({telling, occurrence: located.occurrence});
            byChapter.set(telling.chapter, list);
        }
    }
    const order = world.options.order;
    const mismatched = new Set<string>();
    for (const list of byChapter.values()) {
        list.sort((a, b) => a.telling.order! - b.telling.order! || compareIds(a.telling.id, b.telling.id));
        let latest: Occurrence | undefined;
        for (const {telling, occurrence} of list) {
            if (latest !== undefined && compareOccurrences(order, occurrence, latest) < 0) mismatched.add(telling.id);
            else latest = occurrence;
        }
    }
    return mismatched;
}

function tellingHints(marks: MarkRegistry, telling: Telling, located: Located): TellingHint[] {
    const hints: TellingHint[] = [];
    if (located.kind === "lost") hints.push({code: "telling-lost", detail: located.reason});
    if (located.kind === "found" && located.count > 1 && telling.nth === undefined) hints.push({code: "duplicate-quote", detail: `${String(located.count)} occurrences`});
    for (const [index, mark] of (telling.marks ?? []).entries()) {
        const code = markStatus(marks, mark);
        if (code !== null) hints.push({code, detail: mark.kind, mark: index});
    }
    return hints;
}

/**
 * 某人在场的剧情变更（model.md 输出 29）：`from`、`to` 是章的范围（含两头；不写 `from` 时从头，不写 `to` 时到尾），换成先后上的两点：
 * 前一点是 `from` 的开头、后一点是 `to` 的末尾，变更先后在 [前一点, 后一点) 里的算在这一段里（前一点不含、后一点含，输出 44 的取法），
 * 没有先后的不算。实际模式取已记账、生效、套上的变更；按计划模式再加上定了而没记账的。参与者里 `who` 或 `as` 是他、
 * `role` 为 `present` 的算在场；没记参与者的变更不算，只计数（`uncast`）。
 */
export function listPresence(world: World, person: string, filter: PresenceFilter, until?: ReadPosition, line: string = filter.line ?? MAIN_LINE): {readonly changes: StoryChange[]; readonly uncast: number} | PositionFailure | "line-not-found" {
    const order = world.options.order;
    for (const end of [filter.from, filter.to]) if (typeof end === "string" && order.index(end) === undefined) return "chapter-not-found";
    // `until`（带视图令牌时是上限）：只算先后在它之前的；没给时不设上限。
    const lineView = world.line(line);
    if (lineView === undefined) return "line-not-found";
    const {records, engine} = lineView;
    const bound = until === undefined ? null : engine.resolve(until);
    if (typeof bound === "string") return bound;
    // 点写在这条线上：不写线的“某一拍之前、之后”取那一拍所在的线，不在这条线的视图里时换算失败（`position-invalid`）。
    const at = (end: string | Point, edge: "start" | "end"): ReadPosition => (typeof end === "string" ? {kind: "chapter", chapter: end, edge, line} : {...end, line: end.line ?? (end.kind === "initial" ? line : undefined)});
    const lower = filter.from === undefined ? null : engine.resolve(at(filter.from, "start"));
    if (typeof lower === "string") return lower;
    const upper = filter.to === undefined ? null : engine.resolve(at(filter.to, "end"));
    if (typeof upper === "string") return upper;
    const inRange = (change: StoryChange) => {
        if (change.at === undefined) return false;
        const rank = changeRank(change.id, change.at);
        if (bound !== null && compareRanks(rank, bound) >= 0) return false;
        if (lower !== null && compareRanks(rank, lower) < 0) return false;
        return upper === null || compareRanks(rank, upper) < 0;
    };
    const counted: StoryChange[] = [];
    for (const change of records.changes.values()) {
        if (change.status !== "active" || change.certainty === "idea" || !inRange(change)) continue;
        if (filter.mode !== "planned" && change.booked !== true) continue;
        if (change.patches.length === 0 || engine.outcome(change.id)?.applied === true) counted.push(change);
    }
    const present = counted.filter((change) => (change.cast ?? []).some((member) => member.role === "present" && (member.who === person || member.as === person)));
    sortByOrder(present);
    return {changes: present, uncast: counted.filter((change) => change.cast === undefined).length};
}

/** 决策，按 id：状态与挂的对象筛选。 */
export function listDecisions(world: World, filter: DecisionFilter): Decision[] {
    return [...world.data.decisions.values()]
        .filter((item) => filter.status === undefined || item.status === filter.status)
        .filter((item) => filter.about === undefined || item.about.some((about) => aboutMatches(about, filter.about!)))
        .sort((a, b) => compareIds(a.id, b.id));
}

/** 一条前因对这条变更是哪一类（model.md 输出 39）：普通、跨世界线（在祖先线上）、够不着（在子孙线或旁支线上，或已不存在）。 */
export type CauseKind = "ordinary" | "cross-line" | "unreachable";

export interface ChangeItem {
    readonly change: StoryChange;
    readonly outcome: ChangeOutcome | null;
    readonly placedOn: string;
    /**
     * 一拍的章：这条变更在 `worldline` 那条线的讲述主序（含并入的读取位置讲述）上第一次讲到的那一章的 id（model.md 输出 43）；主序上没讲过
     * （没讲述、只有补叙或预叙、章不在章序里）、不在这条线视图里时没有这一项。受限视图里讲到的章晚于上限时也不带，不泄露上限之后的章。
     */
    readonly chapter?: string;
    /** 写了：至少一条来源是正文的讲述在当前正文里能定位（model.md 输出 46）；不存，不决定模式的成员。 */
    readonly written: boolean;
    /** 落选的备选：所属决策与组（输出 48）。 */
    readonly discarded?: {readonly decision: string; readonly group: string};
    /** `causedBy` 里每一项的分类，下标对应；没有前因时没有这一项。 */
    readonly causes?: readonly {readonly change: string; readonly kind: CauseKind}[];
}

/**
 * `changes` 每条带的“这次套没套上”与安放的线：套没套上按 `worldline` 那条线算，不在它视图里的为 null（worldlines 输出 2、project.md 方法表）；
 * 另带写没写、落选与前因的分类（确定度与已记账在 `change` 上）。`chapterVisible` 给了时一拍的章只在它认可时才带（受限视图）；`discarded: false` 时不带落选：受限视图读不到决策，不能泄露决策 id。
 */
export function changeItem(world: World, change: StoryChange, worldline: string, locator: TellingLocator, options: {readonly discarded?: boolean; readonly chapterVisible?: (chapter: string) => boolean} = {}): ChangeItem {
    const view = lineTable(world.data, world.options.order).visible(worldline, change.id) ? world.line(worldline) : undefined;
    const told = view?.engine.mainOrder().chapterOf(change.id);
    const chapter = told !== undefined && (options.chapterVisible === undefined || options.chapterVisible(told)) ? told : undefined;
    const written = isWritten(change, locator);
    const discarded = options.discarded === false ? undefined : discardedBy(world.data.decisions, change.id);
    const causes = classifyCauses(world, change);
    return {
        change,
        outcome: view?.engine.outcome(change.id) ?? null,
        placedOn: changeLine(change),
        ...(chapter === undefined ? {} : {chapter}),
        written,
        ...(discarded === undefined ? {} : {discarded}),
        ...(causes.length === 0 ? {} : {causes}),
    };
}

/** 前因在后果所在那条线的视图里是普通前因；不在视图里而在它的某条祖先线上是跨世界线的；在子孙线或旁支线上（或已不存在）是够不着的。按当前的线树算，不存。 */
function classifyCauses(world: World, change: StoryChange): {change: string; kind: CauseKind}[] {
    const causes = change.causedBy ?? [];
    if (causes.length === 0) return [];
    const table = lineTable(world.data, world.options.order);
    const line = changeLine(change);
    return causes.map((cause) => {
        const target = world.data.changes.get(cause.change);
        if (target === undefined) return {change: cause.change, kind: "unreachable" as const};
        const causeLine = changeLine(target);
        if (causeLine === line || table.visible(line, cause.change)) return {change: cause.change, kind: "ordinary" as const};
        return {change: cause.change, kind: table.ancestors(line).includes(causeLine) ? ("cross-line" as const) : ("unreachable" as const)};
    });
}

/** 一条讲述的属主在这条线的视图里吗：变更与核对点按线表的成员规则；条目的重述是条目共用的，各条线都有。 */
export function tellingInLine(world: World, line: string, item: TellingItem): boolean {
    if (item.owner.kind === "entry") return true;
    return lineTable(world.data, world.options.order).visible(line, item.owner.id);
}
