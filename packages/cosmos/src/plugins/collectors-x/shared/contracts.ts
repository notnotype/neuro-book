/**
 * `cosmos.collectors.x` 公开合同：加密 `auth_token`/`ct0` 配置、GraphQL `For You` / `Following` 双流采集、
 * 强制低频轮询（≥30 分钟）与 401/403/226/429 即刻熔断护栏。
 *
 * 安全约束：`auth_token`、`ct0`（及可选代理 URL）只加密存于 `cosmos.secrets`，响应、SQLite 与日志永不回显明文。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";

export const X_SECRET_REF = "sec_x_session";

export const X_SETTING_KEYS = {
    apiBase: "x.apiBase",
    homeTimelineQueryId: "x.homeTimelineQueryId",
    homeLatestTimelineQueryId: "x.homeLatestTimelineQueryId",
    tickSeconds: "x.tickSeconds",
    requestTimeoutSeconds: "x.requestTimeoutSeconds",
} as const;

export const DEFAULT_X_API_BASE = "https://x.com";
export const DEFAULT_X_INTERVAL_MINUTES = 30;
export const MIN_X_INTERVAL_MINUTES = 30;

export type XStreamKind = "for_you" | "following";

export interface XStreamView {
    readonly id: string;
    readonly stream: XStreamKind;
    readonly name: string;
    readonly enabled: boolean;
    readonly lastRunAt: number | null;
    readonly lastError: string | null;
    readonly itemCount: number;
}

export interface XStatusView {
    readonly configured: boolean;
    readonly screenName: string | null;
    readonly hasProxy: boolean;
    readonly proxyHost: string | null;
    readonly forYouEnabled: boolean;
    readonly followingEnabled: boolean;
    readonly intervalMinutes: number;
    readonly paused: boolean;
    readonly pausedCode: string | null;
    readonly pausedReason: string | null;
    readonly pausedAt: number | null;
    readonly streams: readonly XStreamView[];
}

export interface XProbeResult {
    readonly ok: boolean;
    readonly configured: boolean;
    readonly loggedIn: boolean;
    readonly screenName: string | null;
    readonly latencyMs: number;
    readonly status: "ok" | "unconfigured" | "auth_failed" | "risk_paused" | "network_error";
    readonly paused: boolean;
    readonly message: string;
}

export interface XStreamCollectResult {
    readonly stream: XStreamKind;
    readonly status: "succeeded" | "failed" | "skipped" | "paused";
    readonly reason: string | null;
    readonly fetched: number;
    readonly created: number;
    readonly updated: number;
    readonly duplicates: number;
}

export interface XCollectResult {
    readonly status: "succeeded" | "failed" | "skipped" | "paused";
    readonly reason: string | null;
    readonly streams: readonly XStreamCollectResult[];
}

export const XCredentialsBodySchema = Type.Object({
    authToken: Type.String({minLength: 4, maxLength: 512}),
    ct0: Type.String({minLength: 4, maxLength: 512}),
    proxyUrl: Type.Optional(Type.Union([Type.String({maxLength: 512}), Type.Null()])),
}, {additionalProperties: false});

export type XCredentialsInput = Static<typeof XCredentialsBodySchema>;

export const XConfigPatchSchema = Type.Object({
    forYouEnabled: Type.Optional(Type.Boolean()),
    followingEnabled: Type.Optional(Type.Boolean()),
    intervalMinutes: Type.Optional(Type.Integer({minimum: MIN_X_INTERVAL_MINUTES, maximum: 1440})),
}, {additionalProperties: false});

export type XConfigPatch = Static<typeof XConfigPatchSchema>;

export const XCollectBodySchema = Type.Object({
    stream: Type.Optional(Type.Union([Type.Literal("for_you"), Type.Literal("following"), Type.Literal("all")])),
}, {additionalProperties: false});

export interface CosmosXService {
    status(): Promise<XStatusView>;
    updateConfig(patch: XConfigPatch): Promise<XStatusView>;
    setCredentials(input: XCredentialsInput): Promise<XStatusView>;
    clearCredentials(): Promise<{readonly configured: false}>;
    probe(): Promise<XProbeResult>;
    collect(stream?: "for_you" | "following" | "all", trigger?: "manual" | "schedule"): Promise<XCollectResult>;
    collectDue(): Promise<XCollectResult>;
    hasDue(): Promise<boolean>;
}

export const cosmosXKey: ServiceKey<CosmosXService> = defineServiceKey<CosmosXService>("cosmos.collectors.x/x");
