/**
 * 默认树与视图的第一次落位（docs/specs/ui/workbench-layout.md 输出 1、4）。纯函数。
 */

import {GRID_SNAPSHOT_VERSION} from "@notnotype/nb-layout";
import {barOfRef, barRef, findTab, findTreeNode, isContainerAnchor, openPanelAtEdge, panelRef, REGION_ORIENTATION, removeTab, setActiveContainer, setContainerEntries, setSiblingShares, tabKey, treeLeaves} from "@notnotype/nb-workbench-layout";
import type {GridExtent, GridOrientation} from "@notnotype/nb-layout";
import type {LayoutBar, LayoutDoc, LayoutEdgeTarget, PanelName, PanelRecord} from "@notnotype/nb-workbench-layout";

import {IMPLICIT_CONTAINER_PREFIX} from "../../shared/views";
import type {ViewCatalog} from "../views/registry";
import {SHELL_ACTIVITYBAR_WIDTH, SHELL_SIZE_DEFAULTS, SHELL_STATUSBAR_HEIGHT} from "../shell/sizes";
import {containerRegion, implicitContainerOf, NO_CONTAINERS, regionAnchor, regionSections, sectionLanding, settleContainers, viewHome, viewSection} from "./containers";
import type {ContainerCatalog, ViewHome} from "./containers";
import {createLayoutPolicy} from "./layout-constraints";
import {viewKey} from "./layout-present";
import {settlePlacements} from "./placement";
import type {PlacementPolicy} from "./placement";

/** 第一个编辑组的面板 id。 */
export const INITIAL_EDITOR_PANEL = "g0";

/** 尺寸意图是 CSS px；窗口不是这么大时按 `fixed`、`weight` 分配，不用在这里量。 */
const BASE = {width: 1440, height: 900};

type TreeNode = LayoutDoc["tree"]["root"];

/**
 * 分节的面板 id 由视图 id 定，区域那一列（排）的分支 id 由区域名定：同一份声明要算出同一棵树（输出 1），store 在没有记录时每次重算默认布局、
 * 读记录时每次补后来才出现的视图，id 是随机的话同一份文档每算一次就换一批面板。撞了已有的 id 时按序号往后找，仍是确定的。
 */
function freeId(doc: LayoutDoc, base: string): string {
    const taken = (id: string): boolean => doc.panels[id] !== undefined || findTreeNode(doc.tree.root, id) !== null;
    if (!taken(base)) return base;
    for (let serial = 2; ; serial += 1) {
        const id = `${base}#${String(serial)}`;
        if (!taken(id)) return id;
    }
}
const sectionIdBase = (viewId: string): string => `section:${viewId}`;
const regionBranchBase = (region: PanelName): string => `region:${region}`;

const byOrder = <T extends {readonly order: number; readonly key: string}>(left: T, right: T): number => left.order - right.order || (left.key < right.key ? -1 : left.key > right.key ? 1 : 0);

const weightOf = (catalog: ViewCatalog, viewId: string | null): number => (viewId === null ? 1 : catalog.get(viewId)?.weight ?? 1);

/** 新分节要不要收起：只有一列的区域收得成标题行（底部面板的分节不折叠，ui/workbench-layout.md 输出 11）。 */
const startsCollapsed = (catalog: ViewCatalog, viewId: string, region: PanelName): boolean => REGION_ORIENTATION[region] === "vertical" && catalog.get(viewId)?.collapsed === true;

/** 目录里的视图按声明该在哪，按视图的 (order, id) 排好：容器里分节的先后（docs/specs/workbench/views.md 输出 13）。 */
function homesOf(viewIds: ReadonlyArray<string>, catalog: ViewCatalog, containers: ContainerCatalog): ReadonlyArray<{readonly viewId: string; readonly home: ViewHome; readonly order: number}> {
    return viewIds
        .flatMap((viewId) => {
            const home = viewHome(viewId, catalog, containers);
            return home === null ? [] : [{viewId, home, order: catalog.get(viewId)?.order ?? 0, key: viewId}];
        })
        .sort(byOrder);
}

