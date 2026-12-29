/**
 * `nbook.radar` 内置插件与 `@notnotype/nb-plugin-sdk/radar` 端到端合同测试
 * （docs/specs/radar/data-layer.md、content-comments-and-corpus.md、analytics-and-tools.md、dashboard-ui.md）：
 *
 * 1. 插件边界与资产：仅声明 `server` 与 `browser` 位置（严禁 `project` 入口），配置全部限定在 `user` 层，
 *    内置 `builtin.radar-market-analyst` Skill 包通过正式校验；
 * 2. 公开 SDK 子路径 `/radar` 异构第 6 源插件（仅从 `nbook/sdk` 与 `nbook/sdk/radar` 导入）：
 *    覆盖双榜（倒序主指标 `higherIsBetter: false` + 纯名次榜 `primaryMetricKey: null` + 分页预算中止榜 `budget-exceeded`）、
 *    `lower_bound` 精度、`percentScale: 100`、`enumLabels`、纯声明式 `derivedRatio`、缺可选字段 `partial`、
 *    两层撞名冲突 `radar.source-conflict`、异主接管拦截 `radar.platform-owner-mismatch`、
 *    真实回环 WebSocket CDP 外部端口归属确认 + 验证码 `nbook.tasks` `waiting` 与 `open` 命令协同、
 *    `slicesUpdated` 事件推送，以及停用第 6 源后历史切片与字面快照完整只读可读；
 * 3. 空库冷启动与只读查询零写盘、官方 MCP 客户端「五读三写」`operationKey` 跨调用号幂等、
 *    外部 `vip-auth-not-granted` 与 `export-path-disallowed-for-external` 拦截、`< 64 KiB` 读信封与短章双限、
 *    四大 `< 1 MiB` 看板 RPC 查询闭环，以及已登记作品 `.nbook/` 目录零字节触碰。
 */

