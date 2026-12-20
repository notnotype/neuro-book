/**
 * `nbstory config`（docs/specs/story/qa.md 输出 18 到 21）：写、看、改问答配置，并检查它能不能用。由 main.ts 动态导入。
 * 查 OMP 目录（校验候选、看目录服务商的密钥）要加载模型库，所以 `show`、`set`、`unset`、`init` 也会加载它；只有
 * `init` 的交互才加载交互库。
 *
 * 密钥不经过这里：配置里只有存密钥的环境变量名，`show` 与 `test` 只说那个环境变量设没设置。
 */

import {access} from "node:fs/promises";

import {problem, failureText, failureBody, problemMessage} from "../contract/problems";
import {failureOf, printFailure, type CliFailure} from "./failure";
import {defaultConfigPath, defaultIngestFallback, LEGACY_PROVIDER_ID, digestBeforeWrite, ingestModel, loadQaConfig, parseModelRef, qaLimits, readQaConfigShape, personaCheckEnabled, recallModel, saveQaConfig, type ConfigCatalog, type Effort, type QaConfig} from "../qa/config";
import {EFFORTS} from "../contract/config-schema";
import {applyInitAnswers, ConfigEditError, echoable, envNameProblem, setConfigField, unsetConfigField, type InitAnswers} from "../qa/config-edit";
import {QaError} from "../qa/errors";
import {envHas, startupEnv, startupHas, startupKeyReady} from "../platform/startup-env";
import {EXIT_INTERRUPTED, EXIT_QA_FAILED, runInterruptible} from "./ask";
import type {CliIo} from "./main";

interface ConfigOptions {
    params: Record<string, unknown>;
    json: boolean;
}

const USAGE = "用法：nbstory config init | show | set <字段> <值> | unset <字段> | test [--ingest]（都可加 --config <文件>、--json；nbstory config <动作> --help 看动作的用法）";

/** 可以用 --base-url、--model、--api-key-env 三段式写的整组字段（都是 `{baseUrl, id, apiKeyEnv, …}`）。 */
const THREE_PART_FIELDS: ReadonlySet<string> = new Set(["ingest.model", "ingest.recall.model"]);

/**
 * 三段式的结果：已有的这一组字段（价格、上限等）原样保留，三个选项覆盖其中的 baseUrl、id、apiKeyEnv。还没有这一组、
 * 选项又没给齐时返回要报给用户的话。
 */
function mergedModel(config: QaConfig, field: string, params: Record<string, unknown>): Record<string, unknown> | string {
    const current = (field === "ingest.model" ? config.ingest?.model : config.ingest?.recall?.model) as Record<string, unknown> | undefined;
    const merged: Record<string, unknown> = {...current};
    if (params.baseUrl !== undefined) merged.baseUrl = params.baseUrl;
    if (params.model !== undefined) merged.id = params.model;
    if (params.apiKeyEnv !== undefined) merged.apiKeyEnv = params.apiKeyEnv;
    const missing = (["baseUrl", "id", "apiKeyEnv"] as const).filter(key => merged[key] === undefined).map(key => ({baseUrl: "--base-url", id: "--model", apiKeyEnv: "--api-key-env"})[key]);
    return missing.length > 0 ? `${field} 还没有配置，要把 ${missing.join("、")} 一起给上（或者写整段 JSON）` : merged;
}

const THINKING_NOTE = "不写：请求不带推理档，由服务端的默认档决定";

