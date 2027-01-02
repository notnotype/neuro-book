/**
 * 创作闭环的四个方法（docs/specs/canon/agent-tools.md 输出 23h）：动笔前取写前简报（`brief`）、按一个人的视角核对他知道什么
 * （`viewpoint`）、写完以后体检（`runCheck`、`checkRecord`）。
 *
 * - 视角的句柄在项目进程里占着一张视图：拿到以后必定关掉，调用中止、中途失败也一样。所以开与关都不带调用方的信号——开的回话丢了
 *   就不知道要关哪个。
 * - 名字在视角之内查：按作者的全书目录去查，等于告诉看的人“有这么一件他不知道的事”。看的人自己除外，他由调用方指定。
 * - 体检要几分钟、花钱，跑起来以后不随调用方中止（plot.checks 输出 7）：它自己拿一份租约，跑完才还；调用方中止只是不再等。
 */

import {Type} from "typebox";

import type {AgentToolImplementation} from "@notnotype/nb-plugin-sdk/agent";
import type {ToolResult} from "@notnotype/nb-harness/kernel/contracts";
import type {ReadPosition} from "@notnotype/nb-canon/schema";

import type {CanonFailure} from "nbook/plugins/canon/shared/contracts";
import {BookParameter, bookSubjects} from "nbook/shared/book-ref";

import type {CheckFinding, CheckRecord, PlotChecksOutputs} from "../shared/checks";
import {ENTRY_TYPES, PLOT_PLUGIN_ID} from "../shared/declarations";
import {AnyRecord, At, failed, failureResult, json, latestPosition, parseAt, plotObjectTool, READ_CODES, resolveChapter, resolveEntryId, stampText, withProject, WRITE_CODES} from "./agent-plot-common";
import type {PlotAgentServices, ProjectCalls} from "./agent-plot-common";

export const LOOP_TOOL_IDS = {
    brief: `${PLOT_PLUGIN_ID}.agent.brief`,
    viewpoint: `${PLOT_PLUGIN_ID}.agent.viewpoint`,
    checkRecord: `${PLOT_PLUGIN_ID}.agent.checkRecord`,
    runCheck: `${PLOT_PLUGIN_ID}.agent.runCheck`,
} as const;

const DEFAULT_TARGET_WORDS = 3000;
const ENTRIES_MAX = 50;
const NAMES_MAX = 200;
const KNOWING_MAX = 12;
const ROWS_DEFAULT = 50;
const ROWS_MAX = 500;
const FINDINGS_MAX = 100;
const UNASKED_MAX = 100;
/** 开关视角各自的时限：不随调用方中止，也不能无限等。 */
const HANDLE_TIMEOUT_MS = 15_000;
/** 一次体检最多等这么久；检查本身有自己的收口，这里只防链路一直不回。 */
const CHECK_TIMEOUT_MS = 60 * 60_000;
/** 记住最近几次成功体检的调用号，重发同一次调用时交回原来的结果，不再花一次钱。 */
const RUNS_KEPT = 50;

const CHECK_CODES = ["plot-check-unavailable", "plot-check-busy", "plot-check-failed", "plot-check-cancelled", "chapter-empty", "storage-unavailable"] as const;

const Chapter = Type.Union([Type.String({minLength: 1}), Type.Integer({minimum: 1})], {description: "章 id，或从 1 数的序号"});

