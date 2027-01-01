/**
 * 行内 AI 的服务（docs/specs/workbench/inline-ai.md 输出 1、2）：真实的服务端与窗口、真实的远程链路，只有模型端口是脚本。
 * 断言作者看得到的：稿怎样流回来、取消、各种失败归成哪一类、没配置时用哪个角色。
 */
import {afterEach, describe, expect, test} from "bun:test";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import type {ModelCallMeta, ModelDelta, ModelPort, ModelRequest, ModelResponse} from "@notnotype/nb-harness/kernel/contracts";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";

import {definitionAt} from "nbook/manifest";
import {modelsKey} from "nbook/plugins/models/shared/contracts";
import type {ModelsService} from "nbook/plugins/models/shared/contracts";
import {descriptor as onboardingDescriptor} from "nbook/plugins/onboarding/plugin";
import {settingsWorld} from "nbook/plugins/settings/testing/world";

import {inlineAiBackendPlugin} from "./backend/plugin";
import {descriptor} from "./plugin";
import {inlineAiKey} from "./shared/contracts";
import type {InlineAiService, InlineRequest} from "./shared/contracts";
import {inlineAiBrowserPlugin} from "./web/plugin";

const cleanups: Array<() => Promise<void>> = [];
afterEach(async () => {
    for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
});

const REQUEST: InlineRequest = {task: "rewrite", instruction: "更克制", places: [{selection: "他只停了两秒。", before: "雨停了。"}], after: "门关上了。", beat: "", beats: ["掏钱买单"], knowing: ["林汐还不知道灯塔是谁点的"], foreshadows: [], previous: "", refine: false};
const USAGE = {input: 1, output: 2, cacheRead: 0, cacheWrite: 0, cost: null, complete: true};

type Script = (request: ModelRequest, signal: AbortSignal, onDelta: (delta: ModelDelta) => void) => Promise<Partial<ModelResponse>>;

async function world(script: Script, bound: readonly string[] = ["fast", "main"]) {
    const requests: ModelRequest[] = [];
    const metas: Array<ModelCallMeta | undefined> = [];
    const roles: string[] = [];
    const port: ModelPort = {resolve: ({role}) => {
        if (role === undefined || !bound.includes(role)) return {ok: false, code: "role-unbound"};
        roles.push(role);
        return {ok: true, info: {id: `p/${role}`, contextWindow: 10_000, maxOutput: 500, capabilities: {vision: false, thinking: false}, efforts: []}, call: async (request, signal, onDelta, meta) => {
            requests.push(request);
            metas.push(meta);
            return {content: [], toolCalls: [], stopReason: "stop", usage: USAGE, model: request.model, ...(await script(request, signal, onDelta))};
        }};
    }};
    // 只用得到 `port()`；服务键在 `nbook.models` 名下，所以这份替身用它的插件 id。
    const models: PluginDefinition = {id: "nbook.models", entries: [defineEntry({id: "server", location: "server", provides: [modelsKey], activate: () => ({services: [provideService(modelsKey, {port: () => port} as unknown as ModelsService)]})})]};
    const root = await createTestTmpRoot("nbook-inline-ai", "service");
    const instance = await settingsWorld(join(root, "world"), [models, definitionAt("server", descriptor, inlineAiBackendPlugin), definitionAt("server", onboardingDescriptor, {id: onboardingDescriptor.id, entries: []})]);
    cleanups.push(async () => {
        for (const result of await instance.close()) expect(result.status).toBe("closed");
    });
    let service: InlineAiService | null = null;
    const page: PluginDefinition = {id: "test.inline-page", entries: [defineEntry({id: "browser", location: "browser", activationEvents: ["onStartup"], dependencies: [{key: inlineAiKey}], activate: (context) => {
        service = context.services.require(inlineAiKey);
        return {};
    }})]};
    await instance.window("w", [definitionAt("browser", descriptor, inlineAiBrowserPlugin), definitionAt("browser", onboardingDescriptor, {id: onboardingDescriptor.id, entries: []}), page], {bound: false});
    return {service: service as unknown as InlineAiService, requests, metas, roles};
}
const text = (value: string): Partial<ModelResponse> => ({content: [{kind: "text", text: value}] as unknown as ModelResponse["content"]});
const never = (): AbortSignal => new AbortController().signal;

