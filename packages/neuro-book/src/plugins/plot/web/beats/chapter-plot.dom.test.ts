/**
 * “本章剧情”三页在真实世界服务上的样子与写入（docs/specs/plot/author-ui.md 输出 33 到 38，验收 7 到 10）。草稿的存取时序在
 * `chapter-draft-store.dom.test.ts`，条目与人物的推导在 `chapter-items.test.ts`、`chapter-people.test.ts`。
 */

import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {mount} from "@vue/test-utils";
import {afterEach, beforeEach, describe, expect, it, vi} from "vitest";
import {defineComponent, Fragment, h, reactive, ref} from "vue";
import type {Ref} from "vue";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {definitionAt} from "nbook/manifest";
import {PANEL_COMPONENT, REL_COMPONENT} from "nbook/plugins/canon/shared/components";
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
import ChapterCheatView from "../components/beats/ChapterCheatView.vue";
import ChapterDraftDock from "../components/beats/ChapterDraftDock.vue";
import ChapterDraftView from "../components/beats/ChapterDraftView.vue";
import {EMPTY_CHAPTER_DRAFT} from "../../shared/chapter-draft";
import {chapterDigestSource} from "./chapter-digest";
import {chapterDraftsOf} from "./chapter-draft-store";
import type {DraftSlot} from "./chapter-draft-store";
import type {DraftPlace} from "./draft-place";
import {createPlotBeatsSharedStore} from "./shared-store";

const port = testTextPort("zh-CN", {"nbook.canon": canonCatalogs, "nbook.plot": plotCatalogs});

let tmp = "";
let venue: CanonNodeWorld | null = null;
const cleanups: Array<() => void> = [];

beforeEach(async () => {
    tmp = await createTestTmpRoot("neuro-book-plot", "chapter-plot");
    await mkdir(join(tmp, "Book", "manuscripts.binder"), {recursive: true});
    await writeFile(join(tmp, "Book", "manuscripts.binder", "binder.xml"), '<binder nextId="4"><chapter id="1"/><chapter id="2"/><chapter id="3"/></binder>');
    // 第 2 章有名字（文件名里的那一段），另两章没有文件。
    await writeFile(join(tmp, "Book", "manuscripts.binder", "00002-旧信浮现.md"), "");
});
afterEach(async () => {
    for (const cleanup of cleanups.splice(0).reverse()) cleanup();
    await venue?.close();
    venue = null;
    await rm(tmp, {recursive: true, force: true});
    document.body.innerHTML = "";
});

type Window = Awaited<ReturnType<CanonNodeWorld["window"]>>;
async function setupWorld(): Promise<{readonly reads: CanonReads; readonly client: PlotAuthorClient; readonly other: Window}> {
    venue = await canonNodeWorld(tmp, {project: [definitionAt("project", storageDescriptor, storageBackendPlugin), definitionAt("project", descriptor, plotProjectPlugin)]});
    let reads: CanonReads | null = null;
    let client: PlotAuthorClient | null = null;
    await venue.window("mine", [{id: "test.chapter-plot-probe", entries: [{id: "browser", location: "browser", activationEvents: ["onStartup"], dependencies: [{key: canonReadsKey}], activate: (ctx) => {
        reads = ctx.services.require(canonReadsKey);
        client = createPlotAuthorClient(() => ctx.remote);
        return {};
    }}]}]);
    const other = await venue.window("other");
    if (reads === null || client === null) throw new Error("没有拿到读取层");
    return {reads, client, other};
}

const chapterFile = (id: string): string => `project://manuscripts.binder/0000${id}-章.md`;
const told = (chapter: string, order: number, marks: readonly unknown[] = []) => ({source: "outline" as const, chapter, order, anchor: `${chapter}-${String(order)}`, marks});
const present = (...ids: readonly string[]) => ids.map((who) => ({who, role: "present" as const}));