const briefDecl = plotObjectTool(
    LOOP_TOOL_IDS.brief,
    "brief",
    "动笔写一章之前取写前简报：这一场的秘密怎么写、在场的人知道什么、场景条件、称谓、伏笔、决策、读者已经知道什么、上一章末尾。细纲段缺省从这一章的节拍现算，带上作者写的注释；你另写了细纲才传 outline，传了就只用你的、不带注释。targetWords 缺省 3000。",
    "read",
    Type.Object({
        chapter: Chapter,
        outline: Type.Optional(Type.String({maxLength: 200_000})),
        targetWords: Type.Optional(Type.Integer({minimum: 1})),
        limits: Type.Optional(Type.Record(Type.String(), Type.Integer({minimum: 1}), {description: "各段的字数上限，键是段名；超出的列在 omitted 里"})),
        project: BookParameter,
    }, {additionalProperties: false}),
    AnyRecord,
    READ_CODES,
    true,
);
const viewpointDecl = plotObjectTool(
    LOOP_TOOL_IDS.viewpoint,
    "viewpoint",
    "按一个人在某个位置上的视角读：他读得到的条目、他的经历、他知道别人知道什么。他不知道的秘密只给占位、误信的只给他以为的那句，按名字也找不到。写对话与心理之前用它核对。viewer 写 null 是没有看的人，保密的一律读不到。",
    "read",
    Type.Object({
        viewer: Type.Union([Type.String({minLength: 1}), Type.Null()], {description: "看的人：人物或组织的 id 或名字；null 是没有看的人"}),
        at: At,
        line: Type.Optional(Type.String({minLength: 1, description: "世界线；不写按 at 那一章讲的线"})),
        purpose: Type.Optional(Type.String({minLength: 1, maxLength: 200, description: "记进视图审计的用途"})),
        entries: Type.Optional(Type.Array(Type.String({minLength: 1}), {maxItems: ENTRIES_MAX, description: "要读的条目：id 或名字"})),
        names: Type.Optional(Type.Array(Type.String({minLength: 1}), {maxItems: NAMES_MAX, description: "只查这些名字在他眼里指谁"})),
        includeExperience: Type.Optional(Type.Boolean({description: "带上他到这个位置为止的经历"})),
        knowingWho: Type.Optional(Type.Array(Type.String({minLength: 1}), {maxItems: KNOWING_MAX, description: "他知道这些人知道什么：id 或名字，写他自己就是他自己的知情"})),
        limit: Type.Optional(Type.Integer({minimum: 1, maximum: ROWS_MAX, description: "经历与知情各至多给几条，缺省 50"})),
        project: BookParameter,
    }, {additionalProperties: false}),
    AnyRecord,
    [...READ_CODES, "no-viewer", "view-denied"],
    true,
);
const checkRecordDecl = plotObjectTool(
    LOOP_TOOL_IDS.checkRecord,
    "checkRecord",
    "读一章的体检记录：在不在跑、记录有效还是过期、发现（带原句）、没问的、引文对不上几条、用了多少模型。只读，不调模型。",
    "read",
    Type.Object({chapter: Chapter, project: BookParameter}, {additionalProperties: false}),
    AnyRecord,
    [...READ_CODES, ...CHECK_CODES],
    true,
);
const runCheckDecl = plotObjectTool(
    LOOP_TOOL_IDS.runCheck,
    "runCheck",
    "对写完的一章跑一次体检（调模型，通常几分钟）：查穿帮、提前泄底、违反写作指示与已定决策、正文里新冒出来的事。只报告，不改正文也不改设定。followUps 填记录里 unasked 的 id，只补问这几条。action 写 cancel 取消正在跑的。",
    "write",
    Type.Object({
        chapter: Chapter,
        followUps: Type.Optional(Type.Array(Type.String(), {maxItems: 500, description: "补问清单：checkRecord 的 unasked 里的 id"})),
        action: Type.Optional(Type.Union([Type.Literal("run"), Type.Literal("cancel")])),
        project: BookParameter,
    }, {additionalProperties: false}),
    AnyRecord,
    [...WRITE_CODES, ...CHECK_CODES],
    true,
);

const DECLS = [briefDecl, viewpointDecl, checkRecordDecl, runCheckDecl] as const;
export const LOOP_CONTRIBUTIONS = DECLS.map((decl) => decl.contribution);
export const LOOP_ACTIVATION = DECLS.map((decl) => decl.activationEvent);

/* ---------- 共用 ---------- */

interface ChapterRef {
    readonly id: string;
    readonly title: string;
    readonly version: number;
    readonly stamp: string;
}

async function chapterOf(calls: ProjectCalls, raw: unknown): Promise<ChapterRef | ToolResult> {
    const chapters = await calls.world("chapters", {});
    if (!chapters.ok) return failureResult(chapters.failure);
    const {items, version, inputDigest} = chapters.value;
    const id = resolveChapter(raw, items);
    if (id === null) return failed("chapter-not-found", `没有这一章：${String(raw)}。章写 id 或从 1 数的序号，共 ${String(items.length)} 章。`);
    const chapter = items.find((item) => item.id === id)!;
    return {id, title: chapter.title ?? `第 ${String(chapter.index + 1)} 章`, version, stamp: stampText(version, inputDigest)};
}

const isResult = (value: ChapterRef | ToolResult): value is ToolResult => "text" in value;

/* ---------- brief ---------- */

