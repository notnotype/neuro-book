/**
 * 发送状态（docs/specs/telemetry/client.md 的“副作用与数据”）：用户层一条记录，只由服务端入口写。每次改动经一次 `update` 写完，
 * 待发的一份与“上一次成功的服务端日”在同一次写入里换掉（输出 7），所以中途停下不会让一份既算发了、又留着要重发。
 *
 * 告知记录是另一条（`shared/contracts.ts` 的 `NOTICE_RECORD`）：窗口订阅它，不该随发送状态的每次写入被推一遍。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import {LOCAL_DAY_PATTERN} from "nbook/plugins/stats/shared/contracts";
import {UpdateOutcomeIdSchema} from "nbook/shared/desktop-bridge";
import {defineRecord} from "nbook/shared/storage";

const Day = Type.String({pattern: LOCAL_DAY_PATTERN});
const NullableDay = Type.Union([Day, Type.Null()]);
const Ms = Type.Integer({minimum: 0});

/** 上报编号：22 到 64 个字符，只含大小写字母、数字、`_`、`-`（协议的 `reportId`）。 */
export const REPORT_ID_PATTERN = "^[A-Za-z0-9_-]{22,64}$";
const ReportId = Type.String({pattern: REPORT_ID_PATTERN});

/**
 * 待发的一份每日上报。`body` 是存下的原文：发出的请求体与“查看将要发送的内容”都从它来（client.md 输出 13），存成文字而不是对象，
 * 字段顺序与写法就是发出去的那样。`usageDay` 是 `usage` 段报的本机日（没带为 null）：每次尝试前拿它对“使用统计打开的本机日”核对（关了再开之后不发打开之前的数），
 * 成功时写进 `lastReportedLocalDay`。
 * `notBefore` 是退避或 `Retry-After` 定下的最早下一次尝试的时刻：重启之后照样等到它。
 */
const PendingSchema = Type.Object({
    reportId: ReportId,
    body: Type.String(),
    storedAt: Ms,
    attempts: Type.Integer({minimum: 0}),
    usageDay: NullableDay,
    notBefore: Type.Union([Ms, Type.Null()]),
}, {additionalProperties: false});
export type PendingDaily = Static<typeof PendingSchema>;

/** 待发的一条立即事件（client.md 输出 12）：与每日上报一样先存编号、按同样的规则重试与过期。 */
const PendingEventSchema = Type.Object({
    reportId: ReportId,
    body: Type.String(),
    storedAt: Ms,
    attempts: Type.Integer({minimum: 0}),
    notBefore: Type.Union([Ms, Type.Null()]),
}, {additionalProperties: false});
export type PendingEvent = Static<typeof PendingEventSchema>;

/** 至多存几条立即事件（client.md“副作用与数据”）。 */
export const MAX_PENDING_EVENTS = 4;

/** 升级结果的身份至多留几条：一次运行里壳至多交来一两条结果，留几条足够认出转交与补交。 */
export const MAX_UPGRADE_OUTCOMES = 8;

/**
 * “运行中”标记（client.md 输出 12 的崩溃判法）：服务端启动时写、运行中隔一段时间更新、正常停止时删。`runId` 是进程内存里的随机串，
 * 只用来认出“这是不是本进程写的”，不标识这台机器。
 */
const CrashMarkerSchema = Type.Object({runId: Type.String({minLength: 1, maxLength: 64}), startedAt: Ms, touchedAt: Ms}, {additionalProperties: false});
export type CrashMarker = Static<typeof CrashMarkerSchema>;

const SendStateSchema = Type.Object({
    pending: Type.Union([PendingSchema, Type.Null()]),
    events: Type.Array(PendingEventSchema, {maxItems: MAX_PENDING_EVENTS}),
    /** 上一次成功回应里的服务端日（UTC）。 */
    lastServerDay: NullableDay,
    /**
     * 上一次成功时本机时钟的 UTC 日，与 `lastServerDay` 在同一次写入里写下。本机时钟比服务端快时，回应里的服务端日早于本机的 UTC 日，
     * 只看 `lastServerDay` 会每次启动都再发一份；本机的 UTC 日是这一天时不算新的一天（`daily.ts` 的 `#isNewServerDay`，它晚于此刻的本机
     * UTC 日时说明时钟往回拨过，不拿它挡）。
     */
    lastSentUtcDay: NullableDay,
    /** 上一次带了使用档的本机日。 */
    lastReportedLocalDay: NullableDay,
    /** 使用统计这一回打开的本机日；关着时为 null（client.md 输出 9）。 */
    usageSince: NullableDay,
    /** 安装的本机日；第一次激活时状态根已有更早的痕迹记 `"older"`。 */
    installDay: Type.Union([Day, Type.Literal("older")]),
    crashMarker: Type.Union([CrashMarkerSchema, Type.Null()]),
    /**
     * 最近一次发出“有操作”（`active`）心跳的 UTC 15 分钟段（自 1970-01-01T00:00Z 起的段序号，`heartbeat.ts` 的 `segmentOf`）；没发过为 null。
     * 发之前写下（client.md 输出 11）：重启之后同一段不再发，结果不明的那一段也算发过。字段名是只有这一种心跳时起的，已写下的记录照读。
     */
    lastHeartbeatSegment: Type.Union([Type.Integer({minimum: 0}), Type.Null()]),
    /** 最近一次发出“开着”（`open`）心跳的段，写法同 `lastHeartbeatSegment`。可选：这一项是后加的，之前写下的发送状态没有它。 */
    lastOpenHeartbeatSegment: Type.Optional(Type.Union([Type.Integer({minimum: 0}), Type.Null()])),
    /**
     * 最近记过的几条升级结果的身份（壳给的 `outcomeId`），旧的在前。同一条结果转到别的窗口、页面刷新后补交、下一次启动重交时只记一次。
     */
    upgradeOutcomes: Type.Array(UpdateOutcomeIdSchema, {maxItems: MAX_UPGRADE_OUTCOMES}),
    /**
     * 使用档新增类别时激活把开着的使用统计写回了关（client.md 输出 14），当时告知记录里使用档的版本；没写回过为 null 或不在。记录还停在
     * 这一版时，使用统计虽然关着也要再次告知“已暂时关闭”：用户没点通知就重启，写回关的那一次不能就此没人告诉。再次告知写下之后记录的
     * 版本变了，它随之不再算数，不用清。可选：这一项是后加的，之前写下的发送状态没有它。
     */
    usageResetFrom: Type.Optional(Type.Union([Type.Integer({minimum: 1}), Type.Null()])),
}, {additionalProperties: false});
export type SendState = Static<typeof SendStateSchema>;

export const SEND_STATE_RECORD = defineRecord({key: "telemetry.send-state", scope: "user", locality: "shared", version: 1, schema: SendStateSchema});

/** 第一次激活时写下的发送状态。 */
export function initialSendState(installDay: SendState["installDay"]): SendState {
    return {pending: null, events: [], lastServerDay: null, lastSentUtcDay: null, lastReportedLocalDay: null, usageSince: null, installDay, crashMarker: null, lastHeartbeatSegment: null, upgradeOutcomes: []};
}
