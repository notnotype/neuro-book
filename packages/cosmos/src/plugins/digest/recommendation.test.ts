/**
 * Phase 2 智能推荐流引擎全链路测试：
 * - 批量语义富化（模型成功 + 缓存命中不重复调用 + 畸形响应容错 + 无模型启发式降级 + 画像变更失效）
 * - 跨源事件聚类（去参 URL 匹配 + 标题/实体重叠 + 主卡选取 + 折叠去重 + 精读多视角 + 与 QQ topic_pulse 零破坏）
 * - 全链路显隐式行为闭环（阅读完成度/秒关/摘录/曝光疲劳/多维度少看与撤销/双周期半衰期衰减/producer_id 记账/写入 PROFILE.md）
 * - 多路召回 + 六因子可解释评分 + MMR 打散（同源/同作者不连出、Top 10 同源 ≤ 2、视野探索位注入）+ 4 种排序视图与 hideRead/refreshSeed
 */

import {afterEach, describe, expect, setDefaultTimeout, test} from "bun:test";
import {Database} from "bun:sqlite";
import {mkdirSync, readFileSync, writeFileSync} from "node:fs";
import {join} from "node:path";

import {startFakeFeedServer} from "cosmos/server/testing/fake-feed-server";
import type {FakeFeedServer} from "cosmos/server/testing/fake-feed-server";
import {startFakeLlm} from "cosmos/server/testing/fake-llm-server";
import type {FakeLlmServer} from "cosmos/server/testing/fake-llm-server";
import {ManualClock} from "cosmos/server/testing/manual-clock";
import {seedRssSource} from "cosmos/server/testing/seed";
import {startTestApp} from "cosmos/server/testing/test-app";
import type {TestApp} from "cosmos/server/testing/test-app";
import {parseProfile, renderProfile} from "cosmos/shared/profile-doc";

import type {
    DeepArticleCard,
    DeepReadView,
    FeedCard,
    FeedView,
    RecommendationOverviewView,
    RecommendationRecomputeStats,
} from "./shared/contracts";

const PLUGIN = "cosmos.digest";
const START = Date.parse("2026-12-18T08:00:00.000Z");
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

setDefaultTimeout(30_000);

const cleanups: Array<() => void | Promise<void>> = [];
afterEach(async () => {
    while (cleanups.length > 0) await cleanups.pop()!();
});

interface TestBed {
    readonly app: TestApp;
    readonly feeds: FakeFeedServer;
    readonly llm: FakeLlmServer;
    readonly clock: ManualClock;
}

async function boot(options: {readonly model?: boolean; readonly profileDomains?: readonly string[]; readonly autoEnrich?: boolean} = {}): Promise<TestBed> {
    const llm = startFakeLlm();
    cleanups.push(() => llm.stop());
    const feeds = startFakeFeedServer();
    cleanups.push(() => feeds.stop());
    const clock = new ManualClock(START);
    const app = await startTestApp({
        clock,
        settings: {
            "digest.recommendation.autoEnrich": options.autoEnrich ?? false,
            ...(options.model === false ? {} : {"agent.model": {baseUrl: llm.baseUrl, modelId: "fast-tagger", keyless: true}}),
        },
    });
    cleanups.push(() => app.stop());
    if (options.profileDomains !== undefined) {
        mkdirSync(join(app.stateRoot, "memory"), {recursive: true});
        writeFileSync(
            join(app.stateRoot, "memory", "PROFILE.md"),
            renderProfile({domains: options.profileDomains, sourceTypes: [], microApps: [], configSummary: []}),
        );
    }
    return {app, feeds, llm, clock};
}

const articles = (cards: readonly FeedCard[]): DeepArticleCard[] =>
    cards.filter((card): card is DeepArticleCard => card.kind === "deep_article");

function withWritableDb(app: TestApp, fn: (db: Database) => void): void {
    const db = new Database(join(app.stateRoot, "cosmos.sqlite"));
    db.exec("PRAGMA busy_timeout = 5000");
    db.exec("PRAGMA foreign_keys = ON");
    try {
        db.transaction(() => fn(db))();
    } finally {
        db.close(false);
    }
}

