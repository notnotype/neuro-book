/**
 * 声明式指标描述符 `MetricDescriptor`、逐榜描述符 `RadarBoardDescriptor` 与纯声明式安全派生比率求值
 * （docs/specs/radar/data-layer.md 输入与前置条件 2、输出 1–3、14）。
 *
 * 严禁在 `MetricDescriptor` 中支持或执行任意脚本公式语言；派生比率仅支持 `derivedRatio` 声明的安全数值除法。
 */

import {Type} from "typebox";
import type {Static} from "typebox";
import {Value} from "typebox/value";

import {
    GenderChannelSchema,
    NullableInteger,
    NullableString,
    PlatformCapabilitiesSchema,
    PlatformIdSchema,
    RadarTextSchema,
    resolveRadarTextLiteral,
} from "./primitives";

export const MetricValueSchema = Type.Union([
    Type.Number(),
    Type.String({maxLength: 200}),
    Type.Boolean(),
    Type.Null(),
]);
export type MetricValue = Static<typeof MetricValueSchema>;
export type ExtraMetricsMap = Readonly<Record<string, MetricValue>>;

export const ExtraMetricsSchema = Type.Record(Type.String({minLength: 1, maxLength: 64}), MetricValueSchema);

export const MetricTemporalKindSchema = Type.Union([
    Type.Literal("rolling_gauge"),
    Type.Literal("cumulative"),
    Type.Literal("periodic_monthly"),
    Type.Literal("periodic_weekly"),
    Type.Literal("rank_only"),
]);
export type MetricTemporalKind = Static<typeof MetricTemporalKindSchema>;

export const MetricPrecisionKindSchema = Type.Union([
    Type.Literal("exact"),
    Type.Literal("estimated"),
    Type.Literal("lower_bound"),
    Type.Literal("range"),
]);
export type MetricPrecisionKind = Static<typeof MetricPrecisionKindSchema>;

export const MetricAllowedOpSchema = Type.Union([
    Type.Literal("sort"),
    Type.Literal("median"),
    Type.Literal("quantile"),
    Type.Literal("delta_abs"),
    Type.Literal("delta_pct"),
]);
export type MetricAllowedOp = Static<typeof MetricAllowedOpSchema>;

export const MetricValueKindSchema = Type.Union([
    Type.Literal("number"),
    Type.Literal("enum"),
    Type.Literal("boolean"),
    Type.Literal("text"),
]);
export type MetricValueKind = Static<typeof MetricValueKindSchema>;

export const MetricFormatSchema = Type.Union([
    Type.Literal("integer"),
    Type.Literal("compact"),
    Type.Literal("percent"),
    Type.Literal("ratio"),
    Type.Literal("decimal"),
    Type.Literal("text"),
]);
export type MetricFormatKind = Static<typeof MetricFormatSchema>;

export const DerivedRatioSpecSchema = Type.Object({
    numerator: Type.String({minLength: 1, maxLength: 64}),
    denominator: Type.String({minLength: 1, maxLength: 64}),
    scale: Type.Optional(Type.Number({exclusiveMinimum: 0, maximum: 1_000_000})),
}, {additionalProperties: false});
export type DerivedRatioSpec = Static<typeof DerivedRatioSpecSchema>;

export const MetricDescriptorSchema = Type.Object({
    key: Type.String({pattern: "^[a-z][a-z0-9_]{0,63}$"}),
    label: RadarTextSchema,
    unit: Type.Optional(Type.String({maxLength: 24})),
    valueKind: Type.Optional(MetricValueKindSchema),
    format: MetricFormatSchema,
    percentScale: Type.Optional(Type.Union([Type.Literal(1), Type.Literal(100)])),
    temporalKind: MetricTemporalKindSchema,
    higherIsBetter: Type.Optional(Type.Boolean()),
    precisionKind: Type.Optional(MetricPrecisionKindSchema),
    primary: Type.Optional(Type.Boolean()),
    metricGroup: Type.String({minLength: 1, maxLength: 64}),
    allowedOps: Type.Optional(Type.Array(MetricAllowedOpSchema)),
    derivedRatio: Type.Optional(DerivedRatioSpecSchema),
    enumLabels: Type.Optional(Type.Record(Type.String({minLength: 1, maxLength: 64}), RadarTextSchema)),
    description: Type.Optional(Type.String({maxLength: 240})),
}, {additionalProperties: false});
export type MetricDescriptor = Static<typeof MetricDescriptorSchema>;

