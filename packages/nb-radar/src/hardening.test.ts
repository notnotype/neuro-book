import {afterEach, describe, expect, it} from "bun:test";
import {existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync} from "node:fs";
import {rm} from "node:fs/promises";
import {join} from "node:path";

import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {openRadarStore} from "./bun-sqlite";
import type {FetchedBoardPayload} from "./contracts";
import {buildFetchedChapterPayload} from "./corpus/paragraphs";
import {computeParagraphCommentStats, ensureLocalSalt, redactCommentText, toCreatedAtDateBucket} from "./corpus/redaction";
import {isRadarError} from "./errors";
import {DirectHttpClient} from "./http/client";
import {RadarCoordinator, RadarSourceRegistry} from "./index";
import {createFanqieProvider} from "./providers/fanqie";
import type {RadarSourceProvider} from "./providers/types";
import {RadarDirectScheduler} from "./scheduler";
import {createManualRadarClock} from "./testing/font-fixtures";

const tempDirs: string[] = [];
const closers: Array<() => void> = [];

afterEach(async () => {
    for (const close of closers.splice(0)) close();
    for (const dir of tempDirs.splice(0)) await rm(dir, {recursive: true, force: true});
});

async function world() {
    const tmp = await createTestTmpRoot("nb-radar", "hardening");
    tempDirs.push(tmp);
    const radarDir = join(tmp, "radar");
    const store = openRadarStore({radarDir});
    const registry = new RadarSourceRegistry();
    const clock = createManualRadarClock();
    const coordinator = new RadarCoordinator({radarDir, store, registry, clock});
    closers.push(() => coordinator.close());
    return {tmp, radarDir, store, registry, clock, coordinator, today: coordinator.todayStamp()};
}

type World = Awaited<ReturnType<typeof world>>;

function importBoard(w: World, titles: readonly string[], platform: "fanqie" | "sixth" = "fanqie") {
    return w.coordinator.importManualSnapshot({
        platform,
        boardId: platform === "fanqie" ? "fanqie:male:read" : "sixth:hot",
        snapshotDate: w.today,
        genderChannel: "male",
        rawContent: JSON.stringify(titles.map((title, index) => ({
            bookId: `id_${title}`, title, author: "作者", category: "科幻末世", reads: 1000 - index,
        }))),
    });
}

function rankPayload(w: World, count: number): FetchedBoardPayload {
    return {
        boardId: "fanqie:male:read",
        platform: "fanqie",
        snapshotDate: w.today,
        plannedDepth: 30,
        entries: Array.from({length: count}, (_, index) => ({
            work: {
                workUid: `fanqie:b${String(index)}`, platform: "fanqie", platformWorkId: `b${String(index)}`,
                canonicalWorkId: `fanqie:b${String(index)}`, title: `书${String(index)}`, authorRaw: "甲", authorNorm: "甲",
                genderChannel: "male", mainCategory: "科幻末世", subCategory: "", tags: [], stylelabDomain: null,
                serialStatus: "ongoing", wordCount: 1000, chapterCount: null, introText: "", coverUrl: null, sourceUrl: null,
                latestChapterTitle: null, latestUpdatedAt: null, extraMetrics: {},
            },
            boardId: "fanqie:male:read", subGenreKey: "all", rankPos: index + 1,
            primaryMetricKey: "read_count", primaryMetricValue: 100, metricRawText: null, extraMetrics: {},
        })),
    };
}

