/**
 * “章节”视图的宿主（chapters-view.ts；视图的同名 `components/chapters/ChaptersView.md`）接在进程内的真实世界服务上：章与卷
 * 来自世界的 `chapters` 读取与活页夹清单；点一章走打开的回调、打不开时给一条错误通知；折叠状态记在窗口里；字数读全部的章，看得见的先读；当前章跟着编辑器的活动文档；没有章、读取失败、世界断开、没绑定项目几种状态；视图不可见时不占读取。
 * 文件服务在这里是只含目录与正文的小替身（真实文件服务与字数服务的对照在 `chapter-words.test.ts`）。
 */

import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {mount} from "@vue/test-utils";
import {afterEach, beforeEach, describe, expect, it} from "vitest";
import {nextTick, ref, shallowRef} from "vue";
import type {Ref} from "vue";

import {BUILTIN_DIALECT_TABLE, countWords} from "@notnotype/nb-markdown-core";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import type {FilesService} from "nbook/plugins/files/shared/contracts";
import type {ViewContext} from "nbook/plugins/workbench/web/contracts";
import {provideText, testTextPort} from "nbook/shared/testing/text-port";

import {countedClient} from "../testing/counted-client";
import {canonNodeWorld} from "../testing/node-world";
import type {CanonNodeWindow, CanonNodeWorld} from "../testing/node-world";
import type {DocumentCoordinator} from "nbook/plugins/editor/shared/contracts";
import type {ChapterDigest, ChapterEditSource} from "../shared/contracts";
import {createChapterEdits} from "./chapter-edits";
import {createChapterDigests} from "./chapter-digests";
import type {ChapterDigestRegistry} from "./chapter-digests";
import {createChapterWords} from "./chapter-words";
import type {ChapterWords} from "./chapter-words";
import ChaptersView from "./components/chapters/ChaptersView.vue";
import {createChapterFileTitles} from "./chapter-file-titles";
import {chaptersViewState, createChaptersViewHost} from "./chapters-view";
import type {ChaptersViewState} from "./chapters-view";
import {canonCatalogs} from "./text";
import {createCanonWorld} from "./world";
import type {CanonWorld} from "./world";

const port = testTextPort("zh-CN", {"nbook.canon": canonCatalogs});

let tmp: string;
let venue: CanonNodeWorld | null = null;
const cleanups: Array<() => void> = [];

beforeEach(async () => {
    tmp = await createTestTmpRoot("neuro-book-canon", "chapters-view");
});

afterEach(async () => {
    for (const cleanup of cleanups.splice(0)) cleanup();
    await venue?.close();
    venue = null;
    await rm(tmp, {recursive: true, force: true});
    document.body.innerHTML = "";
});

/**
 * 活页夹清单与章节文件；没写时项目里没有活页夹。章的标题是世界从文件名里读的（`00001-入学.md`），所以要有文件；正文由下面的
 * 文件服务替身给，磁盘上的文件是空的。
 */
async function binder(xml: string, names: readonly string[] = Object.keys(TEXTS)): Promise<void> {
    const dir = join(tmp, "Book", "manuscripts.binder");
    await mkdir(dir, {recursive: true});
    await writeFile(join(dir, "binder.xml"), xml);
    for (const name of names) await writeFile(join(dir, name), "");
}

const BOOK = '<binder nextId="6"><group title="卷一"><chapter id="1" title="入学"/><chapter id="2" title="打工"/></group><group title="卷二"><chapter id="3" title="回家"/><chapter id="4"/></group><chapter id="5" title="后记"/></binder>';

/** 目录与正文文件的小替身：按名字给正文，记下读过的文件。 */
function textFiles(texts: Readonly<Record<string, string>>): {readonly files: Pick<FilesService, "list" | "read" | "watch">; readonly reads: string[]} {
    const reads: string[] = [];
    const files: Pick<FilesService, "list" | "read" | "watch"> = {
        list: () => Promise.resolve({ok: true, value: {folder: "binder", contentRoot: null, entries: Object.keys(texts).map((name) => ({name, kind: "file" as const}))}}),
        read: (address) => {
            reads.push(address);
            const name = address.slice(address.lastIndexOf("/") + 1);
            const text = texts[name];
            return Promise.resolve(text === undefined ? {ok: false, code: "not-found", detail: name} : {ok: true, value: {text, baseline: {hash: name}}});
        },
        watch: () => () => undefined,
    };
    return {files, reads};
}

