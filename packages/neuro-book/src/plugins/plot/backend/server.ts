/**
 * `nbook.plot` 的服务端入口：替项目入口调模型（`shared/model.ts`）。记账 Agent 用 `main` 角色，试读用 `fast`（Spec 说“便宜模型”；用哪个随实现）。
 * 答案经强制调用一个 `answer` 工具交回；项目入口按 schema 校验。拆粗纲的流程也在这里登记进 `nbook.workflow`（`split-flow.ts`）。
 */

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {fail, provideRemote} from "@notnotype/nb-runtime/remote";
import type {RemoteImplementation} from "@notnotype/nb-runtime/remote";
import type {ConsumerIdentity} from "@notnotype/nb-runtime/services";
import {requestEffort} from "@notnotype/nb-harness/kernel/contracts";
import type {CoreSettings, JsonValue, ModelPort, ModelRequest, ModelResponse, ToolDeclaration} from "@notnotype/nb-harness/kernel/contracts";

import {modelFailureLogFields} from "nbook/backend/model-failure-log";

import {TOOLS_POINT} from "nbook/plugins/agent/shared/contracts";
import {CANON_CAUSAL_CHECKS_POINT, ON_CANON_CAUSAL_CHECKS} from "nbook/plugins/canon/shared/contracts";
import type {CanonFailure, CausalChecks} from "nbook/plugins/canon/shared/contracts";
import {modelsKey, NBOOK_MODEL_ROLES} from "nbook/plugins/models/shared/contracts";
import {settingsKey} from "nbook/plugins/settings/shared/contracts";
import {workflowHostKey} from "nbook/plugins/workflow/shared/contracts";
import {projectsKey} from "nbook/shared/projects";

import {descriptor} from "../plugin";
import {PLOT_OBJECT_ACTIVATION, PLOT_OBJECT_CONTRIBUTIONS, plotObjectMethods} from "./agent-plot";
import {ANSWER_SCHEMAS, ZERO_USAGE} from "../shared/checks";
import type {AnswerKind, CheckRole, CheckUsage} from "../shared/checks";
import {plotWorldContract} from "../shared/contracts";
import {plotModelContract} from "../shared/model";
import type {AskOutcome} from "../shared/model";
import {plotSplitContract, plotSplitWorkContract} from "../shared/split";
import {splitSettings} from "../shared/split-settings";
import type {SplitChoices} from "../shared/split-settings";
import {remoteSplit, splitFlow} from "./split-flow";
const ROLES: Readonly<Record<CheckRole, string>> = {ledger: NBOOK_MODEL_ROLES.plot, reader: "fast"};
const TOOL_ID = "plot.answer";
const PROFILE = "nbook.plot.check";
const SETTINGS: CoreSettings = {model: null, effort: null, approvalMode: "ask", readOnly: true};
const ORIGIN = {kind: "fixed", by: "kernel"} as const;

const usageOf = (response: ModelResponse): CheckUsage => ({input: response.usage.input, output: response.usage.output, cacheRead: response.usage.cacheRead, cacheWrite: response.usage.cacheWrite, cost: response.usage.cost});

const failedOutcome = (response: ModelResponse, usage: CheckUsage): AskOutcome => ({
    outcome: "failed",
    kind: response.error?.kind ?? "provider",
    ...(response.error?.status === undefined ? {} : {status: response.error.status}),
    ...(response.error?.code === undefined ? {} : {code: response.error.code}),
    retryable: response.error?.retryable === true,
    ...(response.error?.retryAfterMs === undefined ? {} : {retryAfterMs: response.error.retryAfterMs}),
    usage,
});

const toolOf = (answer: AnswerKind): ToolDeclaration => ({
    id: TOOL_ID,
    description: "交回结构化的答案。",
    parameters: ANSWER_SCHEMAS[answer] as unknown as {readonly [key: string]: JsonValue},
    provider: descriptor.id,
    version: descriptor.version,
    finish: true,
    concurrency: "exclusive",
    strict: false,
    effect: "read",
});

/** 服务端诊断回调：后台模型调用失败时记录 HTTP 状态码、错误码与脱敏摘要。 */
export type PlotModelReport = (event: string, message: string, data: Readonly<Record<string, unknown>>) => void;

