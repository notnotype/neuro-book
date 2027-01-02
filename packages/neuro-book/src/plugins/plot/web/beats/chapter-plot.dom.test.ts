/**
 * “本章剧情”四页在真实世界服务上的样子与写入（docs/specs/plot/author-ui.md 输出 33 到 38，验收 7 到 10）。粗纲的存取时序在
 * `chapter-draft-store.dom.test.ts`，条目与人物的推导在 `chapter-items.test.ts`、`chapter-people.test.ts`，怎么点怎么按在 `chapter-plot-hands.dom.test.ts`。
 */

import {mount} from "@vue/test-utils";
import {describe, expect, it} from "vitest";
import {computed, ref, shallowRef} from "vue";

import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {publish} from "nbook/plugins/canon/testing/world-fixtures";
import {canonCatalogs} from "nbook/plugins/canon/web/text";
import {provideText} from "nbook/shared/testing/text-port";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import {MARK_IDS, RECORD_IDS} from "../../shared/declarations";
import {drafts} from "../../testing/world";
import type {PlotAuthorClient} from "../author";
import ChapterCheatView from "../components/beats/ChapterCheatView.vue";
import {createProseSample, PROSE_SAMPLE_NS, PROSE_SAMPLE_WORDS} from "../lab/prose-sample";
import {plotCatalogs} from "../text";
import {chapterFile, chapterPlotVenue, cleanups, itemsAre, lineMenu, person, pickMenu, port, present, seed, setupWorld, show, told, WAIT} from "../testing/chapter-plot";
import type {Shown} from "../testing/chapter-plot";
import type {ChapterWriting} from "./chapter-write";
import {cheatSessionOf} from "./chapter-cheat-session";
import {chapterDigestSource} from "./chapter-digest";
import {chapterDraftsOf} from "./chapter-draft-store";
import type {DraftPlace} from "./draft-place";
import {createPlotBeatsSharedStore} from "./shared-store";

chapterPlotVenue();

describe("节拍", () => {
    it("从写进世界的拍来：没经过草稿的也列，写着在场、伏笔、前因与会改的设定；一章都没打开过时列几章，点了就打开", async () => {
        const world = await setupWorld();
        const ids = await seed(world.other);
        const shown = show(world, "");
        await waitUntil("几章供选", () => shown.wrapper.find("[data-cheat-pick-chapter='1']").exists(), WAIT);
        await shown.wrapper.get("[data-cheat-pick-chapter='1']").trigger("click");
        expect(shown.calls.splice(0)).toEqual([["chapter", "1"]]);
        shown.activeDocument.value = chapterFile("2");
        await itemsAre(shown, ["星瑕拆开旧信", "两人在钟楼对峙", "星瑕花光了钱"]);
        expect(shown.wrapper.get("[data-plot-chapter-cheat]").attributes("data-cheat-chapter")).toBe("2");

        const duel = shown.row("两人在钟楼对峙");
        expect(duel.findAll("[data-cheat-person]").map((item) => item.attributes("data-cheat-person"))).toEqual([ids["tmp:jin"], ids["tmp:xia"]]);
        expect(duel.get("[data-cheat-mark]").text()).toBe("埋·饭卡");
        expect(shown.row("拆开旧信").get("[data-cheat-cause]").text()).toBe("← 第1章");
        expect(duel.find("[data-cheat-cause]").exists()).toBe(false);
        await waitUntil("会改的设定", () => shown.row("花光了钱").find("[data-cheat-patch]").exists(), WAIT);

        // 点开写清前因；点伏笔的小片到“伏笔”页。
        await shown.row("拆开旧信").get("[data-cheat-toggle]").trigger("click");
        expect(shown.row("拆开旧信").get("[data-cheat-detail]").text()).toContain("星瑾枯等多年");
        await shown.row("拆开旧信").get("[data-cheat-toggle]").trigger("click");
        await pickMenu(lineMenu(shown, "拆开旧信"), "在因果网中查看");
        expect(shown.calls).toEqual([["net", ids["tmp:b2"]]]);
        await shown.row("钟楼对峙").get("[data-cheat-mark]").trigger("click");
        expect(shown.wrapper.find("[data-cheat-pane='seeds']").exists()).toBe(true);
    });

    it("改这句：回车存、清空与 Esc 放弃；底栏给撤回，撤回以后写明撤销了什么", async () => {
        const world = await setupWorld();
        await seed(world.other);
        const shown = show(world, "2");
        const before = ["星瑕拆开旧信", "两人在钟楼对峙", "星瑕花光了钱"];
        await itemsAre(shown, before);
        const editing = async (): Promise<Shown["wrapper"]> => {
            await pickMenu(lineMenu(shown, "拆开旧信"), "改这句");
            await waitUntil("框开了", () => shown.wrapper.find("[data-cheat-edit-text]").exists());
            return shown.wrapper;
        };
        await (await editing()).get("[data-cheat-edit-text]").setValue("");
        await shown.wrapper.get("[data-cheat-edit-text]").trigger("keydown", {key: "Enter"});
        await itemsAre(shown, before);
        await (await editing()).get("[data-cheat-edit-text]").setValue("不要了");
        await shown.wrapper.get("[data-cheat-edit-text]").trigger("keydown", {key: "Escape"});
        await itemsAre(shown, before);
        expect(shown.wrapper.find("[data-cheat-undo]").exists()).toBe(false);

        await (await editing()).get("[data-cheat-edit-text]").setValue("星瑕烧掉旧信");
        await shown.wrapper.get("[data-cheat-edit-text]").trigger("keydown", {key: "Enter"});
        await waitUntil("能撤回", () => shown.wrapper.find("[data-cheat-undo]").exists(), WAIT);
        await itemsAre(shown, ["星瑕烧掉旧信", ...before.slice(1)]);
        await shown.wrapper.get("[data-cheat-undo]").trigger("click");
        await itemsAre(shown, before);
        await waitUntil("写明撤销了什么", () => shown.wrapper.find("[data-cheat-undo-notice]").exists() && shown.wrapper.get("[data-cheat-undo-notice]").text() === "已撤销：改这句", WAIT);
        // 前面没有能再退的了。
        expect(shown.wrapper.find("[data-cheat-undo]").exists()).toBe(false);
    });

    it("换次序、挪到下一章、移出本章：都能按 Ctrl+Z 撤回；收起会改回设定时先列出来", async () => {
        const world = await setupWorld();
        await seed(world.other);
        const shown = show(world, "2");
        const before = ["星瑕拆开旧信", "两人在钟楼对峙", "星瑕花光了钱"];
        await itemsAre(shown, before);
        const undo = async (): Promise<void> => {
            shown.wrapper.get("[data-plot-chapter-cheat]").element.dispatchEvent(new KeyboardEvent("keydown", {key: "z", ctrlKey: true, bubbles: true, cancelable: true}));
            await itemsAre(shown, before);
        };
        await shown.row("钟楼对峙").get("[data-cheat-toggle]").trigger("keydown", {key: "ArrowUp", altKey: true});
        await itemsAre(shown, ["两人在钟楼对峙", "星瑕拆开旧信", "星瑕花光了钱"]);
        await undo();

        await pickMenu(lineMenu(shown, "拆开旧信"), "挪到下一章");
        await itemsAre(shown, before.slice(1));
        shown.activeDocument.value = chapterFile("3");
        await itemsAre(shown, ["星瑕拆开旧信"]);
        shown.activeDocument.value = chapterFile("2");
        await undo();

        // 没有改设定的直接收起。
        await pickMenu(lineMenu(shown, "拆开旧信"), "移出本章");
        await itemsAre(shown, before.slice(1));
        await undo();
        // 改了设定的先列出来：先不收就什么都不变。
        await waitUntil("读到会改的设定", () => shown.row("花光了钱").find("[data-cheat-patch]").exists(), WAIT);
        await pickMenu(lineMenu(shown, "花光了钱"), "移出本章");
        await waitUntil("列出来", () => shown.wrapper.find("[data-cheat-aside-line]").exists());
        expect(shown.wrapper.get("[data-cheat-aside-line]").text()).toContain("星瑕的金钱");
        // 列在要移的那一条里面，不在纸的最底下。
        expect(shown.row("花光了钱").find("[data-cheat-aside]").exists()).toBe(true);
        await shown.wrapper.get("[data-cheat-aside-cancel]").trigger("click");
        await waitUntil("收起了核对", () => !shown.wrapper.find("[data-cheat-aside]").exists());
        await itemsAre(shown, before);
        await pickMenu(lineMenu(shown, "花光了钱"), "移出本章");
        await waitUntil("又列出来", () => shown.wrapper.find("[data-cheat-aside-confirm]").exists());
        await shown.wrapper.get("[data-cheat-aside-confirm]").trigger("click");
        await itemsAre(shown, before.slice(0, 2));
        await undo();
    });

    it("展开以后能归入这一章讲到的一场，也能移出来；写不成的提示在下一次写成以后就没了", async () => {
        const world = await setupWorld();
        await seed(world.other);
        await publish(world.other.canon, [
            {ref: {kind: "record", id: "tmp:scene"}, after: {id: "tmp:scene", kind: RECORD_IDS.beatScene, version: 1, data: {title: "钟楼"}}},
            // 不到两拍的一场会散掉，所以先有两拍。
            ...["钟声响了", "钟停了"].map((text, at) => ({ref: {kind: "change" as const, id: `tmp:s${String(at)}`}, after: drafts.change(`tmp:s${String(at)}`, {kind: "chapter", chapter: "2", key: 4 + at}, {text, marks: [{kind: MARK_IDS.inScene, version: 1, scene: "tmp:scene"}], told: [told("2", 4 + at)]})})),
        ]);
        /** 下一次写入被拒掉。 */
        let refuse = false;
        const reads = Object.assign(Object.create(world.reads) as typeof world.reads, {write: ((...given: Parameters<typeof world.reads.write>) => {
            if (!refuse) return world.reads.write(...given);
            refuse = false;
            return Promise.resolve({ok: false, failure: {code: "validation-failed", problems: [{code: "entry-missing", message: "x"}]}});
        }) as typeof world.reads.write});
        const shown = show({...world, reads}, "2");
        const all = ["星瑕拆开旧信", "两人在钟楼对峙", "星瑕花光了钱", "钟声响了", "钟停了"];
        await itemsAre(shown, all);
        const scene = (): string => shown.row("花光了钱").get("[data-cheat-act='scene']").text();
        await shown.row("花光了钱").get("[data-cheat-toggle]").trigger("click");
        await waitUntil("展开了", () => shown.row("花光了钱").find("[data-cheat-act='scene']").exists());
        expect(scene()).toBe("归入一场");

        // 这一次写不进去：别的改动照常之后，那句提示不再挂着。
        refuse = true;
        await pickMenu(shown.row("花光了钱").get("[data-cheat-act='scene']").element, "钟楼");
        const said = (): string => shown.wrapper.get("[data-cheat-undo-notice]").text();
        await waitUntil("写明原因", () => shown.wrapper.find("[data-cheat-undo-notice]").exists() && said() === "它提到的一个设定条目已经不在了", WAIT);

        await pickMenu(shown.row("花光了钱").get("[data-cheat-act='scene']").element, "钟楼");
        await waitUntil("归进去了", () => scene() === "场：钟楼" && said() === "已归入「钟楼」", WAIT);
        await itemsAre(shown, all);
        await pickMenu(shown.row("花光了钱").get("[data-cheat-act='scene']").element, "移出这一场");
        await waitUntil("移出来了", () => scene() === "归入一场" && said() === "已移出「钟楼」", WAIT);
    });

    it("设为重点：只有它加粗，再点取消回到按规则算的；设与取消都能撤回，移出本章再撤回时标志还在", async () => {
        const world = await setupWorld();
        await seed(world.other);
        const shown = show(world, "2");
        const before = ["星瑕拆开旧信", "两人在钟楼对峙", "星瑕花光了钱"];
        await itemsAre(shown, before);
        const hubs = (): string => shown.wrapper.findAll("[data-cheat-beat][data-hub]").map((item) => item.get("[data-cheat-toggle]").text()).join("、");
        const hubsAre = (expected: string) => waitUntil(`重点是“${expected}”`, () => hubs() === expected, WAIT);
        // 说完“已撤销”才算收回完：前一次没完时再按不算。
        const undo = async (what: string): Promise<void> => {
            shown.wrapper.get("[data-plot-chapter-cheat]").element.dispatchEvent(new KeyboardEvent("keydown", {key: "z", ctrlKey: true, bubbles: true, cancelable: true}));
            await waitUntil(`撤回了${what}`, () => shown.wrapper.find("[data-cheat-undo-notice]").exists() && shown.wrapper.get("[data-cheat-undo-notice]").text() === `已撤销：${what}`, WAIT);
        };
        await hubsAre("");
        await pickMenu(lineMenu(shown, "拆开旧信"), "设为重点");
        await hubsAre(before[0]!);
        await undo("设为重点");
        await hubsAre("");
        await pickMenu(lineMenu(shown, "拆开旧信"), "设为重点");
        await hubsAre(before[0]!);
        await pickMenu(lineMenu(shown, "拆开旧信"), "移出本章");
        await itemsAre(shown, before.slice(1));
        await hubsAre("");
        await undo("移出本章");
        await itemsAre(shown, before);
        await hubsAre(before[0]!);
        await pickMenu(lineMenu(shown, "拆开旧信"), "取消重点");
        await hubsAre("");
        await undo("取消重点");
        await hubsAre(before[0]!);
    });

    it("记一条：排在末尾；没存的字留在原来那一章；写不进去时原因写在旁边、字不丢", async () => {
        const world = await setupWorld();
        await seed(world.other);
        const shown = show(world, "2");
        await itemsAre(shown, ["星瑕拆开旧信", "两人在钟楼对峙", "星瑕花光了钱"]);
        const box = () => shown.wrapper.get("[data-cheat-add-text]");
        await box().setValue("钟停在十一点五十九分");
        await box().trigger("keydown", {key: "Enter"});
        await itemsAre(shown, ["星瑕拆开旧信", "两人在钟楼对峙", "星瑕花光了钱", "钟停在十一点五十九分"]);
        await waitUntil("框空了", () => (box().element as HTMLTextAreaElement).value === "");

        await box().setValue("只属于第 2 章的半句");
        shown.activeDocument.value = chapterFile("1");
        await itemsAre(shown, ["星瑾枯等多年"]);
        expect((box().element as HTMLTextAreaElement).value).toBe("");
        shown.activeDocument.value = chapterFile("2");
        await waitUntil("回到第 2 章", () => shown.items().length === 4, WAIT);
        expect((box().element as HTMLTextAreaElement).value).toBe("只属于第 2 章的半句");
    });
});

