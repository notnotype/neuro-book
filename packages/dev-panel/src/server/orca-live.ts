import {spawn} from "node:child_process";
import {existsSync, realpathSync} from "node:fs";
import {resolve} from "node:path";
import {shortBranch} from "../core/live-attribution.js";
import type {CheckoutInfo} from "../core/repo.js";
import {publicText} from "./redact.js";

/**
 * Orca 里正在本仓库干活的会话：只读，只跑两条写死参数的命令（`worktree ps` 与 `agent read`），不发消息、不改状态。
 *
 * 出口是白名单：先按工作区路径留下本仓库的 checkout，再逐个字段挑出能给浏览器看的。
 * 提示词、回复原文、命令行都不进快照。Orca 读不到时保留上一份并标 `available: false`，
 * 界面据此写“读不到”，不能写成“0 个在干活”。
 */

export type LiveAgentState = "working" | "waiting" | "idle";
export type LiveAgentItem = {
    sessionId: string;
    agentType: string;
    /** 从 Orca 会话元数据提取的脱敏模型标识（缺失时为 null，界面稳健回退运行器名）。 */
    model: string | null;
    title: string | null;
    state: LiveAgentState;
    /** 一句话的当前动作，例如“在改 App.vue”；没有工具调用时为 null。 */
    action: string | null;
    startedAt: string | null;
    updatedAt: string | null;
    checkoutRoot: string;
    branch: string | null;
};
export type LiveAgents = {available: boolean; error: string | null; fetchedAt: string | null; agents: LiveAgentItem[]};
export type TailEntry = {kind: "message"; text: string} | {kind: "tool"; name: string; state: string | null};
export type AgentTail = {available: boolean; error: string | null; fetchedAt: string | null; entries: TailEntry[]};

/** 面板状态依赖的形状；测试可换成内存里的实现。 */
export type OrcaLiveSource = {
    sample(checkouts: readonly CheckoutInfo[]): Promise<LiveAgents>;
    tail(sessionId: string): Promise<AgentTail>;
    /** 结束还在跑的子进程；之后的调用直接返回不可用。 */
    stop(): void;
};

const PS_TIMEOUT_MS = 4_000;
const TAIL_TIMEOUT_MS = 3_000;
const TAIL_CACHE_MS = 3_000;
const MAX_OUTPUT_BYTES = 8 * 1024 * 1024;
const TITLE_LIMIT = 120;
const MESSAGE_LIMIT = 280;
export const EMPTY_LIVE_AGENTS: LiveAgents = {available: false, error: null, fetchedAt: null, agents: []};

type CommandResult = {ok: true; stdout: string} | {ok: false; error: string};
type Row = Record<string, unknown>;

function isRow(value: unknown): value is Row {
    return typeof value === "object" && value !== null && !Array.isArray(value);
}

function text(value: unknown): string | null {
    return typeof value === "string" && value.trim() !== "" ? value : null;
}

function time(value: unknown): string | null {
    return typeof value === "number" && Number.isFinite(value) && Math.abs(value) < 8.64e15 && value > 0 ? new Date(value).toISOString() : null;
}

const READ_TOOLS = new Set(["read", "read_file", "view_file", "notebookread"]);
const EDIT_TOOLS = new Set(["edit", "multiedit", "edit_file", "write", "write_file", "create_file", "notebookedit", "diff", "apply_patch", "str_replace"]);
const SEARCH_TOOLS = new Set(["grep", "glob", "search", "find", "grep_search", "codebase_search", "list_dir", "ls"]);
const COMMAND_TOOLS = new Set(["bash", "runcommand", "run_command", "execute", "shell", "exec_command", "local_shell"]);

