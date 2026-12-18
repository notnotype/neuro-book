/**
 * eval 全局对象 `canon` 的 6 个内核编排方法（docs/specs/canon/agent-tools.md 输出 23a–23e、23g）：
 * - `chapters`：读活页夹章序与 `<group>` 卷分组层级；
 * - `changes`：按章、条目、确定度、已记账、状态、性质、线、先后、讲述、落选与先后的范围筛剧情变更，另可按剧情插件的因果检查筛；
 * - `writeChanges`：原子批写剧情变更（与插件记录，23g）（1–50 项，同批 `tmp:` 互引、相对先后、`causedBy`、`version`、可选 `requestId`、受预算 `impact`）；
 * - `records`：按种类读插件记录；
 * - `decisions`：按状态或挂点查询决策；
 * - `writeDecisions`：原子批写待定决策与 `suggestion`（不带作者授权不可转 `decided` 或改已定决策，由内核拒成 `author-source-required`）。
 */

import {Type} from "typebox";
import type {TSchema} from "typebox";

import {agentTool} from "@notnotype/nb-plugin-sdk/agent";
import type {AgentToolImplementation} from "@notnotype/nb-plugin-sdk/agent";
import type {JsonValue, ToolResult} from "@notnotype/nb-harness/kernel/contracts";
import type {Decision, PluginRecord, RelativeAt, Revision, StoryChange, StoryChangeDraft, TellingDraft, WriteRequest} from "@notnotype/nb-canon/schema";

import {BookParameter, bookSubjects} from "nbook/shared/book-ref";

import type {CanonOutputs, CausalCheckKind} from "../shared/contracts";
import {failed, positionOf, withWorld, worldFailed} from "./agent-core";
import type {Call, CanonAgentServices} from "./agent-core";
import type {CanonInput} from "../shared/contracts";
import {OBJECT_VOICE, parseStamp, stampText} from "./agent-text";

const CANON_OBJECT = "canon";
const OPS_MAX = 50;
const PAGE_LIMIT = 200;
const CHANGES_DEFAULT = 200;
const CHANGES_MAX = 2000;
const IMPACT_VALUES_MAX = 20;
const PROBLEMS_MAX = 20;

export const ORCHESTRATION_TOOL_IDS = {
    chapters: "nbook.canon.chapters",
    changes: "nbook.canon.changes",
    writeChanges: "nbook.canon.writeChanges",
    records: "nbook.canon.records",
    decisions: "nbook.canon.decisions",
    writeDecisions: "nbook.canon.writeDecisions",
} as const;

const json = <T>(value: T): Record<string, JsonValue> => JSON.parse(JSON.stringify(value)) as Record<string, JsonValue>;

function forCode(result: ToolResult): ToolResult {
    if (result.status !== "error") return result;
    const details = (result.details ?? {}) as {code?: string; item?: number; requestId?: string; failure?: {problems?: unknown[]}};
    const raw = details.failure?.problems;
    const problems = Array.isArray(raw)
        ? raw.slice(0, PROBLEMS_MAX).flatMap((item): JsonValue[] => {
            if (item === null || typeof item !== "object") return [];
            const rec = item as {code?: unknown; message?: unknown; path?: unknown};
            return [{
                code: typeof rec.code === "string" ? rec.code : (result.code ?? "error"),
                message: typeof rec.message === "string" ? rec.message : "",
                ...(typeof rec.path === "string" ? {path: rec.path} : {}),
            }];
        })
        : undefined;
    const extra = Array.isArray(raw) && raw.length > PROBLEMS_MAX ? `（另有 ${String(raw.length - PROBLEMS_MAX)} 条）` : "";
    return {
        ...result,
        text: `${result.text}${extra}`,
        details: {
            code: result.code ?? details.code ?? "error",
            ...(typeof details.item === "number" ? {item: details.item} : {}),
            ...(typeof details.requestId === "string" ? {requestId: details.requestId} : {}),
            ...(problems === undefined || problems.length === 0 ? {} : {problems}),
        },
    };
}

function method(
    services: CanonAgentServices,
    effect: "read" | "write",
    run: (call: Call, args: Readonly<Record<string, unknown>>, session: {readonly sessionId: string}, invocation: string, project: string) => Promise<ToolResult>,
): AgentToolImplementation {
    return {
        subjects: bookSubjects,
        create: (session) => ({
            execute: async (args, ctx) => forCode(await withWorld(services, session, args, ctx.signal, effect, (call, project) => run(call, args, session, ctx.invocation, project))),
        }),
    };
}

function parseBaseVersion(raw: unknown): number | null {
    if (typeof raw === "number" && Number.isInteger(raw) && raw >= 0) return raw;
    if (typeof raw !== "string") return null;
    return parseStamp(raw)?.version ?? null;
}

function resolveRequestId(raw: unknown, sessionId: string, invocation: string): string {
    return typeof raw === "string" && raw.trim() !== "" ? raw.trim() : `agent:${sessionId}:${invocation}`;
}

function resolveChapter(raw: unknown, chapters: readonly {readonly id: string}[]): string | null {
    if (typeof raw === "number" && Number.isInteger(raw) && raw >= 1) return chapters[raw - 1]?.id ?? null;
    if (typeof raw === "string") {
        const direct = chapters.find((item) => item.id === raw);
        if (direct !== undefined) return direct.id;
        if (/^\d+$/u.test(raw)) return chapters[Number(raw) - 1]?.id ?? null;
    }
    return null;
}

function summarizeImpact(revision: Revision | null, reason?: string): JsonValue {
    if (revision === null) {
        return {
            available: false,
            complete: false,
            reason: reason ?? "revision-unavailable",
            note: "修订已发布，但本次未读到完整影响摘要，请调 canon.history 核对。",
        };
    }
    const {impact} = revision;
    const truncated = impact.values.length > IMPACT_VALUES_MAX;
    return {
        available: true,
        complete: !truncated,
        broken: impact.broken.length,
        pendingAdded: impact.pendingAdded.length,
        pendingResolved: impact.pendingResolved.length,
        valuesChanged: impact.values.length,
        // 第一次讲到时没排上先后的拍（revisions.md 输出 27）：写入成功、先后留空，要 Agent 或作者另行安放。
        ...(impact.unplaced === undefined || impact.unplaced.length === 0 ? {} : {unplaced: impact.unplaced.map((item) => ({change: item.change, reason: item.reason}))}),
        ...(truncated ? {reason: "budget-truncated", note: `值变化共 ${String(impact.values.length)} 处，摘要已按预算截断。`} : {}),
    };
}

function normalizeIds(raw: Readonly<Record<string, string>>): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [key, id] of Object.entries(raw)) out[key] = id;
    return out;
}

function tmpIdOf(raw: string): string {
    return raw.startsWith("tmp:") ? raw : `tmp:${raw}`;
}

