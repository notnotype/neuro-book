import { describe, expect, it } from "bun:test";
import { createRequire } from "node:module";
import {
    buildQimaoChapterCdpExtractScript,
    buildQimaoRankCdpExtractScript,
    createQimaoProvider,
    QIMAO_BOARDS,
    QIMAO_METRICS,
    QIMAO_SOURCE_REGISTRATION,
    type TolerantHttpFetcher,
    type TolerantHttpResponse,
} from "./index";

const FIXED_NOW = 1_798_275_000_000;

function makeTlsHtmlResponse(url: string, html: string, status = 200): TolerantHttpResponse {
    const body = new TextEncoder().encode(html);
    return {
        status,
        statusText: status === 200 ? "OK" : "ERR",
        headers: { "content-type": "text/html; charset=utf-8" },
        setCookies: [],
        body,
        text: html,
        finalUrl: url,
        redirected: false,
    };
}

interface MinimalJsdomInstance {
    readonly window: {
        readonly HTMLElement: { readonly prototype: object };
        eval(script: string): unknown;
        close(): void;
    };
}

const { JSDOM } = createRequire(import.meta.url)("jsdom") as {
    readonly JSDOM: new (
        html: string,
        options?: { readonly url?: string; readonly runScripts?: "outside-only" | "dangerously" },
    ) => MinimalJsdomInstance;
};

function evalInJsdom<T>(html: string, url: string, script: string): T {
    const dom = new JSDOM(html, { url, runScripts: "outside-only" });
    try {
        const win = dom.window;
        Object.defineProperty(win.HTMLElement.prototype, "innerText", {
            configurable: true,
            get(this: { readonly textContent?: string | null }) {
                return this.textContent ?? "";
            },
        });
        return win.eval(script) as T;
    } finally {
        dom.window.close();
    }
}

const QIMAO_LIBRARY_PAGE_1_HTML = `<!DOCTYPE html>
<html>
<head><title>3天内更新-30万以下-连载中-七猫免费小说-七猫中文网</title></head>
<body>
  <div class="sort-tabs">
    <span class="tab-inner active">按点击量</span>
    <span class="tab-inner">最近更新</span>
  </div>
  <ul class="shuku-list">
    <li class="qm-cover-text-item">
      <img data-src="https://cdn.qimao.com/cover/195958.jpg" />
      <div class="s-tit"><a href="/shuku/195958/">九霄剑主</a></div>
      <a class="s-category" href="/shuku/1-2-18-a-a-a-a-click-1/">东方玄幻</a>
      <span class="s-status">连载中</span>
      <span class="s-words-num">18.5万字</span>
      <span class="s-author">孤城剑客</span>
      <span class="s-update-time">第92章 剑开天门</span>
      <p class="s-desc">少年持断剑自北境走出，一剑斩尽世间不平。</p>
    </li>
    <li class="qm-cover-text-item">
      <div class="s-tit"><a href="/shuku/300999/">公文写作实战一本通</a></div>
      <a class="s-category" href="/shuku/3-88-102-a-a-a-a-click-1/">职场社科</a>
      <span class="s-status">连载中</span>
      <span class="s-words-num">12.0万字</span>
      <span class="s-author">星海图书组</span>
      <span class="s-update-time">第五章 通知规范</span>
      <p class="s-desc">出版频道图书，应被自动识别剔除。</p>
    </li>
    <li class="qm-cover-text-item">
      <div class="s-tit"><a href="/shuku/196200/">年代小福妻有空间</a></div>
      <a class="s-category" href="/shuku/2-91-210-a-a-a-a-click-1/">年代现代言情</a>
      <span class="s-status">连载中</span>
      <span class="s-words-num">24.2万字</span>
      <span class="s-author">糖炒栗子</span>
      <span class="s-update-time">第110章 考上大学</span>
      <p class="s-desc">穿回七零年代带灵泉空间发家致富。</p>
    </li>
  </ul>
  <div class="pager">
    <a class="page-btn num active">1</a>
    <a class="page-btn num">2</a>
  </div>
</body>
</html>`;