/** 一个区域第一次生成时的容器：入口顺序按容器的 (order, key)，容器里的视图按 (order, id)。声明 `defaultPlaced: false` 的视图默认不占席位。 */
function regionPlan(region: PanelName, catalog: ViewCatalog, containers: ContainerCatalog): ReadonlyArray<{readonly container: string; readonly views: ReadonlyArray<string>}> {
    const groups = new Map<string, {readonly home: ViewHome; readonly views: string[]}>();
    const defaultIds = [...catalog.keys()].filter((id) => catalog.get(id)?.defaultPlaced !== false);
    for (const {viewId, home} of homesOf(defaultIds, catalog, containers)) {
        if (home.location !== region) continue;
        const group = groups.get(home.container) ?? {home, views: []};
        group.views.push(viewId);
        groups.set(home.container, group);
    }
    return [...groups.values()].sort((left, right) => byOrder(left.home, right.home)).map((group) => ({container: group.home.container, views: group.views}));
}

/**
 * 把尚未放进文档的一个视图新建为 `region` 里 `container` 的最后一个分节（按需打开 `defaultPlaced: false` 的视图，或场景模式临时投影）。
 * 容器若是第一次进入这个区域，同步挂到区域锚 `entries` 的末尾；不切换当前容器也不改区域显隐，由调用方按需揭示。
 * 给了 `before`（同一个容器里一个分节的面板 id）时插在它前面。`idBase` 是新分节面板 id 的底，场景临时借来的分节要另给（`scene-projection.ts`）。
 */
export function openNewViewSection(doc: LayoutDoc, viewId: string, region: PanelName, container: string, catalog?: ViewCatalog, before?: string, idBase: string = sectionIdBase(viewId)): {readonly ok: true; readonly doc: LayoutDoc; readonly panel: string} | {readonly ok: false; readonly code: "not-found" | "rejected"; readonly message: string} {
    const last = sectionLanding(doc, region, container);
    const target = last === null || before === undefined ? last : {kind: "split" as const, panel: before, edge: REGION_ORIENTATION[region] === "vertical" ? "top" as const : "left" as const};
    const anchor = regionAnchor(doc, region);
    if (target === null || anchor === null) return {ok: false, code: "not-found", message: `Not found: ${region}`};
    const policy = {...createLayoutPolicy(), newId: (kind: "panel" | "branch"): string => freeId(doc, kind === "branch" ? regionBranchBase(region) : idBase)};
    const id = freeId(doc, idBase);
    const tab = {kind: "view" as const, viewId};
    const collapsed = catalog !== undefined && startsCollapsed(catalog, viewId, region);
    const panel: PanelRecord = {role: "tool", tabs: [tab], active: tabKey(tab), container, ...(collapsed ? {collapsed: true} : {})};
    const opened = openPanelAtEdge(doc, {id, panel, target}, policy);
    if (!opened.ok) return {ok: false, code: "rejected", message: opened.message};
    let next = catalog === undefined ? opened.doc : weighSection(doc, opened.doc, id, catalog);
    const entries = next.panels[anchor]?.entries ?? [];
    if (!entries.includes(container)) {
        const listed = setContainerEntries(next, anchor, [...entries, container]);
        if (listed.ok) next = listed.doc;
    }
    return {ok: true, doc: settleContainers(next), panel: id};
}

/**
 * 第一次生成文档（输出 1）：每个有成员的容器放进它的区域，一个视图一个分节；有容器的区域显示，没有的、只有不让区域显示的视图的（输出 18）隐藏。直接构造，已经是规范形：
 * 没有容器的区域只有锚这一片叶，有容器的是锚带着分节的一列（底部面板是一排）。锚不占地方，它的意图只在第一个分节挂到它后面时用到（`sectionLanding`）。
 */
