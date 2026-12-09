/**
 * w00062 t03 小说站发现页（首页 `/`、搜索页 `/search?q=` 与标签页 `/?tag=`）的数据模型与纯函数。
 *
 * 契约对齐说明：
 * - `DiscoverWork` 的字段名与取值与 `packages/nb-site-novels-contract/src/works.ts` 的 `WorkSummary` 保持一致。
 * - `ReadingPosition` 与 `packages/nb-site-novels-web/src/host/storage.ts` 保持一致。
 * - 真实实现中 `ReadingRecord` 里的 `workTitle`、`authorName`、`coverUrl`、`themeColor`、`chapterLabel`
 *   无法仅从本地 `ReadingPosition` 读出，需在本地同步发现记录后经接口水合。
 */

export const AI_DISCLOSURES = ["human", "ai_assisted", "ai_generated"] as const;
export type AiDisclosure = (typeof AI_DISCLOSURES)[number];

export const SERIAL_STATUSES = ["ongoing", "completed", "hiatus", "dropped"] as const;
export type SerialStatus = (typeof SERIAL_STATUSES)[number];

export const WORK_VISIBILITIES = ["draft", "unlisted", "public", "removed"] as const;
export type WorkVisibility = (typeof WORK_VISIBILITIES)[number];

export type DiscoverSort = "updated" | "newest" | "words";

export interface AuthorSummary {
    readonly id: number;
    readonly username: string;
    readonly displayName: string;
}

export interface DiscoverWork {
    readonly id: string;
    readonly title: string;
    readonly subtitle: string;
    readonly synopsis: string;
    readonly themeColor: string | null;
    readonly aiDisclosure: AiDisclosure;
    readonly serialStatus: SerialStatus;
    readonly visibility: WorkVisibility;
    readonly commentsEnabled: boolean;
    readonly tags: readonly string[];
    readonly hasCover: boolean;
    readonly coverUrl: string | null;
    readonly wordCount: number;
    readonly publishedChapterCount: number;
    readonly lastChapterPublishedAt: string | null;
    readonly tocVersion: number;
    readonly author: AuthorSummary;
    readonly createdAt: string;
    readonly updatedAt: string;
}

export interface ReadingPosition {
    readonly chapterId: string;
    readonly paragraphKey?: string | null;
    readonly blockIndex?: number;
    readonly scrollTop?: number;
    readonly pageIndex?: number;
    readonly updatedAt: number;
}

export interface ReadingRecord {
    readonly workId: string;
    readonly position: ReadingPosition;
    /** 以下字段来自接口水合结果，不存在于浏览器本地 `ReadingPosition` 中。 */
    readonly workTitle: string;
    readonly authorName: string;
    readonly coverUrl: string | null;
    readonly themeColor: string | null;
    readonly chapterLabel: string;
}

export interface DiscoverQuery {
    readonly q: string;
    readonly tag: string;
    readonly serialStatus: SerialStatus | null;
    readonly aiDisclosure: AiDisclosure | null;
    readonly sort: DiscoverSort;
    readonly cursor: string | null;
    readonly limit: number;
}

export interface DiscoverPageResult {
    readonly items: readonly DiscoverWork[];
    readonly total: number;
    readonly nextCursor: string | null;
}

export type DiscoverViewState = "ready" | "loading" | "error" | "empty-catalog";
export type ResumeViewMode = "multi" | "single" | "hydrating" | "none";
export type DiscoverRole = "guest" | "user";
export type DiscoverLatencyMs = 0 | 400;

export type DiscoverNavTarget =
    | {readonly kind: "reader"; readonly workId: string; readonly chapterId: string; readonly label: string}
    | {readonly kind: "work"; readonly workId: string; readonly label: string}
    | {readonly kind: "home"; readonly label: string}
    | {readonly kind: "write"; readonly label: string}
    | {readonly kind: "shelf"; readonly label: string}
    | {readonly kind: "me"; readonly label: string}
    | {readonly kind: "login"; readonly label: string}
    | {readonly kind: "footer"; readonly id: string; readonly label: string};

export interface HighlightSegment {
    readonly text: string;
    readonly matched: boolean;
}

export interface SelectableOption<T extends string> {
    readonly value: T;
    readonly label: string;
}

export const ALL_FILTER_VALUE = "__all__" as const;
export const DEFAULT_PAGE_LIMIT = 12;

/** 原型固定参考时刻（2026-12-09 20:00 +08:00），确保“距今多久”与截图结果稳定可复现。 */
export const REFERENCE_NOW_MS = Date.parse("2026-12-09T20:00:00+08:00");

export const SERIAL_STATUS_LABELS: Readonly<Record<SerialStatus, string>> = {
    ongoing: "连载中",
    completed: "已完结",
    hiatus: "暂停更新",
    dropped: "已弃坑",
};

