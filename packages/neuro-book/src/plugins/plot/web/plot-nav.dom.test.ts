/** 侧栏“剧情”分节（docs/specs/plot/author-ui.md 输出 1）：声明、计数与五行现状接在进程内的真实世界服务上；组件的点击、当前页与空态。 */

import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {mount} from "@vue/test-utils";
import {afterEach, beforeEach, describe, expect, it} from "vitest";
import {ref} from "vue";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {definitionAt} from "nbook/manifest";
import {STORY_VIEW_CONTAINER} from "nbook/plugins/canon/shared/contracts";
import {canonNodeWorld} from "nbook/plugins/canon/testing/node-world";
import type {CanonNodeWorld} from "nbook/plugins/canon/testing/node-world";
import {pageStandIn} from "nbook/plugins/canon/testing/page-stand-in";
import {publish} from "nbook/plugins/canon/testing/world-fixtures";
import {canonCatalogs} from "nbook/plugins/canon/web/text";
import {storageBackendPlugin} from "nbook/plugins/storage/backend/plugin";
import {descriptor as storageDescriptor} from "nbook/plugins/storage/plugin";
import type {ViewContext} from "nbook/plugins/workbench/web/contracts";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {plotProjectPlugin} from "../backend/plugin";
import {descriptor} from "../plugin";
import {addRow, drafts} from "../testing/world";
import PlotNavView from "./components/PlotNavView.vue";
import type {AuditStats} from "./nav-items";
import {CAUSAL_NET_PAGE, DECISIONS_PAGE, GOALS_PAGE, OPEN_CAUSAL_NET_COMMAND, OPEN_DECISIONS_COMMAND, OPEN_GOALS_COMMAND, PLOT_NAV_VIEW, plotBrowserPlugin} from "./plugin";
import {plotCatalogs} from "./text";

const port = testTextPort("zh-CN", {"nbook.canon": canonCatalogs, "nbook.plot": plotCatalogs});

let tmp: string;
let venue: CanonNodeWorld | null = null;
const cleanups: Array<() => void> = [];

beforeEach(async () => {
    tmp = await createTestTmpRoot("neuro-book-plot", "plot-nav");
    await mkdir(join(tmp, "Book", "manuscripts.binder"), {recursive: true});
    await writeFile(join(tmp, "Book", "manuscripts.binder", "binder.xml"), '<binder nextId="2"><chapter id="1" title="入学"/></binder>');
});

afterEach(async () => {
    for (const cleanup of cleanups.splice(0)) cleanup();
    await venue?.close();
    venue = null;
    await rm(tmp, {recursive: true, force: true});
    document.body.innerHTML = "";
});

const notes = (wrapper: ReturnType<typeof mount>): string[] => wrapper.findAll("[data-plot-nav-note]").map((note) => note.text());
const IDLE = ["理清各条节拍的前因后果", "把节拍排进各章", "记下尚未拍板的剧情约束", "按历法核对事件先后", "记录埋下与回收的伏笔", "核对角色知情范围与误信", "汇总各人物当前行动目标"];

describe("接在世界服务上", () => {
    it("新书都写说明句、没有计数；别处写入以后，看得见的分节换成现状，待定进标题的计数", async () => {
        venue = await canonNodeWorld(tmp, {project: [definitionAt("project", storageDescriptor, storageBackendPlugin), definitionAt("project", descriptor, plotProjectPlugin)]});
        const standIn = pageStandIn();
        await venue.window("mine", [standIn.plugin, definitionAt("browser", descriptor, plotBrowserPlugin)]);
        const other = await venue.window("other");
        const {declaration, implementation} = standIn.view(PLOT_NAV_VIEW);
        expect(declaration).toMatchObject({container: STORY_VIEW_CONTAINER, location: "sidebar", order: 0, weight: 3.5, collapsed: false, layout: "scroll"});

        const context: ViewContext = {id: PLOT_NAV_VIEW, generation: 1, visible: ref(true), location: ref("sidebar")};
        const wrapper = mount(await implementation.load(), {props: {context}, global: {provide: provideText(port)}, attachTo: document.body});
        cleanups.push(() => wrapper.unmount());
        await waitUntil("入口出来", () => wrapper.findAll("[data-plot-nav-item]").length === 7);
        expect(wrapper.findAll("[data-plot-nav-item]").map((item) => item.attributes("aria-label"))).toEqual(["因果网", "章节编排", "待定与约束", "时间轴", "伏笔账本", "谁知道什么", "目标表"]);
        expect(notes(wrapper)).toEqual(IDLE);
        expect(implementation.badge!()).toBeNull();

        const ids = await publish(other.canon, [
            {ref: {kind: "entry", id: "tmp:xia"}, after: drafts.person("tmp:xia", "星瑕")},
            {ref: {kind: "entry", id: "tmp:brother"}, after: drafts.point("tmp:brother", "哥哥就是星瑕", "tmp:xia")},
            {ref: {kind: "entry", id: "tmp:goal"}, after: drafts.goal("tmp:goal", "不让妹妹发现", "tmp:xia")},
            {ref: {kind: "entry", id: "tmp:doll"}, after: drafts.foreshadow("tmp:doll", "彗的魔偶")},
        ]);
        await publish(other.canon, [{ref: {kind: "change", id: "tmp:c1"}, after: drafts.change("tmp:c1", {kind: "chapter", chapter: "1", key: 1}, {patches: [addRow(ids["tmp:xia"]!, ids["tmp:brother"]!, {程度: "misbelieves", 他以为的: "不是"})]})}]);
        await publish(other.canon, [{ref: {kind: "decision", id: "tmp:d"}, after: {id: "tmp:d", text: "父母什么时候回来", status: "pending", about: [{kind: "entry", id: ids["tmp:brother"]!}], hints: []}}]);
        await waitUntil("五行核查都是现状", () => notes(wrapper).slice(2).every((note) => /\d/u.test(note)), {timeoutMs: 10_000});
        expect(notes(wrapper)).toEqual(["1 条节拍的前因后果", "把节拍排进各章", "1 条待定", "1 条节拍待落格", "1 条未回收", "1 个秘密 · 1 处角色误信", "1 项人物阶段目标"]);
        await waitUntil("章节编排写出真实章数", () => wrapper.findAll("[data-plot-nav-canvas-count]").map((count) => count.text()).join("|") === "1 条节拍|1 章");
        expect(implementation.badge!()).toBe(1);
    });
});

