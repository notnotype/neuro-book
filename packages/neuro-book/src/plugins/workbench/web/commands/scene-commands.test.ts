/**
 * 场景与双维命令、Storage 持久化、自定义场景注册与自动归位测试（w00066/t05）：
 * 使用真实 Storage 场地测试 `nbook.view.set-mode`、`nbook.view.select-scene`、`nbook.view.toggle-companion`、
 * 切入 Agent 主舞台自动归位浮动 Agent、持久化恢复与未知场景回落。
 */

import type {TSchema} from "typebox";
import {Value} from "typebox/value";
import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {rm} from "node:fs/promises";
import {join} from "node:path";

import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {findTab, isFloating} from "@notnotype/nb-workbench-layout";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {storageKey} from "nbook/plugins/storage/shared/contracts";
import {storageWorld} from "nbook/plugins/storage/testing/world";
import type {StorageWorld} from "nbook/plugins/storage/testing/world";

import type {QuickPick} from "../../shared/contracts";
import {partCommands, SET_PART_HIDDEN_COMMAND} from "./part-commands";
import {OPEN_VIEW_COMMAND, viewCommands} from "./view-commands";
import {
    AGENT_SCENE_ID,
    ARRANGE_SCENE_VIEW_COMMAND, STACK_SCENE_VIEWS_COMMAND,
    TOGGLE_SCENE_VIEW_COMMAND,
    TOGGLE_SCENE_VIEW_FLOAT_COMMAND,
    TOGGLE_ZEN_COMMAND,
    TOGGLE_ZEN_MARKS_COMMAND,
    BUILTIN_SCENE_CONTRIBUTIONS,
    CANON_SCENE_ID,
    WRITING_SCENE_ID,
} from "../../shared/scenes";
import {HIDE_VIEW_COMMAND, PROJECT_VIEW_CONTAINER} from "../../shared/views";
import {layoutDocStoreFor} from "../state/layout-doc-store";
import type {LayoutDocStore} from "../state/layout-doc-store";
import {viewKey} from "../state/layout-present";
import {COMPANION_STATE_RECORDS} from "../state/records";
import {buildSceneCatalog, sceneAuxFloat, sceneAuxPlacement, sceneAuxView, scenePieces, sceneStoreFor} from "../state/scene-store";
import type {SceneEntry, SceneStore} from "../state/scene-store";
import type {ContainerCatalog} from "../state/containers";
import type {ViewCatalog} from "../views/registry";
import {
    AGENT_CONVERSATION_VIEW_ID,
    sceneCommands,
    SELECT_SCENE_COMMAND,
    SET_MODE_COMMAND,
    TOGGLE_COMPANION_COMMAND,
} from "./scene-commands";

let tmp = "";
let counter = 0;
const worlds: StorageWorld[] = [];

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-workbench", "scene-commands");
});

afterEach(async () => {
    const results = [];
    for (const world of worlds.splice(0)) results.push(...(await world.close()));
    for (const result of results) expect(result).toMatchObject({status: "closed"});
});

afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

const TEST_VIEWS: ViewCatalog = new Map([
    ["nbook.explorer", {title: "文件", icon: "i-lucide-files", location: "sidebar", container: PROJECT_VIEW_CONTAINER, order: 0, layout: "fill"}],
    ["nbook.plot.nav", {title: "剧情", icon: "i-lucide-waypoints", location: "sidebar", container: "nbook.story", order: 0, layout: "scroll"}],
    ["nbook.canon.entries", {title: "设定", icon: "i-lucide-book-open", location: "sidebar", container: "nbook.story", order: 10, layout: "fill"}],
    ["nbook.canon.chapters", {title: "章节", icon: "i-lucide-list", location: "sidebar", order: 5, layout: "fill"}],
    ["nbook.canon.pending", {title: "待处理", icon: "i-lucide-circle-alert", location: "panel", order: 5, layout: "fill", revealRegion: false}],
    ["nbook.canon.revisions", {title: "改动记录", icon: "i-lucide-history", location: "panel", order: 6, layout: "fill", revealRegion: false}],
    ["nbook.plot.chapter-cheat", {title: "本章剧情", icon: "i-lucide-scroll-text", location: "auxiliarybar", order: 20, layout: "fill", revealRegion: false}],
    [AGENT_CONVERSATION_VIEW_ID, {title: "消息", icon: "i-lucide-messages-square", location: "auxiliarybar", order: 0, layout: "fill", confinedTo: "auxiliarybar"}],
    ["nbook.agent.session-groups", {title: "普通会话", icon: "i-lucide-list-tree", location: "auxiliarybar", container: "nbook.agent.sessions-hub", order: 1, layout: "fill", defaultPlaced: false}],
]);

const TEST_CONTAINERS: ContainerCatalog = new Map([
    [PROJECT_VIEW_CONTAINER, {title: "项目", icon: "i-lucide-folder-kanban", location: "sidebar", order: 0}],
    ["nbook.story", {title: "故事", icon: "i-lucide-book-open", location: "sidebar", order: 10}],
    ["nbook.agent.sessions-hub", {title: "会话", icon: "i-lucide-list-tree", location: "auxiliarybar", order: 1}],
]);