const TEXTS: Record<string, string> = {
    "00001-入学.md": "店长塞给她两百块。",
    "00002-打工.md": "她数了数钱。",
    "00003-回家.md": "天黑了。",
    "00004-.md": "一二三",
    "00005-后记.md": "完。",
};

interface Setup {
    readonly world: CanonWorld;
    /** 另一个窗口的世界客户端：从别处写世界。 */
    readonly other: CanonNodeWindow;
    readonly state: ChaptersViewState;
    readonly opened: string[];
    readonly failures: string[][];
    readonly reads: string[];
    readonly active: Ref<string>;
    readonly digests: ChapterDigestRegistry;
    readonly today: Ref<number | null>;
    readonly calls: () => string[];
    /** 目录与编排页共用的字数。 */
    readonly words: () => ChapterWords;
    view(visible?: Ref<boolean>): ReturnType<typeof mount>;
}

async function setup(options: {readonly texts?: Record<string, string>; readonly openResult?: boolean; readonly edits?: ChapterEditSource; readonly documents?: DocumentCoordinator; readonly addressOf?: (chapter: string) => Promise<string | null>} = {}): Promise<Setup> {
    venue = await canonNodeWorld(tmp);
    const mine = await venue.window("mine");
    const other = await venue.window("other");
    const {client, calls} = countedClient(mine.canon);
    const world = createCanonWorld(client);
    cleanups.push(() => world.dispose());
    const state = chaptersViewState();
    const opened: string[] = [];
    const failures: string[][] = [];
    const {files, reads} = textFiles(options.texts ?? TEXTS);
    let words: ChapterWords | null = null;
    cleanups.push(() => words?.dispose());
    const active = ref("");
    const digests = createChapterDigests();
    const today = ref<number | null>(null);
    const edits = createChapterEdits();
    if (options.edits !== undefined) edits.register(options.edits);
    const chapterWords = (): ChapterWords => (words ??= createChapterWords({files, dialects: BUILTIN_DIALECT_TABLE}));
    const host = createChaptersViewHost(ChaptersView, {
        edits,
        documents: options.documents ?? null,
        ...(options.addressOf === undefined ? {} : {addressOf: options.addressOf}),
        world,
        state,
        open: (chapter) => {
            opened.push(chapter);
            return Promise.resolve(options.openResult ?? true);
        },
        words: chapterWords,
        activeAddress: () => (active.value === "" ? null : active.value),
        digests,
        todayAdded: () => today.value,
        failed: (title, message) => failures.push([title, message]),
    });
    return {
        world, other, state, opened, failures, reads, active, digests, today,
        calls: () => calls.map((call) => call.method),
        words: chapterWords,
        view: (visible) => {
            const context: ViewContext | undefined = visible === undefined ? undefined : {id: "nbook.canon.chapters", generation: 1, visible, location: ref("sidebar")};
            const wrapper = mount(host, {props: context === undefined ? {} : {context}, global: {provide: provideText(port)}, attachTo: document.body});
            cleanups.push(() => wrapper.unmount());
            return wrapper;
        },
    };
}

const rowIds = (wrapper: ReturnType<typeof mount>): Array<string | undefined> => wrapper.findAll("[role='treeitem']").map((row) => row.attributes("data-tree-id"));
/** 一章行尾的字；这一行还没画出来时是空串。 */
const wordsOf = (wrapper: ReturnType<typeof mount>, chapter: string): string => {
    const cell = wrapper.find(`[data-chapter="${chapter}"] [data-chapter-words]`);
    return cell.exists() ? cell.text() : "";
};

/** 正文对应的行尾字数（与编辑器状态栏同一个数法）。 */
/** 行尾写的样子：数后面带单位。 */
const wordsLabel = (name: string): string => `${wordsText(name)} 字`;
const wordsText = (name: string): string => `${String(countWords(TEXTS[name]!, BUILTIN_DIALECT_TABLE))}`;

