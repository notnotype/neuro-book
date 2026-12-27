/**
 * `@notnotype/nb-radar/contracts` 基础原语、本地化文字形状与三层统一 `kebab-case` 枚举
 * （docs/specs/radar/data-layer.md 输入与前置条件 2–5、失败与恢复；
 * docs/specs/radar/content-comments-and-corpus.md；docs/specs/radar/analytics-and-tools.md；
 * docs/specs/radar/dashboard-ui.md）。
 *
 * 本模块仅依赖 `typebox`，零 `node:*`、`bun:*`、DOM 或框架运行时依赖。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

const LOCALE_TAG_PATTERN = "^(?:[A-Za-z]{2,3}|[A-Za-z]{5,8})(?:-[A-Za-z0-9]{1,8})*$";

export const RadarLocaleMapSchema = Type.Record(
    Type.String({pattern: LOCALE_TAG_PATTERN}),
    Type.String(),
    {additionalProperties: false},
);

export const RadarTextRefSchema = Type.Object({
    kind: Type.Literal("text"),
    ns: Type.Optional(Type.String({minLength: 1})),
    key: Type.String({pattern: "^[^:]+$"}),
    params: Type.Optional(Type.Record(Type.String(), Type.Union([Type.String(), Type.Number()]))),
}, {additionalProperties: false});

/**
 * 与 `@notnotype/nb-ui/text` 的 `Text` 结构同构的跨端文字声明：
 * 既支持纯字面量字符串，也支持多语言字典 `{ "zh-CN": "...", "en-US": "..." }` 与插件文字引用。
 */
export const RadarTextSchema = Type.Union([
    Type.String(),
    RadarTextRefSchema,
    RadarLocaleMapSchema,
]);
export type RadarText = Static<typeof RadarTextSchema>;

/**
 * 提取可读字面量文字快照，在数据源注册入库时一并落盘（radar.data-layer 输出 2）：
 * 提供方插件停用或卸载后，历史切片与看板直接读取落盘快照，无需加载原插件代码也不会退化为裸翻译键。
 */
export function resolveRadarTextLiteral(text: RadarText, preferredLocale: string = "zh-CN"): string {
    if (typeof text === "string") return text;
    if ("kind" in text && text.kind === "text") {
        return text.key;
    }
    const map = text as Readonly<Record<string, string>>;
    const direct = map[preferredLocale] ?? map["zh-CN"] ?? map["en-US"];
    if (typeof direct === "string" && direct.trim() !== "") return direct;
    for (const val of Object.values(map)) {
        if (typeof val === "string" && val.trim() !== "") return val;
    }
    return "";
}

export const PLATFORM_ID_PATTERN = "^[a-z][a-z0-9_-]{1,31}$";
const PLATFORM_ID_RE = /^[a-z][a-z0-9_-]{1,31}$/u;

export type PlatformId = string;

export const KNOWN_PLATFORM_IDS = {
    fanqie: "fanqie",
    qidian: "qidian",
    jjwxc: "jjwxc",
    qimao: "qimao",
    ciweimao: "ciweimao",
    sfacg: "sfacg",
} as const;

export function isValidPlatformId(value: unknown): value is PlatformId {
    return typeof value === "string" && PLATFORM_ID_RE.test(value);
}

export const PlatformIdSchema = Type.String({pattern: PLATFORM_ID_PATTERN, minLength: 2, maxLength: 32});

export const NullableString = Type.Union([Type.String(), Type.Null()]);
export const NullableNumber = Type.Union([Type.Number(), Type.Null()]);
export const NullableInteger = Type.Union([Type.Integer(), Type.Null()]);

export const GenderChannelSchema = Type.Union([
    Type.Literal("male"),
    Type.Literal("female"),
    Type.Literal("mixed"),
]);
export type GenderChannel = Static<typeof GenderChannelSchema>;

export const AcquisitionModeSchema = Type.Union([
    Type.Literal("direct"),
    Type.Literal("cdp"),
    Type.Literal("manual"),
]);
export type AcquisitionMode = Static<typeof AcquisitionModeSchema>;

