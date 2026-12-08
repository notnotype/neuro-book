/**
 * 小说站服务端公开页面入口、SEO / OpenGraph HTML 注入、`unlisted ?key=` 换票据重定向、`sitemap.xml` 与 `robots.txt`
 * （`site.novels` 输出 3、输出 12；t04 计划审查 I14）。
 *
 * - 拆分出 `pages`（挂 `/novels`）、`robots`（挂 `/robots.txt`）、`sitemap`（挂 `/sitemap.xml`）三个子应用，
 *   兼容 `nb-site-server` 的 `ModuleMount` 前缀规则且不拦 SPA 静态壳 `/`、`/studio/*`、`/admin/*`。
 */

import {existsSync, readFileSync, statSync} from "node:fs";
import {join} from "node:path";

import type {Database} from "bun:sqlite";
import {Hono} from "hono";

import {NOVELS_API_PREFIX, novelsPagePath, novelsPath, sliceCodePoints} from "@notnotype/nb-site-novels-contract";

import {buildUnlistedTicketCookie, hasValidUnlistedTicket, verifyUnlistedToken} from "../auth/cookies";
import {escapeHtml} from "../content/sanitizer";
import {isoTime, sha256Hex} from "../crypto";
import {queryWorkById} from "../works/helpers";

export interface SeoRoutesDeps {
    readonly db: Database;
    readonly novelsOrigin: string;
    readonly sessionSecret: string;
    readonly novelsWebDir: string | null;
    readonly clock: {now(): number};
}

export interface SeoSubapps {
    readonly pages: Hono;
    readonly robots: Hono;
    readonly sitemap: Hono;
}

function escapeXml(text: string): string {
    return text
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&apos;");
}

let cachedTemplate: {path: string; mtimeMs: number; html: string} | null = null;

function readShellTemplate(novelsWebDir: string | null): string {
    if (novelsWebDir !== null) {
        const indexPath = join(novelsWebDir, "index.html");
        if (existsSync(indexPath)) {
            const mtimeMs = statSync(indexPath).mtimeMs;
            if (cachedTemplate !== null && cachedTemplate.path === indexPath && cachedTemplate.mtimeMs === mtimeMs) {
                return cachedTemplate.html;
            }
            const html = readFileSync(indexPath, "utf8");
            cachedTemplate = {path: indexPath, mtimeMs, html};
            return html;
        }
    }
    return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>NeuroBook Novels</title></head><body><div id="app"></div></body></html>`;
}

const PAGE_CSP =
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'; object-src 'none'";
const PAGE_SECURITY_HEADERS: Readonly<Record<string, string>> = {
    "Content-Security-Policy": PAGE_CSP,
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "strict-origin-when-cross-origin",
    Vary: "Accept",
};

function injectHeadMeta(template: string, title: string, headTags: string): string {
    const safeTitle = escapeHtml(title);
    // 必须使用函数形式替换，避免标题/简介含 `$&` / `` $` `` / `$'` 时被 String.prototype.replace 当作替换模式展开（t04 审查 I10）
    let html = /<title>[\s\S]*?<\/title>/iu.test(template)
        ? template.replace(/<title>[\s\S]*?<\/title>/iu, () => `<title>${safeTitle}</title>`)
        : template.replace(/<\/head>/iu, () => `<title>${safeTitle}</title></head>`);
    html = html.replace(/<\/head>/iu, () => `${headTags}</head>`);
    return html;
}

