/**
 * 规则变量（docs/specs/roleplay/trial.md 输出 33）：一局有哪些变量、怎么从它们算出别的、什么时候触发一件事。定义来自规则包与导入的卡，
 * 选用时抄进局里，以后插件停了、换了版本，这一局照旧。值不存在这里：它们和别的状态一样是走向上的变化（`shared/state.ts`）。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import {evaluate, EXPR_MAX, namesIn} from "./expr";
import type {ExprValue, ReadName} from "./expr";

const strict = {additionalProperties: false} as const;
export const VAR_KEY_MAX = 80;
export const VAR_TEXT_MAX = 120;
export const VARS_MAX = 80;
const Key = Type.String({minLength: 1, maxLength: VAR_KEY_MAX});
const Label = Type.String({minLength: 1, maxLength: 40});

export const VarValueSchema = Type.Union([Type.Number(), Type.Boolean(), Type.String({maxLength: VAR_TEXT_MAX})]);
export type VarValue = Static<typeof VarValueSchema>;
/** `gauge` 带上限的条、`counter` 一个数、`tag` 一个短词、`text` 一行文字。 */
export const VarDisplaySchema = Type.Union([Type.Literal("gauge"), Type.Literal("counter"), Type.Literal("tag"), Type.Literal("text")]);
export type VarDisplay = Static<typeof VarDisplaySchema>;

const common = {key: Key, label: Label, display: Type.Optional(VarDisplaySchema), /** 给推演看的一句：什么时候变、怎么变。 */ note: Type.Optional(Type.String({maxLength: 200}))};
export const VarDefSchema = Type.Union([
    Type.Object({...common, type: Type.Literal("number"), initial: Type.Number(), min: Type.Optional(Type.Number()), max: Type.Optional(Type.Number())}, strict),
    Type.Object({...common, type: Type.Literal("boolean"), initial: Type.Boolean()}, strict),
    Type.Object({...common, type: Type.Literal("enum"), initial: Type.String({maxLength: VAR_TEXT_MAX}), options: Type.Array(Type.String({minLength: 1, maxLength: 40}), {minItems: 1, maxItems: 20})}, strict),
    Type.Object({...common, type: Type.Literal("string"), initial: Type.String({maxLength: VAR_TEXT_MAX})}, strict),
]);
export type VarDef = Static<typeof VarDefSchema>;

export const VarSpecSchema = Type.Object({
    vars: Type.Array(VarDefSchema, {maxItems: VARS_MAX}),
    /** 由别的变量算出来的；只能用前面已经有的名字，所以不会互相绕。 */
    derived: Type.Optional(Type.Array(Type.Object({key: Key, label: Label, expr: Type.String({minLength: 1, maxLength: EXPR_MAX}), display: Type.Optional(VarDisplaySchema)}, strict), {maxItems: 30})),
    /** `when` 成立的每一轮：带上卡里叫这个名字的设定，或把一句话写进此刻的情形。 */
    triggers: Type.Optional(Type.Array(Type.Object({id: Type.String({minLength: 1, maxLength: 80}), when: Type.String({minLength: 1, maxLength: EXPR_MAX}), lore: Type.Optional(Type.String({minLength: 1, maxLength: 200})), event: Type.Optional(Type.String({minLength: 1, maxLength: 300}))}, strict), {maxItems: 30})),
}, strict);
export type VarSpec = Static<typeof VarSpecSchema>;

export const NO_VARS: VarSpec = {vars: []};
export type VarValues = ReadonlyMap<string, VarValue>;

/** 表达式里要能写出来，所以只收字母（含汉字）、数字与下划线，用点分层。 */
const KEY = /^[\p{L}_][\p{L}\p{N}_]*(?:\.[\p{L}_][\p{L}\p{N}_]*)*$/u;

const NUMBER = /^[+-]?\d{1,12}(?:\.\d{1,4})?$/u;

/** 按定义收一个值：数夹进范围，写成文字的数与是否也认；对不上的是 null。 */
export function coerceVar(def: VarDef, value: unknown): VarValue | null {
    if (def.type === "number") {
        const read = typeof value === "number" ? value : typeof value === "string" && NUMBER.test(value.trim()) ? Number(value) : NaN;
        if (!Number.isFinite(read) || Math.abs(read) > 1e12) return null;
        return Math.round(Math.max(def.min ?? -Infinity, Math.min(def.max ?? Infinity, read)) * 1e4) / 1e4;
    }
    if (def.type === "boolean") return typeof value === "boolean" ? value : value === "true" ? true : value === "false" ? false : null;
    const text = typeof value === "string" ? value.replace(/\s+/gu, " ").trim() : typeof value === "number" || typeof value === "boolean" ? String(value) : null;
    if (text === null) return null;
    if (def.type === "enum") return def.options.includes(text) ? text : null;
    return text.slice(0, VAR_TEXT_MAX);
}

