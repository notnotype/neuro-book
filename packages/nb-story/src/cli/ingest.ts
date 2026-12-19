/**
 * `nbstory ingest`（docs/specs/story/ingest.md 的“命令”与输出 1、2、11、13 到 15）：导入原文并在前台逐章抽取、
 * 接着抽、看进度。由 main.ts 动态导入。
 *
 * 中断信号（Ctrl-C）让任务停下：没提交的那一章作废，等抽取线程结束、锁放掉、状态写下后以 130 退出。这条命令不
 * 加载 nb-harness（它会让 OMP 接管中断信号、跑完清理就退出进程），所以直接用 `process.on("SIGINT")`。
 */

import {readFile, stat} from "node:fs/promises";
import {basename, extname} from "node:path";

import {failureBody, failureText, problem, storedFailureText} from "../contract/problems";
import {failureOf, printFailure, type CliFailure} from "./failure";
import {createStoryApi} from "../core/api";
import {StoryError} from "../core/errors";
import {coordinatedLibrary, runnerTable} from "../ingest/coordinator";
import type {IngestEvent, JobOutcome} from "../ingest/job";
import {modelChoice, startIngest, type Runner} from "../ingest/runner";
import {IngestUsageError, planFromText, type IngestPlan} from "../ingest/start";
import {ingestStatus, ingestStatuses, lineCost, sumCosts, type IngestStatus, type UsageTotals} from "../ingest/status";
import {STEP_NAMES} from "../ingest/chapter";
import {decodeUtf8, MAX_SOURCE_BYTES} from "../ingest/text";
import type {BookFeatures} from "../core/dataset";
import type {Library} from "../core/library";
import {ingestModel, loadQaConfig, personaCheckEnabled, recallModel} from "../qa/config";
import {QaError} from "../qa/errors";
import {NEXT_STEP, type CliIo} from "./main";

/** 退出码（ingest.md 输出 15）。 */
const EXIT_LIBRARY = 1;
const EXIT_USAGE = 2;
const EXIT_FAILED = 4;
const EXIT_STOPPED = 130;

/** 抽取失败停下的码；其余失败（书在抽取期间被删除、书库格式不认识等）按书库类失败退出。 */
const INGEST_FAILURES = new Set(["model_failed", "ingest_bad_reply"]);

interface IngestOptions {
    library: string | undefined;
    params: Record<string, unknown>;
    json: boolean;
}

const ACTION_TEXT: Record<IngestPlan["action"], string> = {new: "新建", resume: "接着抽", append: "追加新章后接着抽", done: "已经全部抽完"};

/** 用法检查：四种用法（抽取、预览、接着抽、看进度）各自接受的参数。不合法时返回说明。 */
function usageProblem(params: Record<string, unknown>): {zh: string; en: string} | null {
    const file = params.file !== undefined;
    if (typeof params.autoResume === "number" && params.autoResume < 0) return {zh: "--auto-resume 要写 0 或正整数", en: "--auto-resume takes 0 or a positive integer"};
    if (params.autoResume !== undefined && (params.status === true || params.preview === true)) return {zh: "--auto-resume 只在抽取时用，不能与 --status、--preview 一起给", en: "--auto-resume only applies to ingesting, not to --status or --preview"};
    if (params.status === true) {
        if (file || params.title !== undefined || params.id !== undefined || params.preview === true || params.noLedger === true || params.noSecrets === true) return {zh: "--status 只能与 --book 一起用", en: "--status only combines with --book"};
        return null;
    }
    if (file) return params.book !== undefined ? {zh: "给了原文文件时用 --id 指定书 id，不用 --book", en: "With a source file the book id is given by --id, not --book"} : null;
    if (params.book === undefined) return {zh: "要给原文文件，或用 --book <书 id> 接着抽，或 --status 看进度", en: "Give a source file, --book <id> to resume, or --status"};
    if (params.preview === true || params.title !== undefined || params.id !== undefined) return {zh: "--book 接着抽时不收 --preview、--title、--id", en: "--book does not combine with --preview, --title or --id"};
    return null;
}

