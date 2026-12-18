/**
 * 毫秒级多路召回 + 可解释融合精排 + MMR 多样性打散与探索护栏：
 * - 0ms 零 LLM 阻塞：完全读取 SQLite 缓存（`item_enrichments`、`interest_weights`、`user_events`、`story_clusters`）与内存画像；
 * - 4 种排序视图：`recommended`（默认 · 4 路召回 + MMR 打散 + 视野探索）、`latest`、`deep`、`hot`；
 * - 所有模式保留跨源事件主卡折叠与 `hideRead` 过滤，每张 `DeepArticleCard` 附带可解释 `scoreBreakdown`。
 */

import {createHash} from "node:crypto";

import {parsePlatformMeta, parseStoredMediaRefs} from "cosmos/shared/item-meta";
import type {CosmosSourceKind} from "cosmos/shared/item-meta";
import type {CosmosProfile} from "cosmos/shared/profile-doc";
import {extractTerms} from "cosmos/shared/terms";

import type {
    ArticleClusterSummary,
    DeepArticleCard,
    FeedSortMode,
    ScoreBreakdown,
} from "../shared/contracts";
import type {ClusterLookup} from "./clustering";
import {computeHeuristicEnrichment} from "./enrichment";
import type {StoredEnrichment} from "./enrichment";
import {deriveProducerId, normalizeInterestKey} from "./feedback";

const HOUR = 3_600_000;

export interface RankableItemRow {
    readonly id: string;
    readonly source_id: string;
    readonly content_fingerprint: string;
    readonly title: string;
    readonly summary: string | null;
    readonly content_text: string;
    readonly web_url: string | null;
    readonly source_kind: string;
    readonly published_at: number | null;
    readonly captured_at: number;
    readonly signal_score: number;
    readonly source_name: string;
    readonly author_name: string | null;
    readonly author_handle: string | null;
    readonly media_json: string | null;
    readonly platform_meta_json: string | null;
    readonly signal_flags_json: string;
}

export interface LegacyFeedbackRow {
    readonly item_id: string;
    readonly source_id: string;
    readonly signal: "more" | "less";
    readonly terms_json: string;
}

export interface ActiveWeightEntry {
    readonly longScore: number;
    readonly shortScore: number;
    readonly muted: boolean;
    readonly label: string;
}

export interface RankingInput {
    readonly rows: readonly RankableItemRow[];
    readonly profile: CosmosProfile;
    readonly profileHash: string;
    readonly enrichments: ReadonlyMap<string, StoredEnrichment>;
    readonly clusters: ClusterLookup;
    readonly weights: ReadonlyMap<string, ActiveWeightEntry>;
    readonly legacyFeedback: readonly LegacyFeedbackRow[];
    readonly readItemIds: ReadonlySet<string>;
    readonly bouncedItemIds: ReadonlySet<string>;
    readonly unclickedImpressions: ReadonlyMap<string, number>;
    readonly explicitLessItemIds: ReadonlySet<string>;
    readonly mode: FeedSortMode;
    readonly hideRead: boolean;
    readonly refreshSeed: number;
    readonly explorationRatio: number;
    readonly limit: number;
    readonly now: number;
}

interface ScoredCandidate {
    readonly row: RankableItemRow;
    readonly sourceKind: CosmosSourceKind;
    readonly card: DeepArticleCard;
    readonly densityScore: number;
    readonly semanticRaw: number;
    readonly topicSet: ReadonlySet<string>;
    readonly timestamp: number;
    readonly isExplorationEligible: boolean;
    readonly isShortTermHot: boolean;
    readonly isClusterHot: boolean;
}

function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
}

function round2(value: number): number {
    return Math.round(value * 100) / 100;
}

function toSourceKind(raw: string): CosmosSourceKind {
    if (raw === "bilibili" || raw === "x" || raw === "qq_group" || raw === "manual") return raw;
    return "rss";
}

/** 确定性轻量扰动：同一 refreshSeed 下排序稳定可复现；换一批（refreshSeed 递增）时温和轮换同分带条目。 */
function deterministicJitter(itemId: string, seed: number): number {
    if (seed <= 0) return 0;
    const digest = createHash("sha1").update(`${itemId}|${String(seed)}`).digest();
    const ratio = (digest.readUInt16BE(0) / 0xffff) * 2 - 1; // [-1, 1]
    return round2(ratio * 3.5);
}

function topicJaccard(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
    if (a.size === 0 || b.size === 0) return 0;
    let shared = 0;
    for (const item of a) if (b.has(item)) shared += 1;
    const union = a.size + b.size - shared;
    return union === 0 ? 0 : shared / union;
}

