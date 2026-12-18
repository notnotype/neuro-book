/**
 * 伏笔（docs/specs/plot/foreshadowing.md 输出 1 到 8）：节点、计划的节点、阶段、检查与账本。只读世界引擎的只读视图，
 * 不存东西。读者那一边按活页夹正文算（讲述的发生点），不分线；计划的节点按世界线视图上没写的讲述算。
 *
 * - 节点：生效的正文讲述上的 `node` 标注；悬念的答案知识点上的 `reveal` 也算这个悬念的节点（暗示算呼应，明说算回收）。
 * - 计划的节点：这条线视图里定了、生效的拍上，没写进正文的讲述（细纲讲述或失联的正文讲述，不含读取位置的讲述）上的 `node` 标注，
 *   按这条讲述所在的章计。细纲讲述转正文时 id 与标注不变，节点跟着成为生效节点，不再有兑现继承与 `nodeWithoutTelling`。
 */

import type {CanonReadView, DiagnosticCompute, Finding, Mark, Mode, Occurrence, ReadPosition, StoryChange, TellingItem, TellingPosition} from "@notnotype/nb-canon/schema";

import {ENTRY_TYPES, FS_DIAGNOSTIC_IDS, MARK_IDS} from "../shared/declarations";
import {allTellings, chapterOfPosition, effectiveTellings, effectiveTellingsByChapter, findingAtOf, isPositionFailure, isStoryTelling, positionKeyOf} from "./change-index";
import {countedChanges, toldSegments} from "./knowledge";
import {perViewCache} from "./view-cache";

export type Role = "plant" | "echo" | "mislead" | "partial" | "payoff";
export type Stage = "unplanted" | "planted" | "echoing" | "partial" | "paidOff";

export interface ForeshadowNodeTarget {
    readonly ownerKind: "change" | "entry";
    readonly ownerId: string;
    readonly tellingId: string;
    readonly markIndex: number;
}

export interface ForeshadowNode {
    readonly foreshadow: string;
    readonly role: Role;
    readonly note?: string;
    readonly telling: string;
    readonly ownerKind: "change" | "entry";
    readonly ownerId: string;
    readonly markIndex: number;
    /** 派生节点（`reveal`）指向源标注的可写定位；直接 `node` 节点为自身定位。 */
    readonly editableTarget: ForeshadowNodeTarget;
    readonly occurrence: Occurrence;
    /** `node`：正文讲述上的节点标注；`reveal`：悬念答案上的揭示。 */
    readonly source: "node" | "reveal";
}

export interface PlannedNode {
    readonly foreshadow: string;
    readonly role: Role;
    readonly note?: string;
    /** 所属那一拍的 id。 */
    readonly plan: string;
    readonly chapter: string;
    readonly telling: string;
    readonly markIndex: number;
}

export interface ForeshadowRelated {
    readonly id: string;
    readonly note: string | null;
}

export interface ForeshadowEntry {
    readonly id: string;
    readonly name: string;
    readonly kind: string | null;
    readonly importance: string | null;
    readonly intent: string | null;
    readonly answer: string | null;
    readonly objects: readonly string[];
    readonly related: readonly ForeshadowRelated[];
    readonly interval: number | null;
}

const STAGE_OF: Readonly<Record<Role, {readonly stage: Stage; readonly level: number}>> = {
    plant: {stage: "planted", level: 1},
    echo: {stage: "echoing", level: 2},
    mislead: {stage: "echoing", level: 2},
    partial: {stage: "partial", level: 3},
    payoff: {stage: "paidOff", level: 4},
};

/** 没设参考间隔时按重要程度的缺省（章数；用样本书量过以后再定，foreshadowing.md 输出 7）。 */
const DEFAULT_INTERVAL: Readonly<Record<string, number>> = {main: 30, side: 20, minor: 10};

interface IndexedNodeMark {
    readonly markIndex: number;
    readonly mark: Mark & {foreshadow: string; role: Role; note?: string};
}

const indexedNodeMarks = (marks: readonly Mark[] | undefined): readonly IndexedNodeMark[] =>
    (marks ?? []).flatMap((mark, markIndex) =>
        mark.kind === MARK_IDS.node && mark.version === 1 && typeof mark.foreshadow === "string" && typeof mark.role === "string"
            ? [{markIndex, mark: mark as Mark & {foreshadow: string; role: Role; note?: string}}]
            : [],
    );

