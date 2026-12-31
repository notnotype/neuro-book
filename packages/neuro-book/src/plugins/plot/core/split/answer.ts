/**
 * 读模型回的话，照世界与粗纲核对（docs/specs/plot/split.md 输出 6、7）。核对不过的只丢那一项，不丢整条节拍：那句话还在节拍的文字里。
 *
 * 一行一条而不是一整个 JSON：边回边数得出拆了几条，断在半路时前面的几条也还认得出。
 */

import type {CanonReadView, EntryView, Patch} from "@notnotype/nb-canon/schema";

import {DRAFT_QUOTE_MAX, ENTRY_TYPES} from "../../shared/declarations";
import type {SplitBeat, SplitInput, SplitRefs} from "../../shared/split";
import {BEAT_TEXT_MAX} from "../beats/beats";
import {truncateUtf16} from "../beats/helpers";
import {plainText, readDraft} from "./clauses";
import {entryNow, groundedEntries, nameList, openFields, rowOf} from "./material";
import {statedNumbers} from "./numbers";

type Line = Readonly<Record<string, unknown>>;
export interface AnswerLines {
    /** 写着节拍的行，按回的先后。 */
    readonly beats: readonly Line[];
    readonly done: boolean;
}

/** 认得出的行。还没写完的最后一行不算；代码块的围栏、数组的方括号与行尾逗号不碍事。 */
export function answerLines(text: string): AnswerLines {
    const beats: Line[] = [];
    let done = false;
    for (const raw of text.split("\n")) {
        const line = raw.trim().replace(/^\[\s*(?=\{)/u, "").replace(/,$/u, "").replace(/(?<=\})\s*\]$/u, "");
        if (!line.startsWith("{") || !line.endsWith("}")) continue;
        let value: unknown;
        try {
            value = JSON.parse(line);
        } catch {
            continue;
        }
        const item = value as Line;
        if (item.done === true) done = true;
        else if (typeof item.text === "string" && item.text.trim() !== "") beats.push(item);
    }
    return {beats, done};
}

export interface Checked {
    readonly readable: boolean;
    readonly half: boolean;
    readonly beats: SplitBeat[];
    readonly passed: string[];
}

const list = (value: unknown): readonly unknown[] => (Array.isArray(value) ? value : value === undefined || value === null ? [] : [value]);
const record = (value: unknown): Line | null => (typeof value === "object" && value !== null && !Array.isArray(value) ? value as Line : null);
const words = (value: unknown): string => (typeof value === "string" ? value.replace(/\s+/gu, " ").trim() : "");
const NAME_MAX = 100;
const NOTE_MAX = 120;

