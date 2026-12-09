/**
 * w00062 t02 小说站书籍详情页与章节阅读器原型的领域类型与纯函数。
 * 所有交互状态仅存于组件内存，不触碰浏览器持久化存储。
 */
import type {BadgeTone} from "@notnotype/nb-ui/components";

export type ReadingViewKind = "work" | "reader";
export type ReaderRole = "guest" | "user";
export type WorkLayoutVariant = "a" | "b";
export type MobileBarMode = "bar" | "immersive";
export type ReadingMode = "scroll" | "paged-single" | "paged-spread";
export type FolioStyle = "centered" | "left";
export type ReaderThemeMode = "follow" | "light" | "dark";
export type ReaderDrawerMode = "closed" | "paragraph" | "chapter" | "toc";
export type ReaderFontSize = 16 | 17 | 19 | 21;
export type ReaderLineHeight = 1.65 | 1.85 | 2.05 | 2.2;
export type ReaderMeasure = 640 | 700 | 760;
export type ReadingLatencyMs = 0 | 400 | 1500;
export type SerialStatus = "ongoing" | "completed";
export type AiDisclosure = "human" | "ai_assisted";

export interface ReaderPrefs {
    readonly fontSize: ReaderFontSize;
    readonly lineHeight: ReaderLineHeight;
    readonly measure: ReaderMeasure;
    readonly theme: ReaderThemeMode;
    readonly folio: FolioStyle;
    readonly mode: ReadingMode;
}

export const DEFAULT_READER_PREFS: ReaderPrefs = {
    fontSize: 17,
    lineHeight: 1.85,
    measure: 700,
    theme: "follow",
    folio: "centered",
    mode: "scroll",
};

export const FONT_SIZE_VALUES: readonly ReaderFontSize[] = [16, 17, 19, 21];

export const LINE_HEIGHT_OPTIONS: ReadonlyArray<{readonly value: ReaderLineHeight; readonly label: string}> = [
    {value: 1.65, label: "1.65"},
    {value: 1.85, label: "1.85"},
    {value: 2.05, label: "2.05"},
    {value: 2.2, label: "2.20"},
];

export const MEASURE_OPTIONS: ReadonlyArray<{readonly value: ReaderMeasure; readonly label: string}> = [
    {value: 640, label: "640 窄"},
    {value: 700, label: "700 适中"},
    {value: 760, label: "760 宽"},
];

export const SPREAD_MIN_WIDTH = 1160;
export const MOBILE_BREAKPOINT = 720;
/** 桌面并栏抽屉固定宽度（px）。 */
export const DESKTOP_DOCK_WIDTH = 380;

export interface SampleParagraph {
    readonly key: string;
    readonly text: string;
}

export interface SampleChapter {
    readonly id: string;
    readonly index: number;
    readonly volumeId: string;
    readonly title: string;
    readonly wordCount: number;
    readonly publishedAt: string;
    readonly versionNo: number;
    readonly authorNote?: string;
    /** 仅代表性长章载入完整正文段落，其余章节只保留标题与字数等目录元数据。 */
    readonly paragraphs?: readonly SampleParagraph[];
}

export interface SampleVolume {
    readonly id: string;
    readonly title: string;
}

export interface ReadingRecord {
    readonly chapterId: string;
    readonly chapterIndex: number;
    readonly chapterTitle: string;
    /** 阅读进度百分比（0–100）。 */
    readonly progressPercent: number;
    readonly updatedAt: string;
}

export interface SampleCommentReply {
    readonly id: string;
    readonly authorName: string;
    readonly authorInitial: string;
    readonly isAuthor?: boolean;
    readonly replyToName?: string;
    readonly body: string;
    readonly createdAt: string;
}

export interface SampleCommentThread {
    readonly id: string;
    readonly authorName: string;
    readonly authorInitial: string;
    readonly isAuthor?: boolean;
    readonly pinned?: boolean;
    readonly body: string;
    readonly createdAt: string;
    readonly replies: readonly SampleCommentReply[];
}

