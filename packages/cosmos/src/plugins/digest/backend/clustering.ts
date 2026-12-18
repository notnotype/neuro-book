/**
 * 跨源事件聚类（Phase 2B · Story Clustering）：
 * - 对近 72 小时内的多平台条目（RSS / B 站 / X / QQ 话题）执行确定性 + 语义实体混合聚类；
 * - 规则层：规范化去参 URL 完全匹配、归一化标题相似度 + 语义实体/主题重叠度；边界样本在模型可用时可批量二次确认；
 * - 簇内按「信息密度 + 原文完整度 + 语义分」选 1 条主卡（`lead_item_id`），持久化到 `stories(kind='cross_source_cluster')`、
 *   `story_clusters`、`story_members` 与 `items.story_id`，与 QQ `topic_pulse` 完全隔离、零破坏。
 */

import {createHash} from "node:crypto";
import type {Database} from "bun:sqlite";

import type {CosmosAgentService} from "cosmos/plugins/agent/shared/contracts";
import type {CosmosQqService} from "cosmos/plugins/channels-qq/shared/contracts";
import type {ModelsService} from "cosmos/plugins/models/shared/contracts";
import type {CosmosSourceKind} from "cosmos/shared/item-meta";
import {extractTerms} from "cosmos/shared/terms";

import {CLUSTER_VERIFY_PROFILE} from "../shared/contracts";
import type {ArticleClusterSummary, ClusterSiblingSummary, EnrichmentRoleOption} from "../shared/contracts";
import {extractEntities, resolveEnrichmentRole, safeStringArray} from "./enrichment";

const HOUR = 3_600_000;
const CLUSTER_WINDOW_HOURS = 72;
const CLUSTER_CANDIDATE_LIMIT = 240;
const MAX_BOUNDARY_PAIRS = 12;

const TRACKING_PARAMS = new Set([
    "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "utm_id",
    "spm", "spm_id_from", "from", "ref", "source", "fbclid", "gclid", "mc_cid", "mc_eid",
    "s", "t", "vd_source", "share_source", "share_medium", "share_plat", "share_session_id",
]);

interface ClusterCandidateRow {
    readonly id: string;
    readonly source_id: string;
    readonly source_kind: string;
    readonly source_name: string;
    readonly title: string;
    readonly summary: string | null;
    readonly content_text: string;
    readonly web_url: string | null;
    readonly published_at: number | null;
    readonly captured_at: number;
    readonly signal_flags_json: string;
    readonly topics_json: string | null;
    readonly entities_json: string | null;
    readonly density_score: number | null;
    readonly semantic_score: number | null;
}

interface CandidateFeatures {
    readonly row: ClusterCandidateRow;
    readonly sourceKind: CosmosSourceKind;
    readonly canonicalUrl: string | null;
    readonly titleTokens: ReadonlySet<string>;
    readonly entities: ReadonlySet<string>;
    readonly topics: ReadonlySet<string>;
    readonly densityScore: number;
    readonly semanticScore: number;
    readonly timestamp: number;
}

function toSourceKind(raw: string): CosmosSourceKind {
    if (raw === "bilibili" || raw === "x" || raw === "qq_group" || raw === "manual") return raw;
    return "rss";
}

/** 规范化 URL：统一小写主机、去除 `www.`、锚点与常见追踪查询参数，用于跨源同链接必归簇判定。 */
export function normalizeCanonicalUrl(rawUrl: string | null | undefined): string | null {
    if (!rawUrl) return null;
    const trimmed = rawUrl.trim();
    if (!/^https?:\/\//iu.test(trimmed)) return null;
    try {
        const parsed = new URL(trimmed);
        const host = parsed.hostname.toLowerCase().replace(/^www\./u, "");
        const keptParams: Array<[string, string]> = [];
        for (const [key, value] of parsed.searchParams.entries()) {
            const lowerKey = key.toLowerCase();
            if (lowerKey.startsWith("utm_") || TRACKING_PARAMS.has(lowerKey)) continue;
            keptParams.push([lowerKey, value]);
        }
        keptParams.sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
        const pathname = parsed.pathname.replace(/\/+$/u, "") || "/";
        const search = keptParams.length > 0 ? `?${keptParams.map(([k, v]) => `${k}=${v}`).join("&")}` : "";
        return `${host}${pathname}${search}`;
    } catch {
        return null;
    }
}

function normalizeTitleTokens(title: string): Set<string> {
    const stripped = title
        .replace(/^(?:【[^】]{1,12}】|\[[^\]]{1,12}\])\s*/gu, "")
        .replace(/[^\p{L}\p{N}\s]+/gu, " ")
        .trim();
    return new Set(extractTerms(stripped, 32));
}

