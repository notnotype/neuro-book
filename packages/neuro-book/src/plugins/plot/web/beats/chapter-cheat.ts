/**
 * “本章剧情”（`ChapterCheatView.vue`）的数据：本章讲的拍、这一章的细纲概要、伏笔、要留意的事与在场人物各知道什么。
 * 全是从拍商店与剧情服务的结果算出来的，不存东西；没有的不编。
 */

import type {DeepReadonly} from "vue";

import type {AuthorLedgerRow} from "../../core/author/ledger";
import type {AuthorDegree} from "../../core/author/knowing";
import type {SecretRow} from "../../core/author/secrets";
import type {BeforeWriting} from "../../core/before-writing";
import type {Role} from "../../core/foreshadowing";
import type {AuthorOutputs} from "../author";
import type {PlotText} from "../text";
import type {Beat, BeatIndex, BeatState, Telling} from "./story-beat-model";

// ── 拍与细纲 ──

export interface CheatBeat {
    readonly telling: Telling;
    readonly beat: Beat;
    readonly orderIndex: number;
    readonly perspectiveName: string | null;
    readonly perspectiveHue: string | null;
    readonly sceneTitle: string | null;
    /** 正文里找得到、排了还没写、写过但对应的正文找不到了。 */
    readonly status: "written" | "planned" | "lost";
    /** 第一个起因的一句话。 */
    readonly cause: string | null;
}

export function chapterBeats(state: BeatState, index: BeatIndex, chapterId: string): readonly CheatBeat[] {
    return state.tellings
        .filter((telling) => telling.chapterId === chapterId && index.beatById.has(telling.beatId))
        .sort((a, b) => a.order - b.order || a.id.localeCompare(b.id))
        .map((telling, at): CheatBeat => {
            const beat = index.beatById.get(telling.beatId)!;
            const perspective = index.perspectiveById.get(telling.perspectiveId);
            const cause = beat.causes[0];
            return {
                telling,
                beat,
                orderIndex: at + 1,
                perspectiveName: perspective?.name ?? null,
                perspectiveHue: perspective?.hue ?? null,
                sceneTitle: beat.sceneId === undefined ? null : (index.sceneById.get(beat.sceneId)?.title ?? null),
                status: telling.writtenEffective === true ? "written" : telling.lostReason === undefined ? "planned" : "lost",
                cause: cause === undefined ? null : (index.beatById.get(cause.beatId)?.text ?? null),
            };
        });
}

/** 这一章的细纲：作者没有另写一段的地方，由本章各拍归纳。 */
export interface ChapterOutline {
    /** 各拍的一句话，按讲述先后。 */
    readonly lines: readonly string[];
    readonly perspectives: readonly string[];
    readonly people: readonly string[];
    readonly places: readonly string[];
}

export function chapterOutline(beats: readonly CheatBeat[], index: BeatIndex): ChapterOutline {
    const unique = (values: Iterable<string | null | undefined>): string[] => [...new Set([...values].flatMap((value) => (value == null || value.trim() === "" ? [] : [value.trim()])))];
    return {
        lines: beats.map((item) => item.beat.text.trim()).filter((text) => text !== ""),
        perspectives: unique(beats.map((item) => item.perspectiveName)),
        people: unique(beats.flatMap((item) => item.beat.participants)),
        places: unique(beats.map((item) => item.beat.place ?? (item.beat.sceneId === undefined ? null : index.sceneById.get(item.beat.sceneId)?.place))),
    };
}

/** 本章在它那一卷里的位置，与前后各一章（按全书先后）。 */
export interface ChapterPlace {
    readonly volume: string | null;
    readonly index: number;
    readonly count: number;
    readonly previous: string | null;
    readonly next: string | null;
}

export function chapterPlace(state: BeatState, chapterId: string): ChapterPlace | null {
    const chapters = state.chapters.filter((chapter) => chapter.order > 0).sort((a, b) => a.order - b.order);
    const at = chapters.findIndex((chapter) => chapter.id === chapterId);
    const chapter = chapters[at];
    if (chapter === undefined) return null;
    const siblings = chapters.filter((item) => item.volumeId === chapter.volumeId);
    const volume = state.volumes.find((item) => item.id === chapter.volumeId);
    return {
        volume: volume === undefined ? null : (volume.title.trim() || volume.label),
        index: siblings.indexOf(chapter) + 1,
        count: siblings.length,
        previous: chapters[at - 1]?.id ?? null,
        next: chapters[at + 1]?.id ?? null,
    };
}

