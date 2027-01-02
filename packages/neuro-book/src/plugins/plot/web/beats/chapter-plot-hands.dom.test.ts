/**
 * “本章剧情”用键盘、鼠标一步步做下来的手感（docs/specs/plot/author-ui.md 输出 33 到 38）：焦点落在哪、写到一半的字丢不丢、撤回退到哪一步、输入法选字算不算
 * 快捷键，与细纲跟着节拍变、第一次用时的指引。各页写着什么在 `chapter-plot.dom.test.ts`。
 */

import {afterEach, describe, expect, it, vi} from "vitest";

import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {publish} from "nbook/plugins/canon/testing/world-fixtures";

import {MARK_IDS, RECORD_IDS} from "../../shared/declarations";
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

describe("粗纲与节拍两页", () => {
    it("粗纲与节拍各自成页、不再叠放；节拍卡顶头写标题与条数；空的节拍页在卡下空白处引导去写粗纲或自己记第一条", async () => {
        const world = await setupWorld();
        await seed(world.other);
        const shown = show(world, "2");
        await itemsAre(shown, SECOND);
        expect(shown.wrapper.findAll("[data-cheat-tabs] [role='tab']").map((tab) => tab.text())).toEqual(["粗纲", "节拍", "细纲", "人物", "设定", "伏笔"]);
        expect(shown.wrapper.find("[data-cheat-pane='beats']").exists()).toBe(true);
        expect(shown.wrapper.get("[data-cheat-beats-sheet] [data-cheat-heading]").text()).toBe("节拍");
        expect(shown.wrapper.get("[data-cheat-beats-sheet] [data-cheat-sheet-count]").text()).toBe("3 条 · 已写 0");
        await shown.go("draft");
        expect(shown.wrapper.find("[data-cheat-pane='draft']").exists()).toBe(true);
        await waitUntil("能写了", () => !area(shown, "draft-text").disabled, WAIT);
        await shown.wrapper.get("[data-cheat-draft-text]").setValue("星瑕先上楼，\n再拆信");
        await shown.go("people");
        await shown.go("draft");
        expect(shown.wrapper.find("[data-cheat-pane='draft']").exists()).toBe(true);

        // 切到空章的节拍页：卡片里没有引导字，卡片下面空白处说怎么来。
        shown.activeDocument.value = chapterFile("3");
        await shown.go("beats");
        await waitUntil("空节拍页的引导在卡下", () => shown.wrapper.find("[data-cheat-guide='beats']").exists(), WAIT);
        expect(shown.wrapper.get("[data-cheat-beats-sheet] [data-cheat-sheet-count]").text()).toBe("0 条");
        expect(shown.wrapper.get("[data-cheat-beats-sheet]").find("[data-cheat-guide]").exists()).toBe(false);
        await shown.wrapper.get("[data-cheat-guide-note]").trigger("click");
        await waitUntil("点自己记第一条聚焦输入框", () => document.activeElement === area(shown, "add-text"));
        await shown.wrapper.get("[data-cheat-guide-go]").trigger("click");
        await waitUntil("点去写粗纲切到粗纲页并聚焦", () => shown.wrapper.find("[data-cheat-pane='draft']").exists() && document.activeElement === area(shown, "draft-text"));
    });
});