interface RawTellings {
    /** 带节点或揭示标注的生效讲述（整本书的讲述里只有一小部分带标注）。 */
    readonly marked: readonly {readonly item: TellingItem; readonly occurrence: Occurrence; readonly nodeMarks: readonly IndexedNodeMark[]; readonly revealMarks: readonly {readonly markIndex: number; readonly point: string; readonly mode: "hint" | "explicit"}[]}[];
    /** 没写进正文的讲述（细纲或失联的正文讲述）上的节点：所属拍定了、生效、非落选。 */
    readonly planned: readonly PlannedNode[];
}

const rawCache = perViewCache<RawTellings>();
/**
 * 与读取位置无关的部分，一张视图算一次：生效节点、揭示与计划节点。与位置有关的只有伏笔条目自己的字段（意图、答案、物件）。
 */
function rawTellings(view: CanonReadView): RawTellings {
    return rawCache(view, "", () => {
        const marked: {item: TellingItem; occurrence: Occurrence; nodeMarks: readonly IndexedNodeMark[]; revealMarks: {markIndex: number; point: string; mode: "hint" | "explicit"}[]}[] = [];
        for (const item of effectiveTellings(view)) {
            if (item.located.kind !== "found") continue;
            const {occurrence} = item.located;
            if ((item.telling.marks ?? []).length === 0) continue;
            const revealMarks = (item.telling.marks ?? []).flatMap((mark, markIndex) => (mark.kind === MARK_IDS.reveal && mark.version === 1 && typeof mark.point === "string" ? [{markIndex, point: mark.point, mode: mark.mode === "explicit" ? ("explicit" as const) : ("hint" as const)}] : []));
            const nodes = indexedNodeMarks(item.telling.marks);
            if (nodes.length > 0 || revealMarks.length > 0) marked.push({item, occurrence, nodeMarks: nodes, revealMarks});
        }
        const activeSettled = new Set(view.changes({status: "active", certainty: "settled", discarded: false}).map((change) => change.id));
        const planned: PlannedNode[] = [];
        for (const item of allTellings(view)) {
            if (item.owner.kind !== "change" || !activeSettled.has(item.owner.id)) continue;
            if (item.located.kind === "found" || !isStoryTelling(item.telling) || item.telling.chapter === undefined) continue;
            for (const {markIndex, mark} of indexedNodeMarks(item.telling.marks)) {
                planned.push({
                    foreshadow: mark.foreshadow,
                    role: mark.role,
                    ...(mark.note === undefined ? {} : {note: mark.note}),
                    plan: item.owner.id,
                    chapter: item.telling.chapter,
                    telling: item.telling.id,
                    markIndex,
                });
            }
        }
        return {marked, planned};
    });
}

interface CollectedNodes {
    readonly nodes: ForeshadowNode[];
    readonly reveals: {point: string; mode: "hint" | "explicit"; item: TellingItem}[];
}

/** 一张线视图上的节点：生效讲述上标的与悬念答案上的揭示。 */
function collectNodes(raw: RawTellings, answeredBy: ReadonlyMap<string, readonly string[]>): CollectedNodes {
    const nodes: ForeshadowNode[] = [];
    const reveals: {point: string; mode: "hint" | "explicit"; item: TellingItem}[] = [];
    for (const {item, occurrence, nodeMarks: marks, revealMarks} of raw.marked) {
        const ownerKind = item.owner.kind === "entry" ? "entry" : "change";
        const ownerId = item.owner.id;
        for (const {markIndex, mark} of marks) {
            const target: ForeshadowNodeTarget = {ownerKind, ownerId, tellingId: item.telling.id, markIndex};
            nodes.push({foreshadow: mark.foreshadow, role: mark.role, ...(mark.note === undefined ? {} : {note: mark.note}), telling: item.telling.id, ownerKind, ownerId, markIndex, editableTarget: target, occurrence, source: "node"});
        }
        for (const {markIndex, point, mode} of revealMarks) {
            reveals.push({point, mode, item});
            const target: ForeshadowNodeTarget = {ownerKind, ownerId, tellingId: item.telling.id, markIndex};
            for (const mystery of answeredBy.get(point) ?? []) {
                nodes.push({foreshadow: mystery, role: mode === "explicit" ? "payoff" : "echo", telling: item.telling.id, ownerKind, ownerId, markIndex, editableTarget: target, occurrence, source: "reveal"});
            }
        }
    }
    return {nodes, reveals};
}

