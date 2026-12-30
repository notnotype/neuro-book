<script setup lang="ts">
/**
 * 完整 IDE 工作台实景 Lab 夹具（`WorkbenchSurface` · `ide-right-ia` / `ide-right-ia-english`，以及右栏换成真对话的 `ide-classic-chat*`）：
 * 在真实 5 区壳层（顶栏、活动栏+章节目录侧栏、中央正文/对称分屏/活态工作流 DAG 主画布、自适应单/双层右栏、底部运行态中心与状态栏）中
 * 验证右侧栏自适应两层壳层、正文标题栏「本章剧情」对称向右分屏以及底栏/对话工作流直达主画布 DAG 的完整联动。
 */
import {
    applyGestureCommit,
    findTab,
    isPanelShown,
    presentationCollapse,
    projectLayoutDoc,
    rebaseForOperation,
    removeTab,
    setActiveContainer,
    setPanelHidden,
    tabKey,
} from "@notnotype/nb-workbench-layout";
import type {GridExtent} from "@notnotype/nb-layout";
import type {LayoutDoc, LayoutResult, PanelName} from "@notnotype/nb-workbench-layout";
import {Button, IconButton, Popover, ViewSwitch} from "@notnotype/nb-ui/components";
import type {ViewSwitchOption} from "@notnotype/nb-ui/components";
import type {WorkflowGraphEdge, WorkflowGraphNode, WorkflowGraphNodeDetail, WorkflowGraphSnapshot} from "@notnotype/nb-workflow/protocol";
import {WorkflowCompactCard} from "@notnotype/nb-workflow-ui/vue";
import {computed, defineAsyncComponent, defineComponent, h, onBeforeUnmount, reactive, ref, shallowRef, Teleport} from "vue";

import type {EditorPageContext} from "nbook/plugins/editor/web/pages";
import {useLabEventSink, type LabFixtureProps} from "nbook/plugins/lab/web/scene-kit";
import type {StatusBarExternalQuota} from "nbook/plugins/workbench/shared/contracts";
import {workbenchText, type WorkbenchTextKey} from "nbook/plugins/workbench/shared/text";
import {AUXILIARY_HEADER_NARROW_PX, type AuxiliaryHeaderEntry, type AuxiliaryRole} from "nbook/plugins/workbench/web/auxiliary-header";
import WorkbenchAuxiliaryHeader from "nbook/plugins/workbench/web/components/WorkbenchAuxiliaryHeader.vue";
import WorkbenchPanelHead from "nbook/plugins/workbench/web/components/WorkbenchPanelHead.vue";
import type {PanelFrameAction, PanelHeadTab, PanelViewHead} from "nbook/plugins/workbench/web/components/WorkbenchPanelHead.vue";
import WorkbenchRegionStrip from "nbook/plugins/workbench/web/components/WorkbenchRegionStrip.vue";
import type {RegionStripEntry} from "nbook/plugins/workbench/web/components/WorkbenchRegionStrip.vue";
import WorkbenchStatusBar from "nbook/plugins/workbench/web/components/WorkbenchStatusBar.vue";
import WorkbenchSurface from "nbook/plugins/workbench/web/components/WorkbenchSurface.vue";
import WorkbenchToolStrip from "nbook/plugins/workbench/web/components/WorkbenchToolStrip.vue";
import type {ToolStripEntry, ToolStripItem} from "nbook/plugins/workbench/web/components/WorkbenchToolStrip.vue";
import {FLAT_CARDS, type CardSpacing} from "nbook/plugins/workbench/web/shell/adjacency";
import {implicitContainerOf, regionContainers, settleContainers} from "nbook/plugins/workbench/web/state/containers";
import {defaultLayoutDoc, openNewViewSection} from "nbook/plugins/workbench/web/state/default-tree";
import {collapseOrder, createLayoutPolicy, hasAuxiliaryHeaderStrip, layoutProjectionOptions} from "nbook/plugins/workbench/web/state/layout-constraints";
import {effectiveVisibleTabs, regionEntries, regionEntryIntent, regionVisible, titleOnlyPanels} from "nbook/plugins/workbench/web/state/layout-present";
import {workbenchCatalogs} from "nbook/plugins/workbench/web/text";
import type {ViewCatalog} from "nbook/plugins/workbench/web/views/registry";
import type {PanelHeadSlots} from "nbook/plugins/workbench/web/views/view-head";
import type {FlowRunState, FlowRunSummary, WorkflowRunHandle, WorkflowRunRowMeta} from "nbook/plugins/workflow/shared/contracts";
import WorkflowRunPage, {type WorkflowRunPageState} from "nbook/plugins/workflow/web/components/WorkflowRunPage.vue";
import WorkflowRunsView from "nbook/plugins/workflow/web/components/WorkflowRunsView.vue";
import {runsFace} from "nbook/plugins/workflow/web/plugin";
import {stateText, toneOf} from "nbook/plugins/workflow/web/run-state";
import {createRunsUiSession} from "nbook/plugins/workflow/web/runs-ui";
import {workflowCatalogs} from "nbook/plugins/workflow/web/text";
import NeuroBookLockup from "nbook/ui/brand/NeuroBookLockup.vue";
import TitleActions from "nbook/ui/menus/TitleActions.vue";
import type {TitleActionsModel} from "nbook/ui/menus/title-actions";
import {provideHostText} from "nbook/web/host/host-text";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import {workbenchSceneLocale} from "./workbench-text";

const props = defineProps<LabFixtureProps>();
const locale = workbenchSceneLocale(props.scene);
const english = locale === "en-US";
/** `ide-classic-chat*`：右栏换成真的对话视图（agent 插件的样本），其余四区照旧；场景名的后缀定右栏多宽、演哪一种情形。叶的宽度含卡片之间的缝，所以多给 14px。 */
const classicChat = props.scene.startsWith("ide-classic-chat");
const classicVariant = props.scene.endsWith("-error") ? "error" as const : props.scene.endsWith("-fault") ? "fault" as const : "chat" as const;
const auxiliaryWidth = !classicChat ? 352 : 14 + (props.scene.endsWith("-380") ? 380 : props.scene.endsWith("-wide") ? 920 : 420);
const IdeClassicChat = defineAsyncComponent(() => import("nbook/plugins/agent/web/lab/IdeClassicChat.vue"));
const sink = useLabEventSink();

// 同时注册工作台与工作流翻译目录，确保状态栏、右栏顶头、底栏列表与活态 DAG 页中英一致。
const textEngine = createHostTextEngine({locale});
textEngine.register("nbook.workbench", workbenchCatalogs.catalogs, workbenchCatalogs.source);
textEngine.register("nbook.workflow", workflowCatalogs.catalogs, workflowCatalogs.source);
provideHostText(textEngine.port);
const message = (key: WorkbenchTextKey, params?: Readonly<Record<string, string | number>>): string => textEngine.port.t(workbenchText(key, params));

const AVATAR = new URL("../../../bots/builtin/lyra/avatar.webp", import.meta.url).href;

// ─── 视图目录与默认单视图极简右栏文档 ────────────────────────────────────

const CHAT_VIEW_ID = "nbook.agent.conversation";
const MIGRATED_VIEWS = ["canon.now", "acme.stats", "external.agents"] as const;

interface DemoViewMeta {
    readonly id: string;
    readonly zh: string;
    readonly en: string;
    readonly icon: string;
    readonly location: PanelName;
    readonly order: number;
    readonly defaultPlaced?: boolean;
    readonly role?: AuxiliaryRole;
    readonly external?: boolean;
    readonly waiting?: number;
    readonly detailZh?: string;
    readonly detailEn?: string;
}

const VIEW_LIST: ReadonlyArray<DemoViewMeta> = [
    {id: "files.binder", zh: "章节目录", en: "Manuscript", icon: "i-lucide-book-open-text", location: "sidebar", order: 1},
    {id: "canon.entries", zh: "设定百科", en: "Canon", icon: "i-lucide-library", location: "sidebar", order: 2},
    {id: "search.book", zh: "全书搜索", en: "Search", icon: "i-lucide-search", location: "sidebar", order: 3},
    {id: "workflow.runs", zh: "工作流", en: "Workflows", icon: "i-lucide-workflow", location: "panel", order: 1},
    {id: "tasks.background", zh: "后台任务", en: "Background Tasks", icon: "i-lucide-list-checks", location: "panel", order: 2},
    {id: "workbench.notifications", zh: "通知", en: "Notifications", icon: "i-lucide-bell", location: "panel", order: 3},
    {id: CHAT_VIEW_ID, zh: "对话", en: "Chat", icon: "i-lucide-messages-square", location: "auxiliarybar", order: 1, role: "chat"},
    {id: "canon.now", zh: "此刻与设定", en: "Now & Canon", icon: "i-lucide-book-marked", location: "auxiliarybar", order: 2, defaultPlaced: false, role: "tool", detailZh: "第十二章在场 3 项", detailEn: "3 entries in Ch.12"},
    {id: "acme.stats", zh: "字数统计", en: "Word Stats", icon: "i-lucide-chart-line", location: "auxiliarybar", order: 3, defaultPlaced: false, role: "tool", external: true, detailZh: "acme.stats", detailEn: "acme.stats"},
    {id: "external.agents", zh: "外部 Agent", en: "External Agents", icon: "i-lucide-plug", location: "auxiliarybar", order: 4, defaultPlaced: false, role: "tool", waiting: 1, detailZh: "Codex 待确认 1 项", detailEn: "Codex · 1 waiting"},
];

const VIEW_BY_ID = new Map(VIEW_LIST.map((item) => [item.id, item] as const));
const viewTitle = (id: string): string => {
    const meta = VIEW_BY_ID.get(id);
    if (meta === undefined) return id;
    return english ? meta.en : meta.zh;
};

const CATALOG: ViewCatalog = new Map(VIEW_LIST.map((item) => [
    item.id,
    {
        title: english ? item.en : item.zh,
        icon: item.icon,
        location: item.location,
        layout: "scroll" as const,
        order: item.order,
        defaultPlaced: item.defaultPlaced,
        revealRegion: true,
    },
]));

const POLICY = createLayoutPolicy();

/** 初始文档：左侧目录 204px（含 48px 侧轨共 252px）、底栏运行中心 194px、右栏单视图极简对话 352px，确保 1440 与 1280 宽下主画布均 ≥640px 并排停靠检视器。 */
function buildInitialDoc(): LayoutDoc {
    const base = defaultLayoutDoc(CATALOG);
    const body = base.tree.root.kind === "branch" ? base.tree.root.children[0] : undefined;
    if (body?.kind === "branch") {
        const sidebarNode = body.children[1];
        const centerNode = body.children[2];
        const auxNode = body.children[3];
        if (sidebarNode !== undefined) sidebarNode.size = {...sidebarNode.size, width: 204};
        if (auxNode !== undefined) auxNode.size = {...auxNode.size, width: auxiliaryWidth};
        if (centerNode?.kind === "branch") {
            const editorNode = centerNode.children[0];
            const panelNode = centerNode.children[1];
            if (editorNode !== undefined) editorNode.size = {...editorNode.size, height: 644};
            if (panelNode !== undefined) panelNode.size = {...panelNode.size, height: 194};
        }
    }
    return settleContainers(base);
}

const rootEl = ref<HTMLElement | null>(null);
const surface = ref<InstanceType<typeof WorkbenchSurface> | null>(null);
const doc = shallowRef<LayoutDoc>(buildInitialDoc());
const extent = shallowRef<GridExtent | null>(null);
const cardSpacing = shallowRef<CardSpacing>(FLAT_CARDS);
const presented = shallowRef<Readonly<Record<string, GridExtent>>>({});
const preview = shallowRef<Readonly<Record<string, GridExtent>> | null>(null);
const maximized = ref<string | null>(null);
const focusedPanel = ref<string | null>(null);
const pinnedIds = ref<string[]>([]);

const hasAuxStrip = computed(() => hasAuxiliaryHeaderStrip(doc.value, true));
const multiRightActive = computed(() => regionContainers(doc.value, "auxiliarybar").length >= 2);

const baseOptions = computed(() => layoutProjectionOptions({
    doc: doc.value,
    catalog: CATALOG,
    viewportWidth: extent.value?.width ?? 1440,
    cardSpacing: cardSpacing.value,
    auxiliaryHeader: true,
    hideAuxiliaryRail: true,
}));
const collapse = computed(() => (extent.value === null
    ? {removed: new Set<string>(), squeezed: false}
    : presentationCollapse(doc.value, extent.value, {...baseOptions.value, order: collapseOrder(doc.value), focused: focusedPanel.value})));
const projection = computed(() => projectLayoutDoc(doc.value, layoutProjectionOptions({
    doc: doc.value,
    catalog: CATALOG,
    viewportWidth: extent.value?.width ?? 1440,
    cardSpacing: cardSpacing.value,
    auxiliaryHeader: true,
    hideAuxiliaryRail: true,
    removed: collapse.value.removed,
    squeezed: collapse.value.squeezed,
})));
const titleOnly = computed(() => titleOnlyPanels(doc.value));
const visible = computed(() => effectiveVisibleTabs(doc.value, {
    sizes: presented.value,
    preview: preview.value,
    removed: collapse.value.removed,
    maximized: maximized.value,
    fillers: projection.value.fillers,
}));
const paperPanels = computed<ReadonlySet<string>>(() => {
    const out = new Set<string>();
    for (const [id, panel] of Object.entries(doc.value.panels)) {
        if (panel.tabs.some((tab) => tab.kind === "view" && tab.viewId === CHAT_VIEW_ID)) out.add(id);
    }
    return out;
});

function commit(operation: (current: LayoutDoc) => LayoutResult): void {
    const base = rebaseForOperation(doc.value, projection.value, presented.value);
    const result = operation(base);
    if (result.ok) doc.value = settleContainers(result.doc);
}

function showContainer(current: LayoutDoc, region: PanelName, container: string): LayoutResult {
    const shown = setPanelHidden(settleContainers(current), region, false);
    return shown.ok ? setActiveContainer(shown.doc, region, container) : shown;
}

function onGestureCommit(before: Readonly<Record<string, GridExtent>>, after: Readonly<Record<string, GridExtent>>, collapsed: Readonly<Record<string, boolean>>): void {
    doc.value = applyGestureCommit(doc.value, projection.value, {before, after, collapsed}).doc;
}

const sidebarVisible = computed(() => regionVisible(doc.value, "sidebar", {removed: collapse.value.removed, maximized: maximized.value}, visible.value));
const panelVisible = computed(() => regionVisible(doc.value, "panel", {removed: collapse.value.removed, maximized: maximized.value}, visible.value));
const auxiliaryVisible = computed(() => regionVisible(doc.value, "auxiliarybar", {removed: collapse.value.removed, maximized: maximized.value}, visible.value));

function toggleRegion(region: PanelName): void {
    const showing = region === "sidebar" ? sidebarVisible.value : region === "panel" ? panelVisible.value : auxiliaryVisible.value;
    commit((current) => setPanelHidden(current, region, showing));
}

function selectRegionEntry(region: PanelName, container: string): void {
    const showing = region === "sidebar" ? sidebarVisible.value : region === "panel" ? panelVisible.value : auxiliaryVisible.value;
    const intent = regionEntryIntent(doc.value, region, container, {regionVisible: showing});
    if (intent.kind === "show") {
        maximized.value = null;
        if (region === "auxiliarybar") rosterOpen.value = false;
        commit((current) => showContainer(current, region, intent.container));
    } else if (intent.kind === "hide" && region !== "auxiliarybar") {
        commit((current) => setPanelHidden(current, region, true));
    }
}

