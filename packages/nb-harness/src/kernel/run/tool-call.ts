/**
 * 工具调用的四个纯函数：参数校验、读写等级、结果归一、审批钩子看的工具信息（docs/specs/harness/runtime.md 输出 18 等）。
 * 内核的执行循环（`tools.ts`）与不经运行循环执行工具的宿主共用这一份实现；宿主经入口 `../tool-call.ts`
 * 的公开名取用，不另写一份。它们不依赖会话状态与时钟。
 */

import {Value} from "typebox/value";
import type {ToolDeclaration, ToolEffect, ToolInfo, ToolResult} from "../api/index.js";
import {deepFreeze} from "../state/freeze.js";

/** 扩展与审批钩子看到的工具：声明去掉只给服务商用的两项。 */
export function toolInfo(declaration: ToolDeclaration): ToolInfo {
    const {strict: _strict, customFormat: _customFormat, ...info} = declaration;
    return info;
}

/** 参数符合声明的 schema 时返回 null，否则返回至多 5 条问题拼成的一句话。 */
export function argumentProblems(schema: ToolDeclaration["parameters"], args: unknown): string | null {
    if (Value.Check(schema as never, args)) return null;
    const errors = [...Value.Errors(schema as never, args)].slice(0, 5) as {instancePath: string; message: string}[];
    return errors.map((error) => `${error.instancePath === "" ? "/" : error.instancePath} ${error.message}`).join("; ");
}

export function effectOf(declaration: ToolDeclaration, args: Readonly<Record<string, unknown>>): ToolEffect {
    if (typeof declaration.effect !== "function") return declaration.effect;
    try {
        return declaration.effect(args);
    } catch {
        // 按参数求等级的函数出错时按最严的算（runtime.md 输出 18），不放过一个可能会写的调用。
        return "exec";
    }
}

/** 交给拦截层的调用与结果是冻结的：原地修改抛错、按这一层出错处理，`raw` 与署名因此不会漏记。 */
export function normalizeResult(value: unknown, who: string): ToolResult {
    if (typeof value === "string") return Object.freeze({text: value});
    const result = value as Partial<ToolResult> | null;
    if (typeof result === "object" && result !== null && typeof result.text === "string") return deepFreeze(result as ToolResult);
    throw new TypeError(`${who} did not return a tool result`);
}
