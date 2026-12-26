import {beforeAll, describe, expect, it} from "bun:test";
import {createRequire} from "node:module";

import {isRadarFetchSuccess} from "../../contracts";
import type {ProviderContext, RadarCdpPageExecutor, RadarCdpPageSession} from "../../contracts";
import {redactAndSampleComments} from "../../corpus/redaction";
import {DirectHttpClient} from "../../http/client";
import {createManualRadarClock} from "../../testing/font-fixtures";
import {
    buildJjwxcCommentsPageExtractScript,
    buildJjwxcToptenCdpScript,
    createJjwxcProvider,
    decodeJjwxcGb18030,
    JJWXC_BOARDS,
    JJWXC_CAPABILITIES,
    JJWXC_METRICS,
    JJWXC_STANDARD_CHANNELS,
} from "./index";

/**
 * 利用标准 `TextDecoder("gb18030")` 在测试初始化期一次性生成双字节 GBK/GB18030 反向字节表，
 * 用于将测试夹具编码为真实的非 UTF-8 GB18030 字节流（零外部 iconv 依赖）。
 */
let gbkEncodeMap: Map<string, readonly [number, number]>;

beforeAll(() => {
    gbkEncodeMap = new Map();
    const decoder = new TextDecoder("gb18030", {fatal: true});
    const pair = new Uint8Array(2);
    for (let hi = 0x81; hi <= 0xfe; hi++) {
        pair[0] = hi;
        for (let lo = 0x40; lo <= 0xfe; lo++) {
            if (lo === 0x7f) continue;
            pair[1] = lo;
            try {
                const ch = decoder.decode(pair);
                if (ch.length === 1 && !gbkEncodeMap.has(ch)) {
                    gbkEncodeMap.set(ch, [hi, lo]);
                }
            } catch {
                // 跳过未映射槽位
            }
        }
    }
});