function show(world: {readonly reads: CanonReads; readonly client: PlotAuthorClient}, chapter: string, place?: Ref<DraftPlace>) {
    const store = createPlotBeatsSharedStore(world.reads, world.client);
    cleanups.push(() => store.dispose());
    const calls: unknown[][] = [];
    const call = (name: string) => (...given: unknown[]): void => void calls.push([name, ...given]);
    const activeDocument = ref(chapter === "" ? "" : chapterFile(chapter));
    const shared = {reads: world.reads, client: world.client, beatsStore: store, activeDocument, onOpenEntry: call("entry")};
    // 同工作台：草稿不叠着时另有一块画它。
    const wrapper = mount(defineComponent(() => () => h(Fragment, [
        h(ChapterCheatView, {
            ...shared,
            draftPlace: place?.value ?? null,
            onOpenCausalNet: call("net"), onOpenArrange: call("arrange"), onOpenArrangeSplit: call("split"),
            onOpenLedger: call("ledger"), onOpenDecisions: call("decisions"), onOpenSecrets: call("secrets"), onOpenModels: call("models"),
        }),
        place === undefined || place.value.form === "stacked" ? null : h(ChapterDraftView, {...shared, place: place.value}),
    ])), {
        global: {provide: provideText(port)},
        attachTo: document.body,
    });
    cleanups.push(() => wrapper.unmount());
    const items = (): string[] => wrapper.findAll("[data-cheat-beat] [data-cheat-toggle], [data-cheat-beat] textarea").map((item) => (item.element instanceof HTMLTextAreaElement ? `改：${item.element.value}` : item.text()));
    const row = (sentence: string) => wrapper.findAll("[data-cheat-beat]").find((item) => item.find("[data-cheat-toggle]").exists() && item.get("[data-cheat-toggle]").text().includes(sentence))!;
    const go = async (tab: "write" | "people" | "seeds"): Promise<void> => {
        await wrapper.get(`[data-tab-value="${tab}"]`).trigger("click");
        await waitUntil("换了页", () => wrapper.find(`[data-cheat-pane="${tab}"]`).exists());
    };
    return {wrapper, store, calls, activeDocument, items, row, go};
}
type Shown = ReturnType<typeof show>;

const WAIT = {timeoutMs: 12_000};
/** 打开一个菜单点其中一项；`through` 是先展开的子菜单。 */
async function pickMenu(trigger: Element, label: string, through?: string): Promise<void> {
    trigger.dispatchEvent(new PointerEvent("pointerdown", {bubbles: true, button: 0}));
    trigger.dispatchEvent(new MouseEvent("click", {bubbles: true}));
    const find = (name: string): HTMLElement | undefined => [...document.querySelectorAll<HTMLElement>("[role^='menuitem']")].find((item) => item.textContent?.includes(name));
    if (through !== undefined) {
        await waitUntil(`菜单里有${through}`, () => find(through) !== undefined);
        find(through)!.click();
    }
    await waitUntil(`菜单里有${label}`, () => find(label) !== undefined);
    find(label)!.click();
    await waitUntil("菜单收起", () => document.querySelector("[role^='menuitem']") === null);
}
const lineMenu = (shown: Shown, sentence: string): Element => shown.row(sentence).get("[data-cheat-line-menu]").element;
const itemsAre = (shown: Shown, expected: readonly string[]) => waitUntil(`条目是 ${expected.join("、")}`, () => shown.items().join("\n") === expected.join("\n"), WAIT);

/** 能改钱、能记关系的人。 */
function person(id: string, name: string) {
    const entry = drafts.person(id, name);
    return {...entry, init: {...entry.init, data: {...entry.init.data,
        rel: {type: REL_COMPONENT, version: 1, enabled: true, fields: {关系: []}},
        panel: {type: PANEL_COMPONENT, version: 1, enabled: true, fields: {金钱: 100}, declared: [{id: "金钱", label: "金钱", kind: "number" as const, unit: "元"}]},
    }}};
}

