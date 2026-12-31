/**
 * 拆粗纲时给模型看的材料（docs/specs/plot/split.md 输出 3）：书里已有的条目与此刻能改的设定、这一章与前一章的节拍、编了号的粗纲。
 * 给什么由程序定，不让作者勾选。
 *
 * 条目与节拍都用短代号，代号各指谁随提示词一起交回（`refs`）：模型想不全世界里的长编号，抄错一位就对不上了。
 */

import type {CanonReadView, Entry, EntryView, FieldDeclaration, StoryChange} from "@notnotype/nb-canon/schema";

import {ENTRY_TYPES} from "../../shared/declarations";
import type {SplitInput, SplitPrompt} from "../../shared/split";
import {chapterTellingsView, explicitBeatPlaceOf} from "../beats/read";
import {isPositionFailure} from "../change-index";
import {alignDraft, draftBeats} from "./align";
import {plainText, readDraft} from "./clauses";
import {SPLIT_SYSTEM} from "./prompt";

/** 条目与前文太多时先舍远的：点到名字的、这两章出现过的总在。 */
const ENTRIES_MAX = 160;
const SUMMARY_MAX = 60;
const BEATS_BEFORE_MAX = 24;
/** 至少给这么多输出；粗纲长时按字数加。会先想一遍的模型，想的那部分也算在里面，给少了一条都写不出来。 */
const OUTPUT_MIN = 12_000;
const OUTPUT_PER_CHAR = 4;
const OUTPUT_MAX = 32_000;

const PLACE = "地点";

export const nameList = (view: Pick<EntryView, "name" | "aliases">): string[] => [view.name, ...view.aliases].filter((name) => plainText(name) !== "");

/** 这一章此刻的条目：先按章末读，这一章还没有先后时退回章首。读不出来为 null。 */
export function entryNow(view: CanonReadView, chapter: string, id: string): EntryView | null {
    for (const edge of ["end", "start"] as const) {
        const read = view.entry(id, {kind: "chapter", chapter, edge}, "planned");
        if (read !== null && !isPositionFailure(read)) return read.deleted ? null : read;
    }
    return null;
}

/** 这一章开头的条目；读不出来为 null。 */
export function chapterStart(view: CanonReadView, chapter: string, id: string): EntryView | null {
    const read = view.entry(id, {kind: "chapter", chapter, edge: "start"}, "planned");
    return read === null || isPositionFailure(read) || read.deleted ? null : read;
}

/** 一处能改的设定：数、几选一的，与“现在的状态”这类一笔一笔往下记的。别的文字改写成什么没有准数，留给维护设定的 Agent。 */
export interface OpenField {
    readonly path: string;
    readonly field: FieldDeclaration;
    readonly how: "number" | "option" | "note";
    readonly options: readonly string[];
    readonly value: unknown;
}

/** 剧情自己另有写法的几个命名空间。 */
const OWN = new Set(["know", "rel", "point", "fs", "goal"]);

export function openFields(view: CanonReadView, entry: EntryView): OpenField[] {
    return Object.entries(entry.namespaces).flatMap(([namespace, state]) => {
        if (OWN.has(namespace) || state.readOnly !== undefined) return [];
        return (view.fields(entry.id, namespace) ?? []).flatMap((field): OpenField[] => {
            const now = state.fields[field.id];
            const base = {path: `${namespace}.${field.id}`, field, value: now?.value ?? null};
            if (field.kind === "number") return typeof now?.value === "number" && now.incomplete === undefined ? [{...base, how: "number", options: []}] : [];
            if (field.kind === "enum") return [{...base, how: "option", options: field.options ?? []}];
            if (field.kind !== "text") return [];
            if (field.precision === "semantic") return [{...base, how: "note", options: []}];
            const suggestions = (field as {readonly suggestions?: readonly string[]}).suggestions;
            return suggestions === undefined ? [] : [{...base, how: "option", options: suggestions}];
        });
    });
}

/** 列表字段里以条目为键的那一行；没有为 null。 */
export function rowOf(entry: EntryView, namespace: string, field: string, id: string): Readonly<Record<string, unknown>> | null {
    const rows = entry.namespaces[namespace]?.fields[field]?.value;
    return Array.isArray(rows) ? (rows as readonly Readonly<Record<string, unknown>>[]).find((row) => row.id === id) ?? null : null;
}