describe("节拍：哪条线", () => {
    it("只列正在看的那条线讲的，目录的数与它一样；看着回溯线时改字、记一条都落在回溯线上，主线不变", async () => {
        const world = await setupWorld();
        const ids = await seed(world.other);
        // 回溯线从第 2 章第一拍后面岔开；它在第 2 章讲的那一拍排在主线的几拍后面。
        const fork = await publish(world.other.canon, [
            {ref: {kind: "change", id: "tmp:fork"}, after: {...drafts.change("tmp:fork", {kind: "chapter", chapter: "2", key: 4}, {text: "星瑕倒回那个晚上", told: [], cast: present(ids["tmp:xia"]!)}), nature: "fork", fork: {line: "tmp:line", name: "重来的晚上", parent: "main", cut: ids["tmp:b2"]!, type: "rollback"}}},
        ]);
        const line = fork["tmp:line"]!;
        await publish(world.other.canon, [
            {ref: {kind: "change", id: "tmp:other"}, after: {...drafts.change("tmp:other", {kind: "chapter", chapter: "2", key: 5}, {text: "这一次先说了那几年的事", cast: present(ids["tmp:jin"]!), told: [told("2", 4)]}), line}},
        ]);
        const shown = show(world, "2");
        const main = ["星瑕拆开旧信", "两人在钟楼对峙", "星瑕花光了钱"];
        await itemsAre(shown, main);
        const digests = chapterDigestSource(shown.store, () => world.reads.line.value);
        const listed = (): readonly string[] => digests.digests().get("2")?.list?.map((beat) => beat.text) ?? [];
        expect(shown.wrapper.get("[data-cheat-count]").text()).toBe("3 条 · 正文里还没有");
        expect(listed()).toEqual(main);

        await waitUntil("有这条线", () => world.reads.lineOptions.value.some((option) => option.id === line), WAIT);
        world.reads.setLine(line);
        const branch = ["星瑕拆开旧信", "这一次先说了那几年的事"];
        await itemsAre(shown, branch);
        expect(listed()).toEqual(branch);
        await pickMenu(lineMenu(shown, "先说了"), "改这句");
        await waitUntil("框开了", () => shown.wrapper.find("[data-cheat-edit-text]").exists());
        await shown.wrapper.get("[data-cheat-edit-text]").setValue("这一次先道了歉");
        await shown.wrapper.get("[data-cheat-edit-text]").trigger("keydown", {key: "Enter"});
        await itemsAre(shown, [branch[0]!, "这一次先道了歉"]);
        await shown.wrapper.get("[data-cheat-add-text]").setValue("星瑾没有回房间");
        await shown.wrapper.get("[data-cheat-add-text]").trigger("keydown", {key: "Enter"});
        await itemsAre(shown, [branch[0]!, "这一次先道了歉", "星瑾没有回房间"]);
        const written = shown.store.snapshot.value!.changes.filter((change) => ["这一次先道了歉", "星瑾没有回房间"].includes(change.text));
        expect(written.map((change) => change.line)).toEqual([line, line]);

        world.reads.setLine("");
        await itemsAre(shown, main);
    });

    it("移出本章：它改了什么还没读到就等，读到了先列出来；读不出来就不收，写明原因", async () => {
        const world = await setupWorld();
        await seed(world.other);
        let release: () => void = () => undefined;
        let answer: "hold" | "fail" | "real" = "hold";
        const call: PlotAuthorClient["call"] = async (method, input) => {
            if (method === "chapterChanges" && answer === "fail") throw new Error("连不上");
            if (method === "chapterChanges" && answer === "hold") await new Promise<void>((resolve) => (release = resolve));
            return world.client.call(method, input);
        };
        const shown = show({...world, client: {...world.client, call}}, "2");
        const before = ["星瑕拆开旧信", "两人在钟楼对峙", "星瑕花光了钱"];
        await itemsAre(shown, before);
        await waitUntil("在读", () => release !== undefined);
        answer = "fail";
        await pickMenu(lineMenu(shown, "花光了钱"), "移出本章");
        await waitUntil("写明没收", () => shown.wrapper.find("[data-cheat-undo-notice]").exists() && shown.wrapper.get("[data-cheat-undo-notice]").text().startsWith("没读出它改了哪些设定"), WAIT);
        expect(shown.items()).toEqual(before);
        expect(shown.wrapper.find("[data-cheat-aside]").exists()).toBe(false);

        answer = "hold";
        await pickMenu(lineMenu(shown, "花光了钱"), "移出本章");
        await waitUntil("正在看", () => shown.wrapper.get("[data-cheat-undo-notice]").text() === "正在看它改了哪些设定", WAIT);
        expect(shown.items()).toEqual(before);
        answer = "real";
        release();
        await waitUntil("列出来", () => shown.wrapper.find("[data-cheat-aside-line]").exists(), WAIT);
        expect(shown.wrapper.get("[data-cheat-aside-line]").text()).toContain("星瑕的金钱");
        expect(shown.items()).toEqual(before);
    });
});