function insertDirectItem(
    app: TestApp,
    input: {
        readonly id: string;
        readonly sourceId: string;
        readonly sourceName: string;
        readonly sourceKind: "rss" | "bilibili" | "x" | "qq_group";
        readonly title: string;
        readonly summary?: string;
        readonly contentText: string;
        readonly webUrl?: string | null;
        readonly authorName?: string | null;
        readonly authorHandle?: string | null;
        readonly publishedAt: number;
        readonly signalScore?: number;
    },
): void {
    withWritableDb(app, (db) => {
        db.query(
            `INSERT OR IGNORE INTO sources (id, name, kind, enabled, created_at, updated_at)
             VALUES (?, ?, ?, 1, ?, ?)`,
        ).run(input.sourceId, input.sourceName, input.sourceKind, input.publishedAt, input.publishedAt);
        db.query(
            `INSERT INTO items (
                id, source_id, external_key, content_fingerprint, source_kind, content_kind,
                title, summary, content_text, web_url, author_name, author_handle,
                signal_score, signal_flags_json, published_at, captured_at, updated_at
            ) VALUES (?, ?, ?, ?, ?, 'article', ?, ?, ?, ?, ?, ?, ?, '[]', ?, ?, ?)`,
        ).run(
            input.id,
            input.sourceId,
            `ext:${input.id}`,
            `fp:${input.id}`,
            input.sourceKind,
            input.title,
            input.summary ?? null,
            input.contentText,
            input.webUrl ?? null,
            input.authorName ?? null,
            input.authorHandle ?? null,
            input.signalScore ?? 0,
            input.publishedAt,
            input.publishedAt,
            input.publishedAt,
        );
    });
}

