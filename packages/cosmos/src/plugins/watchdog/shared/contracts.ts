/**
 * `cosmos.watchdog` 公开合同：进程内服务键、规则与告警视图、HTTP 请求体 schema。
 * 告警里的文字都是已脱敏的（别名、掩码账号），真实群号与成员账号不会出现在任何类型里。
 */

import {Type} from "typebox";

import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";

import type {IngestedQqMessage} from "cosmos/plugins/channels-qq/shared/contracts";

export const WATCHDOG_SETTING_KEYS = {
    smtp: "watchdog.smtp",
    /** SMTP 单步等待上限（毫秒）。 */
    smtpCommandTimeoutMs: "watchdog.smtp.commandTimeoutMs",
    /** 一次探活或发信的总截止时间（毫秒）。 */
    smtpTotalTimeoutMs: "watchdog.smtp.totalTimeoutMs",
    /** 单条正则在隔离子进程里的匹配上限（毫秒），超时即强杀并停用该规则。 */
    regexTimeoutMs: "watchdog.regex.timeoutMs",
    /** 一条消息最多触发几次语义分诊。 */
    semanticPerMessage: "watchdog.semantic.perMessage",
    /** 一个窗口内最多做几次语义分诊（每次都是一次完整模型调用）。 */
    semanticPerWindow: "watchdog.semantic.perWindow",
    /** 语义分诊预算窗口长度（秒）。 */
    semanticWindowSeconds: "watchdog.semantic.windowSeconds",
    /** 单次语义分诊模型调用的上限（毫秒）。 */
    semanticTimeoutMs: "watchdog.semantic.timeoutMs",
} as const;

export const SMTP_SECRET_REF = "sec_smtp_main";
export const TRIAGE_PROFILE = "cosmos.watchdog-triage";

export type WatchdogRuleKind = "keyword" | "regex" | "mention" | "semantic";
export type WatchdogSeverity = "normal" | "watch" | "alert";
export type WatchdogAlertStatus = "open" | "read" | "resolved";

export interface WatchdogNotify {
    /** 命中后回推用的 QQ 推送规则 id（`cosmos.channels.qq` 的 delivery rule）。 */
    readonly qqRuleId?: string;
    readonly email?: boolean;
}

export interface WatchdogRuleView {
    readonly id: string;
    readonly name: string;
    readonly enabled: boolean;
    readonly kind: WatchdogRuleKind;
    readonly pattern: string;
    readonly sourceId: string | null;
    readonly severity: WatchdogSeverity;
    readonly cooldownSeconds: number;
    readonly notify: WatchdogNotify;
    readonly lastHitAt: number | null;
    readonly snoozedUntil: number | null;
    /** 规则被系统停用的原因；用户手动停用或未停用为 null。改了模式或重新启用后清除。 */
    readonly disabledReason: "regex_timeout" | null;
}

export interface WatchdogRuleInput {
    readonly name: string;
    readonly kind: WatchdogRuleKind;
    readonly pattern?: string;
    readonly sourceId?: string | null;
    readonly severity?: WatchdogSeverity;
    readonly cooldownSeconds?: number;
    readonly notify?: WatchdogNotify;
    readonly enabled?: boolean;
}

export interface WatchdogAlertView {
    readonly id: string;
    readonly ruleId: string;
    readonly ruleName: string;
    readonly itemId: string;
    readonly sourceId: string;
    readonly groupAlias: string;
    readonly severity: WatchdogSeverity;
    readonly status: WatchdogAlertStatus;
    readonly reason: string;
    readonly excerpt: string;
    readonly notified: Readonly<Record<string, string>>;
    readonly createdAt: number;
}

export interface WatchdogStatusView {
    readonly state: "watching" | "idle" | "degraded";
    readonly summary: string;
    readonly activeSources: number;
    readonly lastBeatIso: string;
    readonly nextCheckSeconds: number;
    readonly openAlerts: number;
    readonly channels: ReadonlyArray<{readonly id: string; readonly name: string; readonly status: "healthy" | "standby" | "degraded"; readonly detail: string}>;
}

export type WatchdogEvent =
    | {readonly type: "alert"; readonly alert: WatchdogAlertView}
    | {readonly type: "status"; readonly status: WatchdogStatusView};

export interface EmailConfigView {
    readonly configured: boolean;
    readonly host: string | null;
    readonly port: number | null;
    readonly security: "none" | "starttls" | "tls";
    readonly from: string | null;
    readonly to: readonly string[];
    readonly hasCredentials: boolean;
}

export interface EmailConfigInput {
    readonly host: string;
    readonly port: number;
    readonly security: "none" | "starttls" | "tls";
    readonly from: string;
    readonly to: readonly string[];
    /** 私有 CA 的 PEM 证书（公开材料）。 */
    readonly ca?: string;
    readonly username?: string;
    readonly password?: string;
}

export interface EmailProbeView {
    readonly ok: boolean;
    readonly code: string | null;
    readonly latencyMs: number;
    readonly starttls: boolean;
    readonly authMethods: readonly string[];
    readonly authenticated: boolean;
}

