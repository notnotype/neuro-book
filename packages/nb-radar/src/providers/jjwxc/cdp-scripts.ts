/**
 * 晋江文学城 Mode B（Chrome CDP）页面提取脚本集。
 *
 * 所有构建函数均返回零外部依赖的纯自包含 IIFE 字符串，可直接传给
 * CDP `Runtime.evaluate({ expression, returnByValue: true, awaitPromise: true })`。
 *
 * 合规红线：
 * - 仅用于作者本机已登录且已购买的 VIP 章节与更多评论翻页读取；
 * - 遇到未登录、未购买拦截或安全验证时立即返回明确状态码，绝不绕过鉴权；
 * - 评论提取脚本在浏览器端即忽略评论者昵称、UID、头像与 IP 属地。
 */

export interface JjwxcCdpBoardRawResult {
    readonly status: "ok" | "captcha" | "empty";
    readonly title: string;
    readonly channels: ReadonlyArray<{
        readonly channelName: string;
        readonly books: ReadonlyArray<{
            readonly novelId: string;
            readonly title: string;
            readonly author: string;
        }>;
    }>;
}

export interface JjwxcCdpChapterRawResult {
    readonly status: "ok" | "auth_required" | "locked" | "captcha";
    readonly chapterTitle: string;
    readonly paragraphs: readonly string[];
    readonly authorPsText: string | null;
    readonly wordCountReported: number | null;
    readonly publishedAtText: string | null;
    readonly message?: string;
}

export interface JjwxcCdpCommentRawItem {
    readonly rawCommentId: string;
    readonly text: string;
    readonly createdAtText: string | null;
    readonly rating: number | null;
    readonly chapterNumber: string | null;
    readonly nutritionBottles: number | null;
    readonly likeCount: number;
    readonly replyCount: number;
    readonly isAuthorReply: boolean;
}

export interface JjwxcCdpCommentsRawResult {
    readonly status: "ok" | "auth_required" | "captcha";
    readonly totalCount: number | null;
    readonly hasMore: boolean;
    readonly comments: readonly JjwxcCdpCommentRawItem[];
}

/**
 * 构建 topten.php 榜单列表页 CDP 兜底提取脚本（当直连遇临时风控时使用）。
 */
export function buildJjwxcToptenCdpScript(): string {
    return `(function () {
    var doc = document;
    var pageTitle = (doc.title || "").trim();
    var bodyText = (doc.body && (doc.body.innerText || doc.body.textContent)) || "";
    if (/安全验证|人机验证|滑动验证|访问过于频繁/.test(pageTitle + " " + bodyText.slice(0, 400))) {
        return { status: "captcha", title: pageTitle, channels: [] };
    }
    var standardChannels = [
        "古代言情", "现代言情", "古代穿越", "现代都市纯爱", "现代幻想纯爱",
        "古代纯爱", "衍生纯爱", "幻想现言", "奇幻言情", "未来游戏悬疑",
        "百合", "无CP", "二次元言情", "衍生言情", "衍生无cp",
        "未来幻想纯爱", "原创轻小说", "多元"
    ];
    var channelLookup = {};
    for (var c = 0; c < standardChannels.length; c++) {
        channelLookup[standardChannels[c].toLowerCase()] = standardChannels[c];
    }
    var idMap = {};
    var links = doc.querySelectorAll("a[href*='novelid=']");
    for (var i = 0; i < links.length; i++) {
        var a = links[i];
        var href = a.getAttribute("href") || "";
        var m = href.match(/novelid=(\\d+)/i);
        if (!m) continue;
        var t = (a.textContent || "").replace(/\\s+/g, " ").trim();
        if (!t || t.indexOf("向《") >= 0 || t.length > 40) continue;
        if (!idMap[t]) idMap[t] = m[1];
    }
    var lines = bodyText.split(/\\r?\\n/).map(function (l) { return l.trim(); }).filter(Boolean);
    var skipHeaders = /^(免费强推|vip强推|新晋作者|月榜|季榜|半年榜|长生殿|总分榜|字数榜|收入金榜|霸王票|霸王总榜|勤奋指数|完结金榜|新手金榜|栽培月榜|驻站|完结高分|千字金榜|完结全订榜)$/i;
    var curChannel = "";
    var channelMap = {};
    var channelOrder = [];
    var pendingTitle = "";
    for (var j = 0; j < lines.length; j++) {
        var line = lines[j];
        if (/上榜天数记录|榜单说明/.test(line)) break;
        if (skipHeaders.test(line)) {
            curChannel = "";
            pendingTitle = "";
            continue;
        }
        if (line.length > 30 && line.indexOf("·") > 0) continue;
        var canonicalChannel = channelLookup[line.toLowerCase()];
        if (canonicalChannel) {
            curChannel = canonicalChannel;
            if (!channelMap[curChannel]) {
                channelMap[curChannel] = [];
                channelOrder.push(curChannel);
            }
            pendingTitle = "";
            continue;
        }
        if (!curChannel) continue;
        if (!pendingTitle) {
            if (!idMap[line]) continue;
            pendingTitle = line;
        } else {
            channelMap[curChannel].push({
                novelId: idMap[pendingTitle],
                title: pendingTitle,
                author: line
            });
            pendingTitle = "";
        }
    }
    var channels = [];
    for (var k = 0; k < channelOrder.length; k++) {
        var name = channelOrder[k];
        if (channelMap[name].length > 0) {
            channels.push({ channelName: name, books: channelMap[name] });
        }
    }
    return {
        status: channels.length > 0 ? "ok" : "empty",
        title: pageTitle,
        channels: channels
    };
})()`;
}

