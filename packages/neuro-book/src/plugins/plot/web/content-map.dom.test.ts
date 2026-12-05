import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {mount} from "@vue/test-utils";
import {afterEach, describe, expect, it} from "vitest";

import type {StoryChange} from "@notnotype/nb-canon/schema";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {definitionAt} from "nbook/manifest";
import {canonReadsKey} from "nbook/plugins/canon/shared/contracts";
import type {CanonReads} from "nbook/plugins/canon/shared/reads";
import {canonNodeWorld} from "nbook/plugins/canon/testing/node-world";
import {publish} from "nbook/plugins/canon/testing/world-fixtures";
import {createFilesService} from "nbook/plugins/files/backend/files-service";
import type {Outcome} from "nbook/plugins/files/backend/files-service";
import {openRoot} from "nbook/plugins/files/backend/rooted";
import type {FilesResult, FilesService} from "nbook/plugins/files/shared/contracts";
import {storageBackendPlugin} from "nbook/plugins/storage/backend/plugin";
import {descriptor as storageDescriptor} from "nbook/plugins/storage/plugin";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {plotProjectPlugin} from "../backend/plugin";
import {descriptor} from "../plugin";
import {drafts} from "../testing/world";
import {createPlotAuthorClient} from "./author";
import type {PlotAuthorClient} from "./author";
import type {GraphItem} from "../core/author/relation-map";
import {plotLineMap} from "./content-map";
import type {ContentMapTarget} from "./content-map";
import {parseBinderMap, readBinderMap} from "./content-map-binder";
import ContentMapPage from "./components/ContentMapPage.vue";
import ContentMapTree from "./components/ContentMapTree.vue";
import {plotCatalogs} from "./text";

const port = testTextPort("zh-CN", {"nbook.plot": plotCatalogs});
const global = {provide: provideText(port)};
const cleanups: Array<() => void | Promise<void>> = [];
afterEach(async () => {
    for (const cleanup of cleanups.splice(0).reverse()) await cleanup();
    document.body.innerHTML = "";
});

const xml = '<binder nextId="10"><group title="第一卷"><chapter id="9"/><group title="卷中卷"><chapter id="2" title="雨夜"/></group></group><chapter id="5" title="尾声"/></binder>';
const names = ["00002-旧标题.md", "00009-归来.md", "00003-未编入.md"];
function binder() {
    const result = parseBinderMap(xml, names);
    if (!result.ok) throw new Error(result.failure.code);
    return result.value;
}
function change(id: string, extra: Partial<StoryChange> = {}): StoryChange {
    return {id, kind: "written", text: id, at: {kind: "chapter", chapter: "2", key: 1}, told: [], involves: [], lines: ["line"], links: [], patches: [], status: "active", by: {kind: "author"}, ...extra};
}
const click = async (wrapper: ReturnType<typeof mount>, label: string): Promise<void> => {
    const button = wrapper.findAll("button").find((item) => item.text() === label || item.attributes("aria-label") === label);
    if (button === undefined) throw new Error(`Button not found: ${label}`);
    await button.trigger("click");
};

