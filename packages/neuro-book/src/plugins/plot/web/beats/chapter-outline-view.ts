/**
 * 细纲页（docs/specs/plot/author-ui.md“细纲”）画的几样：组底的汇总、全章去重守密清单、作者注释、重算前后哪几条变了、哪一组还是原来那一组。
 * 细纲本身由服务算（`core/outline`），这里只把编号换成名字、过滤无变化补丁、归拢汇总行，不另算分组和次序。
 */

import type {WithheldNote} from "../../core/brief/outline";
import type {ChapterOutline, OutlineBeat, OutlineGroup, OutlineNote, OutlineNoteOrigin, UnplacedNote} from "../../core/outline";
import type {NoteTarget} from "../../core/outline/note-writes";
import type {PlotText} from "../text";
import {changesNothing, patchLook} from "./item-patch";
import type {PatchLook} from "./item-patch";

/** 汇总里的一枚小片。 */
export interface LedgerPill {
    readonly key: string;
    readonly label: string;
    readonly title: string;
    readonly tone: "warn" | "seed" | "done" | null;
}
/** 这一组动到的一件秘密，或全章需守住的一件秘密：叫什么、读者知不知道。在场的人各知道多少在“人物”页。 */
export interface LedgerSecret {
    readonly key: string;
    readonly name: string;
    readonly reader: string;
}
export interface OutlineLedger {
    readonly changes: readonly LedgerPill[];
    readonly seeds: readonly LedgerPill[];
    readonly secrets: readonly LedgerSecret[];
    /** 没动到、但在场的人身上带着、写的时候要守住的几件，只有名字。 */
    readonly guarded: readonly string[];
}

export interface LedgerSource {
    readonly text: PlotText;
    /** 条目的名字；认不出为 null。 */
    readonly nameOf: (id: string) => string | null;
}

const SEED = {plant: "cheat.seed.plant", echo: "cheat.seed.echo", mislead: "cheat.seed.mislead", partial: "cheat.seed.partial", payoff: "cheat.seed.payoff"} as const;
const LEARNED = {knows: "cheat.learned.knows", misbelieves: "cheat.learned.misbelieves", suspects: "cheat.learned.suspects", forgot: "cheat.learned.forgot", unaware: "cheat.learned.unaware", none: "cheat.learned.unaware"} as const;
const READER = {knows: "cheat.outline.readerKnows", suspects: "cheat.outline.readerSuspects", unaware: "cheat.outline.readerUnaware"} as const;

/** 一处设定变化写成一枚小片，字同节拍上的小片。 */
function patchPill(look: PatchLook, text: PlotText): {readonly label: string; readonly title: string} {
    const head = `${look.who}${text("fmt.dot")}${look.field}`;
    const change = look.before !== null && look.after !== null ? text("cheat.fromTo", {before: look.before, after: look.after}) : look.after;
    const title = change === null ? head : text("fmt.labeled", {label: head, value: change});
    if (look.chip !== null) return {label: look.chip, title};
    const arrow = look.trend === "down" ? "↘" : look.trend === "up" ? "↗" : "→";
    return {label: `${look.field} ${look.before ?? ""} ${arrow} ${look.after ?? ""}`, title};
}

