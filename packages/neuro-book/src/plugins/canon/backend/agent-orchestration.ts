/**
 * eval 全局对象 `canon` 的 5 个内核编排方法（docs/specs/canon/agent-tools.md 输出 23a–23e）：
 * - `chapters`：读活页夹章序与 `<group>` 卷分组层级；
 * - `changes`：按承载/剧情线/条目/性质/状态/因果状态查询剧情变更与计划，并在完整有效图上附因果提示；
 * - `writeChanges`：原子批写剧情变更与计划（1–50 项，支持同批 `tmp:` 互引、`causedBy`/`standalone`、`version`、可选 `requestId`、受预算 `impact`）；
 * - `decisions`：按状态或挂点查询决策；
 * - `writeDecisions`：原子批写待定决策与 `suggestion`（不带作者授权不可转 `decided` 或改已定决策，由内核拒成 `author-source-required`）。
 */

import {Type} from "typebox";
import type {TSchema} from "typebox";

import {agentTool} from "@notnotype/nb-plugin-sdk/agent";
import type {AgentToolImplementation} from "@notnotype/nb-plugin-sdk/agent";
import type {JsonValue, ToolResult} from "@notnotype/nb-harness/kernel/contracts";
import type {Decision, Placement, Revision, StoryChange, StoryChangeDraft, WriteRequest} from "@notnotype/nb-canon/schema";

import {BookParameter, bookSubjects} from "nbook/shared/book-ref";

