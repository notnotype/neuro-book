/**
 * 粗纲拆成节拍的窗口这一头（docs/specs/plot/split.md 输出 1、5、8 到 11）：真实的世界服务、撤销栈、粗纲存储与面板，工作流那头用
 * `web/testing/split-flows.ts` 的替身。拆与核对本身在 `core/split/`、运行在 `backend/split.test.ts`。
 */

import {describe, expect, it} from "vitest";
import {computed, nextTick, ref, shallowRef} from "vue";

import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import type {ChapterDraft, ChapterMatching} from "nbook/plugins/inline-ai/shared/contracts";

import type {SplitBeat} from "../../shared/split";
import {beat, splitStandIn} from "../testing/split-flows";
import type {SplitStandIn} from "../testing/split-flows";
import {chapterFile, chapterPlotVenue, cleanups, itemsAre, seed, setupWorld, show, WAIT} from "../testing/chapter-plot";
import type {Shown} from "../testing/chapter-plot";
import {composeMoveItemToChapter} from "../../core/beats/chapter-items";
import type {PlotAuthorClient} from "../author";
import {cheatSessionOf} from "./chapter-cheat-session";
import {chapterDraftsOf} from "./chapter-draft-store";
import {createChapterSplits, provideChapterSplits, STOP_GUARD_MS, TAKE_OVER_MS} from "./chapter-split";
import type {ChapterSplits} from "./chapter-split";
import type {ChapterWriting} from "./chapter-write";
import type {PlotBeatsSharedStore} from "./shared-store";

chapterPlotVenue();

const DRAFT = "星瑕把钱都给了星瑾。她转身走了";
const CHAPTER = "3";