const toldCache = perViewCache<{readonly segmentsOf: ReadonlyMap<string, readonly {readonly line: string; readonly from: number}[]>; readonly lines: ReadonlySet<string>}>();
/** 各章各段实际读到的线：与位置无关，一张视图算一次。 */
function told(view: CanonReadView) {
    return toldCache(view, "", () => {
        const segmentsOf = new Map(view.chapters.map((chapter) => [chapter, toldSegments(view, chapter)] as const));
        return {segmentsOf, lines: new Set([...segmentsOf.values()].flatMap((segments) => segments.map((segment) => segment.line)))};
    });
}

function readerNodes(view: CanonReadView, answeredBy: ReadonlyMap<string, readonly string[]>, own: CollectedNodes): Pick<CollectedNodes, "nodes" | "reveals"> {
    const {segmentsOf, lines} = told(view);
    if (lines.size === 1 && lines.has(view.line)) return own;
    const toldBy = (occurrence: Occurrence): string => {
        const segments = segmentsOf.get(occurrence.chapter) ?? [];
        return segments[Math.max(segments.findLastIndex((segment) => segment.from <= occurrence.paragraph), 0)]?.line ?? view.line;
    };
    const nodes: ForeshadowNode[] = [];
    const reveals: CollectedNodes["reveals"] = [];
    for (const line of lines) {
        const on = line === view.line ? view : view.onLine(line);
        if ("code" in on) continue;
        const collected = line === view.line ? own : collectNodes(rawTellings(on), answeredBy);
        nodes.push(...collected.nodes.filter((node) => toldBy(node.occurrence) === line));
        reveals.push(...collected.reveals.filter((reveal) => reveal.item.located.kind === "found" && toldBy(reveal.item.located.occurrence) === line));
    }
    return {nodes, reveals};
}

/** 一份只读视图在一个读取位置上的伏笔索引。 */
export class ForeshadowIndex {
    readonly foreshadows: readonly ForeshadowEntry[];
    /** 读者读到的节点（按活页夹正文，不分线）：阶段与不带 `line` 的诊断用它。 */
    readonly nodes: readonly ForeshadowNode[];
    /** 这张线视图上的节点：带 `line` 的诊断用它（诊断表）。 */
    readonly lineNodes: readonly ForeshadowNode[];
    readonly planned: readonly PlannedNode[];
    /** 每个答案知识点被哪些悬念指向。 */
    readonly answeredBy: ReadonlyMap<string, readonly string[]>;
    readonly #reveals: readonly {readonly point: string; readonly mode: "hint" | "explicit"; readonly item: TellingItem}[];
    readonly #lineReveals: readonly {readonly point: string; readonly mode: "hint" | "explicit"; readonly item: TellingItem}[];

