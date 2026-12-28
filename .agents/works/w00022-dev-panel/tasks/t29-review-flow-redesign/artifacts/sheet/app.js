(() => {
    "use strict";

    const QUESTION_ID = "sheet-look";
    const VARIANTS = ["dock-grow", "paper-ledger", "glass-compact"];

    // ---- Crisp Inline Icons (Lucide strokes) ----
    const ICON_PATHS = {
        "sun": '<circle cx="12" cy="12" r="4"/><path d="M12 2v2"/><path d="M12 20v2"/><path d="m4.93 4.93 1.41 1.41"/><path d="m17.66 17.66 1.41 1.41"/><path d="M2 12h2"/><path d="M20 12h2"/><path d="m6.34 17.66-1.41 1.41"/><path d="m19.07 4.93-1.41 1.41"/>',
        "moon": '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/>',
        "x": '<path d="M18 6 6 18"/><path d="m6 6 12 12"/>',
        "chevron-down": '<path d="m6 9 6 6 6-6"/>',
        "chevron-up": '<path d="m18 15-6-6-6 6"/>',
        "chevron-right": '<path d="m9 18 6-6-6-6"/>',
        "arrow-left": '<path d="m12 19-7-7 7-7"/><path d="M19 12H5"/>',
        "arrow-up-left": '<path d="M7 17V7h10"/><path d="M17 17 7 7"/>',
        "pencil": '<path d="M21.174 6.812a1 1 0 0 0-3.986-3.987L3.842 16.174a2 2 0 0 0-.5.83l-1.321 4.352a.5.5 0 0 0 .623.622l4.353-1.32a2 2 0 0 0 .83-.497z"/>',
        "trash": '<path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/>',
        "image": '<rect width="18" height="18" x="3" y="3" rx="2" ry="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.086-3.086a2 2 0 0 0-2.828 0L6 21"/>',
        "history": '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/><path d="M12 7v5l4 2"/>',
        "plus": '<path d="M5 12h14"/><path d="M12 5v14"/>',
        "check-circle": '<circle cx="12" cy="12" r="10"/><path d="m9 12 2 2 4-4"/>',
        "highlighter": '<path d="m9 11-6 6v3h9l3-3"/><path d="m22 12-4.6 4.6a2 2 0 0 1-2.8 0l-5.2-5.2a2 2 0 0 1 0-2.8L14 4"/>',
    };
    function icon(name) {
        return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name] || ""}</svg>`;
    }
    function esc(str) {
        return String(str ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    }

    // ---- Real Review Question & Annotation Catalog (Same Content Across All 3 Cards) ----
    const ALL_QUESTIONS = [
        { id: "tray", num: 1, short: "托盘看一件", scrollY: 0, ringTop: 108, options: ["拿掉，只留一行", "留着，能就地看"] },
        { id: "talk", num: 2, short: "审批时发话", scrollY: -40, ringTop: 140, options: ["不算，先排队", "维持现在，算拒绝"] },
        { id: "delegate", num: 3, short: "立为交办入口", scrollY: -80, ringTop: 175, options: ["按钮和卡都去掉", "留按钮，去掉卡", "都留，照稿子"] },
        { id: "narrow", num: 4, short: "右栏窄幅", scrollY: -120, ringTop: 145, options: ["同一套画面自己收窄", "先只做整页"] },
        { id: "name", num: 5, short: "名字位置", scrollY: -160, ringTop: 120, options: ["写在面板头", "写在工作台顶栏"] },
        { id: "why", num: 6, short: "外观 5 处", scrollY: 0, ringTop: 120, options: ["这 5 处都照做", "有几处要改"] },
        { id: "chat", num: 7, short: "聊天 4 处", scrollY: -360, ringTop: 118, options: ["这 4 处都行", "有几处要改"] },
        { id: "start", num: 8, short: "第 1 批开工", scrollY: -460, ringTop: 136, options: ["开工", "先改清单"] },
    ];

    const BASE_HISTORY = [
        {
            id: "h-1",
            at: "昨天 19:20",
            version: "v1",
            summary: "2 题 · 1 条标注",
            lines: [
                "范围：只做聊天与交办主链",
                "导航：左栏默认收起，留出画布",
            ],
            note: "整体层次舒服，先按这版往下细化。",
            attachments: [{ name: "聊天参考.webp", src: "img/attach-sample.webp" }],
        },
    ];

    function buildPresetData(preset) {
        const qById = Object.fromEntries(ALL_QUESTIONS.map(q => [q.id, q]));
        const makeAns = (id, answer, comment = "") => ({
            id,
            num: qById[id].num,
            short: qById[id].short,
            scrollY: qById[id].scrollY,
            ringTop: qById[id].ringTop,
            answer,
            comment,
        });
        const makeMissed = (id) => ({
            id,
            num: qById[id].num,
            short: qById[id].short,
            scrollY: qById[id].scrollY,
            ringTop: qById[id].ringTop,
            recommended: qById[id].options[0],
        });

        const ann1 = {
            id: "a1",
            tag: "红2",
            color: "#c2203f",
            target: "审批的叫法不对",
            note: "外观照定稿，文案用应用的",
            scrollY: -390,
            ringTop: 160,
        };
        const ann2 = {
            id: "a2",
            tag: "绿4",
            color: "#0b7a53",
            target: "只留名字和时间",
            note: "名字旁留一个很淡的模型缩写，悬停看详情",
            scrollY: -65,
            ringTop: 185,
        };
        const ann3 = {
            id: "a3",
            tag: "画框",
            color: "",
            target: "输入框底部工具行",
            note: "这一排图标之间再松开 2px，现在挨得偏紧",
            scrollY: -220,
            ringTop: 150,
        };

        const offpageQ = {
            id: "off-shortcut",
            label: "全局搜索和浏览器地址栏撞车时怎么让位",
            required: true,
            value: null,
            options: [
                { value: "ctrl-k", label: "只留 Ctrl+K 和斜杠 /" },
                { value: "takeover", label: "画布聚焦时接管 Ctrl+L" },
            ],
        };

        switch (preset) {
            case "light3":
                return {
                    totalCount: 3,
                    answers: [
                        makeAns("tray", "拿掉，只留一行"),
                        makeAns("delegate", "按钮和卡都去掉"),
                        makeAns("why", "这 5 处都照做"),
                    ],
                    missed: [],
                    annotations: [],
                    offpage: null,
                };
            case "dense8":
                return {
                    totalCount: 8,
                    answers: [
                        makeAns("tray", "拿掉，只留一行", "收成一行最干净，不和主页重复"),
                        makeAns("talk", "不算，先排队"),
                        makeAns("delegate", "按钮和卡都去掉"),
                        makeAns("narrow", "同一套画面自己收窄"),
                        makeAns("name", "写在面板头"),
                        makeAns("why", "这 5 处都照做"),
                        makeAns("chat", "这 4 处都行"),
                        makeAns("start", "开工"),
                    ],
                    missed: [],
                    annotations: [ann1, ann2, ann3],
                    offpage: null,
                };
            case "missed2":
                return {
                    totalCount: 6,
                    answers: [
                        makeAns("tray", "拿掉，只留一行"),
                        makeAns("delegate", "按钮和卡都去掉"),
                        makeAns("why", "这 5 处都照做"),
                        makeAns("chat", "这 4 处都行"),
                    ],
                    missed: [makeMissed("talk"), makeMissed("narrow")],
                    annotations: [ann1],
                    offpage: null,
                };
            case "offpage":
                return {
                    totalCount: 4,
                    answers: [
                        makeAns("tray", "拿掉，只留一行"),
                        makeAns("delegate", "按钮和卡都去掉"),
                        makeAns("why", "这 5 处都照做"),
                    ],
                    missed: [],
                    annotations: [ann1],
                    offpage: offpageQ,
                };
            case "long":
                return {
                    totalCount: 3,
                    answers: [
                        makeAns(
                            "tray",
                            "保留托盘一行摘要，点开跳交办详情，不再就地展开第二套详情卡",
                            "和主页重复时读者容易迷路，收成一行之后输入框上面也能省出高度"
                        ),
                        makeAns(
                            "narrow",
                            "右栏与浮动窗共用同一套画面自己收窄，改稿对比改成行内标记并对照旁边编辑器"
                        ),
                        makeAns("name", "写在白纸第一行面板头，工作台顶栏只留一个状态点"),
                    ],
                    missed: [],
                    annotations: [
                        {
                            ...ann2,
                            note: "名字旁只留一个很淡的模型缩写，悬停时再看完整模型名和耗时，不要常驻铺成一长条",
                        },
                    ],
                    offpage: null,
                };
            case "default":
            default:
                return {
                    totalCount: 6,
                    answers: [
                        makeAns("tray", "拿掉，只留一行", "收成一行最干净，不和主页重复"),
                        makeAns("delegate", "按钮和卡都去掉"),
                        makeAns("narrow", "同一套画面自己收窄，改稿对比变行内并对照编辑器"),
                        makeAns("why", "这 5 处都照做"),
                    ],
                    missed: [makeMissed("talk"), makeMissed("name")],
                    annotations: [ann1, ann2],
                    offpage: null,
                };
        }
    }

    // ---- State Per Column (Identical Initial Content, Independently Interactive) ----
    function createColumnState(preset) {
        const data = buildPresetData(preset);
        return {
            open: true,
            view: "check", // "check" | "history" | "submitted"
            missedOpen: false,
            noteOpen: false,
            noteText: "",
            attachments: [],
            editingAnnId: null,
            editingAnnDraft: "",
            totalCount: data.totalCount,
            answers: data.answers.map(a => ({ ...a })),
            missed: data.missed.map(m => ({ ...m })),
            annotations: data.annotations.map(a => ({ ...a })),
            offpage: data.offpage ? { ...data.offpage, options: data.offpage.options.map(o => ({ ...o })) } : null,
            history: BASE_HISTORY.map(h => ({ ...h, lines: [...h.lines], attachments: h.attachments.map(a => ({ ...a })) })),
            receipt: null,
            notifyState: "idle", // "idle" | "sent" | "adopted"
        };
    }

    const params = new URLSearchParams(window.location.search || "");
    const initialPreset = ["default", "light3", "dense8", "missed2", "offpage", "long"].includes(params.get("preset") || "")
        ? params.get("preset")
        : "default";

    const appState = {
        appearance: params.get("theme") === "dark" ? "dark" : "light",
        preset: initialPreset,
        selectedOption: null,
        questionComment: "",
        cols: {
            "dock-grow": createColumnState(initialPreset),
            "paper-ledger": createColumnState(initialPreset),
            "glass-compact": createColumnState(initialPreset),
        },
        jumpTimers: {},
    };

    // ---- Theme & nbdev SDK Bridge ----
    function applyTheme(theme) {
        const next = theme === "dark" ? "dark" : "light";
        document.documentElement.classList.add("no-theme-transition");
        appState.appearance = next;
        document.documentElement.setAttribute("data-nb-appearance", next);
        void document.documentElement.offsetHeight;
        document.documentElement.classList.remove("no-theme-transition");
        const btn = document.getElementById("btn-toggle-theme");
        if (btn) {
            btn.innerHTML = icon(appState.appearance === "dark" ? "sun" : "moon");
            btn.title = appState.appearance === "dark" ? "切到亮色" : "切到暗色";
        }
    }

    function syncOptionUI() {
        for (const col of document.querySelectorAll(".variant-col")) {
            const val = col.getAttribute("data-col");
            const active = appState.selectedOption === val;
            col.classList.toggle("is-selected", active);
            const head = col.querySelector(".opt-head");
            if (head) head.setAttribute("aria-checked", String(active));
        }
        const inp = document.getElementById("q-comment-input");
        if (inp && document.activeElement !== inp) inp.value = appState.questionComment;
        if (appState.questionComment.trim()) {
            document.getElementById("comment-bar")?.classList.add("is-open");
            document.getElementById("btn-toggle-comment")?.classList.add("is-active");
        }
    }

    function pickVariantOption(val) {
        appState.selectedOption = val;
        if (window.nbdev?.draft?.set) window.nbdev.draft.set(QUESTION_ID, val);
        syncOptionUI();
    }

    function resetAllToPreset(preset) {
        appState.preset = preset;
        for (const btn of document.querySelectorAll(".preset-btn")) {
            btn.classList.toggle("is-active", btn.getAttribute("data-preset") === preset);
        }
        for (const v of VARIANTS) {
            appState.cols[v] = createColumnState(preset);
            resetStageScroll(v);
            renderVariant(v);
        }
    }

    // ---- Helpers for Counts & Status ----
    function colSummary(cs) {
        const offAnswered = cs.offpage && cs.offpage.value ? 1 : 0;
        const offMissing = cs.offpage && cs.offpage.required && !cs.offpage.value ? 1 : 0;
        const ansCount = cs.answers.length + offAnswered;
        const annCount = cs.annotations.length;
        const hasNote = cs.noteText.trim().length > 0 || cs.attachments.length > 0;
        const totalChanges = ansCount + annCount + (hasNote ? 1 : 0);
        const canSubmit = offMissing === 0 && (totalChanges > 0 || cs.missed.length > 0);
        const parts = [];
        if (ansCount > 0) parts.push(`${ansCount} 题`);
        if (annCount > 0) parts.push(`${annCount} 条标注`);
        if (cs.attachments.length > 0) parts.push(`${cs.attachments.length} 张图`);
        else if (cs.noteText.trim().length > 0) parts.push("含备注");
        const countText = parts.length > 0
            ? parts.join("，")
            : cs.missed.length > 0
                ? "全部选答，可直接提交"
                : "暂无待交内容";
        const text = offMissing > 0 ? "先答页外必答题" : countText;
        return { ansCount, annCount, offMissing, hasNote, totalChanges, canSubmit, text, countText };
    }

    // ---- Jump Back Simulation on That Column's Real Canvas Backdrop ----
    function resetStageScroll(v) {
        const bg = document.querySelector(`[data-stage-bg="${v}"]`);
        const ring = document.querySelector(`[data-jump-ring="${v}"]`);
        const pill = document.querySelector(`[data-jump-pill="${v}"]`);
        if (bg) bg.style.transform = "translateY(0px)";
        ring?.classList.remove("is-flash");
        pill?.classList.remove("is-show");
    }

    function triggerJump(v, label, scrollY, ringTop) {
        const bg = document.querySelector(`[data-stage-bg="${v}"]`);
        const ring = document.querySelector(`[data-jump-ring="${v}"]`);
        const pill = document.querySelector(`[data-jump-pill="${v}"]`);
        if (bg) bg.style.transform = `translateY(${scrollY}px)`;
        if (ring) {
            ring.style.top = `${ringTop}px`;
            ring.classList.remove("is-flash");
            void ring.offsetWidth;
            ring.classList.add("is-flash");
        }
        if (pill) {
            pill.innerHTML = `<span class="dot"></span><span>已跳回：${esc(label)}</span>`;
            pill.classList.add("is-show");
        }
        clearTimeout(appState.jumpTimers[v]);
        appState.jumpTimers[v] = setTimeout(() => {
            ring?.classList.remove("is-flash");
            pill?.classList.remove("is-show");
        }, 1900);
    }

    // ---- Shared Sub-Renderers (History / Receipt / Offpage / Note Attachments) ----
    function renderOffpageOptions(v, off) {
        return `
            <div class="sc-offpage-opts" role="radiogroup" aria-label="${esc(off.label)}">
                ${off.options.map(opt => {
                    const picked = off.value === opt.value;
                    return `
                        <button type="button" class="sc-offpage-opt ${picked ? "is-picked" : ""}" data-v="${v}" data-act="pick-offpage" data-opt="${esc(opt.value)}">
                            <span class="sc-radio-dot" aria-hidden="true"></span>
                            <span>${esc(opt.label)}</span>
                        </button>
                    `;
                }).join("")}
            </div>
        `;
    }

    function renderAttachStrip(v, atts, removable) {
        if (atts.length === 0) return "";
        return `
            <div class="sc-attach-row">
                ${atts.map((a, idx) => `
                    <div class="sc-thumb">
                        <img src="${esc(a.src)}" alt="${esc(a.name)}">
                        ${removable ? `<button type="button" class="sc-thumb-rm" data-v="${v}" data-act="rm-attach" data-idx="${idx}" aria-label="移除图片">×</button>` : ""}
                    </div>
                `).join("")}
            </div>
        `;
    }

    function renderHistoryBody(v, cs) {
        if (cs.history.length === 0) return `<div class="sc-empty-line">还没有交过答复</div>`;
        return cs.history.map(h => `
            <div class="sc-hist-item">
                <div class="sc-hist-meta">
                    <span class="num">${esc(h.at)} · ${esc(h.version)}</span>
                    <span class="num">${esc(h.summary)}</span>
                </div>
                <div class="sc-hist-lines">
                    ${h.lines.map(l => `<div>${esc(l)}</div>`).join("")}
                </div>
                ${h.note ? `<div class="sc-hist-note">${esc(h.note)}</div>` : ""}
                ${renderAttachStrip(v, h.attachments || [], false)}
            </div>
        `).join("");
    }

    function renderSubmittedBody(v, cs) {
        const rec = cs.receipt;
        const statusLabel = cs.notifyState === "adopted"
            ? "Agent 已采纳"
            : cs.notifyState === "sent"
                ? "已提醒会话，等待采纳"
                : "已写入记录，可按需提醒会话";
        const dotClass = cs.notifyState === "adopted" ? "is-ok" : "is-warn";
        return `
            <div class="sc-receipt">
                <div class="sc-receipt-head">${icon("check-circle")}<span>已提交 · ${esc(rec.summary)}</span></div>
                <div class="sc-receipt-lines">
                    ${rec.lines.slice(0, 5).map(l => `<div>${esc(l)}</div>`).join("")}
                    ${rec.lines.length > 5 ? `<div style="color:var(--text-muted)">另含 ${rec.lines.length - 5} 项，已存入记录</div>` : ""}
                </div>
                <div class="sc-receipt-notify">
                    <div class="sc-receipt-notify-row">
                        <span style="display:inline-flex;align-items:center;gap:6px"><span class="sc-dot ${dotClass}"></span><span>${esc(statusLabel)}</span></span>
                    </div>
                    <div class="sc-receipt-actions">
                        ${cs.notifyState === "idle" ? `<button type="button" class="sc-secondary-btn" data-v="${v}" data-act="notify">通知会话</button>` : ""}
                        ${cs.notifyState !== "adopted" ? `<button type="button" class="sc-text-btn" data-v="${v}" data-act="adopt">模拟已采纳</button>` : ""}
                        <button type="button" class="sc-text-btn" data-v="${v}" data-act="reopen-draft">继续审阅</button>
                    </div>
                </div>
            </div>
        `;
    }

    function renderAnnInlineEditor(v, cs, ann) {
        return `
            <div class="sc-ann-editor">
                <textarea class="sc-textarea" rows="2" data-v="${v}" data-ann-input="${ann.id}">${esc(cs.editingAnnDraft)}</textarea>
                <div class="sc-ann-editor-foot">
                    <button type="button" class="sc-text-btn" data-v="${v}" data-act="cancel-edit-ann">取消</button>
                    <button type="button" class="sc-submit-btn" style="height:24px;padding:0 10px;font-size:12px" data-v="${v}" data-act="save-edit-ann" data-id="${ann.id}">保存</button>
                </div>
            </div>
        `;
    }

    // ========================================================================
    // Variant A: 底条展开 (dock-grow)
    // ========================================================================
    function renderMorph(v, cs) {
        const s = colSummary(cs);
        const collapsedClass = cs.open ? "" : "is-collapsed";

        let headLeft = "";
        let headRight = "";
        let bodyHtml = "";

        if (cs.view === "history") {
            headLeft = `<button type="button" class="sc-text-btn" style="margin-left:-7px" data-v="${v}" data-act="set-view" data-view="check">${icon("arrow-left")}<span>返回核对</span></button>`;
            headRight = `<button type="button" class="sc-icon-btn" data-v="${v}" data-act="close" aria-label="收起" title="收起到底条">${icon("chevron-down")}</button>`;
            bodyHtml = renderHistoryBody(v, cs);
        } else if (cs.view === "submitted") {
            headLeft = `<span class="morph-head-summary">提交完成</span>`;
            headRight = `
                <button type="button" class="sc-text-btn" data-v="${v}" data-act="set-view" data-view="history">记录 <span class="num">${cs.history.length}</span></button>
                <button type="button" class="sc-icon-btn" data-v="${v}" data-act="close" aria-label="收起" title="收起到底条">${icon("chevron-down")}</button>
            `;
            bodyHtml = renderSubmittedBody(v, cs);
        } else {
            headLeft = `<span class="morph-head-summary num">${esc(s.countText)}</span>`;
            headRight = `
                <button type="button" class="sc-text-btn" data-v="${v}" data-act="set-view" data-view="history">记录${cs.history.length ? ` <span class="num">${cs.history.length}</span>` : ""}</button>
                <button type="button" class="sc-icon-btn" data-v="${v}" data-act="close" aria-label="收起" title="收起到底条">${icon("chevron-down")}</button>
            `;

            const chunks = [];
            if (cs.offpage) {
                chunks.push(`
                    <div class="morph-offpage">
                        <div class="morph-offpage-kicker"><span class="sc-dot is-warn"></span><span>页面里没画 · 必答</span></div>
                        <div class="morph-offpage-q">${esc(cs.offpage.label)}</div>
                        ${renderOffpageOptions(v, cs.offpage)}
                    </div>
                `);
            }

            if (cs.answers.length > 0) {
                chunks.push(cs.answers.map(item => `
                    <div class="morph-row" data-v="${v}" data-act="jump-q" data-id="${item.id}">
                        <div class="morph-row-q"><span class="morph-row-num">${item.num}</span><span>${esc(item.short)}</span></div>
                        <div class="morph-row-a">${esc(item.answer)}</div>
                        ${item.comment ? `<div class="morph-row-note">${esc(item.comment)}</div>` : ""}
                        <div class="morph-row-acts">
                            <button type="button" class="sc-icon-btn" data-v="${v}" data-act="jump-q" data-id="${item.id}" title="跳回该题" aria-label="跳回">${icon("arrow-up-left")}</button>
                            <button type="button" class="sc-icon-btn is-danger" data-v="${v}" data-act="del-q" data-id="${item.id}" title="清除本题" aria-label="删除">${icon("x")}</button>
                        </div>
                    </div>
                `).join(""));
            } else if (!cs.offpage) {
                chunks.push(`<div class="sc-empty-line">还没有选题</div>`);
            }

            if (cs.missed.length > 0) {
                chunks.push(`
                    <div>
                        <button type="button" class="morph-missed-toggle" data-v="${v}" data-act="toggle-missed">
                            <span class="morph-missed-left"><span class="sc-dot is-warn"></span><span class="num">${cs.missed.length} 题未答</span></span>
                            ${icon(cs.missedOpen ? "chevron-down" : "chevron-right")}
                        </button>
                        ${cs.missedOpen ? `
                            <div class="morph-missed-list">
                                ${cs.missed.map(m => `
                                    <div class="morph-missed-item">
                                        <span class="morph-missed-item-title" data-v="${v}" data-act="jump-missed" data-id="${m.id}"><span class="morph-row-num">${m.num}</span> ${esc(m.short)}</span>
                                        <button type="button" class="sc-text-btn" data-v="${v}" data-act="quick-pick" data-id="${m.id}">选推荐</button>
                                        <button type="button" class="sc-icon-btn" data-v="${v}" data-act="jump-missed" data-id="${m.id}" title="跳回">${icon("arrow-up-left")}</button>
                                    </div>
                                `).join("")}
                            </div>
                        ` : ""}
                    </div>
                `);
            }

            if (cs.annotations.length > 0) {
                chunks.push(`<div class="morph-section-label"><span>标注与意见</span></div>`);
                chunks.push(cs.annotations.map(ann => {
                    const isEd = cs.editingAnnId === ann.id;
                    const dotStyle = ann.color ? `background:${ann.color}` : `background:var(--accent-main)`;
                    return `
                        <div class="morph-ann-row">
                            <div class="morph-ann-head" data-v="${v}" data-act="jump-ann" data-id="${ann.id}">
                                <span class="sc-dot" style="${dotStyle}"></span>
                                <span class="num">${esc(ann.tag)}</span>
                                <span class="morph-ann-target">${esc(ann.target)}</span>
                            </div>
                            ${isEd ? renderAnnInlineEditor(v, cs, ann) : `<div class="morph-ann-text" data-v="${v}" data-act="jump-ann" data-id="${ann.id}">${esc(ann.note)}</div>`}
                            ${!isEd ? `
                                <div class="morph-row-acts">
                                    <button type="button" class="sc-icon-btn" data-v="${v}" data-act="jump-ann" data-id="${ann.id}" title="跳回标注" aria-label="跳回">${icon("arrow-up-left")}</button>
                                    <button type="button" class="sc-icon-btn" data-v="${v}" data-act="edit-ann" data-id="${ann.id}" title="修改" aria-label="修改">${icon("pencil")}</button>
                                    <button type="button" class="sc-icon-btn is-danger" data-v="${v}" data-act="del-ann" data-id="${ann.id}" title="删除" aria-label="删除">${icon("trash")}</button>
                                </div>
                            ` : ""}
                        </div>
                    `;
                }).join(""));
            }

            bodyHtml = chunks.join("");
        }

        const noteDrawerHtml = cs.view === "check" && (cs.noteOpen || cs.noteText.trim() || cs.attachments.length > 0) ? `
            <div class="morph-note-drawer">
                <textarea class="sc-textarea" rows="2" data-v="${v}" data-note-input="1" placeholder="写给 Agent 的整份备注（可选）">${esc(cs.noteText)}</textarea>
                ${renderAttachStrip(v, cs.attachments, true)}
                <div class="morph-note-foot">
                    <button type="button" class="sc-text-btn" data-v="${v}" data-act="add-attach">${icon("image")}<span>贴图</span></button>
                    <button type="button" class="sc-text-btn" data-v="${v}" data-act="toggle-note">收起备注</button>
                </div>
            </div>
        ` : "";

        let dockBarHtml = "";
        if (!cs.open) {
            dockBarHtml = `
                <div class="morph-dock-left">
                    <span class="sc-text-btn num" style="cursor:default">${s.ansCount}/${cs.totalCount}</span>
                    <span class="morph-dock-sep"></span>
                    <button type="button" class="sc-text-btn" data-v="${v}" data-act="open">${icon("highlighter")}<span>标注${s.annCount ? ` ${s.annCount}` : ""}</span></button>
                </div>
                <button type="button" class="sc-submit-btn" style="height:28px;padding:0 12px;font-size:12.5px" data-v="${v}" data-act="open">${cs.view === "submitted" ? "查看记录" : "核对提交"}</button>
            `;
        } else if (cs.view === "check") {
            dockBarHtml = `
                <div class="morph-dock-left">
                    <button type="button" class="sc-text-btn ${cs.noteOpen || s.hasNote ? "is-active" : ""}" data-v="${v}" data-act="toggle-note">${icon("plus")}<span>备注</span></button>
                    <button type="button" class="sc-icon-btn" data-v="${v}" data-act="add-attach" title="附参考图" aria-label="贴图">${icon("image")}</button>
                    ${s.offMissing ? `<span class="morph-dock-hint">先答页外必答</span>` : ""}
                </div>
                <button type="button" class="sc-submit-btn" data-v="${v}" data-act="submit" ${s.canSubmit ? "" : "disabled"}>提交</button>
            `;
        } else {
            dockBarHtml = `
                <div class="morph-dock-left">
                    <span class="sc-text-btn num" style="cursor:default;color:var(--text-muted)">${cs.view === "history" ? `共 ${cs.history.length} 条记录` : "已写入本机记录"}</span>
                </div>
                <button type="button" class="sc-secondary-btn" data-v="${v}" data-act="close">收起到底条</button>
            `;
        }

        return `
            <div class="morph-unit ${collapsedClass}">
                <div class="morph-upper">
                    <div class="morph-upper-inner">
                        <div class="morph-head">${headLeft}<div class="morph-head-right">${headRight}</div></div>
                        <div class="morph-body sc-scroll">${bodyHtml}</div>
                        ${noteDrawerHtml}
                    </div>
                </div>
                <div class="morph-dock-bar">${dockBarHtml}</div>
            </div>
        `;
    }

    // ========================================================================
    // Variant B: 白纸双列 (paper-ledger)
    // ========================================================================
    function renderLedger(v, cs) {
        const s = colSummary(cs);
        if (!cs.open) {
            return `
                <div class="ledger-closed-dock">
                    <span class="num" style="font-size:12px;color:var(--text-secondary)">${s.ansCount}/${cs.totalCount}${s.annCount ? ` · 标注 ${s.annCount}` : ""}</span>
                    <button type="button" class="sc-submit-btn" style="height:26px;padding:0 11px;font-size:12.5px" data-v="${v}" data-act="open">${cs.view === "submitted" ? "已交记录" : "核对提交"}</button>
                </div>
            `;
        }

        let headLeft = `<h3 class="ledger-title">核对单</h3>`;
        let headRight = `
            <button type="button" class="sc-text-btn" data-v="${v}" data-act="set-view" data-view="history">记录${cs.history.length ? ` <span class="num">${cs.history.length}</span>` : ""}</button>
            <button type="button" class="sc-icon-btn" data-v="${v}" data-act="close" aria-label="关闭" title="关闭">${icon("x")}</button>
        `;
        let bodyHtml = "";
        let footHtml = "";

        if (cs.view === "history") {
            headLeft = `<button type="button" class="sc-text-btn" style="margin-left:-7px" data-v="${v}" data-act="set-view" data-view="check">${icon("arrow-left")}<span>返回核对单</span></button>`;
            headRight = `<button type="button" class="sc-icon-btn" data-v="${v}" data-act="close" aria-label="关闭">${icon("x")}</button>`;
            bodyHtml = renderHistoryBody(v, cs);
        } else if (cs.view === "submitted") {
            headLeft = `<h3 class="ledger-title">核对单</h3>`;
            bodyHtml = renderSubmittedBody(v, cs);
        } else {
            const rows = [];
            if (cs.offpage) {
                rows.push(`
                    <div class="ledger-row" style="cursor:default">
                        <div class="ledger-key is-warn"><span class="sc-dot is-warn"></span><span>页外必答</span></div>
                        <div class="ledger-val-col is-full">
                            <div class="ledger-val" style="font-weight:600">${esc(cs.offpage.label)}</div>
                            ${renderOffpageOptions(v, cs.offpage)}
                        </div>
                    </div>
                    <div class="ledger-divider"></div>
                `);
            }

            if (cs.answers.length > 0) {
                rows.push(cs.answers.map(item => `
                    <div class="ledger-row" data-v="${v}" data-act="jump-q" data-id="${item.id}">
                        <div class="ledger-key">${esc(item.short)}</div>
                        <div class="ledger-val-col">
                            <div class="ledger-val">${esc(item.answer)}</div>
                            ${item.comment ? `<div class="ledger-sub">${esc(item.comment)}</div>` : ""}
                        </div>
                        <div class="ledger-row-acts">
                            <button type="button" class="sc-icon-btn" data-v="${v}" data-act="jump-q" data-id="${item.id}" title="跳回该题" aria-label="跳回">${icon("arrow-up-left")}</button>
                            <button type="button" class="sc-icon-btn is-danger" data-v="${v}" data-act="del-q" data-id="${item.id}" title="清除本题" aria-label="删除">${icon("x")}</button>
                        </div>
                    </div>
                `).join(""));
            } else if (!cs.offpage) {
                rows.push(`<div class="sc-empty-line">尚未选题</div>`);
            }

            if (cs.missed.length > 0) {
                rows.push(`
                    <div class="ledger-row" style="cursor:default">
                        <div class="ledger-key is-warn">未答</div>
                        <div class="ledger-val-col is-full">
                            <button type="button" class="ledger-missed-trigger" data-v="${v}" data-act="toggle-missed">
                                <span class="num">${cs.missed.map(m => m.short).join("、")}</span>
                                ${icon(cs.missedOpen ? "chevron-down" : "chevron-right")}
                            </button>
                            ${cs.missedOpen ? `
                                <div class="ledger-missed-sublist">
                                    ${cs.missed.map(m => `
                                        <div class="ledger-missed-line">
                                            <span style="cursor:pointer;flex:1" data-v="${v}" data-act="jump-missed" data-id="${m.id}">${esc(m.short)}</span>
                                            <button type="button" class="sc-text-btn" style="height:22px;padding:0 6px" data-v="${v}" data-act="quick-pick" data-id="${m.id}">选推荐</button>
                                            <button type="button" class="sc-icon-btn" data-v="${v}" data-act="jump-missed" data-id="${m.id}" title="跳回">${icon("arrow-up-left")}</button>
                                        </div>
                                    `).join("")}
                                </div>
                            ` : ""}
                        </div>
                    </div>
                `);
            }

            if (cs.annotations.length > 0) {
                rows.push(`<div class="ledger-divider"></div>`);
                rows.push(cs.annotations.map(ann => {
                    const isEd = cs.editingAnnId === ann.id;
                    const dotStyle = ann.color ? `background:${ann.color}` : `background:var(--accent-main)`;
                    return `
                        <div class="ledger-row" style="cursor:default">
                            <div class="ledger-key" style="cursor:pointer" data-v="${v}" data-act="jump-ann" data-id="${ann.id}">
                                <span class="sc-dot" style="${dotStyle};margin-top:5px"></span>
                                <span>${esc(ann.target)}</span>
                            </div>
                            <div class="ledger-val-col ${isEd ? "is-full" : ""}">
                                ${isEd ? renderAnnInlineEditor(v, cs, ann) : `<div class="ledger-val" style="font-weight:450;cursor:pointer" data-v="${v}" data-act="jump-ann" data-id="${ann.id}">${esc(ann.note)}</div>`}
                            </div>
                            ${!isEd ? `
                                <div class="ledger-row-acts">
                                    <button type="button" class="sc-icon-btn" data-v="${v}" data-act="jump-ann" data-id="${ann.id}" title="跳回" aria-label="跳回">${icon("arrow-up-left")}</button>
                                    <button type="button" class="sc-icon-btn" data-v="${v}" data-act="edit-ann" data-id="${ann.id}" title="修改" aria-label="修改">${icon("pencil")}</button>
                                    <button type="button" class="sc-icon-btn is-danger" data-v="${v}" data-act="del-ann" data-id="${ann.id}" title="删除" aria-label="删除">${icon("trash")}</button>
                                </div>
                            ` : ""}
                        </div>
                    `;
                }).join(""));
            }

            const showNote = cs.noteOpen || cs.noteText.trim() || cs.attachments.length > 0;
            rows.push(`<div class="ledger-divider"></div>`);
            rows.push(`
                <div class="ledger-row" style="cursor:default">
                    <div class="ledger-key">备注</div>
                    <div class="ledger-val-col is-full">
                        ${showNote ? `
                            <textarea class="sc-textarea" rows="2" data-v="${v}" data-note-input="1" placeholder="写一句补充意见（可选）">${esc(cs.noteText)}</textarea>
                            ${renderAttachStrip(v, cs.attachments, true)}
                            <div style="display:flex;align-items:center;justify-content:space-between;margin-top:4px">
                                <button type="button" class="sc-text-btn" style="margin-left:-7px" data-v="${v}" data-act="add-attach">${icon("image")}<span>贴图</span></button>
                                <button type="button" class="sc-text-btn" data-v="${v}" data-act="toggle-note">收起</button>
                            </div>
                        ` : `
                            <button type="button" class="ledger-note-trigger" data-v="${v}" data-act="toggle-note">
                                <span>写一句或贴图…</span>
                                ${icon("image")}
                            </button>
                        `}
                    </div>
                </div>
            `);

            bodyHtml = rows.join("");
            footHtml = `
                <div class="ledger-rule"></div>
                <footer class="ledger-foot">
                    <span class="ledger-summary ${s.offMissing ? "is-warn" : ""} num">${esc(s.text)}</span>
                    <button type="button" class="sc-submit-btn" data-v="${v}" data-act="submit" ${s.canSubmit ? "" : "disabled"}>提交</button>
                </footer>
            `;
        }

        return `
            <div class="ledger-card">
                <header class="ledger-head">${headLeft}<div class="ledger-head-acts">${headRight}</div></header>
                <div class="ledger-rule"></div>
                <div class="ledger-body sc-scroll">${bodyHtml}</div>
                ${footHtml}
            </div>
        `;
    }

    // ========================================================================
    // Variant C: 柔雾轻卡 (glass-compact)
    // ========================================================================
    function renderGlass(v, cs) {
        const s = colSummary(cs);
        const anchorDockHtml = `
            <div class="glass-anchor-dock">
                <span class="glass-dock-meta num">
                    <span>${s.ansCount}/${cs.totalCount}</span>
                    ${s.annCount ? `<span>标注 ${s.annCount}</span>` : ""}
                </span>
                <button type="button" class="glass-dock-toggle ${cs.open ? "is-open" : "is-closed"}" data-v="${v}" data-act="${cs.open ? "close" : "open"}">
                    <span>${cs.open ? "收起" : cs.view === "submitted" ? "查看记录" : "核对提交"}</span>
                    ${cs.open ? icon("chevron-down") : ""}
                </button>
            </div>
        `;

        if (!cs.open) return anchorDockHtml;

        let headLeft = "";
        let headRight = "";
        let bodyHtml = "";
        let noteHtml = "";
        let footHtml = "";

        if (cs.view === "history") {
            headLeft = `<button type="button" class="sc-text-btn" style="margin-left:-7px" data-v="${v}" data-act="set-view" data-view="check">${icon("arrow-left")}<span>返回核对</span></button>`;
            headRight = `<button type="button" class="sc-icon-btn" data-v="${v}" data-act="close" aria-label="关闭">${icon("x")}</button>`;
            bodyHtml = `<div style="padding:0 4px">${renderHistoryBody(v, cs)}</div>`;
        } else if (cs.view === "submitted") {
            headLeft = `<h3 class="glass-title">提交回执</h3>`;
            headRight = `
                <button type="button" class="sc-text-btn" data-v="${v}" data-act="set-view" data-view="history">记录 <span class="num">${cs.history.length}</span></button>
                <button type="button" class="sc-icon-btn" data-v="${v}" data-act="close" aria-label="关闭">${icon("x")}</button>
            `;
            bodyHtml = `<div style="padding:0 4px">${renderSubmittedBody(v, cs)}</div>`;
        } else {
            headLeft = `
                <div class="glass-head-left">
                    <h3 class="glass-title">核对提交</h3>
                    <span class="glass-count num">${esc(s.countText)}</span>
                </div>
            `;
            headRight = `
                <button type="button" class="sc-icon-btn" data-v="${v}" data-act="set-view" data-view="history" title="已交记录" aria-label="已交记录">${icon("history")}</button>
                <button type="button" class="sc-icon-btn" data-v="${v}" data-act="close" title="关闭" aria-label="关闭">${icon("x")}</button>
            `;

            const blocks = [];
            if (cs.offpage) {
                blocks.push(`
                    <div class="glass-offpage">
                        <div class="morph-offpage-kicker"><span class="sc-dot is-warn"></span><span>页外必答</span></div>
                        <div class="morph-offpage-q">${esc(cs.offpage.label)}</div>
                        ${renderOffpageOptions(v, cs.offpage)}
                    </div>
                `);
            }

            if (cs.answers.length > 0) {
                blocks.push(cs.answers.map(item => {
                    const isLong = item.answer.length > 11;
                    return `
                        <div class="glass-qa-row" data-v="${v}" data-act="jump-q" data-id="${item.id}">
                            <div class="glass-qa-flow">
                                <span class="glass-qa-q">${esc(item.short)}</span>
                                <span class="glass-qa-a ${isLong ? "is-long" : ""}">${esc(item.answer)}</span>
                            </div>
                            ${item.comment ? `<div class="glass-qa-note">${esc(item.comment)}</div>` : ""}
                            <div class="glass-hover-acts">
                                <button type="button" class="sc-icon-btn" data-v="${v}" data-act="jump-q" data-id="${item.id}" title="跳回该题" aria-label="跳回">${icon("arrow-up-left")}</button>
                                <button type="button" class="sc-icon-btn is-danger" data-v="${v}" data-act="del-q" data-id="${item.id}" title="清除本题" aria-label="删除">${icon("x")}</button>
                            </div>
                        </div>
                    `;
                }).join(""));
            } else if (!cs.offpage) {
                blocks.push(`<div class="sc-empty-line" style="padding:6px 8px">尚未选题</div>`);
            }

            if (cs.missed.length > 0) {
                blocks.push(`
                    <button type="button" class="glass-missed-row" data-v="${v}" data-act="toggle-missed">
                        <span style="display:inline-flex;align-items:center;gap:6px"><span class="sc-dot is-warn"></span><span class="num">${cs.missed.length} 题未答</span></span>
                        ${icon(cs.missedOpen ? "chevron-down" : "chevron-right")}
                    </button>
                `);
                if (cs.missedOpen) {
                    blocks.push(`
                        <div style="padding:0 8px 4px">
                            ${cs.missed.map(m => `
                                <div class="ledger-missed-line">
                                    <span style="cursor:pointer;flex:1" data-v="${v}" data-act="jump-missed" data-id="${m.id}">${esc(m.short)}</span>
                                    <button type="button" class="sc-text-btn" style="height:22px;padding:0 6px" data-v="${v}" data-act="quick-pick" data-id="${m.id}">选推荐</button>
                                    <button type="button" class="sc-icon-btn" data-v="${v}" data-act="jump-missed" data-id="${m.id}" title="跳回">${icon("arrow-up-left")}</button>
                                </div>
                            `).join("")}
                        </div>
                    `);
                }
            }

            if (cs.annotations.length > 0) {
                blocks.push(`<div class="glass-sep"></div>`);
                blocks.push(cs.annotations.map(ann => {
                    const isEd = cs.editingAnnId === ann.id;
                    const dotStyle = ann.color ? `background:${ann.color}` : `background:var(--accent-main)`;
                    return `
                        <div class="glass-ann-row">
                            ${isEd ? renderAnnInlineEditor(v, cs, ann) : `
                                <div class="glass-ann-comment" data-v="${v}" data-act="jump-ann" data-id="${ann.id}">${esc(ann.note)}</div>
                                <div class="glass-ann-meta" data-v="${v}" data-act="jump-ann" data-id="${ann.id}">
                                    <span class="sc-dot" style="${dotStyle}"></span>
                                    <span class="num">${esc(ann.tag)}</span>
                                    <span>${esc(ann.target)}</span>
                                </div>
                                <div class="glass-hover-acts">
                                    <button type="button" class="sc-icon-btn" data-v="${v}" data-act="jump-ann" data-id="${ann.id}" title="跳回" aria-label="跳回">${icon("arrow-up-left")}</button>
                                    <button type="button" class="sc-icon-btn" data-v="${v}" data-act="edit-ann" data-id="${ann.id}" title="修改" aria-label="修改">${icon("pencil")}</button>
                                    <button type="button" class="sc-icon-btn is-danger" data-v="${v}" data-act="del-ann" data-id="${ann.id}" title="删除" aria-label="删除">${icon("trash")}</button>
                                </div>
                            `}
                        </div>
                    `;
                }).join(""));
            }

            bodyHtml = blocks.join("");

            if (cs.noteOpen || cs.noteText.trim() || cs.attachments.length > 0) {
                noteHtml = `
                    <div class="glass-note-box">
                        <textarea class="sc-textarea" rows="2" data-v="${v}" data-note-input="1" placeholder="补一句整份备注（可选）">${esc(cs.noteText)}</textarea>
                        ${renderAttachStrip(v, cs.attachments, true)}
                    </div>
                `;
            }

            footHtml = `
                <footer class="glass-foot">
                    <div class="glass-foot-left">
                        <button type="button" class="sc-text-btn ${cs.noteOpen || s.hasNote ? "is-active" : ""}" data-v="${v}" data-act="toggle-note">${icon("plus")}<span>备注</span></button>
                        <button type="button" class="sc-icon-btn" data-v="${v}" data-act="add-attach" title="贴图" aria-label="贴图">${icon("image")}</button>
                        ${s.offMissing ? `<span class="morph-dock-hint">先答页外必答</span>` : ""}
                    </div>
                    <button type="button" class="sc-submit-btn" data-v="${v}" data-act="submit" ${s.canSubmit ? "" : "disabled"}>提交</button>
                </footer>
            `;
        }

        return `
            <div class="glass-card">
                <header class="glass-head">${headLeft}<div style="display:inline-flex;align-items:center;gap:2px">${headRight}</div></header>
                <div class="glass-body sc-scroll">${bodyHtml}</div>
                ${noteHtml}
                ${footHtml}
            </div>
            ${anchorDockHtml}
        `;
    }

    // ---- Render Single Variant Mount ----
    function renderVariant(v) {
        const mount = document.querySelector(`[data-mount="${v}"]`);
        if (!mount) return;
        const cs = appState.cols[v];
        if (v === "dock-grow") mount.innerHTML = renderMorph(v, cs);
        else if (v === "paper-ledger") mount.innerHTML = renderLedger(v, cs);
        else mount.innerHTML = renderGlass(v, cs);
    }

    // ---- Action Dispatch Inside Any Sheet ----
    function handleSheetAction(v, act, el) {
        const cs = appState.cols[v];
        if (!cs) return;
        const id = el.getAttribute("data-id");

        switch (act) {
            case "open":
                cs.open = true;
                renderVariant(v);
                break;
            case "close":
                cs.open = false;
                cs.editingAnnId = null;
                renderVariant(v);
                break;
            case "set-view":
                cs.view = el.getAttribute("data-view") || "check";
                cs.editingAnnId = null;
                renderVariant(v);
                break;
            case "toggle-missed":
                cs.missedOpen = !cs.missedOpen;
                renderVariant(v);
                break;
            case "toggle-note":
                cs.noteOpen = !cs.noteOpen;
                renderVariant(v);
                if (cs.noteOpen) {
                    const ta = document.querySelector(`[data-mount="${v}"] [data-note-input]`);
                    ta?.focus();
                }
                break;
            case "add-attach":
                cs.noteOpen = true;
                cs.attachments.push({ name: `参考图-${cs.attachments.length + 1}.webp`, src: "img/attach-sample.webp" });
                renderVariant(v);
                break;
            case "rm-attach": {
                const idx = Number(el.getAttribute("data-idx"));
                cs.attachments.splice(idx, 1);
                renderVariant(v);
                break;
            }
            case "pick-offpage":
                if (cs.offpage) {
                    cs.offpage.value = el.getAttribute("data-opt");
                    renderVariant(v);
                }
                break;
            case "jump-q": {
                const item = cs.answers.find(a => a.id === id);
                if (item) triggerJump(v, `第 ${item.num} 题 · ${item.short}`, item.scrollY, item.ringTop);
                break;
            }
            case "jump-missed": {
                const m = cs.missed.find(x => x.id === id);
                if (m) triggerJump(v, `第 ${m.num} 题 · ${m.short}（未答）`, m.scrollY, m.ringTop);
                break;
            }
            case "quick-pick": {
                const idx = cs.missed.findIndex(x => x.id === id);
                if (idx >= 0) {
                    const m = cs.missed.splice(idx, 1)[0];
                    cs.answers.push({
                        id: m.id,
                        num: m.num,
                        short: m.short,
                        scrollY: m.scrollY,
                        ringTop: m.ringTop,
                        answer: m.recommended,
                        comment: "",
                    });
                    cs.answers.sort((a, b) => a.num - b.num);
                    renderVariant(v);
                }
                break;
            }
            case "del-q": {
                const idx = cs.answers.findIndex(a => a.id === id);
                if (idx >= 0) {
                    const removed = cs.answers.splice(idx, 1)[0];
                    const qRef = ALL_QUESTIONS.find(q => q.id === removed.id);
                    if (qRef) {
                        cs.missed.push({
                            id: qRef.id,
                            num: qRef.num,
                            short: qRef.short,
                            scrollY: qRef.scrollY,
                            ringTop: qRef.ringTop,
                            recommended: qRef.options[0],
                        });
                        cs.missed.sort((a, b) => a.num - b.num);
                    }
                    renderVariant(v);
                }
                break;
            }
            case "jump-ann": {
                const ann = cs.annotations.find(a => a.id === id);
                if (ann) triggerJump(v, `${ann.tag} · ${ann.target}`, ann.scrollY, ann.ringTop);
                break;
            }
            case "edit-ann": {
                const ann = cs.annotations.find(a => a.id === id);
                if (ann) {
                    cs.editingAnnId = ann.id;
                    cs.editingAnnDraft = ann.note;
                    renderVariant(v);
                    const ta = document.querySelector(`[data-mount="${v}"] [data-ann-input="${ann.id}"]`);
                    ta?.focus();
                    if (ta) ta.selectionStart = ta.value.length;
                }
                break;
            }
            case "cancel-edit-ann":
                cs.editingAnnId = null;
                renderVariant(v);
                break;
            case "save-edit-ann": {
                const ann = cs.annotations.find(a => a.id === id);
                const val = cs.editingAnnDraft.trim();
                if (ann && val) ann.note = val;
                cs.editingAnnId = null;
                renderVariant(v);
                break;
            }
            case "del-ann":
                cs.annotations = cs.annotations.filter(a => a.id !== id);
                if (cs.editingAnnId === id) cs.editingAnnId = null;
                renderVariant(v);
                break;
            case "submit": {
                const s = colSummary(cs);
                if (!s.canSubmit) return;
                const lines = [];
                if (cs.offpage && cs.offpage.value) {
                    const chosen = cs.offpage.options.find(o => o.value === cs.offpage.value);
                    lines.push(`页外题：${chosen ? chosen.label : cs.offpage.value}`);
                }
                for (const a of cs.answers) lines.push(`${a.short}：${a.answer}`);
                for (const ann of cs.annotations) lines.push(`${ann.tag}：${ann.note}`);
                if (cs.noteText.trim()) lines.push(`备注：${cs.noteText.trim()}`);
                if (lines.length === 0) lines.push("跳过未答题并提交");

                cs.receipt = { summary: s.text, lines };
                cs.history.unshift({
                    id: `h-${Date.now()}`,
                    at: "刚刚",
                    version: "v2",
                    summary: s.text,
                    lines: lines.slice(0, 4),
                    note: cs.noteText.trim(),
                    attachments: cs.attachments.map(a => ({ ...a })),
                });
                cs.view = "submitted";
                cs.notifyState = "idle";
                renderVariant(v);
                break;
            }
            case "notify":
                cs.notifyState = "sent";
                renderVariant(v);
                break;
            case "adopt":
                cs.notifyState = "adopted";
                renderVariant(v);
                break;
            case "reopen-draft":
                appState.cols[v] = createColumnState(appState.preset);
                renderVariant(v);
                break;
        }
    }

    // ---- Event Wiring ----
    document.addEventListener("click", (e) => {
        // 1. Clicking inside sheet action controls
        const actEl = e.target.closest("[data-act]");
        if (actEl) {
            e.stopPropagation();
            handleSheetAction(actEl.getAttribute("data-v"), actEl.getAttribute("data-act"), actEl);
            return;
        }

        // 2. Clicking backdrop closes that column's card (just like real canvas outside click)
        const stageBg = e.target.closest("[data-stage-bg]");
        if (stageBg) {
            const v = stageBg.getAttribute("data-stage-bg");
            if (appState.cols[v]?.open) {
                appState.cols[v].open = false;
                renderVariant(v);
            }
            return;
        }

        // 3. Picking one of the 3 options
        const optHead = e.target.closest("[data-pick-val]");
        if (optHead) {
            pickVariantOption(optHead.getAttribute("data-pick-val"));
            return;
        }

        // 4. Switching scenario preset
        const presetBtn = e.target.closest("[data-preset]");
        if (presetBtn) {
            resetAllToPreset(presetBtn.getAttribute("data-preset"));
            return;
        }
    });

    document.addEventListener("keydown", (e) => {
        const optHead = e.target.closest("[data-pick-val]");
        if (optHead && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            pickVariantOption(optHead.getAttribute("data-pick-val"));
        }
    });

    document.addEventListener("input", (e) => {
        const noteEl = e.target.closest("[data-note-input]");
        if (noteEl) {
            const v = noteEl.getAttribute("data-v");
            if (appState.cols[v]) appState.cols[v].noteText = noteEl.value;
            return;
        }
        const annEl = e.target.closest("[data-ann-input]");
        if (annEl) {
            const v = annEl.getAttribute("data-v");
            if (appState.cols[v]) appState.cols[v].editingAnnDraft = annEl.value;
        }
    });

    document.getElementById("btn-toggle-theme")?.addEventListener("click", () => {
        applyTheme(appState.appearance === "dark" ? "light" : "dark");
    });

    document.getElementById("btn-toggle-comment")?.addEventListener("click", () => {
        const bar = document.getElementById("comment-bar");
        const btn = document.getElementById("btn-toggle-comment");
        const open = bar.classList.toggle("is-open");
        btn.classList.toggle("is-active", open);
        if (open) document.getElementById("q-comment-input")?.focus();
    });

    document.getElementById("q-comment-input")?.addEventListener("input", (e) => {
        appState.questionComment = e.target.value;
        if (window.nbdev?.draft?.comment) window.nbdev.draft.comment(QUESTION_ID, appState.questionComment);
    });

    // ---- Initial Mount & nbdev Context Sync ----
    applyTheme(appState.appearance);
    resetAllToPreset(appState.preset);

    const nbdev = window.nbdev;
    if (nbdev) {
        if (nbdev.context?.theme) applyTheme(nbdev.context.theme);
        if (typeof nbdev.onContextChange === "function") {
            nbdev.onContextChange((ctx) => { if (ctx?.theme) applyTheme(ctx.theme); });
        }
        if (nbdev.draft) {
            const applyDraft = (st) => {
                appState.selectedOption = st?.values?.[QUESTION_ID] ?? null;
                appState.questionComment = st?.comments?.[QUESTION_ID] ?? "";
                syncOptionUI();
            };
            applyDraft(nbdev.draft.getState());
            nbdev.draft.onChange(applyDraft);
        }
    }
})();