export function checkAnswer(view: CanonReadView, input: SplitInput & {readonly refs: SplitRefs; readonly reply: string; readonly cut: boolean}): Checked {
    const {chapter, refs} = input;
    const draft = readDraft(input.text);
    const plain = plainText(input.text);
    const answer = answerLines(input.reply);
    const half = input.cut || !answer.done;
    if (answer.beats.length === 0) return {readable: answer.done, half: false, beats: [], passed: answer.done ? refs.sent.map((index) => plainText(draft.quote(index, index))) : []};

    const views = new Map<string, EntryView | null>();
    const now = (id: string): EntryView | null => {
        if (!views.has(id)) views.set(id, entryNow(view, chapter, id));
        return views.get(id)!;
    };
    const typeOf = new Map(view.entries().map((entry) => [entry.id, entry.type] as const));
    const byName = new Map<string, string | null>();
    for (const entry of view.entries()) {
        const read = now(entry.id);
        // 两个条目同名时说不清是哪一个：当作对不上。
        for (const name of read === null ? [] : nameList(read)) byName.set(plainText(name), byName.has(plainText(name)) && byName.get(plainText(name)) !== entry.id ? null : entry.id);
    }
    const grounded = groundedEntries(view, chapter, input.text, (id) => {
        const read = now(id);
        return read === null ? [] : nameList(read);
    });
    /** 代号或名字指的条目；粗纲没提到的不算。 */
    const entryOf = (value: unknown): string | null => {
        const said = words(value);
        const code = /^e(\d+)$/u.exec(said);
        const id = code === null ? byName.get(plainText(said)) ?? null : refs.entries[Number(code[1]) - 1] ?? null;
        return id !== null && now(id) !== null ? id : null;
    };
    const mentioned = (value: unknown): string | null => {
        const id = entryOf(value);
        return id !== null && grounded.has(id) ? id : null;
    };
    /** 没有条目的叫法：粗纲里真有这几个字才留。 */
    const labelOf = (value: unknown): string | null => {
        const said = words(value);
        return said === "" || said.length > NAME_MAX || /^[eb]\d+$/u.test(said) || !plain.includes(plainText(said)) ? null : said;
    };

    const sent = new Set(refs.sent);
    const beats: SplitBeat[] = [];
    /** 第几行成了第几条；没留下的行不在里面。 */
    const nthOf = new Map<number, number>();
    const covered = new Set<number>();
    for (const [row, line] of answer.beats.entries()) {
        const range = spanOf(line.from, sent);
        if (range === null) continue;
        let {to} = range;
        const {from} = range;
        while (to > from && draft.quote(from, to).length > DRAFT_QUOTE_MAX) to -= 1;
        for (let index = from; index <= to; index += 1) covered.add(index);
        const quote = truncateUtf16(draft.quote(from, to), DRAFT_QUOTE_MAX);

        const cast: SplitBeat["cast"] = [];
        for (const [members, role] of [[line.people, "present"], [line.mentions, "mentioned"]] as const) for (const member of list(members)) {
            const who = mentioned(member);
            if (who !== null && typeOf.get(who) === ENTRY_TYPES.person) {
                if (!cast.some((other) => other.who === who)) cast.push({who, role});
                continue;
            }
            const label = who === null ? labelOf(member) : null;
            if (label !== null && !cast.some((other) => other.label === label)) cast.push({label, role});
        }
        const placeEntry = mentioned(line.place);
        const placeLabel = placeEntry === null ? labelOf(line.place) : null;
        const causes: SplitBeat["causes"] = list(line.because).flatMap((cause): SplitBeat["causes"] => {
            const said = words(cause);
            const known = /^b(\d+)$/u.exec(said);
            if (known !== null) return refs.beats[Number(known[1]) - 1] === undefined ? [] : [{change: refs.beats[Number(known[1]) - 1]!}];
            const nth = /^#(\d+)$/u.exec(said) === null ? undefined : nthOf.get(Number(said.slice(1)) - 1);
            return nth === undefined ? [] : [{nth}];
        });
        const same = /^b(\d+)$/u.exec(words(line.same));
        nthOf.set(row, beats.length);
        beats.push({
            quote,
            text: truncateUtf16(words(line.text), BEAT_TEXT_MAX),
            cast,
            place: placeEntry !== null ? {entry: placeEntry} : placeLabel !== null ? {label: placeLabel} : null,
            causes,
            patches: patchesOf(line, quote),
            seeds: list(line.seed).flatMap((item): SplitBeat["seeds"] => {
                const seed = record(item);
                const id = entryOf(seed?.id);
                const role = SEED_ROLES.find((known) => known === seed?.do);
                return id === null || role === undefined || typeOf.get(id) !== ENTRY_TYPES.foreshadow ? [] : [{foreshadow: id, role}];
            }),
            same: same === null ? null : refs.beats[Number(same[1]) - 1] ?? null,
        });
    }

    /** 这一行写的设定变化。读不出现值、数在原话里没写明、选项不在里面的都不收。 */
    function patchesOf(line: Line, quote: string): Patch[] {
        const patches: Patch[] = [];
        const push = (patch: Patch): void => {
            if (!patches.some((other) => other.at.entry === patch.at.entry && other.at.path === patch.at.path)) patches.push(patch);
        };
        const stated = statedNumbers(quote);
        // “从 4 万变成 3 万”只写了两头，差多少也算写明了。
        const said = (value: number): boolean => stated.some((one) => one === Math.abs(value) || stated.some((other) => Math.abs(one - other) === Math.abs(value)));
        for (const item of list(line.change)) {
            const change = record(item);
            const who = mentioned(change?.who);
            const entry = who === null ? null : now(who);
            if (change === null || who === null || entry === null) continue;
            if (change.with !== undefined) {
                relation(change, who, entry, push);
                continue;
            }
            const field = openFields(view, entry).find((one) => one.path === words(change.field));
            if (field === undefined) continue;
            const at = {entry: who, path: field.path};
            if (field.how === "note") {
                const note = words(change.note ?? change.to);
                if (note !== "" && note.length <= NOTE_MAX) push({op: "note", at, value: note});
            } else if (field.how === "option") {
                if (field.options.includes(words(change.to)) && change.to !== field.value) push({op: "set", at, value: words(change.to)});
            } else if (typeof change.add === "number") {
                if (change.add !== 0 && said(change.add)) push({op: "add", at, value: change.add});
            } else if (typeof change.to === "number" && stated.includes(change.to) && change.to !== field.value) push({op: "set", at, value: change.to});
        }
        for (const item of list(line.learn)) {
            const learn = record(item);
            const who = mentioned(learn?.who);
            const point = entryOf(learn?.what);
            const degree = LEARNED.find((known) => known === learn?.degree);
            const entry = who === null ? null : now(who);
            if (learn === null || who === null || entry === null || point === null || degree === undefined || typeOf.get(point) !== ENTRY_TYPES.point || entry.namespaces["know"] === undefined) continue;
            const row = rowOf(entry, "know", "知情", point);
            if (row?.程度 === degree) continue;
            const belief = degree === "misbelieves" ? words(learn.belief).slice(0, NOTE_MAX) : "";
            if (row === null) push({op: "listAdd", at: {entry: who, path: "know.知情"}, value: {id: point, 程度: degree, ...(belief === "" ? {} : {他以为的: belief})}});
            else {
                push({op: "set", at: {entry: who, path: `know.知情[${point}].程度`}, value: degree});
                if (belief !== "") push({op: "set", at: {entry: who, path: `know.知情[${point}].他以为的`}, value: belief});
            }
        }
        return patches;
    }

    function relation(change: Line, who: string, entry: EntryView, push: (patch: Patch) => void): void {
        const other = mentioned(change.with);
        if (other === null || other === who || entry.namespaces["rel"] === undefined) return;
        const row = rowOf(entry, "rel", "关系", other);
        const [kind, attitude] = [words(change.relation), words(change.attitude)];
        if (kind !== "" && kind.length <= NAME_MAX && row?.关系 !== kind) {
            if (row === null) push({op: "listAdd", at: {entry: who, path: "rel.关系"}, value: {id: other, 关系: kind}});
            else push({op: "set", at: {entry: who, path: `rel.关系[${other}].关系`}, value: kind});
        }
        // 态度是一笔一笔往下记的，要先有这一行；没有时只留在节拍的文字里。
        if (attitude !== "" && attitude.length <= NOTE_MAX && row !== null) push({op: "note", at: {entry: who, path: `rel.关系[${other}].态度`}, value: attitude});
    }

    return {readable: beats.length > 0 || answer.done, half: half && beats.length > 0, beats, passed: half ? [] : refs.sent.filter((index) => !covered.has(index)).map((index) => plainText(draft.quote(index, index)))};
}

const SEED_ROLES = ["plant", "echo", "mislead", "partial", "payoff"] as const;
const LEARNED = ["knows", "suspects", "misbelieves"] as const;

/** 模型写的段号（从 1 起）换成交去拆的那几段里挨着的一截；一段都不在里面时为 null。 */
function spanOf(value: unknown, sent: ReadonlySet<number>): {readonly from: number; readonly to: number} | null {
    const numbers = list(value).map(Number).filter(Number.isInteger);
    if (numbers.length === 0) return null;
    let [from, to] = [Math.min(...numbers) - 1, Math.max(...numbers) - 1];
    while (from <= to && !sent.has(from)) from += 1;
    if (from > to) return null;
    let end = from;
    while (end < to && sent.has(end + 1)) end += 1;
    return {from, to: end};
}
