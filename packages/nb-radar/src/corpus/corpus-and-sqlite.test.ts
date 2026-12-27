import {afterEach, describe, expect, it} from "bun:test";
import {spawn} from "node:child_process";
import {createHash} from "node:crypto";
import {existsSync, mkdirSync, readFileSync} from "node:fs";
import {rm} from "node:fs/promises";
import {join, resolve} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {openRadarStore} from "../bun-sqlite";
import {CdpBrowserManager} from "../cdp/client";
import type {CdpSocketLike} from "../cdp/client";
import {
    isRadarError,
    RadarCoordinator,
    RadarSourceRegistry,
} from "../index";
import {DirectHttpClient} from "../http/client";
import {createFanqieProvider} from "../providers/fanqie";
import {createQidianProvider} from "../providers/qidian";
import type {RadarSourceProvider} from "../providers/types";
import {buildSyntheticFanqieWoff1, createManualRadarClock, REAL_FANQIE_GLYPH_HEX} from "../testing/font-fixtures";
import {buildFetchedChapterPayload} from "./paragraphs";
import {computeParagraphCommentStats, ensureLocalSalt, redactAndSampleComments} from "./redaction";

const tempDirs: string[] = [];

afterEach(async () => {
    for (const dir of tempDirs.splice(0)) {
        await rm(dir, {recursive: true, force: true});
    }
});

