/**
 * `nbook.plot` 向 eval 全局对象 `canon` 追加的高阶剧情方法（docs/specs/canon/agent-tools.md 输出 23f、23h）：账本与批写在这里，写前简报、视角
 * 与章节体检在 `agent-plot-loop.ts`，两边共用的租约、失败与解析在 `agent-plot-common.ts`。
 * - 3 个读方法（`foreshadowing`、`secrets`、`goals`）设 `defaultForAll: true`；
 * - 3 个写方法（`writeGoal`、`writeForeshadow`、`writeSecret`）走常规写审批（`effect: "write"`），支持 `version` 与可选 `requestId` 幂等恢复。
 */

import {Type} from "typebox";

import type {AgentToolImplementation} from "@notnotype/nb-plugin-sdk/agent";
import type {JsonValue, ToolResult} from "@notnotype/nb-harness/kernel/contracts";
import {MAIN_LINE} from "@notnotype/nb-canon/schema";
import type {Entry, Mark, Patch, ReadPosition, RelativeAt, Revision, StoryChange, StoryChangeDraft, TellingDraft, WriteRequest} from "@notnotype/nb-canon/schema";

import {BookParameter} from "nbook/shared/book-ref";

import type {PlotAuthorInput} from "../shared/author";
import {COMPONENT_IDS, ENTRY_TYPES, MARK_IDS, PLOT_PLUGIN_ID} from "../shared/declarations";
import {AnyRecord, At, failed, failureResult, json, latestPosition, makeMethod, Mode, parseAt, plotObjectTool, READ_CODES, resolveChapter, resolveEntryId, stampText, WRITE_CODES} from "./agent-plot-common";
import type {PlotAgentServices, WorldCall} from "./agent-plot-common";
import {LOOP_ACTIVATION, LOOP_CONTRIBUTIONS, LOOP_TOOL_IDS, loopMethods} from "./agent-plot-loop";

export type {PlotAgentServices} from "./agent-plot-common";

const OPS_MAX = 50;
const IMPACT_VALUES_MAX = 20;

export const PLOT_OBJECT_TOOL_IDS = {
    foreshadowing: `${PLOT_PLUGIN_ID}.agent.foreshadowing`,
    secrets: `${PLOT_PLUGIN_ID}.agent.secrets`,
    goals: `${PLOT_PLUGIN_ID}.agent.goals`,
    writeGoal: `${PLOT_PLUGIN_ID}.agent.writeGoal`,
    writeForeshadow: `${PLOT_PLUGIN_ID}.agent.writeForeshadow`,
    writeSecret: `${PLOT_PLUGIN_ID}.agent.writeSecret`,
    ...LOOP_TOOL_IDS,
} as const;

function parseBaseVersion(raw: unknown): number | null {
    if (typeof raw === "number" && Number.isInteger(raw) && raw >= 0) return raw;
    if (typeof raw !== "string") return null;
    const match = /^\s*(\d+)(?:\s*[·.:]\s*[0-9a-f]{4,})?\s*$/u.exec(raw);
    return match === null ? null : Number(match[1]);
}

function parseRelativeAt(raw: unknown): RelativeAt | string | undefined {
    if (raw === undefined || raw === null) return undefined;
    if (typeof raw !== "object") return "order 必须是 {before: 拍 id}、{after: 拍 id} 或 {edge: \"start\" | \"end\"}。";
    const record = raw as {before?: unknown; after?: unknown; edge?: unknown};
    if (typeof record.before === "string" && record.before !== "") return {before: record.before};
    if (typeof record.after === "string" && record.after !== "") return {after: record.after};
    if (record.edge === "start" || record.edge === "end") return {edge: record.edge};
    return "order 必须是 {before: 拍 id}、{after: 拍 id} 或 {edge: \"start\" | \"end\"}。";
}

const isStoryTellingDraft = (telling: TellingDraft): boolean =>
    telling.edge === undefined && (telling.source === "chapter" || telling.source === "outline");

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
        ...(truncated ? {reason: "budget-truncated", note: `值变化共 ${String(impact.values.length)} 处，已截断摘要。`} : {}),
    };
}

function resolveRequestId(raw: unknown, sessionId: string, invocation: string): string {
    return typeof raw === "string" && raw.trim() !== "" ? raw.trim() : `agent:${sessionId}:${invocation}`;
}

async function publishOrPreview(
    world: WorldCall,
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
        const previewed = await world("preview", {request});
        if (!previewed.ok) return failureResult(previewed.failure);
        const ids = normalizeIds(previewed.value.ids);
        return {
            text: `预览成功（未发布）：${String(input.puts.length)} 项写入。`,
            details: json({
                version: String(input.baseVersion),
                requestId: input.requestId,
                preview: true,
                ids,
                impact: summarizeImpact(previewed.value.revision),
            }),
        };
    }
    const published = await world("publish", {request});
    if (!published.ok) return failureResult(published.failure, input.requestId);
    const stored = await world("revision", {id: published.value.revision});
    const status = await world("status", {});
    const version = status.ok ? stampText(published.value.version, status.value.inputDigest) : String(published.value.version);
    const ids = normalizeIds(published.value.ids);
    const impact = stored.ok ? summarizeImpact(stored.value.revision) : summarizeImpact(null, stored.failure.code);
    return {
        text: `已写入：修订 ${published.value.revision}，版本 ${version}${published.value.repeated ? "（重复请求）" : ""}。`,
        details: json({
            revision: published.value.revision,
            version,
            requestId: input.requestId,
            ...(published.value.repeated ? {repeated: true} : {}),
            ids,
            impact,
        }),
    };
}

function normalizeIds(raw: Readonly<Record<string, string>>): Record<string, string> {
    const out: Record<string, string> = {};
    for (const [key, id] of Object.entries(raw)) out[key.startsWith("tmp:") ? key.slice(4) : key] = id;
    return out;
}

function cloneEntry(raw: unknown): Entry {
    return JSON.parse(JSON.stringify(raw)) as Entry;
}

function cloneChange(raw: unknown): StoryChangeDraft {
    const stored = JSON.parse(JSON.stringify(raw)) as StoryChange & Record<string, unknown>;
    return stored as unknown as StoryChangeDraft;
}

function refKey(raw: string): string {
    return raw.startsWith("tmp:") ? raw : `tmp:${raw}`;
}

/* ---------- Schema 与工具声明 ---------- */

const ImpactSummary = Type.Object({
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
    ids: Type.Record(Type.String(), Type.String()),
    impact: ImpactSummary,
}, {additionalProperties: false});

const ForeshadowingArgs = Type.Object({
    at: At,
    mode: Mode,
    segment: Type.Optional(Type.Union([Type.Literal("unpaid"), Type.Literal("silent"), Type.Literal("unplanned"), Type.Literal("dropped"), Type.Literal("all")])),
    cursor: Type.Optional(Type.String()),
    limit: Type.Optional(Type.Integer({minimum: 1, maximum: 200})),
    project: BookParameter,
}, {additionalProperties: false});

const SecretsArgs = Type.Object({
    at: At,
    mode: Mode,
    point: Type.Optional(Type.String({description: "查单个知识点谁知道（id 或名字）"})),
    person: Type.Optional(Type.String({description: "查单个人物知道什么（id 或名字）"})),
    segment: Type.Optional(Type.Union([Type.Literal("all"), Type.Literal("readerOnly"), Type.Literal("readerUnaware"), Type.Literal("noPlan")])),
    people: Type.Optional(Type.Array(Type.String(), {maxItems: 12})),
    cursor: Type.Optional(Type.String()),
    limit: Type.Optional(Type.Integer({minimum: 1, maximum: 200})),
    project: BookParameter,
}, {additionalProperties: false});