describe("更多：体检", () => {
    it("体检过期、有没处理的时按钮上有点，菜单里写明是哪样；没体检过不点，展开着时不点", async () => {
        const world = await setupWorld();
        await seed(world.other);
        const status = ref<"none" | "stale">("none");
        const check = (async (method: string) => (method === "status" ? {ok: true, value: {running: false, lastFailure: null}} : {ok: true, value: {status: status.value, record: null, findings: []}})) as unknown as NonNullable<PlotAuthorClient["check"]>;
        const shown = show({...world, client: {...world.client, check}}, "1");
        await itemsAre(shown, ["星瑾枯等多年"]);
        expect(shown.wrapper.find("[data-cheat-more-dot]").exists()).toBe(false);
        status.value = "stale";
        shown.activeDocument.value = chapterFile("2");
        await waitUntil("有点", () => shown.wrapper.find("[data-cheat-more-dot]").exists(), WAIT);
        expect(shown.wrapper.get("[data-cheat-more]").attributes("aria-label")).toBe("更多操作：体检过期了");
        shown.wrapper.get("[data-cheat-more]").element.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true, button: 0}));
        shown.wrapper.get("[data-cheat-more]").element.dispatchEvent(new MouseEvent("click", {bubbles: true}));
        const item = (): HTMLElement | undefined => [...document.querySelectorAll<HTMLElement>("[role='menuitem']")].find((entry) => entry.textContent?.includes("章节体检"));
        await waitUntil("菜单开了", () => item() !== undefined);
        expect(item()!.textContent).toContain("体检过期了");
        item()!.click();
        await waitUntil("展开了", () => shown.wrapper.find("[data-chapter-check]").exists());
        expect(shown.wrapper.find("[data-cheat-more-dot]").exists()).toBe(false);
    });
});

describe("粗纲", () => {
    it("没有条目的章先落粗纲页；写的字换章不串、换页不丢；认出写到的人，点了去看他", async () => {
        const world = await setupWorld();
        const ids = await seed(world.other);
        const shown = show(world, "3");
        const box = () => shown.wrapper.get("[data-cheat-draft-text]");
        const words = (): string => (box().element as HTMLTextAreaElement).value;
        await waitUntil("草稿能写了", () => shown.wrapper.find("[data-cheat-pane='draft'] [data-cheat-draft-text]").exists() && box().attributes("disabled") === undefined, WAIT);
        expect(shown.wrapper.get("[data-cheat-draft-state]").text()).toBe("这一章还是空白");
        await box().setValue("星瑕先上楼，\n饭卡掉在台阶上");
        expect(shown.wrapper.findAll("[data-cheat-draft-name]").map((item) => item.text())).toEqual(["星瑕", "饭卡"]);

        // 还没到自动存的时候就换章：停在粗纲页不变，字和选区留在第 3 章，第 2 章粗纲是空的。
        (box().element as HTMLTextAreaElement).setSelectionRange(2, 4);
        shown.activeDocument.value = chapterFile("2");
        await waitUntil("换到第 2 章且留在粗纲页", () => shown.wrapper.get("[data-plot-chapter-cheat]").attributes("data-cheat-chapter") === "2" && shown.wrapper.find("[data-cheat-pane='draft']").exists(), WAIT);
        await waitUntil("第 2 章草稿能写", () => box().attributes("disabled") === undefined, WAIT);
        expect(chapterDraftsOf(world.client).slot("3")?.caret).toEqual({start: 2, end: 4});
        expect(chapterDraftsOf(world.client).slot("2")?.caret).toBeNull();
        expect(words()).toBe("");
        const stored = await world.client.draft!("read", {chapter: "3"});
        expect(stored).toMatchObject({ok: true, value: {draft: {text: "星瑕先上楼，\n饭卡掉在台阶上"}}});
        shown.activeDocument.value = chapterFile("3");
        await waitUntil("第 3 章的字还在", () => shown.wrapper.get("[data-plot-chapter-cheat]").attributes("data-cheat-chapter") === "3" && words() !== "", WAIT);
        await waitUntil("写着存好了", () => shown.wrapper.get("[data-cheat-draft-state]").text() === "已自动保存", WAIT);
        // 切到节拍页再换章：第 2 章看到三条节拍。
        shown.activeDocument.value = chapterFile("2");
        await shown.go("beats");
        await itemsAre(shown, ["星瑕拆开旧信", "两人在钟楼对峙", "星瑕花光了钱"]);
        expect(shown.wrapper.get("[data-cheat-beats-sheet] [data-cheat-heading]").text()).toBe("节拍");
        expect(shown.wrapper.get("[data-cheat-beats-sheet] [data-cheat-sheet-count]").text()).toBe("3 条 · 已写 0");

        shown.activeDocument.value = chapterFile("3");
        await shown.go("draft");
        await waitUntil("又是第 3 章", () => shown.wrapper.find(`[data-cheat-draft-name="${ids["tmp:xia"]!}"]`).exists(), WAIT);
        await shown.wrapper.get(`[data-cheat-draft-name="${ids["tmp:xia"]!}"]`).trigger("click");
        await waitUntil("只看星瑕", () => shown.wrapper.findAll("[data-cheat-person-card]").map((item) => item.attributes("data-cheat-person-card")).join() === ids["tmp:xia"], WAIT);
    });

    it("停在哪一版的哪一页都打得开：旧版叠放的那两面、细纲页", async () => {
        const world = await setupWorld();
        await seed(world.other);
        const fromDraft = show(world, "2", undefined, null, null, () => undefined, {pane: "write", leaf: "draft"});
        await waitUntil("按旧存档落到粗纲页", () => fromDraft.wrapper.find("[data-cheat-pane='draft'] [data-cheat-draft-text]").exists(), WAIT);
        expect(fromDraft.wrapper.findAll("[data-cheat-tabs] [role='tab']").map((tab) => tab.text())).toEqual(["粗纲", "节拍", "细纲", "人物", "设定", "伏笔"]);

        cheatSessionOf(world.client).pane.value = null;
        const fromOutline = show(world, "2", undefined, null, null, () => undefined, {pane: "outline"});
        await waitUntil("停在细纲页", () => fromOutline.wrapper.find("[data-cheat-pane='outline'] [data-cheat-outline-beat]").exists(), WAIT);
    });

    it("别处也改了这份草稿：节拍页、别的页都看得见，写着两边各是什么，选了哪份就是哪份", async () => {
        const world = await setupWorld();
        await seed(world.other);
        const shown = show(world, "2");
        await itemsAre(shown, ["星瑕拆开旧信", "两人在钟楼对峙", "星瑕花光了钱"]);
        await shown.go("draft");
        const box = () => shown.wrapper.get("[data-cheat-draft-text]");
        await waitUntil("草稿能写了", () => shown.wrapper.find("[data-cheat-draft-text]").exists() && box().attributes("disabled") === undefined, WAIT);
        const elsewhere = await world.client.draft!("put", {chapter: "2", base: null, patch: {text: "星瑕先上楼", target: 3000}});
        expect(elsewhere.ok).toBe(true);
        await box().setValue("星瑾先上楼");
        await shown.go("beats");
        await waitUntil("列出两份", () => shown.wrapper.find("[data-cheat-draft-clash]").exists(), WAIT);
        const side = (name: "mine" | "theirs"): string => shown.wrapper.get(`[data-cheat-clash-side='${name}'] mark`).text();
        expect([side("mine"), side("theirs")]).toEqual(["瑾", "瑕"]);
        // 目标字数只有那边填了，不是要选的。
        expect(shown.wrapper.get("[data-cheat-draft-clash]").text()).not.toContain("3000");
        await shown.go("people");
        expect(shown.wrapper.find("[data-cheat-draft-clash]").exists()).toBe(true);
        await shown.wrapper.get("[data-cheat-keep='theirs']").trigger("click");
        await waitUntil("收起了", () => !shown.wrapper.find("[data-cheat-draft-clash]").exists());
        await shown.go("draft");
        expect((box().element as HTMLTextAreaElement).value).toBe("星瑕先上楼");
    });

    it("草稿单独摆：字、选区跟着走，两块看同一章；看原话选中那一句，点名字翻到那一页；冲突只在草稿那边选；收回后回到粗纲页", async () => {
        const world = await setupWorld();
        const ids = await seed(world.other);
        const beat = ids["tmp:b2"]!;
        expect((await world.client.draft!("put", {chapter: "2", base: null, patch: {text: "星瑕先上楼。旧信拆开了"}})).ok).toBe(true);
        await publish(world.other.canon, [{ref: {kind: "change", id: beat}, after: drafts.change(beat, {kind: "chapter", chapter: "2", key: 1}, {
            text: "星瑕拆开旧信", cast: present(ids["tmp:xia"]!), causedBy: [{change: ids["tmp:b1"]!}], told: [told("2", 1)], marks: [{kind: MARK_IDS.fromDraft, version: 1, chapter: "2", quote: "旧信拆开了"}],
        })}]);
        const place = ref<DraftPlace>({form: "stacked", mainDocked: true, dockable: true, arrange: (form) => void (place.value = {...place.value, form})});
        const shown = show(world, "2", place);
        const items = ["星瑕拆开旧信", "两人在钟楼对峙", "星瑕花光了钱"];
        await itemsAre(shown, items);
        const box = () => shown.wrapper.get("[data-cheat-draft-text]");
        const area = () => box().element as HTMLTextAreaElement;
        const ready = () => waitUntil("草稿能写了", () => shown.wrapper.find("[data-cheat-draft-text]").exists() && !area().disabled, WAIT);
        const selected = (): string => area().value.slice(area().selectionStart, area().selectionEnd);
        await shown.go("draft");
        await ready();
        await box().setValue("星瑕先上楼。旧信拆开了，她没念");
        area().setSelectionRange(2, 5);

        await pickMenu(shown.wrapper.get("[data-cheat-more]").element, "上下摆", "粗纲的摆法");
        await waitUntil("草稿单独一块", () => shown.wrapper.find("[data-plot-chapter-draft]").exists());
        expect(shown.wrapper.find("[data-cheat-away='draft']").exists()).toBe(true);
        expect(shown.wrapper.findAll("[data-cheat-draft-text]")).toHaveLength(1);
        expect(shown.wrapper.get("[data-plot-chapter-draft]").find("[data-cheat-draft-text]").exists()).toBe(true);
        expect([area().value, selected()]).toEqual(["星瑕先上楼。旧信拆开了，她没念", "先上楼"]);

        await shown.go("beats");
        expect(shown.items()).toEqual(items);
        const quote = async (): Promise<void> => {
            if (!shown.row("拆开旧信").find("[data-cheat-quote]").exists()) await shown.row("拆开旧信").get("[data-cheat-toggle]").trigger("click");
            await shown.row("拆开旧信").get("[data-cheat-quote]").trigger("click");
            await waitUntil("选中原话", () => selected() === "旧信拆开了");
        };
        await quote();
        // 挪开选区再点同一句，照样选中。
        area().setSelectionRange(0, 0);
        await quote();
        await shown.wrapper.get(`[data-cheat-draft-name="${ids["tmp:xia"]!}"]`).trigger("click");
        await waitUntil("本章剧情翻到人物", () => shown.wrapper.find("[data-cheat-pane='people']").exists());
        expect(shown.wrapper.find("[data-cheat-draft-text]").exists()).toBe(true);
        await shown.go("draft");

        shown.activeDocument.value = chapterFile("3");
        await waitUntil("都换到第 3 章", () => shown.wrapper.findAll("[data-cheat-chapter]").map((item) => item.attributes("data-cheat-chapter")).join() === "3,3", WAIT);
        await ready();
        expect(area().value).toBe("");
        await world.client.draft!("put", {chapter: "3", base: null, patch: {text: "那边写的"}});
        await box().setValue("这边写的");
        await waitUntil("列出两份", () => shown.wrapper.find("[data-cheat-draft-clash]").exists(), WAIT);
        expect(shown.wrapper.get("[data-plot-chapter-draft]").findAll("[data-cheat-draft-clash]")).toHaveLength(1);
        expect(shown.wrapper.findAll("[data-cheat-draft-clash]")).toHaveLength(1);
        await shown.wrapper.get("[data-cheat-keep='mine']").trigger("click");

        await shown.wrapper.get("[data-cheat-away='draft']").trigger("click");
        await waitUntil("收回去了", () => !shown.wrapper.find("[data-plot-chapter-draft]").exists());
        expect(area().value).toBe("这边写的");
    });

    it("作用、目标字数、不能说破的与读者惦记：没填的不出现；填了重开还在，写进写作指示的别的项原样", async () => {
        const world = await setupWorld();
        await seed(world.other);
        const none = await world.client.instructions!.get("2");
        if (!none.ok) throw new Error(JSON.stringify(none));
        await world.client.instructions!.put("2", {chapter: "2", version: "v1", tone: "冷"}, none.value.dataVersion);
        const shown = show(world, "2");
        await waitUntil("草稿读到了", () => shown.wrapper.find("[data-cheat-more]").exists() && shown.items().length === 3, WAIT);
        expect(shown.wrapper.find("[data-cheat-meta]").exists()).toBe(false);
        await pickMenu(shown.wrapper.get("[data-cheat-more]").element, "本章作用与字数");
        await waitUntil("能填了", () => shown.wrapper.find("[data-cheat-pick-role='climax']").exists(), WAIT);
        await shown.wrapper.get("[data-cheat-pick-role='climax']").trigger("click");
        await shown.wrapper.get("[data-cheat-pick-role='setup']").trigger("click");
        await shown.wrapper.get("[data-cheat-target-input]").setValue("0");
        expect(shown.wrapper.get("[data-cheat-target-input]").attributes("aria-invalid")).toBe("true");
        await shown.wrapper.get("[data-cheat-target-input]").setValue("2600");
        await shown.wrapper.get("[data-cheat-avoid-input]").setValue("他是谁");
        await shown.wrapper.get("[data-cheat-avoid-input]").trigger("keydown", {key: "Enter"});
        await waitUntil("加上了", () => shown.wrapper.find("[data-cheat-avoid]").exists(), WAIT);
        await shown.wrapper.get("[data-cheat-meta-edit]").trigger("click");
        expect(shown.wrapper.findAll("[data-cheat-role]").map((item) => item.text())).toEqual(["铺垫", "高潮"]);
        expect(shown.wrapper.get("[data-cheat-target]").text()).toBe("2600 字");

        await shown.go("seeds");
        await shown.wrapper.get("[data-cheat-wants-edit]").trigger("click");
        await shown.wrapper.get("[data-cheat-wants-text]").setValue("她认没认出来");
        await shown.wrapper.get("[data-cheat-wants-save]").trigger("click");
        await waitUntil("写上了", () => shown.wrapper.find("[data-cheat-wants]").exists(), WAIT);
        expect(await world.client.instructions!.get("2")).toMatchObject({ok: true, value: {snapshot: {tone: "冷", readerChange: "她认没认出来", avoid: ["他是谁"]}}});
        await waitUntil("作用与字数存下了", async () => {
            const read = await world.client.draft!("read", {chapter: "2"});
            return read.ok && read.value.draft.target === 2600 && read.value.draft.roles.join() === "setup,climax";
        }, WAIT);
    });
});

