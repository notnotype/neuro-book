/**
 * 粗纲拆成节拍的窗口这一头（docs/specs/plot/split.md 输出 1、5、8 到 11）：真实的世界服务、撤销栈、粗纲存储与面板，工作流那头用
 * `web/testing/split-flows.ts` 的替身。拆与核对本身在 `core/split/`、运行在 `backend/split.test.ts`。
 */

import {describe, expect, it} from "vitest";
import {nextTick, shallowRef} from "vue";

import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import type {SplitBeat} from "../../shared/split";
import {beat, splitStandIn} from "../testing/split-flows";
import type {SplitStandIn} from "../testing/split-flows";
import {chapterFile, chapterPlotVenue, cleanups, itemsAre, seed, setupWorld, show, WAIT} from "../testing/chapter-plot";
import type {Shown} from "../testing/chapter-plot";
import type {PlotAuthorClient} from "../author";
import {chapterDraftsOf} from "./chapter-draft-store";
import {createChapterSplits, provideChapterSplits, STOP_GUARD_MS, TAKE_OVER_MS} from "./chapter-split";
import type {ChapterSplits} from "./chapter-split";
import type {PlotBeatsSharedStore} from "./shared-store";

chapterPlotVenue();

const DRAFT = "星瑕把钱都给了星瑾。她转身走了";
const CHAPTER = "3";

/** 一个窗口：面板、粗纲、拆分。`stand` 可以两个窗口共用一份。 */
async function open(options: {readonly chapter?: string; readonly draft?: string; readonly stand?: SplitStandIn} = {}) {
    const world = await setupWorld();
    const ids = await seed(world.other);
    const stand = options.stand ?? splitStandIn();
    const clock = new ManualClock();
    let blocked: string | null = null;
    let splits!: ChapterSplits;
    const client: PlotAuthorClient = {...world.client, split: stand.split};
    const chapter = options.chapter ?? CHAPTER;
    const make = (store: PlotBeatsSharedStore, mine: PlotAuthorClient): ChapterSplits => {
        const made = createChapterSplits({project: "P", window: crypto.randomUUID(), client: mine, flows: stand.flows, drafts: chapterDraftsOf(mine), store, blocked: () => blocked, text: (key) => key, report: () => undefined, clock});
        cleanups.push(() => made.dispose());
        provideChapterSplits(mine, made);
        return made;
    };
    const drafts = chapterDraftsOf(client);
    await drafts.open(chapter);
    if (options.draft !== "") drafts.edit(chapter, {text: options.draft ?? DRAFT});
    await drafts.flush(chapter);
    const shown = show({reads: world.reads, client}, chapter, undefined, null, (store) => (splits = make(store, client)));
    await waitUntil("面板读到了", () => shown.wrapper.find("[data-cheat-dock]").exists(), WAIT);
    if (shown.wrapper.find('[data-cheat-turn="draft"]').exists()) await shown.wrapper.get('[data-cheat-turn="draft"]').trigger("click");
    const step = (id: string) => shown.wrapper.find(`[data-cheat-split="${id}"]`);
    const click = async (selector: string): Promise<void> => {
        await waitUntil(`有 ${selector}`, () => shown.wrapper.find(selector).exists(), WAIT);
        await shown.wrapper.get(selector).trigger("click");
    };
    const dockSays = (words: string) => waitUntil(`底栏说“${words}”`, () => shown.wrapper.get("[data-cheat-dock]").text().includes(words), WAIT);
    return {world, ids, stand, clock, client, drafts, shown, splits: () => splits, make, step, click, dockSays, block: (reason: string | null) => (blocked = reason)};
}

const pay = (ids: Readonly<Record<string, string>>): SplitBeat[] => [
    beat("星瑕把钱都给了星瑾。", "星瑕把钱都给了星瑾", {cast: [{who: ids["tmp:xia"]!, role: "present"}], patches: [{op: "set", at: {entry: ids["tmp:xia"]!, path: "panel.金钱"}, value: 0}]}),
    beat("她转身走了", "星瑕转身走了", {causes: [{nth: 0}]}),
];
const said = (shown: Shown): string => shown.wrapper.get("[data-cheat-split-done]").text();

