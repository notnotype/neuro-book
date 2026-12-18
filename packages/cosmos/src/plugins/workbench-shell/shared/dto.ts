/**
 * 工作台界面读的数据形状。
 *
 * 字段与 `cosmos.digest`、`cosmos.watchdog`、`cosmos.collectors.rss`、`cosmos.channels.qq` 的合同一一对应，
 * 界面对“示例数据”和“真实后端”用同一套类型；文件末尾的断言在合同改了字段时让类型检查失败。
 *
 * 写成 TypeBox schema 是因为示例数据要经远程合同 `cosmos.workbench-shell/shell` 传给浏览器。
 */

import {Type} from "typebox";
import type {Static} from "typebox";

import type {QqConnectionView as ChannelConnection, QqGroupView as ChannelGroup} from "cosmos/plugins/channels-qq/shared/contracts";
import type {RssSourceView as CollectorSource} from "cosmos/plugins/collectors-rss/shared/contracts";
import type * as Digest from "cosmos/plugins/digest/shared/contracts";
import type {WatchdogAlertView as GuardAlert, WatchdogStatusView as GuardStatus} from "cosmos/plugins/watchdog/shared/contracts";
import {ItemMediaRefSchema, ItemPlatformMetaSchema} from "cosmos/shared/item-meta";

const Nullable = <T extends ReturnType<typeof Type.String> | ReturnType<typeof Type.Number>>(schema: T) => Type.Union([schema, Type.Null()]);
const SourceKindSchema = Type.Union([
    Type.Literal("rss"),
    Type.Literal("qq_group"),
    Type.Literal("manual"),
    Type.Literal("bilibili"),
    Type.Literal("x"),
]);

export const FeedSortModeSchema = Type.Union([
    Type.Literal("recommended"),
    Type.Literal("latest"),
    Type.Literal("deep"),
    Type.Literal("hot"),
]);

export const ScoreBreakdownSchema = Type.Object({
    semantic: Type.Number(),
    shortTerm: Type.Number(),
    densityAndCluster: Type.Number(),
    freshness: Type.Number(),
    affinity: Type.Number(),
    penalty: Type.Number(),
});

export const ClusterSiblingSummarySchema = Type.Object({
    itemId: Type.String(),
    title: Type.String(),
    sourceName: Type.String(),
    sourceKind: SourceKindSchema,
    publishedAt: Nullable(Type.Number()),
    readMinutes: Type.Number(),
});

export const ArticleClusterSummarySchema = Type.Object({
    storyId: Type.String(),
    count: Type.Number(),
    sourceKinds: Type.Array(SourceKindSchema),
    siblings: Type.Array(ClusterSiblingSummarySchema),
});

export const DeepArticleCardSchema = Type.Object({
    kind: Type.Literal("deep_article"),
    itemId: Type.String(),
    title: Type.String(),
    summary: Nullable(Type.String()),
    sourceName: Type.String(),
    publishedAt: Nullable(Type.Number()),
    readMinutes: Type.Number(),
    score: Type.Number(),
    reasons: Type.Array(Type.String()),
    sourceKind: Type.Optional(SourceKindSchema),
    authorName: Type.Optional(Nullable(Type.String())),
    authorHandle: Type.Optional(Nullable(Type.String())),
    coverUrl: Type.Optional(Nullable(Type.String())),
    mediaUrls: Type.Optional(Type.Array(Type.String())),
    platformMeta: Type.Optional(Type.Union([ItemPlatformMetaSchema, Type.Null()])),
    scoreBreakdown: Type.Optional(ScoreBreakdownSchema),
    topics: Type.Optional(Type.Array(Type.String())),
    isRead: Type.Optional(Type.Boolean()),
    isExploration: Type.Optional(Type.Boolean()),
    cluster: Type.Optional(Type.Union([ArticleClusterSummarySchema, Type.Null()])),
    /** 示例数据自带的静态封面标识；真实条目经 `coverUrl`（`/api/cosmos.media/assets/...`）渲染。 */
    cover: Type.Optional(Type.Literal("rust")),
});