export async function ingestCommand(options: IngestOptions, io: CliIo): Promise<number> {
    const {params, json} = options;
    const usage = usageProblem(params);
    if (usage !== null) {
        if (json) printFailure(io, json, {code: "invalid_params", text: usage.zh, message: usage.en});
        io.stderr(`${usage.zh}\n用法：nbstory ingest <原文文件> [--title <书名>] [--id <书 id>] [--preview] | ingest --book <书 id> | ingest --status [--book <书 id>]`);
        return EXIT_USAGE;
    }
    const runners = new Map<string, Runner>();
    const library = coordinatedLibrary(options.library, runnerTable(runners));

    const fail: Fail = (failure, exit) => {
        printFailure(io, json, failure, failure.code === "qa_unconfigured" ? "用 nbstory config init 写配置，或 nbstory config show 看现在的配置" : NEXT_STEP[failure.code as keyof typeof NEXT_STEP]);
        return exit;
    };
    const done = (data: unknown, text: string): number => {
        io.stdout(json ? JSON.stringify({ok: true, data}) : text);
        return 0;
    };

    try {
        if (params.status === true) return await showStatus(library, params.book as string | undefined, done, fail);
        const file = params.file as string | undefined;
        const text = file === undefined ? undefined : await readSource(file);
        const title = (params.title as string | undefined) ?? (file === undefined ? undefined : basename(file, extname(file)));
        const features = requestedFeatures(params);
        if (params.preview === true) {
            const plan = await planFromText(library, {text: text!, title: title!, ...(params.id === undefined ? {} : {id: params.id as string}), ...(features ? {features} : {})});
            return done(planData(plan), previewText(plan));
        }
        return await run(library, runners, {text, title, id: (params.id ?? params.book) as string | undefined, features, config: params.config as string | undefined, autoResume: params.autoResume as number | undefined}, io, json, done, fail);
    } catch (error) {
        // 开关与这本书新建时定的不同：是用法错误（输出 15），其余书库类失败照旧退出码 1。
        if (error instanceof IngestUsageError) return fail(failureOf(error), EXIT_USAGE);
        if (error instanceof StoryError || error instanceof QaError) return fail(failureOf(error), EXIT_LIBRARY);
        throw error;
    }
}

/** 命令行上写了的开关（只有关：不写就是沿用保存值，新建时为开）；都没写时为 undefined。 */
function requestedFeatures(params: Record<string, unknown>): Partial<BookFeatures> | undefined {
    if (params.noLedger !== true && params.noSecrets !== true) return undefined;
    return {...(params.noLedger === true ? {ledger: false} : {}), ...(params.noSecrets === true ? {secrets: false} : {})};
}

/** 设置的一句话；两项都开时为 null（默认，不写）。 */
export function featuresText(features: BookFeatures): string | null {
    const off = [...(features.ledger ? [] : ["数值"]), ...(features.secrets ? [] : ["秘密"])];
    return off.length ? `不记${off.join("、")}` : null;
}

/** 读原文：先看大小，超过上限不读进内存。读不了（不存在、是目录、没有权限）一律 invalid_params。 */
async function readSource(file: string): Promise<string> {
    const unreadable = (error: unknown) => new StoryError(problem("source-unreadable", {file}), {cause: error});
    let info: Awaited<ReturnType<typeof stat>>;
    try {
        info = await stat(file);
    } catch (error) {
        throw unreadable(error);
    }
    if (!info.isFile()) throw new StoryError(problem("source-not-file", {file}));
    if (info.size > MAX_SOURCE_BYTES) throw new StoryError(problem("source-too-large", {bytes: info.size}));
    let bytes: Buffer;
    try {
        bytes = await readFile(file);
    } catch (error) {
        throw unreadable(error);
    }
    return decodeUtf8(bytes);
}

function planData(plan: IngestPlan): Omit<IngestPlan, "source"> {
    const {source: _source, ...rest} = plan;
    return rest;
}

function previewText(plan: IngestPlan): string {
    const head = [
        `书 ${plan.id}（${plan.title}）：${ACTION_TEXT[plan.action]}，共 ${plan.chapters.length} 章`,
        ...(plan.action === "append" ? [`多出 ${plan.newChapters} 章；已提交到第 ${plan.committed} 章`] : plan.action === "resume" ? [`已提交到第 ${plan.committed} 章`] : []),
        `第一个章标题之前 ${plan.preambleChars} 字（不算正文）；卷标题 ${plan.volumeLines} 行`,
        ...withFeatures(plan.features),
        "",
    ];
    return [...head, ...plan.chapters.map(chapter => `第 ${chapter.chapter} 章  ${chapter.title}  ${chapter.chars} 字`)].join("\n");
}

const seconds = (ms: number) => `${(ms / 1000).toFixed(1)} 秒`;

function costText(costs: {currency: string; amount: number}[]): string {
    return costs.length === 0 ? "费用未知（没有配置价格）" : `费用 ${costs.map(cost => `${cost.amount.toFixed(4)} ${cost.currency}`).join(" + ")}`;
}

