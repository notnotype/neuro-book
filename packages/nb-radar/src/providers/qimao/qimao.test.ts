import {describe, expect, it} from "bun:test";
import {createRequire} from "node:module";

import {isRadarFetchSuccess} from "../../contracts";
import type {ProviderContext, RadarCdpPageExecutor, RadarCdpPageSession} from "../../contracts";
import {redactAndSampleComments} from "../../corpus/redaction";
import {DirectHttpClient} from "../../http/client";
import {RadarError} from "../../errors";
import {createManualRadarClock} from "../../testing/font-fixtures";
import {
    createQimaoProvider,
    QIMAO_ALLOWED_HOSTS,
    QIMAO_BOARDS,
    QIMAO_CAPABILITIES,
    QIMAO_METRICS,
    validateQimaoRedirect,
    type TolerantHttpFetcher,
    type TolerantHttpResponse,
} from "./index";

const FIXED_NOW = 1_798_275_000_000;

function makeTlsHtmlResponse(url: string, html: string, status = 200): TolerantHttpResponse {
    const body = new TextEncoder().encode(html);
    return {
        status,
        statusText: status === 200 ? "OK" : "ERR",
        headers: {"content-type": "text/html; charset=utf-8"},
        setCookies: [],
        body,
        text: html,
        finalUrl: url,
        redirected: false,
    };
}

interface MinimalJsdomInstance {
    readonly window: {
        readonly HTMLElement: {readonly prototype: object};
        eval(script: string): unknown;
        close(): void;
    };
}

const {JSDOM} = createRequire(import.meta.url)("jsdom") as {
    readonly JSDOM: new (
        html: string,
        options?: {readonly url?: string; readonly runScripts?: "outside-only" | "dangerously"},
    ) => MinimalJsdomInstance;
};

function evalInJsdom<T>(html: string, url: string, script: string): T {
    const dom = new JSDOM(html, {url, runScripts: "outside-only"});
    try {
        const win = dom.window;
        Object.defineProperty(win.HTMLElement.prototype, "innerText", {
            configurable: true,
            get(this: {readonly textContent?: string | null}) {
                return this.textContent ?? "";
            },
        });
        return win.eval(script) as T;
    } finally {
        dom.window.close();
    }
}

