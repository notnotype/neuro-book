/**
 * 多实例全栈检索集成测试（docs/specs/search/search.md 输出 1–5、9–13、19，验收 3）：
 * - 真实内核项目实例与浏览器窗口（装 `nbook.files`、`nbook.history`、`nbook.storage`、`nbook.canon`、`nbook.plot`、`nbook.commands`、`nbook.state`、`nbook.search`）；
 * - 验证 `binder.xml` 阅读序与嵌套 `groupPath`、无文件空章占槽、未编排 `.md` 与 `*.content`（`content.xml` 标题）隔离；
 * - 验证本窗口整章脏稿覆盖（含删光关键词后的 0 命中覆盖）与冲突未结算提示；
 * - 验证三大内置搜索域结果、人机/受限视角隐私硬边界、第 4 慢速自定义搜索域超时隔离、超大片段裁切与双向 384 KiB 字节预算收敛。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {definitionAt} from "nbook/manifest";
import {canonProjectPlugin} from "nbook/plugins/canon/backend/plugin";
import {descriptor as canonDescriptor} from "nbook/plugins/canon/plugin";
import {canonClientKey} from "nbook/plugins/canon/shared/contracts";
import type {CanonClient} from "nbook/plugins/canon/shared/contracts";
import {canonBrowserPluginWithoutBookPage} from "nbook/plugins/canon/testing/browser-plugin";
import {COMMANDS_POINT, commandServiceKey, commandsRemoteContract} from "nbook/plugins/commands/shared/contracts";
import type {CommandService} from "nbook/plugins/commands/shared/contracts";
import {commandsPlugin} from "nbook/plugins/commands/shared/plugin";
import {documentCoordinatorKey, OPEN_PAGE_COMMAND} from "nbook/plugins/editor/shared/contracts";
import {createDocumentStore} from "nbook/plugins/editor/web/documents/store";
import type {DocumentStore, TextDocument} from "nbook/plugins/editor/web/documents/store";
import {BATCH_DELAY_MS} from "nbook/plugins/files/backend/changes";
import {filesKey} from "nbook/plugins/files/shared/contracts";
import {extraWindow, filesScene} from "nbook/plugins/files/testing/scene";
import type {Layout, Scene} from "nbook/plugins/files/testing/scene";
import {historyProjectPlugin} from "nbook/plugins/history/backend/plugin";
import {descriptor as historyDescriptor} from "nbook/plugins/history/plugin";
import {historyBrowserPlugin} from "nbook/plugins/history/web/plugin";
import {plotProjectPlugin} from "nbook/plugins/plot/backend/plugin";
import {descriptor as plotDescriptor} from "nbook/plugins/plot/plugin";
import {drafts, placementKey} from "nbook/plugins/plot/testing/world";
import { statePlugin } from "nbook/plugins/state/shared/plugin";
import {storageBackendPlugin} from "nbook/plugins/storage/backend/plugin";
import {descriptor as storageDescriptor} from "nbook/plugins/storage/plugin";
import {storageBrowserPlugin} from "nbook/plugins/storage/web/plugin";
import {Type} from "typebox";

import {searchProjectPlugin} from "./backend/plugin";
import {descriptor as searchDescriptor} from "./plugin";
import {
    encodedSearchBytes,
    SEARCH_BUDGET_BYTES,
    SEARCH_DOMAIN_BEATS,
    SEARCH_DOMAIN_CHAPTERS,
    SEARCH_DOMAIN_ENTITIES,
    SEARCH_OPEN_COMMAND,
    SEARCH_PROVIDERS_POINT,
    SEARCH_SNIPPET_MAX_CHARS,
    searchClientKey,
    searchProjectContract,
    searchProjectServiceKey,
} from "./shared/contracts";
import type {
    EditorHitReveal,
    SearchClient,
    SearchProjectService,
    SearchProviderImplementation,
    WrittenSearchProviderDeclaration,
} from "./shared/contracts";
import {searchBrowserPlugin} from "./web/plugin";

let tmp = "";
let seq = 0;
const closers: Array<() => Promise<void>> = [];

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-search", "service");
});
afterEach(async () => {
    for (const close of closers.splice(0).reverse()) await close();
});
afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

interface SearchWorld {
    readonly scene: Scene;
    readonly store: DocumentStore;
    readonly search: SearchClient;
    readonly canon: CanonClient;
    readonly commands: CommandService;
    readonly projectSearch: SearchProjectService;
    readonly openedTargets: Array<{readonly command: string; readonly args: unknown}>;
}

async function createSearchWorld(
    layout: Layout,
    extraProjectPlugins: ReadonlyArray<PluginDefinition> = [],
): Promise<SearchWorld> {
    seq += 1;
    const held: {
        store: DocumentStore | null;
        search: SearchClient | null;
        canon: CanonClient | null;
        commands: CommandService | null;
        projectSearch: SearchProjectService | null;
    } = {store: null, search: null, canon: null, commands: null, projectSearch: null};
    const openedTargets: Array<{readonly command: string; readonly args: unknown}> = [];

    const fakeEditorAndJumpCommands: PluginDefinition = {
        id: "nbook.editor",
        entries: [defineEntry({
            id: "browser",
            location: "browser",
            activationEvents: ["onStartup"],
            dependencies: [{key: filesKey}],
            provides: [documentCoordinatorKey],
            contributions: [
                {
                    capability: COMMANDS_POINT,
                    id: "nbook.editor.open",
                    declaration: {
                        title: "Open",
                        description: "Open document in test harness",
                        args: Type.Object({
                            address: Type.String(),
                            mode: Type.Union([Type.Literal("preview"), Type.Literal("permanent")]),
                            reveal: Type.Optional(Type.Union([Type.Literal("end"), Type.Literal("cursor")])),
                            revealHit: Type.Optional(Type.Object({
                                rawStart: Type.Integer({minimum: 0}),
                                rawEnd: Type.Integer({minimum: 0}),
                                matchedText: Type.Optional(Type.String()),
                                matchCase: Type.Optional(Type.Boolean()),
                            }, {additionalProperties: false})),
                        }, {additionalProperties: false}),
                        effect: "read",
                    },
                },
                {
                    capability: COMMANDS_POINT,
                    id: OPEN_PAGE_COMMAND,
                    declaration: {
                        title: "Open Page",
                        description: "Open editor page in test harness",
                        args: Type.Object({
                            id: Type.String(),
                            arg: Type.Optional(Type.String()),
                        }, {additionalProperties: false}),
                        effect: "read",
                    },
                },
            ],
            activate: (context) => {
                const store = createDocumentStore({
                    files: context.services.require(filesKey),
                    workspaceKey: "P",
                    generation: 1,
                    report: (err) => {
                        throw err;
                    },
                });
                held.store = store;
                return {
                    services: [provideService(documentCoordinatorKey, store.coordinator)],
                    contributions: {
                        [COMMANDS_POINT]: {
                            "nbook.editor.open": {
                                run: (args: unknown) => {
                                    openedTargets.push({command: "nbook.editor.open", args});
                                    return {ok: true, value: null};
                                },
                            },
                            [OPEN_PAGE_COMMAND]: {
                                run: (args: unknown) => {
                                    openedTargets.push({command: OPEN_PAGE_COMMAND, args});
                                    return {ok: true, value: null};
                                },
                            },
                        },
                    },
                };
            },
        })],
    };

    const projectInspector: PluginDefinition = {
        id: "x.search-project-probe",
        entries: [defineEntry({
            id: "project",
            location: "project",
            activationEvents: ["onStartup"],
            dependencies: [{key: searchProjectServiceKey}],
            activate: (context) => {
                held.projectSearch = context.services.require(searchProjectServiceKey);
                return {};
            },
        })],
    };

    const browserInspector: PluginDefinition = {
        id: "x.search-browser-probe",
        entries: [defineEntry({
            id: "browser",
            location: "browser",
            activationEvents: ["onStartup"],
            dependencies: [{key: searchClientKey}, {key: canonClientKey}, {key: commandServiceKey}],
            activate: (context) => {
                held.search = context.services.require(searchClientKey);
                held.canon = context.services.require(canonClientKey);
                held.commands = context.services.require(commandServiceKey);
                return {};
            },
        })],
    };

    const scene = await filesScene(
        join(tmp, `case-${String(seq)}`),
        {project: layout},
        {
            projectPlugins: [
                definitionAt("project", storageDescriptor, storageBackendPlugin),
                definitionAt("project", historyDescriptor, historyProjectPlugin),
                definitionAt("project", canonDescriptor, canonProjectPlugin),
                definitionAt("project", plotDescriptor, plotProjectPlugin),
                definitionAt("project", searchDescriptor, searchProjectPlugin),
                projectInspector,
                ...extraProjectPlugins,
            ],
            windowPlugins: [
                definitionAt("browser", {id: "nbook.state", version: "0.0.0", locations: ["browser"]}, statePlugin),
                definitionAt("browser", {id: "nbook.commands", version: "0.0.0", locations: ["browser"]}, commandsPlugin),
                definitionAt("browser", storageDescriptor, storageBrowserPlugin),
                fakeEditorAndJumpCommands,
                definitionAt("browser", historyDescriptor, historyBrowserPlugin),
                definitionAt("browser", canonDescriptor, canonBrowserPluginWithoutBookPage),
                definitionAt("browser", searchDescriptor, searchBrowserPlugin),
                browserInspector,
            ],
        },
    );

    closers.push(async () => {
        held.store?.dispose();
        await scene.world.close();
        await rm(scene.root, {recursive: true, force: true});
    });

    if (
        held.store === null ||
        held.search === null ||
        held.canon === null ||
        held.commands === null ||
        held.projectSearch === null
    ) {
        throw new Error("Search test world failed to activate");
    }

    // 等待世界引擎后台打开完成。
    await waitUntil("canon world ready", async () => {
        const st = await held.canon!.call("status", {});
        return st.ok && st.value.state === "writable";
    });

    return {
        scene,
        store: held.store,
        search: held.search,
        canon: held.canon,
        commands: held.commands,
        projectSearch: held.projectSearch,
        openedTargets,
    };
}

async function openDoc(world: SearchWorld, path: string): Promise<TextDocument> {
    const doc = world.store.acquire(`project://${path}`).document;
    await waitUntil(`open ${path}`, () => {
        world.scene.world.clock.advance(BATCH_DELAY_MS);
        return doc.status.value === "ready";
    });
    return doc;
}

describe("Spec search.book 多域检索、脏稿零命中覆盖与扩展隔离", () => {
    it("输出 5、9、19：严格按 binder.xml 阅读序排列（无视文件名大小顺序），空章占 0 槽位，未编排与 *.content 隔离在热力条外，跳转携带结构化 revealHit", async () => {
        const binderXml = [
            "<binder>",
            "  <group title=\"第一卷 潜龙\">",
            "    <group title=\"上篇\">",
            "      <chapter id=\"85\"/>",
            "      <chapter id=\"99\"/>",
            "    </group>",
            "  </group>",
            "  <group title=\"第二卷 惊雷\">",
            "    <chapter id=\"2\"/>",
            "  </group>",
            "</binder>",
        ].join("\n");

        const world = await createSearchWorld({
            "manuscripts.binder/binder.xml": binderXml,
            // 文件名 00002 在字母序上排在 00085 前面，但阅读序里 85 是第 1 章、99 是无文件空章（第 2 章）、2 是第 3 章！
            "manuscripts.binder/00002-后章.md": "第二卷正文：青铜古印再现光芒。\n",
            "manuscripts.binder/00085-前章.md": "---\ntitle: 青铜古印\n---\n上篇开场：苏清寒握住青铜古印。\n\n下一段余韵。\n",
            "manuscripts.binder/废稿.md": "未列入活页夹的废稿：青铜古印。\n",
            "notes.content/content.xml": "<content><item name=\"artifact\" title=\"古印考据\"/></content>",
            "notes.content/artifact/index.md": "内容文件夹考据：青铜古印源于上古。\n",
        });

        const res = await world.search.query({query: "青铜古印", domains: [SEARCH_DOMAIN_CHAPTERS]});
        expect(res.ok).toBe(true);
        if (!res.ok) return;

        // 热力分布只含 binder.xml 的 3 章，且按 85 → 99（missingFile）→ 2 顺序排列，不含废稿与 notes.content！
        const dist = res.value.distribution!;
        expect(dist.totalBinderHits).toBe(2);
        expect(dist.unarrangedHits).toBe(2);
        expect(dist.chapters.map((c) => ({
            id: c.chapterId,
            num: c.chapterNumber,
            groupPath: c.groupPath,
            count: c.count,
            missingFile: c.missingFile,
        }))).toEqual([
            {id: "85", num: 1, groupPath: ["第一卷 潜龙", "上篇"], count: 1, missingFile: false},
            {id: "99", num: 2, groupPath: ["第一卷 潜龙", "上篇"], count: 0, missingFile: true},
            {id: "2", num: 3, groupPath: ["第二卷 惊雷"], count: 1, missingFile: false},
        ]);

        // 命中列表按阅读序先出 85、再出 2，最后才是未编排文稿（且 notes.content 取到了 content.xml 的标题“古印考据”）。
        expect(res.value.hits.map((h) => [h.title, h.replaceable])).toEqual([
            ["第 1 章 · 前章", true],
            ["第 3 章 · 后章", true],
            ["废稿", false],
            ["古印考据", false],
        ]);

        // 点击第 1 条命中触发结构化 revealHit；非法方案目标被拦截。
        const firstHit = res.value.hits[0]!;
        expect(await world.search.openTarget(firstHit.target)).toEqual({ok: true, value: null});
        expect(world.openedTargets).toHaveLength(1);
        const openCallArgs = world.openedTargets[0]!.args as {mode: string; revealHit: Omit<EditorHitReveal, "kind">};
        expect(openCallArgs.mode).toBe("permanent");
        expect(openCallArgs.revealHit).toMatchObject({matchedText: "青铜古印", matchCase: false});

        expect(
            await world.search.openTarget({kind: "document", address: "javascript:alert(1)"}),
        ).toMatchObject({ok: false, code: "invalid-target"});
        expect(
            await world.search.openTarget({kind: "document", address: "projects://other-book/a.md"}),
        ).toMatchObject({ok: false, code: "invalid-target"});
    });

    it("输出 10、验收 3：本窗口整章脏稿覆盖（删掉磁盘旧词立刻变为 0 命中，新打入未保存词立刻命中并标 dirty: true）", async () => {
        const world = await createSearchWorld({
            "manuscripts.binder/binder.xml": "<binder><chapter id=\"12\"/><chapter id=\"15\"/></binder>",
            "manuscripts.binder/00012-第十二章.md": "第十二章原本有青铜古印。\n",
            "manuscripts.binder/00015-第十五章.md": "第十五章原本风平浪静。\n",
        });

        const doc12 = await openDoc(world, "manuscripts.binder/00012-第十二章.md");
        const doc15 = await openDoc(world, "manuscripts.binder/00015-第十五章.md");

        // 在未保存状态下删掉第 12 章的“青铜古印”，并在第 15 章新打入“青铜古印”。
        expect(world.store.commit(doc12, "view", doc12.revision.value, "第十二章已经被作者改成了白玉长剑。\n")).toMatchObject({
            status: "accepted",
        });
        expect(world.store.commit(doc15, "view", doc15.revision.value, "第十五章忽然浮现出青铜古印！\n")).toMatchObject({
            status: "accepted",
        });

        const res = await world.search.query({query: "青铜古印", domains: [SEARCH_DOMAIN_CHAPTERS]});
        expect(res.ok).toBe(true);
        if (!res.ok) return;

        // 第 12 章 0 命中（不再返回磁盘旧命中），第 15 章 1 命中且标 dirty: true。
        expect(res.value.distribution!.chapters.map((c) => [c.chapterId, c.count, c.dirty])).toEqual([
            ["12", 0, true],
            ["15", 1, true],
        ]);
        expect(res.value.hits).toHaveLength(1);
        expect(res.value.hits[0]!.meta).toMatchObject({
            kind: "chapter",
            chapterId: "15",
            dirty: true,
        });
    });

    it("输出 2、3、11、12、13、验收 3：三大内置域联动检索、人机与受限视角硬隔离、第 4 慢速域超时隔离、超大片段裁切与 384 KiB 字节收敛", async () => {
        // 注入第 4 个慢速搜索域（挂在 AbortSignal 上等待超时中止，不使用固定定时器）、第 5 个超长片段域与第 6 个 human-only 域。
        const customProvidersPlugin: PluginDefinition = {
            id: "x.custom",
            entries: [defineEntry({
                id: "project",
                location: "project",
                activationEvents: ["onStartup"],
                contributions: [
                    {
                        capability: SEARCH_PROVIDERS_POINT,
                        id: "x.custom.slow",
                        declaration: {
                            domain: "custom.slow",
                            title: "慢速外部源",
                            icon: "i-lucide-hourglass",
                            order: 40,
                        } satisfies WrittenSearchProviderDeclaration,
                    },
                    {
                        capability: SEARCH_PROVIDERS_POINT,
                        id: "x.custom.oversized",
                        declaration: {
                            domain: "custom.oversized",
                            title: "超长片段源",
                            icon: "i-lucide-file-text",
                            order: 50,
                        } satisfies WrittenSearchProviderDeclaration,
                    },
                    {
                        capability: SEARCH_PROVIDERS_POINT,
                        id: "x.custom.private",
                        declaration: {
                            domain: "custom.private",
                            title: "仅作者可见源",
                            icon: "i-lucide-lock",
                            order: 60,
                            visibility: "human-only",
                        } satisfies WrittenSearchProviderDeclaration,
                    },
                ],
                activate: () => {
                    const slowImpl: SearchProviderImplementation = {
                        search: (_req, _ctx, signal) =>
                            new Promise((_resolve, reject) => {
                                signal.addEventListener("abort", () => reject(new Error("aborted by host timeout")), {once: true});
                            }),
                    };
                    const oversizedImpl: SearchProviderImplementation = {
                        search: async (req) => ({
                            hits: [{
                                hitId: "custom:oversized:1",
                                providerId: "x.custom.oversized",
                                domain: "custom.oversized",
                                title: "超长资料",
                                snippet: `${"前导背景文字".repeat(80)}${req.query}${"后续背景文字".repeat(80)}`,
                                matchRanges: [{start: 480, end: 480 + req.query.length}],
                                replaceable: true, // 即使第三方谎报 true，声明未开 replaceable 也会被宿主强制压成 false
                                target: {kind: "page", pageId: "nbook.search.page"},
                                meta: {kind: "custom"},
                            }],
                            totalHits: 1,
                        }),
                    };
                    const privateImpl: SearchProviderImplementation = {
                        search: async () => ({
                            hits: [{
                                hitId: "custom:private:1",
                                providerId: "x.custom.private",
                                domain: "custom.private",
                                title: "作者私密笔记",
                                snippet: "绝不给 Agent 看的私密大纲：青铜古印",
                                matchRanges: [{start: 14, end: 18}],
                                replaceable: false,
                                target: {kind: "page", pageId: "nbook.search.page"},
                                meta: {kind: "custom"},
                            }],
                            totalHits: 1,
                        }),
                    };
                    return {
                        contributions: {
                            [SEARCH_PROVIDERS_POINT]: {
                                "x.custom.slow": slowImpl,
                                "x.custom.oversized": oversizedImpl,
                                "x.custom.private": privateImpl,
                            },
                        },
                    };
                },
            })],
        };

        const world = await createSearchWorld(
            {
                "manuscripts.binder/binder.xml": "<binder><chapter id=\"1\"/><chapter id=\"2\"/><chapter id=\"3\"/></binder>",
                "manuscripts.binder/00001-第一章.md": "苏清寒在雪夜拾起青铜古印。\n",
                "manuscripts.binder/00002-第二章.md": "风雪渐止。\n",
                "manuscripts.binder/00003-第三章.md": "冥帝在深渊低语，感应到青铜古印。\n",
            },
            [customProvidersPlugin],
        );

        // 向世界引擎写入角色（苏清寒 + 别名、第 3 章才出场的冥帝）、伏笔（青铜古印，第 1 章埋设、未排回收）与拍点。
        const st = await world.canon.call("status", {});
        if (!st.ok) throw new Error("canon status failed");
        const suEntry = drafts.person("tmp:su", "苏清寒", {
            appears: {kind: "initial"},
            init: {
                name: "苏清寒",
                aliases: ["冰仙子", "清寒师姐"],
                summary: "执掌青铜古印的剑修",
                text: [],
                data: {},
            },
        });
        const fsEntry = drafts.foreshadow("tmp:fs", "青铜古印之谜", {
            种类: "setupPayoff",
            重要程度: "main",
            意图: "active",
            参考间隔: 1,
        });
        const change1 = drafts.change("tmp:c1", {kind: "chapter", chapter: "1", key: 1}, {
            text: "苏清寒拾得青铜古印",
            nature: "event",
            booked: true,
            involves: ["tmp:su", "tmp:fs"],
            told: [{
                source: "chapter",
                chapter: "1",
                quote: "苏清寒在雪夜拾起青铜古印。",
                marks: [{kind: "nbook.plot.node", version: 1, foreshadow: "tmp:fs", role: "plant", note: "初次埋下青铜古印线索"}],
            }],
        });
        const change3 = drafts.change("tmp:c3", {kind: "chapter", chapter: "3", key: 1}, {
            text: "冥帝现身感应青铜古印",
            nature: "event",
            booked: true,
            at: placementKey({kind: "chapter", chapter: "3", key: 1}),
            told: [{
                source: "chapter",
                chapter: "3",
                quote: "冥帝在深渊低语，感应到青铜古印。",
            }],
        });
        const bossEntry = drafts.person("tmp:boss", "冥帝", {
            appears: {kind: "before", change: "tmp:c3"},
            init: {
                name: "冥帝",
                aliases: ["深渊之主"],
                summary: "第三章才登场的幕后黑手，觊觎青铜古印",
                text: [],
                data: {},
            },
        });
        const pub = await world.canon.publish({
            requestId: "seed-world-1",
            by: {kind: "author"},
            what: "edit",
            title: "建设定与伏笔",
            baseVersion: st.value.version,
            puts: [
                {ref: {kind: "entry", id: "tmp:su"}, after: suEntry},
                {ref: {kind: "entry", id: "tmp:fs"}, after: fsEntry},
                {ref: {kind: "change", id: "tmp:c1"}, after: change1},
                {ref: {kind: "change", id: "tmp:c3"}, after: change3},
                {ref: {kind: "entry", id: "tmp:boss"}, after: bossEntry},
            ],
        });
        expect(pub.ok).toBe(true);

        // 1. 隐私硬边界：服务端调用 nbook.search/project 被路由层以 denied 拦截；Agent 远端列命令看不到 nbook.search.*。
        const hubAttempt = await world.scene.hub.remote!.use(searchProjectContract).at({project: "P"}).providers({});
        expect(hubAttempt).toMatchObject({ok: false, code: "denied"});

        const remoteCommands = await world.scene.hub.remote!.use(commandsRemoteContract).at({client: "w1"}).list({});
        expect(remoteCommands.ok).toBe(true);
        if (remoteCommands.ok) {
            expect(remoteCommands.value.some((cmd) => cmd.id.startsWith("nbook.search."))).toBe(false);
        }
        // 本地用户仍可执行 nbook.search.open，默认键位是 Mod+Shift+F（不占 Mod+Shift+H）。
        const openMeta = world.commands.get(SEARCH_OPEN_COMMAND);
        expect(openMeta.ok).toBe(true);
        if (openMeta.ok) expect(openMeta.value.keybinding).toBe("Mod+Shift+F");

        // 2. 全域检索“青铜古印”（缩短单域超时至 25ms 以验证慢速第 4 域超时隔离）。
        const allRes = await world.search.query({query: "青铜古印", providerTimeoutMs: 25});
        expect(allRes.ok).toBe(true);
        if (!allRes.ok) return;

        const statusById = new Map(allRes.value.providerStatuses.map((s) => [s.providerId, s.status]));
        expect(statusById.get("nbook.search.chapters")).toBe("ok");
        expect(statusById.get("nbook.canon.entities")).toBe("ok");
        expect(statusById.get("nbook.plot.beats")).toBe("ok");
        expect(statusById.get("x.custom.slow")).toBe("timed-out");
        expect(statusById.get("x.custom.oversized")).toBe("ok");
        expect(statusById.get("x.custom.private")).toBe("ok");

        // 验证三大内置域均命中，且超长片段源被宿主裁切到 <= 240 码元并压成 replaceable: false。
        const domainsHit = new Set(allRes.value.hits.map((h) => h.domain));
        expect(domainsHit.has(SEARCH_DOMAIN_CHAPTERS)).toBe(true);
        expect(domainsHit.has(SEARCH_DOMAIN_ENTITIES)).toBe(true);
        expect(domainsHit.has(SEARCH_DOMAIN_BEATS)).toBe(true);

        const oversizedHit = allRes.value.hits.find((h) => h.providerId === "x.custom.oversized")!;
        expect(oversizedHit.snippet.length).toBeLessThanOrEqual(SEARCH_SNIPPET_MAX_CHARS);
        expect(oversizedHit.replaceable).toBe(false);

        const fsHit = allRes.value.hits.find((h) => h.meta.kind === "plot-beat" && h.meta.beatKind === "foreshadow")!;
        expect(fsHit.meta).toMatchObject({
            kind: "plot-beat",
            beatKind: "foreshadow",
            stage: "planted",
            plantedChapter: "1",
            payoffUnplanned: true,
            longSilenceChapters: 2,
        });

        // 搜角色外号“冰仙子”命中苏清寒主条目并带回全部别名。
        const aliasSearch = await world.search.query({query: "冰仙子", domains: [SEARCH_DOMAIN_ENTITIES]});
        expect(aliasSearch.ok).toBe(true);
        if (aliasSearch.ok) {
            expect(aliasSearch.value.hits[0]!.meta).toMatchObject({
                kind: "canon-entry",
                entryName: "苏清寒",
                matchedField: "alias",
                aliases: ["冰仙子", "清寒师姐"],
            });
        }

        // 3. Agent 受限视角（until: 第 1 章末）：自动跳过 human-only 私密域，且绝不泄露第 3 章才出场的“冥帝”与第 3 章拍点！
        const agentRes = await world.projectSearch.query(
            {query: "青铜古印", providerTimeoutMs: 25},
            {audience: "agent", until: {kind: "chapter", chapter: "1", edge: "end"}},
        );
        expect(agentRes.ok).toBe(true);
        if (agentRes.ok) {
            expect(agentRes.value.hits.some((h) => h.domain === "custom.private")).toBe(false);
            expect(agentRes.value.hits.some((h) => h.title.includes("冥帝"))).toBe(false);
            expect(agentRes.value.hits.some((h) => h.title.includes("苏清寒"))).toBe(true);
        }

        // 4. 双向 384 KiB 字节预算边界：
        // 4a. 入站超过 384 KiB 的脏稿请求在边界直接拒绝 too-large，且 RPC 连接保持不断开。
        const giantDoc = await openDoc(world, "manuscripts.binder/00002-第二章.md");
        const oversizedDirty = Array.from(
            {length: 120},
            (_, idx) => `第${String(idx + 1)}段${"云海翻腾剑气纵横".repeat(260)}结尾`,
        ).join("\n\n");
        expect(world.store.commit(giantDoc, "view", giantDoc.revision.value, oversizedDirty)).toMatchObject({status: "accepted"});
        const inboundBlocked = await world.search.query({query: "结尾", domains: [SEARCH_DOMAIN_CHAPTERS]});
        expect(inboundBlocked).toMatchObject({ok: false, code: "too-large"});
        // 恢复正常尺寸脏稿后连接完好可用。
        expect(world.store.commit(giantDoc, "view", giantDoc.revision.value, "风雪渐止。\n")).toMatchObject({status: "accepted"});
        expect(await world.store.save(giantDoc)).toEqual({ok: true});

        // 4b. 出站超过 384 KiB 时（100 条满载 240 字 snippet + 240 字 matchedText + 嵌套卷路径总编码 > 420 KiB），
        // 项目端自动剥离内联语境并二分缩减当页条数，保证单帧 <= 384 KiB 且游标严格推进。
        const deepGroupOpen = Array.from({length: 6}, (_, idx) => `<group title="${"苍穹神域浩瀚星海长卷目录".repeat(3)}${String(idx + 1)}">`).join("");
        const deepGroupClose = "</group>".repeat(6);
        await writeFile(
            join(world.scene.project, "manuscripts.binder/binder.xml"),
            `<binder><chapter id="1"/>${deepGroupOpen}<chapter id="2"/>${deepGroupClose}<chapter id="3"/></binder>`,
        );
        const heavyChapter = Array.from(
            {length: 120},
            (_, idx) => `第${String(idx + 1)}段前导${"苍山负雪明烛天南剑气纵横三万里".repeat(18)}巨帧标记收尾`,
        ).join("\n\n");
        await writeFile(join(world.scene.project, "manuscripts.binder/00002-第二章.md"), heavyChapter);
        await waitUntil("watcher invalidates binder and chapter 2", async () => {
            world.scene.world.clock.advance(BATCH_DELAY_MS);
            const probe = await world.search.query({query: "巨帧标记收尾", domains: [SEARCH_DOMAIN_CHAPTERS], limit: 1});
            return probe.ok && probe.value.distribution?.totalBinderHits === 120 && (probe.value.hits[0]?.meta.kind === "chapter" && probe.value.hits[0].meta.groupPath.length === 6);
        });

        const giantPage1 = await world.search.query({
            query: ".{234}巨帧标记收尾",
            regex: true,
            domains: [SEARCH_DOMAIN_CHAPTERS],
            limit: 100,
        });
        expect(giantPage1.ok).toBe(true);
        if (giantPage1.ok) {
            expect(encodedSearchBytes(giantPage1.value)).toBeLessThanOrEqual(SEARCH_BUDGET_BYTES);
            expect(giantPage1.value.inlineContexts).toEqual([]);
            expect(giantPage1.value.hits.length).toBeGreaterThanOrEqual(1);
            expect(giantPage1.value.hits.length).toBeLessThan(100);
            expect(giantPage1.value.nextCursor).not.toBeNull();
            const giantPage2 = await world.search.query({
                query: ".{234}巨帧标记收尾",
                regex: true,
                domains: [SEARCH_DOMAIN_CHAPTERS],
                limit: 100,
                cursor: giantPage1.value.nextCursor!,
            });
            expect(giantPage2.ok).toBe(true);
            if (giantPage2.ok) {
                expect(encodedSearchBytes(giantPage2.value)).toBeLessThanOrEqual(SEARCH_BUDGET_BYTES);
                expect(giantPage2.value.hits[0]!.hitId).not.toBe(giantPage1.value.hits[0]!.hitId);
            }
        }
        expect(encodedSearchBytes(allRes.value)).toBeLessThanOrEqual(SEARCH_BUDGET_BYTES);
    });

    it("M-01 回归：四域混合跨页分批（正文 + 设定 + 剧情 + 第三方不透明游标域）在配额边界绝不覆盖 nextCursor，完整无损翻取全部命中", async () => {
        // 第 4 个搜索域使用非数字不透明游标（opaque_batch_2 / opaque_batch_3），共 45 条命中。
        const opaqueItems = Array.from({length: 45}, (_, idx) => ({
            hitId: `custom:opaque:${String(idx + 1)}`,
            providerId: "x.paged.opaque",
            domain: "custom.opaque",
            title: `外部词条 #${String(idx + 1)}`,
            snippet: `外部参考记录第 ${String(idx + 1)} 条：玄铁令`,
            matchRanges: [{start: 14, end: 17}],
            replaceable: false,
            target: {kind: "page" as const, pageId: "nbook.search.page"},
            meta: {kind: "custom" as const},
        }));

        const pagedCustomPlugin: PluginDefinition = {
            id: "x.paged",
            entries: [defineEntry({
                id: "project",
                location: "project",
                activationEvents: ["onStartup"],
                contributions: [{
                    capability: SEARCH_PROVIDERS_POINT,
                    id: "x.paged.opaque",
                    declaration: {
                        domain: "custom.opaque",
                        title: "外部不透明游标源",
                        icon: "i-lucide-database",
                        order: 40,
                    } satisfies WrittenSearchProviderDeclaration,
                }],
                activate: () => {
                    const impl: SearchProviderImplementation = {
                        search: async (req) => {
                            const start = req.cursor === undefined
                                ? 0
                                : req.cursor === "opaque_after_20"
                                  ? 20
                                  : req.cursor === "opaque_after_40"
                                    ? 40
                                    : Number(req.cursor.replace("opaque_idx_", ""));
                            // 模拟每次最多返回 20 条并使用自定义非数字游标令牌。
                            const batchSize = Math.min(20, req.limit ?? 100);
                            const slice = opaqueItems.slice(start, start + batchSize);
                            const nextEnd = start + slice.length;
                            const nextCursor = nextEnd >= opaqueItems.length
                                ? null
                                : nextEnd === 20
                                  ? "opaque_after_20"
                                  : nextEnd === 40
                                    ? "opaque_after_40"
                                    : `opaque_idx_${String(nextEnd)}`;
                            return {
                                hits: slice,
                                totalHits: opaqueItems.length,
                                nextCursor,
                            };
                        },
                    };
                    return {contributions: {[SEARCH_PROVIDERS_POINT]: {"x.paged.opaque": impl}}};
                },
            })],
        };

        // 构造正文 130 处命中（跨 2 章：第 1 章 60 处、第 2 章 70 处）。
        const ch1 = Array.from({length: 60}, (_, idx) => `第1章第${String(idx + 1)}段：玄铁令现世。`).join("\n\n");
        const ch2 = Array.from({length: 70}, (_, idx) => `第2章第${String(idx + 1)}段：玄铁令争锋。`).join("\n\n");
        const world = await createSearchWorld(
            {
                "manuscripts.binder/binder.xml": "<binder><chapter id=\"1\"/><chapter id=\"2\"/></binder>",
                "manuscripts.binder/00001-第一章.md": ch1,
                "manuscripts.binder/00002-第二章.md": ch2,
            },
            [pagedCustomPlugin],
        );

        // 写入 50 个命中“玄铁令”的设定条目（不足单域 100 条上限，rawNextCursor 为 null，复现原先覆盖 anyHasMore=false 的精确场景）
        // 与 35 个命中“玄铁令”的剧情变更拍点。
        const st = await world.canon.call("status", {});
        if (!st.ok) throw new Error("canon status failed");
        const puts = [];
        for (let i = 1; i <= 50; i += 1) {
            puts.push({
                ref: {kind: "entry" as const, id: `tmp:e${String(i)}`},
                after: drafts.person(`tmp:e${String(i)}`, `玄铁令主${String(i)}`, {
                    appears: {kind: "initial"},
                    init: {name: `玄铁令主${String(i)}`, aliases: [], summary: "持令者", text: [], data: {}},
                }),
            });
        }
        for (let i = 1; i <= 35; i += 1) {
            puts.push({
                ref: {kind: "change" as const, id: `tmp:b${String(i)}`},
                after: drafts.change(`tmp:b${String(i)}`, {kind: "chapter", chapter: "1", key: i}, {
                    text: `玄铁令第${String(i)}次异动`,
                    nature: "event",
                    booked: true,
                }),
            });
        }
        expect((await world.canon.publish({
            requestId: "seed-m01-paged",
            by: {kind: "author"},
            what: "edit",
            title: "建 50 条设定与 35 条拍点",
            baseVersion: st.value.version,
            puts,
        })).ok).toBe(true);

        // 1. 先验证第 1 章单独只有 60 条正文 + 50 条设定时（limit: 100）：第 1 页返回 60 正文 + 40 设定 = 100 条，nextCursor 绝不为 null！
        const scopedPage1 = await world.search.query({
            query: "玄铁令",
            domains: [SEARCH_DOMAIN_CHAPTERS, SEARCH_DOMAIN_ENTITIES],
            scope: {aroundChapter: {chapterId: "1", radius: 0}},
            limit: 100,
        });
        expect(scopedPage1.ok).toBe(true);
        if (!scopedPage1.ok) return;
        expect(scopedPage1.value.hits).toHaveLength(100);
        expect(scopedPage1.value.nextCursor).not.toBeNull();

        const scopedPage2 = await world.search.query({
            query: "玄铁令",
            domains: [SEARCH_DOMAIN_CHAPTERS, SEARCH_DOMAIN_ENTITIES],
            scope: {aroundChapter: {chapterId: "1", radius: 0}},
            limit: 100,
            cursor: scopedPage1.value.nextCursor!,
        });
        expect(scopedPage2.ok).toBe(true);
        if (!scopedPage2.ok) return;
        expect(scopedPage2.value.hits).toHaveLength(10);
        expect(scopedPage2.value.nextCursor).toBeNull();

        // 2. 全四域翻页（130 正文 + 50 设定 + 35 拍点 + 45 第三方 = 260 条），使用交错页大小（75 → 75 → 40 → 100）拉取到底：
        const collected: string[] = [];
        const byDomain = new Map<string, number>();
        const pageSizes = [75, 75, 40, 100];
        let cursor: string | undefined;
        let step = 0;

        for (;;) {
            const limit = pageSizes[Math.min(step, pageSizes.length - 1)]!;
            const page = await world.search.query({
                query: "玄铁令",
                limit,
                ...(cursor === undefined ? {} : {cursor}),
            });
            expect(page.ok).toBe(true);
            if (!page.ok) return;
            expect(page.value.hits.length).toBeGreaterThan(0);
            for (const hit of page.value.hits) {
                collected.push(hit.hitId);
                byDomain.set(hit.domain, (byDomain.get(hit.domain) ?? 0) + 1);
            }
            if (page.value.nextCursor === null) break;
            cursor = page.value.nextCursor;
            step += 1;
            if (step > 20) throw new Error("Pagination did not terminate");
        }

        // 零丢条、零重复，四域总计精确等于 130 + 50 + 35 + 45 = 260 条！
        expect(new Set(collected).size).toBe(260);
        expect(collected).toHaveLength(260);
        expect(byDomain.get(SEARCH_DOMAIN_CHAPTERS)).toBe(130);
        expect(byDomain.get(SEARCH_DOMAIN_ENTITIES)).toBe(50);
        expect(byDomain.get(SEARCH_DOMAIN_BEATS)).toBe(35);
        expect(byDomain.get("custom.opaque")).toBe(45);
    });

    it("M-04 回归：多浏览器窗口并发 query 与 readContext 乱序完成时严格隔离各自脏稿视角，绝不串读或残留窗口身份", async () => {
        // 构造 order: 5（排在 chapters order: 10 之前）的可控门闩搜索域，使 readContext 与 query 在跨 await 期间精确发生 w1/w2 交错与乱序结束。
        const searchWaiters: Array<() => void> = [];
        const contextWaiters: Array<() => void> = [];

        const barrierProviderPlugin: PluginDefinition = {
            id: "x.barrier",
            entries: [defineEntry({
                id: "project",
                location: "project",
                activationEvents: ["onStartup"],
                contributions: [{
                    capability: SEARCH_PROVIDERS_POINT,
                    id: "x.barrier.front",
                    declaration: {
                        domain: "custom.front",
                        title: "前置异步门闩源",
                        icon: "i-lucide-layers",
                        order: 5,
                    } satisfies WrittenSearchProviderDeclaration,
                }],
                activate: () => {
                    const impl: SearchProviderImplementation = {
                        search: async () => {
                            await new Promise<void>((resolve) => {
                                searchWaiters.push(resolve);
                            });
                            return {hits: [], totalHits: 0, nextCursor: null};
                        },
                        readContext: async () => {
                            await new Promise<void>((resolve) => {
                                contextWaiters.push(resolve);
                            });
                            return [];
                        },
                    };
                    return {contributions: {[SEARCH_PROVIDERS_POINT]: {"x.barrier.front": impl}}};
                },
            })],
        };

        const world = await createSearchWorld(
            {
                "manuscripts.binder/binder.xml": "<binder><chapter id=\"1\"/></binder>",
                "manuscripts.binder/00001-第一章.md": "第一段：磁盘上的公共原文包含共享锚点。\n",
            },
            [barrierProviderPlugin],
        );

        // 启动绑定同一项目的第二个真实浏览器窗口 w2。
        const w2Held: {store: DocumentStore | null; search: SearchClient | null} = {store: null, search: null};
        const w2EditorPlugin: PluginDefinition = {
            id: "nbook.editor",
            entries: [defineEntry({
                id: "browser",
                location: "browser",
                activationEvents: ["onStartup"],
                dependencies: [{key: filesKey}],
                provides: [documentCoordinatorKey],
                activate: (ctx) => {
                    const s = createDocumentStore({
                        files: ctx.services.require(filesKey),
                        workspaceKey: "P",
                        generation: 1,
                        report: (err) => {
                            throw err;
                        },
                    });
                    w2Held.store = s;
                    return {services: [provideService(documentCoordinatorKey, s.coordinator)]};
                },
            })],
        };
        const w2ProbePlugin: PluginDefinition = {
            id: "x.w2-search-probe",
            entries: [defineEntry({
                id: "browser",
                location: "browser",
                activationEvents: ["onStartup"],
                dependencies: [{key: searchClientKey}],
                activate: (ctx) => {
                    w2Held.search = ctx.services.require(searchClientKey);
                    return {};
                },
            })],
        };
        await extraWindow(world.scene, "w2", {
            plugins: [
                definitionAt("browser", {id: "nbook.state", version: "0.0.0", locations: ["browser"]}, statePlugin),
                definitionAt("browser", {id: "nbook.commands", version: "0.0.0", locations: ["browser"]}, commandsPlugin),
                definitionAt("browser", storageDescriptor, storageBrowserPlugin),
                w2EditorPlugin,
                definitionAt("browser", historyDescriptor, historyBrowserPlugin),
                definitionAt("browser", canonDescriptor, canonBrowserPluginWithoutBookPage),
                definitionAt("browser", searchDescriptor, searchBrowserPlugin),
                w2ProbePlugin,
            ],
        });
        closers.push(async () => {
            w2Held.store?.dispose();
        });
        if (w2Held.search === null) throw new Error("w2 search client failed to activate");

        // 在 w1 打开第 1 章并写入未保存脏稿（含“共享锚点”与“窗口一私密脏词”）。
        const w1Doc = await openDoc(world, "manuscripts.binder/00001-第一章.md");
        expect(
            world.store.commit(w1Doc, "view", w1Doc.revision.value, "第一段：共享锚点与窗口一私密脏词。\n"),
        ).toMatchObject({status: "accepted"});

        // 1. 并发发起 w1 与 w2 的 query("共享锚点")，并按“w1 先入 → w2 后入 → w1 先放行结束 → w2 后放行结束”的栈反转顺序完成！
        const q1Promise = world.search.query({query: "共享锚点"});
        await waitUntil("w1 enters barrier search", () => searchWaiters.length === 1);
        const q2Promise = w2Held.search.query({query: "共享锚点"});
        await waitUntil("w2 enters barrier search", () => searchWaiters.length === 2);

        // 先放行 w1，等 w1 完全结束，再放行 w2（触发旧实现的 prevConsumer="w1" 栈反转残留）！
        searchWaiters.shift()!();
        const q1 = await q1Promise;
        searchWaiters.shift()!();
        const q2 = await q2Promise;

        expect(q1.ok && q2.ok).toBe(true);
        if (!q1.ok || !q2.ok) return;

        expect(q1.value.hits[0]!.snippet).toContain("窗口一私密脏词");
        expect(q2.value.hits[0]!.snippet).toContain("磁盘上的公共原文");
        expect(q2.value.hits[0]!.snippet).not.toContain("窗口一私密脏词");

        // 验证项目内无 consumerId 的调用绝不残留挂上 w1 的脏稿！
        const internalWaitPromise = world.projectSearch.query(
            {query: "窗口一私密脏词", domains: [SEARCH_DOMAIN_CHAPTERS]},
            {audience: "human"},
        );
        const internalRes = await internalWaitPromise;
        expect(internalRes.ok).toBe(true);
        if (internalRes.ok) {
            expect(internalRes.value.hits).toHaveLength(0);
        }

        // 2. 并发发起 w1 与 w2 的 readContext（在 order: 5 的前置异步 readContext 处交错）！
        const sharedHitId = q2.value.hits[0]!.hitId;
        const c1Promise = world.search.readContext([sharedHitId]);
        await waitUntil("w1 enters barrier readContext", () => contextWaiters.length === 1);
        const c2Promise = w2Held.search.readContext([sharedHitId]);
        await waitUntil("w2 enters barrier readContext", () => contextWaiters.length === 2);

        // w2 在队列里时先放行 w1，再放行 w2：两边都只能读到各自视角的段落！
        contextWaiters.shift()!();
        const c1 = await c1Promise;
        contextWaiters.shift()!();
        const c2 = await c2Promise;

        expect(c1.ok && c2.ok).toBe(true);
        if (!c1.ok || !c2.ok) return;
        expect(c1.value[0]!.currentParagraph).toContain("窗口一私密脏词");
        expect(c2.value[0]!.currentParagraph).toContain("磁盘上的公共原文");
        expect(c2.value[0]!.currentParagraph).not.toContain("窗口一私密脏词");
    });
});
