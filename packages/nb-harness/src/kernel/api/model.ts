/**
 * 与服务商无关的请求与回复、模型端口。适配器（OMP `streamSimple`）是 `ModelRequest` 与服务商之间唯一的转换点；
 * 合同见 docs/specs/harness/ 的模型 Spec（第 2 片新建）。
 */

import type {JsonValue} from "./basics.js";
import type {ToolCall, ToolDeclaration} from "./tool.js";

/** 模型请求的用途：用量统计这类拦截按它区别对待。选哪个模型由模型端口按用途决定，拦截改不了 `model`。 */
export type RequestPurpose = "turn" | "approval" | "compaction" | "background";

/** 一条回复为什么停下。`tool`：回复里有工具调用；`length`：撞上输出上限。 */
export type StopReason = "stop" | "length" | "tool" | "error" | "aborted";

/** 服务商报错的类别（照 master 的 `classifyProviderError`：按状态码与 OMP 错误标记，不看文字）。 */
export type ModelErrorKind = "network" | "rate_limit" | "auth" | "quota" | "context_overflow" | "provider" | "local";

/** 一个会话累计的费用（docs/specs/harness/runtime.md 输出 70）。`unpriced`：单价未知、没算进 `cost` 的请求数。 */
export interface Spend {
    readonly cost: number;
    readonly unpriced: number;
    readonly input: number;
    readonly output: number;
    readonly cacheRead: number;
    readonly cacheWrite: number;
}

/** OMP `Usage` 的全部计数。用量是下界：`complete` 为 false 表示取消过或可能漏计了服务商层的重试。 */
export interface Usage {
    readonly input: number;
    readonly output: number;
    readonly cacheRead: number;
    readonly cacheWrite: number;
    readonly totalTokens?: number;
    /** 单价未知时为 null（单价全为 0 也当未知）。 */
    readonly cost: number | null;
    readonly complete: boolean;
}

/** 回复的用量：服务商给了总数用总数，否则四项相加（runtime.md 输出 46）。 */
export const usageTotal = ({totalTokens, input, output, cacheRead, cacheWrite}: Usage): number => (
    typeof totalTokens === "number" && Number.isFinite(totalTokens) && totalTokens >= 0 ? totalTokens : input + cacheRead + cacheWrite + output
);
/** 有没有用量记录：不完整又全是 0 的是没有（迁入的历史、没等到用量就失败的请求），不能当成“用了 0”。 */
export const hasUsage = (usage: Usage): boolean => usage.complete !== false || usageTotal(usage) > 0;

/**
 * 回复的内容块。服务商要求带回的签名与元数据（`provider`，适配器原样保存、原样送回，内核不读）跟着块存；
 * 图片的 `data` 是 base64，目前只出现在工具消息里（docs/specs/harness/models.md 的“不承诺”）。
 */
export type ContentBlock =
    | {readonly kind: "text"; readonly text: string; readonly provider?: JsonValue}
    | {readonly kind: "thinking"; readonly text: string; readonly signature?: string; readonly redacted?: boolean; readonly provider?: JsonValue}
    | {readonly kind: "image"; readonly data: string; readonly mime: string; readonly width?: number; readonly height?: number}
    /**
     * 用户附件的引用（runtime.md 输出 82）：请求里只带地址，发给模型之前才读字节，提交缓存与拦截层都不碰图片的内容。
     * 适配器收不到它。
     */
    | {readonly kind: "imageRef"; readonly uri: string; readonly mime?: string; readonly width?: number; readonly height?: number};

/** 请求里一块内容的来源：预览、修改记录、诊断与测试都按它定位，不解析字符串。 */
export type Origin =
    | {readonly kind: "fixed"; readonly by: "profile" | "kernel"}
    | {readonly kind: "event"; readonly eventId: string; readonly type: string; readonly extension: string}
    | {readonly kind: "slot"; readonly name: string; readonly extension: string}
    | {readonly kind: "summary"; readonly compactionId: string}
    | {readonly kind: "intercept"; readonly extension: string};

export type RequestBlock = ContentBlock & {readonly origin: Origin};

