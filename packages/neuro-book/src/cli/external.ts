/**
 * 连接类命令共用的“外部会话”这一层（docs/specs/runtime/cli.md 输出 18、20；合同见 docs/specs/agent/external.md）：客户端名、作品
 * 的取法、连实例、`open` 出外部会话，以及把合同的业务失败码换成命令行失败。`tool`、`session`、`context`、`path` 都从这里起步，
 * `docs` 与 `status` 不要外部会话，只用 `instance.ts`。
 *
 * 命令行的作品取法依次是 `--project`、`NBOOK_PROJECT`、从当前目录向上找 `.nbook/project.json`（身份文件）：前两个由服务端
 * 按引用解析，第三个读到的是作品 id，没登记就当没有这个作品（会话按工作目录分，不绑定作品），不是失败。
 */

import {readFile} from "node:fs/promises";
import {dirname, isAbsolute, join, relative, resolve} from "node:path";

import type {RemoteUse} from "@notnotype/nb-runtime/remote";

import {agentExternalContract} from "nbook/plugins/agent/shared/external";

import {connectInstance, routed} from "./instance";
import type {InstanceConnection, InstanceContext} from "./instance";
import {CliFailure} from "./output";

export interface ExternalContext extends InstanceContext {
    readonly env: Readonly<Record<string, string | undefined>>;
    readonly cwd: string;
}

/** 连接类命令共用的三个选项（cli.md 输出 20）。 */
export interface ExternalFlags {
    readonly project?: string;
    readonly session?: string;
    readonly client?: string;
}

export interface ProjectSummary {
    readonly id: string;
    readonly name: string;
    readonly path: string;
}

/** 已建立的外部会话与它所在的连接；调用方用完关 `connection`。 */
export interface ExternalSession {
    readonly connection: InstanceConnection;
    readonly external: ExternalClient;
    readonly session: string;
    readonly project: ProjectSummary | null;
    readonly created: boolean;
}

export type ExternalClient = RemoteUse<typeof agentExternalContract>;

/** 客户端名在合同里的上限。 */
const CLIENT_NAME_LIMIT = 64;

/**
 * 客户端名：`--client`、`NBOOK_CLIENT`，都没有时按已知客户端设在子进程环境里的变量认，认不出记 `shell`（同一台机器上所有认不出的
 * 终端共用一个外部会话）。Claude Code 的 `CLAUDECODE`、`CLAUDE_CODE_ENTRYPOINT` 在它的 shell 里实测都有；Codex 的
 * `CODEX_THREAD_ID`（它给 shell 工具的子进程设的会话标识）与 `CODEX_SANDBOX_NETWORK_DISABLED` 取自它的发行二进制，没有在真实会话里实测。
 */
export function clientNameOf(flag: string | undefined, env: Readonly<Record<string, string | undefined>>): string {
    const given = (flag ?? env.NBOOK_CLIENT)?.trim();
    if (given !== undefined && given !== "") {
        if (given.length > CLIENT_NAME_LIMIT) throw new CliFailure("usage", {zh: `--client 的名字不能超过 ${String(CLIENT_NAME_LIMIT)} 个字符`, en: `--client takes at most ${String(CLIENT_NAME_LIMIT)} characters`}, 2);
        return given;
    }
    if (flag !== undefined) throw new CliFailure("usage", {zh: "--client 不能为空", en: "--client must not be empty"}, 2);
    if (env.CLAUDECODE === "1" || (env.CLAUDE_CODE_ENTRYPOINT ?? "") !== "") return "claude-code";
    if ((env.CODEX_THREAD_ID ?? "") !== "" || (env.CODEX_SANDBOX_NETWORK_DISABLED ?? "") !== "") return "codex";
    return "shell";
}

/** 看起来是目录而不是作品引用（id、短名）：以 `.`、`~` 开头或带路径分隔符。 */
export function looksLikePath(value: string): boolean {
    return value.startsWith(".") || value.startsWith("~") || /[\\/]/u.test(value);
}

/**
 * 目录参数交给服务端的写法：`~` 开头的原样交出（服务端按同一个用户的主目录展开；shell 不展开 `~` 的场景有引号、Windows 与
 * `NBOOK_PROJECT` 这类不经 shell 的环境变量），其余按命令行的工作目录换成绝对路径（服务端的工作目录不是命令行的）。
 * 所有命令行参数里的目录都经这一个函数。
 */
export function directoryArgument(cwd: string, path: string): string {
    return path === "~" || path.startsWith("~/") || path.startsWith("~\\") ? path : resolve(cwd, path);
}