/** 一键模拟把「此刻与设定」「字数统计」「外部 Agent」迁入右栏，或重置为默认单视图极简态。 */
function toggleMigratedRightViews(): void {
    rosterOpen.value = false;
    if (!multiRightActive.value) {
        commit((current) => {
            let next = current;
            for (const viewId of MIGRATED_VIEWS) {
                if (findTab(next, tabKey({kind: "view", viewId})) !== null) continue;
                const opened = openNewViewSection(next, viewId, "auxiliarybar", implicitContainerOf(viewId), CATALOG);
                if (opened.ok) next = opened.doc;
            }
            const shown = setPanelHidden(next, "auxiliarybar", false);
            return shown.ok ? setActiveContainer(shown.doc, "auxiliarybar", implicitContainerOf(CHAT_VIEW_ID)) : shown;
        });
        sink("demo-migrate-views", {multi: true});
    } else {
        pinnedIds.value = [];
        commit((current) => {
            let next = current;
            for (const viewId of MIGRATED_VIEWS) {
                const removed = removeTab(next, tabKey({kind: "view", viewId}));
                if (removed.ok) next = removed.doc;
            }
            next = settleContainers(next);
            const shown = setPanelHidden(next, "auxiliarybar", false);
            return shown.ok ? setActiveContainer(shown.doc, "auxiliarybar", implicitContainerOf(CHAT_VIEW_ID)) : shown;
        });
        sink("demo-migrate-views", {multi: false});
    }
}

// ─── 顶栏模式切换（ViewSwitch，零 SegmentedControl）与显隐按钮 ───────────

const workbenchMode = ref<"scene" | "ide">("ide");
const modeOptions = computed<ViewSwitchOption[]>(() => [
    {value: "scene", label: english ? "Scene" : "场景", title: english ? "Scene mode (demo preview stays in IDE)" : "场景模式"},
    {value: "ide", label: "IDE", title: english ? "Full IDE mode" : "IDE 全功能模式"},
]);

const topMenus = computed(() => (english ? ["File", "Edit", "View", "Help"] : ["文件", "编辑", "视图", "帮助"]));

// ─── 中央编辑区：章节正文、向右对称分屏「本章剧情」、欢迎页、活态工作流 DAG ─

type EditorTabId = "chapter" | "welcome" | `workflow:${string}`;

interface WorkflowEditorTab {
    readonly id: `workflow:${string}`;
    readonly runId: string;
    readonly shortTitle: string;
    readonly fullTitle: string;
}

const DEFAULT_WF_TAB_ID: `workflow:${string}` = "workflow:run-ch12-continuity";
const activeEditorTab = ref<EditorTabId>(DEFAULT_WF_TAB_ID);
const chapterSplitOpen = ref(false);
const openedWorkflowTabs = ref<WorkflowEditorTab[]>([
    {
        id: DEFAULT_WF_TAB_ID,
        runId: "run-ch12-continuity",
        shortTitle: english ? "Ch.12 Audit" : "十二章体检",
        fullTitle: english ? "Ch.12 Continuity Check" : "第十二章连续性体检",
    },
]);

function switchToEditorTab(tabId: EditorTabId): void {
    activeEditorTab.value = tabId;
    if (!tabId.startsWith("workflow:")) {
        workflowSession.show(null);
    }
}

const isChapterTabActive = computed(() => activeEditorTab.value === "chapter");

const editorTitleActions = computed<TitleActionsModel>(() => {
    const title = english ? "This Chapter" : "本章剧情";
    const disabledReason = isChapterTabActive.value
        ? null
        : (english ? "Open a chapter manuscript first to view This Chapter" : "先打开一章正文才能对照本章剧情");
    return {
        buttons: [
            {
                key: "nbook.plot.title.cheat",
                command: "nbook.plot.toggle-chapter-cheat",
                title,
                icon: "i-lucide-scroll-text",
                showLabel: true,
                disabledReason,
                pressed: isChapterTabActive.value ? chapterSplitOpen.value : false,
            },
            {
                key: "nbook.editor.split-right",
                command: "nbook.editor.split-right",
                title: english ? "Split Right" : "向右拆分编辑器",
                icon: "i-lucide-columns-2",
                disabledReason: null,
            },
        ],
        menu: [[
            {
                key: "nbook.writing.draft",
                command: "nbook.writing.draft",
                title: english ? "Draft This Chapter…" : "写这一章…",
                icon: "i-lucide-sparkles",
                disabledReason: null,
            },
        ]],
    };
});

function runEditorTitleAction(key: string): void {
    if (key === "nbook.plot.title.cheat" && isChapterTabActive.value) {
        chapterSplitOpen.value = !chapterSplitOpen.value;
        sink("toggle-chapter-split", {open: chapterSplitOpen.value});
        return;
    }
    sink("editor-title-action", {key});
}

// ─── 真实工作流会话：底部 WorkflowRunsView + 对话紧凑卡 + 中央 WorkflowRunPage ─

const SAMPLE_PROJECT = "xingxia";
const WAITING_RUN_ID = "run-ch12-continuity";
const MINUTE = 60_000;
const RUN_MS = 96_000;
const SAMPLE_NOW = 1_766_800_000_000;

function graphStep(nodeId: string, label: string, at: number | null, took: number | null, patch: Partial<Omit<WorkflowGraphNode, "nodeId" | "label">> = {}): WorkflowGraphNode {
    const status = at === null ? "pending" : took === null ? "running" : "completed";
    const start = SAMPLE_NOW - RUN_MS;
    return {
        nodeId,
        label,
        kind: "action",
        status,
        round: 0,
        ...(at === null ? {} : {startedAt: start + at}),
        ...(at === null || took === null ? {} : {endedAt: start + at + took, durationMs: took}),
        ...patch,
    };
}

function graphLink(from: string, to: string, kind: WorkflowGraphEdge["kind"] = "normal", label?: string): WorkflowGraphEdge {
    return {id: `${from}->${to}:${kind}`, from, to, kind, ...(label === undefined ? {} : {label})};
}

const continuityNodes: readonly WorkflowGraphNode[] = english
    ? [
        graphStep("t/plan", "Extract Audit Scope", 0, 3_800, {kind: "model", stageId: "plan", actorTag: "Director", resolvedModel: "gemini-2.5-pro"}),
        graphStep("t/knowing", "Knowledge Ledger · Lin Shen", 3_900, 18_400, {kind: "subagent", stageId: "check", actorTag: "Canonist", resolvedModel: "gemini-2.5-flash"}),
        graphStep("t/time", "Pocket Watch Timeline", 3_900, 11_200, {kind: "tool", stageId: "check", actorTag: "nb-time", cacheHit: true}),
        graphStep("t/foreshadow", "Foreshadow · Brass Key", 3_900, 22_600, {kind: "subagent", stageId: "check", actorTag: "Plotter", resolvedModel: "gemini-2.5-flash"}),
        graphStep("t/titles", "Character Titles & Tone", 3_900, 14_500, {kind: "subagent", stageId: "check", actorTag: "Editor", resolvedModel: "gemini-2.5-flash"}),
        graphStep("t/merge", "Synthesize Findings", 26_700, 12_400, {kind: "model", stageId: "decide", actorTag: "Director", resolvedModel: "gemini-2.5-pro"}),
        graphStep("t/gate", "Keep 11:40 Hands Hidden?", 39_200, null, {kind: "human_gate", stageId: "decide", actorTag: "Author"}),
        graphStep("t/report", "Write Revision Notes", null, null, {kind: "model", stageId: "report", actorTag: "Director"}),
    ]
    : [
        graphStep("t/plan", "拆解体检项", 0, 3_800, {kind: "model", stageId: "plan", actorTag: "主控", resolvedModel: "gemini-2.5-pro"}),
        graphStep("t/knowing", "知情账本 · 林深", 3_900, 18_400, {kind: "subagent", stageId: "check", actorTag: "设定员", resolvedModel: "gemini-2.5-flash"}),
        graphStep("t/time", "怀表时间线校验", 3_900, 11_200, {kind: "tool", stageId: "check", actorTag: "nb-time", cacheHit: true}),
        graphStep("t/foreshadow", "伏笔库 · 盐锈铜钥", 3_900, 22_600, {kind: "subagent", stageId: "check", actorTag: "剧情员", resolvedModel: "gemini-2.5-flash"}),
        graphStep("t/titles", "人物称谓与口吻", 3_900, 14_500, {kind: "subagent", stageId: "check", actorTag: "润色员", resolvedModel: "gemini-2.5-flash"}),
        graphStep("t/merge", "汇总连续性冲突", 26_700, 12_400, {kind: "model", stageId: "decide", actorTag: "主控", resolvedModel: "gemini-2.5-pro"}),
        graphStep("t/gate", "确认 11:40 暗线留白", 39_200, null, {kind: "human_gate", stageId: "decide", actorTag: "作者裁定"}),
        graphStep("t/report", "生成修订批注", null, null, {kind: "model", stageId: "report", actorTag: "主控"}),
    ];

const continuityGraph: WorkflowGraphSnapshot = {
    runId: WAITING_RUN_ID,
    flow: "writing.continuity",
    status: "waiting",
    activeNodeIds: continuityNodes.filter((node) => node.status === "running").map((node) => node.nodeId),
    nodes: continuityNodes,
    edges: [
        ...["knowing", "time", "foreshadow", "titles"].flatMap((name) => [graphLink("t/plan", `t/${name}`, "fork"), graphLink(`t/${name}`, "t/merge", "join")]),
        graphLink("t/merge", "t/gate"),
        graphLink("t/gate", "t/report", "normal", english ? "After decision" : "裁定后"),
    ],
    updatedAt: SAMPLE_NOW,
};

const continuityDetail: WorkflowGraphNodeDetail = {
    runId: WAITING_RUN_ID,
    node: continuityNodes[6]!,
    usage: {inputTokens: 12_400, outputTokens: 1_850, cachedTokens: 6_200, costUsd: 0.006, costComplete: true},
    inputPreview: english
        ? "Option A: Keep Lin Shen unaware of 11:40 until Ch.13 lighthouse confrontation (matches Ch.9 ledger). Option B: Let him glimpse the frozen hands now and move the reveal forward."
        : "方案甲：保持林深此刻不知指针停在 11:40，留到第十三章灯塔摊牌（严格符合第九章知情账本）；方案乙：此处提前露底，把反转前移半章。",
    findings: english
        ? [
            {findingId: "f1", round: 0, severity: "blocker", category: "Knowledge", verified: true, summary: "In Ch.9, Lin Shen only saw the cracked crystal; revealing 11:40 here would contradict the ledger."},
            {findingId: "f2", round: 0, severity: "minor", category: "Foreshadow", verified: true, summary: "Salt-rusted brass key cleanly echoes the Ch.4 archive lock tooth pattern."},
        ]
        : [
            {findingId: "f1", round: 0, severity: "blocker", category: "知情边界", verified: true, summary: "第九章林深仅见过表蒙裂纹；若此处直写他知道 11:40，会与知情账本冲突。"},
            {findingId: "f2", round: 0, severity: "minor", category: "伏笔回收", verified: true, summary: "系缆桩上的盐锈铜钥齿痕与第四章档案室暗格吻合，可直接衔接。"},
        ],
};

function makeSummary(run: string, title: string, state: FlowRunState, startedAgo: number, took: number): FlowRunSummary {
    const createdAt = Date.now() - startedAgo;
    return {
        run,
        flow: "writing.continuity",
        title,
        version: 1,
        project: SAMPLE_PROJECT,
        concurrencyKey: "writing.continuity",
        durability: "durable",
        revision: 4,
        origin: "agent",
        state,
        ask: state === "waiting" ? {id: "gate", name: "gate"} : null,
        phase: null,
        error: null,
        spend: {calls: 6, input: 36_200, cached: 12_000, output: 5_600, cost: 0.018, incomplete: false},
        limits: {calls: 32, cost: null},
        snapshots: [],
        selectedSnapshotId: null,
        earlyStopped: false,
        unsettledWrite: false,
        createdAt,
        updatedAt: createdAt + took,
        endedAt: state === "running" || state === "waiting" ? null : createdAt + took,
    };
}

function shiftedGraph(graph: WorkflowGraphSnapshot, run: string, startsAt: number): WorkflowGraphSnapshot {
    const first = Math.min(...graph.nodes.flatMap((node) => (node.startedAt === undefined ? [] : [node.startedAt])));
    const delta = startsAt - first;
    return {
        ...graph,
        runId: run,
        nodes: graph.nodes.map((node) => ({
            ...node,
            ...(node.startedAt === undefined ? {} : {startedAt: node.startedAt + delta}),
            ...(node.endedAt === undefined ? {} : {endedAt: node.endedAt + delta}),
        })),
    };
}

const continuityCompletedNodes: readonly WorkflowGraphNode[] = continuityNodes.map((node) => {
    if (node.nodeId === "t/gate") {
        return {...node, status: "completed", endedAt: (node.startedAt ?? (SAMPLE_NOW - RUN_MS + 39_200)) + 42_000, durationMs: 42_000};
    }
    if (node.nodeId === "t/report") {
        const start = SAMPLE_NOW - RUN_MS + 81_400;
        return {...node, status: "completed", startedAt: start, endedAt: start + 14_600, durationMs: 14_600, resolvedModel: "gemini-2.5-pro"};
    }
    return node;
});

const nameAuditNodes: readonly WorkflowGraphNode[] = english
    ? [
        graphStep("n/scan", "Index Character Roster", 0, 2_900, {kind: "tool", stageId: "plan", actorTag: "nb-canon", cacheHit: true}),
        graphStep("n/vol1", "Vol.1 Titles (Ch.1–5)", 3_000, 9_400, {kind: "subagent", stageId: "check", actorTag: "Editor", resolvedModel: "gemini-2.5-flash"}),
        graphStep("n/vol2", "Vol.2 Titles (Ch.6–9)", 3_000, 10_800, {kind: "subagent", stageId: "check", actorTag: "Editor", resolvedModel: "gemini-2.5-flash"}),
        graphStep("n/vol3", "Vol.3 Titles (Ch.10–13)", 14_000, null, {kind: "subagent", stageId: "check", actorTag: "Editor", resolvedModel: "gemini-2.5-flash"}),
        graphStep("n/diff", "Compile Title Diff Sheet", null, null, {kind: "model", stageId: "report", actorTag: "Director"}),
    ]
    : [
        graphStep("n/scan", "读取全书人物称谓表", 0, 2_900, {kind: "tool", stageId: "plan", actorTag: "nb-canon", cacheHit: true}),
        graphStep("n/vol1", "第一卷称谓核对（1–5 章）", 3_000, 9_400, {kind: "subagent", stageId: "check", actorTag: "润色员", resolvedModel: "gemini-2.5-flash"}),
        graphStep("n/vol2", "第二卷称谓核对（6–9 章）", 3_000, 10_800, {kind: "subagent", stageId: "check", actorTag: "润色员", resolvedModel: "gemini-2.5-flash"}),
        graphStep("n/vol3", "第三卷称谓核对（10–13 章）", 14_000, null, {kind: "subagent", stageId: "check", actorTag: "润色员", resolvedModel: "gemini-2.5-flash"}),
        graphStep("n/diff", "汇总称谓偏差清单", null, null, {kind: "model", stageId: "report", actorTag: "主控"}),
    ];

