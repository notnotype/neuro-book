/**
 * 市场交给界面与 Agent 工具的数据与失败码（docs/specs/runtime/plugin-marketplace.md 输出 14、15 与“边界与兼容”）：市场源的状态、
 * 搜索结果的一项、失败码的详情。应用的插件页用它们定义自己的远程合同，后端的搜索（`backend/markets/search.ts`）直接产出它们。
 */

import {ContributionSummarySchema} from "@notnotype/nb-plugin-format/package";
import {Type} from "typebox";
import type {Static} from "typebox";

import {FailureDetail, PendingChangeSchema} from "./types";

/** 市场源此刻的状态（Spec“状态与转换”）：尚未开放、最新、旧副本、失败。 */
export const MarketStateSchema = Type.Union([Type.Literal("unavailable"), Type.Literal("fresh"), Type.Literal("stale"), Type.Literal("failed")]);

/** 一个市场源的状态。时刻是毫秒；没取到过索引时显示名、插件数与取得时刻都是 null。 */
export const MarketStatusSchema = Type.Object({
    key: Type.String({minLength: 1}),
    url: Type.String({minLength: 1}),
    official: Type.Boolean(),
    /** 第三方市场总是启用（停用等于移除）。 */
    enabled: Type.Boolean(),
    state: MarketStateSchema,
    displayName: Type.Union([Type.String(), Type.Null()]),
    addedAt: Type.Union([Type.String(), Type.Null()]),
    /** 最近一次成功取得（或确认没变）的时刻。 */
    fetchedAt: Type.Union([Type.Number(), Type.Null()]),
    pluginCount: Type.Union([Type.Integer({minimum: 0}), Type.Null()]),
    /** 最近一次成功刷新里被跳过的项数。 */
    problems: Type.Integer({minimum: 0}),
    /** 最近一次刷新失败的原因（状态为旧副本或失败时）。 */
    error: Type.Union([Type.Object({code: Type.String(), detail: Type.String()}, {additionalProperties: false}), Type.Null()]),
}, {additionalProperties: false});

export type MarketStatusWire = Static<typeof MarketStatusSchema>;

/** 一次刷新里一个市场的结果；`unavailable` 官方站未开放（没有发请求），`disabled` 官方市场被停用。 */
export const RefreshResultSchema = Type.Union([
    Type.Object({key: Type.String({minLength: 1}), ok: Type.Literal(true), kind: Type.Union([Type.Literal("updated"), Type.Literal("not-modified")]), pluginCount: Type.Integer({minimum: 0}), problems: Type.Array(Type.String()), fetchedAt: Type.Number()}, {additionalProperties: false}),
    Type.Object({key: Type.String({minLength: 1}), ok: Type.Literal(true), kind: Type.Union([Type.Literal("unavailable"), Type.Literal("disabled")])}, {additionalProperties: false}),
    Type.Object({key: Type.String({minLength: 1}), ok: Type.Literal(false), code: Type.String({minLength: 1}), detail: Type.String()}, {additionalProperties: false}),
]);

export type RefreshResultWire = Static<typeof RefreshResultSchema>;

/** 一个版本与它对宿主的要求。`missing` 是这一份宿主没有的宿主特性（docs/specs/runtime/plugin-manifest.md 的术语），没缺的不写。 */
const VersionRequirement = Type.Object({version: Type.String({minLength: 1}), engines: Type.String({minLength: 1}), missing: Type.Optional(Type.Array(Type.String({minLength: 1})))}, {additionalProperties: false});

/**
 * 搜索与浏览结果的一项：一个市场里的一个插件。同一个 id 在几个市场里都有时各出一项，界面按 `market` 区分。
 *
 * - `latest`：最新兼容版本（不含预发布与被封禁的）；`engines` 是它要求的应用版本范围。`contributes` 是它的贡献摘要。
 * - `newestIncompatible`：比 `latest` 更新、但当前应用版本不兼容的最新版本（没有 `latest` 时是全部里最新的不兼容版本）。
 *   界面写“要求更新应用”并去掉安装按钮的条件是 `latest` 为 null，不是它非 null。
 * - `installed`：这个 id 登记过（含待生效的安装与卸载）：`version` 是登记表里的版本（运行中的，没有运行实例时是目标版本），
 *   `pending` 同插件列表（界面写“重启后安装”等），`fromThisMarket` 为假表示装的是别处的同名插件（来源不是这个市场）。
 */
export const MarketSearchItemSchema = Type.Object({
    id: Type.String({minLength: 1}),
    /** 索引写的显示名；没写为 null，界面退回 id。 */
    displayName: Type.Union([Type.String(), Type.Null()]),
    description: Type.Union([Type.String(), Type.Null()]),
    market: Type.Object({key: Type.String({minLength: 1}), displayName: Type.Union([Type.String(), Type.Null()]), official: Type.Boolean()}, {additionalProperties: false}),
    /** 索引自称的发布者（不是认证过的发布者）。 */
    publisher: Type.Union([Type.Object({name: Type.String({minLength: 1}), url: Type.Optional(Type.String({minLength: 1}))}, {additionalProperties: false}), Type.Null()]),
    repository: Type.Union([Type.String({minLength: 1}), Type.Null()]),
    latest: Type.Union([VersionRequirement, Type.Null()]),
    contributes: Type.Union([ContributionSummarySchema, Type.Null()]),
    newestIncompatible: Type.Union([VersionRequirement, Type.Null()]),
    installed: Type.Union([
        Type.Object({version: Type.String({minLength: 1}), pending: Type.Array(PendingChangeSchema), fromThisMarket: Type.Boolean()}, {additionalProperties: false}),
        Type.Null(),
    ]),
}, {additionalProperties: false});

export type MarketSearchItem = Static<typeof MarketSearchItemSchema>;

/** 搜索与浏览的结果：`items` 已按排序截到上限，`total` 是截之前的命中数（界面据此写“还有更多”）。 */
export const MarketSearchOutputSchema = Type.Object({items: Type.Array(MarketSearchItemSchema), total: Type.Integer({minimum: 0})}, {additionalProperties: false});

export type MarketSearchOutput = Static<typeof MarketSearchOutputSchema>;

/**
 * 市场方法的失败码（plugin-marketplace 的“失败与恢复”），按方法分组，调用方的联合类型里没有不可能的分支。
 * `market-unreachable`、`index-invalid`、两个签名的码、`market-exists`、`source-invalid`、`public-key-invalid` 只在添加时出现；刷新失败不是方法的失败，记在各市场的结果里。
 */
export const marketsFileFailureDetails = {"markets-file-failed": FailureDetail} as const;
export const marketAddFailureDetails = {
    "market-unreachable": FailureDetail,
    "index-invalid": FailureDetail,
    "index-signature-invalid": FailureDetail,
    "index-expired": FailureDetail,
    "market-exists": FailureDetail,
    "source-invalid": FailureDetail,
    "public-key-invalid": FailureDetail,
    "markets-file-failed": FailureDetail,
} as const;
export const marketRemoveFailureDetails = {
    "market-missing": FailureDetail,
    "market-official": FailureDetail,
    "markets-file-failed": FailureDetail,
} as const;
export const marketBrowseFailureDetails = {"market-missing": FailureDetail, "markets-file-failed": FailureDetail} as const;
