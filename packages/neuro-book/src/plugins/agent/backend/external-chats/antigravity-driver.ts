/**
 * 官方 Antigravity ACP 引擎驱动（docs/specs/agent/external-sessions.md）：所有 Antigravity 外部对话共用一个
 * `agy acp --dangerously-skip-permissions` 子进程，经 stdio JSON-RPC 2.0 建会话、续聊、流式收回复并按会话隔离注入 NeuroBook MCP 凭据。
 * 账号状态与双模型组额度分别经本机官方 `agy login --status` 与 `agy usage --json` 合规读取，不读凭据文件、不存邮箱与额度。
 */

import {homedir} from "node:os";

import {spawnOwnedProcess} from "@notnotype/owned-process";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import {applyExternalModelSettings, resolveRuntime} from "../../shared/external-chats";
import type {ChatFailure, CodexCatalog, CodexOverview, CodexUsage, RuntimePick} from "../../shared/external-chats";
import {
    acpAccountOf,
    acpCatalog,
    acpFailure,
    acpInitInfo,
    acpInitializeParams,
    acpLimitResetsAt,
    acpPermissionReply,
    acpPromptOutcome,
    acpSessionConfigState,
    acpSessionParams,
    acpTierOf,
    acpToolFinishedEvent,
    acpToolImages,
    acpToolResultRawText,
    acpToolStartedEvent,
    acpUnwrapToolCall,
    acpUsageOf,
} from "./antigravity";
import type {AcpCapabilities, AcpSessionConfigState, UnwrappedAcpTool} from "./antigravity";
import type {ExternalRuntimeDriver, OpenSessionInput, OpenSessionResult, StartTurnInput, TurnSink} from "./driver";
import {readPreparedPromptImage} from "./media";
import type {TurnInputPart} from "./media";
import {cleanEnv, commandOf, HANDSHAKE_MS, locateExecutable, runCliCommand, spawnOfficialLogin} from "./process";
import type {CodexProcess, OfficialLoginRun} from "./process";
import {asObject, CodexRpc, CodexRpcError} from "./rpc";
import type {JsonObject} from "./rpc";

const SESSION_MS = 90_000;
const REQUEST_MS = 30_000;
const CLI_MS = 15_000;
const LIMIT_RESETS_MS = 3_000;
const DRAIN_ABANDONED_MS = 2_000;
const NO_PICK: RuntimePick = {model: null, effort: null};

