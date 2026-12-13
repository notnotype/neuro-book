/** 从库里取要写进索引的东西。 */

import type {Database} from "bun:sqlite";

import {FIRST_INCLUDED_AT_SQL} from "../first-included";
import type {IndexedBan, IndexedPlugin, IndexedVersion} from "./index-file";

interface VersionRow {
    readonly plugin_id: string;
    readonly publisher: string;
    readonly repo_path: string | null;
    readonly first_included_at: number | null;
    readonly version: string;
    readonly info_json: string;
    readonly asset_url: string;
    readonly hosted_sha256: string | null;
    readonly included_at: number;
}

/** 下架的插件整个不进；撤下的版本不进；发布者冻结不影响已收录的版本。 */
export function readIndexInput(db: Database, urlOf: (row: {readonly pluginId: string; readonly version: string; readonly assetUrl: string; readonly hosted: boolean}) => string): {
    readonly plugins: IndexedPlugin[];
    readonly bans: IndexedBan[];
} {
    const rows = db
        .query<VersionRow, []>(
            `SELECT v.plugin_id, p.publisher, p.repo_path, ${FIRST_INCLUDED_AT_SQL} AS first_included_at, v.version, v.info_json, v.asset_url, v.hosted_sha256, v.included_at
             FROM versions v JOIN plugins p ON p.id = v.plugin_id
             WHERE v.state = 'included' AND p.delisted = 0`,
        )
        .all();
    const plugins = new Map<string, {id: string; publisher: string; repositoryPath: string | null; firstIncludedAt: number; versions: IndexedVersion[]}>();
    for (const row of rows) {
        let plugin = plugins.get(row.plugin_id);
        if (plugin === undefined) {
            plugin = {id: row.plugin_id, publisher: row.publisher, repositoryPath: row.repo_path, firstIncludedAt: row.first_included_at ?? row.included_at, versions: []};
            plugins.set(row.plugin_id, plugin);
        }
        plugin.versions.push({
            version: row.version,
            info: JSON.parse(row.info_json) as Record<string, unknown>,
            url: urlOf({pluginId: row.plugin_id, version: row.version, assetUrl: row.asset_url, hosted: row.hosted_sha256 !== null}),
            publishedAt: row.included_at,
        });
    }
    const bans = db
        .query<{id: number; plugin_id: string; versions: string; reason: string; at: number}, []>(
            `SELECT id, plugin_id, versions, reason, at FROM bans WHERE revoked_at IS NULL`,
        )
        .all()
        .map((row) => ({rowId: row.id, id: row.plugin_id, versions: row.versions, reason: row.reason, at: row.at}));
    return {plugins: [...plugins.values()], bans};
}