describe("拆出节拍", () => {
    it("写着进度；拆完翻到节拍，说多了几条、几条会改设定；单独去掉一处以后仍是一步撤回，粗纲一字不动", async () => {
        const {shown, stand, ids, click, dockSays, drafts, step} = await open();
        await click('[data-cheat-split="split"]');
        await dockSays("正在拆");
        await waitUntil("开始了", () => stand.started.length === 1);
        expect(stand.started[0]).toMatchObject({chapter: CHAPTER, line: "main", text: DRAFT, passed: []});
        stand.writes('{"from":[1,1],"text":"星瑕把钱都给了星瑾"}\n{"from":[2');
        await dockSays("已拆出 1 条");
        stand.ready(pay(ids));
        await itemsAre(shown, ["星瑕把钱都给了星瑾", "星瑕转身走了"]);
        await waitUntil("说拆了几条", () => shown.wrapper.find("[data-cheat-split-done]").exists());
        expect(said(shown)).toBe("拆出 2 条，其中 1 条会改设定");
        await waitUntil("运行收掉了", () => stand.finished.length === 1);

        await click("[data-cheat-split-done]");
        await waitUntil("清单里有设定变化", () => shown.wrapper.find("[data-cheat-split-setting]").exists(), WAIT);
        expect(shown.wrapper.get("[data-cheat-split-setting]").text()).toContain("40 → 0");
        await click("[data-cheat-split-drop]");
        await waitUntil("不再说会改设定", () => said(shown) === "拆出 2 条", WAIT);
        expect(shown.wrapper.find("[data-cheat-split-setting]").exists()).toBe(false);

        await click("[data-cheat-split-undo]");
        await waitUntil("一步全撤回", () => shown.items().length === 0, WAIT);
        expect(drafts.slot(CHAPTER)!.draft.text).toBe(DRAFT);
        await click('[data-cheat-turn="draft"]');
        // “已撤销”那句留着，按钮不能被它挡掉。
        expect(shown.wrapper.find("[data-cheat-undo-notice]").exists()).toBe(true);
        await waitUntil("又能拆", () => step("split").exists(), WAIT);

        // 重做：去掉的那处照样不写回来。
        await shown.store.redo("chapter-cheat");
        await waitUntil("两条都回来", () => shown.store.beatState()!.tellings.filter((telling) => telling.chapterId === CHAPTER).length === 2, WAIT);
        expect(shown.store.snapshot.value!.changes.filter((change) => change.text === "星瑕把钱都给了星瑾").at(-1)!.patches).toEqual([]);
    });

    it("那一句没人理过一会儿自己收起；没拆出东西的几句记下来，下次不送", async () => {
        const {shown, stand, click, drafts, step} = await open({draft: "星瑕走了。这里要虐一点"});
        await click('[data-cheat-split="split"]');
        await waitUntil("开始了", () => stand.started.length === 1);
        stand.ready([beat("星瑕走了。", "星瑕走了")], {passed: ["这里要虐一点"]});
        await itemsAre(shown, ["星瑕走了"]);
        await waitUntil("记下来", () => drafts.slot(CHAPTER)!.draft.passed?.length === 1);
        await shown.wrapper.get('[data-cheat-turn="draft"]').trigger("click");
        await waitUntil("已经对上", () => step("outline").exists() || shown.wrapper.find("[data-cheat-split-done]").exists());
        expect(step("split").exists()).toBe(false);
    });

    it("Ctrl+回车就拆；双击的第二下、刚点下去那一会儿都停不掉它", async () => {
        const {shown, stand, clock, click, step} = await open();
        await shown.wrapper.get("[data-cheat-draft-text]").trigger("keydown", {key: "Enter", ctrlKey: true});
        await waitUntil("开始了", () => stand.started.length === 1);
        await click('[data-cheat-split="stop"]');
        expect(stand.state()).toBe("running");
        clock.advance(STOP_GUARD_MS);
        step("stop").element.dispatchEvent(new MouseEvent("click", {bubbles: true, detail: 2}));
        await Promise.resolve();
        expect(stand.state()).toBe("running");
        await click('[data-cheat-split="stop"]');
        await waitUntil("停下了", () => stand.state() === "abandoned");
        expect(shown.wrapper.get("[data-cheat-draft-state]").text()).toContain("停下了，什么都没改");
        expect(shown.store.beatState()!.tellings.filter((telling) => telling.chapterId === CHAPTER)).toEqual([]);
        await waitUntil("又能拆", () => step("split").exists());
    });
});

