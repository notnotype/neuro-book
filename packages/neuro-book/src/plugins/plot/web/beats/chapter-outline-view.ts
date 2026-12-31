/**
 * 细纲页（docs/specs/plot/author-ui.md“细纲”）画的几样：组底的汇总、重算前后哪几条变了、哪一组还是原来那一组。细纲本身由服务算
 * （`core/outline`），这里只把编号换成名字、把一组里的归拢成几行，不另算分组和次序。
 */

import type {OutlineBeat, OutlineGroup, OutlineKnowing} from "../../core/outline";
import type {PlotText} from "../text";
import {patchLook} from "./item-patch";
import type {PatchLook} from "./item-patch";

/** 汇总里的一枚小片。 */
export interface LedgerPill {
    readonly key: string;
    readonly label: string;
    readonly title: string;
    readonly tone: "warn" | "seed" | "done" | null;
}
/** 一件秘密此刻谁知道、谁不知道。 */
export interface LedgerSecret {
    readonly key: string;
    readonly line: string;
    /** 这一组没动到、但在场的人身上带着、写的时候要守住的几件，合成一行。 */
    readonly quiet: boolean;
}
export interface OutlineLedger {
    readonly changes: readonly LedgerPill[];
    readonly seeds: readonly LedgerPill[];
    readonly secrets: readonly LedgerSecret[];
    readonly echoes: readonly LedgerPill[];
}

export interface LedgerSource {
    readonly text: PlotText;
    /** 条目的名字；认不出为 null。 */
    readonly nameOf: (id: string) => string | null;
    /** 一个人的单字。 */
    readonly sealOf: (id: string) => string;
    readonly chapterLabel: (chapter: string) => string;
    /** 这一拍引出了哪几章的事：前因在细纲里，后果在条目里。 */
    readonly effectsOf: (beat: string) => readonly {readonly chapter: string | null; readonly text: string}[];
}

const SEED = {plant: "cheat.seed.plant", echo: "cheat.seed.echo", mislead: "cheat.seed.mislead", partial: "cheat.seed.partial", payoff: "cheat.seed.payoff"} as const;
const LEARNED = {knows: "cheat.learned.knows", misbelieves: "cheat.learned.misbelieves", suspects: "cheat.learned.suspects", forgot: "cheat.learned.forgot", unaware: "cheat.learned.unaware", none: "cheat.learned.unaware"} as const;
const DEGREE = {knows: "cheat.degree.knows", suspects: "cheat.degree.suspects", misbelieves: "cheat.degree.misbelieves", forgot: "cheat.degree.forgot", unaware: "cheat.degree.unaware", none: "cheat.degree.unaware"} as const;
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

function secretLine(item: OutlineKnowing, group: OutlineGroup, source: LedgerSource): string {
    const {text} = source;
    const byDegree = new Map<string, string[]>();
    for (const person of item.people) {
        const degree = text(DEGREE[person.degree]);
        byDegree.set(degree, [...(byDegree.get(degree) ?? []), source.sealOf(person.person)]);
    }
    const modes = new Set(group.beats.flatMap((beat) => beat.reveals.filter((reveal) => reveal.point === item.point).map((reveal) => reveal.mode)));
    const detail = [
        text(READER[item.reader]),
        ...[...byDegree].map(([degree, seals]) => `${seals.join("")}${degree}`),
        ...(modes.has("explicit") ? [text("cheat.outline.told")] : modes.has("hint") ? [text("cheat.outline.hinted")] : []),
    ].join(text("fmt.dot"));
    return text("cheat.outline.stance", {name: source.nameOf(item.point) ?? item.point, detail});
}

export function outlineLedger(group: OutlineGroup, source: LedgerSource): OutlineLedger {
    const {text, nameOf} = source;
    const changes: LedgerPill[] = [];
    const seeds = new Map<string, LedgerPill>();
    const echoes = new Map<string, {readonly label: string; readonly lines: string[]}>();
    const echo = (label: string, line: string): void => {
        const known = echoes.get(label);
        if (known === undefined) echoes.set(label, {label, lines: [line]});
        else if (!known.lines.includes(line)) known.lines.push(line);
    };
    for (const beat of group.beats) {
        for (const [at, patch] of beat.patches.entries()) {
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
        for (const cause of beat.causes) echo(`← ${cause.chapter === null ? text("cheat.causeUntold") : source.chapterLabel(cause.chapter)}`, cause.text);
        for (const effect of source.effectsOf(beat.beat)) echo(`→ ${effect.chapter === null ? text("cheat.effectUntold") : source.chapterLabel(effect.chapter)}`, effect.text);
    }
    // 读者和在场的人都已经知道的，不用守。
    const guarded = group.knowing.filter((item) => item.secret && !item.touched && (item.reader !== "knows" || item.people.some((person) => person.degree !== "knows"))).map((item) => nameOf(item.point) ?? item.point);
    return {
        changes,
        seeds: [...seeds.values()],
        secrets: [
            ...group.knowing.filter((item) => item.secret && item.touched).map((item) => ({key: item.point, line: secretLine(item, group, source), quiet: false})),
            ...(guarded.length === 0 ? [] : [{key: "guarded", line: text("fmt.labeled", {label: text("cheat.outline.guarded"), value: guarded.join(text("fmt.list"))}), quiet: true}]),
        ],
        echoes: [...echoes.values()].map(({label, lines}) => ({key: label, label, title: lines.join("\n"), tone: null})),
    };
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
