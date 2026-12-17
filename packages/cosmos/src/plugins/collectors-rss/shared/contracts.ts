/**
 * `cosmos.collectors.rss` 公开合同：进程内服务键、HTTP 请求体 schema 与探活 / 采集结果形状。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";

export const RSS_SETTING_KEYS = {
    rsshubBase: "rss.rsshubBase",
    tickSeconds: "rss.tickSeconds",
    requestTimeoutSeconds: "rss.requestTimeoutSeconds",
} as const;

export const DEFAULT_RSSHUB_BASE = "http://127.0.0.1:1200";
export const DEFAULT_INTERVAL_MINUTES = 30;

export type RssProbeStatus = "ok" | "not_modified" | "http_error" | "parse_error" | "network_error" | "invalid_url";

export interface RssProbeResult {
    readonly ok: boolean;
    readonly status: RssProbeStatus;
    readonly httpStatus: number | null;
    readonly latencyMs: number;
    readonly format: string | null;
    readonly feedTitle: string | null;
    readonly itemCount: number;
    /** 最近几条标题（已去 HTML、截断），供配置页确认订阅源对不对。 */
    readonly latestTitles: readonly string[];
    /** 脱敏后的说明：不含密钥、令牌与请求头。 */
    readonly message: string;
}

export type RssCollectStatus = "succeeded" | "not_modified" | "failed" | "skipped";

export interface RssCollectResult {
    readonly sourceId: string;
    readonly status: RssCollectStatus;
    readonly reason: string | null;
    readonly fetched: number;
    readonly created: number;
    readonly updated: number;
    readonly duplicates: number;
    readonly runId: string | null;
}

export interface RssSourceView {
    readonly id: string;
    readonly name: string;
    readonly enabled: boolean;
    readonly url: string;
    readonly rsshubRoute: string | null;
    readonly intervalMinutes: number;
    readonly tags: readonly string[];
    readonly hasAuth: boolean;
    readonly lastRunAt: number | null;
    readonly lastError: string | null;
    readonly consecutiveFailures: number;
    readonly nextAttemptAt: number | null;
}

export interface RssSourceInput {
    readonly name: string;
    readonly url?: string;
    readonly rsshubRoute?: string;
    readonly intervalMinutes?: number;
    readonly tags?: readonly string[];
    /** 私有订阅源的鉴权头值（如 `Bearer xxx`），只进 `cosmos.secrets`。 */
    readonly authHeader?: string;
    readonly enabled?: boolean;
}

export interface CosmosRssService {
    addSource(input: RssSourceInput): Promise<RssSourceView>;
    updateSource(id: string, patch: Partial<RssSourceInput> & {readonly clearAuth?: boolean}): Promise<RssSourceView | null>;
    removeSource(id: string): Promise<boolean>;
    listSources(): RssSourceView[];
    getSource(id: string): RssSourceView | null;
    /** 无副作用试跑：不写条目、不改条件请求状态。传 `sourceId` 时带上该源保存的鉴权。 */
    probe(input: {readonly url?: string; readonly rsshubRoute?: string; readonly sourceId?: string}): Promise<RssProbeResult>;
    /** 抓取一个源并入库。手动触发受最短间隔限制，定时触发受退避窗口限制。 */
    collect(sourceId: string, trigger: "manual" | "schedule"): Promise<RssCollectResult>;
    /** 抓取所有到期的启用源；返回每个源的结果。 */
    collectDue(): Promise<readonly RssCollectResult[]>;
    /** 现在有没有到期的启用源；定时 tick 先问它，没有就不启动工作流运行。 */
    hasDue(): boolean;
}

export const cosmosRssKey: ServiceKey<CosmosRssService> = defineServiceKey<CosmosRssService>("cosmos.collectors.rss/rss");

export const RssSourceBodySchema = Type.Object({
    name: Type.String({minLength: 1, maxLength: 120}),
    url: Type.Optional(Type.String({minLength: 1, maxLength: 2048})),
    rsshubRoute: Type.Optional(Type.String({minLength: 1, maxLength: 512})),
    intervalMinutes: Type.Optional(Type.Integer({minimum: 1, maximum: 7 * 24 * 60})),
    tags: Type.Optional(Type.Array(Type.String({minLength: 1, maxLength: 40}), {maxItems: 10})),
    authHeader: Type.Optional(Type.String({minLength: 1, maxLength: 2048})),
    enabled: Type.Optional(Type.Boolean()),
}, {additionalProperties: false});

export const RssSourcePatchSchema = Type.Partial(Type.Object({
    name: Type.String({minLength: 1, maxLength: 120}),
    url: Type.String({minLength: 1, maxLength: 2048}),
    rsshubRoute: Type.String({minLength: 1, maxLength: 512}),
    intervalMinutes: Type.Integer({minimum: 1, maximum: 7 * 24 * 60}),
    tags: Type.Array(Type.String({minLength: 1, maxLength: 40}), {maxItems: 10}),
    authHeader: Type.String({minLength: 1, maxLength: 2048}),
    clearAuth: Type.Boolean(),
    enabled: Type.Boolean(),
}), {additionalProperties: false});

export const RssProbeBodySchema = Type.Object({
    url: Type.Optional(Type.String({minLength: 1, maxLength: 2048})),
    rsshubRoute: Type.Optional(Type.String({minLength: 1, maxLength: 512})),
    sourceId: Type.Optional(Type.String({minLength: 1, maxLength: 64})),
}, {additionalProperties: false});

export type RssSourceBody = Static<typeof RssSourceBodySchema>;