export function outlineLedger(group: OutlineGroup, source: LedgerSource): OutlineLedger {
    const {text, nameOf} = source;
    const changes: LedgerPill[] = [];
    const seeds = new Map<string, LedgerPill>();
    for (const beat of group.beats) {
        for (const [at, patch] of beat.patches.entries()) {
            // 过滤前后值完全相同的无变化补丁（例如“原身 → 原身”），避免污染细纲本场记账。
            if (changesNothing(patch)) continue;
            const look = patchLook(patch, nameOf, text);
            changes.push({key: `${beat.beat}:p${String(at)}`, ...patchPill(look, text), tone: look.warn ? "warn" : null});
        }
        for (const learn of beat.learns) {
            const line = text("cheat.outline.learns", {name: nameOf(learn.person) ?? learn.person, degree: text(LEARNED[learn.after.degree]), point: nameOf(learn.point) ?? learn.point});
            changes.push({key: `${beat.beat}:k${learn.person}:${learn.point}`, label: line, title: line, tone: learn.after.degree === "misbelieves" ? "warn" : null});
        }
        for (const seed of beat.seeds) {
            const label = text("cheat.seedChip", {role: text(SEED[seed.role]), name: nameOf(seed.foreshadow) ?? seed.foreshadow});
            seeds.set(`${seed.foreshadow}:${seed.role}`, {key: `${seed.foreshadow}:${seed.role}`, label, title: seed.note ?? label, tone: seed.role === "payoff" && beat.state === "written" ? "done" : "seed"});
        }
    }
    // 读者和在场的人都已经知道的，不用守。
    return {
        changes,
        seeds: [...seeds.values()],
        secrets: group.knowing.filter((item) => item.secret && item.touched).map((item) => ({key: item.point, name: nameOf(item.point) ?? item.point, reader: text(READER[item.reader])})),
        guarded: group.knowing.filter((item) => item.secret && !item.touched && (item.reader !== "knows" || item.people.some((person) => person.degree !== "knows"))).map((item) => nameOf(item.point) ?? item.point),
    };
}

/**
 * 全章统一去重后的“还需守住的秘密”清单：按知识点 id 去重，避免相邻多个分组重复渲染“秘密 · 还要守住 N 件”。
 * 读者尚不知情的绝密/保密项排在前面，便于卷首「不能说破」暖锚点卡片一眼先露出最关键红线。
 */
export function chapterGuardedSecrets(groups: readonly OutlineGroup[], source: LedgerSource): readonly LedgerSecret[] {
    const {text, nameOf} = source;
    const rank = {unaware: 0, suspects: 1, knows: 2} as const;
    const found = new Map<string, {readonly item: LedgerSecret; readonly order: number; readonly rank: number}>();
    let seq = 0;
    for (const group of groups) {
        for (const item of group.knowing) {
            if (!item.secret || item.touched) continue;
            if (item.reader === "knows" && !item.people.some((person) => person.degree !== "knows")) continue;
            if (!found.has(item.point)) {
                found.set(item.point, {
                    item: {key: item.point, name: nameOf(item.point) ?? item.point, reader: text(READER[item.reader])},
                    order: seq,
                    rank: rank[item.reader],
                });
                seq += 1;
            }
        }
    }
    return [...found.values()].sort((a, b) => a.rank - b.rank || a.order - b.order).map((entry) => entry.item);
}

/** 细纲里这一条看得见的样子。前面别的条改了引起的“改前是多少”不算：那一条自己没变。 */
const look = (group: OutlineGroup, beat: OutlineBeat): string => JSON.stringify([
    group.scene, beat.text, beat.state, beat.idea, beat.held, beat.place, beat.present,
    beat.seeds.map((seed) => [seed.foreshadow, seed.role]), beat.reveals, beat.patches.map((patch) => [patch.entry, patch.path, patch.element, patch.op, patch.after]),
    beat.learns.map((learn) => [learn.person, learn.point, learn.after]),
]);
export function beatLooks(groups: readonly OutlineGroup[]): ReadonlyMap<string, string> {
    return new Map(groups.flatMap((group) => group.beats.map((beat) => [beat.beat, look(group, beat)] as const)));
}
/** 改过与新来的那几条。 */
export function touchedBeats(before: ReadonlyMap<string, string>, now: ReadonlyMap<string, string>): readonly string[] {
    return [...now].flatMap(([beat, words]) => (before.get(beat) === words ? [] : [beat]));
}

export interface KeyedGroup {
    readonly key: string;
    readonly beats: readonly string[];
}
/**
 * 重算以后哪一组还是原来那一组：没归场的一组拿第一条当编号，在它前面插一条编号就变了，照编号画的话整组会收掉再长出来。这里按共同的条数认，一样多时
 * 取先出现的；一组都不剩的才是新的一组。
 */
export function keepGroupKeys(before: readonly KeyedGroup[], groups: readonly OutlineGroup[]): readonly KeyedGroup[] {
    const free = new Map(before.map((group) => [group.key, new Set(group.beats)]));
    const taken = new Set<string>();
    return groups.map((group): KeyedGroup => {
        const beats = group.beats.map((beat) => beat.beat);
        let best: {readonly key: string; readonly shared: number} | null = null;
        for (const [key, had] of free) {
            const shared = beats.filter((beat) => had.has(beat)).length;
            if (shared > (best?.shared ?? 0)) best = {key, shared};
        }
        let key = best?.key ?? group.key;
        while (taken.has(key)) key = `${key}'`;
        taken.add(key);
        free.delete(key);
        return {key, beats};
    });
}

