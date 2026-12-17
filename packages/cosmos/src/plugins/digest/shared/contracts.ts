/**
 * `cosmos.digest` 公开合同：个性化信息流的四类卡片、深读详情、每日安全 HTML 简报、每日词汇微应用、
 * QQ 话题聚合，以及 HTTP 请求体 schema。
 *
 * 脱敏约定：QQ 来源只以别名（如“半导体一线情报群”）出现，成员昵称、账号、真实群号都不进这些视图。
 */

import {Type} from "typebox";

import {defineServiceKey} from "@notnotype/nb-runtime/services";
import type {ServiceKey} from "@notnotype/nb-runtime/services";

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
    /** 阅读指南：只由原文确定性提取，不引入原文之外的内容。 */
    readonly guide: {readonly summary: string; readonly keyPoints: readonly string[]};
    /** 纯净原文，按段落切分，不含任何生成内容。 */
    readonly paragraphs: readonly string[];
    readonly provenance: {
        readonly kind: "rss" | "qq";
        readonly sourceName: string;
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

export interface CosmosDigestService {
    feed(limit?: number): Promise<FeedView>;
    recordFeedback(itemId: string, signal: "more" | "less"): {readonly ok: boolean; readonly code?: "not_found"};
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