function jaccard(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
    if (a.size === 0 || b.size === 0) return 0;
    let intersection = 0;
    for (const item of a) if (b.has(item)) intersection += 1;
    const union = a.size + b.size - intersection;
    return union === 0 ? 0 : intersection / union;
}

function overlapCount(a: ReadonlySet<string>, b: ReadonlySet<string>): number {
    let count = 0;
    for (const item of a) if (b.has(item)) count += 1;
    return count;
}

class UnionFind {
    private readonly parent: number[];
    constructor(size: number) {
        this.parent = Array.from({length: size}, (_, index) => index);
    }
    find(index: number): number {
        let root = index;
        while (this.parent[root]! !== root) root = this.parent[root]!;
        let cursor = index;
        while (this.parent[cursor]! !== root) {
            const next = this.parent[cursor]!;
            this.parent[cursor] = root;
            cursor = next;
        }
        return root;
    }
    union(a: number, b: number): void {
        const ra = this.find(a);
        const rb = this.find(b);
        if (ra !== rb) this.parent[rb] = ra;
    }
}

function leadScore(feature: CandidateFeatures): number {
    const lengthBonus = Math.min(20, Math.log10(feature.row.content_text.length + 10) * 6);
    const kindBonus = feature.sourceKind === "rss"
        ? 6
        : feature.sourceKind === "bilibili"
            ? 4
            : feature.sourceKind === "x"
                ? 2
                : -12;
    return feature.densityScore * 8 + lengthBonus + feature.semanticScore * 0.4 + kindBonus;
}

export interface ClusteringDeps {
    readonly db: Database;
    readonly agent: CosmosAgentService;
    readonly models: ModelsService | null;
    readonly qq: CosmosQqService;
    readonly clock: {now(): number};
    readonly report: (event: string, message: string, data?: Readonly<Record<string, unknown>>) => void;
}

export interface ClusteringRunResult {
    readonly clusteredStories: number;
    readonly clusteredItems: number;
}

