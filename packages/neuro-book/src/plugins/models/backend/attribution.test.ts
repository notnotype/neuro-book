/**
 * 发往 OpenRouter 的应用归属请求头（docs/specs/models/service.md 输出 27）：地址的主机判断与头的取值是纯函数，直接测；
 * 头能否真的整理到位，要经 pi-ai 自己对 OpenRouter 模板加头的真实路径：真实的 `buildResolution`（OpenRouter 模板、跟随目录）、
 * 本机假端点实收的头。请求在最内层的发送里改道到假端点，所以核对地址、选路、整理请求头这些在它之前的步骤都照产品里的样子走。
 */

import {afterAll, beforeAll, describe, expect, it} from "bun:test";

import {buildResolution} from "@notnotype/nb-harness/models";
import {startFakeOpenAiEndpoint} from "@notnotype/nb-models/testing";
import type {FakeOpenAiEndpoint} from "@notnotype/nb-models/testing";

import {modelsSettings} from "../shared/settings";
import {isOpenRouterHost, openRouterHeaderAdjuster} from "./attribution";

const VERSION = "9.9.9";

describe("地址的主机判断", () => {
    it("openrouter.ai、子域名、大小写不同、完整域名写法（末尾的点）都算", () => {
        for (const address of ["https://openrouter.ai/api/v1", "https://OpenRouter.ai/api/v1", "https://eu.openrouter.ai/api/v1", "https://openrouter.ai:443/api/v1", "https://openrouter.ai./api/v1", "https://eu.openrouter.ai./api/v1"]) {
            expect(isOpenRouterHost(new URL(address).hostname)).toBe(true);
        }
    });

    it("别的主机不算：中转站、名字里带 openrouter.ai 的别家、本机", () => {
        for (const address of ["https://api.openai.com/v1", "https://relay.example.com/openrouter.ai/api/v1", "https://notopenrouter.ai/v1", "https://openrouter.ai.evil.example/v1", "http://127.0.0.1:8080/v1"]) {
            expect(isOpenRouterHost(new URL(address).hostname)).toBe(false);
        }
    });

    it("整理钩子只动 OpenRouter 的请求：别的地址的请求头原样，开关开也一样", () => {
        const adjust = openRouterHeaderAdjuster(() => true, VERSION);
        const headers = new Headers({"User-Agent": "omp/1", "X-OpenRouter-Cache": "true"});
        adjust(new URL("https://relay.example.com/api/v1/responses"), headers, {});
        expect(Object.fromEntries(headers)).toEqual({"user-agent": "omp/1", "x-openrouter-cache": "true"});
        adjust(new URL("https://openrouter.ai./api/v1/responses"), headers, {});
        expect(headers.get("http-referer")).toBe("https://neurobook.net");
    });

    it("开关缺省开", () => {
        expect(modelsSettings.settings.openRouterAttribution.declaration.default).toBe(true);
    });
});

