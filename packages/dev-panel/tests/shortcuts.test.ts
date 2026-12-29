import {describe, expect, test} from "bun:test";
import {
    wantsOverlayDismiss,
    wantsSearchFocus,
    wantsSidebarToggle,
    wantsSwarmCommandFocus,
    type ShortcutKey,
    type ShortcutTarget,
} from "../src/web/host/shortcuts.js";

/** 外壳的全局快捷键：搜索（/ 与 Ctrl+K / ⌘K）、侧浮岛收放（Ctrl+\ / ⌘\）与蜂群底部指挥条聚焦（Ctrl+. / ⌘. / ⌘J）互不冲突。 */
const key = (value: string, mods: Partial<ShortcutKey> = {}): ShortcutKey => ({key: value, ctrlKey: false, metaKey: false, altKey: false, shiftKey: false, isComposing: false, defaultPrevented: false, ...mods});
const element = (tagName: string, options: {type?: string; editable?: boolean; inside?: string[]} = {}): ShortcutTarget => ({
    tagName,
    isContentEditable: options.editable ?? false,
    getAttribute: (name) => (name === "type" ? options.type ?? null : null),
    closest: (selector) => ((options.inside ?? []).some((name) => selector.includes(name)) ? {} : null),
});

describe("搜索快捷键", () => {
    test("焦点在页面上（链接、按钮、body）时 / 与 Ctrl+K、Cmd+K 去搜索；别的组合不算", () => {
        for (const target of [element("A"), element("BUTTON"), element("BODY"), null, element("INPUT", {type: "checkbox"})]) {
            expect([wantsSearchFocus(key("/"), target), wantsSearchFocus(key("k", {ctrlKey: true}), target), wantsSearchFocus(key("K", {metaKey: true}), target)]).toEqual([true, true, true]);
        }
        expect([wantsSearchFocus(key("k"), null), wantsSearchFocus(key("/", {ctrlKey: true}), null), wantsSearchFocus(key("k", {ctrlKey: true, shiftKey: true}), null), wantsSearchFocus(key("]", {ctrlKey: true}), null)]).toEqual([false, false, false, false]);
    });

    test("焦点在输入框、textarea、contenteditable、xterm、对话框里时不处理；输入法组字中、已被拦下的按键也不处理", () => {
        const editable = [element("INPUT"), element("INPUT", {type: "search"}), element("TEXTAREA"), element("SELECT"), element("DIV", {editable: true}), element("TEXTAREA", {inside: [".xterm"]}), element("DIV", {inside: [".xterm"]}), element("BUTTON", {inside: ["dialog"]})];
        for (const target of editable) {
            expect([wantsSearchFocus(key("/"), target), wantsSearchFocus(key("k", {ctrlKey: true}), target)]).toEqual([false, false]);
        }
        expect([wantsSearchFocus(key("/", {isComposing: true}), null), wantsSearchFocus(key("/", {defaultPrevented: true}), null)]).toEqual([false, false]);
    });

    test("Ctrl+\\ / ⌘\\ 切换侧浮岛，Ctrl+. / ⌘. / ⌘J 聚焦蜂群底部指挥条，与 Ctrl+K 彻底解耦且不抢模态框或 xterm", () => {
        expect(wantsSidebarToggle(key("\\", {ctrlKey: true}), element("BODY"))).toBe(true);
        expect(wantsSidebarToggle(key("\\", {metaKey: true}), element("INPUT"))).toBe(true);
        expect(wantsSidebarToggle(key("\\", {ctrlKey: true}), element("BUTTON", {inside: ["dialog"]}))).toBe(false);
        expect(wantsSidebarToggle(key("\\", {ctrlKey: true}), element("DIV", {inside: [".xterm"]}))).toBe(false);

        expect(wantsSwarmCommandFocus(key(".", {ctrlKey: true}), element("BODY"))).toBe(true);
        expect(wantsSwarmCommandFocus(key(".", {metaKey: true}), element("BUTTON"))).toBe(true);
        expect(wantsSwarmCommandFocus(key("j", {metaKey: true}), element("BODY"))).toBe(true);
        expect(wantsSwarmCommandFocus(key("k", {ctrlKey: true}), element("BODY"))).toBe(false);
        expect(wantsSwarmCommandFocus(key(".", {ctrlKey: true}), element("BUTTON", {inside: ["alertdialog"]}))).toBe(false);
        expect(wantsSwarmCommandFocus(key(".", {ctrlKey: true}), element("TEXTAREA", {inside: [".xterm"]}))).toBe(false);
    });

    test("Esc 收起浮层侧栏；焦点在对话框、弹出层、菜单、下拉、可编辑处或 xterm 里时归它们", () => {
        expect(wantsOverlayDismiss(key("Escape"), element("BODY"))).toBe(true);
        expect(wantsOverlayDismiss(key("Escape"), element("BUTTON"))).toBe(true);
        for (const target of [element("INPUT"), element("TEXTAREA", {inside: [".xterm"]}), element("DIV", {inside: [".xterm"]}), element("BUTTON", {inside: ["='dialog'"]}), element("DIV", {inside: ["menu"]}), element("DIV", {inside: ["listbox"]})]) {
            expect(wantsOverlayDismiss(key("Escape"), target)).toBe(false);
        }
        expect(wantsOverlayDismiss(key("Escape", {defaultPrevented: true}), element("BODY"))).toBe(false);
        expect(wantsOverlayDismiss(key("Enter"), element("BODY"))).toBe(false);
    });
});
