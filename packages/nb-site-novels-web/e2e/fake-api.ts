/**
 * 假接口：`page.route` 截下页面发往 `/api/` 与 `/auth/` 的请求，按合同的形状回答。每个回应按合同包的 schema 核对，对不上记进
 * `contractViolations`；没准备的请求记进 `unexpected`。两者在用例结束时断言为空，免得页面多发了请求或假数据走样而场景照样通过。
 */

import {
    AdminWorkListResponse,
    AuthorPageResponse,
    AuthorProfileResponse,
    BookshelfListResponse,
    BookshelfStateResponse,
    ChapterDraftResponse,
    CommentListResponse,
    CommentRepliesResponse,
    CreatedCommentResponse,
    CreateParagraphCommentRequest,
    CreateWorkOrChapterCommentRequest,
    HiddenCommentListResponse,
    MeResponse,
    MeSummaryResponse,
    MyCommentListResponse,
    NOVELS_ERROR_STATUS,
    NovelsErrorBody,
    NovelsMetaResponse,
    ParagraphCountsResponse,
    PublicChapterResponse,
    PublishChapterResponse,
    PushReaderPrefsRequest,
    PushReaderPrefsResponse,
    PushReadingPositionsRequest,
    PushReadingPositionsResponse,
    ReadingHistoryResponse,
    ReadingResumeRequest,
    ReadingResumeResponse,
    ReadingSyncResponse,
    TocResponse,
    UpdateAuthorProfileRequest,
    WorkDetail,
    WorkListResponse,
    type AnchorState,
    type AuthorSummary,
    type CommentReplyItem,
    type CommentTargetType,
    type CommentThreadItem,
    type NovelsErrorCode,
    type PlaceholderReason,
    type ReadingResumeItem,
    type RenderedBlock,
    type SyncedReaderPrefs,
    type SyncedReadingPosition,
} from "@notnotype/nb-site-novels-contract";
import type {Page, Route} from "@playwright/test";
import type {TSchema} from "typebox";
import {Value} from "typebox/value";

export type FakeSession = "anonymous" | "user" | "admin" | "consent_required" | "unavailable";

/** 假接口里的一条评论（主楼或回复），字段对应真后端 `comments` 表的可见性与锚点列。 */
export interface FakeComment {
    readonly id: string;
    readonly targetType: CommentTargetType;
    readonly chapterId: string | null;
    /** 段评发表时所在段的键；改稿后段落还在就是当前键，被改写或删除后留着旧键、锚点转为 detached。 */
    paragraphKey: string | null;
    readonly parentId: string | null;
    readonly replyToCommentId: string | null;
    readonly authorId: number;
    readonly body: string;
    readonly originRevisionId: string | null;
    anchorState: AnchorState | null;
    pinned: boolean;
    /** 软删三态：自删、管理员下架、作者隐藏，优先级 deleted > removed > hidden。 */
    state: PlaceholderReason | null;
    readonly createdAt: string;
}

/** 假服务端里一章的草稿（合同 `ChapterDraftResponse` 里用例会读写的字段）。 */
export interface FakeDraft {
    version: number;
    title: string;
    contentMd: string;
    authorNote: string;
}

/** 往假接口里预置一条评论。 */
export interface SeedComment {
    readonly targetType: CommentTargetType;
    readonly chapterId?: string;
    readonly paragraphKey?: string;
    readonly parentId?: string;
    readonly replyToCommentId?: string;
    readonly authorId: number;
    readonly body: string;
    readonly pinned?: boolean;
    readonly state?: PlaceholderReason;
}

/** 被记下来的写请求，断言页面发出了什么。 */
export interface FakeWrite {
    readonly method: string;
    readonly path: string;
    readonly body: unknown;
}

/**
 * 假服务端里属于“这个账号”的数据：书架、阅读位置与删除标记、偏好、作者资料。两台设备（两个浏览器上下文）要看到同一份，
 * 所以它独立于页面，用 `createFakeAccount()` 建一份交给每个上下文的 `fakeNovels(page, session, account)`。
 * 语义对照真后端（Spec `site/novels` 输出 20 到 24）：位置按 `updatedAt` 严格大者胜、相等时服务端胜，删除留软删标记。
 */
export interface FakeAccount {
    /** 作品编号到加入时间（毫秒）。 */
    readonly bookshelf: Map<string, number>;
    /** 作品编号到服务端存的阅读位置。 */
    readonly positions: Map<string, SyncedReadingPosition>;
    /** 作品编号到删除时刻（毫秒）：另一台设备据此删掉比它旧的本机记录。 */
    readonly removals: Map<string, number>;
    prefs: SyncedReaderPrefs | null;
    /** 笔名；null 表示没设，对外名取账号显示名。 */
    penName: string | null;
    bio: string;
}

export function createFakeAccount(): FakeAccount {
    return {bookshelf: new Map(), positions: new Map(), removals: new Map(), prefs: null, penName: null, bio: ""};
}

/** 打开后对应的写接口回 503，用来走“失败后回滚或提示”的分支。 */
export interface FakeFailures {
    /** `PUT`、`DELETE me/bookshelf/:workId`。 */
    shelfWrite: boolean;
    /** `DELETE me/reading-positions[/:workId]`。 */
    historyDelete: boolean;
    /** `PATCH me/author-profile`。 */
    authorSave: boolean;
}