describe("Phase 2 后台语义富化流水线", () => {
    test("批量 LLM 语义打标落库并按 content_fingerprint + profile_hash 缓存；画像变更后重新触发", async () => {
        const {app, feeds, llm} = await boot({profileDomains: ["AI 算力"]});
        await seedRssSource(app, feeds, {
            name: "SemiAnalysis",
            path: "/semi.xml",
            items: [
                {guid: "s1", title: "Blackwell GB200 液冷架构演进", description: "拆解 120kW 单柜散热与快接头测试。"},
            ],
        });
        const itemId = app.sqlite().query<{id: string}, []>("SELECT id FROM items LIMIT 1").get()!.id;

        llm.enqueue({
            text: JSON.stringify({
                items: [{
                    itemId,
                    topics: ["AI 算力", "液冷", "Blackwell"],
                    entities: ["NVIDIA", "Blackwell", "GB200"],
                    contentFormat: "deep_article",
                    densityScore: 9.2,
                    semanticScore: 94,
                    reason: "深入拆解 GB200 机柜散热工程细节，与你关注的 AI 算力高度契合",
                }],
            }),
        });

        const first = await app.api<{stats: RecommendationRecomputeStats}>(PLUGIN, "POST", "/recommendation/recompute", {});
        expect(first.status).toBe(200);
        expect(first.body.stats.llmCount).toBe(1);
        expect(first.body.stats.heuristicCount).toBe(0);
        expect(llm.requests).toHaveLength(1);

        // 首页直接读缓存，不触发额外模型调用
        const feedRes = await app.api<FeedView>(PLUGIN, "GET", "/feed?limit=10");
        const [card] = articles(feedRes.body.cards);
        expect(card!.topics).toEqual(["AI 算力", "液冷", "Blackwell"]);
        expect(card!.reasons[0]).toContain("GB200");
        expect(card!.scoreBreakdown).toBeDefined();
        expect(llm.requests).toHaveLength(1);

        // 再次调用 recompute：命中指纹 + 画像哈希缓存，0 次模型调用
        const second = await app.api<{stats: RecommendationRecomputeStats}>(PLUGIN, "POST", "/recommendation/recompute", {});
        expect(second.body.stats.enrichedCount).toBe(0);
        expect(llm.requests).toHaveLength(1);

        // 追加画像领域导致 profile_hash 变更 -> 下一次 recompute 重新打标
        const added = await app.api<{ok: boolean; added: boolean; domains: string[]}>(PLUGIN, "POST", "/profile/topics", {topic: "系统架构"});
        expect(added.status).toBe(200);
        expect(added.body.added).toBe(true);
        expect(parseProfile(readFileSync(join(app.stateRoot, "memory", "PROFILE.md"), "utf8")).domains).toContain("系统架构");

        llm.enqueue({
            text: JSON.stringify({
                items: [{
                    itemId,
                    topics: ["AI 算力", "系统架构"],
                    entities: ["NVIDIA", "GB200"],
                    contentFormat: "deep_article",
                    densityScore: 9.0,
                    semanticScore: 96,
                    reason: "更新后的画像匹配说明",
                }],
            }),
        });
        const third = await app.api<{stats: RecommendationRecomputeStats}>(PLUGIN, "POST", "/recommendation/recompute", {});
        expect(third.body.stats.llmCount).toBe(1);
        expect(llm.requests).toHaveLength(2);
    });

    test("畸形 LLM 响应与无模型环境均无损降级为本地启发式引擎（model_id = 'heuristic'）", async () => {
        // 1. 畸形响应容错降级
        const malformedBed = await boot({profileDomains: ["SQLite"]});
        insertDirectItem(malformedBed.app, {
            id: "item_malformed",
            sourceId: "src_1",
            sourceName: "DB Blog",
            sourceKind: "rss",
            title: "SQLite WAL 性能基准与 FTS5 实践",
            contentText: "深入测试 SQLite WAL 并发性能，包含代码示例：\n```sql\nPRAGMA journal_mode = WAL;\n```\n吞吐提升 45%，延迟降低 12ms。".repeat(8),
            publishedAt: START - HOUR,
        });
        malformedBed.llm.enqueue({text: "这不是合法的 JSON 输出！！！"});
        const res1 = await malformedBed.app.api<{stats: RecommendationRecomputeStats}>(PLUGIN, "POST", "/recommendation/recompute", {});
        expect(res1.status).toBe(200);
        expect(res1.body.stats.heuristicCount).toBe(1);
        expect(res1.body.stats.llmCount).toBe(0);
        const row1 = malformedBed.app.sqlite().query<{model_id: string; density_score: number; semantic_score: number}, [string]>(
            "SELECT model_id, density_score, semantic_score FROM item_enrichments WHERE item_id = ?",
        ).get("item_malformed");
        expect(row1?.model_id).toBe("heuristic");
        expect(row1!.density_score).toBeGreaterThanOrEqual(6);
        expect(row1!.semantic_score).toBeGreaterThan(50);

        // 2. 完全无模型配置时离线启发式正常运行
        const noModelBed = await boot({model: false, profileDomains: ["Rust"]});
        insertDirectItem(noModelBed.app, {
            id: "item_offline",
            sourceId: "src_2",
            sourceName: "Rust Weekly",
            sourceKind: "rss",
            title: "Rust 异步运行时零拷贝调度",
            contentText: "介绍 Rust tokio 与 io_uring 在高并发场景下的零拷贝调度方案。".repeat(12),
            webUrl: "https://github.com/tokio-rs/tokio",
            publishedAt: START - 2 * HOUR,
        });
        const res2 = await noModelBed.app.api<{stats: RecommendationRecomputeStats}>(PLUGIN, "POST", "/recommendation/recompute", {});
        expect(res2.status).toBe(200);
        expect(res2.body.stats.heuristicCount).toBe(1);
        const row2 = noModelBed.app.sqlite().query<{model_id: string; content_format: string}, [string]>(
            "SELECT model_id, content_format FROM item_enrichments WHERE item_id = ?",
        ).get("item_offline");
        expect(row2).toEqual({model_id: "heuristic", content_format: "open_source"});
    });
});

