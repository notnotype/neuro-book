/**
 * 官方 Antigravity ACP 引擎驱动（docs/specs/agent/external-sessions.md）：所有 Antigravity 外部对话共用一个
 * `agy acp --dangerously-skip-permissions` 子进程，经 stdio JSON-RPC 2.0 建会话、续聊、流式收回复并按会话隔离注入 NeuroBook MCP 凭据。
 * 账号状态与双模型组额度分别经本机官方 `agy login --status` 与 `agy usage --json` 合规读取，不读凭据文件、不存邮箱与额度。
 */

import {homedir} from "node:os";

import {spawnOwnedProcess} from "@notnotype/owned-process";
import type {RuntimeClock} from "@notnotype/nb-runtime/lifecycle";

import {resolveRuntime} from "../../shared/external-chats";
import type {ChatFailure, CodexCatalog, CodexOverview, CodexUsage, RuntimePick} from "../../shared/external-chats";
import {acpAccountOf, acpCatalog, acpFailure, acpInitInfo, acpInitializeParams, acpLimitResetsAt, acpPermissionReply, acpSessionConfigState, acpSessionParams, acpTierOf, acpToolFinishedEvent, acpToolResultText, acpToolStartedEvent, acpUnwrapToolCall, acpUsageOf} from "./antigravity";
import type {AcpCapabilities, AcpSessionConfigState, UnwrappedAcpTool} from "./antigravity";
import type {ExternalRuntimeDriver, OpenSessionInput, OpenSessionResult, StartTurnInput, TurnSink} from "./driver";
import {cleanEnv, commandOf, HANDSHAKE_MS, locateExecutable, runCliCommand} from "./process";
import type {CodexProcess} from "./process";
import {asObject, CodexRpc, CodexRpcError} from "./rpc";
import type {JsonObject} from "./rpc";

const SESSION_MS = 90_000;
const REQUEST_MS = 30_000;
const CLI_MS = 15_000;
const NO_PICK: RuntimePick = {model: null, effort: null};