/** 一个窗口：面板、粗纲、拆分。`stand` 可以两个窗口共用一份。 */
async function open(options: {readonly chapter?: string; readonly draft?: string; readonly stand?: SplitStandIn; readonly writing?: ChapterWriting | null} = {}) {
    const world = await setupWorld();
    const ids = await seed(world.other);
    const stand = options.stand ?? splitStandIn();
    const clock = new ManualClock();
    let blocked: string | null = null;
    let splits!: ChapterSplits;
    const client: PlotAuthorClient = {...world.client, split: stand.split};
    const chapter = options.chapter ?? CHAPTER;
    const make = (store: PlotBeatsSharedStore, mine: PlotAuthorClient): ChapterSplits => {
        const made = createChapterSplits({project: "P", window: crypto.randomUUID(), client: mine, flows: stand.flows, drafts: chapterDraftsOf(mine), session: cheatSessionOf(mine), store, nameOf: (id) => `第 ${id} 章`, blocked: () => blocked, text: (key) => key, report: () => undefined, clock});
        cleanups.push(() => made.dispose());
        provideChapterSplits(mine, made);
        return made;
    };
    const drafts = chapterDraftsOf(client);
    await drafts.open(chapter);
    if (options.draft !== "") drafts.edit(chapter, {text: options.draft ?? DRAFT});
    await drafts.flush(chapter);
    const shown = show({reads: world.reads, client}, chapter, undefined, null, options.writing ?? null, (store) => (splits = make(store, client)));
    await waitUntil("面板读到了", () => shown.wrapper.find("[data-cheat-dock]").exists(), WAIT);
    if (shown.wrapper.find('[data-cheat-pane="draft"]').exists() === false) await shown.go("draft");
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
/** 当前停在哪一页。 */
const paneOf = (shown: Shown): string | undefined => shown.wrapper.find("[data-cheat-pane]").attributes("data-cheat-pane");
const lines = (shown: Shown): string[] => shown.wrapper.findAll("[data-cheat-split-line]").map((line) => line.text());
const told = (shown: Shown, chapter = CHAPTER): string[] => {
    const state = shown.store.beatState()!;
    return state.tellings.filter((telling) => telling.chapterId === chapter).map((telling) => state.beats.find((item) => item.id === telling.beatId)!.text);
};
const said = (shown: Shown): string => shown.wrapper.get("[data-cheat-split-done]").text();

describe("拆出节拍", () => {
    it("开拆就自动到节拍页，一条条冒出来，没写进去以前不算数；拆完说多了几条、几条改设定并给去看细纲；单独去掉一处以后仍是一步撤回，粗纲一字不动", async () => {
        const {shown, stand, ids, click, dockSays, drafts, step} = await open();
        expect(paneOf(shown)).toBe("draft");
        await click('[data-cheat-split="split"]');
        await dockSays("正在拆");
        await waitUntil("开始了", () => stand.started.length === 1);
        await waitUntil("切到节拍页", () => paneOf(shown) === "beats");
        expect(shown.wrapper.get("[data-cheat-split-progress]").text()).toContain("正在从粗纲里拆出节拍");
        expect(shown.wrapper.find("[data-cheat-split-more]").exists()).toBe(true);
        expect(stand.started[0]).toMatchObject({chapter: CHAPTER, line: "main", text: DRAFT, passed: []});
        stand.writes('{"from":[1,1],"text":"星瑕把钱都给了星瑾"}\n{"from":[2');
        await waitUntil("冒出一条", () => lines(shown).length === 1);
        expect(lines(shown)).toEqual(["星瑕把钱都给了星瑾"]);
        expect(shown.wrapper.get("[data-cheat-split-progress]").text()).toContain("已拆出 1 条");
        expect([shown.items(), told(shown)]).toEqual([[], []]);
        stand.ready(pay(ids));
        await itemsAre(shown, ["星瑕把钱都给了星瑾", "星瑕转身走了"]);
        await waitUntil("说拆了几条", () => shown.wrapper.find("[data-cheat-split-done]").exists());
        expect(said(shown)).toBe("拆出 2 条 · 1 条改设定");
        expect([lines(shown), shown.wrapper.find("[data-cheat-split-progress]").exists()]).toEqual([[], false]);
        await waitUntil("运行收掉了", () => stand.finished.length === 1);

        await click("[data-cheat-split-done]");
        await waitUntil("清单里有设定变化", () => shown.wrapper.find("[data-cheat-split-setting]").exists(), WAIT);
        expect(shown.wrapper.get("[data-cheat-split-setting]").text()).toContain("40 → 0");
        await click("[data-cheat-split-drop]");
        await waitUntil("不再说会改设定", () => said(shown) === "拆出 2 条", WAIT);
        expect(shown.wrapper.find("[data-cheat-split-setting]").exists()).toBe(false);

        await click("[data-cheat-split-outline]");
        await waitUntil("到细纲看汇总", () => paneOf(shown) === "outline" && shown.wrapper.findAll("[data-cheat-outline-beat]").length === 2, WAIT);
        await shown.go("beats");
        await click("[data-cheat-split-undo]");
        await waitUntil("一步全撤回", () => shown.items().length === 0, WAIT);
        expect(drafts.slot(CHAPTER)!.draft.text).toBe(DRAFT);
        await shown.go("draft");
        // “已撤销”那句留着，按钮不能被它挡掉。
        expect(shown.wrapper.find("[data-cheat-undo-notice]").exists()).toBe(true);
        await waitUntil("又能拆", () => step("split").exists(), WAIT);

        // 重做：去掉的那处照样不写回来。
        await shown.store.redo("chapter-cheat");
        await waitUntil("两条都回来", () => told(shown).length === 2, WAIT);
        expect(shown.store.snapshot.value!.changes.filter((change) => change.text === "星瑕把钱都给了星瑾").at(-1)!.patches).toEqual([]);
    });

    it("撤回以后再拆：“已撤销”那句说的是更早的事，拆完说的是这一次", async () => {
        const {shown, stand, ids, click} = await open();
        await click('[data-cheat-split="split"]');
        await waitUntil("开始了", () => stand.started.length === 1);
        stand.ready(pay(ids));
        await itemsAre(shown, ["星瑕把钱都给了星瑾", "星瑕转身走了"]);
        await click("[data-cheat-split-undo]");
        await waitUntil("说撤回了", () => shown.items().length === 0 && shown.wrapper.find("[data-cheat-undo-notice]").exists(), WAIT);
        await shown.go("draft");
        await click('[data-cheat-split="split"]');
        await waitUntil("又开始了", () => stand.started.length === 2);
        stand.ready(pay(ids));
        await itemsAre(shown, ["星瑕把钱都给了星瑾", "星瑕转身走了"]);
        await waitUntil("说拆了几条", () => shown.wrapper.find("[data-cheat-split-done]").exists());
        expect(said(shown)).toBe("拆出 2 条 · 1 条改设定");
    });

    it("那一句没人理过一会儿自己收起；没拆出东西的几句记下来，下次不送", async () => {
        const {shown, stand, click, drafts, step} = await open({draft: "星瑕走了。这里要虐一点"});
        await click('[data-cheat-split="split"]');
        await waitUntil("开始了", () => stand.started.length === 1);
        stand.ready([beat("星瑕走了。", "星瑕走了")], {passed: ["这里要虐一点"]});
        await itemsAre(shown, ["星瑕走了"]);
        await waitUntil("记下来", () => drafts.slot(CHAPTER)!.draft.passed?.length === 1);
        await shown.go("draft");
        await waitUntil("已经对上", () => shown.wrapper.find("[data-cheat-draft-state]").exists() || shown.wrapper.find("[data-cheat-split-done]").exists());
        expect(step("split").exists()).toBe(false);
        expect(step("outline").exists()).toBe(false);
    });

    it("Ctrl+回车就拆；双击的第二下、刚点下去那一会儿都停不掉它", async () => {
        const {shown, stand, clock, click, step, dockSays} = await open();
        shown.wrapper.get<HTMLTextAreaElement>("[data-cheat-draft-text]").element.focus();
        await shown.wrapper.get("[data-cheat-draft-text]").trigger("keydown", {key: "Enter", ctrlKey: true});
        await waitUntil("开始了", () => stand.started.length === 1);
        await waitUntil("切走以后焦点还在面板里", () => paneOf(shown) === "beats" && document.activeElement !== document.body && document.activeElement?.matches("textarea") === false);
        await click('[data-cheat-split="stop"]');
        expect(stand.state()).toBe("running");
        clock.advance(STOP_GUARD_MS);
        step("stop").element.dispatchEvent(new MouseEvent("click", {bubbles: true, detail: 2}));
        await Promise.resolve();
        expect(stand.state()).toBe("running");
        await click('[data-cheat-split="stop"]');
        await waitUntil("停下了", () => stand.state() === "abandoned");
        await dockSays("停下了，什么都没改");
        await waitUntil("回到粗纲页", () => paneOf(shown) === "draft");
        expect([told(shown), lines(shown)]).toEqual([[], []]);
        await waitUntil("又能拆", () => step("split").exists());
    });

    it("在任务清单里停的，和这里停的一样：说停下了、回到粗纲页，那次运行收掉，不留一条能接着跑的", async () => {
        const {shown, stand, click, dockSays, step} = await open();
        await click('[data-cheat-split="split"]');
        await waitUntil("切到节拍页", () => paneOf(shown) === "beats");
        stand.pauses();
        await dockSays("停下了，什么都没改");
        await waitUntil("回到粗纲页", () => paneOf(shown) === "draft");
        await waitUntil("收掉了", () => stand.state() === "abandoned");
        await waitUntil("又能拆", () => step("split").exists());
    });

    it("拆的时候自己切回了粗纲页：停下以后留在粗纲页；拆完也不硬切过去", async () => {
        const {shown, stand, ids, click, dockSays, clock} = await open();
        await click('[data-cheat-split="split"]');
        await waitUntil("切到节拍页", () => paneOf(shown) === "beats");
        await shown.go("draft");
        await waitUntil("回到粗纲页", () => paneOf(shown) === "draft");
        stand.writes('{"from":[1,1],"text":"星瑕把钱都给了星瑾"}\n');
        await dockSays("已拆出 1 条");
        clock.advance(STOP_GUARD_MS);
        stand.ready(pay(ids));
        await waitUntil("写进去", () => told(shown).length === 2, WAIT);
        expect(paneOf(shown)).toBe("draft");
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
        await waitUntil("写进第 3 章", () => told(shown, "3").length === 2, WAIT);
        expect(told(shown, "1")).toEqual(["星瑾枯等多年"]);
    });

    it("拆的时候作者又改了粗纲：改过的那句不写、说一声，当场就能更新", async () => {
        const {shown, stand, ids, click, drafts, step} = await open();
        await click('[data-cheat-split="split"]');
        await waitUntil("切到节拍页", () => paneOf(shown) === "beats");
        await shown.go("draft");
        const now = "星瑕把钱都给了星瑾。她留了下来";
        await shown.wrapper.get("[data-cheat-draft-text]").setValue(now);
        stand.ready(pay(ids));
        await waitUntil("写进一条", () => told(shown).length === 1, WAIT);
        expect(told(shown)).toEqual(["星瑕把钱都给了星瑾"]);
        expect(drafts.slot(CHAPTER)!.draft.text).toBe(now);
        await waitUntil("说有一句没写", () => shown.wrapper.find("[data-cheat-split-done]").exists() && said(shown).includes("有 1 句你改过了没写"));
        // 两页都接得上：在粗纲页，在节拍页。
        await shown.go("beats");
        await click('[data-cheat-next="update"]');
        await waitUntil("又开始了", () => stand.started.length === 2);
        expect(stand.started[1]!.text).toBe(now);
        expect(step("stop").exists()).toBe(true);
    });

    it("写不进去时留着，再写一次不再问模型", async () => {
        const {shown, stand, ids, click, dockSays, block} = await open();
        await click('[data-cheat-split="split"]');
        await waitUntil("开始了", () => stand.started.length === 1);
        block("只读着");
        stand.ready(pay(ids));
        await dockSays("没写进节拍：只读着");
        expect(lines(shown)).toEqual(["星瑕把钱都给了星瑾", "星瑕转身走了"]);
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
        expect(told(shown)).toEqual([]);
        clock.advance(1);
        await waitUntil("接手写了", () => told(shown).length === 2, WAIT);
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

it("那条节拍挪到了别的章：这一章不另建，拆完那句说有一条在别的章没跟着改，也不再给“更新节拍”", async () => {
    const {shown, stand, ids, click, drafts, step} = await open();
    await click('[data-cheat-split="split"]');
    await waitUntil("开始了", () => stand.started.length === 1);
    stand.ready(pay(ids));
    await waitUntil("拆完了", () => shown.wrapper.find("[data-cheat-split-done]").exists(), WAIT);
    const moved = shown.store.beatState()!.beats.find((item) => item.text === "星瑕把钱都给了星瑾")!.id;
    await shown.store.runWorldWrite({label: "挪", origin: "chapter-cheat", line: "main", compose: (ctx) => composeMoveItemToChapter(ctx, {chapter: CHAPTER, beatId: moved, to: "2", at: "end"})});
    drafts.edit(CHAPTER, {text: DRAFT.replace("都给了", "全都给了")});
    await click('[data-cheat-split="split"]');
    await waitUntil("又开始了", () => stand.started.length === 2);
    stand.ready([{...pay(ids)[0]!, quote: "星瑕把钱全都给了星瑾。"}]);
    await waitUntil("说了一声", () => shown.wrapper.find("[data-cheat-split-done]").exists() && said(shown).includes("1 条在别的章，没跟着改"), WAIT);
    expect([said(shown), told(shown).filter((text) => text.includes("钱")), told(shown, "2").at(-1)]).toEqual(["1 条在别的章，没跟着改", [], "星瑕把钱都给了星瑾"]);
    expect(step("split").exists()).toBe(false);
});

const strip = (shown: Shown) => shown.wrapper.find("[data-cheat-split-strip]");
describe("没拆成", () => {
    it.each([
        ["model-network", "没连上模型", "粗纲没有动", false],
        ["model-quota", "额度用完了", "充值", true],
        ["model-auth", "密钥不能用", "去设置里看看密钥", true],
        ["split-unreadable", "认不出来", "换个模型", false],
        ["split-empty", "没拆出节拍", "写得具体些", false],
        ["谁也没见过的码", "没拆成", "粗纲没有动", false],
    ])("%s 在卡片里说出了什么事、怎么办，节拍页当场能再试，底栏不重复报失败；回去接着写就收起", async (code, title, detail, settings) => {
        const {shown, stand, click} = await open();
        await click('[data-cheat-split="split"]');
        await waitUntil("开始了", () => stand.started.length === 1);
        stand.fails(code);
        await waitUntil("画出说明", () => strip(shown).exists());
        expect(strip(shown).attributes("role")).toBe("alert");
        expect(strip(shown).text()).toContain(title);
        expect(strip(shown).text()).toContain(detail);
        expect(strip(shown).find("[data-cheat-split-models]").exists()).toBe(settings);
        // 节拍页卡片里在“回到粗纲修改”旁边有次按钮“再试一次”；底栏不再重复报失败。
        expect(strip(shown).find("[data-cheat-split-back]").text()).toBe("回到粗纲修改");
        const retryBtn = strip(shown).get("[data-cheat-split-retry]");
        expect(retryBtn.text()).toBe("再试一次");
        expect(retryBtn.attributes("data-primary")).toBeUndefined();
        expect(shown.wrapper.get("[data-cheat-dock]").text()).not.toContain("没拆成");
        // 直接点卡片里的“再试一次”发起重试。
        await click("[data-cheat-split-retry]");
        await waitUntil("又开始了", () => stand.started.length === 2);
        await waitUntil("说明收起", () => !strip(shown).exists());
        stand.fails(code);
        await waitUntil("再次画出说明", () => strip(shown).exists());
        await click("[data-cheat-split-back]");
        await waitUntil("回到粗纲页，说明还在", () => paneOf(shown) === "draft" && strip(shown).exists());
        expect(strip(shown).find("[data-cheat-split-back]").exists()).toBe(false);
        expect(strip(shown).find("[data-cheat-split-retry]").exists()).toBe(false);
        // 粗纲页底栏回到正常状态与主按钮，不重复报失败。
        expect(shown.wrapper.get("[data-cheat-dock]").text()).not.toContain("没拆成");
        expect(shown.wrapper.find('[data-cheat-split="split"]').exists()).toBe(true);
        await shown.wrapper.get("[data-cheat-draft-text]").setValue(`${DRAFT}。`);
        await waitUntil("那块收起", () => !strip(shown).exists());
    });

    it("没接模型：不切走，说现在能做什么；能去设置、能自己记；收起以后留着入口，接上了一点就拆", async () => {
        const {shown, stand, click, dockSays, step} = await open();
        stand.unconfigured = true;
        await click('[data-cheat-split="split"]');
        await waitUntil("画出说明", () => strip(shown).exists());
        expect([paneOf(shown), strip(shown).attributes("role")]).toEqual(["draft", "status"]);
        expect(strip(shown).text()).toContain("还没接模型");
        await dockSays("未接模型");
        await click("[data-cheat-split-models]");
        expect(shown.calls).toContainEqual(["models"]);

        await click("[data-cheat-split-fold]");
        await waitUntil("收起了", () => !strip(shown).exists() && step("connect").exists());
        expect(step("connect").text()).toBe("接模型来拆节拍");
        await click('[data-cheat-split="connect"]');
        await waitUntil("还没接上，说明又出来", () => strip(shown).exists());

        await click("[data-cheat-split-note-self]");
        await waitUntil("去节拍页记第一条", () => paneOf(shown) === "beats" && document.activeElement?.matches("[data-cheat-add-text]") === true);
        expect(strip(shown).exists()).toBe(false);

        await shown.go("draft");
        stand.unconfigured = false;
        await click('[data-cheat-split="connect"]');
        await waitUntil("开始了", () => stand.started.length === 1);
    });

    it("没拆成的在运行页上点了接着做：又当它在拆，拆好照样写进去", async () => {
        const {shown, stand, ids, click} = await open();
        await click('[data-cheat-split="split"]');
        await waitUntil("开始了", () => stand.started.length === 1);
        stand.fails("model-network");
        await waitUntil("画出说明", () => strip(shown).exists());
        stand.resumes();
        await waitUntil("又在拆", () => shown.wrapper.find("[data-cheat-split-progress]").exists());
        expect(strip(shown).exists()).toBe(false);
        stand.ready(pay(ids));
        await itemsAre(shown, ["星瑕把钱都给了星瑾", "星瑕转身走了"]);
    });

    it("只回了一半：先问，用了才写；要重新拆时那一半不写", async () => {
        const {shown, stand, ids, click, dockSays} = await open();
        await click('[data-cheat-split="split"]');
        await waitUntil("开始了", () => stand.started.length === 1);
        stand.ready(pay(ids).slice(0, 1), {half: true});
        await dockSays("只拆回一半，认得出 1 条");
        expect(lines(shown)).toEqual(["星瑕把钱都给了星瑾"]);
        expect(told(shown)).toEqual([]);
        await click("[data-cheat-split-again]");
        await waitUntil("又开始了", () => stand.started.length === 2);
        stand.ready(pay(ids).slice(0, 1), {half: true});
        await click('[data-cheat-split="half"]');
        await itemsAre(shown, ["星瑕把钱都给了星瑾"]);
    });

    it("已有节拍时拆失败：只在上方卡片报失败并给“再试一次”，底栏回到正常状态与唯一主按钮", async () => {
        const matching = shallowRef<ChapterMatching | null>({phase: "needed", failure: null});
        const matched: string[] = [];
        const started: number[] = [];
        const writing: ChapterWriting = {
            enabled: ref(true),
            open: (address) => shallowRef<ChapterDraft>({
                state: shallowRef(null),
                prose: computed(() => (address.value === null ? null : {empty: false})),
                matching: () => matching.value,
                matched: shallowRef(null),
                match: async () => void matched.push("match"),
                start: async () => void started.push(1),
                stop: async () => undefined, step: () => undefined, again: async () => undefined, versions: shallowRef(null), read: async () => null, use: async () => null, asking: shallowRef(null), answer: async () => null, reject: async () => undefined, details: () => undefined,
            }),
            addressOf: async (chapter) => chapterFile(chapter),
            show: async () => true,
        };
        const {shown, stand, click, dockSays} = await open({chapter: "2", draft: "星瑕在雨夜翻出旧信。", writing});
        await click('[data-cheat-split="split"]');
        await waitUntil("开始了", () => stand.started.length === 1);
        stand.fails("model-provider");
        await waitUntil("画出说明", () => strip(shown).exists());
        expect(paneOf(shown)).toBe("beats");
        // 上方卡片有“回到粗纲修改”与次按钮“再试一次”，右上角可收起；底栏不再重复报失败，回到正常状态（可能写过几条）与唯一主按钮（对上正文）。
        expect(strip(shown).findAll("button.css-act").map((btn) => btn.text())).toEqual(["回到粗纲修改", "再试一次"]);
        expect(strip(shown).findAll("[data-primary]").length).toBe(0);
        await dockSays("可能写过几条");
        expect(shown.wrapper.get("[data-cheat-dock]").text()).not.toContain("没拆成");
        expect(shown.wrapper.find("[data-cheat-split-fold]").exists()).toBe(false);
        expect(shown.wrapper.findAll("[data-cheat-split]").length).toBe(0);
        expect(shown.wrapper.findAll("[data-cheat-next]").map((node) => node.text())).toEqual(["对上正文"]);
        // 点上方卡片右上角“收起”收掉失败说明，底栏照旧正常。
        await click("[data-cheat-split-dismiss]");
        await waitUntil("说明收起", () => !strip(shown).exists());
        await dockSays("可能写过几条");

        // 再次拆失败：在节拍页就能直接点卡片里的“再试一次”，不用先回粗纲。
        await shown.go("draft");
        await click('[data-cheat-split="split"]');
        await waitUntil("第二次开始", () => stand.started.length === 2);
        stand.fails("model-provider");
        await waitUntil("再次画出说明", () => strip(shown).exists());
        expect(paneOf(shown)).toBe("beats");
        await click("[data-cheat-split-retry]");
        await waitUntil("点卡片“再试一次”发起第三次", () => stand.started.length === 3);
        stand.fails("model-provider");
        await waitUntil("第三次画出说明", () => strip(shown).exists());
        await shown.wrapper.get("[data-cheat-next='match']").trigger("click");
        expect(matched).toEqual(["match"]);

        // 换成写正文状态：底栏回到正常节拍条数与唯一主按钮“继续写正文”。
        matching.value = null;
        await waitUntil("换成继续写正文", () => shown.wrapper.find("[data-cheat-next='prose']").exists());
        expect(shown.wrapper.get("[data-cheat-next='prose']").text()).toBe("继续写正文");
        expect(shown.wrapper.findAll("[data-cheat-split]").length).toBe(0);
        expect(shown.wrapper.findAll(".cp-dock__go--main, .cdd-go, .ccv-go-primary, .css-act[data-primary]").length).toBe(1);
        await shown.wrapper.get("[data-cheat-next='prose']").trigger("click");
        expect(started).toEqual([1]);

        // 粗纲页底栏回到正常状态，也能拆。
        await shown.go("draft");
        await waitUntil("粗纲页能拆", () => shown.wrapper.find('[data-cheat-split="split"]').exists());
        expect(shown.wrapper.get("[data-cheat-dock]").text()).not.toContain("没拆成");
    });
});

it("粗纲里去掉的话：节拍先留着、问一句，不问模型；说留着以后不再问", async () => {
    const {shown, stand, ids, click, step} = await open();
    await click('[data-cheat-split="split"]');
    await waitUntil("开始了", () => stand.started.length === 1);
    stand.ready(pay(ids));
    await itemsAre(shown, ["星瑕把钱都给了星瑾", "星瑕转身走了"]);
    await shown.go("draft");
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
    expect(told(shown)).toHaveLength(2);
    expect([stand.started.length, step("split").exists()]).toEqual([1, false]);
});

it("改了几句再拆：拆的途中不问留不留；拆完才问，问着的时候清单照样点得开，移出以后不再问", async () => {
    const {shown, stand, ids, click} = await open();
    await click('[data-cheat-split="split"]');
    await waitUntil("开始了", () => stand.started.length === 1);
    stand.ready(pay(ids));
    await itemsAre(shown, ["星瑕把钱都给了星瑾", "星瑕转身走了"]);
    await shown.go("draft");
    await waitUntil("回到粗纲", () => shown.wrapper.find("[data-cheat-draft-text]").exists());
    await shown.wrapper.get("[data-cheat-draft-text]").setValue("星瑕把钱都给了星瑾。月亮升起来了");
    await click('[data-cheat-split="split"]');
    await waitUntil("又开始了", () => stand.started.length === 2);
    await waitUntil("说在比对", () => shown.wrapper.find("[data-cheat-split-progress]").exists());
    expect(shown.wrapper.get("[data-cheat-split-progress]").text()).toContain("你改过的节拍不动");
    // 照旧的那条已经在节拍里，不再画一遍。
    stand.writes('{"from":[1,1],"text":"星瑕把钱都给了星瑾"}\n{"from":[2,2],"text":"月亮升起"}\n');
    await waitUntil("冒出新的一条", () => lines(shown).join() === "月亮升起");
    expect(shown.wrapper.find("[data-cheat-split-gone]").exists()).toBe(false);
    stand.ready([beat("月亮升起来了", "月亮升起")], {seen: shown.store.snapshot.value!.changes.map((change) => change.id)});
    await waitUntil("拆完才问", () => shown.wrapper.find("[data-cheat-split-gone]").exists(), WAIT);
    expect(shown.wrapper.get("[data-cheat-split-gone]").text()).toContain("粗纲里没再提这件事");
    expect(shown.wrapper.get("[data-cheat-split-gone] ul").text()).toBe("星瑕转身走了");
    expect(said(shown)).toBe("拆出 1 条");
    // 这一问自己会答，不再催一次更新。
    expect([shown.wrapper.find('[data-cheat-next="update"]').exists(), shown.wrapper.find('[data-cheat-split="split"]').exists()]).toEqual([false, false]);

    await click("[data-cheat-split-done]");
    await waitUntil("清单也在", () => shown.wrapper.find("[data-cheat-split-list]").exists());
    expect(shown.wrapper.get("[data-cheat-split-list]").text()).toContain("月亮升起");
    expect(shown.wrapper.find("[data-cheat-split-gone]").exists()).toBe(true);
    await click("[data-cheat-split-remove]");
    await waitUntil("移出了、不再问", () => told(shown).length === 2 && !shown.wrapper.find("[data-cheat-split-gone]").exists(), WAIT);
    expect([...told(shown)].sort()).toEqual(["星瑕把钱都给了星瑾", "月亮升起"].sort());
});

it("粗纲改过、节拍没跟上时：粗纲页和节拍页都看得出来，都能点“更新节拍”", async () => {
    const {shown, stand, ids, click, drafts, dockSays, clock} = await open();
    await click('[data-cheat-split="split"]');
    await waitUntil("开始了", () => stand.started.length === 1);
    stand.ready(pay(ids));
    await itemsAre(shown, ["星瑕把钱都给了星瑾", "星瑕转身走了"]);
    await waitUntil("说拆了几条", () => shown.wrapper.find("[data-cheat-split-done]").exists());
    clock.advance(60_000);
    drafts.edit(CHAPTER, {text: `${DRAFT}。月亮升起来了`});
    await dockSays("粗纲有新内容");
    expect(paneOf(shown)).toBe("beats");
    // 两页都只有一枚“更新节拍”：粗纲页页签上同时点亮节拍提醒点。
    const steps = () => [shown.wrapper.findAll("[data-cheat-split]").map((step) => step.text()), shown.wrapper.findAll("[data-cheat-next]").length];
    expect(steps()).toEqual([["更新节拍"], 0]);
    await shown.go("draft");
    await waitUntil("切到粗纲页", () => paneOf(shown) === "draft");
    expect(shown.wrapper.find('[data-tab-value="beats"] [data-cheat-dot]').exists()).toBe(true);
    expect(steps()).toEqual([["更新节拍"], 0]);
    await shown.go("beats");
    await click('[data-cheat-split="split"]');
    await waitUntil("又开始了", () => stand.started.length === 2);
});

it("自己记过节拍、没拆过的章：看着节拍页时不催着拆", async () => {
    const {shown, stand} = await open({chapter: "1"});
    await shown.go("beats");
    await itemsAre(shown, ["星瑾枯等多年"]);
    await waitUntil("只写有几条", () => shown.wrapper.find("[data-cheat-count]").exists());
    expect(shown.wrapper.find("[data-cheat-split]").exists()).toBe(false);
    expect(stand.started).toEqual([]);
});

it("拆出来的全移出以后：粗纲页说一声，点“再拆一遍”才重新拆", async () => {
    const {shown, stand, ids, click, dockSays} = await open();
    await click('[data-cheat-split="split"]');
    await waitUntil("开始了", () => stand.started.length === 1);
    stand.ready(pay(ids));
    await itemsAre(shown, ["星瑕把钱都给了星瑾", "星瑕转身走了"]);
    await shown.go("draft");
    await shown.wrapper.get("[data-cheat-draft-text]").setValue("月亮升起来了");
    await click('[data-cheat-split="split"]');
    await waitUntil("又开始了", () => stand.started.length === 2);
    stand.ready([beat("月亮升起来了", "月亮升起")], {seen: shown.store.snapshot.value!.changes.map((change) => change.id)});
    await click("[data-cheat-split-remove]");
    await waitUntil("只剩新的", () => told(shown).join() === "月亮升起", WAIT);
    await shown.go("draft");
    await shown.wrapper.get("[data-cheat-draft-text]").setValue(" ");
    await click('[data-cheat-split="split"]');
    await click("[data-cheat-split-remove]");
    await waitUntil("一条都不剩", () => told(shown).length === 0, WAIT);
    await shown.go("draft");
    await shown.wrapper.get("[data-cheat-draft-text]").setValue("月亮升起来了");
    await dockSays("拆出来的节拍都移出了");
    await click('[data-cheat-split="again"]');
    await waitUntil("重新拆", () => stand.started.length === 3);
    expect(stand.started[2]!.again).toBe(true);
});

describe("停下与连点竞态", () => {
    it("停下还没收尾就马上再拆：等旧停下落停再起新一次，不会卡死在“正在拆”", async () => {
        const {shown, stand, ids, clock, click} = await open();
        await click('[data-cheat-split="split"]');
        await waitUntil("第一次开始了", () => stand.started.length === 1);
        const firstRun = stand.flows.runs.value[0]!.run;
        await waitUntil("切到节拍页", () => paneOf(shown) === "beats");
        clock.advance(STOP_GUARD_MS);

        // 模拟高负载：stop RPC 还在路上，UI 已切回粗纲并显示“拆出节拍”，作者马上再点一次。
        const stopGate = stand.holdStop();
        const stopping = shown.wrapper.get('[data-cheat-split="stop"]').trigger("click");
        await stopGate.arrived;
        await waitUntil("退回粗纲页且能再拆", () => paneOf(shown) === "draft" && shown.wrapper.find('[data-cheat-split="split"]').exists());
        const restarting = shown.wrapper.get('[data-cheat-split="split"]').trigger("click");
        // 让新点击跑完 flush 并到达 client.split("start")（若旧代码不等待 stop 就会撞进旧 run）。
        for (let i = 0; i < 6; i += 1) await Promise.resolve();
        await nextTick();
        // 放行旧 stop，让旧运行真正放弃。
        stopGate.release();
        await Promise.all([stopping, restarting]);

        // 必须发起第二次运行，而不是复用被停掉的 firstRun 后被 closed 永远忽略而卡死在“正在拆”。
        await waitUntil("发起了第二次运行", () => stand.started.length === 2, WAIT);
        expect(stand.state(firstRun)).toBe("abandoned");
        stand.ready(pay(ids));
        await itemsAre(shown, ["星瑕把钱都给了星瑾", "星瑕转身走了"]);
        await waitUntil("新一次拆完", () => shown.wrapper.find("[data-cheat-split-done]").exists(), WAIT);
    });

    it("开拆还没拿到运行号就点停下、马上再拆：不吞第二次点击，晚到的第一次不会冲掉第二次", async () => {
        const {shown, stand, ids, clock, click} = await open();
        const firstStart = stand.holdStart();
        const firstClick = click('[data-cheat-split="split"]');
        await firstStart.arrived;
        clock.advance(STOP_GUARD_MS);

        // 第一次 start 还在途时点停下，然后立刻再点“拆出节拍”。
        await click('[data-cheat-split="stop"]');
        await waitUntil("马上看到又能拆", () => shown.wrapper.find('[data-cheat-split="split"]').exists());
        const secondClick = shown.wrapper.get('[data-cheat-split="split"]').trigger("click");
        firstStart.release();
        await Promise.all([firstClick, secondClick]);

        await waitUntil("第二次真正跑起来", () => stand.started.length === 2, WAIT);
        stand.ready(pay(ids));
        await itemsAre(shown, ["星瑕把钱都给了星瑾", "星瑕转身走了"]);
        await waitUntil("第二次拆完", () => shown.wrapper.find("[data-cheat-split-done]").exists(), WAIT);
    });

    it("开拆还在途或停下后马上换章：晚到的切页回执不抢新章当前页", async () => {
        const {shown, stand, drafts, click} = await open();
        await drafts.open("1");
        const startGate = stand.holdStart();
        const starting = click('[data-cheat-split="split"]');
        await startGate.arrived;

        // 还没拿到运行号就换到第 1 章，切到人物页。
        shown.activeDocument.value = chapterFile("1");
        await waitUntil("换到第 1 章", () => shown.wrapper.get("[data-plot-chapter-cheat]").attributes("data-cheat-chapter") === "1");
        await shown.go("people");
        await waitUntil("第 1 章在人物页", () => paneOf(shown) === "people");

        startGate.release();
        await starting;
        await waitUntil("第 3 章运行开始了", () => stand.started.length === 1);
        await nextTick();
        // 第 3 章开拆完成不应把正在看的第 1 章切到节拍页。
        expect(paneOf(shown)).toBe("people");
    });

    it("停下后马上关面板再重开接着拆：旧停下照样收尾，重开再拆照常拆完", async () => {
        const {shown, world, client, stand, ids, clock, click} = await open();
        await click('[data-cheat-split="split"]');
        await waitUntil("第一次开始了", () => stand.started.length === 1);
        clock.advance(STOP_GUARD_MS);

        const stopGate = stand.holdStop();
        const stopping = click('[data-cheat-split="stop"]');
        await stopGate.arrived;
        // 停下还在途就关掉面板。
        shown.wrapper.unmount();

        // 重新打开面板并马上再拆。
        const reopened = show({reads: world.reads, client}, CHAPTER);
        await waitUntil("重开后看到能拆", () => reopened.wrapper.find('[data-cheat-split="split"]').exists(), WAIT);
        const restarting = reopened.wrapper.get('[data-cheat-split="split"]').trigger("click");
        await nextTick();
        stopGate.release();
        await Promise.all([stopping, restarting]);

        await waitUntil("重开后发起了第二次运行", () => stand.started.length === 2, WAIT);
        stand.ready(pay(ids));
        await itemsAre(reopened, ["星瑕把钱都给了星瑾", "星瑕转身走了"]);
    });

    it("停下、拆、停下、再拆连着点：不会自己等自己，放行旧停下以后总能再拆成", async () => {
        const {shown, stand, ids, clock, click, step} = await open();
        await click('[data-cheat-split="split"]');
        await waitUntil("第一次开始了", () => stand.started.length === 1);
        clock.advance(STOP_GUARD_MS);
        const stopGate = stand.holdStop();
        await click('[data-cheat-split="stop"]');
        await stopGate.arrived;
        await click('[data-cheat-split="split"]');
        clock.advance(STOP_GUARD_MS);
        await click('[data-cheat-split="stop"]');
        stopGate.release();
        await click('[data-cheat-split="split"]');
        await waitUntil("第二次运行开始了", () => stand.started.length === 2, WAIT);
        await waitUntil("在拆", () => step("stop").exists(), WAIT);
        stand.ready(pay(ids));
        await itemsAre(shown, ["星瑕把钱都给了星瑾", "星瑕转身走了"]);
    });

    it("运行号没回来时停下：马上说停下了，清单先到、回执后到都不变回“正在拆”", async () => {
        const {shown, stand, clock, click, dockSays, step} = await open();
        const startGate = stand.holdStart();
        await click('[data-cheat-split="split"]');
        await startGate.arrived;
        clock.advance(STOP_GUARD_MS);
        await click('[data-cheat-split="stop"]');
        await dockSays("停下了");
        startGate.release();
        await waitUntil("那次运行收掉了", () => stand.state() === "abandoned", WAIT);
        await dockSays("停下了");
        expect(step("stop").exists()).toBe(false);
        expect([shown.items(), lines(shown)]).toEqual([[], []]);
    });

    it("没拆成而作者在人物页、细纲页：底栏说一句并带回节拍页，那一页上只报一遍", async () => {
        const {shown, stand, click} = await open();
        await click('[data-cheat-split="split"]');
        await waitUntil("开始了", () => stand.started.length === 1);
        await shown.go("people");
        stand.fails("model-network");
        await waitUntil("底栏说没拆成", () => shown.wrapper.find("[data-cheat-split-elsewhere]").exists(), WAIT);
        expect(shown.wrapper.get("[data-cheat-dock]").text()).toBe("节拍没拆成");
        await shown.go("outline");
        await waitUntil("细纲页也说", () => shown.wrapper.get("[data-cheat-dock]").text() === "节拍没拆成查看", WAIT);
        await shown.go("people");
        await click('[data-cheat-next="failure"]');
        await waitUntil("回到节拍页看到说明", () => paneOf(shown) === "beats" && strip(shown).exists(), WAIT);
        expect(shown.wrapper.find("[data-cheat-split-elsewhere]").exists()).toBe(false);
    });

    it("失败后马上连点两次再拆：只发一次新运行，照常拆完", async () => {
        const {shown, stand, ids, click, splits} = await open();
        await click('[data-cheat-split="split"]');
        await waitUntil("第一次开始了", () => stand.started.length === 1);
        stand.fails("model-network");
        await waitUntil("画出失败说明", () => strip(shown).exists());

        const startGate = stand.holdStart();
        const a = splits().start(CHAPTER, "main");
        const b = splits().start(CHAPTER, "main");
        await startGate.arrived;
        startGate.release();
        await Promise.all([a, b]);

        await waitUntil("只多发了一次运行", () => stand.started.length === 2, WAIT);
        expect(stand.started).toHaveLength(2);
        stand.ready(pay(ids));
        await itemsAre(shown, ["星瑕把钱都给了星瑾", "星瑕转身走了"]);
    });
});