const QIMAO_RANK_SSR_WITHOUT_HEAT_HTML = `<!DOCTYPE html>
<html>
<head><title>免费小说排行榜-七猫免费小说排行榜-大热榜-七猫中文网</title></head>
<body>
  <ul class="rank-list">
    <li>
      <span class="num">1</span>
      <div class="s-tit"><a href="/shuku/195958/">盖世神医</a></div>
      <span class="s-author">狐颜乱语</span>
      <a href="/shuku/1-1-10-a-a-a-a-click-1/">都市</a>
      <a href="/shuku/1-1-11-a-a-a-a-click-1/">都市高手</a>
      <span>连载中</span>
      <span>216.4万字</span>
      <p class="s-desc">叶秋下山履行婚约，一手银针医尽天下疑难。 飙升 3 名</p>
      <a href="/shuku/195958-1794085970/">最近更新 第1024章 风起云涌</a>
    </li>
    <li>
      <span class="num">2</span>
      <div class="s-tit"><a href="/shuku/195960/">寒门宰相</a></div>
      <span class="s-author">南山居士</span>
      <a href="/shuku/1-4-30-a-a-a-a-click-1/">历史</a>
      <a href="/shuku/1-4-31-a-a-a-a-click-1/">架空历史</a>
      <span>已完结</span>
      <span>310.0万字</span>
      <p class="s-desc">寒门庶子科举入仕，一步步权倾朝野。</p>
    </li>
  </ul>
</body>
</html>`;

const QIMAO_RANK_CDP_HYDRATED_HTML = `<!DOCTYPE html>
<html>
<head><title>免费小说排行榜-大热榜</title></head>
<body>
  <div class="qm-switch-tab"><span class="item active">男生榜</span></div>
  <div class="child-tabs"><span class="child-tabs-item menu-tab active">大热榜</span></div>
  <div class="date-type-tabs"><span class="tab active">日榜</span></div>
  <ul class="rank-list">
    <li>
      <span class="num">1</span>
      <div class="s-tit"><a href="/shuku/195958/">盖世神医</a></div>
      <span class="s-author">狐颜乱语</span>
      <span class="s-category">都市</span>
      <span class="s-category">都市高手</span>
      <span>连载中</span>
      <span>216.4万字</span>
      <span class="heat">109.5 万 热度 \uE64B</span>
      <span class="s-update">最近更新 第1024章 风起云涌</span>
      <p class="s-desc">叶秋下山履行婚约。</p>
    </li>
  </ul>
</body>
</html>`;

const QIMAO_DETAIL_WITH_REVIEWS_HTML = `<!DOCTYPE html>
<html>
<head><title>盖世神医免费阅读-叶秋-作者-狐颜乱语作品-七猫中文网</title></head>
<body>
  <div class="book-header">
    <h1>盖世神医</h1>
    <span class="author-name">狐颜乱语 著</span>
    <span class="book-score">9.4</span>
    <span>3.2万人评分</span>
    <a href="/shuku/1-1-10-a-a-a-a-click-1/">都市</a>
    <a href="/shuku/1-1-11-a-a-a-a-click-1/">都市高手</a>
    <span class="tag">神医</span>
    <span class="tag">高手下山</span>
    <span>连载中</span>
    <span>216.4万字</span>
    <span>109.5万热度</span>
    <img class="book-cover" src="https://cdn.qimao.com/cover/195958.jpg" />
    <div class="book-intro">叶秋下山履行婚约，银针渡人，铁拳镇敌！</div>
    <a href="/shuku/195958-1794000001/">第1章 婚书下山</a>
    <a href="/shuku/195958-1794085970/">第1024章 风起云涌</a>
  </div>
  <div class="qm-comment-section">
    <h3>热门书评(186)</h3>
    <div class="qm-comment-item" data-comment-id="qm_c_771">
      <span class="user-nickname">爱看书的老张</span>
      <span class="score" data-score="10">10分</span>
      <span class="read-status">已读至第128章</span>
      <span class="date">2026-12-20</span>
      <p class="comment-content">@清风明月 前120章节奏非常爽快，完全不圣母！加我微信 zhang_reader88 交流书单</p>
      <span class="like-num">96</span>
      <span class="reply-num">12</span>
    </div>
    <div class="qm-comment-item" data-comment-id="qm_c_772">
      <span class="user-nickname">路过书虫</span>
      <span class="stars">★★</span>
      <span class="read-status">读了15章后点评</span>
      <span class="date">2026-12-22</span>
      <p class="comment-content">反派有点套路化，手机 13987654321 勿扰。</p>
      <span class="like-num">3</span>
      <span class="reply-num">1</span>
    </div>
  </div>
</body>
</html>`;