describe("章节视图", () => {
    it("停放期间读到的字数不重画目录；回到前台时是最新的", async () => {
        await binder(BOOK);
        const {digests, words, view} = await setup();
        const table = shallowRef<ReadonlyMap<string, ChapterDigest>>(new Map());
        digests.register({digests: () => table.value, want: () => undefined});
        const visible = ref(true);
        const wrapper = view(visible);
        await waitUntil("字数", () => wordsOf(wrapper, "1") === wordsLabel("00001-入学.md"));
        visible.value = false;
        await nextTick();
        const shown = {...wrapper.getComponent(ChaptersView).props()};
        // 编排页还在要字数：共用的那一份照样变。
        words().want(["99"], "arrange");
        await waitUntil("别处要的那一章读完", () => words().counts.value.has("99"));
        table.value = new Map([["1", {beats: 1, written: 0, line: "停放时改的"}]]);
        await nextTick();
        expect(wrapper.getComponent(ChaptersView).props("counts")).toBe(shown.counts);
        expect(wrapper.getComponent(ChaptersView).props("digests")).toBe(shown.digests);
        visible.value = true;
        await nextTick();
        expect(wrapper.getComponent(ChaptersView).props("digests")).toEqual({"1": {beats: 1, written: 0, line: "停放时改的"}});
        expect(wrapper.getComponent(ChaptersView).props("counts")).toHaveProperty("99");
    });

    it("按活页夹列出卷与章：章名来自清单，没有标题的写“第 N 章”，字数读到后写在行尾", async () => {
        await binder(BOOK);
        const {view} = await setup();
        const wrapper = view();
        await waitUntil("目录", () => rowIds(wrapper).length === 7);
        expect(rowIds(wrapper)).toEqual(["group:/卷一", "chapter:1", "chapter:2", "group:/卷二", "chapter:3", "chapter:4", "chapter:5"]);
        expect(wrapper.get("header").text()).toContain("5 章");
        expect(wrapper.get('[data-chapter="1"]').text()).toContain("入学");
        expect(wrapper.get('[data-chapter="4"]').text()).toContain("第 4 章");
        await waitUntil("字数", () => wordsOf(wrapper, "4") === wordsLabel("00004-.md"));
        expect(wordsOf(wrapper, "1")).toBe(wordsLabel("00001-入学.md"));
    });

    it("编辑器标签的章名和目录写的一样：没有名字的写第几章，章表没点名的用文件里的名字，别的文件不管", async () => {
        await binder(BOOK);
        const {world, view} = await setup();
        const wrapper = view();
        await waitUntil("目录", () => rowIds(wrapper).length === 7);
        const titles = createChapterFileTitles(world);
        cleanups.push(() => titles.release());
        const shown = (name: string) => {
            const given = titles.of(`project://manuscripts.binder/${name}`);
            return given === null ? null : [port.t(given.title), given.detail === undefined ? null : port.t(given.detail)];
        };
        const inOutline = (chapter: string) => wrapper.get(`[data-chapter="${chapter}"] .chapters-row__name`).text();
        expect(shown("00001-入学.md")).toEqual([inOutline("1"), "第 1 章"]);
        expect(shown("00005-后记.md")).toEqual([inOutline("5"), "第 5 章"]);
        expect(shown("00004-.md")).toEqual([inOutline("4"), null]);
        expect(shown("00009-草稿.md")).toEqual(["草稿", null]);
        expect(shown("00009-.md")).toBeNull();
        expect(shown("binder.xml")).toBeNull();
        expect(titles.of("project://notes/00001-入学.md")).toBeNull();
    });

    it("字数读全部的章，当前章最先、收起的卷里的最后；重新挂上不再读已缓存的", async () => {
        await binder(BOOK);
        const {state, reads, active, view} = await setup();
        state.collapsed.value = ["group:/卷一"];
        active.value = "project://manuscripts.binder/00005-后记.md";
        const wrapper = view();
        await waitUntil("全书的字数", () => wrapper.find("[data-chapters-total]").exists());
        const order = reads.map((address) => address.slice(address.lastIndexOf("/") + 1, address.lastIndexOf("/") + 6));
        expect(order).toEqual(["00005", "00003", "00004", "00001", "00002"]);

        wrapper.unmount();
        const again = view();
        await waitUntil("再次挂上", () => again.find("[data-chapters-total]").exists());
        expect(reads).toHaveLength(5);
    });

    it("微摘与今日字数：目录看得见才让来源开始读；来源的数变了，目录跟着变；没有今日读数时不写", async () => {
        await binder(BOOK);
        const {digests, today, view} = await setup();
        const table = shallowRef(new Map<string, ChapterDigest>());
        let wanted = 0;
        digests.register({digests: () => table.value, want: () => void (wanted += 1)});
        const visible = ref(false);
        const wrapper = view(visible);
        await nextTick();
        expect(wanted).toBe(0);
        visible.value = true;
        await waitUntil("目录", () => rowIds(wrapper).length === 7);
        expect(wanted).toBe(1);
        expect(wrapper.find("[data-chapter-digest]").exists()).toBe(false);
        table.value = new Map([["1", {beats: 2, written: 0, line: "领钱"}]]);
        await nextTick();
        expect(wrapper.get('[data-chapter="1"] [data-chapter-beats]').text()).toContain("还差 2 条");
        await wrapper.get("[data-chapters-density]").trigger("click");
        [...document.querySelectorAll<HTMLElement>("[role='menuitemradio']")].find((item) => item.textContent!.includes("摘要"))!.click();
        await waitUntil("换成展开全部摘要", () => wrapper.find("[data-chapter-digest]").exists());
        expect(wrapper.get('[data-chapter="1"] [data-chapter-digest]').text()).toBe("领钱");
        expect(wrapper.find("[data-chapters-today]").exists()).toBe(false);
        today.value = 30;
        await nextTick();
        expect(wrapper.get("[data-chapters-today]").text()).toBe("今日 30 字");
    });

    it("点一章走打开的回调（章 id）；打不开时有一条错误通知", async () => {
        await binder(BOOK);
        const ok = await setup();
        const wrapper = ok.view();
        await waitUntil("目录", () => rowIds(wrapper).length === 7);
        await wrapper.get('[data-chapter="2"]').trigger("click");
        expect(ok.opened).toEqual(["2"]);
        expect(ok.failures).toEqual([]);
        await venue!.close();
        venue = null;
        for (const cleanup of cleanups.splice(0)) cleanup();

        await binder(BOOK);
        const bad = await setup({openResult: false});
        const second = bad.view();
        await waitUntil("目录", () => rowIds(second).length === 7);
        await second.get('[data-chapter="2"]').trigger("click");
        await waitUntil("通知", () => bad.failures.length === 1);
        expect(bad.failures[0]![0]).toBe("没能打开这一章");
    });

    it("当前章跟着编辑器的活动文档：只认活页夹里的章节文件", async () => {
        await binder(BOOK);
        const {active, view} = await setup();
        const wrapper = view();
        await waitUntil("目录", () => rowIds(wrapper).length === 7);
        expect(wrapper.findAll("[aria-current='true']")).toHaveLength(0);
        active.value = "project://manuscripts.binder/00003-回家.md";
        await waitUntil("高亮第 3 章", () => wrapper.get('[data-chapter="3"]').attributes("aria-current") === "true");
        active.value = "project://notes.md";
        await waitUntil("别的文件不高亮", () => wrapper.findAll("[aria-current='true']").length === 0);
    });

    it("没有章：一句话，没有按钮", async () => {
        const {view} = await setup();
        const wrapper = view();
        await waitUntil("空状态", () => wrapper.find("[data-chapters-empty]").exists());
        expect(wrapper.find("button").exists()).toBe(false);
    });

    it("项目实例停止：读到过的目录留着，底部有“世界已断开”与“重试”", async () => {
        await binder(BOOK);
        const {view} = await setup();
        const wrapper = view();
        await waitUntil("目录", () => rowIds(wrapper).length === 7);
        await venue!.endProject();
        await waitUntil("断开提示", () => wrapper.find("[data-chapters-disconnected]").exists(), {timeoutMs: 10_000});
        expect(wrapper.get("[data-chapters-disconnected] button").text()).toBe("重试");
        expect(rowIds(wrapper)).toHaveLength(7);
    });

    it("还没读到目录世界就断开了：整块是读取失败，带“重试”", async () => {
        await binder(BOOK);
        const {view} = await setup();
        await venue!.endProject();
        const wrapper = view();
        await waitUntil("失败状态", () => wrapper.find("[data-chapters-failed]").exists(), {timeoutMs: 10_000});
        expect(wrapper.get("[data-chapters-failed] button").text()).toBe("重试");
        expect(wrapper.find("[role='tree']").exists()).toBe(false);
    });

    it("视图不可见时不占着读取：别处发布不重读章表；回到前台再读", async () => {
        await binder(BOOK);
        const {world, other, calls, view} = await setup();
        const visible = ref(true);
        const wrapper = view(visible);
        await waitUntil("目录", () => rowIds(wrapper).length === 7);
        const chaptersRead = (): number => calls().filter((method) => method === "chapters").length;

        visible.value = false;
        await nextTick();
        const before = chaptersRead();
        const status = await other.canon.call("status", {});
        if (!status.ok) throw new Error(JSON.stringify(status.failure));
        const published = await other.canon.publish({requestId: "chapters-view-bump", by: {kind: "author"}, what: "edit", title: "写入", baseVersion: status.value.version, puts: [{ref: {kind: "entry", id: "tmp:1"}, after: {id: "tmp:1", type: "nbook.canon.person", parent: null, folder: "人物", order: 1, init: {name: "星瑕", aliases: [], summary: "", text: [], data: {}}}}]});
        if (!published.ok) throw new Error(JSON.stringify(published.failure));
        // 读取层收到这次发布、重读完状态时，要重读的读取已经和状态一起发出去了。
        await waitUntil("读取层知道了新版本", () => world.status.value.data?.version === published.value.version);
        expect(chaptersRead()).toBe(before);

        visible.value = true;
        await waitUntil("回到前台以后重读", () => chaptersRead() > before);
        expect(rowIds(wrapper)).toHaveLength(7);
    });

    it("窗口没有绑定项目：只有一句“打开作品后可用”", () => {
        const host = createChaptersViewHost(ChaptersView, {world: null, state: chaptersViewState(), open: () => Promise.resolve(true), words: () => null});
        const wrapper = mount(host, {global: {provide: provideText(port)}});
        cleanups.push(() => wrapper.unmount());
        expect(wrapper.text()).toBe("打开作品后可用");
    });
});

