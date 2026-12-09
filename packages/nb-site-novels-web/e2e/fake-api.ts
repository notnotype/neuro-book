/**
 * 假接口：`page.route` 截下页面发往 `/api/` 与 `/auth/` 的请求，按合同的形状回答。每个回应按合同包的 schema 核对，对不上记进
 * `contractViolations`；没准备的请求记进 `unexpected`。两者在用例结束时断言为空，免得页面多发了请求或假数据走样而场景照样通过。
 */

import {
    AdminWorkListResponse,
    ChapterDraftResponse,
    CommentListResponse,
    HiddenCommentListResponse,
    MeResponse,
    NovelsErrorBody,
    NovelsMetaResponse,
    ParagraphCountsResponse,
    PublicChapterResponse,
    TocResponse,
    WorkDetail,
    WorkListResponse,
} from "@notnotype/nb-site-novels-contract";
import type {Page, Route} from "@playwright/test";
import type {TSchema} from "typebox";
import {Value} from "typebox/value";

export type FakeSession = "anonymous" | "user" | "admin" | "consent_required" | "unavailable";

export interface FakeNovels {
    session: FakeSession;
    /** 当前账号的昵称：顶栏的宽度随它变。 */
    displayName: string;
    /** 打开后保存草稿回 503。 */
    draftSaveFails: boolean;
    /** `方法 路径?查询串`，查询串是解码后的。 */
    readonly requests: string[];
    readonly unexpected: string[];
    readonly contractViolations: string[];
}

const AUTHOR = {id: 1, username: "linqing", displayName: "林青"};
const NOW = "2026-12-05T08:00:00.000Z";

const TITLES = [
    ["青灯录", "夜行记", "一座没有时钟的城，守灯人每晚点亮第七盏灯时，都会少记得一件事。"],
    ["渡口来信", "", "邮差在渡口捡到一封寄给三十年后的信，收信人是他自己。"],
    ["雾港纪事", "上卷", "港口的雾一年散一次。散雾那天回来的船，没有一艘是当年出去的那艘。"],
    ["纸上王国", "", "一个抄书匠发现，他抄错的每一个字都会在城里应验。"],
    ["长夜与盐", "", "盐道上的最后一支商队，和一个不肯天亮的夜晚。"],
    ["第九封缄默", "", "档案馆里编号第九的卷宗，任何读过的人都不愿开口。"],
    ["山中旧约", "", "两个村子之间隔着一条只在冬天出现的路。"],
    ["回声测量员", "", "他的工作是记录这座城市里还没有消失的声音。"],
] as const;

export const WORKS = TITLES.map(([title, subtitle, synopsis], index) => ({
    id: `w_${index + 1}`,
    title,
    subtitle,
    synopsis,
    themeColor: null,
    aiDisclosure: index % 3 === 0 ? "human" as const : "ai_assisted" as const,
    serialStatus: index % 4 === 3 ? "completed" as const : "ongoing" as const,
    visibility: "public" as const,
    commentsEnabled: true,
    tags: index % 2 === 0 ? ["奇幻", "悬疑"] : ["现实"],
    hasCover: false,
    coverUrl: null,
    wordCount: 128_000 - index * 9_000,
    publishedChapterCount: 2,
    lastChapterPublishedAt: NOW,
    tocVersion: 3,
    author: AUTHOR,
    createdAt: "2026-11-01T08:00:00.000Z",
    updatedAt: NOW,
}));

const detailOf = (workId: string): unknown => WORKS.find((work) => work.id === workId);

function tocOf(workId: string): unknown {
    const chapter = (id: string, title: string, sortOrder: number) => ({
        id,
        volumeId: "v_1",
        title,
        kind: "chapter",
        sortOrder,
        status: "published",
        wordCount: 1600,
        publishedAt: NOW,
        publishedRevisionId: `rev_${sortOrder + 1}`,
        latestRevisionId: `rev_${sortOrder + 1}`,
        draftVersion: 2,
    });
    return {
        workId,
        tocVersion: 3,
        volumes: [{id: "v_1", workId, title: "卷一", sortOrder: 0, createdAt: NOW, updatedAt: NOW}],
        chapters: [chapter("c_1", "第一章 雾起", 0), chapter("c_2", "第二章 渡口", 1)],
    };
}

const PARAGRAPHS = [
    "雾是在子时之前漫上来的。守灯人把第七盏灯的灯芯拨了拨，火苗在玻璃罩里站稳，照出街对面那块没有字的招牌。",
    "城里没有钟。人们靠灯认时辰：第一盏亮时收摊，第四盏亮时闭户，第七盏亮时，所有的话都要留到明天再说。",
    "他数过很多次，从城东到城西一共四十九根灯柱，可是今晚数到第五十根的时候，他停住了。",
    "那根柱子上挂着一盏他从没见过的灯，灯下压着一张纸，纸上的字迹是他自己的。",
];

const chapterOf = (chapterId: string): unknown => ({
    id: chapterId,
    workId: "w_1",
    volumeId: "v_1",
    title: chapterId === "c_1" ? "第一章 雾起" : "第二章 渡口",
    kind: "chapter",
    revisionId: chapterId === "c_1" ? "rev_1" : "rev_2",
    versionNo: 1,
    wordCount: 1600,
    authorNote: "",
    publishedAt: NOW,
    updatedAt: NOW,
    prevChapterId: chapterId === "c_1" ? null : "c_1",
    nextChapterId: chapterId === "c_1" ? "c_2" : null,
    blocks: PARAGRAPHS.map((text, blockIndex) => ({blockIndex, paragraphKey: `p_${blockIndex}`, commentable: true, blockType: "paragraph", renderedHtml: `<p>${text}</p>`})),
});