describe("人物与伏笔", () => {
    it("两个人在场也画关系图，称呼和关系写在线上；误信的点开写他以为的那句；时刻写明到这一章开头", async () => {
        const world = await setupWorld();
        const seeded = await seed(world.other);
        const [jin, xia] = [seeded["tmp:jin"]!, seeded["tmp:xia"]!];
        await publish(world.other.canon, [{ref: {kind: "change", id: "tmp:rel"}, after: drafts.change("tmp:rel", {kind: "chapter", chapter: "1", key: 5}, {text: "旧日", patches: [{op: "listAdd", at: {entry: jin, path: "rel.关系"}, value: {id: xia, 关系: "兄妹", 称呼: "哥哥"}}], told: [told("1", 5)]})}]);
        const shown = show(world, "2");
        await itemsAre(shown, ["星瑕拆开旧信", "两人在钟楼对峙", "星瑕花光了钱"]);
        await shown.go("people");
        await waitUntil("两个人的关系", () => shown.wrapper.find("[data-relation]").exists(), WAIT);
        expect(shown.wrapper.findAll("[data-relation-person]").map((item) => item.attributes("data-relation-person")).sort()).toEqual([jin, xia].sort());
        expect(shown.wrapper.get(`[data-relation-label="${jin}>${xia}"]`).text()).toContain("哥哥");
        expect(shown.wrapper.get("[data-cheat-knowing-when]").text()).toBe("到这一章开头");
        const secret = seeded["tmp:secret"]!;
        await shown.wrapper.get(`[data-cheat-secret="${secret}"]`).trigger("click");
        expect(shown.wrapper.get("[data-cheat-belief]").text()).toBe("星瑾误以为：“他只是不想回家”");
        expect(shown.wrapper.get(`[data-cheat-person-card="${jin}"] [data-cheat-misbelief]`).text()).toContain("他只是不想回家");
        await pickMenu(shown.wrapper.get("[data-cheat-actor-menu]").element, "星瑕");
        await waitUntil("只剩星瑕", () => shown.wrapper.findAll("[data-cheat-person-card]").map((item) => item.attributes("data-cheat-person-card")).join() === xia, WAIT);
        await pickMenu(shown.wrapper.get("[data-cheat-more]").element, "谁知道什么", "去别处看");
        expect(shown.calls).toEqual([["secrets"]]);
    });

    it("人物页换章：还没读到时上一章的留着、点不了，读到了整份换成这一章的；回到读过的一章马上就是它的", async () => {
        const world = await setupWorld();
        const seeded = await seed(world.other);
        const [jin, xia] = [seeded["tmp:jin"]!, seeded["tmp:xia"]!];
        let release: (() => void) | null = null;
        const call: PlotAuthorClient["call"] = async (method, input) => {
            if (method === "secrets" && JSON.stringify(input).includes('"chapter":"1"')) await new Promise<void>((resolve) => (release = resolve));
            return world.client.call(method, input);
        };
        const shown = show({...world, client: {...world.client, call}}, "2");
        await itemsAre(shown, ["星瑕拆开旧信", "两人在钟楼对峙", "星瑕花光了钱"]);
        const cards = (): string => shown.wrapper.findAll("[data-cheat-person-card]").map((item) => item.attributes("data-cheat-person-card")).sort().join();
        const both = [jin, xia].sort().join();
        await shown.go("people");
        await waitUntil("第 2 章两个人", () => cards() === both, WAIT);
        const inert = (): boolean => shown.wrapper.get("[data-cheat-people]").element.closest("[inert]") !== null;
        expect(inert()).toBe(false);

        shown.activeDocument.value = chapterFile("1");
        await waitUntil("在读第 1 章", () => release !== null, WAIT);
        expect([cards(), inert()]).toEqual([both, true]);
        // 等得久了不留着上一章的：换成占位，不写成第 1 章的人。
        await waitUntil("换成占位", () => shown.wrapper.find("[data-cheat-people] [aria-busy='true']").exists(), WAIT);
        expect(cards()).toBe("");
        release!();
        await waitUntil("第 1 章只有星瑾", () => cards() === jin, WAIT);
        expect(inert()).toBe(false);

        shown.activeDocument.value = chapterFile("2");
        await waitUntil("换回第 2 章", () => shown.wrapper.get("[data-plot-chapter-cheat]").attributes("data-cheat-chapter") === "2");
        expect([cards(), inert()]).toEqual([both, false]);
    });

    it("“本章有 N 条”回到条目，他的亮着、别的变淡；点别处或换章恢复；不在这一章的人没有这一行", async () => {
        const world = await setupWorld();
        const seeded = await seed(world.other);
        const [jin, xia] = [seeded["tmp:jin"]!, seeded["tmp:xia"]!];
        const shown = show(world, "2");
        await itemsAre(shown, ["星瑕拆开旧信", "两人在钟楼对峙", "星瑕花光了钱"]);
        const spots = (): (string | undefined)[] => shown.wrapper.findAll("[data-cheat-beat]").map((item) => item.attributes("data-cheat-spot"));
        const follow = async (): Promise<void> => {
            await shown.go("people");
            await waitUntil("星瑾的卡", () => shown.wrapper.find(`[data-cheat-person-card="${jin}"] [data-cheat-his-items]`).exists(), WAIT);
            await shown.wrapper.get(`[data-cheat-person-card="${jin}"] [data-cheat-his-items]`).trigger("click");
            await waitUntil("亮着一条", () => spots().join() === "dim,lit,dim");
        };
        await follow();
        // 点亮着的那条是在用它；点别的地方才恢复。
        shown.row("钟楼对峙").element.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true}));
        expect(spots()).toEqual(["dim", "lit", "dim"]);
        document.body.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true}));
        await waitUntil("都恢复", () => spots().every((spot) => spot === undefined));
        await follow();
        shown.activeDocument.value = chapterFile("1");
        await itemsAre(shown, ["星瑾枯等多年"]);
        expect(spots()).toEqual([undefined]);

        await shown.go("people");
        await waitUntil("读出人物", () => shown.wrapper.find("[data-cheat-actor-menu]").exists(), WAIT);
        await pickMenu(shown.wrapper.get("[data-cheat-actor-menu]").element, "星瑕");
        await waitUntil("只看星瑕", () => shown.wrapper.find(`[data-cheat-person-card="${xia}"]`).exists(), WAIT);
        expect(shown.wrapper.find("[data-cheat-his-items]").exists()).toBe(false);
    });

    it("没有人在场：不画图、知情表和人物卡，列人名，点了打开设定", async () => {
        const world = await setupWorld();
        const seeded = await seed(world.other);
        const shown = show(world, "3");
        await waitUntil("读出来", () => shown.wrapper.find("[data-cheat-more]").exists(), WAIT);
        await shown.go("people");
        await waitUntil("列出人名", () => shown.wrapper.find("[data-cheat-main-person]").exists(), WAIT);
        for (const gone of ["[data-cheat-relations]", "[data-cheat-matrix]", "[data-cheat-person-card]"]) expect(shown.wrapper.find(gone).exists()).toBe(false);
        await shown.wrapper.get(`[data-cheat-main-person="${seeded["tmp:jin"]!}"]`).trigger("click");
        expect(shown.calls).toEqual([["entry", seeded["tmp:jin"]]]);
    });

    it("伏笔页：这一章埋的写到哪一步，到期没定的列着候选；没停在这一页时页签旁有点", async () => {
        const world = await setupWorld();
        const seeded = await seed(world.other);
        const shown = show(world, "2");
        await waitUntil("页签旁的点", () => shown.wrapper.find("[data-tab-value='seeds'] [data-cheat-dot]").exists(), WAIT);
        await shown.go("seeds");
        expect(shown.wrapper.find("[data-cheat-dot]").exists()).toBe(false);
        expect(shown.wrapper.get(`[data-cheat-seed="${seeded["tmp:card"]!}"]`).text()).toContain("计划埋下");
        const due = shown.wrapper.get(`[data-cheat-decision="${seeded["tmp:d1"]!}"]`).text();
        expect(due).toContain("要不要当场揭穿");
        expect(due).toContain("先留悬念");
        await shown.wrapper.get(`[data-cheat-seed="${seeded["tmp:card"]!}"] button`).trigger("click");
        await pickMenu(shown.wrapper.get("[data-cheat-more]").element, "并排看编排", "去别处看");
        expect(shown.calls).toEqual([["ledger"], ["split", "2"]]);
    });
});

