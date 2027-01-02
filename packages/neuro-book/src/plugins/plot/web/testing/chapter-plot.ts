/**
 * “本章剧情”面板测试的场地：真实的世界服务与存储，两个人、一条伏笔、一件秘密，三章。`chapter-plot.dom.test.ts` 与
 * `chapter-plot-hands.dom.test.ts` 共用；场地与挂着的组件由 `chapterPlotVenue` 在每条用例后收掉。
 */

import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {mount} from "@vue/test-utils";
import {afterEach, beforeEach} from "vitest";
import {defineComponent, Fragment, h, ref, shallowRef} from "vue";
import type {Ref} from "vue";

import type {Mark, TellingDraft} from "@notnotype/nb-canon";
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
import type {CheatPane, LegacyCheatPane} from "../beats/chapter-pane";
import type {ChapterWriting} from "../beats/chapter-write";
import type {DraftPlace} from "../beats/draft-place";
import type {FirstChapter} from "../beats/first-chapter-record";
import {createPlotBeatsSharedStore} from "../beats/shared-store";
import type {PlotBeatsSharedStore} from "../beats/shared-store";
import ChapterCheatView from "../components/beats/ChapterCheatView.vue";
import ChapterDraftView from "../components/beats/ChapterDraftView.vue";
import {PROSE_SAMPLE_NS, PROSE_SAMPLE_WORDS} from "../lab/prose-sample";
import {plotCatalogs} from "../text";

export const port = testTextPort("zh-CN", {"nbook.canon": canonCatalogs, "nbook.plot": plotCatalogs, [PROSE_SAMPLE_NS]: {source: "zh-CN", catalogs: PROSE_SAMPLE_WORDS}});

let tmp = "";
let venue: CanonNodeWorld | null = null;
export const cleanups: Array<() => void> = [];

/** 在测试文件顶层调一次：每条用例前搭一处临时作品，之后全收掉。 */
export function chapterPlotVenue(): void {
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
}

/** 第 2 章的正文；世界要过一会儿才读到。 */
export const writeProse = (text: string): Promise<void> => writeFile(join(tmp, "Book", "manuscripts.binder", "00002-旧信浮现.md"), text);

export type Window = Awaited<ReturnType<CanonNodeWorld["window"]>>;
export async function setupWorld(): Promise<{readonly reads: CanonReads; readonly client: PlotAuthorClient; readonly other: Window}> {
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

export const chapterFile = (id: string): string => `project://manuscripts.binder/0000${id}-章.md`;
export const told = (chapter: string, order: number, marks: readonly Mark[] = []): TellingDraft => ({source: "outline", chapter, order, anchor: `${chapter}-${String(order)}`, marks: [...marks]});
export const present = (...ids: readonly string[]) => ids.map((who) => ({who, role: "present" as const}));

export function show(world: {readonly reads: CanonReads; readonly client: PlotAuthorClient}, chapter: string, place?: Ref<DraftPlace>, firstChapter: FirstChapter | null = null, writing: ChapterWriting | null = null, prepare: (store: PlotBeatsSharedStore) => void = () => undefined, initialState: LegacyCheatPane | null = null) {
    const store = createPlotBeatsSharedStore(world.reads, world.client);
    cleanups.push(() => store.dispose());
    prepare(store);
    const calls: unknown[][] = [];
    const call = (name: string) => (...given: unknown[]): void => void calls.push([name, ...given]);
    const activeDocument = ref(chapter === "" ? "" : chapterFile(chapter));
    /** 眼前开着哪几章；测试里改它就是分屏。 */
    const visibleChapters = shallowRef<readonly string[]>([]);
    const shared = {reads: world.reads, client: world.client, beatsStore: store, activeDocument, visibleChapters, onOpenEntry: call("entry"), onOpenModels: call("models")};
    // 同工作台：草稿不留在粗纲页时另有一块画它。
    const wrapper = mount(defineComponent(() => () => h(Fragment, [
        h(ChapterCheatView, {
            ...shared,
            draftPlace: place?.value ?? null,
            firstChapter,
            writing,
            initialState,
            onOpenChapter: call("chapter"),
            onOpenCausalNet: call("net"), onOpenArrange: call("arrange"), onOpenArrangeSplit: call("split"),
            onOpenLedger: call("ledger"), onOpenDecisions: call("decisions"), onOpenSecrets: call("secrets"),
        }),
        place === undefined || place.value.form === "stacked" ? null : h(ChapterDraftView, {...shared, place: place.value}),
    ])), {
        global: {provide: provideText(port)},
        attachTo: document.body,
    });
    cleanups.push(() => wrapper.unmount());
    const items = (): string[] => wrapper.findAll("[data-cheat-beat] [data-cheat-toggle], [data-cheat-beat] [data-cheat-edit-text]").map((item) => (item.element instanceof HTMLTextAreaElement ? `改：${item.element.value}` : item.text()));
    const row = (sentence: string) => wrapper.findAll("[data-cheat-beat]").find((item) => item.find("[data-cheat-toggle]").exists() && item.get("[data-cheat-toggle]").text().includes(sentence))!;
    const go = async (tab: CheatPane): Promise<void> => {
        await wrapper.get(`[data-tab-value="${tab}"]`).trigger("click");
        await waitUntil("换了页", () => wrapper.find(`[data-cheat-pane="${tab}"]`).exists());
    };
    return {wrapper, store, calls, activeDocument, visibleChapters, items, row, go};
}
export type Shown = ReturnType<typeof show>;

export const WAIT = {timeoutMs: 12_000};
/** 打开一个菜单点其中一项；`through` 是先展开的子菜单。 */
export async function pickMenu(trigger: Element, label: string, through?: string): Promise<void> {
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
export const lineMenu = (shown: Shown, sentence: string): Element => shown.row(sentence).get("[data-cheat-line-menu]").element;
export const itemsAre = (shown: Shown, expected: readonly string[]) => waitUntil(`条目是 ${expected.join("、")}`, () => shown.items().join("\n") === expected.join("\n"), WAIT);

/** 能改钱、能记关系的人。 */
export function person(id: string, name: string) {
    const entry = drafts.person(id, name);
    return {...entry, init: {...entry.init, data: {...entry.init.data,
        rel: {type: REL_COMPONENT, version: 1, enabled: true, fields: {关系: []}},
        panel: {type: PANEL_COMPONENT, version: 1, enabled: true, fields: {金钱: 100}, declared: [{id: "金钱", label: "金钱", kind: "number" as const, unit: "元"}]},
    }}};
}

/** 两个人、一条伏笔、一件秘密；第 2 章三拍，第三拍改了钱。 */
export async function seed(other: Window): Promise<Readonly<Record<string, string>>> {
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