describe("内容导图的真实层级与关联", () => {
    it("保留嵌套分组、非数字章序与清单标题；只为真实章节文件提供跳转", () => {
        const map = binder();
        expect(map.chapters.map((node) => node.id)).toEqual(["9", "2", "5", "3"]);
        expect(map.nodes[0]).toMatchObject({label: "第一卷", children: [{id: "9", label: "归来"}, {label: "卷中卷", children: [{id: "2", label: "雨夜"}]}]});
        expect(map.chapters.map((node) => node.target)).toEqual([
            {kind: "file", address: "project://manuscripts.binder/00009-归来.md"},
            {kind: "file", address: "project://manuscripts.binder/00002-旧标题.md"},
            undefined,
            {kind: "file", address: "project://manuscripts.binder/00003-未编入.md"},
        ]);
        expect(map.nodes[2]).toMatchObject({kind: "unlisted", children: [{chapter: "3", target: {kind: "file", address: "project://manuscripts.binder/00003-未编入.md"}}]});
        expect(parseBinderMap(null, names)).toMatchObject({ok: true, value: {nodes: [{kind: "unlisted", children: [{chapter: "2"}, {chapter: "9"}, {chapter: "3"}]}], chapters: [{id: "2"}, {id: "9"}, {id: "3"}]}});
        expect(parseBinderMap('<binder><chapter id="1"/><chapter id="1"/></binder>', []).ok).toBe(false);
        expect(parseBinderMap('<other><chapter id="1"/></other>', []).ok).toBe(false);
        expect(parseBinderMap('<binder><file name="x"/></binder>', []).ok).toBe(false);
        expect(parseBinderMap('<binder>不是分组<chapter id="1"/></binder>', []).ok).toBe(false);
        expect(parseBinderMap('<binder><chapter id="1"><segment from="0" line="main"/></chapter></binder>', []).ok).toBe(false);
        expect(parseBinderMap('<binder><chapter id="1"><segment from="2" line="main"/></chapter></binder>', []).ok).toBe(true);
    });

    it("剧情线仅用明确的 lines 关联，按真实章序分组；多章讲述去重，无章变更直接显示", () => {
        const linked = change("linked", {told: [{id: "t1", source: "chapter", chapter: "9"}, {id: "t2", source: "chapter", chapter: "2"}]});
        const nodes = plotLineMap("line", [linked, change("unrelated", {lines: [], involves: ["line"]}), change("undone", {status: "undone"}), change("unplaced", {kind: "plan", at: {kind: "unscheduled"}})], binder());
        expect(nodes.map((node) => node.id)).toEqual(["9", "2", "unplaced"]);
        expect(nodes.slice(0, 2).map((node) => node.children.map((child) => child.id))).toEqual([["linked"], ["linked"]]);
        expect(nodes[2]?.target).toEqual({kind: "change", id: "unplaced"});
        expect(plotLineMap("other", [linked], binder())).toEqual([]);
        expect(plotLineMap("line", [change("old", {at: {kind: "chapter", chapter: "3", key: 1}})], binder())[0]?.target).toEqual({kind: "file", address: "project://manuscripts.binder/00003-未编入.md"});
    });

    it("嵌套节点可收起并打开真实目标；大目录每层先画 100 项", async () => {
        const wrapper = mount(ContentMapTree, {props: {nodes: binder().nodes}, global});
        cleanups.push(() => wrapper.unmount());
        expect(wrapper.find('[data-map-node="2"]').exists()).toBe(false);
        await click(wrapper, "第一卷");
        await click(wrapper, "卷中卷");
        await click(wrapper, "第 2 章 雨夜");
        expect(wrapper.emitted("open")).toEqual([[{kind: "file", address: "project://manuscripts.binder/00002-旧标题.md"}]]);
        await click(wrapper, "第一卷");
        expect(wrapper.find('[data-map-node="2"]').exists()).toBe(false);
        expect(wrapper.text()).toContain("正文缺失");
        const nodes = Array.from({length: 250}, (_, index) => ({id: String(index), label: String(index), kind: "chapter" as const, children: []}));
        await wrapper.setProps({nodes});
        expect(wrapper.findAll("[data-map-node]")).toHaveLength(100);
        await click(wrapper, "再显示（还有 150 项）");
        expect(wrapper.findAll("[data-map-node]")).toHaveLength(200);
    });
});

/** 文件服务与世界读取都用真实实例，两个作品使用各自的系统临时根。 */
async function book(name: string) {
    const root = await createTestTmpRoot("neuro-book-plot", "content-map");
    cleanups.push(() => rm(root, {recursive: true, force: true}));
    const project = join(root, "Book");
    await mkdir(join(project, "manuscripts.binder"), {recursive: true});
    await writeFile(join(project, "manuscripts.binder/binder.xml"), `<binder nextId="3"><group title="${name}"><chapter id="2"/><chapter id="1"/></group></binder>`);
    await writeFile(join(project, `manuscripts.binder/00002-${name}正文.md`), `${name}的正文。`);
    const rooted = await openRoot(project, {controlDirectory: true, lockDirectory: join(project, ".nbook", "locks", "files"), report: () => undefined});
    if ("ok" in rooted) throw new Error(rooted.detail);
    const provider = createFilesService({root: rooted, diagnose: () => undefined});
    const result = <T>(value: Outcome<T>): FilesResult<T> => value.ok ? value : {ok: false, code: value.code, detail: value.detail.detail};
    // 只读测试使用真实文件提供方；文件订阅的端到端刷新由真实页面验收覆盖。
    const files: Pick<FilesService, "read" | "list" | "watch"> = {
        read: async (address) => result(await provider.read(address.slice("project://".length))),
        list: async (address) => result(await provider.list(address.slice("project://".length))),
        watch: () => () => undefined,
    };
    const world = await canonNodeWorld(root, {project: [definitionAt("project", storageDescriptor, storageBackendPlugin), definitionAt("project", descriptor, plotProjectPlugin)]});
    cleanups.push(() => world.close());
    let reads: CanonReads | undefined;
    let client: PlotAuthorClient | undefined;
    const window = await world.window("map", [{id: "test.content-map", entries: [{id: "browser", location: "browser", activationEvents: ["onStartup"], dependencies: [{key: canonReadsKey}], activate: (context) => {
        reads = context.services.require(canonReadsKey);
        client = createPlotAuthorClient(() => context.remote);
        return {};
    }}]}]);
    const ids = await publish(window.canon, [
        {ref: {kind: "entry", id: "tmp:line"}, after: {...drafts.person("tmp:line", `${name}剧情线`), type: "剧情线"}},
        {ref: {kind: "entry", id: "tmp:empty"}, after: {...drafts.person("tmp:empty", `${name}空线`), type: "剧情线"}},
    ]);
    const linked = await publish(window.canon, [
        {ref: {kind: "change", id: "tmp:c1"}, after: {...drafts.change("tmp:c1", {kind: "chapter", chapter: "2", key: 1}, {text: `${name}关联事件`}), lines: [ids["tmp:line"]!]}},
        {ref: {kind: "change", id: "tmp:c2"}, after: drafts.change("tmp:c2", {kind: "chapter", chapter: "1", key: 1}, {text: `${name}无关事件`})},
    ]);
    const opened: ContentMapTarget[] = [];
    const wrapper = mount(ContentMapPage, {props: {reads: reads!, client: client!, files, open: async (target) => {opened.push(target); return true;}}, global, attachTo: document.body});
    cleanups.push(() => wrapper.unmount());
    await waitUntil("作品目录读出", () => wrapper.text().includes(name));
    return {wrapper, opened, files, ids, linked, client:client!};
}