/** 两个人、一条伏笔、一件秘密；第 2 章三拍，第三拍改了钱。 */
async function seed(other: Window): Promise<Readonly<Record<string, string>>> {
    return publish(other.canon, [
        {ref: {kind: "entry", id: "tmp:jin"}, after: person("tmp:jin", "星瑾")},
        {ref: {kind: "entry", id: "tmp:xia"}, after: person("tmp:xia", "星瑕")},
        {ref: {kind: "entry", id: "tmp:secret"}, after: drafts.point("tmp:secret", "星瑕入狱真相", "tmp:xia")},
        {ref: {kind: "entry", id: "tmp:card"}, after: drafts.foreshadow("tmp:card", "饭卡", {种类: "mystery"})},
        {ref: {kind: "change", id: "tmp:b1"}, after: drafts.change("tmp:b1", {kind: "chapter", chapter: "1", key: 1}, {
            text: "星瑾枯等多年", cast: present("tmp:jin"),
            patches: [{op: "listAdd", at: {entry: "tmp:jin", path: "know.知情"}, value: {id: "tmp:secret", 程度: "misbelieves", 他以为的: "他只是不想回家"}}],
            told: [told("1", 1)],
        })},
        {ref: {kind: "change", id: "tmp:b2"}, after: drafts.change("tmp:b2", {kind: "chapter", chapter: "2", key: 1}, {text: "星瑕拆开旧信", cast: present("tmp:xia"), causedBy: [{change: "tmp:b1"}], told: [told("2", 1)]})},
        {ref: {kind: "change", id: "tmp:b3"}, after: drafts.change("tmp:b3", {kind: "chapter", chapter: "2", key: 2}, {
            text: "两人在钟楼对峙", cast: present("tmp:jin", "tmp:xia"), causedBy: [{change: "tmp:b2"}],
            told: [told("2", 2, [{kind: MARK_IDS.node, version: 1, foreshadow: "tmp:card", role: "plant"}])],
        })},
        {ref: {kind: "change", id: "tmp:b4"}, after: drafts.change("tmp:b4", {kind: "chapter", chapter: "2", key: 3}, {
            text: "星瑕花光了钱", booked: false, cast: present("tmp:xia"), patches: [{op: "set", at: {entry: "tmp:xia", path: "panel.金钱"}, value: 40}], told: [told("2", 3)],
        })},
        {ref: {kind: "decision", id: "tmp:d1"}, after: {id: "tmp:d1", status: "pending", text: "要不要当场揭穿", due: "2", candidates: ["先留悬念", "当场揭穿"], about: [], hints: []}},
    ]);
}

