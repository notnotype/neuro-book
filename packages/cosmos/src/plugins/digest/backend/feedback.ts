/**
 * 全链路显隐式行为反馈闭环与双周期衰减兴趣模型：
 * - 所有显隐式行为写入 `user_events`（统一记录 `producer_id`，为 Phase 3 自营 Bot 团队积分核算预留契约）；
 * - 实时按半衰期指数衰减更新 `interest_weights`（长期 30 天半衰期 / 短期 3 天半衰期）；
 * - 显式「多看 / 少看」同时支持精确撤销（`undoFeedback`），可无损还原 `feed_feedback`、`user_events` 与 `interest_weights`。
 */

import type {Database} from "bun:sqlite";

import {newId} from "cosmos/shared/ids";
import {extractTerms} from "cosmos/shared/terms";

import type {
    FeedbackOptions,
    FeedbackRecord,
    FeedbackScope,
    InterestKind,
    InterestWeightView,
    UserEventInput,
    UserEventsResult,
    UserEventType,
} from "../shared/contracts";
import {safeStringArray} from "./enrichment";

const HOUR = 3_600_000;
export const LONG_HALF_LIFE_MS = 30 * 24 * HOUR;
export const SHORT_HALF_LIFE_MS = 3 * 24 * HOUR;
const SCORE_MIN = -30;
const SCORE_MAX = 50;
const IMPRESSION_DEDUP_MS = 10 * 60 * 1000;

export interface FeedbackItemRow {
    readonly id: string;
    readonly source_id: string;
    readonly source_name: string;
    readonly title: string;
    readonly summary: string | null;
    readonly author_name: string | null;
    readonly author_handle: string | null;
    readonly topics_json: string | null;
}

interface InterestRow {
    readonly kind: InterestKind;
    readonly key: string;
    readonly label: string;
    readonly long_score: number;
    readonly short_score: number;
    readonly muted: number;
    readonly updated_at: number;
}

interface WeightUndoEntry {
    readonly kind: InterestKind;
    readonly key: string;
    readonly prev: InterestRow | null;
    readonly delta: number;
}

interface FeedbackUndoRecord {
    readonly eventId: string;
    readonly weights: readonly WeightUndoEntry[];
}

export function normalizeInterestKey(raw: string): string {
    return raw.trim().toLowerCase().replace(/\s+/gu, " ");
}

export function decayScore(score: number, elapsedMs: number, halfLifeMs: number): number {
    if (score === 0 || elapsedMs <= 0) return score;
    return score * Math.pow(0.5, elapsedMs / halfLifeMs);
}

function clamp(value: number, min: number, max: number): number {
    return Math.min(max, Math.max(min, value));
}

function round2(value: number): number {
    return Math.round(value * 100) / 100;
}

export function deriveProducerId(item: Pick<FeedbackItemRow, "source_id" | "author_handle" | "author_name">): string {
    const handle = item.author_handle?.trim();
    if (handle) return `author:${handle.toLowerCase()}`;
    const author = item.author_name?.trim();
    if (author) return `author:${author.toLowerCase()}`;
    return item.source_id;
}

/** 计算一条行为信号的标准权重增量，并识别深度阅读与秒关退回。 */
export function resolveEventWeight(input: UserEventInput): {readonly effectiveType: UserEventType; readonly weightDelta: number} {
    const dwellMs = input.dwellMs ?? 0;
    const scrollRatio = input.scrollRatio ?? 0;
    switch (input.eventType) {
        case "impression":
            return {effectiveType: "impression", weightDelta: 0};
        case "open":
            return {effectiveType: "open", weightDelta: 1};
        case "read_progress":
            if (scrollRatio >= 0.6 || dwellMs >= 45_000) {
                return {effectiveType: "read_progress", weightDelta: 2.5};
            }
            if (dwellMs > 0 && dwellMs < 5_000 && scrollRatio < 0.15) {
                return {effectiveType: "quick_bounce", weightDelta: -0.5};
            }
            return {effectiveType: "read_progress", weightDelta: 0};
        case "quick_bounce":
            return {effectiveType: "quick_bounce", weightDelta: -0.5};
        case "bookmark":
        case "excerpt":
            return {effectiveType: input.eventType, weightDelta: 5};
        case "more":
            return {effectiveType: "more", weightDelta: 3};
        case "less":
            return {effectiveType: "less", weightDelta: -4};
    }
}