    constructor(
        readonly view: CanonReadView,
        readonly position: ReadPosition,
        /** 伏笔条目自己的状态（意图、答案、物件……）按这个模式折叠；读者读到的节点按正文算，与模式无关。 */
        readonly mode: Mode,
    ) {
        this.foreshadows = view.entries().filter((entry) => entry.deleted !== true && entry.type === ENTRY_TYPES.foreshadow).flatMap((entry) => {
            const read = view.entry(entry.id, position, mode);
            if (read === null || isPositionFailure(read) || read.deleted) return [];
            const fields = read.namespaces.fs?.fields ?? {};
            const text = (field: string) => (typeof fields[field]?.value === "string" ? (fields[field]!.value as string) : null);
            const answer = (fields.答案?.value as {ref?: unknown} | null | undefined)?.ref;
            const objects = Array.isArray(fields.物件?.value) ? (fields.物件!.value as Array<{id?: unknown}>).flatMap((item) => (typeof item.id === "string" ? [item.id] : [])) : [];
            const related = Array.isArray(fields.相关?.value) ? (fields.相关!.value as Array<{id?: unknown; 说明?: unknown}>).flatMap((item) => (typeof item.id === "string" ? [{id: item.id, note: typeof item.说明 === "string" ? item.说明 : null}] : [])) : [];
            const interval = typeof fields.参考间隔?.value === "number" ? (fields.参考间隔.value as number) : null;
            return [{id: entry.id, name: read.name, kind: text("种类"), importance: text("重要程度"), intent: text("意图"), answer: typeof answer === "string" ? answer : null, objects, related, interval}];
        });
        const answeredBy = new Map<string, string[]>();
        for (const foreshadow of this.foreshadows) if (foreshadow.kind === "mystery" && foreshadow.answer !== null) answeredBy.set(foreshadow.answer, [...(answeredBy.get(foreshadow.answer) ?? []), foreshadow.id]);
        this.answeredBy = answeredBy;

        const raw = rawTellings(view);
        const own = collectNodes(raw, answeredBy);
        const read = readerNodes(view, answeredBy, own);
        this.planned = raw.planned;
        this.#reveals = read.reveals;
        this.#lineReveals = own.reveals;
        // 同一发生点按讲述 id 的数值部分排（model.md 输出 27）。
        const sorted = (nodes: readonly ForeshadowNode[]) => [...nodes].sort((a, b) => compareOccurrence(view, a.occurrence, b.occurrence) || compareTellingIds(a.telling, b.telling));
        this.lineNodes = sorted(own.nodes);
        this.nodes = read.nodes === own.nodes ? this.lineNodes : sorted(read.nodes);
    }

    /** 读到讲述位置 P 为止的节点。 */
    nodesRead(foreshadow: string, until: TellingPosition | null): ForeshadowNode[] {
        if (until === null) return [];
        return this.nodes.filter((node) => node.foreshadow === foreshadow && readBy(this.view, node.occurrence, until));
    }

    /** 这张线视图上、读到讲述位置 P 为止的节点。 */
    lineNodesRead(foreshadow: string, until: TellingPosition | null): ForeshadowNode[] {
        if (until === null) return [];
        return this.lineNodes.filter((node) => node.foreshadow === foreshadow && readBy(this.view, node.occurrence, until));
    }

    /** 这张线视图上的阶段：带 `line` 的诊断、按段的候选用它。 */
    lineStage(foreshadow: string, until: TellingPosition | null): Stage {
        return highestStage(this.lineNodesRead(foreshadow, until));
    }

    /** 阶段（输出 2）：读者读过的节点里最高的一级；意图为放弃另显示。 */
    stage(foreshadow: string, until: TellingPosition | null): {readonly stage: Stage; readonly dropped: boolean} {
        const best = {stage: highestStage(this.nodesRead(foreshadow, until))};
        const entry = this.foreshadows.find((candidate) => candidate.id === foreshadow);
        return {stage: best.stage, dropped: entry?.intent === "dropped"};
    }

    reveals(): readonly {readonly point: string; readonly mode: "hint" | "explicit"; readonly item: TellingItem}[] {
        return this.#reveals;
    }

    /** 这张线视图上的揭示：计划的回收按计划所在的线配它。 */
    lineReveals(): readonly {readonly point: string; readonly mode: "hint" | "explicit"; readonly item: TellingItem}[] {
        return this.#lineReveals;
    }
}

function highestStage(nodes: readonly ForeshadowNode[]): Stage {
    let best: {stage: Stage; level: number} = {stage: "unplanted", level: 0};
    for (const node of nodes) if (STAGE_OF[node.role].level > best.level) best = STAGE_OF[node.role];
    return best.stage;
}

/** 讲述 id 的先后：按数值部分（`t9` 在 `t10` 之前）。 */
function compareTellingIds(a: string, b: string): number {
    return Number(a.replace(/\D/gu, "")) - Number(b.replace(/\D/gu, "")) || (a < b ? -1 : a > b ? 1 : 0);
}

const chapterIndexes = new WeakMap<readonly string[], ReadonlyMap<string, number>>();
/** 章在视图章序里的下标，不在序里为 -1。按视图的章序数组缓存。 */
function chapterIndex(view: CanonReadView, chapter: string): number {
    let index = chapterIndexes.get(view.chapters);
    if (index === undefined) {
        index = new Map(view.chapters.map((id, position) => [id, position]));
        chapterIndexes.set(view.chapters, index);
    }
    return index.get(chapter) ?? -1;
}

