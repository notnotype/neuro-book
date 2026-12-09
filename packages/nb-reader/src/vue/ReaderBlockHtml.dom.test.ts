/**
 * ReaderBlockHtml 的客户端后处理：文字颜色按浅、深纸面各给一个值、不合法的颜色不上色，
 * 引文落款只认引文的最后一段，更新 HTML 后重新生效。
 */
import {describe, expect, it} from "vitest";
import {mount} from "@vue/test-utils";

import {contrastRatio, PAPER_DARK, PAPER_LIGHT, parseCssColor} from "./block-colors";
import ReaderBlockHtml from "./ReaderBlockHtml.vue";

const LIGHT = "--nb-reader-color-light";
const DARK = "--nb-reader-color-dark";

function mountHtml(html: string) {
    return mount(ReaderBlockHtml, {props: {html}});
}

describe("ReaderBlockHtml 的文字颜色", () => {
    it("合法颜色按浅、深纸面各给一个对比度不低于 4.5 的值，原本读不清的一侧被调整", () => {
        const view = mountHtml('<p>正文<span data-color="sienna">赭色</span></p>');
        const span = view.get("span").element as HTMLElement;
        const light = span.style.getPropertyValue(LIGHT);
        const dark = span.style.getPropertyValue(DARK);
        expect(contrastRatio(parseCssColor(light)!, PAPER_LIGHT)).toBeGreaterThanOrEqual(4.5);
        expect(contrastRatio(parseCssColor(dark)!, PAPER_DARK)).toBeGreaterThanOrEqual(4.5);
        // 浅纸面上 sienna 本来就清楚，深纸面上被提亮：两侧不同才是“按纸面映射”。
        expect(light).toBe("#a0522d");
        expect(dark).not.toBe(light);
    });

    it("mark 上的 data-color 同样上色", () => {
        const view = mountHtml('<p><mark data-color="#c00">重点</mark></p>');
        const mark = view.get("mark").element as HTMLElement;
        expect(mark.style.getPropertyValue(LIGHT)).not.toBe("");
        expect(mark.style.getPropertyValue(DARK)).not.toBe("");
    });

    it("不合法的颜色不上色，也不留下行内 color", () => {
        const view = mountHtml(
            ['<p><span data-color="var(--accent-main)">a</span>', '<span data-color="url(x)">b</span>', '<span data-color="transparent">c</span>', '<span data-color="">d</span></p>'].join(""),
        );
        for (const span of view.findAll("span")) {
            const el = span.element as HTMLElement;
            expect(el.style.getPropertyValue(LIGHT)).toBe("");
            expect(el.style.getPropertyValue(DARK)).toBe("");
            expect(el.style.color).toBe("");
        }
    });

    it("更新 HTML 后重新上色", async () => {
        const view = mountHtml('<p><span data-color="navy">甲</span></p>');
        expect((view.get("span").element as HTMLElement).style.getPropertyValue(DARK)).not.toBe("");
        await view.setProps({html: '<p><span data-color="crimson">乙</span><span data-color="bogus">丙</span></p>'});
        const [first, second] = view.findAll("span").map((span) => span.element as HTMLElement);
        expect(first!.textContent).toBe("乙");
        expect(first!.style.getPropertyValue(DARK)).not.toBe("");
        expect(second!.style.getPropertyValue(DARK)).toBe("");
    });
});

describe("ReaderBlockHtml 的引文落款", () => {
    const marked = (view: ReturnType<typeof mountHtml>) => view.findAll("[data-quote-attribution]").map((node) => node.text());

    it("引文末段以“——”或“──”开头才打标记", () => {
        expect(marked(mountHtml("<blockquote><p>山高水长</p><p>——某人</p></blockquote>"))).toEqual(["——某人"]);
        expect(marked(mountHtml("<blockquote><p>山高水长</p><p>──某人</p></blockquote>"))).toEqual(["──某人"]);
        expect(marked(mountHtml("<blockquote><p>山高水长</p><p>某人</p></blockquote>"))).toEqual([]);
        expect(marked(mountHtml("<blockquote><p>山高水长</p><p>——</p></blockquote>"))).toEqual([]);
    });

    it("只有一段的引文、非末段、不在引文里的破折号段落都不打标记", () => {
        expect(marked(mountHtml("<blockquote><p>——只有一段</p></blockquote>"))).toEqual([]);
        expect(marked(mountHtml("<blockquote><p>甲</p><p>——某人</p><p>乙</p></blockquote>"))).toEqual([]);
        expect(marked(mountHtml("<p>甲</p><p>——某人</p>"))).toEqual([]);
        expect(marked(mountHtml("<div><p>甲</p><p>——某人</p></div>"))).toEqual([]);
    });

    it("更新 HTML 后重新判定，旧标记不残留", async () => {
        const view = mountHtml("<blockquote><p>甲</p><p>——某人</p></blockquote>");
        expect(marked(view)).toEqual(["——某人"]);
        await view.setProps({html: "<blockquote><p>甲</p><p>乙</p></blockquote>"});
        expect(marked(view)).toEqual([]);
        await view.setProps({html: "<blockquote><p>甲</p><p>——另一人</p></blockquote>"});
        expect(marked(view)).toEqual(["——另一人"]);
    });
});
