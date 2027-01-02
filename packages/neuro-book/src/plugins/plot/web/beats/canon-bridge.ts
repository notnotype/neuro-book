/**
 * 真实 `nb-canon` 世界数据 ↔ 因果网/章节编排共用视图模型的桥接层（docs/specs/plot/beats.md、causal-net.md、beat-editor.md）。
 *
 * 严格遵守浏览器架构边界（`src/architecture.test.ts`）：
 * - 只导入 `@notnotype/nb-canon/schema`、`@notnotype/nb-time` 与 `../../core/beats/`，绝不导入 `@notnotype/nb-canon` 主入口；
 * - 从 `PlotAuthorClient.canonRead`（走 `nbook.canon/world`）与 `PlotAuthorClient.beats`（走 `nbook.plot/beats`）拉取一致的世界快照；
 * - 构造实现 `CanonReadView` 的浏览器内存视图，让 `core/beats/` 全部纯读取推导与写入组合函数在浏览器直接运行；
 * - 同时把同一份世界快照 + 后端画布摆放存储精确投影成 `BeatState` 供 ELK 排版、查找、全书轨与编辑一拍使用。
 */

import {changeLine, compareIds, MAIN_LINE, resolveRecord} from "@notnotype/nb-canon/schema";
import type {
    BinderNode,
    CanonReadView,
    ChapterItem,
    Decision,
    DecisionView,
    Entry,
    ObjectRef,
    PluginRecord,
    ReadStamp,
    StoryChange,
    TellingItem,
} from "@notnotype/nb-canon/schema";
import {calendarSummary, type Calendar, type DayOne, type FuzzyTable, type Statement} from "@notnotype/nb-time";

import {calendarAnswerOf} from "nbook/plugins/canon/shared/contracts";
import type {CanonFailure, CanonOutputs, CanonResult, EntriesItem} from "nbook/plugins/canon/shared/contracts";

import {isWrittenTelling} from "../../core/change-index";
import {beatSceneIdOf, discardedBeatIds, tellingPerspectiveIdOf} from "../../core/beats/checks";
import {beatLabels, beatPlace, explicitSceneBreakOf, listLabels, listPerspectives} from "../../core/beats/read";
import type {BeatComposeFailure, BeatSceneData, LabelData, PerspectiveData} from "../../core/beats/types";
import {MARK_IDS, RECORD_IDS} from "../../shared/declarations";
import {emptyCanvasPlacement, linePlacementOf} from "../../shared/beats";
import type {CanvasPlacementData} from "../../shared/beats";
import type {PlotAuthorClient} from "../author";
import {
    KEY_STEP,
    PERSPECTIVE_SWATCHES,
    type Beat,
    type BeatCause,
    type BeatChapter,
    type BeatDecision,
    type BeatPerspective,
    type BeatScene,
    type BeatState,
    type BeatTag,
    type BeatTime,
    type BeatVolume,
    type BeatWorld,
    type Telling,
} from "./story-beat-model";
import {FAILURE_TEXTS, PROBLEM_TEXTS} from "../write-failures";
import {bt, readableDetail, writeFailureWords} from "./beat-text";
import type {WriteFailureKey} from "./beat-text";

export type WorldLineSummary = CanonOutputs["lines"]["lines"][number];

export interface WorldEntrySummary {
    readonly id: string;
    readonly name: string;
    readonly kind: string;
    readonly sameAs?: string;
    readonly aliases: readonly string[];
}

export interface WorldBeatsSnapshot {
    readonly version: number;
    readonly stamp: ReadStamp;
    readonly bookTitle: string;
    readonly lines: readonly WorldLineSummary[];
    readonly chapters: readonly ChapterItem[];
    readonly binderGroups: readonly BinderNode[];
    readonly changes: readonly StoryChange[];
    readonly writtenBeatIds: ReadonlySet<string>;
    readonly tellings: readonly TellingItem[];
    readonly recordsByKind: Readonly<Record<string, readonly PluginRecord[]>>;
    readonly decisions: readonly Decision[];
    readonly decisionViews: readonly DecisionView[];
    readonly entries: readonly WorldEntrySummary[];
    readonly entryById: ReadonlyMap<string, WorldEntrySummary>;
    readonly calendar: Calendar;
    readonly dayOne?: DayOne;
    /** 作品的模糊词表（“几天”“不久”各是多久，“约”放宽多少）。 */
    readonly fuzzy: FuzzyTable;
    readonly placement: CanvasPlacementData;
}

const SWATCH_HUE = new Map(PERSPECTIVE_SWATCHES.map((s) => [s.id, s.hue] as const));
const NEUTRAL_HUE = "var(--text-muted)";

/** 视角色；没选过、或记着的不是色板里的一档时为 null。 */
export const swatchHueOf = (color: string | null | undefined): string | null => SWATCH_HUE.get(color ?? "") ?? null;

export const paletteHueOf = (color: string | null | undefined): string => swatchHueOf(color) ?? NEUTRAL_HUE;

