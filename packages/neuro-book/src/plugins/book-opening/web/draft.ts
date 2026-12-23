/**
 * 开书的草稿（docs/specs/writing/book-opening.md 的“草稿与手定”）：四幕里作者看得见的全部内容，加上每一格是谁写的。落盘前只有这份草稿，
 * 不碰任何作品。规则只有一条要紧的：作者亲手写过的格子，建议不会盖掉它，只会作为待选放在旁边，由作者采用或划掉。
 *
 * 函数直接改传进来的草稿对象（模型把它做成响应式的），不碰 DOM、远程与时钟，所以都能单独测。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import type {BookDigest, ComposeReply, InspiredStar, PactSuggestion} from "../shared/contracts";
import type {WorldKit} from "./seeds/content";
import {biomeOf, genreOf} from "./seeds/genres";

const By = Type.Union([Type.Literal("ai"), Type.Literal("human")]);
const FieldSchema = Type.Object({text: Type.String(), by: By, offer: Type.Union([Type.String(), Type.Null()])}, {additionalProperties: false});
const RuleText = {name: Type.String(), text: Type.String(), cost: Type.String()};
const PersonText = {name: Type.String(), role: Type.String(), want: Type.String(), secret: Type.String()};

export const DraftSchema = Type.Object({
    act: Type.Integer({minimum: 0, maximum: 3}),
    mode: Type.Union([Type.Literal("cocreate"), Type.Literal("manual")]),
    /** 选中的星；自己开口说了一句时没有星。 */
    star: Type.Union([Type.String(), Type.Null()]),
    genre: Type.Union([Type.String(), Type.Null()]),
    /** 落盘用的模板 id；作者可以在题名那一幕改。 */
    template: Type.Union([Type.String(), Type.Null()]),
    biome: Type.Union([Type.Literal("cloud-isles"), Type.Literal("tidal-mist"), Type.Literal("night-spire"), Type.Literal("amber-desert"), Type.Literal("frost-jade")]),
    relation: Type.Union([Type.Literal("none"), Type.Literal("pair"), Type.Literal("two-heroines"), Type.Literal("two-heroes"), Type.Literal("ensemble"), Type.Null()]),
    devices: Type.Array(Type.Union([Type.Literal("rebirth"), Type.Literal("crossing"), Type.Literal("system"), Type.Literal("infinite")])),
    tone: Type.Union([Type.Literal("restrained"), Type.Literal("brisk"), Type.Literal("dark"), Type.Literal("healing"), Type.Literal("suspense"), Type.Null()]),
    fields: Type.Object({title: FieldSchema, premise: FieldSchema, hero: FieldSchema, foe: FieldSchema, stakes: FieldSchema}, {additionalProperties: false}),
    rules: Type.Array(Type.Object({id: Type.String(), ...RuleText, by: By, offer: Type.Union([Type.Object(RuleText, {additionalProperties: false}), Type.Null()])}, {additionalProperties: false})),
    places: Type.Array(Type.Object({id: Type.String(), name: Type.String(), text: Type.String(), by: By}, {additionalProperties: false})),
    people: Type.Array(Type.Object({id: Type.String(), ...PersonText, by: By, offer: Type.Union([Type.Object(PersonText, {additionalProperties: false}), Type.Null()])}, {additionalProperties: false})),
    bonds: Type.Array(Type.Object({from: Type.String(), to: Type.String(), label: Type.String()}, {additionalProperties: false})),
    /** 作者在未知星域里找到的星；内置题材的星不存。 */
    found: Type.Array(Type.Object({id: Type.String(), title: Type.String(), seed: Type.String(), genre: Type.String(), x: Type.Number(), y: Type.Number(), size: Type.Number()}, {additionalProperties: false})),
    /** 去过的星域，格子坐标 `x,y`；去过的不再凝星。 */
    visited: Type.Array(Type.String()),
    talk: Type.Array(Type.Object({who: Type.Union([Type.Literal("lyra"), Type.Literal("author")]), text: Type.String()}, {additionalProperties: false})),
    /** 星璃问过几个问题：至多三个。 */
    asked: Type.Integer({minimum: 0}),
    /** 已经起草过的幕：再进来不重写。 */
    drafted: Type.Array(Type.Integer()),
    serial: Type.Integer({minimum: 0}),
}, {additionalProperties: false});

export type Draft = Static<typeof DraftSchema>;
export type DraftField = Draft["fields"]["title"];
export type FieldId = keyof Draft["fields"];
export type RuleItem = Draft["rules"][number];
export type PlaceItem = Draft["places"][number];
export type PersonItem = Draft["people"][number];
export type FoundStar = Draft["found"][number];

