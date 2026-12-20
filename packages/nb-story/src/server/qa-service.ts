/**
 * 独立服务里的网页问答与设置（docs/specs/story/qa.md 的“网页”）：`qa.*` 与 `config.*` 方法、本服务运行的问答表、
 * 运行中的推送，以及删除与停止时的收口。
 *
 * 一轮问答跑在服务进程里，不绑在请求上：`qa.start` 先准备（引擎的 `prepareQuestion`：读配置、书、位置、全读的
 * 原文、续问的记录与日志，开始前的错误都在这里作为请求的错误返回），成功后才登记运行、回复页面，之后在后台运行与
 * 保存。页面断开、刷新都不影响它。
 *
 * 接纳与收口（照 ingest-service.ts）：
 * - 一个对话同一时间只有一轮：准备中或运行中的对话再 `start` 得到 `qa_busy`。准备中的登记在第一个 await 之前。
 * - 删除对话、删除书（`exclusive`）、停止服务都先同步关上相应范围的门（之后的 `start` 得到 `qa_busy`），再取消并
 *   等待范围内正在准备、运行与保存的轮次，然后才删、才停。门关之前接纳、准备完才发现门关了的一轮直接放弃：不发
 *   请求、不写记录。
 * - 结束的运行留在表里，直到这个对话下一轮开始、对话或书被删、或服务停止：保存失败时它是这一轮唯一的来源。
 *
 * 推送：每个运行有自己的订阅者；引擎的回调同步地把过了防剧透过滤的日志事件与不进日志的内核帧（增量、状态、工具执行完）
 * 按发生顺序转成 `QaFrame` 送出，增量帧不合并、逐块转发。每个订阅者各自记着已经收到的日志 seq（重复的事件不再送），
 * 增量帧的 `n` 也按订阅者重编：中途加入的从它收到的第一块起算 1，丢了块的订阅者从 `n` 不连续看得出来。送帧抛错只退订
 * 那一个订阅者。
 */

import {randomUUID} from "node:crypto";

import {catalogModel, discoverModels, listCatalog, providerKeyReady} from "@notnotype/nb-harness";
import type {LogEvent, ModelPort} from "@notnotype/nb-harness/kernel/contracts";

import {problem, detailText, failureBody, type FailureBody} from "../contract/problems";
import {schemaProblems, type StoryApi} from "../core/api";
import {StoryError, type StoryErrorCode} from "../core/errors";
import {answerModeOf, currentPosition, highestPosition, QaRecords, newQaRecordId, type QaConversation, type QaTurn} from "../core/qa-records";
import {QA_FIRST_TURN_RUNNING, QA_FIRST_TURN_UNSAVED, QA_METHODS, type QaFrame, type QaKernelFrame, type QaMethod, type QaRunView, type ViewerParams, type ViewerResult} from "../contract/contract";
import {ABSENT_CONFIG, currentConfigDigest, defaultConfigPath, readQaConfigFile, readQaConfigShape, saveQaConfig, type Effort, type QaConfig} from "../qa/config";
import {createVisibility, spoilerFilterEvents} from "../qa/spoiler";
import {parseSessionLog} from "../qa/session-log";
import {resolveReach} from "../qa/reach";
import {changePosition, continuationProblem, prepareQuestion, withoutFullText, type PreparedQuestion, type QaOutcome} from "../qa/engine";
import {QaError, type QaErrorCode} from "../qa/errors";
import {envHas, startupEnv, startupKeyReady} from "../platform/startup-env";

import {configCatalog, modelOf, resolveQaModel} from "../qa/harness-model";
import {probeModel} from "../qa/probe";

/** 一问一条的旧记录（`log` 为 null）当时没有会话日志，网页只显示记录本身。 */
const NO_SESSION_LOG = "这是旧形状的记录，当时没有会话日志，只显示问答本身";

export type QaServiceOutcome<M extends QaMethod> = {ok: true; value: ViewerResult<M>} | {ok: false; error: FailureBody<StoryErrorCode | QaErrorCode>};

export interface QaSubscription {
    /** 为假时（没有运行，或运行已经结束）第一帧之后不会再有帧，调用方结束这条流。 */
    readonly live: boolean;
    close(): void;
}

