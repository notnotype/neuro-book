/**
 * `nbook project list|info|create|add`（docs/specs/runtime/cli.md 输出 23）：作品管理工具（`nbook.projects`，runtime.projects 输出 24 到 26）
 * 的命令行别名。别名只做参数换算，真正的工作在服务端的工具里，与 NeuroBook 里的 Agent 调的是同一份实现；这里把命令行参数
 * 换成工具参数（相对路径换成绝对路径：服务端的工作目录不是命令行的），经 `nbook.agent/external` 调用，再把结果换成命令行的输出与退出码。
 *
 * `callTool` 是通用的一次外部调用（连实例、开外部会话、调工具、关连接），`project` 命令之外的命令也能用它；它不做重发：连接层的结果
 * 不确定时按 `routed` 得 `unknown-outcome`，写调用要不要重发由调用方带同一个 `--call-id` 自己决定（调用号在写入层去重）。
 */

import {randomUUID} from "node:crypto";
import {resolve} from "node:path";

import {agentExternalContract} from "nbook/plugins/agent/shared/external";

import {connectInstance, routed} from "./instance";
import type {InstanceContext} from "./instance";
import {CliFailure} from "./output";

export interface ProjectContext extends InstanceContext {
    readonly cwd: string;
    readonly env: Readonly<Record<string, string | undefined>>;
}

/** 外部会话的客户端名：`NBOOK_CLIENT`，没有时记作 `shell`（同一台机器上认不出的终端共用一个会话）。 */
function clientOf(env: ProjectContext["env"]): string {
    const given = env["NBOOK_CLIENT"]?.trim();
    return given === undefined || given === "" ? "shell" : given.slice(0, 64);
}

/** 合同层的业务失败（开会话与调用）换成命令行失败；路由层的失败已由 `routed` 先抛出。 */
function contractFailure(code: string): CliFailure {
    switch (code) {
        case "external-disabled":
            return new CliFailure(code, "用户在 NeuroBook 设置里关闭了“允许外部 Agent 调用”；请用户在设置里打开，不要绕开", 1);
        case "not-external-tool":
            return new CliFailure(code, "实例上没有这个工具，或它没有开放给外部调用", 1);
        case "invalid-call-id":
            return new CliFailure("usage", "调用号只能用字母、数字、下划线与连字符，长度 8 到 64", 2);
        case "call-cancelled":
            return new CliFailure(code, "调用在排队时被取消，没有执行；可以重试", 1);
        case "agent-stopping":
            return new CliFailure("agent-unavailable", "实例的 Agent 服务正在停止；稍后重试", 1);
        case "session-busy":
            return new CliFailure(code, "外部会话正在被别处建立，稍后重试", 1);
        default:
            return new CliFailure(code, `实例拒绝了外部调用（${code}）；请用户看一下 NeuroBook 的诊断`, 1);
    }
}

export interface ToolCall {
    readonly tool: string;
    readonly args: Readonly<Record<string, unknown>>;
    /** 调用号；缺省每次随机生成。重发同一次写调用要带同一个。 */
    readonly callId?: string;
}

/**
 * 在状态根上的实例里调一次工具，按 `--json` 的约定输出（`{ok, tool, status, code?, text, details?, effect, truncated?, artifact?,
 * callId, session, project}`，cli.md 输出 21）。工具失败以 1 退出，码是工具给的。
 */
export async function callTool(context: ProjectContext, request: ToolCall): Promise<void> {
    const connection = await connectInstance(context);
    try {
        const external = connection.use(agentExternalContract);
        const contract = agentExternalContract.id;
        const opened = routed(await external.open({client: {name: clientOf(context.env)}, cwd: context.cwd, project: null, session: null}), contract);
        if (!opened.ok) throw contractFailure(opened.code);
        const {session, project} = opened.value;
        const callId = request.callId ?? randomUUID();
        const called = routed(await external.call({session, callId, tool: request.tool, args: {...request.args}}), contract);
        if (!called.ok) throw contractFailure(called.code);
        const {status, code, text, details, effect, truncated, artifact} = called.value;
        const fields = {
            tool: request.tool,
            status,
            ...(code === undefined ? {} : {code}),
            text,
            ...(details === undefined ? {} : {details}),
            effect,
            ...(truncated === undefined ? {} : {truncated}),
            ...(artifact === undefined ? {} : {artifact}),
            callId,
            session,
            project,
        };
        if (status === "error") throw new CliFailure(code ?? "tool-failed", text, 1, fields);
        context.output.result(text, fields);
    } finally {
        connection.close();
    }
}

/** `~` 开头的路径交给服务端按它的主目录展开（同一个用户）；其它相对路径按命令行的工作目录换成绝对路径。 */
function absolute(cwd: string, path: string): string {
    return path === "~" || path.startsWith("~/") || path.startsWith("~\\") ? path : resolve(cwd, path);
}

/** 写成路径而不是作品引用（id、短名）：以 `.`、`~` 开头或带路径分隔符。 */
function looksLikePath(value: string): boolean {
    return value.startsWith(".") || value.startsWith("~") || /[\\/]/u.test(value);
}

/** 作品的写法：引用原样交出，目录换成绝对路径。 */
function reference(cwd: string, value: string): string {
    return looksLikePath(value) ? absolute(cwd, value) : value;
}

export interface CallIdOption {
    readonly callId?: string;
}

export const projectList = (context: ProjectContext, options: CallIdOption): Promise<void> => callTool(context, {tool: "project_list", args: {}, ...(options.callId === undefined ? {} : {callId: options.callId})});

export const projectInfo = (context: ProjectContext, target: string, options: CallIdOption): Promise<void> =>
    callTool(context, {tool: "project_info", args: {project: reference(context.cwd, target)}, ...(options.callId === undefined ? {} : {callId: options.callId})});

export interface CreateOptions extends CallIdOption {
    readonly parent?: string;
    readonly description?: string;
    readonly color?: string;
}

/** `--parent` 是放新作品目录的父目录（相对路径按当前目录换成绝对路径）。 */
export const projectCreate = (context: ProjectContext, name: string, options: CreateOptions): Promise<void> =>
    callTool(context, {
        tool: "project_create",
        args: {name, ...(options.parent === undefined ? {} : {parent: absolute(context.cwd, options.parent)}), ...(options.description === undefined ? {} : {description: options.description}), ...(options.color === undefined ? {} : {color: options.color})},
        ...(options.callId === undefined ? {} : {callId: options.callId}),
    });

export const projectAdd = (context: ProjectContext, directory: string, options: CallIdOption): Promise<void> =>
    callTool(context, {tool: "project_add", args: {path: absolute(context.cwd, directory)}, ...(options.callId === undefined ? {} : {callId: options.callId})});
