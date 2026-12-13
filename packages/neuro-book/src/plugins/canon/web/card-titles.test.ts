/**
 * 设定工具的行标题与折叠行那一句（docs/specs/agent/contributions.md 输出 28、conversation.md 输出 71）：标题按状态与结果写，中英文各一份；
 * 写入与还原、写入与查询各写各的。
 */

import {describe, expect, test} from "bun:test";

import type {ToolCardCall} from "nbook/plugins/agent/shared/tool-card-point";
import {testTextPort} from "nbook/shared/testing/text-port";

import {readPhrase, readTitle, writePhrase, writeTitle} from "./card-titles";
import {canonCatalogs} from "./text";

const zh = testTextPort("zh-CN", {"nbook.canon": canonCatalogs});
const en = testTextPort("en-US", {"nbook.canon": canonCatalogs});
const call = (status: ToolCardCall["status"], args: unknown = {title: "改", edits: [{op: "create", name: "甲", kind: "人物"}]}): ToolCardCall => ({status, args});
const revert = {title: "撤回", revert: {revision: "r1"}};
const statuses: ToolCardCall["status"][] = ["streaming", "running", "success", "denied", "error", "invalid", "unknown"];

describe("行标题按状态写", () => {
    test("写入：运行中、成功、被拒、出错各一句；结果不明（unknown）不说改了", () => {
        expect(statuses.map((status) => zh.t(writeTitle(call(status))))).toEqual(["正在改设定", "正在改设定", "改了设定", "没改设定", "改设定没成功", "改设定没成功", "改设定没成功"]);
        expect(["running", "success", "denied", "error"].map((status) => en.t(writeTitle(call(status as ToolCardCall["status"]))))).toEqual(["Editing canon", "Edited canon", "Canon not edited", "Canon edit failed"]);
    });

    test("还原一次修订另写一套", () => {
        expect(statuses.map((status) => zh.t(writeTitle(call(status, revert))))).toEqual(["正在还原设定", "正在还原设定", "还原了设定", "没还原设定", "还原设定没成功", "还原设定没成功", "还原设定没成功"]);
    });

    test("写入成功但没有任何改动（details.unchanged）：写“设定没有改动”，不说改了；别的状态与还原不受影响", () => {
        const unchanged = {...call("success"), details: {unchanged: true, project: "p1"}};
        expect(zh.t(writeTitle(unchanged))).toBe("设定没有改动");
        expect(en.t(writeTitle(unchanged))).toBe("Canon unchanged");
        expect(zh.t(writeTitle({...call("success"), details: {unchanged: false}}))).toBe("改了设定");
        expect(zh.t(writeTitle({...call("denied"), details: {unchanged: true}}))).toBe("没改设定");
    });

    test("查询：同一套，三个查询工具共用", () => {
        expect(["running", "success", "denied", "error"].map((status) => zh.t(readTitle(call(status as ToolCardCall["status"], {names: ["甲"]}))))).toEqual(["正在查设定", "查了设定", "没查设定", "查设定没成功"]);
    });
});

describe("折叠行那一句", () => {
    test("写入：改了设定；这条链上的写入全是还原时写还原了设定；没有调用不写", () => {
        expect(zh.t(writePhrase([call("success")])!)).toBe("改了设定");
        expect(zh.t(writePhrase([call("success", revert), call("success", revert)])!)).toBe("还原了设定");
        expect(zh.t(writePhrase([call("success", revert), call("success")])!)).toBe("改了设定");
        expect(en.t(writePhrase([call("success")])!)).toBe("Edited canon");
        expect(writePhrase([])).toBeUndefined();
    });

    test("没有改动的写入不算“改了设定”：只剩它们时不写；混着时只按真有改动的那些写", () => {
        const unchanged = (args?: unknown): ToolCardCall => ({...call("success", args), details: {unchanged: true}});
        expect(writePhrase([unchanged()])).toBeUndefined();
        expect(writePhrase([unchanged(), unchanged(revert)])).toBeUndefined();
        expect(zh.t(writePhrase([unchanged(), call("success")])!)).toBe("改了设定");
        expect(zh.t(writePhrase([unchanged(), call("success", revert)])!)).toBe("还原了设定");
    });

    test("查询：查了设定", () => {
        expect(zh.t(readPhrase([call("success", {names: ["甲"]})])!)).toBe("查了设定");
        expect(readPhrase([])).toBeUndefined();
    });
});