function usageText(usage: UsageTotals & {ms: number}): string {
    return `用时 ${seconds(usage.ms)}，输入 ${usage.input}、输出 ${usage.output}、缓存命中 ${usage.cacheRead} token，${costText(usage.costs)}${usage.complete ? "" : "（不完整：有请求的用量拿不到，数值是下界）"}`;
}

function stateText(status: IngestStatus): string {
    if (status.state === "done") return "已全部抽完";
    if (status.state === "running") {
        const where = status.current?.chapter ? `，正在第 ${status.current.chapter} 章${status.current.step ? STEP_NAMES[status.current.step] : ""}` : "";
        const retry = status.current?.retry ? `，等第 ${status.current.retry.attempt} 次失败后的重发（到 ${status.current.retry.until}）` : "";
        return `运行中（由${status.runner === "cli" ? "命令行" : "独立服务"}运行）${where}${retry}`;
    }
    const reason = status.stopReason;
    if (!reason) return "已停下";
    if (reason.kind === "user") return "已停下（用户停止）";
    if (reason.kind === "exited") return "已停下（运行它的进程已退出）";
    return `已停下（${reason.code}${reason.errorKind ? `，${reason.errorKind}` : ""}：${storedFailureText(reason)}）`;
}

const withFeatures = (features: BookFeatures): string[] => {
    const text = featuresText(features);
    return text === null ? [] : [`设置：${text}`];
};

function statusText(status: IngestStatus, detail: boolean): string {
    const lines = [
        `${status.id}（${status.title}）：${stateText(status)}；已提交 ${status.committed}/${status.total} 章`,
        ...withFeatures(status.features).map(line => `  ${line}`),
        `  这次：${usageText(status.thisRun)}`,
        `  历次：${usageText(status.allRuns)}`,
        ...(status.average ? [`  每章平均：用时 ${seconds(status.average.ms)}，${costText(status.average.costs)}`] : []),
    ];
    if (detail) for (const chapter of status.chapters) lines.push(`  第 ${chapter.chapter} 章 ${chapter.title}：用时 ${seconds(chapter.ms)}，${costText(chapter.usage.costs)}${chapter.usage.complete ? "" : "（不完整）"}，丢弃 ${chapter.dropped} 条`);
    return lines.join("\n");
}

type Done = (data: unknown, text: string) => number;
type Fail = (failure: CliFailure, exit: number) => number;

async function showStatus(library: Library, book: string | undefined, done: Done, fail: Fail): Promise<number> {
    if (book !== undefined) {
        const status = await ingestStatus(library, book);
        if (!status) return fail(failureOf(failureBody(problem("book-without-ingest", {book}))), EXIT_LIBRARY);
        return done(status, statusText(status, true));
    }
    const statuses = await ingestStatuses(library);
    return done({books: statuses}, statuses.length === 0 ? "书库里没有抽取记录" : statuses.map(status => statusText(status, false)).join("\n\n"));
}

/** 这一章到目前为止每次尝试的费用；提交那一行报它们的合计，下一章开始时清空。 */
type ChapterCosts = ({currency: string; amount: number} | null)[];

function progressLine(event: IngestEvent, chapterStart: number, costs: ChapterCosts): string | null {
    switch (event.type) {
        case "chapter":
            return `第 ${event.chapter}/${event.total} 章开始`;
        case "step":
            return `· 第 ${event.chapter} 章：${STEP_NAMES[event.step]}`;
        case "retry":
            if (event.redo) return `· 第 ${event.chapter} 章${STEP_NAMES[event.step]}失败（${event.message}），等 ${seconds(event.waitMs)}后从头重做这一章（第 ${event.attempt} 次重做）`;
            return `· 第 ${event.chapter} 章${STEP_NAMES[event.step]}第 ${event.attempt} 次失败（${event.message}），等 ${seconds(event.waitMs)}后重发`;
        case "usage":
            return null;
        case "committed":
            return `第 ${event.chapter}/${event.total} 章已提交：用时 ${seconds(Date.now() - chapterStart)}，${costText(sumCosts(costs))}，丢弃 ${event.dropped} 条`;
    }
}