export function defaultLayoutDoc(catalog: ViewCatalog, containers: ContainerCatalog = NO_CONTAINERS): LayoutDoc {
    const {sidebarWidth, auxiliarybarWidth, panelHeight} = SHELL_SIZE_DEFAULTS;
    const bodyHeight = BASE.height - SHELL_STATUSBAR_HEIGHT;
    const centerWidth = BASE.width - SHELL_ACTIVITYBAR_WIDTH - sidebarWidth - auxiliarybarWidth;
    const panels: Record<string, PanelRecord> = {[INITIAL_EDITOR_PANEL]: {role: "editor", tabs: [], active: null}};
    const leaf = (id: string, size: GridExtent): TreeNode => ({kind: "leaf", id, ref: panelRef(id), size});

    function regionNode(region: PanelName, size: GridExtent): TreeNode {
        const plan = regionPlan(region, catalog, containers);
        const entries = plan.map((group) => group.container);
        // 区域里有视图才显示；只有声明了 `revealRegion: false` 的视图（后台任务、通知）时也保持隐藏（views.md 输出 18），入口照样有。
        const reveals = plan.some((group) => group.views.some((viewId) => catalog.get(viewId)?.revealRegion !== false));
        panels[region] = {role: "tool", name: region, tabs: [], active: null, entries, activeContainer: entries[0] ?? null, ...(reveals ? {} : {hidden: true})};
        if (plan.length === 0) return leaf(region, size);
        const orientation = REGION_ORIENTATION[region];
        const main = orientation === "vertical" ? "height" : "width";
        // 一个区域只显示当前容器的分节，所以每个容器的分节各自分整列：展开的按权重分完，收起的记下按同一比例展开时的高度。
        const sections = plan.flatMap((group) => {
            const expanded = group.views.filter((viewId) => !startsCollapsed(catalog, viewId, region));
            const whole = (expanded.length > 0 ? expanded : group.views).reduce((sum, viewId) => sum + weightOf(catalog, viewId), 0);
            return group.views.map((viewId) => {
                const id = sectionIdBase(viewId);
                const tab = {kind: "view" as const, viewId};
                panels[id] = {role: "tool", tabs: [tab], active: tabKey(tab), container: group.container, ...(startsCollapsed(catalog, viewId, region) ? {collapsed: true} : {})};
                return leaf(id, {...size, [main]: size[main] * weightOf(catalog, viewId) / whole});
            });
        });
        return {kind: "branch", id: regionBranchBase(region), orientation, size, children: [leaf(region, size), ...sections]};
    }

    const tree: LayoutDoc["tree"] = {
        version: GRID_SNAPSHOT_VERSION,
        root: {kind: "branch", id: "root", orientation: "vertical", size: BASE, children: [
            {kind: "branch", id: "body", orientation: "horizontal", size: {width: BASE.width, height: bodyHeight}, children: [
                {kind: "leaf", id: "activitybar", ref: barRef("activitybar"), size: {width: SHELL_ACTIVITYBAR_WIDTH, height: bodyHeight}},
                regionNode("sidebar", {width: sidebarWidth, height: bodyHeight}),
                {kind: "branch", id: "center", orientation: "vertical", size: {width: centerWidth, height: bodyHeight}, children: [
                    leaf(INITIAL_EDITOR_PANEL, {width: centerWidth, height: bodyHeight - panelHeight}),
                    regionNode("panel", {width: centerWidth, height: panelHeight}),
                ]},
                regionNode("auxiliarybar", {width: auxiliarybarWidth, height: bodyHeight}),
            ]},
            {kind: "leaf", id: "statusbar", ref: barRef("statusbar"), size: {width: BASE.width, height: SHELL_STATUSBAR_HEIGHT}},
        ]},
    };
    return {version: 1, tree, panels, floats: [], hiddenBars: [], currentEditor: INITIAL_EDITOR_PANEL};
}

/**
 * 被别的视图声明 `replaces` 点名、此刻目录里又没有声明的旧视图（views.md 输出 20）：标签从所在面板拿掉（分节、别的面板里的标签、浮动窗、
 * 用户拖出的容器都一样，`removeTab` 收空面板），它的隐式容器 `view:<旧 id>` 从入口顺序里清掉。后者是 `settleContainers`“声明的与隐式容器的 id
 * 留着、成员回来时回到原位”的例外：被取代的视图不会回来。没有改动时返回原对象。
 */
