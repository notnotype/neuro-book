/**
 * 撤下、下架、封禁与发布者的处置（`site.market` 输出 1、18、19）。管理员与应急命令行做的每一步与审计同一个事务；
 * 作者撤下、下架自己的东西不进审计。调用方在成功之后触发发布。
 */

import type {Database} from "bun:sqlite";

import {isIdSegment, npmVersions} from "@notnotype/nb-plugin-format/neurobook";
import type {Ban, BanListResponse, CreateBanRequest} from "@notnotype/nb-site-market-contract";
import {MARKET_LIMITS} from "@notnotype/nb-site-market-contract/constants";
import type {DelistedByKind} from "@notnotype/nb-site-market-contract/constants";

import {actorUserId, appendAudit, type Actor} from "./audit";
import {MarketFailure} from "./errors";
import {readPlugin} from "./plugin-views";
import {banEntry} from "./publish/index-file";
import {publishersOf, readPublisher} from "./publishers";

/** 管理员或应急命令行。`confirm` 在写事务开头执行：管理员的会话复核要还新鲜。 */
export interface Operator {
    readonly db: Database;
    readonly actor: Actor;
    readonly now: number;
    readonly confirm: () => void;
}

function operate<T>(operator: Operator, work: () => T): T {
    return operator.db.transaction((): T => {
        operator.confirm();
        return work();
    })();
}

const audit = (operator: Operator, action: Parameters<typeof appendAudit>[1]["action"], object: string, reason: string | null = null): void => {
    appendAudit(operator.db, {actor: operator.actor, action, object, reason, at: operator.now});
};

function plugin(db: Database, id: string) {
    const row = readPlugin(db, id);
    if (row === null) throw new MarketFailure("not_found", "plugin not found");
    return row;
}

/** 只有已收录的版本能撤；撤下的版本号不再能用。作者与管理员共用，`by` 是操作的账号。 */
export function withdrawVersion(db: Database, pluginId: string, version: string, by: number | null, reason: string | null): void {
    const row = db.query<{state: string}, [string, string]>(`SELECT state FROM versions WHERE plugin_id = ? AND version = ?`).get(pluginId, version);
    if (row === null) throw new MarketFailure("not_found", "version not found");
    if (row.state !== "included") throw new MarketFailure("review_stale", `version ${version} is not published`);
    db.query(`UPDATE versions SET state = 'withdrawn', withdrawn_reason = ?, withdrawn_by = ? WHERE plugin_id = ? AND version = ?`).run(reason, by, pluginId, version);
}

export function adminWithdraw(operator: Operator, pluginId: string, version: string, by: number, reason: string): void {
    operate(operator, () => {
        withdrawVersion(operator.db, pluginId, version, by, reason);
        audit(operator, "withdraw_version", `${pluginId}@${version}`, reason);
    });
}

/** 副本问题清掉后，下一次补副本再下载一遍。 */
export function clearHostedProblem(operator: Operator, pluginId: string, version: string): void {
    operate(operator, () => {
        const row = operator.db.query<{problem: string | null}, [string, string]>(`SELECT hosted_problem AS problem FROM versions WHERE plugin_id = ? AND version = ?`).get(pluginId, version);
        if (row === null) throw new MarketFailure("not_found", "version not found");
        if (row.problem === null) return;
        operator.db.query(`UPDATE versions SET hosted_problem = NULL, hosted_problem_at = NULL WHERE plugin_id = ? AND version = ?`).run(pluginId, version);
        audit(operator, "clear_hosted_problem", `${pluginId}@${version}`);
    });
}

/** 谁、何时、为什么下架（site.market 输出 35）。`system` 预留，市场自己目前不下架插件。 */
export interface Delisting {
    readonly kind: DelistedByKind;
    readonly userId: number | null;
    readonly reason: string | null;
    readonly at: number;
}

/**
 * 下架并记下下架信息。下架不动版本状态与封禁：恢复后原来收录的版本回到索引。返回 false 表示本来就下架着，原来的记录不改。
 * 下架只有作者、管理员与应急命令行的 `import-bans --apply` 三个入口，都经这里，管理区的“已下架”列表才有完整的记录。
 */
