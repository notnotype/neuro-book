/**
 * 内置问答的引擎（docs/specs/story/qa.md）：一个对话一个 nb-harness 内核会话，每问一轮；一轮从开始答到交卷、文字回复、
 * 失败或被取消，结束时写下整条对话记录。`nbstory ask` 与网页问答页都调这里。
 *
 * 一问一个会话环境（`SessionEnv`）：内存里的日志存储、只认这一问的 `story.qa` Profile（带位置事件的写入通道）、这一问的
 * 工具与模型、防剧透的出站过滤，审批只放行只读工具。会话日志在一问期间只在内存里，结束时整份导出存进书目录
 * （session-log.ts 说明存的形状）；续问时把存下的整份导回一个新的内存存储再打开。
 *
 * 一轮的顺序：
 * 1. 读配置得模型。新对话：固定书的一代，用 `book.info` 落定阅读位置，账本从空开始。续问（`continueFrom`）：读记录
 *    与会话日志，书、这一代、阅读位置、做法与章数上限都取记录里的，账本带上前几轮读过的段。查询类失败在这里以
 *    StoryError 抛出，全读超上限与续问不了以 QaError 抛出：这时还没开始运行，不写记录。
 * 2. 建会话（新对话）或导回日志、打开会话（续问）。续问带了新位置时，经通道写一条位置事件：会话空闲，写入排进会话的
 *    指令队列，排在第 3 步的输入之前，所以日志里位置事件在这一问的输入前面。再订阅会话并补读订阅之前已写下的事件，
 *    此后写下的事件按 seq 交给观察者（`followLog`）。
 * 3. `send(问题)` 并等这次运行收口，按收口原因定这一轮的结果（输出 10）。Markdown 作答的回复里有没核实的出处时，再
 *    `send` 一次带 `payload.check` 的复查输入让模型改一次（出处复查），之后不再提醒。取消（`signal`）中止在跑的运行。
 * 4. 补读最后一批事件、退订、关会话，从内存存储读回整份日志，与对话记录一起保存。运行期间书库里不写任何东西：
 *    删除书的改名与递归删除不会和写入交错（见 core/qa-records.ts）。
 * 第 2、3 步里抛出的错误（不是作为运行结果返回的）都是本机故障：收成 `model_failed`（`local`）的失败轮，不让它逃出这个
 * 函数；续问时导回或打开会话就失败的（日志不合内核的规矩、Profile 版本不同）在任何请求之前报 `qa_not_continuable`。
 * 保存失败不改变这一轮的结果，只在返回值里说明记录没保存。
 *
 * 第 1、2 步在 `prepareQuestion` 里做完，开始前的错误都从它抛出；`run` 做其余几步。
 */

import {randomUUID} from "node:crypto";

import {closeSession, createMemoryStore, createSession, openSession, systemClock} from "@notnotype/nb-harness/kernel";
import type {Frame, LogEvent, LogStore, ModelPort, OutboundFilter, RunResult, SessionApi, SessionEnv, SessionHeader, Usage, UserInput} from "@notnotype/nb-harness/kernel/contracts";

import {because, problem, type Detail, type NestedProblem} from "../contract/problems";
import {refsInText} from "../contract/refs";
import type {StoryApi} from "../core/api";
import type {BookFeatures, Position} from "../core/dataset";
import {StoryError} from "../core/errors";
import type {PositionInput} from "../core/position";
import type {QaAnswerMode} from "../contract/qa-record";
import {answerModeOf, currentPosition, newQaRecordId, QaRecords, type QaConversation, type QaMode, type QaReply, type QaTurn, type QaUsage} from "../core/qa-records";
import {qaLimits, type QaConfig} from "./config";
import type {KeyEnv} from "../platform/startup-env";
import {keyVariables, onlyKeysIn, qaModelPort, resolveQaModel, type QaModelChoice} from "./harness-model";
import {QaError} from "./errors";
import {clipRead, ReadLedger} from "./read-ledger";
import {readRange, resolveReach, type Reach} from "./reach";
import {recheckMessage} from "./rules";
import {parseSessionLog, sessionLogJsonl} from "./session-log";
import {createVisibility, spoilerFilter} from "./spoiler";
import {createPositionChannel, STORY_QA_POSITION_EVENT, STORY_QA_PROFILE_ID, STORY_QA_PROFILE_VERSION, storyQaProfile, type StoryQaChannel, type StoryQaPositionData} from "./story-qa.profile";
import {ANSWER_TOOL_ID, storyQaTools, type QaToolState, type StoryQaTools} from "./tools";

export type QaProgress = {kind: "tool"; tool: string; text: string} | {kind: "rejected"; text: string} | {kind: "recheck"; refs: string[]} | {kind: "answered"};

/** 会话推给观察者的帧里不是日志事件的那些（流式增量、运行状态、工具执行完等）。 */
export type QaRunFrame = Exclude<Frame, {type: "log"}>;

