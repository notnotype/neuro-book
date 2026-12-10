/**
 * `@notnotype/nb-site-novels` 模块入口：
 * 组装 Hono 应用（统一同源 Origin 中间件、错误处理、OIDC BFF、作品/卷章/修订/导入/评论/管理员/SEO 路由），
 * 暴露供 `nb-site-server` 适配的 `NovelsModuleInit` 与 `NovelsModuleHandle`。
 */

import type {Database} from "bun:sqlite";
import {Hono, type Context} from "hono";
import {NOVELS_API_PREFIX, NOVELS_AUTH_PREFIX, NOVELS_PAGE_PREFIX} from "@notnotype/nb-site-novels-contract";

import {mountAdminRoutes} from "./admin/routes";
import {mountAuthorsRoutes} from "./authors/routes";
import {mountOidcRoutes} from "./auth/oidc";
import {requireNovelsOrigin} from "./auth/session";
import {createLocalBlobStore, type BlobStore} from "./blobs";
import {mountChaptersRoutes} from "./chapters/routes";
import {mountCommentsRoutes} from "./comments/routes";
import type {NovelsConfig} from "./config";
import {handleUnexpectedError} from "./errors";
import {mountImportsRoutes} from "./imports/routes";
import type {NovelsLog} from "./log";
import {SYNC_RATE_LIMIT_IP_PER_MINUTE, SYNC_RATE_LIMIT_USER_PER_MINUTE, SYNC_RATE_LIMIT_WINDOW_MS} from "./me/reading";
import {mountMeRoutes} from "./me/routes";
import {novelsMigrations} from "./migrations";
import {runNovelsPurge, type NovelsPurgeSummary} from "./purge";
import {createDualRateLimiter} from "./rate-limit";
import {mountSeoRoutes} from "./seo/routes";
import {mountWorksRoutes} from "./works/routes";

export interface NovelsModuleInit {
    readonly db: Database;
    readonly dataDir: string;
    readonly siteUrl: string;
    readonly novelsUrl: string;
    readonly novelsWebDir: string | null;
    readonly config: NovelsConfig;
    readonly clock: {now(): number};
    readonly log: NovelsLog;
    readonly clientAddress: (c: Context) => string | null;
    readonly firstPartyIdentity: (request: Request) => Promise<Response>;
    readonly oauthBackchannel?: (request: Request) => Promise<Response>;
    readonly blobs?: BlobStore;
}

export interface NovelsModuleHandle {
    /** 挂在 `NOVELS_API_PREFIX`（`/api/novels/v1`）下，不含该前缀。 */
    readonly api: Hono;
    /** 挂在 `/auth` 下，不含 `/auth` 前缀。 */
    readonly auth: Hono;
    /** 挂在 `NOVELS_PAGE_PREFIX`（`/novels`）下，处理 `/novels/:workId` 与 `/novels/:workId/chapters/:chapterId` 的 `?key=` 与 SEO/OG。 */
    readonly pages: Hono;
    /** 挂在 `/robots.txt` 与 `/sitemap.xml` 下。 */
    readonly robots: Hono;
    readonly sitemap: Hono;
    /** 组合好的根应用（便于单包单测直接 fetch 完整路径）。 */
    readonly app: Hono;
    readonly blobs: BlobStore;
    ready(): boolean;
    purge(): NovelsPurgeSummary;
    /** 宿主进入停机排空前同步调用：立即中断在途导入与封面上传流读取（gpt-6.2-sol #9）。 */
    stop(): void;
    close(): void;
}