export interface SampleWork {
    readonly id: string;
    readonly title: string;
    readonly subtitle: string;
    readonly authorName: string;
    readonly aiDisclosure: AiDisclosure;
    readonly serialStatus: SerialStatus;
    readonly commentsEnabled: boolean;
    readonly tags: readonly string[];
    readonly synopsis: string;
    readonly wordCount: number;
    readonly updatedAt: string;
    readonly initialShelfCount: number;
    readonly initialInShelf: boolean;
    readonly initialRecord: ReadingRecord | null;
    readonly volumes: readonly SampleVolume[];
    readonly chapters: readonly SampleChapter[];
    readonly shareUrl: string;
}

export interface VolumeChapterGroup {
    readonly id: string;
    readonly title: string;
    readonly totalCount: number;
    readonly firstIndex: number;
    readonly lastIndex: number;
    readonly isLatestVolume: boolean;
    readonly chapters: readonly SampleChapter[];
}

export interface SlicedVolumeChapters {
    readonly visible: readonly SampleChapter[];
    readonly hiddenCount: number;
}

export interface MeasuredParagraph {
    readonly paragraph: SampleParagraph;
    readonly paragraphIndex: number;
    readonly heightPx: number;
}

export interface PageParagraphSlice {
    readonly sliceId: string;
    readonly paragraphKey: string;
    readonly paragraphIndex: number;
    readonly text: string;
    readonly isContinuation: boolean;
    /** 是否为该段的最后一片（段评气泡锚在首片）。 */
    readonly isFirstSlice: boolean;
}

export interface ReaderPageSheet {
    readonly pageNumber: number;
    readonly hasFolio: boolean;
    readonly items: readonly PageParagraphSlice[];
}

export interface SpreadPair {
    readonly spreadIndex: number;
    readonly left: ReaderPageSheet;
    readonly right: ReaderPageSheet | null;
}

export interface ArrowKeyLike {
    readonly key: string;
    readonly altKey: boolean;
    readonly ctrlKey: boolean;
    readonly metaKey: boolean;
    readonly shiftKey: boolean;
    readonly isComposing?: boolean;
    readonly defaultPrevented?: boolean;
    readonly target: EventTarget | null;
}

/** 按正序或倒序组织作品的分卷目录，并标记包含最新章的卷。 */
export function buildVolumeGroups(work: SampleWork, reversed: boolean): VolumeChapterGroup[] {
    const latestVolumeId = work.chapters[work.chapters.length - 1]?.volumeId ?? null;
    const groups: VolumeChapterGroup[] = [];
    for (const volume of work.volumes) {
        const raw = work.chapters.filter((ch) => ch.volumeId === volume.id);
        if (raw.length === 0) continue;
        const first = raw[0]!;
        const last = raw[raw.length - 1]!;
        groups.push({
            id: volume.id,
            title: volume.title,
            totalCount: raw.length,
            firstIndex: first.index,
            lastIndex: last.index,
            isLatestVolume: volume.id === latestVolumeId,
            chapters: reversed ? [...raw].reverse() : raw,
        });
    }
    return reversed ? groups.reverse() : groups;
}

/**
 * 最新卷默认只展开最近几章，降低首屏目录噪音；
 * 正序下保留尾部最新几章，倒序下保留头部最新几章。
 */
export function sliceVolumeChapters(
    chapters: readonly SampleChapter[],
    showAll: boolean,
    recentLimit: number,
    reversed: boolean,
): SlicedVolumeChapters {
    if (showAll || chapters.length <= recentLimit) {
        return {visible: chapters, hiddenCount: 0};
    }
    const visible = reversed ? chapters.slice(0, recentLimit) : chapters.slice(chapters.length - recentLimit);
    return {visible, hiddenCount: chapters.length - visible.length};
}

