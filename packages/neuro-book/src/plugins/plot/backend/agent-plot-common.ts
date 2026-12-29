/**
 * 剧情插件追加给 eval 全局对象 `canon` 的方法共用的底子：按项目租约调几份远程合同、把失败写成给模型看的结果、解析章与位置、声明的写法。
 *
 * 严格遵守跨插件单向边界（ADR 0041 / architecture.test.ts）：不深导入 `canon/backend/*`，只经 `canon/shared/contracts` 与本插件的 `shared/`。
 */

import {Type} from "typebox";
import type {TSchema} from "typebox";

import {agentTool} from "@notnotype/nb-plugin-sdk/agent";
import type {AgentToolImplementation} from "@notnotype/nb-plugin-sdk/agent";
import type {JsonValue, ToolResult} from "@notnotype/nb-harness/kernel/contracts";
import type {ActivationContext} from "@notnotype/nb-runtime/plugins";
import type {Entry, ReadPosition} from "@notnotype/nb-canon/schema";

import {canonWorldContract, fromRemote} from "nbook/plugins/canon/shared/contracts";
import type {CanonFailure, CanonInput, CanonMethod, CanonOutputs, CanonResult, RemoteRaw} from "nbook/plugins/canon/shared/contracts";
import {bookSubjects, withBook} from "nbook/shared/book-ref";
import type {BookRef, BookSession} from "nbook/shared/book-ref";
import type {ProjectsService} from "nbook/shared/projects";

import {plotAuthorContract} from "../shared/author";
import type {PlotAuthorInput, PlotAuthorMethod} from "../shared/author";
import {plotChecksContract} from "../shared/checks";
import type {PlotChecksInput, PlotChecksMethod, PlotChecksOutputs} from "../shared/checks";
import {plotWorldContract} from "../shared/contracts";
import type {PlotInput, PlotMethod} from "../shared/contracts";

const CANON_OBJECT = "canon";
const PROBLEMS_MAX = 20;

export interface PlotAgentServices {
    readonly projects: ProjectsService | null;
    readonly remote: ActivationContext["remote"];
}

export type WorldCall = <M extends CanonMethod>(method: M, input: CanonInput<M>) => Promise<CanonResult<CanonOutputs[M]>>;
type AuthorCall = <M extends PlotAuthorMethod>(method: M, input: PlotAuthorInput<M>) => Promise<CanonResult<Record<string, unknown>>>;

/** 剧情的读取视图与检查两份合同的一次调用。`options` 缺省带这次工具调用的信号；关视角、跑检查这些不该随它中断的自己给。 */
export type PlotCall = <M extends PlotMethod>(method: M, input: PlotInput<M>, options?: CallOptions) => Promise<CanonResult<Record<string, unknown>>>;
export type ChecksCall = <M extends PlotChecksMethod>(method: M, input: PlotChecksInput<M>, options?: CallOptions) => Promise<CanonResult<PlotChecksOutputs[M]>>;
export interface CallOptions {
    readonly signal?: AbortSignal;
    readonly timeout?: number;
}

/** 一本书的项目租约里能调的四份合同。 */
export interface ProjectCalls {
    readonly world: WorldCall;
    readonly author: AuthorCall;
    readonly plot: PlotCall;
    readonly checks: ChecksCall;
}

export const json = <T>(value: T): Record<string, JsonValue> => JSON.parse(JSON.stringify(value)) as Record<string, JsonValue>;

export const failed = (code: string, text: string, details: Record<string, JsonValue> = {}): ToolResult => ({
    text,
    status: "error",
    code,
    details: {code, ...details},
});

export const stampText = (version: number, inputDigest?: string): string => (inputDigest === undefined ? String(version) : `${String(version)}·${inputDigest.slice(0, 12)}`);

export function parseAt(at: unknown, chapters: readonly {readonly id: string; readonly index: number}[]): ReadPosition | string | undefined {
    if (at === undefined || at === null) return undefined;
    if (at === "initial") return {kind: "initial"};
    if (typeof at === "object") {
        const record = at as {chapter?: unknown; edge?: unknown; before?: unknown; after?: unknown; line?: unknown};
        const line = typeof record.line === "string" && record.line !== "" ? {line: record.line} : {};
        if (typeof record.before === "string" && record.before !== "") {
            return {kind: "before", change: record.before, ...line};
        }
        if (typeof record.after === "string" && record.after !== "") {
            return {kind: "after", change: record.after, ...line};
        }
        if (record.chapter !== undefined) {
            const found = resolveChapter(record.chapter, chapters);
            if (found === null) return `没有这一章：${String(record.chapter)}。章写 id 或从 1 数的序号，共 ${String(chapters.length)} 章。`;
            return {kind: "chapter", chapter: found, edge: record.edge === "start" ? "start" : "end", ...line};
        }
    }
    return "at 写 \"initial\"、{chapter, edge?, line?}、{before, line?} 或 {after, line?}。";
}

