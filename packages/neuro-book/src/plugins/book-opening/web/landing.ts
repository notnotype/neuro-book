/**
 * 成书落盘（docs/specs/writing/book-opening.md 的“成书落盘”）：把草稿变成一次新建请求。世界里的条目用世界引擎认得的种类与字段：人物带“人物”
 * 模块，地点是“地点”，规矩与底稿是作者看得懂的自定种类。整份条目经 `nbook.canon.entries` 段随新建一起写，写不成整本书都不留下。
 */

import {ENTRY_KINDS, PERSON_COMPONENT} from "nbook/plugins/canon/shared/contracts";
import type {ExtraSection, OpeningCreateInput} from "nbook/plugins/projects/shared/contracts";

import {PREMISE_MAX, splitName, TITLE_MAX} from "./draft";
import type {Draft} from "./draft";

export const ENTRIES_SECTION = "nbook.canon.entries";
/** 题材底稿里占位的主角（`canon/backend/template-sections.ts`）：换成真正的主角，不让新书里有两个。 */
const PLACEHOLDER_LEAD = "主角";

/** 写进作品的词，按作者的界面语言给。 */
export interface LandingWords {
    /** 底稿条目的名字与种类。 */
    readonly notes: string;
    readonly notesKind: string;
    readonly ruleKind: string;
    readonly lead: string;
    readonly opponent: string;
    readonly rule: (index: number) => string;
    /** “代价：……”这样的一行。 */
    readonly line: (label: "tone" | "hero" | "foe" | "stakes" | "cost" | "want" | "secret", text: string) => string;
    readonly tone: string;
}

interface Entry {
    readonly name: string;
    readonly kind: string;
    readonly summary?: string;
    readonly components?: ReadonlyArray<{readonly type: string; readonly fields: Readonly<Record<string, string>>}>;
    readonly text?: readonly string[];
    readonly replaces?: string;
}

const clip = (text: string, max: number): string => [...text.trim()].slice(0, max).join("");
const filled = (text: string): boolean => text.trim() !== "";

function person(input: {readonly name: string; readonly role: string; readonly want: string; readonly secret: string}, words: LandingWords, lead: boolean): Entry {
    const fields = {
        ...(filled(input.role) ? {身份: clip(input.role, 400)} : {}),
        ...(filled(input.want) ? {性格: words.line("want", clip(input.want, 400))} : {}),
        ...(filled(input.secret) ? {背景: words.line("secret", clip(input.secret, 400))} : {}),
    };
    return {
        name: clip(input.name, 100),
        kind: ENTRY_KINDS.person,
        ...(filled(input.role) ? {summary: clip(input.role, 400)} : {}),
        components: [{type: PERSON_COMPONENT, fields}],
        ...(lead ? {replaces: PLACEHOLDER_LEAD} : {}),
    };
}

export function landingEntries(draft: Draft, words: LandingWords): {readonly entries: readonly Entry[]; readonly relations: ReadonlyArray<{readonly from: number; readonly to: number; readonly label: string}>} {
    const {fields} = draft;
    const notes = [
        ...(words.tone === "" ? [] : [words.line("tone", words.tone)]),
        ...(["hero", "foe", "stakes"] as const).filter((id) => filled(fields[id].text)).map((id) => words.line(id, clip(fields[id].text, 2000))),
    ];
    const entries: Entry[] = [];
    if (notes.length > 0 || filled(fields.premise.text)) entries.push({name: words.notes, kind: words.notesKind, summary: clip(fields.premise.text, 2000), text: notes});
    for (const [index, rule] of draft.rules.entries()) {
        if (!filled(rule.name) && !filled(rule.text)) continue;
        entries.push({
            name: clip(filled(rule.name) ? rule.name : words.rule(index + 1), 100),
            kind: words.ruleKind,
            summary: clip(rule.text, 2000),
            ...(filled(rule.cost) ? {text: [words.line("cost", clip(rule.cost, 2000))]} : {}),
        });
    }
    for (const place of draft.places) if (filled(place.name)) entries.push({name: clip(place.name, 100), kind: ENTRY_KINDS.place, summary: clip(place.text, 2000)});

    const seats = draft.people.filter((item) => filled(item.name));
    const at = new Map<string, number>();
    for (const [index, item] of seats.entries()) {
        at.set(item.id, entries.length);
        entries.push(person(item, words, index === 0));
    }
    // 只手填了四空、没到人物那一幕：主角与挡路的人从那两空里来，新书里至少站着他们。
    if (seats.length === 0) {
        for (const [id, fallback] of [["hero", words.lead], ["foe", words.opponent]] as const) {
            if (!filled(fields[id].text)) continue;
            const {name, rest} = splitName(fields[id].text);
            entries.push(person({name: name ?? fallback, role: rest, want: "", secret: ""}, words, id === "hero"));
        }
    }
    const relations = draft.bonds.flatMap((bond) => {
        const from = at.get(bond.from);
        const to = at.get(bond.to);
        return from === undefined || to === undefined || !filled(bond.label) ? [] : [{from, to, label: clip(bond.label, 100)}];
    });
    return {entries, relations};
}

/** `templates` 是当前真能用的模板 id：选定的那个停用了就不带模板建，内容照样写进去。 */
export function landing(draft: Draft, words: LandingWords, templates: ReadonlyArray<string>): OpeningCreateInput {
    const {entries, relations} = landingEntries(draft, words);
    const sections: ExtraSection[] = entries.length === 0 ? [] : [{id: ENTRIES_SECTION, options: {entries: JSON.stringify({title: words.notes, entries, relations})}}];
    return {
        title: clip(draft.fields.title.text, TITLE_MAX),
        description: clip(draft.fields.premise.text, PREMISE_MAX),
        template: draft.template !== null && templates.includes(draft.template) ? draft.template : null,
        sections,
    };
}
