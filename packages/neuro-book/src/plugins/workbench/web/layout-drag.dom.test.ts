/**
 * 视图自绘头里“按在哪儿算整窗移动”（docs/specs/workbench/views.md 输出 19 的“自绘头”）：视图写 `data-window-drag` 标出拖动区，
 * 按在区里的空白、文字、图片上是拖窗口，中间隔着按钮、链接、输入框、标签等可交互元素的不算。判定只读元素树（`closest` 与 `matches`），不需要布局，所以在 happy-dom 里测。
 */

import {afterEach, describe, expect, it} from "vitest";

import {windowDragRegion} from "./layout-drag";

afterEach(() => {
    document.body.innerHTML = "";
});

/** 挂一段 HTML，按 `data-probe` 取元素。 */
function mountHtml(html: string): (probe: string) => Element {
    document.body.innerHTML = html;
    return (probe) => {
        const found = document.querySelector(`[data-probe="${probe}"]`);
        if (found === null) throw new Error(`没有 ${probe}`);
        return found;
    };
}

describe("windowDragRegion", () => {
    it("拖动区自己、区里的空白与文字、图片都算这个区", () => {
        const probe = mountHtml(`
            <div data-probe="outside"><span data-probe="outside-text">窗外</span></div>
            <header data-probe="region" data-window-drag>
                <div data-probe="blank"></div>
                <span data-probe="title">会话标题</span>
                <img data-probe="avatar" alt="">
            </header>`);
        const region = probe("region");
        expect(windowDragRegion(region)).toBe(region);
        expect(windowDragRegion(probe("blank"))).toBe(region);
        expect(windowDragRegion(probe("title"))).toBe(region);
        expect(windowDragRegion(probe("avatar"))).toBe(region);
    });

    it("按在区外不算：区的祖先、兄弟、区外的文字都是 null", () => {
        const probe = mountHtml(`
            <div data-probe="ancestor">
                <header data-window-drag><span>标题</span></header>
                <div data-probe="sibling"><span data-probe="sibling-text">别处</span></div>
            </div>`);
        expect(windowDragRegion(probe("ancestor"))).toBeNull();
        expect(windowDragRegion(probe("sibling"))).toBeNull();
        expect(windowDragRegion(probe("sibling-text"))).toBeNull();
    });

    it("按钮、链接、输入类控件、角色为按钮或标签的元素上不算，按在它们里面的文字与图标上也不算", () => {
        const probe = mountHtml(`
            <header data-probe="region" data-window-drag>
                <button data-probe="button" type="button"><span data-probe="button-text">更多</span></button>
                <a data-probe="link" href="#x"><i data-probe="link-icon"></i></a>
                <input data-probe="input">
                <textarea data-probe="textarea"></textarea>
                <select data-probe="select"><option data-probe="option">甲</option></select>
                <label data-probe="label"><span data-probe="label-text">名称</span></label>
                <details><summary data-probe="summary">摘要</summary></details>
                <div data-probe="editable" contenteditable="true"><span data-probe="editable-text">写</span></div>
                <div data-probe="role-button" role="button"><span data-probe="role-button-text">自绘按钮</span></div>
                <div data-probe="role-tab" role="tab"></div>
                <div data-probe="role-menuitem" role="menuitem"></div>
                <div data-probe="focusable" tabindex="0"><span data-probe="focusable-text">可聚焦</span></div>
            </header>`);
        for (const name of [
            "button", "button-text", "link", "link-icon", "input", "textarea", "select", "option", "label", "label-text", "summary",
            "editable", "editable-text", "role-button", "role-button-text", "role-tab", "role-menuitem", "focusable", "focusable-text",
        ]) expect(windowDragRegion(probe(name)), name).toBeNull();
    });

    it("不算的只是有用的那些：没有 href 的 a、contenteditable=false、tabindex=-1 的元素仍是拖动区的一部分", () => {
        const probe = mountHtml(`
            <header data-probe="region" data-window-drag>
                <a data-probe="anchor">没有 href</a>
                <div data-probe="locked" contenteditable="false"></div>
                <div data-probe="programmatic" tabindex="-1"></div>
            </header>`);
        const region = probe("region");
        expect(windowDragRegion(probe("anchor"))).toBe(region);
        expect(windowDragRegion(probe("locked"))).toBe(region);
        expect(windowDragRegion(probe("programmatic"))).toBe(region);
    });

    it("可交互元素只在拖动区之内拦：区本身带 tabindex 或在按钮里嵌着，区内空白仍算", () => {
        const probe = mountHtml(`
            <button type="button" data-probe="outer-button">
                <header data-probe="focusable-region" data-window-drag tabindex="0"><span data-probe="inner"></span></header>
            </button>`);
        const region = probe("focusable-region");
        expect(windowDragRegion(probe("inner"))).toBe(region);
        expect(windowDragRegion(region)).toBe(region);
    });

    it("拖动区嵌套时取最近的那个，它与按下的元素之间有按钮就不算（不会退到外层的区）", () => {
        const probe = mountHtml(`
            <section data-probe="outer" data-window-drag>
                <div data-probe="inner" data-window-drag>
                    <button type="button"><span data-probe="inner-button-text">按钮</span></button>
                    <span data-probe="inner-text">文字</span>
                </div>
            </section>`);
        expect(windowDragRegion(probe("inner-text"))).toBe(probe("inner"));
        expect(windowDragRegion(probe("inner-button-text"))).toBeNull();
    });
});
