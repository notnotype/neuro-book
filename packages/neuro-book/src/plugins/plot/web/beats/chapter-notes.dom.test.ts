/**
 * 节拍、细纲两页上写作者注释（docs/specs/plot/author-ui.md 输出 39）：在真实世界服务上写、改、删、撤回，与写到一半时别处先动了手。归处与存法在
 * `core/outline/notes.test.ts`、`outline-notes.dom.test.ts`，刷新以后接上在 `typing-keep.test.ts`。
 */

import {expect, it} from "vitest";

import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {publish} from "nbook/plugins/canon/testing/world-fixtures";

import {RECORD_IDS} from "../../shared/declarations";
import {drafts} from "../../testing/world";
import {chapterFile, chapterPlotVenue, itemsAre, lineMenu, pickMenu, seed, setupWorld, show, WAIT} from "../testing/chapter-plot";
import type {Shown} from "../testing/chapter-plot";

chapterPlotVenue();

const BEATS = ["星瑕拆开旧信", "两人在钟楼对峙", "星瑕花光了钱"];
const beatsPane = (shown: Shown) => shown.wrapper.get("[data-cheat-beats-sheet]");
const texts = (at: {findAll: Shown["wrapper"]["findAll"]}): readonly string[] => at.findAll("[data-note-body]").map((item) => item.text());
async function open(chapter = "2") {
    const world = await setupWorld();
    const ids = await seed(world.other);
    const shown = show(world, chapter);
    await itemsAre(shown, BEATS);
    return {world, ids, shown};
}
const write = async (shown: Shown, words: string): Promise<void> => {
    await waitUntil("框开了", () => beatsPane(shown).find("[data-note-text]").exists());
    await beatsPane(shown).get("[data-note-text]").setValue(words);
};

it("一条节拍和整章都能写注释；收起节拍后仍紧跟在下面，平时无注释不占空位；改、删、写都能撤回", async () => {
    const {shown} = await open();
    // 平时没有任何注释时，卡底不占整章注释空位，每条下面也没有注释小笺。
    expect(shown.wrapper.find("[data-cheat-beats-foot]").exists()).toBe(false);
    expect(shown.wrapper.find("[data-note-body]").exists()).toBe(false);

    await pickMenu(lineMenu(shown, "拆开旧信"), "写注释");
    await write(shown, "先写手指发抖");
    await beatsPane(shown).get("[data-note-text]").trigger("keydown", {key: "Enter", ctrlKey: true});
    await waitUntil("记下了", () => texts(shown.row("拆开旧信")).join() === "先写手指发抖", WAIT);
    expect(shown.wrapper.get("[data-cheat-undo-notice]").text()).toBe("注释记下了");
    // 存下的那一条接着就能改；同一条还能再写一条。
    await waitUntil("能改", () => shown.row("拆开旧信").find("[data-note-edit]:not(:disabled)").exists());
    await pickMenu(lineMenu(shown, "拆开旧信"), "写注释");
    await write(shown, "信纸要旧");
    await beatsPane(shown).get("[data-note-save]").trigger("click");
    await waitUntil("两条", () => texts(shown.row("拆开旧信")).join() === "先写手指发抖,信纸要旧", WAIT);

    // 写整章注释从右上菜单开，存下后落在节拍卡底。
    await pickMenu(shown.wrapper.get("[data-cheat-more]").element, "记一句作者注释");
    await write(shown, "整章雨声不断");
    await beatsPane(shown).get("[data-note-save]").trigger("click");
    await waitUntil("整章的在最下面", () => shown.wrapper.find("[data-cheat-beats-foot]").exists() && texts(shown.wrapper.get("[data-cheat-beats-foot]")).join() === "整章雨声不断", WAIT);

    const foot = () => shown.wrapper.get("[data-cheat-beats-foot]");
    await waitUntil("读回来了", () => foot().find("[data-note]:not([data-note=''])").exists(), WAIT);
    await foot().get("[data-note-body]").trigger("click");
    await write(shown, "整章雨声渐小");
    await beatsPane(shown).get("[data-note-save]").trigger("click");
    await waitUntil("改好了", () => shown.wrapper.find("[data-cheat-undo-notice]").exists() && shown.wrapper.get("[data-cheat-undo-notice]").text() === "注释改好了", WAIT);
    await waitUntil("能删", () => foot().find("[data-note-remove]").exists());
    await foot().get("[data-note-remove]").trigger("click");
    await waitUntil("删掉了", () => !shown.wrapper.find("[data-cheat-beats-foot]").exists(), WAIT);
    await shown.wrapper.get("[data-cheat-undo]").trigger("click");
    await waitUntil("撤回来", () => shown.wrapper.find("[data-cheat-beats-foot]").exists() && texts(foot()).join() === "整章雨声渐小", WAIT);
    await waitUntil("能接着撤", () => shown.wrapper.find("[data-cheat-undo]").exists(), WAIT);
    await shown.wrapper.get("[data-cheat-undo]").trigger("click");
    await waitUntil("回到改之前", () => texts(foot()).join() === "整章雨声不断", WAIT);
}, 60_000);