/** 只认得改名与删章的写入来源，记下写的那一刻。 */
function source(log: string[], result: Awaited<ReturnType<ChapterEditSource["deleteChapter"]>> = {ok: true}): ChapterEditSource {
    const refuse = () => Promise.resolve({ok: false as const, reason: "用例没有用到"});
    const write = (name: string) => () => {
        log.push(name);
        return Promise.resolve(result);
    };
    return {want: () => undefined, createChapter: refuse, moveChapter: refuse, moveChapters: refuse, createVolume: refuse, renameVolume: refuse, moveVolume: refuse, deleteVolume: refuse, undo: refuse, redo: refuse, renameChapter: write("改名"), deleteChapter: write("删章")};
}
/** 编辑器的文档协调器：只记先后。真的那一个在 e2e 里验（`e2e/chapter-outline-edit.e2e.ts`）。 */
function documents(log: string[], blocked = false): DocumentCoordinator {
    return {
        affected: () => [],
        begin: (addresses) => {
            if (blocked) return Promise.resolve({ok: false, reason: "blocked", documents: addresses.map((address) => ({address, state: "conflict"}))});
            log.push("让开");
            return Promise.resolve({ok: true, lease: {end: (end) => log.push(`放开 ${JSON.stringify(end.kind === "done" ? end.moved : end.kind)}`)}});
        },
        save: () => {
            log.push("存下");
            return Promise.resolve([]);
        },
        translate: (_, token) => token,
        close: (addresses) => log.push(`关掉 ${addresses.join()}`),
    };
}

