/**
 * `cosmos.channels.qq` 公开合同：进程内服务键、HTTP 请求体 schema 与结果形状。
 *
 * 安全红线：这里的所有对外类型只含脱敏别名（`alias`）与掩码（`group_***123`、`qq_***456`）。
 * 真实群号、成员账号与 LLBot 令牌只存在于 `cosmos.secrets`，永不出现在这些类型里。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";

export const QQ_SETTING_KEYS = {
    baseUrl: "qq.llbotBaseUrl",
    pollSeconds: "qq.pollSeconds",
    historyCount: "qq.historyCount",
} as const;

export const DEFAULT_LLBOT_BASE_URL = "http://127.0.0.1:3000";
export const LLBOT_TOKEN_SECRET_REF = "sec_llbot_conn_default";

export interface QqConnectionView {
    readonly baseUrl: string;
    readonly hasToken: boolean;
}

export type QqProbeStatus = "ok" | "unreachable" | "auth_failed" | "api_error";

export interface QqProbeResult {
    readonly ok: boolean;
    readonly status: QqProbeStatus;
    readonly latencyMs: number;
    /** 机器人自己的昵称；不返回账号。 */
    readonly botNickname: string | null;
    /** 每个已配置监听群的在线情况，只含别名与掩码。 */
    readonly groups: ReadonlyArray<{readonly sourceId: string; readonly alias: string; readonly maskedId: string; readonly joined: boolean}>;
    readonly message: string;
}

export interface QqGroupView {
    readonly id: string;
    readonly alias: string;
    readonly maskedId: string;
    readonly enabled: boolean;
    readonly lastPolledAt: number | null;
    readonly lastError: string | null;
    readonly messageCount: number;
}

export interface QqPollResult {
    readonly sourceId: string;
    readonly status: "succeeded" | "failed" | "skipped";
    readonly reason: string | null;
    readonly fetched: number;
    readonly created: number;
    readonly duplicates: number;
}

/** 入库后交给订阅者（Watchdog）的消息：文字与账号都已脱敏。 */
export interface IngestedQqMessage {
    readonly itemId: string;
    readonly sourceId: string;
    readonly alias: string;
    readonly authorName: string | null;
    readonly authorHandle: string | null;
    readonly text: string;
    readonly mentionsSelf: boolean;
    /** 发送者是机器人自己（回推的告警被群消息拉取回来时）；Watchdog 必须忽略，否则自己触发自己。 */
    readonly fromSelf: boolean;
    readonly publishedAt: number | null;
}

export type DeliveryStatus = "sent" | "failed" | "skipped" | "duplicate";

export interface QqDeliveryResult {
    readonly status: DeliveryStatus;
    readonly logId: string | null;
    readonly errorCode: string | null;
}

export interface QqPushRuleView {
    readonly id: string;
    readonly name: string;
    readonly enabled: boolean;
    readonly targetKind: "group" | "private";
    readonly targetLabel: string;
    readonly triggerMode: "schedule" | "alert" | "both";
    readonly minSignalLevel: "normal" | "watch" | "alert";
    readonly cooldownSeconds: number;
    readonly templateMode: "text_summary" | "brief_link" | "digest_card";
    readonly lastSentAt: number | null;
}

export interface QqPushRuleInput {
    readonly name: string;
    readonly target:
        | {readonly kind: "group"; readonly groupSourceId: string}
        | {readonly kind: "group"; readonly groupId: string; readonly alias: string}
        | {readonly kind: "private"; readonly userId: string; readonly alias: string};
    readonly triggerMode?: "schedule" | "alert" | "both";
    readonly minSignalLevel?: "normal" | "watch" | "alert";
    readonly cooldownSeconds?: number;
    readonly templateMode?: "text_summary" | "brief_link" | "digest_card";
    readonly enabled?: boolean;
}

export interface CosmosQqService {
    getConnection(): QqConnectionView;
    setConnection(input: {readonly baseUrl?: string; readonly token?: string; readonly clearToken?: boolean}): Promise<QqConnectionView>;
    probe(): Promise<QqProbeResult>;

    listGroups(): QqGroupView[];
    addGroup(input: {readonly alias: string; readonly groupId: string; readonly enabled?: boolean}): Promise<QqGroupView>;
    updateGroup(id: string, patch: {readonly alias?: string; readonly enabled?: boolean}): QqGroupView | null;
    removeGroup(id: string): Promise<boolean>;
    pollGroup(sourceId: string): Promise<QqPollResult>;
    pollAll(): Promise<readonly QqPollResult[]>;

