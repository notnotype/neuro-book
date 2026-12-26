/**
 * 审批来源到界面上的话：询问的第一行（docs/specs/agent/conversation.md 输出 63）与放行来源（输出 64）两张表逐行，另有一组读不懂的来源
 * 按没有来源算；规则询问没有“以后都允许”（docs/specs/agent/permissions.md 输出 28）。
 */
import {describe, expect, test} from "bun:test";

import type {TextRef} from "@notnotype/nb-ui/text";

import enUS from "../locales/en-US.json";
import zhCN from "../locales/zh-CN.json";
import {approvalAsk, approvalSource} from "./approval-cause";

/** 照给定目录翻：按键取文字、代入参数；缺键、缺参数时抛，免得把键名当成文字比过去。 */
const translator = (catalog: unknown) => (ref: TextRef): string => {
    const text = ref.key.split(".").reduce<unknown>((node, part) => (node as Record<string, unknown> | undefined)?.[part], catalog);
    if (typeof text !== "string") throw new Error(`目录里没有 ${ref.key}`);
    return text.replace(/\{\{(\w+)\}\}/gu, (_, name: string) => {
        const value = ref.params?.[name];
        if (value === undefined) throw new Error(`${ref.key} 缺参数 ${name}`);
        return String(value);
    });
};
const t = translator(zhCN);
const MODE_NAMES: Record<string, string> = {plan: "计划", discuss: "讨论"};
const modeName = (mode: string): string => MODE_NAMES[mode] ?? mode;
const ask = (cause: unknown, reason?: string) => approvalAsk({cause, ...(reason === undefined ? {} : {reason})}, t, modeName);
const source = (by: string, cause?: unknown): string | undefined => {
    const ref = approvalSource({by, ...(cause === undefined ? {} : {cause})}, t);
    return ref === undefined ? undefined : t(ref);
};

describe("为什么问（conversation.md 输出 63）", () => {
    test("逐行：规则（带与不带说明）、门、改用户设置、规则读不了、审批模式、审批模型", () => {
        expect(ask({kind: "rule", layer: "user"})).toEqual({reason: "你的规则要求询问", always: false});
        expect(ask({kind: "rule", layer: "user"}, "推送前先看一眼")).toEqual({reason: "你的规则要求询问：推送前先看一眼", always: false});
        expect(ask({kind: "rule", layer: "project"})).toEqual({reason: "这本书的规则要求询问", always: false});
        expect(ask({kind: "rule", layer: "project"}, "定稿的章节改动前先确认")).toEqual({reason: "这本书的规则要求询问：定稿的章节改动前先确认", always: false});
        expect(ask({kind: "gate", mode: "plan"})).toEqual({reason: "计划模式下只改会话自己的目录，这次调用要你批准"});
        expect(ask({kind: "gate", mode: "discuss"})).toEqual({reason: "讨论模式下只改会话自己的目录，这次调用要你批准"});
        expect(ask({kind: "confirm-writes"})).toEqual({reason: "改用户设置总要问"});
        expect(ask({kind: "rules-invalid"})).toEqual({reason: "这本书的规则文件读不了，写入与执行都要问"});
        expect(ask({kind: "approval-mode", mode: "ask"})).toEqual({reason: "审批模式是“执行前先问”"});
        expect(ask({kind: "approval-mode", mode: "allow-writes"})).toEqual({reason: "审批模式是旧档“改稿放手”，运行命令要问"});
        expect(ask({kind: "reviewer", outcome: "escalated"}, "用户没说要推送")).toEqual({reason: "审批模型转给你：用户没说要推送"});
        // 审批模型转人工却没给理由：只写“审批模型转给你”，不留空的冒号。
        expect(ask({kind: "reviewer", outcome: "escalated"})).toEqual({reason: "审批模型转给你"});
        expect(ask({kind: "reviewer", outcome: "failed"})).toEqual({reason: "审批模型这次没有给出判断"});
    });

    test("没有来源时照原样显示 reason；连 reason 也没有时没有第一行", () => {
        expect(ask(undefined, "旧日志里的说明")).toEqual({reason: "旧日志里的说明"});
        expect(ask(undefined)).toEqual({});
    });

    test("读不懂的来源按没有来源算：种类不认识、缺字段、类型不对、表里没有的组合", () => {
        for (const cause of [
            {kind: "future"},
            {kind: "rule"},
            {kind: "rule", layer: "user", extra: 1},
            {kind: "approval-mode", mode: 1},
            {kind: "gate"},
            "rule",
            null,
            // 表里没有的组合：按输出 27 的表不会问的 `own`、只放行的会话层规则、`auto`/`yolo` 档与审批模型批准。
            {kind: "own"},
            {kind: "read"},
            {kind: "auto-writes"},
            {kind: "rule", layer: "session"},
            {kind: "approval-mode", mode: "yolo"},
            {kind: "approval-mode", mode: "auto"},
            {kind: "reviewer", outcome: "allowed"},
        ]) {
            expect(ask(cause, "原样")).toEqual({reason: "原样"});
        }
    });
});

