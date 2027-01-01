import {describe, expect, test} from "bun:test";

import type {ModelCallMeta, ModelInfo, ModelPort, ModelRequest, ModelResponse} from "@notnotype/nb-harness/kernel/contracts";

import {descriptor} from "../plugin";
import {remoteCheckModels} from "./check-models";
import type {RetryWaiter} from "./check-models";
import {plotModelImplementation} from "./server";

const USAGE = {input: 1, output: 2, cacheRead: 0, cacheWrite: 0, cost: null, complete: true};
const INFO: ModelInfo = {id: "p/m", contextWindow: 1000, maxOutput: 500, capabilities: {vision: false, thinking: false}, efforts: []};
const RESPONSE: ModelResponse = {content: [], toolCalls: [{id: "c", tool: "plot.answer", args: {answer: "no", quotes: []}}], stopReason: "tool", usage: USAGE, model: "p/m"};

/** 记下每次解析与请求的端口。 */
function port(result: Partial<ModelResponse> = {}, refuse?: string, options?: {readonly defaultEffort?: string; readonly info?: ModelInfo}) {
    const roles: (string | undefined)[] = [];
    const requests: ModelRequest[] = [];
    const metas: Array<ModelCallMeta | undefined> = [];
    const value: ModelPort = {resolve: (query) => {
        roles.push(query.role);
        if (refuse !== undefined) return {ok: false, code: refuse as "role-unbound"};
        return {
            ok: true,
            info: options?.info ?? INFO,
            ...(options?.defaultEffort === undefined ? {} : {defaultEffort: options.defaultEffort}),
            ...(query.role === undefined ? {} : {role: query.role}),
            call: (request, _signal, _onDelta, meta) => {
                requests.push(request);
                metas.push(meta);
                return Promise.resolve({...RESPONSE, ...result});
            },
        };
    }};
    return {value, roles, requests, metas};
}
const ASK = {project: "book-1", role: "ledger", system: "系统", user: "问题", answer: "yesNo", maxTokens: 2000} as const;
const context = {signal: new AbortController().signal};
const self = {plugin: descriptor.id};

