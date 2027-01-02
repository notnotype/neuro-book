/**
 * 写手的上下文（docs/specs/plot/brief.md）：由程序拼，不由模型生成；同一份读取输入、同一写作指示快照版本、同一细纲、同一目标字数、
 * 同一插件版本，拼出的上下文逐字相同。纯函数：摘要由宿主注入的 `digest` 端口算（核心不导入 Node 的 crypto），写作指示快照由调用方
 * 从项目实例的快照表里取了传进来。
 *
 * 组成与顺序（输出 1）：写作指示、细纲、本章计划、简报、涉及条目的样子、上一章末尾一段正文、目标字数；简报内依次是通则、这一场的
 * 秘密、在场的人、场景条件、称谓、伏笔、决策、读者已知、本章允许新增什么、自陈的格式。没有内容的段写“无”，不省略标题。本章分段讲两条
 * 线的，每段一份（本章计划、简报、涉及条目的样子），写作指示、细纲、通则、称谓、上一章末尾、目标字数这些共同的部分只写一次。
 */

import type {CanonReadView, Decision} from "@notnotype/nb-canon/schema";

import type {InstructionSnapshot} from "../../shared/instructions";
import {beatChapters} from "../change-index";
import {involvedDecisions} from "../decisions";
import type {Digest} from "../guards";
import {appearanceItems} from "./appearance";
import {DEFAULT_LIMITS, trim} from "./budget";
import {defaultPovOf, distinctParticipants, framesOf, participantsOf, planReveals, plansOf, pointsBeforeWriting, type Frame} from "./context";
import * as fixed from "./fixed";
import {makeGate, participantGoalPoints, type Gate} from "./gate";
import {chapterOutline} from "../outline";
import {perViewCache} from "../view-cache";
import {briefOutline, castIn, isWritingInstructionWithheld, nothingToWithhold} from "./outline";
import type {OutlineFrame, WithheldBeat, WithheldNote} from "./outline";
import {addressItems, allowedItems, decisionItems, foreshadowItems, peopleItems, planItems, readerItems, sceneItems, selfReportItems} from "./parts";
import {buildSecrets, routeDecisions} from "./secrets";
import type {BriefHint, BriefItem, BriefSection} from "./types";

export type {BriefHint, BriefItem, BriefSection} from "./types";
export type {WithheldBeat, WithheldNote} from "./outline";

export interface BriefInput {
    readonly view: CanonReadView;
    readonly chapter: string;
    /** 本章的写作指示快照（项目实例的快照表里取）；没有时“写作指示”段写“无”。 */
    readonly instruction?: InstructionSnapshot;
    /** 调用方自己的细纲，照写（空串也是给了）；不给时用从节拍算出来的，带上作者的注释。 */
    readonly outline?: string;
    /** 只用于 `composePipelineBrief`：接着正文往后写，现算的细纲里不再给写过的拍。 */
    readonly rest?: boolean;
    readonly targetWords: number;
    /** 由后端用插件清单的版本注入，不由远程调用方给。 */
    readonly pluginVersion: string;
    readonly digest: Digest;
    /** 各段字数上限的覆盖（缺省见 `budget.ts`）。 */
    readonly limits?: Readonly<Record<string, number>>;
}

/** 上下文记下它的输入（输出 15）：任何一项不同就算上下文已变。 */
export interface BriefRecord {
    readonly inputDigest: string;
    readonly instructionVersion: string | null;
    readonly outlineDigest: string;
    readonly targetWords: number;
    readonly previousDigest: string | null;
    readonly pluginVersion: string;
    readonly omitted: readonly string[];
}

export interface BriefPart {
    /** “回溯前”“回溯后”；只有一份时为 null。 */
    readonly label: string | null;
    readonly sections: readonly BriefSection[];
}

export interface BriefResult {
    readonly text: string;
    readonly common: readonly BriefSection[];
    readonly parts: readonly BriefPart[];
    readonly hints: readonly BriefHint[];
    readonly record: BriefRecord;
}