export function resolveChapter(raw: unknown, chapters: readonly {readonly id: string; readonly index: number}[]): string | null {
    if (typeof raw === "number" && Number.isInteger(raw) && raw >= 1) return chapters[raw - 1]?.id ?? null;
    if (typeof raw === "string") {
        const direct = chapters.find((item) => item.id === raw);
        if (direct !== undefined) return direct.id;
        if (/^\d+$/u.test(raw)) return chapters[Number(raw) - 1]?.id ?? null;
    }
    return null;
}

function fromPlotRemote(raw: RemoteRaw): CanonResult<Record<string, unknown>> {
    if (raw.ok) return {ok: true, value: raw.value as Record<string, unknown>};
    const detail = raw.detail;
    const code = detail !== null && typeof detail === "object" && typeof (detail as {code?: unknown}).code === "string"
        ? (detail as {code: string}).code
        : raw.code;
    return {ok: false, failure: {code, ...(detail !== null && typeof detail === "object" ? (detail as Record<string, unknown>) : {})}};
}

export function failureResult(failure: CanonFailure, requestId?: string): ToolResult {
    const rawProblems = Array.isArray(failure.problems) ? failure.problems : [];
    const problems = rawProblems.slice(0, PROBLEMS_MAX).flatMap((item): JsonValue[] => {
        if (item === null || typeof item !== "object") return [];
        const record = item as {code?: unknown; message?: unknown; path?: unknown};
        return [{
            code: typeof record.code === "string" ? record.code : failure.code,
            message: typeof record.message === "string" ? record.message : "",
            ...(typeof record.path === "string" ? {path: record.path} : {}),
        }];
    });
    const extra = rawProblems.length > PROBLEMS_MAX ? `（另有 ${String(rawProblems.length - PROBLEMS_MAX)} 条）` : "";
    const detailText = problems.slice(0, 5).map((item) => {
        const rec = item as {code: string; message: string; path?: string};
        return `${rec.path === undefined ? "" : `${rec.path}: `}${rec.message || rec.code}`;
    }).join("；");
    const fallbackReason = typeof failure.message === "string" && failure.message.trim() !== ""
        ? failure.message.trim()
        : typeof failure.detail === "string" && failure.detail.trim() !== ""
            ? failure.detail.trim()
            : "";
    const reasonText = detailText !== "" ? detailText : fallbackReason;
    const recovery = failure.code === "write-unknown" && requestId !== undefined
        ? `（结局不明，可用同一 requestId "${requestId}" 重试或调 canon.history 核对）`
        : "";
    const text = `操作失败（${failure.code}）${reasonText === "" ? "" : `：${reasonText}`}${extra}${recovery}`;
    return failed(failure.code, text, {
        ...(problems.length === 0 ? {} : {problems}),
        ...(failure.code === "write-unknown" && requestId !== undefined ? {requestId} : {}),
    });
}

/** 结果文字行首标“作品：<短名>｜”（agent-tools.md 输出 29）：写入总标，读取只在显式写了 `project` 的成功结果上标。 */
function marked(book: BookRef, effect: "read" | "write", result: ToolResult): ToolResult {
    if (effect === "read" && (result.status === "error" || !book.explicit)) return result;
    return {...result, text: `作品：${book.name}｜${result.text}`};
}

type RemoteClient = Record<string, (input: unknown, options: CallOptions) => Promise<RemoteRaw>>;

/** 经 `book-ref` 取得项目租约并按租约路由远程调用，`finally` 保证归还租约（agent-tools.md 输出 1、23f、27–29）。 */
export async function withProject(
    services: PlotAgentServices,
    session: BookSession,
    args: Readonly<Record<string, unknown>>,
    signal: AbortSignal,
    effect: "read" | "write",
    run: (calls: ProjectCalls) => Promise<ToolResult>,
): Promise<ToolResult> {
    return withBook<ToolResult>(services.projects, session, args["project"], signal, async (book, lease) => {
        const route = {project: lease.id};
        const {remote} = services;
        const caller = (client: RemoteClient) => (method: string, input: unknown, options: CallOptions = {signal}) => client[method]!(input, options);
        const world = caller(remote.use(canonWorldContract).at(route) as unknown as RemoteClient);
        const author = caller(remote.use(plotAuthorContract).at(route) as unknown as RemoteClient);
        const plot = caller(remote.use(plotWorldContract).at(route) as unknown as RemoteClient);
        const checks = caller(remote.use(plotChecksContract).at(route) as unknown as RemoteClient);
        const calls: ProjectCalls = {
            world: async (method, input) => fromRemote(await world(method, input)),
            author: async (method, input) => fromPlotRemote(await author(method, input)),
            plot: async (method, input, options) => fromPlotRemote(await plot(method, input, options)),
            checks: async (method, input, options) => fromPlotRemote(await checks(method, input, options)) as CanonResult<never>,
        };
        return marked(book, effect, await run(calls));
    }, (code, text) => failed(code, text));
}

const ENTRY_ID = /^e\d+$/u;