export interface AskInput {
    api: StoryApi;
    book?: string;
    /** 新对话的阅读位置；续问时可给，给了先改位置再问（t25）。 */
    at?: PositionInput;
    /** 新对话的做法；续问时不给。 */
    mode?: QaMode;
    question: string;
    config: QaConfig;
    /**
     * 这一轮用的模型与推理档。不给时：新对话用配置的默认模型；续问用这个对话最近一轮的模型（还在候选里时），否则用
     * 默认模型。
     */
    model?: QaModelChoice;
    /** 新对话的作答方式；不给时按配置的 `qa.answer`，再缺省是 Markdown。续问时不给（取记录里的）。 */
    answer?: QaAnswerMode;
    /** 在这个对话里追问（qa.md 输出 26）。 */
    continueFrom?: string;
    signal?: AbortSignal;
    onProgress?: (event: QaProgress) => void;
    /**
     * 新对话的 id：网页问答由服务端先定下（`newQaRecordId()`），这一轮开始前就能告诉页面。不给时照旧生成；续问时忽略。
     */
    conversationId?: string;
    /**
     * 这一轮写进会话日志的事件，从 `logFrom` 起按 seq、每条一次，已过防剧透过滤（qa/spoiler.ts）。续问时导回的旧事件不再发。
     * 准备期间（建会话、写位置事件）就会有。回调抛错不影响这一轮。
     */
    onLogEvents?: (events: readonly LogEvent[]) => void;
    /** 不进日志的帧（流式增量、运行状态、工具执行完），同样过了防剧透过滤：思考与工具参数的增量不推。回调抛错不影响这一轮。 */
    onFrame?: (frame: QaRunFrame) => void;
    /** 换掉按配置选出的模型端口；测试用脚本化模型。 */
    models?: ModelPort;
    /** 给了就只认这份环境里的密钥（命令行与服务给启动环境的快照，docs/adr/0032）；不给时照 OMP 的取法读实时的环境。 */
    keyEnv?: KeyEnv;
}

/** 记录没保存的原因：书删了或换了代、格式不认识只读、对话被同时追问了，或写盘失败（附说明）。 */
export type NotSaved = {reason: "book_not_found" | "unsupported_format" | "conflict"} | {reason: "write_failed"; message: string};

/** 这一轮的结果（qa.md 输出 11）：对话的固定信息加这一轮；`id` 是对话 id，`turn` 从 1 数。`ask --json` 输出它。 */
export type QaTurnResult = Pick<QaConversation, "id" | "book" | "generation" | "at" | "mode"> & QaTurn & {turn: number};

export type QaOutcome = {result: QaTurnResult; conversation: QaConversation} & ({recordSaved: true} | {recordSaved: false; notSaved: NotSaved});

/** 早先版本的问答（旧格式的日志，或 Profile 版本不同）开始的对话：只能查看。 */
const EARLIER_VERSION = because("log-earlier-version");

function emptyUsage(): QaUsage {
    return {input: 0, output: 0, cacheRead: 0, cacheWrite: 0, cost: 0, complete: true};
}

function addUsage(total: QaUsage, usage: Usage): QaUsage {
    return {
        input: total.input + usage.input,
        output: total.output + usage.output,
        cacheRead: total.cacheRead + usage.cacheRead,
        cacheWrite: total.cacheWrite + usage.cacheWrite,
        cost: total.cost === null || usage.cost === null ? null : total.cost + usage.cost,
        complete: total.complete && usage.complete,
    };
}

function positionText(position: {chapter: number; paragraph?: number}): string {
    return position.paragraph === undefined ? `${position.chapter}` : `${position.chapter}.${position.paragraph}`;
}

/** 进度里给人看的一句：工具名（交给模型的短名）加主要参数。 */
function describeTool(tool: string, args: Record<string, unknown>): string {
    const words: Record<string, string> = {
        info: "看目录", chapter: "看本章变化", find: "找对象", card: "查人物卡", knowledge: "查他知道的事", statements: "查关于他的说法", appearances: "查他参与的情节",
        ties: "查关系", between: "查两人之间", relations: "查关系总表", knows: "查秘密矩阵", ledger: "查数值", track: "查数值流水", questions: "查悬念", timeline: "查时间线",
        episodes: "查情节", arcs: "查主线", search: "搜索", read: "读原文", para: "查某段的记录", answer: "交卷",
    };
    const word = words[tool] ?? tool;
    if (tool === "read" && typeof args.from === "object" && args.from !== null) {
        const from = positionText(args.from as PositionInput);
        return `${word} ${from}${typeof args.to === "object" && args.to !== null ? `—${positionText(args.to as PositionInput)}` : ""}`;
    }
    if (tool === "chapter" || tool === "para") return `${word}：第 ${String(args.chapter)} 章${args.paragraph === undefined ? "" : `第 ${String(args.paragraph)} 段`}`;
    const subject = [args.entity, args.other, args.query, args.track].filter(value => typeof value === "string").join("、");
    return subject === "" ? word : `${word}：${subject}`;
}

/** 全读的第一条输入：P 以前的全部原文，再接问题。超上限报 full_read_unavailable（F3）。 */
async function fullReadMessage(input: AskInput, book: Awaited<ReturnType<StoryApi["openBook"]>>, reach: Reach, maxChars: number): Promise<string> {
    const at = reach.at;
    const outcome = await readRange(book, reach, {chapter: 1, paragraph: 1}, at);
    if ("error" in outcome) throw outcome.error;
    const paragraphs = outcome.paragraphs;
    const chars = paragraphs.reduce((sum, item) => sum + item.text.length, 0);
    if (chars > maxChars) throw new QaError(problem("full-read-too-long", {at: `${at.chapter}.${at.paragraph}`, chars, limit: maxChars}));
    return `${FULL_READ_HEAD}\n${paragraphs.map(item => `${item.chapter}.${item.paragraph} ${item.text}`).join("\n")}${FULL_READ_QUESTION}${input.question}`;
}

const FULL_READ_HEAD = "以下是阅读位置以前的全部原文：";
const FULL_READ_QUESTION = "\n\n问题：";

