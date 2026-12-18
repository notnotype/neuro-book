/**
 * 章的写作指示的三项检查（docs/specs/plot/decisions.md 输出 8，提示）：视角人物不在场、补叙的那一拍对不上、写作指示反复出现。
 * 读写作指示快照表（`backend/store.ts`，宿主推进来的，落盘）。表是空的时没有东西可查，返回没有发现：没用写作指示的项目不该
 * 因此每次读待处理都标“不完整”。
 *
 * 逐章的两项（视角人物、补叙）只在这一章讲的那条线的视图上报：快照是章的，别的线的视图里算出同一条发现没有意义。
 * 相关的已定决策（挂在本章或视角人物上）追加进发现的对象里（输出 7 的后半句）。
 */

import {timeGroups} from "@notnotype/nb-canon/schema";
import type {CanonReadView, DiagnosticCompute, Finding, Mode, ObjectRef, ReadPosition, StoryChange} from "@notnotype/nb-canon/schema";

import {INSTRUCTION_DIAGNOSTIC_IDS, MARK_IDS} from "../shared/declarations";
import type {InstructionSnapshot} from "../shared/instructions";
import {allTellings, changeIndex, chapterOfPosition, isModeMember} from "./change-index";

/** 快照的来源（项目实例里的表）。 */
export interface InstructionSource {
    all(): readonly InstructionSnapshot[];
}

export function instructionDiagnostics(source: InstructionSource): Readonly<Record<string, DiagnosticCompute>> {
    return {
        [INSTRUCTION_DIAGNOSTIC_IDS.povAbsent]: (view, at, mode) => perChapter(view, at, mode, source, povAbsent),
        [INSTRUCTION_DIAGNOSTIC_IDS.flashbackMismatch]: (view, at, mode) => perChapter(view, at, mode, source, flashbackMismatch),
        [INSTRUCTION_DIAGNOSTIC_IDS.repeated]: (view, at, mode) => repeated(view, at, mode, source),
    };
}

/** 读取位置所在章的下标（初值是 -1：还没有章）。 */
function chapterIndexOf(view: CanonReadView, position: ReadPosition, mode: Mode): number {
    const chapter = chapterOfPosition(view, position, mode);
    return chapter === null ? -1 : view.chapters.indexOf(chapter);
}

/** 对每个已有快照、不晚于读取位置所在章、而且是这条线讲的章，各算一次。 */
function perChapter(view: CanonReadView, at: ReadPosition, mode: Mode, source: InstructionSource, check: (view: CanonReadView, snapshot: InstructionSnapshot, mode: Mode) => Finding[]): Finding[] {
    const now = chapterIndexOf(view, at, mode);
    return source.all().flatMap((snapshot) => {
        const index = view.chapters.indexOf(snapshot.chapter);
        if (index === -1 || index > now) return [];
        if (view.positionLine({kind: "chapter", chapter: snapshot.chapter, edge: "start"}) !== view.line) return [];
        return check(view, snapshot, mode);
    });
}

/** 这一章讲的各条线的视图（分段讲几条线的章取各段的线；线读不到的跳过）。 */
function segmentViews(view: CanonReadView, chapter: string): CanonReadView[] {
    const lines = [...new Set(view.chapterLines(chapter).map((segment) => view.readingLine(segment.line)))];
    return lines.flatMap((line) => {
        const on = line === view.line ? view : view.onLine(line);
        return "code" in on ? [] : [on];
    });
}

/** 本章有正文或细纲讲述的、属于当前模式成员的拍；各段的线合起来（decisions.md 输出 8）。 */
function chapterStoryBeats(view: CanonReadView, chapter: string, mode: Mode): StoryChange[] {
    const found = new Map<string, StoryChange>();
    for (const on of segmentViews(view, chapter)) {
        for (const change of changeIndex(on).byChapter.get(chapter) ?? []) {
            if (isModeMember(change, mode)) found.set(change.id, change);
        }
    }
    return [...found.values()];
}

/** 挂在本章或这些条目上的已定决策，追加进发现的对象里。 */
function relatedDecisions(view: CanonReadView, chapter: string, entries: readonly string[]): ObjectRef[] {
    return view.decisions({status: "decided"})
        .filter((decision) => decision.about.some((about) => (about.kind === "chapter" && about.id === chapter) || (about.kind === "entry" && entries.includes(about.id)) || (about.kind === "address" && entries.includes(about.at.entry))))
        .map((decision) => ({kind: "decision" as const, id: decision.id}));
}

