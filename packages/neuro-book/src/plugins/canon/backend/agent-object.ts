/**
 * eval 的全局对象 `canon`（docs/specs/canon/agent-tools.md 的“eval 里的 canon 对象”）：Agent 写代码一次读一批设定、按结果再改，
 * 一段代码一轮完成。六个方法各是一个带 `global` 的工具（agent/contributions.md 输出 24），只能从代码里调，不进模型的工具清单。
 *
 * 与四个工具共用 `agent-core.ts`（找世界、名字解析、改法翻译、写入的先后）；这里只管参数怎么进来、交给代码的值长什么样：
 * - 交给代码的是结构化的值（`returns`），不排版、不截断；会撑大上下文的是代码自己打印的东西，文档里写明只打印要用的那一截。
 * - 字段的键与 `edit` 的 `field` 是同一种写法（`fieldKeys`），读到的键能原样写回。
 * - 结果文字只是一行摘要或与 `canon_write` 相同的写入回话：嵌套调用的日志只存文字的前 2 KB，排障时看得到修订号。
 */

import {Type} from "typebox";
import type {TSchema} from "typebox";

import {agentTool} from "@notnotype/nb-plugin-sdk/agent";
import type {AgentToolImplementation} from "@notnotype/nb-plugin-sdk/agent";
import type {JsonValue, ToolResult} from "@notnotype/nb-harness/kernel/contracts";
import type {ComponentType, EditRoute, EntryOp, EntryView, FieldDeclaration, Revision} from "@notnotype/nb-canon/schema";

import {BookParameter, bookSubjects} from "nbook/shared/book-ref";

import type {EntriesItem} from "../shared/contracts";
import {contextOf, failed, publishEdits, resolveEntry, withWorld, worldFailed} from "./agent-core";
import type {Call, CanonAgentServices, Context} from "./agent-core";
import {componentNamed} from "./agent-names";
import {impactText, OBJECT_VOICE, positionText, stampText, WRITE_OPS} from "./agent-text";
import {canonOrchestrationMethods, ORCHESTRATION_ACTIVATION, ORCHESTRATION_CONTRIBUTIONS, ORCHESTRATION_TOOL_IDS} from "./agent-orchestration";

/** 代码里的对象名（eval.md 的全局对象）。 */
export const CANON_OBJECT = "canon";

export const OBJECT_TOOL_IDS = {
    query: "nbook.canon.query",
    get: "nbook.canon.get",
    schema: "nbook.canon.schema",
    history: "nbook.canon.history",
    edit: "nbook.canon.edit",
    revert: "nbook.canon.revert",
    ...ORCHESTRATION_TOOL_IDS,
} as const;

/** `query` 的条数：缺省与上限。对象在里面按页取：世界服务一页不带文字至多 500 条、带文字至多 100 条（project.md 的 `entries`）。 */
const QUERY_DEFAULT = 500;
const QUERY_MAX = 2000;
const PAGE_PLAIN = 500;
const PAGE_WITH_TEXT = 100;
/** `edit` 一次至多几项：内核一次改几处的上限（revisions.md 输出 25）。 */
const EDIT_MAX = 50;
/** 失败交给代码的 `details` 里至多几条问题：`details` 序列化后超过 8 KB 整个不交（eval.md 输出 8）。 */
const PROBLEMS_MAX = 20;

/* ---------- 声明 ---------- */

const At = Type.Optional(Type.Union([
    Type.Literal("initial"),
    Type.Object({chapter: Type.Union([Type.String(), Type.Integer()]), edge: Type.Optional(Type.Union([Type.Literal("start"), Type.Literal("end")]))}, {additionalProperties: false}),
    Type.Object({before: Type.String(), line: Type.Optional(Type.String())}, {additionalProperties: false}),
    Type.Object({after: Type.String(), line: Type.Optional(Type.String())}, {additionalProperties: false}),
], {description: "读写的位置，同条目页的“在看”：\"initial\" 是最初（什么剧情都没套）；{chapter, edge} 是某一章的开头或末尾（缺省末尾），chapter 写章 id 或从 1 数的序号；{before: 变更 id}、{after: 变更 id} 是某一拍之前、之后（拍要有先后，line 缺省是那一拍所在的线）。不给时是最新一章的末尾。"}));

const Block = Type.Object({block: Type.String(), text: Type.String(), error: Type.Optional(Type.String({description: "这一块写坏了：照原文给，标签没有值"}))}, {additionalProperties: false});
const Fields = Type.Record(Type.String(), Type.Unknown(), {description: "键是“模块.字段”（显示名；同名时用 id），与 edit 的 field 同一种写法。引用是 {ref, name?}，列表是元素的数组（元素带 id，子字段按 id），未知是 null。"});
const Unreduced = Type.Record(Type.String(), Type.Object({anchor: Type.Union([Type.String(), Type.Null()]), events: Type.Integer()}, {additionalProperties: false}), {description: "语义档里起点之后还记了几句、还没归纳的字段：值是起点；有事件的不能用 set 改（是剧情里的变化）"});