describe("Phase 2B 跨源事件聚类与多视角精读", () => {
    test("去参同 URL 与跨平台同实体事件自动归簇、选高密度主卡折叠去重，精读返回多视角列表且不破坏 topic_pulse", async () => {
        const {app} = await boot({model: false, profileDomains: ["AI 算力"]});

        // 写入一条已有 QQ topic_pulse，验证聚类刷新绝不误删它
        withWritableDb(app, (db) => {
            db.query(
                `INSERT INTO stories (id, title, summary, kind, latest_activity_at, created_at, updated_at)
                 VALUES ('topic_keep_me', '保留的 QQ 话题', '群聊热议', 'topic_pulse', ?, ?, ?)`,
            ).run(START, START, START);
        });

        // 簇 A：规范化去参 URL 相同（RSS 长文 + X 短转发），应归簇并选 RSS 长文为主卡
        insertDirectItem(app, {
            id: "item_url_rss",
            sourceId: "src_rss_a",
            sourceName: "DeepTech RSS",
            sourceKind: "rss",
            title: "DeepSeek R2 推理引擎深度剖析",
            summary: "详细测试长上下文吞吐与 KV Cache 压缩比。",
            contentText: "全文深度实测 DeepSeek R2 推理内核与 MLA 缓存优化，实测 128k 上下文吞吐提升 2.4 倍，内存占用下降 48%。\n```python\nprint('benchmark')\n```".repeat(12),
            webUrl: "https://www.deeptech.example/posts/r2-analysis?utm_source=rss&utm_medium=feed#top",
            publishedAt: START - 2 * HOUR,
        });
        insertDirectItem(app, {
            id: "item_url_x",
            sourceId: "src_x_a",
            sourceName: "X Following",
            sourceKind: "x",
            title: "转发这篇 R2 拆解太硬核了",
            contentText: "强烈推荐看下这篇 DeepSeek R2 推理基准测试。",
            webUrl: "https://deeptech.example/posts/r2-analysis/?s=20&t=xyz",
            authorName: "InfraWatcher",
            authorHandle: "@infrawatcher",
            publishedAt: START - HOUR,
        });

        // 簇 B：不同 URL 但共享核心实体 + 相似标题（RSS + B站视频），应归簇
        insertDirectItem(app, {
            id: "item_ent_rss",
            sourceId: "src_rss_b",
            sourceName: "SemiAnalysis",
            sourceKind: "rss",
            title: "NVIDIA Blackwell GB200 液冷机柜 UQD 快接头供应链复盘",
            summary: "分析 GB200 液冷歧管与 UQD 双源认证进展。",
            contentText: "NVIDIA Blackwell GB200 液冷机柜 UQD 快接头进入二供小批量导入阶段，单柜功耗 120kW 测试通过率升至 92%。".repeat(15),
            webUrl: "https://semi.example/blackwell-uqd",
            publishedAt: START - 3 * HOUR,
        });
        insertDirectItem(app, {
            id: "item_ent_bili",
            sourceId: "src_bili_b",
            sourceName: "B站推荐",
            sourceKind: "bilibili",
            title: "视频拆解 NVIDIA Blackwell GB200 液冷机柜 UQD 快接头供应链",
            summary: "15 分钟带你看完 GB200 液冷机柜结构。",
            contentText: "本期视频实拍 NVIDIA Blackwell GB200 液冷机柜与 UQD 快接头实测拆解。",
            webUrl: "https://www.bilibili.com/video/BV1testcluster",
            authorName: "极客硬件拆解",
            publishedAt: START - 90 * 60_000,
        });

        // 独立条目（不应被误聚）
        insertDirectItem(app, {
            id: "item_solo",
            sourceId: "src_rss_c",
            sourceName: "咖啡周刊",
            sourceKind: "rss",
            title: "巴拿马瑰夏手冲水温实验",
            contentText: "比较 88℃ 与 92℃ 手冲萃取风味差异。",
            webUrl: "https://coffee.example/geisha",
            publishedAt: START - 4 * HOUR,
        });

        const recomputed = await app.api<{stats: RecommendationRecomputeStats}>(PLUGIN, "POST", "/recommendation/recompute", {});
        expect(recomputed.status).toBe(200);
        expect(recomputed.body.stats.clusteredStories).toBe(2);
        expect(recomputed.body.stats.clusteredItems).toBe(4);

        // 原有 topic_pulse 完好无损
        expect(app.sqlite().query<{id: string}, []>("SELECT id FROM stories WHERE id = 'topic_keep_me'").get()?.id).toBe("topic_keep_me");

        // 首页推荐流：5 条原始数据折叠成 3 张主卡，同事件不再重复刷屏
        const feedRes = await app.api<FeedView>(PLUGIN, "GET", "/feed?limit=20&mode=hot");
        const list = articles(feedRes.body.cards);
        expect(list.map((card) => card.itemId)).not.toContain("item_url_x");
        expect(list.map((card) => card.itemId)).not.toContain("item_ent_bili");
        expect(list).toHaveLength(3);

        // hot 模式下两个跨源聚类卡排在最前，独立咖啡条目排最后
        expect(list[2]!.itemId).toBe("item_solo");
        const blackwellCard = list.find((card) => card.itemId === "item_ent_rss")!;
        expect(blackwellCard.cluster).toBeDefined();
        expect(blackwellCard.cluster!.count).toBe(2);
        expect([...blackwellCard.cluster!.sourceKinds].sort()).toEqual(["bilibili", "rss"]);
        expect(blackwellCard.cluster!.siblings[0]!.itemId).toBe("item_ent_bili");

        // 精读主卡与副视角均返回同簇其它视角，支持浮岛内无缝切换
        const leadRead = await app.api<DeepReadView>(PLUGIN, "GET", "/items/item_ent_rss");
        expect(leadRead.status).toBe(200);
        expect(leadRead.body.cluster?.siblings.map((s) => s.itemId)).toEqual(["item_ent_bili"]);
        const biliRead = await app.api<DeepReadView>(PLUGIN, "GET", "/items/item_ent_bili");
        expect(biliRead.status).toBe(200);
        expect(biliRead.body.cluster?.siblings.map((s) => s.itemId)).toEqual(["item_ent_rss"]);
    });
});

