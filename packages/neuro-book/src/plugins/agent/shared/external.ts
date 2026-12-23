/**
 * 远程合同 `nbook.agent/external`（docs/specs/agent/external.md）：外部 Agent（Claude Code、Codex 这类，经 `nbook` 命令行）调用
 * NeuroBook 的工具。服务端提供，调用方是 `tui` 位置的命令行；同进程的 MCP 插件不经它，用 `contracts.ts` 的 `externalAgentKey`。
 *
 * 版本 2（w00072）：重发要写明 `resend`，旧的命令行不写，会把 `external: "once"` 的工具（`write`、`edit`）执行两遍，所以不让它接着用。
 *
 * 外部会话没有模型运行，也没有工具集：`call` 只执行声明了 `external` 且满足开放判据的工具（`externalProblem`），每次都从会话头
 * 校验会话归属（`not-external-session`），客户端传来的 `session` 只是个句柄，不被信任。`call` 的 `callId` 由客户端生成，重发同一个
 * `callId` 靠写入层去重（请求 id 是 `agent:<外部会话>:<外部会话>:<callId>`），服务端不存调用结果。
 */

import {Type} from "typebox";

import {defineRemoteService} from "@notnotype/nb-runtime/remote";

import type {AgentToolDeclaration} from "./points";

/** 外部会话 id 的前缀；会话头的 `owner.id` 与会话 id 相同。 */
export const EXTERNAL_SESSION_PREFIX = "external-";

/** 会话 id 的字符集与长度（内核的规则）；外部会话 id 另须以 `external-` 开头。 */
export const SESSION_ID_PATTERN = /^[A-Za-z0-9._-]{1,128}$/u;

/** 客户端生成的调用号：同一次调用的重发用同一个。 */
export const CALL_ID_PATTERN = /^[A-Za-z0-9_-]{8,64}$/u;

/** 客户端名：显示在审批卡上，所以不收控制字符与看不见的排版字符（例如能把文字倒过来显示的）。 */
export const CLIENT_NAME_PATTERN = /^(?=.*\S)[^\p{Cc}\p{Cf}\p{Zl}\p{Zp}]{1,64}$/u;

/** 结果编码后超过这么多字节就把全文存成产物（链路单条上限 1 MiB 之内留足余量）。 */
export const RESULT_LIMIT_BYTES = 512 * 1024;
/** 存成产物时交回的 `text` 保留的前缀字节数。 */
export const RESULT_HEAD_BYTES = 64 * 1024;

/**
 * 开放判据（只在服务端判）：声明了 `external`（`true` 或 `"once"`）之外，不能有 `invokes`、`foreground`、`finish`、`codeCallable: false`：外部会话没有模型运行，
 * 这些工具靠的嵌套调用、窗口、收尾与结果归约它都没有。满足交回 null，否则交回第一条不满足的原因（诊断 `external-unsupported` 用）。
 */
export function externalProblem(declaration: Pick<AgentToolDeclaration, "external" | "invokes" | "foreground" | "finish" | "codeCallable">): string | null {
    if (declaration.external === undefined) return "the tool is not marked external";
    if (declaration.invokes === true) return "the tool declares invokes";
    if (declaration.foreground === true) return "the tool declares foreground";
    if (declaration.finish === true) return "the tool declares finish";
    if (declaration.codeCallable === false) return "the tool declares codeCallable: false";
    return null;
}

/** 绝对路径的写法：POSIX 的根、Windows 的盘符（`C:\`、`C:/`）或 UNC（`\\主机`）。 */
const ABSOLUTE_PATH = /^(?:\/|[A-Za-z]:[\\/]|\\\\)/u;

const NoDetail = Type.Undefined();
const Project = Type.Union([Type.Null(), Type.Object({id: Type.String({minLength: 1}), name: Type.String({minLength: 1}), path: Type.String({minLength: 1})}, {additionalProperties: false})]);
const SessionField = {session: Type.String({minLength: 1, maxLength: 128})};
const NotExternal = {"not-external-session": NoDetail} as const;
/** 服务正在停止（`open` 起就有；其余四个方法读会话头时同样可能撞上）。 */
const Stopping = {...NotExternal, "agent-stopping": NoDetail} as const;

const Effect = Type.Union([Type.Literal("read"), Type.Literal("write"), Type.Literal("exec")]);