async function fetchAllPages<Item>(
    fetchPage: (cursor: string | undefined) => Promise<CanonResult<{readonly items: readonly Item[]; readonly cursor?: string; readonly version: number}>>,
): Promise<CanonResult<{readonly items: readonly Item[]; readonly version: number}>> {
    const items: Item[] = [];
    let cursor: string | undefined;
    let version = 0;
    for (let guard = 0; guard < 500; guard += 1) {
        const res = await fetchPage(cursor);
        if (!res.ok) return res;
        version = res.value.version;
        items.push(...res.value.items);
        if (!res.value.cursor) return {ok: true, value: {items, version}};
        cursor = res.value.cursor;
    }
    return {ok: true, value: {items, version}};
}

/**
 * 拉取完整一致的拍工作区快照（含所有世界线、章表、拍、讲述、一场戏/视角/标签记录、决策、人物/地点条目、历法与后端画布摆放）。
 * 若并发写入导致 `cursor-stale`，自动重拉一次保证单版本快照一致性。
 */
export async function fetchWorldBeatsSnapshot(
    client: PlotAuthorClient,
    options: {readonly bookTitle?: string} = {},
): Promise<CanonResult<WorldBeatsSnapshot>> {
    for (let attempt = 0; attempt < 2; attempt += 1) {
        const [
            statusRes,
            linesRes,
            chaptersRes,
            changesRes,
            tellingsRes,
            scenesRes,
            perspectivesRes,
            labelsRes,
            notesRes,
            decisionsRes,
            entriesRes,
            calendarRes,
            placementRes,
        ] = await Promise.all([
            client.canonRead("status", {}),
            client.canonRead("lines", {}),
            client.canonRead("chapters", {}),
            fetchAllPages((cursor) => client.canonRead("changes", {limit: 500, ...(cursor === undefined ? {} : {cursor})})),
            fetchAllPages((cursor) => client.canonRead("tellings", {limit: 500, ...(cursor === undefined ? {} : {cursor})})),
            fetchAllPages((cursor) => client.canonRead("records", {kind: RECORD_IDS.beatScene, includeDeleted: true, limit: 500, ...(cursor === undefined ? {} : {cursor})})),
            fetchAllPages((cursor) => client.canonRead("records", {kind: RECORD_IDS.perspective, includeDeleted: true, limit: 500, ...(cursor === undefined ? {} : {cursor})})),
            fetchAllPages((cursor) => client.canonRead("records", {kind: RECORD_IDS.label, includeDeleted: true, limit: 500, ...(cursor === undefined ? {} : {cursor})})),
            // 挪拍、删拍要在同一次写入里带上细纲注释（core/outline/note-writes.ts），组合时得看得到它们。
            fetchAllPages((cursor) => client.canonRead("records", {kind: RECORD_IDS.outlineNote, limit: 500, ...(cursor === undefined ? {} : {cursor})})),
            fetchAllPages((cursor) => client.canonRead("decisions", {limit: 500, ...(cursor === undefined ? {} : {cursor})})),
            fetchAllPages((cursor) => client.canonRead("entries", {limit: 500, include: {}, ...(cursor === undefined ? {} : {cursor})})),
            client.canonRead("time", {query: {kind: "calendar"}}),
            client.beats("getPlacement", {}),
        ]);

        const firstFailure = [
            statusRes,
            linesRes,
            chaptersRes,
            changesRes,
            tellingsRes,
            scenesRes,
            perspectivesRes,
            labelsRes,
            notesRes,
            decisionsRes,
            entriesRes,
            // 历法读不到就整个不给：拿内置历法顶上，自定义历法的作品会算出错的日子，还像是对的
            calendarRes,
        ].find((res) => !res.ok);
        if (firstFailure && !firstFailure.ok) {
            if (firstFailure.failure.code === "cursor-stale" && attempt === 0) continue;
            return firstFailure;
        }
        if (
            !statusRes.ok || !linesRes.ok || !chaptersRes.ok || !changesRes.ok || !tellingsRes.ok
            || !scenesRes.ok || !perspectivesRes.ok || !labelsRes.ok || !notesRes.ok || !decisionsRes.ok || !entriesRes.ok || !calendarRes.ok
        ) {
            return {ok: false, failure: {code: "read-failed"}};
        }

        const changes: StoryChange[] = [];
        for (const item of changesRes.value.items) changes.push(item.change);
        const writtenBeatIds = new Set(tellingsRes.value.items.filter((item) => item.owner.kind === "change" && isWrittenTelling(item)).map((item) => item.owner.id));

        const recordsByKind: Record<string, readonly PluginRecord[]> = {
            [RECORD_IDS.beatScene]: scenesRes.value.items.map((item) => item.record),
            [RECORD_IDS.perspective]: perspectivesRes.value.items.map((item) => item.record),
            [RECORD_IDS.label]: labelsRes.value.items.map((item) => item.record),
            [RECORD_IDS.outlineNote]: notesRes.value.items.map((item) => item.record),
        };

        const decisions: Decision[] = decisionsRes.value.items.map((item) => item.decision);
        const entries: WorldEntrySummary[] = entriesRes.value.items.map((item: EntriesItem) => ({
            id: item.id,
            name: item.name,
            kind: item.kind,
            ...(item.sameAs === undefined ? {} : {sameAs: item.sameAs}),
            aliases: item.aliases,
        }));
        const entryById = new Map(entries.map((entry) => [entry.id, entry] as const));

        const calendarAnswer = calendarAnswerOf(calendarRes.value.answer);
        if (calendarAnswer === null) return {ok: false, failure: {code: "read-failed"}};
        const {calendar, dayOne} = calendarAnswer;
        const fuzzy: FuzzyTable = {words: calendarAnswer.words, approx: calendarAnswer.approx};
        const placement = placementRes.ok ? placementRes.value.placement : emptyCanvasPlacement();

        const stamp: ReadStamp = {
            version: statusRes.value.version,
            textDigest: statusRes.value.textDigest,
            inputDigest: statusRes.value.inputDigest,
        };

        return {
            ok: true,
            value: {
                version: statusRes.value.version,
                stamp,
                bookTitle: options.bookTitle ?? bt("thisBook"),
                lines: linesRes.value.lines,
                chapters: chaptersRes.value.items,
                binderGroups: chaptersRes.value.groups,
                changes,
                writtenBeatIds,
                tellings: tellingsRes.value.items,
                recordsByKind,
                decisions,
                decisionViews: decisionsRes.value.items,
                entries,
                entryById,
                calendar,
                ...(dayOne === undefined ? {} : {dayOne}),
                fuzzy,
                placement,
            },
        };
    }
    return {ok: false, failure: {code: "cursor-stale"}};
}