/** 全读的第一条输入换成问题加一句说明；不是“开头 + 原文 + 问题”的原样返回 null。 */
function shortenFullRead(text: string, question: string): string | null {
    const tail = `${FULL_READ_QUESTION}${question}`;
    if (!text.startsWith(FULL_READ_HEAD) || !text.endsWith(tail)) return null;
    const body = text.slice(FULL_READ_HEAD.length, text.length - tail.length);
    const paragraphs = body.split("\n").filter(line => /^\d+\.\d+ /u.test(line)).length;
    return `${question}\n\n（已附阅读位置以前的全部原文，共 ${paragraphs} 段，这里不显示）`;
}

/**
 * 全读对话第一轮的输入换成问题加一句说明，不带原文：网页拿到的日志（`qa.get` 与运行中推送的事件）都经过它，
 * 免得每次打开对话都传一整本书（qa.md 输出 34）。换的是 `input` 的 `text` 与 `inputQueued` 的 `input.text`（同一句话在
 * 日志里的两处）。调用方给出那一轮的问题：文字要正好是“开头 + 原文 + 问题”才换，不从正文里猜分界（段落里可能有空行，
 * 普通问题也可能写成同样的开头）。存盘的日志不变，续问照旧交回模型原文。
 */
export function withoutFullText(event: LogEvent, question: string): LogEvent {
    if (event.type === "input") {
        const data = event.data as {text?: unknown};
        const short = typeof data.text === "string" ? shortenFullRead(data.text, question) : null;
        return short === null ? event : {...event, data: {...(event.data as object), text: short}};
    }
    if (event.type === "inputQueued") {
        const data = event.data as {input?: {text?: unknown}};
        const short = typeof data.input?.text === "string" ? shortenFullRead(data.input.text, question) : null;
        return short === null ? event : {...event, data: {...(event.data as object), input: {...data.input, text: short}}};
    }
    return event;
}

/** 一轮开始之前定下的东西：新对话现建，续问从记录读回。 */
interface Start {
    book: Awaited<ReturnType<StoryApi["openBook"]>>;
    features: BookFeatures;
    /** 这一问能到达的范围：已提交的章加未抽取的尾部（qa/reach.ts）。 */
    reach: Reach;
    /** 续问时的上一份对话（带新位置时是改过位置的）；新对话为 null。 */
    previous: QaConversation | null;
    id: string;
    at: Position;
    mode: QaMode;
    maxChapters: number | null;
    answer: QaAnswerMode;
    ledger: ReadLedger;
    /** 这一轮开始时磁盘上记录的位置改动次数；保存时核对，期间位置被别处改了就不保存（t25）。 */
    positionChanges: number;
    /** 续问时读回的会话日志；新对话为 null。 */
    log: {header: SessionHeader; events: LogEvent[]} | null;
    /** 续问带了新位置时要写的位置事件；没有为 null。 */
    position: StoryQaPositionData | null;
    firstMessage: string;
}

async function startNew(input: AskInput, started: number): Promise<Start> {
    const limits = qaLimits(input.config);
    const mode = input.mode ?? "graph";
    const book = await input.api.openBook(input.book);
    const reach = await resolveReach(book, input.at);
    const at: Position = reach.at;
    const maxChapters = mode === "graph" ? limits.maxChapters : null;
    return {
        book,
        features: reach.features,
        reach,
        previous: null,
        id: input.conversationId ?? newQaRecordId(new Date(started)),
        at,
        mode,
        maxChapters,
        answer: input.answer ?? input.config.qa?.answer ?? "markdown",
        ledger: new ReadLedger({paragraphs: reach.paragraphs, at, maxChapters, readAll: mode === "full"}),
        positionChanges: 0,
        log: null,
        position: null,
        firstMessage: mode === "full" ? await fullReadMessage(input, book, reach, limits.fullReadMaxChars) : input.question,
    };
}

const notContinuableError = (id: string, why: Detail): QaError => new QaError(problem("not-continuable", {id, detail: why}));

/** 读对话的记录与会话日志并核对能不能接着用；对不上的报 `notContinuable` 给的错。 */
async function readConversation(input: {api: StoryApi; book?: string | undefined}, id: string, notContinuable: (why: Detail) => QaError): Promise<{book: Awaited<ReturnType<StoryApi["openBook"]>>; previous: QaConversation; header: SessionHeader; events: LogEvent[]}> {
    const book = await input.api.openBook(input.book);
    const records = new QaRecords(input.api.library, book.id);
    const {conversation: previous, log} = await records.getWithLog(id, book.generation);
    if (!log.ok) throw notContinuable(log.problem);
    const parsed = parseSessionLog(log.jsonl);
    if (!parsed.ok) throw notContinuable(parsed.legacy ? EARLIER_VERSION : because("log-line-unreadable"));
    const stale = continuationProblem(parsed.events);
    if (stale !== null) throw notContinuable(stale);
    return {book, previous, header: parsed.header, events: parsed.events};
}

/**
 * 续问：读记录与会话日志；读不成、对不上的在任何请求之前报 qa_not_continuable（F8）。续问带了新位置时，位置改动只在
 * 内存里算好（`planPositionChange`），位置事件写进这一问的会话、跟着这一轮的记录一起保存：这一问在开始前失败或被放弃，
 * 记录与日志都不变（t25）。
 */