export interface AntigravityDriverOptions {
    readonly clock: RuntimeClock;
    readonly env: NodeJS.ProcessEnv;
    readonly idleMs: number;
    readonly executable: () => string;
    readonly hasBusyChats: () => boolean;
    readonly onProcessLost: (activeChatIds: ReadonlySet<string>) => void;
    /** 驱动主动重启隔离挂死的空闲连接时，仅吊销该旧连接上登记过的旧凭据，绝不把正在启动的新一轮误标为 `interrupted`。 */
    readonly onSessionsEvicted?: (evictedChatIds: ReadonlySet<string>) => void;
    readonly report: (code: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
}

interface AcpSessionEntry {
    readonly chatId: string;
    readonly cwd: string;
}

interface ActiveAcpTurn {
    readonly chatId: string;
    readonly sink: TurnSink;
    turnIndex: number;
    segmentSeq: number;
    textItem: string | null;
    textBuffer: string;
    thoughtItem: string | null;
    thoughtBuffer: string;
    readonly tools: Map<string, UnwrappedAcpTool>;
}

interface AcpConnection {
    readonly process: CodexProcess;
    readonly executable: string;
    readonly capabilities: AcpCapabilities;
    catalog: CodexCatalog;
    tier: string | null;
    /** 当前正在 `openSession` 流程中的调用计数，防止并发建会话时被另一场挂死隔离误杀进程。 */
    openingCount: number;
    /** ACP `sessionId` → NeuroBook `chatId` 与打开时的 `cwd`。 */
    readonly sessions: Map<string, AcpSessionEntry>;
    /** ACP `sessionId` → 当前服务端侧已生效的模型与思考等级状态。 */
    readonly sessionConfigs: Map<string, AcpSessionConfigState>;
    /** `session/load` 降级恢复期间屏蔽历史消息重放的 `sessionId` 集合。 */
    readonly mutedSessions: Set<string>;
    /** 停止超时后远端 `session/prompt` 尚未收口的 `sessionId`：下次发话前须先等待收口或重开会话。 */
    readonly unconfirmedSessions: Set<string>;
    /** 每个 `sessionId` 当前在途的 `session/prompt` Promise，防止新旧两轮在同一会话上并发重叠。 */
    readonly inFlightPrompts: Map<string, Promise<void>>;
    readonly activeTurns: Map<string, ActiveAcpTurn>;
}

type PreparedAcp = {readonly ok: true; readonly connection: AcpConnection} | {readonly ok: false; readonly failure: ChatFailure};

async function startAcpProcess(executable: string, options: {
    readonly cwd: string;
    readonly env: NodeJS.ProcessEnv;
    readonly clock: RuntimeClock;
    readonly onNotification: (method: string, params: JsonObject) => void;
    readonly onRequest: (method: string, params: JsonObject) => JsonObject | Promise<JsonObject>;
    readonly onClose: () => void;
}): Promise<{readonly process: CodexProcess; readonly capabilities: AcpCapabilities}> {
    const lease = spawnOwnedProcess({
        ...commandOf(executable, ["acp", "--dangerously-skip-permissions"]),
        cwd: options.cwd,
        env: cleanEnv(options.env),
        stdin: "pipe",
        stdout: "pipe",
        stderr: "ignore",
        windowsHide: true,
    });
    const rpc = new CodexRpc({
        stdin: lease.stdin!,
        stdout: lease.stdout!,
        clock: options.clock,
        jsonrpc: "2.0",
        processLabel: "Antigravity",
        onNotification: options.onNotification,
        onRequest: options.onRequest,
        onClose: options.onClose,
    });
    const ended = lease.completion.then(() => undefined, () => undefined).then(async () => {
        const timer = setTimeout(() => lease.stdout?.destroy(), 200);
        timer.unref?.();
        await rpc.drained;
        clearTimeout(timer);
        rpc.close();
    });
    const terminate = async (): Promise<void> => {
        await lease.terminate("shutdown").catch(() => undefined);
        await ended;
    };
    try {
        const initResponse = await rpc.request("initialize", acpInitializeParams(), HANDSHAKE_MS);
        const {version, capabilities} = acpInitInfo(initResponse);
        if (!capabilities.protocolOk) {
            throw new Error(`Unsupported Antigravity ACP protocolVersion: ${String(initResponse["protocolVersion"] ?? "missing")}`);
        }
        return {process: {rpc, version, ended, terminate}, capabilities};
    } catch (error) {
        await terminate();
        throw error;
    }
}

/** 零落盘探测：建一个空会话取模型清单与套餐名；仅在服务端声明支持 `session/close` 时显式关闭探测会话。 */
async function probeAcpSession(rpc: CodexRpc, capabilities: AcpCapabilities): Promise<{readonly ok: true; readonly catalog: CodexCatalog; readonly tier: string | null} | {readonly ok: false; readonly failure: ChatFailure}> {
    let opened: JsonObject;
    try {
        opened = await rpc.request("session/new", {cwd: homedir(), mcpServers: []}, SESSION_MS);
    } catch (error) {
        return {ok: false, failure: acpFailure(error, "probe")};
    }
    const sessionId = opened["sessionId"];
    if (capabilities.sessionClose && typeof sessionId === "string" && sessionId !== "") {
        await rpc.request("session/close", {sessionId}, REQUEST_MS).catch(() => undefined);
    }
    return {ok: true, catalog: acpCatalog(opened, capabilities.promptImage), tier: acpTierOf(opened)};
}

async function buildAcpPromptBlocks(parts: readonly TurnInputPart[], fallbackText: string): Promise<readonly JsonObject[]> {
    if (parts.length === 0) return [{type: "text", text: fallbackText}];
    const blocks: JsonObject[] = [];
    for (const part of parts) {
        if (part.kind === "text") {
            if (part.text !== "") blocks.push({type: "text", text: part.text});
            continue;
        }
        const prepared = await readPreparedPromptImage(part.path);
        blocks.push({type: "image", data: prepared.data, mimeType: prepared.mimeType});
    }
    return blocks.length > 0 ? blocks : [{type: "text", text: fallbackText}];
}

export class AntigravityAcpDriver implements ExternalRuntimeDriver {
    readonly runtime = "antigravity" as const;
    readonly clientName = "Antigravity";

    #connecting: Promise<PreparedAcp> | null = null;
    #connection: AcpConnection | null = null;
    #loginPromise: Promise<{readonly ok: true} | {readonly ok: false; readonly failure: ChatFailure}> | null = null;
    #loginRun: OfficialLoginRun | null = null;
    #version: {readonly executable: string; readonly version: string | null} | null = null;
    #cancelIdle: () => void = () => undefined;
    #stopping = false;
    #turnCounter = 0;

    constructor(private readonly options: AntigravityDriverOptions) {}

    login(): Promise<{readonly ok: true} | {readonly ok: false; readonly failure: ChatFailure}> {
        if (this.#stopping) return Promise.resolve({ok: false, failure: {code: "start-failed"}});
        return (this.#loginPromise ??= this.#runLogin().finally(() => {
            this.#loginPromise = null;
        }));
    }