/** 作品的写法：引用（id、短名）原样交出，目录经 `directoryArgument`。 */
export function projectArgument(cwd: string, value: string): string {
    return looksLikePath(value) ? directoryArgument(cwd, value) : value;
}

/**
 * 从 `directory` 向上找最近的 `.nbook/project.json`，交回它写的作品 id；没有、读不了或不是对象时为 null。最近的一个读不懂就
 * 停在这里：不能越过它去绑定外层的另一本书。
 */
export async function discoverProjectId(directory: string): Promise<string | null> {
    for (let current = directory; ; current = dirname(current)) {
        let text: string;
        try {
            text = await readFile(join(current, ".nbook", "project.json"), "utf8");
        } catch (error) {
            const code = (error as NodeJS.ErrnoException).code;
            if (code !== "ENOENT" && code !== "ENOTDIR") return null;
            if (dirname(current) === current) return null;
            continue;
        }
        try {
            const id = (JSON.parse(text) as {id?: unknown} | null)?.id;
            return typeof id === "string" && id !== "" ? id : null;
        } catch {
            return null;
        }
    }
}

export interface ProjectChoice {
    /** 交给服务端 `open` 的作品引用；没有作品时为 null。 */
    readonly reference: string | null;
    /** 引用是从当前目录发现的：服务端不认（没登记）时退回按工作目录分的会话。 */
    readonly discovered: boolean;
}

/** `--project` 或 `NBOOK_PROJECT` 的原值；都没给为 undefined。 */
function projectOption(flags: ExternalFlags, context: ExternalContext): string | undefined {
    return flags.project ?? (context.env.NBOOK_PROJECT?.trim() || undefined);
}

/** 命令行写的作品是不是会话绑定的那一本：id、短名相等，或目录就是作品目录或在它里面（与 `findProject` 一致）。符号链接不跟随，是已知限制。 */
function sameProject(given: string, bound: ProjectSummary | null, cwd: string): boolean {
    if (bound === null) return false;
    if (!looksLikePath(given)) return given === bound.id || given === bound.name;
    const directory = directoryArgument(cwd, given);
    if (directory.startsWith("~")) return true; // 主目录的展开在服务端，这里没法比，不拦
    const inside = relative(bound.path, directory);
    return inside === "" || (!inside.startsWith("..") && !isAbsolute(inside));
}

export async function chooseProject(flags: ExternalFlags, context: ExternalContext): Promise<ProjectChoice> {
    const explicit = projectOption(flags, context);
    if (explicit !== undefined) {
        if (explicit.trim() === "") throw new CliFailure("usage", {zh: "--project 不能为空", en: "--project must not be empty"}, 2);
        return {reference: projectArgument(context.cwd, explicit), discovered: false};
    }
    const id = await discoverProjectId(context.cwd);
    return {reference: id, discovered: id !== null};
}