const nameAuditGraph: WorkflowGraphSnapshot = {
    runId: "run-name-audit",
    flow: "writing.continuity",
    status: "running",
    activeNodeIds: ["n/vol3"],
    nodes: nameAuditNodes,
    edges: [
        graphLink("n/scan", "n/vol1", "fork"),
        graphLink("n/scan", "n/vol2", "fork"),
        graphLink("n/scan", "n/vol3", "fork"),
        graphLink("n/vol1", "n/diff", "join"),
        graphLink("n/vol2", "n/diff", "join"),
        graphLink("n/vol3", "n/diff", "join"),
    ],
    updatedAt: SAMPLE_NOW,
};

const foreshadowNodes: readonly WorkflowGraphNode[] = english
    ? [
        graphStep("f/parse", "Scan Ch.11 Drydock Scenes", 0, 4_100, {kind: "model", stageId: "plan", actorTag: "Director", resolvedModel: "gemini-2.5-pro"}),
        graphStep("f/lamp", "Thread · Cracked Gas Lamp", 4_200, 15_200, {kind: "subagent", stageId: "check", actorTag: "Plotter", resolvedModel: "gemini-2.5-flash"}),
        graphStep("f/ledger", "Thread · Dockyard Logbook", 4_200, 13_600, {kind: "tool", stageId: "check", actorTag: "nb-story", cacheHit: true}),
        graphStep("f/cable", "Thread · Severed Mooring", 4_200, 16_900, {kind: "subagent", stageId: "check", actorTag: "Canonist", resolvedModel: "gemini-2.5-flash"}),
        graphStep("f/verify", "Cross-Check Ch.3 Hooks", 21_300, 11_500, {kind: "model", stageId: "decide", actorTag: "Director", resolvedModel: "gemini-2.5-pro"}),
        graphStep("f/writeback", "Close 2 Foreshadow Threads", 33_000, 8_400, {kind: "tool", stageId: "report", actorTag: "nb-story"}),
    ]
    : [
        graphStep("f/parse", "扫描第十一章船坞场次", 0, 4_100, {kind: "model", stageId: "plan", actorTag: "主控", resolvedModel: "gemini-2.5-pro"}),
        graphStep("f/lamp", "伏笔线 · 裂罩旧汽灯", 4_200, 15_200, {kind: "subagent", stageId: "check", actorTag: "剧情员", resolvedModel: "gemini-2.5-flash"}),
        graphStep("f/ledger", "伏笔线 · 船坞值夜簿", 4_200, 13_600, {kind: "tool", stageId: "check", actorTag: "nb-story", cacheHit: true}),
        graphStep("f/cable", "伏笔线 · 断缆旧痕", 4_200, 16_900, {kind: "subagent", stageId: "check", actorTag: "设定员", resolvedModel: "gemini-2.5-flash"}),
        graphStep("f/verify", "对照第三章埋线记录", 21_300, 11_500, {kind: "model", stageId: "decide", actorTag: "主控", resolvedModel: "gemini-2.5-pro"}),
        graphStep("f/writeback", "标记 2 条伏笔已闭环", 33_000, 8_400, {kind: "tool", stageId: "report", actorTag: "nb-story"}),
    ];

const foreshadowGraph: WorkflowGraphSnapshot = {
    runId: "run-ch11-foreshadow",
    flow: "writing.continuity",
    status: "completed",
    activeNodeIds: [],
    nodes: foreshadowNodes,
    edges: [
        ...["lamp", "ledger", "cable"].flatMap((name) => [graphLink("f/parse", `f/${name}`, "fork"), graphLink(`f/${name}`, "f/verify", "join")]),
        graphLink("f/verify", "f/writeback"),
    ],
    updatedAt: SAMPLE_NOW,
};

const epubProofNodes: readonly WorkflowGraphNode[] = english
    ? [
        graphStep("e/collect", "Collect Vol.1 Chapters", 0, 3_200, {kind: "tool", stageId: "plan", actorTag: "nbook-export", cacheHit: true}),
        graphStep("e/clean", "Strip Author Annotations", 3_300, 6_400, {kind: "tool", stageId: "check", actorTag: "nb-markdown"}),
        graphStep("e/toc", "Build Volume TOC", 9_800, 5_100, {kind: "action", stageId: "check", actorTag: "nbook-export"}),
        graphStep("e/cover", "Typeset Cover & Colophon", null, null, {kind: "action", stageId: "decide", actorTag: "nbook-export"}),
        graphStep("e/pack", "Write EPUB 3 Archive", null, null, {kind: "tool", stageId: "report", actorTag: "nbook-export"}),
    ]
    : [
        graphStep("e/collect", "归集第一卷 13 章正文", 0, 3_200, {kind: "tool", stageId: "plan", actorTag: "导出器", cacheHit: true}),
        graphStep("e/clean", "剥离作者内联批注", 3_300, 6_400, {kind: "tool", stageId: "check", actorTag: "nb-markdown"}),
        graphStep("e/toc", "生成卷章目录锚点", 9_800, 5_100, {kind: "action", stageId: "check", actorTag: "导出器"}),
        graphStep("e/cover", "扉页与版权页排版", null, null, {kind: "action", stageId: "decide", actorTag: "导出器"}),
        graphStep("e/pack", "封装 EPUB 3 校样包", null, null, {kind: "tool", stageId: "report", actorTag: "导出器"}),
    ];

const epubProofGraph: WorkflowGraphSnapshot = {
    runId: "run-epub-proof",
    flow: "writing.continuity",
    status: "cancelled",
    activeNodeIds: [],
    nodes: epubProofNodes,
    edges: [
        graphLink("e/collect", "e/clean"),
        graphLink("e/clean", "e/toc"),
        graphLink("e/toc", "e/cover"),
        graphLink("e/cover", "e/pack"),
    ],
    updatedAt: SAMPLE_NOW,
};

function shortWorkflowTabTitle(runId: string, fallback: string): string {
    if (runId === WAITING_RUN_ID) return english ? "Ch.12 Audit" : "十二章体检";
    if (runId === "run-name-audit") return english ? "Name Audit" : "全书称谓";
    if (runId === "run-ch11-foreshadow") return english ? "Ch.11 Foreshadow" : "十一章伏笔";
    if (runId === "run-epub-proof") return english ? "EPUB Proof" : "导出校样";
    return fallback;
}

function graphTemplateFor(runId: string, state: FlowRunState): WorkflowGraphSnapshot {
    if (runId === "run-name-audit") return nameAuditGraph;
    if (runId === "run-ch11-foreshadow") return foreshadowGraph;
    if (runId === "run-epub-proof") return epubProofGraph;
    if (state === "completed") {
        return {...continuityGraph, status: "completed", activeNodeIds: [], nodes: continuityCompletedNodes};
    }
    return continuityGraph;
}

function defaultNodeFor(runId: string): string {
    if (runId === "run-name-audit") return "n/vol3";
    if (runId === "run-ch11-foreshadow") return "f/verify";
    if (runId === "run-epub-proof") return "e/toc";
    return "t/gate";
}

function describeDemoRun(run: FlowRunSummary): WorkflowRunRowMeta | null {
    if (run.run === WAITING_RUN_ID) {
        return {
            scope: english ? "Ch.12 · Old Watch in the Tide" : "第十二章 · 潮声里的旧怀表",
            step: run.state === "waiting"
                ? (english ? "Waiting · Confirm 11:40 hands" : "待裁定 · 确认 11:40 暗线留白")
                : (english ? "8 / 8 · Revision notes saved" : "8 / 8 步 · 修订批注已生成"),
        };
    }
    if (run.run === "run-name-audit") {
        return {
            scope: english ? "Vol.1–3 · 13 chapters" : "第一至三卷 · 13 章",
            step: english ? "8 / 13 · Auditing Vol.3 titles" : "8 / 13 步 · 核对第三卷称谓",
            progress: 0.62,
        };
    }
    if (run.run === "run-ch11-foreshadow") {
        return {
            scope: english ? "Ch.11 · Lanterns in the Drydock" : "第十一章 · 干船坞的旧汽灯",
            step: english ? "6 / 6 · 2 threads closed" : "6 / 6 步 · 2 条伏笔已闭环",
        };
    }
    if (run.run === "run-epub-proof") {
        return {
            scope: english ? "Vol.1 · Fog Harbor" : "第一卷 · 雾港旧事",
            step: english ? "3 / 5 · Paused at cover layout" : "3 / 5 步 · 已暂停于扉页排版",
        };
    }
    return null;
}

const workflowRuns = shallowRef<readonly FlowRunSummary[]>([
    makeSummary(WAITING_RUN_ID, english ? "Ch.12 Continuity Check" : "第十二章连续性体检", "waiting", 96_000, 96_000),
    makeSummary("run-name-audit", english ? "Bookwide Name Audit" : "全书人物称谓校对", "running", 24_000, 24_000),
    makeSummary("run-ch11-foreshadow", english ? "Ch.11 Foreshadow Check" : "第十一章伏笔回收核查", "completed", 26 * MINUTE, 2 * MINUTE),
    makeSummary("run-epub-proof", english ? "Export EPUB Proof" : "导出 EPUB 校样", "paused", 52 * MINUTE, 3 * MINUTE),
]);

const handleSyncs = new Set<() => void>();

function updateRunState(run: string, state: FlowRunState): void {
    workflowRuns.value = workflowRuns.value.map((item) => (item.run === run ? {...item, state, ask: state === "waiting" ? item.ask : null, endedAt: state === "running" ? null : item.createdAt + RUN_MS} : item));
    for (const sync of handleSyncs) sync();
}

function resolveWaitingGate(decision: "keep" | "approve"): void {
    updateRunState(WAITING_RUN_ID, "completed");
    sink("workflow-gate-decision", {run: WAITING_RUN_ID, decision});
}

function trackWorkflowRun(run: string): WorkflowRunHandle {
    const found = workflowRuns.value.find((item) => item.run === run) ?? null;
    const own = shallowRef(found);
    const graphRef = shallowRef(found === null ? null : shiftedGraph(graphTemplateFor(run, found.state), run, found.createdAt));
    const sync = (): void => {
        const latest = workflowRuns.value.find((item) => item.run === run) ?? null;
        own.value = latest;
        graphRef.value = latest === null ? null : shiftedGraph(graphTemplateFor(run, latest.state), run, latest.createdAt);
    };
    handleSyncs.add(sync);
    return {
        project: SAMPLE_PROJECT,
        run,
        state: shallowRef(found === null ? "missing" : "ready"),
        summary: own,
        graph: graphRef,
        live: shallowRef(new Map()),
        stopping: shallowRef(false),
        detail: async (nodeId) => {
            const currentGraph = graphRef.value ?? continuityGraph;
            const node = currentGraph.nodes.find((item) => item.nodeId === nodeId);
            if (node === undefined) return {ok: false, code: "unknown-node", detail: nodeId};
            if (run === WAITING_RUN_ID && nodeId === continuityDetail.node.nodeId) {
                return {ok: true, value: {...continuityDetail, node}};
            }
            return {
                ok: true,
                value: {
                    runId: run,
                    node,
                    usage: node.kind === "model" || node.kind === "subagent"
                        ? {inputTokens: 8_420, outputTokens: 1_360, cachedTokens: node.cacheHit === true ? 3_200 : 0, costUsd: 0.0042, costComplete: true}
                        : undefined,
                    outputPreview: node.ioPreview ?? (english
                        ? `Completed ${node.label} with zero schema conflicts.`
                        : `已完成「${node.label}」，核对结果与当前卷章设定一致。`),
                },
            };
        },
        input: async () => ({ok: true, value: {}}),
        text: async (snapshotId) => ({ok: false, code: "unknown-snapshot", detail: snapshotId}),
        select: async (snapshotId) => ({ok: false, code: "unknown-snapshot", detail: snapshotId}),
        stop: async () => {
            updateRunState(run, "paused");
        },
        resume: async () => {
            updateRunState(run, "running");
        },
        retry: () => sink("workflow-retry", {run}),
        release: () => {
            handleSyncs.delete(sync);
        },
    };
}

const CompareProseDock = defineComponent({
    name: "CompareProseDock",
    setup() {
        return () => h(
            "button",
            {
                type: "button",
                class: "ide-wf-prose-btn nb-ui-focus-ring-offset",
                "data-ide-compare-prose": "",
                onClick: () => {
                    switchToEditorTab("chapter");
                    sink("compare-prose");
                },
            },
            [
                h("span", {class: "i-lucide-book-open ide-wf-prose-btn__icon", "aria-hidden": "true"}),
                h("span", {class: "ide-wf-prose-btn__label"}, english ? "Compare Manuscript" : "对照正文"),
            ],
        );
    },
});

const ContinuityGateActions = defineComponent({
    name: "ContinuityGateActions",
    props: {
        handle: {type: Object, required: true},
        node: {type: Object, default: null},
    },
    setup(componentProps) {
        return () => {
            const currentSummary = (componentProps.handle as WorkflowRunHandle).summary.value;
            const currentNode = componentProps.node as WorkflowGraphNode | null;
            if (currentSummary?.state !== "waiting" || currentNode?.kind !== "human_gate") return null;
            return [
                h(
                    Button,
                    {size: "xs", variant: "secondary", "data-ide-gate-keep": "", onClick: () => resolveWaitingGate("keep")},
                    () => (english ? "Keep Phrasing" : "保留原句"),
                ),
                h(
                    Button,
                    {size: "xs", variant: "primary", "data-ide-gate-approve": "", onClick: () => resolveWaitingGate("approve")},
                    () => (english ? "Approve & Annotate" : "批准并生成批注"),
                ),
            ];
        };
    },
});

const workflowSession = createRunsUiSession({
    store: {runs: workflowRuns, loaded: shallowRef(true), track: trackWorkflowRun},
    bound: true,
    describeRun: describeDemoRun,
});
workflowSession.serviceFor("writing", async (run, node) => openWorkflowRun(run, node ?? null)).contribute(["writing.continuity"], {
    dock: CompareProseDock,
    inspectorActions: ContinuityGateActions,
    stageLabels: english
        ? {plan: "Stage 1 · Scope", check: "Stage 2 · Parallel Audit", decide: "Stage 3 · Synthesis & Gate", report: "Stage 4 · Wrap-up"}
        : {plan: "阶段一 · 拆解", check: "阶段二 · 并行核查", decide: "阶段三 · 汇总与人工门", report: "阶段四 · 收尾"},
    describeRun: describeDemoRun,
});
const waitingRunHandle = trackWorkflowRun(WAITING_RUN_ID);
const foreshadowRunHandle = trackWorkflowRun("run-ch11-foreshadow");
onBeforeUnmount(() => {
    waitingRunHandle.release();
    foreshadowRunHandle.release();
});
const waitingRunSummary = computed(() => workflowRuns.value.find((item) => item.run === WAITING_RUN_ID) ?? workflowRuns.value[0]!);
const workflowViewContext = {
    id: "workflow.runs",
    generation: 1,
    visible: ref(true),
    location: ref("panel" as const),
};
const activeWorkflowRunId = ref(WAITING_RUN_ID);
const workflowPageState = reactive<WorkflowRunPageState>({selected: "t/gate"});
workflowSession.show(WAITING_RUN_ID, "t/gate");
const workflowPageContext = computed<EditorPageContext<WorkflowRunPageState>>(() => ({
    recent: [],
    arg: activeWorkflowRunId.value,
    state: workflowPageState,
}));