export function rankArticleCards(input: RankingInput): DeepArticleCard[] {
    const {
        rows,
        profile,
        profileHash,
        enrichments,
        clusters,
        weights,
        legacyFeedback,
        readItemIds,
        bouncedItemIds,
        unclickedImpressions,
        explicitLessItemIds,
        mode,
        hideRead,
        refreshSeed,
        explorationRatio,
        limit,
        now,
    } = input;

    const legacyLessItems = new Set(legacyFeedback.filter((row) => row.signal === "less").map((row) => row.item_id));
    const legacySourceNet = new Map<string, number>();
    const legacyTermNet = new Map<string, number>();
    for (const row of legacyFeedback) {
        const delta = row.signal === "more" ? 1 : -1;
        legacySourceNet.set(row.source_id, (legacySourceNet.get(row.source_id) ?? 0) + delta);
        try {
            for (const term of JSON.parse(row.terms_json) as string[]) {
                legacyTermNet.set(term, (legacyTermNet.get(term) ?? 0) + delta);
            }
        } catch {
            // 忽略畸形历史词项
        }
    }

    const activeRowIds = new Set(rows.map((row) => row.id));
    const domainsLower = profile.domains.map((domain) => domain.trim().toLowerCase()).filter(Boolean);

    const candidates: ScoredCandidate[] = [];

    for (const row of rows) {
        // 1. 显式单条少看立即隐藏
        if (legacyLessItems.has(row.id) || explicitLessItemIds.has(row.id)) continue;

        // 2. 跨源事件聚类去重：若该条目是同簇非主卡且主卡也在候选集内，则折叠到主卡，不重复刷屏
        const leadId = clusters.leadByItemId.get(row.id);
        if (leadId !== undefined && leadId !== row.id && activeRowIds.has(leadId)) {
            continue;
        }

        const isRead = readItemIds.has(row.id);
        if (hideRead && isRead) continue;

        // 3. 获取语义富化（优先读表缓存；刚入库尚未后台富化的条目走 0ms 轻量启发式兜底）
        const stored = enrichments.get(row.id);
        const heuristic = stored === undefined
            ? computeHeuristicEnrichment(row, profile, profileHash)
            : null;
        const topics = stored !== undefined ? stored.topics : heuristic!.topics;
        const densityScore = stored !== undefined ? stored.densityScore : heuristic!.densityScore;
        const semanticRaw = stored !== undefined ? stored.semanticScore : heuristic!.semanticScore;
        const storedReason = stored !== undefined ? stored.reasonText : "";

        // 4. 检查主题 / 作者 / 来源屏蔽状态（用户主动在调教弹层或设置中屏蔽）
        const sourceWeight = weights.get(`source:${normalizeInterestKey(row.source_id)}`);
        const authorRaw = row.author_name ?? row.author_handle ?? "";
        const authorWeight = authorRaw !== "" ? weights.get(`author:${normalizeInterestKey(authorRaw)}`) : undefined;
        const producerWeight = weights.get(`producer:${normalizeInterestKey(deriveProducerId(row))}`);

        const topicWeights = topics
            .map((topic) => ({topic, entry: weights.get(`topic:${normalizeInterestKey(topic)}`)}))
            .filter((pair): pair is {topic: string; entry: ActiveWeightEntry} => pair.entry !== undefined);

        const isMutedByRule = sourceWeight?.muted === true
            || authorWeight?.muted === true
            || producerWeight?.muted === true
            || topicWeights.some((pair) => pair.entry.muted);
        if (isMutedByRule) continue;

        // 5. 六因子可解释融合打分
        const reasons: string[] = [];
        const haystack = `${row.title}\n${row.summary ?? ""}\n${row.content_text}`.toLowerCase();
        const domainHits = profile.domains.filter((_, index) => {
            const lower = domainsLower[index];
            return lower !== undefined && haystack.includes(lower);
        });

        // Factor A: 语义画像（满分 35）
        let semanticPoints: number;
        if (stored !== undefined && stored.modelId !== null && stored.modelId !== "heuristic") {
            semanticPoints = round2(clamp((semanticRaw / 100) * 35, 0, 35));
        } else if (profile.domains.length > 0) {
            semanticPoints = round2(clamp(domainHits.length > 0 ? 20 + Math.min(2, domainHits.length) * 7.5 : (semanticRaw / 100) * 18, 0, 35));
        } else {
            semanticPoints = round2(clamp((semanticRaw / 100) * 24, 0, 35));
        }
        if (domainHits.length > 0) {
            reasons.push(`命中关注领域「${domainHits.slice(0, 2).join("、")}」`);
        }

        // Factor B: 短期与长期行为兴趣（-15..25）
        let shortSignalSum = 0;
        let longSignalSum = 0;
        for (const pair of topicWeights) {
            shortSignalSum += pair.entry.shortScore;
            longSignalSum += pair.entry.longScore;
        }
        const itemTerms = extractTerms(`${row.title} ${row.summary ?? ""}`, 12);
        const legacyTermScore = itemTerms.reduce((sum, term) => sum + (legacyTermNet.get(term) ?? 0), 0);
        const rawBehavior = shortSignalSum * 1.6 + longSignalSum * 0.6 + legacyTermScore * 1.4;
        const shortTermPoints = round2(clamp(rawBehavior, -15, 25));
        if (shortTermPoints >= 2.5) {
            reasons.push(shortSignalSum > 0.5 ? "贴合近 72h 关注热点" : "与你标记“多看”的内容相近");
        } else if (shortTermPoints <= -2.5) {
            reasons.push("与你标记“少看”的内容相近");
        }

        // Factor C: 信息密度与跨源热度（满分 15）
        const cluster: ArticleClusterSummary | null = clusters.byItemId.get(row.id) ?? null;
        const clusterBonus = cluster === null
            ? 0
            : Math.min(6, cluster.sourceKinds.length * 2.4 + Math.min(3, cluster.count - 1) * 0.8);
        const densityAndClusterPoints = round2(
            clamp((densityScore / 10) * 9 + clusterBonus + Math.min(2, row.signal_score * 2), 0, 15),
        );
        if (cluster !== null && cluster.count > 1) {
            reasons.push(`跨源共鸣（${String(cluster.count)} 篇关联）`);
        }

        // Factor D: 时效新鲜度衰减（满分 15）
        const published = row.published_at ?? row.captured_at;
        const ageHours = Math.max(0, (now - published) / HOUR);
        const freshnessPoints = round2(15 * Math.pow(0.5, ageHours / 36));

        // Factor E: 来源 / 作者 / 制作者偏好（-10..10）
        const legacySrc = clamp(legacySourceNet.get(row.source_id) ?? 0, -3, 3);
        const weightSrc = (sourceWeight?.longScore ?? 0) * 0.4 + (sourceWeight?.shortScore ?? 0) * 0.5;
        const weightAuthor = (authorWeight?.longScore ?? 0) * 0.4 + (authorWeight?.shortScore ?? 0) * 0.5;
        const weightProducer = (producerWeight?.shortScore ?? 0) * 0.3;
        const affinityPoints = round2(clamp(legacySrc * 2.5 + weightSrc + weightAuthor + weightProducer, -10, 10));
        if (legacySrc > 0 || weightSrc >= 1.5) {
            reasons.push("你多看过该来源");
        } else if (legacySrc < 0 || weightSrc <= -1.5) {
            reasons.push("你少看过该来源");
        }

        // Factor F: 已读降权 + 曝光疲劳 + 秒关惩罚 + refreshSeed 轮换扰动
        let penalty = 0;
        if (isRead) penalty -= 14;
        if (bouncedItemIds.has(row.id)) penalty -= 6;
        const impressions = unclickedImpressions.get(row.id) ?? 0;
        if (impressions > 0) {
            penalty -= Math.min(12, impressions * (refreshSeed > 0 ? 4.5 : 3));
        }
        penalty += deterministicJitter(row.id, refreshSeed);
        const penaltyPoints = round2(penalty);

        // 若有 LLM 富化生成的一句人话推荐语，置于理由前列（不覆盖关注领域 / 来源反馈等关键解释）
        if (stored !== undefined && stored.modelId !== "heuristic" && storedReason !== "" && !reasons.includes(storedReason)) {
            reasons.unshift(storedReason);
        }
        if (reasons.length === 0) reasons.push("最近更新");

        const scoreBreakdown: ScoreBreakdown = {
            semantic: semanticPoints,
            shortTerm: shortTermPoints,
            densityAndCluster: densityAndClusterPoints,
            freshness: freshnessPoints,
            affinity: affinityPoints,
            penalty: penaltyPoints,
        };
        const totalScore = round2(
            scoreBreakdown.semantic
            + scoreBreakdown.shortTerm
            + scoreBreakdown.densityAndCluster
            + scoreBreakdown.freshness
            + scoreBreakdown.affinity
            + scoreBreakdown.penalty,
        );

        const media = parseStoredMediaRefs(row.media_json);
        const platformMeta = parsePlatformMeta(row.platform_meta_json);
        const sourceKind = toSourceKind(row.source_kind);
        const readMinutes = Math.max(1, Math.round(row.content_text.length / 500));

        const card: DeepArticleCard = {
            kind: "deep_article",
            itemId: row.id,
            title: row.title,
            summary: row.summary,
            sourceName: row.source_name,
            publishedAt: row.published_at,
            readMinutes,
            score: totalScore,
            reasons: reasons.slice(0, 3),
            sourceKind,
            ...(row.author_name !== null ? {authorName: row.author_name} : {}),
            ...(row.author_handle !== null ? {authorHandle: row.author_handle} : {}),
            ...(media.length > 0 ? {coverUrl: media[0]!.url, mediaUrls: media.map((entry) => entry.url)} : {}),
            ...(platformMeta !== null ? {platformMeta} : {}),
            scoreBreakdown,
            topics,
            isRead,
            isExploration: false,
            ...(cluster !== null ? {cluster} : {}),
        };

        const isExplorationEligible = !isRead
            && domainHits.length === 0
            && semanticRaw < 58
            && shortTermPoints <= 1.5
            && densityScore >= 6.0;

        candidates.push({
            row,
            sourceKind,
            card,
            densityScore,
            semanticRaw,
            topicSet: new Set(topics.map((topic) => topic.toLowerCase())),
            timestamp: published,
            isExplorationEligible,
            isShortTermHot: ageHours <= 72 && shortTermPoints >= 2,
            isClusterHot: cluster !== null && cluster.count >= 2,
        });
    }

    if (candidates.length === 0) return [];

    // 非 recommended 视图按各自目标直接排序（保留跨源去重与已读过滤）
    if (mode === "latest") {
        return candidates
            .sort((a, b) => b.timestamp - a.timestamp || b.card.score - a.card.score)
            .slice(0, limit)
            .map((entry) => entry.card);
    }

    if (mode === "deep") {
        const deepRank = (entry: ScoredCandidate): number =>
            entry.densityScore * 10
            + Math.min(25, entry.card.readMinutes * 2.5)
            + (entry.row.content_text.length >= 1200 ? 8 : 0)
            + entry.card.scoreBreakdown!.semantic * 0.35
            + (entry.card.isRead ? -10 : 0);
        return candidates
            .sort((a, b) => deepRank(b) - deepRank(a) || b.timestamp - a.timestamp)
            .slice(0, limit)
            .map((entry) => entry.card);
    }

    if (mode === "hot") {
        const hotRank = (entry: ScoredCandidate): number => {
            const cluster = entry.card.cluster;
            const clusterScore = cluster
                ? 50 + cluster.sourceKinds.length * 18 + cluster.count * 6
                : 0;
            return clusterScore
                + entry.row.signal_score * 20
                + entry.densityScore * 3.5
                + entry.card.scoreBreakdown!.freshness;
        };
        return candidates
            .sort((a, b) => hotRank(b) - hotRank(a) || b.timestamp - a.timestamp)
            .slice(0, limit)
            .map((entry) => entry.card);
    }

    // recommended 模式：4 路召回融合 + MMR 多样性打散 + 探索位护栏
    return applyMmrAndExploration(candidates, {limit, explorationRatio: clamp(explorationRatio, 0, 0.3)});
}