const QueryArgs = Type.Object({
    name: Type.Optional(Type.String({description: "名字或别名里包含这几个字（不分大小写）"})),
    kind: Type.Optional(Type.Union([Type.String(), Type.Array(Type.String())], {description: "种类，例如“人物”"})),
    under: Type.Optional(Type.String({description: "某个条目（id 或名字）下面的全部子孙"})),
    module: Type.Optional(Type.String({description: "带着这个模块的（模块的显示名、命名空间或类型 id）"})),
    include: Type.Optional(Type.Object({
        fields: Type.Optional(Type.Union([Type.Literal(true), Type.Array(Type.String())], {description: "true 是全部字段；或列出要的键（“模块.字段”）"})),
        text: Type.Optional(Type.Boolean({description: "带上主文字（按块）"})),
    }, {additionalProperties: false})),
    at: At,
    limit: Type.Optional(Type.Integer({minimum: 1, maximum: QUERY_MAX, description: `至多几条，缺省 ${String(QUERY_DEFAULT)}`})),
    project: BookParameter,
}, {additionalProperties: false});
const QueryItem = Type.Object({
    id: Type.String(),
    name: Type.String(),
    kind: Type.String(),
    parent: Type.Union([Type.String(), Type.Null()]),
    aliases: Type.Array(Type.String()),
    appeared: Type.Boolean({description: "在这个位置上已经出场"}),
    summary: Type.Optional(Type.String()),
    fields: Type.Optional(Fields),
    unreduced: Type.Optional(Unreduced),
    text: Type.Optional(Type.Array(Block)),
}, {additionalProperties: false});
const QueryReturns = Type.Object({
    version: Type.String({description: "读到的版本，原样交给 edit"}),
    position: Type.String(),
    total: Type.Integer({description: "符合的总条数"}),
    truncated: Type.Boolean({description: "超过 limit 没给全"}),
    items: Type.Array(QueryItem),
}, {additionalProperties: false});

const GetArgs = Type.Object({entry: Type.String({description: "条目的 id、名字或别名"}), text: Type.Optional(Type.Boolean({description: "带上主文字，缺省 true"})), at: At, project: BookParameter}, {additionalProperties: false});
const GetReturns = Type.Object({
    version: Type.String({description: "读到的版本，原样交给 edit"}),
    position: Type.String(),
    id: Type.String(),
    name: Type.String(),
    kind: Type.String(),
    parent: Type.Union([Type.Object({id: Type.String(), name: Type.String()}, {additionalProperties: false}), Type.Null()]),
    folder: Type.String(),
    aliases: Type.Array(Type.String()),
    summary: Type.String(),
    deleted: Type.Boolean(),
    appeared: Type.Boolean(),
    modules: Type.Array(Type.String({description: "模块的键（显示名；同名时用命名空间）"})),
    fields: Fields,
    unreduced: Type.Optional(Unreduced),
    incomplete: Type.Optional(Type.Array(Type.String(), {description: "值不完整的字段（几笔累出来、缺了起点）"})),
    text: Type.Optional(Type.Array(Block)),
}, {additionalProperties: false});

const SchemaArgs = Type.Object({kind: Type.Optional(Type.String()), module: Type.Optional(Type.String()), tags: Type.Optional(Type.Boolean({description: "带上主文字里能写的登记标签"})), project: BookParameter}, {additionalProperties: false});
const Declaration = Type.Record(Type.String(), Type.Unknown(), {description: "字段声明：id、label、kind（text、number、enum、boolean、list、image、ref），以及 options、min、max、unit、precision、targets、suggestions、item 等"});
const SchemaReturns = Type.Object({
    kinds: Type.Array(Type.Object({kind: Type.String(), modules: Type.Array(Type.String({description: "新建这个种类的条目时默认带的模块（键）"}))}, {additionalProperties: false})),
    modules: Type.Array(Type.Object({
        key: Type.String({description: "写进字段键、create 的 components 与 addComponent 的写法"}),
        namespace: Type.String(),
        type: Type.String(),
        label: Type.String(),
        ownFields: Type.Boolean({description: "条目能在这个模块上加自己的字段（addField）"}),
        fields: Type.Array(Declaration, {description: "类型固定的字段；条目自己加的在 get 的 fields 里"}),
    }, {additionalProperties: false})),
    tags: Type.Optional(Type.Array(Type.Object({name: Type.String(), plugin: Type.String(), declaration: Type.Unknown()}, {additionalProperties: false}))),
}, {additionalProperties: false});

const HistoryArgs = Type.Object({entry: Type.Optional(Type.String({description: "只看涉及这个条目的"})), limit: Type.Optional(Type.Integer({minimum: 1, maximum: 100, description: "缺省 20"})), project: BookParameter}, {additionalProperties: false});
const HistoryReturns = Type.Object({revisions: Type.Array(Type.Object({revision: Type.String(), version: Type.Integer(), by: Type.String({description: "author、agent 等"}), title: Type.String(), time: Type.String(), revertable: Type.Boolean()}, {additionalProperties: false}))}, {additionalProperties: false});

