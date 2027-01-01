/**
 * 视图命令（docs/specs/ui/workbench-layout.md 输出 23、35，docs/specs/workbench/views.md 输出 14）。打开视图：显示它所在的面板、激活；不给 `viewId` 时经选择挑一个。
 * 移动视图（commands.md 的 `move-view`）：分节标题与浮动窗视图标签的“移动到”带 `{viewId, container}`（容器 id）或 `{viewId, newContainerIn}`（区域名）直接执行；
 * 命令面板执行 `{}`，经选择先选视图、再选目标，第二步的目标表与菜单同一份（`moveTargetsFor`）。
 *
 * 选择之间目标容器没了（没有成员也没有声明），按 `stale-target` 拒绝且不写。
 */

import {findTab, isFloating, isPanelShown, isSectionCollapsed, regionOf} from "@notnotype/nb-workbench-layout";
import type {LayoutDoc, LayoutResult} from "@notnotype/nb-workbench-layout";
import {Type} from "typebox";

import type {CommandImplementation, CommandResult, WrittenCommandDeclaration} from "nbook/plugins/commands/shared/contracts";
import type {DisplayText} from "nbook/shared/localized-text";

import type {QuickPick} from "../../shared/contracts";
import {workbenchText} from "../../shared/text";
import {HIDE_VIEW_COMMAND, OPEN_VIEW_COMMAND, VIEW_LOCATIONS} from "../../shared/views";
import type {ViewLocation} from "../../shared/views";
import {regionAnchor, regionContainers, regionSections} from "../state/containers";
import type {LayoutDocStore, MoveViewTarget} from "../state/layout-doc-store";
import {moveTargetsOf, viewKey} from "../state/layout-present";
import type {MoveTarget} from "../state/layout-present";
import {workbenchState} from "../state/public-state";
import {sceneAuxView} from "../state/scene-store";
import {AGENT_CONVERSATION_CONTAINER, projectSceneLayout} from "../state/scene-projection";
import type {SceneProjectionSpec} from "../state/scene-projection";
import type {SceneStore} from "../state/scene-store";
import {partCommands, presentInScene, SET_PART_HIDDEN_COMMAND} from "./part-commands";
import {AGENT_CONVERSATION_VIEW_ID} from "./scene-commands";

export const MOVE_VIEW_COMMAND = "nbook.view.move-view";
export {HIDE_VIEW_COMMAND, OPEN_VIEW_COMMAND};

const Id = Type.String({minLength: 1, maxLength: 160});

export const VIEW_COMMAND_DECLARATIONS = {
    [OPEN_VIEW_COMMAND]: {
        category: workbenchText("categories.view"),
        description: "Show a view: show the panel it is in and activate it. Give viewId, or nothing to pick one.",
        // 会改写布局记录（活动标签、面板显隐），所以是写入；与别的布局命令一样不给 Agent。
        args: Type.Object({viewId: Type.Optional(Id)}, {additionalProperties: false}),
        effect: "write",
        expose: {agent: "never"},
        when: {requires: [workbenchState.key("layoutReady")]},
    },
    [HIDE_VIEW_COMMAND]: {
        category: workbenchText("categories.view"),
        description: "Hide a shown view: close its on-demand island in a scene, otherwise hide the area it is in.",
        args: Type.Object({viewId: Id}, {additionalProperties: false}),
        effect: "write",
        // 只给“再点一次收起”的开关按钮用：在命令面板里没有“收起哪个视图”可说。
        expose: {human: false, agent: "never"},
        when: {requires: [workbenchState.key("layoutReady")]},
    },
    [MOVE_VIEW_COMMAND]: {
        category: workbenchText("categories.view"),
        description: "Move a view into another view container as its last section (container: a container id), or into a new container of its own in an area (newContainerIn: sidebar, auxiliarybar or panel). Give viewId and one of those, or nothing to pick them.",
        args: Type.Object({
            viewId: Type.Optional(Id),
            container: Type.Optional(Id),
            newContainerIn: Type.Optional(Type.Union(VIEW_LOCATIONS.map((region) => Type.Literal(region)))),
        }, {additionalProperties: false}),
        effect: "write",
        expose: {agent: "never"},
        when: {requires: [workbenchState.key("layoutReady")]},
    },
} as const satisfies Readonly<Record<string, WrittenCommandDeclaration>>;