export const AI_DISCLOSURE_LABELS: Readonly<Record<AiDisclosure, string>> = {
    human: "人工原创",
    ai_assisted: "AI 辅助",
    ai_generated: "AI 生成",
};

export const SORT_LABELS: Readonly<Record<DiscoverSort, string>> = {
    updated: "最近更新",
    newest: "最新发布",
    words: "字数最多",
};

export const FILTER_SORT_OPTIONS: readonly SelectableOption<DiscoverSort>[] = [
    {value: "updated", label: SORT_LABELS.updated},
    {value: "newest", label: SORT_LABELS.newest},
    {value: "words", label: SORT_LABELS.words},
];

/** 筛选面板暴露的状态项；`filterDiscoverWorks` 仍完整兼容合同中的 `dropped`。 */
export const FILTER_SERIAL_OPTIONS: readonly SelectableOption<typeof ALL_FILTER_VALUE | "ongoing" | "completed" | "hiatus">[] = [
    {value: ALL_FILTER_VALUE, label: "全部"},
    {value: "ongoing", label: SERIAL_STATUS_LABELS.ongoing},
    {value: "completed", label: SERIAL_STATUS_LABELS.completed},
    {value: "hiatus", label: "暂停"},
];

/** 筛选面板暴露的创作标注项；`filterDiscoverWorks` 仍完整兼容合同中的 `ai_generated`。 */
export const FILTER_AI_OPTIONS: readonly SelectableOption<typeof ALL_FILTER_VALUE | "human" | "ai_assisted">[] = [
    {value: ALL_FILTER_VALUE, label: "全部"},
    {value: "human", label: AI_DISCLOSURE_LABELS.human},
    {value: "ai_assisted", label: AI_DISCLOSURE_LABELS.ai_assisted},
];

export const DEFAULT_DISCOVER_QUERY: DiscoverQuery = {
    q: "",
    tag: "",
    serialStatus: null,
    aiDisclosure: null,
    sort: "updated",
    cursor: null,
    limit: DEFAULT_PAGE_LIMIT,
};

export function normalizeQueryText(raw: string): string {
    return raw.trim();
}

export function clearDiscoverQuery(limit = DEFAULT_PAGE_LIMIT): DiscoverQuery {
    return {
        ...DEFAULT_DISCOVER_QUERY,
        limit,
    };
}

export function clearPanelFilters(query: DiscoverQuery): DiscoverQuery {
    return {
        ...query,
        serialStatus: null,
        aiDisclosure: null,
        sort: "updated",
        cursor: null,
    };
}

/** 统计收进“筛选”入口内的非默认项数量（连载状态、创作标注与排序）。 */
export function countActivePanelControls(query: DiscoverQuery): number {
    let count = 0;
    if (query.serialStatus !== null) count += 1;
    if (query.aiDisclosure !== null) count += 1;
    if (query.sort !== "updated") count += 1;
    return count;
}

export function hasAnyActiveFilter(query: DiscoverQuery): boolean {
    return (
        normalizeQueryText(query.q) !== "" ||
        normalizeQueryText(query.tag) !== "" ||
        countActivePanelControls(query) > 0
    );
}

export function isSearchContext(query: DiscoverQuery): boolean {
    return normalizeQueryText(query.q) !== "";
}

export function isTagContext(query: DiscoverQuery): boolean {
    return normalizeQueryText(query.tag) !== "";
}

export function filterDiscoverWorks(works: readonly DiscoverWork[], query: DiscoverQuery): DiscoverWork[] {
    const q = normalizeQueryText(query.q).toLocaleLowerCase("zh-CN");
    const tag = normalizeQueryText(query.tag);

    return works.filter((work) => {
        if (work.visibility !== "public") return false;
        if (query.serialStatus !== null && work.serialStatus !== query.serialStatus) return false;
        if (query.aiDisclosure !== null && work.aiDisclosure !== query.aiDisclosure) return false;
        if (tag !== "" && !work.tags.includes(tag)) return false;
        if (q === "") return true;
        return (
            work.title.toLocaleLowerCase("zh-CN").includes(q) ||
            work.subtitle.toLocaleLowerCase("zh-CN").includes(q) ||
            work.synopsis.toLocaleLowerCase("zh-CN").includes(q) ||
            work.author.displayName.toLocaleLowerCase("zh-CN").includes(q) ||
            work.author.username.toLocaleLowerCase("zh-CN").includes(q) ||
            work.tags.some((item) => item.toLocaleLowerCase("zh-CN").includes(q))
        );
    });
}

function workUpdatedTimestamp(work: DiscoverWork): number {
    const parsed = Date.parse(work.lastChapterPublishedAt ?? work.updatedAt);
    return Number.isNaN(parsed) ? 0 : parsed;
}

function workCreatedTimestamp(work: DiscoverWork): number {
    const parsed = Date.parse(work.createdAt);
    return Number.isNaN(parsed) ? 0 : parsed;
}