/** 作品历法的简表（`calendar` 查询的回答）：给 `core/beats/` 换算一天多长、各月几天。 */
function calendarSummaryOf(snapshot: WorldBeatsSnapshot) {
    return {kind: "calendar" as const, ...calendarSummary(snapshot.calendar, snapshot.fuzzy)};
}

/** 构造线的祖先链（含本线），以及每条祖先线被切口截断的最大先后键。 */
function buildLineVisibility(
    lines: readonly WorldLineSummary[],
    changesById: ReadonlyMap<string, StoryChange>,
    lineId: string,
): {readonly visibleLines: ReadonlySet<string>; readonly cutLimitByAncestor: ReadonlyMap<string, string>} {
    const byId = new Map(lines.map((item) => [item.id, item] as const));
    const visibleLines = new Set<string>([lineId]);
    const cutLimitByAncestor = new Map<string, string>();
    let cur = byId.get(lineId);
    const seen = new Set<string>([lineId]);
    let runningLimit: string | null = null;
    while (cur !== undefined && cur.parent !== "" && !seen.has(cur.parent)) {
        seen.add(cur.parent);
        const cutBeat = changesById.get(cur.cut);
        const cutAt = cutBeat?.at ?? null;
        if (cutAt !== null) {
            if (runningLimit === null || cutAt < runningLimit) {
                runningLimit = cutAt;
            }
        }
        visibleLines.add(cur.parent);
        if (runningLimit !== null) cutLimitByAncestor.set(cur.parent, runningLimit);
        cur = byId.get(cur.parent);
    }
    return {visibleLines, cutLimitByAncestor};
}

function isChangeInLineView(
    change: StoryChange,
    lineId: string,
    visibility: {readonly visibleLines: ReadonlySet<string>; readonly cutLimitByAncestor: ReadonlyMap<string, string>},
): boolean {
    const ownedLine = changeLine(change);
    if (ownedLine === lineId) return true;
    if (!visibility.visibleLines.has(ownedLine)) return false;
    const limit = visibility.cutLimitByAncestor.get(ownedLine);
    if (limit === undefined) return true;
    // 子线视图里的共同过去：祖先线上先后不晚于切口的拍（无先后的不继承）
    return change.at !== undefined && change.at <= limit;
}

/**
 * 基于浏览器已拉取的世界快照构造 `CanonReadView` 实现，供 `plot/core/beats/` 全部读取推导与写入组合纯函数直接使用。
 */