describe("细纲", () => {
    it("出场的人、节拍、注释、变化、伏笔、秘密一样不少，没有“接第几章末”与“呼应”；点一条回到节拍展开它；节拍改了当场跟着变，改到的只亮一下", async () => {
        const world = await setupWorld();
        const ids = await seed(world.other);
        await publish(world.other.canon, [
            {ref: {kind: "entry", id: "tmp:told"}, after: drafts.point("tmp:told", "饭卡是星瑕留下的", ids["tmp:xia"]!, {保密: "secret"})},
            {ref: {kind: "change", id: ids["tmp:b3"]!}, after: {...drafts.change(ids["tmp:b3"]!, {kind: "chapter", chapter: "2", key: 2}, {
                text: SECOND[1]!, cast: present(ids["tmp:jin"]!, ids["tmp:xia"]!), causedBy: [{change: ids["tmp:b2"]!}],
                patches: [{op: "listAdd", at: {entry: ids["tmp:jin"]!, path: "know.知情"}, value: {id: "tmp:told", 程度: "suspects"}}],
                told: [told("2", 2, [{kind: MARK_IDS.node, version: 1, foreshadow: ids["tmp:card"]!, role: "plant"}])],
            })}},
            {ref: {kind: "record", id: "tmp:n"}, after: {id: "tmp:n", kind: RECORD_IDS.outlineNote, version: 1, data: {text: "钟声压过说话", chapter: "2", beat: ids["tmp:b3"]!}}},
        ]);
        const shown = show(world, "2");
        await itemsAre(shown, SECOND);
        const outline = (): string[] => shown.wrapper.findAll("[data-cheat-outline-beat]").map((item) => item.text());
        const lit = (): (string | undefined)[] => shown.wrapper.findAll("[data-cheat-outline-beat][data-lit]").map((item) => item.attributes("data-cheat-outline-beat"));
        const dot = (): boolean => shown.wrapper.find("[data-tab-value='outline'] [data-cheat-dot]").exists();
        await shown.go("outline");
        await waitUntil("列出三条", () => outline().length === 3, WAIT);
        expect(outline().map((line, at) => line.includes(SECOND[at]!))).toEqual([true, true, true]);
        expect(shown.wrapper.get("[data-cheat-outline-sheet] [data-cheat-heading]").text()).toBe("细纲");
        const sheet = (): string => shown.wrapper.get("[data-cheat-outline-sheet]").text();
        for (const words of ["星瑾", "星瑕", "钟声压过说话"]) expect(sheet()).toContain(words);
        // 本场记账默认收拢成一行极淡微注，点击展开明细后再核对变化、伏笔与揭示
        expect(shown.wrapper.find("[data-cheat-ledger='seeds']").exists()).toBe(false);
        await shown.wrapper.get("[data-cheat-ledger-toggle]").trigger("click");
        for (const row of ["changes", "seeds", "secrets"]) expect(shown.wrapper.find(`[data-cheat-ledger='${row}']`).exists(), row).toBe(true);
        expect(shown.wrapper.get("[data-cheat-ledger='seeds']").text()).toContain("饭卡");
        expect(shown.wrapper.get("[data-cheat-ledger='secrets']").text()).toContain("饭卡是星瑕留下的");
        expect(shown.wrapper.find("[data-cheat-outline-foot] [data-note-open='chapter']").exists()).toBe(true);
        for (const gone of ["[data-cheat-join]", "[data-cheat-ledger='echoes']"]) expect(shown.wrapper.find(gone).exists(), gone).toBe(false);
        // 整章第一次出现不标。
        expect([lit(), dot()]).toEqual([[], false]);

        await shown.go("beats");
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

        // 细纲正文可划选不再误触跳走，需点击行尾「改拍」按钮才回到节拍页展开它
        expect(shown.wrapper.get(`[data-cheat-outline-beat="${ids["tmp:b3"]!}"] .cop-beat__text`).element.closest("button")).toBeNull();
        await shown.wrapper.get(`[data-cheat-outline-beat="${ids["tmp:b3"]!}"] [data-cheat-open-beat]`).trigger("click");
        await waitUntil("回到节拍展开它", () => shown.wrapper.get(`[data-cheat-beat="${ids["tmp:b3"]!}"]`).attributes("data-expanded") === "");
        expect(shown.wrapper.find("[data-cheat-pane='beats']").exists()).toBe(true);
    });

    it("读不出来时说一声，点重试就回来", async () => {
        const world = await setupWorld();
        await seed(world.other);
        let broken = true;
        const client: typeof world.client = {...world.client, call: ((method: string, args: unknown) => (method === "chapterOutline" && broken
            ? Promise.resolve({ok: false, failure: {code: "external-failed", detail: "断了"}})
            : (world.client.call as (m: string, a: unknown) => Promise<unknown>)(method, args))) as typeof world.client.call};
        const shown = show({reads: world.reads, client}, "2");
        await itemsAre(shown, SECOND);
        await shown.go("outline");
        await waitUntil("说没读出来", () => shown.wrapper.find("[data-cheat-outline-failed]").exists(), WAIT);
        broken = false;
        await shown.wrapper.get("[data-cheat-outline-retry]").trigger("click");
        await waitUntil("读回来了", () => shown.wrapper.findAll("[data-cheat-outline-beat]").length === 3, WAIT);
    });
});

