/**
 * `cosmos.onboarding` 公开合同：两阶段开箱引导的状态视图、请求体与结构化步骤日志。
 * 任何视图都不含明文密钥：凭据只回报“是否已配置”，地址类信息只回报别名或非敏感字段。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";

import {EmailConfigBodySchema} from "cosmos/plugins/watchdog/shared/contracts";

export const ONBOARDING_SETTING_KEY = "onboarding.status";

export const SOURCE_TYPES = ["rss", "qq"] as const;
export type OnboardingSourceType = (typeof SOURCE_TYPES)[number];
export const MICRO_APPS = ["vocab"] as const;

export type StepStatus = "ok" | "skipped" | "failed";

export interface OnboardingStep {
    readonly id: "rss_sources" | "watchdog_rules" | "daily_micro_app" | "trial_probe";
    readonly title: string;
    readonly status: StepStatus;
    readonly detail: string;
    /** 该步骤产生的明细，只含名称、数量与状态码，不含凭据或真实群号。 */
    readonly items: readonly {readonly label: string; readonly status: StepStatus; readonly note: string}[];
}

export interface Stage2Log {
    readonly startedAt: number;
    readonly finishedAt: number;
    readonly steps: readonly OnboardingStep[];
}

export interface OnboardingStatus {
    readonly stage1: {readonly done: boolean; readonly completedAt: number | null};
    readonly stage2: {readonly done: boolean; readonly completedAt: number | null; readonly log: Stage2Log | null};
    readonly profile: {readonly domains: readonly string[]; readonly sourceTypes: readonly string[]; readonly microApps: readonly string[]};
    readonly credentials: {
        readonly model: {readonly configured: boolean; readonly hasKey: boolean; readonly modelId: string | null};
        readonly qq: {readonly baseUrl: string; readonly hasToken: boolean};
        readonly smtp: {readonly configured: boolean; readonly hasCredentials: boolean};
    };
}

export type Stage1Result =
    | {readonly ok: true; readonly status: OnboardingStatus}
    | {readonly ok: false; readonly code: "invalid_profile" | "invalid_connection" | "save_failed"; readonly message: string};

export type Stage2Result =
    | {readonly ok: true; readonly log: Stage2Log}
    | {readonly ok: false; readonly code: "stage1_required"; readonly message: string};

export interface Stage2Options {
    /** 覆盖推荐订阅源（测试与自定义用）；不给时按关注领域取内置推荐。 */
    readonly rssSources?: readonly {readonly name: string; readonly url: string; readonly tags?: readonly string[]}[];
}

export interface CosmosOnboardingService {
    status(): Promise<OnboardingStatus>;
    submitStage1(input: Stage1Input): Promise<Stage1Result>;
    runStage2(options?: Stage2Options): Promise<Stage2Result>;
}

export const cosmosOnboardingKey: ServiceKey<CosmosOnboardingService> = defineServiceKey<CosmosOnboardingService>("cosmos.onboarding/onboarding");

export const Stage1BodySchema = Type.Object({
    profile: Type.Object({
        domains: Type.Array(Type.String({minLength: 1, maxLength: 40}), {minItems: 1, maxItems: 12}),
        sourceTypes: Type.Array(Type.Union(SOURCE_TYPES.map((name) => Type.Literal(name))), {minItems: 1, maxItems: 4}),
        microApps: Type.Array(Type.Union(MICRO_APPS.map((name) => Type.Literal(name))), {maxItems: 4}),
    }, {additionalProperties: false}),
    model: Type.Optional(Type.Object({
        baseUrl: Type.String({minLength: 1, maxLength: 512}),
        modelId: Type.String({minLength: 1, maxLength: 200}),
        apiKey: Type.Optional(Type.String({minLength: 1, maxLength: 1024})),
        keyless: Type.Optional(Type.Boolean()),
    }, {additionalProperties: false})),
    qq: Type.Optional(Type.Object({
        baseUrl: Type.Optional(Type.String({minLength: 1, maxLength: 512})),
        token: Type.Optional(Type.String({minLength: 1, maxLength: 512})),
    }, {additionalProperties: false})),
    smtp: Type.Optional(EmailConfigBodySchema),
}, {additionalProperties: false});

export type Stage1Input = Static<typeof Stage1BodySchema>;

export const Stage2BodySchema = Type.Object({
    rssSources: Type.Optional(Type.Array(Type.Object({
        name: Type.String({minLength: 1, maxLength: 120}),
        url: Type.String({minLength: 1, maxLength: 2048}),
        tags: Type.Optional(Type.Array(Type.String({minLength: 1, maxLength: 40}), {maxItems: 10})),
    }, {additionalProperties: false}), {maxItems: 20})),
}, {additionalProperties: false});