/** 相邻的 user 消息不在内核里拼接；服务商要求时由适配器合成一条多块消息。 */
export interface Message {
    readonly role: "user" | "assistant" | "tool";
    readonly content: readonly RequestBlock[];
    readonly toolCalls?: readonly ToolCall[];
    /** `tool` 消息回应的调用 id。 */
    readonly callId?: string;
    /** `tool` 消息：工具没有成功（出错、被拒、结果未知）。 */
    readonly isError?: boolean;
    /** `assistant` 消息：作答的模型全名。没有 `origin` 的旧日志，适配器据此判断思考签名能不能原样送回（换了服务商的不送）。 */
    readonly model?: string;
    /** `assistant` 消息：签发这条回复的部署；适配器按它整组判断签名能不能原样送回。旧日志没有。 */
    readonly origin?: ModelOrigin;
}

/**
 * 一条回复是谁签发的（docs/specs/harness/models.md）。`provider`、`api`、`model` 是发给 OMP 的那一份模型身份（模板的 OMP id
 * 或中性身份，同模板的两个实例可以相同）；`deployment` 区分实例与它当时的地址、协议；`credential` 是签名绑定凭据的协议另带的
 * 凭据身份（HMAC，不含原文）。四项整组相同才还原签名与专用字段。
 */
export interface ModelOrigin {
    readonly provider: string;
    readonly api: string;
    readonly model: string;
    readonly deployment: string;
    readonly credential?: string;
}

export interface ModelRequest {
    readonly purpose: RequestPurpose;
    /** 模型的全名 `<服务商>/<模型>`。 */
    readonly model: string;
    readonly effort?: string;
    /** `disableReasoning`：显式关掉思考。不写 `effort` 只是不指定，默认开思考的模型照样思考，而它们常常拒收强制的 `toolChoice`。`cacheRetention`：显式控制前缀缓存留存档位（例如脉冲工作流锁死 `"short"` 防环境变量抬升为昂贵的 1h 写档）。 */
    readonly params: {readonly maxTokens?: number; readonly temperature?: number; readonly disableReasoning?: boolean; readonly cacheRetention?: "none" | "short" | "long"};
    readonly headers: Readonly<Record<string, string>>;
    readonly system: readonly RequestBlock[];
    readonly messages: readonly Message[];
    /** 完整工具声明；名字由适配器换算。 */
    readonly tools: readonly ToolDeclaration[];
    readonly toolChoice?: "auto" | "none" | {readonly tool: string};
    /** 适配器专用、原样透传；内核不读。 */
    readonly providerOptions?: Readonly<Record<string, JsonValue>>;
}

/** 失败的说明。`message` 是遮盖过密钥的英文开发者文字，不用来分支。 */
export interface ModelFailure {
    readonly kind: ModelErrorKind;
    readonly code?: string;
    readonly status?: number;
    readonly message: string;
    /** 同样的请求再发一次有意义（docs/specs/harness/runtime.md 输出 62）。不写算否。 */
    readonly retryable?: boolean;
    /** 服务商要求的等待时间。 */
    readonly retryAfterMs?: number;
}

/**
 * 一次逻辑请求的结果（适配器内部的鉴权重试、推理循环算同一次）。`stopReason` 为 `error`、`aborted` 时带 `error`，
 * `content` 是已产生的部分内容；内核把它写成 `modelFailed`，不写 `assistant`。
 */
export interface ModelResponse {
    readonly content: readonly ContentBlock[];
    readonly toolCalls: readonly ToolCall[];
    readonly stopReason: StopReason;
    readonly usage: Usage;
    /** 实际作答的模型全名（`<公开服务商>/<模型>`，公开服务商是实例 id）。 */
    readonly model: string;
    /** 签发身份；端口不给时（测试的）日志里没有这个字段。 */
    readonly origin?: ModelOrigin;
    readonly responseId?: string;
    readonly error?: ModelFailure;
}

/** 流式增量：只推给界面，不进日志，不给扩展。 */
export interface ModelDelta {
    readonly part: "text" | "thinking" | "toolArgs";
    readonly callId?: string;
    /** `toolArgs` 的第一块带工具 id：参数要几分钟才写完时（写一整章），界面靠它先画出这是什么调用。 */
    readonly tool?: string;
    readonly text: string;
}

/**
 * “关闭思考”在线上的含义（`reasoningOf` 由模型的协议策略算出）：
 * - `disable`：协议有真正的关闭开关；
 * - `lowest`：只能降到最低一档；
 * - `none`：模型强制思考，不能关。
 */
export type ReasoningOff = "disable" | "lowest" | "none";