export async function runCrossSourceClustering(
    deps: ClusteringDeps,
    options: {readonly role: EnrichmentRoleOption; readonly windowHours?: number},
): Promise<ClusteringRunResult> {
    const now = deps.clock.now();
    const windowHours = options.windowHours ?? CLUSTER_WINDOW_HOURS;
    const cutoff = now - windowHours * HOUR;

    const rows = deps.db.query<ClusterCandidateRow, [number, number]>(
        `SELECT i.id, i.source_id, i.source_kind, s.name AS source_name, i.title, i.summary,
                i.content_text, i.web_url, i.published_at, i.captured_at, i.signal_flags_json,
                e.topics_json, e.entities_json, e.density_score, e.semantic_score
         FROM items i
         JOIN sources s ON s.id = i.source_id
         LEFT JOIN item_enrichments e ON e.item_id = i.id
         WHERE i.source_kind IN ('rss', 'bilibili', 'x', 'qq_group')
           AND s.deleted_at IS NULL
           AND COALESCE(i.published_at, i.captured_at) >= ?
         ORDER BY COALESCE(i.published_at, i.captured_at) DESC
         LIMIT ?`,
    ).all(cutoff, CLUSTER_CANDIDATE_LIMIT).filter((row) => !row.signal_flags_json.includes("from_self"));

    const features: CandidateFeatures[] = rows.map((row) => {
        const storedEntities = safeStringArray(row.entities_json);
        const entities = storedEntities.length > 0 ? storedEntities : extractEntities(row.title, row.summary, row.content_text);
        const storedTopics = safeStringArray(row.topics_json);
        const topics = storedTopics.length > 0 ? storedTopics : extractTerms(`${row.title} ${row.summary ?? ""}`, 8);
        return {
            row,
            sourceKind: toSourceKind(row.source_kind),
            canonicalUrl: normalizeCanonicalUrl(row.web_url),
            titleTokens: normalizeTitleTokens(row.title),
            entities: new Set(entities.map((entry) => entry.toLowerCase())),
            topics: new Set(topics.map((entry) => entry.toLowerCase())),
            densityScore: row.density_score ?? 5,
            semanticScore: row.semantic_score ?? 50,
            timestamp: row.published_at ?? row.captured_at,
        };
    });

    const uf = new UnionFind(features.length);
    const pairConfidence = new Map<string, number>();
    const boundaryPairs: Array<{readonly id: number; readonly a: number; readonly b: number}> = [];

    const edgeKey = (a: number, b: number): string => (a < b ? `${String(a)}:${String(b)}` : `${String(b)}:${String(a)}`);

    for (let i = 0; i < features.length; i += 1) {
        const left = features[i]!;
        for (let j = i + 1; j < features.length; j += 1) {
            const right = features[j]!;
            // 同源同日完全不同的文章不靠弱词硬凑，除非 URL 相同或标题高度一致
            const sameSource = left.row.source_id === right.row.source_id;

            // 1. URL 规范化去参完全匹配：跨源转发必归簇
            if (left.canonicalUrl !== null && left.canonicalUrl === right.canonicalUrl) {
                uf.union(i, j);
                pairConfidence.set(edgeKey(i, j), 1.0);
                continue;
            }

            const titleSim = jaccard(left.titleTokens, right.titleTokens);
            const sharedEntities = overlapCount(left.entities, right.entities);
            const entitySim = jaccard(left.entities, right.entities);
            const topicSim = jaccard(left.topics, right.topics);

            // 2. 强确定性匹配：高标题相似度或强实体+主题重叠
            if (titleSim >= 0.55) {
                uf.union(i, j);
                pairConfidence.set(edgeKey(i, j), 0.88);
                continue;
            }
            if (!sameSource && sharedEntities >= 2 && (titleSim >= 0.22 || topicSim >= 0.35 || entitySim >= 0.4)) {
                uf.union(i, j);
                pairConfidence.set(edgeKey(i, j), 0.82);
                continue;
            }
            if (!sameSource && sharedEntities >= 1 && titleSim >= 0.32 && topicSim >= 0.3) {
                uf.union(i, j);
                pairConfidence.set(edgeKey(i, j), 0.76);
                continue;
            }

            // 3. 跨平台边界样本：送轻量模型低成本二次确认（上限 12 对）
            if (
                !sameSource
                && boundaryPairs.length < MAX_BOUNDARY_PAIRS
                && sharedEntities >= 1
                && (titleSim >= 0.16 || topicSim >= 0.25)
            ) {
                boundaryPairs.push({id: boundaryPairs.length, a: i, b: j});
            }
        }
    }

    // 边界样本可选 LLM 二次确认
    if (boundaryPairs.length > 0) {
        const resolved = resolveEnrichmentRole(options.role, deps.agent, deps.models);
        if (resolved !== null) {
            const promptPayload = boundaryPairs.map((pair) => ({
                id: pair.id,
                a: {
                    source: features[pair.a]!.row.source_name,
                    title: deps.qq.redact(features[pair.a]!.row.title).slice(0, 120),
                    topics: [...features[pair.a]!.topics].slice(0, 4),
                },
                b: {
                    source: features[pair.b]!.row.source_name,
                    title: deps.qq.redact(features[pair.b]!.row.title).slice(0, 120),
                    topics: [...features[pair.b]!.topics].slice(0, 4),
                },
            }));
            try {
                const completed = await deps.agent.complete({
                    profile: CLUSTER_VERIFY_PROFILE,
                    input: {text: `请判断以下候选对是否报道同一具体事件，仅返回 JSON：{"pairs":[{"id":0,"sameEvent":true}]}\n${JSON.stringify(promptPayload)}`},
                    ...(resolved.role === undefined ? {} : {role: resolved.role}),
                });
                if (completed.ok && completed.result.error === null) {
                    const start = completed.result.text.indexOf("{");
                    const end = completed.result.text.lastIndexOf("}");
                    if (start >= 0 && end > start) {
                        const parsed = JSON.parse(completed.result.text.slice(start, end + 1)) as {pairs?: Array<{id?: unknown; sameEvent?: unknown}>};
                        for (const decision of parsed.pairs ?? []) {
                            if (typeof decision.id === "number" && decision.sameEvent === true) {
                                const pair = boundaryPairs[decision.id];
                                if (pair !== undefined) {
                                    uf.union(pair.a, pair.b);
                                    pairConfidence.set(edgeKey(pair.a, pair.b), 0.72);
                                }
                            }
                        }
                    }
                }
            } catch (error) {
                deps.report("cosmos.digest.cluster-verify-skipped", "Boundary cluster LLM check skipped.", {
                    error: error instanceof Error ? error.message : String(error),
                });
            }
        }
    }

    // 聚合成连通分量
    const groups = new Map<number, number[]>();
    for (let i = 0; i < features.length; i += 1) {
        const root = uf.find(i);
        const list = groups.get(root);
        if (list === undefined) groups.set(root, [i]);
        else list.push(i);
    }

    const clusters: Array<{
        readonly storyId: string;
        readonly lead: CandidateFeatures;
        readonly members: readonly CandidateFeatures[];
        readonly sourceKinds: readonly CosmosSourceKind[];
        readonly confidence: number;
        readonly latestAt: number;
    }> = [];

    for (const indices of groups.values()) {
        if (indices.length < 2) continue;
        const members = indices.map((index) => features[index]!);
        // 至少要有非 QQ 主卡内容（纯 QQ 群消息由原有 topic_pulse 承载，不重复建跨源事件）
        if (members.every((member) => member.sourceKind === "qq_group")) continue;

        const sortedMembers = [...members].sort((a, b) => leadScore(b) - leadScore(a) || b.timestamp - a.timestamp);
        const lead = sortedMembers[0]!;
        const sourceKinds = [...new Set(sortedMembers.map((member) => member.sourceKind))];
        const latestAt = Math.max(...sortedMembers.map((member) => member.timestamp));

        // 统计簇内边的平均置信度
        let confSum = 0;
        let confCount = 0;
        for (let a = 0; a < indices.length; a += 1) {
            for (let b = a + 1; b < indices.length; b += 1) {
                const value = pairConfidence.get(edgeKey(indices[a]!, indices[b]!));
                if (value !== undefined) {
                    confSum += value;
                    confCount += 1;
                }
            }
        }
        const confidence = confCount > 0 ? Math.round((confSum / confCount) * 100) / 100 : 0.75;
        const memberKey = sortedMembers.map((member) => member.row.id).sort().join("|");
        const storyId = `cluster_${createHash("sha1").update(memberKey).digest("hex").slice(0, 16)}`;

        clusters.push({
            storyId,
            lead,
            members: sortedMembers,
            sourceKinds,
            confidence,
            latestAt,
        });
    }

    // 事务内原子刷新 cross_source_cluster（不动任何 topic_pulse / event / document / thread）
    deps.db.transaction(() => {
        deps.db.query("DELETE FROM stories WHERE kind = 'cross_source_cluster'").run();

        const insertStory = deps.db.query(
            `INSERT INTO stories (
                id, title, summary, kind, producer, signal_level, status, read_state,
                revision, primary_item_id, item_count, latest_activity_at, created_at, updated_at
            ) VALUES (?, ?, ?, 'cross_source_cluster', 'system', 'normal', 'active', 'unread', 1, ?, ?, ?, ?, ?)`,
        );
        const insertCluster = deps.db.query(
            `INSERT INTO story_clusters (story_id, lead_item_id, source_kinds_json, confidence, updated_at)
             VALUES (?, ?, ?, ?, ?)`,
        );
        const insertMember = deps.db.query(
            `INSERT INTO story_members (story_id, item_id, role, confidence, added_at)
             VALUES (?, ?, ?, ?, ?)`,
        );
        const updateItemStory = deps.db.query("UPDATE items SET story_id = ? WHERE id = ?");

        for (const cluster of clusters) {
            const summary = cluster.lead.row.summary ?? `聚合 ${String(cluster.members.length)} 条跨源报道`;
            insertStory.run(
                cluster.storyId,
                cluster.lead.row.title,
                summary,
                cluster.lead.row.id,
                cluster.members.length,
                cluster.latestAt,
                now,
                now,
            );
            insertCluster.run(
                cluster.storyId,
                cluster.lead.row.id,
                JSON.stringify(cluster.sourceKinds),
                cluster.confidence,
                now,
            );
            for (const member of cluster.members) {
                insertMember.run(
                    cluster.storyId,
                    member.row.id,
                    member.row.id === cluster.lead.row.id ? "lead" : "sibling",
                    cluster.confidence,
                    now,
                );
                updateItemStory.run(cluster.storyId, member.row.id);
            }
        }
    })();

    return {
        clusteredStories: clusters.length,
        clusteredItems: clusters.reduce((sum, cluster) => sum + cluster.members.length, 0),
    };
}