const GoalsArgs = Type.Object({
    at: At,
    mode: Mode,
    holder: Type.Optional(Type.String({description: "只查这个人物或组织的目标（id 或名字）"})),
    finished: Type.Optional(Type.Boolean({description: "是否包含达成与放弃的目标"})),
    cursor: Type.Optional(Type.String()),
    limit: Type.Optional(Type.Integer({minimum: 1, maximum: 200})),
    project: BookParameter,
}, {additionalProperties: false});

const WriteBatchArgs = (opsDesc: string) => Type.Object({
    title: Type.String({minLength: 1, maxLength: 60}),
    why: Type.Optional(Type.String()),
    version: Type.Union([Type.String(), Type.Integer()], {description: "世界版本号或 version:digest 串"}),
    requestId: Type.Optional(Type.String({minLength: 1, description: "可选幂等请求 id，重试可安全查结局"})),
    preview: Type.Optional(Type.Boolean()),
    ops: Type.Array(Type.Object({op: Type.String()}, {additionalProperties: true}), {minItems: 1, maxItems: OPS_MAX, description: opsDesc}),
    project: BookParameter,
}, {additionalProperties: false});

const foreshadowingDecl = plotObjectTool(
    PLOT_OBJECT_TOOL_IDS.foreshadowing,
    "foreshadowing",
    "读伏笔账本：阶段、久没提、下一步、严格未来口径 unplanned、节点带（已写与待写讲述节点）、敏感物件与一般关联设定（相关）。",
    "read",
    ForeshadowingArgs,
    AnyRecord,
    READ_CODES,
    true,
);
const secretsDecl = plotObjectTool(
    PLOT_OBJECT_TOOL_IDS.secrets,
    "secrets",
    "读谁知道什么与有效知情：传 point 查单条秘密，传 person 查单个人物，否则返回保密表矩阵分页。",
    "read",
    SecretsArgs,
    AnyRecord,
    READ_CODES,
    true,
);
const goalsDecl = plotObjectTool(
    PLOT_OBJECT_TOOL_IDS.goals,
    "goals",
    "读人物目标表（含隐藏在条目树外的目标、对称冲突、前提知识点、premiseChanged 诊断与关系里的态度摘要）。",
    "read",
    GoalsArgs,
    AnyRecord,
    READ_CODES,
    true,
);
const writeGoalDecl = plotObjectTool(
    PLOT_OBJECT_TOOL_IDS.writeGoal,
    "writeGoal",
    "原子批写人物目标（op: create / update / delete / setStatus；支持 holder、name、状态、轻重、层次、为什么、基于、冲突、后继、隐秘，可指定拍 id（change）或章节推进状态）。",
    "write",
    WriteBatchArgs("goal 操作列表：create | update | delete | setStatus"),
    WriteReturns,
    WRITE_CODES,
    true,
);
const writeForeshadowDecl = plotObjectTool(
    PLOT_OBJECT_TOOL_IDS.writeForeshadow,
    "writeForeshadow",
    "原子批写伏笔与节点（op: create / update / addNode / updateNode / removeNode；区分敏感 物件 与一般关联 相关；节点挂在指定拍的讲述上，给了章而在该章无讲述时同批补细纲讲述）。",
    "write",
    WriteBatchArgs("foreshadow 操作列表：create | update | addNode | updateNode | removeNode"),
    WriteReturns,
    WRITE_CODES,
    true,
);
const writeSecretDecl = plotObjectTool(
    PLOT_OBJECT_TOOL_IDS.writeSecret,
    "writeSecret",
    "原子批写秘密/知识点与知情（op: createPoint / updatePoint / setKnowing / addReveal / addPresentLearns；人物缺 know 模块时自动原子启用；揭示挂在指定拍的讲述上，给了章无讲述时同批补细纲讲述）。",
    "write",
    WriteBatchArgs("secret 操作列表：createPoint | updatePoint | setKnowing | addReveal | addPresentLearns"),
    WriteReturns,
    WRITE_CODES,
    true,
);

export const PLOT_OBJECT_CONTRIBUTIONS = [
    foreshadowingDecl.contribution,
    secretsDecl.contribution,
    goalsDecl.contribution,
    writeGoalDecl.contribution,
    writeForeshadowDecl.contribution,
    writeSecretDecl.contribution,
    ...LOOP_CONTRIBUTIONS,
] as const;

export const PLOT_OBJECT_ACTIVATION = [
    foreshadowingDecl.activationEvent,
    secretsDecl.activationEvent,
    goalsDecl.activationEvent,
    writeGoalDecl.activationEvent,
    writeForeshadowDecl.activationEvent,
    writeSecretDecl.activationEvent,
    ...LOOP_ACTIVATION,
] as const;

/* ---------- 读方法实现 ---------- */

function foreshadowingMethod(services: PlotAgentServices): AgentToolImplementation {
    return makeMethod(services, "read", async (world, author, args) => {
        const chapters = await world("chapters", {});
        if (!chapters.ok) return failureResult(chapters.failure);
        const position = parseAt(args.at, chapters.value.items);
        if (typeof position === "string") return failed("bad-position", position);
        const read = await author("ledger", {
            ...(position === undefined ? {} : {position}),
            ...(args.mode === "actual" || args.mode === "planned" ? {mode: args.mode} : {}),
            ...(typeof args.segment === "string" ? {segment: args.segment as PlotAuthorInput<"ledger">["segment"]} : {}),
            ...(typeof args.cursor === "string" ? {cursor: args.cursor} : {}),
            ...(typeof args.limit === "number" ? {limit: args.limit} : {}),
        });
        if (!read.ok) return failureResult(read.failure);
        const value = read.value;
        const version = stampText(Number(value.version), typeof value.inputDigest === "string" ? value.inputDigest : undefined);
        const items = Array.isArray(value.items) ? value.items : [];
        return {text: `伏笔账本：${String(items.length)} 条｜版本：${version}`, details: json({...value, version})};
    });
}