function applyMmrAndExploration(
    candidates: readonly ScoredCandidate[],
    options: {readonly limit: number; readonly explorationRatio: number},
): DeepArticleCard[] {
    const targetCount = Math.min(options.limit, candidates.length);
    const remaining = [...candidates].sort((a, b) => b.card.score - a.card.score || b.timestamp - a.timestamp);
    const selected: ScoredCandidate[] = [];
    const selectedCards: DeepArticleCard[] = [];
    const sourceCountInTop10 = new Map<string, number>();

    const ratio = options.explorationRatio;
    const exploreStride = ratio > 0 ? Math.max(3, Math.round(1 / ratio)) : 0;

    const violatesConsecutive = (cand: ScoredCandidate, prev: ScoredCandidate | undefined): boolean => {
        if (prev === undefined) return false;
        if (cand.row.source_id === prev.row.source_id) return true;
        const prevAuthor = prev.row.author_name?.trim().toLowerCase() ?? "";
        const candAuthor = cand.row.author_name?.trim().toLowerCase() ?? "";
        if (prevAuthor !== "" && prevAuthor === candAuthor) return true;
        return false;
    };

    const violatesTop10Cap = (cand: ScoredCandidate, slot: number): boolean => {
        if (slot >= 10) return false;
        return (sourceCountInTop10.get(cand.row.source_id) ?? 0) >= 2;
    };

    for (let slot = 0; slot < targetCount && remaining.length > 0; slot += 1) {
        const prev = selected.at(-1);

        // 视野探索槽位：按 explorationRatio 节奏精准插入 1 条高密度圈外探索卡
        const isExploreSlot = exploreStride > 0 && slot > 0 && (slot + 1) % exploreStride === 0;
        if (isExploreSlot) {
            const exploreIdx = findBestCandidate(
                remaining,
                selected,
                prev,
                slot,
                violatesConsecutive,
                violatesTop10Cap,
                (cand) => cand.isExplorationEligible,
                (cand) => cand.densityScore * 10 + cand.card.scoreBreakdown!.freshness,
            );
            if (exploreIdx >= 0) {
                const [picked] = remaining.splice(exploreIdx, 1);
                selected.push(picked!);
                if (slot < 10) {
                    sourceCountInTop10.set(picked!.row.source_id, (sourceCountInTop10.get(picked!.row.source_id) ?? 0) + 1);
                }
                const exploreReasons = picked!.card.reasons.some((r) => r.includes("视野探索"))
                    ? picked!.card.reasons
                    : ["高信息密度 · 视野探索", ...picked!.card.reasons.filter((r) => r !== "最近更新")].slice(0, 3);
                selectedCards.push({
                    ...picked!.card,
                    isExploration: true,
                    reasons: exploreReasons,
                });
                continue;
            }
        }

        const pickedIdx = findBestCandidate(
            remaining,
            selected,
            prev,
            slot,
            violatesConsecutive,
            violatesTop10Cap,
            () => true,
            (cand) => {
                // 多路召回融合奖励：短期热追与跨源共鸣适度加权，防止纯单路霸榜
                const recallBoost = (cand.isShortTermHot ? 2.2 : 0) + (cand.isClusterHot ? 2.5 : 0);
                // MMR 多样性惩罚：与已选条目话题越重合、或与上一条同平台（B站/X/RSS）时适当让位
                let maxTopicSim = 0;
                for (const chosen of selected.slice(-6)) {
                    const sim = topicJaccard(cand.topicSet, chosen.topicSet);
                    if (sim > maxTopicSim) maxTopicSim = sim;
                }
                const samePlatformPenalty = prev !== undefined && prev.sourceKind === cand.sourceKind ? 3.2 : 0;
                return cand.card.score + recallBoost - maxTopicSim * 9 - samePlatformPenalty;
            },
        );
        const index = pickedIdx >= 0 ? pickedIdx : 0;
        const [picked] = remaining.splice(index, 1);
        selected.push(picked!);
        if (slot < 10) {
            sourceCountInTop10.set(picked!.row.source_id, (sourceCountInTop10.get(picked!.row.source_id) ?? 0) + 1);
        }
        selectedCards.push(picked!.card);
    }

    return selectedCards;
}