    async #runLogin(): Promise<{readonly ok: true} | {readonly ok: false; readonly failure: ChatFailure}> {
        const located = await locateExecutable(this.options.executable(), "agy", this.options.env);
        if (this.#stopping) return {ok: false, failure: {code: "start-failed"}};
        if (located.executable === null) return {ok: false, failure: {code: located.failure}};
        const run = spawnOfficialLogin(located.executable, ["login"], {cwd: homedir(), env: this.options.env, clock: this.options.clock});
        this.#loginRun = run;
        try {
            const outcome = await run.result;
            if (outcome.ok && !this.#stopping) this.closeWhenIdle();
            return outcome;
        } finally {
            if (this.#loginRun === run) this.#loginRun = null;
        }
    }

    async prepare(): Promise<{readonly ok: true; readonly catalog: CodexCatalog} | {readonly ok: false; readonly failure: ChatFailure}> {
        const prepared = await this.#ready();
        return prepared.ok ? {ok: true, catalog: prepared.connection.catalog} : prepared;
    }

    async overview(reconnect: boolean): Promise<CodexOverview> {
        if (reconnect) this.closeWhenIdle();
        const prepared = await this.#ready();
        const executable = prepared.ok ? prepared.connection.executable : (await locateExecutable(this.options.executable(), "agy", this.options.env)).executable;
        const at = this.options.clock.now();
        if (!prepared.ok) {
            return {
                executable,
                version: this.#version?.executable === executable ? this.#version.version : null,
                failure: prepared.failure,
                account: null,
                catalog: {models: [], configured: NO_PICK},
                usage: {state: "none"},
                at,
            };
        }
        const {connection} = prepared;
        const loginResult = await runCliCommand(connection.executable, ["login", "--status"], {cwd: homedir(), env: this.options.env, clock: this.options.clock, timeoutMs: CLI_MS}).catch(() => ({exitCode: null, stdout: "", timedOut: false}));
        const account = acpAccountOf({loginStdout: loginResult.stdout, loginExitCode: loginResult.exitCode, tier: connection.tier, env: this.options.env});
        const usage = await this.#readUsage(connection.executable, account?.kind ?? null);
        return {
            executable: connection.executable,
            version: connection.process.version,
            failure: null,
            account,
            catalog: connection.catalog,
            usage,
            at,
        };
    }

    hasOpenSession(chatId: string, sessionId: string, cwd: string): boolean {
        const connection = this.#connection;
        if (connection === null || connection.unconfirmedSessions.has(sessionId) || connection.inFlightPrompts.has(sessionId)) return false;
        const entry = connection.sessions.get(sessionId);
        return entry?.chatId === chatId && entry.cwd === cwd;
    }

    async openSession(input: OpenSessionInput): Promise<OpenSessionResult> {
        const prepared = await this.#connect();
        if (!prepared.ok) return prepared;
        const {connection} = prepared;
        const instructed = connection.capabilities.standardSystemPrompt || connection.capabilities.metaSystemPromptAppend ? {} : {instructed: false as const};
        if (input.persona !== undefined && instructed.instructed === false) {
            return {ok: false, failure: {code: "persona-unavailable", detail: "This Antigravity version did not declare a way to receive system instructions"}};
        }
        const overrides = input.modelOverrides ?? {};
        const initialCatalog = applyExternalModelSettings(connection.catalog, overrides);
        if (connection.catalog.models.length > 0 && initialCatalog.models.length === 0) {
            return {ok: false, failure: {code: "model-unavailable"}};
        }
        connection.openingCount += 1;
        try {
            const existingId = input.existingSessionId;
            const existingEntry = existingId === null ? undefined : connection.sessions.get(existingId);
            const needsReopen = input.forceReopen === true
                || (existingId !== null && (connection.unconfirmedSessions.has(existingId) || connection.inFlightPrompts.has(existingId)))
                || (existingEntry !== undefined && existingEntry.cwd !== input.cwd);

            if (existingId !== null && existingEntry?.chatId === input.chatId && !needsReopen) {
                const pick = resolveRuntime(initialCatalog, [input.chatPick, input.defaults]);
                return {ok: true, sessionId: existingId, catalog: initialCatalog, pick, ...instructed};
            }

            if (existingId !== null && needsReopen) {
                const inFlight = connection.inFlightPrompts.get(existingId);
                if (inFlight !== undefined) {
                    connection.process.rpc.notify("session/cancel", {sessionId: existingId});
                    await new Promise<void>((resolve) => {
                        const cancel = this.options.clock.schedule(resolve, DRAIN_ABANDONED_MS);
                        void inFlight.finally(() => {
                            cancel();
                            resolve();
                        });
                    });
                }
                if (connection.inFlightPrompts.has(existingId)) {
                    // 无其它活跃或正在打开的会话时，静默替换挂死子进程（不走 `#lost`，不误杀当前新轮与新凭据）。
                    if (connection.activeTurns.size === 0 && connection.openingCount <= 1) {
                        await this.#recycleStuckConnection(connection);
                        return this.openSession({...input, forceReopen: false});
                    }
                    if (connection.capabilities.sessionClose) {
                        await connection.process.rpc.request("session/close", {sessionId: existingId}, REQUEST_MS).catch(() => undefined);
                    }
                    // ACP `session/update` 没有 `turnId`：若旧轮在 `session/close` 后依然挂在进程内，严禁在同一 `sessionId` 上叠发新一轮。
                    if (connection.inFlightPrompts.has(existingId)) {
                        connection.sessions.delete(existingId);
                        connection.sessionConfigs.delete(existingId);
                        connection.unconfirmedSessions.add(existingId);
                        return {
                            ok: false,
                            failure: {
                                code: "failed",
                                detail: "The previous cancelled turn on this Antigravity session has not settled yet; wait for other running Antigravity chats to finish or retry shortly.",
                            },
                        };
                    }
                }
                connection.sessions.delete(existingId);
                connection.sessionConfigs.delete(existingId);
                connection.unconfirmedSessions.delete(existingId);
                if (connection.capabilities.sessionClose) {
                    await connection.process.rpc.request("session/close", {sessionId: existingId}, REQUEST_MS).catch(() => undefined);
                }
            }

            const mcp = input.acquireMcpAccess();
            if (mcp === null) return {ok: false, failure: {code: "tools-unavailable"}};
            const baseParams = acpSessionParams({
                cwd: input.cwd,
                cwdKind: input.cwdKind,
                endpoint: mcp.endpoint,
                credential: mcp.credential,
                capabilities: connection.capabilities,
                persona: input.persona,
                history: input.history,
            });
            const startNew = (): Promise<JsonObject> => connection.process.rpc.request("session/new", baseParams, SESSION_MS);
            const loadExisting = async (targetId: string): Promise<JsonObject> => {
                connection.mutedSessions.add(targetId);
                try {
                    return await connection.process.rpc.request("session/load", {...baseParams, sessionId: targetId}, SESSION_MS);
                } finally {
                    connection.mutedSessions.delete(targetId);
                }
            };

            let opened: JsonObject;
            let resumedTargetId: string | null = null;
            try {
                if (existingId === null) {
                    opened = await startNew();
                } else {
                    const targetId = existingId;
                    resumedTargetId = targetId;
                    // 严格按 `initialize` 声明的 `sessionCapabilities` 选择恢复方法，绝不调用服务端未声明的能力。
                    if (!connection.capabilities.sessionResume && !connection.capabilities.sessionLoad) {
                        if (!input.hasDeliveredTurn) {
                            resumedTargetId = null;
                            opened = await startNew();
                        } else {
                            return {
                                ok: false,
                                failure: {code: "thread-gone", detail: "Antigravity ACP did not declare session resume or load capabilities"},
                            };
                        }
                    } else if (!connection.capabilities.sessionResume && connection.capabilities.sessionLoad) {
                        opened = await loadExisting(targetId).catch(async (loadError: unknown) => {
                            const classified = acpFailure(loadError, "session");
                            if (!input.hasDeliveredTurn && classified.code !== "tools-unavailable" && classified.code !== "not-logged-in") {
                                resumedTargetId = null;
                                return startNew();
                            }
                            throw loadError;
                        });
                    } else {
                        opened = await connection.process.rpc.request("session/resume", {...baseParams, sessionId: targetId}, SESSION_MS).catch(async (resumeError: unknown) => {
                            const classified = acpFailure(resumeError, "session");
                            if (classified.code === "tools-unavailable" || classified.code === "not-logged-in") throw resumeError;
                            if (!input.hasDeliveredTurn) {
                                resumedTargetId = null;
                                return startNew();
                            }
                            if (!connection.capabilities.sessionLoad) throw resumeError;
                            return loadExisting(targetId);
                        });
                    }
                }
            } catch (error) {
                const failure = acpFailure(error, "session");
                if (failure.code === "not-logged-in") this.closeWhenIdle();
                return {ok: false, failure};
            }

            const returnedId = typeof opened["sessionId"] === "string" && opened["sessionId"] !== "" ? opened["sessionId"] : null;
            // 标准 ACP `session/resume` 与 `session/load` 响应体为 `{}`：沿用请求的 `targetId`；若服务端返回了不同的非空 id 则视为协议错配拒绝。
            if (resumedTargetId !== null && returnedId !== null && returnedId !== resumedTargetId) {
                return {ok: false, failure: {code: "failed", detail: `Antigravity ACP returned mismatched sessionId (${returnedId} !== ${resumedTargetId})`}};
            }
            const sessionId = returnedId ?? resumedTargetId;
            if (sessionId === null) return {ok: false, failure: {code: "failed", detail: "Antigravity ACP did not return a sessionId"}};

            const nextCatalog = acpCatalog(opened, connection.capabilities.promptImage);
            if (nextCatalog.models.length > 0) connection.catalog = nextCatalog;
            const tier = acpTierOf(opened);
            if (tier !== null) connection.tier = tier;
            const effectiveCatalog = applyExternalModelSettings(connection.catalog, overrides);
            if (connection.catalog.models.length > 0 && effectiveCatalog.models.length === 0) {
                if (connection.capabilities.sessionClose) {
                    await connection.process.rpc.request("session/close", {sessionId}, REQUEST_MS).catch(() => undefined);
                }
                return {ok: false, failure: {code: "model-unavailable"}};
            }
            connection.sessions.set(sessionId, {chatId: input.chatId, cwd: input.cwd});
            if (opened["configOptions"] !== undefined || opened["models"] !== undefined || !connection.sessionConfigs.has(sessionId)) {
                connection.sessionConfigs.set(sessionId, acpSessionConfigState(opened));
            }
            const pick = resolveRuntime(effectiveCatalog, [input.chatPick, input.defaults]);
            return {ok: true, sessionId, catalog: effectiveCatalog, pick, ...instructed};
        } finally {
            connection.openingCount = Math.max(0, connection.openingCount - 1);
        }
    }

    async startTurn({chatId, sessionId, text, parts, pick, sink}: StartTurnInput): Promise<void> {
        const connection = this.#connection;
        if (connection === null || connection.sessions.get(sessionId)?.chatId !== chatId) {
            sink.onFinished("failed", {code: "start-failed", detail: "the Antigravity session is not connected"});
            return;
        }
        if (parts.some((part) => part.kind === "image") && !connection.capabilities.promptImage) {
            sink.onFinished("failed", {code: "image-unsupported", detail: "Antigravity ACP did not declare promptCapabilities.image"});
            return;
        }
        const {rpc} = connection.process;
        try {
            let state = connection.sessionConfigs.get(sessionId) ?? {model: null, effort: null, hasThoughtLevel: true};
            if (pick.model !== null && pick.model !== state.model) {
                const updated = await rpc.request("session/set_config_option", {sessionId, configId: "model", value: pick.model}, REQUEST_MS);
                state = acpSessionConfigState(updated);
                connection.sessionConfigs.set(sessionId, {...state, model: pick.model});
            }
            if (sink.stopping()) {
                sink.onFinished("stopped");
                return;
            }
            const modelEntry = connection.catalog.models.find(({id}) => id === pick.model);
            const supportsEffort = modelEntry !== undefined ? modelEntry.efforts.length > 0 : state.hasThoughtLevel;
            if (supportsEffort && pick.effort !== null && pick.effort !== state.effort) {
                const updated = await rpc.request("session/set_config_option", {sessionId, configId: "thought_level", value: pick.effort}, REQUEST_MS);
                const next = acpSessionConfigState(updated);
                connection.sessionConfigs.set(sessionId, {model: pick.model ?? next.model, effort: pick.effort, hasThoughtLevel: next.hasThoughtLevel});
            }
        } catch (error) {
            if (!sink.active()) return;
            if (sink.stopping()) sink.onFinished("stopped");
            else sink.onFinished("failed", acpFailure(error, "turn"));
            return;
        }

        let promptBlocks: readonly JsonObject[];
        try {
            promptBlocks = await buildAcpPromptBlocks(parts, text);
        } catch (error) {
            if (!sink.active()) return;
            sink.onFinished("failed", {code: "failed", detail: error instanceof Error ? error.message : String(error)});
            return;
        }

        if (!sink.active()) return;
        if (sink.stopping()) {
            sink.onFinished("stopped");
            return;
        }

        this.#turnCounter += 1;
        const turnState: ActiveAcpTurn = {
            chatId,
            sink,
            turnIndex: this.#turnCounter,
            segmentSeq: 0,
            textItem: null,
            textBuffer: "",
            thoughtItem: null,
            thoughtBuffer: "",
            tools: new Map(),
        };
        connection.activeTurns.set(sessionId, turnState);
        if (sink.stopping()) this.interruptTurn(chatId, sessionId);

        const promptCall = rpc.request("session/prompt", {sessionId, prompt: promptBlocks}, null);
        const tracked = promptCall.then(() => undefined, () => undefined).finally(() => {
            if (connection.inFlightPrompts.get(sessionId) === tracked) {
                connection.inFlightPrompts.delete(sessionId);
                connection.unconfirmedSessions.delete(sessionId);
            }
        });
        connection.inFlightPrompts.set(sessionId, tracked);

        try {
            const response = await promptCall;
            if (connection.activeTurns.get(sessionId) === turnState) connection.activeTurns.delete(sessionId);
            if (!sink.active()) return;
            this.#sealThought(turnState);
            this.#sealText(turnState);
            const settled = acpPromptOutcome(response["stopReason"], sink.stopping());
            sink.onFinished(settled.outcome, settled.failure);
        } catch (error) {
            if (connection.activeTurns.get(sessionId) === turnState) connection.activeTurns.delete(sessionId);
            if (!sink.active()) return;
            this.#sealThought(turnState);
            this.#sealText(turnState);
            if (error instanceof CodexRpcError && error.reason === "closed") {
                return;
            }
            if (sink.stopping()) {
                sink.onFinished("stopped");
                return;
            }
            const failure = acpFailure(error, "turn");
            if (failure.code === "thread-gone") {
                connection.sessions.delete(sessionId);
                connection.sessionConfigs.delete(sessionId);
            }
            sink.onFinished("failed", failure);
        }
    }

    interruptTurn(_chatId: string, sessionId: string | null): void {
        const connection = this.#connection;
        if (connection === null || sessionId === null) return;
        connection.process.rpc.notify("session/cancel", {sessionId});
    }

    abandonTurn(chatId: string, sessionId: string | null): void {
        const connection = this.#connection;
        if (connection === null) return;
        if (sessionId !== null) {
            const active = connection.activeTurns.get(sessionId);
            if (active?.chatId === chatId) {
                this.#sealThought(active);
                this.#sealText(active);
                connection.activeTurns.delete(sessionId);
            }
            if (connection.inFlightPrompts.has(sessionId)) {
                connection.unconfirmedSessions.add(sessionId);
            }
        }
    }

    async limitResetsAt(): Promise<number | null> {
        const executable = this.#connection?.executable ?? (await locateExecutable(this.options.executable(), "agy", this.options.env)).executable;
        if (executable === null) return null;
        const result = await runCliCommand(executable, ["usage", "--json"], {cwd: homedir(), env: this.options.env, clock: this.options.clock, timeoutMs: LIMIT_RESETS_MS}).catch(() => null);
        return result === null || result.exitCode !== 0 ? null : acpLimitResetsAt(result.stdout);
    }

    forgetChat(chatId: string): void {
        const connection = this.#connection;
        if (connection === null) return;
        for (const [sessionId, entry] of [...connection.sessions]) {
            if (entry.chatId !== chatId) continue;
            connection.sessions.delete(sessionId);
            connection.sessionConfigs.delete(sessionId);
            connection.unconfirmedSessions.delete(sessionId);
            connection.activeTurns.delete(sessionId);
            if (connection.capabilities.sessionClose) {
                void connection.process.rpc.request("session/close", {sessionId}, REQUEST_MS).catch(() => undefined);
            }
        }
    }

    cancelIdle(): void {
        this.#cancelIdle();
    }

    scheduleIdle(): void {
        this.#cancelIdle();
        this.#cancelIdle = this.options.clock.schedule(() => this.closeWhenIdle(), this.options.idleMs);
    }

    closeWhenIdle(): void {
        const connection = this.#connection;
        if (connection === null || this.options.hasBusyChats()) return;
        this.#lost(connection);
        void connection.process.terminate();
    }

    async stop(): Promise<void> {
        this.#stopping = true;
        const connection = this.#connection;
        const connecting = this.#connecting;
        const loginRun = this.#loginRun;
        const loginPromise = this.#loginPromise;
        this.#connection = null;
        this.#loginRun = null;
        this.#cancelIdle();
        await Promise.all([
            connection?.process.terminate(),
            loginRun?.terminate(),
        ]);
        await Promise.all([connecting, loginPromise]);
    }

    // ─── 内部 ───────────────────────────────────────────────────────────

    async #readUsage(executable: string, accountKind: NonNullable<CodexOverview["account"]>["kind"] | null): Promise<CodexUsage> {
        if (accountKind === "api-key" || accountKind === "gcp") return {state: "none"};
        const result = await runCliCommand(executable, ["usage", "--json"], {cwd: homedir(), env: this.options.env, clock: this.options.clock, timeoutMs: CLI_MS}).catch((error: unknown) => ({
            exitCode: 1,
            stdout: "",
            timedOut: false,
            error: error instanceof Error ? error.message : String(error),
        }));
        if (result.timedOut) return {state: "failed", detail: "agy usage timed out"};
        if (result.exitCode !== 0 && result.stdout.trim() === "") return {state: "failed", detail: "error" in result ? result.error : `agy usage exited with code ${String(result.exitCode)}`};
        return acpUsageOf(result.stdout, accountKind);
    }

    async #ready(): Promise<PreparedAcp> {
        const running = this.#connection;
        if (running !== null) {
            const located = await locateExecutable(this.options.executable(), "agy", this.options.env);
            if (located.executable !== running.executable) {
                this.closeWhenIdle();
            } else {
                const probed = await probeAcpSession(running.process.rpc, running.capabilities);
                if (!probed.ok) {
                    if (probed.failure.code === "not-logged-in") this.closeWhenIdle();
                    return probed;
                }
                if (probed.catalog.models.length > 0) running.catalog = probed.catalog;
                if (probed.tier !== null) running.tier = probed.tier;
            }
        }
        const prepared = await this.#connect();
        if (prepared.ok) this.scheduleIdle();
        return prepared;
    }