/** 目录查表与目录服务商的密钥状态；加载 OMP，所以按需动态导入。 */
async function catalogTools(): Promise<{catalog: ConfigCatalog; keyReady: (provider: string) => boolean; keyEnvs: (provider: string) => readonly string[]; resolve: typeof import("../qa/harness-model").resolveQaModel}> {
    const [{configCatalog, resolveQaModel}, {listCatalog, providerKeyReady}] = await Promise.all([import("../qa/harness-model"), import("@notnotype/nb-harness")]);
    const envs = new Map(listCatalog().map(provider => [provider.id, provider.keyEnvs]));
    // OMP 说有密钥，启动环境里也得有一个相关变量：OMP 导入时读进来的 .env 不算（adr 0032）。
    return {catalog: configCatalog(), keyReady: provider => providerKeyReady(provider) && startupKeyReady(envs.get(provider) ?? []), keyEnvs: provider => envs.get(provider) ?? [], resolve: resolveQaModel};
}
type CatalogTools = Awaited<ReturnType<typeof catalogTools>>;

/** 用到的服务商（候选里出现的，加上全部自定义服务商）与密钥状态。 */
function providersOf(config: QaConfig, tools: CatalogTools, env: NodeJS.ProcessEnv): {id: string; source: "custom" | "catalog"; keyEnvs: readonly string[]; keySet: boolean; api?: string; baseUrl?: string}[] {
    const ids = [...new Set([...Object.keys(config.providers ?? {}), ...config.models.map(ref => parseModelRef(ref).provider)])];
    return ids.map(id => {
        const custom = config.providers?.[id];
        if (custom !== undefined) return {id, source: "custom", keyEnvs: [custom.apiKeyEnv], keySet: envHas(env, custom.apiKeyEnv), api: custom.api, baseUrl: custom.baseUrl};
        return {id, source: "catalog", keyEnvs: tools.keyEnvs(id), keySet: tools.keyReady(id)};
    });
}

function thinkingText(config: QaConfig, sent: string | undefined): string {
    const written = config.model.thinking;
    if (written === undefined) return `未写（${THINKING_NOTE}）`;
    if (sent === written) return written;
    return sent === undefined ? `${written}（模型不支持推理档，不发）` : `${written}（模型不支持这一档，实际发 ${sent}）`;
}

function describe(path: string, config: QaConfig, tools: CatalogTools, env: NodeJS.ProcessEnv): string {
    const limits = qaLimits(config);
    const resolved = tools.resolve(config);
    // OMP 只在有推理档时组装 Responses 的推理参数，没发推理档就不要思考摘要（qa.md 输出 36）。
    const summary = resolved.resolved.model.api === "openai-responses" && resolved.thinking === undefined ? "；Responses 接口，没有推理档就不要思考摘要" : "";
    return [
        `配置文件：${path}`,
        `默认模型：${config.model.use}（${resolved.resolved.model.api}）`,
        `推理档：${thinkingText(config, resolved.thinking)}${summary}`,
        "候选模型：",
        ...config.models.map(ref => `  ${ref === config.model.use ? "*" : "-"} ${ref}`),
        "服务商：",
        ...providersOf(config, tools, env).map(item => {
            const where = item.source === "custom" ? `自定义，${item.api}，${item.baseUrl}` : "OMP 目录";
            const key = item.keyEnvs.length === 0 ? "不用环境变量" : `密钥环境变量 ${item.keyEnvs.join(" 或 ")}（${item.keySet ? "已设置" : "没有设置"}）`;
            return `  ${item.id}（${where}）：${key}`;
        }),
        `作答方式：${config.qa?.answer === "structured" ? "结构化（answer 工具）" : "Markdown"}`,
        `图当目录最多读 ${limits.maxChapters} 章；全读上限 ${limits.fullReadMaxChars} 字`,
        ingestLine(config, env),
        recallLine(config, env),
        `核对马甲：${personaCheckEnabled(config) ? "开，用抽取模型" : "关"}（ingest.personaCheck.enabled）`,
    ].join("\n");
}