/** 说得上“原文提到了”的条目：名字或别名写在粗纲里，或是这一章、上一章的节拍里的人和地点（“他”“回到家”说的多半是他们）。 */
export function groundedEntries(view: CanonReadView, chapter: string, text: string, names: (id: string) => readonly string[]): Set<string> {
    const plain = plainText(text);
    const grounded = new Set<string>();
    for (const entry of view.entries()) if (names(entry.id).some((name) => plain.includes(plainText(name)))) grounded.add(entry.id);
    for (const change of nearBeats(view, chapter)) {
        for (const person of change.cast ?? []) if (person.who !== undefined) grounded.add(person.who);
        const place = explicitBeatPlaceOf(change);
        if (place !== null && "entry" in place) grounded.add(place.entry);
    }
    return grounded;
}

const beatsIn = (view: CanonReadView, chapter: string): StoryChange[] => {
    const seen = new Set<string>();
    return chapterTellingsView(view, chapter).flatMap(({changeId}) => {
        const change = view.object({kind: "change", id: changeId}) as StoryChange | undefined;
        if (change === undefined || seen.has(changeId)) return [];
        seen.add(changeId);
        return [change];
    });
};
const chapterBefore = (view: CanonReadView, chapter: string): string | null => view.chapters[view.chapters.indexOf(chapter) - 1] ?? null;
function nearBeats(view: CanonReadView, chapter: string): StoryChange[] {
    const before = chapterBefore(view, chapter);
    return [...(before === null ? [] : beatsIn(view, before)), ...beatsIn(view, chapter)];
}

/** 粗纲里写着和材料边界一样的标签时，换成全角括号，不会把后面的字读到材料外面去。 */
const inert = (text: string): string => text.replace(/<(?=\s*\/?\s*(?:draft|world|beats|reply|reading)\b)/giu, "＜");

const clip = (text: string, max: number): string => {
    const line = text.replace(/\s+/gu, " ").trim();
    return [...line].length <= max ? line : `${[...line].slice(0, max).join("")}…`;
};