describe("七猫中文网（Qimao）平台描述符与双模适配器", () => {
    it("导出完整的声明式平台注册描述符（RadarSourceRegistration + MetricDescriptor[]）", () => {
        expect(QIMAO_SOURCE_REGISTRATION.platform).toBe("qimao");
        expect(QIMAO_SOURCE_REGISTRATION.displayName).toBe("七猫中文网");
        expect(QIMAO_SOURCE_REGISTRATION.primaryHeatMetric).toBe("heat_score");
        expect(QIMAO_BOARDS.some((b) => b.boardKind === "library_new")).toBe(true);

        expect(QIMAO_METRICS.map((m) => m.key)).toEqual([
            "popularity_heat",
            "rank_pos",
            "word_count",
            "rating_score",
        ]);
        const primary = QIMAO_METRICS.find((m) => m.primary)!;
        expect(primary.key).toBe("popularity_heat");
        expect(primary.nullableInDirectMode).toBe(true);
    });

    it("Mode A 书库筛选页解析 3天内更新·30万字以下·连载中，自动剔除出版物 channelId==='3' 并动态回查主类", async () => {
        const fetcher: TolerantHttpFetcher = async (input) => {
            const url = String(input);
            if (url.includes("/shuku/a-a-a-1-1-a-0-click-1/")) {
                return makeTlsHtmlResponse(url, QIMAO_LIBRARY_PAGE_1_HTML);
            }
            if (url.includes("/shuku/a-91-a-a-a-a-a-click-1/")) {
                return makeTlsHtmlResponse(
                    url,
                    "<html><head><title>年代言情小说-好看的年代言情小说-七猫中文网</title></head><body></body></html>",
                );
            }
            return makeTlsHtmlResponse(url, "", 404);
        };

        const provider = createQimaoProvider({
            tlsFetcher: fetcher,
            defaultClock: () => FIXED_NOW,
        });

        const outcome = await provider.fetchBoard({
            boardId: "qimao:mixed:library_new",
            maxPages: 1,
        });

        expect(outcome.status).toBe("ok");
        if (outcome.status !== "ok") return;
        expect(outcome.modeUsed).toBe("direct");
        expect(outcome.data.excludedNonfictionCount).toBe(1);
        expect(outcome.data.metadata?.["excluded_published_channel_count"]).toBe(1);

        // 出版频道 300999 已被过滤，剩余两本按点击量页序重新编排为 #1、#2
        expect(outcome.data.entries).toHaveLength(2);
        expect(outcome.data.entries[0]!.rankPos).toBe(1);
        expect(outcome.data.entries[0]!.work.platformWorkId).toBe("195958");
        expect(outcome.data.entries[0]!.work.mainCategory).toBe("玄幻");
        expect(outcome.data.entries[0]!.work.wordCount).toBe(185_000);
        expect(outcome.data.entries[0]!.primaryMetric).toBeNull();

        // 未知 mainCategoryId=91 已从分类探针页 <title> 回填为“年代言情”
        expect(outcome.data.entries[1]!.rankPos).toBe(2);
        expect(outcome.data.entries[1]!.work.platformWorkId).toBe("196200");
        expect(outcome.data.entries[1]!.work.mainCategory).toBe("年代言情");
        expect(outcome.data.entries[1]!.work.genderChannel).toBe("female");

        // 翻页采集第 2 页失败时保留第 1 页已采网文并标 partial
        const multiPagePartial = await provider.fetchBoard({
            boardId: "qimao:mixed:library_new",
            maxPages: 2,
        });
        expect(multiPagePartial.status).toBe("partial");
        if (multiPagePartial.status === "partial") {
            expect(multiPagePartial.data.entries).toHaveLength(2);
            expect(multiPagePartial.quality.warnings.some((w) => w.includes("Stopped at library page 2"))).toBe(true);
        }
    });

    it("Mode A 排行榜缺失动态热度值时显式保留 primaryMetric: null + degradeCode: 'partial_missing_heat'", async () => {
        const provider = createQimaoProvider({
            tlsFetcher: async (url) => makeTlsHtmlResponse(String(url), QIMAO_RANK_SSR_WITHOUT_HEAT_HTML),
            defaultClock: () => FIXED_NOW,
        });

        const outcome = await provider.fetchBoard({ boardId: "qimao:male:hot_day" });
        expect(outcome.status).toBe("partial");
        if (outcome.status !== "partial") return;

        expect(outcome.modeUsed).toBe("direct");
        expect(outcome.degradeReason).toBe("partial_missing_heat");
        expect(outcome.data.entries).toHaveLength(2);

        const first = outcome.data.entries[0]!;
        expect(first.rankPos).toBe(1);
        expect(first.primaryMetric).toBeNull();
        expect(first.degradeCode).toBe("partial_missing_heat");
        expect(first.work.popularityHeat).toBeNull();
        expect(first.work.title).toBe("盖世神医");
        expect(first.work.authorRaw).toBe("狐颜乱语");
        expect(first.work.mainCategory).toBe("都市");
        expect(first.work.subCategory).toBe("都市高手");
        expect(first.work.wordCount).toBe(2_164_000);
        // 简介尾部的“飙升 3 名”噪点已被清洗
        expect(first.work.introText).toBe("叶秋下山履行婚约，一手银针医尽天下疑难。");
    });

    it("Mode B CDP 排行榜脚本校验激活 Tab 并精确补齐带 PUA 尾部图标的动态热度值", async () => {
        const provider = createQimaoProvider({
            defaultClock: () => FIXED_NOW,
        });

        const outcome = await provider.fetchBoard(
            { boardId: "qimao:male:hot_day", requireDynamicHeat: true },
            {
                cdp: {
                    async evaluateJson<T>(opts: { url: string; expression: string }) {
                        const value = evalInJsdom<T>(QIMAO_RANK_CDP_HYDRATED_HTML, opts.url, opts.expression);
                        return { ok: true, finalUrl: opts.url, value };
                    },
                },
            },
        );

        expect(outcome.status).toBe("ok");
        if (outcome.status !== "ok") return;
        expect(outcome.modeUsed).toBe("cdp");
        expect(outcome.data.entries).toHaveLength(1);
        expect(outcome.data.entries[0]!.primaryMetric).toBe(1_095_000);
        expect(outcome.data.entries[0]!.work.popularityHeat).toBe(1_095_000);
        expect(outcome.data.entries[0]!.degradeCode).toBeUndefined();

        // 若请求女频榜但浏览器页面仍停留在男生榜 Tab，应拒绝错位数据并报 schema_drift
        const mismatchOutcome = await provider.fetchBoard(
            { boardId: "qimao:female:hot_day" },
            {
                preferMode: "cdp",
                cdp: {
                    async evaluateJson<T>(opts: { url: string; expression: string }) {
                        const value = evalInJsdom<T>(
                            QIMAO_RANK_CDP_HYDRATED_HTML,
                            opts.url,
                            buildQimaoRankCdpExtractScript({ channelTab: "女生榜" }),
                        );
                        return { ok: true, finalUrl: opts.url, value };
                    },
                },
            },
        );
        expect(mismatchOutcome).toMatchObject({
            status: "failed",
            code: "schema_drift",
        });
    });

    it("详情页与热门书评提取星级评分、阅读进度（已读至第 N 章）并执行零 PII 脱敏", async () => {
        const provider = createQimaoProvider({
            tlsFetcher: async (url) => makeTlsHtmlResponse(String(url), QIMAO_DETAIL_WITH_REVIEWS_HTML),
            defaultClock: () => FIXED_NOW,
            defaultLocalSalt: "qimao-test-salt-32bytes",
        });

        const detailRes = await provider.fetchBookDetail("195958");
        expect(detailRes.status).toBe("ok");
        if (detailRes.status !== "ok") return;
        expect(detailRes.data.title).toBe("盖世神医");
        expect(detailRes.data.authorRaw).toBe("狐颜乱语");
        expect(detailRes.data.ratingScore).toBe(9.4);
        expect(detailRes.data.ratingCount).toBe(32_000);
        expect(detailRes.data.popularityHeat).toBe(1_095_000);
        expect(detailRes.data.genderChannel).toBe("male");
        expect(detailRes.data.tags).toEqual(["都市", "都市高手", "神医", "高手下山"]);

        const reviewRes = await provider.fetchBookReviews!({ workId: "195958" });
        expect(reviewRes.status).toBe("ok");
        if (reviewRes.status !== "ok") return;
        expect(reviewRes.data.totalCount).toBe(186);
        expect(reviewRes.data.reviews).toHaveLength(2);

        const r1 = reviewRes.data.reviews[0]!;
        expect(r1.rating).toBe(10);
        expect(r1.sentimentBucket).toBe("positive");
        expect(r1.readerProgressChapters).toBe(128);
        expect(r1.extraMeta?.["readerProgressText"]).toBe("已读至第128章");
        expect(r1.likeCount).toBe(96);
        expect(r1.createdAtBucket).toBe("2026-12-20");

        const r2 = reviewRes.data.reviews[1]!;
        expect(r2.rating).toBe(4); // ★★ -> 4/10
        expect(r2.sentimentBucket).toBe("negative");
        expect(r2.readerProgressChapters).toBe(15);

        // 零 PII 校验
        const dumped = JSON.stringify(reviewRes.data);
        expect(dumped).not.toContain("爱看书的老张");
        expect(dumped).not.toContain("路过书虫");
        expect(dumped).not.toContain("@清风明月");
        expect(dumped).toContain("@读者");
        expect(dumped).not.toContain("zhang_reader88");
        expect(dumped).not.toContain("13987654321");
    });

    it("Web 免费章 CDP 提取保留原始引号与分段，深层段评标 app_only_skipped，异常筛选标 schema_drift", async () => {
        const readerDomHtml = `<!DOCTYPE html><html><body>
            <h1 class="chapter-title">第1章 婚书下山</h1>
            <div>本章字数：2180字 2026-10-01 12:00</div>
            <div class="article">
              <p>　　昆仑山巅，老道士递过一纸婚书：「徒儿，下山去吧。」</p>
              <p>　　叶秋挑眉一笑：“师父放心，这一世没人能欺她分毫！”</p>
              <p>下载七猫免费小说App继续阅读海量好书</p>
            </div>
        </body></html>`;

        const provider = createQimaoProvider({
            tlsFetcher: async (url) =>
                makeTlsHtmlResponse(String(url), "<html><head><title>访问受限风控页</title></head><body></body></html>"),
            defaultClock: () => FIXED_NOW,
        });

        // 书库筛选标题不匹配时拒绝伪数据并返回 schema_drift
        const badLib = await provider.fetchBoard({ boardId: "qimao:mixed:library_new" });
        expect(badLib).toMatchObject({ status: "failed", code: "schema_drift" });

        // 深层段评与章评合规标 app_only_skipped
        const paraSkip = await provider.fetchParagraphComments!({ workId: "195958", chapterId: "1" });
        expect(paraSkip).toMatchObject({ status: "skipped", code: "app_only_skipped" });
        const chapCommentSkip = await provider.fetchChapterComments!({ workId: "195958", chapterId: "1" });
        expect(chapCommentSkip).toMatchObject({ status: "skipped", code: "app_only_skipped" });

        // 免费章正文经 CDP 提取并原样保留「」与“”引号，过滤底部下载 App 引导段
        const chRes = await provider.fetchChapterContent!(
            { workId: "195958", chapterId: "1794000001" },
            {
                cdp: {
                    async evaluateJson<T>(opts: { url: string; expression: string }) {
                        const value = evalInJsdom<T>(readerDomHtml, opts.url, buildQimaoChapterCdpExtractScript());
                        return { ok: true, finalUrl: opts.url, value };
                    },
                },
            },
        );
        expect(chRes.status).toBe("ok");
        if (chRes.status === "ok") {
            expect(chRes.data.paragraphCount).toBe(2);
            expect(chRes.data.bodyText).toBe(
                "昆仑山巅，老道士递过一纸婚书：「徒儿，下山去吧。」\n叶秋挑眉一笑：“师父放心，这一世没人能欺她分毫！”",
            );
            expect(chRes.data.authorPsText).toBeNull();
        }
    });
});
