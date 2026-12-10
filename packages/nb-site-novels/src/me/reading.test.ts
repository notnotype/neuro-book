import {Database} from "bun:sqlite";
import {afterEach, beforeEach, describe, expect, it} from "bun:test";

import {NOVELS_LIMITS} from "@notnotype/nb-site-novels-contract";

import {novelsMigrations} from "../migrations";
import {pushReaderPrefs, pushReadingPositions, queryReadingSync, removeReadingPosition} from "./reading";

const DAY_MS = 86_400_000;
const USER = 7;

/**
 * 软删标记的保留期要把时钟推过 90 天，而小说站的登录会话只有 14 天，
 * 走真实 HTTP 的合同测试做不到；所以这一条用真实 SQLite 加真实迁移直接驱动同一批函数，时钟是传进去的参数。
 */
describe("阅读同步的删除标记保留期", () => {
    let db: Database;
    const position = (updatedAt: number) => [{workId: "w1", chapterId: "c1", paragraphKey: null, blockIndex: null, updatedAt}];

    beforeEach(() => {
        db = new Database(":memory:");
        for (const migration of novelsMigrations) db.exec(migration.sql);
        db.query(
            `INSERT INTO works (id, author_id, title, ai_disclosure, serial_status, visibility, created_at, updated_at) VALUES ('w1', 1, 't', 'human', 'ongoing', 'public', 0, 0)`,
        ).run();
        db.query(
            `INSERT INTO chapters (id, work_id, title, kind, sort_order, status, created_at, updated_at) VALUES ('c1', 'w1', 'c', 'chapter', 1, 'published', 0, 0)`,
        ).run();
    });
    afterEach(() => db.close());

    it("保留期内标记照常下发并压住更旧的推送；过了 90 天不再下发，下一次写入把它清掉，更旧的推送重新被接受", () => {
        const day0 = 1_800_000_000_000;
        expect(pushReadingPositions(db, USER, position(day0 - 5_000), day0)[0]?.outcome).toBe("applied");
        removeReadingPosition(db, USER, "w1", day0);
        const retention = NOVELS_LIMITS.readingRemovalRetentionDays;

        // 保留期最后一天：标记还在，比它旧的推送被拒
        const inside = day0 + (retention - 1) * DAY_MS;
        expect(queryReadingSync(db, USER, inside).removals).toEqual([{workId: "w1", removedAt: day0}]);
        expect(pushReadingPositions(db, USER, position(day0 - 1), inside)[0]?.outcome).toBe("stale");

        // 刚好满 90 天：标记不再下发（读取时就按保留期过滤，不等清理）
        const expired = day0 + retention * DAY_MS;
        expect(queryReadingSync(db, USER, expired).removals).toEqual([]);
        expect(db.query<{n: number}, []>(`SELECT COUNT(*) AS n FROM reading_positions`).get()?.n).toBe(1);

        // 写入时顺手清：这次推送在比较前就删掉了过期标记，所以比旧标记更旧的记录也被接受
        expect(pushReadingPositions(db, USER, position(day0 - 1), expired)[0]?.outcome).toBe("applied");
        expect(queryReadingSync(db, USER, expired).positions).toHaveLength(1);
        expect(queryReadingSync(db, USER, expired).removals).toEqual([]);
    });

    it("任何一次写入都会清过期标记，包括只推偏好；只清自己的账号", () => {
        const day0 = 1_800_000_000_000;
        removeReadingPosition(db, USER, "w_a", day0);
        removeReadingPosition(db, USER + 1, "w_a", day0);
        const later = day0 + NOVELS_LIMITS.readingRemovalRetentionDays * DAY_MS + 1;
        pushReaderPrefs(db, USER, {theme: "dark"}, later, later);
        const rows = db.query<{user_id: number}, []>(`SELECT user_id FROM reading_positions`).all();
        expect(rows.map((r) => r.user_id)).toEqual([USER + 1]);
    });
});