export function mountSeoRoutes(deps: SeoRoutesDeps): SeoSubapps {
    const robots = new Hono();
    const sitemap = new Hono();
    const pages = new Hono();

    // 1. robots.txt（挂在 /robots.txt）
    robots.get("/", () => {
        const body = [
            "User-agent: *",
            "Allow: /",
            "Disallow: /studio/",
            "Disallow: /admin/",
            "Disallow: /auth/",
            "Disallow: /api/",
            `Sitemap: ${deps.novelsOrigin}/sitemap.xml`,
            "",
        ].join("\n");
        return new Response(body, {
            status: 200,
            headers: {
                "Content-Type": "text/plain; charset=utf-8",
                "Cache-Control": "public, max-age=3600",
            },
        });
    });

    // 2. sitemap.xml（挂在 /sitemap.xml，严格仅含 public 作品与已发布章）
    sitemap.get("/", () => {
        const works = deps.db
            .query<{id: string; updated_at: number}, []>(
                `SELECT id, updated_at FROM works WHERE visibility = 'public' AND deleted_at IS NULL ORDER BY updated_at DESC, id ASC`,
            )
            .all();

        const urls: string[] = [`<url><loc>${escapeXml(`${deps.novelsOrigin}/`)}</loc></url>`];

        const chapterStmt = deps.db.query<{id: string; updated_at: number}, [string]>(
            `SELECT id, updated_at FROM chapters
              WHERE work_id = ? AND status = 'published' AND deleted_at IS NULL
              ORDER BY sort_order ASC, id ASC`,
        );

        for (const work of works) {
            urls.push(
                `<url><loc>${escapeXml(`${deps.novelsOrigin}${novelsPagePath.work(work.id)}`)}</loc><lastmod>${escapeXml(isoTime(work.updated_at))}</lastmod></url>`,
            );
            const chapters = chapterStmt.all(work.id);
            for (const ch of chapters) {
                urls.push(
                    `<url><loc>${escapeXml(`${deps.novelsOrigin}${novelsPagePath.chapter(work.id, ch.id)}`)}</loc><lastmod>${escapeXml(isoTime(ch.updated_at))}</lastmod></url>`,
                );
            }
        }

        const xml = `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.join("\n")}\n</urlset>\n`;
        return new Response(xml, {
            status: 200,
            headers: {
                "Content-Type": "application/xml; charset=utf-8",
                "Cache-Control": "public, no-cache",
            },
        });
    });

    // 3. 作品页 `/novels/:workId`（挂在 /novels 下）
    pages.get("/:workId", (c) => {
        const workId = c.req.param("workId");
        const work = queryWorkById(deps.db, workId);
        const key = c.req.query("key");

        if (key !== undefined) {
            c.header("Cache-Control", "no-store");
            c.header("Referrer-Policy", "no-referrer");
            if (
                work === null ||
                work.visibility !== "unlisted" ||
                !verifyUnlistedToken(deps.sessionSecret, work.id, work.unlisted_token_version, key)
            ) {
                const template = readShellTemplate(deps.novelsWebDir);
                const notFoundHtml = injectHeadMeta(template, "页面不存在 · NeuroBook Novels", `<meta name="robots" content="noindex, nofollow">`);
                return new Response(notFoundHtml, {
                    status: 404,
                    headers: {
                        ...PAGE_SECURITY_HEADERS,
                        "Content-Type": "text/html; charset=utf-8",
                        "Cache-Control": "no-store",
                        "Referrer-Policy": "no-referrer",
                        "X-Robots-Tag": "noindex, nofollow",
                    },
                });
            }
            const setCookie = buildUnlistedTicketCookie(
                c.req.header("Cookie"),
                deps.sessionSecret,
                work.id,
                work.unlisted_token_version,
                deps.clock.now(),
            );
            c.header("Set-Cookie", setCookie, {append: true});
            return c.redirect(novelsPagePath.work(work.id), 303);
        }

        const template = readShellTemplate(deps.novelsWebDir);
        if (work === null || work.visibility !== "public") {
            // 持有效 unlisted 票据访问返回 200 中性壳（不含元数据）；其余未授权/不存在/下架统一返回 404 中性壳避免软 404（gpt-6.2-sol #11）
            const isAuthorizedUnlisted =
                work !== null &&
                work.visibility === "unlisted" &&
                hasValidUnlistedTicket(c.req.header("Cookie"), deps.sessionSecret, work.id, work.unlisted_token_version, deps.clock.now());
            const neutral = injectHeadMeta(template, "NeuroBook Novels", `<meta name="robots" content="noindex, nofollow">`);
            return new Response(neutral, {
                status: isAuthorizedUnlisted ? 200 : 404,
                headers: {
                    ...PAGE_SECURITY_HEADERS,
                    "Content-Type": "text/html; charset=utf-8",
                    "Cache-Control": "private, no-store",
                    "X-Robots-Tag": "noindex, nofollow",
                },
            });
        }

        const canonical = `${deps.novelsOrigin}${novelsPagePath.work(work.id)}`;
        const description = sliceCodePoints(work.synopsis || work.subtitle || work.title, 180);
        const ogImage = work.cover_blob_rel !== null ? `${deps.novelsOrigin}${NOVELS_API_PREFIX}${novelsPath.workCover(work.id)}` : null;
        const headTags = [
            `<link rel="canonical" href="${escapeHtml(canonical)}">`,
            `<meta name="description" content="${escapeHtml(description)}">`,
            `<meta property="og:type" content="book">`,
            `<meta property="og:title" content="${escapeHtml(work.title)}">`,
            `<meta property="og:description" content="${escapeHtml(description)}">`,
            `<meta property="og:url" content="${escapeHtml(canonical)}">`,
            ...(ogImage !== null ? [`<meta property="og:image" content="${escapeHtml(ogImage)}">`] : []),
            `<meta name="twitter:card" content="${ogImage !== null ? "summary_large_image" : "summary"}">`,
        ].join("");

        const html = injectHeadMeta(template, `${work.title} · NeuroBook Novels`, headTags);
        const etag = `"${sha256Hex(html).slice(0, 24)}"`;
        const headers = {
            ...PAGE_SECURITY_HEADERS,
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "public, no-cache",
            ETag: etag,
        };
        if (c.req.header("If-None-Match") === etag) {
            return new Response(null, {status: 304, headers});
        }
        return new Response(html, {status: 200, headers});
    });

    // 4. 章节阅读页 `/novels/:workId/chapters/:chapterId`（挂在 /novels 下）
    pages.get("/:workId/chapters/:chapterId", (c) => {
        const workId = c.req.param("workId");
        const chapterId = c.req.param("chapterId");
        const work = queryWorkById(deps.db, workId);
        const key = c.req.query("key");

        if (key !== undefined) {
            c.header("Cache-Control", "no-store");
            c.header("Referrer-Policy", "no-referrer");
            if (
                work === null ||
                work.visibility !== "unlisted" ||
                !verifyUnlistedToken(deps.sessionSecret, work.id, work.unlisted_token_version, key)
            ) {
                const template = readShellTemplate(deps.novelsWebDir);
                const notFoundHtml = injectHeadMeta(template, "页面不存在 · NeuroBook Novels", `<meta name="robots" content="noindex, nofollow">`);
                return new Response(notFoundHtml, {
                    status: 404,
                    headers: {
                        ...PAGE_SECURITY_HEADERS,
                        "Content-Type": "text/html; charset=utf-8",
                        "Cache-Control": "no-store",
                        "Referrer-Policy": "no-referrer",
                        "X-Robots-Tag": "noindex, nofollow",
                    },
                });
            }
            const setCookie = buildUnlistedTicketCookie(
                c.req.header("Cookie"),
                deps.sessionSecret,
                work.id,
                work.unlisted_token_version,
                deps.clock.now(),
            );
            c.header("Set-Cookie", setCookie, {append: true});
            return c.redirect(novelsPagePath.chapter(work.id, chapterId), 303);
        }

        const template = readShellTemplate(deps.novelsWebDir);
        const publishedChapter =
            work !== null
                ? deps.db
                      .query<{id: string; title: string}, [string, string]>(
                          `SELECT id, title FROM chapters WHERE id = ? AND work_id = ? AND status = 'published' AND deleted_at IS NULL`,
                      )
                      .get(chapterId, work.id)
                : null;

        if (work === null || work.visibility !== "public" || publishedChapter === null) {
            const isAuthorizedUnlisted =
                work !== null &&
                work.visibility === "unlisted" &&
                publishedChapter !== null &&
                hasValidUnlistedTicket(c.req.header("Cookie"), deps.sessionSecret, work.id, work.unlisted_token_version, deps.clock.now());
            const neutral = injectHeadMeta(template, "NeuroBook Novels", `<meta name="robots" content="noindex, nofollow">`);
            return new Response(neutral, {
                status: isAuthorizedUnlisted ? 200 : 404,
                headers: {
                    ...PAGE_SECURITY_HEADERS,
                    "Content-Type": "text/html; charset=utf-8",
                    "Cache-Control": "private, no-store",
                    "X-Robots-Tag": "noindex, nofollow",
                },
            });
        }

        const canonical = `${deps.novelsOrigin}${novelsPagePath.chapter(work.id, publishedChapter.id)}`;
        const pageTitle = `${publishedChapter.title} - ${work.title} · NeuroBook Novels`;
        const description = sliceCodePoints(work.synopsis || work.title, 180);
        const ogImage = work.cover_blob_rel !== null ? `${deps.novelsOrigin}${NOVELS_API_PREFIX}${novelsPath.workCover(work.id)}` : null;
        const headTags = [
            `<link rel="canonical" href="${escapeHtml(canonical)}">`,
            `<meta name="description" content="${escapeHtml(description)}">`,
            `<meta property="og:type" content="article">`,
            `<meta property="og:title" content="${escapeHtml(`${publishedChapter.title} - ${work.title}`)}">`,
            `<meta property="og:description" content="${escapeHtml(description)}">`,
            `<meta property="og:url" content="${escapeHtml(canonical)}">`,
            ...(ogImage !== null ? [`<meta property="og:image" content="${escapeHtml(ogImage)}">`] : []),
            `<meta name="twitter:card" content="${ogImage !== null ? "summary_large_image" : "summary"}">`,
        ].join("");

        const html = injectHeadMeta(template, pageTitle, headTags);
        const etag = `"${sha256Hex(html).slice(0, 24)}"`;
        const headers = {
            ...PAGE_SECURITY_HEADERS,
            "Content-Type": "text/html; charset=utf-8",
            "Cache-Control": "public, no-cache",
            ETag: etag,
        };
        if (c.req.header("If-None-Match") === etag) {
            return new Response(null, {status: 304, headers});
        }
        return new Response(html, {status: 200, headers});
    });

    return {pages, robots, sitemap};
}
