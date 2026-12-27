import {afterEach, describe, expect, it} from "bun:test";
import {Database} from "bun:sqlite";
import {spawnSync} from "node:child_process";
import {existsSync, mkdirSync, readFileSync, symlinkSync, writeFileSync} from "node:fs";
import {rm} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {openRadarStore} from "./bun-sqlite";
import {
    buildFetchedChapterPayload,
    CdpBrowserManager,
    computeBoardTrends,
    computeLinearQuantile,
    computeParagraphCommentStats,
    createBuiltinProviders,
    createCiweimaoProvider,
    createFanqieProvider,
    createJjwxcProvider,
    createQimaoProvider,
    DirectHttpClient,
    ensureLocalSalt,
    isRadarError,
    mapPlatformCategoryToGenesis,
    prepareStoryIngestBridge,
    projectChapterToReaderBlocks,
    RadarCoordinator,
    RadarDirectScheduler,
    RadarError,
    RadarFontCache,
    RadarSourceRegistry,
    redactCommentText,
} from "./index";
import type {RadarBoardDescriptor, RadarSourceProvider} from "./index";
import {CIWEIMAO_ALLOWED_HOSTS} from "./providers/ciweimao";
import {JJWXC_ALLOWED_HOSTS} from "./providers/jjwxc";
import {QIMAO_ALLOWED_HOSTS} from "./providers/qimao";
import {buildSyntheticFanqieWoff1, createManualRadarClock, REAL_FANQIE_GLYPH_HEX} from "./testing/font-fixtures";
import {decodeFanqieWoff1Font} from "./fonts/woff1-cff";

const tempDirs: string[] = [];

afterEach(async () => {
    for (const dir of tempDirs.splice(0)) {
        await rm(dir, {recursive: true, force: true});
    }
});

