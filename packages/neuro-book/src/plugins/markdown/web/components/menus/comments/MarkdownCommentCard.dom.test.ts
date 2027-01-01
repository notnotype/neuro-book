/** 批注卡片（docs/specs/workbench/markdown-editing.md 输出 29）：看、写、只读、页边里的几种状态，按下不夺焦、窗口失焦不丢字。 */
import {mount} from "@vue/test-utils";
import type {VueWrapper} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";
import {nextTick} from "vue";

import MarkdownCommentCard from "./MarkdownCommentCard.vue";

const labels = {empty: "没有写意见", counter: (index: number, total: number) => `第 ${index} 条，共 ${total} 条`, previous: "上一条", next: "下一条", edit: "编辑", remove: "删除批注", save: "保存", cancel: "取消", body: "批注意见", title: "批注", resolve: "标为已处理", close: "关闭", removeShort: "删除", saveLong: "保存批注", quote: (text: string) => `批注：“${text}”`, placeholder: "记下修改想法"};

const wrappers: VueWrapper[] = [];
afterEach(() => {
    for (const wrapper of wrappers.splice(0)) wrapper.unmount();
});

function card(props: Partial<InstanceType<typeof MarkdownCommentCard>["$props"]> = {}) {
    const wrapper = mount(MarkdownCommentCard, {props: {body: "第一行\n第二行", index: 1, total: 3, mode: "view", readonly: false, labels, session: 0, ...props}, attachTo: document.body});
    wrappers.push(wrapper);
    return wrapper;
}

/** 按可访问名称找：有 `aria-label` 用它，没有就是按钮上的字。 */
const button = (wrapper: VueWrapper, label: string) => {
    const found = wrapper.findAll("button").find((item) => (item.attributes("aria-label") ?? item.text()) === label);
    if (found === undefined) throw new Error(`没有按钮 ${label}`);
    return found;
};
const field = (wrapper: VueWrapper) => wrapper.get("textarea");