import {afterAll, afterEach, beforeAll, describe, expect, it} from "bun:test";
import {createHash} from "node:crypto";
import {EventEmitter} from "node:events";
import {existsSync} from "node:fs";
import {mkdir, readdir, readFile, rm, stat, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {Client, StreamableHTTPClientTransport} from "@modelcontextprotocol/client";
import type {CallToolResult} from "@modelcontextprotocol/client";
import {diagnosticsKey} from "@notnotype/nb-runtime/diagnostics";
import type {DiagnosticsStore} from "@notnotype/nb-runtime/diagnostics";
import {defineEntry, provideService} from "@notnotype/nb-runtime/plugins";
import type {PluginDefinition} from "@notnotype/nb-runtime/plugins";
import {ManualClock} from "@notnotype/nb-runtime/lifecycle/testing";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";
import {waitUntil} from "@notnotype/neuro-book-test-support/wait";

import type {ConsumerIdentity, ServiceKey} from "@notnotype/nb-runtime/services";
import {locateBuiltinSkills} from "nbook/plugins/agent/backend/skills/builtin-root";
import {readSkillPackage} from "nbook/plugins/agent/backend/skills/package";
import {bookOpeningBrowserPlugin} from "nbook/plugins/book-opening/web/plugin";
import {bookOpeningHandoffKey} from "nbook/plugins/book-opening/shared/contracts";
import type {BookOpeningHandoffService} from "nbook/plugins/book-opening/shared/contracts";
import {openingDraftStore} from "nbook/plugins/book-opening/web/draft-store";
import type {OpeningDraftStore} from "nbook/plugins/book-opening/web/draft-store";
import {commandsPlugin} from "nbook/plugins/commands/shared/plugin";
import {mcpUrl} from "nbook/plugins/mcp-server/shared/contracts";
import {settingsKey} from "nbook/plugins/settings/shared/contracts";
import {statePlugin} from "nbook/plugins/state/shared/plugin";
import {storageKey} from "nbook/plugins/storage/shared/contracts";
import {storageWorld} from "nbook/plugins/storage/testing/world";
import {ProviderRegistry} from "nbook/plugins/tasks/backend/providers";
import {tasksContract} from "nbook/plugins/tasks/shared/contracts";
import {clockKey} from "nbook/shared/host";
import {definePlugin} from "nbook/sdk";
import {radarSource} from "nbook/sdk/radar";
import type {
    ChapterParagraph,
    MetricDescriptor,
    NormalizedRankEntry,
    PlatformCapabilities,
    ProviderContext,
    RadarBoardDescriptor,
    RadarSourceDeclaration,
    RadarSourceProvider,
    RawCommentInput,
    RawParagraphCommentBundleInput,
} from "nbook/sdk/radar";
import {PROJECT_LIMIT_DEFAULTS} from "nbook/server/config";
import {manifestServerPlugins} from "nbook/server/plugins";
import {createProjectRegistry} from "nbook/server/projects/registry";
import type {RunningServer} from "nbook/server/start";
import {startClaimedServer} from "nbook/server/testing/claimed-server";
import {openTestWindow} from "nbook/server/testing/window-client";
import type {TestWindowClient} from "nbook/server/testing/window-client";

import type {ToolContext} from "@notnotype/nb-harness/kernel/contracts";
import {EXTERNAL_PROFILE, MAIN_PROFILE} from "nbook/plugins/agent/shared/contracts";
import {createRadarAnalystExtension, executeRadarSlashCommand} from "./backend/guidance";
import {createRadarTaskTracker} from "./backend/plugin";
import {createRadarToolImplementations} from "./backend/tools";
import {descriptor} from "./plugin";
import {
    RADAR_COLLECT_CHAPTERS_TOOL,
    RADAR_EXPORT_STYLELAB_TOOL,
    RADAR_OPEN_RUN_STATUS_COMMAND,
    radarContract,
    radarServiceKey,
    radarSettings,
} from "./shared/contracts";
import type {RadarService} from "./shared/contracts";

const LONG_INTRO =
    "这是一段专门超过一百二十字上限的作品长简介，用来验证对外开放工具与抽样接口严格执行默认一百码点与硬上限一百二十码点版权截断投影：少年在星港废墟里捡到一枚刻着旧纪元星图的黄铜怀表，从此卷入横跨十二座浮空城与深海遗迹的漫长旅途，每一座城邦都在争夺最后的以太火种与失落王座，而怀表背面还藏着第三纪元的秘密。";

function sha256Hex(text: string): string {
    return createHash("sha256").update(text, "utf8").digest("hex");
}

/**
 * 仅使用公开 `@notnotype/nb-plugin-sdk`（`nbook/sdk` + `nbook/sdk/radar`）构建的异构第 6 源插件
 * （验证 Spec radar.data-layer 验收 1 全部异构特性）。
 */
function createHeterogeneousSixthSourcePlugin(options: {
    readonly pluginId?: string;
    readonly platform?: string;
    readonly useCdpForAnomalyBoard?: boolean;
    readonly onFetchBoard?: (boardId: string) => void;
    readonly onFetchChapterCommentsContext?: (info: {readonly allowCdp: boolean; readonly hasCdp: boolean}) => void;
} = {}): PluginDefinition {
    const pluginId = options.pluginId ?? "ext.sixth-ao3";
    const platform = options.platform ?? "sixth_ao3";
    const anomalyBoardId = `${platform}:anomaly_board`;
    const pureRankBoardId = `${platform}:pure_rank`;
    const pagedBoardId = `${platform}:paged_capped`;

    const metrics: readonly MetricDescriptor[] = [
        {
            // 倒序主指标：数值越小代表异常衰减越低、排位越优（higherIsBetter: false）
            key: "decay_index",
            label: "衰减指数",
            unit: "指数",
            valueKind: "number",
            format: "decimal",
            temporalKind: "rolling_gauge",
            higherIsBetter: false,
            precisionKind: "exact",
            primary: true,
            metricGroup: `${platform}_decay`,
            allowedOps: ["sort", "median", "quantile", "delta_abs"],
        },
        {
            // 下界近似指标（如 "10万+"）
            key: "kudos",
            label: "赞誉下界",
            unit: "赞",
            valueKind: "number",
            format: "compact",
            temporalKind: "cumulative",
            higherIsBetter: true,
            precisionKind: "lower_bound",
            primary: false,
            metricGroup: `${platform}_kudos`,
            allowedOps: ["sort", "median", "quantile", "delta_abs"],
        },
        {
            // 0..100 百分比指标
            key: "completion_rate",
            label: "完读率",
            unit: "%",
            valueKind: "number",
            format: "percent",
            percentScale: 100,
            temporalKind: "rolling_gauge",
            higherIsBetter: true,
            precisionKind: "exact",
            primary: false,
            metricGroup: `${platform}_completion`,
            allowedOps: ["sort", "median", "quantile"],
        },
        {
            // 枚举分级标签指标
            key: "maturity_tier",
            label: "内容分级",
            valueKind: "enum",
            format: "text",
            enumLabels: {
                G: "全龄向",
                T: "青少年",
                M: "成人向",
            },
            temporalKind: "rolling_gauge",
            higherIsBetter: true,
            precisionKind: "exact",
            primary: false,
            metricGroup: `${platform}_tier`,
        },
        {
            // 纯声明式派生比率（kudos / 万字）
            key: "kudos_per_10k",
            label: "万字赞誉比",
            unit: "赞/万字",
            valueKind: "number",
            format: "ratio",
            temporalKind: "rolling_gauge",
            higherIsBetter: true,
            precisionKind: "lower_bound",
            primary: false,
            metricGroup: `${platform}_kudos_density`,
            allowedOps: ["sort", "median", "quantile"],
            derivedRatio: {
                numerator: "kudos",
                denominator: "word_count_10k",
            },
        },
    ];

    const boards: readonly RadarBoardDescriptor[] = [
        {
            boardId: anomalyBoardId,
            platform,
            displayName: "异构低衰减主榜",
            endpointKind: options.useCdpForAnomalyBoard === true ? "pc" : "api",
            boardKind: "rank",
            genderChannel: "mixed",
            metricGroup: `${platform}_decay`,
            primaryMetricKey: "decay_index",
            requiredFields: ["title", "author", "mainCategory"],
            optionalFields: ["completion_rate"],
            periodKind: "daily_rolling",
            minExpectedItems: 3,
            plannedDepth: 3,
            perGenreCap: null,
            preferredMode: options.useCdpForAnomalyBoard === true ? "cdp" : "direct",
            fallbackMode: "cdp",
            authLoginUrl: "https://archive.sixth.example/login",
            descriptorVersion: 1,
        },
        {
            boardId: pureRankBoardId,
            platform,
            displayName: "异构纯名次新锐榜",
            endpointKind: "api",
            boardKind: "new_rank",
            referenceMainBoardId: anomalyBoardId,
            genderChannel: "mixed",
            primaryMetricKey: null,
            requiredFields: ["title", "author", "mainCategory"],
            periodKind: "daily_rolling",
            minExpectedItems: 2,
            plannedDepth: 2,
            perGenreCap: null,
            preferredMode: "direct",
            fallbackMode: null,
            descriptorVersion: 1,
        },
        {
            boardId: pagedBoardId,
            platform,
            displayName: "超预算分页中止榜",
            endpointKind: "api",
            boardKind: "library_new",
            genderChannel: "mixed",
            primaryMetricKey: null,
            requiredFields: ["title"],
            periodKind: "daily_rolling",
            minExpectedItems: 1,
            perGenreCap: null,
            preferredMode: "direct",
            fallbackMode: null,
            includeInHeatAggregation: false,
            descriptorVersion: 1,
        },
    ];

    const capabilities: PlatformCapabilities = {
        boards: options.useCdpForAnomalyBoard === true ? {direct: "partial", cdp: "full"} : "full",
        newBookLibrary: "partial",
        bookDetail: "full",
        toc: "full",
        freeChapterContent: "full",
        vipChapterContent: "auth-cdp-only",
        bookReviews: "full",
        chapterComments: "full",
        paragraphComments: "full",
        separatesAuthorNote: true,
        hasNativeSegmentId: true,
    };

    const declaration: RadarSourceDeclaration = {
        platform,
        displayName: "第六异构扩展源",
        homepageUrl: "https://archive.sixth.example",
        primaryHeatMetric: "decay_index",
        metrics: [...metrics],
        boards: [...boards],
        capabilities,
    };

    const plugin = definePlugin({
        id: pluginId,
        version: "1.0.0",
        locations: ["server"],
    });
    const sourcePoint = radarSource(plugin, declaration);

    const makeWorkEntry = (input: {
        readonly boardId: string;
        readonly rankPos: number;
        readonly id: string;
        readonly title: string;
        readonly author: string;
        readonly wordCount: number;
        readonly introText: string;
        readonly decayIndex: number | null;
        readonly kudos: number;
        readonly completionRate: number | null;
        readonly tier: "G" | "T" | "M";
    }): NormalizedRankEntry => {
        const extraMetrics = {
            ...(input.decayIndex !== null ? {decay_index: input.decayIndex} : {}),
            kudos: input.kudos,
            completion_rate: input.completionRate,
            maturity_tier: input.tier,
        };
        return {
            boardId: input.boardId,
            subGenreKey: "奇幻冒险",
            rankPos: input.rankPos,
            primaryMetricKey: input.decayIndex !== null ? "decay_index" : null,
            primaryMetricValue: input.decayIndex,
            metricRawText: input.decayIndex !== null ? String(input.decayIndex) : null,
            extraMetrics,
            work: {
                workUid: `${platform}:${input.id}`,
                platform,
                platformWorkId: input.id,
                canonicalWorkId: `${platform}:${input.id}`,
                title: input.title,
                authorRaw: input.author,
                authorNorm: input.author.trim().toLowerCase(),
                authorTier: "签约新锐",
                authorWorkCount: 1,
                authorWorkCountBasis: "platform-reported",
                genderChannel: "mixed",
                mainCategory: "奇幻",
                subCategory: "蒸汽幻想",
                tags: ["蒸汽朋克", "群像", "时间循环"],
                stylelabDomain: null,
                serialStatus: "ongoing",
                wordCount: input.wordCount,
                chapterCount: 40,
                introText: input.introText,
                coverUrl: null,
                sourceUrl: `https://archive.sixth.example/works/${input.id}`,
                latestChapterTitle: "第四十章 逆时怀表",
                latestUpdatedAt: "2026-12-26",
                primaryMetricKey: input.decayIndex !== null ? "decay_index" : null,
                primaryMetricValue: input.decayIndex,
                extraMetrics,
            },
        };
    };

    const buildElevenParagraphs = (bodyLines: readonly string[]): readonly ChapterParagraph[] => {
        const bodyText = bodyLines.join("\n");
        const out: ChapterParagraph[] = [];
        let cursor = 0;
        for (let i = 0; i < bodyLines.length; i += 1) {
            const line = bodyLines[i]!;
            const start = bodyText.indexOf(line, cursor);
            const end = start + line.length;
            cursor = end;
            out.push({
                paraIndex: i,
                paraId: `seg_${String(i)}`,
                charStart: start,
                charEnd: end,
                paraCharLen: Array.from(line).length,
                text: line,
                paraSha256: sha256Hex(line),
                dialogueCharRatio: /[“「]/u.test(line) ? 0.6 : 0,
                isDialogue: /[“「]/u.test(line),
                isStatPanel: false,
                isShortOrTailMeme: false,
            });
        }
        return out;
    };

    const provider: RadarSourceProvider = {
        platform,
        displayName: declaration.displayName,
        homepageUrl: declaration.homepageUrl,
        primaryHeatMetric: "decay_index",
        metrics,
        boards,
        capabilities,
        async fetchBoard(requestedBoardId: string, ctx: ProviderContext) {
            options.onFetchBoard?.(requestedBoardId);

            if (requestedBoardId === pagedBoardId) {
                return {
                    status: "skipped",
                    code: "budget-exceeded",
                    message: `stopped after budget maxPages=${String(ctx.budget.maxPages)}`,
                    retryableWithCdp: false,
                };
            }

            if (requestedBoardId === anomalyBoardId && options.useCdpForAnomalyBoard === true && ctx.cdp !== undefined) {
                await ctx.cdp.withPage(
                    "https://archive.sixth.example/rank/anomaly",
                    async (page) => await page.evaluateJson<{readonly ok: boolean}>("JSON.stringify({ok: true})", ctx.signal),
                    {signal: ctx.signal, unattended: ctx.unattended, captchaPollIntervalMs: 60, captchaTimeoutMs: 10_000},
                );
            }

            if (requestedBoardId === pureRankBoardId) {
                return {
                    status: "ok",
                    modeUsed: "direct",
                    warnings: [],
                    data: {
                        boardId: requestedBoardId,
                        platform,
                        snapshotDate: ctx.snapshotDate,
                        entries: [
                            makeWorkEntry({
                                boardId: requestedBoardId,
                                rankPos: 1,
                                id: "sx1001",
                                title: "星港怀表与灰烬王座",
                                author: "白银灯塔",
                                wordCount: 240_000,
                                introText: LONG_INTRO,
                                decayIndex: null,
                                kudos: 100_000,
                                completionRate: 78.5,
                                tier: "T",
                            }),
                            makeWorkEntry({
                                boardId: requestedBoardId,
                                rankPos: 2,
                                id: "sx1004",
                                title: "雾海第七灯塔",
                                author: "潮汐观测员",
                                wordCount: 140_000,
                                introText: "驻守在雾海尽头的年轻守塔人日记。",
                                decayIndex: null,
                                kudos: 42_000,
                                completionRate: 64.0,
                                tier: "G",
                            }),
                        ],
                    },
                };
            }

            // 异构主榜：倒序 decay_index（1.15 最优 < 2.40 < 4.80），且第 3 本故意缺失可选字段 completion_rate: null
            return {
                status: "partial",
                modeUsed: options.useCdpForAnomalyBoard === true && ctx.cdp !== undefined ? "cdp" : "direct",
                warnings: ["1/3 items missing optional completion_rate"],
                partialMissingFields: ["completion_rate"],
                data: {
                    boardId: requestedBoardId,
                    platform,
                    snapshotDate: ctx.snapshotDate,
                    entries: [
                        makeWorkEntry({
                            boardId: requestedBoardId,
                            rankPos: 1,
                            id: "sx1001",
                            title: "星港怀表与灰烬王座",
                            author: "白银灯塔",
                            wordCount: 240_000,
                            introText: LONG_INTRO,
                            decayIndex: 1.15,
                            kudos: 120_000,
                            completionRate: 78.5,
                            tier: "T",
                        }),
                        makeWorkEntry({
                            boardId: requestedBoardId,
                            rankPos: 2,
                            id: "sx1002",
                            title: "深海列车时刻表",
                            author: "夜航船",
                            wordCount: 180_000,
                            introText: "每逢满月才停靠海底第七站台的幽灵列车。",
                            decayIndex: 2.4,
                            kudos: 90_000,
                            completionRate: 71.2,
                            tier: "G",
                        }),
                        makeWorkEntry({
                            boardId: requestedBoardId,
                            rankPos: 3,
                            id: "sx1003",
                            title: "魔女的炼金账簿",
                            author: "青铜铃",
                            wordCount: 150_000,
                            introText: "在边境小镇经营炼金药铺的记账日常。",
                            decayIndex: 4.8,
                            kudos: 60_000,
                            completionRate: null,
                            tier: "M",
                        }),
                    ],
                },
            };
        },
        async fetchToc() {
            return {
                status: "ok",
                modeUsed: "direct",
                warnings: [],
                data: [
                    {
                        chapterId: "ch1",
                        chapterIndex: 1,
                        volumeName: "第一卷 废墟星港",
                        chapterTitle: "第一章 停摆的黄铜怀表",
                        isVip: false,
                        publishedAt: "2026-12-20T12:00:00Z",
                        wordCount: 1800,
                        sourceUrl: "https://archive.sixth.example/works/sx1001/chapters/ch1",
                    },
                ],
            };
        },
        async fetchChapterContent(workId, chapterId, opts) {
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
            const bodyText = lines.join("\n");
            const paragraphs = buildElevenParagraphs(lines);
            return {
                status: "ok",
                modeUsed: "direct",
                warnings: [],
                data: {
                    workUid: `${platform}:${workId}`,
                    chapterId,
                    chapterIndex: opts.chapterIndex ?? 1,
                    volumeName: opts.volumeName ?? "第一卷 废墟星港",
                    chapterTitle: opts.chapterTitle ?? "第一章 停摆的黄铜怀表",
                    isVip: false,
                    accessTier: "public_free",
                    publishedAt: "2026-12-20T12:00:00Z",
                    bodyText,
                    authorPsText: "感谢大家追读，明天中午十二点准时加更！",
                    authorNoteSeparation: "native_dom",
                    isAuthorNoteOnly: false,
                    charCount: Array.from(bodyText).length,
                    contentSha256: sha256Hex(bodyText),
                    chapterCommentCount: 1,
                    paragraphs: [...paragraphs],
                },
            };
        },
        async fetchChapterAndParagraphComments(_workId, _chapterId, _paras, ctx) {
            options.onFetchChapterCommentsContext?.({allowCdp: ctx.allowCdp, hasCdp: ctx.cdp !== undefined});
            const paragraphBundles: RawParagraphCommentBundleInput[] = [];
            for (let i = 0; i < 10; i += 1) {
                paragraphBundles.push({
                    paraIndex: i,
                    paraId: `seg_${String(i)}`,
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
                    ],
                });
            }
            const spikeComments: RawCommentInput[] = [];
            for (let k = 0; k < 12; k += 1) {
                spikeComments.push({
                    rawCommentId: `spike_${String(k)}`,
                    level: "paragraph",
                    paraIndex: 10,
                    paraId: "seg_10",
                    text: k === 0
                        ? "@张三丰 这一段反转起鸡皮疙瘩了！催更企鹅裙 87654321，手机 13812345678 或 test_reader@example.com"
                        : k === 11
                            ? "回复 李四：我觉得七分钟倒计时是不是太紧了？"
                            : `尾段钩子太狠了 #${String(k)}`,
                    likeCount: k < 10 ? 500 - k * 10 : 1,
                    replyCount: k === 11 ? 88 : 1,
                    isAuthorReply: k === 0,
                    createdAt: "2026-12-20T21:45:59Z",
                });
            }
            paragraphBundles.push({
                paraIndex: 10,
                paraId: "seg_10",
                reportedCommentCount: 80,
                reportedTotalLikes: 4552,
                reportedReplyCountSum: 98,
                hasAuthorReply: true,
                comments: spikeComments,
            });

            return {
                status: "ok",
                modeUsed: "direct",
                warnings: [],
                data: {
                    paraCountsVisibility: "complete",
                    paraDetailsVisibility: "partial",
                    chapterCommentsVisibility: "complete",
                    totalChapterCommentCount: 1,
                    chapterComments: [
                        {
                            rawCommentId: "chap_cm_1",
                            level: "chapter",
                            text: "@赵六 第一章铺垫和结尾断章绝了",
                            likeCount: 120,
                            replyCount: 6,
                            createdAt: "2026-12-20T22:10:00Z",
                        },
                    ],
                    paragraphBundles,
                },
            };
        },
        async fetchBookReviews() {
            return {
                status: "ok",
                modeUsed: "direct",
                warnings: [],
                data: {
                    visibility: "complete",
                    totalReviewCount: 1,
                    ratingScale: 5,
                    reviews: [
                        {
                            rawCommentId: "rev_1",
                            level: "book_review",
                            text: "@王五 世界观扎实，微信号 vx: secret_user_99 别外传，强烈推荐！",
                            likeCount: 66,
                            replyCount: 4,
                            ratingRaw: 5,
                            ratingScale: 5,
                            platformSentimentTag: "positive",
                            sentimentSource: "platform_tag",
                            readerProgressChapters: 12,
                            createdAt: "2026-12-21T10:30:00Z",
                        },
                    ],
                },
            };
        },
    };

    return plugin.definition([
        plugin.entry({
            location: "server",
            contributions: {source: sourcePoint},
            activate: () => ({
                contributions: {
                    source: sourcePoint.implement(provider),
                },
            }),
        }),
    ]);
}