export const InteractiveBriefCardSchema = Type.Object({
    kind: Type.Literal("interactive_brief"),
    briefId: Type.String(),
    headline: Type.String(),
    summary: Type.String(),
    createdAt: Type.Number(),
    score: Type.Number(),
});

export const QqTopicCardSchema = Type.Object({
    kind: Type.Literal("qq_topic"),
    storyId: Type.String(),
    title: Type.String(),
    summary: Type.String(),
    term: Type.String(),
    messageCount: Type.Number(),
    participantCount: Type.Number(),
    groups: Type.Array(Type.String()),
    score: Type.Number(),
});

export const VocabAppCardSchema = Type.Object({
    kind: Type.Literal("vocab_app"),
    dueCount: Type.Number(),
    newCount: Type.Number(),
    masteredCount: Type.Number(),
    preview: Type.Array(Type.String()),
    score: Type.Number(),
});

export const FeedCardSchema = Type.Union([DeepArticleCardSchema, InteractiveBriefCardSchema, QqTopicCardSchema, VocabAppCardSchema]);

export const FeedViewSchema = Type.Object({
    cards: Type.Array(FeedCardSchema),
    generatedAt: Type.Number(),
    domains: Type.Array(Type.String()),
    mode: Type.Optional(FeedSortModeSchema),
    hideRead: Type.Optional(Type.Boolean()),
    refreshSeed: Type.Optional(Type.Number()),
});

export const DeepReadViewSchema = Type.Object({
    itemId: Type.String(),
    title: Type.String(),
    guide: Type.Object({summary: Type.String(), keyPoints: Type.Array(Type.String())}),
    paragraphs: Type.Array(Type.String()),
    media: Type.Optional(Type.Array(ItemMediaRefSchema)),
    platformMeta: Type.Optional(Type.Union([ItemPlatformMetaSchema, Type.Null()])),
    topics: Type.Optional(Type.Array(Type.String())),
    isRead: Type.Optional(Type.Boolean()),
    cluster: Type.Optional(Type.Union([ArticleClusterSummarySchema, Type.Null()])),
    provenance: Type.Object({
        kind: Type.Union([Type.Literal("rss"), Type.Literal("qq"), Type.Literal("bilibili"), Type.Literal("x")]),
        sourceName: Type.String(),
        authorName: Type.Optional(Nullable(Type.String())),
        authorHandle: Type.Optional(Nullable(Type.String())),
        webUrl: Nullable(Type.String()),
        publishedAt: Nullable(Type.Number()),
        capturedAt: Type.Number(),
    }),
});

export const BriefViewSchema = Type.Object({
    id: Type.String(),
    day: Type.String(),
    headline: Type.String(),
    summary: Type.String(),
    html: Type.String(),
    evidence: Type.Array(Type.Object({itemId: Type.String(), quote: Type.String(), sourceName: Type.String()})),
    createdAt: Type.Number(),
});

export const TopicViewSchema = Type.Object({
    storyId: Type.String(),
    title: Type.String(),
    summary: Type.String(),
    term: Type.String(),
    messageCount: Type.Number(),
    participantCount: Type.Number(),
    groups: Type.Array(Type.String()),
    provenance: Type.Array(Type.Object({itemId: Type.String(), group: Type.String(), excerpt: Type.String(), at: Nullable(Type.Number())})),
    updatedAt: Type.Number(),
});

export const VocabCardViewSchema = Type.Object({
    term: Type.String(),
    meaning: Type.String(),
    example: Type.String(),
    level: Type.Number(),
    isNew: Type.Boolean(),
});

export const VocabTodayViewSchema = Type.Object({
    day: Type.String(),
    hash: Nullable(Type.String()),
    cards: Type.Array(VocabCardViewSchema),
    dueCount: Type.Number(),
    newCount: Type.Number(),
    masteredCount: Type.Number(),
    total: Type.Number(),
});