export function delistPlugin(db: Database, pluginId: string, by: Delisting): boolean {
    return (
        db
            .query(`UPDATE plugins SET delisted = 1, delisted_at = ?, delisted_by_kind = ?, delisted_by_user = ?, delisted_reason = ? WHERE id = ? AND delisted = 0`)
            .run(by.at, by.kind, by.userId, by.reason, plugin(db, pluginId).id).changes > 0
    );
}

export function adminDelist(operator: Operator, pluginId: string, reason: string): void {
    operate(operator, () => {
        if (delistPlugin(operator.db, pluginId, {kind: operator.actor.kind, userId: actorUserId(operator.actor), reason, at: operator.now})) audit(operator, "delist_plugin", pluginId, reason);
    });
}

export function restorePlugin(operator: Operator, pluginId: string): void {
    operate(operator, () => {
        const changed = operator.db
            .query(`UPDATE plugins SET delisted = 0, delisted_at = NULL, delisted_by_kind = NULL, delisted_by_user = NULL, delisted_reason = NULL, next_check_at = ? WHERE id = ? AND delisted = 1`)
            .run(operator.now, plugin(operator.db, pluginId).id).changes;
        if (changed > 0) audit(operator, "restore_plugin", pluginId);
    });
}

/** 只释放没验证过的登记：验证过的 id 与版本号用过了就不再放出来。 */
export function releasePlugin(operator: Operator, pluginId: string): void {
    operate(operator, () => {
        if (plugin(operator.db, pluginId).verified === 1) throw new MarketFailure("forbidden", "a verified registration cannot be released");
        operator.db.query(`DELETE FROM plugins WHERE id = ?`).run(pluginId);
        audit(operator, "release_plugin", pluginId);
    });
}

interface BanRow {
    readonly id: number;
    readonly plugin_id: string;
    readonly versions: string;
    readonly reason: string;
    readonly note: string | null;
    readonly at: number;
    readonly created_by_kind: Actor["kind"];
    readonly created_by_user: number | null;
    readonly revoked_at: number | null;
    readonly revoked_by_kind: Actor["kind"] | null;
    readonly revoked_by_user: number | null;
}

const banView = (row: BanRow): Ban => ({
    id: row.id,
    pluginId: row.plugin_id,
    versions: row.versions,
    reason: row.reason,
    note: row.note,
    at: new Date(row.at).toISOString(),
    createdBy: {kind: row.created_by_kind, userId: row.created_by_user},
    revokedAt: row.revoked_at === null ? null : new Date(row.revoked_at).toISOString(),
    revokedBy: row.revoked_by_kind === null ? null : {kind: row.revoked_by_kind, userId: row.revoked_by_user},
});

export const listBans = (db: Database): BanListResponse => ({items: db.query<BanRow, []>(`SELECT * FROM bans ORDER BY at DESC, id DESC`).all().map(banView)});

/** 插件 id 与版本范围的写法。读索引时按同一套核对，写不进去的封禁在客户端那边会被跳过。 */
export function checkBanFields(input: CreateBanRequest): void {
    const segments = input.id.split(".");
    if (input.id.length > MARKET_LIMITS.pluginIdMax || segments.length !== 2 || !segments.every(isIdSegment)) throw new MarketFailure("bad_request", "invalid plugin id");
    if (input.versions.length > MARKET_LIMITS.banRangeMax || input.versions.trim() !== input.versions || input.versions === "" || !npmVersions.isRange(input.versions)) {
        throw new MarketFailure("bad_request", "versions must be a semver range or *");
    }
    if (input.reason === "" || input.reason.length > MARKET_LIMITS.reasonMax) throw new MarketFailure("bad_request", "invalid reason");
    if ((input.note ?? "").length > MARKET_LIMITS.reasonMax) throw new MarketFailure("bad_request", "note is too long");
}

const entryBytes = (id: string, versions: string, reason: string, at: number): number => Buffer.byteLength(JSON.stringify(banEntry({id, versions, reason, at}))) + 1;