function mapRef(raw: string, keys: ReadonlyMap<string, string>): string {
    if (raw.startsWith("$")) return keys.get(raw.slice(1)) ?? raw;
    if (raw.startsWith("tmp:")) return raw;
    return keys.get(raw) ?? raw;
}

async function publishWrite(
    call: Call,
    input: {
        readonly requestId: string;
        readonly sessionId: string;
        readonly title: string;
        readonly why?: string;
        readonly baseVersion: number;
        readonly puts: WriteRequest["puts"];
        readonly preview: boolean;
    },
): Promise<ToolResult> {
    const request: WriteRequest = {
        requestId: input.requestId,
        by: {kind: "agent", session: input.sessionId},
        what: "creative",
        title: input.title,
        ...(input.why === undefined ? {} : {why: input.why}),
        baseVersion: input.baseVersion,
        puts: input.puts,
    };
    if (input.preview) {
        const previewed = await call("preview", {request});
        if (!previewed.ok) return worldFailed(previewed.failure, OBJECT_VOICE);
        return {
            text: `预览成功（未发布）：${String(input.puts.length)} 项写入。`,
            details: json({
                version: String(input.baseVersion),
                requestId: input.requestId,
                preview: true,
                idMap: normalizeIds(previewed.value.ids),
                impact: summarizeImpact(previewed.value.revision),
            }),
        };
    }
    const published = await call("publish", {request});
    if (!published.ok) {
        const result = worldFailed(published.failure, OBJECT_VOICE);
        if (published.failure.code === "write-unknown") {
            return {
                ...result,
                text: `${result.text}（结局不明，可用同一 requestId "${input.requestId}" 重试或调 canon.history 核对）`,
                details: {...(result.details as Record<string, JsonValue>), requestId: input.requestId},
            };
        }
        return result;
    }
    const [stored, status] = await Promise.all([call("revision", {id: published.value.revision}), call("status", {})]);
    const version = status.ok ? stampText(published.value.version, status.value.inputDigest) : String(published.value.version);
    const impact = stored.ok ? summarizeImpact(stored.value.revision) : summarizeImpact(null, stored.failure.code);
    return {
        text: `已写入：修订 ${published.value.revision}，版本 ${version}${published.value.repeated ? "（重复请求）" : ""}。`,
        details: json({
            revision: published.value.revision,
            version,
            requestId: input.requestId,
            ...(published.value.repeated ? {repeated: true} : {}),
            idMap: normalizeIds(published.value.ids),
            impact,
        }),
    };
}

/* ---------- 声明 ---------- */

const FailureDetails: Record<string, unknown> = {...Type.Object({
    code: Type.String(),
    item: Type.Optional(Type.Integer()),
    requestId: Type.Optional(Type.String()),
    problems: Type.Optional(Type.Array(Type.Object({
        code: Type.String(),
        message: Type.String(),
        path: Type.Optional(Type.String()),
    }, {additionalProperties: false}), {maxItems: PROBLEMS_MAX})),
}, {additionalProperties: false})};

const READ_CODES = ["no-project", "unknown-project", "project-unavailable", "cancelled", "bad-position", "position-invalid", "not-found", "cursor-stale", "line-not-found", "chapter-not-found", "too-large", "world-locked", "world-format-outdated", "stopping"] as const;
const WRITE_CODES = [...READ_CODES, "bad-edit", "bad-version", "no-version", "no-edits", "stale-read", "version-conflict", "validation-failed", "busy", "exclusive-lost", "world-read-only", "write-unknown", "write-failed", "request-id-reused", "author-source-required", "author-source-invalid"] as const;
const errorsFor = (codes: readonly string[]): Record<string, Record<string, unknown>> => Object.fromEntries(codes.map((code) => [code, FailureDetails]));

const ImpactSchema = Type.Object({
    available: Type.Boolean(),
    complete: Type.Boolean(),
    reason: Type.Optional(Type.String()),
    broken: Type.Optional(Type.Integer()),
    pendingAdded: Type.Optional(Type.Integer()),
    pendingResolved: Type.Optional(Type.Integer()),
    valuesChanged: Type.Optional(Type.Integer()),
    unplaced: Type.Optional(Type.Array(Type.Object({change: Type.String(), reason: Type.String()}, {additionalProperties: false}))),
    note: Type.Optional(Type.String()),
}, {additionalProperties: false});

const WriteReturns = Type.Object({
    revision: Type.Optional(Type.String()),
    version: Type.String(),
    requestId: Type.String(),
    repeated: Type.Optional(Type.Boolean()),
    preview: Type.Optional(Type.Boolean()),
    idMap: Type.Record(Type.String(), Type.String()),
    impact: ImpactSchema,
}, {additionalProperties: false});

const AnyRecord = Type.Record(Type.String(), Type.Unknown());

const orchestrationTool = (
    id: string,
    methodName: string,
    description: string,
    effect: "read" | "write",
    parameters: TSchema,
    returns: TSchema,
    codes: readonly string[],
) => agentTool(id, {
    description,
    parameters: {...parameters},
    returns: {...returns},
    errors: errorsFor(codes),
    global: {object: CANON_OBJECT, method: methodName},
    version: "1",
    book: true,
    effect,
    concurrency: effect === "read" ? "shared" : "exclusive",
    group: "设定",
    defaultForAll: true,
    // 开放给外部 Agent 经命令行调用；写工具靠写入层的请求 id 去重，同一调用号重发不重复写入（nbook.agent/external）。
    external: true,
});

const ChaptersArgs = Type.Object({project: BookParameter}, {additionalProperties: false});
const ChaptersReturns = Type.Object({
    version: Type.String(),
    chapters: Type.Array(Type.Record(Type.String(), Type.Unknown())),
    groups: Type.Array(Type.Record(Type.String(), Type.Unknown())),
}, {additionalProperties: false});