function recallLine(config: QaConfig, env: NodeJS.ProcessEnv): string {
    if (config.ingest?.recall?.enabled !== true) return "挑相关说法：关（ingest.recall.enabled）";
    if (!config.ingest.recall.model) return "挑相关说法：开，用抽取模型";
    const model = recallModel(config)!;
    return [
        `挑相关说法：开，模型 ${model.id}（${model.baseUrl}）`,
        `挑选的密钥环境变量：${model.apiKeyEnv}（${env[model.apiKeyEnv] ? "已设置" : "没有设置"}）`,
        ...(model.price === null ? [] : [`挑选的价格（每百万 token）：输入 ${model.price.input}，输出 ${model.price.output}${model.price.cacheRead === undefined ? "" : `，缓存读取 ${model.price.cacheRead}`}，${model.price.currency}`]),
    ].join("\n");
}

function ingestLine(config: QaConfig, env: NodeJS.ProcessEnv): string {
    if (!config.ingest?.model) {
        const fallback = defaultIngestFallback(config);
        return "code" in fallback ? `抽取模型：${failureText(fallback)}` : "抽取模型：没有单独配置（ingest.model），用问答的默认模型，推理档由抽取按步骤固定";
    }
    const model = ingestModel(config);
    return [
        `抽取模型：${model.id}（${model.baseUrl}）`,
        `抽取的密钥环境变量：${model.apiKeyEnv}（${env[model.apiKeyEnv] ? "已设置" : "没有设置"}）`,
        `抽取的输出上限：${model.maxTokens}`,
        ...(model.price === null ? [] : [`抽取的价格（每百万 token）：输入 ${model.price.input}，输出 ${model.price.output}${model.price.cacheRead === undefined ? "" : `，缓存读取 ${model.price.cacheRead}`}，${model.price.currency}`]),
    ].join("\n");
}

/** 抽取用什么，给 `show --json`：模型与来源，或回落不成立的原因。 */
function ingestData(config: QaConfig, env: NodeJS.ProcessEnv): {source: string; id: string; apiKeySet: boolean} | {unavailable: string} {
    if (!config.ingest?.model) {
        const fallback = defaultIngestFallback(config);
        if ("code" in fallback) return {unavailable: problemMessage(fallback)};
    }
    const model = ingestModel(config);
    return {source: model.source, id: model.id, apiKeySet: envHas(env, model.apiKeyEnv)};
}

