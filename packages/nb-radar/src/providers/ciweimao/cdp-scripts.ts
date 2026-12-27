/**
 * 刺猬猫 Mode B（Chrome CDP）阅读页正文、作者的话与二次元段落间帖（`tsukkomi`）提取脚本集。
 *
 * 所有构建函数均返回零外部依赖的纯自包含 IIFE 字符串，用于：
 * 1. 已登录阅读页 `.J_BookRead` 正文段落与 `.author_say` 物理分离（并物理摘除段尾间帖计数气泡节点，防止数字混入正文）；
 * 2. 提取每段 `data-paragraph-id`、段评吐槽数、点赞数、回复数与间帖热评列表；
 * 3. `rank-index` 在极端风控下的 CDP 兜底提取。
 */

export interface CiweimaoCdpTsukkomiCommentItem {
    readonly rawCommentId: string;
    readonly text: string;
    readonly likeCount: number;
    readonly replyCount: number;
    readonly isAuthorReply: boolean;
    readonly createdAtText: string | null;
}

export interface CiweimaoCdpParagraphRawItem {
    readonly paraIndex: number;
    readonly nativeParagraphId: string | null;
    readonly text: string;
    readonly commentCount: number;
    readonly comments: readonly CiweimaoCdpTsukkomiCommentItem[];
}

export interface CiweimaoCdpChapterAndTsukkomiRawResult {
    readonly status: "ok" | "auth_required" | "captcha" | "empty";
    readonly chapterTitle: string;
    readonly authorPsText: string | null;
    readonly wordCountReported: number | null;
    readonly publishedAtText: string | null;
    readonly paragraphs: readonly CiweimaoCdpParagraphRawItem[];
    /** 页面上见到过任一间帖气泡或计数属性。 */
    readonly countBadgeObserved?: boolean;
    readonly message?: string;
}

export interface CiweimaoCdpRankSectionRaw {
    readonly header: string;
    readonly entries: ReadonlyArray<{
        readonly rank: number;
        readonly bookId: string;
        readonly title: string;
        readonly author: string;
        readonly genre: string;
        readonly metricText: string;
    }>;
}

export interface CiweimaoCdpRankIndexRawResult {
    readonly status: "ok" | "captcha" | "empty";
    readonly sections: readonly CiweimaoCdpRankSectionRaw[];
}

/**
 * 构建刺猬猫已登录阅读页（`/chapter/{chapterId}`）正文 + `.author_say` + 段落间帖（`tsukkomi`）自包含提取脚本。
 *
 * 关键细节：
 * - 刺猬猫阅读页正文段 `<p class="chapter" data-paragraph-id="...">` 末尾往往内嵌
 *   `<i class="tsukkomi-num">23</i>` / `<span class="num">23</span>` 气泡节点；脚本先读出计数，再从克隆节点中
 *   物理移除气泡元素与内嵌脚本，确保 `para.text` 100% 纯净并原样保留原始引号（「」/『』/“”）。
 * - `.author_say`（无论在 `.J_BookRead` 内外）均先独立提取并从正文容器中物理剥离。
 * - 间帖热评同时支持从页面预挂载数据（`window.__TSUKKOMI_DATA__` / `data-tsukkomi-json`）、
 *   已展开/预渲染的段评列表（`.tsukkomi-list[data-paragraph-id]` / `#J_TsukkomiList`）中关联提取，
 *   并在浏览器端直接丢弃读者昵称、头像与 UID。
 */
