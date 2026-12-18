/**
 * 测试用的小世界：按 Spec 场景里的星瑕一家拼出条目、剧情变更与核对点。每个对象按加进来的先后得到一个
 * “新建它的版本”，排序键相同时按它排（canon.model 输出 2）。不含断言。
 */

import {buildRegistry, ChapterOrder, type Check, type ComponentDeclaration, type Entry, type Patch, type Point, type StoryChange, type StoryChangeDraft} from "../../src/index";
import type {EngineInputs, ReductionLookup, WorldData} from "../../src/engine/types";

export const PANEL: ComponentDeclaration = {
    id: "canon.panel",
    label: "面板",
    namespace: "panel",
    version: 1,
    instanceFields: true,
    fields: [
        {id: "存款", label: "存款", kind: "number", min: 0},
        {id: "魔力上限", label: "魔力上限", kind: "number"},
        {id: "魔力", label: "魔力", kind: "number", min: 0, max: "魔力上限"},
        {id: "物品", label: "物品", kind: "list", item: [{id: "数量", label: "数量", kind: "number"}]},
    ],
};

export const PERSON: ComponentDeclaration = {
    id: "canon.person",
    label: "人物",
    namespace: "character",
    version: 1,
    fields: [
        {id: "外观", label: "外观", kind: "text", retold: true},
        {id: "状态", label: "状态", kind: "text"},
        {id: "态度", label: "现在的态度", kind: "text", precision: "semantic"},
    ],
};

/**
 * 测试里用“第几章、章内序号”写变更的位置（第二版的变更存全书的先后键，`placementKey` 把这个写法换成键）：前史在所有章之前，
 * 章按章号，章内按序号；没有位置的（`unscheduled`）没有先后键。键由 `keyAt` 按位置直接算出，不依赖别的变更，
 * 所以同一个位置在任何世界里是同一个键。
 */
export type Placed = {kind: "chapter"; chapter: string; key: number; line?: string} | {kind: "prehistory"; order: number; line?: string} | {kind: "unscheduled"};

export const chapter = (id: string, key = 50): Placed => ({kind: "chapter", chapter: id, key});

const DIGITS = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz";

/** 章 id 末尾的数字是章号（`ch3` 为 3）；没有数字的按字符码，只求稳定。 */
function chapterNumber(id: string): number {
    const found = /(\d+)$/u.exec(id);
    return found === null ? (id.codePointAt(0) ?? 0) % 50 + 1 : Number(found[1]);
}

/** 整数部分头一个字符是 `a`（长度 2），其后是章号；章内序号补成三位 62 进制作小数部分、去掉末尾的 0（键的合法写法）。 */
export function keyAt(head: number, order: number): string {
    let rest = order;
    let fraction = "";
    for (let width = 0; width < 3; width += 1) {
        fraction = DIGITS[rest % 62]! + fraction;
        rest = Math.floor(rest / 62);
    }
    return `a${DIGITS[head]!}${fraction.replace(/0+$/u, "")}`;
}

export function placementKey(placed: Placed): string | undefined {
    if (placed.kind === "unscheduled") return undefined;
    return placed.kind === "prehistory" ? keyAt(0, placed.order) : keyAt(chapterNumber(placed.chapter), placed.key);
}

/** 位置在章里的变更要有一条这一章的细纲讲述，读取位置“这一章开头、末尾”才换得出来。 */
export function placementTold(id: string, placed: Placed): StoryChange["told"] {
    return placed.kind === "chapter" ? [{id: `t-${id}`, source: "outline", chapter: placed.chapter, anchor: "测试"}] : [];
}

/** 一条变更里由位置决定的字段：先后键、讲述、所在的线。 */
export function placedFields(id: string, placed: Placed): Pick<StoryChange, "at" | "told" | "line"> {
    const key = placementKey(placed);
    return {...(key === undefined ? {} : {at: key}), told: placementTold(id, placed), ...("line" in placed && placed.line !== undefined ? {line: placed.line} : {})};
}

/**
 * 写入请求里的剧情变更草稿：定了、已记账（实际模式的成员），位置换成先后键与这一章的细纲讲述（讲述的 id 由写入时发）。
 * `tmp:` 开头的 id 照常用；要别的字段写在 `extra` 里。
 */
export const written = (id: string, placed: Placed, patches: Patch[] = [], extra: Partial<StoryChangeDraft> = {}): StoryChangeDraft => {
    const key = placementKey(placed);
    return {id, text: id.replace(/^tmp:/u, ""), booked: true, ...(key === undefined ? {} : {at: key}), told: placed.kind === "chapter" ? [{source: "outline", chapter: placed.chapter, anchor: "测试"}] : [], ...("line" in placed && placed.line !== undefined ? {line: placed.line} : {}), involves: [], patches, status: "active", by: {kind: "author"}, ...extra};
};