/** 视角人物不在场：本章有正文或细纲讲述的拍，而视角人物在这些拍里都不在场；有没记参与者的拍时不知道，不报。 */
function povAbsent(view: CanonReadView, snapshot: InstructionSnapshot, mode: Mode): Finding[] {
    if (snapshot.pov === undefined) return [];
    const changes = chapterStoryBeats(view, snapshot.chapter, mode);
    if (changes.length === 0) return [];
    const views = segmentViews(view, snapshot.chapter);
    const counted = changes.filter((change) => change.booked !== true || change.patches.length === 0 || views.some((on) => on.outcome(change.id)?.applied === true));
    if (counted.length === 0) return [];
    const pov = snapshot.pov.id;
    const present = counted.some((change) => (change.cast ?? []).some((member) => member.role === "present" && (member.who === pov || member.as === pov)));
    if (present || counted.some((change) => change.cast === undefined)) return [];
    return [{
        key: {objects: [{kind: "entry", id: snapshot.pov.id}], range: {from: snapshot.chapter, to: snapshot.chapter}},
        objects: [{kind: "entry", id: snapshot.pov.id}, ...relatedDecisions(view, snapshot.chapter, [snapshot.pov.id])],
        params: {chapter: snapshot.chapter},
    }];
}

/** 一拍所属的一场戏 id（`nbook.plot.inScene`）；没有时为 undefined。 */
function sceneOf(change: StoryChange): string | undefined {
    const mark = (change.marks ?? []).find((candidate) => candidate.kind === MARK_IDS.inScene && candidate.version === 1 && typeof candidate.scene === "string");
    return mark === undefined ? undefined : (mark.scene as string);
}

/**
 * 补叙的那一拍对不上（decisions.md 输出 8）：时间方式是补叙某一拍 X，而本章的补叙讲述（`class === "flashback"`）所讲的拍里，
 * 没有一拍是 X、与 X 同属一场戏或与 X 同时；X 不存在、已撤销或没有先后时也报。
 */
function flashbackMismatch(view: CanonReadView, snapshot: InstructionSnapshot, mode: Mode): Finding[] {
    const timeMode = snapshot.timeMode;
    if (timeMode === undefined || typeof timeMode === "string" || !("flashback" in timeMode)) return [];
    const targetId = timeMode.flashback;
    const fail = (): Finding[] => [{
        key: {range: {from: snapshot.chapter, to: snapshot.chapter}},
        objects: relatedDecisions(view, snapshot.chapter, []),
        params: {chapter: snapshot.chapter},
    }];
    const views = segmentViews(view, snapshot.chapter);
    const target = view.object({kind: "change", id: targetId}) as StoryChange | undefined;
    if (target === undefined || target.status === "undone" || target.at === undefined) return fail();
    const targetScene = sceneOf(target);

    for (const on of views) {
        const visible = new Map(on.changes({discarded: false}).map((change) => [change.id, change]));
        if (!visible.has(targetId)) continue;
        const groups = timeGroups(visible);
        const targetGroup = groups.groupOf(targetId);
        for (const item of allTellings(on)) {
            if (item.owner.kind !== "change" || item.telling.chapter !== snapshot.chapter || item.class !== "flashback") continue;
            const beat = visible.get(item.owner.id);
            if (beat === undefined || !isModeMember(beat, mode)) continue;
            if (beat.id === targetId) return [];
            if (targetScene !== undefined && sceneOf(beat) === targetScene) return [];
            if (targetGroup !== undefined && groups.groupOf(beat.id) === targetGroup) return [];
        }
    }
    return fail();
}

/**
 * 写作指示反复出现：同一句“不写的”（`avoid` 的每一项）或“其他”（整段文字相等）连续出现在 3 章以上相邻的快照里（中间隔着没有
 * 快照的章就断开；读取位置之后的章不算），建议升成决策。同一段区间里的几句合成一条发现。
 */
function repeated(view: CanonReadView, at: ReadPosition, mode: Mode, source: InstructionSource): Finding[] {
    const now = chapterIndexOf(view, at, mode);
    const byIndex = new Map(source.all().map((snapshot) => [view.chapters.indexOf(snapshot.chapter), snapshot] as const).filter(([index]) => index !== -1 && index <= now));
    const sentences = new Map<string, number[]>();
    for (const [index, snapshot] of byIndex) {
        for (const text of new Set([...(snapshot.avoid ?? []).map((item) => `avoid|${item}`), ...(snapshot.other === undefined ? [] : [`other|${snapshot.other}`])])) sentences.set(text, [...(sentences.get(text) ?? []), index]);
    }
    const ranges = new Map<string, {from: string; to: string; count: number}>();
    for (const indexes of sentences.values()) {
        const sorted = [...indexes].sort((a, b) => a - b);
        let runStart = 0;
        for (let i = 1; i <= sorted.length; i += 1) {
            if (i < sorted.length && sorted[i] === sorted[i - 1]! + 1) continue;
            if (i - runStart >= 3) {
                const [from, to] = [view.chapters[sorted[runStart]!]!, view.chapters[sorted[i - 1]!]!];
                const key = `${from}|${to}`;
                ranges.set(key, {from, to, count: (ranges.get(key)?.count ?? 0) + 1});
            }
            runStart = i;
        }
    }
    return [...ranges.values()].sort((a, b) => view.chapters.indexOf(a.from) - view.chapters.indexOf(b.from) || view.chapters.indexOf(a.to) - view.chapters.indexOf(b.to)).map((range) => ({key: {range: {from: range.from, to: range.to}}, objects: [], params: {sentences: range.count}}));
}
