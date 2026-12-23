/**
 * `nbook tool list|describe|call`（docs/specs/runtime/cli.md 输出 21）：经外部会话列出、说明与调用开放的工具。
 *
 * `call` 的难点是“结果不确定”：命令行发出调用后链路断了，或通道自己给 `timeout`、`unknown-outcome`，写入可能已经发生。服务端不存
 * 结果，去重在写入层按调用号做（agent.external 的“调用号”），所以命令行用同一个调用号重连重发一次是安全的；做不到去重的工具
 * （`write`、`edit`）由服务端拒绝重发，命令行因此要在重发时写明 `resend`。仍拿不到结果就以 `unknown-outcome` 失败并交出调用号，
 * 让调用方先读回再决定。`--timeout` 到点是命令行自己取消：取消后第一次执行未必停下，再发一次
 * 只会在会话锁上排队或重做，所以这一种不重发。
 */

import {randomUUID} from "node:crypto";
import {readFile} from "node:fs/promises";

import type {RemoteUse} from "@notnotype/nb-runtime/remote";

import {agentExternalContract, CALL_ID_PATTERN} from "nbook/plugins/agent/shared/external";

import {connectInstance, failureOfRoute} from "./instance";
import {unwrap, openExternalSession} from "./external";
import type {ExternalContext, ExternalFlags, ExternalSession} from "./external";
import {CliFailure, createOutput, asGiven, type CliText} from "./output";

type ToolItem = Extract<Awaited<ReturnType<RemoteUse<typeof agentExternalContract>["tools"]>>, {readonly ok: true}>["value"]["items"][number];
type CallValue = Extract<Awaited<ReturnType<RemoteUse<typeof agentExternalContract>["call"]>>, {readonly ok: true}>["value"];

const CONTRACT = "nbook.agent/external";
/** 重连时等实例就绪的上限：实例刚崩溃重启时不值得等满首次连接的 60 秒。 */
const RECONNECT_WAIT_MS = 15_000;
/** 调用这么久没有结果就提示可能在等用户批准：合同没有中途消息，命令行自己说一句，免得看起来像卡住了。 */
const WAITING_HINT_MS = 2_000;

// ---- list / describe ----

export interface ListOptions {
    readonly group?: string;
}

export async function listTools(context: ExternalContext, flags: ExternalFlags, options: ListOptions): Promise<void> {
    const held = await openExternalSession(context, flags);
    try {
        const {items} = unwrap(await held.external.tools({session: held.session}), CONTRACT);
        const shown = options.group === undefined ? items : items.filter((item) => item.group === options.group);
        const lines = shown.map((item) => [item.name, effectText(item.effect), item.plugin, `${item.book ? "[要作品] " : ""}${firstLine(item.description)}`]);
        const widths = [0, 1, 2].map((column) => Math.max(...lines.map((line) => Bun.stringWidth(line[column]!)), 0));
        const text = lines.map((line) => [0, 1, 2].map((column) => line[column]!.padEnd(widths[column]! - (Bun.stringWidth(line[column]!) - line[column]!.length))).join("  ") + `  ${line[3]!}`).join("\n");
        context.output.result(shown.length === 0 ? "没有开放的工具" : text, {session: held.session, project: held.project, tools: shown});
    } finally {
        held.connection.close();
    }
}

export async function describeTool(context: ExternalContext, flags: ExternalFlags, name: string): Promise<void> {
    const held = await openExternalSession(context, flags);
    try {
        const {items} = unwrap(await held.external.tools({session: held.session}), CONTRACT);
        const item = items.find((each) => each.name === name || each.id === name);
        if (item === undefined) throw new CliFailure("not-external-tool", {zh: `没有叫 ${name} 的开放工具；运行 nbook tool list 看能调用的工具（说明里写的是列表里的名字或完整 id）`, en: `No open tool is called ${name}; run nbook tool list (describe takes the listed name or the full id)`}, 1, {tool: name});
        const example = exampleArguments(item.parameters);
        const call = callExample(item.name, example, process.platform);
        const text = [
            `${item.name}（${item.id}，${effectText(item.effect)}，${item.plugin}${item.book ? "，要作品" : ""}）`,
            "",
            item.description,
            "",
            "参数 schema：",
            JSON.stringify(item.parameters, null, 2),
            ...(item.returns === undefined ? [] : ["", "返回：", JSON.stringify(item.returns, null, 2)]),
            "",
            "调用示例（参数只是形状，按说明填）：",
            call,
        ].join("\n");
        context.output.result(text, {session: held.session, project: held.project, tool: item, example: call});
    } finally {
        held.connection.close();
    }
}

