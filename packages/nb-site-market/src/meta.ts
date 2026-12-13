import type {Database} from "bun:sqlite";

/**
 * - `last_generated_at`：最近一次签发时刻（毫秒），先于对外文件写入；
 * - `last_signed_ok_at`：最近一次发布成功的时刻；
 * - `public_key`：本站索引公钥，恢复命令用它验签（应急命令不读私钥）。
 */
export type MetaKey = "last_generated_at" | "last_signed_ok_at" | "public_key" | "featured_revision";

export function readMeta(db: Database, key: MetaKey): string | null {
    return db.query<{value: string}, [string]>(`SELECT value FROM market_meta WHERE key = ?`).get(key)?.value ?? null;
}

export function writeMeta(db: Database, key: MetaKey, value: string): void {
    db.query(`INSERT INTO market_meta (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value`).run(key, value);
}
