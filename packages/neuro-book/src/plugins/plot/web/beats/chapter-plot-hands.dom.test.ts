/**
 * “本章剧情”用键盘、鼠标一步步做下来的手感（docs/specs/plot/author-ui.md 输出 33 到 38）：焦点落在哪、写到一半的字丢不丢、撤回退到哪一步、输入法选字算不算
 * 快捷键，与细纲跟着节拍变、第一次用时的指引。各页写着什么在 `chapter-plot.dom.test.ts`。
 */

import {afterEach, describe, expect, it, vi} from "vitest";

import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {publish} from "nbook/plugins/canon/testing/world-fixtures";

import {drafts} from "../../testing/world";
import {chapterFile, chapterPlotVenue, itemsAre, lineMenu, pickMenu, present, seed, setupWorld, show, told, WAIT} from "../testing/chapter-plot";
import type {Shown} from "../testing/chapter-plot";
import {cheatSessionOf} from "./chapter-cheat-session";
import {memoryFirstChapter} from "./first-chapter-record";

chapterPlotVenue();
afterEach(() => vi.restoreAllMocks());

const SECOND = ["星瑕拆开旧信", "两人在钟楼对峙", "星瑕花光了钱"];
const area = (shown: Shown, name: string): HTMLTextAreaElement => shown.wrapper.get(`[data-cheat-${name}]`).element as HTMLTextAreaElement;
const notice = (shown: Shown): string => (shown.wrapper.find("[data-cheat-undo-notice]").exists() ? shown.wrapper.get("[data-cheat-undo-notice]").text() : "");
const editing = async (shown: Shown, sentence: string): Promise<HTMLTextAreaElement> => {
    await pickMenu(lineMenu(shown, sentence), "改这句");
    await waitUntil("框开了", () => shown.wrapper.find("[data-cheat-edit-text]").exists());
    return area(shown, "edit-text");
};

describe("撤回", () => {
    it("一步步退：同一句改两次、移出一条，按钮和 Ctrl+Z 是同一串，退完了没有能再退的", async () => {
        const world = await setupWorld();
        await seed(world.other);
        const shown = show(world, "2");
        await itemsAre(shown, SECOND);
        const rewrite = async (from: string, to: string): Promise<void> => {
            await editing(shown, from);
            await shown.wrapper.get("[data-cheat-edit-text]").setValue(to);
            await shown.wrapper.get("[data-cheat-edit-text]").trigger("keydown", {key: "Enter"});
            await itemsAre(shown, [to, ...SECOND.slice(1)]);
            await waitUntil("写成了", () => notice(shown) === "改好了这一句", WAIT);
        };
        await rewrite("拆开旧信", "星瑕烧掉旧信");
        await rewrite("烧掉旧信", "星瑕藏起旧信");
        await pickMenu(lineMenu(shown, "藏起旧信"), "移出本章");
        await itemsAre(shown, SECOND.slice(1));

        const button = () => shown.wrapper.get("[data-cheat-undo]");
        await button().trigger("click");
        await itemsAre(shown, ["星瑕藏起旧信", ...SECOND.slice(1)]);
        await waitUntil("还能再退", () => shown.wrapper.find("[data-cheat-undo]").exists() && notice(shown) === "已撤销：移出本章", WAIT);
        shown.wrapper.get("[data-plot-chapter-cheat]").element.dispatchEvent(new KeyboardEvent("keydown", {key: "z", ctrlKey: true, bubbles: true, cancelable: true}));
        await itemsAre(shown, ["星瑕烧掉旧信", ...SECOND.slice(1)]);
        await waitUntil("还能再退一步", () => shown.wrapper.find("[data-cheat-undo]").exists() && notice(shown) === "已撤销：改这句", WAIT);
        await button().trigger("click");
        await itemsAre(shown, SECOND);
        await waitUntil("退完了", () => !shown.wrapper.find("[data-cheat-undo]").exists(), WAIT);
    });
});