/** 定了、没记账的变更草稿（只在按计划模式里）。 */
export const planned = (id: string, placed: Placed, patches: Patch[] = [], extra: Partial<StoryChangeDraft> = {}): StoryChangeDraft => {
    const {booked: _booked, ...rest} = written(id, placed, patches, extra);
    return extra.booked === true ? {...rest, booked: true} : rest;
};

/** 先后上的点：落在这条变更之后。 */
export const after = (change: string): Point => ({kind: "after", change});

export class WorldBuilder {
    readonly entries = new Map<string, Entry>();
    readonly changes = new Map<string, StoryChange>();
    readonly checks = new Map<string, Check>();
    readonly createdAt = new Map<string, number>();
    chapters: string[] = ["ch1", "ch2", "ch3", "ch4", "ch5", "ch6"];
    declarations: ComponentDeclaration[] = [PANEL, PERSON];
    reductions: ReductionLookup = () => undefined;
    #version = 0;
    readonly #placed = new Map<string, Placed>();

    entry(id: string, name: string, data: {panel?: Record<string, unknown>; character?: Record<string, unknown>} = {}, extra: Partial<Entry> = {}): this {
        const namespaces: Entry["init"]["data"] = {};
        if (data.panel !== undefined) namespaces.panel = {type: "canon.panel", version: 1, enabled: true, fields: {存款: null, 魔力上限: null, 魔力: null, 物品: [], ...data.panel}};
        if (data.character !== undefined) namespaces.character = {type: "canon.person", version: 1, enabled: true, fields: {外观: null, 状态: null, 态度: null, ...data.character}};
        const entry: Entry = {id, type: "人物", parent: null, folder: "人物", order: this.entries.size, init: {name, aliases: [], summary: "", text: [], data: namespaces}, ...extra};
        this.entries.set(id, entry);
        this.createdAt.set(id, ++this.#version);
        return this;
    }

    /** 定了、已记账的变更（实际模式的成员）。 */
    change(id: string, at: Placed, patches: Patch[], extra: Partial<StoryChange> = {}): this {
        this.changes.set(id, {id, text: id, booked: true, ...placedFields(id, at), involves: [...new Set(patches.map((patch) => patch.at.entry))], patches, status: "active", by: {kind: "author"}, ...extra});
        this.createdAt.set(id, ++this.#version);
        return this;
    }

    /** 定了、没记账的变更（只在按计划模式里）。 */
    plan(id: string, at: Placed, patches: Patch[], extra: Partial<StoryChange> = {}): this {
        this.change(id, at, patches, extra);
        const {booked: _booked, ...unbooked} = this.changes.get(id)!;
        this.changes.set(id, extra.booked === true ? this.changes.get(id)! : unbooked);
        return this;
    }

    /** 核对点；`place` 写成位置（`chapter(...)`）时落在键不晚于它的最后一条变更之后，没有这样的变更就在最初（`world()` 时才换算）。 */
    check(id: string, entry: string, path: string, value: number, place: Placed | Point, extra: Partial<Check> = {}): this {
        this.checks.set(id, {id, at: {entry, path}, value, told: {id: `t${id}`, source: "chapter", quote: String(value)}, place: place as Point, ...extra});
        if (!("change" in place) && place.kind !== "initial") this.#placed.set(id, place);
        this.createdAt.set(id, ++this.#version);
        return this;
    }

    world(): WorldData {
        for (const [id, placed] of this.#placed) {
            const key = placementKey(placed);
            const check = this.checks.get(id)!;
            if (key === undefined) continue;
            let last: StoryChange | undefined;
            for (const change of this.changes.values()) if (change.at !== undefined && change.at <= key && (last === undefined || change.at >= last.at!)) last = change;
            this.checks.set(id, {...check, place: last === undefined ? {kind: "initial"} : {kind: "after", change: last.id}});
        }
        this.#placed.clear();
        return {version: this.#version, entries: this.entries, changes: this.changes, checks: this.checks, decisions: new Map(), suggestions: new Map(), records: new Map(), createdAt: this.createdAt};
    }

    inputs(): EngineInputs {
        return {world: this.world(), order: new ChapterOrder(this.chapters), registry: buildRegistry(this.declarations), reductions: this.reductions};
    }
}

export const set = (entry: string, path: string, value: unknown, extra: Partial<Patch> = {}): Patch => ({op: "set", at: {entry, path}, value, ...extra});
export const add = (entry: string, path: string, value: number, extra: Partial<Patch> = {}): Patch => ({op: "add", at: {entry, path}, value, ...extra});
export const note = (entry: string, path: string, value: string): Patch => ({op: "note", at: {entry, path}, value});
export const end = (id: string) => ({kind: "chapter", chapter: id, edge: "end"}) as const;
export const start = (id: string) => ({kind: "chapter", chapter: id, edge: "start"}) as const;