function compareOccurrence(view: CanonReadView, a: Occurrence, b: Occurrence): number {
    const chapter = chapterIndex(view, a.chapter) - chapterIndex(view, b.chapter);
    return chapter !== 0 ? chapter : a.paragraph - b.paragraph || a.offset - b.offset;
}

function readBy(view: CanonReadView, occurrence: Occurrence, until: TellingPosition): boolean {
    const at = chapterIndex(view, until.chapter);
    const here = chapterIndex(view, occurrence.chapter);
    if (at < 0 || here < 0) return false;
    if (here !== at) return here < at;
    if ("edge" in until) return until.edge === "end";
    return occurrence.paragraph <= until.paragraph;
}

/** 读取位置换成讲述位置：初值时什么都没读；拍前拍后按所属章末换算（未给 view 时为 null）。 */
export function tellingPositionOf(position: ReadPosition, view?: CanonReadView): TellingPosition | null {
    if (position.kind === "initial") return null;
    if (position.kind === "chapter") return {chapter: position.chapter, edge: position.edge};
    if (view === undefined) return null;
    const chapter = chapterOfPosition(view, position, "actual");
    return chapter === null ? null : {chapter, edge: "end"};
}

const foreshadowIndexes = perViewCache<ForeshadowIndex>();
/** 一份视图在一个读取位置上的伏笔索引：诊断与账本共用（缓存见 `view-cache.ts`）。 */
export function foreshadowIndex(view: CanonReadView, position: ReadPosition, mode: Mode): ForeshadowIndex {
    return foreshadowIndexes(view, `${mode}|${JSON.stringify(position)}`, () => new ForeshadowIndex(view, position, mode));
}

const ref = (kind: "entry" | "change", id: string) => ({kind, id}) as const;
const withAt = (at: Finding["at"] | undefined) => (at === undefined ? {} : {at});

/** 没埋就回收（输出 6）：一个伏笔的回收（或部分回收）节点之前没有埋下的节点。 */
const payoffBeforePlant: DiagnosticCompute = (view, at, mode) => {
    const index = foreshadowIndex(view, at, mode);
    const until = tellingPositionOf(at, view);
    const findings: Finding[] = [];
    for (const foreshadow of index.foreshadows) {
        let planted = false;
        for (const node of index.nodesRead(foreshadow.id, until)) {
            if (node.role === "plant") planted = true;
            if ((node.role === "payoff" || node.role === "partial") && !planted) {
                findings.push({key: {objects: [ref("entry", foreshadow.id)], telling: node.telling}, at: {kind: "telling", telling: node.telling}, objects: [ref("entry", foreshadow.id)], params: {role: node.role}});
                break;
            }
        }
    }
    return findings;
};

/** 回收以后又埋（输出 6）：已回收以后又有埋下的节点，每个这样的埋下节点一条。 */
const replantAfterPayoff: DiagnosticCompute = (view, at, mode) => {
    const index = foreshadowIndex(view, at, mode);
    const until = tellingPositionOf(at, view);
    const findings: Finding[] = [];
    for (const foreshadow of index.foreshadows) {
        let paid = false;
        for (const node of index.nodesRead(foreshadow.id, until)) {
            if (node.role === "payoff") paid = true;
            else if (node.role === "plant" && paid) findings.push({key: {objects: [ref("entry", foreshadow.id)], telling: node.telling}, at: {kind: "telling", telling: node.telling}, objects: [ref("entry", foreshadow.id)], params: {}});
        }
    }
    return findings;
};

/**
 * 计划的节点没写（foreshadowing.md 输出 6）：第 N 章一条没写的讲述（细纲或失联的正文讲述）带伏笔节点，
 * 而第 N 章已有生效的正文讲述（这一章写了），且读取位置不早于第 N 章末尾；每条这样的讲述一条。
 */
const plannedNodeMissing: DiagnosticCompute = (view, at, mode) => {
    const index = foreshadowIndex(view, at, mode);
    const until = tellingPositionOf(at, view);
    if (until === null) return [];
    const atChapter = chapterIndex(view, until.chapter);
    const writtenByChapter = effectiveTellingsByChapter(view);
    const findings: Finding[] = [];
    for (const node of index.planned) {
        const idx = chapterIndex(view, node.chapter);
        if (idx === -1 || idx > atChapter || (idx === atChapter && "edge" in until && until.edge === "start")) continue;
        if ((writtenByChapter.get(node.chapter)?.length ?? 0) === 0) continue;
        findings.push({
            key: {objects: [ref("entry", node.foreshadow), ref("change", node.plan)], line: view.line, telling: node.telling},
            ...withAt(findingAtOf(view, node.plan)),
            objects: [ref("entry", node.foreshadow), ref("change", node.plan)],
            params: {chapter: node.chapter, telling: node.telling},
        });
    }
    return findings;
};

