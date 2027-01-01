/** 星璃共创的服务端（docs/specs/writing/book-opening.md 的“星璃共创”）：模型答成什么样，浏览器拿到的都是能直接放进草稿的东西。 */

import {describe, expect, it} from "bun:test";

import type {ModelPort} from "@notnotype/nb-harness/kernel/contracts";

import {cocreateMethods} from "./backend/cocreate";
import type {BookDigest} from "./shared/contracts";

const BOOK: BookDigest = {genre: "仙侠", genes: [], title: "", premise: "", hero: "", foe: "", stakes: "", rules: [], places: [], people: [], locked: []};
const context = {signal: new AbortController().signal};
const inspire = {locale: "zh-CN" as const, genres: [{id: "xianxia", name: "仙侠"}, {id: "wuxia", name: "武侠"}], genes: [], known: [], near: []};

/** 只答一次的模型：`response` 是它的回复，记下收到的请求。 */
function model(response: Record<string, unknown>, extra?: {readonly defaultEffort?: string; readonly info?: Record<string, unknown>}) {
    const requests: Array<{readonly effort?: string; readonly params?: {readonly disableReasoning?: boolean}; readonly toolChoice: unknown}> = [];
    const port = {resolve: () => ({
        ok: true,
        info: {id: "fake/one", ...extra?.info},
        ...(extra?.defaultEffort === undefined ? {} : {defaultEffort: extra.defaultEffort}),
        call: async (request: {readonly effort?: string; readonly params?: {readonly disableReasoning?: boolean}; readonly toolChoice: unknown}) => {
            requests.push(request);
            return {stopReason: "tool-calls", toolCalls: [], ...response};
        },
    })} as unknown as ModelPort;
    return {port, requests};
}
const answer = (args: unknown) => model({toolCalls: [{tool: "book-opening.answer", args}]});

describe("有没有模型", () => {
    it("没有模型服务、或解析不出模型：说得出问题，不抛错", async () => {
        const missing = {resolve: () => ({ok: false, code: "no-default"})} as unknown as ModelPort;
        expect(cocreateMethods(null, () => undefined).available()).toEqual({ok: true, value: {problem: "no-model"}});
        expect(cocreateMethods(missing, () => undefined).available()).toEqual({ok: true, value: {problem: "no-default"}});
        const result = await cocreateMethods(missing, () => undefined).compose({locale: "zh-CN", act: "pact", book: BOOK, say: "", asked: 0}, context);
        expect(result).toMatchObject({ok: false, code: "no-model"});
    });
});

describe("模型的回答", () => {
    it("收成一行、去掉书名号、丢掉空格子", async () => {
        const {port} = answer({echo: " 记下\n了。 ", question: "", pact: {title: "《雨钟》", premise: "一座\n忘记名字的城", hero: "   "}});
        const result = await cocreateMethods(port, () => undefined).compose({locale: "zh-CN", act: "pact", book: BOOK, say: "", asked: 0}, context);
        expect(result).toEqual({ok: true, value: {echo: "记下 了。", question: null, pact: {title: "雨钟", premise: "一座 忘记名字的城"}}});
    });

    it("世界与人物：没有名字的、连着自己的都不要，数量有上限", async () => {
        const rules = Array.from({length: 9}, (_, index) => ({name: `规矩${String(index)}`, text: "不许说谎", cost: ""}));
        const world = await cocreateMethods(answer({echo: "好。", question: null, rules: [{name: "", text: "没名字", cost: ""}, ...rules], places: [{name: "旧港", text: "雾"}]}).port, () => undefined).compose({locale: "zh-CN", act: "world", book: BOOK, say: "", asked: 0}, context);
        if (!world.ok) throw new Error("应当答成");
        expect(world.value.rules).toHaveLength(4);
        expect(world.value.rules![0]!.name).toBe("规矩0");
        const cast = await cocreateMethods(answer({echo: "", question: null, people: [{name: "沈照", role: "修钟人", want: "", secret: ""}], bonds: [{from: "沈照", to: "沈照", label: "自己"}]}).port, () => undefined).compose({locale: "zh-CN", act: "cast", book: BOOK, say: "", asked: 0}, context);
        expect(cast).toMatchObject({ok: true, value: {people: [{name: "沈照"}], bonds: []}});
    });

    it("灵感星：题材不认识时归到第一个给它的题材", async () => {
        const {port} = answer({stars: [{title: "雨钟", seed: "只在雨夜响", genre: "cooking"}, {title: "", seed: "没名字", genre: "wuxia"}]});
        expect(await cocreateMethods(port, () => undefined).inspire(inspire, context)).toEqual({ok: true, value: {stars: [{title: "雨钟", seed: "只在雨夜响", genre: "xianxia"}]}});
    });

    it("没调工具、答得不成样子、连不上：都是没答成，记一次诊断", async () => {
        for (const [response, kind] of [[{}, "shapeless"], [{stopReason: "error", error: {kind: "network", retryable: true}}, "network"], [{stopReason: "length"}, "length"]] as const) {
            const reported: string[] = [];
            const result = await cocreateMethods(model(response).port, (value) => reported.push(value)).compose({locale: "zh-CN", act: "world", book: BOOK, say: "", asked: 0}, context);
            expect(result).toMatchObject({ok: false, code: "model-failed", detail: {kind, provider: "fake"}});
            expect(reported).toEqual([kind]);
        }
    });

    it("透传角色 defaultEffort，且 HTTP 400 诊断带状态码与脱敏摘要", async () => {
        const {port, requests} = model(
            {toolCalls: [{tool: "book-opening.answer", args: {echo: "好", question: null, pact: {title: "雨钟"}}}]},
            {
                defaultEffort: "high",
                info: {
                    id: "google-ai/gemini-4-neon",
                    reasoning: {kind: "levels", levels: ["low", "medium", "high"], off: "none", unset: "low", verified: true},
                },
            },
        );
        await cocreateMethods(port, () => undefined).compose({locale: "zh-CN", act: "pact", book: BOOK, say: "", asked: 0}, context);
        expect(requests[0]!.effort).toBe("high");

        const details: Array<Readonly<Record<string, unknown>> | undefined> = [];
        const failed = model({
            stopReason: "error",
            error: {kind: "provider", status: 400, message: "400 bad thinkingLevel; x-goog-api-key: AIzaSyLeakAttempt123456"},
        });
        await cocreateMethods(failed.port, (_kind, detail) => details.push(detail)).compose({locale: "zh-CN", act: "pact", book: BOOK, say: "", asked: 0}, context);
        expect(details[0]).toMatchObject({kind: "provider", status: 400, model: "fake/one"});
        expect(String(details[0]?.summary)).toContain("400 bad thinkingLevel");
        expect(JSON.stringify(details[0])).not.toContain("AIzaSyLeakAttempt123456");
    });
});
