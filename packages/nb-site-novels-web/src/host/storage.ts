import {APPEARANCE_KEY, isAppearance, type Appearance} from "./theme";

/** 阅读偏好的存储键；偏好的读写在 `@notnotype/nb-reader` 的 `createReaderPrefs`，它兼容这个键下旧版的四字段存档。 */
export const READER_PREFS_KEY = "nb-site-novels.reader-prefs";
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

/** 一条存档；解析不出来（不是 JSON、没有章 id）返回 `null`。 */
function parseReadingPosition(raw: string | null): ReadingPosition | null {
    if (!raw) return null;
    try {
        const parsed = JSON.parse(raw) as Partial<ReadingPosition> | null;
        if (parsed === null || typeof parsed !== "object" || typeof parsed.chapterId !== "string" || parsed.chapterId.length === 0) return null;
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

export function readReadingPosition(storage: Storage | null, workId: string): ReadingPosition | null {
    if (storage === null || !workId) return null;
    try {
        return parseReadingPosition(storage.getItem(`${READER_POSITION_PREFIX}${workId}`));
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

export interface StoredReadingPosition {
    readonly workId: string;
    readonly position: ReadingPosition;
}

/**
 * 本机全部作品的阅读存档，最近读的在前；首页“继续阅读”条取前几条，书架的历史阅读记录取全部。
 * 不设条数上限，调用方自己截。`updatedAt` 相同时按作品 id 定序，列表才不会随存储枚举的顺序抖动。
 */
export function listReadingPositions(storage: Storage | null): StoredReadingPosition[] {
    if (storage === null) return [];
    try {
        // 先收齐键再读：枚举与读取交错时，别的标签页同时增删键会让下标错位。
        const keys: string[] = [];
        for (let index = 0; index < storage.length; index += 1) {
            const key = storage.key(index);
            if (key !== null && key.startsWith(READER_POSITION_PREFIX) && key.length > READER_POSITION_PREFIX.length) keys.push(key);
        }
        const records: StoredReadingPosition[] = [];
        for (const key of keys) {
            const position = parseReadingPosition(storage.getItem(key));
            if (position !== null) records.push({workId: key.slice(READER_POSITION_PREFIX.length), position});
        }
        return records.sort((a, b) => b.position.updatedAt - a.position.updatedAt || (a.workId < b.workId ? -1 : a.workId > b.workId ? 1 : 0));
    } catch {
        return [];
    }
}

/** 删一部作品的存档；用户在历史记录里移除时调用。 */
export function removeReadingPosition(storage: Storage | null, workId: string): void {
    if (storage === null || !workId) return;
    try {
        storage.removeItem(`${READER_POSITION_PREFIX}${workId}`);
    } catch {
        // 静默降级
    }
}