const ChannelStatusSchema = Type.Union([Type.Literal("healthy"), Type.Literal("standby"), Type.Literal("degraded")]);
const SeveritySchema = Type.Union([Type.Literal("normal"), Type.Literal("watch"), Type.Literal("alert")]);

export const WatchdogStatusViewSchema = Type.Object({
    state: Type.Union([Type.Literal("watching"), Type.Literal("idle"), Type.Literal("degraded")]),
    summary: Type.String(),
    activeSources: Type.Number(),
    lastBeatIso: Type.String(),
    nextCheckSeconds: Type.Number(),
    openAlerts: Type.Number(),
    channels: Type.Array(Type.Object({id: Type.String(), name: Type.String(), status: ChannelStatusSchema, detail: Type.String()})),
});

export const WatchdogAlertViewSchema = Type.Object({
    id: Type.String(),
    ruleId: Type.String(),
    ruleName: Type.String(),
    itemId: Type.String(),
    sourceId: Type.String(),
    groupAlias: Type.String(),
    severity: SeveritySchema,
    status: Type.Union([Type.Literal("open"), Type.Literal("read"), Type.Literal("resolved")]),
    reason: Type.String(),
    excerpt: Type.String(),
    createdAt: Type.Number(),
});

export const RssSourceViewSchema = Type.Object({
    id: Type.String(),
    name: Type.String(),
    enabled: Type.Boolean(),
    url: Type.String(),
    intervalMinutes: Type.Number(),
    lastRunAt: Nullable(Type.Number()),
    lastError: Nullable(Type.String()),
});

export const QqGroupViewSchema = Type.Object({
    id: Type.String(),
    alias: Type.String(),
    maskedId: Type.String(),
    enabled: Type.Boolean(),
    lastPolledAt: Nullable(Type.Number()),
    lastError: Nullable(Type.String()),
    messageCount: Type.Number(),
});

export const QqConnectionViewSchema = Type.Object({baseUrl: Type.String(), hasToken: Type.Boolean()});

/** 示例数据的整包：一次交给浏览器，之后的交互在浏览器里改，只有 `memory/` 真的落盘。 */
export const SamplePayloadSchema = Type.Object({
    mode: Type.Union([Type.Literal("sample"), Type.Literal("empty"), Type.Literal("degraded")]),
    feed: FeedViewSchema,
    reads: Type.Array(DeepReadViewSchema),
    briefs: Type.Array(BriefViewSchema),
    topics: Type.Array(TopicViewSchema),
    vocab: VocabTodayViewSchema,
    watchdog: WatchdogStatusViewSchema,
    alerts: Type.Array(WatchdogAlertViewSchema),
    rss: Type.Array(RssSourceViewSchema),
    qqGroups: Type.Array(QqGroupViewSchema),
    qqConnection: QqConnectionViewSchema,
});

export type FeedSortMode = Static<typeof FeedSortModeSchema>;
export type ScoreBreakdown = Static<typeof ScoreBreakdownSchema>;
export type ClusterSiblingSummary = Static<typeof ClusterSiblingSummarySchema>;
export type ArticleClusterSummary = Static<typeof ArticleClusterSummarySchema>;
export type DeepArticleCard = Static<typeof DeepArticleCardSchema>;
export type InteractiveBriefCard = Static<typeof InteractiveBriefCardSchema>;
export type QqTopicCard = Static<typeof QqTopicCardSchema>;
export type VocabAppCard = Static<typeof VocabAppCardSchema>;
export type FeedCard = Static<typeof FeedCardSchema>;
export type FeedView = Static<typeof FeedViewSchema>;
export type DeepReadView = Static<typeof DeepReadViewSchema>;
export type BriefView = Static<typeof BriefViewSchema>;
export type TopicView = Static<typeof TopicViewSchema>;
export type VocabCardView = Static<typeof VocabCardViewSchema>;
export type VocabTodayView = Static<typeof VocabTodayViewSchema>;
export type WatchdogStatusView = Static<typeof WatchdogStatusViewSchema>;
export type WatchdogAlertView = Static<typeof WatchdogAlertViewSchema>;
export type RssSourceView = Static<typeof RssSourceViewSchema>;
export type QqGroupView = Static<typeof QqGroupViewSchema>;
export type QqConnectionView = Static<typeof QqConnectionViewSchema>;
export type SamplePayload = Static<typeof SamplePayloadSchema>;
export type SampleMode = SamplePayload["mode"];