async function startContinued(input: AskInput, id: string): Promise<Start> {
    const notContinuable = (why: Detail) => notContinuableError(id, why);
    const read = await readConversation(input, id, notContinuable);
    const {book} = read;
    // 磁盘上的位置改动次数：保存时核对，期间位置被别处改了就不保存，不悄悄换成别的位置。
    const diskChanges = read.previous.positionChanges ?? 0;
    let previous = read.previous;
    let position: StoryQaPositionData | null = null;
    if (input.at !== undefined) {
        const planned = await planPositionChange(book, previous, input.at);
        if (planned !== null) ({conversation: previous, position} = planned);
    }
    // 这一问用的位置：对话里改过位置的取改后的（`currentPosition`），不是开始时的 `at`（t25）。
    const at = currentPosition(previous);
    let reach: Reach;
    try {
        reach = await resolveReach(book, at);
    } catch (error) {
        // 位置落在未抽取的尾部、而这一代的尾部已经读不到了（抽取记录没了）：接不上，不改成别的位置。
        if (error instanceof StoryError && error.code === "position_out_of_range") throw notContinuable(because("position-unreadable", {at: `${at.chapter}.${at.paragraph}`}));
        throw error;
    }
    let ledger: ReadLedger;
    try {
        // 位置往回调过：晚于现在位置的已读范围不再算读过。
        ledger = new ReadLedger({paragraphs: reach.paragraphs, at, maxChapters: previous.maxChapters, readAll: previous.mode === "full", read: clipRead(previous.read, at)});
    } catch (error) {
        throw notContinuable(error instanceof Error ? error.message : String(error));
    }
    return {book, features: reach.features, reach, previous, id, at, mode: previous.mode, maxChapters: previous.maxChapters, answer: answerModeOf(previous), ledger, positionChanges: diskChanges, log: {header: read.header, events: read.events}, position, firstMessage: input.question};
}

/**
 * 会话里最近一条位置事件写了“图只抽到第 N 章”，而图现在已抽到别处时，给出前后两个数。提醒是历史记录，不改；每个图
 * 工具的结果末尾补一句现在的进度，模型以工具结果为准（t30 实现审查第 11 条）。
 */
export function staleGraphOf(events: readonly {readonly type: string; readonly data: unknown}[] | null, committed: number): {was: number; now: number} | null {
    for (let index = (events?.length ?? 0) - 1; index >= 0; index -= 1) {
        const event = events![index]!;
        if (event.type !== STORY_QA_POSITION_EVENT) continue;
        const was = (event.data as {graphThrough?: unknown} | null)?.graphThrough;
        return typeof was === "number" && was !== committed ? {was, now: committed} : null;
    }
    return null;
}

/** 位置在提醒里的写法：停在一章最后一段的写“第 N 章”，否则写“N.M”。 */
function reminderPosition(position: Position, paragraphs: readonly number[]): string {
    return position.paragraph === paragraphs[position.chapter - 1] ? `第 ${position.chapter} 章` : `${position.chapter}.${position.paragraph}`;
}

/**
 * 改位置时写进会话的提醒（`<system-reminder>` 包着的程序生成文字，不含用户输入），是位置事件的 `text`：往后调说可以访问了，
 * 往回调说之后的内容不能再访问或引用。
 */
export function positionReminder(from: Position, to: Position, paragraphs: readonly number[], graphThrough: number | null = null): string {
    const a = reminderPosition(from, paragraphs);
    const b = reminderPosition(to, paragraphs);
    const body =
        (before(from, to)
            ? `阅读位置从${a}改为${b}。你可以访问${b}及之前的内容了。`
            : `阅读位置从${a}改为${b}。${b}之后的内容现在不能访问或引用，即使前面的对话里出现过也不要再用。`) +
        // 目标在没抽取的尾部里：图只到抽取进度，之后的章只能读原文（w00024 t30）。
        (graphThrough === null ? "" : `图只抽到第 ${graphThrough} 章，第 ${graphThrough + 1} 章之后只能用 read 读原文。`);
    return `<system-reminder>\n${body}\n</system-reminder>`;
}

function before(a: Position, b: Position): boolean {
    return a.chapter < b.chapter || (a.chapter === b.chapter && a.paragraph < b.paragraph);
}

/**
 * 算出改位置之后的对话与要写的位置事件，不写盘。位置没变返回 null。`changePosition` 单独写进会话并保存；续问带新位置时
 * 写进这一问的会话、跟着这一轮一起保存。
 */
async function planPositionChange(book: Awaited<ReturnType<StoryApi["openBook"]>>, previous: QaConversation, target: PositionInput): Promise<{conversation: QaConversation; position: StoryQaPositionData} | null> {
    if (previous.mode === "full") throw new QaError(problem("position-fixed", {id: previous.id}));
    const reach = await resolveReach(book, target);
    const to = reach.at;
    const graphThrough = to.chapter > reach.committed ? book.meta.extractedThrough.chapter : null;
    const from = currentPosition(previous);
    if (to.chapter === from.chapter && to.paragraph === from.paragraph) return null;
    const position: StoryQaPositionData = {
        chapter: to.chapter,
        paragraph: to.paragraph,
        from: {chapter: from.chapter, paragraph: from.paragraph},
        ...(graphThrough === null ? {} : {graphThrough}),
        text: positionReminder(from, to, reach.paragraphs, graphThrough),
    };
    return {conversation: {...previous, currentAt: to, positionChanges: (previous.positionChanges ?? 0) + 1}, position};
}

/**
 * 会话日志能不能接着用当前的 Profile 续问；能时为 null。看最后一条 `profileChanged`：Profile 是 `story.qa`、装配里的版本是
 * 现在的版本。`null` 是读不成内核日志（旧格式）。网页在提交之前就要知道能不能续问（`qa.get` 的 `continuable`），不等到
 * 打开会话才失败。
 */
