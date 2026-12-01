/**
 * 工具：声明、调用、执行上下文与结果。日志、`ToolCall.tool`、Profile 与审批一律用工具 id；
 * 交给服务商的名字由适配器换算（t04 决定 1），显式覆盖写 `providerName`。
 */

import type {Actor, Attributed, JsonValue} from "./basics.js";
import type {Contract, ExportsOfContract} from "./contract.js";

/** 工具的副作用等级：审批与只读模式按它判定（t06）。 */
export type ToolEffect = "read" | "write" | "exec";

export interface ToolDeclaration {
    /** 稳定 id，带命名空间（`builtin.read`、`story.search`）；不得含 `__`，最长 64（t04）。 */
    readonly id: string;
    /** 交给服务商的名字；不写时适配器把 id 的 `.` 换成 `__`。写了要符合服务商的命名规则。 */
    readonly providerName?: string;
    readonly description: string;
    /** 参数的 JSON Schema（TypeBox 的 schema 对象本身就是）。 */
    readonly parameters: {readonly [key: string]: JsonValue};
    /** 提供方：插件 id、`builtin`，或 Profile 自带工具的 Profile id。 */
    readonly provider: string;
    readonly version: string;
    /** 收尾工具：一条回复里只调用了它、参数通过校验且执行成功，运行即以 `finished` 结束。 */
    readonly finish: boolean;
    /** 同一条回复里的调度：连续的 `shared` 调用并发执行，`exclusive` 单独执行。 */
    readonly concurrency: "shared" | "exclusive";
    readonly strict: boolean;
    readonly customFormat?: JsonValue;
    /** 固定的等级，或按参数求值（`shell` 这类同一个工具既能读也能写）。 */
    readonly effect: ToolEffect | ((args: Readonly<Record<string, unknown>>) => ToolEffect);
    /** 执行时能经 `ToolContext.invoke` 调别的工具（docs/specs/harness/runtime.md 输出 90）。这样的工具本身不能被 `invoke`。 */
    readonly invokes?: true;
    /** 不能被 `invoke` 调：靠 `toolResult` 归约改状态的、寿命超出一次调用的（输出 92）。 */
    readonly codeCallable?: false;
    /** 是代码里某个全局对象的方法：不进请求的工具清单，只能经 `invoke` 调（输出 93）。 */
    readonly global?: {readonly object: string; readonly method: string};
}

/** 给扩展与审批看的工具信息：声明去掉只与执行协议相关的字段。 */
export type ToolInfo = Omit<ToolDeclaration, "strict" | "customFormat">;

export interface ToolCall {
    /** 服务商给的调用 id；同一条回复里不重复。 */
    readonly id: string;
    /** 工具 id。 */
    readonly tool: string;
    readonly args: Readonly<Record<string, unknown>>;
    /** 服务商要求带回的调用元数据（例如 Google 的思考签名）；适配器原样保存、原样送回。 */
    readonly provider?: JsonValue;
}

/**
 * 工具调用的结局。`blocked`：拦截没有调用 `next`；`denied`：审批或拦截拒绝；
 * `unknown`：发出了但不知道有没有执行完（崩溃恢复、中止宽限期过后）。
 */
export type ToolStatus = "ok" | "error" | "denied" | "blocked" | "unknown";

/** 工具结果里的一张图：`data` 是 base64，超过 16 KB 时和别的长字符串一样外置进 `blobs/`。 */
export interface ToolImage {
    readonly data: string;
    readonly mime: string;
    readonly width?: number;
    readonly height?: number;
}

/** 工具或工具拦截交回的结果。`status` 缺省 `ok`；`redacted` 时日志里的原文只记哈希，图片不写。 */
export interface ToolResult {
    readonly text: string;
    /** 随文字一起给模型看的图（docs/specs/harness/runtime.md 输出 58）。 */
    readonly images?: readonly ToolImage[];
    readonly status?: "ok" | "error" | "denied";
    /** 失败的码；内核造的失败结果都带码（`api/codes.ts` 的 `toolResultCodes`）。 */
    readonly code?: string;
    /** 给程序看、不进请求。 */
    readonly details?: JsonValue;
    readonly redacted?: boolean;
}

/** 工具向用户提的问题（t14 的 `ask`）。`async` 时工具立即返回，回答作为输入进缓冲区。 */
export interface QuestionRequest {
    readonly question: string;
    readonly options?: readonly string[];
    readonly data?: JsonValue;
}
export type QuestionAnswer = {readonly kind: "answer"; readonly text: string; readonly data?: JsonValue; /** 谁答的：用户，或会话头 `questions: "caller"` 时的父会话。工具按它决定要求什么形状。 */ readonly by: Actor} | {readonly kind: "unavailable"; readonly code: string};