function secretsMethod(services: PlotAgentServices): AgentToolImplementation {
    return makeMethod(services, "read", async (world, author, args) => {
        const chapters = await world("chapters", {});
        if (!chapters.ok) return failureResult(chapters.failure);
        const position = parseAt(args.at, chapters.value.items);
        if (typeof position === "string") return failed("bad-position", position);
        const lookupPos = position ?? latestPosition(chapters.value.items);
        const mode = args.mode === "actual" || args.mode === "planned" ? args.mode : undefined;
        if (typeof args.point === "string") {
            const resolved = await resolveEntryId(world, args.point, lookupPos, new Map(), [ENTRY_TYPES.point]);
            if ("error" in resolved) return failed("not-found", resolved.error);
            const read = await author("point", {point: resolved.id, ...(position === undefined ? {} : {position}), ...(mode === undefined ? {} : {mode})});
            if (!read.ok) return failureResult(read.failure);
            const version = stampText(Number(read.value.version), typeof read.value.inputDigest === "string" ? read.value.inputDigest : undefined);
            return {text: `秘密 ${resolved.id} 知情详情｜版本：${version}`, details: json({...read.value, version})};
        }
        if (typeof args.person === "string") {
            const resolved = await resolveEntryId(world, args.person, lookupPos, new Map(), [ENTRY_TYPES.person, ENTRY_TYPES.organization]);
            if ("error" in resolved) return failed("not-found", resolved.error);
            const read = await author("person", {person: resolved.id, ...(position === undefined ? {} : {position}), ...(mode === undefined ? {} : {mode})});
            if (!read.ok) return failureResult(read.failure);
            const version = stampText(Number(read.value.version), typeof read.value.inputDigest === "string" ? read.value.inputDigest : undefined);
            return {text: `人物 ${resolved.id} 知情｜版本：${version}`, details: json({...read.value, version})};
        }
        let people: string[] | undefined;
        if (Array.isArray(args.people)) {
            people = [];
            for (const raw of args.people) {
                if (typeof raw !== "string") return failed("bad-edit", "people 元素必须是条目 id 或名字。");
                const resolved = await resolveEntryId(world, raw, lookupPos, new Map(), [ENTRY_TYPES.person, ENTRY_TYPES.organization]);
                if ("error" in resolved) return failed("not-found", resolved.error);
                people.push(resolved.id);
            }
        }
        const read = await author("secrets", {
            ...(position === undefined ? {} : {position}),
            ...(mode === undefined ? {} : {mode}),
            ...(typeof args.segment === "string" ? {segment: args.segment as PlotAuthorInput<"secrets">["segment"]} : {}),
            ...(people === undefined ? {} : {people}),
            ...(typeof args.cursor === "string" ? {cursor: args.cursor} : {}),
            ...(typeof args.limit === "number" ? {limit: args.limit} : {}),
        });
        if (!read.ok) return failureResult(read.failure);
        const version = stampText(Number(read.value.version), typeof read.value.inputDigest === "string" ? read.value.inputDigest : undefined);
        const items = Array.isArray(read.value.items) ? read.value.items : [];
        return {text: `保密表：${String(items.length)} 条｜版本：${version}`, details: json({...read.value, version})};
    });
}

function goalsMethod(services: PlotAgentServices): AgentToolImplementation {
    return makeMethod(services, "read", async (world, author, args) => {
        const chapters = await world("chapters", {});
        if (!chapters.ok) return failureResult(chapters.failure);
        const position = parseAt(args.at, chapters.value.items);
        if (typeof position === "string") return failed("bad-position", position);
        const lookupPos = position ?? latestPosition(chapters.value.items);
        let holder: string | undefined;
        if (typeof args.holder === "string") {
            const resolved = await resolveEntryId(world, args.holder, lookupPos, new Map(), [ENTRY_TYPES.person, ENTRY_TYPES.organization]);
            if ("error" in resolved) return failed("not-found", resolved.error);
            holder = resolved.id;
        }
        const read = await author("goals", {
            ...(position === undefined ? {} : {position}),
            ...(args.mode === "actual" || args.mode === "planned" ? {mode: args.mode} : {}),
            ...(holder === undefined ? {} : {holder}),
            ...(typeof args.finished === "boolean" ? {finished: args.finished} : {}),
            ...(typeof args.cursor === "string" ? {cursor: args.cursor} : {}),
            ...(typeof args.limit === "number" ? {limit: args.limit} : {}),
        });
        if (!read.ok) return failureResult(read.failure);
        const version = stampText(Number(read.value.version), typeof read.value.inputDigest === "string" ? read.value.inputDigest : undefined);
        const items = Array.isArray(read.value.items) ? read.value.items : [];
        return {text: `目标表：${String(items.length)} 位持有者｜版本：${version}`, details: json({...read.value, version})};
    });
}

/* ---------- 写方法实现 ---------- */

async function resolveRefList(
    world: WorldCall,
    raw: unknown,
    position: ReadPosition,
    keys: ReadonlyMap<string, string>,
    expectedKinds?: readonly string[],
    extraKey?: string,
): Promise<{readonly items: Record<string, unknown>[]} | {readonly error: string}> {
    if (!Array.isArray(raw)) return {error: "引用列表必须是数组。"};
    const items: Record<string, unknown>[] = [];
    for (const entry of raw) {
        if (typeof entry === "string") {
            const resolved = await resolveEntryId(world, entry, position, keys, expectedKinds);
            if ("error" in resolved) return resolved;
            items.push({id: resolved.id});
        } else if (entry !== null && typeof entry === "object" && typeof (entry as {id?: unknown}).id === "string") {
            const rec = entry as Record<string, unknown>;
            const resolved = await resolveEntryId(world, String(rec.id), position, keys, expectedKinds);
            if ("error" in resolved) return resolved;
            items.push({id: resolved.id, ...(extraKey !== undefined && typeof rec[extraKey] === "string" ? {[extraKey]: rec[extraKey]} : {})});
        } else {
            return {error: "引用列表项必须是条目 id/名字 或 {id, ...} 对象。"};
        }
    }
    return {items};
}

async function resolveOptionalRef(
    world: WorldCall,
    raw: unknown,
    position: ReadPosition,
    keys: ReadonlyMap<string, string>,
    expectedKinds?: readonly string[],
): Promise<{readonly value: {readonly ref: string} | null} | {readonly error: string}> {
    if (raw === null) return {value: null};
    const id = typeof raw === "string" ? raw : raw !== null && typeof raw === "object" && typeof (raw as {ref?: unknown}).ref === "string" ? (raw as {ref: string}).ref : null;
    if (id === null) return {error: "引用必须是条目 id/名字、{ref} 或 null。"};
    const resolved = await resolveEntryId(world, id, position, keys, expectedKinds);
    if ("error" in resolved) return resolved;
    return {value: {ref: resolved.id}};
}

async function loadEditableEntry(world: WorldCall, staged: Map<string, Entry>, id: string): Promise<Entry | null> {
    const cached = staged.get(id);
    if (cached !== undefined) return cached;
    const read = await world("object", {ref: {kind: "entry", id}});
    if (!read.ok || read.value.object === null) return null;
    const entry = cloneEntry(read.value.object);
    staged.set(id, entry);
    return entry;
}

async function loadEditableChange(world: WorldCall, staged: Map<string, StoryChangeDraft>, id: string): Promise<StoryChangeDraft | null> {
    const cached = staged.get(id);
    if (cached !== undefined) return cached;
    const read = await world("object", {ref: {kind: "change", id}});
    if (!read.ok || read.value.object === null) return null;
    const change = cloneChange(read.value.object);
    staged.set(id, change);
    return change;
}

/**
 * 节点与揭示只能挂在拍的故事讲述上（canon.agent-tools 输出 23f）：
 * - 给了 `change`（拍 id）：指定 `tellingId` 时挂到那条讲述；给了 `chapter` 时优先挂到同章已有故事讲述，没有时同批补一条细纲讲述；
 *   都没给时挂到该拍第一条故事讲述，若该拍无故事讲述则拒收并说明。
 * - 没给 `change` 而给了 `chapter`：同批新建一拍并挂该章细纲讲述。
 * - 都没给：拒收并说明。
 */