const WroteTo = Type.Union([
    Type.Object({kind: Type.Literal("init")}, {additionalProperties: false}),
    Type.Object({kind: Type.Literal("change"), change: Type.String(), chapter: Type.Optional(Type.String()), text: Type.Optional(Type.String())}, {additionalProperties: false}),
], {description: "改设定写回了哪里：最初的值，或给出这个值的那条剧情变更（哪一章、写的什么）"});
const EditArgs = Type.Object({
    title: Type.String({maxLength: 60, description: "这次修订的标题，作者在改动记录里看到"}),
    why: Type.Optional(Type.String()),
    version: Type.Optional(Type.String({description: "query、get 或上一次 edit 交回的 version；只建新条目时可以不给"})),
    at: At,
    edits: Type.Array(Type.Object({op: Type.String()}, {additionalProperties: true}), {minItems: 1, maxItems: EDIT_MAX}),
    preview: Type.Optional(Type.Boolean({description: "只预览：交回会写回哪里与带来的变化，不发布"})),
    project: BookParameter,
}, {additionalProperties: false});
const EditReturns = Type.Object({
    revision: Type.Optional(Type.String({description: "发布了的修订；预览与没有改动时没有"})),
    version: Type.String({description: "接着改时带它（发布后的版本）；重发同一次调用时只有版本号，先重读"}),
    repeated: Type.Optional(Type.Boolean({description: "同一次调用重发，交回第一次的修订"})),
    unchanged: Type.Optional(Type.Boolean({description: "交回的主文字去掉读到的值以后与现在相同，没有写入"})),
    preview: Type.Optional(Type.Boolean()),
    results: Type.Array(Type.Object({
        item: Type.Integer({description: "第几项，从 1 数"}),
        op: Type.String(),
        entry: Type.Optional(Type.String()),
        field: Type.Optional(Type.String()),
        unchanged: Type.Optional(Type.Boolean()),
        wroteTo: Type.Optional(WroteTo),
        before: Type.Optional(Type.Unknown()),
        after: Type.Optional(Type.Unknown()),
    }, {additionalProperties: false}), {description: "与 edits 一一对应"}),
    ids: Type.Record(Type.String(), Type.String(), {description: "新建条目的代号（key，没写的是 #第几项）到 id"}),
    impact: Type.Object({
        broken: Type.Integer({description: "让后面几条剧情变更套不上（进了待处理）"}),
        pendingAdded: Type.Integer(),
        pendingResolved: Type.Integer(),
        laterRecords: Type.Integer({description: "后面还有几条记录改过同一处"}),
    }, {additionalProperties: false}),
    notes: Type.Array(Type.String({description: "交回的主文字里改了的值不写入（改值用 set 写那个字段）"})),
}, {additionalProperties: false});
const RevertArgs = Type.Object({revision: Type.String(), withDependents: Type.Optional(Type.Boolean({description: "后面有修订依赖它时连同一起还原"})), project: BookParameter}, {additionalProperties: false});
const RevertReturns = Type.Object({revision: Type.String(), version: Type.String()}, {additionalProperties: false});

/** 失败交给代码的 `details`：第几项、内核列出的问题（至多 20 条）。 */
const FailureDetails: Record<string, unknown> = {...Type.Object({
    code: Type.String(),
    item: Type.Optional(Type.Integer({description: "第几项，从 1 数"})),
    problems: Type.Optional(Type.Array(Type.Object({code: Type.String(), message: Type.String(), item: Type.Optional(Type.Integer({description: "问题出在第几项，从 1 数"})), path: Type.Optional(Type.String())}, {additionalProperties: false}), {maxItems: PROBLEMS_MAX})),
}, {additionalProperties: false})};
const READ_CODES = ["no-project", "unknown-project", "project-unavailable", "bad-position", "position-invalid", "not-found", "cursor-stale", "line-not-found", "chapter-not-found", "too-large", "world-locked", "world-format-outdated"] as const;
const WRITE_CODES = [...READ_CODES, "unknown-field", "bad-edit", "bad-version", "no-version", "no-edits", "stale-read", "version-conflict", "validation-failed", "value-conflict", "accumulated-value", "incomplete-field", "element-from-change", "field-unavailable", "replace-not-found", "replace-not-unique", "duplicate-address", "created-in-batch", "result-mismatch", "busy", "exclusive-lost", "world-read-only", "write-unknown", "write-failed", "stopping", "not-revertable", "has-dependents", "not-deletable", "source-not-writable", "request-id-reused", "author-source-invalid", "author-source-required"] as const;
const errorsFor = (codes: readonly string[]): Record<string, Record<string, unknown>> => Object.fromEntries(codes.map((code) => [code, FailureDetails]));

const objectTool = (id: string, method: string, description: string, effect: "read" | "write", parameters: TSchema, returns: TSchema, codes: readonly string[]) => agentTool(id, {
    description,
    parameters: {...parameters},
    // 展开成普通对象：声明的类型是 JSON Schema 的记录，TypeBox 的对象类型没有索引签名（同页面引导的 `returns`）。
    returns: {...returns},
    errors: errorsFor(codes),
    global: {object: CANON_OBJECT, method},
    // 2：加可选参数 project（w00043 t34）。
    version: "2",
    book: true,
    effect,
    concurrency: effect === "read" ? "shared" : "exclusive",
    group: "设定",
    defaultForAll: true,
    // 开放给外部 Agent 经命令行调用；写工具靠写入层的请求 id 去重，同一调用号重发不重复写入（nbook.agent/external）。
    external: true,
});