describe("看", () => {
    it("浮层里：标题、时间、意见（保留换行），下面是标为已处理、删除、关闭；第几条与上一条、下一条、编辑", async () => {
        const wrapper = card({time: "今天 09:40"});
        expect(wrapper.get("h4").text()).toBe("批注");
        expect(wrapper.get("[data-markdown-comment-time]").text()).toBe("今天 09:40");
        expect(wrapper.findAll("button").map((item) => item.text()).filter((text) => text !== "")).toEqual(["标为已处理", "删除", "关闭"]);
        expect(wrapper.get("[data-markdown-comment-body]").text()).toBe("第一行\n第二行");
        expect([wrapper.get("[data-markdown-comment-counter]").text(), wrapper.get("[data-markdown-comment-counter]").attributes("aria-label")]).toEqual(["2/3", "第 2 条，共 3 条"]);
        for (const [name, event] of [["上一条", "previous"], ["下一条", "next"], ["编辑", "edit"], ["标为已处理", "resolve"], ["删除批注", "remove"], ["关闭", "close"]] as const) {
            await button(wrapper, name).trigger("click");
            expect(wrapper.emitted(event), name).toHaveLength(1);
        }
    });

    it("能按批注改写时多一颗按钮，浮层与页边都有；没写意见、只读、没给文字时没有", async () => {
        const rewrite = {...labels, rewrite: "按批注改写"};
        for (const extra of [{}, {variant: "margin"}] as const) {
            const wrapper = card({labels: rewrite, ...extra});
            await button(wrapper, "按批注改写").trigger("click");
            expect(wrapper.emitted("rewrite")).toHaveLength(1);
        }
        for (const without of [{labels}, {labels: rewrite, body: ""}, {labels: rewrite, readonly: true}]) expect(card(without).find("[data-markdown-comment-rewrite]").exists()).toBe(false);
    });

    it("第一条的上一条、最后一条的下一条置灰；意见为空时是灰字提示", () => {
        const first = card({index: 0, body: ""});
        expect(button(first, "上一条").attributes("disabled")).toBeDefined();
        expect(button(first, "下一条").attributes("disabled")).toBeUndefined();
        expect(first.get("[data-markdown-comment-body]").text()).toBe("没有写意见");
        expect(first.get("[data-markdown-comment-body]").classes()).toContain("markdown-comment-card__body--empty");
        const last = card({index: 2});
        expect(button(last, "下一条").attributes("disabled")).toBeDefined();
    });

    it("旧批注没有时间就不写；只有一条批注时没有第几条与上一条、下一条", () => {
        const wrapper = card({index: 0, total: 1});
        expect(wrapper.find("[data-markdown-comment-time]").exists()).toBe(false);
        expect(wrapper.find("[data-markdown-comment-counter]").exists()).toBe(false);
        expect(wrapper.find('button[aria-label="下一条"]').exists()).toBe(false);
    });

    it("只读时没有编辑、标为已处理与删除，上一条、下一条与关闭照常", () => {
        const wrapper = card({readonly: true});
        expect(wrapper.find('button[aria-label="编辑"]').exists()).toBe(false);
        expect(wrapper.find('button[aria-label="删除批注"]').exists()).toBe(false);
        expect(wrapper.find("[data-markdown-comment-resolve]").exists()).toBe(false);
        expect(button(wrapper, "关闭").exists()).toBe(true);
        expect(button(wrapper, "下一条").attributes("disabled")).toBeUndefined();
    });

    it("页边里：没展开的卡片点一下发 select（点按钮不发），展开的不发；意见按宿主给的行数限，展开的放开；浮层里不限", async () => {
        const idle = card({variant: "margin"});
        expect(idle.get("[data-markdown-comment-body]").classes()).toContain("markdown-comment-card__body--clamped");
        await idle.get("[data-markdown-comment-body]").trigger("click");
        expect(idle.emitted("select")).toHaveLength(1);
        await button(idle, "编辑").trigger("click");
        expect(idle.emitted("select")).toHaveLength(1);
        expect(idle.emitted("edit")).toHaveLength(1);
        // 当前（光标在这条里）但没展开：仍限行，点一下展开。
        const current = card({variant: "margin", current: true});
        expect(current.get("[data-markdown-comment-body]").classes()).toContain("markdown-comment-card__body--clamped");
        await current.get("[data-markdown-comment-body]").trigger("click");
        expect(current.emitted("select")).toHaveLength(1);
        const expanded = card({variant: "margin", current: true, expanded: true});
        expect(expanded.get("[data-markdown-comment-body]").classes()).not.toContain("markdown-comment-card__body--clamped");
        await expanded.get("[data-markdown-comment-body]").trigger("click");
        expect(expanded.emitted("select")).toBeUndefined();
        const float = card();
        expect(float.get("[data-markdown-comment-body]").classes()).not.toContain("markdown-comment-card__body--clamped");
        await float.get("[data-markdown-comment-body]").trigger("click");
        expect(float.emitted("select")).toBeUndefined();
    });

    it("页边里看没有标题、底行与计数，编辑、标为已处理、删除浮在右上角（按钮照样在 DOM 里，显隐靠样式）", async () => {
        const margin = card({variant: "margin"});
        expect(margin.find(".markdown-comment-card__footer").exists()).toBe(false);
        expect(margin.find("[data-markdown-comment-counter]").exists()).toBe(false);
        expect(margin.get(".markdown-comment-card__overlay").findAll("button").map((item) => item.attributes("aria-label"))).toEqual(["编辑", "标为已处理", "删除批注"]);
        await button(margin, "标为已处理").trigger("click");
        expect(margin.emitted("resolve")).toHaveLength(1);
        // 页边里写：和浮层里一样，下面一行是取消、保存。
        expect(card({variant: "margin", mode: "write", current: true, expanded: true, body: "x", session: 1}).find(".markdown-comment-card__footer").exists()).toBe(true);
    });

    it("页边里同一段有几条批注：右上角 `‹ 2/3 ›`，箭头发 previous、next，到头置灰；意见开头放一个占位让位；只读时没有编辑与删除、仍有箭头", async () => {
        const wrapper = card({variant: "margin", pager: {index: 1, count: 3}});
        expect(wrapper.get("[data-markdown-comment-pager]").text()).toBe("2/3");
        expect(wrapper.find(".markdown-comment-card__reserve").exists()).toBe(true);
        await button(wrapper, "上一条").trigger("click");
        await button(wrapper, "下一条").trigger("click");
        expect(wrapper.emitted("previous")).toHaveLength(1);
        expect(wrapper.emitted("next")).toHaveLength(1);
        expect(wrapper.emitted("select")).toBeUndefined();
        const first = card({variant: "margin", pager: {index: 0, count: 2}, readonly: true});
        expect(button(first, "上一条").attributes("disabled")).toBeDefined();
        expect(button(first, "下一条").attributes("disabled")).toBeUndefined();
        expect(first.find('button[aria-label="编辑"]').exists()).toBe(false);
        const last = card({variant: "margin", pager: {index: 1, count: 2}});
        expect(button(last, "下一条").attributes("disabled")).toBeDefined();
        // 只有一条批注的槽位没有箭头；编辑、删除的位置照样留着（按钮显现时不压到字，也不因显现而重排）。
        const single = card({variant: "margin"});
        expect(single.find("[data-markdown-comment-pager]").exists()).toBe(false);
        expect(single.find(".markdown-comment-card__reserve").exists()).toBe(true);
    });

    it("页边里右上角没有控件可显现时不留位置：只读且只有一条批注；浮层里从不留位置", () => {
        expect(card({variant: "margin", readonly: true}).find(".markdown-comment-card__reserve").exists()).toBe(false);
        expect(card({variant: "margin", readonly: true, pager: {index: 0, count: 2}}).find(".markdown-comment-card__reserve").exists()).toBe(true);
        expect(card().find(".markdown-comment-card__reserve").exists()).toBe(false);
    });
});

