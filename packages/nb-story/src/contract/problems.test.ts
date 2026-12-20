import {describe, expect, test} from "bun:test";

import {because, detailText, failureBody, failureText, MODEL_FAILURE_TEXT, problem, PROBLEMS, ProblemError, problemMessage, storedFailureText, turnFailureText} from "./problems";

const HAN = /\p{Script=Han}/u;

describe("失败的文字表", () => {
    test("过一次 JSON 之后，用户文字与原来的相同；message 是英文、不含中文", () => {
        const samples = [
            problem("library-empty"),
            problem("book-unspecified", {books: ["fox", "cat"]}),
            problem("paragraph-out-of-chapter", {chapter: 3, paragraph: 90, last: 80}),
            problem("config-invalid", {path: "/c.json", problems: [because("candidates-empty"), "/models Expected array"]}),
            problem("config-write-failed", {path: "/c.json", detail: because("config-locked", {seconds: 5})}),
            problem("bad-reply", {chapter: 2, step: "draft", why: "not-json", saved: null}),
            problem("not-continuable", {id: "c", detail: because("log-digest-mismatch")}),
        ];
        for (const sample of samples) {
            const body = JSON.parse(JSON.stringify(failureBody(sample))) as ReturnType<typeof failureBody>;
            expect(failureText(body)).toBe(failureText(sample));
            expect(failureText(body)).toMatch(HAN);
            expect(body.message).toBe(problemMessage(sample));
            expect(body.message).not.toMatch(HAN);
            expect(body.message).not.toContain("undefined");
        }
    });

    test("英文诊断的模板里没有中文", () => {
        const withHan = Object.entries(PROBLEMS).filter(([, entry]) => HAN.test(entry.en.toString())).map(([id]) => id);
        expect(withHan).toEqual([]);
    });

    test("参数里嵌着的原因跟着外面的语言走", () => {
        const nested = problem("config-write-failed", {path: "/c.json", detail: because("config-locked", {seconds: 5})});
        expect(failureText(nested)).toContain(detailText(because("config-locked", {seconds: 5})));
        expect(problemMessage(nested)).toContain(detailText(because("config-locked", {seconds: 5}), "en"));
    });

    test("问题名不认识、参数对不上或没有问题名：按码取通用文字；码也不认识：中性的一句带上码", () => {
        const general = failureText({code: "book_not_found"});
        expect(failureText({code: "book_not_found", problem: "from-the-future", params: {}})).toBe(general);
        expect(failureText({code: "book_ambiguous", problem: "book-unspecified", params: {}})).toBe(failureText({code: "book_ambiguous"}));
        // 从原型继承来的名字不是问题名，也不是码。
        expect(failureText({code: "book_not_found", problem: "toString"})).toBe(general);
        expect(failureText({code: "constructor"})).toContain("constructor");
        expect(failureText({code: "brand_new"})).toContain("brand_new");
    });

    test("早先存下的失败没有问题名：原样返回存着的文字", () => {
        expect(storedFailureText({code: "model_failed", message: "旧的说明"})).toBe("旧的说明");
        const now = failureBody(problem("model-key-missing", {variable: "KEY"}));
        expect(storedFailureText(now)).toBe(failureText(now));
    });

    test("问答一轮的失败：按归类写说明、原文跟在后面；没有归类的旧记录、认不出的归类照读；没交卷的不带原文", () => {
        const network = turnFailureText({code: "model_failed", kind: "network", message: "fetch failed"});
        expect(network).toContain(MODEL_FAILURE_TEXT.network!);
        expect(network).toContain("fetch failed");
        const general = turnFailureText({message: ""});
        expect(general).not.toBe("");
        for (const old of [{message: "连不上服务"}, {code: "model_failed", kind: "brand-new", message: "连不上服务"}, {code: "model_failed", kind: "toString", message: "连不上服务"}]) {
            expect(turnFailureText(old)).toStartWith(general);
            expect(turnFailureText(old)).toContain("连不上服务");
        }
        expect(turnFailureText({code: "no_answer", message: "The model stopped"})).not.toContain("The model stopped");
    });

    test("ProblemError 带着码、问题名、参数与 cause，message 是英文诊断", () => {
        const cause = new Error("ENOENT");
        const error = new ProblemError(problem("import-unreadable", {file: "/a.json"}), {cause});
        expect(error).toMatchObject({code: "invalid_params", problem: "import-unreadable", params: {file: "/a.json"}, cause});
        expect(error.message).toBe(problemMessage(error));
    });
});
