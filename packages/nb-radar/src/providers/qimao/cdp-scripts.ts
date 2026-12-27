/**
 * 七猫中文网 Mode B（Chrome CDP）页面提取脚本集。
 *
 * 所有构建函数均返回零外部依赖的纯自包含 IIFE 字符串，用于：
 * 1. 排行榜渲染注水后补齐精确动态「热度」数值与滚动翻页条目（并核验页面激活 Tab 与请求榜一致）；
 * 2. Web 免费章阅读页提取章节正文段落（原样保留原始引号与分段）。
 */

export interface QimaoCdpRankRawBook {
    readonly rank: number;
    readonly bookId: string;
    readonly title: string;
    readonly author: string;
    readonly genre: string;
    readonly subGenre: string;
    readonly status: string;
    readonly wordsText: string;
    readonly heatText: string;
    readonly latestUpdate: string;
    readonly desc: string;
    readonly url: string;
}

export interface QimaoCdpRankRawResult {
    readonly status: "ok" | "captcha" | "tab_mismatch" | "empty";
    readonly observedSelection: {
        readonly path: string;
        readonly channelTab: string;
        readonly rankTypeTab: string;
        readonly periodTab: string;
    };
    readonly books: readonly QimaoCdpRankRawBook[];
    readonly message?: string;
}

export interface QimaoCdpChapterRawResult {
    readonly status: "ok" | "captcha" | "app_only" | "empty";
    readonly chapterTitle: string;
    readonly paragraphs: readonly string[];
    readonly wordCountReported: number | null;
    readonly publishedAtText: string | null;
    readonly message?: string;
}

/**
 * 构建七猫排行榜 CDP 提取脚本：
 * - 校验当前激活 Tab 防止未切榜误采；
 * - 同时支持卡片 DOM 选择器精确提取与页面 innerText 状态机提取（兼容尾部图标字体 PUA 字符如 `109.0 万 热度 \uE64B`）。
 */