describe("改名、删章与编辑器里开着的那一份", () => {
    const press = async (wrapper: ReturnType<typeof mount>, key: string): Promise<void> => {
        await wrapper.get("[role='tree']").trigger("keydown", {key});
    };
    const confirm = (): void => [...document.querySelectorAll<HTMLButtonElement>("[role='alertdialog'] button")].at(-1)!.click();

    it("改名：先存下、让开旧文件，写完把标签带到新文件；写入被拒时不带", async () => {
        await binder(BOOK);
        const log: string[] = [];
        let name = "00004-.md";
        const {view, active} = await setup({
            edits: {...source(log), renameChapter: () => {
                log.push("改名");
                name = "00004-夜里.md";
                return Promise.resolve({ok: true});
            }},
            documents: documents(log),
            addressOf: () => Promise.resolve(`project://manuscripts.binder/${name}`),
        });
        active.value = "project://manuscripts.binder/00004-.md";
        const wrapper = view();
        await waitUntil("目录", () => rowIds(wrapper).length === 7);
        await press(wrapper, "F2");
        await wrapper.get("[data-outline-name]").setValue("夜里");
        await wrapper.get("[data-outline-name]").trigger("keydown", {key: "Enter"});
        await waitUntil("改完", () => log.length === 4);
        expect(log).toEqual(["存下", "让开", "改名", '放开 [{"from":"project://manuscripts.binder/00004-.md","to":"project://manuscripts.binder/00004-夜里.md"}]']);
    });

    it("编辑器里有解决不了的改动：不写，原因写在输入框下面", async () => {
        await binder(BOOK);
        const log: string[] = [];
        const {view, active} = await setup({edits: source(log), documents: documents(log, true), addressOf: () => Promise.resolve("project://manuscripts.binder/00001-入学.md")});
        active.value = "project://manuscripts.binder/00001-入学.md";
        const wrapper = view();
        await waitUntil("目录", () => rowIds(wrapper).length === 7);
        await press(wrapper, "F2");
        await wrapper.get("[data-outline-name]").setValue("夜里");
        await wrapper.get("[data-outline-name]").trigger("keydown", {key: "Enter"});
        await waitUntil("原因", () => wrapper.find("[data-outline-name-error]").exists());
        expect(wrapper.get("[data-outline-name-error]").text()).toContain("没处理完的改动");
        expect(log).toEqual(["存下"]);
    });

    it("删掉正开着的章：关掉它，打开下一章；删掉最后一章时打开前一章；被拒时标签留着", async () => {
        const empty = {"00001-入学.md": "", "00002-打工.md": ""};
        await binder('<binder nextId="3"><chapter id="1"/><chapter id="2"/></binder>', Object.keys(empty));
        const log: string[] = [];
        let result: Awaited<ReturnType<ChapterEditSource["deleteChapter"]>> = {ok: true};
        const {view, active, opened} = await setup({
            texts: empty,
            edits: {...source(log), deleteChapter: (chapter) => source(log, result).deleteChapter(chapter)},
            documents: documents(log),
            addressOf: (chapter) => Promise.resolve(`project://manuscripts.binder/0000${chapter}`),
        });
        const wrapper = view();
        await waitUntil("目录", () => rowIds(wrapper).length === 2);
        for (const [chapter, name, neighbour] of [["1", "入学", "2"], ["2", "打工", "1"]] as const) {
            log.length = 0;
            active.value = `project://manuscripts.binder/0000${chapter}-${name}.md`;
            await waitUntil("当前章", () => wrapper.find(`[data-chapter="${chapter}"][data-focused]`).exists());
            await press(wrapper, "Delete");
            await waitUntil("确认框", () => document.querySelector("[role='alertdialog']") !== null);
            confirm();
            await waitUntil("换到相邻的一章", () => opened.at(-1) === neighbour);
            expect(log).toEqual(["存下", "让开", "删章", "放开 []", `关掉 project://manuscripts.binder/0000${chapter}`]);
            await waitUntil("确认框收起", () => document.querySelector("[role='alertdialog']") === null);
        }
        log.length = 0;
        result = {ok: false, reason: "这一章已有正文，不能删除"};
        await press(wrapper, "Delete");
        await waitUntil("确认框", () => document.querySelector("[role='alertdialog']") !== null);
        confirm();
        await waitUntil("原因", () => document.querySelector("[role='alertdialog']")!.textContent!.includes("已有正文"));
        expect(log).toEqual(["存下", "让开", "删章", "放开 []"]);
        expect(opened).toHaveLength(2);
    });
});

it("只有空卷、没有章：照样列出卷", async () => {
    await binder('<binder nextId="1"><group title="卷一"/></binder>', []);
    const {view} = await setup({texts: {}});
    const wrapper = view();
    await waitUntil("空卷", () => rowIds(wrapper).length === 1);
    expect(wrapper.get("[data-volume-stats]").text()).toBe("0 章");
});
