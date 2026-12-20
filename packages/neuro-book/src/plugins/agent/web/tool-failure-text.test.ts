/** 工具失败码的文字（docs/specs/agent/conversation.md 输出 77）：两种语言都有、不认识的码不写。 */

import {describe, expect, it} from "bun:test";

import {KNOWN_FILE_FAILURES} from "@notnotype/nb-harness/kit/files";
import {flattenCatalog} from "@notnotype/nb-ui/text";

import enUS from "../locales/en-US.json";
import zhCN from "../locales/zh-CN.json";
import {TOOL_FAILURE_KEYS, toolFailureText} from "./tool-failure-text";

describe("工具失败码的文字", () => {
    it("表用到的键恰好是两份目录里 toolFailures 下的全部", () => {
        const used = [...new Set(Object.values(TOOL_FAILURE_KEYS))].sort();
        for (const catalog of [zhCN, enUS]) expect(Object.keys(flattenCatalog(catalog)).filter((key) => key.startsWith("toolFailures.")).sort()).toEqual(used);
    });

    it("不认识的码、对象原型上的名字都不写", () => {
        const failed = (code: string) => toolFailureText({code, status: "error"});
        expect(failed("pack-missing")).toBeUndefined();
        expect(failed("toString")).toBeUndefined();
        // 用户自己拒绝的不另写一句，状态说明已经写了。
        expect(toolFailureText({code: "user-denied", status: "denied"})).toBeUndefined();
        expect(failed("not-found")).toMatchObject({key: "toolFailures.not-found"});
    });

    it("结果未知时要用户先核对，不按码说成已取消；没有执行的才是已取消", () => {
        for (const code of ["aborted", "interrupted", "brand-new"]) expect(toolFailureText({code, status: "unknown"})).toMatchObject({key: "toolFailures.unknown-outcome"});
        expect(toolFailureText({code: "aborted", status: "denied"})).toMatchObject({key: "toolFailures.cancelled"});
    });

    it("文件工具含义固定的码都有一句", () => {
        for (const code of KNOWN_FILE_FAILURES) expect(toolFailureText({code, status: "error"})).toBeDefined();
    });
});
