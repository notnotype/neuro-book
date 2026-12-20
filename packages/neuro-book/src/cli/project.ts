/**
 * `nbook project list|info|create|add`（docs/specs/runtime/cli.md 输出 23）：作品管理工具（`nbook.projects`，runtime.projects 输出 24 到 26）
 * 的命令行别名。别名只做参数换算，真正的工作在服务端的工具里，与 NeuroBook 里的 Agent 调的是同一份实现；这里把命令行参数
 * 换成工具参数（相对路径换成绝对路径：服务端的工作目录不是命令行的），经 `nbook.agent/external` 调用，再把结果换成命令行的输出与退出码。
 *
 * 连实例、开外部会话、重发与输出都与 `nbook tool call` 同一份代码（`tool.ts` 的 `invokeTool` 与 `printToolOutcome`）。
 */

import {CliFailure} from "./output";
import {invokeTool, printToolOutcome} from "./tool";
import {directoryArgument, looksLikePath, projectArgument} from "./external";
import type {ExternalContext} from "./external";

export type ProjectContext = ExternalContext;

export interface ToolCall {
    readonly tool: string;
    readonly args: Readonly<Record<string, unknown>>;
    /** 调用号；缺省每次随机生成。重发同一次写调用要带同一个。 */
    readonly callId?: string;
}

/**
 * 在状态根上的实例里调一次工具，输出与失败码同 `nbook tool call`：连接、开会话、调用号与重发、工具失败的输出都在 `tool.ts` 与
 * `external.ts`，这里不另写一份。别名不带 `--project`、`--session`、`--client`：作品由命令的参数指明，会话按环境与工作目录取。
 */
async function callTool(context: ProjectContext, request: ToolCall): Promise<void> {
    const outcome = await invokeTool(context, {}, {tool: request.tool, args: {...request.args}, callId: request.callId});
    printToolOutcome(context, outcome);
}

export interface CallIdOption {
    readonly callId?: string;
}

export const projectList = (context: ProjectContext, options: CallIdOption): Promise<void> => callTool(context, {tool: "project_list", args: {}, ...(options.callId === undefined ? {} : {callId: options.callId})});

export const projectInfo = (context: ProjectContext, target: string, options: CallIdOption): Promise<void> =>
    callTool(context, {tool: "project_info", args: {project: projectArgument(context.cwd, target)}, ...(options.callId === undefined ? {} : {callId: options.callId})});

export interface CreateOptions extends CallIdOption {
    readonly parent?: string;
    readonly description?: string;
    readonly color?: string;
}

/**
 * `--parent` 是放新作品目录的父目录（相对路径按当前目录换成绝对路径），只收目录：短名这样不像路径的值会被服务端当相对目录，
 * 在当前目录下悄悄建出同名目录，所以在这里按用法错误拒绝。
 */
export async function projectCreate(context: ProjectContext, name: string, options: CreateOptions): Promise<void> {
    if (options.parent !== undefined && !looksLikePath(options.parent)) throw new CliFailure("usage", {zh: `--parent 只收目录，不收作品短名；要建在当前目录下的 ${options.parent} 里写 ./${options.parent}`, en: `--parent takes a directory, not a project name; write ./${options.parent} for a subdirectory of the current one`}, 2);
    return callTool(context, {
        tool: "project_create",
        args: {name, ...(options.parent === undefined ? {} : {parent: directoryArgument(context.cwd, options.parent)}), ...(options.description === undefined ? {} : {description: options.description}), ...(options.color === undefined ? {} : {color: options.color})},
        ...(options.callId === undefined ? {} : {callId: options.callId}),
    });
}

export const projectAdd = (context: ProjectContext, directory: string, options: CallIdOption): Promise<void> =>
    callTool(context, {tool: "project_add", args: {path: directoryArgument(context.cwd, directory)}, ...(options.callId === undefined ? {} : {callId: options.callId})});