function briefMethod(services: PlotAgentServices): AgentToolImplementation {
    return {
        subjects: bookSubjects,
        create: (session) => ({
            execute: async (args, ctx) => withProject(services, session, args, ctx.signal, "read", async (calls) => {
                const chapter = await chapterOf(calls, args.chapter);
                if (isResult(chapter)) return chapter;
                const read = await calls.plot("brief", {
                    chapter: chapter.id,
                    ...(typeof args.outline === "string" ? {outline: args.outline} : {}),
                    targetWords: typeof args.targetWords === "number" ? args.targetWords : DEFAULT_TARGET_WORDS,
                    ...(args.limits === undefined ? {} : {limits: args.limits as Record<string, number>}),
                });
                if (!read.ok) return failureResult(read.failure);
                const {text, common, parts, hints, record, version} = read.value as {text: string; common: unknown; parts: unknown; hints: readonly unknown[]; record: {readonly omitted: readonly unknown[]} & Record<string, unknown>; version: number};
                const {omitted, ...inputs} = record;
                // 两次读之间世界可能变了：摘要只在版本相同时才是这一版的。
                const stamp = version === chapter.version ? chapter.stamp : stampText(version);
                return {
                    text: `写前简报：${chapter.title}，共 ${String([...text].length)} 字，提示 ${String(hints.length)} 条，省略 ${String(omitted.length)} 处｜版本：${stamp}`,
                    details: json({chapter: chapter.id, title: chapter.title, version: stamp, text, common, parts, hints, omitted, inputs}),
                };
            }),
        }),
    };
}

/* ---------- viewpoint ---------- */

const ENTRY_ID = /^e\d+$/u;

/** 看的人的位置：`line` 与 `at.line` 说的是同一件事，写了两个又不同就不知道听谁的。 */
function untilOf(at: ReadPosition, line: unknown): ReadPosition | null {
    if (typeof line !== "string" || at.kind === "initial") return at;
    if (at.line !== undefined && at.line !== line) return null;
    return {...at, line};
}

/** 读一串分页的结果，到 `limit` 条为止；还有没读的标 `more`。 */
async function rowsOf(read: (page: {readonly cursor?: string; readonly limit: number}) => ReturnType<ProjectCalls["plot"]>, limit: number): Promise<{readonly items: unknown[]; readonly more: boolean; readonly first: Record<string, unknown>} | CanonFailure> {
    const items: unknown[] = [];
    let first: Record<string, unknown> | undefined;
    let cursor: string | undefined;
    do {
        const page = await read({limit: limit - items.length, ...(cursor === undefined ? {} : {cursor})});
        if (!page.ok) return page.failure;
        first ??= page.value;
        items.push(...(page.value.items as unknown[]));
        cursor = page.value.cursor as string | undefined;
    } while (cursor !== undefined && items.length < limit);
    return {items, more: cursor !== undefined, first: first};
}

function viewpointMethod(services: PlotAgentServices): AgentToolImplementation {
    return {
        subjects: bookSubjects,
        create: (session) => ({
            execute: async (args, ctx) => withProject(services, session, args, ctx.signal, "read", async (calls) => {
                const {world, plot} = calls;
                const chapters = await world("chapters", {});
                if (!chapters.ok) return failureResult(chapters.failure);
                const at = parseAt(args.at, chapters.value.items) ?? latestPosition(chapters.value.items);
                if (typeof at === "string") return failed("bad-position", at);
                const until = untilOf(at, args.line);
                if (until === null) return failed("bad-position", "line 与 at.line 写了两条不同的世界线，只写一个。");

                const knowingWho = (args.knowingWho ?? []) as readonly string[];
                if (args.viewer === null && (args.includeExperience === true || knowingWho.length > 0)) return failed("no-viewer", "viewer 是 null 时没有经历与知情可读；写一个人物，或去掉 includeExperience 与 knowingWho。");
                let viewer: string | null = null;
                if (typeof args.viewer === "string") {
                    const resolved = await resolveEntryId(world, args.viewer, until, new Map(), [ENTRY_TYPES.person, ENTRY_TYPES.organization]);
                    if ("error" in resolved) return failed("not-found", resolved.error);
                    viewer = resolved.id;
                }

                const opened = await plot("openViewpoint", {viewer, until, purpose: typeof args.purpose === "string" ? args.purpose : "agent-viewpoint", ...(typeof args.line === "string" ? {line: args.line} : {})}, {timeout: HANDLE_TIMEOUT_MS});
                if (!opened.ok) return failureResult(opened.failure);
                const handle = opened.value.handle as string;
                try {
                    if (ctx.signal.aborted) return failed("cancelled", "调用已取消。");
                    return await readViewpoint(calls, handle, {
                        viewer,
                        until,
                        version: stampText(chapters.value.version, chapters.value.inputDigest),
                        entries: (args.entries ?? []) as readonly string[],
                        names: (args.names ?? []) as readonly string[],
                        experience: args.includeExperience === true,
                        knowingWho,
                        limit: typeof args.limit === "number" ? args.limit : ROWS_DEFAULT,
                    });
                } finally {
                    // 关不掉时（项目实例已经没了）句柄随它一起失效，不拿这个盖掉读到的结果。
                    await plot("closeViewpoint", {handle}, {timeout: HANDLE_TIMEOUT_MS}).catch(() => undefined);
                }
            }),
        }),
    };
}

