/** 扮演发模型请求的唯一出口：不带工具，或只带一个收答案的工具（docs/specs/roleplay/trial.md 输出 16、21）。 */

import {requestEffort} from "@notnotype/nb-harness/kernel/contracts";
import type {JsonValue, ModelRequest, ModelResolution, ModelResponse, ToolDeclaration} from "@notnotype/nb-harness/kernel/contracts";

import {sanitizeErrorSummary} from "nbook/backend/model-failure-log";

import {ROLEPLAY_PLUGIN} from "../shared/contracts";
import type {RoundFailure} from "../shared/contracts";
import type {PromptMessage} from "./prompt";

export type Resolved = Extract<ModelResolution, {ok: true}>;

const ORIGIN = {kind: "fixed", by: "kernel"} as const;
/** 思考型模型的思考也算在里面，给短了会只思考、没有正文。 */
export const REPLY_TOKENS = 16_000;

export interface Call {
    readonly system: string;
    readonly messages: readonly PromptMessage[];
    /**
     * 服务商按它找缓存。主持与记账各用一条，换局、换纪元才换：混用会互相挤掉对方的缓存。模型端口把会话 id 当缓存键发出，所以走
     * `meta.session`；没给请求序号，请求记录器不会把它当成一个会话记下来。
     */
    readonly cacheKey: string;
    readonly signal: AbortSignal;
    readonly onText?: (text: string) => void;
    readonly tool?: ToolDeclaration;
    /** 比缺省更短的输出上限。 */
    readonly maxTokens?: number;
}

export const hostKey = (game: string, epoch: number): string => `nb:rp:host:${game}:${epoch}`;
/** 推演另用一条：它的系统提示词不同，和主持混用会互相挤掉缓存。 */
export const arbiterKey = (game: string): string => `nb:rp:arbiter:${game}`;
export const cardKey = (game: string): string => `nb:rp:card:${game}`;
export const scribeKey = (game: string): string => `nb:rp:scribe:${game}`;

export function callModel(model: Resolved, {system, messages, cacheKey, signal, onText, tool, maxTokens = REPLY_TOKENS}: Call): Promise<ModelResponse> {
    const reasoning = requestEffort(null, model);
    const request: ModelRequest = {
        purpose: "background",
        model: model.info.id,
        ...(reasoning.effort === undefined ? {} : {effort: reasoning.effort}),
        params: {
            maxTokens: Math.min(maxTokens, model.info.maxOutput ?? maxTokens),
            ...(reasoning.disableReasoning === true ? {disableReasoning: true} : {}),
        },
        headers: {},
        system: [{kind: "text", text: system, origin: ORIGIN}],
        messages: messages.map(({role, text}) => ({role, content: [{kind: "text", text, origin: ORIGIN}]})),
        tools: tool === undefined ? [] : [tool],
        ...(tool === undefined ? {} : {toolChoice: {tool: tool.id}}),
    };
    return model.call(request, signal, (delta) => {
        if (delta.part === "text") onText?.(delta.text);
    }, {session: cacheKey});
}

export const answerText = (response: ModelResponse): string => response.content.flatMap((block) => (block.kind === "text" ? [block.text] : [])).join("");

/** 只收答案的工具：不执行任何事。 */
export const answerTool = (id: string, description: string, parameters: object): ToolDeclaration => ({
    id,
    description,
    parameters: parameters as {readonly [key: string]: JsonValue},
    provider: ROLEPLAY_PLUGIN,
    version: "1",
    finish: true,
    concurrency: "exclusive",
    strict: false,
    effect: "read",
});

/** 只交类别与已遮盖过密钥的短说明。 */
export const failureOf = (response: ModelResponse): RoundFailure => ({code: response.stopReason === "aborted" ? "aborted" : (response.error?.kind ?? "provider"), detail: sanitizeErrorSummary(response.error?.message, 300)});