/** 已埋、没回收（读到这个位置为止）。 */
function plantedNotPaid(index: ForeshadowIndex, foreshadow: string, until: TellingPosition | null): boolean {
    const {stage} = index.stage(foreshadow, until);
    return stage !== "unplanted" && stage !== "paidOff";
}

/** 没打算怎么收（输出 7 的 `noPayoffPlanned`，作者的账本同一个判断）：这条线上已埋、没回收，也没有带回收节点的没写讲述。 */
export function payoffUnplanned(index: ForeshadowIndex, foreshadow: string, until: TellingPosition | null): boolean {
    const stage = index.lineStage(foreshadow, until);
    return stage !== "unplanted" && stage !== "paidOff" && !index.planned.some((node) => node.foreshadow === foreshadow && node.role === "payoff");
}

/**
 * 多久没提（输出 7 的 `longSilence`，作者的账本同一个算法）：已埋、没回收时，从最后一个节点到读取位置所在章的章数与是否超过参考间隔
 * （没设时按重要程度的缺省）；还没埋、已回收、读取位置是初值时为 null。
 */
export function silenceOf(view: CanonReadView, index: ForeshadowIndex, foreshadow: ForeshadowEntry, until: TellingPosition | null): {readonly chapters: number; readonly interval: number; readonly long: boolean} | null {
    if (until === null || !plantedNotPaid(index, foreshadow.id, until)) return null;
    const last = index.nodesRead(foreshadow.id, until).at(-1);
    if (last === undefined) return null;
    const interval = foreshadow.interval ?? DEFAULT_INTERVAL[foreshadow.importance ?? "side"] ?? DEFAULT_INTERVAL.side!;
    const chapters = chapterIndex(view, until.chapter) - chapterIndex(view, last.occurrence.chapter);
    return {chapters, interval, long: chapters > interval};
}

/** 没排回收（输出 7）：已埋、没回收，也没有带回收节点的没写讲述。 */
const noPayoffPlanned: DiagnosticCompute = (view, at, mode) => {
    const index = foreshadowIndex(view, at, mode);
    const until = tellingPositionOf(at, view);
    return index.foreshadows.filter((foreshadow) => payoffUnplanned(index, foreshadow.id, until))
        .map((foreshadow) => ({key: {objects: [ref("entry", foreshadow.id)], line: view.line}, objects: [ref("entry", foreshadow.id)], params: {}}));
};

/** 太久没提（输出 7）：已埋、没回收，从最后一个节点到读取位置所在章超过参考间隔。 */
const longSilence: DiagnosticCompute = (view, at, mode) => {
    const index = foreshadowIndex(view, at, mode);
    const until = tellingPositionOf(at, view);
    const findings: Finding[] = [];
    for (const foreshadow of index.foreshadows) {
        const silence = silenceOf(view, index, foreshadow, until);
        if (silence?.long === true) findings.push({key: {objects: [ref("entry", foreshadow.id)]}, objects: [ref("entry", foreshadow.id)], params: {chapters: silence.chapters, interval: silence.interval}});
    }
    return findings;
};

/** 放弃了还留着（输出 7）：意图为放弃，正文里还有生效的埋下节点。 */
const droppedButPlanted: DiagnosticCompute = (view, at, mode) => {
    const index = foreshadowIndex(view, at, mode);
    const until = tellingPositionOf(at, view);
    return index.foreshadows.filter((foreshadow) => foreshadow.intent === "dropped" && index.nodesRead(foreshadow.id, until).some((node) => node.role === "plant"))
        .map((foreshadow) => ({key: {objects: [ref("entry", foreshadow.id)]}, objects: [ref("entry", foreshadow.id)], params: {}}));
};