export function createBrowserCanonReadView(snapshot: WorldBeatsSnapshot, line = MAIN_LINE): CanonReadView {
    const changesById = new Map(snapshot.changes.map((c) => [c.id, c] as const));
    const recordsById = new Map<string, PluginRecord>();
    for (const list of Object.values(snapshot.recordsByKind)) {
        for (const rec of list) recordsById.set(rec.id, rec);
    }
    const decisionsById = new Map(snapshot.decisions.map((d) => [d.id, d] as const));
    const linesById = new Map(snapshot.lines.map((l) => [l.id, l] as const));
    const chapters = snapshot.chapters.map((c) => c.id);

    const viewCache = new Map<string, CanonReadView>();

    const makeView = (lineId: string): CanonReadView => {
        const cached = viewCache.get(lineId);
        if (cached !== undefined) return cached;

        const visibility = buildLineVisibility(snapshot.lines, changesById, lineId);
        const discarded = new Set<string>();
        for (const decision of snapshot.decisions) {
            if (decision.status !== "decided" && decision.status !== "superseded") continue;
            const chosenGroup = (decision as {readonly chosen?: string}).chosen;
            for (const group of (decision as {readonly groups?: readonly {readonly id: string; readonly changes: readonly string[]}[]}).groups ?? []) {
                if (group.id === chosenGroup) continue;
                for (const id of group.changes) discarded.add(id);
            }
        }

        const view: CanonReadView = {
            version: snapshot.version,
            stamp: snapshot.stamp,
            line: lineId,
            chapters,
            lines: () => snapshot.lines,
            onLine: (target: string) => {
                if (target === MAIN_LINE || linesById.has(target)) return makeView(target);
                return {code: "line-not-found"};
            },
            positionLine: () => lineId,
            readingLine: (target: string) => (target === MAIN_LINE || linesById.has(target) ? target : MAIN_LINE),
            allChanges: () => snapshot.changes,
            changes: (filter?: Parameters<CanonReadView["changes"]>[0]) => {
                const targetLine = filter?.inView;
                const vis = targetLine === undefined ? null : buildLineVisibility(snapshot.lines, changesById, targetLine);
                return snapshot.changes.filter((change) => {
                    if (filter?.status !== undefined && change.status !== filter.status) return false;
                    if (filter?.nature !== undefined && (change.nature ?? "event") !== filter.nature) return false;
                    if (filter?.certainty !== undefined && (change.certainty ?? "settled") !== filter.certainty) return false;
                    if (filter?.booked !== undefined && Boolean(change.booked) !== filter.booked) return false;
                    if (filter?.ordered !== undefined && (change.at !== undefined) !== filter.ordered) return false;
                    if (filter?.discarded === false && discarded.has(change.id)) return false;
                    if (filter?.discarded === true && !discarded.has(change.id)) return false;
                    if (filter?.placedOn !== undefined && changeLine(change) !== filter.placedOn) return false;
                    if (vis !== null && targetLine !== undefined && !isChangeInLineView(change, targetLine, vis)) return false;
                    return true;
                });
            },
            records: (kind: string, includeDeleted = false) => {
                const list = snapshot.recordsByKind[kind] ?? [];
                return includeDeleted ? list : list.filter((rec) => rec.deleted !== true);
            },
            decisions: (filter?: Parameters<CanonReadView["decisions"]>[0]) => snapshot.decisions.filter((decision) => {
                if (filter?.status !== undefined && decision.status !== filter.status) return false;
                return true;
            }),
            tellings: (filter?: Parameters<CanonReadView["tellings"]>[0]) => snapshot.tellings.filter((item) => {
                if (filter?.effective === true && item.located.kind !== "found") return false;
                if (filter?.from !== undefined && item.telling.chapter !== undefined) {
                    const fromIdx = chapters.indexOf(filter.from);
                    const curIdx = chapters.indexOf(item.telling.chapter);
                    if (fromIdx >= 0 && curIdx >= 0 && curIdx < fromIdx) return false;
                }
                if (filter?.to !== undefined && item.telling.chapter !== undefined) {
                    const toIdx = chapters.indexOf(filter.to);
                    const curIdx = chapters.indexOf(item.telling.chapter);
                    if (toIdx >= 0 && curIdx >= 0 && curIdx > toIdx) return false;
                }
                return true;
            }),
            object: (ref: ObjectRef) => {
                if (ref.kind === "change") return changesById.get(ref.id);
                if (ref.kind === "record") return recordsById.get(ref.id);
                if (ref.kind === "decision") return decisionsById.get(ref.id);
                if (ref.kind === "entry") {
                    const found = snapshot.entryById.get(ref.id);
                    if (!found) return undefined;
                    // 提供 core/beats `isLiveEntry` 与地点名读取所需的最小 Entry 结构
                    return {
                        id: found.id,
                        type: found.kind,
                        parent: null,
                        folder: "",
                        order: 0,
                        init: {name: found.name, aliases: [...found.aliases], summary: "", text: [], data: {}},
                    } satisfies Entry;
                }
                return undefined;
            },
            // 以下方法仅供后端诊断/条目页使用，core/beats 不依赖
            entry: () => null,
            entries: () => [],
            presence: () => ({changes: [], uncast: 0}),
            positionKey: () => "position-invalid",
            eventKey: () => null,
            compareKeys: () => 0,
            chapterLines: () => [{line: lineId}],
            // 组合函数只问历法（一天多长、各月几天）；别的时间查询在浏览器里没有网络可答
            time: () => calendarSummaryOf(snapshot),
            render: () => null,
        } as unknown as CanonReadView;

        viewCache.set(lineId, view);
        return view;
    };

    return makeView(line);
}

