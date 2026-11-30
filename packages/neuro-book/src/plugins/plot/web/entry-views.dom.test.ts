/**
 * 条目页上剧情的视图标签与附加分页（docs/specs/plot/author-ui.md 输出 16 到 19）接在进程内的真实世界服务、剧情项目入口与 canon 的
 * 条目页上：知道什么、目标与态度、知识点三个模块的分页按默认版式画各自的视图标签，下面一节“字段”是这个模块的通用字段表；
 * 人物另有“经历”。
 */

import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {mount} from "@vue/test-utils";
import {afterEach, beforeEach, describe, expect, it} from "vitest";
import {reactive} from "vue";
import type {Component} from "vue";

import type {Entry} from "@notnotype/nb-canon";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {definitionAt} from "nbook/manifest";
import {canonNodeWorld} from "nbook/plugins/canon/testing/node-world";
import type {CanonNodeWorld} from "nbook/plugins/canon/testing/node-world";
import {pageStandIn} from "nbook/plugins/canon/testing/page-stand-in";
import {publish} from "nbook/plugins/canon/testing/world-fixtures";
import {ENTRY_PAGE} from "nbook/plugins/canon/web/commands";
import type {EntryPageState} from "nbook/plugins/canon/web/entry-page";
import {canonCatalogs} from "nbook/plugins/canon/web/text";
import type {EditorPageContext} from "nbook/plugins/editor/web/pages";
import {storageBackendPlugin} from "nbook/plugins/storage/backend/plugin";
import {descriptor as storageDescriptor} from "nbook/plugins/storage/plugin";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {plotProjectPlugin} from "../backend/plugin";
import {descriptor} from "../plugin";
import {addRow, drafts, present} from "../testing/world";
import {plotBrowserPlugin} from "./plugin";
import {plotCatalogs} from "./text";

const port = testTextPort("zh-CN", {"nbook.canon": canonCatalogs, "nbook.plot": plotCatalogs});

let tmp: string;
let venue: CanonNodeWorld | null = null;
const cleanups: Array<() => void> = [];

beforeEach(async () => {
    tmp = await createTestTmpRoot("neuro-book-plot", "entry-views");
    await mkdir(join(tmp, "Book", "manuscripts.binder"), {recursive: true});
    await writeFile(join(tmp, "Book", "manuscripts.binder", "binder.xml"), '<binder nextId="3"><chapter id="1" title="入学"/><chapter id="2" title="打工"/></binder>');
});

afterEach(async () => {
    for (const cleanup of cleanups.splice(0)) cleanup();
    await venue?.close();
    venue = null;
    await rm(tmp, {recursive: true, force: true});
    document.body.innerHTML = "";
});

/** 剧情的人物，另启用 canon 的人物类型（“经历”要它）与态度。 */
function person(id: string, name: string, attitudes: readonly Record<string, unknown>[] = []): Entry {
    const base = drafts.person(id, name);
    return {...base, init: {...base.init, data: {
        ...base.init.data,
        character: {type: "nbook.canon.person", version: 1, enabled: true, fields: {外观: null, 状态: null, 态度: null}},
        att: {type: "nbook.plot.attitude", version: 1, enabled: true, fields: {态度: attitudes}},
    }}};
}

/** 一行的几格（程度、名字、那句话、来处；没有的是空串）。 */
const cellsOf = (row: ReturnType<ReturnType<typeof mount>["find"]>, names: readonly string[]): string[] => names.map((name) => {
    const cell = row.find(`[data-cell="${name}"]`);
    return cell.exists() ? cell.text() : "";
});
const tabNames = (wrapper: ReturnType<typeof mount>): string[] => wrapper.findAll('[role="tab"]').map((tab) => tab.text().replace(/\s+/gu, " ").trim());
const pick = async (wrapper: ReturnType<typeof mount>, name: string): Promise<void> => {
    await wrapper.findAll('[role="tab"]').find((tab) => tab.text().trim() === name)!.trigger("click");
};