/** 尽量在中文句末标点处将超出单页剩余高度的长段拆成多片，保持阅读连贯且不丢字。 */
export function splitTextByRatio(text: string, partCount: number): string[] {
    const safeCount = Math.max(1, Math.floor(partCount));
    if (safeCount === 1 || text.length < 24) return [text];

    const parts: string[] = [];
    let cursor = 0;
    for (let step = 0; step < safeCount - 1; step += 1) {
        const remaining = text.length - cursor;
        const slotsLeft = safeCount - step;
        const ideal = cursor + Math.round(remaining / slotsLeft);
        const searchStart = Math.max(cursor + 12, ideal - 36);
        const searchEnd = Math.min(text.length - 12, ideal + 36);
        let breakAt = -1;
        for (let i = ideal; i >= searchStart; i -= 1) {
            if ("。！？；」』".includes(text[i] ?? "")) {
                breakAt = i + 1;
                break;
            }
        }
        if (breakAt === -1) {
            for (let i = ideal + 1; i <= searchEnd; i += 1) {
                if ("。！？；」』，、".includes(text[i] ?? "")) {
                    breakAt = i + 1;
                    break;
                }
            }
        }
        if (breakAt === -1 || breakAt <= cursor + 6 || breakAt >= text.length - 6) {
            breakAt = Math.min(text.length - 1, Math.max(cursor + 1, ideal));
        }
        parts.push(text.slice(cursor, breakAt));
        cursor = breakAt;
    }
    if (cursor < text.length) {
        parts.push(text.slice(cursor));
    }
    return parts.filter((segment) => segment.length > 0);
}

/**
 * 根据隐藏测量层读出的真实段落像素高度切分书页；
 * 首页为章扉预留 `folioHeightPx`，后续页使用整页可用高度。
 */
