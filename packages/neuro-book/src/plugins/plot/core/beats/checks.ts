/**
 * 拍、一场戏、视角与标签的检查与不变量诊断（docs/specs/plot/beats.md 输出 19、20）：
 * - 输出 19（4 种）：孤立的拍、写了没下文、没有起因、没排先后；Agent 的 `canon.changes({causal})` 与前三种共用同一份判断。
 * - 输出 20（9 种）：一场戏的跨度/跨线/少于两拍、同时组不挨着、够不着的前因、落选的前因、退役后的讲述、已删视角与已删一场戏。
 *
 * 本模块是纯函数，只依赖 `@notnotype/nb-canon/schema` 与 `../change-index`，不依赖 Node、DOM 或 `@notnotype/nb-canon` 主入口。
 */

import {changeLine, compareIds, MAIN_LINE, resolveRecord, timeGroups} from "@notnotype/nb-canon/schema";
import type {CanonReadView, DiagnosticCompute, Finding, Mark, PluginRecord, ReadPosition, StoryChange, Telling} from "@notnotype/nb-canon/schema";

import type {CausalCheckKind} from "nbook/plugins/canon/shared/contracts";

import {BEAT_DIAGNOSTIC_IDS, MARK_IDS, RECORD_IDS} from "../../shared/declarations";
import {effectiveTellings, isPositionFailure, positionKeyOf} from "../change-index";

/** 一拍的所属一场戏 id（`nbook.plot.inScene`）；没有时为 null。 */
export function beatSceneIdOf(beat: StoryChange): string | null {
    const mark = (beat.marks ?? []).find((item) => item.kind === MARK_IDS.inScene && typeof item.scene === "string");
    return mark === undefined ? null : (mark.scene as string);
}

/** 一条讲述的视角 id（`nbook.plot.tellingPerspective`）；没有时为 null。 */
export function tellingPerspectiveIdOf(telling: Telling): string | null {
    const mark = (telling.marks ?? []).find((item) => item.kind === MARK_IDS.tellingPerspective && typeof item.perspective === "string");
    return mark === undefined ? null : (mark.perspective as string);
}

const hasMark = (marks: readonly Mark[] | undefined, kind: string): boolean => (marks ?? []).some((mark) => mark.kind === kind);

/** 按视图算当前正文里已经生效定位的正文讲述所属的拍 id 集合。 */
function writtenBeatIds(view: CanonReadView): Set<string> {
    const written = new Set<string>();
    for (const item of effectiveTellings(view)) {
        if (item.owner.kind === "change" && item.telling.source === "chapter" && item.located.kind === "found") {
            written.add(item.owner.id);
        }
    }
    return written;
}

/** 所有落选备选拍的 id（已定、被取代决策里未选中组的成员，以及放弃决策里全部组的成员；canon.model 输出 48）。 */
export function discardedBeatIds(view: CanonReadView): Set<string> {
    const discarded = new Set<string>();
    for (const decision of view.decisions()) {
        if (decision.groups === undefined || decision.groups.length === 0) continue;
        if (decision.status === "dropped") {
            for (const group of decision.groups) for (const id of group.changes) discarded.add(id);
        } else if (decision.status === "decided" || decision.status === "superseded") {
            for (const group of decision.groups) {
                if (group.id === decision.chosen) continue;
                for (const id of group.changes) discarded.add(id);
            }
        }
    }
    return discarded;
}

/** 生效、在这条线视图里、非落选的拍及其后果索引（输出 19 四种诊断与 Agent `causal` 筛选共用）。 */
function activeGraph(view: CanonReadView) {
    const beats = view.changes({status: "active", inView: view.line, discarded: false});
    const hasEffect = new Set<string>();
    for (const beat of beats) {
        for (const cause of beat.causedBy ?? []) hasEffect.add(cause.change);
    }
    return {beats, hasEffect};
}

/** 一拍是否有至少一条有效（未撤销）前因：含跨世界线前因。 */
function hasActiveCause(view: CanonReadView, beat: StoryChange): boolean {
    if (beat.causedBy === undefined || beat.causedBy.length === 0) return false;
    return beat.causedBy.some((cause) => {
        const target = view.object({kind: "change", id: cause.change}) as StoryChange | undefined;
        return target !== undefined && target.status !== "undone";
    });
}

function beatFinding(view: CanonReadView, beat: StoryChange, params: Readonly<Record<string, string | number>> = {}): Finding {
    return {
        key: {objects: [{kind: "change", id: beat.id}], line: view.line},
        objects: [{kind: "change", id: beat.id}],
        params,
        ...(beat.at === undefined ? {} : {at: {kind: "placement", placement: beat.at}}),
    };
}