/** `canon.edit` 的改法说明：同 `canon_write` 的清单，去掉只在剧情里有的 `add`、`note`，读法换成对象的。 */
const OBJECT_WRITE_OPS = WRITE_OPS
    .filter((line) => !line.startsWith("add（"))
    .map((line) => line
        .replace("有的模块（canon_read 里标着“可以加字段”）", "有的模块（canon.schema 里 ownFields 为 true）")
        .replace("canon_read 读到的标签带着值", "get 读到的主文字，标签带着值")
        .replace("canon_read 一页读不全的长块只能用 replace 改局部。", ""));

const query = objectTool(OBJECT_TOOL_IDS.query, "query", "一次读一批设定条目（按树序）。缺省每条只有 id、名字、种类、上级、别名与出场；要字段、主文字用 include。", "read", QueryArgs, QueryReturns, READ_CODES);
const get = objectTool(OBJECT_TOOL_IDS.get, "get", "读一个设定条目：字段的值、主文字（按块，标签带着这个位置上的值）与版本。", "read", GetArgs, GetReturns, READ_CODES);
const schema = objectTool(OBJECT_TOOL_IDS.schema, "schema", "这部作品有哪些条目种类、模块与字段（种类、可取的值），主文字里能写哪些登记的标签。", "read", SchemaArgs, SchemaReturns, READ_CODES);
const history = objectTool(OBJECT_TOOL_IDS.history, "history", "最近的修订：谁写的、标题、能不能还原。", "read", HistoryArgs, HistoryReturns, READ_CODES);
const edit = objectTool(OBJECT_TOOL_IDS.edit, "edit", [
    "改设定：一次（一条修订）改多处，全部生效或整批不生效；作者在改动记录里看得到、能撤销。改的是设定：写回这个值最近一次定下的地方（最初的值，或给出它的那一笔），results 写明写回了哪里。",
    "version 带 query、get 或上一次 edit 交回的；读过之后世界变了整批拒收（stale-read），重读再改。",
    ...OBJECT_WRITE_OPS,
].join("\n"), "write", EditArgs, EditReturns, WRITE_CODES);
const revert = objectTool(OBJECT_TOOL_IDS.revert, "revert", "还原一次修订；后面有修订依赖它时要 withDependents。", "write", RevertArgs, RevertReturns, WRITE_CODES);

/** canon 自带十一个方法的声明（贡献点上的：设定六项 + 编排五项）。 */
export const CANON_OBJECT_CONTRIBUTIONS = [query.contribution, get.contribution, schema.contribution, history.contribution, edit.contribution, revert.contribution, ...ORCHESTRATION_CONTRIBUTIONS] as const;
export const CANON_OBJECT_ACTIVATION = [query.activationEvent, get.activationEvent, schema.activationEvent, history.activationEvent, edit.activationEvent, revert.activationEvent, ...ORCHESTRATION_ACTIVATION] as const;

/* ---------- 字段的键 ---------- */

/**
 * 模块与字段的键（agent-tools.md 的“读到的键能原样写回”）：模块写显示名，与条目上别的模块的显示名或命名空间相同时写命名空间；
 * 字段写显示名，与同一模块里别的字段的显示名或 id 相同时写 id。名字解析（`resolveField`）是命名空间、id 优先，按这个规则生成的键
 * 解析回来总是同一个字段。
 */
function moduleKeys(components: readonly ComponentType[]): Map<string, string> {
    return new Map(components.map((type) => [type.namespace, !keySafe(type.label) || components.some((other) => other.namespace !== type.namespace && (other.label === type.label || other.namespace === type.label)) ? type.namespace : type.label]));
}

function fieldKey(field: FieldDeclaration, fields: readonly FieldDeclaration[]): string {
    return !keySafe(field.label) || fields.some((other) => other.id !== field.id && (other.label === field.label || other.id === field.label)) ? field.id : field.label;
}

/** 显示名能不能当键的一段：地址按 `.`、`[`、`]` 切，两头空白会被去掉（`resolveField`），这样的显示名写不回，改写 id。 */
const keySafe = (label: string): boolean => label !== "" && label.trim() === label && !/[.[\]]/u.test(label);

/** 一个条目在这个位置上的字段：键、交给代码的值、语义档还没归纳的与不完整的。 */
function fieldsOf(view: EntryView, declarations: (namespace: string) => readonly FieldDeclaration[], components: readonly ComponentType[], refNames: Readonly<Record<string, string>> = {}): {readonly fields: Record<string, unknown>; readonly unreduced: Record<string, {readonly anchor: string | null; readonly events: number}>; readonly incomplete: string[]; readonly modules: Map<string, string>} {
    // 模块的键按整张登记表避撞，各条目、各方法同一个模块的键都一样（批量读时代码按同一个键取）。
    const keys = moduleKeys(components);
    const modules = new Map(Object.keys(view.namespaces).map((namespace) => [namespace, keys.get(namespace) ?? namespace]));
    const fields: Record<string, unknown> = {};
    const unreduced: Record<string, {readonly anchor: string | null; readonly events: number}> = {};
    const incomplete: string[] = [];
    for (const [namespace, data] of Object.entries(view.namespaces)) {
        const declared = declarations(namespace);
        for (const field of declared) {
            const state = data.fields[field.id];
            if (state === undefined) continue;
            const key = `${modules.get(namespace)!}.${fieldKey(field, declared)}`;
            fields[key] = valueOf(field, state.value, refNames);
            if (state.unreduced !== undefined) unreduced[key] = {anchor: state.unreduced.anchor, events: state.unreduced.events};
            if (state.incomplete !== undefined) incomplete.push(key);
        }
    }
    return {fields, unreduced, incomplete, modules};
}