describe("写这章：条目", () => {
    it("从写进世界的拍来：没经过草稿的也列，写着在场、伏笔、前因与会改的设定；编辑的不是章时先选一章", async () => {
        const world = await setupWorld();
        const ids = await seed(world.other);
        const shown = show(world, "");
        await waitUntil("几章供选", () => shown.wrapper.find("[data-cheat-pick-chapter='1']").exists(), WAIT);
        shown.activeDocument.value = chapterFile("2");
        await itemsAre(shown, ["星瑕拆开旧信", "两人在钟楼对峙", "星瑕花光了钱"]);
        expect(shown.wrapper.get("[data-plot-chapter-cheat]").attributes("data-cheat-chapter")).toBe("2");
        expect(shown.wrapper.get("[data-cheat-label]").text()).toBe("02旧信浮现");

        const duel = shown.row("两人在钟楼对峙");
        expect(duel.findAll("[data-cheat-person]").map((item) => item.attributes("data-cheat-person"))).toEqual([ids["tmp:jin"], ids["tmp:xia"]]);
        expect(duel.get("[data-cheat-mark]").text()).toBe("埋·饭卡");
        expect(shown.row("拆开旧信").get("[data-cheat-cause]").text()).toBe("← 第1章");
        expect(duel.find("[data-cheat-cause]").exists()).toBe(false);
        expect(shown.wrapper.findAll("[data-cheat-wire]")).toHaveLength(1);
        await waitUntil("会改的设定", () => shown.row("花光了钱").find("[data-cheat-patch]").exists(), WAIT);

        // 点开写清前因；点伏笔的小片到“伏笔”页。
        await shown.row("拆开旧信").get("[data-cheat-toggle]").trigger("click");
        expect(shown.row("拆开旧信").get("[data-cheat-detail]").text()).toContain("星瑾枯等多年");
        await shown.row("拆开旧信").get("[data-cheat-act='net']").trigger("click");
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
        expect(shown.wrapper.find("[data-cheat-undo]").exists()).toBe(false);
    });

    it("换次序、挪到下一章、先收起：都能按 Ctrl+Z 撤回；收起会改回设定时先列出来", async () => {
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
        await pickMenu(lineMenu(shown, "拆开旧信"), "先收起");
        await itemsAre(shown, before.slice(1));
        await undo();
        // 改了设定的先列出来：先不收就什么都不变。
        await waitUntil("读到会改的设定", () => shown.row("花光了钱").find("[data-cheat-patch]").exists(), WAIT);
        await pickMenu(lineMenu(shown, "花光了钱"), "先收起");
        await waitUntil("列出来", () => shown.wrapper.find("[data-cheat-aside-line]").exists());
        expect(shown.wrapper.get("[data-cheat-aside-line]").text()).toContain("星瑕的金钱");
        await shown.wrapper.get("[data-cheat-aside-cancel]").trigger("click");
        await waitUntil("收起了核对", () => !shown.wrapper.find("[data-cheat-aside]").exists());
        await itemsAre(shown, before);
        await pickMenu(lineMenu(shown, "花光了钱"), "先收起");
        await waitUntil("又列出来", () => shown.wrapper.find("[data-cheat-aside-confirm]").exists());
        await shown.wrapper.get("[data-cheat-aside-confirm]").trigger("click");
        await itemsAre(shown, before.slice(0, 2));
        await undo();
    });

    it("设为重点：只有它加粗，再点取消回到按规则算的；设与取消都能撤回，先收起再撤回时标志还在", async () => {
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
        await pickMenu(lineMenu(shown, "拆开旧信"), "先收起");
        await itemsAre(shown, before.slice(1));
        await hubsAre("");
        await undo("先收起");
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

describe("写这章：哪条线", () => {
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

    it("先收起：它改了什么还没读到就等，读到了先列出来；读不出来就不收，写明原因", async () => {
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
        await pickMenu(lineMenu(shown, "花光了钱"), "先收起");
        await waitUntil("写明没收", () => shown.wrapper.find("[data-cheat-undo-notice]").exists() && shown.wrapper.get("[data-cheat-undo-notice]").text().startsWith("没读出它改了哪些设定"), WAIT);
        expect(shown.items()).toEqual(before);
        expect(shown.wrapper.find("[data-cheat-aside]").exists()).toBe(false);

        answer = "hold";
        await pickMenu(lineMenu(shown, "花光了钱"), "先收起");
        await waitUntil("正在看", () => shown.wrapper.get("[data-cheat-undo-notice]").text() === "正在看它改了哪些设定", WAIT);
        expect(shown.items()).toEqual(before);
        answer = "real";
        release();
        await waitUntil("列出来", () => shown.wrapper.find("[data-cheat-aside-line]").exists(), WAIT);
        expect(shown.wrapper.get("[data-cheat-aside-line]").text()).toContain("星瑕的金钱");
        expect(shown.items()).toEqual(before);
    });
});

describe("更多：简报与体检", () => {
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
        const item = (): HTMLElement | undefined => [...document.querySelectorAll<HTMLElement>("[role='menuitem']")].find((entry) => entry.textContent?.includes("写前简报与体检"));
        await waitUntil("菜单开了", () => item() !== undefined);
        expect(item()!.textContent).toContain("体检过期了");
        item()!.click();
        await waitUntil("展开了", () => shown.wrapper.find("[data-chapter-check]").exists());
        expect(shown.wrapper.find("[data-cheat-more-dot]").exists()).toBe(false);
    });
});

describe("写这章：草稿", () => {
    it("没有条目的章先看草稿；写的字换章不串、翻面不丢；认出写到的人，点了去看他", async () => {
        const world = await setupWorld();
        const ids = await seed(world.other);
        const shown = show(world, "3");
        const box = () => shown.wrapper.get("[data-cheat-draft-text]");
        const words = (): string => (box().element as HTMLTextAreaElement).value;
        await waitUntil("草稿能写了", () => shown.wrapper.find("[data-cheat-draft-text]").exists() && box().attributes("disabled") === undefined, WAIT);
        expect(shown.wrapper.get("[data-cheat-draft-state]").text()).toBe("想到什么写什么");
        await box().setValue("星瑕先上楼，\n饭卡掉在台阶上");
        expect(shown.wrapper.findAll("[data-cheat-draft-name]").map((item) => item.text())).toEqual(["星瑕", "饭卡"]);

        // 还没到自动存的时候就换章：字和选区留在第 3 章，第 2 章是空的。
        (box().element as HTMLTextAreaElement).setSelectionRange(2, 4);
        shown.activeDocument.value = chapterFile("2");
        await itemsAre(shown, ["星瑕拆开旧信", "两人在钟楼对峙", "星瑕花光了钱"]);
        expect(chapterDraftsOf(world.client).slot("3")?.caret).toEqual({start: 2, end: 4});
        expect(chapterDraftsOf(world.client).slot("2")?.caret).toBeNull();
        await shown.wrapper.get("[data-cheat-turn='draft']").trigger("click");
        await waitUntil("第 2 章的草稿", () => shown.wrapper.find("[data-cheat-draft-text]").exists() && box().attributes("disabled") === undefined, WAIT);
        expect(words()).toBe("");
        const stored = await world.client.draft!("read", {chapter: "3"});
        expect(stored).toMatchObject({ok: true, value: {draft: {text: "星瑕先上楼，\n饭卡掉在台阶上"}}});
        shown.activeDocument.value = chapterFile("3");
        await waitUntil("第 3 章的字还在", () => shown.wrapper.find("[data-cheat-draft-text]").exists() && words() !== "", WAIT);
        await waitUntil("写着存好了", () => shown.wrapper.get("[data-cheat-draft-state]").text() === "草稿已存", WAIT);
        // 第 2 章翻过去的那一面留着。
        shown.activeDocument.value = chapterFile("2");
        await waitUntil("停在草稿", () => shown.wrapper.get("[data-cheat-leaf]").attributes("data-cheat-leaf") === "draft" && shown.wrapper.get("[data-plot-chapter-cheat]").attributes("data-cheat-chapter") === "2");
        await shown.wrapper.get("[data-cheat-turn='items']").trigger("click");
        expect(shown.items()).toHaveLength(3);

        shown.activeDocument.value = chapterFile("3");
        await waitUntil("又是第 3 章", () => shown.wrapper.find(`[data-cheat-draft-name="${ids["tmp:xia"]!}"]`).exists(), WAIT);
        await shown.wrapper.get(`[data-cheat-draft-name="${ids["tmp:xia"]!}"]`).trigger("click");
        await waitUntil("只看星瑕", () => shown.wrapper.findAll("[data-cheat-person-card]").map((item) => item.attributes("data-cheat-person-card")).join() === ids["tmp:xia"], WAIT);
    });

    it("别处也改了这份草稿：条目面、别的页都看得见，写着两边各是什么，选了哪份就是哪份", async () => {
        const world = await setupWorld();
        await seed(world.other);
        const shown = show(world, "2");
        await itemsAre(shown, ["星瑕拆开旧信", "两人在钟楼对峙", "星瑕花光了钱"]);
        await shown.wrapper.get("[data-cheat-turn='draft']").trigger("click");
        const box = () => shown.wrapper.get("[data-cheat-draft-text]");
        await waitUntil("草稿能写了", () => shown.wrapper.find("[data-cheat-draft-text]").exists() && box().attributes("disabled") === undefined, WAIT);
        const elsewhere = await world.client.draft!("put", {chapter: "2", base: null, patch: {text: "星瑕先上楼", target: 3000}});
        expect(elsewhere.ok).toBe(true);
        await box().setValue("星瑾先上楼");
        await shown.wrapper.get("[data-cheat-turn='items']").trigger("click");
        await waitUntil("列出两份", () => shown.wrapper.find("[data-cheat-draft-clash]").exists(), WAIT);
        const side = (name: "mine" | "theirs"): string => shown.wrapper.get(`[data-cheat-clash-side='${name}'] mark`).text();
        expect([side("mine"), side("theirs")]).toEqual(["瑾", "瑕"]);
        // 目标字数只有那边填了，不是要选的。
        expect(shown.wrapper.get("[data-cheat-draft-clash]").text()).not.toContain("3000");
        await shown.go("people");
        expect(shown.wrapper.find("[data-cheat-draft-clash]").exists()).toBe(true);
        await shown.wrapper.get("[data-cheat-keep='theirs']").trigger("click");
        await waitUntil("收起了", () => !shown.wrapper.find("[data-cheat-draft-clash]").exists());
        await shown.go("write");
        await shown.wrapper.get("[data-cheat-turn='draft']").trigger("click");
        expect((box().element as HTMLTextAreaElement).value).toBe("星瑕先上楼");
    });

    it("草稿单独摆：字、选区跟着走，两块看同一章；看原话选中那一句，点名字翻到那一页；冲突只在草稿那边选；收回后又是一张纸卡", async () => {
        const world = await setupWorld();
        const ids = await seed(world.other);
        const beat = ids["tmp:b2"]!;
        expect((await world.client.draft!("put", {chapter: "2", base: null, patch: {text: "星瑕先上楼。旧信拆开了", sources: [{beat, quote: "旧信拆开了", at: 6}]}})).ok).toBe(true);
        const place = ref<DraftPlace>({form: "stacked", mainDocked: true, dockable: true, arrange: (form) => void (place.value = {...place.value, form})});
        const shown = show(world, "2", place);
        const items = ["星瑕拆开旧信", "两人在钟楼对峙", "星瑕花光了钱"];
        await itemsAre(shown, items);
        const box = () => shown.wrapper.get("[data-cheat-draft-text]");
        const area = () => box().element as HTMLTextAreaElement;
        const ready = () => waitUntil("草稿能写了", () => shown.wrapper.find("[data-cheat-draft-text]").exists() && !area().disabled, WAIT);
        const selected = (): string => area().value.slice(area().selectionStart, area().selectionEnd);
        await shown.wrapper.get("[data-cheat-turn='draft']").trigger("click");
        await ready();
        await box().setValue("星瑕先上楼。旧信拆开了，她没念");
        area().setSelectionRange(2, 5);

        await pickMenu(shown.wrapper.get("[data-cheat-more]").element, "上下摆", "草稿的摆法");
        await waitUntil("草稿单独一块", () => shown.wrapper.find("[data-plot-chapter-draft]").exists());
        expect(shown.items()).toEqual(items);
        expect(shown.wrapper.findAll("[data-cheat-draft-text]")).toHaveLength(1);
        expect(shown.wrapper.get("[data-plot-chapter-draft]").find("[data-cheat-draft-text]").exists()).toBe(true);
        expect([area().value, selected()]).toEqual(["星瑕先上楼。旧信拆开了，她没念", "先上楼"]);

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
        await shown.go("write");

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

        await shown.wrapper.get("[data-cheat-turn='stack']").trigger("click");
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
        await pickMenu(shown.wrapper.get("[data-cheat-more]").element, "作用与字数");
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
        expect(shown.wrapper.get("[data-cheat-target]").text()).toBe("2600字");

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
        await shown.wrapper.get(`[data-cheat-actor="${xia}"]`).trigger("click");
        await waitUntil("只剩星瑕", () => shown.wrapper.findAll("[data-cheat-person-card]").map((item) => item.attributes("data-cheat-person-card")).join() === xia, WAIT);
        await shown.wrapper.get("[data-cheat-open-secrets]").trigger("click");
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
        await shown.wrapper.get("[data-cheat-open-ledger]").trigger("click");
        await shown.wrapper.get("[data-cheat-split-arrange]").trigger("click");
        expect(shown.calls).toEqual([["ledger"], ["split", "2"]]);
    });
});

describe("写前简报与体检", () => {
    it("写前简报：真实的剧情服务拼好这一章的秘密与在场的人，换页签还在，剧情改了标成不是最新的；没有正文的一章体检写明原因", async () => {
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
        await pickMenu(wrapper.get("[data-cheat-more]").element, "写前简报与体检");
        await waitUntil("两行出现", () => wrapper.find("[data-brief-generate]").exists(), {timeoutMs: 12_000});
        const state = (): string | undefined => wrapper.get("[data-chapter-brief]").attributes("data-brief-state");
        await wrapper.get("[data-brief-generate]").trigger("click");
        await waitUntil("简报拼好", () => state() === "ready", {timeoutMs: 12_000});
        expect(wrapper.get("[data-brief-block='secrets']").text()).toContain("星瑕入狱真相");
        expect(wrapper.get("[data-brief-block='people']").text()).toContain("星瑾");
        // 写给写手的说明不列给作者看。
        expect(wrapper.get("[data-brief-block='people']").text()).not.toContain("以下是动机");

        await wrapper.get("[data-cheat-tabs] [data-tab-value='people']").trigger("click");
        await wrapper.get("[data-cheat-tabs] [data-tab-value='write']").trigger("click");
        expect(wrapper.find("[data-brief-block='secrets']").exists()).toBe(true);

        await publish(other.canon, [{ref: {kind: "entry", id: "tmp:new"}, after: drafts.person("tmp:new", "老周")}]);
        await waitUntil("剧情改过", () => state() === "outdated", {timeoutMs: 12_000});
        expect(wrapper.find("[data-brief-block='secrets']").exists()).toBe(true);

        const check = wrapper.get("[data-chapter-check]");
        await waitUntil("读到还没体检", () => check.attributes("data-check-phase") === "none", {timeoutMs: 12_000});
        await wrapper.get("[data-check-run]").trigger("click");
        // 场地里第 1 章没有正文：服务拒绝，不调模型。
        await waitUntil("写明原因", () => check.attributes("data-check-failure") === "chapter-empty", {timeoutMs: 12_000});
        expect(wrapper.get("[data-chapter-check] [data-loop-status]").text()).toBe("这一章还没有正文，写完再体检");
    });});

describe("草稿底栏", () => {
    afterEach(() => {
        vi.useRealTimers();
    });

    it("存得快不写“正在存”，一直写着时不来回换字，没存上马上写明", async () => {
        vi.useFakeTimers();
        const slot = reactive({phase: "ready", draft: {...EMPTY_CHAPTER_DRAFT, text: "星瑕先上楼"}, saving: "idle", failure: null, saved: true, theirs: null, wants: "", avoid: [], leaf: null, caret: null}) as DraftSlot;
        const dock = mount(ChapterDraftDock, {props: {drafts: {slot: () => slot, flush: () => Promise.resolve(), open: () => Promise.resolve()}, chapterId: "2", reason: () => "连不上"}, global: {provide: provideText(port)}});
        cleanups.push(() => dock.unmount());
        const seen: string[] = [];
        const pass = async (saving: DraftSlot["saving"], ms: number): Promise<void> => {
            slot.saving = saving;
            await vi.advanceTimersByTimeAsync(ms);
            const now = dock.get("[data-cheat-draft-state]").text();
            if (now !== seen.at(-1)) seen.push(now);
        };
        await pass("idle", 0);
        await pass("waiting", 300);
        await pass("saving", 100);
        await pass("idle", 1000);
        expect(seen).toEqual(["草稿已存"]);
        // 一直写：每两秒存一次，中间停几十毫秒。
        for (let round = 0; round < 3; round += 1) {
            await pass("waiting", 1900);
            await pass("saving", 60);
            await pass("idle", 40);
        }
        await pass("idle", 1000);
        expect(seen).toEqual(["草稿已存", "正在存", "草稿已存"]);
        slot.failure = {code: "unavailable"};
        await pass("failed", 0);
        expect(seen.at(-1)).toContain("连不上");
    });
});