export function sortDiscoverWorks(works: readonly DiscoverWork[], sort: DiscoverSort): DiscoverWork[] {
    return [...works].sort((a, b) => {
        let diff = 0;
        if (sort === "updated") diff = workUpdatedTimestamp(b) - workUpdatedTimestamp(a);
        else if (sort === "newest") diff = workCreatedTimestamp(b) - workCreatedTimestamp(a);
        else diff = b.wordCount - a.wordCount;
        return diff !== 0 ? diff : a.id.localeCompare(b.id);
    });
}

export function encodeCursor(offset: number): string {
    return `offset:${Math.max(0, Math.floor(offset))}`;
}

export function decodeCursor(cursor: string | null): number {
    if (cursor === null || !cursor.startsWith("offset:")) return 0;
    const value = Number.parseInt(cursor.slice("offset:".length), 10);
    return Number.isFinite(value) && value >= 0 ? value : 0;
}

export function queryDiscoverWorks(works: readonly DiscoverWork[], query: DiscoverQuery): DiscoverPageResult {
    const sorted = sortDiscoverWorks(filterDiscoverWorks(works, query), query.sort);
    const limit = Math.max(1, query.limit);
    const offset = decodeCursor(query.cursor);
    const items = sorted.slice(offset, offset + limit);
    const nextOffset = offset + items.length;
    return {
        items,
        total: sorted.length,
        nextCursor: nextOffset < sorted.length ? encodeCursor(nextOffset) : null,
    };
}

export function getSortedReadingRecords(records: readonly ReadingRecord[]): ReadingRecord[] {
    return records
        .filter((record) => record.workId.length > 0 && record.position.chapterId.length > 0)
        .slice()
        .sort((a, b) => b.position.updatedAt - a.position.updatedAt);
}

export function getLatestReadingRecord(records: readonly ReadingRecord[]): ReadingRecord | null {
    return getSortedReadingRecords(records)[0] ?? null;
}

export function removeReadingRecord(records: readonly ReadingRecord[], workId: string): ReadingRecord[] {
    return records.filter((record) => record.workId !== workId);
}

export function restoreReadingRecord(records: readonly ReadingRecord[], record: ReadingRecord): ReadingRecord[] {
    return getSortedReadingRecords([...removeReadingRecord(records, record.workId), record]);
}

export function formatWordCount(count: number): string {
    if (count >= 10_000) return `${(count / 10_000).toFixed(1)} 万字`;
    return `${count.toLocaleString("zh-CN")} 字`;
}

export function formatWorkDate(iso: string): string {
    return iso.slice(0, 10);
}

export function formatRelativeTime(timestampMs: number, nowMs = REFERENCE_NOW_MS): string {
    const diffMs = Math.max(0, nowMs - timestampMs);
    const minuteMs = 60 * 1000;
    const hourMs = 60 * minuteMs;
    const dayMs = 24 * hourMs;
    if (diffMs < minuteMs) return "刚刚";
    if (diffMs < hourMs) return `${Math.floor(diffMs / minuteMs)} 分钟前`;
    if (diffMs < dayMs) return `${Math.floor(diffMs / hourMs)} 小时前`;
    const days = Math.floor(diffMs / dayMs);
    if (days === 1) return "昨天";
    if (days < 30) return `${days} 天前`;
    const months = Math.floor(days / 30);
    if (months < 12) return `${months} 个月前`;
    return `${Math.floor(months / 12)} 年前`;
}

/** 将文本按搜索词切分为纯文本段与命中段，避免使用 `v-html` 拼装高亮。 */
export function splitHighlightSegments(text: string, rawQuery: string): HighlightSegment[] {
    const needle = normalizeQueryText(rawQuery);
    if (needle === "" || text === "") return [{text, matched: false}];

    const lowerText = text.toLocaleLowerCase("zh-CN");
    const lowerNeedle = needle.toLocaleLowerCase("zh-CN");
    if (lowerNeedle.length === 0) return [{text, matched: false}];

    const segments: HighlightSegment[] = [];
    let cursor = 0;
    while (cursor < text.length) {
        const matchIndex = lowerText.indexOf(lowerNeedle, cursor);
        if (matchIndex === -1) {
            segments.push({text: text.slice(cursor), matched: false});
            break;
        }
        if (matchIndex > cursor) {
            segments.push({text: text.slice(cursor, matchIndex), matched: false});
        }
        const matchEnd = matchIndex + needle.length;
        segments.push({text: text.slice(matchIndex, matchEnd), matched: true});
        cursor = matchEnd;
    }
    return segments;
}

export function formatNavTarget(target: DiscoverNavTarget | null): string {
    if (target === null) return "尚未跳转";
    if (target.kind === "reader") return `阅读 · ${target.label} (${target.workId}/${target.chapterId})`;
    if (target.kind === "work") return `详情 · ${target.label} (${target.workId})`;
    return target.label;
}