/**
 * 不再注册的内置旧视图（views.md 输出 20）：布局恢复时直接摘掉，不留“插件不在”的占位。`replaces` 只能点名声明方自己插件的视图，
 * 跨插件取代的、以及没有接替者的内置视图列在这里；仍在用或第三方插件的 id 不列，它们缺声明时照输出 7 留占位。
 */
const RETIRED_VIEWS: readonly string[] = [
    "nbook.plot.sidebar",
    // 被消息视图（`nbook.agent.conversation`）取代的 bot 对话视图。
    "nbook.bots.chat",
    // 并进消息视图的会话列表；消息视图也用 `replaces` 点名它，这里兜住 Agent 插件没启用的窗口。
    "nbook.agent.sessions",
    // 并进消息视图的“外部 Agent”视图。
    "nbook.agent.external-chats",
];

function retireReplacedViews(doc: LayoutDoc, catalog: ViewCatalog): LayoutDoc {
    const retired = new Set([
        ...RETIRED_VIEWS,
        ...[...catalog.values()].flatMap((declaration) => declaration.replaces ?? []),
    ].filter((old) => !catalog.has(old)));
    let next = doc;
    for (const old of retired) next = dropView(next, old);
    return next;
}

/** 拿掉一个视图的全部标签，再清掉它的隐式容器在入口顺序里的那一项。没有它时返回原对象。 */
function dropView(doc: LayoutDoc, viewId: string): LayoutDoc {
    const key = viewKey(viewId);
    let next = doc;
    for (let removed = removeTab(next, key); removed.ok; removed = removeTab(next, key)) next = removed.doc;
    // 它是当前容器时先让 `settleContainers` 换到相邻的（成员没了），再从入口顺序里删；区域里只剩它一个时当前容器清空。
    next = settleContainers(next);
    return dropEntry(next, `${IMPLICIT_CONTAINER_PREFIX}${viewId}`);
}

/** 从每个区域的入口顺序里删掉一个容器 id；没有时返回原对象。 */
function dropEntry(doc: LayoutDoc, container: string): LayoutDoc {
    let next = doc;
    for (const [anchor, panel] of Object.entries(next.panels)) {
        if (panel.entries?.includes(container) !== true) continue;
        if (panel.activeContainer === container) {
            const cleared = setActiveContainer(next, anchor, null);
            if (cleared.ok) next = cleared.doc;
        }
        const cleaned = setContainerEntries(next, anchor, panel.entries.filter((entry) => entry !== container));
        if (cleaned.ok) next = cleaned.doc;
    }
    return next;
}

/** 缺省落位已经离开右栏的内置视图（views.md 输出 26 的“旧右栏视图的一次迁出”）。 */
const LEGACY_AUXILIARY_VIEWS: readonly string[] = [
    "nbook.plot.chapter-cheat",
    "nbook.workflow.runs",
    "nbook.roleplay.radar",
    "nbook.agent.bot-sessions",
    "nbook.agent.session-groups",
    "nbook.agent.external-chats",
];
/** 两个会话视图声明的容器（`nbook.agent` 的 `SESSIONS_VIEW_CONTAINER`）与它们的 id。 */
const LEGACY_SESSIONS_CONTAINER = "nbook.agent.sessions-hub";
const LEGACY_SESSIONS_VIEWS: readonly string[] = ["nbook.agent.bot-sessions", "nbook.agent.session-groups"];

/** 会话容器里有两个会话视图以外的视图：只能是用户自己拖进来的，这一组是用户摆过的。已退役的视图另行摘除，不算。 */
function sessionsHubArranged(doc: LayoutDoc): boolean {
    return Object.values(doc.panels).some((panel) => panel.container === LEGACY_SESSIONS_CONTAINER && panel.tabs.some((tab) => tab.kind === "view" && !LEGACY_SESSIONS_VIEWS.includes(tab.viewId) && !RETIRED_VIEWS.includes(tab.viewId)));
}