// ── 伏笔 ──

export type ForeshadowGroup = "planted" | "echoed" | "silent";

export interface CheatForeshadow {
    readonly id: string;
    readonly name: string;
    readonly group: ForeshadowGroup;
    /** 本章里的那一处是什么；久未提起的没有。 */
    readonly role: Role | null;
    readonly written: boolean;
    readonly note: string | null;
    readonly silentChapters: number | null;
    /** 埋在哪一章；就在本章埋的、还没有埋下节点的为 null。 */
    readonly plantedIn: string | null;
    /** 上次在正文里提到它的那一章；就是本章、或正文里还没有的为 null。 */
    readonly lastMentioned: string | null;
}

/** 久未提起的至多列这么多条：再多就该去账本看。 */
const SILENT_MAX = 8;

/** 本章埋下的、本章提到的（呼应、误导、半揭、兑现），与埋下之后很久没有再提的。一条伏笔在本章有几处时按最先的一处归组。 */
export function chapterForeshadows(chapterId: string, rows: readonly AuthorLedgerRow[], names: Readonly<Record<string, {readonly name: string}>>): readonly CheatForeshadow[] {
    const nameOf = (row: AuthorLedgerRow): string => names[row.id]?.name ?? row.name ?? row.id;
    const here: CheatForeshadow[] = [];
    const silent: CheatForeshadow[] = [];
    const elsewhere = (chapter: string | null | undefined): string | null => (chapter == null || chapter === chapterId ? null : chapter);
    const placesOf = (row: AuthorLedgerRow) => ({plantedIn: elsewhere(row.nodes.find((item) => item.role === "plant")?.chapter), lastMentioned: elsewhere(row.lastMentioned)});
    for (const row of rows) {
        const node = row.nodes.find((item) => item.chapter === chapterId);
        if (node !== undefined) {
            here.push({id: row.id, name: nameOf(row), group: node.role === "plant" ? "planted" : "echoed", role: node.role, written: node.written, note: node.note ?? null, silentChapters: null, ...placesOf(row)});
        } else if (row.silence?.long === true && !row.dropped && row.stage !== "paidOff") {
            silent.push({id: row.id, name: nameOf(row), group: "silent", role: null, written: false, note: null, silentChapters: row.silence.chapters, ...placesOf(row)});
        }
    }
    silent.sort((a, b) => (b.silentChapters ?? 0) - (a.silentChapters ?? 0));
    return [...here, ...silent.slice(0, SILENT_MAX)];
}

// ── 要留意的事 ──

export interface CheatGuard {
    readonly key: string;
    readonly kind: "overdue-decision" | "premise-changed" | "guard";
    readonly title: string;
    readonly detail: string;
}

/** 把一处发现指着的东西换成名字；读不到名字的返回 null。 */
export type NameOfRef = (ref: {readonly kind: string; readonly id: string}) => string | null;

function subjectOf(objects: readonly {readonly kind: string; readonly id: string}[], nameOf: NameOfRef): string {
    return [...new Set(objects.flatMap((ref) => nameOf(ref) ?? []))].slice(0, 2).join(" · ");
}

export function chapterGuards(before: BeforeWriting, nameOf: NameOfRef, text: PlotText): readonly CheatGuard[] {
    const overdue = new Set(before.lines.flatMap((line) => line.overdue));
    return [
        ...[...overdue].map((id): CheatGuard => ({key: `overdue:${id}`, kind: "overdue-decision", title: nameOf({kind: "decision", id}) ?? id, detail: text("cheat.reminderOverdue")})),
        ...before.lines.flatMap((line) => line.premiseChanged.map((finding, at): CheatGuard => ({
            key: `premise:${line.line}:${String(at)}`,
            kind: "premise-changed",
            title: subjectOf(finding.objects, nameOf) || text("cheat.reminderPremise"),
            detail: text("cheat.reminderPremise"),
        }))),
        ...before.lines.flatMap((line) => line.guards.map((finding, at): CheatGuard => ({
            key: `guard:${line.line}:${String(at)}`,
            kind: "guard",
            title: subjectOf(finding.objects, nameOf) || text("cheat.reminderGuard"),
            detail: text("cheat.reminderGuard"),
        }))),
    ];
}