const TEXT = {
    pickView: workbenchText("viewCommands.pickView"),
    pickOpen: workbenchText("viewCommands.pickOpen"),
    noOpenable: workbenchText("viewCommands.noOpenable"),
    pickTarget: workbenchText("viewCommands.pickTarget"),
    noViews: workbenchText("viewCommands.noViews"),
    reset: workbenchText("views.resetLocation"),
    noLayout: workbenchText("layout.notOpen"),
    partial: workbenchText("viewCommands.partial"),
    stale: workbenchText("viewCommands.stale"),
    rejected: workbenchText("viewCommands.rejected"),
    limit: workbenchText("viewCommands.limit"),
} as const;

/** 选择项的 id 按种类加前缀：容器 id 是插件给的，不能让它和别的种类撞。 */
const CONTAINER_ITEM = "container:";
const NEW_CONTAINER_ITEM = "new:";
const RESET_ITEM = "reset:";

/** “新容器（某区域）”的名字（输出 23）。 */
const NEW_CONTAINER_TEXT: Readonly<Record<ViewLocation, DisplayText>> = {
    sidebar: workbenchText("viewCommands.newContainerIn.sidebar"),
    auxiliarybar: workbenchText("viewCommands.newContainerIn.auxiliarybar"),
    panel: workbenchText("viewCommands.newContainerIn.panel"),
};

/** 目标表的一项在选择里的 id、名字，和执行时交给 store 的目标；菜单（`WorkbenchShell.vue`）用同一份。 */
export function moveTargetItem(target: MoveTarget): {readonly id: string; readonly label: DisplayText; readonly args: MoveViewTarget} {
    if (target.kind === "container") return {id: `${CONTAINER_ITEM}${target.container}`, label: target.label.title, args: {container: target.container}};
    if (target.kind === "new-container") return {id: `${NEW_CONTAINER_ITEM}${target.region}`, label: NEW_CONTAINER_TEXT[target.region], args: {newContainerIn: target.region}};
    return {id: `${RESET_ITEM}${target.container}`, label: TEXT.reset, args: {container: target.container}};
}

const DONE: CommandResult<null> = {ok: true, value: null};

function resultOf(result: LayoutResult): CommandResult<null> {
    if (result.ok) return DONE;
    if (result.code === "not-found") return {ok: false, code: "stale-target", reason: TEXT.stale};
    if (result.code === "limit-exceeded") return {ok: false, code: "unavailable", reason: TEXT.limit};
    return {ok: false, code: "invalid-args", reason: TEXT.rejected};
}

/**
 * 这个视图此刻的“移动到”目标（输出 23），菜单（`WorkbenchShell.vue`）与命令面板第二步读同一份：目标表里此刻提交会被拒的（位置限制，views.md 输出 22）不列。
 * 视图不让移动、既不在文档里也不在视图目录里时是 null。
 */
export function moveTargetsFor(store: LayoutDocStore, viewId: string): ReadonlyArray<MoveTarget> | null {
    return candidateTargets(store, viewId)?.filter((target) => store.actions.permitsMoveView(viewId, moveTargetItem(target).args)) ?? null;
}

const candidateTargets = (store: LayoutDocStore, viewId: string): ReadonlyArray<MoveTarget> | null =>
    store.state.catalog.get(viewId)?.movable === false ? null : moveTargetsOf(store.actions.document(), viewId, store.state.catalog, store.state.containers);

/** 命令面板第一步只要知道有没有一个会被收下的目标：每个目标都是一次整份文档的试算，找到一个就停（几十个视图时逐个全算要上秒）。 */
const hasMoveTarget = (store: LayoutDocStore, viewId: string): boolean => candidateTargets(store, viewId)?.some((target) => store.actions.permitsMoveView(viewId, moveTargetItem(target).args)) === true;