export async function resolveEntryId(
    world: WorldCall,
    raw: string,
    position: ReadPosition,
    keys: ReadonlyMap<string, string>,
    expectedKinds?: readonly string[],
): Promise<{readonly id: string} | {readonly error: string}> {
    if (raw.startsWith("tmp:")) return {id: raw};
    if (raw.startsWith("$")) {
        const mapped = keys.get(raw.slice(1));
        return mapped === undefined ? {error: `没有同批代号 ${raw}。`} : {id: mapped};
    }
    if (ENTRY_ID.test(raw)) {
        const read = await world("object", {ref: {kind: "entry", id: raw}});
        if (read.ok && read.value.object !== null) {
            const entry = read.value.object as Entry;
            if (entry.deleted === true) return {error: `条目 ${raw} 已删除。`};
            if (expectedKinds !== undefined && !expectedKinds.includes(entry.type)) return {error: `条目 ${raw} 的种类是“${entry.type}”，不是 ${expectedKinds.join("/") }。`};
            return {id: raw};
        }
    }
    const found = await world("findEntries", {query: raw, ...(expectedKinds === undefined ? {} : {kinds: [...expectedKinds]}), position, limit: 10});
    if (!found.ok) return {error: `查找条目“${raw}”失败：${found.failure.code}`};
    const exact = found.value.items.filter((item) => item.name === raw || item.matchedAlias === raw);
    if (exact.length === 1) return {id: exact[0]!.id};
    if (exact.length > 1) return {error: `“${raw}”对应多个条目：${exact.map((item) => `${item.id} ${item.name}`).join("；")}，请写 id。`};
    return {error: `没有找到叫“${raw}”的条目。`};
}

export function latestPosition(chapters: readonly {readonly id: string}[]): ReadPosition {
    const last = chapters.at(-1);
    return last === undefined ? {kind: "initial"} : {kind: "chapter", chapter: last.id, edge: "end"};
}

export function makeMethod(
    services: PlotAgentServices,
    effect: "read" | "write",
    run: (world: WorldCall, author: AuthorCall, args: Readonly<Record<string, unknown>>, session: {readonly sessionId: string}, invocation: string) => Promise<ToolResult>,
): AgentToolImplementation {
    return {
        subjects: bookSubjects,
        create: (session) => ({
            execute: async (args, ctx) => withProject(services, session, args, ctx.signal, effect, ({world, author}) => run(world, author, args, session, ctx.invocation)),
        }),
    };
}

/* ---------- 声明 ---------- */

export const At = Type.Optional(Type.Union([
    Type.Literal("initial"),
    Type.Object({
        chapter: Type.Union([Type.String(), Type.Integer()]),
        edge: Type.Optional(Type.Union([Type.Literal("start"), Type.Literal("end")])),
        line: Type.Optional(Type.String()),
    }, {additionalProperties: false}),
    Type.Object({
        before: Type.String({minLength: 1}),
        line: Type.Optional(Type.String()),
    }, {additionalProperties: false}),
    Type.Object({
        after: Type.String({minLength: 1}),
        line: Type.Optional(Type.String()),
    }, {additionalProperties: false}),
]));
export const Mode = Type.Optional(Type.Union([Type.Literal("actual"), Type.Literal("planned")]));

const FailureDetails: Record<string, unknown> = {...Type.Object({
    code: Type.String(),
    item: Type.Optional(Type.Integer()),
    requestId: Type.Optional(Type.String()),
    /** 体检失败的细项（plot.checks 失败表）：模型角色解析失败的码、错误类别、到此为止的用量。 */
    resolution: Type.Optional(Type.String()),
    kind: Type.Optional(Type.String()),
    usage: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
    problems: Type.Optional(Type.Array(Type.Object({
        code: Type.String(),
        message: Type.String(),
        path: Type.Optional(Type.String()),
    }, {additionalProperties: false}), {maxItems: PROBLEMS_MAX})),
}, {additionalProperties: false})};

export const READ_CODES = ["no-project", "unknown-project", "project-unavailable", "cancelled", "bad-position", "not-found", "cursor-stale", "line-not-found", "chapter-not-found", "too-large", "world-locked", "stopping"] as const;
export const WRITE_CODES = [...READ_CODES, "no-version", "bad-version", "bad-edit", "no-edits", "too-large", "stale-read", "version-conflict", "validation-failed", "busy", "exclusive-lost", "world-read-only", "write-unknown", "write-failed", "request-id-reused", "author-source-required", "author-source-invalid"] as const;
const errorsFor = (codes: readonly string[]): Record<string, Record<string, unknown>> => Object.fromEntries(codes.map((code) => [code, FailureDetails]));

export const AnyRecord = Type.Record(Type.String(), Type.Unknown());

export const plotObjectTool = (
    id: string,
    method: string,
    description: string,
    effect: "read" | "write",
    parameters: TSchema,
    returns: TSchema,
    codes: readonly string[],
    defaultForAll: boolean,
) => agentTool(id, {
    description,
    parameters: {...parameters},
    returns: {...returns},
    errors: errorsFor(codes),
    global: {object: CANON_OBJECT, method},
    version: "1",
    book: true,
    effect,
    concurrency: effect === "read" ? "shared" : "exclusive",
    group: "剧情",
    defaultForAll,
    // 开放给外部 Agent 经命令行调用；写工具靠写入层的请求 id 去重，同一调用号重发不重复写入（nbook.agent/external）。
    external: true,
});