/** 交给代码的值：引用带上名字（写回时名字被忽略），别的原样；没有值是 null。 */
function valueOf(field: FieldDeclaration, value: unknown, refNames: Readonly<Record<string, string>>): unknown {
    if (value === undefined) return null;
    if (field.kind === "ref" && typeof value === "object" && value !== null && typeof (value as {ref?: unknown}).ref === "string") {
        const ref = (value as {ref: string}).ref;
        return refNames[ref] === undefined ? {ref} : {ref, name: refNames[ref]};
    }
    return value;
}

/** 按块的 Agent 渲染换成交给代码的块。 */
function blocksOf(blocks: readonly unknown[]): {block: string; text: string; error?: string}[] {
    return (blocks as Array<{id: string; text: string; error?: {message: string}}>).map((block) => ({block: block.id, text: block.text, ...(block.error === undefined ? {} : {error: block.error.message})}));
}

/* ---------- 实现 ---------- */

type Services = CanonAgentServices;

/** 交给代码的 `details`：都是由读到的 JSON 值拼成的普通对象（世界服务的结果经远程合同传来，本来就是 JSON）。 */
const json = (value: object): Record<string, JsonValue> => value as Record<string, JsonValue>;

/** 位置写成一句话。 */
function positionOf(context: Context): string {
    const position = context.position;
    const chapter = position.kind === "chapter" ? context.chapters.items.find((item) => item.id === (position as {chapter: string}).chapter) : undefined;
    return positionText(position, chapter);
}

/** 共用核心交回的失败换成交给代码的 `details`：码、第几项、内核列出的问题。 */
function forCode(result: ToolResult): ToolResult {
    if (result.status !== "error") return result;
    const details = (result.details ?? {}) as {code?: string; failure?: {op?: unknown; problems?: unknown}};
    const code = result.code ?? details.code ?? "error";
    const failure = details.failure ?? {};
    const problems = Array.isArray(failure.problems) ? (failure.problems as Array<{code?: unknown; message?: unknown; path?: unknown; op?: unknown}>) : [];
    const more = problems.length > PROBLEMS_MAX ? `\n另有 ${String(problems.length - PROBLEMS_MAX)} 条问题没列出。` : "";
    return {
        text: `${result.text}${more}`,
        status: "error",
        code,
        details: {
            code,
            ...(typeof failure.op === "number" ? {item: failure.op + 1} : {}),
            ...(problems.length === 0 ? {} : {problems: problems.slice(0, PROBLEMS_MAX).map((problem) => {
                // 问题是第几项：内核带的 `op`，或路径开头的 `ops[N]`（共用核心已把序号换成交来的项号，从 0 数）。
                const op = typeof problem.op === "number" ? problem.op : typeof problem.path === "string" ? Number(/^ops\[(\d+)\]/u.exec(problem.path)?.[1] ?? Number.NaN) : Number.NaN;
                return {code: String(problem.code ?? ""), message: String(problem.message ?? ""), ...(Number.isInteger(op) ? {item: op + 1} : {}), ...(typeof problem.path === "string" ? {path: problem.path} : {})};
            })}),
        },
    };
}

/** 一个方法：找书、取租约、调世界、失败换成交给代码的 details。 */
function method(services: Services, effect: "read" | "write", run: (call: Call, args: Readonly<Record<string, unknown>>, session: {readonly sessionId: string}, invocation: string) => Promise<ToolResult>): AgentToolImplementation {
    return {
        subjects: bookSubjects,
        create: (session) => ({
            execute: async (args, ctx) => forCode(await withWorld(services, session, args, ctx.signal, effect, (call) => run(call, args, session, ctx.invocation))),
        }),
    };
}

