/**
 * “本章剧情”的卡单独摆着（docs/specs/plot/author-ui.md 输出 36 的“单独摆”）：面板与几扇浮窗看同一份，关了面板、换了章、写到一半都不丢。
 * 窗怎么拖、停在哪由工作台管，不在这里。
 */

import {mount} from "@vue/test-utils";
import {expect, it} from "vitest";
import {computed, defineComponent, Fragment, h, reactive, ref, shallowRef} from "vue";

import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {provideText} from "nbook/shared/testing/text-port";

import {PLOT_CARDS} from "../../shared/sidebar";
import type {PlotCard} from "../../shared/sidebar";
import ChapterCardView from "../components/beats/ChapterCardView.vue";
import ChapterCheatView from "../components/beats/ChapterCheatView.vue";
import {chapterFile, chapterPlotVenue, cleanups, pickMenu, port, seed, setupWorld, WAIT} from "../testing/chapter-plot";
import type {CardPlaces} from "./card-places";
import {splitStandIn} from "../testing/split-flows";
import type {SplitStandIn} from "../testing/split-flows";
import {cheatSessionOf} from "./chapter-cheat-session";
import {chapterDraftsOf} from "./chapter-draft-store";
import {createChapterSplits, provideChapterSplits} from "./chapter-split";
import type {ChapterSplits} from "./chapter-split";
import {createPlotBeatsSharedStore} from "./shared-store";

chapterPlotVenue();

/** 面板与浮着的卡，同工作台那样各画各的；`desk` 是此刻怎么摆。 */
async function desk(chapter: string, out: readonly PlotCard[] = [], stand: SplitStandIn | null = null) {
    const world = await setupWorld();
    await seed(world.other);
    const store = createPlotBeatsSharedStore(world.reads, world.client);
    cleanups.push(() => store.dispose());
    const state = reactive({panel: true, out: new Set<PlotCard>(out), returning: null as PlotCard | "draft" | null});
    const opened: string[] = [];
    const places: CardPlaces = {
        available: true,
        floating: (card) => card !== "draft" && state.out.has(card),
        get returning() { return state.returning; },
        set: (card, floating) => void (floating ? state.out.add(card) : state.out.delete(card)),
        stackAll: () => state.out.clear(),
        showPanel: () => void (state.panel = true),
    };
    const activeDocument = ref(chapterFile(chapter));
    const visibleChapters = shallowRef<readonly string[]>([]);
    const nothing = (): void => undefined;
    const client = stand === null ? world.client : {...world.client, split: stand.split};
    let splits: ChapterSplits | null = null;
    if (stand !== null) {
        splits = createChapterSplits({project: "P", window: "w1", client, flows: stand.flows, drafts: chapterDraftsOf(client), session: cheatSessionOf(client), store, nameOf: () => null, blocked: () => null, text: (key) => key, report: () => undefined});
        cleanups.push(() => splits!.dispose());
        provideChapterSplits(client, splits);
        await chapterDraftsOf(client).open(chapter);
        chapterDraftsOf(client).edit(chapter, {text: "星瑕把钱都给了星瑾。她转身走了"});
        await chapterDraftsOf(client).flush(chapter);
    }
    const shared = {
        reads: world.reads, client, beatsStore: store, activeDocument, visibleChapters, places, onOpenEntry: (id: string) => opened.push(id),
        onOpenCausalNet: nothing, onOpenArrange: nothing, onOpenLedger: nothing, onOpenDecisions: nothing, onOpenModels: nothing,
    };
    const cards = computed(() => PLOT_CARDS.filter((card) => state.out.has(card)));
    const wrapper = mount(defineComponent(() => () => h(Fragment, [
        state.panel ? h(ChapterCheatView, {key: "panel", ...shared, onOpenArrangeSplit: nothing, onOpenModels: nothing}) : null,
        ...cards.value.map((card) => h(ChapterCardView, {key: card, card, ...shared})),
    ])), {global: {provide: provideText(port)}, attachTo: document.body});
    cleanups.push(() => wrapper.unmount());
    const card = (name: PlotCard) => wrapper.get(`[data-plot-card="${name}"]`);
    const panel = () => wrapper.get("[data-plot-chapter-cheat]");
    const lines = (where: ReturnType<typeof card>): string[] => where.findAll("[data-cheat-beat] [data-cheat-toggle]").map((item) => item.text());
    return {wrapper, state, activeDocument, visibleChapters, card, panel, lines, opened, splits: () => splits!};
}

