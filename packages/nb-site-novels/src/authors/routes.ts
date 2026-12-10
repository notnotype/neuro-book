/**
 * 作者公开主页 `GET /authors/:username`（w00062 t04，游客可访问）。
 *
 * 用户名不存在、用户存在但没有公开作品，两种情况的响应必须逐字节相同，否则这个接口会变成探测用户名的口子；
 * 所以只做一次聚合查询，查不到行就统一回同一个 `not_found`。
 */

import type {Hono} from "hono";

import type {AuthorPageResponse} from "@notnotype/nb-site-novels-contract";

import {isoTime} from "../crypto";
import {NovelsFailure} from "../errors";
import type {FirstPartyAuthDeps} from "../auth/session";
import {normalizeUsernameQuery, publicAuthorName} from "../works/helpers";

export function mountAuthorsRoutes(app: Hono, deps: Pick<FirstPartyAuthDeps, "db">): void {
    app.get("/authors/:username", (c) => {
        // 两种 404 与 200 同一个头：不让缓存行为泄露“这个用户名有人”
        c.header("Cache-Control", "no-store");
        const username = normalizeUsernameQuery(c.req.param("username"));
        // GROUP BY 让没有公开作品的作者查不出行，与用户名不存在无法区分
        const row = deps.db
            .query<
                {
                    username: string;
                    display_name: string;
                    pen_name: string | null;
                    bio: string;
                    work_count: number;
                    word_count: number;
                    last_updated_at: number | null;
                },
                [string]
            >(
                `SELECT p.username, p.display_name, p.pen_name, p.bio,
                        COUNT(w.id) AS work_count,
                        COALESCE(SUM(w.word_count), 0) AS word_count,
                        MAX(w.last_chapter_published_at) AS last_updated_at
                   FROM author_profiles p
                   JOIN works w ON w.author_id = p.user_id AND w.visibility = 'public' AND w.deleted_at IS NULL
                  WHERE p.username = ?
                  GROUP BY p.user_id`,
            )
            .get(username);
        if (row === null) throw new NovelsFailure("not_found", "author not found");
        const page: AuthorPageResponse = {
            username: row.username,
            name: publicAuthorName(row.pen_name, row.display_name, row.username),
            bio: row.bio,
            workCount: row.work_count,
            wordCount: row.word_count,
            lastUpdatedAt: row.last_updated_at === null ? null : isoTime(row.last_updated_at),
        };
        return c.json(page);
    });
}