export interface AntigravityDriverOptions {
    readonly clock: RuntimeClock;
    readonly env: NodeJS.ProcessEnv;
    readonly idleMs: number;
    readonly executable: () => string;
    readonly hasBusyChats: () => boolean;
    readonly onProcessLost: (activeChatIds: ReadonlySet<string>) => void;
    readonly report: (code: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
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

interface PendingPermission {
    readonly params: JsonObject;
    readonly resolve: (reply: JsonObject) => void;
}

interface AcpConnection {
    readonly process: CodexProcess;
    readonly executable: string;
    readonly capabilities: AcpCapabilities;
    catalog: CodexCatalog;
    tier: string | null;
    /** ACP `sessionId` → NeuroBook `chatId`。 */
    readonly sessions: Map<string, string>;
    /** ACP `sessionId` → 当前服务端侧已生效的模型与思考等级状态。 */
    readonly sessionConfigs: Map<string, AcpSessionConfigState>;
    /** `session/load` 降级恢复期间屏蔽历史消息重放的 `sessionId` 集合。 */
    readonly mutedSessions: Set<string>;
    readonly activeTurns: Map<string, ActiveAcpTurn>;
    readonly pendingPermissions: Map<string, Set<PendingPermission>>;
}

type PreparedAcp = {readonly ok: true; readonly connection: AcpConnection} | {readonly ok: false; readonly failure: ChatFailure};

async function startAcpProcess(executable: string, options: {
    readonly cwd: string;
    readonly env: NodeJS.ProcessEnv;
    readonly clock: RuntimeClock;
    readonly onNotification: (method: string, params: JsonObject) => void;
    readonly onRequest: (method: string, params: JsonObject) => JsonObject | Promise<JsonObject>;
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
        return {process: {rpc, version, ended, terminate}, capabilities};
    } catch (error) {
        await terminate();
        throw error;
    }
}

/** 零落盘探测：建一个空会话取模型清单与套餐名，随即 `session/close`，不在用户 `agy` 历史里留空记录。 */
async function probeAcpSession(rpc: CodexRpc): Promise<{readonly ok: true; readonly catalog: CodexCatalog; readonly tier: string | null} | {readonly ok: false; readonly failure: ChatFailure}> {
    let opened: JsonObject;
    try {
        opened = await rpc.request("session/new", {cwd: homedir(), mcpServers: []}, SESSION_MS);
    } catch (error) {
        return {ok: false, failure: acpFailure(error, "probe")};
    }
    const sessionId = opened["sessionId"];
    if (typeof sessionId === "string" && sessionId !== "") {
        await rpc.request("session/close", {sessionId}, REQUEST_MS).catch(() => undefined);
    }
    return {ok: true, catalog: acpCatalog(opened), tier: acpTierOf(opened)};
}

export class AntigravityAcpDriver implements ExternalRuntimeDriver {
    readonly runtime = "antigravity" as const;
    readonly clientName = "Antigravity";

    #connecting: Promise<PreparedAcp> | null = null;
    #connection: AcpConnection | null = null;
    #version: {readonly executable: string; readonly version: string | null} | null = null;
    #cancelIdle: () => void = () => undefined;
    #stopping = false;
    #turnCounter = 0;

    constructor(private readonly options: AntigravityDriverOptions) {}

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

    hasOpenSession(chatId: string, sessionId: string): boolean {
        return this.#connection?.sessions.get(sessionId) === chatId;
    }

    async openSession(input: OpenSessionInput): Promise<OpenSessionResult> {
        const prepared = await this.#connect();
        if (!prepared.ok) return prepared;
        const {connection} = prepared;
        if (input.existingSessionId !== null && connection.sessions.get(input.existingSessionId) === input.chatId) {
            const pick = resolveRuntime(connection.catalog, [input.chatPick, input.defaults]);
            return {ok: true, sessionId: input.existingSessionId, catalog: connection.catalog, pick};
        }
        const baseParams = acpSessionParams({
            cwd: input.cwd,
            endpoint: input.endpoint,
            credential: input.credential,
            capabilities: connection.capabilities,
        });
        const startNew = (): Promise<JsonObject> => connection.process.rpc.request("session/new", baseParams, SESSION_MS);
        let opened: JsonObject;
        let fallbackSessionId: string | null = null;
        try {
            if (input.existingSessionId === null) {
                opened = await startNew();
            } else {
                const targetId = input.existingSessionId;
                opened = await connection.process.rpc.request("session/resume", {...baseParams, sessionId: targetId}, SESSION_MS).catch(async (resumeError: unknown) => {
                    const classified = acpFailure(resumeError, "session");
                    if (classified.code === "tools-unavailable" || classified.code === "not-logged-in") throw resumeError;
                    if (!input.hasPriorReply) return startNew();
                    if (classified.code === "thread-gone") throw resumeError;
                    // `agy 1.6.4` 的 `session/resume` 对读取失败或不存在的会话常回 `-32603` 并提示 `session/load`；降级试一次并屏蔽它的历史重放。
                    connection.mutedSessions.add(targetId);
                    try {
                        const loaded = await connection.process.rpc.request("session/load", {...baseParams, sessionId: targetId}, SESSION_MS);
                        fallbackSessionId = targetId;
                        return loaded;
                    } finally {
                        connection.mutedSessions.delete(targetId);
                    }
                });
            }
        } catch (error) {
            const failure = acpFailure(error, "session");
            if (failure.code === "not-logged-in") this.closeWhenIdle();
            return {ok: false, failure};
        }
        const sessionId = typeof opened["sessionId"] === "string" && opened["sessionId"] !== "" ? opened["sessionId"] : fallbackSessionId;
        if (sessionId === null) return {ok: false, failure: {code: "failed", detail: "Antigravity ACP did not return a sessionId"}};
        const nextCatalog = acpCatalog(opened);
        if (nextCatalog.models.length > 0) connection.catalog = nextCatalog;
        const tier = acpTierOf(opened);
        if (tier !== null) connection.tier = tier;
        connection.sessions.set(sessionId, input.chatId);
        connection.sessionConfigs.set(sessionId, acpSessionConfigState(opened));
        const pick = resolveRuntime(connection.catalog, [input.chatPick, input.defaults]);
        return {ok: true, sessionId, catalog: connection.catalog, pick};
    }

    async startTurn({chatId, sessionId, text, pick, sink}: StartTurnInput): Promise<void> {
        const connection = this.#connection;
        if (connection === null || connection.sessions.get(sessionId) !== chatId) {
            sink.onFinished("failed", {code: "start-failed", detail: "the Antigravity session is not connected"});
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

        try {
            const response = await rpc.request("session/prompt", {sessionId, prompt: [{type: "text", text}]}, null);
            if (connection.activeTurns.get(sessionId) === turnState) connection.activeTurns.delete(sessionId);
            if (!sink.active()) return;
            const stopReason = response["stopReason"];
            const cancelled = sink.stopping() || stopReason === "cancelled";
            if (!cancelled) {
                this.#sealThought(turnState);
                this.#sealText(turnState);
            }
            sink.onFinished(cancelled ? "stopped" : "completed");
        } catch (error) {
            if (connection.activeTurns.get(sessionId) === turnState) connection.activeTurns.delete(sessionId);
            if (!sink.active()) return;
            // 进程本身退出时先把已收到的思考与回复落定，再由 `#lost` 统一按 `interrupted` / `stopped` 收口。
            if (error instanceof CodexRpcError && error.reason === "closed") {
                this.#sealThought(turnState);
                this.#sealText(turnState);
                return;
            }
            if (sink.stopping()) {
                sink.onFinished("stopped");
                return;
            }
            const failure = acpFailure(error, "turn");
            sink.onFinished("failed", failure);
        } finally {
            this.#cancelPendingPermissions(connection, sessionId);
        }
    }

    interruptTurn(_chatId: string, sessionId: string | null): void {
        const connection = this.#connection;
        if (connection === null || sessionId === null) return;
        this.#cancelPendingPermissions(connection, sessionId);
        connection.process.rpc.notify("session/cancel", {sessionId});
    }

    async limitResetsAt(): Promise<number | null> {
        const executable = this.#connection?.executable ?? (await locateExecutable(this.options.executable(), "agy", this.options.env)).executable;
        if (executable === null) return null;
        const result = await runCliCommand(executable, ["usage", "--json"], {cwd: homedir(), env: this.options.env, clock: this.options.clock, timeoutMs: CLI_MS}).catch(() => null);
        return result === null || result.exitCode !== 0 ? null : acpLimitResetsAt(result.stdout);
    }

    forgetChat(chatId: string): void {
        const connection = this.#connection;
        if (connection === null) return;
        for (const [sessionId, id] of [...connection.sessions]) {
            if (id !== chatId) continue;
            connection.sessions.delete(sessionId);
            connection.sessionConfigs.delete(sessionId);
            void connection.process.rpc.request("session/close", {sessionId}, REQUEST_MS).catch(() => undefined);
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
        this.#connection = null;
        this.#cancelIdle();
        if (connection !== null) {
            for (const sessionId of [...connection.pendingPermissions.keys()]) this.#cancelPendingPermissions(connection, sessionId);
            await connection.process.terminate();
        }
        await connecting;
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
                const probed = await probeAcpSession(running.process.rpc);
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
            });
        } catch (error) {
            const detail = error instanceof Error ? error.message : String(error);
            this.options.report("antigravity-start-failed", "the Antigravity ACP process did not start", {message: detail});
            return failed({code: "start-failed", detail});
        }
        this.#version = {executable, version: started.process.version};

        const probed = await probeAcpSession(started.process.rpc);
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
            sessions: new Map(),
            sessionConfigs: new Map(),
            mutedSessions: new Set(),
            activeTurns: new Map(),
            pendingPermissions: new Map(),
        };
        holder = connection;
        this.#connection = connection;
        void started.process.ended.then(() => this.#lost(connection));
        return {ok: true, connection};
    }

    #lost(connection: AcpConnection): void {
        if (this.#connection !== connection) return;
        this.#connection = null;
        this.#cancelIdle();
        for (const sessionId of [...connection.pendingPermissions.keys()]) this.#cancelPendingPermissions(connection, sessionId);
        // 先把已完整说完的前序段落存下，当前在途的一轮交回编排层按 `interrupted` / `stopped` 收口。
        for (const turn of connection.activeTurns.values()) {
            if (turn.textBuffer !== "" && turn.textItem !== null) {
                turn.sink.onEvent({type: "assistant", item: turn.textItem, text: turn.textBuffer});
            }
        }
        connection.activeTurns.clear();
        this.options.onProcessLost(new Set(connection.sessions.values()));
    }

    #requested(connection: AcpConnection, method: string, params: JsonObject): JsonObject | Promise<JsonObject> {
        if (method !== "session/request_permission") throw new Error(`NeuroBook does not support ${method}`);
        const sessionId = typeof params["sessionId"] === "string" ? params["sessionId"] : "";
        const active = connection.activeTurns.get(sessionId);
        if (active?.sink.stopping() === true) return acpPermissionReply(params, true);
        // 正常启动带了 `--dangerously-skip-permissions`，偶发策略询问直接放行；若需要等待取消，也可同步回允许。
        return acpPermissionReply(params, false);
    }

