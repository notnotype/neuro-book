/**
 * 页头下沿的仪带（docs/specs/canon/author-ui.md 输出 6）的投影：从条目这个位置上的模块数据里挑几格，不另存数据，也不替代模块自己的分页。
 *
 * 挑哪些字段写在下面几张表里，不按作品写死：有数值模块的人物先放带上限的数，再放不带上限的，最后一格是处境；没有数值的人物放心境、所在与
 * 目标；别的种类放各自的三项。候选没有值时让给下一个候选，凑不满就少几格，不画空格子。
 */

import {displayText} from "@notnotype/nb-canon/schema";
import type {EntryView, FieldDeclaration} from "@notnotype/nb-canon";

import {ITEM_COMPONENT, LOOK_COMPONENT, ORG_COMPONENT, PANEL_COMPONENT, PERSON_COMPONENT, PLACE_COMPONENT, REALM_COMPONENT, SPECIES_COMPONENT} from "../shared/components";
import {panelCards} from "./panel-cards";
import type {CanonBoundText, PlaceLabel} from "./positions";
import {fieldRows, fieldValueText, valueText} from "./rows";

export interface TelemetryCell {
    /** 仪带里唯一；对比时按它找基准那一侧的同一格。 */
    readonly key: string;
    readonly label: string;
    /** `gauge` 带刻度条，`pips` 带次数点，`number` 只有大数字，`text` 是一句话。 */
    readonly kind: "gauge" | "pips" | "number" | "text";
    /** 大字：数不带单位，文字是整句。 */
    readonly value: string;
    /** 大数字后面的小字：上限（“/ 100”）或单位。 */
    readonly suffix: string;
    /** 第三行的小字；没有时为空串。 */
    readonly sub: string;
    /** 值占上限的比例（`gauge`、`pips`），算不出时为 null。 */
    readonly ratio: number | null;
    /** 次数点：亮着几个、一共几个。 */
    readonly filled: number;
    readonly total: number;
    /** 数本身，算差额用；不是数时为 null。 */
    readonly amount: number | null;
    /** 这一格是哪个字段（完整路径），点了看来历、改；算出来的格（在场人数）没有。 */
    readonly path: string | null;
}

export interface TelemetryInput {
    readonly view: EntryView;
    readonly declarations: Readonly<Record<string, readonly FieldDeclaration[]>>;
    readonly refNames: Readonly<Record<string, string>>;
    readonly place: PlaceLabel;
    readonly text: CanonBoundText;
    /** 地点上现在有哪些人（反查“现在在哪”）；不是地点、还没读到时不给。 */
    readonly people?: {readonly total: number; readonly names: readonly string[]};
}

/** 次数点最多画几个：再多就数不清，改画刻度条。 */
const PIPS_MAX = 10;
const PANEL_CELLS = 4;
const SUMMARY_CELLS = 3;

/** 一个种类的摘要：每格一串候选字段，取第一个有值的。 */
const SUMMARIES: Readonly<Record<string, readonly (readonly string[])[]>> = {
    [ORG_COMPONENT]: [["性质", "存续"], ["首领", "据点"], ["成员"], ["现状"]],
    [PLACE_COMPONENT]: [["性质", "现状"], ["归属"]],
    [ITEM_COMPONENT]: [["性质"], ["持有者", "存放地"], ["状态", "作用"]],
    [SPECIES_COMPONENT]: [["类别"], ["栖息地"], ["族群现状", "习性与能力"]],
};
/** 没有数值的人物：心境、所在、目标；后面几串是前面没有值时的补位。 */
const PERSON_MOOD: readonly (readonly string[])[] = [["现在的态度", "态度", "心境", "现在的状态"], ["现在在哪"], ["关键目标", "目标", "动机"], ["身份"], ["所属"], ["年龄"]];

const EMPTY = {suffix: "", sub: "", ratio: null, filled: 0, total: 0, amount: null} as const;

/** 条目上某个类型的模块。 */
function moduleOf(input: TelemetryInput, type: string): {readonly namespace: string; readonly declarations: readonly FieldDeclaration[]} | null {
    const found = Object.entries(input.view.namespaces).find(([, data]) => data.type === type)?.[0];
    return found === undefined ? null : {namespace: found, declarations: input.declarations[found] ?? []};
}

