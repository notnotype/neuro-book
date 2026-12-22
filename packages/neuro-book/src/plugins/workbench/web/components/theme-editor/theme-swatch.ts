/**
 * 一套主题在设置里的“预览色”：窗口底、侧栏、纸面、文字、强调五个颜色，取它在某个明暗下实际生效的配色（主题包缺省盖上声明里
 * 写的）。读不出时给 `null`，调用方不画那一块。
 */

import {USER_THEME_PLUGIN} from "../../../shared/user-themes";
import type {ThemeEntry} from "../../themes";

export interface ThemeSwatch {
    readonly background: string | null;
    readonly sidebar: string | null;
    readonly panel: string | null;
    readonly text: string | null;
    readonly accent: string | null;
}

export function themeSwatch(entry: ThemeEntry, appearance: "light" | "dark", baseColors: (base: string, appearance: "light" | "dark") => Readonly<Record<string, string>>): ThemeSwatch {
    const colors = {...baseColors(entry.declaration.base, appearance), ...(entry.declaration[appearance].colors ?? {})};
    const of = (name: string): string | null => colors[name] ?? null;
    return {background: of("--bg-main"), sidebar: of("--bg-sidebar"), panel: of("--bg-panel"), text: of("--text-main"), accent: of("--accent-main")};
}

/** 自带主题各取名字里最有辨识的一个字，按从暖到冷的次序；别的主题取标题的第一个字。 */
const GLYPHS: Readonly<Record<string, string>> = {nbook: "米", xiang: "缃", "eye-sepia": "笺", "eye-green": "绿", "moon-gray": "月", macos: "素"};

/** 排开的次序：自带的几套、插件带来的、我的主题；同一类里照目录原来的次序。 */
export function themeOrder(themes: ReadonlyArray<ThemeEntry>): ReadonlyArray<ThemeEntry> {
    const builtin = Object.keys(GLYPHS);
    const rank = (entry: ThemeEntry): number => {
        const at = builtin.indexOf(entry.id);
        return at !== -1 ? at : entry.plugin === USER_THEME_PLUGIN ? builtin.length + 1 : builtin.length;
    };
    return [...themes].sort((left, right) => rank(left) - rank(right));
}

/** 预览上写的那个字。`title` 是翻好的标题；标题是空的（正在改名）时不写。 */
export function themeGlyph(id: string, title: string): string {
    return GLYPHS[id] ?? [...title.trim()][0] ?? "";
}