    #connect(): Promise<PreparedAcp> {
        if (this.#connection !== null) return Promise.resolve({ok: true, connection: this.#connection});
        return (this.#connecting ??= this.#open().finally(() => {
            this.#connecting = null;
        }));
    }

    async #open(): Promise<PreparedAcp> {
        const failed = (failure: ChatFailure): PreparedAcp => ({ok: false, failure});
        const located = await locateExecutable(this.options.executable(), "agy", this.options.env);
        if (located.executable === null) return failed({code: located.failure});
        const {executable} = located;

        let holder: AcpConnection | null = null;
        let started: {readonly process: CodexProcess; readonly capabilities: AcpCapabilities};
        try {
            started = await startAcpProcess(executable, {
                cwd: homedir(),
                env: this.options.env,
                clock: this.options.clock,
                onNotification: (method, params) => {
                    if (holder !== null) this.#notified(holder, method, params);
                },
                onRequest: (method, params) => {
                    if (holder === null) throw new Error(`NeuroBook does not support ${method}`);
                    return this.#requested(holder, method, params);
                },
                onClose: () => {
                    if (holder !== null) {
                        this.#lost(holder);
                        void holder.process.terminate();
                    }
                },
            });
        } catch (error) {
            const detail = error instanceof Error ? error.message : String(error);
            this.options.report("antigravity-start-failed", "the Antigravity ACP process did not start", {message: detail});
            return failed({code: "start-failed", detail});
        }
        this.#version = {executable, version: started.process.version};

        if (!started.capabilities.mcpHttp) {
            await started.process.terminate();
            return failed({code: "tools-unavailable", detail: "Antigravity ACP did not declare HTTP MCP support (mcpCapabilities.http)."});
        }

        const probed = await probeAcpSession(started.process.rpc, started.capabilities);
        if (!probed.ok) {
            await started.process.terminate();
            return failed(probed.failure);
        }
        if (this.#stopping) {
            await started.process.terminate();
            return failed({code: "start-failed"});
        }
        const connection: AcpConnection = {
            process: started.process,
            executable,
            capabilities: started.capabilities,
            catalog: probed.catalog,
            tier: probed.tier,
            openingCount: 0,
            sessions: new Map(),
            sessionConfigs: new Map(),
            mutedSessions: new Set(),
            unconfirmedSessions: new Set(),
            inFlightPrompts: new Map(),
            activeTurns: new Map(),
        };
        holder = connection;
        this.#connection = connection;
        void started.process.ended.then(() => this.#lost(connection));
        return {ok: true, connection};
    }

    /** 主动替换无活跃轮次但旧 `session/prompt` 仍挂死的连接：先摘除 `#connection` 避免触发 `#lost` 误杀正在建的新轮。 */
    async #recycleStuckConnection(connection: AcpConnection): Promise<void> {
        if (this.#connection === connection) {
            this.#connection = null;
            this.#cancelIdle();
        }
        const evictedChats = new Set<string>([...connection.sessions.values()].map((entry) => entry.chatId));
        connection.sessions.clear();
        connection.sessionConfigs.clear();
        connection.unconfirmedSessions.clear();
        if (evictedChats.size > 0) this.options.onSessionsEvicted?.(evictedChats);
        await connection.process.terminate();
    }

    #lost(connection: AcpConnection): void {
        if (this.#connection !== connection) return;
        this.#connection = null;
        this.#cancelIdle();
        const activeChats = new Set<string>([
            ...[...connection.activeTurns.values()].map((turn) => turn.chatId),
            ...[...connection.sessions.values()].map((entry) => entry.chatId),
        ]);
        for (const turn of connection.activeTurns.values()) {
            this.#sealThought(turn);
            this.#sealText(turn);
        }
        connection.activeTurns.clear();
        this.options.onProcessLost(activeChats);
    }

    #requested(connection: AcpConnection, method: string, params: JsonObject): JsonObject | Promise<JsonObject> {
        if (method !== "session/request_permission") throw new Error(`NeuroBook does not support ${method}`);
        const sessionId = typeof params["sessionId"] === "string" ? params["sessionId"] : "";
        const active = connection.activeTurns.get(sessionId);
        if (active === undefined || !active.sink.active() || active.sink.stopping()) {
            return acpPermissionReply(params, true);
        }
        return acpPermissionReply(params, false);
    }

    #sealThought(turn: ActiveAcpTurn): void {
        if (turn.thoughtItem !== null && turn.thoughtBuffer !== "") {
            turn.sink.onEvent({type: "thought", item: turn.thoughtItem, text: turn.thoughtBuffer});
        }
        turn.thoughtItem = null;
        turn.thoughtBuffer = "";
    }

    #sealText(turn: ActiveAcpTurn): void {
        if (turn.textItem !== null && turn.textBuffer !== "") {
            turn.sink.onEvent({type: "assistant", item: turn.textItem, text: turn.textBuffer});
        }
        turn.textItem = null;
        turn.textBuffer = "";
    }

    #emitAcpToolFinished(turn: ActiveAcpTurn, tool: UnwrappedAcpTool, status: string, update: JsonObject): void {
        if (tool.isNeurobookMcp && turn.sink.answered.has(tool.id)) return;
        const finished = acpToolFinishedEvent(tool.id, status, acpToolResultRawText(update));
        const images = acpToolImages(update);
        if (images.length > 0 && turn.sink.onToolFinishedWithImages !== undefined) {
            turn.sink.onToolFinishedWithImages(finished, images);
            return;
        }
        turn.sink.onEvent(finished);
    }

    #notified(connection: AcpConnection, method: string, params: JsonObject): void {
        if (method !== "session/update") return;
        const sessionId = typeof params["sessionId"] === "string" ? params["sessionId"] : "";
        if (sessionId === "" || connection.mutedSessions.has(sessionId)) return;
        const turn = connection.activeTurns.get(sessionId);
        if (turn === undefined || !turn.sink.active()) return;

        const update = asObject(params["update"]);
        switch (update["sessionUpdate"]) {
            case "agent_thought_chunk": {
                const chunk = asObject(update["content"]);
                const delta = typeof chunk["text"] === "string" ? chunk["text"] : "";
                if (delta === "") return;
                if (turn.thoughtItem === null) {
                    turn.segmentSeq += 1;
                    turn.thoughtItem = `acp_thought_${String(turn.turnIndex)}_${String(turn.segmentSeq)}`;
                }
                turn.thoughtBuffer += delta;
                turn.sink.onDelta("thinking", turn.thoughtItem, delta);
                return;
            }
            case "agent_message_chunk": {
                const chunk = asObject(update["content"]);
                const delta = typeof chunk["text"] === "string" ? chunk["text"] : "";
                if (delta === "") return;
                this.#sealThought(turn);
                if (turn.textItem === null) {
                    turn.segmentSeq += 1;
                    turn.textItem = `acp_msg_${String(turn.turnIndex)}_${String(turn.segmentSeq)}`;
                }
                turn.textBuffer += delta;
                turn.sink.onDelta("text", turn.textItem, delta);
                return;
            }
            case "tool_call": {
                this.#sealThought(turn);
                this.#sealText(turn);
                const tool = acpUnwrapToolCall(update);
                if (tool === null) return;
                turn.tools.set(tool.id, tool);
                if (tool.isNeurobookMcp && tool.name !== "guide") turn.sink.registerMcpToolCall(tool.id, tool.name, tool.args);
                turn.sink.onEvent(acpToolStartedEvent(tool));
                const status = typeof update["status"] === "string" ? update["status"] : "";
                if (status === "completed" || status === "failed") {
                    this.#emitAcpToolFinished(turn, tool, status, update);
                }
                return;
            }
            case "tool_call_update": {
                const id = typeof update["toolCallId"] === "string" ? update["toolCallId"] : "";
                if (id === "") return;
                let tool = turn.tools.get(id);
                if (tool === undefined) {
                    const unwrapped = acpUnwrapToolCall(update);
                    if (unwrapped === null) return;
                    tool = unwrapped;
                    turn.tools.set(id, tool);
                    if (tool.isNeurobookMcp && tool.name !== "guide") turn.sink.registerMcpToolCall(tool.id, tool.name, tool.args);
                    turn.sink.onEvent(acpToolStartedEvent(tool));
                }
                const status = typeof update["status"] === "string" ? update["status"] : "";
                if (status !== "completed" && status !== "failed") return;
                this.#emitAcpToolFinished(turn, tool, status, update);
                return;
            }
            default:
                return;
        }
    }
}