/** 一个字段折成一格文字；没有这个字段、还没有值时为 null。字段按 id 或显示名认：作者自己加的字段 id 是生成的。 */
function fieldCell(input: TelemetryInput, type: string, names: readonly string[]): TelemetryCell | null {
    const owner = moduleOf(input, type);
    if (owner === null) return null;
    const fields = input.view.namespaces[owner.namespace]!.fields;
    for (const name of names) {
        const id = name in fields ? name : owner.declarations.find((item) => item.label === name)?.id;
        const state = id === undefined ? undefined : fields[id];
        if (id === undefined || state === undefined || state.value === null || state.value === undefined || state.value === "") continue;
        const declaration = owner.declarations.find((item) => item.id === id);
        const path = `${owner.namespace}.${id}`;
        const label = declaration?.label ?? state.label ?? name;
        if (Array.isArray(state.value)) {
            if (state.value.length === 0) continue;
            return {...EMPTY, key: path, label, kind: "number", value: String(state.value.length), amount: state.value.length, sub: listNames(state.value.map((item) => refLabel(item, input)), input.text), path: null};
        }
        return {...EMPTY, key: path, label, kind: "text", value: fieldValueText(state.value, declaration, input.text, input.refNames), path};
    }
    return null;
}

/** 列表一项的名字：按条目引用的写条目名，别的写它自己的显示。 */
function refLabel(item: unknown, input: TelemetryInput): string {
    const id = typeof item === "object" && item !== null ? (item as {readonly id?: unknown}).id : undefined;
    return (typeof id === "string" ? input.refNames[id] : undefined) ?? displayText([item]);
}

function listNames(names: readonly string[], text: CanonBoundText): string {
    return names.slice(0, 3).join(text("gallery.join"));
}

/** 数值模块的格：带上限的在前。次数类（整数上限不超过 `PIPS_MAX`）画点，别的画刻度条。 */
function panelCells(input: TelemetryInput): readonly TelemetryCell[] {
    const owner = moduleOf(input, PANEL_COMPONENT);
    if (owner === null) return [];
    const {namespace, declarations} = owner;
    const fields = input.view.namespaces[namespace]!.fields;
    const {text} = input;
    const cards = panelCards(namespace, fieldRows(namespace, fields, declarations, input.place, text, input.refNames), declarations, fields, (value, declaration) => valueText(value, declaration, text));
    const cells = cards.flatMap((card): TelemetryCell[] => {
        const id = card.path.slice(namespace.length + 1);
        const declaration = declarations.find((item) => item.id === id);
        const value = fields[id]?.value;
        if (declaration?.kind !== "number" || typeof value !== "number") return [];
        const base = {...EMPTY, key: card.path, label: card.label, value: valueText(value, {...declaration, unit: undefined}, text), amount: value, path: card.path};
        if (card.cap === undefined) return [{...base, kind: "number", suffix: declaration.unit ?? ""}];
        const cap = typeof declaration.max === "number" ? declaration.max : typeof declaration.max === "string" ? fields[declaration.max]?.value : undefined;
        const countable = typeof cap === "number" && Number.isInteger(cap) && Number.isInteger(value) && value >= 0 && cap > 0 && cap <= PIPS_MAX;
        const capped = {...base, suffix: `/ ${card.cap.display}`, ratio: card.cap.ratio};
        return [countable ? {...capped, kind: "pips", filled: Math.min(value, cap), total: cap} : {...capped, kind: "gauge"}];
    });
    return [...cells.filter((cell) => cell.ratio !== null), ...cells.filter((cell) => cell.ratio === null)];
}

/** 处境一格：境界在上、所在在下；没有境界时写所在，下面是现在的状态。 */
function standingCell(input: TelemetryInput): TelemetryCell | null {
    const realm = fieldCell(input, REALM_COMPONENT, ["境界", "体系"]);
    const where = fieldCell(input, PERSON_COMPONENT, ["现在在哪"]);
    const state = fieldCell(input, PERSON_COMPONENT, ["现在的状态"]);
    if (realm !== null) return {...realm, sub: where?.value ?? state?.value ?? ""};
    return where === null ? state : {...where, sub: state?.value ?? ""};
}

const present = <T>(items: readonly (T | null)[]): T[] => items.filter((item): item is T => item !== null);

