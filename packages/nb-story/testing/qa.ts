/**
 * 问答引擎测试用的工具：样例书的临时书库、脚本化的模型端口（nb-harness 内核的 `createTestModel`），以及从模型收到的
 * 请求里取工具结果。引擎、服务与命令行的测试都经 `AskInput.models` 注入这里的端口，走真实的内核会话与真实的书库。
 */

import type {ModelPort, ModelRequest} from "@notnotype/nb-harness/kernel/contracts";
import {createTestModel, type Reply, type TestModel} from "@notnotype/nb-harness/kernel/testing";

import type {QaConfig} from "../src/qa/config";
import {askQuestion, prepareQuestion, type AskInput, type PreparedQuestion, type QaOutcome, type QaProgress} from "../src/qa/engine";
import type {TestBook} from "./api";

/** 脚本化模型不发请求，但适配器之外的密钥检查仍会看环境变量：用一个只在测试进程里存在的假值。 */
export const TEST_KEY_ENV = "NBSTORY_QA_TEST_CREDENTIAL";

/** 测试用的配置。作答方式缺省写成结构化：大多数用例测的是 answer 交卷；测 Markdown 的用例另给 `answer`。 */
export function testConfig(qa: QaConfig["qa"] = {}): QaConfig {
    return {providers: {test: {api: "openai-completions", baseUrl: "http://127.0.0.1:9/v1", apiKeyEnv: TEST_KEY_ENV, models: [{id: "scripted"}]}}, models: ["test/scripted"], model: {use: "test/scripted"}, qa: {answer: "structured", ...qa}};
}

/** 一次工具调用：`tool` 写内核里的工具 id（`story.read`），`call` 帮着加前缀。 */
export interface ScriptedCall {
    readonly tool: string;
    readonly args: Record<string, unknown>;
}

/** 问答的工具调用：`call("read", {from})` 是对 `story.read` 的调用。 */
export const call = (name: string, args: Record<string, unknown> = {}): ScriptedCall => ({tool: `story.${name}`, args});

/** 一次 `answer` 交卷的调用；`fields` 盖过缺省的字段。 */
export const answerCall = (fields: Record<string, unknown> = {}): ScriptedCall => call("answer", {conclusion: "结论", conclusionType: "推断", explanation: "说明", evidence: ["38.55"], coverage: "第 38 章", ...fields});

/**
 * 脚本的一步：一次模型回复；调用数组是只有这些工具调用的回复；带“这次请求发出时先做 `before`”的回复用来测运行中删书、
 * 取消这类要在某一次请求当口动手的用例，`before` 完成后才把这次请求交给脚本化模型，所以它可以等条件再放行。
 * 取消用的回复加 `hold: true`：推完增量后停住，直到收到中止（内核的中止是异步生效的，不停住的话回复可能先交回去）。
 */
export type Step = Reply | readonly ScriptedCall[] | {readonly reply: Reply; readonly before: () => void | Promise<void>};

/** 脚本化的模型：`createTestModel` 加按请求序号触发的 `before`。`requests` 与 `script` 与 `TestModel` 相同。 */
export interface ScriptedModel extends TestModel {
    /** 注入 `AskInput.models` 的端口（已带上 `before` 的钩子）。 */
    readonly models: ModelPort;
}

const hooked = (step: Step): step is {readonly reply: Reply; readonly before: () => void | Promise<void>} => typeof step === "object" && !Array.isArray(step) && "before" in step && "reply" in step;
const replyOf = (step: Exclude<Step, {before: unknown}>): Reply => (Array.isArray(step) ? {tools: step as readonly ScriptedCall[]} : (step as Reply));

export function scriptedModel(steps: readonly Step[]): ScriptedModel {
    const model = createTestModel();
    const befores = new Map<number, () => void | Promise<void>>();
    steps.forEach((step, index) => {
        if (hooked(step)) {
            befores.set(index, step.before);
            model.script(step.reply);
        } else model.script(replyOf(step));
    });
    let started = 0;
    const models: ModelPort = {
        resolve(query) {
            const resolved = model.port.resolve(query);
            if (!resolved.ok) return resolved;
            return {
                ...resolved,
                call: async (request, signal, onDelta, meta) => {
                    const index = started;
                    started += 1;
                    await befores.get(index)?.();
                    return resolved.call(request, signal, onDelta, meta);
                },
            };
        },
    };
    return Object.assign(model, {models});
}

export interface ScriptedAsk {
    outcome: QaOutcome;
    model: ScriptedModel;
    progress: QaProgress[];
}

/** 覆盖 `askQuestion` 缺省参数的字段（书库与模型端口由这里给）。 */
export type AskOverrides = Partial<Omit<AskInput, "api" | "models">>;

/** 用脚本化模型问一问。 */
export async function askScripted(book: TestBook, steps: readonly Step[], input: AskOverrides = {}): Promise<ScriptedAsk> {
    process.env[TEST_KEY_ENV] ??= "scripted-model-placeholder";
    const model = scriptedModel(steps);
    const progress: QaProgress[] = [];
    const outcome = await askQuestion({
        api: book.api,
        mode: "graph",
        question: "测试问题",
        config: testConfig(),
        ...input,
        onProgress: event => progress.push(event),
        models: model.models,
    });
    return {outcome, model, progress};
}

/** 只准备一轮（网页问答的第一步），用脚本化模型。 */
export async function prepareScripted(book: TestBook, steps: readonly Step[], input: AskOverrides = {}): Promise<{prepared: PreparedQuestion; model: ScriptedModel}> {
    process.env[TEST_KEY_ENV] ??= "scripted-model-placeholder";
    const model = scriptedModel(steps);
    const prepared = await prepareQuestion({api: book.api, mode: "graph", question: "测试问题", config: testConfig(), ...input, models: model.models});
    return {prepared, model};
}

/** 请求里一条消息的文字（只取文字块）。 */
export function messageText(message: ModelRequest["messages"][number]): string {
    return message.content.map(block => (block.kind === "text" ? block.text : "")).join("");
}

/** 第 `request` 次请求里的系统提示词（各块文字用换行连起来）。 */
export function systemText(model: ScriptedModel, request: number): string {
    return model.requests[request]!.system.map(block => (block.kind === "text" ? block.text : "")).join("\n");
}

/** 第 `request` 次请求里交给模型的工具名（`read`、`answer`……）。 */
export function toolNames(model: ScriptedModel, request: number): string[] {
    return model.requests[request]!.tools.map(tool => tool.providerName ?? tool.id);
}

/** 第 `request` 次请求（从 0 数）里，模型收到的上一批工具结果的文字，按上一条助手消息里的调用先后排。 */
export function toolResults(model: ScriptedModel, request: number): {text: string; isError: boolean}[] {
    const messages = model.requests[request]!.messages;
    const results = new Map<string, {text: string; isError: boolean}>();
    let index = messages.length - 1;
    for (; index >= 0 && messages[index]!.role === "tool"; index -= 1) {
        const message = messages[index]!;
        results.set(message.callId!, {text: messageText(message), isError: message.isError === true});
    }
    const calls = messages[index]!.toolCalls ?? [];
    return calls.map(call => results.get(call.id)!);
}