interface ViewpointQuery {
    readonly viewer: string | null;
    readonly until: ReadPosition;
    readonly version: string;
    readonly entries: readonly string[];
    readonly names: readonly string[];
    readonly experience: boolean;
    readonly knowingWho: readonly string[];
    readonly limit: number;
}

async function readViewpoint({plot}: ProjectCalls, handle: string, query: ViewpointQuery): Promise<ToolResult> {
    const unresolved = [...new Set([...query.entries, ...query.knowingWho].filter((raw) => !ENTRY_ID.test(raw)))];
    const wanted = [...new Set([...query.names, ...unresolved])];
    const found = new Map<string, readonly string[]>();
    for (let from = 0; from < wanted.length; from += NAMES_MAX) {
        const read = await plot("viewpointLookup", {handle, names: wanted.slice(from, from + NAMES_MAX)});
        if (!read.ok) return failureResult(read.failure);
        for (const [name, ids] of Object.entries(read.value)) found.set(name, ids as readonly string[]);
    }
    /** 名字在他眼里指谁：找不到与指着几个都逐项交代，不让整次调用失败。 */
    const locate = (raw: string): {readonly id: string} | {readonly error: "not-found" | "ambiguous"; readonly candidates?: readonly string[]} => {
        if (ENTRY_ID.test(raw)) return {id: raw};
        const ids = found.get(raw) ?? [];
        if (ids.length === 1) return {id: ids[0]!};
        return ids.length === 0 ? {error: "not-found"} : {error: "ambiguous", candidates: ids};
    };

    const entries: Record<string, unknown>[] = [];
    for (const raw of query.entries) {
        const at = locate(raw);
        if ("error" in at) {
            entries.push({ref: raw, ...at});
            continue;
        }
        const read = await plot("viewpointEntry", {handle, id: at.id});
        if (read.ok) entries.push({ref: raw, ...read.value});
        else if (read.failure.code === "not-found") entries.push({ref: raw, error: "not-found"});
        else return failureResult(read.failure);
    }

    let experience: Record<string, unknown> | undefined;
    if (query.experience) {
        const rows = await rowsOf((page) => plot("viewpointExperience", {handle, ...page}), query.limit);
        if ("code" in rows) return failureResult(rows);
        experience = {items: rows.items, more: rows.more, uncast: rows.first.uncast};
    }

    const knowing: Record<string, unknown>[] = [];
    for (const raw of query.knowingWho) {
        const at = locate(raw);
        if ("error" in at) {
            knowing.push({ref: raw, ...at});
            continue;
        }
        const rows = await rowsOf((page) => plot("viewpointKnowing", {handle, who: at.id, ...page}), query.limit);
        if ("code" in rows) return failureResult(rows);
        knowing.push({ref: raw, who: at.id, items: rows.items, more: rows.more});
    }

    const parts = [
        ...(entries.length === 0 ? [] : [`条目 ${String(entries.length)}`]),
        ...(query.names.length === 0 ? [] : [`名字 ${String(query.names.length)}`]),
        ...(experience === undefined ? [] : [`经历 ${String((experience.items as unknown[]).length)}${experience.more === true ? "（未读完）" : ""}`]),
        ...(knowing.length === 0 ? [] : [`知情 ${String(knowing.length)} 人`]),
    ];
    return {
        text: `${query.viewer === null ? "没有看的人" : `${query.viewer} 的视角`}：${parts.length === 0 ? "没有要读的项（写 entries、names、includeExperience 或 knowingWho）" : parts.join("，")}｜版本：${query.version}`,
        details: json({
            viewer: query.viewer,
            until: query.until,
            version: query.version,
            ...(query.entries.length === 0 ? {} : {entries}),
            ...(query.names.length === 0 ? {} : {names: Object.fromEntries(query.names.map((name) => [name, found.get(name) ?? []]))}),
            ...(experience === undefined ? {} : {experience}),
            ...(query.knowingWho.length === 0 ? {} : {knowing}),
        }),
    };
}