/** 输出 19：孤立的拍。 */
export const beatIsolated: DiagnosticCompute = (view) => {
    const {beats, hasEffect} = activeGraph(view);
    const findings: Finding[] = [];
    for (const beat of beats) {
        if (beat.standalone === true) continue;
        if (hasActiveCause(view, beat) || hasEffect.has(beat.id)) continue;
        findings.push(beatFinding(view, beat));
    }
    return findings;
};

/** 输出 19：写了没下文。 */
export const beatDanglingWritten: DiagnosticCompute = (view) => {
    const {beats, hasEffect} = activeGraph(view);
    const written = writtenBeatIds(view);
    const findings: Finding[] = [];
    for (const beat of beats) {
        if (beat.certainty === "idea" || !written.has(beat.id)) continue;
        if (!hasActiveCause(view, beat) || hasEffect.has(beat.id)) continue;
        if (hasMark(beat.marks, MARK_IDS.ending)) continue;
        findings.push(beatFinding(view, beat));
    }
    return findings;
};

/** 输出 19：没有起因。 */
export const beatRootless: DiagnosticCompute = (view) => {
    const {beats, hasEffect} = activeGraph(view);
    const findings: Finding[] = [];
    for (const beat of beats) {
        if (hasActiveCause(view, beat) || !hasEffect.has(beat.id)) continue;
        if (hasMark(beat.marks, MARK_IDS.opening) || beat.nature === "narration") continue;
        findings.push(beatFinding(view, beat));
    }
    return findings;
};

/** 输出 19：没排先后。 */
export const beatUnordered: DiagnosticCompute = (view) => {
    const {beats} = activeGraph(view);
    const findings: Finding[] = [];
    for (const beat of beats) {
        if (beat.at !== undefined) continue;
        findings.push(beatFinding(view, beat));
    }
    return findings;
};

/**
 * Agent `canon.changes({causal})` 用的筛选（canon.agent-tools 输出 23b）：与输出 19 的三种诊断共用同一份判据，并按读取位置截断
 * （无先后键的拍不截断；有先后键的只留不晚于读取位置的）。
 */
export function causalCheckMatches(view: CanonReadView, kind: CausalCheckKind, position: ReadPosition): ReadonlySet<string> {
    const compute = kind === "isolated" ? beatIsolated : kind === "rootless" ? beatRootless : beatDanglingWritten;
    const limit = positionKeyOf(view, position);
    const findings = compute(view, position, "planned");
    const matched = new Set<string>();
    for (const finding of findings) {
        const ref = finding.objects[0];
        if (ref === undefined || ref.kind !== "change") continue;
        if (limit !== null && finding.at?.kind === "placement") {
            const key = view.eventKey(ref.id, "planned");
            if (key !== null && view.compareKeys(key, limit) > 0) continue;
        }
        matched.add(ref.id);
    }
    return matched;
}

/* ---------- 输出 20：插件不变量与别的提示 ---------- */

/** 把一个种类的记录装进 id -> PluginRecord 的表（供 `resolveRecord` 用）。 */
function recordMap(view: CanonReadView, kind: string): Map<string, PluginRecord> {
    return new Map(view.records(kind, true).map((record) => [record.id, record] as const));
}

/** 按先后再按 id 比较两拍（有先后的排在没先后的前面）。 */
function compareBeatOrder(left: StoryChange, right: StoryChange): number {
    if (left.at !== undefined && right.at !== undefined) {
        if (left.at !== right.at) return left.at < right.at ? -1 : 1;
    } else if (left.at !== undefined) {
        return -1;
    } else if (right.at !== undefined) {
        return 1;
    }
    return compareIds(left.id, right.id);
}

interface SceneSummary {
    readonly scene: PluginRecord;
    readonly members: readonly StoryChange[];
    /** 一场戏所在的线：成员为空时主线；否则取成员里先后最早的那一拍所在的线。 */
    readonly line: string;
}