/** 星瑕知道“哥哥就是星瑕”（第 1 章早餐时，星瑾也在场）；星瑾信错了；星瑾对星瑕的态度起因是这个秘密；星瑕有一个目标。 */
async function setup() {
    venue = await canonNodeWorld(tmp, {project: [definitionAt("project", storageDescriptor, storageBackendPlugin), definitionAt("project", descriptor, plotProjectPlugin)]});
    const standIn = pageStandIn();
    await venue.window("mine", [standIn.plugin, definitionAt("browser", descriptor, plotBrowserPlugin)]);
    const other = await venue.window("other");
    const ids = await publish(other.canon, [
        {ref: {kind: "entry", id: "tmp:xia"}, after: person("tmp:xia", "星瑕")},
        {ref: {kind: "entry", id: "tmp:hui"}, after: person("tmp:hui", "彗")},
        {ref: {kind: "entry", id: "tmp:brother"}, after: drafts.point("tmp:brother", "哥哥就是星瑕", "tmp:xia")},
        {ref: {kind: "entry", id: "tmp:alive"}, after: drafts.point("tmp:alive", "父母没有死", null, {保密: "topSecret"})},
    ]);
    const more = await publish(other.canon, [
        {ref: {kind: "entry", id: "tmp:jin"}, after: person("tmp:jin", "星瑾", [{id: ids["tmp:xia"]!, 态度: "还在生气", 起因: {ref: ids["tmp:brother"]!}, 称呼: "哥哥"}])},
        {ref: {kind: "entry", id: "tmp:goal"}, after: drafts.goal("tmp:goal", "不让妹妹发现", ids["tmp:xia"]!)},
    ]);
    const all = {...ids, ...more};
    await publish(other.canon, [{ref: {kind: "change", id: "tmp:c1"}, after: drafts.change("tmp:c1", {kind: "chapter", chapter: "1", key: 1}, {text: "早餐", cast: [present(all["tmp:xia"]!), present(all["tmp:jin"]!)], patches: [
        addRow(all["tmp:xia"]!, all["tmp:brother"]!, {程度: "knows", 怎么知道: "witnessed"}),
        addRow(all["tmp:jin"]!, all["tmp:brother"]!, {程度: "misbelieves", 他以为的: "哥哥在外地"}),
    ]})}]);
    const page = standIn.page<EntryPageState>(ENTRY_PAGE);
    const component: Component = await page.load();
    const open = (id: string): ReturnType<typeof mount> => {
        const context: EditorPageContext<EntryPageState> = {recent: [], arg: id, state: reactive(page.initialState!(id))};
        const wrapper = mount(component, {props: {context}, global: {provide: provideText(port)}, attachTo: document.body});
        cleanups.push(() => wrapper.unmount());
        return wrapper;
    };
    return {ids: all, open};
}

describe("人物页", () => {
    it("知道什么：两组，程度写文字、来处写章；下面一节“字段”是这个模块的通用字段表", async () => {
        const {ids, open} = await setup();
        const wrapper = open(ids["tmp:xia"]!);
        await waitUntil("分页出来", () => tabNames(wrapper).some((name) => name.startsWith("情节")), {timeoutMs: 10_000});
        const names = tabNames(wrapper);
        expect(names).toEqual(expect.arrayContaining(["知道什么", "目标与态度", "经历"]));
        // 分页图标取类型声明的 `icon`（名字前的第一个图标）。
        const iconOf = (name: string): string | undefined => [...(wrapper.findAll('[role="tab"]').find((tab) => tab.text().trim() === name)?.element.querySelector("[class*='i-lucide-']")?.classList ?? [])].find((item) => item.startsWith("i-lucide-"));
        expect([iconOf("知道什么"), iconOf("目标与态度")]).toEqual(["i-lucide-key-round", "i-lucide-target"]);
        expect(names.indexOf("经历")).toBe(names.findIndex((name) => name.startsWith("情节")) - 1);

        await pick(wrapper, "知道什么");
        await waitUntil("知情出来", () => wrapper.findAll("[data-knowing-row]").length === 2, {timeoutMs: 10_000});
        // 一行依次是程度、秘密、怎么知道、来处。保密的事列出所有秘密：没有行的写“不知道”。
        const cells = wrapper.findAll("[data-knowing-row]").map((row) => cellsOf(row, ["degree", "name", "detail", "origin"]));
        expect(cells).toEqual(expect.arrayContaining([["知道", "哥哥就是星瑕", "当时在场", "第 1 章"], ["不知道", "父母没有死", "", ""]]));
        // 默认版式：视图标签在上，下面一节“字段”是这个模块的通用字段表，点值看来历、点“改”出确认条。
        const blocks = wrapper.findAll("[data-entry-text] [data-block]").map((block) => block.find("[data-knowing-view]").exists() ? "视图" : block.find("[data-field-table]").exists() ? "字段表" : block.text());
        expect(blocks).toEqual(["视图", "字段", "字段表"]);
        const fields = wrapper.find("[data-field-table]");
        expect(fields.text()).toContain("听过的说法");
        await fields.find('[data-field="know.知情"] .canon-value').trigger("click");
        await waitUntil("来历出来", () => wrapper.find("[data-origin-list]").exists(), {timeoutMs: 10_000});
        await fields.find('[data-edit="know.听过的说法"]').trigger("click");
        await waitUntil("确认条出来", () => wrapper.find("[data-confirm-bar]").exists());
    });

    it("目标与态度：他的目标与态度表；经历按章、写同时在场的人", async () => {
        const {ids, open} = await setup();
        const xia = open(ids["tmp:xia"]!);
        await waitUntil("分页出来", () => tabNames(xia).includes("目标与态度"), {timeoutMs: 10_000});
        await pick(xia, "目标与态度");
        await waitUntil("目标出来", () => xia.text().includes("不让妹妹发现"), {timeoutMs: 10_000});

        await pick(xia, "经历");
        await waitUntil("经历出来", () => xia.findAll("[data-experience-item]").length === 1, {timeoutMs: 10_000});
        const experience = xia.find("[data-experience]").text();
        expect(experience).toContain("第 1 章");
        expect(experience).toContain("早餐");
        expect(experience).toContain("同时在场：星瑾");

        const jin = open(ids["tmp:jin"]!);
        await waitUntil("分页出来", () => tabNames(jin).includes("目标与态度"), {timeoutMs: 10_000});
        await pick(jin, "目标与态度");
        await waitUntil("态度出来", () => jin.find("[data-attitude-row]").exists(), {timeoutMs: 10_000});
        expect(jin.find("[data-attitude-row]").findAll("td").map((cell) => cell.text())).toEqual(["星瑕", "还在生气", "哥哥就是星瑕", "哥哥"]);
    });
});

