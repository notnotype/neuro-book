/**
 * 官方小说站与评论系统黑盒合同测试（`site.novels`、`site.novels-comments`）：
 * 仅经真实 `nb-site` 进程与 HTTP 接口验证端到端行为，不导入任何被测实现包。
 */

import {beforeAll, describe, expect, it} from "bun:test";
import {mkdir, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {IDENTITY_PATHS, identityPath, type RegistrationCodeItem} from "@notnotype/nb-site-identity-contract";
import {NOVELS_API_PREFIX, NOVELS_AUTH_PREFIX, novelsPath} from "@notnotype/nb-site-novels-contract";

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
    const buf = new Uint8Array(8 + 25 + 12);
    buf.set([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a], 0);
    buf.set([0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52], 8);
    const view = new DataView(buf.buffer);
    view.setUint32(16, width, false);
    view.setUint32(20, height, false);
    buf[24] = 8;
    buf[25] = 2;
    buf.set([0, 0, 0, 0, 0x49, 0x45, 0x4e, 0x44, 0xae, 0x42, 0x60, 0x82], 33);
    return buf;
}

async function registerNormalUser(code: string, username: string, email: string): Promise<{jar: CookieJar; userId: number}> {
    const jar = cookieJar();
    const res = await identityRequest(site.url, IDENTITY_PATHS.register, {
        method: "POST",
        jar,
        from: nextIp(),
        body: {
            registrationCode: code,
            username,
            email,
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
                title: "风雪夜归人",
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
        expect(sharePath1).toContain(`/w/${work.id}?key=`);

        // 读者无票看 unlisted -> 404
        const anonJar = cookieJar();
        expect((await novelsJson(novelsPath.work(work.id), {jar: anonJar})).status).toBe(404);

        // 经 /w/:workId?key= 兑换凭证 -> 303 + no-store + no-referrer + 下发 unlisted Cookie
        const exchange = await novelsFetch(sharePath1, {jar: anonJar});
        expect(exchange.status).toBe(303);
        expect(exchange.headers.get("location")).toBe(`/w/${work.id}`);
        expect(exchange.headers.get("cache-control")).toContain("no-store");
        expect(exchange.headers.get("referrer-policy")).toBe("no-referrer");

        // 携票即可读作品与封面
        expect((await novelsJson(novelsPath.work(work.id), {jar: anonJar})).status).toBe(200);
        const coverGet = await novelsFetch(`${NOVELS_API_PREFIX}${novelsPath.workCover(work.id)}`, {jar: anonJar});
        expect(coverGet.status).toBe(200);
        expect(coverGet.headers.get("cache-control")).toContain("no-store");

        // 轮换 unlisted 链接后旧凭证立即失效
        const rotate = await novelsJson(novelsPath.workUnlistedRotate(work.id), {
            method: "POST",
            jar: authorNovelsJar,
            body: {},
        });
        expect(rotate.status).toBe(200);
        expect((rotate.body as {unlistedSharePath: string}).unlistedSharePath).not.toBe(sharePath1);
        expect((await novelsJson(novelsPath.work(work.id), {jar: anonJar})).status).toBe(404);
        // 公开作品后进入书库列表、SEO/OG 页与 sitemap
        const toPublic = await novelsJson(novelsPath.work(work.id), {
            method: "PATCH",
            jar: authorNovelsJar,
            body: {visibility: "public"},
        });
        expect(toPublic.status).toBe(200);

        const list = await novelsJson("/works");
        expect(list.status).toBe(200);
        expect((list.body as {items: Array<{id: string}>}).items.some((w) => w.id === work.id)).toBe(true);

        const seoHtml = await novelsFetch(`/w/${work.id}`);
        expect(seoHtml.status).toBe(200);
        expect(seoHtml.text).toContain("风雪夜归人");
        expect(seoHtml.text).toContain('property="og:title"');

        const robots = await novelsFetch("/robots.txt");
        expect(robots.status).toBe(200);
        expect(robots.text).toContain("Sitemap:");

        const sitemap = await novelsFetch("/sitemap.xml");
        expect(sitemap.status).toBe(200);
        expect(sitemap.text).toContain(`/w/${work.id}`);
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

        // 草稿并发版本冲突 -> 409 draft_conflict
        const conflict = await novelsJson(novelsPath.workChapterDraft(workId, chapterId), {
            method: "PUT",
            jar: authorNovelsJar,
            body: {title: "第一章 启程", contentMd: "新内容", expectedDraftVersion: 99},
        });
        expect(conflict.status).toBe(409);

        // 含未闭合批注标签的发布必须 422 malformed_comment_tag
        const badDraft = await novelsJson(novelsPath.workChapterDraft(workId, chapterId), {
            method: "PUT",
            jar: authorNovelsJar,
            body: {title: "第一章 启程", contentMd: '正文<comment body="漏关的秘密">未闭合', expectedDraftVersion: 1},
        });
        expect(badDraft.status).toBe(200);
        const badPub = await novelsJson(novelsPath.workChapterPublish(workId, chapterId), {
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
                await novelsJson(novelsPath.workChapterDraft(workId, chapterId), {
                    method: "PUT",
                    jar: authorNovelsJar,
                    body: {title: "第一章 启程", contentMd: goodMd, expectedDraftVersion: 2},
                })
            ).status,
        ).toBe(200);

        const pub1 = await novelsJson(novelsPath.workChapterPublish(workId, chapterId), {
            method: "POST",
            jar: authorNovelsJar,
            body: {expectedDraftVersion: 3, changeNote: "初版发布"},
        });
        expect(pub1.status).toBe(201);
        const rev1Id = (pub1.body as {revisionId: string; draftVersion: number}).revisionId;
        const dvAfterPub1 = (pub1.body as {draftVersion: number}).draftVersion;

        // 读者读已发布章：绝对不含“绝密剧透不能出站”，包含公开正文
        const read1 = await novelsJson(novelsPath.workChapter(workId, chapterId));
        expect(read1.status).toBe(200);
        expect(read1.text).not.toContain("绝密剧透");
        const blocks1 = (read1.body as {blocks: Array<{paragraphKey: string | null}>}).blocks;
        expect(blocks1.length).toBe(3);
        const p2Key = blocks1[1]!.paragraphKey!;
        const p3Key = blocks1[2]!.paragraphKey!;

        // 读者发书评、章评、段评（p2 & p3）
        const wc = await novelsJson(novelsPath.workComments(workId), {
            method: "POST",
            jar: readerNovelsJar,
            body: {body: "整本书开篇很有味道！"},
        });
        expect(wc.status).toBe(201);

        const cc = await novelsJson(novelsPath.chapterComments(workId, chapterId), {
            method: "POST",
            jar: readerNovelsJar,
            body: {body: "第一章气氛拉满！"},
        });
        expect(cc.status).toBe(201);

        const pc2 = await novelsJson(novelsPath.paragraphComments(workId, chapterId, p2Key), {
            method: "POST",
            jar: readerNovelsJar,
            body: {body: "灯火这一句写绝了", revisionId: rev1Id},
        });
        expect(pc2.status).toBe(201);

        const pc3 = await novelsJson(novelsPath.paragraphComments(workId, chapterId, p3Key), {
            method: "POST",
            jar: readerNovelsJar,
            body: {body: "钟声很震撼", revisionId: rev1Id},
        });
        expect(pc3.status).toBe(201);
        const pc3Id = (pc3.body as {comment: {id: string}}).comment.id;

        // 二级回复（作者回复读者段评，通过段评 POST + parentId）+ 三级回复被拒
        const reply = await novelsJson(novelsPath.paragraphComments(workId, chapterId, p3Key), {
            method: "POST",
            jar: authorNovelsJar,
            body: {body: "谢谢喜欢！", parentId: pc3Id, revisionId: rev1Id},
        });
        expect(reply.status).toBe(201);
        const replyId = (reply.body as {comment: {id: string}}).comment.id;
        expect(
            (
                await novelsJson(novelsPath.paragraphComments(workId, chapterId, p3Key), {
                    method: "POST",
                    jar: readerNovelsJar,
                    body: {body: "不能套娃三级回复", parentId: replyId, revisionId: rev1Id},
                })
            ).status,
        ).toBe(400);

        // 发布 v2：微调第 2 段、删除第 3 段 -> p2 评论保持挂接，p3 评论转 detached
        const v2Md = [
            "夜雨敲打着老旧的青瓦，屋檐滴水不断。",
            "",
            "少年推开木门，望见街角微弱的灯火在寒风中摇曳。",
        ].join("\n");
        expect(
            (
                await novelsJson(novelsPath.workChapterDraft(workId, chapterId), {
                    method: "PUT",
                    jar: authorNovelsJar,
                    body: {title: "第一章 启程", contentMd: v2Md, expectedDraftVersion: dvAfterPub1},
                })
            ).status,
        ).toBe(200);
        const pub2 = await novelsJson(novelsPath.workChapterPublish(workId, chapterId), {
            method: "POST",
            jar: authorNovelsJar,
            body: {expectedDraftVersion: dvAfterPub1 + 1, migrationMode: "auto"},
        });
        expect(pub2.status).toBe(201);
        expect((pub2.body as {detachedCount: number}).detachedCount).toBe(1);
        const dvAfterPub2 = (pub2.body as {draftVersion: number}).draftVersion;

        // 段评计数仅剩 p2
        const counts = await novelsJson(novelsPath.chapterParagraphCounts(workId, chapterId));
        expect(counts.status).toBe(200);
        expect((counts.body as {counts: Record<string, number>}).counts[p2Key]).toBe(1);
        expect((counts.body as {counts: Record<string, number>}).counts[p3Key]).toBeUndefined();

        // 历史评论区可见 p3 脱钩评论
        const detached = await novelsJson(novelsPath.chapterDetachedComments(workId, chapterId));
        expect(detached.status).toBe(200);
        expect((detached.body as {items: Array<{id: string}>}).items.some((c) => c.id === pc3Id)).toBe(true);

        // 一键回滚到 v1 -> p3 评论自动安全复挂
        const rb = await novelsJson(novelsPath.workChapterRollback(workId, chapterId, rev1Id), {
            method: "POST",
            jar: authorNovelsJar,
            body: {expectedDraftVersion: dvAfterPub2},
        });
        expect(rb.status).toBe(201);
        expect((rb.body as {reattachedCount: number}).reattachedCount).toBe(1);
        const countsAfterRb = await novelsJson(novelsPath.chapterParagraphCounts(workId, chapterId));
        expect((countsAfterRb.body as {counts: Record<string, number>}).counts[p3Key]).toBe(2); // 顶层 + 1 条回复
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
        const impRes = await novelsFetch(`${NOVELS_API_PREFIX}${novelsPath.workImports(workId)}`, {
            method: "POST",
            jar: authorNovelsJar,
            body: form,
        });
        expect(impRes.status).toBe(201);
        const imp = impRes.body as {importId: string; items: Array<{id: string; title: string}>};
        expect(imp.items.length).toBe(3);

        const commitRes = await novelsJson(novelsPath.workImportCommit(workId, imp.importId), {
            method: "POST",
            jar: authorNovelsJar,
            body: {
                expectedTocVersion: 1,
                initialStatus: "published",
                items: [{itemId: imp.items[0]!.id, exclude: true}],
            },
        });
        expect(commitRes.status).toBe(201);
        expect((commitRes.body as {createdChapterIds: string[]}).createdChapterIds.length).toBe(2);

        // 2. 普通读者调管理员接口被 403 拒绝
        const nonAdmin = await novelsJson(novelsPath.adminWorkRemove(workId), {
            method: "POST",
            jar: readerNovelsJar,
            body: {reason: "越权尝试"},
        });
        expect(nonAdmin.status).toBe(403);

        // 3. 管理员下架作品 -> 读者 404，作者不可自行改 visibility -> 管理员恢复 -> 写入审计日志
        const removeRes = await novelsJson(novelsPath.adminWorkRemove(workId), {
            method: "POST",
            jar: adminNovelsJar,
            body: {reason: "合规审查下架测试"},
        });
        expect(removeRes.status).toBe(200);
        expect((await novelsJson(novelsPath.work(workId))).status).toBe(404);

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
        expect((await novelsJson(novelsPath.work(workId))).status).toBe(200);

        const logs = await novelsJson("/admin/audit-logs", {jar: adminNovelsJar});
        expect(logs.status).toBe(200);
        const actions = (logs.body as {items: Array<{action: string; targetId: string}>}).items
            .filter((x) => x.targetId === workId)
            .map((x) => x.action);
        expect(actions).toContain("work.remove");
        expect(actions).toContain("work.restore");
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
});
