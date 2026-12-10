/**
 * 阅读位置与阅读偏好的账号同步（w00062 t04，`site.novels` 的“阅读同步”各输出）：
 * - 推：`PUT /me/reading-positions`、`PUT /me/reader-prefs`
 * - 删：`DELETE /me/reading-positions/:workId`、`DELETE /me/reading-positions`
 * - 拉：`GET /me/reading-sync`（同步用的原始数据）、`GET /me/reading-history`（历史页的水合分页）
 *
 * 全文最难懂的是“取新”，规则只在这里写一遍：
 * 1. 每条记录有一个“比较时间”：有效记录取 `updated_at`，软删标记取 `deleted_at`（不取 `updated_at`，
 *    那是被删掉的那条记录自己的时间，比删除早；用它比较会让比删除更旧的推送把已删的记录复活）。
 * 2. 请求的 `updatedAt` 先校正：晚于服务端现在 5 分钟以上的按服务端现在记。否则时钟跑到未来的设备
 *    推一条“明年”的记录，就永远压住别的设备。
 * 3. 校正后的时间 **严格大于** 服务端的比较时间才采用并清掉软删标记（`applied`），否则不改（`stale`）；
 *    相等时服务端胜，所以两台设备同一时刻互相推不会来回覆盖。
 * 比较与写入在同一条 SQL 里完成（`INSERT … ON CONFLICT DO UPDATE … WHERE`），一次请求的所有条放在同一个写事务里。
 */

import type {Database} from "bun:sqlite";
import type {Context, Hono} from "hono";
import {Value} from "typebox/value";

import {
    NOVELS_LIMITS,
    novelsPath,
    PushReaderPrefsRequest,
    PushReadingPositionsRequest,
    ReaderPrefsDoc,
    type PushReadingPositionsResponse,
    type ReadingHistoryItem,
    type ReadingHistoryResponse,
    type ReadingSyncResponse,
} from "@notnotype/nb-site-novels-contract";

import {requireUser, type FirstPartyAuthDeps} from "../auth/session";
import {NovelsFailure, readJsonBody} from "../errors";
import type {DualRateLimiter} from "../rate-limit";
import {
    cursorOffset,
    encodeCursor,
    hydrateResumeItems,
    parsePageSize,
    queryPublishedReadingOrders,
    VISIBLE_WORK_SQL,
} from "../works/helpers";

export interface ReadingRoutesDeps extends FirstPartyAuthDeps {
    /**
     * 同步写入的限流：每账号每分钟 60 次。不复用通用写限流，因为它的窗口是十分钟，
     * 而阅读器去抖后的推送是持续的小请求，要按一分钟的节奏算。IP 维度放宽，同一出口后面可以有很多读者。
     */
    readonly syncLimiter: DualRateLimiter;
    readonly clientIp: (c: Context) => string | null;
}

/** 同步写入的账号限流（每分钟次数）与窗口；IP 维度的额度。 */
export const SYNC_RATE_LIMIT_USER_PER_MINUTE = 60;
export const SYNC_RATE_LIMIT_IP_PER_MINUTE = 600;
export const SYNC_RATE_LIMIT_WINDOW_MS = 60_000;

/**
 * 偏好的键必须匹配合同里声明的模式。合同的 Schema 是 `patternProperties`，只检查匹配模式的键的值，
 * 不匹配的键与它的值（对象、null 都行）会原样通过，所以键要在这里再核一遍；模式从 Schema 取，不另抄一份。
 */
const PREFS_KEY_PATTERN = new RegExp(Object.keys(ReaderPrefsDoc.patternProperties)[0]!, "u");

/** 请求的时间最多比服务端现在晚这么多，再晚的按服务端现在记。 */
const FUTURE_SKEW_MS = 5 * 60_000;
const DAY_MS = 86_400_000;
/** 偏好请求体的信封（`{"prefs":…,"updatedAt":…}`）留的余量，正文超出它与偏好上限之和直接按过大拒绝。 */
const PREFS_ENVELOPE_BYTES = 256;

