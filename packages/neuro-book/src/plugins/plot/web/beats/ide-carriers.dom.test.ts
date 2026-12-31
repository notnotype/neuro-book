/**
 * 页边的写作提醒与章节地址解析（“本章剧情”在 `chapter-plot.dom.test.ts`）
 * 在进程内真实世界服务上的 DOM 合同测试。
 */

import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {mount} from "@vue/test-utils";
import {afterEach, beforeEach, describe, expect, it} from "vitest";
import {nextTick, ref} from "vue";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";
import {MAIN_LINE} from "@notnotype/nb-canon/schema";

import {definitionAt} from "nbook/manifest";
import {canonReadsKey} from "nbook/plugins/canon/shared/contracts";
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
import {MARK_IDS} from "../../shared/declarations";
import {drafts} from "../../testing/world";
import {createPlotAuthorClient} from "../author";
import type {PlotAuthorClient} from "../author";
import {plotCatalogs} from "../text";
import ChapterVellum from "../components/beats/ChapterVellum.vue";
import {firstBinderChapterId, parseBinderChapterId} from "./chapter-address";
import {createPlotBeatsSharedStore} from "./shared-store";

const port = testTextPort("zh-CN", {"nbook.canon": canonCatalogs, "nbook.plot": plotCatalogs});

let tmp = "";
let venue: CanonNodeWorld | null = null;
const cleanups: Array<() => void> = [];

beforeEach(async () => {
    tmp = await createTestTmpRoot("neuro-book-plot", "ide-carriers");
    await mkdir(join(tmp, "Book", "manuscripts.binder"), {recursive: true});
    await writeFile(
        join(tmp, "Book", "manuscripts.binder", "binder.xml"),
        '<binder nextId="4"><chapter id="1" title="雨夜初遇"/><chapter id="2" title="旧信浮现"/><chapter id="3" title="钟楼对峙"/></binder>',
    );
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
        id: "test.ide-carriers-probe",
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

describe("活页夹章节地址解析", () => {
    it("解析活页夹里的章节文件，挪进子文件夹的也认；拒绝别的文件", () => {
        expect(parseBinderChapterId("project://manuscripts.binder/00001-好哥哥真难当.md")).toBe("1");
        expect(parseBinderChapterId("project://manuscripts.binder/00012-钟楼.md")).toBe("12");
        expect(parseBinderChapterId("project://manuscripts.binder/binder.xml")).toBeNull();
        expect(parseBinderChapterId("project://notes/00001-草稿.md")).toBeNull();
        expect(parseBinderChapterId("project://manuscripts.binder/sub/00001-嵌套.md")).toBe("1");
        expect(parseBinderChapterId("project://manuscripts.binder/00001-目录/草稿.md")).toBeNull();
        expect(parseBinderChapterId("")).toBeNull();
        expect(firstBinderChapterId(["project://notes/a.md", "project://manuscripts.binder/00003-第三章.md"])).toBe("3");
    });
});

describe("页边的写作提醒（ChapterVellum）", () => {
    it("跟着正在编辑的章写保密、伏笔与拍；只看一个人时留他的；换章跟着换，编辑的不是章时说明", async () => {
        const {reads, client, other} = await setupWorld();
        const seeded = await publish(other.canon, [
            {ref: {kind: "entry", id: "tmp:jin"}, after: drafts.person("tmp:jin", "星瑾")},
            {ref: {kind: "entry", id: "tmp:xia"}, after: drafts.person("tmp:xia", "星瑕")},
            {ref: {kind: "entry", id: "tmp:secret1"}, after: drafts.point("tmp:secret1", "星瑕入狱真相", "tmp:xia")},
            {ref: {kind: "entry", id: "tmp:fs1"}, after: drafts.foreshadow("tmp:fs1", "星石碎片来历", {种类: "mystery"})},
            {
                ref: {kind: "change", id: "tmp:ch1"},
                after: drafts.change("tmp:ch1", {kind: "chapter", chapter: "1", key: 1}, {
                    text: "星瑾在家中枯等多年",
                    cast: [{who: "tmp:jin", role: "present"}],
                    patches: [{op: "listAdd", at: {entry: "tmp:jin", path: "know.知情"}, value: {id: "tmp:secret1", 程度: "misbelieves", 他以为的: "哥哥那几年只是不想回家"}}],
                    told: [{source: "outline", chapter: "1", order: 1, anchor: "枯等", marks: [{kind: MARK_IDS.node, version: 1, foreshadow: "tmp:fs1", role: "plant", note: "窗台上的碎片"}]}],
                }),
            },
            {
                ref: {kind: "change", id: "tmp:ch1b"},
                after: drafts.change("tmp:ch1b", {kind: "chapter", chapter: "1", key: 2}, {
                    text: "星瑕独自走过旧桥",
                    cast: [{who: "tmp:xia", role: "present"}],
                    told: [{source: "outline", chapter: "1", order: 2, anchor: "旧桥"}],
                }),
            },
            {
                ref: {kind: "change", id: "tmp:ch2"},
                after: drafts.change("tmp:ch2", {kind: "chapter", chapter: "2", key: 1}, {
                    text: "两人在钟楼对峙",
                    cast: [{who: "tmp:xia", role: "present"}],
                    told: [{source: "outline", chapter: "2", order: 1, anchor: "对峙"}],
                }),
            },
        ]);
        const store = createPlotBeatsSharedStore(reads, client);
        cleanups.push(() => store.dispose());
        const activeDocument = ref("project://manuscripts.binder/00001-雨夜初遇.md");
        const wrapper = mount(ChapterVellum, {props: {reads, client, beatsStore: store, activeDocument, onOpenModels: () => undefined}, global: {provide: provideText(port)}, attachTo: document.body});
        cleanups.push(() => wrapper.unmount());
        const beatsShown = (): string[] => wrapper.findAll("[data-vellum-note='beat'] .cv-name").map((item) => item.text());

        await waitUntil("第 1 章的条目", () => wrapper.find("[data-vellum-note='foreshadow']").exists(), {timeoutMs: 12_000});
        expect(beatsShown()).toEqual(["星瑾在家中枯等多年", "星瑕独自走过旧桥"]);
        expect(wrapper.get("[data-vellum-note='foreshadow']").text()).toContain("窗台上的碎片");

        await wrapper.get(`[data-vellum-people] [data-tab-value="${seeded["tmp:jin"]!}"]`).trigger("click");
        expect(beatsShown()).toEqual(["星瑾在家中枯等多年"]);

        activeDocument.value = "project://manuscripts.binder/00002-旧信浮现.md";
        // 第 2 章没有星瑾：按全部看。
        await waitUntil("第 2 章的拍", () => beatsShown().join() === "两人在钟楼对峙", {timeoutMs: 12_000});
        expect(wrapper.find("[data-vellum-note='foreshadow']").exists()).toBe(false);

        activeDocument.value = "project://notes/草稿.md";
        await nextTick();
        expect(wrapper.find("[data-vellum-empty]").exists()).toBe(true);
        expect(wrapper.find("[data-vellum-note]").exists()).toBe(false);
        await wrapper.get("[data-vellum-close]").trigger("click");
        expect(wrapper.emitted("close")).toHaveLength(1);
    });
});