import {computeCausalHints} from "../shared/causal";
import type {CausalChangeHint} from "../shared/causal";
import {failed, withWorld, worldFailed} from "./agent-core";
import type {Call, CanonAgentServices} from "./agent-core";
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
    run: (call: Call, args: Readonly<Record<string, unknown>>, session: {readonly sessionId: string}, invocation: string) => Promise<ToolResult>,
): AgentToolImplementation {
    return {
        subjects: bookSubjects,
        create: (session) => ({
            execute: async (args, ctx) => forCode(await withWorld(services, session, args, ctx.signal, effect, (call) => run(call, args, session, ctx.invocation))),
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

function normalizePlacement(raw: unknown, chapters: readonly {readonly id: string}[]): Placement | string {
    if (raw === null || typeof raw !== "object") return "at 必须是安放对象（prehistory / chapter / unscheduled）。";
    const rec = raw as {kind?: unknown; chapter?: unknown; key?: unknown; order?: unknown; line?: unknown};
    const line = typeof rec.line === "string" && rec.line !== "" ? {line: rec.line} : {};
    if (rec.kind === "prehistory") {
        const order = typeof rec.order === "number" && Number.isFinite(rec.order) ? rec.order : 0;
        return {kind: "prehistory", order, ...line};
    }
    if (rec.kind === "unscheduled") return {kind: "unscheduled", ...line};
    if (rec.kind === "chapter") {
        const chapter = resolveChapter(rec.chapter, chapters);
        if (chapter === null) return `没有这一章：${String(rec.chapter)}。`;
        const key = typeof rec.key === "number" && Number.isFinite(rec.key) ? rec.key : 0;
        return {kind: "chapter", chapter, key, ...line};
    }
    return "at.kind 必须是 prehistory、chapter 或 unscheduled。";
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

function mapCauseRef(raw: string, keys: ReadonlyMap<string, string>): string {
    if (raw.startsWith("$")) return keys.get(raw.slice(1)) ?? raw;
    if (raw.startsWith("tmp:")) return raw;
    return keys.get(raw) ?? raw;
}

async function fetchAllChanges(call: Call): Promise<{readonly version: number; readonly items: readonly {readonly change: StoryChange; readonly outcome: unknown; readonly placedOn: string}[]} | ToolResult> {
    const items: {readonly change: StoryChange; readonly outcome: unknown; readonly placedOn: string}[] = [];
    let cursor: string | undefined;
    let version = 0;
    do {
        const page = await call("changes", {limit: PAGE_LIMIT, ...(cursor === undefined ? {} : {cursor})});
        if (!page.ok) return worldFailed(page.failure, OBJECT_VOICE);
        version = page.value.version;
        items.push(...page.value.items);
        cursor = page.value.cursor;
    } while (cursor !== undefined);
    return {version, items};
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

const READ_CODES = ["no-project", "unknown-project", "project-unavailable", "cancelled", "bad-position", "not-found", "cursor-stale", "line-not-found", "chapter-not-found", "too-large", "world-locked", "world-format-outdated", "stopping"] as const;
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
    chapter: Type.Optional(Type.Union([Type.String(), Type.Integer()])),
    prehistory: Type.Optional(Type.Boolean()),
    unscheduled: Type.Optional(Type.Boolean()),
    orphaned: Type.Optional(Type.Boolean()),
    line: Type.Optional(Type.String({description: "剧情线条目 id"})),
    worldline: Type.Optional(Type.String({description: "安放的世界线 id"})),
    entry: Type.Optional(Type.String({description: "涉及条目 id（cast / involves / patches）"})),
    kind: Type.Optional(Type.Union([Type.Literal("written"), Type.Literal("plan")])),
    nature: Type.Optional(Type.Union([Type.Literal("event"), Type.Literal("narration"), Type.Literal("fork")])),
    status: Type.Optional(Type.Union([Type.Literal("active"), Type.Literal("held"), Type.Literal("undone")])),
    causal: Type.Optional(Type.Union([Type.Literal("unlinked"), Type.Literal("rootless"), Type.Literal("dangling"), Type.Literal("inverted")])),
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
    "查询剧情变更与计划（支持按章、前史、未排章、原章已移出、剧情线、涉及条目、性质、状态或因果状态 unlinked/rootless/dangling/inverted 筛选），并在完整有效图上附因果提示。",
    "read",
    ChangesArgs,
    AnyRecord,
    READ_CODES,
);
const writeChangesDecl = orchestrationTool(
    ORCHESTRATION_TOOL_IDS.writeChanges,
    "writeChanges",
    "原子批写剧情变更与计划（op: create / update / undo，1–50 项；支持前史/章内/未排章、causedBy 同批 tmp: 互引、standalone、cast、lines、patches、told、links、可选 requestId 与 preview）。",
    "write",
    WriteChangesArgs,
    WriteReturns,
    WRITE_CODES,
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
    decisionsDecl.contribution,
    writeDecisionsDecl.contribution,
] as const;

export const ORCHESTRATION_ACTIVATION = [
    chaptersDecl.activationEvent,
    changesDecl.activationEvent,
    writeChangesDecl.activationEvent,
    decisionsDecl.activationEvent,
    writeDecisionsDecl.activationEvent,
] as const;

/* ---------- 实现 ---------- */

const EMPTY_CAUSAL: CausalChangeHint = {activeCauses: [], activeEffects: [], danglingCauses: [], inbox: null, inversions: []};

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

function changesMethod(services: CanonAgentServices): AgentToolImplementation {
    return method(services, "read", async (call, args) => {
        const chaptersRead = await call("chapters", {});
        if (!chaptersRead.ok) return worldFailed(chaptersRead.failure, OBJECT_VOICE);
        const chapterList = chaptersRead.value.items;
        const chapterIds = chapterList.map((item) => item.id);
        const chapterSet = new Set(chapterIds);

        let chapterFilter: string | undefined;
        if (args.chapter !== undefined) {
            const resolved = resolveChapter(args.chapter, chapterList);
            if (resolved === null) return failed("bad-position", `没有这一章：${String(args.chapter)}。`);
            chapterFilter = resolved;
        }

        const fetched = await fetchAllChanges(call);
        if ("text" in fetched) return fetched;

        // 始终在完整有效图上算因果提示与互斥三类计数。
        const hints = computeCausalHints(fetched.items.map((item) => item.change), chapterIds);
        const statusFilter = typeof args.status === "string" ? args.status : undefined;
        const wantEntry = typeof args.entry === "string" ? args.entry : undefined;

        const filtered = fetched.items.filter(({change, placedOn}) => {
            if (statusFilter !== undefined && change.status !== statusFilter) return false;
            if (statusFilter === undefined && args.causal !== undefined && change.status !== "active") return false;
            if (chapterFilter !== undefined && (change.at.kind !== "chapter" || change.at.chapter !== chapterFilter)) return false;
            if (args.prehistory === true && change.at.kind !== "prehistory") return false;
            if (args.unscheduled === true && change.at.kind !== "unscheduled") return false;
            if (args.orphaned === true && (change.at.kind !== "chapter" || chapterSet.has(change.at.chapter))) return false;
            if (typeof args.line === "string" && !change.lines.includes(args.line)) return false;
            if (typeof args.worldline === "string" && placedOn !== args.worldline) return false;
            if (typeof args.kind === "string" && change.kind !== args.kind) return false;
            if (typeof args.nature === "string") {
                const rawNature = (change as {readonly nature?: unknown}).nature ?? "event";
                if (rawNature !== args.nature) return false;
            }
            if (wantEntry !== undefined) {
                const inCast = (change.cast ?? []).some((member) => member.who === wantEntry || member.as === wantEntry);
                const inInvolves = change.involves.includes(wantEntry);
                const inPatches = change.patches.some((patch) => patch.at.entry === wantEntry);
                if (!inCast && !inInvolves && !inPatches) return false;
            }
            if (typeof args.causal === "string") {
                const hint = hints.byId.get(change.id);
                if (hint === undefined) return false;
                if (args.causal === "inverted" ? hint.inversions.length === 0 : hint.inbox !== args.causal) return false;
            }
            return true;
        });

        const limit = typeof args.limit === "number" ? Math.min(args.limit, CHANGES_MAX) : CHANGES_DEFAULT;
        const sliced = filtered.slice(0, limit).map(({change, placedOn}) => ({
            id: change.id,
            kind: change.kind,
            status: change.status,
            nature: (change as {readonly nature?: unknown}).nature ?? "event",
            at: change.at,
            placedOn,
            orphaned: change.at.kind === "chapter" && !chapterSet.has(change.at.chapter),
            text: change.text,
            lines: change.lines,
            involves: change.involves,
            causedBy: change.causedBy ?? [],
            standalone: change.standalone === true,
            cast: change.cast ?? [],
            told: change.told,
            marks: change.told.flatMap((telling) => telling.marks ?? []),
            patches: change.patches,
            links: change.links,
            causal: change.status === "active" ? (hints.byId.get(change.id) ?? EMPTY_CAUSAL) : EMPTY_CAUSAL,
        }));

        const last = chapterList.at(-1);
        const position = last === undefined ? "initial" : `chapter:${last.id}:end`;
        const version = stampText(fetched.version, chaptersRead.value.inputDigest);
        return {
            text: `读到 ${String(sliced.length)} 条变更（共 ${String(filtered.length)} 条）｜版本：${version}`,
            details: json({
                version,
                position,
                total: filtered.length,
                truncated: sliced.length < filtered.length,
                counts: {
                    unlinked: hints.unlinked.length,
                    rootless: hints.rootless.length,
                    dangling: hints.dangling.length,
                    inverted: hints.inverted.length,
                },
                items: sliced,
            }),
        };
    });
}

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

        const keys = new Map<string, string>();
        for (let i = 0; i < ops.length; i += 1) {
            const op = ops[i]!;
            if (op.op === "create") {
                const raw = typeof op.id === "string" && op.id.trim() !== "" ? op.id.trim()
                    : typeof op.key === "string" && op.key.trim() !== "" ? op.key.trim()
                        : `c${String(i + 1)}`;
                const tmp = tmpIdOf(raw);
                keys.set(raw.startsWith("tmp:") ? raw.slice(4) : raw, tmp);
                keys.set(tmp, tmp);
            }
        }

        const staged = new Map<string, StoryChangeDraft>();
        const loadChange = async (id: string): Promise<StoryChangeDraft | null> => {
            const cached = staged.get(id);
            if (cached !== undefined) return cached;
            const read = await call("object", {ref: {kind: "change", id}});
            if (!read.ok || read.value.object === null) return null;
            const copy = JSON.parse(JSON.stringify(read.value.object)) as StoryChangeDraft;
            staged.set(id, copy);
            return copy;
        };

        for (let i = 0; i < ops.length; i += 1) {
            const op = ops[i]!;
            const item = i + 1;
            if (op.op === "create") {
                if (typeof op.text !== "string") return failed("bad-edit", `第 ${String(item)} 项 create 需要 text。`, {item});
                const at = normalizePlacement(op.at, chapters);
                if (typeof at === "string") return failed("bad-position", `第 ${String(item)} 项：${at}`, {item});
                const raw = typeof op.id === "string" && op.id.trim() !== "" ? op.id.trim()
                    : typeof op.key === "string" && op.key.trim() !== "" ? op.key.trim()
                        : `c${String(i + 1)}`;
                const id = tmpIdOf(raw);
                const causedBy = Array.isArray(op.causedBy) ? (op.causedBy as unknown[]).map((c) => mapCauseRef(String(c), keys)) : undefined;
                const links = Array.isArray(op.links)
                    ? (op.links as Array<Record<string, unknown>>).map((link) => ({
                        ...link,
                        ...(typeof link.plan === "string" ? {plan: mapCauseRef(link.plan, keys)} : {}),
                        ...(typeof link.by === "string" ? {by: mapCauseRef(link.by, keys)} : {}),
                    }))
                    : [];
                const draft: StoryChangeDraft = {
                    id,
                    kind: op.kind === "written" ? "written" : "plan",
                    ...(op.nature === "event" || op.nature === "narration" ? {nature: op.nature} : {}),
                    text: op.text,
                    at,
                    told: Array.isArray(op.told) ? (op.told as StoryChangeDraft["told"]) : [],
                    involves: Array.isArray(op.involves) ? (op.involves as string[]) : [],
                    lines: Array.isArray(op.lines) ? (op.lines as string[]) : [],
                    links: links as StoryChangeDraft["links"],
                    patches: Array.isArray(op.patches) ? (op.patches as StoryChangeDraft["patches"]) : [],
                    status: op.status === "held" || op.status === "undone" ? op.status : "active",
                    by: {kind: "agent", session: session.sessionId},
                    ...(Array.isArray(op.cast) ? {cast: op.cast as NonNullable<StoryChangeDraft["cast"]>} : {}),
                    ...(causedBy === undefined ? {} : {causedBy}),
                    ...(typeof op.standalone === "boolean" ? {standalone: op.standalone} : {}),
                };
                staged.set(id, draft);
            } else if (op.op === "update") {
                if (typeof op.id !== "string") return failed("bad-edit", `第 ${String(item)} 项 update 需要 id。`, {item});
                const existing = await loadChange(op.id);
                if (existing === null) return failed("not-found", `第 ${String(item)} 项：找不到变更 ${op.id}。`, {item});
                const next = {...existing} as StoryChangeDraft & Record<string, unknown>;
                if (typeof op.text === "string") next.text = op.text;
                if (op.kind === "written" || op.kind === "plan") next.kind = op.kind;
                if (op.status === "active" || op.status === "held" || op.status === "undone") next.status = op.status;
                if (op.at !== undefined) {
                    const at = normalizePlacement(op.at, chapters);
                    if (typeof at === "string") return failed("bad-position", `第 ${String(item)} 项：${at}`, {item});
                    next.at = at;
                }
                if (Array.isArray(op.lines)) next.lines = op.lines as string[];
                if (Array.isArray(op.involves)) next.involves = op.involves as string[];
                if (Array.isArray(op.cast)) next.cast = op.cast as NonNullable<StoryChangeDraft["cast"]>;
                if (op.cast === null) delete next.cast;
                if (Array.isArray(op.told)) next.told = op.told as StoryChangeDraft["told"];
                if (Array.isArray(op.patches)) next.patches = op.patches as StoryChangeDraft["patches"];
                if (Array.isArray(op.links)) {
                    next.links = (op.links as Array<Record<string, unknown>>).map((link) => ({
                        ...link,
                        ...(typeof link.plan === "string" ? {plan: mapCauseRef(link.plan, keys)} : {}),
                        ...(typeof link.by === "string" ? {by: mapCauseRef(link.by, keys)} : {}),
                    })) as StoryChangeDraft["links"];
                }
                if (Array.isArray(op.causedBy)) next.causedBy = (op.causedBy as unknown[]).map((c) => mapCauseRef(String(c), keys));
                if (op.causedBy === null) delete next.causedBy;
                if (typeof op.standalone === "boolean") next.standalone = op.standalone;
                staged.set(op.id, next);
            } else if (op.op === "undo") {
                if (typeof op.id !== "string") return failed("bad-edit", `第 ${String(item)} 项 undo 需要 id。`, {item});
                const existing = await loadChange(op.id);
                if (existing === null) return failed("not-found", `第 ${String(item)} 项：找不到变更 ${op.id}。`, {item});
                staged.set(op.id, {...existing, status: "undone"});
            } else {
                return failed("bad-edit", `第 ${String(item)} 项：不支持的 op "${String(op.op)}"（支持 create / update / undo）。`, {item});
            }
        }

        const puts: WriteRequest["puts"] = [...staged.entries()].map(([id, after]) => ({ref: {kind: "change" as const, id}, after}));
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
        [ORCHESTRATION_TOOL_IDS.decisions]: decisionsMethod(services),
        [ORCHESTRATION_TOOL_IDS.writeDecisions]: writeDecisionsMethod(services),
    };
}
