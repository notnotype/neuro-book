/* ============================================================================
 * nbdev 评审流程自由设计 —— 全交互状态机与渲染引擎
 * 零外部依赖，离线与沙箱 srcdoc iframe 均安全运行
 * ============================================================================ */
(() => {
    "use strict";

    // ---- Safe Storage Helper (sandboxed srcdoc iframe forbids localStorage) ----
    const memStore = new Map();
    const store = {
        get(key) {
            try { return window.localStorage.getItem(key); } catch { return memStore.get(key) ?? null; }
        },
        set(key, val) {
            try { window.localStorage.setItem(key, val); } catch { memStore.set(key, val); }
        },
        del(key) {
            try { window.localStorage.removeItem(key); } catch { memStore.delete(key); }
        },
    };

    // ---- Inline Lucide SVG Icons (crisp 1.75px stroke, zero external requests) ----
    const ICON_PATHS = {
        "arrow-left": '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
        "arrow-down": '<path d="M12 5v14"/><path d="m19 12-7 7-7-7"/>',
        "chevron-down": '<path d="m6 9 6 6 6-6"/>',
        "chevron-right": '<path d="m9 18 6-6-6-6"/>',
        "chevron-left": '<path d="m15 18-6-6 6-6"/>',
        "panel-left-close": '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/><path d="m16 15-3-3 3-3"/>',
        "panel-left-open": '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M9 3v18"/><path d="m14 9 3 3-3 3"/>',
        "inbox": '<polyline points="22 12 16 12 14 15 10 15 8 12 2 12"/><path d="M5.45 5.11 2 12v6a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-6l-3.45-6.89A2 2 0 0 0 16.76 4H7.24a2 2 0 0 0-1.79 1.11z"/>',
        "layers": '<path d="m12.83 2.18a2 2 0 0 0-1.66 0L2.6 6.08a1 1 0 0 0 0 1.83l8.58 3.91a2 2 0 0 0 1.66 0l8.58-3.9a1 1 0 0 0 0-1.83Z"/><path d="m22 17.65-9.17 4.16a2 2 0 0 1-1.66 0L2 17.65"/><path d="m22 12.65-9.17 4.16a2 2 0 0 1-1.66 0L2 12.65"/>',
        "file-text": '<path d="M15 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V7Z"/><path d="M14 2v4a2 2 0 0 0 2 2h4"/><path d="M10 9H8"/><path d="M16 13H8"/><path d="M16 17H8"/>',
        "terminal": '<polyline points="4 17 10 11 4 5"/><line x1="12" x2="20" y1="19" y2="19"/>',
        "activity": '<path d="M22 12h-2.48a2 2 0 0 0-1.93 1.46l-2.35 8.36a.25.25 0 0 1-.48 0L9.24 2.18a.25.25 0 0 0-.48 0l-2.35 8.36A2 2 0 0 1 4.49 12H2"/>',
        "git-branch": '<line x1="6" x2="6" y1="3" y2="15"/><circle cx="18" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M18 9a9 9 0 0 1-9 9"/>',
        "menu": '<line x1="4" x2="20" y1="12" y2="12"/><line x1="4" x2="20" y1="6" y2="6"/><line x1="4" x2="20" y1="18" y2="18"/>',
        "search": '<circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/>',
        "sun": '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>',
        "moon": '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
        "highlighter": '<path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>',
        "monitor": '<rect width="20" height="14" x="2" y="3" rx="2"/><line x1="8" x2="16" y1="21" y2="21"/><line x1="12" x2="12" y1="17" y2="21"/>',
        "smartphone": '<rect width="14" height="20" x="5" y="2" rx="2" ry="2"/><path d="M12 18h.01"/>',
        "maximize": '<path d="M8 3H5a2 2 0 0 0-2 2v3"/><path d="M21 8V5a2 2 0 0 0-2-2h-3"/><path d="M3 16v3a2 2 0 0 0 2 2h3"/><path d="M16 21h3a2 2 0 0 0 2-2v-3"/>',
        "ellipsis": '<circle cx="12" cy="12" r="1"/><circle cx="19" cy="12" r="1"/><circle cx="5" cy="12" r="1"/>',
        "x": '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
        "check": '<path d="M20 6 9 17l-5-5"/>',
        "check-circle": '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
        "alert-triangle": '<path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4"/><path d="M12 17h.01"/>',
        "locate": '<line x1="2" x2="5" y1="12" y2="12"/><line x1="19" x2="22" y1="12" y2="12"/><line x1="12" x2="12" y1="2" y2="5"/><line x1="12" x2="12" y1="19" y2="22"/><circle cx="12" cy="12" r="7"/><circle cx="12" cy="12" r="2"/>',
        "pencil": '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/>',
        "trash": '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>',
        "image": '<rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>',
        "columns": '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M12 3v18"/>',
        "sliders": '<line x1="21" x2="14" y1="4" y2="4"/><line x1="10" x2="3" y1="4" y2="4"/><line x1="21" x2="12" y1="12" y2="12"/><line x1="8" x2="3" y1="12" y2="12"/><line x1="21" x2="16" y1="20" y2="20"/><line x1="12" x2="3" y1="20" y2="20"/><line x1="14" x2="14" y1="2" y2="6"/><line x1="8" x2="8" y1="10" y2="14"/><line x1="16" x2="16" y1="18" y2="22"/>',
        "zoom-in": '<circle cx="11" cy="11" r="8"/><line x1="21" x2="16.65" y1="21" y2="16.65"/><line x1="11" x2="11" y1="8" y2="14"/><line x1="8" x2="14" y1="11" y2="11"/>',
        "zoom-out": '<circle cx="11" cy="11" r="8"/><line x1="21" x2="16.65" y1="21" y2="16.65"/><line x1="8" x2="14" y1="11" y2="11"/>',
        "history": '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>',
        "send": '<path d="M14.536 21.686a.5.5 0 0 0 .937-.024l6.5-19a.496.496 0 0 0-.635-.635l-19 6.5a.5.5 0 0 0-.024.937l7.93 3.18a2 2 0 0 1 1.112 1.11z"/><path d="m21.854 2.147-10.94 10.939"/>',
        "message-plus": '<path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/><path d="M12 7v6"/><path d="M9 10h6"/>',
        "eye": '<path d="M2.062 12.348a1 1 0 0 1 0-.696 10.75 10.75 0 0 1 19.876 0 1 1 0 0 1 0 .696 10.75 10.75 0 0 1-19.876 0"/><circle cx="12" cy="12" r="3"/>',
        "eye-off": '<path d="M10.733 5.076a10.744 10.744 0 0 1 11.205 6.575 1 1 0 0 1 0 .696 10.747 10.747 0 0 1-1.444 2.49"/><path d="M14.084 14.158a3 3 0 0 1-4.242-4.242"/><path d="M17.479 17.499a10.75 10.75 0 0 1-15.417-5.151 1 1 0 0 1 0-.696 10.75 10.75 0 0 1 4.446-5.143"/><path d="m2 2 20 20"/>',
        "wifi-off": '<path d="M12 20h.01"/><path d="M8.5 16.429a5 5 0 0 1 7 0"/><path d="M5 12.859a10 10 0 0 1 5.17-2.69"/><path d="M19 12.859a10 10 0 0 0-2.007-1.523"/><path d="M2 8.82a15 15 0 0 1 4.177-2.643"/><path d="M22 8.82a15 15 0 0 0-11.288-3.764"/><path d="m2 2 20 20"/>',
        "minimize": '<path d="M8 3v3a2 2 0 0 1-2 2H3"/><path d="M21 8h-3a2 2 0 0 1-2-2V3"/><path d="M3 16h3a2 2 0 0 1 2 2v3"/><path d="M16 21v-3a2 2 0 0 1 2-2h3"/>',
        "external-link": '<path d="M15 3h6v6"/><path d="M10 14 21 3"/><path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6"/>',
        "bell": '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
        "list-checks": '<path d="m3 17 2 2 4-4"/><path d="m3 7 2 2 4-4"/><path d="M13 6h8"/><path d="M13 12h8"/><path d="M13 18h8"/>',
        "rotate-ccw": '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
        "move-horizontal": '<polyline points="18 8 22 12 18 16"/><polyline points="6 8 2 12 6 16"/><line x1="2" x2="22" y1="12" y2="12"/>',
    };

    function icon(name) {
        return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name] || ""}</svg>`;
    }
    function hydrateIcons(root = document) {
        for (const el of root.querySelectorAll("[data-icon]")) {
            el.innerHTML = icon(el.getAttribute("data-icon"));
        }
    }
    function esc(str) {
        return String(str ?? "")
            .replace(/&/g, "&amp;")
            .replace(/</g, "&lt;")
            .replace(/>/g, "&gt;")
            .replace(/"/g, "&quot;");
    }

    // ---- Build Sequential Agent Marks across the 12 real gap-board figures ----
    const GAP_FIGURES = [
        { id: "why", title: "为什么总不如稿子好看", lead: "不是应用做不到。这六处都能照稿子做，上次没做。", layout: "pair", compare: true,
          left: { src: "img/why-draft.webp", caption: "定稿", marksKey: "why-draft" },
          right: { src: "img/why-real.webp", caption: "真机", marksKey: "why-real" } },
        { id: "chat", title: "聊天", layout: "wide", compare: true,
          left: { src: "img/chat.webp", caption: "定稿", marksKey: "chat" },
          right: { src: "img/chat-real.webp", caption: "现在的真机", marksKey: null } },
        { id: "home", title: "主页", layout: "wide", compare: true,
          left: { src: "img/home.webp", caption: "定稿", marksKey: "home" },
          right: { src: "img/home-real.webp", caption: "现在的真机", marksKey: null } },
        { id: "detail", title: "交办详情", layout: "wide", compare: true,
          left: { src: "img/detail.webp", caption: "定稿", marksKey: "detail" },
          right: { src: "img/detail-real.webp", caption: "现在的真机", marksKey: null } },
        { id: "diff", title: "改稿确认，对着稿纸看", layout: "wide", compare: true,
          left: { src: "img/diff.webp", caption: "定稿", marksKey: "diff" },
          right: { src: "img/diff-real.webp", caption: "现在的真机", marksKey: null } },
        { id: "done", title: "批准以后", layout: "wide", compare: true,
          left: { src: "img/done.webp", caption: "定稿", marksKey: "done" },
          right: { src: "img/done-real.webp", caption: "现在的真机", marksKey: null } },
        { id: "choice", title: "让你选", layout: "wide", compare: true,
          left: { src: "img/choice.webp", caption: "定稿", marksKey: "choice" },
          right: { src: "img/choice-real.webp", caption: "现在的真机", marksKey: null } },
        { id: "canon", title: "设定批量入库", layout: "wide", compare: true,
          left: { src: "img/canon.webp", caption: "定稿", marksKey: "canon" },
          right: { src: "img/canon-real.webp", caption: "现在的真机", marksKey: null } },
        { id: "memory", title: "记忆与文件", layout: "wide", compare: true,
          left: { src: "img/memory.webp", caption: "定稿", marksKey: "memory" },
          right: { src: "img/memory-real.webp", caption: "现在的真机", marksKey: null } },
        { id: "settings", title: "Bot 设置", layout: "wide", compare: true,
          left: { src: "img/settings.webp", caption: "定稿", marksKey: "settings" },
          right: { src: "img/settings-real.webp", caption: "现在的真机", marksKey: null } },
        { id: "sched", title: "定时提醒", layout: "single", compare: false,
          left: { src: "img/sched.webp", caption: "定稿", marksKey: "sched" },
          right: null, emptyNote: "真机没有这一页" },
        { id: "side", title: "左侧名单", layout: "side", compare: true,
          left: { src: "img/side.webp", caption: "定稿", marksKey: "side" },
          right: { src: "img/side-real.webp", caption: "现在的真机", marksKey: null } },
    ];

    const MARK_CATEGORIES = [
        { id: "g", name: "绿", color: "#0b7a53", title: "做得到", summary: "照稿子重做" },
        { id: "b", name: "蓝", color: "#1f56c4", title: "应用缺", summary: "补功能才能还原" },
        { id: "r", name: "红", color: "#c2203f", title: "不照搬", summary: "给了改法" },
    ];

    function compileMarks() {
        const raw = window.__GAP_BOARD_MARKS || {};
        const counters = { g: 0, b: 0, r: 0 };
        let prevStart = { g: 0, b: 0, r: 0 };
        const byKey = {};
        const flatById = {};
        let totalUnique = 0;

        for (const fig of GAP_FIGURES) {
            for (const side of [fig.left, fig.right]) {
                if (!side || !side.marksKey) continue;
                const data = raw[side.marksKey];
                if (!data) continue;
                const isParallel = data.numbering === "parallel";
                const localCounters = isParallel ? { ...prevStart } : { ...counters };
                if (!isParallel) prevStart = { ...counters };

                const catMap = Object.fromEntries((data.categories || []).map(c => [c.id, c]));
                const items = (data.marks || []).map((m, idx) => {
                    localCounters[m.category] = (localCounters[m.category] || 0) + 1;
                    const cat = catMap[m.category] || MARK_CATEGORIES.find(c => c.id === m.category);
                    const num = localCounters[m.category];
                    const key = `${cat ? cat.name : m.category}${num}`;
                    const markId = `${side.marksKey}#${idx + 1}`;
                    const compiled = {
                        markId,
                        key,
                        categoryId: m.category,
                        color: cat ? cat.color : "#2b5f7e",
                        box: m.box,
                        label: m.label,
                        reason: m.reason || "",
                        suggestion: m.suggestion || "",
                        figureId: fig.id,
                        figureTitle: fig.title,
                        imgSrc: side.src,
                        caption: side.caption,
                    };
                    flatById[markId] = compiled;
                    return compiled;
                });
                for (const cid of Object.keys(localCounters)) {
                    counters[cid] = Math.max(counters[cid] || 0, localCounters[cid]);
                }
                byKey[side.marksKey] = items;
            }
        }
        totalUnique = counters.g + counters.b + counters.r;
        return { byKey, flatById, counters, totalUnique };
    }

    const MARKS = compileMarks();

    // ---- Build Lightbox Gallery for gap-board ----
    function buildGapGallery() {
        const gallery = [];
        for (const fig of GAP_FIGURES) {
            const leftIdx = gallery.length;
            const hasRight = Boolean(fig.right);
            gallery.push({
                id: `${fig.id}-left`,
                figureId: fig.id,
                src: fig.left.src,
                title: `${fig.title} · ${fig.left.caption}`,
                caption: fig.left.caption,
                marksKey: fig.left.marksKey,
                comparePartnerIndex: hasRight ? leftIdx + 1 : null,
                compareRole: hasRight ? "left" : null,
            });
            if (fig.right) {
                gallery.push({
                    id: `${fig.id}-right`,
                    figureId: fig.id,
                    src: fig.right.src,
                    title: `${fig.title} · ${fig.right.caption}`,
                    caption: fig.right.caption,
                    marksKey: fig.right.marksKey,
                    comparePartnerIndex: leftIdx,
                    compareRole: "right",
                });
            }
        }
        return gallery;
    }
    const GAP_GALLERY = buildGapGallery();

    // ---- Board Definitions (3 Real/Realistic Boards Covering Full Lifecycle + Every Fallback) ----
    function createInitialBoards() {
        return {
            "gap-board": {
                id: "gap-board",
                workId: "w00076",
                taskId: "t07",
                title: "Bot 面板：融合清单与还原稿",
                versions: [2, 1],
                latestVersion: 2,
                viewingVersion: 2,
                state: "open", // open | closed
                asker: { name: "w00076 UI 还原专项（Opus 5.6）", short: "claude a4205e85", active: true, pane: "w1:p12" },
                notifyState: "manual_only", // manual_only | replaced | delivered | skipped
                adoption: "none", // none | waiting | adopted
                questions: [
                    {
                        id: "tray", type: "single", required: false, since: 2, origin: "markup", onPage: true,
                        label: "1. 托盘里的“看一件”拿掉，行吗",
                        desc: "输入框上的托盘现在能展开清单、点进一件看经过、追问。主页和详情做好以后，这是第二份。",
                        recommend: ["line"],
                        options: [
                            { value: "line", label: "拿掉，只留一行", desc: "“1 件等你 · 2 件在做”，点了进详情，返回时回到刚才的位置。代价是要离开聊天画面一下。" },
                            { value: "keep", label: "留着，能就地看", desc: "不用离开聊天，但同一件活有两处能看能追问。" },
                        ],
                    },
                    {
                        id: "talk-while-waiting", type: "single", required: false, since: 2, origin: "markup", onPage: true,
                        label: "2. 等你批准时，你说的话算不算拒绝",
                        desc: "现在算：审批挂着时你发一句话，那次审批就按拒绝处理。",
                        recommend: ["queue"],
                        options: [
                            { value: "queue", label: "不算，先排队", desc: "等你批完再送到。点了“回复这张卡”，话才是对它说的。" },
                            { value: "reject", label: "维持现在，算拒绝", desc: "想改主意时少点一下，但随口一句也会把它否掉。" },
                        ],
                    },
                    {
                        id: "make-delegate", type: "single", required: false, since: 2, origin: "markup", onPage: true,
                        label: "3. “立为交办”要几个入口",
                        desc: "你同意过输入框上的按钮和“已立为交办”卡。合起来看，它们和“派出去的活”那一条重复。",
                        recommend: ["say"],
                        options: [
                            { value: "say", label: "按钮和卡都去掉", desc: "跟 Bot 说一句“把这个立成交办”，或在主页新建。聊天里那一条直接写交办的名字。" },
                            { value: "button", label: "留按钮，去掉卡", desc: "第一次用的人看得见这个功能，输入框多一个常驻按钮。" },
                            { value: "both", label: "都留，照稿子", desc: "聊天里同一件活会有两条。" },
                        ],
                    },
                    {
                        id: "narrow", type: "single", required: false, since: 2, origin: "markup", onPage: true,
                        label: "4. 右栏和浮动窗里长什么样",
                        desc: "稿子只画了整页。平时写作时，面板在右栏或浮动窗里，只有三四百像素宽。",
                        recommend: ["same"],
                        options: [
                            { value: "same", label: "同一套画面自己收窄", desc: "分区收成图标，主页每件仍一行，改稿对比变成行内，对照用旁边已经开着的编辑器。整页和右栏一起做。" },
                            { value: "page-first", label: "先只做整页", desc: "更快看到成品，这段时间右栏还是现在的样子，两边不一样。" },
                        ],
                    },
                    {
                        id: "name-place", type: "single", required: false, since: 2, origin: "markup", onPage: true,
                        label: "5. Bot 的名字和头像写在哪",
                        desc: "已定的“对话”维度在工作台顶栏写当前 Bot，稿子在面板头也写。两个都做就是双层顶栏。",
                        recommend: ["panel"],
                        options: [
                            { value: "panel", label: "写在面板头", desc: "它是白纸的第一行，没有底色和横线。工作台顶栏只留一个状态点，别的 Bot 等你时亮。已定的提案要改一处。" },
                            { value: "workbench", label: "写在工作台顶栏", desc: "不改提案，但面板单独开在右栏时看不到是谁。" },
                        ],
                    },
                    {
                        id: "start", type: "single", required: false, since: 2, origin: "markup", onPage: true,
                        label: "6. 其余照清单做，第 1 批开工吗",
                        desc: "第 1 批是聊天页与头部：白纸底、正文不装气泡、输入框同宽、派出去的活合成一条、要你定的事收成一行，右栏窄宽度一起做。做完给你真机截图和稿子并排。",
                        recommend: ["go"],
                        options: [
                            { value: "go", label: "开工", desc: "" },
                            { value: "wait", label: "先改清单", desc: "哪里要改，直接在页面上框出来写一句。" },
                        ],
                    },
                ],
                earlierQuestions: [
                    { id: "v1-scope", since: 1, label: "第 1 轮：本次还原是否包含旧版多栏设置页", answerText: "不包含，只做聊天与交办主链", answeredAt: "昨天 19:20", version: 1 },
                ],
                closedQuestions: [],
                answers: {}, // questionId -> { value, comment, attachments, version, submittedAt }
                history: [],
                draft: {
                    values: {},
                    comments: {},
                    commentOpen: {},
                    editing: {},
                    note: "",
                    attachments: [], // { id, questionId: string|null, name, src }
                    annotations: [], // { id, markId, markKey, color, figureId, excerpt, box, note, missing }
                },
            },

            "fallback-board": {
                id: "fallback-board",
                workId: "w00066",
                taskId: "t19",
                title: "工作台快捷键与浮窗边界（兜底全景）",
                versions: [3, 2, 1],
                latestVersion: 3,
                viewingVersion: 3,
                state: "open",
                asker: { name: "w00066 工作台收口（Opus 5.6）", short: "claude 7c11e904", active: false, pane: "w2:p08", replacedBy: { name: "w00066 续接会话", short: "claude 99f0a21c", pane: "w2:p08" } },
                notifyState: "replaced",
                adoption: "none",
                questions: [
                    {
                        id: "ask-shortcut-conflict", type: "single", required: true, since: 3, origin: "ask", onPage: false,
                        label: "1. 全局搜索快捷键和浏览器地址栏撞车时怎么让位（页外提问）",
                        desc: "Agent 在命令行直接追加的必答题，页面正文里没有对应位置，只能在核对单里填。",
                        recommend: ["ctrl-k"],
                        options: [
                            { value: "ctrl-k", label: "只保留 Ctrl+K 和斜杠 /", desc: "不抢 Ctrl+L，浏览器习惯保持原样。" },
                            { value: "override", label: "在画布聚焦时接管 Ctrl+L", desc: "更像桌面应用，但网页版容易误触。" },
                        ],
                    },
                    {
                        id: "broken-custom-picker", type: "single", required: false, since: 3, origin: "markup", onPage: true, brokenCustomUi: true,
                        label: "2. 浮动窗最小化之后停靠在哪一侧",
                        desc: "页面自己画了自定义可视化选卡，但这版脚本报错导致页内点不动，需通过核对单里的完整表单兜底作答。",
                        recommend: ["right-edge"],
                        options: [
                            { value: "right-edge", label: "右缘呼吸停靠", desc: "靠近工具栏，不挡左侧目录树。" },
                            { value: "bottom-bar", label: "收进底部状态栏", desc: "与任务进度排在一行。" },
                        ],
                    },
                    {
                        id: "stale-window-mode", type: "single", required: false, since: 2, origin: "markup", onPage: true,
                        stale: { version: 2, oldLabel: "独立模态框", reason: "v2 你选了「独立模态框」，但 v3 已移除此选项，需重新拍板。" },
                        label: "3. 主题配色编辑器的打开方式",
                        desc: "改配色时需要一边看着正文纸面实时变化。",
                        recommend: ["floating"],
                        options: [
                            { value: "floating", label: "可拖动浮动窗", desc: "不遮挡背后正文，随时对照。" },
                            { value: "side-drawer", label: "右侧滑出面板", desc: "固定在右边，不挡主阅读区。" },
                        ],
                    },
                    {
                        id: "already-answered-esc", type: "single", required: false, since: 2, origin: "markup", onPage: true,
                        label: "4. Esc 是否逐层关闭浮层与输入气泡",
                        desc: "已有过 v2 的答复，这里可体验已答态与“改答 / 取消改答”。",
                        recommend: ["layered"],
                        options: [
                            { value: "layered", label: "逐层关闭，最后归还焦点", desc: "符合全站键盘顺序。" },
                            { value: "all-at-once", label: "按一次全部关闭", desc: "退出更快，但容易误关未保存输入。" },
                        ],
                    },
                ],
                earlierQuestions: [
                    { id: "v1-blur-radius", since: 1, label: "v1：小浮层模糊半径选 8px 还是 14px", answerText: "8px 纯 blur（背景结构更清楚）", answeredAt: "2 天前", version: 1 },
                ],
                closedQuestions: [
                    { id: "v2-squircle", label: "是否在玻璃浮层上开启超椭圆角", outcome: "被 v3 的页面取代（Chromium 裁切缺陷）" },
                ],
                answers: {
                    "already-answered-esc": { value: "layered", comment: "记得焦点要还给原触发按钮", attachments: [], version: 2, submittedAt: "昨天 16:40" },
                },
                history: [
                    {
                        answerId: "ans-fb-v2",
                        version: 2,
                        submittedAt: "昨天 16:40",
                        by: "面板",
                        summary: "答了 2 题 · 1 条标注",
                        note: "浮动窗拖起来顺手很多，再确认下快捷键不抢浏览器原生就行。",
                        values: { "already-answered-esc": "逐层关闭，最后归还焦点", "stale-window-mode": "独立模态框（已在 v3 作废）" },
                        annotations: [
                            { id: "hist-ann-1", markKey: null, excerpt: "浮窗页头拖拽热区", note: "标题栏空白处也要能拖，不只图标左侧", missing: false },
                        ],
                        attachments: [
                            { name: "本地参考图.png", src: "img/settings.webp", missing: false, caption: "整份备注" },
                            { name: "旧机器截图-2026-12-25.png", src: null, missing: true, caption: "第 3 题" },
                        ],
                    },
                ],
                draft: {
                    values: {},
                    comments: {},
                    commentOpen: {},
                    editing: {},
                    note: "",
                    attachments: [],
                    annotations: [
                        {
                            id: "ann-missing-demo",
                            markId: null,
                            markKey: null,
                            color: null,
                            figureId: null,
                            excerpt: "旧版悬浮工具条右上角折叠钮",
                            box: null,
                            note: "这个折叠图标在暗色下对比太弱，调亮一档",
                            missing: true,
                        },
                    ],
                },
            },

            "adopted-board": {
                id: "adopted-board",
                workId: "w00076",
                taskId: "t05",
                title: "星璃对话与交办单首轮定稿",
                versions: [2, 1],
                latestVersion: 2,
                viewingVersion: 2,
                state: "open",
                asker: { name: "w00076 首轮还原（Opus 5.6）", short: "claude 3b81f02a", active: true, pane: "w1:p04" },
                notifyState: "delivered",
                adoption: "adopted",
                adoptedAt: "1 小时前",
                adoptedSummary: "已写入 t05 任务记录并完成确认",
                questions: [
                    {
                        id: "chat-bubble", type: "single", required: false, since: 2, origin: "markup", onPage: true,
                        label: "1. Bot 回复正文是否去掉外层气泡框",
                        desc: "直接排在宣纸底上，与长文写作工具的阅读节奏统一。",
                        recommend: ["plain"],
                        options: [
                            { value: "plain", label: "直接排正文，不装气泡", desc: "留白更从容，长段更好读。" },
                            { value: "bubble", label: "保留浅灰对话气泡", desc: "更像传统聊天软件。" },
                        ],
                    },
                    {
                        id: "input-width", type: "single", required: false, since: 2, origin: "markup", onPage: true,
                        label: "2. 输入框宽度跟正文对齐还是铺满底边",
                        desc: "大屏下铺满底边会拉得很长。",
                        recommend: ["match"],
                        options: [
                            { value: "match", label: "和正文同宽居中", desc: "视线不左右来回跳。" },
                            { value: "full", label: "贴满面板底边", desc: "空间更大但控件太分散。" },
                        ],
                    },
                ],
                earlierQuestions: [],
                closedQuestions: [],
                answers: {
                    "chat-bubble": { value: "plain", comment: "正文字体再大 0.5px 就更舒服", attachments: [], version: 2, submittedAt: "2 小时前" },
                    "input-width": { value: "match", comment: "", attachments: [], version: 2, submittedAt: "2 小时前" },
                },
                history: [
                    {
                        answerId: "ans-ad-v2",
                        version: 2,
                        submittedAt: "2 小时前",
                        by: "面板",
                        summary: "答了 2 题 · 1 条标注",
                        note: "整体气质很对，照这个方向推进下一批还原稿。",
                        values: { "chat-bubble": "直接排正文，不装气泡", "input-width": "和正文同宽居中" },
                        annotations: [
                            { id: "hist-ad-1", markKey: "绿1", excerpt: "主区是一张白纸，和左栏分开", note: "保持这个明度差，不要加重边线", missing: false },
                        ],
                        attachments: [],
                    },
                ],
                draft: { values: {}, comments: {}, commentOpen: {}, editing: {}, note: "", attachments: [], annotations: [] },
            },
        };
    }

    // ---- Application State ----
    const params = new URLSearchParams(window.location.search);
    const initialView = params.get("view") === "home" ? "home" : "artifact";
    const initialBoard = params.get("board") || "gap-board";

    const state = {
        appearance: params.get("theme") === "dark" ? "dark" : (store.get("nbdev_proto_theme") || "light"),
        view: initialView, // "home" | "artifact"
        boardId: initialBoard,
        navCollapsed: initialView === "artifact",
        navDrawerOpen: false,
        viewport: "auto", // "auto" | "1440" | "390"
        fullscreen: false,
        annotateMode: false,
        dockMinimized: false,
        sheetOpen: false,
        sheetTab: "digest", // "digest" | "all" | "history"
        hiddenCats: new Set(),
        hoveredMarkId: null,
        simulateOffline: false,
        submitting: false,
        submitError: null,
        lastReceipt: null, // { boardId, answerId, title, summaryLines }
        editingAnnId: null,
        editingAnnText: "",
        showSkippedQuestions: false,
        showRestWorks: false,
        showConflictDetail: false,
        searchQuery: "",
        boards: createInitialBoards(),
        // Lightbox state
        lightbox: {
            open: false,
            index: 0,
            mode: "single", // "single" | "side" | "overlay"
            scale: 1,
            panX: 0,
            panY: 0,
            splitPct: 50,
            annotate: false,
            hideMarks: false,
            activeMarkIdx: 0,
        },
        // Popover state
        activePopover: null, // { kind, anchorEl }
        markPopover: null, // { kind: "agent"|"new-box"|"new-el"|"edit-ann", ... }
        markPopOpenedAt: 0,
        modal: null,
    };

    // Sync with host nbdev context when embedded inside real nbdev panel
    function applyAppearance(theme) {
        state.appearance = theme === "dark" ? "dark" : "light";
        document.documentElement.setAttribute("data-nb-appearance", state.appearance);
        store.set("nbdev_proto_theme", state.appearance);
    }
    applyAppearance(state.appearance);
    if (window.nbdev && typeof window.nbdev.onContextChange === "function") {
        if (window.nbdev.context?.theme) applyAppearance(window.nbdev.context.theme);
        window.nbdev.onContextChange((ctx) => {
            if (ctx?.theme) {
                applyAppearance(ctx.theme);
                renderTopbar();
            }
        });
    }

    // ---- Helpers for Current Board & Draft Math ----
    function currentBoard() {
        return state.boards[state.boardId] || state.boards["gap-board"];
    }
    function isReadOnly(board) {
        if (board.state === "closed") return "产物已关闭，不能再答";
        if (board.viewingVersion !== board.latestVersion) return `正在看旧版 v${board.viewingVersion}，切回 v${board.latestVersion} 才能作答`;
        return null;
    }
    function boardStats(board) {
        const d = board.draft;
        const pendingQs = board.questions.filter(q => !board.answers[q.id]);
        const answeredQs = board.questions.filter(q => Boolean(board.answers[q.id]));
        const askOnlyPending = pendingQs.filter(q => !q.onPage);
        const stalePending = pendingQs.filter(q => Boolean(q.stale));
        const brokenPending = pendingQs.filter(q => Boolean(q.brokenCustomUi));

        const chosenIds = [];
        for (const q of board.questions) {
            const isAns = Boolean(board.answers[q.id]);
            if (isAns && !d.editing[q.id]) continue;
            const hasVal = d.values[q.id] !== undefined && d.values[q.id] !== null && d.values[q.id] !== "";
            const hasComment = (d.comments[q.id] || "").trim() !== "";
            const hasAtt = d.attachments.some(a => a.questionId === q.id);
            if (hasVal || hasComment || hasAtt) chosenIds.push(q.id);
        }

        const requiredMissing = pendingQs.filter(q => q.required && !d.values[q.id]);
        const missingAnns = d.annotations.filter(a => a.missing);
        const hasNote = d.note.trim() !== "" || d.attachments.some(a => a.questionId === null);
        const totalChanges = chosenIds.length + d.annotations.length + (hasNote ? 1 : 0);
        const canSkipAll = pendingQs.length > 0 && pendingQs.every(q => !q.required);

        // Attention alerts that specifically require opening the Review Sheet (fallback items)
        const fallbackCount =
            askOnlyPending.filter(q => !d.values[q.id]).length +
            stalePending.filter(q => !d.values[q.id]).length +
            brokenPending.filter(q => !d.values[q.id]).length +
            missingAnns.length;

        return {
            pendingQs,
            answeredQs,
            askOnlyPending,
            stalePending,
            brokenPending,
            chosenIds,
            requiredMissing,
            missingAnns,
            hasNote,
            annCount: d.annotations.length,
            imgCount: d.attachments.length,
            totalChanges,
            canSkipAll,
            fallbackCount,
        };
    }

    function optionLabel(q, val) {
        if (val === "__other__") return "其他";
        const found = q.options.find(o => o.value === val);
        return found ? found.label : String(val ?? "");
    }

    function showToast(text, tone = "neutral") {
        const region = document.getElementById("toast-region");
        const el = document.createElement("div");
        el.className = "toast-item";
        const dotClass = tone === "danger" ? "danger" : tone === "success" ? "ok" : tone === "warn" ? "warn" : "accent";
        el.innerHTML = `<span class="status-dot ${dotClass}"></span><span>${esc(text)}</span>`;
        region.appendChild(el);
        setTimeout(() => {
            el.style.opacity = "0";
            el.style.transition = "opacity 160ms ease";
            setTimeout(() => el.remove(), 180);
        }, 2800);
    }

    // ---- Label Avoidance Layout Algorithm (Real non-overlapping marks placement) ----
    function layoutLabels(containerW, containerH, marks, compactMode) {
        const placed = [];
        const occupied = [];
        const PAD = 3;
        const H = 21;

        function estWidth(text) {
            let w = 0;
            for (const ch of text) w += ch.codePointAt(0) > 127 ? 11.5 : 6.6;
            return Math.ceil(w) + 14;
        }
        function overlaps(r) {
            for (const o of occupied) {
                if (r.x < o.x + o.w + 2 && r.x + r.w + 2 > o.x && r.y < o.y + o.h + 2 && r.y + r.h + 2 > o.y) {
                    return true;
                }
            }
            return false;
        }

        for (const m of marks) {
            const bx = (m.box.x / 100) * containerW;
            const by = (m.box.y / 100) * containerH;
            const bw = (m.box.w / 100) * containerW;
            const bh = (m.box.h / 100) * containerH;

            const showFull = !compactMode && containerW >= 780;
            const text = showFull ? `${m.key} ${m.label}` : m.key;
            let w = estWidth(text);
            let compact = !showFull;
            if (w > containerW * 0.36) {
                w = estWidth(m.key);
                compact = true;
            }

            const candidates = [
                { x: bx, y: by - H - 4 },
                { x: bx + bw - w, y: by - H - 4 },
                { x: bx, y: by + bh + 4 },
                { x: bx + bw + 5, y: by },
                { x: bx - w - 5, y: by },
                { x: bx + 4, y: by + 4 },
                { x: bx + bw - w, y: by + bh + 4 },
            ];

            let chosen = null;
            for (const c of candidates) {
                const cx = Math.max(PAD, Math.min(containerW - w - PAD, c.x));
                const cy = Math.max(PAD, Math.min(containerH - H - PAD, c.y));
                const rect = { x: cx, y: cy, w, h: H };
                if (!overlaps(rect)) { chosen = rect; break; }
            }
            if (!chosen) {
                // Fallback: nudge down until free, using compact key
                w = estWidth(m.key);
                compact = true;
                let cx = Math.max(PAD, Math.min(containerW - w - PAD, bx));
                let cy = Math.max(PAD, Math.min(containerH - H - PAD, by - H - 4));
                for (let step = 0; step < 12; step++) {
                    const rect = { x: cx, y: cy, w, h: H };
                    if (!overlaps(rect)) { chosen = rect; break; }
                    cy = Math.min(containerH - H - PAD, cy + H + 3);
                }
                if (!chosen) chosen = { x: cx, y: Math.max(PAD, Math.min(containerH - H - PAD, by)), w, h: H };
            }
            occupied.push(chosen);
            placed.push({ mark: m, x: chosen.x, y: chosen.y, w: chosen.w, h: chosen.h, compact });
        }
        return placed;
    }

    // ---- Master Render Dispatcher ----
    function renderAll() {
        renderLeftRail();
        renderTopbar();
        if (state.view === "home") {
            document.getElementById("home-view").hidden = false;
            document.getElementById("artifact-view").hidden = true;
            document.getElementById("review-dock-host").hidden = true;
            renderHome();
        } else {
            document.getElementById("home-view").hidden = true;
            document.getElementById("artifact-view").hidden = false;
            document.getElementById("review-dock-host").hidden = false;
            renderCanvas();
            renderDock();
        }
        renderSheet();
        renderAnnotateBanner();
        if (state.lightbox.open) renderLightbox();
    }

    function renderLeftRail() {
        const rail = document.getElementById("left-rail");
        const scrim = document.getElementById("nav-scrim");
        const isNarrow = window.innerWidth < 1024;
        rail.classList.toggle("is-collapsed", !isNarrow && state.navCollapsed);
        rail.classList.toggle("is-drawer-open", isNarrow && state.navDrawerOpen);
        scrim.classList.toggle("is-open", isNarrow && state.navDrawerOpen);

        const openBoards = Object.values(state.boards).filter(b => b.state === "open" && boardStats(b).pendingQs.length > 0 && b.adoption === "none");
        document.getElementById("nav-pending-badge").textContent = String(openBoards.length);
        document.getElementById("nav-home").classList.toggle("is-active", state.view === "home");

        for (const btn of rail.querySelectorAll("[data-board]")) {
            const bid = btn.getAttribute("data-board");
            btn.classList.toggle("is-active", state.view === "artifact" && state.boardId === bid);
        }
        const g76 = boardStats(state.boards["gap-board"]).pendingQs.length;
        const g66 = boardStats(state.boards["fallback-board"]).pendingQs.length;
        const el76 = document.getElementById("nav-w76-count");
        const el66 = document.getElementById("nav-w66-count");
        if (el76) el76.textContent = g76 > 0 ? String(g76) : "";
        if (el66) el66.textContent = g66 > 0 ? String(g66) : "";
    }

    function renderTopbar() {
        const bar = document.getElementById("topbar");
        const isNarrow = window.innerWidth < 1024;
        const showNavBtn = isNarrow || state.navCollapsed;

        if (state.view === "home") {
            bar.innerHTML = `
                <div class="topbar-left">
                    ${showNavBtn ? `<button type="button" class="icon-btn" data-action="toggle-nav" aria-label="展开导航" title="展开左栏">${icon(isNarrow ? "menu" : "panel-left-open")}</button>` : ""}
                    <label class="home-search-box">
                        ${icon("search")}
                        <input type="search" id="home-search-input" value="${esc(state.searchQuery)}" placeholder="搜 Work、产物、题目或文件（/）" aria-label="搜索">
                    </label>
                </div>
                <div class="topbar-right">
                    <button type="button" class="icon-btn" data-action="open-popover" data-pop="status" aria-label="面板连接与服务状态" title="服务状态：正常">
                        <span class="status-dot ${state.simulateOffline ? "danger" : "ok"}"></span>
                    </button>
                    <button type="button" class="icon-btn" data-action="toggle-theme" aria-label="切换明暗主题" title="${state.appearance === "dark" ? "切到宣纸白" : "切到纸墨夜"}">
                        ${icon(state.appearance === "dark" ? "sun" : "moon")}
                    </button>
                </div>
            `;
            const inp = bar.querySelector("#home-search-input");
            inp?.addEventListener("input", (e) => {
                state.searchQuery = e.target.value;
                renderHome();
            });
            return;
        }

        const board = currentBoard();
        const stats = boardStats(board);
        const ro = isReadOnly(board);
        const pendingBoardsCount = Object.values(state.boards).filter(b => b.state === "open" && boardStats(b).pendingQs.length > 0 && b.adoption === "none").length;

        bar.innerHTML = `
            <div class="topbar-left">
                <button type="button" class="btn btn-ghost btn-sm" data-action="go-home" title="返回待审首页">
                    ${icon("arrow-left")}
                    <span class="hide-mobile">待审</span>
                    ${pendingBoardsCount > 0 ? `<span class="num" style="color:var(--status-warning);font-weight:600">${pendingBoardsCount}</span>` : ""}
                </button>
                <div class="topbar-sep"></div>
                <button type="button" class="topbar-title-btn" data-action="open-popover" data-pop="switch-board" title="切换评审板">
                    <span class="topbar-title-text">${esc(board.title)}</span>
                    ${icon("chevron-down")}
                </button>
                <button type="button" class="topbar-version ${board.viewingVersion !== board.latestVersion ? "is-old" : ""}" data-action="open-popover" data-pop="versions" aria-label="切换版本">
                    <span class="num">v${board.viewingVersion}</span>
                    ${board.viewingVersion !== board.latestVersion ? "· 旧版只读" : ""}
                    ${icon("chevron-down")}
                </button>
                ${board.state === "closed" ? `<span class="inline-tag neutral">已关闭</span>` : ""}
                ${board.adoption === "adopted" ? `<span class="inline-tag success hide-mobile">已采纳</span>` : board.adoption === "waiting" ? `<span class="inline-tag warn hide-mobile">待采纳</span>` : ""}
            </div>
            <div class="topbar-right">
                <button type="button" class="btn btn-sm ${state.annotateMode ? "btn-primary" : "btn-ghost"}" data-action="toggle-annotate" ${ro ? "disabled" : ""} aria-pressed="${state.annotateMode}" title="${ro || "在页面或图上画框标注（快捷键 A）"}">
                    ${icon("highlighter")}
                    <span class="hide-mobile">${state.annotateMode ? "标注中" : "标注"}</span>
                    ${stats.annCount > 0 ? `<span class="num">${stats.annCount}</span>` : ""}
                </button>
                <button type="button" class="icon-btn hide-mobile ${state.viewport !== "auto" || state.fullscreen ? "is-active" : ""}" data-action="open-popover" data-pop="viewport" aria-label="看法宽度与全屏" title="看法宽度与全屏">
                    ${icon(state.viewport === "390" ? "smartphone" : "monitor")}
                </button>
                <button type="button" class="icon-btn" data-action="open-popover" data-pop="more" aria-label="更多操作" title="更多操作与兜底演示">
                    ${icon("ellipsis")}
                </button>
                <div class="topbar-sep hide-mobile"></div>
                <button type="button" class="icon-btn" data-action="toggle-theme" aria-label="切换明暗主题" title="${state.appearance === "dark" ? "切到宣纸白" : "切到纸墨夜"}">
                    ${icon(state.appearance === "dark" ? "sun" : "moon")}
                </button>
            </div>
        `;
    }

    // ---- Home Workbench View ----
    function renderHome() {
        const container = document.getElementById("home-view");
        const q = state.searchQuery.trim().toLowerCase();
        const allBoards = Object.values(state.boards);

        const matchQuery = (b) => !q || b.title.toLowerCase().includes(q) || b.workId.includes(q) || b.questions.some(qu => qu.label.toLowerCase().includes(q));

        const waitingBoards = allBoards.filter(b => b.state === "open" && boardStats(b).pendingQs.length > 0 && b.adoption === "none" && matchQuery(b));
        const recentSubmitted = allBoards.filter(b => (b.history.length > 0 || b.adoption !== "none") && matchQuery(b));

        const needsNotifyAttention = allBoards.filter(b => b.notifyState === "replaced" && b.history.length > 0);

        container.innerHTML = `
            <div class="home-inner">
                <!-- 1. 等你拍板 -->
                <section class="home-section" aria-labelledby="home-waiting-h">
                    <div class="section-head">
                        <h1 id="home-waiting-h" class="section-title">
                            等你拍板 <span class="section-count num">${waitingBoards.length}</span>
                        </h1>
                    </div>

                    ${needsNotifyAttention.length > 0 ? `
                        <div class="alert-strip">
                            <div class="alert-strip-left">
                                ${icon("bell")}
                                <span><strong>w00066 / t19</strong> 原提问会话已更换，上次答复未触达</span>
                            </div>
                            <button type="button" class="btn btn-sm btn-secondary" data-action="open-replaced-modal" data-board="fallback-board">发给新会话</button>
                        </div>
                    ` : ""}

                    <div class="paper-list">
                        ${waitingBoards.length === 0 ? `
                            <div style="padding:28px 18px;text-align:center;color:var(--text-muted);font-size:13.5px">
                                当前没有等你拍板的评审
                            </div>
                        ` : waitingBoards.map(b => {
                            const s = boardStats(b);
                            const preview = s.pendingQs.slice(0, 3).map(qu => qu.label).join("；") + (s.pendingQs.length > 3 ? ` 等 ${s.pendingQs.length} 道` : "");
                            const hasDraft = s.totalChanges > 0;
                            const extraBadge = s.requiredMissing.length > 0
                                ? `<span class="inline-tag danger">必答 ${s.requiredMissing.length}</span>`
                                : s.fallbackCount > 0
                                    ? `<span class="inline-tag warn">含 ${s.fallbackCount} 项兜底</span>`
                                    : "";
                            return `
                                <div class="inbox-row" data-action="open-board" data-board="${b.id}" tabindex="0" role="button">
                                    <div class="inbox-row-main">
                                        <div class="inbox-row-title-line">
                                            <span class="status-dot ${hasDraft ? "accent" : "warn"}"></span>
                                            <span class="inbox-row-title">${esc(b.title)}</span>
                                            <span class="inline-tag ${hasDraft ? "accent" : "warn"} num">
                                                ${hasDraft ? `草稿 · 已动 ${s.totalChanges} 项` : `待答 ${s.pendingQs.length}`}
                                            </span>
                                            ${extraBadge}
                                        </div>
                                        <div class="inbox-row-preview">${esc(preview)}</div>
                                        <div class="inbox-row-meta">
                                            <span class="num">${esc(b.workId)} / ${esc(b.taskId)} · v${b.latestVersion}</span>
                                            ${b.id === "gap-board" ? `<span class="num">${MARKS.totalUnique} 处图上标注</span>` : ""}
                                            <span class="meta-agent">
                                                <span class="status-dot ${b.asker.active ? "ok" : "warn"}"></span>
                                                ${esc(b.asker.name)}${b.asker.active ? "" : "（会话已退）"}
                                            </span>
                                        </div>
                                    </div>
                                    <div class="inbox-row-action">
                                        <span class="btn btn-sm ${hasDraft ? "btn-primary" : "btn-secondary"}">${hasDraft ? "继续审阅" : "开始审阅"}</span>
                                    </div>
                                </div>
                            `;
                        }).join("")}
                    </div>
                </section>

                <!-- 2. 最近交过（闭环：回头看交过什么、Agent 接住了没有） -->
                <section class="home-section" aria-labelledby="home-recent-h">
                    <div class="section-head">
                        <h2 id="home-recent-h" class="section-title">
                            最近交过 <span class="section-count num">${recentSubmitted.length}</span>
                        </h2>
                    </div>
                    <div class="paper-list">
                        ${recentSubmitted.map(b => {
                            const last = b.history[0];
                            const isAdopted = b.adoption === "adopted";
                            const isWaiting = b.adoption === "waiting";
                            return `
                                <div class="submitted-row">
                                    <div class="submitted-main" data-action="open-board-history" data-board="${b.id}" tabindex="0" role="button">
                                        <div class="submitted-title">
                                            <span>${esc(b.title)}</span>
                                            <span class="num" style="font-size:12px;color:var(--text-muted)">${esc(b.workId)} / ${esc(b.taskId)} · v${last ? last.version : b.latestVersion}</span>
                                        </div>
                                        <div class="submitted-sub">
                                            <span>${last ? `${esc(last.submittedAt)} · ${esc(last.summary)}` : "已交答复"}</span>
                                            <span class="adopt-pill ${isAdopted ? "adopted" : "waiting"}">
                                                <span class="status-dot ${isAdopted ? "ok" : "warn"}"></span>
                                                ${isAdopted ? `Agent 已采纳（${esc(b.adoptedAt || "刚刚")}）` : isWaiting ? "等待 Agent 采纳" : "仍有待答题"}
                                            </span>
                                        </div>
                                    </div>
                                    <div class="inbox-row-action">
                                        ${isWaiting ? `<button type="button" class="btn btn-sm btn-secondary" data-action="manual-notify" data-board="${b.id}">通知会话</button>` : ""}
                                        ${isWaiting ? `<button type="button" class="btn btn-sm btn-ghost" data-action="simulate-adopt" data-board="${b.id}">模拟采纳</button>` : ""}
                                        <button type="button" class="btn btn-sm btn-ghost" data-action="open-board-history" data-board="${b.id}">看答复</button>
                                    </div>
                                </div>
                            `;
                        }).join("")}
                    </div>
                </section>

                <!-- 3. 异常提醒：保留撞号入口（精简不套娃） -->
                <section class="home-section">
                    <div class="section-head">
                        <h2 class="section-title">在动的 Work <span class="section-count num">2</span></h2>
                        <button type="button" class="btn btn-sm btn-ghost" data-action="toggle-conflict-demo">
                            <span class="status-dot danger"></span> 撞号监控：1 处演示
                        </button>
                    </div>
                    ${state.showConflictDetail ? `
                        <div class="paper-list" style="padding:12px 16px;display:flex;flex-direction:column;gap:6px">
                            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
                                <span style="font-weight:600;color:var(--status-danger);display:inline-flex;align-items:center;gap:6px">
                                    ${icon("alert-triangle")} 撞号 t09（正在发生）
                                </span>
                                <button type="button" class="btn btn-sm btn-ghost" data-action="toggle-conflict-demo">收起</button>
                            </div>
                            <div style="font-size:13px;color:var(--text-secondary)">
                                2 个名字用了同一个号：<code>t09-panel-readonly</code>（主工作区）、<code>t09-canvas-draft</code>（worktree w22-t09）
                            </div>
                        </div>
                    ` : ""}
                    <div class="works-grid">
                        <article class="work-card" data-action="open-board" data-board="gap-board" style="cursor:pointer">
                            <div class="work-card-head">
                                <span class="status-dot accent"></span>
                                <span class="work-id">w00076</span>
                                <span class="work-title">UI 还原与交互升级</span>
                            </div>
                            <p class="work-goal">对齐自由设计定稿与真机实现，完成 Bot 面板、交办单与改稿确认全链还原。</p>
                            <div class="work-bar"><div class="work-bar-fill" style="width:68%"></div></div>
                            <div class="work-foot">
                                <span>Opus 5.6 · 正在 t07</span>
                                <span class="num">昨天更新</span>
                            </div>
                        </article>
                        <article class="work-card" data-action="open-board" data-board="fallback-board" style="cursor:pointer">
                            <div class="work-card-head">
                                <span class="status-dot warn"></span>
                                <span class="work-id">w00066</span>
                                <span class="work-title">工作台收口与浮窗边界</span>
                            </div>
                            <p class="work-goal">统一快捷键、浮动窗停靠与 Esc 逐层退场行为，解决旧版选卡失效与跨版本作废场景。</p>
                            <div class="work-bar"><div class="work-bar-fill" style="width:82%"></div></div>
                            <div class="work-foot">
                                <span>会话已更换 · 待续接</span>
                                <span class="num">今天更新</span>
                            </div>
                        </article>
                    </div>
                    <div>
                        <button type="button" class="btn btn-sm btn-ghost" data-action="toggle-rest-works">
                            ${icon(state.showRestWorks ? "chevron-down" : "chevron-right")}
                            其余 2 个 Work（已完成或超过 30 天未动）
                        </button>
                        ${state.showRestWorks ? `
                            <div class="works-grid" style="margin-top:8px;opacity:0.78">
                                <article class="work-card">
                                    <div class="work-card-head"><span class="status-dot ok"></span><span class="work-id">w00059</span><span class="work-title">Markdown 方言纯 TS 底座</span></div>
                                    <p class="work-goal">抽离零 DOM 依赖的方言解析与字数统计核。</p>
                                    <div class="work-foot"><span>已完成</span><span class="num">18 天前</span></div>
                                </article>
                                <article class="work-card">
                                    <div class="work-card-head"><span class="status-dot ok"></span><span class="work-id">w00039</span><span class="work-title">作者视角世界引擎内核</span></div>
                                    <p class="work-goal">剧情条目、修订与时间线约束查询底座。</p>
                                    <div class="work-foot"><span>已完成</span><span class="num">34 天前</span></div>
                                </article>
                            </div>
                        ` : ""}
                    </div>
                </section>
            </div>
        `;
    }

    // ---- Render Artifact Canvas ----
    function renderCanvas() {
        const board = currentBoard();
        const wrap = document.getElementById("canvas-frame-wrap");
        wrap.className = "canvas-frame-wrap" + (state.viewport === "1440" ? " viewport-1440" : state.viewport === "390" ? " viewport-390" : "");

        const scroll = document.getElementById("canvas-scroll");
        const prevScrollTop = scroll.scrollTop;
        scroll.classList.toggle("is-annotating", state.annotateMode);

        if (board.id === "gap-board") {
            scroll.innerHTML = renderGapBoardHtml(board);
        } else if (board.id === "fallback-board") {
            scroll.innerHTML = renderFallbackBoardHtml(board);
        } else {
            scroll.innerHTML = renderAdoptedBoardHtml(board);
        }

        scroll.scrollTop = prevScrollTop;
        layoutAllFigureOverlays();
    }

    function renderQuestionInlineBlock(board, q) {
        const d = board.draft;
        const ro = isReadOnly(board);
        const answered = board.answers[q.id];
        const isEditing = Boolean(d.editing[q.id]);

        if (answered && !isEditing) {
            return `
                <article class="q-block" id="q-${q.id}" data-annotatable="题目：${esc(q.label)}">
                    <div class="q-head">
                        <h3>${esc(q.label)}</h3>
                        <span class="inline-tag success">v${answered.version} 已答</span>
                    </div>
                    <p class="q-desc">${esc(q.desc)}</p>
                    <div class="q-answered-bar">
                        <div>
                            <strong>${esc(optionLabel(q, answered.value))}</strong>
                            <span style="color:var(--text-muted);margin-left:8px;font-size:12.5px">${esc(answered.submittedAt)}${answered.comment ? ` · ${esc(answered.comment)}` : ""}</span>
                        </div>
                        ${!ro ? `<button type="button" class="btn btn-sm btn-secondary" data-action="start-edit-q" data-qid="${q.id}">${icon("pencil")} 改答</button>` : ""}
                    </div>
                </article>
            `;
        }

        if (q.brokenCustomUi) {
            const val = d.values[q.id];
            return `
                <article class="q-block" id="q-${q.id}" data-annotatable="题目：${esc(q.label)}">
                    <div class="q-head">
                        <h3>${esc(q.label)}</h3>
                        ${val ? `<span class="inline-tag accent">已在兜底表单选：${esc(optionLabel(q, val))}</span>` : `<span class="inline-tag danger">页内自绘控件异常</span>`}
                    </div>
                    <p class="q-desc">${esc(q.desc)}</p>
                    <div class="q-broken-card">
                        <div class="q-broken-msg">
                            ${icon("alert-triangle")}
                            <span>此题的页面自定义交互卡片脚本报错，无法在画布里点击选中。</span>
                        </div>
                        <button type="button" class="btn btn-sm btn-primary" data-action="open-fallback-q" data-qid="${q.id}">在兜底表单里答</button>
                    </div>
                </article>
            `;
        }

        const selectedVal = d.values[q.id];
        const commentText = d.comments[q.id] || "";
        const commentOpen = Boolean(d.commentOpen[q.id]) || selectedVal === "__other__" || commentText.trim() !== "";
        const qAtts = d.attachments.filter(a => a.questionId === q.id);
        const canClear = selectedVal !== undefined || commentText.trim() !== "" || qAtts.length > 0;

        return `
            <article class="q-block" id="q-${q.id}" data-annotatable="题目：${esc(q.label)}">
                <div class="q-head">
                    <h3>${esc(q.label)}</h3>
                    <div style="display:flex;gap:6px;align-items:center">
                        ${q.required ? `<span class="inline-tag warn">必答</span>` : ""}
                        ${isEditing ? `<span class="inline-tag accent">改答中</span>` : ""}
                    </div>
                </div>
                <p class="q-desc">${esc(q.desc)}</p>

                ${q.stale && !selectedVal ? `
                    <div class="q-stale-banner">
                        ${icon("alert-triangle")}
                        <span>${esc(q.stale.reason)}</span>
                    </div>
                ` : ""}

                <div class="q-options" role="radiogroup" aria-label="${esc(q.label)}">
                    ${q.options.map(opt => {
                        const isSel = selectedVal === opt.value;
                        const isRec = (q.recommend || []).includes(opt.value);
                        return `
                            <button type="button" class="q-opt ${isSel ? "is-selected" : ""} ${ro ? "is-disabled" : ""}" role="radio" aria-checked="${isSel}" ${ro ? "disabled" : ""} data-action="pick-opt" data-qid="${q.id}" data-val="${esc(opt.value)}">
                                <span class="q-radio" aria-hidden="true"></span>
                                <span class="q-opt-body">
                                    <span class="q-opt-title">
                                        <span>${esc(opt.label)}</span>
                                        ${isRec ? `<span class="inline-tag accent">推荐</span>` : ""}
                                    </span>
                                    ${opt.desc ? `<p class="q-opt-sub">${esc(opt.desc)}</p>` : ""}
                                </span>
                            </button>
                        `;
                    }).join("")}
                </div>

                <div class="q-foot">
                    <button type="button" class="btn btn-sm ${selectedVal === "__other__" ? "btn-secondary" : "btn-ghost"}" ${ro ? "disabled" : ""} data-action="pick-opt" data-qid="${q.id}" data-val="__other__">
                        其他
                    </button>
                    ${!commentOpen ? `<button type="button" class="btn btn-sm btn-ghost" ${ro ? "disabled" : ""} data-action="open-q-comment" data-qid="${q.id}">${icon("message-plus")} 说明</button>` : ""}
                    <button type="button" class="btn btn-sm btn-ghost" ${ro ? "disabled" : ""} data-action="attach-sample" data-qid="${q.id}">${icon("image")} 附图片</button>
                    ${isEditing ? `<button type="button" class="btn btn-sm btn-ghost" data-action="cancel-edit-q" data-qid="${q.id}">取消改答</button>` : ""}
                    ${!isEditing && canClear ? `<button type="button" class="btn btn-sm btn-ghost" ${ro ? "disabled" : ""} data-action="clear-q" data-qid="${q.id}">清除</button>` : ""}
                </div>

                ${commentOpen ? `
                    <div class="q-comment-box">
                        <textarea class="field-textarea" rows="2" ${ro ? "disabled" : ""} data-q-comment="${q.id}" placeholder="${selectedVal === "__other__" ? "写下你的其他方案" : "补充说明（可选）"}">${esc(commentText)}</textarea>
                    </div>
                ` : ""}

                ${qAtts.length > 0 ? `
                    <div class="attach-strip">
                        ${qAtts.map(a => `
                            <div class="attach-tile">
                                <img src="${esc(a.src)}" alt="${esc(a.name)}" title="${esc(a.name)}">
                                ${!ro ? `<button type="button" class="attach-rm" data-action="remove-att" data-att-id="${a.id}" aria-label="移除图片">×</button>` : ""}
                            </div>
                        `).join("")}
                    </div>
                ` : ""}
            </article>
        `;
    }

    function renderFigureBlock(board, fig) {
        const d = board.draft;
        const leftMarks = fig.left.marksKey ? (MARKS.byKey[fig.left.marksKey] || []).filter(m => !state.hiddenCats.has(m.categoryId)) : [];
        const rightMarks = fig.right?.marksKey ? (MARKS.byKey[fig.right.marksKey] || []).filter(m => !state.hiddenCats.has(m.categoryId)) : [];

        const renderSide = (side, galleryIdx, marksList, sideKey) => {
            const userBoxes = d.annotations.filter(a => a.figureId === sideKey && a.box && !a.markId);
            return `
                <figure class="fig-card" data-fig-card="${sideKey}">
                    <div class="fig-caption-row">
                        <figcaption class="fig-caption">${esc(side.caption)}</figcaption>
                        <button type="button" class="btn btn-sm btn-ghost" data-action="open-lightbox" data-lb-idx="${galleryIdx}">
                            ${icon("zoom-in")} 放大${fig.compare ? "对比" : ""}
                        </button>
                    </div>
                    <div class="fig-stage" data-fig-stage="${sideKey}" data-marks-key="${side.marksKey || ""}" data-lb-idx="${galleryIdx}" data-fig-title="${esc(fig.title + " · " + side.caption)}">
                        <img src="${esc(side.src)}" alt="${esc(fig.title + "：" + side.caption)}" draggable="false">
                        <div class="fig-overlay" data-overlay-for="${sideKey}"></div>
                        ${userBoxes.map((ann, idx) => `
                            <div class="user-box" data-user-box="${ann.id}" style="left:${ann.box.x}%;top:${ann.box.y}%;width:${ann.box.w}%;height:${ann.box.h}%"></div>
                            <button type="button" class="user-pin num" data-action="edit-ann-pop" data-ann-id="${ann.id}" style="left:${ann.box.x}%;top:max(4px, calc(${ann.box.y}% - 24px))" title="${esc(ann.note)}">#${idx + 1}</button>
                        `).join("")}
                    </div>
                </figure>
            `;
        };

        const leftGIdx = GAP_GALLERY.findIndex(g => g.id === `${fig.id}-left`);
        const rightGIdx = GAP_GALLERY.findIndex(g => g.id === `${fig.id}-right`);

        const detailedMarks = leftMarks.filter(m => m.reason || m.suggestion);
        const listHtml = detailedMarks.length > 0 ? `
            <div class="${fig.layout === "side" ? "marks-side-list" : "marks-grid-list"}">
                ${detailedMarks.map(m => {
                    const reply = d.annotations.find(a => a.markId === m.markId);
                    return `
                        <button type="button" class="mark-list-item ${state.hoveredMarkId === m.markId ? "is-hovered" : ""}" data-action="open-mark-pop" data-mark-id="${esc(m.markId)}" data-hover-mark="${esc(m.markId)}">
                            <span class="mark-key-badge num" style="background:${m.color}">${esc(m.key)}</span>
                            <span class="mark-item-content">
                                <span class="mark-item-title">
                                    <span>${esc(m.label)}</span>
                                    ${reply ? `<span class="inline-tag accent">已回</span>` : ""}
                                </span>
                                ${m.reason ? `<span class="mark-item-reason">${esc(m.reason)}</span>` : ""}
                                ${m.suggestion ? `<span class="mark-item-sug">${esc(m.suggestion)}</span>` : ""}
                                ${reply ? `<span class="mark-item-reply">你的意见：${esc(reply.note)}</span>` : ""}
                            </span>
                        </button>
                    `;
                }).join("")}
            </div>
        ` : "";

        if (fig.layout === "pair") {
            return `
                <section id="sec-${fig.id}" class="board-section board-wide">
                    <h2>${esc(fig.title)}</h2>
                    ${fig.lead ? `<p class="board-lead">${esc(fig.lead)}</p>` : ""}
                    <div class="fig-pair-grid">
                        ${renderSide(fig.left, leftGIdx, leftMarks, `${fig.id}-left`)}
                        ${renderSide(fig.right, rightGIdx, rightMarks, `${fig.id}-right`)}
                    </div>
                </section>
            `;
        }
        if (fig.layout === "side") {
            return `
                <section id="sec-${fig.id}" class="board-section board-wide">
                    <h2>${esc(fig.title)}</h2>
                    <div class="fig-side-layout">
                        <div class="fig-pair-grid">
                            ${renderSide(fig.left, leftGIdx, leftMarks, `${fig.id}-left`)}
                            ${renderSide(fig.right, rightGIdx, [], `${fig.id}-right`)}
                        </div>
                        ${listHtml}
                    </div>
                </section>
            `;
        }
        return `
            <section id="sec-${fig.id}" class="board-section board-wide">
                <h2>${esc(fig.title)}</h2>
                <div class="fig-group">
                    ${renderSide(fig.left, leftGIdx, leftMarks, `${fig.id}-left`)}
                    ${listHtml}
                    ${fig.right ? `<div style="max-width:1080px">${renderSide(fig.right, rightGIdx, [], `${fig.id}-right`)}</div>` : `<p style="color:var(--text-muted);font-weight:500">${esc(fig.emptyNote || "")}</p>`}
                </div>
            </section>
        `;
    }

    function renderGapBoardHtml(board) {
        return `
            <nav class="board-nav" aria-label="评审板目录">
                <a href="#sec-fusion" data-scroll-to="sec-fusion">融合后</a>
                <a href="#sec-merged" data-scroll-to="sec-merged">收掉的</a>
                <a href="#sec-discuss" data-scroll-to="sec-discuss">要你定的（6）</a>
                <a href="#sec-marks" data-scroll-to="sec-marks">还原稿（${MARKS.totalUnique} 标注）</a>
                ${GAP_FIGURES.map(f => `<a href="#sec-${f.id}" data-scroll-to="sec-${f.id}">${esc(f.title.split("，")[0])}</a>`).join("")}
            </nav>
            <div class="board-body">
                <section id="sec-fusion" class="board-section board-read">
                    <h2>融合后是什么样</h2>
                    <p class="board-lead">你说话 → Bot 去做 → 只在要你时找你 → 定完还能反悔。</p>
                    <ol class="board-rules" data-annotatable="三条核心原则">
                        <li><b>一件事只有一份</b>在哪里看到都是同一件，一处答了别处跟着变。</li>
                        <li><b>每个地方只干一件事</b>聊天里看它派出去了什么，输入框上面看现在要你定什么，主页看它手上全部的活，详情看一件活的来龙去脉。</li>
                        <li><b>平时安静</b>收着是一行，要你时才占地方。</li>
                    </ol>
                    <h3>你说话</h3>
                    <div class="fusion-rows">
                        <article class="fusion-row" data-annotatable="消息排队"><h4>消息排队<span class="fusion-tag">用现在的</span></h4><p>运行中可以插话或排到后面，也能取回来改、删、暂停。定时提醒到点也走这条队。</p><p class="mut">稿子完全没画；外观换成稿子的安静样式。</p></article>
                        <article class="fusion-row" data-annotatable="停止与继续"><h4>停止与继续<span class="fusion-tag">用现在的</span></h4><p>停止、停止并清空、继续、接着做都留，悬停那一行才出现。</p><p class="mut">稿子只有一个停止。</p></article>
                        <article class="fusion-row" data-annotatable="模型、耗时、token"><h4>模型、耗时、token<span class="fusion-tag">两边合</span></h4><p>悬停那条消息才出现。</p><p class="mut">现在一直露着，稿子干脆不显示。</p></article>
                        <article class="fusion-row" data-annotatable="新聊天第一屏"><h4>新聊天第一屏<span class="fusion-tag">两边合</span></h4><p>内容用现在的：头像、最近三个、三条起手句。样子照稿子。</p><p class="mut">起手句点了只填进输入框，不会误发。</p></article>
                    </div>
                    <h3>Bot 去做</h3>
                    <div class="fusion-rows">
                        <article class="fusion-row" data-annotatable="派出去的活"><h4>派出去的活<span class="fusion-tag">两边合</span></h4><p>聊天里一批一条，进度原地更新，点开进详情；主页放全部。</p><p class="mut">现在同一件活有四处在显示：卡片、回执、托盘、委托单。合成两处，聊天不再刷屏。<a href="#sec-chat" data-scroll-to="sec-chat">看图</a></p></article>
                        <article class="fusion-row" data-annotatable="要你定的事"><h4>要你定的事<span class="fusion-tag">两边合</span></h4><p>平时一行“1 件等你”。选择题和单次审批点开就地答；改稿和设定入库进详情，旁边对着稿纸答。</p><p class="mut">现在一直占着 185 像素；稿子全要跳去详情。小事不用跳，大事看得全。<a href="#sec-diff" data-scroll-to="sec-diff">看图</a></p></article>
                    </div>
                </section>

                <section id="sec-merged" class="board-section board-read">
                    <h2>收掉的，和必须留的</h2>
                    <div class="two-col-notes">
                        <div data-annotatable="稿子里有，收掉">
                            <h3>稿子里有，收掉</h3>
                            <ul>
                                <li><b>主页的筛选</b>已经按状态分了组。</li>
                                <li><b>定时提醒的三个入口</b>只留主页底部那个。</li>
                                <li><b>主页“更多”菜单</b>四项都另有入口，只留齿轮。</li>
                                <li><b>通知的四个开关</b>合成一个“需要我时提醒”。</li>
                            </ul>
                        </div>
                        <div data-annotatable="稿子漏画，必须留">
                            <h3>稿子漏画，必须留</h3>
                            <ul>
                                <li>换到别的聊天再回来，停在哪、写到一半的话、选到一半的答案都还在。</li>
                                <li>答完一件，焦点不落到下一件的批准按钮上，连按回车不会误批。</li>
                                <li>往上翻时不会被新消息拽到底，有“回到最新”。</li>
                                <li>断线重连、读失败重试；几个窗口同时开着，一处答了别处跟着消失。</li>
                            </ul>
                        </div>
                    </div>
                </section>

                <section id="sec-discuss" class="board-section board-read">
                    <h2>要你定的</h2>
                    <p class="board-lead">前五题改动大，或和你点过头的不一样。</p>
                    ${board.questions.map(q => renderQuestionInlineBlock(board, q)).join("")}
                </section>

                <section id="sec-marks" class="board-section board-wide" style="padding-bottom:6px">
                    <div class="marks-head-bar">
                        <div>
                            <h2 style="margin-bottom:2px">还原稿 · 12 组界面对比</h2>
                            <span style="font-size:13px;color:var(--text-secondary)">点击任意图片进入全窗放大与叠图对比；点击图上编号或说明项直接回复</span>
                        </div>
                        <div class="marks-filter-row">
                            ${MARK_CATEGORIES.map(c => {
                                const off = state.hiddenCats.has(c.id);
                                return `
                                    <button type="button" class="cat-toggle ${off ? "is-off" : ""}" data-action="toggle-cat" data-cat="${c.id}">
                                        <span class="cat-dot" style="background:${c.color}"></span>
                                        <span>${c.name} · ${c.title}</span>
                                        <span class="num" style="color:var(--text-muted)">${MARKS.counters[c.id]}</span>
                                    </button>
                                `;
                            }).join("")}
                        </div>
                    </div>
                </section>

                ${GAP_FIGURES.map(fig => renderFigureBlock(board, fig)).join("")}
            </div>
        `;
    }

    function renderFallbackBoardHtml(board) {
        const pageQs = board.questions.filter(q => q.onPage);
        return `
            <div class="board-body">
                <section class="board-section board-read">
                    <div style="display:flex;align-items:center;gap:8px;margin-bottom:6px">
                        <span class="inline-tag warn">真实兜底全景演示</span>
                        <span style="font-size:13px;color:var(--text-muted)">w00066 / t19 · v3</span>
                    </div>
                    <h2>工作台快捷键与浮窗边界</h2>
                    <p class="board-lead">这份板专门用来实测“右栏退位之后，兜底还稳不稳”：页外必答题、自绘控件报错、跨版本作废答案、位置已消失的旧标注、已答改答、历史附件缺失占位与会话更换通知都在这里。</p>
                    <div class="fallback-box is-warn" style="margin-bottom:18px">
                        <div class="fallback-box-head">
                            <span>有 1 道必答题未出现在本页正文里（Agent 用命令行直接追加）</span>
                            <button type="button" class="btn btn-sm btn-primary" data-action="open-sheet" data-tab="digest">打开核对单作答</button>
                        </div>
                    </div>
                    ${pageQs.map(q => renderQuestionInlineBlock(board, q)).join("")}
                </section>
            </div>
        `;
    }

    function renderAdoptedBoardHtml(board) {
        return `
            <div class="board-body">
                <section class="board-section board-read">
                    <div style="display:flex;align-items:center;gap:8px;margin-bottom:8px">
                        <span class="inline-tag success">Agent 已采纳</span>
                        <span style="font-size:13px;color:var(--text-muted)">${esc(board.adoptedSummary)}</span>
                    </div>
                    <h2>${esc(board.title)}</h2>
                    <p class="board-lead">全部题目均已答复并被 Agent 确认采纳；如后续想反悔，点任意题目的「改答」即可发起补充答复。</p>
                    ${board.questions.map(q => renderQuestionInlineBlock(board, q)).join("")}
                </section>
            </div>
        `;
    }

    // ---- Layout Agent Mark Overlays on Visible Figures ----
    function layoutAllFigureOverlays() {
        const board = currentBoard();
        if (board.id !== "gap-board") return;
        const stages = document.querySelectorAll("#canvas-scroll [data-fig-stage]");
        for (const stage of stages) {
            const marksKey = stage.getAttribute("data-marks-key");
            const overlay = stage.querySelector("[data-overlay-for]");
            if (!overlay || !marksKey) continue;
            const img = stage.querySelector("img");
            const draw = () => {
                const w = stage.clientWidth;
                const h = stage.clientHeight;
                if (w < 40 || h < 40) return;
                const marks = (MARKS.byKey[marksKey] || []).filter(m => !state.hiddenCats.has(m.categoryId));
                const placed = layoutLabels(w, h, marks, w < 720);
                overlay.innerHTML = placed.map(p => {
                    const m = p.mark;
                    const replied = board.draft.annotations.some(a => a.markId === m.markId);
                    const hovered = state.hoveredMarkId === m.markId;
                    return `
                        <div class="agent-box ${hovered ? "is-hovered" : ""}" style="left:${m.box.x}%;top:${m.box.y}%;width:${m.box.w}%;height:${m.box.h}%;border-color:${m.color}"></div>
                        <button type="button" class="agent-pill num ${replied ? "is-replied" : ""} ${hovered ? "is-hovered" : ""}" style="left:${p.x}px;top:${p.y}px;background:${m.color}" data-action="open-mark-pop" data-mark-id="${esc(m.markId)}" data-hover-mark="${esc(m.markId)}" title="${esc(m.key + " " + m.label)}">
                            <span>${esc(m.key)}</span>
                            ${!p.compact ? `<span>${esc(m.label)}</span>` : ""}
                            ${replied ? `<span aria-hidden="true">✓</span>` : ""}
                        </button>
                    `;
                }).join("");
            };
            if (img && img.complete && img.naturalWidth > 0) draw();
            else if (img) img.addEventListener("load", draw, { once: true });
        }
    }

    // ---- Floating Review Dock (The Signature Piece) ----
    function renderDock() {
        const host = document.getElementById("review-dock-host");
        host.classList.toggle("is-suppressed", state.sheetOpen);
        const board = currentBoard();
        const stats = boardStats(board);
        const ro = isReadOnly(board);

        if (state.dockMinimized) {
            host.innerHTML = `
                <button type="button" class="review-dock is-minimized" data-action="restore-dock" aria-label="展开审阅底部条">
                    <span class="status-dot ${stats.totalChanges > 0 ? "accent" : stats.fallbackCount > 0 ? "warn" : "ok"}"></span>
                    <span class="num" style="font-size:13px;font-weight:600">${stats.totalChanges > 0 ? `待交 ${stats.totalChanges}` : `批签 · ${stats.pendingQs.length}`}</span>
                </button>
            `;
            return;
        }

        if (ro) {
            host.innerHTML = `
                <div class="review-dock" role="region" aria-label="只读状态">
                    <span class="dock-seg" style="cursor:default">
                        <span class="status-dot warn"></span>
                        <span>${esc(ro)}</span>
                    </span>
                    ${board.viewingVersion !== board.latestVersion ? `
                        <button type="button" class="dock-submit-btn is-primary" data-action="switch-version" data-ver="${board.latestVersion}">切回 v${board.latestVersion}</button>
                    ` : ""}
                    <button type="button" class="dock-seg" data-action="open-sheet" data-tab="history">${icon("history")} 记录</button>
                </div>
            `;
            return;
        }

        const totalQs = board.questions.length;
        const doneQs = stats.answeredQs.length + stats.chosenIds.filter(id => !board.answers[id]).length;
        const nextUnanswered = stats.pendingQs.find(q => q.onPage && !board.draft.values[q.id]);

        const primaryLabel = stats.totalChanges > 0
            ? `核对并提交 · ${stats.totalChanges}`
            : stats.fallbackCount > 0
                ? `处理兜底 (${stats.fallbackCount})`
                : stats.pendingQs.length > 0
                    ? "核对 / 跳过"
                    : "审阅记录";

        const isPrimaryStrong = stats.totalChanges > 0 || stats.fallbackCount > 0;

        host.innerHTML = `
            <div class="review-dock" role="region" aria-label="审阅进度与提交">
                ${stats.fallbackCount > 0 ? `
                    <button type="button" class="dock-seg is-warn" data-action="open-sheet" data-tab="digest" title="查看需要在核对单处理的兜底事项">
                        ${icon("alert-triangle")}
                        <span class="num">${stats.fallbackCount} 项兜底</span>
                    </button>
                    <div class="dock-divider"></div>
                ` : ""}

                <button type="button" class="dock-seg" data-action="open-popover" data-pop="q-jump" title="查看题目进度并跳转">
                    ${icon("list-checks")}
                    <span class="num">${doneQs} / ${totalQs}</span>
                </button>

                ${nextUnanswered ? `
                    <button type="button" class="dock-seg hide-mobile" data-action="jump-q" data-qid="${nextUnanswered.id}" title="跳到下一道未答题">
                        <span>下一题</span>
                        ${icon("arrow-down")}
                    </button>
                ` : ""}

                <div class="dock-divider"></div>

                <button type="button" class="dock-seg" data-action="open-sheet" data-tab="digest" title="查看已标意见">
                    ${icon("highlighter")}
                    <span class="num">标注 ${stats.annCount}</span>
                </button>

                <button type="button" class="dock-submit-btn ${isPrimaryStrong ? "is-primary" : "is-quiet"}" data-action="open-sheet" data-tab="${stats.pendingQs.length === 0 && stats.totalChanges === 0 ? "history" : "digest"}">
                    ${isPrimaryStrong ? icon("send") : ""}
                    <span class="num">${primaryLabel}</span>
                </button>

                <button type="button" class="icon-btn icon-btn-sm hide-mobile" data-action="open-sheet" data-tab="history" aria-label="历史答复与采纳状态" title="答复记录与 Agent 采纳状态">
                    ${icon("history")}
                    ${board.adoption === "waiting" ? `<span class="status-dot warn" style="position:absolute;top:4px;right:4px"></span>` : board.adoption === "adopted" ? `<span class="status-dot ok" style="position:absolute;top:4px;right:4px"></span>` : ""}
                </button>

                <button type="button" class="icon-btn icon-btn-sm hide-mobile" data-action="minimize-dock" aria-label="收折底栏到角落" title="暂时收折到右下角">
                    ${icon("chevron-down")}
                </button>
            </div>
        `;
    }

    // ---- Right Overlay Review Sheet (Digest / Full Fallback Form / History & Adoption) ----
    function renderSheet() {
        const scrim = document.getElementById("sheet-scrim");
        const sheet = document.getElementById("review-sheet");
        document.body.classList.toggle("has-sheet-open", state.sheetOpen);
        document.getElementById("review-dock-host")?.classList.toggle("is-suppressed", state.sheetOpen);
        scrim.classList.toggle("is-open", state.sheetOpen);
        sheet.classList.toggle("is-open", state.sheetOpen);
        sheet.setAttribute("aria-hidden", String(!state.sheetOpen));
        if (!state.sheetOpen) return;

        const board = currentBoard();
        const stats = boardStats(board);
        const ro = isReadOnly(board);
        const d = board.draft;

        let bodyHtml = "";
        if (state.sheetTab === "digest") {
            bodyHtml = renderSheetDigest(board, stats, ro);
        } else if (state.sheetTab === "all") {
            bodyHtml = renderSheetAllForm(board, stats, ro);
        } else {
            bodyHtml = renderSheetHistory(board);
        }

        // Fixed footer (only on digest & all tabs when editable, hidden on fresh receipt with empty draft)
        let footerHtml = "";
        const isFreshReceipt = Boolean(state.sheetTab === "digest" && state.lastReceipt && state.lastReceipt.boardId === board.id && stats.totalChanges === 0);
        if (state.sheetTab !== "history" && !ro && !isFreshReceipt) {
            const hasErr = Boolean(state.submitError);
            const hasReqMissing = stats.requiredMissing.length > 0;
            const canSubmit = !state.submitting && !hasReqMissing && (stats.totalChanges > 0 || stats.canSkipAll);

            let statusClass = "";
            let statusText = "";
            if (hasErr) {
                statusClass = "is-danger";
                statusText = state.submitError;
            } else if (state.submitting) {
                statusText = "正在写入记录…";
            } else if (hasReqMissing) {
                statusClass = "is-warn";
                statusText = `还有 ${stats.requiredMissing.length} 道必答题未选`;
            } else {
                const parts = [];
                if (stats.chosenIds.length > 0) parts.push(`${stats.chosenIds.length} 题`);
                if (stats.annCount > 0) parts.push(`${stats.annCount} 条标注`);
                if (stats.imgCount > 0) parts.push(`${stats.imgCount} 张图`);
                if (d.note.trim() !== "") parts.push("含备注");
                statusText = parts.length > 0 ? `本次将提交：${parts.join(" · ")}` : (stats.canSkipAll ? "全部选答，可直接跳过提交" : "尚未填写内容");
            }

            let btnText = "提交答复";
            if (state.submitting) btnText = "提交中…";
            else if (hasErr) btnText = "重试提交";
            else if (stats.chosenIds.length > 0 && stats.annCount > 0) btnText = `提交 ${stats.chosenIds.length} 题与 ${stats.annCount} 条标注`;
            else if (stats.chosenIds.length > 0) btnText = `提交 ${stats.chosenIds.length} 题`;
            else if (stats.annCount > 0) btnText = `提交 ${stats.annCount} 条标注`;
            else if (d.note.trim() !== "" || stats.imgCount > 0) btnText = "提交备注与图片";
            else if (stats.canSkipAll) btnText = "跳过全部并提交";

            footerHtml = `
                <footer class="sheet-footer">
                    <div class="sheet-status-slot ${statusClass}" role="${hasErr ? "alert" : "status"}">
                        <span>${esc(statusText)}</span>
                        ${state.simulateOffline ? `<span class="inline-tag danger">模拟断线中</span>` : ""}
                    </div>
                    <div class="sheet-footer-actions">
                        <button type="button" class="btn btn-primary" data-action="submit-answer" ${!canSubmit ? "disabled" : ""}>
                            ${icon("send")}
                            <span class="num">${btnText}</span>
                        </button>
                    </div>
                </footer>
            `;
        }

        sheet.innerHTML = `
            <div class="sheet-handle" aria-hidden="true"></div>
            <header class="sheet-header">
                <div class="sheet-tabs" role="tablist" aria-label="核对单视图">
                    <button type="button" class="sheet-tab ${state.sheetTab === "digest" ? "is-active" : ""}" role="tab" aria-selected="${state.sheetTab === "digest"}" data-action="set-sheet-tab" data-tab="digest">
                        核对提交
                        ${stats.totalChanges > 0 ? `<span class="num" style="color:var(--accent-text)">${stats.totalChanges}</span>` : ""}
                    </button>
                    <button type="button" class="sheet-tab ${state.sheetTab === "all" ? "is-active" : ""}" role="tab" aria-selected="${state.sheetTab === "all"}" data-action="set-sheet-tab" data-tab="all">
                        全部题目
                    </button>
                    <button type="button" class="sheet-tab ${state.sheetTab === "history" ? "is-active" : ""}" role="tab" aria-selected="${state.sheetTab === "history"}" data-action="set-sheet-tab" data-tab="history">
                        记录
                        ${board.history.length > 0 ? `<span class="num">${board.history.length}</span>` : ""}
                    </button>
                </div>
                <button type="button" class="icon-btn icon-btn-sm" data-action="close-sheet" aria-label="收起核对单" title="收起（Esc）">
                    ${icon("x")}
                </button>
            </header>
            <div class="sheet-body scroll-thin">${bodyHtml}</div>
            ${footerHtml}
        `;
    }

    function renderSheetDigest(board, stats, ro) {
        const d = board.draft;
        const blocks = [];

        // If just submitted on this board, show live Receipt & Agent Notify state right on top
        if (state.lastReceipt && state.lastReceipt.boardId === board.id) {
            blocks.push(renderReceiptBlock(board));
        }

        if (ro) {
            blocks.push(`<div class="fallback-box is-warn"><div class="fallback-box-head"><span>${esc(ro)}</span></div></div>`);
        }

        // 1. Urgent Fallback Items (Ask-only questions, Stale options, Broken UI)
        const urgentQs = board.questions.filter(q => !board.answers[q.id] && (!q.onPage || q.stale || q.brokenCustomUi));
        if (urgentQs.length > 0 && !ro) {
            blocks.push(`
                <section class="sheet-section">
                    <h3 class="sheet-sec-title">
                        <span>需在核对单处理</span>
                        <span class="inline-tag warn num">${urgentQs.length}</span>
                    </h3>
                    ${urgentQs.map(q => renderCompactFallbackControl(board, q)).join("")}
                </section>
            `);
        }

        // 2. Chosen Answers Summary (No duplicate full form!)
        const chosenQs = stats.chosenIds.map(id => board.questions.find(q => q.id === id)).filter(Boolean);
        const skippedPending = stats.pendingQs.filter(q => !stats.chosenIds.includes(q.id) && q.onPage && !q.stale && !q.brokenCustomUi);
        const justSubmittedEmpty = Boolean(state.lastReceipt && state.lastReceipt.boardId === board.id && stats.totalChanges === 0);

        if (!justSubmittedEmpty) blocks.push(`
            <section class="sheet-section">
                <h3 class="sheet-sec-title">
                    <span>本次答复</span>
                    <span class="num" style="color:var(--text-muted)">${chosenQs.length} / ${stats.pendingQs.length + stats.chosenIds.filter(id => Boolean(board.answers[id])).length}</span>
                </h3>
                ${chosenQs.length === 0 ? `
                    <p style="margin:0;font-size:13px;color:var(--text-muted)">还没有在页面里选题。可以直接在左侧页面点选，或切到「全部题目」集中作答。</p>
                ` : `
                    <div class="digest-list">
                        ${chosenQs.map(q => {
                            const val = d.values[q.id];
                            const cm = (d.comments[q.id] || "").trim();
                            const atts = d.attachments.filter(a => a.questionId === q.id);
                            return `
                                <div class="digest-item">
                                    <div class="digest-item-top">
                                        <span class="digest-q-label">${esc(q.label)}</span>
                                        <div class="digest-actions">
                                            ${q.onPage ? `<button type="button" class="icon-btn icon-btn-sm" data-action="jump-q" data-qid="${q.id}" title="滚到页面这一题">${icon("locate")}</button>` : ""}
                                            ${!ro ? `<button type="button" class="icon-btn icon-btn-sm" data-action="clear-q" data-qid="${q.id}" title="清除">${icon("x")}</button>` : ""}
                                        </div>
                                    </div>
                                    ${val !== undefined ? `<div class="digest-answer-val">${esc(optionLabel(q, val))}</div>` : ""}
                                    ${cm ? `<div class="digest-comment">${esc(cm)}</div>` : ""}
                                    ${atts.length > 0 ? `<div style="font-size:12px;color:var(--accent-text)">附 ${atts.length} 张图</div>` : ""}
                                </div>
                            `;
                        }).join("")}
                    </div>
                `}
                ${skippedPending.length > 0 ? `
                    <div>
                        <button type="button" class="btn btn-sm btn-ghost" data-action="toggle-skipped">
                            ${icon(state.showSkippedQuestions ? "chevron-down" : "chevron-right")}
                            其余 ${skippedPending.length} 道选答题将跳过
                        </button>
                        ${state.showSkippedQuestions ? `
                            <div style="margin-top:6px;display:flex;flex-direction:column;gap:4px;padding-left:8px">
                                ${skippedPending.map(q => `
                                    <button type="button" class="menu-item" data-action="jump-q" data-qid="${q.id}">
                                        <span class="menu-item-left" style="font-size:12.5px;color:var(--text-secondary)">${esc(q.label)}</span>
                                        ${icon("locate")}
                                    </button>
                                `).join("")}
                            </div>
                        ` : ""}
                    </div>
                ` : ""}
            </section>
        `);

        // 3. Draft Annotations List (including "原来的位置没了" fallback)
        if (!justSubmittedEmpty) blocks.push(`
            <section class="sheet-section">
                <h3 class="sheet-sec-title">
                    <span>画布标注与回复</span>
                    <span class="num" style="color:var(--text-muted)">${d.annotations.length}</span>
                </h3>
                ${d.annotations.length === 0 ? `
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
                        <span style="font-size:13px;color:var(--text-muted)">暂无标注</span>
                        ${!ro ? `<button type="button" class="btn btn-sm btn-secondary" data-action="start-annotate-from-sheet">${icon("highlighter")} 去画框标注</button>` : ""}
                    </div>
                ` : renderAnnotationsListHtml(d.annotations, !ro)}
            </section>
        `);

        // 4. Whole-Answer Note & Global Image Attachment
        const noteAtts = d.attachments.filter(a => a.questionId === null);
        if (!ro && !justSubmittedEmpty) {
            blocks.push(`
                <section class="sheet-section">
                    <h3 class="sheet-sec-title"><span>整份备注与贴图</span></h3>
                    <textarea class="field-textarea" rows="2" data-board-note="true" placeholder="写给 Agent 的补充意见（可选）">${esc(d.note)}</textarea>
                    ${noteAtts.length > 0 ? `
                        <div class="attach-strip" style="margin-top:0">
                            ${noteAtts.map(a => `
                                <div class="attach-tile">
                                    <img src="${esc(a.src)}" alt="${esc(a.name)}">
                                    <button type="button" class="attach-rm" data-action="remove-att" data-att-id="${a.id}" aria-label="移除">×</button>
                                </div>
                            `).join("")}
                        </div>
                    ` : ""}
                    <div style="display:flex;gap:6px">
                        <button type="button" class="btn btn-sm btn-ghost" data-action="attach-sample" data-qid="">${icon("image")} 附参考图</button>
                    </div>
                </section>
            `);
        }

        return blocks.join("");
    }

    function renderCompactFallbackControl(board, q) {
        const val = board.draft.values[q.id];
        const tag = !q.onPage ? "页外提问" : q.brokenCustomUi ? "控件兜底" : "旧答作废";
        return `
            <div class="fallback-box ${!val ? "is-warn" : ""}">
                <div class="fallback-box-head">
                    <span>${esc(q.label)}</span>
                    <span class="inline-tag ${!q.onPage && q.required ? "danger" : "warn"}">${tag}</span>
                </div>
                ${q.stale ? `<div style="font-size:12.5px;color:var(--status-warning)">${esc(q.stale.reason)}</div>` : ""}
                <div class="q-options">
                    ${q.options.map(opt => {
                        const sel = val === opt.value;
                        return `
                            <button type="button" class="q-opt ${sel ? "is-selected" : ""}" style="padding:8px 11px" data-action="pick-opt" data-qid="${q.id}" data-val="${esc(opt.value)}">
                                <span class="q-radio"></span>
                                <span class="q-opt-body">
                                    <span class="q-opt-title" style="font-size:13px">${esc(opt.label)} ${(q.recommend || []).includes(opt.value) ? `<span class="inline-tag accent">推荐</span>` : ""}</span>
                                </span>
                            </button>
                        `;
                    }).join("")}
                </div>
            </div>
        `;
    }

    function renderAnnotationsListHtml(list, editable) {
        let customSeq = 0;
        return `
            <div class="digest-list">
                ${list.map((ann) => {
                    const isEditing = state.editingAnnId === ann.id;
                    if (!ann.markKey) customSeq += 1;
                    const badgeStyle = ann.color ? `background:${ann.color};color:#fff` : `background:var(--bg-subtle);color:var(--text-secondary)`;
                    const badgeText = ann.markKey || `#${customSeq}`;
                    return `
                        <div class="digest-item">
                            <div class="digest-item-top">
                                <div style="display:flex;align-items:center;gap:7px;min-width:0;flex:1">
                                    <span class="inline-tag num" style="${badgeStyle};padding:0 6px;height:20px">${esc(badgeText)}</span>
                                    <span class="digest-q-label" style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(ann.excerpt)}</span>
                                </div>
                                <div class="digest-actions">
                                    <button type="button" class="icon-btn icon-btn-sm" ${ann.missing ? "disabled" : ""} data-action="reveal-ann" data-ann-id="${ann.id}" title="${ann.missing ? "原来的位置没了" : "定位到页面"}">${icon("locate")}</button>
                                    ${editable ? `<button type="button" class="icon-btn icon-btn-sm" data-action="start-edit-ann" data-ann-id="${ann.id}" title="改字">${icon("pencil")}</button>` : ""}
                                    ${editable ? `<button type="button" class="icon-btn icon-btn-sm btn-danger-ghost" data-action="remove-ann" data-ann-id="${ann.id}" title="删除">${icon("trash")}</button>` : ""}
                                </div>
                            </div>
                            ${ann.missing ? `<span style="font-size:12px;color:var(--status-warning)">原来的位置没了（保留文字供核对或删除）</span>` : ""}
                            ${isEditing ? `
                                <div style="display:flex;flex-direction:column;gap:6px;margin-top:4px">
                                    <textarea class="field-textarea" rows="2" id="inline-ann-edit">${esc(state.editingAnnText)}</textarea>
                                    <div style="display:flex;justify-content:flex-end;gap:6px">
                                        <button type="button" class="btn btn-sm btn-ghost" data-action="cancel-edit-ann">取消</button>
                                        <button type="button" class="btn btn-sm btn-primary" data-action="save-edit-ann" data-ann-id="${ann.id}">保存</button>
                                    </div>
                                </div>
                            ` : `<div class="digest-comment" style="color:var(--text-main)">${esc(ann.note)}</div>`}
                        </div>
                    `;
                }).join("")}
            </div>
        `;
    }

    function renderSheetAllForm(board, stats, ro) {
        const d = board.draft;
        const parts = [];
        if (ro) parts.push(`<div class="fallback-box is-warn"><div class="fallback-box-head"><span>${esc(ro)}</span></div></div>`);

        // Pending Questions (Full Fallback Form)
        if (stats.pendingQs.length > 0) {
            parts.push(`
                <section class="sheet-section">
                    <h3 class="sheet-sec-title"><span>待答（完整兜底表单）</span><span class="num">${stats.pendingQs.length}</span></h3>
                    ${stats.pendingQs.map(q => {
                        const val = d.values[q.id];
                        const cm = d.comments[q.id] || "";
                        return `
                            <div class="fallback-box">
                                <div class="fallback-box-head">
                                    <span>${esc(q.label)}</span>
                                    <div style="display:flex;gap:4px">
                                        ${q.required ? `<span class="inline-tag warn">必答</span>` : ""}
                                        ${!q.onPage ? `<span class="inline-tag accent">页外</span>` : `<button type="button" class="icon-btn icon-btn-sm" data-action="jump-q" data-qid="${q.id}" title="定位">${icon("locate")}</button>`}
                                    </div>
                                </div>
                                ${q.stale ? `<div style="font-size:12px;color:var(--status-warning)">${esc(q.stale.reason)}</div>` : ""}
                                <div class="q-options">
                                    ${q.options.map(opt => `
                                        <button type="button" class="q-opt ${val === opt.value ? "is-selected" : ""}" style="padding:7px 10px" ${ro ? "disabled" : ""} data-action="pick-opt" data-qid="${q.id}" data-val="${esc(opt.value)}">
                                            <span class="q-radio"></span>
                                            <span class="q-opt-title" style="font-size:13px">${esc(opt.label)} ${(q.recommend || []).includes(opt.value) ? `<span class="inline-tag accent">推荐</span>` : ""}</span>
                                        </button>
                                    `).join("")}
                                    <button type="button" class="q-opt ${val === "__other__" ? "is-selected" : ""}" style="padding:7px 10px" ${ro ? "disabled" : ""} data-action="pick-opt" data-qid="${q.id}" data-val="__other__">
                                        <span class="q-radio"></span>
                                        <span class="q-opt-title" style="font-size:13px">其他</span>
                                    </button>
                                </div>
                                <textarea class="field-textarea" rows="1" ${ro ? "disabled" : ""} data-q-comment="${q.id}" placeholder="补充说明（可选）">${esc(cm)}</textarea>
                            </div>
                        `;
                    }).join("")}
                </section>
            `);
        }

        // Answered Questions (with Edit / Cancel Edit)
        if (stats.answeredQs.length > 0) {
            parts.push(`
                <section class="sheet-section">
                    <h3 class="sheet-sec-title"><span>已答</span><span class="num">${stats.answeredQs.length}</span></h3>
                    ${stats.answeredQs.map(q => {
                        const ans = board.answers[q.id];
                        const isEd = Boolean(d.editing[q.id]);
                        if (isEd) {
                            const val = d.values[q.id];
                            return `
                                <div class="fallback-box">
                                    <div class="fallback-box-head">
                                        <span>${esc(q.label)}</span>
                                        <button type="button" class="btn btn-sm btn-ghost" data-action="cancel-edit-q" data-qid="${q.id}">取消改答</button>
                                    </div>
                                    <div class="q-options">
                                        ${q.options.map(opt => `
                                            <button type="button" class="q-opt ${val === opt.value ? "is-selected" : ""}" style="padding:7px 10px" data-action="pick-opt" data-qid="${q.id}" data-val="${esc(opt.value)}">
                                                <span class="q-radio"></span>
                                                <span class="q-opt-title" style="font-size:13px">${esc(opt.label)}</span>
                                            </button>
                                        `).join("")}
                                    </div>
                                </div>
                            `;
                        }
                        return `
                            <div class="digest-item">
                                <div class="digest-item-top">
                                    <span class="digest-q-label">${esc(q.label)}</span>
                                    ${!ro ? `<button type="button" class="btn btn-sm btn-ghost" data-action="start-edit-q" data-qid="${q.id}">改答</button>` : ""}
                                </div>
                                <div class="digest-answer-val">${esc(optionLabel(q, ans.value))}</div>
                                <span style="font-size:12px;color:var(--text-muted)">v${ans.version} 答 · ${esc(ans.submittedAt)}${ans.comment ? ` · ${esc(ans.comment)}` : ""}</span>
                            </div>
                        `;
                    }).join("")}
                </section>
            `);
        }

        // Earlier Versions & Closed/Superseded Questions (Read-only archive)
        if ((board.earlierQuestions || []).length > 0) {
            parts.push(`
                <section class="sheet-section">
                    <h3 class="sheet-sec-title"><span>之前几版的题（只读留底）</span><span class="num">${board.earlierQuestions.length}</span></h3>
                    <div class="digest-list">
                        ${board.earlierQuestions.map(eq => `
                            <div class="digest-item">
                                <span class="digest-q-label">${esc(eq.label)}</span>
                                <div class="digest-answer-val" style="font-size:13px">${esc(eq.answerText)}</div>
                                <span style="font-size:12px;color:var(--text-muted)">v${eq.version} 答 · ${esc(eq.answeredAt)}</span>
                            </div>
                        `).join("")}
                    </div>
                </section>
            `);
        }
        if ((board.closedQuestions || []).length > 0) {
            parts.push(`
                <section class="sheet-section">
                    <h3 class="sheet-sec-title"><span>已取代与撤回</span><span class="num">${board.closedQuestions.length}</span></h3>
                    <div class="digest-list">
                        ${board.closedQuestions.map(cq => `
                            <div class="digest-item">
                                <span style="text-decoration:line-through;color:var(--text-muted);font-size:13px">${esc(cq.label)}</span>
                                <span style="font-size:12px;color:var(--text-muted)">${esc(cq.outcome)}</span>
                            </div>
                        `).join("")}
                    </div>
                </section>
            `);
        }

        return parts.join("");
    }

    function renderReceiptBlock(board) {
        const rec = state.lastReceipt;
        const isAdopted = board.adoption === "adopted";
        return `
            <div class="receipt-card">
                <div class="receipt-title">${icon("check-circle")} ${esc(rec.title)}</div>
                <div style="font-size:13px;color:var(--text-main);display:flex;flex-direction:column;gap:3px">
                    ${rec.lines.slice(0, 5).map(l => `<span>· ${esc(l)}</span>`).join("")}
                    ${rec.lines.length > 5 ? `<span style="color:var(--text-secondary)">…等共 ${rec.lines.length} 项</span>` : ""}
                </div>
                <div style="display:flex;gap:8px;margin-top:4px;flex-wrap:wrap">
                    <button type="button" class="btn btn-sm btn-secondary" data-action="go-home">返回待审首页</button>
                    ${board.id === "gap-board" ? `<button type="button" class="btn btn-sm btn-ghost" data-action="open-board" data-board="fallback-board">审下一份（兜底演示）</button>` : ""}
                </div>
            </div>
            <div class="notify-card">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
                    <strong>Agent 接住状态</strong>
                    <span class="adopt-pill ${isAdopted ? "adopted" : "waiting"}">
                        <span class="status-dot ${isAdopted ? "ok" : "warn"}"></span>
                        ${isAdopted ? "Agent 已采纳" : "等待 Agent 采纳"}
                    </span>
                </div>
                <div style="color:var(--text-secondary)">
                    ${isAdopted
                        ? `${esc(board.asker.name)} 已读取这份答复并写入任务记录。`
                        : board.notifyState === "replaced"
                            ? `原提问会话 ${esc(board.asker.short)} 已结束，窗格 ${esc(board.asker.pane)} 上换成了 ${esc(board.asker.replacedBy.short)}。`
                            : board.notifyState === "delivered"
                                ? `已向 ${esc(board.asker.pane)}（${esc(board.asker.short)}）发送提醒，等待采纳。`
                                : board.notifyState === "skipped"
                                    ? `已选不推送通知，会话下次查答复时会读到。`
                                    : `答复已落盘。默认不打断会话，需要立即叫醒它可点下面通知。`}
                </div>
                ${!isAdopted ? `
                    <div class="notify-card-actions">
                        ${board.notifyState === "replaced"
                            ? `<button type="button" class="btn btn-sm btn-secondary" data-action="open-replaced-modal" data-board="${board.id}">发给新会话</button>`
                            : board.notifyState !== "delivered"
                                ? `<button type="button" class="btn btn-sm btn-secondary" data-action="manual-notify" data-board="${board.id}">通知 ${esc(board.asker.pane)}</button>`
                                : ""}
                        ${board.notifyState === "manual_only" ? `<button type="button" class="btn btn-sm btn-ghost" data-action="skip-notify" data-board="${board.id}">不通知</button>` : ""}
                        <button type="button" class="btn btn-sm btn-ghost" data-action="simulate-adopt" data-board="${board.id}">模拟 Agent 已采纳</button>
                    </div>
                ` : ""}
            </div>
        `;
    }

    function renderSheetHistory(board) {
        const blocks = [];
        if (board.adoption !== "none") {
            const isAdopted = board.adoption === "adopted";
            blocks.push(`
                <div class="notify-card">
                    <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
                        <strong>采纳与通知</strong>
                        <span class="adopt-pill ${isAdopted ? "adopted" : "waiting"}">
                            <span class="status-dot ${isAdopted ? "ok" : "warn"}"></span>
                            ${isAdopted ? "已采纳" : "等待采纳"}
                        </span>
                    </div>
                    <div style="color:var(--text-secondary)">
                        ${isAdopted ? esc(board.adoptedSummary || "Agent 已读答复并确认。") : `提问会话：${esc(board.asker.name)}`}
                    </div>
                    ${!isAdopted ? `
                        <div class="notify-card-actions">
                            ${board.notifyState === "replaced"
                                ? `<button type="button" class="btn btn-sm btn-secondary" data-action="open-replaced-modal" data-board="${board.id}">发给新会话</button>`
                                : `<button type="button" class="btn btn-sm btn-secondary" data-action="manual-notify" data-board="${board.id}">通知会话</button>`}
                            <button type="button" class="btn btn-sm btn-ghost" data-action="simulate-adopt" data-board="${board.id}">模拟已采纳</button>
                        </div>
                    ` : ""}
                </div>
            `);
        }

        if (board.history.length === 0) {
            blocks.push(`<p style="margin:12px 0;font-size:13.5px;color:var(--text-muted);text-align:center">还没有提交过答复</p>`);
            return blocks.join("");
        }

        blocks.push(`
            <section class="sheet-section">
                <h3 class="sheet-sec-title"><span>已交记录</span><span class="num">${board.history.length}</span></h3>
                <div class="digest-list">
                    ${board.history.map(h => `
                        <div class="digest-item" style="gap:7px">
                            <div style="font-size:12.5px;color:var(--text-muted)" class="num">
                                ${esc(h.submittedAt)} · ${esc(h.by)} · ${esc(h.summary)} · v${h.version}
                            </div>
                            ${h.note ? `<div class="digest-comment" style="color:var(--text-main)">${esc(h.note)}</div>` : ""}
                            ${Object.keys(h.values || {}).length > 0 ? `
                                <div style="display:flex;flex-direction:column;gap:3px;font-size:12.5px;color:var(--text-secondary)">
                                    ${Object.entries(h.values).map(([k, v]) => `<span>· ${esc(v)}</span>`).join("")}
                                </div>
                            ` : ""}
                            ${(h.annotations || []).length > 0 ? renderAnnotationsListHtml(h.annotations, false) : ""}
                            ${(h.attachments || []).length > 0 ? `
                                <div class="attach-strip">
                                    ${h.attachments.map(att => att.missing ? `
                                        <div class="attach-tile is-missing" title="${esc(att.name)}">
                                            ${icon("image")}
                                            <span>本地附件不存在</span>
                                        </div>
                                    ` : `
                                        <div class="attach-tile">
                                            <img src="${esc(att.src)}" alt="${esc(att.name)}" title="${esc(att.name + "（" + att.caption + "）")}">
                                        </div>
                                    `).join("")}
                                </div>
                            ` : ""}
                        </div>
                    `).join("")}
                </div>
            </section>
        `);
        return blocks.join("");
    }

    // ---- Full-Window Lightbox Renderer ----
    function renderLightbox() {
        const root = document.getElementById("lightbox-root");
        const lb = state.lightbox;
        root.classList.toggle("is-open", lb.open);
        if (!lb.open) return;

        const item = GAP_GALLERY[lb.index];
        if (!item) return;
        const board = currentBoard();
        const partner = item.comparePartnerIndex !== null ? GAP_GALLERY[item.comparePartnerIndex] : null;
        const pair = partner ? (item.compareRole === "right" ? { left: partner, right: item } : { left: item, right: partner }) : null;
        const mode = pair ? lb.mode : "single";
        const pct = Math.round(lb.scale * 100);

        const activeMarks = item.marksKey ? (MARKS.byKey[item.marksKey] || []).filter(m => !state.hiddenCats.has(m.categoryId)) : [];
        if (lb.activeMarkIdx >= activeMarks.length) lb.activeMarkIdx = 0;
        const focusedMark = activeMarks[lb.activeMarkIdx] || null;

        root.innerHTML = `
            <header class="lb-topbar">
                <div class="lb-title-group">
                    <span class="lb-title">${esc(item.title)}</span>
                    <span class="num" style="font-size:12.5px;color:var(--text-muted)">${lb.index + 1} / ${GAP_GALLERY.length}</span>
                </div>
                ${pair ? `
                    <div class="lb-seg" role="group" aria-label="对比模式">
                        <button type="button" class="${mode === "single" ? "is-active" : ""}" data-action="lb-mode" data-mode="single">${icon("image")}<span>单图</span></button>
                        <button type="button" class="${mode === "side" ? "is-active" : ""}" data-action="lb-mode" data-mode="side">${icon("columns")}<span>并排</span></button>
                        <button type="button" class="${mode === "overlay" ? "is-active" : ""}" data-action="lb-mode" data-mode="overlay">${icon("sliders")}<span>叠图</span></button>
                    </div>
                ` : ""}
                <div class="topbar-right">
                    <div class="hide-mobile" style="display:inline-flex;align-items:center;gap:2px">
                        <button type="button" class="icon-btn icon-btn-sm" data-action="lb-zoom" data-dir="-1" aria-label="缩小" ${lb.scale <= 1 ? "disabled" : ""}>${icon("zoom-out")}</button>
                        <button type="button" class="btn btn-sm btn-ghost num" style="min-width:48px" data-action="lb-zoom-reset" title="重置缩放（0）">${pct}%</button>
                        <button type="button" class="icon-btn icon-btn-sm" data-action="lb-zoom" data-dir="1" aria-label="放大" ${lb.scale >= 5 ? "disabled" : ""}>${icon("zoom-in")}</button>
                    </div>
                    ${activeMarks.length > 0 ? `
                        <button type="button" class="icon-btn icon-btn-sm ${lb.hideMarks ? "is-active" : ""}" data-action="lb-toggle-marks" aria-label="${lb.hideMarks ? "显示标点" : "隐藏标点"}" title="${lb.hideMarks ? "显示标点" : "藏起标点看原图"}">
                            ${icon(lb.hideMarks ? "eye-off" : "eye")}
                        </button>
                    ` : ""}
                    <button type="button" class="btn btn-sm ${lb.annotate ? "btn-primary" : "btn-ghost"}" data-action="lb-toggle-annotate" aria-pressed="${lb.annotate}">
                        ${icon("highlighter")} <span class="hide-mobile">框选标注</span>
                    </button>
                    <button type="button" class="icon-btn icon-btn-sm" data-action="lb-step" data-delta="-1" aria-label="上一张">${icon("chevron-left")}</button>
                    <button type="button" class="icon-btn icon-btn-sm" data-action="lb-step" data-delta="1" aria-label="下一张">${icon("chevron-right")}</button>
                    <button type="button" class="icon-btn icon-btn-sm" data-action="lb-close" aria-label="关闭（Esc）">${icon("x")}</button>
                </div>
            </header>

            <div class="lb-stage ${lb.annotate ? "is-annotating" : "is-grabbable"}" id="lb-stage">
                ${mode === "single" ? renderLbSingle(item, board) : mode === "side" ? renderLbSide(pair, board) : renderLbOverlay(pair, board)}

                ${activeMarks.length > 0 && !lb.hideMarks && mode === "single" ? `
                    <div class="lb-bottom-bar" role="region" aria-label="标点漫游">
                        <button type="button" class="icon-btn icon-btn-sm" data-action="lb-mark-step" data-delta="-1" aria-label="上一个标点">${icon("chevron-left")}</button>
                        <button type="button" class="lb-stepper-info" data-action="open-mark-pop" data-mark-id="${esc(focusedMark.markId)}">
                            <span class="mark-key-badge num" style="background:${focusedMark.color};margin:0">${esc(focusedMark.key)}</span>
                            <span class="lb-stepper-text">${esc(focusedMark.label)}</span>
                            <span class="num" style="color:var(--text-muted);font-size:12px">${lb.activeMarkIdx + 1}/${activeMarks.length}</span>
                        </button>
                        <button type="button" class="icon-btn icon-btn-sm" data-action="lb-mark-step" data-delta="1" aria-label="下一个标点">${icon("chevron-right")}</button>
                    </div>
                ` : ""}
            </div>
        `;

        bindLightboxStageEvents();
    }

    function computeLbBoxSize(paneCount) {
        const vw = window.innerWidth - (paneCount === 2 ? 54 : 36);
        const vh = window.innerHeight - 126;
        const maxW = Math.max(220, vw / paneCount);
        const aspect = 16 / 10;
        let baseW = Math.min(maxW, vh * aspect);
        let baseH = baseW / aspect;
        if (baseH > vh) { baseH = vh; baseW = baseH * aspect; }
        return {
            w: Math.round(baseW * state.lightbox.scale),
            h: Math.round(baseH * state.lightbox.scale),
        };
    }

    function renderLbMarksHtml(item, boxW, boxH, board) {
        if (state.lightbox.hideMarks) return "";
        const marks = item.marksKey ? (MARKS.byKey[item.marksKey] || []).filter(m => !state.hiddenCats.has(m.categoryId)) : [];
        const focusedMark = marks[state.lightbox.activeMarkIdx] || null;
        const placed = layoutLabels(boxW, boxH, marks, boxW < 560);
        const userBoxes = board.draft.annotations.filter(a => a.figureId === item.id && a.box && !a.markId);

        return `
            ${placed.map(p => {
                const m = p.mark;
                const replied = board.draft.annotations.some(a => a.markId === m.markId);
                const isFocused = focusedMark && focusedMark.markId === m.markId;
                return `
                    <div class="agent-box ${isFocused ? "is-hovered" : ""}" style="left:${m.box.x}%;top:${m.box.y}%;width:${m.box.w}%;height:${m.box.h}%;border-color:${m.color}"></div>
                    <button type="button" class="agent-pill num ${replied ? "is-replied" : ""} ${isFocused ? "is-hovered" : ""}" style="left:${p.x}px;top:${p.y}px;background:${m.color}" data-action="open-mark-pop" data-mark-id="${esc(m.markId)}">
                        <span>${esc(m.key)}</span>
                        ${!p.compact ? `<span>${esc(m.label)}</span>` : ""}
                        ${replied ? `<span aria-hidden="true">✓</span>` : ""}
                    </button>
                `;
            }).join("")}
            ${userBoxes.map((ann, idx) => `
                <div class="user-box" style="left:${ann.box.x}%;top:${ann.box.y}%;width:${ann.box.w}%;height:${ann.box.h}%"></div>
                <button type="button" class="user-pin num" data-action="edit-ann-pop" data-ann-id="${ann.id}" style="left:${ann.box.x}%;top:max(4px, calc(${ann.box.y}% - 24px))">#${idx + 1}</button>
            `).join("")}
        `;
    }

    function renderLbSingle(item, board) {
        const { w, h } = computeLbBoxSize(1);
        const { panX, panY } = state.lightbox;
        return `
            <div class="lb-canvas-box" data-lb-draw-target="${item.id}" data-lb-title="${esc(item.title)}" style="width:${w}px;height:${h}px;transform:translate3d(${panX}px,${panY}px,0)">
                <img src="${esc(item.src)}" alt="${esc(item.title)}">
                ${renderLbMarksHtml(item, w, h, board)}
            </div>
        `;
    }

    function renderLbSide(pair, board) {
        const { w, h } = computeLbBoxSize(2);
        const { panX, panY } = state.lightbox;
        return `
            <div class="lb-side-grid">
                ${[pair.left, pair.right].map(pane => `
                    <div class="lb-pane">
                        <span class="lb-pane-tag">${esc(pane.caption)}</span>
                        <div class="lb-canvas-box" data-lb-draw-target="${pane.id}" data-lb-title="${esc(pane.title)}" style="width:${w}px;height:${h}px;transform:translate3d(${panX}px,${panY}px,0)">
                            <img src="${esc(pane.src)}" alt="${esc(pane.title)}">
                            ${renderLbMarksHtml(pane, w, h, board)}
                        </div>
                    </div>
                `).join("")}
            </div>
        `;
    }

    function renderLbOverlay(pair, board) {
        const { w, h } = computeLbBoxSize(1);
        const { panX, panY, splitPct } = state.lightbox;
        return `
            <div class="lb-canvas-box" id="lb-overlay-box" data-lb-draw-target="${pair.left.id}" data-lb-title="${esc(pair.left.title)}" style="width:${w}px;height:${h}px;overflow:hidden;transform:translate3d(${panX}px,${panY}px,0)">
                <img src="${esc(pair.right.src)}" alt="${esc(pair.right.title)}" style="position:absolute;inset:0">
                <span class="lb-pane-tag is-right">${esc(pair.right.caption)}</span>
                <div style="position:absolute;inset:0;clip-path:inset(0 ${100 - splitPct}% 0 0)">
                    <img src="${esc(pair.left.src)}" alt="${esc(pair.left.title)}" style="position:absolute;inset:0">
                    <span class="lb-pane-tag">${esc(pair.left.caption)}</span>
                    ${renderLbMarksHtml(pair.left, w, h, board)}
                </div>
                ${!state.lightbox.annotate ? `
                    <div class="lb-split-line" id="lb-split-handle" role="slider" tabindex="0" aria-label="对比分割线" aria-valuemin="5" aria-valuemax="95" aria-valuenow="${Math.round(splitPct)}" style="left:${splitPct}%">
                        <span class="lb-split-knob">${icon("move-horizontal")}</span>
                    </div>
                ` : ""}
            </div>
        `;
    }

    function bindLightboxStageEvents() {
        const stage = document.getElementById("lb-stage");
        if (!stage) return;

        stage.addEventListener("wheel", (e) => {
            e.preventDefault();
            const factor = e.deltaY < 0 ? 1.18 : 1 / 1.18;
            const next = Math.min(5, Math.max(1, Math.round(state.lightbox.scale * factor * 100) / 100));
            if (next === 1) { state.lightbox.panX = 0; state.lightbox.panY = 0; }
            state.lightbox.scale = next;
            renderLightbox();
        }, { passive: false });

        stage.addEventListener("dblclick", (e) => {
            if (state.lightbox.annotate || e.target.closest("button")) return;
            if (state.lightbox.scale > 1.05) {
                state.lightbox.scale = 1; state.lightbox.panX = 0; state.lightbox.panY = 0;
            } else {
                state.lightbox.scale = 2;
            }
            renderLightbox();
        });

        const splitHandle = document.getElementById("lb-split-handle");
        if (splitHandle) {
            splitHandle.addEventListener("pointerdown", (e) => {
                e.stopPropagation();
                e.preventDefault();
                const box = document.getElementById("lb-overlay-box").getBoundingClientRect();
                const onMove = (ev) => {
                    const pct = Math.min(96, Math.max(4, ((ev.clientX - box.left) / box.width) * 100));
                    state.lightbox.splitPct = Math.round(pct * 10) / 10;
                    renderLightbox();
                };
                const onUp = () => {
                    window.removeEventListener("pointermove", onMove);
                    window.removeEventListener("pointerup", onUp);
                };
                window.addEventListener("pointermove", onMove);
                window.addEventListener("pointerup", onUp);
            });
            splitHandle.addEventListener("keydown", (e) => {
                if (e.key === "ArrowLeft") { e.preventDefault(); state.lightbox.splitPct = Math.max(4, state.lightbox.splitPct - 4); renderLightbox(); }
                if (e.key === "ArrowRight") { e.preventDefault(); state.lightbox.splitPct = Math.min(96, state.lightbox.splitPct + 4); renderLightbox(); }
            });
        }

        stage.addEventListener("pointerdown", (e) => {
            if (e.button !== 0 || e.target.closest("button") || e.target.closest("#lb-split-handle")) return;
            if (state.lightbox.annotate) {
                const targetBox = e.target.closest("[data-lb-draw-target]");
                if (!targetBox) return;
                e.preventDefault();
                startBoxDrawing(e, targetBox, targetBox.getAttribute("data-lb-draw-target"), targetBox.getAttribute("data-lb-title"));
                return;
            }
            // Pan
            const startX = e.clientX, startY = e.clientY;
            const origX = state.lightbox.panX, origY = state.lightbox.panY;
            stage.classList.add("is-grabbing");
            const onMove = (ev) => {
                state.lightbox.panX = Math.round(origX + ev.clientX - startX);
                state.lightbox.panY = Math.round(origY + ev.clientY - startY);
                for (const box of stage.querySelectorAll(".lb-canvas-box")) {
                    box.style.transform = `translate3d(${state.lightbox.panX}px,${state.lightbox.panY}px,0)`;
                }
            };
            const onUp = () => {
                stage.classList.remove("is-grabbing");
                window.removeEventListener("pointermove", onMove);
                window.removeEventListener("pointerup", onUp);
            };
            window.addEventListener("pointermove", onMove);
            window.addEventListener("pointerup", onUp);
        });
    }

    // ---- Shared Drag-to-Draw Box Annotation Helper (Works in both Canvas & Lightbox!) ----
    function startBoxDrawing(downEvent, containerEl, figureId, excerpt) {
        const rect = containerEl.getBoundingClientRect();
        const preview = document.createElement("div");
        preview.className = "draw-preview-rect";
        containerEl.appendChild(preview);

        const sx = downEvent.clientX, sy = downEvent.clientY;
        let lastX = sx, lastY = sy;

        const update = (cx, cy) => {
            lastX = cx; lastY = cy;
            const l = Math.max(0, Math.min(sx, cx) - rect.left);
            const t = Math.max(0, Math.min(sy, cy) - rect.top);
            const r = Math.min(rect.width, Math.max(sx, cx) - rect.left);
            const b = Math.min(rect.height, Math.max(sy, cy) - rect.top);
            preview.style.left = `${l}px`;
            preview.style.top = `${t}px`;
            preview.style.width = `${Math.max(0, r - l)}px`;
            preview.style.height = `${Math.max(0, b - t)}px`;
        };
        update(sx, sy);

        const onMove = (ev) => update(ev.clientX, ev.clientY);
        const onUp = (ev) => {
            window.removeEventListener("pointermove", onMove);
            window.removeEventListener("pointerup", onUp);
            preview.remove();

            const l = Math.max(0, Math.min(sx, ev.clientX) - rect.left);
            const t = Math.max(0, Math.min(sy, ev.clientY) - rect.top);
            const r = Math.min(rect.width, Math.max(sx, ev.clientX) - rect.left);
            const b = Math.min(rect.height, Math.max(sy, ev.clientY) - rect.top);
            const pw = r - l, ph = b - t;
            if (pw < 10 || ph < 10) return;

            const box = {
                x: Math.round((l / rect.width) * 1000) / 10,
                y: Math.round((t / rect.height) * 1000) / 10,
                w: Math.round((pw / rect.width) * 1000) / 10,
                h: Math.round((ph / rect.height) * 1000) / 10,
            };
            openMarkPopover({
                kind: "new-box",
                figureId,
                excerpt,
                box,
                anchorX: Math.min(window.innerWidth - 360, Math.max(12, rect.left + l)),
                anchorY: Math.min(window.innerHeight - 200, Math.max(56, rect.top + b + 8)),
            });
        };
        window.addEventListener("pointermove", onMove);
        window.addEventListener("pointerup", onUp);
    }

    // ---- Popover Menus (Switch Board / Versions / Viewport / More / Question Jump / Status) ----
    function openPopover(kind, anchorEl) {
        const panel = document.getElementById("popover-panel");
        if (state.activePopover && state.activePopover.kind === kind) {
            closePopover();
            return;
        }
        closeMarkPopover();
        state.activePopover = { kind, anchorEl };
        const board = currentBoard();
        const stats = boardStats(board);

        let html = "";
        if (kind === "switch-board") {
            html = `<div class="menu-section-label">切换评审板</div>` + Object.values(state.boards).map(b => {
                const bs = boardStats(b);
                const statusTxt = b.adoption === "adopted" ? "已采纳" : b.adoption === "waiting" ? "待采纳" : `待答 ${bs.pendingQs.length}`;
                return `
                    <button type="button" class="menu-item" data-action="open-board" data-board="${b.id}">
                        <span class="menu-item-left">
                            ${b.id === board.id ? icon("check") : `<span style="width:14px"></span>`}
                            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(b.title)}</span>
                        </span>
                        <span class="num" style="font-size:12px;color:var(--text-muted);flex:none">${statusTxt}</span>
                    </button>
                `;
            }).join("");
        } else if (kind === "versions") {
            html = `<div class="menu-section-label">切换题表版本</div>` + board.versions.map(v => `
                <button type="button" class="menu-item" data-action="switch-version" data-ver="${v}">
                    <span class="menu-item-left">
                        ${v === board.viewingVersion ? icon("check") : `<span style="width:14px"></span>`}
                        <span class="num">v${v}${v === board.latestVersion ? "（最新）" : "（历史只读）"}</span>
                    </span>
                </button>
            `).join("");
        } else if (kind === "viewport") {
            html = `
                <div class="menu-section-label">模拟画布宽度</div>
                ${[["auto", "自适应全宽"], ["1440", "1440px 桌面"], ["390", "390px 手机"]].map(([id, label]) => `
                    <button type="button" class="menu-item" data-action="set-viewport" data-vp="${id}">
                        <span class="menu-item-left">${state.viewport === id ? icon("check") : `<span style="width:14px"></span>`}<span>${label}</span></span>
                    </button>
                `).join("")}
                <div class="menu-sep"></div>
                <button type="button" class="menu-item" data-action="toggle-fullscreen">
                    <span class="menu-item-left">${icon(state.fullscreen ? "minimize" : "maximize")}<span>${state.fullscreen ? "退出全屏" : "全屏画布"}</span></span>
                </button>
            `;
        } else if (kind === "more") {
            html = `
                <button type="button" class="menu-item" data-action="open-sheet" data-tab="all">
                    <span class="menu-item-left">${icon("list-checks")}<span>打开完整兜底表单</span></span>
                </button>
                <button type="button" class="menu-item" data-action="open-sheet" data-tab="history">
                    <span class="menu-item-left">${icon("history")}<span>答复记录与采纳状态</span></span>
                </button>
                <div class="menu-sep"></div>
                <div class="menu-section-label">故障与恢复演练</div>
                <button type="button" class="menu-item" data-action="toggle-offline-sim">
                    <span class="menu-item-left">${icon("wifi-off")}<span>${state.simulateOffline ? "关闭断线模拟" : "模拟下次提交断线"}</span></span>
                    ${state.simulateOffline ? icon("check") : ""}
                </button>
                <button type="button" class="menu-item" data-action="reset-demo">
                    <span class="menu-item-left">${icon("rotate-ccw")}<span>重置演示数据</span></span>
                </button>
                <div class="menu-sep"></div>
                <button type="button" class="menu-item is-danger" data-action="ask-close-review" ${board.state === "closed" ? "disabled" : ""}>
                    <span class="menu-item-left">${icon("x")}<span>关闭这份评审</span></span>
                </button>
            `;
        } else if (kind === "q-jump") {
            html = `<div class="menu-section-label">题目进度（点击直达）</div>` + board.questions.map(q => {
                const isAns = Boolean(board.answers[q.id]);
                const val = board.draft.values[q.id];
                const stateDot = isAns ? "ok" : val ? "accent" : (!q.onPage || q.stale || q.brokenCustomUi) ? "danger" : "warn";
                const stateTxt = isAns ? "已答" : val ? "已选" : !q.onPage ? "页外" : q.brokenCustomUi ? "兜底" : "待答";
                return `
                    <button type="button" class="menu-item" data-action="${q.onPage && !q.brokenCustomUi ? "jump-q" : "open-fallback-q"}" data-qid="${q.id}">
                        <span class="menu-item-left">
                            <span class="status-dot ${stateDot}"></span>
                            <span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(q.label)}</span>
                        </span>
                        <span style="font-size:11.5px;color:var(--text-muted);flex:none">${stateTxt}</span>
                    </button>
                `;
            }).join("");
        } else if (kind === "status") {
            html = `
                <div class="menu-section-label">面板状态</div>
                <div style="padding:6px 9px;font-size:12.5px;display:flex;flex-direction:column;gap:5px;color:var(--text-secondary)">
                    <div>推送：${state.simulateOffline ? '<span style="color:var(--status-danger)">已断开</span>' : "已连接"}</div>
                    <div>herdr：已订阅（v0.9）</div>
                    <div>数据：刚刚读到</div>
                </div>
            `;
        }

        panel.innerHTML = html;
        panel.classList.add("is-open");

        const rect = anchorEl.getBoundingClientRect();
        const pw = panel.offsetWidth || 240;
        const ph = panel.offsetHeight || 160;
        let left = rect.left;
        if (left + pw > window.innerWidth - 12) left = Math.max(12, rect.right - pw);
        let top = rect.bottom + 6;
        if (top + ph > window.innerHeight - 12) top = Math.max(12, rect.top - ph - 6);
        panel.style.left = `${Math.round(left)}px`;
        panel.style.top = `${Math.round(top)}px`;
    }

    function closePopover() {
        state.activePopover = null;
        document.getElementById("popover-panel").classList.remove("is-open");
    }

    // ---- Anchored Mark / Annotation Reply Popover ----
    function openMarkPopover(cfg) {
        closePopover();
        state.markPopover = cfg;
        state.markPopOpenedAt = performance.now();
        const pop = document.getElementById("mark-popover");
        const board = currentBoard();
        const ro = isReadOnly(board);

        if (cfg.kind === "agent") {
            const m = MARKS.flatById[cfg.markId];
            if (!m) return;
            const existing = board.draft.annotations.find(a => a.markId === m.markId);
            pop.innerHTML = `
                <div class="mark-pop-head">
                    <span class="mark-key-badge num" style="background:${m.color};margin:0">${esc(m.key)}</span>
                    <span class="mark-pop-title">${esc(m.label)}</span>
                    <button type="button" class="icon-btn icon-btn-sm" data-action="close-mark-pop" aria-label="关闭">${icon("x")}</button>
                </div>
                ${m.reason ? `<p class="mark-pop-reason">${esc(m.reason)}</p>` : ""}
                ${m.suggestion ? `<p class="mark-pop-sug">建议：${esc(m.suggestion)}</p>` : ""}
                ${!ro ? `
                    <textarea class="field-textarea" rows="2" id="mark-pop-input" placeholder="写一句给 Agent 的意见…">${esc(existing ? existing.note : "")}</textarea>
                    <div class="mark-pop-foot">
                        <div style="display:flex;gap:6px">
                            <button type="button" class="btn btn-sm btn-secondary" data-action="save-mark-pop" data-quick="不改">不改</button>
                            ${existing ? `<button type="button" class="btn btn-sm btn-danger-ghost" data-action="delete-mark-pop" data-ann-id="${existing.id}">删除</button>` : ""}
                        </div>
                        <button type="button" class="btn btn-sm btn-primary" data-action="save-mark-pop">保存回复</button>
                    </div>
                ` : `<div style="font-size:12px;color:var(--text-muted)">${esc(ro)}</div>`}
            `;
        } else if (cfg.kind === "new-box" || cfg.kind === "new-el") {
            pop.innerHTML = `
                <div class="mark-pop-head">
                    <span class="inline-tag accent">新建标注</span>
                    <span class="mark-pop-title" style="font-size:13px">${esc(cfg.excerpt)}</span>
                    <button type="button" class="icon-btn icon-btn-sm" data-action="close-mark-pop" aria-label="关闭">${icon("x")}</button>
                </div>
                <textarea class="field-textarea" rows="2" id="mark-pop-input" placeholder="写一句要改的地方（Enter 保存）"></textarea>
                <div class="mark-pop-foot">
                    <span style="font-size:12px;color:var(--text-muted)">Esc 取消</span>
                    <button type="button" class="btn btn-sm btn-primary" data-action="save-mark-pop">加入批签</button>
                </div>
            `;
        } else if (cfg.kind === "edit-ann") {
            const ann = board.draft.annotations.find(a => a.id === cfg.annId);
            if (!ann) return;
            pop.innerHTML = `
                <div class="mark-pop-head">
                    <span class="inline-tag accent">编辑标注</span>
                    <span class="mark-pop-title" style="font-size:13px">${esc(ann.excerpt)}</span>
                    <button type="button" class="icon-btn icon-btn-sm" data-action="close-mark-pop" aria-label="关闭">${icon("x")}</button>
                </div>
                <textarea class="field-textarea" rows="2" id="mark-pop-input">${esc(ann.note)}</textarea>
                <div class="mark-pop-foot">
                    <button type="button" class="btn btn-sm btn-danger-ghost" data-action="delete-mark-pop" data-ann-id="${ann.id}">删除</button>
                    <button type="button" class="btn btn-sm btn-primary" data-action="save-mark-pop">更新</button>
                </div>
            `;
        }

        pop.classList.add("is-open");
        const left = Math.min(window.innerWidth - 356, Math.max(12, cfg.anchorX ?? window.innerWidth / 2 - 170));
        const top = Math.min(window.innerHeight - 240, Math.max(52, cfg.anchorY ?? 140));
        pop.style.left = `${Math.round(left)}px`;
        pop.style.top = `${Math.round(top)}px`;

        const inp = document.getElementById("mark-pop-input");
        if (inp) {
            inp.focus();
            inp.addEventListener("keydown", (e) => {
                if (e.key === "Enter" && !e.shiftKey && !e.isComposing) {
                    e.preventDefault();
                    saveMarkPopover();
                }
            });
        }
    }

    function closeMarkPopover() {
        state.markPopover = null;
        document.getElementById("mark-popover").classList.remove("is-open");
    }

    function saveMarkPopover(quickText) {
        const cfg = state.markPopover;
        if (!cfg) return;
        const inp = document.getElementById("mark-pop-input");
        const text = (quickText !== undefined ? quickText : (inp ? inp.value : "")).trim();
        if (!text) return;

        const board = currentBoard();
        const anns = board.draft.annotations;

        if (cfg.kind === "agent") {
            const m = MARKS.flatById[cfg.markId];
            const existing = anns.find(a => a.markId === m.markId);
            if (existing) existing.note = text;
            else anns.push({
                id: `ann-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
                markId: m.markId,
                markKey: m.key,
                color: m.color,
                figureId: `${m.figureId}-left`,
                excerpt: m.label,
                box: m.box,
                note: text,
                missing: false,
            });
        } else if (cfg.kind === "new-box" || cfg.kind === "new-el") {
            anns.push({
                id: `ann-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`,
                markId: null,
                markKey: null,
                color: null,
                figureId: cfg.figureId || null,
                elementId: cfg.elementId || null,
                excerpt: cfg.excerpt,
                box: cfg.box || null,
                note: text,
                missing: false,
            });
        } else if (cfg.kind === "edit-ann") {
            const ann = anns.find(a => a.id === cfg.annId);
            if (ann) ann.note = text;
        }

        closeMarkPopover();
        renderAll();
    }

    // ---- Modal Dialog (Close Review / Session Replaced Compose) ----
    function openModal(html) {
        const scrim = document.getElementById("modal-scrim");
        document.getElementById("modal-box").innerHTML = html;
        scrim.classList.add("is-open");
        state.modal = true;
    }
    function closeModal() {
        document.getElementById("modal-scrim").classList.remove("is-open");
        state.modal = false;
    }

    function renderAnnotateBanner() {
        document.getElementById("annotate-banner").hidden = !state.annotateMode;
        if (!state.annotateMode) {
            document.getElementById("annotate-hover-outline").style.display = "none";
        }
    }

    // ---- Submission Flow (with Offline Failure Simulation & Clean Recovery) ----
    function runSubmit() {
        const board = currentBoard();
        const stats = boardStats(board);
        if (stats.requiredMissing.length > 0 || state.submitting) return;

        state.submitting = true;
        state.submitError = null;
        renderSheet();

        setTimeout(() => {
            state.submitting = false;
            if (state.simulateOffline) {
                state.submitError = "连接面板失败（模拟断线），草稿已保留，恢复后重试";
                state.simulateOffline = false; // Next click retries & succeeds cleanly!
                renderTopbar();
                renderSheet();
                return;
            }

            // Commit values & annotations into real board history
            const d = board.draft;
            const now = "刚刚";
            const summaryLines = [];
            const valMap = {};

            for (const qid of stats.chosenIds) {
                const q = board.questions.find(item => item.id === qid);
                if (!q) continue;
                const v = d.values[qid] ?? board.answers[qid]?.value;
                const cm = (d.comments[qid] || "").trim();
                const atts = d.attachments.filter(a => a.questionId === qid);
                if (v !== undefined) {
                    board.answers[qid] = { value: v, comment: cm, attachments: atts, version: board.latestVersion, submittedAt: now };
                    const lbl = optionLabel(q, v);
                    valMap[qid] = lbl;
                    summaryLines.push(`${q.label.replace(/^\d+\.\s*/, "")}：${lbl}`);
                } else if (cm) {
                    summaryLines.push(`${q.label.replace(/^\d+\.\s*/, "")}（说明）：${cm}`);
                }
            }
            for (const ann of d.annotations) {
                summaryLines.push(`${ann.markKey ? ann.markKey + "：" : "标注："}${ann.note}`);
            }

            const titleParts = [];
            if (stats.chosenIds.length > 0) titleParts.push(`答了 ${stats.chosenIds.length} 题`);
            if (stats.annCount > 0) titleParts.push(`${stats.annCount} 条标注`);
            if (titleParts.length === 0) titleParts.push(d.note.trim() ? "已交备注" : "已跳过并提交");
            const titleStr = titleParts.join(" · ");

            board.history.unshift({
                answerId: `ans-${Date.now()}`,
                version: board.latestVersion,
                submittedAt: now,
                by: "面板",
                summary: titleStr,
                note: d.note.trim(),
                values: valMap,
                annotations: d.annotations.map(a => ({ ...a })),
                attachments: d.attachments.map(a => ({ ...a, caption: a.questionId ? "单题附图" : "整份备注" })),
            });
            board.adoption = "waiting";

            // Clear draft cleanly
            board.draft = { values: {}, comments: {}, commentOpen: {}, editing: {}, note: "", attachments: [], annotations: [] };
            state.annotateMode = false;
            state.lastReceipt = { boardId: board.id, title: `已提交（${titleStr}）`, lines: summaryLines.length > 0 ? summaryLines : ["无具体变更项"] };

            renderAll();
        }, 420);
    }

    // ---- Navigation & Scrolling ----
    function openBoard(boardId, openHistory = false) {
        if (!state.boards[boardId]) return;
        state.boardId = boardId;
        state.view = "artifact";
        state.navCollapsed = true;
        state.navDrawerOpen = false;
        state.annotateMode = false;
        state.dockMinimized = false;
        state.submitError = null;
        closePopover();
        closeMarkPopover();

        const b = currentBoard();
        const stats = boardStats(b);
        if (openHistory) {
            state.sheetOpen = true;
            state.sheetTab = "history";
        } else if (stats.askOnlyPending.length > 0) {
            // Smart fallback: auto-reveal Review Sheet ONLY when ask-only questions exist!
            state.sheetOpen = true;
            state.sheetTab = "digest";
        } else {
            state.sheetOpen = false;
            state.sheetTab = "digest";
        }
        renderAll();
        document.getElementById("canvas-scroll").scrollTop = 0;
    }

    function jumpToQuestion(qid) {
        closePopover();
        if (window.innerWidth < 1024) state.sheetOpen = false;
        renderSheet();
        const el = document.getElementById(`q-${qid}`);
        if (!el) return;
        el.scrollIntoView({ behavior: "smooth", block: "center" });
        el.classList.remove("is-flashing");
        void el.offsetWidth;
        el.classList.add("is-flashing");
    }

    function revealAnnotation(annId) {
        const board = currentBoard();
        const ann = board.draft.annotations.find(a => a.id === annId) ||
            board.history.flatMap(h => h.annotations || []).find(a => a.id === annId);
        if (!ann || ann.missing) return;
        if (window.innerWidth < 1024) { state.sheetOpen = false; renderSheet(); }

        if (ann.figureId) {
            const figEl = document.querySelector(`[data-fig-stage="${ann.figureId}"]`) ||
                document.querySelector(`[data-fig-card="${ann.figureId}"]`);
            if (figEl) {
                figEl.scrollIntoView({ behavior: "smooth", block: "center" });
                const box = figEl.querySelector(`[data-user-box="${ann.id}"]`);
                if (box) { box.classList.remove("is-flashing"); void box.offsetWidth; box.classList.add("is-flashing"); }
                return;
            }
        }
        if (ann.elementId) {
            const el = document.getElementById(ann.elementId);
            if (el) { el.scrollIntoView({ behavior: "smooth", block: "center" }); return; }
        }
        showToast(`已定位到：${ann.excerpt}`);
    }

    // ---- Global Event Delegation ----
    document.addEventListener("click", (e) => {
        // Close popovers on outside click
        const popPanel = document.getElementById("popover-panel");
        if (state.activePopover && !e.target.closest("#popover-panel") && !e.target.closest("[data-action='open-popover']")) {
            closePopover();
        }
        const markPop = document.getElementById("mark-popover");
        if (state.markPopover && (performance.now() - state.markPopOpenedAt > 260) && !e.target.closest("#mark-popover") && !e.target.closest("[data-action='open-mark-pop']") && !e.target.closest("[data-action='edit-ann-pop']")) {
            closeMarkPopover();
        }

        // Scroll anchor links inside board
        const scrollLink = e.target.closest("[data-scroll-to]");
        if (scrollLink) {
            e.preventDefault();
            const target = document.getElementById(scrollLink.getAttribute("data-scroll-to"));
            if (target) target.scrollIntoView({ behavior: "smooth", block: "start" });
            return;
        }

        // Click on figure image (non-annotating -> open Lightbox)
        const figImg = e.target.closest("#canvas-scroll [data-fig-stage] img");
        if (figImg && !state.annotateMode) {
            const stage = figImg.closest("[data-fig-stage]");
            const idx = Number(stage.getAttribute("data-lb-idx") || 0);
            state.lightbox.open = true;
            state.lightbox.index = idx;
            state.lightbox.scale = 1;
            state.lightbox.panX = 0;
            state.lightbox.panY = 0;
            state.lightbox.annotate = false;
            state.lightbox.activeMarkIdx = 0;
            renderLightbox();
            return;
        }

        // Click on annotatable element while in annotate mode
        if (state.annotateMode && !e.target.closest(".topbar, .review-dock-host, .annotate-mode-banner, .mark-popover, .review-sheet")) {
            const figStage = e.target.closest("[data-fig-stage]");
            if (figStage) return; // Handled by pointerdown drag-box
            const annotatable = e.target.closest("[data-annotatable]");
            if (annotatable) {
                e.preventDefault();
                e.stopPropagation();
                const rect = annotatable.getBoundingClientRect();
                openMarkPopover({
                    kind: "new-el",
                    elementId: annotatable.id || null,
                    excerpt: annotatable.getAttribute("data-annotatable"),
                    anchorX: Math.min(window.innerWidth - 360, Math.max(12, rect.left + 16)),
                    anchorY: Math.min(window.innerHeight - 200, Math.max(56, rect.bottom + 6)),
                });
                return;
            }
        }

        const btn = e.target.closest("[data-action]");
        if (!btn) return;
        const action = btn.getAttribute("data-action");
        const board = currentBoard();

        switch (action) {
            case "go-home":
                state.view = "home";
                state.sheetOpen = false;
                state.annotateMode = false;
                state.navCollapsed = false;
                state.navDrawerOpen = false;
                closePopover();
                closeMarkPopover();
                renderAll();
                break;

            case "toggle-nav":
                if (window.innerWidth < 1024) state.navDrawerOpen = !state.navDrawerOpen;
                else state.navCollapsed = !state.navCollapsed;
                renderLeftRail();
                renderTopbar();
                break;

            case "toggle-theme":
                applyAppearance(state.appearance === "dark" ? "light" : "dark");
                renderTopbar();
                break;

            case "open-board":
                openBoard(btn.getAttribute("data-board"), false);
                break;

            case "open-board-history":
                openBoard(btn.getAttribute("data-board"), true);
                break;

            case "open-popover":
                openPopover(btn.getAttribute("data-pop"), btn);
                break;

            case "switch-version": {
                board.viewingVersion = Number(btn.getAttribute("data-ver"));
                state.annotateMode = false;
                closePopover();
                renderAll();
                break;
            }

            case "set-viewport":
                state.viewport = btn.getAttribute("data-vp");
                closePopover();
                renderTopbar();
                renderCanvas();
                break;

            case "toggle-fullscreen":
                state.fullscreen = !state.fullscreen;
                closePopover();
                renderTopbar();
                showToast(state.fullscreen ? "已进入专注全屏（Esc 退出）" : "已退出全屏");
                break;

            case "toggle-annotate":
                if (isReadOnly(board)) return;
                state.annotateMode = !state.annotateMode;
                renderAll();
                break;

            case "exit-annotate":
                state.annotateMode = false;
                renderAll();
                break;

            case "start-annotate-from-sheet":
                state.sheetOpen = false;
                state.annotateMode = true;
                renderAll();
                break;

            case "minimize-dock":
                state.dockMinimized = true;
                renderDock();
                break;

            case "restore-dock":
                state.dockMinimized = false;
                renderDock();
                break;

            case "open-sheet":
                closePopover();
                state.sheetOpen = true;
                if (btn.getAttribute("data-tab")) state.sheetTab = btn.getAttribute("data-tab");
                renderSheet();
                break;

            case "close-sheet":
                state.sheetOpen = false;
                renderSheet();
                break;

            case "set-sheet-tab":
                state.sheetTab = btn.getAttribute("data-tab");
                renderSheet();
                break;

            case "open-fallback-q":
                closePopover();
                state.sheetOpen = true;
                state.sheetTab = "all";
                renderSheet();
                break;

            case "pick-opt": {
                if (isReadOnly(board)) return;
                const qid = btn.getAttribute("data-qid");
                const val = btn.getAttribute("data-val");
                board.draft.values[qid] = val;
                if (val === "__other__") board.draft.commentOpen[qid] = true;
                state.lastReceipt = null;
                state.submitError = null;
                renderCanvas();
                renderDock();
                if (state.sheetOpen) renderSheet();
                break;
            }

            case "open-q-comment": {
                const qid = btn.getAttribute("data-qid");
                board.draft.commentOpen[qid] = true;
                renderCanvas();
                const ta = document.querySelector(`[data-q-comment="${qid}"]`);
                ta?.focus();
                break;
            }

            case "clear-q": {
                const qid = btn.getAttribute("data-qid");
                delete board.draft.values[qid];
                delete board.draft.comments[qid];
                delete board.draft.commentOpen[qid];
                board.draft.attachments = board.draft.attachments.filter(a => a.questionId !== qid);
                renderCanvas();
                renderDock();
                if (state.sheetOpen) renderSheet();
                break;
            }

            case "start-edit-q": {
                const qid = btn.getAttribute("data-qid");
                const ans = board.answers[qid];
                if (ans) {
                    board.draft.values[qid] = ans.value;
                    if (ans.comment) {
                        board.draft.comments[qid] = ans.comment;
                        board.draft.commentOpen[qid] = true;
                    }
                    board.draft.editing[qid] = true;
                }
                renderCanvas();
                renderDock();
                if (state.sheetOpen) renderSheet();
                break;
            }

            case "cancel-edit-q": {
                const qid = btn.getAttribute("data-qid");
                delete board.draft.values[qid];
                delete board.draft.comments[qid];
                delete board.draft.commentOpen[qid];
                delete board.draft.editing[qid];
                renderCanvas();
                renderDock();
                if (state.sheetOpen) renderSheet();
                break;
            }

            case "attach-sample": {
                if (isReadOnly(board)) return;
                const rawQid = btn.getAttribute("data-qid");
                const qid = rawQid === "" ? null : rawQid;
                const samples = [
                    { name: "参考截图-聊天页.webp", src: "img/chat.webp" },
                    { name: "参考截图-改稿对比.webp", src: "img/diff.webp" },
                    { name: "参考截图-主页.webp", src: "img/home.webp" },
                ];
                const pick = samples[board.draft.attachments.length % samples.length];
                board.draft.attachments.push({ id: `att-${Date.now()}-${Math.random().toString(16).slice(2, 5)}`, questionId: qid, name: pick.name, src: pick.src });
                renderCanvas();
                renderDock();
                if (state.sheetOpen) renderSheet();
                break;
            }

            case "remove-att": {
                const aid = btn.getAttribute("data-att-id");
                board.draft.attachments = board.draft.attachments.filter(a => a.id !== aid);
                renderCanvas();
                renderDock();
                if (state.sheetOpen) renderSheet();
                break;
            }

            case "jump-q":
                jumpToQuestion(btn.getAttribute("data-qid"));
                break;

            case "toggle-cat": {
                const cid = btn.getAttribute("data-cat");
                if (state.hiddenCats.has(cid)) state.hiddenCats.delete(cid);
                else state.hiddenCats.add(cid);
                renderCanvas();
                break;
            }

            case "open-mark-pop": {
                const mid = btn.getAttribute("data-mark-id");
                const rect = btn.getBoundingClientRect();
                openMarkPopover({ kind: "agent", markId: mid, anchorX: rect.left, anchorY: rect.bottom + 8 });
                break;
            }

            case "edit-ann-pop": {
                const aid = btn.getAttribute("data-ann-id");
                const rect = btn.getBoundingClientRect();
                openMarkPopover({ kind: "edit-ann", annId: aid, anchorX: rect.left, anchorY: rect.bottom + 8 });
                break;
            }

            case "close-mark-pop":
                closeMarkPopover();
                break;

            case "save-mark-pop":
                saveMarkPopover(btn.getAttribute("data-quick") || undefined);
                break;

            case "delete-mark-pop": {
                const aid = btn.getAttribute("data-ann-id");
                board.draft.annotations = board.draft.annotations.filter(a => a.id !== aid);
                closeMarkPopover();
                renderAll();
                break;
            }

            case "reveal-ann":
                revealAnnotation(btn.getAttribute("data-ann-id"));
                break;

            case "start-edit-ann": {
                const aid = btn.getAttribute("data-ann-id");
                const ann = board.draft.annotations.find(a => a.id === aid);
                if (!ann) return;
                state.editingAnnId = aid;
                state.editingAnnText = ann.note;
                renderSheet();
                document.getElementById("inline-ann-edit")?.focus();
                break;
            }

            case "cancel-edit-ann":
                state.editingAnnId = null;
                renderSheet();
                break;

            case "save-edit-ann": {
                const aid = btn.getAttribute("data-ann-id");
                const val = (document.getElementById("inline-ann-edit")?.value || "").trim();
                if (!val) return;
                const ann = board.draft.annotations.find(a => a.id === aid);
                if (ann) ann.note = val;
                state.editingAnnId = null;
                renderAll();
                break;
            }

            case "remove-ann": {
                const aid = btn.getAttribute("data-ann-id");
                board.draft.annotations = board.draft.annotations.filter(a => a.id !== aid);
                renderAll();
                break;
            }

            case "toggle-skipped":
                state.showSkippedQuestions = !state.showSkippedQuestions;
                renderSheet();
                break;

            case "submit-answer":
                runSubmit();
                break;

            case "toggle-offline-sim":
                state.simulateOffline = !state.simulateOffline;
                closePopover();
                renderTopbar();
                if (state.sheetOpen) renderSheet();
                showToast(state.simulateOffline ? "已开启：下次点提交将模拟断线失败" : "已关闭断线模拟", state.simulateOffline ? "warn" : "neutral");
                break;

            case "manual-notify": {
                const targetBoard = state.boards[btn.getAttribute("data-board")] || board;
                targetBoard.notifyState = "delivered";
                showToast(`已提醒会话 ${targetBoard.asker.pane} 读取答复`, "success");
                renderAll();
                break;
            }

            case "skip-notify": {
                const targetBoard = state.boards[btn.getAttribute("data-board")] || board;
                targetBoard.notifyState = "skipped";
                renderAll();
                break;
            }

            case "simulate-adopt": {
                const targetBoard = state.boards[btn.getAttribute("data-board")] || board;
                targetBoard.adoption = "adopted";
                targetBoard.adoptedAt = "刚刚";
                targetBoard.adoptedSummary = "会话已读答复并写入任务记录";
                showToast("Agent 已采纳本次答复", "success");
                renderAll();
                break;
            }

            case "open-replaced-modal": {
                const tb = state.boards[btn.getAttribute("data-board")] || board;
                const rep = tb.asker.replacedBy;
                openModal(`
                    <h3>发送给当前会话</h3>
                    <p>原提问会话 <strong>${esc(tb.asker.short)}</strong> 已结束，窗格 ${esc(tb.asker.pane)} 上现在是 <strong>${esc(rep.name)}（${esc(rep.short)}）</strong>。确认以你的名义发一条普通消息提醒它吗？</p>
                    <textarea class="field-textarea" rows="3" id="replaced-msg-text">我在面板上答复了 ${esc(tb.workId)}/${esc(tb.taskId)} 的评审，请读一下最新答复并记进任务记录。</textarea>
                    <div class="modal-actions">
                        <button type="button" class="btn btn-ghost" data-action="close-modal">暂不通知</button>
                        <button type="button" class="btn btn-primary" data-action="confirm-replaced-send" data-board="${tb.id}">发送消息</button>
                    </div>
                `);
                break;
            }

            case "confirm-replaced-send": {
                const tb = state.boards[btn.getAttribute("data-board")] || board;
                tb.notifyState = "delivered";
                closeModal();
                showToast(`已发送给新会话 ${tb.asker.replacedBy.short}`, "success");
                renderAll();
                break;
            }

            case "ask-close-review": {
                closePopover();
                const pend = boardStats(board).pendingQs.length;
                openModal(`
                    <h3>关闭这份评审？</h3>
                    <p>${pend > 0 ? `没答的 ${pend} 道题会撤回，不再进待审首页；` : ""}已答的记录会保留，未提交草稿将清空。会话重新发布时会自动再次打开。</p>
                    <div class="modal-actions">
                        <button type="button" class="btn btn-ghost" data-action="close-modal">取消</button>
                        <button type="button" class="btn btn-primary" style="background:var(--status-danger)" data-action="confirm-close-review">关闭评审</button>
                    </div>
                `);
                break;
            }

            case "confirm-close-review":
                board.state = "closed";
                board.draft = { values: {}, comments: {}, commentOpen: {}, editing: {}, note: "", attachments: [], annotations: [] };
                closeModal();
                renderAll();
                showToast("已关闭评审");
                break;

            case "close-modal":
                closeModal();
                break;

            case "reset-demo":
                closePopover();
                state.boards = createInitialBoards();
                state.lastReceipt = null;
                state.submitError = null;
                state.simulateOffline = false;
                state.sheetOpen = false;
                state.annotateMode = false;
                renderAll();
                showToast("已恢复初始演示数据");
                break;

            case "toggle-rest-works":
                state.showRestWorks = !state.showRestWorks;
                renderHome();
                break;

            case "toggle-conflict-demo":
                state.showConflictDetail = !state.showConflictDetail;
                renderHome();
                break;

            // Lightbox Actions
            case "open-lightbox":
                state.lightbox.open = true;
                state.lightbox.index = Number(btn.getAttribute("data-lb-idx") || 0);
                state.lightbox.scale = 1;
                state.lightbox.panX = 0;
                state.lightbox.panY = 0;
                state.lightbox.annotate = false;
                state.lightbox.activeMarkIdx = 0;
                renderLightbox();
                break;

            case "lb-close":
                state.lightbox.open = false;
                state.lightbox.annotate = false;
                closeMarkPopover();
                renderLightbox();
                break;

            case "lb-mode":
                state.lightbox.mode = btn.getAttribute("data-mode");
                state.lightbox.scale = 1;
                state.lightbox.panX = 0;
                state.lightbox.panY = 0;
                renderLightbox();
                break;

            case "lb-zoom": {
                const dir = Number(btn.getAttribute("data-dir"));
                const next = Math.min(5, Math.max(1, Math.round((state.lightbox.scale * (dir > 0 ? 1.25 : 0.8)) * 100) / 100));
                if (next === 1) { state.lightbox.panX = 0; state.lightbox.panY = 0; }
                state.lightbox.scale = next;
                renderLightbox();
                break;
            }

            case "lb-zoom-reset":
                state.lightbox.scale = 1;
                state.lightbox.panX = 0;
                state.lightbox.panY = 0;
                renderLightbox();
                break;

            case "lb-step": {
                const delta = Number(btn.getAttribute("data-delta"));
                state.lightbox.index = (state.lightbox.index + delta + GAP_GALLERY.length) % GAP_GALLERY.length;
                state.lightbox.scale = 1;
                state.lightbox.panX = 0;
                state.lightbox.panY = 0;
                state.lightbox.activeMarkIdx = 0;
                renderLightbox();
                break;
            }

            case "lb-toggle-annotate":
                state.lightbox.annotate = !state.lightbox.annotate;
                renderLightbox();
                break;

            case "lb-toggle-marks":
                state.lightbox.hideMarks = !state.lightbox.hideMarks;
                renderLightbox();
                break;

            case "lb-mark-step": {
                const delta = Number(btn.getAttribute("data-delta"));
                const item = GAP_GALLERY[state.lightbox.index];
                const marks = item?.marksKey ? (MARKS.byKey[item.marksKey] || []).filter(m => !state.hiddenCats.has(m.categoryId)) : [];
                if (marks.length === 0) return;
                state.lightbox.activeMarkIdx = (state.lightbox.activeMarkIdx + delta + marks.length) % marks.length;
                renderLightbox();
                break;
            }
        }
    });

    // Scrim clicks
    document.getElementById("sheet-scrim").addEventListener("click", () => {
        state.sheetOpen = false;
        renderSheet();
    });
    document.getElementById("nav-scrim").addEventListener("click", () => {
        state.navDrawerOpen = false;
        renderLeftRail();
    });

    // Live textarea sync (comments & board note)
    document.addEventListener("input", (e) => {
        const board = currentBoard();
        const qid = e.target.getAttribute("data-q-comment");
        if (qid) {
            board.draft.comments[qid] = e.target.value;
            renderDock();
            return;
        }
        if (e.target.hasAttribute("data-board-note")) {
            board.draft.note = e.target.value;
            renderDock();
        }
    });

    // Hover linkage between image mark pills and mark legend list items
    document.addEventListener("pointerover", (e) => {
        const h = e.target.closest("[data-hover-mark]");
        const id = h ? h.getAttribute("data-hover-mark") : null;
        if (id !== state.hoveredMarkId) {
            state.hoveredMarkId = id;
            for (const el of document.querySelectorAll("[data-hover-mark]")) {
                el.classList.toggle("is-hovered", id !== null && el.getAttribute("data-hover-mark") === id);
            }
        }
    });

    // Annotate Mode: drag-to-box on figures & hover outline on text blocks
    const canvasScroll = document.getElementById("canvas-scroll");
    const hoverBox = document.getElementById("annotate-hover-outline");
    canvasScroll.addEventListener("pointermove", (e) => {
        if (!state.annotateMode) return;
        const el = e.target.closest("[data-annotatable]");
        if (!el || e.target.closest("[data-fig-stage]")) {
            hoverBox.style.display = "none";
            return;
        }
        const r = el.getBoundingClientRect();
        hoverBox.style.display = "block";
        hoverBox.style.left = `${r.left - 4}px`;
        hoverBox.style.top = `${r.top - 4}px`;
        hoverBox.style.width = `${r.width + 8}px`;
        hoverBox.style.height = `${r.height + 8}px`;
    });
    canvasScroll.addEventListener("pointerdown", (e) => {
        if (!state.annotateMode || e.button !== 0) return;
        const figStage = e.target.closest("[data-fig-stage]");
        if (!figStage || e.target.closest("button")) return;
        e.preventDefault();
        startBoxDrawing(e, figStage, figStage.getAttribute("data-fig-stage"), figStage.getAttribute("data-fig-title"));
    });

    // Keyboard Shortcuts (Layered Esc, A for Annotate, Lightbox navigation)
    window.addEventListener("keydown", (e) => {
        const inText = e.target.tagName === "TEXTAREA" || e.target.tagName === "INPUT";
        if (e.key === "Escape") {
            if (state.modal) { closeModal(); return; }
            if (state.markPopover) { closeMarkPopover(); return; }
            if (state.activePopover) { closePopover(); return; }
            if (state.lightbox.open) {
                if (state.lightbox.annotate) { state.lightbox.annotate = false; renderLightbox(); return; }
                state.lightbox.open = false;
                renderLightbox();
                return;
            }
            if (state.annotateMode) { state.annotateMode = false; renderAll(); return; }
            if (state.sheetOpen) { state.sheetOpen = false; renderSheet(); return; }
            if (state.fullscreen) { state.fullscreen = false; renderTopbar(); return; }
            return;
        }
        if (inText) return;

        if (state.lightbox.open) {
            if (e.key === "ArrowLeft") { e.preventDefault(); state.lightbox.index = (state.lightbox.index - 1 + GAP_GALLERY.length) % GAP_GALLERY.length; state.lightbox.scale = 1; state.lightbox.panX = 0; state.lightbox.panY = 0; renderLightbox(); }
            if (e.key === "ArrowRight") { e.preventDefault(); state.lightbox.index = (state.lightbox.index + 1) % GAP_GALLERY.length; state.lightbox.scale = 1; state.lightbox.panX = 0; state.lightbox.panY = 0; renderLightbox(); }
            if (e.key === "+" || e.key === "=") { e.preventDefault(); state.lightbox.scale = Math.min(5, Math.round(state.lightbox.scale * 1.25 * 100) / 100); renderLightbox(); }
            if (e.key === "-") { e.preventDefault(); state.lightbox.scale = Math.max(1, Math.round(state.lightbox.scale * 0.8 * 100) / 100); if (state.lightbox.scale === 1) { state.lightbox.panX = 0; state.lightbox.panY = 0; } renderLightbox(); }
            if (e.key === "0") { e.preventDefault(); state.lightbox.scale = 1; state.lightbox.panX = 0; state.lightbox.panY = 0; renderLightbox(); }
            if (e.key === "a" || e.key === "A") { e.preventDefault(); state.lightbox.annotate = !state.lightbox.annotate; renderLightbox(); }
            return;
        }

        if (state.view === "artifact" && (e.key === "a" || e.key === "A")) {
            if (!isReadOnly(currentBoard())) {
                e.preventDefault();
                state.annotateMode = !state.annotateMode;
                renderAll();
            }
        }
        if (state.view === "home" && (e.key === "/" || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k"))) {
            e.preventDefault();
            document.getElementById("home-search-input")?.focus();
        }
    });

    // Resize Observer to keep figure mark overlays crisp across viewport changes
    let resizeTimer = null;
    window.addEventListener("resize", () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
            renderLeftRail();
            renderTopbar();
            if (state.view === "artifact") layoutAllFigureOverlays();
            if (state.lightbox.open) renderLightbox();
        }, 120);
    });

    // Boot
    hydrateIcons();
    renderAll();
    requestAnimationFrame(() => document.body.classList.add("is-ready"));
})();
