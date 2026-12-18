/**
 * Cosmos 五套精选昼夜纸墨配色：
 * - 昼间 3 套：`warm-paper`（温润沙白，默认）、`xuan-parchment`（宣纸暖羊皮）、`editorial-mist`（冷雾编辑室）；
 * - 夜间 2 套：`warm-vinyl`（暖黑胶暗房，默认）、`deep-pine`（深松墨夜）。
 *
 * 只有这里写字面颜色。界面组件一律读变量；安全 HTML 沙箱是另一个文档、读不到宿主变量，
 * 所以 `shared/safe-html/sandbox.ts` 也从这里取值。
 *
 * 前半是 nb-ui 的配色变量（nb-ui 组件跟着换色），`--cosmos-*` 是本应用自己的角色。
 */

export type CosmosAppearance = "light" | "dark";

export const COSMOS_LIGHT_THEMES = ["warm-paper", "xuan-parchment", "editorial-mist"] as const;
export type CosmosLightTheme = (typeof COSMOS_LIGHT_THEMES)[number];

export const COSMOS_DARK_THEMES = ["warm-vinyl", "deep-pine"] as const;
export type CosmosDarkTheme = (typeof COSMOS_DARK_THEMES)[number];

export const COSMOS_THEME_IDS = [...COSMOS_LIGHT_THEMES, ...COSMOS_DARK_THEMES] as const;
export type CosmosThemeId = (typeof COSMOS_THEME_IDS)[number];

export interface CosmosThemeDefinition {
    readonly id: CosmosThemeId;
    readonly appearance: CosmosAppearance;
    /** 用于设置中心主题卡三联色块预览的纯色值（外框画布 / 纸面主底 / 点睛墨色）。 */
    readonly swatches: readonly [string, string, string];
    readonly palette: Readonly<Record<string, string>>;
}

const WARM_PAPER_PALETTE: Readonly<Record<string, string>> = {
    "--color-scheme": "light",
    "--cosmos-frame-bg": "#ebe8e1",
    "--bg-main": "#fdfcfa",
    "--bg-panel": "#ffffff",
    "--bg-sidebar": "#f6f4ee",
    "--bg-subtle": "#f4f1ea",
    "--bg-input": "#ffffff",
    "--control-surface": "#f4f1ea",
    "--bg-hover": "#ece7dd",
    "--text-main": "#1c1a17",
    "--text-secondary": "#57524a",
    "--text-muted": "#867f74",
    "--text-inverse": "#fdfcfa",
    "--border-color": "rgba(28, 26, 23, 0.12)",
    "--border-strong": "rgba(28, 26, 23, 0.18)",
    "--border-accent": "rgba(31, 81, 63, 0.24)",
    "--accent-main": "#1f513f",
    "--accent-bg": "#e8f1ec",
    "--accent-text": "#1f513f",
    "--selection-bg": "rgba(31, 81, 63, 0.2)",
    "--status-success": "#1f513f",
    "--status-success-bg": "#e8f1ec",
    "--status-warning": "#b85a34",
    "--status-warning-bg": "#f7eae4",
    "--shadow-color": "#1c1a17",
    "--shadow-panel": "0 1px 2px rgba(28, 26, 23, 0.03), 0 6px 18px -10px rgba(28, 26, 23, 0.07)",
    "--overlay-bg": "rgba(24, 21, 17, 0.32)",
    "--cosmos-clay": "#b85a34",
    "--cosmos-clay-bg": "#f7eae4",
    "--cosmos-line": "rgba(28, 26, 23, 0.072)",
    "--cosmos-inset-deep": "#ece7dd",
    "--cosmos-glass": "rgba(253, 252, 250, 0.86)",
    "--cosmos-glass-strong": "rgba(253, 252, 250, 0.92)",
    "--cosmos-pill-bg": "rgba(253, 252, 250, 0.88)",
    "--cosmos-pill-border": "rgba(28, 26, 23, 0.088)",
    "--cosmos-shadow-island": "0 1px 2px rgba(28, 26, 23, 0.035), 0 10px 30px -14px rgba(28, 26, 23, 0.09)",
    "--cosmos-shadow-pill": "0 2px 6px rgba(28, 26, 23, 0.045), 0 12px 32px -10px rgba(28, 26, 23, 0.12)",
    "--cosmos-shadow-sheet": "0 24px 80px -18px rgba(18, 16, 13, 0.34), 0 2px 8px rgba(18, 16, 13, 0.08)",
    "--cosmos-gutter-capsule": "rgba(112, 104, 92, 0.56)",
    "--cosmos-gutter-capsule-idle": "rgba(120, 113, 102, 0.24)",
    "--cosmos-skeleton": "#efece5",
    "--cosmos-skeleton-shine": "#faf8f3",
    "--cosmos-lift": "0 3px 10px rgba(28, 26, 23, 0.06), 0 16px 34px -14px rgba(28, 26, 23, 0.13)",
    "--cosmos-shadow-nav-pill": "0 1px 3px rgba(28, 26, 23, 0.06), 0 4px 12px -4px rgba(28, 26, 23, 0.08)",
    "--cosmos-qr-bg": "#ffffff",
};

