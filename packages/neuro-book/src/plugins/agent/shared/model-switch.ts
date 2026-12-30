/**
 * 远程合同 `nbook.agent/model-switch`（docs/specs/agent/external-sessions.md“换模型接着聊”）：一场聊到一半的对话在内置模型、Codex 与
 * Antigravity 之间换。一次调用走完整个交接，走到哪一步经 `stage` 报；调用方撤销这次调用就是取消。没成的时候两边都是原样。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import {defineRemoteService} from "@notnotype/nb-runtime/remote";

import {CHAT_ID_PATTERN, FailureSchema} from "./external-chats";
import type {ChatFailure} from "./external-chats";

/** 换模型两头的模型：选模型的键（内置的模型、角色、空串，或 `external:<引擎>/<模型>`）与当时写给用户的名字。 */
export const SwitchModelSchema = Type.Object({key: Type.String({maxLength: 400}), name: Type.String({maxLength: 200})}, {additionalProperties: false});
export type SwitchModel = Static<typeof SwitchModelSchema>;

/** 交接的阶段，只按真的在做的事报：核对新引擎、整理前情（去外部）或导入历史（回内置）、建立新会话。 */
export const switchStages = ["checking", "digest", "importing", "creating"] as const;
export type SwitchStage = (typeof switchStages)[number];

export const switchFailures = [
    /** 这场对话已经在交接（多半在另一个窗口）。 */
    "busy",
    /** 有一边还在说话或等批准。 */
    "running",
    /** 内置那边还有马上要接着说的话；留着等用户放行的不算。 */
    "queued",
    /** 交接途中这场对话又有了新内容。 */
    "changed",
    "session-gone",
    /** 这场对话归了档，先恢复才能换。 */
    "archived",
    /** 内置那边的模型用不了（没配、没密钥）。 */
    "builtin-model",
    /** 要换到的外部引擎在设置里关着：不启动它。 */
    "engine-disabled",
    /** 外部引擎用不了，原因在 `failure`。 */
    "engine",
    "import-failed",
    "write-failed",
    "agent-stopping",
    "cancelled",
] as const;
export type SwitchFailureCode = (typeof switchFailures)[number];
export type SwitchFailure = {readonly code: SwitchFailureCode; readonly failure?: ChatFailure; readonly detail?: string};

/** 承载对话的会话日志里（`hostMarked`）与外部对话的会话头里记的一次换模型。 */
export interface ModelSwitchMark {
    readonly type: "model-switch";
    readonly from: SwitchModel;
    readonly to: SwitchModel;
    /** 带过去的是前情摘要，不是原话。 */
    readonly digest: boolean;
    /** 最后一条才有：这一批迁入了哪几场外部对话，重启时据此认出迁入已经落盘。 */
    readonly chats?: readonly string[];
}

const isModel = (value: unknown): value is SwitchModel => typeof value === "object" && value !== null && typeof (value as SwitchModel).key === "string" && typeof (value as SwitchModel).name === "string";

/** 日志里的记号可能是别的宿主或更新的版本写的：认不出就不认。 */
export function parseModelSwitchMark(value: unknown): ModelSwitchMark | null {
    if (typeof value !== "object" || value === null) return null;
    const mark = value as ModelSwitchMark;
    return mark.type === "model-switch" && isModel(mark.from) && isModel(mark.to) ? mark : null;
}

const Caller = {caller: Type.String({minLength: 1, maxLength: 200})};

export const modelSwitchContract = defineRemoteService({
    id: "nbook.agent/model-switch",
    version: 2,
    provider: "server",
    callers: ["browser"],
    methods: {
        /** `chat` 是接着聊的那场外部对话；换回内置模型时为 null。 */
        run: {
            input: Type.Object({...Caller, from: SwitchModelSchema, to: SwitchModelSchema}, {additionalProperties: false}),
            output: Type.Union([
                Type.Object({ok: Type.Literal(true), chat: Type.Union([Type.Null(), Type.String()])}, {additionalProperties: false}),
                Type.Object({
                    ok: Type.Literal(false),
                    code: Type.Unsafe<SwitchFailureCode>(Type.Union(switchFailures.map((code) => Type.Literal(code)))),
                    failure: Type.Optional(FailureSchema),
                    detail: Type.Optional(Type.String()),
                }, {additionalProperties: false}),
            ]),
            effect: "write",
        },
        /**
         * 给一场没有承载会话的外部对话建一个内置会话接住它（标题、作品照旧），之后照承载着的算。已经有承载会话的交回那一个，所以可以重试。
         * 换到另一边之前调用：历史要迁进哪里、前情从哪里读，都从承载它的会话出发。
         */
        adopt: {
            input: Type.Object({chat: Type.String({pattern: CHAT_ID_PATTERN})}, {additionalProperties: false}),
            output: Type.Union([
                Type.Object({ok: Type.Literal(true), session: Type.String()}, {additionalProperties: false}),
                Type.Object({
                    ok: Type.Literal(false),
                    code: Type.Unsafe<SwitchFailureCode>(Type.Union(switchFailures.map((code) => Type.Literal(code)))),
                    detail: Type.Optional(Type.String()),
                }, {additionalProperties: false}),
            ]),
            effect: "write",
        },
    },
    events: {
        stage: {
            filter: Type.Object(Caller, {additionalProperties: false}),
            payload: Type.Object({stage: Type.Unsafe<SwitchStage>(Type.Union(switchStages.map((stage) => Type.Literal(stage))))}, {additionalProperties: false}),
        },
    },
});
