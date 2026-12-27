/**
 * 千章三百万字长篇检索基准与完整性测试（docs/specs/search/search.md 输出 5、9、验收 1）：
 * - 真实落盘 1,000 章、约 3,000,000 汉字（10 卷嵌套活页夹 + 无文件空章 + 未编排废稿）；
 * - 测量冷索引首查耗时与热查询（双字人名、台词引号内过滤、变长省略号短语）耗时；
 * - 验证全书出现 > 100,000 次的高频单字“道”在 `distribution.chapters` 扫满全部 1,000 章零假断档，单章超 5,000 处标 `capped: true`；
 * - 验证点击第 950 章直跳物化（`jumpToChapterId: "950"`）与中途触发 `AbortSignal` 的分片让出中止。
 */

import {afterAll, beforeAll, describe, expect, it} from "bun:test";
import {mkdir, rm, writeFile} from "node:fs/promises";
import {join} from "node:path";

import {createConsoleExporterFactory, createConsoleFallback} from "@notnotype/nb-host/web";
import {createDiagnosticsPlugin, createDiagnosticsStore} from "@notnotype/nb-runtime/diagnostics";
import {systemClock} from "@notnotype/nb-runtime/lifecycle";
import {defineEntry} from "@notnotype/nb-runtime/plugins";
import {createRemoteNode} from "@notnotype/nb-runtime/remote";
import {createTestTmpRoot} from "@notnotype/neuro-book-test-support/tmp";

import {createApplication} from "nbook/application";
import {definitionAt} from "nbook/manifest";
import {filesBackendPlugin} from "nbook/plugins/files/backend/plugin";
import {descriptor as filesDescriptor} from "nbook/plugins/files/plugin";
import {workspaceFilesKey} from "nbook/plugins/files/shared/contracts";
import type {WorkspaceFiles} from "nbook/plugins/files/shared/contracts";
import {clockKey} from "nbook/shared/host";
import {currentProjectKey} from "nbook/shared/projects";

import {ProjectChaptersSearchIndex} from "./backend/chapters-index";

let tmp = "";
let bookRoot = "";
let appStop: (() => Promise<unknown>) | null = null;
let index: ProjectChaptersSearchIndex | null = null;
let totalGeneratedChars = 0;

const silent = {error: () => undefined};

// 生成每章约 3,000 汉字的正文（30 个自然段 × ~100 字），累计 1,000 章 ≥ 3,000,000 字。
const BASE_PARAGRAPH_A =
    "苍茫山脉间云雾缭绕，青石台阶蜿蜒直上天际，风吹松涛阵阵作响，古殿檐角的铜铃在暮色里轻轻摇晃，映出漫天星斗与残阳余晖，远方飞鸟掠过幽谷深涧，留下一道悠长清越的鸣声，令人心神宁静而忘却尘世烦忧。";
const BASE_PARAGRAPH_B =
    "大殿四周悬挂着古朴竹简与斑驳画卷，香炉内青烟袅袅升腾，石壁上刻满了岁月留下的剑痕与符纹，每一道纹路都蕴含着前代修行者参悟天地至理的道韵，微风拂过时仿佛还能听见昔日论剑的回音在廊柱间久久回荡。";

function buildChapterContent(chapterNum: number): string {
    const paragraphs: string[] = [];
    if (chapterNum === 500) {
        // 第 500 章特意放入 5,200 次“道”，超过单章 5,000 封顶阈值以验证 capped: true 且后续 501..1000 章不断档！
        const denseLine = `${"悟道问道证道论道行道守道".repeat(30)}余韵悠长。`; // 30 * 6 = 180 次“道”
        for (let p = 0; p < 29; p += 1) {
            paragraphs.push(denseLine);
        }
        paragraphs.push("“苏清寒，且慢……”林白在风雪里喊道——剑光如水。");
        return `${paragraphs.join("\n\n")}\n`;
    }

    for (let p = 0; p < 30; p += 1) {
        if (p === 10 && chapterNum % 25 === 0) {
            paragraphs.push(`“苏清寒，我们在第${String(chapterNum)}章重逢……”林白微笑着说道——山河无恙。`);
        } else if (p % 2 === 0) {
            // 每段含 1 次“道”（“一道悠长”）+ 额外补 3 次“道”，使每章普通章含 ~100 次“道”，全书总计 > 100,000 次“道”！
            paragraphs.push(`${BASE_PARAGRAPH_A}大道至简，求道无悔，剑道长青。`);
        } else {
            paragraphs.push(`${BASE_PARAGRAPH_B}天道酬勤，悟道朝夕。`);
        }
    }
    return `${paragraphs.join("\n\n")}\n`;
}