export interface ClusterLookup {
    /** 每个已聚类条目对应的完整跨源簇摘要（siblings 列出同簇除自己外的其余视角）。 */
    readonly byItemId: ReadonlyMap<string, ArticleClusterSummary>;
    /** 每个已聚类条目所属簇的主卡 `lead_item_id`。 */
    readonly leadByItemId: ReadonlyMap<string, string>;
}

/** 一次批量读出当前所有 `cross_source_cluster`，供信息流折叠与精读多视角切换器复用。 */
export function loadActiveClusters(db: Database): ClusterLookup {
    const clusterRows = db.query<{
        story_id: string;
        lead_item_id: string;
        source_kinds_json: string;
    }, []>(
        `SELECT sc.story_id, sc.lead_item_id, sc.source_kinds_json
         FROM story_clusters sc
         JOIN stories st ON st.id = sc.story_id
         WHERE st.kind = 'cross_source_cluster' AND st.status = 'active'`,
    ).all();

    const byItemId = new Map<string, ArticleClusterSummary>();
    const leadByItemId = new Map<string, string>();
    if (clusterRows.length === 0) return {byItemId, leadByItemId};

    const memberRows = db.query<{
        story_id: string;
        item_id: string;
        role: string;
        title: string;
        source_name: string;
        source_kind: string;
        published_at: number | null;
        content_len: number;
    }, []>(
        `SELECT sm.story_id, sm.item_id, sm.role, i.title, s.name AS source_name,
                i.source_kind, i.published_at, LENGTH(i.content_text) AS content_len
         FROM story_members sm
         JOIN stories st ON st.id = sm.story_id
         JOIN items i ON i.id = sm.item_id
         JOIN sources s ON s.id = i.source_id
         WHERE st.kind = 'cross_source_cluster' AND st.status = 'active' AND s.deleted_at IS NULL
         ORDER BY CASE WHEN sm.role = 'lead' THEN 0 ELSE 1 END, COALESCE(i.published_at, i.captured_at) DESC`,
    ).all();

    const membersByStory = new Map<string, ClusterSiblingSummary[]>();
    for (const row of memberRows) {
        const entry: ClusterSiblingSummary = {
            itemId: row.item_id,
            title: row.title,
            sourceName: row.source_name,
            sourceKind: toSourceKind(row.source_kind),
            publishedAt: row.published_at,
            readMinutes: Math.max(1, Math.round(row.content_len / 500)),
        };
        const list = membersByStory.get(row.story_id);
        if (list === undefined) membersByStory.set(row.story_id, [entry]);
        else list.push(entry);
    }

    for (const cluster of clusterRows) {
        const members = membersByStory.get(cluster.story_id) ?? [];
        if (members.length < 2) continue;
        const sourceKinds = [...new Set(members.map((member) => member.sourceKind))];
        for (const member of members) {
            leadByItemId.set(member.itemId, cluster.lead_item_id);
            byItemId.set(member.itemId, {
                storyId: cluster.story_id,
                count: members.length,
                sourceKinds,
                siblings: members.filter((other) => other.itemId !== member.itemId),
            });
        }
    }

    return {byItemId, leadByItemId};
}
