/**
 * 伏笔脉络轴与目标表两页（docs/specs/plot/author-ui.md 输出 10 到 15）接在进程内的真实世界服务与剧情项目入口上。
 */

import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {mount} from "@vue/test-utils";
import {afterEach, beforeEach, describe, expect, it} from "vitest";
import {reactive} from "vue";
import type {Component} from "vue";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {definitionAt} from "nbook/manifest";
import {canonNodeWorld} from "nbook/plugins/canon/testing/node-world";
import type {CanonNodeWorld} from "nbook/plugins/canon/testing/node-world";
import {pageStandIn} from "nbook/plugins/canon/testing/page-stand-in";
import {publish} from "nbook/plugins/canon/testing/world-fixtures";
import {canonCatalogs} from "nbook/plugins/canon/web/text";
import type {EditorPageContext} from "nbook/plugins/editor/web/pages";
import {storageBackendPlugin} from "nbook/plugins/storage/backend/plugin";
import {descriptor as storageDescriptor} from "nbook/plugins/storage/plugin";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {plotProjectPlugin} from "../backend/plugin";
import {descriptor} from "../plugin";
import {MARK_IDS} from "../shared/declarations";
import {drafts} from "../testing/world";
import type {GoalsPageState, LedgerPageState} from "./pages";
import {GOALS_PAGE, LEDGER_PAGE, plotBrowserPlugin} from "./plugin";
import {plotCatalogs} from "./text";

const port = testTextPort("zh-CN", {"nbook.canon": canonCatalogs, "nbook.plot": plotCatalogs});

let tmp: string;
let venue: CanonNodeWorld | null = null;
const cleanups: Array<() => void> = [];

beforeEach(async () => {
    tmp = await createTestTmpRoot("neuro-book-plot", "tables-pages");
    await mkdir(join(tmp, "Book", "manuscripts.binder"), {recursive: true});
    await writeFile(join(tmp, "Book", "manuscripts.binder", "binder.xml"), '<binder nextId="4"><chapter id="1" title="入学"/><chapter id="2" title="打工"/><chapter id="3" title="雨夜"/></binder>');
});

afterEach(async () => {
    for (const cleanup of cleanups.splice(0)) cleanup();
    await venue?.close();
    venue = null;
    await rm(tmp, {recursive: true, force: true});
    document.body.innerHTML = "";
});

async function setup() {
    venue = await canonNodeWorld(tmp, {project: [definitionAt("project", storageDescriptor, storageBackendPlugin), definitionAt("project", descriptor, plotProjectPlugin)]});
    const standIn = pageStandIn();
    await venue.window("mine", [standIn.plugin, definitionAt("browser", descriptor, plotBrowserPlugin)]);
    const other = await venue.window("other");
    const open = async <State extends object>(id: string) => {
        const page = standIn.page<State>(id);
        const component: Component = await page.load();
        const context: EditorPageContext<State> = {recent: [], state: reactive(page.initialState!(undefined)) as State};
        const wrapper = mount(component, {props: {context}, global: {provide: provideText(port)}, attachTo: document.body});
        cleanups.push(() => wrapper.unmount());
        return {wrapper, state: context.state};
    };
    return {other, open};
}