const XUAN_PARCHMENT_PALETTE: Readonly<Record<string, string>> = {
    "--color-scheme": "light",
    "--cosmos-frame-bg": "#e4dccb",
    "--bg-main": "#f9f3e6",
    "--bg-panel": "#fdf9ef",
    "--bg-sidebar": "#f1e9d8",
    "--bg-subtle": "#ede4d0",
    "--bg-input": "#fdfaf1",
    "--control-surface": "#ede4d0",
    "--bg-hover": "#e4d8c0",
    "--text-main": "#261f16",
    "--text-secondary": "#5c5142",
    "--text-muted": "#877a68",
    "--text-inverse": "#fdf9ef",
    "--border-color": "rgba(38, 31, 22, 0.13)",
    "--border-strong": "rgba(38, 31, 22, 0.21)",
    "--border-accent": "rgba(124, 67, 36, 0.28)",
    "--accent-main": "#7c4324",
    "--accent-bg": "#f3e5d7",
    "--accent-text": "#6e3a1e",
    "--selection-bg": "rgba(124, 67, 36, 0.18)",
    "--status-success": "#2e5c45",
    "--status-success-bg": "#e6efe8",
    "--status-warning": "#b34d28",
    "--status-warning-bg": "#f6e5dc",
    "--shadow-color": "#261f16",
    "--shadow-panel": "0 1px 2px rgba(38, 31, 22, 0.04), 0 6px 18px -10px rgba(38, 31, 22, 0.09)",
    "--overlay-bg": "rgba(30, 24, 16, 0.34)",
    "--cosmos-clay": "#b34d28",
    "--cosmos-clay-bg": "#f6e5dc",
    "--cosmos-line": "rgba(38, 31, 22, 0.082)",
    "--cosmos-inset-deep": "#e4d8c0",
    "--cosmos-glass": "rgba(249, 243, 230, 0.88)",
    "--cosmos-glass-strong": "rgba(253, 249, 239, 0.94)",
    "--cosmos-pill-bg": "rgba(253, 249, 239, 0.9)",
    "--cosmos-pill-border": "rgba(38, 31, 22, 0.096)",
    "--cosmos-shadow-island": "0 1px 2px rgba(38, 31, 22, 0.045), 0 10px 30px -14px rgba(38, 31, 22, 0.11)",
    "--cosmos-shadow-pill": "0 2px 6px rgba(38, 31, 22, 0.055), 0 12px 32px -10px rgba(38, 31, 22, 0.14)",
    "--cosmos-shadow-sheet": "0 24px 80px -18px rgba(26, 20, 13, 0.36), 0 2px 8px rgba(26, 20, 13, 0.09)",
    "--cosmos-gutter-capsule": "rgba(116, 101, 80, 0.58)",
    "--cosmos-gutter-capsule-idle": "rgba(116, 101, 80, 0.25)",
    "--cosmos-skeleton": "#e9dfcc",
    "--cosmos-skeleton-shine": "#f7f0e2",
    "--cosmos-lift": "0 3px 10px rgba(38, 31, 22, 0.07), 0 16px 34px -14px rgba(38, 31, 22, 0.14)",
    "--cosmos-shadow-nav-pill": "0 1px 3px rgba(38, 31, 22, 0.07), 0 4px 12px -4px rgba(38, 31, 22, 0.09)",
    "--cosmos-qr-bg": "#ffffff",
};