function runToneOf(runId: string) {
    const found = workflowRuns.value.find((item) => item.run === runId);
    return found === undefined ? "stopped" : toneOf(found.state);
}

function openWorkflowRun(runId: string, node: string | null = null): void {
    const found = workflowRuns.value.find((item) => item.run === runId);
    const fullTitle = found?.title === undefined || found.title === null ? runId : textEngine.port.t(found.title);
    const shortTitle = shortWorkflowTabTitle(runId, fullTitle);
    const tabId: `workflow:${string}` = `workflow:${runId}`;
    if (!openedWorkflowTabs.value.some((tab) => tab.id === tabId)) {
        openedWorkflowTabs.value = [...openedWorkflowTabs.value, {id: tabId, runId, shortTitle, fullTitle}];
    }
    const targetNode = node ?? (activeWorkflowRunId.value === runId && workflowPageState.selected !== null ? workflowPageState.selected : defaultNodeFor(runId));
    activeWorkflowRunId.value = runId;
    workflowPageState.selected = targetNode;
    workflowSession.show(runId, targetNode);
    activeEditorTab.value = tabId;
    sink("open-workflow-tab", {runId, node: targetNode});
}

function closeWorkflowTab(tabId: `workflow:${string}`): void {
    openedWorkflowTabs.value = openedWorkflowTabs.value.filter((tab) => tab.id !== tabId);
    if (activeEditorTab.value === tabId) switchToEditorTab("chapter");
}

// ─── 右栏真实 Bot 顶头（单视图 46px / 多视图第二层 34px）与对话状态 ──────

type BotId = "lyra" | "mori" | "qiao";
type BotFace = "chat" | "delegates" | "memory";

interface BotProfile {
    readonly id: BotId;
    readonly name: string;
    readonly role: string;
    readonly initial: string;
    readonly avatar: string | null;
    readonly waiting: number;
}

const BOTS: ReadonlyArray<BotProfile> = english
    ? [
        {id: "lyra", name: "Lumi", role: "Chief Story Partner · Ch.12 Active", initial: "L", avatar: AVATAR, waiting: 0},
        {id: "mori", name: "Mori", role: "Canon & Timeline Auditor", initial: "M", avatar: null, waiting: 1},
        {id: "qiao", name: "Qiao", role: "Prose Rhythm Polisher", initial: "Q", avatar: null, waiting: 0},
    ]
    : [
        {id: "lyra", name: "星璃", role: "主笔搭子 · 第十二章跟进中", initial: "星", avatar: AVATAR, waiting: 0},
        {id: "mori", name: "墨离", role: "设定与时间线校对", initial: "墨", avatar: null, waiting: 1},
        {id: "qiao", name: "阿樵", role: "对白与文风润色", initial: "樵", avatar: null, waiting: 0},
    ];

const FACES: ReadonlyArray<{readonly id: BotFace; readonly label: string; readonly icon: string; readonly count?: number}> = english
    ? [
        {id: "chat", label: "Chat", icon: "i-lucide-message-square"},
        {id: "delegates", label: "Tasks", icon: "i-lucide-clipboard-list", count: 1},
        {id: "memory", label: "Memory", icon: "i-lucide-folder-heart"},
    ]
    : [
        {id: "chat", label: "聊天", icon: "i-lucide-message-square"},
        {id: "delegates", label: "委托单", icon: "i-lucide-clipboard-list", count: 1},
        {id: "memory", label: "记忆", icon: "i-lucide-folder-heart"},
    ];

const activeBotId = ref<BotId>("lyra");
const activeFace = ref<BotFace>("chat");
const rosterOpen = ref(false);
const chatHeadSlots = shallowRef<PanelHeadSlots | null>(null);
const chatDraft = ref("");
const activeBot = computed(() => BOTS.find((bot) => bot.id === activeBotId.value) ?? BOTS[0]!);
const auxWidth = computed(() => {
    const auxLeaf = Object.keys(presented.value).find((id) => id.startsWith("section:nbook.agent") || id.startsWith("section:canon.now") || id.startsWith("section:acme") || id.startsWith("section:external"));
    return auxLeaf === undefined ? 364 : (presented.value[auxLeaf]?.width ?? 364);
});
const compactFaceTabs = computed(() => auxWidth.value < 450);

const auxiliaryLabels = {
    group: message("shell.auxiliaryHeader.label"),
    more: message("shell.auxiliaryHeader.more"),
    moreWaiting: message("shell.auxiliaryHeader.moreWaiting"),
    menu: message("shell.auxiliaryHeader.menu"),
    search: message("shell.auxiliaryHeader.search"),
    clear: message("shell.auxiliaryHeader.clear"),
    builtin: message("shell.auxiliaryHeader.builtin"),
    plugins: message("shell.auxiliaryHeader.plugins"),
    empty: message("shell.auxiliaryHeader.empty"),
    pin: message("shell.auxiliaryHeader.pin"),
    unpin: message("shell.auxiliaryHeader.unpin"),
    moreCurrent: (name: string) => message("shell.auxiliaryHeader.moreCurrent", {name}),
    waiting: (name: string, count: number) => message("shell.auxiliaryHeader.waiting", {name, count}),
    rowMenu: (name: string) => message("shell.auxiliaryHeader.rowMenu", {name}),
};

const auxiliaryHeaderEntries = computed<AuxiliaryHeaderEntry[]>(() => regionEntries(doc.value, "auxiliarybar", CATALOG).map((entry) => {
    const viewId = entry.views[0] ?? entry.id;
    const meta = VIEW_BY_ID.get(viewId);
    const label = viewTitle(viewId);
    return {
        id: entry.id,
        label,
        icon: meta?.icon ?? entry.label.icon,
        tooltip: label,
        viewId,
        current: entry.current,
        pressed: entry.current && auxiliaryVisible.value,
        role: meta?.role ?? "tool",
        detail: (english ? meta?.detailEn : meta?.detailZh) ?? null,
        waiting: meta?.waiting ?? 0,
        external: meta?.external === true,
        pinned: pinnedIds.value.includes(entry.id),
    };
}));

function togglePinEntry(id: string, on: boolean): void {
    pinnedIds.value = on ? [...pinnedIds.value, id] : pinnedIds.value.filter((item) => item !== id);
    sink("aux-pin", {id, on});
}

// ─── 左侧活动栏与底部入口条条目 ───────────────────────────────────────────

const activityEntries = computed<ToolStripEntry[]>(() => regionEntries(doc.value, "sidebar", CATALOG).map((entry) => {
    const viewId = entry.views[0] ?? null;
    const label = viewId === null ? entry.id : viewTitle(viewId);
    return {
        id: entry.id,
        label,
        icon: entry.label.icon,
        tooltip: label,
        viewId,
        current: entry.current,
        pressed: entry.current && sidebarVisible.value,
    };
}));

const ACTIVITY_ITEMS: ReadonlyArray<ToolStripItem> = [
    {id: "settings", title: english ? "Settings" : "设置", icon: "i-lucide-settings", interactive: true, pressed: false, disabledReason: null},
];

const panelStripEntries = computed<RegionStripEntry[]>(() => {
    const wfBadge = runsFace(workflowRuns.value).stripBadge ?? null;
    return regionEntries(doc.value, "panel", CATALOG).map((entry) => {
        const viewId = entry.views[0] ?? null;
        const label = viewId === null ? entry.id : viewTitle(viewId);
        if (viewId === "workflow.runs") {
            const waiting = workflowRuns.value.filter((item) => item.state === "waiting").length;
            return {
                id: entry.id,
                label,
                icon: entry.label.icon,
                tooltip: label,
                viewId,
                current: entry.current,
                pressed: entry.current && panelVisible.value,
                count: waiting > 0 ? waiting : null,
                badgeText: wfBadge === null ? null : textEngine.port.t(wfBadge.text),
                badgeTone: wfBadge?.tone,
            };
        }
        if (viewId === "tasks.background") {
            return {
                id: entry.id,
                label,
                icon: entry.label.icon,
                tooltip: label,
                viewId,
                current: entry.current,
                pressed: entry.current && panelVisible.value,
                badgeText: english ? "1 running" : "1 运行中",
                badgeTone: "info",
            };
        }
        return {
            id: entry.id,
            label,
            icon: entry.label.icon,
            tooltip: label,
            viewId,
            current: entry.current,
            pressed: entry.current && panelVisible.value,
            count: viewId === "workbench.notifications" ? 2 : null,
        };
    });
});

// ─── 工具面板头属性与事件 ─────────────────────────────────────────────────

function viewIdOfPanel(panelId: string): string | null {
    const first = doc.value.panels[panelId]?.tabs[0];
    return first?.kind === "view" ? first.viewId : null;
}

function panelHeadTabs(panelId: string): PanelHeadTab[] {
    return (doc.value.panels[panelId]?.tabs ?? []).map((tab) => {
        if (tab.kind !== "view") return {id: tabKey(tab), label: tabKey(tab), icon: "i-lucide-square"};
        const meta = VIEW_BY_ID.get(tab.viewId);
        const label = tab.viewId === CHAT_VIEW_ID ? activeBot.value.name : viewTitle(tab.viewId);
        return {id: tabKey(tab), label, icon: meta?.icon ?? "i-lucide-square"};
    });
}

function panelViewHead(panelId: string): PanelViewHead | null {
    if (viewIdOfPanel(panelId) !== CHAT_VIEW_ID) return null;
    return {key: `chat:${activeBotId.value}`, popup: {expanded: rosterOpen.value}, align: "start"};
}

function panelFrameActions(panelId: string): PanelFrameAction[] {
    const inAux = viewIdOfPanel(panelId) !== null && VIEW_BY_ID.get(viewIdOfPanel(panelId)!)?.location === "auxiliarybar";
    return [
        ...(inAux ? [{id: "float", label: english ? "Float Window" : "独立浮窗", icon: "i-lucide-picture-in-picture-2", disabled: false}] : []),
        {id: "maximize", label: english ? "Maximize" : "最大化", icon: "i-lucide-maximize-2", disabled: false, pressed: maximized.value === panelId},
    ];
}

function onPanelHeadActivate(panelId: string): void {
    if (viewIdOfPanel(panelId) === CHAT_VIEW_ID) {
        rosterOpen.value = !rosterOpen.value;
    }
}

function onPanelFrameAction(panelId: string, actionId: string): void {
    if (actionId === "maximize") {
        maximized.value = maximized.value === panelId ? null : panelId;
    }
    sink("panel-frame-action", {panelId, actionId});
}

// ─── 底部状态栏外部额度数据（真实 Codex 42% + 双家弹层） ─────────────────

const externalQuota = computed<StatusBarExternalQuota>(() => ({
    primary: {
        runtime: "codex",
        iconId: "openai-codex",
        name: "Codex",
        usedPercent: 42,
        tone: "normal",
        valueLabel: "42%",
        title: english ? "Codex · 42% used" : "Codex · 已用 42%",
    },
    providers: [
        {
            runtime: "codex",
            iconId: "openai-codex",
            name: "Codex",
            enabled: true,
            loggedIn: true,
            plan: "ChatGPT Plus",
            state: "ready",
            stateNote: null,
            groups: [{
                name: null,
                windows: [
                    {label: english ? "5h" : "5 小时", usedPercent: 42, resetText: english ? "Resets in 2h 30m" : "2 小时 30 分后重置"},
                    {label: english ? "Weekly" : "每周", usedPercent: 76, resetText: english ? "Resets in 3d 4h" : "3 天 4 小时后重置"},
                ],
            }],
        },
        {
            runtime: "antigravity",
            iconId: "google-antigravity",
            name: "Antigravity",
            enabled: true,
            loggedIn: true,
            plan: "Google AI Ultra",
            state: "ready",
            stateNote: null,
            groups: [{
                name: "Gemini Models",
                windows: [
                    {label: english ? "5h" : "5 小时", usedPercent: 28, resetText: english ? "Resets in 2h 10m" : "2 小时 10 分后重置"},
                    {label: english ? "Weekly" : "每周", usedPercent: 64, resetText: english ? "Resets in 4d 1h" : "4 天 1 小时后重置"},
                ],
            }],
        },
    ],
    loading: false,
    updatedLabel: english ? "Updated 14:30" : "14:30 更新",
}));

// ─── 《星瑕》章节目录、正文稿纸与本章剧情拍纲真实样本 ─────────────────────

const CHAPTERS = computed(() => (english
    ? [
        {id: "ch10", code: "Ch.10", title: "Fog Over the Ferry Pier", words: "3,180"},
        {id: "ch11", code: "Ch.11", title: "Lanterns in the Drydock", words: "2,940"},
        {id: "ch12", code: "Ch.12", title: "Old Watch in the Tide", words: "3,420", active: true},
        {id: "ch13", code: "Ch.13", title: "Sunken Lighthouse Signal", words: "1,120"},
    ]
    : [
        {id: "ch10", code: "第十章", title: "渡口起雾时", words: "3,180"},
        {id: "ch11", code: "第十一章", title: "干船坞的旧汽灯", words: "2,940"},
        {id: "ch12", code: "第十二章", title: "潮声里的旧怀表", words: "3,420", active: true},
        {id: "ch13", code: "第十三章", title: "沉船灯塔的回声", words: "1,120"},
    ]));

const CHAPTER_BEATS = computed(() => (english
    ? [
        {step: "01", title: "Pier fog thickens; Lin Shen tests the ferryman", status: "Drafted", detail: "Keep Lin Shen unaware of the stopped 11:40 hands; he only notices the salt-cracked crystal."},
        {step: "02", title: "Old watch ticks twice inside Shen Yao's coat", status: "Writing", detail: "Subtle acoustic cue bridges the silence before the steam whistle cuts across the harbor."},
        {step: "03", title: "Salt-rusted brass key left on the mooring bollard", status: "Foreshadow", detail: "Callback to Ch.4 archive room; triggers the continuity audit gate."},
        {step: "04", title: "Ferry departs without answering the third question", status: "Planned", detail: "Leaves the timeline discrepancy open for Ch.13 lighthouse confrontation."},
    ]
    : [
        {step: "01", title: "雾锁旧栈桥，林深试探摆渡人", status: "已写", detail: "守住知情边界：林深此刻只记得表蒙裂纹，并不知指针停在十一时四十分。"},
        {step: "02", title: "暗袋里的旧怀表突然走动两秒", status: "推进中", detail: "用两声极轻的游丝咔嗒承接港湾沉默，随后被远处汽笛切断。"},
        {step: "03", title: "系缆桩上留着一枚盐锈铜钥", status: "伏笔", detail: "回收第四章档案室伏笔，与连续性体检里的“等待裁定”节点对应。"},
        {step: "04", title: "摆渡人未答第三问便解缆离岸", status: "待写", detail: "把时间线缺口留到第十三章沉船灯塔正面摊牌。"},
    ]));