describe("伏笔脉络轴", () => {
    it("一行一条丝弦：打算写的节点画虚线珠子，状态写到哪一步；没节点的进待排；搜索只留含搜索词的；按人物看按关联的人分组", async () => {
        const {other, open} = await setup();
        const people = await publish(other.canon, [{ref: {kind: "entry", id: "tmp:xia"}, after: drafts.person("tmp:xia", "星瑕")}]);
        const xia = people["tmp:xia"]!;
        const ids = await publish(other.canon, [
            {ref: {kind: "entry", id: "tmp:doll"}, after: drafts.foreshadow("tmp:doll", "彗的魔偶", {相关: [{id: xia}]})},
            {ref: {kind: "entry", id: "tmp:egg"}, after: drafts.foreshadow("tmp:egg", "星瑾不吃煎蛋")},
            {ref: {kind: "entry", id: "tmp:gone"}, after: drafts.foreshadow("tmp:gone", "放弃的线", {意图: "dropped"})},
        ]);
        const node = {kind: MARK_IDS.node, version: 1, foreshadow: ids["tmp:doll"]!, role: "plant"};
        await publish(other.canon, [{ref: {kind: "change", id: "tmp:plan"}, after: drafts.change("tmp:plan", {kind: "chapter", chapter: "2", key: 1}, {booked: false, told: [{source: "outline", chapter: "2", anchor: "埋下魔偶", marks: [node]}]})}]);
        const {wrapper, state} = await open<LedgerPageState>(LEDGER_PAGE);
        // 缺省位置是最新一章（第 3 章）末尾；放到第 1 章末尾，第 2 章的计划还在后面。
        state.position = "1:end";
        const lane = (name: string) => wrapper.findAll("[data-fs-lane]").find((item) => item.text().includes(name))!;
        await waitUntil("脉络轴出来", () => wrapper.findAll("[data-fs-lane]").length === 3 && lane("彗的魔偶")?.find("[data-fs-bead]").exists() === true, {timeoutMs: 10_000});

        const doll = lane("彗的魔偶");
        expect(doll.findAll("[data-fs-bead]")).toHaveLength(1);
        expect(doll.find("[data-fs-bead]").attributes("aria-label")).toBe("第 2 章埋下，打算写");
        expect(doll.find("[data-fs-bead]").attributes("data-fs-written")).toBe("false");
        expect(doll.find("[data-fs-status]").text()).toBe("打算第 2 章埋下");
        expect(lane("星瑾不吃煎蛋").find("[data-fs-status]").text()).toBe("还没埋");
        expect(lane("放弃的线").attributes("data-fs-tone")).toBe("dropped");
        expect(wrapper.find("[data-fs-now]").text()).toBe("第 1 章");
        // 煎蛋一个节点都没有：在待排里；放弃的不进待排。
        expect(wrapper.find("[data-fs-unplaced-count]").text()).toBe("1");

        state.query = "魔偶";
        await waitUntil("只剩魔偶", () => wrapper.findAll("[data-fs-lane]").length === 1);
        state.query = "没有这样的线";
        await waitUntil("筛空了", () => wrapper.find("[data-fs-filtered]").exists());
        await wrapper.find("[data-fs-filtered] button").trigger("click");
        expect(state.query).toBe("");

        // 工具条在 canon 的页头里，页头是异步组件，冷启动时比脉络轴晚出来。
        const personLens = () => wrapper.findAll('[data-fs-lens] [role="radio"]').find((radio) => radio.text() === "按人物");
        await waitUntil("工具条出来", () => personLens() !== undefined);
        await personLens()!.trigger("click");
        expect(state.lens).toBe("person");
        await waitUntil("按人物分组", () => wrapper.findAll("[data-fs-group]").length === 2);
        const groups = wrapper.findAll("[data-fs-group]");
        expect(groups[0]!.attributes("data-fs-group")).toBe(xia);
        expect(groups[0]!.text()).toContain("星瑕");
        expect(groups[0]!.findAll("[data-fs-lane]").map((item) => item.find("[data-fs-lane-name]").text())).toEqual(["彗的魔偶"]);
        expect(groups[1]!.text()).toContain("没关联人物");
    });
});

describe("目标表", () => {
    it("主要角色一组一组；缺省只列进行与受挫的，打开开关多出达成的；按人筛；收起一组", async () => {
        const {other, open} = await setup();
        const ids = await publish(other.canon, [
            {ref: {kind: "entry", id: "tmp:xia"}, after: drafts.person("tmp:xia", "星瑕")},
            {ref: {kind: "entry", id: "tmp:jin"}, after: drafts.person("tmp:jin", "星瑾")},
        ]);
        const goals = await publish(other.canon, [
            {ref: {kind: "entry", id: "tmp:hide"}, after: drafts.goal("tmp:hide", "不让妹妹发现", ids["tmp:xia"]!)},
            {ref: {kind: "entry", id: "tmp:cake"}, after: drafts.goal("tmp:cake", "吃到蛋糕", ids["tmp:xia"]!, {状态: "achieved"})},
        ]);
        await publish(other.canon, [{ref: {kind: "entry", id: "tmp:find"}, after: drafts.goal("tmp:find", "查出哥哥在瞒什么", ids["tmp:jin"]!, {状态: "blocked", 冲突: [{id: goals["tmp:hide"]!}]})}]);
        const {wrapper, state} = await open<GoalsPageState>(GOALS_PAGE);
        await waitUntil("目标表出来", () => wrapper.findAll("[data-goal-group]").length === 2, {timeoutMs: 10_000});
        expect(wrapper.findAll("[data-goal]").map((goal) => goal.text())).toEqual([
            expect.stringContaining("不让妹妹发现"),
            expect.stringContaining("查出哥哥在瞒什么"),
        ]);
        expect(wrapper.text()).toContain("冲突 · 星瑕「不让妹妹发现」");
        expect(wrapper.text()).toContain("出场以后没动过");

        state.finished = true;
        await waitUntil("多出达成的", () => wrapper.text().includes("吃到蛋糕"));
        state.holder = ids["tmp:jin"]!;
        await waitUntil("只剩星瑾", () => wrapper.findAll("[data-goal-group]").length === 1);
        await wrapper.find("[data-goal-group] [aria-expanded]").trigger("click");
        expect(state.collapsed).toEqual([ids["tmp:jin"]!]);
        expect(wrapper.findAll("[data-goal]")).toHaveLength(0);
    });
});