export type VocabReviewChoice = "know" | "unsure" | "forgot";

export interface SyncHistoryEntryView {
    readonly id: string;
    readonly sourceId: string;
    readonly sourceName: string;
    readonly sourceKind: string;
    readonly triggerKind: string;
    readonly status: string;
    readonly fetchedCount: number;
    readonly createdCount: number;
    readonly updatedCount: number;
    readonly duplicateCount: number;
    readonly errorCode: string | null;
    readonly errorSummary: string | null;
    readonly startedAt: number;
    readonly finishedAt: number | null;
}

export interface MaintenanceMemoryFileView {
    readonly path: string;
    readonly byteSize: number;
    readonly hash: string;
}

export interface MaintenanceOverviewView {
    readonly stateRoot: string;
    readonly database: {
        readonly path: string;
        readonly byteSize: number;
        readonly walByteSize: number;
        readonly counts: {
            readonly items: number;
            readonly sources: number;
            readonly stories: number;
            readonly briefs: number;
            readonly mediaAssets: number;
            readonly ingestRuns: number;
        };
    };
    readonly media: {
        readonly cacheDir: string;
        readonly entryCount: number;
        readonly totalBytes: number;
        readonly diskFileCount: number;
        readonly diskBytes: number;
        readonly oldestAccessedAt: number | null;
    };
    readonly memory: {
        readonly rootDir: string;
        readonly files: ReadonlyArray<MaintenanceMemoryFileView>;
    };
    readonly recentRuns: ReadonlyArray<SyncHistoryEntryView>;
}

/** 卡片在本应用里的稳定身份：四类卡片各用各的 id 字段。 */
export function feedCardKey(card: FeedCard): string {
    switch (card.kind) {
        case "deep_article":
            return `article:${card.itemId}`;
        case "interactive_brief":
            return `brief:${card.briefId}`;
        case "qq_topic":
            return `topic:${card.storyId}`;
        case "vocab_app":
            return "vocab";
    }
}

export function feedCardTitle(card: FeedCard): string {
    switch (card.kind) {
        case "deep_article":
        case "qq_topic":
            return card.title;
        case "interactive_brief":
            return card.headline;
        case "vocab_app":
            return card.preview.join(" · ");
    }
}

// 与后端合同对齐。两个方向都要成立：合同多了字段、或我们要的字段合同里没有，都编译失败。
// `Omit`、`Pick` 处是界面不读的字段。
type Mutable<T> = T extends ReadonlyArray<infer Item> ? Array<Mutable<Item>> : T extends object ? {-readonly [Key in keyof T]: Mutable<T[Key]>} : T;
type Matches<Ours, Theirs> = [Ours] extends [Theirs] ? ([Mutable<Theirs>] extends [Ours] ? true : false) : false;
type Assert<T extends true> = T;

export type ContractConformance = [
    Assert<Matches<FeedCard, Digest.FeedCard>>,
    Assert<Matches<FeedView, Digest.FeedView>>,
    Assert<Matches<DeepReadView, Digest.DeepReadView>>,
    Assert<Matches<BriefView, Omit<Digest.BriefView, "srcDoc">>>,
    Assert<Matches<TopicView, Digest.TopicView>>,
    Assert<Matches<VocabTodayView, Digest.VocabTodayView>>,
    Assert<Matches<WatchdogStatusView, GuardStatus>>,
    Assert<Matches<WatchdogAlertView, Omit<GuardAlert, "notified">>>,
    Assert<Matches<RssSourceView, Pick<CollectorSource, keyof RssSourceView>>>,
    Assert<Matches<QqGroupView, ChannelGroup>>,
    Assert<Matches<QqConnectionView, ChannelConnection>>,
];