function encodeToGb18030Bytes(text: string): Uint8Array {
    const out: number[] = [];
    for (const ch of text) {
        const cp = ch.codePointAt(0)!;
        if (cp <= 0x7f) {
            out.push(cp);
            continue;
        }
        const pair = gbkEncodeMap.get(ch);
        if (!pair) {
            throw new Error(`Character "${ch}" (U+${cp.toString(16)}) not found in 2-byte GB18030 table`);
        }
        out.push(pair[0], pair[1]);
    }
    return new Uint8Array(out);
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

function makeGb18030Response(html: string, status = 200): Response {
    const body = Buffer.from(encodeToGb18030Bytes(html));
    return new Response(body, {
        status,
        headers: {"Content-Type": "text/html"},
    });
}

function evaluateScriptInJsdom<T>(html: string, url: string, script: string): T {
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

const FIXED_NOW = 1_798_272_000_000;

function makeCtx(options: {
    readonly fetch?: (url: string) => Promise<Response>;
    readonly cdpHtmlByUrl?: (url: string) => string;
    readonly enrichDetailTopN?: number;
    readonly maxItems?: number;
    readonly preferredMode?: "direct" | "cdp";
    readonly allowCdp?: boolean;
}): ProviderContext {
    const clock = createManualRadarClock(FIXED_NOW);
    const http = new DirectHttpClient({
        clock,
        minIntervalMs: 0,
        maxRetries: 0,
        fetch: (async (input: string | URL | Request) => {
            if (options.fetch !== undefined) {
                return await options.fetch(String(input));
            }
            return new Response("not found", {status: 404});
        }) as unknown as typeof fetch,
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
                          const evaluated = evaluateScriptInJsdom<unknown>(html, activeUrl, expression);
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
            maxPages: 2,
            maxItems: options.maxItems ?? 60,
            timeoutMs: 10_000,
            enrichDetailTopN: options.enrichDetailTopN,
        },
        snapshotDate: "2026-12-26",
        allowCdp: options.allowCdp ?? (cdp !== undefined),
        preferredMode: options.preferredMode,
        reportDiagnostic: () => {},
    };
}

const TOPTEN_FIXTURE_HTML = `<!DOCTYPE html>
<html>
<head><title>【收入金榜排行榜】_晋江文学城</title></head>
<body>
<div class="filter-bar">
  <span>古代言情</span>
  <span>-范围-</span>
  <span>全站</span>
  <span>多元</span>
  <span>-视角-</span>
</div>
<div class="bawangpiao-marquee">
  <a href="onebook.php?novelid=99999999">小天使向《路人作品》投了1个深水鱼雷</a>
</div>
<div class="nav-tabs">
  <span>收入金榜</span>
  <span>月榜</span>
</div>
<table>
  <tr><th colspan="2">古代言情</th></tr>
  <tr>
    <td><a href="onebook.php?novelid=11056001">二公子他什么都知道</a></td>
    <td><a href="oneauthor.php?authorid=801">谢清晏</a></td>
  </tr>
  <tr>
    <td><a href="onebook.php?novelid=11056002">世家女帝升职记</a></td>
    <td><a href="oneauthor.php?authorid=802">云想衣</a></td>
  </tr>
</table>
<table>
  <tr><th colspan="2">现代都市纯爱</th></tr>
  <tr>
    <td><a href="onebook.php?novelid=11057001">破晓回响</a></td>
    <td><a href="oneauthor.php?authorid=803">林深见鹿</a></td>
  </tr>
</table>
<table>
  <tr><th colspan="2">衍生无cp</th></tr>
  <tr>
    <td><a href="onebook.php?novelid=11058001">名柯警校组全员救济</a></td>
    <td><a href="oneauthor.php?authorid=804">白月夜</a></td>
  </tr>
</table>
<div>上榜天数记录：以下为历史统计不再计入当前榜</div>
<table>
  <tr><th colspan="2">奇幻言情</th></tr>
  <tr>
    <td><a href="onebook.php?novelid=88888888">不应被计入的尾部记录</a></td>
    <td>路人甲</td>
  </tr>
</table>
</body>
</html>`;

const APP_CDN_DETAIL_FIXTURE = JSON.stringify({
    novelId: "11056001",
    novelName: "二公子他什么都知道",
    authorId: "801",
    authorName: "谢清晏",
    novelClass: "原创-言情-架空历史-爱情",
    novelTags: "宫廷侯爵,情有独钟,天作之合",
    novelCover: "https://i9-static.jjwxc.net/novelimage.php?novelid=11056001",
    novelStep: "1",
    novelIntro: "长安城人人都道谢家二公子病弱不出门。<br>只有女主知道他每晚都在批奏折。",
    novelIntroShort: "病弱二公子马甲掉光日常",
    isVip: "1",
    vipChapterid: "25",
    isPackage: "0",
    novelSize: "224,155",
    novelChapterCount: "58",
    renewDate: "2026-12-25 21:00:00",
    renewChapterId: "58",
    renewChapterName: "第58章 东宫雪夜",
    novelScore: "8亿",
    islock: "0",
    novelbefavoritedcount: "51193",
    nutrition_novel: "37448",
    comment_count: "19,162",
});

const ONEBOOK_DETAIL_AND_TOC_FIXTURE = `<!DOCTYPE html>
<html>
<head><title>《二公子他什么都知道》谢清晏_晋江文学城</title></head>
<body>
  <h1><span itemprop="articleSection">二公子他什么都知道</span></h1>
  <h2><span itemprop="author">谢清晏</span></h2>
  <div>文章类型：<span itemprop="genre">原创-言情-架空历史-爱情</span></div>
  <div>文章进度：<span itemprop="updataStatus">连载</span></div>
  <div>全文字数：<span itemprop="wordCount">224155字</span></div>
  <div>当前被收藏数：<span itemprop="collectedCount">51193</span></div>
  <div>营养液数：<span itemprop="nutritionCount">37448</span></div>
  <div>作品积分：800,273,664</div>
  <div>总书评数：<span itemprop="reviewCount">19162</span></div>
  <img class="noveldefaultimage" src="https://i9-static.jjwxc.net/cover-11056001.jpg" />
  <div id="novelintro">长安城人人都道谢家二公子病弱不出门。<br/>只有沈昭知道他每晚都在灯下批奏折。</div>
  <div class="smallreadbody">内容标签：<a href="/tags/1">宫廷侯爵</a> <a href="/tags/2">天作之合</a><br/></div>
  <table id="oneboolt">
    <tr><td colspan="6"><b class="volumnfont">第一卷 初入长安</b></td></tr>
    <tr itemprop="chapter">
      <td>1</td>
      <td><a href="onebook.php?novelid=11056001&chapterid=1">雪夜叩门</a></td>
      <td>初见交锋</td>
      <td>3420</td>
      <td>45120</td>
      <td>2026-11-01 18:00:00</td>
    </tr>
    <tr itemprop="chapter">
      <td>2</td>
      <td><span><a href="onebook.php?novelid=11056001&chapterid=2">请假一天</a> [锁]</span></td>
      <td>章节已锁</td>
      <td>0</td>
      <td>0</td>
      <td>2026-11-02 18:00:00</td>
    </tr>
    <tr itemprop="chapter">
      <td>25</td>
      <td><a href="onebook_vip.php?novelid=11056001&chapterid=25">东宫惊变</a> <font color="red">[VIP]</font></td>
      <td>入V首章</td>
      <td>6200</td>
      <td>98200</td>
      <td>2026-12-01 21:00:00</td>
    </tr>
  </table>
</body>
</html>`;

const FREE_CHAPTER_WITH_QUOTES_AND_AUTHOR_NOTE_HTML = `<!DOCTYPE html>
<html>
<head><title>《二公子他什么都知道》第1章 雪夜叩门_晋江文学城</title></head>
<body>
<div class="novelbody">
  <div id="noveltext" class="noveltext">
    <div style="text-align:center;"><h2>第1章 雪夜叩门</h2></div>
    <script>var antiCopy = "禁止抓取站方脚本内容"; document.write("乱码干扰");</script>
    <style>.watermark { display:none; }</style>
    <font color="#cccccc">晋江防盗随机灰色水印99128</font>
    　　风雪卷过朱雀长街，檐角铜铃铮然作响。<br>
    　　沈昭抬眸望向廊下那人，轻声道：「二公子既知来意，何必装作病弱？」<br>
    　　谢清晏拢袖低笑：“沈姑娘连『密诏』都敢截，谢某自然要谨慎些。”<br>
    <div id="favoriteshow_3" style="display:none;">插入书签</div>
    <div class="readsmall">
      作者有话要说：<br>
      感谢灌溉营养液的小天使：今日加更三千字！<br>
      明日晚上九点准时见～
    </div>
  </div>
</div>
<div>本章字数：3420字 更新时间：2026-11-01 18:00:00</div>
<div id="comment_list">
  <div>共 28 条评论 下一页</div>
  <div class="readtd" id="comment_900101">
    <div>网友：锦鲤小天使 打分：2 发表时间：2026-11-01 19:22:45 所评章节：1 灌溉营养液 20 瓶</div>
    <div id="commentbody_900101">
      @青梅煮酒 二公子这段「何必装作病弱」对峙张力绝了！加群讨论 QQ：837461920 或联系 test_reader@example.com，手机 13812345678！
      <div class="authorreply">作者大人回复：抱住小天使，后面掉马更刺激！</div>
    </div>
    <div>赞同(42) 回复(5)</div>
  </div>
  <div class="readtd" id="comment_900102">
    <div>网友：挑刺路人 打分：-2 发表时间：2026-11-01 20:05:11 所评章节：1</div>
    <div id="commentbody_900102">节奏是不是有点太快了？微信号 abc_reader99 聊聊</div>
    <div>赞同(1) 回复(8)</div>
  </div>
</div>
</body>
</html>`;

describe("晋江文学城（JJWXC）v2 平台描述符与双模适配器", () => {
    it("导出完整的 v2 声明式指标、6 大核心榜单与能力矩阵", () => {
        const provider = createJjwxcProvider();
        expect(provider.platform).toBe("jjwxc");
        expect(provider.displayName).toBe("晋江文学城");
        expect(provider.primaryHeatMetric).toBe("favorites");
        expect(JJWXC_STANDARD_CHANNELS).toHaveLength(18);
        expect(JJWXC_BOARDS.map((b) => b.boardId)).toEqual([
            "jjwxc:mixed:gold_income",
            "jjwxc:mixed:monthly",
            "jjwxc:mixed:quarterly",
            "jjwxc:mixed:completed_gold",
            "jjwxc:mixed:newcomer_gold",
            "jjwxc:mixed:per_1k_words_gold",
        ]);

        const metricKeys = JJWXC_METRICS.map((m) => m.key);
        expect(metricKeys).toEqual([
            "favorites",
            "nutrition_count",
            "platform_score_pts",
            "comment_count",
            "nutrition_per_fav",
        ]);
        const ratioDesc = JJWXC_METRICS.find((m) => m.key === "nutrition_per_fav");
        expect(ratioDesc?.derivedRatio).toEqual({
            numerator: "nutrition_count",
            denominator: "favorites",
        });
        expect(JJWXC_CAPABILITIES.separatesAuthorNote).toBe(true);
        expect(JJWXC_CAPABILITIES.paragraphComments).toBe("platform-chapter-centric");
    });

    it("decodeJjwxcGb18030 无损解码双字节 GBK 与四字节 GB18030 扩展生僻字", () => {
        const gbkBytes = encodeToGb18030Bytes("【收入金榜】古代言情：二公子他什么都知道");
        const wrongUtf8 = new TextDecoder("utf-8", {fatal: false}).decode(gbkBytes);
        expect(wrongUtf8).toContain("\uFFFD");
        expect(decodeJjwxcGb18030(gbkBytes)).toBe("【收入金榜】古代言情：二公子他什么都知道");

        const fourByte = new Uint8Array([0x95, 0x32, 0x90, 0x31]);
        const decodedExt = decodeJjwxcGb18030(fourByte);
        expect(decodedExt.codePointAt(0)).toBeGreaterThan(0xffff);
        expect(decodedExt).not.toContain("\uFFFD");
    });

    it("Mode A 直连解析 topten.php 18 频道分组，过滤筛选栏与霸王票并支持 app-cdn 详情补采与派生比率计算", async () => {
        const provider = createJjwxcProvider();
        const ctx = makeCtx({
            enrichDetailTopN: 1,
            maxItems: 1,
            fetch: async (url) => {
                if (url.includes("topten.php")) {
                    return makeGb18030Response(TOPTEN_FIXTURE_HTML);
                }
                if (url.includes("app-cdn.jjwxc.net/androidapi/novelbasicinfo?novelId=11056001")) {
                    return new Response(APP_CDN_DETAIL_FIXTURE, {
                        status: 200,
                        headers: {"Content-Type": "application/json; charset=utf-8"},
                    });
                }
                return new Response("not found", {status: 404});
            },
        });

        const outcome = await provider.fetchBoard("jjwxc:mixed:gold_income", ctx);
        expect(isRadarFetchSuccess(outcome)).toBe(true);
        if (!isRadarFetchSuccess(outcome)) return;

        expect(outcome.modeUsed).toBe("direct");
        expect(outcome.data.entries).toHaveLength(4);
        expect(outcome.data.metadata?.channel_count).toBe(3);

        const ids = outcome.data.entries.map((e) => e.work.platformWorkId);
        expect(ids).toEqual(["11056001", "11056002", "11057001", "11058001"]);

        const first = outcome.data.entries[0]!;
        expect(first.subGenreKey).toBe("古代言情");
        expect(first.rankPos).toBe(1);
        expect(first.primaryMetricKey).toBe("favorites");
        expect(first.primaryMetricValue).toBe(51193);
        expect(first.work.wordCount).toBe(224155);
        expect(first.work.vipStartChapter).toBe(25);
        expect(first.work.platformAuthorId).toBe("801");
        expect(first.work.extraMetrics.favorites).toBe(51193);
        expect(first.work.extraMetrics.nutrition_count).toBe(37448);
        expect(first.work.extraMetrics.platform_score_pts).toBe(800_000_000);
        expect(first.work.extraMetrics.comment_count).toBe(19162);
        expect(first.work.extraMetrics.nutrition_per_fav).toBeCloseTo(37448 / 51193, 4);
        expect(first.work.serialStatus).toBe("ongoing");
        expect(first.work.tags).toEqual(["宫廷侯爵", "情有独钟", "天作之合"]);

        const fourth = outcome.data.entries[3]!;
        expect(fourth.subGenreKey).toBe("衍生无cp");
        expect(fourth.work.genderChannel).toBe("mixed");
    });

    it("fetchBookDetail 在 app-cdn 不可用时无缝回退至 onebook.php（GB18030）并提取目录", async () => {
        const provider = createJjwxcProvider();
        const ctx = makeCtx({
            fetch: async (url) => {
                if (url.includes("app-cdn.jjwxc.net")) {
                    return new Response("gateway error", {status: 502});
                }
                if (url.includes("onebook.php?novelid=11056001")) {
                    return makeGb18030Response(ONEBOOK_DETAIL_AND_TOC_FIXTURE);
                }
                return new Response("not found", {status: 404});
            },
        });

        const detailOutcome = await provider.fetchBookDetail("11056001", ctx);
        expect(isRadarFetchSuccess(detailOutcome)).toBe(true);
        if (!isRadarFetchSuccess(detailOutcome)) return;
        expect(detailOutcome.warnings[0]).toContain("app-cdn");
        expect(detailOutcome.data.title).toBe("二公子他什么都知道");
        expect(detailOutcome.data.authorRaw).toBe("谢清晏");
        expect(detailOutcome.data.extraMetrics.favorites).toBe(51193);
        expect(detailOutcome.data.extraMetrics.nutrition_count).toBe(37448);
        expect(detailOutcome.data.extraMetrics.platform_score_pts).toBe(800_273_664);
        expect(detailOutcome.data.wordCount).toBe(224155);

        const tocOutcome = await provider.fetchToc("11056001", ctx);
        expect(isRadarFetchSuccess(tocOutcome)).toBe(true);
        if (!isRadarFetchSuccess(tocOutcome)) return;
        expect(tocOutcome.data).toHaveLength(3);
        expect(tocOutcome.data[0]).toMatchObject({
            chapterId: "1",
            volumeName: "第一卷 初入长安",
            chapterTitle: "雪夜叩门",
            isVip: false,
            isLocked: false,
            wordCount: 3420,
        });
        expect(tocOutcome.data[1]).toMatchObject({
            chapterId: "2",
            isLocked: true,
        });
        expect(tocOutcome.data[2]).toMatchObject({
            chapterId: "25",
            chapterTitle: "东宫惊变",
            isVip: true,
        });
    });

    it("免费章节正文严格分离 #noveltext 与 .readsmall 作话，且 100% 原样保留段落换行与「」/“”引号", async () => {
        const provider = createJjwxcProvider();
        const ctx = makeCtx({
            fetch: async () => makeGb18030Response(FREE_CHAPTER_WITH_QUOTES_AND_AUTHOR_NOTE_HTML),
        });

        const chOutcome = await provider.fetchChapterContent(
            "11056001",
            "1",
            {chapterIndex: 1, volumeName: "第一卷 初入长安"},
            ctx,
        );

        expect(isRadarFetchSuccess(chOutcome)).toBe(true);
        if (!isRadarFetchSuccess(chOutcome)) return;
        const ch = chOutcome.data;

        expect(ch.chapterTitle).toBe("第1章 雪夜叩门");
        expect(ch.isAuthorNoteOnly).toBe(false);
        expect(ch.authorNoteSeparation).toBe("native_dom");
        expect(ch.paragraphs).toHaveLength(3);

        expect(ch.bodyText).not.toContain("禁止抓取站方脚本内容");
        expect(ch.bodyText).not.toContain("乱码干扰");
        expect(ch.bodyText).not.toContain("99128");
        expect(ch.bodyText).not.toContain("插入书签");
        expect(ch.bodyText).not.toContain("作者有话");
        expect(ch.bodyText).not.toContain("今日加更三千字");

        expect(ch.authorPsText).toBe("感谢灌溉营养液的小天使：今日加更三千字！\n明日晚上九点准时见～");

        expect(ch.paragraphs[0]!.text).toBe("风雪卷过朱雀长街，檐角铜铃铮然作响。");
        expect(ch.paragraphs[0]!.isDialogue).toBe(false);
        expect(ch.paragraphs[1]!.text).toBe("沈昭抬眸望向廊下那人，轻声道：「二公子既知来意，何必装作病弱？」");
        expect(ch.paragraphs[1]!.isDialogue).toBe(true);
        expect(ch.paragraphs[2]!.text).toBe("谢清晏拢袖低笑：“沈姑娘连『密诏』都敢截，谢某自然要谨慎些。”");
        expect(ch.paragraphs[2]!.isDialogue).toBe(true);

        for (const p of ch.paragraphs) {
            expect(ch.bodyText.slice(p.charStart, p.charEnd)).toBe(p.text);
        }
    });

    it("锁章与 VIP 门槛严格先于 <300 字请假条判定，提供本机登录态 CDP 时自动降级提取已购 VIP 章", async () => {
        const leaveNoteHtml = `<html><body>
            <div id="noveltext">
                <h2>请假条：今日卡文延更一天</h2>
                　　抱歉宝子们，今天发烧请假一天，明天双更补上！<br>
                <div class="readsmall">作者有话要说：鞠躬致歉！</div>
            </div>
        </body></html>`;

        const lockedHtml = `<html><body>
            <h2>第2章 旧事</h2>
            <div>对不起，本章节已被锁定，暂时无法阅读。</div>
        </body></html>`;

        const vipGateHtml = `<html><body>
            <div>本章节为VIP章节，请先登录后阅读 onebook_vip.php</div>
        </body></html>`;

        const vipPurchasedDomHtml = `<!DOCTYPE html><html><body>
            <div id="noveltext">
                <h2>第25章 东宫惊变</h2>
                <script>window.__vip_token = "ignore_me";</script>
                　　殿内烛火摇曳，「太子殿下，时辰到了。」<br>
                　　他缓步踏上丹墀：“传孤口谕，封锁宫门。”<br>
                <div class="readsmall">作者有话要说：入V万字大章奉上！</div>
            </div>
            <div>字数：6200 2026-12-01 21:00:00</div>
        </body></html>`;

        const provider = createJjwxcProvider();

        // 1. 真实请假条单章识别为 isAuthorNoteOnly
        const leaveRes = await provider.fetchChapterContent(
            "11056001",
            "10",
            {chapterIndex: 10},
            makeCtx({fetch: async () => makeGb18030Response(leaveNoteHtml)}),
        );
        expect(isRadarFetchSuccess(leaveRes)).toBe(true);
        if (isRadarFetchSuccess(leaveRes)) {
            expect(leaveRes.data.isAuthorNoteOnly).toBe(true);
        }

        // 2. 锁章被硬校验先拦截为 auth-required（绝不误存为空白请假单章）
        const lockRes = await provider.fetchChapterContent(
            "11056001",
            "2",
            {chapterIndex: 2},
            makeCtx({fetch: async () => makeGb18030Response(lockedHtml)}),
        );
        expect(lockRes).toMatchObject({status: "skipped", code: "auth-required"});

        // 3. VIP 未登录门槛无 CDP 时返回 skipped + auth-required
        const vipNoCdp = await provider.fetchChapterContent(
            "11056001",
            "25",
            {chapterIndex: 25},
            makeCtx({fetch: async () => makeGb18030Response(vipGateHtml)}),
        );
        expect(vipNoCdp).toMatchObject({status: "skipped", code: "auth-required"});

        // 4. includeVip: true 且提供登录态 CDP 时自动降级提取已购正文与作话
        const vipWithCdp = await provider.fetchChapterContent(
            "11056001",
            "25",
            {chapterIndex: 25, includeVip: true},
            makeCtx({
                fetch: async () => makeGb18030Response(vipGateHtml),
                cdpHtmlByUrl: () => vipPurchasedDomHtml,
            }),
        );
        expect(isRadarFetchSuccess(vipWithCdp)).toBe(true);
        if (isRadarFetchSuccess(vipWithCdp)) {
            expect(vipWithCdp.modeUsed).toBe("cdp");
            expect(vipWithCdp.degradedFrom).toBe("direct");
            expect(vipWithCdp.data.chapterTitle).toBe("第25章 东宫惊变");
            expect(vipWithCdp.data.authorPsText).toBe("入V万字大章奉上！");
            expect(vipWithCdp.data.bodyText).toBe(
                "殿内烛火摇曳，「太子殿下，时辰到了。」\n他缓步踏上丹墀：“传孤口谕，封锁宫门。”",
            );
        }
    });

    it("章评与书评返回 FetchedChapterCommentsBundle / FetchedBookReviewsBundle（paraSkipReason: platform-chapter-centric）并经统一脱敏层彻底抹除 PII", async () => {
        const provider = createJjwxcProvider();
        const ctx = makeCtx({
            fetch: async () => makeGb18030Response(FREE_CHAPTER_WITH_QUOTES_AND_AUTHOR_NOTE_HTML),
        });

        const bundleRes = await provider.fetchChapterAndParagraphComments("11056001", "1", [], ctx);
        expect(isRadarFetchSuccess(bundleRes)).toBe(true);
        if (!isRadarFetchSuccess(bundleRes)) return;

        expect(bundleRes.data.paraCountsVisibility).toBe("unavailable");
        expect(bundleRes.data.paraDetailsVisibility).toBe("unavailable");
        expect(bundleRes.data.paraSkipReason).toBe("platform-chapter-centric");
        expect(bundleRes.data.chapterCommentsVisibility).toBe("partial");
        expect(bundleRes.data.totalChapterCommentCount).toBe(28);
        expect(bundleRes.data.chapterComments).toHaveLength(2);

        const salt = Buffer.from("unit-test-fixed-salt-32bytes-key", "utf8");
        const redacted = redactAndSampleComments(bundleRes.data.chapterComments, {
            salt,
            platform: "jjwxc",
            workUid: "jjwxc:11056001",
            defaultLevel: "chapter",
            chapterId: "1",
            timeZone: "Asia/Shanghai",
        });

        expect(redacted).toHaveLength(2);
        const c1 = redacted[0]!;
        expect(c1.commentIdHash).toMatch(/^[0-9a-f]{24}$/u);
        expect(c1.ratingRaw).toBe(2);
        expect(c1.ratingScale).toBe(2);
        expect(c1.sentimentBucket).toBe("positive");
        expect(c1.sentimentSource).toBe("platform_tag");
        expect(c1.isAuthorReply).toBe(true);
        expect(c1.likeCount).toBe(42);
        expect(c1.replyCount).toBe(5);
        expect(c1.createdAtBucket).toBe("2026-11-01");

        const serialized = JSON.stringify(redacted);
        expect(serialized).not.toContain("锦鲤小天使");
        expect(serialized).not.toContain("挑刺路人");
        expect(serialized).not.toContain("@青梅煮酒");
        expect(serialized).toContain("@读者");
        expect(serialized).not.toContain("837461920");
        expect(serialized).not.toContain("test_reader@example.com");
        expect(serialized).not.toContain("13812345678");
        expect(serialized).not.toContain("abc_reader99");
        expect(serialized).not.toContain("19:22:45");

        // CDP 书评提取脚本在真实 JSDOM 中同样产出结构化数据
        const cdpReviewsRes = await provider.fetchBookReviews(
            "11056001",
            {limit: 10},
            makeCtx({
                preferredMode: "cdp",
                cdpHtmlByUrl: () => {
                    const parsed = evaluateScriptInJsdom<unknown>(
                        FREE_CHAPTER_WITH_QUOTES_AND_AUTHOR_NOTE_HTML,
                        "https://www.jjwxc.net/onebook.php?novelid=11056001",
                        buildJjwxcCommentsPageExtractScript(),
                    );
                    void parsed;
                    return FREE_CHAPTER_WITH_QUOTES_AND_AUTHOR_NOTE_HTML;
                },
            }),
        );
        expect(isRadarFetchSuccess(cdpReviewsRes)).toBe(true);
        if (isRadarFetchSuccess(cdpReviewsRes)) {
            expect(cdpReviewsRes.modeUsed).toBe("cdp");
            expect(cdpReviewsRes.data.reviews).toHaveLength(2);
            expect(cdpReviewsRes.data.reviews[0]!.readerProgressChapters).toBe(1);
        }
    });

    it("处理异常空页（schema-drift）、直连 403 自动降级 CDP 及详情部分补采 partial 切片保留", async () => {
        const provider = createJjwxcProvider();

        const driftOutcome = await provider.fetchBoard(
            "jjwxc:mixed:monthly",
            makeCtx({
                fetch: async () => makeGb18030Response("<html><head><title>改版空页</title></head><body><div>nothing</div></body></html>"),
            }),
        );
        expect(driftOutcome).toMatchObject({status: "failed", code: "schema-drift"});

        const unknownOutcome = await provider.fetchBoard("jjwxc:unknown", makeCtx({}));
        expect(unknownOutcome).toMatchObject({status: "failed", code: "schema-drift"});

        // 直连 403 时无缝降级至 buildJjwxcToptenCdpScript 并标记 degradedFrom: "direct"
        void buildJjwxcToptenCdpScript;
        const degradedOutcome = await provider.fetchBoard(
            "jjwxc:mixed:monthly",
            makeCtx({
                fetch: async () => new Response("challenge", {status: 403}),
                cdpHtmlByUrl: () => TOPTEN_FIXTURE_HTML,
            }),
        );
        expect(isRadarFetchSuccess(degradedOutcome)).toBe(true);
        if (isRadarFetchSuccess(degradedOutcome)) {
            expect(degradedOutcome.modeUsed).toBe("cdp");
            expect(degradedOutcome.degradedFrom).toBe("direct");
            expect(degradedOutcome.data.entries).toHaveLength(4);
        }

        // 详情补采部分失败时保住完整列表并返回 status: "partial"
        const partialEnrich = await provider.fetchBoard(
            "jjwxc:mixed:gold_income",
            makeCtx({
                enrichDetailTopN: 1,
                maxItems: 3,
                fetch: async (url) => {
                    if (url.includes("topten.php")) return makeGb18030Response(TOPTEN_FIXTURE_HTML);
                    if (url.includes("novelId=11056001")) return new Response(APP_CDN_DETAIL_FIXTURE, {status: 200});
                    return new Response("upstream timeout", {status: 504});
                },
            }),
        );
        expect(partialEnrich.status).toBe("partial");
        if (isRadarFetchSuccess(partialEnrich)) {
            expect(partialEnrich.data.entries).toHaveLength(4);
            expect(partialEnrich.data.entries[0]!.primaryMetricValue).toBe(51193);
            expect(partialEnrich.data.entries[2]!.primaryMetricValue).toBeNull();
        }
    });
});