export const initialVars = (spec: VarSpec): Map<string, VarValue> => new Map(spec.vars.map((def) => [def.key, def.initial]));

export interface DerivedValue {
    readonly key: string;
    readonly label: string;
    readonly display: VarDisplay;
    /** 算不出来是 null。 */
    readonly value: ExprValue | null;
}

/** 变量与算出来的合在一起查；`vars.` 开头的写法也认。 */
function readerOf(values: ReadonlyMap<string, ExprValue>): ReadName {
    return (path) => values.get(path) ?? (path.startsWith("vars.") ? values.get(path.slice(5)) : undefined);
}

export function deriveVars(spec: VarSpec, values: VarValues): {readonly derived: DerivedValue[]; readonly read: ReadName} {
    const all = new Map<string, ExprValue>(values);
    const read = readerOf(all);
    const derived = (spec.derived ?? []).map((item): DerivedValue => {
        const result = evaluate(item.expr, read);
        if (result.ok) all.set(item.key, result.value);
        const value = result.ok ? result.value : null;
        return {key: item.key, label: item.label, display: item.display ?? (typeof value === "number" ? "counter" : "text"), value};
    });
    return {derived, read};
}

export type Trigger = NonNullable<VarSpec["triggers"]>[number];
/** 此刻成立的触发；算不出来的当作不成立。 */
export function activeTriggers(spec: VarSpec, values: VarValues): Trigger[] {
    const {read} = deriveVars(spec, values);
    return (spec.triggers ?? []).filter((trigger) => {
        const result = evaluate(trigger.when, read);
        return result.ok && result.value === true;
    });
}

export const displayOf = (def: VarDef): VarDisplay => def.display ?? (def.type === "number" ? (def.max === undefined ? "counter" : "gauge") : def.type === "string" ? "text" : "tag");

/** 一份定义哪里不对；没有问题是 null。 */
export function varSpecProblem(spec: VarSpec): string | null {
    const known = new Set<string>();
    for (const def of spec.vars) {
        if (!KEY.test(def.key)) return `变量名 ${def.key} 只能用文字、数字、下划线，用点分层`;
        if (known.has(def.key)) return `变量 ${def.key} 写了两次`;
        known.add(def.key);
        if (def.type === "number" && def.min !== undefined && def.max !== undefined && def.min > def.max) return `变量 ${def.key} 的下限比上限大`;
        if (coerceVar(def, def.initial) !== def.initial) return `变量 ${def.key} 的初值不在它自己的范围里`;
        if (displayOf(def) === "gauge" && (def.type !== "number" || def.max === undefined)) return `变量 ${def.key} 要画成条，得是有上限的数`;
    }
    const expr = (where: string, source: string): string | null => {
        const read = namesIn(source);
        if (!read.ok) return `${where} 的表达式不对：${read.detail}`;
        const missing = read.names.find((name) => !known.has(name) && !(name.startsWith("vars.") && known.has(name.slice(5))));
        return missing === undefined ? null : `${where} 用了没有的变量 ${missing}`;
    };
    for (const item of spec.derived ?? []) {
        if (!KEY.test(item.key) || known.has(item.key)) return `算出来的 ${item.key} 重名或写法不对`;
        const problem = expr(item.key, item.expr);
        if (problem !== null) return problem;
        known.add(item.key);
    }
    const ids = new Set<string>();
    for (const trigger of spec.triggers ?? []) {
        if (ids.has(trigger.id)) return `触发 ${trigger.id} 写了两次`;
        ids.add(trigger.id);
        const problem = expr(trigger.id, trigger.when) ?? (trigger.lore === undefined && trigger.event === undefined ? `触发 ${trigger.id} 没有写成立时做什么` : null);
        if (problem !== null) return problem;
    }
    return null;
}

/** 几份合成一份：同名的以前面的为准。 */
export function mergeSpecs(...specs: readonly VarSpec[]): VarSpec {
    const first = <T>(items: readonly T[], id: (item: T) => string): T[] => [...new Map([...items].reverse().map((item) => [id(item), item])).values()].reverse();
    const vars = first(specs.flatMap((spec) => spec.vars), (def) => def.key).slice(0, VARS_MAX);
    const taken = new Set(vars.map((def) => def.key));
    return {
        vars,
        derived: first(specs.flatMap((spec) => spec.derived ?? []), (item) => item.key).filter((item) => !taken.has(item.key)),
        triggers: first(specs.flatMap((spec) => spec.triggers ?? []), (item) => item.id),
    };
}
