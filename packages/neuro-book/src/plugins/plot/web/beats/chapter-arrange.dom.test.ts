/**
 * 章节编排完整页面（`ChapterArrangePage` + `StoryBeatArrange` + `StoryBeatArrangePovEdit` + 活页夹章卷成对写）
 * 在真实进程内世界服务、真实 `BinderManager` 与共用 `PlotBeatsSharedStore` 上的合同测试。
 */

import {mkdir, readFile, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {mount} from "@vue/test-utils";
import {afterEach, beforeEach, describe, expect, it} from "vitest";
import {nextTick, reactive, shallowReactive, shallowRef} from "vue";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import {MAIN_LINE} from "@notnotype/nb-canon/schema";

import {definitionAt} from "nbook/manifest";
import {canonReadsKey} from "nbook/plugins/canon/shared/contracts";
import type {ChapterWordCount} from "nbook/plugins/canon/shared/contracts";
import type {CanonReads} from "nbook/plugins/canon/shared/reads";
import {canonNodeWorld} from "nbook/plugins/canon/testing/node-world";
import type {CanonNodeWorld} from "nbook/plugins/canon/testing/node-world";
import {publish} from "nbook/plugins/canon/testing/world-fixtures";
import {canonCatalogs} from "nbook/plugins/canon/web/text";
import {storageBackendPlugin} from "nbook/plugins/storage/backend/plugin";
import {descriptor as storageDescriptor} from "nbook/plugins/storage/plugin";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {plotProjectPlugin} from "../../backend/plugin";
import {descriptor} from "../../plugin";
import {MARK_IDS, RECORD_IDS} from "../../shared/declarations";
import {drafts} from "../../testing/world";
import {createPlotAuthorClient} from "../author";
import type {PlotAuthorClient} from "../author";
import type {ChapterArrangePageState} from "../pages";
import {plotCatalogs} from "../text";
import ArrangeIsland from "../components/beats/ArrangeIsland.vue";
import ChapterArrangePage from "../components/beats/ChapterArrangePage.vue";
import {createArrangeIsland} from "./arrange-island";
import {memoryArrangeStrands} from "./arrange-strands-record";
import {createPlotBeatsSharedStore} from "./shared-store";

const port = testTextPort("zh-CN", {"nbook.canon": canonCatalogs, "nbook.plot": plotCatalogs});

let tmp = "";
let venue: CanonNodeWorld | null = null;
const cleanups: Array<() => void> = [];

beforeEach(async () => {
    tmp = await createTestTmpRoot("neuro-book-plot", "chapter-arrange");
});

afterEach(async () => {
    for (const cleanup of cleanups.splice(0)) cleanup();
    await venue?.close();
    venue = null;
    await rm(tmp, {recursive: true, force: true});
    document.body.innerHTML = "";
});

async function setupWorld(): Promise<{
    readonly reads: CanonReads;
    readonly client: PlotAuthorClient;
    readonly other: Awaited<ReturnType<CanonNodeWorld["window"]>>;
}> {
    venue = await canonNodeWorld(tmp, {
        project: [
            definitionAt("project", storageDescriptor, storageBackendPlugin),
            definitionAt("project", descriptor, plotProjectPlugin),
        ],
    });
    let capturedReads: CanonReads | null = null;
    let capturedClient: PlotAuthorClient | null = null;
    await venue.window("mine", [{
        id: "test.chapter-arrange-probe",
        entries: [{
            id: "browser",
            location: "browser",
            activationEvents: ["onStartup"],
            dependencies: [{key: canonReadsKey}],
            activate: (ctx) => {
                capturedReads = ctx.services.require(canonReadsKey);
                capturedClient = createPlotAuthorClient(() => ctx.remote);
                return {};
            },
        }],
    }]);
    const other = await venue.window("other");
    if (!capturedReads || !capturedClient) throw new Error("failed to capture canon reads / plot client");
    return {reads: capturedReads, client: capturedClient, other};
}

describe("章节编排界面（plot.chapter-arrange & plot.beat-editor）", () => {
    it("空书显示建第 1 章引导，点击后经真实活页夹写盘并同步世界，支持撤销补偿且维护 arrangeOpen", async () => {
        await mkdir(join(tmp, "Book", "manuscripts.binder"), {recursive: true});
        await writeFile(join(tmp, "Book", "manuscripts.binder", "binder.xml"), '<binder nextId="1"/>');

        const {reads, client} = await setupWorld();
        const store = createPlotBeatsSharedStore(reads, client);
        cleanups.push(() => store.dispose());
        expect(store.arrangeOpen.value).toBe(false);

        const state = reactive<ChapterArrangePageState>({direction: "horizontal", layout: "single", sideOpen: null});
        const wrapper = mount(ChapterArrangePage, {
            props: {reads, beatsStore: store, state},
            global: {provide: provideText(port)},
            attachTo: document.body,
        });
        cleanups.push(() => wrapper.unmount());

        await waitUntil("空书建章按钮出现", () => wrapper.find("[data-ba-first-chapter]").exists(), {timeoutMs: 10_000});
        expect(store.arrangeOpen.value).toBe(true);

        await wrapper.find("[data-ba-first-chapter]").trigger("click");
        await waitUntil("活页夹新增第一章并同步到画布与撤销栈", () => wrapper.findAll("[data-ba-chapter-col]").length === 1 && store.past.value.length === 1, {timeoutMs: 10_000});
        const xmlAfterCreate = await readFile(join(tmp, "Book", "manuscripts.binder", "binder.xml"), "utf8");
        expect(xmlAfterCreate).toContain('<chapter id="1"');

        // 撤销回到空书
        expect(await store.undo("chapter-arrange")).toBe(true);
        await waitUntil("撤销后回到空书", () => wrapper.find("[data-ba-emptybook]").exists(), {timeoutMs: 10_000});

        wrapper.unmount();
        expect(store.arrangeOpen.value).toBe(false);
    });

    it("未讲拍讲进章不触发因果网重排、编辑一拍与视角新建/删除拒收并进、整卡置空共用选中、非空删章拒收与成对删章撤销", async () => {
        await mkdir(join(tmp, "Book", "manuscripts.binder"), {recursive: true});
        await writeFile(
            join(tmp, "Book", "manuscripts.binder", "binder.xml"),
            '<binder nextId="3"><chapter id="1" title="雨夜初见"/><chapter id="2" title="旧宅密谈"/></binder>',
        );
        await writeFile(join(tmp, "Book", "manuscripts.binder", "00001-雨夜初见.md"), "第 1 章已有正文内容，不可直接删除。\n");
        await writeFile(join(tmp, "Book", "manuscripts.binder", "00002-旧宅密谈.md"), "");

        const {reads, client, other} = await setupWorld();
        const povIds = await publish(other.canon, [
            {
                ref: {kind: "record", id: "tmp:pov1"},
                after: {
                    id: "tmp:pov1",
                    kind: RECORD_IDS.perspective,
                    version: 1,
                    data: {name: "星瑕", color: "sky", order: 1},
                },
            },
            {
                ref: {kind: "record", id: "tmp:pov2"},
                after: {
                    id: "tmp:pov2",
                    kind: RECORD_IDS.perspective,
                    version: 1,
                    data: {name: "星瑾", color: "amber", order: 2},
                },
            },
            {
                ref: {kind: "record", id: "tmp:label1"},
                after: {id: "tmp:label1", kind: RECORD_IDS.label, version: 1, data: {name: "旧宅疑云", color: "indigo", hidden: false}},
            },
            {
                ref: {kind: "record", id: "tmp:label2"},
                after: {id: "tmp:label2", kind: RECORD_IDS.label, version: 1, data: {name: "姐妹", color: "rose", hidden: false}},
            },
            {
                ref: {kind: "record", id: "tmp:label3"},
                after: {id: "tmp:label3", kind: RECORD_IDS.label, version: 1, data: {name: "作者自用", color: "teal", hidden: true}},
            },
        ]);
        const pov1 = povIds["tmp:pov1"]!;
        // 隐藏的标签排在最前：圆点与名字都要跳过它
        const labels = [povIds["tmp:label3"]!, povIds["tmp:label1"]!, povIds["tmp:label2"]!];

        const ids = await publish(other.canon, [
            {
                ref: {kind: "record", id: "tmp:scene1"},
                after: {
                    id: "tmp:scene1",
                    kind: RECORD_IDS.beatScene,
                    version: 1,
                    data: {title: "檐下重逢", place: {label: "老宅廊下"}},
                },
            },
            {
                ref: {kind: "change", id: "tmp:b1"},
                after: drafts.change("tmp:b1", {kind: "chapter", chapter: "1", key: 1}, {
                    text: "星瑕在檐下收伞",
                    booked: false,
                    marks: [{kind: MARK_IDS.inScene, version: 1, scene: "tmp:scene1"}],
                    told: [{
                        source: "outline",
                        chapter: "1",
                        anchor: "星瑕在檐下收伞",
                        order: 1,
                        marks: [{kind: MARK_IDS.tellingPerspective, version: 1, perspective: pov1}],
                    }],
                }),
            },
            {
                ref: {kind: "change", id: "tmp:b2"},
                after: drafts.change("tmp:b2", {kind: "chapter", chapter: "2", key: 1}, {
                    text: "星瑾偷听门后脚步声",
                    booked: false,
                    causedBy: [{change: "tmp:b1"}],
                    marks: [{kind: MARK_IDS.labels, version: 1, labels}],
                    told: [],
                }),
            },
        ]);
        const b1 = ids["tmp:b1"]!;
        const b2 = ids["tmp:b2"]!;

        const store = createPlotBeatsSharedStore(reads, client);
        cleanups.push(() => store.dispose());

        const state = reactive<ChapterArrangePageState>({direction: "horizontal", layout: "single", sideOpen: null});
        const wrapper = mount(ChapterArrangePage, {
            props: {
                reads,
                beatsStore: store,
                state,
            },
            global: {provide: provideText(port)},
            attachTo: document.body,
        });
        cleanups.push(() => wrapper.unmount());

        await waitUntil(
            "两章与初始讲述渲染就绪",
            () => wrapper.findAll("[data-ba-chapter-col]").length === 2 && wrapper.findAll("[data-ba-row]").length === 1,
            {timeoutMs: 10_000},
        );

        // 1. 从侧栏「还没讲的拍」把 b2 讲进第 2 章：讲述修改 shapeSafe=true，不触发因果网重排（shapeVersion 不变）
        const shapeBefore = store.shapeVersion.value;
        await wrapper.find(`[data-ba-chapter-head="2"]`).trigger("click");
        const poolRow = wrapper.find(`[data-ba-pool-row="${b2}"]`);
        expect(poolRow.exists()).toBe(true);
        // 圆点只有第一个标签的颜色，几个标签的名字都要能读到
        expect(poolRow.text()).toContain("旧宅疑云、姐妹");
        expect(poolRow.text()).not.toContain("作者自用");
        const shownHue = store.beatState(MAIN_LINE)!.tags.find((t) => t.name === "旧宅疑云")!.hue;
        expect(poolRow.find("[data-ba-pool-tag-dot]").exists()).toBe(true);
        expect((poolRow.element as HTMLElement).style.getPropertyValue("--row-tag-hue")).toBe(shownHue);
        await poolRow.trigger("click");
        const quickTellBtn = wrapper.find(`[data-ba-pool-quick-tell="${b2}"]`);
        expect(quickTellBtn.exists()).toBe(true);
        await quickTellBtn.trigger("click");

        await waitUntil(
            "b2 讲进第 2 章落盘",
            () => (store.beatState(MAIN_LINE)?.tellings.some((t) => t.beatId === b2 && t.chapterId === "2") ?? false),
            {timeoutMs: 10_000},
        );
        expect(store.shapeVersion.value).toBe(shapeBefore);
        // 讲进章以后，讲述卡那一行的圆点同样跳过隐藏的标签
        await waitUntil("讲述卡画出 b2", () => wrapper.find(`[data-ba-beat="${b2}"]`).exists(), {timeoutMs: 10_000});
        expect((wrapper.find(`[data-ba-beat="${b2}"]`).element as HTMLElement).style.getPropertyValue("--row-tag-hue")).toBe(shownHue);

        // 2. 选中讲述行：共享 store 记下这一拍（因果网读同一份选中）
        const b1Row = wrapper.find(`[data-ba-beat="${b1}"]`);
        await b1Row.trigger("click");
        expect(store.selection.value?.beatId).toBe(b1);
        // 顶栏不另放“因果网”按钮：视图列表里已经有入口
        expect(wrapper.find("[data-ba-open-net]").exists()).toBe(false);

        // 3. 双击讲述行打开「编辑这一拍」窗口，核对「再讲一次到…」可见并修改一句话
        await b1Row.trigger("dblclick");
        await waitUntil("编辑一拍窗口打开", () => document.querySelector("[data-bn-edit]") !== null, {timeoutMs: 8000});
        expect(document.querySelector("[data-edit-telling-add]")).not.toBeNull();
        const textInput = document.querySelector<HTMLInputElement>("[data-bn-edit-text] input, input[data-bn-edit-text]");
        expect(textInput).not.toBeNull();
        textInput!.value = "星瑕在雨檐下收拢油纸伞";
        textInput!.dispatchEvent(new Event("input", {bubbles: true}));
        textInput!.dispatchEvent(new Event("blur", {bubbles: true}));
        await waitUntil(
            "修改一句话落盘",
            () => store.beatState(MAIN_LINE)?.beats.find((b) => b.id === b1)?.text === "星瑕在雨檐下收拢油纸伞",
            {timeoutMs: 10_000},
        );

        // 4. 选中整张卡片的卡头：按 plot.beat-editor 输出 9 / 验收 5，共用选中置空且编辑一拍窗口关闭
        const cardHead = wrapper.find("[data-ba-card-head]");
        expect(cardHead.exists()).toBe(true);
        await cardHead.trigger("click");
        await waitUntil("选整卡后共用选中置空且关窗", () => store.selection.value.beatId === null && document.querySelector("[data-bn-edit]") === null, {timeoutMs: 8000});

        // 5. 「编辑视角」窗口：新建视角 + 尝试删除在用视角 pov1 触发 perspective-in-use 并展开并进 + 合并成功
        await wrapper.find("[data-ba-pov-new]").trigger("click");
        await waitUntil("编辑视角窗口打开（新建）", () => document.querySelector("[data-ba-pov-win]") !== null, {timeoutMs: 8000});
        const povNameInput = document.querySelector<HTMLInputElement>("[data-pov-name-input] input, input[data-pov-name-input]");
        expect(povNameInput).not.toBeNull();
        povNameInput!.value = "旁白";
        povNameInput!.dispatchEvent(new Event("input", {bubbles: true}));
        await nextTick();
        const createBtn = [...document.querySelectorAll<HTMLButtonElement>("[data-ba-pov-win] button")].find((btn) => btn.textContent?.trim() === "新建");
        expect(createBtn).toBeDefined();
        expect(createBtn!.disabled).toBe(false);
        createBtn!.click();
        await waitUntil(
            "新视角落盘",
            () => (store.beatState(MAIN_LINE)?.perspectives.some((p) => p.name === "旁白") ?? false),
            {timeoutMs: 10_000},
        );

        // 打开在用视角 pov1 的编辑窗口，点「删除视角」应拒收并展开合并区
        await wrapper.find(`[data-ba-pov-edit="${pov1}"]`).trigger("click");
        await waitUntil("编辑视角窗口打开（编辑 pov1）", () => document.querySelector("[data-pov-delete-btn]") !== null, {timeoutMs: 8000});
        document.querySelector<HTMLButtonElement>("[data-pov-delete-btn]")!.click();
        await waitUntil("在用视角删除被拒并展示原因", () => document.querySelector("[data-pov-delete-refusal]") !== null, {timeoutMs: 8000});
        expect(document.querySelector("[data-pov-delete-refusal]")?.textContent).toContain("用着这个视角");
        expect(document.querySelector("[data-pov-merge-panel]")).not.toBeNull();

        // 确认合并并删除 pov1
        document.querySelector<HTMLButtonElement>("[data-pov-merge-confirm]")!.click();
        await waitUntil(
            "合并 pov1 后视角数减少且不再含 pov1",
            () => !(store.beatState(MAIN_LINE)?.perspectives.some((p) => p.id === pov1) ?? true),
            {timeoutMs: 10_000},
        );

        // 6. 章删除安全门禁与成对删章撤销：第 1 章有正文拒收 chapter-not-empty；第 2 章仅有细纲讲述可成对删除并撤销还原
        const failDel1 = await store.deleteChapterPaired("1", "chapter-arrange");
        expect(failDel1.ok).toBe(false);
        if (!failDel1.ok) expect(failDel1.reason).toContain("正文");

        const okDel2 = await store.deleteChapterPaired("2", "chapter-arrange");
        expect(okDel2.ok).toBe(true);
        await waitUntil("第 2 章与其中细纲讲述一并删除", () => (store.beatState(MAIN_LINE)?.chapters.length ?? 0) === 1 && !(store.beatState(MAIN_LINE)?.tellings.some((t) => t.chapterId === "2") ?? true), {timeoutMs: 10_000});

        // 撤销成对删章：相反顺序恢复活页夹与细纲讲述
        expect(await store.undo("chapter-arrange")).toBe(true);
        await waitUntil("撤销后第 2 章与细纲讲述一并回来", () => (store.beatState(MAIN_LINE)?.chapters.length ?? 0) === 2 && (store.beatState(MAIN_LINE)?.tellings.some((t) => t.beatId === b2 && t.chapterId === "2") ?? false), {timeoutMs: 10_000});
    });

    it("节奏带写真实字数、拍数与伏笔处数；弦上一条有节点的伏笔一行，点珠子打开那个节点；右岛接过未讲拍与构想，离开编排景时还给侧栏（输出 27 到 29）", async () => {
        await mkdir(join(tmp, "Book", "manuscripts.binder"), {recursive: true});
        await writeFile(join(tmp, "Book", "manuscripts.binder", "binder.xml"), '<binder nextId="4"><chapter id="1" title="入学"/><chapter id="2" title="打工"/><chapter id="3" title="雨夜"/></binder>');
        const {reads, client, other} = await setupWorld();
        const ids = await publish(other.canon, [
            {ref: {kind: "entry", id: "tmp:doll"}, after: drafts.foreshadow("tmp:doll", "彗的魔偶")},
            {ref: {kind: "entry", id: "tmp:egg"}, after: drafts.foreshadow("tmp:egg", "星瑾不吃煎蛋")},
        ]);
        const node = {kind: MARK_IDS.node, version: 1, foreshadow: ids["tmp:doll"]!, role: "plant"};
        await publish(other.canon, [
            {ref: {kind: "change", id: "tmp:plan"}, after: drafts.change("tmp:plan", {kind: "chapter", chapter: "2", key: 1}, {booked: false, told: [{source: "outline", chapter: "2", anchor: "埋下魔偶", marks: [node]}]})},
            {ref: {kind: "change", id: "tmp:loose"}, after: drafts.change("tmp:loose", {kind: "chapter", chapter: "3", key: 1}, {booked: false, told: []})},
        ]);

        const store = createPlotBeatsSharedStore(reads, client);
        cleanups.push(() => store.dispose());
        const counts = shallowReactive(new Map<string, ChapterWordCount>([["1", {kind: "ready", words: 1200}], ["2", {kind: "ready", words: 600}]]));
        const wanted: string[][] = [];
        const scene = shallowRef(true);
        const open = shallowRef(false);
        const island = createArrangeIsland({hosted: () => scene.value, visible: () => open.value, toggle: () => (open.value = !open.value)});
        const aside = mount(ArrangeIsland, {props: {island}, slots: {default: "本章剧情的内容"}, global: {provide: provideText(port)}, attachTo: document.body});
        cleanups.push(() => aside.unmount());
        const state = reactive<ChapterArrangePageState>({direction: "horizontal", layout: "single", sideOpen: true});
        const strands = memoryArrangeStrands();
        const wrapper = mount(ChapterArrangePage, {
            props: {reads, beatsStore: store, state, client, strands, island, chapterWords: {counts: () => counts, want: (chapters: readonly string[]) => wanted.push([...chapters]), addressOf: async () => null}},
            global: {provide: provideText(port)},
            attachTo: document.body,
        });
        cleanups.push(() => wrapper.unmount());

        // 打开时节奏带关着、伏笔收成一条，“视图”里各有一个开关；章头的字数照样写。
        await waitUntil("画布与伏笔那一条出来", () => wrapper.find("[data-ba-strands]").exists() && wrapper.find('[data-ba-chapter-head="1"]').text().includes("1,200 字"), {timeoutMs: 10_000});
        expect(wrapper.find("[data-ba-rhythm]").exists()).toBe(false);
        await waitUntil("读到一条伏笔", () => wrapper.get("[data-ba-strands-count]").text() === "1", {timeoutMs: 10_000});
        const strandsOpen = () => wrapper.get("[data-ba-strands-toggle]").attributes("aria-expanded");
        expect(strandsOpen()).toBe("false");
        await wrapper.get("[data-ba-strands-toggle]").trigger("click");
        expect(strandsOpen()).toBe("true");
        expect(strands.value.value.open).toBe(true);
        const inView = async (selector: string): Promise<HTMLElement> => {
            if (wrapper.get("[data-ba-view-btn]").attributes("aria-expanded") !== "true") await wrapper.get("[data-ba-view-btn]").trigger("click");
            await waitUntil("视图浮层打开", () => document.querySelector(selector) !== null);
            return document.querySelector<HTMLElement>(selector)!;
        };
        (await inView("[data-ba-rhythm-toggle]")).click();
        await waitUntil("节奏带打开", () => state.rhythm === true);

        const column = (id: string) => wrapper.find(`[data-ba-rhythm-chapter="${id}"]`);
        await waitUntil("节奏带与弦都出来", () => column("2").exists() && column("2").attributes("aria-label")!.includes("1 处伏笔") && wrapper.findAll("[data-fs-lane]").length === 1, {timeoutMs: 10_000});
        expect(column("1").attributes("aria-label")).toBe("第 1 章 · 已写 0 条节拍 · 未写 0 条 · 1,200 字 · 0 处伏笔");
        expect(column("2").attributes("aria-label")).toBe("第 2 章 · 已写 0 条节拍 · 未写 1 条 · 600 字 · 1 处伏笔");
        expect(column("3").attributes("aria-label")).toContain("没有正文");
        expect(wanted.at(-1)).toEqual(["1", "2", "3"]);

        // 伏笔在章列下面。
        expect(wrapper.find('[data-ba-chapter-head="1"]').text()).toContain("1,200 字");
        const strandsAfterBoard = () => Boolean(wrapper.get("[data-ba-scroll]").element.compareDocumentPosition(wrapper.get("[data-ba-strands]").element) & Node.DOCUMENT_POSITION_FOLLOWING);
        expect(strandsAfterBoard()).toBe(true);

        // 还没排上章的那一条不上弦，在构想里。
        expect(wrapper.find("[data-fs-lane-name]").text()).toContain("彗的魔偶");
        const pane = (name: string) => aside.find(`[data-ba-island-pane="${name}"]`);
        await waitUntil("右岛两页都有内容", () => pane("pool").find("[data-ba-pool-row]").exists() && pane("ideas").text().includes("星瑾不吃煎蛋"));
        expect(wrapper.find("[data-ba-pool]").exists()).toBe(false);
        expect(aside.find("[data-ba-island-tabs]").text()).toMatch(/未讲节拍\s*1.*伏笔构想\s*[12]/u);
        expect(pane("cheat").text()).toBe("本章剧情的内容");

        await wrapper.find("[data-fs-bead]").trigger("click");
        await waitUntil("抽屉打开", () => document.body.querySelector("[data-fs-drawer]") !== null);
        expect(wrapper.find("[data-fs-lane]").classes()).toContain("is-selected");

        // 关掉节奏带：章头还写着字数，照样要。
        (await inView("[data-ba-rhythm-toggle]")).click();
        await waitUntil("节奏带关掉", () => state.rhythm === false && !wrapper.find("[data-ba-rhythm]").exists());
        expect(wanted.at(-1)).toEqual(["1", "2", "3"]);
        // 不要跨章伏笔那一条；再要回来时照样展开着。
        (await inView("[data-ba-strands-show]")).click();
        await waitUntil("那一条不画", () => !wrapper.find("[data-ba-strands]").exists());
        (await inView("[data-ba-strands-show]")).click();
        await waitUntil("那一条回来", () => wrapper.find("[data-ba-strands]").exists());
        expect(strandsOpen()).toBe("true");
        // 点开关旁的文字也切换，只切一次。
        const wording = async (selector: string, words: string): Promise<HTMLElement> =>
            [...(await inView(selector)).querySelectorAll<HTMLElement>("span")].find((part) => part.childElementCount === 0 && part.textContent === words)!;
        (await wording("[data-ba-rhythm-toggle]", "节奏带")).click();
        await waitUntil("点文字打开节奏带", () => state.rhythm === true && wrapper.find("[data-ba-rhythm]").exists());
        (await wording("[data-ba-rhythm-toggle]", "节奏带")).click();
        await waitUntil("点文字关掉节奏带", () => state.rhythm === false);
        (await wording("[data-ba-strands-show]", "跨章伏笔")).click();
        await waitUntil("点文字去掉伏笔", () => state.strands === false && !wrapper.find("[data-ba-strands]").exists());
        (await wording("[data-ba-strands-show]", "跨章伏笔")).click();
        await waitUntil("点文字要回伏笔", () => state.strands === true && wrapper.find("[data-ba-strands]").exists());

        // 离开编排景：侧栏照作者原来的选择回到标签页里。
        scene.value = false;
        await waitUntil("侧栏回来", () => wrapper.find("[data-ba-pool]").exists());
        expect(pane("pool").find("[data-ba-pool]").exists()).toBe(false);
        expect(state.sideOpen).toBe(true);
        // IDE 里伏笔同样在章列下面，只有一份，弦与开合照旧。
        expect(wrapper.findAll("[data-ba-strands]")).toHaveLength(1);
        expect(strandsAfterBoard()).toBe(true);
        expect(wrapper.findAll("[data-fs-lane]")).toHaveLength(1);
        await wrapper.get("[data-ba-strands-toggle]").trigger("click");
        expect(strands.value.value.open).toBe(false);
        // 换成纵排：弦对不上章列，记着展开也收着打开；在那里展开不改记着的。
        strands.set({open: true});
        await waitUntil("横排展开", () => strandsOpen() === "true");
        (await inView('[data-ba-dir-choice] [data-value="vertical"]')).click();
        await waitUntil("纵排", () => state.direction === "vertical");
        await waitUntil("纵排里收着", () => strandsOpen() === "false");
        expect(strands.value.value.open).toBe(true);

        wrapper.unmount();
        expect(island.page.value).toBeNull();
        expect(wanted.at(-1)).toEqual([]);
    });

    /** 30 章、一条从第 1 章埋到第 25 章的伏笔、第 1 章有一位视角的一拍；`updated` 记下重画过的组件。 */
    async function longBook(state: ChapterArrangePageState) {
        const chapters = Array.from({length: 30}, (_, at) => String(at + 1));
        await mkdir(join(tmp, "Book", "manuscripts.binder"), {recursive: true});
        await writeFile(join(tmp, "Book", "manuscripts.binder", "binder.xml"), `<binder nextId="31">${chapters.map((id) => `<chapter id="${id}" title="章${id}"/>`).join("")}</binder>`);
        const {reads, client, other} = await setupWorld();
        const ids = await publish(other.canon, [
            {ref: {kind: "entry", id: "tmp:doll"}, after: drafts.foreshadow("tmp:doll", "彗的魔偶")},
            {ref: {kind: "record", id: "tmp:pov"}, after: {id: "tmp:pov", kind: RECORD_IDS.perspective, version: 1, data: {name: "星瑕", color: "sky", order: 1}}},
        ]);
        const tell = async (...where: string[]): Promise<unknown> => publish(other.canon, where.map((chapter) => ({
            ref: {kind: "change" as const, id: `tmp:c${chapter}`},
            after: drafts.change(`tmp:c${chapter}`, {kind: "chapter", chapter, key: 1}, {
                text: `第 ${chapter} 章的一拍`,
                booked: false,
                told: [{source: "outline", chapter, anchor: `埋在 ${chapter}`, marks: [
                    {kind: MARK_IDS.node, version: 1, foreshadow: ids["tmp:doll"]!, role: "plant"},
                    {kind: MARK_IDS.tellingPerspective, version: 1, perspective: ids["tmp:pov"]!},
                ]}],
            }),
        })));
        await tell("1", "25");
        const store = createPlotBeatsSharedStore(reads, client);
        cleanups.push(() => store.dispose());
        const updated: (string | undefined)[] = [];
        const wrapper = mount(ChapterArrangePage, {
            props: {reads, beatsStore: store, state: reactive(state), client, strands: memoryArrangeStrands({open: true})},
            global: {
                provide: provideText(port),
                mixins: [{updated(this: {$options: {__name?: string}}) {
                    updated.push(this.$options.__name);
                }}],
            },
            attachTo: document.body,
        });
        cleanups.push(() => wrapper.unmount());
        await waitUntil("画布、节奏带与弦都出来", () => wrapper.findAll("[data-fs-bead]").length === 2 && (state.layout === "lanes" || wrapper.find("[data-ba-rhythm-chapter]").exists()), {timeoutMs: 10_000});
        const board = wrapper.get("[data-ba-scroll]");
        const scrollTo = async (x: number): Promise<void> => {
            board.element.scrollLeft = x;
            await board.trigger("scroll");
        };
        const moved = () => [...new Set(wrapper.findAll<HTMLElement>(".ast-plane, .arh-plane").map((plane) => plane.element.style.transform))];
        const beadX = () => wrapper.findAll<HTMLElement>("[data-fs-bead]").map((item) => Number.parseFloat(item.element.style.left));
        return {wrapper, tell, scrollTo, moved, beadX, updated};
    }

    it("单轴横滚：节奏带与弦跟着平移，当前章跟着变；画布自己不必每一帧重画（输出 27、28）", async () => {
        const {wrapper, scrollTo, moved, beadX, updated} = await longBook({direction: "horizontal", layout: "single", sideOpen: false, rhythm: true});
        const beads = beadX();
        await scrollTo(40);
        updated.length = 0;
        for (const x of [80, 120, 160, 200, 240, 280]) {
            await scrollTo(x);
            expect(moved()).toEqual([`translate3d(-${String(x)}px, 0, 0)`]);
        }
        // 画布的模板大多在分栏的插槽里，由 Splitter 画：它也不能动。
        expect(updated).not.toContain("StoryBeatArrange");
        expect(updated).not.toContain("Splitter");
        const here = () => wrapper.get("[data-ba-jump]").text();
        const at = here();
        await scrollTo(318 * 20);
        expect(here()).not.toBe(at);
        expect(wrapper.find('[data-ba-chapter-col="21"]').exists()).toBe(true);
        expect(beadX()).toEqual(beads);
    });

    it("多视角：不画节奏带，伏笔收着打开；展开后弦按矩阵的章列对齐，中间一章多了一拍、章列变宽后跟着挪，横滚照样平移（输出 27、28）", async () => {
        const {wrapper, tell, scrollTo, moved, beadX} = await longBook({direction: "horizontal", layout: "lanes", sideOpen: false, rhythm: true});
        expect(wrapper.find("[data-ba-rhythm]").exists()).toBe(false);
        const toggle = wrapper.get("[data-ba-strands-toggle]");
        expect(toggle.attributes("aria-expanded")).toBe("false");
        await toggle.trigger("click");
        expect(toggle.attributes("aria-expanded")).toBe("true");
        const before = beadX()[1]!;
        // 第 2 章原来是空的，空章窄；讲进一拍以后同有卡的章一样宽。
        await tell("2");
        await waitUntil("第三章被变宽的第二章推开", () => beadX().length === 3 && beadX()[2]! > before);
        await scrollTo(200);
        expect(moved()).toEqual(["translate3d(-200px, 0, 0)"]);

        // 在多视角里展开只管这一次：回单轴照记着的展开，再切进来仍是收着的。
        const opened = () => wrapper.get("[data-ba-strands-toggle]").attributes("aria-expanded");
        const arrange = async (layout: "single" | "lanes"): Promise<void> => {
            if (wrapper.get("[data-ba-view-btn]").attributes("aria-expanded") !== "true") await wrapper.get("[data-ba-view-btn]").trigger("click");
            const choice = `[data-ba-layout-choice] [data-value="${layout}"]`;
            await waitUntil("视图浮层打开", () => document.querySelector(choice) !== null);
            document.querySelector<HTMLElement>(choice)!.click();
        };
        expect(opened()).toBe("true");
        await arrange("single");
        await waitUntil("单轴", () => wrapper.find("[data-ba-chapter-col]").exists());
        expect(opened()).toBe("true");
        await arrange("lanes");
        await waitUntil("回到多视角", () => !wrapper.find("[data-ba-chapter-col]").exists());
        await waitUntil("又是收着的", () => opened() === "false");
    });

    it("挑章：筛的时候不分大小写；选卷名那一行选中这一卷的第一章，当前章与焦点跟过去（输出 22）", async () => {
        await mkdir(join(tmp, "Book", "manuscripts.binder"), {recursive: true});
        await writeFile(join(tmp, "Book", "manuscripts.binder", "binder.xml"), '<binder nextId="4"><group title="Dawn"><chapter id="1" title="入学"/><chapter id="2" title="打工"/></group><group title="Dusk"><chapter id="3" title="雨夜"/></group></binder>');
        const {reads, client} = await setupWorld();
        const store = createPlotBeatsSharedStore(reads, client);
        cleanups.push(() => store.dispose());
        const wrapper = mount(ChapterArrangePage, {
            props: {reads, beatsStore: store, state: reactive<ChapterArrangePageState>({direction: "horizontal", layout: "single", sideOpen: false})},
            global: {provide: provideText(port)},
            attachTo: document.body,
        });
        cleanups.push(() => wrapper.unmount());
        await waitUntil("三章出来", () => wrapper.findAll("[data-ba-chapter-col]").length === 3, {timeoutMs: 10_000});
        const here = () => wrapper.get("[data-ba-jump]").text();
        await wrapper.get('[data-ba-chapter-head="3"]').trigger("click");
        expect(here()).toContain("第 3 章");

        await wrapper.get("[data-ba-jump]").trigger("click");
        const options = () => [...document.querySelectorAll<HTMLElement>('[role="option"]')];
        await waitUntil("两卷三章都列出来", () => options().length === 5);
        const box = document.querySelector<HTMLInputElement>('input[role="combobox"]')!;
        box.value = "dawn";
        box.dispatchEvent(new Event("input", {bubbles: true}));
        await waitUntil("只剩第一卷和它的两章", () => options().length === 3);
        expect(options()[0]!.textContent).toContain("Dawn");
        options()[0]!.click();
        await waitUntil("当前章换成第 1 章", () => here().includes("第 1 章"));
        await waitUntil("焦点到第 1 章的列头", () => document.activeElement?.getAttribute("data-ba-chapter-head") === "1");
        expect(wrapper.get('[data-ba-chapter-col="1"]').classes()).toContain("is-head-selected");
        expect(wrapper.get('[data-ba-chapter-col="3"]').classes()).not.toContain("is-head-selected");
    });
});