export async function configCommand(options: ConfigOptions, io: CliIo): Promise<number> {
    const {params, json} = options;
    const action = params.action as string | undefined;
    const path = typeof params.config === "string" ? params.config : defaultConfigPath();

    const usageError = (message: string): number => {
        io.stderr(`${message}\n${USAGE}`);
        return 2;
    };
    const done = (data: unknown, text: string): number => {
        io.stdout(json ? JSON.stringify({ok: true, data}) : text);
        return 0;
    };
    const fail: Fail = (failure, exit) => {
        printFailure(io, json, failure, failure.code === "qa_unconfigured" ? "用 nbstory config init 写配置，或 nbstory config show 看现在的配置" : undefined);
        return exit;
    };

    const arity: Record<string, number> = {init: 0, show: 0, test: 0, set: 2, unset: 1};
    if (action === undefined || !(action in arity)) return usageError(action === undefined ? "缺少动作" : `没有动作 ${action}`);
    const given = [params.field, params.value].filter(item => item !== undefined).length;
    // 抽取模型的三段式写法：config set ingest.model --base-url … --model … --api-key-env …（不给 JSON 值）。
    const modelFlags = (["baseUrl", "model", "apiKeyEnv"] as const).filter(name => params[name] !== undefined);
    const threePart = action === "set" && given === 1 && modelFlags.length > 0 && typeof params.field === "string" && THREE_PART_FIELDS.has(params.field);
    if (action !== "init" && modelFlags.length > 0 && !threePart) {
        return usageError(action === "set" && given === 2 ? "字段的值和 --base-url、--model、--api-key-env 不能同时给：要么写整段 JSON，要么只写这三个选项" : `--base-url、--model、--api-key-env 只用于 config init，以及 config set ${[...THREE_PART_FIELDS].join(" 或 ")}`);
    }
    if (given !== arity[action] && !threePart) return usageError(`${action} 要 ${arity[action]} 个参数，给了 ${given} 个`);
    if (params.ingest === true && action !== "test") return usageError("--ingest 只用于 config test");

    try {
        switch (action) {
            case "show": {
                const tools = await catalogTools();
                const config = await loadQaConfig(path, tools.catalog);
                const ingest = ingestData(config, startupEnv);
                const recall = config.ingest?.recall?.enabled === true && !("unavailable" in ingest) ? recallModel(config) : null;
                return done(
                    {
                        path, config,
                        model: {use: config.model.use, thinking: tools.resolve(config).thinking ?? null},
                        providers: providersOf(config, tools, startupEnv),
                        ingest,
                        recall: recall === null ? null : {source: recall.source, id: recall.id, apiKeySet: startupHas(recall.apiKeyEnv)},
                    },
                    describe(path, config, tools, startupEnv),
                );
            }
            case "set":
            case "unset": {
                const {catalog} = await catalogTools();
                // 读的时候记下摘要，写的时候核对：中间被网页设置页或另一个命令改过就报 config_conflict，不盖掉它。
                // 读的时候只校验形状：配置坏在字段之间的约束上时，正要用 set 修好它。
                const {config, digest} = await readQaConfigShape(path);
                const field = params.field as string;
                let value = params.value as string | undefined;
                if (threePart) {
                    const merged = mergedModel(config, field, params);
                    if (typeof merged === "string") return usageError(merged);
                    value = JSON.stringify(merged);
                }
                const changed = action === "set" ? setConfigField(config, field, value!, ` ${path} `, catalog) : unsetConfigField(config, field, ` ${path} `, catalog);
                await saveQaConfig(path, changed, {expect: digest, catalog});
                return done({path, config: changed}, action === "set" ? (!threePart && echoable(field) ? `已改 ${field} = ${String(value)}` : `已改 ${field}`) : `已去掉 ${field}`);
            }
            case "init":
                return await init(params, path, io, json, done, usageError);
            case "test":
                return await runInterruptible(io, signal => (params.ingest === true ? testIngest(path, signal, io, json, done, fail) : test(path, signal, io, json, done, fail)));
        }
    } catch (error) {
        if (error instanceof ConfigEditError) return usageError(error.message);
        if (error instanceof QaError) return fail(failureOf(error), 1);
        throw error;
    }
    return 0;
}

/** 模型报的失败：主句说是哪一类，原话在括号里；`--json` 给原话。 */
const modelFailure = (kind: string, detail: string): CliFailure => ({...failureOf(failureBody(problem("model-failed", {kind, detail}))), kind});

type Done = (data: unknown, text: string) => number;
type Fail = (failure: CliFailure, exit: number) => number;

async function exists(path: string): Promise<boolean> {
    return access(path).then(
        () => true,
        () => false,
    );
}

/**
 * 写配置。用目录里的模型（`--model 服务商/模型名`）或自定义地址（`--base-url`、`--model`、`--api-key-env`）；选项给齐
 * 就直接写，缺的在终端里交互问。选的模型加进候选并设为默认。已有配置只在 `--force` 或终端里确认后才改，没给的字段保留。
 */