export const FIELD_IDS: readonly FieldId[] = ["title", "premise", "hero", "foe", "stakes"];
/** 与书架的上限一致（docs/specs/runtime/projects.md 输出 13）。 */
export const TITLE_MAX = 80;
export const PREMISE_MAX = 500;
export const MAX_RULES = 8;
export const MAX_PLACES = 6;
export const MAX_PEOPLE = 6;
/** 对话只留最近的，草稿记录不会越存越大。 */
const TALK_KEPT = 24;

const blank = (): DraftField => ({text: "", by: "ai", offer: null});

export function emptyDraft(): Draft {
    return {
        act: 0, mode: "cocreate", star: null, genre: null, template: null, biome: "cloud-isles",
        relation: null, devices: [], tone: null,
        fields: {title: blank(), premise: blank(), hero: blank(), foe: blank(), stakes: blank()},
        rules: [], places: [], people: [], bonds: [], found: [], visited: ["0,0"], talk: [], asked: 0, drafted: [], serial: 0,
    };
}

/** 值不值得留到下次：作者选过、说过或写过什么。只在星海里转了转的不算。 */
export const isStarted = (draft: Draft): boolean => draft.act > 0 || draft.star !== null
    || FIELD_IDS.some((id) => draft.fields[id].text.trim() !== "") || draft.rules.length + draft.places.length + draft.people.length > 0;

const nextId = (draft: Draft, prefix: string): string => `${prefix}${String(draft.serial += 1)}`;

/** 作者改了一格：从此是作者的。清空等于交还，之后的建议可以再填进来。 */
export function writeField(draft: Draft, id: FieldId, text: string): void {
    draft.fields[id] = {text, by: text.trim() === "" ? "ai" : "human", offer: null};
}

/** 把手写的一格交还：字留着，但之后的建议可以改它。 */
export function releaseField(draft: Draft, id: FieldId): void {
    draft.fields[id].by = "ai";
}

function suggestField(draft: Draft, id: FieldId, text: string | undefined): void {
    if (text === undefined || text === "") return;
    const field = draft.fields[id];
    if (field.by === "human") field.offer = text === field.text ? null : text;
    else draft.fields[id] = {text, by: "ai", offer: null};
}

/** 采用待选的写法：字是建议的，但这一下是作者拿的主意，所以仍算作者的。 */
export function takeOffer(draft: Draft, id: FieldId): void {
    const {offer} = draft.fields[id];
    if (offer !== null) draft.fields[id] = {text: offer, by: "human", offer: null};
}

export function dropOffer(draft: Draft, id: FieldId): void {
    draft.fields[id].offer = null;
}

export function suggestPact(draft: Draft, pact: PactSuggestion): void {
    for (const id of FIELD_IDS) suggestField(draft, id, pact[id]);
}

/**
 * 选了一颗星：题材、地貌与模板跟着它，书名与一句话换成它的；作者写过的格子不动。星给的旧草稿（还没人改过的规矩、地点、人物）
 * 属于上一颗星，去掉，进到那一幕时按新的题材再起草。
 */
export function chooseStar(draft: Draft, star: {readonly id: string; readonly title: string; readonly seed: string; readonly genre: string}): void {
    draft.star = star.id;
    draft.genre = star.genre;
    draft.template = genreOf(star.genre)?.template ?? null;
    draft.biome = biomeOf(star.genre);
    for (const id of FIELD_IDS) if (draft.fields[id].by === "ai") draft.fields[id] = blank();
    suggestField(draft, "title", star.title);
    suggestField(draft, "premise", star.seed);
    draft.rules = draft.rules.filter((rule) => rule.by === "human");
    draft.places = draft.places.filter((place) => place.by === "human");
    draft.people = draft.people.filter((person) => person.by === "human");
    keepBonds(draft);
    draft.drafted = [];
}

function keepBonds(draft: Draft): void {
    const ids = new Set(draft.people.map((person) => person.id));
    draft.bonds = draft.bonds.filter((bond) => ids.has(bond.from) && ids.has(bond.to));
}

/** 从“名字 · 他是谁”这样的一句里取出名字；看不出名字时为 null。 */
export function splitName(text: string): {readonly name: string | null; readonly rest: string} {
    const trimmed = text.trim();
    const match = /^(.{1,24}?)\s*(?:·|—|–|:|：|，|,|\s-\s)\s*(.+)$/su.exec(trimmed);
    // 逗号前一长串多半是句子，不是名字；中文名字很少超过六个字，外文名按词数看。
    if (match === null || (/[㐀-鿿]/u.test(match[1]!) ? [...match[1]!].length > 6 : match[1]!.split(/\s+/u).length > 3)) return {name: null, rest: trimmed};
    return {name: match[1]!.trim(), rest: match[2]!.trim()};
}

// 规矩、地点与人物