/**
 * 旧记录里停在右栏的上述视图从右栏拿掉，别的视图（对话、用户拖进来的）原样；浮动窗里的不动。用户往会话容器里拖过别的视图时，那一组整个不动：
 * 先摘掉两个会话视图的话，`placeContainerMates` 会按容器还有成员把它们补到末尾，顺序、高度与收起都丢了。拿掉以后缺省落位的照常由
 * `reconcileViews` 补回声明的区域（工作流到底部面板），`defaultPlaced: false` 的不补。只对缺 `placement` 的记录调用。没有要拿的返回原对象。
 */
export function moveLegacyAuxiliaryViews(doc: LayoutDoc): LayoutDoc {
    const arranged = sessionsHubArranged(doc);
    let next = doc;
    for (const viewId of LEGACY_AUXILIARY_VIEWS) {
        const section = viewSection(next, viewId);
        if (section?.region !== "auxiliarybar" || (arranged && (section.container === LEGACY_SESSIONS_CONTAINER || LEGACY_SESSIONS_VIEWS.includes(viewId)))) continue;
        next = dropView(next, viewId);
    }
    // 容器里没有成员了才删入口。
    if (next !== doc && !Object.values(next.panels).some((panel) => panel.container === LEGACY_SESSIONS_CONTAINER)) next = dropEntry(next, LEGACY_SESSIONS_CONTAINER);
    return next === doc ? doc : settleContainers(next);
}

/**
 * 后来才写 `container` 的内置视图（views.md 输出 26 的“迁入声明的容器”）：旧记录里它们在自己的隐式容器里，不迁的话会和声明的容器各占一个入口。
 * 别的视图不迁：归属只按声明定一次，在隐式容器里可能是因为那时声明容器的插件没启用（输出 16）。
 */
const REHOMED_VIEWS: readonly string[] = ["nbook.canon.entries"];

/**
 * 把 `REHOMED_VIEWS` 的隐式容器整个改名成声明的容器：分节、入口的位置、是不是当前容器都照旧，用户并进这个入口的别的分节一起跟过去。
 * 用户已经把视图拖去别的容器或浮出来时，它的归属不动，只有入口顺序里留着的旧 id 换成新的，新容器的入口出现在原来的位置。
 * 同 `retireReplacedViews`，每次算文档时做、不写回，下次保存才落盘。`rehomed` 是这一次改了名的容器。没有改动时返回原对象。
 */
function rehomeViews(doc: LayoutDoc, catalog: ViewCatalog, containers: ContainerCatalog): {readonly doc: LayoutDoc; readonly rehomed: ReadonlySet<string>} {
    const renamed = new Map(REHOMED_VIEWS.flatMap((viewId) => {
        const home = viewHome(viewId, catalog, containers);
        const old = implicitContainerOf(viewId);
        const used = Object.values(doc.panels).some((panel) => panel.container === old || panel.entries?.includes(old) === true);
        return home === null || home.container === old || !used ? [] : [[old, home.container] as const];
    }));
    const next = [...renamed].reduce((current, [from, to]) => renameContainer(current, from, to), doc);
    return {doc: next, rehomed: new Set(renamed.values())};
}

/**
 * 新补的分节放在容器的哪里：缺省是最后一节（输出 4）。这一次刚迁进来的容器按声明的先后排：排在它后面的第一个分节之前，
 * 旧布局升级后与第一次打开时的上下次序相同。
 */
function landingOf(doc: LayoutDoc, region: PanelName, container: string, viewId: string, catalog: ViewCatalog, rehomed: ReadonlySet<string>): LayoutEdgeTarget | null {
    if (rehomed.has(container)) {
        const order = catalog.get(viewId)?.order ?? 0;
        const after = regionSections(doc, region).find((section) => section.container === container && section.viewId !== null && (catalog.get(section.viewId)?.order ?? 0) > order);
        if (after !== undefined) return {kind: "split", panel: after.panel, edge: REGION_ORIENTATION[region] === "vertical" ? "top" : "left"};
    }
    return sectionLanding(doc, region, container);
}

