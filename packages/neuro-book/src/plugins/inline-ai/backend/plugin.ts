/**
 * `nbook.inline-ai` 的服务端入口：替窗口调一次模型，边写边推。改写用 `fast` 角色（等得起的时间短），写新稿用 `main`（文笔要紧）；那个
 * 角色没绑时退到另一个，两个都用不了才算没配置。失败只交回类别：服务商的原文可能带着密钥与地址。
 */

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {eventSource, provideRemote} from "@notnotype/nb-runtime/remote";
import type {CoreSettings, ModelPort, ModelRequest, ModelResponse} from "@notnotype/nb-harness/kernel/contracts";

import {modelsKey} from "nbook/plugins/models/shared/contracts";

import {descriptor} from "../plugin";
import {inlineAiContract} from "../shared/contracts";
import type {InlineFailure, InlineRequest, InlineResult} from "../shared/contracts";
import {inlinePrompt, readPlaces} from "./prompt";

const SETTINGS: CoreSettings = {model: null, effort: null, approvalMode: "ask", readOnly: true};
const ORIGIN = {kind: "fixed", by: "kernel"} as const;
/** 思考型模型的思考也算在里面，所以比正文宽很多。 */
const MAX_TOKENS = 8000;

const REASONS: Readonly<Record<string, InlineFailure>> = {auth: "auth", quota: "quota", rate_limit: "rate-limit", network: "network"};

function resolveModel(port: ModelPort, task: InlineRequest["task"]) {
    for (const role of task === "rewrite" ? (["fast", "main"] as const) : (["main", "fast"] as const)) {
        const resolution = port.resolve({settings: SETTINGS, purpose: "background", profile: descriptor.id, role});
        if (resolution.ok) return {resolution, role};
    }
    return null;
}

/** 写一次；`onDelta` 收到第几处、新来的一截与它在那一处里的起点。不抛错。 */
export async function writeInline(port: ModelPort | null, request: InlineRequest, signal: AbortSignal, onDelta: (place: number, at: number, text: string) => void): Promise<InlineResult> {
    const resolved = port === null ? null : resolveModel(port, request.task);
    if (resolved === null) return {outcome: "failed", reason: "unconfigured"};
    const {resolution: model, role} = resolved;
    const prompt = inlinePrompt(request);
    const draft: ModelRequest = {
        purpose: "background",
        model: model.info.id,
        params: {maxTokens: Math.min(MAX_TOKENS, model.info.maxOutput ?? MAX_TOKENS), cacheRetention: "short"},
        headers: {},
        system: [{kind: "text", text: prompt.system, origin: ORIGIN}],
        messages: [{role: "user", content: [{kind: "text", text: prompt.user, origin: ORIGIN}]}],
        tools: [],
    };
    const meta = request.project === undefined ? undefined : {session: `nb:inline:${request.project}:${role}`};
    const many = request.places.length > 1;
    const sent = request.places.map(() => 0);
    let raw = "";
    const give = (place: number, text: string): void => {
        const from = sent[place]!;
        if (text.length <= from) return;
        sent[place] = text.length;
        onDelta(place, from, text.slice(from));
    };
    const response: ModelResponse = await model.call(draft, signal, (delta) => {
        if (delta.part !== "text" || delta.text === "") return;
        raw += delta.text;
        if (many) readPlaces(raw, request.places.length).forEach((place, at) => give(at, place?.text ?? ""));
        else give(0, raw);
    }, meta);
    if (signal.aborted || response.stopReason === "aborted") return {outcome: "aborted"};
    if (response.stopReason === "error") return {outcome: "failed", reason: REASONS[response.error?.kind ?? ""] ?? "provider"};
    const text = response.content.map((block) => (block.kind === "text" ? block.text : "")).join("");
    const cut = response.stopReason === "length";
    const texts = many ? readPlaces(text, request.places.length).map((place) => (place === null ? null : {text: place.text, cut: cut && !place.closed})) : [{text, cut}];
    // 空着的一处当没写：删掉整段由作者自己来，多半是模型漏了。
    const written = texts.map((item) => (item === null || item.text.trim() === "" ? null : item));
    return written.every((item) => item === null) ? {outcome: "failed", reason: "provider"} : {outcome: "text", texts: written};
}

export const inlineAiBackendPlugin: PluginDefinition = {
    id: descriptor.id,
    entries: [defineEntry({
        id: "server",
        location: "server",
        // 诊断不在这里用到，但所有服务端入口都排在它之后（宿主启动顺序的约定）。
        dependencies: [{key: diagnosticsKey}, {key: modelsKey, required: false}],
        remoteProvides: [inlineAiContract],
        activate: async (context) => {
            const models = await context.services.resolve(modelsKey);
            return {
                // 事件按调用方各一份：一个窗口收不到另一个窗口正在写的稿。
                remote: [provideRemote(inlineAiContract, () => {
                    const delta = eventSource<{id: string; place: number; at: number; text: string}, {id: string}>({match: (filter, payload) => filter.id === payload.id});
                    return {
                        methods: {
                            generate: async ({id, request}, {signal}) => ({ok: true, value: await writeInline(models.status === "resolved" ? models.instance.port() : null, request, signal, (place, at, text) => delta.emit({id, place, at, text}))}),
                        },
                        events: {delta},
                    };
                })],
            };
        },
    })],
};