export type PipelineInvariantKind =
    | "must_keep_fact"
    | "secrecy_gate"
    | "address_rule"
    | "ending_anchor"
    | "forbid_topic";

export interface PipelineInvariant {
    readonly id: string;
    readonly kind: PipelineInvariantKind;
    readonly statement: string;
    /** 仅收录已通过 Gate 遮挡、允许放进约束核查但禁止在叙事正文直呼的词项；绝不含被扣下的绝密真相词。 */
    readonly forbiddenTerms?: readonly string[];
}

export interface PipelineBriefResult extends BriefResult {
    readonly invariants: readonly PipelineInvariant[];
    /** 这一章此刻的节拍与作者的原话，按细纲的次序。没过关卡：只给调用方在本机记下“写的是哪几拍”，不放进提示词。 */
    readonly beats: readonly {readonly id: string; readonly text: string}[];
    /** 写前交代命中本章不给写手的秘密或马甲冲突时为 true，调用方不得把这句话发给写手。 */
    readonly writingInstructionWithheld?: boolean;
}

const SENTENCE_END = /[。！？…]+["'”’」』）)]*/u;
/**
 * 从一段中间截下来的文字，掐掉开头那半句：从下一段开始；没有下一段，或那样剩不到一半时，从下一句开始。都找不到就照旧。
 * `before` 是截掉的那一截，它正好在一段、一句的末尾时不用掐。
 */
function fromWhole(tail: string, before: string): string {
    if (before.endsWith("\n") || new RegExp(`${SENTENCE_END.source}$`, "u").test(before)) return tail.trimStart();
    const line = tail.indexOf("\n");
    const paragraph = line === -1 ? "" : tail.slice(line).trimStart();
    if ([...paragraph].length * 2 >= [...tail].length) return paragraph;
    const end = SENTENCE_END.exec(tail);
    const sentence = end === null ? "" : tail.slice(end.index + end[0].length).trimStart();
    return sentence || paragraph || tail;
}

/**
 * 上一章末尾一段（输出 15）：上一章正文去掉首尾空白以后的最后 `limit` 个码点以内，从一段或一句的开头起。这是“取一段”不是裁掉，
 * 不进“已省略”。第一章、上一章是空的或取不到正文时为 null，那一段写“无”。
 */
export function previousTailOf(view: CanonReadView, chapter: string, limit: number): string | null {
    const index = view.chapters.indexOf(chapter);
    if (index <= 0) return null;
    const text = view.chapterText(view.chapters[index - 1]!)?.trim();
    if (text === undefined || text === "") return null;
    const points = [...text];
    return points.length <= limit ? text : fromWhole(points.slice(-limit).join(""), points.slice(0, -limit).join(""));
}

const lineItems = (text: string): BriefItem[] => text.split("\n").map((line, index) => ({label: `第 ${String(index + 1)} 行`, text: line}));

/** 共同的段（写作指示、称谓）用合并的关卡写名字：这个人在哪一份里不写本名，就用最早那一份的写法（brief.md 输出 16）。 */
const commonName = (gates: readonly Gate[], id: string) => (gates.find((gate) => gate.kind(id) !== "plain") ?? gates[0]!).name(id);

/** 第几章（按章序）；章不在章序里时为 null。不把章 id 写给写手。 */
const chapterNumber = (view: CanonReadView, chapter: string) => {
    const index = view.chapters.indexOf(chapter);
    return index === -1 ? null : index + 1;
};

function timeModeText(view: CanonReadView, timeMode: NonNullable<InstructionSnapshot["timeMode"]>): string {
    if (timeMode === "follow") return "承接";
    if ("parallel" in timeMode) {
        const number = chapterNumber(view, timeMode.parallel);
        return number === null ? "与另一章同时" : `与第 ${String(number)} 章同时`;
    }
    const chapter = beatChapters(view).get(timeMode.flashback);
    const number = chapter === undefined ? null : chapterNumber(view, chapter);
    return number === null ? "补叙一段还没讲过的事" : `补叙第 ${String(number)} 章讲到的事`;
}

function instructionLines(gates: readonly Gate[], instruction: InstructionSnapshot | undefined): BriefItem[] {
    if (instruction === undefined) return [];
    const lines: string[] = [];
    if (instruction.readerChange !== undefined) lines.push(`读完这一章读者该有什么变化：${instruction.readerChange}`);
    if (instruction.pov !== undefined) lines.push(`视角人物：${commonName(gates, instruction.pov.id)}`);
    if (instruction.povMode !== undefined) lines.push(`视角方式：${{first: "第一人称", limited: "有限视角", omniscient: "全知"}[instruction.povMode]}`);
    if (instruction.timeMode !== undefined) lines.push(`时间方式：${timeModeText(gates[0]!.frame.view, instruction.timeMode)}`);
    if (instruction.tone !== undefined) lines.push(`语气：${instruction.tone}`);
    if (instruction.opening !== undefined) lines.push(`开场：${instruction.opening}`);
    if (instruction.ending !== undefined) lines.push(`结尾：${instruction.ending}`);
    if (instruction.avoid !== undefined && instruction.avoid.length > 0) lines.push(`不写的：${instruction.avoid.join("；")}`);
    if (instruction.other !== undefined) lines.push(`其他：${instruction.other}`);
    return lines.map((line) => ({label: line.slice(0, 8), text: line}));
}

/** 每一份框架连同它的关卡：共同的段（写作指示、称谓、细纲）要看所有份。 */
function gatedFrames(frames: readonly Frame[], chapter: string) {
    return frames.map((frame) => {
        const plans = plansOf(frame, chapter);
        const written = chapterOutline(frame.view, chapter);
        // 谁知道多少、谁在场、怎么称呼按整章算：写进正文的拍里的人，接着往下写时还在。计划里的排在前面，戴哪个马甲也先看计划。
        const participants = distinctParticipants([...participantsOf(plans), ...castIn(written)]);
        const reveals = planReveals(plans);
        const points = [...new Set([...pointsBeforeWriting(frame, chapter, plans, "planned"), ...participantGoalPoints(frame, chapter, participants)])].sort();
        const gate = makeGate({frame, chapter, plans, participants, reveals, points});
        const outline: OutlineFrame = {gate, outline: written, plans: new Set(plans.map((plan) => plan.id)), participants};
        return {frame, plans, participants, reveals, points, gate, outline};
    });
}

interface WithheldFromOutline {
    readonly notes: readonly WithheldNote[];
    readonly beats: readonly WithheldBeat[];
}

const withheldCache = perViewCache<WithheldFromOutline>();
/**
 * 这一章的细纲，现在拼简报会扣下哪几条注释、哪几拍的原话，因为什么：界面在它们旁边说清。
 */
export function withheldFromOutline(view: CanonReadView, chapter: string, instruction: InstructionSnapshot | undefined): WithheldFromOutline {
    const {timeMode} = instruction ?? {};
    // 写作指示里只有补叙到哪一拍影响读哪个位置。
    const flashback = typeof timeMode === "object" && "flashback" in timeMode ? timeMode.flashback : "";
    return withheldCache(view, `${chapter}|${flashback}`, () => {
        const frames = framesOf(view, chapter, instruction);
        if (typeof frames === "string" || frames.every((frame) => nothingToWithhold(chapterOutline(frame.view, chapter)))) return {notes: [], beats: []};
        // 上一章末尾只管衔接那一句，不影响注释与拍。
        const {withheld, withheldBeats} = briefOutline(gatedFrames(frames, chapter).map((item) => item.outline), null);
        return {notes: withheld, beats: withheldBeats};
    });
}

export function composeBrief(input: BriefInput): BriefResult | "chapter-not-found" | "line-not-found" {
    const composed = compose(input);
    return typeof composed === "string" ? composed : composed.brief;
}

/** 连同拼它用的关卡与视角人物：写作管线另要写一段“这一章”。 */
function compose(input: BriefInput): {readonly brief: BriefResult; readonly gates: readonly Gate[]; readonly pov: string | null; readonly outlineFrames: readonly OutlineFrame[]; readonly previousTail: string | null} | "chapter-not-found" | "line-not-found" {
    const {view, chapter, instruction} = input;
    const frames = framesOf(view, chapter, instruction);
    if (typeof frames === "string") return frames;
    const framed = gatedFrames(frames, chapter);
    const limits = {...DEFAULT_LIMITS, ...input.limits};
    const omitted: string[] = [];
    const hints: BriefHint[] = [];
    /** 裁一段并记下被裁掉的项。 */
    const section = (key: string, title: string, items: readonly BriefItem[], extra: readonly BriefItem[] = []): BriefSection => {
        const { kept, omitted: dropped } = trim(items, limits[key] ?? Infinity);
        for (const label of dropped) omitted.push(`${title}：${label}`);
        return {key, title, items: [...kept, ...extra]};
    };
    const gates = framed.map((item) => item.gate);
    if (framed.some(({frame}) => frame.flashbackMismatch === true)) {
        hints.push({code: "nbook.plot.instruction.flashbackMismatch", range: {from: chapter, to: chapter}});
    }
    const previousTail = previousTailOf(view, chapter, limits.previous ?? Infinity);
    const computed = input.outline === undefined ? briefOutline(framed.map((item) => item.outline), previousTail) : null;
    for (const {note, reason} of computed?.withheld ?? []) hints.push({code: "nbook.plot.brief.noteWithheld", objects: [{kind: "record", id: note}], range: {from: chapter, to: chapter}, reason});
    for (const {beat} of computed?.withheldBeats ?? []) hints.push({code: "nbook.plot.brief.beatWithheld", objects: [{kind: "change", id: beat}], range: {from: chapter, to: chapter}, reason: "name"});
    const outline = section("outline", fixed.TITLES.outline, computed?.items ?? lineItems(input.outline ?? ""));
    const common: BriefSection[] = [
        section("instruction", fixed.TITLES.instruction, instructionLines(gates, instruction)),
        outline,
    ];
    const povId = instruction?.pov?.id ?? defaultPovOf(framed[0]!.frame.view, chapter);
    const parts: BriefPart[] = framed.map(({frame, plans, participants, reveals, gate}, frameIndex) => {
        // 关卡的集合在传进去的集合上并了这一场戴着的马甲的整组揭穿（输出 16）。
        const points = gate.points;
        const secrets = buildSecrets(gate, points, participants, reveals, povId);
        const decided = involvedDecisions(frame.view, chapter, "planned", points);
        const decidedFull = decided.filter((decision) => decision.status === "decided").map((decision) => frame.view.object({kind: "decision", id: decision.id}) as Decision);
        const pendingDue = decided.filter((decision) => decision.status === "pending" && decision.due !== null && frame.view.chapters.indexOf(decision.due) !== -1 && frame.view.chapters.indexOf(decision.due) <= frame.view.chapters.indexOf(chapter)).map((decision) => frame.view.object({kind: "decision", id: decision.id}) as Decision);
        const routing = routeDecisions(gate, decidedFull, secrets);
        const frameHints: BriefHint[] = [...secrets.hints];
        const people = peopleItems(gate, chapter, participants, povId);
        // 不给内容的那一项，名字就是真相，不写出来。
        const secretItems: BriefItem[] = secrets.items.map((item) => ({label: item.hidden ? fixed.HIDDEN_NAME : item.name, text: [...(item.hidden ? [] : [item.name]), ...item.lines, ...(routing.inSecrets.get(item.point) ?? [])].join("\n"), protect: true, ...(item.told === null ? {} : {told: {kind: "secret", point: item.point, name: item.name, ...item.told, more: [...item.told.more, ...(routing.inSecrets.get(item.point) ?? [])]}})}));
        const sections: BriefSection[] = [
            section("plan", fixed.TITLES.plan, planItems(gate, plans, chapter)),
            ...(frameIndex === 0 ? [section("rules", fixed.BRIEF_PARTS.rules, fixed.RULES.map((text) => ({label: text.slice(0, 8), text, protect: true})))] : []),
            section("secrets", fixed.BRIEF_PARTS.secrets, secretItems),
            {...section("people", fixed.BRIEF_PARTS.people, people.items), items: [{label: "说明", text: people.header, protect: true}, ...trim(people.items, limits.people ?? Infinity).kept]},
            section("scene", fixed.BRIEF_PARTS.scene, sceneItems(plans, chapter, frameHints)),
            ...(frameIndex === 0 ? [section("address", fixed.BRIEF_PARTS.address, addressItems(gates, framed.map((item) => item.participants), povId, instruction?.povMode))] : []),
            section("foreshadow", fixed.BRIEF_PARTS.foreshadow, foreshadowItems(gate, chapter, plans, frameHints)),
            section("decisions", fixed.BRIEF_PARTS.decisions, decisionItems(gate, routing.inDecisions, pendingDue)),
            section("reader", fixed.BRIEF_PARTS.reader, readerItems(gate, chapter, points, secrets)),
            ...(frameIndex === framed.length - 1 ? [section("allowed", fixed.BRIEF_PARTS.allowed, allowedItems(instruction)), section("selfReport", fixed.BRIEF_PARTS.selfReport, selfReportItems())] : []),
            section("appearance", fixed.TITLES.appearance, appearanceItems(gate, chapter)),
        ];
        hints.push(...frameHints);
        return {label: frame.label, sections};
    });
    const tail = previousTail === null ? [] : [{label: "上一章末尾", text: previousTail}];
    const closing: BriefSection[] = [{key: "previous", title: fixed.TITLES.previous, items: tail}, {key: "target", title: fixed.TITLES.target, items: [{label: "目标字数", text: String(input.targetWords), protect: true}]}];
    const text = render(common, parts, closing, omitted);
    const record: BriefRecord = {
        inputDigest: view.stamp.inputDigest,
        instructionVersion: instruction?.version ?? null,
        // 算出来的细纲按写给写手的文字记：节拍、注释改了，或关卡扣下的不同了，都算细纲变了。
        outlineDigest: input.digest(input.outline ?? outline.items.map((item) => item.text).join("\n")),
        targetWords: input.targetWords,
        previousDigest: previousTail === null ? null : input.digest(previousTail),
        pluginVersion: input.pluginVersion,
        omitted,
    };
    return {brief: {text, common: [...common, ...closing], parts, hints, record}, gates, pov: povId, outlineFrames: framed.map((item) => item.outline), previousTail};
}

/** 写手要先知道的几样：章名、视角。没有的不写；章名写到不能给写手的条目时也不写。地点在细纲的各场里。 */
function chapterItems(title: string | undefined, gates: readonly Gate[], pov: string | null, instruction: InstructionSnapshot | undefined): BriefItem[] {
    const named = title === undefined || title.trim() === "" || gates.some((gate) => gate.withheldIn(title).length > 0) ? [] : [`章名：${title.trim()}`];
    const viewed = instructionLines(gates, {...instruction, ...(pov === null ? {} : {pov: {kind: "entry", id: pov}})} as InstructionSnapshot).map((item) => item.text).filter((line) => line.startsWith("视角"));
    return [...named, ...viewed].map((text) => ({label: text.slice(0, 4), text, protect: true}));
}

/** 名字就是真相的知识点只写一遍；段首说清这些是要守住的，不是要写出来的。 */
const guardedSecrets = (section: BriefSection): BriefSection => (section.key !== "secrets" || section.items.length === 0 ? section : {
    ...section,
    items: [{label: "说明", text: fixed.SECRETS_HEADER, protect: true}, ...section.items.map((item) => {
        const [name, ...lines] = item.text.split("\n");
        return {...item, text: [name, ...lines.filter((line) => line !== `真相：${name!}` && line !== `真相：${name!}（${name!}）`)].join("\n")};
    })],
});

/**
 * 面向敏捷写作管线（docs/specs/writing/pipeline.md 输出 2）的无自陈投影简报：
 * - 开头写章名与视角（`title` 由调用方给），秘密一段的段首说清是要守住的；
 * - 复用同一份 Gate 遮挡计算，剥离三栏 `selfReport`（防止模型在小说正文尾部输出三栏自陈报告）、`instruction` 与 `target`（避免与管线控制槽位和 AI 便签重复双注入）；
 * - 确定性导出已遮挡的 `PipelineInvariant[]`，绝不绕过 Gate 暴露未揭晓底牌。
 */
export function composePipelineBrief(input: BriefInput & {readonly title?: string; readonly writingInstruction?: string}): PipelineBriefResult | "chapter-not-found" | "line-not-found" {
    const composed = compose(input);
    if (typeof composed === "string") return composed;
    const {brief: full, gates, pov, outlineFrames, previousTail} = composed;
    const writingInstructionWithheld = input.writingInstruction !== undefined && input.writingInstruction.trim() !== ""
        ? isWritingInstructionWithheld(outlineFrames, previousTail, input.writingInstruction)
        : false;

    // 写过的拍也参与了“每个人只用哪一边的名字”的判断，算完再拿掉。
    const outline = full.common.filter((section) => section.key === "outline").map((section) => (input.rest === true ? {...section, items: section.items.filter((item) => item.written !== true)} : section));
    const about = chapterItems(input.title, gates, pov, input.instruction);
    const commonHead: BriefSection[] = [...(about.length === 0 ? [] : [{key: "chapter", title: fixed.TITLES.chapter, items: about}]), ...outline];
    const closing = full.common.filter((section) => section.key === "previous");
    const strippedParts: BriefPart[] = full.parts.map((part) => ({
        label: part.label,
        sections: part.sections.filter((section) => section.key !== "selfReport").map(guardedSecrets),
    }));
    const strippedOmitted = full.record.omitted.filter(
        (entry) => !entry.startsWith(`${fixed.TITLES.instruction}：`) && !entry.startsWith(`${fixed.BRIEF_PARTS.selfReport}：`),
    );
    const text = render(commonHead, strippedParts, closing, strippedOmitted);

    const invariants: PipelineInvariant[] = [];
    for (let partIndex = 0; partIndex < strippedParts.length; partIndex++) {
        const part = strippedParts[partIndex]!;
        const addressSection = part.sections.find((section) => section.key === "address");
        if (addressSection !== undefined) {
            let addrIndex = 0;
            for (const item of addressSection.items) {
                if (item.text === fixed.ADDRESS_FOOTER) continue;
                const sep = item.text.indexOf(" = ");
                if (sep <= 0) continue;
                const narrative = item.text.slice(0, sep).trim();
                const reference = item.text.slice(sep + 3).trim();
                if (narrative === "" || reference === "" || narrative === reference) continue;
                invariants.push({
                    id: `inv:address:${String(partIndex)}:${String(addrIndex++)}`,
                    kind: "address_rule",
                    statement: `叙述中指代“${reference}”须使用“${narrative}”（${fixed.ADDRESS_FOOTER}）`,
                    forbiddenTerms: [reference],
                });
            }
        }

        const secretsSection = part.sections.find((section) => section.key === "secrets");
        if (secretsSection !== undefined) {
            secretsSection.items.filter((item) => item.text !== fixed.SECRETS_HEADER).forEach((item, secretIndex) => {
                const summary = item.text.split("\n").map((line) => line.trim()).filter(Boolean).join("；");
                if (summary !== "" && summary !== fixed.NONE) {
                    invariants.push({
                        id: `inv:secrecy:${String(partIndex)}:${String(secretIndex)}`,
                        kind: "secrecy_gate",
                        statement: summary,
                    });
                }
            });
        }

        const foreshadowSection = part.sections.find((section) => section.key === "foreshadow");
        if (foreshadowSection !== undefined) {
            foreshadowSection.items.forEach((item, fsIndex) => {
                const summary = item.text.split("\n").map((line) => line.trim()).filter(Boolean).join("；");
                if (summary !== "" && summary !== fixed.NONE) {
                    invariants.push({
                        id: `inv:foreshadow:${String(partIndex)}:${String(fsIndex)}`,
                        kind: "must_keep_fact",
                        statement: summary,
                    });
                }
            });
        }

        const planSection = part.sections.find((section) => section.key === "plan");
        if (planSection !== undefined) {
            planSection.items.forEach((item, planIndex) => {
                const firstLine = item.text.split("\n")[0]?.trim() ?? "";
                if (firstLine !== "" && firstLine !== fixed.NONE) {
                    invariants.push({
                        id: `inv:plan:${String(partIndex)}:${String(planIndex)}`,
                        kind: "must_keep_fact",
                        statement: firstLine,
                    });
                }
            });
        }
    }

    if (input.instruction?.ending !== undefined && input.instruction.ending.trim() !== "") {
        invariants.push({
            id: "inv:ending:0",
            kind: "ending_anchor",
            statement: fixed.ending(input.instruction.ending.trim()),
        });
    }
    if (input.instruction?.avoid !== undefined) {
        input.instruction.avoid.forEach((term, avoidIndex) => {
            const trimmed = term.trim();
            if (trimmed === "") return;
            invariants.push({
                id: `inv:forbid:${String(avoidIndex)}`,
                kind: "forbid_topic",
                statement: `本章禁止写出或触碰：${trimmed}`,
                forbiddenTerms: [trimmed],
            });
        });
    }

    return {
        text,
        common: [...commonHead, ...closing],
        parts: strippedParts,
        hints: full.hints,
        record: {...full.record, omitted: strippedOmitted},
        invariants,
        beats: plannedBeats(input),
        ...(writingInstructionWithheld ? {writingInstructionWithheld: true} : {}),
    };
}

/** 这一稿要写的节拍：接着写的不列写过的。设想的、待定的不算数，不列。同一拍在回溯前后都讲到时只列一次。 */
function plannedBeats({view, chapter, instruction, rest}: BriefInput): PipelineBriefResult["beats"] {
    const frames = framesOf(view, chapter, instruction);
    if (typeof frames === "string") return [];
    const beats = new Map<string, string>();
    for (const frame of frames) {
        for (const group of chapterOutline(frame.view, chapter).groups) {
            for (const beat of group.beats) if (!beat.idea && !beat.held && (rest !== true || beat.state !== "written") && !beats.has(beat.beat)) beats.set(beat.beat, beat.text);
        }
    }
    return [...beats].map(([id, text]) => ({id, text}));
}

const BRIEF_KEYS = new Set(["rules", "secrets", "people", "scene", "address", "foreshadow", "decisions", "reader", "allowed", "selfReport"]);

/** 整份上下文的文字：段标题写在前；没有内容的段写“无”；简报里的各段降一级标题；裁掉的在末尾写一句。 */
function render(common: readonly BriefSection[], parts: readonly BriefPart[], closing: readonly BriefSection[], omitted: readonly string[]): string {
    const block = (title: string, items: readonly BriefItem[], level = "##") => `${level} ${title}\n${items.length === 0 ? fixed.NONE : items.map((item) => item.text).join("\n")}`;
    const out: string[] = common.map((s) => block(s.title, s.items));
    for (const part of parts) {
        if (part.label !== null) out.push(`# ${part.label}`);
        let briefOpened = false;
        for (const s of part.sections) {
            if (BRIEF_KEYS.has(s.key)) {
                if (!briefOpened) {
                    out.push(`## ${fixed.TITLES.brief}`);
                    briefOpened = true;
                }
                out.push(block(s.title, s.items, "###"));
            } else out.push(block(s.title, s.items));
        }
    }
    for (const s of closing) out.push(block(s.title, s.items));
    if (omitted.length > 0) out.push(fixed.omitted(omitted));
    return out.join("\n\n");
}