async function attachTellingMark(input: {
    readonly world: WorldCall;
    readonly changes: Map<string, StoryChangeDraft>;
    readonly chapters: readonly {readonly id: string; readonly index: number}[];
    readonly op: Record<string, unknown>;
    readonly item: number;
    readonly mark: Mark;
    readonly label: string;
    readonly defaultKey: string;
    readonly defaultText: string;
    readonly involves: readonly string[];
    readonly sessionId: string;
}): Promise<ToolResult | null> {
    const {world, changes, chapters, op, item, mark, label, defaultKey, defaultText, involves, sessionId} = input;
    if (typeof op.change === "string") {
        const change = await loadEditableChange(world, changes, op.change);
        if (change === null) return failed("not-found", `第 ${String(item)} 项：找不到拍 ${op.change}。`, {item});
        const told = [...change.told];
        if (typeof op.tellingId === "string") {
            const index = told.findIndex((t) => (t as {id?: string}).id === op.tellingId);
            if (index < 0) return failed("not-found", `第 ${String(item)} 项：找不到讲述 ${op.tellingId}。`, {item});
            const target = told[index]!;
            if (!isStoryTellingDraft(target)) return failed("bad-edit", `第 ${String(item)} 项：${label}不能挂在读取位置的讲述上，请选正文或细纲讲述。`, {item});
            told[index] = {...target, marks: [...(target.marks ?? []), mark]};
            changes.set(op.change, {...change, told});
            return null;
        }
        if (op.chapter !== undefined) {
            const chapter = resolveChapter(op.chapter, chapters);
            if (chapter === null) return failed("bad-position", `第 ${String(item)} 项：没有这一章：${String(op.chapter)}。`, {item});
            const index = told.findIndex((t) => isStoryTellingDraft(t) && t.chapter === chapter);
            if (index >= 0) {
                const target = told[index]!;
                told[index] = {...target, marks: [...(target.marks ?? []), mark]};
            } else {
                const anchor = typeof op.anchor === "string" && op.anchor.trim() !== "" ? op.anchor.trim() : change.text || label;
                told.push({source: "outline", chapter, anchor, marks: [mark]});
            }
            changes.set(op.change, {...change, told});
            return null;
        }
        const index = told.findIndex(isStoryTellingDraft);
        if (index < 0) {
            return failed("bad-edit", `第 ${String(item)} 项：${label}只能挂在讲述上，拍 ${op.change} 还没有故事讲述，请指定 chapter 以同批补一条细纲讲述。`, {item});
        }
        const target = told[index]!;
        told[index] = {...target, marks: [...(target.marks ?? []), mark]};
        changes.set(op.change, {...change, told});
        return null;
    }
    if (op.chapter !== undefined) {
        const chapter = resolveChapter(op.chapter, chapters);
        if (chapter === null) return failed("bad-position", `第 ${String(item)} 项：没有这一章：${String(op.chapter)}。`, {item});
        const order = parseRelativeAt(op.order);
        if (typeof order === "string") return failed("bad-position", `第 ${String(item)} 项：${order}`, {item});
        const changeKey = typeof op.changeKey === "string" && op.changeKey.trim() !== "" ? refKey(op.changeKey.trim()) : defaultKey;
        const text = typeof op.text === "string" && op.text.trim() !== "" ? op.text.trim() : typeof op.anchor === "string" && op.anchor.trim() !== "" ? op.anchor.trim() : defaultText;
        const anchor = typeof op.anchor === "string" && op.anchor.trim() !== "" ? op.anchor.trim() : text;
        const line = typeof op.line === "string" && op.line !== "" && op.line !== MAIN_LINE ? {line: op.line} : {};
        changes.set(changeKey, {
            id: changeKey,
            text,
            ...(order === undefined ? {} : {at: order}),
            ...line,
            told: [{source: "outline", chapter, anchor, marks: [mark]}],
            involves: [...involves],
            patches: [],
            status: "active",
            by: {kind: "agent", session: sessionId},
        });
        return null;
    }
    return failed("bad-edit", `第 ${String(item)} 项：${label}只能挂在讲述上，请提供拍 id（change）或章节（chapter）。`, {item});
}

function buildPuts(entries: Map<string, Entry>, changes: Map<string, StoryChangeDraft>): WriteRequest["puts"] {
    const puts: WriteRequest["puts"][number][] = [];
    for (const [id, after] of entries) puts.push({ref: {kind: "entry", id}, after});
    for (const [id, after] of changes) puts.push({ref: {kind: "change", id}, after});
    return puts;
}

async function nextOrderUnder(world: WorldCall, parent: string | null, counters: Map<string, number>): Promise<number> {
    const key = parent ?? "__root__";
    const cached = counters.get(key);
    if (cached !== undefined) {
        counters.set(key, cached + 1);
        return cached + 1;
    }
    const read = await world("tree", {parent, limit: 200});
    let max = 0;
    if (read.ok) {
        for (const item of read.value.items) {
            const ord = (item as {order?: unknown}).order;
            if (typeof ord === "number" && ord > max) max = ord;
        }
        max = Math.max(max, read.value.items.length);
    }
    const next = max + 1;
    counters.set(key, next);
    return next;
}

function prepareWrite(args: Readonly<Record<string, unknown>>, sessionId: string, invocation: string) {
    const baseVersion = parseBaseVersion(args.version);
    if (baseVersion === null) return failed("bad-version", "version 必须是世界版本号或 version:digest 串。");
    const ops = Array.isArray(args.ops) ? (args.ops as Array<Record<string, unknown>>) : [];
    if (ops.length === 0) return failed("no-edits", "ops 不能为空。");
    if (ops.length > OPS_MAX) return failed("too-large", `一次最多 ${String(OPS_MAX)} 项操作。`);
    const title = typeof args.title === "string" && args.title.trim() !== "" ? args.title.trim().slice(0, 60) : "Agent 编排剧情";
    return {
        baseVersion,
        ops,
        title,
        ...(typeof args.why === "string" ? {why: args.why} : {}),
        requestId: resolveRequestId(args.requestId, sessionId, invocation),
        preview: args.preview === true,
    };
}

