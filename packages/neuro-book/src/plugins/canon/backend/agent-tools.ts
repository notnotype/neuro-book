/**
 * canon 给 Agent 的四个工具（docs/specs/canon/agent-tools.md）：查名字、看条目树、读条目、改设定。找世界、解析名字、翻译改动与写入
 * 的先后在共用核心（`agent-core.ts`）里，这里只管工具的参数与给模型看的文字。
 *
 * 给模型看的是中文文字（`agent-text.ts`），有字数上限；机器可读的部分（码、修订、版本、id 对照）放 `details`。写入者由这里填
 * `{kind: "agent", session}`，模型改不了；请求 id 由会话 id 与这次调用的 `invocation` 合成（`callId` 只在一条回复里不重复）。
 */

import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {ContributionHandle, ContributionReceiver, PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {agentTool, TOOLS_POINT} from "@notnotype/nb-plugin-sdk/agent";
import type {AgentToolImplementation} from "@notnotype/nb-plugin-sdk/agent";
import type {ToolResult} from "@notnotype/nb-harness/kernel/contracts";

import {BOOK_PARAMETER, bookSubjects} from "nbook/shared/book-ref";
import {projectsKey} from "nbook/shared/projects";

import {descriptor} from "../plugin";
import {CANON_ENTRY_KINDS_POINT, entryKindsPoint, mergeEntryKinds} from "../shared/entry-kinds";
import type {EntryKindDeclaration} from "../shared/entry-kinds";
import {fieldsText} from "../shared/agent-fields";
import {CANON_CAUSAL_CHECKS_POINT, CANON_CAUSAL_CHECKS_PREFIX, causalChecksPoint, ON_CANON_CAUSAL_CHECKS} from "../shared/contracts";
import type {CausalChecks} from "../shared/contracts";
import {BLOCK_PAGE, candidateText, contextOf, entryOf, failed, head, publishEdits, resolveEntry, withWorld, worldFailed} from "./agent-core";
import type {Call, CanonAgentServices} from "./agent-core";
import {CANON_OBJECT_ACTIVATION, CANON_OBJECT_CONTRIBUTIONS, canonObjectMethods} from "./agent-object";
import {resolveField} from "./agent-names";
import {clip, impactText, WRITE_OPS} from "./agent-text";
import {ON_PROJECT_TEMPLATE_SECTIONS, PROJECT_TEMPLATE_SECTIONS_POINT} from "nbook/plugins/projects/shared/contracts";
import {canonTemplateSections, CANON_TEMPLATE_SECTION_CONTRIBUTIONS} from "./template-sections";

export const AGENT_TOOL_IDS = {lookup: "nbook.canon.lookup", tree: "nbook.canon.tree", read: "nbook.canon.read", write: "nbook.canon.write"} as const;

/** 读取位置的参数：初值，或某一章（章 id 或从 1 数的序号）的开头、末尾；不给时是最后一章末尾。 */
const AT = {
    description: "读取位置。\"initial\" 是最初：什么剧情都没套；{chapter, edge} 是某一章的开头（start）或末尾（end，缺省），chapter 写章 id 或从 1 数的序号；{before: 变更 id}、{after: 变更 id} 是某一拍之前、之后（拍要有先后；可另写 line 指世界线，缺省是那一拍所在的线）。不给时是最后一章末尾。",
    anyOf: [
        {type: "string", enum: ["initial"]},
        {type: "object", properties: {chapter: {type: ["string", "integer"]}, edge: {type: "string", enum: ["start", "end"]}}, required: ["chapter"], additionalProperties: false},
        {type: "object", properties: {before: {type: "string"}, line: {type: "string"}}, required: ["before"], additionalProperties: false},
        {type: "object", properties: {after: {type: "string"}, line: {type: "string"}}, required: ["after"], additionalProperties: false},
    ],
} as const;

const lookup = agentTool(AGENT_TOOL_IDS.lookup, {
    providerName: "canon_lookup",
    summary: {"zh-CN": "按名字找设定条目", "en-US": "Finds canon entries by name or alias."},
    description: "按名字或别名查设定条目，给出 id、种类、启用的模块与简介。写入前先用它把名字换成 id；没找到时列出名字相近的条目。",
    parameters: {type: "object", properties: {names: {type: "array", items: {type: "string"}, minItems: 1, maxItems: 20}, at: AT, project: BOOK_PARAMETER}, required: ["names"], additionalProperties: false},
    // 2：加可选参数 project（指明一本书，w00043 t34）。
    version: "2",
    book: true,
    effect: "read",
    concurrency: "shared",
    group: "设定",
    defaultForAll: true,
    // 开放给外部 Agent 经命令行调用；写工具靠写入层的请求 id 去重，同一调用号重发不重复写入（nbook.agent/external）。
    external: true,
});

const tree = agentTool(AGENT_TOOL_IDS.tree, {
    providerName: "canon_tree",
    summary: {"zh-CN": "看设定条目的目录", "en-US": "Lists canon entries as a tree."},
    description: "看设定条目树的一层：id、名字、种类、有没有子条目。parent 写条目的 id 或名字，不给是最上层；cursor 续读下一页。",
    parameters: {type: "object", properties: {parent: {type: "string"}, limit: {type: "integer", minimum: 1, maximum: 50}, cursor: {type: "string"}, at: AT, project: BOOK_PARAMETER}, additionalProperties: false},
    // 2：加可选参数 project（w00043 t34）。
    version: "2",
    book: true,
    effect: "read",
    concurrency: "shared",
    group: "设定",
    defaultForAll: true,
    // 开放给外部 Agent 经命令行调用；写工具靠写入层的请求 id 去重，同一调用号重发不重复写入（nbook.agent/external）。
    external: true,
});

const read = agentTool(AGENT_TOOL_IDS.read, {
    providerName: "canon_read",
    summary: {"zh-CN": "读一个设定条目", "en-US": "Reads one canon entry."},
    description: [
        "读一个设定条目。第一行给出位置与版本（写入时把版本原样带给 canon_write 的 version）。",
        "show 缺省 [\"fields\"]：每个模块的字段、值、种类与可取的值；\"text\"：主文字（每块前面方括号里是块 id，标签带着这个位置上的值，见 canon_write）；\"origins\"：field 这个字段的值是怎么来的；\"history\"：最近的修订。",
        "field 写“模块.字段”，只读这一个字段（列表读全）；写 \"text[块 id]\" 只读主文字的这一块，长的分页，cursor 续读。",
    ].join("\n"),
    parameters: {
        type: "object",
        properties: {entry: {type: "string"}, at: AT, mode: {type: "string", enum: ["actual", "planned"]}, show: {type: "array", items: {type: "string", enum: ["fields", "text", "origins", "history"]}}, field: {type: "string"}, cursor: {type: "string"}, project: BOOK_PARAMETER},
        required: ["entry"],
        additionalProperties: false,
    },
    // 2：主文字换成标签写法，读到的是带值写法（w00055 t02）。3：加可选参数 project（w00043 t34）。
    version: "3",
    book: true,
    effect: "read",
    concurrency: "shared",
    group: "设定",
    defaultForAll: true,
    // 开放给外部 Agent 经命令行调用；写工具靠写入层的请求 id 去重，同一调用号重发不重复写入（nbook.agent/external）。
    external: true,
});

const write = agentTool(AGENT_TOOL_IDS.write, {
    providerName: "canon_write",
    summary: {"zh-CN": "改设定条目，几处一起生效", "en-US": "Edits canon entries; the changes in one call apply together."},
    description: [
        "改设定：一次写入（一条修订）里改几处，全部生效或整批不生效。作者能在改动记录里看到、还原。",
        "version：canon_read 或 canon_lookup 第一行的版本，原样带回；读过之后世界变了会被拒（stale-read），重读再写。只建新条目时可以不给。",
        "intent：\"setting\"（缺省）是改设定，写回给出这个值的那条记录；\"story\" 是在 at 那一章记一条剧情变化（某章发生了什么）。",
        ...WRITE_OPS,
        "还原一次修订：不写 edits，写 revert: {revision, withDependents}。",
    ].join("\n"),
    parameters: {
        type: "object",
        properties: {
            version: {type: "string"},
            title: {type: "string", maxLength: 60},
            why: {type: "string"},
            intent: {type: "string", enum: ["setting", "story"]},
            at: AT,
            edits: {type: "array", minItems: 1, maxItems: 30, items: {type: "object", properties: {op: {type: "string"}}, required: ["op"], additionalProperties: true}},
            revert: {type: "object", properties: {revision: {type: "string"}, withDependents: {type: "boolean"}}, required: ["revision"], additionalProperties: false},
            project: BOOK_PARAMETER,
        },
        required: ["title"],
        additionalProperties: false,
    },
    // 2：主文字换成标签写法，交回的文字去值后写入（w00055 t02）。3：改法清单写出 precision 的取值（w00039 t53）。4：加可选参数 project（w00043 t34）。
    version: "4",
    book: true,
    effect: "write",
    concurrency: "exclusive",
    strict: false,
    group: "设定",
    defaultForAll: true,
    // 开放给外部 Agent 经命令行调用；写工具靠写入层的请求 id 去重，同一调用号重发不重复写入（nbook.agent/external）。
    external: true,
});

/* ---------- 工具 ---------- */

type Services = CanonAgentServices;

function lookupTool(services: Services): AgentToolImplementation {
    return {
        subjects: bookSubjects,
        create: (session) => ({
            execute: async (args, ctx) => withWorld(services, session, args, ctx.signal, "read", async (call) => {
                const context = await contextOf(call, args.at, services.entryKinds());
                if ("text" in context) return context;
                const lines: string[] = [];
                let version = 0;
                let digest = "";
                for (const name of (args.names as string[]).slice(0, 20)) {
                    const found = await call("findEntries", {query: name, position: context.position, limit: 10});
                    if (!found.ok) return worldFailed(found.failure);
                    version = found.value.version;
                    digest = (found.value as {inputDigest?: string}).inputDigest ?? "";
                    const exact = found.value.items.filter((item) => item.name === name || item.matchedAlias === name).slice(0, 5);
                    if (exact.length === 0) {
                        lines.push(`“${name}”：没有这个名字的条目${found.value.items.length === 0 ? "" : `；名字相近的：${found.value.items.slice(0, 3).map(candidateText).join("；")}`}`);
                        continue;
                    }
                    for (const item of exact) {
                        const entry = await entryOf(context, item.id);
                        const groups = "view" in entry ? Object.keys(entry.view.namespaces).map((namespace) => context.components.find((type) => type.namespace === namespace)?.label ?? namespace).join("、") : "";
                        const summary = "view" in entry && entry.view.summary !== "" ? `｜${entry.view.summary}` : "";
                        const aliases = "view" in entry && entry.view.aliases.length > 0 ? `（别名：${entry.view.aliases.join("、")}）` : "";
                        lines.push(`“${name}”：${item.id} ${item.kind}「${item.name}」${aliases}｜模块：${groups || "无"}${summary}`.slice(0, 160));
                    }
                }
                return {text: clip(`${head(context, version, digest)}\n${lines.join("\n")}`, 3000, "少查几个名字"), details: {version}};
            }),
        }),
    };
}

function treeTool(services: Services): AgentToolImplementation {
    return {
        subjects: bookSubjects,
        create: (session) => ({
            execute: async (args, ctx) => withWorld(services, session, args, ctx.signal, "read", async (call) => {
                const context = await contextOf(call, args.at, services.entryKinds());
                if ("text" in context) return context;
                let parent: string | null = null;
                if (typeof args.parent === "string" && args.parent !== "") {
                    const resolved = await resolveEntry(context, args.parent, new Map());
                    if ("problem" in resolved) return failed("not-found", resolved.problem);
                    parent = resolved.id;
                }
                const page = await call("tree", {parent, position: context.position, limit: typeof args.limit === "number" ? Math.min(args.limit, 50) : 30, ...(typeof args.cursor === "string" ? {cursor: args.cursor} : {})});
                if (!page.ok) return worldFailed(page.failure);
                const lines = page.value.items.map((item) => `${item.id} ${item.nameAt ?? item.name} [${item.type}]${item.hasChildren ? " 有子条目" : ""}${item.deleted ? " 已删除" : item.appeared === false ? " 还没出场" : ""}`);
                const more = page.value.cursor === undefined ? "" : `\n还有 ${String(page.value.remaining)} 项，cursor: ${page.value.cursor}`;
                return {text: clip(`${head(context, page.value.version, (page.value as {inputDigest?: string}).inputDigest ?? "")}\n${lines.join("\n") || "（这一层没有条目）"}${more}`, 3000, "用 cursor 续读"), details: {version: page.value.version}};
            }),
        }),
    };
}

/** 渲染给 Agent 的一块（nb-canon 的 `AgentBlock`）。 */
interface AgentBlockView {
    readonly id: string;
    readonly text: string;
    readonly error?: {readonly message: string; readonly line?: number; readonly column?: number};
}

/** 读到的一块：方括号里是块 id；出错的块标出来并带原因（canon.rendering 输出 14），里面的标签没有值。 */
const blockLine = (block: AgentBlockView): string => `[${block.id}]${block.error === undefined ? "" : `（出错：${block.error.message}，第 ${String(block.error.line ?? 1)} 行；这一块照原文给，标签没有值）`} ${block.text}`;

function readTool(services: Services): AgentToolImplementation {
    return {
        subjects: bookSubjects,
        create: (session) => ({
            execute: async (args, ctx) => withWorld(services, session, args, ctx.signal, "read", async (call) => {
                const context = await contextOf(call, args.at, services.entryKinds());
                if ("text" in context) return context;
                const resolved = await resolveEntry(context, String(args.entry), new Map());
                if ("problem" in resolved) return failed("not-found", resolved.problem);
                const mode = args.mode === "planned" ? "planned" : "actual";
                const read = await call("entry", {id: resolved.id, position: context.position, mode});
                if (!read.ok) return worldFailed(read.failure);
                const view = read.value.view;
                if (view === null) return failed("not-found", `条目 ${resolved.id} 不存在。`);
                const declarations = read.value.declarations ?? {};
                const show = Array.isArray(args.show) && args.show.length > 0 ? (args.show as string[]) : ["fields"];
                const parts: string[] = [`${head(context, read.value.version, (read.value as {inputDigest?: string}).inputDigest ?? "")}`, `${resolved.id}「${view.name}」${view.deleted ? "（已删除）" : view.appeared ? "" : "（还没出场）"}${view.aliases.length > 0 ? ` 别名：${view.aliases.join("、")}` : ""}${view.summary === "" ? "" : `\n简介：${view.summary}`}`];
                let field: string | undefined;
                if (typeof args.field === "string") {
                    const address = resolveField(args.field, view, declarations, context.components);
                    if ("problem" in address) return failed("unknown-field", address.problem);
                    field = address.path;
                }
                // 只读主文字的一块（`text[b1]`）：整块分页给，`cursor` 是从第几个字续读（长的块整篇读时会被截断）。
                if (field?.startsWith("text[") === true) {
                    const id = field.slice("text[".length, -1);
                    const rendered = await call("render", {entry: resolved.id, position: context.position, mode, audience: "agent", block: id});
                    if (!rendered.ok) return worldFailed(rendered.failure);
                    const block = ((rendered.value?.blocks ?? []) as AgentBlockView[]).find((candidate) => candidate.id === id);
                    if (block === undefined) return failed("unknown-field", `没有块 ${id}；块 id 见 show: ["text"] 里的方括号。`);
                    const from = typeof args.cursor === "string" && /^\d+$/u.test(args.cursor) ? Number(args.cursor) : 0;
                    const page = block.text.slice(from, from + BLOCK_PAGE);
                    const rest = block.text.length - from - page.length;
                    parts.push(`${blockLine({...block, text: page})}${rest > 0 ? `\n……（这一块共 ${String(block.text.length)} 字，后面还有 ${String(rest)} 字：cursor "${String(from + page.length)}" 续读。这么长的块用 replace 改局部）` : ""}`);
                    return {text: parts.join("\n\n"), details: {version: read.value.version, entry: resolved.id}};
                }
                if (show.includes("fields")) parts.push(fieldsText(view, declarations, context.components, field === undefined ? {} : {field}));
                const limit = show.includes("text") && show.length === 1 ? 4000 : 6000;
                if (show.includes("text")) {
                    const rendered = await call("render", {entry: resolved.id, position: context.position, mode, audience: "agent"});
                    if (!rendered.ok) return worldFailed(rendered.failure);
                    const blocks = (rendered.value?.blocks ?? []) as AgentBlockView[];
                    // 一块要么整块给，要么只写它多长、怎么单独读：不在块中间截断。照截断的文字整段写回（set text[块]）会丢掉没读到的字。
                    let room = limit - parts.join("\n\n").length - "\n\n主文字：\n".length;
                    const lines = blocks.map((block) => {
                        const whole = blockLine(block);
                        const line = whole.length < room ? whole : `[${block.id}] 这一块共 ${String(block.text.length)} 字，这里放不下：用 field: "text[${block.id}]" 读`;
                        room -= line.length + 1;
                        return line;
                    });
                    parts.push(`主文字：\n${lines.join("\n") || "（没有主文字）"}`);
                }
                if (show.includes("origins")) {
                    if (field === undefined) return failed("unknown-field", "show 含 origins 时要给 field。");
                    const origins = await call("origins", {at: {entry: resolved.id, path: field}, position: context.position, mode, limit: 15, ...(typeof args.cursor === "string" ? {cursor: args.cursor} : {})});
                    if (!origins.ok) return worldFailed(origins.failure);
                    const steps = origins.value.items.map((step) => `- ${JSON.stringify(step)}`.slice(0, 200));
                    parts.push(`${field} 的来历（从最近一步往前，共 ${String(origins.value.total)} 步）：\n${steps.join("\n")}${origins.value.initial === null ? "" : `\n- 最初：${JSON.stringify(origins.value.initial.value)}`}${origins.value.cursor === undefined ? "" : `\n更早的：cursor ${origins.value.cursor}`}`);
                }
                if (show.includes("history")) {
                    const revisions = await call("revisions", {filter: {entry: resolved.id}, limit: 10});
                    if (!revisions.ok) return worldFailed(revisions.failure);
                    parts.push(`最近的修订：\n${revisions.value.items.map((revision) => `- ${revision.id} 版本 ${String(revision.version)}｜${revision.by.kind === "author" ? "作者" : revision.by.kind === "agent" ? "Agent" : revision.by.kind}｜${revision.title}`).join("\n") || "（没有）"}`);
                }
                return {text: clip(parts.join("\n\n"), limit, show.includes("text") ? "主文字用 field: \"text[块 id]\" 一块一块读" : "用 field 只读一个字段"), details: {version: read.value.version, entry: resolved.id}};
            }),
        }),
    };
}

/**
 * 写入成功的回话（输出 11）。新建条目的代号到 id 取自修订的 `idMap`：临时 id 是“tmp:代号”，没写代号的是“#第几项”。
 * 重发同一次调用时没有“后面还有几条记录”（那是写入那一刻算的）。
 */
async function writtenReply(call: Call, written: {readonly revision: string; readonly version: number; readonly repeated: boolean; readonly laterRecords?: number; readonly groups?: ReadonlyMap<string, readonly string[]>; readonly note?: string}): Promise<ToolResult> {
    const read = await call("revision", {id: written.revision});
    const revision = read.ok ? read.value.revision : null;
    const ids = revision?.idMap ?? {};
    // 新建的条目带了哪几个模块：没写 components 时套的是种类的默认，模型要看得到套上了什么。
    const created = Object.entries(ids).map(([tmp, id]) => {
        const key = tmp.startsWith("tmp:") ? tmp.slice("tmp:".length) : tmp;
        const groups = written.groups?.get(tmp);
        const carried = groups === undefined ? "" : groups.length === 0 ? "（没有模块）" : `（模块：${groups.join("、")}）`;
        return `${key.startsWith("#") ? `第 ${key.slice(1)} 项` : key} → ${id}${carried}`;
    });
    const impact = revision === null ? "" : impactText(revision.impact, (entry) => entry);
    const text = [
        // 不在这里给新的读取戳：写入之后另查一次状态，两步之间别人的写入会被算成模型读过（staleRead 就拦不住了）。
        `已写入：修订 ${written.revision}，版本 ${String(written.version)}${written.repeated ? "（同一次调用重发，返回第一次的结果）" : ""}。接着改要先用 canon_read 重读，拿新的版本。`,
        created.length === 0 ? "" : `新建：${created.join("；")}`,
        impact === "" ? "" : `带来的变化：\n${impact}`,
        written.laterRecords !== undefined && written.laterRecords > 0 ? `后面还有 ${String(written.laterRecords)} 条记录改过同一处，看一眼是否也要改。` : "",
        written.note ?? "",
    ].filter((line) => line !== "").join("\n");
    return {text: clip(text, 1500, "看改动记录"), details: {revision: written.revision, version: written.version, ids: {...ids}}};
}

function writeTool(services: Services): AgentToolImplementation {
    return {
        subjects: bookSubjects,
        create: (session) => ({
            execute: async (args, ctx) => withWorld(services, session, args, ctx.signal, "write", async (call): Promise<ToolResult> => {
                const context = await contextOf(call, args.at, services.entryKinds(), true);
                if ("text" in context) return context;
                const by = {kind: "agent" as const, session: session.sessionId};
                const requestId = `agent:${session.sessionId}:${ctx.invocation}`;
                const title = typeof args.title === "string" && args.title.trim() !== "" ? args.title.trim().slice(0, 60) : "Agent 改设定";
                if (typeof args.revert === "object" && args.revert !== null) {
                    const target = args.revert as {revision: string; withDependents?: boolean};
                    const reverted = await call("revert", {revision: target.revision, withDependents: target.withDependents === true, requestId, by, title});
                    if (!reverted.ok) return worldFailed(reverted.failure);
                    return {text: `已还原：修订 ${reverted.value.revision}，版本 ${String(reverted.value.version)}。`, details: {revision: reverted.value.revision, version: reverted.value.version}};
                }
                const outcome = await publishEdits(context, {
                    by,
                    requestId,
                    title,
                    ...(typeof args.why === "string" ? {why: args.why} : {}),
                    intent: args.intent === "story" ? "story" : "creative",
                    version: args.version,
                    edits: args.edits,
                    maxEdits: 30,
                });
                if ("text" in outcome) return outcome;
                if (outcome.kind === "repeated") return writtenReply(call, {revision: outcome.revision, version: outcome.version, repeated: true});
                const valueNote = outcome.notes.length === 0 ? "" : `文字里的值不写入：${[...new Set(outcome.notes)].join("；")}。`;
                if (outcome.kind === "unchanged") return {text: ["主文字没有改动：去掉读到的值以后与现在相同，没有写入。", valueNote].filter((line) => line !== "").join("\n"), details: {unchanged: true}};
                // 工具不要预览（请求里没有 `preview`），走不到这里。
                if (outcome.kind === "preview") throw new Error("canon_write never previews");
                return writtenReply(call, {revision: outcome.revision, version: outcome.version, repeated: outcome.repeated, groups: outcome.groups, ...(outcome.laterRecords === undefined ? {} : {laterRecords: outcome.laterRecords}), ...(valueNote === "" ? {} : {note: valueNote})});
            }, true),
        }),
    };
}

/** 四个工具的实现，按工具 id。 */
export function canonAgentTools(services: CanonAgentServices): Readonly<Record<string, AgentToolImplementation>> {
    return {[AGENT_TOOL_IDS.lookup]: lookupTool(services), [AGENT_TOOL_IDS.tree]: treeTool(services), [AGENT_TOOL_IDS.read]: readTool(services), [AGENT_TOOL_IDS.write]: writeTool(services)};
}

/** 四个工具的声明（贡献点上的），测试与文档核对用。 */
export const CANON_AGENT_TOOL_CONTRIBUTIONS = [lookup.contribution, tree.contribution, read.contribution, write.contribution] as const;

/**
 * canon 的服务端入口：只贡献 Agent 的四个工具与 eval 的对象 `canon` 的六个方法（`agent-object.ts`）。服务端把内置插件都列为必需（server/start.ts），入口随启动激活；激活事件给不必需它的
 * 场地用，第一次调到工具才激活。依赖项目登记（可选）：只装了 canon 的测试场地里没有它，工具回“这个实例没有项目登记”。
 */
export const canonServerPlugin: PluginDefinition = {
    id: descriptor.id,
    // 种类的登记是顶层声明，服务端实例里也要定义贡献点才登记（plugin-manifest.md 输出 10、11）。
    contributionPoints: [entryKindsPoint, causalChecksPoint],
    activationEventPrefixes: [CANON_CAUSAL_CHECKS_PREFIX],
    entries: [defineEntry({
        id: "server",
        location: "server",
        activationEvents: [lookup.activationEvent, tree.activationEvent, read.activationEvent, write.activationEvent, ...CANON_OBJECT_ACTIVATION, ON_PROJECT_TEMPLATE_SECTIONS],
        dependencies: [{key: projectsKey, required: false}],
        receives: [CANON_CAUSAL_CHECKS_POINT],
        contributions: [...CANON_AGENT_TOOL_CONTRIBUTIONS, ...CANON_OBJECT_CONTRIBUTIONS, ...CANON_TEMPLATE_SECTION_CONTRIBUTIONS],
        activate: async (context) => {
            const projects = await context.services.resolve(projectsKey);
            const causalProviders = new Map<ContributionHandle<Record<string, never>, CausalChecks>, CausalChecks>();
            const causalReceiver: ContributionReceiver<Record<string, never>, CausalChecks> = {
                published: (handle) => {
                    causalProviders.set(handle, handle.implementation());
                },
                revoke: (handle) => {
                    causalProviders.delete(handle);
                },
            };
            const services: Services = {
                projects: projects.status === "resolved" ? projects.instance : null,
                remote: context.remote,
                entryKinds: () => mergeEntryKinds(context.declarations.list<EntryKindDeclaration>(CANON_ENTRY_KINDS_POINT)),
                causalChecks: async () => {
                    if (causalProviders.size === 0 && context.declarations.list(CANON_CAUSAL_CHECKS_POINT).length > 0) {
                        await context.activation.trigger(ON_CANON_CAUSAL_CHECKS, {signal: context.signal});
                    }
                    return causalProviders.values().next().value ?? null;
                },
            };
            return {
                receivers: {[CANON_CAUSAL_CHECKS_POINT]: causalReceiver},
                contributions: {[TOOLS_POINT]: {...canonAgentTools(services), ...canonObjectMethods(services)}, [PROJECT_TEMPLATE_SECTIONS_POINT]: canonTemplateSections},
            };
        },
    })],
};