describe("Wave 1 双顾问 P0 / P1 / 4 项减法全量契约验收（data-layer / corpus / analytics / dashboard-ui）", () => {
    it("SQLite 减法与懒初始化：PRAGMA auto_vacuum=INCREMENTAL、段落表零 text 列、作品表零五站专属列、崩溃 running 恢复为 interrupted、空库只读零写盘", async () => {
        const tmp = await createTestTmpRoot("nb-radar", "schema-and-lazy");
        tempDirs.push(tmp);
        const lazyRadarDir = join(tmp, "lazy-empty-radar");

        // 1. 空库 lazy: true 时，所有只读查询绝不创建 radarDir 或 radar.sqlite
        const lazyStore = openRadarStore({radarDir: lazyRadarDir, lazy: true});
        const registry = new RadarSourceRegistry();
        for (const p of createBuiltinProviders()) registry.register(p);
        const lazyCoordinator = new RadarCoordinator({
            radarDir: lazyRadarDir,
            store: lazyStore,
            registry,
        });

        try {
            const st = await lazyCoordinator.status();
            expect(st.platforms).toHaveLength(5);
            const dash = await lazyCoordinator.queryDashboardOverview({platform: "qidian"});
            expect(dash.databaseInitialized).toBe(false);
            expect(dash.platforms).toHaveLength(5);
            const page = lazyCoordinator.queryBoardWorksPage({platform: "qidian", sliceIds: []});
            expect(page.totalMatched).toBe(0);
            const stylePreview = lazyCoordinator.previewStyleLab();
            expect(stylePreview.eligibleChapters).toBe(0);
            expect(lazyCoordinator.listStarredWorks()).toEqual([]);
            expect(lazyCoordinator.listSavedFilters()).toEqual([]);
            expect(lazyCoordinator.getDirectScheduleConfig()).toBeNull();
            expect(existsSync(lazyRadarDir)).toBe(false);
        } finally {
            lazyCoordinator.close();
        }

        // 2. 实际建库后核对 PRAGMA auto_vacuum === 2 (INCREMENTAL)、列结构减法与崩溃 running 自动恢复为 interrupted
        const realRadarDir = join(tmp, "real-radar");
        const store1 = openRadarStore({radarDir: realRadarDir});
        store1.recordRun({
            runId: "crashed_run_1",
            snapshotDate: "2026-12-26",
            startedAt: "2026-12-26T01:00:00.000Z",
            finishedAt: null,
            triggerKind: "manual",
            status: "running",
            items: [],
        });
        store1.close();

        const rawDb = new Database(join(realRadarDir, "radar.sqlite"), {readonly: true});
        const autoVac = rawDb.query<{auto_vacuum: number}, []>("PRAGMA auto_vacuum;").get();
        expect(autoVac?.auto_vacuum).toBe(2);

        const paraCols = rawDb.query<{name: string}, []>("PRAGMA table_info(radar_chapter_paragraphs);").all().map((c) => c.name);
        expect(paraCols).toContain("char_start");
        expect(paraCols).toContain("char_end");
        expect(paraCols).toContain("para_sha256");
        expect(paraCols).not.toContain("text");

        const workCols = rawDb.query<{name: string}, []>("PRAGMA table_info(radar_works);").all().map((c) => c.name);
        expect(workCols).toContain("primary_metric_key");
        expect(workCols).toContain("primary_metric_value");
        expect(workCols).toContain("metrics_json");
        expect(workCols).toContain("former_titles_json");
        expect(workCols).toContain("is_starred");
        for (const forbiddenPlatformCol of ["favorites", "monthly_tickets", "nutrition_count", "popularity_heat", "total_tsukkomi", "blade_count"]) {
            expect(workCols).not.toContain(forbiddenPlatformCol);
        }
        rawDb.close();

        // 重新打开仓储时，残留的 running 批次自动收敛为 interrupted
        const store2 = openRadarStore({radarDir: realRadarDir});
        try {
            expect(store2.getRun("crashed_run_1")?.status).toBe("interrupted");
        } finally {
            store2.close();
        }
    });

    it("整榜版本切片原子替换、书名改名历史保真、Mode C 局部节选隔离、同批单站熔断与双书字体校验", async () => {
        const tmp = await createTestTmpRoot("nb-radar", "atomic-slices-and-circuit");
        tempDirs.push(tmp);
        const radarDir = join(tmp, "radar");
        const clock = createManualRadarClock(Date.parse("2026-12-26T08:00:00Z"));
        const store = openRadarStore({radarDir});
        const registry = new RadarSourceRegistry();

        let alphaGenerationItems: ReadonlyArray<{readonly id: string; readonly title: string; readonly heat: number}> = [
            {id: "a1", title: "旧书名甲", heat: 300},
            {id: "a2", title: "作品乙", heat: 200},
            {id: "a3", title: "作品丙", heat: 100},
        ];
        let alphaShouldFailDrift = false;
        let alphaCdpBoardCalls = 0;

        const alphaProvider: RadarSourceProvider = {
            platform: "alpha",
            displayName: "测试甲站",
            primaryHeatMetric: "heat",
            metrics: [{
                key: "heat",
                label: "热度",
                valueKind: "number",
                format: "compact",
                temporalKind: "rolling_gauge",
                higherIsBetter: true,
                precisionKind: "exact",
                primary: true,
                metricGroup: "alpha_heat",
            }],
            boards: [
                {
                    boardId: "alpha:main",
                    platform: "alpha",
                    displayName: "甲站主榜",
                    endpointKind: "api",
                    boardKind: "rank",
                    genderChannel: "male",
                    metricGroup: "alpha_heat",
                    primaryMetricKey: "heat",
                    requiredFields: ["title", "author"],
                    periodKind: "daily_rolling",
                    minExpectedItems: 3,
                    plannedDepth: 3,
                    perGenreCap: null,
                    preferredMode: "direct",
                    fallbackMode: null,
                    descriptorVersion: 1,
                },
                {
                    boardId: "alpha:cdp_1",
                    platform: "alpha",
                    displayName: "甲站验证榜一",
                    endpointKind: "pc",
                    boardKind: "rank",
                    genderChannel: "male",
                    metricGroup: "alpha_heat",
                    primaryMetricKey: "heat",
                    requiredFields: ["title"],
                    periodKind: "daily_rolling",
                    minExpectedItems: 1,
                    perGenreCap: null,
                    preferredMode: "cdp",
                    fallbackMode: null,
                    descriptorVersion: 1,
                },
                {
                    boardId: "alpha:cdp_2",
                    platform: "alpha",
                    displayName: "甲站验证榜二",
                    endpointKind: "pc",
                    boardKind: "rank",
                    genderChannel: "male",
                    metricGroup: "alpha_heat",
                    primaryMetricKey: "heat",
                    requiredFields: ["title"],
                    periodKind: "daily_rolling",
                    minExpectedItems: 1,
                    perGenreCap: null,
                    preferredMode: "cdp",
                    fallbackMode: null,
                    descriptorVersion: 1,
                },
            ],
            capabilities: {
                boards: "full",
                newBookLibrary: "unsupported",
                bookDetail: "unsupported",
                toc: "unsupported",
                freeChapterContent: "unsupported",
                vipChapterContent: "unsupported",
                bookReviews: "unsupported",
                chapterComments: "unsupported",
                paragraphComments: "unsupported",
            },
            async fetchBoard(boardId, ctx) {
                if (boardId.startsWith("alpha:cdp_")) {
                    alphaCdpBoardCalls += 1;
                    return {
                        status: "skipped",
                        code: "captcha-timeout",
                        message: "alpha hit captcha slider",
                        retryableWithCdp: false,
                    };
                }
                if (alphaShouldFailDrift) {
                    return {
                        status: "failed",
                        code: "schema-drift",
                        message: "alpha layout changed",
                        retryableWithCdp: false,
                    };
                }
                return {
                    status: "ok",
                    modeUsed: "direct",
                    warnings: [],
                    data: {
                        boardId,
                        platform: "alpha",
                        snapshotDate: ctx.snapshotDate,
                        entries: alphaGenerationItems.map((it, i) => ({
                            boardId,
                            subGenreKey: "玄幻",
                            rankPos: i + 1,
                            primaryMetricKey: "heat",
                            primaryMetricValue: it.heat,
                            metricRawText: String(it.heat),
                            extraMetrics: {heat: it.heat},
                            work: {
                                workUid: `alpha:${it.id}`,
                                platform: "alpha",
                                platformWorkId: it.id,
                                canonicalWorkId: `alpha:${it.id}`,
                                title: it.title,
                                authorRaw: `作者_${it.id}`,
                                authorNorm: `作者_${it.id}`,
                                genderChannel: "male",
                                mainCategory: "玄幻",
                                subCategory: "",
                                tags: ["热血"],
                                stylelabDomain: null,
                                serialStatus: "ongoing",
                                wordCount: 200_000,
                                chapterCount: 80,
                                introText: "简介",
                                coverUrl: null,
                                sourceUrl: null,
                                latestChapterTitle: null,
                                latestUpdatedAt: null,
                                primaryMetricKey: "heat",
                                primaryMetricValue: it.heat,
                                extraMetrics: {heat: it.heat},
                            },
                        })),
                    },
                };
            },
        };

        const betaProvider: RadarSourceProvider = {
            ...alphaProvider,
            platform: "beta",
            displayName: "测试乙站",
            boards: [{
                ...alphaProvider.boards[0]!,
                boardId: "beta:main",
                platform: "beta",
                minExpectedItems: 1,
            }],
            async fetchBoard(boardId, ctx) {
                return {
                    status: "ok",
                    modeUsed: "direct",
                    warnings: [],
                    data: {
                        boardId,
                        platform: "beta",
                        snapshotDate: ctx.snapshotDate,
                        entries: [{
                            boardId,
                            subGenreKey: "仙侠",
                            rankPos: 1,
                            primaryMetricKey: "heat",
                            primaryMetricValue: 999,
                            metricRawText: "999",
                            extraMetrics: {heat: 999},
                            work: {
                                workUid: "beta:b1",
                                platform: "beta",
                                platformWorkId: "b1",
                                canonicalWorkId: "beta:b1",
                                title: "乙站魁首",
                                authorRaw: "乙作者",
                                authorNorm: "乙作者",
                                genderChannel: "male",
                                mainCategory: "仙侠",
                                subCategory: "",
                                tags: [],
                                stylelabDomain: null,
                                serialStatus: "ongoing",
                                wordCount: 180_000,
                                chapterCount: null,
                                introText: "",
                                coverUrl: null,
                                sourceUrl: null,
                                latestChapterTitle: null,
                                latestUpdatedAt: null,
                                primaryMetricKey: "heat",
                                primaryMetricValue: 999,
                                extraMetrics: {heat: 999},
                            },
                        }],
                    },
                };
            },
        };

        registry.register(alphaProvider);
        registry.register(betaProvider);
        const dummyCdp = new CdpBrowserManager({radarDir, endpoint: 9222, clock});
        const coordinator = new RadarCoordinator({radarDir, store, registry, clock, cdp: dummyCdp});

        try {
            // 1. 首次采集发布切片 1（甲、乙、丙）
            const run1 = await coordinator.collectBoards({boardIds: ["alpha:main"], snapshotDate: "2026-12-26"});
            expect(run1.status).toBe("succeeded");
            const slice1Id = run1.publishedSliceIds![0]!;

            // 2. 同日重采（甲改名为“新书名甲”，丁取代丙进第 3 名）
            clock.advance(3600_000);
            alphaGenerationItems = [
                {id: "a1", title: "新书名甲", heat: 350},
                {id: "a2", title: "作品乙", heat: 210},
                {id: "a4", title: "作品丁", heat: 120},
            ];
            const run2 = await coordinator.collectBoards({boardIds: ["alpha:main"], snapshotDate: "2026-12-26"});
            expect(run2.status).toBe("succeeded");
            const slice2Id = run2.publishedSliceIds![0]!;
            expect(slice2Id).not.toBe(slice1Id);

            // 当前活跃榜单只有 3 本（甲、乙、丁），丙已干净退出，绝无 2 本并列第 3 名
            const activeEntries = store.readPlatformSnapshots("alpha", "2026-12-26");
            expect(activeEntries.map((e) => e.work.platformWorkId)).toEqual(["a1", "a2", "a4"]);
            expect(store.getSlicesByIds([slice1Id]).slices[0]?.status).toBe("superseded");

            // 作品主档已归档曾用名“旧书名甲”，而读取旧切片 1 仍还原当时的历史书名“旧书名甲”
            const workA1 = store.getWork("alpha:a1");
            expect(workA1?.title).toBe("新书名甲");
            expect(workA1?.formerTitles?.map((f) => f.title)).toContain("旧书名甲");
            const historicalEntries = store.readEntriesForSlices([slice1Id]);
            expect(historicalEntries.find((e) => e.work.platformWorkId === "a1")?.work.title).toBe("旧书名甲");

            // 3. 随后重采发生 schema-drift 失败时，绝不覆盖刚才已发布的完整切片 2
            alphaShouldFailDrift = true;
            const runFail = await coordinator.collectBoards({boardIds: ["alpha:main"], snapshotDate: "2026-12-26"});
            expect(runFail.status).toBe("failed");
            expect(store.listActiveSlices({platform: "alpha", snapshotDate: "2026-12-26"}).map((s) => s.sliceId)).toEqual([slice2Id]);
            alphaShouldFailDrift = false;

            // 4. Mode C 手贴 1 条局部节选（manual_excerpt）独立存为 excerpt_only，绝不顶替完整活跃切片 2
            const manualCommit = coordinator.commitManualSnapshot({
                platform: "alpha",
                boardId: "alpha:main",
                genderChannel: "male",
                snapshotDate: "2026-12-26",
                coverageKind: "manual_excerpt",
                rawContent: "1. 《手贴节选书》 路人玄幻 88万热度 30万字",
            });
            expect(manualCommit.slice.status).toBe("excerpt_only");
            expect(store.listActiveSlices({platform: "alpha", snapshotDate: "2026-12-26"}).map((s) => s.sliceId)).toEqual([slice2Id]);

            // 5. 同批单站熔断：alpha:cdp_1 首次命中 captcha-timeout 后，alpha:cdp_2 立即熔断短路为 circuit-open，而 beta:main 并行成功入库
            const circuitRun = await coordinator.collectBoards({
                boardIds: ["alpha:cdp_1", "alpha:cdp_2", "beta:main"],
                snapshotDate: "2026-12-26",
                allowCdp: true,
            });
            expect(circuitRun.status).toBe("partial");
            expect(alphaCdpBoardCalls).toBe(1);
            expect(circuitRun.items.find((i) => i.boardId === "alpha:cdp_1")?.reasonCode).toBe("captcha-timeout");
            expect(circuitRun.items.find((i) => i.boardId === "alpha:cdp_2")?.reasonCode).toBe("circuit-open");
            expect(circuitRun.items.find((i) => i.boardId === "beta:main")?.status).toBe("ok");

            // 6. 番茄 WOFF1 字体缓存必须 >= 2 本独立书籍书名+作者明文核验一致才持久化写入 fonts/<sha256>.json
            const woffBytes = buildSyntheticFanqieWoff1([
                {codepoint: 0xe50b, charString: Uint8Array.from(Buffer.from(REAL_FANQIE_GLYPH_HEX["想"], "hex"))},
                {codepoint: 0xe521, charString: Uint8Array.from(Buffer.from(REAL_FANQIE_GLYPH_HEX["我"], "hex"))},
            ]);
            const decodedFont = decodeFanqieWoff1Font(woffBytes);
            const fontCache1 = new RadarFontCache(join(tmp, "font-1book"));
            const fontCache2 = new RadarFontCache(join(tmp, "font-2books"));

            const makeFanqieVerifyCtx = (bookCount: 1 | 2) => {
                const books = [
                    {bookId: "7001", bookName: "系统\ue50b害\ue521", author: "甲作者", read_count: "100000", wordNumber: "300000", creationStatus: 1},
                    ...(bookCount === 2
                        ? [{bookId: "7002", bookName: "\ue521\ue50b修仙", author: "乙作者", read_count: "90000", wordNumber: "250000", creationStatus: 1}]
                        : []),
                ];
                const fqHttp = new DirectHttpClient({
                    clock,
                    minIntervalMs: 0,
                    fetch: (async (u: string | URL | Request) => {
                        const url = String(u);
                        if (url.includes("fanqienovel.com/rank/")) {
                            const state = {rank: {category_list: [{category_id: "262", category_name: "都市脑洞"}], book_list: books}};
                            return new Response(
                                `<html><style>@font-face{src:url("https://lf6-awef.bytetos.com/obj/awesome-font/c/v2test.woff2")}</style><script>window.__INITIAL_STATE__ = ${JSON.stringify(state)};</script></html>`,
                                {status: 200},
                            );
                        }
                        if (url.endsWith(".woff")) return new Response(woffBytes, {status: 200});
                        if (url.includes("/api/rank/category/list")) return new Response(JSON.stringify({code: 0, data: {book_list: books}}), {status: 200});
                        if (url.includes("book_id=7001") || url.includes("bookId=7001") || url.includes("7001")) {
                            return new Response(JSON.stringify({code: 0, data: {bookId: "7001", bookName: "系统想害我", author: "甲作者"}}), {status: 200});
                        }
                        if (url.includes("7002")) {
                            return new Response(JSON.stringify({code: 0, data: {bookId: "7002", bookName: "我想修仙", author: "乙作者"}}), {status: 200});
                        }
                        return new Response("not found", {status: 404});
                    }) as unknown as typeof fetch,
                });
                return {
                    http: fqHttp,
                    clock: {now: () => clock.now(), timezone: () => "Asia/Shanghai"},
                    signal: new AbortController().signal,
                    budget: {maxPages: 1, maxItems: 30, timeoutMs: 10_000, maxCategoriesPerBoard: 1, limitPerCategory: 10},
                    snapshotDate: "2026-12-26",
                    allowCdp: false,
                    reportDiagnostic: () => {},
                };
            };

            await createFanqieProvider({fontCache: fontCache1}).fetchBoard("fanqie:male_read", makeFanqieVerifyCtx(1));
            expect(fontCache1.get(decodedFont.fontSha256)).toBeNull();

            await createFanqieProvider({fontCache: fontCache2}).fetchBoard("fanqie:male_read", makeFanqieVerifyCtx(2));
            expect(fontCache2.get(decodedFont.fontSha256)).not.toBeNull();
        } finally {
            coordinator.close();
        }
    });

    it("无模型确定性定时直采与跨日休眠唤醒：全程零模型调用、跨 3 天休眠唤醒只补当日 1 份切片绝不伪补缺日、保护星标清理预演", async () => {
        const tmp = await createTestTmpRoot("nb-radar", "direct-scheduler-and-cleanup");
        tempDirs.push(tmp);
        const radarDir = join(tmp, "radar");
        // 初始时间：2026-12-23 09:00:00 +08:00
        const clock = createManualRadarClock(Date.parse("2026-12-23T01:00:00Z"));
        const store = openRadarStore({radarDir});
        const registry = new RadarSourceRegistry();

        registry.register({
            platform: "sched_plat",
            displayName: "定时直采测试站",
            primaryHeatMetric: "reads",
            metrics: [{
                key: "reads",
                label: "在读",
                valueKind: "number",
                format: "compact",
                temporalKind: "rolling_gauge",
                higherIsBetter: true,
                precisionKind: "exact",
                primary: true,
                metricGroup: "sp_reads",
            }],
            boards: [{
                boardId: "sched_plat:hot",
                platform: "sched_plat",
                displayName: "热榜",
                endpointKind: "api",
                boardKind: "rank",
                genderChannel: "male",
                metricGroup: "sp_reads",
                primaryMetricKey: "reads",
                requiredFields: ["title"],
                periodKind: "daily_rolling",
                minExpectedItems: 1,
                perGenreCap: null,
                preferredMode: "direct",
                fallbackMode: null,
                descriptorVersion: 1,
            }],
            capabilities: {
                boards: "full",
                newBookLibrary: "unsupported",
                bookDetail: "unsupported",
                toc: "unsupported",
                freeChapterContent: "unsupported",
                vipChapterContent: "unsupported",
                bookReviews: "unsupported",
                chapterComments: "unsupported",
                paragraphComments: "unsupported",
            },
            async fetchBoard(boardId, ctx) {
                expect(ctx.allowCdp).toBe(false);
                expect(ctx.unattended).toBe(true);
                return {
                    status: "ok",
                    modeUsed: "direct",
                    warnings: [],
                    data: {
                        boardId,
                        platform: "sched_plat",
                        snapshotDate: ctx.snapshotDate,
                        entries: [1, 2].map((n) => ({
                            boardId,
                            subGenreKey: "都市",
                            rankPos: n,
                            primaryMetricKey: "reads",
                            primaryMetricValue: 50_000 - n * 1000,
                            metricRawText: "5万",
                            extraMetrics: {reads: 50_000 - n * 1000},
                            work: {
                                workUid: `sched_plat:w${String(n)}_${ctx.snapshotDate}`,
                                platform: "sched_plat",
                                platformWorkId: `w${String(n)}_${ctx.snapshotDate}`,
                                canonicalWorkId: `sched_plat:w${String(n)}_${ctx.snapshotDate}`,
                                title: `日更作品_${String(n)}_${ctx.snapshotDate}`,
                                authorRaw: "作者",
                                authorNorm: "作者",
                                genderChannel: "male",
                                mainCategory: "都市",
                                subCategory: "",
                                tags: [],
                                stylelabDomain: null,
                                serialStatus: "ongoing",
                                wordCount: 150_000,
                                chapterCount: null,
                                introText: "",
                                coverUrl: null,
                                sourceUrl: null,
                                latestChapterTitle: null,
                                latestUpdatedAt: null,
                                primaryMetricKey: "reads",
                                primaryMetricValue: 50_000 - n * 1000,
                                extraMetrics: {reads: 50_000 - n * 1000},
                            },
                        })),
                    },
                };
            },
        });

        const coordinator = new RadarCoordinator({radarDir, store, registry, clock, timeZone: "Asia/Shanghai"});
        const scheduler = new RadarDirectScheduler({
            store,
            runner: coordinator,
            clock: {now: () => clock.now(), timezone: () => "Asia/Shanghai"},
        });

        try {
            scheduler.configure({
                enabled: true,
                dailyHour: 8,
                dailyMinute: 30,
                timezone: "Asia/Shanghai",
                platforms: ["sched_plat"],
            });

            // 2026-12-23 09:00 首次触发成功
            const tick1 = await scheduler.tick();
            expect(tick1.triggered).toBe(true);
            expect(tick1.reason).toBe("executed");

            // 同日重复唤醒幂等跳过
            const tickDup = await scheduler.tick();
            expect(tickDup.triggered).toBe(false);
            expect(tickDup.reason).toBe("already_executed_today");

            // 模拟机器休眠跨越 3 个日历日，直接跳到 2026-12-26 10:15 +08:00
            clock.advance(3 * 86_400_000 + 3600_000);
            const tickWake = await scheduler.tick();
            expect(tickWake.triggered).toBe(true);
            expect(tickWake.run?.snapshotDate).toBe("2026-12-26");

            // 错过的 12-24、12-25 保持诚实缺口，绝不把今日数据回填冒充昨日
            expect(store.listAvailableSnapshotDates("sched_plat")).toEqual(["2026-12-26", "2026-12-23"]);

            // 将 12-23 的 w1 设为星标盯盘，执行 cutoffDate = "2026-12-25" 的两阶段清理预演与清理
            ensureLocalSalt(radarDir);
            mkdirSync(join(radarDir, "exports"), {recursive: true});
            writeFileSync(join(radarDir, "exports", "keep.txt"), "keep", "utf8");
            coordinator.setWorkStarred({
                workUid: "sched_plat:w1_2026-12-23",
                starred: true,
                watchNote: "重点跟进",
            });

            const breakdown = coordinator.measureStorageBreakdown();
            expect(breakdown.sqliteTotalBytes).toBeGreaterThan(0);

            const cleanupPreview = coordinator.previewCleanup("2026-12-25");
            expect(cleanupPreview.protectedStarredWorkCount).toBe(1);
            expect(cleanupPreview.preservesExports).toBe(true);
            expect(cleanupPreview.preservesSaltKey).toBe(true);
            expect(cleanupPreview.deletableSliceCount).toBe(1);

            const cleaned = coordinator.executeCleanup("2026-12-25");
            expect(cleaned.deletedSlices).toBe(1);
            // 星标作品、当前 12-26 切片、exports/ 与 salt.key 均完好保留
            expect(store.getWork("sched_plat:w1_2026-12-23")?.isStarred).toBe(true);
            expect(existsSync(join(radarDir, "exports", "keep.txt"))).toBe(true);
            expect(existsSync(join(radarDir, "salt.key"))).toBe(true);
            expect(store.listAvailableSnapshotDates("sched_plat")).toEqual(["2026-12-26"]);
        } finally {
            scheduler.stop();
            coordinator.close();
        }
    });

    it("语料硬边界：付费墙先于请假条、12 段全量负样本导出、reply_count>=3 门槛、加固脱敏、真实 git check-ignore、改稿重锚与阅读/拆书/立项桥接", async () => {
        const tmp = await createTestTmpRoot("nb-radar", "corpus-v2-bridges");
        tempDirs.push(tmp);
        const radarDir = join(tmp, "radar");
        const store = openRadarStore({radarDir});
        const registry = new RadarSourceRegistry();
        for (const p of createBuiltinProviders({radarDir})) registry.register(p);
        const coordinator = new RadarCoordinator({radarDir, store, registry});

        try {
            // 1. 120 字 VIP 付费墙/试读残页必须先以 auth-required 拦截，绝不误标为 <300 字 isAuthorNoteOnly
            let paywallErr: unknown = null;
            try {
                buildFetchedChapterPayload({
                    workUid: "qidian:9001",
                    chapterId: "vip_shell",
                    chapterIndex: 25,
                    chapterTitle: "第25章 入V大章",
                    isVip: true,
                    bodyText: "殿门缓缓开启，一缕寒光自檐下掠过。\n本章为VIP章节，请订阅后阅读完整内容，支持正版。",
                    authorPsText: null,
                });
            } catch (err) {
                paywallErr = err;
            }
            expect(isRadarError(paywallErr, "auth-required")).toBe(true);

            // 2. 加固脱敏：无 @ 回复引用、谐音企鹅裙、手机号形状的数字一律脱敏，知名作者名完好保留
            const redactedSample = redactCommentText(
                "回复 李四：企鹅裙：87654321 进来催更，手机 13812345678，这段辰东味太正了，战力直接飙到 13800000000！",
            );
            expect(redactedSample).toContain("回复 @读者");
            expect(redactedSample).not.toContain("李四");
            expect(redactedSample).not.toContain("87654321");
            expect(redactedSample).not.toContain("13812345678");
            expect(redactedSample).toContain("辰东");
            expect(redactedSample).not.toContain("13800000000");

            // 3. 12 段章节（3 段有评 + 9 段零评负样本 + 面板段 + 短尾玩梗段 + replyCount=2 不进争议桶）
            store.upsertWork({
                workUid: "qidian:9001",
                platform: "qidian",
                platformWorkId: "9001",
                canonicalWorkId: "qidian:9001",
                title: "星渊剑主",
                authorRaw: "辰北",
                authorNorm: "辰北",
                genderChannel: "male",
                mainCategory: "玄幻",
                subCategory: "东方玄幻",
                tags: ["剑道", "系统面板"],
                stylelabDomain: null,
                serialStatus: "ongoing",
                wordCount: 320_000,
                chapterCount: 100,
                introText: "剑斩星渊。",
                coverUrl: null,
                sourceUrl: null,
                latestChapterTitle: null,
                latestUpdatedAt: null,
                primaryMetricKey: "monthly_tickets",
                primaryMetricValue: 12_000,
                extraMetrics: {monthly_tickets: 12_000},
            });

            const twelveParas = [
                "夜雪落在断剑崖上，寒铁嗡鸣不止。",
                "「师兄，这一剑你接得住吗？」苏清寒横剑问道。",
                "林恩微微笑道：“接不住也得接，身后便是万家灯火。”",
                "【姓名：林恩 | 境界：化神三层 | 剑意：98% | 灵力：12500】",
                "风声骤紧，松涛如怒海翻腾。",
                "崖底古阵亮起一道幽蓝弧光。",
                "残破石碑上的铭文逐寸剥落。",
                "远处钟楼传来三声沉闷暮鼓。",
                "飞鸟惊起，掠过暗紫色的天幕。",
                "一滴滚烫的血珠坠入雪泥之中。",
                "剑气轰然炸开，整座山门随之震颤！<img src=x onerror=alert(1)>",
                "打卡",
            ];
            const chV1 = buildFetchedChapterPayload({
                workUid: "qidian:9001",
                chapterId: "c1",
                chapterIndex: 1,
                chapterTitle: "001 断剑崖试剑。",
                isVip: false,
                bodyText: twelveParas.join("\n"),
                authorPsText: "感谢大家追读！<script>alert(2)</script>",
                authorNoteSeparation: "native_dom",
                capturedAt: "2026-12-26T10:00:00.000Z",
            });

            expect(chV1.paragraphs).toHaveLength(12);
            expect(chV1.paragraphs[3]!.isStatPanel).toBe(true);
            expect(chV1.paragraphs[11]!.isShortOrTailMeme).toBe(true);

            const salt = ensureLocalSalt(radarDir);
            const statsV1 = computeParagraphCommentStats(
                chV1.paragraphs,
                [
                    {
                        paraIndex: 1,
                        reportedCommentCount: 15,
                        comments: [
                            {rawCommentId: "p1_top", text: "台词太帅了！", likeCount: 80, replyCount: 4},
                            // replyCount=2 未达到 >=3 门槛，绝不进入 high_reply_controversial
                            {rawCommentId: "p1_low_reply", text: "一般般吧", likeCount: 0, replyCount: 2},
                        ],
                    },
                    {
                        paraIndex: 10,
                        reportedCommentCount: 45,
                        comments: [
                            {rawCommentId: "p10_top", text: "炸裂开篇！", likeCount: 200, replyCount: 6},
                            {rawCommentId: "p10_debate", text: "化神三层怎么可能劈开护山大阵？", likeCount: 1, replyCount: 12},
                        ],
                    },
                    {
                        paraIndex: 11,
                        reportedCommentCount: 30,
                        comments: [{rawCommentId: "p11_meme", text: "前排爪印", likeCount: 5, replyCount: 0}],
                    },
                ],
                {
                    salt,
                    platform: "qidian",
                    workUid: "qidian:9001",
                    chapterId: "c1",
                    contentSha256: chV1.contentSha256,
                    visibility: "complete",
                    topLikedLimit: 1,
                    controversialLimit: 2,
                    timeZone: "UTC",
                },
            );

            // 9 段零评 -> 中位数为 0 -> medianBaselineZero: true，同时拉普拉斯平滑 chapterMeanRatio > 0
            expect(statsV1[10]!.medianBaselineZero).toBe(true);
            expect(statsV1[10]!.chapterMeanRatio).toBeGreaterThan(2);
            expect(statsV1[1]!.topComments.some((c) => c.sampleBucket === "high_reply_controversial")).toBe(false);
            expect(statsV1[10]!.topComments.some((c) => c.sampleBucket === "high_reply_controversial")).toBe(true);

            store.saveChapterAndComments({
                chapter: {
                    ...chV1,
                    visibility: {
                        body: {status: "complete", capturedAt: "2026-12-26T10:00:00.000Z", reasonCode: null},
                        paraCounts: {status: "complete", capturedAt: "2026-12-26T10:00:00.000Z", reasonCode: null, observedParas: 12, totalParas: 12},
                        paraDetails: {status: "partial", capturedAt: "2026-12-26T10:00:00.000Z", reasonCode: null},
                        chapterComments: {status: "complete", capturedAt: "2026-12-26T10:00:00.000Z", reasonCode: null},
                        bookReviews: {status: "uncollected", capturedAt: null, reasonCode: null},
                    },
                },
                paragraphStats: statsV1,
                chapterComments: [],
                capturedAt: "2026-12-26T10:00:00.000Z",
            });

            // 4. 真实 git check-ignore 护栏：在临时真 Git 仓库中测试未忽略目录、已忽略目录、指向 .nbook 的软链与外部调用方限制
            const gitRepo = join(tmp, "real-git-repo");
            mkdirSync(gitRepo, {recursive: true});
            spawnSync("git", ["init", "-q"], {cwd: gitRepo});
            writeFileSync(join(gitRepo, ".gitignore"), "ignored-corpus/\n", "utf8");

            // 即使目录名带 .local，只要未被 .gitignore 真实忽略就必须以 unsafe-export-path 拒绝！
            let unignoredLocalErr: unknown = null;
            try {
                coordinator.exportStyleLab({outDir: join(gitRepo, ".local-unignored", "batch1")});
            } catch (err) {
                unignoredLocalErr = err;
            }
            expect(isRadarError(unignoredLocalErr, "unsafe-export-path")).toBe(true);

            // 软链逃逸指向作品 .nbook/ 目录同样必须拒绝
            const projectNbook = join(tmp, "novel-proj", ".nbook");
            mkdirSync(projectNbook, {recursive: true});
            const sneakyLink = join(tmp, "sneaky-export-link");
            symlinkSync(projectNbook, sneakyLink);
            let symlinkErr: unknown = null;
            try {
                coordinator.exportStyleLab({outDir: join(sneakyLink, "sub")});
            } catch (err) {
                symlinkErr = err;
            }
            expect(isRadarError(symlinkErr, "unsafe-export-path")).toBe(true);

            // 外部 Agent/MCP 调用严禁自定义 outDir
            let extPathErr: unknown = null;
            try {
                coordinator.exportStyleLab({outDir: join(tmp, "ext-custom"), isExternalCaller: true});
            } catch (err) {
                extPathErr = err;
            }
            expect(isRadarError(extPathErr, "export-path-disallowed-for-external")).toBe(true);

            // 真实被 .gitignore 忽略的目录放行，且 para_comments.jsonl 全量导出 12 段（含 9 段 0 评负样本）
            const ignoredExportDir = join(gitRepo, "ignored-corpus", "v1");
            const manifest = coordinator.exportStyleLab({outDir: ignoredExportDir});
            expect(manifest.row_counts.para_comments).toBe(12);
            const exportedParaLines = readFileSync(join(manifest.out_dir!, "para_comments.jsonl"), "utf8").trim().split("\n");
            expect(exportedParaLines).toHaveLength(12);
            const zeroCommentRows = exportedParaLines.map((l) => JSON.parse(l) as {comment_count: number}).filter((r) => r.comment_count === 0);
            expect(zeroCommentRows).toHaveLength(9);

            // 5. nb-reader HTML 实体强制转义投影（封死 XSS）与作话 commentable: false
            const readerBlocks = projectChapterToReaderBlocks(chV1);
            expect(readerBlocks).toHaveLength(13);
            expect(readerBlocks[10]!.renderedHtml).toContain("&lt;img src=x onerror=alert(1)&gt;");
            expect(readerBlocks[10]!.renderedHtml).not.toContain("<img");
            expect(readerBlocks[12]!).toMatchObject({
                blockType: "author-note",
                paragraphKey: null,
                commentable: false,
            });
            expect(readerBlocks[12]!.renderedHtml).toContain("&lt;script&gt;");

            // 6. nb-story 连续前缀校验、非标标题规范化与 +1 偏移对齐
            const noteCh2 = buildFetchedChapterPayload({
                workUid: "qidian:9001",
                chapterId: "c2",
                chapterIndex: 2,
                chapterTitle: "请假一天",
                isVip: false,
                bodyText: "卡文请假一天。",
                authorPsText: null,
            });
            const ch3 = buildFetchedChapterPayload({
                workUid: "qidian:9001",
                chapterId: "c3",
                chapterIndex: 3,
                chapterTitle: "003 镜光初现。",
                isVip: false,
                bodyText: "第三章第一段正文。\n第三章第二段正文。",
                authorPsText: null,
            });
            const contiguousBridge = prepareStoryIngestBridge({
                platform: "qidian",
                platformWorkId: "9001",
                chapters: [chV1, noteCh2, ch3],
            });
            expect(contiguousBridge.canAppendToStory).toBe(true);
            expect(contiguousBridge.skippedAuthorNoteChapterIds).toEqual(["c2"]);
            expect(contiguousBridge.contiguousIngestText).toContain("第1章 断剑崖试剑");
            expect(contiguousBridge.contiguousIngestText).toContain("第3章 镜光初现");
            expect(contiguousBridge.paragraphAlignments[0]!.storyParagraphNumber).toBe(
                contiguousBridge.paragraphAlignments[0]!.paraIndex + 1,
            );

            const gappedBridge = prepareStoryIngestBridge({
                platform: "qidian",
                platformWorkId: "9001",
                chapters: [chV1, {...ch3, chapterId: "c4", chapterIndex: 4}],
            });
            expect(gappedBridge.canAppendToStory).toBe(false);
            expect(gappedBridge.discretePreviewOnly).toBe(true);
            expect(gappedBridge.gapAtChapterIndex).toBe(2);

            // 7. 章节修订重锚：作者修改了第 10 段正文，第 1 段未变 -> 第 1 段评论重锚成功，第 10 段旧评标为 staleRevision
            const oldRefPara1 = {
                workUid: "qidian:9001",
                chapterId: "c1",
                contentSha256: chV1.contentSha256,
                paraId: chV1.paragraphs[1]!.paraId,
                paraSha256: chV1.paragraphs[1]!.paraSha256,
                chapterIndex: 1,
                paraIndex: 1,
                capturedAt: "2026-12-26T10:00:00.000Z",
            };
            const oldRefPara10 = {
                ...oldRefPara1,
                paraId: chV1.paragraphs[10]!.paraId,
                paraSha256: chV1.paragraphs[10]!.paraSha256,
                paraIndex: 10,
            };

            const editedParas = [...twelveParas];
            editedParas[10] = "剑气如银河倾泻，整座护山大阵瞬间崩解为漫天流萤！";
            const chV2 = buildFetchedChapterPayload({
                workUid: "qidian:9001",
                chapterId: "c1",
                chapterIndex: 1,
                chapterTitle: "001 断剑崖试剑",
                isVip: false,
                bodyText: editedParas.join("\n"),
                authorPsText: null,
                capturedAt: "2026-12-27T10:00:00.000Z",
            });
            const reanchorResult = store.saveChapterAndComments({
                chapter: chV2,
                paragraphStats: [],
                chapterComments: [],
                capturedAt: "2026-12-27T10:00:00.000Z",
            });
            expect(reanchorResult.reanchoredComments).toBeGreaterThanOrEqual(1);
            expect(reanchorResult.staleComments).toBeGreaterThanOrEqual(1);

            // 未修改的第 1 段旧哈希仍可定位，已改稿的第 10 段旧引用以 stale-revision 拒绝防张冠李戴
            expect(coordinator.verifyTextEvidenceRef({...oldRefPara1, contentSha256: chV2.contentSha256}).paraIndex).toBe(1);
            let staleRefErr: unknown = null;
            try {
                coordinator.verifyTextEvidenceRef(oldRefPara10);
            } catch (err) {
                staleRefErr = err;
            }
            expect(isRadarError(staleRefErr, "stale-revision")).toBe(true);

            // 8. 五站分类 -> 开书 contract-v1 10 主类确定性映射（含单主类高置信与跨主类候选列表）
            expect(mapPlatformCategoryToGenesis({platform: "fanqie", mainCategory: "都市日常"}).recommendedGenre).toBe("urban_modern");
            const ambiguousBrainhole = mapPlatformCategoryToGenesis({platform: "fanqie", mainCategory: "都市脑洞"});
            expect(ambiguousBrainhole.confidence).toBe("ambiguous");
            expect(ambiguousBrainhole.candidateGenres).toContain("urban_modern");
            expect(mapPlatformCategoryToGenesis({platform: "qidian", mainCategory: "仙侠"}).recommendedGenre).toBe("eastern_cultivation");
            expect(mapPlatformCategoryToGenesis({platform: "jjwxc", mainCategory: "古代言情"}).recommendedGenre).toBe("romance_relationship");
            expect(mapPlatformCategoryToGenesis({platform: "qimao", mainCategory: "科幻"}).recommendedGenre).toBe("scifi_futuristic");
            expect(mapPlatformCategoryToGenesis({platform: "ciweimao", mainCategory: "动漫穿越"}).recommendedGenre).toBe("acg_derivative");
        } finally {
            coordinator.close();
        }
    });

    it("确定性统计 v2 与四大看板 RPC：线性分位、双轨 newBookRatio、跨月清零保护、公共深度防假掉榜、NULLS LAST 游标、盯盘防丢、三章对照、CSV 防注入与零污染立项交接", async () => {
        // 1. 线性插值分位 (n-1)p 精确断言
        const qSample = [10_000, 20_000, 30_000, 40_000];
        expect(computeLinearQuantile(qSample, 0.25)).toBe(17_500);
        expect(computeLinearQuantile(qSample, 0.5)).toBe(25_000);
        expect(computeLinearQuantile(qSample, 0.75)).toBe(32_500);

        // 2. 公共深度 Top min(D1, D2) 防假掉榜 + 跨月 periodic_monthly 禁暴跌百分比
        const monthlyBoard: RadarBoardDescriptor = {
            boardId: "qidian:yuepiao",
            platform: "qidian",
            displayName: "月票榜",
            endpointKind: "mobile",
            boardKind: "rank",
            genderChannel: "male",
            metricGroup: "qidian_monthly",
            primaryMetricKey: "monthly_tickets",
            requiredFields: ["title"],
            periodKind: "monthly_reset",
            resetRule: {timezone: "Asia/Shanghai", dayOfMonth: 1, hour: 0},
            minExpectedItems: 1,
            perGenreCap: null,
            preferredMode: "direct",
            fallbackMode: null,
            descriptorVersion: 1,
        };
        const makeWorkEntry = (id: string, rank: number, tickets: number, depth: number, periodKey: string, obsIso: string) => ({
            boardId: "qidian:yuepiao",
            subGenreKey: "仙侠",
            rankPos: rank,
            primaryMetricKey: "monthly_tickets",
            primaryMetricValue: tickets,
            metricRawText: String(tickets),
            extraMetrics: {monthly_tickets: tickets},
            coveredDepth: depth,
            sourcePeriodKey: periodKey,
            observedAt: obsIso,
            work: {
                workUid: `qidian:${id}`,
                platform: "qidian",
                platformWorkId: id,
                canonicalWorkId: `qidian:${id}`,
                title: `作品_${id}`,
                authorRaw: "作者",
                authorNorm: "作者",
                genderChannel: "male" as const,
                mainCategory: "仙侠",
                subCategory: "",
                tags: [],
                stylelabDomain: null,
                serialStatus: "ongoing" as const,
                wordCount: 500_000,
                chapterCount: null,
                introText: "",
                coverUrl: null,
                sourceUrl: null,
                latestChapterTitle: null,
                latestUpdatedAt: null,
                primaryMetricKey: "monthly_tickets",
                primaryMetricValue: tickets,
                extraMetrics: {monthly_tickets: tickets},
            },
        });

        const nov30Entries = [
            makeWorkEntry("top1", 1, 80_000, 100, "2026-11", "2026-11-30T12:00:00Z"),
            makeWorkEntry("rank25", 25, 12_000, 100, "2026-11", "2026-11-30T12:00:00Z"),
        ];
        const dec01Entries = [
            makeWorkEntry("top1", 1, 3_500, 20, "2026-12", "2026-12-01T12:00:00Z"),
        ];
        const crossMonthTrends = computeBoardTrends({
            targetDate: "2026-12-01",
            baselineDate: "2026-11-30",
            requestedCompareDays: 1,
            currentEntries: dec01Entries,
            baselineEntries: nov30Entries,
            boardById: new Map([[monthlyBoard.boardId, monthlyBoard]]),
            metricByKey: new Map([[
                "monthly_tickets",
                {
                    key: "monthly_tickets",
                    label: "月票",
                    valueKind: "number",
                    format: "compact",
                    temporalKind: "periodic_monthly",
                    higherIsBetter: true,
                    precisionKind: "exact",
                    primary: true,
                    metricGroup: "qidian_monthly",
                },
            ]]),
            historyDatesByWork: new Map([["qidian:top1", new Set(["2026-11-28", "2026-12-01"])]]),
        });
        expect(crossMonthTrends.commonCoveredDepth).toBe(20);
        // 基期 #25 超出当期覆盖深度 Top 20，归入未观测而非假掉榜！
        expect(crossMonthTrends.dropped).toHaveLength(0);
        expect(crossMonthTrends.unobservedBeyondCommonDepthCount).toBe(1);
        // 跨越 12 月 1 日清零边界：禁止输出 -95.6% 假暴跌，periodResetCrossed=true 且 heatDeltaPct=null
        expect(crossMonthTrends.periodResetCrossed).toBe(true);
        expect(crossMonthTrends.streaking[0]?.heatDeltaPct).toBeNull();
        // 中间缺日（11-28 与 12-01）如实区分 observedPeriodsCount=2 与 consecutiveDaysOnBoard=1
        expect(crossMonthTrends.streaking[0]?.observedPeriodsCount).toBe(2);
        expect(crossMonthTrends.streaking[0]?.consecutiveDaysOnBoard).toBe(1);

        // 3. 四大看板 RPC、双轨 seat-penetration、NULLS LAST 排序、盯盘防丢、三章对照、CSV 公式注入防护与零污染立项交接
        const tmp = await createTestTmpRoot("nb-radar", "dashboard-rpc-v2");
        tempDirs.push(tmp);
        const radarDir = join(tmp, "radar");
        const store = openRadarStore({radarDir});
        const registry = new RadarSourceRegistry();
        for (const p of createBuiltinProviders({radarDir})) registry.register(p);
        const coordinator = new RadarCoordinator({radarDir, store, registry});

        try {
            // 写入七猫前一日（12-25）带热度的主榜快照，以及今日（12-26）部分缺热度的主榜 + 无热度数值的潜力新书库（seat-penetration）
            coordinator.importManualSnapshot({
                platform: "qimao",
                boardId: "qimao:male:hot_day",
                snapshotDate: "2026-12-25",
                genderChannel: "male",
                primaryMetricKey: "popularity_heat",
                rawContent: JSON.stringify([
                    {bookId: "qm1", title: "九霄剑主", author: "孤城", category: "玄幻", heat: 900_000, wordCount: 220_000, tags: ["剑道", "升级"]},
                    {bookId: "qm4_null", title: "未注水名次书", author: "素衣", category: "玄幻", heat: 480_000, wordCount: 255_000, tags: ["系统"]},
                    {bookId: "qm_watch_drop", title: "昨日星标书", author: "旧友", category: "玄幻", heat: 550_000, wordCount: 300_000, tags: ["剑道", "升级"]},
                ]),
            });
            coordinator.setWorkStarred({workUid: "qimao:qm_watch_drop", starred: true, watchNote: "观察掉榜后走势"});

            const hotSliceCommit = coordinator.importManualSnapshot({
                platform: "qimao",
                boardId: "qimao:male:hot_day",
                snapshotDate: "2026-12-26",
                genderChannel: "male",
                primaryMetricKey: "popularity_heat",
                rawContent: JSON.stringify([
                    {bookId: "qm1", title: "九霄剑主", author: "孤城", category: "玄幻", heat: 980_000, wordCount: 230_000, tags: ["剑道", "升级"]},
                    {bookId: "qm2", title: "星海剑尊", author: "寒江", category: "玄幻", heat: 720_000, wordCount: 190_000, tags: ["剑道", "升级"]},
                    {bookId: "qm3", title: "=1+1公式书名", author: "算子", category: "玄幻", heat: 610_000, wordCount: 210_000, tags: ["剑道", "升级"]},
                    {bookId: "qm4_null", title: "未注水名次书", author: "素衣", category: "玄幻", heat: null, wordCount: 260_000, tags: ["系统"]},
                ]),
            });
            const libSliceCommit = coordinator.importManualSnapshot({
                platform: "qimao",
                boardId: "qimao:mixed:library_new",
                snapshotDate: "2026-12-26",
                genderChannel: "mixed",
                primaryMetricKey: null,
                rawContent: JSON.stringify([
                    {bookId: "qm1", title: "九霄剑主", author: "孤城", category: "玄幻", wordCount: 230_000},
                    {bookId: "qm2", title: "星海剑尊", author: "寒江", category: "玄幻", wordCount: 190_000},
                    {bookId: "qm_lib_only", title: "潜力幼苗", author: "青苗", category: "玄幻", wordCount: 120_000},
                ]),
            });

            // 双轨 newBookRatio：七猫潜力新书库无数值热度，自动切换为 seat-penetration 席位渗透率
            const dashOverview = await coordinator.queryDashboardOverview({platform: "qimao", snapshotDate: "2026-12-26"});
            expect(dashOverview.databaseInitialized).toBe(true);
            const xuanhuan = dashOverview.overview?.genres.find((g) => g.genre === "玄幻");
            expect(xuanhuan?.newBookRatioQualification.basis).toBe("seat-penetration");
            expect(dashOverview.overview?.tagCombos.some((c) => c.tags.includes("剑道") && c.tags.includes("升级"))).toBe(true);

            // queryBoardWorksPage：升序和降序下 primaryMetricValue=null 的 qm4_null 均固定排在最后（NULLS LAST）
            const sliceIds = [hotSliceCommit.slice.sliceId, libSliceCommit.slice.sliceId];
            const descPage = coordinator.queryBoardWorksPage({
                platform: "qimao",
                sliceIds: [hotSliceCommit.slice.sliceId],
                sortField: "primaryMetricValue",
                sortDir: "desc",
                pageSize: 2,
            });
            expect(descPage.totalMatched).toBe(4);
            expect(descPage.rows.map((r) => r.platformWorkId)).toEqual(["qm1", "qm2"]);
            expect(descPage.nextCursor).not.toBeNull();

            const descPage2 = coordinator.queryBoardWorksPage({
                platform: "qimao",
                sliceIds: [hotSliceCommit.slice.sliceId],
                sortField: "primaryMetricValue",
                sortDir: "desc",
                pageSize: 2,
                cursor: descPage.nextCursor,
            });
            expect(descPage2.rows.map((r) => r.platformWorkId)).toEqual(["qm3", "qm4_null"]);
            // 今日 partial 缺热度的 qm4_null 今日热度保持 null，且准确分离带回昨日（2026-12-25）最后有效热度
            const qm4Row = descPage2.rows.find((r) => r.platformWorkId === "qm4_null")!;
            expect(qm4Row.primaryMetricValue).toBeNull();
            expect(qm4Row.lastKnownMetricDate).toBe("2026-12-25");
            expect(qm4Row.lastKnownMetricValue).toBe(480_000);

            // 筛选条件改变后旧游标以 cursor-invalid 拒绝
            let cursorErr: unknown = null;
            try {
                coordinator.queryBoardWorksPage({
                    platform: "qimao",
                    sliceIds: [hotSliceCommit.slice.sliceId],
                    mainCategory: "都市",
                    cursor: descPage.nextCursor,
                });
            } catch (err) {
                cursorErr = err;
            }
            expect(isRadarError(cursorErr, "cursor-invalid")).toBe(true);

            const ascPage = coordinator.queryBoardWorksPage({
                platform: "qimao",
                sliceIds: [hotSliceCommit.slice.sliceId],
                sortField: "primaryMetricValue",
                sortDir: "asc",
                pageSize: 10,
            });
            expect(ascPage.rows[ascPage.rows.length - 1]!.platformWorkId).toBe("qm4_null");

            // ★ 盯盘池防丢：已掉出今日主榜的 qm_watch_drop 仍完整返回，今日热度保持 null（绝不把昨日热度回填冒充今日），附带掉榜说明徽标
            const watchPage = coordinator.queryBoardWorksPage({
                platform: "qimao",
                sliceIds: [hotSliceCommit.slice.sliceId],
                watchlistOnly: true,
            });
            expect(watchPage.rows).toHaveLength(1);
            expect(watchPage.rows[0]!.workUid).toBe("qimao:qm_watch_drop");
            expect(watchPage.rows[0]!.primaryMetricValue).toBeNull();
            expect(watchPage.rows[0]!.watchlistStatusBadge).toContain("已掉出本榜");

            // 为 qm1 与 qm2 写入目录与章节（测试短章 <=25% 采样预算、第 3 章 VIP 锁章缺口不把第 4 章冒充第 3 章、单书档案与黄金三章并排对照）
            store.saveTocItems("qimao:qm1", [
                {chapterId: "1", chapterIndex: 1, volumeName: null, chapterTitle: "第1章 断剑", isVip: false, publishedAt: null, wordCount: 2000, sourceUrl: null},
                {chapterId: "2", chapterIndex: 2, volumeName: null, chapterTitle: "请假说明", isVip: false, isAuthorNoteOnlyHint: true, publishedAt: null, wordCount: 80, sourceUrl: null},
                {chapterId: "3", chapterIndex: 3, volumeName: null, chapterTitle: "第2章 剑鸣", isVip: false, publishedAt: null, wordCount: 2100, sourceUrl: null},
                {chapterId: "4", chapterIndex: 4, volumeName: null, chapterTitle: "第3章 锁章惊变", isVip: true, publishedAt: null, wordCount: 3000, sourceUrl: null},
                {chapterId: "5", chapterIndex: 5, volumeName: null, chapterTitle: "第4章 后续", isVip: false, publishedAt: null, wordCount: 2200, sourceUrl: null},
            ]);
            const samplingPreview = await coordinator.previewChapterSampling({
                workUid: "qimao:qm1",
                requestedNarrativeCount: 3,
                includeVip: false,
            });
            expect(samplingPreview.skippedAuthorNoteChapters.map((c) => c.chapterId)).toEqual(["2"]);
            expect(samplingPreview.hasLockedGap).toBe(true);
            expect(samplingPreview.lockedGapChapters.map((c) => c.chapterId)).toEqual(["4"]);
            // 绝不跨越锁章把第 5 条（第4章）冒充为前 3 章！
            expect(samplingPreview.plannedChapters.map((c) => c.chapterId)).toEqual(["1", "3"]);

            // 写入 4 段短章验证 hotParagraphs <= 25% 预算（最多返回 1 段）
            const shortCh = buildFetchedChapterPayload({
                workUid: "qimao:qm1",
                chapterId: "1",
                chapterIndex: 1,
                chapterTitle: "第1章 断剑",
                isVip: false,
                bodyText: [
                    "北风呼啸，少年擦亮手中残剑。",
                    "「这一剑，名为破晓！」剑光直刺苍穹。",
                    "院墙外的枯树应声折断。",
                    "“好快的剑！”老仆失声惊呼。",
                ].join("\n"),
                authorPsText: null,
            });
            const shortSalt = ensureLocalSalt(radarDir);
            const shortStats = computeParagraphCommentStats(
                shortCh.paragraphs,
                [
                    {paraIndex: 1, reportedCommentCount: 20, comments: [{rawCommentId: "s1", text: "帅！", likeCount: 30, replyCount: 1}]},
                    {paraIndex: 3, reportedCommentCount: 15, comments: [{rawCommentId: "s2", text: "快！", likeCount: 20, replyCount: 0}]},
                ],
                {salt: shortSalt, platform: "qimao", workUid: "qimao:qm1", chapterId: "1", contentSha256: shortCh.contentSha256, visibility: "complete"},
            );
            store.saveChapterAndComments({
                chapter: shortCh,
                paragraphStats: shortStats,
                chapterComments: [],
            });

            const budgetedHot = coordinator.hotParagraphs("qimao:qm1", {topK: 5, enforceModelBudget: true});
            const emittedByPara = new Map<number, string>();
            for (const item of budgetedHot) {
                if (item.paragraphText !== null) emittedByPara.set(item.paraIndex, item.paragraphText);
                if (item.previousParagraphText !== null) emittedByPara.set(item.paraIndex - 1, item.previousParagraphText);
                if (item.nextParagraphText !== null) emittedByPara.set(item.paraIndex + 1, item.nextParagraphText);
                if (item.controlParagraph?.paragraphText !== null && item.controlParagraph?.paragraphText !== undefined) {
                    emittedByPara.set(item.controlParagraph.paraIndex, item.controlParagraph.paragraphText);
                }
            }
            const totalEmittedCodepoints = [...emittedByPara.values()].reduce((s, txt) => s + Array.from(txt).length, 0);
            expect(totalEmittedCodepoints).toBeLessThanOrEqual(Math.floor(shortCh.charCount * 0.25));
            // 超出短章 25% 原文占比上限的后续条目退化为仅返回定位锚点与计数（paragraphText: null）
            expect(budgetedHot.some((item) => item.paragraphText === null && item.evidenceRef.chapterId === "1")).toBe(true);

            const dossier = coordinator.queryWorkDossier({workUid: "qimao:qm1", sliceIds});
            expect(dossier.work.title).toBe("九霄剑主");
            expect(dossier.defaultSelectedParaIndex).toBe(1);
            expect(dossier.genesisMapping.recommendedGenre).toBe("eastern_cultivation");

            const paraCtx = coordinator.queryChapterParagraphContext({
                workUid: "qimao:qm1",
                chapterId: "1",
                paraIndex: 1,
            });
            expect(paraCtx.currentParagraph?.paraIndex).toBe(1);
            expect(paraCtx.previousParagraph?.paraIndex).toBe(0);
            expect(paraCtx.nextParagraph?.paraIndex).toBe(2);

            // 跨平台叠线对照必须以 compare-incomparable 拒绝
            store.upsertWork({
                ...dossier.work,
                workUid: "fanqie:fq_other",
                platform: "fanqie",
                platformWorkId: "fq_other",
                canonicalWorkId: "fanqie:fq_other",
            });
            let incompErr: unknown = null;
            try {
                coordinator.queryWorkDossier({workUid: "qimao:qm1", compareWorkUid: "fanqie:fq_other"});
            } catch (err) {
                incompErr = err;
            }
            expect(isRadarError(incompErr, "compare-incomparable")).toBe(true);

            // 黄金三章并排对照（同平台 qm1 vs qm2）
            const triptych = coordinator.queryOpeningTriptych({workUids: ["qimao:qm1", "qimao:qm2"]});
            expect(triptych.columns).toHaveLength(2);
            expect(triptych.columns[0]!.chapters[0]!.openingParagraphText).toContain("北风呼啸");
            expect(triptych.columns[0]!.chapters[0]!.controlParagraph).not.toBeNull();
            expect(triptych.columns[0]!.chapters[0]!.controlParagraph?.paragraphText).toBeTruthy();

            // 同源 CSV 数表导出（防公式注入：`=1+1公式书名` 首字符加单引号转义为 `'=1+1公式书名`）与 Markdown 选题简报
            const csvPreview = coordinator.previewExportOrBrief({
                kind: "csv_table",
                platform: "qimao",
                sliceIds: [hotSliceCommit.slice.sliceId],
            });
            expect(csvPreview.contentText).toContain("'=1+1公式书名");

            const briefPreview = coordinator.previewExportOrBrief({
                kind: "markdown_brief",
                platform: "qimao",
                sliceIds,
            });
            expect(briefPreview.contentText).toContain(hotSliceCommit.slice.sliceId);
            expect(briefPreview.contentText).not.toContain("北风呼啸，少年擦亮手中残剑");

            // 零竞品污染立项交接：prefillDraft.title 固定为空，竞品书名隔离在 privateNotes，aiNotes 自动剥离对标书名
            const handoff = coordinator.prepareBookOpeningHandoff({
                platform: "qimao",
                mainCategory: "玄幻",
                tags: ["剑道", "升级"],
                sliceIds,
                referenceWorkUids: ["qimao:qm1"],
                authorDirectionNote: "想写一个类似《九霄剑主》但主角是铸剑师的慢热群像",
                approvedAiPrinciples: ["借鉴九霄剑主第一章三句内亮出核心冲突的快节奏切入"],
            });
            expect(handoff.prefillDraft.title).toBe("");
            expect(handoff.prefillDraft.recommendedGenre).toBe("eastern_cultivation");
            expect(handoff.prefillDraft.seedNote).not.toContain("九霄剑主");
            expect(handoff.notesSplit.privateNotes[0]?.content).toContain("九霄剑主");
            // 备忘是给作者看的正文：写平台与指标的显示名，不写内部 id
            expect(handoff.notesSplit.privateNotes[0]?.title).toContain("七猫");
            expect(`${handoff.notesSplit.privateNotes[0]?.title ?? ""}${handoff.notesSplit.privateNotes[0]?.content ?? ""}`)
                .not.toMatch(/qimao|popularity_heat|read_count|=/u);
            expect(handoff.notesSplit.aiNotes[0]?.principle).not.toContain("九霄剑主");
        } finally {
            coordinator.close();
        }
    });

    it("审查回归集（MF-1 / MF-3 / MF-4 / SF-2 / SF-5 / SF-6）：WAL 跨进程并发只读与短持锁、七猫补采单站熔断、三站白名单与挑战跳过、空作者双书核验、未改稿热评替换与非 BMP 段落切片往返", async () => {
        const tmp = await createTestTmpRoot("nb-radar", "wave1-review-regressions");
        tempDirs.push(tmp);
        const radarDir = join(tmp, "radar");
        const clock = createManualRadarClock(Date.parse("2026-12-26T10:00:00Z"));

        // 1. MF-3：三站生产白名单严禁包含 127.0.0.1 或 localhost，默认实例直连回环地址被白名单拒绝
        for (const hosts of [JJWXC_ALLOWED_HOSTS, QIMAO_ALLOWED_HOSTS, CIWEIMAO_ALLOWED_HOSTS]) {
            expect(hosts).not.toContain("127.0.0.1");
            expect(hosts).not.toContain("localhost");
        }
        const guardHttp = new DirectHttpClient({
            clock,
            minIntervalMs: 0,
            maxRetries: 0,
            fetch: (async () => new Response("should never reach loopback", {status: 200})) as unknown as typeof fetch,
        });
        const loopbackBlocked = await guardHttp.getText("http://127.0.0.1:9222/json/version", {
            allowedHosts: JJWXC_ALLOWED_HOSTS,
        });
        expect(loopbackBlocked.ok).toBe(false);

        // 2. MF-1：主协调器写完快照保持存活 + 写租约持锁期间，同进程 readOnly/lazy 与跨子进程只读查询全部零报错并发可读，第二写者互斥报 database-locked
        const writerStore = openRadarStore({radarDir});
        const writerRegistry = new RadarSourceRegistry();
        for (const p of createBuiltinProviders()) writerRegistry.register(p);
        const writerCoord = new RadarCoordinator({radarDir, store: writerStore, registry: writerRegistry, clock});

        try {
            const preview = writerCoord.previewManualSnapshot({
                platform: "qidian",
                boardId: "qidian:male:yuepiao",
                genderChannel: "male",
                snapshotDate: "2026-12-26",
                coverageKind: "full_board",
                rawContent: "1. 《星海铁律》 铸星客 玄幻 35万字 12000",
            });
            writerCoord.commitManualSnapshot({
                platform: "qidian",
                boardId: "qidian:male:yuepiao",
                genderChannel: "male",
                snapshotDate: "2026-12-26",
                coverageKind: "full_board",
                previewToken: preview.previewToken,
                rawContent: "1. 《星海铁律》 铸星客 玄幻 35万字 12000",
            });

            // 主协调器未关闭（空闲态锁已释放）：同目录新建 readOnly、lazy 与跨子进程读取均零报错成功
            const roStore = openRadarStore({radarDir, readOnly: true});
            const roRegistry = new RadarSourceRegistry();
            for (const p of createBuiltinProviders()) roRegistry.register(p);
            const roCoord = new RadarCoordinator({radarDir, store: roStore, registry: roRegistry, clock});

            const lazyStore2 = openRadarStore({radarDir, lazy: true});
            const lazyRegistry2 = new RadarSourceRegistry();
            for (const p of createBuiltinProviders()) lazyRegistry2.register(p);
            const lazyCoord2 = new RadarCoordinator({radarDir, store: lazyStore2, registry: lazyRegistry2, clock});

            try {
                expect((await roCoord.status("qidian")).platforms[0]?.storedWorkCount).toBe(1);
                expect(lazyCoord2.overview({platform: "qidian", snapshotDate: "2026-12-26"}).totalUniqueWorks).toBe(1);

                // 模拟在途写批次正持有 radar.lock：WAL 只读查询与独立子进程只读查询照常成功，第二写者写入立即报 database-locked
                const activeLease = writerStore.acquireWriteSession!();
                try {
                    const dashWhileLocked = await roCoord.queryDashboardOverview({platform: "qidian", snapshotDate: "2026-12-26"});
                    expect(dashWhileLocked.overview?.totalUniqueWorks).toBe(1);

                    const childEval = spawnSync(
                        process.execPath,
                        [
                            "-e",
                            `import {openRadarStore} from "./src/bun-sqlite";
                             import {RadarCoordinator, RadarSourceRegistry, createBuiltinProviders} from "./src/index";
                             const s = openRadarStore({radarDir: process.env.TEST_RADAR_DIR!, readOnly: true});
                             const r = new RadarSourceRegistry();
                             for (const p of createBuiltinProviders()) r.register(p);
                             const c = new RadarCoordinator({radarDir: process.env.TEST_RADAR_DIR!, store: s, registry: r});
                             const ov = c.overview({platform: "qidian", snapshotDate: "2026-12-26"});
                             c.close();
                             console.log("WORKS=" + String(ov.totalUniqueWorks));`,
                        ],
                        {
                            cwd: join(import.meta.dir, ".."),
                            env: {
                                PATH: process.env.PATH ?? "",
                                HOME: tmp,
                                TMPDIR: tmp,
                                TEST_RADAR_DIR: radarDir,
                            },
                            encoding: "utf8",
                        },
                    );
                    expect(childEval.status).toBe(0);
                    expect(childEval.stdout).toContain("WORKS=1");

                    let lockErr: unknown = null;
                    try {
                        lazyCoord2.setWorkStarred({workUid: "qidian:manual_星海铁律_铸星客", starred: true});
                    } catch (err) {
                        lockErr = err;
                    }
                    expect(isRadarError(lockErr, "database-locked")).toBe(true);
                } finally {
                    activeLease.release();
                }

                // 写租约释放后，另一协调器写操作立即恢复可用
                const allWorks = lazyCoord2.sampleWorks({platform: "qidian", snapshotDate: "2026-12-26", limit: 5});
                expect(allWorks).toHaveLength(1);
                const starred = lazyCoord2.setWorkStarred({workUid: allWorks[0]!.workUid, starred: true});
                expect(starred.isStarred).toBe(true);
            } finally {
                roCoord.close();
                lazyCoord2.close();
            }

            // 3. MF-4 + SF-2：七猫多榜 requireFullMetrics 遇 captcha-timeout 立即开启单站熔断（CDP 只调 1 次且保底落盘 partial 切片）；无 CDP 下三站 403 挑战统一为 skipped+cdp-unavailable
            let qimaoCdpAttempts = 0;
            const diagEvents: string[] = [];
            const qimaoRankHtml = `<!DOCTYPE html><html><body>
                <div class="qm-tab-nav"><a class="active">男生榜</a><a class="active">大热榜</a><a class="active">日榜</a></div>
                <ul class="rank-list">
                  ${Array.from({length: 12}, (_, idx) => `<li class="rank-item"><span class="num">${String(idx + 1)}</span><a href="/shuku/${String(200000 + idx)}/">测试七猫书${String(idx + 1)}</a><span class="author">作者${String(idx + 1)}</span><span class="cat">玄幻</span><span>连载中</span><span>30万字</span><p class="intro">简介${String(idx + 1)}</p></li>`).join("\n")}
                </ul>
            </body></html>`;

            const circuitReg = new RadarSourceRegistry();
            circuitReg.register(
                createQimaoProvider({
                    tlsFetcher: async (url) => ({
                        status: 200,
                        statusText: "OK",
                        headers: {"content-type": "text/html; charset=utf-8"},
                        setCookies: [],
                        body: new TextEncoder().encode(qimaoRankHtml),
                        text: qimaoRankHtml,
                        finalUrl: String(url),
                        redirected: false,
                    }),
                }),
            );
            const fakeCaptchaCdp = {
                probeStatus: async () => ({
                    endpoint: "managed://dynamic-port-0",
                    mode: "managed_dynamic" as const,
                    targetConfirmed: true,
                    reachable: true,
                    browserVersion: "HeadlessTest/131",
                    autoLaunchEnabled: true,
                    siteLoggedIn: null,
                    contentAuthorized: null,
                    captchaActive: false,
                    captchaUrl: null,
                }),
                withPage: async () => {
                    qimaoCdpAttempts += 1;
                    throw new RadarError("captcha-timeout", "captcha timeout on first qimao board");
                },
                openDedicatedLoginWindow: async () => ({endpoint: "http://127.0.0.1:9999", targetId: "t1"}),
                confirmExternalTarget: async () => ({confirmed: true, endpoint: "http://127.0.0.1:9999", browserVersion: "Test"}),
                close: () => {},
            } as unknown as CdpBrowserManager;

            const circuitCoord = new RadarCoordinator({
                radarDir,
                store: writerStore,
                registry: circuitReg,
                cdp: fakeCaptchaCdp,
                clock,
                onDiagnostic: (d) => diagEvents.push(d.event),
            });
            try {
                const qimaoRun = await circuitCoord.collectBoards({
                    platforms: ["qimao"],
                    boardIds: ["qimao:male:hot_day", "qimao:male:hot_month", "qimao:male:new"],
                    snapshotDate: "2026-12-26",
                    allowCdp: true,
                    requireFullMetrics: true,
                });
                expect(qimaoCdpAttempts).toBe(1);
                expect(diagEvents).toContain("radar.circuit-open");
                expect(qimaoRun.items).toHaveLength(3);
                expect(qimaoRun.items.every((i) => i.status === "partial" && i.sliceId !== null)).toBe(true);
            } finally {
                circuitCoord.dispose();
            }

            // SF-2：allowCdp: false 下晋江与刺猬猫遇 HTTP 403 反爬挑战统一结算为 skipped + cdp-unavailable
            const challengeHttp = new DirectHttpClient({
                clock,
                minIntervalMs: 0,
                maxRetries: 0,
                fetch: (async () => new Response("waf challenge", {status: 403})) as unknown as typeof fetch,
            });
            const chReg = new RadarSourceRegistry();
            chReg.register(createJjwxcProvider());
            chReg.register(createCiweimaoProvider());
            const chCoord = new RadarCoordinator({
                radarDir,
                store: writerStore,
                registry: chReg,
                http: challengeHttp,
                clock,
            });
            try {
                const chRun = await chCoord.collectBoards({
                    boardIds: ["jjwxc:mixed:monthly", "ciweimao:mixed:monthly"],
                    snapshotDate: "2026-12-26",
                    allowCdp: false,
                });
                expect(chRun.allSkipped).toBe(true);
                expect(chRun.items.map((i) => ({status: i.status, code: i.reasonCode}))).toEqual([
                    {status: "skipped", code: "cdp-unavailable"},
                    {status: "skipped", code: "cdp-unavailable"},
                ]);
            } finally {
                chCoord.dispose();
            }

            // 4. SF-5(2)：番茄双书字体核验不把空作者明文当作有效锚点
            const fqFontCache = new RadarFontCache(join(tmp, "fq-font-radar"));
            const woffBytes = buildSyntheticFanqieWoff1([
                {codepoint: 0xe50b, charString: Uint8Array.from(Buffer.from(REAL_FANQIE_GLYPH_HEX["想"], "hex"))},
                {codepoint: 0xe521, charString: Uint8Array.from(Buffer.from(REAL_FANQIE_GLYPH_HEX["我"], "hex"))},
            ]);
            const decodedMeta = decodeFanqieWoff1Font(woffBytes);
            const fqBooks = [
                {bookId: "9001", bookName: "系统\ue50b害\ue521", author: "\ue50b作者", read_count: "100000", wordNumber: "300000", creationStatus: 1},
                {bookId: "9002", bookName: "\ue521\ue50b修仙", author: "\ue521作者", read_count: "90000", wordNumber: "250000", creationStatus: 1},
            ];
            let secondBookHasAuthor = false;
            const fqHttp = new DirectHttpClient({
                clock,
                minIntervalMs: 0,
                maxRetries: 0,
                fetch: (async (u: string | URL | Request) => {
                    const url = String(u);
                    if (url.includes("fanqienovel.com/rank/")) {
                        const state = {rank: {category_list: [{category_id: "262", category_name: "都市脑洞"}], book_list: fqBooks}};
                        return new Response(
                            `<html><style>@font-face{src:url("https://lf6-awef.bytetos.com/obj/awesome-font/c/v2emptyauthor.woff2")}</style><script>window.__INITIAL_STATE__ = ${JSON.stringify(state)};</script></html>`,
                            {status: 200},
                        );
                    }
                    if (url.endsWith(".woff")) return new Response(Buffer.from(woffBytes), {status: 200});
                    if (url.includes("/api/rank/category/list")) return new Response(JSON.stringify({code: 0, data: {book_list: fqBooks}}), {status: 200});
                    if (url.includes("9001")) {
                        return new Response(JSON.stringify({code: 0, data: {bookId: "9001", bookName: "系统想害我", author: "想作者"}}), {status: 200});
                    }
                    if (url.includes("9002")) {
                        // 首轮故意返回空明文作者 ""，验证不会把空作者当作有效双书锚点落盘；第二轮补齐真实作者才满 2 本落盘
                        return new Response(JSON.stringify({code: 0, data: {bookId: "9002", bookName: "我想修仙", author: secondBookHasAuthor ? "我作者" : ""}}), {status: 200});
                    }
                    return new Response("not found", {status: 404});
                }) as unknown as typeof fetch,
            });
            const fqProvider = createFanqieProvider({fontCache: fqFontCache});
            await fqProvider.fetchBoard("fanqie:male_read", {
                http: fqHttp,
                clock: {now: () => clock.now(), timezone: () => "Asia/Shanghai"},
                signal: new AbortController().signal,
                budget: {maxPages: 1, maxItems: 30, timeoutMs: 5_000, maxCategoriesPerBoard: 1, limitPerCategory: 10},
                snapshotDate: "2026-12-26",
                allowCdp: false,
                reportDiagnostic: () => {},
            });
            expect(fqFontCache.get(decodedMeta.fontSha256)).toBeNull();

            secondBookHasAuthor = true;
            await fqProvider.fetchBoard("fanqie:male_read", {
                http: fqHttp,
                clock: {now: () => clock.now(), timezone: () => "Asia/Shanghai"},
                signal: new AbortController().signal,
                budget: {maxPages: 1, maxItems: 30, timeoutMs: 5_000, maxCategoriesPerBoard: 1, limitPerCategory: 10},
                snapshotDate: "2026-12-26",
                allowCdp: false,
                reportDiagnostic: () => {},
            });
            expect(fqFontCache.get(decodedMeta.fontSha256)).not.toBeNull();

            // 5. SF-5(3) + SF-6(2)：含非 BMP 四字节汉字（𠀀𪚥）与 Emoji（🔥🚀）的章节落盘往返零偏移错位，且未改稿重采段评自动清理已被淘汰的旧热评
            const targetWorkUid = writerCoord.sampleWorks({platform: "qidian", snapshotDate: "2026-12-26", limit: 1})[0]!.workUid;
            const nonBmpBody = [
                "第一段含古文字𠀀𪚥与高燃符号🔥🚀，测试 UTF-16 代理对切片边界。",
                "「第二段对话含双代理对🌟🗡️，紧接中文句号。」",
                "第三段收尾段落，𠀀字在首、🚀在尾🚀",
            ].join("\n");
            const chPayload = buildFetchedChapterPayload({
                workUid: targetWorkUid,
                chapterId: "ch_non_bmp_1",
                chapterIndex: 1,
                chapterTitle: "第一章 𠀀𪚥试剑🔥",
                isVip: false,
                bodyText: nonBmpBody,
                authorPsText: "作者的话含🌟不混入正文",
            });
            const salt = ensureLocalSalt(radarDir);

            // 首轮写入 2 条热评（old_c1, old_c2）
            const round1Stats = computeParagraphCommentStats(
                chPayload.paragraphs,
                [{
                    paraIndex: 0,
                    reportedCommentCount: 5,
                    comments: [
                        {rawCommentId: "old_c1", level: "paragraph", text: "第一轮旧热评甲", likeCount: 50, replyCount: 1, isAuthorReply: false},
                        {rawCommentId: "old_c2", level: "paragraph", text: "第一轮旧热评乙", likeCount: 40, replyCount: 0, isAuthorReply: false},
                    ],
                }],
                {salt, saltGeneration: 1, platform: "qidian", workUid: targetWorkUid, chapterId: "ch_non_bmp_1", contentSha256: chPayload.contentSha256},
            );
            writerStore.saveChapterAndComments({
                chapter: chPayload,
                paragraphStats: round1Stats,
                chapterComments: [],
            });

            // 第二轮未改稿重采，热评已更换为 1 条全新热评（new_c3），旧 old_c1 / old_c2 必须被清理不残留
            const round2Stats = computeParagraphCommentStats(
                chPayload.paragraphs,
                [{
                    paraIndex: 0,
                    reportedCommentCount: 6,
                    comments: [
                        {rawCommentId: "new_c3", level: "paragraph", text: "第二轮新晋热评丙", likeCount: 120, replyCount: 4, isAuthorReply: false},
                    ],
                }],
                {salt, saltGeneration: 1, platform: "qidian", workUid: targetWorkUid, chapterId: "ch_non_bmp_1", contentSha256: chPayload.contentSha256},
            );
            writerStore.saveChapterAndComments({
                chapter: chPayload,
                paragraphStats: round2Stats,
                chapterComments: [],
            });

            const readBack = writerStore.readChapterWithParagraphs(targetWorkUid, "ch_non_bmp_1");
            expect(readBack).not.toBeNull();
            expect(readBack!.paragraphs.map((p) => p.text)).toEqual([
                "第一段含古文字𠀀𪚥与高燃符号🔥🚀，测试 UTF-16 代理对切片边界。",
                "「第二段对话含双代理对🌟🗡️，紧接中文句号。」",
                "第三段收尾段落，𠀀字在首、🚀在尾🚀",
            ]);
            expect(readBack!.paragraphs[0]!.paraCharLen).toBe(Array.from("第一段含古文字𠀀𪚥与高燃符号🔥🚀，测试 UTF-16 代理对切片边界。").length);

            const paraCtxAfter = writerStore.readChapterParagraphContext({
                workUid: targetWorkUid,
                chapterId: "ch_non_bmp_1",
                paraIndex: 0,
            });
            expect(paraCtxAfter.currentParagraph?.text).toBe("第一段含古文字𠀀𪚥与高燃符号🔥🚀，测试 UTF-16 代理对切片边界。");
            expect(paraCtxAfter.nextParagraph?.text).toBe("「第二段对话含双代理对🌟🗡️，紧接中文句号。」");
            expect(paraCtxAfter.topLikedComments.map((c) => c.textRedacted)).toEqual(["第二轮新晋热评丙"]);

            const dataset = writerStore.readStyleLabDataset({platforms: ["qidian"], onlyWithChapters: true});
            const p0Export = dataset.paraComments.find((p) => p.chapter_id === "ch_non_bmp_1" && p.para_index === 0);
            expect(p0Export?.top_comments).toHaveLength(1);
            expect(p0Export?.top_comments[0]?.text_redacted).toBe("第二轮新晋热评丙");
        } finally {
            writerCoord.close();
        }
    });

    it("Phase 2 审查硬回归集（M6 / M7 / M8 / M9 / M10 / M11 / M12 / S2 / S5）：跨日期冻结案卷、多榜异指标与月周重置隔离、无段评零伪峰值、三段中峰排己、多榜加星基线防串改、对照手记简报合流与分页/全量导出", async () => {
        const tmp = await createTestTmpRoot("nb-radar", "wave2-review-regressions");
        tempDirs.push(tmp);
        const radarDir = join(tmp, "radar");
        const clock = createManualRadarClock(Date.parse("2026-12-26T10:00:00Z"));
        const store = openRadarStore({radarDir});
        const registry = new RadarSourceRegistry();
        for (const p of createBuiltinProviders()) registry.register(p);

        // 注册一个包含周重置榜与目录读取失败分支的测试第 6 源，用于验证 M6 tocFetchError 与 M9 weekly_reset
        const weeklyAndFailTocProvider: RadarSourceProvider = {
            platform: "weekly_src",
            displayName: "周榜与目录异常测试源",
            homepageUrl: "https://weekly.example",
            primaryHeatMetric: "weekly_points",
            metrics: [
                {
                    key: "weekly_points",
                    label: "本周积分",
                    unit: "分",
                    valueKind: "number",
                    format: "compact",
                    temporalKind: "periodic_weekly",
                    higherIsBetter: true,
                    primary: true,
                    metricGroup: "wk_pts",
                    allowedOps: ["sort", "median", "quantile", "delta_abs"],
                },
            ],
            boards: [
                {
                    boardId: "weekly_src:mixed:weekly_rank",
                    platform: "weekly_src",
                    displayName: "每周积分榜",
                    endpointKind: "api",
                    boardKind: "rank",
                    genderChannel: "mixed",
                    metricGroup: "wk_pts",
                    primaryMetricKey: "weekly_points",
                    requiredFields: ["title", "author"],
                    periodKind: "weekly_reset",
                    minExpectedItems: 1,
                    preferredMode: "direct",
                    fallbackMode: null,
                    descriptorVersion: 1,
                },
            ],
            capabilities: {
                boards: "full",
                newBookLibrary: "unsupported",
                bookDetail: "unsupported",
                toc: "full",
                freeChapterContent: "unsupported",
                vipChapterContent: "unsupported",
                bookReviews: "unsupported",
                chapterComments: "unsupported",
                paragraphComments: "unsupported",
            },
            async fetchBoard() {
                return {status: "failed", code: "network-error", message: "offline", retryableWithCdp: false};
            },
            async fetchToc() {
                return {status: "failed", code: "network-error", message: "TOC selector missing on remote", retryableWithCdp: true};
            },
        };
        registry.register(weeklyAndFailTocProvider);

        const coord = new RadarCoordinator({radarDir, store, registry, clock});
        try {
            // ---------------- 1. M8：跨改名日历史回拨案卷、轨迹截止、立项冻结与切片过期 ----------------
            const jj1222 = coord.importManualSnapshot({
                platform: "jjwxc",
                boardId: "jjwxc:mixed:gold",
                snapshotDate: "2026-12-22",
                genderChannel: "female",
                primaryMetricKey: "favorites",
                rawContent: JSON.stringify([
                    {bookId: "jj401", title: "春深锁长安", author: "栖迟客", category: "古言", heat: 120_000, wordCount: 310_000},
                    {bookId: "jj402", title: "雾港旧信", author: "岁寒", category: "现言", heat: 95_000, wordCount: 240_000},
                ]),
            });
            const jj1226 = coord.importManualSnapshot({
                platform: "jjwxc",
                boardId: "jjwxc:mixed:gold",
                snapshotDate: "2026-12-26",
                genderChannel: "female",
                primaryMetricKey: "favorites",
                rawContent: JSON.stringify([
                    {bookId: "jj401", title: "长安春深杏花雨", author: "栖迟客", category: "古言", heat: 185_000, wordCount: 340_000},
                    {bookId: "jj402", title: "雾港旧信", author: "岁寒", category: "现言", heat: 112_000, wordCount: 265_000},
                ]),
            });

            // 回看 12-22：案卷必须呈现冻结旧书名“春深锁长安”、冻结热度 120_000、独立标记现书名“长安春深杏花雨”，且时间线截止在 12-22（不含未来的 12-26）
            const dossier1222 = coord.queryWorkDossier({
                workUid: "jjwxc:jj401",
                sliceIds: [jj1222.slice.sliceId],
                boardScope: "jjwxc:mixed:gold",
            });
            expect(dossier1222.work.title).toBe("春深锁长安");
            expect(dossier1222.latestLiveTitle).toBe("长安春深杏花雨");
            expect(dossier1222.work.primaryMetricValue).toBe(120_000);
            expect(dossier1222.timeline.points.map((p) => p.snapshotDate)).toEqual(["2026-12-22"]);

            // 历史切片立项交接同样使用 12-22 冻结书名与基线热度，不串用 12-26 最新值
            const handoff1222 = coord.prepareBookOpeningHandoff({
                platform: "jjwxc",
                mainCategory: "古言",
                sliceIds: [jj1222.slice.sliceId],
                referenceWorkUids: ["jjwxc:jj401"],
            });
            expect(handoff1222.notesSplit.privateNotes[0]?.content).toContain("春深锁长安");
            expect(handoff1222.notesSplit.privateNotes[0]?.content).toContain("120000");
            expect(handoff1222.notesSplit.privateNotes[0]?.content).not.toContain("185000");

            // 过期不存在的 sliceId 必须在案卷与三章对照查询中统一报 slice-expired
            let expiredDossierErr: unknown = null;
            try {
                coord.queryWorkDossier({workUid: "jjwxc:jj401", sliceIds: ["slc_non_existent_expired"]});
            } catch (err) {
                expiredDossierErr = err;
            }
            expect(isRadarError(expiredDossierErr, "slice-expired")).toBe(true);

            let expiredTriptychErr: unknown = null;
            try {
                coord.queryOpeningTriptych({workUids: ["jjwxc:jj401", "jjwxc:jj402"], sliceIds: ["slc_non_existent_expired"]});
            } catch (err) {
                expiredTriptychErr = err;
            }
            expect(isRadarError(expiredTriptychErr, "slice-expired")).toBe(true);

            // ---------------- 2. M9 + S2 + S5：跨榜异指标隔离、月周换期保护、可比计数一致与多频道走势隔离 ----------------
            // 起点 11-30：qd_multi 同时在新书榜 #1 (rank_value=50000) 与月票榜 #20 (monthly_tickets=8000)；另写入女频榜验证 S5 频道隔离
            coord.importManualSnapshot({
                platform: "qidian",
                boardId: "qidian:male:new_book",
                snapshotDate: "2026-11-30",
                genderChannel: "male",
                primaryMetricKey: "rank_value",
                rawContent: JSON.stringify([
                    {bookId: "qd_multi", title: "双榜剑修", author: "凌霄", category: "玄幻", heat: 50_000, wordCount: 220_000},
                ]),
            });
            coord.importManualSnapshot({
                platform: "qidian",
                boardId: "qidian:male:yuepiao",
                snapshotDate: "2026-11-30",
                genderChannel: "male",
                primaryMetricKey: "monthly_tickets",
                rawContent: JSON.stringify(
                    Array.from({length: 20}, (_, i) => (
                        i === 19
                            ? {bookId: "qd_multi", title: "双榜剑修", author: "凌霄", category: "玄幻", heat: 8_000, wordCount: 220_000}
                            : {bookId: `qd_pad_${String(i + 1)}`, title: `垫榜书${String(i + 1)}`, author: "路人", category: "玄幻", heat: 30_000 - i * 500, wordCount: 600_000}
                    )),
                ),
            });
            // 女频异量纲高数值切片（验证男频走势图不被女频污染）
            coord.importManualSnapshot({
                platform: "qidian",
                boardId: "qidian:female:yuepiao",
                snapshotDate: "2026-11-30",
                genderChannel: "female",
                primaryMetricKey: "monthly_tickets",
                rawContent: JSON.stringify([
                    {bookId: "qd_fem_1", title: "凤阙令", author: "锦瑟", category: "玄幻", heat: 9_999_999, wordCount: 500_000},
                ]),
            });

            // 起点 12-02（跨月重置！）：qd_multi 在月票榜升至 #10 (monthly_tickets=1500)
            const qdYuepiao1202 = coord.importManualSnapshot({
                platform: "qidian",
                boardId: "qidian:male:yuepiao",
                snapshotDate: "2026-12-02",
                genderChannel: "male",
                primaryMetricKey: "monthly_tickets",
                rawContent: JSON.stringify(
                    Array.from({length: 12}, (_, i) => (
                        i === 9
                            ? {bookId: "qd_multi", title: "双榜剑修", author: "凌霄", category: "玄幻", heat: 1_500, wordCount: 235_000}
                            : {bookId: `qd_pad_${String(i + 1)}`, title: `垫榜书${String(i + 1)}`, author: "路人", category: "玄幻", heat: 5_000 - i * 200, wordCount: 610_000}
                    )),
                ),
            });
            coord.importManualSnapshot({
                platform: "qidian",
                boardId: "qidian:female:yuepiao",
                snapshotDate: "2026-12-02",
                genderChannel: "female",
                primaryMetricKey: "monthly_tickets",
                rawContent: JSON.stringify([
                    {bookId: "qd_fem_1", title: "凤阙令", author: "锦瑟", category: "玄幻", heat: 8_888_888, wordCount: 510_000},
                ]),
            });

            const qdMaleOv = await coord.queryDashboardOverview({
                platform: "qidian",
                genderChannel: "male",
                boardScope: "qidian:male:yuepiao",
                snapshotDate: "2026-12-02",
                compareDays: 7,
            });
            const qdMalePage = coord.queryBoardWorksPage({
                platform: "qidian",
                sliceIds: [qdYuepiao1202.slice.sliceId],
                compareDays: 7,
                pageSize: 50,
            });
            const multiRow = qdMalePage.rows.find((r) => r.workUid === "qidian:qd_multi")!;
            // 严格同榜对比：从月票榜 #20 升到 #10 -> rankDelta = +10（绝不跨榜拿新书榜 #1 算成 -9！）
            expect(multiRow.rankDelta).toBe(10);
            expect(multiRow.periodResetCrossed).toBe(true);
            expect(multiRow.periodResetKind).toBe("monthly");
            expect(multiRow.metricDeltaPct).toBeNull();

            // S2：顶栏题记 comparableWorkCount 严格等于主表 onlyComparable: true 的命中总数
            const qdComparableOnly = coord.queryBoardWorksPage({
                platform: "qidian",
                sliceIds: [qdYuepiao1202.slice.sliceId],
                compareDays: 7,
                onlyComparable: true,
                pageSize: 50,
            });
            expect(qdMaleOv.headline.comparableWorkCount).toBe(qdComparableOnly.totalMatched);

            // S5：男频走势曲线中位数绝不被女频 9,999,999 污染
            const xhSeries = qdMaleOv.genreDailySeries.find((s) => s.genre === "玄幻");
            expect(xhSeries).toBeDefined();
            for (const pt of xhSeries!.points) {
                expect(pt.boardMedian ?? 0).toBeLessThan(100_000);
            }

            // M9：晋江 monthly_reset 榜（主指标 favorites 为 rolling_gauge）跨月同样识别 periodResetCrossed + monthly
            coord.importManualSnapshot({
                platform: "jjwxc",
                boardId: "jjwxc:mixed:monthly",
                snapshotDate: "2026-11-30",
                genderChannel: "female",
                primaryMetricKey: "favorites",
                rawContent: JSON.stringify([
                    {bookId: "jj_m1", title: "月榜书甲", author: "作者甲", category: "古言", heat: 80_000, wordCount: 300_000},
                ]),
            });
            const jjMonthly1202 = coord.importManualSnapshot({
                platform: "jjwxc",
                boardId: "jjwxc:mixed:monthly",
                snapshotDate: "2026-12-02",
                genderChannel: "female",
                primaryMetricKey: "favorites",
                rawContent: JSON.stringify([
                    {bookId: "jj_m1", title: "月榜书甲", author: "作者甲", category: "古言", heat: 85_000, wordCount: 310_000},
                ]),
            });
            const jjMonthlyPage = coord.queryBoardWorksPage({
                platform: "jjwxc",
                sliceIds: [jjMonthly1202.slice.sliceId],
                compareDays: 7,
            });
            expect(jjMonthlyPage.rows[0]?.periodResetCrossed).toBe(true);
            expect(jjMonthlyPage.rows[0]?.periodResetKind).toBe("monthly");
            expect(jjMonthlyPage.rows[0]?.metricDeltaPct).toBeNull();

            // M9：weekly_reset 榜跨周一重置准确标记 periodResetKind === "weekly"
            // 2026-12-20 是周日，2026-12-22 是下周二（跨越周一重置边界）
            coord.importManualSnapshot({
                platform: "weekly_src",
                boardId: "weekly_src:mixed:weekly_rank",
                snapshotDate: "2026-12-20",
                genderChannel: "mixed",
                primaryMetricKey: "weekly_points",
                rawContent: JSON.stringify([
                    {bookId: "wk1", title: "周榜先锋", author: "周作者", category: "奇幻", heat: 9_000, wordCount: 180_000},
                ]),
            });
            const wk1222 = coord.importManualSnapshot({
                platform: "weekly_src",
                boardId: "weekly_src:mixed:weekly_rank",
                snapshotDate: "2026-12-22",
                genderChannel: "mixed",
                primaryMetricKey: "weekly_points",
                rawContent: JSON.stringify([
                    {bookId: "wk1", title: "周榜先锋", author: "周作者", category: "奇幻", heat: 1_200, wordCount: 190_000},
                ]),
            });
            const wkPage = coord.queryBoardWorksPage({
                platform: "weekly_src",
                sliceIds: [wk1222.slice.sliceId],
                compareDays: 7,
            });
            expect(wkPage.rows[0]?.periodResetCrossed).toBe(true);
            expect(wkPage.rows[0]?.periodResetKind).toBe("weekly");
            expect(wkPage.rows[0]?.metricDeltaPct).toBeNull();

            // M6：目录未缓存且远端 fetchToc 失败时，previewChapterSampling 显式返回 tocFetchError 与空计划
            const failTocPreview = await coord.previewChapterSampling({
                workUid: "weekly_src:wk1",
                requestedNarrativeCount: 3,
                allowFetchToc: true,
            });
            expect(failTocPreview.plannedChapters).toEqual([]);
            expect(failTocPreview.tocFetchError).toContain("TOC selector missing");

            // ---------------- 3. M10：无段评 / 实测全 0 段评绝不伪造 0 评峰值；3 段章峰值在中段时对照段绝不等于自身 ----------------
            const salt = ensureLocalSalt(radarDir);
            store.saveTocItems("jjwxc:jj401", [
                {chapterId: "c1", chapterIndex: 1, volumeName: null, chapterTitle: "第一章 春雪", isVip: false, publishedAt: null, wordCount: 800, sourceUrl: null},
            ]);
            store.saveTocItems("jjwxc:jj402", [
                {chapterId: "c1", chapterIndex: 1, volumeName: null, chapterTitle: "第一章 旧信", isVip: false, publishedAt: null, wordCount: 800, sourceUrl: null},
            ]);
            const jjCh1 = buildFetchedChapterPayload({
                workUid: "jjwxc:jj401",
                chapterId: "c1",
                chapterIndex: 1,
                chapterTitle: "第一章 春雪",
                isVip: false,
                bodyText: ["檐角积雪落在青石阶上。", "沈清欢推开朱漆木门，廊下灯笼微晃。", "管家递来一封火漆未拆的急信。", "信纸背面只画了一枚残缺铜印。"].join("\n"),
                authorPsText: null,
            });
            // jj401 无任何段评观测（paragraphStats 为空）
            store.saveChapterAndComments({chapter: jjCh1, paragraphStats: [], chapterComments: []});

            const jjCh2 = buildFetchedChapterPayload({
                workUid: "jjwxc:jj402",
                chapterId: "c1",
                chapterIndex: 1,
                chapterTitle: "第一章 旧信",
                isVip: false,
                bodyText: ["海雾笼罩着七号码头。", "邮差把铁皮信箱擦拭干净。", "箱底躺着二十年前寄出的明信片。", "邮戳上的年份早已模糊不清。"].join("\n"),
                authorPsText: null,
            });
            // jj402 全部段落已观测但实测均为 0 条段评
            const zeroStats = computeParagraphCommentStats(
                jjCh2.paragraphs,
                jjCh2.paragraphs.map((p) => ({paraIndex: p.paraIndex, reportedCommentCount: 0, comments: []})),
                {salt, platform: "jjwxc", workUid: "jjwxc:jj402", chapterId: "c1", contentSha256: jjCh2.contentSha256, visibility: "complete"},
            );
            store.saveChapterAndComments({chapter: jjCh2, paragraphStats: zeroStats, chapterComments: []});

            const jjTriptych = coord.queryOpeningTriptych({
                workUids: ["jjwxc:jj401", "jjwxc:jj402"],
                sliceIds: [jj1226.slice.sliceId],
            });
            expect(jjTriptych.columns[0]!.chapters[0]!.peakParagraph).toBeNull();
            expect(jjTriptych.columns[0]!.chapters[0]!.controlParagraph).toBeNull();
            expect(jjTriptych.columns[0]!.chapters[0]!.neutralExcerptParagraph?.paragraphText).toContain("管家递来一封火漆未拆的急信");
            expect(jjTriptych.columns[1]!.chapters[0]!.peakParagraph).toBeNull();
            expect(jjTriptych.columns[1]!.chapters[0]!.controlParagraph).toBeNull();
            expect(jjTriptych.columns[1]!.chapters[0]!.neutralExcerptParagraph?.paragraphText).toContain("箱底躺着二十年前寄出的明信片");

            // 3 段章且峰值在中段 (#1)：相邻两段 (#0, #2) 距离均为 1，controlParagraph 必须如实为 null，绝不能把 #1 自己当对照段
            store.saveTocItems("qidian:qd_multi", [
                {chapterId: "c3p", chapterIndex: 1, volumeName: null, chapterTitle: "第一章 三段剑意", isVip: false, publishedAt: null, wordCount: 300, sourceUrl: null},
            ]);
            const threeParaCh = buildFetchedChapterPayload({
                workUid: "qidian:qd_multi",
                chapterId: "c3p",
                chapterIndex: 1,
                chapterTitle: "第一章 三段剑意",
                isVip: false,
                bodyText: ["山门风紧，石阶生霜。", "“今日谁敢踏过此线一步，问过我手中青锋！”", "群峰寂然，无人应声。"].join("\n"),
                authorPsText: null,
            });
            const threeParaStats = computeParagraphCommentStats(
                threeParaCh.paragraphs,
                [
                    {paraIndex: 0, reportedCommentCount: 1, comments: []},
                    {paraIndex: 1, reportedCommentCount: 28, comments: [{rawCommentId: "c_mid", text: "燃起来了", likeCount: 66, replyCount: 2}]},
                    {paraIndex: 2, reportedCommentCount: 0, comments: []},
                ],
                {salt, platform: "qidian", workUid: "qidian:qd_multi", chapterId: "c3p", contentSha256: threeParaCh.contentSha256, visibility: "complete"},
            );
            store.saveChapterAndComments({chapter: threeParaCh, paragraphStats: threeParaStats, chapterComments: []});

            const midPeakHot = coord.hotParagraphs("qidian:qd_multi", {topK: 1, enforceModelBudget: false});
            expect(midPeakHot).toHaveLength(1);
            expect(midPeakHot[0]!.paraIndex).toBe(1);
            // 绝不把峰值段 #1 自身当作普通对照段
            expect(midPeakHot[0]!.controlParagraph?.paraIndex).not.toBe(1);
            expect(midPeakHot[0]!.controlParagraph?.paraIndex).toBe(2);

            // 当章内其余非峰值段落与峰值段长度不在同一量级档（例如峰值段 200 字，首尾仅 15 字）时，controlParagraph 如实为 null
            const longMidText = `“${"今日谁敢踏过此线一步，先问过我手中三尺青锋与山门十万残碑！".repeat(7)}”`;
            const mismatchCh = buildFetchedChapterPayload({
                workUid: "qidian:qd_multi",
                chapterId: "c3p",
                chapterIndex: 1,
                chapterTitle: "第一章 三段剑意",
                isVip: false,
                bodyText: ["山门风紧，石阶生霜。", longMidText, "群峰寂然，无人应声。"].join("\n"),
                authorPsText: null,
            });
            const mismatchStats = computeParagraphCommentStats(
                mismatchCh.paragraphs,
                [
                    {paraIndex: 0, reportedCommentCount: 0, comments: []},
                    {paraIndex: 1, reportedCommentCount: 32, comments: [{rawCommentId: "c_mid2", text: "大气磅礴", likeCount: 80, replyCount: 1}]},
                    {paraIndex: 2, reportedCommentCount: 0, comments: []},
                ],
                {salt, platform: "qidian", workUid: "qidian:qd_multi", chapterId: "c3p", contentSha256: mismatchCh.contentSha256, visibility: "complete"},
            );
            store.saveChapterAndComments({chapter: mismatchCh, paragraphStats: mismatchStats, chapterComments: []});
            const mismatchHot = coord.hotParagraphs("qidian:qd_multi", {topK: 1, enforceModelBudget: false});
            expect(mismatchHot[0]!.paraIndex).toBe(1);
            expect(mismatchHot[0]!.controlParagraph).toBeNull();

            // ---------------- 4. M7：对照研究手记（triptych:*）写入后在 Markdown 选题简报中完整合流输出 ----------------
            coord.saveStudyNote({
                noteId: "note_triptych_1",
                studyKey: jjTriptych.studyKey,
                workUid: "jjwxc:jj401",
                tag: "my_judgment",
                bodyText: "开篇借急信与残缺铜印在四句内立住朝堂悬念",
                lockedSliceIds: [jj1226.slice.sliceId],
            });
            const triptychBrief = coord.previewExportOrBrief({
                kind: "markdown_brief",
                platform: "jjwxc",
                sliceIds: [jj1226.slice.sliceId],
                workUids: ["jjwxc:jj401", "jjwxc:jj402"],
                studyKey: jjTriptych.studyKey,
            });
            expect(triptychBrief.contentText).toContain("开篇借急信与残缺铜印在四句内立住朝堂悬念");

            // ---------------- 5. M11：合并页多切片加星按真实成员定基线、改备注保基线、清空备注为 null、掉榜补行分栏与最近一次观测 ----------------
            const jjSecondBoard1225 = coord.importManualSnapshot({
                platform: "jjwxc",
                boardId: "jjwxc:female:new",
                snapshotDate: "2026-12-25",
                genderChannel: "female",
                primaryMetricKey: "favorites",
                rawContent: JSON.stringify([
                    {bookId: "jj_b2_only", title: "只在新书榜的幼苗", author: "新苗", category: "古言", heat: 42_000, wordCount: 90_000},
                ]),
            });
            // 合并视图同时含 [jj1222.slice.sliceId, jjSecondBoard1225.slice.sliceId]，作品 jj_b2_only 只在第二个切片中
            coord.setWorkStarred({
                workUid: "jjwxc:jj_b2_only",
                starred: true,
                watchNote: "首日关注理由",
                candidateSliceIds: [jj1222.slice.sliceId, jjSecondBoard1225.slice.sliceId],
            });
            expect(store.getWork("jjwxc:jj_b2_only")?.watchBaselineSliceId).toBe(jjSecondBoard1225.slice.sliceId);

            // 次日编辑备注时传入新候选切片，受保护基线仍必须保留最初加入时的 jjSecondBoard1225.slice.sliceId
            coord.setWorkStarred({
                workUid: "jjwxc:jj_b2_only",
                starred: true,
                watchNote: "修订后的关注理由",
                candidateSliceIds: [jj1226.slice.sliceId],
            });
            expect(store.getWork("jjwxc:jj_b2_only")?.watchBaselineSliceId).toBe(jjSecondBoard1225.slice.sliceId);
            expect(store.getWork("jjwxc:jj_b2_only")?.watchNote).toBe("修订后的关注理由");

            // 显式传 null 清空备注
            coord.setWorkStarred({
                workUid: "jjwxc:jj_b2_only",
                starred: true,
                watchNote: null,
            });
            expect(store.getWork("jjwxc:jj_b2_only")?.watchNote).toBeNull();
            expect(store.getWork("jjwxc:jj_b2_only")?.watchBaselineSliceId).toBe(jjSecondBoard1225.slice.sliceId);

            // 12-26 新书榜该书掉榜（而 7 日比较基线 12-22 尚无该书）：盯盘补行必须找到 12-25 最后一次出现 #1，且今日指标列保持空（历史热度仅在 lastKnownMetric*）
            const jjNew1226 = coord.importManualSnapshot({
                platform: "jjwxc",
                boardId: "jjwxc:female:new",
                snapshotDate: "2026-12-26",
                genderChannel: "female",
                primaryMetricKey: "favorites",
                rawContent: JSON.stringify([
                    {bookId: "jj_other_new", title: "今日在榜新书", author: "后浪", category: "古言", heat: 51_000, wordCount: 110_000},
                ]),
            });
            const watchDroppedPage = coord.queryBoardWorksPage({
                platform: "jjwxc",
                sliceIds: [jjNew1226.slice.sliceId],
                watchlistOnly: true,
                compareDays: 7,
                visibleMetricKeys: ["favorites"],
            });
            const droppedRow = watchDroppedPage.rows.find((r) => r.workUid === "jjwxc:jj_b2_only")!;
            expect(droppedRow.rankPos).toBeNull();
            expect(droppedRow.primaryMetricValue).toBeNull();
            expect(droppedRow.visibleMetrics).toEqual({favorites: null});
            expect(droppedRow.watchlistStatusBadge).toContain("12-25");
            expect(droppedRow.watchlistStatusBadge).toContain("#1");
            expect(droppedRow.lastKnownMetricDate).toBe("2026-12-25");
            expect(droppedRow.lastKnownMetricValue).toBe(42_000);

            // ---------------- 6. M12：非首页 current_page vs all_matched 导出范围及 CSV 切片 ID / 指标单位携带 ----------------
            const page1ForExport = coord.queryBoardWorksPage({
                platform: "qidian",
                sliceIds: [qdYuepiao1202.slice.sliceId],
                sortField: "rankPos",
                sortDir: "asc",
                pageSize: 4,
            });
            expect(page1ForExport.nextCursor).not.toBeNull();

            // 第 2 页导出 current_page：必须导出第 5..8 名，而非硬编码回第 1..4 名
            const csvPage2Only = coord.previewExportOrBrief({
                kind: "csv_table",
                platform: "qidian",
                sliceIds: [qdYuepiao1202.slice.sliceId],
                exportScope: "current_page",
                boardQuery: {
                    platform: "qidian",
                    sliceIds: [qdYuepiao1202.slice.sliceId],
                    sortField: "rankPos",
                    sortDir: "asc",
                    pageSize: 4,
                    cursor: page1ForExport.nextCursor,
                },
            });
            expect(csvPage2Only.rowCount).toBe(4);
            expect(csvPage2Only.contentText).toContain("slice_ids");
            expect(csvPage2Only.contentText).toContain("primary_metric_unit");
            expect(csvPage2Only.contentText).toContain(qdYuepiao1202.slice.sliceId);
            expect(csvPage2Only.contentText).toContain("垫榜书5");
            expect(csvPage2Only.contentText).not.toContain("垫榜书1,");

            // 同一第 2 页游标下选择 all_matched：必须分批导出全部 12 本命中作品
            const csvAllMatched = coord.previewExportOrBrief({
                kind: "csv_table",
                platform: "qidian",
                sliceIds: [qdYuepiao1202.slice.sliceId],
                exportScope: "all_matched",
                boardQuery: {
                    platform: "qidian",
                    sliceIds: [qdYuepiao1202.slice.sliceId],
                    sortField: "rankPos",
                    sortDir: "asc",
                    pageSize: 4,
                    cursor: page1ForExport.nextCursor,
                },
            });
            expect(csvAllMatched.rowCount).toBe(12);
            expect(csvAllMatched.contentText).toContain("垫榜书1");
            expect(csvAllMatched.contentText).toContain("双榜剑修");
        } finally {
            coord.close();
        }
    });
});
