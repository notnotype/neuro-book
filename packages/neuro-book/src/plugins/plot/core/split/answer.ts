/**
 * 读模型回的话，照世界与粗纲核对（docs/specs/plot/split.md 输出 6）。核对不过的只丢那一项，不丢整条节拍：那句话还在节拍的文字里。
 * 设定变化要模型标明已经发生（`isDone`），原话也直接说了（`grounds.ts`）才收：读得懂意思的是模型，字眼核对只作兜底。
 *
 * 这里不管“和现在一样所以不用改”：现在的样子里可能就有这条节拍上次写的那几处。那几行此刻在不在也只如实带上（`rows`），由写入时定写法。
 *
 * 一行一条而不是一整个 JSON：边回边数得出拆了几条，断在半路时前面的几条也还认得出。
 */

import type {CanonReadView, EntryView, Patch} from "@notnotype/nb-canon/schema";

import {DRAFT_QUOTE_MAX, ENTRY_TYPES} from "../../shared/declarations";
import type {SplitBeat, SplitInput, SplitRefs} from "../../shared/split";
import {BEAT_TEXT_MAX} from "../beats/beats";
import {truncateUtf16} from "../beats/helpers";
import {draftBeats} from "./align";
import {plainText, readDraft} from "./clauses";
import {isMoney, isNamed, learnSaid, noteSaid, numberSaid, optionSaid, relationSaid, seedSaid, wholeSums} from "./grounds";
import type {Named, Saying} from "./grounds";
import {chapterStart, entryNow, groundedEntries, nameList, openFields, rowOf} from "./material";
import {rowAddress, rowsIn, settingKey} from "./settings";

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
    readonly seen: string[];
    readonly rows: {readonly row: string; readonly there: boolean}[];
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
    const seen = [...refs.beats];
    if (answer.beats.length === 0) return {readable: answer.done, half: false, beats: [], passed: answer.done ? refs.sent.map((index) => draft.plain(index)) : [], seen, rows: []};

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
        // 指的是书里的条目、却不是人（“哥哥”是一个身份）：照粗纲里的叫法留。
        const id = entryOf(value);
        const said = id === null ? words(value) : nameList(now(id)!).find((name) => plain.includes(plainText(name))) ?? "";
        return said === "" || said.length > NAME_MAX || /^[eb]\d+$/u.test(said) || !plain.includes(plainText(said)) ? null : said;
    };

    const people: Named[] = view.entries().flatMap((entry) => {
        const read = entry.type === ENTRY_TYPES.person ? now(entry.id) : null;
        return read === null ? [] : [{id: entry.id, names: nameList(read)}];
    });
    /** 书里记着钱的人：一笔转账另一头记不记得上，看他在不在里面。 */
    const holders = people.filter(({id}) => openFields(view, now(id)!).some(({how, field}) => how === "number" && isMoney(field)));
    const sent = new Set(refs.sent);
    // 段号从 1 起；出现了 0 就是整份从 0 数的。
    const base = answer.beats.some((line) => list(line.from).some((value) => Number(value) === 0 && value !== "" && value !== null)) ? 0 : 1;
    const beats: SplitBeat[] = [];
    /** 第几行成了第几条；没留下的行不在里面。 */
    const nthOf = new Map<number, number>();
    const covered = new Set<number>();
    const told = new Map<string, number>();
    for (const [row, line] of answer.beats.entries()) {
        const range = spanOf(line.from, base, sent);
        if (range === null) continue;
        // 同一行回了两遍。
        const twice = `${String(range.from)}:${String(range.to)}:${plainText(words(line.text))}`;
        if (told.has(twice)) {
            nthOf.set(row, told.get(twice)!);
            continue;
        }
        told.set(twice, beats.length);
        let {to} = range;
        const {from} = range;
        while (to > from && draft.quote(from, to).length > DRAFT_QUOTE_MAX) to -= 1;
        for (let index = from; index <= to; index += 1) covered.add(index);
        const quote = truncateUtf16(draft.quote(from, to), DRAFT_QUOTE_MAX);
        const saying: Saying = {text: input.text, start: draft.clauses[from]!.start, end: draft.clauses[to]!.end};

        const cast: SplitBeat["cast"] = [];
        for (const [members, role] of [[line.people, "present"], [line.mentions, "mentioned"]] as const) for (const member of list(members)) {
            const who = mentioned(member);
            if (who !== null && typeOf.get(who) === ENTRY_TYPES.person) {
                if (!cast.some((other) => other.who === who)) cast.push({who, role});
                continue;
            }
            const label = labelOf(member);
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
        const copy = draft.find(quote).findIndex((place) => place.from === from);
        nthOf.set(row, beats.length);
        beats.push({
            quote,
            ...(copy > 0 ? {copy} : {}),
            text: truncateUtf16(words(line.text), BEAT_TEXT_MAX),
            cast,
            place: placeEntry !== null ? {entry: placeEntry} : placeLabel !== null ? {label: placeLabel} : null,
            causes,
            patches: patchesOf(line, saying),
            seeds: list(line.seed).flatMap((item): SplitBeat["seeds"] => {
                const seed = record(item);
                const id = entryOf(seed?.id);
                const role = SEED_ROLES.find((known) => known === seed?.do);
                return id === null || role === undefined || typeOf.get(id) !== ENTRY_TYPES.foreshadow || !nameList(now(id)!).some((name) => seedSaid(saying, role, name, people)) ? [] : [{foreshadow: id, role}];
            }),
            same: same === null ? null : refs.beats[Number(same[1]) - 1] ?? null,
        });
    }

    /** 这一行写的设定变化。读不出现值、选项不在里面、原话没直接说的都不收；同一处写了两遍的认第一遍。 */
    function patchesOf(line: Line, saying: Saying): Patch[] {
        const patches: Patch[] = [];
        const sums = new Set<string>();
        const push = (patch: Patch): void => {
            if (!patches.some((other) => other.at.entry === patch.at.entry && other.at.path === patch.at.path)) patches.push(patch);
        };
        for (const item of list(line.change)) {
            const change = record(item);
            const who = mentioned(change?.who);
            const entry = who === null ? null : now(who);
            if (change === null || !isDone(change) || who === null || entry === null) continue;
            if (change.with !== undefined) {
                relation(change, who, entry, saying, push);
                continue;
            }
            const field = openFields(view, entry).find((one) => one.path === words(change.field));
            if (field === undefined) continue;
            const at = {entry: who, path: field.path};
            if (field.how === "number" && isMoney(field.field)) sums.add(settingKey({op: "add", at, value: null}));
            if (field.how === "note") {
                const note = words(change.note ?? change.to);
                if (note.length <= NOTE_MAX && noteSaid(saying, note, who, people)) push({op: "note", at, value: note});
            } else if (field.how === "option") {
                const to = words(change.to);
                if (field.options.includes(to) && optionSaid(saying, to, who, people)) push({op: "set", at, value: to});
            } else if (typeof change.add === "number") {
                if (change.add !== 0 && numberSaid(saying, field.field, who, {add: change.add}, people)) push({op: "add", at, value: change.add});
            } else if (typeof change.to === "number" && numberSaid(saying, field.field, who, {to: change.to}, people)) push({op: "set", at, value: change.to});
        }
        for (const item of list(line.learn)) {
            const learn = record(item);
            const who = mentioned(learn?.who);
            const point = entryOf(learn?.what);
            const degree = LEARNED.find((known) => known === learn?.degree);
            const entry = who === null ? null : now(who);
            if (learn === null || !isDone(learn) || who === null || entry === null || point === null || degree === undefined || typeOf.get(point) !== ENTRY_TYPES.point || entry.namespaces["know"] === undefined) continue;
            if (!nameList(now(point)!).some((name) => learnSaid(saying, degree, name, who, people))) continue;
            push({op: "set", at: {entry: who, path: `know.知情[${point}].程度`}, value: degree});
            const belief = degree === "misbelieves" ? words(learn.belief).slice(0, NOTE_MAX) : "";
            if (belief !== "") push({op: "set", at: {entry: who, path: `know.知情[${point}].他以为的`}, value: belief});
        }
        return wholeSums(saying, patches, (patch) => sums.has(settingKey(patch)), holders);
    }

    function relation(change: Line, who: string, entry: EntryView, saying: Saying, push: (patch: Patch) => void): void {
        const other = mentioned(change.with);
        if (other === null || other === who || entry.namespaces["rel"] === undefined) return;
        const [kind, attitude] = [words(change.relation), words(change.attitude)];
        if (kind.length <= NAME_MAX && relationSaid(saying, kind, who, other, [...people, ...named(other)])) push({op: "set", at: {entry: who, path: `rel.关系[${other}].关系`}, value: kind});
        if (attitude.length <= NOTE_MAX && noteSaid(saying, attitude, who, people) && isNamed(saying, other, [...people, ...named(other)])) push({op: "note", at: {entry: who, path: `rel.关系[${other}].态度`}, value: attitude});
    }
    /** 对方可以是一个组织：它的名字不在人名里。 */
    function named(id: string): Named[] {
        return people.some((person) => person.id === id) ? [] : [{id, names: nameList(now(id)!)}];
    }

    /** 这次写到的、这一章拆出来的几条已经写着的列表行，在这一章开头有没有。 */
    const rows = [...new Set(rowsIn([...beats.flatMap((beat) => beat.patches), ...draftBeats(view, chapter).flatMap((beat) => (beat.state === "dropped" ? [] : beat.change.patches as readonly Patch[]))]))].map((row) => {
        const {entry, namespace, field, id} = rowAddress(row);
        const start = chapterStart(view, chapter, entry);
        return {row, there: start !== null && rowOf(start, namespace, field, id) !== null};
    });

    return {readable: beats.length > 0 || answer.done, half: half && beats.length > 0, beats, passed: half ? [] : refs.sent.filter((index) => !covered.has(index)).map((index) => draft.plain(index)), seen, rows};
}

const SEED_ROLES = ["plant", "echo", "mislead", "partial", "payoff"] as const;
const LEARNED = ["knows", "suspects", "misbelieves"] as const;
/** 模型标明这处变化在粗纲里已经发生了。打算、听说、假设、别的，和没标的都不收；标了的还要过 `grounds.ts` 的字眼核对。 */
const isDone = (item: Line): boolean => item.state === "done";

/** 模型写的段号（从 `base` 起）换成交去拆的那几段里挨着的一截；一段都不在里面时为 null。 */
function spanOf(value: unknown, base: number, sent: ReadonlySet<number>): {readonly from: number; readonly to: number} | null {
    const numbers = list(value).map(Number).filter(Number.isInteger);
    if (numbers.length === 0) return null;
    let [from, to] = [Math.min(...numbers) - base, Math.max(...numbers) - base];
    while (from <= to && !sent.has(from)) from += 1;
    if (from > to) return null;
    let end = from;
    while (end < to && sent.has(end + 1)) end += 1;
    return {from, to: end};
}