async function pickAndMove(store: LayoutDocStore, quickPick: QuickPick): Promise<CommandResult<null>> {
    const {catalog} = store.state;
    const movable = [...catalog.keys()].filter((viewId) => hasMoveTarget(store, viewId));
    const pickedView = await quickPick.pick({
        title: TEXT.pickView,
        placeholder: TEXT.pickView,
        empty: TEXT.noViews,
        items: movable.map((viewId) => ({id: viewId, label: catalog.get(viewId)!.title})),
    });
    if (pickedView.kind === "unavailable") return {ok: false, code: "unavailable", reason: pickedView.reason};
    if (pickedView.kind !== "item") return DONE;
    // 第二步的目标表按第一步选完时的文档求。
    const targets = moveTargetsFor(store, pickedView.id);
    if (targets === null) return {ok: false, code: "stale-target", reason: TEXT.stale};
    const items = targets.map(moveTargetItem);
    const pickedTarget = await quickPick.pick({
        title: TEXT.pickTarget,
        placeholder: TEXT.pickTarget,
        items: items.map(({id, label}) => ({id, label})),
    });
    if (pickedTarget.kind === "unavailable") return {ok: false, code: "unavailable", reason: pickedTarget.reason};
    if (pickedTarget.kind !== "item") return DONE;
    const chosen = items.find((item) => item.id === pickedTarget.id);
    if (chosen === undefined) return DONE;
    // 第二步期间布局可能又变了：store 按执行这一刻的文档重验，容器没了是 stale-target。
    return resultOf(store.actions.moveView(pickedView.id, chosen.args));
}

/**
 * 不移动焦点：成功表示布局已改，视图在下一次渲染时出现。场景模式下同时展开它所在的按需区域或浮动 Agent；场景画不出它时
 * （不在场景的侧栏白名单、所在区域被场景藏起、搭子出错卸下）换到 IDE 模式，不报一个屏幕上什么都没变的成功。
 */
async function openView(store: LayoutDocStore, viewId: string, scenes?: SceneStore | null, companionAvailable?: () => boolean): Promise<CommandResult<null>> {
    if (!store.state.catalog.has(viewId)) return {ok: false, code: "invalid-args", reason: workbenchText("viewCommands.unknownView", {viewId})};
    const scene = scenes != null && scenes.state.mode === "scene" ? scenes.state.activeScene : null;
    if (scenes != null && scene !== null) {
        // 禅模式里只有目录抽屉、按需视图与写作助手有地方画；要看别的视图就先回普通工作台。
        const {sidebarTabs = [], onDemandAuxViews = []} = scene.declaration;
        if (scenes.state.zen !== null && viewId !== sidebarTabs[0] && viewId !== AGENT_CONVERSATION_VIEW_ID && !onDemandAuxViews.includes(viewId)) scenes.actions.exitZen();
        const doc = store.actions.document();
        const hit = findTab(doc, viewKey(viewId));
        if (hit === null || !isFloating(doc, hit.panel)) {
            const declaredLocation = store.state.catalog.get(viewId)?.location ?? null;
            const region = hit === null ? declaredLocation : regionOf(doc, hit.panel);
            // 场景自己备着的视图：左岛换看、右岛按需打开，都只改场景的临时状态，不动 IDE 的布局。作者在 IDE 里把它移到了别处也一样，
            // 由投影借过来（`scene-projection.ts`）。
            if ((scene.declaration.sidebarTabs ?? []).includes(viewId)) {
                scenes.actions.showSidebarView(scene.id, viewId);
                if (scenes.state.zen === null) await presentInScene(store, "sidebar");
                return DONE;
            }
            if ((scene.declaration.onDemandAuxViews ?? []).includes(viewId)) {
                scenes.actions.setAuxView(scene.id, viewId);
                return DONE;
            }
            // 主舞台换看右栏里的这个视图：同容器的几节收成标题行的那一节还要展开，交给下面的 `revealView`。
            if (hit !== null && region === "auxiliarybar" && scene.declaration.agentMode === "stage") {
                const container = regionSections(doc, "auxiliarybar").find((section) => section.viewId === viewId)?.container ?? null;
                scenes.actions.showStageContainer(scene.id, container === AGENT_CONVERSATION_CONTAINER ? null : container);
                if (shownInScene(doc, {scene, ephemeral: scenes.state.ephemeral}, store.state.extent?.width ?? 0, viewId) && !isSectionCollapsed(doc, hit.panel)) return DONE;
            }
            if (region === "panel") {
                scenes.actions.setScenePanelOpen(scene.id, true);
                const revealedPanel = resultOf(store.actions.revealView(viewId, {preservePanelHidden: true}));
                if (!revealedPanel.ok) return revealedPanel;
                const placed = findTab(store.actions.document(), viewKey(viewId));
                const container = placed === null ? null : (store.actions.document().panels[placed.panel]?.container ?? null);
                if (container !== null) scenes.actions.setScenePanelContainer(container);
                await presentInScene(store, "panel");
                return revealedPanel;
            } else if (region === "auxiliarybar" && viewId === AGENT_CONVERSATION_VIEW_ID && (scene.declaration.agentMode ?? "floating") === "floating" && (companionAvailable?.() ?? true)) {
                // 浮动 Agent 的场景里右栏是隐藏的：消息视图由写作搭子（`workbench.companions`）呈现，打开它就是展开搭子。
                scenes.actions.expandCompanion();
                return DONE;
            }
        }
    }
    const revealed = resultOf(store.actions.revealView(viewId));
    if (!revealed.ok || scenes == null || scene === null) return revealed;
    const width = store.state.extent?.width ?? 0;
    const doc = store.actions.document();
    // 待命视图（`defaultPlaced: false`）经 `revealView` 才落进右栏：主舞台切到它的容器，留在场景里（workbench-shell.md 输出 48）。
    if (scene.declaration.agentMode === "stage") {
        const placed = findTab(doc, viewKey(viewId));
        if (placed !== null && !isFloating(doc, placed.panel) && regionOf(doc, placed.panel) === "auxiliarybar") {
            const container = regionSections(doc, "auxiliarybar").find((section) => section.viewId === viewId)?.container ?? null;
            scenes.actions.showStageContainer(scene.id, container === AGENT_CONVERSATION_CONTAINER ? null : container);
        }
    }
    const ephemeral = scenes.state.ephemeral;
    if (shownInScene(doc, {scene, ephemeral}, width, viewId)) return revealed;
    // 场景的侧栏收着（用户藏起，或窄窗口里缺省收起）：显示侧栏就看得见的话只显示它，留在场景里。
    const sidebarShown = {...ephemeral, sidebarHidden: {...ephemeral.sidebarHidden, [scene.id]: false}};
    if (ephemeral.sidebarHidden[scene.id] !== false && shownInScene(doc, {scene, ephemeral: sidebarShown}, width, viewId)) {
        scenes.actions.setSceneSidebarHidden(scene.id, false);
        await presentInScene(store, "sidebar");
        return revealed;
    }
    scenes.actions.setMode("ide");
    return revealed;
}