export function buildCiweimaoChapterAndTsukkomiCdpScript(): string {
    return `(function () {
    var doc = document;
    var pageTitle = (doc.title || "").trim();
    var bodyText = (doc.body && (doc.body.innerText || doc.body.textContent)) || "";
    if (/安全验证|滑动验证|人机验证|极验/.test(pageTitle + " " + bodyText.slice(0, 350))) {
        return {
            status: "captcha",
            chapterTitle: "",
            authorPsText: null,
            wordCountReported: null,
            publishedAtText: null,
            paragraphs: [],
            message: "Ciweimao captcha challenge detected"
        };
    }

    var readBox = doc.querySelector(".J_BookRead, #J_BookRead, #J_BookCnt .J_BookRead");
    var htmlSource = doc.documentElement ? (doc.documentElement.innerHTML || "") : "";
    var isLoginShell =
        !readBox ||
        (readBox.querySelectorAll("p").length === 0 &&
            (/请先登录|登录后阅读|购买本章|订阅本章|my_encrypt|login/i.test(bodyText + " " + htmlSource.slice(0, 2000))));

    if (isLoginShell) {
        return {
            status: "auth_required",
            chapterTitle: "",
            authorPsText: null,
            wordCountReported: null,
            publishedAtText: null,
            paragraphs: [],
            message: "Ciweimao chapter requires authenticated logged-in session"
        };
    }

    var titleEl = doc.querySelector("h1.chapter, .chapter-title, #J_BookCnt h3.chapter, h1, h3.chapter");
    var chapterTitle = titleEl ? (titleEl.textContent || "").replace(/\\s+/g, " ").trim() : "";

    // 1. 独立提取所有 .author_say（作者的话），绝不混入正文
    var authorNotes = [];
    var authorNodes = doc.querySelectorAll(".author_say, .author-say, #J_AuthorSay");
    for (var a = 0; a < authorNodes.length; a++) {
        var noteClone = authorNodes[a].cloneNode(true);
        var noteJunk = noteClone.querySelectorAll("script, style, .author-title, .tit");
        for (var nj = 0; nj < noteJunk.length; nj++) {
            if (noteJunk[nj].parentNode) noteJunk[nj].parentNode.removeChild(noteJunk[nj]);
        }
        var noteBrs = noteClone.querySelectorAll("br");
        for (var nb = 0; nb < noteBrs.length; nb++) {
            noteBrs[nb].replaceWith("\\n");
        }
        var cleanedNote = (noteClone.textContent || "")
            .replace(/^\\s*作者(?:的话|有话说)\\s*[：:]?\\s*/, "")
            .split(/\\r?\\n/)
            .map(function (l) { return l.replace(/^[\\s\\u3000]+|[\\s\\u3000]+$/g, ""); })
            .filter(Boolean)
            .join("\\n");
        if (cleanedNote) authorNotes.push(cleanedNote);
    }

    // 2. 收集页面中已加载/挂载的间帖（tsukkomi）列表，按 nativeParagraphId 归档
    var tsukkomiByPid = {};
    var countBadgeObserved = false;
    function pushTsukkomi(pid, item) {
        if (!pid || !item || !item.text) return;
        if (!tsukkomiByPid[pid]) tsukkomiByPid[pid] = [];
        tsukkomiByPid[pid].push(item);
    }

    // 2a. 支持全局缓存对象（如阅读页异步注水挂载的间帖字典）
    var globalCache = window.__TSUKKOMI_CACHE__ || window.__TSUKKOMI_DATA__;
    if (globalCache && typeof globalCache === "object") {
        for (var cachePid in globalCache) {
            var arr = globalCache[cachePid];
            if (!Array.isArray(arr)) continue;
            for (var ci = 0; ci < arr.length; ci++) {
                var rawC = arr[ci] || {};
                var txt = String(rawC.tsukkomi_content || rawC.content || rawC.text || "").trim();
                if (!txt) continue;
                pushTsukkomi(String(cachePid), {
                    rawCommentId: String(rawC.tsukkomi_id || rawC.comment_id || rawC.id || (cachePid + "_" + ci)),
                    text: txt,
                    likeCount: parseInt(String(rawC.like_amount || rawC.like_count || rawC.likes || 0), 10) || 0,
                    replyCount: parseInt(String(rawC.reply_amount || rawC.reply_count || rawC.replies || 0), 10) || 0,
                    isAuthorReply: Boolean(rawC.is_author || rawC.author_reply),
                    createdAtText: rawC.ctime || rawC.created_at || null
                });
            }
        }
    }

    // 2b. 支持 DOM 间帖抽屉与按 data-paragraph-id 关联的间帖容器（#J_TsukkomiList / .tsukkomi-list / .tsukkomi-box）
    var panelLists = doc.querySelectorAll("[data-tsukkomi-for], .tsukkomi-list[data-paragraph-id], #J_TsukkomiList[data-paragraph-id]");
    for (var pl = 0; pl < panelLists.length; pl++) {
        var panel = panelLists[pl];
        var targetPid = panel.getAttribute("data-tsukkomi-for") || panel.getAttribute("data-paragraph-id") || "";
        if (!targetPid) continue;
        var items = panel.querySelectorAll("li, .tsukkomi-item, .comment-item");
        for (var ii = 0; ii < items.length; ii++) {
            var liEl = items[ii];
            var cid = liEl.getAttribute("data-tsukkomi-id") || liEl.getAttribute("data-id") || (targetPid + "_dom_" + ii);
            var contentNode = liEl.querySelector(".tsukkomi-content, .comment-content, .cnt, p.text, p");
            var cText = contentNode ? (contentNode.textContent || "").trim() : "";
            if (!cText) continue;

            var likeNode = liEl.querySelector(".like-num, .J_LikeNum, .praise-num, [data-likes]");
            var replyNode = liEl.querySelector(".reply-num, .J_ReplyNum, [data-replies]");
            var dateNode = liEl.querySelector(".time, .date, .ctime");
            var metaStr = (liEl.textContent || "").replace(/\\s+/g, " ");

            var likes = 0;
            if (likeNode) {
                likes = parseInt((likeNode.getAttribute("data-likes") || likeNode.textContent || "").replace(/[^\\d]/g, ""), 10) || 0;
            } else {
                var lm = metaStr.match(/(?:赞|点赞)\\s*[\\(（]?\\s*(\\d+)/);
                if (lm) likes = parseInt(lm[1], 10) || 0;
            }

            var replies = 0;
            if (replyNode) {
                replies = parseInt((replyNode.getAttribute("data-replies") || replyNode.textContent || "").replace(/[^\\d]/g, ""), 10) || 0;
            } else {
                var rm = metaStr.match(/回复\\s*[\\(（]?\\s*(\\d+)/);
                if (rm) replies = parseInt(rm[1], 10) || 0;
            }

            var isAuthor = Boolean(
                liEl.querySelector(".author-tag, .badge-author, .author-reply") ||
                /作者(?:本人|回复)/.test(metaStr)
            );
            var timeMatch = (dateNode ? (dateNode.textContent || "") : metaStr).match(/(20\\d{2}-\\d{2}-\\d{2}(?:\\s+\\d{2}:\\d{2}(?::\\d{2})?)?)/);

            pushTsukkomi(targetPid, {
                rawCommentId: String(cid),
                text: cText,
                likeCount: likes,
                replyCount: replies,
                isAuthorReply: isAuthor,
                createdAtText: timeMatch ? timeMatch[1] : null
            });
        }
    }

    // 3. 提取 .J_BookRead 内的正文段落，物理剔除 .author_say 与段尾间帖气泡数字节点
    var pNodes = readBox.querySelectorAll("p.chapter, p[data-paragraph-id], p[data-pid], p");
    var paragraphs = [];
    for (var i = 0; i < pNodes.length; i++) {
        var p = pNodes[i];
        if (p.closest && p.closest(".author_say, .author-say, #J_AuthorSay, .tsukkomi-list, #J_TsukkomiList")) {
            continue;
        }
        var nativePid =
            p.getAttribute("data-paragraph-id") ||
            p.getAttribute("data-pid") ||
            p.getAttribute("data-segid") ||
            null;

        // 读取气泡吐槽数：属性优先，其次段尾间帖气泡元素
        var countAttr = p.getAttribute("data-tsukkomi-count") || p.getAttribute("data-count");
        var bubbleEl = p.querySelector(".tsukkomi-num, .J_Tsukkomi, i.num, span.tsukkomi-count, a.tsukkomi-btn");
        if (countAttr !== null || bubbleEl) countBadgeObserved = true;
        var commentCount = 0;
        if (countAttr !== null && /^\\d+$/.test(countAttr.trim())) {
            commentCount = parseInt(countAttr.trim(), 10);
        } else if (bubbleEl) {
            var bNum = parseInt((bubbleEl.textContent || "").replace(/[^\\d]/g, ""), 10);
            if (Number.isFinite(bNum)) commentCount = bNum;
        }

        // 克隆段落节点并物理剥离气泡计数、脚本、样式与水印，确保小说正文和引号零污染
        var pClone = p.cloneNode(true);
        var pJunk = pClone.querySelectorAll(
            "script, style, .tsukkomi-num, .J_Tsukkomi, i.num, span.tsukkomi-count, a.tsukkomi-btn, .watermark"
        );
        for (var pj = 0; pj < pJunk.length; pj++) {
            if (pJunk[pj].parentNode) pJunk[pj].parentNode.removeChild(pJunk[pj]);
        }

        var pText = (pClone.textContent || "").replace(/^[\\s\\u3000]+|[\\s\\u3000]+$/g, "");
        if (!pText) continue;

        var matchedComments = nativePid && tsukkomiByPid[nativePid] ? tsukkomiByPid[nativePid] : [];
        if (commentCount < matchedComments.length) {
            commentCount = matchedComments.length;
        }

        paragraphs.push({
            paraIndex: paragraphs.length,
            nativeParagraphId: nativePid,
            text: pText,
            commentCount: commentCount,
            comments: matchedComments
        });
    }

    if (paragraphs.length === 0 && authorNotes.length === 0) {
        return {
            status: "auth_required",
            chapterTitle: chapterTitle,
            authorPsText: null,
            wordCountReported: null,
            publishedAtText: null,
            paragraphs: [],
            message: "Empty .J_BookRead content (likely unauthenticated or encrypted shell)"
        };
    }

    var wordMatch = bodyText.match(/字数[：:]?\\s*(\\d+)/);
    var pubMatch = bodyText.match(/(20\\d{2}-\\d{2}-\\d{2}(?:\\s+\\d{2}:\\d{2}(?::\\d{2})?)?)/);

    return {
        status: "ok",
        chapterTitle: chapterTitle,
        authorPsText: authorNotes.length > 0 ? authorNotes.join("\\n") : null,
        wordCountReported: wordMatch ? parseInt(wordMatch[1], 10) : null,
        publishedAtText: pubMatch ? pubMatch[1] : null,
        countBadgeObserved: countBadgeObserved,
        paragraphs: paragraphs
    };
})()`;
}

