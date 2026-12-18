/**
 * Cosmos 界面外观、字体排版与动效偏好模型：
 * - 前后端共享，持久化于 `cosmos.settings` 的 `ui.preferences` 键；
 * - 负责把字号档位、字体族预设与本机自定义字体、精读排版（字号/行高/版宽）、画廊卡片密度与动效偏好统一映射为 CSS 变量。
 */

import {isCosmosDarkTheme, isCosmosLightTheme} from "./palette";
import type {CosmosAppearance, CosmosDarkTheme, CosmosLightTheme, CosmosThemeId} from "./palette";

export const COSMOS_UI_PREFS_SETTING_KEY = "ui.preferences";
export const COSMOS_UI_PREFS_CACHE_KEY = "cosmos.ui-prefs.v1";

export const COSMOS_APPEARANCE_MODES = ["system", "light", "dark"] as const;
export type CosmosAppearanceMode = (typeof COSMOS_APPEARANCE_MODES)[number];

export const COSMOS_UI_FONT_SIZES = ["standard", "comfortable", "relaxed"] as const;
export type CosmosUiFontSize = (typeof COSMOS_UI_FONT_SIZES)[number];

export const COSMOS_FONT_PRESETS = ["sans", "editorial", "book-serif", "mono"] as const;
export type CosmosFontPreset = (typeof COSMOS_FONT_PRESETS)[number];

export const COSMOS_READING_LINE_HEIGHTS = ["compact", "comfortable", "relaxed"] as const;
export type CosmosReadingLineHeight = (typeof COSMOS_READING_LINE_HEIGHTS)[number];

export const COSMOS_READING_WIDTHS = ["focused", "magazine", "wide"] as const;
export type CosmosReadingWidth = (typeof COSMOS_READING_WIDTHS)[number];

export const COSMOS_FEED_DENSITIES = ["comfortable", "compact"] as const;
export type CosmosFeedDensity = (typeof COSMOS_FEED_DENSITIES)[number];

export const COSMOS_MOTION_PREFERENCES = ["standard", "reduced"] as const;
export type CosmosMotionPreference = (typeof COSMOS_MOTION_PREFERENCES)[number];

export const READING_FONT_SIZE_MIN = 15;
export const READING_FONT_SIZE_MAX = 22;

export interface CosmosUiPreferences {
    readonly appearanceMode: CosmosAppearanceMode;
    readonly lightTheme: CosmosLightTheme;
    readonly darkTheme: CosmosDarkTheme;
    /** 全局界面字号档位：standard (14px) / comfortable (15px 推荐默认) / relaxed (16px)。 */
    readonly uiFontSize: CosmosUiFontSize;
    readonly fontPreset: CosmosFontPreset;
    /** 本机已装自定义字体名（留空则使用所选预设）。 */
    readonly customFont: string;
    /** 精读正文字号（15px–22px）。 */
    readonly readingFontSize: number;
    /** 精读行高：compact (1.6) / comfortable (1.75) / relaxed (1.9)。 */
    readonly readingLineHeight: CosmosReadingLineHeight;
    /** 精读正文版宽：focused (680px) / magazine (780px) / wide (900px)。 */
    readonly readingWidth: CosmosReadingWidth;
    /** 信息流卡片密度：comfortable（舒展）/ compact（紧凑）。 */
    readonly feedDensity: CosmosFeedDensity;
    /** 动效偏好：standard（标准）/ reduced（减少动效）。 */
    readonly motionPreference: CosmosMotionPreference;
}

export const DEFAULT_COSMOS_UI_PREFERENCES: CosmosUiPreferences = {
    appearanceMode: "light",
    lightTheme: "warm-paper",
    darkTheme: "warm-vinyl",
    uiFontSize: "comfortable",
    fontPreset: "editorial",
    customFont: "",
    readingFontSize: 17,
    readingLineHeight: "comfortable",
    readingWidth: "magazine",
    feedDensity: "comfortable",
    motionPreference: "standard",
};

