/** 保存失败的分类与文字（docs/specs/workbench/editor.md 输出 14）：每个码两种语言都有一句，拒绝、失败、结果未知分得清。 */

import {describe, expect, it} from "bun:test";

import {REMOTE_FAILURE_CODES} from "@notnotype/nb-runtime/remote";

import {FILES_FAILURES} from "nbook/plugins/files/shared/failures";

import {editorText} from "./shared/text";
import {editorTestText} from "./testing/text";
import {failureLine, openFailureText, saveFailureText, saveOutcomeOf, saveProblemLine} from "./web/documents/save-outcome";

const REFUSED = ["closed", "unresolved", "unrepresentable", "conflict", "ended", "not-ready", "exists"];

describe("保存失败", () => {
    it("每个码两种语言都有文字，文字里没有码；不认识的码附上码", () => {
        for (const locale of ["zh-CN", "en-US"] as const) {
            const port = editorTestText(locale);
            for (const code of [...REFUSED, "not-written", ...FILES_FAILURES, ...REMOTE_FAILURE_CODES]) {
                expect(port.t(saveFailureText(code))).not.toBe("");
                // 单个词的码（conflict、closed）本来就是英文句子里的词，只查带连字符的。
                if (code.includes("-")) expect(port.t(saveFailureText(code))).not.toContain(code);
            }
            // 打开只会得到文件服务与路由的码，另加订阅已结束。
            for (const code of ["ended", ...FILES_FAILURES, ...REMOTE_FAILURE_CODES]) {
                expect(port.t(openFailureText(code))).not.toBe("");
                if (code.includes("-")) expect(port.t(openFailureText(code))).not.toContain(code);
            }
            expect(port.t(saveFailureText("something-new"))).toContain("something-new");
        }
    });

    it("只有 unknown-outcome 是结果未知；保存之前拦下的是拒绝，其余是失败", () => {
        expect(REFUSED.map(saveOutcomeOf)).toEqual(REFUSED.map(() => "refused"));
        expect(saveOutcomeOf("unknown-outcome")).toBe("unknown");
        expect(["not-written", "io-failed", "permission-denied", "timeout", "something-new"].map(saveOutcomeOf)).toEqual(["failed", "failed", "failed", "failed", "failed"]);
    });

    it("列表里的一行：没有确认的另有一句，不写成保存失败", () => {
        const port = editorTestText("zh-CN");
        expect(saveProblemLine(port, "a.md", "unknown-outcome")).toBe(port.t(editorText("status.unconfirmed", {path: "a.md"})));
        expect(saveProblemLine(port, "a.md", "permission-denied")).toBe(port.t(editorText("status.failed", {path: "a.md", reason: port.t(saveFailureText("permission-denied"))})));
    });

    it("详情的一行：没有原文时不留尾巴", () => {
        expect(failureLine("project://a.md", {code: "conflict", detail: ""})).toBe("project://a.md: conflict");
        expect(failureLine("project://a.md", {code: "io-failed", detail: "EIO"})).toBe("project://a.md: io-failed: EIO");
    });
});