describe("拆到一半", () => {
    it("换了章、关了面板也写回原来那一章，别的章不动", async () => {
        const {shown, stand, ids, click} = await open();
        await click('[data-cheat-split="split"]');
        await waitUntil("开始了", () => stand.started.length === 1);
        shown.activeDocument.value = chapterFile("1");
        await itemsAre(shown, ["星瑾枯等多年"]);
        shown.wrapper.unmount();
        stand.ready(pay(ids));
        const chapterOf = (chapter: string): string[] => {
            const state = shown.store.beatState()!;
            return state.tellings.filter((telling) => telling.chapterId === chapter).map((telling) => state.beats.find((item) => item.id === telling.beatId)!.text);
        };
        await waitUntil("写进第 3 章", () => chapterOf("3").length === 2, WAIT);
        expect(chapterOf("1")).toEqual(["星瑾枯等多年"]);
    });

    it("作者又改了粗纲：改过的那句不写，纸不翻走，接着还能更新", async () => {
        const {shown, stand, ids, click, drafts, step} = await open();
        await click('[data-cheat-split="split"]');
        await waitUntil("开始了", () => stand.started.length === 1);
        const now = "星瑕把钱都给了星瑾。她留了下来";
        await shown.wrapper.get("[data-cheat-draft-text]").setValue(now);
        stand.ready(pay(ids));
        await waitUntil("写进一条", () => shown.store.beatState()!.tellings.filter((telling) => telling.chapterId === CHAPTER).length === 1, WAIT);
        expect(shown.wrapper.find("[data-cheat-draft-text]").exists()).toBe(true);
        expect(drafts.slot(CHAPTER)!.draft.text).toBe(now);
        await waitUntil("说完那一句以后能更新", () => shown.wrapper.find("[data-cheat-split-done]").exists());
        await click("[data-cheat-split-undo]");
        await waitUntil("撤回以后能重新拆", () => step("split").exists(), WAIT);
    });

    it("写不进去时留着，再写一次不再问模型", async () => {
        const {shown, stand, ids, click, dockSays, block} = await open();
        await click('[data-cheat-split="split"]');
        await waitUntil("开始了", () => stand.started.length === 1);
        block("只读着");
        stand.ready(pay(ids));
        await dockSays("没写进节拍：只读着");
        block(null);
        await click('[data-cheat-split="write"]');
        await itemsAre(shown, ["星瑕把钱都给了星瑾", "星瑕转身走了"]);
        expect(stand.started).toHaveLength(1);
    });

    it("开拆的窗口不在了：打开这一章的窗口过一会儿接手，只写一份", async () => {
        const {shown, stand, ids, click, splits, make, clock, world, client} = await open();
        await click('[data-cheat-split="split"]');
        await waitUntil("开始了", () => stand.started.length === 1);
        // 刷新：原来那份连同内存里的都没了，新的一份从清单认出它。
        splits().dispose();
        const fresh: PlotAuthorClient = {...world.client, split: client.split!};
        const next = make(shown.store, fresh);
        cleanups.push(next.show(shallowRef(CHAPTER)));
        stand.ready(pay(ids));
        await nextTick();
        clock.advance(TAKE_OVER_MS - 1);
        await Promise.resolve();
        expect(shown.store.beatState()!.tellings.filter((telling) => telling.chapterId === CHAPTER)).toEqual([]);
        clock.advance(1);
        await waitUntil("接手写了", () => shown.store.beatState()!.tellings.filter((telling) => telling.chapterId === CHAPTER).length === 2, WAIT);
        await waitUntil("收掉了", () => stand.finished.length === 1);
    });
});