export interface FakeNovels {
    session: FakeSession;
    /** 这个账号在假服务端里的数据；多个上下文共用同一份时是同一个对象。 */
    readonly account: FakeAccount;
    readonly fail: FakeFailures;
    /** 打开后 `PUT me/bookshelf/:workId`（加入还不在书架上的作品）回 409 `shelf_full`。 */
    shelfFull: boolean;
    /** 用户中心列表与作者主页作品列表的单页条数上限（请求的 `limit` 更大时按它截）；缺省 20，调小就能走“加载更多”。 */
    pageSize: number;
    /** 预置书架：按给定顺序从新到旧排。 */
    seedBookshelf(workIds: readonly string[]): void;
    /** 当前账号的昵称：顶栏的宽度随它变。 */
    displayName: string;
    /** 当前账号的编号。缺省是作品作者本人（1）：能置顶、隐藏别人的评论；读者用别的编号，例如 2。 */
    userId: number;
    /** 打开后保存草稿回 503。 */
    draftSaveFails: boolean;
    /** 非 null 时保存草稿的请求先等它落定再回答：让“保存中”停得住，几何断言才能在这一态上量。 */
    draftSaveGate: Promise<void> | null;
    /**
     * 两章的服务端草稿（`c_1`、`c_2`）：用例开页前可改 `contentMd`，开页后读它就是“服务端此刻存着的稿”。
     * 保存（`PUT`）按合同核对 `expectedDraftVersion`，对不上回 409 `draft_conflict`；保存成功版本加一。
     */
    readonly drafts: Record<"c_1" | "c_2", FakeDraft>;
    /** 模拟另一个标签页先保存了这一章：草稿换成 `contentMd`、版本加一，本页手里的版本从此过期。 */
    remoteSave(chapterId: "c_1" | "c_2", contentMd: string): void;
    /** 非 null 时发布本章回这个错误码（例如 `malformed_comment_tag`）；成功发布时为 null。 */
    publishFails: NovelsErrorCode | null;
    /** 打开后首页“继续阅读”的批量水合回 503。 */
    resumeUnavailable: boolean;
    /** 书库列表还要失败几次：大于 0 时 `GET works` 回 503 并减一，减到 0 后恢复正常，用来走错误态与重试。 */
    worksFailures: number;
    /** 打开后书库列表里多一部标题与副标题含同一个词的作品（`EXTRA_WORK`）；默认关，免得改变其余用例数的作品数。 */
    extraWork: boolean;
    /** 阅读页的章节用 40 段正文：手机上放不下一屏，才有滚动与位置可测。 */
    longChapters: boolean;
    /** 按章替换正文块；没给的章用缺省正文。块 HTML 是已净化的形状（合同 `RenderedBlock`）。 */
    readonly blocksOverride: Record<string, readonly RenderedBlock[]>;
    /** `方法 路径?查询串`，查询串是解码后的。 */
    readonly requests: string[];
    /** 非 GET 请求的方法、路径与请求体。 */
    readonly writes: FakeWrite[];
    readonly unexpected: string[];
    readonly contractViolations: string[];
    readonly comments: FakeComment[];
    /** 预置一条评论，返回它的编号。评论的作者编号 1 是作品作者，2 与 3 是读者。 */
    seedComment(comment: SeedComment): string;
    /** 作者改稿重新发布：章的当前修订换成 `revisionId`；`dropParagraphKeys` 里的段落在新修订里不存在，其上的段评转为脱钩。 */
    publishRevision(chapterId: string, revisionId: string, dropParagraphKeys?: readonly string[]): void;
}

const AUTHOR = {id: 1, username: "linqing", displayName: "林青"};
/** 评论里的其他人；当前账号的资料按 `fake.userId` 与 `fake.displayName` 现算。 */
const PEOPLE: Readonly<Record<number, AuthorSummary>> = {
    1: AUTHOR,
    2: {id: 2, username: "reader_jia", displayName: "读者甲"},
    3: {id: 3, username: "reader_yi", displayName: "读者乙"},
};
/** 与真后端一致：主楼下最多预览三条回复，列表单页大小。 */
const REPLIES_PREVIEW_LIMIT = 3;
const PAGE_LIMIT = 20;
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

/** 标题与副标题都含“夜航”、简介不含：搜“夜航”时只有标题能被标亮（卡面上没有副标题）。只出现在书库列表里。 */
const EXTRA_WORK = {...WORKS[0]!, id: "w_9", title: "夜航船", subtitle: "夜航补记", synopsis: "一艘只在无月的晚上靠岸的船。", tags: ["奇幻"]};

const detailOf = (workId: string): unknown => WORKS.find((work) => work.id === workId);

/** 作者主页“最近更新”排序下的作品顺序（WORKS 的下标，新的在前）；故意与字数顺序不同，两种排序才看得出区别。 */
const UPDATED_ORDER = [2, 0, 5, 1, 7, 3, 6, 4] as const;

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

/** 40 段正文：段与段之间足够长，390 宽的屏上放不下一屏。 */
const LONG_PARAGRAPHS = Array.from({length: 40}, (_, index) => `第${String(index + 1)}段。${PARAGRAPHS[index % PARAGRAPHS.length]!}${PARAGRAPHS[(index + 1) % PARAGRAPHS.length]!}`);

const paragraphBlocks = (texts: readonly string[]): RenderedBlock[] =>
    texts.map((text, blockIndex) => ({blockIndex, paragraphKey: `p_${blockIndex}`, commentable: true, blockType: "paragraph", renderedHtml: `<p>${text}</p>`}));

const draftOf = (chapterId: string, draft: FakeDraft): unknown => ({
    chapterId,
    workId: "w_1",
    volumeId: "v_1",
    status: "published",
    title: draft.title,
    kind: "chapter",
    contentMd: draft.contentMd,
    authorNote: draft.authorNote,
    draftVersion: draft.version,
    publishedRevisionId: `rev_${chapterId.slice(2)}`,
    latestRevisionId: `rev_${chapterId.slice(2)}`,
    updatedAt: NOW,
});

