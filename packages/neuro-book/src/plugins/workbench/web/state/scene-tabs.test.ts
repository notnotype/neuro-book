/**
 * 每个场景停在哪个编辑器标签（docs/specs/ui/workbench-shell.md 输出 46）：来回换场景不丢标签、各回各的，与 IDE 模式之间跟着走；场景只画属于它的标签；
 * 在场景里明确打开的东西一定看得见。场景 store 用真实 Storage，布局文档与编辑组操作用内存实现（与工作台的是同一份操作），
 * 编辑器一侧只有“标签 id 到地址”的表：真实的编辑器由 `e2e/workbench-scenes.e2e.ts` 覆盖。
 */

import {afterAll, afterEach, beforeAll, expect, it} from "bun:test";
import {rm} from "node:fs/promises";
import {join} from "node:path";

import {shallowRef} from "@vue/reactivity";

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {ARRANGE_SCENE_ID, CAUSAL_SCENE_ID, PLOT_SCENES} from "nbook/plugins/plot/shared/scenes";
import {CAUSAL_NET_PAGE, CHAPTER_ARRANGE_PAGE, CHAPTER_CHEAT_PAGE, LEDGER_PAGE} from "nbook/plugins/plot/shared/sidebar";
import {storageKey} from "nbook/plugins/storage/shared/contracts";
import {storageWorld} from "nbook/plugins/storage/testing/world";
import type {StorageWorld} from "nbook/plugins/storage/testing/world";

import {editorTabKey} from "../../shared/contracts";
import type {EditorTabInfo, PanelTabs} from "../../shared/contracts";
import {createMemoryEditorPanels} from "../../shared/editor-panels";
import {AGENT_SCENE_ID, BUILTIN_SCENE_CONTRIBUTIONS, CANON_SCENE_ID, WRITING_SCENE_ID} from "../../shared/scenes";
import {projectSceneLayout} from "./scene-projection";
import {buildSceneCatalog, sceneStoreFor} from "./scene-store";
import type {SceneStore} from "./scene-store";
import {createSceneTabs} from "./scene-tabs";

let tmp = "";
let counter = 0;
const worlds: StorageWorld[] = [];

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-workbench", "scene-tabs");
});
afterEach(async () => {
    for (const world of worlds.splice(0)) for (const result of await world.close()) expect(result).toMatchObject({status: "closed"});
});
afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

const CATALOG = buildSceneCatalog([
    ...BUILTIN_SCENE_CONTRIBUTIONS.map(({capability, id, declaration}) => ({capability, id, plugin: "nbook.workbench", entry: null, location: "browser" as const, declaration})),
    ...Object.entries(PLOT_SCENES).map(([id, declaration]) => ({capability: "workbench.scenes", id, plugin: "nbook.plot", entry: null, location: "browser" as const, declaration})),
]);

const CHAPTER = "project://binder/1.md";
const NOTES = "project://notes/a.md";
const ENTRY = "page://nbook.canon.entry?linwan";
const GALLERY = "page://nbook.canon.gallery";
const LEDGER = `page://${LEDGER_PAGE}`;
const CAUSAL = `page://${CAUSAL_NET_PAGE}`;
const ARRANGE = `page://${CHAPTER_ARRANGE_PAGE}`;

