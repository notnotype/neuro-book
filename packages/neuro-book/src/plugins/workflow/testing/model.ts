/**
 * 脚本化测试模型端口：按队列顺序或 `fallback` 返回结构化工具答案、文本或流式分块增量，并记录每次发出的 `ModelRequest` 与 `ModelCallMeta`。
 * 仅供测试场地使用，不含断言。
 */

import type {
    JsonValue,
    ModelCallMeta,
    ModelDelta,
    ModelErrorKind,
    ModelInfo,
    ModelPort,
    ModelRequest,
    ModelResponse,
    Usage,
} from "@notnotype/nb-harness/kernel/contracts";
import type {ModelsService} from "@notnotype/nb-models/contract";

export type Reply = (
    request: ModelRequest,
    signal: AbortSignal,
    onDelta: (delta: ModelDelta) => void,
    meta?: ModelCallMeta,
) => ModelResponse | Promise<ModelResponse>;

const USAGE: Usage = {input: 100, output: 50, cacheRead: 20, cacheWrite: 0, cost: 0.01, complete: true};

export function replied(value: JsonValue, usage: Partial<Usage> = {}): Reply {
    return (request) => {
        const tool = request.tools[0];
        return {
            content: tool === undefined ? [{kind: "text", text: String(value)}] : [],
            toolCalls: tool === undefined ? [] : [{id: "call-1", tool: tool.id, args: value as {readonly [key: string]: JsonValue}}],
            stopReason: tool === undefined ? "stop" : "tool",
            usage: {...USAGE, ...usage},
            model: request.model,
        };
    };
}

export function streamed(chunks: readonly string[], options: {readonly stopReason?: ModelResponse["stopReason"]; readonly usage?: Partial<Usage>; readonly thinking?: string} = {}): Reply {
    return (request, _signal, onDelta) => {
        if (options.thinking !== undefined) {
            onDelta({part: "thinking", text: options.thinking});
        }
        for (const chunk of chunks) {
            onDelta({part: "text", text: chunk});
        }
        return {
            content: [
                ...(options.thinking === undefined ? [] : [{kind: "thinking" as const, text: options.thinking}]),
                {kind: "text", text: chunks.join("")},
            ],
            toolCalls: [],
            stopReason: options.stopReason ?? "stop",
            usage: {...USAGE, ...options.usage},
            model: request.model,
        };
    };
}

export function failed(
    kind: ModelErrorKind,
    options: {
        readonly retryable?: boolean;
        readonly retryAfterMs?: number;
        readonly message?: string;
        readonly usage?: Partial<Usage>;
    } = {},
): Reply {
    return (request) => ({
        content: [],
        toolCalls: [],
        stopReason: "error",
        usage: {...USAGE, ...options.usage},
        model: request.model,
        error: {
            kind,
            message: options.message ?? `${kind} failed`,
            retryable: options.retryable === true,
            ...(options.retryAfterMs === undefined ? {} : {retryAfterMs: options.retryAfterMs}),
        },
    });
}

export const truncated: Reply = (request) => ({
    content: [{kind: "text", text: "写到半截"}],
    toolCalls: [],
    stopReason: "length",
    usage: USAGE,
    model: request.model,
});

export const hanging: Reply = (request, signal) =>
    new Promise((resolve) => {
        const end = (): void =>
            resolve({
                content: [],
                toolCalls: [],
                stopReason: "aborted",
                usage: {...USAGE, output: 0, cost: 0, complete: false},
                model: request.model,
            });
        if (signal.aborted) end();
        else signal.addEventListener("abort", end, {once: true});
    });

export interface ScriptedModel {
    readonly service: ModelsService;
    readonly requests: ModelRequest[];
    readonly metas: Array<ModelCallMeta | undefined>;
    readonly resolvedRoles: string[];
    boundRoles: Set<string>;
    /** 能直接指名的模型（`<服务商>/<模型>`）。 */
    readonly known: Set<string>;
    infoOverrides: Partial<ModelInfo>;
    queue(...replies: readonly Reply[]): void;
    fallback: Reply;
    unresolved: "no-model" | "no-credentials" | null;
}

export function scriptedModel(): ScriptedModel {
    const queue: Reply[] = [];
    const port: ModelPort = {
        resolve: (query) => {
            if (model.unresolved !== null) return {ok: false, code: model.unresolved};
            const chosen = query.role === undefined ? query.settings.model : null;
            if (chosen !== null && !chosen.startsWith("role:") && !model.known.has(chosen)) return {ok: false, code: "unknown-model"};
            const role = query.role ?? (chosen?.startsWith("role:") === true ? chosen.slice("role:".length) : "main");
            if (!model.boundRoles.has(role)) return {ok: false, code: "role-unbound"};
            model.resolvedRoles.push(role);
            const baseInfo: ModelInfo = {
                id: chosen !== null && model.known.has(chosen) ? chosen : `fake/${role}`,
                contextWindow: 200_000,
                maxOutput: 16_384,
                capabilities: {vision: false, thinking: false},
                efforts: [],
                reasoning: {kind: "levels", levels: ["low", "medium", "high"], off: "disable", unset: "off", verified: true},
                ...model.infoOverrides,
            };
            return {
                ok: true,
                info: baseInfo,
                call: async (request, signal, onDelta, meta) => {
                    model.requests.push(request);
                    model.metas.push(meta);
                    const next = queue.shift() ?? model.fallback;
                    return await next(request, signal, onDelta, meta);
                },
            };
        },
    };

    const model: ScriptedModel = {
        service: {
            port: () => port,
            snapshot: () => {
                throw new Error("the scripted model has no snapshot");
            },
            onChange: () => () => undefined,
        },
        requests: [],
        metas: [],
        resolvedRoles: [],
        boundRoles: new Set(["main", "fast"]),
        known: new Set(),
        infoOverrides: {},
        queue: (...replies) => void queue.push(...replies),
        fallback: replied("draft"),
        unresolved: null,
    };
    return model;
}