export interface QaService {
    call<M extends QaMethod>(method: M, params: unknown): Promise<QaServiceOutcome<M>>;
    /** 订阅一个对话的运行：同步送出第一帧 `snapshot`，之后按顺序送，最后一帧是 `ended`。`send` 抛错即退订。 */
    subscribe(book: string, conversation: string, send: (frame: QaFrame) => void): QaSubscription;
    /** 删除书时用：关上这本书的门，取消并等待它的全部轮次，再运行 `task`，最后开门。 */
    exclusive<T>(book: string, task: () => Promise<T>): Promise<T>;
    /** 关门、取消全部轮次并等它们保存完；可以多次调用。 */
    close(): Promise<void>;
}

export interface QaServiceOptions {
    api: StoryApi;
    /** 配置文件；不给时用默认位置（与 `nbstory config` 相同）。 */
    configPath?: string;
    /** 密钥环境变量有没有值按它看；不给时是服务进程的环境。 */
    env?: NodeJS.ProcessEnv;
    /** 换掉按配置选出的模型端口（问答与测试连接都用）；脚本化模型的测试用它。 */
    models?: ModelPort;
    /** 测试连接最多等多久，默认 60 秒。 */
    probeTimeoutMs?: number;
}

/** 没有配置文件时的起点：第 2 版的空配置，不合格（候选为空），保存前要先选一个模型。 */
const STARTER_CONFIG = {models: [], model: {use: ""}};

type RunSaved = QaRunView["saved"];

interface Run {
    readonly book: string;
    /** 这一轮固定在这本书的哪一代上：同 id 删掉又导入的书（例如命令行做的）是另一代，列表与读取不把它算进去。 */
    readonly generation: string;
    readonly fixed: Omit<QaRunView, "state" | "result" | "saved">;
    readonly controller: AbortController;
    state: "running" | "ended";
    result: QaTurn | null;
    saved: RunSaved;
    /** 这一轮写下的日志事件（过了防剧透过滤，全读的原文已去掉）。保存成功后清空：记录里有了。 */
    events: LogEvent[];
    /** 运行与保存都结束时 settle（不会 reject）。 */
    done: Promise<void>;
    readonly subscribers: Set<Subscriber>;
}

/** 一个推送订阅者：送帧的函数，加上它已经收到的日志 seq 与各次请求的增量块数（见文件头）。 */
interface Subscriber {
    readonly send: (frame: QaFrame) => void;
    /** 已经送出的最大日志 seq；快照里的事件也算。 */
    through: number;
    /** 每次模型请求（`request`）已送出的增量块数。 */
    readonly sent: Map<number, number>;
}

const failedProbe = (kind: string, detail: string) => ({kind, ...failureBody(problem("model-failed", {kind, detail}))});
const keyOf = (book: string, conversation: string): string => `${book}\u0000${conversation}`;

/** 网页拿到的日志事件：只有全读对话第一轮的用户输入要去掉原文（engine.ts 的 `withoutFullText`）。 */
function projection(mode: string, turn: number, question: string): (event: LogEvent) => LogEvent {
    return mode === "full" && turn === 1 ? event => withoutFullText(event, question) : event => event;
}