// ── 人物与知情 ──

export type StageDegree = "misbelieves" | "suspects" | "knows" | "unaware" | "forgot";

export interface StageKnowing {
    readonly pointId: string;
    readonly pointName: string;
    readonly degree: StageDegree;
    /** 误信时相信的是什么。 */
    readonly belief: string | null;
    /** 读者与人物知道得不一样时写在哪里不一样。 */
    readonly gap: string | null;
    readonly redline: boolean;
}

export interface StagePerson {
    readonly id: string;
    readonly name: string;
    /** 这一章讲的拍里有这个人物；没有拍写人物时列的是主要人物，为 false。 */
    readonly present: boolean;
    readonly knowing: readonly StageKnowing[];
}

/** 一章至多列几个在场的人；点名读取也按它，服务一次至多点 12 个。 */
export const STAGE_PEOPLE_MAX = 8;
const KNOWING_MAX = 6;

const GAP_KEY = {
    misbelieves: "cheat.stageReaderKnowsMisbelieves",
    unaware: "cheat.stageReaderKnowsUnaware",
    forgot: "cheat.stageReaderKnowsUnaware",
    suspects: "cheat.stageReaderKnowsSuspects",
} as const;

function gapOf(degree: StageDegree, reader: SecretRow["reader"]["degree"], text: PlotText): string | null {
    if (reader === "knows" && degree !== "knows") return text(GAP_KEY[degree]);
    return reader === "unaware" && degree === "knows" ? text("cheat.stageReaderUnaware") : null;
}

const DEGREE_WEIGHT: Readonly<Record<StageDegree, number>> = {misbelieves: 60, suspects: 40, unaware: 30, knows: 20, forgot: 10};
const weightOf = (item: StageKnowing): number => DEGREE_WEIGHT[item.degree] + (item.redline ? 100 : 0) + (item.gap === null ? 0 : 15) + (item.belief === null ? 0 : 10);

/**
 * 在场的每个人对各个秘密知道多少。`present` 是本章拍里的人物 id（按出现先后）；一个都没有时列服务缺省点名的人（主要角色，没有时按知情
 * 记录与名字挑几个）。双方都不知道、又没有保密红线的不列。给了 `only` 时只列这一个人，他不知道的也列出来：换成他的眼睛看，要紧的正是
 * 哪些事他还不能说。
 */
export function stagePeople(output: AuthorOutputs["secrets"], present: readonly string[], nameOfEntry: (id: string) => string | null, text: PlotText, only: string | null = null): readonly StagePerson[] {
    const people = only !== null ? [only] : present.length > 0 ? present : output.people;
    return people.slice(0, STAGE_PEOPLE_MAX).map((id): StagePerson => {
        const knowing = output.items.flatMap((row): StageKnowing[] => {
            const cell = row.people[id];
            const raw: AuthorDegree = cell?.degree ?? "none";
            const degree: StageDegree = raw === "misbelieves" || raw === "suspects" || raw === "knows" || raw === "forgot" ? raw : "unaware";
            const gap = gapOf(degree, row.reader.degree, text);
            const redline = row.guards.length > 0;
            if (only === null && degree === "unaware" && gap === null && !redline) return [];
            const belief = degree === "misbelieves" ? (cell?.belief?.trim() ?? "") : "";
            return [{pointId: row.point, pointName: output.names[row.point]?.name ?? nameOfEntry(row.point) ?? row.point, degree, belief: belief === "" ? null : belief, gap, redline}];
        });
        return {
            id,
            name: output.names[id]?.name ?? nameOfEntry(id) ?? id,
            present: present.includes(id),
            knowing: knowing.sort((a, b) => weightOf(b) - weightOf(a)).slice(0, only === null ? KNOWING_MAX : undefined),
        };
    });
}

/** 本章拍里的人物，按出现先后。 */
export function castOf(changes: DeepReadonly<ReadonlyArray<{readonly id: string; readonly cast?: ReadonlyArray<{readonly who?: string}>}>>, beats: readonly CheatBeat[]): readonly string[] {
    const byId = new Map(changes.map((change) => [change.id, change]));
    return [...new Set(beats.flatMap((item) => (byId.get(item.beat.id)?.cast ?? []).flatMap((member) => member.who || [])))];
}