// ── 作者注释 ──

/** 画出来的一条注释。 */
export interface NoteCard {
    readonly id: string;
    readonly text: string;
    /** 写在抬头里的一句：整章的，或原来记在哪、为什么没处挂；挂在原处的为 null。 */
    readonly origin: string | null;
    /** 不发给写手的原因；照发的为 null。`words` 是字里写到的那几个词，画线；一个都没直接写到时靠 `why` 说。 */
    readonly kept: {readonly why: string; readonly words: readonly string[]} | null;
}
type NotedOutline = Pick<ChapterOutline, "groups" | "notes" | "unplaced"> & {readonly withheld: readonly WithheldNote[]};
const UNPLACED = {deleted: "cheat.note.beatDeleted", untold: "cheat.note.untold", chapterGone: "cheat.note.chapterGone"} as const;

/** 一章细纲上的全部注释，按 id。`wordsOf` 是条目的名字与别名。 */
export function noteCards(outline: NotedOutline, source: {readonly text: PlotText; readonly wordsOf: (entry: string) => readonly string[]}): ReadonlyMap<string, NoteCard> {
    const {text, wordsOf} = source;
    const withheld = new Map(outline.withheld.map((item) => [item.note, item]));
    const keptOf = (note: OutlineNote | UnplacedNote): NoteCard["kept"] => {
        const item = withheld.get(note.id);
        if (item === undefined) return null;
        if (item.reason === "unsettled") return {why: text("cheat.note.unsettled"), words: []};
        const names = item.entries.map(wordsOf);
        return {why: text("cheat.note.names", {names: names.map((words) => words[0]).filter((word) => word !== undefined).join(text("fmt.list"))}), words: names.flat().filter((word) => note.text.includes(word))};
    };
    const whereOf = ({kind, title, beats}: OutlineNoteOrigin): string => text(kind === "chapter" ? "cheat.note.whole" : "cheat.note.from", {where: title ?? beats.map((beat) => beat.text).join(text("fmt.dot"))});
    const card = (note: OutlineNote, whole: boolean): NoteCard => ({id: note.id, text: note.text, origin: whole ? text("cheat.note.whole") : note.moved ? whereOf(note.origin) : null, kept: keptOf(note)});
    return new Map([
        ...outline.notes.map((note) => card(note, true)),
        ...outline.groups.flatMap((group) => [...group.notes, ...group.beats.flatMap((beat) => beat.notes)].map((note) => card(note, false))),
        // 没处挂的本来就不给写手（plot/outline.md 输出 12）。
        ...outline.unplaced.map((note): NoteCard => ({id: note.id, text: note.text, origin: [whereOf(note.origin), text(UNPLACED[note.why])].join(text("fmt.dot")), kept: {why: text("cheat.note.unplaced"), words: []}})),
    ].map((item) => [item.id, item]));
}

/** 正写着的一条此刻画在哪：拍的 id、组的 `key`、整章；挂的地方没了时为 null，列在最下面。规则同服务端的归处，存下以后不挪地方。 */
export function noteHome(groups: readonly OutlineGroup[], on: NoteTarget): {readonly beat: string} | {readonly group: string} | "chapter" | null {
    if (on.kind === "chapter") return "chapter";
    if (on.kind === "beat") return groups.some((group) => group.beats.some((beat) => beat.beat === on.beat)) ? {beat: on.beat} : null;
    const scene = on.scene === null ? undefined : groups.find((group) => group.scene === on.scene);
    if (scene !== undefined) return {group: scene.key};
    const shared = (group: OutlineGroup): number => group.beats.filter((beat) => on.beats.includes(beat.beat)).length;
    const best = groups.reduce<OutlineGroup | null>((most, group) => (shared(group) > (most === null ? 0 : shared(most)) ? group : most), null);
    return best === null ? null : {group: best.key};
}