function writeGoalMethod(services: PlotAgentServices): AgentToolImplementation {
    return makeMethod(services, "write", async (world, _author, args, session, invocation) => {
        const prepared = prepareWrite(args, session.sessionId, invocation);
        if ("text" in prepared) return prepared;
        const chapters = await world("chapters", {});
        if (!chapters.ok) return failureResult(chapters.failure);
        const pos = latestPosition(chapters.value.items);
        const entries = new Map<string, Entry>();
        const changes = new Map<string, StoryChangeDraft>();
        const keys = new Map<string, string>();
        const orders = new Map<string, number>();

        // 先登记本批 create 的 key，允许同批目标互引冲突/后继。
        for (let i = 0; i < prepared.ops.length; i += 1) {
            const op = prepared.ops[i]!;
            if (op.op === "create") {
                const rawKey = typeof op.key === "string" && op.key.trim() !== "" ? op.key.trim() : `g${String(i + 1)}`;
                keys.set(rawKey.startsWith("tmp:") ? rawKey.slice(4) : rawKey, refKey(rawKey));
            }
        }

        const applyGoalFields = async (fields: Record<string, unknown>, op: Record<string, unknown>): Promise<string | null> => {
            if (typeof op.状态 === "string") fields.状态 = op.状态;
            if (typeof op.轻重 === "string") fields.轻重 = op.轻重;
            if (typeof op.层次 === "string") fields.层次 = op.层次;
            if (op.为什么 === null || typeof op.为什么 === "string") fields.为什么 = op.为什么;
            if (op.基于 !== undefined) {
                const list = await resolveRefList(world, op.基于, pos, keys, [ENTRY_TYPES.point]);
                if ("error" in list) return list.error;
                fields.基于 = list.items;
            }
            if (op.冲突 !== undefined) {
                const list = await resolveRefList(world, op.冲突, pos, keys, [ENTRY_TYPES.goal]);
                if ("error" in list) return list.error;
                fields.冲突 = list.items;
            }
            if (op.后继 !== undefined) {
                const ref = await resolveOptionalRef(world, op.后继, pos, keys, [ENTRY_TYPES.goal]);
                if ("error" in ref) return ref.error;
                fields.后继 = ref.value;
            }
            if (op.隐秘 !== undefined) {
                const ref = await resolveOptionalRef(world, op.隐秘, pos, keys, [ENTRY_TYPES.point]);
                if ("error" in ref) return ref.error;
                fields.隐秘 = ref.value;
            }
            return null;
        };

        for (let i = 0; i < prepared.ops.length; i += 1) {
            const op = prepared.ops[i]!;
            const item = i + 1;
            if (op.op === "create") {
                if (typeof op.holder !== "string" || typeof op.name !== "string" || op.name.trim() === "") {
                    return failed("bad-edit", `第 ${String(item)} 项 create 需要 holder 与非空 name。`, {item});
                }
                const holder = await resolveEntryId(world, op.holder, pos, keys, [ENTRY_TYPES.person, ENTRY_TYPES.organization]);
                if ("error" in holder) return failed("not-found", `第 ${String(item)} 项：${holder.error}`, {item});
                const rawKey = typeof op.key === "string" && op.key.trim() !== "" ? op.key.trim() : `g${String(i + 1)}`;
                const id = refKey(rawKey);
                const fields: Record<string, unknown> = {状态: "active", 轻重: "major", 层次: "want", 为什么: null, 基于: [], 冲突: [], 后继: null, 隐秘: null};
                const err = await applyGoalFields(fields, op);
                if (err !== null) return failed("bad-edit", `第 ${String(item)} 项：${err}`, {item});
                const order = await nextOrderUnder(world, holder.id, orders);
                entries.set(id, {
                    id,
                    type: ENTRY_TYPES.goal,
                    parent: holder.id,
                    folder: "目标",
                    order,
                    init: {
                        name: op.name.trim(),
                        aliases: [],
                        summary: typeof op.summary === "string" ? op.summary : "",
                        text: [],
                        data: {goal: {type: COMPONENT_IDS.goal, version: 1, enabled: true, fields}},
                    },
                });
            } else if (op.op === "update") {
                if (typeof op.id !== "string") return failed("bad-edit", `第 ${String(item)} 项 update 需要 id。`, {item});
                const target = await resolveEntryId(world, op.id, pos, keys, [ENTRY_TYPES.goal]);
                if ("error" in target) return failed("not-found", `第 ${String(item)} 项：${target.error}`, {item});
                const entry = await loadEditableEntry(world, entries, target.id);
                if (entry === null) return failed("not-found", `第 ${String(item)} 项：找不到目标 ${target.id}。`, {item});
                const next = cloneEntry(entry);
                if (typeof op.name === "string" && op.name.trim() !== "") next.init = {...next.init, name: op.name.trim()};
                if (typeof op.summary === "string") next.init = {...next.init, summary: op.summary};
                const data = {...next.init.data};
                const existing = data.goal ?? {type: COMPONENT_IDS.goal, version: 1, enabled: true, fields: {状态: "active", 轻重: "major", 层次: "want", 为什么: null, 基于: [], 冲突: [], 后继: null, 隐秘: null}};
                const fields = {...existing.fields};
                const err = await applyGoalFields(fields, op);
                if (err !== null) return failed("bad-edit", `第 ${String(item)} 项：${err}`, {item});
                data.goal = {...existing, enabled: true, fields};
                next.init = {...next.init, data};
                entries.set(target.id, next);
            } else if (op.op === "delete") {
                if (typeof op.id !== "string") return failed("bad-edit", `第 ${String(item)} 项 delete 需要 id。`, {item});
                const target = await resolveEntryId(world, op.id, pos, keys, [ENTRY_TYPES.goal]);
                if ("error" in target) return failed("not-found", `第 ${String(item)} 项：${target.error}`, {item});
                const entry = await loadEditableEntry(world, entries, target.id);
                if (entry === null) return failed("not-found", `第 ${String(item)} 项：找不到目标 ${target.id}。`, {item});
                entries.set(target.id, {...entry, deleted: true});
            } else if (op.op === "setStatus") {
                if (typeof op.id !== "string" || typeof op.状态 !== "string") return failed("bad-edit", `第 ${String(item)} 项 setStatus 需要 id 与 状态。`, {item});
                const target = await resolveEntryId(world, op.id, pos, keys, [ENTRY_TYPES.goal]);
                if ("error" in target) return failed("not-found", `第 ${String(item)} 项：${target.error}`, {item});
                if (typeof op.change === "string") {
                    const change = await loadEditableChange(world, changes, op.change);
                    if (change === null) return failed("not-found", `第 ${String(item)} 项：找不到拍 ${op.change}。`, {item});
                    changes.set(op.change, {...change, patches: [...change.patches, {op: "set", at: {entry: target.id, path: "goal.状态"}, value: op.状态}]});
                } else if (op.chapter !== undefined || op.order !== undefined) {
                    const chapter = op.chapter === undefined ? null : resolveChapter(op.chapter, chapters.value.items);
                    if (op.chapter !== undefined && chapter === null) return failed("bad-position", `第 ${String(item)} 项：没有这一章：${String(op.chapter)}。`, {item});
                    const order = parseRelativeAt(op.order);
                    if (typeof order === "string") return failed("bad-position", `第 ${String(item)} 项：${order}`, {item});
                    const changeId = typeof op.changeKey === "string" && op.changeKey.trim() !== "" ? refKey(op.changeKey.trim()) : `tmp:goal-status-${String(item)}`;
                    const entry = await loadEditableEntry(world, entries, target.id);
                    const holderId = typeof entry?.parent === "string" ? entry.parent : undefined;
                    const text = typeof op.text === "string" && op.text.trim() !== "" ? op.text.trim() : `目标状态变更为 ${op.状态}`;
                    const line = typeof op.line === "string" && op.line !== "" && op.line !== MAIN_LINE ? {line: op.line} : {};
                    changes.set(changeId, {
                        id: changeId,
                        ...(op.booked === true ? {booked: true as const} : {}),
                        text,
                        ...(order === undefined ? {} : {at: order}),
                        ...line,
                        told: chapter === null ? [] : [{source: "outline", chapter, anchor: typeof op.anchor === "string" && op.anchor.trim() !== "" ? op.anchor.trim() : text}],
                        involves: [target.id, ...(holderId === undefined ? [] : [holderId])],
                        ...(holderId === undefined ? {} : {cast: [{who: holderId, role: "present"}]}),
                        patches: [{op: "set", at: {entry: target.id, path: "goal.状态"}, value: op.状态}],
                        status: "active",
                        by: {kind: "agent", session: session.sessionId},
                    });
                } else {
                    const entry = await loadEditableEntry(world, entries, target.id);
                    if (entry === null) return failed("not-found", `第 ${String(item)} 项：找不到目标 ${target.id}。`, {item});
                    const next = cloneEntry(entry);
                    const existing = next.init.data.goal ?? {type: COMPONENT_IDS.goal, version: 1, enabled: true, fields: {}};
                    next.init = {...next.init, data: {...next.init.data, goal: {...existing, enabled: true, fields: {...existing.fields, 状态: op.状态}}}};
                    entries.set(target.id, next);
                }
            } else {
                return failed("bad-edit", `第 ${String(item)} 项：不支持的 op "${String(op.op)}"（支持 create / update / delete / setStatus）。`, {item});
            }
        }

        return publishOrPreview(world, {...prepared, sessionId: session.sessionId, puts: buildPuts(entries, changes)});
    });
}