/** 一个窗口：`open` 是用户或别的插件打开一个地址，`split` 在右边另开一组。 */
async function openWindow(options: {readonly pages?: boolean} = {}) {
    counter += 1;
    const world = await storageWorld(join(tmp, `case-${String(counter)}`), []);
    worlds.push(world);
    const hosted: {scenes: SceneStore | null; signal: AbortSignal | null} = {scenes: null, signal: null};
    const plugin: PluginDefinition = {
        id: "nbook.workbench",
        entries: [{
            id: "browser",
            location: "browser",
            activationEvents: ["onStartup"],
            dependencies: [{key: diagnosticsKey}, {key: storageKey}],
            activate: (context) => {
                const scenes = sceneStoreFor(false).create(context, {storage: context.services.require(storageKey), diagnostics: context.services.require(diagnosticsKey)});
                scenes.actions.acceptScenes(CATALOG);
                hosted.scenes = scenes;
                hosted.signal = context.signal;
                return {};
            },
        }],
    };
    await world.window("w1", "c1", [plugin], {bound: false});
    const scenes = hosted.scenes!;
    await waitUntil("场景记录就绪", () => scenes.state.ready);

    const memory = createMemoryEditorPanels();
    const addresses = new Map<string, string>();
    const pages = shallowRef(options.pages ?? true);
    const info = shallowRef<EditorTabInfo | null>(null);
    const tabs = createSceneTabs({scenes, document: () => memory.document(), info, signal: hosted.signal!});
    const {tabs: ops, tree}: {tabs: PanelTabs; tree: typeof memory.tree} = tabs.wrap(memory);

    const open = (address: string, panel = memory.tree.current.value): string => {
        const existing = [...addresses].find(([, known]) => known === address)?.[0];
        if (existing !== undefined && memory.tabs.panels.value.some((entry) => entry.tabs.includes(existing))) {
            ops.activate(existing);
            return existing;
        }
        const id = `t${String(addresses.size + 1)}`;
        addresses.set(id, address);
        ops.insert(panel, id, memory.tabs.panels.value.find((entry) => entry.id === panel)!.tabs.length);
        return id;
    };
    info.value = {
        address: (tabId) => addresses.get(tabId) ?? null,
        activate: (tabId) => ops.activate(tabId),
        pageAvailable: () => pages.value,
        openPage: (id) => open(`page://${id}`) !== "",
    };

    /** 用户看得见的：每块画出来的编辑组开着什么；空态是 null。 */
    const seen = (): Array<string | null> => {
        const scene = scenes.state.mode === "scene" ? scenes.state.activeScene : null;
        const doc = memory.document();
        const projected = scene === null ? {doc, removedPanels: new Set<string>()} : projectSceneLayout(doc, {scene, ephemeral: scenes.state.ephemeral, tabShown: tabs.shown}, 1440);
        return memory.tabs.panels.value.filter((entry) => !projected.removedPanels.has(entry.id)).map((entry) => {
            const active = projected.doc.panels[entry.id]!.active;
            return active === null ? null : (addresses.get(active.slice("tab:".length)) ?? "?");
        });
    };
    const opened = (): string[] => memory.tabs.panels.value.flatMap((entry) => entry.tabs).map((id) => addresses.get(id)!);
    const listed = (): string[] => memory.tabs.panels.value.flatMap((entry) => entry.tabs).filter((id) => tabs.shown(editorTabKey(id))).map((id) => addresses.get(id)!);
    const id = (address: string): string => [...addresses].find(([, known]) => known === address)![0];
    return {scenes, tabs, ops, tree, pages, open, id, seen, opened, listed, active: () => addresses.get(memory.tabs.panels.value.find((entry) => entry.id === memory.tree.current.value)?.active ?? "") ?? null};
}

it("换五个场景再回来、场景与 IDE 来回切：标签一个不少，每处都停在离开时的那一个", async () => {
    const win = await openWindow();
    win.scenes.actions.setMode("ide");
    for (const address of [NOTES, ENTRY, CHAPTER]) win.open(address);
    win.open(ENTRY);
    expect(win.seen()).toEqual([ENTRY]);

    win.scenes.actions.selectScene(WRITING_SCENE_ID);
    win.open(CHAPTER);
    win.scenes.actions.selectScene(CANON_SCENE_ID);
    expect(win.seen()).toEqual([ENTRY]);
    win.scenes.actions.selectScene(CAUSAL_SCENE_ID);
    expect(win.seen()).toEqual([CAUSAL]);
    win.scenes.actions.selectScene(ARRANGE_SCENE_ID);
    expect(win.seen()).toEqual([ARRANGE]);
    win.scenes.actions.selectScene(AGENT_SCENE_ID);
    win.scenes.actions.selectScene(WRITING_SCENE_ID);
    expect(win.seen()).toEqual([CHAPTER]);
    // 命令认的是文档里的活动标签：它就是眼前这一个。
    expect(win.active()).toBe(CHAPTER);

    // 去 IDE 模式时眼前的标签跟着过去，不退回 IDE 模式上次停的那一个。
    win.scenes.actions.setMode("ide");
    expect(win.seen()).toEqual([CHAPTER]);
    expect(win.opened().sort()).toEqual([NOTES, CHAPTER, ENTRY, GALLERY, CAUSAL, ARRANGE].sort());
});