describe("写到一半的字", () => {
    it("改着一句时换章：落回原来那一章，不串到新的一章", async () => {
        const world = await setupWorld();
        await seed(world.other);
        const shown = show(world, "2");
        await itemsAre(shown, SECOND);
        await editing(shown, "拆开旧信");
        // 换章时框直接没了，不一定等得到失焦。
        area(shown, "edit-text").value = "星瑕把旧信折回去";
        area(shown, "edit-text").dispatchEvent(new Event("input", {bubbles: true}));
        shown.activeDocument.value = chapterFile("1");
        await itemsAre(shown, ["星瑾枯等多年"]);
        shown.activeDocument.value = chapterFile("2");
        await itemsAre(shown, ["星瑕把旧信折回去", ...SECOND.slice(1)]);
    });

    it("“记一条”“读者惦记”“不能说破”写到一半：换页签、换章、关了面板再开都还在", async () => {
        const world = await setupWorld();
        await seed(world.other);
        const shown = show(world, "2");
        await itemsAre(shown, SECOND);
        await shown.wrapper.get("[data-cheat-add-text]").setValue("半条节拍");
        await pickMenu(shown.wrapper.get("[data-cheat-more]").element, "本章作用与字数");
        await waitUntil("能填了", () => shown.wrapper.find("[data-cheat-avoid-input]").exists(), WAIT);
        await shown.wrapper.get("[data-cheat-avoid-input]").setValue("半条忌讳");
        await shown.go("seeds");
        await waitUntil("能写惦记", () => shown.wrapper.find("[data-cheat-wants-edit]").exists(), WAIT);
        await shown.wrapper.get("[data-cheat-wants-edit]").trigger("click");
        await shown.wrapper.get("[data-cheat-wants-text]").setValue("半句惦记");
        shown.activeDocument.value = chapterFile("1");
        await waitUntil("第 1 章没有框", () => shown.wrapper.get("[data-plot-chapter-cheat]").attributes("data-cheat-chapter") === "1" && !shown.wrapper.find("[data-cheat-wants-text]").exists(), WAIT);
        shown.wrapper.unmount();

        const again = show(world, "2");
        await itemsAre(again, SECOND);
        expect(area(again, "add-text").value).toBe("半条节拍");
        await pickMenu(again.wrapper.get("[data-cheat-more]").element, "本章作用与字数");
        await waitUntil("又能填了", () => again.wrapper.find("[data-cheat-avoid-input]").exists(), WAIT);
        expect(area(again, "avoid-input").value).toBe("半条忌讳");
        await again.go("seeds");
        await waitUntil("惦记的框还开着", () => again.wrapper.find("[data-cheat-wants-text]").exists(), WAIT);
        expect(area(again, "wants-text").value).toBe("半句惦记");
        // 作者自己放弃的不再留。
        await again.wrapper.get("[data-cheat-wants-text]").trigger("keydown", {key: "Escape"});
        await waitUntil("收起了", () => !again.wrapper.find("[data-cheat-wants-text]").exists());
    });

    it("刷新前没存完的一句：打开那一章时框带着那些字开着，存下以后不再留；作品里已经是这句的不打开", async () => {
        const world = await setupWorld();
        const ids = await seed(world.other);
        const session = cheatSessionOf(world.client);
        session.editing.value = {[ids["tmp:b2"]!]: {chapter: "2", text: "星瑕把旧信折回去"}, [ids["tmp:b1"]!]: {chapter: "1", text: "星瑾枯等多年"}};
        const shown = show(world, "2");
        await waitUntil("框开着", () => shown.wrapper.find("[data-cheat-edit-text]").exists() && area(shown, "edit-text").value === "星瑕把旧信折回去", WAIT);
        await shown.wrapper.get("[data-cheat-edit-text]").trigger("keydown", {key: "Enter"});
        await itemsAre(shown, ["星瑕把旧信折回去", ...SECOND.slice(1)]);
        shown.activeDocument.value = chapterFile("1");
        await itemsAre(shown, ["星瑾枯等多年"]);
        await waitUntil("都不留了", () => Object.keys(session.editing.value).length === 0, WAIT);
        expect(shown.wrapper.find("[data-cheat-edit-text]").exists()).toBe(false);
    });

    it("输入法选字时的回车、Esc、Ctrl+回车都不算：不存、不关、字还在", async () => {
        const world = await setupWorld();
        await seed(world.other);
        const shown = show(world, "2");
        await itemsAre(shown, SECOND);
        // Chrome 选字时给 isComposing；有的输入法只给键码 229。
        const press = (at: Element): void => {
            for (const mark of [{isComposing: true}, {keyCode: 229}]) for (const key of [{key: "Enter"}, {key: "Escape"}, {key: "Enter", ctrlKey: true}]) {
                at.dispatchEvent(new KeyboardEvent("keydown", {...key, ...mark, bubbles: true, cancelable: true}));
            }
        };
        const box = await editing(shown, "拆开旧信");
        await shown.wrapper.get("[data-cheat-edit-text]").setValue("星瑕拆");
        press(box);
        await Promise.resolve();
        expect(area(shown, "edit-text").value).toBe("星瑕拆");
        await shown.wrapper.get("[data-cheat-edit-text]").trigger("keydown", {key: "Escape"});

        await shown.wrapper.get("[data-cheat-add-text]").setValue("钟停");
        press(area(shown, "add-text"));
        await Promise.resolve();
        expect(area(shown, "add-text").value).toBe("钟停");

        await pickMenu(shown.wrapper.get("[data-cheat-more]").element, "本章作用与字数");
        await waitUntil("能填了", () => shown.wrapper.find("[data-cheat-avoid-input]").exists(), WAIT);
        await shown.wrapper.get("[data-cheat-avoid-input]").setValue("他是");
        press(area(shown, "avoid-input"));
        await Promise.resolve();
        expect(area(shown, "avoid-input").value).toBe("他是");
        expect(shown.wrapper.find("[data-cheat-avoid]").exists()).toBe(false);

        await shown.go("seeds");
        await waitUntil("能写惦记", () => shown.wrapper.find("[data-cheat-wants-edit]").exists(), WAIT);
        await shown.wrapper.get("[data-cheat-wants-edit]").trigger("click");
        await shown.wrapper.get("[data-cheat-wants-text]").setValue("她认");
        press(area(shown, "wants-text"));
        await Promise.resolve();
        expect(area(shown, "wants-text").value).toBe("她认");
        expect(shown.items()).toEqual(SECOND);
    });
});