export function paginateParagraphs(
    measured: readonly MeasuredParagraph[],
    options: {
        readonly pageHeightPx: number;
        readonly folioHeightPx: number;
        readonly blockGapPx: number;
        readonly lineHeightPx: number;
    },
): ReaderPageSheet[] {
    const safePageHeight = Math.max(220, options.pageHeightPx);
    const safeLineHeight = Math.max(20, options.lineHeightPx);
    const gap = Math.max(0, options.blockGapPx);

    if (measured.length === 0) {
        return [{pageNumber: 1, hasFolio: true, items: []}];
    }

    const pages: Array<{hasFolio: boolean; items: PageParagraphSlice[]}> = [{hasFolio: true, items: []}];
    let usedHeight = Math.min(options.folioHeightPx, safePageHeight * 0.62);

    const startNewPage = () => {
        pages.push({hasFolio: false, items: []});
        usedHeight = 0;
    };

    for (const entry of measured) {
        const neededWithGap = (pages[pages.length - 1]!.items.length > 0 || pages[pages.length - 1]!.hasFolio ? gap : 0) + entry.heightPx;
        const available = safePageHeight - usedHeight;

        if (neededWithGap <= available) {
            pages[pages.length - 1]!.items.push({
                sliceId: `${entry.paragraph.key}-0`,
                paragraphKey: entry.paragraph.key,
                paragraphIndex: entry.paragraphIndex,
                text: entry.paragraph.text,
                isContinuation: false,
                isFirstSlice: true,
            });
            usedHeight += neededWithGap;
            continue;
        }

        // 若单段在当前页至少放得下 3 行且整段较长，按句切分填满余量，减少页尾大片留白。
        const leadGap = pages[pages.length - 1]!.items.length > 0 || pages[pages.length - 1]!.hasFolio ? gap : 0;
        const usableNow = available - leadGap;
        if (entry.heightPx > safePageHeight) {
            if (pages[pages.length - 1]!.items.length > 0) startNewPage();
            const pieceCount = Math.ceil(entry.heightPx / (safePageHeight - safeLineHeight));
            const pieces = splitTextByRatio(entry.paragraph.text, pieceCount);
            const eachHeight = entry.heightPx / pieces.length;
            pieces.forEach((piece, idx) => {
                if (idx > 0 && safePageHeight - usedHeight < eachHeight) {
                    startNewPage();
                }
                const current = pages[pages.length - 1]!;
                current.items.push({
                    sliceId: `${entry.paragraph.key}-${idx}`,
                    paragraphKey: entry.paragraph.key,
                    paragraphIndex: entry.paragraphIndex,
                    text: piece,
                    isContinuation: idx > 0,
                    isFirstSlice: idx === 0,
                });
                usedHeight += (current.items.length > 1 ? gap : 0) + eachHeight;
            });
            continue;
        }

        if (usableNow >= safeLineHeight * 3 && entry.heightPx - usableNow >= safeLineHeight * 2) {
            const ratio = Math.max(0.25, Math.min(0.75, usableNow / entry.heightPx));
            const approxSplit = Math.round(entry.paragraph.text.length * ratio);
            const [head, tail] = splitOnceNear(entry.paragraph.text, approxSplit);
            if (head && tail) {
                pages[pages.length - 1]!.items.push({
                    sliceId: `${entry.paragraph.key}-0`,
                    paragraphKey: entry.paragraph.key,
                    paragraphIndex: entry.paragraphIndex,
                    text: head,
                    isContinuation: false,
                    isFirstSlice: true,
                });
                startNewPage();
                const tailHeight = entry.heightPx * (tail.length / entry.paragraph.text.length);
                pages[pages.length - 1]!.items.push({
                    sliceId: `${entry.paragraph.key}-1`,
                    paragraphKey: entry.paragraph.key,
                    paragraphIndex: entry.paragraphIndex,
                    text: tail,
                    isContinuation: true,
                    isFirstSlice: false,
                });
                usedHeight = tailHeight;
                continue;
            }
        }

        // 否则整段移入下一页，若当前是空首页则直接放入避免空白扉页。
        if (pages[pages.length - 1]!.items.length > 0 || pages[pages.length - 1]!.hasFolio) {
            if (pages[pages.length - 1]!.hasFolio && pages[pages.length - 1]!.items.length === 0 && entry.heightPx <= safePageHeight * 0.65) {
                pages[pages.length - 1]!.items.push({
                    sliceId: `${entry.paragraph.key}-0`,
                    paragraphKey: entry.paragraph.key,
                    paragraphIndex: entry.paragraphIndex,
                    text: entry.paragraph.text,
                    isContinuation: false,
                    isFirstSlice: true,
                });
                usedHeight += entry.heightPx;
                continue;
            }
            startNewPage();
        }
        pages[pages.length - 1]!.items.push({
            sliceId: `${entry.paragraph.key}-0`,
            paragraphKey: entry.paragraph.key,
            paragraphIndex: entry.paragraphIndex,
            text: entry.paragraph.text,
            isContinuation: false,
            isFirstSlice: true,
        });
        usedHeight += entry.heightPx;
    }

    return pages.map((page, index) => ({
        pageNumber: index + 1,
        hasFolio: page.hasFolio,
        items: page.items,
    }));
}

function splitOnceNear(text: string, target: number): [string, string] | [null, null] {
    const minPos = 24;
    const maxPos = text.length - 24;
    if (maxPos <= minPos) return [null, null];
    const clamped = Math.max(minPos, Math.min(maxPos, target));
    const windowBack = Math.max(minPos, clamped - 34);
    for (let i = clamped; i >= windowBack; i -= 1) {
        if ("。！？；」』，".includes(text[i] ?? "")) {
            return [text.slice(0, i + 1), text.slice(i + 1)];
        }
    }
    return [text.slice(0, clamped), text.slice(clamped)];
}