beforeAll(async () => {
    // 性能基准构造 1,000 章 / 3,000,000 字真实文件（见 docs/testing/README.md “快速类单个测试的预算…确实需要慢的如性能基准写明原因”）。
    tmp = await createTestTmpRoot("neuro-book-search", "benchmark-1000ch");
    bookRoot = join(tmp, "MillionWordNovel");
    const binderDir = join(bookRoot, "manuscripts.binder");
    await mkdir(binderDir, {recursive: true});

    const volumeXml: string[] = ["<binder>"];
    const writeBatch: Array<Promise<void>> = [];

    for (let vol = 1; vol <= 10; vol += 1) {
        volumeXml.push(`  <group title="第${String(vol)}卷 山河卷">`);
        const startCh = (vol - 1) * 100 + 1;
        const endCh = vol * 100;
        for (let ch = startCh; ch <= endCh; ch += 1) {
            volumeXml.push(`    <chapter id="${String(ch)}"/>`);
            // 第 404 章留作无文件空章（验证千章级热力槽位严格 1:1 对齐）。
            if (ch === 404) continue;
            const text = buildChapterContent(ch);
            totalGeneratedChars += text.length;
            const fileName = `${String(ch).padStart(5, "0")}-第${String(ch)}章.md`;
            writeBatch.push(writeFile(join(binderDir, fileName), text));
        }
        volumeXml.push("  </group>");
    }
    volumeXml.push("</binder>\n");
    writeBatch.push(writeFile(join(binderDir, "binder.xml"), volumeXml.join("\n")));
    writeBatch.push(writeFile(join(binderDir, "未编排番外.md"), "苏清寒在番外篇的独白：大道三千。\n"));
    await Promise.all(writeBatch);

    let filesService: WorkspaceFiles | null = null;
    const app = createApplication(
        {
            identity: {location: "project", instanceId: "bench-project"},
            stopSignal: new AbortController().signal,
            emergency: () => undefined,
        },
        {
            capabilities: [
                {id: "project.current", key: currentProjectKey, create: () => ({id: "bench", name: "bench", generation: 1, root: bookRoot})},
                {id: "host.clock", key: clockKey, create: () => systemClock},
            ],
            plugins: [
                createDiagnosticsPlugin({
                    location: "project",
                    store: createDiagnosticsStore({identity: {location: "project", instanceId: "bench-project"}}),
                    exporter: createConsoleExporterFactory(silent),
                    fallback: createConsoleFallback(silent),
                }),
                definitionAt("project", filesDescriptor, filesBackendPlugin),
                {
                    id: "x.bench-holder",
                    entries: [defineEntry({
                        id: "project",
                        location: "project",
                        activationEvents: ["onStartup"],
                        dependencies: [{key: workspaceFilesKey}],
                        activate: (ctx) => {
                            filesService = ctx.services.require(workspaceFilesKey);
                            return {};
                        },
                    })],
                },
            ],
            gates: [],
            remote: createRemoteNode({
                instance: {id: "project:bench#1", kind: "project", role: "project", project: {id: "bench", generation: 1}, client: null},
            }),
        },
    );
    const startup = await app.startup;
    if (startup.status !== "available" || filesService === null) {
        throw new Error("Benchmark application failed to start");
    }
    appStop = () => app.stop();
    index = new ProjectChaptersSearchIndex({projectRoot: bookRoot, files: filesService});
}, 60_000);

afterAll(async () => {
    if (appStop !== null) await appStop();
    if (tmp !== "") await rm(tmp, {recursive: true, force: true});
});

function percentile(sortedMs: ReadonlyArray<number>, p: number): number {
    const idx = Math.min(sortedMs.length - 1, Math.max(0, Math.ceil((p / 100) * sortedMs.length) - 1));
    return sortedMs[idx]!;
}

