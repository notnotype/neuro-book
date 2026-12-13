/** 公开目录测试用：往库里写各种状态的版本，包说明的顶层字段可以直接覆盖。 */

import type {Database} from "bun:sqlite";

import {versionInfo} from "./db";

export interface VersionSeed {
    readonly state?: "included" | "withdrawn" | "pending" | "check_failed" | "refused";
    /** 并进包说明顶层的字段（`categories`、`keywords`、`displayName`、`contributes` 等）。 */
    readonly info?: Readonly<Record<string, unknown>>;
    readonly includedAt?: number;
    readonly withdrawnReason?: string;
    readonly failure?: string;
    readonly decisionReason?: string;
}

export function seedVersion(db: Database, id: string, version: string, seed: VersionSeed = {}): void {
    const state = seed.state ?? "included";
    const hasInfo = state === "included" || state === "withdrawn";
    db.query(
        `INSERT INTO versions (plugin_id, version, tag, state, info_json, sha256, size, asset_url, checked_repo_path, included_at, withdrawn_reason, failure_json, decision_reason)
         VALUES (?, ?, ?, ?, ?, ?, 100, ?, 'o/r', ?, ?, ?, ?)`,
    ).run(
        id,
        version,
        `v${version}`,
        state,
        hasInfo ? JSON.stringify({...versionInfo(id, version), ...seed.info}) : null,
        hasInfo ? "a".repeat(64) : null,
        `https://github.com/o/r/releases/download/v${version}/${id}-${version}.nbook.zip`,
        hasInfo ? (seed.includedAt ?? 1000) : null,
        seed.withdrawnReason ?? null,
        seed.failure ?? null,
        seed.decisionReason ?? null,
    );
}