/**
 * 声明 `defaultPlaced: false` 的视图写了同一个声明的容器时，容器一有成员就一起落位（views.md 输出 26）：打开其中一个，看到的是整个容器。
 * 按 `order` 插进容器，不是一律排在最后。先开的那个比容器的声明早（旧布局里在自己的隐式容器里）时，那个隐式容器原地改成声明的：
 * 入口、大小、一起待着的视图都不动。没有改动时返回原对象。
 */
export function placeContainerMates(original: LayoutDoc, catalog: ViewCatalog, containers: ContainerCatalog): LayoutDoc {
    let doc = original;
    const onDemand = homesOf([...catalog.keys()].filter((id) => catalog.get(id)?.defaultPlaced === false && containers.has(catalog.get(id)?.container ?? "")), catalog, containers);
    for (const {viewId, home} of onDemand) {
        const implicit = `${IMPLICIT_CONTAINER_PREFIX}${viewId}`;
        if (containerRegion(doc, home.container) === null && containerRegion(doc, implicit) !== null) doc = renameContainer(doc, implicit, home.container);
    }
    for (const {viewId, home, order} of onDemand) {
        if (findTab(doc, viewKey(viewId)) !== null) continue;
        const region = containerRegion(doc, home.container);
        if (region === null) continue;
        const after = regionSections(doc, region).find((section) => section.container === home.container && section.viewId !== null && catalog.get(section.viewId)?.container === home.container && (catalog.get(section.viewId)?.order ?? 0) > order);
        const placed = openNewViewSection(doc, viewId, region, home.container, catalog, after?.panel);
        if (placed.ok) doc = placed.doc;
    }
    return doc;
}

/** 把一个容器换成另一个 id：分节、入口的位置、当前容器与侧轨意图都跟着改，只剩入口顺序里的 id 时也换。 */
function renameContainer(doc: LayoutDoc, from: string, to: string): LayoutDoc {
    const panels = Object.fromEntries(Object.entries(doc.panels).map(([id, panel]) => {
        if (panel.container === from) return [id, {...panel, container: to}];
        if (panel.entries?.includes(from) !== true) return [id, panel];
        const {[from]: intent, ...rail} = panel.rail ?? {};
        return [id, {
            ...panel,
            entries: panel.entries.filter((entry) => entry !== to).map((entry) => (entry === from ? to : entry)),
            ...(panel.activeContainer === from ? {activeContainer: to} : {}),
            ...(panel.rail === undefined ? {} : {rail: intent === undefined ? rail : {...rail, [to]: intent}}),
        }];
    }));
    return {...doc, panels};
}

/** 读入归整搬受限视图时新建的面板与分支：id 和补位一样由视图与区域定（`freeId`），每次重算同一个。 */
const placementPolicy: PlacementPolicy = (doc, viewId, region) => ({...createLayoutPolicy(), newId: (kind) => freeId(doc, kind === "branch" ? regionBranchBase(region) : sectionIdBase(viewId))});

/**
 * 新补的分节该占多少（输出 4）。外缘放置总是从前一块取一半，几个视图连着补时比例会跟着先后走样，这里按声明重分同一列里这个容器的分节：
 * 展开的新分节从前面最后一个展开的分节里按两者的权重分走一份；收起的不占展开分节的比例，记下的是按权重展开时的高度。
 * 列里的分节按意图的比例分空间，所以别的分节保持放置之前的意图就保住了它们之间的比例。
 */