function queryMethod(services: Services): AgentToolImplementation {
    return method(services, "read", async (call, args) => {
        const context = await contextOf(call, args.at, services.entryKinds(), false, OBJECT_VOICE);
        if ("text" in context) return context;
        let under: string | undefined;
        if (typeof args.under === "string") {
            const resolved = await resolveEntry(context, args.under, new Map());
            if ("problem" in resolved) return failed("not-found", resolved.problem);
            under = resolved.id;
        }
        let types: string[] | undefined;
        if (typeof args.module === "string") {
            const type = componentNamed(context.components, args.module);
            if ("problem" in type) return failed("not-found", type.problem);
            types = [type.id];
        }
        const include = (args.include ?? {}) as {fields?: true | string[]; text?: boolean};
        const wantFields = include.fields !== undefined;
        const wanted = Array.isArray(include.fields) ? new Set(include.fields) : null;
        const kinds = typeof args.kind === "string" ? [args.kind] : Array.isArray(args.kind) ? (args.kind as string[]) : undefined;
        const limit = typeof args.limit === "number" ? Math.min(args.limit, QUERY_MAX) : QUERY_DEFAULT;
        const items: JsonValue[] = [];
        let cursor: string | undefined;
        let first: {version: number; inputDigest: string} | null = null;
        let total = 0;
        // 一页页取到 limit 条：游标绑读取输入，取的中途世界变了得 cursor-stale，请代码重新 query（不拼两个版本的结果）。
        do {
            const page = await call("entries", {
                ...(typeof args.name === "string" ? {name: args.name} : {}),
                ...(kinds === undefined ? {} : {kinds}),
                ...(types === undefined ? {} : {types}),
                ...(under === undefined ? {} : {under}),
                include: {fields: wantFields, text: include.text === true},
                position: context.position,
                limit: Math.min(include.text === true ? PAGE_WITH_TEXT : PAGE_PLAIN, limit - items.length),
                ...(cursor === undefined ? {} : {cursor}),
            });
            if (!page.ok) return worldFailed(page.failure, OBJECT_VOICE);
            first ??= {version: page.value.version, inputDigest: page.value.inputDigest};
            total = page.value.total;
            for (const item of page.value.items) items.push(queryItem(item, page.value.types ?? {}, context.components, wantFields, wanted, include.text === true));
            cursor = page.value.cursor;
        } while (cursor !== undefined && items.length < limit);
        const version = stampText(first!.version, first!.inputDigest);
        return {text: `读到 ${String(items.length)} 条（共 ${String(total)} 条）｜位置：${positionOf(context)}｜版本：${version}`, details: {version, position: positionOf(context), total, truncated: items.length < total, items}};
    });
}

function queryItem(item: EntriesItem, types: Readonly<Record<string, {readonly fields: readonly FieldDeclaration[]}>>, components: readonly ComponentType[], wantFields: boolean, wanted: ReadonlySet<string> | null, wantText: boolean): JsonValue {
    const base: Record<string, unknown> = {id: item.id, name: item.name, kind: item.kind, parent: item.parent, aliases: [...item.aliases], appeared: item.appeared};
    if (wantFields && item.namespaces !== undefined) {
        const view = {namespaces: item.namespaces} as EntryView;
        const {fields, unreduced} = fieldsOf(view, (namespace) => item.declarations?.[namespace] ?? types[namespace]?.fields ?? [], components);
        base.summary = item.summary;
        base.fields = wanted === null ? fields : Object.fromEntries(Object.entries(fields).filter(([key]) => wanted.has(key)));
        const pending = wanted === null ? unreduced : Object.fromEntries(Object.entries(unreduced).filter(([key]) => wanted.has(key)));
        if (Object.keys(pending).length > 0) base.unreduced = pending;
    }
    if (wantText && item.blocks !== undefined) base.text = blocksOf(item.blocks);
    return base as JsonValue;
}

function getMethod(services: Services): AgentToolImplementation {
    return method(services, "read", async (call, args) => {
        const context = await contextOf(call, args.at, services.entryKinds(), false, OBJECT_VOICE);
        if ("text" in context) return context;
        const resolved = await resolveEntry(context, String(args.entry), new Map());
        if ("problem" in resolved) return failed("not-found", resolved.problem);
        const read = await call("entry", {id: resolved.id, position: context.position, mode: "actual"});
        if (!read.ok) return worldFailed(read.failure, OBJECT_VOICE);
        const view = read.value.view;
        if (view === null) return failed("not-found", `条目 ${resolved.id} 不存在。`);
        const declarations = read.value.declarations ?? {};
        const {fields, unreduced, incomplete, modules} = fieldsOf(view, (namespace) => declarations[namespace] ?? [], context.components, read.value.refNames ?? {});
        let text: JsonValue[] | undefined;
        if (args.text !== false) {
            const rendered = await call("render", {entry: resolved.id, position: context.position, mode: "actual", audience: "agent"});
            if (!rendered.ok) return worldFailed(rendered.failure, OBJECT_VOICE);
            text = blocksOf(rendered.value?.blocks ?? []);
        }
        const version = stampText(read.value.version, (read.value as {inputDigest?: string}).inputDigest ?? "");
        const parent = read.value.ancestors?.at(-1) ?? null;
        return {
            text: `${resolved.id}「${view.name}」｜位置：${positionOf(context)}｜版本：${version}`,
            details: {
                version,
                position: positionOf(context),
                id: resolved.id,
                name: view.name,
                kind: read.value.kind ?? "",
                parent: parent === null ? null : {id: parent.id, name: parent.name},
                folder: read.value.folder ?? "",
                aliases: [...view.aliases],
                summary: view.summary,
                deleted: view.deleted,
                appeared: view.appeared,
                modules: [...modules.values()],
                fields: json(fields),
                ...(Object.keys(unreduced).length === 0 ? {} : {unreduced}),
                ...(incomplete.length === 0 ? {} : {incomplete}),
                ...(text === undefined ? {} : {text}),
            },
        };
    });
}