const methods = {
    /**
     * 按（客户端名、作品 id 或工作目录）取外部会话，没有就建；两样都空时按客户端名建一个不绑作品的。`project` 是作品的引用（id、短名）或目录的绝对路径（作品里的子目录算这本作品，见 `findProject`），不为空时键用作品 id；为空时
     * 键用 `cwd`。`session` 不为空时只核对归属并交回它（客户端手里已有句柄）。
     */
    open: {
        input: Type.Object({
            client: Type.Object({name: Type.String({minLength: 1, maxLength: 64}), version: Type.Optional(Type.String({minLength: 1, maxLength: 64}))}, {additionalProperties: false}),
            // 必须是绝对路径（POSIX 的 `/`、Windows 的盘符或 UNC）：服务端按自己的工作目录解析相对路径时，不同客户端的 `.` 会得到同一个会话。
            // 写在合同里让链路层按 `invalid-input` 拒收。
            cwd: Type.Union([Type.Null(), Type.String({minLength: 1, maxLength: 4096, pattern: ABSOLUTE_PATH.source})]),
            project: Type.Union([Type.Null(), Type.String({minLength: 1, maxLength: 4096})]),
            session: Type.Union([Type.Null(), Type.String({minLength: 1, maxLength: 128})]),
        }, {additionalProperties: false}),
        output: Type.Object({session: Type.String({minLength: 1}), project: Project, created: Type.Boolean()}, {additionalProperties: false}),
        effect: "write",
        errors: {...NotExternal, "invalid-client": NoDetail, "project-not-found": NoDetail, "session-busy": NoDetail, "session-incomplete": NoDetail, "agent-stopping": NoDetail},
    },
    /** 可调的工具；`parameters` 是这个会话校验用的那一份（没有作品时带书的工具的 `project` 必填）。`effect` 是声明的固定值，或实现按参数求值时的 `varies`。 */
    tools: {
        input: Type.Object(SessionField, {additionalProperties: false}),
        output: Type.Object({items: Type.Array(Type.Object({
            id: Type.String({minLength: 1}),
            name: Type.String({minLength: 1}),
            plugin: Type.String({minLength: 1}),
            description: Type.String(),
            parameters: Type.Record(Type.String(), Type.Unknown()),
            returns: Type.Optional(Type.Record(Type.String(), Type.Unknown())),
            effect: Type.Union([Effect, Type.Literal("varies")]),
            group: Type.Optional(Type.String()),
            book: Type.Boolean(),
        }, {additionalProperties: false}))}, {additionalProperties: false}),
        effect: "read",
        errors: Stopping,
    },
    /**
     * 执行一个工具。工具自己的失败在结果里（`status: "error"` 与工具的码）；合同层的失败只有会话、开关、调用号与工具名。
     * `effect` 是这次按参数算出的等级。结果超限时全文在 `artifact` 指的产物里，`text` 是前缀。`resend`：用同一个 `callId` 再发一次。
     * 可能要等用户批准，最长 5 分钟。
     */
    call: {
        input: Type.Object({...SessionField, callId: Type.String({minLength: 1, maxLength: 200}), tool: Type.String({minLength: 1, maxLength: 200}), args: Type.Record(Type.String(), Type.Unknown()), resend: Type.Optional(Type.Literal(true))}, {additionalProperties: false}),
        output: Type.Object({
            status: Type.Union([Type.Literal("ok"), Type.Literal("error")]),
            code: Type.Optional(Type.String()),
            text: Type.String(),
            details: Type.Optional(Type.Unknown()),
            effect: Effect,
            truncated: Type.Optional(Type.Literal(true)),
            artifact: Type.Optional(Type.String()),
        }, {additionalProperties: false}),
        effect: "write",
        errors: {...Stopping, "external-disabled": NoDetail, "invalid-call-id": NoDetail, "not-external-tool": NoDetail, "call-cancelled": NoDetail},
    },
    /** 这个会话所在作品的规则文件与工作指引。 */
    context: {
        input: Type.Object(SessionField, {additionalProperties: false}),
        output: Type.Object({
            project: Project,
            rules: Type.Array(Type.Object({address: Type.String(), path: Type.Union([Type.Null(), Type.String()]), exists: Type.Boolean(), text: Type.Optional(Type.String())}, {additionalProperties: false})),
            guide: Type.Object({work: Type.String(), writing: Type.String()}, {additionalProperties: false}),
        }, {additionalProperties: false}),
        effect: "read",
        errors: Stopping,
    },
    /** 地址（`project://…`、`user://…` 等）在服务端机器上的绝对路径。 */
    resolve: {
        input: Type.Object({...SessionField, address: Type.String({minLength: 1, maxLength: 4096})}, {additionalProperties: false}),
        output: Type.Object({path: Type.String()}, {additionalProperties: false}),
        effect: "read",
        errors: {...Stopping, "invalid-address": NoDetail, "no-project": NoDetail, "not-found": NoDetail, "address-denied": NoDetail},
    },
} as const;

export const agentExternalContract = defineRemoteService({id: "nbook.agent/external", version: 2, provider: "server", callers: ["tui"], methods, events: {}});