async function init(params: Record<string, unknown>, path: string, io: CliIo, json: boolean, done: Done, usageError: (message: string) => number): Promise<number> {
    const tools = await catalogTools();
    const present = await exists(path);
    // 交互问完之前别人可能改了文件：写的时候按开始时的样子核对（读不成的坏文件也有摘要，确认覆盖后整份重写）。
    const expect = await digestBeforeWrite(path);
    let existing: QaConfig | null = null;
    if (present) {
        // 文件在但读不成配置（坏了）：确认覆盖后当作没有，整份重写。字段之间的约束不成立的仍以它为底，写回前再校验。
        existing = await readQaConfigShape(path).then(
            read => read.config,
            (error: unknown) => {
                if (error instanceof QaError) return null;
                throw error;
            },
        );
    }
    const flags = {baseUrl: params.baseUrl, model: params.model, apiKeyEnv: params.apiKeyEnv, thinking: params.thinking} as Record<"baseUrl" | "model" | "apiKeyEnv" | "thinking", string | undefined>;
    // 贴了密钥本身的写法在任何校验之前就当用法错误报（不写盘、不回显原文）；整份校验也会拦，但那是另一种失败。
    const pastedKey = flags.apiKeyEnv === undefined ? undefined : envNameProblem(flags.apiKeyEnv);
    if (pastedKey !== undefined) return usageError(`--api-key-env：${pastedKey}`);
    if (flags.thinking !== undefined && !(EFFORTS as readonly string[]).includes(flags.thinking)) return usageError(`--thinking 只能是 ${EFFORTS.join("、")}：${flags.thinking}`);

    // 给了地址或密钥变量是自定义地址；只给 `服务商/模型名` 且服务商在目录里是目录模型。自定义地址没给的地址与密钥变量
    // 沿用已有的自定义服务商 `custom`。
    const custom = flags.baseUrl !== undefined || flags.apiKeyEnv !== undefined || (flags.model !== undefined && !tools.catalog.hasProvider(parseModelRef(flags.model).provider));
    // `x/y` 里的服务商 x 不在内置目录、本次又没给地址和密钥变量：多半是想用自己在别的工具里配好的服务商，不能悄悄沿用
    // 已有的自定义地址把它记成 custom 下的模型名（实现审查第 5 条）。
    const foreignProvider = flags.model !== undefined && flags.baseUrl === undefined && flags.apiKeyEnv === undefined ? parseModelRef(flags.model).provider : "";
    const unknownProvider = foreignProvider !== "" && !tools.catalog.hasProvider(foreignProvider) ? foreignProvider : null;
    const legacy = unknownProvider === null ? existing?.providers?.[LEGACY_PROVIDER_ID] : undefined;
    const filled = {baseUrl: flags.baseUrl ?? legacy?.baseUrl, model: flags.model, apiKeyEnv: flags.apiKeyEnv ?? legacy?.apiKeyEnv};
    const missing = custom ? (["baseUrl", "model", "apiKeyEnv"] as const).filter(name => filled[name] === undefined) : [];
    const answers: InitAnswers | null = flags.model === undefined ? null : custom ? (missing.length > 0 ? null : {kind: "custom", baseUrl: filled.baseUrl!, id: flags.model, apiKeyEnv: filled.apiKeyEnv!}) : {kind: "catalog", ref: flags.model};
    // 要问字段：没有配置而没给齐一个模型，或已有配置而一个字段选项都没给。要确认覆盖：已有文件而没加 --force。两件事
    // 都要问人，只有在终端里（且没加 --json）才能问，否则是用法错误，不挂起等输入。
    const needsInput = existing ? Object.values(flags).every(text => text === undefined) || missing.length > 0 : answers === null;
    const needsConfirm = present && params.force !== true;
    const canPrompt = !json && process.stdin.isTTY === true;

    if (needsConfirm && !canPrompt) return usageError(`已有配置 ${path}：加 --force 覆盖其中给出的字段（没给的保留），或用 nbstory config set 改单个字段`);
    if (needsInput && !canPrompt) {
        const names = {baseUrl: "--base-url", model: "--model", apiKeyEnv: "--api-key-env"} as const;
        const wanted = unknownProvider !== null ? `内置目录里没有服务商 ${unknownProvider}（nbstory 只认内置目录，不读其他工具的配置文件）；自己的服务商要给 --base-url <地址>、--model <模型名>、--api-key-env <环境变量名>` : missing.length > 0 ? `自定义地址缺少 ${missing.map(name => names[name]).join("、")}` : existing ? "至少给一个字段选项（--model、--base-url、--api-key-env、--thinking）" : "缺少 --model（目录里的 服务商/模型名，或者自定义地址另给 --base-url 与 --api-key-env）";
        return usageError(`${wanted}${json ? "" : "；在终端里运行可以交互填写"}`);
    }
    const cancelled = (): number => {
        io.stderr("已取消，没有写配置");
        return EXIT_INTERRUPTED;
    };

    let config: QaConfig;
    if (needsInput) {
        const {initInteractively} = await import("./config-init");
        const answered = await initInteractively({path, confirmOverwrite: needsConfirm, existing, flags, catalog: tools.catalog});
        if (answered === null) return cancelled();
        config = answered;
    } else {
        // 先按选项算出新配置：写法不对在确认覆盖之前就报。
        config = applyInitAnswers(existing, answers, flags.thinking as Effort | undefined, ` ${path} `, tools.catalog);
        if (needsConfirm) {
            const {confirmOverwrite} = await import("./config-init");
            if (!(await confirmOverwrite(path))) return cancelled();
        }
    }
    await saveQaConfig(path, config, {expect, catalog: tools.catalog});
    const missingKey = providersOf(config, tools, startupEnv).find(item => item.id === parseModelRef(config.model.use).provider && item.keyEnvs.length > 0 && !item.keySet);
    const warning = missingKey === undefined ? "" : `\n· 环境变量 ${missingKey.keyEnvs.join(" 或 ")} 现在没有设置，问答前要先设置它`;
    return done({path, config}, `已写 ${path}${warning}\n下一步：nbstory config test 检查能不能用`);
}

