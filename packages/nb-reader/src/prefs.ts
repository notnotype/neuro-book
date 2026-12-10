/**
 * 阅读偏好：取值集合、缺省值，以及按宿主给的存储读写的 `createReaderPrefs`。
 * 偏好是站内全局的，不按作品或章节分；存储与键由宿主给，包里不碰 `localStorage`。
 */

export type ReadingMode = "scroll" | "paged-single" | "paged-spread";
export type ReaderThemeMode = "follow" | "light" | "dark";
/** 宋体、楷体、黑体；宋体与楷体由 `fonts.css` 带来，黑体取系统界面字体。旧存档里只有 `serif` 与 `sans`，仍有效。 */
export type ReaderFontFamily = "serif" | "kai" | "sans";
export type FolioStyle = "centered" | "left";

export const FONT_SIZE_VALUES = [16, 17, 19, 21] as const;
export const LINE_HEIGHT_VALUES = [1.65, 1.85, 2.05, 2.2] as const;
export const PARA_SPACING_VALUES = [0.6, 0.92, 1.35] as const;
/** 桌面端正文列宽（px）；窄屏铺满视口，不展示这一项。 */
export const MEASURE_VALUES = [640, 700, 760] as const;
export const READING_MODE_VALUES: readonly ReadingMode[] = ["scroll", "paged-single", "paged-spread"];
export const THEME_MODE_VALUES: readonly ReaderThemeMode[] = ["follow", "light", "dark"];
export const FONT_FAMILY_VALUES: readonly ReaderFontFamily[] = ["serif", "kai", "sans"];
export const FOLIO_STYLE_VALUES: readonly FolioStyle[] = ["centered", "left"];

export type ReaderFontSize = (typeof FONT_SIZE_VALUES)[number];
export type ReaderLineHeight = (typeof LINE_HEIGHT_VALUES)[number];
export type ReaderParaSpacing = (typeof PARA_SPACING_VALUES)[number];
export type ReaderMeasure = (typeof MEASURE_VALUES)[number];

export interface ReaderPrefs {
    readonly fontSize: ReaderFontSize;
    readonly lineHeight: ReaderLineHeight;
    readonly measure: ReaderMeasure;
    readonly theme: ReaderThemeMode;
    readonly mode: ReadingMode;
    readonly fontFamily: ReaderFontFamily;
    /** 段间距，单位是字号的倍数。 */
    readonly paraSpacing: ReaderParaSpacing;
    /** 章扉版式。 */
    readonly folio: FolioStyle;
    /** 是否显示段落右侧的评论数气泡；关闭时章评仍可用。 */
    readonly showParagraphComments: boolean;
}

export const DEFAULT_READER_PREFS: ReaderPrefs = {
    fontSize: 17,
    lineHeight: 1.85,
    measure: 700,
    theme: "follow",
    mode: "scroll",
    fontFamily: "serif",
    paraSpacing: 0.92,
    folio: "centered",
    showParagraphComments: true,
};

export function isDefaultReaderPrefs(prefs: ReaderPrefs): boolean {
    return (Object.keys(DEFAULT_READER_PREFS) as Array<keyof ReaderPrefs>).every((key) => prefs[key] === DEFAULT_READER_PREFS[key]);
}

/** 字号档位里往大或往小走一档，到头停住。 */
export function stepFontSize(current: ReaderFontSize, delta: -1 | 1): ReaderFontSize {
    const index = FONT_SIZE_VALUES.indexOf(current);
    if (index < 0) return DEFAULT_READER_PREFS.fontSize;
    return FONT_SIZE_VALUES[Math.min(FONT_SIZE_VALUES.length - 1, Math.max(0, index + delta))]!;
}

/** 顶栏主题按钮的循环顺序：跟随、浅色、深色。 */
export function nextThemeMode(current: ReaderThemeMode): ReaderThemeMode {
    if (current === "follow") return "light";
    if (current === "light") return "dark";
    return "follow";
}

/** `createReaderPrefs` 要的最小存储形状，`Storage` 满足它。 */
export interface ReaderPrefsStorage {
    getItem(key: string): string | null;
    setItem(key: string, value: string): void;
}

export interface ReaderPrefsStore {
    /** 读出偏好；没有存档、存档损坏或存储不可用都回到缺省值，逐字段校验，坏字段只让自己回到缺省。 */
    read(): ReaderPrefs;
    /** 写入偏好；存储不可用（隐私模式、配额满）时静默降级，偏好只在本次页面里生效。 */
    write(prefs: ReaderPrefs): void;
    /**
     * 存档在阅读器之外被改写（例如宿主把账号里的偏好同步到了本机）时通知，监听者应重新 `read()`；返回取消订阅函数。
     * 宿主不会在阅读器之外改存档时不用实现；不实现时，已挂载的阅读器不会感知外部改动，下一次写入会把它挂载时读到的整份写回去。
     */
    subscribe?(listener: () => void): () => void;
}

function pick<T>(values: readonly T[], raw: unknown, fallback: T): T {
    return values.includes(raw as T) ? (raw as T) : fallback;
}

/**
 * 把存档解析成偏好。兼容小说站旧版只存四个字段 `{mode, folio, fontSize, showBubbles}` 的存档：
 * 旧的 `showBubbles` 就是现在的 `showParagraphComments`，其余新字段没有就取缺省。
 */
export function parseReaderPrefs(raw: unknown): ReaderPrefs {
    if (typeof raw !== "object" || raw === null) return DEFAULT_READER_PREFS;
    const stored = raw as Record<string, unknown>;
    const comments = stored.showParagraphComments ?? stored.showBubbles;
    return {
        fontSize: pick(FONT_SIZE_VALUES, stored.fontSize, DEFAULT_READER_PREFS.fontSize),
        lineHeight: pick(LINE_HEIGHT_VALUES, stored.lineHeight, DEFAULT_READER_PREFS.lineHeight),
        measure: pick(MEASURE_VALUES, stored.measure, DEFAULT_READER_PREFS.measure),
        theme: pick(THEME_MODE_VALUES, stored.theme, DEFAULT_READER_PREFS.theme),
        mode: pick(READING_MODE_VALUES, stored.mode, DEFAULT_READER_PREFS.mode),
        fontFamily: pick(FONT_FAMILY_VALUES, stored.fontFamily, DEFAULT_READER_PREFS.fontFamily),
        paraSpacing: pick(PARA_SPACING_VALUES, stored.paraSpacing, DEFAULT_READER_PREFS.paraSpacing),
        folio: pick(FOLIO_STYLE_VALUES, stored.folio, DEFAULT_READER_PREFS.folio),
        showParagraphComments: typeof comments === "boolean" ? comments : DEFAULT_READER_PREFS.showParagraphComments,
    };
}

export function createReaderPrefs(storage: ReaderPrefsStorage | null, key: string): ReaderPrefsStore {
    return {
        read() {
            if (storage === null) return DEFAULT_READER_PREFS;
            try {
                const text = storage.getItem(key);
                return text === null ? DEFAULT_READER_PREFS : parseReaderPrefs(JSON.parse(text));
            } catch {
                return DEFAULT_READER_PREFS;
            }
        },
        write(prefs) {
            if (storage === null) return;
            try {
                storage.setItem(key, JSON.stringify(prefs));
            } catch {
                // 存储不可用时偏好只在本次页面里生效。
            }
        },
    };
}