export const UI_FONT_SCALE: Readonly<Record<CosmosUiFontSize, Readonly<Record<string, string>>>> = {
    standard: {
        "--cosmos-ui-size": "14px",
        "--text-2xs": "12px",
        "--text-xs": "13px",
        "--text-sm": "14px",
        "--text-base": "14.5px",
        "--text-md": "14.5px",
        "--text-lg": "16.5px",
        "--text-xl": "20px",
        "--cosmos-body-sm": "13.5px",
        "--cosmos-card-summary": "13.5px",
        "--cosmos-card-title": "17.5px",
    },
    comfortable: {
        "--cosmos-ui-size": "15px",
        "--text-2xs": "12.5px",
        "--text-xs": "13.5px",
        "--text-sm": "15px",
        "--text-base": "15.5px",
        "--text-md": "15.5px",
        "--text-lg": "17.5px",
        "--text-xl": "21px",
        "--cosmos-body-sm": "14.5px",
        "--cosmos-card-summary": "14.5px",
        "--cosmos-card-title": "18.5px",
    },
    relaxed: {
        "--cosmos-ui-size": "16px",
        "--text-2xs": "13px",
        "--text-xs": "14.5px",
        "--text-sm": "16px",
        "--text-base": "16.5px",
        "--text-md": "16.5px",
        "--text-lg": "18.5px",
        "--text-xl": "22px",
        "--cosmos-body-sm": "15.5px",
        "--cosmos-card-summary": "15.5px",
        "--cosmos-card-title": "19.5px",
    },
};

export const FONT_PRESET_STACKS: Readonly<Record<CosmosFontPreset, {readonly ui: string; readonly display: string; readonly mono: string}>> = {
    sans: {
        ui: '"Inter", "HarmonyOS Sans SC", "PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", system-ui, -apple-system, sans-serif',
        display: '"Inter", "HarmonyOS Sans SC", "PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", system-ui, -apple-system, sans-serif',
        mono: '"JetBrains Mono", "Fira Code", "Cascadia Code", ui-monospace, SFMono-Regular, Menlo, monospace',
    },
    editorial: {
        ui: '"Inter", "HarmonyOS Sans SC", "PingFang SC", "Noto Sans CJK SC", "Microsoft YaHei", system-ui, -apple-system, sans-serif',
        display: '"Newsreader", "Source Han Serif SC", "Noto Serif CJK SC", "Songti SC", "STSong", Georgia, serif',
        mono: '"JetBrains Mono", "Fira Code", "Cascadia Code", ui-monospace, SFMono-Regular, Menlo, monospace',
    },
    "book-serif": {
        ui: '"Source Han Serif SC", "Noto Serif CJK SC", "Songti SC", "STSong", "LXGW WenKai", Georgia, "Times New Roman", serif',
        display: '"Source Han Serif SC", "Noto Serif CJK SC", "Songti SC", "STSong", "LXGW WenKai", Georgia, "Times New Roman", serif',
        mono: '"JetBrains Mono", "Fira Code", "Cascadia Code", ui-monospace, SFMono-Regular, Menlo, monospace',
    },
    mono: {
        ui: '"JetBrains Mono", "Fira Code", "Cascadia Code", "Noto Sans Mono CJK SC", "PingFang SC", ui-monospace, SFMono-Regular, Menlo, monospace',
        display: '"JetBrains Mono", "Fira Code", "Cascadia Code", "Noto Sans Mono CJK SC", "PingFang SC", ui-monospace, SFMono-Regular, Menlo, monospace',
        mono: '"JetBrains Mono", "Fira Code", "Cascadia Code", ui-monospace, SFMono-Regular, Menlo, monospace',
    },
};

export const READING_LINE_HEIGHT_VALUES: Readonly<Record<CosmosReadingLineHeight, string>> = {
    compact: "1.6",
    comfortable: "1.75",
    relaxed: "1.9",
};

export const READING_WIDTH_VALUES: Readonly<Record<CosmosReadingWidth, string>> = {
    focused: "680px",
    magazine: "780px",
    wide: "900px",
};

const FEED_DENSITY_VALUES: Readonly<Record<CosmosFeedDensity, Readonly<Record<string, string>>>> = {
    comfortable: {
        "--cosmos-card-pad": "20px",
        "--cosmos-card-gap": "12px",
        "--cosmos-grid-gap": "20px",
    },
    compact: {
        "--cosmos-card-pad": "14px",
        "--cosmos-card-gap": "8px",
        "--cosmos-grid-gap": "14px",
    },
};

const MOTION_VALUES: Readonly<Record<CosmosMotionPreference, Readonly<Record<string, string>>>> = {
    standard: {
        "--motion-fast": "120ms",
        "--motion-base": "180ms",
        "--motion-move": "280ms",
        "--motion-enter": "320ms",
        "--motion-layout": "470ms",
        "--motion-dialog": "340ms",
        "--motion-dialog-leave": "260ms",
    },
    reduced: {
        "--motion-fast": "0ms",
        "--motion-base": "0ms",
        "--motion-move": "0ms",
        "--motion-enter": "0ms",
        "--motion-layout": "0ms",
        "--motion-dialog": "0ms",
        "--motion-dialog-leave": "0ms",
    },
};