/**
 * 纯声明式安全派生比率计算（radar.data-layer 输入与前置条件 2、radar.dashboard-ui 输出 4）：
 * - 零动态表达式执行；
 * - 支持 `denominator === "word_count_10k"`（按 `wordCount / 10000` 计算，字数 `<= 0` 或缺失时返回 `null`，绝不强钳制为 1）；
 * - 分母缺失、非有限数或 `<= 0` 时返回 `null`。
 */
export function evaluateDerivedRatio(
    spec: DerivedRatioSpec,
    metrics: ExtraMetricsMap,
    wordCount: number | null,
): number | null {
    const rawNum = metrics[spec.numerator];
    if (typeof rawNum !== "number" || !Number.isFinite(rawNum)) return null;

    let denom: number | null = null;
    if (spec.denominator === "word_count_10k") {
        if (typeof wordCount === "number" && Number.isFinite(wordCount) && wordCount > 0) {
            denom = wordCount / 10_000;
        }
    } else {
        const rawDenom = metrics[spec.denominator];
        if (typeof rawDenom === "number" && Number.isFinite(rawDenom) && rawDenom > 0) {
            denom = rawDenom;
        }
    }
    if (denom === null || denom <= 0) return null;

    const scale = spec.scale ?? 1;
    if (!Number.isFinite(scale) || scale <= 0) return null;
    const value = (rawNum / denom) * scale;
    return Number.isFinite(value) ? Math.round(value * 10_000) / 10_000 : null;
}

/** 根据平台 `MetricDescriptor[]` 为作品指标字典补算全部声明式派生比率列。 */
export function materializeDerivedMetrics(
    descriptors: readonly MetricDescriptor[],
    metrics: ExtraMetricsMap,
    wordCount: number | null,
): Record<string, MetricValue> {
    const out: Record<string, MetricValue> = {...metrics};
    for (const desc of descriptors) {
        if (desc.derivedRatio !== undefined) {
            out[desc.key] = evaluateDerivedRatio(desc.derivedRatio, out, wordCount);
        }
    }
    return out;
}

export const BoardEndpointKindSchema = Type.Union([
    Type.Literal("mobile"),
    Type.Literal("pc"),
    Type.Literal("api"),
    Type.Literal("app_cdn"),
    Type.Literal("hybrid"),
]);
export type BoardEndpointKind = Static<typeof BoardEndpointKindSchema>;

export const BoardKindSchema = Type.Union([
    Type.Literal("rank"),
    Type.Literal("new_rank"),
    Type.Literal("rookie_author_rank"),
    Type.Literal("library_new"),
    Type.Literal("finished_rank"),
]);
export type BoardKind = Static<typeof BoardKindSchema>;

export const BoardPeriodKindSchema = Type.Union([
    Type.Literal("daily_rolling"),
    Type.Literal("monthly_reset"),
    Type.Literal("weekly_reset"),
    Type.Literal("quarterly_reset"),
    Type.Literal("all_time"),
]);
export type BoardPeriodKind = Static<typeof BoardPeriodKindSchema>;

export const BoardResetRuleSchema = Type.Object({
    timezone: Type.String({minLength: 1, maxLength: 64}),
    dayOfMonth: Type.Optional(Type.Integer({minimum: 1, maximum: 28})),
    dayOfWeek: Type.Optional(Type.Integer({minimum: 0, maximum: 6})),
    hour: Type.Optional(Type.Integer({minimum: 0, maximum: 23})),
}, {additionalProperties: false});
export type BoardResetRule = Static<typeof BoardResetRuleSchema>;