describe("发布与数据安全", () => {
    it("残缺或更浅的整榜照常落库，但不顶掉当日已有的完整榜", async () => {
        const w = await world();
        w.registry.register(createFanqieProvider());
        const board = createFanqieProvider().boards[0]!;
        importBoard(w, ["甲", "乙", "丙"]);
        const full = w.store.publishBoardSlice({payload: rankPayload(w, 5), board, runId: "r1", modeUsed: "direct"});
        const partial = w.store.publishBoardSlice({
            payload: rankPayload(w, 5), board, runId: "r2", modeUsed: "direct", qualityStatus: "partial",
        });
        const shallow = w.store.publishBoardSlice({
            payload: {...rankPayload(w, 1), plannedDepth: 10}, board, runId: "r3", modeUsed: "direct",
        });

        expect([partial.status, shallow.status]).toEqual(["superseded", "superseded"]);
        expect(w.coordinator.overview({platform: "fanqie", snapshotDate: w.today}).sliceIds).toEqual([full.sliceId]);
    });

    it("删掉错行后重新手工导入即生效，即使条目更少", async () => {
        const w = await world();
        importBoard(w, ["甲", "乙", "错行"]);
        const fixed = importBoard(w, ["甲", "乙"]);

        expect(fixed.slice.status).toBe("active");
        expect(w.coordinator.overview({platform: "fanqie", snapshotDate: w.today}).sliceIds).toEqual([fixed.slice.sliceId]);
    });

    it("完整结果不被较早的大份残榜挡住，源站当天少几本书也照常生效", async () => {
        const w = await world();
        w.registry.register(createFanqieProvider());
        const board = createFanqieProvider().boards[0]!;
        const publish = (count: number, runId: string, qualityStatus: "ok" | "partial") => w.store.publishBoardSlice({
            payload: rankPayload(w, count), board, runId, modeUsed: "direct", qualityStatus,
        });
        publish(8, "r1", "partial");

        expect(publish(5, "r2", "ok").status).toBe("active");
        expect(publish(4, "r3", "ok").status).toBe("active");
    });

    it("同一内容在被别的内容替换后重新导入，生效的是它本身", async () => {
        const w = await world();
        const first = importBoard(w, ["甲", "乙"]);
        importBoard(w, ["丙", "丁"]);
        const again = importBoard(w, ["甲", "乙"]);

        expect(again.slice.sliceId).not.toBe(first.slice.sliceId);
        expect(again.slice.status).toBe("active");
    });

    it("移出盯盘池保留手写备注，清理也不删带备注的作品", async () => {
        const w = await world();
        importBoard(w, ["甲"]);
        const workUid = "fanqie:id_甲";
        w.store.setWorkStarred({workUid, starred: true, watchNote: "开书参考"});
        const removed = w.store.setWorkStarred({workUid, starred: false});

        expect(removed.watchNote).toBe("开书参考");
        expect(w.store.setWorkStarred({workUid, starred: true}).watchNote).toBe("开书参考");
    });

    it("手工导入占下的平台可以由之后装上的插件接管，其他来源照常采集", async () => {
        const w = await world();
        importBoard(w, ["甲"], "sixth");
        const source = (platform: string): RadarSourceProvider => ({
            ...createFanqieProvider(),
            platform,
            boards: createFanqieProvider().boards.slice(0, 1).map((b) => ({...b, platform, boardId: `${platform}:hot`, aliases: []})),
            fetchBoard: async () => ({status: "failed", code: "network-error", message: "offline", retryableWithCdp: false}),
        });
        w.registry.register(source("sixth"), {ownerPluginId: "plugin.sixth"});
        w.registry.register(source("other"), {ownerPluginId: "plugin.other"});

        const run = await w.coordinator.collectBoards({platforms: ["other"]});

        expect(run.items.map((i) => i.platform)).toEqual(["other"]);
        expect(w.store.getPlatformRecord("sixth")?.ownerPluginId).toBe("plugin.sixth");
    });

    it("榜单 id 不带本平台前缀时拒绝注册", () => {
        const provider = createFanqieProvider();
        const hijack = {...provider, platform: "other", boards: provider.boards.map((b) => ({...b, platform: "other"}))};

        expect(() => new RadarSourceRegistry().register(hijack)).toThrow(/prefixed/u);
    });

    it("实时结果没顶掉已有的完整榜时，运行项带原因码而不是报 ok", async () => {
        const w = await world();
        let quality: "ok" | "partial" = "ok";
        w.registry.register({
            ...createFanqieProvider(),
            fetchBoard: async () => ({status: quality, modeUsed: "direct", data: rankPayload(w, 3), warnings: []}),
        });
        const collect = () => w.coordinator.collectBoards({platforms: ["fanqie"], boardIds: ["fanqie:male:read"]});
        await collect();
        quality = "partial";
        const run = await collect();

        expect(run.items.map((i) => [i.status, i.reasonCode])).toEqual([["partial", "kept-fuller-slice"]]);
        expect(run.publishedSliceIds).toEqual([]);
    });

    it("实时采集拒绝记到今天以外的日期", async () => {
        const w = await world();
        w.registry.register(createFanqieProvider());

        await expect(w.coordinator.collectBoards({snapshotDate: "2026-01-01"})).rejects.toThrow(/today/u);
    });

    it("预演之后改了内容或榜单，提交被拒", async () => {
        const w = await world();
        const input = {platform: "fanqie", boardId: "fanqie:male:read", genderChannel: "male" as const, snapshotDate: w.today, rawContent: JSON.stringify([{title: "甲", author: "作者"}])};
        const preview = w.coordinator.previewManualSnapshot(input);

        expect(() => w.coordinator.commitManualSnapshot({
            ...input, boardId: "fanqie:female:read", previewToken: preview.previewToken,
        })).toThrow(/preview/u);
        expect(() => w.coordinator.commitManualSnapshot({
            ...input, rawContent: JSON.stringify([{title: "乙", author: "作者"}]), previewToken: preview.previewToken,
        })).toThrow(/preview/u);
    });

    it("语料导出只写自己的子目录，已有文件原样保留，目标里混进别的文件时拒绝", async () => {
        const w = await world();
        importBoard(w, ["甲"]);
        const outDir = join(w.tmp, "novel");
        mkdirSync(outDir, {recursive: true});
        writeFileSync(join(outDir, "my-novel.md"), "原稿");

        const manifest = w.coordinator.exportStyleLab({outDir});
        expect(readFileSync(join(outDir, "my-novel.md"), "utf8")).toBe("原稿");
        expect(readdirSync(manifest.out_dir!)).toContain("manifest.json");
        // 同样内容重导可以覆盖自己
        w.coordinator.exportStyleLab({outDir});

        writeFileSync(join(manifest.out_dir!, "notes.md"), "手记");
        expect(() => w.coordinator.exportStyleLab({outDir})).toThrow(/not a corpus bundle/u);
        expect(existsSync(join(manifest.out_dir!, "notes.md"))).toBe(true);
    });

    it("评论抓取失败或这次不抓评论时，已有的段评统计保留", async () => {
        const w = await world();
        importBoard(w, ["甲"]);
        const workUid = "fanqie:id_甲";
        const chapter = buildFetchedChapterPayload({
            workUid, chapterId: "c1", chapterIndex: 1, volumeName: null, chapterTitle: "第一章", isVip: false,
            bodyText: "第一段正文。\n第二段正文。", authorPsText: null,
        });
        const paragraphStats = computeParagraphCommentStats(
            chapter.paragraphs,
            [{paraIndex: 0, reportedCommentCount: 42, comments: []}],
            {salt: ensureLocalSalt(w.radarDir), platform: "fanqie", workUid, chapterId: "c1"},
        );
        const observed = {status: "complete", capturedAt: null, reasonCode: null} as const;
        w.store.saveChapterAndComments({
            chapter: {...chapter, visibility: {...chapter.visibility!, paraCounts: observed}},
            paragraphStats,
            chapterComments: [],
        });
        w.store.saveChapterAndComments({chapter, paragraphStats: [], chapterComments: []});
        w.store.updateChapterVisibility(workUid, "c1", {
            body: {status: "unavailable", capturedAt: null, reasonCode: "network-error"},
        });

        const context = w.coordinator.queryChapterParagraphContext({workUid, chapterId: "c1", paraIndex: 0});
        expect(context.visibility.body.status).toBe("complete");
        expect(context.visibility.paraCounts.status).toBe("complete");
        expect(w.coordinator.hotParagraphs(workUid, {topK: 1})[0]?.commentCount).toBe(42);
    });
});

