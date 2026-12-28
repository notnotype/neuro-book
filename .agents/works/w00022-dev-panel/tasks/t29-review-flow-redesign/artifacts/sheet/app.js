/* ============================================================================
 * 核对单两种画法对比板脚本
 * - 统一以 b/data.js 的 window.CASES / window.HISTORY 为唯一数据源
 * - 左栏：选项按钮版（all-open），直接消费 window.CASES 与 b/img/*.webp
 * - 右栏：单选圈版（radio-row），通过同源 iframe 嵌入 b/index.html，原样不动
 * - 顶部唯一情形切换与明暗切换，同时同步左右两边
 * - 本题 sheet-look（all-open / radio-row / __other__）双向同步 window.nbdev.draft
 * ============================================================================ */
(() => {
    "use strict";

    const OTHER_VAL = window.OTHER || "__other__";
    const IMG_SIZE = {chat: [2000, 1250], home: [2000, 1250], detail: [2000, 1250], settings: [2000, 1250]};
    const imgSizeOf = (name) => IMG_SIZE[name] ?? [1440, 900];

    const ICONS = {
        sun: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2m0 16v2M4.93 4.93l1.41 1.41m11.32 11.32 1.41 1.41M2 12h2m16 0h2M4.93 19.07l1.41-1.41m11.32-11.32 1.41-1.41"/></svg>`,
        moon: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>`,
        arrowLeft: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="m12 19-7-7 7-7"/><path d="M19 12H5"/></svg>`,
        close: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M18 6 6 18M6 6l12 12"/></svg>`,
        locate: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M12 2v3m0 14v3M2 12h3m14 0h3"/></svg>`,
        check: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>`,
        note: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z"/></svg>`,
        image: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="2"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.1-3.1a2 2 0 0 0-2.8 0L6 21"/></svg>`,
        eraser: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="m7 21-4.3-4.3c-1-1-1-2.5 0-3.4l9.6-9.6c1-1 2.5-1 3.4 0l5.6 5.6c1 1 1 2.5 0 3.4L13 21"/><path d="M22 21H7"/><path d="m5 11 9 9"/></svg>`,
        pencil: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M17 3a2.85 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5Z"/></svg>`,
        trash: `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M19 6v14c0 1-1 2-2 2H7c-1 0-2-1-2-2V6"/><path d="M8 6V4c0-1 1-2 2-2h4c1 0 2 1 2 2v2"/></svg>`,
    };

    function esc(str) {
        return String(str ?? "")
            .replaceAll("&", "&amp;")
            .replaceAll("<", "&lt;")
            .replaceAll(">", "&gt;")
            .replaceAll('"', "&quot;");
    }

    function cropStyle(name, [x, y, w, h]) {
        const at = (start, span) => (span >= 100 ? 0 : (start / (100 - span)) * 100);
        return `background-image:url(b/img/${name}.webp);background-size:${10000 / w}% auto;background-position:${at(x, w)}% ${at(y, h)}%`;
    }

    function createLeftState(caseKey) {
        const source = window.CASES[caseKey] ?? window.CASES.default;
        const questions = source.questions.map((q, idx) => ({
            id: q.id,
            num: idx + 1,
            type: q.type || "single",
            onPage: q.onPage !== false,
            required: q.required === true,
            stale: q.stale || "",
            label: q.label,
            desc: q.desc || "",
            recommend: q.recommend || null,
            options: (q.options || []).map(([value, label]) => ({value, label})),
            figs: q.figs || [],
            value: source.values && Object.hasOwn(source.values, q.id)
                ? structuredClone(source.values[q.id])
                : (q.type === "multi" ? [] : undefined),
            note: (source.notes && source.notes[q.id]) || "",
            showNote: false,
            images: ((source.images && source.images[q.id]) || []).map((name, i) => ({
                id: `${q.id}-img-${i}`,
                src: `b/img/${name}.webp`,
                name,
            })),
        }));
        const qIds = new Set(questions.map((q) => q.id));
        const annotations = structuredClone(source.annotations || []).filter((a) => qIds.has(a.q));
        return {
            open: true,
            view: "form", // form | history | submitted
            editingAnnoId: null,
            questions,
            annotations,
            overall: source.overall || "",
            overallImages: [],
            history: structuredClone(window.HISTORY || []),
            lastSummary: null,
        };
    }

    const appState = {
        theme: "light",
        preset: "default",
        boardSelection: null, // "all-open" | "radio-row" | "__other__" | null
        boardOtherText: "",
        left: createLeftState("default"),
        revealTimer: 0,
    };

    function isAnswered(q) {
        if (q.type === "multi") return Array.isArray(q.value) && q.value.length > 0;
        if (q.type === "text") return typeof q.value === "string" && q.value.trim() !== "";
        return q.value !== undefined && q.value !== null && q.value !== "";
    }

    function isFilled(q) {
        return isAnswered(q) || q.note.trim() !== "" || q.images.length > 0;
    }

    function includesOther(q) {
        if (q.type === "single") return q.value === OTHER_VAL;
        if (q.type === "multi") return Array.isArray(q.value) && q.value.includes(OTHER_VAL);
        return false;
    }

    function answerText(q) {
        if (q.type === "text") return (q.value || "").trim();
        const names = new Map([...q.options.map((o) => [o.value, o.label]), [OTHER_VAL, "其他，按我说的来"]]);
        const vals = Array.isArray(q.value) ? q.value : (q.value !== undefined ? [q.value] : []);
        return vals.map((v) => names.get(v) || String(v)).join("、");
    }

    function statsOf(ls) {
        const total = ls.questions.length;
        const empty = ls.questions.filter((q) => !isFilled(q));
        const requiredEmpty = empty.filter((q) => q.required);
        const answeredCount = ls.questions.filter((q) => isAnswered(q)).length;
        const filledCount = total - empty.length;
        const annoCount = ls.annotations.length;
        return {total, empty, requiredEmpty, answeredCount, filledCount, annoCount};
    }

    /* ========================================================================
     * Board Top Choice (sheet-look) + window.nbdev SDK Bidirectional Sync
     * ======================================================================== */
    function renderBoardChoice() {
        document.querySelectorAll(".choice-card").forEach((card) => {
            const val = card.dataset.pickVal;
            const sel = appState.boardSelection === val;
            card.classList.toggle("is-selected", sel);
            card.setAttribute("aria-checked", String(sel));
        });
        document.querySelectorAll(".draft-col").forEach((col) => {
            col.classList.toggle("is-selected", appState.boardSelection === col.dataset.col);
        });
        const otherInput = document.getElementById("board-other-input");
        if (otherInput && document.activeElement !== otherInput && otherInput.value !== appState.boardOtherText) {
            otherInput.value = appState.boardOtherText;
        }
    }

    function syncBoardToNbdev() {
        const api = window.nbdev?.draft;
        if (!api) return;
        try {
            if (appState.boardSelection) {
                api.set?.("sheet-look", appState.boardSelection);
            }
            if (appState.boardSelection === OTHER_VAL) {
                api.comment?.("sheet-look", appState.boardOtherText);
            } else {
                api.comment?.("sheet-look", "");
            }
        } catch {
            // Standalone preview without host bridge
        }
    }

    function selectBoardOption(val, {focusOther = false} = {}) {
        appState.boardSelection = val;
        renderBoardChoice();
        syncBoardToNbdev();
        if (val === OTHER_VAL && focusOther) {
            document.getElementById("board-other-input")?.focus();
        }
    }

    /* ========================================================================
     * Unified Theme & Scenario Sync (Left all-open + Right b/ iframe)
     * ======================================================================== */
    function syncIframeTheme(theme) {
        const frame = document.getElementById("frame-radio-row");
        if (!frame) return;
        try {
            const doc = frame.contentDocument;
            if (doc && doc.documentElement && doc.readyState !== "loading") {
                doc.documentElement.dataset.nbAppearance = theme;
                return;
            }
        } catch {
            // Cross-origin fallback
        }
        const nextUrl = `b/index.html?case=${encodeURIComponent(appState.preset)}&theme=${encodeURIComponent(theme)}`;
        if (frame.getAttribute("src") !== nextUrl) {
            frame.setAttribute("src", nextUrl);
        }
    }

    function syncIframeCase(caseKey) {
        const frame = document.getElementById("frame-radio-row");
        if (!frame) return;
        const nextUrl = `b/index.html?case=${encodeURIComponent(caseKey)}&theme=${encodeURIComponent(appState.theme)}`;
        frame.setAttribute("src", nextUrl);
    }

    function applyTheme(next) {
        appState.theme = next === "dark" ? "dark" : "light";
        document.documentElement.classList.add("no-theme-transition");
        document.documentElement.dataset.nbAppearance = appState.theme;
        const btn = document.getElementById("btn-toggle-theme");
        if (btn) {
            btn.innerHTML = appState.theme === "dark" ? ICONS.sun : ICONS.moon;
            btn.setAttribute("aria-label", appState.theme === "dark" ? "切到亮色" : "切到暗色");
            btn.setAttribute("title", appState.theme === "dark" ? "切到亮色" : "切到暗色");
        }
        syncIframeTheme(appState.theme);
        void document.documentElement.offsetHeight;
        document.documentElement.classList.remove("no-theme-transition");
    }

    function applyPreset(key) {
        const validKey = Object.hasOwn(window.CASES, key) ? key : "default";
        appState.preset = validKey;
        document.querySelectorAll(".preset-btn").forEach((btn) => {
            btn.classList.toggle("is-active", btn.dataset.preset === validKey);
        });
        appState.left = createLeftState(validKey);
        syncIframeCase(validKey);
        renderLeftAll();
    }

    /* ========================================================================
     * Left Canvas Backdrop (Same CASES, Crops, Pins & Single-Row Question Bars)
     * ======================================================================== */
    function renderLeftScene() {
        const host = document.getElementById("left-scene");
        if (!host) return;
        const prevCanvas = host.querySelector(".left-canvas");
        const prevScroll = prevCanvas ? prevCanvas.scrollTop : 0;

        const ls = appState.left;
        const onPageQuestions = ls.questions.filter((q) => q.onPage);

        host.innerHTML = `
            <header class="left-topbar">
                <span class="left-topbar-back">${ICONS.arrowLeft}待审</span>
                <h2 class="left-topbar-title">Bot 面板：融合清单与还原稿</h2>
                <span class="left-topbar-ver num">v2</span>
            </header>
            <main class="left-canvas scroll-thin">
                ${onPageQuestions.map((q) => {
                    const optsHtml = q.type === "text"
                        ? ""
                        : `<div class="left-ask-opts">
                            ${[...q.options, {value: OTHER_VAL, label: "其他，按我说的来"}].map((opt) => {
                                const sel = q.type === "multi"
                                    ? Array.isArray(q.value) && q.value.includes(opt.value)
                                    : q.value === opt.value;
                                return `
                                    <button
                                        type="button"
                                        class="page-opt ${sel ? "is-selected" : ""}"
                                        data-page-pick="${esc(opt.value)}"
                                        data-qid="${esc(q.id)}"
                                    >
                                        <span class="page-opt-dot ${q.type === "multi" ? "is-box" : ""}" aria-hidden="true"></span>
                                        <span>${esc(opt.label)}</span>
                                    </button>
                                `;
                            }).join("")}
                        </div>`;

                    const figsHtml = (q.figs || []).map(([name, box, caption], figIdx) => {
                        const [w, h] = imgSizeOf(name);
                        const pins = ls.annotations.filter((a) => a.q === q.id && a.fig === figIdx && !a.missing);
                        return `
                            <figure class="left-fig">
                                <figcaption>${esc(caption)}</figcaption>
                                <div class="left-crop" style="aspect-ratio:${(box[2] * w) / (box[3] * h)};${cropStyle(name, box)}">
                                    ${pins.map((a) => `
                                        <div class="left-pin" data-pin="${esc(a.id)}" style="left:${a.box[0]}%;top:${a.box[1]}%;width:${a.box[2]}%;height:${a.box[3]}%"></div>
                                    `).join("")}
                                </div>
                            </figure>
                        `;
                    }).join("");

                    return `
                        <section class="left-ask" data-ask="${esc(q.id)}">
                            <div class="left-ask-bar">
                                <div class="left-ask-text">
                                    <h2><span class="num">${q.num}</span>${esc(q.label)}</h2>
                                    ${q.desc ? `<p>${esc(q.desc)}</p>` : ""}
                                </div>
                                ${optsHtml}
                            </div>
                            ${figsHtml ? `<div class="left-figs">${figsHtml}</div>` : ""}
                        </section>
                    `;
                }).join("")}
            </main>
        `;

        const newCanvas = host.querySelector(".left-canvas");
        if (newCanvas) newCanvas.scrollTop = prevScroll;
    }

    function revealInLeftCanvas(selector) {
        const canvas = document.querySelector("#left-scene .left-canvas");
        if (!canvas) return;
        const target = canvas.querySelector(selector);
        if (!target) return;
        const smooth = matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth";
        const offset = target.getBoundingClientRect().top - canvas.getBoundingClientRect().top;
        canvas.scrollTo({top: canvas.scrollTop + offset - (target.matches(".left-pin") ? 120 : 12), behavior: smooth});
        canvas.querySelectorAll(".is-here").forEach((n) => n.classList.remove("is-here"));
        target.classList.add("is-here");
        clearTimeout(appState.revealTimer);
        appState.revealTimer = setTimeout(() => target.classList.remove("is-here"), 1800);
    }

    /* ========================================================================
     * Left Check-Sheet Rendering (all-open)
     * ======================================================================== */
    function renderAttachmentStrip(qid, images) {
        if (!images || images.length === 0) return "";
        return `
            <div class="attach-strip">
                ${images.map((img) => `
                    <span class="attach-thumb">
                        <img src="${esc(img.src)}" alt="${esc(img.name)}">
                        <button
                            type="button"
                            class="attach-remove"
                            data-action="remove-image"
                            data-qid="${esc(qid ?? "")}"
                            data-img-id="${esc(img.id)}"
                            aria-label="移除附图"
                            title="移除附图"
                        >${ICONS.close}</button>
                    </span>
                `).join("")}
            </div>
        `;
    }

    function renderLeftQuestions(ls) {
        return `
            <div class="q-list-open">
                ${ls.questions.map((q) => {
                    const empty = !isFilled(q);
                    const answered = isAnswered(q);
                    const isOther = includesOther(q);
                    const hasExtra = q.showNote || q.note.trim() !== "" || q.images.length > 0;
                    const showRec = !answered;

                    let controlHtml = "";
                    if (q.type === "single") {
                        const opts = [...q.options, {value: OTHER_VAL, label: "按我说的来", ariaLabel: "其他，按我说的来"}];
                        const maxLen = Math.max(...opts.map((o) => o.label.length));
                        const isLong = maxLen > 12;
                        const useTrough = !isLong && opts.length <= 3 && maxLen <= 8;

                        if (useTrough) {
                            controlHtml = `
                                <div class="nb-trough" role="radiogroup" aria-label="${esc(q.label)}">
                                    ${opts.map((opt) => {
                                        const sel = q.value === opt.value;
                                        const isRec = showRec && q.recommend === opt.value;
                                        return `
                                            <button
                                                type="button"
                                                class="nb-trough-btn ${sel ? "is-selected" : ""}"
                                                role="radio"
                                                aria-checked="${sel}"
                                                ${opt.ariaLabel ? `aria-label="${esc(opt.ariaLabel)}"` : ""}
                                                data-action="pick-single"
                                                data-qid="${esc(q.id)}"
                                                data-val="${esc(opt.value)}"
                                            ><span>${esc(opt.label)}</span>${isRec ? `<span class="opt-rec">推荐</span>` : ""}</button>
                                        `;
                                    }).join("")}
                                </div>
                            `;
                        } else {
                            controlHtml = `
                                <div class="chip-wrap ${isLong ? "is-long" : ""}" role="radiogroup" aria-label="${esc(q.label)}">
                                    ${opts.map((opt) => {
                                        const sel = q.value === opt.value;
                                        const isRec = showRec && q.recommend === opt.value;
                                        return `
                                            <button
                                                type="button"
                                                class="opt-chip ${sel ? "is-selected" : ""}"
                                                role="radio"
                                                aria-checked="${sel}"
                                                ${opt.ariaLabel ? `aria-label="${esc(opt.ariaLabel)}"` : ""}
                                                data-action="pick-single"
                                                data-qid="${esc(q.id)}"
                                                data-val="${esc(opt.value)}"
                                            >
                                                ${sel ? `<span class="opt-chip-check" aria-hidden="true">${ICONS.check}</span>` : ""}
                                                <span>${esc(opt.label)}</span>
                                                ${isRec ? `<span class="opt-rec">推荐</span>` : ""}
                                            </button>
                                        `;
                                    }).join("")}
                                </div>
                            `;
                        }
                    } else if (q.type === "multi") {
                        const vals = Array.isArray(q.value) ? q.value : [];
                        const opts = [...q.options, {value: OTHER_VAL, label: "按我说的来", ariaLabel: "其他，按我说的来"}];
                        controlHtml = `
                            <div class="chip-wrap" role="group" aria-label="${esc(q.label)}">
                                ${opts.map((opt) => {
                                    const sel = vals.includes(opt.value);
                                    const isRec = showRec && q.recommend === opt.value;
                                    return `
                                        <button
                                            type="button"
                                            class="opt-chip ${sel ? "is-selected" : ""}"
                                            role="checkbox"
                                            aria-checked="${sel}"
                                            ${opt.ariaLabel ? `aria-label="${esc(opt.ariaLabel)}"` : ""}
                                            data-action="toggle-multi"
                                            data-qid="${esc(q.id)}"
                                            data-val="${esc(opt.value)}"
                                        >
                                            ${sel ? `<span class="opt-chip-check" aria-hidden="true">${ICONS.check}</span>` : ""}
                                            <span>${esc(opt.label)}</span>
                                            ${isRec ? `<span class="opt-rec">推荐</span>` : ""}
                                        </button>
                                    `;
                                }).join("")}
                            </div>
                        `;
                    } else {
                        controlHtml = `
                            <textarea
                                class="nb-input-auto"
                                rows="1"
                                data-action="input-text"
                                data-qid="${esc(q.id)}"
                                placeholder="写在这里"
                                aria-label="${esc(q.label)}"
                            >${esc(q.value || "")}</textarea>
                        `;
                    }

                    const showNoteBox = q.type !== "text" && (isOther || q.showNote || q.note.trim() !== "");
                    const noteBoxHtml = showNoteBox ? `
                        <textarea
                            class="nb-input-auto"
                            rows="1"
                            ${isOther ? `data-other-input="${esc(q.id)}"` : `data-note-input="${esc(q.id)}"`}
                            data-action="input-note-q"
                            data-qid="${esc(q.id)}"
                            placeholder="${isOther ? "写下你的想法，按你说的来…" : "写一句（可选）"}"
                            aria-label="${esc(q.label)}：补充说明"
                        >${esc(q.note)}</textarea>
                    ` : "";

                    const cues = [];
                    if (!q.onPage) cues.push(`<span class="muted-cue">页面里没有</span>`);
                    if (empty) cues.push(`<span class="warn-cue">${q.required ? "必答" : "没答"}</span>`);

                    return `
                        <div class="open-item ${empty ? "is-unanswered" : ""} ${hasExtra ? "has-extra" : ""}" data-q-card="${esc(q.id)}">
                            <div class="open-item-head">
                                <div class="open-item-title-wrap">
                                    <span class="open-item-q"><span class="num">${q.num}</span> ${esc(q.label)}</span>
                                    ${cues.join("")}
                                </div>
                                <div class="open-item-tools">
                                    ${q.type !== "text" && !isOther ? `
                                        <button type="button" class="nb-icon-btn nb-icon-btn-xs" data-action="open-note" data-qid="${esc(q.id)}" aria-label="给第 ${q.num} 题写一句" title="写一句">${ICONS.note}</button>
                                    ` : ""}
                                    <button type="button" class="nb-icon-btn nb-icon-btn-xs" data-action="add-image" data-qid="${esc(q.id)}" aria-label="附图片" title="附图片">${ICONS.image}</button>
                                    ${!empty ? `
                                        <button type="button" class="nb-icon-btn nb-icon-btn-xs" data-action="clear-q" data-qid="${esc(q.id)}" aria-label="清除第 ${q.num} 题" title="清除">${ICONS.eraser}</button>
                                    ` : ""}
                                    ${q.onPage ? `
                                        <button type="button" class="nb-icon-btn nb-icon-btn-xs" data-action="jump-q" data-qid="${esc(q.id)}" aria-label="回到画面里的第 ${q.num} 题" title="回到画面">${ICONS.locate}</button>
                                    ` : ""}
                                </div>
                            </div>
                            ${q.stale ? `<p class="stale-cue">${esc(q.stale)}</p>` : ""}
                            ${controlHtml}
                            ${noteBoxHtml}
                            ${renderAttachmentStrip(q.id, q.images)}
                        </div>
                    `;
                }).join("")}
            </div>
        `;
    }

    function renderLeftAnnotations(ls) {
        if (ls.annotations.length === 0) return "";
        return `
            <div class="sec-group">
                <h3 class="sec-label num">${ls.annotations.length} 条标注</h3>
                <div class="anno-list">
                    ${ls.annotations.map((anno) => {
                        if (ls.editingAnnoId === anno.id) {
                            return `
                                <div class="anno-row" data-anno-row="${esc(anno.id)}">
                                    <div class="anno-edit-wrap">
                                        <input
                                            type="text"
                                            class="nb-input"
                                            data-anno-input="${esc(anno.id)}"
                                            value="${esc(anno.note)}"
                                            aria-label="修改标注"
                                        >
                                        <div class="anno-edit-btns">
                                            <button type="button" class="nb-btn nb-btn-primary nb-btn-sm" data-action="save-anno" data-anno-id="${esc(anno.id)}">保存</button>
                                            <button type="button" class="nb-btn nb-btn-ghost nb-btn-sm" data-action="cancel-anno">取消</button>
                                        </div>
                                    </div>
                                </div>
                            `;
                        }
                        return `
                            <div class="anno-row" data-anno-row="${esc(anno.id)}">
                                <div class="anno-content">
                                    <span class="anno-text">${esc(anno.note)}</span>
                                    <span class="${anno.missing ? "anno-missing" : "anno-target"}">${anno.missing ? `${esc(anno.where)} · 原来的位置没了` : esc(anno.where)}</span>
                                </div>
                                <div class="anno-actions">
                                    ${!anno.missing ? `
                                        <button type="button" class="nb-icon-btn nb-icon-btn-xs" data-action="jump-anno" data-anno-id="${esc(anno.id)}" aria-label="回到标注：${esc(anno.where)}" title="回到画面">${ICONS.locate}</button>
                                    ` : ""}
                                    <button type="button" class="nb-icon-btn nb-icon-btn-xs" data-action="edit-anno" data-anno-id="${esc(anno.id)}" aria-label="改标注" title="改一句">${ICONS.pencil}</button>
                                    <button type="button" class="nb-icon-btn nb-icon-btn-xs is-danger" data-action="delete-anno" data-anno-id="${esc(anno.id)}" aria-label="删除标注" title="删除">${ICONS.trash}</button>
                                </div>
                            </div>
                        `;
                    }).join("")}
                </div>
            </div>
        `;
    }

    function renderLeftHistory(ls) {
        return `
            <div class="history-list">
                ${ls.history.map((entry) => `
                    <article class="hist-item">
                        <div class="hist-head">
                            <span class="hist-when num">${esc(entry.when)}</span>
                            <span class="hist-status ${entry.read ? "is-read" : ""}">${esc(entry.version)} · ${entry.read ? "Agent 已读" : "还没读"}</span>
                        </div>
                        <div class="hist-entries">
                            ${(entry.items || []).map(([qLabel, ans, comment]) => `
                                <div class="hist-entry">
                                    <span class="hist-q">${esc(qLabel)}</span>
                                    ${ans ? `<span class="hist-a">${esc(ans)}</span>` : ""}
                                    ${comment ? `<span class="hist-c">${esc(comment)}</span>` : ""}
                                </div>
                            `).join("")}
                            ${entry.note ? `
                                <div class="hist-entry">
                                    <span class="hist-q">整份备注</span>
                                    <span class="hist-c">${esc(entry.note)}</span>
                                </div>
                            ` : ""}
                        </div>
                    </article>
                `).join("")}
            </div>
        `;
    }

    function renderLeftSubmitted(ls) {
        const filled = ls.questions.filter((q) => isFilled(q));
        return `
            <div class="done-box">
                <div class="done-head">
                    <span class="done-check" aria-hidden="true">${ICONS.check}</span>
                    <div>
                        <p class="done-title">交好了</p>
                        <p class="done-sub num">${esc(ls.lastSummary || "")} · 已通知会话，还没读</p>
                    </div>
                </div>
                <div class="done-summary">
                    ${filled.map((q) => `
                        <div class="done-item">
                            <span class="done-item-q">${esc(q.label)}</span>
                            <span class="done-item-a">${esc(includesOther(q) && q.note.trim() ? q.note.trim() : (answerText(q) || q.note.trim()))}</span>
                        </div>
                    `).join("")}
                    ${ls.overall.trim() ? `
                        <div class="done-item">
                            <span class="done-item-q">整份备注</span>
                            <span class="done-item-a">${esc(ls.overall.trim())}</span>
                        </div>
                    ` : ""}
                </div>
            </div>
        `;
    }

    function computeFooterInfo(ls) {
        const st = statsOf(ls);
        const canSubmit = st.requiredEmpty.length === 0;
        let statusText = "";
        let statusWarn = false;
        let jumpMissing = false;

        if (st.requiredEmpty.length > 0) {
            statusText = `第 ${st.requiredEmpty.map((q) => q.num).join("、")} 题必答`;
            statusWarn = true;
            jumpMissing = true;
        } else if (st.empty.length > 0) {
            statusText = `${st.empty.length} 题没答`;
            statusWarn = true;
            jumpMissing = true;
        } else {
            statusText = `${st.total} 题都答了`;
        }

        const parts = [
            st.filledCount > 0 ? `${st.filledCount} 题` : "",
            st.annoCount > 0 ? `${st.annoCount} 条标注` : "",
        ].filter(Boolean);
        const submitLabel = parts.length > 0
            ? `提交 ${parts.join("、")}`
            : ls.overall.trim() !== "" || ls.overallImages.length > 0
                ? "提交备注"
                : "都跳过，提交";

        return {canSubmit, statusText, statusWarn, jumpMissing, submitLabel, st};
    }

    function renderLeftSheet() {
        const mount = document.getElementById("left-sheet-mount");
        if (!mount) return;
        const prevBody = mount.querySelector(".sheet-body");
        const prevScroll = prevBody ? prevBody.scrollTop : 0;

        const ls = appState.left;
        const info = computeFooterInfo(ls);

        if (!ls.open) {
            const dockText = ls.view === "submitted"
                ? "交好了"
                : `${info.st.answeredCount} / ${info.st.total} 题`;
            mount.innerHTML = `
                <div class="dock-pill">
                    <span class="dock-summary num ${info.st.empty.length > 0 && ls.view !== "submitted" ? "is-warn" : ""}">${esc(dockText)}</span>
                    <button type="button" class="nb-btn nb-btn-primary nb-btn-sm" data-action="open-sheet">核对提交</button>
                </div>
            `;
            return;
        }

        const titleText = ls.view === "history"
            ? "以前交过的"
            : ls.view === "submitted"
                ? "核对"
                : "核对";

        let bodyHtml = "";
        if (ls.view === "history") {
            bodyHtml = renderLeftHistory(ls);
        } else if (ls.view === "submitted") {
            bodyHtml = renderLeftSubmitted(ls);
        } else {
            bodyHtml = `${renderLeftQuestions(ls)}${renderLeftAnnotations(ls)}`;
        }

        const footHtml = ls.view === "form"
            ? `
                <footer class="sheet-foot">
                    <div class="note-inline-wrap">
                        <div class="note-inline-bar">
                            <input
                                type="text"
                                class="note-inline-input"
                                data-action="input-overall"
                                value="${esc(ls.overall)}"
                                placeholder="给整份写一句"
                                aria-label="整份备注"
                            >
                            <button type="button" class="nb-icon-btn nb-icon-btn-xs" data-action="add-overall-image" aria-label="给备注附图片" title="附图片">${ICONS.image}</button>
                        </div>
                        ${renderAttachmentStrip("", ls.overallImages)}
                    </div>
                    <div class="sheet-submit-row">
                        <span class="sheet-status-wrap">
                            <span class="sheet-status num ${info.statusWarn ? "is-warn" : ""}">${esc(info.statusText)}</span>
                            ${info.jumpMissing ? `<button type="button" class="status-jump-btn" data-action="jump-missing">去答</button>` : ""}
                        </span>
                        <div class="sheet-submit-actions">
                            <button type="button" class="nb-btn nb-btn-primary num" data-action="submit-sheet" ${info.canSubmit ? "" : "disabled"}>${esc(info.submitLabel)}</button>
                        </div>
                    </div>
                </footer>
            `
            : ls.view === "submitted"
                ? `
                    <footer class="sheet-foot">
                        <div class="sheet-submit-row">
                            <span class="sheet-status">已保存为最新答复</span>
                            <div class="sheet-submit-actions">
                                <button type="button" class="nb-btn nb-btn-secondary nb-btn-sm" data-action="reopen-edit">再改改</button>
                                <button type="button" class="nb-btn nb-btn-primary nb-btn-sm" data-action="close-sheet">收起</button>
                            </div>
                        </div>
                    </footer>
                `
                : "";

        mount.innerHTML = `
            <div class="sheet-card" role="dialog" aria-label="核对单：选项按钮版">
                <header class="sheet-head">
                    <div class="sheet-head-left">
                        <h2 class="sheet-title">${esc(titleText)}</h2>
                    </div>
                    <div class="sheet-head-actions">
                        <button
                            type="button"
                            class="nb-btn nb-btn-ghost num ${ls.view === "history" ? "is-active" : ""}"
                            data-action="toggle-history"
                        >${ls.view === "history" ? "回到核对" : `交过 ${ls.history.length} 次`}</button>
                        <button
                            type="button"
                            class="nb-icon-btn"
                            data-action="close-sheet"
                            aria-label="收起核对单"
                            title="收起"
                        >${ICONS.close}</button>
                    </div>
                </header>
                <div class="sheet-body scroll-thin">${bodyHtml}</div>
                ${footHtml}
            </div>
        `;

        const newBody = mount.querySelector(".sheet-body");
        const head = mount.querySelector(".sheet-head");
        if (newBody) {
            newBody.scrollTop = prevScroll;
            if (head) head.classList.toggle("is-scrolled", newBody.scrollTop > 4);
            newBody.addEventListener("scroll", () => {
                if (head) head.classList.toggle("is-scrolled", newBody.scrollTop > 4);
            }, {passive: true});
        }
    }

    function updateLeftFooterLive() {
        const mount = document.getElementById("left-sheet-mount");
        if (!mount) return;
        const info = computeFooterInfo(appState.left);
        const btn = mount.querySelector('[data-action="submit-sheet"]');
        const statusEl = mount.querySelector(".sheet-status");
        if (btn) {
            btn.disabled = !info.canSubmit;
            btn.textContent = info.submitLabel;
        }
        if (statusEl) {
            statusEl.textContent = info.statusText;
            statusEl.classList.toggle("is-warn", info.statusWarn);
        }
    }

    function renderLeftAll() {
        renderLeftScene();
        renderLeftSheet();
    }

    function focusLeft(selector) {
        requestAnimationFrame(() => {
            const el = document.querySelector(`#left-sheet-mount ${selector}`);
            if (el) {
                el.focus();
                if (typeof el.setSelectionRange === "function" && el.value) {
                    el.setSelectionRange(el.value.length, el.value.length);
                }
            }
        });
    }

    /* ========================================================================
     * Event Listeners (Mouse + Keyboard)
     * ======================================================================== */
    document.addEventListener("click", (e) => {
        const presetBtn = e.target.closest(".preset-btn");
        if (presetBtn) {
            applyPreset(presetBtn.dataset.preset);
            return;
        }

        if (e.target.closest("#btn-toggle-theme")) {
            applyTheme(appState.theme === "dark" ? "light" : "dark");
            return;
        }

        const choiceCard = e.target.closest(".choice-card");
        if (choiceCard) {
            const val = choiceCard.dataset.pickVal;
            if (e.target.id === "board-other-input") {
                selectBoardOption(OTHER_VAL);
                return;
            }
            selectBoardOption(val, {focusOther: val === OTHER_VAL});
            return;
        }

        const pagePick = e.target.closest("[data-page-pick]");
        if (pagePick) {
            const q = appState.left.questions.find((item) => item.id === pagePick.dataset.qid);
            if (!q) return;
            const val = pagePick.dataset.pagePick;
            if (q.type === "multi") {
                const cur = Array.isArray(q.value) ? [...q.value] : [];
                const idx = cur.indexOf(val);
                if (idx >= 0) cur.splice(idx, 1);
                else cur.push(val);
                q.value = cur;
            } else {
                q.value = val;
            }
            renderLeftAll();
            if (val === OTHER_VAL) {
                focusLeft(`[data-other-input="${q.id}"]`);
            }
            return;
        }

        const actEl = e.target.closest("[data-action]");
        if (!actEl) return;
        const action = actEl.dataset.action;
        const ls = appState.left;
        const q = actEl.dataset.qid ? ls.questions.find((item) => item.id === actEl.dataset.qid) : null;

        if (action === "open-sheet") {
            ls.open = true;
            renderLeftSheet();
            return;
        }
        if (action === "close-sheet") {
            ls.open = false;
            renderLeftSheet();
            return;
        }
        if (action === "toggle-history") {
            ls.view = ls.view === "history" ? "form" : "history";
            renderLeftSheet();
            return;
        }
        if (action === "reopen-edit") {
            ls.view = "form";
            renderLeftSheet();
            return;
        }
        if (action === "jump-missing") {
            const target = ls.questions.find((item) => item.required && !isFilled(item))
                ?? ls.questions.find((item) => !isFilled(item));
            if (target) {
                const card = document.querySelector(`#left-sheet-mount [data-q-card="${target.id}"]`);
                card?.scrollIntoView({block: "center", behavior: "smooth"});
                card?.querySelector("button, textarea, input")?.focus();
            }
            return;
        }
        if (action === "submit-sheet") {
            const filled = ls.questions.filter((item) => isFilled(item));
            const parts = [
                filled.length > 0 && `${filled.length} 题`,
                ls.annotations.length > 0 && `${ls.annotations.length} 条标注`,
                ls.overall.trim() !== "" && "整份备注",
            ].filter(Boolean);
            ls.lastSummary = parts.join("、") || "全部跳过";
            ls.history.unshift({
                when: "刚刚",
                version: "第 2 版",
                read: false,
                note: ls.overall.trim(),
                items: filled.map((item) => [item.label, answerText(item), item.type === "text" ? "" : item.note.trim()]),
            });
            ls.view = "submitted";
            renderLeftSheet();
            return;
        }
        if (action === "pick-single" && q) {
            const val = actEl.dataset.val;
            q.value = val;
            renderLeftAll();
            if (val === OTHER_VAL) {
                focusLeft(`[data-other-input="${q.id}"]`);
            }
            return;
        }
        if (action === "toggle-multi" && q) {
            const val = actEl.dataset.val;
            const cur = Array.isArray(q.value) ? [...q.value] : [];
            const idx = cur.indexOf(val);
            const added = idx < 0;
            if (added) cur.push(val);
            else cur.splice(idx, 1);
            q.value = cur;
            renderLeftAll();
            if (val === OTHER_VAL && added) {
                focusLeft(`[data-other-input="${q.id}"]`);
            }
            return;
        }
        if (action === "open-note" && q) {
            q.showNote = true;
            renderLeftSheet();
            focusLeft(`[data-note-input="${q.id}"]`);
            return;
        }
        if (action === "add-image" && q) {
            q.images.push({
                id: `att-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                src: "b/img/chat.webp",
                name: "参考图",
            });
            renderLeftSheet();
            return;
        }
        if (action === "add-overall-image") {
            ls.overallImages.push({
                id: `oatt-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
                src: "b/img/home.webp",
                name: "参考图",
            });
            renderLeftSheet();
            return;
        }
        if (action === "remove-image") {
            const imgId = actEl.dataset.imgId;
            if (q) {
                q.images = q.images.filter((img) => img.id !== imgId);
            } else {
                ls.overallImages = ls.overallImages.filter((img) => img.id !== imgId);
            }
            renderLeftSheet();
            return;
        }
        if (action === "clear-q" && q) {
            q.value = q.type === "multi" ? [] : undefined;
            q.note = "";
            q.showNote = false;
            q.images = [];
            renderLeftAll();
            return;
        }
        if (action === "jump-q" && q) {
            revealInLeftCanvas(`[data-ask="${q.id}"]`);
            return;
        }
        if (action === "jump-anno") {
            revealInLeftCanvas(`[data-pin="${actEl.dataset.annoId}"]`);
            return;
        }
        if (action === "edit-anno") {
            ls.editingAnnoId = actEl.dataset.annoId;
            renderLeftSheet();
            focusLeft(`[data-anno-input="${actEl.dataset.annoId}"]`);
            return;
        }
        if (action === "save-anno") {
            const annoId = actEl.dataset.annoId;
            const input = document.querySelector(`#left-sheet-mount [data-anno-input="${annoId}"]`);
            const anno = ls.annotations.find((a) => a.id === annoId);
            if (anno && input && input.value.trim()) {
                anno.note = input.value.trim();
            }
            ls.editingAnnoId = null;
            renderLeftSheet();
            return;
        }
        if (action === "cancel-anno") {
            ls.editingAnnoId = null;
            renderLeftSheet();
            return;
        }
        if (action === "delete-anno") {
            ls.annotations = ls.annotations.filter((a) => a.id !== actEl.dataset.annoId);
            renderLeftAll();
            return;
        }
    });

    document.addEventListener("input", (e) => {
        const target = e.target;
        if (target.id === "board-other-input") {
            appState.boardOtherText = target.value;
            if (target.value.trim() !== "" || appState.boardSelection === OTHER_VAL) {
                appState.boardSelection = OTHER_VAL;
                renderBoardChoice();
            }
            syncBoardToNbdev();
            return;
        }

        const action = target.dataset.action;
        if (!action) return;
        const ls = appState.left;

        if (action === "input-overall") {
            ls.overall = target.value;
            updateLeftFooterLive();
            return;
        }

        const q = ls.questions.find((item) => item.id === target.dataset.qid);
        if (!q) return;

        if (action === "input-text") {
            q.value = target.value;
            updateLeftFooterLive();
            return;
        }
        if (action === "input-note-q") {
            q.note = target.value;
            updateLeftFooterLive();
            return;
        }
    });

    document.addEventListener("keydown", (e) => {
        const choiceCard = e.target.closest(".choice-card");
        if (choiceCard && e.target === choiceCard && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            const val = choiceCard.dataset.pickVal;
            selectBoardOption(val, {focusOther: val === OTHER_VAL});
            return;
        }

        if (e.target.dataset.annoInput && e.key === "Enter") {
            e.preventDefault();
            document.querySelector(`#left-sheet-mount [data-action="save-anno"][data-anno-id="${e.target.dataset.annoInput}"]`)?.click();
            return;
        }

        const troughBtn = e.target.closest(".nb-trough-btn");
        if (troughBtn && (e.key === "ArrowLeft" || e.key === "ArrowRight")) {
            const trough = troughBtn.closest(".nb-trough");
            const btns = Array.from(trough?.querySelectorAll(".nb-trough-btn") || []);
            const idx = btns.indexOf(troughBtn);
            if (idx >= 0 && btns.length > 1) {
                e.preventDefault();
                const nextBtn = btns[(idx + (e.key === "ArrowRight" ? 1 : -1) + btns.length) % btns.length];
                const qid = nextBtn.dataset.qid;
                const val = nextBtn.dataset.val;
                nextBtn.click();
                if (val !== OTHER_VAL) {
                    focusLeft(`[data-q-card="${qid}"] [data-val="${val}"]`);
                }
            }
        }
    });

    // Keep iframe theme synchronized after any reload
    document.getElementById("frame-radio-row")?.addEventListener("load", () => {
        syncIframeTheme(appState.theme);
    });

    /* ========================================================================
     * Host nbdev Bridge Sync (Theme + Bidirectional Draft)
     * ======================================================================== */
    let bridgeBound = false;
    function initNbdevBridge() {
        const nbdev = window.nbdev;
        if (!nbdev || bridgeBound) return;
        bridgeBound = true;

        if (nbdev.context?.theme) {
            applyTheme(nbdev.context.theme);
        }
        nbdev.onContextChange?.((ctx) => {
            if (ctx?.theme) applyTheme(ctx.theme);
        });

        const applyHostDraft = (draft) => {
            if (!draft) return;
            const val = draft.values?.["sheet-look"];
            if (val === "all-open" || val === "radio-row" || val === OTHER_VAL) {
                appState.boardSelection = val;
            } else if (val === undefined || val === null) {
                appState.boardSelection = null;
            }
            const comment = draft.comments?.["sheet-look"];
            const otherInput = document.getElementById("board-other-input");
            if (document.activeElement !== otherInput) {
                if (typeof comment === "string") {
                    appState.boardOtherText = comment;
                } else if (appState.boardSelection !== OTHER_VAL) {
                    appState.boardOtherText = "";
                }
            }
            renderBoardChoice();
        };

        if (typeof nbdev.draft?.getState === "function") {
            applyHostDraft(nbdev.draft.getState());
        }
        nbdev.draft?.onChange?.(applyHostDraft);
    }

    // Boot
    const params = new URLSearchParams(location.search);
    const initialTheme = params.get("theme") === "dark" ? "dark" : "light";
    const initialCase = params.get("case") && Object.hasOwn(window.CASES, params.get("case")) ? params.get("case") : "default";
    appState.theme = initialTheme;
    appState.preset = initialCase;
    appState.left = createLeftState(initialCase);
    document.querySelectorAll(".preset-btn").forEach((btn) => {
        btn.classList.toggle("is-active", btn.dataset.preset === initialCase);
    });
    applyTheme(initialTheme);
    syncIframeCase(initialCase);
    renderBoardChoice();
    renderLeftAll();
    initNbdevBridge();
    window.addEventListener("nbdev:sdk-ready", initNbdevBridge, {once: true});
})();