/** 校正客户端给的时间：见文件头“取新”第 2 条。 */
export function clampClientTime(requested: number, now: number): number {
    return requested > now + FUTURE_SKEW_MS ? now : requested;
}

/**
 * 顺手删掉超过保留期的软删标记，每次写入前调用一次。
 * 只清当前账号的行（走主键前缀），别的账号的过期标记等它们自己写入时清；总量被行数上限挡着，不会无限涨。
 */
function purgeExpiredMarkers(db: Database, userId: number, now: number): void {
    db.query(`DELETE FROM reading_positions WHERE user_id = ? AND deleted_at IS NOT NULL AND deleted_at <= ?`).run(
        userId,
        now - NOVELS_LIMITS.readingRemovalRetentionDays * DAY_MS,
    );
}

/**
 * 写入后把账号的行数压回上限，两条规则依次执行：
 * 1. 有效记录至多 `readingPositionsMax` 条，超出丢 `updated_at` 最旧的。这是物理删除、不留标记：
 *    它是被挤掉而不是被用户删的，留标记会让另一台设备把本机的同一条也删掉。
 * 2. 有效记录加标记的总行数也至多 `readingPositionsMax`，超出丢 `deleted_at` 最旧的标记。
 *    标记没有别的价值，所以总是先让标记让位；标记被挤掉的代价是更老的设备可能把已删的记录推回来，这是已知限制。
 */
function enforceRowLimits(db: Database, userId: number): void {
    const max = NOVELS_LIMITS.readingPositionsMax;
    const counts = db
        .query<{active: number; total: number}, [number]>(
            `SELECT COALESCE(SUM(deleted_at IS NULL), 0) AS active, COUNT(*) AS total FROM reading_positions WHERE user_id = ?`,
        )
        .get(userId);
    if (counts === null) return;
    const overActive = Math.max(0, counts.active - max);
    if (overActive > 0) {
        db.query(
            `DELETE FROM reading_positions
              WHERE user_id = ? AND work_id IN (
                SELECT work_id FROM reading_positions WHERE user_id = ? AND deleted_at IS NULL
                 ORDER BY updated_at ASC, work_id ASC LIMIT ?)`,
        ).run(userId, userId, overActive);
    }
    const overTotal = counts.total - overActive - max;
    if (overTotal > 0) {
        db.query(
            `DELETE FROM reading_positions
              WHERE user_id = ? AND work_id IN (
                SELECT work_id FROM reading_positions WHERE user_id = ? AND deleted_at IS NOT NULL
                 ORDER BY deleted_at ASC, work_id ASC LIMIT ?)`,
        ).run(userId, userId, overTotal);
    }
}

/** 作品公开、未删，且章属于该作品、已发布未删：位置能指向的目标。 */
function isReadablePosition(db: Database, workId: string, chapterId: string): boolean {
    return (
        db
            .query<{ok: number}, [string, string]>(
                `SELECT 1 AS ok FROM chapters ch JOIN works w ON w.id = ch.work_id AND ${VISIBLE_WORK_SQL}
                  WHERE ch.id = ? AND ch.work_id = ? AND ch.status = 'published' AND ch.deleted_at IS NULL`,
            )
            .get(chapterId, workId) !== null
    );
}