export function createNovelsModule(init: NovelsModuleInit): NovelsModuleHandle {
    const novelsOrigin = new URL(init.novelsUrl).origin;
    const blobs = init.blobs ?? createLocalBlobStore(init.dataDir);
    const loginLimiter = createDualRateLimiter({ipLimit: 60, userLimit: 60, now: () => init.clock.now()});
    const writeLimiter = createDualRateLimiter({
        ipLimit: init.config.writeRateLimitIp,
        userLimit: init.config.writeRateLimitUser,
        now: () => init.clock.now(),
    });
    const commentLimiter = createDualRateLimiter({
        ipLimit: init.config.commentRateLimitIp,
        userLimit: init.config.commentRateLimitUser,
        now: () => init.clock.now(),
    });
    const syncLimiter = createDualRateLimiter({
        ipLimit: SYNC_RATE_LIMIT_IP_PER_MINUTE,
        userLimit: SYNC_RATE_LIMIT_USER_PER_MINUTE,
        windowMs: SYNC_RATE_LIMIT_WINDOW_MS,
        now: () => init.clock.now(),
    });
    const originGuard = requireNovelsOrigin(novelsOrigin);
    const clientIp = (c: Context): string | null => init.clientAddress(c);
    const shutdownController = new AbortController();
    const sharedAuth = {
        db: init.db,
        config: init.config,
        siteUrl: new URL(init.siteUrl).origin,
        novelsOrigin,
        clock: init.clock,
        log: init.log,
        firstPartyIdentity: init.firstPartyIdentity,
    };

    const api = new Hono();
    api.onError((error, c) => handleUnexpectedError(c, error, init.log));
    api.use("*", originGuard);
    // 公开站群元数据（免登录，避免前端硬编码账号站或法律条款地址，t06 设计审查 B2）
    api.get("/meta", (c) => {
        c.header("Cache-Control", "public, max-age=300");
        const accountOrigin = sharedAuth.siteUrl;
        return c.json({
            siteUrl: accountOrigin,
            accountUrl: `${accountOrigin}/account`,
            termsUrl: `${accountOrigin}/terms`,
            privacyUrl: `${accountOrigin}/privacy`,
            novelsUrl: novelsOrigin,
        });
    });
    mountWorksRoutes(api, {...sharedAuth, dataDir: init.dataDir, blobs, writeLimiter, clientIp, shutdownSignal: shutdownController.signal});
    mountMeRoutes(api, {...sharedAuth, writeLimiter, syncLimiter, clientIp});
    mountAuthorsRoutes(api, sharedAuth);
    mountChaptersRoutes(api, {...sharedAuth, writeLimiter, clientIp});
    mountImportsRoutes(api, {...sharedAuth, dataDir: init.dataDir, writeLimiter, clientIp, shutdownSignal: shutdownController.signal});
    mountCommentsRoutes(api, {...sharedAuth, commentLimiter, writeLimiter, clientIp});
    mountAdminRoutes(api, {...sharedAuth, writeLimiter, clientIp});
    api.all("*", (c) => c.json({error: "not_found", message: "endpoint not found"}, 404));

    const auth = new Hono();
    auth.onError((error, c) => handleUnexpectedError(c, error, init.log));
    auth.use("*", originGuard);
    mountOidcRoutes(auth, {
        ...sharedAuth,
        loginLimiter,
        clientIp,
        oauthBackchannel: init.oauthBackchannel,
    });

    const seo = mountSeoRoutes({
        db: init.db,
        novelsOrigin,
        sessionSecret: init.config.sessionSecret,
        novelsWebDir: init.novelsWebDir,
        clock: init.clock,
    });

    const app = new Hono();
    app.onError((error, c) => handleUnexpectedError(c, error, init.log));
    app.route(NOVELS_API_PREFIX, api);
    app.route(NOVELS_AUTH_PREFIX, auth);
    app.route(NOVELS_PAGE_PREFIX, seo.pages);
    app.route("/robots.txt", seo.robots);
    app.route("/sitemap.xml", seo.sitemap);

    return {
        api,
        auth,
        pages: seo.pages,
        robots: seo.robots,
        sitemap: seo.sitemap,
        app,
        blobs,
        ready(): boolean {
            try {
                const row = init.db.query<{ok: number}, []>(`SELECT 1 AS ok`).get();
                return row?.ok === 1;
            } catch {
                return false;
            }
        },
        purge(): NovelsPurgeSummary {
            return runNovelsPurge({
                db: init.db,
                dataDir: init.dataDir,
                blobs,
                clock: init.clock,
                limiters: [loginLimiter, writeLimiter, commentLimiter, syncLimiter],
                log: init.log,
            });
        },
        stop(): void {
            shutdownController.abort();
        },
        close(): void {
            shutdownController.abort();
            // 连接生命周期由宿主 nb-site-server 统一管理
        },
    };
}

/** 供 `nb-site-server` 备份时扫描已落盘的封面不可变对象相对路径（相对 `<dataDir>/blobs/novels/`）。 */
export function listNovelsBackupBlobs(_dataDir: string, copy: Database): readonly string[] {
    const rows = copy
        .query<{rel: string}, []>(
            `SELECT DISTINCT cover_blob_rel AS rel FROM works WHERE cover_blob_rel IS NOT NULL AND cover_blob_rel != ''`,
        )
        .all();
    return rows.map((r) => r.rel);
}

/**
 * 供 `nb-site-server` 备份时脱敏副本库（`site.operations`、t04 审查 I16）：
 * 清空在线会话、OIDC 一次性状态、发布幂等缓存与导入暂存表，保证备份不含 `grant_id`、`code_verifier` 或临时暂存记录。
 */
export function prepareNovelsBackupCopy(copy: Database): undefined {
    copy.transaction(() => {
        copy.exec(`DELETE FROM bff_sessions`);
        copy.exec(`DELETE FROM oidc_states`);
        copy.exec(`DELETE FROM publish_idempotency`);
        copy.exec(`DELETE FROM import_items`);
        copy.exec(`DELETE FROM import_sessions`);
    })();
    return undefined;
}
export {novelsMigrations};
export {isNovelsEnabled, parseNovelsConfig, type NovelsConfig, type NovelsConfigProblem, type NovelsConfigResult} from "./config";
export {sanitizeChapterMarkdown, CURRENT_SANITIZER_VERSION, type SanitizedBlock, type SanitizedChapter} from "./content/sanitizer";
export {assignParagraphKeys, assignRollbackParagraphKeys, type AssignedBlock, type ExistingRevisionBlock} from "./comments/migration";
export {validateCoverBytes, type ValidatedCover} from "./covers";
export {decodeUploadedText, isChapterHeadingLine, parseUploadedFiles, splitSingleTextFile} from "./imports/parser";
export {compareNaturalNames, chineseNumber} from "./imports/names";
export {createLocalBlobStore, type BlobStore} from "./blobs";
export {deriveUnlistedToken, SESSION_COOKIE_NAME, OIDC_BIND_COOKIE_NAME, UNLISTED_COOKIE_NAME} from "./auth/cookies";
export type {NovelsLog} from "./log";
export type {NovelsPurgeSummary} from "./purge";