function weighSection(before: LayoutDoc, after: LayoutDoc, added: string, catalog: ViewCatalog): LayoutDoc {
    const parent = findTreeNode(after.tree.root, added)?.parent;
    const record = after.panels[added];
    if (parent === null || parent === undefined || record === undefined) return after;
    const main = parent.orientation === "vertical" ? "height" : "width";
    const siblings = parent.children.filter((child) => child.id !== added && before.panels[child.id]?.container === record.container);
    const donor = siblings.filter((child) => before.panels[child.id]?.collapsed !== true).at(-1) ?? siblings.at(-1);
    if (donor === undefined) return after;
    const intentOf = (id: string): number => findTreeNode(before.tree.root, id)?.node.size[main] ?? 0;
    const viewOf = (panel: PanelRecord | undefined): string | null => (panel?.tabs[0]?.kind === "view" ? panel.tabs[0].viewId : null);
    const ratio = weightOf(catalog, viewOf(record)) / weightOf(catalog, viewOf(before.panels[donor.id]));
    const shares = new Map(siblings.map((child) => [child.id, intentOf(child.id)]));
    if (record.collapsed === true) {
        shares.set(added, intentOf(donor.id) * ratio);
    } else {
        shares.set(donor.id, intentOf(donor.id) / (1 + ratio));
        shares.set(added, intentOf(donor.id) * ratio / (1 + ratio));
    }
    const shared = setSiblingShares(after, [...shares].map(([node, share]) => ({node, share})));
    return shared.ok ? shared.doc : after;
}

/**
 * 目录里有、文档里还没有的视图放进它的容器（输出 4）：成为容器最后一个分节。容器已经有成员时加在容器此刻所在的区域；还没有成员时容器放进声明的区域，
 * 入口排在那个区域入口顺序的最后。同时出现的几个之间按 `order`。区域隐藏着就保持隐藏，当前容器也不换；区域原来没有容器时它成为当前容器（`settleContainers`）。
 * 没有改动时返回原对象。
 *
 * 区域不用容器（锚上有标签）的文档不补：那种记录读不进来（`fitsSkeleton`），这里只会遇到默认布局与合骨架的记录。
 */
export function reconcileViews(original: LayoutDoc, catalog: ViewCatalog, containers: ContainerCatalog = NO_CONTAINERS): LayoutDoc {
    // 先摘掉被取代的旧视图、把旧记录里违反位置限制的受限视图分离出来（views.md 输出 22）、把后来写了容器的迁过去、同容器按需落位的补齐（输出 26），再补缺的：不然没有缺失视图时直接返回，这几样永远不做。
    const {doc: homed, rehomed} = rehomeViews(retireReplacedViews(original, catalog), catalog, containers);
    const doc = placeContainerMates(settlePlacements(homed, catalog, placementPolicy), catalog, containers);
    const present = new Set(Object.values(doc.panels).flatMap((panel) => panel.tabs.map(tabKey)));
    const missing = homesOf([...catalog.keys()].filter((id) => !present.has(viewKey(id)) && catalog.get(id)?.defaultPlaced !== false), catalog, containers);
    if (missing.length === 0) return doc === original ? doc : settleContainers(doc);
    let next = doc;
    /** 这一次才出现的容器，按区域：补完分节之后按 (order, key) 排进入口顺序。 */
    const arrived = new Map<PanelName, ViewHome[]>();
    for (const {viewId, home} of missing) {
        const region = containerRegion(next, home.container) ?? home.location;
        const target = landingOf(next, region, home.container, viewId, catalog, rehomed);
        if (target === null) continue;
        const anchor = regionAnchor(next, region);
        const known = (anchor !== null && next.panels[anchor]?.entries?.includes(home.container) === true) || arrived.get(region)?.some((other) => other.container === home.container) === true;
        const tab = {kind: "view" as const, viewId};
        const current = next;
        // 区域只剩锚时，分节挂上去要新建那一列的分支：id 和默认布局里的一样由区域名定。
        const policy = {...createLayoutPolicy(), newId: (kind: "panel" | "branch"): string => freeId(current, kind === "branch" ? regionBranchBase(region) : sectionIdBase(viewId))};
        const id = freeId(next, sectionIdBase(viewId));
        const panel: PanelRecord = {role: "tool", tabs: [tab], active: tabKey(tab), container: home.container, ...(startsCollapsed(catalog, viewId, region) ? {collapsed: true} : {})};
        const opened = openPanelAtEdge(next, {id, panel, target}, policy);
        if (!opened.ok) continue;
        next = weighSection(current, opened.doc, id, catalog);
        if (!known) arrived.set(region, [...(arrived.get(region) ?? []), home]);
    }
    for (const [region, homes] of arrived) {
        const anchor = regionAnchor(next, region);
        if (anchor === null) continue;
        const listed = setContainerEntries(next, anchor, [...(next.panels[anchor]?.entries ?? []), ...[...homes].sort(byOrder).map((home) => home.container)]);
        if (listed.ok) next = listed.doc;
    }
    return settleContainers(next);
}