/**
 * 构建已登录购买态 VIP 章节（或免费章）正文与「作者有话说」物理分离提取脚本。
 * - 物理克隆 `#noveltext` 并先摘除 `.readsmall`、`script`、`style`、标题区与站方提示；
 * - 原样保留段落分段与「」/“”等原始引号字符。
 */
export function buildJjwxcVipChapterExtractScript(): string {
    return `(function () {
    var doc = document;
    var titleText = (doc.title || "").trim();
    var fullText = (doc.body && (doc.body.innerText || doc.body.textContent)) || "";
    if (/安全验证|人机验证|滑动验证/.test(titleText + " " + fullText.slice(0, 400))) {
        return {
            status: "captcha",
            chapterTitle: "",
            paragraphs: [],
            authorPsText: null,
            wordCountReported: null,
            publishedAtText: null,
            message: "JJWXC captcha challenge detected"
        };
    }
    var novelEl = doc.querySelector("#noveltext, .noveltext");
    if (!novelEl) {
        if (/请登录|VIP章节|购买本章|余额不足|尚未购买|my\\.jjwxc\\.net\\/login/i.test(doc.documentElement.innerHTML || "")) {
            return {
                status: "auth_required",
                chapterTitle: "",
                paragraphs: [],
                authorPsText: null,
                wordCountReported: null,
                publishedAtText: null,
                message: "VIP chapter requires authenticated purchased session"
            };
        }
    }
    if (/章节已被锁定|作者锁定了本章节|本章节已被锁定|\\[锁\\]/.test(fullText) && (!novelEl || (novelEl.textContent || "").trim().length < 80)) {
        return {
            status: "locked",
            chapterTitle: "",
            paragraphs: [],
            authorPsText: null,
            wordCountReported: null,
            publishedAtText: null,
            message: "Chapter is locked"
        };
    }
    if (!novelEl) {
        return {
            status: "auth_required",
            chapterTitle: "",
            paragraphs: [],
            authorPsText: null,
            wordCountReported: null,
            publishedAtText: null,
            message: "Missing #noveltext container"
        };
    }

    var h2 = novelEl.querySelector("h2") || doc.querySelector(".noveltext h2, h2");
    var chapterTitle = h2 ? (h2.textContent || "").replace(/\\s+/g, " ").trim() : "";

    var authorNotes = [];
    var noteNodes = doc.querySelectorAll(".readsmall");
    for (var i = 0; i < noteNodes.length; i++) {
        var noteClone = noteNodes[i].cloneNode(true);
        var noteRemove = noteClone.querySelectorAll("script, style");
        for (var r = 0; r < noteRemove.length; r++) {
            noteRemove[r].parentNode && noteRemove[r].parentNode.removeChild(noteRemove[r]);
        }
        var brs = noteClone.querySelectorAll("br");
        for (var b = 0; b < brs.length; b++) {
            brs[b].replaceWith("\\n");
        }
        var rawNote = (noteClone.textContent || "")
            .replace(/^\\s*作者有话(?:要)?说\\s*[：:]?\\s*/, "")
            .split(/\\r?\\n/)
            .map(function (line) { return line.replace(/^[\\s\\u3000]+|[\\s\\u3000]+$/g, ""); })
            .filter(Boolean)
            .join("\\n");
        if (rawNote) authorNotes.push(rawNote);
    }

    var clone = novelEl.cloneNode(true);
    var stripSelectors = "script, style, .readsmall, h2, #favoriteshow_3, div[id^='favoriteshow'], font[color='#cccccc'], .anti-piracy";
    var junk = clone.querySelectorAll(stripSelectors);
    for (var j = 0; j < junk.length; j++) {
        if (junk[j].parentNode) junk[j].parentNode.removeChild(junk[j]);
    }
    var cloneBrs = clone.querySelectorAll("br");
    for (var k = 0; k < cloneBrs.length; k++) {
        cloneBrs[k].replaceWith("\\n");
    }
    var blocks = clone.querySelectorAll("p, div");
    for (var p = 0; p < blocks.length; p++) {
        blocks[p].append("\\n");
    }
    var rawBody = clone.textContent || "";
    var paragraphs = rawBody
        .split(/\\r?\\n/)
        .map(function (line) {
            return line.replace(/^[\\s\\u3000]+|[\\s\\u3000]+$/g, "");
        })
        .filter(function (line) {
            if (!line) return false;
            if (/^晋江文学城独发|^支持正版，谢绝转载|^插入书签$/.test(line)) return false;
            return true;
        });

    if (paragraphs.length === 0 && /VIP章节|购买本章|请先登录/.test(fullText)) {
        return {
            status: "auth_required",
            chapterTitle: chapterTitle,
            paragraphs: [],
            authorPsText: authorNotes.length ? authorNotes.join("\\n") : null,
            wordCountReported: null,
            publishedAtText: null,
            message: "VIP content gated"
        };
    }

    var wordMatch = fullText.match(/字数[：:]\\s*(\\d+)/);
    var dateMatch = fullText.match(/(20\\d{2}-\\d{2}-\\d{2}\\s+\\d{2}:\\d{2}:\\d{2})/);

    return {
        status: "ok",
        chapterTitle: chapterTitle,
        paragraphs: paragraphs,
        authorPsText: authorNotes.length ? authorNotes.join("\\n") : null,
        wordCountReported: wordMatch ? parseInt(wordMatch[1], 10) : null,
        publishedAtText: dateMatch ? dateMatch[1] : null
    };
})()`;
}