async function run(
    library: Library,
    runners: Map<string, Runner>,
    input: {text: string | undefined; title: string | undefined; id: string | undefined; features: Partial<BookFeatures> | undefined; config: string | undefined; autoResume: number | undefined},
    io: CliIo,
    json: boolean,
    done: Done,
    fail: Fail,
): Promise<number> {
    const config = await loadQaConfig(...(input.config === undefined ? [] : [input.config]));
    const model = ingestModel(config);
    const recall = recallModel(config);
    const costs: ChapterCosts = [];
    let chapterStart = Date.now();
    const {plan, runner} = await startIngest({
        library,
        ...(input.text === undefined ? {} : {text: input.text}),
        ...(input.title === undefined ? {} : {title: input.title}),
        ...(input.id === undefined ? {} : {id: input.id}),
        ...(input.features === undefined ? {} : {features: input.features}),
        ...modelChoice(model),
        recall: recall === null ? null : modelChoice(recall),
        personaCheck: personaCheckEnabled(config),
        runner: "cli",
        ...(input.autoResume === undefined ? {} : {autoResume: input.autoResume}),
        onEvent: event => {
            if (event.type === "chapter") {
                chapterStart = Date.now();
                costs.length = 0;
            }
            if (event.type === "usage" && event.line.kind === "end") costs.push(lineCost(event.line));
            const line = progressLine(event, chapterStart, costs);
            if (line !== null) io.stderr(line);
        },
    });
    if (!runner) {
        const status = await ingestStatus(library, plan.id);
        return done({id: plan.id, action: plan.action, outcome: "done", committed: plan.committed, total: plan.chapters.length, status}, `书 ${plan.id}（${plan.title}）已经全部抽完，共 ${plan.chapters.length} 章；没有调用模型`);
    }
    runners.set(runner.id, runner);
    const setting = featuresText(plan.features);
    io.stderr(`书 ${plan.id}（${plan.title}）：${ACTION_TEXT[plan.action]}，共 ${plan.chapters.length} 章，已提交 ${plan.committed} 章；抽取模型 ${model.id}${setting === null ? "" : `；${setting}`}`);
    // 没有单价时费用算不出来，只报 token 数（输出 14）；不内置价目表，价目会过期。
    if (model.price === null) io.stderr("· 抽取模型没有配置价格，只报 token 数；要看费用用 nbstory config set ingest.model.price '{\"input\": 1, \"output\": 4, \"currency\": \"CNY\"}'（每百万 token）补上");
    if (recall !== null && recall.price === null) io.stderr("· 挑相关说法的模型没有配置价格，这一步的费用也只报 token 数");

    const onInterrupt = () => {
        io.stderr("· 收到中断信号，正在停下（没提交的那一章作废）");
        runner.stop();
    };
    process.on("SIGINT", onInterrupt);
    let outcome: JobOutcome;
    try {
        outcome = await runner.done;
    } finally {
        process.off("SIGINT", onInterrupt);
        runners.delete(runner.id);
    }

    const status = await ingestStatus(library, plan.id);
    // 待确认的修订（story.revisions 输出 12）：按全书算，有才写；这是提示，查不出来不影响抽取的结果。
    const pending = await pendingRevisions(library, plan.id, io);
    const summary = {id: plan.id, action: plan.action, outcome: outcome.kind, committed: status?.committed ?? 0, total: status?.total ?? plan.chapters.length, thisRun: status?.thisRun ?? null, pendingRevisions: pending};
    const summaryText = `书 ${plan.id}（${plan.title}）：提交到第 ${summary.committed} 章，共 ${summary.total} 章；这次${status ? usageText(status.thisRun) : ""}${pending > 0 ? `\n${pending} 条待确认的修订（nbstory revisions list --book ${plan.id}）` : ""}`;
    if (outcome.kind === "done") return done(summary, summaryText);
    if (!json) io.stdout(summaryText);
    if (outcome.kind === "stopped") return fail({code: "cancelled", text: "已停下；再运行同一条命令（或 nbstory ingest --book）接着抽", message: "Stopped; run the same command (or nbstory ingest --book) to resume"}, EXIT_STOPPED);
    return fail({code: outcome.code, text: `${failureText(outcome)}；已提交的章都保留，处理后再运行同一条命令接着抽`, message: `${outcome.message}; committed chapters are kept, run the same command to resume`, kind: outcome.errorKind}, INGEST_FAILURES.has(outcome.code) ? EXIT_FAILED : EXIT_LIBRARY);
}

/** 这本书全书范围待确认的修订数；取不到时写一行诊断、按 0 处理。 */
async function pendingRevisions(library: Library, book: string, io: CliIo): Promise<number> {
    const outcome = await createStoryApi({library}).call("revisions.list", {book, state: "pending", limit: 1}).catch((error: unknown) => ({ok: false as const, error: {code: "internal", message: error instanceof Error ? error.message : String(error)}}));
    if (outcome.ok) return outcome.value.counts.pending;
    // 查不出来不影响抽取的结果，但不能写成“0 条”：写一行诊断（书在收尾时被删除时不吵）。
    if (outcome.error.code !== "book_not_found") io.stderr(`待确认的修订数没能取到（${outcome.error.code}）：${"problem" in outcome.error ? failureText(outcome.error) : outcome.error.message}`);
    return 0;
}