/** 收集全部未删除一场戏的成员（未撤销、非落选，设想与待定都算）及各自归属线。 */
function sceneSummaries(view: CanonReadView): {readonly scenes: readonly SceneSummary[]; readonly liveSceneIds: ReadonlySet<string>; readonly allLive: readonly StoryChange[]} {
    const discarded = discardedBeatIds(view);
    const allLive = view.allChanges().filter((beat) => beat.status !== "undone" && !discarded.has(beat.id));
    const records = view.records(RECORD_IDS.beatScene, false);
    const liveSceneIds = new Set(records.map((record) => record.id));
    const membersByScene = new Map<string, StoryChange[]>();
    for (const beat of allLive) {
        const sceneId = beatSceneIdOf(beat);
        if (sceneId === null || !liveSceneIds.has(sceneId)) continue;
        const list = membersByScene.get(sceneId);
        if (list === undefined) membersByScene.set(sceneId, [beat]);
        else list.push(beat);
    }
    const scenes: SceneSummary[] = records.map((scene) => {
        const members = (membersByScene.get(scene.id) ?? []).sort(compareBeatOrder);
        const line = members.length === 0 ? MAIN_LINE : changeLine(members[0]!);
        return {scene, members, line};
    });
    return {scenes, liveSceneIds, allLive};
}

/** 输出 20：一场戏的成员少于两拍（只在场所在的线上报）。 */
export const sceneSingle: DiagnosticCompute = (view) => {
    const {scenes} = sceneSummaries(view);
    const findings: Finding[] = [];
    for (const {scene, members, line} of scenes) {
        if (line !== view.line || members.length >= 2) continue;
        findings.push({
            key: {objects: [{kind: "record", id: scene.id}]},
            objects: [{kind: "record", id: scene.id}],
            params: {count: members.length},
        });
    }
    return findings;
};

/** 输出 20：一场戏的成员不在同一条线上（只在场所在的线上报）。 */
export const sceneLineMixed: DiagnosticCompute = (view) => {
    const {scenes} = sceneSummaries(view);
    const findings: Finding[] = [];
    for (const {scene, members, line} of scenes) {
        if (line !== view.line || members.length < 2) continue;
        const lines = new Set(members.map(changeLine));
        if (lines.size <= 1) continue;
        findings.push({
            key: {objects: [{kind: "record", id: scene.id}]},
            objects: [{kind: "record", id: scene.id}],
            params: {lines: lines.size},
        });
    }
    return findings;
};

/**
 * 输出 20：一场戏的跨度里有输出 9 不允许的拍（只在场所在的线上报）。
 * 跨度里允许：这一场的成员、与这一场某个成员同时的拍、属于别的未删除一场戏的成员；其余有先后的拍夹在跨度里即报。
 */
export const sceneSpanBroken: DiagnosticCompute = (view) => {
    const {scenes, liveSceneIds, allLive} = sceneSummaries(view);
    const relevant = scenes.filter((item) => item.line === view.line);
    if (relevant.length === 0) return [];
    const groups = timeGroups(new Map(allLive.map((beat) => [beat.id, beat] as const)));
    const discarded = discardedBeatIds(view);
    const lineBeats = view.changes({inView: view.line, discarded: false}).filter((beat) => beat.status !== "undone" && !discarded.has(beat.id) && beat.at !== undefined);
    const findings: Finding[] = [];
    for (const {scene, members} of relevant) {
        const ordered = members.filter((beat) => beat.at !== undefined);
        if (ordered.length < 2) continue;
        const minAt = ordered[0]!.at!;
        const maxAt = ordered.at(-1)!.at!;
        const memberIds = new Set(members.map((beat) => beat.id));
        const memberGroups = new Set<string>();
        for (const beat of members) {
            const g = groups.groupOf(beat.id);
            if (g !== undefined) memberGroups.add(g);
        }
        const intruder = lineBeats.find((beat) => {
            if (beat.at! <= minAt || beat.at! >= maxAt) return false;
            if (memberIds.has(beat.id)) return false;
            const g = groups.groupOf(beat.id);
            if (g !== undefined && memberGroups.has(g)) return false;
            const otherScene = beatSceneIdOf(beat);
            if (otherScene !== null && liveSceneIds.has(otherScene)) return false;
            return true;
        });
        if (intruder === undefined) continue;
        findings.push({
            key: {objects: [{kind: "record", id: scene.id}]},
            objects: [{kind: "record", id: scene.id}, {kind: "change", id: intruder.id}],
            params: {intruder: intruder.id},
        });
    }
    return findings;
};

