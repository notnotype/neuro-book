/**
 * `agent.toolCards`（docs/specs/agent/contributions.md 输出 28）：内置插件给自己的一个工具在对话里换一种画法。只在浏览器入口，所以
 * 单独放在这里（理由同 `status-item-point.ts`）。
 */

import {Type} from "typebox";
import type {Static} from "typebox";
import {Value} from "typebox/value";

import type {ContributionDescriptor, ContributionPointDefinition} from "@notnotype/nb-runtime/plugins";

import type {Text} from "@notnotype/nb-ui/text";

import {TextSchema} from "nbook/shared/text";

export const TOOL_CARDS_POINT = "agent.toolCards";

/**
 * 声明：`tool` 是贡献插件自己的工具 id；`presentation` 是 `node`（常显的卡片，切开思维链）、`card` 或 `line`（收进过程，展开后分别是一张卡片、一行；
 * 组件是展开后的内容）。`title` 是 `card`、`line` 那一行的标题（写法同 `agent.statusItems` 的 `title`）：不给时这一行只写工具名，
 * 给了就写它，工具名不再出现，行尾只在调用失败时写原因；`node` 的卡片自己画整块，不用它。实现 `{load()}` 交一个组件，属性是 `{call, sessionId}`；shared 里不带 Vue 类型，组件写成 `unknown`。
 * `outcome` 只对 `node` 有效：成功的那次算这一轮的结果，这一轮结束、过程收起之后卡片仍露出（用户还要从它进去看东西时用）。
 * `tool` 是不是贡献插件自己的、有没有重复、贡献插件是不是内置插件，由接收者核对（核对不过写诊断 `tool-card-invalid`），点本身只管形状。
 */
export const ToolCardDeclarationSchema = Type.Object({
    tool: Type.String({minLength: 1}),
    presentation: Type.Union([Type.Literal("node"), Type.Literal("card"), Type.Literal("line")]),
    title: Type.Optional(TextSchema),
    outcome: Type.Optional(Type.Boolean()),
}, {additionalProperties: false});
export type AgentToolCardDeclaration = Static<typeof ToolCardDeclarationSchema>;
export interface AgentToolCardImplementation {
    /**
     * 交组件或带 `default` 的模块（`() => import("./Card.vue")` 直接写）。`node` 一定要给；`card`、`line` 不给时展开后画对话视图的默认详情
     * （原始参数与结果），用于只想改标题与折叠行那一句的工具。
     */
    load?(): Promise<unknown>;
    /**
     * 这一行的标题随调用的状态与结果变（运行中、成功、被拒、出错各写各的）；同步、纯函数。返回 `undefined`、抛错或返回的不是文字时用声明的静态 `title`
     * （后两种写一次诊断 `tool-card-failed`）。
     * 只对 `card`、`line` 有效。
     */
    title?(call: ToolCardCall): Text | undefined;
    /**
     * 折叠的过程行里这个工具写的一句（例如“改了设定”）：收到这条链里这个工具成功的调用（被拒、出错、运行中的不给），返回 `undefined`、抛错或返回的不是文字时不写（后两种写一次诊断 `tool-card-failed`）；
     * 写了就不再把这些调用算进“另有 N 次操作”。几个工具各登记一个贡献、写同一句时，折叠行只写一次。
     * 想把某几次成功的调用排除在外（例如“没有改动”的写入）：在收到的 `calls` 里滤掉，滤光了返回 `undefined`，那些调用仍算进“另有 N 次操作”。
     */
    phrase?(calls: readonly ToolCardCall[]): Text | undefined;
    /**
     * 等批准时审批卡上写什么（docs/specs/agent/contributions.md 输出 28）：同步、不读任何服务，只由调用的参数算出。不给，或返回 `undefined`、抛错
     * （当作没有），或返回的 `title`、`summary` 不是文字，审批卡照旧按工具的显示名画，并写一次诊断 `tool-card-failed`（同一个贡献只写一次，不因每次渲染都问而刷屏）。
     */
    approval?(args: unknown, ctx: ToolApprovalContext): ToolApprovalCard | undefined;
}
/** `title`、`phrase` 看到的调用：状态、参数与工具结果的 `details`（`ToolCallView` 的子集，shared 里不引 nb-agent-ui）。 */
export interface ToolCardCall {
    readonly status: "streaming" | "running" | "success" | "error" | "invalid" | "denied" | "unknown";
    readonly args: unknown;
    readonly details?: unknown;
}
/** 算审批卡文字时给实现的：把带参数的文字引用翻译成当前语言的字符串（拼“新建 2 个、修改 1 个”这类要先翻译各块）。 */
export interface ToolApprovalContext {
    readonly text: (text: Text) => string;
}
/** 审批卡的标题与一句话（说清这一次要做什么）；原始参数留在卡的“详情”里。 */
export interface ToolApprovalCard {
    readonly title: Text;
    readonly summary: Text;
}

export function validateToolCardContribution(descriptor: ContributionDescriptor): string | null {
    if (descriptor.location !== "browser") return `${TOOL_CARDS_POINT} only accepts contributions from browser entries`;
    return Value.Check(ToolCardDeclarationSchema, descriptor.declaration) ? null : `Tool card ${descriptor.id} has an invalid declaration`;
}
export const toolCardsPoint: ContributionPointDefinition<AgentToolCardDeclaration> = {id: TOOL_CARDS_POINT, implementation: "required", idPrefix: "plugin", validate: validateToolCardContribution};

/** 工具卡片组件收到的属性：这次调用与会话编号（没有选中会话时为 null）。`call` 是 nb-agent-ui 的 `ToolCallView`，shared 里不引它。 */
export interface ToolCardProps {
    readonly call: unknown;
    readonly sessionId: string | null;
}