/** 构造卷表与章表（按活页夹 `groups` 提取真实分卷；无分卷时不虚构假卷，章的 `volumeId` 为空串）。 */
function projectChaptersAndVolumes(snapshot: WorldBeatsSnapshot): {readonly volumes: readonly BeatVolume[]; readonly chapters: readonly BeatChapter[]} {
    const volumes: BeatVolume[] = [];
    const chapterToVolume = new Map<string, string>();

    let volIndex = 0;
    const walk = (nodes: readonly BinderNode[], currentVolId: string | null) => {
        for (const node of nodes) {
            if (node.kind === "group") {
                volIndex += 1;
                const volId = `vol-${String(volIndex)}`;
                volumes.push({id: volId, order: volIndex, label: bt("volume", {volIndex}), title: node.title ?? ""});
                walk(node.children, volId);
            } else if (node.kind === "chapter") {
                if (currentVolId !== null) chapterToVolume.set(node.id, currentVolId);
            }
        }
    };
    walk(snapshot.binderGroups, null);

    const chapters: BeatChapter[] = snapshot.chapters.map((ch, idx) => ({
        id: ch.id,
        volumeId: chapterToVolume.get(ch.id) ?? "",
        order: idx + 1,
        label: bt("chapter", {value: idx + 1}),
        shortLabel: `${idx + 1}`,
        title: ch.title ?? "",
    }));

    return {volumes, chapters};
}

/** 把内核 `StoryChange.when` 转换为界面层 `BeatTime[]`。 */
function mapStatements(when: StoryChange["when"]): BeatTime[] {
    if (!when || when.length === 0) return [];
    const out: BeatTime[] = [];
    for (const stmt of when) {
        if (stmt.kind === "quote") {
            out.push({kind: "quote", quote: stmt.quote});
        } else {
            out.push(stmt as unknown as Statement);
        }
    }
    return out;
}

/**
 * 把真实 `WorldBeatsSnapshot` 投影成前端引擎直接消费的 `BeatState`（供因果网图与章节编排共用）。
 *
 * 关键映射：
 * - 所有有 `at: string` 的拍按字典序全书排序，依次赋整数序号 `(i + 1) * KEY_STEP`，并保留 `rawAt`；
 * - 世界线、切口、子线共同过去、一场戏、标签（解析 `mergedInto`）、视角（解析 `mergedInto`）、待定决策（未落选）、
 *   讲述（正文/细纲、生效标记、分场与补叙）均忠实按 `plot.beats` 合同投影；
 * - 后端私有存储的 `placement`（`crossOrder` + `freePositions`）按当前查看的线注入 `BeatState`。
 */
