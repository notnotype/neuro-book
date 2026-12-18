/**
 * `cosmos.collectors.bilibili` 公开合同：页内二维码扫码登录、WBI 签名与首页推荐/关注动态双流采集。
 *
 * 安全约束：`SESSDATA`、`bili_jct`、`buvid3`、`refresh_token` 与真实 UID 只进 `cosmos.secrets`，
 * 视图、数据库与日志只出现昵称与脱敏 UID（`uid_***123`）。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";

export const BILIBILI_SECRET_REF = "sec_bilibili_session";

export const BILIBILI_SETTING_KEYS = {
    passportBase: "bilibili.passportBase",
    apiBase: "bilibili.apiBase",
    tickSeconds: "bilibili.tickSeconds",
    requestTimeoutSeconds: "bilibili.requestTimeoutSeconds",
} as const;

export const DEFAULT_BILIBILI_PASSPORT_BASE = "https://passport.bilibili.com";
export const DEFAULT_BILIBILI_API_BASE = "https://api.bilibili.com";
export const DEFAULT_BILIBILI_INTERVAL_MINUTES = 30;
export const MIN_BILIBILI_INTERVAL_MINUTES = 15;

export type BilibiliStreamKind = "rcmd" | "dynamic";

export interface BilibiliQrCodeView {
    readonly qrcodeKey: string;
    readonly url: string;
    readonly svg: string;
    readonly expiresAt: number;
}

export interface BilibiliQrPollView {
    readonly status: "waiting" | "scanned" | "confirmed" | "expired" | "error";
    readonly loggedIn: boolean;
    readonly nickname: string | null;
    readonly maskedUid: string | null;
    readonly message: string;
}

export interface BilibiliProbeResult {
    readonly ok: boolean;
    readonly loggedIn: boolean;
    readonly nickname: string | null;
    readonly maskedUid: string | null;
    readonly latencyMs: number;
    readonly message: string;
}

export interface BilibiliStreamView {
    readonly id: string;
    readonly stream: BilibiliStreamKind;
    readonly name: string;
    readonly enabled: boolean;
    readonly lastRunAt: number | null;
    readonly lastError: string | null;
    readonly itemCount: number;
}

export interface BilibiliStatusView {
    readonly loggedIn: boolean;
    readonly nickname: string | null;
    readonly maskedUid: string | null;
    readonly rcmdEnabled: boolean;
    readonly dynamicEnabled: boolean;
    readonly fetchAiSummary: boolean;
    readonly intervalMinutes: number;
    readonly streams: readonly BilibiliStreamView[];
}

export interface BilibiliStreamCollectResult {
    readonly stream: BilibiliStreamKind;
    readonly status: "succeeded" | "failed" | "skipped";
    readonly reason: string | null;
    readonly fetched: number;
    readonly created: number;
    readonly updated: number;
    readonly duplicates: number;
}

export interface BilibiliCollectResult {
    readonly status: "succeeded" | "failed" | "skipped";
    readonly reason: string | null;
    readonly streams: readonly BilibiliStreamCollectResult[];
}

export const BilibiliConfigPatchSchema = Type.Object({
    rcmdEnabled: Type.Optional(Type.Boolean()),
    dynamicEnabled: Type.Optional(Type.Boolean()),
    fetchAiSummary: Type.Optional(Type.Boolean()),
    intervalMinutes: Type.Optional(Type.Integer({minimum: MIN_BILIBILI_INTERVAL_MINUTES, maximum: 1440})),
}, {additionalProperties: false});

export type BilibiliConfigPatch = Static<typeof BilibiliConfigPatchSchema>;

export const BilibiliCollectBodySchema = Type.Object({
    stream: Type.Optional(Type.Union([Type.Literal("rcmd"), Type.Literal("dynamic"), Type.Literal("all")])),
}, {additionalProperties: false});

export interface CosmosBilibiliService {
    status(): Promise<BilibiliStatusView>;
    updateConfig(patch: BilibiliConfigPatch): Promise<BilibiliStatusView>;
    generateQrCode(): Promise<BilibiliQrCodeView>;
    pollQrCode(qrcodeKey: string): Promise<BilibiliQrPollView>;
    probe(): Promise<BilibiliProbeResult>;
    logout(): Promise<{readonly loggedIn: false}>;
    collect(stream?: "rcmd" | "dynamic" | "all", trigger?: "manual" | "schedule"): Promise<BilibiliCollectResult>;
    collectDue(): Promise<BilibiliCollectResult>;
    hasDue(): Promise<boolean>;
}

export const cosmosBilibiliKey: ServiceKey<CosmosBilibiliService> = defineServiceKey<CosmosBilibiliService>("cosmos.collectors.bilibili/bilibili");