const draftOf = (version: number, title: string, contentMd: string): unknown => ({
    chapterId: "c_1",
    workId: "w_1",
    volumeId: "v_1",
    status: "published",
    title,
    kind: "chapter",
    contentMd,
    authorNote: "",
    draftVersion: version,
    publishedRevisionId: "rev_1",
    latestRevisionId: "rev_1",
    updatedAt: NOW,
});

export async function fakeNovels(page: Page, session: FakeSession = "anonymous"): Promise<FakeNovels> {
    const fake: FakeNovels = {session, displayName: AUTHOR.displayName, draftSaveFails: false, requests: [], unexpected: [], contractViolations: []};
    let draft = {version: 2, title: "第一章 雾起", contentMd: PARAGRAPHS.join("\n\n")};

    const reply = async (route: Route, schema: TSchema, body: unknown, status = 200): Promise<void> => {
        if (!Value.Check(schema, body)) fake.contractViolations.push(`${route.request().url()}: ${JSON.stringify([...Value.Errors(schema, body)].slice(0, 3))}`);
        await route.fulfill({status, contentType: "application/json; charset=utf-8", body: JSON.stringify(body)});
    };
    const fail = (route: Route, status: number, error: string): Promise<void> => reply(route, NovelsErrorBody, {error, message: ""}, status);

    await page.route(/^https?:\/\/[^/]+\/(?:api|auth)\//u, async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        const method = request.method();
        const call = `${method} ${url.pathname}`;
        fake.requests.push(`${call}${decodeURIComponent(url.search)}`);
        const path = url.pathname.replace(/^\/api\/novels\/v1/u, "");
        const signedIn = fake.session === "user" || fake.session === "admin";
        let match: RegExpExecArray | null;

        if (url.pathname === "/auth/login") return route.fulfill({contentType: "text/html; charset=utf-8", body: "<!doctype html><title>登录入口</title><h1>登录入口</h1>"});
        if (url.pathname === "/auth/logout") {
            fake.session = "anonymous";
            return route.fulfill({status: 204});
        }
        if (path === "/meta") {
            return reply(route, NovelsMetaResponse, {siteUrl: "https://neurobook.test", accountUrl: "https://account.neurobook.test", termsUrl: "https://account.neurobook.test/terms", privacyUrl: "https://account.neurobook.test/privacy", novelsUrl: "https://novels.neurobook.test"});
        }
        if (path === "/me") {
            if (fake.session === "consent_required") return fail(route, 403, "consent_required");
            if (fake.session === "unavailable") return fail(route, 503, "unavailable");
            if (!signedIn) return fail(route, 401, "unauthenticated");
            return reply(route, MeResponse, {user: {id: AUTHOR.id, username: AUTHOR.username, displayName: fake.displayName, role: fake.session}});
        }
        if (method === "GET" && path === "/works") {
            const term = url.searchParams.get("q") ?? "";
            const items = WORKS.filter((work) => work.title.includes(term) || work.synopsis.includes(term));
            return reply(route, WorkListResponse, {items, total: items.length, nextCursor: null});
        }
        if (method === "GET" && path === "/admin/works" && fake.session === "admin") {
            const items = WORKS.slice(0, 3).map((work) => ({work, preRemoveVisibility: null, removeReason: null, removedAt: null, removedBy: null}));
            return reply(route, AdminWorkListResponse, {items, nextCursor: null});
        }
        if (method === "GET" && path === "/studio/works") {
            if (!signedIn) return fail(route, 401, "unauthenticated");
            return reply(route, WorkListResponse, {items: WORKS.slice(0, 3), total: 3, nextCursor: null});
        }
        if (method === "GET" && (match = /^\/studio\/works\/[^/]+\/hidden-comments$/u.exec(path))) return reply(route, HiddenCommentListResponse, {items: [], total: 0, nextCursor: null});
        if (method === "GET" && (match = /^\/works\/([^/]+)$/u.exec(path))) return reply(route, WorkDetail, detailOf(match[1]!));
        if (method === "GET" && (match = /^\/works\/([^/]+)\/toc$/u.exec(path))) return reply(route, TocResponse, tocOf(match[1]!));
        if (method === "GET" && /^\/(?:works|chapters)\/[^/]+\/comments$/u.test(path)) return reply(route, CommentListResponse, {items: [], total: 0, nextCursor: null});
        if (method === "GET" && (match = /^\/chapters\/(c_\d)$/u.exec(path))) return reply(route, PublicChapterResponse, chapterOf(match[1]!));
        if (method === "GET" && (match = /^\/chapters\/(c_\d)\/paragraph-counts$/u.exec(path))) {
            return reply(route, ParagraphCountsResponse, {revisionId: match[1] === "c_1" ? "rev_1" : "rev_2", counts: {}, detachedCount: 0});
        }
        if (path === "/chapters/c_1/draft" && signedIn) {
            if (method === "PUT") {
                if (fake.draftSaveFails) return fail(route, 503, "unavailable");
                const body = request.postDataJSON() as {title: string; contentMd: string};
                draft = {version: draft.version + 1, title: body.title, contentMd: body.contentMd};
            }
            return reply(route, ChapterDraftResponse, draftOf(draft.version, draft.title, draft.contentMd));
        }
        fake.unexpected.push(call);
        return fail(route, 404, "not_found");
    });
    return fake;
}