it("在节拍里写注释：存下后收起那一条仍紧跟在下面；换章、换页时没存的字还在", async () => {
    const {shown} = await open();
    await shown.row("钟楼对峙").get("[data-cheat-toggle]").trigger("click");
    await shown.row("钟楼对峙").get("[data-cheat-act='note']").trigger("click");
    const row = () => shown.row("钟楼对峙");
    await waitUntil("框开在这一条里", () => row().find("[data-note-text]").exists());
    await row().get("[data-note-text]").setValue("别写吵架");
    // Esc 不丢打了的字；换到别的章、再回来还开着。
    await row().get("[data-note-text]").trigger("keydown", {key: "Escape"});
    expect((row().get("[data-note-text]").element as HTMLTextAreaElement).value).toBe("别写吵架");
    shown.activeDocument.value = chapterFile("1");
    await itemsAre(shown, ["星瑾枯等多年"]);
    expect(shown.wrapper.find("[data-note-text]").exists()).toBe(false);
    shown.activeDocument.value = chapterFile("2");
    await itemsAre(shown, BEATS);
    await waitUntil("还开着", () => row().find("[data-note-text]").exists(), WAIT);
    expect((row().get("[data-note-text]").element as HTMLTextAreaElement).value).toBe("别写吵架");
    await row().get("[data-note-save]").trigger("click");
    await waitUntil("这一条下面有了", () => texts(row()).join() === "别写吵架", WAIT);
    await waitUntil("读回来了", () => row().find("[data-note]:not([data-note=''])").exists(), WAIT);
    // 展开再收起，已写的注释始终紧跟在这一条下面，不丢。
    await row().get("[data-cheat-toggle]").trigger("click");
    await row().get("[data-cheat-toggle]").trigger("click");
    expect(texts(row()).join()).toBe("别写吵架");
    // 开了没写字的，换一处就收掉。
    await pickMenu(lineMenu(shown, "拆开旧信"), "写注释");
    await waitUntil("开了", () => shown.row("拆开旧信").find("[data-note-text]").exists());
    await pickMenu(lineMenu(shown, "花光了钱"), "写注释");
    await waitUntil("只剩后开的", () => shown.row("花光了钱").find("[data-note-text]").exists() && !shown.row("拆开旧信").find("[data-note-text]").exists());
}, 60_000);