/** 写入一条封禁。生效中封禁写进索引的合计超过上限时拒绝，所以封禁永远放得进索引。 */
export function addBan(operator: Operator, input: CreateBanRequest): Ban {
    checkBanFields(input);
    const {db, now, actor} = operator;
    return operate(operator, () => {
        const total = db
            .query<{plugin_id: string; versions: string; reason: string; at: number}, []>(`SELECT plugin_id, versions, reason, at FROM bans WHERE revoked_at IS NULL`)
            .all()
            .reduce((sum, row) => sum + entryBytes(row.plugin_id, row.versions, row.reason, row.at), entryBytes(input.id, input.versions, input.reason, now));
        if (total > MARKET_LIMITS.banListMaxBytes) throw new MarketFailure("ban_limit", "the active ban list is full");
        const {id} = db
            .query<{id: number}, [string, string, string, string | null, number, string, number | null]>(
                `INSERT INTO bans (plugin_id, versions, reason, note, at, created_by_kind, created_by_user) VALUES (?, ?, ?, ?, ?, ?, ?) RETURNING id`,
            )
            .get(input.id, input.versions, input.reason, input.note ?? null, now, actor.kind, actor.kind === "admin" ? actor.userId : null)!;
        audit(operator, "add_ban", `${input.id} ${input.versions}`, input.reason);
        return banView(db.query<BanRow, [number]>(`SELECT * FROM bans WHERE id = ?`).get(id)!);
    });
}

export function revokeBan(operator: Operator, banId: number, reason: string): void {
    const {db, actor, now} = operator;
    operate(operator, () => {
        const row = db.query<BanRow, [number]>(`SELECT * FROM bans WHERE id = ?`).get(banId);
        if (row === null) throw new MarketFailure("not_found", "ban not found");
        if (row.revoked_at !== null) throw new MarketFailure("review_stale", "the ban is already revoked");
        db.query(`UPDATE bans SET revoked_at = ?, revoked_by_kind = ?, revoked_by_user = ? WHERE id = ?`).run(now, actor.kind, actor.kind === "admin" ? actor.userId : null, banId);
        audit(operator, "revoke_ban", `${row.plugin_id} ${row.versions}`, reason);
    });
}

function publisher(db: Database, name: string) {
    const row = readPublisher(db, name);
    if (row === null) throw new MarketFailure("not_found", "publisher not found");
    return row;
}

export function freezePublisher(operator: Operator, name: string, by: number, reason: string): void {
    operate(operator, () => {
        if (publisher(operator.db, name).state === "frozen") return;
        operator.db.query(`UPDATE publishers SET state = 'frozen', frozen_reason = ?, frozen_by = ? WHERE name = ?`).run(reason, by, name);
        audit(operator, "freeze_publisher", name, reason);
    });
}

function thaw(db: Database, name: string, now: number): void {
    db.query(`UPDATE publishers SET state = 'active', frozen_reason = NULL, frozen_by = NULL WHERE name = ?`).run(name);
    db.query(`UPDATE plugins SET next_check_at = ? WHERE publisher = ?`).run(now, name);
}

export function unfreezePublisher(operator: Operator, name: string, reason: string): void {
    operate(operator, () => {
        if (publisher(operator.db, name).state === "active") return;
        thaw(operator.db, name, operator.now);
        audit(operator, "unfreeze_publisher", name, reason);
    });
}

/** 转让同时解冻。目标账号要登录过市场、没被封禁、名下发布者名还有空位。 */
export function transferPublisher(operator: Operator, name: string, username: string): void {
    const {db, now} = operator;
    operate(operator, () => {
        const current = publisher(db, name);
        const target = db
            .query<{user_id: number; last_status: string}, [string]>(`SELECT user_id, last_status FROM accounts WHERE lower(username) = lower(?)`)
            .get(username);
        if (target === null) throw new MarketFailure("not_found", "that account has not signed in to the market");
        if (target.last_status === "banned") throw new MarketFailure("bad_request", "that account is banned");
        if (publishersOf(db, target.user_id).filter((held) => held.name !== current.name).length >= MARKET_LIMITS.publishersPerAccount) {
            throw new MarketFailure("publisher_limit", "that account has too many publisher names");
        }
        db.query(`UPDATE publishers SET owner_user_id = ? WHERE name = ?`).run(target.user_id, name);
        thaw(db, name, now);
        audit(operator, "transfer_publisher", name, username);
    });
}