const activeChatMessages = computed(() => (english
    ? {
        user: "Check whether Lin Shen already knows the pocket watch stopped at 11:40 in Ch.12.",
        reply: "Checked the knowledge ledger: in Ch.9 at the pier, Lin Shen only saw the cracked crystal. Only Shen Yao knows the hands froze at 11:40 — your current phrasing stays clean.",
    }
    : {
        user: "帮我核对第十二章：林深此刻知不知道旧怀表停在十一时四十分？",
        reply: "核对过知情账本了：林深在第九章码头只见过表蒙裂纹，指针停在 11:40 目前只有沈遥知情。你这一段的试探分寸刚刚好，没有透底。",
    }));

const auxNarrow = computed(() => auxWidth.value < AUXILIARY_HEADER_NARROW_PX);
const openWorkflowTabObj = computed(() => openedWorkflowTabs.value.find((tab) => tab.id === activeEditorTab.value) ?? null);
</script>

<template>
    <div
        ref="rootEl"
        class="ide-showcase"
        data-lab-subject
        data-ide-right-ia
        :data-ide-right-tier="hasAuxStrip ? 'two-tier' : 'single'"
        :data-ide-chapter-split-open="chapterSplitOpen && isChapterTabActive ? 'true' : 'false'"
        :data-ide-editor-tab-active="activeEditorTab"
    >
        <!-- 1. 顶部真实 WorkbenchTitleBar 风格顶栏（44px，零 SegmentedControl，含一键迁入/重置右栏演示按钮） -->
        <header class="ide-titlebar" data-ide-titlebar>
            <div class="ide-titlebar__start">
                <span class="ide-titlebar__brand">
                    <NeuroBookLockup class="ide-titlebar__lockup" />
                </span>
                <button type="button" class="ide-titlebar__project nb-ui-focus-ring" @click="switchToEditorTab('chapter')">
                    <span class="i-lucide-book-open size-3.5 shrink-0 text-(--shell-chrome-text-muted,var(--text-muted))" aria-hidden="true" />
                    <span class="truncate font-medium">{{ english ? "Starflaw" : "星瑕" }}</span>
                    <span class="i-lucide-chevron-down size-3 shrink-0 text-(--shell-chrome-text-muted,var(--text-muted))" aria-hidden="true" />
                </button>
                <span class="ide-titlebar__divider" aria-hidden="true" />
                <nav class="ide-titlebar__menus" :aria-label="english ? 'Application menu' : '应用菜单'">
                    <button v-for="item in topMenus" :key="item" type="button" class="ide-titlebar__menu-btn nb-ui-focus-ring">{{ item }}</button>
                </nav>
            </div>

            <div class="ide-titlebar__center">
                <button type="button" class="ide-titlebar__search nb-ui-focus-ring" @click="sink('search')">
                    <span class="i-lucide-search size-3.5 shrink-0" aria-hidden="true" />
                    <span class="truncate">{{ english ? "Search commands, chapters, or canon…" : "搜索命令、章节或设定…" }}</span>
                    <kbd class="ide-titlebar__kbd">Ctrl+Shift+P</kbd>
                </button>
            </div>

            <div class="ide-titlebar__end">
                <button
                    type="button"
                    class="ide-titlebar__demo-btn nb-ui-focus-ring"
                    :class="{'is-multi': multiRightActive}"
                    data-demo-migrate-views
                    @click="toggleMigratedRightViews"
                >
                    <span :class="[multiRightActive ? 'i-lucide-rotate-ccw' : 'i-lucide-panel-right-open', 'size-3.5 shrink-0']" aria-hidden="true" />
                    <span>{{ multiRightActive ? (english ? "Reset Single View" : "重置单视图") : (english ? "Simulate Docked Views" : "模拟迁入视图") }}</span>
                </button>

                <span class="ide-titlebar__divider" aria-hidden="true" />

                <div class="ide-titlebar__layout-group">
                    <IconButton
                        size="sm"
                        icon-class="i-lucide-panel-left"
                        :aria-label="english ? 'Toggle Left Sidebar' : '切换左侧栏'"
                        :title="english ? 'Toggle Left Sidebar' : '切换左侧栏'"
                        :aria-pressed="sidebarVisible"
                        data-ide-toggle-part="sidebar"
                        @click="toggleRegion('sidebar')"
                    />
                    <IconButton
                        size="sm"
                        icon-class="i-lucide-panel-bottom"
                        :aria-label="english ? 'Toggle Bottom Panel' : '切换底部面板'"
                        :title="english ? 'Toggle Bottom Panel' : '切换底部面板'"
                        :aria-pressed="panelVisible"
                        data-ide-toggle-part="panel"
                        @click="toggleRegion('panel')"
                    />
                    <IconButton
                        size="sm"
                        icon-class="i-lucide-panel-right"
                        :aria-label="english ? 'Toggle Right Sidebar' : '切换右侧栏'"
                        :title="english ? 'Toggle Right Sidebar' : '切换右侧栏'"
                        :aria-pressed="auxiliaryVisible"
                        data-ide-toggle-part="auxiliarybar"
                        @click="toggleRegion('auxiliarybar')"
                    />
                </div>

                <span class="ide-titlebar__divider" aria-hidden="true" />

                <ViewSwitch
                    v-model="workbenchMode"
                    size="xs"
                    :options="modeOptions"
                    :aria-label="english ? 'Workbench mode' : '工作台模式'"
                    data-ide-mode-switch
                />
            </div>
        </header>

        <!-- 2. 真实 WorkbenchSurface 5 区工作台主体 -->
        <div class="ide-surface-stage">
            <WorkbenchSurface
                ref="surface"
                class="ide-surface"
                :doc="doc"
                :projection="projection"
                :maximized="maximized"
                :title-only-panels="titleOnly"
                :paper-panels="paperPanels"
                context-key="lab:ide-right-ia"
                @extent="(next) => (extent = next)"
                @card-spacing="(spacing) => (cardSpacing = spacing)"
                @presented="(sizes) => (presented = sizes)"
                @preview="(sizes) => (preview = sizes)"
                @gesture-commit="onGestureCommit"
                @focus-panel="(panel) => (focusedPanel = panel)"
            >
                <template #activitybar="{joined}">
                    <WorkbenchToolStrip
                        :label="english ? 'Activity Bar' : '活动栏'"
                        :more-label="auxiliaryLabels.more"
                        :joined="joined"
                        :entries="activityEntries"
                        :items="ACTIVITY_ITEMS"
                        @select="(id) => selectRegionEntry('sidebar', id)"
                        @run-item="(id) => sink('activity-item', {id})"
                    />
                </template>

                <template #statusbar>
                    <WorkbenchStatusBar
                        :project="english ? 'Starflaw' : '星瑕'"
                        :panel-hidden="!panelVisible"
                        :unread-notifications="2"
                        :external-quota="externalQuota"
                        :popover-boundary="rootEl"
                        @toggle-panel="toggleRegion('panel')"
                        @open-notifications="selectRegionEntry('panel', implicitContainerOf('workbench.notifications'))"
                        @refresh-external-quota="sink('refresh-quota')"
                        @open-external-quota-settings="sink('open-quota-settings')"
                    />
                </template>

                <template #empty-region>
                    <div class="ide-empty-region">{{ english ? "Drag views here" : "把视图拖到这里" }}</div>
                </template>

                <!-- 面板头：中央编辑区标签带 + 真实 TitleActions（含「本章剧情」对称按钮） vs 工具面板头 -->
                <template #head="{panelId, idPrefix}">
                    <div v-if="doc.panels[panelId]?.role === 'editor'" class="ide-editor-head" data-ide-editor-head>
                        <div class="ide-editor-tabs" role="tablist" :aria-label="english ? 'Open tabs' : '打开的标签页'">
                            <button
                                type="button"
                                role="tab"
                                class="ide-editor-tab nb-ui-focus-ring-inset"
                                :class="{'is-active': activeEditorTab === 'chapter'}"
                                :aria-selected="activeEditorTab === 'chapter'"
                                data-ide-editor-tab="chapter"
                                @click="switchToEditorTab('chapter')"
                            >
                                <span class="i-lucide-file-text size-3.5 shrink-0 text-(--accent-main)" aria-hidden="true" />
                                <span class="truncate">{{ english ? "Ch.12 · Old Watch in the Tide" : "第十二章 · 潮声里的旧怀表" }}</span>
                            </button>

                            <button
                                type="button"
                                role="tab"
                                class="ide-editor-tab nb-ui-focus-ring-inset"
                                :class="{'is-active': activeEditorTab === 'welcome'}"
                                :aria-selected="activeEditorTab === 'welcome'"
                                data-ide-editor-tab="welcome"
                                @click="switchToEditorTab('welcome')"
                            >
                                <span class="i-lucide-compass size-3.5 shrink-0 text-(--text-muted)" aria-hidden="true" />
                                <span class="truncate">{{ english ? "Welcome" : "欢迎页" }}</span>
                            </button>

                            <div
                                v-for="wfTab in openedWorkflowTabs"
                                :key="wfTab.id"
                                class="ide-editor-tab ide-editor-tab--closable"
                                :class="{'is-active': activeEditorTab === wfTab.id}"
                                :data-ide-editor-tab="wfTab.id"
                            >
                                <button
                                    type="button"
                                    role="tab"
                                    class="ide-editor-tab__main nb-ui-focus-ring-inset"
                                    :aria-selected="activeEditorTab === wfTab.id"
                                    :title="wfTab.fullTitle"
                                    @click="openWorkflowRun(wfTab.runId, null)"
                                >
                                    <span class="ide-editor-tab__dot" :data-tone="runToneOf(wfTab.runId)" aria-hidden="true" />
                                    <span class="truncate">{{ wfTab.shortTitle }}</span>
                                </button>
                                <button
                                    type="button"
                                    class="ide-editor-tab__close nb-ui-focus-ring-inset"
                                    :aria-label="english ? `Close ${wfTab.fullTitle}` : `关闭 ${wfTab.fullTitle}`"
                                    @click.stop="closeWorkflowTab(wfTab.id)"
                                >
                                    <span class="i-lucide-x size-3" aria-hidden="true" />
                                </button>
                            </div>
                        </div>

                        <div class="ide-editor-head__actions">
                            <TitleActions
                                :model="editorTitleActions"
                                :identity="`ide:${activeEditorTab}:${chapterSplitOpen ? 'split' : 'single'}`"
                                :more-label="auxiliaryLabels.more"
                                @run="runEditorTitleAction"
                            />
                        </div>
                    </div>

                    <WorkbenchPanelHead
                        v-else
                        :panel-id="panelId"
                        :label="viewIdOfPanel(panelId) === null ? panelId : viewTitle(viewIdOfPanel(panelId)!)"
                        :tabs="panelHeadTabs(panelId)"
                        :active="doc.panels[panelId]?.active ?? null"
                        :more-label="auxiliaryLabels.more"
                        :id-prefix="idPrefix"
                        :title-only="titleOnly.has(panelId)"
                        :view-head="panelViewHead(panelId)"
                        :frame-actions="panelFrameActions(panelId)"
                        @activate="onPanelHeadActivate(panelId)"
                        @action="(actionId: string) => onPanelFrameAction(panelId, actionId)"
                        @head-slots="(slots: PanelHeadSlots | null) => { if (viewIdOfPanel(panelId) === CHAT_VIEW_ID) chatHeadSlots = slots; }"
                    />
                </template>

                <!-- 入口条：右栏≥2容器自动浮现真实 WorkbenchAuxiliaryHeader，底部面板渲染真实 WorkbenchRegionStrip -->
                <template #strip="{region, merged, idPrefix}">
                    <WorkbenchAuxiliaryHeader
                        v-if="region === 'auxiliarybar'"
                        :entries="auxiliaryHeaderEntries"
                        :labels="auxiliaryLabels"
                        @select="(id: string) => selectRegionEntry('auxiliarybar', id)"
                        @pin="togglePinEntry"
                        @context-menu="(id: string, point: object) => sink('aux-context-menu', {id, ...point})"
                    />
                    <WorkbenchRegionStrip
                        v-else
                        :region="region"
                        :label="english ? 'Bottom panel views' : '底部面板的视图容器'"
                        :more-label="auxiliaryLabels.more"
                        :entries="panelStripEntries"
                        :head-min-width="merged === null ? 0 : 120"
                        @select="(id: string) => selectRegionEntry(region, id)"
                    >
                        <WorkbenchPanelHead
                            v-if="merged !== null"
                            :key="merged"
                            :panel-id="merged"
                            :label="viewIdOfPanel(merged) === null ? merged : viewTitle(viewIdOfPanel(merged)!)"
                            :tabs="panelHeadTabs(merged)"
                            :active="doc.panels[merged]?.active ?? null"
                            :more-label="auxiliaryLabels.more"
                            :id-prefix="idPrefix"
                            :title-only="titleOnly.has(merged)"
                            :title-in-entry="true"
                            :frame-actions="panelFrameActions(merged)"
                            @action="(actionId: string) => onPanelFrameAction(merged, actionId)"
                        />
                    </WorkbenchRegionStrip>
                </template>

                <!-- 真实业务内容层 -->
                <template #content="{contentKey, panelId}">
                    <!-- 1. 中央编辑区内容 -->
                    <div v-if="doc.panels[panelId]?.role === 'editor'" class="ide-editor-body">
                        <!-- 1a. 活态工作流 DAG 标签页 -->
                        <div v-if="openWorkflowTabObj !== null" class="ide-editor-workflow" data-ide-workflow-stage>
                            <WorkflowRunPage :context="workflowPageContext" :session="workflowSession" />
                        </div>

                        <!-- 1b. 欢迎页（展示无章节时「本章剧情」按钮自动禁用） -->
                        <div v-else-if="activeEditorTab === 'welcome'" class="ide-welcome" data-ide-welcome-page>
                            <div class="ide-welcome__card">
                                <div class="ide-welcome__eyebrow">{{ english ? "WORKBENCH OVERVIEW" : "写作工作台" }}</div>
                                <h2 class="ide-welcome__title">{{ english ? "Starflaw · Volume I" : "《星瑕》 · 第一卷 雾港旧事" }}</h2>
                                <p class="ide-welcome__desc">
                                    {{ english ? "On a non-chapter tab, the 'This Chapter' split toggle in the title bar disables automatically with a tooltip explaining why." : "当前不在章节正文页签，编辑器标题栏的「本章剧情」按钮已自动灰置禁用，悬停会说明原因。" }}
                                </p>
                                <div class="ide-welcome__actions">
                                    <Button size="sm" @click="switchToEditorTab('chapter')">
                                        {{ english ? "Resume Ch.12 · Old Watch in the Tide" : "继续撰写第十二章 · 潮声里的旧怀表" }}
                                    </Button>
                                    <Button variant="secondary" size="sm" @click="openWorkflowRun(WAITING_RUN_ID, 't/gate')">
                                        {{ english ? "Inspect Ch.12 Continuity DAG" : "查看第十二章连续性体检图" }}
                                    </Button>
                                </div>
                            </div>
                        </div>

                        <!-- 1c. 第十二章正文稿纸 + 可对称开合的右侧「本章剧情」分屏 -->
                        <div v-else class="ide-prose-split" :class="{'is-split': chapterSplitOpen}">
                            <article class="ide-prose-sheet" data-ide-prose-sheet>
                                <div class="ide-prose-sheet__inner">
                                    <div class="ide-prose-sheet__meta">
                                        <span>{{ english ? "VOLUME I · FOG HARBOR" : "第一卷 · 雾港旧事" }}</span>
                                        <span class="tabular-nums">{{ english ? "3,420 words" : "3,420 字" }}</span>
                                    </div>
                                    <h1 class="ide-prose-sheet__h1">{{ english ? "Chapter 12 · Old Watch in the Tide" : "第十二章 · 潮声里的旧怀表" }}</h1>
                                    <p class="ide-prose-sheet__p">
                                        {{ english
                                            ? "Low tide left salt rime along the iron chains of Pier Seven. Lin Shen paused beneath the shuttered oil lamp, listening to the timber pilings groan each time the harbor swell rolled back toward the channel."
                                            : "退潮后的七号码头，铁链上挂着一层泛白的盐霜。林深停在熄了火的油灯棚下，听见木桩在暗涌回退时发出一声沉闷的吱呀。远处雾墙里浮起一盏昏黄的船灯，像谁隔着毛玻璃递过来的一枚旧铜钱。" }}
                                    </p>
                                    <p class="ide-prose-sheet__p">
                                        {{ english
                                            ? "\"You still carry the watch from the drydock,\" Lin Shen said without turning. He remembered the hairline fracture across its crystal from the rain-soaked pier three nights ago, though he had never seen where the hands came to rest."
                                            : "“船坞那块怀表，你一直带在身上。”林深没有回头。他记得三天前雨夜码头上表蒙斜贯的一道细纹，却始终不知道表盖里的指针究竟停在了哪一刻。" }}
                                    </p>
                                    <p class="ide-prose-sheet__p ide-prose-sheet__quote">
                                        {{ english
                                            ? "Inside Shen Yao's wool coat, the rusted balance wheel stirred for two crisp ticks — then fell silent as a distant steam whistle sheared across the estuary."
                                            : "沈遥大衣暗袋里，停了整整三年的游丝忽然极轻地走动了两声——咔、嗒——随即被港湾深处拉响的汽笛彻底吞没。" }}
                                    </p>
                                    <p class="ide-prose-sheet__p">
                                        {{ english
                                            ? "The ferryman coiled the wet hemp rope around the mooring bollard. Beside the iron cleat lay a brass key crusted with green salt verdigris, catching the pale lantern glow just long enough for both of them to notice."
                                            : "摆渡人把浸满海水的麻绳绕上系缆桩，转身解开缆扣。桩耳边静静搁着一枚生了盐锈的铜钥，借着船灯掠过的一瞬微光，照出与档案室暗格如出一辙的齿痕。" }}
                                    </p>
                                </div>
                            </article>

                            <aside v-if="chapterSplitOpen" class="ide-chapter-split" data-ide-chapter-split>
                                <div class="ide-chapter-split__head">
                                    <div class="flex min-w-0 items-center gap-1.5">
                                        <span class="i-lucide-scroll-text size-3.5 shrink-0 text-(--accent-main)" aria-hidden="true" />
                                        <span class="truncate text-[12.5px] font-semibold text-(--text-main)">{{ english ? "This Chapter · Beats" : "本章剧情 · 拍纲" }}</span>
                                    </div>
                                    <div class="flex items-center gap-1">
                                        <span class="rounded-full bg-(--bg-subtle) px-2 py-0.5 text-[11px] tabular-nums text-(--text-secondary)">{{ english ? "4 beats" : "4 拍" }}</span>
                                        <IconButton
                                            size="xs"
                                            icon-class="i-lucide-x"
                                            :aria-label="english ? 'Close This Chapter split' : '关闭本章剧情分屏'"
                                            :title="english ? 'Close This Chapter split' : '关闭本章剧情分屏'"
                                            @click="chapterSplitOpen = false"
                                        />
                                    </div>
                                </div>
                                <div class="ide-chapter-split__list">
                                    <div v-for="beat in CHAPTER_BEATS" :key="beat.step" class="ide-beat-card">
                                        <div class="ide-beat-card__top">
                                            <span class="ide-beat-card__step">{{ beat.step }}</span>
                                            <span class="ide-beat-card__title">{{ beat.title }}</span>
                                            <span class="ide-beat-card__tag">{{ beat.status }}</span>
                                        </div>
                                        <p class="ide-beat-card__detail">{{ beat.detail }}</p>
                                    </div>
                                </div>
                            </aside>
                        </div>
                    </div>

                    <!-- 2. 左侧章节目录 / 设定 / 搜索 -->
                    <div v-else-if="contentKey === 'view:files.binder'" class="ide-sidebar-body">
                        <div class="ide-tree-group">{{ english ? "Volume I · Fog Harbor" : "第一卷 · 雾港旧事" }}</div>
                        <ul class="ide-tree-list" role="list">
                            <li v-for="ch in CHAPTERS" :key="ch.id">
                                <button
                                    type="button"
                                    class="ide-tree-row nb-ui-focus-ring-inset"
                                    :class="{'is-selected': ch.active && activeEditorTab === 'chapter'}"
                                    @click="switchToEditorTab('chapter')"
                                >
                                    <span class="i-lucide-file-text size-3.5 shrink-0 text-(--text-muted)" aria-hidden="true" />
                                    <span class="ide-tree-row__text">
                                        <span class="ide-tree-row__code">{{ ch.code }}</span>
                                        <span class="truncate">{{ ch.title }}</span>
                                    </span>
                                    <span class="ide-tree-row__words">{{ ch.words }}</span>
                                </button>
                            </li>
                        </ul>
                        <div class="ide-tree-group ide-tree-group--spaced">{{ english ? "Volume II · Watchtower" : "第二卷 · 守灯人" }}</div>
                        <div class="ide-tree-muted">{{ english ? "3 outlined chapters" : "已立纲 3 章" }}</div>
                    </div>

                    <div v-else-if="contentKey === 'view:canon.entries'" class="ide-sidebar-body">
                        <div class="ide-tree-group">{{ english ? "Active in Ch.12" : "第十二章在场条目" }}</div>
                        <div class="ide-mini-cards">
                            <div class="ide-mini-card">
                                <div class="ide-mini-card__title">{{ english ? "Lin Shen" : "林深" }}</div>
                                <div class="ide-mini-card__sub">{{ english ? "Knows: cracked watch glass only" : "知情：仅见过表蒙裂纹" }}</div>
                            </div>
                            <div class="ide-mini-card">
                                <div class="ide-mini-card__title">{{ english ? "Shen Yao" : "沈遥" }}</div>
                                <div class="ide-mini-card__sub">{{ english ? "Knows: watch froze at 11:40" : "知情：怀表停于 11:40" }}</div>
                            </div>
                            <div class="ide-mini-card">
                                <div class="ide-mini-card__title">{{ english ? "Salt-rusted Brass Key" : "盐锈铜钥" }}</div>
                                <div class="ide-mini-card__sub">{{ english ? "Foreshadow · Ch.4 Archive" : "伏笔 · 呼应第四章档案室" }}</div>
                            </div>
                        </div>
                    </div>

                    <div v-else-if="contentKey === 'view:search.book'" class="ide-sidebar-body">
                        <div class="ide-tree-group">{{ english ? "Search Manuscript" : "全书检索" }}</div>
                        <div class="ide-mini-card">
                            <div class="ide-mini-card__title">{{ english ? "“pocket watch” · 6 hits" : "「旧怀表」 · 命中 6 处" }}</div>
                            <div class="ide-mini-card__sub">{{ english ? "Ch.4, Ch.9, Ch.12" : "分布于第四章、第九章、第十二章" }}</div>
                        </div>
                    </div>

                    <!-- 3. 底部运行态中心：真实 WorkflowRunsView / 后台任务 / 通知 -->
                    <div v-else-if="contentKey === 'view:workflow.runs'" class="ide-panel-body">
                        <WorkflowRunsView
                            :context="workflowViewContext"
                            :session="workflowSession"
                            @open-run="(runId: string) => openWorkflowRun(runId, null)"
                        />
                    </div>

                    <div v-else-if="contentKey === 'view:tasks.background'" class="ide-panel-list">
                        <div class="ide-panel-row">
                            <span class="i-lucide-loader-circle ide-panel-spin size-3.5 shrink-0 text-(--status-info)" aria-hidden="true" />
                            <span class="truncate font-medium text-(--text-main)">{{ english ? "Canon knowledge graph incremental index (Ch.1–Ch.13)" : "设定与知情图谱增量索引（第一至十三章）" }}</span>
                            <span class="text-(--status-info) tabular-nums">{{ english ? "Indexing Ch.12…" : "正在扫描第十二章…" }}</span>
                            <span class="text-(--text-muted) tabular-nums">12s</span>
                        </div>
                        <div class="ide-panel-row">
                            <span class="i-lucide-check-circle-2 size-3.5 shrink-0 text-(--status-success)" aria-hidden="true" />
                            <span class="truncate text-(--text-main)">{{ english ? "Local workspace snapshot saved to SQLite" : "本地工作区快照已落盘" }}</span>
                            <span class="text-(--text-secondary)">{{ english ? "Completed" : "已完成" }}</span>
                            <span class="text-(--text-muted) tabular-nums">14:25</span>
                        </div>
                    </div>

                    <div v-else-if="contentKey === 'view:workbench.notifications'" class="ide-panel-list">
                        <div class="ide-panel-row">
                            <span class="i-lucide-alert-circle size-3.5 shrink-0 text-(--status-warning)" aria-hidden="true" />
                            <span class="truncate font-medium text-(--text-main)">{{ english ? "Ch.12 Continuity Check is waiting for your decision" : "「第十二章连续性体检」有一项裁定等你处理" }}</span>
                            <button type="button" class="ide-link-btn ide-link-btn--warn nb-ui-focus-ring" @click="openWorkflowRun(WAITING_RUN_ID, 't/gate')">
                                <span>{{ english ? "Decide" : "去裁定" }}</span>
                                <span class="i-lucide-arrow-up-right size-3" aria-hidden="true" />
                            </button>
                        </div>
                        <div class="ide-panel-row">
                            <span class="i-lucide-info size-3.5 shrink-0 text-(--accent-main)" aria-hidden="true" />
                            <span class="truncate text-(--text-main)">{{ english ? "Mori finished auditing Ch.11 character titles" : "墨离已完成第十一章人物称谓校对" }}</span>
                            <span class="text-(--text-muted) tabular-nums">14:12</span>
                        </div>
                    </div>

                    <!-- 4. 右栏对话视图：星璃消息流 + 真实 2 行纸墨书签笺 WorkflowCompactCard + 完整输入框 -->
                    <IdeClassicChat v-else-if="classicChat && contentKey === `view:${CHAT_VIEW_ID}`" :slots="chatHeadSlots" :avatar="AVATAR" :variant="classicVariant" />
                    <div v-else-if="contentKey === `view:${CHAT_VIEW_ID}`" class="ide-chat-body" data-ide-chat-body>
                        <div class="ide-chat-stream">
                            <div class="ide-chat-reply">
                                <p class="ide-chat-reply__text">
                                    {{ english
                                        ? "Ch.11 foreshadow threads (cracked gas lamp & dockyard logbook) are both verified and closed."
                                        : "第十一章船坞场次的两处埋线（裂罩旧汽灯、值夜簿）已核对闭环。" }}
                                </p>
                                <WorkflowCompactCard
                                    :title="english ? 'Ch.11 Foreshadow Check' : '第十一章伏笔回收核查'"
                                    tone="completed"
                                    :status-text="english ? '2 threads closed' : '2 条伏笔已闭环'"
                                    :graph="foreshadowRunHandle.graph.value"
                                    :duration-ms="120_000"
                                    :openable="true"
                                    :active="openWorkflowTabObj?.runId === 'run-ch11-foreshadow'"
                                    @open="(node: string | null) => openWorkflowRun('run-ch11-foreshadow', node)"
                                />
                            </div>

                            <div class="ide-chat-bubble ide-chat-bubble--user">
                                {{ activeChatMessages.user }}
                            </div>

                            <div class="ide-chat-reply">
                                <p class="ide-chat-reply__text">{{ activeChatMessages.reply }}</p>
                                <!-- 真实 2 行纸墨书签笺，点击直达中央主画布 WorkflowRunPage -->
                                <div data-workflow-compact-card>
                                    <WorkflowCompactCard
                                        :title="english ? 'Ch.12 Continuity Check' : '第十二章连续性体检'"
                                        :tone="toneOf(waitingRunSummary.state)"
                                        :status-text="waitingRunSummary.state === 'waiting' ? (english ? 'Waiting for decision' : '人工门待裁定') : textEngine.port.t(stateText(waitingRunSummary.state))"
                                        :graph="waitingRunHandle.graph.value"
                                        :duration-ms="96_000"
                                        :openable="true"
                                        :active="openWorkflowTabObj?.runId === WAITING_RUN_ID"
                                        @open="(node: string | null) => openWorkflowRun(WAITING_RUN_ID, node)"
                                    />
                                </div>
                            </div>
                        </div>

                        <div class="ide-composer" data-ide-composer>
                            <textarea
                                v-model="chatDraft"
                                rows="2"
                                class="ide-composer__input"
                                :placeholder="english ? `Message ${activeBot.name}, use @ to cite chapters or canon…` : `给${activeBot.name}发消息，@ 引用章节或设定…`"
                            />
                            <div class="ide-composer__bar">
                                <div class="ide-composer__meta">
                                    <span class="ide-composer__chip">
                                        <span class="i-lucide-at-sign size-3" aria-hidden="true" />
                                        <span>{{ english ? "Ch.12" : "第十二章" }}</span>
                                    </span>
                                    <span class="ide-composer__chip">
                                        <span class="i-lucide-sparkles size-3" aria-hidden="true" />
                                        <span>Gemini 2.5 Pro</span>
                                    </span>
                                </div>
                                <IconButton
                                    size="xs"
                                    icon-class="i-lucide-arrow-up"
                                    :aria-label="english ? 'Send message' : '发送消息'"
                                    :title="english ? 'Send message' : '发送消息'"
                                    @click="sink('send-chat', {bot: activeBotId, draft: chatDraft})"
                                />
                            </div>
                        </div>
                    </div>

                    <!-- 5. 迁入右栏的工具视图内容 -->
                    <div v-else-if="contentKey === 'view:canon.now'" class="ide-aux-tool-body">
                        <div class="ide-aux-tool-title">{{ english ? "Now in Ch.12 · 3 Active Entities" : "此刻与设定 · 第十二章在场 3 项" }}</div>
                        <div class="ide-mini-cards">
                            <div class="ide-mini-card">
                                <div class="ide-mini-card__title">{{ english ? "Lin Shen · Knowledge Boundary" : "林深 · 知情边界" }}</div>
                                <div class="ide-mini-card__sub">{{ english ? "Aware of cracked glass only; unaware of 11:40 hands." : "已知表蒙裂纹；尚不知指针停于 11:40。" }}</div>
                            </div>
                            <div class="ide-mini-card">
                                <div class="ide-mini-card__title">{{ english ? "Pier Seven · Weather & Tide" : "七号码头 · 潮汐与天色" }}</div>
                                <div class="ide-mini-card__sub">{{ english ? "Low tide, salt frost on mooring chains, heavy harbor fog." : "退潮盐霜、浓雾压港，与第十一章雨夜衔接。" }}</div>
                            </div>
                        </div>
                    </div>

                    <div v-else-if="contentKey === 'view:acme.stats'" class="ide-aux-tool-body">
                        <div class="ide-aux-tool-title">{{ english ? "Word Stats (acme.stats)" : "字数统计（扩展插件 acme.stats）" }}</div>
                        <div class="ide-stats-grid">
                            <div class="ide-stat-tile">
                                <span class="ide-stat-tile__label">{{ english ? "Today" : "今日净增" }}</span>
                                <span class="ide-stat-tile__val">+1,840</span>
                            </div>
                            <div class="ide-stat-tile">
                                <span class="ide-stat-tile__label">{{ english ? "Ch.12" : "本章字数" }}</span>
                                <span class="ide-stat-tile__val">3,420</span>
                            </div>
                            <div class="ide-stat-tile">
                                <span class="ide-stat-tile__label">{{ english ? "Volume I" : "第一卷累计" }}</span>
                                <span class="ide-stat-tile__val">42,680</span>
                            </div>
                        </div>
                    </div>

                    <div v-else class="ide-aux-tool-body">
                        <div class="ide-aux-tool-title">{{ english ? "External Agents · 1 Waiting" : "外部 Agent · 1 项待确认" }}</div>
                        <div class="ide-mini-card">
                            <div class="ide-mini-card__title">Codex · {{ english ? "Style Consistency Review" : "文风一致性巡检" }}</div>
                            <div class="ide-mini-card__sub">{{ english ? "5h window 42% used · Ready to apply 2 dialogue trims." : "5 小时额度已用 42% · 有 2 处对白精简待确认。" }}</div>
                        </div>
                    </div>
                </template>
            </WorkbenchSurface>

            <!-- 右栏对话视图接管标题区的真实槽位（单视图 46px / 多视图第二层 34px，绝不混入第一层） -->
            <template v-if="chatHeadSlots !== null && !classicChat">
                <Teleport :to="chatHeadSlots.title">
                    <span class="ide-bot-avatar">
                        <img v-if="activeBot.avatar !== null" :src="activeBot.avatar" alt="" class="ide-bot-avatar__img" />
                        <span v-else class="ide-bot-avatar__fallback">{{ activeBot.initial }}</span>
                    </span>
                    <span class="ide-bot-name">{{ activeBot.name }}</span>
                    <span class="ide-bot-chevron i-lucide-chevron-down" :class="{'is-open': rosterOpen}" aria-hidden="true" />
                </Teleport>
                <Teleport v-if="chatHeadSlots.afterTitle !== undefined" :to="chatHeadSlots.afterTitle">
                    <div role="radiogroup" class="ide-face-switch" :class="{'is-compact': compactFaceTabs || auxNarrow}" :aria-label="english ? 'Bot sections' : 'Bot 分区'">
                        <button
                            v-for="item in FACES"
                            :key="item.id"
                            type="button"
                            role="radio"
                            class="ide-face-switch__tab nb-ui-focus-ring"
                            :class="{'is-active': activeFace === item.id}"
                            :aria-checked="activeFace === item.id"
                            :aria-label="item.label"
                            :title="item.label"
                            @click="activeFace = item.id"
                        >
                            <span :class="[item.icon, 'ide-face-switch__icon']" aria-hidden="true" />
                            <span v-if="!compactFaceTabs && !auxNarrow" class="ide-face-switch__label" :data-label="item.label">{{ item.label }}</span>
                            <span v-if="item.count !== undefined && item.count > 0" class="ide-face-switch__count">{{ item.count }}</span>
                        </button>
                    </div>
                </Teleport>
                <Teleport :to="chatHeadSlots.end">
                    <IconButton
                        size="xs"
                        icon-class="i-lucide-plus"
                        :title="english ? 'New Conversation' : '新开一场对话'"
                        :aria-label="english ? 'New Conversation' : '新开一场对话'"
                        @click="sink('new-chat')"
                    />
                </Teleport>
                <Popover
                    :open="rosterOpen"
                    :anchor="chatHeadSlots.handle"
                    side="bottom"
                    align="start"
                    :side-offset="6"
                    :label="english ? 'Bots & Companions' : '切换对话搭子'"
                    content-class="w-[264px] p-1.5"
                    @update:open="(next: boolean) => (rosterOpen = next)"
                >
                    <div class="grid gap-1" data-ide-roster-popover>
                        <div class="px-2 pt-1 pb-0.5 text-[11px] font-medium text-(--text-muted)">
                            {{ english ? "Bots & Companions" : "切换对话搭子" }}
                        </div>
                        <button
                            v-for="bot in BOTS"
                            :key="bot.id"
                            type="button"
                            class="ide-roster-row nb-ui-focus-ring"
                            :class="{'is-selected': bot.id === activeBotId}"
                            @click="activeBotId = bot.id; rosterOpen = false"
                        >
                            <span class="ide-bot-avatar">
                                <img v-if="bot.avatar !== null" :src="bot.avatar" alt="" class="ide-bot-avatar__img" />
                                <span v-else class="ide-bot-avatar__fallback">{{ bot.initial }}</span>
                            </span>
                            <span class="grid min-w-0 flex-1 text-left">
                                <span class="flex items-center gap-1.5">
                                    <span class="truncate text-[12.5px] font-semibold text-(--text-main)">{{ bot.name }}</span>
                                    <span v-if="bot.waiting > 0" class="ide-bot-waiting">{{ bot.waiting }}</span>
                                </span>
                                <span class="truncate text-[11px] text-(--text-muted)">{{ bot.role }}</span>
                            </span>
                            <span v-if="bot.id === activeBotId" class="i-lucide-check size-3.5 shrink-0 text-(--accent-main)" aria-hidden="true" />
                        </button>
                    </div>
                </Popover>
            </template>
        </div>
    </div>