const ChangesArgs = Type.Object({
    chapter: Type.Optional(Type.Union([Type.String(), Type.Integer()], {description: "这一章有讲述的（章 id 或从 1 数的序号）"})),
    entry: Type.Optional(Type.String({description: "涉及条目 id（cast / involves / patches）"})),
    certainty: Type.Optional(Type.Union([Type.Literal("settled"), Type.Literal("idea")], {description: "定了（settled）或设想（idea）；不写时都列"})),
    booked: Type.Optional(Type.Boolean({description: "已记账（true）或没记账（false）"})),
    status: Type.Optional(Type.Union([Type.Literal("active"), Type.Literal("held"), Type.Literal("undone")])),
    nature: Type.Optional(Type.Union([Type.Literal("event"), Type.Literal("narration")])),
    worldline: Type.Optional(Type.String({description: "所在的世界线 id"})),
    ordered: Type.Optional(Type.Boolean({description: "有没有先后：true 只列有先后的，false 只列还没排先后的"})),
    told: Type.Optional(Type.Union([Type.Literal("none"), Type.Literal("unwritten"), Type.Literal("written")], {description: "讲述：none 没有正文或细纲讲述、unwritten 有讲述但没写、written 写了"})),
    discarded: Type.Optional(Type.Boolean({description: "落选的备选（true）或没落选的（false）"})),
    range: Type.Optional(Type.Object({after: Type.Optional(Type.String()), through: Type.Optional(Type.String())}, {additionalProperties: false, description: "先后的范围：变更 id，after 不含、through 含；没有先后的变更不在任何范围里"})),
    causal: Type.Optional(Type.Union([Type.Literal("isolated"), Type.Literal("rootless"), Type.Literal("danglingWritten")], {description: "剧情插件的因果检查：isolated 孤立的拍、rootless 没有起因、danglingWritten 写了没下文；剧情插件没启用时不能用"})),
    at: Type.Optional(Type.Union([
        Type.Literal("initial"),
        Type.Object({chapter: Type.Union([Type.String(), Type.Integer()]), edge: Type.Optional(Type.Union([Type.Literal("start"), Type.Literal("end")]))}, {additionalProperties: false}),
        Type.Object({before: Type.String(), line: Type.Optional(Type.String())}, {additionalProperties: false}),
        Type.Object({after: Type.String(), line: Type.Optional(Type.String())}, {additionalProperties: false}),
    ], {description: "因果检查在哪个读取位置上算，缺省最新一章的末尾（同 query）；只有 causal 用它"})),
    limit: Type.Optional(Type.Integer({minimum: 1, maximum: CHANGES_MAX})),
    project: BookParameter,
}, {additionalProperties: false});

const WriteChangesArgs = Type.Object({
    title: Type.String({minLength: 1, maxLength: 60}),
    why: Type.Optional(Type.String()),
    version: Type.Union([Type.String(), Type.Integer()], {description: "基线世界版本号或 version:digest"}),
    requestId: Type.Optional(Type.String({minLength: 1})),
    preview: Type.Optional(Type.Boolean()),
    ops: Type.Array(Type.Object({op: Type.String()}, {additionalProperties: true}), {minItems: 1, maxItems: OPS_MAX}),
    project: BookParameter,
}, {additionalProperties: false});

const RecordsArgs = Type.Object({
    kind: Type.String({minLength: 1, description: "记录种类的 id"}),
    includeDeleted: Type.Optional(Type.Boolean({description: "连已删除（墓碑）的一起读"})),
    limit: Type.Optional(Type.Integer({minimum: 1, maximum: PAGE_LIMIT})),
    cursor: Type.Optional(Type.String()),
    project: BookParameter,
}, {additionalProperties: false});

const DecisionsArgs = Type.Object({
    status: Type.Optional(Type.Union([Type.Literal("pending"), Type.Literal("decided"), Type.Literal("superseded"), Type.Literal("dropped")])),
    about: Type.Optional(Type.Object({
        kind: Type.Union([Type.Literal("entry"), Type.Literal("change"), Type.Literal("chapter"), Type.Literal("decision")]),
        id: Type.String({minLength: 1}),
    }, {additionalProperties: false})),
    limit: Type.Optional(Type.Integer({minimum: 1, maximum: CHANGES_MAX})),
    project: BookParameter,
}, {additionalProperties: false});

const WriteDecisionsArgs = Type.Object({
    title: Type.String({minLength: 1, maxLength: 60}),
    why: Type.Optional(Type.String()),
    version: Type.Union([Type.String(), Type.Integer()]),
    requestId: Type.Optional(Type.String({minLength: 1})),
    preview: Type.Optional(Type.Boolean()),
    ops: Type.Array(Type.Object({op: Type.String()}, {additionalProperties: true}), {minItems: 1, maxItems: OPS_MAX}),
    project: BookParameter,
}, {additionalProperties: false});

const chaptersDecl = orchestrationTool(
    ORCHESTRATION_TOOL_IDS.chapters,
    "chapters",
    "读活页夹的章序与卷/分组层级（含扁平 chapters、递归 groups 与版本串）。",
    "read",
    ChaptersArgs,
    ChaptersReturns,
    READ_CODES,
);
const changesDecl = orchestrationTool(
    ORCHESTRATION_TOOL_IDS.changes,
    "changes",
    "查询剧情变更（按章、涉及条目、确定度、已记账、状态、性质、世界线、有没有先后、讲述、落选与先后的范围筛选；启用剧情插件后可用 causal 按因果检查筛），交回每条的一句话、确定度、已记账、先后键（只读）、前因、讲述与写没写。",
    "read",
    ChangesArgs,
    AnyRecord,
    // `bad-edit`：`causal` 筛选在没有启用剧情插件时的拒绝。
    [...READ_CODES, "bad-edit"],
);
const writeChangesDecl = orchestrationTool(
    ORCHESTRATION_TOOL_IDS.writeChanges,
    "writeChanges",
    "原子批写剧情变更与插件记录（op: create / update / undo、createRecord / setRecord / deleteRecord / restoreRecord，1–50 项；变更写一句话、确定度、已记账、相对先后 at、前因 causedBy、standalone、cast、patches、marks、told；同批 tmp: 互引，可选 requestId 与 preview）。",
    "write",
    WriteChangesArgs,
    WriteReturns,
    WRITE_CODES,
);
const recordsDecl = orchestrationTool(
    ORCHESTRATION_TOOL_IDS.records,
    "records",
    "按种类读插件记录（id、种类、版本、载荷、删除与否、合并到哪条），分页。",
    "read",
    RecordsArgs,
    AnyRecord,
    READ_CODES,
);
const decisionsDecl = orchestrationTool(
    ORCHESTRATION_TOOL_IDS.decisions,
    "decisions",
    "按状态（pending/decided/superseded/dropped）或挂点对象查询决策与当前世界版本串。",
    "read",
    DecisionsArgs,
    AnyRecord,
    READ_CODES,
);
const writeDecisionsDecl = orchestrationTool(
    ORCHESTRATION_TOOL_IDS.writeDecisions,
    "writeDecisions",
    "原子批写待定决策或提交未确认建议（op: create / update / suggest；不带作者授权不可转 decided 或改已定决策，会被内核拒成 author-source-required）。",
    "write",
    WriteDecisionsArgs,
    WriteReturns,
    WRITE_CODES,
);

export const ORCHESTRATION_CONTRIBUTIONS = [
    chaptersDecl.contribution,
    changesDecl.contribution,
    writeChangesDecl.contribution,
    recordsDecl.contribution,
    decisionsDecl.contribution,
    writeDecisionsDecl.contribution,
] as const;