describe("包分层边界、可扩展数据源、SQLite 时序库、零 PII 语料导出与确定性统计（三份 Spec 核心链路验收）", () => {
    it("子路径分层守卫：./contracts 零 node:*/bun:* 导入，主入口 . 零 bun:sqlite/@notnotype/nb-flock 导入", () => {
        const pkgSrc = resolve(import.meta.dir, "..");
        for (const contractFile of ["index.ts", "primitives.ts", "descriptors.ts", "models.ts", "provider.ts", "genesis-mapping.ts"]) {
            const code = readFileSync(join(pkgSrc, "contracts", contractFile), "utf8");
            expect(code).not.toMatch(/from\s+["'](?:node:|bun)/u);
        }

        for (const mainFile of ["index.ts", "coordinator.ts", "scheduler.ts", "registry.ts", "storage-port.ts"]) {
            const code = readFileSync(join(pkgSrc, mainFile), "utf8");
            expect(code).not.toMatch(/from\s+["'](?:bun:sqlite|@notnotype\/nb-flock|\.\.?\/bun-sqlite)/u);
        }
    });

    it("Spec radar.data-layer 场景 1：第三方数据源 mock_sfacg 声明式差异指标接入、冲突拒绝与停用后历史快照自描述可读", async () => {
        const tmp = await createTestTmpRoot("nb-radar", "extensible-source");
        tempDirs.push(tmp);
        const radarDir = join(tmp, "radar");
        const store = openRadarStore({radarDir});
        const registry = new RadarSourceRegistry();

        const sfacgProvider: RadarSourceProvider = {
            platform: "mock_sfacg",
            displayName: "菠萝包轻小说（扩展样例）",
            primaryHeatMetric: "fire_coins",
            metrics: [
                {
                    key: "fire_coins",
                    label: "火券",
                    unit: "券",
                    valueKind: "number",
                    format: "compact",
                    temporalKind: "rolling_gauge",
                    primary: true,
                    metricGroup: "sfacg_fire",
                    higherIsBetter: true,
                    precisionKind: "exact",
                },
                {
                    key: "bookmarks",
                    label: "收藏",
                    unit: "人",
                    valueKind: "number",
                    format: "compact",
                    temporalKind: "rolling_gauge",
                    primary: false,
                    metricGroup: "sfacg_fav",
                    higherIsBetter: true,
                    precisionKind: "exact",
                },
            ],
            boards: [{
                boardId: "mock_sfacg:hot",
                platform: "mock_sfacg",
                displayName: "轻小说畅销榜",
                endpointKind: "api",
                boardKind: "rank",
                genderChannel: "mixed",
                metricGroup: "sfacg_fire",
                primaryMetricKey: "fire_coins",
                requiredFields: ["title", "author", "mainCategory"],
                periodKind: "daily_rolling",
                minExpectedItems: 2,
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
                return {
                    status: "ok",
                    modeUsed: "direct",
                    warnings: [],
                    data: {
                        boardId,
                        platform: "mock_sfacg",
                        snapshotDate: ctx.snapshotDate,
                        entries: [1, 2, 3].map((n) => ({
                            boardId,
                            subGenreKey: "奇幻",
                            rankPos: n,
                            primaryMetricKey: "fire_coins",
                            primaryMetricValue: 90_000 - n * 10_000,
                            metricRawText: `${String(9 - n)}万火券`,
                            extraMetrics: {fire_coins: 90_000 - n * 10_000, bookmarks: 12_000 - n * 1000},
                            work: {
                                workUid: `mock_sfacg:b${String(n)}`,
                                platform: "mock_sfacg",
                                platformWorkId: `b${String(n)}`,
                                canonicalWorkId: `mock_sfacg:b${String(n)}`,
                                title: `星界旅人第${String(n)}卷`,
                                authorRaw: `作者${String(n)}`,
                                authorNorm: `作者${String(n)}`,
                                genderChannel: "mixed",
                                mainCategory: "奇幻",
                                subCategory: "异界",
                                tags: ["轻小说", "异世界"],
                                stylelabDomain: null,
                                serialStatus: "ongoing",
                                wordCount: 250_000,
                                chapterCount: 90,
                                introText: "少年踏上星界列车。",
                                coverUrl: null,
                                sourceUrl: null,
                                latestChapterTitle: null,
                                latestUpdatedAt: null,
                                primaryMetricKey: "fire_coins",
                                primaryMetricValue: 90_000 - n * 10_000,
                                extraMetrics: {fire_coins: 90_000 - n * 10_000, bookmarks: 12_000 - n * 1000},
                            },
                        })),
                    },
                };
            },
        };

        const unregister = registry.register(sfacgProvider, {ownerPluginId: "thirdparty.sfacg", ownerGeneration: 1});
        // 重复注册同名平台必须被 duplicate-platform 拒绝
        let dupErr: unknown = null;
        try {
            registry.register(sfacgProvider);
        } catch (err) {
            dupErr = err;
        }
        expect(isRadarError(dupErr, "duplicate-platform")).toBe(true);

        const coordinator = new RadarCoordinator({
            // 实时采集只能记在“今天”：用固定时钟让用例里的日期就是今天。
            clock: createManualRadarClock(),
            radarDir,
            store,
            registry,
            http: new DirectHttpClient({clock: createManualRadarClock(), minIntervalMs: 0}),
        });

        try {
            const run = await coordinator.collectBoards({platforms: ["mock_sfacg"], snapshotDate: "2026-12-26"});
            expect(run.status).toBe("succeeded");

            // 停用并注销第三方数据源后，发起新采集报 platform-unavailable，但历史快照与字面快照仍可读
            unregister();
            let unavailErr: unknown = null;
            try {
                await coordinator.collectBoards({platforms: ["mock_sfacg"], snapshotDate: "2026-12-26"});
            } catch (err) {
                unavailErr = err;
            }
            expect(isRadarError(unavailErr, "platform-unavailable")).toBe(true);

            const overview = coordinator.overview({platform: "mock_sfacg", snapshotDate: "2026-12-26"});
            expect(overview.displayName).toBe("菠萝包轻小说（扩展样例）");
            expect(overview.primaryMetric?.key).toBe("fire_coins");
            expect(overview.metrics.map((m) => m.key)).toEqual(["fire_coins", "bookmarks"]);
            expect(overview.totalUniqueWorks).toBe(3);

            const timeline = coordinator.workTimeline("mock_sfacg:b1");
            expect(timeline.points[0]?.extraMetrics).toEqual({fire_coins: 80_000, bookmarks: 11_000});
        } finally {
            coordinator.close();
        }
    });

    it("Spec radar.data-layer 场景 2、4、5：直连 HTTP 202 自动降级 CDP、无人值守跳过、同日原子切片替换、跨进程锁排他与零 .nbook/ 污染", async () => {
        const tmp = await createTestTmpRoot("nb-radar", "routing-and-locks");
        tempDirs.push(tmp);
        const radarDir = join(tmp, "state-root", "radar");
        const fakeProjectNbookDir = join(tmp, "my-novel", ".nbook");
        mkdirSync(fakeProjectNbookDir, {recursive: true});

        const woffFont = buildSyntheticFanqieWoff1([
            {codepoint: 0xe50b, charString: Uint8Array.from(Buffer.from(REAL_FANQIE_GLYPH_HEX["想"], "hex"))},
            {codepoint: 0xe521, charString: Uint8Array.from(Buffer.from(REAL_FANQIE_GLYPH_HEX["我"], "hex"))},
            {codepoint: 0xe47d, charString: Uint8Array.from(Buffer.from(REAL_FANQIE_GLYPH_HEX["上"], "hex"))},
            {codepoint: 0xe48a, charString: Uint8Array.from(Buffer.from(REAL_FANQIE_GLYPH_HEX["国"], "hex"))},
            {codepoint: 0xe3ec, charString: Uint8Array.from(Buffer.from(REAL_FANQIE_GLYPH_HEX["家"], "hex"))},
            {codepoint: 0xe401, charString: Uint8Array.from(Buffer.from(REAL_FANQIE_GLYPH_HEX["1"], "hex"))},
            {codepoint: 0xe400, charString: Uint8Array.from(Buffer.from(REAL_FANQIE_GLYPH_HEX["0"], "hex"))},
            {codepoint: 0xe405, charString: Uint8Array.from(Buffer.from(REAL_FANQIE_GLYPH_HEX["5"], "hex"))},
        ]);

        const fanqieRawBooks = [
            {
                bookId: "7650499837250522137",
                bookName: "系统\ue50b害\ue521，\ue521选择\ue47d交\ue48a\ue3ec",
                author: "泡泡糖",
                read_count: "\ue401\ue400\ue405000",
                wordNumber: "\ue40500000",
                creationStatus: 1,
                abstract: "开局上交\ue48a\ue3ec",
            },
            {
                bookId: "7650499837250522138",
                bookName: "\ue521在星海守\ue48a\ue3ec",
                author: "深空来客",
                read_count: "\ue401\ue400\ue400000",
                wordNumber: "\ue40500000",
                creationStatus: 1,
                abstract: "守护星河。",
            },
        ];

        let qidianDirectBlocked = true;
        const fakeHttp = new DirectHttpClient({
            clock: createManualRadarClock(),
            minIntervalMs: 0,
            fetch: (async (urlInput: string | URL | Request) => {
                const url = String(urlInput);
                if (url.includes("fanqienovel.com/rank/")) {
                    const state = {
                        rank: {
                            rankVersion: "1798270200",
                            category_list: [{category_id: "262", category_name: "都市脑洞"}],
                            book_list: fanqieRawBooks,
                        },
                    };
                    return new Response(
                        `<html><style>@font-face{src:url("https://lf6-awef.bytetos.com/obj/awesome-font/c/test.woff2")}</style><script>window.__INITIAL_STATE__ = ${JSON.stringify(state)};</script></html>`,
                        {status: 200},
                    );
                }
                if (url.endsWith(".woff")) {
                    return new Response(woffFont, {status: 200});
                }
                if (url.includes("fanqienovel.com/api/book/info")) {
                    if (url.includes("7650499837250522138")) {
                        return new Response(JSON.stringify({
                            code: 0,
                            data: {
                                bookId: "7650499837250522138",
                                bookName: "我在星海守国家",
                                author: "深空来客",
                                category: "都市脑洞",
                                readCount: "100000",
                                wordNumber: "500000",
                                creationStatus: "1",
                                abstract: "守护星河。",
                            },
                        }), {status: 200});
                    }
                    return new Response(JSON.stringify({
                        code: 0,
                        data: {
                            bookId: "7650499837250522137",
                            bookName: "系统想害我，我选择上交国家",
                            author: "泡泡糖",
                            category: "都市脑洞",
                            readCount: "105000",
                            wordNumber: "500000",
                            creationStatus: "1",
                            abstract: "开局把系统上交。",
                        },
                    }), {status: 200});
                }
                if (url.includes("fanqienovel.com/api/rank/category/list")) {
                    return new Response(JSON.stringify({
                        code: 0,
                        data: {book_list: fanqieRawBooks},
                    }), {status: 200});
                }
                if (url.includes("m.qidian.com/rank/yuepiao/")) {
                    if (qidianDirectBlocked) {
                        return new Response("<html><script src='/probe.js?v=1'></script></html>", {status: 202});
                    }
                }
                return new Response("not found", {status: 404});
            }) as unknown as typeof fetch,
        });

        const fakeCdp = new CdpBrowserManager({
            radarDir,
            endpoint: 9222,
            clock: createManualRadarClock(),
            fetch: (async () =>
                new Response(JSON.stringify({Browser: "Chrome/126.0", webSocketDebuggerUrl: "ws://127.0.0.1:9222/devtools/browser/x"}), {status: 200})) as unknown as typeof fetch,
            createWebSocket: (): CdpSocketLike => {
                const listeners = new Map<string, Array<(ev: {readonly data?: unknown}) => void>>();
                const emit = (t: string, d?: unknown) => {
                    for (const fn of listeners.get(t) ?? []) fn({data: d});
                };
                queueMicrotask(() => emit("open"));
                return {
                    addEventListener(t, l) {
                        listeners.set(t, [...(listeners.get(t) ?? []), l]);
                    },
                    close() {
                        emit("close");
                    },
                    send(raw: string) {
                        const req = JSON.parse(raw) as {readonly id: number; readonly method: string; readonly params: Record<string, unknown>};
                        let result: Record<string, unknown> = {};
                        if (req.method === "Target.createTarget") result = {targetId: "t1"};
                        else if (req.method === "Target.attachToTarget") result = {sessionId: "s1"};
                        else if (req.method === "Runtime.evaluate") {
                            const expr = String(req.params.expression ?? "");
                            if (expr === "document.readyState") result = {result: {value: "complete"}};
                            else if (expr.includes("captcha")) result = {result: {value: JSON.stringify({blocked: false, reason: ""})}};
                            else {
                                result = {
                                    result: {
                                        value: JSON.stringify({
                                            fontUrls: {},
                                            items: [
                                                {
                                                    bookId: "1035420986",
                                                    title: "玄鉴仙族",
                                                    author: "季越人",
                                                    genre: "仙侠",
                                                    subGenre: "古典仙侠",
                                                    status: "连载",
                                                    intro: "家族修仙长卷",
                                                    wordsFont: "",
                                                    wordsCodes: [],
                                                    wordsUnit: "",
                                                    latestChapter: "第一百章",
                                                },
                                                {
                                                    bookId: "1035420987",
                                                    title: "赤心巡天",
                                                    author: "情何以甚",
                                                    genre: "仙侠",
                                                    subGenre: "幻想修仙",
                                                    status: "连载",
                                                    intro: "山河千里写伏尸",
                                                    wordsFont: "",
                                                    wordsCodes: [],
                                                    wordsUnit: "",
                                                    latestChapter: "第二百章",
                                                },
                                            ],
                                        }),
                                    },
                                };
                            }
                        }
                        queueMicrotask(() => emit("message", JSON.stringify({id: req.id, result})));
                    },
                };
            },
        });

        const store = openRadarStore({radarDir});
        const registry = new RadarSourceRegistry();
        registry.register(createFanqieProvider());
        registry.register(createQidianProvider());

        const coordinator = new RadarCoordinator({
            // 实时采集只能记在“今天”：用固定时钟让用例里的日期就是今天。
            clock: createManualRadarClock(),
            radarDir,
            store,
            registry,
            http: fakeHttp,
            cdp: fakeCdp,
        });

        try {
            // 1. allowCdp: false 时，起点直连 202 自动优雅标为 skipped (cdp-unavailable)，番茄正常落盘，整批状态为 partial
            const silentRun = await coordinator.collectBoards({
                boardIds: ["fanqie:male_read", "qidian:yuepiao"],
                snapshotDate: "2026-12-26",
                allowCdp: false,
            });
            expect(silentRun.status).toBe("partial");
            expect(silentRun.items.find((i) => i.boardId === "fanqie:male:read")?.status).toBe("ok");
            expect(silentRun.items.find((i) => i.boardId === "qidian:male:yuepiao")).toMatchObject({
                status: "skipped",
                reasonCode: "cdp-unavailable",
                skipCode: "cdp-unavailable",
            });

            const fanqieSnaps1 = store.readPlatformSnapshots("fanqie", "2026-12-26");
            expect(fanqieSnaps1).toHaveLength(2);
            expect(fanqieSnaps1[0]!.work.title).toBe("系统想害我，我选择上交国家");
            expect(fanqieSnaps1[0]!.primaryMetricValue).toBe(105_000);

            // 2. allowCdp: true 时，起点直连 202 自动降级至 CDP，标记 modeUsed: "cdp" 与 degradedFrom: "direct"；番茄同日重采切片切换不产生重复活跃条目
            const cdpFallbackRun = await coordinator.collectBoards({
                boardIds: ["fanqie:male_read", "qidian:yuepiao"],
                snapshotDate: "2026-12-26",
                allowCdp: true,
            });
            expect(cdpFallbackRun.items.find((i) => i.boardId === "qidian:male:yuepiao")).toMatchObject({
                status: "partial",
                modeUsed: "cdp",
                degradedFrom: "direct",
            });
            expect(store.readPlatformSnapshots("fanqie", "2026-12-26")).toHaveLength(2);
            expect(store.readPlatformSnapshots("qidian", "2026-12-26")).toHaveLength(2);

            // 3. 跨进程写锁互斥与 WAL 只读并发：本进程活跃写会话持有 radar.lock 期间，真实子进程只读正常读取、写模式立即报 database-locked
            const activeWrite = store.acquireWriteSession!();
            let lockCheckExit: {readonly code: number | null; readonly stdout: string};
            try {
                lockCheckExit = await new Promise<{readonly code: number | null; readonly stdout: string}>((res) => {
                    const child = spawn(
                        process.execPath,
                        [
                            "--no-env-file",
                            "-e",
                            `import {openRadarStore} from "./packages/nb-radar/src/bun-sqlite/index.ts";
                             const ro = openRadarStore({radarDir: process.argv[1], readOnly: true});
                             const snaps = ro.readPlatformSnapshots("fanqie", "2026-12-26");
                             ro.close();
                             if (snaps.length !== 2) { console.log("READ_FAILED:" + snaps.length); process.exit(3); }
                             try { openRadarStore({radarDir: process.argv[1]}); console.log("UNEXPECTED_OPEN"); process.exit(2); }
                             catch (e) { console.log(e.code || e.message); process.exit(0); }`,
                            radarDir,
                        ],
                        {cwd: resolve(import.meta.dir, "../../../.."), stdio: ["ignore", "pipe", "pipe"]},
                    );
                    let out = "";
                    child.stdout.on("data", (d: Buffer) => {
                        out += d.toString("utf8");
                    });
                    child.on("close", (code) => res({code, stdout: out.trim()}));
                });
            } finally {
                activeWrite.release();
            }
            expect(lockCheckExit).toEqual({code: 0, stdout: "database-locked"});

            // 4. 作品 .nbook/ 目录零文件新增或污染
            expect(existsSync(join(fakeProjectNbookDir, "radar.sqlite"))).toBe(false);
        } finally {
            qidianDirectBlocked = false;
            coordinator.close();
        }

        // 5. 高版本数据库 fail-closed：模拟 user_version = 99，旧代码拒绝改写并报 unsupported-db-version
        const {Database} = await import("bun:sqlite");
        const rawDb = new Database(join(radarDir, "radar.sqlite"));
        rawDb.exec("PRAGMA user_version = 99;");
        rawDb.close();

        let verErr: unknown = null;
        try {
            openRadarStore({radarDir});
        } catch (err) {
            verErr = err;
        }
        expect(isRadarError(verErr, "unsupported-db-version")).toBe(true);
    });

    it("Spec radar.corpus 场景 1–4：正文引号保真、作话物理剥离、11 段突刺倍率 40、双桶热评、零 PII 脱敏、StyleLab 四表全量段落导出与防入 Git 护栏", async () => {
        const tmp = await createTestTmpRoot("nb-radar", "stylelab-corpus");
        tempDirs.push(tmp);
        const radarDir = join(tmp, "radar");
        const store = openRadarStore({radarDir});
        const registry = new RadarSourceRegistry();
        registry.register(createQidianProvider());
        const coordinator = new RadarCoordinator({
            radarDir,
            store,
            registry,
            http: new DirectHttpClient({clock: createManualRadarClock(), minIntervalMs: 0}),
        });

        try {
            store.upsertWork({
                workUid: "qidian:1035420986",
                platform: "qidian",
                platformWorkId: "1035420986",
                canonicalWorkId: "qidian:1035420986",
                title: "玄鉴仙族",
                authorRaw: "季越人",
                authorNorm: "季越人",
                genderChannel: "male",
                mainCategory: "仙侠",
                subCategory: "古典仙侠",
                tags: ["家族修仙", "群像"],
                stylelabDomain: "xianxia",
                serialStatus: "ongoing",
                wordCount: 6_719_700,
                chapterCount: 1200,
                introText: "青灰铜镜照见仙路。",
                coverUrl: null,
                sourceUrl: "https://m.qidian.com/book/1035420986/",
                latestChapterTitle: null,
                latestUpdatedAt: null,
                primaryMetricKey: "monthly_tickets",
                primaryMetricValue: 78_600,
                extraMetrics: {monthly_tickets: 78_600, favorites: 420_000},
            });

            const paraLines = [
                "陆江仙凝视镜面：「这一世，莫再踏错。」",
                "“老祖当真醒了？”李通崖握紧剑柄。",
                "山风掠过青池宗废墟。",
                "残碑上的苔痕还带着夜露。",
                "远方云海翻涌如潮。",
                "仙凡之隔不过一念。",
                "祠堂里的长明灯微晃。",
                "族谱翻到了第七页。",
                "炉火映红了少年眉眼。",
                "门外忽闻鹤唳破空。",
                "「恭迎老祖归位！」满堂族人齐声拜落，镜光冲霄而起！",
            ];
            const rawBodyText = paraLines.join("\n");
            const chapter = buildFetchedChapterPayload({
                workUid: "qidian:1035420986",
                chapterId: "ch_001",
                chapterIndex: 1,
                volumeName: "第一卷 镜起南疆",
                chapterTitle: "第一章 古镜苏醒",
                isVip: false,
                publishedAt: "2026-12-01",
                bodyText: rawBodyText,
                authorPsText: "今晚十点还有一更，求月票！",
                authorNoteSeparation: "native_dom",
                capturedAt: "2026-12-26T10:00:00.000Z",
            });

            expect(chapter.bodyText).toBe(rawBodyText);
            expect(chapter.bodyText).toContain("「这一世，莫再踏错。」");
            expect(chapter.bodyText).toContain("“老祖当真醒了？”");
            expect(chapter.bodyText).not.toContain("求月票");
            expect(chapter.authorPsText).toBe("今晚十点还有一更，求月票！");
            expect(chapter.isAuthorNoteOnly).toBe(false);
            for (const p of chapter.paragraphs) {
                expect(chapter.bodyText.slice(p.charStart, p.charEnd)).toBe(p.text);
                expect(p.paraId).toMatch(/^p_[0-9a-f]{12}_\d+$/u);
            }
            expect(chapter.paragraphs[0]!.isDialogue).toBe(true);
            expect(chapter.paragraphs[2]!.isDialogue).toBe(false);

            const leaveNote = buildFetchedChapterPayload({
                workUid: "qidian:1035420986",
                chapterId: "ch_002",
                chapterIndex: 2,
                chapterTitle: "请假一天整理大纲",
                isVip: false,
                bodyText: "卡文严重，今天请假一天，明天双更补上。",
                authorPsText: null,
                capturedAt: "2026-12-26T10:05:00.000Z",
            });
            expect(leaveNote.isAuthorNoteOnly).toBe(true);

            const salt = ensureLocalSalt(radarDir);
            const rawBundles = paraLines.map((_, idx) => {
                if (idx < 10) {
                    return {
                        paraIndex: idx,
                        reportedCommentCount: 2,
                        comments: [{rawCommentId: `c_${String(idx)}_1`, level: "paragraph" as const, text: "前排留念", likeCount: 3, replyCount: 0}],
                    };
                }
                const hotComments = Array.from({length: 11}, (__, k) => ({
                    rawCommentId: `hot_${String(k)}`,
                    level: "paragraph" as const,
                    text: k === 0
                        ? "@张三丰 这一段伏笔回收太炸了！加我微信 wx_secret888 或打 13812345678 进书友群，邮箱 test_user@example.com"
                        : `热评第 ${String(k)} 条`,
                    likeCount: 500 - k * 20,
                    replyCount: 5,
                    createdAt: "2026-12-26T21:35:49Z",
                }));
                const controversial = {
                    rawCommentId: "controversial_99",
                    level: "paragraph" as const,
                    text: "@李逍遥 我觉得这里老祖出手太早了，大家怎么看？",
                    likeCount: 2,
                    replyCount: 68,
                    createdAt: "2026-12-26 22:18:03",
                };
                return {
                    paraIndex: 10,
                    reportedCommentCount: 80,
                    comments: [...hotComments, controversial],
                };
            });

            const paraStats = computeParagraphCommentStats(chapter.paragraphs, rawBundles, {
                salt,
                platform: "qidian",
                workUid: "qidian:1035420986",
                chapterId: "ch_001",
                contentSha256: chapter.contentSha256,
                visibility: "complete",
                topLikedLimit: 10,
                controversialLimit: 3,
                timeZone: "UTC",
            });
            const climaxStat = paraStats[10]!;
            expect(climaxStat.chapterMedianRatio).toBe(40);
            expect(climaxStat.chapterParaPercentile).toBe(1);
            expect(climaxStat.topComments.some((c) => c.sampleBucket === "top_liked")).toBe(true);
            expect(climaxStat.topComments.some((c) => c.sampleBucket === "high_reply_controversial")).toBe(true);

            store.saveChapterAndComments({
                chapter: {
                    ...chapter,
                    visibility: {
                        body: {status: "complete", capturedAt: "2026-12-26T10:00:00.000Z", reasonCode: null},
                        paraCounts: {status: "complete", capturedAt: "2026-12-26T10:00:00.000Z", reasonCode: null, observedParas: 11, totalParas: 11},
                        paraDetails: {status: "partial", capturedAt: "2026-12-26T10:00:00.000Z", reasonCode: null},
                        chapterComments: {status: "complete", capturedAt: "2026-12-26T10:00:00.000Z", reasonCode: null},
                        bookReviews: {status: "complete", capturedAt: "2026-12-26T10:00:00.000Z", reasonCode: null},
                    },
                },
                paragraphStats: paraStats,
                chapterComments: [],
                capturedAt: "2026-12-26T10:00:00.000Z",
            });
            store.saveChapterAndComments({
                chapter: leaveNote,
                paragraphStats: [],
                chapterComments: [],
                capturedAt: "2026-12-26T10:05:00.000Z",
            });
            store.saveBookReviews(
                "qidian:1035420986",
                redactAndSampleComments(
                    [{
                        rawCommentId: "rev_1001",
                        level: "book_review",
                        text: "@王重阳 群像仙侠神作，QQ: 987654321",
                        likeCount: 320,
                        replyCount: 45,
                        ratingRaw: 5,
                        ratingScale: 5,
                        readerProgressChapters: 412,
                        createdAt: "2026-12-20T14:22:10Z",
                    }],
                    {salt, platform: "qidian", workUid: "qidian:1035420986", defaultLevel: "book_review", timeZone: "UTC"},
                ),
                {visibility: "complete", ratingScale: 5, capturedAt: "2026-12-26T10:06:00.000Z"},
            );

            // 防误入 Git 护栏
            const fakeGitRepo = join(tmp, "some-git-repo");
            mkdirSync(join(fakeGitRepo, ".git"), {recursive: true});
            const unsafeOutDir = join(fakeGitRepo, "corpus-out");
            let unsafeErr: unknown = null;
            try {
                coordinator.exportStyleLab({outDir: unsafeOutDir});
            } catch (err) {
                unsafeErr = err;
            }
            expect(isRadarError(unsafeErr, "unsafe-export-path")).toBe(true);
            expect(existsSync(unsafeOutDir)).toBe(false);

            // 安全导出校验：四表 JSONL + manifest.json SHA-256 100% 匹配，重复导出逐字节一致
            const safeOut1 = join(tmp, "export-v1-a");
            const safeOut2 = join(tmp, "export-v1-b");
            const manifest1 = coordinator.exportStyleLab({outDir: safeOut1});
            const manifest2 = coordinator.exportStyleLab({outDir: safeOut2});

            expect(manifest1.schema_version).toBe("nb-stylelab-corpus-v1");
            expect(manifest1.para_scope).toBe("full_chapter_paragraphs");
            expect(manifest1.rights_scope).toBe("private_local_research");
            expect(manifest1.allow_open_release).toBe(false);
            expect(manifest1.redaction_applied).toBe(true);
            expect(manifest1.row_counts).toEqual({works: 1, chapters: 2, para_comments: 11, book_reviews: 1});

            for (const fileName of ["works.jsonl", "chapters.jsonl", "para_comments.jsonl", "book_reviews.jsonl"] as const) {
                const bytes1 = readFileSync(join(manifest1.out_dir!, fileName));
                const bytes2 = readFileSync(join(manifest2.out_dir!, fileName));
                const actualSha = createHash("sha256").update(bytes1).digest("hex");
                expect(actualSha).toBe(manifest1.files[fileName].sha256);
                expect(bytes1.equals(bytes2)).toBe(true);

                const text = bytes1.toString("utf8");
                expect(text).not.toContain("张三丰");
                expect(text).not.toContain("李逍遥");
                expect(text).not.toContain("王重阳");
                expect(text).not.toContain("13812345678");
                expect(text).not.toContain("test_user@example.com");
                expect(text).not.toContain("wx_secret888");
                expect(text).not.toContain("987654321");
                expect(text).not.toContain("21:35:49");
            }

            const hot = coordinator.hotParagraphs("qidian:1035420986", {topK: 1, enforceModelBudget: true});
            expect(hot).toHaveLength(1);
            expect(hot[0]!.paraIndex).toBe(10);
            expect(hot[0]!.chapterMedianRatio).toBe(40);
            expect(hot[0]!.previousParagraphText).toBe(paraLines[9]!);
            expect(hot[0]!.nextParagraphText).toBeNull();
            expect(hot[0]!.controlParagraph).not.toBeNull();
        } finally {
            coordinator.close();
        }
    });

    it("Spec radar.analytics 场景 1–2：跨平台口径隔离、声明镜像榜折叠、非虚构剔除、等额采样标记、长篇集中提示与 6 天趋势差分", async () => {
        const tmp = await createTestTmpRoot("nb-radar", "analytics");
        tempDirs.push(tmp);
        const radarDir = join(tmp, "radar");
        const store = openRadarStore({radarDir});
        const registry = new RadarSourceRegistry();
        registry.register(createFanqieProvider());
        registry.register(createQidianProvider());
        const coordinator = new RadarCoordinator({radarDir, store, registry});

        try {
            coordinator.importManualSnapshot({
                platform: "fanqie",
                boardId: "fanqie:male_read",
                snapshotDate: "2026-12-26",
                genderChannel: "male",
                rawContent: JSON.stringify([
                    {bookId: "fq1", title: "末日安全屋囤货录", author: "阿星", category: "科幻末世", reads: 620_000, wordCount: 420_000, tags: ["末世", "囤物资"], intro: "重生回到末日前三天，绑定空间疯狂囤物资。"},
                    {bookId: "fq2", title: "末日列车求生记", author: "阿月", category: "科幻末世", reads: 480_000, wordCount: 310_000, tags: ["末世", "求生"], intro: "全民穿越末日列车。"},
                    {bookId: "fq3", title: "末日机械领主", author: "阿阳", category: "科幻末世", reads: 390_000, wordCount: 280_000, tags: ["末世", "机械"], intro: "觉醒机械系统打造移动堡垒。"},
                    {bookId: "fq_nonfic", title: "餐饮运营实战一本通", author: "餐饮商学院出版社", category: "都市日常", reads: 95_000, wordCount: 180_000, intro: "本书结合行业案例分析与数据分析，教你门店营销管理学方法论。"},
                ]),
            });

            const fqOverview = coordinator.overview({platform: "fanqie", snapshotDate: "2026-12-26"});
            expect(fqOverview.excludedNonfictionCount).toBe(1);
            expect(fqOverview.totalUniqueWorks).toBe(3);
            expect(fqOverview.isEqualCapped).toBe(true);
            expect(fqOverview.perGenreCap).toBe(30);
            expect(fqOverview.primaryMetric?.key).toBe("read_count");

            coordinator.importManualSnapshot({
                platform: "qidian",
                boardId: "qidian:yuepiao",
                snapshotDate: "2026-12-20",
                genderChannel: "male",
                primaryMetricKey: "monthly_tickets",
                rawContent: JSON.stringify([
                    {bid: "qd_old1", title: "大明万年", author: "老臣", cat: "历史", rankValue: 40_000, wordCount: 3_200_000},
                    {bid: "qd_drop", title: "旧日残章", author: "旧客", cat: "奇幻", rankValue: 22_000, wordCount: 900_000},
                    {bid: "qd_keep4", title: "长河问道", author: "星河", cat: "仙侠", rankValue: 18_000, wordCount: 700_000},
                    {bid: "qd_surge", title: "仙道长青", author: "青云", cat: "仙侠", rankValue: 14_000, wordCount: 600_000},
                    {bid: "qd_drop2", title: "微末星火", author: "夜行人", cat: "奇幻", rankValue: 13_000, wordCount: 500_000},
                ]),
            });

            const mirrorEntries = [
                {bid: "qd_new1", title: "剑出昆仑", author: "新锐甲", cat: "仙侠", rankValue: 12_000, wordCount: 180_000},
                {bid: "qd_new2", title: "问道青天", author: "新锐乙", cat: "仙侠", rankValue: 9_000, wordCount: 150_000},
            ];
            coordinator.importManualSnapshot({
                platform: "qidian",
                boardId: "qidian:signnewbook",
                snapshotDate: "2026-12-26",
                genderChannel: "male",
                primaryMetricKey: "rank_value",
                rawContent: JSON.stringify(mirrorEntries),
            });
            coordinator.importManualSnapshot({
                platform: "qidian",
                boardId: "qidian:newsign",
                snapshotDate: "2026-12-26",
                genderChannel: "male",
                primaryMetricKey: "rank_value",
                rawContent: JSON.stringify(mirrorEntries),
            });
            coordinator.importManualSnapshot({
                platform: "qidian",
                boardId: "qidian:yuepiao",
                snapshotDate: "2026-12-26",
                genderChannel: "male",
                primaryMetricKey: "monthly_tickets",
                rawContent: JSON.stringify([
                    {bid: "qd_old1", title: "大明万年", author: "老臣", cat: "历史", rankValue: 42_000, wordCount: 3_300_000},
                    {bid: "qd_surge", title: "仙道长青", author: "青云", cat: "仙侠", rankValue: 36_000, wordCount: 650_000},
                    {bid: "qd_old2", title: "汉阙风云", author: "宿将", cat: "历史", rankValue: 35_000, wordCount: 2_800_000},
                    {bid: "qd_old3", title: "唐河万里", author: "史官", cat: "历史", rankValue: 31_000, wordCount: 3_500_000},
                    {bid: "qd_new1", title: "剑出昆仑", author: "新锐甲", cat: "仙侠", rankValue: 25_000, wordCount: 180_000, intro: "一".repeat(220)},
                ]),
            });

            const qdOverview = coordinator.overview({platform: "qidian", snapshotDate: "2026-12-26", compareDays: 7});
            expect(qdOverview.foldedDuplicateBoards).toHaveLength(1);
            expect(qdOverview.foldedDuplicateBoards[0]!.matchKind).toBe("declared_alias");
            const historyGenre = qdOverview.genres.find((g) => g.genre === "历史");
            expect(historyGenre?.veteranMonopoly).toBe(true);
            expect(qdOverview.markdownSummary).not.toContain("新人蓝海");
            expect(qdOverview.crossBoardBreakouts.map((b) => b.platformWorkId)).toContain("qd_new1");

            expect(qdOverview.trends.trendAvailable).toBe(true);
            expect(qdOverview.trends.actualIntervalDays).toBe(6);
            expect(qdOverview.trends.entered.map((e) => e.platformWorkId)).toContain("qd_new1");
            expect(qdOverview.trends.dropped.map((d) => d.platformWorkId)).toEqual(["qd_drop", "qd_keep4", "qd_drop2"]);
            expect(qdOverview.trends.surging.map((s) => s.platformWorkId)).toContain("qd_surge");

            // 版权投影：简介默认截断至 ≤ 100 码点（硬上限 120）
            const sampled = coordinator.sampleWorks({platform: "qidian", snapshotDate: "2026-12-26", keyword: "剑出昆仑"});
            expect(sampled).toHaveLength(1);
            expect(Array.from(sampled[0]!.introSnippet).length).toBeLessThanOrEqual(100);
        } finally {
            coordinator.close();
        }
    });
});
