/**
 * 检查结果的文字（`checkReport`，runtime.projects 输出 27）：在线的工具与命令行离线共用这一份，所以首行的摘要在两边一样。
 * 纯函数，直接用真实的结果对象。
 */

import {describe, expect, test} from "bun:test";

import {checkReport} from "./check";
import type {CheckResult} from "./check";

const done = (...severities: Array<"error" | "warning" | "info">): CheckResult => ({
    id: "t.done",
    title: "已查",
    status: "done",
    issues: severities.map((severity, at) => ({code: `c${String(at)}`, path: `p${String(at)}`, severity, message: "m", fixable: false})),
});
const failedCheck: CheckResult = {id: "t.failed", title: "坏的", status: "failed", reason: "boom"};

describe("checkReport 的首行摘要", () => {
    test("没有问题、没有失败的检查：没有发现问题", () => {
        expect(checkReport("X", [done()]).text.split("\n")[0]).toBe("作品 X 的检查：没有发现问题。");
    });

    test("只有一项检查没跑成、没有问题：首行说明没跑成，不是空句子", () => {
        const report = checkReport("X", [done(), failedCheck]);
        expect(report.text.split("\n")[0]).toBe("作品 X 的检查：1 项检查没跑成。");
        expect(report.failed).toBe(true);
    });

    test("有问题又有没跑成的检查：问题计数与没跑成用顿号连在一起", () => {
        expect(checkReport("X", [done("error", "warning"), failedCheck]).text.split("\n")[0]).toBe("作品 X 的检查：1 项错误、1 项警告、1 项检查没跑成。");
    });
});