function findBestCandidate(
    remaining: readonly ScoredCandidate[],
    _selected: readonly ScoredCandidate[],
    prev: ScoredCandidate | undefined,
    slot: number,
    violatesConsecutive: (cand: ScoredCandidate, prev: ScoredCandidate | undefined) => boolean,
    violatesTop10Cap: (cand: ScoredCandidate, slot: number) => boolean,
    predicate: (cand: ScoredCandidate) => boolean,
    scorer: (cand: ScoredCandidate) => number,
): number {
    // 严格护栏 -> 退化仅守不连出 -> 退化仅满足谓词
    const tiers: Array<(cand: ScoredCandidate) => boolean> = [
        (cand) => predicate(cand) && !violatesConsecutive(cand, prev) && !violatesTop10Cap(cand, slot),
        (cand) => predicate(cand) && !violatesConsecutive(cand, prev),
        (cand) => predicate(cand),
    ];

    for (const check of tiers) {
        let bestIdx = -1;
        let bestVal = -Infinity;
        for (let i = 0; i < remaining.length; i += 1) {
            const cand = remaining[i]!;
            if (!check(cand)) continue;
            const val = scorer(cand);
            if (val > bestVal) {
                bestVal = val;
                bestIdx = i;
            }
        }
        if (bestIdx >= 0) return bestIdx;
    }
    return -1;
}
