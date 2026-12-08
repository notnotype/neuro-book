import {APPEARANCE_KEY, isAppearance, type Appearance} from "./theme";

export type ReadingMode = "scroll" | "paged-single" | "paged-spread";
export type FolioStyle = "centered" | "left";

export interface ReaderPrefs {
    readonly mode: ReadingMode;
    readonly folio: FolioStyle;
    readonly fontSize: number;
    readonly showBubbles: boolean;
}

const READER_PREFS_KEY = "nb-site-novels.reader-prefs";
const READER_POSITION_PREFIX = "nb-site-novels.reading-pos:";
const COMMENT_DRAFT_PREFIX = "nb-site-novels.comment-draft:";
const COMMENT_DRAFT_TTL_MS = 10 * 60 * 1000;

export interface ReadingPosition {
    readonly chapterId: string;
    readonly paragraphKey?: string | null;
    readonly blockIndex?: number;
    readonly scrollTop?: number;
    readonly pageIndex?: number;
    readonly updatedAt: number;
}
export const DEFAULT_READER_PREFS: ReaderPrefs = {
    mode: "scroll",
    folio: "centered",
    fontSize: 17,
    showBubbles: true,
};

export function readStoredAppearance(storage: Storage | null): Appearance {
    if (storage === null) return "system";
    try {
        const raw = storage.getItem(APPEARANCE_KEY);
        return isAppearance(raw) ? raw : "system";
    } catch {
        return "system";
    }
}

export function writeStoredAppearance(storage: Storage | null, next: Appearance): void {
    if (storage === null) return;
    try {
        if (next === "system") storage.removeItem(APPEARANCE_KEY);
        else storage.setItem(APPEARANCE_KEY, next);
    } catch {
        // 浏览器禁用存储时静默降级
    }
}

export function readReaderPrefs(storage: Storage | null): ReaderPrefs {
    if (storage === null) return DEFAULT_READER_PREFS;
    try {
        const raw = storage.getItem(READER_PREFS_KEY);
        if (!raw) return DEFAULT_READER_PREFS;
        const parsed = JSON.parse(raw) as Partial<ReaderPrefs>;
        const mode: ReadingMode =
            parsed.mode === "scroll" || parsed.mode === "paged-single" || parsed.mode === "paged-spread"
                ? parsed.mode
                : DEFAULT_READER_PREFS.mode;
        const folio: FolioStyle = parsed.folio === "left" || parsed.folio === "centered" ? parsed.folio : DEFAULT_READER_PREFS.folio;
        const fontSize =
            typeof parsed.fontSize === "number" && [16, 17, 19, 21].includes(parsed.fontSize)
                ? parsed.fontSize
                : DEFAULT_READER_PREFS.fontSize;
        const showBubbles = typeof parsed.showBubbles === "boolean" ? parsed.showBubbles : DEFAULT_READER_PREFS.showBubbles;
        return {mode, folio, fontSize, showBubbles};
    } catch {
        return DEFAULT_READER_PREFS;
    }
}

export function writeReaderPrefs(storage: Storage | null, prefs: ReaderPrefs): void {
    if (storage === null) return;
    try {
        storage.setItem(READER_PREFS_KEY, JSON.stringify(prefs));
    } catch {
        // 静默降级
    }
}

/** 未登录时暂存评论草稿（10 分钟有效），OIDC 登录回到原页后自动恢复（I7）。 */
export function savePendingCommentDraft(
    sessionStorageRef: Storage | null,
    key: string,
    body: string,
    now = Date.now(),
): void {
    if (sessionStorageRef === null) return;
    try {
        if (body.trim() === "") {
            sessionStorageRef.removeItem(`${COMMENT_DRAFT_PREFIX}${key}`);
            return;
        }
        sessionStorageRef.setItem(`${COMMENT_DRAFT_PREFIX}${key}`, JSON.stringify({body, savedAt: now}));
    } catch {
        // 静默降级
    }
}

export function consumePendingCommentDraft(
    sessionStorageRef: Storage | null,
    key: string,
    now = Date.now(),
): string | null {
    if (sessionStorageRef === null) return null;
    try {
        const fullKey = `${COMMENT_DRAFT_PREFIX}${key}`;
        const raw = sessionStorageRef.getItem(fullKey);
        if (!raw) return null;
        sessionStorageRef.removeItem(fullKey);
        const parsed = JSON.parse(raw) as {body?: unknown; savedAt?: unknown};
        if (typeof parsed.body !== "string" || typeof parsed.savedAt !== "number") return null;
        if (now - parsed.savedAt > COMMENT_DRAFT_TTL_MS) return null;
        return parsed.body;
    } catch {
        return null;
    }
}

export function readReadingPosition(storage: Storage | null, workId: string): ReadingPosition | null {
    if (storage === null || !workId) return null;
    try {
        const raw = storage.getItem(`${READER_POSITION_PREFIX}${workId}`);
        if (!raw) return null;
        const parsed = JSON.parse(raw) as Partial<ReadingPosition>;
        if (typeof parsed.chapterId !== "string" || parsed.chapterId.length === 0) return null;
        return {
            chapterId: parsed.chapterId,
            paragraphKey: typeof parsed.paragraphKey === "string" ? parsed.paragraphKey : null,
            blockIndex: typeof parsed.blockIndex === "number" ? parsed.blockIndex : undefined,
            scrollTop: typeof parsed.scrollTop === "number" ? parsed.scrollTop : undefined,
            pageIndex: typeof parsed.pageIndex === "number" ? parsed.pageIndex : undefined,
            updatedAt: typeof parsed.updatedAt === "number" ? parsed.updatedAt : 0,
        };
    } catch {
        return null;
    }
}

export function writeReadingPosition(storage: Storage | null, workId: string, pos: ReadingPosition): void {
    if (storage === null || !workId) return;
    try {
        storage.setItem(`${READER_POSITION_PREFIX}${workId}`, JSON.stringify(pos));
    } catch {
        // 静默降级
    }
}
