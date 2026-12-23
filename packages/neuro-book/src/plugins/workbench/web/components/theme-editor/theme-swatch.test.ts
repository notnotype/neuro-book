import {describe, expect, it} from "bun:test";

import type {ThemeEntry} from "../../themes";
import {themeGlyph, themeOrder, themeSwatch} from "./theme-swatch";

const BASE = (base: string, appearance: "light" | "dark") => (appearance === "light" ? {"--bg-main": "#ffffff", "--text-main": "#111111", "--accent-main": "#2563eb"} : {"--bg-main": "#101010", "--text-main": "#eeeeee", "--accent-main": "#60a5fa"});

const entry = (light: Record<string, string>): ThemeEntry => ({id: "user:1", plugin: "user", declaration: {title: "夜读", base: "nbook", light: {colors: light}, dark: {}}});

describe("主题的预览色", () => {
    it("声明里写的盖在主题包缺省配色上，没写的取缺省", () => {
        expect(themeSwatch(entry({"--bg-main": "#f3ead8", "--bg-sidebar": "#eee0c0"}), "light", BASE)).toEqual({background: "#f3ead8", sidebar: "#eee0c0", panel: null, text: "#111111", accent: "#2563eb"});
    });

    it("取的是被问的那个明暗", () => {
        expect(themeSwatch(entry({"--bg-main": "#f3ead8"}), "dark", BASE)).toMatchObject({background: "#101010", text: "#eeeeee", accent: "#60a5fa"});
    });

    it("缺省配色也读不出时给 null，调用方不画那一块", () => {
        expect(themeSwatch(entry({}), "light", () => ({}))).toEqual({background: null, sidebar: null, panel: null, text: null, accent: null});
    });

    it("排开的次序：自带的在前、插件带来的其次、我的主题最后", () => {
        const named = (id: string, plugin: string): ThemeEntry => ({...entry({}), id, plugin});
        expect(themeOrder([named("eye-green", "nbook.workbench"), named("user:1", "user"), named("acme.skin.main", "acme.skin"), named("nbook", "nbook.workbench")]).map((theme) => theme.id)).toEqual(["nbook", "eye-green", "acme.skin.main", "user:1"]);
    });

    it("自带主题写固定的字，别的写标题的第一个字，标题是空的不写", () => {
        expect([themeGlyph("eye-green", "Eye green"), themeGlyph("user:1", " 夜读"), themeGlyph("user:2", "𠮷屋"), themeGlyph("user:3", " ")]).toEqual(["绿", "夜", "𠮷", ""]);
    });
});