/**
 * 收起一个正在显示的视图（docs/specs/workbench/views.md 输出 14）。视图的位置由作者决定（可以移到任何区域或浮出来），所以按它
 * 此刻在哪儿收：场景里按需展开的右岛收回；浮动窗停靠回原区域；其余收起所在区域（与“切换区域显隐”同一条路径）。
 */
async function hideView(store: LayoutDocStore, quickPick: QuickPick, viewId: string, scenes?: SceneStore | null): Promise<CommandResult<unknown>> {
    if (!store.state.catalog.has(viewId)) return {ok: false, code: "invalid-args", reason: workbenchText("viewCommands.unknownView", {viewId})};
    const scene = scenes != null && scenes.state.mode === "scene" ? scenes.state.activeScene : null;
    const wasAux = scene !== null && sceneAuxView(scene, scenes!.state.ephemeral) === viewId;
    // 右岛收回只改场景状态：那个视图在 IDE 布局里可能是浮着的（场景借过来画），不能顺手把它停靠回去。
    if (wasAux) {
        scenes!.actions.setAuxView(scene!.id, null);
        return DONE;
    }
    const hit = findTab(store.actions.document(), viewKey(viewId));
    if (hit === null) return DONE;
    if (isFloating(store.actions.document(), hit.panel)) return closeFloating(store, quickPick, hit.panel, viewId, scenes);
    const region = regionOf(store.actions.document(), hit.panel);
    if (region === null) return DONE;
    return partCommands(() => store, quickPick, scenes)[SET_PART_HIDDEN_COMMAND].run({part: region, hidden: true});
}

/**
 * 浮动窗没有“关掉”这个状态，只能停靠回去。停靠会让目标区域显示并切到这个视图，所以停靠后把区域还原成浮着时的样子：原来收着
 * 就收起，原来在看别的容器就切回去，作者正在看的东西不受影响。
 */