export function addRule(draft: Draft, rule: {readonly name: string; readonly text: string; readonly cost: string}, by: "ai" | "human"): RuleItem | null {
    if (draft.rules.length >= MAX_RULES) return null;
    draft.rules.push({id: nextId(draft, "r"), ...rule, by, offer: null});
    return draft.rules.at(-1)!;
}

export function editRule(draft: Draft, id: string, patch: Partial<Pick<RuleItem, "name" | "text" | "cost">>): void {
    const rule = draft.rules.find((item) => item.id === id);
    if (rule !== undefined) Object.assign(rule, patch, {by: "human", offer: null});
}

export function addPlace(draft: Draft, place: {readonly name: string; readonly text: string}, by: "ai" | "human"): PlaceItem | null {
    if (draft.places.length >= MAX_PLACES) return null;
    draft.places.push({id: nextId(draft, "p"), ...place, by});
    return draft.places.at(-1)!;
}

export function editPlace(draft: Draft, id: string, patch: Partial<Pick<PlaceItem, "name" | "text">>): void {
    const place = draft.places.find((item) => item.id === id);
    if (place !== undefined) Object.assign(place, patch, {by: "human"});
}

export function addPerson(draft: Draft, person: {readonly name: string; readonly role: string; readonly want: string; readonly secret: string}, by: "ai" | "human"): PersonItem | null {
    if (draft.people.length >= MAX_PEOPLE) return null;
    draft.people.push({id: nextId(draft, "c"), ...person, by, offer: null});
    return draft.people.at(-1)!;
}

export function editPerson(draft: Draft, id: string, patch: Partial<Pick<PersonItem, "name" | "role" | "want" | "secret">>): void {
    const person = draft.people.find((item) => item.id === id);
    if (person !== undefined) Object.assign(person, patch, {by: "human", offer: null});
}

/** 交还一条手写的：字留着，之后的建议可以改它。 */
export function releaseItem(draft: Draft, list: "rules" | "people", id: string): void {
    const item = draft[list].find((entry) => entry.id === id);
    if (item !== undefined) Object.assign(item, {by: "ai", offer: null});
}

export function settleItemOffer(draft: Draft, list: "rules" | "people", id: string, take: boolean): void {
    const item = draft[list].find((entry) => entry.id === id);
    if (item === undefined || item.offer === null) return;
    Object.assign(item, take ? item.offer : {}, {offer: null});
}

export function removeItem(draft: Draft, list: "rules" | "places" | "people", id: string): void {
    if (list === "rules") draft.rules = draft.rules.filter((item) => item.id !== id);
    else if (list === "places") draft.places = draft.places.filter((item) => item.id !== id);
    else {
        draft.people = draft.people.filter((item) => item.id !== id);
        keepBonds(draft);
    }
}

export function setBond(draft: Draft, from: string, to: string, label: string): void {
    const existing = draft.bonds.find((bond) => (bond.from === from && bond.to === to) || (bond.from === to && bond.to === from));
    if (existing !== undefined) existing.label = label;
    else draft.bonds.push({from, to, label});
}

/** 手填的“规矩与代价”就是第一条规矩：手填台与世界那一幕改的是同一处。 */
export function writeFirstRule(draft: Draft, text: string): void {
    const first = draft.rules[0];
    if (first === undefined) {
        if (text.trim() !== "") addRule(draft, {name: "", text, cost: ""}, "human");
    } else if (text.trim() === "" && first.name === "" && first.cost === "") removeItem(draft, "rules", first.id);
    else editRule(draft, first.id, {text});
}

const same = (a: string, b: string): boolean => a.trim().toLowerCase() === b.trim().toLowerCase();

/** 作者没点名时（`fresh`）是整幕重新起草：没人改过的旧稿让位给新的；点名时只改对得上的、补上没有的。 */
export function suggestWorld(draft: Draft, reply: Pick<ComposeReply, "rules" | "places">, fresh: boolean): void {
    if (fresh && (reply.rules?.length ?? 0) > 0) draft.rules = draft.rules.filter((rule) => rule.by === "human");
    if (fresh && (reply.places?.length ?? 0) > 0) draft.places = draft.places.filter((place) => place.by === "human");
    for (const rule of reply.rules ?? []) {
        const existing = draft.rules.find((item) => same(item.name, rule.name));
        if (existing === undefined) addRule(draft, rule, "ai");
        else if (existing.by === "human") existing.offer = {...rule};
        else Object.assign(existing, rule);
    }
    for (const place of reply.places ?? []) {
        const existing = draft.places.find((item) => same(item.name, place.name));
        if (existing === undefined) addPlace(draft, place, "ai");
        else if (existing.by === "ai") Object.assign(existing, place);
    }
}