it("“场景 | IDE”来回切，眼前的标签跟着走：在 IDE 模式里换到另一份文件、打开设定条目，切回来仍是它；点名去写作景时只带文件", async () => {
    const win = await openWindow();
    win.open(CHAPTER);
    win.scenes.actions.setMode("ide");
    win.open(NOTES);
    win.scenes.actions.toggleMode();
    expect(win.seen()).toEqual([NOTES]);
    expect(win.active()).toBe(NOTES);

    // 不属于写作景的标签就地显示，与在写作景里打开它一样。
    win.scenes.actions.toggleMode();
    win.open(ENTRY);
    win.scenes.actions.toggleMode();
    expect(win.scenes.state.activeSceneId).toBe(WRITING_SCENE_ID);
    expect(win.seen()).toEqual([ENTRY]);
    expect(win.listed()).toContain(ENTRY);
    win.open(CHAPTER);

    // 点名去写作景：要看的是稿子，IDE 模式里开着的条目不带过来。
    win.scenes.actions.toggleMode();
    win.open(ENTRY);
    win.scenes.actions.selectScene(WRITING_SCENE_ID);
    expect(win.seen()).toEqual([CHAPTER]);
});

it("进出因果景不带走 IDE 模式的标签：画布不是稿子；IDE 模式里停在因果网时切回写作景，仍是写作景自己的标签", async () => {
    const win = await openWindow();
    win.open(CHAPTER);
    win.scenes.actions.setMode("ide");
    win.open(NOTES);
    win.scenes.actions.selectScene(CAUSAL_SCENE_ID);
    expect(win.seen()).toEqual([CAUSAL]);
    win.scenes.actions.setMode("ide");
    expect(win.seen()).toEqual([NOTES]);

    win.scenes.actions.selectScene(WRITING_SCENE_ID);
    expect(win.seen()).toEqual([NOTES]);
    win.scenes.actions.setMode("ide");
    win.open(CAUSAL);
    win.scenes.actions.setMode("scene");
    expect(win.scenes.state.activeSceneId).toBe(WRITING_SCENE_ID);
    expect(win.seen()).toEqual([NOTES]);
});

it("IDE 模式里分了两块编辑组：切回写作景只带眼前那一块的条目，另一块的条目不把写作景也分成两半", async () => {
    const win = await openWindow();
    const left = win.tree.current.value;
    win.open(CHAPTER);
    win.scenes.actions.setMode("ide");
    const entry = win.open(ENTRY);
    win.ops.moveToEdge(entry, {kind: "split", panel: left, edge: "right"});
    win.open(NOTES, left);
    win.tree.setCurrent(left);
    win.scenes.actions.setMode("scene");
    expect(win.seen()).toEqual([NOTES]);
    expect(win.active()).toBe(NOTES);
});