describe("焦点", () => {
    it("从按钮进去改，光标在句尾；双击一个字进去，停在那个字；存下、放弃以后焦点回到这一条", async () => {
        const world = await setupWorld();
        const ids = await seed(world.other);
        const shown = show(world, "2");
        await itemsAre(shown, SECOND);
        const sentence = () => shown.wrapper.get(`[data-cheat-beat="${ids["tmp:b2"]!}"] [data-cheat-toggle]`);
        const focused = (): boolean => document.activeElement === sentence().element;
        await sentence().trigger("click");
        await shown.wrapper.get("[data-cheat-act='edit']").trigger("click");
        await waitUntil("光标在句尾", () => document.activeElement === area(shown, "edit-text") && area(shown, "edit-text").selectionStart === SECOND[0]!.length);
        await shown.wrapper.get("[data-cheat-edit-text]").trigger("keydown", {key: "Escape"});
        await waitUntil("回到这一条", focused);

        // happy-dom 没有排版，落在哪个字由这里说。
        const walker = document.createTreeWalker(sentence().element, NodeFilter.SHOW_TEXT);
        let after: Node | null = null;
        while (after?.textContent !== "拆开旧信") after = walker.nextNode() ?? expect.fail("句子里没有名字后面那一段");
        Object.assign(document, {caretPositionFromPoint: () => ({offsetNode: after, offset: 2})});
        try {
            await sentence().trigger("dblclick");
            await waitUntil("停在那个字", () => document.activeElement === area(shown, "edit-text") && area(shown, "edit-text").selectionStart === 4);
        } finally {
            Reflect.deleteProperty(document, "caretPositionFromPoint");
        }
        await shown.wrapper.get("[data-cheat-edit-text]").setValue("星瑕拆开那封旧信");
        await shown.wrapper.get("[data-cheat-edit-text]").trigger("keydown", {key: "Enter"});
        await itemsAre(shown, ["星瑕拆开那封旧信", ...SECOND.slice(1)]);
        await waitUntil("存下以后也回到这一条", focused);
    });

    it("收着的一条没有看不见却能用 Tab 走到的按钮；展开后有上移、下移，到头的不能点，挪完焦点跟着走", async () => {
        const world = await setupWorld();
        const ids = await seed(world.other);
        const shown = show(world, "2");
        await itemsAre(shown, SECOND);
        expect(shown.wrapper.findAll("[data-cheat-act]")).toHaveLength(0);
        const row = () => shown.wrapper.get(`[data-cheat-beat="${ids["tmp:b2"]!}"]`);
        await row().get("[data-cheat-toggle]").trigger("click");
        const act = (name: "up" | "down") => row().get(`[data-cheat-act='${name}']`);
        expect([act("up").attributes("disabled"), act("down").attributes("disabled")]).toEqual(["", undefined]);
        (act("down").element as HTMLElement).focus();
        await act("down").trigger("click");
        await itemsAre(shown, [SECOND[1]!, SECOND[0]!, SECOND[2]!]);
        await waitUntil("焦点还在下移上", () => document.activeElement === act("down").element);
        await act("down").trigger("click");
        await itemsAre(shown, [SECOND[1]!, SECOND[2]!, SECOND[0]!]);
        expect(act("down").attributes("disabled")).toBe("");
        // 再点一次这一条就合上，按钮跟着没有了。
        await row().get("[data-cheat-toggle]").trigger("click");
        await waitUntil("合上了", () => !shown.wrapper.find("[data-cheat-act]").exists());
    });

    it("刚新建的一章打开后光标直接进粗纲；已有的章不抢焦点", async () => {
        const world = await setupWorld();
        await seed(world.other);
        const shown = show(world, "2");
        await itemsAre(shown, SECOND);
        expect(document.activeElement).toBe(document.body);
        cheatSessionOf(world.client).fresh.value = "3";
        shown.activeDocument.value = chapterFile("3");
        await waitUntil("光标在粗纲", () => shown.wrapper.find("[data-cheat-draft-text]").exists() && document.activeElement === area(shown, "draft-text"), WAIT);
        expect(cheatSessionOf(world.client).fresh.value).toBeNull();
    });
});