/** 向配置的模型发一个最小请求（见 qa/probe.ts）。失败的归类同 `ask`：退出码 4，取消 130。 */
async function test(path: string, signal: AbortSignal, io: CliIo, json: boolean, done: Done, fail: Fail): Promise<number> {
    const {catalog, resolve} = await catalogTools();
    const config = await loadQaConfig(path, catalog);
    const sent = resolve(config).thinking;
    const {probeModel} = await import("../qa/probe");
    let result: Awaited<ReturnType<typeof probeModel>>;
    try {
        result = await probeModel(config, {signal, keyEnv: startupEnv});
    } catch (error) {
        return fail(modelFailure("local", error instanceof Error ? error.message : String(error)), EXIT_QA_FAILED);
    }
    if (result.ok) {
        const seconds = (result.ms / 1000).toFixed(1);
        const text = [
            `通过：${config.model.use} 正常回话（${seconds} 秒，输入 ${result.usage.input}、输出 ${result.usage.output} token）`,
            `推理档：${thinkingText(config, sent)}。这里只说明发了什么档，一个小请求证明不了服务端是否按这个档思考`,
        ].join("\n");
        return done({path, model: config.model.use, thinking: sent ?? null, ms: result.ms, usage: result.usage}, text);
    }
    io.stderr(`· ${config.model.use}`);
    if (result.reason === "aborted") return fail({code: "cancelled", text: "已取消", message: "Cancelled"}, EXIT_INTERRUPTED);
    if (result.reason === "not_finished") return fail({...failureOf(failureBody(problem("model-not-finished", {reason: result.stopReason}))), kind: "local"}, EXIT_QA_FAILED);
    return fail(modelFailure(result.error.kind, result.error.message), EXIT_QA_FAILED);
}

/**
 * 用抽取实际用的模型，按抽取固定的两档各发一个最小请求（docs/specs/story/qa.md 输出 23），走抽取同一条传输路径
 * （ingest/model.ts），所以通过就说明抽取发得出去。挑选相关说法开着时，再用挑选的模型发一个 `minimal` 的。每档只试
 * 一次，不按抽取的延迟表等着重发；网关严格转发推理档时，抽取自己的降档（ingest/model.ts）照常生效，结果里写明改发了哪一档。
 */