function writeForeshadowMethod(services: PlotAgentServices): AgentToolImplementation {
    return makeMethod(services, "write", async (world, _author, args, session, invocation) => {
        const prepared = prepareWrite(args, session.sessionId, invocation);
        if ("text" in prepared) return prepared;
        const chapters = await world("chapters", {});
        if (!chapters.ok) return failureResult(chapters.failure);
        const pos = latestPosition(chapters.value.items);
        const entries = new Map<string, Entry>();
        const changes = new Map<string, StoryChangeDraft>();
        const keys = new Map<string, string>();
        const orders = new Map<string, number>();

        for (let i = 0; i < prepared.ops.length; i += 1) {
            const op = prepared.ops[i]!;
            if (op.op === "create") {
                const rawKey = typeof op.key === "string" && op.key.trim() !== "" ? op.key.trim() : `fs${String(i + 1)}`;
                keys.set(rawKey.startsWith("tmp:") ? rawKey.slice(4) : rawKey, refKey(rawKey));
            }
        }

        const applyFsFields = async (fields: Record<string, unknown>, op: Record<string, unknown>): Promise<string | null> => {
            if (typeof op.种类 === "string") fields.种类 = op.种类;
            if (typeof op.重要程度 === "string") fields.重要程度 = op.重要程度;
            if (typeof op.意图 === "string") fields.意图 = op.意图;
            if (op.参考间隔 === null || (typeof op.参考间隔 === "number" && Number.isInteger(op.参考间隔) && op.参考间隔 >= 1)) fields.参考间隔 = op.参考间隔;
            if (op.答案 !== undefined) {
                const ref = await resolveOptionalRef(world, op.答案, pos, keys, [ENTRY_TYPES.point]);
                if ("error" in ref) return ref.error;
                fields.答案 = ref.value;
            }
            if (op.物件 !== undefined) {
                const list = await resolveRefList(world, op.物件, pos, keys);
                if ("error" in list) return list.error;
                fields.物件 = list.items;
            }
            if (op.相关 !== undefined) {
                const list = await resolveRefList(world, op.相关, pos, keys, undefined, "说明");
                if ("error" in list) return list.error;
                fields.相关 = list.items;
            }
            return null;
        };

        for (let i = 0; i < prepared.ops.length; i += 1) {
            const op = prepared.ops[i]!;
            const item = i + 1;
            if (op.op === "create") {
                if (typeof op.name !== "string" || op.name.trim() === "") return failed("bad-edit", `第 ${String(item)} 项 create 需要非空 name。`, {item});
                const rawKey = typeof op.key === "string" && op.key.trim() !== "" ? op.key.trim() : `fs${String(i + 1)}`;
                const id = refKey(rawKey);
                const fields: Record<string, unknown> = {种类: "setupPayoff", 重要程度: "side", 意图: "active", 答案: null, 物件: [], 相关: [], 参考间隔: null};
                const err = await applyFsFields(fields, op);
                if (err !== null) return failed("bad-edit", `第 ${String(item)} 项：${err}`, {item});
                const order = await nextOrderUnder(world, null, orders);
                entries.set(id, {
                    id,
                    type: ENTRY_TYPES.foreshadow,
                    parent: null,
                    folder: "伏笔",
                    order,
                    init: {
                        name: op.name.trim(),
                        aliases: [],
                        summary: typeof op.summary === "string" ? op.summary : "",
                        text: [],
                        data: {fs: {type: COMPONENT_IDS.foreshadow, version: 1, enabled: true, fields}},
                    },
                });
            } else if (op.op === "update") {
                if (typeof op.id !== "string") return failed("bad-edit", `第 ${String(item)} 项 update 需要 id。`, {item});
                const target = await resolveEntryId(world, op.id, pos, keys, [ENTRY_TYPES.foreshadow]);
                if ("error" in target) return failed("not-found", `第 ${String(item)} 项：${target.error}`, {item});
                const entry = await loadEditableEntry(world, entries, target.id);
                if (entry === null) return failed("not-found", `第 ${String(item)} 项：找不到伏笔 ${target.id}。`, {item});
                const next = cloneEntry(entry);
                if (typeof op.name === "string" && op.name.trim() !== "") next.init = {...next.init, name: op.name.trim()};
                if (typeof op.summary === "string") next.init = {...next.init, summary: op.summary};
                const existing = next.init.data.fs ?? {type: COMPONENT_IDS.foreshadow, version: 1, enabled: true, fields: {种类: "setupPayoff", 重要程度: "side", 意图: "active", 答案: null, 物件: [], 相关: [], 参考间隔: null}};
                const fields = {...existing.fields};
                const err = await applyFsFields(fields, op);
                if (err !== null) return failed("bad-edit", `第 ${String(item)} 项：${err}`, {item});
                next.init = {...next.init, data: {...next.init.data, fs: {...existing, enabled: true, fields}}};
                entries.set(target.id, next);
            } else if (op.op === "addNode") {
                if (typeof op.foreshadow !== "string" || typeof op.role !== "string") {
                    return failed("bad-edit", `第 ${String(item)} 项 addNode 需要 foreshadow 与 role。`, {item});
                }
                const fs = await resolveEntryId(world, op.foreshadow, pos, keys, [ENTRY_TYPES.foreshadow]);
                if ("error" in fs) return failed("not-found", `第 ${String(item)} 项：${fs.error}`, {item});
                const mark: Mark = {kind: MARK_IDS.node, version: 1, foreshadow: fs.id, role: op.role, ...(typeof op.note === "string" && op.note !== "" ? {note: op.note} : {})};
                const attached = await attachTellingMark({
                    world,
                    changes,
                    chapters: chapters.value.items,
                    op,
                    item,
                    mark,
                    label: "伏笔节点",
                    defaultKey: `tmp:fs-node-${String(item)}`,
                    defaultText: `伏笔节点（${op.role}）`,
                    involves: [fs.id],
                    sessionId: session.sessionId,
                });
                if (attached !== null) return attached;
            } else if (op.op === "updateNode" || op.op === "removeNode") {
                const ownerId = typeof op.ownerId === "string" ? op.ownerId : typeof op.change === "string" ? op.change : null;
                if (ownerId === null || typeof op.tellingId !== "string" || typeof op.markIndex !== "number") {
                    return failed("bad-edit", `第 ${String(item)} 项 ${op.op} 需要 ownerId（或 change）、tellingId 与 markIndex。`, {item});
                }
                const change = await loadEditableChange(world, changes, ownerId);
                if (change === null) return failed("not-found", `第 ${String(item)} 项：找不到拍 ${ownerId}。`, {item});
                const told = [...change.told];
                const tIndex = told.findIndex((t) => (t as {id?: string}).id === op.tellingId);
                if (tIndex < 0) return failed("not-found", `第 ${String(item)} 项：找不到讲述 ${op.tellingId}。`, {item});
                const target = told[tIndex]!;
                const marks = [...(target.marks ?? [])];
                if (op.markIndex < 0 || op.markIndex >= marks.length) return failed("not-found", `第 ${String(item)} 项：markIndex ${String(op.markIndex)} 越界。`, {item});
                if (op.op === "removeNode") {
                    marks.splice(op.markIndex, 1);
                } else {
                    const prev = marks[op.markIndex]!;
                    const updated: Mark = {
                        ...prev,
                        ...(typeof op.role === "string" ? {role: op.role} : {}),
                        ...(op.note === null ? {} : typeof op.note === "string" ? {note: op.note} : {}),
                    };
                    if (op.note === null) delete (updated as Record<string, unknown>).note;
                    marks[op.markIndex] = updated;
                }
                told[tIndex] = {...target, marks};
                changes.set(ownerId, {...change, told});
            } else {
                return failed("bad-edit", `第 ${String(item)} 项：不支持的 op "${String(op.op)}"。`, {item});
            }
        }

        return publishOrPreview(world, {...prepared, sessionId: session.sessionId, puts: buildPuts(entries, changes)});
    });
}