/** 没有悬念认领的暗示（输出 7）：一处暗示的揭示指向的知识点，没有任何悬念的答案指向它。 */
const orphanHint: DiagnosticCompute = (view, at, mode) => {
    const index = foreshadowIndex(view, at, mode);
    const until = tellingPositionOf(at, view);
    return index.reveals().filter((reveal) => reveal.mode === "hint" && !index.answeredBy.has(reveal.point) && until !== null && reveal.item.located.kind === "found" && readBy(view, reveal.item.located.occurrence, until))
        .map((reveal) => ({key: {objects: [ref("entry", reveal.point)], telling: reveal.item.telling.id}, at: {kind: "telling" as const, telling: reveal.item.telling.id}, objects: [ref("entry", reveal.point)], params: {}}));
};

/**
 * 物件在回收之前被动过（foreshadowing.md 输出 7）：先后在“最早埋下那一章末尾”与“最后回收那一章开头”两点之间
 * （还没回收就到读取位置为止），有生效、套上的剧情变更的补丁改了 `物件` 里某个条目的状态。
 */
const objectTouched: DiagnosticCompute = (view, at, mode) => {
    const index = foreshadowIndex(view, at, mode);
    const until = tellingPositionOf(at, view);
    const findings: Finding[] = [];
    // 已记账、生效、套上的才算“动过”。
    const counted = countedChanges(view, "actual", at);
    for (const foreshadow of index.foreshadows) {
        if (foreshadow.objects.length === 0) continue;
        const read = index.lineNodesRead(foreshadow.id, until);
        const plant = read.find((node) => node.role === "plant");
        if (plant === undefined) continue;
        const payoffs = read.filter((node) => node.role === "payoff");
        const fromKey = positionKeyOf(view, {kind: "chapter", chapter: plant.occurrence.chapter, edge: "end"});
        if (fromKey === null) continue;
        const toKey = payoffs.length === 0 ? null : positionKeyOf(view, {kind: "chapter", chapter: payoffs.at(-1)!.occurrence.chapter, edge: "start"});
        for (const change of counted) {
            const key = view.eventKey(change.id, "actual");
            if (key === null || view.compareKeys(key, fromKey) <= 0) continue;
            if (toKey !== null && view.compareKeys(key, toKey) >= 0) continue;
            for (const object of foreshadow.objects) {
                if (!change.patches.some((patch) => patch.at.entry === object)) continue;
                findings.push({
                    key: {objects: [ref("entry", foreshadow.id), ref("entry", object), ref("change", change.id)], line: view.line},
                    ...withAt(findingAtOf(view, change.id)),
                    objects: [ref("entry", foreshadow.id), ref("entry", object), ref("change", change.id)],
                    params: {},
                });
            }
        }
    }
    return findings;
};

/** 几个悬念同一个答案（输出 3）。 */
const sharedAnswer: DiagnosticCompute = (view, at, mode) => {
    const index = foreshadowIndex(view, at, mode);
    return [...index.answeredBy].filter(([, mysteries]) => mysteries.length > 1).map(([point, mysteries]) => ({key: {objects: [ref("entry", point)]}, objects: [ref("entry", point), ...mysteries.map((id) => ref("entry", id))], params: {count: mysteries.length}}));
};

/** 悬念回收了却没揭示答案（输出 7）：悬念的回收节点（已写的或计划的）所在的那一章，没有对它答案的明说揭示。 */
const payoffWithoutReveal: DiagnosticCompute = (view, at, mode) => {
    const index = foreshadowIndex(view, at, mode);
    const until = tellingPositionOf(at, view);
    const findings: Finding[] = [];
    // 已写的回收配读者读到的揭示；计划的回收说的是这张线视图上的没写讲述，也配这张视图上的揭示。
    const explicitIn = (point: string, chapter: string, planned: boolean) => (planned ? [...index.reveals(), ...index.lineReveals()] : index.reveals()).some((reveal) => reveal.point === point && reveal.mode === "explicit" && reveal.item.located.kind === "found" && reveal.item.located.occurrence.chapter === chapter);
    for (const foreshadow of index.foreshadows) {
        if (foreshadow.kind !== "mystery" || foreshadow.answer === null) continue;
        const payoffs = [
            ...index.nodesRead(foreshadow.id, until).filter((node) => node.role === "payoff" && node.source !== "reveal").map((node) => ({chapter: node.occurrence.chapter, telling: node.telling, planned: false})),
            ...index.planned.filter((node) => node.foreshadow === foreshadow.id && node.role === "payoff").map((node) => ({chapter: node.chapter, telling: node.telling, planned: true})),
        ];
        for (const payoff of payoffs) {
            if (explicitIn(foreshadow.answer, payoff.chapter, payoff.planned)) continue;
            findings.push({key: {objects: [ref("entry", foreshadow.id)], telling: payoff.telling}, objects: [ref("entry", foreshadow.id), ref("entry", foreshadow.answer)], params: {chapter: payoff.chapter}});
        }
    }
    return findings;
};

