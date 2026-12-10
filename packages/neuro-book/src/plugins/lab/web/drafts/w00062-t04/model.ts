/**
 * w00062 t04 小说站“作者公开主页”（`/authors/<username>`）数据模型与纯函数。
 *
 * 约定（开发者 2026-12-10 已定）：
 * - URL 使用不可变的账号 `username`，页面对外展示 `penName`（24 字以内，未设置时回退到账号显示名）。
 * - 简介 `bio` 限制在 160 字以内，可为空。
 * - 不设“公开主页”开关：作者至少有 1 部公开作品（`visibility === "public"`）时页面存在；
 *   用户名不存在或没有任何公开作品时统一返回同一个 `"not-found"` 状态，避免暴露用户名是否存在。
 * - 作者本人查看已存在的公开主页时，仅额外显示“编辑主页”入口（指向 `/me/settings`）。
 * - 第一版不做关注、粉丝与排行榜。
 *
 * 复用：作品结构、游标编解码、排序与字数/日期格式化直接复用 `w00062-t03/model.ts`。
 */
import {
    decodeCursor,
    encodeCursor,
    formatWordCount,
    formatWorkDate,
    sortDiscoverWorks,
    type DiscoverWork,
    type SelectableOption,
} from "../w00062-t03/model";

export {formatWordCount, formatWorkDate, type DiscoverWork};

export const AUTHOR_PEN_NAME_MAX_LENGTH = 24;
export const AUTHOR_BIO_MAX_LENGTH = 160;

/**
 * 原型每页条数取 6（宽屏双列 3 行），以便在 12 部样本作品上直接验证游标翻页与追加动效。
 * 真实接口实现时可沿用公开书库的 `DEFAULT_PAGE_LIMIT = 12`。
 */
export const AUTHOR_PAGE_SIZE = 6;

export const AUTHOR_SORTS = ["updated", "words"] as const;
export type AuthorWorksSort = (typeof AUTHOR_SORTS)[number];

export type AuthorViewerRole = "guest" | "owner";
export type AuthorLoadState = "ready" | "loading" | "error";
export type AuthorPageLatencyMs = 0 | 400;
export type AuthorWorkCountPreset = 12 | 6 | 1 | 0;

/** 供作者公开主页渲染的只读视图模型（对应规划中的 `GET /authors/:username` 页头载荷）。 */
export interface AuthorPage {
    readonly username: string;
    readonly penName: string;
    readonly bio: string;
    readonly workCount: number;
    readonly wordCount: number;
    readonly lastUpdatedAt: string;
}

/** 模拟后端存储的账号与作者公开资料输入，用于推导 `AuthorPage`。 */
export interface AuthorRecord {
    readonly id: number;
    readonly username: string;
    readonly accountDisplayName: string;
    readonly penName: string | null;
    readonly bio: string | null;
}

export interface AuthorPageStateInput {
    readonly requestedUsername: string;
    readonly loadState: AuthorLoadState;
    readonly author: AuthorRecord | null;
    readonly works: readonly DiscoverWork[];
    readonly viewer: AuthorViewerRole;
}

export type AuthorPageResolution =
    | {readonly kind: "loading"}
    | {readonly kind: "error"}
    | {readonly kind: "not-found"; readonly missingPath: string}
    | {
          readonly kind: "ready";
          readonly author: AuthorPage;
          readonly canEdit: boolean;
          readonly showSort: boolean;
          readonly publicWorks: readonly DiscoverWork[];
      };

export interface AuthorWorksPageResult {
    readonly items: readonly DiscoverWork[];
    readonly total: number;
    readonly nextCursor: string | null;
}

export type AuthorNavTarget =
    | {readonly kind: "work"; readonly workId: string; readonly path: string; readonly label: string}
    | {readonly kind: "edit-profile"; readonly path: "/me/settings"; readonly label: string}
    | {readonly kind: "tag"; readonly tag: string; readonly path: string; readonly label: string}
    | {readonly kind: "search"; readonly query: string; readonly path: string; readonly label: string}
    | {readonly kind: "home"; readonly path: "/"; readonly label: string}
    | {readonly kind: "shelf"; readonly path: "/me/shelf"; readonly label: string}
    | {readonly kind: "me"; readonly path: "/me"; readonly label: string}
    | {readonly kind: "write"; readonly path: "/studio"; readonly label: string}
    | {readonly kind: "login"; readonly label: string}
    | {readonly kind: "footer"; readonly id: string; readonly label: string};

export const AUTHOR_SORT_LABELS: Readonly<Record<AuthorWorksSort, string>> = {
    updated: "最近更新",
    words: "字数最多",
};