function schemaMethod(services: Services): AgentToolImplementation {
    return method(services, "read", async (call, args) => {
        const context = await contextOf(call, undefined, services.entryKinds(), false, OBJECT_VOICE);
        if ("text" in context) return context;
        const keys = moduleKeys(context.components);
        let modules = context.components;
        if (typeof args.module === "string") {
            const type = componentNamed(context.components, args.module);
            if ("problem" in type) return failed("not-found", type.problem);
            modules = [type];
        }
        const kinds = services.entryKinds().filter((kind) => typeof args.kind !== "string" || kind.kind === args.kind);
        let tags: JsonValue[] | undefined;
        if (args.tags === true) {
            const read = await call("tags", {});
            if (!read.ok) return worldFailed(read.failure, OBJECT_VOICE);
            tags = read.value.items.map((tag) => ({name: tag.name, plugin: tag.plugin, declaration: tag.declaration as unknown as JsonValue}));
        }
        const details = {
            kinds: kinds.map((kind) => ({kind: kind.kind, modules: kind.components.flatMap((id) => {
                const type = context.components.find((candidate) => candidate.id === id);
                return type === undefined ? [] : [keys.get(type.namespace)!];
            })})),
            modules: modules.map((type) => ({key: keys.get(type.namespace)!, namespace: type.namespace, type: type.id, label: type.label, ownFields: type.instanceFields === true, fields: type.fields.map((field) => ({...field}) as unknown as JsonValue)})),
            ...(tags === undefined ? {} : {tags}),
        };
        return {text: `${String(details.kinds.length)} 个种类，${String(details.modules.length)} 个模块${tags === undefined ? "" : `，${String(tags.length)} 个登记的标签`}`, details: json(details)};
    });
}

function historyMethod(services: Services): AgentToolImplementation {
    return method(services, "read", async (call, args) => {
        const context = await contextOf(call, undefined, services.entryKinds(), false, OBJECT_VOICE);
        if ("text" in context) return context;
        let entry: string | undefined;
        if (typeof args.entry === "string") {
            const resolved = await resolveEntry(context, args.entry, new Map());
            if ("problem" in resolved) return failed("not-found", resolved.problem);
            entry = resolved.id;
        }
        const read = await call("revisions", {...(entry === undefined ? {} : {filter: {entry}}), limit: typeof args.limit === "number" ? Math.min(args.limit, 100) : 20});
        if (!read.ok) return worldFailed(read.failure, OBJECT_VOICE);
        const revisions = read.value.items.map((revision) => ({revision: revision.id, version: revision.version, by: revision.by.kind, title: revision.title, time: revision.time, revertable: revision.revertable.ok}));
        return {text: `最近 ${String(revisions.length)} 条修订`, details: {revisions}};
    });
}

/** 写入者与请求 id：同 `canon_write`（agent-tools 输出 10）。嵌套调用的 `invocation` 每次受理新生成，代码里重试是新的请求。 */
const writerOf = (session: {readonly sessionId: string}, invocation: string) => ({by: {kind: "agent" as const, session: session.sessionId}, requestId: `agent:${session.sessionId}:${invocation}`});

function editMethod(services: Services): AgentToolImplementation {
    return method(services, "write", async (call, args, session, invocation) => {
        const context = await contextOf(call, args.at, services.entryKinds(), true, OBJECT_VOICE);
        if ("text" in context) return context;
        const edits = Array.isArray(args.edits) ? (args.edits as Array<Record<string, unknown> & {op: string}>) : [];
        const title = typeof args.title === "string" && args.title.trim() !== "" ? args.title.trim().slice(0, 60) : "Agent 改设定";
        const outcome = await publishEdits(context, {
            ...writerOf(session, invocation),
            title,
            ...(typeof args.why === "string" ? {why: args.why} : {}),
            intent: "creative",
            version: args.version,
            edits,
            maxEdits: EDIT_MAX,
            ...(args.preview === true ? {preview: true} : {}),
        });
        if ("text" in outcome) return outcome;
        const given = typeof args.version === "string" ? args.version : "";
        const noImpact = {broken: 0, pendingAdded: 0, pendingResolved: 0, laterRecords: 0};
        if (outcome.kind === "repeated") {
            return {text: `同一次调用重发：修订 ${outcome.revision}（第一次的结果）。接着改先重读。`, details: json({revision: outcome.revision, version: String(outcome.version), repeated: true, results: edits.map((item, index) => ({item: index + 1, op: item.op})), ids: {}, impact: noImpact, notes: []})};
        }
        if (outcome.kind === "unchanged") {
            return {text: "主文字没有改动：去掉读到的值以后与现在相同，没有写入。", details: json({version: given, unchanged: true, results: edits.map((item, index) => ({item: index + 1, op: item.op, ...(typeof item.field === "string" ? {field: item.field} : {}), unchanged: true})), ids: {}, impact: noImpact, notes: [...new Set(outcome.notes)]})};
        }
        let impact: Revision["impact"];
        let idMap: Readonly<Record<string, string>>;
        let revision: string | undefined;
        let version = given;
        let missing = false;
        if (outcome.kind === "preview") {
            impact = outcome.impact;
            idMap = outcome.ids;
        } else {
            // 新建的 id 写入结果里就有；带来的变化存在修订里，读不到时（极少）写一句，不装作没有变化。
            const stored = await call("revision", {id: outcome.revision});
            impact = stored.ok && stored.value.revision !== null ? stored.value.revision.impact : {pendingResolved: [], pendingAdded: [], values: [], broken: []};
            if (!stored.ok || stored.value.revision === null) missing = true;
            idMap = outcome.ids;
            revision = outcome.revision;
            version = outcome.stamp === undefined ? String(outcome.version) : stampText(outcome.stamp.version, outcome.stamp.inputDigest);
        }
        const results = await resultsOf(call, context, edits, outcome.ops, outcome.opEdits, outcome.routes, impact, idMap);
        const ids = Object.fromEntries(Object.entries(idMap).map(([tmp, id]) => [tmp.startsWith("tmp:") ? tmp.slice("tmp:".length) : tmp, id]));
        const counts = {broken: impact.broken.length, pendingAdded: impact.pendingAdded.length, pendingResolved: impact.pendingResolved.length, laterRecords: outcome.laterRecords ?? 0};
        const changed = impactText(impact, (entry) => entry);
        const text = outcome.kind === "preview"
            ? `预览（没有发布）${changed === "" ? "" : `：\n${changed}`}`
            : `已写入：修订 ${revision!}，版本 ${version}。${changed === "" ? "" : `\n带来的变化：\n${changed}`}`;
        return {
            text: text.slice(0, 1500),
            details: json({
                ...(revision === undefined ? {} : {revision}),
                version,
                ...(outcome.kind === "preview" ? {preview: true} : {}),
                results,
                ids,
                impact: counts,
                notes: [...new Set(outcome.notes), ...(missing ? ["写进去了，但这次修订带来的变化没读到：用 canon.history 看"] : [])],
            }),
        };
    });
}