/** 将单页列表配对为双页对开。 */
export function buildSpreadPairs(pages: readonly ReaderPageSheet[]): SpreadPair[] {
    const pairs: SpreadPair[] = [];
    for (let i = 0; i < pages.length; i += 2) {
        pairs.push({
            spreadIndex: pairs.length,
            left: pages[i]!,
            right: pages[i + 1] ?? null,
        });
    }
    return pairs;
}

/** 按段落 key 查找其首片所在的页码下标，找不到时回退到 0。 */
export function findPageIndexForParagraph(pages: readonly ReaderPageSheet[], paragraphKey: string | null): number {
    if (!paragraphKey) return 0;
    const found = pages.findIndex((sheet) => sheet.items.some((item) => item.paragraphKey === paragraphKey));
    return found >= 0 ? found : 0;
}

/** 判断阅读器是否应消费左右方向键翻页。 */
export function shouldHandleArrowKey(event: ArrowKeyLike, overlayOpen: boolean): boolean {
    if (overlayOpen || event.defaultPrevented || event.isComposing) return false;
    if (event.altKey || event.ctrlKey || event.metaKey || event.shiftKey) return false;
    if (event.key !== "ArrowLeft" && event.key !== "ArrowRight") return false;
    const target = event.target;
    if (target instanceof HTMLElement) {
        if (target.isContentEditable) return false;
        const tag = target.tagName;
        if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT") return false;
        if (target.closest("[role='tablist'], [role='radiogroup'], [role='dialog']")) return false;
    }
    return true;
}

/** 追加一条顶层评论（新发表置顶于非置顶评论之前）。 */
export function insertCommentThread(
    list: readonly SampleCommentThread[],
    input: {readonly id: string; readonly authorName: string; readonly authorInitial: string; readonly body: string},
): SampleCommentThread[] {
    const created: SampleCommentThread = {
        id: input.id,
        authorName: input.authorName,
        authorInitial: input.authorInitial,
        body: input.body.trim(),
        createdAt: "刚刚",
        replies: [],
    };
    const pinned = list.filter((item) => item.pinned);
    const rest = list.filter((item) => !item.pinned);
    return [...pinned, created, ...rest];
}

/** 向指定评论线程追加一条楼中楼回复。 */
export function appendReplyToThread(
    list: readonly SampleCommentThread[],
    threadId: string,
    input: {
        readonly id: string;
        readonly authorName: string;
        readonly authorInitial: string;
        readonly replyToName?: string;
        readonly body: string;
    },
): SampleCommentThread[] {
    const reply: SampleCommentReply = {
        id: input.id,
        authorName: input.authorName,
        authorInitial: input.authorInitial,
        replyToName: input.replyToName,
        body: input.body.trim(),
        createdAt: "刚刚",
    };
    return list.map((thread) => (thread.id === threadId ? {...thread, replies: [...thread.replies, reply]} : thread));
}

export function extractChapterOrdinal(title: string, fallbackIndex: number): string {
    const match = title.match(/^第([一二三四五六七八九十百千万零〇\d]+)[章回节]/u);
    return match?.[1] ?? String(fallbackIndex);
}

export function formatWordCount(count: number): string {
    if (count >= 10_000) return `${(count / 10_000).toFixed(1)} 万字`;
    return `${count.toLocaleString("zh-CN")} 字`;
}

export function formatCount(count: number): string {
    return count.toLocaleString("zh-CN");
}

export function serialStatusLabel(status: SerialStatus): string {
    return status === "completed" ? "已完结" : "连载中";
}

export function serialStatusTone(status: SerialStatus): BadgeTone {
    return status === "completed" ? "success" : "accent";
}

export function aiDisclosureLabel(disclosure: AiDisclosure): string {
    return disclosure === "human" ? "人工原创" : "AI 辅助";
}

export function aiDisclosureIcon(disclosure: AiDisclosure): string {
    return disclosure === "human" ? "i-lucide-feather" : "i-lucide-sparkles";
}