it("节拍卡浮着时没拆成：说明与“再试一次”在浮窗里，面板哪一页都不再报一遍", async () => {
    const stand = splitStandIn();
    const at = await desk("2", ["beats"], stand);
    await waitUntil("浮窗读到了", () => at.wrapper.find('[data-plot-card="beats"] [data-cheat-beat]').exists(), WAIT);
    void at.splits().start("2", "main");
    await waitUntil("开始了", () => stand.started.length === 1, WAIT);
    stand.fails("model-network");
    await waitUntil("浮窗里说没拆成", () => at.card("beats").find("[data-cheat-split-strip]").exists(), WAIT);
    await at.panel().get('[data-tab-value="draft"]').trigger("click");
    await waitUntil("面板在粗纲页", () => at.panel().find('[data-cheat-pane="draft"]').exists(), WAIT);
    expect(at.wrapper.findAll("[data-cheat-split-strip]")).toHaveLength(1);
    await at.panel().get('[data-tab-value="people"]').trigger("click");
    await waitUntil("面板在人物页", () => at.panel().find('[data-cheat-pane="people"]').exists(), WAIT);
    expect(at.panel().find("[data-cheat-split-elsewhere]").exists()).toBe(false);
    await at.card("beats").get("[data-cheat-split-retry]").trigger("click");
    await waitUntil("又开了一次", () => stand.started.length === 2, WAIT);
});

it("节拍拿出去：节拍页里只剩一行，点了收回回到节拍页；两边不会各有一份", async () => {
    const at = await desk("2");
    await waitUntil("读到了", () => at.lines(at.panel()).length === 3, WAIT);
    at.state.out.add("beats");
    await waitUntil("浮着的那扇有三条", () => at.wrapper.find('[data-plot-card="beats"]').exists() && at.lines(at.card("beats")).length === 3, WAIT);
    expect(at.lines(at.panel())).toEqual([]);
    expect(at.card("beats").get("[data-cheat-heading]").text()).toBe("节拍");
    // 面板里从未量到高度（例如刷新后已在外面）的槽位标为估算高，供工作台收回时按浮窗实际高补齐。
    expect(at.panel().get('[data-cheat-away="beats"]').attributes("data-scene-slot-estimated")).toBe("");
    await at.panel().get('[data-cheat-away="beats"]').trigger("click");
    await waitUntil("回来了", () => at.lines(at.panel()).length === 3, WAIT);
    expect(at.wrapper.find('[data-plot-card="beats"]').exists()).toBe(false);
});

it("人物、伏笔里的卡各留一行；没东西可画的一扇写明没有，不是一扇空窗", async () => {
    const at = await desk("1", ["relations", "knowing", "seeds", "due"]);
    await waitUntil("窗里有字", () => at.card("relations").text().includes("没有关系可画") && at.card("due").text().includes("没有到期"), WAIT);
    await at.panel().get('[data-tab-value="people"]').trigger("click");
    await waitUntil("人物页两行", () => at.panel().find('[data-cheat-away="relations"]').exists() && at.panel().find('[data-cheat-away="knowing"]').exists(), WAIT);
    expect(at.panel().find('[data-cheat-card="present"]').exists()).toBe(true);
    await at.panel().get('[data-cheat-away="relations"]').trigger("click");
    expect(at.state.out.has("relations")).toBe(false);
});

