/**
 * 官方小说站与评论系统黑盒合同测试（`site.novels`、`site.novels-comments`）：
 * 仅经真实 `nb-site` 进程与 HTTP 接口验证端到端行为，不导入任何被测实现包。
 */

import {beforeAll, describe, expect, it} from "bun:test";
import {Value} from "typebox/value";
import {createHash, randomBytes} from "node:crypto";
import {mkdir, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {IDENTITY_PATHS, identityPath, type RegistrationCodeItem} from "@notnotype/nb-site-identity-contract";
import {
    AuthorPageResponse,
    AuthorProfileResponse,
    BookshelfListResponse,
    BookshelfStateResponse,
    ImportItemContentResponse,
    MeResponse,
    MeSummaryResponse,
    MyCommentListResponse,
    NOVELS_API_PREFIX,
    NOVELS_AUTH_PREFIX,
    NOVELS_LIMITS,
    novelsPagePath,
    novelsPath,
    PushReaderPrefsResponse,
    PushReadingPositionsResponse,
    ReadingHistoryResponse,
    ReadingSyncResponse,
    type SyncedReadingPosition,
} from "@notnotype/nb-site-novels-contract";
import {cookieJar, createAdmin, identityRequest, IDENTITY_SITE_ENV, login, type CookieJar} from "./testing/identity";
import {grantOf, NOVELS_BIND_COOKIE, NOVELS_SESSION_COOKIE, replaceFlowNonce, seedOidcFlow, seedSession} from "./testing/novels-compat";
import {registerOAuthClient, siteFetch, step, type RegisteredClient} from "./testing/oauth-client";
import {REQUEST_TIMEOUT_MS, type SiteProcess} from "./testing/process";
import {useSiteSandbox} from "./testing/site";

const NOVELS_URL = "https://novels.test";
const NOVELS_HOST = new URL(NOVELS_URL).host;
const NOVELS_ORIGIN = new URL(NOVELS_URL).origin;
const NOVELS_SESSION_SECRET = "novels-session-secret-must-be-at-least-32-chars-long";
const TERMS_VERSION = "2026-11-20";
const PASSWORD = "Correct-Password-12345!";

const sandbox = useSiteSandbox("nb-site-contract-tests novels.test.ts");

let site: SiteProcess;
let siteDataDir: string;
let siteEnv: Record<string, string>;
let novelsWebStub: string;
let client: RegisteredClient;
let adminAccountJar: CookieJar;
let authorAccountJar: CookieJar;
let readerAccountJar: CookieJar;
let adminNovelsJar: CookieJar;
let authorNovelsJar: CookieJar;
let readerNovelsJar: CookieJar;
let authorUserId: number;
let readerUserId: number;

let ipSeq = 10;
function nextIp(): string {
    ipSeq += 1;
    return `203.0.113.${String(ipSeq)}`;
}

interface NovelsResponse {
    readonly status: number;
    readonly headers: Headers;
    readonly text: string;
    readonly body: unknown;
}

async function novelsFetch(
    path: string,
    init: {
        readonly method?: string;
        readonly jar?: CookieJar;
        readonly headers?: Readonly<Record<string, string | null>>;
        readonly body?: string | Uint8Array | FormData;
        readonly from?: string;
        readonly includeOrigin?: boolean;
    } = {},
): Promise<NovelsResponse> {
    const headers = new Headers({
        Host: NOVELS_HOST,
        "X-Forwarded-For": init.from ?? "203.0.113.5",
    });
    const method = (init.method ?? "GET").toUpperCase();
    if (init.includeOrigin !== false && method !== "GET" && method !== "HEAD") {
        headers.set("Origin", NOVELS_ORIGIN);
    }
    const cookie = init.jar?.header();
    if (cookie !== undefined) headers.set("Cookie", cookie);
    for (const [k, v] of Object.entries(init.headers ?? {})) {
        if (v === null) headers.delete(k);
        else headers.set(k, v);
    }
    const body = init.body instanceof Uint8Array ? new Uint8Array(init.body) : init.body;
    const res = await fetch(new URL(path, site.url), {
        method,
        headers,
        redirect: "manual",
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        ...(body === undefined ? {} : {body}),
    });
    const text = await res.text();
    init.jar?.store(res);
    let bodyJson: unknown = null;
    try {
        bodyJson = text === "" ? null : JSON.parse(text);
    } catch {
        bodyJson = text;
    }
    return {status: res.status, headers: res.headers, text, body: bodyJson};
}

async function novelsJson(
    apiSubPath: string,
    init: {
        readonly method?: string;
        readonly jar?: CookieJar;
        readonly body?: unknown;
        readonly headers?: Readonly<Record<string, string | null>>;
        readonly from?: string;
        readonly includeOrigin?: boolean;
    } = {},
): Promise<NovelsResponse> {
    const extra: Record<string, string | null> = {...(init.headers ?? {})};
    if (init.body !== undefined && extra["Content-Type"] === undefined) {
        extra["Content-Type"] = "application/json";
    }
    return novelsFetch(`${NOVELS_API_PREFIX}${apiSubPath}`, {
        method: init.method ?? "GET",
        jar: init.jar,
        from: init.from,
        includeOrigin: init.includeOrigin,
        headers: extra,
        ...(init.body === undefined ? {} : {body: JSON.stringify(init.body)}),
    });
}

/** 真实走完浏览器 OIDC Authorization Code + PKCE S256 登录闭环。 */
async function loginToNovelsViaOidc(accountJar: CookieJar, nextPath = "/"): Promise<CookieJar> {
    const nJar = cookieJar();
    const start = await novelsFetch(`${NOVELS_AUTH_PREFIX}/login?next=${encodeURIComponent(nextPath)}`, {
        jar: nJar,
        from: nextIp(),
    });
    expect(start.status).toBe(302);
    const authorizeUrl = start.headers.get("location");
    expect(authorizeUrl).toBeTruthy();

    const first = await step(site.url, accountJar, authorizeUrl!, client);
    let callbackUrl: URL;
    if (first.kind === "redirect-back") {
        callbackUrl = first.location;
    } else if (first.kind === "consent") {
        const oauthRequest = first.location.searchParams.get("oauth_request");
        expect(oauthRequest).toBeTruthy();
        const consent = await identityRequest(site.url, IDENTITY_PATHS.oauthAuthorization, {
            method: "POST",
            jar: accountJar,
            from: nextIp(),
            body: {request: oauthRequest, decision: "approve"},
        });
        expect(consent.status).toBe(200);
        callbackUrl = new URL((consent.body as {redirectTo: string}).redirectTo);
    } else {
        throw new Error(`unexpected OAuth authorize step: ${first.kind} -> ${first.location.href}`);
    }

    const cb = await novelsFetch(`${callbackUrl.pathname}${callbackUrl.search}`, {
        jar: nJar,
        from: nextIp(),
    });
    if (cb.status !== 303 && cb.status !== 302) {
        throw new Error(`OIDC callback failed: status=${String(cb.status)} body=${cb.text}`);
    }
    expect(cb.headers.get("location")).toBe(nextPath);
    return nJar;
}

function makeMinimalPng(width: number, height: number): Uint8Array {
    const buf = new Uint8Array(8 + 25 + 16 + 12);
    buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    buf.set([0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52], 8);
    const view = new DataView(buf.buffer);
    view.setUint32(16, width, false);
    view.setUint32(20, height, false);
    buf[24] = 8;
    buf[25] = 2;
    buf.set([0, 0, 0, 4, 0x49, 0x44, 0x41, 0x54, 0x78, 0x9c, 0x63, 0x00, 0, 0, 0, 0], 33);
    buf.set([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82], 49);
    return buf;
}

async function registerNormalUser(code: string, username: string, email: string, displayName?: string): Promise<{jar: CookieJar; userId: number}> {
    const jar = cookieJar();
    const res = await identityRequest(site.url, IDENTITY_PATHS.register, {
        method: "POST",
        jar,
        from: nextIp(),
        body: {
            registrationCode: code,
            username,
            email,
            ...(displayName === undefined ? {} : {displayName}),
            password: PASSWORD,
            termsVersion: TERMS_VERSION,
            overseasStorage: true,
        },
    });
    if (res.status !== 200) throw new Error(`register ${username} failed: ${String(res.status)} ${JSON.stringify(res.body)}`);
    const who = await identityRequest(site.url, IDENTITY_PATHS.whoami, {jar, from: nextIp()});
    expect(who.status).toBe(200);
    const userId = (who.body as {user: {id: number}}).user.id;
    return {jar, userId};
}

describe("官方小说站与评论系统黑盒合同测试", () => {
    beforeAll(async () => {
        const dataDir = await sandbox.dataDir();
        const novelsWebDir = join(dataDir, "novels-web-stub");
        await mkdir(novelsWebDir, {recursive: true});
        await writeFile(
            join(novelsWebDir, "index.html"),
            `<!doctype html><html><head><title>NeuroBook Novels</title></head><body><div id="app"></div></body></html>`,
            "utf8",
        );
        await writeFile(
            join(novelsWebDir, "legal-manifest.json"),
            JSON.stringify({schema: "nbook.site-legal-manifest/v1", termsVersion: TERMS_VERSION}),
            "utf8",
        );

        await createAdmin(sandbox, dataDir, ["siteadmin", "admin@novels.test"], PASSWORD);

        // 先启动一次仅账号服务，用于登记受信任一方 OIDC 客户端并取得 clientId/clientSecret
        const bootstrap = await sandbox.start({
            dataDir,
            env: {
                ...IDENTITY_SITE_ENV,
                NB_SITE_IDENTITY_TERMS_VERSION: TERMS_VERSION,
            },
        });
        await bootstrap.ready();
        adminAccountJar = cookieJar();
        const adminLogin = await login(bootstrap.url, "siteadmin", PASSWORD, {jar: adminAccountJar, from: nextIp()});
        expect(adminLogin.status).toBe(200);
        const adminConsent = await identityRequest(bootstrap.url, IDENTITY_PATHS.meConsent, {
            method: "POST",
            jar: adminAccountJar,
            from: nextIp(),
            body: {termsVersion: TERMS_VERSION, overseasStorage: true},
        });
        expect(adminConsent.status).toBe(200);

        client = await registerOAuthClient(bootstrap.url, adminAccountJar, nextIp(), {
            name: "NeuroBook Novels",
            type: "confidential",
            redirectUris: [`${NOVELS_ORIGIN}/auth/callback`],
            skipConsent: true,
            firstPartySessionIntrospect: true,
        });
        expect(client.clientSecret).toBeTruthy();

        await bootstrap.stop();

        // 再带着小说站配置正式启动同一份 dataDir
        siteDataDir = dataDir;
        novelsWebStub = novelsWebDir;
        siteEnv = {
                ...IDENTITY_SITE_ENV,
                NB_SITE_IDENTITY_TERMS_VERSION: TERMS_VERSION,
                NB_SITE_NOVELS_URL: NOVELS_URL,
                NB_SITE_NOVELS_WEB_DIR: novelsWebDir,
                NB_SITE_NOVELS_OIDC_CLIENT_ID: client.clientId,
                NB_SITE_NOVELS_OIDC_CLIENT_SECRET: client.clientSecret!,
                NB_SITE_NOVELS_SESSION_SECRET: NOVELS_SESSION_SECRET,
                NB_SITE_NOVELS_SESSION_CHECK_TTL_SEC: "60",
                // 书架上限的用例要在一个账号下建 500 部作品并逐个加入，默认的每十分钟 60 次写入不够；
                // 限流本身的行为由账号站的合同测试覆盖，这里只放宽小说站的写入额度
                NB_SITE_NOVELS_WRITE_RATE_LIMIT_USER: "100000",
                NB_SITE_NOVELS_WRITE_RATE_LIMIT_IP: "100000",
        };
        site = await sandbox.start({dataDir, env: siteEnv});
        await site.ready();

        adminAccountJar = cookieJar();
        expect((await login(site.url, "siteadmin", PASSWORD, {jar: adminAccountJar, from: nextIp()})).status).toBe(200);

        const codeRes = await identityRequest(site.url, IDENTITY_PATHS.adminRegistrationCodes, {
            method: "POST",
            jar: adminAccountJar,
            from: nextIp(),
            body: {note: "novels-contract-test", maxUses: 10},
        });
        expect(codeRes.status).toBe(200);
        const regCode = (codeRes.body as RegistrationCodeItem).code;

        const author = await registerNormalUser(regCode, "novelauthor", "author@novels.test");
        authorAccountJar = author.jar;
        authorUserId = author.userId;

        const reader = await registerNormalUser(regCode, "novelreader", "reader@novels.test");
        readerAccountJar = reader.jar;
        readerUserId = reader.userId;

        adminNovelsJar = await loginToNovelsViaOidc(adminAccountJar, "/admin");
        authorNovelsJar = await loginToNovelsViaOidc(authorAccountJar, "/studio");
        readerNovelsJar = await loginToNovelsViaOidc(readerAccountJar, "/");
    }, 30_000);

    it("就绪检查含 novels 且已登录用户可在 /me 取回身份，缺 Origin 写请求被 403 拦截", async () => {
        const readyRes = await siteFetch(site.url, "/health/ready");
        expect(readyRes.status).toBe(200);
        const readyBody = JSON.parse(readyRes.text) as {modules: Record<string, string>};
        expect(Object.keys(readyBody.modules).sort()).toEqual(["feedback", "identity", "novels", "telemetry"]);

        const meRes = await novelsJson("/me", {jar: authorNovelsJar});
        expect(meRes.status).toBe(200);
        const me = meRes.body as {user: {id: number; username: string; role: string}};
        expect(me.user.id).toBe(authorUserId);
        expect(me.user.role).toBe("user");
        // 缺 Origin 写请求被统一同源守卫拒绝（B1）
        const noOrigin = await novelsJson("/works", {
            method: "POST",
            jar: authorNovelsJar,
            includeOrigin: false,
            body: {title: "恶意跨站作品", aiDisclosure: "human"},
        });
        expect(noOrigin.status).toBe(403);
    });

    it("作品 CRUD、封面上传/读取、unlisted 凭证兑换与轮换失效、SEO/OG/robots/sitemap", async () => {
        const createRes = await novelsJson("/works", {
            method: "POST",
            jar: authorNovelsJar,
            body: {
                title: "风雪夜归人 $&",
                subtitle: "长篇武侠测试",
                synopsis: "一段关于风雪与江湖的故事。",
                aiDisclosure: "human",
                tags: ["武侠", "测试"],
            },
        });
        expect(createRes.status).toBe(201);
        const work = createRes.body as {id: string; visibility: string};
        expect(work.visibility).toBe("draft");

        // 匿名看草稿作品 -> 404
        expect((await novelsJson(novelsPath.work(work.id))).status).toBe(404);

        // 上传合法 PNG 封面
        const png = makeMinimalPng(600, 800);
        const coverPut = await novelsFetch(`${NOVELS_API_PREFIX}${novelsPath.workCover(work.id)}`, {
            method: "PUT",
            jar: authorNovelsJar,
            headers: {"Content-Type": "image/png"},
            body: png,
        });
        expect(coverPut.status).toBe(200);

        // 切换为 unlisted 并取得分享路径 ?key=
        const toUnlisted = await novelsJson(novelsPath.work(work.id), {
            method: "PATCH",
            jar: authorNovelsJar,
            body: {visibility: "unlisted"},
        });
        expect(toUnlisted.status).toBe(200);
        const sharePath1 = (toUnlisted.body as {unlistedSharePath: string}).unlistedSharePath;
        expect(sharePath1).toContain(`${novelsPagePath.work(work.id)}?key=`);

        // 作者工作台列表 /studio/works 返回未公开作品
        const studioList = await novelsJson(novelsPath.studioWorks(), {jar: authorNovelsJar});
        expect(studioList.status).toBe(200);
        expect((studioList.body as {items: Array<{id: string}>}).items.some((w) => w.id === work.id)).toBe(true);

        // 读者无票看 unlisted -> 404
        const anonJar = cookieJar();
        expect((await novelsJson(novelsPath.work(work.id), {jar: anonJar})).status).toBe(404);

        // 经 /novels/:workId?key= 兑换凭证 -> 303 + no-store + no-referrer + 下发 unlisted Cookie
        const exchange = await novelsFetch(sharePath1, {jar: anonJar});
        expect(exchange.status).toBe(303);
        expect(exchange.headers.get("location")).toBe(novelsPagePath.work(work.id));
        expect(exchange.headers.get("cache-control")).toContain("no-store");
        expect(exchange.headers.get("referrer-policy")).toBe("no-referrer");

        // 携票即可读作品与封面（带沙箱 CSP 与 CORP，t04 审查 I11）
        expect((await novelsJson(novelsPath.work(work.id), {jar: anonJar})).status).toBe(200);
        const coverGet = await novelsFetch(`${NOVELS_API_PREFIX}${novelsPath.workCover(work.id)}`, {jar: anonJar});
        expect(coverGet.status).toBe(200);
        expect(coverGet.headers.get("cache-control")).toContain("no-store");
        expect(coverGet.headers.get("content-security-policy")).toContain("sandbox");
        expect(coverGet.headers.get("cross-origin-resource-policy")).toBe("same-origin");

        // B3 回归：unlisted -> draft -> unlisted 切换后旧 ?key= 与旧凭证不得复活
        expect(
            (await novelsJson(novelsPath.work(work.id), {method: "PATCH", jar: authorNovelsJar, body: {visibility: "draft"}})).status,
        ).toBe(200);
        const backToUnlisted = await novelsJson(novelsPath.work(work.id), {
            method: "PATCH",
            jar: authorNovelsJar,
            body: {visibility: "unlisted"},
        });
        expect(backToUnlisted.status).toBe(200);
        const sharePath2 = (backToUnlisted.body as {unlistedSharePath: string}).unlistedSharePath;
        expect(sharePath2).not.toBe(sharePath1);
        expect((await novelsJson(novelsPath.work(work.id), {jar: anonJar})).status).toBe(404);
        // 旧链接兑换仍失败（404 中性页且不设置新 Cookie）
        const oldExchange = await novelsFetch(sharePath1, {jar: cookieJar()});
        expect(oldExchange.status).toBe(404);
        expect(oldExchange.headers.get("set-cookie")).toBeNull();
        // 轮换 unlisted 链接后新凭证生效且上一版失效
        const anonJar2 = cookieJar();
        expect((await novelsFetch(sharePath2, {jar: anonJar2})).status).toBe(303);
        expect((await novelsJson(novelsPath.work(work.id), {jar: anonJar2})).status).toBe(200);
        const rotate = await novelsJson(novelsPath.workUnlistedRotate(work.id), {
            method: "POST",
            jar: authorNovelsJar,
            body: {},
        });
        expect(rotate.status).toBe(200);
        expect((rotate.body as {unlistedSharePath: string}).unlistedSharePath).not.toBe(sharePath2);
        expect((await novelsJson(novelsPath.work(work.id), {jar: anonJar2})).status).toBe(404);

        // 公开作品后进入书库列表、SEO/OG 页与 sitemap（验证 I10 `$&` 注入免疫与 I11 页面 CSP）
        const toPublic = await novelsJson(novelsPath.work(work.id), {
            method: "PATCH",
            jar: authorNovelsJar,
            body: {visibility: "public"},
        });
        expect(toPublic.status).toBe(200);

        const list = await novelsJson("/works");
        expect(list.status).toBe(200);
        expect((list.body as {items: Array<{id: string}>}).items.some((w) => w.id === work.id)).toBe(true);

        const seoHtml = await novelsFetch(novelsPagePath.work(work.id));
        expect(seoHtml.status).toBe(200);
        expect(seoHtml.headers.get("content-security-policy")).toContain("default-src 'self'");
        expect(seoHtml.text).toContain("风雪夜归人 $&amp;");
        expect(seoHtml.text).toContain('property="og:title"');
        expect(seoHtml.text).not.toContain("</head></head>");

        const robots = await novelsFetch("/robots.txt");
        expect(robots.status).toBe(200);
        expect(robots.text).toContain("Sitemap:");

        const sitemap = await novelsFetch("/sitemap.xml");
        expect(sitemap.status).toBe(200);
        expect(sitemap.text).toContain(novelsPagePath.work(work.id));
    });

    it("草稿并发乐观锁、批注净化防泄与拒发 422、三类评论、段评锚点迁移与一键回滚复挂", async () => {
        const created = await novelsJson("/works", {
            method: "POST",
            jar: authorNovelsJar,
            body: {title: "锚点与评论测试作品", aiDisclosure: "human", visibility: "public"},
        });
        expect(created.status).toBe(201);
        const workId = (created.body as {id: string}).id;

        const chRes = await novelsJson(novelsPath.workChapters(workId), {
            method: "POST",
            jar: authorNovelsJar,
            body: {
                title: "第一章 启程",
                contentMd: [
                    '夜雨敲打着老旧的青瓦，<inline-comment id="ic1" body="绝密剧透不能出站">屋檐滴水不断</inline-comment>。',
                    "",
                    "少年推开木门，望见街角微弱的灯火在风中摇曳。",
                    "",
                    "远方的钟声敲响了第三下，城门缓缓合拢。",
                ].join("\n"),
            },
        });
        expect(chRes.status).toBe(201);
        const chapterId = (chRes.body as {chapterId: string}).chapterId;

        // 草稿并发版本冲突 -> 409 draft_conflict（含 details.draftVersion）
        const conflict = await novelsJson(novelsPath.chapterDraft(chapterId), {
            method: "PUT",
            jar: authorNovelsJar,
            body: {title: "第一章 启程", contentMd: "新内容", expectedDraftVersion: 99},
        });
        expect(conflict.status).toBe(409);
        expect((conflict.body as {details?: {draftVersion?: number}}).details?.draftVersion).toBe(1);

        // 含未闭合批注标签的发布必须 422 malformed_comment_tag
        const badDraft = await novelsJson(novelsPath.chapterDraft(chapterId), {
            method: "PUT",
            jar: authorNovelsJar,
            body: {title: "第一章 启程", contentMd: '正文<comment body="漏关的秘密">未闭合', expectedDraftVersion: 1},
        });
        expect(badDraft.status).toBe(200);
        const badPub = await novelsJson(novelsPath.chapterPublish(chapterId), {
            method: "POST",
            jar: authorNovelsJar,
            body: {expectedDraftVersion: 2},
        });
        expect(badPub.status).toBe(422);

        // 恢复合法内容并发布 v1
        const goodMd = [
            '夜雨敲打着老旧的青瓦，<inline-comment id="ic1" body="绝密剧透不能出站">屋檐滴水不断</inline-comment>。',
            "",
            "少年推开木门，望见街角微弱的灯火在风中摇曳。",
            "",
            "远方的钟声敲响了第三下，城门缓缓合拢。",
        ].join("\n");
        expect(
            (
                await novelsJson(novelsPath.chapterDraft(chapterId), {
                    method: "PUT",
                    jar: authorNovelsJar,
                    body: {title: "第一章 启程", contentMd: goodMd, expectedDraftVersion: 2},
                })
            ).status,
        ).toBe(200);

        const pub1 = await novelsJson(novelsPath.chapterPublish(chapterId), {
            method: "POST",
            jar: authorNovelsJar,
            body: {expectedDraftVersion: 3, changeNote: "初版发布"},
        });
        expect(pub1.status).toBe(201);
        const rev1Id = (pub1.body as {revisionId: string; draftVersion: number}).revisionId;
        const dvAfterPub1 = (pub1.body as {draftVersion: number}).draftVersion;

        // 读者读已发布章：绝对不含“绝密剧透不能出站”，包含公开正文
        const read1 = await novelsJson(novelsPath.chapter(chapterId));
        expect(read1.status).toBe(200);
        expect(read1.text).not.toContain("绝密剧透");
        const blocks1 = (read1.body as {blocks: Array<{paragraphKey: string | null}>}).blocks;
        expect(blocks1.length).toBe(3);
        const p2Key = blocks1[1]!.paragraphKey!;
        const p3Key = blocks1[2]!.paragraphKey!;

        // B2 回归：顶层段评缺少 revisionId 必须拒收 400 comment_target_invalid
        const missingRev = await novelsJson(novelsPath.paragraphComments(chapterId, p2Key), {
            method: "POST",
            jar: readerNovelsJar,
            body: {body: "没带修订号不能落库"},
        });
        expect(missingRev.status).toBe(400);
        expect((missingRev.body as {error: string}).error).toBe("comment_target_invalid");

        // 读者发书评（顺便测 I5 置顶上限 3 条）
        const workCommentIds: string[] = [];
        for (let i = 1; i <= 4; i += 1) {
            const wc = await novelsJson(novelsPath.workComments(workId), {
                method: "POST",
                jar: readerNovelsJar,
                body: {body: `书评第 ${String(i)} 条`},
            });
            expect(wc.status).toBe(201);
            workCommentIds.push((wc.body as {comment: {id: string}}).comment.id);
        }
        for (let i = 0; i < 3; i += 1) {
            expect((await novelsJson(novelsPath.commentPin(workCommentIds[i]!), {method: "POST", jar: authorNovelsJar, body: {}})).status).toBe(204);
        }
        expect((await novelsJson(novelsPath.commentPin(workCommentIds[3]!), {method: "POST", jar: authorNovelsJar, body: {}})).status).toBe(400);
        expect((await novelsJson(novelsPath.commentPin(workCommentIds[0]!), {method: "DELETE", jar: authorNovelsJar})).status).toBe(204);

        const cc = await novelsJson(novelsPath.chapterComments(chapterId), {
            method: "POST",
            jar: readerNovelsJar,
            body: {body: "第一章气氛拉满！"},
        });
        expect(cc.status).toBe(201);

        const pc2 = await novelsJson(novelsPath.paragraphComments(chapterId, p2Key), {
            method: "POST",
            jar: readerNovelsJar,
            body: {body: "灯火这一句写绝了", revisionId: rev1Id},
        });
        expect(pc2.status).toBe(201);

        const pc3 = await novelsJson(novelsPath.paragraphComments(chapterId, p3Key), {
            method: "POST",
            jar: readerNovelsJar,
            body: {body: "钟声很震撼", revisionId: rev1Id},
        });
        expect(pc3.status).toBe(201);
        const pc3Id = (pc3.body as {comment: {id: string}}).comment.id;

        // 二级回复 + 指向二级回复的引用 + 被引用回复自删后 I4 脱敏
        const reply = await novelsJson(novelsPath.paragraphComments(chapterId, p3Key), {
            method: "POST",
            jar: authorNovelsJar,
            body: {body: "谢谢喜欢！", parentId: pc3Id, revisionId: rev1Id},
        });
        expect(reply.status).toBe(201);
        const replyId = (reply.body as {comment: {id: string}}).comment.id;
        const reply2 = await novelsJson(novelsPath.paragraphComments(chapterId, p3Key), {
            method: "POST",
            jar: readerNovelsJar,
            body: {body: "期待下一章", parentId: pc3Id, replyToCommentId: replyId},
        });
        expect(reply2.status).toBe(201);
        expect((reply2.body as {comment: {replyToCommentId: string | null}}).comment.replyToCommentId).toBe(replyId);
        // 作者删除 reply 后，reply2 的 replyToCommentId 与 replyToAuthor 必须清为 null（I4）
        expect((await novelsJson(novelsPath.comment(replyId), {method: "DELETE", jar: authorNovelsJar})).status).toBe(204);
        const repliesAfterDel = await novelsJson(novelsPath.commentReplies(pc3Id));
        expect(repliesAfterDel.status).toBe(200);
        const remaining = (repliesAfterDel.body as {items: Array<{id: string; replyToCommentId: string | null; replyToAuthor: unknown}>}).items;
        expect(remaining.length).toBe(1);
        expect(remaining[0]!.replyToCommentId).toBeNull();
        expect(remaining[0]!.replyToAuthor).toBeNull();

        // 三级回复被拒
        expect(
            (
                await novelsJson(novelsPath.paragraphComments(chapterId, p3Key), {
                    method: "POST",
                    jar: readerNovelsJar,
                    body: {body: "不能套娃三级回复", parentId: remaining[0]!.id, revisionId: rev1Id},
                })
            ).status,
        ).toBe(400);

        // B7 + I6 回归：撤回章节后章正文与该章评论回复均 404，再次发布仍从 latest_revision_id 延续锚点
        const unpub = await novelsJson(novelsPath.chapterUnpublish(chapterId), {
            method: "POST",
            jar: authorNovelsJar,
            body: {},
        });
        expect(unpub.status).toBe(200);
        expect((unpub.body as {status: string; publishedRevisionId: string | null; latestRevisionId: string | null}).status).toBe("draft");
        expect((await novelsJson(novelsPath.chapter(chapterId))).status).toBe(404);
        expect((await novelsJson(novelsPath.commentReplies(pc3Id))).status).toBe(404);

        // 发布 v2：微调第 2 段、删除第 3 段 -> 撤回后重发依然识别 p2 挂接、p3 脱钩
        const v2Md = [
            "夜雨敲打着老旧的青瓦，屋檐滴水不断。",
            "",
            "少年推开木门，望见街角微弱的灯火在寒风中摇曳。",
        ].join("\n");
        expect(
            (
                await novelsJson(novelsPath.chapterDraft(chapterId), {
                    method: "PUT",
                    jar: authorNovelsJar,
                    body: {title: "第一章 启程", contentMd: v2Md, expectedDraftVersion: dvAfterPub1},
                })
            ).status,
        ).toBe(200);
        const pub2 = await novelsJson(novelsPath.chapterPublish(chapterId), {
            method: "POST",
            jar: authorNovelsJar,
            body: {expectedDraftVersion: dvAfterPub1 + 1, migrationMode: "auto"},
        });
        expect(pub2.status).toBe(201);
        expect((pub2.body as {detachedCount: number}).detachedCount).toBe(1);
        const dvAfterPub2 = (pub2.body as {draftVersion: number}).draftVersion;

        // 段评计数仅剩 p2
        const counts = await novelsJson(novelsPath.chapterParagraphCounts(chapterId));
        expect(counts.status).toBe(200);
        expect((counts.body as {counts: Record<string, number>}).counts[p2Key]).toBe(1);
        expect((counts.body as {counts: Record<string, number>}).counts[p3Key]).toBeUndefined();

        // 历史评论区（?scope=detached）可见 p3 脱钩评论，且可经章评接口回复脱钩段评（I7）
        const detached = await novelsJson(`${novelsPath.chapterComments(chapterId)}?scope=detached`);
        expect(detached.status).toBe(200);
        expect((detached.body as {items: Array<{id: string}>}).items.some((c) => c.id === pc3Id)).toBe(true);
        const replyDetached = await novelsJson(novelsPath.chapterComments(chapterId), {
            method: "POST",
            jar: authorNovelsJar,
            body: {body: "历史段评也能继续讨论", parentId: pc3Id},
        });
        expect(replyDetached.status).toBe(201);

        // 一键回滚到 v1 -> p3 评论自动安全复挂
        const rb = await novelsJson(novelsPath.chapterRollback(chapterId, rev1Id), {
            method: "POST",
            jar: authorNovelsJar,
            body: {expectedDraftVersion: dvAfterPub2},
        });
        expect(rb.status).toBe(201);
        expect((rb.body as {reattachedCount: number}).reattachedCount).toBe(1);
        const countsAfterRb = await novelsJson(novelsPath.chapterParagraphCounts(chapterId));
        expect((countsAfterRb.body as {counts: Record<string, number>}).counts[p3Key]).toBe(3); // 顶层 + reply2 + replyDetached
    });

    it("两步导入（单 txt 拆章 -> 预览 -> 原子提交）与管理员治理下架/恢复 + 不可变审计日志", async () => {
        const created = await novelsJson("/works", {
            method: "POST",
            jar: authorNovelsJar,
            body: {title: "导入与治理测试", aiDisclosure: "ai_assisted", visibility: "public"},
        });
        const workId = (created.body as {id: string}).id;

        // 1. 两步导入：单文件 txt 拆章
        const form = new FormData();
        form.append(
            "files",
            new Blob(["前言一段。\n第一章 霜降\n正文一。\n第二章 立冬\n正文二。"], {type: "text/plain"}),
            "novel.txt",
        );
        const impRes = await novelsFetch(`${NOVELS_API_PREFIX}${novelsPath.workImportsPreview(workId)}`, {
            method: "POST",
            jar: authorNovelsJar,
            body: form,
        });
        expect(impRes.status).toBe(201);
        const imp = impRes.body as {importId: string; items: Array<{id: string; title: string}>};
        expect(imp.items.length).toBe(3);

        // I14 回归：支持调序（将第 2 章排在第 1 章前）且重复提交无幂等键回 409 import_already_committed
        const commitRes = await novelsJson(novelsPath.workImportCommit(workId, imp.importId), {
            method: "POST",
            jar: authorNovelsJar,
            body: {
                expectedTocVersion: 1,
                initialStatus: "published",
                items: [
                    {itemId: imp.items[0]!.id, exclude: true},
                    {itemId: imp.items[2]!.id},
                    {itemId: imp.items[1]!.id},
                ],
            },
        });
        expect(commitRes.status).toBe(201);
        expect((commitRes.body as {createdChapterIds: string[]}).createdChapterIds.length).toBe(2);
        const tocAfterImp = await novelsJson(novelsPath.workToc(workId));
        expect((tocAfterImp.body as {chapters: Array<{title: string}>}).chapters.map((c) => c.title)).toEqual(["第二章 立冬", "第一章 霜降"]);
        const dupCommit = await novelsJson(novelsPath.workImportCommit(workId, imp.importId), {
            method: "POST",
            jar: authorNovelsJar,
            body: {expectedTocVersion: 2, initialStatus: "draft"},
        });
        expect(dupCommit.status).toBe(409);
        expect((dupCommit.body as {error: string}).error).toBe("import_already_committed");
        // 2. 普通读者调管理员接口被 403 拒绝
        const nonAdmin = await novelsJson(novelsPath.adminWorkRemove(workId), {
            method: "POST",
            jar: readerNovelsJar,
            body: {reason: "越权尝试"},
        });
        expect(nonAdmin.status).toBe(403);

        // 3. 管理员对非 removed 作品 restore 拒收 400（I9）；下架 -> 作者不可编辑且旧 unlisted 令牌失效（B3） -> 恢复 -> 写入审计日志
        const prematureRestore = await novelsJson(novelsPath.adminWorkRestore(workId), {
            method: "POST",
            jar: adminNovelsJar,
            body: {},
        });
        expect(prematureRestore.status).toBe(400);

        // 先切到 unlisted 拿到分享链接与票据，验证管理员 remove -> restore 后旧链接与旧票据全部失效（B3）
        const toUnlistedBeforeRemove = await novelsJson(novelsPath.work(workId), {
            method: "PATCH",
            jar: authorNovelsJar,
            body: {visibility: "unlisted"},
        });
        expect(toUnlistedBeforeRemove.status).toBe(200);
        const preRemoveShare = (toUnlistedBeforeRemove.body as {unlistedSharePath: string}).unlistedSharePath;
        const preRemoveJar = cookieJar();
        expect((await novelsFetch(preRemoveShare, {jar: preRemoveJar})).status).toBe(303);
        expect((await novelsJson(novelsPath.work(workId), {jar: preRemoveJar})).status).toBe(200);

        const removeRes = await novelsJson(novelsPath.adminWorkRemove(workId), {
            method: "POST",
            jar: adminNovelsJar,
            body: {reason: "合规审查下架测试"},
        });
        expect(removeRes.status).toBe(200);
        expect((await novelsJson(novelsPath.work(workId))).status).toBe(404);
        expect((await novelsJson(novelsPath.work(workId), {jar: preRemoveJar})).status).toBe(404);

        const authorPatch = await novelsJson(novelsPath.work(workId), {
            method: "PATCH",
            jar: authorNovelsJar,
            body: {visibility: "public"},
        });
        expect(authorPatch.status).toBe(403);

        const restoreRes = await novelsJson(novelsPath.adminWorkRestore(workId), {
            method: "POST",
            jar: adminNovelsJar,
            body: {},
        });
        expect(restoreRes.status).toBe(200);
        // 恢复回 unlisted 后，旧票据与旧链接均已失效（unlisted_token_version 在下架时已递增）
        expect((await novelsJson(novelsPath.work(workId), {jar: preRemoveJar})).status).toBe(404);
        expect((await novelsFetch(preRemoveShare, {jar: cookieJar()})).status).toBe(404);
        // 再切回 public 恢复公开可见
        expect((await novelsJson(novelsPath.work(workId), {method: "PATCH", jar: authorNovelsJar, body: {visibility: "public"}})).status).toBe(200);
        expect((await novelsJson(novelsPath.work(workId))).status).toBe(200);
        const logs = await novelsJson("/admin/audit-logs", {jar: adminNovelsJar});
        expect(logs.status).toBe(200);
        const actions = (logs.body as {items: Array<{action: string; targetId: string}>}).items
            .filter((x) => x.targetId === workId)
            .map((x) => x.action);
        expect(actions).toContain("work.remove");
        expect(actions).toContain("work.restore");
    });

    it("Slice 0 契约：公开 meta、列表 total、作者隐藏评论清单与管理员评论列表", async () => {
        // 1. 公开 meta 免登录返回站群地址
        const meta = await novelsJson(novelsPath.meta());
        expect(meta.status).toBe(200);
        const metaBody = meta.body as {siteUrl: string; accountUrl: string; termsUrl: string; privacyUrl: string; novelsUrl: string};
        expect(metaBody.termsUrl).toBe(`${metaBody.siteUrl}/terms`);
        expect(metaBody.privacyUrl).toBe(`${metaBody.siteUrl}/privacy`);
        expect(metaBody.accountUrl).toBe(`${metaBody.siteUrl}/account`);

        // 2. 公开书库与创作列表返回 total
        const publicList = await novelsJson(novelsPath.works());
        expect(publicList.status).toBe(200);
        const publicBody = publicList.body as {total: number; items: Array<{id: string}>};
        expect(publicBody.total).toBeGreaterThanOrEqual(1);
        const workId = publicBody.items[0]!.id;

        const studioList = await novelsJson(novelsPath.studioWorks(), {jar: authorNovelsJar});
        expect(studioList.status).toBe(200);
        expect((studioList.body as {total: number}).total).toBeGreaterThanOrEqual(1);

        // 3. 读者发一条作品评 -> 作者隐藏 -> 在 hidden-comments 可见 -> 取消隐藏后消失且评论恢复
        const posted = await novelsJson(novelsPath.workComments(workId), {
            method: "POST",
            jar: readerNovelsJar,
            body: {body: "用于验证作者隐藏清单与管理员评论列表"},
        });
        expect(posted.status).toBe(201);
        const commentId = (posted.body as {comment: {id: string}}).comment.id;

        const commentsList = await novelsJson(novelsPath.workComments(workId));
        expect(commentsList.status).toBe(200);
        expect((commentsList.body as {total: number}).total).toBeGreaterThanOrEqual(1);

        expect((await novelsJson(novelsPath.commentHide(commentId), {method: "POST", jar: authorNovelsJar})).status).toBe(204);
        const hiddenList = await novelsJson(novelsPath.studioWorkHiddenComments(workId), {jar: authorNovelsJar});
        expect(hiddenList.status).toBe(200);
        const hiddenBody = hiddenList.body as {items: Array<{id: string; body: string}>; total: number};
        expect(hiddenBody.total).toBe(1);
        expect(hiddenBody.items[0]?.id).toBe(commentId);
        expect(hiddenBody.items[0]?.body).toContain("作者隐藏清单");

        // 非作者禁止查看隐藏清单
        expect((await novelsJson(novelsPath.studioWorkHiddenComments(workId), {jar: readerNovelsJar})).status).toBe(403);

        // 取消隐藏
        expect((await novelsJson(novelsPath.commentHide(commentId), {method: "DELETE", jar: authorNovelsJar})).status).toBe(204);
        const hiddenAfter = await novelsJson(novelsPath.studioWorkHiddenComments(workId), {jar: authorNovelsJar});
        expect((hiddenAfter.body as {total: number}).total).toBe(0);

        // 4. 管理员评论列表支持筛选、下架与恢复
        expect(
            (
                await novelsJson(novelsPath.adminCommentRemove(commentId), {
                    method: "POST",
                    jar: adminNovelsJar,
                    body: {reason: "管理员评论列表验证"},
                })
            ).status,
        ).toBe(204);
        const adminRemoved = await novelsJson(`${novelsPath.adminComments()}?status=removed&workId=${encodeURIComponent(workId)}`, {
            jar: adminNovelsJar,
        });
        expect(adminRemoved.status).toBe(200);
        const adminRemovedBody = adminRemoved.body as {items: Array<{id: string; adminRemoved: boolean; adminRemoveReason: string | null}>; total: number};
        expect(adminRemovedBody.total).toBeGreaterThanOrEqual(1);
        expect(adminRemovedBody.items.some((c) => c.id === commentId && c.adminRemoved && c.adminRemoveReason === "管理员评论列表验证")).toBe(true);

        expect((await novelsJson(novelsPath.adminCommentRestore(commentId), {method: "POST", jar: adminNovelsJar})).status).toBe(204);
    });

    it("登出清理 BFF 会话并撤销一方 grant，封禁账号即时在下次复核失效", async () => {
        const logout = await novelsFetch(`${NOVELS_AUTH_PREFIX}/logout`, {
            method: "POST",
            jar: readerNovelsJar,
        });
        expect(logout.status).toBe(204);
        const meAfterLogout = await novelsJson("/me", {jar: readerNovelsJar});
        expect(meAfterLogout.status).toBe(401);

        // 重新登录
        readerNovelsJar = await loginToNovelsViaOidc(readerAccountJar, "/");
        expect((await novelsJson("/me", {jar: readerNovelsJar})).status).toBe(200);
        // 账号中心封禁 reader 后，拨快时钟超过 60s TTL，小说站写请求立拒 403 account_banned
        const ban = await identityRequest(site.url, identityPath.adminUserAction(readerUserId, "ban"), {
            method: "POST",
            jar: adminAccountJar,
            from: nextIp(),
        });
        expect(ban.status).toBe(200);

        await site.advanceClock(65_000);
        const blocked = await novelsJson("/works", {
            method: "POST",
            jar: readerNovelsJar,
            body: {title: "封禁后尝试新建", aiDisclosure: "human"},
        });
        expect(blocked.status).toBe(403);
        expect((blocked.body as {error: string}).error).toBe("account_banned");
    });

    it("gpt-6.2-sol 回归：首次并行双标签登录、未授权 SEO 404、公开封面/SEO no-cache 及单章导入 Schema", async () => {
        // 1. 两个无 Cookie 标签页并发访问 /auth/login，两个 Set-Cookie 都落到同一浏览器后分别完成回调（#5）
        const freshJar = cookieJar();
        const [login1, login2] = await Promise.all([
            novelsFetch(`${NOVELS_AUTH_PREFIX}/login?next=/studio`, {jar: freshJar, from: nextIp()}),
            novelsFetch(`${NOVELS_AUTH_PREFIX}/login?next=/`, {jar: freshJar, from: nextIp()}),
        ]);
        expect(login1.status).toBe(302);
        expect(login2.status).toBe(302);
        for (const loginRes of [login1, login2]) {
            const authorizeUrl = loginRes.headers.get("location")!;
            const first = await step(site.url, authorAccountJar, authorizeUrl, client);
            expect(first.kind).toBe("redirect-back");
            const cbUrl = first.location;
            const cbRes = await novelsFetch(`${cbUrl.pathname}${cbUrl.search}`, {jar: freshJar, from: nextIp()});
            expect(cbRes.status).toBe(303);
        }
        expect((await novelsJson("/me", {jar: freshJar})).status).toBe(200);

        // 2. 未授权/不存在 SEO HTML 路由返 404，公开作品 SEO 返 no-cache + ETag（#10/#11）
        const missingSeo = await novelsFetch(`/novels/w_does_not_exist`);
        expect(missingSeo.status).toBe(404);
        expect(missingSeo.headers.get("x-robots-tag")).toBe("noindex, nofollow");

        const createdWork = await novelsJson("/works", {
            method: "POST",
            jar: authorNovelsJar,
            body: {title: "SEO缓存与404测试书", aiDisclosure: "human"},
        });
        expect(createdWork.status).toBe(201);
        const wId = (createdWork.body as {id: string}).id;
        expect((await novelsFetch(`/novels/${wId}`)).status).toBe(404);

        // 3. 导入预览单章响应严格符合 ImportItemContentResponse Schema（#4）
        const fd = new FormData();
        fd.append("file", new File(["第一章 开端\n\n正文内容足够作为测试段落。\n"], "book.txt", {type: "text/plain"}));
        const previewRes = await novelsFetch(`${NOVELS_API_PREFIX}/works/${wId}/imports/preview`, {
            method: "POST",
            jar: authorNovelsJar,
            body: fd,
        });
        expect(previewRes.status).toBe(201);
        const previewBody = previewRes.body as {importId: string; items: Array<{id: string}>};
        const itemRes = await novelsJson(`/works/${wId}/imports/${previewBody.importId}/items/${previewBody.items[0]!.id}`, {
            jar: authorNovelsJar,
        });
        expect(itemRes.status).toBe(200);
        expect(Value.Check(ImportItemContentResponse, itemRes.body)).toBe(true);
        await novelsJson(`/works/${wId}/imports/${previewBody.importId}`, {method: "DELETE", jar: authorNovelsJar});

        // 4. 公开作品 SEO 与封面均返 public, no-cache + ETag，且条件请求返 304（#10）
        expect((await novelsJson(`/works/${wId}`, {method: "PATCH", jar: authorNovelsJar, body: {visibility: "public"}})).status).toBe(200);
        const coverPut = await novelsFetch(`${NOVELS_API_PREFIX}/works/${wId}/cover`, {
            method: "PUT",
            jar: authorNovelsJar,
            headers: {"Content-Type": "image/png"},
            body: makeMinimalPng(320, 480),
        });
        expect(coverPut.status).toBe(200);
        const coverGet = await novelsFetch(`${NOVELS_API_PREFIX}/works/${wId}/cover`);
        expect(coverGet.status).toBe(200);
        expect(coverGet.headers.get("cache-control")).toBe("public, no-cache");

        const pubSeo = await novelsFetch(`/novels/${wId}`);
        expect(pubSeo.status).toBe(200);
        expect(pubSeo.headers.get("cache-control")).toBe("public, no-cache");
        const etag = pubSeo.headers.get("etag");
        expect(etag).toBeTruthy();
        const notMod = await novelsFetch(`/novels/${wId}`, {headers: {"If-None-Match": etag!}});
        expect(notMod.status).toBe(304);

        // 5. 软删作品后封面访问立即 404，且 SEO 返回 404（#11/#16）
        expect((await novelsJson(`/works/${wId}`, {method: "DELETE", jar: authorNovelsJar})).status).toBe(204);
        expect((await novelsFetch(`${NOVELS_API_PREFIX}/works/${wId}/cover`)).status).toBe(404);
        expect((await novelsFetch(`/novels/${wId}`)).status).toBe(404);
    });

    /** 新注册一个作者并登录小说站：显示名与用户名不同，用来区分“按显示名搜”与“按用户名搜”。 */
    async function registerDistinctAuthor(username: string, displayName: string): Promise<CookieJar> {
        return (await registerNovelsUser(username, displayName)).jar;
    }

    /** 新注册一个账号并登录小说站；返回小说站的 Cookie 罐、账号站的 Cookie 罐（重新登录用）与账号 id。 */
    async function registerNovelsUser(
        username: string,
        displayName: string,
    ): Promise<{readonly jar: CookieJar; readonly accountJar: CookieJar; readonly userId: number}> {
        const codeRes = await identityRequest(site.url, IDENTITY_PATHS.adminRegistrationCodes, {
            method: "POST",
            jar: adminAccountJar,
            from: nextIp(),
            body: {note: `novels-contract-${username}`, maxUses: 1},
        });
        expect(codeRes.status).toBe(200);
        const account = await registerNormalUser((codeRes.body as RegistrationCodeItem).code, username, `${username}@novels.test`, displayName);
        return {jar: await loginToNovelsViaOidc(account.jar, "/studio"), accountJar: account.jar, userId: account.userId};
    }

    async function createWorkAs(jar: CookieJar, body: Record<string, unknown>): Promise<string> {
        const res = await novelsJson("/works", {method: "POST", jar, body: {aiDisclosure: "human", ...body}});
        expect(res.status).toBe(201);
        return (res.body as {id: string}).id;
    }

    /** 建一章；`published` 为真时顺手发布。返回章 id。 */
    async function createChapterAs(jar: CookieJar, workId: string, title: string, options: {published: boolean; volumeId?: string}): Promise<string> {
        const created = await novelsJson(novelsPath.workChapters(workId), {
            method: "POST",
            jar,
            body: {title, contentMd: `${title}的正文，足够作为一个段落。`, ...(options.volumeId === undefined ? {} : {volumeId: options.volumeId})},
        });
        expect(created.status).toBe(201);
        const chapterId = (created.body as {chapterId: string}).chapterId;
        if (options.published) {
            const pub = await novelsJson(novelsPath.chapterPublish(chapterId), {method: "POST", jar, body: {expectedDraftVersion: 1}});
            expect(pub.status).toBe(201);
        }
        return chapterId;
    }

    async function tocVersionOf(jar: CookieJar, workId: string): Promise<number> {
        const toc = await novelsJson(`${novelsPath.workToc(workId)}?includeDrafts=1`, {jar});
        expect(toc.status).toBe(200);
        return (toc.body as {tocVersion: number}).tocVersion;
    }

    it("公开书库搜索只匹配卡面可见字段：标题、简介、作者显示名命中，副标题与作者用户名不命中", async () => {
        const jar = await registerDistinctAuthor("quillsmith", "雪夜执笔人");
        const workId = await createWorkAs(jar, {
            title: "Card Field 搜索卡面作品",
            subtitle: "隐藏副标题砚池",
            synopsis: "简介里有独特词汇墨痕。",
            visibility: "public",
        });
        const search = async (q: string): Promise<string[]> => {
            const res = await novelsJson(`${novelsPath.works()}?q=${encodeURIComponent(q)}`);
            expect(res.status).toBe(200);
            return (res.body as {items: Array<{id: string}>}).items.map((item) => item.id);
        };

        expect(await search("搜索卡面")).toContain(workId);
        // 大小写不敏感的“包含”语义保持不变
        expect(await search("CARD field")).toContain(workId);
        expect(await search("墨痕")).toContain(workId);
        expect(await search("雪夜执笔")).toContain(workId);

        // 副标题与作者用户名卡面不显示，不再命中
        expect(await search("砚池")).not.toContain(workId);
        expect(await search("quillsmith")).not.toContain(workId);
        expect(await search("QUILLSMITH")).not.toContain(workId);
    });

    it("继续阅读批量水合：游客可调用，保持请求顺序，丢弃不可见项，章序号按分卷顺序与目录一致", async () => {
        const jar = await registerDistinctAuthor("resumewriter", "续读作者");

        // 作品 A：无卷章在最前；两卷建好后把后建的卷排到前面，章序号必须跟着阅读顺序走；一个草稿章不计入
        const workA = await createWorkAs(jar, {title: "续读作品甲", visibility: "public", themeColor: "#aabbcc"});
        expect(
            (
                await novelsFetch(`${NOVELS_API_PREFIX}${novelsPath.workCover(workA)}`, {
                    method: "PUT",
                    jar,
                    headers: {"Content-Type": "image/png"},
                    body: makeMinimalPng(320, 480),
                })
            ).status,
        ).toBe(200);
        const volumeIds: string[] = [];
        for (const title of ["上卷", "下卷"]) {
            const res = await novelsJson(novelsPath.workVolumes(workA), {
                method: "POST",
                jar,
                body: {title, expectedTocVersion: await tocVersionOf(jar, workA)},
            });
            expect(res.status).toBe(201);
            volumeIds.push((res.body as {volume: {id: string}}).volume.id);
        }
        const loose = await createChapterAs(jar, workA, "序章", {published: true});
        const inUpper = await createChapterAs(jar, workA, "上卷第一章", {published: true, volumeId: volumeIds[0]});
        const inLower = await createChapterAs(jar, workA, "下卷第一章", {published: true, volumeId: volumeIds[1]});
        const draftOnly = await createChapterAs(jar, workA, "未发布草稿章", {published: false});
        expect(
            (
                await novelsJson(novelsPath.workVolumesOrder(workA), {
                    method: "PUT",
                    jar,
                    body: {expectedTocVersion: await tocVersionOf(jar, workA), volumeIds: [volumeIds[1], volumeIds[0]]},
                })
            ).status,
        ).toBe(200);

        // 作品 B：无封面无主题色的普通公开作品
        const workB = await createWorkAs(jar, {title: "续读作品乙", visibility: "public"});
        const chapterB = await createChapterAs(jar, workB, "乙的第一章", {published: true});

        // 作品 C、D、E：非公开、已下架、已删除，各有一个已发布章
        const workDraft = await createWorkAs(jar, {title: "续读草稿作品", visibility: "public"});
        const chapterDraftWork = await createChapterAs(jar, workDraft, "草稿作品章", {published: true});
        expect((await novelsJson(novelsPath.work(workDraft), {method: "PATCH", jar, body: {visibility: "draft"}})).status).toBe(200);
        const workRemoved = await createWorkAs(jar, {title: "续读下架作品", visibility: "public"});
        const chapterRemovedWork = await createChapterAs(jar, workRemoved, "下架作品章", {published: true});
        expect(
            (await novelsJson(novelsPath.adminWorkRemove(workRemoved), {method: "POST", jar: adminNovelsJar, body: {reason: "继续阅读合同测试"}})).status,
        ).toBe(200);
        const workDeleted = await createWorkAs(jar, {title: "续读已删作品", visibility: "public"});
        const chapterDeletedWork = await createChapterAs(jar, workDeleted, "已删作品章", {published: true});
        expect((await novelsJson(novelsPath.work(workDeleted), {method: "DELETE", jar})).status).toBe(204);

        // 作品 F：章属于别的作品，或未发布，都要丢弃
        const workF = await createWorkAs(jar, {title: "续读作品丙", visibility: "public"});
        await createChapterAs(jar, workF, "丙的第一章", {published: true});

        const resume = (items: Array<{workId: string; chapterId: string}>, from?: string) =>
            novelsJson(novelsPath.worksResume(), {method: "POST", body: {items}, from});

        // 游客调用：请求顺序为 B、A；缺失项被丢弃；A 的章序号（下卷在前）是 2，已发布章共 3
        const res = await resume([
            {workId: workB, chapterId: chapterB},
            {workId: workDraft, chapterId: chapterDraftWork},
            {workId: workA, chapterId: inLower},
            {workId: workRemoved, chapterId: chapterRemovedWork},
            {workId: workDeleted, chapterId: chapterDeletedWork},
            {workId: "w_not_exist", chapterId: "c_not_exist"},
        ]);
        expect(res.status).toBe(200);
        expect(res.headers.get("cache-control")).toBe("private, no-store");
        expect(res.body).toEqual({
            items: [
                {
                    workId: workB,
                    title: "续读作品乙",
                    authorName: "续读作者",
                    themeColor: null,
                    hasCover: false,
                    coverUrl: null,
                    chapterId: chapterB,
                    chapterTitle: "乙的第一章",
                    chapterIndex: 1,
                    publishedChapterCount: 1,
                },
                {
                    workId: workA,
                    title: "续读作品甲",
                    authorName: "续读作者",
                    themeColor: "#aabbcc",
                    hasCover: true,
                    coverUrl: `${NOVELS_API_PREFIX}${novelsPath.workCover(workA)}`,
                    chapterId: inLower,
                    chapterTitle: "下卷第一章",
                    chapterIndex: 2,
                    publishedChapterCount: 3,
                },
            ],
        });

        // 章序号与目录接口的阅读顺序一致：无卷章、下卷（已排到前面）、上卷
        const toc = await novelsJson(novelsPath.workToc(workA));
        const publishedOrder = (toc.body as {volumes: Array<{id: string}>; chapters: Array<{id: string; volumeId: string | null}>}).chapters.map((ch) => ch.id);
        expect(publishedOrder).toEqual([loose, inLower, inUpper]);
        const indices: number[] = [];
        for (const chapterId of publishedOrder) {
            const one = await resume([{workId: workA, chapterId}]);
            indices.push((one.body as {items: Array<{chapterIndex: number}>}).items[0]!.chapterIndex);
        }
        expect(indices).toEqual([1, 2, 3]);

        // 章不属于该作品、章未发布：整项丢弃；同一作品重复时只取第一项
        const mismatched = await resume([{workId: workF, chapterId: loose}]);
        expect(mismatched.body).toEqual({items: []});
        const unpublished = await resume([{workId: workA, chapterId: draftOnly}]);
        expect(unpublished.body).toEqual({items: []});
        const duplicated = await resume([
            {workId: workA, chapterId: draftOnly},
            {workId: workA, chapterId: inUpper},
        ]);
        expect(duplicated.body).toEqual({items: []});
        const firstWins = await resume([
            {workId: workA, chapterId: inUpper},
            {workId: workA, chapterId: loose},
        ]);
        const firstWinsItems = (firstWins.body as {items: Array<{chapterId: string; chapterIndex: number}>}).items;
        expect(firstWinsItems.map((item) => [item.chapterId, item.chapterIndex])).toEqual([[inUpper, 3]]);

        // 空数组返回空数组；恰好 20 项可以，超过上限与形状不对按 bad_request 拒绝
        expect((await resume([])).body).toEqual({items: []});
        const tooMany = Array.from({length: 21}, (_, i) => ({workId: `w_${String(i)}`, chapterId: `c_${String(i)}`}));
        expect((await resume(tooMany)).status).toBe(400);
        const atLimit = Array.from({length: 20}, (_, i) => ({workId: `w_${String(i)}`, chapterId: `c_${String(i)}`}));
        expect((await resume(atLimit)).status).toBe(200);
        expect((await novelsJson(novelsPath.worksResume(), {method: "POST", body: {items: [{workId: workA}]}})).status).toBe(400);
        expect((await novelsJson(novelsPath.worksResume(), {method: "POST", body: {items: [], extra: 1}})).status).toBe(400);
    });

    /** 作者资料、作者主页、书架与我的评论的用例共用的小工具（w00062 t04）。 */
    async function patchAuthorProfile(jar: CookieJar | undefined, body: unknown): Promise<NovelsResponse> {
        return novelsJson(novelsPath.meAuthorProfile(), {method: "PATCH", jar, body});
    }

    async function authorProfileOf(jar: CookieJar): Promise<{penName: string | null; bio: string}> {
        const res = await novelsJson(novelsPath.me(), {jar});
        expect(res.status).toBe(200);
        expect(Value.Check(MeResponse, res.body)).toBe(true);
        return (res.body as MeResponse).author;
    }

    /** 按完成顺序之外的并发度执行：一次最多 `size` 个，用来在建几百部作品时不把进程压垮。 */
    async function inBatches<T>(items: readonly T[], size: number, run: (item: T, index: number) => Promise<void>): Promise<void> {
        for (let start = 0; start < items.length; start += size) {
            await Promise.all(items.slice(start, start + size).map((item, offset) => run(item, start + offset)));
        }
    }

    it("作者笔名与简介：设置、清除、只改一项、重新登录不被覆盖；笔名进作品卡片、搜索与续读，评论署名仍是账号显示名", async () => {
        const user = await registerNovelsUser("penwriter", "账号显示名甲");
        const jar = user.jar;

        // 没设过：笔名 null、简介空串；写接口要登录
        expect(await authorProfileOf(jar)).toEqual({penName: null, bio: ""});
        expect((await patchAuthorProfile(undefined, {penName: "游客笔名"})).status).toBe(401);

        const workId = await createWorkAs(jar, {title: "笔名测试作品", visibility: "public"});
        const chapterId = await createChapterAs(jar, workId, "笔名章", {published: true});
        const posted = await novelsJson(novelsPath.workComments(workId), {method: "POST", jar, from: nextIp(), body: {body: "作者自己留的书评"}});
        expect(posted.status).toBe(201);
        const authorOf = async (): Promise<{id: number; username: string; displayName: string}> =>
            ((await novelsJson(novelsPath.work(workId))).body as {author: {id: number; username: string; displayName: string}}).author;
        expect(await authorOf()).toEqual({id: user.userId, username: "penwriter", displayName: "账号显示名甲"});

        // 设笔名与简介：去首尾空白，简介里的 CRLF 统一成 LF，响应是设完之后的整份资料
        const set = await patchAuthorProfile(jar, {penName: "  雪夜笔名  ", bio: "  第一行\r\n第二行  "});
        expect(set.status).toBe(200);
        expect(set.headers.get("cache-control")).toBe("private, no-store");
        expect(Value.Check(AuthorProfileResponse, set.body)).toBe(true);
        expect(set.body).toEqual({penName: "雪夜笔名", bio: "第一行\n第二行"});
        expect(await authorProfileOf(jar)).toEqual({penName: "雪夜笔名", bio: "第一行\n第二行"});

        // 作品详情、列表、搜索、批量续读都用笔名；用户名不变；账号显示名不再命中搜索
        expect(await authorOf()).toEqual({id: user.userId, username: "penwriter", displayName: "雪夜笔名"});
        const listed = await novelsJson(`${novelsPath.works()}?author=penwriter`);
        expect((listed.body as {items: Array<{author: {displayName: string}}>}).items.map((w) => w.author.displayName)).toEqual(["雪夜笔名"]);
        const search = async (q: string): Promise<string[]> =>
            ((await novelsJson(`${novelsPath.works()}?q=${encodeURIComponent(q)}`)).body as {items: Array<{id: string}>}).items.map((w) => w.id);
        expect(await search("雪夜笔名")).toContain(workId);
        expect(await search("账号显示名甲")).not.toContain(workId);
        const resume = await novelsJson(novelsPath.worksResume(), {method: "POST", body: {items: [{workId, chapterId}]}});
        expect((resume.body as {items: Array<{authorName: string}>}).items.map((i) => i.authorName)).toEqual(["雪夜笔名"]);
        // 管理页的作品列表显示笔名，但管理员仍能按账号显示名搜到
        const adminByAccountName = await novelsJson(`${novelsPath.adminWorks()}?q=${encodeURIComponent("账号显示名甲")}`, {jar: adminNovelsJar});
        expect((adminByAccountName.body as {items: Array<{work: {id: string; author: {displayName: string}}}>}).items.map((i) => [i.work.id, i.work.author.displayName])).toEqual([
            [workId, "雪夜笔名"],
        ]);

        // 评论署名不走笔名：新发的评论与已有的评论都是账号显示名
        const another = await novelsJson(novelsPath.workComments(workId), {method: "POST", jar, from: nextIp(), body: {body: "设了笔名之后的书评"}});
        expect(another.status).toBe(201);
        expect((another.body as {comment: {author: {displayName: string}}}).comment.author.displayName).toBe("账号显示名甲");
        const threads = await novelsJson(novelsPath.workComments(workId));
        const names = (threads.body as {items: Array<{author: {displayName: string} | null}>}).items.map((t) => t.author?.displayName);
        expect(names).toEqual(["账号显示名甲", "账号显示名甲"]);

        // 只带一个字段时另一个不变；空对象不改任何东西
        expect((await patchAuthorProfile(jar, {bio: "新的简介"})).body).toEqual({penName: "雪夜笔名", bio: "新的简介"});
        expect((await patchAuthorProfile(jar, {penName: "另一个笔名"})).body).toEqual({penName: "另一个笔名", bio: "新的简介"});
        expect((await patchAuthorProfile(jar, {})).body).toEqual({penName: "另一个笔名", bio: "新的简介"});

        // 重新登录（账号投影随登录刷新）不覆盖笔名与简介
        const relogin = await loginToNovelsViaOidc(user.accountJar, "/");
        expect(await authorProfileOf(relogin)).toEqual({penName: "另一个笔名", bio: "新的简介"});

        // 清掉笔名：null 与全空白都算清掉，回到账号显示名；简介不受影响
        expect((await patchAuthorProfile(jar, {penName: null})).body).toEqual({penName: null, bio: "新的简介"});
        expect(await authorOf()).toEqual({id: user.userId, username: "penwriter", displayName: "账号显示名甲"});
        expect((await patchAuthorProfile(jar, {penName: "又设一个"})).status).toBe(200);
        expect((await patchAuthorProfile(jar, {penName: "   "})).body).toEqual({penName: null, bio: "新的简介"});
        expect((await patchAuthorProfile(jar, {bio: "   "})).body).toEqual({penName: null, bio: ""});
    });

    it("笔名与简介的校验：码点上限、控制字符、多余字段，失败时资料不变", async () => {
        const user = await registerNovelsUser("penlimits", "校验用户");
        const jar = user.jar;
        expect((await patchAuthorProfile(jar, {penName: "原笔名", bio: "原简介"})).status).toBe(200);
        const intact = async (): Promise<void> => expect(await authorProfileOf(jar)).toEqual({penName: "原笔名", bio: "原简介"});
        const rejected = async (body: unknown): Promise<void> => {
            const res = await patchAuthorProfile(jar, body);
            expect(res.status).toBe(400);
            expect((res.body as {error: string}).error).toBe("bad_request");
            await intact();
        };
        const astral = String.fromCodePoint(0x20bb7);
        const control = String.fromCharCode(7);
        const lineSeparator = String.fromCharCode(0x2028);
        const bidiOverride = String.fromCharCode(0x202e);

        // 笔名按码点计：24 个可以（含每个占两个 UTF-16 单元的字），25 个不行
        expect(NOVELS_LIMITS.penNameMax).toBe(24);
        await rejected({penName: "笔".repeat(25)});
        await rejected({penName: astral.repeat(25)});
        expect((await patchAuthorProfile(jar, {penName: astral.repeat(24)})).body).toEqual({penName: astral.repeat(24), bio: "原简介"});
        expect((await patchAuthorProfile(jar, {penName: "笔".repeat(24)})).status).toBe(200);
        expect((await patchAuthorProfile(jar, {penName: "原笔名"})).status).toBe(200);

        // 笔名里不许换行、制表、其它控制字符、行分隔符与双向控制符
        for (const bad of ["甲\n乙", "甲\r乙", "甲\t乙", `甲${control}乙`, `甲${lineSeparator}乙`, `甲${bidiOverride}乙`]) {
            await rejected({penName: bad});
        }

        // 简介至多 160 码点，换行也算一个；允许换行，不许其它控制字符
        expect(NOVELS_LIMITS.authorBioMax).toBe(160);
        await rejected({bio: "简".repeat(161)});
        await rejected({bio: `${"简".repeat(159)}\n甲`});
        expect((await patchAuthorProfile(jar, {bio: astral.repeat(160)})).status).toBe(200);
        expect((await patchAuthorProfile(jar, {bio: `${"简".repeat(79)}\n${"简".repeat(80)}`})).status).toBe(200);
        expect((await patchAuthorProfile(jar, {bio: "第一段\n\n第二段"})).body).toEqual({penName: "原笔名", bio: "第一段\n\n第二段"});
        expect((await patchAuthorProfile(jar, {bio: "原简介"})).status).toBe(200);
        for (const bad of ["甲\t乙", `甲${control}乙`, `甲${bidiOverride}乙`, `甲${lineSeparator}乙`]) {
            await rejected({bio: bad});
        }

        // 形状不对：多余字段、类型不对；一个字段不合法时另一个字段也不改
        await rejected({nickname: "多余字段"});
        await rejected({penName: 5});
        await rejected({bio: null});
        await rejected({penName: "新笔名", bio: "简".repeat(161)});
    });

    it("作者主页与作品列表的作者过滤：统计口径、用户名大小写、没有公开作品与用户名不存在无法区分", async () => {
        const writer = await registerNovelsUser("pagewriter", "主页作者");
        const draftOnly = await registerNovelsUser("draftonly", "只有草稿");
        await registerNovelsUser("nowork", "没有作品");
        const jar = writer.jar;

        // 两部公开作品（各一章）、一部草稿、一部公开后删除的作品：后两者不进统计
        const workA = await createWorkAs(jar, {title: "主页作品甲", visibility: "public"});
        await createChapterAs(jar, workA, "甲的章", {published: true});
        await site.advanceClock(2_000);
        const workB = await createWorkAs(jar, {title: "主页作品乙", visibility: "public"});
        await createChapterAs(jar, workB, "乙的第一章", {published: true});
        await createChapterAs(jar, workB, "乙的第二章", {published: true});
        const workDraft = await createWorkAs(jar, {title: "主页草稿作品", visibility: "draft"});
        await createChapterAs(jar, workDraft, "草稿章", {published: true});
        const workDeleted = await createWorkAs(jar, {title: "主页已删作品", visibility: "public"});
        await createChapterAs(jar, workDeleted, "已删章", {published: true});
        expect((await novelsJson(novelsPath.work(workDeleted), {method: "DELETE", jar})).status).toBe(204);
        await createWorkAs(draftOnly.jar, {title: "只有草稿的作品", visibility: "draft"});

        const page = async (username: string): Promise<NovelsResponse> => novelsJson(novelsPath.author(username));

        // 统计与作品列表同一口径：公开且未删的作品数、字数之和、最近一次章节发布时间
        const listed = await novelsJson(`${novelsPath.works()}?author=pagewriter`);
        expect(listed.status).toBe(200);
        const items = (listed.body as {items: Array<{id: string; wordCount: number; lastChapterPublishedAt: string | null}>}).items;
        expect(items.map((w) => w.id).sort()).toEqual([workA, workB].sort());
        const words = items.reduce((sum, w) => sum + w.wordCount, 0);
        expect(words).toBeGreaterThan(0);
        const latest = items.map((w) => w.lastChapterPublishedAt!).sort().at(-1)!;
        const res = await page("pagewriter");
        expect(res.status).toBe(200);
        expect(res.headers.get("cache-control")).toBe("no-store");
        expect(Value.Check(AuthorPageResponse, res.body)).toBe(true);
        expect(res.body).toEqual({username: "pagewriter", name: "主页作者", bio: "", workCount: 2, wordCount: words, lastUpdatedAt: latest});

        // 用户名按小写精确匹配，大写输入也能找到；不是前缀或包含匹配
        expect((await page("PageWriter")).body).toEqual(res.body);
        expect((await page("pagewrite")).status).toBe(404);

        // 设了笔名与简介后主页显示它们，用户名仍是账号用户名
        expect((await patchAuthorProfile(jar, {penName: "主页笔名", bio: "写点东西"})).status).toBe(200);
        expect((await page("pagewriter")).body).toEqual({
            username: "pagewriter",
            name: "主页笔名",
            bio: "写点东西",
            workCount: 2,
            wordCount: words,
            lastUpdatedAt: latest,
        });

        // 用户名不存在、用户存在但只有草稿、用户存在但一部作品都没有：状态、响应体与头完全一致
        const missing = await page("nobodyatall");
        expect(missing.status).toBe(404);
        expect((missing.body as {error: string}).error).toBe("not_found");
        for (const username of ["draftonly", "nowork"]) {
            const same = await page(username);
            expect(same.status).toBe(missing.status);
            expect(same.text).toBe(missing.text);
            expect(same.headers.get("cache-control")).toBe(missing.headers.get("cache-control"));
            expect(same.headers.get("content-type")).toBe(missing.headers.get("content-type"));
        }
        // 草稿作品公开后，同一个用户名从 404 变成 200
        const draftId = ((await novelsJson(`${novelsPath.studioWorks()}`, {jar: draftOnly.jar})).body as {items: Array<{id: string}>}).items[0]!.id;
        expect((await novelsJson(novelsPath.work(draftId), {method: "PATCH", jar: draftOnly.jar, body: {visibility: "public"}})).status).toBe(200);
        const nowPublic = await page("draftonly");
        expect(nowPublic.status).toBe(200);
        expect((nowPublic.body as {workCount: number; wordCount: number; lastUpdatedAt: string | null}).workCount).toBe(1);
        expect((nowPublic.body as {lastUpdatedAt: string | null}).lastUpdatedAt).toBeNull();

        // 作品列表按作者过滤：沿用分页，大小写不敏感，未知用户名与没有公开作品的用户都是空列表而不是错误
        expect(((await novelsJson(`${novelsPath.works()}?author=PAGEWRITER`)).body as {items: unknown[]}).items).toHaveLength(2);
        const firstPage = await novelsJson(`${novelsPath.works()}?author=pagewriter&limit=1`);
        const first = firstPage.body as {items: Array<{id: string}>; total: number; nextCursor: string | null};
        expect(first.total).toBe(2);
        expect(first.nextCursor).not.toBeNull();
        const secondPage = await novelsJson(`${novelsPath.works()}?author=pagewriter&limit=1&cursor=${encodeURIComponent(first.nextCursor!)}`);
        const second = secondPage.body as {items: Array<{id: string}>; nextCursor: string | null};
        expect([first.items[0]!.id, second.items[0]!.id].sort()).toEqual([workA, workB].sort());
        expect(second.nextCursor).toBeNull();
        expect(((await novelsJson(`${novelsPath.works()}?author=pagewriter&q=${encodeURIComponent("没有这个词")}`)).body as {items: unknown[]}).items).toEqual([]);
        for (const username of ["nobodyatall", "nowork"]) {
            const empty = await novelsJson(`${novelsPath.works()}?author=${username}`);
            expect(empty.status).toBe(200);
            expect(empty.body).toEqual({items: [], total: 0, nextCursor: null});
        }

        // 公开作品都没了，主页也跟着回到“不存在”
        for (const id of [workA, workB]) expect((await novelsJson(novelsPath.work(id), {method: "DELETE", jar})).status).toBe(204);
        const gone = await page("pagewriter");
        expect(gone.status).toBe(404);
        expect(gone.text).toBe(missing.text);
    });

    it("书架：加入、重复加入、移出、倒序与分页、不可见作品被隐藏但条目保留", async () => {
        const writer = await registerNovelsUser("shelfwriter", "书架作者");
        const reader = await registerNovelsUser("shelfreader", "书架读者");
        const other = await registerNovelsUser("shelfother", "另一位读者");
        expect((await patchAuthorProfile(writer.jar, {penName: "架上笔名"})).status).toBe(200);
        const makeWork = async (title: string, visibility = "public"): Promise<string> => {
            const id = await createWorkAs(writer.jar, {title, visibility});
            await createChapterAs(writer.jar, id, `${title}的章`, {published: true});
            return id;
        };
        const [w1, w2, w3] = [await makeWork("书架作品一"), await makeWork("书架作品二"), await makeWork("书架作品三")];
        const jar = reader.jar;
        const list = async (query = ""): Promise<{items: Array<{workId: string; addedAt: string}>; total: number; nextCursor: string | null}> => {
            const res = await novelsJson(`${novelsPath.meBookshelf()}${query}`, {jar});
            expect(res.status).toBe(200);
            expect(res.headers.get("cache-control")).toBe("private, no-store");
            expect(Value.Check(BookshelfListResponse, res.body)).toBe(true);
            return res.body as {items: Array<{workId: string; addedAt: string}>; total: number; nextCursor: string | null};
        };
        const ids = async (): Promise<string[]> => (await list()).items.map((i) => i.workId);
        const put = (id: string): Promise<NovelsResponse> => novelsJson(novelsPath.meBookshelfItem(id), {method: "PUT", jar});
        const del = (id: string): Promise<NovelsResponse> => novelsJson(novelsPath.meBookshelfItem(id), {method: "DELETE", jar});
        const inShelf = async (id: string): Promise<boolean> => {
            const res = await novelsJson(novelsPath.meBookshelfItem(id), {jar});
            expect(res.status).toBe(200);
            expect(Value.Check(BookshelfStateResponse, res.body)).toBe(true);
            return (res.body as {inBookshelf: boolean}).inBookshelf;
        };
        const setVisibility = async (id: string, visibility: string): Promise<void> => {
            expect((await novelsJson(novelsPath.work(id), {method: "PATCH", jar: writer.jar, body: {visibility}})).status).toBe(200);
        };

        // 要登录；空书架
        expect((await novelsJson(novelsPath.meBookshelf())).status).toBe(401);
        expect((await novelsJson(novelsPath.meBookshelfItem(w1))).status).toBe(401);
        expect((await novelsJson(novelsPath.meBookshelfItem(w1), {method: "PUT"})).status).toBe(401);
        expect((await novelsJson(novelsPath.meBookshelfItem(w1), {method: "DELETE"})).status).toBe(401);
        expect(await list()).toEqual({items: [], total: 0, nextCursor: null});
        expect(await inShelf(w1)).toBe(false);

        // 加入：204；按加入时间倒序
        const first = await put(w1);
        expect(first.status).toBe(204);
        expect(first.text).toBe("");
        expect(await inShelf(w1)).toBe(true);
        await site.advanceClock(1_000);
        expect((await put(w2)).status).toBe(204);
        await site.advanceClock(1_000);
        expect((await put(w3)).status).toBe(204);
        const full = await list();
        expect(full.items.map((i) => i.workId)).toEqual([w3, w2, w1]);
        expect(full.total).toBe(3);
        expect(full.items[0]).toMatchObject({
            workId: w3,
            title: "书架作品三",
            authorName: "架上笔名",
            authorUsername: "shelfwriter",
            themeColor: null,
            hasCover: false,
            coverUrl: null,
            serialStatus: "ongoing",
            aiDisclosure: "human",
            publishedChapterCount: 1,
            readChapterIndex: null,
        });
        const addedAt = new Map(full.items.map((i) => [i.workId, i.addedAt]));
        expect(Date.parse(addedAt.get(w3)!)).toBeGreaterThan(Date.parse(addedAt.get(w2)!));
        expect(Date.parse(addedAt.get(w2)!)).toBeGreaterThan(Date.parse(addedAt.get(w1)!));

        // 重复加入幂等：仍是 204，保持原来的加入时间与位置
        await site.advanceClock(1_000);
        expect((await put(w1)).status).toBe(204);
        const again = await list();
        expect(again.items.map((i) => [i.workId, i.addedAt])).toEqual(full.items.map((i) => [i.workId, i.addedAt]));

        // 分页：游标写法同作品列表，limit 范围 1 到 50
        const page1 = await list("?limit=2");
        expect(page1.items.map((i) => i.workId)).toEqual([w3, w2]);
        expect(page1.total).toBe(3);
        expect(page1.nextCursor).not.toBeNull();
        const page2 = await list(`?limit=2&cursor=${encodeURIComponent(page1.nextCursor!)}`);
        expect(page2.items.map((i) => i.workId)).toEqual([w1]);
        expect(page2.nextCursor).toBeNull();
        expect((await novelsJson(`${novelsPath.meBookshelf()}?limit=0`, {jar})).status).toBe(400);
        expect((await novelsJson(`${novelsPath.meBookshelf()}?limit=51`, {jar})).status).toBe(400);

        // 移出幂等
        expect((await del(w2)).status).toBe(204);
        expect((await del(w2)).status).toBe(204);
        expect(await ids()).toEqual([w3, w1]);
        expect(await inShelf(w2)).toBe(false);
        // 别人的书架不受影响
        expect((await novelsJson(novelsPath.meBookshelf(), {jar: other.jar})).body).toEqual({items: [], total: 0, nextCursor: null});

        // 不可见的作品：列表里不出现也不计入 total，状态回 false，不能新加；条目保留，作品恢复后原样回来
        await setVisibility(w3, "draft");
        expect(await list()).toMatchObject({total: 1});
        expect(await ids()).toEqual([w1]);
        expect(await inShelf(w3)).toBe(false);
        expect((await put(w3)).status).toBe(404);
        await setVisibility(w3, "public");
        const restored = await list();
        expect(restored.items.map((i) => [i.workId, i.addedAt])).toEqual([
            [w3, addedAt.get(w3)!],
            [w1, addedAt.get(w1)!],
        ]);
        expect((await novelsJson(novelsPath.adminWorkRemove(w1), {method: "POST", jar: adminNovelsJar, body: {reason: "书架合同测试"}})).status).toBe(200);
        expect(await ids()).toEqual([w3]);
        expect(await inShelf(w1)).toBe(false);
        expect((await put(w1)).status).toBe(404);
        expect((await novelsJson(novelsPath.adminWorkRestore(w1), {method: "POST", jar: adminNovelsJar})).status).toBe(200);
        expect(await ids()).toEqual([w3, w1]);
        expect((await novelsJson(novelsPath.work(w3), {method: "DELETE", jar: writer.jar})).status).toBe(204);
        expect(await ids()).toEqual([w1]);
        expect(await inShelf(w3)).toBe(false);

        // 不存在、非公开（含 unlisted）的作品不能加入，查状态也不报 404
        expect((await put("w_not_exist")).status).toBe(404);
        const unlisted = await makeWork("书架不公开作品", "unlisted");
        expect((await put(unlisted)).status).toBe(404);
        expect(await inShelf("w_not_exist")).toBe(false);

        // 作品不可见时仍能把条目移出，不会留下看不见又删不掉的条目
        await setVisibility(w1, "draft");
        expect((await del(w1)).status).toBe(204);
        await setVisibility(w1, "public");
        expect(await ids()).toEqual([]);
    });

    it("我的评论与计数：只列自己仍可见的评论与回复，软删三态与作品不可见时消失，总数与计数同口径", async () => {
        const writer = await registerNovelsUser("cmtwriter", "评论作者");
        const reader = await registerNovelsUser("cmtreader", "评论读者");
        const other = await registerNovelsUser("cmtother", "旁人");
        const workId = await createWorkAs(writer.jar, {title: "我的评论作品", visibility: "public"});
        const created = await novelsJson(novelsPath.workChapters(workId), {
            method: "POST",
            jar: writer.jar,
            body: {title: "评论章", contentMd: ["灯火在雨里摇晃，像一句没说完的话。", "", "城门在钟声里缓缓合拢。"].join("\n")},
        });
        expect(created.status).toBe(201);
        const chapterId = (created.body as {chapterId: string}).chapterId;
        const published = await novelsJson(novelsPath.chapterPublish(chapterId), {method: "POST", jar: writer.jar, body: {expectedDraftVersion: 1}});
        expect(published.status).toBe(201);
        const revisionId = (published.body as {revisionId: string}).revisionId;
        const blocks = ((await novelsJson(novelsPath.chapter(chapterId))).body as {blocks: Array<{paragraphKey: string | null}>}).blocks;
        const paragraphKey = blocks[0]!.paragraphKey!;

        const post = async (jar: CookieJar, path: string, body: Record<string, unknown>): Promise<string> => {
            await site.advanceClock(1_000);
            const res = await novelsJson(path, {method: "POST", jar, from: nextIp(), body});
            expect(res.status).toBe(201);
            return (res.body as {comment: {id: string}}).comment.id;
        };
        const writerBook = await post(writer.jar, novelsPath.workComments(workId), {body: "作者的书评"});
        const bookReview = await post(reader.jar, novelsPath.workComments(workId), {body: "读者的书评"});
        const chapterComment = await post(reader.jar, novelsPath.chapterComments(chapterId), {body: "读者的章评"});
        const paragraphComment = await post(reader.jar, novelsPath.paragraphComments(chapterId, paragraphKey), {body: "读者的段评", revisionId});
        const reply = await post(reader.jar, novelsPath.workComments(workId), {body: "读者的回复", parentId: writerBook});
        await post(other.jar, novelsPath.workComments(workId), {body: "旁人的书评"});

        const mine = async (jar = reader.jar, query = ""): Promise<{items: Array<Record<string, unknown>>; total: number; nextCursor: string | null}> => {
            const res = await novelsJson(`${novelsPath.meComments()}${query}`, {jar});
            expect(res.status).toBe(200);
            expect(res.headers.get("cache-control")).toBe("private, no-store");
            expect(Value.Check(MyCommentListResponse, res.body)).toBe(true);
            return res.body as {items: Array<Record<string, unknown>>; total: number; nextCursor: string | null};
        };
        const myIds = async (): Promise<unknown[]> => (await mine()).items.map((i) => i.id);
        const summaryOf = async (jar: CookieJar): Promise<{bookshelfCount: number; readingWorkCount: number; commentCount: number; publicWorkCount: number}> => {
            const res = await novelsJson(novelsPath.meSummary(), {jar});
            expect(res.status).toBe(200);
            expect(res.headers.get("cache-control")).toBe("private, no-store");
            expect(Value.Check(MeSummaryResponse, res.body)).toBe(true);
            return res.body as {bookshelfCount: number; readingWorkCount: number; commentCount: number; publicWorkCount: number};
        };

        expect((await novelsJson(novelsPath.meComments())).status).toBe(401);
        expect((await novelsJson(novelsPath.meSummary())).status).toBe(401);

        // 倒序；各类评论的作品与章节标题一次取出，段评带原文快照，回复带 parentId；别人的评论不出现
        const all = await mine();
        expect(all.items.map((i) => i.id)).toEqual([reply, paragraphComment, chapterComment, bookReview]);
        expect(all.total).toBe(4);
        expect(all.nextCursor).toBeNull();
        const byId = new Map(all.items.map((i) => [i.id, i]));
        expect(byId.get(bookReview)).toMatchObject({parentId: null, workId, workTitle: "我的评论作品", chapterId: null, chapterTitle: null, targetType: "work", anchorQuote: null, body: "读者的书评"});
        expect(byId.get(chapterComment)).toMatchObject({parentId: null, chapterId, chapterTitle: "评论章", targetType: "chapter", anchorQuote: null});
        expect(byId.get(paragraphComment)).toMatchObject({chapterId, chapterTitle: "评论章", targetType: "paragraph"});
        expect(typeof byId.get(paragraphComment)!.anchorQuote).toBe("string");
        expect(byId.get(reply)).toMatchObject({parentId: writerBook, workTitle: "我的评论作品", body: "读者的回复"});

        // 分页
        const first = await mine(reader.jar, "?limit=3");
        expect(first.items.map((i) => i.id)).toEqual([reply, paragraphComment, chapterComment]);
        expect(first.total).toBe(4);
        expect(first.nextCursor).not.toBeNull();
        const second = await mine(reader.jar, `?limit=3&cursor=${encodeURIComponent(first.nextCursor!)}`);
        expect(second.items.map((i) => i.id)).toEqual([bookReview]);
        expect(second.nextCursor).toBeNull();
        expect((await novelsJson(`${novelsPath.meComments()}?limit=0`, {jar: reader.jar})).status).toBe(400);

        // 计数：评论数与列表的 total 同口径；读者没有书架与作品；作者有一部公开作品
        expect(await summaryOf(reader.jar)).toEqual({bookshelfCount: 0, readingWorkCount: 0, commentCount: 4, publicWorkCount: 0});
        expect(await summaryOf(writer.jar)).toEqual({bookshelfCount: 0, readingWorkCount: 0, commentCount: 1, publicWorkCount: 1});

        // 三态软删：自己删除（不可逆）、作品作者隐藏、管理员下架，都从“我的评论”里消失，总数与计数跟着变
        expect((await novelsJson(novelsPath.comment(bookReview), {method: "DELETE", jar: reader.jar})).status).toBe(204);
        expect((await novelsJson(novelsPath.commentHide(chapterComment), {method: "POST", jar: writer.jar})).status).toBe(204);
        expect((await novelsJson(novelsPath.adminCommentRemove(paragraphComment), {method: "POST", jar: adminNovelsJar, body: {reason: "我的评论合同测试"}})).status).toBe(204);
        expect(await myIds()).toEqual([reply]);
        expect((await mine()).total).toBe(1);
        expect((await summaryOf(reader.jar)).commentCount).toBe(1);
        // 取消隐藏与管理员恢复后回来；自己删掉的不会回来
        expect((await novelsJson(novelsPath.commentHide(chapterComment), {method: "DELETE", jar: writer.jar})).status).toBe(204);
        expect((await novelsJson(novelsPath.adminCommentRestore(paragraphComment), {method: "POST", jar: adminNovelsJar})).status).toBe(204);
        expect(await myIds()).toEqual([reply, paragraphComment, chapterComment]);

        // 章节撤回后该章的评论读不到，列出来也点不开，所以不列；书评与回复不属于章节，不受影响
        expect((await novelsJson(novelsPath.chapterUnpublish(chapterId), {method: "POST", jar: writer.jar, body: {}})).status).toBe(200);
        expect(await myIds()).toEqual([reply]);
        expect((await summaryOf(reader.jar)).commentCount).toBe(1);

        // 作品不再公开时整部作品下的评论都不列；恢复公开后回来
        expect((await novelsJson(novelsPath.work(workId), {method: "PATCH", jar: writer.jar, body: {visibility: "draft"}})).status).toBe(200);
        expect(await mine()).toEqual({items: [], total: 0, nextCursor: null});
        expect((await summaryOf(reader.jar)).commentCount).toBe(0);
        expect((await novelsJson(novelsPath.work(workId), {method: "PATCH", jar: writer.jar, body: {visibility: "public"}})).status).toBe(200);
        expect(await myIds()).toEqual([reply]);

        // 旁人只看得到自己的
        expect((await mine(other.jar)).total).toBe(1);

        // 公开作品数：只数公开且未删的
        const second2 = await createWorkAs(writer.jar, {title: "第二部公开作品", visibility: "public"});
        await createWorkAs(writer.jar, {title: "草稿作品", visibility: "draft"});
        expect((await summaryOf(writer.jar)).publicWorkCount).toBe(2);
        expect((await novelsJson(novelsPath.work(second2), {method: "DELETE", jar: writer.jar})).status).toBe(204);
        expect((await summaryOf(writer.jar)).publicWorkCount).toBe(1);

        // 书架计数只数可见作品
        const shelved = await createWorkAs(writer.jar, {title: "待加入的作品", visibility: "public"});
        expect((await novelsJson(novelsPath.meBookshelfItem(shelved), {method: "PUT", jar: reader.jar})).status).toBe(204);
        expect((await summaryOf(reader.jar)).bookshelfCount).toBe(1);
        expect((await novelsJson(novelsPath.work(shelved), {method: "PATCH", jar: writer.jar, body: {visibility: "draft"}})).status).toBe(200);
        expect((await summaryOf(reader.jar)).bookshelfCount).toBe(0);
    });

    /** 阅读同步用例共用的小工具（w00062 t04）。 */
    interface ReadableWork {
        readonly workId: string;
        readonly chapterIds: readonly string[];
    }

    /** 建 `count` 部公开作品，每部有 `chapters` 个已发布章；并发度 25，建几百部时不把进程压垮。 */
    async function makeReadableWorks(jar: CookieJar, count: number, prefix: string, chapters = 1): Promise<ReadableWork[]> {
        const works: ReadableWork[] = new Array<ReadableWork>(count);
        await inBatches(Array.from({length: count}, (_, i) => i), 25, async (i) => {
            const workId = await createWorkAs(jar, {title: `${prefix}${String(i)}`, visibility: "public"});
            const chapterIds: string[] = [];
            for (let k = 0; k < chapters; k += 1) chapterIds.push(await createChapterAs(jar, workId, `${prefix}${String(i)}第${String(k + 1)}章`, {published: true}));
            works[i] = {workId, chapterIds};
        });
        return works;
    }

    interface PositionInput {
        readonly workId: string;
        readonly chapterId: string;
        readonly updatedAt: number;
        readonly paragraphKey?: string | null;
        readonly blockIndex?: number | null;
    }

    /** 一台“设备”：一个登录会话加固定的来源地址（同步写入的限流按账号与来源计，用例各用各的地址）。 */
    function readingDevice(jar: CookieJar, from: string = nextIp()) {
        const call = (path: string, init: {method?: string; body?: unknown} = {}): Promise<NovelsResponse> => novelsJson(path, {jar, from, ...init});
        return {
            jar,
            push: (items: readonly PositionInput[]): Promise<NovelsResponse> =>
                call(novelsPath.meReadingPositions(), {
                    method: "PUT",
                    body: {items: items.map((i) => ({paragraphKey: null, blockIndex: null, ...i}))},
                }),
            /** 推一条并返回它的结果。 */
            pushOne: async (item: PositionInput): Promise<string> => {
                const res = await call(novelsPath.meReadingPositions(), {
                    method: "PUT",
                    body: {items: [{paragraphKey: null, blockIndex: null, ...item}]},
                });
                expect(res.status).toBe(200);
                expect(Value.Check(PushReadingPositionsResponse, res.body)).toBe(true);
                return (res.body as PushReadingPositionsResponse).results[0]!.outcome;
            },
            remove: (workId: string): Promise<NovelsResponse> => call(novelsPath.meReadingPosition(workId), {method: "DELETE"}),
            clear: (): Promise<NovelsResponse> => call(novelsPath.meReadingPositions(), {method: "DELETE"}),
            sync: async (): Promise<ReadingSyncResponse> => {
                const res = await call(novelsPath.meReadingSync());
                expect(res.status).toBe(200);
                expect(res.headers.get("cache-control")).toBe("private, no-store");
                expect(Value.Check(ReadingSyncResponse, res.body)).toBe(true);
                return res.body as ReadingSyncResponse;
            },
            pushPrefs: (prefs: unknown, updatedAt: unknown): Promise<NovelsResponse> =>
                call(novelsPath.meReaderPrefs(), {method: "PUT", body: {prefs, updatedAt}}),
            history: async (query = ""): Promise<ReadingHistoryResponse> => {
                const res = await call(`${novelsPath.meReadingHistory()}${query}`);
                expect(res.status).toBe(200);
                expect(res.headers.get("cache-control")).toBe("private, no-store");
                expect(Value.Check(ReadingHistoryResponse, res.body)).toBe(true);
                return res.body as ReadingHistoryResponse;
            },
        };
    }

    it("阅读位置的取新规则：较新的覆盖，较旧与相等的被拒，未来时间被校正，软删后更旧的推送被拒而更新的复活", async () => {
        const writer = await registerNovelsUser("syncwriter", "同步作者");
        const reader = await registerNovelsUser("syncreader", "同步读者");
        const [wa, wb, wc, wd] = await makeReadableWorks(writer.jar, 4, "取新作品", 2);
        const dev = readingDevice(reader.jar);

        // 七个接口都要登录
        const guest = readingDevice(cookieJar());
        expect((await guest.push([])).status).toBe(401);
        expect((await guest.remove(wa!.workId)).status).toBe(401);
        expect((await guest.clear()).status).toBe(401);
        expect((await novelsJson(novelsPath.meReadingSync())).status).toBe(401);
        expect((await novelsJson(novelsPath.meReadingHistory())).status).toBe(401);
        expect((await novelsJson(novelsPath.meReaderPrefs(), {method: "PUT", body: {prefs: {}, updatedAt: 1}})).status).toBe(401);

        // 空账号：什么都没有，偏好为 null
        const empty = await dev.sync();
        expect(empty).toMatchObject({positions: [], removals: [], prefs: null});

        const now = await site.advanceClock(1_000);
        const A = (chapter: number, at: number, extra: Partial<PositionInput> = {}): PositionInput => ({workId: wa!.workId, chapterId: wa!.chapterIds[chapter]!, updatedAt: at, ...extra});
        const positionOf = async (workId: string): Promise<SyncedReadingPosition | undefined> => (await dev.sync()).positions.find((p) => p.workId === workId);

        // 首次推送：采用，段落锚点原样存下；写入后响应带 no-store
        const first = await dev.push([A(0, now - 1_000, {paragraphKey: "p-1", blockIndex: 3})]);
        expect(first.status).toBe(200);
        expect(first.headers.get("cache-control")).toBe("private, no-store");
        expect(first.body).toEqual({results: [{workId: wa!.workId, outcome: "applied"}]});
        const synced = await dev.sync();
        expect(synced.serverTime).toBeGreaterThanOrEqual(now);
        expect(synced.positions).toEqual([{workId: wa!.workId, chapterId: wa!.chapterIds[0], paragraphKey: "p-1", blockIndex: 3, updatedAt: now - 1_000}]);

        // 较旧与相等的被拒，服务端的不变（相等时服务端胜）
        expect(await dev.pushOne(A(1, now - 2_000))).toBe("stale");
        expect(await dev.pushOne(A(1, now - 1_000))).toBe("stale");
        expect((await positionOf(wa!.workId))?.chapterId).toBe(wa!.chapterIds[0]!);
        // 较新的覆盖，锚点也跟着换成新值（包括清成 null）
        expect(await dev.pushOne(A(1, now - 500))).toBe("applied");
        expect(await positionOf(wa!.workId)).toEqual({workId: wa!.workId, chapterId: wa!.chapterIds[1]!, paragraphKey: null, blockIndex: null, updatedAt: now - 500});

        // 同一请求里同一部作品两条：按顺序逐条比较，第二条看到的是第一条写入的结果
        const twice = await dev.push([A(0, now - 400), A(1, now - 450)]);
        expect((twice.body as PushReadingPositionsResponse).results.map((r) => r.outcome)).toEqual(["applied", "stale"]);

        // 未来时间：一小时后的按服务端现在记，不会压住别的设备；5 分钟以内的原样保留
        const farFuture = now + 3_600_000;
        expect(await dev.pushOne({workId: wb!.workId, chapterId: wb!.chapterIds[0]!, updatedAt: farFuture})).toBe("applied");
        const clamped = (await positionOf(wb!.workId))!;
        const afterClamp = await dev.sync();
        expect(clamped.updatedAt).toBeGreaterThanOrEqual(now);
        expect(clamped.updatedAt).toBeLessThanOrEqual(afterClamp.serverTime);
        expect(await dev.pushOne({workId: wb!.workId, chapterId: wb!.chapterIds[1]!, updatedAt: afterClamp.serverTime + 1_000})).toBe("applied");
        const withinSkew = now + 240_000;
        expect(await dev.pushOne({workId: wc!.workId, chapterId: wc!.chapterIds[0]!, updatedAt: withinSkew})).toBe("applied");
        expect((await positionOf(wc!.workId))?.updatedAt).toBe(withinSkew);

        // 软删：标记的时间不早于被删记录自己的时间；比标记旧的与相等的推送被拒，比标记新的复活并清掉标记
        const aTime = (await positionOf(wa!.workId))!.updatedAt;
        expect((await dev.remove(wa!.workId)).status).toBe(204);
        const afterRemove = await dev.sync();
        expect(afterRemove.positions.map((p) => p.workId)).not.toContain(wa!.workId);
        const marker = afterRemove.removals.find((r) => r.workId === wa!.workId)!;
        expect(marker.removedAt).toBeGreaterThanOrEqual(aTime);
        expect(await dev.pushOne(A(0, marker.removedAt - 1))).toBe("stale");
        expect(await dev.pushOne(A(0, marker.removedAt))).toBe("stale");
        expect((await dev.sync()).removals.map((r) => r.workId)).toContain(wa!.workId);
        expect(await dev.pushOne(A(0, marker.removedAt + 1))).toBe("applied");
        const revived = await dev.sync();
        expect(revived.positions.find((p) => p.workId === wa!.workId)?.updatedAt).toBe(marker.removedAt + 1);
        expect(revived.removals.map((r) => r.workId)).not.toContain(wa!.workId);

        // 时钟快的设备推的记录（比服务端现在晚 4 分钟）被删后，标记不早于它：同一条记录再推回来仍被拒
        expect(await dev.pushOne({workId: wd!.workId, chapterId: wd!.chapterIds[0]!, updatedAt: withinSkew})).toBe("applied");
        expect((await dev.remove(wd!.workId)).status).toBe(204);
        expect((await dev.sync()).removals.find((r) => r.workId === wd!.workId)!.removedAt).toBeGreaterThanOrEqual(withinSkew);
        expect(await dev.pushOne({workId: wd!.workId, chapterId: wd!.chapterIds[0]!, updatedAt: withinSkew})).toBe("stale");

        // 删除幂等；没有行也建标记（服务端不认识的作品 id 同样）；作品 id 长度受合同限制
        expect((await dev.remove(wd!.workId)).status).toBe(204);
        expect((await dev.remove("w_never_existed")).status).toBe(204);
        expect((await dev.sync()).removals.map((r) => r.workId)).toContain("w_never_existed");
        expect((await dev.remove("w".repeat(65))).status).toBe(400);

        // 清空：所有有效记录变标记，重复清空幂等
        const before = await dev.sync();
        expect(before.positions.length).toBeGreaterThan(0);
        expect((await dev.clear()).status).toBe(204);
        expect((await dev.clear()).status).toBe(204);
        const cleared = await dev.sync();
        expect(cleared.positions).toEqual([]);
        for (const p of before.positions) expect(cleared.removals.find((r) => r.workId === p.workId)!.removedAt).toBeGreaterThanOrEqual(p.updatedAt);

        // 请求形状：超过一次最多条数、多余字段、时间为 0、缺字段都是 400
        const tooMany = Array.from({length: NOVELS_LIMITS.readingPushItemsMax + 1}, () => A(0, now));
        expect((await dev.push(tooMany)).status).toBe(400);
        expect((await novelsJson(novelsPath.meReadingPositions(), {method: "PUT", jar: reader.jar, body: {items: [{...A(0, now), scrollTop: 10}]}})).status).toBe(400);
        expect((await dev.push([A(0, 0)])).status).toBe(400);
        // 块序号有上界：`1e300` 过得了整数检查，但不该被存下再回给别的设备
        expect((await dev.push([A(0, now, {blockIndex: 1e300})])).status).toBe(400);
        expect((await novelsJson(novelsPath.meReadingPositions(), {method: "PUT", jar: reader.jar, body: {items: [{workId: wa!.workId}]}})).status).toBe(400);
        expect((await dev.push([])).body).toEqual({results: []});

        // 别人的账号互不影响
        const other = readingDevice((await registerNovelsUser("syncother", "旁人")).jar);
        expect(await other.sync()).toMatchObject({positions: [], removals: [], prefs: null});
    });

    it("阅读位置的 skipped：作品不存在、不公开、已下架、已删，章不属于该作品或未发布，都不存", async () => {
        const writer = await registerNovelsUser("skipwriter", "跳过作者");
        const reader = await registerNovelsUser("skipreader", "跳过读者");
        const dev = readingDevice(reader.jar);
        const now = await site.advanceClock(1_000);

        const [good, other] = await makeReadableWorks(writer.jar, 2, "跳过作品", 1);
        const draftChapter = await createChapterAs(writer.jar, good!.workId, "未发布的章", {published: false});
        const hiddenWork = (await makeReadableWorks(writer.jar, 1, "转草稿作品"))[0]!;
        expect((await novelsJson(novelsPath.work(hiddenWork.workId), {method: "PATCH", jar: writer.jar, body: {visibility: "draft"}})).status).toBe(200);
        const unlisted = await createWorkAs(writer.jar, {title: "跳过不公开作品", visibility: "unlisted"});
        const unlistedChapter = await createChapterAs(writer.jar, unlisted, "不公开作品的章", {published: true});
        const removed = (await makeReadableWorks(writer.jar, 1, "下架作品"))[0]!;
        expect((await novelsJson(novelsPath.adminWorkRemove(removed.workId), {method: "POST", jar: adminNovelsJar, body: {reason: "阅读同步合同测试"}})).status).toBe(200);
        const deleted = (await makeReadableWorks(writer.jar, 1, "已删作品"))[0]!;
        expect((await novelsJson(novelsPath.work(deleted.workId), {method: "DELETE", jar: writer.jar})).status).toBe(204);
        const unpublished = (await makeReadableWorks(writer.jar, 1, "撤回章作品"))[0]!;
        expect((await novelsJson(novelsPath.chapterUnpublish(unpublished.chapterIds[0]!), {method: "POST", jar: writer.jar, body: {}})).status).toBe(200);

        const items: PositionInput[] = [
            {workId: "w_not_exist", chapterId: "c_not_exist", updatedAt: now},
            {workId: unlisted, chapterId: unlistedChapter, updatedAt: now},
            {workId: hiddenWork.workId, chapterId: hiddenWork.chapterIds[0]!, updatedAt: now},
            {workId: removed.workId, chapterId: removed.chapterIds[0]!, updatedAt: now},
            {workId: deleted.workId, chapterId: deleted.chapterIds[0]!, updatedAt: now},
            {workId: good!.workId, chapterId: other!.chapterIds[0]!, updatedAt: now},
            {workId: good!.workId, chapterId: draftChapter, updatedAt: now},
            {workId: unpublished.workId, chapterId: unpublished.chapterIds[0]!, updatedAt: now},
            {workId: good!.workId, chapterId: "c_not_exist", updatedAt: now},
            {workId: good!.workId, chapterId: good!.chapterIds[0]!, updatedAt: now},
        ];
        const res = await dev.push(items);
        expect(res.status).toBe(200);
        // 结果与请求逐条对应；只有最后一条是合法的
        expect((res.body as PushReadingPositionsResponse).results).toEqual(items.map((item, i) => ({workId: item.workId, outcome: i === items.length - 1 ? "applied" : "skipped"})));
        const synced = await dev.sync();
        expect(synced.positions.map((p) => p.workId)).toEqual([good!.workId]);
        expect(synced.removals).toEqual([]);

        // skipped 不留任何痕迹：作品之后恢复公开，之前被跳过的推送不会冒出来
        expect((await novelsJson(novelsPath.work(hiddenWork.workId), {method: "PATCH", jar: writer.jar, body: {visibility: "public"}})).status).toBe(200);
        expect((await dev.sync()).positions.map((p) => p.workId)).toEqual([good!.workId]);
    });

    it("两台设备：A 推、B 拉到；A 删、B 拉到标记；B 再推比标记更旧的记录被拒；偏好整份取新", async () => {
        const writer = await registerNovelsUser("devwriter", "双设备作者");
        const reader = await registerNovelsUser("devreader", "双设备读者");
        const [w1] = await makeReadableWorks(writer.jar, 1, "双设备作品", 2);
        const a = readingDevice(reader.jar);
        // 同一账号再登录一次：另一个会话，另一个来源
        const b = readingDevice(await loginToNovelsViaOidc(reader.accountJar, "/"));
        const now = await site.advanceClock(1_000);

        // A 推，B 拉到
        expect(await a.pushOne({workId: w1!.workId, chapterId: w1!.chapterIds[0]!, updatedAt: now - 5_000, paragraphKey: "pa", blockIndex: 1})).toBe("applied");
        expect((await b.sync()).positions).toEqual([{workId: w1!.workId, chapterId: w1!.chapterIds[0], paragraphKey: "pa", blockIndex: 1, updatedAt: now - 5_000}]);
        // B 推更新的，A 拉到
        expect(await b.pushOne({workId: w1!.workId, chapterId: w1!.chapterIds[1]!, updatedAt: now - 4_000})).toBe("applied");
        expect((await a.sync()).positions[0]).toMatchObject({chapterId: w1!.chapterIds[1], updatedAt: now - 4_000});
        // A 用旧时间再推（比如离线期间读的旧位置）：被拒，B 看到的不变
        expect(await a.pushOne({workId: w1!.workId, chapterId: w1!.chapterIds[0]!, updatedAt: now - 4_500})).toBe("stale");
        expect((await b.sync()).positions[0]).toMatchObject({chapterId: w1!.chapterIds[1]});

        // A 删，B 拉到标记；B 本机还留着 now-4000 的那条，再推它被拒；比标记新的才算重新读了
        expect((await a.remove(w1!.workId)).status).toBe(204);
        const seen = await b.sync();
        expect(seen.positions).toEqual([]);
        expect(seen.removals).toHaveLength(1);
        const removedAt = seen.removals[0]!.removedAt;
        expect(seen.removals[0]).toMatchObject({workId: w1!.workId});
        expect(await b.pushOne({workId: w1!.workId, chapterId: w1!.chapterIds[1]!, updatedAt: now - 4_000})).toBe("stale");
        expect((await a.sync()).positions).toEqual([]);
        expect(await b.pushOne({workId: w1!.workId, chapterId: w1!.chapterIds[1]!, updatedAt: removedAt + 10})).toBe("applied");
        const back = await a.sync();
        expect(back.positions.map((p) => p.workId)).toEqual([w1!.workId]);
        expect(back.removals).toEqual([]);

        // 偏好：A 推，B 拉到；旧的与相等的被拒；新的整份替换；未来时间被校正
        const prefsOf = async (device: typeof a): Promise<ReadingSyncResponse["prefs"]> => (await device.sync()).prefs;
        const pushPrefs = async (device: typeof a, prefs: unknown, at: number): Promise<string> => {
            const res = await device.pushPrefs(prefs, at);
            expect(res.status).toBe(200);
            expect(Value.Check(PushReaderPrefsResponse, res.body)).toBe(true);
            return (res.body as {outcome: string}).outcome;
        };
        expect(await prefsOf(a)).toBeNull();
        expect(await pushPrefs(a, {theme: "dark", fontSize: 18, justify: true}, now)).toBe("applied");
        expect(await prefsOf(b)).toEqual({prefs: {theme: "dark", fontSize: 18, justify: true}, updatedAt: now});
        expect(await pushPrefs(b, {theme: "light"}, now - 1)).toBe("stale");
        expect(await pushPrefs(b, {theme: "light"}, now)).toBe("stale");
        expect((await prefsOf(a))?.prefs).toEqual({theme: "dark", fontSize: 18, justify: true});
        expect(await pushPrefs(b, {theme: "light"}, now + 1)).toBe("applied");
        expect(await prefsOf(a)).toEqual({prefs: {theme: "light"}, updatedAt: now + 1});
        expect(await pushPrefs(a, {theme: "sepia"}, now + 7_200_000)).toBe("applied");
        const clampedPrefs = (await a.sync()).prefs!;
        expect(clampedPrefs.prefs).toEqual({theme: "sepia"});
        expect(clampedPrefs.updatedAt).toBeLessThan(now + 3_600_000);
        // 偏好与位置互不牵连：清空历史不动偏好；别的账号看不到
        expect((await a.clear()).status).toBe(204);
        expect((await a.sync()).prefs).toEqual(clampedPrefs);
        expect((await readingDevice((await registerNovelsUser("devother", "旁人乙")).jar).sync()).prefs).toBeNull();
    });

    it("阅读偏好的校验：键与值的形状、键数、大小，失败时已存的不变", async () => {
        const reader = await registerNovelsUser("prefsreader", "偏好读者");
        const dev = readingDevice(reader.jar);
        const now = await site.advanceClock(1_000);
        expect((await dev.pushPrefs({theme: "dark", fontSize: 16}, now)).status).toBe(200);

        const bad: Array<[string, unknown, unknown]> = [
            ["键含空格", {"bad key": "x"}, now + 10],
            ["键含空格且值是对象（合同的模式只管匹配的键）", {"bad key": {a: 1}}, now + 10],
            ["键以数字开头", {"1x": "x"}, now + 10],
            ["键过长", {["k".repeat(33)]: "x"}, now + 10],
            ["值是 null", {theme: null}, now + 10],
            ["值是对象", {theme: {a: 1}}, now + 10],
            ["值是数组", {theme: ["dark"]}, now + 10],
            ["字符串值过长", {theme: "x".repeat(33)}, now + 10],
            ["键数超限", Object.fromEntries(Array.from({length: NOVELS_LIMITS.readerPrefsMaxKeys + 1}, (_, i) => [`k${String(i)}`, i])), now + 10],
            ["偏好不是对象", "dark", now + 10],
            ["时间为 0", {theme: "dark"}, 0],
            ["时间是小数", {theme: "dark"}, 1.5],
            ["时间是字符串", {theme: "dark"}, "1"],
        ];
        for (const [label, prefs, at] of bad) {
            const res = await dev.pushPrefs(prefs, at);
            expect([label, res.status]).toEqual([label, 400]);
        }
        // 键数恰好等于上限时可以
        const atLimit = Object.fromEntries(Array.from({length: NOVELS_LIMITS.readerPrefsMaxKeys}, (_, i) => [`k${String(i)}`, i]));
        expect((await dev.pushPrefs(atLimit, now + 20)).status).toBe(200);
        // 多余的顶层字段、缺字段
        expect((await novelsJson(novelsPath.meReaderPrefs(), {method: "PUT", jar: reader.jar, body: {prefs: {}, updatedAt: now + 30, extra: 1}})).status).toBe(400);
        expect((await novelsJson(novelsPath.meReaderPrefs(), {method: "PUT", jar: reader.jar, body: {updatedAt: now + 30}})).status).toBe(400);
        // 请求体超过偏好上限加信封余量：按过大拒绝，不先整份解析
        const oversized = await novelsJson(novelsPath.meReaderPrefs(), {
            method: "PUT",
            jar: reader.jar,
            body: {prefs: {theme: "dark"}, updatedAt: now + 30, pad: "x".repeat(NOVELS_LIMITS.readerPrefsMaxBytes * 2)},
        });
        expect(oversized.status).toBe(413);
        expect((oversized.body as {error: string}).error).toBe("payload_too_large");
        // 空对象是合法的偏好（全部回到缺省）
        expect((await dev.pushPrefs({}, now + 40)).status).toBe(200);
        expect((await dev.sync()).prefs).toEqual({prefs: {}, updatedAt: now + 40});
        // 前面所有失败都没有改动已存的内容
        expect((await dev.pushPrefs(atLimit, now + 50)).status).toBe(200);
        expect((await dev.sync()).prefs).toEqual({prefs: atLimit, updatedAt: now + 50});
    });

    it("真实并发：同一账号同时推同一本书的两条不同时间，最终留下较新的", async () => {
        const writer = await registerNovelsUser("racewriter", "并发作者");
        const reader = await registerNovelsUser("racereader", "并发读者");
        const rounds = 8;
        const works = await makeReadableWorks(writer.jar, rounds, "并发作品", 2);
        const dev = readingDevice(reader.jar);
        const now = await site.advanceClock(1_000);

        for (let round = 0; round < rounds; round += 1) {
            const work = works[round]!;
            const older: PositionInput = {workId: work.workId, chapterId: work.chapterIds[0]!, updatedAt: now - 2_000};
            const newer: PositionInput = {workId: work.workId, chapterId: work.chapterIds[1]!, updatedAt: now - 1_000};
            // 交替“较新的先发”与“较旧的先发”，两种到达顺序都要覆盖
            const [first, second] = round % 2 === 0 ? [older, newer] : [newer, older];
            const results = await Promise.all([dev.push([first]), dev.push([second])]);
            for (const res of results) expect(res.status).toBe(200);
            const outcomeOf = (input: PositionInput): string => (results[input === first ? 0 : 1]!.body as PushReadingPositionsResponse).results[0]!.outcome;
            expect(outcomeOf(newer)).toBe("applied");
            expect(["applied", "stale"]).toContain(outcomeOf(older));
        }
        const synced = await dev.sync();
        expect(synced.positions).toHaveLength(rounds);
        for (const work of works) {
            expect(synced.positions.find((p) => p.workId === work.workId)).toMatchObject({chapterId: work.chapterIds[1], updatedAt: now - 1_000});
        }
    });

    it("阅读历史、书架里的读到章序与资料页计数：顺序、分页、不可见项隐藏且不计入 total", async () => {
        const writer = await registerNovelsUser("histwriter", "历史作者");
        const reader = await registerNovelsUser("histreader", "历史读者");
        expect((await patchAuthorProfile(writer.jar, {penName: "历史笔名"})).status).toBe(200);
        const dev = readingDevice(reader.jar);
        const [wa, wb, wc, wd, we] = await makeReadableWorks(writer.jar, 5, "历史作品", 3);
        const now = await site.advanceClock(1_000);
        const summary = async (): Promise<MeSummaryResponse> => {
            const res = await novelsJson(novelsPath.meSummary(), {jar: reader.jar});
            expect(Value.Check(MeSummaryResponse, res.body)).toBe(true);
            return res.body as MeSummaryResponse;
        };
        const shelf = async (): Promise<Map<string, number | null>> => {
            const res = await novelsJson(novelsPath.meBookshelf(), {jar: reader.jar});
            expect(Value.Check(BookshelfListResponse, res.body)).toBe(true);
            return new Map((res.body as BookshelfListResponse).items.map((i) => [i.workId, i.readChapterIndex]));
        };
        const ids = async (query = ""): Promise<string[]> => (await dev.history(query)).items.map((i) => i.workId);

        // 空历史
        expect(await dev.history()).toEqual({items: [], total: 0, nextCursor: null});
        expect((await summary()).readingWorkCount).toBe(0);

        // 推 A 到 D 四本（A 最早），E 不读；A 读到第 2 章，其余第 1 章
        await dev.push([
            {workId: wa!.workId, chapterId: wa!.chapterIds[1]!, updatedAt: now - 4_000, paragraphKey: "pa"},
            {workId: wb!.workId, chapterId: wb!.chapterIds[0]!, updatedAt: now - 3_000},
            {workId: wc!.workId, chapterId: wc!.chapterIds[0]!, updatedAt: now - 2_000},
            {workId: wd!.workId, chapterId: wd!.chapterIds[0]!, updatedAt: now - 1_000},
        ]);

        // 倒序，项是续读项加段落锚点与最近阅读时间；水合与 POST /works/resume 是同一份逻辑
        const all = await dev.history();
        expect(all.items.map((i) => i.workId)).toEqual([wd!.workId, wc!.workId, wb!.workId, wa!.workId]);
        expect(all.total).toBe(4);
        expect(all.nextCursor).toBeNull();
        const itemA = all.items[3]!;
        expect(itemA).toMatchObject({
            workId: wa!.workId,
            title: "历史作品0",
            authorName: "历史笔名",
            chapterId: wa!.chapterIds[1],
            chapterTitle: "历史作品0第2章",
            chapterIndex: 2,
            publishedChapterCount: 3,
            paragraphKey: "pa",
            updatedAt: now - 4_000,
        });
        expect(all.items[0]).toMatchObject({paragraphKey: null, updatedAt: now - 1_000});
        const resume = await novelsJson(novelsPath.worksResume(), {
            method: "POST",
            body: {items: all.items.map((i) => ({workId: i.workId, chapterId: i.chapterId}))},
        });
        const stripped = all.items.map(({paragraphKey: _p, updatedAt: _u, ...rest}) => rest);
        expect((resume.body as {items: unknown[]}).items).toEqual(stripped);

        // 分页：游标写法同书架
        const page1 = await dev.history("?limit=3");
        expect(page1.items.map((i) => i.workId)).toEqual([wd!.workId, wc!.workId, wb!.workId]);
        expect(page1.total).toBe(4);
        expect(page1.nextCursor).not.toBeNull();
        const page2 = await dev.history(`?limit=3&cursor=${encodeURIComponent(page1.nextCursor!)}`);
        expect(page2.items.map((i) => i.workId)).toEqual([wa!.workId]);
        expect(page2.nextCursor).toBeNull();
        expect((await novelsJson(`${novelsPath.meReadingHistory()}?limit=0`, {jar: reader.jar})).status).toBe(400);
        expect((await novelsJson(`${novelsPath.meReadingHistory()}?limit=51`, {jar: reader.jar})).status).toBe(400);

        // 书架里的“读到第几章”与资料页的“在读作品”接上
        for (const w of [wa!, wc!, we!]) expect((await novelsJson(novelsPath.meBookshelfItem(w.workId), {method: "PUT", jar: reader.jar})).status).toBe(204);
        expect(await shelf()).toEqual(
            new Map([
                [we!.workId, null],
                [wc!.workId, 1],
                [wa!.workId, 2],
            ]),
        );
        expect((await summary()).readingWorkCount).toBe(4);

        // 不可见的作品与章：不出现、不计入 total，同步拉取仍原样带着；恢复后回来
        expect((await novelsJson(novelsPath.work(wa!.workId), {method: "PATCH", jar: writer.jar, body: {visibility: "draft"}})).status).toBe(200);
        expect((await novelsJson(novelsPath.adminWorkRemove(wb!.workId), {method: "POST", jar: adminNovelsJar, body: {reason: "阅读历史合同测试"}})).status).toBe(200);
        expect((await novelsJson(novelsPath.chapterUnpublish(wc!.chapterIds[0]!), {method: "POST", jar: writer.jar, body: {}})).status).toBe(200);
        expect(await ids()).toEqual([wd!.workId]);
        expect((await dev.history()).total).toBe(1);
        expect(await ids("?limit=1")).toEqual([wd!.workId]);
        expect((await dev.history("?limit=1")).nextCursor).toBeNull();
        expect((await summary()).readingWorkCount).toBe(1);
        expect((await dev.sync()).positions.map((p) => p.workId).sort()).toEqual([wa!.workId, wb!.workId, wc!.workId, wd!.workId].sort());
        // 书架里 C 的章已不在已发布章里：读到第几章为 null；A 作品不可见整条不出现
        expect(await shelf()).toEqual(
            new Map([
                [we!.workId, null],
                [wc!.workId, null],
            ]),
        );
        expect((await novelsJson(novelsPath.work(wa!.workId), {method: "PATCH", jar: writer.jar, body: {visibility: "public"}})).status).toBe(200);
        expect((await novelsJson(novelsPath.adminWorkRestore(wb!.workId), {method: "POST", jar: adminNovelsJar})).status).toBe(200);
        expect(await ids()).toEqual([wd!.workId, wb!.workId, wa!.workId]);
        // 已发布章被删除或撤回后位置作废，重新发布后位置又指向它
        expect((await novelsJson(novelsPath.chapterPublish(wc!.chapterIds[0]!), {method: "POST", jar: writer.jar, body: {expectedDraftVersion: 2}})).status).toBe(201);
        expect(await ids()).toEqual([wd!.workId, wc!.workId, wb!.workId, wa!.workId]);

        // 删一条后历史、计数与书架都跟着变；清空后全空
        expect((await dev.remove(wd!.workId)).status).toBe(204);
        expect(await ids()).toEqual([wc!.workId, wb!.workId, wa!.workId]);
        expect((await summary()).readingWorkCount).toBe(3);
        expect((await dev.clear()).status).toBe(204);
        expect(await dev.history()).toEqual({items: [], total: 0, nextCursor: null});
        expect((await summary()).readingWorkCount).toBe(0);
        expect(await shelf()).toEqual(
            new Map([
                [we!.workId, null],
                [wc!.workId, null],
                [wa!.workId, null],
            ]),
        );
    });

    it("阅读同步写入的限流：账号每分钟 60 次，位置、删除与偏好共用一个额度，读取不受限，窗口过后恢复", async () => {
        const reader = await registerNovelsUser("limitreader", "限流读者");
        const dev = readingDevice(reader.jar);
        // 固定窗口按服务端时钟对齐到整分钟：先把时钟推到下一个窗口开头，60 次才不会被分成两个窗口
        const t = await site.advanceClock(1);
        await site.advanceClock(60_000 - (t % 60_000) + 500);

        for (let i = 0; i < 20; i += 1) expect((await dev.remove(`w_limit_${String(i)}`)).status).toBe(204);
        for (let i = 0; i < 20; i += 1) expect((await dev.push([])).status).toBe(200);
        for (let i = 0; i < 20; i += 1) expect((await dev.pushPrefs({}, 1 + i)).status).toBe(200);
        const limited = await dev.clear();
        expect(limited.status).toBe(429);
        expect((limited.body as {error: string}).error).toBe("rate_limited");
        expect(Number(limited.headers.get("retry-after"))).toBeGreaterThanOrEqual(1);
        expect((await dev.push([])).status).toBe(429);
        expect((await dev.remove("w_limit_x")).status).toBe(429);
        expect((await dev.pushPrefs({}, 100)).status).toBe(429);
        // 读取不占额度，也不受限
        expect((await dev.sync()).removals).toHaveLength(20);
        expect((await dev.history()).total).toBe(0);
        // 别的账号不受影响
        const other = readingDevice((await registerNovelsUser("limitother", "限流旁人")).jar);
        expect((await other.remove("w_limit_0")).status).toBe(204);
        // 下一个窗口恢复
        await site.advanceClock(60_000);
        expect((await dev.clear()).status).toBe(204);
    });

    // 书架上限要先有 500 部公开作品并逐个加入，单个用例远超 200 毫秒预算；所以这条放在文件最后，
    // 它建的几百部作品也不会挤占前面用例对公开书库列表的断言。
    it("书架上限：每人至多 500 条，满了回 shelf_full；499 条时两个并发加入至多一个成功", async () => {
        const writer = await registerNovelsUser("bulkwriter", "批量作者");
        const reader = await registerNovelsUser("fullreader", "满架读者");
        const total = NOVELS_LIMITS.bookshelfMax + 1;
        const workIds: string[] = new Array<string>(total);
        await inBatches(Array.from({length: total}, (_, i) => i), 25, async (i) => {
            workIds[i] = await createWorkAs(writer.jar, {title: `批量作品${String(i)}`, visibility: "public"});
        });
        const put = (id: string): Promise<NovelsResponse> => novelsJson(novelsPath.meBookshelfItem(id), {method: "PUT", jar: reader.jar});
        const count = async (): Promise<number> => ((await novelsJson(novelsPath.meSummary(), {jar: reader.jar})).body as {bookshelfCount: number}).bookshelfCount;

        // 先放满 499 条
        const firstBatch = workIds.slice(0, NOVELS_LIMITS.bookshelfMax - 1);
        await inBatches(firstBatch, 25, async (id) => {
            expect((await put(id)).status).toBe(204);
        });
        expect(await count()).toBe(NOVELS_LIMITS.bookshelfMax - 1);

        // 两个并发请求抢最后一个位置：一个 204，一个 409 shelf_full；总数恰好 500，不会超
        const racers = workIds.slice(NOVELS_LIMITS.bookshelfMax - 1);
        const results = await Promise.all(racers.map((id) => put(id)));
        expect(results.map((r) => r.status).sort()).toEqual([204, 409]);
        const rejected = results.find((r) => r.status === 409)!;
        expect((rejected.body as {error: string}).error).toBe("shelf_full");
        expect(await count()).toBe(NOVELS_LIMITS.bookshelfMax);
        const lost = racers[results.findIndex((r) => r.status === 409)]!;

        // 满了之后：新作品仍是 409，已在书架里的重复加入仍是 204
        expect((await put(lost)).status).toBe(409);
        expect((await put(workIds[0]!)).status).toBe(204);

        // 条目数含已不可见作品的条目：作品下架后列表与计数少一条，但名额没有空出来
        expect((await novelsJson(novelsPath.work(workIds[1]!), {method: "PATCH", jar: writer.jar, body: {visibility: "draft"}})).status).toBe(200);
        expect(await count()).toBe(NOVELS_LIMITS.bookshelfMax - 1);
        expect((await put(lost)).status).toBe(409);

        // 移出一条（哪怕作品已不可见）就空出一个名额
        expect((await novelsJson(novelsPath.meBookshelfItem(workIds[1]!), {method: "DELETE", jar: reader.jar})).status).toBe(204);
        expect((await put(lost)).status).toBe(204);
        expect(await count()).toBe(NOVELS_LIMITS.bookshelfMax);
    }, 180_000);

    // 上限的用例要先有 300 多部带已发布章的公开作品，和书架上限一样放在文件最后，建的作品不挤占前面用例对公开书库列表的断言。
    it("阅读位置的行数上限：有效记录至多 300 条，超出丢最旧的且不留标记；标记也计入上限；并发推超出上限的多本不会超", async () => {
        const writer = await registerNovelsUser("capwriter", "上限作者");
        const max = NOVELS_LIMITS.readingPositionsMax;
        const works = await makeReadableWorks(writer.jar, max + 5, "上限作品");
        const now = await site.advanceClock(1_000);
        // 第 i 部的时间递增：编号小的更旧。全在过去，删除标记的时间就是删除时刻的服务端时间
        const past = (i: number): number => now - 100_000 + i;
        const input = (i: number, at: number): PositionInput => ({workId: works[i]!.workId, chapterId: works[i]!.chapterIds[0]!, updatedAt: at});
        const pushRange = async (dev: ReturnType<typeof readingDevice>, from: number, to: number, at: (i: number) => number): Promise<void> => {
            for (let start = from; start < to; start += NOVELS_LIMITS.readingPushItemsMax) {
                const items = Array.from({length: Math.min(NOVELS_LIMITS.readingPushItemsMax, to - start)}, (_, k) => input(start + k, at(start + k)));
                const res = await dev.push(items);
                expect(res.status).toBe(200);
                for (const r of (res.body as PushReadingPositionsResponse).results) expect(r.outcome).toBe("applied");
            }
        };

        // 情形一：放满 300 条，再推第 301 条，最旧的被挤掉，不留删除标记；删除标记与有效记录合计也不超过 300
        const r1 = readingDevice((await registerNovelsUser("capreader1", "上限读者一")).jar);
        await pushRange(r1, 0, max, past);
        expect((await r1.sync()).positions).toHaveLength(max);
        expect(await r1.pushOne(input(max, now))).toBe("applied");
        const full = await r1.sync();
        expect(full.positions).toHaveLength(max);
        expect(full.positions.map((p) => p.workId)).not.toContain(works[0]!.workId);
        expect(full.positions.map((p) => p.workId)).toContain(works[max]!.workId);
        expect(full.removals).toEqual([]);
        // 比现存 300 条都旧的记录写进去马上被淘汰：报 stale 而不是 applied，库里也没有它
        expect(await r1.pushOne(input(0, past(0) - 1_000))).toBe("stale");
        expect((await r1.sync()).positions).toHaveLength(max);
        // 作品 1 删成标记（299 条有效加 1 个标记，共 300），再给一个服务端不认识的作品建标记：合计 301，最旧的标记（作品 1 的）让位
        expect((await r1.remove(works[1]!.workId)).status).toBe(204);
        expect((await r1.sync()).removals.map((r) => r.workId)).toEqual([works[1]!.workId]);
        await site.advanceClock(10);
        expect((await r1.remove("w_extra_marker")).status).toBe(204);
        const squeezed = await r1.sync();
        expect(squeezed.positions).toHaveLength(max - 1);
        expect(squeezed.removals.map((r) => r.workId)).toEqual(["w_extra_marker"]);
        // 有标记在时再推新的有效记录：先让位的仍是标记，有效记录不受影响
        expect(await r1.pushOne(input(max + 1, now))).toBe("applied");
        const afterPush = await r1.sync();
        expect(afterPush.positions).toHaveLength(max);
        expect(afterPush.removals).toEqual([]);

        // 情形二：300 条全部清空成标记（时间在未来 5 分钟内，标记时间按记录自己的时间，彼此不同），再推 1 条有效记录，最旧的标记让位
        const r2 = readingDevice((await registerNovelsUser("capreader2", "上限读者二")).jar);
        await pushRange(r2, 0, max, (i) => now + 10_000 + i * 100);
        expect((await r2.clear()).status).toBe(204);
        const markers = await r2.sync();
        expect(markers.positions).toEqual([]);
        expect(markers.removals).toHaveLength(max);
        expect(await r2.pushOne(input(max, now))).toBe("applied");
        const markersAfter = await r2.sync();
        expect(markersAfter.positions.map((p) => p.workId)).toEqual([works[max]!.workId]);
        expect(markersAfter.removals).toHaveLength(max - 1);
        expect(markersAfter.removals.map((r) => r.workId)).not.toContain(works[0]!.workId);
        expect(markersAfter.removals.map((r) => r.workId)).toContain(works[1]!.workId);

        // 情形三：同一账号同时推超出上限的多本（305 本分 16 个请求并发），最终恰好 300 条，留下的是时间最新的 300 本
        const r3 = readingDevice((await registerNovelsUser("capreader3", "上限读者三")).jar);
        const chunks: PositionInput[][] = [];
        for (let start = 0; start < works.length; start += NOVELS_LIMITS.readingPushItemsMax) {
            chunks.push(works.slice(start, start + NOVELS_LIMITS.readingPushItemsMax).map((_, k) => input(start + k, past(start + k))));
        }
        const responses = await Promise.all(chunks.map((items) => r3.push(items)));
        for (const res of responses) expect(res.status).toBe(200);
        const raced = await r3.sync();
        expect(raced.positions).toHaveLength(max);
        expect(new Set(raced.positions.map((p) => p.workId))).toEqual(new Set(works.slice(works.length - max).map((w) => w.workId)));
        expect(raced.removals).toEqual([]);
    }, 300_000);

    it("升级兼容：按现行格式写进库的会话与进行中的登录照样认", async () => {
        const account = await registerNovelsUser("compatuser", "兼容读者");
        const now = await site.advanceClock(1_000);

        const token = randomBytes(32).toString("base64url");
        seedSession(siteDataDir, {token, userId: account.userId, grantId: grantOf(siteDataDir, account.userId), now});
        const seeded = await novelsJson("/me", {headers: {Cookie: `${NOVELS_SESSION_COOKIE}=${token}`}});
        expect(seeded.status).toBe(200);
        expect((seeded.body as {user: {id: number}}).user.id).toBe(account.userId);

        // 一次登录进行到“已写下流程行、还没回调”时换了版本：回调仍要换得到会话。
        const flow = {state: randomBytes(24).toString("base64url"), bind: randomBytes(24).toString("base64url"), nonce: randomBytes(24).toString("base64url"), verifier: randomBytes(32).toString("base64url")};
        seedOidcFlow(siteDataDir, {...flow, nextPath: "/studio/compat", now});
        const start = await novelsFetch(`${NOVELS_AUTH_PREFIX}/login`, {from: nextIp()});
        const authorizeUrl = new URL(start.headers.get("location")!);
        authorizeUrl.searchParams.set("state", flow.state);
        authorizeUrl.searchParams.set("nonce", flow.nonce);
        authorizeUrl.searchParams.set("code_challenge", createHash("sha256").update(flow.verifier, "ascii").digest("base64url"));
        const back = await step(site.url, account.accountJar, authorizeUrl.toString(), client);
        expect(back.kind).toBe("redirect-back");
        const jar = cookieJar();
        const callback = await novelsFetch(`${back.location.pathname}${back.location.search}`, {jar, from: nextIp(), headers: {Cookie: `${NOVELS_BIND_COOKIE}=${flow.bind}`}});
        expect({status: callback.status, location: callback.headers.get("location")}).toEqual({status: 303, location: "/studio/compat"});
        expect(jar.names()).toContain(NOVELS_SESSION_COOKIE);
        expect((await novelsJson("/me", {jar})).status).toBe(200);
    });

    it("换到的 id_token 对不上这次登录时回 401 错误页，不发会话", async () => {
        const account = await registerNovelsUser("noncereader", "对不上的读者");
        const jar = cookieJar();
        const start = await novelsFetch(`${NOVELS_AUTH_PREFIX}/login`, {jar, from: nextIp()});
        const authorizeUrl = new URL(start.headers.get("location")!);
        replaceFlowNonce(siteDataDir, authorizeUrl.searchParams.get("state")!, "another-nonce");
        const back = await step(site.url, account.accountJar, authorizeUrl.toString(), client);
        const callback = await novelsFetch(`${back.location.pathname}${back.location.search}`, {jar, from: nextIp()});
        expect(callback.status).toBe(401);
        expect(callback.headers.get("content-type")).toContain("text/html");
        expect(callback.text).toContain("重新发起登录");
        expect(jar.names()).not.toContain(NOVELS_SESSION_COOKIE);
    });

    it("登录入口按来源地址限流：每分钟 60 次，超出回 429", async () => {
        const from = "198.51.100.60";
        for (let attempt = 0; attempt < 60; attempt += 1) {
            expect((await novelsFetch(`${NOVELS_AUTH_PREFIX}/login`, {from})).status).toBe(302);
        }
        const limited = await novelsFetch(`${NOVELS_AUTH_PREFIX}/login`, {from});
        expect(limited.status).toBe(429);
        expect((limited.body as {error: string}).error).toBe("rate_limited");
        expect((await novelsFetch(`${NOVELS_AUTH_PREFIX}/login`, {from: "198.51.100.61"})).status).toBe(302);
    });

    it("管理员操作每次实时复核：撤掉管理员角色后立刻进不去，普通读仍用缓存的复核结果", async () => {
        const account = await registerNovelsUser("tempadmin", "临时管理员");
        const setRole = async (role: "user" | "admin"): Promise<void> => {
            const res = await identityRequest(site.url, identityPath.adminUserAction(account.userId, "role"), {method: "POST", jar: adminAccountJar, from: nextIp(), body: {role}});
            expect(res.status).toBe(200);
        };
        await setRole("admin");
        const accountJar = cookieJar();
        expect((await login(site.url, "tempadmin", PASSWORD, {jar: accountJar, from: nextIp()})).status).toBe(200);
        const jar = await loginToNovelsViaOidc(accountJar, "/admin");
        expect((await novelsJson("/admin/audit-logs", {jar})).status).toBe(200);
        await setRole("user");
        expect((await novelsJson("/me", {jar})).status).toBe(200);
        expect([401, 403]).toContain((await novelsJson("/admin/audit-logs", {jar})).status);
    });

    // 重启服务换条款版本，放在最后：之后的用例都会撞上“要补交同意”。
    it("条款升级后复核回 403 consent_required，本地会话保留", async () => {
        const account = await registerNovelsUser("consentreader", "待补签读者");
        const nextTerms = "2027-01-01";
        await site.stop();
        await writeFile(join(novelsWebStub, "legal-manifest.json"), JSON.stringify({schema: "nbook.site-legal-manifest/v1", termsVersion: nextTerms}), "utf8");
        site = await sandbox.start({dataDir: siteDataDir, env: {...siteEnv, NB_SITE_IDENTITY_TERMS_VERSION: nextTerms}});
        await site.ready();
        await site.advanceClock(86_400_000);
        for (let attempt = 0; attempt < 2; attempt += 1) {
            const res = await novelsJson("/me", {jar: account.jar});
            expect(res.status).toBe(403);
            expect((res.body as {error: string}).error).toBe("consent_required");
        }
        expect(account.jar.names()).toContain(NOVELS_SESSION_COOKIE);
    }, 30_000);
});
