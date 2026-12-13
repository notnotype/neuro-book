/** 测试用：一个跑过全部迁移的库，与直接写进库的收录数据（收录流水线有它自己的测试）。 */

import {Database} from "bun:sqlite";

import {marketMigrations} from "../migrations";

export function openMarketDb(path = ":memory:"): Database {
    const db = new Database(path);
    db.exec("PRAGMA foreign_keys = ON");
    for (const migration of marketMigrations) db.exec(migration.sql);
    return db;
}

export const versionInfo = (id: string, version: string, extra?: Readonly<Record<string, unknown>>): Record<string, unknown> => ({
    id,
    version,
    engines: {neurobook: "^1.0.0"},
    displayName: `${id} ${version}`,
    contributes: {serverCode: false, browserCode: true, agentTools: 0, views: 1, skills: 0, profiles: 0},
    size: 100,
    sha256: "a".repeat(64),
    ...(extra === undefined ? {} : {extra}),
});

/**
 * 插入一个插件和它的发布者（名字取 id 的前一段，已有就用已有的）。`visible` 为真时一并写上验证过与钉住的来源：
 * 公开目录只看验证过且有来源的插件，其余测试不关心，缺省不写。
 */
export function insertPlugin(db: Database, id: string, options: {readonly owner?: number; readonly firstIncludedAt?: number; readonly visible?: boolean} = {}): void {
    const publisher = id.split(".")[0]!;
    db.query(`INSERT OR IGNORE INTO publishers (name, owner_user_id, state, created_at) VALUES (?, ?, 'active', 0)`).run(publisher, options.owner ?? 1);
    db.query(`INSERT INTO plugins (id, publisher, repo_input, repo_key, verified, repo_id, repo_path, next_check_at, first_included_at, created_at) VALUES (?, ?, 'o/r', 'o/r', ?, ?, ?, 0, ?, 0)`).run(
        id,
        publisher,
        options.visible === true ? 1 : 0,
        options.visible === true ? Math.abs(hash(id)) + 1 : null,
        options.visible === true ? "o/r" : null,
        options.firstIncludedAt ?? 0,
    );
}

/** 给 `repo_id` 一个按 id 区分的值：验证过的登记各占一个仓库（唯一索引）。 */
const hash = (text: string): number => Array.from(text).reduce((sum, char) => (sum * 31 + char.codePointAt(0)!) % 1_000_000_007, 7);

export function includeVersion(db: Database, id: string, version: string, extra?: Readonly<Record<string, unknown>>, includedAt = 1000): void {
    db.query(`INSERT INTO versions (plugin_id, version, tag, state, info_json, asset_url, included_at, sha256, size, checked_repo_path) VALUES (?, ?, ?, 'included', ?, ?, ?, ?, 100, 'o/r')`).run(
        id,
        version,
        `v${version}`,
        JSON.stringify(versionInfo(id, version, extra)),
        `https://github.com/o/r/releases/download/v${version}/${id}-${version}.nbook.zip`,
        includedAt,
        "a".repeat(64),
    );
}

export function insertBan(db: Database, id: string, versions = "*", reason = "bad", at = 2000): void {
    db.query(`INSERT INTO bans (plugin_id, versions, reason, at, created_by_kind) VALUES (?, ?, ?, ?, 'cli')`).run(id, versions, reason, at);
}