export interface FeedbackStore {
    recordFeedback(itemId: string, signal: "more" | "less", options?: FeedbackOptions): FeedbackRecord;
    undoFeedback(feedbackId: string): {readonly removed: boolean};
    recordEvents(events: readonly UserEventInput[]): UserEventsResult;
    listOverviewWeights(now: number): {
        readonly longTermTopics: readonly InterestWeightView[];
        readonly shortTermTopics: readonly InterestWeightView[];
        readonly mutedEntries: readonly InterestWeightView[];
    };
    deleteInterest(kind: InterestKind, key: string): {readonly removed: boolean};
    unmuteInterest(kind: InterestKind, key: string): {readonly restored: boolean};
    loadActiveWeights(now: number): ReadonlyMap<string, {readonly longScore: number; readonly shortScore: number; readonly muted: boolean; readonly label: string}>;
    loadUserSignals(now: number): {
        readonly readItemIds: ReadonlySet<string>;
        readonly bouncedItemIds: ReadonlySet<string>;
        readonly unclickedImpressions: ReadonlyMap<string, number>;
        readonly explicitLessItemIds: ReadonlySet<string>;
    };
}

export function createFeedbackStore(db: Database, clock: {now(): number}): FeedbackStore {
    const selectItem = db.query<FeedbackItemRow, [string]>(
        `SELECT i.id, i.source_id, s.name AS source_name, i.title, i.summary,
                i.author_name, i.author_handle, e.topics_json
         FROM items i
         JOIN sources s ON s.id = i.source_id
         LEFT JOIN item_enrichments e ON e.item_id = i.id
         WHERE i.id = ?`,
    );
    const selectInterest = db.query<InterestRow, [string, string]>(
        "SELECT kind, key, label, long_score, short_score, muted, updated_at FROM interest_weights WHERE kind = ? AND key = ?",
    );
    const upsertInterest = db.query(
        `INSERT INTO interest_weights (kind, key, label, long_score, short_score, muted, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)
         ON CONFLICT(kind, key) DO UPDATE SET
            label = excluded.label,
            long_score = excluded.long_score,
            short_score = excluded.short_score,
            muted = excluded.muted,
            updated_at = excluded.updated_at`,
    );
    const deleteInterestStmt = db.query("DELETE FROM interest_weights WHERE kind = ? AND key = ?");
    const insertEvent = db.query(
        `INSERT INTO user_events (
            id, item_id, source_id, producer_id, event_type, scope, target_value,
            dwell_ms, scroll_ratio, weight_delta, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const recentImpression = db.query<{id: string}, [string, number]>(
        `SELECT id FROM user_events
         WHERE item_id = ? AND event_type = 'impression' AND created_at >= ?
         LIMIT 1`,
    );
    const deleteEventById = db.query("DELETE FROM user_events WHERE id = ?");
    const insertLegacyFeedback = db.query(
        "INSERT INTO feed_feedback (id, item_id, source_id, signal, terms_json, created_at) VALUES (?, ?, ?, ?, ?, ?)",
    );
    const deleteLegacyFeedback = db.query("DELETE FROM feed_feedback WHERE id = ?");
    const saveUndoState = db.query(
        `INSERT INTO connector_state (namespace, key, value_json, version, updated_at)
         VALUES ('digest', ?, ?, 1, ?)
         ON CONFLICT(namespace, key) DO UPDATE SET value_json = excluded.value_json, version = connector_state.version + 1, updated_at = excluded.updated_at`,
    );
    const readUndoState = db.query<{value_json: string}, [string]>(
        "SELECT value_json FROM connector_state WHERE namespace = 'digest' AND key = ?",
    );
    const deleteUndoState = db.query("DELETE FROM connector_state WHERE namespace = 'digest' AND key = ?");

    const applyWeightDelta = (
        kind: InterestKind,
        rawKey: string,
        label: string,
        delta: number,
        muteFlag: 0 | 1 | null,
        now: number,
        undoLog?: WeightUndoEntry[],
    ): void => {
        const key = normalizeInterestKey(rawKey);
        if (key === "") return;
        const existing = selectInterest.get(kind, key);
        const elapsed = existing === null ? 0 : Math.max(0, now - existing.updated_at);
        const prevLong = existing === null ? 0 : decayScore(existing.long_score, elapsed, LONG_HALF_LIFE_MS);
        const prevShort = existing === null ? 0 : decayScore(existing.short_score, elapsed, SHORT_HALF_LIFE_MS);
        const nextLong = round2(clamp(prevLong + delta, SCORE_MIN, SCORE_MAX));
        const nextShort = round2(clamp(prevShort + delta, SCORE_MIN, SCORE_MAX));
        const nextMuted = muteFlag === null ? (existing?.muted ?? 0) : muteFlag;
        undoLog?.push({kind, key, prev: existing, delta});
        upsertInterest.run(kind, key, label.trim() || rawKey.trim(), nextLong, nextShort, nextMuted, now);
    };

    const applyEventToWeights = (
        item: FeedbackItemRow,
        producerId: string,
        effectiveType: UserEventType,
        scope: FeedbackScope,
        targetValue: string | null,
        weightDelta: number,
        now: number,
        undoLog?: WeightUndoEntry[],
    ): void => {
        if (weightDelta === 0) return;
        const muteFlag: 0 | 1 | null = effectiveType === "less" ? 1 : effectiveType === "more" ? 0 : null;

        if (scope === "topic" && targetValue) {
            applyWeightDelta("topic", targetValue, targetValue, weightDelta, muteFlag, now, undoLog);
            return;
        }
        if (scope === "author") {
            const author = targetValue ?? item.author_name ?? item.author_handle ?? "";
            if (author !== "") {
                applyWeightDelta("author", author, author, weightDelta, muteFlag, now, undoLog);
                return;
            }
        }
        if (scope === "source") {
            const sourceKey = targetValue && targetValue !== item.source_name ? targetValue : item.source_id;
            const sourceLabel = item.source_name;
            applyWeightDelta("source", sourceKey, sourceLabel, weightDelta, muteFlag, now, undoLog);
            return;
        }

        // scope === 'item'（含 open / read_progress / quick_bounce / bookmark / excerpt / item 级 more & less）
        applyWeightDelta("source", item.source_id, item.source_name, round2(weightDelta * 0.4), null, now, undoLog);
        applyWeightDelta("producer", producerId, item.author_name ?? item.source_name, round2(weightDelta * 0.5), null, now, undoLog);
        const author = item.author_name ?? item.author_handle;
        if (author) {
            applyWeightDelta("author", author, author, round2(weightDelta * 0.4), null, now, undoLog);
        }
        const storedTopics = safeStringArray(item.topics_json);
        const topics = storedTopics.length > 0 ? storedTopics.slice(0, 4) : extractTerms(`${item.title} ${item.summary ?? ""}`, 4);
        for (const topic of topics) {
            applyWeightDelta("topic", topic, topic, round2(weightDelta * 0.6), null, now, undoLog);
        }
    };

    const recordSingleEvent = (input: UserEventInput, now: number, undoLog?: WeightUndoEntry[]): string | null => {
        const item = selectItem.get(input.itemId);
        if (item === null) return null;
        const scope: FeedbackScope = input.scope ?? "item";
        const targetValue = input.targetValue?.trim() ? input.targetValue.trim() : null;
        const {effectiveType, weightDelta} = resolveEventWeight(input);

        if (effectiveType === "impression") {
            const dup = recentImpression.get(item.id, now - IMPRESSION_DEDUP_MS);
            if (dup !== null) return null;
        }

        const eventId = newId("evt");
        const producerId = input.producerId?.trim() ? input.producerId.trim() : deriveProducerId(item);
        insertEvent.run(
            eventId,
            item.id,
            item.source_id,
            producerId,
            effectiveType,
            scope,
            targetValue,
            Math.max(0, Math.round(input.dwellMs ?? 0)),
            clamp(input.scrollRatio ?? 0, 0, 1),
            weightDelta,
            now,
        );
        applyEventToWeights(item, producerId, effectiveType, scope, targetValue, weightDelta, now, undoLog);
        return eventId;
    };

    return {
        recordFeedback(itemId, signal, options = {}): FeedbackRecord {
            const item = selectItem.get(itemId);
            if (item === null) return {ok: false, code: "not_found"};
            const now = clock.now();
            const feedbackId = newId("fb");
            const scope: FeedbackScope = options.scope ?? "item";
            const targetValue = options.targetValue?.trim() ? options.targetValue.trim() : undefined;

            db.transaction(() => {
                // 保持 `feed_feedback` 向后兼容：item 级显式反馈照旧落表；带 scope 时也记入但用 user_events + interest_weights 精确驱动
                if (scope === "item") {
                    const terms = extractTerms(`${item.title} ${item.summary ?? ""}`, 12);
                    insertLegacyFeedback.run(feedbackId, item.id, item.source_id, signal, JSON.stringify(terms), now);
                }
                const undoLog: WeightUndoEntry[] = [];
                const eventId = recordSingleEvent(
                    {
                        itemId: item.id,
                        eventType: signal,
                        scope,
                        ...(targetValue === undefined ? {} : {targetValue}),
                    },
                    now,
                    undoLog,
                );
                if (eventId !== null) {
                    const undoRecord: FeedbackUndoRecord = {eventId, weights: undoLog};
                    saveUndoState.run(`undo:${feedbackId}`, JSON.stringify(undoRecord), now);
                }
            })();

            return {ok: true, feedbackId};
        },

        undoFeedback(feedbackId): {readonly removed: boolean} {
            let removed = false;
            db.transaction(() => {
                const legacyDeleted = deleteLegacyFeedback.run(feedbackId).changes > 0;
                const stateRow = readUndoState.get(`undo:${feedbackId}`);
                let eventDeleted = false;
                if (stateRow !== null) {
                    const parsed = JSON.parse(stateRow.value_json) as FeedbackUndoRecord;
                    eventDeleted = deleteEventById.run(parsed.eventId).changes > 0;
                    // 按写入逆序精确回滚本次反馈造成的权重变化（兼容乱序撤销）
                    for (let index = parsed.weights.length - 1; index >= 0; index -= 1) {
                        const entry = parsed.weights[index]!;
                        const current = selectInterest.get(entry.kind, entry.key);
                        if (current === null) continue;
                        const nextLong = round2(current.long_score - entry.delta);
                        const nextShort = round2(current.short_score - entry.delta);
                        const restoredMuted = entry.prev?.muted ?? 0;
                        if (entry.prev === null && Math.abs(nextLong) < 0.01 && Math.abs(nextShort) < 0.01 && restoredMuted === 0) {
                            deleteInterestStmt.run(entry.kind, entry.key);
                        } else {
                            upsertInterest.run(
                                entry.kind,
                                entry.key,
                                current.label,
                                nextLong,
                                nextShort,
                                restoredMuted,
                                entry.prev?.updated_at ?? current.updated_at,
                            );
                        }
                    }
                    deleteUndoState.run(`undo:${feedbackId}`);
                }
                removed = legacyDeleted || eventDeleted;
            })();
            return {removed};
        },

        recordEvents(events): UserEventsResult {
            const now = clock.now();
            const eventIds: string[] = [];
            db.transaction(() => {
                for (const event of events) {
                    const id = recordSingleEvent(event, now);
                    if (id !== null) eventIds.push(id);
                }
            })();
            return {ok: true, recorded: eventIds.length, eventIds};
        },

        listOverviewWeights(now) {
            const rows = db.query<InterestRow, []>(
                "SELECT kind, key, label, long_score, short_score, muted, updated_at FROM interest_weights",
            ).all();

            const views: InterestWeightView[] = rows.map((row) => {
                const elapsed = Math.max(0, now - row.updated_at);
                return {
                    kind: row.kind,
                    key: row.key,
                    label: row.label,
                    longScore: round2(decayScore(row.long_score, elapsed, LONG_HALF_LIFE_MS)),
                    shortScore: round2(decayScore(row.short_score, elapsed, SHORT_HALF_LIFE_MS)),
                    muted: row.muted === 1,
                    updatedAt: row.updated_at,
                };
            });

            const longTermTopics = views
                .filter((entry) => entry.kind === "topic" && !entry.muted && entry.longScore > 0.1)
                .sort((a, b) => b.longScore - a.longScore || b.updatedAt - a.updatedAt)
                .slice(0, 16);

            const shortCutoff = now - 72 * HOUR;
            const shortTermTopics = views
                .filter((entry) => entry.kind === "topic" && !entry.muted && entry.shortScore > 0.1 && entry.updatedAt >= shortCutoff)
                .sort((a, b) => b.shortScore - a.shortScore || b.updatedAt - a.updatedAt)
                .slice(0, 16);

            const mutedEntries = views
                .filter((entry) => entry.muted)
                .sort((a, b) => b.updatedAt - a.updatedAt);

            return {longTermTopics, shortTermTopics, mutedEntries};
        },

        deleteInterest(kind, key) {
            const normalized = normalizeInterestKey(key);
            const result = deleteInterestStmt.run(kind, normalized);
            return {removed: result.changes > 0};
        },

        unmuteInterest(kind, key) {
            const normalized = normalizeInterestKey(key);
            const existing = selectInterest.get(kind, normalized);
            if (existing === null || existing.muted !== 1) return {restored: false};
            upsertInterest.run(
                existing.kind,
                existing.key,
                existing.label,
                Math.max(0, existing.long_score),
                Math.max(0, existing.short_score),
                0,
                clock.now(),
            );
            return {restored: true};
        },

        loadActiveWeights(now) {
            const rows = db.query<InterestRow, []>(
                "SELECT kind, key, label, long_score, short_score, muted, updated_at FROM interest_weights",
            ).all();
            const map = new Map<string, {readonly longScore: number; readonly shortScore: number; readonly muted: boolean; readonly label: string}>();
            for (const row of rows) {
                const elapsed = Math.max(0, now - row.updated_at);
                map.set(`${row.kind}:${row.key}`, {
                    longScore: decayScore(row.long_score, elapsed, LONG_HALF_LIFE_MS),
                    shortScore: decayScore(row.short_score, elapsed, SHORT_HALF_LIFE_MS),
                    muted: row.muted === 1,
                    label: row.label,
                });
            }
            return map;
        },

        loadUserSignals(now) {
            const readRows = db.query<{item_id: string}, []>(
                `SELECT DISTINCT item_id FROM user_events
                 WHERE (event_type = 'read_progress' AND (scroll_ratio >= 0.6 OR dwell_ms >= 45000))
                    OR event_type IN ('bookmark', 'excerpt')`,
            ).all();
            const readItemIds = new Set(readRows.map((row) => row.item_id));

            const bounceRows = db.query<{item_id: string}, []>(
                `SELECT DISTINCT item_id FROM user_events WHERE event_type = 'quick_bounce'`,
            ).all();
            const bouncedItemIds = new Set(bounceRows.map((row) => row.item_id));

            const lessItemRows = db.query<{item_id: string}, []>(
                `SELECT DISTINCT item_id FROM user_events WHERE event_type = 'less' AND scope = 'item'`,
            ).all();
            const explicitLessItemIds = new Set(lessItemRows.map((row) => row.item_id));

            // 统计近 24h 内未点开过的连续曝光次数，用于信息流疲劳惩罚
            const impCutoff = now - 24 * HOUR;
            const impRows = db.query<{item_id: string; imp_count: number}, [number]>(
                `SELECT e.item_id, COUNT(*) AS imp_count
                 FROM user_events e
                 WHERE e.event_type = 'impression' AND e.created_at >= ?
                   AND NOT EXISTS (
                       SELECT 1 FROM user_events e2
                       WHERE e2.item_id = e.item_id
                         AND e2.event_type IN ('open', 'read_progress', 'bookmark', 'excerpt')
                         AND e2.created_at >= e.created_at
                   )
                 GROUP BY e.item_id`,
            ).all(impCutoff);
            const unclickedImpressions = new Map<string, number>();
            for (const row of impRows) unclickedImpressions.set(row.item_id, row.imp_count);

            return {readItemIds, bouncedItemIds, unclickedImpressions, explicitLessItemIds};
        },
    };
}