it("标签条只列属于场景的标签；没有属于它的标签时画空态，标签都还开着", async () => {
    const win = await openWindow();
    win.scenes.actions.setMode("ide");
    win.open(CHAPTER);
    win.open(ENTRY);
    win.scenes.actions.selectScene(WRITING_SCENE_ID);
    expect(win.listed()).toEqual([CHAPTER]);
    expect(win.seen()).toEqual([CHAPTER]);
    win.scenes.actions.selectScene(CANON_SCENE_ID);
    expect(win.listed().sort()).toEqual([ENTRY, GALLERY].sort());

    const bare = await openWindow();
    bare.scenes.actions.setMode("ide");
    bare.open(LEDGER);
    bare.scenes.actions.selectScene(WRITING_SCENE_ID);
    expect(bare.seen()).toEqual([null]);
    expect(bare.opened()).toEqual([LEDGER]);
    // 看不见的活动标签不算编辑器的活动标签：空态里按 Mod+W 关不掉它。
    expect(bare.ops.visible(bare.id(LEDGER))).toBe(false);
    // 在空态里再打开同一张页面：它本来就是活动标签，也要显示出来。
    bare.open(LEDGER);
    expect(bare.seen()).toEqual([LEDGER]);
    expect(bare.ops.visible(bare.id(LEDGER))).toBe(true);
});

it("因果、编排每次进入都落在自己的画布；同插件的页面就地看，正文与设定换到认领它的场景", async () => {
    const win = await openWindow();
    win.open(CHAPTER);
    win.scenes.actions.selectScene(CAUSAL_SCENE_ID);
    expect(win.tabs.stagePanel()).not.toBeNull();
    win.open(LEDGER);
    expect(win.seen()).toEqual([LEDGER]);
    win.scenes.actions.selectScene(CANON_SCENE_ID);
    win.scenes.actions.selectScene(CAUSAL_SCENE_ID);
    expect(win.seen()).toEqual([CAUSAL]);

    win.open(ENTRY);
    await waitUntil("换到设定景", () => win.scenes.state.activeSceneId === CANON_SCENE_ID);
    expect(win.seen()).toEqual([ENTRY]);
    win.scenes.actions.selectScene(ARRANGE_SCENE_ID);
    win.open(NOTES);
    await waitUntil("换到写作景", () => win.scenes.state.activeSceneId === WRITING_SCENE_ID);
    expect(win.seen()).toEqual([NOTES]);
    win.open(ARRANGE);
    await waitUntil("换到编排景", () => win.scenes.state.activeSceneId === ARRANGE_SCENE_ID);
    expect(win.seen()).toEqual([ARRANGE]);
});

it("编排景里全书剧情双视图先开因果再开编排：留在编排景，两张画布并排，只有主画布那一组没有标签条；关掉主画布会再打开", async () => {
    const win = await openWindow();
    win.scenes.actions.selectScene(ARRANGE_SCENE_ID);
    const arrange = win.open(ARRANGE);
    // 与 `nbook.plot.open-dual-view` 同样的先后：因果开在当前组，编排挪到右边一组。
    win.open(CAUSAL);
    win.ops.moveToEdge(arrange, {kind: "split", panel: win.tree.current.value, edge: "right"});
    win.ops.activate(arrange);
    // 决定推迟一个宏任务：等它跑过，再断言没有换场景。
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(win.scenes.state.activeSceneId).toBe(ARRANGE_SCENE_ID);
    expect(win.seen()).toEqual([CAUSAL, ARRANGE]);
    expect(win.tabs.stagePanel()).toBe(win.tree.current.value);

    win.ops.remove(arrange);
    expect(win.seen()).toContain(ARRANGE);
});

it("写作景里在稿面旁边打开编排：不换场景，两边都看得见；旁边没有稿面时照旧换到编排景", async () => {
    const win = await openWindow();
    win.open(CHAPTER);
    const arrange = win.open(ARRANGE);
    win.ops.moveToEdge(arrange, {kind: "split", panel: win.tree.current.value, edge: "right"});
    win.ops.activate(arrange);
    win.ops.activate(win.id(CHAPTER));
    win.ops.activate(arrange);
    // 决定推迟一个宏任务：等它跑过，再断言没有换场景。
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(win.scenes.state.activeSceneId).toBe(WRITING_SCENE_ID);
    expect(win.seen()).toEqual([CHAPTER, ARRANGE]);

    win.ops.remove(win.id(CHAPTER));
    win.ops.activate(arrange);
    await waitUntil("换到编排景", () => win.scenes.state.activeSceneId === ARRANGE_SCENE_ID);
});