export const ORCHESTRATION_ACTIVATION = [
    chaptersDecl.activationEvent,
    changesDecl.activationEvent,
    writeChangesDecl.activationEvent,
    recordsDecl.activationEvent,
    decisionsDecl.activationEvent,
    writeDecisionsDecl.activationEvent,
] as const;

/* ---------- 实现 ---------- */

function chaptersMethod(services: CanonAgentServices): AgentToolImplementation {
    return method(services, "read", async (call) => {
        const read = await call("chapters", {});
        if (!read.ok) return worldFailed(read.failure, OBJECT_VOICE);
        const version = stampText(read.value.version, read.value.inputDigest);
        return {
            text: `共 ${String(read.value.items.length)} 章｜版本：${version}`,
            details: json({version, chapters: read.value.items, groups: read.value.groups}),
        };
    });
}

/**
 * `changes` 里 `causal` 筛选的入口：剧情插件经贡献点（`canon.causal-checks`）提供的判断没有人提供时是 `bad-edit`，不静默当作没写。
 * 单独成函数，免得读取方法里夹着第三个异步分支。
 */
export async function causalMatches(
    services: Pick<CanonAgentServices, "causalChecks">,
    kind: CausalCheckKind,
    scope: Parameters<NonNullable<Awaited<ReturnType<CanonAgentServices["causalChecks"]>>>["matching"]>[1],
): Promise<ReadonlySet<string> | ToolResult> {
    const checks = await services.causalChecks();
    if (checks === null) return failed("bad-edit", "causal 筛选要启用剧情插件（因果检查的判据在剧情插件里）；现在没有启用，去掉 causal 再读。");
    const result = await checks.matching(kind, scope);
    if ("code" in result) return worldFailed(result, OBJECT_VOICE);
    return result;
}

function changesMethod(services: CanonAgentServices): AgentToolImplementation {
    return method(services, "read", async (call, args, _session, _invocation, project) => {
        const chaptersRead = await call("chapters", {});
        if (!chaptersRead.ok) return worldFailed(chaptersRead.failure, OBJECT_VOICE);
        const chapterList = chaptersRead.value.items;

        let chapterFilter: string | undefined;
        if (args.chapter !== undefined) {
            const resolved = resolveChapter(args.chapter, chapterList);
            if (resolved === null) return failed("bad-position", `没有这一章：${String(args.chapter)}。`);
            chapterFilter = resolved;
        }
        const position = positionOf(args.at, chapterList);
        if (typeof position === "string") return failed("bad-position", position);
        // 变更列表本身不受读取位置约束；位置只在 `causal` 筛选里当检查的范围。指的变更不存在时与别的读取方法一样回 `position-invalid`，不悄悄当作没写。
        if (position.kind === "before" || position.kind === "after") {
            const anchor = await call("object", {ref: {kind: "change", id: position.change}});
            if (!anchor.ok) return worldFailed(anchor.failure, OBJECT_VOICE);
            if (anchor.value.object === null) return failed("position-invalid", `读取位置指的变更 ${position.change} 不存在。`);
        }

        // 筛选都交给世界服务按先后键与讲述算：这里不再把全部变更拉回来自己筛。
        const filter: CanonInput<"changes">["filter"] = {
            ...(chapterFilter === undefined ? {} : {chapter: chapterFilter}),
            ...(typeof args.entry === "string" ? {entry: args.entry} : {}),
            ...(args.certainty === "settled" || args.certainty === "idea" ? {certainty: args.certainty} : {}),
            ...(typeof args.booked === "boolean" ? {booked: args.booked} : {}),
            ...(args.status === "active" || args.status === "held" || args.status === "undone" ? {status: args.status} : {}),
            ...(args.nature === "event" || args.nature === "narration" ? {nature: args.nature} : {}),
            ...(typeof args.worldline === "string" ? {placedOn: args.worldline} : {}),
            ...(typeof args.ordered === "boolean" ? {ordered: args.ordered} : {}),
            ...(args.told === "none" || args.told === "unwritten" || args.told === "written" ? {told: args.told} : {}),
            ...(typeof args.discarded === "boolean" ? {discarded: args.discarded} : {}),
            ...(args.range !== undefined && typeof args.range === "object" && args.range !== null ? {range: args.range as {after?: string; through?: string}} : {}),
        };
        const causal = args.causal === "isolated" || args.causal === "rootless" || args.causal === "danglingWritten" ? args.causal : undefined;
        let matching: ReadonlySet<string> | undefined;
        if (causal !== undefined) {
            const found = await causalMatches(services, causal, {project, line: position.line ?? (typeof args.worldline === "string" ? args.worldline : "main"), position});
            if ("text" in found) return found;
            matching = found;
        }

        const limit = typeof args.limit === "number" ? Math.min(args.limit, CHANGES_MAX) : CHANGES_DEFAULT;
        // 按因果检查筛要先拿全部符合其余筛选的，再留下检查认的；不筛因果时拿够 limit 条就停。
        const want = matching === undefined ? limit : CHANGES_MAX;
        const fetched: ChangesPage["items"][number][] = [];
        let total = 0;
        let version = 0;
        let cursor: string | undefined;
        do {
            const page = await call("changes", {filter, limit: Math.min(PAGE_LIMIT, want - fetched.length), ...(cursor === undefined ? {} : {cursor})});
            if (!page.ok) return worldFailed(page.failure, OBJECT_VOICE);
            version = page.value.version;
            total = page.value.total;
            fetched.push(...page.value.items);
            cursor = page.value.cursor;
        } while (cursor !== undefined && fetched.length < want);

        const kept = matching === undefined ? fetched : fetched.filter((item) => matching.has(item.change.id));
        if (matching !== undefined) total = kept.length;
        const sliced = kept.slice(0, limit).map(changeView);
        const stamp = stampText(version, chaptersRead.value.inputDigest);
        return {
            text: `读到 ${String(sliced.length)} 条变更（共 ${String(total)} 条）｜版本：${stamp}`,
            details: json({
                version: stamp,
                position,
                total,
                truncated: sliced.length < total,
                items: sliced,
            }),
        };
    });
}

type ChangesPage = CanonOutputs["changes"];

/**
 * 一条变更交给 Agent 的样子（agent-tools.md 输出 23b）：先后键 `orderKey` 只读，用来比较与指相对位置，写入时 Agent 不能自己造键；
 * `causedBy` 每项带 `kind`（普通、跨世界线、够不着）；`told` 带章与章里第几。
 */