describe("Phase 2 全链路行为闭环、双周期衰减与设置调教", () => {
    test("显隐式信号写入 producer_id、双周期半衰期衰减、多维度少看/屏蔽与恢复、隐藏已读", async () => {
        const {app, clock} = await boot({model: false, profileDomains: []});

        insertDirectItem(app, {
            id: "item_a",
            sourceId: "src_a",
            sourceName: "内核周报",
            sourceKind: "rss",
            title: "Linux eBPF 零拷贝网络栈优化",
            contentText: "详细剖析 eBPF XDP 在高吞吐网关中的零拷贝数据包路径。".repeat(15),
            authorName: "Alice",
            publishedAt: START - HOUR,
        });
        insertDirectItem(app, {
            id: "item_b",
            sourceId: "src_b",
            sourceName: "前端手记",
            sourceKind: "rss",
            title: "CSS 容器查询与纸墨排版细节",
            contentText: "探讨现代 CSS 容器查询与中文字体排版。".repeat(10),
            authorName: "Bob",
            publishedAt: START - 2 * HOUR,
        });

        await app.api(PLUGIN, "POST", "/recommendation/recompute", {});

        // 上报阅读完成度（>= 60%）+ 摘录 + 秒关 + 曝光
        const evRes = await app.api<{ok: boolean; recorded: number}>(PLUGIN, "POST", "/events", {
            events: [
                {itemId: "item_a", eventType: "open"},
                {itemId: "item_a", eventType: "read_progress", dwellMs: 52_000, scrollRatio: 0.78},
                {itemId: "item_a", eventType: "excerpt"},
                {itemId: "item_b", eventType: "read_progress", dwellMs: 2_400, scrollRatio: 0.08},
                {itemId: "item_b", eventType: "impression"},
            ],
        });
        expect(evRes.status).toBe(201);
        expect(evRes.body.recorded).toBe(5);

        // 验证 user_events 完整记录 producer_id，且短停留低滚动自动识别为 quick_bounce
        const events = app.sqlite().query<{event_type: string; producer_id: string; weight_delta: number}, []>(
            "SELECT event_type, producer_id, weight_delta FROM user_events ORDER BY rowid ASC",
        ).all();
        expect(events.every((row) => row.producer_id.trim() !== "")).toBe(true);
        expect(events.map((row) => row.event_type)).toEqual(["open", "read_progress", "excerpt", "quick_bounce", "impression"]);
        expect(events[1]!.weight_delta).toBe(2.5);
        expect(events[2]!.weight_delta).toBe(5);
        expect(events[3]!.weight_delta).toBe(-0.5);

        // hideRead=1 隐藏已读的 item_a，保留未读的 item_b
        const allFeed = articles((await app.api<FeedView>(PLUGIN, "GET", "/feed?limit=10")).body.cards);
        expect(allFeed.find((c) => c.itemId === "item_a")?.isRead).toBe(true);
        const unreadFeed = articles((await app.api<FeedView>(PLUGIN, "GET", "/feed?limit=10&hideRead=1")).body.cards);
        expect(unreadFeed.map((c) => c.itemId)).toEqual(["item_b"]);

        // 双周期衰减验证：推进 3 天后短期分严格减半，长期分仍保留约 93%
        const beforeDecay = (await app.api<RecommendationOverviewView>(PLUGIN, "GET", "/recommendation/overview")).body;
        expect(beforeDecay.longTermTopics.length).toBeGreaterThan(0);
        const trackedTopic = beforeDecay.longTermTopics[0]!;
        clock.advance(3 * DAY);
        const after3Days = (await app.api<RecommendationOverviewView>(PLUGIN, "GET", "/recommendation/overview")).body;
        const decayed = after3Days.longTermTopics.find((entry) => entry.key === trackedTopic.key)!;
        expect(decayed.shortScore).toBeCloseTo(trackedTopic.shortScore * 0.5, 1);
        expect(decayed.longScore).toBeGreaterThan(trackedTopic.longScore * 0.9);

        // 少看此作者（Bob）-> item_b 立即被屏蔽；撤销或设置中恢复后重新出现
        const muteAuthor = await app.api<{feedbackId: string}>(PLUGIN, "POST", "/feedback", {
            itemId: "item_b",
            signal: "less",
            scope: "author",
            targetValue: "Bob",
        });
        expect(muteAuthor.status).toBe(201);
        expect(articles((await app.api<FeedView>(PLUGIN, "GET", "/feed?limit=10")).body.cards).map((c) => c.itemId)).not.toContain("item_b");

        const overviewMuted = (await app.api<RecommendationOverviewView>(PLUGIN, "GET", "/recommendation/overview")).body;
        expect(overviewMuted.mutedEntries.some((entry) => entry.kind === "author" && entry.key === "bob")).toBe(true);

        // 设置中心一键解除屏蔽
        const unmuted = await app.api<{restored: boolean}>(PLUGIN, "POST", "/recommendation/interests/unmute", {kind: "author", key: "bob"});
        expect(unmuted.body.restored).toBe(true);
        expect(articles((await app.api<FeedView>(PLUGIN, "GET", "/feed?limit=10")).body.cards).map((c) => c.itemId)).toContain("item_b");

        // 设置中心一键删除学偏的兴趣标签 & 持久化配置
        const deleted = await app.api<{removed: boolean}>(PLUGIN, "DELETE", `/recommendation/interests/topic/${encodeURIComponent(trackedTopic.key)}`);
        expect(deleted.body.removed).toBe(true);

        const cfgRes = await app.api<{config: {explorationRatio: number; enrichmentRole: string; autoEnrich: boolean}}>(
            PLUGIN,
            "PUT",
            "/recommendation/config",
            {explorationRatio: 0.25, enrichmentRole: "tiny", autoEnrich: false},
        );
        expect(cfgRes.status).toBe(200);
        expect(cfgRes.body.config).toEqual({explorationRatio: 0.25, enrichmentRole: "tiny", autoEnrich: false});
    });
});