describe("写", () => {
    it("预填原意见、聚焦、光标在末尾；再进入（session 变）时重新预填", async () => {
        const wrapper = card({mode: "write", body: "原意见", session: 1});
        await nextTick();
        const input = field(wrapper).element as HTMLTextAreaElement;
        expect(input.value).toBe("原意见");
        expect(document.activeElement).toBe(input);
        expect(input.selectionStart).toBe(3);
        await field(wrapper).setValue("写了一半");
        await wrapper.setProps({body: "另一条", session: 2});
        await nextTick();
        expect((field(wrapper).element as HTMLTextAreaElement).value).toBe("另一条");
    });

    it("回车与 Ctrl/⌘+Enter 保存（去首尾空白），Shift+Enter 只是换行，空意见是取消，Esc 与取消按钮取消", async () => {
        const wrapper = card({mode: "write", body: "", session: 1});
        await nextTick();
        await field(wrapper).setValue("  第一行\n第二行 ");
        await field(wrapper).trigger("keydown", {key: "Enter", shiftKey: true});
        expect(wrapper.emitted("submit")).toBeUndefined();
        await field(wrapper).trigger("keydown", {key: "Enter"});
        expect(wrapper.emitted("submit")?.at(-1)).toEqual(["第一行\n第二行"]);
        await field(wrapper).trigger("keydown", {key: "Enter", ctrlKey: true});
        expect(wrapper.emitted("submit")).toHaveLength(2);
        await field(wrapper).trigger("keydown", {key: "Enter", metaKey: true});
        expect(wrapper.emitted("submit")).toHaveLength(3);
        await button(wrapper, "保存批注").trigger("click");
        expect(wrapper.emitted("submit")).toHaveLength(4);

        await field(wrapper).setValue(" \n ");
        await field(wrapper).trigger("keydown", {key: "Enter"});
        await button(wrapper, "保存批注").trigger("click");
        expect(wrapper.emitted("cancel")).toHaveLength(2);
        expect(wrapper.emitted("submit")).toHaveLength(4);

        await field(wrapper).trigger("keydown", {key: "Escape"});
        await button(wrapper, "取消").trigger("click");
        expect(wrapper.emitted("cancel")).toHaveLength(4);
    });

    it("输入法组字中的回车与 Esc 归输入法（含 keyCode 229）", async () => {
        const wrapper = card({mode: "write", body: "", session: 1});
        await nextTick();
        await field(wrapper).setValue("字");
        await field(wrapper).trigger("keydown", {key: "Escape", isComposing: true});
        await field(wrapper).trigger("keydown", {key: "Enter", isComposing: true});
        await field(wrapper).trigger("keydown", {key: "Enter", ctrlKey: true, isComposing: true});
        await field(wrapper).trigger("keydown", {key: "Enter", isComposing: false, keyCode: 229});
        await field(wrapper).trigger("keydown", {key: "Escape", isComposing: false, keyCode: 229});
        expect(wrapper.emitted("cancel")).toBeUndefined();
        expect(wrapper.emitted("submit")).toBeUndefined();
    });

    it("浮层里顶上写着批注的那段文字，没有（整块批注）就不画；下面是取消与保存批注", async () => {
        const wrapper = card({mode: "write", body: "", session: 1, quote: "一张桌子"});
        await nextTick();
        expect(wrapper.get("[data-markdown-comment-quote]").text()).toBe("批注：“一张桌子”");
        expect(wrapper.findAll("button").map((item) => item.text())).toEqual(["取消", "保存批注"]);
        expect(card({mode: "write", body: "", session: 1}).find("[data-markdown-comment-quote]").exists()).toBe(false);
    });

    it("意见区没有输入框的框：字段不带字段外框", async () => {
        const wrapper = card({mode: "write", body: "x", session: 1});
        await nextTick();
        expect(field(wrapper).classes()).not.toContain("nb-ui-control");
        expect(field(wrapper).classes()).not.toContain("border");
    });
});