function makeCtx(options: {
    readonly cdpHtmlByUrl?: (url: string) => string;
    readonly maxPages?: number;
    readonly maxItems?: number;
    readonly preferredMode?: "direct" | "cdp";
    readonly requireFullMetrics?: boolean;
    readonly allowCdp?: boolean;
} = {}): ProviderContext {
    const clock = createManualRadarClock(FIXED_NOW);
    const http = new DirectHttpClient({
        clock,
        minIntervalMs: 0,
        maxRetries: 0,
        fetch: (async () => new Response("not found", {status: 404})) as unknown as typeof fetch,
    });

    const cdp: RadarCdpPageExecutor | undefined = options.cdpHtmlByUrl !== undefined
        ? {
              async withPage<T>(url: string, run: (page: RadarCdpPageSession) => Promise<T>): Promise<T> {
                  let activeUrl = url;
                  const page: RadarCdpPageSession = {
                      async navigate(nextUrl: string) {
                          activeUrl = nextUrl;
                      },
                      async evaluateJson<R = unknown>(expression: string): Promise<R> {
                          const html = options.cdpHtmlByUrl!(activeUrl);
                          const evaluated = evalInJsdom<unknown>(html, activeUrl, expression);
                          return (typeof evaluated === "string" ? JSON.parse(evaluated) : evaluated) as R;
                      },
                      async activateTab() {},
                  };
                  return await run(page);
              },
          }
        : undefined;

    return {
        http,
        cdp,
        clock: {
            now: () => clock.now(),
            timezone: () => "Asia/Shanghai",
        },
        signal: new AbortController().signal,
        budget: {
            maxPages: options.maxPages ?? 1,
            maxItems: options.maxItems ?? 100,
            timeoutMs: 10_000,
        },
        snapshotDate: "2026-12-26",
        allowCdp: options.allowCdp ?? (cdp !== undefined),
        preferredMode: options.preferredMode,
        requireFullMetrics: options.requireFullMetrics,
        reportDiagnostic: () => {},
    };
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
    <li>
      <span class="num">2</span>
      <div class="s-tit"><a href="/shuku/195960/">寒门宰相</a></div>
      <span class="s-author">南山居士</span>
      <span class="s-category">历史</span>
      <span class="s-category">架空历史</span>
      <span>已完结</span>
      <span>310.0万字</span>
      <span class="heat">88.0 万 热度 \uE64B</span>
      <span class="s-update">最近更新 大结局</span>
      <p class="s-desc">寒门庶子科举入仕。</p>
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

describe("七猫中文网（Qimao）v2 平台描述符与双模适配器", () => {
    it("导出完整的 v2 声明式指标、10 排行 + 1 潜力新书库目录与双通道能力矩阵", () => {
        const provider = createQimaoProvider();
        expect(provider.platform).toBe("qimao");
        expect(provider.displayName).toBe("七猫中文网");
        expect(provider.primaryHeatMetric).toBe("popularity_heat");
        expect(QIMAO_BOARDS).toHaveLength(11);
        expect(QIMAO_BOARDS.some((b) => b.boardKind === "library_new")).toBe(true);

        expect(QIMAO_METRICS.map((m) => m.key)).toEqual([
            "popularity_heat",
            "rating_score",
            "heat_per_10k_words",
        ]);
        expect(QIMAO_CAPABILITIES.boards).toEqual({direct: "partial", cdp: "full"});
        expect(QIMAO_CAPABILITIES.chapterComments).toBe("app-only-skipped");
        expect(QIMAO_CAPABILITIES.paragraphComments).toBe("app-only-skipped");
    });

    it("Mode A 书库筛选页解析 3天内更新·≤30万字·连载中，自动剔除出版物 channelId==='3' 并动态回查主类", async () => {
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

        const provider = createQimaoProvider({tlsFetcher: fetcher});
        const outcome = await provider.fetchBoard("qimao:mixed:library_new", makeCtx({maxPages: 1}));

        expect(outcome.status).toBe("ok");
        if (!isRadarFetchSuccess(outcome)) return;
        expect(outcome.modeUsed).toBe("direct");
        expect(outcome.data.excludedNonfictionCount).toBe(1);
        expect(outcome.data.metadata?.excluded_published_channel_count).toBe(1);

        expect(outcome.data.entries).toHaveLength(2);
        expect(outcome.data.entries[0]!.rankPos).toBe(1);
        expect(outcome.data.entries[0]!.work.platformWorkId).toBe("195958");
        expect(outcome.data.entries[0]!.work.mainCategory).toBe("玄幻");
        expect(outcome.data.entries[0]!.work.wordCount).toBe(185_000);
        expect(outcome.data.entries[0]!.primaryMetricValue).toBeNull();

        expect(outcome.data.entries[1]!.rankPos).toBe(2);
        expect(outcome.data.entries[1]!.work.platformWorkId).toBe("196200");
        expect(outcome.data.entries[1]!.work.mainCategory).toBe("年代言情");
        expect(outcome.data.entries[1]!.work.genderChannel).toBe("female");

        // 翻页采集第 2 页失败时保留第 1 页已采网文并标 partial
        const multiPagePartial = await provider.fetchBoard("qimao:mixed:library_new", makeCtx({maxPages: 2}));
        expect(multiPagePartial.status).toBe("partial");
        if (isRadarFetchSuccess(multiPagePartial)) {
            expect(multiPagePartial.data.entries).toHaveLength(2);
            expect(multiPagePartial.warnings.some((w) => w.includes("Stopped at library page 2"))).toBe(true);
        }
    });

    it("Mode A 排行榜缺失动态热度时标 partial（绝不误判 schema-drift），Mode B CDP 校验激活 Tab 并补齐动态热度与派生密度", async () => {
        const provider = createQimaoProvider({
            tlsFetcher: async (url) => makeTlsHtmlResponse(String(url), QIMAO_RANK_SSR_WITHOUT_HEAT_HTML),
        });

        const directOut = await provider.fetchBoard("qimao:male:hot_day", makeCtx());
        expect(directOut.status).toBe("partial");
        if (!isRadarFetchSuccess(directOut)) return;
        expect(directOut.modeUsed).toBe("direct");
        expect(directOut.partialMissingFields).toContain("popularity_heat");
        expect(directOut.data.entries).toHaveLength(2);
        expect(directOut.data.entries[0]!.primaryMetricValue).toBeNull();
        expect(directOut.data.entries[0]!.work.introText).toBe("叶秋下山履行婚约，一手银针医尽天下疑难。");

        // Mode B CDP 精确补齐带 PUA 尾部图标的动态热度值，并自动物化 heat_per_10k_words 派生比率
        const cdpOut = await provider.fetchBoard(
            "qimao:male:hot_day",
            makeCtx({
                requireFullMetrics: true,
                cdpHtmlByUrl: () => QIMAO_RANK_CDP_HYDRATED_HTML,
            }),
        );
        expect(cdpOut.status).toBe("ok");
        if (!isRadarFetchSuccess(cdpOut)) return;
        expect(cdpOut.modeUsed).toBe("cdp");
        expect(cdpOut.data.entries[0]!.primaryMetricValue).toBe(1_095_000);
        expect(cdpOut.data.entries[0]!.extraMetrics.popularity_heat).toBe(1_095_000);
        expect(Number(cdpOut.data.entries[0]!.extraMetrics.heat_per_10k_words)).toBeGreaterThan(5000);

        // 请求女频榜但浏览器页面仍停留在男生榜 Tab 时拒绝错位数据并报 schema-drift
        const mismatchOut = await provider.fetchBoard(
            "qimao:female:hot_day",
            makeCtx({
                preferredMode: "cdp",
                cdpHtmlByUrl: () => QIMAO_RANK_CDP_HYDRATED_HTML,
            }),
        );
        expect(mismatchOut).toMatchObject({status: "failed", code: "schema-drift"});
    });

    it("详情页与热门书评提取 10 分制原始评分（ratingScale: 10）、阅读进度章数并经统一脱敏层抹除 PII", async () => {
        const provider = createQimaoProvider({
            tlsFetcher: async (url) => makeTlsHtmlResponse(String(url), QIMAO_DETAIL_WITH_REVIEWS_HTML),
        });
        const ctx = makeCtx();

        const detailRes = await provider.fetchBookDetail("195958", ctx);
        expect(isRadarFetchSuccess(detailRes)).toBe(true);
        if (!isRadarFetchSuccess(detailRes)) return;
        expect(detailRes.data.title).toBe("盖世神医");
        expect(detailRes.data.authorRaw).toBe("狐颜乱语");
        expect(detailRes.data.extraMetrics.rating_score).toBe(9.4);
        expect(detailRes.data.extraMetrics.popularity_heat).toBe(1_095_000);
        expect(detailRes.data.genderChannel).toBe("male");
        expect(detailRes.data.tags).toEqual(["都市", "都市高手", "神医", "高手下山"]);

        const reviewRes = await provider.fetchBookReviews("195958", {limit: 20}, ctx);
        expect(isRadarFetchSuccess(reviewRes)).toBe(true);
        if (!isRadarFetchSuccess(reviewRes)) return;
        expect(reviewRes.data.totalReviewCount).toBe(186);
        expect(reviewRes.data.ratingScale).toBe(10);
        expect(reviewRes.data.reviews).toHaveLength(2);

        const redacted = redactAndSampleComments(reviewRes.data.reviews, {
            salt: Buffer.from("qimao-test-salt-32bytes-fixed-01", "utf8"),
            platform: "qimao",
            workUid: "qimao:195958",
            defaultLevel: "book_review",
            timeZone: "Asia/Shanghai",
        });

        const r1 = redacted[0]!;
        expect(r1.ratingRaw).toBe(10);
        expect(r1.ratingScale).toBe(10);
        expect(r1.readerProgressChapters).toBe(128);
        expect(r1.likeCount).toBe(96);
        expect(r1.createdAtBucket).toBe("2026-12-20");

        const r2 = redacted[1]!;
        expect(r2.ratingRaw).toBe(2);
        expect(r2.ratingScale).toBe(5);
        expect(r2.readerProgressChapters).toBe(15);

        const dumped = JSON.stringify(redacted);
        expect(dumped).not.toContain("爱看书的老张");
        expect(dumped).not.toContain("路过书虫");
        expect(dumped).not.toContain("@清风明月");
        expect(dumped).toContain("@读者");
        expect(dumped).not.toContain("zhang_reader88");
        expect(dumped).not.toContain("13987654321");
    });

    it("Web 免费章 CDP 提取保留原始引号与分段，深层段评/章评固定返回 app-only-skipped，风控异常筛选报 schema-drift", async () => {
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
        });

        const badLib = await provider.fetchBoard("qimao:mixed:library_new", makeCtx());
        expect(badLib).toMatchObject({status: "failed", code: "schema-drift"});

        const commentSkip = await provider.fetchChapterAndParagraphComments("195958", "1", [], makeCtx());
        expect(commentSkip).toMatchObject({status: "skipped", code: "app-only-skipped"});

        const chRes = await provider.fetchChapterContent(
            "195958",
            "1794000001",
            {chapterIndex: 1},
            makeCtx({cdpHtmlByUrl: () => readerDomHtml}),
        );
        expect(isRadarFetchSuccess(chRes)).toBe(true);
        if (isRadarFetchSuccess(chRes)) {
            expect(chRes.data.paragraphs).toHaveLength(2);
            expect(chRes.data.bodyText).toBe(
                "昆仑山巅，老道士递过一纸婚书：「徒儿，下山去吧。」\n叶秋挑眉一笑：“师父放心，这一世没人能欺她分毫！”",
            );
            expect(chRes.data.authorPsText).toBeNull();
        }
    });

    it("生产白名单与重定向严防回环 SSRF 及后缀逃逸，无 CDP 挑战返回 skipped+cdp-unavailable，补采 captcha-timeout 原样透传（MF-3 / MF-4 / SF-2）", async () => {
        expect(QIMAO_ALLOWED_HOSTS).not.toContain("127.0.0.1");
        expect(QIMAO_ALLOWED_HOSTS).not.toContain("localhost");

        expect(validateQimaoRedirect(new URL("https://www.qimao.com/paihang/boy/hot/date/"))).toBeNull();
        expect(validateQimaoRedirect(new URL("https://sub.qimao.com/shuku/195958/"))).toBeNull();
        expect(validateQimaoRedirect(new URL("https://evilqimao.com/paihang/"))).not.toBeNull();
        expect(validateQimaoRedirect(new URL("http://127.0.0.1:9222/json/version"))).not.toBeNull();
        expect(validateQimaoRedirect(new URL("https://localhost/admin"))).not.toBeNull();
        expect(validateQimaoRedirect(new URL("http://www.qimao.com/paihang/"))).not.toBeNull();

        // allowCdp: false 下遇 HTTP 403 反爬挑战结算为 skipped + cdp-unavailable，遇 HTTP 429 结算为 failed + rate-limited
        const challengeProvider = createQimaoProvider({
            tlsFetcher: async (url) => makeTlsHtmlResponse(String(url), "waf verify", 403),
        });
        const noCdpChallenge = await challengeProvider.fetchBoard("qimao:male:hot_day", {
            ...makeCtx(),
            cdp: undefined,
            allowCdp: false,
        });
        expect(noCdpChallenge).toMatchObject({status: "skipped", code: "cdp-unavailable"});

        const rateLimitedProvider = createQimaoProvider({
            tlsFetcher: async (url) => makeTlsHtmlResponse(String(url), "too many requests", 429),
        });
        const rateLimitedOut = await rateLimitedProvider.fetchBoard("qimao:male:hot_day", {
            ...makeCtx(),
            cdp: undefined,
            allowCdp: false,
        });
        expect(rateLimitedOut).toMatchObject({status: "failed", code: "rate-limited", retryableWithCdp: false});

        // 直接调用 fetchBoard(..., { requireFullMetrics: true }) 命中验证码超时时绝不静默吞为 partial
        const ssrRankProvider = createQimaoProvider({
            tlsFetcher: async (url) => makeTlsHtmlResponse(String(url), QIMAO_RANK_SSR_WITHOUT_HEAT_HTML),
        });
        const captchaCdp: RadarCdpPageExecutor = {
            async withPage() {
                throw new RadarError("captcha-timeout", "manual captcha timed out on qimao");
            },
        };
        const captchaOut = await ssrRankProvider.fetchBoard("qimao:male:hot_day", {
            ...makeCtx({requireFullMetrics: true}),
            cdp: captchaCdp,
            allowCdp: true,
        });
        expect(captchaOut).toMatchObject({status: "skipped", code: "captcha-timeout"});
    });
});