function changeView({change, placedOn, written, discarded, causes}: ChangesPage["items"][number]): Record<string, unknown> {
    return {
        id: change.id,
        text: change.text,
        ...(change.description === undefined ? {} : {description: change.description}),
        certainty: change.certainty ?? "settled",
        booked: change.booked === true,
        status: change.status,
        nature: change.nature ?? "event",
        orderKey: change.at ?? null,
        line: placedOn,
        involves: change.involves,
        causedBy: (change.causedBy ?? []).map((cause, index) => ({change: cause.change, ...(cause.note === undefined ? {} : {note: cause.note}), kind: causes?.[index]?.kind ?? "ordinary"})),
        standalone: change.standalone === true,
        cast: change.cast ?? [],
        marks: change.marks ?? [],
        told: change.told,
        patches: change.patches,
        written,
        ...(discarded === undefined ? {} : {discarded}),
    };
}

/* ---------- writeChanges ---------- */

/** 一项变更操作里认的字段；别的字段回话指出来，不悄悄丢掉。 */
const CHANGE_FIELDS = ["op", "text", "description", "certainty", "booked", "at", "causedBy", "standalone", "cast", "patches", "marks", "told", "involves", "nature", "status"] as const;
const CREATE_FIELDS: readonly string[] = [...CHANGE_FIELDS, "id", "line"];
const UPDATE_FIELDS: readonly string[] = [...CHANGE_FIELDS, "id"];
const TELLING_FIELDS: readonly string[] = ["id", "source", "chapter", "order", "quote", "nth", "anchor", "marks"];

/** 第二版没有、或 Agent 不能写的字段：说明为什么，而不是只说“不认识”。 */
const GONE_FIELDS: Readonly<Record<string, string>> = {
    kind: "剧情变更不再分“已写”与“计划”：用 certainty（settled、idea）与 booked（已记账）",
    links: "没有 links：前因写 causedBy，承接关系由讲述与先后表达",
    lines: "没有 lines（剧情线）：一拍属于哪条世界线只有 line（建的时候写）",
    prehistory: "没有前史：先后只有 at 的相对位置（{after}、{before}、{edge}）",
    adjust: "Agent 不能带 adjust：因晚于果时整批拒收，接前因并调整只由作者在界面上做",
    key: "临时 id 写在 id 里（tmp:…）",
};

function unknownField(op: Readonly<Record<string, unknown>>, allowed: readonly string[], item: number): ToolResult | null {
    const unknown = Object.keys(op).find((name) => !allowed.includes(name));
    if (unknown === undefined) return null;
    return failed("bad-edit", `第 ${String(item)} 项：${GONE_FIELDS[unknown] ?? `不认识字段 ${unknown}`}；能写的有：${allowed.join("、")}。`, {item});
}

/** `at` 写相对位置；不收先后键本身：键由内核按 canon.revisions 输出 26 生成，Agent 自己造的键会与别的拍撞或排乱。 */
function relativeAt(raw: unknown, refs: ReadonlyMap<string, string>): RelativeAt | string {
    if (typeof raw === "string") return "at 不收先后键本身：写 {after: 变更 id}、{before: 变更 id} 或 {edge: \"start\" | \"end\"}。";
    if (raw === null || typeof raw !== "object" || Array.isArray(raw)) return "at 写 {after: 变更 id}、{before: 变更 id} 或 {edge: \"start\" | \"end\"}；不写表示还没有先后。";
    const rec = raw as Record<string, unknown>;
    const names = Object.keys(rec);
    if (names.length !== 1) return "at 只写 after、before、edge 里的一个。";
    if (typeof rec.after === "string" && rec.after !== "") return {after: mapRef(rec.after, refs)};
    if (typeof rec.before === "string" && rec.before !== "") return {before: mapRef(rec.before, refs)};
    if (rec.edge === "start" || rec.edge === "end") return {edge: rec.edge};
    return "at 写 {after: 变更 id}、{before: 变更 id} 或 {edge: \"start\" | \"end\"}。";
}

function listOf<T>(raw: unknown, name: string): T[] | string {
    return Array.isArray(raw) ? (raw as T[]) : `${name} 写成数组。`;
}

function causedByOf(raw: unknown, refs: ReadonlyMap<string, string>): StoryChange["causedBy"] | string {
    const list = listOf<unknown>(raw, "causedBy");
    if (typeof list === "string") return list;
    const mapped: {change: string; note?: string}[] = [];
    for (const cause of list) {
        if (cause === null || typeof cause !== "object" || typeof (cause as {change?: unknown}).change !== "string") return "causedBy 每项写 {change: 前因的变更 id, note?: 一句说明}。";
        const {change, note} = cause as {change: string; note?: unknown};
        if (note !== undefined && typeof note !== "string") return "causedBy 的 note 写文字。";
        mapped.push({change: mapRef(change, refs), ...(note === undefined ? {} : {note})});
    }
    return mapped;
}

function toldOf(raw: unknown, chapters: readonly {readonly id: string}[]): TellingDraft[] | string {
    const list = listOf<unknown>(raw, "told");
    if (typeof list === "string") return list;
    const mapped: TellingDraft[] = [];
    for (const [index, telling] of list.entries()) {
        if (telling === null || typeof telling !== "object" || Array.isArray(telling)) return `told[${String(index)}] 写成对象：{source, chapter, order?, quote?, anchor?…}。`;
        const rec = telling as Record<string, unknown>;
        const unknown = Object.keys(rec).find((name) => !TELLING_FIELDS.includes(name));
        if (unknown !== undefined) return `told[${String(index)}] 不收 ${unknown}（读取位置的讲述只由内核写）；能写的有：${TELLING_FIELDS.join("、")}。`;
        let chapter = rec.chapter;
        if (chapter !== undefined) {
            const resolved = resolveChapter(chapter, chapters);
            if (resolved === null) return `told[${String(index)}]：没有这一章 ${String(chapter)}。`;
            chapter = resolved;
        }
        mapped.push({...rec, ...(chapter === undefined ? {} : {chapter})} as unknown as TellingDraft);
    }
    return mapped;
}