async function testIngest(path: string, signal: AbortSignal, io: CliIo, json: boolean, done: Done, fail: Fail): Promise<number> {
    const config = await loadQaConfig(path);
    const model = ingestModel(config);
    const recall = recallModel(config);
    const {callModel, ModelAborted, ModelError} = await import("../ingest/model");
    const endpointOf = (choice: {baseUrl: string; id: string; apiKeyEnv: string; maxTokens: number}) => ({baseUrl: choice.baseUrl, model: choice.id, apiKey: startupEnv[choice.apiKeyEnv] ?? "", maxTokens: choice.maxTokens, apiKeyEnv: choice.apiKeyEnv});
    type Trial = {effort: "minimal" | "medium"; for: "ingest" | "recall"};
    type Result = Trial & ({ok: true; ms: number; usage: {input: number; output: number}; effortUsed?: string} | {ok: false; kind: string; message: string; text: string});
    const trials: Trial[] = [{effort: "minimal", for: "ingest"}, {effort: "medium", for: "ingest"}, ...(recall === null ? [] : [{effort: "minimal", for: "recall"} as const])];
    const results: Result[] = [];
    for (const {effort, for: target} of trials) {
        const endpoint = endpointOf(target === "recall" ? recall! : model);
        const started = Date.now();
        let usage = {input: 0, output: 0};
        try {
            const reply = await callModel(endpoint, {
                system: "只回一个 JSON 对象。",
                user: '回 {"ok":true}',
                effort, signal, maxAttempts: 1,
                onAttempt: attempt => (usage = {input: attempt.usage.input, output: attempt.usage.output}),
            });
            results.push({effort, for: target, ok: true, ms: Date.now() - started, usage, ...(reply.effortUsed === undefined ? {} : {effortUsed: reply.effortUsed})});
        } catch (error) {
            if (error instanceof ModelAborted) return fail({code: "cancelled", text: "已取消", message: "Cancelled"}, EXIT_INTERRUPTED);
            if (!(error instanceof ModelError)) throw error;
            results.push({effort, for: target, ok: false, kind: error.kind, message: error.message, text: failureText(error)});
        }
    }
    // 给人看的文字不进 --json 的数据。
    const trialData = (result: Result) => (result.ok ? result : {effort: result.effort, for: result.for, ok: false as const, kind: result.kind, message: result.message});
    const label = (result: Result) => `${result.for === "recall" ? "挑选 " : ""}${result.effort} 档`;
    const lines = results.map(result => (result.ok ? `通过：${label(result)}正常回话（${(result.ms / 1000).toFixed(1)} 秒，输入 ${result.usage.input}、输出 ${result.usage.output} token）${result.effortUsed === undefined ? "" : `；网关不接受 ${result.effort} 档，改发了 ${result.effortUsed} 档`}` : `失败：${label(result)}（${result.kind}）${result.text}`));
    const failed = results.find((result): result is Extract<Result, {ok: false}> => !result.ok);
    const head = [`抽取模型：${model.id}（${model.baseUrl}，取自 ${model.source}）`, ...(recall === null ? [] : [`挑选模型：${recall.id}（${recall.baseUrl}，取自 ${recall.source}）`])].join("\n");
    const data = {path, model: model.id, source: model.source, efforts: results.filter(result => result.for === "ingest").map(trialData), recall: recall === null ? null : {model: recall.id, source: recall.source, efforts: results.filter(result => result.for === "recall").map(trialData)}};
    if (!failed) return done(data, [head, ...lines].join("\n"));
    const text = `${label(failed)}：${failed.text}${failed.kind === "provider" ? "（网关不接受这一档、又没有可改发的推理档时，换模型或换网关）" : ""}`;
    const failure: CliFailure = {code: "model_failed", text, message: `${failed.for === "recall" ? "recall " : ""}${failed.effort}: ${failed.message}`, kind: failed.kind};
    // 失败时两档的结果都要给（qa 输出 23“分别报告”）：JSON 的失败对象另带 data。
    if (json) {
        printFailure(io, json, failure, undefined, data);
        return EXIT_QA_FAILED;
    }
    io.stderr([head, ...lines].join("\n"));
    return fail(failure, EXIT_QA_FAILED);
}