describe("Spec search.book 验收 1：1,000 章 / 300 万汉字长篇检索性能基准与十万处热力完整性", () => {
    // 真实 1,000 章 / 3,000,000 字磁盘冷建索引与热查压测，超出 200ms 单测预算属于预期基准测量。
    it("验收 1：1,000 章（≥300 万字）冷索引、热查询延迟、10 万处高频词全书热力不断档、第 950 章直跳与 AbortSignal 分片取消", async () => {
        expect(totalGeneratedChars).toBeGreaterThanOrEqual(3_000_000);
        const engine = index!;

        // 1. 冷启动首查（读盘 999 章 + 提取散文跨度 + 首次折叠 + 全书扫描）。
        const coldT0 = performance.now();
        const coldRes = await engine.search({query: "苏清寒"}, "bench-client", new AbortController().signal);
        const coldMs = performance.now() - coldT0;
        expect(coldRes.ok).toBe(true);
        if (!coldRes.ok) return;

        // 1000 章中每 25 章出现 1 次（共 40 章），外加未编排番外 1 次（不混入 chapters 热力槽）。
        expect(coldRes.distribution.chapters).toHaveLength(1000);
        expect(coldRes.distribution.chapters[403]!.missingFile).toBe(true);
        expect(coldRes.distribution.totalBinderHits).toBe(40);
        expect(coldRes.distribution.unarrangedHits).toBe(1);

        // 2. 热查询基准（9 次双字/三字人名检索，统计 P50 与 P95）。
        const hotNameSamples: number[] = [];
        for (let round = 0; round < 9; round += 1) {
            const t0 = performance.now();
            const res = await engine.search({query: "苏清寒"}, "bench-client", new AbortController().signal);
            hotNameSamples.push(performance.now() - t0);
            expect(res.ok).toBe(true);
        }
        hotNameSamples.sort((a, b) => a - b);
        const hotNameP50 = percentile(hotNameSamples, 50);
        const hotNameP95 = percentile(hotNameSamples, 95);

        // 3. 热查询：引号内台词过滤 + 变长省略号宽容短语。
        const quoteT0 = performance.now();
        const quoteRes = await engine.search(
            {query: "苏清寒", quoteMode: "inside-quotes"},
            "bench-client",
            new AbortController().signal,
        );
        const hotQuoteMs = performance.now() - quoteT0;
        expect(quoteRes.ok).toBe(true);
        if (quoteRes.ok) expect(quoteRes.distribution.totalBinderHits).toBe(40);

        const punctT0 = performance.now();
        const punctRes = await engine.search(
            {query: "重逢..."},
            "bench-client",
            new AbortController().signal,
        );
        const hotPunctMs = performance.now() - punctT0;
        expect(punctRes.ok).toBe(true);
        if (punctRes.ok) expect(punctRes.distribution.totalBinderHits).toBe(39); // 25..1000 中除第 500 章定制文案外共 39 章

        // 4. 100,000+ 次高频单字“道”全书扫描：热力条完整覆盖到第 1,000 章，第 500 章标 capped: true (5000)，绝无假 0 断档！
        const denseT0 = performance.now();
        const denseRes = await engine.search({query: "道"}, "bench-client", new AbortController().signal);
        const denseMs = performance.now() - denseT0;
        expect(denseRes.ok).toBe(true);
        if (!denseRes.ok) return;

        expect(denseRes.distribution.countsComplete).toBe(true);
        expect(denseRes.distribution.totalBinderHits).toBeGreaterThanOrEqual(100_000);
        expect(denseRes.distribution.hasCappedChapter).toBe(true);
        expect(denseRes.distribution.chapters[499]).toMatchObject({
            chapterId: "500",
            count: 5000,
            capped: true,
        });
        // 第 1,000 章（下标 999）依然有完整准确的非零计数，证明没有任何全局 10,000 上限截断后半本书！
        expect(denseRes.distribution.chapters[999]!.chapterId).toBe("1000");
        expect(denseRes.distribution.chapters[999]!.count).toBeGreaterThan(50);
        expect(denseRes.hits).toHaveLength(100);
        expect(denseRes.nextCursor).not.toBeNull();

        // 5. 点击热力条第 950 章直跳物化（无需翻前 949 章）。
        const jumpT0 = performance.now();
        const jumpRes = await engine.search(
            {query: "苏清寒", jumpToChapterId: "950"},
            "bench-client",
            new AbortController().signal,
        );
        const jumpMs = performance.now() - jumpT0;
        expect(jumpRes.ok).toBe(true);
        if (jumpRes.ok) {
            expect(jumpRes.hits[0]!.meta).toMatchObject({
                kind: "chapter",
                chapterId: "950",
                chapterNumber: 950,
            });
        }

        // 6. 分片让出与 AbortSignal 取消：预先调度的 setImmediate 在首个分片让出点触发 abort，扫描在下一个分片边界立即退出。
        const cancelController = new AbortController();
        setImmediate(() => cancelController.abort());
        const cancelT0 = performance.now();
        const cancelled = await engine.search({query: "道"}, "bench-client", cancelController.signal);
        const cancelMs = performance.now() - cancelT0;
        expect(cancelled.ok).toBe(true);
        if (cancelled.ok) {
            expect(cancelled.distribution.countsComplete).toBe(false);
            expect(cancelled.distribution.chapters.length).toBeLessThan(1000);
        }

        console.info(
            `[search-benchmark 1000ch/${String(totalGeneratedChars)} chars] cold=${coldMs.toFixed(1)}ms hotP50=${hotNameP50.toFixed(2)}ms hotP95=${hotNameP95.toFixed(2)}ms quote=${hotQuoteMs.toFixed(2)}ms punctRe2=${hotPunctMs.toFixed(2)}ms dense100k=${denseMs.toFixed(2)}ms jump950=${jumpMs.toFixed(2)}ms cancelYield=${cancelMs.toFixed(2)}ms`,
        );

        // 宽松工程护栏（避免宿主机并行编译负载波动误报，同时确保热查处于十毫秒量级）。
        expect(hotNameP50).toBeLessThan(200);
    }, 60_000);
});
