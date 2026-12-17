/**
 * `cosmos.digest` 公开合同：个性化信息流的四类卡片、深读详情、每日安全 HTML 简报、每日词汇微应用、
 * QQ 话题聚合，以及 HTTP 请求体 schema。
 *
 * 脱敏约定：QQ 来源只以别名（如“半导体一线情报群”）出现，成员昵称、账号、真实群号都不进这些视图。
 */

import {Type} from "typebox";

import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";

import type {CosmosSourceKind, ItemMediaRef, ItemPlatformMeta} from "cosmos/shared/item-meta";
import type {ReviewResult} from "cosmos/shared/vocab-doc";

export const DIGEST_SETTING_KEYS = {
    tickSeconds: "digest.tickSeconds",
    autoTopics: "digest.autoTopics",
    autoBrief: "digest.autoBrief",
} as const;

export const BRIEF_PROFILE = "cosmos.digest-brief";

export interface DeepArticleCard {
    readonly kind: "deep_article";
    readonly itemId: string;
    readonly title: string;
    readonly summary: string | null;
    readonly sourceName: string;
    readonly publishedAt: number | null;
    readonly readMinutes: number;
    readonly score: number;
    readonly reasons: readonly string[];
    readonly sourceKind?: CosmosSourceKind;
    readonly authorName?: string | null;
    readonly authorHandle?: string | null;
    readonly coverUrl?: string | null;
    readonly mediaUrls?: readonly string[];
    readonly platformMeta?: ItemPlatformMeta | null;
}

export interface InteractiveBriefCard {
    readonly kind: "interactive_brief";
    readonly briefId: string;
    readonly headline: string;
    readonly summary: string;
    readonly createdAt: number;
    readonly score: number;
}

export interface QqTopicCard {
    readonly kind: "qq_topic";
    readonly storyId: string;
    readonly title: string;
    readonly summary: string;
    readonly term: string;
    readonly messageCount: number;
    readonly participantCount: number;
    readonly groups: readonly string[];
    readonly score: number;
}

export interface VocabAppCard {
    readonly kind: "vocab_app";
    readonly dueCount: number;
    readonly newCount: number;
    readonly masteredCount: number;
    readonly preview: readonly string[];
    readonly score: number;
}

export type FeedCard = DeepArticleCard | InteractiveBriefCard | QqTopicCard | VocabAppCard;

export interface FeedView {
    readonly cards: readonly FeedCard[];
    readonly generatedAt: number;
    readonly domains: readonly string[];
}

export interface DeepReadView {
    readonly itemId: string;
    readonly title: string;
    /** 阅读指南：只由原文确定性提取（或 B 站官方 AI 视频导读），不引入编造内容。 */
    readonly guide: {readonly summary: string; readonly keyPoints: readonly string[]};
    /** 纯净原文，按段落切分，不含任何生成内容。 */
    readonly paragraphs: readonly string[];
    readonly media?: readonly ItemMediaRef[];
    readonly platformMeta?: ItemPlatformMeta | null;
    readonly provenance: {
        readonly kind: "rss" | "qq" | "bilibili" | "x";
        readonly sourceName: string;
        readonly authorName?: string | null;
        readonly authorHandle?: string | null;
        readonly webUrl: string | null;
        readonly publishedAt: number | null;
        readonly capturedAt: number;
    };
}

export interface BriefView {
    readonly id: string;
    readonly day: string;
    readonly headline: string;
    readonly summary: string;
    readonly html: string;
    readonly srcDoc: string;
    readonly evidence: readonly {readonly itemId: string; readonly quote: string; readonly sourceName: string}[];
    readonly createdAt: number;
}

export type GenerateBriefResult =
    | {readonly ok: true; readonly brief: BriefView}
    | {readonly ok: false; readonly code: "model_unavailable" | "no_items" | "brief_invalid" | "generation_failed"; readonly message: string};

export interface VocabCardView {
    readonly term: string;
    readonly meaning: string;
    readonly example: string;
    readonly level: number;
    readonly isNew: boolean;
}

export interface VocabTodayView {
    readonly day: string;
    readonly hash: string | null;
    readonly cards: readonly VocabCardView[];
    readonly dueCount: number;
    readonly newCount: number;
    readonly masteredCount: number;
    readonly total: number;
}

export type VocabReviewResult =
    | {readonly ok: true; readonly card: VocabCardView & {readonly due: string | null}; readonly mastered: boolean}
    | {readonly ok: false; readonly code: "not_found" | "write_failed"; readonly message: string};

export interface TopicProvenance {
    readonly itemId: string;
    readonly group: string;
    readonly excerpt: string;
    readonly at: number | null;
}