describe("两张纸", () => {
    it("看着节拍再点“粗纲”页签换到粗纲那张，再点换回来；从别的页回来停在原来那张；露出来的那张写着里面有什么", async () => {
        const world = await setupWorld();
        await seed(world.other);
        const shown = show(world, "2");
        await itemsAre(shown, SECOND);
        const leaf = (): string | undefined => shown.wrapper.get("[data-cheat-leaf]").attributes("data-cheat-leaf");
        const tab = () => shown.wrapper.get("[data-tab-value='write']");
        expect(shown.wrapper.get("[data-cheat-turn]").text()).toBe("粗纲未写 · 点此补记粗纲");
        await tab().trigger("click");
        expect(leaf()).toBe("draft");
        expect(shown.wrapper.get("[data-cheat-turn]").text()).toBe("节拍3 条");
        await waitUntil("能写了", () => !area(shown, "draft-text").disabled, WAIT);
        await shown.wrapper.get("[data-cheat-draft-text]").setValue("星瑕先上楼，\n再拆信");
        await shown.go("people");
        await tab().trigger("click");
        expect(leaf()).toBe("draft");
        await tab().trigger("click");
        expect(leaf()).toBe("items");
        expect(shown.wrapper.get("[data-cheat-turn]").text()).toBe("粗纲星瑕先上楼， 再拆信");
    });
});