export interface AlertContextView {
    readonly alert: WatchdogAlertView;
    readonly group: {readonly alias: string};
    /** 命中消息前后的脱敏上下文，按时间升序。 */
    readonly messages: ReadonlyArray<{readonly itemId: string; readonly authorName: string | null; readonly authorHandle: string | null; readonly text: string; readonly publishedAt: number | null; readonly isHit: boolean}>;
}

export interface CosmosWatchdogService {
    listRules(): WatchdogRuleView[];
    addRule(input: WatchdogRuleInput): WatchdogRuleView;
    updateRule(id: string, patch: Partial<WatchdogRuleInput>): WatchdogRuleView | null;
    removeRule(id: string): boolean;
    /** 静默某条规则：到点前它不再产生新告警（已有告警不动）。传 0 取消静默。 */
    snoozeRule(id: string, minutes: number): WatchdogRuleView | null;

    listAlerts(filter?: {readonly status?: WatchdogAlertStatus; readonly limit?: number}): WatchdogAlertView[];
    markRead(ids: readonly string[]): number;
    /** 结单：按 id、按规则或全部（`all`）把未结告警标为已处理。 */
    resolve(target: {readonly ids?: readonly string[]; readonly ruleId?: string; readonly all?: boolean}): number;
    context(alertId: string, radius?: number): AlertContextView | null;

    status(): WatchdogStatusView;
    subscribe(listener: (event: WatchdogEvent) => void): () => void;
    /** 对一批入库消息跑规则；正常由 QQ 渠道订阅触发，也供测试与补扫直接调用。通知在独立队列里异步发出，返回的告警此时还没有通知结果。 */
    evaluate(messages: readonly IngestedQqMessage[]): Promise<readonly WatchdogAlertView[]>;
    /** 等待已排队的评估与通知全部完成。 */
    idle(): Promise<void>;

    getEmailConfig(): EmailConfigView;
    setEmailConfig(input: EmailConfigInput): Promise<EmailConfigView>;
    probeEmail(): Promise<EmailProbeView>;
    sendTestEmail(): Promise<{readonly ok: boolean; readonly code: string | null}>;
}

export const cosmosWatchdogKey: ServiceKey<CosmosWatchdogService> = defineServiceKey<CosmosWatchdogService>("cosmos.watchdog/watchdog");

const SeveritySchema = Type.Union([Type.Literal("normal"), Type.Literal("watch"), Type.Literal("alert")]);
const NotifySchema = Type.Object({
    qqRuleId: Type.Optional(Type.String({minLength: 1, maxLength: 64})),
    email: Type.Optional(Type.Boolean()),
}, {additionalProperties: false});

export const WatchdogRuleBodySchema = Type.Object({
    name: Type.String({minLength: 1, maxLength: 80}),
    kind: Type.Union([Type.Literal("keyword"), Type.Literal("regex"), Type.Literal("mention"), Type.Literal("semantic")]),
    pattern: Type.Optional(Type.String({maxLength: 300})),
    sourceId: Type.Optional(Type.Union([Type.String({minLength: 1, maxLength: 64}), Type.Null()])),
    severity: Type.Optional(SeveritySchema),
    cooldownSeconds: Type.Optional(Type.Integer({minimum: 0, maximum: 86_400})),
    notify: Type.Optional(NotifySchema),
    enabled: Type.Optional(Type.Boolean()),
}, {additionalProperties: false});

export const WatchdogRulePatchSchema = Type.Partial(WatchdogRuleBodySchema, {additionalProperties: false});

export const SnoozeBodySchema = Type.Object({minutes: Type.Integer({minimum: 0, maximum: 7 * 24 * 60})}, {additionalProperties: false});

export const AlertIdsBodySchema = Type.Object({ids: Type.Array(Type.String({minLength: 1, maxLength: 64}), {minItems: 1, maxItems: 200})}, {additionalProperties: false});

export const ResolveBodySchema = Type.Object({
    ids: Type.Optional(Type.Array(Type.String({minLength: 1, maxLength: 64}), {maxItems: 200})),
    ruleId: Type.Optional(Type.String({minLength: 1, maxLength: 64})),
    all: Type.Optional(Type.Boolean()),
}, {additionalProperties: false});

export const EmailConfigBodySchema = Type.Object({
    host: Type.String({minLength: 1, maxLength: 255}),
    port: Type.Integer({minimum: 1, maximum: 65_535}),
    security: Type.Union([Type.Literal("none"), Type.Literal("starttls"), Type.Literal("tls")]),
    from: Type.String({minLength: 3, maxLength: 320}),
    to: Type.Array(Type.String({minLength: 3, maxLength: 320}), {minItems: 1, maxItems: 10}),
    ca: Type.Optional(Type.String({maxLength: 20_000})),
    username: Type.Optional(Type.String({minLength: 1, maxLength: 320})),
    password: Type.Optional(Type.String({minLength: 1, maxLength: 512})),
}, {additionalProperties: false});