export interface TopicView {
    readonly storyId: string;
    readonly title: string;
    readonly summary: string;
    readonly term: string;
    readonly messageCount: number;
    readonly participantCount: number;
    readonly groups: readonly string[];
    readonly provenance: readonly TopicProvenance[];
    readonly updatedAt: number;
}

/** 能推到 QQ 的内容类别；词卡没有可推送的正文。 */
export type PushKind = "deep_article" | "interactive_brief" | "qq_topic";

export interface PushInput {
    readonly kind: PushKind;
    /** 按类别是条目 id、简报 id 或话题 id。正文由服务端从库里取，调用方给不了要发的文字。 */
    readonly id: string;
    /** 推送目标：规则 id 或目标别名；都不给时只在恰好有一个启用的目标时发出。 */
    readonly ruleId?: string;
    readonly target?: string;
}

export interface PushView {
    readonly status: "sent" | "duplicate" | "skipped" | "failed";
    /** 类别或 OneBot 返回码，例如 `cooldown`、`network`、`api_100`。 */
    readonly errorCode: string | null;
    /** 目标别名。 */
    readonly target: string;
}

export type PushFailureCode = "content_not_found" | "qq_not_configured" | "target_required" | "target_not_found" | "target_ambiguous";

export type PushOutcome =
    | {readonly ok: true; readonly result: PushView}
    | {readonly ok: false; readonly code: PushFailureCode; readonly message: string};

export type FeedbackRecord =
    | {readonly ok: true; readonly feedbackId: string}
    | {readonly ok: false; readonly code: "not_found"};

export interface CosmosDigestService {
    feed(limit?: number): Promise<FeedView>;
    recordFeedback(itemId: string, signal: "more" | "less"): FeedbackRecord;
    /** 撤回一次反馈；已经撤回过或不存在时 `removed` 为 false。 */
    undoFeedback(feedbackId: string): {readonly removed: boolean};
    pushToQq(input: PushInput): Promise<PushOutcome>;
    deepRead(itemId: string): DeepReadView | null;
    generateDailyBrief(options?: {readonly force?: boolean}): Promise<GenerateBriefResult>;
    dailyBrief(day?: string): BriefView | null;
    vocabToday(limit?: number): Promise<VocabTodayView>;
    addVocab(words: readonly {readonly term: string; readonly meaning: string; readonly example?: string}[]): Promise<{readonly added: number; readonly skipped: number}>;
    reviewVocab(term: string, result: ReviewResult): Promise<VocabReviewResult>;
    aggregateTopics(options?: {readonly windowHours?: number}): TopicView[];
    /** 定时整理现在有没有事可做：有可聚合的 QQ 消息、今天还没有简报且有候选条目。两者都没有时 tick 不启动工作流。 */
    pendingWork(): {readonly topics: boolean; readonly brief: boolean};
    listTopics(): TopicView[];
    topic(storyId: string): TopicView | null;
}

export const cosmosDigestKey: ServiceKey<CosmosDigestService> = defineServiceKey<CosmosDigestService>("cosmos.digest/digest");

export const FeedbackBodySchema = Type.Object({
    itemId: Type.String({minLength: 1, maxLength: 80}),
    signal: Type.Union([Type.Literal("more"), Type.Literal("less")]),
}, {additionalProperties: false});

export const PushBodySchema = Type.Object({
    kind: Type.Union([Type.Literal("deep_article"), Type.Literal("interactive_brief"), Type.Literal("qq_topic")]),
    id: Type.String({minLength: 1, maxLength: 80}),
    ruleId: Type.Optional(Type.String({minLength: 1, maxLength: 64})),
    target: Type.Optional(Type.String({minLength: 1, maxLength: 80})),
}, {additionalProperties: false});

export const VocabReviewBodySchema = Type.Object({
    term: Type.String({minLength: 1, maxLength: 120}),
    result: Type.Union([Type.Literal("know"), Type.Literal("unsure"), Type.Literal("forgot")]),
}, {additionalProperties: false});

export const VocabAddBodySchema = Type.Object({
    words: Type.Array(Type.Object({
        term: Type.String({minLength: 1, maxLength: 120}),
        meaning: Type.String({minLength: 1, maxLength: 400}),
        example: Type.Optional(Type.String({maxLength: 400})),
    }, {additionalProperties: false}), {minItems: 1, maxItems: 200}),
}, {additionalProperties: false});

export const BriefGenerateBodySchema = Type.Object({
    force: Type.Optional(Type.Boolean()),
}, {additionalProperties: false});

export const TopicAggregateBodySchema = Type.Object({
    windowHours: Type.Optional(Type.Integer({minimum: 1, maximum: 168})),
}, {additionalProperties: false});