it("写到不能给写手的旁边标着；历史组注释不丢；挂的节拍移出去以后列在最下面，写明原来记在哪", async () => {
    const world = await setupWorld();
    const ids = await seed(world.other);
    await publish(world.other.canon, [
        {ref: {kind: "entry", id: "tmp:hidden"}, after: drafts.point("tmp:hidden", "对策委员会", ids["tmp:xia"]!, {保密: "topSecret"})},
        {ref: {kind: "record", id: "tmp:n1"}, after: {id: "tmp:n1", kind: RECORD_IDS.outlineNote, version: 1, data: {text: "背后对策委员会的事不点破", chapter: "2", beat: ids["tmp:b3"]!}}},
        {ref: {kind: "record", id: "tmp:n2"}, after: {id: "tmp:n2", kind: RECORD_IDS.outlineNote, version: 1, data: {text: "钟声压过说话", chapter: "2", beat: ids["tmp:b2"]!}}},
        {ref: {kind: "record", id: "tmp:n3"}, after: {id: "tmp:n3", kind: RECORD_IDS.outlineNote, version: 1, data: {text: "旧版按组记的一句", chapter: "2", beats: [ids["tmp:b2"]!, ids["tmp:b3"]!]}}},
    ]);
    const shown = show(world, "2");
    await itemsAre(shown, BEATS);
    await waitUntil("三条注释都在", () => texts(beatsPane(shown)).length === 3, WAIT);
    expect(shown.row("钟楼对峙").get("[data-note-kept]").text()).toBe("不发给写手");
    expect(shown.row("钟楼对峙").get("[data-note-kept]").attributes("title")).toContain("对策委员会");
    expect(shown.row("拆开旧信").find("[data-note-kept]").exists()).toBe(false);
    expect(texts(shown.wrapper.get("[data-cheat-beats-foot]"))).toContain("旧版按组记的一句");

    await pickMenu(lineMenu(shown, "拆开旧信"), "移出本章");
    await itemsAre(shown, BEATS.slice(1));
    const foot = () => shown.wrapper.get("[data-cheat-beats-foot]");
    await waitUntil("沉到最下面", () => texts(foot()).includes("钟声压过说话"), WAIT);
    expect(foot().text()).toContain("原来记在“星瑕拆开旧信”");
    expect(foot().text()).toContain("哪一章都不讲了");
    expect(foot().find("[data-note-kept]").exists()).toBe(true);
}, 60_000);

it("改到一半别处先改了：两边的字都摆着，留哪份由作者选；别处删了的，再存就另记一条", async () => {
    const world = await setupWorld();
    await seed(world.other);
    const ids = await publish(world.other.canon, [{ref: {kind: "record", id: "tmp:n"}, after: {id: "tmp:n", kind: RECORD_IDS.outlineNote, version: 1, data: {text: "原来的", chapter: "2"}}}]);
    const id = ids["tmp:n"]!;
    const shown = show(world, "2");
    await itemsAre(shown, BEATS);
    const foot = () => shown.wrapper.get("[data-cheat-beats-foot]");
    await waitUntil("读到了", () => shown.wrapper.find("[data-cheat-beats-foot] [data-note-body]").exists(), WAIT);
    await foot().get("[data-note-edit]").trigger("click");
    await write(shown, "我改的");
    const theirs = async (data: object): Promise<void> => {
        const now = shown.store.canonView()!.object({kind: "record", id}) as Record<string, unknown>;
        await publish(world.other.canon, [{ref: {kind: "record", id}, after: {...now, ...data} as never}]);
    };
    await theirs({data: {text: "那边改的", chapter: "2"}});
    await foot().get("[data-note-save]").trigger("click");
    await waitUntil("摆出那边的字", () => foot().find("[data-note-theirs]").exists(), WAIT);
    expect(foot().get("[data-note-theirs]").text()).toContain("那边改的");
    expect((foot().get("[data-note-text]").element as HTMLTextAreaElement).value).toBe("我改的");
    await foot().get("[data-note-save]").trigger("click");
    await waitUntil("留下这里的", () => texts(foot()).join() === "我改的", WAIT);

    await waitUntil("读回来了", () => foot().find("[data-note-edit]").exists());
    await foot().get("[data-note-edit]").trigger("click");
    await write(shown, "再改一次");
    await theirs({deleted: true});
    await waitUntil("字还在", () => (foot().get("[data-note-text]").element as HTMLTextAreaElement).value === "再改一次", WAIT);
    await foot().get("[data-note-save]").trigger("click");
    await waitUntil("写明被删了", () => foot().find("[data-note-failure]").exists(), WAIT);
    expect(foot().get("[data-note-failure]").text()).toContain("删掉了");
    await foot().get("[data-note-save]").trigger("click");
    await waitUntil("另记了一条", () => texts(foot()).join() === "再改一次", WAIT);
}, 60_000);

