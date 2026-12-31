/**
 * 简报的读取框架（docs/specs/plot/brief.md 输出 2、14）与“本章涉及的知识点”的写之前的集合（knowledge.md 输出 10）。
 *
 * 每份简报读本章开头、本章讲的那条线（按计划模式）；本章分段讲两条线的，每段一份。写作指示的时间方式是补叙某一拍时，
 * 读“那一拍之前”（canon.model 输出 44）；那一拍不存在、没有先后或不在本章讲的线的视图里时读不出，退回读本章开头并标 `flashbackMismatch`。
 */

import {compareIds, resolveRecord} from "@notnotype/nb-canon/schema";
import type {CanonReadView, Mark, Mode, PluginRecord, ReadPosition, StoryChange} from "@notnotype/nb-canon/schema";

import {DEFAULT_SECRECY, ENTRY_TYPES, MARK_IDS, RECORD_IDS, type Secrecy} from "../../shared/declarations";
import {allTellings, isPositionFailure, isWrittenTelling} from "../change-index";
import type {InstructionSnapshot} from "../../shared/instructions";

/** 一份简报读的框架。 */
export interface Frame {
    /** 标明适用的段落（“回溯前”“回溯后”）；只有一份时没有。 */
    readonly label: string | null;
    readonly line: string;
    readonly view: CanonReadView;
    readonly position: ReadPosition;
    /** 补叙的那一拍读不出（不存在、没有先后或不在视图里）而退回本章开头。 */
    readonly flashbackMismatch?: boolean;
}

/** 本章要拼几份简报、各读哪条线哪个位置。线读不到（不存在、不可建）时 `line-not-found`。 */
export function framesOf(view: CanonReadView, chapter: string, instruction: InstructionSnapshot | undefined): Frame[] | "chapter-not-found" | "line-not-found" {
    if (!view.chapters.includes(chapter)) return "chapter-not-found";
    const segments = view.chapterLines(chapter);
    const timeMode = instruction?.timeMode;
    const flashback = timeMode !== undefined && typeof timeMode !== "string" && "flashback" in timeMode ? timeMode.flashback : undefined;
    const fallback: ReadPosition = {kind: "chapter", chapter, edge: "start"};
    const frames: Frame[] = [];
    for (const [index, segment] of segments.entries()) {
        // 不存在的线这一段按主线算（worldlines 输出 13）。
        const line = view.readingLine(segment.line);
        const on = line === view.line ? view : view.onLine(line);
        if ("code" in on) return "line-not-found";
        let position: ReadPosition = fallback;
        let flashbackMismatch = false;
        if (flashback !== undefined) {
            const candidate: ReadPosition = {kind: "before", change: flashback};
            if (isPositionFailure(on.positionKey(candidate))) flashbackMismatch = true;
            else position = candidate;
        }
        frames.push({
            label: segments.length === 1 ? null : segments.length === 2 ? (index === 0 ? "回溯前" : "回溯后") : `第 ${String(index + 1)} 段`,
            line,
            view: on,
            position,
            ...(flashbackMismatch ? {flashbackMismatch: true} : {}),
        });
    }
    return frames;
}

export interface Participant {
    /** 条目（马甲时是本体）；没建条目的临时人物没有。 */
    readonly who?: string;
    readonly label?: string;
    readonly as?: string;
    readonly role: "present" | "mentioned";
}

/**
 * 本章计划（brief.md 术语）：在本章有细纲讲述或失联的正文讲述、在这条线视图里、定了且生效（非设想、非落选、非分叉）的拍，
 * 按章里第几排；没有先后的也算；读取位置的讲述不算。
 */
export function plansOf(frame: Frame, chapter: string): StoryChange[] {
    const view = frame.view;
    const eligible = new Map(
        view.changes({discarded: false})
            .filter((change) => change.status === "active" && change.certainty !== "idea" && change.nature !== "fork")
            .map((change) => [change.id, change] as const),
    );
    const here = allTellings(view).filter((item) => item.owner.kind === "change" && item.telling.chapter === chapter && item.telling.edge === undefined);
    // 分几处讲的，这一章写到了一处就算写过，与细纲、细纲页的按钮同一个判断。
    const written = new Set(here.filter(isWrittenTelling).map((item) => item.owner.id));
    const picked = new Map<string, {change: StoryChange; order: number}>();
    for (const item of here) {
        if (written.has(item.owner.id) || (item.telling.source !== "outline" && item.telling.source !== "chapter")) continue;
        const change = eligible.get(item.owner.id);
        if (change === undefined) continue;
        const order = item.telling.order ?? Number.MAX_SAFE_INTEGER;
        const current = picked.get(change.id);
        if (current === undefined || order < current.order) picked.set(change.id, {change, order});
    }
    return [...picked.values()]
        .sort((a, b) => a.order - b.order || compareIds(a.change.id, b.change.id))
        .map((item) => item.change);
}

