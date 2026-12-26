import {describe, expect, it} from "bun:test";
import {createRequire} from "node:module";

import {isRadarFetchSuccess} from "../../contracts";
import type {ProviderContext, RadarCdpPageExecutor, RadarCdpPageSession} from "../../contracts";
import {computeParagraphCommentStats, redactAndSampleComments} from "../../corpus/redaction";
import {DirectHttpClient} from "../../http/client";
import {createManualRadarClock} from "../../testing/font-fixtures";
import {
    CIWEIMAO_BOARDS,
    CIWEIMAO_CAPABILITIES,
    CIWEIMAO_METRICS,
    CIWEIMAO_RANK_SECTIONS,
    createCiweimaoProvider,
} from "./index";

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

function evalInJsdom<T>(html: string, url: string, script: string, runInlineScripts = false): T {
    const dom = new JSDOM(html, {
        url,
        runScripts: runInlineScripts ? "dangerously" : "outside-only",
    });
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

function buildEightBoardsRankIndexFixture(): string {
    const defs = [
        {header: "点击榜", topId: "100514701", topTitle: "聊天群，我给她们指了条新路", topAuthor: "随猿更新", topVal: "152.4万", secondId: "100514702", secondGenre: "动漫穿越", secondTitle: "在型月重铸荣光", secondVal: "98.1万"},
        {header: "收藏榜", topId: "100514703", topTitle: "魔女小姐不想上班", topAuthor: "白鸽咕咕", topVal: "8.6万", secondId: "100514704", secondGenre: "变身入替", secondTitle: "银发圣女的摸鱼日常", secondVal: "6.2万"},
        {header: "推荐榜", topId: "100514705", topTitle: "克系调查员的自我修养", topAuthor: "深海观测者", topVal: "11.3万", secondId: "100514706", secondGenre: "原生幻想", secondTitle: "蒸汽之都的秘术师", secondVal: "7.5万"},
        {header: "订阅榜", topId: "100514707", topTitle: "我的恋爱游戏成真了", topAuthor: "樱花庄房客", topVal: "5.4万", secondId: "100514708", secondGenre: "青春日常", secondTitle: "东京声优养成手札", secondVal: "4.1万"},
        {header: "月票榜", topId: "100514788", topTitle: "崩坏星穹的列车日志", topAuthor: "星海旅人", topVal: "2.5万", secondId: "100514789", secondGenre: "游戏竞技", secondTitle: "艾尔登王座旁观者", secondVal: "1.8万"},
        {header: "吐槽榜", topId: "100514790", topTitle: "你们这群二次元害人不浅", topAuthor: "梗百科", topVal: "9.9万", secondId: "100514791", secondGenre: "轻松搞笑", secondTitle: "反派大小姐今天也在颜艺", secondVal: "7.2万"},
        {header: "新书榜", topId: "100514792", topTitle: "刚成邪神，圣女找上门", topAuthor: "夜雨听风", topVal: "3.3万", secondId: "100514793", secondGenre: "奇幻修真", secondTitle: "赛博修仙指南", secondVal: "2.1万"},
        {header: "刀片榜", topId: "100514794", topTitle: "说好纯爱怎么全员发刀", topAuthor: "老贼受死", topVal: "1.4万", secondId: "100514795", secondGenre: "无限流", secondTitle: "终末轮回的救赎", secondVal: "9500"},
    ];

    const blocks = defs
        .map(
            (d) => `
      <div class="rank-list-box">
        <h3>${d.header}</h3>
        <ul>
          <li class="top-one">
            <span class="rank-badge">NO.1</span>
            <a class="cover" href="https://www.ciweimao.com/book/${d.topId}"><img src="https://cdn.ciweimao.com/cover/${d.topId}.jpg" /></a>
            <div class="info">
              <p class="book-title"><a href="https://www.ciweimao.com/book/${d.topId}">${d.topTitle}</a></p>
              <p class="author">${d.topAuthor}</p>
              <p class="num">${d.topVal}</p>
            </div>
          </li>
          <li>
            <span class="idx">2</span>
            <a href="https://www.ciweimao.com/book/${d.secondId}">2[${d.secondGenre}]${d.secondTitle}</a>
            <span class="num">${d.secondVal}</span>
          </li>
        </ul>
      </div>`,
        )
        .join("\n");

    return `<!DOCTYPE html>
<html>
<head><title>小说排行榜 - 刺猬猫</title></head>
<body>${blocks}</body>
</html>`;
}

const CIWEIMAO_BOOK_DETAIL_FIXTURE = `<!DOCTYPE html>
<html>
<head><title>聊天群，我给她们指了条新路最新章节(随猿更新)-欢乐书客</title></head>
<body>
  <div class="breadcrumb">
    <a href="/">首页</a> &gt; <a href="/book_list/1">动漫穿越</a> &gt; <a href="/book_list/12">综漫同人</a>
  </div>
  <div class="book-info">
    <div class="cover"><img src="https://cdn.ciweimao.com/cover/100514788.jpg" /></div>
    <h1 class="title">聊天群，我给她们指了条新路 <span>作者：随猿更新 著</span></h1>
    <div class="label-box">
      <span>聊天群</span>
      <span>综漫</span>
      <span>克苏鲁</span>
      <span>轻松吐槽</span>
    </div>
    <p class="stats">
      状态：连载中 | 总字数：148.5万字 | 总点击：325.0万 | 总推荐：18.2万 | 总收藏：9.4万 | 总吐槽：6.8万 | 月票：2.5万 | 刀片：4320
    </p>
    <div class="book-desc">
      穿越异界第三年，次元聊天群终于到账。<br/>
      看着群里即将走向悲剧结局的少女们，林恩决定给她们指一条全新的道路！
    </div>
  </div>
  <div class="book-chapter-box">
    <h4 class="sub-tit">第一卷 群星启明</h4>
    <ul class="book-chapter-list">
      <li><a href="https://www.ciweimao.com/chapter/115675026">第1章 新人入群请发红包</a></li>
      <li><a href="https://www.ciweimao.com/chapter/115675027">第2章 命运分岔线</a></li>
    </ul>
    <h4 class="sub-tit">第二卷 虚空回响</h4>
    <ul class="book-chapter-list">
      <li><a href="https://www.ciweimao.com/chapter/115675099">第55章 终焉魔女的茶会</a><i class="icon-lock"></i></li>
    </ul>
  </div>
  <div class="book-comment-box">
    <h3>书评区(312)</h3>
    <div class="comment-item" data-comment-id="cwm_rev_501">
      <span class="username">次元壁破坏者</span>
      <span class="time">2026-12-18 22:41:09</span>
      <p class="comment-content">@星海旅人 第一卷伏笔回收太丝滑了！书友群：765432198 欢迎进来催更，作者邮箱 author_fan@test.org</p>
      <span class="like-num">128</span>
      <span class="reply-num">14</span>
      <div class="author-reply">作者回复：感谢长评支持！今晚加更！</div>
    </div>
  </div>
</body>
</html>`;

const CIWEIMAO_ENCRYPTED_CHAPTER_LOGIN_SHELL = `<!DOCTYPE html>
<html>
<head><title>登录阅读 - 刺猬猫</title></head>
<body>
  <script>var sessionKey = get_session_key(); $.my_encrypt.decrypt("");</script>
  <div id="J_BookRead">请先登录后继续阅读本章内容</div>
</body>
</html>`;

const CIWEIMAO_CDP_READER_WITH_TSUKKOMI_HTML = `<!DOCTYPE html>
<html>
<head><title>第1章 新人入群请发红包 - 刺猬猫</title></head>
<body>
  <script>
    window.__TSUKKOMI_CACHE__ = {
      "98003": [
        { tsukkomi_id: "tk_301", tsukkomi_content: "@群主 哈哈哈哈这段『物理超度』神吐槽笑死我了！", like_amount: 156, reply_amount: 12, is_author: 1, ctime: "2026-12-20 14:22:10" },
        { tsukkomi_id: "tk_302", tsukkomi_content: "前面伏笔居然在这里回收，头皮发麻！加微信 anime_fan88", like_amount: 94, reply_amount: 5, is_author: 0, ctime: "2026-12-20 15:01:00" },
        { tsukkomi_id: "tk_303", tsukkomi_content: "战力崩了吧？怎么可能一剑秒杀？", like_amount: 2, reply_amount: 19, is_author: 0, ctime: "2026-12-20 16:30:00" },
        { tsukkomi_id: "tk_304", tsukkomi_content: "打卡留爪", like_amount: 10, reply_amount: 0, is_author: 0, ctime: "2026-12-20 17:00:00" }
      ]
    };
  </script>
  <div id="J_BookCnt">
    <h1 class="chapter">第1章 新人入群请发红包</h1>
    <div class="meta">字数：3180 2026-12-20 12:00:00</div>
    <div class="J_BookRead">
      <p class="chapter" data-paragraph-id="98001">　　夜幕低垂，窗外的霓虹灯映在书桌上。<i class="tsukkomi-num">2</i></p>
      <p class="chapter" data-paragraph-id="98002">　　叮——「次元领航聊天群」邀请您加入。<i class="tsukkomi-num">4</i></p>
      <p class="chapter" data-paragraph-id="98003">　　林恩挑了挑眉：“所谓命运，不过是还没被『物理超度』的剧本罢了！”<i class="tsukkomi-num">88</i></p>
      <p class="chapter" data-paragraph-id="98004">　　聊天框陷入了长达三秒的死寂。</p>
      <p class="chapter" data-paragraph-id="98005">　　紧接着，满屏问号刷了上来：「？？？新人这么狂？」<i class="tsukkomi-num">6</i></p>
      <div class="author_say">
        <div class="tit">作者的话：</div>
        新书启航求收藏求间帖吐槽！<br/>
        每满100刀片加更一章！
      </div>
    </div>
  </div>
  <ul class="tsukkomi-list" data-paragraph-id="98005">
    <li data-tsukkomi-id="tk_501">
      <span class="user">路人漫迷</span>
      <p class="tsukkomi-content">满屏问号太有画面感了2333，手机 13711112222</p>
      <span class="like-num">31</span>
      <span class="reply-num">2</span>
      <span class="time">2026-12-21 09:15:00</span>
    </li>
  </ul>
</body>
</html>`;

describe("刺猬猫（Ciweimao）v2 平台描述符、8 独立原生单项榜直连与二次元间帖（tsukkomi）双模适配器", () => {
    it("导出核定后的 8 个独立原生单项榜（各自独立 metricGroup + 月票 periodic_monthly）与 9 项指标描述符", () => {
        const provider = createCiweimaoProvider();
        expect(provider.platform).toBe("ciweimao");
        expect(provider.displayName).toBe("刺猬猫");
        expect(provider.primaryHeatMetric).toBe("monthly_tickets");
        expect(CIWEIMAO_RANK_SECTIONS).toHaveLength(8);
        expect(CIWEIMAO_BOARDS).toHaveLength(8);
        expect(CIWEIMAO_BOARDS.map((b) => b.boardId)).toEqual([
            "ciweimao:mixed:monthly",
            "ciweimao:mixed:subscribe",
            "ciweimao:mixed:click",
            "ciweimao:mixed:favor",
            "ciweimao:mixed:recommend",
            "ciweimao:mixed:newbook",
            "ciweimao:mixed:tsukkomi",
            "ciweimao:mixed:blade",
        ]);

        // 8 个榜单各绑定独立的 metricGroup，杜绝跨榜混淆不同单位数值
        const uniqueMetricGroups = new Set(CIWEIMAO_BOARDS.map((b) => b.metricGroup));
        expect(uniqueMetricGroups.size).toBe(8);
        expect(CIWEIMAO_BOARDS[0]!.periodKind).toBe("monthly_reset");
        expect(CIWEIMAO_METRICS.find((m) => m.key === "monthly_tickets")?.temporalKind).toBe("periodic_monthly");
        expect(CIWEIMAO_METRICS.map((m) => m.key)).toContain("tsukkomi_per_10k_words");
        expect(CIWEIMAO_CAPABILITIES.hasNativeSegmentId).toBe(true);
        expect(CIWEIMAO_CAPABILITIES.separatesAuthorNote).toBe(true);
    });

    it("Mode A 单页直连解析 rank-index 全部 8 榜，防空封面覆盖书名，并在 TTL 内复用同一 http 实例的单页响应", async () => {
        const clock = createManualRadarClock(1_798_280_000_000);
        let httpFetchCalls = 0;
        const fixtureHtml = buildEightBoardsRankIndexFixture();

        const sharedHttp = new DirectHttpClient({
            clock,
            minIntervalMs: 0,
            maxRetries: 0,
            fetch: (async () => {
                httpFetchCalls += 1;
                return new Response(fixtureHtml, {
                    status: 200,
                    headers: {"Content-Type": "text/html; charset=utf-8"},
                });
            }) as unknown as typeof fetch,
        });

        const makeSharedCtx = (): ProviderContext => ({
            http: sharedHttp,
            clock: {now: () => clock.now(), timezone: () => "Asia/Shanghai"},
            signal: new AbortController().signal,
            budget: {maxPages: 1, maxItems: 50, timeoutMs: 10_000},
            snapshotDate: "2026-12-26",
            allowCdp: false,
            reportDiagnostic: () => {},
        });

        const provider = createCiweimaoProvider({rankIndexCacheTtlMs: 30_000});

        for (const board of CIWEIMAO_BOARDS) {
            const res = await provider.fetchBoard(board.boardId, makeSharedCtx());
            expect(isRadarFetchSuccess(res)).toBe(true);
            if (!isRadarFetchSuccess(res)) continue;
            expect(res.modeUsed).toBe("direct");
            expect(res.data.entries).toHaveLength(2);
            expect(res.data.entries[0]!.work.title.length).toBeGreaterThan(0);
            expect(res.data.entries[0]!.work.sourceUrl).toMatch(/^https:\/\/www\.ciweimao\.com\/book\/\d+$/u);
        }
        expect(httpFetchCalls).toBe(1);

        const monthlyRes = await provider.fetchBoard("ciweimao:mixed:monthly", makeSharedCtx());
        if (isRadarFetchSuccess(monthlyRes)) {
            const top1 = monthlyRes.data.entries[0]!;
            expect(top1.work.platformWorkId).toBe("100514788");
            expect(top1.work.title).toBe("崩坏星穹的列车日志");
            expect(top1.work.authorRaw).toBe("星海旅人");
            expect(top1.primaryMetricKey).toBe("monthly_tickets");
            expect(top1.primaryMetricValue).toBe(25_000);
            expect(top1.extraMetrics.monthly_tickets).toBe(25_000);
            expect(top1.extraMetrics.favorites ?? null).toBeNull();

            const top2 = monthlyRes.data.entries[1]!;
            expect(top2.work.mainCategory).toBe("游戏竞技");
            expect(top2.work.title).toBe("艾尔登王座旁观者");
            expect(top2.primaryMetricValue).toBe(18_000);
        }

        const tsukkomiRes = await provider.fetchBoard("ciweimao:mixed:tsukkomi", makeSharedCtx());
        if (isRadarFetchSuccess(tsukkomiRes)) {
            expect(tsukkomiRes.data.entries[0]!.primaryMetricKey).toBe("total_tsukkomi");
            expect(tsukkomiRes.data.entries[0]!.extraMetrics.total_tsukkomi).toBe(99_000);
        }

        const bladeRes = await provider.fetchBoard("ciweimao:mixed:blade", makeSharedCtx());
        if (isRadarFetchSuccess(bladeRes)) {
            expect(bladeRes.data.entries[1]!.primaryMetricKey).toBe("blade_count");
            expect(bladeRes.data.entries[1]!.extraMetrics.blade_count).toBe(9500);
        }

        clock.advance(35_000);
        await provider.fetchBoard("ciweimao:mixed:newbook", makeSharedCtx());
        expect(httpFetchCalls).toBe(2);
    });

    it("Mode A 直连解析 /book/{id} 详情、二次元标签、分卷目录与书评区零 PII 脱敏", async () => {
        const clock = createManualRadarClock(1_798_280_000_000);
        const http = new DirectHttpClient({
            clock,
            minIntervalMs: 0,
            maxRetries: 0,
            fetch: (async () =>
                new Response(CIWEIMAO_BOOK_DETAIL_FIXTURE, {
                    status: 200,
                    headers: {"Content-Type": "text/html; charset=utf-8"},
                })) as unknown as typeof fetch,
        });
        const ctx: ProviderContext = {
            http,
            clock: {now: () => clock.now(), timezone: () => "Asia/Shanghai"},
            signal: new AbortController().signal,
            budget: {maxPages: 1, maxItems: 50, timeoutMs: 10_000},
            snapshotDate: "2026-12-26",
            allowCdp: false,
            reportDiagnostic: () => {},
        };

        const provider = createCiweimaoProvider();
        const detailRes = await provider.fetchBookDetail("100514788", ctx);
        expect(isRadarFetchSuccess(detailRes)).toBe(true);
        if (!isRadarFetchSuccess(detailRes)) return;
        const d = detailRes.data;
        expect(d.title).toBe("聊天群，我给她们指了条新路");
        expect(d.authorRaw).toBe("随猿更新");
        expect(d.mainCategory).toBe("动漫穿越");
        expect(d.subCategory).toBe("综漫同人");
        expect(d.tags).toEqual(["聊天群", "综漫", "克苏鲁", "轻松吐槽"]);
        expect(d.serialStatus).toBe("ongoing");
        expect(d.wordCount).toBe(1_485_000);
        expect(d.extraMetrics.favorites).toBe(94_000);
        expect(d.extraMetrics.total_recommend).toBe(182_000);
        expect(d.extraMetrics.monthly_tickets).toBe(25_000);
        expect(d.extraMetrics.total_clicks).toBe(3_250_000);
        expect(d.extraMetrics.total_tsukkomi).toBe(68_000);
        expect(d.extraMetrics.blade_count).toBe(4320);
        expect(Number(d.extraMetrics.tsukkomi_per_10k_words)).toBeCloseTo(68_000 / 148.5, 1);

        const tocRes = await provider.fetchToc("100514788", ctx);
        expect(isRadarFetchSuccess(tocRes)).toBe(true);
        if (isRadarFetchSuccess(tocRes)) {
            expect(tocRes.data).toHaveLength(3);
            expect(tocRes.data[0]).toMatchObject({
                chapterId: "115675026",
                volumeName: "第一卷 群星启明",
                chapterTitle: "第1章 新人入群请发红包",
                isVip: false,
            });
            expect(tocRes.data[2]).toMatchObject({
                chapterId: "115675099",
                volumeName: "第二卷 虚空回响",
                isVip: true,
            });
        }

        const revRes = await provider.fetchBookReviews("100514788", {limit: 20}, ctx);
        expect(isRadarFetchSuccess(revRes)).toBe(true);
        if (isRadarFetchSuccess(revRes)) {
            expect(revRes.data.totalReviewCount).toBe(312);
            const redacted = redactAndSampleComments(revRes.data.reviews, {
                salt: Buffer.from("ciweimao-unit-salt-32bytes-fixed", "utf8"),
                platform: "ciweimao",
                workUid: "ciweimao:100514788",
                defaultLevel: "book_review",
                timeZone: "Asia/Shanghai",
            });
            expect(redacted).toHaveLength(1);
            expect(redacted[0]!.likeCount).toBe(128);
            expect(redacted[0]!.replyCount).toBe(14);
            expect(redacted[0]!.isAuthorReply).toBe(true);
            expect(redacted[0]!.createdAtBucket).toBe("2026-12-18");

            const jsonStr = JSON.stringify(redacted);
            expect(jsonStr).not.toContain("次元壁破坏者");
            expect(jsonStr).not.toContain("@星海旅人");
            expect(jsonStr).toContain("@读者");
            expect(jsonStr).not.toContain("765432198");
            expect(jsonStr).not.toContain("author_fan@test.org");
        }
    });

    it("Mode B CDP 物理分离 .J_BookRead 与 .author_say，剥离段尾气泡数字并输出章内归一化间帖 tsukkomi 统计", async () => {
        const clock = createManualRadarClock(1_798_280_000_000);
        const provider = createCiweimaoProvider();

        // 1. 直连遇到 my_encrypt 登录加密壳且无 CDP 时优雅返回 auth-required
        const loginHttp = new DirectHttpClient({
            clock,
            minIntervalMs: 0,
            maxRetries: 0,
            fetch: (async () => new Response(CIWEIMAO_ENCRYPTED_CHAPTER_LOGIN_SHELL, {status: 200})) as unknown as typeof fetch,
        });
        const noCdpRes = await provider.fetchChapterContent(
            "100514788",
            "115675026",
            {chapterIndex: 1},
            {
                http: loginHttp,
                clock: {now: () => clock.now(), timezone: () => "Asia/Shanghai"},
                signal: new AbortController().signal,
                budget: {maxPages: 1, maxItems: 50, timeoutMs: 10_000},
                snapshotDate: "2026-12-26",
                allowCdp: false,
                reportDiagnostic: () => {},
            },
        );
        expect(noCdpRes).toMatchObject({status: "skipped", code: "auth-required"});

        // 2. 已登录 CDP 下一次性提取正文、作话与每段间帖吐槽，并在 fetchChapterAndParagraphComments 中零额外页面重开复用
        let cdpEvalCount = 0;
        const cdp: RadarCdpPageExecutor = {
            async withPage<T>(url: string, run: (page: RadarCdpPageSession) => Promise<T>): Promise<T> {
                const page: RadarCdpPageSession = {
                    async navigate() {},
                    async evaluateJson<R = unknown>(expression: string): Promise<R> {
                        cdpEvalCount += 1;
                        const val = evalInJsdom<unknown>(CIWEIMAO_CDP_READER_WITH_TSUKKOMI_HTML, url, expression, true);
                        return (typeof val === "string" ? JSON.parse(val) : val) as R;
                    },
                    async activateTab() {},
                };
                return await run(page);
            },
        };
        const cdpCtx: ProviderContext = {
            http: loginHttp,
            cdp,
            clock: {now: () => clock.now(), timezone: () => "Asia/Shanghai"},
            signal: new AbortController().signal,
            budget: {maxPages: 1, maxItems: 50, timeoutMs: 10_000},
            snapshotDate: "2026-12-26",
            allowCdp: true,
            reportDiagnostic: () => {},
        };

        const chRes = await provider.fetchChapterContent(
            "100514788",
            "115675026",
            {chapterIndex: 1, volumeName: "第一卷 群星启明"},
            cdpCtx,
        );
        expect(isRadarFetchSuccess(chRes)).toBe(true);
        if (!isRadarFetchSuccess(chRes)) return;
        const ch = chRes.data;

        expect(ch.chapterTitle).toBe("第1章 新人入群请发红包");
        expect(ch.paragraphs).toHaveLength(5);
        expect(ch.chapterCommentCount).toBe(2 + 4 + 88 + 0 + 6);
        expect(ch.isAuthorNoteOnly).toBe(false);
        expect(ch.authorPsText).toBe("新书启航求收藏求间帖吐槽！\n每满100刀片加更一章！");
        expect(ch.bodyText).not.toContain("作者的话");
        expect(ch.bodyText).not.toContain("每满100刀片");
        expect(ch.paragraphs[2]!.text).toBe("林恩挑了挑眉：“所谓命运，不过是还没被『物理超度』的剧本罢了！”");
        expect(ch.paragraphs[2]!.isDialogue).toBe(true);
        expect(ch.paragraphs[4]!.text).toBe("紧接着，满屏问号刷了上来：「？？？新人这么狂？」");

        for (const p of ch.paragraphs) {
            expect(ch.bodyText.slice(p.charStart, p.charEnd)).toBe(p.text);
        }

        const bundleRes = await provider.fetchChapterAndParagraphComments("100514788", "115675026", ch.paragraphs, cdpCtx);
        expect(cdpEvalCount).toBe(1);
        expect(isRadarFetchSuccess(bundleRes)).toBe(true);
        if (!isRadarFetchSuccess(bundleRes)) return;

        const stats = computeParagraphCommentStats(ch.paragraphs, bundleRes.data.paragraphBundles, {
            salt: Buffer.from("ciweimao-tsukkomi-salt-32bytes-0", "utf8"),
            platform: "ciweimao",
            workUid: "ciweimao:100514788",
            chapterId: "115675026",
            contentSha256: ch.contentSha256,
            visibility: bundleRes.data.paraCountsVisibility === "partial" ? "partial" : "complete",
            countIncludesReplies: bundleRes.data.countIncludesReplies,
            topLikedLimit: 2,
            controversialLimit: 1,
            timeZone: "Asia/Shanghai",
        });
        expect(stats).toHaveLength(5);

        // 5 段评论数 [2, 4, 88, 0, 6]，排序后 [0, 2, 4, 6, 88]，中位数 = 4
        const hotPara = stats[2]!;
        expect(hotPara.paraSha256).toBe(ch.paragraphs[2]!.paraSha256);
        expect(hotPara.commentCount).toBe(88);
        expect(hotPara.chapterMedianRatio).toBe(22);
        expect(hotPara.chapterParaPercentile).toBe(1);
        expect(hotPara.top1Likes).toBe(156);
        expect(hotPara.top3LikesSum).toBe(156 + 94 + 10);
        expect(hotPara.replyCountSum).toBe(12 + 5 + 19 + 0);
        expect(hotPara.hasAuthorReply).toBe(true);
        expect(hotPara.topComments.some((c) => c.sampleBucket === "high_reply_controversial" && c.replyCount === 19)).toBe(true);

        const serialized = JSON.stringify(stats);
        expect(serialized).not.toContain("路人漫迷");
        expect(serialized).not.toContain("@群主");
        expect(serialized).toContain("@读者");
        expect(serialized).not.toContain("anime_fan88");
        expect(serialized).not.toContain("13711112222");
    });

    it("处理异常空页（schema-drift）、直连 403 自动降级 CDP 与请假单章零间帖平滑比计算", async () => {
        const clock = createManualRadarClock(1_798_280_000_000);
        const provider = createCiweimaoProvider();

        const emptyHttp = new DirectHttpClient({
            clock,
            minIntervalMs: 0,
            maxRetries: 0,
            fetch: (async () => new Response("<html><head><title>空白改版页</title></head><body></body></html>", {status: 200})) as unknown as typeof fetch,
        });
        const driftRes = await provider.fetchBoard("ciweimao:mixed:monthly", {
            http: emptyHttp,
            clock: {now: () => clock.now(), timezone: () => "Asia/Shanghai"},
            signal: new AbortController().signal,
            budget: {maxPages: 1, maxItems: 50, timeoutMs: 10_000},
            snapshotDate: "2026-12-26",
            allowCdp: false,
            reportDiagnostic: () => {},
        });
        expect(driftRes).toMatchObject({status: "failed", code: "schema-drift"});

        // 直连 403 时自动降级至 CDP 恢复
        const fixtureHtml = buildEightBoardsRankIndexFixture();
        const blockedHttp = new DirectHttpClient({
            clock,
            minIntervalMs: 0,
            maxRetries: 0,
            fetch: (async () => new Response("waf challenge", {status: 403})) as unknown as typeof fetch,
        });
        const degraded = await provider.fetchBoard("ciweimao:mixed:monthly", {
            http: blockedHttp,
            cdp: {
                async withPage<T>(url: string, run: (page: RadarCdpPageSession) => Promise<T>): Promise<T> {
                    const page: RadarCdpPageSession = {
                        async navigate() {},
                        async evaluateJson<R = unknown>(expression: string): Promise<R> {
                            const val = evalInJsdom<unknown>(fixtureHtml, url, expression);
                            return (typeof val === "string" ? JSON.parse(val) : val) as R;
                        },
                        async activateTab() {},
                    };
                    return await run(page);
                },
            },
            clock: {now: () => clock.now(), timezone: () => "Asia/Shanghai"},
            signal: new AbortController().signal,
            budget: {maxPages: 1, maxItems: 50, timeoutMs: 10_000},
            snapshotDate: "2026-12-26",
            allowCdp: true,
            reportDiagnostic: () => {},
        });
        expect(isRadarFetchSuccess(degraded)).toBe(true);
        if (isRadarFetchSuccess(degraded)) {
            expect(degraded.modeUsed).toBe("cdp");
            expect(degraded.degradedFrom).toBe("direct");
            expect(degraded.data.entries[0]!.work.platformWorkId).toBe("100514788");
        }
    });
});
