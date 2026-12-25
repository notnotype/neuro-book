/**
 * EditorHost（同名 .md）的关闭询问：按钮与答复的对应（取消、不保存、保存）、Escape 等于取消、写不回 Markdown 的视图没有“保存”、
 * 关窗询问写失败时只有“知道了”。编辑器区是替身，只照真实实现的合同做两件事：`dialog` 与 `windowDialog` 是响应式状态，
 * `answer`、`answerWindow` 收下第一次答复、把状态清成 null、之后的答复无效（`area.ts` 的 `answer` 与 `askWindow`）；
 * 真实编辑器区驱动的整条路径在 `e2e/editor-area.e2e.ts` 与 `e2e/desktop-close.e2e.ts`。
 */

import {mount} from "@vue/test-utils";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import {nextTick, shallowRef} from "vue";
import {afterEach, describe, expect, it} from "vitest";

import {TEXT_PORT_KEY} from "@notnotype/nb-ui/text-port";

import {filesCatalogs} from "nbook/plugins/files/web/text";
import type {Text} from "@notnotype/nb-ui/text";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import type {CloseChoice, CloseDialog, EditorArea, WindowCloseChoice, WindowCloseDialog} from "../area";
import {editorText} from "../../shared/text";
import {createEarlyTyping} from "../early-typing";
import {saveFailureText} from "../documents/save-outcome";
import {editorCatalogs} from "../text";
import EditorHost from "./EditorHost.vue";

const cleanups: Array<() => void> = [];
afterEach(() => {
    for (const cleanup of cleanups.splice(0).reverse()) cleanup();
    document.body.innerHTML = "";
});

/** 只带 EditorHost 用到的几项；答复记在 `answers` 里，收下之后状态清空。 */
function fakeArea() {
    const dialog = shallowRef<CloseDialog | null>(null);
    const windowDialog = shallowRef<WindowCloseDialog | null>(null);
    const answers: Array<CloseChoice | WindowCloseChoice> = [];
    const pending = shallowRef<string | null>(null);
    const area = {
        early: createEarlyTyping(() => pending.value),
        focused: shallowRef(false),
        findElsewhere: shallowRef(false),
        dialog,
        windowDialog,
        focusLeft: (typing = false) => area.early.movedOut(typing),
        fileTitle: (address: string) => (address.endsWith("00003-.md") ? {title: "第 3 章"} : null),
        answer: (choice: CloseChoice) => {
            if (dialog.value === null) return;
            dialog.value = null;
            answers.push(choice);
        },
        answerWindow: (choice: WindowCloseChoice) => {
            if (windowDialog.value === null) return;
            windowDialog.value = null;
            answers.push(choice);
        },
    };
    const text = createHostTextEngine({locale: "zh-CN", strict: true});
    text.register("nbook.editor", editorCatalogs.catalogs, editorCatalogs.source);
    text.register("nbook.files", filesCatalogs.catalogs, filesCatalogs.source);
    const wrapper = mount(EditorHost, {props: {area: area as unknown as EditorArea}, attachTo: document.body, global: {provide: {[TEXT_PORT_KEY as symbol]: text.port}}});
    cleanups.push(() => wrapper.unmount());
    return {area, pending, answers, text: (value: Text): string => text.port.t(value)};
}

const buttonsIn = (selector: string): string[] => [...document.body.querySelectorAll<HTMLButtonElement>(`${selector} button`)].map((button) => button.textContent?.trim() ?? "");
const press = (selector: string, name: string): void => {
    const button = [...document.body.querySelectorAll<HTMLButtonElement>(`${selector} button`)].find((item) => item.textContent?.trim() === name);
    if (button === undefined) throw new Error(`${selector} 里没有“${name}”`);
    button.click();
};
const askTab = (area: ReturnType<typeof fakeArea>["area"], saveable = true) => {
    area.dialog.value = {address: "project://notes/a.md", saveable};
};
const askWindow = (area: ReturnType<typeof fakeArea>["area"], value: Partial<WindowCloseDialog> = {}) => {
    area.windowDialog.value = {kind: "ask", documents: [{path: "project://notes/a.md", problem: null, conflict: false}], unconfirmed: false, more: 0, saveable: true, ...value};
};