const EDITORIAL_MIST_PALETTE: Readonly<Record<string, string>> = {
    "--color-scheme": "light",
    "--cosmos-frame-bg": "#e3e8ee",
    "--bg-main": "#f8fafc",
    "--bg-panel": "#ffffff",
    "--bg-sidebar": "#eff3f7",
    "--bg-subtle": "#ebf0f5",
    "--bg-input": "#ffffff",
    "--control-surface": "#ebf0f5",
    "--bg-hover": "#e0e7ef",
    "--text-main": "#151c24",
    "--text-secondary": "#4a5666",
    "--text-muted": "#758293",
    "--text-inverse": "#f8fafc",
    "--border-color": "rgba(21, 28, 36, 0.11)",
    "--border-strong": "rgba(21, 28, 36, 0.19)",
    "--border-accent": "rgba(31, 78, 114, 0.26)",
    "--accent-main": "#1f4e72",
    "--accent-bg": "#e5eff7",
    "--accent-text": "#1b4566",
    "--selection-bg": "rgba(31, 78, 114, 0.18)",
    "--status-success": "#1f5a46",
    "--status-success-bg": "#e6f2ec",
    "--status-warning": "#b65734",
    "--status-warning-bg": "#f7e9e3",
    "--shadow-color": "#151c24",
    "--shadow-panel": "0 1px 2px rgba(21, 28, 36, 0.03), 0 6px 18px -10px rgba(21, 28, 36, 0.075)",
    "--overlay-bg": "rgba(17, 23, 30, 0.34)",
    "--cosmos-clay": "#b65734",
    "--cosmos-clay-bg": "#f7e9e3",
    "--cosmos-line": "rgba(21, 28, 36, 0.075)",
    "--cosmos-inset-deep": "#e0e7ef",
    "--cosmos-glass": "rgba(248, 250, 252, 0.86)",
    "--cosmos-glass-strong": "rgba(255, 255, 255, 0.92)",
    "--cosmos-pill-bg": "rgba(255, 255, 255, 0.88)",
    "--cosmos-pill-border": "rgba(21, 28, 36, 0.088)",
    "--cosmos-shadow-island": "0 1px 2px rgba(21, 28, 36, 0.035), 0 10px 30px -14px rgba(21, 28, 36, 0.095)",
    "--cosmos-shadow-pill": "0 2px 6px rgba(21, 28, 36, 0.05), 0 12px 32px -10px rgba(21, 28, 36, 0.12)",
    "--cosmos-shadow-sheet": "0 24px 80px -18px rgba(13, 18, 24, 0.34), 0 2px 8px rgba(13, 18, 24, 0.08)",
    "--cosmos-gutter-capsule": "rgba(96, 110, 128, 0.56)",
    "--cosmos-gutter-capsule-idle": "rgba(96, 110, 128, 0.24)",
    "--cosmos-skeleton": "#e7edf3",
    "--cosmos-skeleton-shine": "#f4f7fa",
    "--cosmos-lift": "0 3px 10px rgba(21, 28, 36, 0.06), 0 16px 34px -14px rgba(21, 28, 36, 0.13)",
    "--cosmos-shadow-nav-pill": "0 1px 3px rgba(21, 28, 36, 0.06), 0 4px 12px -4px rgba(21, 28, 36, 0.08)",
    "--cosmos-qr-bg": "#ffffff",
};