/** 批量推位置：逐条取新，整批在一个写事务里（立即取写锁），事务内没有 `await`。 */
export function pushReadingPositions(
    db: Database,
    userId: number,
    items: PushReadingPositionsRequest["items"],
    now: number,
): PushReadingPositionsResponse["results"] {
    return db
        .transaction((): PushReadingPositionsResponse["results"] => {
            purgeExpiredMarkers(db, userId, now);
            const results: PushReadingPositionsResponse["results"][number][] = [];
            for (const item of items) {
                if (!isReadablePosition(db, item.workId, item.chapterId)) {
                    results.push({workId: item.workId, outcome: "skipped"});
                    continue;
                }
                const written = db
                    .query(
                        `INSERT INTO reading_positions (user_id, work_id, chapter_id, paragraph_key, block_index, updated_at, deleted_at)
                         VALUES (?, ?, ?, ?, ?, ?, NULL)
                         ON CONFLICT (user_id, work_id) DO UPDATE SET
                             chapter_id = excluded.chapter_id,
                             paragraph_key = excluded.paragraph_key,
                             block_index = excluded.block_index,
                             updated_at = excluded.updated_at,
                             deleted_at = NULL
                          WHERE COALESCE(reading_positions.deleted_at, reading_positions.updated_at) < excluded.updated_at`,
                    )
                    .run(userId, item.workId, item.chapterId, item.paragraphKey, item.blockIndex, clampClientTime(item.updatedAt, now));
                results.push({workId: item.workId, outcome: written.changes === 1 ? "applied" : "stale"});
            }
            enforceRowLimits(db, userId);
            // 账号已满上限时，比所有现存记录都旧的那条刚写入就被淘汰：对客户端等于没写进去，报 stale，免得它每次会话都当成已同步再推一遍
            for (const result of results) {
                if (result.outcome !== "applied") continue;
                const kept = db
                    .query<{ok: number}, [number, string]>(`SELECT 1 AS ok FROM reading_positions WHERE user_id = ? AND work_id = ? AND deleted_at IS NULL`)
                    .get(userId, result.workId);
                if (kept === null) result.outcome = "stale";
            }
            return results;
        })
        .immediate();
}

/**
 * 删一条：把行改成软删标记（位置字段清空）；没有行也建一个标记，让别的设备能清掉本机残留。
 * 标记时间取“服务端现在”与“这条记录自己的时间”的较大者：记录的时间可能比服务端现在晚（时钟快的设备，至多 5 分钟），
 * 删除时间若更早，持有同一条记录的设备会觉得它比标记新而推回来，等于删不掉。
 * 已是标记时只会把标记时间往后推，重复删除是幂等的。
 */
export function removeReadingPosition(db: Database, userId: number, workId: string, now: number): void {
    db.transaction(() => {
        purgeExpiredMarkers(db, userId, now);
        db.query(
            `INSERT INTO reading_positions (user_id, work_id, chapter_id, paragraph_key, block_index, updated_at, deleted_at)
             VALUES (?, ?, NULL, NULL, NULL, ?, ?)
             ON CONFLICT (user_id, work_id) DO UPDATE SET
                 chapter_id = NULL,
                 paragraph_key = NULL,
                 block_index = NULL,
                 deleted_at = MAX(excluded.deleted_at, reading_positions.updated_at, COALESCE(reading_positions.deleted_at, 0))`,
        ).run(userId, workId, now, now);
        enforceRowLimits(db, userId);
    }).immediate();
}

/** 清空：账号所有有效记录改成标记，标记时间规则同 {@link removeReadingPosition}。行数不变，不会超上限。 */
export function clearReadingPositions(db: Database, userId: number, now: number): void {
    db.transaction(() => {
        purgeExpiredMarkers(db, userId, now);
        db.query(
            `UPDATE reading_positions
                SET chapter_id = NULL, paragraph_key = NULL, block_index = NULL, deleted_at = MAX(?, updated_at)
              WHERE user_id = ? AND deleted_at IS NULL`,
        ).run(now, userId);
    }).immediate();
}

/** 推偏好：整份按 `updated_at` 取新，规则同位置（见文件头）。 */
export function pushReaderPrefs(db: Database, userId: number, prefs: ReaderPrefsDoc, updatedAt: number, now: number): "applied" | "stale" {
    return db
        .transaction((): "applied" | "stale" => {
            purgeExpiredMarkers(db, userId, now);
            const written = db
                .query(
                    `INSERT INTO reader_prefs (user_id, prefs, updated_at) VALUES (?, ?, ?)
                     ON CONFLICT (user_id) DO UPDATE SET prefs = excluded.prefs, updated_at = excluded.updated_at
                      WHERE reader_prefs.updated_at < excluded.updated_at`,
                )
                .run(userId, JSON.stringify(prefs), clampClientTime(updatedAt, now));
            return written.changes === 1 ? "applied" : "stale";
        })
        .immediate();
}