export function suggestCast(draft: Draft, reply: Pick<ComposeReply, "people" | "bonds">, fresh: boolean): void {
    if (fresh && (reply.people?.length ?? 0) > 0) {
        draft.people = draft.people.filter((person) => person.by === "human");
        keepBonds(draft);
    }
    for (const person of reply.people ?? []) {
        const existing = draft.people.find((item) => same(item.name, person.name));
        if (existing === undefined) addPerson(draft, person, "ai");
        else if (existing.by === "human") existing.offer = {...person};
        else Object.assign(existing, person);
    }
    for (const bond of reply.bonds ?? []) {
        const from = draft.people.find((item) => same(item.name, bond.from));
        const to = draft.people.find((item) => same(item.name, bond.to));
        // 作者改过的关系也不盖：已有标签的那一对保留原样。
        if (from === undefined || to === undefined || from.id === to.id) continue;
        if (!draft.bonds.some((item) => (item.from === from.id && item.to === to.id) || (item.from === to.id && item.to === from.id))) setBond(draft, from.id, to.id, bond.label);
    }
}

// 内置种子：没有模型、或模型没答成时用

export function seedPact(draft: Draft, kit: WorldKit): void {
    const lead = kit.people[0]!;
    for (const [id, text] of [["hero", `${lead.name} · ${lead.role}`], ["foe", kit.foe], ["stakes", kit.stakes]] as const) {
        if (draft.fields[id].text === "") suggestField(draft, id, text);
    }
}

export function seedWorld(draft: Draft, kit: WorldKit): void {
    suggestWorld(draft, {rules: kit.rules.map((rule) => ({...rule})), places: kit.places.map((place) => ({...place}))}, true);
}

/** 主角先认作者在前面写下的那位，别的席位用种子；作者已经自己添过人时不再塞人进来。 */
export function seedCast(draft: Draft, kit: WorldKit): void {
    if (draft.people.length > 0) return;
    const written = splitName(draft.fields.hero.text);
    const lead = kit.people[0]!;
    const own = written.name !== null && !same(written.name, lead.name);
    const people = kit.people.map((person, index) => (index === 0 && own ? {name: written.name!, role: written.rest, want: "", secret: ""} : {...person}));
    const seats = people.map((person, index) => addPerson(draft, person, index === 0 && own && draft.fields.hero.by === "human" ? "human" : "ai")!);
    for (const [index, [from, to]] of ([[0, 1], [0, 2], [1, 2]] as const).entries()) setBond(draft, seats[from]!.id, seats[to]!.id, kit.bonds[index]!);
}

// 对话与星

export function speak(draft: Draft, who: "lyra" | "author", text: string): void {
    draft.talk = [...draft.talk, {who, text}].slice(-TALK_KEPT);
}

export function addFoundStars(draft: Draft, stars: ReadonlyArray<InspiredStar>, center: {readonly x: number; readonly y: number}): FoundStar[] {
    return stars.map((star, index) => {
        // 按黄金角散开：几颗不会叠在一起，也不会排成一条线。
        const angle = (draft.found.length + 1) * 2.399 + index * 0.4;
        const distance = 78 + index * 74;
        draft.found.push({id: nextId(draft, "f"), ...star, x: center.x + Math.cos(angle) * distance, y: center.y + Math.sin(angle) * distance * 0.72, size: index === 0 ? 1.08 : 0.9});
        return draft.found.at(-1)!;
    });
}

// 交给模型看的草稿

export function digest(draft: Draft, names: {readonly genre: string; readonly genes: readonly string[]}): BookDigest {
    const cut = (text: string, max: number): string => text.slice(0, max);
    const locked = [
        ...FIELD_IDS.filter((id) => draft.fields[id].by === "human"),
        ...draft.rules.filter((rule) => rule.by === "human").map((rule) => cut(rule.name === "" ? rule.text : rule.name, 200)),
        ...draft.places.filter((place) => place.by === "human").map((place) => cut(place.name, 200)),
        ...draft.people.filter((person) => person.by === "human").map((person) => cut(person.name, 200)),
    ];
    return {
        genre: cut(names.genre, 200),
        genes: [...names.genes],
        title: cut(draft.fields.title.text, 200),
        premise: cut(draft.fields.premise.text, 2000),
        hero: cut(draft.fields.hero.text, 2000),
        foe: cut(draft.fields.foe.text, 2000),
        stakes: cut(draft.fields.stakes.text, 2000),
        rules: draft.rules.map(({name, text, cost}) => ({name: cut(name, 200), text: cut(text, 2000), cost: cut(cost, 2000)})),
        places: draft.places.map(({name, text}) => ({name: cut(name, 200), text: cut(text, 2000)})),
        people: draft.people.map(({name, role, want, secret}) => ({name: cut(name, 200), role: cut(role, 200), want: cut(want, 2000), secret: cut(secret, 2000)})),
        locked: locked.filter((name) => name !== "").slice(0, 40),
    };
}