describe("nbook.plot/model 的提供方", () => {
    test("别的插件调：wrong-caller，不解析、不发请求", async () => {
        const fake = port();
        const other = plotModelImplementation(fake.value, {plugin: "other.plugin"});
        expect(other.methods.available()).toMatchObject({ok: false, code: "wrong-caller"});
        expect(await other.methods.ask(ASK, context)).toMatchObject({ok: false, code: "wrong-caller"});
        expect(fake.roles).toEqual([]);
    });

    test("available 解析两个角色（记账 plot、试读 fast），不发请求；有解析失败给那个码；没有模型服务时 no-model", () => {
        const fake = port();
        expect(plotModelImplementation(fake.value, self).methods.available()).toEqual({ok: true, value: {problem: null}});
        expect(fake.roles).toEqual(["plot", "fast"]);
        expect(fake.requests).toEqual([]);
        expect(plotModelImplementation(port({}, "role-unbound").value, self).methods.available()).toEqual({ok: true, value: {problem: "role-unbound"}});
        expect(plotModelImplementation(null, self).methods.available()).toEqual({ok: true, value: {problem: "no-model"}});
    });

    test("ask：强制调用 answer 工具，输出上限夹到模型上限；试读用 fast；答案是工具的参数，带用量", async () => {
        const fake = port();
        const impl = plotModelImplementation(fake.value, self);
        expect(await impl.methods.ask(ASK, context)).toEqual({ok: true, value: {outcome: "answer", answer: {answer: "no", quotes: []}, usage: {input: 1, output: 2, cacheRead: 0, cacheWrite: 0, cost: null}}});
        const [request] = fake.requests;
        expect(request).toMatchObject({purpose: "background", model: "p/m", params: {maxTokens: 500, cacheRetention: "short"}, toolChoice: {tool: "plot.answer"}});
        expect(request!.tools.map((tool) => tool.id)).toEqual(["plot.answer"]);
        expect(request!.tools[0]!.parameters).toMatchObject({type: "object"});
        await impl.methods.ask({...ASK, role: "reader"}, context);
        await impl.methods.ask({...ASK, project: "book-2", role: "ledger"}, context);
        expect(fake.roles.at(-2)).toBe("fast");
        expect(fake.metas).toEqual([
            {session: "nb:plot:book-1:ledger"},
            {session: "nb:plot:book-1:blind-reader"},
            {session: "nb:plot:book-2:ledger"},
        ]);
    });

    test("ask 的几种结局：错误只传类别，不传文字；撞上输出上限、取消、没调工具各自区分", async () => {
        const outcome = async (result: Partial<ModelResponse>) => (await plotModelImplementation(port(result).value, self).methods.ask(ASK, context) as {value: unknown}).value;
        const failed = await outcome({stopReason: "error", toolCalls: [], error: {kind: "auth", message: "bad key sk-secret"}}) as Record<string, unknown>;
        expect(failed).toMatchObject({outcome: "failed", kind: "auth", retryable: false});
        expect(JSON.stringify(failed)).not.toContain("sk-secret");
        expect(await outcome({stopReason: "length"})).toMatchObject({outcome: "length", capped: true});
        expect(await plotModelImplementation(port({stopReason: "length"}).value, self).methods.ask({...ASK, maxTokens: 100}, context)).toMatchObject({value: {outcome: "length", capped: false}});
        expect(await outcome({stopReason: "aborted", toolCalls: []})).toMatchObject({outcome: "aborted"});
        expect(await outcome({stopReason: "stop", toolCalls: []})).toMatchObject({outcome: "answer", answer: null});
        expect(await plotModelImplementation(port({}, "no-credentials").value, self).methods.ask(ASK, context)).toMatchObject({ok: true, value: {outcome: "failed", kind: "no-credentials", retryable: false}});
    });

    test("ask 透传角色的 defaultEffort（含夹取与 off 关闭思考）", async () => {
        const geminiInfo = {
            id: "google-ai/gemini-4-neon",
            contextWindow: 1_000_000,
            maxOutput: 65_536,
            capabilities: {vision: true, thinking: true},
            efforts: ["low", "medium", "high"],
            reasoning: {kind: "levels" as const, levels: ["low", "medium", "high"], off: "none" as const, unset: "low", verified: true},
        };
        const high = port({}, undefined, {defaultEffort: "high", info: geminiInfo});
        await plotModelImplementation(high.value, self).methods.ask(ASK, context);
        expect(high.requests[0]!.effort).toBe("high");
        expect(high.requests[0]!.params.disableReasoning).toBeUndefined();

        const minimal = port({}, undefined, {defaultEffort: "minimal", info: geminiInfo});
        await plotModelImplementation(minimal.value, self).methods.ask(ASK, context);
        expect(minimal.requests[0]!.effort).toBe("low");

        const disableableInfo = {
            id: "google-ai/gemini-2.5-flash",
            contextWindow: 1_000_000,
            maxOutput: 65_536,
            capabilities: {vision: true, thinking: true},
            efforts: ["minimal", "low", "medium", "high"],
            reasoning: {kind: "levels" as const, levels: ["minimal", "low", "medium", "high"], off: "disable" as const, unset: "off", verified: true},
        };
        const off = port({}, undefined, {defaultEffort: "off", info: disableableInfo});
        await plotModelImplementation(off.value, self).methods.ask(ASK, context);
        expect(off.requests[0]!.effort).toBeUndefined();
        expect(off.requests[0]!.params.disableReasoning).toBe(true);
    });

    test("后台模型返回 HTTP 400 时服务端诊断记下状态码与脱敏摘要，且不泄露凭据", async () => {
        const logs: Array<{readonly event: string; readonly message: string; readonly data: Readonly<Record<string, unknown>>}> = [];
        const fake = port({
            stopReason: "error",
            toolCalls: [],
            model: "google-ai/gemini-4-neon",
            error: {
                kind: "provider",
                status: 400,
                code: "invalid_argument",
                message: "Google API error (400): INVALID_ARGUMENT thinkingLevel MINIMAL unsupported; Authorization: Bearer secret-token-xyz x-goog-api-key: AIzaSyVerySecretKey123456",
            },
        });
        const impl = plotModelImplementation(fake.value, self, (event, message, data) => logs.push({event, message, data}));
        const reply = await impl.methods.ask(ASK, context);
        expect(reply).toMatchObject({ok: true, value: {outcome: "failed", kind: "provider", status: 400, code: "invalid_argument", retryable: false}});
        // 远程通道仍不传错误原文，且日志里无任何敏感凭据。
        expect(JSON.stringify(reply)).not.toContain("secret-token-xyz");
        expect(JSON.stringify(reply)).not.toContain("AIzaSyVerySecretKey123456");

        expect(logs).toHaveLength(1);
        expect(logs[0]!.event).toBe("plot.model.failed");
        expect(logs[0]!.data).toMatchObject({
            project: "book-1",
            role: "ledger",
            resolvedRole: "plot",
            model: "google-ai/gemini-4-neon",
            kind: "provider",
            status: 400,
            code: "invalid_argument",
            retryable: false,
        });
        expect(String(logs[0]!.data.summary)).toContain("thinkingLevel MINIMAL unsupported");
        expect(JSON.stringify(logs[0]!.data)).not.toContain("secret-token-xyz");
        expect(JSON.stringify(logs[0]!.data)).not.toContain("AIzaSyVerySecretKey123456");
    });
});