/** 剧情插件登记给 canon 的伏笔诊断的计算，按诊断 id。 */
export function foreshadowDiagnostics(): Readonly<Record<string, DiagnosticCompute>> {
    return {
        [FS_DIAGNOSTIC_IDS.payoffBeforePlant]: payoffBeforePlant,
        [FS_DIAGNOSTIC_IDS.plannedNodeMissing]: plannedNodeMissing,
        [FS_DIAGNOSTIC_IDS.replantAfterPayoff]: replantAfterPayoff,
        [FS_DIAGNOSTIC_IDS.noPayoffPlanned]: noPayoffPlanned,
        [FS_DIAGNOSTIC_IDS.longSilence]: longSilence,
        [FS_DIAGNOSTIC_IDS.droppedButPlanted]: droppedButPlanted,
        [FS_DIAGNOSTIC_IDS.orphanHint]: orphanHint,
        [FS_DIAGNOSTIC_IDS.objectTouched]: objectTouched,
        [FS_DIAGNOSTIC_IDS.sharedAnswer]: sharedAnswer,
        [FS_DIAGNOSTIC_IDS.payoffWithoutReveal]: payoffWithoutReveal,
    };
}

export interface LedgerFilter {
    readonly stage?: Stage;
    readonly importance?: string;
    readonly intent?: string;
    readonly from?: string;
    readonly to?: string;
}

/** 账本（输出 8）：每个伏笔的阶段、节点、计划的节点、最后一次被提到的章、物件与它们最近一次被改的变更。 */
export function ledger(view: CanonReadView, position: ReadPosition, mode: Mode, filter: LedgerFilter = {}) {
    const index = foreshadowIndex(view, position, mode);
    const until = tellingPositionOf(position, view);
    const counted = countedChanges(view, mode, position);
    const inRange = (chapter: string) => {
        const at = chapterIndex(view, chapter);
        return (filter.from === undefined || at >= chapterIndex(view, filter.from)) && (filter.to === undefined || at <= chapterIndex(view, filter.to));
    };
    return index.foreshadows.flatMap((foreshadow) => {
        const stage = index.stage(foreshadow.id, until);
        const nodes = index.nodesRead(foreshadow.id, until);
        const planned = index.planned.filter((node) => node.foreshadow === foreshadow.id);
        if (filter.stage !== undefined && stage.stage !== filter.stage) return [];
        if (filter.importance !== undefined && foreshadow.importance !== filter.importance) return [];
        if (filter.intent !== undefined && foreshadow.intent !== filter.intent) return [];
        if ((filter.from !== undefined || filter.to !== undefined) && !nodes.some((node) => inRange(node.occurrence.chapter)) && !planned.some((node) => inRange(node.chapter))) return [];
        const objects = foreshadow.objects.map((object) => {
            const last = [...counted].reverse().find((change) => change.patches.some((patch) => patch.at.entry === object));
            return {id: object, ...(last === undefined ? {} : {lastChange: last.id})};
        });
        return [{
            id: foreshadow.id,
            name: foreshadow.name,
            kind: foreshadow.kind,
            importance: foreshadow.importance,
            intent: foreshadow.intent,
            stage: stage.stage,
            dropped: stage.dropped,
            nodes: nodes.map((node) => ({role: node.role, chapter: node.occurrence.chapter, paragraph: node.occurrence.paragraph, telling: node.telling, source: node.source, ...(node.note === undefined ? {} : {note: node.note})})),
            planned: planned.map((node) => ({role: node.role, chapter: node.chapter, plan: node.plan, ...(node.note === undefined ? {} : {note: node.note})})),
            lastMentioned: nodes.at(-1)?.occurrence.chapter ?? null,
            objects,
        }];
    });
}
