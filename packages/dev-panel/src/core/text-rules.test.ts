import {describe, expect, test} from "bun:test";
import {NbdevError} from "./errors.js";
import {assertPlainText, controlCharProblem, titleProblem} from "./text-rules.js";

describe("写进记录的文字", () => {
    test("单行与多行各自允许的字符；不合规给出码，控制字符带上是哪一个", () => {
        expect([controlCharProblem("a\tb", false), controlCharProblem("a\nb\t", true)]).toEqual([null, null]);
        expect([controlCharProblem("a\nb", false), controlCharProblem("a\rb", false)]).toEqual([{code: "multiple_lines"}, {code: "multiple_lines"}]);
        expect(controlCharProblem("a\u0000", true)).toEqual({code: "control_char", params: {character: "U+0000"}});
        expect(controlCharProblem("a\r\n", true)).toEqual({code: "control_char", params: {character: "U+000D"}});
    });

    test("标题不能只有空白", () => {
        expect([titleProblem("  "), titleProblem(" 标题 ")]).toEqual([{code: "empty"}, null]);
    });

    test("拒绝时 details.reason 是同一个码：单行字段里的换行不报成控制字符", () => {
        const reasonOf = (text: string, multiline: boolean) => {
            try {
                assertPlainText(text, "note", multiline);
            } catch (error) {
                return error instanceof NbdevError ? [error.code, error.details] : error;
            }
            return null;
        };
        expect(reasonOf("a\nb", false)).toEqual(["invalid_text", {field: "note", reason: "multiple_lines"}]);
        expect(reasonOf("a\u0007", true)).toEqual(["invalid_text", {field: "note", reason: "control_char"}]);
    });
});
