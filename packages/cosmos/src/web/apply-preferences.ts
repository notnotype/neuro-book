/**
 * 宿主侧无闪烁应用外观、字体排版与动效偏好到 `document.documentElement`：
 * - `boot.ts` 在挂载前即读取本机缓存应用一次，避免首屏闪烁或字号跳动；
 * - 工作台插件激活后以 `cosmos.settings` 的 `ui.preferences` 为真相源回写并监听系统配色变化。
 */

import {applyColorway} from "@notnotype/nb-ui/colorway";
import {installTheme, isThemeInstalled} from "@notnotype/nb-ui/theme";
import nbookTheme from "@notnotype/nb-ui/themes/nbook";

import {COSMOS_SHAPE, COSMOS_THEMES} from "cosmos/shared/palette";
import type {CosmosAppearance, CosmosThemeId} from "cosmos/shared/palette";
import {
    buildPreferenceCssVariables,
    COSMOS_UI_PREFS_CACHE_KEY,
    DEFAULT_COSMOS_UI_PREFERENCES,
    normalizeCosmosPreferences,
    resolveActiveThemeId,
} from "cosmos/shared/preferences";
import type {CosmosUiPreferences} from "cosmos/shared/preferences";

export function detectSystemDark(): boolean {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return false;
    try {
        return window.matchMedia("(prefers-color-scheme: dark)").matches;
    } catch {
        return false;
    }
}

export function readCachedCosmosPreferences(): CosmosUiPreferences {
    if (typeof window === "undefined") return DEFAULT_COSMOS_UI_PREFERENCES;
    try {
        const raw = window.localStorage.getItem(COSMOS_UI_PREFS_CACHE_KEY);
        if (raw === null) return DEFAULT_COSMOS_UI_PREFERENCES;
        return normalizeCosmosPreferences(JSON.parse(raw));
    } catch {
        return DEFAULT_COSMOS_UI_PREFERENCES;
    }
}

export function writeCachedCosmosPreferences(prefs: CosmosUiPreferences): void {
    if (typeof window === "undefined") return;
    try {
        window.localStorage.setItem(COSMOS_UI_PREFS_CACHE_KEY, JSON.stringify(prefs));
    } catch {
        // localStorage 不可用（无痕/受限环境）时静默忽略，仍以 cosmos.settings 为真相源
    }
}

export function applyCosmosPreferencesToDocument(
    prefs: CosmosUiPreferences,
    systemPrefersDark: boolean = detectSystemDark(),
): {readonly appearance: CosmosAppearance; readonly themeId: CosmosThemeId} {
    const themeId = resolveActiveThemeId(prefs, systemPrefersDark);
    const themeDef = COSMOS_THEMES[themeId];
    const appearance = themeDef.appearance;

    if (typeof document !== "undefined") {
        if (!isThemeInstalled(nbookTheme.manifest.id)) {
            installTheme(nbookTheme);
        }
        const colorway = nbookTheme.colorways?.[appearance === "dark" ? "nbook-dark" : "nbook-light"];
        const prefVars = buildPreferenceCssVariables(prefs);
        applyColorway(document.documentElement, {
            ...colorway,
            ...themeDef.palette,
            ...COSMOS_SHAPE,
            ...prefVars,
        });
        document.documentElement.setAttribute("data-nb-theme", nbookTheme.manifest.id);
        document.documentElement.setAttribute("data-nb-appearance", appearance);
        document.documentElement.setAttribute("data-cosmos-theme", themeId);
        document.documentElement.setAttribute("data-cosmos-density", prefs.feedDensity);
        document.documentElement.setAttribute("data-cosmos-motion", prefs.motionPreference);
    }

    return {appearance, themeId};
}

export function subscribeSystemColorScheme(onChange: (prefersDark: boolean) => void): () => void {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return () => {};
    try {
        const mql = window.matchMedia("(prefers-color-scheme: dark)");
        const handler = (event: MediaQueryListEvent): void => onChange(event.matches);
        if (typeof mql.addEventListener === "function") {
            mql.addEventListener("change", handler);
            return () => mql.removeEventListener("change", handler);
        }
        return () => {};
    } catch {
        return () => {};
    }
}