describe("经 pi-ai 的 OpenRouter 路径整理请求头", () => {
    let fake: FakeOpenAiEndpoint;
    beforeAll(() => {
        fake = startFakeOpenAiEndpoint();
    });
    afterAll(async () => {
        await fake.stop();
    });

    /** 最内层的发送：把发往 OpenRouter 的请求改道到本机假端点，请求头原样带过去。 */
    const send = ((input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => fetch(`${fake.baseUrl}${new URL(input instanceof Request ? input.url : input.toString()).pathname.replace(/^\/api\/v1/u, "")}`, init)) as typeof fetch;

    /** 用 OpenRouter 模板（跟随目录，地址是 `https://openrouter.ai/api/v1`）发一次，交回假端点实收的请求头；响应格式假端点不管，只看收到的头。 */
    async function receivedHeaders(enabled: () => boolean, userHeaders: Record<string, string> = {}): Promise<Readonly<Record<string, string>>> {
        const built = buildResolution({id: "openrouter", template: "openrouter", follows: true, auth: "default", headers: userHeaders}, {id: "openai/gpt-4o-mini"}, {stored: () => "sk-test-key-not-real-0001", env: {}}, {send, adjustHeaders: openRouterHeaderAdjuster(enabled, VERSION)});
        if (!built.ok) throw new Error(`build: ${built.code}`);
        expect(built.baseUrl).toBe("https://openrouter.ai/api/v1");
        const before = fake.seen.length;
        const text = {kind: "text" as const, text: "你好", origin: {kind: "fixed" as const, by: "kernel" as const}};
        await built.resolution.call({purpose: "turn", model: "openrouter/openai/gpt-4o-mini", params: {}, headers: {}, system: [], messages: [{role: "user", content: [text]}], tools: []}, new AbortController().signal, () => undefined);
        const request = fake.seen.slice(before).findLast((item) => !item.path.endsWith("/models"));
        if (request === undefined) throw new Error("假端点没有收到请求");
        return request.headers;
    }

    it("开关开：实收我们的三条与带应用版本的 User-Agent，没有 omp 的归属头与缓存头", async () => {
        const headers = await receivedHeaders(() => true);
        expect(headers["http-referer"]).toBe("https://neurobook.net");
        expect(headers["x-openrouter-title"]).toBe("NeuroBook");
        expect(headers["x-openrouter-categories"]).toBe("creative-writing");
        expect(headers["user-agent"]).toMatch(/^NeuroBook\/9\.9\.9 omp\//u);
        for (const name of ["x-openrouter-cache", "x-openrouter-cache-ttl", "x-title", "x-openrouter-app-visibility"]) expect(headers[name]).toBeUndefined();
        expect(JSON.stringify(headers)).not.toContain("omp.sh");
    });

    it("开关关：没有任何归属头与缓存头，User-Agent 保持 pi-ai 的原值", async () => {
        const headers = await receivedHeaders(() => false);
        for (const name of ["http-referer", "x-openrouter-title", "x-openrouter-categories", "x-title", "x-openrouter-cache", "x-openrouter-cache-ttl", "x-openrouter-app-visibility"]) expect(headers[name]).toBeUndefined();
        expect(headers["user-agent"]).toMatch(/^omp\//u);
    });

    it("每次请求现读开关：同一份解析里开关拨了，下一次请求跟着变", async () => {
        let enabled = true;
        const adjust = openRouterHeaderAdjuster(() => enabled, VERSION);
        const built = buildResolution({id: "openrouter", template: "openrouter", follows: true, auth: "default"}, {id: "openai/gpt-4o-mini"}, {stored: () => "sk-test-key-not-real-0001", env: {}}, {send, adjustHeaders: adjust});
        if (!built.ok) throw new Error(`build: ${built.code}`);
        const text = {kind: "text" as const, text: "你好", origin: {kind: "fixed" as const, by: "kernel" as const}};
        const once = async () => {
            const before = fake.seen.length;
            await built.resolution.call({purpose: "turn", model: "openrouter/openai/gpt-4o-mini", params: {}, headers: {}, system: [], messages: [{role: "user", content: [text]}], tools: []}, new AbortController().signal, () => undefined);
            return fake.seen.slice(before).findLast((item) => !item.path.endsWith("/models"))!.headers;
        };
        expect((await once())["http-referer"]).toBe("https://neurobook.net");
        enabled = false;
        expect((await once())["http-referer"]).toBeUndefined();
    });

    for (const enabled of [true, false]) {
        it(`用户配了同名头（小写，开关${enabled ? "开" : "关"}）：实收的只有用户的值，不与 pi-ai 的拼在一起；用户配的缓存头照发`, async () => {
            const headers = await receivedHeaders(() => enabled, {"http-referer": "https://mine.example", "x-openrouter-title": "My App", "x-openrouter-categories": "roleplay", "user-agent": "my-agent/1", "x-openrouter-cache": "false"});
            expect(headers["http-referer"]).toBe("https://mine.example");
            expect(headers["x-openrouter-title"]).toBe("My App");
            expect(headers["x-openrouter-categories"]).toBe("roleplay");
            expect(headers["user-agent"]).toBe("my-agent/1");
            expect(headers["x-openrouter-cache"]).toBe("false");
            // 只配了缓存头的一条：另一条（TTL）用户没配，照样去掉。
            expect(headers["x-openrouter-cache-ttl"]).toBeUndefined();
        });
    }
});