</template>

<style scoped>
.ide-showcase {
    display: flex;
    flex-direction: column;
    width: 100%;
    /* 在 Lab 独立页与 nbdev 嵌入页均铺满整画布，避免外层裁切或矮塌 */
    height: min(calc(100dvh - 32px), 900px);
    min-height: 700px;
    overflow: hidden;
    border-radius: var(--radius-panel);
    background: var(--shell-ground, var(--bg-subtle));
    box-shadow: 0 0 0 1px var(--divider);
    color: var(--text-main);
    font-family: var(--font-ui);
}

/* ─── 顶部 44px WorkbenchTitleBar 风格顶栏 ─── */
.ide-titlebar {
    display: grid;
    flex: none;
    grid-template-columns: minmax(0, 1fr) minmax(160px, 310px) minmax(max-content, 1fr);
    align-items: center;
    gap: var(--space-2);
    height: 44px;
    padding-inline: 10px;
    background: var(--shell-chrome-surface, var(--bg-panel));
    border-bottom: var(--border-w) solid var(--shell-chrome-line, var(--divider));
    color: var(--shell-chrome-text, var(--text-main));
    font-size: var(--text-sm);
    user-select: none;
}

.ide-titlebar__start,
.ide-titlebar__end {
    display: flex;
    align-items: center;
    gap: var(--space-1);
    min-width: 0;
}