export function projectToBeatState(
    snapshot: WorldBeatsSnapshot,
    activeLine: string = MAIN_LINE,
    dismissedPairs: readonly (readonly [string, string])[] = [],
): BeatState {
    const view = createBrowserCanonReadView(snapshot, activeLine);
    const discarded = discardedBeatIds(view);
    const {volumes, chapters} = projectChaptersAndVolumes(snapshot);

    // 1. 世界线表：主线恒在最前
    const worlds: BeatWorld[] = [
        {id: MAIN_LINE, name: bt("mainLine"), parentId: null, forkBeatId: null},
        ...snapshot.lines
            .filter((item) => item.id !== MAIN_LINE)
            .map((item) => ({
                id: item.id,
                name: item.name || item.id,
                parentId: item.parent || MAIN_LINE,
                forkBeatId: item.cut || null,
            })),
    ];

    // 计算哪些拍是子线的分叉切口，以及哪些祖先拍在子线共同过去里共享
    const forkChildByCut = new Map<string, string>();
    const childCutLimitsByParent = new Map<string, string>();
    const changesById = new Map(snapshot.changes.map((c) => [c.id, c] as const));
    for (const line of snapshot.lines) {
        if (line.id === MAIN_LINE || !line.cut) continue;
        if (!forkChildByCut.has(line.cut)) forkChildByCut.set(line.cut, line.id);
        const cutBeat = changesById.get(line.cut);
        if (cutBeat?.at !== undefined) {
            const parent = line.parent || MAIN_LINE;
            const prev = childCutLimitsByParent.get(parent);
            if (prev === undefined || cutBeat.at > prev) childCutLimitsByParent.set(parent, cutBeat.at);
        }
    }

    // 2. 视角与标签目录（沿 mergedInto 解析）
    const resolvedPerspectives = listPerspectives(view);
    const perspectives: BeatPerspective[] = resolvedPerspectives.map((p) => {
        const link = p.data.link;
        let linkKind: BeatPerspective["linkKind"];
        let linkTarget: string | undefined;
        if (link) {
            if (link.kind === "person") {
                linkKind = "character";
                linkTarget = snapshot.entryById.get(link.entry)?.name ?? link.entry;
            } else if (link.kind === "place") {
                linkKind = "location";
                linkTarget = snapshot.entryById.get(link.entry)?.name ?? link.entry;
            } else if (link.kind === "theme") {
                linkKind = "topic";
                linkTarget = link.text;
            }
        }
        return {
            id: p.id,
            name: p.data.name,
            hue: paletteHueOf(p.paletteColor),
            order: p.data.order,
            ...(linkKind === undefined ? {} : {linkKind}),
            ...(linkTarget === undefined ? {} : {linkTarget}),
            startChapterId: p.data.start ?? null,
            retiredChapterId: p.data.retired ?? null,
        };
    });

    const resolvedLabels = listLabels(view);
    const tags: BeatTag[] = resolvedLabels.map((l, idx) => ({
        id: l.id,
        name: l.data.name,
        hue: paletteHueOf(l.paletteColor),
        tier: idx === 0 ? "main" : "side",
        hidden: l.data.hidden,
    }));

    // 3. 一场戏
    const sceneRecords = snapshot.recordsByKind[RECORD_IDS.beatScene] ?? [];
    const sceneMap = new Map(sceneRecords.map((r) => [r.id, r] as const));
    const scenes: BeatScene[] = sceneRecords
        .filter((r) => r.deleted !== true)
        .map((r) => {
            const data = r.data as BeatSceneData;
            const placeName = data.place === undefined
                ? undefined
                : "entry" in data.place
                    ? (snapshot.entryById.get(data.place.entry)?.name ?? data.place.entry)
                    : data.place.label;
            return {
                id: r.id,
                title: data.title,
                ...(placeName === undefined || placeName === "" ? {} : {place: placeName}),
            };
        });

    // 4. 待定决策与候选映射
    const decisionByBeat = new Map<string, {readonly decisionId: string; readonly optionId: string}>();
    const decisions: BeatDecision[] = [];
    for (const d of snapshot.decisions) {
        const groups = (d as {readonly groups?: readonly {readonly id: string; readonly label?: string; readonly changes: readonly string[]}[]}).groups;
        if (!groups || groups.length === 0) continue;
        const resolvedOptionId = d.status === "decided" ? ((d as {readonly chosen?: string}).chosen ?? null) : null;
        if (d.status === "pending") {
            for (const g of groups) {
                for (const cid of g.changes) {
                    decisionByBeat.set(cid, {decisionId: d.id, optionId: g.id});
                }
            }
        }
        decisions.push({
            id: d.id,
            question: d.text,
            tagId: null,
            options: groups.map((g, i) => ({
                id: g.id,
                label: g.label || bt("option", {i: i + 1}),
                beatIds: [...g.changes],
            })),
            resolvedOptionId,
        });
    }

    // 5. 全书活拍按 `at` 字典序分配有序数值键
    const liveChanges = snapshot.changes.filter((c) => c.status !== "undone" && !discarded.has(c.id) && c.nature !== "fork");
    const orderedChanges = liveChanges
        .filter((c) => c.at !== undefined)
        .sort((a, b) => (a.at! < b.at! ? -1 : a.at! > b.at! ? 1 : compareIds(a.id, b.id)));
    const rankById = new Map<string, number>();
    orderedChanges.forEach((c, idx) => rankById.set(c.id, (idx + 1) * KEY_STEP));

    // 6. 拍上的摆放
    const linePlacement = linePlacementOf(snapshot.placement, activeLine);

    // 7. 讲述映射（用于拍的样子与编辑一拍的“讲述”一栏）
    const tellingClassById = new Map<string, TellingItem>();
    for (const item of snapshot.tellings) {
        if (item.owner.kind === "change") tellingClassById.set(item.telling.id, item);
    }
    const perspectiveMap = new Map((snapshot.recordsByKind[RECORD_IDS.perspective] ?? []).map((r) => [r.id, r] as const));
    const tellings: Telling[] = [];
    for (const c of liveChanges) {
        for (const t of c.told) {
            if (t.edge !== undefined || (t.source !== "chapter" && t.source !== "outline")) continue;
            if (!t.chapter) continue;
            const item = tellingClassById.get(t.id);
            const rawPov = tellingPerspectiveIdOf(t);
            const resolvedPov = rawPov ? resolveRecord(perspectiveMap, rawPov) : null;
            const perspectiveId = resolvedPov && resolvedPov.state !== "deleted" ? resolvedPov.record.id : "";
            const isEffectiveWritten = item !== undefined && isWrittenTelling(item);
            const isLostProse = t.source === "chapter" && !isEffectiveWritten;
            const lostReason = isLostProse
                ? (item?.located.kind === "elsewhere"
                    ? bt("theLinkedSentenceWasMovedElsewhere")
                    : item?.located.kind === "lost"
                        ? bt("theLinkedSentenceIsNoLonger")
                        : bt("theLinkToTheProseIs"))
                : undefined;
            tellings.push({
                id: t.id,
                beatId: c.id,
                chapterId: t.chapter,
                order: t.order ?? 1,
                perspectiveId,
                source: t.source,
                written: isEffectiveWritten,
                writtenEffective: isEffectiveWritten,
                ...(lostReason === undefined ? {} : {lostReason}),
                flashback: item?.class === "flashback",
                breakBefore: explicitSceneBreakOf(t),
            });
        }
    }

    // 8. 拍表投影
    const liveIds = new Set(liveChanges.map((c) => c.id));
    const beats: Beat[] = liveChanges.map((c) => {
        const ownedLine = changeLine(c);
        const at = rankById.get(c.id) ?? null;
        const rawScene = beatSceneIdOf(c);
        const resolvedScene = rawScene ? resolveRecord(sceneMap, rawScene) : null;
        const sceneId = resolvedScene && resolvedScene.state !== "deleted" ? resolvedScene.record.id : undefined;

        const derivedPlace = beatPlace(view, c);
        let explicitPlace: string | undefined;
        if (!derivedPlace.inherited && derivedPlace.place !== null) {
            explicitPlace = "entry" in derivedPlace.place
                ? (snapshot.entryById.get(derivedPlace.place.entry)?.name ?? derivedPlace.place.entry)
                : derivedPlace.place.label;
        }

        const resolvedBeatLabels = beatLabels(view, c);
        const participants: string[] = [];
        for (const member of c.cast ?? []) {
            // 仅把实际在场（`present`）投影进 `participants`，`mentioned`（仅提及）不混入在场列表，
            // 编辑在场人物时由 `beat-edit-host.ts` 原样保留原有 `mentioned` 成员与马甲 `as`。
            if (member.role === "mentioned") continue;
            if (member.who) {
                const name = snapshot.entryById.get(member.who)?.name ?? member.who;
                if (!participants.includes(name)) participants.push(name);
            } else if (member.label && !participants.includes(member.label)) {
                participants.push(member.label);
            }
        }

        const canonChanges = c.patches.map((p) => {
            const entryName = snapshot.entryById.get(p.at.entry)?.name ?? p.at.entry;
            return `${entryName}.${p.at.path}`;
        });

        const causes: BeatCause[] = (c.causedBy ?? [])
            .filter((item) => liveIds.has(item.change))
            .map((item) => {
                const src = changesById.get(item.change);
                const srcLine = src ? changeLine(src) : MAIN_LINE;
                const crossWorld = srcLine !== ownedLine && !(ownedLine !== MAIN_LINE && srcLine === MAIN_LINE && src?.at !== undefined);
                return {
                    beatId: item.change,
                    ...(item.note ? {note: item.note} : {}),
                    ...(crossWorld ? {crossWorld: true} : {}),
                };
            });

        const opening = (c.marks ?? []).some((m) => m.kind === MARK_IDS.opening);
        const ending = (c.marks ?? []).some((m) => m.kind === MARK_IDS.ending);
        const forkToWorldId = forkChildByCut.get(c.id);
        const maxChildCut = childCutLimitsByParent.get(ownedLine);
        const sharedInChildren = maxChildCut !== undefined && c.at !== undefined && c.at <= maxChildCut;
        const dec = decisionByBeat.get(c.id);
        const canvasPos = at === null ? linePlacement.freePositions[c.id] : undefined;

        return {
            id: c.id,
            text: c.text,
            ...(c.description ? {description: c.description} : {}),
            certainty: c.certainty === "idea" ? "idea" : "settled",
            ...(c.booked === true ? {booked: true} : {}),
            ...(c.nature === "narration" ? {nature: "narration" as const} : {}),
            ...(c.status === "held" ? {held: true, heldReason: bt("undecided")} : {}),
            worldId: ownedLine,
            ...(sharedInChildren ? {sharedInChildren: true} : {}),
            ...(forkToWorldId ? {forkToWorldId} : {}),
            at,
            ...(c.at !== undefined ? {rawAt: c.at} : {}),
            ...(sceneId ? {sceneId} : {}),
            when: mapStatements(c.when),
            causes,
            tags: resolvedBeatLabels.map((l) => l.id),
            participants,
            ...(explicitPlace ? {place: explicitPlace} : {}),
            canonChanges,
            ...(c.standalone ? {standalone: true} : {}),
            ...(opening ? {opening: true} : {}),
            ...(ending ? {ending: true} : {}),
            ...(dec ? {decisionId: dec.decisionId, decisionOptionId: dec.optionId} : {}),
            ...(canvasPos ? {canvasPos} : {}),
        };
    });

    return {
        bookTitle: snapshot.bookTitle,
        worlds,
        volumes,
        chapters,
        perspectives,
        tags,
        scenes,
        beats,
        tellings,
        decisions,
        time: {
            calendar: snapshot.calendar,
            ...(snapshot.dayOne === undefined ? {} : {dayOne: snapshot.dayOne}),
            fuzzy: snapshot.fuzzy,
        },
        entryNames: new Map(snapshot.entries.map((entry) => [entry.id, entry.name] as const)),
        ...(linePlacement.crossOrder.length > 0 ? {crossOrder: linePlacement.crossOrder} : {}),
        ...(dismissedPairs.length > 0 ? {noSuggestPairs: dismissedPairs} : {}),
    };
}