/** 没有要拆的时为 null。`view` 在这一章讲的那条线上。 */
export function splitPrompt(view: CanonReadView, input: SplitInput): SplitPrompt | null {
    const draft = readDraft(input.text);
    const known = draftBeats(view, input.chapter);
    const sent = alignDraft(draft, known, input.passed, input.again).pending;
    if (sent.length === 0) return null;

    const read = new Map<string, EntryView>();
    for (const entry of view.entries()) {
        const now = entryNow(view, input.chapter, entry.id);
        if (now !== null) read.set(entry.id, now);
    }
    const grounded = groundedEntries(view, input.chapter, input.text, (id) => (read.has(id) ? nameList(read.get(id)!) : []));
    // 秘密与伏笔的名字是一句话，粗纲里不会照着写，所以都给；别的先给提到的。
    const always = (entry: Entry): boolean => grounded.has(entry.id) || entry.type === ENTRY_TYPES.point || entry.type === ENTRY_TYPES.foreshadow;
    const listed = view.entries().filter((entry) => read.has(entry.id) && entry.type !== ENTRY_TYPES.goal);
    const shown = [...listed.filter(always), ...listed.filter((entry) => !always(entry))].slice(0, ENTRIES_MAX);
    const entries = shown.map((entry) => entry.id);
    const codeOf = new Map(entries.map((id, index) => [id, `e${String(index + 1)}`] as const));

    const groups = new Map<string, string[]>();
    for (const entry of shown) {
        const now = read.get(entry.id)!;
        const [name, ...aliases] = nameList(now);
        const lines = [`${codeOf.get(entry.id)!} ${name ?? entry.id}${aliases.length === 0 ? "" : `（${aliases.join("、")}）`}${now.summary.trim() === "" || now.summary === now.name ? "" : `：${clip(now.summary, SUMMARY_MAX)}`}`];
        if (grounded.has(entry.id)) lines.push(...settingLines(view, now, codeOf));
        const group = groups.get(entry.type) ?? [];
        group.push(...lines);
        groups.set(entry.type, group);
    }
    const order = [ENTRY_TYPES.person, PLACE, ENTRY_TYPES.organization, ENTRY_TYPES.point, ENTRY_TYPES.foreshadow];
    const titles: Readonly<Record<string, string>> = {[ENTRY_TYPES.point]: "秘密（知识点）"};
    const kinds = [...order.filter((kind) => groups.has(kind)), ...[...groups.keys()].filter((kind) => !(order as string[]).includes(kind))];

    const before = chapterBefore(view, input.chapter);
    const earlier = before === null ? [] : beatsIn(view, before).slice(-BEATS_BEFORE_MAX);
    const own = beatsIn(view, input.chapter);
    const beats = [...new Set([...earlier, ...own].map((change) => change.id))];
    const beatLine = (change: StoryChange): string => `b${String(beats.indexOf(change.id) + 1)} ${clip(change.text, 200)}`;

    const user = [
        "<world>",
        ...kinds.flatMap((kind) => [`## ${titles[kind] ?? kind}`, ...groups.get(kind)!]),
        "</world>",
        "",
        "<beats>",
        "## 上一章的节拍",
        ...(earlier.length === 0 ? ["（没有）"] : earlier.map(beatLine)),
        "## 这一章已有的节拍",
        ...(own.length === 0 ? ["（没有）"] : own.map(beatLine)),
        "</beats>",
        "",
        "<draft>",
        ...draft.clauses.map((_clause, index) => `[${String(index + 1)}] ${inert(draft.quote(index, index).replace(/\s+/gu, " "))}`),
        "</draft>",
        "",
        `要拆的段：${rangesOf(sent)}${sent.length === draft.clauses.length ? "（全部）" : "。别的段已经有节拍了，只供你读懂上下文。"}`,
    ].join("\n");
    const chars = sent.reduce((sum, index) => sum + draft.quote(index, index).length, 0);
    return {system: SPLIT_SYSTEM, user, maxTokens: Math.min(OUTPUT_MAX, OUTPUT_MIN + chars * OUTPUT_PER_CHAR), refs: {entries, beats, sent: [...sent]}};
}

function settingLines(view: CanonReadView, now: EntryView, codeOf: ReadonlyMap<string, string>): string[] {
    const fields = openFields(view, now).map(({path, how, options, value, field}) =>
        how === "number" ? `${path}=${String(value)}${(field as {readonly unit?: string}).unit ?? ""}`
        : how === "option" ? `${path}=${typeof value === "string" ? value : "空"}（可选：${options.join("、")}）`
        : `${path}（记一笔）`);
    const knows = now.namespaces["know"]?.fields["知情"]?.value;
    const known = (Array.isArray(knows) ? knows as readonly {readonly id?: unknown; readonly 程度?: unknown}[] : []).flatMap((row) => (typeof row.id === "string" && codeOf.has(row.id) ? [`${codeOf.get(row.id)!}（${String(row.程度 ?? "")}）`] : []));
    const relations = now.namespaces["rel"]?.fields["关系"]?.value;
    const related = (Array.isArray(relations) ? relations as readonly {readonly id?: unknown; readonly 关系?: unknown}[] : []).flatMap((row) => (typeof row.id === "string" && codeOf.has(row.id) ? [`${codeOf.get(row.id)!}${typeof row.关系 === "string" && row.关系 !== "" ? `（${clip(row.关系, 20)}）` : ""}`] : []));
    return [
        ...(fields.length === 0 ? [] : [`  设定：${fields.join("；")}`]),
        ...(now.namespaces["rel"] === undefined ? [] : [`  关系：${related.length === 0 ? "还没有记" : related.join("、")}`]),
        ...(now.namespaces["know"] === undefined ? [] : [`  知道：${known.length === 0 ? "还没有记" : known.join("、")}`]),
    ];
}

function rangesOf(indexes: readonly number[]): string {
    const out: string[] = [];
    for (let at = 0; at < indexes.length;) {
        let end = at;
        while (indexes[end + 1] === indexes[end]! + 1) end += 1;
        out.push(end === at ? String(indexes[at]! + 1) : `${String(indexes[at]! + 1)} 到 ${String(indexes[end]! + 1)}`);
        at = end + 1;
    }
    return out.join("、");
}
