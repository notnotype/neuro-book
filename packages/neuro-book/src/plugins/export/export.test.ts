/**
 * `nbook.export` 合同与深度归档验证（docs/specs/export/export.md 输出 1 到 9、失败表与验收 1 到 3）：
 * 1. `export.formats` 开放贡献点：内置三格式自举排序、第 4 种按需激活自定义格式（含选项默认值与校验）、重复 id 双方拒绝与前缀越权保护、提供方停用撤回；
 * 2. 书稿真实顺序与私密便签零泄漏：多卷与未分卷混排、空卷与无文件空章、未列入 `binder.xml` 的草稿、`.nbook/` 与 `.content/` 隔离、YAML frontmatter、HTML 注释、`<comment>`/`<inline-comment>` 解包及未闭合批注失败关闭（`private-note-leak`）；
 * 3. TXT 与 Markdown（单文件及按卷章拆分 ZIP）：全角双空格缩进（防重复缩进）、空行开关、智能卷章序号去重、扉页、Frontmatter/TOC、标题降级与 `README.md` 索引；
 * 4. EPUB 3 深度二进制与 XML 合规：字节级校验 `mimetype` 为偏移 0 首条目、压缩方法 0（Store）、本地与中央目录 extra=0；用 `fflate.unzipSync` 真实解包并用 `XMLValidator.validate` 严格校验 `container.xml`、`content.opf`、`nav.xhtml`、`toc.ncx`、封面/扉页/分卷页及含 `<script>alert(1)&</script>`、`a < b & c > d`、`&nbsp;`、非法控制字符 `\x07` 与中文标题的章节 XHTML；
 * 5. `createExportController` 与 `activeChapterIdOfAddress`：编辑器未保存章节先行落盘、阻断提示、偏好记忆与失败码恢复。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {mkdir, rm, symlink, truncate, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {XMLParser, XMLValidator} from "fast-xml-parser";
import {unzipSync} from "fflate";
import {Hono} from "hono";
import {ref} from "@vue/reactivity";

import {HTTP_ROUTES_POINT} from "@notnotype/nb-host/http/contracts";
import {createDispatcher, HttpAdmission, RouteTable, validateRouteContribution} from "@notnotype/nb-host/testing";
import {createConsoleExporterFactory, createConsoleFallback} from "@notnotype/nb-host/web";
import type {Application} from "@notnotype/nb-runtime/application";
import {createDiagnosticsPlugin, createDiagnosticsStore} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {ActivationContext, PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createRemoteNode} from "@notnotype/nb-runtime/remote";
import type {RemoteUse} from "@notnotype/nb-runtime/remote";
import {createLinkPair} from "@notnotype/nb-runtime/remote/testing";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {createApplication} from "nbook/application";
import {definitionAt} from "nbook/manifest";
import {BINDER_DIR} from "nbook/plugins/canon/shared/contracts";
import type {DocumentCoordinator} from "nbook/plugins/editor/shared/contracts";
import {projectsBackendPlugin} from "nbook/plugins/projects/backend/plugin";
import {descriptor as projectsDescriptor} from "nbook/plugins/projects/plugin";
import {projectsRemoteContract} from "nbook/plugins/projects/shared/contracts";
import {settingsBackendPlugin} from "nbook/plugins/settings/backend/plugin";
import {descriptor as settingsDescriptor} from "nbook/plugins/settings/plugin";
import {storageBackendPlugin} from "nbook/plugins/storage/backend/plugin";
import {killSpawnedProjects, projectHarness} from "nbook/server/testing/projects";
import type {ProjectHarness} from "nbook/server/testing/projects";
import {createHostTextEngine} from "nbook/web/host/text-engine";

import {exportBackendPlugin} from "./backend/plugin";
import {descriptor as exportDescriptor} from "./plugin";
import {
    EXPORT_DOWNLOAD_PATH,
    EXPORT_FORMATS_POINT,
    exportRemoteContract,
    ON_EXPORT_FORMATS,
    sanitizeExportFileName,
    validateExportFormatContribution,
} from "./shared/contracts";
import {sanitizeChapterMarkdown} from "./backend/sanitize";
import type {
    ExportDownloadRequest,
    ExportFormatDeclaration,
    ExportFormatImplementation,
} from "./shared/contracts";
import {formatExportBytes, parseDownloadFileName} from "./web/download";
import {createExportController} from "./web/export-model";
import {activeChapterIdOfAddress} from "./web/plugin";
import {exportCatalogs} from "./web/text";

/** 最小合法 1×1 PNG 二进制字节（魔数 `89 50 4E 47 0D 0A 1A 0A`）。 */
const TINY_PNG = Uint8Array.from(
    Buffer.from(
        "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==",
        "base64",
    ),
);

const utf8Decoder = new TextDecoder("utf-8", {fatal: true});

let tmp = "";
const closers: Array<() => Promise<void>> = [];

beforeAll(async () => {
    tmp = await createTestTmpRoot("neuro-book-export", "export-plugin");
});

afterEach(async () => {
    for (const close of closers.splice(0).reverse()) await close();
    killSpawnedProjects();
});

