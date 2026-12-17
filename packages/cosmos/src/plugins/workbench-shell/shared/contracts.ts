/**
 * `cosmos.workbench-shell` 公开合同：
 * - 浏览器根界面服务键 `cosmosWorkbenchRootKey`；
 * - 可插拔首页信息流贡献点 `cosmos.feed-layouts`（`FeedLayoutRegistration`）；
 * - 远程合同 `cosmos.workbench-shell/shell`（获取 Watchdog 值守状态与工作台信息流条目）。
 */

import type {Component} from "vue";
import {Type} from "typebox";
import type {Static} from "typebox";

import type {ContributionPointDefinition} from "@notnotype/nb-runtime/plugins";
import {defineRemoteService} from "@notnotype/nb-runtime/remote";
import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";

export const FEED_LAYOUTS_POINT = "cosmos.feed-layouts";

export const feedLayoutsPoint: ContributionPointDefinition = {
    id: FEED_LAYOUTS_POINT,
    implementation: "required",
    schema: Type.Object({
        label: Type.String({minLength: 1}),
        description: Type.Optional(Type.String()),
        order: Type.Optional(Type.Number()),
    }),
};

export const FeedCardKindSchema = Type.Union([
    Type.Literal("headline_note"),
    Type.Literal("deep_article"),
    Type.Literal("interactive_brief"),
]);

export const SignalLevelSchema = Type.Union([
    Type.Literal("normal"),
    Type.Literal("watch"),
    Type.Literal("alert"),
]);

export const FeedEvidenceSchema = Type.Object({
    itemId: Type.String(),
    sourceName: Type.String(),
    quote: Type.String(),
}, {additionalProperties: false});

export const FeedSafeHtmlSchema = Type.Object({
    headline: Type.String(),
    summary: Type.String(),
    html: Type.String(),
    htmlSha256: Type.String(),
    evidence: Type.Array(FeedEvidenceSchema),
}, {additionalProperties: false});

export const FeedCardItemSchema = Type.Object({
    id: Type.String(),
    cardKind: FeedCardKindSchema,
    signalLevel: SignalLevelSchema,
    sourceKind: Type.Union([Type.Literal("rss"), Type.Literal("qq_group"), Type.Literal("manual")]),
    sourceLabel: Type.String(),
    publishedLabel: Type.String(),
    title: Type.String(),
    excerpt: Type.String(),
    tags: Type.Array(Type.String()),
    /** R6 锁定两层阅读：第一层导读 */
    guide: Type.String(),
    /** R6 锁定两层阅读：第二层纯原文（多段文本） */
    originalParagraphs: Type.Array(Type.String()),
    /** 可选：经 parse5 fail-closed 校验的安全 HTML 简报 */
    safeHtml: Type.Optional(FeedSafeHtmlSchema),
}, {additionalProperties: false});

export type FeedCardItem = Static<typeof FeedCardItemSchema>;

export const WatchdogChannelSchema = Type.Object({
    id: Type.String(),
    name: Type.String(),
    status: Type.Union([Type.Literal("healthy"), Type.Literal("standby"), Type.Literal("degraded")]),
    detail: Type.String(),
}, {additionalProperties: false});

export const WatchdogStatusSchema = Type.Object({
    state: Type.Union([Type.Literal("watching"), Type.Literal("idle"), Type.Literal("degraded")]),
    summary: Type.String(),
    activeSources: Type.Integer(),
    lastBeatIso: Type.String(),
    nextCheckSeconds: Type.Integer(),
    channels: Type.Array(WatchdogChannelSchema),
}, {additionalProperties: false});

export type WatchdogStatus = Static<typeof WatchdogStatusSchema>;

export const WorkbenchShellPayloadSchema = Type.Object({
    watchdog: WatchdogStatusSchema,
    items: Type.Array(FeedCardItemSchema),
    mode: Type.Union([Type.Literal("sample"), Type.Literal("empty")]),
}, {additionalProperties: false});

export type WorkbenchShellPayload = Static<typeof WorkbenchShellPayloadSchema>;

/** 首页信息流布局注册合同：未来插件可通过 `cosmos.feed-layouts` 注册多套首页布局。 */
export interface FeedLayoutRegistration {
    readonly id: string;
    readonly label: string;
    readonly description: string;
    readonly order: number;
    readonly component: Component;
}

export interface WorkbenchRoot {
    readonly component: Component;
    readonly props: Record<string, unknown>;
}

export const cosmosWorkbenchRootKey: ServiceKey<WorkbenchRoot> = defineServiceKey<WorkbenchRoot>("cosmos.workbench-shell/root");

export const cosmosWorkbenchContract = defineRemoteService({
    id: "cosmos.workbench-shell/shell",
    version: 1,
    provider: "server",
    callers: ["browser"],
    methods: {
        getState: {
            effect: "read",
            input: Type.Object({
                mode: Type.Optional(Type.Union([Type.Literal("sample"), Type.Literal("empty")])),
            }),
            output: WorkbenchShellPayloadSchema,
            errors: {},
        },
    },
});
