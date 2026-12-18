/**
 * 目标的三项检查（docs/specs/plot/goals.md 输出 3、4）：前提变了（待处理）、停滞与缺一步（提示）。
 * 在读取位置上按读取的模式算、按这条线的视图算；只看这个位置上已出场、状态为进行或受挫的目标。
 */

import {INITIAL_RANK} from "@notnotype/nb-canon/schema";
import type {CanonReadView, DiagnosticCompute, Entry, EventKey, Finding, Mode, ReadPosition, StoryChange} from "@notnotype/nb-canon/schema";

import {GOAL_DIAGNOSTIC_IDS} from "../shared/declarations";
import {changeIndex, chapterOfBeat, chapterOfPoint, chapterOfPosition, findingAtOf, isModeMember, isPositionFailure, positionKeyOf} from "./change-index";
import {readGoal, type GoalRead} from "./goals";
import {perViewCache} from "./view-cache";
import {knowingIndex} from "./knowledge";

/** “停滞”：状态为进行的目标从最后一次被改到读取位置所在章超过这么多章（Spec：缺省值，用样本书量过以后再定）。 */
export const STALLED_AFTER_CHAPTERS = 30;

/** 比任何先后都早的键：初值。 */
const INITIAL_KEY: EventKey = INITIAL_RANK;

export function goalDiagnostics(): Readonly<Record<string, DiagnosticCompute>> {
    return {
        [GOAL_DIAGNOSTIC_IDS.premiseChanged]: premiseChanged,
        [GOAL_DIAGNOSTIC_IDS.stalled]: stalled,
        [GOAL_DIAGNOSTIC_IDS.skippedStep]: skippedStep,
    };
}

const goalReads = perViewCache<GoalRead[]>();
/** 位置 P 上已出场的全部目标（三项检查共用，一次读待处理里只读一遍）。 */
function goalsAtPosition(view: CanonReadView, at: ReadPosition, mode: Mode): GoalRead[] {
    return goalReads(view, `${mode}|${JSON.stringify(at)}`, () => view.entries().flatMap((entry) => {
        if (entry.deleted === true || entry.type !== "目标") return [];
        const goal = readGoal(view, entry.id, at, mode);
        return goal === null ? [] : [goal];
    }));
}

/** 位置 P 上在的、状态为进行或受挫的目标。 */
function liveGoals(view: CanonReadView, at: ReadPosition, mode: Mode): GoalRead[] {
    return goalsAtPosition(view, at, mode).filter((goal) => goal.状态 === "active" || goal.状态 === "blocked");
}

/**
 * 改过目标 `goal` 命名空间的、在这条线这个模式里是成员、不晚于读取位置的剧情变更，按先后（goals.md 输出 6）。
 */
function touchesOf(view: CanonReadView, goal: string, mode: Mode, at: ReadPosition): {readonly change: StoryChange; readonly key: EventKey}[] {
    const touches: {change: StoryChange; key: EventKey}[] = [];
    // 只算读取位置为止的改动：读较早的位置时，之后才写的改动不能让该报的不报。
    const limit = positionKeyOf(view, at);
    for (const change of changeIndex(view).goalTouches.get(goal) ?? []) {
        if (!isModeMember(change, mode)) continue;
        const key = view.eventKey(change.id, mode);
        if (key !== null && (limit === null || view.compareKeys(key, limit) <= 0)) touches.push({change, key});
    }
    return touches.sort((a, b) => view.compareKeys(a.key, b.key));
}

/**
 * 前提变了（输出 3）：目标 G 的持有者 H 对 G 的 `基于` 里某个知识点 K 的有效知情最后一次变化（程度或他以为的不同）所在的变更，
 * 之后没有任何变更改过 G 的 `goal` 命名空间（同一条变更也改了 G 算已跟着改）。隐秘目标推出的变化没有变更，不报；回溯带过去的变化
 * 取父线上的触发处进键。每对 (G, K) 只报最后一次变化（降噪；作者挂在旧键上的“有意为之”会在新变化出现后失效）。
 */
const premiseChanged: DiagnosticCompute = (view, at, mode) => {
    const findings: Finding[] = [];
    const index = knowingIndex(view, mode, at);
    for (const goal of liveGoals(view, at, mode)) {
        const touches = touchesOf(view, goal.id, mode, at);
        for (const point of new Set(goal.基于)) {
            const last = index.transitions(goal.holder, point).filter((transition) => transition.change !== undefined || transition.via !== undefined).at(-1);
            if (last === undefined) continue;
            if (touches.some((touch) => view.compareKeys(touch.key, last.key) >= 0)) continue;
            const change = (last.change ?? last.via)!;
            const where = findingAtOf(view, change);
            findings.push({
                key: {objects: [{kind: "entry", id: goal.id}, {kind: "entry", id: point}, {kind: "change", id: change}], line: view.line},
                objects: [{kind: "entry", id: goal.id}, {kind: "entry", id: point}, {kind: "change", id: change}, {kind: "entry", id: goal.holder}],
                params: {holder: goal.holder},
                ...(where === undefined ? {} : {at: where}),
            });
        }
    }
    return findings;
};

