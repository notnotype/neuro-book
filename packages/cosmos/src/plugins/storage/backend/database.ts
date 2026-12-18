/**
 * Cosmos 原生 `bun:sqlite` 数据库运行时：
 * - 使用 `@notnotype/nb-flock` 持有单写进程锁，避免多进程写竞争；
 * - 严格按序执行 PRAGMA（`busy_timeout = 5000` -> `journal_mode = WAL` -> `synchronous = NORMAL` -> `foreign_keys = ON`）；
 * - 启动即运行幂等迁移，并提供事务内同步更新 `items_fts` 与安全 FTS5 检索能力。
 */

import {Database} from "bun:sqlite";
import {mkdirSync} from "node:fs";
import {dirname} from "node:path";

import {tryLock} from "@notnotype/nb-flock";
import type {FileLock} from "@notnotype/nb-flock";

import type {CosmosFtsSearchHit, CosmosItemUpsertedEvent, CosmosItemUpsertInput, CosmosStorageService} from "../shared/contracts";
import {toFtsMatchQuery} from "./keys";
import {applyCosmosMigrations} from "./schema";

export const SQLITE_PRAGMA_SEQUENCE = [
    "PRAGMA busy_timeout = 5000",
    "PRAGMA journal_mode = WAL",
    "PRAGMA synchronous = NORMAL",
    "PRAGMA foreign_keys = ON",
] as const;

export interface OpenCosmosDatabaseOptions {
    readonly dbPath: string;
    readonly lockPath?: string;
    readonly onPragma?: (statement: string) => void;
}

export class CosmosDatabaseLockError extends Error {
    constructor(readonly lockPath: string) {
        super(`Cosmos SQLite 写锁已被其他进程占用：${lockPath}`);
        this.name = "CosmosDatabaseLockError";
    }
}

export interface CosmosDatabaseHandle extends CosmosStorageService {
    close(): void;
}