/** 一个条目在这个位置上的仪带；没有可放的时为空（页头不出仪带）。 */
export function telemetryCells(input: TelemetryInput): readonly TelemetryCell[] {
    const summary = Object.keys(SUMMARIES).find((type) => moduleOf(input, type) !== null);
    if (summary !== undefined && moduleOf(input, PERSON_COMPONENT) === null) {
        const cells = present(SUMMARIES[summary]!.map((names) => fieldCell(input, summary, names)));
        if (summary === PLACE_COMPONENT && input.people !== undefined && input.people.total > 0) {
            const {total, names} = input.people;
            cells.splice(2, 0, {...EMPTY, key: "people", label: input.text("telemetry.people"), kind: "number", value: String(total), suffix: input.text("telemetry.peopleUnit"), sub: listNames(names, input.text), amount: total, path: null});
        }
        return cells.slice(0, SUMMARY_CELLS);
    }
    const numbers = panelCells(input);
    if (numbers.length > 0) {
        const standing = standingCell(input);
        return present([...numbers.slice(0, standing === null ? PANEL_CELLS : PANEL_CELLS - 1), standing]);
    }
    return present(PERSON_MOOD.map((names) => fieldCell(input, PERSON_COMPONENT, names))).slice(0, SUMMARY_CELLS);
}

/** 双章对比时一格与基准那一侧的差别；一样、或那一侧没有这一格时没有这一项。 */
export interface TelemetryChange {
    /** 基准那一侧的值（带单位或上限）。 */
    readonly before: string;
    /** 数的差额，带正负号；文字变了时为空串。 */
    readonly delta: string;
    readonly trend: "up" | "down" | "none";
    /** 基准那一侧占上限的比例，刻度条的幽灵条用。 */
    readonly ratio: number | null;
    readonly filled: number;
}

export function telemetryChanges(before: readonly TelemetryCell[], after: readonly TelemetryCell[], text: CanonBoundText): Readonly<Record<string, TelemetryChange>> {
    const old = new Map(before.map((cell) => [cell.key, cell]));
    const changes: Record<string, TelemetryChange> = {};
    for (const cell of after) {
        const was = old.get(cell.key);
        if (was === undefined || (was.value === cell.value && was.suffix === cell.suffix)) continue;
        const delta = was.amount === null || cell.amount === null ? 0 : cell.amount - was.amount;
        changes[cell.key] = {
            before: was.value,
            delta: delta === 0 ? "" : `${delta < 0 ? "−" : "+"}${valueText(Math.abs(delta), undefined, text)}`,
            trend: delta > 0 ? "up" : delta < 0 ? "down" : "none",
            ratio: was.ratio,
            filled: was.filled,
        };
    }
    return changes;
}

/** 数值模块里没进仪带的字段：总览里只列它们；空时总览不再放数值一节（它有自己的分页）。 */
export function panelLeftovers(input: TelemetryInput, cells: readonly TelemetryCell[]): readonly string[] {
    const owner = moduleOf(input, PANEL_COMPONENT);
    if (owner === null) return [];
    const shown = new Set(cells.flatMap((cell) => (cell.path === null ? [] : [cell.path])));
    const fields = input.view.namespaces[owner.namespace]!.fields;
    const caps = new Set(owner.declarations.flatMap((item) => (typeof item.max === "string" && shown.has(`${owner.namespace}.${item.id}`) ? [item.max] : [])));
    return Object.keys(fields).filter((id) => !shown.has(`${owner.namespace}.${id}`) && !caps.has(id));
}

/** 藏书票右下角的类别小印：种类名的一个字；认不出的种类取首字，没有种类时为空串。 */
export function kindSeal(kind: string): string {
    const known: Readonly<Record<string, string>> = {人物: "人", 地点: "地", 组织: "组", 物品: "物", 物种: "种"};
    const name = kind.trim();
    return known[name] ?? [...name][0] ?? "";
}

/** 藏书票上的大字：中文名取最后一个字（同姓的一家人才分得开），别的文字取首字母。 */
export function plateGlyph(name: string): string {
    const letters = [...name.trim()].filter((letter) => /[\p{L}\p{N}]/u.test(letter));
    const last = letters.at(-1) ?? "";
    return /\p{Script=Han}/u.test(last) ? last : (letters[0] ?? "").toUpperCase();
}

/** 藏书票上放哪张图：形象的立绘，或这个种类自己的图；`path` 是图所在的字段。 */
export function plateSource(view: EntryView): {readonly namespace: string; readonly field: string} | null {
    const fields: Readonly<Record<string, string>> = {[LOOK_COMPONENT]: "立绘", [ORG_COMPONENT]: "徽记", [PLACE_COMPONENT]: "图片", [ITEM_COMPONENT]: "图片", [SPECIES_COMPONENT]: "图片"};
    for (const [type, field] of Object.entries(fields)) {
        const namespace = Object.entries(view.namespaces).find(([, data]) => data.type === type)?.[0];
        if (namespace !== undefined) return {namespace, field};
    }
    return null;
}