/**
 * `tool describe` 打印的调用示例：Agent 最常照抄的一行，所以要在当前系统的 shell 里能直接跑。POSIX shell 用 `echo '…'`，内容里的
 * 单引号写成 `'\''`；Windows 上的 PowerShell 把字符串送进管道（`echo '…'` 在 cmd 里会把单引号一起送进标准输入），单引号写成 `''`。
 */
export function callExample(tool: string, example: Readonly<Record<string, unknown>>, platform: NodeJS.Platform): string {
    const json = JSON.stringify(example);
    const tail = `| nbook tool call ${tool} --args-file -`;
    if (platform === "win32") return `'${json.replaceAll("'", "''")}' ${tail}`;
    return `echo '${json.replaceAll("'", "'\\''")}' ${tail}`;
}

function effectText(effect: ToolItem["effect"]): string {
    return {read: "读", write: "写", exec: "执行", varies: "随参数"}[effect];
}

function firstLine(text: string): string {
    const line = text.trim().split("\n")[0] ?? "";
    return line.length > 60 ? `${line.slice(0, 60)}…` : line;
}

/** 按 schema 的必填项拼一个形状示例：字符串、数字等给占位值，有 enum 或 const 取第一个。 */
function exampleArguments(schema: Readonly<Record<string, unknown>>): Record<string, unknown> {
    const properties = (schema.properties ?? {}) as Record<string, Record<string, unknown>>;
    const required = Array.isArray(schema.required) ? (schema.required as string[]) : [];
    return Object.fromEntries(required.filter((key) => key in properties).map((key) => [key, exampleValue(properties[key]!)]));
}

function exampleValue(schema: Readonly<Record<string, unknown>>): unknown {
    if ("const" in schema) return schema.const;
    if (Array.isArray(schema.enum) && schema.enum.length > 0) return schema.enum[0];
    switch (schema.type) {
        case "string": return "…";
        case "number": case "integer": return 0;
        case "boolean": return false;
        case "array": return [];
        case "object": return exampleArguments(schema);
        default: return null;
    }
}

// ---- call ----

export interface CallOptions {
    readonly tool: string;
    /** 位置参数 JSON。 */
    readonly json?: string;
    /** `--args-file`：文件路径，或 `-` 读标准输入。 */
    readonly argsFile?: string;
    readonly callId?: string;
    /** `--timeout` 的值，秒。 */
    readonly timeout?: number;
}