describe("项目入口怎样对待失败", () => {
    /** 真的提供方接上项目入口，只换掉等待：记下等多久，不真等。 */
    const models = (error: NonNullable<ModelResponse["error"]>, wait?: RetryWaiter) => {
        const waited: number[] = [];
        const implementation = plotModelImplementation(port({stopReason: "error", toolCalls: [], error}).value, self);
        const checks = remoteCheckModels({
            available: () => Promise.resolve(implementation.methods.available()),
            ask: (input: Parameters<typeof implementation.methods.ask>[0], options: {signal: AbortSignal}) => implementation.methods.ask(input, {signal: options.signal}),
        } as never, wait ?? ((ms) => {
            waited.push(ms);
            return Promise.resolve();
        }));
        const ask = () => checks.ask("ledger", {system: "系统", user: "问题", answer: "yesNo", maxTokens: 2000}, context.signal);
        return {ask, waited};
    };

    test("重试与否听模型端口的，不按错误类别猜：同是 provider，一个可重发一个不可，且透传 HTTP 状态码", async () => {
        const again = models({kind: "provider", status: 503, message: "x", retryable: true});
        expect(await again.ask()).toMatchObject({ok: false, failure: "retryable", kind: "provider", status: 503});
        expect(again.waited).toEqual([1000]);
        // 重复循环这类错误：端口判定重发没用。
        const stop = models({kind: "provider", status: 400, code: "thinking-loop", message: "x"});
        expect(await stop.ask()).toMatchObject({ok: false, failure: "fatal", kind: "provider", status: 400});
        expect(stop.waited).toEqual([]);
    });

    test("服务商要求等多久就等多久；太久算失败，不占着名额干等", async () => {
        const asked = models({kind: "rate_limit", message: "x", retryable: true, retryAfterMs: 7000});
        expect(await asked.ask()).toMatchObject({failure: "retryable"});
        expect(asked.waited).toEqual([7000]);
        const tooLong = models({kind: "rate_limit", message: "x", retryable: true, retryAfterMs: 61_000});
        expect(await tooLong.ask()).toMatchObject({failure: "fatal", kind: "rate_limit"});
        expect(tooLong.waited).toEqual([]);
    });

    test("等待中被中止：按取消收口，用量照记", async () => {
        const aborted = models({kind: "network", message: "x", retryable: true}, () => Promise.reject(new Error("aborted")));
        expect(await aborted.ask()).toEqual({ok: false, failure: "cancelled", kind: "network", usage: {input: 1, output: 2, cacheRead: 0, cacheWrite: 0, cost: null}});
    });
});