describe("发给写手的内容与体检", () => {
    it("细纲页上看得见发给写手的内容：收着就露出开头，点开是整份、复制的逐字一样；开着时剧情改了只标出来，收着时自己重拼；没有正文的一章体检写明原因", async () => {
        const {reads, client, other} = await setupWorld();
        const seeded = await publish(other.canon, [
            {ref: {kind: "entry", id: "tmp:jin"}, after: person("tmp:jin", "星瑾")},
            {ref: {kind: "entry", id: "tmp:xia"}, after: person("tmp:xia", "星瑕")},
            {ref: {kind: "entry", id: "tmp:secret1"}, after: drafts.point("tmp:secret1", "星瑕入狱真相", "tmp:xia", {保密: "secret"})},
            {
                ref: {kind: "change", id: "tmp:ch1"},
                after: drafts.change("tmp:ch1", {kind: "chapter", chapter: "1", key: 1}, {
                    text: "星瑾在家中枯等多年",
                    booked: false,
                    cast: [{who: "tmp:jin", role: "present"}, {who: "tmp:xia", role: "present"}],
                    patches: [{op: "listAdd", at: {entry: "tmp:jin", path: "know.知情"}, value: {id: "tmp:secret1", 程度: "suspects"}}],
                    told: [{source: "outline", chapter: "1", order: 1, anchor: "枯等"}],
                }),
            },
        ]);
        expect(seeded["tmp:ch1"]).toBeTruthy();
        const store = createPlotBeatsSharedStore(reads, client);
        cleanups.push(() => store.dispose());
        const wrapper = mount(ChapterCheatView, {
            props: {reads, client, beatsStore: store, activeDocument: ref("project://manuscripts.binder/00001-雨夜初遇.md"), onOpenCausalNet: () => undefined, onOpenArrange: () => undefined, onOpenArrangeSplit: () => undefined, onOpenLedger: () => undefined, onOpenDecisions: () => undefined, onOpenModels: () => undefined},
            global: {provide: provideText(port)},
            attachTo: document.body,
        });
        cleanups.push(() => wrapper.unmount());
        await waitUntil("读出来", () => wrapper.find("[data-cheat-more]").exists(), {timeoutMs: 12_000});
        expect(wrapper.find("[data-chapter-brief]").exists()).toBe(false);
        await wrapper.get("[data-cheat-tabs] [data-tab-value='outline']").trigger("click");
        await waitUntil("细纲卡下面有它", () => wrapper.find("[data-cheat-pane='outline'] [data-chapter-brief]").exists(), {timeoutMs: 12_000});
        expect(wrapper.get("[data-cheat-outline-sheet]").element.compareDocumentPosition(wrapper.get("[data-chapter-brief]").element)).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
        const state = (): string | undefined => wrapper.get("[data-chapter-brief]").attributes("data-brief-state");
        await waitUntil("简报拼好", () => state() === "ready", {timeoutMs: 12_000});
        const made = await client.brief!({chapter: "1", targetWords: 3000});
        if (!made.ok) throw new Error(made.failure.code);
        /** 画出来的每一行连起来，和拼好的那份比；标题前的井号与空行不画。 */
        const shownText = (): string => wrapper.findAll("[data-brief-text] p").map((line) => line.element.textContent).join("\n");
        const whole = made.value.text.split("\n").filter((line) => line.trim() !== "").map((line) => line.replace(/^#{1,6} /u, "")).join("\n");
        expect(whole).toContain("星瑕入狱真相");
        // 日常收起态为 0px 极简一行入口，不干扰细纲清读（不渲染全文预览块）。
        expect(wrapper.find("[data-brief-text]").exists()).toBe(false);
        const toggle = () => wrapper.get("[data-brief-toggle]");
        expect([toggle().attributes("aria-expanded"), wrapper.find("[data-brief-adjust]").exists()]).toEqual(["false", false]);

        const copied: string[] = [];
        const before = Object.getOwnPropertyDescriptor(navigator, "clipboard");
        Object.defineProperty(navigator, "clipboard", {configurable: true, value: {writeText: async (value: string) => void copied.push(value)}});
        cleanups.push(() => {
            if (before === undefined) Reflect.deleteProperty(navigator, "clipboard");
            else Object.defineProperty(navigator, "clipboard", before);
        });
        await toggle().trigger("click");
        expect(toggle().attributes("aria-expanded")).toBe("true");
        await waitUntil("简报抽屉展开", () => wrapper.find("[data-brief-drawer] [data-brief-text]").exists(), {timeoutMs: 12_000});
        // M5：触发按钮的 aria-controls 精确指向抽屉内面板的 DOM id。
        expect(toggle().attributes("aria-controls")).toBe(wrapper.get("[data-brief-drawer] [data-chapter-brief]").attributes("id"));
        expect(shownText()).toBe(whole);
        await wrapper.get("[data-brief-drawer] [data-brief-copy]").trigger("click");
        await waitUntil("复制了", () => wrapper.get("[data-brief-drawer] [data-brief-copy]").attributes("data-copied") === "copied");
        expect(copied).toEqual([made.value.text]);

        await wrapper.get("[data-cheat-tabs] [data-tab-value='people']").trigger("click");
        await wrapper.get("[data-cheat-tabs] [data-tab-value='outline']").trigger("click");
        await toggle().trigger("click");
        await waitUntil("再打开仍读得到", () => wrapper.find("[data-brief-drawer] [data-brief-text]").exists(), {timeoutMs: 12_000});
        expect(shownText()).toBe(whole);

        await publish(other.canon, [{ref: {kind: "entry", id: "tmp:new"}, after: drafts.person("tmp:new", "老周")}]);
        await waitUntil("剧情改过", () => state() === "outdated", {timeoutMs: 12_000});
        expect(shownText()).toBe(whole);
        expect(wrapper.find("[data-brief-drawer] [data-brief-outdated]").exists()).toBe(true);
        // M5：过期态抽屉内仅渲染 1 个 [data-brief-generate] 按钮，不重复渲染底栏按钮。
        expect(wrapper.findAll("[data-brief-drawer] [data-brief-generate]")).toHaveLength(1);
        // M5：中文输入法组字中按 Esc 与已 defaultPrevented 的 Esc 不误关抽屉；普通 Esc 正常关闭。
        document.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", isComposing: true, bubbles: true, cancelable: true}));
        await wrapper.vm.$nextTick();
        expect(wrapper.find("[data-brief-drawer]").exists()).toBe(true);
        const handledEsc = new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true});
        handledEsc.preventDefault();
        document.dispatchEvent(handledEsc);
        await wrapper.vm.$nextTick();
        expect(wrapper.find("[data-brief-drawer]").exists()).toBe(true);
        document.dispatchEvent(new KeyboardEvent("keydown", {key: "Escape", bubbles: true, cancelable: true}));
        await waitUntil("收起来就拼成最新的", () => state() === "ready", {timeoutMs: 12_000});
        expect(wrapper.find("[data-brief-drawer]").exists()).toBe(false);

        await pickMenu(wrapper.get("[data-cheat-more]").element, "章节体检");
        await waitUntil("体检出现", () => wrapper.find("[data-chapter-check]").exists());
        const check = wrapper.get("[data-chapter-check]");
        await waitUntil("读到还没体检", () => check.attributes("data-check-phase") === "none", {timeoutMs: 12_000});
        await wrapper.get("[data-check-run]").trigger("click");
        // 场地里第 1 章没有正文：服务拒绝，不调模型。
        await waitUntil("写明原因", () => check.attributes("data-check-failure") === "chapter-empty", {timeoutMs: 12_000});
        expect(wrapper.get("[data-chapter-check] [data-loop-status]").text()).toBe("这一章还没有正文，写完再体检");
    });
});