/**
 * 把剧情插件组合失败或内核写入失败格式化为作者可读的简体中文原因（docs/specs/plot/beats.md 失败与恢复表）。
 * 不把失败码给作者看：认不出的写服务给的说明，说明是内部写法时写“没有成功”。
 */
export function formatBeatFailure(failure: BeatComposeFailure | CanonFailure, snapshot?: WorldBeatsSnapshot | null): string {
    const code = failure.code;
    const params = "params" in failure ? (failure.params as Readonly<Record<string, unknown>> | undefined) : undefined;
    const beatTitle = (id: unknown): string => {
        if (typeof id !== "string" || !snapshot) return typeof id === "string" ? id : "";
        const found = snapshot.changes.find((c) => c.id === id);
        return found ? bt("quoted", {value: found.text}) : id;
    };

    switch (code) {
        case "order-blocked": {
            const blocker = beatTitle(params?.blockedBy);
            return blocker ? bt("cantMovePast", {blocker}) : bt("cantMovePastACauseOr");
        }
        case "fork-cut":
        case "line-out-of-bounds":
            return bt("aBeatOnABranchCant");
        case "fork-beat":
            return bt("aWorldLineForksFromOr");
        case "beat-written": {
            const chapter = params?.chapter;
            const idx = typeof chapter === "string" && snapshot ? snapshot.chapters.findIndex((c) => c.id === chapter) : -1;
            return idx >= 0 ? bt("alreadyWrittenInTheProseOf", {value: idx + 1}) : bt("alreadyWrittenInTheProseSo");
        }
        case "decision-beat":
            return bt("thisBeatBelongsToTheOption");
        case "simultaneous-linked": {
            const linked = beatTitle(params?.linkedBeat);
            return linked ? bt("cantBeSimultaneousWithWhichIs", {linked}) : bt("cantBeSimultaneousWithItsOwn");
        }
        case "scene-line":
            return bt("theSceneIsNotOnThis");
        case "scene-join":
            return bt("theseBeatsCantBeMergedInto");
        case "telling-written":
            return bt("thisPartIsAlreadyWrittenIn");
        case "chapter-not-empty": {
            const innerDetail = (failure as {readonly detail?: {readonly detail?: string} | string}).detail;
            if (typeof innerDetail === "object" && innerDetail !== null && typeof innerDetail.detail === "string" && innerDetail.detail.trim() !== "") {
                return innerDetail.detail;
            }
            if (params?.reason === "has-written-telling") return bt("thisChapterHasTellingsAlready");
            return bt("thisChapterAlreadyHasProseOr");
        }
        case "name-too-long":
            return bt("theNameIsTooLong");
        case "volume-not-empty":
            return bt("thisVolumeStillHasChaptersSo");
        case "perspective-in-use": {
            const count = typeof params?.count === "number" ? params.count : 0;
            const earliest = typeof params?.earliestChapter === "string" ? params.earliestChapter : null;
            const idx = earliest && snapshot ? snapshot.chapters.findIndex((c) => c.id === earliest) : -1;
            if (count > 0 && idx >= 0) return bt("tellingsIncludingOneInChapterUse", {value: idx + 1, total: count});
            if (count > 0) return bt("tellingsUseThisPov", {count});
            return bt("someTellingsStillUseThisPov");
        }
        case "perspective-chapters":
            return bt("thePovsStartOrRetirementChapter");
        case "invalid-telling": {
            const inner = (failure as {readonly detail?: unknown; readonly message?: unknown}).detail;
            const msg = typeof inner === "string" ? inner : "";
            if (msg.includes("written-telling-moved")) return bt("alreadyWrittenInTheProseIt");
            return msg || bt("thisTellingCantBeChangedThat");
        }
        case "name-taken":
            return typeof params?.name === "string" ? bt("anItemNamedAlreadyExists", {name: params.name}) : bt("thatNameIsTaken");
        case "label-unknown":
            return bt("theTagDoesntExistOrWas");
        case "note-changed":
            return bt("noteChangedElsewhere");
        case "invalid-certainty":
            return bt("undoHappenedFirst");
        case "candidate-certainty":
            return bt("decisionOptionsBecomeSettledWhen");
        case "invalid-causal":
            return bt("thisCausalLinkIsntValidLoop");
        case "causal-inverted":
            return bt("theCauseComesAfterTheEffect");
        case "adjust-mismatch":
            return bt("theWorldWasUpdatedPleaseConfirm");
        case "version-conflict":
            return bt("theWorldWasChangedElsewherePlease");
        case "too-large":
            return bt("thisChangeIsTooLargeFor");
        case "line-ended":
            return bt("thisWorldLineHasEndedNothing");
        case "line-taken":
            return bt("thisWorldLineWasJustCreated");
        case "line-not-found":
            return bt("thisWorldLineIsGone");
        case "has-dependents":
            return bt("laterRevisionsDependOnThisChange");
        case "invalid-input": {
            if (params?.field === "text") return bt("theSentenceCantBeEmptyOr");
            if (params?.field === "description") return bt("theDescriptionCantBeLongerThan");
            if (params?.field === "name") return bt("theNameCantBeEmptyOr");
            if (params?.field === "endAt") return bt("pickTheBeatItEndsAt");
            return bt("theInputIsntValid");
        }
        default: {
            const known = (FAILURE_TEXTS as Readonly<Record<string, WriteFailureKey | undefined>>)[code];
            if (known !== undefined) return writeFailureWords(known);
            const {detail, message, problems: given} = failure as {readonly detail?: unknown; readonly message?: unknown; readonly problems?: readonly {readonly code?: unknown; readonly message?: unknown}[]};
            const problems = Array.isArray(given) ? given : [];
            const why = problems.map((problem) => (PROBLEM_TEXTS as Readonly<Record<string, WriteFailureKey | undefined>>)[String(problem.code)]).find((key) => key !== undefined);
            return readableDetail(detail) ?? readableDetail(message) ?? readableDetail(problems[0]?.message) ?? writeFailureWords(why ?? (code === "validation-failed" ? "writeFailure.rejected" : "writeFailure.other"));
        }
    }
}