/**
 * 构建 `rank-index` 9 榜 CDP 兜底提取脚本（防封面空 anchor 覆盖书名）。
 */
export function buildCiweimaoRankIndexCdpScript(): string {
    return `(function () {
    var doc = document;
    var pageTitle = (doc.title || "").trim();
    var bodyText = (doc.body && (doc.body.innerText || doc.body.textContent)) || "";
    if (/安全验证|滑动验证|人机验证/.test(pageTitle + " " + bodyText.slice(0, 300))) {
        return { status: "captcha", sections: [] };
    }
    var headers = ["点击榜", "收藏榜", "推荐榜", "订阅榜", "月票榜", "吐槽榜", "新书榜", "刀片榜", "更新榜"];

    function cleanTitle(t) {
        return t.replace(/^\\d+\\[[^\\]]*\\]/, "").replace(/\\s+[\\d.]+(?:万|亿)?$/, "").trim();
    }
    var titleToId = {};
    var links = doc.querySelectorAll("a[href*='/book/']");
    var byId = {};
    for (var l = 0; l < links.length; l++) {
        var href = links[l].getAttribute("href") || "";
        var m = href.match(/\\/book\\/(\\d+)/);
        if (!m) continue;
        var bid = m[1];
        var txt = cleanTitle((links[l].textContent || "").replace(/\\s+/g, " ").trim());
        if (!byId[bid]) byId[bid] = "";
        if (txt && txt.length > byId[bid].length) byId[bid] = txt;
    }
    for (var id in byId) {
        var norm = byId[id].replace(/\\s+/g, "");
        if (norm && !titleToId[norm]) titleToId[norm] = id;
    }

    var lines = bodyText.split(/\\r?\\n/).map(function (s) { return s.trim(); }).filter(Boolean);
    var sections = [];
    var curHeader = "";
    var curEntries = [];
    for (var i = 0; i < lines.length; i++) {
        var line = lines[i];
        if (headers.indexOf(line) >= 0) {
            if (curHeader && curEntries.length > 0) {
                sections.push({ header: curHeader, entries: curEntries });
            }
            curHeader = line;
            curEntries = [];
            continue;
        }
        if (!curHeader) continue;
        if (/^(周榜|月榜|总榜|更多)$/.test(line)) continue;
        if (line === "NO.1" && i + 3 < lines.length) {
            var t1 = lines[i + 1] || "";
            var a1 = lines[i + 2] || "";
            var v1 = lines[i + 3] || "";
            if (headers.indexOf(v1) >= 0) continue;
            curEntries.push({
                rank: 1,
                bookId: titleToId[t1.replace(/\\s+/g, "")] || "",
                title: t1,
                author: a1,
                genre: "",
                metricText: v1
            });
            i += 3;
            continue;
        }
        var rm = line.match(/^(\\d{1,2})\\[(.+?)\\](.+)$/);
        if (rm) {
            var nextVal = i + 1 < lines.length ? lines[i + 1] : "";
            var metric = "";
            if (/^[\\d.]+(?:万|亿)?$/.test(nextVal)) {
                metric = nextVal;
                i++;
            }
            var bTitle = rm[3].trim();
            curEntries.push({
                rank: parseInt(rm[1], 10),
                bookId: titleToId[bTitle.replace(/\\s+/g, "")] || "",
                title: bTitle,
                author: "",
                genre: rm[2].trim(),
                metricText: metric
            });
        }
    }
    if (curHeader && curEntries.length > 0) {
        sections.push({ header: curHeader, entries: curEntries });
    }
    return {
        status: sections.length > 0 ? "ok" : "empty",
        sections: sections
    };
})()`;
}