export function buildQimaoRankCdpExtractScript(expected?: {
    readonly channelTab?: string;
    readonly rankTypeTab?: string;
    readonly periodTab?: string;
}): string {
    const expJson = JSON.stringify(expected ?? {});
    return `(function () {
    var exp = ${expJson};
    var doc = document;
    var pageTitle = (doc.title || "").trim();
    var bodyText = (doc.body && (doc.body.innerText || doc.body.textContent)) || "";
    if (/安全验证|滑动验证|人机验证|访问验证/.test(pageTitle + " " + bodyText.slice(0, 300))) {
        return {
            status: "captcha",
            observedSelection: { path: location.pathname, channelTab: "", rankTypeTab: "", periodTab: "" },
            books: [],
            message: "Qimao captcha detected"
        };
    }
    function selText(s) {
        var el = doc.querySelector(s);
        return el ? (el.textContent || "").replace(/\\s+/g, "").trim() : "";
    }
    var observed = {
        path: location.pathname,
        channelTab: selText(".qm-switch-tab .item.active"),
        rankTypeTab: selText(".child-tabs-item.menu-tab.active"),
        periodTab: selText(".date-type-tabs .tab.active")
    };
    if (exp.channelTab && observed.channelTab && observed.channelTab.indexOf(exp.channelTab) < 0) {
        return { status: "tab_mismatch", observedSelection: observed, books: [], message: "Channel tab mismatch" };
    }
    if (exp.rankTypeTab && observed.rankTypeTab && observed.rankTypeTab !== exp.rankTypeTab) {
        return { status: "tab_mismatch", observedSelection: observed, books: [], message: "Rank type tab mismatch" };
    }
    if (exp.periodTab && observed.periodTab && observed.periodTab !== exp.periodTab) {
        return { status: "tab_mismatch", observedSelection: observed, books: [], message: "Period tab mismatch" };
    }

    // 1. 建立 bookId <-> 书名 URL 映射（排除纯数字名次锚点与“最近更新”锚点）
    var byId = {};
    var titleToId = {};
    var anchors = doc.querySelectorAll("a[href*='/shuku/'], a[href*='/book/']");
    for (var aIdx = 0; aIdx < anchors.length; aIdx++) {
        var a = anchors[aIdx];
        var href = a.getAttribute("href") || "";
        var m = href.match(/\\/(?:shuku|book)\\/(\\d+)\\/?(?:[?#]|$)/);
        if (!m) continue;
        var bid = m[1];
        var t = (a.textContent || "").replace(/\\s+/g, " ").trim();
        if (!byId[bid]) byId[bid] = "";
        if (t && !/^\\d+$/.test(t) && !/^(最近更新|最新章节|立即阅读|加入书架)/.test(t)) {
            if (t.length > byId[bid].length) {
                byId[bid] = t;
            }
        }
    }
    for (var idKey in byId) {
        var normT = byId[idKey].replace(/\\s+/g, "");
        if (normT && !titleToId[normT]) titleToId[normT] = idKey;
    }

    // 2. 优先从结构化榜单卡片节点提取（若存在），保证精确绑定 bookId 与动态热度
    var cardNodes = doc.querySelectorAll(".rank-list li, .paihang-list li, li.qm-rank-item, .books-list li");
    var books = [];
    for (var c = 0; c < cardNodes.length; c++) {
        var li = cardNodes[c];
        var bookLink = li.querySelector("a[href*='/shuku/']");
        if (!bookLink) continue;
        var idMatch = (bookLink.getAttribute("href") || "").match(/\\/shuku\\/(\\d+)/);
        if (!idMatch) continue;
        var bookId = idMatch[1];
        var cardText = (li.innerText || li.textContent || "").trim();
        var cardLines = cardText.split(/\\r?\\n/).map(function (x) { return x.trim(); }).filter(Boolean);
        var titleEl = li.querySelector(".s-tit a, .book-title a, h3 a, h4 a");
        var title = titleEl ? (titleEl.textContent || "").trim() : (byId[bookId] || "");
        if (!title) continue;

        var heatMatch = cardText.match(/([\\d.]+(?:\\s*万)?)\\s*热度/);
        var wordsMatch = cardText.match(/([\\d.]+\\s*万?字)/);
        var statusMatch = cardText.match(/(连载中|已完结)/);
        var rankEl = li.querySelector(".num, .rank-num, .s-num");
        var rankNum = rankEl ? parseInt((rankEl.textContent || "").trim(), 10) : (books.length + 1);
        if (!Number.isFinite(rankNum) || rankNum <= 0) rankNum = books.length + 1;

        var authorEl = li.querySelector(".s-author, .author, a[href*='author']");
        var genreEls = li.querySelectorAll(".s-category, .tags span, .s-tags a, .book-tags span");
        var descEl = li.querySelector(".s-desc, .intro, .book-intro");
        var updateEl = li.querySelector(".s-update, .update, .latest-chapter");

        var author = authorEl ? (authorEl.textContent || "").replace(/^作者[：:]?\\s*/, "").trim() : "";
        var genre = genreEls.length > 0 ? (genreEls[0].textContent || "").trim() : "";
        var subGenre = genreEls.length > 1 ? (genreEls[1].textContent || "").trim() : "";

        // 若卡片未命中细粒度类名，从 cardLines 兜底补齐作者与分类
        if (!author) {
            for (var cl = 0; cl < cardLines.length; cl++) {
                var ln = cardLines[cl];
                if (ln === title || /^\\d{1,3}$/.test(ln)) continue;
                if (/热度|万?字$|^(连载中|已完结|立即阅读|加入书架)/.test(ln)) continue;
                if (!author) { author = ln; continue; }
                if (!genre) { genre = ln; continue; }
                if (!subGenre) { subGenre = ln; break; }
            }
        }

        books.push({
            rank: rankNum,
            bookId: bookId,
            title: title,
            author: author,
            genre: genre,
            subGenre: subGenre,
            status: statusMatch ? statusMatch[1] : "",
            wordsText: wordsMatch ? wordsMatch[1].replace(/\\s+/g, "") : "",
            heatText: heatMatch ? heatMatch[1].replace(/\\s+/g, "") : "",
            latestUpdate: updateEl ? (updateEl.textContent || "").replace(/^最近更新\\s*/, "").trim() : "",
            desc: descEl ? (descEl.textContent || "").replace(/\\s+/g, " ").trim() : "",
            url: "https://www.qimao.com/shuku/" + bookId + "/"
        });
    }

    // 3. 若未命中卡片 li 容器，回退至七猫整页文本行状态机解析
    if (books.length === 0) {
        var start = -1;
        var markers = ["日榜", "月榜", "大热榜", "新书榜", "完结榜", "收藏榜"];
        for (var mk = 0; mk < markers.length; mk++) {
            var pos = bodyText.indexOf(markers[mk]);
            if (pos >= 0 && (start < 0 || pos < start)) start = pos;
        }
        var lines = (start >= 0 ? bodyText.slice(start) : bodyText).split(/\\r?\\n/);
        var cur = null;
        var fieldIdx = 0;
        for (var i = 0; i < lines.length; i++) {
            var line = lines[i].trim();
            if (!line) continue;
            if (/^(上一页|下一页|跳转|友情链接[:：]?)$/.test(line)) {
                if (cur && cur.title && cur.author) books.push(cur);
                cur = null;
                break;
            }
            if (/^\\d{1,2}$/.test(line) && parseInt(line, 10) > 0 && parseInt(line, 10) < 100) {
                if (cur && cur.title && cur.author) books.push(cur);
                cur = {
                    rank: parseInt(line, 10),
                    bookId: "",
                    title: "",
                    author: "",
                    genre: "",
                    subGenre: "",
                    status: "",
                    wordsText: "",
                    heatText: "",
                    latestUpdate: "",
                    desc: "",
                    url: ""
                };
                fieldIdx = 0;
                continue;
            }
            if (!cur) continue;
            if (/^(加入书架|立即阅读|蝉联|榜首)/.test(line)) continue;
            var hm = line.match(/^([\\d.]+(?:\\s*万)?)\\s*热度(?:\\s*[\\uE000-\\uF8FF]+)?$/);
            if (hm) { cur.heatText = hm[1].replace(/\\s+/g, ""); continue; }
            if (line.indexOf("最近更新") === 0) { cur.latestUpdate = line.replace(/^最近更新\\s*/, ""); continue; }
            if (/^(连载中|已完结)$/.test(line)) { cur.status = line; continue; }
            if (/^[\\d.]+万?字$/.test(line)) { cur.wordsText = line; continue; }
            if (fieldIdx === 0) {
                cur.title = line;
                var matchedId = titleToId[line.replace(/\\s+/g, "")] || "";
                cur.bookId = matchedId;
                cur.url = matchedId ? ("https://www.qimao.com/shuku/" + matchedId + "/") : "";
                fieldIdx = 1;
                continue;
            }
            if (fieldIdx === 1) { cur.author = line; fieldIdx = 2; continue; }
            if (fieldIdx === 2) { cur.genre = line; fieldIdx = 3; continue; }
            if (fieldIdx === 3) { cur.subGenre = line; fieldIdx = 4; continue; }
            cur.desc += (cur.desc ? " " : "") + line;
        }
        if (cur && cur.title && cur.author) books.push(cur);
    }

    return {
        status: books.length > 0 ? "ok" : "empty",
        observedSelection: observed,
        books: books
    };
})()`;
}