afterAll(async () => {
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

interface ExportWorld {
    readonly h: ProjectHarness;
    readonly exportClient: RemoteUse<typeof exportRemoteContract>;
    readonly projectsClient: RemoteUse<typeof projectsRemoteContract>;
    readonly postDownload: (body: unknown) => Promise<Response>;
}

let worldSeq = 0;

async function createExportWorld(extraServerPlugins: readonly PluginDefinition[] = []): Promise<ExportWorld> {
    worldSeq += 1;
    const worldRoot = join(tmp, `world-${String(worldSeq)}`);
    await mkdir(worldRoot, {recursive: true});

    const silent = {error: () => undefined};
    const store = createDiagnosticsStore({identity: {location: "server", instanceId: `hub-${String(worldSeq)}`}});
    const diagnostics = createDiagnosticsPlugin({
        location: "server",
        store,
        exporter: createConsoleExporterFactory(silent),
        fallback: createConsoleFallback(silent),
    });
    const routes = new RouteTable();
    const http: PluginDefinition = {
        id: "nbook.http",
        contributionPoints: [{id: HTTP_ROUTES_POINT, implementation: "required", validate: validateRouteContribution}],
        entries: [
            defineEntry({
                id: "server",
                location: "server",
                activationEvents: ["onStartup"],
                receives: [HTTP_ROUTES_POINT],
                activate: () => ({receivers: {[HTTP_ROUTES_POINT]: routes.receiver()}}),
            }),
        ],
    };

    const h = await projectHarness(worldRoot, {
        plugins: [
            diagnostics,
            http,
            storageBackendPlugin,
            definitionAt("server", settingsDescriptor, settingsBackendPlugin),
            definitionAt("server", projectsDescriptor, projectsBackendPlugin),
            definitionAt("server", exportDescriptor, exportBackendPlugin),
            ...extraServerPlugins,
        ],
    });

    const admission = new HttpAdmission({productName: "NeuroBook"});
    admission.ready();
    const dispatch = createDispatcher({
        admission,
        routes,
        hostRoutes: new Hono(),
        staticFiles: null,
        reportError: () => undefined,
        allowOrigin: () => false,
    });

    const postDownload = async (body: unknown): Promise<Response> => {
        const response = await dispatch(
            new Request(new URL(EXPORT_DOWNLOAD_PATH, "http://127.0.0.1:4217/").href, {
                method: "POST",
                headers: {"content-type": "application/json"},
                body: typeof body === "string" ? body : JSON.stringify(body),
            }),
        );
        return response;
    };

    let remote: ActivationContext["remote"] | null = null;
    const node = createRemoteNode({
        instance: {id: `browser-${String(worldSeq)}`, kind: "browser", role: "client", project: null, client: `profile-${String(worldSeq)}`},
    });
    const browserApp: Application = createApplication(
        {identity: {location: "browser", instanceId: `browser-${String(worldSeq)}`}, stopSignal: new AbortController().signal, emergency: () => undefined},
        {
            plugins: [
                {
                    id: "test.window",
                    entries: [
                        {
                            id: "main",
                            location: "browser",
                            activationEvents: ["onStartup"],
                            activate: (context) => {
                                remote = context.remote;
                                return {};
                            },
                        },
                    ],
                },
            ],
            gates: [],
            remote: node,
        },
    );
    const pair = createLinkPair();
    h.router.accept(pair.right);
    expect(await node.connect(pair.left)).toEqual({ok: true});
    expect(await browserApp.startup).toMatchObject({status: "available"});

    closers.push(async () => {
        await browserApp.stop();
        await h.parent.stop();
    });

    return {
        h,
        exportClient: remote!.use(exportRemoteContract),
        projectsClient: remote!.use(projectsRemoteContract),
        postDownload,
    };
}

interface SampleBookInfo {
    readonly id: string;
    readonly dir: string;
}

let bookSeq = 0;

/** 在磁盘上创建包含多卷、未分卷章、空卷、无文件空章、封面、私密批注、未列入草稿与设定目录的真实作品样本。 */
async function createSampleBook(
    world: ExportWorld,
    options: {readonly withCover?: boolean; readonly brokenComment?: boolean; readonly brokenBinder?: boolean} = {},
): Promise<SampleBookInfo> {
    bookSeq += 1;
    const parent = join(tmp, `books-${String(bookSeq)}`);
    await mkdir(parent, {recursive: true});

    const created = await world.projectsClient.create({
        title: "星瑕",
        description: "北境雪线的守灯人与观星者。\n带有 <特殊> & \"符号\" 的简介。",
        parent,
    });
    if (!created.ok) throw new Error(`创建测试作品失败：${created.code}`);
    const {id, path: dir} = created.value;

    if (options.withCover !== false) {
        const coverPath = join(dir, "cover.png");
        await writeFile(coverPath, TINY_PNG);
        const identityPath = join(dir, ".nbook", "project.json");
        const identityJson = JSON.parse(await Bun.file(identityPath).text()) as Record<string, unknown>;
        identityJson.cover = "cover.png";
        await writeFile(identityPath, `${JSON.stringify(identityJson, null, 2)}\n`, "utf8");
    }

    // 写入内部私密设定与隐藏文件：绝不能出现在导出结果中。
    await mkdir(join(dir, "lorebook.content"), {recursive: true});
    await writeFile(join(dir, "lorebook.content", "secret-boss.md"), "幕后黑手真名：不可泄露设定_SECRET_LORE_99", "utf8");
    await writeFile(join(dir, ".nbook", "private-session.jsonl"), "SESSION_PRIVATE_TOKEN_88", "utf8");

    const binderDir = join(dir, BINDER_DIR);
    await mkdir(join(binderDir, "sub"), {recursive: true});

    if (options.brokenBinder === true) {
        await writeFile(join(binderDir, "binder.xml"), "<binder><group title=\"断卷\"><chapter id=\"1\"></binder>", "utf8");
        return {id, dir};
    }

    // 注意：binder.xml 的顺序故意写为 2 → 1 → 3 → 4（并含一个空卷），验证导出严格按 binder.xml 而非文件名排序！
    const binderXml = [
        "<?xml version=\"1.0\" encoding=\"UTF-8\"?>",
        "<binder>",
        "  <chapter id=\"2\" title=\"序幕 裂天之夜\"/>",
        "  <group title=\"第一卷 起风 &amp; 破晓\">",
        "    <chapter id=\"1\"/>",
        "    <chapter id=\"3\" title=\"第二章 碎星 &lt;灯塔&gt;\"/>",
        "  </group>",
        "  <group title=\"空卷（尚无章节）\"/>",
        "  <group title=\"第二卷 远岸\">",
        "    <chapter id=\"4\" title=\"第四章 待落笔空章\"/>",
        "  </group>",
        "</binder>",
    ].join("\n");
    await writeFile(join(binderDir, "binder.xml"), binderXml, "utf8");

    // 第 2 章（顶层未分卷）：带 BOM、YAML frontmatter、HTML 注释、行内批注与块级批注。
    const ch2Content = [
        "\uFEFF---",
        "draft_note: PRIVATE_FRONTMATTER_NOTE_77",
        "pov: 守灯人",
        "---",
        "<!-- HTML_INTERNAL_TODO_66：这里以后要改 -->",
        "　　风雪压低了北境的屋檐，<inline-comment id=\"c1\" body=\"PRIVATE_INLINE_BODY_55\">少年拨亮了铜灯</inline-comment>。",
        "",
        "<comment id=\"c2\" body=\"PRIVATE_BLOCK_BODY_44\">",
        "灯芯噼啪响了一声，映出窗外的裂痕。",
        "</comment>",
    ].join("\n");
    await writeFile(join(binderDir, "00002-序幕.md"), ch2Content, "utf8");

    // 第 1 章（文件名给出章名 `第一章 好哥哥真难当`）：含 `<script>`、`&`、`<`、`>`、`&nbsp;`、非法 XML 控制字符 `\x07` 与内部二级标题。
    const ch1Content = [
        "# 场记小标题",
        "",
        "计算条件 `a < b && c > d`，外加危险片段 <script>alert(1)&</script> 与实体&nbsp;间隔\u0007。",
        "",
        options.brokenComment === true
            ? "未闭合的畸形标签 <comment id=\"leak\" body=\"if x > 0: UNCLOSED_SECRET_33\">正文"
            : "正常的第二段，带着 **加粗** 与 *强调*。",
    ].join("\n");
    await writeFile(join(binderDir, "00001-第一章 好哥哥真难当.md"), ch1Content, "utf8");

    // 第 3 章（存放在子文件夹中，同样受活页夹管理）。
    await writeFile(join(binderDir, "sub", "00003-灯塔.md"), "远处的潮声漫过礁石。\n\n星光落在旧历残页上。", "utf8");

    // 未列入 binder.xml 的废弃草稿与隐藏草稿：绝不能进入任何导出文件！
    await writeFile(join(binderDir, "00099-废弃草稿.md"), "UNLISTED_DRAFT_GARBAGE_22", "utf8");
    await writeFile(join(binderDir, ".hidden-note.md"), "HIDDEN_BINDER_NOTE_11", "utf8");

    return {id, dir};
}

function unzipUtf8Map(zipBytes: Uint8Array): Map<string, Uint8Array> {
    const raw = unzipSync(zipBytes);
    return new Map(Object.entries(raw));
}

describe("Spec export.book 输出 1、4 与验收 1：开放贡献点 export.formats", () => {
    it("声明校验器拦截非服务端入口、非法格式 id、重复选项键与悬空 when 引用", () => {
        const validDecl: ExportFormatDeclaration = {
            title: {"zh-CN": "自定义", "en-US": "Custom"},
            summary: {"zh-CN": "摘要", "en-US": "Summary"},
            extension: "json",
            mime: "application/json",
            options: [
                {key: "pretty", kind: "boolean", title: {"zh-CN": "美化", "en-US": "Pretty"}, default: true},
                {
                    key: "indentSize",
                    kind: "choice",
                    title: {"zh-CN": "缩进", "en-US": "Indent"},
                    choices: [
                        {value: "2", title: {"zh-CN": "2 空格", "en-US": "2 spaces"}},
                        {value: "4", title: {"zh-CN": "4 空格", "en-US": "4 spaces"}},
                    ],
                    default: "2",
                    when: {key: "pretty", equals: true},
                },
            ],
        };
        expect(
            validateExportFormatContribution({
                plugin: "acme.custom",
                entry: "server",
                location: "server",
                capability: EXPORT_FORMATS_POINT,
                id: "acme.custom.json",
                declaration: validDecl,
            }),
        ).toBeNull();

        expect(
            validateExportFormatContribution({
                plugin: "acme.custom",
                entry: "browser",
                location: "browser",
                capability: EXPORT_FORMATS_POINT,
                id: "acme.custom.json",
                declaration: validDecl,
            }),
        ).toContain("server entries");

        expect(
            validateExportFormatContribution({
                plugin: "acme.custom",
                entry: "server",
                location: "server",
                capability: EXPORT_FORMATS_POINT,
                id: "BAD_UPPERCASE",
                declaration: validDecl,
            }),
        ).toContain("lowercase");

        expect(
            validateExportFormatContribution({
                plugin: "acme.custom",
                entry: "server",
                location: "server",
                capability: EXPORT_FORMATS_POINT,
                id: "acme.custom.json",
                declaration: {
                    ...validDecl,
                    options: [
                        {key: "a", kind: "boolean", title: {"zh-CN": "甲", "en-US": "A"}, default: false, when: {key: "missing", equals: true}},
                    ],
                },
            }),
        ).toContain("unknown option");
    });

    it("按需激活第 4 种自定义导出格式并动态校验选项；重复格式 id 双双被拒且越权前缀不挤掉合法格式", async () => {
        let lazyActivated = 0;
        const customDeclaration: ExportFormatDeclaration = {
            title: {"zh-CN": "投稿 JSON 包", "en-US": "Submission JSON Bundle"},
            summary: {"zh-CN": "面向第三方投稿系统的结构化包", "en-US": "Structured JSON payload for submission"},
            extension: "json",
            mime: "application/json; charset=utf-8",
            icon: "i-lucide-braces",
            order: 15,
            options: [
                {key: "includeWords", kind: "boolean", title: {"zh-CN": "附字数", "en-US": "Include words"}, default: true},
                {
                    key: "platform",
                    kind: "choice",
                    title: {"zh-CN": "目标渠道", "en-US": "Channel"},
                    choices: [
                        {value: "web", title: {"zh-CN": "网文站", "en-US": "Web"}},
                        {value: "print", title: {"zh-CN": "出版稿", "en-US": "Print"}},
                    ],
                    default: "web",
                },
            ],
        };
        const customImpl: ExportFormatImplementation = {
            generate: ({book, chapters, options}) => ({
                fileName: `${book.title}/../投稿包.json`,
                mime: "application/json; charset=utf-8",
                bytes: new TextEncoder().encode(
                    JSON.stringify({
                        title: book.title,
                        author: book.author,
                        options,
                        chapters: chapters.map((ch) => ({
                            id: ch.id,
                            title: ch.title,
                            ...(options.includeWords === true ? {words: ch.words} : {}),
                        })),
                    }),
                ),
            }),
        };

        const lazyCustomPlugin: PluginDefinition = {
            id: "acme.submission",
            entries: [
                defineEntry({
                    id: "server",
                    location: "server",
                    // 不随启动激活：验证 prepare / download 触发 onExportFormats:use 按需拉起提供方。
                    activationEvents: [ON_EXPORT_FORMATS],
                    contributions: [{capability: EXPORT_FORMATS_POINT, id: "acme.submission.bundle", declaration: customDeclaration}],
                    activate: () => {
                        lazyActivated += 1;
                        return {contributions: {[EXPORT_FORMATS_POINT]: {"acme.submission.bundle": customImpl}}};
                    },
                }),
            ],
        };

        // `dup` 与 `dup.sub` 对 `dup.sub.clash` 都满足前缀规则，内核将两条都按 duplicate-contribution 拒绝；
        // `squatter` 越权声明 `acme.submission.bundle` 只会自身因前缀不合被拒，不挤掉合法的 `acme.submission.bundle`。
        const dupA: PluginDefinition = {
            id: "dup",
            entries: [
                defineEntry({
                    id: "server",
                    location: "server",
                    activationEvents: ["onStartup"],
                    contributions: [{capability: EXPORT_FORMATS_POINT, id: "dup.sub.clash", declaration: {...customDeclaration, order: 50}}],
                    activate: () => ({contributions: {[EXPORT_FORMATS_POINT]: {"dup.sub.clash": customImpl}}}),
                }),
            ],
        };
        const dupB: PluginDefinition = {
            id: "dup.sub",
            entries: [
                defineEntry({
                    id: "server",
                    location: "server",
                    activationEvents: ["onStartup"],
                    contributions: [{capability: EXPORT_FORMATS_POINT, id: "dup.sub.clash", declaration: {...customDeclaration, order: 51}}],
                    activate: () => ({contributions: {[EXPORT_FORMATS_POINT]: {"dup.sub.clash": customImpl}}}),
                }),
            ],
        };
        const squatter: PluginDefinition = {
            id: "squatter",
            entries: [
                defineEntry({
                    id: "server",
                    location: "server",
                    activationEvents: ["onStartup"],
                    contributions: [{capability: EXPORT_FORMATS_POINT, id: "acme.submission.bundle", declaration: {...customDeclaration, order: 1}}],
                    activate: () => ({contributions: {[EXPORT_FORMATS_POINT]: {"acme.submission.bundle": customImpl}}}),
                }),
            ],
        };

        const world = await createExportWorld([lazyCustomPlugin, dupA, dupB, squatter]);
        const sample = await createSampleBook(world);

        // prepare 调用前按需插件尚未激活。
        expect(lazyActivated).toBe(0);

        const prepared = await world.exportClient.prepare({projectId: sample.id});
        expect(prepared.ok).toBe(true);
        if (!prepared.ok) return;

        expect(lazyActivated).toBe(1);
        // order: epub(10) -> acme.submission.bundle(15) -> txt(20) -> markdown(30)；重复的 dup.sub.clash 不出现！
        expect(prepared.value.formats.map((f) => f.id)).toEqual([
            "nbook.export.epub",
            "acme.submission.bundle",
            "nbook.export.txt",
            "nbook.export.markdown",
        ]);

        // 非法选项值被 400 invalid-options 拦截。
        const badRes = await world.postDownload({
            projectId: sample.id,
            formatId: "acme.submission.bundle",
            chapterIds: ["2", "1"],
            options: {platform: "non-existent"},
        });
        expect(badRes.status).toBe(400);
        expect(await badRes.json()).toMatchObject({code: "invalid-options"});

        // 合法请求补齐默认 includeWords=true、覆盖 platform="print"，并净化文件名中的 `../`！
        const okRes = await world.postDownload({
            projectId: sample.id,
            formatId: "acme.submission.bundle",
            // 故意按逆序传入 ["1", "2"]，验证服务端始终按真实 binder.xml 顺序（2 在前、1 在后）输出！
            chapterIds: ["1", "2"],
            author: "北境守灯人",
            options: {platform: "print"},
        });
        expect(okRes.status).toBe(200);
        const downloadedName = parseDownloadFileName(okRes.headers, "json");
        expect(downloadedName).not.toContain("..");
        expect(downloadedName).not.toContain("/");
        expect(downloadedName.endsWith(".json")).toBe(true);

        const payload = JSON.parse(await okRes.text()) as {
            title: string;
            author: string;
            options: Record<string, unknown>;
            chapters: Array<{id: string; title: string; words: number}>;
        };
        expect(payload.title).toBe("星瑕");
        expect(payload.author).toBe("北境守灯人");
        expect(payload.options).toEqual({includeWords: true, platform: "print"});
        expect(payload.chapters.map((ch) => ch.id)).toEqual(["2", "1"]);
    });

    it("未知作品、未知格式、空章节筛选与生成器抛错分别返回对应失败码，不拖垮内置格式", async () => {
        const crashingPlugin: PluginDefinition = {
            id: "acme.broken",
            entries: [
                defineEntry({
                    id: "server",
                    location: "server",
                    activationEvents: [ON_EXPORT_FORMATS],
                    contributions: [
                        {
                            capability: EXPORT_FORMATS_POINT,
                            id: "acme.broken.crash",
                            declaration: {
                                title: {"zh-CN": "故障格式", "en-US": "Broken Format"},
                                summary: {"zh-CN": "测试异常隔离", "en-US": "Fault isolation test"},
                                extension: "bin",
                                mime: "application/octet-stream",
                            },
                        },
                        {
                            capability: EXPORT_FORMATS_POINT,
                            id: "acme.broken.bad-mime",
                            declaration: {
                                title: {"zh-CN": "脏头格式", "en-US": "Bad Header Format"},
                                summary: {"zh-CN": "测试非法响应头", "en-US": "Invalid MIME test"},
                                extension: "bin",
                                mime: "application/octet-stream",
                            },
                        },
                    ],
                    activate: () => ({
                        contributions: {
                            [EXPORT_FORMATS_POINT]: {
                                "acme.broken.crash": {
                                    generate: () => {
                                        throw new Error("disk full in third-party plugin");
                                    },
                                },
                                "acme.broken.bad-mime": {
                                    generate: () => ({
                                        fileName: "   .bin",
                                        mime: "text/plain\r\nX-Injected: evil",
                                        bytes: new Uint8Array([1, 2, 3]),
                                    }),
                                },
                            },
                        },
                    }),
                }),
            ],
        };

        const world = await createExportWorld([crashingPlugin]);
        const sample = await createSampleBook(world);

        expect(await world.exportClient.prepare({projectId: "00000000-0000-4000-8000-000000000000"})).toMatchObject({
            ok: false,
            code: "unknown-project",
        });

        const unknownProjRes = await world.postDownload({
            projectId: "00000000-0000-4000-8000-000000000000",
            formatId: "nbook.export.txt",
            chapterIds: ["1"],
        });
        expect(unknownProjRes.status).toBe(404);
        expect(await unknownProjRes.json()).toMatchObject({code: "unknown-project"});

        const unknownFmtRes = await world.postDownload({
            projectId: sample.id,
            formatId: "acme.nonexistent.format",
            chapterIds: ["1"],
        });
        expect(unknownFmtRes.status).toBe(404);
        expect(await unknownFmtRes.json()).toMatchObject({code: "unknown-format"});

        const emptySelRes = await world.postDownload({
            projectId: sample.id,
            formatId: "nbook.export.txt",
            chapterIds: ["999"],
        });
        expect(emptySelRes.status).toBe(400);
        expect(await emptySelRes.json()).toMatchObject({code: "empty-selection"});

        const crashRes = await world.postDownload({
            projectId: sample.id,
            formatId: "acme.broken.crash",
            chapterIds: ["2"],
        });
        expect(crashRes.status).toBe(500);
        expect(await crashRes.json()).toMatchObject({code: "format-failed"});

        // 第三方格式在运行期返回含 CRLF 或语法非法的 MIME 时，同样被拦截为 500 format-failed，不抛未捕获异常或注入响应头。
        const badMimeRes = await world.postDownload({
            projectId: sample.id,
            formatId: "acme.broken.bad-mime",
            chapterIds: ["2"],
        });
        expect(badMimeRes.status).toBe(500);
        expect(badMimeRes.headers.get("x-injected")).toBeNull();
        expect(await badMimeRes.json()).toMatchObject({code: "format-failed"});

        // 第三方格式抛错后，内置 TXT 导出依然完全健康。
        const healthyRes = await world.postDownload({
            projectId: sample.id,
            formatId: "nbook.export.txt",
            chapterIds: ["2"],
        });
        expect(healthyRes.status).toBe(200);
    });
});

describe("Spec export.book 输出 2、3、6、7 与验收 2：TXT / Markdown 与私密内容零泄漏", () => {
    const FORBIDDEN_MARKERS = [
        "SECRET_LORE_99",
        "SESSION_PRIVATE_TOKEN_88",
        "PRIVATE_FRONTMATTER_NOTE_77",
        "HTML_INTERNAL_TODO_66",
        "PRIVATE_INLINE_BODY_55",
        "PRIVATE_BLOCK_BODY_44",
        "UNLISTED_DRAFT_GARBAGE_22",
        "HIDDEN_BINDER_NOTE_11",
        "<comment",
        "<inline-comment",
        ".nbook",
    ];

    function assertZeroPrivateLeak(content: string): void {
        for (const marker of FORBIDDEN_MARKERS) {
            expect(content).not.toContain(marker);
        }
    }

    it("TXT 单文件与按卷章拆分 ZIP：全角缩进不重复叠加、智能卷章序号不重复、空卷自动跳过、零私密泄漏", async () => {
        const world = await createExportWorld();
        const sample = await createSampleBook(world);

        const prepared = await world.exportClient.prepare({projectId: sample.id});
        expect(prepared.ok).toBe(true);
        if (!prepared.ok) return;

        // 空卷不在非空分卷大纲里制造幽灵章节，大纲顺序严格为 [2] -> [1, 3] -> [4(空章)]。
        expect(prepared.value.volumes.map((v) => ({title: v.title, ids: v.chapters.map((c) => c.id)}))).toEqual([
            {title: null, ids: ["2"]},
            {title: "第一卷 起风 & 破晓", ids: ["1", "3"]},
            {title: "第二卷 远岸", ids: ["4"]},
        ]);
        expect(prepared.value.book.hasCover).toBe(true);

        // 1) 单文件 TXT
        const singleRes = await world.postDownload({
            projectId: sample.id,
            formatId: "nbook.export.txt",
            chapterIds: ["2", "1", "3", "4"],
            author: "守灯人",
            options: {packaging: "single", indent: true, blankLine: true, headingFormat: "numbered", titlePage: true},
        } satisfies ExportDownloadRequest);
        expect(singleRes.status).toBe(200);
        expect(parseDownloadFileName(singleRes.headers, "txt")).toBe("星瑕.txt");
        const txt = utf8Decoder.decode(new Uint8Array(await singleRes.arrayBuffer()));

        assertZeroPrivateLeak(txt);
        expect(txt).toContain("《星瑕》");
        expect(txt).toContain("作者：守灯人");
        // 原文已有全角双空格缩进的段落不会变成四个全角空格！
        expect(txt).toContain("\n　　风雪压低了北境的屋檐，少年拨亮了铜灯。");
        expect(txt).not.toContain("　　　　风雪");
        // 块级批注包裹的正文保留，批注属性被剥离。
        expect(txt).toContain("　　灯芯噼啪响了一声，映出窗外的裂痕。");
        // 原标题已带“第一卷”“第一章”“第二章”“第四章”的不重复冠以“第1卷 第一卷”或“第2章 第一章”！
        expect(txt).toContain("第一卷 起风 & 破晓");
        expect(txt).not.toContain("第1卷 第一卷");
        expect(txt).toContain("第一章 好哥哥真难当");
        expect(txt).not.toContain("第2章 第一章");
        // 真实顺序：序幕(id=2) 先于 第一章(id=1) 先于 第二章(id=3)。
        expect(txt.indexOf("序幕 裂天之夜")).toBeLessThan(txt.indexOf("第一章 好哥哥真难当"));
        expect(txt.indexOf("第一章 好哥哥真难当")).toBeLessThan(txt.indexOf("第二章 碎星 <灯塔>"));

        // 2) 分卷分章打包 ZIP（仅选定第 1、3 章范围筛选）
        const zipRes = await world.postDownload({
            projectId: sample.id,
            formatId: "nbook.export.txt",
            chapterIds: ["1", "3"],
            author: "守灯人",
            options: {packaging: "split-zip", indent: false, blankLine: false, headingFormat: "plain", titlePage: true},
        } satisfies ExportDownloadRequest);
        expect(zipRes.status).toBe(200);
        expect(zipRes.headers.get("content-type")).toBe("application/zip");
        expect(parseDownloadFileName(zipRes.headers, "zip")).toBe("星瑕-txt.zip");

        const entries = unzipUtf8Map(new Uint8Array(await zipRes.arrayBuffer()));
        const paths = [...entries.keys()].sort();
        expect(paths[0]).toBe("00-书籍信息.txt");
        // 只选了第 1、3 章，第 2 章与第 4 章不在归档中；文件名里的 `<灯塔>` 非法字符被安全净化。
        expect(paths).toHaveLength(3);
        expect(paths.every((p) => !p.includes("<") && !p.includes(">"))).toBe(true);
        for (const bytes of entries.values()) {
            assertZeroPrivateLeak(utf8Decoder.decode(bytes));
        }
    });

    it("Markdown 单文件（Frontmatter + TOC + 标题自动降级）与结构化目录 ZIP（含 README.md 索引）", async () => {
        const world = await createExportWorld();
        const sample = await createSampleBook(world);

        // 1) 单文件 Markdown
        const singleRes = await world.postDownload({
            projectId: sample.id,
            formatId: "nbook.export.markdown",
            chapterIds: ["2", "1", "3"],
            author: "观星者",
            options: {packaging: "single", headerStyle: "frontmatter-toc"},
        } satisfies ExportDownloadRequest);
        expect(singleRes.status).toBe(200);
        expect(parseDownloadFileName(singleRes.headers, "md")).toBe("星瑕.md");
        const md = utf8Decoder.decode(new Uint8Array(await singleRes.arrayBuffer()));

        assertZeroPrivateLeak(md);
        expect(md.startsWith("---\ntitle: \"星瑕\"\nauthor: \"观星者\"")).toBe(true);
        expect(md).toContain("## 目录");
        expect(md).toContain("[第一章 好哥哥真难当](#chapter-2)");
        // 有分卷时分卷为 ##，分卷下的章为 ###，第 1 章内部原本的 `# 场记小标题` 自动下移到 `#### 场记小标题`！
        expect(md).toContain("## 第一卷 起风 & 破晓");
        expect(md).toContain("### 第一章 好哥哥真难当");
        expect(md).toContain("#### 场记小标题");

        // 2) 分卷目录打包 ZIP
        const zipRes = await world.postDownload({
            projectId: sample.id,
            formatId: "nbook.export.markdown",
            chapterIds: ["2", "1", "3"],
            author: "观星者",
            options: {packaging: "split-zip"},
        } satisfies ExportDownloadRequest);
        expect(zipRes.status).toBe(200);
        const entries = unzipUtf8Map(new Uint8Array(await zipRes.arrayBuffer()));
        expect(entries.has("README.md")).toBe(true);
        const readme = utf8Decoder.decode(entries.get("README.md")!);
        expect(readme).toContain("# 星瑕");
        expect(readme).toContain("## 目录");
        // 顶层无卷章节平铺在根下，第一卷章节位于 01-... 子目录下。
        const mdFiles = [...entries.keys()].filter((name) => name !== "README.md").sort();
        expect(mdFiles).toHaveLength(3);
        expect(mdFiles.some((name) => !name.includes("/") && name.startsWith("001-") && name.includes("序幕"))).toBe(true);
        expect(mdFiles.some((name) => name.startsWith("01-") && name.includes("/002-"))).toBe(true);
        for (const bytes of entries.values()) {
            assertZeroPrivateLeak(utf8Decoder.decode(bytes));
        }
    });

    it("损坏的 binder.xml 返回 binder-invalid；畸形未闭合批注残片触发失败关闭或彻底剥离，绝不泄漏属性", async () => {
        const world = await createExportWorld();
        const brokenBinderBook = await createSampleBook(world, {brokenBinder: true});
        const prepBroken = await world.exportClient.prepare({projectId: brokenBinderBook.id});
        expect(prepBroken).toMatchObject({ok: false, code: "binder-invalid"});

        const brokenCommentBook = await createSampleBook(world, {brokenComment: true});
        const res = await world.postDownload({
            projectId: brokenCommentBook.id,
            formatId: "nbook.export.txt",
            chapterIds: ["1"],
        });
        expect(res.status).toBe(422);
        expect(await res.json()).toMatchObject({code: "private-note-leak"});
    });

    it("缩进段落/代码块批注零泄漏、HTML 注释边界（未闭合/行内包裹/双注释夹正文）、YAML Frontmatter 尾空格与流式语法，以及转义字面量 \\<comment> 正常导出", async () => {
        const world = await createExportWorld();
        const parent = join(tmp, "books-edge-sanitization");
        await mkdir(parent, {recursive: true});

        const created = await world.projectsClient.create({
            title: "边界净化样本",
            parent,
        });
        expect(created.ok).toBe(true);
        if (!created.ok) return;
        const {id: projectId, path: dir} = created.value;
        const binderDir = join(dir, BINDER_DIR);
        await mkdir(binderDir, {recursive: true});

        await writeFile(
            join(binderDir, "binder.xml"),
            [
                `<?xml version="1.0" encoding="UTF-8"?>`,
                `<binder>`,
                `  <chapter id="1" title="第一章 缩进与多态注释"/>`,
                `  <chapter id="2" title="第二章 场景分割线与转义字面量"/>`,
                `  <chapter id="3" title="第三章 围栏代码夹带批注"/>`,
                `  <chapter id="4" title="第四章 行内代码夹带批注"/>`,
                `  <chapter id="5" title="第五章 缩进段未闭合批注"/>`,
                `</binder>`,
            ].join("\n"),
            "utf8",
        );

        // 第 1 章：
        // - Frontmatter 带闭合行尾空格 + 流式多行数组；
        // - 段首 Tab 与 4 空格缩进段落内含合法闭合批注；
        // - 同行双 HTML 注释夹带加粗公开正文 + 行内 <span> 包裹 HTML 注释 + 文末未闭合 `<!--` 备忘。
        await writeFile(
            join(binderDir, "00001-第一章.md"),
            [
                "---  ",
                "draft_note: PRIVATE_FM_TRAILING_SPACE_111",
                "tags: [",
                "  \"悬疑\",",
                "  \"PRIVATE_FLOW_TAG_222\"",
                "]",
                "---   ",
                "\t风雪压低了屋檐，<inline-comment id=\"c1\" body=\"PRIVATE_TAB_SECRET_999\">少年拨亮了铜灯</inline-comment>。",
                "",
                "    <comment id=\"c2\" body=\"PRIVATE_4SP_SECRET_888\">",
                "    四空格缩进里的公开台词。",
                "    </comment>",
                "",
                "<!-- 备忘A_PRIVATE_333 --> 这一句 **加粗** 公开正文绝不丢失 <!-- 备忘B_PRIVATE_444 -->",
                "",
                "前缀 <span><!-- PRIVATE_SPAN_COMMENT_555 -->公开词</span> 结尾。",
                "",
                "<!-- PRIVATE_UNCLOSED_HTML_TODO_666: 凶手其实是老管家",
                "未闭合注释后面的草稿备忘同样不能泄出",
            ].join("\n"),
            "utf8",
        );

        // 第 2 章：正文开头使用 `---` 场景分割线（不是 YAML 映射对象，绝不能误删），且含合法转义字面量 `\<comment>` 与 `&lt;comment&gt;`
        await writeFile(
            join(binderDir, "00002-第二章.md"),
            [
                "---",
                "开场白：北境的雪没有停。",
                "---",
                "正文中讨论标签字面量 \\<comment>、\\<inline-comment> 与实体 &lt;comment&gt;。",
            ].join("\n"),
            "utf8",
        );

        // 第 3、4、5 章：围栏代码、行内代码及缩进段落内的未认领/未闭合 `<comment` 均须 422 失败关闭
        await writeFile(
            join(binderDir, "00003-第三章.md"),
            "```md\n<comment id=\"f1\" body=\"FENCE_SECRET_777\">代码围栏</comment>\n```\n",
            "utf8",
        );
        await writeFile(
            join(binderDir, "00004-第四章.md"),
            "示例 `<inline-comment id=\"s1\" body=\"CODESPAN_SECRET_778\">x</inline-comment>` 结束。\n",
            "utf8",
        );
        await writeFile(
            join(binderDir, "00005-第五章.md"),
            "\t缩进未闭合 <inline-comment id=\"u1\" body=\"UNCLOSED_TAB_779\">正文\n",
            "utf8",
        );

        // 另校验 `...` 结束符的 YAML Frontmatter 与字数一致性
        const dotsSanitized = sanitizeChapterMarkdown("---\nsecret: PRIVATE_DOTS_FM\n...\t\n公开正文。");
        expect(dotsSanitized.paragraphs).toEqual(["公开正文。"]);
        expect(dotsSanitized.words).toBe(4);

        const prepared = await world.exportClient.prepare({projectId});
        expect(prepared.ok).toBe(true);
        if (!prepared.ok) return;
        const ch1OutlineWords = prepared.value.volumes[0]!.chapters.find((c) => c.id === "1")!.words;
        expect(ch1OutlineWords).toBeGreaterThan(20);

        // 导出第 1、2 章到 TXT、Markdown 与 EPUB 3：全部 200 成功，公开正文完整保留，私密标记零出现！
        const leakedTokens = [
            "PRIVATE_FM_TRAILING_SPACE_111",
            "PRIVATE_FLOW_TAG_222",
            "PRIVATE_TAB_SECRET_999",
            "PRIVATE_4SP_SECRET_888",
            "备忘A_PRIVATE_333",
            "备忘B_PRIVATE_444",
            "PRIVATE_SPAN_COMMENT_555",
            "PRIVATE_UNCLOSED_HTML_TODO_666",
            "凶手其实是老管家",
        ];

        const txtRes = await world.postDownload({
            projectId,
            formatId: "nbook.export.txt",
            chapterIds: ["1", "2"],
        });
        expect(txtRes.status).toBe(200);
        const txtOut = await txtRes.text();
        for (const secret of leakedTokens) expect(txtOut).not.toContain(secret);
        expect(txtOut).toContain("风雪压低了屋檐，少年拨亮了铜灯。");
        expect(txtOut).toContain("四空格缩进里的公开台词。");
        expect(txtOut).toContain("这一句 加粗 公开正文绝不丢失");
        expect(txtOut).toContain("公开词");
        expect(txtOut).toContain("开场白：北境的雪没有停。");
        expect(txtOut).toContain("正文中讨论标签字面量 <comment>、<inline-comment> 与实体 <comment>。");

        const mdRes = await world.postDownload({
            projectId,
            formatId: "nbook.export.markdown",
            chapterIds: ["1", "2"],
        });
        expect(mdRes.status).toBe(200);
        const mdOut = await mdRes.text();
        for (const secret of leakedTokens) expect(mdOut).not.toContain(secret);
        expect(mdOut).toContain("这一句 **加粗** 公开正文绝不丢失");
        expect(mdOut).toContain("开场白：北境的雪没有停。");
        expect(mdOut).toContain("\\<comment>、\\<inline-comment> 与实体 \\<comment>");

        const epubRes = await world.postDownload({
            projectId,
            formatId: "nbook.export.epub",
            chapterIds: ["1", "2"],
        });
        expect(epubRes.status).toBe(200);
        const epubMap = unzipUtf8Map(new Uint8Array(await epubRes.arrayBuffer()));
        for (const [entryPath, bytes] of epubMap.entries()) {
            const text = utf8Decoder.decode(bytes);
            for (const secret of leakedTokens) expect(text).not.toContain(secret);
            if (entryPath.endsWith(".xhtml") || entryPath.endsWith(".opf") || entryPath.endsWith(".ncx")) {
                expect(XMLValidator.validate(text)).toBe(true);
            }
        }
        const epubCh1 = utf8Decoder.decode(epubMap.get("OEBPS/text/ch-0001.xhtml")!);
        const epubCh2 = utf8Decoder.decode(epubMap.get("OEBPS/text/ch-0002.xhtml")!);
        expect(epubCh1).toContain("<strong>加粗</strong>");
        expect(epubCh2).toContain("&lt;comment&gt;、&lt;inline-comment&gt; 与实体 &lt;comment&gt;");

        // 第 3、4、5 章均按 422 private-note-leak 失败关闭
        for (const badId of ["3", "4", "5"]) {
            const badRes = await world.postDownload({
                projectId,
                formatId: "nbook.export.txt",
                chapterIds: [badId],
            });
            expect(badRes.status).toBe(422);
            expect(await badRes.json()).toMatchObject({code: "private-note-leak"});
        }
    });

    it.skipIf(process.platform === "win32")(
        "超过 10 MB 的超大封面在 stat 阶段即被排除，且指向作品目录外的活页夹软链按 binder-invalid 拒绝读取",
        async () => {
            const world = await createExportWorld();
            const sample = await createSampleBook(world, {withCover: true});

            // 将封面扩展为超过 10 MB 的稀疏文件（保留头部合法 PNG 魔数）
            await truncate(join(sample.dir, "cover.png"), 10 * 1024 * 1024 + 64);
            const prepOversize = await world.exportClient.prepare({projectId: sample.id});
            expect(prepOversize.ok).toBe(true);
            if (prepOversize.ok) {
                expect(prepOversize.value.book.hasCover).toBe(false);
            }

            // 将 manuscripts.binder 替换为指向作品根目录外的符号链接
            const outsideDir = join(tmp, "outside-secret-binder");
            await mkdir(outsideDir, {recursive: true});
            await writeFile(join(outsideDir, "binder.xml"), "<binder><chapter id=\"1\" title=\"越界章\"/></binder>", "utf8");
            await writeFile(join(outsideDir, "00001-越界章.md"), "OUTSIDE_PROJECT_SECRET", "utf8");

            await rm(join(sample.dir, BINDER_DIR), {recursive: true, force: true});
            await symlink(outsideDir, join(sample.dir, BINDER_DIR));

            const prepEscaped = await world.exportClient.prepare({projectId: sample.id});
            expect(prepEscaped).toMatchObject({ok: false, code: "binder-invalid"});

            const dlEscaped = await world.postDownload({
                projectId: sample.id,
                formatId: "nbook.export.txt",
                chapterIds: ["1"],
            });
            expect(dlEscaped.status).toBe(422);
            expect(await dlEscaped.json()).toMatchObject({code: "binder-invalid"});
        },
    );
});

describe("Spec export.book 输出 5 与验收 3：EPUB 3 深度结构与 XML 校验", () => {
    it("真实解包校验 mimetype 偏移 0 无压缩无扩展头、OPF/Nav/NCX/CSS/封面嵌入，且全部含 <script>/&/< 的章节 XHTML 通过严格 XML 语法校验", async () => {
        const world = await createExportWorld();
        const sample = await createSampleBook(world, {withCover: true});

        const res = await world.postDownload({
            projectId: sample.id,
            formatId: "nbook.export.epub",
            chapterIds: ["2", "1", "3", "4"],
            author: "北境守灯人",
            options: {
                paragraphIndent: true,
                includeCover: true,
                includeTitlePage: true,
                volumePages: true,
            },
        } satisfies ExportDownloadRequest);
        expect(res.status).toBe(200);
        expect(res.headers.get("content-type")).toBe("application/epub+zip");
        expect(parseDownloadFileName(res.headers, "epub")).toBe("星瑕.epub");

        const epubBytes = new Uint8Array(await res.arrayBuffer());
        const view = new DataView(epubBytes.buffer, epubBytes.byteOffset, epubBytes.byteLength);

        // 1) OCF 3.3 二进制头部硬校验：
        // Local file header signature = 0x04034b50 ("PK\x03\x04")
        expect(view.getUint32(0, true)).toBe(0x04034b50);
        // Compression method (offset 8, uint16) === 0 (Store 无压缩)
        expect(view.getUint16(8, true)).toBe(0);
        // Filename length (offset 26, uint16) === 8 ("mimetype")
        expect(view.getUint16(26, true)).toBe(8);
        // Extra field length (offset 28, uint16) === 0（EPUBCheck 硬性规定！）
        expect(view.getUint16(28, true)).toBe(0);
        // Bytes 30..38 === "mimetype"
        expect(utf8Decoder.decode(epubBytes.subarray(30, 38))).toBe("mimetype");
        // Bytes 38..58 === "application/epub+zip"（未压缩原文直接紧跟文件名）
        expect(utf8Decoder.decode(epubBytes.subarray(38, 58))).toBe("application/epub+zip");

        // 2) 使用第三方库 fflate 完整解包校验所有条目
        const archive = unzipUtf8Map(epubBytes);
        expect(utf8Decoder.decode(archive.get("mimetype")!)).toBe("application/epub+zip");
        expect(archive.has("META-INF/container.xml")).toBe(true);
        expect(archive.has("OEBPS/content.opf")).toBe(true);
        expect(archive.has("OEBPS/nav.xhtml")).toBe(true);
        expect(archive.has("OEBPS/toc.ncx")).toBe(true);
        expect(archive.has("OEBPS/styles/book.css")).toBe(true);
        expect(archive.has("OEBPS/images/cover.png")).toBe(true);
        expect(archive.get("OEBPS/images/cover.png")).toEqual(TINY_PNG);
        expect(archive.has("OEBPS/text/cover.xhtml")).toBe(true);
        expect(archive.has("OEBPS/text/titlepage.xhtml")).toBe(true);

        // 3) 对归档内每一个 .xml / .opf / .ncx / .xhtml 文件执行严格 XML 语法校验！
        const xmlExtensions = [".xml", ".opf", ".ncx", ".xhtml"];
        const xmlEntries = [...archive.entries()].filter(([path]) => xmlExtensions.some((ext) => path.endsWith(ext)));
        expect(xmlEntries.length).toBeGreaterThanOrEqual(10);

        for (const [path, bytes] of xmlEntries) {
            const xmlText = utf8Decoder.decode(bytes);
            // 不得残留 XML 1.0 非法控制字符（如第 1 章注入的 \x07）或未声明 HTML 实体 `&nbsp;`
            expect(xmlText.includes("\u0007")).toBe(false);
            expect(xmlText.includes("&nbsp;")).toBe(false);
            // 不得含有任何私密批注或内部标记
            expect(xmlText).not.toContain("PRIVATE_");
            expect(xmlText).not.toContain("UNLISTED_DRAFT");
            expect(xmlText).not.toContain("<comment");

            const valid = XMLValidator.validate(xmlText);
            if (valid !== true) {
                throw new Error(`EPUB 条目 ${path} XML 校验失败：${JSON.stringify(valid.err)}`);
            }
        }

        // 4) 核查 container.xml -> content.opf manifest & spine 引用完整性，以及 `<script>alert(1)&</script>` 转义
        const parser = new XMLParser({ignoreAttributes: false, attributeNamePrefix: "@_"});
        const containerDoc = parser.parse(utf8Decoder.decode(archive.get("META-INF/container.xml")!)) as {
            container: {rootfiles: {rootfile: {"@_full-path": string}}};
        };
        expect(containerDoc.container.rootfiles.rootfile["@_full-path"]).toBe("OEBPS/content.opf");

        const opfText = utf8Decoder.decode(archive.get("OEBPS/content.opf")!);
        expect(opfText).toContain("<dc:title>星瑕</dc:title>");
        expect(opfText).toContain("<dc:creator>北境守灯人</dc:creator>");
        expect(opfText).toContain("properties=\"cover-image\"");
        expect(opfText).toContain("properties=\"nav\"");

        // 第 1 章（本次导出序号为 2，对应 ch-0002.xhtml）必须将 `<script>alert(1)&</script>` 与 `a < b && c > d` 安全转义！
        const ch2Xhtml = utf8Decoder.decode(archive.get("OEBPS/text/ch-0002.xhtml")!);
        expect(ch2Xhtml).toContain("第一章 好哥哥真难当");
        expect(ch2Xhtml).not.toContain("<script>");
        expect(ch2Xhtml).toContain("&lt;script&gt;alert(1)&amp;&lt;/script&gt;");
        expect(ch2Xhtml).toContain("a &lt; b &amp;&amp; c &gt; d");

        // nav.xhtml 反映中文卷名（含 `&` 转义）与章名（含 `<灯塔>` 转义）
        const navXhtml = utf8Decoder.decode(archive.get("OEBPS/nav.xhtml")!);
        expect(navXhtml).toContain("第一卷 起风 &amp; 破晓");
        expect(navXhtml).toContain("第二章 碎星 &lt;灯塔&gt;");

        // 5) 关闭 volumePages（不生成独立分卷扉页）时，toc.ncx 中指向同一章节 XHTML 的卷节点与首章节点必须共用同一 playOrder
        const noVolPagesRes = await world.postDownload({
            projectId: sample.id,
            formatId: "nbook.export.epub",
            chapterIds: ["2", "1", "3", "4"],
            options: {volumePages: false, includeTitlePage: true},
        } satisfies ExportDownloadRequest);
        expect(noVolPagesRes.status).toBe(200);
        const noVolArchive = unzipUtf8Map(new Uint8Array(await noVolPagesRes.arrayBuffer()));
        const ncxText = utf8Decoder.decode(noVolArchive.get("OEBPS/toc.ncx")!);
        expect(XMLValidator.validate(ncxText)).toBe(true);

        const ncxDoc = parser.parse(ncxText) as {ncx: {navMap: {navPoint: unknown}}};
        const orderBySrc = new Map<string, string>();
        const walkNavPoints = (node: unknown): void => {
            if (Array.isArray(node)) {
                for (const child of node) walkNavPoints(child);
                return;
            }
            if (node === null || typeof node !== "object") return;
            const rec = node as {"@_playOrder"?: string; content?: {"@_src"?: string}; navPoint?: unknown};
            const order = rec["@_playOrder"];
            const src = rec.content?.["@_src"];
            if (order !== undefined && src !== undefined) {
                const existing = orderBySrc.get(src);
                if (existing !== undefined) {
                    expect(order).toBe(existing);
                } else {
                    orderBySrc.set(src, order);
                }
            }
            if (rec.navPoint !== undefined) walkNavPoints(rec.navPoint);
        };
        walkNavPoints(ncxDoc.ncx.navMap.navPoint);
        const distinctOrders = [...new Set(orderBySrc.values())].map(Number);
        expect(distinctOrders).toEqual(distinctOrders.map((_, idx) => idx + 1));
    });
});

describe("Spec export.book 输出 8、9、11：前端控制器、脏文档落盘与工具函数", () => {
    it("activeChapterIdOfAddress 识别活页夹下的章节文件，拒绝非活页夹或非法地址", () => {
        expect(activeChapterIdOfAddress("project://manuscripts.binder/00001-好哥哥真难当.md")).toBe("1");
        expect(activeChapterIdOfAddress("project://manuscripts.binder/第一卷/00012-碎星.md")).toBe("12");
        expect(activeChapterIdOfAddress("project://manuscripts.binder/binder.xml")).toBeNull();
        expect(activeChapterIdOfAddress("project://lorebook.content/hero.md")).toBeNull();
        expect(activeChapterIdOfAddress("")).toBeNull();
    });

    it("formatExportBytes 与 parseDownloadFileName 准确格式化大小并解析 RFC 5987 响应头", () => {
        expect(formatExportBytes(0)).toBe("0 B");
        expect(formatExportBytes(980)).toBe("980 B");
        expect(formatExportBytes(43_622)).toBe("42.6 KB");
        expect(formatExportBytes(2 * 1024 * 1024)).toBe("2.0 MB");

        const headers = new Headers({
            "content-disposition": "attachment; filename=\"book.epub\"; filename*=UTF-8''%E6%98%9F%E7%91%95.epub",
        });
        expect(parseDownloadFileName(headers, "epub")).toBe("星瑕.epub");

        // 空主名、纯点号或纯非法字符的文件名按 Spec 回退为 `book.<ext>`，不会拼出 `epub.epub` 或 `txt.txt`
        expect(sanitizeExportFileName(".epub", "epub")).toBe("book.epub");
        expect(sanitizeExportFileName("   .txt", "txt")).toBe("book.txt");
        expect(sanitizeExportFileName("...", "md")).toBe("book.md");
        expect(sanitizeExportFileName("///:**?.epub", "epub")).toBe("book.epub");
    });

    it("导出当前绑定作品前先请求 DocumentCoordinator 保存脏章节；保存失败时阻断导出并提示原因", async () => {
        const world = await createExportWorld();
        const sample = await createSampleBook(world);

        const engine = createHostTextEngine({locale: "zh-CN", strict: true});
        engine.register("nbook.export", exportCatalogs.catalogs, exportCatalogs.source);

        const savedCalls: string[][] = [];
        let blockSave = false;
        const fakeDocuments: DocumentCoordinator = {
            affected: () => [{address: "project://manuscripts.binder/00001-第一章.md", state: "dirty"}],
            begin: async () => ({ok: true, lease: {end: () => undefined}}),
            save: async (addresses) => {
                savedCalls.push([...addresses]);
                return blockSave
                    ? [{address: "project://manuscripts.binder/00001-第一章.md", ok: false, code: "conflict"}]
                    : [{address: "project://manuscripts.binder/00001-第一章.md", ok: true}];
            },
            translate: (_address, token) => token,
            close: () => undefined,
        };

        const prefFormat = ref("");
        const prefAuthor = ref("");
        const savedFiles: Array<{fileName: string; size: number}> = [];

        const controller = createExportController({
            remote: world.exportClient,
            download: async (req) => {
                const res = await world.postDownload(req);
                if (!res.ok) {
                    const body = (await res.json()) as {code: string; detail: string};
                    return {ok: false, code: body.code, detail: body.detail};
                }
                const bytes = new Uint8Array(await res.arrayBuffer());
                return {
                    ok: true,
                    fileName: parseDownloadFileName(res.headers, "epub"),
                    mime: res.headers.get("content-type") ?? "application/octet-stream",
                    bytes,
                };
            },
            saveFile: ({fileName, bytes}) => {
                savedFiles.push({fileName, size: bytes.byteLength});
            },
            text: engine.port,
            preferences: {
                formatId: prefFormat,
                author: prefAuthor,
                remember: (patch) => {
                    if (patch.formatId !== undefined) prefFormat.value = patch.formatId;
                    if (patch.author !== undefined) prefAuthor.value = patch.author;
                },
            },
            boundProjectId: sample.id,
            documents: fakeDocuments,
            activeChapterId: () => "3",
            report: () => undefined,
        });

        await controller.openFor({projectId: sample.id});
        expect(controller.phase.value).toBe("ready");
        expect(controller.currentChapterId.value).toBe("3");
        expect(savedCalls).toEqual([["project://manuscripts.binder"]]);

        // 提交时若编辑器存在冲突保存失败，阻断导出并在状态行给出原因，不产出文件。
        blockSave = true;
        await controller.submit({
            formatId: "nbook.export.epub",
            format: controller.formats.value[0]!,
            chapterIds: ["2", "1"],
            author: "星河笔者",
            options: {},
        });
        expect(savedFiles).toHaveLength(0);
        expect(controller.status.value).toContain("冲突");

        // 冲突解除后再次提交成功，完成状态写入且客户端偏好记住格式与署名。
        blockSave = false;
        await controller.submit({
            formatId: "nbook.export.txt",
            format: controller.formats.value.find((f) => f.id === "nbook.export.txt")!,
            chapterIds: ["2", "1"],
            author: "星河笔者",
            options: {packaging: "single", indent: true, blankLine: true, headingFormat: "numbered", titlePage: true},
        });
        expect(savedFiles).toHaveLength(1);
        expect(savedFiles[0]!.fileName).toBe("星瑕.txt");
        expect(savedFiles[0]!.size).toBeGreaterThan(50);
        expect(controller.completed.value).toMatchObject({fileName: "星瑕.txt"});
        expect(prefFormat.value).toBe("nbook.export.txt");
        expect(prefAuthor.value).toBe("星河笔者");

        controller.dispose();
    });
});