/** 同步拉取：全部有效记录、保留期内的标记、偏好。不过滤作品可见性，原因见合同 `ReadingSyncResponse`。 */
export function queryReadingSync(db: Database, userId: number, now: number): ReadingSyncResponse {
    // 有效行的 chapter_id 非空由表上的 CHECK 保证
    const positions = db
        .query<{work_id: string; chapter_id: string; paragraph_key: string | null; block_index: number | null; updated_at: number}, [number]>(
            `SELECT work_id, chapter_id, paragraph_key, block_index, updated_at FROM reading_positions
              WHERE user_id = ? AND deleted_at IS NULL ORDER BY updated_at DESC, work_id ASC`,
        )
        .all(userId);
    const removals = db
        .query<{work_id: string; deleted_at: number}, [number, number]>(
            `SELECT work_id, deleted_at FROM reading_positions
              WHERE user_id = ? AND deleted_at IS NOT NULL AND deleted_at > ? ORDER BY deleted_at DESC, work_id ASC`,
        )
        .all(userId, now - NOVELS_LIMITS.readingRemovalRetentionDays * DAY_MS);
    const prefsRow = db.query<{prefs: string; updated_at: number}, [number]>(`SELECT prefs, updated_at FROM reader_prefs WHERE user_id = ?`).get(userId);
    return {
        serverTime: now,
        positions: positions.map((row) => ({
            workId: row.work_id,
            chapterId: row.chapter_id,
            paragraphKey: row.paragraph_key,
            blockIndex: row.block_index,
            updatedAt: row.updated_at,
        })),
        removals: removals.map((row) => ({workId: row.work_id, removedAt: row.deleted_at})),
        prefs: parseStoredPrefs(prefsRow),
    };
}

function parseStoredPrefs(row: {prefs: string; updated_at: number} | null): ReadingSyncResponse["prefs"] {
    if (row === null) return null;
    const parsed: unknown = JSON.parse(row.prefs);
    // 写入时已按同一份 schema 校验过；读回再核一次，库里被人手改坏时当作没存过，不把坏数据发给客户端
    return Value.Check(ReaderPrefsDoc, parsed) ? {prefs: parsed, updatedAt: row.updated_at} : null;
}

/**
 * 历史页与计数共用的“读者能点开的有效记录”：作品公开未删，且位置指向的章属于该作品、已发布未删。
 * 列表的 `total` 与资料页的 `readingWorkCount` 都从这里数，口径因此一定一致。
 */
const VISIBLE_POSITIONS_FROM = `
    reading_positions rp
    JOIN works w ON w.id = rp.work_id AND ${VISIBLE_WORK_SQL}
    JOIN chapters ch ON ch.id = rp.chapter_id AND ch.work_id = rp.work_id AND ch.status = 'published' AND ch.deleted_at IS NULL
   WHERE rp.user_id = ? AND rp.deleted_at IS NULL`;

export function countVisibleReadingPositions(db: Database, userId: number): number {
    return db.query<{n: number}, [number]>(`SELECT COUNT(*) AS n FROM ${VISIBLE_POSITIONS_FROM}`).get(userId)?.n ?? 0;
}

/**
 * 一批作品里，账号读到的章在已发布章阅读顺序里的序号（从 1 起）。
 * 没有位置、位置已是删除标记，或章已不在已发布章里的作品不出现在结果里。
 * 序号与目录、续读共用 {@link queryPublishedReadingOrders}，三处是同一个顺序。
 */
export function queryReadChapterIndexes(db: Database, userId: number, workIds: readonly string[]): Map<string, number> {
    const result = new Map<string, number>();
    if (workIds.length === 0) return result;
    const rows = db
        .query<{work_id: string; chapter_id: string}, [number, ...string[]]>(
            `SELECT work_id, chapter_id FROM reading_positions
              WHERE user_id = ? AND deleted_at IS NULL AND work_id IN (${workIds.map(() => "?").join(", ")})`,
        )
        .all(userId, ...workIds);
    const orders = queryPublishedReadingOrders(
        db,
        rows.map((row) => row.work_id),
    );
    for (const row of rows) {
        const index = orders.get(row.work_id)?.indexOf(row.chapter_id) ?? -1;
        if (index >= 0) result.set(row.work_id, index + 1);
    }
    return result;
}