it("换章一起换，分屏时窗头写着内容是哪一章；关了面板还在，写到一半的字也在", async () => {
    const at = await desk("2", ["beats", "relations"]);
    await waitUntil("读到了", () => at.lines(at.card("beats")).length === 3 && at.card("relations").text().includes("2 人"), WAIT);
    await at.card("beats").get("[data-cheat-add-text]").setValue("写到一半");
    at.state.panel = false;
    await waitUntil("面板关了", () => !at.wrapper.find("[data-plot-chapter-cheat]").exists());
    expect((at.card("beats").get("[data-cheat-add-text]").element as HTMLTextAreaElement).value).toBe("写到一半");

    expect(at.wrapper.find("[data-cheat-card-chapter]").exists()).toBe(false);
    at.visibleChapters.value = ["1", "2"];
    at.activeDocument.value = chapterFile("1");
    await waitUntil("都换到第 1 章", () => at.lines(at.card("beats")).join() === "星瑾枯等多年" && at.card("relations").get("[data-cheat-card-chapter]").text() === "第 1 章", WAIT);
    at.activeDocument.value = chapterFile("2");
    await waitUntil("回来还在", () => (at.card("beats").find("[data-cheat-add-text]").element as HTMLTextAreaElement | undefined)?.value === "写到一半", WAIT);
});

it("最后一扇也关掉时，正在改的那句存下", async () => {
    const at = await desk("2", ["beats"]);
    at.state.panel = false;
    await waitUntil("读到了", () => at.lines(at.card("beats")).length === 3, WAIT);
    await pickMenu(at.card("beats").get("[data-cheat-line-menu]").element, "改这句");
    await waitUntil("框开了", () => at.card("beats").find("[data-cheat-edit-text]").exists());
    await at.card("beats").get("[data-cheat-edit-text]").setValue("星瑕烧掉旧信");
    at.state.out.clear();
    await waitUntil("窗关了", () => !at.wrapper.find("[data-plot-card]").exists());
    at.state.panel = true;
    await waitUntil("存下了", () => at.wrapper.find("[data-plot-chapter-cheat]").exists() && at.lines(at.panel())[0] === "星瑕烧掉旧信", WAIT);
});

it("在浮着的节拍里点人：在场人物单独摆着就在它那扇看，没有就翻到面板的人物页，面板关着先打开", async () => {
    const at = await desk("2", ["beats", "present"]);
    at.state.panel = false;
    await waitUntil("读到了", () => at.lines(at.card("beats")).length === 3 && at.card("present").findAll("[data-cheat-person-card]").length === 2, WAIT);
    const seal = () => at.card("beats").findAll("[data-cheat-person]").find((item) => item.attributes("data-cheat-person") !== undefined)!;
    await seal().trigger("click");
    await waitUntil("那扇只剩他", () => at.card("present").findAll("[data-cheat-person-card]").length === 1, WAIT);
    expect(at.state.panel).toBe(false);

    at.state.out.delete("present");
    await waitUntil("收回了", () => !at.wrapper.find('[data-plot-card="present"]').exists());
    await seal().trigger("click");
    await waitUntil("面板开到人物页", () => at.state.panel && at.wrapper.find('[data-cheat-pane="people"] [data-cheat-person-card]').exists(), WAIT);
});

it("在浮着的节拍里改：那扇自己写做了什么、给撤回，按 Ctrl+Z 也退", async () => {
    const at = await desk("2", ["beats"]);
    at.state.panel = false;
    await waitUntil("读到了", () => at.lines(at.card("beats")).length === 3, WAIT);
    await pickMenu(at.card("beats").get("[data-cheat-line-menu]").element, "移出本章");
    await waitUntil("少一条、给撤回", () => at.lines(at.card("beats")).length === 2 && at.card("beats").find("[data-cheat-undo]").exists(), WAIT);
    at.card("beats").element.dispatchEvent(new KeyboardEvent("keydown", {key: "z", ctrlKey: true, bubbles: true, cancelable: true}));
    await waitUntil("回来了", () => at.lines(at.card("beats")).length === 3, WAIT);
});