export const RadarBoardDescriptorSchema = Type.Object({
    boardId: Type.String({minLength: 3, maxLength: 96}),
    platform: PlatformIdSchema,
    aliases: Type.Optional(Type.Array(Type.String({minLength: 1, maxLength: 96}))),
    displayName: RadarTextSchema,
    endpointKind: BoardEndpointKindSchema,
    boardKind: BoardKindSchema,
    referenceMainBoardId: Type.Optional(Type.String({minLength: 3, maxLength: 96})),
    genderChannel: GenderChannelSchema,
    metricGroup: Type.Optional(Type.String({minLength: 1, maxLength: 64})),
    primaryMetricKey: NullableString,
    requiredFields: Type.Array(Type.String({minLength: 1, maxLength: 48}), {minItems: 1}),
    optionalFields: Type.Optional(Type.Array(Type.String({minLength: 1, maxLength: 48}))),
    periodKind: BoardPeriodKindSchema,
    resetRule: Type.Optional(BoardResetRuleSchema),
    minExpectedItems: Type.Integer({minimum: 1, maximum: 5000}),
    plannedDepth: Type.Optional(Type.Integer({minimum: 1, maximum: 5000})),
    perGenreCap: Type.Optional(NullableInteger),
    sparseThreshold: Type.Optional(Type.Integer({minimum: 1, maximum: 100})),
    eligibilityNote: Type.Optional(Type.String({maxLength: 240})),
    preferredMode: Type.Union([Type.Literal("direct"), Type.Literal("cdp")]),
    fallbackMode: Type.Optional(Type.Union([Type.Literal("cdp"), Type.Null()])),
    authLoginUrl: Type.Optional(Type.String({maxLength: 500})),
    sourceUrl: Type.Optional(Type.String({maxLength: 500})),
    /** 为 `false` 时（如起点实时更新流 `update`）作为可选流目录展示，默认不混入热度排行榜聚合。 */
    includeInHeatAggregation: Type.Optional(Type.Boolean()),
    descriptorVersion: Type.Integer({minimum: 1}),
}, {additionalProperties: false});
export type RadarBoardDescriptor = Static<typeof RadarBoardDescriptorSchema>;

export const StoredLiteralSnapshotSchema = Type.Object({
    platformDisplayName: Type.String(),
    boardLabels: Type.Record(Type.String(), Type.String()),
    metricLabels: Type.Record(Type.String(), Type.Object({
        label: Type.String(),
        unit: Type.String(),
        enumLabels: Type.Optional(Type.Record(Type.String(), Type.String())),
    }, {additionalProperties: false})),
}, {additionalProperties: false});
export type StoredLiteralSnapshot = Static<typeof StoredLiteralSnapshotSchema>;

export const RadarSourceDeclarationSchema = Type.Object({
    platform: PlatformIdSchema,
    displayName: RadarTextSchema,
    homepageUrl: Type.Optional(Type.String({maxLength: 500})),
    primaryHeatMetric: NullableString,
    metrics: Type.Array(MetricDescriptorSchema),
    boards: Type.Array(RadarBoardDescriptorSchema),
    capabilities: PlatformCapabilitiesSchema,
}, {additionalProperties: false});
export type RadarSourceDeclaration = Static<typeof RadarSourceDeclarationSchema>;

export function buildDeclarationLiteralSnapshot(
    decl: RadarSourceDeclaration,
    locale: string = "zh-CN",
): StoredLiteralSnapshot {
    const boardLabels: Record<string, string> = {};
    for (const b of decl.boards) {
        boardLabels[b.boardId] = resolveRadarTextLiteral(b.displayName, locale) || b.boardId;
    }
    const metricLabels: StoredLiteralSnapshot["metricLabels"] = {};
    for (const m of decl.metrics) {
        const enumLabels: Record<string, string> = {};
        if (m.enumLabels !== undefined) {
            for (const [k, v] of Object.entries(m.enumLabels)) {
                enumLabels[k] = resolveRadarTextLiteral(v, locale) || k;
            }
        }
        metricLabels[m.key] = {
            label: resolveRadarTextLiteral(m.label, locale) || m.key,
            unit: m.unit ?? "",
            ...(Object.keys(enumLabels).length > 0 ? {enumLabels} : {}),
        };
    }
    return {
        platformDisplayName: resolveRadarTextLiteral(decl.displayName, locale) || decl.platform,
        boardLabels,
        metricLabels,
    };
}