describe("请求队列与定时", () => {
    it("排队中的请求被取消后，同一主机的下一个请求仍能发出，且不越过前一个", async () => {
        const clock = createManualRadarClock();
        const seen: string[] = [];
        const client = new DirectHttpClient({
            clock,
            minIntervalMs: 1_000,
            fetch: (async (url: string | URL | Request) => {
                seen.push(new URL(String(url)).pathname);
                return new Response("ok");
            }) as unknown as typeof fetch,
        });
        await client.getText("https://example.test/first");
        const second = client.getText("https://example.test/second");
        const controller = new AbortController();
        const cancelled = client.getText("https://example.test/cancelled", {signal: controller.signal});
        controller.abort();
        const third = client.getText("https://example.test/third");
        expect((await cancelled).ok).toBe(false);
        for (let i = 0; i < 6; i += 1) {
            await new Promise((resolve) => setImmediate(resolve));
            clock.advance(1_000);
        }

        expect((await second).ok && (await third).ok).toBe(true);
        expect(seen).toEqual(["/first", "/second", "/third"]);
    });

    it("定时采集抛错时撤销当日认领，之后的 tick 可以重试", async () => {
        const w = await world();
        let calls = 0;
        const errors: number[] = [];
        const scheduler = new RadarDirectScheduler({
            store: w.store,
            clock: {now: () => Date.UTC(2026, 11, 27, 12), timezone: () => "UTC"},
            onError: (_error, attempt) => errors.push(attempt),
            runner: {
                collectBoards: async () => {
                    calls += 1;
                    throw new Error("database is locked");
                },
            },
        });
        scheduler.configure({enabled: true, dailyHour: 0, dailyMinute: 0, timezone: "UTC"});

        const reasons = [];
        for (let i = 0; i < 4; i += 1) reasons.push((await scheduler.tick()).reason);

        expect(reasons).toEqual(["failed", "failed", "failed", "already_executed_today"]);
        expect({calls, errors}).toEqual({calls: 3, errors: [1, 2, 3]});
    });
});