/** 启动一个真实的本机回环 HTTP + WebSocket CDP 假浏览器端点，用于端到端验证外部附着确认与验证码 `waiting` 状态流转。 */
function startFakeLoopbackCdpServer(options: {
    readonly onCaptchaHit: () => void;
    readonly isCaptchaBlocked: () => boolean;
}): {readonly port: number; readonly stop: () => void} {
    const server = Bun.serve({
        hostname: "127.0.0.1",
        port: 0,
        fetch(req, srv) {
            const url = new URL(req.url);
            if (url.pathname === "/json/version") {
                return Response.json({
                    Browser: "Chrome/131.0.6778.86",
                    webSocketDebuggerUrl: `ws://127.0.0.1:${String(srv.port)}/devtools/browser/fake-1`,
                });
            }
            if (url.pathname.startsWith("/devtools/browser/")) {
                if (srv.upgrade(req)) return undefined;
            }
            return new Response("not found", {status: 404});
        },
        websocket: {
            message(ws, raw) {
                const msg = JSON.parse(String(raw)) as {
                    readonly id: number;
                    readonly method: string;
                    readonly params?: Record<string, unknown>;
                };
                let result: Record<string, unknown> = {};
                if (msg.method === "Target.createTarget") {
                    result = {targetId: "tab_fake_1"};
                } else if (msg.method === "Target.attachToTarget") {
                    result = {sessionId: "sess_fake_1"};
                } else if (msg.method === "Runtime.evaluate") {
                    const expr = String(msg.params?.expression ?? "");
                    if (expr === "document.readyState") {
                        result = {result: {type: "string", value: "complete"}};
                    } else if (expr.includes("captcha")) {
                        const blocked = options.isCaptchaBlocked();
                        if (blocked) options.onCaptchaHit();
                        result = {
                            result: {
                                type: "string",
                                value: JSON.stringify({blocked, reason: blocked ? "安全验证" : ""}),
                            },
                        };
                    } else {
                        result = {result: {type: "string", value: JSON.stringify({ok: true})}};
                    }
                }
                ws.send(JSON.stringify({id: msg.id, result}));
            },
        },
    });
    return {
        port: server.port!,
        stop: () => server.stop(true),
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
const activeCdpMocks: Array<{stop: () => void}> = [];

beforeAll(async () => {
    tmpRoot = await createTestTmpRoot("neuro-book-radar", "plugin-v2-e2e");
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
    for (const mock of activeCdpMocks.splice(0)) {
        mock.stop();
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

describe("nbook.radar 插件边界与内置 Skill 资产契约", () => {
    it("只声明 server 与 browser 位置（严禁 project 入口），配置全部限定在 user 层且缺省走动态 0 端口托管轨，builtin.radar-market-analyst 通过正式校验", async () => {
        expect(descriptor.id).toBe("nbook.radar");
        expect(descriptor.locations).toEqual(["server", "browser"]);
        expect(descriptor.locations.includes("project")).toBe(false);

        for (const def of Object.values(radarSettings.settings)) {
            expect(def.declaration.layers).toEqual(["user"]);
        }
        expect(radarSettings.settings.cdpEndpoint.declaration.default).toBe("");
        expect(radarSettings.settings.allowExternalVipSampling.declaration.default).toBe(false);

        const builtinRoot = locateBuiltinSkills();
        expect(builtinRoot).not.toBeNull();
        const skillDir = join(builtinRoot!, "radar-market-analyst");
        const read = await readSkillPackage(skillDir, "radar-market-analyst");
        expect(read.ok).toBe(true);
        if (!read.ok) throw new Error(read.problem.code);
        expect(read.manifest.name).toBe("radar-market-analyst");
        expect(read.ignored).toEqual([]);
        expect(read.body).toContain("radar_overview");
        expect(read.body).toContain("radar_sample_works");
        expect(read.body).toContain("sliceIds");
    });
});

describe("@notnotype/nb-plugin-sdk/radar 异构第 6 源、冲突冻结、CDP 归属确认、任务 waiting 与停源历史只读（Spec radar.data-layer 验收 1–5）", () => {
    it("空库只读零写盘、五大内置源 + 异构第 6 源共 6 站齐备、两层冲突与异主接管拦截、验证码 waiting/open 联动、slicesUpdated 推送与停用后历史快照可读", async () => {
        let captchaBlocked = true;
        const captchaHit = Promise.withResolvers<void>();
        const cdpMock = startFakeLoopbackCdpServer({
            onCaptchaHit: () => captchaHit.resolve(),
            isCaptchaBlocked: () => captchaBlocked,
        });
        activeCdpMocks.push(cdpMock);

        const stateRoot = join(tmpRoot, "state-sixth");
        await mkdir(stateRoot, {recursive: true});
        // 先写入非法非回环地址验证告警，随后在窗口内切至真实回环假 CDP 端口
        await writeFile(
            join(stateRoot, "settings.json"),
            JSON.stringify({
                "nbook.network/catalogAutoUpdate": false,
                "nbook.radar/cdpEndpoint": "http://192.168.1.88:9222",
            }),
        );

        const sixthPlugin = createHeterogeneousSixthSourcePlugin({useCdpForAnomalyBoard: true});
        const dupA = createHeterogeneousSixthSourcePlugin({pluginId: "conflict.a", platform: "dup_plat"});
        const dupB = createHeterogeneousSixthSourcePlugin({pluginId: "conflict.b", platform: "dup_plat"});
        const dupBuiltin = createHeterogeneousSixthSourcePlugin({pluginId: "conflict.fanqie", platform: "fanqie"});

        const {srv, store} = await startRadarServer(stateRoot, [sixthPlugin, dupA, dupB, dupBuiltin]);

        // 1. 空库冷启动零写盘
        const sqlitePath = join(stateRoot, "radar", "radar.sqlite");
        expect(existsSync(sqlitePath)).toBe(false);

        const radarDiag = store.query({plugin: "nbook.radar"}).records;
        const conflictPlatforms = radarDiag
            .filter((e) => e.event === "radar.source-conflict")
            .map((e) => String((e.data as Record<string, unknown> | null)?.platform ?? ""));
        expect(conflictPlatforms).toContain("dup_plat");
        expect(conflictPlatforms).toContain("fanqie");
        expect(radarDiag.some((e) => e.event === "radar.invalid-cdp-setting")).toBe(true);

        const win = await openTestWindow(`${new URL(srv.url!).origin}/`, "radar-win-sixth-1");
        activeWindows.push(win);
        const radarClient = win.remote.use(radarContract);
        const tasksClient = win.remote.use(tasksContract);

        // 2. 空库只读远程调用仍然零建库写盘，且五大内置源 + 第 6 异构源全部在列
        const statusEmpty = await radarClient.status({includeDescriptors: true});
        expect(statusEmpty.ok).toBe(true);
        if (!statusEmpty.ok) throw new Error(statusEmpty.code);
        expect(statusEmpty.value.databaseInitialized).toBe(false);
        const activePlatforms = statusEmpty.value.platforms.filter((p) => p.active).map((p) => p.platform);
        expect(activePlatforms).toEqual(["fanqie", "qidian", "jjwxc", "qimao", "ciweimao", "sixth_ao3"]);
        expect(activePlatforms).not.toContain("dup_plat");

        const emptyDash = await radarClient.queryDashboardOverview({platform: "sixth_ao3"});
        expect(emptyDash.ok).toBe(true);
        if (emptyDash.ok) expect(emptyDash.value.databaseInitialized).toBe(false);
        expect(existsSync(sqlitePath)).toBe(false);

        // 3. 切换 settings.json 到回环 CDP 端口：未经 confirmExternalCdpTarget 确认前，CDP 采集以 cdp-unconfirmed-target 拦截，确认后正常附着
        await writeFile(
            join(stateRoot, "settings.json"),
            JSON.stringify({
                "nbook.network/catalogAutoUpdate": false,
                "nbook.radar/cdpEndpoint": `http://127.0.0.1:${String(cdpMock.port)}`,
            }),
        );
        await waitUntil("设置监听同步外部回环 CDP 端点", async () => {
            const st = await radarClient.status({platform: "sixth_ao3"});
            return st.ok && st.value.cdp.mode === "external_attach" && st.value.cdp.reachable;
        });

        const unconfirmedRun = await radarClient.collect({
            boardIds: ["sixth_ao3:anomaly_board"],
            allowCdp: true,
        });
        expect(unconfirmedRun.ok).toBe(false);
        if (!unconfirmedRun.ok && unconfirmedRun.code === "radar-failed") {
            expect(unconfirmedRun.detail.code).toBe("cdp-unconfirmed-target");
        }

        const confirmRes = await radarClient.confirmExternalCdpTarget({});
        expect(confirmRes.ok).toBe(true);
        if (confirmRes.ok) expect(confirmRes.value.confirmed).toBe(true);

        // 订阅 `slicesUpdated` 推送事件
        const pushedSlices: string[][] = [];
        const sub = await radarClient.events.slicesUpdated.subscribe({}, (evt) => {
            pushedSlices.push([...evt.sliceIds]);
        });
        expect(sub.ok).toBe(true);

        // 4. 发起全平台第六源采集（含分页超预算榜）：命中验证码时核对 nbook.tasks 行进入 waiting 且带 open 命令 nbook.radar.open-run-status
        const collecting = radarClient.collect({
            boardIds: ["sixth_ao3:anomaly_board", "sixth_ao3:pure_rank", "sixth_ao3:paged_capped"],
            allowCdp: true,
        });
        await captchaHit.promise;

        await waitUntil("后台任务清单显示 nbook.radar.collect 进入 waiting 且带 open 跳转命令", async () => {
            const rowsRes = await tasksClient.rows({project: null, all: false});
            if (!rowsRes.ok) return false;
            const appGroup = rowsRes.value.groups.find((g) => g.kind === "app");
            const waitingRow = appGroup?.rows.find((r) => r.kind === "nbook.radar.collect" && r.state === "waiting");
            return waitingRow !== undefined && waitingRow.open?.command === RADAR_OPEN_RUN_STATUS_COMMAND;
        });

        // 模拟用户在浏览器中手动通过验证
        captchaBlocked = false;
        const runRes = await collecting;
        expect(runRes.ok).toBe(true);
        if (!runRes.ok) throw new Error(runRes.code);
        expect(runRes.value.status).toBe("partial");
        expect(runRes.value.items.find((i) => i.boardId === "sixth_ao3:paged_capped")?.reasonCode).toBe("budget-exceeded");
        expect(existsSync(sqlitePath)).toBe(true);

        await waitUntil("窗口收到 slicesUpdated 推送事件", () => pushedSlices.length > 0);
        if (sub.ok) sub.value.release();

        // 5. 验证异构第 6 源看板查询：倒序主指标升序排位、派生比率 kudos_per_10k 物化、双轨 seat-penetration 与 `/radar` 斜杠命令
        const dashAfter = await radarClient.queryDashboardOverview({platform: "sixth_ao3"});
        expect(dashAfter.ok).toBe(true);
        if (!dashAfter.ok) throw new Error(dashAfter.code);
        expect(dashAfter.value.overview?.genres[0]?.newBookRatioQualification.basis).toBe("seat-penetration");

        const worksPage = await radarClient.queryBoardWorksPage({
            platform: "sixth_ao3",
            sliceIds: dashAfter.value.sliceContext.sliceIds,
            visibleMetricKeys: ["decay_index", "kudos", "completion_rate", "maturity_tier", "kudos_per_10k"],
            sortField: "decay_index",
            sortDir: "asc",
        });
        expect(worksPage.ok).toBe(true);
        if (!worksPage.ok) throw new Error(worksPage.code);
        // decay_index=1.15 < 2.40 < 4.80 < null (sx1004 NULLS LAST)
        expect(worksPage.value.rows.map((r) => r.platformWorkId)).toEqual(["sx1001", "sx1002", "sx1003", "sx1004"]);
        expect(worksPage.value.rows[0]!.visibleMetrics.kudos_per_10k).toBe(5000);
        expect(worksPage.value.rows[0]!.visibleMetrics.maturity_tier).toBe("T");
        expect(worksPage.value.rows[2]!.visibleMetrics.completion_rate).toBeNull();

        // `/radar` 扩展斜杠命令返回非发消息提示
        const ovRes = await radarClient.overview({platform: "sixth_ao3"});
        expect(ovRes.ok).toBe(true);
        if (!ovRes.ok) throw new Error(ovRes.code);
        const fakeSvc = {
            status: async () => {
                const s = await radarClient.status({platform: "sixth_ao3", includeDescriptors: true});
                if (!s.ok) throw new Error(s.code);
                return s.value;
            },
            overview: () => ovRes.value,
        } as unknown as Parameters<typeof createRadarAnalystExtension>[0] extends () => infer R ? R : never;
        expect(createRadarAnalystExtension(() => fakeSvc).id).toBe("nbook.radar.market-analyst");
        const slashStatusOut = await executeRadarSlashCommand("", new AbortController().signal, fakeSvc);
        expect("value" in slashStatusOut && slashStatusOut.value !== undefined).toBe(true);
        const slashOut = await executeRadarSlashCommand("sixth_ao3", new AbortController().signal, fakeSvc);
        expect("value" in slashOut && slashOut.value !== undefined).toBe(true);

        // 6. 重启服务端并试图用另一插件 `hijack.sixth` 冒名接管 `sixth_ao3`：被 platform-owner-mismatch 拦截；且停用后历史快照与字面快照仍可读
        win.close();
        activeWindows.length = 0;
        srv.requestStop("restart-without-sixth");
        expect((await srv.stopped).exitCode).toBe(0);
        activeServers.length = 0;

        const hijacker = createHeterogeneousSixthSourcePlugin({pluginId: "hijack.sixth", platform: "sixth_ao3"});
        const {srv: srv2, store: store2} = await startRadarServer(stateRoot, [hijacker]);
        const diag2 = store2.query({plugin: "nbook.radar"}).records;
        expect(diag2.some((r) => r.event === "radar.platform-owner-mismatch")).toBe(true);

        const win2 = await openTestWindow(`${new URL(srv2.url!).origin}/`, "radar-win-sixth-2");
        activeWindows.push(win2);
        const radarClient2 = win2.remote.use(radarContract);

        const dashDeactivated = await radarClient2.queryDashboardOverview({platform: "sixth_ao3"});
        expect(dashDeactivated.ok).toBe(true);
        if (!dashDeactivated.ok) throw new Error(dashDeactivated.code);
        expect(dashDeactivated.value.literalSnapshot?.platformDisplayName).toBe("第六异构扩展源");
        expect(dashDeactivated.value.literalSnapshot?.metricLabels.maturity_tier?.enumLabels?.T).toBe("青少年");
        expect(dashDeactivated.value.headline.uniqueWorkCount).toBe(4);

        const collectDeactivated = await radarClient2.collect({platforms: ["sixth_ao3"]});
        expect(collectDeactivated.ok).toBe(false);
        if (!collectDeactivated.ok && collectDeactivated.code === "radar-failed") {
            expect(collectDeactivated.detail.code).toBe("platform-unavailable");
        }
    }, 30_000);
});

describe("采集运行投影成后台任务的行", () => {
    it("采集抛错后失败行写真实原因，不留失败前的最后一句进展；原因里的密钥与代理口令去掉、超长截断；用户停掉的仍是已取消", async () => {
        const providers = new ProviderRegistry({clock: new ManualClock(), report: (event, message) => {
            throw new Error(`${event}: ${message}`);
        }, changed: () => undefined});
        const consumer = {plugin: "nbook.radar"} as ConsumerIdentity;
        const tracker = createRadarTaskTracker({provide: (provider) => providers.provide(consumer, provider)}, new ManualClock());
        const newest = () => providers.snapshot().rows.at(-1)!;
        const failWith = async (error: unknown): Promise<string> => {
            await expect(tracker.runJob("collect", undefined, async (hooks) => {
                hooks.onProgress("正在采集 番茄男频阅读榜（3/12）", 25);
                expect(newest()).toMatchObject({state: "running", message: "正在采集 番茄男频阅读榜（3/12）"});
                throw error;
            })).rejects.toBe(error);
            expect(newest()).toMatchObject({state: "failed", progress: null});
            return String(newest().message);
        };

        expect(await failWith(new Error("榜单页返回 502，三次重试都没有成功"))).toBe("榜单页返回 502，三次重试都没有成功");
        expect(await failWith("socket closed")).toBe("socket closed");

        const leaked = await failWith(new Error("proxy http://reader:hunter2@10.0.0.2:7890 refused\n  api_key=abcd1234efgh"));
        expect(leaked).toContain("10.0.0.2:7890 refused");
        expect(leaked).not.toContain("hunter2");
        expect(leaked).not.toContain("abcd1234efgh");
        expect(leaked).not.toContain("\n");

        // 密钥跨过截断点：先截断再脱敏会漏出前半截。
        const long = await failWith(new Error(`${"榜".repeat(290)} sk-abcdefghijklmnop`));
        expect([...long].length).toBeLessThanOrEqual(300);
        expect(long).not.toContain("sk-");

        const stopped = new AbortController();
        await expect(tracker.runJob("collect", stopped.signal, async () => {
            stopped.abort();
            throw new Error("aborted by user");
        })).rejects.toThrow("aborted by user");
        expect(newest()).toMatchObject({state: "cancelled", message: null});
    });
});

describe("官方 MCP 五读三写 operationKey 幂等、外部安全护栏、四大看板 RPC 闭环与作品 .nbook/ 物理隔离", () => {
    it("通过官方 MCP 客户端验证空库只读不建库、跨调用号 operationKey 幂等与冲突拦截、外部 VIP 与 outDir 拒绝、3 步分析链与作品目录零改动", async () => {
        const stateRoot = join(tmpRoot, "state-mcp-v2");
        const bookDir = join(tmpRoot, "SampleBookV2");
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

        let fetchBoardCallCount = 0;
        let capturedRadarSvc: RadarService | null = null;
        const probePlugin: PluginDefinition = {
            id: "test.radar-service-probe",
            entries: [
                defineEntry({
                    id: "server",
                    location: "server",
                    activationEvents: ["onStartup"],
                    dependencies: [{key: radarServiceKey}],
                    activate: (context) => {
                        capturedRadarSvc = context.services.require(radarServiceKey);
                        return {};
                    },
                }),
            ],
        };
        const seenChapterCommentsContexts: Array<{readonly allowCdp: boolean; readonly hasCdp: boolean}> = [];
        const {srv} = await startRadarServer(stateRoot, [
            probePlugin,
            createHeterogeneousSixthSourcePlugin({
                onFetchBoard: () => {
                    fetchBoardCallCount += 1;
                },
                onFetchChapterCommentsContext: (info) => {
                    seenChapterCommentsContexts.push(info);
                },
            }),
        ]);
        const origin = new URL(srv.url!).origin;

        const client = new Client({name: "radar-mcp-v2-test", version: "1.0.0"});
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

        // 1. 空库经 MCP 调用只读工具：零建库写盘
        const emptyStatusCall = (await client.callTool({
            name: "radar_status",
            arguments: {platform: "sixth_ao3"},
        })) as CallToolResult;
        expect(emptyStatusCall.isError ?? false).toBe(false);
        expect(textOf(emptyStatusCall)).toContain("空库零写盘");
        expect(existsSync(join(stateRoot, "radar", "radar.sqlite"))).toBe(false);

        // 2. 跨不同 MCP 请求调用号重发同一 operationKey：仅触发 1 次真实采集；同 operationKey 篡改参数返回 operation-key-conflict
        const collect1 = (await client.callTool({
            name: "radar_collect",
            arguments: {
                boardIds: ["sixth_ao3:anomaly_board", "sixth_ao3:pure_rank"],
                operationKey: "op_collect_sixth_20261226",
            },
        })) as CallToolResult;
        expect(collect1.isError ?? false).toBe(false);
        expect(fetchBoardCallCount).toBe(2);

        const collectReused = (await client.callTool({
            name: "radar_collect",
            arguments: {
                boardIds: ["sixth_ao3:anomaly_board", "sixth_ao3:pure_rank"],
                operationKey: "op_collect_sixth_20261226",
            },
        })) as CallToolResult;
        expect(collectReused.isError ?? false).toBe(false);
        expect(fetchBoardCallCount).toBe(2);
        expect(textOf(collectReused)).toContain("operationKey 幂等复用");
        expect(textOf(collectReused)).toContain("\"idempotentReused\":true");

        const collectConflict = (await client.callTool({
            name: "radar_collect",
            arguments: {
                platforms: ["fanqie"],
                operationKey: "op_collect_sixth_20261226",
            },
        })) as CallToolResult;
        expect(textOf(collectConflict)).toContain("operation-key-conflict");

        // SF-3(1)：已结算的 failed（如全跳过）批次携带同一 operationKey 重发必须直接幂等复用，不重复触发抓取
        const failedSkippedFirst = (await client.callTool({
            name: "radar_collect",
            arguments: {
                boardIds: ["sixth_ao3:paged_capped"],
                operationKey: "op_failed_all_skipped_01",
            },
        })) as CallToolResult;
        expect(failedSkippedFirst.isError ?? false).toBe(false);
        expect(fetchBoardCallCount).toBe(3);

        const failedSkippedReused = (await client.callTool({
            name: "radar_collect",
            arguments: {
                boardIds: ["sixth_ao3:paged_capped"],
                operationKey: "op_failed_all_skipped_01",
            },
        })) as CallToolResult;
        expect(failedSkippedReused.isError ?? false).toBe(false);
        expect(fetchBoardCallCount).toBe(3);
        expect(textOf(failedSkippedReused)).toContain("operationKey 幂等复用");

        // 3. MF-5：外部 MCP 未获本机开启授权时请求 includeVip: true 必须以 vip-auth-not-granted 拒绝；
        // 且外部 MCP 传 includeComments: true 时强制锁定 allowCdp: false（不唤醒本机登录态 Chrome），background 会话抓章直接拒绝
        const vipDenied = (await client.callTool({
            name: "radar_collect_chapters",
            arguments: {
                workUid: "sixth_ao3:sx1001",
                startChapter: 1,
                endChapter: 1,
                includeVip: true,
                operationKey: "op_vip_denied_0001",
            },
        })) as CallToolResult;
        expect(textOf(vipDenied)).toContain("vip-auth-not-granted");

        // 公开免费章节 + 三级评论正常采样，且核验外部未授权调用传 includeComments: true 时 allowCdp 严格为 false、cdp 未暴露
        const chapterRes = (await client.callTool({
            name: "radar_collect_chapters",
            arguments: {
                workUid: "sixth_ao3:sx1001",
                startChapter: 1,
                endChapter: 1,
                includeComments: true,
                includeBookReviews: true,
                operationKey: "op_chap_free_0001",
            },
        })) as CallToolResult;
        expect(chapterRes.isError ?? false).toBe(false);
        expect(textOf(chapterRes)).toContain("入库正文 1 章");
        expect(textOf(chapterRes)).toContain("段评统计 11 段");
        expect(seenChapterCommentsContexts).toEqual([{allowCdp: false, hasCdp: false}]);

        // MF-5(2) & SF-3(2)：后台无人值守会话（background: true）调用 radar_collect_chapters 立即拒绝；
        // 内部会话导出写入某 operationKey 后，外部 MCP 复用同一 operationKey 时 details 仍严格剥离 out_dir 本机路径
        void EXTERNAL_PROFILE;
        expect(capturedRadarSvc).not.toBeNull();
        const toolImpls = createRadarToolImplementations(() => capturedRadarSvc!);
        const bgChapTool = await toolImpls[RADAR_COLLECT_CHAPTERS_TOOL]!.create(
            {
                sessionId: "sess_bg_1",
                profile: MAIN_PROFILE,
                background: true,
            } as never,
            {} as never,
        );
        const bgDenied = await bgChapTool.execute(
            {workUid: "sixth_ao3:sx1001", startChapter: 1, endChapter: 1},
            {signal: new AbortController().signal} as ToolContext,
        );
        const bgDeniedText = typeof bgDenied === "string" ? bgDenied : bgDenied.text;
        expect(bgDeniedText).toContain("vip-auth-not-granted");

        const internalExportTool = await toolImpls[RADAR_EXPORT_STYLELAB_TOOL]!.create(
            {
                sessionId: "sess_internal_1",
                profile: MAIN_PROFILE,
                background: false,
            } as never,
            {} as never,
        );
        const internalExportRes = await internalExportTool.execute(
            {platforms: ["sixth_ao3"], onlyWithChapters: true, operationKey: "op_shared_export_internal_first"},
            {signal: new AbortController().signal} as ToolContext,
        );
        const internalDetails = typeof internalExportRes === "string" ? internalExportRes : internalExportRes.details;
        expect(JSON.stringify(internalDetails)).toContain(stateRoot);

        const externalReusedExport = (await client.callTool({
            name: "radar_export_stylelab",
            arguments: {
                platforms: ["sixth_ao3"],
                onlyWithChapters: true,
                operationKey: "op_shared_export_internal_first",
            },
        })) as CallToolResult;
        expect(externalReusedExport.isError ?? false).toBe(false);
        expect(textOf(externalReusedExport)).toContain("operationKey 幂等复用");
        expect(textOf(externalReusedExport)).not.toContain(stateRoot);
        expect(JSON.stringify(externalReusedExport)).not.toContain(stateRoot);

        // 4. 3–4 步确定性分析链：overview（多站分块模式 <64 KiB）-> sample_works（默认 ≤100 码点简介截断）-> work_timeline（含原量程书评）+ hot_paragraphs（含普通段对照 + 零 PII）
        const overviewCall = (await client.callTool({
            name: "radar_overview",
            arguments: {platforms: ["sixth_ao3"]},
        })) as CallToolResult;
        expect(overviewCall.isError ?? false).toBe(false);
        expect(Buffer.byteLength(JSON.stringify(overviewCall), "utf8")).toBeLessThan(64 * 1024);
        expect(textOf(overviewCall)).toContain("第六异构扩展源");

        const sampleCall = (await client.callTool({
            name: "radar_sample_works",
            arguments: {
                platform: "sixth_ao3",
                strata: ["leaders", "median"],
                limit: 3,
            },
        })) as CallToolResult;
        expect(sampleCall.isError ?? false).toBe(false);
        const sampleText = textOf(sampleCall);
        expect(sampleText).not.toContain("而怀表背面还藏着第三纪元的秘密");
        expect(sampleText).toContain("≤100 码点");

        const timelineCall = (await client.callTool({
            name: "radar_work_timeline",
            arguments: {workUid: "sixth_ao3:sx1001", days: 7, includeReviews: true},
        })) as CallToolResult;
        expect(timelineCall.isError ?? false).toBe(false);
        expect(textOf(timelineCall)).toContain("5分制");

        const hotCall = (await client.callTool({
            name: "radar_hot_paragraphs",
            arguments: {workUid: "sixth_ao3:sx1001", topK: 1},
        })) as CallToolResult;
        expect(hotCall.isError ?? false).toBe(false);
        const hotText = textOf(hotCall);
        expect(hotText).toContain("突刺倍率 40x");
        expect(hotText).toContain("同章普通对照段");
        expect(hotText).toContain("高回复·待辨争议");
        expect(hotText).toContain("@读者");
        expect(hotText).not.toContain("张三丰");
        expect(hotText).not.toContain("李四");
        expect(hotText).not.toContain("87654321");
        expect(hotText).not.toContain("13812345678");
        expect(hotText).not.toContain("test_reader@example.com");

        // 5. 外部 MCP 自定义 outDir 必须以 export-path-disallowed-for-external 拒绝；缺省导出至状态根 exports/<exportId> 且不回显物理绝对路径
        const extExportDenied = (await client.callTool({
            name: "radar_export_stylelab",
            arguments: {
                platforms: ["sixth_ao3"],
                outDir: join(tmpRoot, "forbidden-ext-dir"),
                operationKey: "op_export_forbidden_01",
            },
        })) as CallToolResult;
        expect(textOf(extExportDenied)).toContain("export-path-disallowed-for-external");

        const exportOk = (await client.callTool({
            name: "radar_export_stylelab",
            arguments: {
                platforms: ["sixth_ao3"],
                onlyWithChapters: true,
                operationKey: "op_export_sixth_01",
            },
        })) as CallToolResult;
        expect(exportOk.isError ?? false).toBe(false);
        expect(textOf(exportOk)).toContain("export_id=corpus-");
        expect(textOf(exportOk)).toContain("\"para_scope\":\"full_chapter_paragraphs\"");
        expect(textOf(exportOk)).not.toContain(stateRoot);

        // 经 radar_status 按 operationKey 读回持久化操作账本
        const opStatus = (await client.callTool({
            name: "radar_status",
            arguments: {operationKey: "op_export_sixth_01"},
        })) as CallToolResult;
        expect(textOf(opStatus)).toContain("op_export_sixth_01");

        // 6. 窗口 RPC 闭环：单书档案、段落上下文、Mode C 两步预演与提交、星标/筛选/研究笔记、简报预览、零污染立项交接与存储状态
        const win = await openTestWindow(`${ origin }/`, "radar-win-rpc-closed-loop");
        activeWindows.push(win);
        const radarClient = win.remote.use(radarContract);

        const dossierRes = await radarClient.queryWorkDossier({workUid: "sixth_ao3:sx1001"});
        expect(dossierRes.ok).toBe(true);
        if (!dossierRes.ok) throw new Error(dossierRes.code);
        expect(dossierRes.value.defaultSelectedParaIndex).toBe(10);

        const paraCtxRes = await radarClient.queryChapterParagraphContext({
            workUid: "sixth_ao3:sx1001",
            chapterId: "ch1",
            paraIndex: 10,
        });
        expect(paraCtxRes.ok).toBe(true);
        if (paraCtxRes.ok) {
            expect(paraCtxRes.value.controversialComments).toHaveLength(1);
            expect(paraCtxRes.value.controversialComments[0]!.replyCount).toBe(88);
        }

        const manualPreviewRes = await radarClient.previewManualSnapshot({
            platform: "sixth_ao3",
            boardId: "sixth_ao3:pure_rank",
            genderChannel: "mixed",
            snapshotDate: "2025-01-01",
            rawContent: "1. 《手贴新锐作品》 星港旅人 奇幻 18万字",
        });
        expect(manualPreviewRes.ok).toBe(true);
        if (manualPreviewRes.ok) {
            const commitRes = await radarClient.commitManualSnapshot({
                platform: "sixth_ao3",
                boardId: "sixth_ao3:pure_rank",
                genderChannel: "mixed",
                snapshotDate: "2025-01-01",
                coverageKind: manualPreviewRes.value.coverageKind,
                previewToken: manualPreviewRes.value.previewToken,
                rawContent: "1. 《手贴新锐作品》 星港旅人 奇幻 18万字",
            });
            expect(commitRes.ok).toBe(true);
            if (commitRes.ok) expect(commitRes.value.slice.status).toBe("excerpt_only");
        }

        // SF-4：执行新一轮 collect 不会绕过两阶段确认静默物理删除超期历史快照（2025-01-01 切片在 previewCleanup 中仍完整存在待确认）
        const nextDayCollect = await radarClient.collect({
            boardIds: ["sixth_ao3:pure_rank"],
                        allowCdp: false,
        });
        expect(nextDayCollect.ok).toBe(true);
        const cleanupPreviewBeforeConfirm = await radarClient.previewCleanup({cutoffDate: "2026-01-01"});
        expect(cleanupPreviewBeforeConfirm.ok).toBe(true);
        if (cleanupPreviewBeforeConfirm.ok) {
            expect(cleanupPreviewBeforeConfirm.value.deletableSliceCount).toBeGreaterThanOrEqual(1);
        }

        expect((await radarClient.setWorkStarred({workUid: "sixth_ao3:sx1001", starred: true, watchNote: "重点拆解结尾钩子"})).ok).toBe(true);
        const savedFilter = await radarClient.saveFilter({
            name: "蒸汽群像新锐",
            platform: "sixth_ao3",
            genderChannel: "mixed",
            boardScope: "__merged__",
            criteriaJson: {tagsAny: ["蒸汽朋克"]},
        });
        expect(savedFilter.ok).toBe(true);
        expect((await radarClient.saveStudyNote({
            studyKey: "dossier:sixth_ao3:sx1001",
            workUid: "sixth_ao3:sx1001",
            tag: "my_judgment",
            bodyText: "第一章末尾 7 分钟倒计时制造极强悬念。",
        })).ok).toBe(true);

        const briefRes = await radarClient.previewExportOrBrief({
            kind: "markdown_brief",
            platform: "sixth_ao3",
            workUids: ["sixth_ao3:sx1001"],
        });
        expect(briefRes.ok).toBe(true);
        if (briefRes.ok) {
            expect(briefRes.value.contentText).toContain("第一章末尾 7 分钟倒计时制造极强悬念");
            expect(briefRes.value.contentText).not.toContain("星港的雨总带着铁锈与海盐的味道");
        }

        const handoffRes = await radarClient.prepareBookOpeningHandoff({
            platform: "sixth_ao3",
            mainCategory: "奇幻",
            sliceIds: [],
            referenceWorkUids: ["sixth_ao3:sx1001"],
            authorDirectionNote: "想做《星港怀表与灰烬王座》同类的蒸汽机械群像",
            approvedAiPrinciples: ["借鉴星港怀表与灰烬王座在首章结尾给出明确时间压力倒计时"],
        });
        expect(handoffRes.ok).toBe(true);
        if (handoffRes.ok) {
            expect(handoffRes.value.prefillDraft.title).toBe("");
            expect(handoffRes.value.prefillDraft.recommendedGenre).toBe("western_fantasy");
            expect(handoffRes.value.notesSplit.aiNotes[0]?.principle).not.toContain("星港怀表与灰烬王座");
        }

        expect((await radarClient.configureDirectSchedule({enabled: true, dailyHour: 8, dailyMinute: 0})).ok).toBe(true);
        expect((await radarClient.getStorageStatus({})).ok).toBe(true);
        expect((await radarClient.previewCleanup({cutoffDate: "2026-12-01"})).ok).toBe(true);

        // 7. 已登记作品目录（含 .nbook/）零字节变动
        const afterBookSnapshot = await listFilesSnapshot(bookDir);
        expect(afterBookSnapshot).toEqual(beforeBookSnapshot);
    }, 30_000);
});

describe("开书草稿交接持久化等待、存储断线失败回传与手选主类胶囊兼容过滤（M2 / S7）", () => {
    it("applyDraftHandoff 等待真实 SQLite 持久化落盘、保留人类手写字段、按最终主类过滤不兼容胶囊，且链路断开保存失败时如实返回 ok:false", async () => {
        const worldRoot = join(tmpRoot, "state-opening-handoff-s7");
        await mkdir(worldRoot, {recursive: true});
        const hostClockPlugin: PluginDefinition = {
            id: "nbook",
            entries: [
                defineEntry({
                    id: "browser",
                    location: "browser",
                    activationEvents: ["onStartup"],
                    provides: [clockKey],
                    activate: () => ({
                        services: [provideService(clockKey, {
                            now: () => Date.now(),
                            schedule: (fn: () => void) => {
                                const id = setTimeout(fn, 0);
                                return () => clearTimeout(id);
                            },
                        })],
                    }),
                }),
            ],
        };
        type SettingsSvc = typeof settingsKey extends ServiceKey<infer S> ? S : never;
        const settingsStubPlugin: PluginDefinition = {
            id: "nbook.settings",
            entries: [
                defineEntry({
                    id: "browser",
                    location: "browser",
                    activationEvents: ["onStartup"],
                    provides: [settingsKey],
                    activate: () => ({
                        services: [provideService(settingsKey, {
                            get: () => "zh-CN",
                            onChange: () => () => undefined,
                        } as unknown as SettingsSvc)],
                    }),
                }),
            ],
        };
        let handoffSvc: BookOpeningHandoffService | null = null;
        const handoffReaderPlugin: PluginDefinition = {
            id: "test.opening-handoff-probe",
            entries: [
                defineEntry({
                    id: "browser",
                    location: "browser",
                    activationEvents: ["onStartup"],
                    dependencies: [{key: bookOpeningHandoffKey}],
                    activate: (ctx) => {
                        handoffSvc = ctx.services.require(bookOpeningHandoffKey);
                        return {};
                    },
                }),
            ],
        };

        const world = await storageWorld(worldRoot, []);
        try {
            const win = await world.window(
                "w-handoff",
                "client-handoff-1",
                [hostClockPlugin, settingsStubPlugin, statePlugin, commandsPlugin, bookOpeningBrowserPlugin, handoffReaderPlugin],
                {bound: false},
            );
            expect(handoffSvc).not.toBeNull();

            // 1. 传入都市胶囊 urban-aura 但作者手动选定主类为 eastern_cultivation：必须忽略不兼容的 urban-aura，映射至仙侠 xianxia，且等待落盘完成
            const firstRes = await handoffSvc!.applyDraftHandoff({
                recommendedGenre: "eastern_cultivation",
                subGenreCapsules: ["urban-aura"],
                seedNote: "以残剑守碑切入古典仙侠秩序",
            });
            expect(firstRes.ok).toBe(true);

            // 打开同一客户端的第二个窗口（同 owner id nbook.book-opening）读取真实 SQLite 存储：无需额外等待即已落盘生效
            let secondDraftStore: OpeningDraftStore | null = null;
            const readerPlugin: PluginDefinition = {
                id: "nbook.book-opening",
                entries: [
                    defineEntry({
                        id: "browser",
                        location: "browser",
                        activationEvents: ["onStartup"],
                        dependencies: [{key: storageKey}, {key: diagnosticsKey}],
                        activate: (ctx) => {
                            secondDraftStore = openingDraftStore.create(ctx, {
                                storage: ctx.services.require(storageKey),
                                diagnostics: ctx.services.require(diagnosticsKey),
                            });
                            return {};
                        },
                    }),
                ],
            };
            await world.window("w-reader", "client-handoff-1", [readerPlugin], {bound: false});
            const loaded1 = await secondDraftStore!.actions.loadChecked();
            expect(loaded1.ok).toBe(true);
            if (!loaded1.ok) throw new Error(loaded1.message);
            expect(loaded1.draft?.genre).toBe("xianxia");
            expect(loaded1.draft?.fields.premise.text).toBe("以残剑守碑切入古典仙侠秩序");

            // 2. 模拟作者亲手写了 premise（by: "human"）并落盘，随后在原窗口再次同步新建议时绝不覆盖人类正文，只放入 offer
            const humanDraft = JSON.parse(JSON.stringify(loaded1.draft!));
            humanDraft.fields.premise = {text: "作者手定前提：盲眼铸剑师", by: "human", offer: null};
            expect((await secondDraftStore!.actions.saveAndWait(humanDraft)).ok).toBe(true);

            // 新开第三个真实窗口验证加载已落盘的手定字段后再交接合并
            let handoffSvc2: BookOpeningHandoffService | null = null;
            const handoffProbe2: PluginDefinition = {
                id: "test.opening-handoff-probe-2",
                entries: [
                    defineEntry({
                        id: "browser",
                        location: "browser",
                        activationEvents: ["onStartup"],
                        dependencies: [{key: bookOpeningHandoffKey}],
                        activate: (ctx) => {
                            handoffSvc2 = ctx.services.require(bookOpeningHandoffKey);
                            return {};
                        },
                    }),
                ],
            };
            const win3 = await world.window(
                "w-handoff-2",
                "client-handoff-1",
                [hostClockPlugin, settingsStubPlugin, statePlugin, commandsPlugin, bookOpeningBrowserPlugin, handoffProbe2],
                {bound: false},
            );
            const secondRes = await handoffSvc2!.applyDraftHandoff({
                recommendedGenre: "eastern_cultivation",
                subGenreCapsules: ["xianxia"],
                seedNote: "新的采风方向建议",
            });
            expect(secondRes.ok).toBe(true);

            let thirdDraftStore: OpeningDraftStore | null = null;
            const readerPlugin2: PluginDefinition = {
                id: "nbook.book-opening",
                entries: [
                    defineEntry({
                        id: "browser",
                        location: "browser",
                        activationEvents: ["onStartup"],
                        dependencies: [{key: storageKey}, {key: diagnosticsKey}],
                        activate: (ctx) => {
                            thirdDraftStore = openingDraftStore.create(ctx, {
                                storage: ctx.services.require(storageKey),
                                diagnostics: ctx.services.require(diagnosticsKey),
                            });
                            return {};
                        },
                    }),
                ],
            };
            await world.window("w-reader-2", "client-handoff-1", [readerPlugin2], {bound: false});
            const loaded2 = await thirdDraftStore!.actions.loadChecked();
            expect(loaded2.ok).toBe(true);
            if (loaded2.ok) {
                expect(loaded2.draft?.fields.premise.text).toBe("作者手定前提：盲眼铸剑师");
                expect(loaded2.draft?.fields.premise.offer).toBe("新的采风方向建议");
            }

            // 3. 断开窗口与服务端 Storage 路由链路后调用 applyDraftHandoff：持久化无法落盘，必须如实返回 ok: false 而非谎报已保存
            win.disconnect();
            win3.disconnect();
            const disconnectedRes = await handoffSvc2!.applyDraftHandoff({
                recommendedGenre: "mystery_thriller",
                subGenreCapsules: ["rule-horror"],
                seedNote: "断线期间无法提交的草稿",
            });
            expect(disconnectedRes.ok).toBe(false);
        } finally {
            await world.close();
        }
    });
});