/** 清洗本机字体名，过滤分号、引号、花括号与控制字符，避免 CSS 注入。 */
export function sanitizeCustomFontName(raw: unknown): string {
    if (typeof raw !== "string") return "";
    const cleaned = raw
        .replace(/[\u0000-\u001f\u007f;"'{}<>\\]/gu, "")
        .replace(/\s+/gu, " ")
        .trim();
    return cleaned.slice(0, 80);
}

function clampReadingSize(raw: unknown): number {
    if (typeof raw !== "number" || !Number.isFinite(raw)) return DEFAULT_COSMOS_UI_PREFERENCES.readingFontSize;
    return Math.min(READING_FONT_SIZE_MAX, Math.max(READING_FONT_SIZE_MIN, Math.round(raw)));
}

function pickOne<T extends string>(raw: unknown, allowed: readonly T[], fallback: T): T {
    return typeof raw === "string" && (allowed as readonly string[]).includes(raw) ? (raw as T) : fallback;
}

export function normalizeCosmosPreferences(raw: unknown): CosmosUiPreferences {
    if (typeof raw !== "object" || raw === null || Array.isArray(raw)) {
        return DEFAULT_COSMOS_UI_PREFERENCES;
    }
    const obj = raw as Record<string, unknown>;
    return {
        appearanceMode: pickOne(obj.appearanceMode, COSMOS_APPEARANCE_MODES, DEFAULT_COSMOS_UI_PREFERENCES.appearanceMode),
        lightTheme: isCosmosLightTheme(obj.lightTheme) ? obj.lightTheme : DEFAULT_COSMOS_UI_PREFERENCES.lightTheme,
        darkTheme: isCosmosDarkTheme(obj.darkTheme) ? obj.darkTheme : DEFAULT_COSMOS_UI_PREFERENCES.darkTheme,
        uiFontSize: pickOne(obj.uiFontSize, COSMOS_UI_FONT_SIZES, DEFAULT_COSMOS_UI_PREFERENCES.uiFontSize),
        fontPreset: pickOne(obj.fontPreset, COSMOS_FONT_PRESETS, DEFAULT_COSMOS_UI_PREFERENCES.fontPreset),
        customFont: sanitizeCustomFontName(obj.customFont),
        readingFontSize: clampReadingSize(obj.readingFontSize),
        readingLineHeight: pickOne(obj.readingLineHeight, COSMOS_READING_LINE_HEIGHTS, DEFAULT_COSMOS_UI_PREFERENCES.readingLineHeight),
        readingWidth: pickOne(obj.readingWidth, COSMOS_READING_WIDTHS, DEFAULT_COSMOS_UI_PREFERENCES.readingWidth),
        feedDensity: pickOne(obj.feedDensity, COSMOS_FEED_DENSITIES, DEFAULT_COSMOS_UI_PREFERENCES.feedDensity),
        motionPreference: pickOne(obj.motionPreference, COSMOS_MOTION_PREFERENCES, DEFAULT_COSMOS_UI_PREFERENCES.motionPreference),
    };
}

export function resolveEffectiveAppearance(mode: CosmosAppearanceMode, systemPrefersDark: boolean): CosmosAppearance {
    if (mode === "system") return systemPrefersDark ? "dark" : "light";
    return mode;
}

export function resolveActiveThemeId(prefs: CosmosUiPreferences, systemPrefersDark: boolean): CosmosThemeId {
    const appearance = resolveEffectiveAppearance(prefs.appearanceMode, systemPrefersDark);
    return appearance === "dark" ? prefs.darkTheme : prefs.lightTheme;
}

export function resolveFontStacks(fontPreset: CosmosFontPreset, customFont: string): {readonly ui: string; readonly display: string; readonly mono: string} {
    const base = FONT_PRESET_STACKS[fontPreset];
    const safeCustom = sanitizeCustomFontName(customFont);
    if (safeCustom === "") return base;
    const quoted = `"${safeCustom}"`;
    return {
        ui: `${quoted}, ${base.ui}`,
        display: `${quoted}, ${base.display}`,
        mono: base.mono,
    };
}

export function buildPreferenceCssVariables(prefs: CosmosUiPreferences): Readonly<Record<string, string>> {
    const fonts = resolveFontStacks(prefs.fontPreset, prefs.customFont);
    return {
        ...UI_FONT_SCALE[prefs.uiFontSize],
        ...FEED_DENSITY_VALUES[prefs.feedDensity],
        ...MOTION_VALUES[prefs.motionPreference],
        "--font-ui": fonts.ui,
        "--font-display": fonts.display,
        "--font-mono": fonts.mono,
        "--cosmos-reading-size": `${String(prefs.readingFontSize)}px`,
        "--cosmos-reading-leading": READING_LINE_HEIGHT_VALUES[prefs.readingLineHeight],
        "--cosmos-reading-width": READING_WIDTH_VALUES[prefs.readingWidth],
    };
}