describe("EditorHost：正文还没读出来就先敲的字", () => {
    const box = (): HTMLTextAreaElement => document.querySelector("[data-editor-early-typing]")!;
    const type = (text: string): void => {
        box().value += text;
        box().dispatchEvent(new Event("input"));
    };

    it("要收的时候焦点进输入框，敲的字归等着的标签；换成标签时不清掉正在敲的，取走以后清空", async () => {
        const {area, pending} = fakeArea();
        const release = area.early.hold();
        await nextTick();
        expect(document.activeElement).toBe(box());
        type("先");
        release.expect("project://a.md");
        area.early.adopt("t1", "project://a.md");
        pending.value = "t1";
        // 输入框换收件人比这里晚一拍：这时敲的也归这个标签。
        type("着");
        release.release();
        await nextTick();
        expect(box().value).toBe("先着");
        type("敲");
        expect(area.early.textOf("t1")).toBe("先着敲");
        expect(area.early.take("t1")).toBe("先着敲");
        expect(box().value).toBe("");
        type("还在敲");
        expect(area.early.textOf("t1")).toBe("还在敲");
    });

    it("前一个标签的字被取走时，正在给后一个敲的留在输入框里，接着敲不丢", async () => {
        const {area} = fakeArea();
        const first = area.early.hold();
        await nextTick();
        type("给一");
        first.expect("project://a.md");
        area.early.adopt("t1", "project://a.md");
        first.release();
        const second = area.early.hold();
        await nextTick();
        type("给");
        expect(area.early.take("t1")).toBe("给一");
        type("二");
        second.expect("project://b.md");
        area.early.adopt("t2", "project://b.md");
        second.release();
        expect(area.early.textOf("t2")).toBe("给二");
    });

    it("没打开成时焦点还给原来的地方；作者正在别处的输入框里打字时不抢", async () => {
        const {area} = fakeArea();
        const tree = document.createElement("button");
        const search = document.createElement("input");
        document.body.append(tree, search);
        tree.focus();
        const release = area.early.hold();
        await nextTick();
        expect(document.activeElement).toBe(box());
        release.release();
        await nextTick();
        expect(document.activeElement).toBe(tree);
        search.focus();
        area.early.hold();
        await nextTick();
        expect(document.activeElement).toBe(search);
    });
});

describe("EditorHost：文件还在建时作者去了别处", () => {
    /** 建文件的途中焦点依次落到这几个元素上，标签开出来时要不要焦点。 */
    async function wanted(...stops: HTMLElement[]): Promise<boolean> {
        const {area} = fakeArea();
        document.body.append(...stops.map((stop) => stop.closest("[role='dialog']") ?? stop));
        const hold = area.early.hold();
        await nextTick();
        for (const stop of stops) stop.focus();
        hold.expect("project://a.md");
        const result = area.early.adopt("t1", "project://a.md");
        hold.release();
        return result;
    }
    const input = (): HTMLInputElement => document.createElement("input");

    it("停在页面上的输入框里不要焦点；停在按钮、对话框的输入框里，或者哪都没去，照样要", async () => {
        const palette = document.createElement("div");
        palette.setAttribute("role", "dialog");
        const query = input();
        palette.append(query);
        expect(await wanted()).toBe(true);
        expect(await wanted(input())).toBe(false);
        expect(await wanted(input(), document.createElement("button"))).toBe(true);
        expect(await wanted(query)).toBe(true);
    });
});

describe("EditorHost：关标签的询问", () => {
    it("取消、不保存、保存各答各的；“不保存”是第三个出口，按钮依次是取消、不保存、保存", async () => {
        const {area, answers} = fakeArea();
        askTab(area);
        await waitUntil("询问出现", () => buttonsIn("[data-editor-close-dialog]").length === 3);
        expect(buttonsIn("[data-editor-close-dialog]")).toEqual(["取消", "不保存", "保存"]);
        press("[data-editor-close-dialog]", "保存");
        askTab(area);
        await waitUntil("再问一次", () => buttonsIn("[data-editor-close-dialog]").length === 3);
        press("[data-editor-close-dialog]", "不保存");
        askTab(area);
        await waitUntil("再问一次", () => buttonsIn("[data-editor-close-dialog]").length === 3);
        press("[data-editor-close-dialog]", "取消");
        await waitUntil("三次答复", () => answers.length === 3);
        expect(answers).toEqual(["save", "discard", "cancel"]);
    });

    it("问的是章节时写章名，别的文件写文件名（输出 78）", async () => {
        const {area} = fakeArea();
        askTab(area);
        await waitUntil("询问出现", () => buttonsIn("[data-editor-close-dialog]").length === 3);
        const dialog = () => document.body.querySelector("[data-editor-close-dialog]")?.textContent ?? "";
        expect(dialog()).toContain("a.md");
        area.dialog.value = {address: "project://manuscripts.binder/00003-.md", saveable: true};
        await waitUntil("换成章名", () => dialog().includes("第 3 章"));
        expect(dialog()).not.toContain("00003");
    });

    it("Escape 等于取消，而且只答复一次", async () => {
        const {area, answers} = fakeArea();
        askTab(area);
        await waitUntil("询问出现", () => buttonsIn("[data-editor-close-dialog]").length === 3);
        document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}));
        await waitUntil("答复", () => answers.length === 1);
        expect(answers).toEqual(["cancel"]);
    });

    it("这个视图写不回 Markdown：没有“保存”，“不保存”是确认", async () => {
        const {area, answers} = fakeArea();
        askTab(area, false);
        await waitUntil("询问出现", () => buttonsIn("[data-editor-close-dialog]").length === 2);
        expect(buttonsIn("[data-editor-close-dialog]")).toEqual(["取消", "不保存"]);
        press("[data-editor-close-dialog]", "不保存");
        await waitUntil("答复", () => answers.length === 1);
        expect(answers).toEqual(["discard"]);
    });
});