export function createQaService(options: QaServiceOptions): QaService {
    const {api} = options;
    const configPath = options.configPath ?? defaultConfigPath();
    const env = options.env ?? startupEnv;
    const probeTimeout = options.probeTimeoutMs ?? 60_000;
    const models = options.models === undefined ? {} : {models: options.models};
    // 目录服务商的密钥有没有值：服务启动时取一次（OMP 的取法读进程环境与 .env，不收注入的 env；qa.md 的 models.catalog）。
    // 启动环境里一个相关变量都没有时按没有算：OMP 导入时读进来的 .env 不算（adr 0032）。
    const catalogKeys = new Map(listCatalog().map(provider => [provider.id, providerKeyReady(provider.id) && startupKeyReady(provider.keyEnvs, env)]));

    const runs = new Map<string, Run>();
    /** 已经接纳、还在准备的轮次，按“书/对话”；settle 时这一轮要么已登记进 `runs`，要么已放弃。 */
    const preparing = new Map<string, Promise<void>>();
    /** 关着的门：值是同时关着它的次数。 */
    const closedBooks = new Map<string, number>();
    const closedConversations = new Map<string, number>();
    let closing: Promise<void> | null = null;

    function shut(gates: Map<string, number>, key: string): () => void {
        gates.set(key, (gates.get(key) ?? 0) + 1);
        return () => {
            const left = gates.get(key)! - 1;
            if (left === 0) gates.delete(key);
            else gates.set(key, left);
        };
    }

    function admitting(book: string, key: string): boolean {
        return closing === null && !closedBooks.has(book) && !closedConversations.has(key);
    }

    function viewOf(run: Run): QaRunView {
        return {...run.fixed, state: run.state, result: run.result, saved: run.saved};
    }

    /** 逐个订阅者送帧；`frameFor` 按订阅者的状态做出要送的帧（没有要送的返回 null）。送帧抛错只退订那一个订阅者。 */
    function broadcast(run: Run, frameFor: (subscriber: Subscriber) => QaFrame | null): void {
        for (const subscriber of run.subscribers) {
            try {
                const frame = frameFor(subscriber);
                if (frame !== null) subscriber.send(frame);
            } catch (error) {
                run.subscribers.delete(subscriber);
                console.warn({error, conversation: run.fixed.conversation}, "问答推送失败，已退订这个订阅者");
            }
        }
    }

    function pushFrame(run: Run, frame: QaKernelFrame): void {
        broadcast(run, subscriber => {
            if (frame.type !== "delta") return {type: "frame", runId: run.fixed.runId, frame};
            const n = (subscriber.sent.get(frame.request) ?? 0) + 1;
            subscriber.sent.set(frame.request, n);
            return {type: "frame", runId: run.fixed.runId, frame: {...frame, n}};
        });
    }

    function pushLog(run: Run, events: readonly LogEvent[]): void {
        const shown = events.map(projection(run.fixed.mode, run.fixed.turn, run.fixed.question));
        run.events.push(...shown);
        broadcast(run, subscriber => {
            const fresh = shown.filter(event => event.seq > subscriber.through);
            if (fresh.length === 0) return null;
            subscriber.through = fresh.at(-1)!.seq;
            return {type: "log", runId: run.fixed.runId, events: fresh};
        });
    }

    function end(run: Run, result: QaTurn | null, saved: NonNullable<RunSaved>): void {
        run.state = "ended";
        run.result = result;
        run.saved = saved;
        if (saved.ok) run.events = [];
        broadcast(run, () => ({type: "ended", run: viewOf(run)}));
        run.subscribers.clear();
    }

    function finish(run: Run, outcome: QaOutcome): void {
        const saved: NonNullable<RunSaved> = outcome.recordSaved
            ? {ok: true}
            : {ok: false, reason: outcome.notSaved.reason, ...(outcome.notSaved.reason === "write_failed" ? {message: outcome.notSaved.message} : {})};
        end(run, outcome.conversation.turns.at(-1)!, saved);
    }

    /** 取消并等待这些对话正在准备、运行与保存的轮次，再从表里去掉。调用方已经关上了它们的门。 */
    async function settle(keys: (key: string) => boolean): Promise<void> {
        for (const [key, run] of runs) if (keys(key) && run.state === "running") run.controller.abort();
        await Promise.all([...preparing].filter(([key]) => keys(key)).map(([, pending]) => pending));
        // 门关之前接纳、刚准备完的已经放弃；准备完时门还开着的，已经登记进表，这里一并取消。
        for (const [key, run] of runs) if (keys(key) && run.state === "running") run.controller.abort();
        await Promise.all([...runs].filter(([key]) => keys(key)).map(([, run]) => run.done));
        for (const key of [...runs.keys()]) if (keys(key)) runs.delete(key);
    }

    async function openRecords(book: string): Promise<{records: QaRecords; generation: string}> {
        const opened = await api.openBook(book);
        return {records: new QaRecords(api.library, opened.id), generation: opened.generation};
    }

    async function start(params: ViewerParams<"qa.start">): Promise<ViewerResult<"qa.start">> {
        const id = params.conversation ?? newQaRecordId();
        const key = keyOf(params.book, id);
        if (!admitting(params.book, key)) throw new QaError(problem("conversation-closing"));
        if (preparing.has(key) || runs.get(key)?.state === "running") throw new QaError(problem("conversation-running", {id}));

        const controller = new AbortController();
        let run: Run | null = null;
        /** 准备期间写下的日志事件（新对话的建会话事件、续问带的位置事件）：登记运行时交给它。 */
        const early: LogEvent[] = [];
        if (params.conversation !== undefined && (params.mode !== undefined || params.answer !== undefined)) {
            throw new StoryError(problem("continue-with-mode"));
        }
        const preparation = (async (): Promise<PreparedQuestion> => {
            const {config} = await readQaConfigFile(configPath, configCatalog());
            const choice = modelChoice(config, params);
            return prepareQuestion({
                api,
                book: params.book,
                question: params.question,
                config,
                keyEnv: env,
                ...(choice === null ? {} : {model: choice}),
                ...(params.conversation === undefined ? {conversationId: id, mode: params.mode ?? "graph", ...(params.at === undefined ? {} : {at: params.at}), ...(params.answer === undefined ? {} : {answer: params.answer})} : {continueFrom: id, ...(params.at === undefined ? {} : {at: params.at})}),
                signal: controller.signal,
                // 不进日志的帧只在运行时有；日志事件在准备时就有（建会话、位置事件），先留着。
                onFrame: frame => {
                    if (run !== null && (frame.type === "delta" || frame.type === "status" || frame.type === "tool")) pushFrame(run, frame);
                },
                onLogEvents: events => {
                    if (run !== null) pushLog(run, events);
                    else early.push(...events);
                },
                ...models,
            });
        })();
        let registered!: () => void;
        preparing.set(key, new Promise<void>(resolve => (registered = resolve)));
        let prepared: PreparedQuestion;
        try {
            prepared = await preparation;
        } catch (error) {
            preparing.delete(key);
            registered();
            throw error;
        }
        try {
            if (!admitting(params.book, key)) {
                await prepared.abandon().catch((error: unknown) => console.warn({error, conversation: id}, "放弃一轮时关闭会话失败"));
                throw new QaError(problem("conversation-closing"));
            }
            const current: Run = {
                book: params.book,
                generation: prepared.generation,
                fixed: {
                    runId: randomUUID(),
                    conversation: id,
                    turn: prepared.turn,
                    baseTurns: prepared.turn - 1,
                    baseChanges: prepared.baseChanges,
                    logFrom: prepared.logFrom,
                    question: params.question,
                    at: prepared.at,
                    mode: prepared.mode,
                    model: prepared.model,
                    startedAt: new Date().toISOString(),
                },
                controller,
                state: "running",
                result: null,
                saved: null,
                events: early.map(projection(prepared.mode, prepared.turn, params.question)),
                done: Promise.resolve(),
                subscribers: new Set(),
            };
            run = current;
            runs.set(key, current);
            current.done = prepared.run().then(
                outcome => finish(current, outcome),
                (error: unknown) => {
                    // 引擎把运行与保存的失败都收成结果；走到这里是没预料到的本机错误。
                    console.error({error, conversation: id}, "问答运行出错");
                    end(current, null, {ok: false, reason: "write_failed", message: "服务内部出错，详情见服务的日志"});
                },
            );
            return {conversation: id, runId: current.fixed.runId, turn: current.fixed.turn};
        } finally {
            preparing.delete(key);
            registered();
        }
    }

    /**
     * 在对话中途改阅读位置（t25）：和一轮问答共用“对话占用”：这个对话有一轮在跑或在准备时是 `qa_busy`，改的期间也挡住新的
     * 一轮。不发模型请求；位置没变时 `changed` 为 false。
     */
    async function position(params: ViewerParams<"qa.position">): Promise<ViewerResult<"qa.position">> {
        const id = params.conversation;
        const key = keyOf(params.book, id);
        if (!admitting(params.book, key)) throw new QaError(problem("conversation-closing"));
        if (preparing.has(key) || runs.get(key)?.state === "running") throw new QaError(problem("position-while-running", {id}));
        let registered!: () => void;
        preparing.set(key, new Promise<void>(resolve => (registered = resolve)));
        try {
            const result = await changePosition({api, book: params.book, conversation: id, at: params.at});
            return {changed: result.changed, at: currentPosition(result.conversation)};
        } finally {
            preparing.delete(key);
            registered();
        }
    }

    /**
     * 这一轮指定的模型与推理档；都没给时为 null（引擎按 qa.md 输出 40 取）。模型不在候选里、推理档不是这个模型支持的档
     * 是这次请求的错（invalid_params），在登记运行之前报：页面过期的选择不应变成配置错误，也不留运行项。
     */
    function modelChoice(config: QaConfig, params: ViewerParams<"qa.start">): {model?: string; thinking?: Effort} | null {
        if (params.model === undefined && params.thinking === undefined) return null;
        if (params.model !== undefined && !config.models.includes(params.model)) throw new StoryError(problem("model-not-candidate", {model: params.model}));
        if (params.thinking !== undefined) {
            // 推理档要对着这一轮实际用的模型查；续问没给模型时那是引擎按记录定的，所以给推理档就要同时给模型。
            if (params.model === undefined) throw new StoryError(problem("thinking-without-model"));
            const ref = params.model;
            const efforts = resolveQaModel(config, {model: ref}).efforts;
            if (!efforts.includes(params.thinking)) throw new StoryError(problem("thinking-unsupported", {model: ref, thinking: params.thinking, efforts}));
        }
        return {...(params.model === undefined ? {} : {model: params.model}), ...(params.thinking === undefined ? {} : {thinking: params.thinking})};
    }

    async function stop(params: ViewerParams<"qa.stop">): Promise<ViewerResult<"qa.stop">> {
        // 只停已经开始运行的；准备中的一轮页面还拿不到，没有停的入口。停下的一轮按引擎规则记为中断。
        const run = runs.get(keyOf(params.book, params.conversation));
        if (run?.state === "running") run.controller.abort();
        return {};
    }

    async function remove(params: ViewerParams<"qa.remove">): Promise<ViewerResult<"qa.remove">> {
        const key = keyOf(params.book, params.id);
        const reopen = shut(closedConversations, key);
        try {
            const hadRun = runs.has(key) || preparing.has(key);
            await settle(candidate => candidate === key);
            const {records, generation} = await openRecords(params.book);
            try {
                await records.remove(params.id, generation);
            } catch (error) {
                // 只在内存里的首轮（还在跑或没保存）没有记录：删掉运行就是删掉了这个对话。
                if (!(hadRun && error instanceof StoryError && error.code === "qa_record_not_found")) throw error;
            }
            return {};
        } finally {
            reopen();
        }
    }

    /** 这本书当前这一代上的运行；别的一代的（同 id 删掉又导入之前的）不算。 */
    function runOf(book: string, conversation: string, generation: string): Run | undefined {
        const run = runs.get(keyOf(book, conversation));
        return run?.generation === generation ? run : undefined;
    }

    function listRow(run: Run): ViewerResult<"qa.list">["conversations"][number]["run"] {
        return {runId: run.fixed.runId, state: run.state, saved: run.saved === null ? null : run.saved.ok};
    }

    async function list(params: ViewerParams<"qa.list">): Promise<ViewerResult<"qa.list">> {
        const {records, generation} = await openRecords(params.book);
        const listed = await records.list(generation);
        const rows: ViewerResult<"qa.list">["conversations"] = listed.records.map(record => {
            const last = record.turns.at(-1)!;
            const run = runOf(params.book, record.id, generation);
            return {id: record.id, question: record.turns[0]!.question, turns: record.turns.length, status: last.status, at: record.at, currentAt: currentPosition(record), highestAt: highestPosition(record), mode: record.mode, startedAt: record.startedAt, updatedAt: last.startedAt, run: run === undefined ? null : listRow(run)};
        });
        const saved = new Set(listed.records.map(record => record.id));
        for (const run of runs.values()) {
            if (run.book !== params.book || run.generation !== generation || saved.has(run.fixed.conversation)) continue;
            const {conversation, question, at, mode, startedAt} = run.fixed;
            rows.push({id: conversation, question, turns: 0, status: run.result?.status ?? null, at, currentAt: at, highestAt: at, mode, startedAt, updatedAt: startedAt, run: listRow(run)});
        }
        rows.sort((a, b) => (a.id < b.id ? 1 : a.id > b.id ? -1 : 0));
        return {conversations: rows, broken: listed.broken};
    }

    /**
     * 读记录要 await，期间这一轮可能刚保存完，读到的记录与运行状态不是同一时刻的：
     * - 运行已结束并保存，记录却是保存前的：再读一次记录；
     * - 记录已有这一轮，运行还没标结束：保存完到标结束只隔几个微任务，让出一次事件循环再读。让出之后仍是这样，就是
     *   命令行先保存了一轮（运行基于较早的记录），照实返回。
     * 页面拿到的记录与运行因此是同一时刻的（实现审查网页第 14 条）。
     */
    async function get(params: ViewerParams<"qa.get">): Promise<ViewerResult<"qa.get">> {
        for (let attempt = 0; ; attempt += 1) {
            const {result, generation} = await getOnce(params);
            const run = runOf(params.book, params.id, generation);
            const turns = result.record?.turns.length ?? 0;
            const stale = run?.state === "ended" && run.saved?.ok === true && turns < run.fixed.turn;
            const unfinished = run?.state === "running" && turns >= run.fixed.turn;
            if ((!stale && !unfinished) || attempt >= 2) return run === undefined ? result : {...result, run: viewOf(run)};
            if (unfinished) await new Promise(resolve => setTimeout(resolve, 0));
        }
    }

    /**
     * 网页拿到的日志事件：工具参数与结果里阅读位置之前搜不到的词不显示，思考块去掉（qa/spoiler.ts）；全读对话第一轮的输入
     * 去掉原文（按各轮的 `logFrom` 划出第一轮）。位置取对话现在的位置：往回调之后，旧回合里原本能看的词也跟着收起来。位置
     * 落不到这本书里（书被改过）时按第 1 章第 1 段算，宁可多隐藏。
     */
    async function readableEvents(bookId: string, conversation: QaConversation, events: readonly LogEvent[]): Promise<LogEvent[]> {
        const book = await api.openBook(bookId);
        const reach = await resolveReach(book, currentPosition(conversation)).catch(() => resolveReach(book, {chapter: 1, paragraph: 1}));
        const safe = await spoilerFilterEvents(createVisibility(book, reach), events);
        if (conversation.mode !== "full") return safe;
        const firstEnd = conversation.turns[1]?.logFrom ?? Number.POSITIVE_INFINITY;
        const question = conversation.turns[0]!.question;
        return safe.map(event => (event.seq < firstEnd ? withoutFullText(event, question) : event));
    }

    async function getOnce(params: ViewerParams<"qa.get">): Promise<{result: ViewerResult<"qa.get">; generation: string}> {
        const {records, generation} = await openRecords(params.book);
        const run = runOf(params.book, params.id, generation);
        let conversation: QaConversation;
        /** 日志文件读不到的原因（记录里没有日志、文件没了）；读到了为 null。 */
        let unread: string | null = null;
        let parsed: ReturnType<typeof parseSessionLog> | null = null;
        try {
            const read = await records.getWithLog(params.id, generation);
            conversation = read.conversation;
            // 一问一条的旧记录（`log` 为 null）只按记录显示：记录旁那份旧格式日志不迁移（迁移报“无日志”），读出来再提示
            // 迁移命令，用户跑完仍是同一句，所以不看它。
            if (conversation.log === null) unread = NO_SESSION_LOG;
            else if (read.log.ok) parsed = parseSessionLog(read.log.jsonl);
            else unread = detailText(read.log.problem);
        } catch (error) {
            if (run === undefined || !(error instanceof StoryError && error.code === "qa_record_not_found")) throw error;
            const reason = run.state === "running" ? QA_FIRST_TURN_RUNNING : QA_FIRST_TURN_UNSAVED;
            return {result: {record: null, log: {ok: true, events: []}, continuable: {ok: false, reason}, run: viewOf(run)}, generation};
        }
        const log: ViewerResult<"qa.get">["log"] = parsed === null ? {ok: false, problem: unread!} : parsed.ok ? {ok: true, events: await readableEvents(params.book, conversation, parsed.events)} : {ok: false, problem: parsed.problem};
        // 续问不了的原因：早先版本的 Profile 或旧格式的日志同样报“早先版本，只能查看”（不提迁移，迁移是看过程用的），不等到恢复会话才失败。
        let continuable: ViewerResult<"qa.get">["continuable"];
        if (conversation.log === null) continuable = {ok: false, reason: "这是旧形状的记录，只能查看，不能续问"};
        else if (parsed === null) continuable = {ok: false, reason: unread!};
        else if (!parsed.ok && !parsed.legacy) continuable = {ok: false, reason: parsed.problem};
        else {
            const stale = continuationProblem(parsed.ok ? parsed.events : null);
            continuable = stale === null ? {ok: true} : {ok: false, reason: detailText(stale)};
        }
        const {id, at, mode, maxChapters, turns, startedAt, currentAt, positionChanges} = conversation;
        return {result: {record: {id, at, mode, answer: answerModeOf(conversation), maxChapters, turns, ...(currentAt === undefined ? {} : {currentAt}), ...(positionChanges === undefined ? {} : {positionChanges}), startedAt}, log, continuable, run: run === undefined ? null : viewOf(run)}, generation};
    }

    function keysOf(config: unknown): Record<string, boolean> {
        const value = config as {providers?: Record<string, {apiKeyEnv?: unknown}>; ingest?: {model?: {apiKeyEnv?: unknown}; recall?: {model?: {apiKeyEnv?: unknown}}}};
        const names = [...Object.values(value.providers ?? {}).map(provider => provider.apiKeyEnv), value.ingest?.model?.apiKeyEnv, value.ingest?.recall?.model?.apiKeyEnv];
        // 用 fromEntries 建字典：变量名可以是 `__proto__`，按下标赋值会落到原型的 setter 上。
        return Object.fromEntries(names.filter((name): name is string => typeof name === "string" && name !== "").map(name => [name, envHas(env, name)]));
    }

    async function configGet(): Promise<ViewerResult<"config.get">> {
        let digest: string;
        try {
            digest = await currentConfigDigest(configPath);
        } catch (error) {
            // 读不出来（是目录、没权限）：给一个不会与任何摘要相等的值，写入时在锁里再读，照样报写不了。
            if (error instanceof QaError && error.code === "qa_unconfigured") return {state: "invalid", problem: failureBody(error), digest: "unreadable", path: configPath, keys: {}};
            throw error;
        }
        if (digest === ABSENT_CONFIG) return {state: "absent", config: STARTER_CONFIG, digest, path: configPath, keys: keysOf(STARTER_CONFIG)};
        let read: {config: QaConfig; digest: string};
        try {
            read = await readQaConfigFile(configPath, configCatalog());
        } catch (error) {
            if (error instanceof QaError && error.code === "qa_unconfigured") return {state: "invalid", problem: failureBody(error), digest, path: configPath, keys: {}};
            throw error;
        }
        return {state: "valid", config: read.config, digest: read.digest, path: configPath, keys: keysOf(read.config)};
    }

    async function configSet(params: ViewerParams<"config.set">): Promise<ViewerResult<"config.set">> {
        let saved: {config: QaConfig; digest: string};
        try {
            saved = await saveQaConfig(configPath, params.config, {expect: params.expect, catalog: configCatalog()});
        } catch (error) {
            // 校验不过：说明里只有字段与规则，没有原值（qa 输出 19）。
            if (error instanceof QaError && error.code === "qa_unconfigured") throw new StoryError(problem("config-rejected", {detail: {problem: error.problem, params: error.params}}));
            throw error;
        }
        return {digest: saved.digest, path: configPath, keys: keysOf(saved.config)};
    }

    /**
     * 目录加配置里的自定义服务商。配置读不成（没有、坏了）时只给目录：设置页正要靠它写出第一份配置。字段之间的约束不成立
     * 的配置照样列出它的自定义服务商。
     */
    async function modelsCatalog(): Promise<ViewerResult<"models.catalog">> {
        const config = await readQaConfigShape(configPath).then(
            read => read.config,
            (error: unknown) => {
                if (error instanceof QaError && error.code === "qa_unconfigured") return null;
                throw error;
            },
        );
        const custom = Object.entries(config?.providers ?? {}).map(([id, provider]) => ({
            id,
            name: provider.name ?? id,
            source: "custom" as const,
            access: "key" as const,
            keyEnvs: [provider.apiKeyEnv],
            keySet: envHas(env, provider.apiKeyEnv),
            // 目录的价格投影固定写 USD（nb-harness 的 Model 不带币种）：自定义模型的币种以配置里写的为准，
            // 否则网页会把 CNY 与 USD 的金额当成同一种币种相加。
            models: provider.models.map(model => {
                const entry = catalogModel(modelOf(config!, `${id}/${model.id}`).model);
                const projected = model.price === undefined || entry.price === null ? entry : {...entry, price: {...entry.price, currency: model.price.currency}};
                return {...projected, efforts: [...projected.efforts]};
            }),
        }));
        const catalog = listCatalog().map(provider => ({
            ...provider,
            source: "catalog" as const,
            keySet: catalogKeys.get(provider.id) ?? false,
            keyEnvs: [...provider.keyEnvs],
            models: provider.models.map(model => ({...model, efforts: [...model.efforts]})),
        }));
        return {providers: [...custom, ...catalog]};
    }

    async function modelsDiscover(params: ViewerParams<"models.discover">): Promise<ViewerResult<"models.discover">> {
        const key = envHas(env, params.apiKeyEnv) ? env[params.apiKeyEnv]! : "";
        const result = await discoverModels({api: params.api, baseUrl: params.baseUrl, ...(key === "" ? {} : {apiKey: key})});
        return {
            state: result.state,
            status: "status" in result ? result.status : null,
            message: "message" in result ? result.message : null,
            models: result.state === "found" ? [...result.models] : [],
            keySet: key !== "",
        };
    }

    async function configTest(): Promise<ViewerResult<"config.test">> {
        const {config} = await readQaConfigFile(configPath, configCatalog());
        // 只测默认模型；推理档是夹过之后实际发出的。
        const fixed = {model: config.model.use, thinking: resolveQaModel(config).thinking ?? null};
        const started = Date.now();
        let result: Awaited<ReturnType<typeof probeModel>>;
        try {
            result = await probeModel(config, {signal: AbortSignal.timeout(probeTimeout), keyEnv: env, ...models});
        } catch (error) {
            return {...fixed, ok: false, ms: Date.now() - started, error: failedProbe("local", error instanceof Error ? error.message : String(error))};
        }
        if (result.ok) return {...fixed, ok: true, ms: result.ms, error: null};
        if (result.reason === "aborted") return {...fixed, ok: false, ms: result.ms, error: {kind: "timeout", ...failureBody(problem("model-silent", {seconds: probeTimeout / 1000}))}};
        if (result.reason === "not_finished") return {...fixed, ok: false, ms: result.ms, error: {kind: "local", ...failureBody(problem("model-not-finished", {reason: result.stopReason}))}};
        return {...fixed, ok: false, ms: result.ms, error: failedProbe(result.error.kind, result.error.message)};
    }

    const handlers: {[M in QaMethod]: (params: ViewerParams<M>) => Promise<ViewerResult<M>>} = {
        "qa.list": list,
        "qa.position": position,
        "qa.get": get,
        "qa.start": start,
        "models.catalog": modelsCatalog,
        "models.discover": modelsDiscover,
        "qa.stop": stop,
        "qa.remove": remove,
        "config.get": configGet,
        "config.set": configSet,
        "config.test": configTest,
    };

    return {
        async call(method, params) {
            try {
                const spec = QA_METHODS[method];
                const invalid = schemaProblems(spec.input, params);
                if (invalid) throw new StoryError(problem("params-invalid", {method, detail: invalid}));
                const value = await (handlers[method] as (params: unknown) => Promise<unknown>)(params);
                const broken = schemaProblems(spec.output, value);
                if (broken) throw new Error(`${method} 的结果不符合合同：${broken}`);
                return {ok: true, value: value as ViewerResult<typeof method>};
            } catch (error) {
                if (error instanceof StoryError || error instanceof QaError) return {ok: false, error: failureBody<StoryErrorCode | QaErrorCode>(error)};
                throw error;
            }
        },
        subscribe(book, conversation, send) {
            const run = runs.get(keyOf(book, conversation));
            const live = run?.state === "running";
            try {
                // 复制一份：进程内的订阅者会留着这一帧，而 `run.events` 之后还要接着追加。
                send({type: "snapshot", run: run === undefined ? null : viewOf(run), events: run === undefined ? [] : [...run.events]});
            } catch {
                return {live: false, close() {}};
            }
            if (!live) return {live: false, close() {}};
            const subscriber: Subscriber = {send, through: run!.events.at(-1)?.seq ?? 0, sent: new Map()};
            run!.subscribers.add(subscriber);
            return {live: true, close: () => void run!.subscribers.delete(subscriber)};
        },
        async exclusive(book, task) {
            const reopen = shut(closedBooks, book);
            try {
                const prefix = keyOf(book, "");
                await settle(key => key.startsWith(prefix));
                return await task();
            } finally {
                reopen();
            }
        },
        close() {
            closing ??= settle(() => true);
            return closing;
        },
    };
}

export function isQaMethod(method: string): method is QaMethod {
    return Object.hasOwn(QA_METHODS, method);
}