/**
 * 缺省视角人物（brief.md 术语）：写作指示没写 `pov` 时，取本章按章里第几排第一条带视角、视角关联了人物的讲述的那个人物；
 * 视角关联地点或主题、或没有视角时为 null。
 */
export function defaultPovOf(view: CanonReadView, chapter: string): string | null {
    const records = new Map<string, PluginRecord>(view.records(RECORD_IDS.perspective, true).map((record) => [record.id, record]));
    const tellings = allTellings(view)
        .filter((item) => item.owner.kind === "change" && item.telling.chapter === chapter && item.telling.edge === undefined)
        .sort((a, b) => (a.telling.order ?? Number.MAX_SAFE_INTEGER) - (b.telling.order ?? Number.MAX_SAFE_INTEGER) || compareIds(a.telling.id, b.telling.id));
    for (const item of tellings) {
        const mark = (item.telling.marks ?? []).find((candidate) => candidate.kind === MARK_IDS.tellingPerspective && candidate.version === 1 && typeof candidate.perspective === "string");
        if (mark === undefined) continue;
        const resolved = resolveRecord(records, mark.perspective as string);
        if (resolved.state === "deleted" || resolved.record.kind !== RECORD_IDS.perspective) continue;
        const data = resolved.record.data as {link?: {kind?: unknown; entry?: unknown}} | undefined;
        const link = data?.link;
        if (link?.kind !== "person" || typeof link.entry !== "string") continue;
        const stored = view.object({kind: "entry", id: link.entry}) as {deleted?: boolean} | undefined;
        if (stored !== undefined && stored.deleted !== true) return link.entry;
    }
    return null;
}

/** 本章计划的参与者（去重，同一个人按出现的先后；`who` 与 `as` 都记下）。 */
export function participantsOf(plans: readonly StoryChange[]): Participant[] {
    const seen = new Set<string>();
    const result: Participant[] = [];
    for (const plan of plans) {
        for (const member of plan.cast ?? []) {
            const key = `${member.who ?? ""}|${member.label ?? ""}|${member.as ?? ""}|${member.role}`;
            if (seen.has(key)) continue;
            seen.add(key);
            result.push({...(member.who === undefined ? {} : {who: member.who}), ...(member.label === undefined ? {} : {label: member.label}), ...(member.as === undefined ? {} : {as: member.as}), role: member.role});
        }
    }
    return result;
}

const secrecyOf = (frame: Frame, id: string, mode: Mode): Secrecy | null => {
    const stored = frame.view.object({kind: "entry", id}) as {type?: string; deleted?: boolean} | undefined;
    if (stored === undefined || stored.deleted === true || stored.type !== ENTRY_TYPES.point) return null;
    const read = frame.view.entry(id, frame.position, mode);
    if (read === null || isPositionFailure(read)) return null;
    const value = read.namespaces.point?.fields.保密?.value;
    return typeof value === "string" ? (value as Secrecy) : DEFAULT_SECRECY;
};

export const isSecretPlus = (secrecy: Secrecy | null): secrecy is "secret" | "topSecret" => secrecy === "secret" || secrecy === "topSecret";

/** 计划上的指示：讲述上的 `reveal`（挂在讲述上，不在 `change.marks` 里）。每个知识点取最强的一种（明说强于暗示）。 */
export function planReveals(plans: readonly StoryChange[]): Map<string, "hint" | "explicit"> {
    const found = new Map<string, "hint" | "explicit">();
    for (const plan of plans) {
        for (const telling of plan.told) {
            for (const mark of telling.marks ?? []) {
                if (mark.kind !== MARK_IDS.reveal || mark.version !== 1 || typeof mark.point !== "string") continue;
                const mode = mark.mode === "explicit" ? "explicit" : "hint";
                if (found.get(mark.point) !== "explicit") found.set(mark.point, mode);
            }
        }
    }
    return found;
}