describe("放行来源（conversation.md 输出 64）", () => {
    test("逐行", () => {
        expect(source("user")).toBe("放行：你批准的");
        expect(source("rule", {kind: "rule", layer: "user"})).toBe("放行：你的规则");
        expect(source("rule", {kind: "rule", layer: "project"})).toBe("放行：这本书的规则");
        expect(source("session", {kind: "rule", layer: "session"})).toBe("放行：本会话批准过");
        expect(source("session", {kind: "rule", layer: "session", label: "git diff *"})).toBe("放行：本会话批准过 · git diff *");
        expect(source("mode:ask", {kind: "own"})).toBe("放行：会话自己的目录");
        expect(source("mode:ask", {kind: "read"})).toBe("放行：只读");
        expect(source("mode:allow-writes", {kind: "approval-mode", mode: "allow-writes"})).toBe("放行：审批模式“改稿放手”");
        expect(source("mode:yolo", {kind: "approval-mode", mode: "yolo"})).toBe("放行：审批模式“都放手”");
        expect(source("mode:auto", {kind: "auto-writes"})).toBe("放行：审批模式“拿不准再问”下写作品不问审批模型");
        expect(source("reviewer", {kind: "reviewer", outcome: "allowed"})).toBe("放行：审批模型批准");
    });

    test("都放手略过了一次询问：接上被略过的来源在输出 63 里的第一行", () => {
        expect(source("mode:yolo", {kind: "approval-mode", mode: "yolo", overrode: {kind: "rule", layer: "project"}})).toBe("放行：审批模式“都放手”，略过了一次询问（这本书的规则要求询问）");
        expect(source("mode:yolo", {kind: "approval-mode", mode: "yolo", overrode: {kind: "rule", layer: "user"}})).toBe("放行：审批模式“都放手”，略过了一次询问（你的规则要求询问）");
        expect(source("mode:yolo", {kind: "approval-mode", mode: "yolo", overrode: {kind: "confirm-writes"}})).toBe("放行：审批模式“都放手”，略过了一次询问（改用户设置总要问）");
        expect(source("mode:yolo", {kind: "approval-mode", mode: "yolo", overrode: {kind: "rules-invalid"}})).toBe("放行：审批模式“都放手”，略过了一次询问（这本书的规则文件读不了，写入与执行都要问）");
    });

    test("用户批准的不看 cause；别的没有或读不懂 cause、或是表里没有的组合时不画", () => {
        expect(source("user", {kind: "future"})).toBe("放行：你批准的");
        expect(source("mode:allow-writes")).toBeUndefined();
        for (const cause of [{kind: "future"}, {kind: "rule"}, {kind: "approval-mode", mode: 1}, {kind: "gate", mode: "plan"}, {kind: "confirm-writes"}, {kind: "rules-invalid"}, {kind: "approval-mode", mode: "ask"}, {kind: "approval-mode", mode: "auto"}, {kind: "reviewer", outcome: "escalated"}, {kind: "approval-mode", mode: "yolo", overrode: {kind: "own"}}]) {
            expect(source("rule", cause)).toBeUndefined();
        }
    });
});

describe("英文界面的两张表（同一组键照英文目录翻）", () => {
    const tEn = translator(enUS);
    const EN_MODES: Record<string, string> = {plan: "Plan", discuss: "Discuss"};
    const askEn = (cause: unknown, reason?: string) => approvalAsk({cause, ...(reason === undefined ? {} : {reason})}, tEn, (mode) => EN_MODES[mode] ?? mode);
    const sourceEn = (by: string, cause?: unknown): string | undefined => {
        const ref = approvalSource({by, ...(cause === undefined ? {} : {cause})}, tEn);
        return ref === undefined ? undefined : tEn(ref);
    };

    test("询问的第一行：规则与门写 require approval，不写规则“ask”、文件夹“can change”", () => {
        expect(askEn({kind: "rule", layer: "user"})?.reason).toBe("Your rules require approval");
        expect(askEn({kind: "rule", layer: "project"}, "Confirm before touching final chapters")?.reason).toBe("This book's rules require approval: Confirm before touching final chapters");
        expect(askEn({kind: "gate", mode: "plan"})?.reason).toBe("In Plan mode, changes are limited to the session's own folder, so this call requires your approval");
        expect(askEn({kind: "confirm-writes"})?.reason).toBe("Changing your settings always requires approval");
        expect(askEn({kind: "rules-invalid"})?.reason).toBe("This book's rules file can't be read, so writes and commands require approval");
        expect(askEn({kind: "approval-mode", mode: "allow-writes"})?.reason).toBe("Approval mode is the older “Let it edit”, so commands require approval");
        expect(askEn({kind: "reviewer", outcome: "failed"})?.reason).toBe("The approval model didn't give a decision this time");
        expect(askEn({kind: "reviewer", outcome: "escalated"})?.reason).toBe("The approval model passed this to you");
    });

    test("放行来源：都放手略过询问时被略过的整句接在冒号后，括号里不出现句首大写", () => {
        expect(sourceEn("mode:yolo", {kind: "approval-mode", mode: "yolo", overrode: {kind: "rule", layer: "user"}})).toBe("Allowed: approval mode “Never ask”; skipped an approval prompt: Your rules require approval");
        expect(sourceEn("mode:auto", {kind: "auto-writes"})).toBe("Allowed: approval mode “Ask if unsure” skips the approval model for writes to the book");
    });
});