describe("经历翻页", () => {
    it("一页 50 条，再显示更早的接着读；翻过页以后前一页里同时在场的人仍写名字（各页的名字表合起来）", async () => {
        const {ids, open} = await setup();
        const other = await venue!.window("more");
        // 51 条星瑕在场的变更：最早一条另有星瑾在场，其余是彗。第一页（最新的 50 条）只用到彗的名字；第二页是那一条与第 1 章的早餐，
        // 只用到星瑾的。
        const puts = Array.from({length: 51}, (_, index) => ({ref: {kind: "change" as const, id: `tmp:e${String(index)}`}, after: drafts.change(`tmp:e${String(index)}`, {kind: "chapter", chapter: "2", key: 100 + index}, {text: `第 ${String(index + 1)} 件事`, cast: [present(ids["tmp:xia"]!), present(index === 0 ? ids["tmp:jin"]! : ids["tmp:hui"]!)]})}));
        await publish(other.canon, puts);
        const wrapper = open(ids["tmp:xia"]!);
        await waitUntil("分页出来", () => tabNames(wrapper).includes("经历"), {timeoutMs: 10_000});
        await pick(wrapper, "经历");
        await waitUntil("第一页", () => wrapper.findAll("[data-experience-item]").length === 50, {timeoutMs: 10_000});
        expect(wrapper.find("[data-experience-item]").text()).toContain("同时在场：彗");
        await wrapper.findAll("button").find((button) => button.text() === "再显示更早的")!.trigger("click");
        await waitUntil("第二页", () => wrapper.findAll("[data-experience-item]").length === 52);
        expect(wrapper.find("[data-experience-item]").text()).toContain("同时在场：彗");
        expect(wrapper.findAll("[data-experience-item]").at(-1)!.text()).toContain("同时在场：星瑾");
    });
});

describe("秘密页", () => {
    it("谁知道（知识点分页）：保密档、有行的人、其余人数、读者、和它有关的态度；下面一节是通用字段表", async () => {
        const {ids, open} = await setup();
        const wrapper = open(ids["tmp:brother"]!);
        await waitUntil("分页出来", () => tabNames(wrapper).includes("知识点"), {timeoutMs: 10_000});
        await pick(wrapper, "知识点");
        await waitUntil("谁知道出来", () => wrapper.findAll("[data-point-row]").length === 2, {timeoutMs: 10_000});
        const view = wrapper.find("[data-point-view]");
        expect(view.text()).toContain("保密");
        const cells = wrapper.findAll("[data-point-row]").map((row) => cellsOf(row, ["name", "degree", "detail", "origin"]));
        expect(cells).toEqual(expect.arrayContaining([["星瑾", "信错了", "哥哥在外地", "第 1 章"], ["星瑕", "知道", "当时在场", "第 1 章"]]));
        // 彗没有行；保密的秘密写“都不知道”。
        expect(wrapper.find("[data-point-rest]").text()).toBe("别的 1 个人都不知道");
        expect(wrapper.find("[data-point-reader]").text()).toBe("不知道");
        expect(wrapper.find("[data-point-related]").text()).toContain("星瑾对星瑕的态度是从它来的");
        expect(wrapper.find("[data-field-table]").text()).toContain("读者要猜的问题");
    });
});