export function continuationProblem(events: readonly LogEvent[] | null): NestedProblem | null {
    if (events === null) return EARLIER_VERSION;
    const last = events.findLast(event => event.type === "profileChanged")?.data as {profile?: unknown; manifest?: readonly {id: string; version: string}[]} | undefined;
    const current = last?.profile === STORY_QA_PROFILE_ID && (last.manifest ?? []).some(item => item.id === STORY_QA_PROFILE_ID && item.version === STORY_QA_PROFILE_VERSION);
    return current ? null : EARLIER_VERSION;
}

/** 续问没指定模型时接着用最近一轮的（还在候选里时）；早先记录里的裸模型名不在候选里，用默认模型。 */
function continuedChoice(config: QaConfig, previous: QaConversation): QaModelChoice {
    const last = previous.turns.at(-1)?.model;
    return last !== undefined && config.models.includes(last) ? {model: last} : {};
}

/** 观察者的回调与运行隔离：抛错只写一条诊断。网页断开等观察者一侧的错误不能改变这一轮的结果与保存。 */
function notify(call: () => void): void {
    try {
        call();
    } catch (error) {
        console.error(`nbstory：问答的观察者出错，已忽略：${error instanceof Error ? error.message : String(error)}`);
    }
}

/** 停下时的文字回复：去掉首尾空白后为空就没有回复（输出 10）；正文里没核实的出处列出来（输出 24）。 */
function replyOf(run: RunResult, ledger: ReadLedger): QaReply | null {
    const text = run.text.trim();
    if (text === "") return null;
    const unverifiedRefs = [...new Set(refsInText(text))].filter(ref => ledger.checkRef(ref) !== null);
    // 没有出处，这一轮也没读过原文：回答没有可核对的依据，单独标出来（输出 24）。
    const ungrounded = unverifiedRefs.length === 0 && ledger.chapters().length === 0;
    return {text, truncated: run.stopReason === "length", unverifiedRefs, ...(ungrounded ? {ungrounded: true} : {})};
}

/** 问答没有要换的模型时（只改位置）给内核的模型端口：解析不到，也不会被用到。 */
const NO_MODELS: ModelPort = {resolve: () => ({ok: false, code: "no-model"})};

/** 一问的会话环境（见文件头）。`tools` 为 null 时不声明工具（只改位置，不运行）。 */
function sessionEnv(parts: {store: LogStore; channel: StoryQaChannel; tools: StoryQaTools | null; models: ModelPort; outbound?: OutboundFilter}): SessionEnv {
    const profile = storyQaProfile(parts.channel);
    const {tools} = parts;
    return {
        store: parts.store,
        profiles: {resolve: key => (key === STORY_QA_PROFILE_ID ? profile : undefined)},
        models: parts.models,
        tools: {
            declarations: () => tools?.declarations ?? [],
            create: id => (tools === null ? Promise.reject(new Error(`问答会话没有工具 ${id}`)) : tools.create(id)),
        },
        resources: () => ({read: async () => undefined, resolve: uri => uri}),
        sessions: {get: id => Promise.reject(new Error(`问答会话打不开别的会话 ${id}`))},
        clock: systemClock,
        // 问答的工具都只读（查书与交卷）；万一有别的等级的调用也不执行。
        approve: async (_call, info) => (info.effect === "read" ? {verdict: "allow", by: "nb-story"} : {verdict: "deny", rejection: {code: "read-only", by: "nb-story"}}),
        ...(parts.outbound === undefined ? {} : {outbound: parts.outbound}),
    };
}

/**
 * 把存下的会话日志导回内存存储并打开会话。导回时存储按内核的规矩核对（seq 连续、事件形状），打开时按 Profile 的 id 取
 * 这一问的 Profile；哪一步不成都报 `notContinuable` 给的错，这时还没发任何请求。
 */
async function openStored(env: SessionEnv, log: {header: SessionHeader; events: readonly LogEvent[]}, notContinuable: (why: Detail) => QaError): Promise<SessionApi> {
    let created: Awaited<ReturnType<LogStore["create"]>>;
    try {
        created = await env.store.create(log.header, log.events);
    } catch (error) {
        throw notContinuable(because("log-invalid", {detail: error instanceof Error ? error.message : String(error)}));
    }
    if (!created.ok) throw notContinuable(because("log-invalid", {detail: created.code}));
    await env.store.close(created.value);
    const opened = await openSession(env, log.header.id);
    if (!opened.ok) throw notContinuable(because("session-not-restored", {detail: opened.code}));
    return opened.value;
}

/** 会话关闭之后，从内存存储读回整份日志（会话头与全部事件，大块内容已换回原文）。 */
async function exportLog(store: LogStore, id: string): Promise<{header: SessionHeader; events: readonly LogEvent[]}> {
    const opened = await store.open(id);
    if (!opened.ok) throw new Error(`读不回会话日志（${opened.code}）`);
    try {
        return {header: opened.value.header, events: opened.value.events};
    } finally {
        await store.close(opened.value);
    }
}

/**
 * 按 seq 把会话写下的事件交给 `onEvents`，每条一次，不漏不重：先订阅（期间来的帧先攒着），再按页补读 `afterSeq` 之后已经
 * 写下的，补完再放攒着的；`catchUp` 在关会话之前再补读一遍，出站过滤还在排队、没推到的事件也不缺。帧与补读都是同一个
 * 读者（会话的缺省读者，用户），过的是同一个出站过滤。不是日志事件的帧原样交给 `onFrame`。
 */
