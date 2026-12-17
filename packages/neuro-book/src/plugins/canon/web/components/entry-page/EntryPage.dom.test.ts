/**
 * EntryPage（同名 .md，docs/specs/canon/author-ui.md 输出 6 到 9、27、38）：页头、时间点、分页与插槽；四种状态；未出场、选过的章
 * 不在了的标记、断开的提示；交互发出的事件。
 */

import {flushPromises, mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {canonCatalogs} from "../../text";
import {ContextMenu, DropdownMenu} from "@notnotype/nb-ui/components";

import EntryPage from "./EntryPage.vue";

const port = testTextPort("zh-CN", {"nbook.canon": canonCatalogs});
const mounted: Array<{unmount(): void}> = [];
afterEach(() => {
    for (const wrapper of mounted.splice(0)) wrapper.unmount();
    document.body.innerHTML = "";
});

const base = {
    status: "normal" as const,
    name: "哥哥",
    summary: "星瑕的另一个身份",
    sameAs: {id: "e1", name: "星瑕"},
    chapters: [{chapter: "1", index: 1, title: null, start: "1:start", end: "1:end"}],
    position: "1:end",
    tabs: [{value: "text", label: "文字", iconClass: "i-lucide-file-text", segment: "own" as const}, {value: "plot", label: "情节", iconClass: "i-lucide-git-commit-horizontal", segment: "view" as const, count: 2}],
    tab: "text",
};

function page(props: Record<string, unknown> = {}) {
    const wrapper = mount(EntryPage, {props: {...base, ...props}, slots: {default: "<p data-content>分页内容</p>"}, global: {provide: provideText(port)}, attachTo: document.body});
    mounted.push(wrapper);
    return wrapper;
}

describe("EntryPage", () => {
    it("页头是名字、“是谁”、简介与时间点，下面是分页与内容；点“是谁”的链接发 open-entry，切分页发 update:tab", async () => {
        const wrapper = page();
        expect(wrapper.get("h1").text()).toBe("哥哥");
        expect(wrapper.text()).toContain("是谁：星瑕");
        expect(wrapper.text()).toContain("星瑕的另一个身份");
        expect(wrapper.get("[data-view-point]").text()).toContain("第 1 章末尾");
        expect(wrapper.findAll("[role='tab']").map((tab) => tab.text().replace(/\s+/gu, ""))).toEqual(["文字", "情节2"]);
        expect(wrapper.get("[role='tabpanel'] [data-content]").text()).toBe("分页内容");
        await wrapper.findAll("header button").find((button) => button.text() === "星瑕")!.trigger("click");
        expect(wrapper.emitted("open-entry")).toEqual([["e1"]]);
        await wrapper.findAll("[role='tab']")[1]!.trigger("click");
        expect(wrapper.emitted("update:tab")).toEqual([["plot"]]);
        expect(wrapper.find("button[aria-label='更多']").exists()).toBe(true);
    });

    it("页头右栏写种类与出场（没有种类写“未定”）；能写时点了发 properties（带是哪一项）、写不了时不能点；有立绘才画头像，点了发 open-look，这时简介单行截断（输出 6）", async () => {
        const empty = page({editable: true, kind: "", appears: "一开始就在"});
        const facts = () => empty.get("[data-entry-facts]").text().replace(/\s+/gu, "");
        expect(facts()).toBe("种类未定出场一开始就在");
        expect(empty.find("[data-entry-portrait]").exists()).toBe(false);
        await empty.get("[data-entry-fact='appears']").trigger("click");
        await empty.get("[data-entry-fact='kind']").trigger("click");
        expect(empty.emitted("properties")).toEqual([["appears"], ["kind"]]);
        await empty.setProps({editReason: "先不算计划"});
        expect((empty.get("[data-entry-fact='kind']").element as HTMLButtonElement).disabled).toBe(true);
        empty.unmount();

        const reader = page({kind: "人物", appears: "第 2 章开头"});
        expect(reader.find("[data-entry-fact]").exists()).toBe(false);
        expect(reader.get("[data-entry-facts]").text().replace(/\s+/gu, "")).toBe("种类人物出场第2章开头");
        reader.unmount();

        const withPortrait = page({editable: true, kind: "人物", appears: "一开始就在", portrait: {path: "插图/星瑕.png", alt: "立绘"}});
        await withPortrait.get("[data-entry-portrait]").trigger("click");
        expect(withPortrait.emitted("open-look")).toHaveLength(1);
        expect(withPortrait.get("[data-edit='entry.summary'] span").classes()).toContain("truncate");
        // 截断时悬停看全文；写不了时悬停先写原因。
        expect(withPortrait.get("[data-edit='entry.summary']").attributes("title")).toBe("星瑕的另一个身份");
        await withPortrait.setProps({editReason: "先不算计划"});
        expect(withPortrait.get("[data-edit='entry.summary']").attributes("title")).toBe("先不算计划");
    });

    it("换分页时内容换成新的一页，过渡的方向跟着列表里的先后：往后切从后方进来，往前切从前方（输出 9）", async () => {
        const tabs = [...base.tabs.slice(0, 1), {value: "data:look", label: "形象", iconClass: "i-lucide-shirt", segment: "own" as const}, base.tabs[1]!];
        const wrapper = page({tabs, tab: "text"});
        const shift = () => {
            const style = (wrapper.get("[role='tabpanel']").element as HTMLElement).style;
            return [style.getPropertyValue("--entry-page-tab-x"), style.getPropertyValue("--entry-page-tab-y")];
        };
        await wrapper.setProps({tab: "plot"});
        expect(shift()).toEqual(["12px", "0px"]);
        await wrapper.setProps({tab: "data:look"});
        expect(shift()).toEqual(["-12px", "0px"]);
        expect(wrapper.get("[role='tabpanel'] [data-tab-content] [data-content]").text()).toBe("分页内容");
    });

    it("没有章、没有计划又只有主线（空作品）时不出“在看”；作品里有计划、或不止一条线时出", async () => {
        const empty = page({chapters: [], position: "initial"});
        expect(empty.find("[data-view-point]").exists()).toBe(false);
        const planned = page({chapters: [], position: "initial", canPlan: true});
        expect(planned.get("[data-view-point]").text()).toContain("最初");
        const lines = page({chapters: [], position: "initial", lineOptions: [{id: "main", name: null, depth: 0}, {id: "l1", name: "回溯以后", depth: 1}], resolvedLine: "main"});
        expect(lines.get("[data-view-point]").text()).toContain("最初 · 主线");
    });

    it("可编辑时名字、简介本身是按钮，点了发出带锚点的 edit-name、edit-summary；没有“改”；没有简介时写“一句话简介”", async () => {
        const wrapper = page({editable: true, summary: ""});
        expect(wrapper.findAll("button").some((button) => button.text() === "改")).toBe(false);
        const name = wrapper.get("[data-edit='entry.name']");
        expect(name.text()).toBe("哥哥");
        await name.trigger("click");
        expect(wrapper.emitted("edit-name")).toEqual([[name.element]]);
        const summary = wrapper.get("[data-edit='entry.summary']");
        expect(summary.text()).toBe("一句话简介");
        await summary.trigger("click");
        expect(wrapper.emitted("edit-summary")).toEqual([[summary.element]]);
    });

    it("添加别名：回车加上；失焦时非空也加上；Escape 放弃，之后的失焦不再加；已有的不再加", async () => {
        const wrapper = page({editable: true, aliases: ["小瑕"]});
        const start = async (): Promise<HTMLInputElement> => {
            await wrapper.findAll("[data-entry-aliases] button").find((button) => button.text() === "添加别名")!.trigger("click");
            return wrapper.get("[data-entry-aliases] input").element as HTMLInputElement;
        };
        let input = await start();
        await wrapper.get("[data-entry-aliases] input").setValue("夜王");
        await wrapper.get("[data-entry-aliases] input").trigger("keydown", {key: "Enter"});
        input = await start();
        await wrapper.get("[data-entry-aliases] input").setValue("哥哥大人");
        await wrapper.get("[data-entry-aliases] input").trigger("blur");
        input = await start();
        await wrapper.get("[data-entry-aliases] input").setValue("不要的");
        await wrapper.get("[data-entry-aliases] input").trigger("keydown", {key: "Escape"});
        input.dispatchEvent(new FocusEvent("blur"));
        await start();
        await wrapper.get("[data-entry-aliases] input").setValue("小瑕");
        await wrapper.get("[data-entry-aliases] input").trigger("keydown", {key: "Enter"});
        expect(wrapper.emitted("aliases")).toEqual([[{add: ["夜王"]}], [{add: ["哥哥大人"]}]]);
    });

    it("横排的分页带图标，第一个看法前有分段；可编辑时分页条后面有“＋”（在 tablist 外面、可读名“管理模块”、标着开对话框），点了发 properties（modules）；更多里只有“条目属性…”与删除（输出 38）", async () => {
        const wrapper = page({
            editable: true,
            tabs: [
                {value: "data:character", label: "人物", iconClass: "i-lucide-user-round", segment: "own", removable: true},
                {value: "text", label: "文字", iconClass: "i-lucide-file-text", segment: "own"},
                {value: "plot", label: "情节", iconClass: "i-lucide-git-commit-horizontal", segment: "view", count: 3},
            ],
            tab: "text",
            addable: [{value: "nbook.canon.look", label: "形象"}],
        });
        const tabs = wrapper.findAll("[role='tablist'] [role='tab']").filter((tab) => tab.attributes("data-tab-value") !== undefined);
        const segments = new Map(tabs.map((tab) => [tab.attributes("data-tab-value"), tab.attributes("data-segment-start") !== undefined]));
        expect(Object.fromEntries(segments)).toEqual({"data:character": false, text: false, plot: true});
        expect(wrapper.find("[role='tablist'] .i-lucide-user-round").exists()).toBe(true);
        expect(wrapper.find("[role='tablist'] [data-add-component]").exists()).toBe(false);
        const add = wrapper.get("[data-add-component]");
        expect(add.attributes("aria-haspopup")).toBe("dialog");
        expect(add.attributes("aria-label")).toBe("管理模块");
        await add.trigger("click");
        expect(wrapper.emitted("properties")).toEqual([["modules"]]);
        // 对话框归宿主：这里只发事件，不另记版本（宿主开对话框时自己记）。
        expect(wrapper.emitted("add-open")).toBeUndefined();
        const more = wrapper.findAllComponents(DropdownMenu).find((menu) => (menu.props("items") as {id: string}[]).some((item) => item.id === "delete"))!;
        expect((more.props("items") as {id: string; separator?: boolean}[]).filter((item) => item.separator !== true).map((item) => item.id)).toEqual(["properties", "delete"]);
        // 没有能加的模块时“＋”照样在（条目属性里还能去掉模块）；不能写时没有。
        expect(page({editable: true}).find("[data-add-component]").exists()).toBe(true);
        expect(page({}).find("[data-add-component]").exists()).toBe(false);
    });

    it("“更多”里的“条目属性…”发 properties（种类）；写不了时那一项不可用（输出 38）", async () => {
        const wrapper = page({editable: true, kind: "人物", appears: "一开始就在"});
        const menuItem = async (): Promise<HTMLElement> => {
            const more = wrapper.get("button[aria-label='更多']").element as HTMLElement;
            more.focus();
            more.dispatchEvent(new KeyboardEvent("keydown", {key: "ArrowDown", bubbles: true, cancelable: true}));
            await waitUntil("菜单项", () => [...document.body.querySelectorAll("[role='menuitem']")].some((candidate) => candidate.textContent?.includes("条目属性")));
            return [...document.body.querySelectorAll<HTMLElement>("[role='menuitem']")].find((candidate) => candidate.textContent?.includes("条目属性"))!;
        };
        const item = await menuItem();
        expect(item.textContent?.trim()).toBe("条目属性…");
        item.click();
        await waitUntil("发出 properties", () => wrapper.emitted("properties") !== undefined);
        expect(wrapper.emitted("properties")).toEqual([["kind"]]);
        await waitUntil("菜单收起", () => document.body.querySelector("[role='menuitem']") === null);
        await wrapper.setProps({editReason: "先不算计划"});
        const blocked = await menuItem();
        expect(blocked.getAttribute("aria-disabled") === "true" || blocked.hasAttribute("data-disabled")).toBe(true);
        blocked.click();
        expect(wrapper.emitted("properties")).toHaveLength(1);
    });

    it("分页竖排时（滚动区不窄于 1040 像素）导航末尾是“管理模块”，点了发 properties（modules）；横排时没有这一项（输出 38）", async () => {
        // 竖排还是横排看最近的纵向滚动区的宽度：happy-dom 不排版，给一个有宽度的滚动区。
        const scroller = (width: number): HTMLElement => {
            const element = document.createElement("div");
            element.style.overflowY = "auto";
            Object.defineProperty(element, "clientWidth", {value: width});
            document.body.append(element);
            return element;
        };
        const rail = mount(EntryPage, {props: {...base, editable: true}, slots: {default: "<p>分页内容</p>"}, global: {provide: provideText(port)}, attachTo: scroller(1200)});
        mounted.push(rail);
        // 量到宽度以后才换成竖排。
        await waitUntil("竖排的导航", () => rail.find("nav").exists());
        const nav = rail.get("nav");
        expect(rail.find("[data-add-component]").exists()).toBe(true);
        expect(nav.find("[data-add-component]").exists()).toBe(true);
        expect(nav.get("[data-add-component]").text()).toBe("管理模块");
        // 在导航的分页列表外面、排在最后。
        expect(nav.find("[role='tablist'] [data-add-component]").exists()).toBe(false);
        await nav.get("[data-add-component]").trigger("click");
        expect(rail.emitted("properties")).toEqual([["modules"]]);
        rail.unmount();
        mounted.pop();
        document.body.innerHTML = "";

        const strip = mount(EntryPage, {props: {...base, editable: true}, slots: {default: "<p>分页内容</p>"}, global: {provide: provideText(port)}, attachTo: scroller(800)});
        mounted.push(strip);
        await flushPromises();
        expect(strip.find("nav").exists()).toBe(false);
        expect(strip.get("[data-add-component]").attributes("aria-label")).toBe("管理模块");
    });

    it("右键一页先选中它，菜单里有“添加模块”（下一级是能加的模块，打开时同“＋”发 add-open）；是一个模块时另有“去掉这个模块”", async () => {
        const wrapper = page({
            editable: true,
            tabs: [
                {value: "data:character", label: "人物", iconClass: "i-lucide-user-round", segment: "own", removable: true},
                {value: "text", label: "文字", iconClass: "i-lucide-file-text", segment: "own"},
            ],
            tab: "text",
            addable: [{value: "nbook.canon.look", label: "形象"}],
        });
        const menu = () => wrapper.findComponent(ContextMenu);
        const tabOf = (value: string) => wrapper.findAll(`[role='tab'][data-tab-value='${value}']`)[0]!;
        await tabOf("data:character").trigger("contextmenu", {clientX: 5, clientY: 6});
        expect(wrapper.emitted("update:tab")).toEqual([["data:character"]]);
        expect(menu().props("open")).toBe(true);
        expect(wrapper.emitted("add-open")).toHaveLength(1);
        type Item = {label?: string; separator?: boolean; children?: {label: string; action: () => void}[]; action?: () => void};
        const items = menu().props("items") as Item[];
        expect(items.map((item) => (item.separator === true ? "|" : item.label))).toEqual(["添加模块", "|", "去掉“人物”模块"]);
        items[0]!.children![0]!.action();
        items[2]!.action!();
        expect(wrapper.emitted("add-component")).toEqual([["nbook.canon.look"]]);
        expect(wrapper.emitted("remove-component")).toHaveLength(1);
        // 文字分页不是一个模块：没有“去掉”。
        await tabOf("text").trigger("contextmenu", {clientX: 5, clientY: 6});
        expect((menu().props("items") as Item[]).map((item) => item.label)).toEqual(["添加模块"]);
    });

    it("看法菜单（输出 9、54）：能换看法的分页留箭头格、选中的显出；选中的再点开菜单、再点关上；选了发 update:look，焦点回分页；不在缺省看法时分页上写看法名；右键菜单里也有；换分页关上", async () => {
        const looks = [{value: "card", label: "用户视图"}, {value: "agent", label: "AI视图"}, {value: "raw", label: "原始视图"}];
        const wrapper = page({
            editable: true,
            tabs: [
                {value: "data:character", label: "人物", iconClass: "i-lucide-user-round", segment: "own", removable: true, looks: true},
                {value: "data:look", label: "形象", iconClass: "i-lucide-shirt", segment: "own", removable: true, looks: true},
                {value: "text", label: "文字", iconClass: "i-lucide-file-text", segment: "own"},
            ],
            tab: "data:character",
            looks,
            look: "card",
        });
        await flushPromises();
        const tabOf = (value: string) => wrapper.findAll(`[role='tab'][data-tab-value='${value}']`)[0]!;
        const lookMenu = () => wrapper.findAllComponents(ContextMenu)[1]!;
        const radios = () => [...document.body.querySelectorAll<HTMLElement>("[role='menuitemradio']")];
        expect(["data:character", "data:look"].map((value) => tabOf(value).get(".nb-ui-tabs-menu-mark").attributes("data-shown") ?? null)).toEqual(["", null]);
        expect(tabOf("text").find(".nb-ui-tabs-menu-mark").exists()).toBe(false);

        // 没选中的分页点了只是选中。
        await tabOf("data:look").trigger("click");
        expect(wrapper.emitted("update:tab")).toEqual([["data:look"]]);
        expect(lookMenu().props("open")).toBe(false);

        // 选中的再点：开菜单，三项单选、勾着现在的；再点同一页关上。
        await tabOf("data:character").trigger("click");
        await flushPromises();
        expect(lookMenu().props("open")).toBe(true);
        expect(tabOf("data:character").attributes("aria-expanded")).toBe("true");
        expect(radios().map((item) => [item.textContent?.trim(), item.getAttribute("aria-checked")])).toEqual([["用户视图", "true"], ["AI视图", "false"], ["原始视图", "false"]]);
        await tabOf("data:character").trigger("click");
        expect(lookMenu().props("open")).toBe(false);

        // 选一种：发 update:look，菜单关上，焦点回到选中的分页。
        await tabOf("data:character").trigger("click");
        await flushPromises();
        radios()[1]!.click();
        await flushPromises();
        expect(wrapper.emitted("update:look")).toEqual([["agent"]]);
        expect(lookMenu().props("open")).toBe(false);
        expect(document.activeElement).toBe(tabOf("data:character").element);
        await wrapper.setProps({look: "agent"});
        expect(tabOf("data:character").text()).toContain("AI视图");

        // Escape 关上、焦点回分页；点外面关上、焦点不动。
        await tabOf("data:character").trigger("click");
        await flushPromises();
        document.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true}));
        await flushPromises();
        expect(lookMenu().props("open")).toBe(false);
        expect(document.activeElement).toBe(tabOf("data:character").element);
        await tabOf("data:character").trigger("click");
        await flushPromises();
        const elsewhere = document.createElement("button");
        document.body.append(elsewhere);
        elsewhere.focus();
        elsewhere.click();
        await flushPromises();
        expect(lookMenu().props("open")).toBe(false);
        expect(document.activeElement).toBe(elsewhere);

        // 换了选中的分页：菜单关上。
        await tabOf("data:character").trigger("click");
        expect(lookMenu().props("open")).toBe(true);
        await wrapper.setProps({tab: "data:look", look: "card"});
        expect(lookMenu().props("open")).toBe(false);
        expect(tabOf("data:look").text()).not.toContain("视图");

        // 右键一个能换看法的分页：菜单里也有这三项，在“去掉这个模块”之前。
        await tabOf("data:look").trigger("contextmenu", {clientX: 5, clientY: 6});
        type Item = {label?: string; separator?: boolean; type?: string; checked?: boolean};
        const items = wrapper.findAllComponents(ContextMenu)[0]!.props("items") as Item[];
        expect(items.map((item) => (item.separator === true ? "|" : `${item.label ?? ""}${item.type === "radio" ? (item.checked === true ? "●" : "○") : ""}`))).toEqual(["用户视图●", "AI视图○", "原始视图○", "|", "去掉“形象”模块"]);
    });

    it("读取中、读取失败、找不到、已删除各只有一句，没有页头控件与分页", () => {
        expect(page({status: "loading"}).text()).toBe("读取中…");
        expect(page({status: "missing"}).text()).toBe("找不到这个条目");
        expect(page({status: "failed"}).get("[role='alert']").text()).toBe("没有读出来");
        const deleted = page({status: "deleted"});
        expect(deleted.text()).toBe("哥哥这个条目已删除");
        expect(deleted.find("[role='tab']").exists()).toBe(false);
    });

    it("未出场、选过的章不在了写在时间点旁的标记里，不另起一行；断开的“重试”发 retry", async () => {
        expect(page({notAppeared: true}).get("[data-not-appeared]").text()).toBe("这时还没出场");
        // 页头里还有一直挂着的世界状态槽（也是 status 区，此时是空的），按文字找标记。
        expect(page({positionGone: true}).findAll("header [role='status']").map((region) => region.text())).toContain("原来选的那一章已经不在了");
        const wrapper = page({disconnected: true});
        expect(wrapper.get("[role='status']").text()).toContain("世界已断开");
        await wrapper.findAll("button").find((button) => button.text() === "重试")!.trigger("click");
        expect(wrapper.emitted("retry")).toHaveLength(1);
    });
});