async function openSceneWindow(world: StorageWorld, id: string, client = "c1") {
    const hosted: {current: {layout: LayoutDocStore; scenes: SceneStore} | null} = {current: null};
    const plugin: PluginDefinition = {
        id: "nbook.workbench",
        entries: [{
            id: "browser",
            location: "browser",
            activationEvents: ["onStartup"],
            dependencies: [{key: diagnosticsKey}, {key: storageKey}],
            activate: (context) => {
                const storage = context.services.require(storageKey);
                const diagnostics = context.services.require(diagnosticsKey);
                const layout = layoutDocStoreFor(false).create(context, {storage, diagnostics});
                layout.actions.acceptViewContainers(TEST_CONTAINERS);
                layout.actions.acceptViewCatalog(TEST_VIEWS);
                layout.actions.acceptExtent({width: 1440, height: 860});

                const scenes = sceneStoreFor(false).create(context, {storage, diagnostics});
                scenes.actions.acceptScenes(buildSceneCatalog(BUILTIN_SCENE_CONTRIBUTIONS.map((item) => ({
                    capability: item.capability,
                    id: item.id,
                    plugin: "nbook.workbench",
                    entry: null,
                    location: "browser" as const,
                    declaration: item.declaration,
                }))));
                hosted.current = {layout, scenes};
                return {};
            },
        }],
    };
    const win = await world.window(id, client, [plugin], {bound: false});
    const {layout, scenes} = hosted.current!;
    await waitUntil(`${id} 就绪`, () => layout.state.ready && scenes.state.ready);
    const quickPick: QuickPick = {pick: async () => ({kind: "item", id: CANON_SCENE_ID})};
    const commands = sceneCommands(() => layout, scenes, quickPick);
    return {win, layout, scenes, commands};
}