function followLog(api: SessionApi, afterSeq: number, onEvents: (events: LogEvent[]) => void, onFrame: (frame: QaRunFrame) => void): {catchUp(): Promise<void>; stop(): void} {
    let through = afterSeq;
    let pending: Frame[] | null = [];
    const take = (events: readonly LogEvent[]) => {
        const fresh = events.filter(event => event.seq > through);
        if (fresh.length === 0) return;
        through = fresh.at(-1)!.seq;
        onEvents(fresh);
    };
    const handle = (frame: Frame) => {
        if (frame.type === "log") take([frame.event]);
        else onFrame(frame);
    };
    const unsubscribe = api.subscribe(frame => (pending === null ? handle(frame) : pending.push(frame)));
    const readAll = async () => {
        for (let cursor = through, more = true; more;) {
            const page = await api.log({afterSeq: cursor, limit: 2000});
            take(page.events);
            ({through: cursor, more} = page);
        }
    };
    const ready = readAll().finally(() => {
        const frames = pending ?? [];
        pending = null;
        for (const frame of frames) handle(frame);
    });
    // 放弃（`abandon`）时没人等 `catchUp`：补读失败不能成为没人处理的 rejection；要等的人（`catchUp`）照样收到这个错。
    ready.catch(() => undefined);
    return {
        async catchUp() {
            await ready;
            await readAll();
        },
        stop: unsubscribe,
    };
}

/** 问一轮：先准备（会抛出开始前的错误），再运行。`nbstory ask` 用它；网页问答分两步调（见 `prepareQuestion`）。 */
export async function askQuestion(input: AskInput): Promise<QaOutcome> {
    return (await prepareQuestion(input)).run();
}

/**
 * 准备好、还没开始的一轮。开始前的错误（查询失败、全读超上限、续问不了）都在 `prepareQuestion` 里抛出，不会推迟到
 * `run`：网页问答在准备成功后才登记运行、回复页面，失败的直接作为请求的错误返回，运行表里不会留下没人收口的一项。
 * 准备好之后必须二选一：`run()` 一次，或者不运行了就 `abandon()` 关掉已建的会话（什么也不保存）。
 */
export interface PreparedQuestion {
    /** 对话 id：新对话是 `conversationId` 或新生成的，续问是原对话的。 */
    readonly id: string;
    /** 这一轮是对话的第几轮（从 1 数）。 */
    readonly turn: number;
    /** 这一轮在会话日志里第一条事件的 seq（同记录的 `logFrom`）：续问带新位置时，位置事件算这一轮的。 */
    readonly logFrom: number;
    /** 这一轮用的模型，`服务商/模型名`。 */
    readonly model: string;
    /** 对话的阅读位置与做法（续问时是记录里的）。 */
    readonly at: Position;
    readonly mode: QaMode;
    /** 这一轮固定在哪本书（书 id）的哪一代上：同 id 删掉又导入的书是另一代，这一轮不属于它。 */
    readonly book: string;
    readonly generation: string;
    /** 准备时磁盘上记录的位置改动次数（新对话为 0）：网页用它判断运行是否还接得上记录。 */
    readonly baseChanges: number;
    run(): Promise<QaOutcome>;
    abandon(): Promise<void>;
}

type TurnOutcome = Pick<QaTurn, "status" | "answer" | "reply" | "error">;