describe("Phase 2 多路召回、MMR 多样性打散、视野探索与 4 种排序视图", () => {
    test("recommended 模式下同源/同作者绝不连续出现、Top 10 同源不超过 2 条、精准插入视野探索卡，并支持 latest/deep/hot/refreshSeed", async () => {
        const {app} = await boot({model: false, profileDomains: ["液冷"]});
        // 配置探索比例 25%（每 4 条穿插 1 条高密度圈外探索卡）
        await app.api(PLUGIN, "PUT", "/recommendation/config", {explorationRatio: 0.25});

        // 构造 4 条来自同一高分来源 src_heavy（同一作者）的不同液冷主题报道，验证 MMR 强制打散 + Top 10 上限 2 条
        const heavyStories = [
            {title: "液冷 CDU 屏蔽泵轴承寿命评估", body: "探讨数据中心液冷 CDU 离心泵的连续运行 MTBF 指标。"},
            {title: "浸没式氟化液介电常数对比实验", body: "比较单相与两相浸没液冷方案的介电损耗与挥发率。"},
            {title: "微通道铜冷板真空钎焊良率提升", body: "解析高密 GPU 液冷冷板的焊缝检测与压降控制方法。"},
            {title: "机房二次侧乙二醇防腐蚀添加剂配方", body: "记录液冷二次侧环路长期运行的电导率与微生物抑制。"},
        ];
        heavyStories.forEach((story, idx) => {
            insertDirectItem(app, {
                id: `item_heavy_${String(idx + 1)}`,
                sourceId: "src_heavy",
                sourceName: "液冷快讯",
                sourceKind: "rss",
                title: story.title,
                contentText: `${story.body}`.repeat(6),
                authorName: "HeavyAuthor",
                publishedAt: START - (idx + 1) * 10 * 60_000,
                signalScore: 0.9,
            });
        });
        // 另外 6 个不同来源/平台、不同子主题的液冷条目（加上 4 条重源 + 2 条圈外探索共 12 条，验证 Top 10 严格打散）
        const platforms: Array<{id: string; kind: "rss" | "bilibili" | "x"; name: string; author: string; title: string; body: string; len: number}> = [
            {id: "item_div_1", kind: "bilibili", name: "B站硬件", author: "UP_A", title: "液冷机柜热插拔盲插接口拆解", body: "实拍盲插结构与 O 型密封圈耐磨性测试。", len: 1200},
            {id: "item_div_2", kind: "x", name: "X 算力圈", author: "X_B", title: "海外超算中心液冷余热供暖账单", body: "北欧算力集群将液冷废热接入市政暖气的能耗测算。", len: 700},
            {id: "item_div_3", kind: "rss", name: "工程周刊", author: "Ed_C", title: "液冷机房漏液光纤传感布线指南", body: "介绍分布式测温光纤在液冷管廊中的毫秒级告警定位。", len: 2600},
            {id: "item_div_4", kind: "rss", name: "散热实验室", author: "Lab_D", title: "闭式冷却塔在液冷干旱地区节水实践", body: "对比干冷器与闭式塔在西北算力枢纽的 WUE 表现。", len: 1600},
            {id: "item_div_5", kind: "bilibili", name: "B站极客", author: "UP_G", title: "液冷服务器主管道流量平衡阀调校", body: "演示多分支管网压差平衡阀的现场调试流程。", len: 1100},
            {id: "item_div_6", kind: "x", name: "X 机房观察", author: "X_H", title: "高密液冷机柜地板承重与抗震改造", body: "讨论单柜超过 1.5 吨后的机房钢结构加固成本。", len: 800},
        ];
        platforms.forEach((p, idx) => {
            insertDirectItem(app, {
                id: p.id,
                sourceId: `src_${p.id}`,
                sourceName: p.name,
                sourceKind: p.kind,
                title: p.title,
                contentText: `${p.body}\n\`\`\`ts\nconst x = 1;\n\`\`\`\n数据点：98%、120kW、14ms。`.repeat(Math.ceil(p.len / 80)),
                authorName: p.author,
                publishedAt: START - (idx + 2) * HOUR,
            });
        });

        // 2 条高信息密度但不在「液冷」画像圈层的视野探索候选
        insertDirectItem(app, {
            id: "item_explore_1",
            sourceId: "src_explore_1",
            sourceName: "分布式数据库年鉴",
            sourceKind: "rss",
            title: "Raft 共识日志压缩与线性一致性形式化验证",
            contentText: "详细推导 Raft Snapshot 截断边界与 TLA+ 不变量验证。\n```tla\nInvariant == TypeOK /\\ ElectionSafety\n```\n吞吐 120000 ops/s，p99 4.2ms，恢复耗时 180ms。".repeat(22),
            authorName: "Prof_E",
            publishedAt: START - 3 * HOUR,
        });
        insertDirectItem(app, {
            id: "item_explore_2",
            sourceId: "src_explore_2",
            sourceName: "编译器笔记",
            sourceKind: "rss",
            title: "寄存器分配图着色算法与 SSA 形式优化",
            contentText: "剖析线性扫描与 Chaitin-Briggs 图着色在即时编译中的性能权衡。\n```c\nint alloc(Graph *g);\n```\n编译耗时减少 38%，指令数下降 12%。".repeat(20),
            authorName: "Prof_F",
            publishedAt: START - 5 * HOUR,
        });

        await app.api(PLUGIN, "POST", "/recommendation/recompute", {});

        const recFeed = articles((await app.api<FeedView>(PLUGIN, "GET", "/feed?limit=10&mode=recommended")).body.cards);
        expect(recFeed).toHaveLength(10);

        // 1. 同来源与同作者绝不连续出现
        for (let i = 1; i < recFeed.length; i += 1) {
            expect(recFeed[i]!.sourceName).not.toBe(recFeed[i - 1]!.sourceName);
            if (recFeed[i]!.authorName && recFeed[i - 1]!.authorName) {
                expect(recFeed[i]!.authorName).not.toBe(recFeed[i - 1]!.authorName);
            }
        }
        // 2. Top 10 内同来源不超过 2 条（4 条 src_heavy 最多保留 2 条进 Top 10）
        const heavyCount = recFeed.filter((card) => card.sourceName === "液冷快讯").length;
        expect(heavyCount).toBeLessThanOrEqual(2);
        // 3. 视野探索位成功穿插高密度圈外探索卡
        expect(recFeed.some((card) => card.isExploration === true)).toBe(true);

        // 4. latest 视图严格按发布时间倒序（最早发布的 item_heavy_1 排第一）
        const latestFeed = articles((await app.api<FeedView>(PLUGIN, "GET", "/feed?limit=10&mode=latest")).body.cards);
        expect(latestFeed[0]!.itemId).toBe("item_heavy_1");

        // 5. deep 视图高密度长文靠前
        const deepFeed = articles((await app.api<FeedView>(PLUGIN, "GET", "/feed?limit=10&mode=deep")).body.cards);
        expect(["item_explore_1", "item_explore_2", "item_div_3"]).toContain(deepFeed[0]!.itemId);

        // 6. 换一批（refreshSeed）+ 曝光疲劳：对当前头版前 2 条上报曝光并递增 refreshSeed
        await app.api(PLUGIN, "POST", "/events", {
            events: recFeed.slice(0, 2).map((card) => ({itemId: card.itemId, eventType: "impression" as const})),
        });
        const shuffled = articles((await app.api<FeedView>(PLUGIN, "GET", "/feed?limit=10&mode=recommended&refreshSeed=3")).body.cards);
        expect(shuffled.map((c) => c.itemId)).not.toEqual(recFeed.map((c) => c.itemId));
    });
});