/** 变更草稿上一组两种写法都认的字段（建与改共用），逐项校验类型；返回回话要说的问题。 */
function applyChangeFields(draft: StoryChangeDraft & Record<string, unknown>, op: Readonly<Record<string, unknown>>, refs: ReadonlyMap<string, string>, chapters: readonly {readonly id: string}[], creating: boolean): string | null {
    if (op.text !== undefined) {
        if (typeof op.text !== "string" || op.text.trim() === "") return "text（一句话）写成非空文字。";
        draft.text = op.text;
    }
    if (op.description !== undefined) {
        if (op.description === null) delete draft.description;
        else if (typeof op.description === "string") draft.description = op.description;
        else return "description 写成文字，去掉写 null。";
    }
    if (op.certainty !== undefined) {
        if (op.certainty === "idea") draft.certainty = "idea";
        else if (op.certainty === "settled") delete draft.certainty;
        else return "certainty 写 \"settled\"（定了）或 \"idea\"（设想）。";
    }
    if (op.booked !== undefined) {
        if (typeof op.booked !== "boolean") return "booked 写 true 或 false。";
        if (op.booked) draft.booked = true;
        else delete draft.booked;
    }
    if (op.at !== undefined) {
        if (op.at === null) {
            if (creating) return "新建时不写 at 就是没有先后。";
            delete draft.at;
        } else {
            const at = relativeAt(op.at, refs);
            if (typeof at === "string") return at;
            draft.at = at;
        }
    }
    if (op.causedBy !== undefined) {
        if (op.causedBy === null) delete draft.causedBy;
        else {
            const causedBy = causedByOf(op.causedBy, refs);
            if (typeof causedBy === "string") return causedBy;
            draft.causedBy = causedBy;
        }
    }
    if (op.standalone !== undefined) {
        if (typeof op.standalone !== "boolean") return "standalone 写 true 或 false。";
        draft.standalone = op.standalone;
    }
    for (const name of ["cast", "marks"] as const) {
        if (op[name] === undefined) continue;
        if (op[name] === null) delete draft[name];
        else {
            const list = listOf<never>(op[name], name);
            if (typeof list === "string") return list;
            (draft as Record<string, unknown>)[name] = list;
        }
    }
    for (const name of ["patches", "involves"] as const) {
        if (op[name] === undefined) continue;
        const list = listOf<never>(op[name], name);
        if (typeof list === "string") return list;
        (draft as Record<string, unknown>)[name] = list;
    }
    if (op.told !== undefined) {
        const told = toldOf(op.told, chapters);
        if (typeof told === "string") return told;
        draft.told = told;
    }
    if (op.nature !== undefined) {
        if (op.nature !== "event" && op.nature !== "narration") return "nature 写 \"event\" 或 \"narration\"。";
        draft.nature = op.nature;
    }
    if (op.status !== undefined) {
        if (op.status !== "active" && op.status !== "held" && op.status !== "undone") return "status 写 \"active\"、\"held\" 或 \"undone\"。";
        draft.status = op.status;
    }
    return null;
}

type Staged = {readonly ref: WriteRequest["puts"][number]["ref"]; after: unknown};

function writeChangesMethod(services: CanonAgentServices): AgentToolImplementation {
    return method(services, "write", async (call, args, session, invocation) => {
        const baseVersion = parseBaseVersion(args.version);
        if (baseVersion === null) return failed("bad-version", "version 必须是基线世界版本号或 version:digest。");
        const ops = Array.isArray(args.ops) ? (args.ops as Array<Record<string, unknown>>) : [];
        if (ops.length === 0) return failed("no-edits", "ops 不能为空。");
        if (ops.length > OPS_MAX) return failed("too-large", `一次最多 ${String(OPS_MAX)} 项操作。`);
        const chaptersRead = await call("chapters", {});
        if (!chaptersRead.ok) return worldFailed(chaptersRead.failure, OBJECT_VOICE);
        const chapters = chaptersRead.value.items;

        // 同批新建的变更与记录的临时 id：`$代号`、不带前缀的代号与 `tmp:` 都认，前因、先后与记录引用写哪种都行。
        const keys = new Map<string, string>();
        const tmpOf = (op: Readonly<Record<string, unknown>>, index: number, fallback: string): string => {
            const raw = typeof op.id === "string" && op.id.trim() !== "" ? op.id.trim() : `${fallback}${String(index + 1)}`;
            return tmpIdOf(raw);
        };
        for (const [index, op] of ops.entries()) {
            if (op.op !== "create" && op.op !== "createRecord") continue;
            const tmp = tmpOf(op, index, op.op === "create" ? "c" : "r");
            keys.set(tmp.slice(4), tmp);
            keys.set(tmp, tmp);
        }

        const staged = new Map<string, Staged>();
        const stagedKey = (kind: "change" | "record", id: string) => `${kind}:${id}`;
        const load = async <T>(kind: "change" | "record", id: string): Promise<T | null> => {
            const cached = staged.get(stagedKey(kind, id));
            if (cached !== undefined) return cached.after as T;
            const read = await call("object", {ref: {kind, id}});
            if (!read.ok || read.value.object === null) return null;
            const copy = JSON.parse(JSON.stringify(read.value.object)) as T;
            staged.set(stagedKey(kind, id), {ref: {kind, id}, after: copy});
            return copy;
        };
        const put = (kind: "change" | "record", id: string, after: unknown) => staged.set(stagedKey(kind, id), {ref: {kind, id}, after});

        for (const [index, op] of ops.entries()) {
            const item = index + 1;
            const refused = (text: string) => failed("bad-edit", `第 ${String(item)} 项：${text}`, {item});
            if (op.op === "create") {
                const unknown = unknownField(op, CREATE_FIELDS, item);
                if (unknown !== null) return unknown;
                if (typeof op.text !== "string") return refused("create 需要 text（一句话）。");
                const id = tmpOf(op, index, "c");
                if (staged.has(stagedKey("change", id))) return refused(`临时 id ${id} 在这一批里用了两次。`);
                const draft = {id, text: "", told: [], involves: [], patches: [], status: "active", by: {kind: "agent", session: session.sessionId}} as StoryChangeDraft & Record<string, unknown>;
                if (op.line !== undefined) {
                    if (typeof op.line !== "string" || op.line === "") return refused("line 写世界线的 id。");
                    draft.line = op.line;
                }
                const problem = applyChangeFields(draft, op, keys, chapters, true);
                if (problem !== null) return refused(problem);
                put("change", id, draft);
            } else if (op.op === "update" || op.op === "undo") {
                const unknown = unknownField(op, op.op === "undo" ? ["op", "id"] : UPDATE_FIELDS, item);
                if (unknown !== null) return unknown;
                if (typeof op.id !== "string") return refused(`${op.op} 需要 id。`);
                const existing = await load<StoryChangeDraft & Record<string, unknown>>("change", op.id);
                if (existing === null) return failed("not-found", `第 ${String(item)} 项：找不到变更 ${op.id}。`, {item});
                if (op.op === "undo") existing.status = "undone";
                else {
                    const problem = applyChangeFields(existing, op, keys, chapters, false);
                    if (problem !== null) return refused(problem);
                }
            } else if (op.op === "createRecord") {
                const unknown = unknownField(op, ["op", "id", "kind", "version", "data"], item);
                if (unknown !== null) return unknown;
                if (typeof op.kind !== "string" || op.kind === "") return refused("createRecord 需要 kind（记录种类的 id）。");
                if (op.data === undefined) return refused("createRecord 需要 data（载荷）。");
                const id = tmpOf(op, index, "r");
                if (staged.has(stagedKey("record", id))) return refused(`临时 id ${id} 在这一批里用了两次。`);
                const version = recordVersionOf(op.version);
                if (typeof version === "string") return refused(version);
                put("record", id, {id, kind: op.kind, version, data: op.data} satisfies PluginRecord);
            } else if (op.op === "setRecord" || op.op === "deleteRecord" || op.op === "restoreRecord") {
                const allowed = op.op === "setRecord" ? ["op", "record", "data", "version"] : op.op === "deleteRecord" ? ["op", "record", "mergedInto"] : ["op", "record"];
                const unknown = unknownField(op, allowed, item);
                if (unknown !== null) return unknown;
                if (typeof op.record !== "string" || op.record === "") return refused(`${op.op} 需要 record（记录 id）。`);
                const existing = await load<PluginRecord & Record<string, unknown>>("record", op.record);
                if (existing === null) return failed("not-found", `第 ${String(item)} 项：找不到记录 ${op.record}。`, {item});
                if (op.op === "setRecord") {
                    if (op.data === undefined) return refused("setRecord 需要 data（整份换的载荷；种类不能改）。");
                    const version = recordVersionOf(op.version);
                    if (typeof version === "string") return refused(version);
                    existing.data = op.data;
                    if (op.version !== undefined) existing.version = version;
                } else if (op.op === "deleteRecord") {
                    if (op.mergedInto !== undefined && (typeof op.mergedInto !== "string" || op.mergedInto === "")) return refused("mergedInto 写记录 id。");
                    existing.deleted = true;
                    if (typeof op.mergedInto === "string") existing.mergedInto = mapRef(op.mergedInto, keys);
                } else {
                    delete existing.deleted;
                    delete existing.mergedInto;
                }
            } else {
                return failed("bad-edit", `第 ${String(item)} 项：不支持的 op "${String(op.op)}"（支持 create / update / undo / createRecord / setRecord / deleteRecord / restoreRecord）。`, {item});
            }
        }

        const puts = [...staged.values()].map((entry) => ({ref: entry.ref, after: entry.after})) as WriteRequest["puts"];
        const title = typeof args.title === "string" && args.title.trim() !== "" ? args.title.trim().slice(0, 60) : "Agent 编排剧情变更";
        return publishWrite(call, {
            requestId: resolveRequestId(args.requestId, session.sessionId, invocation),
            sessionId: session.sessionId,
            title,
            ...(typeof args.why === "string" ? {why: args.why} : {}),
            baseVersion,
            puts,
            preview: args.preview === true,
        });
    });
}