export const AUTHOR_SORT_OPTIONS: readonly SelectableOption<AuthorWorksSort>[] = [
    {value: "updated", label: AUTHOR_SORT_LABELS.updated},
    {value: "words", label: AUTHOR_SORT_LABELS.words},
];

/** 解析作者对外笔名：已填写非空白笔名时取笔名，否则回退到账号显示名。 */
export function resolveAuthorPenName(penName: string | null, accountDisplayName: string): string {
    const trimmedPenName = penName?.trim() ?? "";
    if (trimmedPenName !== "") return trimmedPenName;
    return accountDisplayName.trim();
}


/** 仅保留允许出现在作者公开主页上的公开作品。 */
export function getPublicAuthorWorks(works: readonly DiscoverWork[]): DiscoverWork[] {
    return works.filter((work) => work.visibility === "public");
}


/**
 * 由作者档案与作品列表聚合公开主页页头数据。
 * 若不存在任何公开作品，返回 `null`，调用方须按 404 处理。
 */
export function buildAuthorPage(record: AuthorRecord, works: readonly DiscoverWork[]): AuthorPage | null {
    const publicWorks = getPublicAuthorWorks(works);
    if (publicWorks.length === 0) return null;

    let wordCount = 0;
    let latestIso = publicWorks[0]!.lastChapterPublishedAt ?? publicWorks[0]!.updatedAt;
    let latestMs = Date.parse(latestIso);

    for (const work of publicWorks) {
        wordCount += work.wordCount;
        const candidateIso = work.lastChapterPublishedAt ?? work.updatedAt;
        const candidateMs = Date.parse(candidateIso);
        if (Number.isFinite(candidateMs) && (!Number.isFinite(latestMs) || candidateMs > latestMs)) {
            latestMs = candidateMs;
            latestIso = candidateIso;
        }
    }

    return {
        username: record.username,
        penName: resolveAuthorPenName(record.penName, record.accountDisplayName),
        bio: record.bio?.trim() ?? "",
        workCount: publicWorks.length,
        wordCount,
        lastUpdatedAt: latestIso,
    };
}

/**
 * 统一判定作者公开主页当前应呈现的页面状态。
 * 用户名不存在与“账号存在但公开作品数为 0”输出完全相同的 `not-found` 分支，
 * 即使 `viewer === "owner"`，没有公开作品时也不渲染公开主页。
 */
export function resolveAuthorPageState(input: AuthorPageStateInput): AuthorPageResolution {
    if (input.loadState === "loading") return {kind: "loading"};
    if (input.loadState === "error") return {kind: "error"};

    const missingPath = `/authors/${input.requestedUsername}`;
    if (input.author === null) return {kind: "not-found", missingPath};

    const publicWorks = getPublicAuthorWorks(input.works);
    const authorPage = buildAuthorPage(input.author, publicWorks);
    if (authorPage === null) return {kind: "not-found", missingPath};

    return {
        kind: "ready",
        author: authorPage,
        canEdit: input.viewer === "owner",
        showSort: publicWorks.length > 1,
        publicWorks,
    };
}

/** 按指定维度对作者公开作品排序，复用发现页稳定排序规则。 */
export function sortAuthorWorks(works: readonly DiscoverWork[], sort: AuthorWorksSort): DiscoverWork[] {
    return sortDiscoverWorks(works, sort);
}

/** 基于不透明偏移游标切出作者公开作品的一页。 */
export function paginateAuthorWorks(
    works: readonly DiscoverWork[],
    sort: AuthorWorksSort,
    cursor: string | null,
    limit = AUTHOR_PAGE_SIZE,
): AuthorWorksPageResult {
    const sorted = sortAuthorWorks(works, sort);
    const pageSize = Math.max(1, Math.floor(limit));
    const offset = decodeCursor(cursor);
    const items = sorted.slice(offset, offset + pageSize);
    const nextOffset = offset + items.length;
    return {
        items,
        total: sorted.length,
        nextCursor: nextOffset < sorted.length ? encodeCursor(nextOffset) : null,
    };
}

/** 判断排序切换相对选项顺序的推进方向，用于与分段控件滑块保持同向短横移。 */
export function resolveSortTransitionDirection(previous: AuthorWorksSort, next: AuthorWorksSort): "left" | "right" {
    return AUTHOR_SORTS.indexOf(next) >= AUTHOR_SORTS.indexOf(previous) ? "left" : "right";
}

export function formatAuthorNavTarget(target: AuthorNavTarget | null): string {
    if (target === null) return "未触发跳转";
    return target.label;
}
