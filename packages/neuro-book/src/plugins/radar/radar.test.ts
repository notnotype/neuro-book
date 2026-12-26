/**
 * `nbook.radar` 内置插件端到端合同测试（docs/specs/radar/data-layer.md、content-comments-and-corpus.md、analytics-and-tools.md）：
 *
 * 1. 插件边界与资产：仅声明 `server` 与 `browser` 入口（绝无 `project` 入口），配置全部限定在 `user` 层，市场分析 Skill 包通过正式校验；
 * 2. 开放数据源贡献点 `radar.sources`：启动零阻塞懒初始化 SQLite、第三方自定义平台（带自描述 `MetricDescriptor[]` 与 `extraMetrics`）热接入、
 *    重复 `platform` 冲突拒绝与 `radar.source-conflict` 诊断、非回环 CDP 设置拦截、`nbook.tasks` 验证码 `waiting` 状态协同，
 *    以及提供方撤回后历史时序快照与指标描述继续自描述可读；
 * 3. 真实服务端 + 窗口 RPC + 官方 MCP 客户端端到端：8 个 `radar_*` 工具完整挂载、确定性统计、
 *    `≤ 120` 字简介版权截断、高光爆点段落局部上下文投影、`nb-stylelab-corpus-v1` 四表导出与防入 Git 护栏，以及已登记作品 `.nbook/` 零触碰。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {EventEmitter} from "node:events";
import {existsSync} from "node:fs";
import {mkdir, readdir, readFile, rm, stat, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {Client, StreamableHTTPClientTransport} from "@modelcontextprotocol/client";
import type {CallToolResult} from "@modelcontextprotocol/client";
import {buildFetchedChapterPayload, normalizeAuthorName} from "@notnotype/nb-radar";
import type {
    NormalizedRankEntry,
    RadarProviderContext,
    RadarSourceProvider,
    RawCommentInput,
    RawParagraphCommentBundle,
} from "@notnotype/nb-radar";
import type {DiagnosticsStore} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import {readSkillPackage} from "nbook/plugins/agent/backend/skills/package";
import {mcpUrl} from "nbook/plugins/mcp-server/shared/contracts";
import {tasksContract} from "nbook/plugins/tasks/shared/contracts";
import {PROJECT_LIMIT_DEFAULTS} from "nbook/server/config";
import {manifestServerPlugins} from "nbook/server/plugins";
import {createProjectRegistry} from "nbook/server/projects/registry";
import type {RunningServer} from "nbook/server/start";
import {startClaimedServer} from "nbook/server/testing/claimed-server";
import {openTestWindow} from "nbook/server/testing/window-client";
import type {TestWindowClient} from "nbook/server/testing/window-client";

import {createRadarAnalystExtension, executeRadarSlashCommand} from "./backend/guidance";
import {descriptor} from "./plugin";
import {
    RADAR_SOURCES_POINT,
    radarContract,
    radarSettings,
} from "./shared/contracts";
import type {
    MetricDescriptor,
    PlatformCapabilities,
    RadarBoardDescriptor,
    RadarSourceDeclaration,
} from "./shared/contracts";

const SFACG_METRICS: readonly MetricDescriptor[] = [
    {
        key: "fire_coins",
        label: "火券热度",
        unit: "火券",
        format: "compact",
        primary: true,
        metricGroup: "sfacg_fire",
    },
    {
        key: "bookmarks",
        label: "收藏数",
        unit: "藏",
        format: "integer",
        primary: false,
        metricGroup: "sfacg_fav",
    },
];

const SFACG_CAPABILITIES: PlatformCapabilities = {
    boards: "full",
    library: "not_applicable",
    bookDetail: "full",
    toc: "full",
    freeChapterContent: "full",
    vipChapterContent: "auth_cdp_only",
    bookReviews: "full",
    chapterComments: "full",
    paragraphComments: "full",
};

const LONG_INTRO =
    "这是一段专门超过一百二十字上限的作品长简介，用来验证对外开放工具与抽样接口严格执行版权截断投影：少年在星港废墟里捡到一枚刻着旧纪元星图的黄铜怀表，从此卷入横跨十二座浮空城与深海遗迹的漫长旅途，每一座城邦都在争夺最后的以太火种与失落王座，而怀表背面还藏着第三纪元的秘密。";

function createExtSfacgPlugin(options: {
    readonly pluginId?: string;
    readonly platform?: string;
    readonly holdCaptcha?: {
        readonly entered: Promise<void>;
        readonly notifyEntered: () => void;
        readonly release: Promise<void>;
    };
} = {}): PluginDefinition {
    const pluginId = options.pluginId ?? "ext.sfacg";
    const platform = options.platform ?? "ext_sfacg";
    const boardId = `${platform}:fire_rank`;
    const boards: readonly RadarBoardDescriptor[] = [
        {
            boardId,
            platform,
            kind: "sales",
            genderChannel: "mixed",
            label: "轻小说火券月榜",
            metricGroup: "sfacg_fire",
            primaryMetricKey: "fire_coins",
            perGenreCap: null,
            defaultMode: "direct",
            fallbackMode: "cdp",
        },
    ];
    const declaration: RadarSourceDeclaration = {
        platform,
        displayName: "菠萝包扩展源",
        primaryHeatMetric: "fire_coins",
        metrics: [...SFACG_METRICS],
        boards: [...boards],
        capabilities: SFACG_CAPABILITIES,
    };

    const makeEntry = (
        rankPos: number,
        id: string,
        title: string,
        authorRaw: string,
        subCategory: string,
        tags: string[],
        wordCount: number,
        introText: string,
        fireCoins: number,
        bookmarks: number,
    ): NormalizedRankEntry => ({
        boardId,
        subGenreKey: "",
        rankPos,
        primaryMetricKey: "fire_coins",
        primaryMetricValue: fireCoins,
        metricRawText: `${String(fireCoins)} 火券`,
        extraMetrics: {fire_coins: fireCoins, bookmarks},
        work: {
            workUid: `${platform}:${id}`,
            platform,
            platformWorkId: id,
            canonicalWorkId: `${platform}:${id}`,
            title,
            authorRaw,
            authorNorm: normalizeAuthorName(authorRaw),
            genderChannel: "mixed",
            mainCategory: "轻小说",
            subCategory,
            tags,
            stylelabDomain: null,
            serialStatus: "ongoing",
            wordCount,
            chapterCount: 80,
            introText,
            coverUrl: null,
            sourceUrl: `https://book.sfacg.example/Novel/${id}/`,
            latestChapterTitle: "第八十章 星门开启",
            latestUpdatedAt: "2026-12-26",
            extraMetrics: {fire_coins: fireCoins, bookmarks},
        },
    });

    const provider: RadarSourceProvider = {
        platform,
        displayName: declaration.displayName,
        primaryHeatMetric: "fire_coins",
        metrics: SFACG_METRICS,
        boards,
        capabilities: SFACG_CAPABILITIES,
        fetchBoard: async (requestedBoardId, ctx: RadarProviderContext) => {
            if (options.holdCaptcha !== undefined) {
                ctx.onCaptchaWaiting?.({
                    url: "https://book.sfacg.example/verify-human",
                    reason: "simulated human verification challenge",
                });
                options.holdCaptcha.notifyEntered();
                await options.holdCaptcha.release;
                ctx.onCaptchaResolved?.("https://book.sfacg.example/verify-human");
            }
            const entries: readonly NormalizedRankEntry[] = [
                makeEntry(
                    1,
                    "sf1001",
                    "星港怀表与灰烬王座",
                    "白银灯塔 著",
                    "幻想冒险",
                    ["轻小说", "蒸汽朋克", "群像"],
                    240_000,
                    LONG_INTRO,
                    128_000,
                    9_400,
                ),
                makeEntry(
                    2,
                    "sf1002",
                    "深海列车时刻表",
                    "夜航船",
                    "悬疑奇幻",
                    ["轻小说", "悬疑", "列车"],
                    180_000,
                    "每逢满月才停靠海底第七站台的幽灵列车。",
                    96_000,
                    7_200,
                ),
                makeEntry(
                    3,
                    "sf1003",
                    "魔女的炼金账簿",
                    "青铜铃",
                    "日常奇幻",
                    ["轻小说", "日常", "经营"],
                    150_000,
                    "在边境小镇经营炼金药铺的记账日常。",
                    74_000,
                    5_600,
                ),
            ];
            return {
                status: "ok",
                modeUsed: ctx.preferredMode ?? "direct",
                data: {
                    boardId: requestedBoardId,
                    platform,
                    snapshotDate: ctx.snapshotDate,
                    entries,
                    sourceUrl: "https://book.sfacg.example/rank/fire",
                },
                warnings: [],
            };
        },
        fetchToc: async () => ({
            status: "ok",
            modeUsed: "direct",
            data: [
                {
                    chapterId: "ch1",
                    chapterIndex: 1,
                    volumeName: "第一卷 废墟星港",
                    chapterTitle: "第一章 停摆的黄铜怀表",
                    isVip: false,
                    publishedAt: "2026-12-20",
                    wordCount: 1800,
                    sourceUrl: "https://book.sfacg.example/Novel/sf1001/ch1",
                },
            ],
            warnings: [],
        }),
        fetchChapterContent: async (workId, chapterId, opts) => {
            const lines = [
                "星港的雨总带着铁锈与海盐的味道。",
                "「别碰那枚怀表！」老钟表匠压低声音警告道。",
                "少年低头看着掌心逆时针疯转的指针，轻声回答：“它已经走起来了。”",
                "远处第三船坞传来低沉的汽笛声。",
                "雾气沿着石阶一寸寸漫过脚踝。",
                "橱窗里的煤气灯忽然跳动了一下。",
                "巷口走过两队披着黑斗篷的巡夜人。",
                "他把怀表塞进内袋，贴紧滚烫的胸口。",
                "齿轮咬合的轻响在寂静中格外清晰。",
                "屋檐落下的水珠砸在青石板上。",
                "就在秒针归零的刹那，整座浮空城的灯火同时熄灭，怀表背面浮现出一行血红色的倒计时：「距离深海开门还有七分钟。」",
            ];
            const payload = buildFetchedChapterPayload({
                workUid: `${platform}:${workId}`,
                chapterId,
                chapterIndex: opts.chapterIndex ?? 1,
                volumeName: opts.volumeName ?? "第一卷 废墟星港",
                chapterTitle: opts.chapterTitle ?? "第一章 停摆的黄铜怀表",
                isVip: false,
                publishedAt: "2026-12-20",
                bodyText: lines.join("\n"),
                authorPsText: "感谢大家追读，明天中午十二点准时加更！",
                chapterCommentCount: 1,
                nativeParaIds: lines.map((_, idx) => `seg_${String(idx)}`),
            });
            return {
                status: "ok",
                modeUsed: "direct",
                data: payload,
                warnings: [],
            };
        },
        fetchChapterAndParagraphComments: async () => {
            const paragraphBundles: RawParagraphCommentBundle[] = [];
            for (let i = 0; i < 10; i += 1) {
                paragraphBundles.push({
                    paraIndex: i,
                    reportedCommentCount: 2,
                    reportedTotalLikes: 8,
                    reportedReplyCountSum: 0,
                    hasAuthorReply: false,
                    comments: [
                        {
                            rawCommentId: `c_${String(i)}_1`,
                            level: "paragraph",
                            paraIndex: i,
                            paraId: `seg_${String(i)}`,
                            text: "氛围拉满了",
                            likeCount: 5,
                            replyCount: 0,
                            createdAt: "2026-12-20T18:22:11Z",
                        },
                        {
                            rawCommentId: `c_${String(i)}_2`,
                            level: "paragraph",
                            paraIndex: i,
                            paraId: `seg_${String(i)}`,
                            text: "细节真稳",
                            likeCount: 3,
                            replyCount: 0,
                            createdAt: "2026-12-20T19:01:05Z",
                        },
                    ],
                });
            }

            const spikeComments: RawCommentInput[] = [];
            for (let k = 0; k < 80; k += 1) {
                spikeComments.push({
                    rawCommentId: `spike_${String(k)}`,
                    level: "paragraph",
                    paraIndex: 10,
                    paraId: "seg_10",
                    text: k === 0
                        ? "@张三丰 这一段反转起鸡皮疙瘩了！催更群联系 13812345678 或 test_reader@example.com"
                        : `尾段钩子太狠了 #${String(k)}`,
                    likeCount: k < 10 ? 500 - k * 10 : 1,
                    replyCount: k === 15 ? 88 : 1,
                    isAuthorReply: k === 0,
                    createdAt: "2026-12-20T21:45:59Z",
                });
            }
            paragraphBundles.push({
                paraIndex: 10,
                reportedCommentCount: 80,
                reportedTotalLikes: spikeComments.reduce((acc, c) => acc + (c.likeCount ?? 0), 0),
                reportedReplyCountSum: spikeComments.reduce((acc, c) => acc + (c.replyCount ?? 0), 0),
                hasAuthorReply: true,
                comments: spikeComments,
            });

            return {
                status: "ok",
                modeUsed: "direct",
                data: {
                    chapterComments: [
                        {
                            rawCommentId: "chap_cm_1",
                            level: "chapter",
                            text: "@李四 第一章铺垫和结尾断章绝了",
                            likeCount: 120,
                            replyCount: 6,
                            createdAt: "2026-12-20T22:10:00Z",
                        },
                    ],
                    paragraphBundles,
                },
                warnings: [],
            };
        },
        fetchBookReviews: async () => ({
            status: "ok",
            modeUsed: "direct",
            data: [
                {
                    rawCommentId: "rev_1",
                    level: "book_review",
                    text: "@王五 世界观扎实，微信号 vx: secret_user_99 别外传，强烈推荐！",
                    likeCount: 66,
                    replyCount: 4,
                    rating: 5,
                    readerProgressChapters: 12,
                    createdAt: "2026-12-21T10:30:00Z",
                },
            ],
            warnings: [],
        }),
    };

    return {
        id: pluginId,
        entries: [defineEntry({
            id: "server",
            location: "server",
            activationEvents: ["onStartup"],
            contributions: [
                {
                    capability: RADAR_SOURCES_POINT,
                    id: `${pluginId}.source`,
                    declaration,
                },
            ],
            activate: () => ({
                contributions: {
                    [RADAR_SOURCES_POINT]: {
                        [`${pluginId}.source`]: provider,
                    },
                },
            }),
        })],
    };
}

async function listFilesSnapshot(dir: string): Promise<Record<string, string>> {
    const out: Record<string, string> = {};
    async function walk(current: string, prefix: string): Promise<void> {
        const entries = await readdir(current, {withFileTypes: true});
        for (const entry of entries.sort((a, b) => a.name.localeCompare(b.name))) {
            const rel = prefix === "" ? entry.name : `${prefix}/${entry.name}`;
            const full = join(current, entry.name);
            if (entry.isDirectory()) {
                await walk(full, rel);
            } else {
                const st = await stat(full);
                const content = await readFile(full, "utf8");
                out[rel] = `${String(st.size)}:${content}`;
            }
        }
    }
    await walk(dir, "");
    return out;
}

const textOf = (result: CallToolResult): string =>
    result.content.flatMap((part) => (part.type === "text" ? [part.text] : [])).join("\n");

let tmpRoot = "";
const activeServers: RunningServer[] = [];
const activeWindows: TestWindowClient[] = [];
const activeMcpClients: Client[] = [];

beforeAll(async () => {
    tmpRoot = await createTestTmpRoot("neuro-book-radar", "plugin-e2e");
});

afterEach(async () => {
    for (const client of activeMcpClients.splice(0)) {
        await client.close().catch(() => undefined);
    }
    for (const win of activeWindows.splice(0)) {
        win.close();
    }
    for (const srv of activeServers.splice(0)) {
        srv.requestStop("test-cleanup");
        await srv.stopped;
    }
});

afterAll(async () => {
    if (tmpRoot !== "") await rm(tmpRoot, {recursive: true, force: true});
});

async function startRadarServer(
    stateRoot: string,
    extraPlugins: readonly PluginDefinition[] = [],
): Promise<{readonly srv: RunningServer; readonly store: DiagnosticsStore}> {
    let capturedStore: DiagnosticsStore | null = null;
    const srv = await startClaimedServer({
        config: {
            host: "127.0.0.1",
            port: 0,
            stateRoot,
            logDirectory: join(stateRoot, "logs"),
            webRoot: null,
            stopStdin: false,
            rpcPort: 0,
            shiftPorts: false,
            allowedOrigins: [],
            restartSupervised: false,
            restarted: false,
            projects: PROJECT_LIMIT_DEFAULTS,
        },
        plugins: (context) => {
            capturedStore = context.store;
            return [...manifestServerPlugins(context), ...extraPlugins];
        },
        process: new EventEmitter(),
        writeFatal: () => undefined,
    });
    activeServers.push(srv);
    await srv.ready;
    if (capturedStore === null) throw new Error("diagnostics store not captured");
    return {srv, store: capturedStore};
}

describe("nbook.radar 插件边界与资产契约", () => {
    it("只声明 server 与 browser 位置（严禁 project 入口），配置限定在 user 层，市场分析 Skill 包通过正式格式校验", async () => {
        expect(descriptor.id).toBe("nbook.radar");
        expect(descriptor.locations).toEqual(["server", "browser"]);
        expect(descriptor.locations.includes("project")).toBe(false);

        for (const def of Object.values(radarSettings.settings)) {
            expect(def.declaration.layers).toEqual(["user"]);
        }

        const skillDir = join(import.meta.dir, "skills", "radar-market-analyst");
        const read = await readSkillPackage(skillDir, "radar-market-analyst");
        expect(read.ok).toBe(true);
        if (!read.ok) throw new Error(read.problem.code);
        expect(read.manifest.name).toBe("radar-market-analyst");
        expect(read.ignored).toEqual([]);
        expect(read.body).toContain("radar_overview");
        expect(read.body).toContain("MetricDescriptor");
    });
});

describe("radar.sources 数据源扩展、冲突诊断、任务等待与撤回后自描述（Spec radar.data-layer 输出 1–5、11，场景 1）", () => {
    it("启动零阻塞懒建库，拦截重复平台冲突与非回环 CDP 设置，验证码等待同步至 nbook.tasks，撤回提供方后历史快照与指标描述仍完整可读", async () => {
        const stateRoot = join(tmpRoot, "state-ext");
        await mkdir(stateRoot, {recursive: true});
        await writeFile(
            join(stateRoot, "settings.json"),
            JSON.stringify({
                "nbook.network/catalogAutoUpdate": false,
                "nbook.radar/cdpEndpoint": "http://192.168.1.88:9222",
            }),
        );

        const captchaEntered = Promise.withResolvers<void>();
        const captchaRelease = Promise.withResolvers<void>();
        const extSfacg = createExtSfacgPlugin({
            holdCaptcha: {
                entered: captchaEntered.promise,
                notifyEntered: captchaEntered.resolve,
                release: captchaRelease.promise,
            },
        });
        const dupA = createExtSfacgPlugin({pluginId: "conflict.a", platform: "dup_plat"});
        const dupB = createExtSfacgPlugin({pluginId: "conflict.b", platform: "dup_plat"});
        const dupBuiltin = createExtSfacgPlugin({pluginId: "conflict.fanqie", platform: "fanqie"});

        const {srv, store} = await startRadarServer(stateRoot, [extSfacg, dupA, dupB, dupBuiltin]);

        // 启动零阻塞：首次调用前不创建 `<StateRoot>/radar/radar.sqlite`
        expect(existsSync(join(stateRoot, "radar", "radar.sqlite"))).toBe(false);

        const radarRecords = store.query({plugin: "nbook.radar"}).records;
        const conflictPlatforms = radarRecords
            .filter((e) => e.event === "radar.source-conflict")
            .map((e) => String((e.data as Record<string, unknown> | null)?.platform ?? ""));
        expect(conflictPlatforms).toContain("dup_plat");
        expect(conflictPlatforms).toContain("fanqie");
        expect(radarRecords.some((e) => e.event === "radar.invalid-cdp-setting")).toBe(true);

        const win = await openTestWindow(`${new URL(srv.url!).origin}/`, "radar-win-1");
        activeWindows.push(win);
        const radarClient = win.remote.use(radarContract);
        const tasksClient = win.remote.use(tasksContract);

        const statusRes = await radarClient.status({});
        expect(statusRes.ok).toBe(true);
        if (!statusRes.ok) throw new Error(statusRes.code);
        const registeredIds = statusRes.value.platforms.map((p) => p.platform);
        expect(registeredIds).toContain("fanqie");
        expect(registeredIds).toContain("qidian");
        expect(registeredIds).toContain("ext_sfacg");
        expect(registeredIds).not.toContain("dup_plat");

        // 发起采集并在模拟命中人机验证时核对 `nbook.tasks` 出现 `waiting` 状态行
        const collecting = radarClient.collect({platforms: ["ext_sfacg"], snapshotDate: "2026-12-26"});
        await captchaEntered.promise;

        await waitUntil("后台任务清单显示扫榜采集进入 waiting 等验证状态", async () => {
            const rowsRes = await tasksClient.rows({project: null, all: false});
            if (!rowsRes.ok) return false;
            const appGroup = rowsRes.value.groups.find((g) => g.kind === "app");
            return appGroup?.rows.some((r) => r.kind === "nbook.radar.collect-boards" && r.state === "waiting") ?? false;
        });

        captchaRelease.resolve();
        const runRes = await collecting;
        expect(runRes.ok).toBe(true);
        if (!runRes.ok) throw new Error(runRes.code);
        expect(runRes.value.status).toBe("succeeded");
        expect(existsSync(join(stateRoot, "radar", "radar.sqlite"))).toBe(true);

        // 验证确定性统计概览与 `/radar` 斜杠命令扩展
        const overviewRes = await radarClient.overview({platform: "ext_sfacg", snapshotDate: "2026-12-26"});
        expect(overviewRes.ok).toBe(true);
        if (!overviewRes.ok) throw new Error(overviewRes.code);
        expect(overviewRes.value.metrics.map((m) => m.key)).toEqual(["fire_coins", "bookmarks"]);
        expect(overviewRes.value.genres[0]?.heatMedian).toBe(96_000);

        const fakeService = {
            status: async (platform?: string) => {
                const res = await radarClient.status({...(platform === undefined ? {} : {platform})});
                if (!res.ok) throw new Error(res.code);
                return res.value;
            },
            overview: () => overviewRes.value,
            sampleWorks: () => [],
            workTimeline: () => {
                throw new Error("unused");
            },
            hotParagraphs: () => [],
            collect: async () => runRes.value,
            collectChapters: async () => ({workUid: "", collectedChapters: 0, skippedChapters: [], collectedParagraphStats: 0, collectedBookReviews: 0}),
            importManual: () => runRes.value,
            exportStyleLab: () => {
                throw new Error("unused");
            },
        };
        const ext = createRadarAnalystExtension(() => fakeService);
        expect(ext.id).toBe("nbook.radar.market-analyst");
        const slashOut = await executeRadarSlashCommand("ext_sfacg", new AbortController().signal, fakeService);
        expect("value" in slashOut && slashOut.value !== undefined).toBe(true);

        // 停止首轮服务端并在不加载 `ext.sfacg` 插件的情况下重启同一状态根：历史快照与 `MetricDescriptor[]` 继续可读，新采集报 `platform-unavailable`
        win.close();
        activeWindows.length = 0;
        srv.requestStop("restart-without-ext");
        expect((await srv.stopped).exitCode).toBe(0);
        activeServers.length = 0;

        const {srv: srv2} = await startRadarServer(stateRoot, []);
        const win2 = await openTestWindow(`${new URL(srv2.url!).origin}/`, "radar-win-2");
        activeWindows.push(win2);
        const radarClient2 = win2.remote.use(radarContract);

        const statusAfter = await radarClient2.status({platform: "ext_sfacg"});
        expect(statusAfter.ok).toBe(true);
        if (!statusAfter.ok) throw new Error(statusAfter.code);
        expect(statusAfter.value.platforms).toHaveLength(1);
        expect(statusAfter.value.platforms[0]?.active).toBe(false);
        expect(statusAfter.value.platforms[0]?.storedWorkCount).toBe(3);
        expect(statusAfter.value.platforms[0]?.metrics.map((m) => m.key)).toEqual(["fire_coins", "bookmarks"]);

        const timelineAfter = await radarClient2.workTimeline({workUid: "ext_sfacg:sf1001"});
        expect(timelineAfter.ok).toBe(true);
        if (!timelineAfter.ok) throw new Error(timelineAfter.code);
        expect(timelineAfter.value.points[0]?.extraMetrics).toEqual({fire_coins: 128_000, bookmarks: 9_400});

        const collectUnavailable = await radarClient2.collect({platforms: ["ext_sfacg"]});
        expect(collectUnavailable.ok).toBe(false);
        if (!collectUnavailable.ok && collectUnavailable.code === "radar-failed") {
            expect(collectUnavailable.detail.code).toBe("platform-unavailable");
        }
    }, 30_000);
});

describe("外部 MCP 与窗口 RPC 端到端工具链、版权投影与作品目录物理隔离（Spec radar.analytics 场景 3、radar.corpus 场景 1–4、radar.data-layer 场景 5）", () => {
    it("通过官方 MCP 客户端列出并调用全部 8 个 radar_* 工具：验证截断简介、爆点段局部投影、零 PII 语料导出、防入 Git 护栏与作品 .nbook/ 零改动", async () => {
        const stateRoot = join(tmpRoot, "state-mcp");
        const bookDir = join(tmpRoot, "SampleBook");
        await mkdir(join(bookDir, "manuscripts.binder"), {recursive: true});
        await writeFile(join(bookDir, "manuscripts.binder", "binder.xml"), `<binder><chapter id="1"/></binder>`);
        await writeFile(join(bookDir, "第一章.md"), "测试作品自有章节正文。\n");
        await mkdir(stateRoot, {recursive: true});
        await writeFile(
            join(stateRoot, "settings.json"),
            JSON.stringify({
                "nbook.network/catalogAutoUpdate": false,
                "nbook.agent/externalApprovalMode": "yolo",
            }),
        );

        const registered = await createProjectRegistry({stateRoot, cwd: tmpRoot, home: join(tmpRoot, "home")}).register(bookDir);
        if (!registered.ok) throw new Error(registered.detail);
        const beforeBookSnapshot = await listFilesSnapshot(bookDir);

        const {srv} = await startRadarServer(stateRoot, [createExtSfacgPlugin()]);
        const origin = new URL(srv.url!).origin;

        // 先以跨作品全局 MCP 连接（project: null）执行完整 8 工具读写链路，验证已登记的 SampleBook 目录（含 .nbook/）零字节变动
        const client = new Client({name: "radar-mcp-test", version: "1.0.0"});
        await client.connect(
            new StreamableHTTPClientTransport(
                new URL(mcpUrl(origin, {client: "codex", project: null})),
            ),
        );
        activeMcpClients.push(client);

        const {tools} = await client.listTools();
        const names = tools.map((t) => t.name);
        const expectedReadTools = [
            "radar_status",
            "radar_overview",
            "radar_sample_works",
            "radar_work_timeline",
            "radar_hot_paragraphs",
        ];
        const expectedWriteTools = [
            "radar_collect",
            "radar_collect_chapters",
            "radar_export_stylelab",
        ];
        for (const name of [...expectedReadTools, ...expectedWriteTools]) {
            expect(names, name).toContain(name);
        }
        for (const name of expectedReadTools) {
            expect(tools.find((t) => t.name === name)?.annotations?.readOnlyHint).toBe(true);
        }
        for (const name of expectedWriteTools) {
            expect(tools.find((t) => t.name === name)?.annotations?.readOnlyHint).toBeUndefined();
        }

        // 1. 经 MCP 执行榜单采集与章节/三级评论采样
        const collectRes = (await client.callTool({
            name: "radar_collect",
            arguments: {platforms: ["ext_sfacg"]},
        })) as CallToolResult;
        expect(collectRes.isError ?? false).toBe(false);
        expect(textOf(collectRes)).toContain("succeeded");

        const chapterRes = (await client.callTool({
            name: "radar_collect_chapters",
            arguments: {
                workUid: "ext_sfacg:sf1001",
                startChapter: 1,
                endChapter: 1,
                includeComments: true,
                includeBookReviews: true,
            },
        })) as CallToolResult;
        expect(chapterRes.isError ?? false).toBe(false);
        expect(textOf(chapterRes)).toContain("入库正文 1 章");
        expect(textOf(chapterRes)).toContain("段评统计 11 段");

        // 2. 经 MCP 查询数据源状态、确定性统计概览与作品轨迹
        const statusCall = (await client.callTool({
            name: "radar_status",
            arguments: {platform: "ext_sfacg"},
        })) as CallToolResult;
        expect(statusCall.isError ?? false).toBe(false);
        expect(textOf(statusCall)).toContain("火券热度(fire_coins,主)");

        const overviewCall = (await client.callTool({
            name: "radar_overview",
            arguments: {platform: "ext_sfacg"},
        })) as CallToolResult;
        expect(overviewCall.isError ?? false).toBe(false);
        expect(textOf(overviewCall)).toContain("轻小说");
        expect(textOf(overviewCall)).toContain("radar-market-analyst");

        const timelineCall = (await client.callTool({
            name: "radar_work_timeline",
            arguments: {workUid: "ext_sfacg:sf1001", days: 7},
        })) as CallToolResult;
        expect(timelineCall.isError ?? false).toBe(false);
        expect(textOf(timelineCall)).toContain("星港怀表与灰烬王座");

        // 3. 经 MCP 抽样作品：验证简介被强制截断至 ≤ 120 字（含省略号不超过 121 个码点），不吐完整长简介
        const sampleCall = (await client.callTool({
            name: "radar_sample_works",
            arguments: {platform: "ext_sfacg", limit: 3},
        })) as CallToolResult;
        expect(sampleCall.isError ?? false).toBe(false);
        const sampleText = textOf(sampleCall);
        expect(sampleText).not.toContain("而怀表背面还藏着第三纪元的秘密");
        const lastSamplePart = sampleCall.content.at(-1);
        const sampleJsonText = lastSamplePart?.type === "text" ? lastSamplePart.text : "{}";
        const parsedSamples = JSON.parse(sampleJsonText) as {items: Array<{workUid: string; introSnippet: string}>};
        const sf1001 = parsedSamples.items.find((x) => x.workUid === "ext_sfacg:sf1001");
        expect(sf1001).toBeDefined();
        expect([...sf1001!.introSnippet].length).toBeLessThanOrEqual(121);

        // 4. 经 MCP 查询段评爆点：仅返回突刺倍率 40x 的尾段及前一段局部上下文 + 脱敏热评，不吐整章开篇远端段落，且零 PII 泄露
        const hotCall = (await client.callTool({
            name: "radar_hot_paragraphs",
            arguments: {workUid: "ext_sfacg:sf1001", topK: 1},
        })) as CallToolResult;
        expect(hotCall.isError ?? false).toBe(false);
        const hotText = textOf(hotCall);
        expect(hotText).toContain("突刺倍率 40x");
        expect(hotText).toContain("屋檐落下的水珠砸在青石板上。");
        expect(hotText).toContain("距离深海开门还有七分钟。");
        expect(hotText).not.toContain("星港的雨总带着铁锈与海盐的味道。");
        expect(hotText).toContain("@读者");
        expect(hotText).toContain("[已脱敏]");
        expect(hotText).not.toContain("张三丰");
        expect(hotText).not.toContain("13812345678");
        expect(hotText).not.toContain("test_reader@example.com");

        // 5. 经 MCP 导出 `nb-stylelab-corpus-v1` 四表语料包，并验证防误入 Git 仓库护栏
        const exportCall = (await client.callTool({
            name: "radar_export_stylelab",
            arguments: {platforms: ["ext_sfacg"], onlyWithChapters: true},
        })) as CallToolResult;
        expect(exportCall.isError ?? false).toBe(false);
        const lastExportPart = exportCall.content.at(-1);
        const manifestJsonText = lastExportPart?.type === "text" ? lastExportPart.text : "{}";
        const manifest = JSON.parse(manifestJsonText) as {
            schema_version: string;
            out_dir: string;
            rights_scope: string;
            allow_open_release: boolean;
            redaction_applied: boolean;
            row_counts: {works: number; chapters: number; para_comments: number; book_reviews: number};
        };
        expect(manifest.schema_version).toBe("nb-stylelab-corpus-v1");
        expect(manifest.rights_scope).toBe("private_local_research");
        expect(manifest.allow_open_release).toBe(false);
        expect(manifest.redaction_applied).toBe(true);
        expect(manifest.row_counts).toEqual({works: 1, chapters: 1, para_comments: 11, book_reviews: 1});

        const exportedChaptersRaw = await readFile(join(manifest.out_dir, "chapters.jsonl"), "utf8");
        expect(exportedChaptersRaw).toContain("「别碰那枚怀表！」");
        expect(exportedChaptersRaw).toContain("“它已经走起来了。”");
        expect(exportedChaptersRaw).toContain("感谢大家追读，明天中午十二点准时加更！");
        const chapterRow = JSON.parse(exportedChaptersRaw.trim()) as {body_text: string; author_ps_text: string};
        expect(chapterRow.body_text).not.toContain("感谢大家追读");
        expect(chapterRow.author_ps_text).toBe("感谢大家追读，明天中午十二点准时加更！");

        const exportedReviewsRaw = await readFile(join(manifest.out_dir, "book_reviews.jsonl"), "utf8");
        expect(exportedReviewsRaw).toContain("@读者");
        expect(exportedReviewsRaw).not.toContain("王五");
        expect(exportedReviewsRaw).not.toContain("secret_user_99");

        // 防误入 Git 护栏：指向含 `.git` 的工作树目录时返回 `unsafe-export-path`
        const fakeGitRepo = join(tmpRoot, "fake-git-repo");
        await mkdir(join(fakeGitRepo, ".git"), {recursive: true});
        const unsafeOut = join(fakeGitRepo, "corpus-dump");
        const unsafeExportCall = (await client.callTool({
            name: "radar_export_stylelab",
            arguments: {outDir: unsafeOut},
        })) as CallToolResult;
        expect(unsafeExportCall.isError).toBe(true);
        expect(textOf(unsafeExportCall)).toContain("unsafe-export-path");
        expect(existsSync(unsafeOut)).toBe(false);

        // 6. 物理隔离校验：跨作品执行完采集、章节采样与语料导出后，已登记的 SampleBook 目录（含 `.nbook/`）逐字节未变；绑定具体作品的 MCP 会话同样可调扫榜工具且不在作品目录生成任何 radar 文件
        const afterGlobalSnapshot = await listFilesSnapshot(bookDir);
        expect(afterGlobalSnapshot).toEqual(beforeBookSnapshot);

        const bookBoundClient = new Client({name: "radar-mcp-book", version: "1.0.0"});
        await bookBoundClient.connect(
            new StreamableHTTPClientTransport(
                new URL(mcpUrl(origin, {client: "claude", project: registered.project.name})),
            ),
        );
        activeMcpClients.push(bookBoundClient);
        const boundStatus = (await bookBoundClient.callTool({
            name: "radar_status",
            arguments: {platform: "ext_sfacg"},
        })) as CallToolResult;
        expect(boundStatus.isError ?? false).toBe(false);
        expect(textOf(boundStatus)).toContain("菠萝包扩展源");
        expect(Object.keys(await listFilesSnapshot(bookDir)).some((p) => p.includes("radar"))).toBe(false);
        expect(existsSync(join(stateRoot, "radar", "radar.sqlite"))).toBe(true);
        expect(existsSync(join(stateRoot, "radar", "radar.lock"))).toBe(true);
        expect(existsSync(join(stateRoot, "radar", "salt.key"))).toBe(true);
    }, 45_000);
});