/** 模型的推理能力：选择器、角色页画哪几档、“关闭”叫什么都按它。 */
export type ModelReasoning =
    /** 不推理。 */
    | {readonly kind: "none"}
    /** 会推理但不能调档。 */
    | {readonly kind: "fixed"}
    | {
        readonly kind: "levels";
        /** 从低到高。 */
        readonly levels: readonly string[];
        readonly off: ReasoningOff;
        /**
         * 请求里不指定档时线上实际发生什么：`off`（协议默认就不思考，例如 Qwen 的 `enable_thinking` 缺省为假）、
         * 一个档位（强制思考的模型 OMP 会垫到最低档）、null（交给服务商，我们不知道）。只用于显示“模型的默认”。
         */
        readonly unset: string | null;
        /** 档位是 OMP 对缺证据的模型物化的未验证梯级时为 false。 */
        readonly verified: boolean;
    };

/** 这次请求用的档来自哪里：会话里明确选的、角色上设的、模型自己的默认。 */
export type EffortSource = "session" | "role" | "model";

export interface ModelInfo {
    readonly id: string;
    readonly contextWindow: number;
    readonly maxOutput?: number;
    readonly capabilities: {readonly vision: boolean; readonly thinking: boolean};
    /** 模型支持的推理档；设置里的档按它夹取（t09 决定 6）。 */
    readonly efforts: readonly string[];
    /** 推理能力；不给的端口（旧的、测试的）内核照 `efforts` 原样处理，不夹取也没有“关闭”。 */
    readonly reasoning?: ModelReasoning;
    /** 自动压缩的触发点（token 数）；不写按窗口的比例（t11）。 */
    readonly compactAt?: number;
}

/** 审批模式（t06 决定 1 与 2026-10-30 改判）：每次都问、放行写入、交审批模型、全部放行。 */
export type ApprovalMode = "ask" | "allow-writes" | "auto" | "yolo";

/** 内核的核心设置组 `core`（session 作用域，回退不切回）。 */
export interface CoreSettings {
    readonly model: string | null;
    readonly effort: string | null;
    readonly approvalMode: ApprovalMode;
    readonly readOnly: boolean;
}

/**
 * 解析失败的码：没有可用的模型、没有凭据、指名的模型不存在或不可用、要的角色没有绑定模型（不回落到别的模型，
 * docs/specs/harness/models.md）。
 */
export type ModelResolutionCode = "no-model" | "no-credentials" | "unknown-model" | "role-unbound";

export type ModelResolution =
    | {readonly ok: true; readonly info: ModelInfo; /** 解析到的角色上设的默认档（`off` 或档位）；会话没有明确选档时用它（一次解析的属性，不属于按模型共享的 `info`）。 */ readonly defaultEffort?: string; /** 解析走的是哪个角色（直接指名模型时没有）；界面说“用 X 的默认”时用。 */ readonly role?: string; call(request: ModelRequest, signal: AbortSignal, onDelta: (delta: ModelDelta) => void, meta?: ModelCallMeta): Promise<ModelResponse>}
    | ({readonly ok: false; readonly code: ModelResolutionCode} & ModelResolutionChoice);

/**
 * 解析失败时选中的是什么（docs/specs/harness/models.md）：走到某个模型角色时带角色 id，卡在没有凭据时带服务商 id。界面据此指出
 * 去哪里改，不用自己再推一遍选择顺序；端口不给时按没有处理。
 */
export interface ModelResolutionChoice {
    readonly role?: string;
    readonly provider?: string;
}

/**
 * 内核调 `call` 时给的这次调用的说明（docs/specs/harness/runtime.md 输出 89）。`complete()` 不给；不认识它的端口照常工作。
 * `observe` 不是内核给的：宿主把端口包一层时塞进来，适配器把线上事实交给它（docs/specs/harness/models.md 输出 20）。
 */
/** 一件事：同一次运行的几次请求 `id` 相同，同一种事 `kind` 相同。 */
export interface ModelCallTask {
    readonly id: string;
    readonly kind: string;
    /** 一种语言的文字，或按语言给的几份（`zh-CN`、`en-US`）。 */
    readonly title: string | Readonly<Record<string, string>>;
    /** 这一次做的是哪一份（“第三章”）。 */
    readonly note?: string;
    /** 哪一步发的。`key` 认这一步的这一次执行：同一个 `key` 里内容相同的请求是重发。 */
    readonly step: {readonly name: string; readonly key: string; readonly label: string};
}

