/**
 * 公开入口 `kernel/tool-call` 的三个函数：宿主不经运行循环执行工具时用，与内核循环同一份实现。
 * 内核循环里的行为（校验失败不执行、按参数算等级、结果归一）另见 `run/tools.test.ts`。
 */

import {describe, expect, test} from "bun:test";
import {Type} from "typebox";
import type {ToolDeclaration} from "./api/index.js";
import {normalizeToolResult, toolArgumentProblems, toolEffect} from "./tool-call.js";

const declaration = (overrides: Partial<ToolDeclaration> = {}): ToolDeclaration => ({
    id: "t.echo",
    description: "回显",
    parameters: Type.Object({text: Type.String(), times: Type.Optional(Type.Integer())}) as unknown as ToolDeclaration["parameters"],
    provider: "t",
    version: "1",
    finish: false,
    concurrency: "shared",
    strict: false,
    effect: "read",
    ...overrides,
});

describe("参数校验", () => {
    test("合法参数没有问题", () => {
        expect(toolArgumentProblems(declaration().parameters, {text: "a", times: 2})).toBeNull();
    });

    test("缺字段与类型错误给出带路径的说明", () => {
        const problems = toolArgumentProblems(declaration().parameters, {times: "x"});
        expect(problems).not.toBeNull();
        expect(problems).toContain("/times");
    });

    test("根上不是对象时路径写成 /", () => {
        expect(toolArgumentProblems(declaration().parameters, "text")?.startsWith("/ ")).toBe(true);
    });

    test("问题多时最多列 5 条", () => {
        const schema = Type.Object({a: Type.String(), b: Type.String(), c: Type.String(), d: Type.String(), e: Type.String(), f: Type.String(), g: Type.String()}) as unknown as ToolDeclaration["parameters"];
        expect(toolArgumentProblems(schema, {a: 1, b: 1, c: 1, d: 1, e: 1, f: 1, g: 1})?.split("; ")).toHaveLength(5);
    });
});

describe("读写等级", () => {
    test("声明是固定值时原样给出", () => {
        expect(toolEffect(declaration({effect: "write"}), {text: "a"})).toBe("write");
    });

    test("声明是函数时按参数算", () => {
        const effect = (args: Readonly<Record<string, unknown>>) => (args.text === "w" ? "write" : "read");
        expect(toolEffect(declaration({effect}), {text: "w"})).toBe("write");
        expect(toolEffect(declaration({effect}), {text: "r"})).toBe("read");
    });

    test("函数抛错时按最严的 exec 算", () => {
        const effect = () => {
            throw new Error("boom");
        };
        expect(toolEffect(declaration({effect}), {text: "a"})).toBe("exec");
    });
});

describe("结果归一", () => {
    test("字符串收成只有 text 的冻结结果", () => {
        const result = normalizeToolResult("hi", "tool t.echo");
        expect(result).toEqual({text: "hi"});
        expect(Object.isFrozen(result)).toBe(true);
    });

    test("带 text 的对象原样收下并冻结", () => {
        const result = normalizeToolResult({text: "hi", code: "x", status: "error"}, "tool t.echo");
        expect(result).toEqual({text: "hi", code: "x", status: "error"});
        expect(Object.isFrozen(result)).toBe(true);
    });

    test.each([[undefined], [null], [42], [{}], [{text: 1}], [["text"]]])("非法值 %p 抛错并带上调用方说明", (value) => {
        expect(() => normalizeToolResult(value, "tool t.echo")).toThrow("tool t.echo did not return a tool result");
    });
});