describe("番茄公开榜解析", () => {
    const state = {
        rank: {
            rankVersion: "1798352400",
            rankCategoryTypeList: {
                male: [{id: "1141", name: "西方奇幻"}, {id: "262", name: "都市脑洞"}],
                female: [{id: "1139", name: "古风世情"}],
            },
            book_list: [],
        },
    };
    // 真实响应里单书的 category 与 categoryV2 都是空串
    const book = (id: string) => ({
        bookId: id, bookName: `书${id}`, author: "作者", category: "", categoryV2: "", read_count: "1000",
        wordNumber: "2000", creationStatus: "1", rankPosDiff: 0,
    });

    async function fetchBoard(listResponse: (categoryId: string) => Response) {
        const requested: string[] = [];
        const http = new DirectHttpClient({
            clock: createManualRadarClock(),
            minIntervalMs: 0,
            maxRetries: 0,
            fetch: (async (input: string | URL | Request) => {
                const url = new URL(String(input));
                if (url.pathname.startsWith("/rank/")) {
                    return new Response(`<html><script>window.__INITIAL_STATE__ = ${JSON.stringify(state)};</script></html>`);
                }
                const categoryId = url.searchParams.get("category_id")!;
                requested.push(categoryId);
                return listResponse(categoryId);
            }) as unknown as typeof fetch,
        });
        const outcome = await createFanqieProvider().fetchBoard("fanqie:male:read", {
            http,
            clock: {now: () => 1_798_270_000_000, timezone: () => "Asia/Shanghai"},
            signal: new AbortController().signal,
            budget: {maxPages: 1, maxItems: 100, timeoutMs: 1_000},
            snapshotDate: "2026-12-27",
            allowCdp: false,
            reportDiagnostic: () => {},
        });
        return {outcome, requested};
    }

    const ok = (categoryId: string) => new Response(JSON.stringify({code: 0, data: {book_list: [book(`${categoryId}01`)]}}));

    it("书的分类取自分类榜的名字", async () => {
        const {outcome} = await fetchBoard(ok);
        if (outcome.status !== "ok") throw new Error(`unexpected ${outcome.status}`);

        expect(outcome.data.entries.map((e) => e.work.mainCategory)).toEqual(["西方奇幻", "都市脑洞"]);
    });

    it("限流时立即停手并原样上报", async () => {
        const {outcome, requested} = await fetchBoard(() => new Response("slow down", {status: 429}));

        expect(outcome).toMatchObject({status: "failed", code: "rate-limited"});
        expect(requested).toEqual(["1141"]);
    });

    it("个别分类失败时整榜记为 partial 并写明是哪个分类", async () => {
        const {outcome} = await fetchBoard((id) => id === "262" ? new Response("boom", {status: 500}) : ok(id));
        if (outcome.status !== "partial") throw new Error(`unexpected ${outcome.status}`);

        expect(outcome.warnings.join(" ")).toContain("都市脑洞");
    });
});

describe("评论脱敏", () => {
    it.each([
        ["+8613812345678", "13812345678"],
        ["打 138.1234.5678 找我", "5678"],
        ["8613812345678", "13812345678"],
        ["打 138 1234 5678 找我", "5678"],
        ["打 138-1234-5678 找我", "5678"],
        ["全角１３８１２３４５６７８", "１３８"],
        ["尾号很多零 13812000000", "13812000000"],
        ["加我wx: zhangsan88", "zhangsan88"],
        ["薇信 abc123456", "abc123456"],
        ["Q：123456789", "123456789"],
        ["加q123456789", "123456789"],
        ["身份证 11010119900307123X", "19900307"],
        ["uid:12345678", "12345678"],
        ["回复张三说得对", "张三"],
        ["抖音号 abc_1234", "abc_1234"],
        ["发到 zhang@163。com", "zhang"],
    ])("%s", (input, secret) => {
        expect(redactCommentText(input)).not.toContain(secret);
    });

    it("没命中的文字连同全角标点原样保留", () => {
        expect(redactCommentText("这段写得好，真的！（回复很快）")).toBe("这段写得好，真的！（回复很快）");
        for (const plain of ["他没回复我们,就走了", "回复大家的话都看了"]) {
            expect(redactCommentText(plain)).toBe(plain);
        }
    });

    it("缺年份的时间不猜年份", () => {
        expect([toCreatedAtDateBucket("05-12"), toCreatedAtDateBucket("12-27 08:00")]).toEqual([null, null]);
    });

    it("错误对象仍是可识别的领域错误", async () => {
        const w = await world();
        let caught: unknown;
        try {
            w.coordinator.commitManualSnapshot({
                platform: "fanqie", boardId: "fanqie:male:read", genderChannel: "male", rawContent: "[]", previewToken: "mprev_unknown",
            });
        } catch (error) {
            caught = error;
        }
        expect(isRadarError(caught, "invalid-snapshot")).toBe(true);
    });
});