/** 读取位置所在章在章序里的下标；初值是 0。 */
function chapterIndexOf(view: CanonReadView, position: ReadPosition, mode: Mode): number {
    const chapter = chapterOfPosition(view, position, mode);
    return chapter === null ? 0 : Math.max(0, view.chapters.indexOf(chapter));
}

/**
 * 目标最近一次动过与没动过的章数（goals.md 输出 6，停滞与作者的目标表共用）：动过只算改到 `goal` 命名空间、在这个位置与模式下
 * 是成员、补丁套上的剧情变更；`last` 是最近一次那条变更在讲述主序上讲到的章（暗线拍取落进的章，早于第一章为 null），从没动过为 null；
 * 没动过的章数从最近一次（没有时从出场）算到读取位置所在的章。
 *
 * 已知的近似（读取视图只给实际模式的套用结论）：按计划模式计入的未记账拍算动过（套不上的也算）；已记账拍按实际模式套没套上算，
 * 只在按计划模式下才套得上的（前提由未记账拍补上）不算。
 */
export function goalQuiet(view: CanonReadView, goal: string, mode: Mode, at: ReadPosition): {readonly last: {readonly chapter: string | null} | null; readonly quiet: number} {
    const moved = touchesOf(view, goal, mode, at).filter((touch) => touch.change.booked !== true || view.outcome(touch.change.id)?.applied !== false).at(-1)?.change;
    const movedChapter = moved === undefined ? null : chapterOfBeat(view, moved, mode);
    const appears = (view.object({kind: "entry", id: goal}) as Entry | undefined)?.appears;
    const fromChapter = moved !== undefined ? movedChapter : chapterOfPoint(view, appears);
    const from = fromChapter === null ? 0 : Math.max(0, view.chapters.indexOf(fromChapter));
    return {last: moved === undefined ? null : {chapter: movedChapter}, quiet: chapterIndexOf(view, at, mode) - from};
}

/** 停滞（输出 4）：状态为进行的目标，最后一次动过（从没动过是出场）到读取位置所在章超过 `STALLED_AFTER_CHAPTERS` 章。 */
const stalled: DiagnosticCompute = (view, at, mode) => {
    const findings: Finding[] = [];
    for (const goal of liveGoals(view, at, mode)) {
        if (goal.状态 !== "active") continue;
        const {quiet} = goalQuiet(view, goal.id, mode, at);
        if (quiet > STALLED_AFTER_CHAPTERS) findings.push({key: {objects: [{kind: "entry", id: goal.id}], line: view.line}, objects: [{kind: "entry", id: goal.id}], params: {chapters: quiet}});
    }
    return findings;
};

/** 状态补丁的一步：状态值与让它成为这样的变更（初值没有）。 */
interface StateStep {
    readonly state: unknown;
    readonly key: EventKey;
    readonly change?: string;
}

/**
 * 缺一步（输出 4）：目标从进行直接变成达成，两步的排序键之间没有别的涉及它的剧情变更（`involves` 或补丁地址里有它）。
 * 同一条变更里先后改两次、初值直接是达成都不报。
 */
const skippedStep: DiagnosticCompute = (view, at, mode) => {
    const findings: Finding[] = [];
    for (const goal of liveGoals(view, at, mode).concat(achievedGoals(view, at, mode))) {
        const steps = view.origins({entry: goal.id, path: "goal.状态"}, at, mode);
        if (isPositionFailure(steps)) continue;
        const states: StateStep[] = [];
        for (const step of steps) {
            if (step.kind === "init") states.push({state: step.value, key: INITIAL_KEY});
            else if (step.kind === "patch") {
                const key = view.eventKey(step.change, mode);
                if (key !== null) states.push({state: step.result, key, change: step.change});
            } else if (step.kind === "carried" && step.key !== null) states.push({state: step.value, key: step.key});
        }
        const touches = changeIndex(view).involving.get(goal.id) ?? [];
        for (let i = 1; i < states.length; i += 1) {
            const [from, to] = [states[i - 1]!, states[i]!];
            if (from.state !== "active" || to.state !== "achieved" || (to.change !== undefined && to.change === from.change)) continue;
            // 同一条变更里先后改了几次状态（来历里每一步都是这条变更套完以后的值）：中间经过别的状态，不是直接。
            const stored = to.change === undefined ? undefined : (view.object({kind: "change", id: to.change}) as StoryChange | undefined);
            if (stored !== undefined && stored.patches.filter((patch) => patch.at.entry === goal.id && patch.at.path === "goal.状态").length > 1) continue;
            const between = touches.some((change) => {
                if (change.id === from.change || change.id === to.change) return false;
                const key = view.eventKey(change.id, mode);
                return key !== null && view.compareKeys(key, from.key) > 0 && view.compareKeys(key, to.key) < 0;
            });
            if (!between) findings.push({key: {objects: [{kind: "entry", id: goal.id}], line: view.line}, objects: [{kind: "entry", id: goal.id}], params: {}});
        }
    }
    return findings;
};

/** 位置 P 上状态为达成的目标（缺一步要看已经达成的）。 */
function achievedGoals(view: CanonReadView, at: ReadPosition, mode: Mode): GoalRead[] {
    return goalsAtPosition(view, at, mode).filter((goal) => goal.状态 === "achieved");
}