/**
 * 逐项的结果（与 `edits` 一一对应）：写回哪里取内核的路由；改前改后取带来的变化里同一地址的那一处（没有就不写：值没变、或这一项
 * 不是改值）。写回某条剧情变更的，另读一次那条变更，写出哪一章、写的什么。
 */
async function resultsOf(call: Call, context: Context, edits: ReadonlyArray<Record<string, unknown> & {op: string}>, ops: readonly EntryOp[], opEdits: readonly number[], routes: readonly EditRoute[], impact: Revision["impact"], idMap: Readonly<Record<string, string>>): Promise<JsonValue[]> {
    const changes = new Map<string, {chapter?: string; text?: string}>();
    for (const route of routes) {
        if (route.kind !== "patch" || changes.has(route.change)) continue;
        const read = await call("object", {ref: {kind: "change", id: route.change}});
        // 一拍的章只来自它的讲述（先后键不带章，canon.model 输出 40）：取第一条带章的讲述；一条也没有时不写章。
        const change = read.ok ? (read.value.object as {text?: unknown; told?: ReadonlyArray<{chapter?: string}>} | null) : null;
        const toldIn = change?.told?.find((telling) => telling.chapter !== undefined)?.chapter;
        const chapter = toldIn === undefined ? undefined : context.chapters.items.find((item) => item.id === toldIn);
        changes.set(route.change, {...(chapter === undefined ? {} : {chapter: positionText({kind: "chapter", chapter: chapter.id, edge: "end"}, chapter).replace(/末尾$/u, "")}), ...(typeof change?.text === "string" ? {text: change.text} : {})});
    }
    return edits.map((given, index): JsonValue => {
        const at = opEdits.indexOf(index);
        const base: Record<string, unknown> = {item: index + 1, op: given.op, ...(typeof given.field === "string" ? {field: given.field} : {})};
        if (at < 0) return {...base, unchanged: true} as JsonValue;
        const op = ops[at]!;
        const route = routes[at];
        const address = "at" in op ? op.at : null;
        const entry = address?.entry ?? ("entry" in op && typeof op.entry === "string" ? op.entry : op.op === "create" ? idMap[op.id] : undefined);
        if (entry !== undefined) base.entry = entry;
        if (route?.kind === "init") base.wroteTo = {kind: "init"};
        else if (route?.kind === "patch") base.wroteTo = {kind: "change", change: route.change, ...changes.get(route.change)};
        const value = address === null ? undefined : impact.values.find((candidate) => candidate.at.entry === address.entry && candidate.at.path === address.path);
        if (value !== undefined) {
            if (value.before !== undefined) base.before = value.before;
            if (value.after !== undefined) base.after = value.after;
        }
        return base as JsonValue;
    });
}

function revertMethod(services: Services): AgentToolImplementation {
    return method(services, "write", async (call, args, session, invocation) => {
        const target = String(args.revision);
        const reverted = await call("revert", {revision: target, withDependents: args.withDependents === true, ...writerOf(session, invocation), title: `还原 ${target}`});
        if (!reverted.ok) return worldFailed(reverted.failure, OBJECT_VOICE);
        return {text: `已还原：修订 ${reverted.value.revision}，版本 ${String(reverted.value.version)}。接着改先重读。`, details: {revision: reverted.value.revision, version: String(reverted.value.version)}};
    });
}

/** canon 自带十一个方法的实现，按工具 id。 */
export function canonObjectMethods(services: CanonAgentServices): Readonly<Record<string, AgentToolImplementation>> {
    return {
        [OBJECT_TOOL_IDS.query]: queryMethod(services),
        [OBJECT_TOOL_IDS.get]: getMethod(services),
        [OBJECT_TOOL_IDS.schema]: schemaMethod(services),
        [OBJECT_TOOL_IDS.history]: historyMethod(services),
        [OBJECT_TOOL_IDS.edit]: editMethod(services),
        [OBJECT_TOOL_IDS.revert]: revertMethod(services),
        ...canonOrchestrationMethods(services),
    };
}
