/**
 * 官方小说站与评论系统黑盒合同测试（`site.novels`、`site.novels-comments`）：
 * 仅经真实 `nb-site` 进程与 HTTP 接口验证端到端行为，不导入任何被测实现包。
 */

import {beforeAll, describe, expect, it} from "bun:test";
import {Value} from "typebox/value";
import {mkdir, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {IDENTITY_PATHS, identityPath, type RegistrationCodeItem} from "@notnotype/nb-site-identity-contract";
import {ImportItemContentResponse, NOVELS_API_PREFIX, NOVELS_AUTH_PREFIX, novelsPagePath, novelsPath} from "@notnotype/nb-site-novels-contract";
import {cookieJar, createAdmin, identityRequest, IDENTITY_SITE_ENV, login, type CookieJar} from "./testing/identity";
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
        site = await sandbox.start({
            dataDir,
            env: {
                ...IDENTITY_SITE_ENV,
                NB_SITE_IDENTITY_TERMS_VERSION: TERMS_VERSION,
                NB_SITE_NOVELS_URL: NOVELS_URL,
                NB_SITE_NOVELS_WEB_DIR: novelsWebDir,
                NB_SITE_NOVELS_OIDC_CLIENT_ID: client.clientId,
                NB_SITE_NOVELS_OIDC_CLIENT_SECRET: client.clientSecret!,
                NB_SITE_NOVELS_SESSION_SECRET: NOVELS_SESSION_SECRET,
                NB_SITE_NOVELS_SESSION_CHECK_TTL_SEC: "60",
            },
        });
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
        const codeRes = await identityRequest(site.url, IDENTITY_PATHS.adminRegistrationCodes, {
            method: "POST",
            jar: adminAccountJar,
            from: nextIp(),
            body: {note: `novels-contract-${username}`, maxUses: 1},
        });
        expect(codeRes.status).toBe(200);
        const account = await registerNormalUser((codeRes.body as RegistrationCodeItem).code, username, `${username}@novels.test`, displayName);
        return loginToNovelsViaOidc(account.jar, "/studio");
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
});