/** 补丁、标注里引到的知识点：补丁地址的条目、`know.知情[P]` 路径、值里的 `id` 与 `ref`。 */
function patchPoints(frame: Frame, plan: StoryChange, mode: Mode): string[] {
    const found: string[] = [];
    for (const patch of plan.patches) {
        found.push(patch.at.entry);
        for (const match of patch.at.path.matchAll(/\[([^\]]+)\]/gu)) found.push(match[1]!);
        // 整段替换一张列表时值是数组：每一行都算（知情行写成 `set` 和写成 `listAdd` 是同一件事）。
        const values = (Array.isArray(patch.value) ? patch.value : [patch.value]) as ({id?: unknown; ref?: unknown} | null)[];
        for (const value of values) {
            if (value === null || typeof value !== "object") continue;
            if (typeof value.id === "string") found.push(value.id);
            if (typeof value.ref === "string") found.push(value.ref);
        }
    }
    return found.filter((id) => secrecyOf(frame, id, mode) !== null);
}

const marksOf = (marks: readonly Mark[] | undefined, kind: string) => (marks ?? []).filter((mark) => mark.kind === kind && mark.version === 1);

/** 一条变更引用到的知识点：补丁、标注（揭示、在场揭示、伏笔节点所指伏笔的答案）、讲述上的标注（knowledge 输出 10 的“这几样”）。 */
export function pointsReferencedBy(frame: Frame, change: StoryChange, mode: Mode): string[] {
    const points = patchPoints(frame, change, mode);
    for (const mark of marksOf(change.marks, MARK_IDS.presentLearns)) if (typeof mark.point === "string") points.push(mark.point);
    for (const telling of change.told) {
        for (const mark of marksOf(telling.marks, MARK_IDS.reveal)) if (typeof mark.point === "string") points.push(mark.point);
        for (const mark of marksOf(telling.marks, MARK_IDS.node)) {
            const foreshadow = frame.view.entry(String(mark.foreshadow), frame.position, mode);
            const answer = foreshadow === null || isPositionFailure(foreshadow) ? undefined : (foreshadow.namespaces.fs?.fields.答案?.value as {ref?: unknown} | null | undefined)?.ref;
            if (typeof answer === "string") points.push(answer);
        }
    }
    return points;
}

/**
 * 本章涉及的知识点，写之前的集合（knowledge 输出 10）：计划的补丁与标注（揭示、在场揭示、伏笔节点所指伏笔的答案）、细纲讲述上的
 * 标注引用到的知识点；加上主体是计划的参与者或涉及的条目、保密档为 `secret` 或 `topSecret` 的知识点；加上这些参与者进行或受挫的
 * 目标的 `隐秘` 指向的知识点。给写手的简报按计划模式读；写完以后的集合在它上面加，条目的值按实际模式读，本章自己的计划照算（knowledge 输出 10）。
 */
export function pointsBeforeWriting(frame: Frame, chapter: string, plans: readonly StoryChange[], mode: Mode): string[] {
    const points = new Set<string>();
    const view = frame.view;
    const entries = new Set(view.chapterEntries(chapter, "planned"));
    for (const plan of plans) for (const id of pointsReferencedBy(frame, plan, mode)) points.add(id);
    // 主体（条目树里的父条目）是参与者或涉及的条目、保密以上的知识点。
    const secrecy = new Map<string, Secrecy | null>();
    const secrecyOnce = (id: string) => {
        if (!secrecy.has(id)) secrecy.set(id, secrecyOf(frame, id, mode));
        return secrecy.get(id)!;
    };
    for (const entry of view.entries()) {
        if (entry.deleted === true || entry.parent === null || !entries.has(entry.parent)) continue;
        if (entry.type === ENTRY_TYPES.point) {
            if (isSecretPlus(secrecyOnce(entry.id))) points.add(entry.id);
        } else if (entry.type === ENTRY_TYPES.goal) {
            // 参与者进行或受挫的目标的隐秘知识点。
            const read = view.entry(entry.id, frame.position, mode);
            if (read === null || isPositionFailure(read) || read.deleted || !read.appeared) continue;
            const status = read.namespaces.goal?.fields.状态?.value;
            const secret = (read.namespaces.goal?.fields.隐秘?.value as {ref?: unknown} | null | undefined)?.ref;
            if ((status === "active" || status === "blocked") && typeof secret === "string") points.add(secret);
        }
    }
    return [...points].filter((id) => secrecyOnce(id) !== null).sort();
}