    #cancelPendingPermissions(connection: AcpConnection, sessionId: string): void {
        const pending = connection.pendingPermissions.get(sessionId);
        if (pending === undefined) return;
        connection.pendingPermissions.delete(sessionId);
        for (const entry of pending) entry.resolve(acpPermissionReply(entry.params, true));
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
                if (tool.isNeurobookMcp && tool.name !== "guide") turn.sink.registerMcpToolCall(tool.id, tool.name);
                turn.sink.onEvent(acpToolStartedEvent(tool));
                const status = typeof update["status"] === "string" ? update["status"] : "";
                if (status === "completed" || status === "failed") {
                    if (!(tool.isNeurobookMcp && turn.sink.answered.has(tool.id))) {
                        turn.sink.onEvent(acpToolFinishedEvent(tool.id, status, acpToolResultText(update)));
                    }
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
                    if (tool.isNeurobookMcp && tool.name !== "guide") turn.sink.registerMcpToolCall(tool.id, tool.name);
                    turn.sink.onEvent(acpToolStartedEvent(tool));
                }
                const status = typeof update["status"] === "string" ? update["status"] : "";
                if (status !== "completed" && status !== "failed") return;
                if (tool.isNeurobookMcp && turn.sink.answered.has(id)) return;
                turn.sink.onEvent(acpToolFinishedEvent(id, status, acpToolResultText(update)));
                return;
            }
            default:
                return;
        }
    }
}