it("另一个窗口也开着这一章：看得到在拆；开拆的那边写完，它跟着收起，不停在“正在拆”，也不写第二份", async () => {
    const {shown, stand, ids, click, make, clock, world, client} = await open();
    const second = make(shown.store, {...world.client, split: client.split!});
    cleanups.push(second.show(shallowRef(CHAPTER)));
    await click('[data-cheat-split="split"]');
    await waitUntil("那边也在拆", () => second.state(CHAPTER).kind === "running");
    stand.ready(pay(ids));
    await waitUntil("开拆的那边写完、收掉了", () => stand.finished.length === 1, WAIT);
    await nextTick();
    expect(second.state(CHAPTER).kind).toBe("idle");
    clock.advance(TAKE_OVER_MS);
    await itemsAre(shown, ["星瑕把钱都给了星瑾", "星瑕转身走了"]);
    expect(second.state(CHAPTER).kind).toBe("idle");
});

describe("没拆成", () => {
    it.each([
        ["model-network", "没连上模型"],
        ["model-quota", "额度用完了"],
        ["split-unreadable", "认不出来"],
        ["split-empty", "没拆出节拍"],
        ["谁也没见过的码", "没拆成"],
    ])("%s 有自己的说法，能重试；接着写就收起", async (code, words) => {
        const {shown, stand, click, dockSays} = await open();
        await click('[data-cheat-split="split"]');
        await waitUntil("开始了", () => stand.started.length === 1);
        stand.fails(code);
        await dockSays(words);
        await click('[data-cheat-split="split"]');
        await waitUntil("又开始了", () => stand.started.length === 2);
        stand.fails(code);
        await dockSays(words);
        await shown.wrapper.get("[data-cheat-draft-text]").setValue(`${DRAFT}。`);
        await waitUntil("那句收起", () => !shown.wrapper.get("[data-cheat-dock]").text().includes(words));
    });

    it("没接模型：说一声，按钮去设置", async () => {
        const {shown, stand, click, dockSays} = await open();
        stand.unconfigured = true;
        await click('[data-cheat-split="split"]');
        await dockSays("还没有接上模型");
        await click('[data-cheat-split="models"]');
        expect(shown.calls).toContainEqual(["models"]);
    });

    it("只回了一半：先问，用了才写；要重新拆时那一半不写", async () => {
        const {shown, stand, ids, click, dockSays} = await open();
        await click('[data-cheat-split="split"]');
        await waitUntil("开始了", () => stand.started.length === 1);
        stand.ready(pay(ids).slice(0, 1), {half: true});
        await dockSays("只拆回一半，认得出 1 条");
        expect(shown.store.beatState()!.tellings.filter((telling) => telling.chapterId === CHAPTER)).toEqual([]);
        await click("[data-cheat-split-again]");
        await waitUntil("又开始了", () => stand.started.length === 2);
        stand.ready(pay(ids).slice(0, 1), {half: true});
        await click('[data-cheat-split="half"]');
        await itemsAre(shown, ["星瑕把钱都给了星瑾"]);
    });
});

it("粗纲里去掉的话：节拍先留着、问一句，不问模型；说留着以后不再问", async () => {
    const {shown, stand, ids, click, step} = await open();
    await click('[data-cheat-split="split"]');
    await waitUntil("开始了", () => stand.started.length === 1);
    stand.ready(pay(ids));
    await itemsAre(shown, ["星瑕把钱都给了星瑾", "星瑕转身走了"]);
    await shown.wrapper.get('[data-cheat-turn="draft"]').trigger("click");
    await waitUntil("回到粗纲", () => shown.wrapper.find("[data-cheat-draft-text]").exists());
    await shown.wrapper.get("[data-cheat-draft-text]").setValue("星瑕把钱都给了星瑾。");
    await waitUntil("只剩这一问也能点", () => step("split").exists());
    // 正写着时不问，点了才问。
    expect(shown.wrapper.find("[data-cheat-split-gone]").exists()).toBe(false);
    await click('[data-cheat-split="split"]');
    await waitUntil("问留不留", () => shown.wrapper.find("[data-cheat-split-gone]").exists());
    expect(shown.wrapper.get("[data-cheat-split-gone] ul").text()).toBe("星瑕转身走了");
    await click("[data-cheat-split-keep]");
    await waitUntil("不再问", () => !shown.wrapper.find("[data-cheat-split-gone]").exists(), WAIT);
    expect(shown.store.beatState()!.tellings.filter((telling) => telling.chapterId === CHAPTER)).toHaveLength(2);
    expect([stand.started.length, step("split").exists()]).toEqual([1, false]);
});