/** 工具目标里的文件名。不像单个路径的（换行、赋值、被 Orca 从尾部截断的）一律不给。 */
function fileNameOf(input: string | null): string | null {
    const path = input?.trim() ?? "";
    // 含空白的一律不当路径：分不清是带空格的文件名还是 `sed -i s x` 这样的命令，宁可只说“在读文件”。
    if (/[\s=;|&<>$`"']/u.test(path) || path.endsWith("…")) return null;
    const name = path.replace(/[\\/]+$/u, "").split(/[\\/]/u).at(-1) ?? "";
    return name === "" || name === "…" || name.length > 80 ? null : publicText(name, 80);
}

/** 命令类工具只说“在跑命令”：命令行里可能有密钥。没见过的工具只给工具名，不给目标。 */
export function describeAction(toolName: unknown, toolInput: unknown): string | null {
    const name = text(toolName);
    if (name === null) return null;
    const key = name.toLowerCase();
    if (COMMAND_TOOLS.has(key)) return "在跑命令";
    if (SEARCH_TOOLS.has(key)) return "在搜代码";
    const file = fileNameOf(text(toolInput));
    if (READ_TOOLS.has(key)) return file ? `在读 ${file}` : "在读文件";
    if (EDIT_TOOLS.has(key)) return file ? `在改 ${file}` : "在改文件";
    return /^[\w.:-]{1,60}$/u.test(name) ? `在用 ${name}` : "在用工具";
}

function stateOf(agent: Row): LiveAgentState {
    const activity = isRow(agent.activity) ? agent.activity.status : null;
    const states = [agent.state, activity];
    if (states.some((state) => state === "blocked" || state === "waiting" || state === "needs_input")) return "waiting";
    return agent.state === "working" ? "working" : "idle";
}

/** Orca 拿提示词当名字时会把换行与连续空格压成一个，比对前两边都压一遍。 */
const squash = (value: string): string => value.replace(/\s+/gu, " ").trim();

function modelOf(agent: Row): string | null {
    const main = isRow(agent.mainAgent) ? agent.mainAgent : null;
    const candidates = [
        agent.model,
        agent.modelName,
        agent.modelId,
        agent.configuredModel,
        main?.model,
        main?.modelName,
        main?.modelId,
    ];
    for (const candidate of candidates) {
        const raw = text(candidate);
        if (raw === null) continue;
        const clean = squash(raw);
        if (!clean || clean.length > 64 || !/^[A-Za-z0-9][A-Za-z0-9._:/ ()-]{0,63}$/u.test(clean)) continue;
        const safe = publicText(clean, 64);
        if (safe === clean) return safe;
    }
    return null;
}

function titleOf(agent: Row): string | null {
    const rawPrompt = text(agent.prompt);
    const prompt = rawPrompt === null ? null : squash(rawPrompt);
    for (const candidate of [agent.taskTitle, agent.conversationName, agent.displayName]) {
        const title = squash(text(candidate) ?? "");
        // 没起名的会话，Orca 会拿提示词开头当名字：那是提示词，不下发。
        if (!title || (prompt !== null && prompt.startsWith(title.replace(/\s?(?:…|\.{3})$/u, "")))) continue;
        return publicText(title, TITLE_LIMIT);
    }
    return null;
}

function realRoot(path: string): string {
    try {
        return realpathSync(path);
    } catch {
        // 目录刚被删掉：按原样比较，对不上就丢弃。
        return resolve(path);
    }
}

/** `orca worktree ps --json` 的输出挑成白名单快照；形状不对时抛 `Error`，由调用方标成不可用。 */
export function parseLiveAgents(stdout: string, checkouts: readonly CheckoutInfo[]): LiveAgentItem[] {
    const parsed: unknown = JSON.parse(stdout);
    if (!isRow(parsed) || parsed.ok !== true || !isRow(parsed.result) || !Array.isArray(parsed.result.worktrees)) throw new Error("orca 的输出不是预期的形状");
    // 只认完全相等的路径：主工作区目录里可能嵌着别的仓库，按前缀匹配会把它们的会话带出来。
    const roots = new Map(checkouts.filter((checkout) => !checkout.prunable).map((checkout) => [realRoot(checkout.root), checkout.root]));
    const items = new Map<string, LiveAgentItem>();
    for (const worktree of parsed.result.worktrees as unknown[]) {
        if (!isRow(worktree) || !Array.isArray(worktree.agents)) continue;
        // 别的主机上可以有同名路径。
        if (worktree.hostId !== undefined && worktree.hostId !== null && worktree.hostId !== "local") continue;
        const path = text(worktree.path);
        const checkoutRoot = path === null ? undefined : roots.get(realRoot(path));
        if (checkoutRoot === undefined) continue;
        for (const agent of worktree.agents as unknown[]) {
            if (!isRow(agent)) continue;
            const sessionId = text(agent.orcaSessionId);
            // 这个 id 会作为参数传给 `orca agent read`：`-` 开头的会被当成选项。
            if (sessionId === null || !/^[A-Za-z0-9][A-Za-z0-9_-]{0,79}$/u.test(sessionId)) continue;
            const state = stateOf(agent);
            const agentType = text(agent.agentType);
            items.set(sessionId, {
                sessionId,
                agentType: agentType !== null && /^[\w.-]{1,40}$/u.test(agentType) ? agentType : "agent",
                model: modelOf(agent),
                title: titleOf(agent),
                state,
                action: state === "idle" ? null : describeAction(agent.toolName, agent.toolInput),
                startedAt: time(agent.stateStartedAt),
                updatedAt: time(agent.updatedAt),
                checkoutRoot,
                branch: shortBranch(text(worktree.branch)),
            });
        }
    }
    return [...items.values()].sort((left, right) => (right.updatedAt ?? "").localeCompare(left.updatedAt ?? "") || left.sessionId.localeCompare(right.sessionId));
}

/** 尾巴只留代理自己说的话与工具名：system 是命令输出，user 是提示词。 */
export function parseTail(stdout: string): TailEntry[] {
    const parsed: unknown = JSON.parse(stdout);
    if (!isRow(parsed) || parsed.ok !== true || !isRow(parsed.result) || !Array.isArray(parsed.result.entries)) throw new Error("orca 的输出不是预期的形状");
    return (parsed.result.entries as unknown[]).flatMap((entry): TailEntry[] => {
        if (!isRow(entry)) return [];
        if (entry.kind === "message" && entry.role === "assistant") {
            const message = publicText(text(entry.text) ?? "", MESSAGE_LIMIT);
            return message === "" ? [] : [{kind: "message", text: message}];
        }
        const name = entry.kind === "tool" ? text(entry.name) : null;
        if (name === null || !/^[\w.:-]{1,60}$/u.test(name)) return [];
        const state = text(entry.state);
        return [{kind: "tool", name, state: state !== null && /^[\w-]{1,30}$/u.test(state) ? state : null}];
    });
}

/** 显示用到的字段；取数时间每轮都变，不进指纹，否则没有变化也会推送。 */
export function liveAgentsFingerprint(value: LiveAgents): string {
    return JSON.stringify([value.available, value.error, value.agents]);
}

export function createOrcaLive(env: NodeJS.ProcessEnv, options: {timeoutMs?: number; now?: () => Date} = {}): OrcaLiveSource {
    const now = options.now ?? (() => new Date());
    const running = new Set<() => void>();
    const tails = new Map<string, {expires: number; value: Promise<AgentTail>}>();
    let last = EMPTY_LIVE_AGENTS;
    let stopped = false;

    function command(): string | null {
        if (env.ORCA_CLI_COMMAND) return env.ORCA_CLI_COMMAND;
        const found = env.PATH ? Bun.which("orca", {PATH: env.PATH}) : null;
        if (found) return found;
        // 面板作为用户服务运行时 PATH 里没有 Orca 的目录。
        const fallback = env.HOME ? resolve(env.HOME, ".config/orca/cli/bin/orca") : null;
        return fallback && existsSync(fallback) ? fallback : null;
    }

    function run(args: readonly string[], timeoutMs: number): Promise<CommandResult> {
        const binary = command();
        if (stopped) return Promise.resolve({ok: false, error: "面板正在停止"});
        if (binary === null) return Promise.resolve({ok: false, error: "找不到 orca 命令"});
        return new Promise((done) => {
            // `orca` 是 sh 包装脚本：独立进程组，超时才能连它拉起的 node 一起结束。
            const child = spawn(binary, [...args], {env, detached: true, stdio: ["ignore", "pipe", "ignore"]});
            const chunks: Buffer[] = [];
            let size = 0;
            const kill = () => {
                try {
                    if (child.pid !== undefined) process.kill(-child.pid, "SIGKILL");
                } catch {
                    // 进程组已经退出。
                }
            };
            const finish = (result: CommandResult) => {
                clearTimeout(timer);
                running.delete(kill);
                done(result);
            };
            const timer = setTimeout(() => {
                kill();
                finish({ok: false, error: `orca 超过 ${timeoutMs / 1000} 秒没有回应`});
            }, timeoutMs);
            running.add(kill);
            child.stdout.on("data", (chunk: Buffer) => {
                size += chunk.length;
                if (size <= MAX_OUTPUT_BYTES) {
                    chunks.push(chunk);
                    return;
                }
                kill();
                finish({ok: false, error: "orca 的输出过大"});
            });
            child.on("error", () => finish({ok: false, error: "orca 命令起不来"}));
            // stderr 与失败时的输出可能带会话内容，只报退出码。
            child.on("close", (code) => finish(code === 0 ? {ok: true, stdout: Buffer.concat(chunks).toString("utf8")} : {ok: false, error: `orca 退出码 ${code ?? "未知"}`}));
        });
    }

    async function readTail(sessionId: string): Promise<AgentTail> {
        const result = await run(["agent", "read", sessionId, "--limit", "12", "--json"], options.timeoutMs ?? TAIL_TIMEOUT_MS);
        if (!result.ok) return {available: false, error: result.error, fetchedAt: null, entries: []};
        try {
            return {available: true, error: null, fetchedAt: now().toISOString(), entries: parseTail(result.stdout)};
        } catch {
            return {available: false, error: "orca 的输出不是预期的形状", fetchedAt: null, entries: []};
        }
    }

    return {
        async sample(checkouts) {
            const result = await run(["worktree", "ps", "--since", "3h", "--json"], options.timeoutMs ?? PS_TIMEOUT_MS);
            if (result.ok) {
                try {
                    last = {available: true, error: null, fetchedAt: now().toISOString(), agents: parseLiveAgents(result.stdout, checkouts)};
                    return last;
                } catch {
                    // JSON 的解析错误会引用原文片段，不能带给浏览器。
                    last = {...last, available: false, error: "orca 的输出不是预期的形状"};
                    return last;
                }
            }
            last = {...last, available: false, error: result.error};
            return last;
        },
        tail(sessionId) {
            const at = now().getTime();
            for (const [key, entry] of tails) if (entry.expires <= at) tails.delete(key);
            const cached = tails.get(sessionId);
            if (cached) return cached.value;
            const value = readTail(sessionId);
            tails.set(sessionId, {expires: at + TAIL_CACHE_MS, value});
            return value;
        },
        stop() {
            stopped = true;
            for (const kill of [...running]) kill();
        },
    };
}