/* ---------- 体检 ---------- */

/** 每种失败接下来怎么办。没列的按通用写法只给码。 */
const CHECK_HINTS: Readonly<Record<string, string>> = {
    "plot-check-unavailable": "没有能用的模型，体检没有开始、没有花费。体检要用“主力”（main）与“快速”（fast）两个默认模型；请作者在设置的模型页选好，不要反复重试。",
    "plot-check-busy": "这一章正在体检。等一会儿用 canon.checkRecord 看结果，不要重复开始。",
    "plot-check-cancelled": "这次体检被取消了，没有存记录；之前的记录（若有）还在。",
    "plot-check-failed": "体检中途失败，没有存记录。模型服务的问题可以稍后重跑一次。",
    "chapter-empty": "这一章还没有正文，写完再体检。",
    "storage-unavailable": "这部作品的体检记录读不出来，请告诉作者。",
};

function checkFailure(failure: CanonFailure): ToolResult {
    const hint = CHECK_HINTS[failure.code];
    if (hint === undefined) return failureResult(failure);
    const {resolution, kind, usage} = failure as {resolution?: string; kind?: string; usage?: unknown};
    return failed(failure.code, `${hint}${resolution === undefined ? "" : `（${resolution}）`}${kind === undefined ? "" : `（${kind}）`}`, json({
        ...(resolution === undefined ? {} : {resolution}),
        ...(kind === undefined ? {} : {kind}),
        ...(usage === undefined ? {} : {usage}),
    }));
}

/** 给模型看的一条发现：处理过的带处理它的决策，不再要它动手。 */
const findingOf = (finding: CheckFinding) => ({what: finding.label, diagnostic: finding.diagnostic, level: finding.level, ...(finding.line === undefined ? {} : {line: finding.line}), objects: finding.objects, quotes: finding.quotes, params: finding.params, ...(finding.handledBy === undefined ? {} : {handledBy: finding.handledBy})});

function reportOf({status, record, findings}: PlotChecksOutputs["record"]): {readonly line: string; readonly details: Record<string, unknown>} {
    if (record === null) return {line: "还没有体检过", details: {status}};
    const open = findings.filter((item) => item.handledBy === undefined);
    const pending = open.filter((item) => item.level === "pending").length;
    const counts = {pending, hints: open.length - pending, handled: findings.length - open.length};
    const badQuotes = record.calls.reduce((sum, call) => sum + (call.badQuotes ?? 0), 0);
    // 作者处理过的排在最后：清单截短时先丢它们。
    const shown = [...open, ...findings.filter((item) => item.handledBy !== undefined)].slice(0, FINDINGS_MAX);
    const line = status === "stale"
        ? "记录已过期（正文或本章条件变了），旧结论不再报出，要看结果先用 canon.runCheck 重跑"
        : counts.pending === 0 ? `没有要处理的，提示 ${String(counts.hints)} 条` : `要处理 ${String(counts.pending)} 条，提示 ${String(counts.hints)} 条`;
    return {
        line: `${line}${record.unasked.length === 0 ? "" : `，有 ${String(record.unasked.length)} 题没问`}`,
        details: {
            status,
            checkedVersion: record.worldVersion,
            counts,
            findings: shown.map(findingOf),
            ...(findings.length > shown.length ? {moreFindings: findings.length - shown.length} : {}),
            unasked: record.unasked.slice(0, UNASKED_MAX),
            unaskedTotal: record.unasked.length,
            incomplete: record.incomplete,
            badQuotes,
            usage: usageOf(record),
        },
    };
}

const usageOf = ({usage}: CheckRecord) => ({calls: usage.narrow + usage.fixed + usage.trial + usage.judge, reused: usage.reused, input: usage.total.input, output: usage.total.output, cacheRead: usage.total.cacheRead, cacheWrite: usage.total.cacheWrite, cost: usage.total.cost});

