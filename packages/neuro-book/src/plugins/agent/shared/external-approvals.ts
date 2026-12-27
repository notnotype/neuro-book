/**
 * 远程合同 `nbook.agent/external-approvals`（docs/specs/agent/external.md 输出 20）：外部调用在等用户批准的事项。浏览器的每个窗口都
 * 看到同一份，一个窗口应答了，别的窗口经 `changed` 知道。放不进一条消息的预览经 `nbook.agent/sessions` 的 `previewChunk` 分段读。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import {defineRemoteService} from "@notnotype/nb-runtime/remote";

import type {ApprovalPreviewItem} from "./remote";

const NoDetail = Type.Undefined();

const ItemSchema = Type.Object({
    id: Type.String({minLength: 1}),
    /** 调用方自报的客户端名；查不到时为空串。 */
    client: Type.String(),
    /** 来自哪场外部对话、它的哪个条目；对话开着的窗口据此把卡放在对话里。 */
    chat: Type.Optional(Type.Object({id: Type.String(), item: Type.Union([Type.Null(), Type.String()])}, {additionalProperties: false})),
    project: Type.Union([Type.Null(), Type.Object({id: Type.String(), name: Type.String(), /** 书名；没有起书名、身份文件读不出时为 null，界面写短名。 */ title: Type.Union([Type.Null(), Type.String()])}, {additionalProperties: false})]),
    /** 工具 id。 */
    tool: Type.String({minLength: 1}),
    /** 长文字截短过：完整的改动看 `preview`。 */
    args: Type.Record(Type.String(), Type.Unknown()),
    effect: Type.Union([Type.Literal("read"), Type.Literal("write"), Type.Literal("exec")]),
    reason: Type.Optional(Type.String()),
    cause: Type.Optional(Type.Unknown()),
    remember: Type.Optional(Type.Unknown()),
    requestedAt: Type.Number(),
}, {additionalProperties: false});
export type ExternalApprovalItem = Static<typeof ItemSchema>;

const ById = {id: Type.String({minLength: 1, maxLength: 64})};
const None = Type.Object({}, {additionalProperties: false});
const DecisionSchema = Type.Union([Type.Literal("allow"), Type.Literal("allow-session"), Type.Literal("allow-always"), Type.Literal("deny")]);
const ResolveEntrySchema = Type.Object({...ById, decision: DecisionSchema, note: Type.Optional(Type.String({maxLength: 20_000}))}, {additionalProperties: false});
const ResolveOutputSchema = Type.Object({
    ruleSaved: Type.Optional(Type.Boolean()),
    ruleError: Type.Optional(Type.String()),
}, {additionalProperties: false});

const methods = {
    list: {input: None, output: Type.Object({items: Type.Array(ItemSchema)}, {additionalProperties: false}), effect: "read"},
    preview: {
        input: Type.Object(ById, {additionalProperties: false}),
        output: Type.Unsafe<ApprovalPreviewItem>(Type.Object({}, {additionalProperties: true})),
        effect: "read",
        errors: {"unknown-interaction": NoDetail, "result-too-large": NoDetail},
    },
    resolve: {
        input: ResolveEntrySchema,
        output: ResolveOutputSchema,
        effect: "write",
        errors: {"unknown-interaction": NoDetail, "invalid-answer": NoDetail},
    },
    resolveBatch: {
        input: Type.Object({items: Type.Array(ResolveEntrySchema, {minItems: 1, maxItems: 64})}, {additionalProperties: false}),
        output: ResolveOutputSchema,
        effect: "write",
        errors: {"unknown-interaction": NoDetail, "invalid-answer": NoDetail},
    },
} as const;

/** 没有载荷：先订阅、再取 `list`，`onResync` 时重取。 */
const events = {changed: {filter: None, payload: None}} as const;

export const externalApprovalsContract = defineRemoteService({id: "nbook.agent/external-approvals", version: 1, provider: "server", callers: ["browser"], methods, events});