export const SerialStatusSchema = Type.Union([
    Type.Literal("ongoing"),
    Type.Literal("completed"),
    Type.Literal("hiatus"),
    Type.Literal("unknown"),
]);
export type SerialStatus = Static<typeof SerialStatusSchema>;

/** 通道能力声明（radar.data-layer 输入与前置条件 5，统一 kebab-case）。 */
export const CapabilitySupportSchema = Type.Union([
    Type.Literal("full"),
    Type.Literal("partial"),
    Type.Literal("cdp-only"),
    Type.Literal("auth-cdp-only"),
    Type.Literal("app-only-skipped"),
    Type.Literal("platform-chapter-centric"),
    Type.Literal("unsupported"),
]);
export type CapabilitySupport = Static<typeof CapabilitySupportSchema>;

export const DualChannelCapabilitySchema = Type.Object({
    direct: CapabilitySupportSchema,
    cdp: CapabilitySupportSchema,
}, {additionalProperties: false});
export type DualChannelCapability = Static<typeof DualChannelCapabilitySchema>;

/**
 * 分通道能力声明矩阵：
 * 既支持细粒度 `{ direct, cdp }` 双轨声明，也允许简写单值 `CapabilitySupport`（由 `normalizeDualChannelCapability` 归一）。
 */
export const FlexibleChannelCapabilitySchema = Type.Union([
    CapabilitySupportSchema,
    DualChannelCapabilitySchema,
]);
export type FlexibleChannelCapability = Static<typeof FlexibleChannelCapabilitySchema>;

export function normalizeDualChannelCapability(cap: FlexibleChannelCapability): DualChannelCapability {
    if (typeof cap !== "string") return cap;
    switch (cap) {
        case "full":
            return {direct: "full", cdp: "full"};
        case "partial":
            return {direct: "partial", cdp: "full"};
        case "cdp-only":
            return {direct: "cdp-only", cdp: "cdp-only"};
        case "auth-cdp-only":
            return {direct: "auth-cdp-only", cdp: "auth-cdp-only"};
        case "app-only-skipped":
            return {direct: "app-only-skipped", cdp: "app-only-skipped"};
        case "platform-chapter-centric":
            return {direct: "platform-chapter-centric", cdp: "platform-chapter-centric"};
        case "unsupported":
            return {direct: "unsupported", cdp: "unsupported"};
    }
}

export const PlatformCapabilitiesSchema = Type.Object({
    boards: FlexibleChannelCapabilitySchema,
    newBookLibrary: FlexibleChannelCapabilitySchema,
    bookDetail: FlexibleChannelCapabilitySchema,
    toc: FlexibleChannelCapabilitySchema,
    freeChapterContent: FlexibleChannelCapabilitySchema,
    vipChapterContent: FlexibleChannelCapabilitySchema,
    bookReviews: FlexibleChannelCapabilitySchema,
    chapterComments: FlexibleChannelCapabilitySchema,
    paragraphComments: FlexibleChannelCapabilitySchema,
    separatesAuthorNote: Type.Optional(Type.Boolean()),
    hasNativeSegmentId: Type.Optional(Type.Boolean()),
}, {additionalProperties: false});
export type PlatformCapabilities = Static<typeof PlatformCapabilitiesSchema>;

/** 运行子项终态枚举（radar.data-layer 输入与前置条件 5）。 */
export const ItemStatusSchema = Type.Union([
    Type.Literal("ok"),
    Type.Literal("partial"),
    Type.Literal("skipped"),
    Type.Literal("failed"),
    Type.Literal("cancelled"),
]);
export type ItemStatus = Static<typeof ItemStatusSchema>;