/** 位置参数里的 JSON 形如 `{key:`：PowerShell 与 cmd 吞掉了引号。 */
const QUOTES_SWALLOWED = /^\s*\{\s*[^"'\s{}[\]:,]+\s*:/u;

export async function readArguments(options: Pick<CallOptions, "json" | "argsFile">, readStdin: () => Promise<string> = () => Bun.stdin.text()): Promise<Record<string, unknown>> {
    if (options.json !== undefined && options.argsFile !== undefined) throw new CliFailure("usage", {zh: "参数只能给一处：位置参数 JSON 或 --args-file", en: "Give the arguments once: as JSON or with --args-file"}, 2);
    let text = options.json ?? "";
    if (options.argsFile !== undefined) {
        try {
            text = options.argsFile === "-" ? await readStdin() : await readFile(options.argsFile, "utf8");
        } catch (error) {
            throw new CliFailure("usage", {zh: `读不了参数文件 ${options.argsFile}：${error instanceof Error ? error.message : String(error)}`, en: `Cannot read the arguments file ${options.argsFile}: ${error instanceof Error ? error.message : String(error)}`}, 2);
        }
    }
    // 带 BOM 的标准输入（PowerShell 管道常见）不是用户的错。
    text = text.replace(/^﻿/u, "");
    if (text.trim() === "") return {};
    let parsed: unknown;
    try {
        parsed = JSON.parse(text);
    } catch (error) {
        const swallowed = QUOTES_SWALLOWED.test(text);
        const hint = swallowed ? "；看起来 PowerShell 或 cmd 吞掉了引号，改用 --args-file - 从标准输入传参数" : "";
        throw new CliFailure("usage", {zh: `参数不是合法的 JSON（${error instanceof Error ? error.message : String(error)}）${hint}`, en: `The arguments are not valid JSON (${error instanceof Error ? error.message : String(error)})${swallowed ? "; the shell seems to have dropped the quotes, pass them on stdin with --args-file -" : ""}`}, 2);
    }
    if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) throw new CliFailure("usage", {zh: "参数必须是一个 JSON 对象", en: "The arguments must be a JSON object"}, 2);
    return parsed as Record<string, unknown>;
}

/** 链路中断或通道给的不确定结果：可以带同一个调用号再发一次。我们自己取消（`cancelled`）的不在其中。 */
function retryable(failure: {readonly code: string; readonly cause?: string}): boolean {
    return failure.code === "timeout" || failure.code === "unknown-outcome" || failure.code === "target-gone" || failure.cause === "disconnected";
}

export interface ToolOutcome {
    readonly tool: string;
    /** 经外部会话调用的才有调用号与会话；`project check` 在本进程里离线检查时没有，结果里不带这两个字段，不写空串。 */
    readonly callId?: string;
    readonly session?: string;
    readonly project: ExternalSession["project"];
    readonly value: CallValue;
}

/** 失败时说清楚调用号：这是“先读回确认”的依据。 */
function unknownOutcome(tool: string, callId: string, session: ExternalSession, why: CliText, fields: Readonly<Record<string, unknown>>): CliFailure {
    return new CliFailure("unknown-outcome", {zh: `调用 ${tool} 没有得到确定的结果（${why.zh}），写入可能已经发生。调用号 ${callId}：先读回确认；要再试就加 --call-id ${callId}，不会重复写入`, en: `The call to ${tool} has no definite result (${why.en}); it may have written already. Call id ${callId}: read back first, retry only with --call-id ${callId}, which never writes twice`}, 1, {tool, callId, session: session.session, project: session.project, ...fields});
}

/** 发一次调用并按“调用号与重发”处理不确定的结果；成功交回工具结果（工具自己的失败也在其中），连接层与合同失败抛 `CliFailure`。 */
export async function invokeTool(context: ExternalContext, flags: ExternalFlags, input: {readonly tool: string; readonly args: Record<string, unknown>; readonly callId?: string; readonly timeout?: number}): Promise<ToolOutcome> {
    const callId = input.callId ?? randomUUID();
    if (!CALL_ID_PATTERN.test(callId)) throw new CliFailure("usage", {zh: "--call-id 只能用字母、数字、下划线与连字符，长度 8 到 64", en: "--call-id only takes letters, digits, underscores and hyphens, 8 to 64 characters"}, 2);
    if (input.timeout !== undefined && !(input.timeout > 0)) throw new CliFailure("usage", {zh: "--timeout 必须是大于 0 的秒数", en: "--timeout takes a number of seconds greater than 0"}, 2);
    const {tool} = input;

    // 总的期限：覆盖第一次与重发，到点由命令行取消。
    const controller = new AbortController();
    const timer = input.timeout === undefined ? null : setTimeout(() => controller.abort(), input.timeout * 1000);
    let waiting: ReturnType<typeof setTimeout> | null = null;
    let held = await openExternalSession(context, flags);
    try {
        waiting = setTimeout(() => context.output.hint(`还没有 ${tool} 的结果，可能在等用户批准：NeuroBook 窗口的右下角`), WAITING_HINT_MS);
        const send = (use: ExternalSession["external"], resend: boolean) => use.call({session: held.session, callId, tool, args: input.args, ...(resend ? {resend: true as const} : {})}, {signal: controller.signal});
        // 用户给的调用号说明这是在重试以前的一次。
        let outcome = await send(held.external, input.callId !== undefined);
        const timedOut = (): CliFailure => unknownOutcome(tool, callId, held, {zh: `--timeout ${String(input.timeout)} 秒到点，命令行取消了调用，没有重发`, en: `cancelled after --timeout ${String(input.timeout)} s, not sent again`}, {timeout: input.timeout});
        if (!outcome.ok && controller.signal.aborted) throw timedOut();
        if (!outcome.ok && retryable(outcome)) {
            context.output.hint(`链路中断，没有拿到调用 ${tool} 的结果；用同一个调用号 ${callId} 重发一次`);
            held.connection.close();
            let again: ExternalSession["external"];
            try {
                // 重连的提示（版本警告已经报过）不再重复。
                const quiet = createOutput(context.output.json, {out: () => undefined, err: () => undefined});
                const connection = await connectInstance({...context, output: quiet}, {waitMs: RECONNECT_WAIT_MS});
                held = {...held, connection};
                again = connection.use(agentExternalContract);
            } catch (error) {
                if (error instanceof CliFailure) throw unknownOutcome(tool, callId, held, {zh: `重连失败：${error.text}`, en: `reconnecting failed: ${error.message}`}, {reconnect: error.code});
                throw error;
            }
            outcome = await send(again, true);
            if (!outcome.ok && controller.signal.aborted) throw timedOut();
            if (!outcome.ok && retryable(outcome)) {
                const again = failureOfRoute(outcome, CONTRACT);
                throw unknownOutcome(tool, callId, held, {zh: `重发后仍没有结果：${again.text}`, en: `still no result after sending it again: ${again.message}`}, {});
            }
            // 重发被拒（总开关关了、正在停止……）只说明这一次没有执行，第一次写没写不知道。
            if (!outcome.ok) throw unknownOutcome(tool, callId, held, {zh: `重发没有执行：${outcome.code}`, en: `the retry was not run: ${outcome.code}`}, {});
        }
        const value = unwrap(outcome, CONTRACT);
        return {tool, callId, session: held.session, project: held.project, value};
    } finally {
        if (timer !== null) clearTimeout(timer);
        if (waiting !== null) clearTimeout(waiting);
        held.connection.close();
    }
}

export async function callTool(context: ExternalContext, flags: ExternalFlags, options: CallOptions): Promise<void> {
    const args = await readArguments(options);
    const {tool, callId, session, project, value} = await invokeTool(context, flags, {tool: options.tool, args, callId: options.callId, timeout: options.timeout});
    printToolOutcome(context, {tool, callId, session, project, value});
}

/** 工具结果的输出：成功写文字（`--json` 为结果对象），工具自己的失败带工具的码以 1 退出。`extra` 是命令另加进结果对象的字段（`project check` 的 `issues`）。 */
export function printToolOutcome(context: ExternalContext, outcome: ToolOutcome, extra: Readonly<Record<string, unknown>> = {}): void {
    const {value, tool, callId, session, project} = outcome;
    const {output} = context;
    const fields = {tool, status: value.status, ...(value.code === undefined ? {} : {code: value.code}), text: value.text, ...(value.details === undefined ? {} : {details: value.details}), effect: value.effect, ...(value.truncated === undefined ? {} : {truncated: value.truncated}), ...(value.artifact === undefined ? {} : {artifact: value.artifact}), ...(callId === undefined ? {} : {callId}), ...(session === undefined ? {} : {session}), project, ...extra};
    if (value.truncated === true) output.hint(`结果太长，只给了开头${value.artifact === undefined ? "" : `；全文在 ${value.artifact}（nbook path ${value.artifact} 换成本机路径）`}`);
    if (value.status === "error") {
        output.hint(`工具 ${tool} 失败，码 ${value.code ?? "tool-failed"}`);
        const {text: _text, ...rest} = fields;
        throw new CliFailure(value.code ?? "tool-failed", asGiven(value.text), 1, {text: value.text, ...rest});
    }
    output.result(value.text, fields);
}