describe("跟着正文走", () => {
    const at = (shown: ReturnType<typeof show>): string | undefined => shown.wrapper.get("[data-plot-chapter-cheat]").attributes("data-cheat-chapter");
    it("光标到哪一章就是哪一章，停在哪一页留着；开着设定、点编排里别的章的一拍都不带走它；卡头没有换章的入口", async () => {
        const world = await setupWorld();
        const ids = await seed(world.other);
        const shown = show(world, "2");
        await itemsAre(shown, SECOND);
        for (const pane of ["draft", "beats", "outline"] as const) {
            await shown.go(pane);
            const head = shown.wrapper.get(`[data-cheat-${pane}-sheet] [data-cheat-head]`);
            // 细纲卡头右端有快捷「记整章旁批」图标钮（非换章入口），三页均无换章按钮与章名。
            expect([head.find("button:not([data-cheat-outline-head-note])").exists(), head.find("[data-cheat-head-chapter]").exists()], pane).toEqual([false, false]);
        }
        shown.activeDocument.value = chapterFile("1");
        await waitUntil("细纲换到第 1 章", () => at(shown) === "1" && shown.wrapper.findAll("[data-cheat-outline-beat]").length === 1, WAIT);
        expect(shown.wrapper.find("[data-cheat-pane='outline']").exists()).toBe(true);
        shown.activeDocument.value = "project://lorebook/星瑾.md";
        shown.store.select(ids["tmp:b2"]!, "arrange");
        await shown.go("beats");
        expect([at(shown), shown.items()]).toEqual(["1", ["星瑾枯等多年"]]);
    });

    it("一章都没看过、停在设定上：眼前别的栏里开着的那一章就是它", async () => {
        const world = await setupWorld();
        await seed(world.other);
        const shown = show(world, "");
        await waitUntil("列几章", () => shown.wrapper.find("[data-cheat-empty]").exists(), WAIT);
        shown.visibleChapters.value = ["2"];
        await itemsAre(shown, SECOND);
    });

    it("分屏开着两章时五页的卡头都写章名，跟着光标换；只剩一章就不写", async () => {
        const world = await setupWorld();
        await seed(world.other);
        const shown = show(world, "2");
        await itemsAre(shown, SECOND);
        shown.visibleChapters.value = ["2", "1"];
        const named = (pane: string): string[] => shown.wrapper.findAll("[data-cheat-head-chapter], [data-cheat-card-chapter]").filter((item) => (item.element.closest(".ccv-pane") as HTMLElement).style.display !== "none").map((item) => `${pane}:${item.text()}`);
        for (const pane of ["draft", "beats", "outline", "people", "seeds"] as const) {
            await shown.go(pane);
            await waitUntil(`${pane} 写章名`, () => named(pane)[0] === `${pane}:02 旧信浮现`, WAIT);
        }
        shown.activeDocument.value = chapterFile("1");
        await shown.go("outline");
        await waitUntil("跟着换", () => named("细纲").join() === "细纲:第 1 章", WAIT);
        shown.visibleChapters.value = ["1"];
        await waitUntil("不写了", () => named("细纲").length === 0);
    });
});

describe("第一次用时的指引", () => {
    it("空章五页都有，不提拆节拍；记下第一条就不再出现，换一章、重开也没有；写过的人从来看不到", async () => {
        const world = await setupWorld();
        await seed(world.other);
        const first = memoryFirstChapter(false);
        const shown = show(world, "3", undefined, first);
        const guide = (): string | null => (shown.wrapper.find("[data-cheat-guide]").exists() ? shown.wrapper.get("[data-cheat-guide]").attributes("data-cheat-guide")! : null);
        await waitUntil("粗纲的指引", () => guide() === "rough", WAIT);
        const said: string[] = [];
        for (const [pane, at] of [["beats", "beats"], ["outline", "outline"], ["people", "people"], ["seeds", "seeds"], ["draft", "rough"]] as const) {
            await shown.go(pane);
            await waitUntil(`${pane} 的指引`, () => guide() === at, WAIT);
            said.push(shown.wrapper.get("[data-cheat-guide]").text());
        }
        expect(said.join("\n")).not.toContain("拆");
        await waitUntil("能写粗纲", () => !area(shown, "draft-text").disabled, WAIT);
        await shown.wrapper.get("[data-cheat-draft-text]").setValue("星瑾敲门");
        await waitUntil("写了粗纲就说下一步", () => guide() === "drafted");
        await shown.wrapper.get("[data-cheat-guide-go]").trigger("click");
        await waitUntil("切到节拍页并聚焦记一条", () => shown.wrapper.find("[data-cheat-pane='beats']").exists() && document.activeElement === area(shown, "add-text"));
        await shown.wrapper.get("[data-cheat-add-text]").setValue("星瑾敲了三下门");
        await shown.wrapper.get("[data-cheat-add-text]").trigger("keydown", {key: "Enter"});
        await itemsAre(shown, ["星瑾敲了三下门"]);
        await waitUntil("指引没了", () => guide() === null);
        expect(first.pending.value).toBe(false);
    });

    it("有节拍的章没有指引；写过的人打开空章粗纲页没有指引，空节拍页只保留来源说明不画四步先后条", async () => {
        const world = await setupWorld();
        await seed(world.other);
        const fresh = show(world, "2", undefined, memoryFirstChapter(false));
        await itemsAre(fresh, SECOND);
        expect(fresh.wrapper.find("[data-cheat-guide]").exists()).toBe(false);
        const veteran = show(world, "3", undefined, memoryFirstChapter(true));
        await waitUntil("空章开了", () => veteran.wrapper.find("[data-tab-value='draft']").exists(), WAIT);
        await veteran.go("draft");
        expect(veteran.wrapper.find("[data-cheat-guide]").exists()).toBe(false);
        await veteran.go("beats");
        await waitUntil("空节拍页给出说明", () => veteran.wrapper.find("[data-cheat-guide='beats']").exists(), WAIT);
        expect(veteran.wrapper.find(".cfg-flow").exists()).toBe(false);
    });
});