it("细纲读不出时节拍页提示作者注释暂时没读出来，点重试恢复注释显示", async () => {
    const world = await setupWorld();
    await seed(world.other);
    await publish(world.other.canon, [{ref: {kind: "record", id: "tmp:n"}, after: {id: "tmp:n", kind: RECORD_IDS.outlineNote, version: 1, data: {text: "雨声要压过人声", chapter: "2"}}}]);
    let failOutline = true;
    const client: typeof world.client = {
        ...world.client,
        call: ((method: string, args: unknown) => (method === "chapterOutline" && failOutline
            ? Promise.resolve({ok: false, failure: {code: "external-failed", message: "boom"}})
            : (world.client.call as (m: string, a: unknown) => Promise<unknown>)(method, args))) as typeof world.client.call,
    };
    const shown = show({reads: world.reads, client}, "2");
    await itemsAre(shown, BEATS);
    await waitUntil("提示注释暂时没读出来", () => shown.wrapper.find("[data-cheat-notes-failed]").exists(), WAIT);
    expect(shown.wrapper.get("[data-cheat-notes-failed]").text()).toContain("作者注释暂时没读出来");

    failOutline = false;
    await shown.wrapper.get("[data-cheat-notes-retry]").trigger("click");
    await waitUntil("重试后注释回来", () => !shown.wrapper.find("[data-cheat-notes-failed]").exists() && shown.wrapper.find("[data-cheat-beats-foot]").exists() && texts(shown.wrapper.get("[data-cheat-beats-foot]")).join() === "雨声要压过人声", WAIT);
}, 60_000);

it("细纲页上一条、一组、整章都能写，和节拍页是同一份；换章、换页时没存的字还在", async () => {
    const {shown} = await open();
    await shown.go("outline");
    const sheet = () => shown.wrapper.get("[data-cheat-outline-sheet]");
    const beat = (sentence: string) => shown.wrapper.findAll("[data-cheat-outline-beat]").find((item) => item.text().includes(sentence))!;
    await waitUntil("细纲读到了", () => shown.wrapper.findAll("[data-cheat-outline-beat]").length === 3, WAIT);
    const fill = async (words: string): Promise<void> => {
        await waitUntil("框开了", () => sheet().find("[data-note-text]").exists());
        await sheet().get("[data-note-text]").setValue(words);
    };
    await beat("拆开旧信").get("[data-note-open]").trigger("click");
    await fill("先写手指发抖");
    await sheet().get("[data-note-save]").trigger("click");
    await waitUntil("细纲上有", () => texts(beat("拆开旧信")).join() === "先写手指发抖", WAIT);
    await sheet().get("[data-note-open='group']").trigger("click");
    await fill("这一段压着写");
    await sheet().get("[data-note-save]").trigger("click");
    await waitUntil("组上有了", () => texts(shown.wrapper.get("[data-cheat-outline-group]")).includes("这一段压着写"), WAIT);
    await pickMenu(shown.wrapper.get("[data-cheat-more]").element, "记一句作者注释");
    expect(shown.wrapper.find("[data-cheat-pane='outline']").exists()).toBe(true);
    await fill("整章雨声不断");

    // 写到一半换章又回来。
    shown.activeDocument.value = chapterFile("1");
    await waitUntil("换到第 1 章", () => shown.wrapper.findAll("[data-cheat-outline-beat]").length === 1, WAIT);
    expect(sheet().find("[data-note-text]").exists()).toBe(false);
    shown.activeDocument.value = chapterFile("2");
    await waitUntil("字还在", () => shown.wrapper.findAll("[data-cheat-outline-beat]").length === 3 && (sheet().find("[data-note-text]").element as HTMLTextAreaElement | undefined)?.value === "整章雨声不断", WAIT);
    await sheet().get("[data-note-save]").trigger("click");
    await waitUntil("存在这一章的最下面", () => texts(shown.wrapper.get("[data-cheat-outline-foot]")).join() === "整章雨声不断", WAIT);

    await shown.go("beats");
    await waitUntil("节拍页是同一份", () => texts(shown.row("拆开旧信")).join() === "先写手指发抖" && texts(shown.wrapper.get("[data-cheat-beats-foot]")).includes("整章雨声不断"), WAIT);
}, 60_000);