describe("焦点", () => {
    it("点卡片的按钮与空白不夺走焦点；点输入控件照常", async () => {
        const wrapper = card();
        const onButton = new MouseEvent("mousedown", {bubbles: true, cancelable: true});
        button(wrapper, "下一条").element.dispatchEvent(onButton);
        expect(onButton.defaultPrevented).toBe(true);
        const onBlank = new MouseEvent("mousedown", {bubbles: true, cancelable: true});
        wrapper.get("[data-markdown-comment-body]").element.dispatchEvent(onBlank);
        expect(onBlank.defaultPrevented).toBe(true);
        const writing = card({mode: "write", body: "x", session: 1});
        await nextTick();
        const onField = new MouseEvent("mousedown", {bubbles: true, cancelable: true});
        field(writing).element.dispatchEvent(onField);
        expect(onField.defaultPrevented).toBe(false);
    });

    it("写的时候焦点移到卡片外才发 dismiss；移到卡片里的按钮、窗口失焦都不算", async () => {
        const outside = document.createElement("button");
        document.body.append(outside);
        const wrapper = card({mode: "write", body: "x", session: 1});
        await nextTick();
        const input = field(wrapper);
        await input.trigger("focusout", {relatedTarget: button(wrapper, "保存批注").element});
        expect(wrapper.emitted("dismiss")).toBeUndefined();
        // 窗口失焦：relatedTarget 为空，文档没有焦点。
        const original = document.hasFocus;
        document.hasFocus = () => false;
        await input.trigger("focusout", {relatedTarget: null});
        document.hasFocus = original;
        expect(wrapper.emitted("dismiss")).toBeUndefined();
        // 点了页面上没有焦点的地方：relatedTarget 为空，文档有焦点。
        document.hasFocus = () => true;
        await input.trigger("focusout", {relatedTarget: null});
        document.hasFocus = original;
        expect(wrapper.emitted("dismiss")).toHaveLength(1);
        await input.trigger("focusout", {relatedTarget: outside});
        expect(wrapper.emitted("dismiss")).toHaveLength(2);
        outside.remove();
    });

    it("焦点去了另一张批注卡片（页边与浮层互相切换时）不算离开", async () => {
        const wrapper = card({mode: "write", body: "x", session: 1});
        await nextTick();
        const other = document.createElement("div");
        other.setAttribute("data-markdown-comment-card", "");
        const field = document.createElement("textarea");
        other.append(field);
        document.body.append(other);
        await wrapper.get("textarea").trigger("focusout", {relatedTarget: field});
        expect(wrapper.emitted("dismiss")).toBeUndefined();
        other.remove();
    });

    it("写的字由宿主存：给了 draft 就用它、不按原意见预填；没给按原意见预填并报告", async () => {
        const kept = card({mode: "write", body: "原意见", session: 1, draft: "写了一半"});
        await nextTick();
        expect((field(kept).element as HTMLTextAreaElement).value).toBe("写了一半");
        const fresh = card({mode: "write", body: "原意见", session: 1});
        await nextTick();
        expect((field(fresh).element as HTMLTextAreaElement).value).toBe("原意见");
        expect(fresh.emitted("update:draft")?.[0]).toEqual(["原意见"]);
        await field(fresh).setValue("改了");
        expect(fresh.emitted("update:draft")?.at(-1)).toEqual(["改了"]);
    });

    it("看的时候焦点离开不发 dismiss", async () => {
        const wrapper = card();
        await wrapper.trigger("focusout", {relatedTarget: null});
        expect(wrapper.emitted("dismiss")).toBeUndefined();
    });
});