/**
 * 构建登录态评论翻页（章评楼 / 长短书评列表）提取脚本。
 * 浏览器侧直接忽略网友昵称、头像、UID，仅提取结构化作品反馈与营养液信号。
 */
export function buildJjwxcCommentsPageExtractScript(): string {
    return `(function () {
    var doc = document;
    var fullText = (doc.body && (doc.body.innerText || doc.body.textContent)) || "";
    if (/安全验证|人机验证|滑动验证/.test((doc.title || "") + " " + fullText.slice(0, 300))) {
        return { status: "captcha", totalCount: null, hasMore: false, comments: [] };
    }
    var candidates = doc.querySelectorAll("div.readtd, table[id^='comment_'], div[id^='comment_'], .comment-item");
    var comments = [];
    var seenIds = {};
    for (var i = 0; i < candidates.length; i++) {
        var el = candidates[i];
        var elId = el.getAttribute("id") || "";
        var hasItemClass = el.classList.contains("readtd") || el.classList.contains("comment-item");
        if (!hasItemClass && !/^comment_\d+$/.test(elId)) {
            continue;
        }
        var rawId = el.getAttribute("data-commentid") || elId || ("idx_" + i);
        rawId = rawId.replace(/^comment_/, "");
        if (seenIds[rawId]) continue;
        var bodyEl = el.querySelector("[id^='commentbody_'], .commentbody, .comment-content");
        if (!bodyEl) continue;
        var bodyClone = bodyEl.cloneNode(true);
        var authorReplies = bodyClone.querySelectorAll(".authorreply, .author-reply");
        for (var a = 0; a < authorReplies.length; a++) {
            if (authorReplies[a].parentNode) authorReplies[a].parentNode.removeChild(authorReplies[a]);
        }
        var metaText = (el.textContent || "").replace(/\\s+/g, " ");
        var contentText = (bodyClone.textContent || "").trim();
        if (!contentText) continue;
        seenIds[rawId] = true;

        var scoreMatch = metaText.match(/打分[：:]\\s*(-?\\d+)/);
        var timeMatch = metaText.match(/发表时间[：:]\\s*(20\\d{2}-\\d{2}-\\d{2}(?:\\s+\\d{2}:\\d{2}:\\d{2})?)/);
        var chapMatch = metaText.match(/所评章节[：:]\\s*(\\d+)/);
        var nutMatch = metaText.match(/(?:营养液\\s*[+＋]?\\s*|灌溉营养液\\s*)(\\d+)/);
        var likeMatch = metaText.match(/(?:赞同?|点赞)\\s*[\\(（\\[]?\\s*(\\d+)/);
        var replyNodes = el.querySelectorAll(".replyitem, .comment_reply, tr[id^='reply_']");
        var replyCountMatch = metaText.match(/回复\\s*[\\(（\\[]?\\s*(\\d+)/);
        var hasAuthor = Boolean(
            el.querySelector(".authorreply, .author-reply") ||
            /作者(?:大人)?回复[：:]/.test(metaText)
        );

        comments.push({
            rawCommentId: String(rawId),
            text: contentText,
            createdAtText: timeMatch ? timeMatch[1] : null,
            rating: scoreMatch ? parseInt(scoreMatch[1], 10) : null,
            chapterNumber: chapMatch ? chapMatch[1] : null,
            nutritionBottles: nutMatch ? parseInt(nutMatch[1], 10) : null,
            likeCount: likeMatch ? parseInt(likeMatch[1], 10) : 0,
            replyCount: replyCountMatch ? parseInt(replyCountMatch[1], 10) : replyNodes.length,
            isAuthorReply: hasAuthor
        });
    }
    var totalMatch = fullText.match(/共\\s*(\\d+)\\s*(?:条评论|篇长评|条)/);
    var hasMore = Boolean(doc.querySelector("a[href*='page=']:not(.current), .page_next")) || /下一页/.test(fullText);
    return {
        status: "ok",
        totalCount: totalMatch ? parseInt(totalMatch[1], 10) : null,
        hasMore: hasMore,
        comments: comments
    };
})()`;
}