describe("页签图标与宽度响应", () => {
    it("5 页与 6 页带各自 Lucide 图标：宽时图标与文字全显，窄时整体藏字只显图标并带滞回与可访问标签", async () => {
        const observers: {readonly callback: ResizeObserverCallback; readonly targets: Set<Element>}[] = [];
        const previousObserver = Object.getOwnPropertyDescriptor(globalThis, "ResizeObserver");
        class ManualResizeObserver implements ResizeObserver {
            private readonly entry: {readonly callback: ResizeObserverCallback; readonly targets: Set<Element>};
            constructor(callback: ResizeObserverCallback) {
                this.entry = {callback, targets: new Set()};
                observers.push(this.entry);
            }
            observe(target: Element): void {
                this.entry.targets.add(target);
            }
            unobserve(target: Element): void {
                this.entry.targets.delete(target);
            }
            disconnect(): void {
                this.entry.targets.clear();
            }
        }
        Object.defineProperty(globalThis, "ResizeObserver", {configurable: true, writable: true, value: ManualResizeObserver});
        cleanups.push(() => {
            if (previousObserver === undefined) Reflect.deleteProperty(globalThis, "ResizeObserver");
            else Object.defineProperty(globalThis, "ResizeObserver", previousObserver);
        });

        const world = await setupWorld();
        await seed(world.other);
        const shown = show(world, "2");
        await waitUntil("页签画出来", () => shown.wrapper.findAll("[data-cheat-tabs] [role='tab']").length === 6, WAIT);

        const tabs = shown.wrapper.get("[data-cheat-tabs]");
        const header = tabs.element.closest("header")!;
        const more = header.querySelector<HTMLElement>(".ccv-more")!;
        const iconOf = (pane: string): string | undefined => [...(tabs.get(`[data-tab-value="${pane}"] .ccv-tab__icon`).element.classList)].find((name) => name.startsWith("i-lucide-"));
        expect(["draft", "beats", "outline", "people", "canon", "seeds"].map(iconOf)).toEqual([
            "i-lucide-pen-line",
            "i-lucide-list-checks",
            "i-lucide-list-tree",
            "i-lucide-users",
            "i-lucide-book-open",
            "i-lucide-flag",
        ]);
        expect(tabs.attributes("data-tab-mode")).toBe("full");
        expect(tabs.findAll(".ccv-tab__label")).toHaveLength(6);

        let headWidth = 460;
        const fullWidth = 300;
        let iconWidth = 150;
        const endWidth = 84;
        Object.defineProperty(header, "clientWidth", {configurable: true, get: () => headWidth});
        Object.defineProperty(more, "offsetWidth", {configurable: true, get: () => endWidth});
        Object.defineProperty(tabs.element, "scrollWidth", {
            configurable: true,
            get: () => (tabs.element.getAttribute("data-tab-mode") === "icon" ? iconWidth : fullWidth),
        });
        const fireResize = async (): Promise<void> => {
            for (const item of observers) {
                if (item.targets.has(header)) item.callback([], {} as ResizeObserver);
            }
            await Promise.resolve();
            await shown.wrapper.vm.$nextTick();
            await shown.wrapper.vm.$nextTick();
        };

        // 宽度充足（available = 460 - 84 - 24 = 352 >= 300 + 10）：图文全显。
        await fireResize();
        expect(tabs.attributes("data-tab-mode")).toBe("full");
        expect(tabs.findAll(".ccv-tab__label")).toHaveLength(6);
        expect(tabs.find("[data-cheat-tab-picker]").exists()).toBe(false);

        // 缩窄到图文放不下（available = 380 - 84 - 24 = 272 < 308），纯图标宽 150：整体统一隐藏文字只显图标，不收下拉，且微点不挂原生 title 防双提示。
        expect(tabs.get('[data-tab-value="seeds"] [data-cheat-dot]').attributes("title")).toBeTruthy();
        headWidth = 380;
        await fireResize();
        expect(tabs.attributes("data-tab-mode")).toBe("icon");
        expect(tabs.findAll(".ccv-tab__label")).toHaveLength(0);
        expect(tabs.findAll("[role='tab']")).toHaveLength(6);
        expect(tabs.find("[data-cheat-tab-picker]").exists()).toBe(false);
        expect(tabs.get('[data-tab-value="draft"]').attributes("aria-label")).toBe("粗纲");
        expect(tabs.get('[data-tab-value="canon"]').attributes("aria-label")).toBe("设定");
        expect(tabs.get('[data-tab-value="seeds"]').attributes("aria-label")).toContain("伏笔");
        expect(tabs.get('[data-tab-value="seeds"] [data-cheat-dot]').attributes("title")).toBeUndefined();

        // 滞回区间内（available = 420 - 84 - 24 = 312，位于 308..325 之间）：保持纯图标态不抖动。
        headWidth = 420;
        await fireResize();
        expect(tabs.attributes("data-tab-mode")).toBe("icon");

        // 放宽超过滞回（available = 440 - 84 - 24 = 332 >= 300 + 8 + 18）：统一恢复图文态，微点恢复原生 title。
        headWidth = 440;
        await fireResize();
        expect(tabs.attributes("data-tab-mode")).toBe("full");
        expect(tabs.findAll(".ccv-tab__label")).toHaveLength(6);
        expect(tabs.get('[data-tab-value="draft"]').attributes("aria-label")).toBeUndefined();
        expect(tabs.get('[data-tab-value="seeds"] [data-cheat-dot]').attributes("title")).toBeTruthy();

        // 最窄 240px 下纯图标收紧为 124（available = 240 - 84 - 24 = 132 >= 124 + 2）：仍保持纯图标平铺，不进下拉。
        iconWidth = 124;
        headWidth = 240;
        await fireResize();
        expect(tabs.attributes("data-tab-mode")).toBe("icon");
        expect(tabs.find("[data-cheat-tab-picker]").exists()).toBe(false);
    });

    it("6 页↔7 页、稿子 1→12 位数变化、中英文切换与跨断点从 picker 恢复 icon 态", async () => {
        const observers: {readonly callback: ResizeObserverCallback; readonly targets: Set<Element>}[] = [];
        const previousObserver = Object.getOwnPropertyDescriptor(globalThis, "ResizeObserver");
        class ManualResizeObserver implements ResizeObserver {
            private readonly entry: {readonly callback: ResizeObserverCallback; readonly targets: Set<Element>};
            constructor(callback: ResizeObserverCallback) {
                this.entry = {callback, targets: new Set()};
                observers.push(this.entry);
            }
            observe(target: Element): void {
                this.entry.targets.add(target);
            }
            unobserve(target: Element): void {
                this.entry.targets.delete(target);
            }
            disconnect(): void {
                this.entry.targets.clear();
            }
        }
        Object.defineProperty(globalThis, "ResizeObserver", {configurable: true, writable: true, value: ManualResizeObserver});
        cleanups.push(() => {
            if (previousObserver === undefined) Reflect.deleteProperty(globalThis, "ResizeObserver");
            else Object.defineProperty(globalThis, "ResizeObserver", previousObserver);
        });

        const engine = createHostTextEngine({locale: "zh-CN", strict: true});
        engine.register("nbook.canon", canonCatalogs.catalogs, canonCatalogs.source);
        engine.register("nbook.plot", plotCatalogs.catalogs, plotCatalogs.source);
        engine.register(PROSE_SAMPLE_NS, PROSE_SAMPLE_WORDS, "zh-CN");

        const none = createProseSample("none");
        const many = createProseSample("many");
        cleanups.push(none.dispose, many.dispose);
        const versionCount = shallowRef(0);
        const baseVersions = many.draft.versions.value!;
        const versions = computed(() => Array.from({length: versionCount.value}, (_, index) => {
            const template = baseVersions[index % baseVersions.length]!;
            return {...template, run: `run-${String(index + 1)}`, version: index + 1};
        }));
        const draftRef = computed(() => (versionCount.value === 0 ? none.draft : {...many.draft, state: none.draft.state, versions}));
        const writing: ChapterWriting = {
            enabled: shallowRef(true),
            open: () => draftRef,
            addressOf: async (chapter) => chapterFile(chapter),
            show: async () => true,
            openSettings: () => undefined,
        };

        const world = await setupWorld();
        await seed(world.other);
        const store = createPlotBeatsSharedStore(world.reads, world.client);
        cleanups.push(() => store.dispose());
        const activeDocument = ref(chapterFile("2"));
        const wrapper = mount(ChapterCheatView, {
            props: {
                reads: world.reads,
                client: world.client,
                beatsStore: store,
                activeDocument,
                writing,
                onOpenCausalNet: () => undefined,
                onOpenArrange: () => undefined,
                onOpenArrangeSplit: () => undefined,
                onOpenLedger: () => undefined,
                onOpenDecisions: () => undefined,
                onOpenModels: () => undefined,
            },
            global: {provide: provideText(engine.port)},
            attachTo: document.body,
        });
        cleanups.push(() => wrapper.unmount());
        await waitUntil("6 页画出来", () => wrapper.findAll("[data-cheat-tabs] [role='tab']").length === 6, WAIT);

        const tabs = wrapper.get("[data-cheat-tabs]");
        const header = tabs.element.closest("header")!;
        const more = header.querySelector<HTMLElement>(".ccv-more")!;

        let headWidth = 440;
        let endWidth = 80;
        const measuredWidth = (): number => {
            const mode = tabs.element.getAttribute("data-tab-mode");
            const count = versionCount.value;
            const en = engine.port.locale.value === "en-US";
            if (mode === "icon") {
                const digitsExtra = count >= 10 ? 5 : 0;
                if (headWidth <= 296) return count > 0 ? 129 + digitsExtra : 108;
                if (headWidth <= 344) return count > 0 ? 182 + digitsExtra : 148;
                return count > 0 ? 236 + digitsExtra : 190;
            }
            const base = en ? 372 : 304;
            if (count === 0) return base;
            return base + (en ? 88 : 65) + (count >= 10 ? 7 : 0);
        };
        Object.defineProperty(header, "clientWidth", {configurable: true, get: () => headWidth});
        Object.defineProperty(more, "offsetWidth", {configurable: true, get: () => endWidth});
        Object.defineProperty(tabs.element, "scrollWidth", {configurable: true, get: measuredWidth});
        const fireResize = async (): Promise<void> => {
            for (const item of observers) {
                if (item.targets.has(header)) item.callback([], {} as ResizeObserver);
            }
            await Promise.resolve();
            await wrapper.vm.$nextTick();
            await wrapper.vm.$nextTick();
        };

        // 1. 440px 中文 6 页（available = 336 >= 304 + 8）：图文全显。
        await fireResize();
        expect(tabs.attributes("data-tab-mode")).toBe("full");

        // 2. 切英文文案变长（372 + 8 = 380 > 336）：watch 清缓存并自动切为纯图标态，aria-label 同步变英文。
        engine.setLocale("en-US");
        await waitUntil("切英文后自动转纯图标", () => tabs.attributes("data-tab-mode") === "icon");
        expect(tabs.get('[data-tab-value="draft"]').attributes("aria-label")).toBe("Draft");
        expect(tabs.get('[data-tab-value="canon"]').attributes("aria-label")).toBe("Canon");

        // 切回中文：恢复图文全显。
        engine.setLocale("zh-CN");
        await waitUntil("切回中文恢复图文", () => tabs.attributes("data-tab-mode") === "full");

        // 3. 从 6 页增为 7 页（稿子 1 版）：图文宽涨至 369 > 336，自动切为纯图标态并保留数字 1。
        versionCount.value = 1;
        await waitUntil("增为 7 页并切纯图标", () => tabs.findAll("[role='tab']").length === 7 && tabs.attributes("data-tab-mode") === "icon");
        expect(tabs.get('[data-tab-value="prose"]').attributes("aria-label")).toContain("稿子 1");

        // 4. 稿子数 1 -> 12：清缓存重测，在 240px 极窄档（available = 136 >= 134 + 2）仍保持纯图标平铺，不退 picker。
        headWidth = 240;
        versionCount.value = 12;
        await waitUntil("稿子 12 在 240px 保持纯图标", () => tabs.get('[data-tab-value="prose"]').attributes("aria-label")?.includes("稿子 12") === true && tabs.attributes("data-tab-mode") === "icon");
        await fireResize();
        expect(tabs.attributes("data-tab-mode")).toBe("icon");
        expect(tabs.find("[data-cheat-tab-picker]").exists()).toBe(false);

        // 5. 宽档进 picker（360px 宽档 icon 需 236px，右端增宽使 available = 188 < 238）后缩到 240px 极窄档（available = 136 >= 129 + 2）：
        //    按档位分档缓存不会拿旧宽档 236px 困死，能自动恢复 icon 态。
        versionCount.value = 2;
        await waitUntil("稿子切回 2 版", () => tabs.get('[data-tab-value="prose"]').attributes("aria-label")?.includes("稿子 2") === true);
        headWidth = 360;
        endWidth = 148;
        await fireResize();
        await waitUntil("宽档空间不足退入 picker", () => tabs.attributes("data-tab-mode") === "picker");
        expect(tabs.find("[data-cheat-tab-picker]").exists()).toBe(true);

        headWidth = 240;
        endWidth = 80;
        await fireResize();
        await waitUntil("缩至 240px 极窄档恢复 icon 态", () => tabs.attributes("data-tab-mode") === "icon");
        expect(tabs.find("[data-cheat-tab-picker]").exists()).toBe(false);
    });

    it("385px 默认宽栏同帧连续触发 ResizeObserver 时不误把旧 full 宽度写进 icon 缓存而锁死 picker", async () => {
        const observers: {readonly callback: ResizeObserverCallback; readonly targets: Set<Element>}[] = [];
        const previousObserver = Object.getOwnPropertyDescriptor(globalThis, "ResizeObserver");
        class ManualResizeObserver implements ResizeObserver {
            private readonly entry: {readonly callback: ResizeObserverCallback; readonly targets: Set<Element>};
            constructor(callback: ResizeObserverCallback) {
                this.entry = {callback, targets: new Set()};
                observers.push(this.entry);
            }
            observe(target: Element): void {
                this.entry.targets.add(target);
            }
            unobserve(target: Element): void {
                this.entry.targets.delete(target);
            }
            disconnect(): void {
                this.entry.targets.clear();
            }
        }
        Object.defineProperty(globalThis, "ResizeObserver", {configurable: true, writable: true, value: ManualResizeObserver});
        cleanups.push(() => {
            if (previousObserver === undefined) Reflect.deleteProperty(globalThis, "ResizeObserver");
            else Object.defineProperty(globalThis, "ResizeObserver", previousObserver);
        });

        const world = await setupWorld();
        await seed(world.other);
        const shown = show(world, "2");
        await waitUntil("页签画出来", () => shown.wrapper.findAll("[data-cheat-tabs] [role='tab']").length === 6, WAIT);

        const tabs = shown.wrapper.get("[data-cheat-tabs]");
        const header = tabs.element.closest("header")!;
        const more = header.querySelector<HTMLElement>(".ccv-more")!;
        // 复现 385px 宽栏（available = 385 - 80 - 24 = 281）：full 宽 299 放不下，icon 宽 190 绰绰有余。
        Object.defineProperty(header, "clientWidth", {configurable: true, get: () => 385});
        Object.defineProperty(more, "offsetWidth", {configurable: true, get: () => 80});
        Object.defineProperty(tabs.element, "scrollWidth", {
            configurable: true,
            get: () => (tabs.element.getAttribute("data-tab-mode") === "icon" ? 190 : 299),
        });

        // 模拟 ResizeObserver 与 attachHeadObserver 在 DOM flush 之前连续同步触发两次 measureTabs()。
        const targetObservers = observers.filter((item) => item.targets.has(header));
        expect(targetObservers.length).toBeGreaterThan(0);
        for (const item of targetObservers) {
            item.callback([], {} as ResizeObserver);
            item.callback([], {} as ResizeObserver);
        }
        await Promise.resolve();
        await shown.wrapper.vm.$nextTick();
        await shown.wrapper.vm.$nextTick();

        expect(tabs.attributes("data-tab-mode")).toBe("icon");
        expect(tabs.attributes("data-icon-tier")).toBe("wide");
        expect(tabs.find("[data-cheat-tab-picker]").exists()).toBe(false);
        expect(tabs.findAll("[role='tab']")).toHaveLength(6);
    });
});

