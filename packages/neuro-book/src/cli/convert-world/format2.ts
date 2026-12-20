/**
 * 世界日志的格式 2（v0.13.0 到 v0.20.1 写的）：形状、读取与旧全序。只有转换命令读它，世界引擎与插件不引用
 * （docs/specs/canon/conversion.md“边界与兼容”）。
 *
 * 旧形状写成“现在的形状换掉几个字段”：除了剧情变更、出场与核对点的位置，两种格式的对象相同，从 v0.13.0 起也只加过字段。
 */

import {applyChanges, CheckSchema, compareIds, DecisionSchema, EntrySchema, ImpactSchema, RevisionSchema, schemaProblems, StoryChangeSchema, SuggestionSchema} from "@notnotype/nb-canon";
import type {ChapterOrder, Check, Decision, Entry, Revision, StoryChange, Suggestion} from "@notnotype/nb-canon";
import {Type} from "typebox";
import type {Static} from "typebox";

const Id = Type.String({minLength: 1});

/** 旧的位置：前史、某一章的章内排序键、未排章；`line` 不写是主线。 */
const PlacementSchema = Type.Union([
    Type.Object({kind: Type.Literal("prehistory"), order: Type.Number(), line: Type.Optional(Id)}),
    Type.Object({kind: Type.Literal("chapter"), chapter: Id, key: Type.Number(), line: Type.Optional(Id)}),
    Type.Object({kind: Type.Literal("unscheduled"), line: Type.Optional(Id)}),
]);
const LinkSchema = Type.Union([
    Type.Object({kind: Type.Literal("fulfills"), plan: Id}),
    Type.Object({kind: Type.Literal("replaces"), plan: Id}),
    Type.Object({kind: Type.Literal("splitFrom"), plan: Id, by: Id}),
]);
const {certainty: _certainty, booked: _booked, description: _description, at: _at, line: _line, causedBy: _causedBy, ...sameFields} = StoryChangeSchema.properties;
const OldChangeSchema = Type.Object({
    ...sameFields,
    kind: Type.Union([Type.Literal("written"), Type.Literal("plan")]),
    at: PlacementSchema,
    lines: Type.Array(Id),
    links: Type.Array(LinkSchema),
    causedBy: Type.Optional(Type.Array(Id)),
});
const OldEntrySchema = Type.Object({...EntrySchema.properties, appears: Type.Optional(PlacementSchema)});
const OldCheckSchema = Type.Object({...CheckSchema.properties, place: PlacementSchema});
const OldRevisionSchema = Type.Object({...RevisionSchema.properties, impact: Type.Object({...ImpactSchema.properties, rekeyed: Type.Optional(Type.Array(Type.Unknown()))})});

export type Placement = Static<typeof PlacementSchema>;
export type OldChange = Omit<StoryChange, "certainty" | "booked" | "description" | "at" | "line" | "causedBy"> & {
    kind: "written" | "plan";
    at: Placement;
    lines: string[];
    links: Static<typeof LinkSchema>[];
    causedBy?: string[];
};
export type OldEntry = Omit<Entry, "appears"> & {appears?: Placement};
export type OldCheck = Omit<Check, "place"> & {place: Placement};
/** 旧修订与现在的同形，只是 `impact.rekeyed` 记的是数字键；转换时丢掉它，所以类型不另写。 */
export type OldRevision = Revision;

export const OLD_KINDS = ["entry", "change", "check", "decision", "suggestion"] as const;
export type OldKind = (typeof OLD_KINDS)[number];
const OLD_SCHEMAS = {entry: OldEntrySchema, change: OldChangeSchema, check: OldCheckSchema, decision: DecisionSchema, suggestion: SuggestionSchema} as const;

/** 重放到某一条修订时的旧世界。 */
export interface OldState {
    readonly entry: Map<string, OldEntry>;
    readonly change: Map<string, OldChange>;
    readonly check: Map<string, OldCheck>;
    readonly decision: Map<string, Decision>;
    readonly suggestion: Map<string, Suggestion>;
}

export function emptyState(): OldState {
    return {entry: new Map(), change: new Map(), check: new Map(), decision: new Map(), suggestion: new Map()};
}

/** 旧日志读不下去的地方：哪一段、哪一行、为什么。 */
export class OldLogProblem extends Error {
    constructor(readonly code: "format-unsupported" | "log-invalid", message: string, readonly segment: string, readonly line: number) {
        super(`${segment} 第 ${String(line)} 行：${message}`);
        this.name = "OldLogProblem";
    }
}

