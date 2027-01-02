/**
 * “本章剧情”编辑器标题动作与命令在场景模式 / IDE 模式间的隔离合同：
 * - `nbook.plot.title.cheat` 仅在 IDE 模式出现，写作景不与顶栏按钮叠出双份、设定景标签栏不误露；
 * - 设定景（以及未打开章节的写作景）`canToggleCheat` 为假，命令绝不掉进 `OPEN_VIEW_COMMAND` 污染 IDE 右栏或踢回 IDE；
 * - 写作景 / 编排景只走 `TOGGLE_SCENE_VIEW_COMMAND`；
 * - IDE 模式走 `OPEN_PAGE_COMMAND`（`group: "side"`）与 `CLOSE_PAGE_COMMAND` 对称开合，且 `EDITOR_ACTIVE_PAGE_TYPE_KEY` 命中即视作已打开（无冷加载一帧灰置）。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {rm} from "node:fs/promises";
import {ref, shallowRef} from "vue";
import {Type} from "typebox";

import {createConsoleExporterFactory, createConsoleFallback} from "@notnotype/nb-host/web";
import type {Application} from "@notnotype/nb-runtime/application";
import {createDiagnosticsPlugin, createDiagnosticsStore} from "@notnotype/nb-runtime/diagnostics";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {createApplication} from "nbook/application";
import {canonReadsKey} from "nbook/plugins/canon/shared/contracts";
import type {CanonReads} from "nbook/plugins/canon/shared/reads";
import {COMMANDS_POINT, commandServiceKey, MenuItemRegistry} from "nbook/plugins/commands/shared/contracts";
import type {CommandService} from "nbook/plugins/commands/shared/contracts";
import {commandsPlugin} from "nbook/plugins/commands/shared/plugin";
import {CLOSE_PAGE_COMMAND, completeEditorPageDeclaration, EDITOR_ACTIVE_DOCUMENT_KEY, EDITOR_ACTIVE_PAGE_TYPE_KEY, EDITOR_PAGES_POINT, EDITOR_TITLE_POINT, EDITOR_VISIBLE_DOCUMENT_KEY, OPEN_PAGE_COMMAND, validateEditorPageContribution, validateEditorTitleItem} from "nbook/plugins/editor/shared/contracts";
import type {EditorPageDeclaration, EditorTitleItemDeclaration} from "nbook/plugins/editor/shared/contracts";
import {standaloneSettings} from "nbook/plugins/settings/testing/standalone";
import {PUBLIC_STATE_POINT, publicStateKey} from "nbook/plugins/state/shared/contracts";
import type {PublicStateService} from "nbook/plugins/state/shared/contracts";
import {statePlugin} from "nbook/plugins/state/shared/plugin";
import {CANON_SCENE_ID, HIDE_VIEW_COMMAND, OPEN_VIEW_COMMAND, SCENE_AUX_VIEW_STATE, TOGGLE_SCENE_VIEW_COMMAND, WORKBENCH_ACTIVE_SCENE_STATE, WORKBENCH_MODE_STATE, WRITING_SCENE_ID} from "nbook/plugins/workbench/shared/contracts";

import {ARRANGE_SCENE_ID} from "../shared/scenes";
import {CHAPTER_CHEAT_PAGE, CHAPTER_CHEAT_VIEW, createPlotDocumentFollow, OPEN_CHAPTER_CHEAT_COMMAND, plotBrowserPlugin, TIMELINE_PAGE, TOGGLE_CHAPTER_CHEAT_COMMAND} from "./plugin";

const silent = {error: () => undefined};
let tmp = "";
const started: Application[] = [];

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-plot", "chapter-cheat-isolation");
});

afterEach(async () => {
    for (const app of started.splice(0)) await app.stop();
});

afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

const stubReads = (): CanonReads => ({
    connection: shallowRef("online"),
    version: shallowRef(0),
    writeBlocked: shallowRef(null),
    useRead: () => shallowRef({data: undefined, error: null, loading: false, stale: false}),
    // 侧栏“剧情”分节激活时就读待定数：没有读取位置时它不发请求。
    usePosition: () => shallowRef(null),
    useExternal: () => shallowRef({data: undefined, error: null, loading: false, stale: false}),
    retry: async () => undefined,
    write: async () => ({ok: false, code: "unavailable", detail: "stub"}),
} as unknown as CanonReads);

async function startHarness() {
    const mode = ref<"ide" | "scene">("ide");
    const activeScene = ref<string>(WRITING_SCENE_ID);
    const sceneAuxView = ref<string>("");
    const activeDocument = ref<string>("");
    const visibleDocument = ref<string>("");
    const activePageType = ref<string>("");
    const executed: Array<{readonly id: string; readonly args: unknown}> = [];
    const holder: {
        commands: CommandService | null;
        state: PublicStateService | null;
        titleRegistry: MenuItemRegistry<EditorTitleItemDeclaration> | null;
        pageDeclarations: ReadonlyMap<string, EditorPageDeclaration> | null;
    } = {commands: null, state: null, titleRegistry: null, pageDeclarations: null};

    const recordCommand = (id: string) => ({
        run: (args: unknown) => {
            executed.push({id, args});
            return {ok: true as const, value: null};
        },
    });
    const viewArgs = Type.Object({viewId: Type.String()}, {additionalProperties: false});
    const pageArgs = Type.Object({id: Type.String(), group: Type.Optional(Type.String())}, {additionalProperties: false});
    const noArgs = Type.Object({}, {additionalProperties: false});
    const cmdDecl = (title: string, args: typeof viewArgs | typeof pageArgs | typeof noArgs) => ({title: {"zh-CN": title, "en-US": title}, description: title, args, effect: "write" as const});

    const workbenchStub: PluginDefinition = {
        id: "nbook.workbench",
        entries: [{
            id: "browser",
            location: "browser",
            activationEvents: ["onStartup"],
            contributions: [
                {capability: PUBLIC_STATE_POINT, id: WORKBENCH_MODE_STATE, declaration: {type: "string", unready: "ide"}},
                {capability: PUBLIC_STATE_POINT, id: WORKBENCH_ACTIVE_SCENE_STATE, declaration: {type: "string", unready: ""}},
                {capability: PUBLIC_STATE_POINT, id: SCENE_AUX_VIEW_STATE, declaration: {type: "string", unready: ""}},
                {capability: COMMANDS_POINT, id: TOGGLE_SCENE_VIEW_COMMAND, declaration: cmdDecl("Toggle Scene View", viewArgs)},
                {capability: COMMANDS_POINT, id: OPEN_VIEW_COMMAND, declaration: cmdDecl("Open View", viewArgs)},
                {capability: COMMANDS_POINT, id: HIDE_VIEW_COMMAND, declaration: cmdDecl("Hide View", viewArgs)},
            ],
            activate: () => ({
                contributions: {
                    [PUBLIC_STATE_POINT]: {
                        [WORKBENCH_MODE_STATE]: {kind: "bound", read: () => mode.value},
                        [WORKBENCH_ACTIVE_SCENE_STATE]: {kind: "bound", read: () => activeScene.value},
                        [SCENE_AUX_VIEW_STATE]: {kind: "bound", read: () => sceneAuxView.value},
                    },
                    [COMMANDS_POINT]: {
                        [TOGGLE_SCENE_VIEW_COMMAND]: recordCommand(TOGGLE_SCENE_VIEW_COMMAND),
                        [OPEN_VIEW_COMMAND]: recordCommand(OPEN_VIEW_COMMAND),
                        [HIDE_VIEW_COMMAND]: recordCommand(HIDE_VIEW_COMMAND),
                    },
                },
            }),
        }],
    };

    const editorStub: PluginDefinition = {
        id: "nbook.editor",
        contributionPoints: [
            {id: EDITOR_TITLE_POINT, implementation: "required", validate: validateEditorTitleItem},
            {id: EDITOR_PAGES_POINT, implementation: "required", complete: completeEditorPageDeclaration, validate: validateEditorPageContribution},
        ],
        entries: [{
            id: "browser",
            location: "browser",
            activationEvents: ["onStartup"],
            dependencies: [{key: commandServiceKey}, {key: publicStateKey}],
            receives: [EDITOR_TITLE_POINT, EDITOR_PAGES_POINT],
            contributions: [
                {capability: PUBLIC_STATE_POINT, id: EDITOR_ACTIVE_DOCUMENT_KEY, declaration: {type: "string", unready: ""}},
                {capability: PUBLIC_STATE_POINT, id: EDITOR_VISIBLE_DOCUMENT_KEY, declaration: {type: "string", unready: ""}},
                {capability: PUBLIC_STATE_POINT, id: EDITOR_ACTIVE_PAGE_TYPE_KEY, declaration: {type: "string", unready: ""}},
                {capability: COMMANDS_POINT, id: OPEN_PAGE_COMMAND, declaration: cmdDecl("Open Page", pageArgs)},
                {capability: COMMANDS_POINT, id: CLOSE_PAGE_COMMAND, declaration: cmdDecl("Close Page", pageArgs)},
                {capability: COMMANDS_POINT, id: "nbook.editor.focus", declaration: cmdDecl("Focus Editor", noArgs)},
            ],
            activate: (context) => {
                holder.commands = context.services.require(commandServiceKey);
                holder.state = context.services.require(publicStateKey);
                holder.titleRegistry = new MenuItemRegistry(context.declarations.list<EditorTitleItemDeclaration>(EDITOR_TITLE_POINT), context.signal);
                holder.pageDeclarations = new Map(context.declarations.list<EditorPageDeclaration>(EDITOR_PAGES_POINT).map((item) => [item.id, item.declaration]));
                return {
                    receivers: {
                        [EDITOR_TITLE_POINT]: holder.titleRegistry.receiver(),
                        [EDITOR_PAGES_POINT]: {published: () => undefined, revoke: () => undefined},
                    },
                    contributions: {
                        [PUBLIC_STATE_POINT]: {
                            [EDITOR_ACTIVE_DOCUMENT_KEY]: {kind: "bound", read: () => activeDocument.value},
                            [EDITOR_VISIBLE_DOCUMENT_KEY]: {kind: "bound", read: () => visibleDocument.value},
                            [EDITOR_ACTIVE_PAGE_TYPE_KEY]: {kind: "bound", read: () => activePageType.value},
                        },
                        [COMMANDS_POINT]: {
                            [OPEN_PAGE_COMMAND]: recordCommand(OPEN_PAGE_COMMAND),
                            [CLOSE_PAGE_COMMAND]: recordCommand(CLOSE_PAGE_COMMAND),
                            "nbook.editor.focus": recordCommand("nbook.editor.focus"),
                        },
                    },
                };
            },
        }],
    };

    const identity = {location: "browser", instanceId: "plot-cheat-isolation"};
    const store = createDiagnosticsStore({identity});
    const diagnostics = createDiagnosticsPlugin({location: "browser", store, exporter: createConsoleExporterFactory(silent), fallback: createConsoleFallback(silent)});
    const settings = standaloneSettings("browser", tmp);
    const app = createApplication(
        {identity, stopSignal: new AbortController().signal, emergency: () => undefined},
        {
            plugins: [diagnostics, statePlugin, ...settings.plugins, commandsPlugin, workbenchStub, editorStub, plotBrowserPlugin],
            capabilities: [...settings.capabilities, {id: "test.canon-reads", key: canonReadsKey, create: () => stubReads()}],
            requiredPlugins: [diagnostics.id, commandsPlugin.id, plotBrowserPlugin.id],
            gates: [],
        },
    );
    started.push(app);
    const startup = await app.startup;
    if (startup.status !== "available") throw new Error(`startup failed: ${JSON.stringify(startup)}`);

    const readBool = (key: string): boolean => {
        const entry = holder.state!.read(key);
        return entry.status === "ready" && entry.value === true;
    };
    const cheatTitleVisible = (): boolean => {
        const item = holder.titleRegistry!.items().find((entry) => entry.id === "nbook.plot.title.cheat");
        if (item === undefined) return false;
        const requires = item.declaration.when?.requires ?? [];
        return requires.every((key) => readBool(key));
    };

    return {
        mode,
        activeScene,
        sceneAuxView,
        activeDocument,
        visibleDocument,
        activePageType,
        executed,
        commands: holder.commands!,
        readBool,
        cheatTitleVisible,
        pageDeclaration: (id: string) => holder.pageDeclarations?.get(id) ?? null,
    };
}

describe("本章剧情编辑器标题动作与命令的场景隔离", () => {
    it("写作景与设定景不露出编辑器标题栏 nbook.plot.title.cheat，仅 IDE 模式显示", async () => {
        const h = await startHarness();
        expect(h.readBool("nbook.plot/inIdeMode")).toBe(true);
        expect(h.cheatTitleVisible()).toBe(true);

        h.mode.value = "scene";
        h.activeScene.value = WRITING_SCENE_ID;
        expect(h.readBool("nbook.plot/inIdeMode")).toBe(false);
        expect(h.cheatTitleVisible()).toBe(false);

        h.activeScene.value = CANON_SCENE_ID;
        expect(h.readBool("nbook.plot/inIdeMode")).toBe(false);
        expect(h.cheatTitleVisible()).toBe(false);
    });

    it("设定景 canToggleCheat 为假，执行打开/切换命令绝不落入 OPEN_VIEW_COMMAND 污染右栏或强退回 IDE", async () => {
        const h = await startHarness();
        h.mode.value = "scene";
        h.activeScene.value = CANON_SCENE_ID;
        h.activeDocument.value = "";
        expect(h.readBool("nbook.plot/canToggleCheat")).toBe(false);

        const openResult = await h.commands.execute(OPEN_CHAPTER_CHEAT_COMMAND, {});
        const toggleResult = await h.commands.execute(TOGGLE_CHAPTER_CHEAT_COMMAND, {});
        expect(openResult.ok).toBe(false);
        expect(toggleResult.ok).toBe(false);
        expect(h.executed).toEqual([]);
    });

    it("写作景与编排景仅调用 TOGGLE_SCENE_VIEW_COMMAND（绝不调 OPEN_VIEW_COMMAND），未开章时写作景禁用", async () => {
        const h = await startHarness();
        h.mode.value = "scene";
        h.activeScene.value = WRITING_SCENE_ID;
        expect(h.readBool("nbook.plot/canToggleCheat")).toBe(false);

        h.activeDocument.value = "project://manuscripts.binder/00001-雨夜.md";
        expect(h.readBool("nbook.plot/canToggleCheat")).toBe(true);
        expect((await h.commands.execute(TOGGLE_CHAPTER_CHEAT_COMMAND, {})).ok).toBe(true);
        expect(h.executed).toEqual([{id: TOGGLE_SCENE_VIEW_COMMAND, args: {viewId: CHAPTER_CHEAT_VIEW}}]);

        // 右岛已打开时再次执行 OPEN_CHAPTER_CHEAT_COMMAND 保持幂等不误关
        h.sceneAuxView.value = CHAPTER_CHEAT_VIEW;
        expect(h.readBool("nbook.plot/cheatShown")).toBe(true);
        h.executed.length = 0;
        expect((await h.commands.execute(OPEN_CHAPTER_CHEAT_COMMAND, {})).ok).toBe(true);
        expect(h.executed).toEqual([]);

        // 编排景无论是否有打开正文均可切换右岛
        h.activeDocument.value = "";
        h.sceneAuxView.value = "";
        h.activeScene.value = ARRANGE_SCENE_ID;
        expect(h.readBool("nbook.plot/canToggleCheat")).toBe(true);
        expect((await h.commands.execute(TOGGLE_CHAPTER_CHEAT_COMMAND, {})).ok).toBe(true);
        expect(h.executed).toEqual([{id: TOGGLE_SCENE_VIEW_COMMAND, args: {viewId: CHAPTER_CHEAT_VIEW}}]);
    });

    it("IDE 模式打开章节可向右分屏对称开合；活动页命中 CHAPTER_CHEAT_PAGE 即视作已打开，消除冷加载闪烁", async () => {
        const h = await startHarness();
        h.mode.value = "ide";
        expect(h.readBool("nbook.plot/canToggleCheat")).toBe(false);

        h.activeDocument.value = "project://manuscripts.binder/00002-旧信.md";
        expect(h.readBool("nbook.plot/canToggleCheat")).toBe(true);
        expect((await h.commands.execute(TOGGLE_CHAPTER_CHEAT_COMMAND, {})).ok).toBe(true);
        expect(h.executed).toEqual([{id: OPEN_PAGE_COMMAND, args: {id: CHAPTER_CHEAT_PAGE, group: "side"}}]);

        // 模拟向右分屏后新编辑组刚成为活动组、组件尚未动态挂载完毕：activeDocument 变空串，但 activePageType 已是 CHAPTER_CHEAT_PAGE
        h.activeDocument.value = "";
        h.activePageType.value = CHAPTER_CHEAT_PAGE;
        expect(h.readBool("nbook.plot/cheatShown")).toBe(true);
        expect(h.readBool("nbook.plot/canToggleCheat")).toBe(true);

        // 再点一次对称关闭分屏页并把焦点还给正文编辑器
        h.executed.length = 0;
        expect((await h.commands.execute(TOGGLE_CHAPTER_CHEAT_COMMAND, {})).ok).toBe(true);
        expect(h.executed).toEqual([
            {id: CLOSE_PAGE_COMMAND, args: {id: CHAPTER_CHEAT_PAGE}},
            {id: "nbook.editor.focus", args: {}},
        ]);
    });

    it("IDE 本章剧情页声明为可恢复伴随页（restore + companion），刷新后仍跟随并排可见正文、关掉全部正文时会话内保留最后一章", async () => {
        const h = await startHarness();
        expect(h.pageDeclaration(CHAPTER_CHEAT_PAGE)).toMatchObject({restore: true, companion: true});

        // IDE 模式刷新恢复：活动组停在分屏“本章剧情”页，activeDocument 为空串，并排正文经 visibleDocument 暴露
        const activeDoc = ref("");
        const visibleDoc = ref("project://manuscripts.binder/00002-用钱说话.md");
        const pageType = ref<string>(CHAPTER_CHEAT_PAGE);
        const follow = createPlotDocumentFollow({activeDocument: activeDoc, visibleDocument: visibleDoc, activePageType: pageType});
        try {
            expect(follow.followedChapterDocument.value).toBe("project://manuscripts.binder/00002-用钱说话.md");
            expect(follow.lastDocument.value).toBe("project://manuscripts.binder/00002-用钱说话.md");

            // 切到另一章正文后同步跟随新章，再次点回分屏“本章剧情”仍稳稳跟着新章
            activeDoc.value = "project://manuscripts.binder/00001-开篇.md";
            visibleDoc.value = "project://manuscripts.binder/00001-开篇.md";
            pageType.value = "";
            expect(follow.followedChapterDocument.value).toBe("project://manuscripts.binder/00001-开篇.md");

            activeDoc.value = "";
            pageType.value = CHAPTER_CHEAT_PAGE;
            expect(follow.followedChapterDocument.value).toBe("project://manuscripts.binder/00001-开篇.md");

            // 关掉全部正文后，同一会话内停在最后一章；全新会话（刷新后无可见正文）回到空态
            visibleDoc.value = "";
            expect(follow.followedChapterDocument.value).toBe("project://manuscripts.binder/00001-开篇.md");
        } finally {
            follow.dispose();
        }

        const freshEmpty = createPlotDocumentFollow({activeDocument: ref(""), visibleDocument: ref(""), activePageType: ref<string>(CHAPTER_CHEAT_PAGE)});
        try {
            expect(freshEmpty.followedChapterDocument.value).toBe("");
        } finally {
            freshEmpty.dispose();
        }

        // 写作景刷新后同样可借助 visibleDocument 保持按钮可用
        h.mode.value = "scene";
        h.activeScene.value = WRITING_SCENE_ID;
        h.activeDocument.value = "";
        h.visibleDocument.value = "project://manuscripts.binder/00002-用钱说话.md";
        expect(h.readBool("nbook.plot/canToggleCheat")).toBe(true);
    });

    it("两组各开不同章，在第二组同组打开普通页面（如时间轴）后 lastDocument 与跟随保持在第二组的章，不误跳去第一组", async () => {
        const ch5 = "project://manuscripts.binder/00005-第五章.md";
        const ch2 = "project://manuscripts.binder/00002-第二章.md";
        const activeDoc = ref(ch5);
        const visibleDoc = ref(ch5);
        const pageType = ref("");
        const follow = createPlotDocumentFollow({activeDocument: activeDoc, visibleDocument: visibleDoc, activePageType: pageType});
        try {
            // 用户切到第二组写第 2 章
            activeDoc.value = ch2;
            visibleDoc.value = ch2;
            expect(follow.lastDocument.value).toBe(ch2);
            expect(follow.followedChapterDocument.value).toBe(ch2);

            // 在第二组同组打开时间轴：activeDocument 变空串，editor.visibleDocument 回退到第一组的第 5 章
            activeDoc.value = "";
            pageType.value = TIMELINE_PAGE;
            visibleDoc.value = ch5;
            expect(follow.lastDocument.value).toBe(ch2);
            expect(follow.followedChapterDocument.value).toBe(ch2);
        } finally {
            follow.dispose();
        }

        // 真实插件接线验证：在写作景非章文件上同组打开时间轴（visibleDocument 回退到另一组章节）时，canToggleCheat 保持为假
        const h = await startHarness();
        h.mode.value = "scene";
        h.activeScene.value = WRITING_SCENE_ID;
        h.activeDocument.value = "project://notes/memo.md";
        h.visibleDocument.value = "project://notes/memo.md";
        expect(h.readBool("nbook.plot/canToggleCheat")).toBe(false);
        h.activeDocument.value = "";
        h.activePageType.value = TIMELINE_PAGE;
        h.visibleDocument.value = ch5;
        expect(h.readBool("nbook.plot/canToggleCheat")).toBe(false);
    });
});