    listRules(): Promise<QqPushRuleView[]>;
    addRule(input: QqPushRuleInput): Promise<QqPushRuleView>;
    removeRule(id: string): Promise<boolean>;
    /** 按规则推送文字：幂等键去重、冷却窗口、结果写 `delivery_logs`。`force` 跳过冷却（手动测试消息用）。 */
    deliver(input: {readonly ruleId: string; readonly text: string; readonly idempotencyKey: string; readonly storyId?: string; readonly briefId?: string; readonly force?: boolean}): Promise<QqDeliveryResult>;
    /**
     * 用户手动把一条内容推到某个推送规则的目标：同一 `contentKey` 在同一推送规则下只发一次（指向同一个号的两条规则各算各的）。
     * 冷却时长取规则的设置，但只计手动推送之间的间隔，不读写 `deliver` 用的 `lastSentAt`：
     * 手动推送不能让随后的告警通知因为“冷却中”发不出去。
     */
    push(input: {readonly ruleId: string; readonly contentKey: string; readonly text: string; readonly storyId?: string; readonly briefId?: string}): Promise<QqDeliveryResult>;
    /** 直接向某个监听群发文字（Watchdog 回推用），不走推送规则；结果同样写 `delivery_logs` 之外由调用方记账。 */
    sendToGroup(sourceId: string, text: string): Promise<{readonly ok: boolean; readonly errorCode: string | null}>;

    /**
     * OneBot HTTP POST 事件上报入口：配置了令牌时验 `Authorization: Bearer` 或 `X-Signature`（HMAC-SHA1），
     * 通过后按群号找到监听源入库；不属于任何监听群的事件被忽略。
     */
    acceptEvent(rawBody: string, headers: {readonly authorization: string | null; readonly signature: string | null}): Promise<"accepted" | "unauthorized" | "ignored">;
    /** 订阅入库的新消息；返回取消订阅函数。 */
    onMessages(listener: (messages: readonly IngestedQqMessage[]) => void): () => void;
    /** 把文本里出现的真实群号、成员账号与令牌换成掩码，写日志、返回给前端或交给 LLM 前必须先过它。 */
    redact(text: string): string;
}

export const cosmosQqKey: ServiceKey<CosmosQqService> = defineServiceKey<CosmosQqService>("cosmos.channels.qq/qq");

export const QqConnectionBodySchema = Type.Object({
    baseUrl: Type.Optional(Type.String({minLength: 1, maxLength: 512})),
    token: Type.Optional(Type.String({minLength: 1, maxLength: 512})),
    clearToken: Type.Optional(Type.Boolean()),
}, {additionalProperties: false});

export const QqGroupBodySchema = Type.Object({
    alias: Type.String({minLength: 1, maxLength: 80}),
    groupId: Type.String({pattern: "^[0-9]{5,20}$"}),
    enabled: Type.Optional(Type.Boolean()),
}, {additionalProperties: false});

export const QqGroupPatchSchema = Type.Partial(Type.Object({
    alias: Type.String({minLength: 1, maxLength: 80}),
    enabled: Type.Boolean(),
}), {additionalProperties: false});

const LevelSchema = Type.Union([Type.Literal("normal"), Type.Literal("watch"), Type.Literal("alert")]);

export const QqRuleBodySchema = Type.Object({
    name: Type.String({minLength: 1, maxLength: 80}),
    target: Type.Union([
        Type.Object({kind: Type.Literal("group"), groupSourceId: Type.String({minLength: 1, maxLength: 64})}, {additionalProperties: false}),
        Type.Object({kind: Type.Literal("group"), groupId: Type.String({pattern: "^[0-9]{5,20}$"}), alias: Type.String({minLength: 1, maxLength: 80})}, {additionalProperties: false}),
        Type.Object({kind: Type.Literal("private"), userId: Type.String({pattern: "^[0-9]{5,20}$"}), alias: Type.String({minLength: 1, maxLength: 80})}, {additionalProperties: false}),
    ]),
    triggerMode: Type.Optional(Type.Union([Type.Literal("schedule"), Type.Literal("alert"), Type.Literal("both")])),
    minSignalLevel: Type.Optional(LevelSchema),
    cooldownSeconds: Type.Optional(Type.Integer({minimum: 0, maximum: 86_400})),
    templateMode: Type.Optional(Type.Union([Type.Literal("text_summary"), Type.Literal("brief_link"), Type.Literal("digest_card")])),
    enabled: Type.Optional(Type.Boolean()),
}, {additionalProperties: false});

export type QqRuleBody = Static<typeof QqRuleBodySchema>;