const WARM_VINYL_PALETTE: Readonly<Record<string, string>> = {
    "--color-scheme": "dark",
    "--cosmos-frame-bg": "#0d0e11",
    "--bg-main": "#171b24",
    "--bg-panel": "#1f2430",
    "--bg-sidebar": "#14171e",
    "--bg-subtle": "#262c3a",
    "--bg-input": "#262c3a",
    "--control-surface": "#262c3a",
    "--bg-hover": "#2f3647",
    "--text-main": "#f2eee6",
    "--text-secondary": "#b7b3a8",
    "--text-muted": "#8c8982",
    "--text-inverse": "#0d0e11",
    "--border-color": "rgba(242, 238, 230, 0.13)",
    "--border-strong": "rgba(242, 238, 230, 0.2)",
    "--border-accent": "rgba(88, 173, 141, 0.34)",
    "--accent-main": "#58ad8d",
    "--accent-bg": "rgba(88, 173, 141, 0.16)",
    "--accent-text": "#6ec4a1",
    "--selection-bg": "rgba(88, 173, 141, 0.3)",
    "--status-success": "#58ad8d",
    "--status-success-bg": "rgba(88, 173, 141, 0.16)",
    "--status-warning": "#df825c",
    "--status-warning-bg": "rgba(223, 130, 92, 0.16)",
    "--shadow-color": "#000000",
    "--shadow-panel": "0 1px 2px rgba(0, 0, 0, 0.28), 0 8px 22px -12px rgba(0, 0, 0, 0.46)",
    "--overlay-bg": "rgba(6, 7, 10, 0.62)",
    "--cosmos-clay": "#df825c",
    "--cosmos-clay-bg": "rgba(223, 130, 92, 0.16)",
    "--cosmos-line": "rgba(242, 238, 230, 0.08)",
    "--cosmos-inset-deep": "#2f3647",
    "--cosmos-glass": "rgba(23, 27, 36, 0.86)",
    "--cosmos-glass-strong": "rgba(26, 31, 41, 0.94)",
    "--cosmos-pill-bg": "rgba(23, 27, 36, 0.88)",
    "--cosmos-pill-border": "rgba(242, 238, 230, 0.11)",
    "--cosmos-shadow-island": "0 1px 2px rgba(0, 0, 0, 0.38), 0 14px 36px -14px rgba(0, 0, 0, 0.6)",
    "--cosmos-shadow-pill": "0 4px 12px rgba(0, 0, 0, 0.38), 0 14px 34px -10px rgba(0, 0, 0, 0.56)",
    "--cosmos-shadow-sheet": "0 28px 90px -16px rgba(0, 0, 0, 0.72), 0 2px 8px rgba(0, 0, 0, 0.35)",
    "--cosmos-gutter-capsule": "rgba(195, 198, 206, 0.48)",
    "--cosmos-gutter-capsule-idle": "rgba(195, 198, 206, 0.22)",
    "--cosmos-skeleton": "#232836",
    "--cosmos-skeleton-shine": "#2e3547",
    "--cosmos-lift": "0 4px 14px rgba(0, 0, 0, 0.36), 0 18px 36px -14px rgba(0, 0, 0, 0.6)",
    "--cosmos-shadow-nav-pill": "0 2px 8px rgba(0, 0, 0, 0.32), 0 1px 2px rgba(0, 0, 0, 0.24)",
    "--cosmos-qr-bg": "#ffffff",
};

const DEEP_PINE_PALETTE: Readonly<Record<string, string>> = {
    "--color-scheme": "dark",
    "--cosmos-frame-bg": "#0a100e",
    "--bg-main": "#111b18",
    "--bg-panel": "#172420",
    "--bg-sidebar": "#0e1714",
    "--bg-subtle": "#1e2e29",
    "--bg-input": "#1e2e29",
    "--control-surface": "#1e2e29",
    "--bg-hover": "#263a34",
    "--text-main": "#edf2ee",
    "--text-secondary": "#b1c0b7",
    "--text-muted": "#7f9388",
    "--text-inverse": "#0a100e",
    "--border-color": "rgba(237, 242, 238, 0.13)",
    "--border-strong": "rgba(237, 242, 238, 0.22)",
    "--border-accent": "rgba(98, 184, 149, 0.36)",
    "--accent-main": "#62b895",
    "--accent-bg": "rgba(98, 184, 149, 0.17)",
    "--accent-text": "#7fd1ae",
    "--selection-bg": "rgba(98, 184, 149, 0.3)",
    "--status-success": "#62b895",
    "--status-success-bg": "rgba(98, 184, 149, 0.17)",
    "--status-warning": "#e08762",
    "--status-warning-bg": "rgba(224, 135, 98, 0.17)",
    "--shadow-color": "#000000",
    "--shadow-panel": "0 1px 2px rgba(0, 0, 0, 0.3), 0 8px 22px -12px rgba(0, 0, 0, 0.5)",
    "--overlay-bg": "rgba(5, 9, 8, 0.65)",
    "--cosmos-clay": "#e08762",
    "--cosmos-clay-bg": "rgba(224, 135, 98, 0.17)",
    "--cosmos-line": "rgba(237, 242, 238, 0.085)",
    "--cosmos-inset-deep": "#263a34",
    "--cosmos-glass": "rgba(17, 27, 24, 0.88)",
    "--cosmos-glass-strong": "rgba(20, 32, 28, 0.94)",
    "--cosmos-pill-bg": "rgba(17, 27, 24, 0.9)",
    "--cosmos-pill-border": "rgba(237, 242, 238, 0.12)",
    "--cosmos-shadow-island": "0 1px 2px rgba(0, 0, 0, 0.4), 0 14px 36px -14px rgba(0, 0, 0, 0.64)",
    "--cosmos-shadow-pill": "0 4px 12px rgba(0, 0, 0, 0.4), 0 14px 34px -10px rgba(0, 0, 0, 0.58)",
    "--cosmos-shadow-sheet": "0 28px 90px -16px rgba(0, 0, 0, 0.74), 0 2px 8px rgba(0, 0, 0, 0.36)",
    "--cosmos-gutter-capsule": "rgba(177, 192, 183, 0.48)",
    "--cosmos-gutter-capsule-idle": "rgba(177, 192, 183, 0.22)",
    "--cosmos-skeleton": "#1a2924",
    "--cosmos-skeleton-shine": "#243731",
    "--cosmos-lift": "0 4px 14px rgba(0, 0, 0, 0.38), 0 18px 36px -14px rgba(0, 0, 0, 0.62)",
    "--cosmos-shadow-nav-pill": "0 2px 8px rgba(0, 0, 0, 0.34), 0 1px 2px rgba(0, 0, 0, 0.26)",
    "--cosmos-qr-bg": "#ffffff",
};