export function openCosmosDatabase(options: OpenCosmosDatabaseOptions): CosmosDatabaseHandle {
    const dbDir = dirname(options.dbPath);
    mkdirSync(dbDir, {recursive: true});

    const lockPath = options.lockPath ?? `${options.dbPath}.writer.lock`;
    const lock: FileLock | null = tryLock(lockPath);
    if (lock === null) {
        throw new CosmosDatabaseLockError(lockPath);
    }

    let db: Database | undefined;
    try {
        db = new Database(options.dbPath, {create: true});
        for (const pragma of SQLITE_PRAGMA_SEQUENCE) {
            options.onPragma?.(pragma);
            db.exec(pragma);
        }
        applyCosmosMigrations(db);
    } catch (error) {
        // 初始化失败时连接也要关：同进程重试启动会累积打开的文件描述符。
        try {
            db?.close(false);
        } finally {
            lock.release();
        }
        throw error;
    }

    const selectExisting = db.query<{id: string; content_fingerprint: string}, [string, string]>(
        "SELECT id, content_fingerprint FROM items WHERE source_id = ? AND external_key = ?",
    );
    const insertItem = db.query(
        `INSERT INTO items (
            id, source_id, story_id, external_key, content_fingerprint,
            source_kind, content_kind, title, summary, content_text,
            content_blocks_json, web_url, author_name, author_handle, media_json, platform_meta_json,
            signal_score, signal_flags_json, published_at, captured_at, updated_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    );
    const updateItem = db.query(
        `UPDATE items SET
            story_id = ?, content_fingerprint = ?, content_kind = ?,
            title = ?, summary = ?, content_text = ?, content_blocks_json = ?,
            web_url = ?, author_name = ?, author_handle = ?, media_json = ?, platform_meta_json = ?,
            signal_score = ?, signal_flags_json = ?, published_at = ?, updated_at = ?
        WHERE id = ?`,
    );
    // 指纹不含附件、作者账号与平台扩展元数据（它们不是“内容修订”），指纹相同时仍要把这三列刷新到最新值。
    const refreshMetadata = db.query(
        `UPDATE items SET
            media_json = COALESCE(?, media_json),
            author_handle = COALESCE(?, author_handle),
            platform_meta_json = COALESCE(?, platform_meta_json)
        WHERE id = ?`,
    );
    const deleteFts = db.query("DELETE FROM items_fts WHERE item_id = ?");
    const insertFts = db.query(
        "INSERT INTO items_fts (item_id, title, summary, content_text, author_name) VALUES (?, ?, ?, ?, ?)",
    );
    const searchFts = db.query<{
        item_id: string;
        title: string;
        summary: string | null;
        author_name: string | null;
        rank: number;
    }, [string, number]>(
        `SELECT item_id, title, summary, author_name, bm25(items_fts) AS rank
         FROM items_fts
         WHERE items_fts MATCH ?
         ORDER BY rank ASC
         LIMIT ?`,
    );

    let closed = false;
    const itemUpsertedListeners = new Set<(event: CosmosItemUpsertedEvent) => void>();

    const notifyItemUpserted = (event: CosmosItemUpsertedEvent): void => {
        if (!event.created && !event.changed) return;
        for (const listener of [...itemUpsertedListeners]) {
            try {
                listener(event);
            } catch {
                // 监听方异常不阻断采集主事务结果。
            }
        }
    };

    const transaction = <T>(fn: (database: Database) => T): T => db.transaction(() => fn(db))();

    const upsertItemWithFts = (input: CosmosItemUpsertInput): {readonly id: string; readonly created: boolean; readonly changed: boolean} => {
        const outcome = transaction(() => {
            const existing = selectExisting.get(input.sourceId, input.externalKey);
            if (existing === null) {
                insertItem.run(
                    input.id,
                    input.sourceId,
                    input.storyId ?? null,
                    input.externalKey,
                    input.contentFingerprint,
                    input.sourceKind,
                    input.contentKind ?? "article",
                    input.title,
                    input.summary ?? null,
                    input.contentText,
                    input.contentBlocksJson ?? null,
                    input.webUrl ?? null,
                    input.authorName ?? null,
                    input.authorHandle ?? null,
                    input.mediaJson ?? null,
                    input.platformMetaJson ?? null,
                    input.signalScore ?? 0,
                    input.signalFlagsJson ?? "[]",
                    input.publishedAt ?? null,
                    input.capturedAt,
                    input.updatedAt,
                );
                deleteFts.run(input.id);
                insertFts.run(
                    input.id,
                    input.title,
                    input.summary ?? "",
                    input.contentText,
                    input.authorName ?? "",
                );
                return {id: input.id, created: true, changed: true};
            }

            if (existing.content_fingerprint === input.contentFingerprint) {
                refreshMetadata.run(input.mediaJson ?? null, input.authorHandle ?? null, input.platformMetaJson ?? null, existing.id);
                return {id: existing.id, created: false, changed: false};
            }

            updateItem.run(
                input.storyId ?? null,
                input.contentFingerprint,
                input.contentKind ?? "article",
                input.title,
                input.summary ?? null,
                input.contentText,
                input.contentBlocksJson ?? null,
                input.webUrl ?? null,
                input.authorName ?? null,
                input.authorHandle ?? null,
                input.mediaJson ?? null,
                input.platformMetaJson ?? null,
                input.signalScore ?? 0,
                input.signalFlagsJson ?? "[]",
                input.publishedAt ?? null,
                input.updatedAt,
                existing.id,
            );
            deleteFts.run(existing.id);
            insertFts.run(
                existing.id,
                input.title,
                input.summary ?? "",
                input.contentText,
                input.authorName ?? "",
            );
            return {id: existing.id, created: false, changed: true};
        });
        notifyItemUpserted({...outcome, sourceKind: input.sourceKind});
        return outcome;
    };

    const searchItemsFts = (query: string, limit = 20): CosmosFtsSearchHit[] => {
        const safeMatch = toFtsMatchQuery(query);
        if (safeMatch === null) return [];
        const safeLimit = Math.max(1, Math.min(200, Math.floor(limit)));
        return searchFts.all(safeMatch, safeLimit).map((row) => ({
            itemId: row.item_id,
            title: row.title,
            summary: row.summary || null,
            authorName: row.author_name || null,
            rank: row.rank,
        }));
    };

    return {
        dbPath: options.dbPath,
        db,
        transaction,
        upsertItemWithFts,
        searchItemsFts,
        onItemUpserted(listener) {
            itemUpsertedListeners.add(listener);
            return () => {
                itemUpsertedListeners.delete(listener);
            };
        },
        close() {
            if (closed) return;
            closed = true;
            itemUpsertedListeners.clear();
            try {
                db.close(false);
            } finally {
                lock.release();
            }
        },
    };
}