describe("内容导图的作品读取", () => {
    it("点图跨页读全孤立节点与有向边，章节复用同一节点", async () => {
        const {client, ids, linked} = await book("全图");
        const items: GraphItem[] = [];
        let cursor: string | undefined;
        const seen = new Set<string>();
        do {
            const page = await client.call("relationGraph", {limit:2, cursor});
            if (!page.ok) throw new Error(page.failure.code);
            items.push(...page.value.items);
            cursor = page.value.cursor;
            if (cursor) { expect(seen.has(cursor)).toBe(false); seen.add(cursor); }
        } while (cursor);
        expect(seen.size).toBeGreaterThan(1);
        const nodes = items.flatMap(item => "node" in item ? [item.node.id] : []);
        expect(new Set(nodes).size).toBe(nodes.length);
        expect(nodes).toContain(ids["tmp:empty"]);
        expect(items).toContainEqual({edge:{from:ids["tmp:line"],to:linked["tmp:c1"],via:"event"}});
        expect(items).toContainEqual({edge:{from:linked["tmp:c1"],to:"chapter:2",via:"placed"}});
    });

    it("通过真实文件服务打开章节；剧情线沿真实关联到章节与变更，空线不补关系", async () => {
        const {wrapper, opened, ids, linked} = await book("甲书");
        await click(wrapper, "甲书");
        await click(wrapper, "第 2 章 甲书正文");
        expect(opened).toEqual([{kind: "file", address: "project://manuscripts.binder/00002-甲书正文.md"}]);
        await wrapper.findAll('[role="radio"]').find((radio) => radio.text() === "剧情线")!.trigger("click");
        await waitUntil("剧情线读出", () => wrapper.text().includes("甲书剧情线"));
        await click(wrapper, "甲书剧情线");
        await waitUntil("关联章节读出", () => wrapper.find(`[data-map-line="${ids["tmp:line"]}"] [data-map-node="2"]`).exists());
        await click(wrapper, "展开第 2 章 甲书正文");
        await click(wrapper, "甲书关联事件");
        expect(opened[1]).toEqual({kind: "change", id: linked["tmp:c1"]});
        expect(wrapper.text()).not.toContain("甲书无关事件");
        await click(wrapper, "甲书空线");
        await waitUntil("空线读完", () => wrapper.text().includes("还没有关联的剧情变更"));
    });

    it("两本书使用相同章号仍各自显示与打开，关闭后重新打开不继承另一部作品的树", async () => {
        const a = await book("甲书");
        await click(a.wrapper, "甲书");
        await click(a.wrapper, "第 2 章 甲书正文");
        const b = await book("乙书");
        await click(b.wrapper, "乙书");
        expect(b.wrapper.text()).not.toContain("甲书");
        expect(a.wrapper.text()).not.toContain("乙书");
        await click(b.wrapper, "第 2 章 乙书正文");
        expect(b.opened).toEqual([{kind: "file", address: "project://manuscripts.binder/00002-乙书正文.md"}]);
        expect(await readBinderMap(b.files)).toMatchObject({ok: true, value: {chapters: [{id: "2", label: "乙书正文"}, {id: "1"}]}});
    });
});