describe("细纲", () => {
    it("列的就是节拍那几条；点一条回到节拍展开它；节拍改了当场跟着变，改到的只亮一下", async () => {
        const world = await setupWorld();
        const ids = await seed(world.other);
        const shown = show(world, "2");
        await itemsAre(shown, SECOND);
        const outline = (): string[] => shown.wrapper.findAll("[data-cheat-outline-beat]").map((item) => item.text());
        const lit = (): (string | undefined)[] => shown.wrapper.findAll("[data-cheat-outline-beat][data-lit]").map((item) => item.attributes("data-cheat-outline-beat"));
        const dot = (): boolean => shown.wrapper.find("[data-tab-value='outline'] [data-cheat-dot]").exists();
        await shown.go("outline");
        await waitUntil("列出三条", () => outline().length === 3, WAIT);
        expect(outline().map((line, at) => line.includes(SECOND[at]!))).toEqual([true, true, true]);
        expect(shown.wrapper.get("[data-cheat-join]").text()).toContain("星瑾枯等多年");
        // 整章第一次出现不标。
        expect([lit(), dot()]).toEqual([[], false]);

        await shown.go("write");
        await editing(shown, "拆开旧信");
        await shown.wrapper.get("[data-cheat-edit-text]").setValue("星瑕烧掉旧信");
        await shown.wrapper.get("[data-cheat-edit-text]").trigger("keydown", {key: "Enter"});
        await waitUntil("页签上有点", dot, WAIT);
        await shown.go("outline");
        expect(outline()[0]).toContain("星瑕烧掉旧信");
        expect([lit(), dot()]).toEqual([[ids["tmp:b2"]], false]);
        await waitUntil("看过就不标了", () => lit().length === 0);
        // 正看着时从别处改：不用切走就变。
        await publish(world.other.canon, [{ref: {kind: "change", id: "tmp:late"}, after: drafts.change("tmp:late", {kind: "chapter", chapter: "2", key: 9}, {text: "钟又响了一声", cast: present(ids["tmp:jin"]!), told: [told("2", 9)]})}]);
        await waitUntil("多了一条", () => outline().length === 4 && outline()[3]!.includes("钟又响了一声"), WAIT);
        expect(lit()).toHaveLength(1);

        await shown.wrapper.get(`[data-cheat-outline-beat="${ids["tmp:b3"]!}"] button`).trigger("click");
        await waitUntil("回到节拍展开它", () => shown.wrapper.get(`[data-cheat-beat="${ids["tmp:b3"]!}"]`).attributes("data-expanded") === "");
        expect(shown.wrapper.find("[data-cheat-pane='write']").exists()).toBe(true);
    });
});

describe("第一次用时的指引", () => {
    it("空章四页都有，不提拆节拍；记下第一条就不再出现，换一章、重开也没有；写过的人从来看不到", async () => {
        const world = await setupWorld();
        await seed(world.other);
        const first = memoryFirstChapter(false);
        const shown = show(world, "3", undefined, first);
        const guide = (): string | null => (shown.wrapper.find("[data-cheat-guide]").exists() ? shown.wrapper.get("[data-cheat-guide]").attributes("data-cheat-guide")! : null);
        await waitUntil("粗纲的指引", () => guide() === "rough", WAIT);
        const said: string[] = [];
        for (const [pane, at] of [["outline", "outline"], ["people", "people"], ["seeds", "seeds"], ["write", "rough"]] as const) {
            await shown.go(pane);
            await waitUntil(`${pane} 的指引`, () => guide() === at, WAIT);
            said.push(shown.wrapper.get("[data-cheat-guide]").text());
        }
        expect(said.join("\n")).not.toContain("拆");
        await waitUntil("能写粗纲", () => !area(shown, "draft-text").disabled, WAIT);
        await shown.wrapper.get("[data-cheat-draft-text]").setValue("星瑾敲门");
        await waitUntil("写了粗纲就说下一步", () => guide() === "drafted");
        await shown.wrapper.get("[data-cheat-guide-go]").trigger("click");
        await waitUntil("光标在记一条", () => document.activeElement === area(shown, "add-text"));
        await shown.wrapper.get("[data-cheat-add-text]").setValue("星瑾敲了三下门");
        await shown.wrapper.get("[data-cheat-add-text]").trigger("keydown", {key: "Enter"});
        await itemsAre(shown, ["星瑾敲了三下门"]);
        await waitUntil("指引没了", () => guide() === null);
        expect(first.pending.value).toBe(false);
    });

    it("有节拍的章没有指引；写过的人打开空章也没有", async () => {
        const world = await setupWorld();
        await seed(world.other);
        const fresh = show(world, "2", undefined, memoryFirstChapter(false));
        await itemsAre(fresh, SECOND);
        expect(fresh.wrapper.find("[data-cheat-guide]").exists()).toBe(false);
        const veteran = show(world, "3", undefined, memoryFirstChapter(true));
        await waitUntil("空章开了", () => veteran.wrapper.find("[data-cheat-draft-text]").exists(), WAIT);
        expect(veteran.wrapper.find("[data-cheat-guide]").exists()).toBe(false);
    });
});