describe("节拍：等高与单行标签收起", () => {
    it("0/1/多标签条目结构一致；单行标签按容器实测宽溢位收进 +N，Tooltip 完整列出收起标签且拉宽缩窄、动态变更与卸载清理均正确", async () => {
        const observers: {readonly callback: ResizeObserverCallback; readonly targets: Set<Element>; disconnected: number}[] = [];
        const previousObserver = Object.getOwnPropertyDescriptor(globalThis, "ResizeObserver");
        class ManualResizeObserver {
            private readonly entry: {readonly callback: ResizeObserverCallback; readonly targets: Set<Element>; disconnected: number};
            constructor(callback: ResizeObserverCallback) {
                this.entry = {callback, targets: new Set(), disconnected: 0};
                observers.push(this.entry);
            }
            observe(target: Element): void {
                this.entry.targets.add(target);
            }
            unobserve(target: Element): void {
                this.entry.targets.delete(target);
            }
            disconnect(): void {
                this.entry.disconnected += 1;
                this.entry.targets.clear();
            }
        }
        Object.defineProperty(globalThis, "ResizeObserver", {configurable: true, writable: true, value: ManualResizeObserver});
        const originalClientWidth = Object.getOwnPropertyDescriptor(HTMLElement.prototype, "clientWidth");
        const originalGetRect = HTMLElement.prototype.getBoundingClientRect;
        let stripAvailable = 360;
        let zeroMeasure = false;
        Object.defineProperty(HTMLElement.prototype, "clientWidth", {
            configurable: true,
            get(this: HTMLElement) {
                if (this.hasAttribute("data-cheat-strip")) return stripAvailable;
                return originalClientWidth?.get ? originalClientWidth.get.call(this) : 0;
            },
        });
        HTMLElement.prototype.getBoundingClientRect = function (this: HTMLElement): DOMRect {
            if (this.hasAttribute("data-measure-chip")) {
                if (zeroMeasure) return new DOMRect(0, 0, 0, 20);
                const label = this.textContent?.trim() ?? "";
                const width = label.length > 5 ? 92 : 60;
                return new DOMRect(0, 0, width, 20);
            }
            if (this.hasAttribute("data-measure-overflow")) {
                if (zeroMeasure) return new DOMRect(0, 0, 0, 20);
                const width = this.getAttribute("data-measure-overflow") === "2" ? 32 : 26;
                return new DOMRect(0, 0, width, 20);
            }
            return originalGetRect.call(this);
        };
        cleanups.push(() => {
            if (previousObserver === undefined) Reflect.deleteProperty(globalThis, "ResizeObserver");
            else Object.defineProperty(globalThis, "ResizeObserver", previousObserver);
            if (originalClientWidth === undefined) Reflect.deleteProperty(HTMLElement.prototype, "clientWidth");
            else Object.defineProperty(HTMLElement.prototype, "clientWidth", originalClientWidth);
            HTMLElement.prototype.getBoundingClientRect = originalGetRect;
        });

        const engine = createHostTextEngine({locale: "zh-CN", strict: true});
        engine.register("nbook.canon", canonCatalogs.catalogs, canonCatalogs.source);
        engine.register("nbook.plot", plotCatalogs.catalogs, plotCatalogs.source);

        const world = await setupWorld();
        const ids = await seed(world.other);
        // 第 2 章同时具备：0 标签条、1 标签条、多标签条（5 个标签：2 人 + 伏笔 + 秘密 + 前因）
        const added = await publish(world.other.canon, [
            {ref: {kind: "change", id: "tmp:plain"}, after: drafts.change("tmp:plain", {kind: "chapter", chapter: "2", key: 4}, {text: "清晨醒来无事发生", told: [told("2", 4)]})},
            {ref: {kind: "change", id: "tmp:rich"}, after: drafts.change("tmp:rich", {kind: "chapter", chapter: "2", key: 5}, {
                text: "钟楼真相大白",
                cast: present(ids["tmp:jin"]!, ids["tmp:xia"]!),
                causedBy: [{change: ids["tmp:b1"]!}],
                marks: [{kind: MARK_IDS.presentLearns, version: 1, point: ids["tmp:secret"]!}],
                told: [{...told("2", 5), marks: [{kind: MARK_IDS.node, version: 1, foreshadow: ids["tmp:card"]!, role: "echo"}]}],
            })},
        ]);

        const store = createPlotBeatsSharedStore(world.reads, world.client);
        cleanups.push(() => store.dispose());
        const activeDocument = ref(chapterFile("2"));
        const wrapper = mount(ChapterCheatView, {
            props: {
                reads: world.reads,
                client: world.client,
                beatsStore: store,
                activeDocument,
                onOpenCausalNet: () => undefined,
                onOpenArrange: () => undefined,
                onOpenArrangeSplit: () => undefined,
                onOpenLedger: () => undefined,
                onOpenDecisions: () => undefined,
                onOpenModels: () => undefined,
            },
            global: {provide: provideText(engine.port)},
            attachTo: document.body,
        });
        cleanups.push(() => wrapper.unmount());
        const rowOf = (phrase: string) => wrapper.findAll("[data-cheat-beat]").find((item) => item.get("[data-cheat-toggle]").text().includes(phrase))!;
        await waitUntil("第 2 章节拍画出来", () => wrapper.findAll("[data-cheat-beat]").length === 5, WAIT);

        const plainRow = rowOf("清晨醒来无事发生");
        const richRow = rowOf("钟楼真相大白");
        // 0 标签与多标签条目均使用统一的 .cir-main 骨架；0 标签不渲染空标签行，点主体区照常展开。
        expect(plainRow.find(".cir-main").exists()).toBe(true);
        expect(plainRow.attributes("data-has-strip")).toBeUndefined();
        expect(plainRow.find("[data-cheat-strip]").exists()).toBe(false);
        expect(richRow.find(".cir-main").exists()).toBe(true);
        expect(richRow.attributes("data-has-strip")).toBe("");
        await plainRow.get(".cir-main").trigger("click");
        expect(plainRow.attributes("data-expanded")).toBe("");
        await plainRow.get(".cir-main").trigger("click");

        const richStrip = richRow.get("[data-cheat-strip]").element;
        const richObserver = observers.find((item) => item.targets.has(richStrip))!;
        expect(richObserver).toBeDefined();
        const resizeStrip = async (nextWidth: number): Promise<void> => {
            stripAvailable = nextWidth;
            for (const item of observers) {
                if (item.targets.has(richStrip)) item.callback([], {} as ResizeObserver);
            }
            await Promise.resolve();
            await wrapper.vm.$nextTick();
            await wrapper.vm.$nextTick();
        };

        // 5 个标签宽：星瑾(60)、星瑕(60)、提·饭卡(60)、星瑕入狱真相(92)、← 第1章(60)，gap=5，+N=26
        // 宽栏 500px：5 枚总宽 352 <= 500 -> 全显示，无 +N。
        await resizeStrip(500);
        expect(richRow.get("[data-cheat-strip]").attributes("data-visible-chips")).toBe("5");
        expect(richRow.find("[data-cheat-strip-overflow]").exists()).toBe(false);

        // 常规栏 240px（扣除 padding 后 ~220px，happy-dom getComputedStyle padding=0 -> 240px）：
        // k=3: 60+60+60 + 15 + 26 = 221 <= 240；k=4: 272 + 20 + 26 = 318 > 240 -> 显示前 3 枚 + +2。
        await resizeStrip(240);
        expect(richRow.get("[data-cheat-strip]").attributes("data-visible-chips")).toBe("3");
        expect(richRow.get("[data-cheat-strip]").attributes("data-hidden-chips")).toBe("2");
        const overflowBtn = richRow.get("[data-cheat-strip-overflow]");
        expect(overflowBtn.text()).toBe("+2");
        expect(overflowBtn.element.tagName).toBe("BUTTON");
        expect(overflowBtn.attributes("aria-label")).toContain("星瑕入狱真相");
        expect(overflowBtn.attributes("aria-label")).toContain("← 第1章");

        // 点击 +N 按钮（@click.stop）不触发展开该条节拍。
        await overflowBtn.trigger("click");
        expect(richRow.attributes("data-expanded")).toBeUndefined();

        // 键盘聚焦 +N 触发 nb-ui Tooltip：浮层完整列出被收起的标签文字。
        (overflowBtn.element as HTMLButtonElement).focus();
        await overflowBtn.trigger("focus");
        await waitUntil("Tooltip 显示完整收起标签", () => document.body.querySelector("[data-cheat-strip-overflow-tip]") !== null);
        const tipText = document.body.querySelector("[data-cheat-strip-overflow-tip]")!.textContent ?? "";
        expect(tipText).toContain("星瑕入狱真相");
        expect(tipText).toContain("← 第1章");

        // 切语言导致伏笔芯片文案变长（“提·饭卡” → “Echo · 饭卡”，宽 60 → 92）：自动触发重算，240px 下由 3 枚收为 2 枚 + +3。
        engine.setLocale("en-US");
        await waitUntil("切英文文案变宽后自动重算收起枚数", () => richRow.get("[data-cheat-strip]").attributes("data-visible-chips") === "2");
        expect(richRow.get("[data-cheat-strip-overflow]").text()).toBe("+3");
        engine.setLocale("zh-CN");
        await waitUntil("切回中文恢复显示 3 枚", () => richRow.get("[data-cheat-strip]").attributes("data-visible-chips") === "3");

        // 已有 0 标签条目动态新增 3 枚标签（0 → N）：在 150px 窄栏下自动长出标签行并重算收起为 1 枚 + +2。
        stripAvailable = 150;
        const plainId = added["tmp:plain"]!;
        await publish(world.other.canon, [{
            ref: {kind: "change", id: plainId},
            after: drafts.change(plainId, {kind: "chapter", chapter: "2", key: 4}, {
                text: "清晨醒来无事发生",
                cast: present(ids["tmp:jin"]!, ids["tmp:xia"]!),
                causedBy: [{change: ids["tmp:b1"]!}],
                told: [told("2", 4)],
            }),
        }]);
        await waitUntil("0 标签条目动态增标签后自动重算", () => plainRow.find("[data-cheat-strip]").exists() && plainRow.get("[data-cheat-strip]").attributes("data-visible-chips") === "1", WAIT);
        expect(plainRow.get("[data-cheat-strip-overflow]").text()).toBe("+2");

        // 窄栏 150px：k=2 -> 60+60+10+26 = 156 > 150，k=1 -> 60+5+26 = 91 <= 150 -> 显示 1 枚 + +4。
        await resizeStrip(150);
        expect(richRow.get("[data-cheat-strip]").attributes("data-visible-chips")).toBe("1");
        expect(richRow.get("[data-cheat-strip]").attributes("data-hidden-chips")).toBe("4");
        expect(richRow.get("[data-cheat-strip-overflow]").text()).toBe("+4");

        // 测量宽全为 0 时回退全显，避免无布局环境误收起。
        zeroMeasure = true;
        await resizeStrip(150);
        expect(richRow.get("[data-cheat-strip]").attributes("data-visible-chips")).toBe("5");
        expect(richRow.find("[data-cheat-strip-overflow]").exists()).toBe(false);
        zeroMeasure = false;

        // 再次拉宽到 500px：实时恢复全部 5 枚、+N 消失。
        await resizeStrip(500);
        expect(richRow.get("[data-cheat-strip]").attributes("data-visible-chips")).toBe("5");
        expect(richRow.find("[data-cheat-strip-overflow]").exists()).toBe(false);

        // 组件卸载时调用 ResizeObserver.disconnect()，不泄漏观察器。
        const disconnectsBefore = richObserver.disconnected;
        wrapper.unmount();
        expect(richObserver.disconnected).toBeGreaterThan(disconnectsBefore);
    });
});