/**
 * 构建七猫 Web 免费章阅读页（`/shuku/{bookId}-{chapterId}/`）正文提取脚本。
 * 严格保留每段原始引号（「」/“”），若章节提示需下载七猫 App 阅读则标 `app_only`。
 */
export function buildQimaoChapterCdpExtractScript(): string {
    return `(function () {
    var doc = document;
    var pageTitle = (doc.title || "").trim();
    var bodyText = (doc.body && (doc.body.innerText || doc.body.textContent)) || "";
    if (/安全验证|滑动验证|人机验证/.test(pageTitle + " " + bodyText.slice(0, 300))) {
        return {
            status: "captcha",
            chapterTitle: "",
            paragraphs: [],
            wordCountReported: null,
            publishedAtText: null,
            message: "Qimao reader captcha detected"
        };
    }

    var titleEl = doc.querySelector(".chapter-title, h1.title, .article-title, h1, h2.chapter-name");
    var chapterTitle = titleEl ? (titleEl.textContent || "").replace(/\\s+/g, " ").trim() : "";

    var articleEl = doc.querySelector(".article, #chapter-content, .chapter-content, .read-content, article");
    var paragraphs = [];
    if (articleEl) {
        var pNodes = articleEl.querySelectorAll("p");
        for (var i = 0; i < pNodes.length; i++) {
            var line = (pNodes[i].textContent || "").replace(/^[\\s\\u3000]+|[\\s\\u3000]+$/g, "");
            if (!line) continue;
            if (/下载七猫免费小说|打开七猫App继续阅读/.test(line)) continue;
            paragraphs.push(line);
        }
    }

    if (paragraphs.length === 0 && /下载七猫(?:免费小说)?\\s*APP|请前往七猫免费小说App继续阅读/i.test(bodyText)) {
        return {
            status: "app_only",
            chapterTitle: chapterTitle,
            paragraphs: [],
            wordCountReported: null,
            publishedAtText: null,
            message: "Chapter gated to Qimao mobile app"
        };
    }

    var wordsMatch = bodyText.match(/(?:本章字数|字数)[：:]?\\s*(\\d+)\\s*字?/);
    var dateMatch = bodyText.match(/(20\\d{2}-\\d{2}-\\d{2}(?:\\s+\\d{2}:\\d{2}(?::\\d{2})?)?)/);

    return {
        status: paragraphs.length > 0 ? "ok" : "empty",
        chapterTitle: chapterTitle,
        paragraphs: paragraphs,
        wordCountReported: wordsMatch ? parseInt(wordsMatch[1], 10) : null,
        publishedAtText: dateMatch ? dateMatch[1] : null
    };
})()`;
}