/** 输出 20：同时组的拍在先后上不挨着（中间夹着组外有先后的拍）；一组一条。 */
export const beatSimultaneousApart: DiagnosticCompute = (view) => {
    const discarded = discardedBeatIds(view);
    const ordered = view.changes({inView: view.line, discarded: false})
        .filter((beat) => beat.status !== "undone" && !discarded.has(beat.id) && beat.at !== undefined)
        .sort(compareBeatOrder);
    if (ordered.length < 3) return [];
    const groups = timeGroups(new Map(ordered.map((beat) => [beat.id, beat] as const)));
    const spans = new Map<string, {first: number; last: number; count: number; earliest: StoryChange}>();
    for (let index = 0; index < ordered.length; index += 1) {
        const beat = ordered[index]!;
        const group = groups.groupOf(beat.id);
        if (group === undefined) continue;
        const prev = spans.get(group);
        if (prev === undefined) spans.set(group, {first: index, last: index, count: 1, earliest: beat});
        else {
            prev.last = index;
            prev.count += 1;
        }
    }
    const findings: Finding[] = [];
    for (const span of spans.values()) {
        if (span.count < 2 || span.last - span.first + 1 === span.count) continue;
        findings.push({
            key: {objects: [{kind: "change", id: span.earliest.id}], line: view.line},
            objects: [{kind: "change", id: span.earliest.id}],
            params: {gap: span.last - span.first + 1 - span.count},
            at: {kind: "placement", placement: span.earliest.at!},
        });
    }
    return findings;
};

/** 某条线的所有祖先线（含自身；沿 `parent` 走到主线）。 */
function ancestorsOf(view: CanonReadView, line: string): Set<string> {
    const byId = new Map(view.lines().map((item) => [item.id, item.parent] as const));
    const seen = new Set<string>([line]);
    let current = line;
    while (current !== MAIN_LINE) {
        const parent = byId.get(current);
        if (parent === undefined || seen.has(parent)) break;
        seen.add(parent);
        current = parent;
    }
    return seen;
}

/** 输出 20：前因在后果所在线的子孙线或旁支线上（够不着的前因）；一条边一条。 */
export const beatUnreachableCause: DiagnosticCompute = (view) => {
    const discarded = discardedBeatIds(view);
    const beats = view.changes({inView: view.line, discarded: false}).filter((beat) => beat.status !== "undone" && !discarded.has(beat.id));
    const ancestorCache = new Map<string, Set<string>>();
    const ancestors = (line: string): Set<string> => {
        let found = ancestorCache.get(line);
        if (found === undefined) {
            found = ancestorsOf(view, line);
            ancestorCache.set(line, found);
        }
        return found;
    };
    const findings: Finding[] = [];
    for (const beat of beats) {
        const effectLine = changeLine(beat);
        const reachable = ancestors(effectLine);
        const seen = new Set<string>();
        for (const cause of beat.causedBy ?? []) {
            if (seen.has(cause.change)) continue;
            seen.add(cause.change);
            const target = view.object({kind: "change", id: cause.change}) as StoryChange | undefined;
            if (target === undefined || target.status === "undone") continue;
            const causeLine = changeLine(target);
            if (reachable.has(causeLine)) continue;
            findings.push({
                key: {objects: [{kind: "change", id: beat.id}, {kind: "change", id: cause.change}]},
                objects: [{kind: "change", id: beat.id}, {kind: "change", id: cause.change}],
                params: {causeLine, effectLine},
                ...(beat.at === undefined ? {} : {at: {kind: "placement", placement: beat.at}}),
            });
        }
    }
    return findings;
};

/** 输出 20：前因是落选的备选；一条边一条。 */
export const beatDiscardedCause: DiagnosticCompute = (view) => {
    const discarded = discardedBeatIds(view);
    if (discarded.size === 0) return [];
    const beats = view.changes({inView: view.line, discarded: false}).filter((beat) => beat.status !== "undone" && !discarded.has(beat.id));
    const findings: Finding[] = [];
    for (const beat of beats) {
        const seen = new Set<string>();
        for (const cause of beat.causedBy ?? []) {
            if (seen.has(cause.change) || !discarded.has(cause.change)) continue;
            seen.add(cause.change);
            findings.push({
                key: {objects: [{kind: "change", id: beat.id}, {kind: "change", id: cause.change}]},
                objects: [{kind: "change", id: beat.id}, {kind: "change", id: cause.change}],
                params: {},
                ...(beat.at === undefined ? {} : {at: {kind: "placement", placement: beat.at}}),
            });
        }
    }
    return findings;
};