describe("写一次", () => {
    test("边写边收到此刻为止的全文，最后交回完整的稿；思考的字不混进来；要求、前后文与勾选的参考都给了模型", async () => {
        const {service, requests} = await world(async (_request, _signal, onDelta) => {
            onDelta({part: "thinking", text: "想一想"});
            onDelta({part: "text", text: "他才停了"});
            onDelta({part: "text", text: "半拍。"});
            return text("他才停了半拍。");
        });
        const seen: string[] = [];
        expect(await service.generate(REQUEST, {signal: never(), onText: (place, value) => seen.push(`${String(place)}:${value}`)})).toEqual({outcome: "text", texts: [{text: "他才停了半拍。", cut: false}]});
        expect(seen).toEqual(["0:他才停了", "0:他才停了半拍。"]);
        const sent = JSON.stringify(requests[0]!.messages);
        for (const part of [REQUEST.instruction, REQUEST.places[0]!.selection, REQUEST.places[0]!.before, REQUEST.after, ...REQUEST.beats, ...REQUEST.knowing]) expect(sent).toContain(part);
        expect(requests[0]!.params.maxTokens).toBe(500);
        expect(requests[0]!.params.cacheRetention).toBe("short");
    });

    test("提示词缓存键按作品与实际解析角色隔离；未绑定作品时不共享全局键", async () => {
        const {service, metas} = await world(async () => text("好。"));
        await service.generate(REQUEST, {signal: never(), onText: () => undefined});
        expect(metas[0]).toBeUndefined();
        await service.generate({...REQUEST, project: "book-alpha"}, {signal: never(), onText: () => undefined});
        await service.generate({...REQUEST, task: "continue", project: "book-alpha"}, {signal: never(), onText: () => undefined});
        await service.generate({...REQUEST, project: "book-beta"}, {signal: never(), onText: () => undefined});
        expect(metas.slice(1)).toEqual([
            {session: "nb:inline:book-alpha:fast"},
            {session: "nb:inline:book-alpha:main"},
            {session: "nb:inline:book-beta:fast"},
        ]);
    });

    test("一句话改几处：合成一次请求，每一处看得到前后；稿按先后一处一处流回来，标签不混进字里，哪怕它被切成几截", async () => {
        const places = [{before: "雨停了。", selection: "他只停了两秒。"}, {before: "没人说话。", selection: "门开了。"}, {before: "灯还亮着。", selection: "她走了。"}];
        const reply = "<edit id=\"1\">\n他停了\n半拍。\n</edit>\n\n<edit id=\"2\">门 < 开了一条缝。</edit>\n<edit id=\"3\">她没有走。</edit>";
        for (const size of [1, 3, 200]) {
            const {service, requests} = await world(async (_request, _signal, onDelta) => {
                for (let at = 0; at < reply.length; at += size) onDelta({part: "text", text: reply.slice(at, at + size)});
                return text(reply);
            });
            const seen: string[][] = [[], [], []];
            const order: number[] = [];
            const result = await service.generate({...REQUEST, places}, {signal: never(), onText: (place, value) => {
                // 每一处只往后长：正文里画出来的字不会收回去。
                expect(value.startsWith(seen[place]!.at(-1) ?? "")).toBe(true);
                seen[place]!.push(value);
                if (order.at(-1) !== place) order.push(place);
            }});
            expect(result).toEqual({outcome: "text", texts: [{text: "他停了\n半拍。", cut: false}, {text: "门 < 开了一条缝。", cut: false}, {text: "她没有走。", cut: false}]});
            expect(seen.map((list) => list.at(-1))).toEqual(["他停了\n半拍。", "门 < 开了一条缝。", "她没有走。"]);
            expect(order).toEqual([0, 1, 2]);
            expect(requests).toHaveLength(1);
            expect(JSON.stringify(requests[0]!.messages)).toContain(JSON.stringify("雨停了。<edit id=\"1\">他只停了两秒。</edit>没人说话。<edit id=\"2\">门开了。</edit>灯还亮着。<edit id=\"3\">她走了。</edit>门关上了。").slice(1, -1));
        }
    });

    test("按批注一起改：各处意见、批注局部标出（focus）与总体要求都发给模型", async () => {
        const places = [
            {before: "雨停了。", selection: "星瑾轻哼一声叫了声“老哥”，转身进了屋。", note: "她只叫哥哥", focus: "老哥"},
            {before: "屋里很暗。", selection: "他看了一眼表。", note: "加个手上的小动作"},
        ];
        const reply = `<edit id="1">星瑾轻哼一声叫了声“哥哥”，转身进了屋。</edit><edit id="2">他抬腕看了一眼表。</edit>`;
        const {service, requests} = await world(async () => text(reply));
        const result = await service.generate({...REQUEST, instruction: "整体口吻克制一点", places}, {signal: never(), onText: () => undefined});
        expect(result).toEqual({outcome: "text", texts: [{text: "星瑾轻哼一声叫了声“哥哥”，转身进了屋。", cut: false}, {text: "他抬腕看了一眼表。", cut: false}]});
        const promptText = JSON.stringify(requests[0]!.messages);
        for (const expected of ["她只叫哥哥", "老哥", "加个手上的小动作", "整体口吻克制一点", "星瑾轻哼一声叫了声“老哥”，转身进了屋。"]) {
            expect(promptText).toContain(expected);
        }
    });

    test("几处里漏了一处、停在半截：写成的照样交回来，漏的是空；一处都认不出来算失败", async () => {
        const places = [{before: "", selection: "甲。"}, {before: "", selection: "乙。"}, {before: "", selection: "丙。"}];
        const run = async (reply: string, stopReason: "stop" | "length") => {
            const {service} = await world(() => Promise.resolve({...text(reply), stopReason}));
            return service.generate({...REQUEST, places}, {signal: never(), onText: () => undefined});
        };
        expect(await run("<edit id=\"1\">甲甲。</edit><edit id=\"3\">丙", "length")).toEqual({outcome: "text", texts: [{text: "甲甲。", cut: false}, null, {text: "丙", cut: true}]});
        expect(await run("<edit id=\"2\"></edit><edit id=\"1\">甲甲。</edit><edit id=\"9\">别处</edit>", "stop")).toEqual({outcome: "text", texts: [{text: "甲甲。", cut: false}, null, null]});
        expect(await run("<edit id='1'>甲甲。</edit><edit id=2>乙乙。</edit>", "stop")).toEqual({outcome: "text", texts: [{text: "甲甲。", cut: false}, {text: "乙乙。", cut: false}, null]});
        expect(await run("我改好了：甲甲。", "stop")).toEqual({outcome: "failed", reason: "provider"});
    });

    test("取消：模型那边的请求跟着停，交回 aborted", async () => {
        let stopped = false;
        const {service, requests} = await world((_request, signal) => new Promise((resolve) => signal.addEventListener("abort", () => {
            stopped = true;
            resolve({stopReason: "aborted"});
        })));
        const controller = new AbortController();
        const running = service.generate(REQUEST, {signal: controller.signal, onText: () => undefined});
        await waitUntil("请求到了模型", () => requests.length === 1);
        controller.abort();
        expect(await running).toEqual({outcome: "aborted"});
        await waitUntil("模型那边停下", () => stopped);
    });

    test("改写先用快的模型，写新稿先用主模型；那个角色没绑就用另一个，都没有才算没配置", async () => {
        const reply: Script = () => Promise.resolve(text("好。"));
        const both = await world(reply);
        await both.service.generate(REQUEST, {signal: never(), onText: () => undefined});
        await both.service.generate({...REQUEST, task: "continue"}, {signal: never(), onText: () => undefined});
        expect(both.roles).toEqual(["fast", "main"]);
        const one = await world(reply, ["main"]);
        expect(await one.service.generate(REQUEST, {signal: never(), onText: () => undefined})).toMatchObject({outcome: "text"});
        const none = await world(reply, []);
        expect(await none.service.generate(REQUEST, {signal: never(), onText: () => undefined})).toEqual({outcome: "failed", reason: "unconfigured"});
    });

    test("失败只交回类别，不带服务商的原文；写到上限算半截；一个字都没有算失败", async () => {
        const failing = async (kind: string) => {
            const {service} = await world(() => Promise.resolve({stopReason: "error", error: {kind, message: "bad key sk-secret"}} as Partial<ModelResponse>));
            return service.generate(REQUEST, {signal: never(), onText: () => undefined});
        };
        expect(await failing("auth")).toEqual({outcome: "failed", reason: "auth"});
        expect(await failing("quota")).toEqual({outcome: "failed", reason: "quota"});
        expect(await failing("context_overflow")).toEqual({outcome: "failed", reason: "provider"});
        const cut = await world(() => Promise.resolve({...text("他才"), stopReason: "length"}));
        expect(await cut.service.generate(REQUEST, {signal: never(), onText: () => undefined})).toEqual({outcome: "text", texts: [{text: "他才", cut: true}]});
        const empty = await world(() => Promise.resolve(text("  \n")));
        expect(await empty.service.generate(REQUEST, {signal: never(), onText: () => undefined})).toEqual({outcome: "failed", reason: "provider"});
    });
});

test("辅助程度缺省是轻量协作；章的参考来源后登记的顶掉前面的，撤下旧的不影响新的", async () => {
    const {service} = await world(() => Promise.resolve({}));
    expect(service.assist.value).toBe("light");
    const [first, second] = [{open: () => null as never}, {open: () => null as never}];
    const drop = service.registerChapterSource(first);
    service.registerChapterSource(second);
    drop();
    expect(service.chapterSource.value).toBe(second);
});