describe("EditorHost：关窗的询问", () => {
    it("列出文件；取消、不保存、全部保存各答各的", async () => {
        const {area, answers} = fakeArea();
        askWindow(area);
        await waitUntil("询问出现", () => buttonsIn("[data-editor-window-close-dialog]").length === 3);
        expect(buttonsIn("[data-editor-window-close-dialog]")).toEqual(["取消", "不保存", "全部保存"]);
        expect(document.body.querySelector("[data-editor-window-close-files]")?.textContent).toContain("notes/a.md");
        press("[data-editor-window-close-dialog]", "全部保存");
        await waitUntil("答复", () => answers.length === 1);
        askWindow(area);
        await waitUntil("再问一次", () => buttonsIn("[data-editor-window-close-dialog]").length === 3);
        press("[data-editor-window-close-dialog]", "不保存");
        askWindow(area);
        await waitUntil("再问一次", () => buttonsIn("[data-editor-window-close-dialog]").length === 3);
        document.activeElement?.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}));
        await waitUntil("三次答复", () => answers.length === 3);
        expect(answers).toEqual(["save", "discard", "cancel"]);
    });

    it("有写不出或冲突的文档时没有“全部保存”；全部保存之后仍有失败，换成失败说明，只有“知道了”，点它答取消", async () => {
        const {area, answers, text} = fakeArea();
        askWindow(area, {saveable: false, documents: [{path: "project://notes/a.md", problem: null, conflict: true}]});
        await waitUntil("询问出现", () => buttonsIn("[data-editor-window-close-dialog]").length === 2);
        expect(buttonsIn("[data-editor-window-close-dialog]")).toEqual(["取消", "不保存"]);
        expect(document.body.querySelector("[data-editor-window-close-files]")?.textContent).toContain("与磁盘上的版本冲突");

        askWindow(area, {kind: "failed", saveable: false, documents: [{path: "project://notes/a.md", problem: "permission-denied", conflict: false}]});
        await waitUntil("换成失败说明", () => buttonsIn("[data-editor-window-close-dialog]").join() === "知道了");
        expect(document.body.querySelector("[data-editor-window-close-files]")?.textContent).toContain(text(saveFailureText("permission-denied")));
        const failedBody = document.body.querySelector("[data-editor-window-close-dialog] p")?.textContent;
        // 结果没确认：说明换一句，那一行不说保存失败、也不露出码。
        askWindow(area, {kind: "failed", saveable: false, unconfirmed: true, documents: [{path: "project://notes/a.md", problem: "unknown-outcome", conflict: false}]});
        await waitUntil("换成没有确认", () => document.body.querySelector("[data-editor-window-close-dialog] p")?.textContent !== failedBody);
        const line = document.body.querySelector("[data-editor-window-close-files]")?.textContent;
        expect(line).toContain(text(editorText("status.unconfirmed", {path: "notes/a.md"})));
        expect(line).not.toContain("unknown-outcome");
        press("[data-editor-window-close-dialog]", "知道了");
        await waitUntil("答复", () => answers.length === 1);
        expect(answers).toEqual(["cancel"]);
    });
});

describe("查找让位", () => {
    it("焦点在编辑组外的对话框或自己有查找的地方时让开；去了别处、回到编辑组（浮动窗口里的也算）时不让", () => {
        const {area} = fakeArea();
        document.body.insertAdjacentHTML("beforeend", `
            <div role="dialog"><input id="settings"></div>
            <div data-own-find><button id="canvas"></button></div>
            <button id="outline"></button>
            <div role="dialog"><section data-editor-group="g"><input id="floating"></section></div>`);
        const at = (id: string): boolean => {
            document.getElementById(id)?.focus();
            return area.findElsewhere.value;
        };
        expect([at("settings"), at("outline"), at("canvas"), at("floating")]).toEqual([true, false, true, false]);
        at("canvas");
        // 点了不能聚焦的地方：焦点掉到页面根，没有 focusin。
        document.getElementById("canvas")?.blur();
        expect(area.findElsewhere.value).toBe(false);
    });

    it("焦点进了命令面板：照打开面板之前的算，正文上打开的不让，设置窗口上打开的还让着", () => {
        const {area} = fakeArea();
        document.body.insertAdjacentHTML("beforeend", `
            <section data-editor-group="g"><input id="prose"></section>
            <div role="dialog"><input id="settings"></div>
            <div role="dialog" data-workbench-palette><input id="palette"></div>`);
        const at = (id: string): boolean => {
            document.getElementById(id)?.focus();
            return area.findElsewhere.value;
        };
        expect([at("prose"), at("palette"), at("settings"), at("palette"), at("prose")]).toEqual([false, false, true, true, false]);
    });
});