/**
 * 旧版的对象不限字段：别的程序发布时多带的字段照存、照留。其中名字与这一版新加的字段相同的，原样带过来会被当成新版的意思（例如多带的
 * `booked` 让计划变成已记账），所以读进来时去掉；去掉了什么由报告写明，原文在备份里。返回 `路径 → 值`。
 */
const RESERVED: Readonly<Partial<Record<OldKind, readonly string[]>>> = {change: ["certainty", "booked", "description", "line"], decision: ["groups", "chosen"]};
const RESERVED_TOLD = ["order", "edge"];

function strip(value: object, names: readonly string[], path: string, found: Map<string, unknown>): object {
    if (!names.some((name) => Object.hasOwn(value, name))) return value;
    return Object.fromEntries(Object.entries(value).filter(([name, item]) => {
        if (!names.includes(name)) return true;
        found.set(`${path}${name}`, item);
        return false;
    }));
}

/** 清掉重名的字段；没有时原样返回同一个对象。 */
function withoutReserved(kind: OldKind, value: unknown, found: Map<string, unknown>): unknown {
    if (value === null || typeof value !== "object") return value;
    const tellings = (list: unknown, path: string): unknown => {
        if (!Array.isArray(list)) return list;
        const next = list.map((item: unknown, index) => (item !== null && typeof item === "object" ? strip(item, RESERVED_TOLD, `${path}[${String(index)}].`, found) : item));
        return next.every((item, index) => item === list[index]) ? list : next;
    };
    let result = strip(value, RESERVED[kind] ?? [], "", found) as Record<string, unknown>;
    if (kind === "change" || kind === "check") {
        const told = kind === "change" ? tellings(result.told, "told") : (tellings([result.told], "told") as unknown[])[0];
        if (told !== result.told) result = {...result, told};
    }
    if (kind === "entry" && result.retold !== null && typeof result.retold === "object") {
        const retold = Object.fromEntries(Object.entries(result.retold).map(([path, list]) => [path, tellings(list, `retold["${path}"]`)]));
        if (Object.entries(result.retold).some(([path, list]) => retold[path] !== list)) result = {...result, retold};
    }
    return result;
}

/** 清理过的对象 → 日志里原来的样子：后面的修订按原来的样子改。 */
const originals = new WeakMap<object, unknown>();

/** 一个旧对象上去掉了哪些重名的字段。 */
export function reservedFields(kind: OldKind, value: object): ReadonlyMap<string, unknown> {
    const found = new Map<string, unknown>();
    withoutReserved(kind, originals.get(value), found);
    return found;
}

export interface OldSegment {
    readonly name: string;
    readonly revisions: readonly OldRevision[];
}

export interface OldLog {
    /** `empty`：没有日志或一行也没有；`current`：全是格式 3；`old`：全是格式 2。 */
    readonly state: "empty" | "current" | "old";
    readonly segments: readonly OldSegment[];
    /** 最后一段末尾没写完的半行有多少字节（旧版打开时会截掉它）。 */
    readonly torn: number;
}

const SEGMENT_NAME = /^\d{6,}\.jsonl$/u;

/** 目录里合段命名的文件，按版本先后。 */
export function segmentNames(names: readonly string[]): string[] {
    return names.filter((name) => SEGMENT_NAME.test(name)).sort((a, b) => Number.parseInt(a, 10) - Number.parseInt(b, 10));
}