export function mountReadingRoutes(app: Hono, deps: ReadingRoutesDeps): void {
    app.get(novelsPath.meReadingSync(), async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        return c.json(queryReadingSync(deps.db, user.userId, deps.clock.now()));
    });

    app.put(novelsPath.meReadingPositions(), async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        deps.syncLimiter.checkBoth(deps.clientIp(c), user.userId);
        const body = await readJsonBody(c, PushReadingPositionsRequest);
        return c.json({results: pushReadingPositions(deps.db, user.userId, body.items, deps.clock.now())});
    });

    app.delete("/me/reading-positions/:workId", async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        deps.syncLimiter.checkBoth(deps.clientIp(c), user.userId);
        const workId = c.req.param("workId");
        // 标记可以指向服务端不认识的作品，所以只按合同里作品 id 的长度挡住乱写
        if (workId.length < 1 || workId.length > 64) throw new NovelsFailure("bad_request", "invalid workId");
        removeReadingPosition(deps.db, user.userId, workId, deps.clock.now());
        return c.body(null, 204);
    });

    app.delete(novelsPath.meReadingPositions(), async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        deps.syncLimiter.checkBoth(deps.clientIp(c), user.userId);
        clearReadingPositions(deps.db, user.userId, deps.clock.now());
        return c.body(null, 204);
    });

    app.put(novelsPath.meReaderPrefs(), async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        deps.syncLimiter.checkBoth(deps.clientIp(c), user.userId);
        // 正文上限 = 偏好上限加信封余量：过大的请求在读取时就以 payload_too_large 拒绝，不先整份解析
        const body = await readJsonBody(c, PushReaderPrefsRequest, NOVELS_LIMITS.readerPrefsMaxBytes + PREFS_ENVELOPE_BYTES);
        if (!Object.keys(body.prefs).every((key) => PREFS_KEY_PATTERN.test(key))) {
            throw new NovelsFailure("bad_request", "prefs keys must match the declared pattern");
        }
        if (new TextEncoder().encode(JSON.stringify(body.prefs)).byteLength > NOVELS_LIMITS.readerPrefsMaxBytes) {
            throw new NovelsFailure("payload_too_large", `prefs exceed ${String(NOVELS_LIMITS.readerPrefsMaxBytes)} bytes`);
        }
        const outcome = pushReaderPrefs(deps.db, user.userId, body.prefs, body.updatedAt, deps.clock.now());
        return c.json({outcome});
    });

    // 历史页：按最近阅读时间倒序，不可见的作品与章不出现也不计入 total（记录仍留着，作品恢复后回来）
    app.get(novelsPath.meReadingHistory(), async (c) => {
        c.header("Cache-Control", "private, no-store");
        const user = await requireUser(c, deps);
        const limit = parsePageSize(c.req.query("limit"));
        const offset = cursorOffset(c.req.query("cursor"));

        const total = countVisibleReadingPositions(deps.db, user.userId);
        const rows = deps.db
            .query<{work_id: string; chapter_id: string; paragraph_key: string | null; updated_at: number}, [number, number, number]>(
                `SELECT rp.work_id, rp.chapter_id, rp.paragraph_key, rp.updated_at FROM ${VISIBLE_POSITIONS_FROM}
                  ORDER BY rp.updated_at DESC, rp.work_id DESC LIMIT ? OFFSET ?`,
            )
            .all(user.userId, limit, offset);
        const byWork = new Map(rows.map((row) => [row.work_id, row]));
        const hydrated = hydrateResumeItems(deps.db, new Map(rows.map((row) => [row.work_id, row.chapter_id])));
        const items = hydrated.map((item): ReadingHistoryItem => {
            const row = byWork.get(item.workId)!;
            return {...item, paragraphKey: row.paragraph_key, updatedAt: row.updated_at};
        });
        const body: ReadingHistoryResponse = {
            items,
            total,
            nextCursor: offset + limit < total ? encodeCursor({offset: offset + limit}) : null,
        };
        return c.json(body);
    });
}