export async function prepareQuestion(input: AskInput): Promise<PreparedQuestion> {
    const started = Date.now();
    const startedAt = new Date(started).toISOString();
    const start = input.continueFrom === undefined ? await startNew(input, started) : await startContinued(input, input.continueFrom);
    const {book, at, mode, ledger, previous, id} = start;
    // 没选模型（包括只给了推理档）时续问接着用上一轮的模型（qa.md 输出 40）。
    const chosen = resolveQaModel(input.config, {...(previous === null ? {} : continuedChoice(input.config, previous)), ...input.model});
    const qaModel = input.keyEnv === undefined ? chosen : {...chosen, resolved: onlyKeysIn(chosen.resolved, keyVariables(input.config, chosen.ref), input.keyEnv)};

    // 位置事件还没写，图进度要按写了之后的算：这一问的工具看到的是改过位置的对话。
    const positions = start.log === null ? null : start.position === null ? start.log.events : [...start.log.events, {type: STORY_QA_POSITION_EVENT, data: start.position}];
    const state: QaToolState = {book, at, graphAt: start.reach.graphAt, reach: start.reach, staleGraph: staleGraphOf(positions, start.reach.committed), ledger, answer: null};
    const store = createMemoryStore();
    const channel = createPositionChannel();
    const env = sessionEnv({store, channel, tools: storyQaTools(state, start.features, start.answer), models: input.models ?? qaModelPort(qaModel), outbound: spoilerFilter(createVisibility(book, start.reach))});
    const sessionId = start.log?.header.id ?? id;
    const startSeq = start.log?.events.at(-1)?.seq ?? 0;
    const logFrom = startSeq + 1;

    let outcome: TurnOutcome = {status: "interrupted", answer: null, reply: null, error: null};
    const localFailure = (what: string, error: unknown): TurnOutcome => ({status: "failed", answer: null, reply: null, error: {code: "model_failed", kind: "local", message: `${what}: ${error instanceof Error ? error.message : String(error)}`}});
    let api: SessionApi | null = null;
    if (start.log === null) {
        const initial = {title: book.meta.title, at: `${at.chapter}.${at.paragraph}`, mode, maxChapters: start.maxChapters, ...(start.features.ledger ? {} : {ledger: false}), answer: start.answer};
        try {
            const created = await createSession(env, {profile: STORY_QA_PROFILE_ID, initial, id, questions: "user"});
            if (created.ok) api = created.value;
            else outcome = localFailure("Local error", `the session could not be created (${created.code})`);
        } catch (error) {
            outcome = localFailure("Local error", error);
        }
    } else {
        api = await openStored(env, start.log, why => notContinuableError(id, why));
    }

    // 给人看的进度来自过了防剧透过滤的事件（同网页拿到的）。作答被退回的次数另按存下的日志数（见 `finish`）。
    const follower = api === null ? null : followLog(api, startSeq, events => {
        for (const event of events) {
            const data = event.data as {tool?: string; args?: Record<string, unknown>; status?: string; text?: string};
            if (event.type === "toolStarted" && data.tool !== undefined) {
                const tool = data.tool.startsWith("story.") ? data.tool.slice("story.".length) : data.tool;
                notify(() => input.onProgress?.({kind: "tool", tool, text: describeTool(tool, data.args ?? {})}));
            }
            if (event.type === "toolResult" && data.tool === ANSWER_TOOL_ID && data.status !== "ok") notify(() => input.onProgress?.({kind: "rejected", text: data.text ?? ""}));
        }
        if (input.onLogEvents !== undefined) notify(() => input.onLogEvents!(events));
    }, frame => {
        if (input.onFrame !== undefined) notify(() => input.onFrame!(frame));
    });
    if (api !== null && start.position !== null && !channel.write(start.position)) {
        follower?.stop();
        await closeSession(api);
        throw notContinuableError(id, "阅读位置写不进会话");
    }

    let usage = emptyUsage();
    let recheck: QaTurn["recheck"];

    /** 一次运行的收口 → 这一轮的结果；中止（aborted、interrupted）为 null，保持初值。 */
    function outcomeOf(run: RunResult): TurnOutcome | null {
        if (run.reason === "finished") {
            // 收尾工具只在校验通过时收口，答案就是它记下的那份；收了口却没有答案是本机的问题。
            if (run.result?.valid === true && state.answer !== null) return {status: "answered", answer: state.answer, reply: null, error: null};
            return localFailure("Local error", "the finishing tool ended the run without an answer");
        }
        if (run.reason === "error") {
            const error = run.error;
            return {status: "failed", answer: null, reply: null, error: {code: "model_failed", kind: error?.kind ?? "local", message: error?.message ?? error?.code ?? "The model request failed"}};
        }
        if (run.reason === "completed") {
            const reply = replyOf(run, ledger);
            return reply === null
                ? {status: "failed", answer: null, reply: null, error: {code: "no_answer", message: "The model stopped without calling answer and without a text reply"}}
                : {status: "answered", answer: null, reply, error: null};
        }
        return null;
    }

    /**
     * 跑这一轮：一次 `send`，Markdown 作答而回复里有没核实的出处时再 `send` 一次（出处复查，qa.md 的“出处复查”）。取消时中止
     * 当时在跑的那次运行；在两次之间取消的，第二次一开始就被中止。
     */
    async function runTurns(session: SessionApi): Promise<void> {
        let running: string | null = null;
        const abort = () => {
            if (running !== null) void session.abort({commandId: randomUUID(), runId: running}).catch(() => undefined);
        };
        const runOnce = async (message: UserInput): Promise<RunResult> => {
            const sent = await session.send({commandId: randomUUID(), input: message});
            if (!sent.ok) throw new Error(`The session refused the input (${sent.code})`);
            if (sent.value.runId === null) throw new Error("The session did not start a run for the input");
            running = sent.value.runId;
            if (input.signal?.aborted === true) abort();
            try {
                return await session.waitRun(running);
            } finally {
                running = null;
            }
        };
        input.signal?.addEventListener("abort", abort);
        try {
            const first = await runOnce({text: start.firstMessage});
            usage = addUsage(usage, first.usage);
            outcome = outcomeOf(first) ?? outcome;
            const refs = start.answer === "markdown" ? (outcome.reply?.unverifiedRefs ?? []) : [];
            if (refs.length > 0) {
                notify(() => input.onProgress?.({kind: "recheck", refs}));
                // 复查输入的 payload 记下这次查的是哪几处，日志里看得出这一轮为什么多了一次输入。
                const second = await runOnce({text: recheckMessage(refs), payload: {check: refs}});
                usage = addUsage(usage, second.usage);
                const rewritten = outcomeOf(second);
                // 第二次出错、被取消或没有文字：保留第一次的回复（用户已经看到它了），只记下复查没完成。
                if (rewritten?.reply != null) {
                    outcome = rewritten;
                    recheck = {unverified: refs.length, outcome: "rewritten"};
                } else recheck = {unverified: refs.length, outcome: second.reason === "aborted" || second.reason === "interrupted" ? "aborted" : "failed"};
            }
            if (outcome.answer !== null) notify(() => input.onProgress?.({kind: "answered"}));
        } finally {
            input.signal?.removeEventListener("abort", abort);
        }
    }

    async function finish(): Promise<QaOutcome> {
        let log: {header: SessionHeader; events: readonly LogEvent[]} | null = null;
        let exportProblem: string | null = null;
        if (api !== null) {
            try {
                log = await exportLog(store, sessionId);
            } catch (error) {
                exportProblem = error instanceof Error ? error.message : String(error);
            }
        }
        const turnEvents = log?.events.filter(event => event.seq >= logFrom) ?? [];
        // 作答被退回的次数：不只是我们的校验，内核的参数校验与“收尾要单独调用”的退回也算，所以按收尾工具的失败结果数。
        const rejections = turnEvents.filter(event => event.type === "toolResult" && (event.data as {tool?: string; status?: string}).tool === ANSWER_TOOL_ID && (event.data as {status?: string}).status !== "ok").length;
        const turn: QaTurn = {question: input.question, ...outcome, chaptersRead: ledger.chapters(), rejections, usage, ms: Date.now() - started, model: qaModel.ref, startedAt, logFrom, at, ...(recheck === undefined ? {} : {recheck})};
        const fixed = previous ?? {id, book: book.id, generation: book.generation, at, mode, maxChapters: start.maxChapters, startedAt};
        const conversation: Omit<QaConversation, "log"> = {
            id: fixed.id,
            book: fixed.book,
            generation: fixed.generation,
            at: fixed.at,
            mode: fixed.mode,
            maxChapters: fixed.maxChapters,
            answer: start.answer,
            read: ledger.snapshot(),
            turns: [...(previous?.turns ?? []), turn],
            ...(previous?.currentAt === undefined ? {} : {currentAt: previous.currentAt}),
            ...(previous?.positionChanges === undefined ? {} : {positionChanges: previous.positionChanges}),
            startedAt: fixed.startedAt,
        };
        const result: QaTurnResult = {id, book: conversation.book, generation: conversation.generation, at, mode, turn: conversation.turns.length, ...turn};
        const unsaved = (message: string): QaOutcome => ({result, conversation: {...conversation, log: null}, recordSaved: false, notSaved: {reason: "write_failed", message}});
        if (exportProblem !== null) return unsaved(exportProblem);
        // 会话没建起来就没有日志：存一份空日志会被当成旧格式，`qa.get` 给出错的原因，所以这一轮只返回结果、不保存。
        if (log === null) return unsaved("会话没有建起来，没有会话日志可存");
        // 记录写上了新位置，日志里就必须有那条位置事件：两者对不上的不保存。
        if (start.position !== null && !turnEvents.some(event => event.type === STORY_QA_POSITION_EVENT)) return unsaved("阅读位置的改动没有写进会话日志");
        let saved: Awaited<ReturnType<QaRecords["save"]>>;
        try {
            saved = await new QaRecords(input.api.library, book.id).save(conversation, sessionLogJsonl(log.header, log.events), {expectTurns: previous?.turns.length ?? 0, expectChanges: start.positionChanges});
        } catch (error) {
            return unsaved(error instanceof Error ? error.message : String(error));
        }
        return saved.saved ? {result, conversation: saved.conversation, recordSaved: true} : {result, conversation: {...conversation, log: null}, recordSaved: false, notSaved: {reason: saved.reason}};
    }

    const created = api;
    let settled = false;
    const claim = (what: string) => {
        if (settled) throw new Error(`这一轮已经${what}过了`);
        settled = true;
    };
    return {
        id,
        turn: (previous?.turns.length ?? 0) + 1,
        logFrom,
        model: qaModel.ref,
        at,
        mode,
        book: book.id,
        generation: book.generation,
        baseChanges: start.positionChanges,
        async run() {
            claim("运行或放弃");
            if (created !== null) {
                try {
                    await runTurns(created);
                } catch (error) {
                    outcome = localFailure("Local error", error);
                }
                try {
                    await follower?.catchUp();
                } catch (error) {
                    console.error(`nbstory：问答过程的最后几条事件没能交给观察者：${error instanceof Error ? error.message : String(error)}`);
                }
                follower?.stop();
                try {
                    await closeSession(created);
                } catch (error) {
                    if (outcome.status !== "failed") outcome = localFailure("Closing the session failed", error);
                }
            }
            return finish();
        },
        async abandon() {
            claim("运行或放弃");
            follower?.stop();
            if (created !== null) await closeSession(created);
        },
    };
}