export interface ModelCallMeta {
    readonly session?: string;
    /** 与这次的 `modelStarted.request`、`hash` 相同。 */
    readonly request?: number;
    readonly hash?: string;
    /** 轮外（手动压缩）不给；没有用户输入的轮（继续运行）不给 `input`。`index` 只供显示，同一序号回退后可能出现两次，认轮用 `id`。 */
    readonly turn?: {readonly id: string; readonly index: number; readonly input?: string};
    /**
     * 不属于会话的调用写明是哪件事发的（例如一次工作流运行）。给了它就不给 `session` 作会话 id：`session` 可能只是服务商那边的
     * 缓存键。标题在发请求时就定下来，登记这件事的插件以后不在了也认得出。
     */
    readonly task?: ModelCallTask;
    /** 只算这一次请求经过的那几层（`modelStarted.modifiedBy` 同此）。 */
    readonly modifiedBy?: readonly {readonly extension: string; readonly fields: readonly string[]}[];
    readonly observe?: ModelWireObserver;
}

/**
 * 适配器交出的线上事实。交出之前已把配置密钥原值换成 `[REDACTED]`（与错误文字的遮盖同一个函数）；回调抛错不影响请求，适配器也不等它。
 * 头一律是小写名字的对象。
 */
export interface ModelWireObserver {
    /** 每次 HTTP 尝试结束时一次（拿到响应头，或请求抛错）；适配器内部重试的每一次都交。 */
    attempt?(wire: ModelWireAttempt): void;
    /** 不经 HTTP 的传输：只有发出之前的请求体（序列化之后）。 */
    payload?(body: string): void;
    /** 第一块内容（文字、思考或工具调用参数的第一个增量）到达；没有内容的失败不调。 */
    firstContent?(): void;
}

export interface ModelWireAttempt {
    readonly url: string;
    readonly headers: Readonly<Record<string, string>>;
    /** 请求体的原文；不是字符串（流、表单）时为 null。 */
    readonly body: string | null;
    readonly startedAt: number;
    readonly endedAt: number;
    readonly response?: {readonly status: number; readonly headers: Readonly<Record<string, string>>};
    /** 请求抛错时的说明（英文、已遮盖）。 */
    readonly error?: string;
}

/** 一次解析要的是什么。 */
export interface ModelQuery {
    readonly settings: CoreSettings;
    readonly purpose: RequestPurpose;
    /** 会话当前 Profile 的 id（换 Profile 之后是新的）；`complete()` 是它要跑的 Profile。宿主按它找 Profile 设置里的模型或角色。 */
    readonly profile: string;
    /** 调用方指名的角色（压缩方法、审批钩子经 `ctx.model` 给的）；不给时由宿主按用途决定。 */
    readonly role?: string;
}

/**
 * 模型端口：模型目录与凭据由宿主实现（应用经自己的模型服务，nb-story 用它自己的解析）。同步：宿主在内存里维护
 * 目录、配置与“哪些服务商有凭据”的快照；解析之后、请求之前凭据没了，由适配器在请求时以 `auth` 失败。
 */
export interface ModelPort {
    resolve(query: ModelQuery): ModelResolution;
}

/** 主动调模型时交的请求：用途与模型由内核按 `purpose`、`role` 经模型端口填上，`model` 写了就用它。 */
export type ModelDraft = Omit<ModelRequest, "purpose" | "model"> & {readonly model?: string};

/**
 * 主动调模型（压缩方法、审批钩子）：内核写 `modelStarted`、过模型拦截链、计用量、接中止。
 * 失败不抛错，以 `stopReason: "error"` 的回复交回。
 */
export type ModelCaller = (request: ModelDraft, options: ModelCallOptions) => Promise<ModelResponse>;

export interface ModelCallOptions {
    readonly purpose: Exclude<RequestPurpose, "turn">;
    readonly role?: string;
    /** 按对话请求解析模型（就地压缩吃缓存要用同一个模型），记录的用途仍是 `purpose`（docs/specs/harness/runtime.md 输出 47）。 */
    readonly sessionModel?: true;
    /** 只中止这一次（调用方自己的超时）；运行中止时同样中止。 */
    readonly signal?: AbortSignal;
}

/** 这次调用会用的模型的预算：和 `ModelCaller` 同一次解析的来源，解析不到时是 null。 */
export type ModelInfoLookup = (options: Pick<ModelCallOptions, "role" | "sessionModel">) => {readonly contextWindow: number; readonly maxOutput?: number} | null;