.ide-titlebar__end {
    justify-content: flex-end;
}

.ide-titlebar__center {
    display: flex;
    justify-content: center;
    min-width: 0;
}

.ide-titlebar__brand {
    display: inline-flex;
    flex: none;
    align-items: center;
    padding-inline: 4px 6px;
}

.ide-titlebar__lockup {
    height: 16px;
}

.ide-titlebar__project {
    display: inline-flex;
    flex: 0 1 auto;
    align-items: center;
    gap: 5px;
    min-width: 0;
    height: 28px;
    padding-inline: 7px;
    border: 0;
    border-radius: var(--radius-button-sm);
    background: transparent;
    color: inherit;
    font: inherit;
    font-size: var(--text-sm);
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.ide-titlebar__project:hover {
    background: var(--workbench-wash-hover);
}

.ide-titlebar__divider {
    flex: none;
    width: var(--border-w);
    height: 15px;
    margin-inline: 2px;
    background: var(--border-strong);
    opacity: 0.55;
}

.ide-titlebar__menus {
    display: flex;
    align-items: center;
    gap: 1px;
    min-width: 0;
    overflow: hidden;
}

.ide-titlebar__menu-btn {
    flex: none;
    height: 26px;
    padding-inline: 7px;
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--shell-chrome-text-muted, var(--text-secondary));
    font: inherit;
    font-size: var(--text-xs);
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.ide-titlebar__menu-btn:hover {
    background: var(--workbench-wash-hover);
    color: var(--text-main);
}

.ide-titlebar__search {
    display: inline-flex;
    align-items: center;
    gap: var(--space-2);
    width: 100%;
    min-width: 0;
    height: 28px;
    padding-inline: 10px;
    border: 0;
    border-radius: var(--radius-control);
    background: var(--workbench-wash-hover);
    color: var(--shell-chrome-text-muted, var(--text-secondary));
    font: inherit;
    font-size: var(--text-xs);
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.ide-titlebar__search:hover {
    background: var(--workbench-wash-selected);
    color: var(--text-main);
}

.ide-titlebar__kbd {
    flex: none;
    margin-inline-start: auto;
    padding: 1px 5px;
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--panel-surface) 75%, transparent);
    color: var(--text-muted);
    font-family: var(--font-mono);
    font-size: 10.5px;
    line-height: 1.4;
}

.ide-titlebar__demo-btn {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 5px;
    height: 26px;
    padding-inline: 9px;
    border: var(--border-w) solid color-mix(in srgb, var(--accent-main) 28%, var(--divider));
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--accent-bg) 65%, var(--panel-surface));
    color: var(--accent-text);
    font: inherit;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    white-space: nowrap;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), border-color var(--motion-fast) var(--ease-layout);
}

.ide-titlebar__demo-btn:hover {
    background: var(--accent-bg);
}

.ide-titlebar__demo-btn.is-multi {
    border-color: var(--divider);
    background: var(--surface-elevated, var(--panel-surface));
    color: var(--text-main);
}

.ide-titlebar__layout-group {
    display: inline-flex;
    align-items: center;
    gap: 2px;
}

/* ─── 主表面舞台 ─── */
.ide-surface-stage {
    position: relative;
    flex: 1 1 auto;
    min-width: 0;
    min-height: 0;
}

.ide-surface {
    width: 100%;
    height: 100%;
}

.ide-empty-region {
    display: flex;
    align-items: center;
    justify-content: center;
    width: 100%;
    height: 100%;
    color: var(--text-secondary);
    font-size: var(--text-sm);
}

/* ─── 编辑器页签头（36px 暖纸轻头 + 短名去重浮纸标签） + 真实 TitleActions ─── */
.ide-editor-head {
    position: relative;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: var(--space-2);
    width: 100%;
    height: 36px;
    min-width: 0;
    padding-inline: 8px 10px;
    background: var(--shell-tool-surface, var(--bg-sidebar));
    user-select: none;
}

.ide-editor-head::after {
    position: absolute;
    right: 12px;
    bottom: 0;
    left: 12px;
    height: var(--border-w);
    background: color-mix(in srgb, var(--divider) 72%, transparent);
    content: "";
    pointer-events: none;
}

.ide-editor-tabs {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    gap: 4px;
    min-width: 0;
    overflow: hidden;
}

.ide-editor-tab {
    display: inline-flex;
    flex: 0 1 auto;
    align-items: center;
    gap: 6px;
    min-width: 0;
    max-width: 240px;
    height: 26px;
    padding-inline: 9px;
    border: var(--border-w) solid transparent;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-muted);
    font: inherit;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    white-space: nowrap;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout), border-color var(--motion-fast) var(--ease-layout), box-shadow var(--motion-fast) var(--ease-layout);
}

.ide-editor-tab:hover {
    background: var(--workbench-wash-hover);
    color: var(--text-main);
}

.ide-editor-tab.is-active {
    border-color: color-mix(in srgb, var(--text-main) 10%, transparent);
    background: var(--surface-elevated, var(--panel-surface));
    color: var(--text-main);
    font-weight: var(--weight-strong);
    box-shadow: 0 1px 2.5px color-mix(in srgb, var(--shadow-color) 7%, transparent);
}

.ide-editor-tab__dot {
    flex: none;
    width: 6px;
    height: 6px;
    border-radius: var(--radius-pill);
    background: var(--text-muted);
}

.ide-editor-tab__dot[data-tone="waiting"] {
    background: var(--status-warning);
}

.ide-editor-tab__dot[data-tone="running"] {
    background: var(--status-info);
}

.ide-editor-tab__dot[data-tone="completed"] {
    background: var(--status-success);
}

.ide-editor-tab__dot[data-tone="failed"] {
    background: var(--status-danger);
}

.ide-editor-tab--closable {
    padding-inline: 0 4px;
    gap: 2px;
}

.ide-editor-tab__main {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
    height: 100%;
    padding-inline: 10px 4px;
    border: 0;
    background: transparent;
    color: inherit;
    font: inherit;
    cursor: pointer;
}

.ide-editor-tab__close {
    display: inline-flex;
    flex: none;
    align-items: center;
    justify-content: center;
    width: 18px;
    height: 18px;
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-muted);
    cursor: pointer;
}

.ide-editor-tab__close:hover {
    background: var(--bg-hover);
    color: var(--text-main);
}

.ide-editor-head__actions {
    display: flex;
    flex: none;
    align-items: center;
}

/* ─── 中央正文稿纸与向右对称分屏「本章剧情」 ─── */
.ide-editor-body {
    display: flex;
    width: 100%;
    height: 100%;
    min-width: 0;
    min-height: 0;
    background: var(--panel-surface);
}

.ide-editor-workflow {
    display: flex;
    flex: 1 1 auto;
    min-width: 0;
    min-height: 0;
}

.ide-welcome {
    display: grid;
    flex: 1 1 auto;
    place-items: center;
    padding: var(--space-4);
    background: var(--panel-surface);
}

.ide-welcome__card {
    display: grid;
    gap: 12px;
    width: min(100%, 460px);
    padding: 24px;
    border-radius: var(--radius-panel);
    background: var(--bg-subtle);
    box-shadow: 0 0 0 1px var(--divider);
}

.ide-welcome__eyebrow {
    color: var(--text-muted);
    font-size: 11px;
    font-weight: var(--weight-medium);
    letter-spacing: 0.06em;
}

.ide-welcome__title {
    margin: 0;
    color: var(--text-main);
    font-size: 18px;
    font-weight: var(--weight-strong);
}

.ide-welcome__desc {
    margin: 0;
    color: var(--text-secondary);
    font-size: var(--text-sm);
    line-height: 1.6;
}

.ide-welcome__actions {
    display: flex;
    flex-wrap: wrap;
    gap: 8px;
    padding-top: 4px;
}

.ide-prose-split {
    display: flex;
    flex: 1 1 auto;
    min-width: 0;
    min-height: 0;
}

.ide-prose-sheet {
    flex: 1 1 62%;
    min-width: 0;
    height: 100%;
    overflow-y: auto;
    padding: 26px 34px 36px;
    background: var(--panel-surface);
}

.ide-prose-split.is-split .ide-prose-sheet {
    padding: 22px 24px 32px;
}

.ide-prose-sheet__inner {
    width: min(100%, 620px);
    margin-inline: auto;
}

.ide-prose-sheet__meta {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 10px;
    color: var(--text-muted);
    font-size: 11.5px;
    letter-spacing: 0.04em;
}

.ide-prose-sheet__h1 {
    margin: 0 0 18px;
    color: var(--text-main);
    font-family: var(--font-prose, var(--font-ui));
    font-size: 20px;
    font-weight: var(--weight-strong);
    line-height: 1.4;
}