/**
 * 记录的 `version` 要等于登记的版本（`record-version-unsupported`）。Agent 读不到登记表，op 又可以不写：缺省 1，登记的版本不是 1 时内核
 * 的失败说明里带着登记的版本，照它写。
 */
function recordVersionOf(raw: unknown): number | string {
    if (raw === undefined) return 1;
    return typeof raw === "number" && Number.isInteger(raw) && raw >= 1 ? raw : "version 写正整数（登记的版本，缺省 1）。";
}

/* ---------- records ---------- */

function recordsMethod(services: CanonAgentServices): AgentToolImplementation {
    return method(services, "read", async (call, args) => {
        const statusRead = await call("status", {});
        if (!statusRead.ok) return worldFailed(statusRead.failure, OBJECT_VOICE);
        const page = await call("records", {
            kind: String(args.kind),
            ...(args.includeDeleted === true ? {includeDeleted: true} : {}),
            limit: typeof args.limit === "number" ? Math.min(args.limit, PAGE_LIMIT) : PAGE_LIMIT,
            ...(typeof args.cursor === "string" ? {cursor: args.cursor} : {}),
        });
        if (!page.ok) return worldFailed(page.failure, OBJECT_VOICE);
        const version = stampText(page.value.version, statusRead.value.inputDigest);
        const items = page.value.items.map(({record, diagnostic}) => ({
            id: record.id,
            kind: record.kind,
            version: record.version,
            data: record.data,
            deleted: record.deleted === true,
            ...(record.mergedInto === undefined ? {} : {mergedInto: record.mergedInto}),
            ...(diagnostic === undefined ? {} : {diagnostic}),
        }));
        return {
            text: `读到 ${String(items.length)} 条记录｜版本：${version}`,
            details: json({version, items, ...(page.value.cursor === undefined ? {} : {cursor: page.value.cursor})}),
        };
    });
}

function decisionsMethod(services: CanonAgentServices): AgentToolImplementation {
    return method(services, "read", async (call, args) => {
        const statusRead = await call("status", {});
        if (!statusRead.ok) return worldFailed(statusRead.failure, OBJECT_VOICE);
        const limit = typeof args.limit === "number" ? Math.min(args.limit, CHANGES_MAX) : CHANGES_DEFAULT;
        const items: unknown[] = [];
        let cursor: string | undefined;
        let version = statusRead.value.version;
        const about = args.about !== undefined && typeof args.about === "object" && args.about !== null
            ? (args.about as {kind: "entry" | "change" | "chapter" | "decision"; id: string})
            : undefined;
        do {
            const page = await call("decisions", {
                ...(typeof args.status === "string" ? {status: args.status as Decision["status"]} : {}),
                ...(about === undefined ? {} : {about}),
                limit: Math.min(PAGE_LIMIT, limit - items.length),
                ...(cursor === undefined ? {} : {cursor}),
            });
            if (!page.ok) return worldFailed(page.failure, OBJECT_VOICE);
            version = page.value.version;
            for (const entry of page.value.items) {
                const view = entry as {readonly decision: Decision; readonly unconfirmed?: true; readonly earlier?: Record<string, unknown>; readonly deletedAbout?: readonly number[]};
                items.push({
                    ...view.decision,
                    ...(view.unconfirmed === true ? {unconfirmed: true} : {}),
                    ...(view.earlier === undefined ? {} : {earlier: view.earlier}),
                    ...(view.deletedAbout === undefined ? {} : {deletedAbout: view.deletedAbout}),
                });
            }
            cursor = page.value.cursor;
        } while (cursor !== undefined && items.length < limit);
        const versionStr = stampText(version, statusRead.value.inputDigest);
        return {
            text: `读到 ${String(items.length)} 条决策｜版本：${versionStr}`,
            details: json({version: versionStr, total: items.length, truncated: cursor !== undefined, items}),
        };
    });
}