/** 输出 20：讲述的章在它的视角退役那一章之后；一条讲述一条。 */
export const perspectiveAfterRetired: DiagnosticCompute = (view) => {
    const perspectives = recordMap(view, RECORD_IDS.perspective);
    const chapterIndex = new Map(view.chapters.map((chapter, index) => [chapter, index] as const));
    const discarded = discardedBeatIds(view);
    const beats = view.changes({inView: view.line, discarded: false}).filter((beat) => beat.status !== "undone" && !discarded.has(beat.id));
    const findings: Finding[] = [];
    for (const beat of beats) {
        for (const telling of beat.told) {
            if (telling.chapter === undefined) continue;
            const tellingChapter = chapterIndex.get(telling.chapter);
            if (tellingChapter === undefined) continue;
            const rawId = tellingPerspectiveIdOf(telling);
            if (rawId === null) continue;
            const resolved = resolveRecord(perspectives, rawId);
            if (resolved.state === "deleted") continue;
            const retired = (resolved.record.data as {retired?: unknown} | null | undefined)?.retired;
            if (typeof retired !== "string") continue;
            const retiredChapter = chapterIndex.get(retired);
            if (retiredChapter === undefined || tellingChapter <= retiredChapter) continue;
            findings.push({
                key: {telling: telling.id},
                objects: [{kind: "change", id: beat.id}, {kind: "record", id: resolved.record.id}],
                params: {perspective: resolved.record.id, retired, chapter: telling.chapter},
                at: {kind: "telling", telling: telling.id},
            });
        }
    }
    return findings;
};

/** 输出 20：讲述的视角标注解析以后指向已删除的视角；一条讲述一条。 */
export const tellingPerspectiveDeleted: DiagnosticCompute = (view) => {
    const perspectives = recordMap(view, RECORD_IDS.perspective);
    const discarded = discardedBeatIds(view);
    const beats = view.changes({inView: view.line, discarded: false}).filter((beat) => beat.status !== "undone" && !discarded.has(beat.id));
    const findings: Finding[] = [];
    for (const beat of beats) {
        for (const telling of beat.told) {
            const rawId = tellingPerspectiveIdOf(telling);
            if (rawId === null) continue;
            const resolved = resolveRecord(perspectives, rawId);
            if (resolved.state !== "deleted") continue;
            findings.push({
                key: {telling: telling.id},
                objects: [{kind: "change", id: beat.id}],
                params: {perspective: rawId},
                at: {kind: "telling", telling: telling.id},
            });
        }
    }
    return findings;
};

/** 输出 20：拍的 `nbook.plot.inScene` 指向已删除的一场戏；一拍一条。 */
export const beatSceneDeleted: DiagnosticCompute = (view) => {
    const scenes = recordMap(view, RECORD_IDS.beatScene);
    const discarded = discardedBeatIds(view);
    const beats = view.changes({inView: view.line, discarded: false}).filter((beat) => beat.status !== "undone" && !discarded.has(beat.id));
    const findings: Finding[] = [];
    for (const beat of beats) {
        const sceneId = beatSceneIdOf(beat);
        if (sceneId === null) continue;
        const resolved = resolveRecord(scenes, sceneId);
        if (resolved.state !== "deleted") continue;
        findings.push({
            key: {objects: [{kind: "change", id: beat.id}]},
            objects: [{kind: "change", id: beat.id}],
            params: {scene: sceneId},
            ...(beat.at === undefined ? {} : {at: {kind: "placement", placement: beat.at}}),
        });
    }
    return findings;
};

/** 剧情插件登记给 canon 的 13 种拍/场/视角检查与不变量诊断的计算，按诊断 id。 */
export function beatCheckDiagnostics(): Readonly<Record<string, DiagnosticCompute>> {
    return {
        [BEAT_DIAGNOSTIC_IDS.isolated]: beatIsolated,
        [BEAT_DIAGNOSTIC_IDS.danglingWritten]: beatDanglingWritten,
        [BEAT_DIAGNOSTIC_IDS.rootless]: beatRootless,
        [BEAT_DIAGNOSTIC_IDS.unordered]: beatUnordered,
        [BEAT_DIAGNOSTIC_IDS.sceneSpanBroken]: sceneSpanBroken,
        [BEAT_DIAGNOSTIC_IDS.sceneLineMixed]: sceneLineMixed,
        [BEAT_DIAGNOSTIC_IDS.sceneSingle]: sceneSingle,
        [BEAT_DIAGNOSTIC_IDS.simultaneousApart]: beatSimultaneousApart,
        [BEAT_DIAGNOSTIC_IDS.unreachableCause]: beatUnreachableCause,
        [BEAT_DIAGNOSTIC_IDS.discardedCause]: beatDiscardedCause,
        [BEAT_DIAGNOSTIC_IDS.perspectiveAfterRetired]: perspectiveAfterRetired,
        [BEAT_DIAGNOSTIC_IDS.tellingPerspectiveDeleted]: tellingPerspectiveDeleted,
        [BEAT_DIAGNOSTIC_IDS.beatSceneDeleted]: beatSceneDeleted,
    };
}

// re-export for convenience so callers don't duplicate position check
export {isPositionFailure};
