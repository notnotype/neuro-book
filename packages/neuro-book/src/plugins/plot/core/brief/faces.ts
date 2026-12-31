/**
 * 一个人在写手眼前只准用一边的名字（docs/specs/plot/outline.md 输出 13）。
 *
 * 有的马甲不能让写手知道是谁戴的。只看单处文字守不住：本名写在一处、马甲名写在另一处，放在一起就对上了。所以先看过全部文字，给每
 * 个这样的人定下只准用的那一边，再让每段文字来问。写手看得到、这里又改不了的先占：原样给的文字，和简报别的段对他的写法。它们自己就用了
 * 两边时，别的文字一边都不准再写。
 */

import type {CanonReadView, Entry} from "@notnotype/nb-canon/schema";

import {bodyOf} from "../knowledge";
import {perViewCache} from "../view-cache";

/** 以名字出现的一个人：写出来的是 `entry` 的名字，它是 `body` 本人或他的一个马甲。 */
export interface Appearance {
    readonly body: string;
    readonly entry: string;
}

export interface Words {
    readonly text: string;
    /** 程序写的一个人名；单看文字可能认不出（只有一个字），所以把是谁一起给。 */
    readonly who?: Appearance;
}

export interface Faces {
    /** 这段文字写了哪些不准写的那一边的名字，给出名字所属的条目；空的就是能写。 */
    blockersOf(words: Words): readonly string[];
}

/** 名字按出现过的全部收：上一章用的可能是后来改掉的名字。 */
const everNamed = perViewCache<ReadonlyMap<string, {readonly names: readonly string[]; readonly aliases: readonly string[]}>>();
function namesByEntry(view: CanonReadView): ReadonlyMap<string, {readonly names: readonly string[]; readonly aliases: readonly string[]}> {
    return everNamed(view, "", () => {
        const found = new Map(view.entries().map((entry) => {
            const {init} = view.object({kind: "entry", id: entry.id}) as Entry;
            return [entry.id, {names: [init.name], aliases: [...init.aliases]}] satisfies [string, {names: string[]; aliases: string[]}];
        }));
        for (const change of view.allChanges()) {
            for (const {at, value} of change.patches) {
                const list = at.path === "entry.name" ? found.get(at.entry)?.names : at.path === "entry.aliases" ? found.get(at.entry)?.aliases : undefined;
                list?.push(...[value].flat().filter((item): item is string => typeof item === "string"));
            }
        }
        return found;
    });
}

/** 本名、别名与公开马甲是同一边，写作本体的 id；每个不能说的马甲自成一边，写作马甲的 id。 */
type Face = string;

interface Person {
    readonly body: string;
    readonly faceOf: (entry: string) => Face;
    /** 他的全部名字，长的在前；同一个名字只归一边。 */
    readonly names: readonly {readonly text: string; readonly entry: string}[];
}

function personOf(view: CanonReadView, body: string, hidden: ReadonlySet<string>): Person {
    const entries = view.entries().map((entry) => entry.id).filter((id) => bodyOf(view, id) === body);
    const [own, masks] = [entries.filter((id) => !hidden.has(id)), entries.filter((id) => hidden.has(id))];
    const all = namesByEntry(view);
    // 马甲名常常也写成本体的别名，那几个字仍算马甲的；所以先收正式的名字，再收别名，别名里马甲的在前。
    const listed = [
        ...own.map((entry) => ({entry, texts: all.get(entry)?.names ?? []})), ...masks.map((entry) => ({entry, texts: all.get(entry)?.names ?? []})),
        ...masks.map((entry) => ({entry, texts: all.get(entry)?.aliases ?? []})), ...own.map((entry) => ({entry, texts: all.get(entry)?.aliases ?? []})),
    ];
    const names = new Map<string, string>();
    for (const {entry, texts} of listed) {
        // 一个字的名字按文字认会到处误中。
        for (const text of texts.map((item) => item.trim())) if ([...text].length >= 2 && !names.has(text)) names.set(text, entry);
    }
    return {body, faceOf: (entry) => (hidden.has(entry) ? entry : body), names: [...names].map(([text, entry]) => ({text, entry})).sort((a, b) => b.text.length - a.text.length)};
}

/** 文字里写到了他的哪几个名字。一个名字整个落在更长的名字里时不算（“假星瑕”里的“星瑕”）。 */
function namedIn(person: Person, text: string): readonly string[] {
    const taken: (readonly [number, number])[] = [];
    const found = new Set<string>();
    for (const name of person.names) {
        for (let at = text.indexOf(name.text); at !== -1; at = text.indexOf(name.text, at + 1)) {
            const end = at + name.text.length;
            if (taken.some(([from, to]) => from <= at && end <= to)) continue;
            taken.push([at, end]);
            found.add(name.entry);
        }
    }
    return [...found];
}

const entriesOf = (person: Person, {text, who}: Words): readonly string[] => [...new Set([...namedIn(person, text), ...(who?.body === person.body ? [who.entry] : [])])];

/**
 * `hidden` 是不能说的马甲；`elsewhere` 是简报别的段写他用的哪个条目的名字（本体 → 条目），这一章跟他无关时没有；`fixed` 是原样给
 * 写手的文字；`asked` 是别的、要来问的全部文字。
 */
export function settleFaces(view: CanonReadView, input: {readonly hidden: ReadonlySet<string>; readonly elsewhere: ReadonlyMap<string, string>; readonly fixed: readonly string[]; readonly asked: readonly Words[]}): Faces {
    const people = [...new Set([...input.hidden].map((mask) => bodyOf(view, mask)))].map((body) => {
        const person = personOf(view, body, input.hidden);
        const facesIn = (all: readonly Words[]): readonly Face[] => [...new Set(all.flatMap((words) => entriesOf(person, words)).map(person.faceOf))];
        const elsewhere = input.elsewhere.get(body);
        const taken = new Set([...facesIn(input.fixed.map((text) => ({text}))), ...(elsewhere === undefined ? [] : [person.faceOf(elsewhere)])]);
        const asked = facesIn(input.asked);
        // 没有谁先占时，作者写了哪一边就用哪一边；两边都写了用本名。
        const allowed = taken.size > 1 ? null : ([...taken][0] ?? (asked.length === 1 ? asked[0]! : body));
        return {person, allowed};
    });
    return {blockersOf: (words) => people.flatMap(({person, allowed}) => entriesOf(person, words).filter((entry) => person.faceOf(entry) !== allowed))};
}