export async function fakeNovels(page: Page, session: FakeSession = "anonymous", account: FakeAccount = createFakeAccount()): Promise<FakeNovels> {
    const comments: FakeComment[] = [];
    const revisions: Record<string, {id: string; dropped: ReadonlySet<string>}> = {
        c_1: {id: "rev_1", dropped: new Set()},
        c_2: {id: "rev_2", dropped: new Set()},
    };
    let commentSeq = 0;
    const fake: FakeNovels = {
        session,
        account,
        fail: {shelfWrite: false, historyDelete: false, authorSave: false},
        shelfFull: false,
        pageSize: 20,
        seedBookshelf(workIds) {
            workIds.forEach((workId, index) => account.bookshelf.set(workId, Date.parse(NOW) - index * 60_000));
        },
        displayName: AUTHOR.displayName,
        userId: AUTHOR.id,
        draftSaveFails: false,
        draftSaveGate: null,
        drafts: {
            c_1: {version: 2, title: "第一章 雾起", contentMd: PARAGRAPHS.join("\n\n"), authorNote: ""},
            c_2: {version: 2, title: "第二章 渡口", contentMd: "渡口的船夫不说话。\n\n他只在收钱的时候点一下头。", authorNote: ""},
        },
        remoteSave(chapterId, contentMd) {
            const remote = fake.drafts[chapterId];
            remote.contentMd = contentMd;
            remote.version += 1;
        },
        publishFails: null,
        resumeUnavailable: false,
        worksFailures: 0,
        extraWork: false,
        longChapters: false,
        blocksOverride: {},
        requests: [],
        writes: [],
        unexpected: [],
        contractViolations: [],
        comments,
        seedComment(seed) {
            commentSeq += 1;
            const id = `cmt_${String(commentSeq)}`;
            comments.push({
                id,
                targetType: seed.targetType,
                chapterId: seed.chapterId ?? null,
                paragraphKey: seed.paragraphKey ?? null,
                parentId: seed.parentId ?? null,
                replyToCommentId: seed.replyToCommentId ?? null,
                authorId: seed.authorId,
                body: seed.body,
                originRevisionId: seed.targetType === "paragraph" && seed.parentId === undefined ? (revisions[seed.chapterId ?? ""]?.id ?? null) : null,
                anchorState: seed.targetType === "paragraph" && seed.parentId === undefined ? "attached" : null,
                pinned: seed.pinned ?? false,
                state: seed.state ?? null,
                createdAt: new Date(Date.parse(NOW) + commentSeq * 60_000).toISOString(),
            });
            return id;
        },
        publishRevision(chapterId, revisionId, dropParagraphKeys = []) {
            revisions[chapterId] = {id: revisionId, dropped: new Set(dropParagraphKeys)};
            for (const comment of comments) {
                if (comment.chapterId === chapterId && comment.targetType === "paragraph" && comment.anchorState === "attached" && dropParagraphKeys.includes(comment.paragraphKey ?? "")) comment.anchorState = "detached";
            }
        },
    };

    const reply = async (route: Route, schema: TSchema, body: unknown, status = 200): Promise<void> => {
        if (!Value.Check(schema, body)) fake.contractViolations.push(`${route.request().url()}: ${JSON.stringify([...Value.Errors(schema, body)].slice(0, 3))}`);
        await route.fulfill({status, contentType: "application/json; charset=utf-8", body: JSON.stringify(body)});
    };
    const fail = (route: Route, status: number, error: NovelsErrorCode, details?: Record<string, unknown>): Promise<void> =>
        reply(route, NovelsErrorBody, {error, message: "", ...(details === undefined ? {} : {details})}, status);
    const noContent = (route: Route): Promise<void> => route.fulfill({status: 204});

    const authorOf = (id: number): AuthorSummary => (id === fake.userId ? {id, username: PEOPLE[id]?.username ?? "me", displayName: fake.displayName} : (PEOPLE[id] ?? {id, username: `user_${String(id)}`, displayName: `用户${String(id)}`}));

    /** 作品作者（账号 1）的对外名：设了笔名取笔名，否则取账号显示名。 */
    const publicName = (): string => account.penName ?? AUTHOR.displayName;
    /** 作品里的作者对外名跟笔名走；评论署名仍是账号显示名，不经过这里。 */
    const withPublicAuthor = <T extends {author: AuthorSummary}>(work: T): T => ({...work, author: {...work.author, displayName: publicName()}});
    const pageOf = <T>(all: readonly T[], cursor: string | null, limit: string | null): {items: T[]; total: number; nextCursor: string | null} => {
        const offset = cursor === null ? 0 : Number(cursor);
        const size = Math.min(limit === null ? PAGE_LIMIT : Number(limit), fake.pageSize);
        return {items: all.slice(offset, offset + size), total: all.length, nextCursor: offset + size < all.length ? String(offset + size) : null};
    };
    const chapterIndexOf = (workId: string, chapterId: string): number | null => {
        const index = (tocOf(workId) as {chapters: {id: string}[]}).chapters.findIndex((chapter) => chapter.id === chapterId);
        return index < 0 ? null : index + 1;
    };
    /** 我的评论：自己发的、仍可见的评论与回复，新的在前。 */
    const myComments = (): FakeComment[] =>
        comments.filter((comment) => comment.authorId === fake.userId && comment.state === null).sort((a, b) => b.createdAt.localeCompare(a.createdAt));

    // ---- 正文 ----

    const bodyTexts = (): readonly string[] => (fake.longChapters ? LONG_PARAGRAPHS : PARAGRAPHS);
    const blocksOf = (chapterId: string): RenderedBlock[] => {
        const base = fake.blocksOverride[chapterId] ?? paragraphBlocks(bodyTexts());
        const dropped = revisions[chapterId]?.dropped ?? new Set<string>();
        // 改稿删掉的段落：新修订里没有这个块（同真后端发布后旧段落键查不到的可观察结果）。
        return base.filter((block) => block.paragraphKey === null || !dropped.has(block.paragraphKey));
    };
    const chapterOf = (chapterId: string): unknown => ({
        id: chapterId,
        workId: "w_1",
        volumeId: "v_1",
        title: chapterId === "c_1" ? "第一章 雾起" : "第二章 渡口",
        kind: "chapter",
        revisionId: revisions[chapterId]!.id,
        versionNo: 1,
        wordCount: 1600,
        authorNote: "",
        publishedAt: NOW,
        updatedAt: NOW,
        prevChapterId: chapterId === "c_1" ? null : "c_1",
        nextChapterId: chapterId === "c_1" ? "c_2" : null,
        blocks: blocksOf(chapterId),
    });

    // ---- 评论（形状与可见性规则对照 `nb-site-novels/src/comments/routes.ts`） ----

    const byId = (id: string): FakeComment | undefined => comments.find((comment) => comment.id === id);
    const visibleReplies = (parentId: string): FakeComment[] => comments.filter((comment) => comment.parentId === parentId && comment.state === null);
    const replyOf = (comment: FakeComment): CommentReplyItem => {
        const target = comment.replyToCommentId === null ? undefined : byId(comment.replyToCommentId);
        // 被回复的目标已不可见时不泄露它的作者。
        const targetVisible = target !== undefined && target.state === null;
        return {
            id: comment.id,
            parentId: comment.parentId!,
            replyToCommentId: targetVisible ? target.id : null,
            replyToAuthor: targetVisible ? authorOf(target.authorId) : null,
            author: authorOf(comment.authorId),
            body: comment.body,
            createdAt: comment.createdAt,
        };
    };
    const threadOf = (comment: FakeComment): CommentThreadItem => {
        const replies = visibleReplies(comment.id);
        const placeholder = comment.state !== null;
        return {
            id: comment.id,
            workId: "w_1",
            chapterId: comment.chapterId,
            targetType: comment.targetType,
            isPlaceholder: placeholder,
            placeholderReason: comment.state,
            author: placeholder ? null : authorOf(comment.authorId),
            body: placeholder ? null : comment.body,
            pinned: !placeholder && comment.pinned,
            anchorState: comment.anchorState,
            currentParagraphKey: comment.anchorState === "attached" ? comment.paragraphKey : null,
            originRevisionId: comment.originRevisionId,
            originParagraphKey: comment.targetType === "paragraph" ? comment.paragraphKey : null,
            anchorQuote: comment.targetType === "paragraph" ? (bodyTexts()[Number((comment.paragraphKey ?? "").slice(2))]?.slice(0, 80) ?? null) : null,
            replyCount: replies.length,
            repliesPreview: replies.slice(0, REPLIES_PREVIEW_LIMIT).map(replyOf),
            createdAt: comment.createdAt,
        };
    };
    /** 主楼列表：置顶在前，其余新的在前；没有可见回复的软删主楼不出现；`total` 数的是可见评论条数。 */
    const listThreads = (candidates: readonly FakeComment[], cursor: string | null): unknown => {
        const rank = (comment: FakeComment): number => (comment.pinned && comment.state === null ? 0 : 1);
        const ordered = candidates
            .filter((comment) => comment.parentId === null && (comment.state === null || visibleReplies(comment.id).length > 0))
            .sort((a, b) => rank(a) - rank(b) || b.createdAt.localeCompare(a.createdAt));
        const offset = cursor === null ? 0 : Number(cursor);
        const total = ordered.reduce((sum, comment) => sum + (comment.state === null ? 1 : 0) + visibleReplies(comment.id).length, 0);
        return {
            items: ordered.slice(offset, offset + PAGE_LIMIT).map(threadOf),
            total,
            nextCursor: offset + PAGE_LIMIT < ordered.length ? String(offset + PAGE_LIMIT) : null,
        };
    };
    const paragraphCounts = (chapterId: string): {counts: Record<string, number>; detachedCount: number} => {
        const counts: Record<string, number> = {};
        let detachedCount = 0;
        for (const thread of comments.filter((comment) => comment.chapterId === chapterId && comment.targetType === "paragraph" && comment.parentId === null)) {
            const contribution = (thread.state === null ? 1 : 0) + visibleReplies(thread.id).length;
            if (contribution === 0) continue;
            if (thread.anchorState === "attached" && thread.paragraphKey !== null) counts[thread.paragraphKey] = (counts[thread.paragraphKey] ?? 0) + contribution;
            else if (thread.anchorState === "detached") detachedCount += contribution;
        }
        return {counts, detachedCount};
    };

    /**
     * 发表主楼或回复（工作、章、段三种目标共用）。校验顺序同真后端：登录、请求体、目标；段评主楼要带当前修订号，
     * 过期回 409 `revision_outdated`。
     */
    /**
     * 首页“继续阅读”的批量水合：按请求里的项在假作品表与目录里查，查不到的作品或章不出现（与真后端一致）；顺序照请求，不重排。
     * `fake.resumeUnavailable` 为真时回 503，用来走接口失败时整条不出现的分支。
     */
    /** 一条阅读位置的水合：作品或章不存在时 null。批量续读与历史页共用。 */
    const resumeItemOf = (workId: string, chapterId: string): ReadingResumeItem | null => {
        const work = WORKS.find((candidate) => candidate.id === workId);
        const chapters = (tocOf(workId) as {chapters: {id: string; title: string}[]}).chapters;
        const index = chapters.findIndex((chapter) => chapter.id === chapterId);
        if (work === undefined || index < 0) return null;
        return {workId, title: work.title, authorName: publicName(), themeColor: work.themeColor, hasCover: work.hasCover, coverUrl: work.coverUrl, chapterId, chapterTitle: chapters[index]!.title, chapterIndex: index + 1, publishedChapterCount: work.publishedChapterCount};
    };
    const resolveResume = async (route: Route): Promise<void> => {
        const raw = route.request().postDataJSON() as unknown;
        if (!Value.Check(ReadingResumeRequest, raw)) {
            fake.contractViolations.push(`请求体不合合同 ${route.request().url()}: ${JSON.stringify([...Value.Errors(ReadingResumeRequest, raw)].slice(0, 3))}`);
            return fail(route, 400, "bad_request");
        }
        if (fake.resumeUnavailable) return fail(route, 503, "unavailable");
        const items = (raw as ReadingResumeRequest).items.flatMap(({workId, chapterId}) => {
            const item = resumeItemOf(workId, chapterId);
            return item === null ? [] : [item];
        });
        return reply(route, ReadingResumeResponse, {items});
    };

    const createComment = async (route: Route, target: {targetType: CommentTargetType; chapterId: string | null; paragraphKey: string | null}): Promise<void> => {
        if (fake.session !== "user" && fake.session !== "admin") return fail(route, 401, "unauthenticated");
        const raw = route.request().postDataJSON() as unknown;
        const schema = target.targetType === "paragraph" ? CreateParagraphCommentRequest : CreateWorkOrChapterCommentRequest;
        if (!Value.Check(schema, raw)) {
            // 页面发出了合同不允许的请求体：记为违约，不是业务错误。
            fake.contractViolations.push(`请求体不合合同 ${route.request().url()}: ${JSON.stringify([...Value.Errors(schema, raw)].slice(0, 3))}`);
            return fail(route, 400, "bad_request");
        }
        const body = raw as {body: string; revisionId?: string; parentId?: string | null; replyToCommentId?: string | null};
        const parent = body.parentId === undefined || body.parentId === null ? null : byId(body.parentId);
        if (body.parentId !== undefined && body.parentId !== null && (parent === undefined || parent === null || parent.parentId !== null || parent.state !== null)) return fail(route, 400, "comment_target_invalid");
        let anchor: {originRevisionId: string; anchorState: AnchorState} | null = null;
        if (target.targetType === "paragraph" && parent === null) {
            const current = revisions[target.chapterId!]!;
            if (body.revisionId === undefined) return fail(route, 400, "comment_target_invalid");
            if (body.revisionId !== current.id) return fail(route, 409, "revision_outdated", {currentRevisionId: current.id});
            const block = blocksOf(target.chapterId!).find((item) => item.paragraphKey === target.paragraphKey);
            if (block === undefined || !block.commentable) return fail(route, 400, "comment_target_invalid");
            anchor = {originRevisionId: current.id, anchorState: "attached"};
        }
        commentSeq += 1;
        const created: FakeComment = {
            id: `cmt_${String(commentSeq)}`,
            targetType: target.targetType,
            chapterId: target.chapterId,
            paragraphKey: target.paragraphKey,
            parentId: parent?.id ?? null,
            replyToCommentId: parent === null ? null : (body.replyToCommentId ?? null),
            authorId: fake.userId,
            body: body.body.trim(),
            originRevisionId: anchor?.originRevisionId ?? null,
            anchorState: anchor?.anchorState ?? null,
            pinned: false,
            state: null,
            createdAt: new Date(Date.parse(NOW) + commentSeq * 60_000).toISOString(),
        };
        comments.push(created);
        return reply(route, CreatedCommentResponse, {comment: parent === null ? threadOf(created) : replyOf(created)}, 201);
    };

    await page.route(/^https?:\/\/[^/]+\/(?:api|auth)\//u, async (route) => {
        const request = route.request();
        const url = new URL(request.url());
        const method = request.method();
        const call = `${method} ${url.pathname}`;
        fake.requests.push(`${call}${decodeURIComponent(url.search)}`);
        if (method !== "GET") fake.writes.push({method, path: url.pathname.replace(/^\/api\/novels\/v1/u, ""), body: request.postData() === null ? null : (request.postDataJSON() as unknown)});
        const path = url.pathname.replace(/^\/api\/novels\/v1/u, "");
        const signedIn = fake.session === "user" || fake.session === "admin";
        const cursor = url.searchParams.get("cursor");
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
            const me = authorOf(fake.userId);
            return reply(route, MeResponse, {user: {id: me.id, username: me.username, displayName: fake.displayName, role: fake.session}, author: {penName: account.penName, bio: account.bio}});
        }

        // ---- 用户中心（Spec 输出 20 到 23）与同步（输出 21、24）：都要登录 ----
        if (path.startsWith("/me/")) {
            if (!signedIn) return fail(route, 401, "unauthenticated");
            if (method === "GET" && path === "/me/summary") {
                const reading = [...account.positions.values()].filter((position) => resumeItemOf(position.workId, position.chapterId) !== null).length;
                return reply(route, MeSummaryResponse, {bookshelfCount: account.bookshelf.size, readingWorkCount: reading, commentCount: myComments().length, publicWorkCount: fake.userId === AUTHOR.id ? WORKS.length : 0});
            }

            if (method === "GET" && path === "/me/bookshelf") {
                const items = [...account.bookshelf.entries()]
                    .sort((a, b) => b[1] - a[1])
                    .flatMap(([workId, addedAt]) => {
                        const work = WORKS.find((candidate) => candidate.id === workId);
                        if (work === undefined) return [];
                        const position = account.positions.get(workId);
                        return [{
                            workId,
                            title: work.title,
                            authorName: publicName(),
                            authorUsername: work.author.username,
                            themeColor: work.themeColor,
                            hasCover: work.hasCover,
                            coverUrl: work.coverUrl,
                            serialStatus: work.serialStatus,
                            aiDisclosure: work.aiDisclosure,
                            publishedChapterCount: work.publishedChapterCount,
                            lastChapterPublishedAt: work.lastChapterPublishedAt,
                            addedAt: new Date(addedAt).toISOString(),
                            readChapterIndex: position === undefined ? null : chapterIndexOf(workId, position.chapterId),
                        }];
                    });
                return reply(route, BookshelfListResponse, pageOf(items, cursor, url.searchParams.get("limit")));
            }
            if ((match = /^\/me\/bookshelf\/([^/]+)$/u.exec(path))) {
                const workId = decodeURIComponent(match[1]!);
                if (method === "GET") return reply(route, BookshelfStateResponse, {inBookshelf: account.bookshelf.has(workId)});
                if (fake.fail.shelfWrite) return fail(route, 503, "unavailable");
                if (method === "PUT") {
                    if (!WORKS.some((work) => work.id === workId)) return fail(route, 404, "not_found");
                    if (!account.bookshelf.has(workId)) {
                        if (fake.shelfFull) return fail(route, 409, "shelf_full");
                        account.bookshelf.set(workId, Date.now());
                    }
                    return noContent(route);
                }
                if (method === "DELETE") {
                    account.bookshelf.delete(workId);
                    return noContent(route);
                }
            }

            if (method === "GET" && path === "/me/reading-history") {
                const items = [...account.positions.values()]
                    .sort((a, b) => b.updatedAt - a.updatedAt)
                    .flatMap((position) => {
                        const item = resumeItemOf(position.workId, position.chapterId);
                        return item === null ? [] : [{...item, paragraphKey: position.paragraphKey, updatedAt: position.updatedAt}];
                    });
                return reply(route, ReadingHistoryResponse, pageOf(items, cursor, url.searchParams.get("limit")));
            }
            if (method === "GET" && path === "/me/reading-sync") {
                return reply(route, ReadingSyncResponse, {
                    serverTime: Date.now(),
                    positions: [...account.positions.values()],
                    removals: [...account.removals.entries()].map(([workId, removedAt]) => ({workId, removedAt})),
                    prefs: account.prefs,
                });
            }
            if (method === "PUT" && path === "/me/reading-positions") {
                const raw = request.postDataJSON() as unknown;
                if (!Value.Check(PushReadingPositionsRequest, raw)) {
                    fake.contractViolations.push(`请求体不合合同 ${request.url()}: ${JSON.stringify([...Value.Errors(PushReadingPositionsRequest, raw)].slice(0, 3))}`);
                    return fail(route, 400, "bad_request");
                }
                const results = (raw as PushReadingPositionsRequest).items.map((item) => {
                    if (resumeItemOf(item.workId, item.chapterId) === null) return {workId: item.workId, outcome: "skipped" as const};
                    // 晚于服务端当前时间 5 分钟以上的按服务端当前时间记。
                    const updatedAt = Math.min(item.updatedAt, Date.now());
                    const existing = account.positions.get(item.workId);
                    const removedAt = account.removals.get(item.workId);
                    // 严格大者胜，相等时服务端胜；比删除标记旧的也不收。
                    if ((existing !== undefined && existing.updatedAt >= updatedAt) || (removedAt !== undefined && removedAt >= updatedAt)) return {workId: item.workId, outcome: "stale" as const};
                    account.positions.set(item.workId, {...item, updatedAt});
                    account.removals.delete(item.workId);
                    return {workId: item.workId, outcome: "applied" as const};
                });
                return reply(route, PushReadingPositionsResponse, {results});
            }
            if (method === "DELETE" && (path === "/me/reading-positions" || /^\/me\/reading-positions\/[^/]+$/u.test(path))) {
                if (fake.fail.historyDelete) return fail(route, 503, "unavailable");
                const workIds = path === "/me/reading-positions" ? [...account.positions.keys()] : [decodeURIComponent(path.split("/").at(-1)!)];
                for (const workId of workIds) {
                    account.positions.delete(workId);
                    account.removals.set(workId, Date.now());
                }
                return noContent(route);
            }
            if (method === "PUT" && path === "/me/reader-prefs") {
                const raw = request.postDataJSON() as unknown;
                if (!Value.Check(PushReaderPrefsRequest, raw)) {
                    fake.contractViolations.push(`请求体不合合同 ${request.url()}: ${JSON.stringify([...Value.Errors(PushReaderPrefsRequest, raw)].slice(0, 3))}`);
                    return fail(route, 400, "bad_request");
                }
                const next = raw as SyncedReaderPrefs;
                if (account.prefs !== null && account.prefs.updatedAt >= next.updatedAt) return reply(route, PushReaderPrefsResponse, {outcome: "stale"});
                account.prefs = next;
                return reply(route, PushReaderPrefsResponse, {outcome: "applied"});
            }

            if (method === "GET" && path === "/me/comments") {
                const items = myComments().map((comment) => {
                    const chapterIndex = comment.chapterId === null ? null : chapterIndexOf("w_1", comment.chapterId);
                    return {
                        id: comment.id,
                        parentId: comment.parentId,
                        workId: "w_1",
                        workTitle: WORKS[0]!.title,
                        chapterId: comment.chapterId,
                        chapterTitle: chapterIndex === null ? null : (tocOf("w_1") as {chapters: {title: string}[]}).chapters[chapterIndex - 1]!.title,
                        targetType: comment.targetType,
                        anchorQuote: comment.targetType === "paragraph" && comment.parentId === null ? (bodyTexts()[Number((comment.paragraphKey ?? "").slice(2))]?.slice(0, 80) ?? null) : null,
                        body: comment.body,
                        createdAt: comment.createdAt,
                    };
                });
                return reply(route, MyCommentListResponse, pageOf(items, cursor, url.searchParams.get("limit")));
            }
            if (method === "PATCH" && path === "/me/author-profile") {
                if (fake.fail.authorSave) return fail(route, 503, "unavailable");
                const raw = request.postDataJSON() as unknown;
                if (!Value.Check(UpdateAuthorProfileRequest, raw)) {
                    fake.contractViolations.push(`请求体不合合同 ${request.url()}: ${JSON.stringify([...Value.Errors(UpdateAuthorProfileRequest, raw)].slice(0, 3))}`);
                    return fail(route, 400, "bad_request");
                }
                const body = raw as UpdateAuthorProfileRequest;
                if (body.penName !== undefined) account.penName = body.penName === null || body.penName.trim() === "" ? null : body.penName.trim();
                if (body.bio !== undefined) account.bio = body.bio.trim();
                return reply(route, AuthorProfileResponse, {penName: account.penName, bio: account.bio});
            }
        }

        // 作者公开主页：只有 linqing 有公开作品；没有公开作品的账号与不存在的用户名同一个 404，不暴露用户名是否存在。
        if (method === "GET" && (match = /^\/authors\/([^/]+)$/u.exec(path))) {
            if (decodeURIComponent(match[1]!).toLowerCase() !== AUTHOR.username) return fail(route, 404, "not_found");
            return reply(route, AuthorPageResponse, {
                username: AUTHOR.username,
                name: publicName(),
                bio: account.bio,
                workCount: WORKS.length,
                wordCount: WORKS.reduce((sum, work) => sum + work.wordCount, 0),
                lastUpdatedAt: NOW,
            });
        }
        if (method === "GET" && path === "/works") {
            if (fake.worksFailures > 0) {
                fake.worksFailures -= 1;
                return fail(route, 503, "unavailable");
            }
            // 与 Spec 输出 16 一致：只匹配标题、简介与作者显示名（大小写不敏感），副标题与用户名不参与。
            const term = (url.searchParams.get("q") ?? "").toLowerCase();
            const serialStatus = url.searchParams.get("serialStatus");
            const aiDisclosure = url.searchParams.get("aiDisclosure");
            const tag = url.searchParams.get("tag");
            const author = url.searchParams.get("author");
            if (author !== null) {
                // 作者的作品：只有 linqing 有；“最近更新”与“字数”两种排序给出不同的顺序，用来看排序真的重取了。
                const own = author.toLowerCase() === AUTHOR.username ? (url.searchParams.get("sort") === "words" ? [...WORKS].sort((a, b) => b.wordCount - a.wordCount) : UPDATED_ORDER.map((index) => WORKS[index]!)) : [];
                return reply(route, WorkListResponse, pageOf(own.map(withPublicAuthor), cursor, null));
            }
            const items = (fake.extraWork ? [...WORKS, EXTRA_WORK] : WORKS).filter(
                (work) =>
                    [work.title, work.synopsis, work.author.displayName].some((text) => text.toLowerCase().includes(term)) &&
                    (serialStatus === null || work.serialStatus === serialStatus) &&
                    (aiDisclosure === null || work.aiDisclosure === aiDisclosure) &&
                    (tag === null || work.tags.includes(tag)),
            );
            return reply(route, WorkListResponse, {items: items.map(withPublicAuthor), total: items.length, nextCursor: null});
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
        if (method === "GET" && (match = /^\/works\/([^/]+)$/u.exec(path))) {
            const work = detailOf(match[1]!) as (typeof WORKS)[number] | undefined;
            return reply(route, WorkDetail, work === undefined ? work : withPublicAuthor(work));
        }
        if (method === "GET" && (match = /^\/works\/([^/]+)\/toc$/u.exec(path))) return reply(route, TocResponse, tocOf(match[1]!));
        if (method === "POST" && path === "/works/resume") return resolveResume(route);

        // 评论读：工作评论、章评（含脱钩的历史段评）、段评、回复展开、段落评论数。
        if (method === "GET" && /^\/works\/[^/]+\/comments$/u.test(path)) return reply(route, CommentListResponse, listThreads(comments.filter((comment) => comment.targetType === "work"), cursor));
        if (method === "GET" && (match = /^\/chapters\/(c_\d)\/comments$/u.exec(path))) {
            const detached = url.searchParams.get("detached") === "1" || url.searchParams.get("scope") === "detached";
            const own = comments.filter((comment) => comment.chapterId === match![1] && (detached ? comment.targetType === "paragraph" && comment.anchorState === "detached" : comment.targetType === "chapter"));
            return reply(route, CommentListResponse, listThreads(own, cursor));
        }
        if (method === "GET" && (match = /^\/chapters\/(c_\d)\/paragraphs\/([^/]+)\/comments$/u.exec(path))) {
            const key = decodeURIComponent(match[2]!);
            const own = comments.filter((comment) => comment.chapterId === match![1] && comment.targetType === "paragraph" && comment.anchorState === "attached" && comment.paragraphKey === key);
            return reply(route, CommentListResponse, listThreads(own, cursor));
        }
        if (method === "GET" && (match = /^\/comments\/([^/]+)\/replies$/u.exec(path))) {
            const parent = byId(decodeURIComponent(match[1]!));
            if (parent === undefined || parent.parentId !== null) return fail(route, 404, "not_found");
            const replies = visibleReplies(parent.id);
            const offset = cursor === null ? 0 : Number(cursor);
            return reply(route, CommentRepliesResponse, {items: replies.slice(offset, offset + PAGE_LIMIT).map(replyOf), nextCursor: offset + PAGE_LIMIT < replies.length ? String(offset + PAGE_LIMIT) : null});
        }
        if (method === "GET" && (match = /^\/chapters\/(c_\d)$/u.exec(path))) return reply(route, PublicChapterResponse, chapterOf(match[1]!));
        if (method === "GET" && (match = /^\/chapters\/(c_\d)\/paragraph-counts$/u.exec(path))) {
            return reply(route, ParagraphCountsResponse, {revisionId: revisions[match[1]!]!.id, ...paragraphCounts(match[1]!)});
        }

        // 评论写：发表、回复、置顶、隐藏、自删、管理员下架。权限同真后端：置顶与隐藏只给作品作者，自删只给评论作者，下架只给管理员。
        if (method === "POST" && (match = /^\/works\/([^/]+)\/comments$/u.exec(path))) return createComment(route, {targetType: "work", chapterId: null, paragraphKey: null});
        if (method === "POST" && (match = /^\/chapters\/(c_\d)\/comments$/u.exec(path))) return createComment(route, {targetType: "chapter", chapterId: match[1]!, paragraphKey: null});
        if (method === "POST" && (match = /^\/chapters\/(c_\d)\/paragraphs\/([^/]+)\/comments$/u.exec(path))) {
            return createComment(route, {targetType: "paragraph", chapterId: match[1]!, paragraphKey: decodeURIComponent(match[2]!)});
        }
        if ((match = /^\/comments\/([^/]+)(\/pin|\/hide)?$/u.exec(path)) !== null && (method === "POST" || method === "DELETE")) {
            if (!signedIn) return fail(route, 401, "unauthenticated");
            const comment = byId(decodeURIComponent(match[1]!));
            if (comment === undefined) return fail(route, 404, "not_found");
            const isWorkAuthor = fake.userId === AUTHOR.id;
            if (match[2] === undefined) {
                if (method !== "DELETE") return fail(route, 404, "not_found");
                if (comment.authorId !== fake.userId) return fail(route, 403, "forbidden");
                comment.state = "deleted";
                return noContent(route);
            }
            if (!isWorkAuthor) return fail(route, 403, "forbidden");
            if (match[2] === "/pin") {
                if (comment.parentId !== null) return fail(route, 404, "not_found");
                if (method === "POST" && comment.state !== null) return fail(route, 400, "bad_request");
                comment.pinned = method === "POST";
                return noContent(route);
            }
            if (method === "POST") {
                comment.state ??= "hidden";
                comment.pinned = false;
            } else if (comment.state === "hidden") comment.state = null;
            return noContent(route);
        }
        if (method === "POST" && (match = /^\/admin\/comments\/([^/]+)\/remove$/u.exec(path))) {
            if (fake.session !== "admin") return fail(route, 403, "forbidden");
            const comment = byId(decodeURIComponent(match[1]!));
            if (comment === undefined) return fail(route, 404, "not_found");
            if (comment.state === null || comment.state === "hidden") comment.state = "removed";
            comment.pinned = false;
            return noContent(route);
        }
        if ((match = /^\/chapters\/(c_[12])\/draft$/u.exec(path)) && signedIn) {
            const chapterId = match[1] as "c_1" | "c_2";
            const stored = fake.drafts[chapterId];
            if (method === "PUT") {
                if (fake.draftSaveGate !== null) await fake.draftSaveGate;
                if (fake.draftSaveFails) return fail(route, 503, "unavailable");
                const body = request.postDataJSON() as {expectedDraftVersion: number; title: string; contentMd: string; authorNote?: string};
                if (body.expectedDraftVersion !== stored.version) return fail(route, 409, "draft_conflict");
                stored.version += 1;
                stored.title = body.title;
                stored.contentMd = body.contentMd;
                stored.authorNote = body.authorNote ?? stored.authorNote;
            }
            return reply(route, ChapterDraftResponse, draftOf(chapterId, stored));
        }
        if (method === "POST" && (match = /^\/chapters\/(c_[12])\/publish$/u.exec(path)) && signedIn) {
            const chapterId = match[1] as "c_1" | "c_2";
            const stored = fake.drafts[chapterId];
            if (fake.publishFails !== null) return fail(route, NOVELS_ERROR_STATUS[fake.publishFails], fake.publishFails);
            const body = request.postDataJSON() as {expectedDraftVersion: number};
            if (body.expectedDraftVersion !== stored.version) return fail(route, 409, "draft_conflict");
            return reply(route, PublishChapterResponse, {chapterId, revisionId: `rev_${chapterId.slice(2)}`, versionNo: stored.version, wordCount: stored.contentMd.length, draftVersion: stored.version, publishedAt: NOW, detachedCount: 0, reattachedCount: 0});
        }
        fake.unexpected.push(call);
        return fail(route, 404, "not_found");
    });
    return fake;
}