/** 读旧日志并逐行校验（conversion.md 输出 1、2、14）；读不懂的抛 `OldLogProblem`，行号从 1 数。 */
export function parseLog(files: ReadonlyArray<{readonly name: string; readonly bytes: Uint8Array}>): OldLog {
    const decoder = new TextDecoder("utf-8", {fatal: false});
    const segments: OldSegment[] = [];
    const formats = new Map<number, {readonly segment: string; readonly line: number}>();
    let torn = 0;
    let version = 0;
    for (const [index, {name, bytes}] of files.entries()) {
        const end = bytes.lastIndexOf(0x0a) + 1;
        if (end !== bytes.length) {
            if (index !== files.length - 1) throw new OldLogProblem("log-invalid", "这一段的末尾不完整", name, 1);
            torn = bytes.length - end;
        }
        const lines = decoder.decode(bytes.subarray(0, end)).split("\n").slice(0, -1);
        const revisions: OldRevision[] = [];
        for (const [offset, line] of lines.entries()) {
            const fail = (code: OldLogProblem["code"], message: string): never => {
                throw new OldLogProblem(code, message, name, offset + 1);
            };
            let value: unknown;
            try {
                value = JSON.parse(line);
            } catch {
                fail("log-invalid", "不是合法的 JSON");
            }
            if (value === null || typeof value !== "object" || Array.isArray(value)) return fail("log-invalid", "不是一条修订");
            const {format, ...revision} = value as {format?: unknown} & Record<string, unknown>;
            if (format === 1) fail("format-unsupported", "格式 1 的日志只在 0.13.0 之前的开发版里出现过，没有转换");
            if (format !== 2 && format !== 3) fail("format-unsupported", `不认识的格式 ${JSON.stringify(format ?? null)}`);
            if (!formats.has(format as number)) formats.set(format as number, {segment: name, line: offset + 1});
            if (formats.size > 1) fail("format-unsupported", "日志里格式 2 与格式 3 混在一起：先把 .nbook/world/log 整个另存一份，再用 .nbook/world/conversions 里的备份换回去重新转换；备份之后写的内容只在另存的那一份里");
            // 格式 3 的日志不由本命令校验：应用打开时会查。
            if (format === 3) continue;
            const problems = schemaProblems(OldRevisionSchema, revision);
            if (problems !== null) fail("log-invalid", `修订的形状不对（${problems.map((problem) => `${problem.path} ${problem.message}`).join("；")}）`);
            const parsed = revision as unknown as OldRevision;
            if (parsed.version !== version + 1) fail("log-invalid", `版本 ${String(parsed.version)} 接不上前一条 ${String(version)}`);
            if (offset === 0 && Number.parseInt(name, 10) !== parsed.version) fail("log-invalid", `这一段该从版本 ${String(Number.parseInt(name, 10))} 开始`);
            version = parsed.version;
            revisions.push(parsed);
        }
        segments.push({name, revisions});
    }
    return {state: formats.has(2) ? "old" : formats.has(3) ? "current" : "empty", segments, torn};
}

/** 把一条修订套到旧世界上，返回改到的对象；对象的形状不对时抛错（调用方补上段与行）。 */
export function applyRevision(state: OldState, revision: OldRevision): {readonly kind: OldKind; readonly id: string}[] {
    const touched: {kind: OldKind; id: string}[] = [];
    for (const op of revision.ops) {
        if (op.kind === "chapters") continue;
        const kind = op.ref.kind;
        if (kind === "record") throw new Error("格式 2 里没有插件记录");
        const table = state[kind] as Map<string, unknown>;
        const {id} = op.ref;
        touched.push({kind, id});
        if (op.kind === "delete") {
            table.delete(id);
            continue;
        }
        if (op.kind === "modify" && !table.has(id)) throw new Error(`改了不存在的对象 ${kind} ${id}`);
        const current = table.get(id);
        const original = op.kind === "create" ? op.after : applyChanges(originals.get(current as object) ?? current, op.fields, "after");
        const after = withoutReserved(kind, original, new Map());
        if (after !== original) originals.set(after as object, original);
        const problems = schemaProblems(OLD_SCHEMAS[kind], after);
        if (problems !== null) throw new Error(`对象 ${kind} ${id} 的形状不对（${problems.map((problem) => `${problem.path} ${problem.message}`).join("；")}）`);
        table.set(id, after);
    }
    return touched;
}

/* ---------- 旧全序（v0.20.1 的 canon/model.md 输出 2） ---------- */

/** `[段, 主序, 次序, 写下它的版本, id]`：前史段 0，章段 1。 */
export type OldRank = readonly [segment: number, major: number, minor: number, version: number, id: string];

/** 一条记录按它的位置在旧全序里的点；未排章、所在章不在章序里的没有。 */
export function oldRank(order: ChapterOrder, placement: Placement, version: number, id: string): OldRank | null {
    if (placement.kind === "prehistory") return [0, placement.order, 0, version, id];
    if (placement.kind === "unscheduled") return null;
    const index = order.index(placement.chapter);
    return index === undefined ? null : [1, index, placement.key, version, id];
}

export function compareOldRanks(a: OldRank, b: OldRank): number {
    return a[0] - b[0] || a[1] - b[1] || a[2] - b[2] || a[3] - b[3] || compareIds(a[4], b[4]);
}

export const MAIN = "main";
export const lineOf = (placement: Placement): string => placement.line ?? MAIN;