export function isValidRadarSourceDeclaration(value: unknown): value is RadarSourceDeclaration {
    if (!Value.Check(RadarSourceDeclarationSchema, value)) return false;
    const metricKeys = new Set<string>();
    for (const m of value.metrics) {
        if (metricKeys.has(m.key)) return false;
        metricKeys.add(m.key);
        if (m.format === "percent" && m.percentScale !== undefined && m.percentScale !== 1 && m.percentScale !== 100) {
            return false;
        }
    }
    for (const m of value.metrics) {
        if (m.derivedRatio !== undefined) {
            if (!metricKeys.has(m.derivedRatio.numerator)) return false;
            if (m.derivedRatio.denominator !== "word_count_10k" && !metricKeys.has(m.derivedRatio.denominator)) {
                return false;
            }
        }
    }
    const boardIds = new Set<string>();
    for (const b of value.boards) {
        if (b.platform !== value.platform) return false;
        if (boardIds.has(b.boardId)) return false;
        boardIds.add(b.boardId);
        if (b.primaryMetricKey !== null && !metricKeys.has(b.primaryMetricKey)) return false;
    }
    if (value.primaryHeatMetric !== null && !metricKeys.has(value.primaryHeatMetric)) return false;
    return true;
}

/**
 * 按 `RadarBoardDescriptor.resetRule` 声明的源站时区与清零边界独立计算 `sourcePeriodKey`（radar.data-layer 术语与参与者、输出 12/14）：
 * 严禁用本机本地午夜推断源站周期清零边界。
 */
export function computeSourcePeriodKey(
    observedAt: number | string | Date,
    periodKind: BoardPeriodKind,
    resetRule?: BoardResetRule,
): string {
    if (periodKind === "all_time") return "all_time";
    const date = observedAt instanceof Date
        ? observedAt
        : typeof observedAt === "number"
            ? new Date(observedAt)
            : new Date(observedAt);
    const validDate = Number.isNaN(date.getTime()) ? new Date() : date;

    const tz = resetRule?.timezone || "Asia/Shanghai";
    const resetHour = resetRule?.hour ?? 0;
    // 将观测时刻向回平移 resetHour 小时，使得清零时刻之前仍归属上一周期
    const shifted = new Date(validDate.getTime() - resetHour * 3_600_000);

    let y = shifted.getUTCFullYear();
    let m = shifted.getUTCMonth() + 1;
    let d = shifted.getUTCDate();
    try {
        const parts = new Intl.DateTimeFormat("en-CA", {
            timeZone: tz,
            year: "numeric",
            month: "2-digit",
            day: "2-digit",
        }).formatToParts(shifted);
        y = Number(parts.find((p) => p.type === "year")?.value ?? y);
        m = Number(parts.find((p) => p.type === "month")?.value ?? m);
        d = Number(parts.find((p) => p.type === "day")?.value ?? d);
    } catch {
        // 非法时区标识回退 UTC 日历分量
    }

    const pad2 = (n: number) => String(n).padStart(2, "0");

    if (periodKind === "daily_rolling") {
        return `${String(y)}-${pad2(m)}-${pad2(d)}`;
    }

    if (periodKind === "monthly_reset") {
        const resetDay = resetRule?.dayOfMonth ?? 1;
        if (d < resetDay) {
            if (m === 1) {
                return `${String(y - 1)}-12`;
            }
            return `${String(y)}-${pad2(m - 1)}`;
        }
        return `${String(y)}-${pad2(m)}`;
    }

    if (periodKind === "quarterly_reset") {
        const q = Math.floor((m - 1) / 3) + 1;
        return `${String(y)}-Q${String(q)}`;
    }

    // weekly_reset：按指定星期起点（缺省周一 = 1）计算周期起始日 `YYYY-W<起始MM-DD>`
    const anchorUtc = new Date(Date.UTC(y, m - 1, d));
    const dow = anchorUtc.getUTCDay(); // 0=Sun..6=Sat
    const resetDow = resetRule?.dayOfWeek ?? 1;
    const diff = (dow - resetDow + 7) % 7;
    const weekStart = new Date(anchorUtc.getTime() - diff * 86_400_000);
    return `${String(weekStart.getUTCFullYear())}-W${pad2(weekStart.getUTCMonth() + 1)}${pad2(weekStart.getUTCDate())}`;
}