function checkRecordMethod(services: PlotAgentServices): AgentToolImplementation {
    return {
        subjects: bookSubjects,
        create: (session) => ({
            execute: async (args, ctx) => withProject(services, session, args, ctx.signal, "read", async (calls) => {
                const chapter = await chapterOf(calls, args.chapter);
                if (isResult(chapter)) return chapter;
                const status = await calls.checks("status", {chapter: chapter.id});
                if (!status.ok) return checkFailure(status.failure);
                const read = await calls.checks("record", {chapter: chapter.id});
                if (!read.ok) return checkFailure(read.failure);
                const {running, lastFailure} = status.value;
                const report = reportOf(read.value);
                const failure = lastFailure === null ? "" : `；最近一次没跑成（${lastFailure.code}）`;
                return {
                    text: `体检 ${chapter.title}：${running ? "正在跑；" : ""}${report.line}${failure}｜版本：${chapter.stamp}`,
                    details: json({chapter: chapter.id, version: chapter.stamp, running, ...(lastFailure === null ? {} : {lastFailure}), ...report.details}),
                };
            }),
        }),
    };
}

async function runOnce(calls: ProjectCalls, args: Readonly<Record<string, unknown>>): Promise<ToolResult> {
    const chapter = await chapterOf(calls, args.chapter);
    if (isResult(chapter)) return chapter;
    if (args.action === "cancel") {
        const status = await calls.checks("status", {chapter: chapter.id});
        if (!status.ok) return checkFailure(status.failure);
        const cancelled = await calls.checks("cancel", {chapter: chapter.id});
        if (!cancelled.ok) return checkFailure(cancelled.failure);
        return {text: status.value.running ? `已取消 ${chapter.title} 的体检。` : `${chapter.title} 没有在跑的体检。`, details: {chapter: chapter.id, cancelled: status.value.running}};
    }
    const ran = await calls.checks("run", {chapter: chapter.id, ...(args.followUps === undefined ? {} : {followUps: args.followUps as string[]})}, {timeout: CHECK_TIMEOUT_MS});
    if (!ran.ok) return checkFailure(ran.failure);
    const read = await calls.checks("record", {chapter: chapter.id});
    // 体检成功、钱已经花了：读记录失败不算这次失败，说清怎么再读。
    if (!read.ok) return {text: `${chapter.title} 体检完成，但这次没读到结果（${read.failure.code}），用 canon.checkRecord 再读。`, details: json({chapter: chapter.id, calls: ran.value.calls, unaskedTotal: ran.value.unasked})};
    const report = reportOf(read.value);
    return {text: `${chapter.title} 体检完成：${report.line}。`, details: json({chapter: chapter.id, calls: ran.value.calls, ...report.details})};
}

function runCheckMethod(services: PlotAgentServices): AgentToolImplementation {
    // 按调用号记着在跑的与最近成功的：外部调用方丢了回话会用同一个号重发，不能因此再花一次钱。失败的不记，重发就是重试。
    const runs = new Map<string, Promise<ToolResult>>();
    return {
        subjects: bookSubjects,
        create: (session) => ({
            execute: async (args, ctx) => {
                if (args.action === "cancel") return withProject(services, session, args, ctx.signal, "write", (calls) => runOnce(calls, args));
                const key = `${session.sessionId}\u0000${ctx.invocation}`;
                let running = runs.get(key);
                if (running === undefined) {
                    running = withProject(services, session, args, new AbortController().signal, "write", (calls) => runOnce(calls, args));
                    runs.set(key, running);
                    if (runs.size > RUNS_KEPT) runs.delete(runs.keys().next().value!);
                    void running.then((result) => {
                        if (result.status === "error") runs.delete(key);
                    }, () => runs.delete(key));
                }
                return untilAborted(running, ctx.signal);
            },
        }),
    };
}

/** 等到有结果，或调用方不等了。体检自己接着跑，结果照存。 */
async function untilAborted(running: Promise<ToolResult>, signal: AbortSignal): Promise<ToolResult> {
    const {promise: aborted, resolve} = Promise.withResolvers<ToolResult>();
    const give = () => resolve(failed("cancelled", "不再等这次体检；它还在后台跑，过一会儿用 canon.checkRecord 看结果，要停用 action: \"cancel\"。"));
    if (signal.aborted) give();
    signal.addEventListener("abort", give, {once: true});
    try {
        return await Promise.race([running, aborted]);
    } finally {
        signal.removeEventListener("abort", give);
    }
}

export function loopMethods(services: PlotAgentServices): Readonly<Record<string, AgentToolImplementation>> {
    return {
        [LOOP_TOOL_IDS.brief]: briefMethod(services),
        [LOOP_TOOL_IDS.viewpoint]: viewpointMethod(services),
        [LOOP_TOOL_IDS.checkRecord]: checkRecordMethod(services),
        [LOOP_TOOL_IDS.runCheck]: runCheckMethod(services),
    };
}
