import {afterEach, describe, expect, it, vi} from "vitest";

import {createDocumentThemeWriter} from "./document-theme";
import type {DocumentTheme} from "./document-theme";

const theme = (vars: Record<string, string>): DocumentTheme => ({themeId: "nbook", appearance: "light", vars, icons: {check: "/check.svg"}});

describe("文档主题写入", () => {
    const writer = createDocumentThemeWriter();
    afterEach(() => {
        writer.clear();
        vi.restoreAllMocks();
    });

    it("同样的主题再要求一次不碰文档根：重写自定义属性会让整页重算样式", () => {
        writer.apply(theme({"--accent-main": "#111111"}));
        const set = vi.spyOn(CSSStyleDeclaration.prototype, "setProperty");
        const remove = vi.spyOn(CSSStyleDeclaration.prototype, "removeProperty");
        writer.apply(theme({"--accent-main": "#111111"}));
        expect(set).not.toHaveBeenCalled();
        expect(remove).not.toHaveBeenCalled();
    });

    it("变量有变化照常写，清掉后同样的主题能再写上", () => {
        writer.apply(theme({"--accent-main": "#111111"}));
        writer.apply(theme({"--accent-main": "#222222"}));
        expect(document.documentElement.style.getPropertyValue("--accent-main")).toBe("#222222");
        writer.clear();
        writer.apply(theme({"--accent-main": "#222222"}));
        expect(document.documentElement.style.getPropertyValue("--accent-main")).toBe("#222222");
    });
});
