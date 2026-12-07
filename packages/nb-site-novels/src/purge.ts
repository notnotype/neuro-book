/**
 * 小说站定时清理任务（`purge`）：
 * 1. 清理过期 `oidc_states`、`bff_sessions`、`publish_idempotency`；
 * 2. 清理过期或已提交超时的 `import_sessions` 及磁盘暂存目录 `<dataDir>/tmp/novels-imports/`（含孤儿目录）；
 * 3. 清理过 7 天删除宽限期且数据库仍零引用的 `deleted_blobs` 物理封面文件；
 * 4. 清理内存限流器过期窗口。
 */

import type {Database} from "bun:sqlite";
import {existsSync, readdirSync, rmSync, statSync} from "node:fs";
import {join} from "node:path";

import type {BlobStore} from "./blobs";
import {importsTmpRoot, importSessionDir} from "./imports/routes";
import type {NovelsLog} from "./log";
import type {DualRateLimiter} from "./rate-limit";

const DELETED_BLOB_GRACE_MS = 7 * 86_400_000;
const ORPHAN_IMPORT_DIR_GRACE_MS = 2 * 3_600_000;
const COMMITTED_IMPORT_RETENTION_MS = 24 * 3_600_000;

export interface NovelsPurgeSummary {
    readonly oidcStates: number;
    readonly bffSessions: number;
    readonly publishIdempotency: number;
    readonly importSessions: number;
    readonly orphanImportDirs: number;
    readonly deletedBlobs: number;
}

export function runNovelsPurge(deps: {
    readonly db: Database;
    readonly dataDir: string;
    readonly blobs: BlobStore;
    readonly clock: {now(): number};
    readonly limiters: readonly DualRateLimiter[];
    readonly log: NovelsLog;
}): NovelsPurgeSummary {
    const now = deps.clock.now();
    const expiredImports = deps.db
        .query<{id: string}, [number, number]>(
            `SELECT id FROM import_sessions
              WHERE (status = 'staged' AND expires_at <= ?)
                 OR (status = 'committed' AND updated_at <= ?)`,
        )
        .all(now, now - COMMITTED_IMPORT_RETENTION_MS);

    const dbCounts = deps.db.transaction(() => {
        const oidcStates = deps.db.query(`DELETE FROM oidc_states WHERE expires_at <= ?`).run(now).changes;
        const bffSessions = deps.db.query(`DELETE FROM bff_sessions WHERE expires_at <= ?`).run(now).changes;
        const publishIdempotency = deps.db.query(`DELETE FROM publish_idempotency WHERE expires_at <= ?`).run(now).changes;
        for (const imp of expiredImports) {
            deps.db.query(`DELETE FROM import_items WHERE import_id = ?`).run(imp.id);
            deps.db.query(`DELETE FROM import_sessions WHERE id = ?`).run(imp.id);
        }
        return {oidcStates, bffSessions, publishIdempotency, importSessions: expiredImports.length};
    })();

    for (const imp of expiredImports) {
        rmSync(importSessionDir(deps.dataDir, imp.id), {recursive: true, force: true});
    }

    // 扫描磁盘孤儿导入目录（DB 中已无记录且 mtime 超过 2 小时）
    let orphanImportDirs = 0;
    const tmpRoot = importsTmpRoot(deps.dataDir);
    if (existsSync(tmpRoot)) {
        for (const entry of readdirSync(tmpRoot, {withFileTypes: true})) {
            if (!entry.isDirectory()) continue;
            const inDb = deps.db.query<{ok: number}, [string]>(`SELECT 1 AS ok FROM import_sessions WHERE id = ?`).get(entry.name);
            if (inDb !== null) continue;
            const full = join(tmpRoot, entry.name);
            try {
                const st = statSync(full);
                if (now - st.mtimeMs >= ORPHAN_IMPORT_DIR_GRACE_MS) {
                    rmSync(full, {recursive: true, force: true});
                    orphanImportDirs += 1;
                }
            } catch {
                // ignore concurrent removal
            }
        }
    }

    // 清理过 7 天宽限期且零引用的封面 blob
    let deletedBlobs = 0;
    const blobCandidates = deps.db
        .query<{rel_path: string}, [number]>(`SELECT rel_path FROM deleted_blobs WHERE deleted_at <= ?`)
        .all(now - DELETED_BLOB_GRACE_MS);
    for (const row of blobCandidates) {
        const stillUsed = deps.db
            .query<{c: number}, [string]>(`SELECT COUNT(*) AS c FROM works WHERE cover_blob_rel = ? AND deleted_at IS NULL`)
            .get(row.rel_path);
        if ((stillUsed?.c ?? 0) === 0) {
            try {
                deps.blobs.remove(row.rel_path);
                deps.db.query(`DELETE FROM deleted_blobs WHERE rel_path = ?`).run(row.rel_path);
                deletedBlobs += 1;
            } catch (error) {
                deps.log.warn("novels.purge_blob_failed", "failed to remove expired cover blob", {
                    relPath: row.rel_path,
                    errorType: error instanceof Error ? error.name : typeof error,
                });
            }
        } else {
            // 已被重新引用，撤销待删记录
            deps.db.query(`DELETE FROM deleted_blobs WHERE rel_path = ?`).run(row.rel_path);
        }
    }

    for (const limiter of deps.limiters) limiter.purge();

    return {
        ...dbCounts,
        orphanImportDirs,
        deletedBlobs,
    };
}