const isBar = (node: TreeNode | undefined, bar: LayoutBar): boolean => node?.kind === "leaf" && barOfRef(node.ref) === bar;

/** 区域里别的工具面板是不是分节（输出 40）：恰一个标签，写着归属。 */
const isSection = (panel: PanelRecord | undefined): boolean => panel !== undefined && panel.role === "tool" && panel.name === undefined && panel.tabs.length === 1 && panel.container !== undefined;

/**
 * 这一列（这一排）：这个具名面板自己，或按这个方向分开的几块工具面板，其中恰有它。`sections` 为真时另要它是锚（没有标签、带入口顺序），其余的都是分节。
 */
function isToolRun(doc: LayoutDoc, node: TreeNode | undefined, orientation: GridOrientation, name: PanelName, sections: boolean): boolean {
    if (node === undefined) return false;
    const isAnchor = (id: string): boolean => {
        const panel = doc.panels[id];
        return panel?.name === name && (!sections || isContainerAnchor(panel));
    };
    if (node.kind === "leaf") return isAnchor(node.id);
    return node.orientation === orientation
        && node.children.every((child) => child.kind === "leaf" && doc.panels[child.id]?.role === "tool")
        && node.children.filter((child) => doc.panels[child.id]?.name === name).length === 1
        && node.children.every((child) => (doc.panels[child.id]?.name === name ? isAnchor(child.id) : (!sections || isSection(doc.panels[child.id]))));
}

/** 按具名面板的位置判的那一半骨架；`sections` 为真时加上锚与分节的规则。 */
function fitsFrame(doc: LayoutDoc, sections: boolean): boolean {
    const {root} = doc.tree;
    if (root.kind !== "branch" || root.orientation !== "vertical" || root.children.length !== 2 || !isBar(root.children[1], "statusbar")) return false;
    const body = root.children[0];
    if (body?.kind !== "branch" || body.orientation !== "horizontal" || body.children.length !== 4 || !isBar(body.children[0], "activitybar")) return false;
    if (!isToolRun(doc, body.children[1], "vertical", "sidebar", sections) || !isToolRun(doc, body.children[3], "vertical", "auxiliarybar", sections)) return false;
    const middle = body.children[2];
    if (middle?.kind !== "branch" || middle.orientation !== "vertical" || middle.children.length < 2) return false;
    if (!isToolRun(doc, middle.children.at(-1), "horizontal", "panel", sections)) return false;
    return middle.children.slice(0, -1).every((child) => treeLeaves(child).every((leaf) => doc.panels[leaf.id]?.role === "editor"));
}

/**
 * 树合不合骨架（输出 1）：`V[H[活动栏, 侧栏这一列, V[编辑项…, 面板这一排], 右栏这一列], 状态栏]`，编辑项是编辑组或只含编辑组的分支；骨架按锚的位置判，
 * 并要求三片具名面板都是锚（没有标签、带入口顺序）、区域里别的工具面板都是分节（恰一个标签、写着归属）。文档的校验（`validateLayoutDoc`）不管这个：
 * 骨架是工作台的规则，库不知道。store 读记录时用它决定回落，写入的出口也过它。
 */
export function fitsSkeleton(doc: LayoutDoc): boolean {
    return fitsFrame(doc, true);
}

/**
 * 有容器之前存的记录（“状态与转换”）：位置合骨架，但锚上有标签、区域里有多标签的面板或分节没有归属。它和别的不合骨架的记录一样回落默认布局，
 * 区别只在回落时带上开着的编辑器标签。
 */
export function predatesContainers(doc: LayoutDoc): boolean {
    return fitsFrame(doc, false) && !fitsFrame(doc, true);
}