/**
 * 在对话中途改阅读位置（t25）：把存下的会话导回、打开，写一条位置事件，记录写上新的当前位置，照追问的写法写新日志、
 * 记录改名发布；不发模型请求。只有图当目录的对话能改；位置没变不写。返回改后的对话，没变时 `changed` 为 false。
 */
export async function changePosition(input: {api: StoryApi; book: string | undefined; conversation: string; at: PositionInput}): Promise<{conversation: QaConversation; changed: boolean}> {
    const notChangeable = (why: Detail) => new QaError(problem("position-not-changeable", {id: input.conversation, detail: why}));
    const {book, previous, header, events} = await readConversation(input, input.conversation, notChangeable);
    const planned = await planPositionChange(book, previous, input.at);
    if (planned === null) return {conversation: previous, changed: false};
    const store = createMemoryStore();
    const channel = createPositionChannel();
    const env = sessionEnv({store, channel, tools: null, models: NO_MODELS});
    const api = await openStored(env, {header, events}, notChangeable);
    // 会话空闲：写入排进指令队列，关会话时先排空队列，关完日志里就有它。
    const written = channel.write(planned.position);
    await closeSession(api);
    const log = await exportLog(store, header.id);
    if (!written || log.events.at(-1)?.type !== STORY_QA_POSITION_EVENT) throw notChangeable(because("position-not-written"));
    const {log: _log, ...fixed} = planned.conversation;
    const saved = await new QaRecords(input.api.library, book.id).save(fixed, sessionLogJsonl(log.header, log.events), {expectTurns: previous.turns.length, expectChanges: previous.positionChanges ?? 0});
    if (!saved.saved) throw new QaError(saved.reason === "conflict" ? problem("conversation-changed", {id: input.conversation}) : saved.reason === "book_not_found" ? problem("position-book-gone") : problem("position-book-format"));
    return {conversation: saved.conversation, changed: true};
}