describe("分节的内容", () => {
    const stats: AuditStats = {timeline: null, ledger: null, secrets: null, goals: null, decisions: {pending: 3, overdue: 1, decided: 0}};
    const show = (props: Partial<InstanceType<typeof PlotNavView>["$props"]> = {}) => {
        const wrapper = mount(PlotNavView, {props: {stats, bound: true, activePage: "", ...props}, global: {provide: provideText(port)}, attachTo: document.body});
        cleanups.push(() => wrapper.unmount());
        return wrapper;
    };

    it("点入口交它的命令；每一行另有“在右侧分屏打开”，交页面 id，不连带打开那一行", async () => {
        const wrapper = show();
        await wrapper.get('[data-plot-nav-item="causal-net"]').trigger("click");
        await wrapper.get('[data-plot-nav-item="goals"]').trigger("click");
        expect(wrapper.emitted("open")).toEqual([[OPEN_CAUSAL_NET_COMMAND], [OPEN_GOALS_COMMAND]]);
        expect(wrapper.findAll("[data-plot-nav-aside]")).toHaveLength(7);
        const aside = wrapper.get('[data-plot-nav-aside="goals"]');
        expect(aside.attributes("aria-label") ?? aside.attributes("title")).toBe("在右侧分屏打开目标表");
        await aside.trigger("click");
        await wrapper.get('[data-plot-nav-aside="causal-net"]').trigger("click");
        expect(wrapper.emitted("open-aside")).toEqual([[GOALS_PAGE], [CAUSAL_NET_PAGE]]);
        expect(wrapper.emitted("open")).toHaveLength(2);
    });

    it("活动页对应的一项、也只有它，标成当前页；换页跟着走", async () => {
        const wrapper = show({activePage: DECISIONS_PAGE});
        const current = () => wrapper.findAll('[aria-current="page"]').map((item) => item.attributes("data-plot-nav-item"));
        expect(current()).toEqual(["decisions"]);
        await wrapper.setProps({activePage: ""});
        expect(current()).toEqual([]);
    });

    it("只有有数的画行尾的数；待定那一条直接写出超期几条，用警告色；没有超期时是常态", async () => {
        const wrapper = show();
        const counts = wrapper.findAll("[data-plot-nav-count]");
        expect(counts.map((count) => count.text())).toEqual(["3"]);
        expect(counts[0]!.attributes("data-warning")).toBe("");
        const row = () => wrapper.get('[data-plot-nav-item="decisions"]').element.closest<HTMLElement>("[data-warning]");
        expect(row()?.textContent).toContain("1 条已超期");
        await wrapper.setProps({stats: {...stats, decisions: {pending: 0, overdue: 0, decided: 2}}});
        expect(row()).toBeNull();
        expect(wrapper.findAll("[data-plot-nav-count]")).toHaveLength(0);
    });

    it("章节编排的小图按各章真实的拍数排格，写了的是实的", () => {
        const wrapper = show({arrange: {chapters: 149, columns: [{beats: 13, written: 9}, {beats: 2, written: 0}, {beats: 3, written: 3}]}});
        const columns = new Map<string, boolean[]>();
        for (const cell of wrapper.findAll('[data-plot-nav-item="arrange"] rect')) columns.set(cell.attributes("x")!, [...(columns.get(cell.attributes("x")!) ?? []), cell.classes().includes("plot-nav__cell--written")]);
        expect([...columns.values()].map((cells) => [cells.length, cells.filter(Boolean).length])).toEqual([[7, 4], [1, 0], [2, 2]]);
        expect(wrapper.findAll("[data-plot-nav-canvas-count]").map((count) => count.text())).toEqual(["", "149 章"]);
    });

    it("收成标题行：头上留“剧情”与三个直达入口，点了打开主画布；展开时没有这几个入口", async () => {
        const title = document.createElement("span");
        const end = document.createElement("div");
        document.body.append(title, end);
        const wrapper = show({headSlots: {title, end}, collapsed: true});
        const quick = () => [...end.querySelectorAll<HTMLButtonElement>("[data-plot-nav-quick-item]")];
        expect(title.textContent).toBe("剧情");
        expect(quick().map((item) => item.textContent)).toEqual(["因果网", "编排", "待定 3"]);
        quick()[0]!.click();
        quick()[2]!.click();
        expect(wrapper.emitted("open")).toEqual([[OPEN_CAUSAL_NET_COMMAND], [OPEN_DECISIONS_COMMAND]]);
        await wrapper.setProps({collapsed: false});
        expect(quick()).toHaveLength(0);
    });

    it("没有打开作品：只有一句话，没有点了没用的入口", () => {
        const wrapper = show({bound: false});
        expect(wrapper.text()).toBe("打开作品后可用");
        expect(wrapper.findAll("button")).toHaveLength(0);
    });
});