/** 子项跳过或失败原因码（radar.data-layer 输入与前置条件 5，统一 kebab-case）。 */
export const ReasonCodeSchema = Type.Union([
    Type.Literal("cdp-unavailable"),
    Type.Literal("auth-required"),
    Type.Literal("auth-expired"),
    Type.Literal("captcha-timeout"),
    Type.Literal("circuit-open"),
    Type.Literal("app-only-skipped"),
    Type.Literal("platform-chapter-centric"),
    Type.Literal("schema-drift"),
    Type.Literal("rate-limited"),
    Type.Literal("proxy-unsupported"),
    Type.Literal("network-error"),
    Type.Literal("budget-exceeded"),
    Type.Literal("source-revoked"),
    /** 这次的结果比当日已有的榜残或浅，已落库但没有生效。 */
    Type.Literal("kept-fuller-slice"),
]);
export type ReasonCode = Static<typeof ReasonCodeSchema>;
export type RadarSkipCode = ReasonCode;
export const RadarSkipCodeSchema = ReasonCodeSchema;

/**
 * 界面三层状态与恢复动作映射（radar.data-layer“失败与恢复”）：
 * 天然平台边界（`app-only-skipped` / `platform-chapter-centric`）固定映射为 `none`，
 * 界面只展示客观说明，严禁渲染无效的「重试」或「去登录」按钮。
 */
export type ReasonRecoveryAction =
    | "none"
    | "open-dedicated-chrome-login"
    | "manual-verify-then-retry-platform"
    | "enable-or-confirm-cdp"
    | "adjust-proxy-or-use-cdp"
    | "retry-item-later"
    | "use-manual-snapshot";

export function recoveryActionForReason(reason: ReasonCode | null): ReasonRecoveryAction {
    switch (reason) {
        case null:
        case "app-only-skipped":
        case "platform-chapter-centric":
        case "source-revoked":
        case "kept-fuller-slice":
            return "none";
        case "auth-required":
        case "auth-expired":
            return "open-dedicated-chrome-login";
        case "captcha-timeout":
        case "circuit-open":
            return "manual-verify-then-retry-platform";
        case "cdp-unavailable":
            return "enable-or-confirm-cdp";
        case "proxy-unsupported":
            return "adjust-proxy-or-use-cdp";
        case "schema-drift":
            return "use-manual-snapshot";
        case "rate-limited":
        case "network-error":
        case "budget-exceeded":
            return "retry-item-later";
    }
}

/** 覆盖四份 Radar Spec 全部失败表的模块级错误码。 */
export const RADAR_ERROR_CODES = [
    // radar.data-layer
    "duplicate-platform",
    "platform-owner-mismatch",
    "platform-unavailable",
    "invalid-endpoint",
    "cdp-unconfirmed-target",
    "cdp-unavailable",
    "auth-required",
    "captcha-timeout",
    "proxy-unsupported",
    "schema-drift",
    "invalid-snapshot",
    "not-a-board-snapshot",
    "database-locked",
    "unsupported-db-version",
    "insufficient-disk",
    // radar.corpus
    "work-not-found",
    "chapter-range-too-large",
    "incomplete-chapter-excluded",
    "unsafe-export-path",
    "export-path-disallowed-for-external",
    "content-too-large",
    "stale-revision",
    // radar.analytics
    "no-snapshots",
    "slice-not-found",
    "no-chapter-corpus",
    "operation-key-conflict",
    "vip-auth-not-granted",
    "invalid-filter",
    // radar.dashboard-ui
    "slice-expired",
    "cursor-invalid",
    "compare-incomparable",
    "chapter-locked-gap",
    "handoff-target-unavailable",
] as const;
export type RadarErrorCode = (typeof RADAR_ERROR_CODES)[number];

export type RadarFetchSuccess<T> = {
    readonly status: "ok" | "partial";
    readonly modeUsed: AcquisitionMode;
    readonly degradedFrom?: "direct";
    readonly data: T;
    readonly warnings: readonly string[];
    readonly partialMissingFields?: readonly string[];
};

export type RadarFetchFailure = {
    readonly status: "skipped" | "failed" | "cancelled";
    readonly code: ReasonCode | null;
    readonly message: string;
    readonly retryableWithCdp: boolean;
};

export type RadarFetchOutcome<T> = RadarFetchSuccess<T> | RadarFetchFailure;

export function isRadarFetchSuccess<T>(outcome: RadarFetchOutcome<T>): outcome is RadarFetchSuccess<T> {
    return outcome.status === "ok" || outcome.status === "partial";
}