function writeSecretMethod(services: PlotAgentServices): AgentToolImplementation {
    return makeMethod(services, "write", async (world, _author, args, session, invocation) => {
        const prepared = prepareWrite(args, session.sessionId, invocation);
        if ("text" in prepared) return prepared;
        const chapters = await world("chapters", {});
        if (!chapters.ok) return failureResult(chapters.failure);
        const pos = latestPosition(chapters.value.items);
        const entries = new Map<string, Entry>();
        const changes = new Map<string, StoryChangeDraft>();
        const keys = new Map<string, string>();
        const orders = new Map<string, number>();

        for (let i = 0; i < prepared.ops.length; i += 1) {
            const op = prepared.ops[i]!;
            if (op.op === "createPoint") {
                const rawKey = typeof op.key === "string" && op.key.trim() !== "" ? op.key.trim() : `pt${String(i + 1)}`;
                keys.set(rawKey.startsWith("tmp:") ? rawKey.slice(4) : rawKey, refKey(rawKey));
            }
        }

        const applyPointFields = async (fields: Record<string, unknown>, op: Record<string, unknown>): Promise<string | null> => {
            if (typeof op.保密 === "string") fields.保密 = op.保密;
            if (op.规则 === null || typeof op.规则 === "string") fields.规则 = op.规则;
            if (op.表现 === null || typeof op.表现 === "string") fields.表现 = op.表现;
            if (op.读者问题 === null || typeof op.读者问题 === "string") fields.读者问题 = op.读者问题;
            if (op.揭穿 !== undefined) {
                const ref = await resolveOptionalRef(world, op.揭穿, pos, keys);
                if ("error" in ref) return ref.error;
                fields.揭穿 = ref.value;
            }
            return null;
        };

        for (let i = 0; i < prepared.ops.length; i += 1) {
            const op = prepared.ops[i]!;
            const item = i + 1;
            if (op.op === "createPoint") {
                if (typeof op.name !== "string" || op.name.trim() === "") return failed("bad-edit", `第 ${String(item)} 项 createPoint 需要非空 name。`, {item});
                let parent: string | null = null;
                if (typeof op.subject === "string" && op.subject !== "") {
                    const resolved = await resolveEntryId(world, op.subject, pos, keys);
                    if ("error" in resolved) return failed("not-found", `第 ${String(item)} 项：${resolved.error}`, {item});
                    parent = resolved.id;
                }
                const rawKey = typeof op.key === "string" && op.key.trim() !== "" ? op.key.trim() : `pt${String(i + 1)}`;
                const id = refKey(rawKey);
                const fields: Record<string, unknown> = {保密: "secret", 规则: null, 表现: null, 揭穿: null, 读者问题: null};
                const err = await applyPointFields(fields, op);
                if (err !== null) return failed("bad-edit", `第 ${String(item)} 项：${err}`, {item});
                const order = await nextOrderUnder(world, parent, orders);
                entries.set(id, {
                    id,
                    type: ENTRY_TYPES.point,
                    parent,
                    folder: "秘密",
                    order,
                    init: {
                        name: op.name.trim(),
                        aliases: [],
                        summary: typeof op.summary === "string" ? op.summary : "",
                        text: [],
                        data: {point: {type: COMPONENT_IDS.point, version: 1, enabled: true, fields}},
                    },
                });
            } else if (op.op === "updatePoint") {
                if (typeof op.id !== "string") return failed("bad-edit", `第 ${String(item)} 项 updatePoint 需要 id。`, {item});
                const target = await resolveEntryId(world, op.id, pos, keys, [ENTRY_TYPES.point]);
                if ("error" in target) return failed("not-found", `第 ${String(item)} 项：${target.error}`, {item});
                const entry = await loadEditableEntry(world, entries, target.id);
                if (entry === null) return failed("not-found", `第 ${String(item)} 项：找不到知识点 ${target.id}。`, {item});
                const next = cloneEntry(entry);
                if (typeof op.name === "string" && op.name.trim() !== "") next.init = {...next.init, name: op.name.trim()};
                if (typeof op.summary === "string") next.init = {...next.init, summary: op.summary};
                const existing = next.init.data.point ?? {type: COMPONENT_IDS.point, version: 1, enabled: true, fields: {保密: "secret", 规则: null, 表现: null, 揭穿: null, 读者问题: null}};
                const fields = {...existing.fields};
                const err = await applyPointFields(fields, op);
                if (err !== null) return failed("bad-edit", `第 ${String(item)} 项：${err}`, {item});
                next.init = {...next.init, data: {...next.init.data, point: {...existing, enabled: true, fields}}};
                entries.set(target.id, next);
            } else if (op.op === "setKnowing") {
                if (typeof op.person !== "string" || typeof op.point !== "string" || typeof op.程度 !== "string") {
                    return failed("bad-edit", `第 ${String(item)} 项 setKnowing 需要 person、point 与 程度。`, {item});
                }
                const person = await resolveEntryId(world, op.person, pos, keys, [ENTRY_TYPES.person, ENTRY_TYPES.organization]);
                if ("error" in person) return failed("not-found", `第 ${String(item)} 项：${person.error}`, {item});
                const point = await resolveEntryId(world, op.point, pos, keys, [ENTRY_TYPES.point]);
                if ("error" in point) return failed("not-found", `第 ${String(item)} 项：${point.error}`, {item});
                let fromRef: {readonly ref: string} | undefined;
                if (typeof op.谁告诉的 === "string") {
                    const who = await resolveEntryId(world, op.谁告诉的, pos, keys, [ENTRY_TYPES.person, ENTRY_TYPES.organization]);
                    if ("error" in who) return failed("not-found", `第 ${String(item)} 项：${who.error}`, {item});
                    fromRef = {ref: who.id};
                }
                const misbelief = typeof op.他以为的 === "string" ? op.他以为的 : typeof op.误信 === "string" ? op.误信 : undefined;
                const row: Record<string, unknown> = {
                    id: point.id,
                    程度: op.程度,
                    ...(misbelief === undefined ? {} : {他以为的: misbelief}),
                    ...(typeof op.怎么知道 === "string" ? {怎么知道: op.怎么知道} : {}),
                    ...(fromRef === undefined ? {} : {谁告诉的: fromRef}),
                    ...(typeof op.备注 === "string" ? {备注: op.备注} : {}),
                };
                // 确保人物已启用 know 模块（缺模块时同次原子启用）。
                const entry = await loadEditableEntry(world, entries, person.id);
                if (entry === null) return failed("not-found", `第 ${String(item)} 项：找不到人物 ${person.id}。`, {item});
                const ensureKnow = () => {
                    const next = cloneEntry(entry);
                    const existing = next.init.data.know;
                    if (existing === undefined || existing.enabled !== true) {
                        const prevRows = Array.isArray(existing?.fields?.知情) ? [...(existing.fields.知情 as Record<string, unknown>[])] : [];
                        next.init = {...next.init, data: {...next.init.data, know: {type: COMPONENT_IDS.knowing, version: 1, enabled: true, fields: {知情: prevRows, 听过的说法: existing?.fields?.听过的说法 ?? null}}}};
                        entries.set(person.id, next);
                    }
                    return entries.get(person.id)!;
                };
                if (typeof op.change === "string") {
                    ensureKnow();
                    const change = await loadEditableChange(world, changes, op.change);
                    if (change === null) return failed("not-found", `第 ${String(item)} 项：找不到拍 ${op.change}。`, {item});
                    const patch: Patch = {op: "listAdd", at: {entry: person.id, path: "know.知情"}, value: row};
                    changes.set(op.change, {...change, patches: [...change.patches, patch]});
                } else if (op.chapter !== undefined || op.order !== undefined) {
                    ensureKnow();
                    const chapter = op.chapter === undefined ? null : resolveChapter(op.chapter, chapters.value.items);
                    if (op.chapter !== undefined && chapter === null) return failed("bad-position", `第 ${String(item)} 项：没有这一章：${String(op.chapter)}。`, {item});
                    const order = parseRelativeAt(op.order);
                    if (typeof order === "string") return failed("bad-position", `第 ${String(item)} 项：${order}`, {item});
                    const changeKey = typeof op.changeKey === "string" && op.changeKey.trim() !== "" ? refKey(op.changeKey.trim()) : `tmp:know-${String(item)}`;
                    const text = typeof op.text === "string" && op.text.trim() !== "" ? op.text.trim() : "知情变化";
                    const line = typeof op.line === "string" && op.line !== "" && op.line !== MAIN_LINE ? {line: op.line} : {};
                    changes.set(changeKey, {
                        id: changeKey,
                        ...(op.booked === true ? {booked: true as const} : {}),
                        text,
                        ...(order === undefined ? {} : {at: order}),
                        ...line,
                        told: chapter === null ? [] : [{source: "outline", chapter, anchor: typeof op.anchor === "string" && op.anchor.trim() !== "" ? op.anchor.trim() : text}],
                        involves: [person.id, point.id],
                        cast: [{who: person.id, role: "present"}],
                        patches: [{op: "listAdd", at: {entry: person.id, path: "know.知情"}, value: row}],
                        status: "active",
                        by: {kind: "agent", session: session.sessionId},
                    });
                } else {
                    const current = cloneEntry(ensureKnow());
                    const know = current.init.data.know!;
                    const rows = Array.isArray(know.fields.知情) ? [...(know.fields.知情 as Record<string, unknown>[])] : [];
                    const idx = rows.findIndex((existing) => existing.id === point.id);
                    if (idx >= 0) rows[idx] = row;
                    else rows.push(row);
                    current.init = {...current.init, data: {...current.init.data, know: {...know, fields: {...know.fields, 知情: rows}}}};
                    entries.set(person.id, current);
                }
            } else if (op.op === "addReveal") {
                if (typeof op.point !== "string") return failed("bad-edit", `第 ${String(item)} 项 addReveal 需要 point。`, {item});
                const point = await resolveEntryId(world, op.point, pos, keys, [ENTRY_TYPES.point]);
                if ("error" in point) return failed("not-found", `第 ${String(item)} 项：${point.error}`, {item});
                const mark: Mark = {kind: MARK_IDS.reveal, version: 1, point: point.id, mode: op.mode === "explicit" ? "explicit" : "hint"};
                const attached = await attachTellingMark({
                    world,
                    changes,
                    chapters: chapters.value.items,
                    op,
                    item,
                    mark,
                    label: "揭示",
                    defaultKey: `tmp:reveal-${String(item)}`,
                    defaultText: "揭示",
                    involves: [point.id],
                    sessionId: session.sessionId,
                });
                if (attached !== null) return attached;
            } else if (op.op === "addPresentLearns") {
                if (typeof op.point !== "string") return failed("bad-edit", `第 ${String(item)} 项 addPresentLearns 需要 point。`, {item});
                const point = await resolveEntryId(world, op.point, pos, keys, [ENTRY_TYPES.point]);
                if ("error" in point) return failed("not-found", `第 ${String(item)} 项：${point.error}`, {item});
                const mark: Mark = {
                    kind: MARK_IDS.presentLearns,
                    version: 1,
                    point: point.id,
                    ...(op.degree === "knows" || op.degree === "suspects" ? {degree: op.degree} : {}),
                };
                if (typeof op.change === "string") {
                    const change = await loadEditableChange(world, changes, op.change);
                    if (change === null) return failed("not-found", `第 ${String(item)} 项：找不到拍 ${op.change}。`, {item});
                    changes.set(op.change, {...change, marks: [...(change.marks ?? []), mark]});
                } else if (op.chapter !== undefined || op.order !== undefined) {
                    const chapter = op.chapter === undefined ? null : resolveChapter(op.chapter, chapters.value.items);
                    if (op.chapter !== undefined && chapter === null) return failed("bad-position", `第 ${String(item)} 项：没有这一章：${String(op.chapter)}。`, {item});
                    const order = parseRelativeAt(op.order);
                    if (typeof order === "string") return failed("bad-position", `第 ${String(item)} 项：${order}`, {item});
                    const changeKey = typeof op.changeKey === "string" && op.changeKey.trim() !== "" ? refKey(op.changeKey.trim()) : `tmp:learns-${String(item)}`;
                    const text = typeof op.text === "string" && op.text.trim() !== "" ? op.text.trim() : "在场得知";
                    const line = typeof op.line === "string" && op.line !== "" && op.line !== MAIN_LINE ? {line: op.line} : {};
                    changes.set(changeKey, {
                        id: changeKey,
                        ...(op.booked === true ? {booked: true as const} : {}),
                        text,
                        ...(order === undefined ? {} : {at: order}),
                        ...line,
                        told: chapter === null ? [] : [{source: "outline", chapter, anchor: typeof op.anchor === "string" && op.anchor.trim() !== "" ? op.anchor.trim() : text}],
                        involves: [point.id],
                        patches: [],
                        marks: [mark],
                        status: "active",
                        by: {kind: "agent", session: session.sessionId},
                    });
                } else {
                    return failed("bad-edit", `第 ${String(item)} 项 addPresentLearns 需要 change（拍 id）、chapter 或 order。`, {item});
                }
            } else {
                return failed("bad-edit", `第 ${String(item)} 项：不支持的 op "${String(op.op)}"。`, {item});
            }
        }

        return publishOrPreview(world, {...prepared, sessionId: session.sessionId, puts: buildPuts(entries, changes)});
    });
}

export function plotObjectMethods(services: PlotAgentServices): Readonly<Record<string, AgentToolImplementation>> {
    return {
        [PLOT_OBJECT_TOOL_IDS.foreshadowing]: foreshadowingMethod(services),
        [PLOT_OBJECT_TOOL_IDS.secrets]: secretsMethod(services),
        [PLOT_OBJECT_TOOL_IDS.goals]: goalsMethod(services),
        [PLOT_OBJECT_TOOL_IDS.writeGoal]: writeGoalMethod(services),
        [PLOT_OBJECT_TOOL_IDS.writeForeshadow]: writeForeshadowMethod(services),
        [PLOT_OBJECT_TOOL_IDS.writeSecret]: writeSecretMethod(services),
        ...loopMethods(services),
    };
}