function writeDecisionsMethod(services: CanonAgentServices): AgentToolImplementation {
    return method(services, "write", async (call, args, session, invocation) => {
        const baseVersion = parseBaseVersion(args.version);
        if (baseVersion === null) return failed("bad-version", "version 必须是基线世界版本号或 version:digest。");
        const ops = Array.isArray(args.ops) ? (args.ops as Array<Record<string, unknown>>) : [];
        if (ops.length === 0) return failed("no-edits", "ops 不能为空。");
        if (ops.length > OPS_MAX) return failed("too-large", `一次最多 ${String(OPS_MAX)} 项操作。`);

        const staged = new Map<string, Decision>();
        const loadDecision = async (id: string): Promise<Decision | null> => {
            const cached = staged.get(id);
            if (cached !== undefined) return cached;
            const read = await call("object", {ref: {kind: "decision", id}});
            if (!read.ok || read.value.object === null) return null;
            const copy = JSON.parse(JSON.stringify(read.value.object)) as Decision;
            staged.set(id, copy);
            return copy;
        };

        for (let i = 0; i < ops.length; i += 1) {
            const op = ops[i]!;
            const item = i + 1;
            if (op.op === "create") {
                if (typeof op.text !== "string" || op.text.trim() === "") return failed("bad-edit", `第 ${String(item)} 项 create 需要非空 text。`, {item});
                const raw = typeof op.id === "string" && op.id.trim() !== "" ? op.id.trim()
                    : typeof op.key === "string" && op.key.trim() !== "" ? op.key.trim()
                        : `d${String(i + 1)}`;
                const id = tmpIdOf(raw);
                const status = typeof op.status === "string" ? (op.status as Decision["status"]) : "pending";
                const decision: Decision = {
                    id,
                    text: op.text.trim(),
                    status,
                    about: Array.isArray(op.about) ? (op.about as Decision["about"]) : [],
                    hints: Array.isArray(op.hints) ? (op.hints as Decision["hints"]) : [],
                    ...(typeof op.due === "string" && op.due !== "" ? {due: op.due} : {}),
                    ...(Array.isArray(op.candidates) ? {candidates: op.candidates as string[]} : {}),
                    ...(op.scope !== undefined && typeof op.scope === "object" && op.scope !== null ? {scope: op.scope as NonNullable<Decision["scope"]>} : {}),
                    ...(typeof op.conclusion === "string" ? {conclusion: op.conclusion} : {}),
                    ...(typeof op.reason === "string" ? {reason: op.reason} : {}),
                    ...(typeof op.risks === "string" ? {risks: op.risks} : {}),
                    ...(Array.isArray(op.constraints) ? {constraints: op.constraints as string[]} : {}),
                    ...(Array.isArray(op.marks) ? {marks: op.marks as NonNullable<Decision["marks"]>} : {}),
                    ...(op.suggestion !== undefined && typeof op.suggestion === "object" && op.suggestion !== null && typeof (op.suggestion as {conclusion?: unknown}).conclusion === "string"
                        ? {
                            suggestion: {
                                conclusion: (op.suggestion as {conclusion: string}).conclusion,
                                ...(typeof (op.suggestion as {reason?: unknown}).reason === "string" ? {reason: (op.suggestion as {reason: string}).reason} : {}),
                                by: {kind: "agent", session: session.sessionId},
                            },
                        }
                        : {}),
                };
                staged.set(id, decision);
            } else if (op.op === "update" || op.op === "suggest") {
                if (typeof op.id !== "string") return failed("bad-edit", `第 ${String(item)} 项 ${op.op} 需要 id。`, {item});
                const existing = await loadDecision(op.id);
                if (existing === null) return failed("not-found", `第 ${String(item)} 项：找不到决策 ${op.id}。`, {item});
                const next = {...existing} as Decision & Record<string, unknown>;
                if (op.op === "suggest") {
                    if (typeof op.conclusion !== "string" || op.conclusion.trim() === "") return failed("bad-edit", `第 ${String(item)} 项 suggest 需要非空 conclusion。`, {item});
                    next.suggestion = {
                        conclusion: op.conclusion.trim(),
                        ...(typeof op.reason === "string" && op.reason !== "" ? {reason: op.reason} : {}),
                        by: {kind: "agent", session: session.sessionId},
                    };
                } else {
                    if (typeof op.text === "string" && op.text.trim() !== "") next.text = op.text.trim();
                    if (typeof op.status === "string") next.status = op.status as Decision["status"];
                    if (Array.isArray(op.about)) next.about = op.about as Decision["about"];
                    if (op.due === null) delete next.due;
                    else if (typeof op.due === "string" && op.due !== "") next.due = op.due;
                    if (op.candidates === null) delete next.candidates;
                    else if (Array.isArray(op.candidates)) next.candidates = op.candidates as string[];
                    if (typeof op.conclusion === "string") next.conclusion = op.conclusion;
                    if (typeof op.reason === "string") next.reason = op.reason;
                    if (typeof op.risks === "string") next.risks = op.risks;
                    if (Array.isArray(op.constraints)) next.constraints = op.constraints as string[];
                    if (typeof op.supersededBy === "string") next.supersededBy = op.supersededBy;
                    if (Array.isArray(op.marks)) next.marks = op.marks as NonNullable<Decision["marks"]>;
                    if (op.suggestion === null) delete next.suggestion;
                    else if (op.suggestion !== undefined && typeof op.suggestion === "object" && typeof (op.suggestion as {conclusion?: unknown}).conclusion === "string") {
                        next.suggestion = {
                            conclusion: (op.suggestion as {conclusion: string}).conclusion,
                            ...(typeof (op.suggestion as {reason?: unknown}).reason === "string" ? {reason: (op.suggestion as {reason: string}).reason} : {}),
                            by: {kind: "agent", session: session.sessionId},
                        };
                    }
                }
                staged.set(op.id, next);
            } else {
                return failed("bad-edit", `第 ${String(item)} 项：不支持的 op "${String(op.op)}"（支持 create / update / suggest）。`, {item});
            }
        }

        const puts: WriteRequest["puts"] = [...staged.entries()].map(([id, after]) => ({ref: {kind: "decision" as const, id}, after}));
        const title = typeof args.title === "string" && args.title.trim() !== "" ? args.title.trim().slice(0, 60) : "Agent 更新决策";
        return publishWrite(call, {
            requestId: resolveRequestId(args.requestId, session.sessionId, invocation),
            sessionId: session.sessionId,
            title,
            ...(typeof args.why === "string" ? {why: args.why} : {}),
            baseVersion,
            puts,
            preview: args.preview === true,
        });
    });
}

export function canonOrchestrationMethods(services: CanonAgentServices): Readonly<Record<string, AgentToolImplementation>> {
    return {
        [ORCHESTRATION_TOOL_IDS.chapters]: chaptersMethod(services),
        [ORCHESTRATION_TOOL_IDS.changes]: changesMethod(services),
        [ORCHESTRATION_TOOL_IDS.writeChanges]: writeChangesMethod(services),
        [ORCHESTRATION_TOOL_IDS.records]: recordsMethod(services),
        [ORCHESTRATION_TOOL_IDS.decisions]: decisionsMethod(services),
        [ORCHESTRATION_TOOL_IDS.writeDecisions]: writeDecisionsMethod(services),
    };
}