describe("场景与双维命令与 Storage 持久化", () => {
    it("默认进入场景模式与写作景，支持模式切换、场景切换与跨窗口持久化恢复", async () => {
        counter += 1;
        const world = await storageWorld(join(tmp, `case-${String(counter)}`), []);
        worlds.push(world);
        const first = await openSceneWindow(world, "w1");

        expect(first.scenes.state.mode).toBe("scene");
        expect(first.scenes.state.activeSceneId).toBe(WRITING_SCENE_ID);

        expect(await first.commands[SET_MODE_COMMAND].run({mode: "ide"})).toEqual({ok: true, value: null});
        expect(first.scenes.state.mode).toBe("ide");

        expect(await first.commands[SET_MODE_COMMAND].run({})).toEqual({ok: true, value: null});
        expect(first.scenes.state.mode).toBe("scene");

        // 省略 sceneId 时经 quickPick 选中设定景
        expect(await first.commands[SELECT_SCENE_COMMAND].run({})).toEqual({ok: true, value: null});
        expect(first.scenes.state.activeSceneId).toBe(CANON_SCENE_ID);

        // 未知场景返回 invalid-args
        const unknown = await first.commands[SELECT_SCENE_COMMAND].run({sceneId: "nbook.scene.missing"});
        expect(unknown.ok).toBe(false);

        // 同一 client 重开窗口：等待落盘完成后从真实 Storage 恢复上次选中的场景与模式
        await waitUntil("场景状态落盘完成", () => first.scenes.state.field.queue === 0 && first.scenes.state.field.base?.status === "ok" && first.scenes.state.field.base.value.activeSceneId === CANON_SCENE_ID);
        const second = await openSceneWindow(world, "w2");
        expect(second.scenes.state.mode).toBe("scene");
        expect(second.scenes.state.activeSceneId).toBe(CANON_SCENE_ID);
    });

    it("一键展开或收起写作搭子，展开回到收起前的形态；切入 Agent 主舞台场景时归位手动浮出的 Agent 窗", async () => {
        counter += 1;
        const world = await storageWorld(join(tmp, `case-${String(counter)}`), []);
        worlds.push(world);
        const {layout, scenes, commands} = await openSceneWindow(world, "w1");

        // 第一次打开是收起的胶囊（展开的浮窗会压住稿面），切换一次展开成轻浮窗。
        expect(scenes.state.companion.mode).toBe("collapsed");
        expect(await commands[TOGGLE_COMPANION_COMMAND].run({})).toEqual({ok: true, value: null});
        expect(scenes.state.companion.mode).toBe("float");
        // 收起后再切换回到收起前的形态（先换到停靠形态再收起，回来仍是停靠）。
        scenes.actions.setCompanionMode("dock");
        expect(await commands[TOGGLE_COMPANION_COMMAND].run({})).toEqual({ok: true, value: null});
        expect(scenes.state.companion.mode).toBe("collapsed");
        expect(await commands[TOGGLE_COMPANION_COMMAND].run({})).toEqual({ok: true, value: null});
        expect(scenes.state.companion.mode).toBe("dock");

        // 窄窗口：没有自己展开过时按收起呈现，保存的形态不动；展开回到它，窗口变宽照旧。
        scenes.actions.setCompanionNarrow(true);
        expect(scenes.state.companion.mode).toBe("collapsed");
        expect(await commands[TOGGLE_COMPANION_COMMAND].run({})).toEqual({ok: true, value: null});
        expect(scenes.state.companion.mode).toBe("dock");
        scenes.actions.setCompanionNarrow(false);
        expect(scenes.state.companion.mode).toBe("dock");

        // 搭子没登记或出错卸下：说明原因，不改看不见的形态。
        const without = sceneCommands(() => layout, scenes, {} as never, () => false);
        expect(await without[TOGGLE_COMPANION_COMMAND].run({})).toMatchObject({ok: false, code: "unavailable"});
        expect(scenes.state.companion.mode).toBe("dock");

        // 搭子不动布局文档：Agent 视图不会因为它浮起来。
        const doc = layout.actions.document();
        const hit = findTab(doc, viewKey(AGENT_CONVERSATION_VIEW_ID));
        expect(hit !== null && isFloating(doc, hit.panel)).toBe(false);

        // 用户手动把 Agent 视图浮出后，切入 Agent 主舞台场景时自动归位。
        if (hit !== null) await layout.actions.floatTab(viewKey(AGENT_CONVERSATION_VIEW_ID), {x: 40, y: 40, width: 420, height: 520});
        const floated = layout.actions.document();
        const floatedHit = findTab(floated, viewKey(AGENT_CONVERSATION_VIEW_ID));
        expect(floatedHit !== null && isFloating(floated, floatedHit.panel)).toBe(true);
        expect(await commands[SELECT_SCENE_COMMAND].run({sceneId: AGENT_SCENE_ID})).toEqual({ok: true, value: null});
        expect(scenes.state.activeSceneId).toBe(AGENT_SCENE_ID);
        const docked = layout.actions.document();
        const dockedHit = findTab(docked, viewKey(AGENT_CONVERSATION_VIEW_ID));
        expect(dockedHit !== null && isFloating(docked, dockedHit.panel)).toBe(false);
    });

    it("搭子浮窗拖出来的大小跨窗口记住；早先没有大小的记录照样读得进来", async () => {
        counter += 1;
        const world = await storageWorld(join(tmp, `case-${String(counter)}`), []);
        worlds.push(world);
        const first = await openSceneWindow(world, "w1");
        first.scenes.actions.setCompanionMode("float");
        first.scenes.actions.setCompanionSize({width: 520, height: 480});
        await waitUntil("大小落盘", () => first.scenes.state.field.queue === 0 && first.scenes.state.companion.size?.width === 520);
        const second = await openSceneWindow(world, "w2");
        await waitUntil("读到大小", () => second.scenes.state.companion.size?.width === 520);
        expect(second.scenes.state.companion.size).toEqual({width: 520, height: 480});
        expect(Value.Check(COMPANION_STATE_RECORDS.user.schema as TSchema, {mode: "float", restore: "float", position: null})).toBe(true);
    });

    it("场景自己的摆法：形态与浮窗位置按场景各记一份，重开窗口还在；开没开着不记；禅模式里拖动不写它；IDE 布局不动", async () => {
        counter += 1;
        const world = await storageWorld(join(tmp, `case-${String(counter)}`), []);
        worlds.push(world);
        const first = await openSceneWindow(world, "w1");
        const placement = (store: SceneStore, sceneId: string) => sceneAuxPlacement(store.state.scenes.find((scene) => scene.id === sceneId)!, store.state.ephemeral);
        const before = JSON.stringify(first.layout.actions.document());
        first.scenes.actions.setAuxView(WRITING_SCENE_ID, "nbook.plot.chapter-cheat");
        first.scenes.actions.setAuxFloating(WRITING_SCENE_ID, true);
        first.scenes.actions.setAuxRect(WRITING_SCENE_ID, {x: 40, y: 60, width: 420, height: 500});
        expect(placement(first.scenes, CANON_SCENE_ID)).toEqual({form: "island", position: null});

        expect(first.scenes.actions.enterZen()).toBe(true);
        first.scenes.actions.setAuxRect(WRITING_SCENE_ID, {x: 300, y: 300, width: 360, height: 400});
        expect(placement(first.scenes, WRITING_SCENE_ID)).toEqual({form: "float", position: {x: 300, y: 300}, size: {width: 360, height: 400}});
        first.scenes.actions.exitZen();
        expect(placement(first.scenes, WRITING_SCENE_ID)).toEqual({form: "float", position: {x: 40, y: 60}, size: {width: 420, height: 500}});
        expect(JSON.stringify(first.layout.actions.document())).toBe(before);

        const second = await openSceneWindow(world, "w2");
        await waitUntil("读到摆法", () => placement(second.scenes, WRITING_SCENE_ID).position?.x === 40);
        expect(placement(second.scenes, WRITING_SCENE_ID)).toEqual({form: "float", position: {x: 40, y: 60}, size: {width: 420, height: 500}});
        expect(sceneAuxView(second.scenes.state.activeScene!, second.scenes.state.ephemeral)).toBeNull();
    });

    it("分出来的一面：摆法、位置与分高按场景记，叠回去也留着；怎么摆都不收搭子；禅模式另记一份；没开着主视图时摆不了", async () => {
        counter += 1;
        const world = await storageWorld(join(tmp, `case-${String(counter)}`), []);
        worlds.push(world);
        const {scenes, commands} = await openSceneWindow(world, "w1");
        const [cheat, draft] = ["nbook.plot.chapter-cheat", "nbook.plot.chapter-draft"];
        const piece = (store: SceneStore) => scenePieces(store.state.activeScene!, store.state.ephemeral, 1440).find(({viewId}) => viewId === draft);
        const arrange = async (viewId: string, form: string) => (await commands[ARRANGE_SCENE_VIEW_COMMAND].run({viewId, form})).ok;

        expect(await arrange(draft, "float")).toBe(false);
        await commands[TOGGLE_SCENE_VIEW_COMMAND].run({viewId: cheat});
        expect(piece(scenes)).toMatchObject({from: cheat, form: "stacked"});
        // 主视图没有“叠着”。
        expect(await arrange(cheat, "stacked")).toBe(false);

        const rect = {x: 40, y: 60, width: 420, height: 300};
        scenes.actions.setPartRect(WRITING_SCENE_ID, draft, rect);
        expect(piece(scenes)).toMatchObject({form: "float", placement: {position: {x: 40, y: 60}, size: {width: 420, height: 300}}});
        expect(await arrange(cheat, "float")).toBe(true);
        await commands[TOGGLE_COMPANION_COMMAND].run({});
        expect(scenes.state.companion.mode).toBe("float");
        expect(await arrange(draft, "island")).toBe(true);
        expect(scenes.state.companion.mode).toBe("float");
        scenes.actions.setPartRatio(WRITING_SCENE_ID, draft, 0.3);

        expect(scenes.actions.enterZen()).toBe(true);
        scenes.actions.setAuxView(WRITING_SCENE_ID, cheat);
        expect(piece(scenes)).toMatchObject({form: "stacked"});
        // 禅模式里没有右岛。
        await arrange(draft, "island");
        expect(piece(scenes)).toMatchObject({form: "stacked"});
        expect(await arrange(draft, "float")).toBe(true);
        expect(piece(scenes)).toMatchObject({form: "float", placement: {position: null}});
        scenes.actions.exitZen();
        expect(piece(scenes)).toMatchObject({form: "island", placement: {ratio: 0.3}});

        expect(await arrange(draft, "stacked")).toBe(true);
        const second = await openSceneWindow(world, "w2");
        second.scenes.actions.setAuxView(WRITING_SCENE_ID, cheat);
        await waitUntil("读到摆法", () => piece(second.scenes)?.placement.ratio === 0.3);
        expect(piece(second.scenes)).toMatchObject({form: "stacked", placement: {position: {x: 40, y: 60}, size: {width: 420, height: 300}}});
    });

    it("单独摆着的卡：关了主视图还在，再打开也不动它们；全部收回一次叠回去；没缩放过的不记大小；不能停进右岛", async () => {
        counter += 1;
        const world = await storageWorld(join(tmp, `case-${String(counter)}`), []);
        worlds.push(world);
        const {scenes, commands} = await openSceneWindow(world, "w1");
        const [cheat, draft, beats] = ["nbook.plot.chapter-cheat", "nbook.plot.chapter-draft", "nbook.plot.chapter-beats"];
        const floating = (store: SceneStore) => scenePieces(store.state.activeScene!, store.state.ephemeral, 1440).filter(({from, form}) => from !== null && form === "float").map(({viewId}) => viewId).sort();
        const toggle = () => commands[TOGGLE_SCENE_VIEW_COMMAND].run({viewId: cheat});
        const stackAll = async () => (await commands[STACK_SCENE_VIEWS_COMMAND].run({})).ok;

        await toggle();
        expect(await stackAll()).toBe(false);
        expect((await commands[ARRANGE_SCENE_VIEW_COMMAND].run({viewId: beats, form: "island"})).ok).toBe(false);
        scenes.actions.movePart(WRITING_SCENE_ID, beats, {position: {x: 100, y: 90}});
        scenes.actions.setPartRect(WRITING_SCENE_ID, draft, {x: 500, y: 90, width: 420, height: 300});
        expect(scenes.state.ephemeral.arrangement[WRITING_SCENE_ID]!.parts![beats]).toEqual({form: "float", position: {x: 100, y: 90}});
        // 缩放过、叠回去、再用手拿出来：照那张卡的大小，原来缩放的不算了；别的窗口读得到。
        scenes.actions.setPartRect(WRITING_SCENE_ID, beats, {x: 100, y: 90, width: 500, height: 300});
        scenes.actions.movePart(WRITING_SCENE_ID, beats, {position: {x: 120, y: 90}, card: {width: 340, height: 520}});
        const held = {form: "float" as const, position: {x: 120, y: 90}, card: {width: 340, height: 520}};
        expect(scenes.state.ephemeral.arrangement[WRITING_SCENE_ID]!.parts![beats]).toEqual(held);

        await toggle();
        expect(sceneAuxView(scenes.state.activeScene!, scenes.state.ephemeral)).toBeNull();
        expect(floating(scenes)).toEqual([beats, draft]);
        const second = await openSceneWindow(world, "w2");
        await waitUntil("读到摆法", () => floating(second.scenes).length === 2);
        expect(second.scenes.state.ephemeral.arrangement[WRITING_SCENE_ID]!.parts![beats]).toEqual(held);

        await toggle();
        expect(floating(scenes)).toEqual([beats, draft]);
        // 主视图收着时也收得回来。
        await toggle();
        expect(await stackAll()).toBe(true);
        expect(floating(scenes)).toEqual([]);
        // 位置还记着，下次从菜单浮出来回到那里。
        expect(scenes.state.ephemeral.arrangement[WRITING_SCENE_ID]!.parts![draft]).toMatchObject({form: "stacked", position: {x: 500, y: 90}});
    });

    it("单独摆着的卡只拉了高：宽不记，接着挪它也不把宽定下来，别的窗口读得到", async () => {
        counter += 1;
        const world = await storageWorld(join(tmp, `case-${String(counter)}`), []);
        worlds.push(world);
        const {scenes} = await openSceneWindow(world, "w1");
        const beats = "nbook.plot.chapter-beats";
        const part = (store: SceneStore) => store.state.ephemeral.arrangement[WRITING_SCENE_ID]?.parts?.[beats];
        scenes.actions.setPartRect(WRITING_SCENE_ID, beats, {x: 100, y: 90, width: 365, height: 500}, true);
        scenes.actions.movePart(WRITING_SCENE_ID, beats, {position: {x: 110, y: 90}});
        const tall = {form: "float" as const, position: {x: 110, y: 90}, size: {height: 500}};
        expect(part(scenes)).toEqual(tall);
        const second = await openSceneWindow(world, "w2");
        await waitUntil("读到摆法", () => part(second.scenes) !== undefined);
        expect(part(second.scenes)).toEqual(tall);
    });

    it("收起视图：场景按需打开的右岛收回，浮着时也一样，布局文档不动（views.md 输出 14）", async () => {
        counter += 1;
        const world = await storageWorld(join(tmp, `case-${String(counter)}`), []);
        worlds.push(world);
        const {layout, scenes} = await openSceneWindow(world, "w1");
        const commands = viewCommands(() => layout, {} as never, scenes);
        const viewId = "nbook.plot.chapter-cheat";
        const scene = (): SceneEntry => scenes.state.activeScene!;
        const before = JSON.stringify(layout.actions.document());

        for (const floating of [false, true]) {
            scenes.actions.setAuxView(scene().id, viewId);
            scenes.actions.setAuxFloating(scene().id, floating);
            expect(await commands[HIDE_VIEW_COMMAND].run({viewId})).toEqual({ok: true, value: null});
            expect(sceneAuxView(scene(), scenes.state.ephemeral)).toBeNull();
        }
        expect(JSON.stringify(layout.actions.document())).toBe(before);
    });

    it("命令打开视图：场景画得出就留在场景里，画不出（侧栏白名单外、搭子出错卸下）就换到 IDE 模式，不报空的成功", async () => {
        counter += 1;
        const world = await storageWorld(join(tmp, `case-${String(counter)}`), []);
        worlds.push(world);
        const {layout, scenes} = await openSceneWindow(world, "w1");
        let companionReady = true;
        const views = viewCommands(() => layout, {pick: async () => ({kind: "cancelled"})}, scenes, () => companionReady);
        expect(scenes.state.mode).toBe("scene");
        expect(scenes.state.activeSceneId).toBe(WRITING_SCENE_ID);

        // 写作景自己的章节目录：留在场景里。
        expect(await views[OPEN_VIEW_COMMAND].run({viewId: "nbook.canon.chapters"})).toEqual({ok: true, value: null});
        expect(scenes.state.mode).toBe("scene");
        // 搭子可用时消息视图展开搭子，不动模式。
        expect(await views[OPEN_VIEW_COMMAND].run({viewId: AGENT_CONVERSATION_VIEW_ID})).toEqual({ok: true, value: null});
        expect(scenes.state.mode).toBe("scene");
        expect(scenes.state.companion.mode).toBe("float");
        // 场景备着的视图：设定参考换进左岛，本章剧情展开成右岛，搭子还开着；IDE 的布局不动。
        const before = layout.actions.document();
        expect(await views[OPEN_VIEW_COMMAND].run({viewId: "nbook.canon.entries"})).toEqual({ok: true, value: null});
        expect(await views[OPEN_VIEW_COMMAND].run({viewId: "nbook.plot.chapter-cheat"})).toEqual({ok: true, value: null});
        expect(scenes.state.mode).toBe("scene");
        expect(scenes.state.ephemeral).toMatchObject({sidebarView: {[WRITING_SCENE_ID]: "nbook.canon.entries"}, auxView: {[WRITING_SCENE_ID]: "nbook.plot.chapter-cheat"}});
        expect(scenes.state.companion.mode).toBe("float");
        expect(layout.actions.document()).toBe(before);
        // “剧情”与设定参考同一个容器，但场景里不画它：换到 IDE 模式。
        expect(await views[OPEN_VIEW_COMMAND].run({viewId: "nbook.plot.nav"})).toEqual({ok: true, value: null});
        expect(scenes.state.mode).toBe("ide");
        scenes.actions.setMode("scene");
        // 资源管理器不在写作景的侧栏白名单里：换到 IDE 模式。
        expect(await views[OPEN_VIEW_COMMAND].run({viewId: "nbook.explorer"})).toEqual({ok: true, value: null});
        expect(scenes.state.mode).toBe("ide");

        // 搭子出错卸下：消息视图在写作景里画不出来，同样换到 IDE 模式。
        scenes.actions.setMode("scene");
        companionReady = false;
        expect(await views[OPEN_VIEW_COMMAND].run({viewId: AGENT_CONVERSATION_VIEW_ID})).toEqual({ok: true, value: null});
        expect(scenes.state.mode).toBe("ide");
    });

    it("本章剧情在 IDE 里被移到侧栏时，写作景打开与收起它都只动场景的临时状态（views.md 输出 14）", async () => {
        counter += 1;
        const world = await storageWorld(join(tmp, `case-${String(counter)}`), []);
        worlds.push(world);
        const {layout, scenes} = await openSceneWindow(world, "w1");
        const views = viewCommands(() => layout, {pick: async () => ({kind: "cancelled"})}, scenes);
        const viewId = "nbook.plot.chapter-cheat";
        expect(layout.actions.moveView(viewId, {container: PROJECT_VIEW_CONTAINER})).toMatchObject({ok: true});
        const before = JSON.stringify(layout.actions.document());

        expect(await views[OPEN_VIEW_COMMAND].run({viewId})).toEqual({ok: true, value: null});
        expect(scenes.state.mode).toBe("scene");
        expect(sceneAuxView(scenes.state.activeScene!, scenes.state.ephemeral)).toBe(viewId);
        expect(await views[HIDE_VIEW_COMMAND].run({viewId})).toEqual({ok: true, value: null});
        expect(sceneAuxView(scenes.state.activeScene!, scenes.state.ephemeral)).toBeNull();
        expect(JSON.stringify(layout.actions.document())).toBe(before);

        // 浮着的也一样：收起右岛不把浮动窗停靠回去。
        await layout.actions.floatTab(`view:${viewId}`);
        const floated = JSON.stringify(layout.actions.document());
        scenes.actions.setAuxView(scenes.state.activeScene!.id, viewId);
        expect(await views[HIDE_VIEW_COMMAND].run({viewId})).toEqual({ok: true, value: null});
        expect(JSON.stringify(layout.actions.document())).toBe(floated);
    });

    it("Agent 景里打开右栏的视图：舞台换看它，留在场景里、IDE 的布局不变；待命视图首次落位也留在场景里；打开消息视图就换回来", async () => {
        counter += 1;
        const world = await storageWorld(join(tmp, `case-${String(counter)}`), []);
        worlds.push(world);
        const {layout, scenes, commands} = await openSceneWindow(world, "w1");
        const views = viewCommands(() => layout, {pick: async () => ({kind: "cancelled"})}, scenes);
        await commands[SELECT_SCENE_COMMAND].run({sceneId: AGENT_SCENE_ID});
        const before = layout.actions.document();
        expect(await views[OPEN_VIEW_COMMAND].run({viewId: "nbook.plot.chapter-cheat"})).toEqual({ok: true, value: null});
        expect(scenes.state.mode).toBe("scene");
        expect(scenes.state.ephemeral.stageContainer).toEqual({[AGENT_SCENE_ID]: "view:nbook.plot.chapter-cheat"});
        expect(layout.actions.document()).toBe(before);
        expect(await views[OPEN_VIEW_COMMAND].run({viewId: AGENT_CONVERSATION_VIEW_ID})).toEqual({ok: true, value: null});
        expect(scenes.state.ephemeral.stageContainer).toEqual({});

        // 待命视图（`defaultPlaced: false`）首次经命令落进右栏：主舞台切到它的容器，不退回 IDE 模式。
        expect(findTab(layout.actions.document(), viewKey("nbook.agent.session-groups"))).toBeNull();
        expect(await views[OPEN_VIEW_COMMAND].run({viewId: "nbook.agent.session-groups"})).toEqual({ok: true, value: null});
        expect(scenes.state.mode).toBe("scene");
        expect(scenes.state.activeSceneId).toBe(AGENT_SCENE_ID);
        expect(scenes.state.ephemeral.stageContainer).toEqual({[AGENT_SCENE_ID]: "nbook.agent.sessions-hub"});
        expect(findTab(layout.actions.document(), viewKey("nbook.agent.session-groups"))).not.toBeNull();
    });

    it("场景视图的开关：再按一次收回；当前场景没有备着它时说明原因", async () => {
        counter += 1;
        const world = await storageWorld(join(tmp, `case-${String(counter)}`), []);
        worlds.push(world);
        const {layout, scenes, commands} = await openSceneWindow(world, "w1");
        layout.actions.acceptSceneProjection({scene: scenes.state.activeScene!, ephemeral: scenes.state.ephemeral});
        const cheat = {viewId: "nbook.plot.chapter-cheat"};
        expect(await commands[TOGGLE_SCENE_VIEW_COMMAND].run(cheat)).toEqual({ok: true, value: null});
        expect(scenes.state.ephemeral.auxView).toEqual({[WRITING_SCENE_ID]: cheat.viewId});
        expect(await commands[TOGGLE_SCENE_VIEW_COMMAND].run(cheat)).toEqual({ok: true, value: null});
        expect(scenes.state.ephemeral.auxView).toEqual({});

        // 右岛与浮窗之间换形态：没开着时换不了；收起再打开时还是上次的形态。
        expect(await commands[TOGGLE_SCENE_VIEW_FLOAT_COMMAND].run({})).toMatchObject({ok: false, code: "unavailable"});
        await commands[TOGGLE_SCENE_VIEW_COMMAND].run(cheat);
        expect(await commands[TOGGLE_SCENE_VIEW_FLOAT_COMMAND].run({})).toEqual({ok: true, value: null});
        expect(sceneAuxFloat(scenes.state.activeScene!, scenes.state.ephemeral, 1440)).toBe(cheat.viewId);
        await commands[TOGGLE_SCENE_VIEW_COMMAND].run(cheat);
        expect(sceneAuxFloat(scenes.state.activeScene!, scenes.state.ephemeral, 1440)).toBeNull();
        await commands[TOGGLE_SCENE_VIEW_COMMAND].run(cheat);
        expect(sceneAuxFloat(scenes.state.activeScene!, scenes.state.ephemeral, 1440)).toBe(cheat.viewId);

        const entries = {viewId: "nbook.canon.entries"};
        await commands[TOGGLE_SCENE_VIEW_COMMAND].run(entries);
        expect(scenes.state.ephemeral.sidebarView[WRITING_SCENE_ID]).toBe(entries.viewId);
        await commands[TOGGLE_SCENE_VIEW_COMMAND].run(entries);
        expect(scenes.state.ephemeral.sidebarView[WRITING_SCENE_ID]).toBe("nbook.canon.chapters");

        await commands[SELECT_SCENE_COMMAND].run({sceneId: AGENT_SCENE_ID});
        expect(await commands[TOGGLE_SCENE_VIEW_COMMAND].run(cheat)).toMatchObject({ok: false, code: "unavailable"});
    });

    it("设定景待处理严格三态：面板关着→打开并切待处理；开在别的页→只切页不收；已在待处理→收起", async () => {
        counter += 1;
        const world = await storageWorld(join(tmp, `case-${String(counter)}`), []);
        worlds.push(world);
        const {layout, scenes, commands} = await openSceneWindow(world, "w1");
        const syncProjection = (): void => layout.actions.acceptSceneProjection({scene: scenes.state.activeScene!, ephemeral: scenes.state.ephemeral});
        const pending = {viewId: "nbook.canon.pending"};
        const before = JSON.stringify(layout.actions.document());

        await commands[SELECT_SCENE_COMMAND].run({sceneId: CANON_SCENE_ID});
        syncProjection();
        expect(layout.actions.partVisible("panel")).toBe(false);

        // 1. 面板关着 → 打开并切到待处理
        expect(await commands[TOGGLE_SCENE_VIEW_COMMAND].run(pending)).toEqual({ok: true, value: null});
        syncProjection();
        expect(layout.actions.partVisible("panel")).toBe(true);
        expect(scenes.state.ephemeral.panelContainer).toBe("view:nbook.canon.pending");

        // 2. 面板开在别的页（改动记录） → 只切回待处理，不收起面板
        scenes.actions.setScenePanelContainer("view:nbook.canon.revisions", "nbook.canon.revisions");
        syncProjection();
        expect(layout.actions.partVisible("panel")).toBe(true);
        expect(await commands[TOGGLE_SCENE_VIEW_COMMAND].run(pending)).toEqual({ok: true, value: null});
        syncProjection();
        expect(layout.actions.partVisible("panel")).toBe(true);
        expect(scenes.state.ephemeral.panelContainer).toBe("view:nbook.canon.pending");

        // 3. 面板开着且已在待处理 → 收起面板，IDE 布局原样不动
        expect(await commands[TOGGLE_SCENE_VIEW_COMMAND].run(pending)).toEqual({ok: true, value: null});
        syncProjection();
        expect(layout.actions.partVisible("panel")).toBe(false);
        expect(JSON.stringify(layout.actions.document())).toBe(before);
    });

    it("右岛和展开的搭子一起开着，开合一样不动另一样；批注页边要用右缘时两样都让开", async () => {
        counter += 1;
        const world = await storageWorld(join(tmp, `case-${String(counter)}`), []);
        worlds.push(world);
        const {layout, scenes, commands} = await openSceneWindow(world, "w1");
        layout.actions.acceptSceneProjection({scene: scenes.state.activeScene!, ephemeral: scenes.state.ephemeral});
        const cheat = {viewId: "nbook.plot.chapter-cheat"};
        /** 右缘此刻开着哪几样。 */
        const open = (): string[] => [
            ...(scenes.state.ephemeral.auxView[WRITING_SCENE_ID] === undefined ? [] : ["aux"]),
            ...(scenes.state.companion.mode === "collapsed" ? [] : ["companion"]),
        ];
        expect(open()).toEqual([]);
        const steps = [
            ["aux", () => commands[TOGGLE_SCENE_VIEW_COMMAND].run(cheat)],
            ["companion", () => commands[TOGGLE_COMPANION_COMMAND].run({})],
        ] as const;
        const together = [["aux", ["aux"]], ["companion", ["aux", "companion"]], ["aux", ["companion"]], ["aux", ["aux", "companion"]], ["companion", ["aux"]], ["aux", []]] as const;
        for (const [name, expected] of together) {
            expect(await steps.find((step) => step[0] === name)![1]()).toEqual({ok: true, value: null});
            expect(open()).toEqual([...expected]);
        }
        // 编辑器自己的批注页边是另一样：右缘有任何一样占着时先不画，要用时请占着的让开。
        for (const [name, toggle] of steps) {
            expect(await toggle()).toEqual({ok: true, value: null});
            expect(open()).toEqual([name]);
            expect(scenes.state.rightEdgeTaken).toBe(true);
            scenes.actions.yieldRightEdge();
            expect(open()).toEqual([]);
            expect(scenes.state.rightEdgeTaken).toBe(false);
        }

        for (const [, toggle] of steps) await toggle();
        expect(open()).toEqual(["aux", "companion"]);
        scenes.actions.yieldRightEdge();
        expect(open()).toEqual([]);

        // 只有写作景的稿纸要让：别的场景、IDE 模式里展开着搭子，批注页边照画。
        await commands[TOGGLE_COMPANION_COMMAND].run({});
        expect(scenes.state.rightEdgeTaken).toBe(true);
        await commands[SET_MODE_COMMAND].run({mode: "ide"});
        expect(scenes.state.rightEdgeTaken).toBe(false);
        await commands[SELECT_SCENE_COMMAND].run({sceneId: CANON_SCENE_ID});
        expect(scenes.state.rightEdgeTaken).toBe(false);
        await commands[SELECT_SCENE_COMMAND].run({sceneId: WRITING_SCENE_ID});
    });

    it("右侧视图在右岛与浮窗之间换，展开的搭子都不收；窗口窄到一扇就盖住整页时只开一样", async () => {
        counter += 1;
        const world = await storageWorld(join(tmp, `case-${String(counter)}`), []);
        worlds.push(world);
        const {scenes, commands} = await openSceneWindow(world, "w1");
        const cheat = {viewId: "nbook.plot.chapter-cheat"};
        const open = (): string[] => [
            ...(sceneAuxView(scenes.state.activeScene!, scenes.state.ephemeral) === null ? [] : ["aux"]),
            ...(scenes.state.companion.mode === "collapsed" ? [] : ["companion"]),
        ];
        await commands[TOGGLE_SCENE_VIEW_COMMAND].run(cheat);
        await commands[TOGGLE_SCENE_VIEW_FLOAT_COMMAND].run({});
        await commands[TOGGLE_COMPANION_COMMAND].run({});
        expect(open()).toEqual(["aux", "companion"]);
        // 先开搭子、再开浮着的视图也一样。
        await commands[TOGGLE_SCENE_VIEW_COMMAND].run(cheat);
        await commands[TOGGLE_SCENE_VIEW_COMMAND].run(cheat);
        expect(open()).toEqual(["aux", "companion"]);
        await commands[TOGGLE_SCENE_VIEW_FLOAT_COMMAND].run({});
        expect(open()).toEqual(["aux", "companion"]);
        await commands[TOGGLE_COMPANION_COMMAND].run({});

        await commands[TOGGLE_SCENE_VIEW_FLOAT_COMMAND].run({});
        scenes.actions.setCompanionNarrow(true);
        await commands[TOGGLE_COMPANION_COMMAND].run({});
        expect(open()).toEqual(["companion"]);
        await commands[TOGGLE_SCENE_VIEW_COMMAND].run(cheat);
        expect(open()).toEqual(["aux"]);
    });

    it("禅模式：进去时全收着，里面的开合与位置另记一份，退出后剧情、写作助手、目录照原样", async () => {
        counter += 1;
        const world = await storageWorld(join(tmp, `case-${String(counter)}`), []);
        worlds.push(world);
        const {layout, scenes, commands} = await openSceneWindow(world, "w1");
        const cheat = "nbook.plot.chapter-cheat";
        const scene = (): SceneEntry => scenes.state.activeScene!;
        const float = () => sceneAuxFloat(scene(), scenes.state.ephemeral, 1440);
        const parts = partCommands(() => layout, {} as never, scenes);

        await commands[TOGGLE_COMPANION_COMMAND].run({});
        scenes.actions.setCompanionPosition({x: 40, y: 60});
        scenes.actions.setSceneSidebarHidden(WRITING_SCENE_ID, true);
        const {companion: shownBefore, ephemeral: before} = scenes.state;
        const document = JSON.stringify(layout.actions.document());

        expect(await commands[TOGGLE_ZEN_COMMAND].run({})).toEqual({ok: true, value: null});
        expect(scenes.state.zen).toMatchObject({directory: false, auxView: null, companion: false, marksHidden: false});
        expect(scenes.state.companion).toMatchObject({mode: "collapsed", position: null});
        expect(scenes.state.rightEdgeTaken).toBe(false);

        // 剧情一律浮着，能和写作助手同时开；拖到哪、多大只记在禅模式里。
        await commands[TOGGLE_SCENE_VIEW_COMMAND].run({viewId: cheat});
        expect(float()).toBe(cheat);
        await commands[TOGGLE_COMPANION_COMMAND].run({});
        expect(float()).toBe(cheat);
        expect(scenes.state.companion.mode).toBe("float");
        scenes.actions.setCompanionPosition({x: 1, y: 2});
        scenes.actions.setCompanionSize({width: 500, height: 500});
        expect(scenes.state.companion).toMatchObject({position: {x: 1, y: 2}, size: {width: 500, height: 500}});
        // 开关侧栏的快捷键开关目录抽屉。
        await parts[SET_PART_HIDDEN_COMMAND].run({part: "sidebar"});
        expect(scenes.state.zen?.directory).toBe(true);
        await parts[SET_PART_HIDDEN_COMMAND].run({part: "sidebar"});
        expect(scenes.state.zen?.directory).toBe(false);
        await commands[TOGGLE_ZEN_MARKS_COMMAND].run({});
        expect(scenes.state.zen?.marksHidden).toBe(true);

        expect(await commands[TOGGLE_ZEN_COMMAND].run({})).toEqual({ok: true, value: null});
        expect(scenes.state.zen).toBeNull();
        expect(scenes.state.companion).toEqual(shownBefore);
        expect(scenes.state.ephemeral).toEqual(before);
        expect(JSON.stringify(layout.actions.document())).toBe(document);
        expect(await commands[TOGGLE_ZEN_MARKS_COMMAND].run({})).toMatchObject({ok: false, code: "unavailable"});
    });

    it("禅模式：没有打开正文、场景没有声明时进不去；换场景、换模式、要看没地方画的东西时自己退出", async () => {
        counter += 1;
        const world = await storageWorld(join(tmp, `case-${String(counter)}`), []);
        worlds.push(world);
        const {layout, scenes, commands} = await openSceneWindow(world, "w1");
        const views = viewCommands(() => layout, {} as never, scenes);
        const enter = async (): Promise<void> => {
            await commands[SELECT_SCENE_COMMAND].run({sceneId: WRITING_SCENE_ID});
            await commands[TOGGLE_ZEN_COMMAND].run({});
            expect(scenes.state.zen).not.toBeNull();
        };

        const closed = sceneCommands(() => layout, scenes, {} as never, () => true, () => false);
        expect(await closed[TOGGLE_ZEN_COMMAND].run({})).toMatchObject({ok: false, code: "unavailable"});
        expect(scenes.state.zen).toBeNull();
        await commands[SELECT_SCENE_COMMAND].run({sceneId: CANON_SCENE_ID});
        expect(await commands[TOGGLE_ZEN_COMMAND].run({})).toMatchObject({ok: false, code: "unavailable"});

        await enter();
        await commands[SELECT_SCENE_COMMAND].run({sceneId: CANON_SCENE_ID});
        expect(scenes.state.zen).toBeNull();
        await enter();
        await commands[SET_MODE_COMMAND].run({mode: "ide"});
        expect(scenes.state.zen).toBeNull();
        // 目录留在禅模式里开抽屉；设定没有地方画，回写作景的侧栏看。
        await enter();
        await views[OPEN_VIEW_COMMAND].run({viewId: "nbook.canon.chapters"});
        expect(scenes.state.zen?.directory).toBe(true);
        await views[OPEN_VIEW_COMMAND].run({viewId: "nbook.canon.entries"});
        expect(scenes.state.zen).toBeNull();
        expect(scenes.state.mode).toBe("scene");
    });

    it("引导里选的写作偏好只是缺省：没有记录时按它开模式与搭子，用户自己动过之后不再被它改", async () => {
        counter += 1;
        const world = await storageWorld(join(tmp, `case-${String(counter)}`), []);
        worlds.push(world);
        const {scenes, commands} = await openSceneWindow(world, "w1");

        scenes.actions.setDefaults({mode: "ide", assist: "deep"});
        expect(scenes.state.mode).toBe("ide");
        expect(scenes.state.companion.mode).toBe("float");
        expect(scenes.state.companionHidden).toBe(false);

        scenes.actions.setDefaults({mode: "scene", assist: "manual"});
        expect(scenes.state.mode).toBe("scene");
        expect(scenes.state.companionHidden).toBe(true);

        // 轻量协作：收成胶囊。
        scenes.actions.setDefaults({mode: "scene", assist: "light"});
        expect(scenes.state.companion.mode).toBe("collapsed");
        expect(scenes.state.companionHidden).toBe(false);

        // 用户自己切了模式、动了搭子：缺省不再覆盖，纯手搓也不再把搭子藏起来。
        expect(await commands[SET_MODE_COMMAND].run({mode: "ide"})).toEqual({ok: true, value: null});
        expect(await commands[TOGGLE_COMPANION_COMMAND].run({})).toEqual({ok: true, value: null});
        scenes.actions.setDefaults({mode: "scene", assist: "manual"});
        expect(scenes.state.mode).toBe("ide");
        expect(scenes.state.companion.mode).toBe("float");
        expect(scenes.state.companionHidden).toBe(false);
    });

    it("支持注册并选中自定义场景，注销后自动回落默认场景", async () => {
        counter += 1;
        const world = await storageWorld(join(tmp, `case-${String(counter)}`), []);
        worlds.push(world);
        const {scenes, commands} = await openSceneWindow(world, "w1");

        scenes.actions.registerCustomScene("user.scene.outline", {
            title: "大纲排布",
            icon: "i-lucide-list-tree",
            primaryRegion: "editor",
            sidebarContainer: PROJECT_VIEW_CONTAINER,
            agentMode: "floating",
        });
        expect(scenes.state.scenes.some((item) => item.id === "user.scene.outline" && item.custom)).toBe(true);

        expect(await commands[SELECT_SCENE_COMMAND].run({sceneId: "user.scene.outline"})).toEqual({ok: true, value: null});
        expect(scenes.state.activeSceneId).toBe("user.scene.outline");

        scenes.actions.unregisterCustomScene("user.scene.outline");
        expect(scenes.state.activeSceneId).toBe(WRITING_SCENE_ID);
    });
});