.ide-prose-sheet__p {
    margin: 0 0 14px;
    color: var(--text-main);
    font-family: var(--font-prose, var(--font-ui));
    font-size: 15px;
    line-height: 1.85;
    text-indent: 2em;
}

.ide-prose-sheet__quote {
    padding: 10px 14px;
    border-radius: var(--radius-control);
    background: color-mix(in srgb, var(--bg-subtle) 78%, transparent);
    color: var(--text-secondary);
    font-family: var(--font-emphasis, var(--font-prose, var(--font-ui)));
    text-indent: 0;
}

.ide-chapter-split {
    display: flex;
    flex: 0 0 38%;
    flex-direction: column;
    min-width: 248px;
    max-width: 332px;
    height: 100%;
    border-inline-start: var(--border-w) solid var(--divider);
    background: color-mix(in srgb, var(--bg-subtle) 42%, var(--panel-surface));
}

.ide-chapter-split__head {
    display: flex;
    flex: none;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    height: 38px;
    padding-inline: 12px 8px;
    border-bottom: var(--border-w) solid color-mix(in srgb, var(--divider) 72%, transparent);
}

.ide-chapter-split__list {
    display: grid;
    flex: 1 1 auto;
    align-content: start;
    gap: 8px;
    overflow-y: auto;
    padding: 10px 12px 14px;
}

.ide-beat-card {
    display: grid;
    gap: 5px;
    padding: 9px 11px;
    border-radius: var(--radius-control);
    background: var(--panel-surface);
    box-shadow: 0 0 0 1px color-mix(in srgb, var(--divider) 85%, transparent);
}

.ide-beat-card__top {
    display: flex;
    align-items: flex-start;
    gap: 6px;
    min-width: 0;
}

.ide-beat-card__step {
    flex: none;
    margin-top: 2px;
    color: var(--accent-text);
    font-family: var(--font-mono);
    font-size: 10.5px;
    font-weight: var(--weight-strong);
}

.ide-beat-card__title {
    min-width: 0;
    flex: 1 1 auto;
    color: var(--text-main);
    font-size: 12.5px;
    font-weight: var(--weight-medium);
    line-height: 1.35;
}

.ide-beat-card__tag {
    flex: none;
    padding: 1px 6px;
    border-radius: var(--radius-pill);
    background: var(--bg-subtle);
    color: var(--text-secondary);
    font-size: 10.5px;
}

.ide-beat-card__detail {
    margin: 0;
    color: var(--text-secondary);
    font-size: 11.5px;
    line-height: 1.5;
}

/* ─── 左侧章节目录与工具列表 ─── */
.ide-sidebar-body {
    display: flex;
    flex-direction: column;
    gap: 6px;
    height: 100%;
    overflow-y: auto;
    padding: 8px 10px 12px;
}

.ide-tree-group {
    padding: 2px 6px;
    color: var(--text-muted);
    font-size: 11px;
    font-weight: var(--weight-medium);
}

.ide-tree-group--spaced {
    margin-top: 8px;
}

.ide-tree-list {
    display: grid;
    gap: 2px;
    margin: 0;
    padding: 0;
    list-style: none;
}

.ide-tree-row {
    display: flex;
    align-items: center;
    gap: 7px;
    width: 100%;
    min-width: 0;
    height: 30px;
    padding-inline: 8px;
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-secondary);
    font: inherit;
    font-size: 12px;
    text-align: start;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.ide-tree-row:hover {
    background: var(--bg-hover);
    color: var(--text-main);
}

.ide-tree-row.is-selected {
    background: var(--accent-bg);
    color: var(--accent-text);
    font-weight: var(--weight-medium);
}

.ide-tree-row__text {
    display: flex;
    flex: 1 1 auto;
    align-items: center;
    gap: 4px;
    min-width: 0;
}

.ide-tree-row__code {
    flex: none;
    color: var(--text-muted);
    font-size: 11px;
}

.ide-tree-row.is-selected .ide-tree-row__code {
    color: var(--accent-text);
}

.ide-tree-row__words {
    flex: none;
    color: var(--text-muted);
    font-size: 10.5px;
    font-variant-numeric: tabular-nums;
}

.ide-tree-muted {
    padding-inline: 8px;
    color: var(--text-muted);
    font-size: 11.5px;
}

/* ─── 底部运行态面板内容 ─── */
.ide-panel-body {
    width: 100%;
    height: 100%;
    min-height: 0;
}

.ide-panel-list {
    display: grid;
    align-content: start;
    gap: 2px;
    height: 100%;
    overflow-y: auto;
    padding: 6px 10px 8px;
    background: var(--panel-surface);
}

.ide-panel-row {
    display: grid;
    grid-template-columns: 18px minmax(0, 1fr) auto auto;
    align-items: center;
    gap: 10px;
    height: 36px;
    padding-inline: 10px;
    border-radius: var(--radius-button-md);
    font-size: var(--text-sm);
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.ide-panel-row:hover {
    background: var(--bg-hover);
}

@keyframes ide-panel-spin-kf {
    to {
        transform: rotate(360deg);
    }
}

.ide-panel-spin {
    animation: ide-panel-spin-kf calc(var(--motion-enter) * 3.6) linear infinite;
}

.ide-link-btn {
    display: inline-flex;
    flex: none;
    align-items: center;
    gap: 2px;
    height: 23px;
    padding-inline: 7px;
    border: 0;
    border-radius: var(--radius-tag);
    background: var(--accent-bg);
    color: var(--accent-text);
    font: inherit;
    font-size: var(--text-xs);
    font-weight: var(--weight-strong);
    cursor: pointer;
}

.ide-link-btn--warn {
    background: color-mix(in srgb, var(--status-warning) 12%, transparent);
    color: var(--status-warning);
}

.ide-surface :deep(.ide-wf-prose-btn) {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    height: 26px;
    padding-inline: 9px;
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-secondary);
    font: inherit;
    font-size: var(--text-xs);
    font-weight: var(--weight-medium);
    white-space: nowrap;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout), color var(--motion-fast) var(--ease-layout);
}

.ide-surface :deep(.ide-wf-prose-btn:hover) {
    background: var(--bg-hover);
    color: var(--text-main);
}

.ide-surface :deep(.ide-wf-prose-btn__icon) {
    width: 13px;
    height: 13px;
}

@container (max-width: 680px) {
    .ide-surface :deep(.ide-wf-prose-btn__label) {
        display: none;
    }

    .ide-surface :deep(.ide-wf-prose-btn) {
        padding-inline: 7px;
    }
}

/* ─── 右栏对话内容流与输入框 ─── */
.ide-chat-body {
    display: flex;
    flex-direction: column;
    justify-content: space-between;
    gap: 10px;
    height: 100%;
    min-height: 0;
    padding: 12px 14px 12px;
    background: var(--panel-surface);
}

.ide-chat-stream {
    display: grid;
    flex: 1 1 auto;
    align-content: start;
    gap: 12px;
    min-height: 0;
    overflow-y: auto;
}

.ide-chat-bubble--user {
    margin-inline-start: auto;
    max-width: 88%;
    padding: 8px 11px;
    border-radius: var(--radius-panel);
    background: var(--bg-subtle);
    color: var(--text-main);
    font-size: 12.5px;
    line-height: 1.55;
}

.ide-chat-reply {
    display: grid;
    gap: 9px;
}

.ide-chat-reply__text {
    margin: 0;
    color: var(--text-main);
    font-size: 12.5px;
    line-height: 1.6;
}

.ide-composer {
    display: grid;
    flex: none;
    gap: 6px;
    padding: 8px 10px;
    border-radius: var(--radius-panel);
    border: var(--border-w) solid var(--divider);
    background: var(--bg-main);
}

.ide-composer__input {
    width: 100%;
    min-height: 36px;
    resize: none;
    border: 0;
    background: transparent;
    color: var(--text-main);
    font: inherit;
    font-size: 12px;
    line-height: 1.45;
    outline: none;
}

.ide-composer__input::placeholder {
    color: var(--text-muted);
}

.ide-composer__bar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
}

.ide-composer__meta {
    display: flex;
    align-items: center;
    gap: 6px;
    min-width: 0;
}

.ide-composer__chip {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    height: 22px;
    padding-inline: 7px;
    border-radius: var(--radius-control);
    background: var(--bg-subtle);
    color: var(--text-secondary);
    font-size: 11px;
    white-space: nowrap;
}

/* ─── 迁入右栏的工具视图卡片 ─── */
.ide-aux-tool-body {
    display: grid;
    align-content: start;
    gap: 10px;
    height: 100%;
    overflow-y: auto;
    padding: 12px 14px;
}

.ide-aux-tool-title {
    color: var(--text-secondary);
    font-size: 12px;
    font-weight: var(--weight-medium);
}

.ide-mini-cards {
    display: grid;
    gap: 8px;
}

.ide-mini-card {
    display: grid;
    gap: 3px;
    padding: 9px 11px;
    border-radius: var(--radius-control);
    background: var(--bg-subtle);
}

.ide-mini-card__title {
    color: var(--text-main);
    font-size: 12px;
    font-weight: var(--weight-medium);
}

.ide-mini-card__sub {
    color: var(--text-secondary);
    font-size: 11.5px;
    line-height: 1.45;
}

.ide-stats-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 8px;
}

.ide-stat-tile {
    display: grid;
    gap: 4px;
    padding: 10px;
    border-radius: var(--radius-control);
    background: var(--bg-subtle);
}

.ide-stat-tile__label {
    color: var(--text-muted);
    font-size: 11px;
}

.ide-stat-tile__val {
    color: var(--text-main);
    font-size: 14px;
    font-weight: var(--weight-strong);
    font-variant-numeric: tabular-nums;
}

/* ─── 右栏 Bot 顶头槽位样式（与 WorkbenchAuxiliaryHeaderFixture 保持同一规范） ─── */
.ide-bot-avatar {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    justify-content: center;
    width: 22px;
    height: 22px;
    overflow: hidden;
    border-radius: var(--radius-pill);
    background: color-mix(in srgb, var(--accent-main) 14%, var(--bg-subtle));
    box-shadow: inset 0 0 0 1px color-mix(in srgb, var(--text-main) 10%, transparent);
}

.ide-bot-avatar__img {
    width: 100%;
    height: 100%;
    object-fit: cover;
}

.ide-bot-avatar__fallback {
    color: var(--text-main);
    font-size: 11px;
    font-weight: var(--weight-strong);
    line-height: 1;
}

.ide-bot-name {
    overflow: hidden;
    color: var(--text-main);
    font-size: 13px;
    font-weight: var(--weight-strong);
    line-height: 1.2;
    text-overflow: ellipsis;
    white-space: nowrap;
}

.ide-bot-waiting {
    flex-shrink: 0;
    min-width: 16px;
    height: 16px;
    padding: 0 4px;
    border-radius: var(--radius-pill);
    background: var(--status-warning-accent, var(--status-warning));
    color: var(--text-inverse);
    font-size: 10px;
    font-weight: var(--weight-strong);
    font-variant-numeric: tabular-nums;
    line-height: 16px;
    text-align: center;
}

.ide-bot-chevron {
    flex-shrink: 0;
    width: 13px;
    height: 13px;
    color: var(--text-muted);
    transition: transform var(--motion-move) var(--ease-layout);
}

.ide-bot-chevron.is-open {
    transform: rotate(180deg);
}

.ide-face-switch {
    display: inline-flex;
    flex-shrink: 0;
    align-items: center;
    gap: 3px;
}

.ide-face-switch__tab {
    position: relative;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 4px;
    height: 24px;
    padding: 0 8px;
    border: var(--border-w) solid transparent;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-secondary);
    font: inherit;
    font-size: 11.5px;
    font-weight: var(--weight-medium);
    line-height: 1;
    white-space: nowrap;
    cursor: pointer;
    transition:
        background-color var(--motion-fast) var(--ease-layout),
        border-color var(--motion-fast) var(--ease-layout),
        color var(--motion-fast) var(--ease-layout),
        box-shadow var(--motion-fast) var(--ease-layout);
}

.ide-face-switch__tab:hover {
    background: color-mix(in srgb, var(--text-main) 5%, transparent);
    color: var(--text-main);
}

.ide-face-switch__tab.is-active {
    border-color: color-mix(in srgb, var(--text-main) 11%, transparent);
    background: var(--surface-elevated, var(--panel-surface));
    color: var(--text-main);
    font-weight: var(--weight-strong);
    box-shadow: 0 1px 2px color-mix(in srgb, var(--shadow-color) 10%, transparent);
}

.ide-face-switch.is-compact {
    gap: 3px;
}

.ide-face-switch.is-compact .ide-face-switch__tab {
    width: 26px;
    height: 24px;
    padding: 0;
}

.ide-face-switch.is-compact .ide-face-switch__count {
    position: absolute;
    top: -2px;
    right: -2px;
    min-width: 13px;
    height: 13px;
    padding: 0 2.5px;
    font-size: 9px;
    line-height: 13px;
    box-shadow: 0 0 0 1.5px var(--panel-surface);
}

.ide-surface :deep([data-panel-head*="section:nbook.agent.conversation"]),
.ide-surface :deep([data-panel-head*="section:canon.now"]),
.ide-surface :deep([data-panel-head*="section:acme.stats"]),
.ide-surface :deep([data-panel-head*="section:external.agents"]) {
    position: relative;
}

.ide-surface :deep([data-panel-head*="section:nbook.agent.conversation"]::after),
.ide-surface :deep([data-panel-head*="section:canon.now"]::after),
.ide-surface :deep([data-panel-head*="section:acme.stats"]::after),
.ide-surface :deep([data-panel-head*="section:external.agents"]::after) {
    content: "";
    position: absolute;
    right: 12px;
    bottom: 0;
    left: 12px;
    height: 1px;
    background: color-mix(in srgb, var(--divider) 72%, transparent);
    pointer-events: none;
}

.ide-face-switch__icon {
    flex-shrink: 0;
    width: 13px;
    height: 13px;
}

.ide-face-switch__label {
    display: inline-grid;
    align-items: center;
    justify-items: center;
}

.ide-face-switch__label::after {
    content: attr(data-label);
    height: 0;
    overflow: hidden;
    visibility: hidden;
    font-weight: var(--weight-strong);
    pointer-events: none;
}

.ide-face-switch__count {
    flex-shrink: 0;
    min-width: 15px;
    height: 15px;
    padding: 0 3.5px;
    border-radius: var(--radius-pill);
    background: var(--status-warning-accent, var(--status-warning));
    color: var(--text-inverse);
    font-size: 9.5px;
    font-weight: var(--weight-strong);
    font-variant-numeric: tabular-nums;
    line-height: 15px;
    text-align: center;
}

.ide-roster-row {
    display: flex;
    align-items: center;
    gap: 8px;
    width: 100%;
    padding: 6px 8px;
    border: 0;
    border-radius: var(--radius-control);
    background: transparent;
    color: var(--text-main);
    font: inherit;
    cursor: pointer;
    transition: background-color var(--motion-fast) var(--ease-layout);
}

.ide-roster-row:hover {
    background: var(--bg-hover);
}

.ide-roster-row.is-selected {
    background: color-mix(in srgb, var(--accent-main) 10%, transparent);
}
</style>