/** 合同的业务失败换成命令行失败；路由层的失败（连接、版本、不可用）已由 `routed` 先处理。 */
function businessFailure(code: string, context: {readonly reference?: string | null}): CliFailure {
    switch (code) {
        case "not-external-session":
            return new CliFailure(code, {zh: "这个会话不是外部会话（可能是 NeuroBook 里的对话，或从外部会话分出去的）；去掉 --session 与 NBOOK_SESSION 让 nbook 自己建立会话", en: "This is not an external session; drop --session and NBOOK_SESSION to let nbook create one"}, 1);
        case "project-not-found":
            return new CliFailure(code, {zh: `找不到作品 ${context.reference ?? ""}；运行 nbook project list 看已登记的作品，或在作品目录里运行`, en: `No project ${context.reference ?? ""}; run nbook project list, or run inside a project directory`}, 1, {project: context.reference ?? null});
        case "session-busy":
            return new CliFailure(code, {zh: "外部会话正在被别处建立，稍后重试", en: "The external session is being created elsewhere; retry later"}, 1);
        case "session-incomplete":
            return new CliFailure(code, {zh: "外部会话的记录不完整，实例没能补好；请用户看一下 NeuroBook 的诊断", en: "The record of the external session is incomplete and could not be repaired; ask the user to check the NeuroBook diagnostics"}, 1);
        case "agent-stopping":
            return new CliFailure("agent-unavailable", {zh: "实例的 Agent 服务正在停止；稍后重试", en: "The Agent service of the instance is stopping; retry later"}, 1);
        case "invalid-client":
            return new CliFailure("usage", {zh: "客户端名要有看得见的字符，至多 64 个，不能带控制字符；改 --client 或 NBOOK_CLIENT", en: "The client name needs visible characters, at most 64, without control characters; change --client or NBOOK_CLIENT"}, 2);
        case "external-disabled":
            return new CliFailure(code, {zh: "用户在 NeuroBook 里关掉了外部 Agent 的读写；请用户在设置的“外部 Agent”页里打开，不要绕开", en: "The user turned off external Agent access in the NeuroBook settings; ask the user to allow it, do not work around it"}, 1);
        case "not-external-tool":
            return new CliFailure(code, {zh: "没有这个工具，或它没有开放给外部调用；运行 nbook tool list 看能调用的工具", en: "No such tool, or it is not open to external calls; run nbook tool list"}, 1);
        case "invalid-call-id":
            return new CliFailure("usage", {zh: "调用号只能用字母、数字、下划线与连字符，长度 8 到 64", en: "A call id only takes letters, digits, underscores and hyphens, 8 to 64 characters"}, 2);
        case "call-cancelled":
            return new CliFailure(code, {zh: "调用在排队时被取消，没有执行；可以重试", en: "The call was cancelled while queued and did not run; it can be retried"}, 1);
        case "invalid-address":
            return new CliFailure(code, {zh: "地址写法不对；形如 project://manuscripts.binder 或 user://AGENTS.md", en: "Invalid address; write it like project://manuscripts.binder or user://AGENTS.md"}, 1);
        case "no-project":
            return new CliFailure(code, {zh: "这个地址要作品，当前会话没有绑定作品；加 --project，或在作品目录里运行", en: "The address requires a project but the session has none; add --project or run inside a project directory"}, 1);
        case "not-found":
            return new CliFailure(code, {zh: "没有这个地址对应的东西", en: "Nothing exists at this address"}, 1);
        case "address-denied":
            return new CliFailure(code, {zh: "这个地址不允许外部读取", en: "External reads of this address are not allowed"}, 1);
        default:
            return new CliFailure(code, {zh: `实例返回了失败码 ${code}`, en: `The instance returned the failure code ${code}`}, 1);
    }
}

/** 取远程调用的成功值：连接层失败按 `routed` 抛，业务失败按 `businessFailure` 抛。 */
export function unwrap<Value>(
    result: {readonly ok: true; readonly value: Value} | {readonly ok: false; readonly code: string; readonly cause?: string; readonly detail?: unknown},
    contract: string,
    context: {readonly reference?: string | null} = {},
): Value {
    const settled = routed(result as Parameters<typeof routed>[0], contract) as typeof result;
    if (settled.ok) return settled.value;
    throw businessFailure(settled.code, context);
}

/**
 * 连上实例、`open` 外部会话。给了 `--session` 只核对归属（`open` 带 `session`）；否则按作品或工作目录取。失败时连接已关。
 * 调用方用完关 `connection`。
 */
export async function openExternalSession(context: ExternalContext, flags: ExternalFlags): Promise<ExternalSession> {
    const client = clientNameOf(flags.client, context.env);
    const given = flags.session ?? (context.env.NBOOK_SESSION?.trim() || undefined);
    if (given !== undefined && given.trim() === "") throw new CliFailure("usage", {zh: "--session 不能为空", en: "--session must not be empty"}, 2);
    // 先定作品再连实例：用法错误不必等连接。
    const choice = given === undefined ? await chooseProject(flags, context) : {reference: null, discovered: false};
    // 给了会话就不再按作品取：服务端对会话只核对归属，`--project` 若指向别的作品要明说，不能静默写进会话原来绑的那本。
    const named = given === undefined ? undefined : projectOption(flags, context);
    const connection = await connectInstance(context);
    try {
        const external = connection.use(agentExternalContract);
        const open = async (project: string | null) => external.open({client: {name: client}, cwd: context.cwd, project, session: given ?? null});
        let opened = await open(choice.reference);
        // 当前目录里发现的作品没登记：与没有作品一样按工作目录建会话，不当失败。
        if (!opened.ok && opened.code === "project-not-found" && choice.discovered) opened = await open(null);
        const value = unwrap(opened, agentExternalContract.id, {reference: choice.reference});
        if (named !== undefined && !sameProject(named, value.project, context.cwd)) throw new CliFailure("usage", {zh: `--project（或 NBOOK_PROJECT）${named} 与会话 ${value.session} 绑定的作品${value.project === null ? "（没有绑定作品）" : ` ${value.project.name}`} 不是同一本；去掉其中一个，或换一个会话`, en: `--project (or NBOOK_PROJECT) ${named} differs from the project of the session ${value.session}${value.project === null ? " (none)" : `, ${value.project.name}`}; drop one of them or use another session`}, 2);
        return {connection, external, session: value.session, project: value.project, created: value.created};
    } catch (error) {
        connection.close();
        throw error;
    }
}