async function closeFloating(store: LayoutDocStore, quickPick: QuickPick, floating: string, viewId: string, scenes?: SceneStore | null): Promise<CommandResult<unknown>> {
    const before = new Map((["sidebar", "auxiliarybar", "panel"] as const).map((region) => {
        const doc = store.actions.document();
        const anchor = regionAnchor(doc, region);
        return [region, {visible: store.actions.partVisible(region), container: anchor === null ? null : doc.panels[anchor]?.activeContainer ?? null}] as const;
    }));
    const docked = await store.actions.dockFloat(floating);
    if (!docked.ok) return resultOf(docked);
    const doc = store.actions.document();
    const hit = findTab(doc, viewKey(viewId));
    const region = hit === null ? null : regionOf(doc, hit.panel);
    if (hit === null || region === null) return DONE;
    const previous = before.get(region)!;
    if (previous.visible && previous.container !== null && previous.container !== doc.panels[hit.panel]?.container
        && regionContainers(doc, region).some((container) => container.id === previous.container)) {
        return resultOf(store.actions.showContainer(previous.container));
    }
    return partCommands(() => store, quickPick, scenes)[SET_PART_HIDDEN_COMMAND].run({part: region, hidden: true});
}

/** 按给定的场景与临时覆写投影之后，这个视图有没有画出来（纯算，不等外壳下一次投影）。 */
function shownInScene(doc: LayoutDoc, spec: SceneProjectionSpec, width: number, viewId: string): boolean {
    const projected = projectSceneLayout(doc, spec, width);
    const hit = findTab(projected.doc, viewKey(viewId));
    if (hit === null || projected.removedPanels.has(hit.panel)) return false;
    return isFloating(projected.doc, hit.panel) || isPanelShown(projected.doc, hit.panel);
}

async function pickAndOpen(store: LayoutDocStore, quickPick: QuickPick, scenes?: SceneStore | null, companionAvailable?: () => boolean): Promise<CommandResult<null>> {
    const {catalog} = store.state;
    const picked = await quickPick.pick({
        title: TEXT.pickOpen,
        placeholder: TEXT.pickOpen,
        empty: TEXT.noOpenable,
        items: [...catalog].filter(([, view]) => view.sceneOnly !== true).map(([viewId, view]) => ({id: viewId, label: view.title})),
    });
    if (picked.kind === "unavailable") return {ok: false, code: "unavailable", reason: picked.reason};
    if (picked.kind !== "item") return DONE;
    return openView(store, picked.id, scenes, companionAvailable);
}

type ViewCommands = {readonly [K in keyof typeof VIEW_COMMAND_DECLARATIONS]: CommandImplementation};

export function viewCommands(layout: () => LayoutDocStore | null, quickPick: QuickPick, scenes?: SceneStore | null, companionAvailable?: () => boolean): ViewCommands {
    return {
        [OPEN_VIEW_COMMAND]: {
            run: (raw) => {
                const store = layout();
                if (store === null) return {ok: false, code: "unavailable", reason: TEXT.noLayout};
                const {viewId} = raw as {readonly viewId?: string};
                return viewId === undefined ? pickAndOpen(store, quickPick, scenes, companionAvailable) : openView(store, viewId, scenes, companionAvailable);
            },
        },
        [HIDE_VIEW_COMMAND]: {
            run: (raw) => {
                const store = layout();
                if (store === null) return {ok: false, code: "unavailable", reason: TEXT.noLayout};
                return hideView(store, quickPick, (raw as {readonly viewId: string}).viewId, scenes);
            },
        },
        [MOVE_VIEW_COMMAND]: {
            run: (raw) => {
                const store = layout();
                if (store === null) return {ok: false, code: "unavailable", reason: TEXT.noLayout};
                const {viewId, container, newContainerIn} = raw as {readonly viewId?: string; readonly container?: string; readonly newContainerIn?: ViewLocation};
                if (viewId === undefined && container === undefined && newContainerIn === undefined) return pickAndMove(store, quickPick);
                // 两个目标互斥：都给时说不清要哪个，只给一部分时缺了要动谁或去哪。
                if (viewId === undefined || (container === undefined) === (newContainerIn === undefined)) return {ok: false, code: "invalid-args", reason: TEXT.partial};
                return resultOf(store.actions.moveView(viewId, container === undefined ? {newContainerIn: newContainerIn as ViewLocation} : {container}));
            },
        },
    };
}