it("主画布的插件还没交付页面时先等着，交付后打开；期间换走了就不再打开", async () => {
    const win = await openWindow({pages: false});
    win.open(CHAPTER);
    win.scenes.actions.selectScene(CAUSAL_SCENE_ID);
    expect(win.opened()).toEqual([CHAPTER]);
    win.scenes.actions.selectScene(ARRANGE_SCENE_ID);
    win.pages.value = true;
    expect(win.seen()).toEqual([ARRANGE]);
    expect(win.opened()).not.toContain(CAUSAL);
});

it("关掉场景里最后一个属于它的标签：不露出别的场景的标签", async () => {
    const win = await openWindow();
    win.scenes.actions.setMode("ide");
    win.open(ENTRY);
    win.scenes.actions.selectScene(WRITING_SCENE_ID);
    const chapter = win.open(CHAPTER);
    win.ops.remove(chapter);
    expect(win.seen()).toEqual([null]);
    expect(win.opened()).toEqual([ENTRY]);
});

it("空着的场景换走再回来仍是空态，不把别处的标签当成自己的", async () => {
    const win = await openWindow();
    win.scenes.actions.setMode("ide");
    win.open(ENTRY);
    win.scenes.actions.selectScene(WRITING_SCENE_ID);
    expect(win.seen()).toEqual([null]);
    win.scenes.actions.selectScene(CANON_SCENE_ID);
    win.scenes.actions.selectScene(WRITING_SCENE_ID);
    expect(win.seen()).toEqual([null]);
    expect(win.listed()).toEqual([]);
});

it("设定景的首页总是开着、关不掉；补开它不抢走停着的条目，没有条目时停在它上面；IDE 模式里它是普通标签", async () => {
    const win = await openWindow({pages: false});
    win.scenes.actions.setMode("ide");
    win.open(ENTRY);
    win.scenes.actions.selectScene(CANON_SCENE_ID);
    expect(win.seen()).toEqual([ENTRY]);
    expect(win.opened()).toEqual([ENTRY]);
    // 贡献首页的插件晚到：补开时眼前还是条目。
    win.pages.value = true;
    expect(win.opened().sort()).toEqual([ENTRY, GALLERY].sort());
    expect(win.seen()).toEqual([ENTRY]);
    expect(win.ops.fixed(win.id(GALLERY))).toBe(true);
    expect(win.ops.fixed(win.id(ENTRY))).toBe(false);

    win.ops.remove(win.id(ENTRY));
    expect(win.seen()).toEqual([GALLERY]);
    win.scenes.actions.setMode("ide");
    expect(win.ops.fixed(win.id(GALLERY))).toBe(false);

    const bare = await openWindow();
    bare.scenes.actions.selectScene(CANON_SCENE_ID);
    expect(bare.seen()).toEqual([GALLERY]);
});

it("IDE 向右分屏打开本章剧情后按模式切回写作景：不把 chapter-cheat 作为 guest 分屏带入写作景（避免与场景右岛叠出双份）", async () => {
    const CHEAT = `page://${CHAPTER_CHEAT_PAGE}`;
    const win = await openWindow();
    const left = win.tree.current.value;
    win.open(CHAPTER, left);
    win.scenes.actions.setMode("ide");
    const cheatTab = win.open(CHEAT, left);
    const right = win.ops.moveToEdge(cheatTab, {kind: "split", panel: left, edge: "right"});
    expect(right).not.toBeNull();
    // 刚拆出的分屏页在右侧成为当前编辑组
    win.tree.setCurrent(right!);
    expect(win.active()).toBe(CHEAT);

    // 通过“场景 | IDE”切回写作景：写作景的 onDemandAuxViews 已托管 nbook.plot.chapter-cheat，不应作为 guest 带入
    win.scenes.actions.toggleMode();
    expect(win.scenes.state.activeSceneId).toBe(WRITING_SCENE_ID);
    expect(win.seen()).toEqual([CHAPTER]);
    expect(win.listed()).toEqual([CHAPTER]);
    expect(win.active()).toBe(CHAPTER);
});