/**
 * 经 `invoke` 发起的一次调用的结局（输出 90）。与 `ToolResult` 分开：那是工具交给内核的值，装不下内核结算时才有的 `blocked`
 * （拦截没调 `next` 就拒绝）与 `unknown`（开始了、不知道有没有执行完），`status` 也可以省略。
 */
export interface NestedOutcome {
    readonly status: ToolStatus;
    readonly text: string;
    readonly code?: string;
    readonly details?: JsonValue;
    readonly images?: readonly ToolImage[];
}

export interface InvokeOptions {
    /** 父工具划出的范围（例如 eval 的一个单元）：触发后按宽限期结算在途的嵌套调用（输出 100）。与运行的信号合并。 */
    readonly signal?: AbortSignal;
    /** 这次调用开始、结束等用户应答（审批、同步提问）时各调一次，父工具据此不把等用户的时间算进自己的时限。 */
    readonly onWaiting?: (waiting: boolean) => void;
}

export interface ToolContext {
    readonly signal: AbortSignal;
    readonly callId: string;
    /**
     * 这次调用的唯一身份，就是 `toolStarted` 的 `invocation`（runtime.md 输出 87）。`callId` 只在同一条回复里不重复（服务商
     * 可能在不同回复里给出同一个），要跨回复认出一次调用时用它。
     */
    readonly invocation: string;
    readonly sessionId: string;
    /** 会话建立时校验过的初始输入。 */
    readonly initial: unknown;
    /**
     * 读某个扩展的导出（例如待办清单的条目）：取发出这批调用的那条回复所在叶子上的状态，与工具拦截看到的同一刻
     * （runtime.md 输出 23），回退、fork 之后跟着对。没装这个扩展时 undefined。工具要改状态，把新值放进结果的
     * `details`，由扩展从 `toolResult` 归约。
     */
    read<C extends Contract<string, any, any>>(contract: C): ExportsOfContract<C> | undefined;
    /** 向用户提问；同步提问让运行停下等回答（docs/specs/harness/runtime.md 输出 40）。没有等用户通道的运行里没有它。 */
    readonly ask?: (request: QuestionRequest, options?: {readonly async?: boolean}) => Promise<QuestionAnswer>;
    /** 调这一批里的别的工具（输出 90 到 101）：只有声明了 `invokes` 的工具、在模型直接发起的调用里才有；不抛，结局都在返回值里。 */
    readonly invoke?: (tool: string, args: Readonly<Record<string, unknown>>, options?: InvokeOptions) => Promise<NestedOutcome>;
    /** 这是一次嵌套调用：父调用的工具 id 与 `invocation`。 */
    readonly within?: {readonly tool: string; readonly invocation: string};
    /**
     * 嵌套调用才有（runtime.md 输出 90）：`promise` 未结算期间这次调用算在等用户，经父工具给的 `onWaiting` 报出去（例如 eval
     * 的时限暂停）；交回同一个结局。这次调用结算或被取消时，还没收回的等待一并收回。等用户期间仍占着并发名额（输出 98）。
     */
    readonly waitingForUser?: <T>(promise: Promise<T>) => Promise<T>;
    /** 这一批调用开始时会话里 `leafChanged` 的条数（输出 102）：跨调用保留状态的工具据此知道两次调用之间叶子有没有被移动过。 */
    readonly leafMoves: number;
}

/** 工具实现：每个会话每个工具建一次（t04 决定 2），关闭会话或工具被卸载时 `dispose`。 */
export interface ToolImplementation {
    execute(args: Readonly<Record<string, unknown>>, context: ToolContext): Promise<ToolResult | string>;
    dispose?(): void | Promise<void>;
}

/**
 * 审批钩子的判定。`by` 是判定来源（规则、模式、审批模型），记进 `toolStarted.approval` 或拒绝结果。
 *
 * `cause`：宿主定义的 JSON 值，说明是哪一步放行或为什么问（docs/specs/harness/runtime.md 输出 17、39）。内核不解释，原样写进
 * `toolStarted.approval`、`nestedToolStarted.approval` 或审批请求；与 `remember` 一样要是合法的日志值，不合法按钩子失败算。
 * 它与缓冲区里“话为什么留着”的 `cause`（输出 103）、待处理事项的 `source` 是不同的对象，只是同名。
 */
export type ApprovalVerdict =
    | {readonly verdict: "allow"; readonly by: string; readonly cause?: JsonValue}
    | {readonly verdict: "deny"; readonly rejection: Attributed}
    /**
     * `remember`：“本会话都批准”要记住什么，进审批请求，界面点之前就看得到；内核不解释。`false` 是这次不能记，应答 `allow-session` 得
     * `invalid-answer`。不写时记整个工具。
     */
    | {readonly verdict: "ask"; readonly reason?: string; readonly remember?: JsonValue; readonly cause?: JsonValue};