export const COSMOS_THEMES: Readonly<Record<CosmosThemeId, CosmosThemeDefinition>> = {
    "warm-paper": {
        id: "warm-paper",
        appearance: "light",
        swatches: ["#ebe8e1", "#fdfcfa", "#1f513f"],
        palette: WARM_PAPER_PALETTE,
    },
    "xuan-parchment": {
        id: "xuan-parchment",
        appearance: "light",
        swatches: ["#e4dccb", "#f9f3e6", "#7c4324"],
        palette: XUAN_PARCHMENT_PALETTE,
    },
    "editorial-mist": {
        id: "editorial-mist",
        appearance: "light",
        swatches: ["#e3e8ee", "#f8fafc", "#1f4e72"],
        palette: EDITORIAL_MIST_PALETTE,
    },
    "warm-vinyl": {
        id: "warm-vinyl",
        appearance: "dark",
        swatches: ["#0d0e11", "#1f2430", "#58ad8d"],
        palette: WARM_VINYL_PALETTE,
    },
    "deep-pine": {
        id: "deep-pine",
        appearance: "dark",
        swatches: ["#0a100e", "#172420", "#62b895"],
        palette: DEEP_PINE_PALETTE,
    },
};

export function isCosmosThemeId(raw: unknown): raw is CosmosThemeId {
    return typeof raw === "string" && (COSMOS_THEME_IDS as readonly string[]).includes(raw);
}

export function isCosmosLightTheme(raw: unknown): raw is CosmosLightTheme {
    return typeof raw === "string" && (COSMOS_LIGHT_THEMES as readonly string[]).includes(raw);
}

export function isCosmosDarkTheme(raw: unknown): raw is CosmosDarkTheme {
    return typeof raw === "string" && (COSMOS_DARK_THEMES as readonly string[]).includes(raw);
}

export function resolveCosmosPalette(themeId: CosmosThemeId): Readonly<Record<string, string>> {
    return COSMOS_THEMES[themeId].palette;
}

/** 兼容入口：按昼夜取默认配色。 */
export const COSMOS_PALETTE: Readonly<Record<CosmosAppearance, Readonly<Record<string, string>>>> = {
    light: WARM_PAPER_PALETTE,
    dark: WARM_VINYL_PALETTE,
};

/** 不随昼夜变的尺寸角色。 */
export const COSMOS_SHAPE: Readonly<Record<string, string>> = {
    "--cosmos-frame-gap": "10px",
    "--cosmos-radius-nav": "20px",
    "--cosmos-radius-gallery": "22px",
    "--cosmos-radius-card": "18px",
    "--cosmos-radius-hero": "20px",
    "--cosmos-radius-sheet": "24px",
    "--cosmos-radius-drawer": "20px",
    "--radius-dialog": "20px",
    "--radius-window": "20px",
};