/** 提供方的实现（测试与真实模型的用例直接调它，不起插件宿主）。 */
export function plotModelImplementation(port: ModelPort | null, consumer: Pick<ConsumerIdentity, "plugin">, report?: PlotModelReport) {
    const resolve = (role: CheckRole) => {
        if (port === null) return {ok: false as const, code: "no-model"};
        return port.resolve({settings: SETTINGS, purpose: "background", profile: PROFILE, role: ROLES[role]});
    };
    return {
        methods: {
            available: () => {
                // 它是个通用的模型网关，只给本插件的项目入口（consumer.plugin 由内核填写，经路由的不可伪造）。
                if (consumer.plugin !== descriptor.id) return fail("wrong-caller");
                const problem = (["ledger", "reader"] as const).map(resolve).find((resolution) => !resolution.ok);
                return {ok: true as const, value: {problem: problem === undefined ? null : (problem as {code: string}).code}};
            },
            ask: async (input: {project: string; role: CheckRole; system: string; user: string; answer: AnswerKind; maxTokens: number}, context: {signal: AbortSignal}) => {
                if (consumer.plugin !== descriptor.id) return fail("wrong-caller");
                const resolution = resolve(input.role);
                if (!resolution.ok) return {ok: true as const, value: {outcome: "failed", kind: resolution.code, retryable: false, usage: ZERO_USAGE} satisfies AskOutcome};
                const tool = toolOf(input.answer);
                const limit = resolution.info.maxOutput ?? Number.POSITIVE_INFINITY;
                const reasoning = requestEffort(null, resolution);
                const request: ModelRequest = {
                    purpose: "background",
                    model: resolution.info.id,
                    ...(reasoning.effort === undefined ? {} : {effort: reasoning.effort}),
                    params: {
                        maxTokens: Math.min(input.maxTokens, limit),
                        cacheRetention: "short",
                        ...(reasoning.disableReasoning === true ? {disableReasoning: true} : {}),
                    },
                    headers: {},
                    system: [{kind: "text", text: input.system, origin: ORIGIN}],
                    messages: [{role: "user", content: [{kind: "text", text: input.user, origin: ORIGIN}]}],
                    tools: [tool],
                    toolChoice: {tool: TOOL_ID},
                };
                const cacheRole = input.role === "reader" ? "blind-reader" : "ledger";
                const response = await resolution.call(request, context.signal, () => undefined, {session: `nb:plot:${input.project}:${cacheRole}`});
                if (response.stopReason === "error") {
                    report?.("plot.model.failed", "Background plot model request failed", {
                        project: input.project,
                        role: input.role,
                        resolvedRole: resolution.role ?? ROLES[input.role],
                        model: response.model || resolution.info.id,
                        answer: input.answer,
                        ...modelFailureLogFields(response.error),
                    });
                }
                const usage = usageOf(response);
                const outcome: AskOutcome =
                    response.stopReason === "aborted" ? {outcome: "aborted", usage}
                    : response.stopReason === "error" ? failedOutcome(response, usage)
                    : response.stopReason === "length" ? {outcome: "length", capped: input.maxTokens >= limit, usage}
                    // 模型没调工具时答案是 null：项目入口按结构不对处理（重试一次）。
                    : {outcome: "answer", answer: response.toolCalls.find((call) => call.tool === TOOL_ID)?.args ?? null, usage};
                return {ok: true as const, value: outcome};
            },
        },
        events: {},
    };
}

/** 工作流插件没装：拆不了，别的照旧。 */
const unavailable = () => ({ok: false as const, code: "refused" as const, detail: {code: "unavailable"}});
const withoutFlows: RemoteImplementation<typeof plotSplitContract> = {methods: {start: unavailable, stop: unavailable, result: unavailable, lines: unavailable, finish: unavailable}, events: {}};

const CAUSAL_CHECKS_ID = `${descriptor.id}.causal-checks`;

export const plotServerPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "server",
        location: "server",
        // 启动就登记流程：重启前没写完的那次拆分，登记方不在时显示“接不上”。
        activationEvents: [...PLOT_OBJECT_ACTIVATION, ON_CANON_CAUSAL_CHECKS, "onStartup"],
        dependencies: [{key: diagnosticsKey}, {key: modelsKey, required: false}, {key: projectsKey, required: false}, {key: workflowHostKey, required: false}, {key: settingsKey, required: false}],
        contributions: [...PLOT_OBJECT_CONTRIBUTIONS, {capability: CANON_CAUSAL_CHECKS_POINT, id: CAUSAL_CHECKS_ID, declaration: {}}],
        remoteProvides: [plotModelContract, plotSplitContract],
        activate: async (context) => {
            const diagnostics = context.services.require(diagnosticsKey);
            const reportModelFailure: PlotModelReport = (event, message, data) => {
                diagnostics.record({level: "warn", event, message, data, source: {plugin: descriptor.id}});
            };
            const [models, projects, workflow, settings] = await Promise.all([context.services.resolve(modelsKey), context.services.resolve(projectsKey), context.services.resolve(workflowHostKey), context.services.resolve(settingsKey)]);
            const port = models.status === "resolved" ? models.instance.port() : null;
            const agentServices = {projects: projects.status === "resolved" ? projects.instance : null, remote: context.remote};
            const causalChecks: CausalChecks = {
                matching: async (kind, scope) => {
                    const result = await context.remote.use(plotWorldContract).at({project: scope.project}).causalCheck({kind, line: scope.line, position: scope.position});
                    if (!result.ok) {
                        if (result.code === "plot" && typeof result.detail === "object" && result.detail !== null && "code" in result.detail) {
                            return result.detail as CanonFailure;
                        }
                        return {code: result.code, ...(result.detail === undefined ? {} : {detail: result.detail})};
                    }
                    return new Set(result.value as readonly string[]);
                },
            };
            const flows = workflow.status === "resolved" ? workflow.instance : null;
            const choices = (): SplitChoices => {
                if (settings.status !== "resolved") return {extra: ""};
                const {"split.extra": extra} = splitSettings.settings;
                return {extra: settings.instance.get(extra)};
            };
            const work = (project: string) => context.remote.use(plotSplitWorkContract).at({project});
            if (flows !== null) {
                const release = flows.register(splitFlow({prompt: (project, input) => work(project).prompt(input), check: (project, input) => work(project).check(input)}, choices));
                context.signal.addEventListener("abort", release, {once: true});
            }
            return {
                remote: [
                    provideRemote(plotModelContract, (consumer) => plotModelImplementation(port, consumer, reportModelFailure)),
                    provideRemote(plotSplitContract, () => (flows === null ? withoutFlows : remoteSplit(flows, port, choices))),
                ],
                contributions: {
                    [TOOLS_POINT]: plotObjectMethods(agentServices),
                    [CANON_CAUSAL_CHECKS_POINT]: {[CAUSAL_CHECKS_ID]: causalChecks},
                },
            };
        },
    })],
};
