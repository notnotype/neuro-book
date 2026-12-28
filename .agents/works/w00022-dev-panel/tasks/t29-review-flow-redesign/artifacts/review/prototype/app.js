/* ============================================================================
 * nbdev 评审流程自由设计原型（第 2 轮 · 所看即所问）
 * - 完整移植线上 marks-layout.ts 自动避让算法与 SVG 引线
 * - Bot 面板 6 道题全部“一景一问”长在画面旁，放大看图时题跟着人走
 * - 顶栏与底栏仅保留唯一一处“标注”；桌面核对单不压暗画布可对着看
 * - 支持 baseURI/search 深链与 postMessage 联动，供评审板同屏直嵌与 A/B 实景切换
 * ============================================================================ */
(() => {
    "use strict";

    // ---- Safe Storage (sandboxed srcdoc iframe blocks localStorage) ----
    const memStore = new Map();
    const store = {
        get(key) { try { return window.localStorage.getItem(key); } catch { return memStore.get(key) ?? null; } },
        set(key, val) { try { window.localStorage.setItem(key, val); } catch { memStore.set(key, val); } },
    };

    // ---- Parse Params from window.location.search OR document.baseURI (srcdoc safe!) ----
    function readInitialParams() {
        let raw = window.location.search || "";
        if (!raw && typeof document.baseURI === "string" && document.baseURI.includes("?")) {
            raw = document.baseURI.slice(document.baseURI.indexOf("?"));
        }
        return new URLSearchParams(raw);
    }
    const initParams = readInitialParams();

    // ---- Crisp Inline Lucide Icons ----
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
        "minimize": '<path d="M8 3v3a2 2 0 0 1-2 2H3"/><path d="M21 8h-3a2 2 0 0 1-2-2V3"/><path d="M3 16h3a2 2 0 0 1 2 2v3"/><path d="M16 21v-3a2 2 0 0 1 2-2h3"/>',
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
        "bell": '<path d="M6 8a6 6 0 0 1 12 0c0 7 3 9 3 9H3s3-2 3-9"/><path d="M10.3 21a1.94 1.94 0 0 0 3.4 0"/>',
        "list-checks": '<path d="m3 17 2 2 4-4"/><path d="m3 7 2 2 4-4"/><path d="M13 6h8"/><path d="M13 12h8"/><path d="M13 18h8"/>',
        "rotate-ccw": '<path d="M3 12a9 9 0 1 0 9-9 9.75 9.75 0 0 0-6.74 2.74L3 8"/><path d="M3 3v5h5"/>',
        "move-horizontal": '<polyline points="18 8 22 12 18 16"/><polyline points="6 8 2 12 6 16"/><line x1="2" x2="22" y1="12" y2="12"/>',
        "panel-right": '<rect width="18" height="18" x="3" y="3" rx="2"/><path d="M15 3v18"/>',
    };

    function icon(name) {
        return `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON_PATHS[name] || ""}</svg>`;
    }
    function hydrateIcons(root = document) {
        for (const el of root.querySelectorAll("[data-icon]")) el.innerHTML = icon(el.getAttribute("data-icon"));
    }
    function esc(str) {
        return String(str ?? "").replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
    }

    // =========================================================================
    // Port of Online marks-layout.ts (Exact Non-Overlapping Avoidance + Leaders)
    // =========================================================================
    function layoutMarkLabelsOnline(width, height, items, hasList = true, extraObstacles = []) {
        if (items.length === 0 || width <= 0 || height <= 0) return [];
        const EDGE_PAD = 3;
        const LABEL_GAP = 4;
        const LABEL_MARGIN = 3;
        const LEADER_THRESHOLD_PX = 14;
        const compactPenalty = hasList ? 65 : 220;

        const clamp = (v, min, max) => (max < min ? min : Math.min(max, Math.max(min, v)));
        const rectsOverlap = (a, b, m) => a.x < b.x + b.w + m && a.x + a.w + m > b.x && a.y < b.y + b.h + m && a.y + a.h + m > b.y;
        const interArea = (a, b) => {
            const x1 = Math.max(a.x, b.x), y1 = Math.max(a.y, b.y);
            const x2 = Math.min(a.x + a.w, b.x + b.w), y2 = Math.min(a.y + a.h, b.y + b.h);
            return x2 > x1 && y2 > y1 ? (x2 - x1) * (y2 - y1) : 0;
        };
        const rectDist = (a, b) => {
            const dx = Math.max(0, b.x - (a.x + a.w), a.x - (b.x + b.w));
            const dy = Math.max(0, b.y - (a.y + a.h), a.y - (b.y + b.h));
            return Math.hypot(dx, dy);
        };
        const computeLeader = (label, box) => {
            if (rectDist(label, box) < LEADER_THRESHOLD_PX) return null;
            const lcx = label.x + label.w / 2, lcy = label.y + label.h / 2;
            const tx = clamp(lcx, box.x, box.x + box.w), ty = clamp(lcy, box.y, box.y + box.h);
            const fx = clamp(tx, label.x, label.x + label.w), fy = clamp(ty, label.y, label.y + label.h);
            return { x1: Math.round(fx * 10) / 10, y1: Math.round(fy * 10) / 10, x2: Math.round(tx * 10) / 10, y2: Math.round(ty * 10) / 10 };
        };
        const genCands = (box, lw, lh) => {
            const maxX = Math.max(EDGE_PAD, width - lw - EDGE_PAD);
            const maxY = Math.max(EDGE_PAD, height - lh - EDGE_PAD);
            const raw = [
                [box.x, box.y - lh - LABEL_GAP],
                [box.x + box.w - lw, box.y - lh - LABEL_GAP],
                [box.x + (box.w - lw) / 2, box.y - lh - LABEL_GAP],
                [box.x, box.y + box.h + LABEL_GAP],
                [box.x + box.w - lw, box.y + box.h + LABEL_GAP],
                [box.x + (box.w - lw) / 2, box.y + box.h + LABEL_GAP],
                [box.x + box.w + LABEL_GAP, box.y + (box.h - lh) / 2],
                [box.x + box.w + LABEL_GAP, box.y],
                [box.x + box.w + LABEL_GAP, box.y + box.h - lh],
                [box.x - lw - LABEL_GAP, box.y + (box.h - lh) / 2],
                [box.x - lw - LABEL_GAP, box.y],
                [box.x - lw - LABEL_GAP, box.y + box.h - lh],
                [box.x + box.w + LABEL_GAP, box.y - lh - LABEL_GAP],
                [box.x - lw - LABEL_GAP, box.y - lh - LABEL_GAP],
                [box.x + box.w + LABEL_GAP, box.y + box.h + LABEL_GAP],
                [box.x - lw - LABEL_GAP, box.y + box.h + LABEL_GAP],
                [box.x, box.y - 2 * (lh + LABEL_GAP)],
                [box.x, box.y + box.h + lh + 2 * LABEL_GAP],
                [box.x + box.w - lw, box.y - 2 * (lh + LABEL_GAP)],
                [box.x + box.w - lw, box.y + box.h + lh + 2 * LABEL_GAP],
                [box.x + box.w - lw - 6, box.y + 6],
                [box.x + box.w - lw - 6, box.y + box.h - lh - 6],
                [box.x + 6, box.y + 6],
                [box.x + 6, box.y + box.h - lh - 6],
                [box.x + box.w - lw - 6, box.y + (box.h - lh) / 2],
            ];
            const seen = new Set();
            const out = [];
            for (const [rx, ry] of raw) {
                const x = Math.round(clamp(rx, EDGE_PAD, maxX));
                const y = Math.round(clamp(ry, EDGE_PAD, maxY));
                const k = `${x},${y}`;
                if (seen.has(k)) continue;
                seen.add(k);
                out.push({ x, y, w: lw, h: lh });
            }
            return out;
        };
        const spiralScan = (box, lw, lh, placed, margin, stepX, stepY, maxDist) => {
            const maxX = Math.max(EDGE_PAD, width - lw - EDGE_PAD);
            const maxY = Math.max(EDGE_PAD, height - lh - EDGE_PAD);
            const out = [];
            for (let y = EDGE_PAD; y <= maxY; y += stepY) {
                for (let x = EDGE_PAD; x <= maxX; x += stepX) {
                    const cand = { x, y, w: lw, h: lh };
                    if (maxDist < Infinity && rectDist(cand, box) > maxDist) continue;
                    if (placed.some(o => rectsOverlap(cand, o, margin))) continue;
                    out.push(cand);
                }
            }
            return out;
        };

        const order = items.map((item, idx) => ({ item, idx, area: Math.max(1, item.box.w * item.box.h) }))
            .sort((a, b) => a.area - b.area || a.idx - b.idx);
        const allBoxes = items.map(it => it.box);
        const placedRects = [...extraObstacles];
        const results = new Map();

        const score = (rect, item, ownIdx, compact) => {
            const labelArea = Math.max(1, rect.w * rect.h);
            const ownArea = Math.max(1, item.box.w * item.box.h);
            const ownOverlap = interArea(rect, item.box) / labelArea;
            const ownWeight = ownArea >= labelArea * 4.5 ? 38 : 420;
            let otherScore = 0;
            for (let i = 0; i < allBoxes.length; i++) {
                if (i === ownIdx) continue;
                const other = allBoxes[i];
                const inter = interArea(rect, other);
                if (inter > 0) {
                    const otherArea = Math.max(1, other.w * other.h);
                    otherScore += (inter / labelArea) * (otherArea > width * height * 0.35 ? 12 : 150);
                }
            }
            const dist = rectDist(rect, item.box);
            const narrowPen = !compact && hasList && rect.w > width * 0.58 ? 90 : 0;
            const alignBias = rect.y + rect.h <= item.box.y ? 0 : rect.x >= item.box.x + item.box.w ? 1 : 2.5;
            return ownOverlap * ownWeight + otherScore + dist * 2.2 + (compact ? compactPenalty : 0) + narrowPen + alignBias;
        };

        const pickBest = (item, ownIdx, margin) => {
            let best = null;
            const evalC = (rect, compact) => {
                if (placedRects.some(o => rectsOverlap(rect, o, margin))) return;
                const s = score(rect, item, ownIdx, compact);
                if (!best || s < best.score) best = { rect, compact, score: s };
            };
            const fullFits = item.fullWidth + EDGE_PAD * 2 <= width;
            const compactW = Math.min(item.compactWidth, Math.max(16, width - EDGE_PAD * 2));
            const lh = Math.min(item.height, Math.max(14, height - EDGE_PAD * 2));
            if (fullFits) for (const c of genCands(item.box, item.fullWidth, lh)) evalC(c, false);
            for (const c of genCands(item.box, compactW, lh)) evalC(c, true);
            if (!best || best.score > 180) {
                if (fullFits) for (const c of spiralScan(item.box, item.fullWidth, lh, placedRects, margin, 14, 10, 120)) evalC(c, false);
                for (const c of spiralScan(item.box, compactW, lh, placedRects, margin, 10, 8, Infinity)) evalC(c, true);
            }
            return best;
        };

        for (const { item, idx } of order) {
            let chosen = pickBest(item, idx, LABEL_MARGIN) || pickBest(item, idx, 0.5);
            if (!chosen) {
                const w = Math.min(item.compactWidth, Math.max(16, width - EDGE_PAD * 2));
                const h = Math.min(item.height, Math.max(14, height - EDGE_PAD * 2));
                chosen = { rect: { x: clamp(item.box.x, EDGE_PAD, width - w - EDGE_PAD), y: clamp(item.box.y, EDGE_PAD, height - h - EDGE_PAD), w, h }, compact: true };
            }
            placedRects.push(chosen.rect);
            results.set(item.id, {
                mark: item.mark,
                x: Math.round(chosen.rect.x * 10) / 10,
                y: Math.round(chosen.rect.y * 10) / 10,
                w: Math.round(chosen.rect.w * 10) / 10,
                h: Math.round(chosen.rect.h * 10) / 10,
                compact: chosen.compact,
                leader: computeLeader(chosen.rect, item.box),
            });
        }
        return items.map(it => results.get(it.id));
    }

    function estTextW(text) {
        let px = 0;
        for (const ch of text) px += ch.codePointAt(0) > 127 ? 12 : 6.8;
        return Math.ceil(px);
    }

    // ---- All 12 Real gap-board Figures & Sequential Marks Compilation ----
    const GAP_FIGURES = [
        { id: "why", title: "为什么总不如稿子好看", linkedQ: "name-place", left: { src: "img/why-draft.webp", caption: "定稿", marksKey: "why-draft" }, right: { src: "img/why-real.webp", caption: "真机", marksKey: "why-real" } },
        { id: "chat", title: "聊天", linkedQ: "make-delegate", left: { src: "img/chat.webp", caption: "定稿", marksKey: "chat" }, right: { src: "img/chat-real.webp", caption: "现在的真机", marksKey: null } },
        { id: "home", title: "主页", linkedQ: "tray", left: { src: "img/home.webp", caption: "定稿", marksKey: "home" }, right: { src: "img/home-real.webp", caption: "现在的真机", marksKey: null } },
        { id: "detail", title: "交办详情", linkedQ: "tray", left: { src: "img/detail.webp", caption: "定稿", marksKey: "detail" }, right: { src: "img/detail-real.webp", caption: "现在的真机", marksKey: null } },
        { id: "diff", title: "改稿确认，对着稿纸看", linkedQ: "narrow", left: { src: "img/diff.webp", caption: "定稿", marksKey: "diff" }, right: { src: "img/diff-real.webp", caption: "现在的真机", marksKey: null } },
        { id: "done", title: "批准以后", linkedQ: null, left: { src: "img/done.webp", caption: "定稿", marksKey: "done" }, right: { src: "img/done-real.webp", caption: "现在的真机", marksKey: null } },
        { id: "choice", title: "让你选", linkedQ: null, left: { src: "img/choice.webp", caption: "定稿", marksKey: "choice" }, right: { src: "img/choice-real.webp", caption: "现在的真机", marksKey: null } },
        { id: "canon", title: "设定批量入库", linkedQ: null, left: { src: "img/canon.webp", caption: "定稿", marksKey: "canon" }, right: { src: "img/canon-real.webp", caption: "现在的真机", marksKey: null } },
        { id: "memory", title: "记忆与文件", linkedQ: null, left: { src: "img/memory.webp", caption: "定稿", marksKey: "memory" }, right: { src: "img/memory-real.webp", caption: "现在的真机", marksKey: null } },
        { id: "settings", title: "Bot 设置", linkedQ: null, left: { src: "img/settings.webp", caption: "定稿", marksKey: "settings" }, right: { src: "img/settings-real.webp", caption: "现在的真机", marksKey: null } },
        { id: "sched", title: "定时提醒", linkedQ: null, left: { src: "img/sched.webp", caption: "定稿", marksKey: "sched" }, right: null },
        { id: "side", title: "左侧名单", linkedQ: "narrow", left: { src: "img/side.webp", caption: "定稿", marksKey: "side" }, right: { src: "img/side-real.webp", caption: "现在的真机", marksKey: null } },
    ];

    const MARK_CATEGORIES = [
        { id: "g", name: "绿", color: "#0b7a53", title: "做得到" },
        { id: "b", name: "蓝", color: "#1f56c4", title: "应用缺" },
        { id: "r", name: "红", color: "#c2203f", title: "没考虑好的" },
    ];

    function compileMarks() {
        const raw = window.__GAP_BOARD_MARKS || {};
        const counters = { g: 0, b: 0, r: 0 };
        let prevStart = { g: 0, b: 0, r: 0 };
        const byKey = {};
        const flatById = {};

        for (const fig of GAP_FIGURES) {
            for (const side of [fig.left, fig.right]) {
                if (!side || !side.marksKey) continue;
                const data = raw[side.marksKey];
                if (!data) continue;
                const isParallel = data.numbering === "parallel";
                const local = isParallel ? { ...prevStart } : { ...counters };
                if (!isParallel) prevStart = { ...counters };
                const catMap = Object.fromEntries((data.categories || []).map(c => [c.id, c]));
                byKey[side.marksKey] = (data.marks || []).map((m, idx) => {
                    local[m.category] = (local[m.category] || 0) + 1;
                    const cat = catMap[m.category] || MARK_CATEGORIES.find(c => c.id === m.category);
                    const key = `${cat ? cat.name : m.category}${local[m.category]}`;
                    const markId = `${side.marksKey}#${idx + 1}`;
                    const item = {
                        markId, key, categoryId: m.category, color: cat ? cat.color : "#2b5f7e",
                        box: m.box, label: m.label, reason: m.reason || "", suggestion: m.suggestion || "",
                        figureId: fig.id, figureTitle: fig.title, imgSrc: side.src, caption: side.caption,
                    };
                    flatById[markId] = item;
                    return item;
                });
                for (const cid of Object.keys(local)) counters[cid] = Math.max(counters[cid] || 0, local[cid]);
            }
        }
        return { byKey, flatById, counters, totalUnique: counters.g + counters.b + counters.r };
    }
    const MARKS = compileMarks();

    function buildGapGallery() {
        const gallery = [];
        for (const fig of GAP_FIGURES) {
            const leftIdx = gallery.length;
            const hasRight = Boolean(fig.right);
            gallery.push({
                id: `${fig.id}-left`, figureId: fig.id, linkedQ: fig.linkedQ,
                src: fig.left.src, title: `${fig.title} · ${fig.left.caption}`, caption: fig.left.caption,
                marksKey: fig.left.marksKey, comparePartnerIndex: hasRight ? leftIdx + 1 : null, compareRole: hasRight ? "left" : null,
            });
            if (fig.right) {
                gallery.push({
                    id: `${fig.id}-right`, figureId: fig.id, linkedQ: fig.linkedQ,
                    src: fig.right.src, title: `${fig.title} · ${fig.right.caption}`, caption: fig.right.caption,
                    marksKey: fig.right.marksKey, comparePartnerIndex: leftIdx, compareRole: "right",
                });
            }
        }
        return gallery;
    }
    const GAP_GALLERY = buildGapGallery();
    const gIdxOf = (id) => Math.max(0, GAP_GALLERY.findIndex(g => g.id === id));

    // ---- Board Data ----
    function createInitialBoards() {
        return {
            "gap-board": {
                id: "gap-board", workId: "w00076", taskId: "t07",
                title: "Bot 面板：融合清单与还原稿",
                versions: [2, 1], latestVersion: 2, viewingVersion: 2, state: "open",
                asker: { name: "w00076 UI 还原专项（Opus 5.6）", short: "claude a4205e85", active: true, pane: "w1:p12" },
                notifyState: "manual_only", adoption: "none",
                questions: [
                    {
                        id: "tray", num: 1, type: "single", required: false, since: 2, origin: "markup", onPage: true,
                        shortNav: "1 托盘看一件",
                        label: "托盘里的“看一件”拿掉，行吗",
                        desc: "主页和详情做好以后，输入框上的托盘再展开查一件就成了第二份。",
                        recommend: ["line"],
                        options: [
                            { value: "line", label: "拿掉，只留一行", desc: "“1 件等你 · 2 件在做”，点了进详情，返回回到原位。" },
                            { value: "keep", label: "留着，能就地看", desc: "不用离开聊天，但同一件活有两处能看能追问。" },
                        ],
                    },
                    {
                        id: "talk-while-waiting", num: 2, type: "single", required: false, since: 2, origin: "markup", onPage: true,
                        shortNav: "2 审批时发话",
                        label: "等你批准时，你说的话算不算拒绝",
                        desc: "现在审批挂着时发一句话会直接否掉它；改排队还是维持现状？",
                        recommend: ["queue"],
                        options: [
                            { value: "queue", label: "不算，先排队", desc: "等你批完再送到；点了“回复这张卡”，话才是对它说的。" },
                            { value: "reject", label: "维持现在，算拒绝", desc: "想改主意时少点一下，但随口一句也会把它否掉。" },
                        ],
                    },
                    {
                        id: "make-delegate", num: 3, type: "single", required: false, since: 2, origin: "markup", onPage: true,
                        shortNav: "3 立为交办入口",
                        label: "“立为交办”要几个入口",
                        desc: "输入框上的按钮和“已立为交办”卡，和上面“派出去的活”那一条重复。",
                        recommend: ["say"],
                        options: [
                            { value: "say", label: "按钮和卡都去掉", desc: "直接跟 Bot 说立成交办，聊天里那一条写交办名字。" },
                            { value: "button", label: "留按钮，去掉卡", desc: "第一次用的人看得见入口，输入框多一个常驻按钮。" },
                            { value: "both", label: "都留，照稿子", desc: "聊天里同一件活会有两条。" },
                        ],
                    },
                    {
                        id: "narrow", num: 4, type: "single", required: false, since: 2, origin: "markup", onPage: true,
                        shortNav: "4 右栏窄幅",
                        label: "右栏和浮动窗里长什么样",
                        desc: "稿子只画了整页，写作时面板常挂在三四百像素宽的右栏里。",
                        recommend: ["same"],
                        options: [
                            { value: "same", label: "同一套画面自己收窄", desc: "分区收图标、改稿对比变行内，对照用旁边编辑器，一起做。" },
                            { value: "page-first", label: "先只做整页", desc: "更快看到成品，这段时间右栏维持现在的样子。" },
                        ],
                    },
                    {
                        id: "name-place", num: 5, type: "single", required: false, since: 2, origin: "markup", onPage: true,
                        shortNav: "5 名字位置",
                        label: "Bot 的名字和头像写在哪",
                        desc: "工作台顶栏和面板头都写就会变成双层顶栏，选一处落位。",
                        recommend: ["panel"],
                        options: [
                            { value: "panel", label: "写在面板头", desc: "白纸第一行，无底色横线；工作台顶栏只留状态点。" },
                            { value: "workbench", label: "写在工作台顶栏", desc: "不改旧提案，但面板单独开在右栏时看不到是谁。" },
                        ],
                    },
                    {
                        id: "why-group", num: 6, type: "single", required: false, since: 2, origin: "markup", onPage: true,
                        shortNav: "6 外观 5 处",
                        label: "“为什么总不如稿子好看”这 5 处，照定稿重做行吗",
                        desc: "名字位置已在第 5 题；下面每一块都是定稿与真机 1:1 局部对照，哪处不行直接点右上角“不同意”。",
                        recommend: ["all-ok"],
                        options: [
                            { value: "all-ok", label: "这 5 处都照做", desc: "第 1 批直接按定稿样式重做。" },
                            { value: "need-edits", label: "有几处要改", desc: "我在下面对应那块点了“不同意”并写了改法。" },
                        ],
                    },
                    {
                        id: "chat-fixes", num: 7, type: "single", required: false, since: 2, origin: "markup", onPage: true,
                        shortNav: "7 聊天 4 处",
                        label: "聊天页这 4 处稿子没考虑好，这样改行吗",
                        desc: "对应聊天页里与真机冲突或漏画的 4 处，改法直接写在各自截图上方。",
                        recommend: ["all-ok"],
                        options: [
                            { value: "all-ok", label: "这 4 处都行", desc: "按图上写的改法处理。" },
                            { value: "need-edits", label: "有几处要改", desc: "已在对应那块写下意见。" },
                        ],
                    },
                    {
                        id: "start", num: 8, type: "single", required: false, since: 2, origin: "markup", onPage: true,
                        shortNav: "8 第 1 批开工",
                        label: "其余 5 屏 15 处也照改，第 1 批开工吗",
                        desc: "其余 5 屏要改的 15 处按屏排在下面；答完这题就全部看完了，底下只有不用看的记录。",
                        recommend: ["go"],
                        options: [
                            { value: "go", label: "开工", desc: "做完直接给真机截图与稿子并排核对。" },
                            { value: "wait", label: "先改清单", desc: "哪里要改，直接在对应那块点“不同意”写一句。" },
                        ],
                    },
                ],
                earlierQuestions: [
                    { id: "v1-scope", since: 1, label: "第 1 轮：本次还原是否包含旧版多栏设置页", answerText: "不包含，只做聊天与交办主链", answeredAt: "昨天 19:20", version: 1 },
                ],
                closedQuestions: [],
                answers: {},
                history: [],
                draft: { values: {}, comments: {}, commentOpen: {}, editing: {}, note: "", attachments: [], annotations: [] },
            },

            "fallback-board": {
                id: "fallback-board", workId: "w00066", taskId: "t19",
                title: "工作台快捷键与浮窗边界（页面里答不了时）",
                versions: [3, 2, 1], latestVersion: 3, viewingVersion: 3, state: "open",
                asker: { name: "w00066 工作台收口（Opus 5.6）", short: "claude 7c11e904", active: false, pane: "w2:p08", replacedBy: { name: "w00066 续接会话", short: "claude 99f0a21c", pane: "w2:p08" } },
                notifyState: "replaced", adoption: "none",
                questions: [
                    {
                        id: "ask-shortcut-conflict", num: 1, type: "single", required: true, since: 3, origin: "ask", onPage: false,
                        shortNav: "1 页外必答",
                        label: "全局搜索快捷键和浏览器地址栏撞车时怎么让位（页面里没有这题）",
                        desc: "Agent 用命令直接追加的必答题，页面正文里没有位置，自动在核对单置顶作答。",
                        recommend: ["ctrl-k"],
                        options: [
                            { value: "ctrl-k", label: "只保留 Ctrl+K 和斜杠 /", desc: "不抢 Ctrl+L，浏览器习惯保持原样。" },
                            { value: "override", label: "在画布聚焦时接管 Ctrl+L", desc: "更像桌面应用，但网页版容易误触。" },
                        ],
                    },
                    {
                        id: "broken-custom-picker", num: 2, type: "single", required: false, since: 3, origin: "markup", onPage: true, brokenCustomUi: true,
                        shortNav: "2 坏页面控件坏了",
                        label: "浮动窗最小化之后停靠在哪一侧",
                        desc: "此题的页面自定义交互卡片脚本报错，可一键切入核对单「全部题目」用宿主原生表单作答。",
                        recommend: ["right-edge"],
                        options: [
                            { value: "right-edge", label: "右缘呼吸停靠", desc: "靠近工具栏，不挡左侧目录树。" },
                            { value: "bottom-bar", label: "收进底部状态栏", desc: "与任务进度排在一行。" },
                        ],
                    },
                    {
                        id: "stale-window-mode", num: 3, type: "single", required: false, since: 2, origin: "markup", onPage: true,
                        shortNav: "3 答案作废",
                        stale: { version: 2, oldLabel: "独立模态框", reason: "v2 选的「独立模态框」已在 v3 移除，请重新选择。" },
                        label: "主题配色编辑器的打开方式",
                        desc: "改配色时需要一边看着正文纸面实时变化。",
                        recommend: ["floating"],
                        options: [
                            { value: "floating", label: "可拖动浮动窗", desc: "不遮挡背后正文，随时对照。" },
                            { value: "side-drawer", label: "右侧滑出面板", desc: "固定在右边，不挡主阅读区。" },
                        ],
                    },
                    {
                        id: "already-answered-esc", num: 4, type: "single", required: false, since: 2, origin: "markup", onPage: true,
                        shortNav: "4 已答改答",
                        label: "Esc 是否逐层关闭浮层与输入气泡",
                        desc: "v2 已有答复，支持直接改答或取消改答。",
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
                        answerId: "ans-fb-v2", version: 2, submittedAt: "昨天 16:40", by: "面板", summary: "答了 2 题 · 1 条标注",
                        note: "浮动窗拖起来顺手很多，再确认下快捷键不抢浏览器原生就行。",
                        values: { "already-answered-esc": "逐层关闭，最后归还焦点", "stale-window-mode": "独立模态框（v3 已作废）" },
                        annotations: [{ id: "hist-ann-1", markKey: null, excerpt: "浮窗页头拖拽热区", note: "标题栏空白处也要能拖，不只图标左侧", missing: false }],
                        attachments: [
                            { name: "本地参考图.png", src: "img/settings.webp", missing: false, caption: "整份备注" },
                            { name: "旧机器截图.png", src: null, missing: true, caption: "第 3 题" },
                        ],
                    },
                ],
                draft: {
                    values: {}, comments: {}, commentOpen: {}, editing: {}, note: "", attachments: [],
                    annotations: [{ id: "ann-missing-demo", markId: null, markKey: null, color: null, figureId: null, excerpt: "旧版悬浮工具条右上角折叠钮", box: null, note: "这个折叠图标在暗色下对比太弱，调亮一档", missing: true }],
                },
            },

            "adopted-board": {
                id: "adopted-board", workId: "w00076", taskId: "t05",
                title: "星璃对话与交办单首轮定稿",
                versions: [2, 1], latestVersion: 2, viewingVersion: 2, state: "open",
                asker: { name: "w00076 首轮还原（Opus 5.6）", short: "claude 3b81f02a", active: true, pane: "w1:p04" },
                notifyState: "delivered", adoption: "adopted", adoptedAt: "1 小时前", adoptedSummary: "已写入 t05 任务记录并完成确认",
                questions: [
                    {
                        id: "chat-bubble", num: 1, type: "single", required: false, since: 2, origin: "markup", onPage: true,
                        shortNav: "1 去气泡", label: "Bot 回复正文是否去掉外层气泡框", desc: "直接排在宣纸底上。", recommend: ["plain"],
                        options: [{ value: "plain", label: "直接排正文，不装气泡", desc: "留白更从容。" }, { value: "bubble", label: "保留浅灰对话气泡", desc: "偏传统聊天。" }],
                    },
                    {
                        id: "input-width", num: 2, type: "single", required: false, since: 2, origin: "markup", onPage: true,
                        shortNav: "2 输入框宽", label: "输入框宽度跟正文对齐还是铺满底边", desc: "大屏下铺满底边会拉得很长。", recommend: ["match"],
                        options: [{ value: "match", label: "和正文同宽居中", desc: "视线不左右跳。" }, { value: "full", label: "贴满面板底边", desc: "控件较分散。" }],
                    },
                ],
                earlierQuestions: [], closedQuestions: [],
                answers: {
                    "chat-bubble": { value: "plain", comment: "正文字体再大 0.5px 更舒服", attachments: [], version: 2, submittedAt: "2 小时前" },
                    "input-width": { value: "match", comment: "", attachments: [], version: 2, submittedAt: "2 小时前" },
                },
                history: [{
                    answerId: "ans-ad-v2", version: 2, submittedAt: "2 小时前", by: "面板", summary: "答了 2 题 · 1 条标注",
                    note: "整体气质很对，照这个方向推进下一批还原稿。",
                    values: { "chat-bubble": "直接排正文，不装气泡", "input-width": "和正文同宽居中" },
                    annotations: [{ id: "hist-ad-1", markKey: "绿1", excerpt: "主区是一张白纸，和左栏分开", note: "保持这个明度差，不要加重边线", missing: false }],
                    attachments: [],
                }],
                draft: { values: {}, comments: {}, commentOpen: {}, editing: {}, note: "", attachments: [], annotations: [] },
            },
        };
    }

    // ---- Deep-link Scene Setup ----
    const sceneParam = initParams.get("scene") || "";
    const initView = (initParams.get("view") === "home" || sceneParam === "home") ? "home" : "artifact";
    const initBoard = initParams.get("board") || "gap-board";
    const isEmbeddedScene = Boolean(sceneParam);

    const state = {
        appearance: initParams.get("theme") === "dark" ? "dark" : (store.get("nbdev_proto_theme") || "light"),
        view: initView,
        boardId: initBoard,
        navCollapsed: initView === "artifact" || isEmbeddedScene,
        navDrawerOpen: false,
        viewport: "auto",
        fullscreen: false,
        annotateMode: false,
        dockMinimized: false,
        sheetOpen: sceneParam === "sheet",
        sheetTab: "digest",
        hiddenCats: new Set(),
        hoveredMarkId: null,
        simulateOffline: false,
        submitting: false,
        submitError: null,
        lastReceipt: null,
        editingAnnId: null,
        editingAnnText: "",
        showSkippedQuestions: false,
        showRestWorks: false,
        showConflictDetail: false,
        searchQuery: "",
        // Per-question view mode switches (crop focus vs full figure)
        qViewMode: {
            "make-delegate": "focus", // "focus" | "full"
            "name-place": "focus",    // "focus" | "full"
            "tray": "compare",        // "compare" | "chat"
            "talk-while-waiting": "focus", // "focus" | "real"
        },
        q6RedScreen: "home",    // "home" | "detail" | "confirm" | "settings" | "mem"
        q6SeenScreens: new Set(["home"]),
        hoveredMarkKey: null,
        // Right review sheet visual treatment: "drawer" (宣纸贴边抽屉, recommended) vs "slip" (悬浮纸签卡片)
        sheetStyle: initParams.get("sstyle") === "slip" ? "slip" : "drawer",
        slipNoteOpen: false,
        homeShowRecent: true,
        boards: createInitialBoards(),
        lightbox: { open: false, index: 0, mode: "single", scale: 1, panX: 0, panY: 0, splitPct: 50, annotate: false, hideMarks: false, activeMarkIdx: 0 },
        activePopover: null,
        markPopover: null,
        markPopOpenedAt: 0,
        modal: null,
    };

    // Pre-populate realistic draft when opened directly in ?scene=sheet so reviewer immediately sees live digest!
    if (sceneParam === "sheet") {
        const gb = state.boards["gap-board"];
        gb.draft.values["tray"] = "line";
        gb.draft.comments["tray"] = "收成一行最干净，不和主页重复";
        gb.draft.values["make-delegate"] = "say";
        gb.draft.values["why-group"] = "all-ok";
        gb.draft.annotations.push(
            { id: "demo-ann-1", markId: "chat#7", markKey: "红2", color: "#c2203f", figureId: "chat-left", excerpt: "审批的叫法不对", box: MARKS.flatById["chat#7"]?.box || null, note: "外观照定稿，文案用应用的", missing: false },
            { id: "demo-ann-2", markId: "why-draft#4", markKey: "绿4", color: "#0b7a53", figureId: "why-left", excerpt: "只留名字和时间", box: MARKS.flatById["why-draft#4"]?.box || null, note: "名字旁留一个很淡的模型缩写，悬停看详情", missing: false }
        );
    }

    function applyAppearance(theme) {
        state.appearance = theme === "dark" ? "dark" : "light";
        document.documentElement.setAttribute("data-nb-appearance", state.appearance);
        store.set("nbdev_proto_theme", state.appearance);
    }
    applyAppearance(state.appearance);
    if (window.nbdev && typeof window.nbdev.onContextChange === "function") {
        if (window.nbdev.context?.theme) applyAppearance(window.nbdev.context.theme);
        window.nbdev.onContextChange((ctx) => { if (ctx?.theme) { applyAppearance(ctx.theme); renderTopbar(); } });
    }

    // Listen to parent Review Board live switch commands
    window.addEventListener("message", (ev) => {
        const msg = ev.data;
        if (!msg || typeof msg !== "object") return;
        if (msg.type === "proto:theme" && msg.theme) {
            applyAppearance(msg.theme);
            renderTopbar();
        } else if (msg.type === "proto:sstyle") {
            state.sheetStyle = msg.style === "slip" ? "slip" : "drawer";
            state.sheetOpen = true;
            renderSheet();
        } else if (msg.type === "proto:scene" && msg.scene) {
            state.view = msg.scene === "home" ? "home" : "artifact";
            state.boardId = msg.boardId || "gap-board";
            state.sheetOpen = msg.scene === "sheet";
            state.lightbox.open = false;
            renderAll();
            if (msg.scene === "why-group" || msg.scene === "group-why") jumpToQuestion("why-group", true);
            else if (msg.scene === "chat-fixes") jumpToQuestion("chat-fixes", true);
            else if (msg.scene === "q1") jumpToQuestion("tray", true);
            else if (msg.scene === "q3") jumpToQuestion("make-delegate", true);
            else if (msg.scene === "q8" || msg.scene === "start") jumpToQuestion("start", true);
            else if (msg.scene === "sheet") jumpToQuestion("why-group", true);
            else if (msg.scene === "lightbox") {
                state.lightbox = { ...state.lightbox, open: true, index: gIdxOf("why-left"), scale: 1, panX: 0, panY: 0, annotate: false, activeMarkIdx: 0 };
                renderLightbox();
            }
        } else if (msg.type === "proto:board" && msg.boardId) {
            openBoard(msg.boardId, false);
        }
    });

    // ---- Board Helpers ----
    function currentBoard() { return state.boards[state.boardId] || state.boards["gap-board"]; }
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
        const fallbackCount =
            askOnlyPending.filter(q => !d.values[q.id]).length +
            stalePending.filter(q => !d.values[q.id]).length +
            brokenPending.filter(q => !d.values[q.id]).length +
            missingAnns.length;
        return { pendingQs, answeredQs, askOnlyPending, stalePending, brokenPending, chosenIds, requiredMissing, missingAnns, hasNote, annCount: d.annotations.length, imgCount: d.attachments.length, totalChanges, canSkipAll, fallbackCount };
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
        setTimeout(() => { el.style.opacity = "0"; el.style.transition = "opacity 160ms ease"; setTimeout(() => el.remove(), 180); }, 2600);
    }

    // ---- Master Render ----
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
            btn.classList.toggle("is-active", state.view === "artifact" && state.boardId === btn.getAttribute("data-board"));
        }
        const el76 = document.getElementById("nav-w76-count");
        const el66 = document.getElementById("nav-w66-count");
        if (el76) el76.textContent = boardStats(state.boards["gap-board"]).pendingQs.length || "";
        if (el66) el66.textContent = boardStats(state.boards["fallback-board"]).pendingQs.length || "";
    }

    function renderTopbar() {
        const bar = document.getElementById("topbar");
        const isNarrow = window.innerWidth < 1024;
        const showNavBtn = isNarrow || state.navCollapsed;

        if (state.view === "home") {
            bar.innerHTML = `
                <div class="topbar-left">
                    ${showNavBtn ? `<button type="button" class="icon-btn" data-action="toggle-nav" aria-label="展开导航">${icon(isNarrow ? "menu" : "panel-left-open")}</button>` : ""}
                    <label class="home-search-box">
                        ${icon("search")}
                        <input type="search" id="home-search-input" value="${esc(state.searchQuery)}" placeholder="搜 Work、产物、题目或文件（/）" aria-label="搜索">
                    </label>
                </div>
                <div class="topbar-right">
                    <button type="button" class="icon-btn" data-action="open-popover" data-pop="status" aria-label="面板状态">
                        <span class="status-dot ${state.simulateOffline ? "danger" : "ok"}"></span>
                    </button>
                    <button type="button" class="icon-btn" data-action="toggle-theme" aria-label="切换明暗主题">
                        ${icon(state.appearance === "dark" ? "sun" : "moon")}
                    </button>
                </div>
            `;
            bar.querySelector("#home-search-input")?.addEventListener("input", (e) => { state.searchQuery = e.target.value; renderHome(); });
            return;
        }

        const board = currentBoard();
        const pendingBoardsCount = Object.values(state.boards).filter(b => b.state === "open" && boardStats(b).pendingQs.length > 0 && b.adoption === "none").length;

        // Topbar stays lean: NO duplicate "标注" button (Annotate lives ONLY in the bottom Review Dock!)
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
                    ${board.viewingVersion !== board.latestVersion ? "· 只读" : ""}
                    ${icon("chevron-down")}
                </button>
                ${board.state === "closed" ? `<span class="inline-tag neutral">已关闭</span>` : ""}
                ${board.adoption === "adopted" ? `<span class="inline-tag success hide-mobile">已采纳</span>` : board.adoption === "waiting" ? `<span class="inline-tag warn hide-mobile">待采纳</span>` : ""}
            </div>
            <div class="topbar-right">
                <button type="button" class="icon-btn hide-mobile ${state.viewport !== "auto" || state.fullscreen ? "is-active" : ""}" data-action="open-popover" data-pop="viewport" aria-label="看法宽度与全屏" title="看法宽度与全屏">
                    ${icon(state.viewport === "390" ? "smartphone" : "monitor")}
                </button>
                <button type="button" class="icon-btn" data-action="open-popover" data-pop="more" aria-label="更多操作" title="更多操作">
                    ${icon("ellipsis")}
                </button>
                <div class="topbar-sep hide-mobile"></div>
                <button type="button" class="icon-btn" data-action="toggle-theme" aria-label="切换明暗主题" title="${state.appearance === "dark" ? "切到宣纸白" : "切到纸墨夜"}">
                    ${icon(state.appearance === "dark" ? "sun" : "moon")}
                </button>
            </div>
        `;
    }

    // ---- Home View ----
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
                <section class="home-section" aria-labelledby="home-waiting-h">
                    <div class="section-head">
                        <h1 id="home-waiting-h" class="section-title">等你拍板 <span class="section-count num">${waitingBoards.length}</span></h1>
                    </div>
                    ${needsNotifyAttention.length > 0 ? `
                        <div class="alert-strip">
                            <div class="alert-strip-left">${icon("bell")}<span><strong>w00066 / t19</strong> 原提问会话已更换，上次答复未触达</span></div>
                            <button type="button" class="btn btn-sm btn-secondary" data-action="open-replaced-modal" data-board="fallback-board">发给新会话</button>
                        </div>
                    ` : ""}
                    <div class="paper-list">
                        ${waitingBoards.length === 0 ? `<div style="padding:26px;text-align:center;color:var(--text-muted);font-size:13.5px">当前没有等你拍板的评审</div>` : waitingBoards.map(b => {
                            const s = boardStats(b);
                            const preview = s.pendingQs.slice(0, 3).map(qu => qu.label).join("；") + (s.pendingQs.length > 3 ? ` 等 ${s.pendingQs.length} 道` : "");
                            const hasDraft = s.totalChanges > 0;
                            const extraBadge = s.requiredMissing.length > 0 ? `<span class="inline-tag danger">必答 ${s.requiredMissing.length}</span>` : "";
                            return `
                                <div class="inbox-row" data-action="open-board" data-board="${b.id}" tabindex="0" role="button">
                                    <div class="inbox-row-main">
                                        <div class="inbox-row-title-line">
                                            <span class="status-dot ${hasDraft ? "accent" : "warn"}"></span>
                                            <span class="inbox-row-title">${esc(b.title)}</span>
                                            <span class="inline-tag ${hasDraft ? "accent" : "warn"} num">${hasDraft ? `草稿 · 已动 ${s.totalChanges} 项` : `待答 ${s.pendingQs.length}`}</span>
                                            ${extraBadge}
                                        </div>
                                        <div class="inbox-row-preview">${esc(preview)}</div>
                                        <div class="inbox-row-meta">
                                            <span class="num">${esc(b.workId)} / ${esc(b.taskId)} · v${b.latestVersion}</span>
                                            ${b.id === "gap-board" ? `<span class="num">${MARKS.totalUnique} 处图上标注</span>` : ""}
                                            <span class="meta-agent"><span class="status-dot ${b.asker.active ? "ok" : "warn"}"></span>${esc(b.asker.name)}${b.asker.active ? "" : "（会话已退）"}</span>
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

                ${state.homeShowRecent ? `
                <section class="home-section" aria-labelledby="home-recent-h">
                    <div class="section-head">
                        <h2 id="home-recent-h" class="section-title">最近交过 <span class="section-count num">${recentSubmitted.length}</span></h2>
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
                ` : ""}

                <section class="home-section">
                    <div class="section-head">
                        <h2 class="section-title">在动的 Work <span class="section-count num">2</span></h2>
                        <button type="button" class="btn btn-sm btn-ghost" data-action="toggle-conflict-demo">
                            <span class="status-dot danger"></span> 撞号监控：1 处
                        </button>
                    </div>
                    ${state.showConflictDetail ? `
                        <div class="paper-list" style="padding:12px 16px;display:flex;flex-direction:column;gap:6px">
                            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
                                <span style="font-weight:600;color:var(--status-danger);display:inline-flex;align-items:center;gap:6px">${icon("alert-triangle")} 撞号 t09（正在发生）</span>
                                <button type="button" class="btn btn-sm btn-ghost" data-action="toggle-conflict-demo">收起</button>
                            </div>
                            <div style="font-size:13px;color:var(--text-secondary)">2 个名字用了同一个号：<code>t09-panel-readonly</code>（主工作区）、<code>t09-canvas-draft</code>（worktree w22-t09）</div>
                        </div>
                    ` : ""}
                    <div class="works-grid">
                        <article class="work-card" data-action="open-board" data-board="gap-board" style="cursor:pointer">
                            <div class="work-card-head"><span class="status-dot accent"></span><span class="work-id">w00076</span><span class="work-title">UI 还原与交互升级</span></div>
                            <p class="work-goal">对齐自由设计定稿与真机实现，完成 Bot 面板、交办单与改稿确认全链还原。</p>
                            <div class="work-bar"><div class="work-bar-fill" style="width:68%"></div></div>
                            <div class="work-foot"><span>Opus 5.6 · 正在 t07</span><span class="num">昨天更新</span></div>
                        </article>
                        <article class="work-card" data-action="open-board" data-board="fallback-board" style="cursor:pointer">
                            <div class="work-card-head"><span class="status-dot warn"></span><span class="work-id">w00066</span><span class="work-title">工作台收口与浮窗边界</span></div>
                            <p class="work-goal">统一快捷键、浮动窗停靠与 Esc 逐层退场行为，解决旧版选卡失效与跨版本作废场景。</p>
                            <div class="work-bar"><div class="work-bar-fill" style="width:82%"></div></div>
                            <div class="work-foot"><span>会话已更换 · 待续接</span><span class="num">今天更新</span></div>
                        </article>
                    </div>
                    <div>
                        <button type="button" class="btn btn-sm btn-ghost" data-action="toggle-rest-works">
                            ${icon(state.showRestWorks ? "chevron-down" : "chevron-right")} 其余 2 个 Work
                        </button>
                        ${state.showRestWorks ? `
                            <div class="works-grid" style="margin-top:8px;opacity:0.78">
                                <article class="work-card"><div class="work-card-head"><span class="status-dot ok"></span><span class="work-id">w00059</span><span class="work-title">Markdown 方言纯 TS 底座</span></div><p class="work-goal">抽离零 DOM 依赖的方言解析与字数统计核。</p><div class="work-foot"><span>已完成</span><span class="num">18 天前</span></div></article>
                                <article class="work-card"><div class="work-card-head"><span class="status-dot ok"></span><span class="work-id">w00039</span><span class="work-title">作者视角世界引擎内核</span></div><p class="work-goal">剧情条目、修订与时间线约束查询底座。</p><div class="work-foot"><span>已完成</span><span class="num">34 天前</span></div></article>
                            </div>
                        ` : ""}
                    </div>
                </section>
            </div>
        `;
    }

    // ---- Canvas View (WYSIWA: Every Question Paired with its Exact Visual Evidence!) ----
    function renderCanvas() {
        const board = currentBoard();
        const wrap = document.getElementById("canvas-frame-wrap");
        wrap.className = "canvas-frame-wrap" + (state.viewport === "1440" ? " viewport-1440" : state.viewport === "390" ? " viewport-390" : "");

        const scroll = document.getElementById("canvas-scroll");
        const prevTop = scroll.scrollTop;
        scroll.classList.toggle("is-annotating", state.annotateMode);

        if (board.id === "gap-board") scroll.innerHTML = renderGapBoardWysiwa(board);
        else if (board.id === "fallback-board") scroll.innerHTML = renderFallbackBoardWysiwa(board);
        else scroll.innerHTML = renderAdoptedBoardHtml(board);

        scroll.scrollTop = prevTop;
        layoutAllFigureOverlays();
    }

    // ---- Shared Right Decision Card inside each WYSIWA Scene ----
    function renderDecisionCard(board, q, nextQId) {
        const d = board.draft;
        const ro = isReadOnly(board);
        const answered = board.answers[q.id];
        const isEditing = Boolean(d.editing[q.id]);
        const selectedVal = d.values[q.id];
        const isDone = Boolean(answered && !isEditing) || selectedVal !== undefined;

        if (answered && !isEditing) {
            return `
                <aside class="scene-decision" aria-label="第 ${q.num} 题">
                    <div class="dec-head">
                        <span class="dec-step">第 ${q.num} 题 / 共 ${board.questions.length} 题</span>
                        <span class="inline-tag success">v${answered.version} 已答</span>
                    </div>
                    <h2 class="dec-title">${esc(q.label)}</h2>
                    <div class="q-answered-bar">
                        <div>
                            <strong>${esc(optionLabel(q, answered.value))}</strong>
                            <div style="color:var(--text-muted);font-size:12px;margin-top:2px">${esc(answered.submittedAt)}${answered.comment ? ` · ${esc(answered.comment)}` : ""}</div>
                        </div>
                        ${!ro ? `<button type="button" class="btn btn-sm btn-secondary" data-action="start-edit-q" data-qid="${q.id}">${icon("pencil")} 改答</button>` : ""}
                    </div>
                    ${nextQId ? `<button type="button" class="btn btn-sm btn-ghost" style="align-self:flex-end" data-action="jump-q" data-qid="${nextQId}">下一题 ${icon("arrow-down")}</button>` : ""}
                </aside>
            `;
        }

        if (q.brokenCustomUi) {
            return `
                <aside class="scene-decision" aria-label="第 ${q.num} 题">
                    <div class="dec-head">
                        <span class="dec-step">第 ${q.num} 题 / 共 ${board.questions.length} 题</span>
                        ${selectedVal ? `<span class="inline-tag accent">已选：${esc(optionLabel(q, selectedVal))}</span>` : `<span class="inline-tag danger">页内控件异常</span>`}
                    </div>
                    <h2 class="dec-title">${esc(q.label)}</h2>
                    <p class="dec-desc">${esc(q.desc)}</p>
                    <div class="q-broken-card">
                        <div class="q-broken-msg">${icon("alert-triangle")}<span>此题页面自绘选卡脚本报错，无法在画布里点选。</span></div>
                        <button type="button" class="btn btn-sm btn-primary" data-action="open-fallback-q" data-qid="${q.id}">在核对单里答</button>
                    </div>
                </aside>
            `;
        }

        const commentText = d.comments[q.id] || "";
        const commentOpen = Boolean(d.commentOpen[q.id]) || selectedVal === "__other__" || commentText.trim() !== "";
        const qAtts = d.attachments.filter(a => a.questionId === q.id);
        const canClear = selectedVal !== undefined || commentText.trim() !== "" || qAtts.length > 0;

        return `
            <aside class="scene-decision" aria-label="第 ${q.num} 题">
                <div class="dec-head">
                    <span class="dec-step">第 ${q.num} 题 / 共 ${board.questions.length} 题</span>
                    <div style="display:flex;gap:5px;align-items:center">
                        ${q.required ? `<span class="inline-tag danger">必答</span>` : ""}
                        ${isEditing ? `<span class="inline-tag accent">改答中</span>` : isDone ? `<span class="inline-tag accent">已选</span>` : ""}
                    </div>
                </div>
                <h2 class="dec-title">${esc(q.label)}</h2>
                <p class="dec-desc">${esc(q.desc)}</p>

                ${q.stale && !selectedVal ? `<div class="q-stale-banner">${icon("alert-triangle")}<span>${esc(q.stale.reason)}</span></div>` : ""}

                <div class="q-options" role="radiogroup" aria-label="${esc(q.label)}">
                    ${q.options.map(opt => {
                        const isSel = selectedVal === opt.value;
                        const isRec = (q.recommend || []).includes(opt.value);
                        return `
                            <button type="button" class="q-opt ${isSel ? "is-selected" : ""} ${ro ? "is-disabled" : ""}" role="radio" aria-checked="${isSel}" ${ro ? "disabled" : ""} data-action="pick-opt" data-qid="${q.id}" data-val="${esc(opt.value)}">
                                <span class="q-radio" aria-hidden="true"></span>
                                <span class="q-opt-body">
                                    <span class="q-opt-title"><span>${esc(opt.label)}</span>${isRec ? `<span class="inline-tag accent">推荐</span>` : ""}</span>
                                    ${opt.desc ? `<p class="q-opt-sub">${esc(opt.desc)}</p>` : ""}
                                </span>
                            </button>
                        `;
                    }).join("")}
                </div>

                ${commentOpen ? `
                    <textarea class="field-textarea" rows="2" ${ro ? "disabled" : ""} data-q-comment="${q.id}" placeholder="${selectedVal === "__other__" ? "写下你的其他方案" : "补充一句理由（可选）"}">${esc(commentText)}</textarea>
                ` : ""}

                ${qAtts.length > 0 ? `
                    <div class="attach-strip">
                        ${qAtts.map(a => `<div class="attach-tile"><img src="${esc(a.src)}" alt="${esc(a.name)}">${!ro ? `<button type="button" class="attach-rm" data-action="remove-att" data-att-id="${a.id}" aria-label="移除">×</button>` : ""}</div>`).join("")}
                    </div>
                ` : ""}

                <div class="dec-tools">
                    <div class="dec-tools-left">
                        <button type="button" class="btn btn-sm ${selectedVal === "__other__" ? "btn-secondary" : "btn-ghost"}" ${ro ? "disabled" : ""} data-action="pick-opt" data-qid="${q.id}" data-val="__other__">其他</button>
                        ${!commentOpen ? `<button type="button" class="btn btn-sm btn-ghost" ${ro ? "disabled" : ""} data-action="open-q-comment" data-qid="${q.id}">${icon("message-plus")} 说明</button>` : ""}
                        <button type="button" class="btn btn-sm btn-ghost" ${ro ? "disabled" : ""} data-action="attach-sample" data-qid="${q.id}">${icon("image")} 附图</button>
                        ${isEditing ? `<button type="button" class="btn btn-sm btn-ghost" data-action="cancel-edit-q" data-qid="${q.id}">取消改答</button>` : ""}
                        ${!isEditing && canClear ? `<button type="button" class="btn btn-sm btn-ghost" ${ro ? "disabled" : ""} data-action="clear-q" data-qid="${q.id}">清除</button>` : ""}
                    </div>
                    ${nextQId ? `
                        <button type="button" class="btn btn-sm ${isDone ? "btn-primary" : "btn-ghost"}" data-action="jump-q" data-qid="${nextQId}">
                            下一题 ${icon("arrow-down")}
                        </button>
                    ` : `
                        <button type="button" class="btn btn-sm ${isDone ? "btn-primary" : "btn-secondary"}" data-action="open-sheet" data-tab="digest">
                            核对并提交
                        </button>
                    `}
                </div>
            </aside>
        `;
    }

    // ---- Ultra-Compact Single-Row Question Ribbon (~62px, leaves full-width 1384px for readable visuals!) ----
    function renderQuestionRibbon(board, q, nextQId) {
        const d = board.draft;
        const ro = isReadOnly(board);
        const answered = board.answers[q.id];
        const isEditing = Boolean(d.editing[q.id]);
        const selectedVal = d.values[q.id];
        const isDone = Boolean(answered && !isEditing) || selectedVal !== undefined;

        if (answered && !isEditing) {
            return `
                <div class="q-ribbon" role="region" aria-label="第 ${q.num} 题">
                    <div class="q-ribbon-head">
                        <div class="q-ribbon-title-row">
                            <span class="q-badge-pill is-done">Q${q.num}</span>
                            <h2 class="q-ribbon-title">${esc(q.label)}</h2>
                        </div>
                        <p class="q-ribbon-sub">v${answered.version} 已答 · ${esc(optionLabel(q, answered.value))}${answered.comment ? ` · ${esc(answered.comment)}` : ""}</p>
                    </div>
                    <div></div>
                    <div class="q-ribbon-actions">
                        ${!ro ? `<button type="button" class="btn btn-sm btn-secondary" data-action="start-edit-q" data-qid="${q.id}">${icon("pencil")} 改答</button>` : ""}
                        ${nextQId ? `<button type="button" class="btn btn-sm btn-ghost" data-action="jump-q" data-qid="${nextQId}">下一题 ${icon("arrow-down")}</button>` : ""}
                    </div>
                </div>
            `;
        }

        const commentText = d.comments[q.id] || "";
        const commentOpen = Boolean(d.commentOpen[q.id]) || selectedVal === "__other__" || commentText.trim() !== "";
        const qAtts = d.attachments.filter(a => a.questionId === q.id);
        const canClear = selectedVal !== undefined || commentText.trim() !== "" || qAtts.length > 0;

        return `
            <div class="q-ribbon" role="region" aria-label="第 ${q.num} 题">
                <div class="q-ribbon-head">
                    <div class="q-ribbon-title-row">
                        <span class="q-badge-pill ${isDone ? "is-done" : ""}">Q${q.num}</span>
                        <h2 class="q-ribbon-title">${esc(q.label)}</h2>
                    </div>
                    <p class="q-ribbon-sub" title="${esc(q.desc)}">${esc(q.desc)}</p>
                </div>

                <div class="q-ribbon-opts" role="radiogroup" aria-label="${esc(q.label)}">
                    ${q.options.map(opt => {
                        const isSel = selectedVal === opt.value;
                        const isRec = (q.recommend || []).includes(opt.value);
                        return `
                            <button type="button" class="q-ribbon-opt ${isSel ? "is-selected" : ""} ${ro ? "is-disabled" : ""}" role="radio" aria-checked="${isSel}" ${ro ? "disabled" : ""} data-action="pick-opt" data-qid="${q.id}" data-val="${esc(opt.value)}">
                                <span class="q-radio" aria-hidden="true"></span>
                                <span class="q-opt-body">
                                    <span class="q-opt-title"><span>${esc(opt.label)}</span>${isRec ? `<span class="inline-tag accent">推荐</span>` : ""}</span>
                                    ${opt.desc ? `<p class="q-opt-sub" title="${esc(opt.desc)}">${esc(opt.desc)}</p>` : ""}
                                </span>
                            </button>
                        `;
                    }).join("")}
                </div>

                <div class="q-ribbon-actions">
                    <button type="button" class="icon-btn icon-btn-sm ${commentOpen ? "is-active" : ""}" ${ro ? "disabled" : ""} data-action="open-q-comment" data-qid="${q.id}" title="补一句说明">${icon("message-plus")}</button>
                    <button type="button" class="icon-btn icon-btn-sm" ${ro ? "disabled" : ""} data-action="attach-sample" data-qid="${q.id}" title="附参考图">${icon("image")}</button>
                    ${canClear ? `<button type="button" class="icon-btn icon-btn-sm" ${ro ? "disabled" : ""} data-action="clear-q" data-qid="${q.id}" title="清除本题">${icon("x")}</button>` : ""}
                    ${nextQId ? `
                        <button type="button" class="btn btn-sm ${isDone ? "btn-primary" : "btn-secondary"}" data-action="jump-q" data-qid="${nextQId}">
                            下一题 ${icon("arrow-down")}
                        </button>
                    ` : `
                        <button type="button" class="btn btn-sm ${isDone ? "btn-primary" : "btn-secondary"}" data-action="open-sheet" data-tab="digest">
                            核对提交
                        </button>
                    `}
                </div>

                ${(commentOpen || qAtts.length > 0) ? `
                    <div class="q-ribbon-extra">
                        ${commentOpen ? `<textarea class="field-textarea" rows="1" ${ro ? "disabled" : ""} data-q-comment="${q.id}" placeholder="${selectedVal === "__other__" ? "写下你的其他方案" : "补一句理由（可选）"}">${esc(commentText)}</textarea>` : ""}
                        <button type="button" class="btn btn-sm ${selectedVal === "__other__" ? "btn-secondary" : "btn-ghost"}" ${ro ? "disabled" : ""} data-action="pick-opt" data-qid="${q.id}" data-val="__other__">选“其他”</button>
                        ${isEditing ? `<button type="button" class="btn btn-sm btn-ghost" data-action="cancel-edit-q" data-qid="${q.id}">取消改答</button>` : ""}
                        ${qAtts.map(a => `<div class="attach-tile" style="width:44px;height:32px"><img src="${esc(a.src)}" alt="${esc(a.name)}" data-nbdev-no-zoom>${!ro ? `<button type="button" class="attach-rm" data-action="remove-att" data-att-id="${a.id}" aria-label="移除">×</button>` : ""}</div>`).join("")}
                    </div>
                ` : ""}
            </div>
        `;
    }

    // ---- Render Round 3 WYSIWA Scenes (Compact Ribbon + Full-Width Direct Text↔Crop Cards, >=11px Text!) ----
    function renderGapBoardWysiwa(board) {
        const qs = board.questions;
        const d = board.draft;
        const qDone = (id) => Boolean(board.answers[id] || d.values[id]);

        const navHtml = `
            <nav class="board-nav" aria-label="逐题目录">
                ${qs.map(q => `
                    <button type="button" class="${qDone(q.id) ? "is-answered" : ""}" data-action="jump-q" data-qid="${q.id}">
                        <span class="status-dot ${qDone(q.id) ? "accent" : "warn"}"></span>
                        <span>${esc(q.shortNav)}</span>
                    </button>
                `).join("")}
            </nav>
        `;

        // Pure pixel-accurate cropped image viewport (ZERO floating number pills covering screenshot text!)
        const cropImg = ({ stageId, src, natW, natH, logicalW = 1440, crop, lbIdx, title, callouts = [] }) => {
            const [x0, y0, dx, dy] = crop;
            const aspect = ((natW * dx) / (natH * dy)).toFixed(4);
            const canvasW = (10000 / dx).toFixed(4);
            const canvasH = (10000 / dy).toFixed(4);
            const canvasL = ((-x0 * 100) / dx).toFixed(4);
            const canvasT = ((-y0 * 100) / dy).toFixed(4);
            const userBoxes = d.annotations.filter(a => a.figureId === stageId && a.box && !a.markId);
            const calloutHtml = callouts.map(c => {
                const cx = ((c.box.x - x0) / dx) * 100;
                const cy = ((c.box.y - y0) / dy) * 100;
                const cw = (c.box.w / dx) * 100;
                const ch = (c.box.h / dy) * 100;
                return `<div class="crop-callout" style="left:${cx}%;top:${cy}%;width:${cw}%;height:${ch}%"><span class="crop-callout-tag">${esc(c.text)}</span></div>`;
            }).join("");

            return `
                <div class="crop-viewport" style="aspect-ratio:${aspect}" data-nbdev-no-zoom data-fig-stage="${stageId}" data-lb-idx="${lbIdx}" data-fig-title="${esc(title)}" data-logical-w="${logicalW}" data-crop-dx="${dx}">
                    <div class="crop-canvas" style="width:${canvasW}%;height:${canvasH}%;left:${canvasL}%;top:${canvasT}%">
                        <img src="${esc(src)}" alt="${esc(title)}" draggable="false" data-nbdev-no-zoom>
                    </div>
                    ${calloutHtml}
                    ${userBoxes.map((ann, idx) => `
                        <div class="user-box" data-user-box="${ann.id}" style="left:${ann.box.x}%;top:${ann.box.y}%;width:${ann.box.w}%;height:${ann.box.h}%"></div>
                        <button type="button" class="user-pin num" data-action="edit-ann-pop" data-ann-id="${ann.id}" style="left:${ann.box.x}%;top:max(4px, calc(${ann.box.y}% - 24px))">#${idx + 1}</button>
                    `).join("")}
                </div>
            `;
        };

        // Direct Pair Card: Draft vs Real side-by-side, text directly on top of EACH crop (ZERO number lookup!)
        const pairCardSplit = ({ markId, draftTitle, realTitle, draftCrop, realCrop, leftTag = "定稿", rightTag = "真机" }) => {
            const rep = markId ? d.annotations.find(a => a.markId === markId) : null;
            return `
                <article class="pair-card ${rep ? "is-objected" : ""}">
                    <div class="pair-head-split">
                        <div class="pair-head-half">
                            <span class="pair-head-label">
                                <span class="pair-tag is-draft">${esc(leftTag)}</span>
                                <span class="pair-text" title="${esc(draftTitle)}">${esc(draftTitle)}</span>
                            </span>
                        </div>
                        <div class="pair-head-half">
                            <span class="pair-head-label">
                                <span class="pair-tag is-real">${esc(rightTag)}</span>
                                <span class="pair-text-muted" title="${esc(realTitle)}">${esc(realTitle)}</span>
                            </span>
                            ${markId ? `<button type="button" class="group-obj-btn ${rep ? "is-objected" : ""}" data-action="open-mark-pop" data-mark-id="${esc(markId)}">${rep ? "已写意见" : "不同意"}</button>` : ""}
                        </div>
                    </div>
                    <div class="pair-imgs-split">
                        ${cropImg(draftCrop)}
                        ${cropImg(realCrop)}
                    </div>
                    ${rep ? `<div class="pair-user-note"><span>你的意见：${esc(rep.note)}</span><button type="button" class="btn btn-sm btn-ghost" style="height:22px;padding:0 6px" data-action="open-mark-pop" data-mark-id="${esc(markId)}">修改</button></div>` : ""}
                </article>
            `;
        };

        // Direct Single Crop Card: 1-line title + action directly above its own magnified crop!
        const pairCardSingle = ({ markId, tag = "改法", tagClass = "is-fix", title, actionText, cropCfg }) => {
            const rep = markId ? d.annotations.find(a => a.markId === markId) : null;
            return `
                <article class="pair-card ${rep ? "is-objected" : ""}">
                    <div class="pair-head-single">
                        <div class="pair-head-single-main">
                            <span class="pair-tag ${tagClass}">${esc(tag)}</span>
                            <span class="pair-text" title="${esc(title)}">${esc(title)}</span>
                            ${actionText ? `<span class="pair-act-line" title="${esc(actionText)}">→ ${esc(actionText)}</span>` : ""}
                        </div>
                        ${markId ? `<button type="button" class="group-obj-btn ${rep ? "is-objected" : ""}" data-action="open-mark-pop" data-mark-id="${esc(markId)}">${rep ? "已写意见" : "不同意"}</button>` : ""}
                    </div>
                    ${cropImg(cropCfg)}
                    ${rep ? `<div class="pair-user-note"><span>你的意见：${esc(rep.note)}</span><button type="button" class="btn btn-sm btn-ghost" style="height:22px;padding:0 6px" data-action="open-mark-pop" data-mark-id="${esc(markId)}">修改</button></div>` : ""}
                </article>
            `;
        };

        // Q1: Tray "看一件" vs Home & Detail (all >= 11.3px body text, direct text on each crop!)
        const q1 = qs[0];
        const q1Scene = `
            <section class="scene-q" id="scene-${q1.id}">
                ${renderQuestionRibbon(board, q1, qs[1].id)}
                <div class="visual-stage">
                    ${pairCardSingle({
                        markId: "chat#3", tag: "聊天底部", tagClass: "is-draft",
                        title: "派出去的活收成一行", actionText: "点开进详情，不在这里展开第二份",
                        cropCfg: { stageId: "q1-chat", src: "img/chat.webp", natW: 2000, natH: 1250, crop: [22, 68, 68, 13], lbIdx: gIdxOf("chat-left"), title: "聊天底部托盘" },
                    })}
                    <div class="bento-row-eq2">
                        ${pairCardSingle({
                            markId: "home#4", tag: "主页", tagClass: "is-info",
                            title: "身份页头、新建交办、一件一行与待拍板", actionText: "看全部活已经有主页",
                            cropCfg: { stageId: "q1-home", src: "img/home.webp", natW: 2000, natH: 1250, crop: [29, 6, 58, 25], lbIdx: gIdxOf("home-left"), title: "主页定稿" },
                        })}
                        ${pairCardSingle({
                            markId: "detail#2", tag: "交办详情", tagClass: "is-info",
                            title: "一件活带几个会话、做到哪了", actionText: "看单件经过直接进详情",
                            cropCfg: { stageId: "q1-detail", src: "img/detail.webp", natW: 2000, natH: 1250, crop: [29, 16, 58, 25], lbIdx: gIdxOf("detail-left"), title: "交办详情定稿" },
                        })}
                    </div>
                </div>
            </section>
        `;

        // Q2: Talk while waiting for approval
        const q2 = qs[1];
        const q2Mode = state.qViewMode["talk-while-waiting"] || "focus";
        const q2Scene = `
            <section class="scene-q" id="scene-${q2.id}">
                ${renderQuestionRibbon(board, q2, qs[2].id)}
                <div class="visual-stage">
                    <div class="stage-subbar" style="justify-content:flex-end">
                        <div class="evidence-switches">
                            <button type="button" class="${q2Mode === "focus" ? "is-active" : ""}" data-action="set-q-view" data-qid="talk-while-waiting" data-vmode="focus">定稿位置</button>
                            <button type="button" class="${q2Mode === "real" ? "is-active" : ""}" data-action="set-q-view" data-qid="talk-while-waiting" data-vmode="real">真机现状</button>
                        </div>
                    </div>
                    ${q2Mode === "focus" ? `
                        <div class="bento-row-eq2">
                            ${pairCardSingle({
                                markId: "chat#8", tag: "聊天", tagClass: "is-fix",
                                title: "当场要你批准时", actionText: "平时一行“1 件等你”，点开就地答；改稿进详情",
                                cropCfg: { stageId: "q2-chat", src: "img/chat.webp", natW: 2000, natH: 1250, crop: [29, 76, 58, 23], lbIdx: gIdxOf("chat-left"), title: "聊天批准位置" },
                            })}
                            ${pairCardSingle({
                                markId: "detail#5", tag: "详情", tagClass: "is-info",
                                title: "回话对准这张卡（还能贴图）", actionText: "点“回复这张卡”后，话才是对它说的",
                                cropCfg: { stageId: "q2-detail", src: "img/detail.webp", natW: 2000, natH: 1250, crop: [29, 71, 58, 23], lbIdx: gIdxOf("detail-left"), title: "详情绑定追问框" },
                            })}
                        </div>
                    ` : pairCardSingle({
                        markId: null, tag: "真机现状", tagClass: "is-real",
                        title: "现在审批挂起时，底下直接发一句会把审批否掉", actionText: "",
                        cropCfg: { stageId: "q2-real", src: "img/chat-real.webp", natW: 1440, natH: 900, crop: [20, 62, 76, 36], lbIdx: gIdxOf("chat-right"), title: "真机审批挂起" },
                    })}
                </div>
            </section>
        `;

        // Q3: "立为交办" entrances (huge crisp crop, callout tags in empty right margin, zero text overlap!)
        const q3 = qs[2];
        const q3Scene = `
            <section class="scene-q" id="scene-${q3.id}">
                ${renderQuestionRibbon(board, q3, qs[3].id)}
                <div class="visual-stage">
                    ${pairCardSingle({
                        markId: "chat#4", tag: "聊天底部", tagClass: "is-info",
                        title: "“已立为交办”卡 与 输入框“立为交办”按钮", actionText: "都去掉，直接跟 Bot 说立成交办，上面那条写交办名字",
                        cropCfg: {
                            stageId: "q3-chat", src: "img/chat.webp", natW: 2000, natH: 1250, crop: [28, 69, 66, 30], lbIdx: gIdxOf("chat-left"), title: "聊天底部立为交办",
                            callouts: [
                                { box: MARKS.flatById["chat#4"].box, text: "入口 1：已立为交办卡" },
                                { box: MARKS.flatById["chat#5"].box, text: "入口 2：立为交办按钮" },
                            ],
                        },
                    })}
                </div>
            </section>
        `;

        // Q4: Right sidebar & floating window narrow width
        const q4 = qs[3];
        const q4Scene = `
            <section class="scene-q" id="scene-${q4.id}">
                ${renderQuestionRibbon(board, q4, qs[4].id)}
                <div class="visual-stage">
                    <div class="bento-row-q4">
                        ${pairCardSingle({
                            markId: "diff#4", tag: "改稿确认", tagClass: "is-fix",
                            title: "换正文字体只标改动的字；不另做稿纸，直接用旁边真的编辑器", actionText: "窄宽下天然成立",
                            cropCfg: { stageId: "q4-diff", src: "img/diff.webp", natW: 2000, natH: 1250, crop: [20, 26, 78, 40], lbIdx: gIdxOf("diff-left"), title: "改稿确认定稿" },
                        })}
                        ${pairCardSingle({
                            markId: "side#6", tag: "窄栏名单", tagClass: "is-draft",
                            title: "圆角方头像、区分谁在做；Codex 留外部", actionText: "状态留真机写法",
                            cropCfg: { stageId: "q4-side", src: "img/side.webp", natW: 580, natH: 1800, logicalW: 290, crop: [0, 10, 100, 41], lbIdx: gIdxOf("side-left"), title: "窄幅名单定稿" },
                        })}
                    </div>
                </div>
            </section>
        `;

        // Q5: Bot name & avatar placement ("为什么不好看" #2 绿2 directly 1:1!)
        const q5 = qs[4];
        const q5Mode = state.qViewMode["name-place"] || "focus";
        const q5Scene = `
            <section class="scene-q" id="scene-${q5.id}">
                ${renderQuestionRibbon(board, q5, qs[5].id)}
                <div class="visual-stage">
                    <div class="stage-subbar">
                        <span class="stage-subbar-hint">这就是“为什么总不如稿子好看”的第 2 处：顶部 1:1 实际字号对照</span>
                        <div class="evidence-switches">
                            <button type="button" class="${q5Mode === "focus" ? "is-active" : ""}" data-action="set-q-view" data-qid="name-place" data-vmode="focus">面板头 vs 顶栏</button>
                            <button type="button" class="${q5Mode === "full" ? "is-active" : ""}" data-action="set-q-view" data-qid="name-place" data-vmode="full">双层顶栏示例（设置页）</button>
                        </div>
                    </div>
                    ${q5Mode === "focus" ? `
                        ${pairCardSingle({
                            markId: "why-draft#2", tag: "方案 A · 定稿", tagClass: "is-draft",
                            title: "写在面板头第一行：头像、名字、切换连成一组", actionText: "工作台顶栏只留状态点",
                            cropCfg: { stageId: "q5-draft", src: "img/why-draft.webp", natW: 1440, natH: 900, crop: [0, 0, 100, 14], lbIdx: gIdxOf("why-left"), title: "定稿面板头" },
                        })}
                        ${pairCardSingle({
                            markId: null, tag: "方案 B · 真机现状", tagClass: "is-real",
                            title: "头像名字和切换散在工作台顶栏、正中和最右", actionText: "容易叠出双层顶栏",
                            cropCfg: { stageId: "q5-real", src: "img/why-real.webp", natW: 1440, natH: 900, crop: [0, 0, 100, 14], lbIdx: gIdxOf("why-right"), title: "真机工作台顶栏" },
                        })}
                    ` : pairCardSingle({
                        markId: "settings#7", tag: "设置页", tagClass: "is-fix",
                        title: "顶栏下又压一条", actionText: "并进顶栏，只留一层（详情页同改）",
                        cropCfg: { stageId: "q5-settings", src: "img/settings.webp", natW: 2000, natH: 1250, crop: [18, 2, 82, 18], lbIdx: gIdxOf("settings-left"), title: "双层顶栏示例" },
                    })}
                </div>
            </section>
        `;

        // Q6 (Per-group question #1): "为什么总不如稿子好看" remaining 5 items — DIRECT 1:1 CROP PAIRS, ZERO NUMBERS, ALL >= 11.4px TEXT!
        const q6 = qs[5];
        const q6WhyScene = `
            <section class="scene-q" id="scene-${q6.id}">
                ${renderQuestionRibbon(board, q6, qs[6].id)}
                <div class="visual-stage">
                    <div class="bento-row-eq2">
                        ${pairCardSplit({
                            markId: "why-draft#1",
                            draftTitle: "主区是白纸，和左栏分开",
                            realTitle: "两边一片灰米色，糊在一起",
                            draftCrop: { stageId: "why1-d", src: "img/why-draft.webp", natW: 1440, natH: 900, crop: [13, 18, 25, 15], lbIdx: gIdxOf("why-left"), title: "定稿 · 主区白纸与左栏分开" },
                            realCrop:  { stageId: "why1-r", src: "img/why-real.webp",  natW: 1440, natH: 900, crop: [13, 20, 25, 15], lbIdx: gIdxOf("why-right"), title: "真机 · 两边同一片灰米色" },
                        })}
                        ${pairCardSplit({
                            markId: "why-draft#6",
                            draftTitle: "第一眼是谁在做什么",
                            realTitle: "第一眼是一排图标",
                            draftCrop: { stageId: "why6-d", src: "img/why-draft.webp", natW: 1440, natH: 900, crop: [0, 5, 21, 13], lbIdx: gIdxOf("why-left"), title: "定稿 · 第一眼是谁在做什么" },
                            realCrop:  { stageId: "why6-r", src: "img/why-real.webp",  natW: 1440, natH: 900, crop: [0, 4, 21, 13], lbIdx: gIdxOf("why-right"), title: "真机 · 第一眼是一排图标" },
                        })}
                    </div>
                    <div class="bento-row-asym">
                        ${pairCardSplit({
                            markId: "why-draft#3",
                            draftTitle: "回复直接排正文",
                            realTitle: "每句话装进灰气泡",
                            draftCrop: { stageId: "why3-d", src: "img/why-draft.webp", natW: 1440, natH: 900, crop: [33, 27, 34, 18], lbIdx: gIdxOf("why-left"), title: "定稿 · 回复直接排正文" },
                            realCrop:  { stageId: "why3-r", src: "img/why-real.webp",  natW: 1440, natH: 900, crop: [32, 30, 34, 18], lbIdx: gIdxOf("why-right"), title: "真机 · 每句话装进灰气泡" },
                        })}
                        ${pairCardSplit({
                            markId: "why-draft#4",
                            draftTitle: "只留名字和时间",
                            realTitle: "模型耗时全露着",
                            draftCrop: { stageId: "why4-d", src: "img/why-draft.webp", natW: 1440, natH: 900, crop: [31, 22, 22, 11], lbIdx: gIdxOf("why-left"), title: "定稿 · 只留名字和时间" },
                            realCrop:  { stageId: "why4-r", src: "img/why-real.webp",  natW: 1440, natH: 900, crop: [31, 25, 22, 11], lbIdx: gIdxOf("why-right"), title: "真机 · 模型耗时 token 全露着" },
                        })}
                    </div>
                    ${pairCardSplit({
                        markId: "why-draft#5",
                        draftTitle: "输入框和正文一样宽",
                        realTitle: "输入框撑满，问题卡再压一层",
                        draftCrop: { stageId: "why5-d", src: "img/why-draft.webp", natW: 1440, natH: 900, crop: [29, 80, 56, 19], lbIdx: gIdxOf("why-left"), title: "定稿 · 输入框和正文一样宽" },
                        realCrop:  { stageId: "why5-r", src: "img/why-real.webp",  natW: 1440, natH: 900, crop: [24, 77, 56, 19], lbIdx: gIdxOf("why-right"), title: "真机 · 输入框撑满压一层" },
                    })}
                </div>
            </section>
        `;

        // Q7 (Per-group question #2): Chat 4 fixes — 2x2 DIRECT CROP CARDS, ZERO NUMBERS, >= 14px TEXT!
        const q7 = qs[6];
        const q7ChatScene = `
            <section class="scene-q" id="scene-${q7.id}">
                ${renderQuestionRibbon(board, q7, qs[7].id)}
                <div class="visual-stage">
                    <div class="bento-row-eq2">
                        ${pairCardSingle({
                            markId: "chat#6", tag: "去掉重复", tagClass: "is-fix",
                            title: "昼夜切换重复（工作台顶栏已有）", actionText: "不放第二个",
                            cropCfg: { stageId: "cf-theme", src: "img/chat.webp", natW: 2000, natH: 1250, crop: [68, 0, 32, 11], lbIdx: gIdxOf("chat-left"), title: "聊天顶栏昼夜切换" },
                        })}
                        ${pairCardSingle({
                            markId: "chat#9", tag: "真机漏画", tagClass: "is-fix",
                            title: "浮动窗、最大化按钮", actionText: "留着，收进更多菜单",
                            cropCfg: { stageId: "cf-float", src: "img/chat-real.webp", natW: 1440, natH: 900, crop: [68, 0, 32, 11], lbIdx: gIdxOf("chat-right"), title: "真机顶栏浮动窗与最大化" },
                        })}
                        ${pairCardSingle({
                            markId: "chat#7", tag: "换回应用叫法", tagClass: "is-fix",
                            title: "审批叫法不对（只有“都放手 / 执行前先问”）", actionText: "外观照稿子，字用应用的",
                            cropCfg: { stageId: "cf-approve", src: "img/chat.webp", natW: 2000, natH: 1250, crop: [31, 86, 38, 13], lbIdx: gIdxOf("chat-left"), title: "输入框审批按钮" },
                        })}
                        ${pairCardSingle({
                            markId: "chat#10", tag: "真机漏画", tagClass: "is-fix",
                            title: "表情、模式与上下文用量", actionText: "留着，收进输入框加号里",
                            cropCfg: { stageId: "cf-emoji", src: "img/chat-real.webp", natW: 1440, natH: 900, crop: [22, 86, 42, 13], lbIdx: gIdxOf("chat-right"), title: "真机输入框表情与用量" },
                        })}
                    </div>
                </div>
            </section>
        `;

        // Q8 (Final question = True end!): Remaining 5 screens' 15 red fixes — DIRECT CROP CARDS per screen!
        const q8 = qs[7];
        const Q8_SCREENS = [
            { id: "home", name: "主页", count: 3, markIds: ["home#9", "home#10", "home#7"] },
            { id: "detail", name: "交办详情", count: 3, markIds: ["detail#1", "detail#8", "detail#7"] },
            { id: "confirm", name: "确认与入库", count: 4, markIds: ["done#3", "done#4", "choice#3", "canon#2"] },
            { id: "settings", name: "设置页", count: 3, markIds: ["settings#2", "settings#3", "settings#6"] },
            { id: "mem", name: "记忆与定时", count: 2, markIds: ["memory#5", "sched#2"] },
        ];
        const curScr = Q8_SCREENS.find(s => s.id === state.q6RedScreen) || Q8_SCREENS[0];

        let q8CardsHtml = "";
        if (curScr.id === "home") {
            q8CardsHtml = `
                <div class="bento-row-3">
                    ${pairCardSingle({ markId: "home#9", title: "颜色意思相反", actionText: "跟应用走（蓝在跑、黄等你）", cropCfg: { stageId: "q8-h9", src: "img/home.webp", natW: 2000, natH: 1250, crop: [31, 30, 32, 16], lbIdx: gIdxOf("home-left"), title: "主页状态颜色" } })}
                    ${pairCardSingle({ markId: "home#10", title: "小字太淡", actionText: "调深一档，仍比正文轻", cropCfg: { stageId: "q8-h10", src: "img/home.webp", natW: 2000, natH: 1250, crop: [63, 30, 28, 16], lbIdx: gIdxOf("home-left"), title: "主页右侧时间小字" } })}
                    ${pairCardSingle({ markId: "home#7", title: "再显示 3 项", actionText: "全部列出", cropCfg: { stageId: "q8-h7", src: "img/home.webp", natW: 2000, natH: 1250, crop: [31, 82, 32, 16], lbIdx: gIdxOf("home-left"), title: "主页折叠按钮" } })}
                </div>
            `;
        } else if (curScr.id === "detail") {
            q8CardsHtml = `
                <div class="bento-row-3">
                    ${pairCardSingle({ markId: "detail#1", title: "手动改状态", actionText: "只留开始、完成、取消", cropCfg: { stageId: "q8-d1", src: "img/detail.webp", natW: 2000, natH: 1250, crop: [29, 11, 32, 15], lbIdx: gIdxOf("detail-left"), title: "详情状态按钮" } })}
                    ${pairCardSingle({ markId: "detail#8", title: "卡里套卡", actionText: "里层去边框，用留白分开", cropCfg: { stageId: "q8-d8", src: "img/detail.webp", natW: 2000, natH: 1250, crop: [30, 41, 34, 18], lbIdx: gIdxOf("detail-left"), title: "详情摘句嵌套卡" } })}
                    ${pairCardSingle({ markId: "detail#7", title: "语音输入", actionText: "这次不做", cropCfg: { stageId: "q8-d7", src: "img/detail.webp", natW: 2000, natH: 1250, crop: [29, 86, 32, 14], lbIdx: gIdxOf("detail-left"), title: "详情语音按钮" } })}
                </div>
            `;
        } else if (curScr.id === "confirm") {
            q8CardsHtml = `
                <div class="bento-row-eq2">
                    ${pairCardSingle({ markId: "done#3", title: "撤回演练开关", actionText: "演示用的，去掉", cropCfg: { stageId: "q8-c1", src: "img/done.webp", natW: 2000, natH: 1250, crop: [22, 69, 44, 12], lbIdx: gIdxOf("done-left"), title: "批准后撤回演练" } })}
                    ${pairCardSingle({ markId: "done#4", title: "“落墨”不好懂", actionText: "写成“写进正文”", cropCfg: { stageId: "q8-c2", src: "img/done.webp", natW: 2000, natH: 1250, crop: [68, 42, 30, 14], lbIdx: gIdxOf("done-left"), title: "已落墨更新标签" } })}
                    ${pairCardSingle({ markId: "choice#3", title: "一点就定没法反悔", actionText: "点了就定，留几秒能改", cropCfg: { stageId: "q8-c3", src: "img/choice.webp", natW: 1736, natH: 756, logicalW: 868, crop: [0, 74, 72, 24], lbIdx: gIdxOf("choice-left"), title: "让你选底部提示" } })}
                    ${pairCardSingle({ markId: "canon#2", title: "说明写给程序员看", actionText: "“原子修订”这类话删掉", cropCfg: { stageId: "q8-c4", src: "img/canon.webp", natW: 1736, natH: 762, logicalW: 868, crop: [0, 8, 92, 22], lbIdx: gIdxOf("canon-left"), title: "设定入库说明" } })}
                </div>
            `;
        } else if (curScr.id === "settings") {
            q8CardsHtml = `
                <div class="bento-row-3">
                    ${pairCardSingle({ markId: "settings#2", title: "等你回复的期限", actionText: "确认卡没有期限，去掉", cropCfg: { stageId: "q8-s2", src: "img/settings.webp", natW: 2000, natH: 1250, crop: [33, 33, 34, 11], lbIdx: gIdxOf("settings-left"), title: "设置回复期限" } })}
                    ${pairCardSingle({ markId: "settings#3", title: "停用一个 Bot", actionText: "没说清在跑的活怎么办，先不做", cropCfg: { stageId: "q8-s3", src: "img/settings.webp", natW: 2000, natH: 1250, crop: [33, 40, 34, 11], lbIdx: gIdxOf("settings-left"), title: "设置停用开关" } })}
                    ${pairCardSingle({ markId: "settings#6", title: "工具按 Bot 管", actionText: "点了跳到岗位那页", cropCfg: { stageId: "q8-s6", src: "img/settings.webp", natW: 2000, natH: 1250, crop: [33, 87, 34, 12], lbIdx: gIdxOf("settings-left"), title: "设置工具归属" } })}
                </div>
            `;
        } else {
            q8CardsHtml = `
                <div class="bento-row-eq2">
                    ${pairCardSingle({ markId: "memory#5", title: "露出内部路径细节", actionText: ".created.json 和 bot:// 删掉", cropCfg: { stageId: "q8-m5", src: "img/memory.webp", natW: 2000, natH: 1250, crop: [24, 86, 38, 13], lbIdx: gIdxOf("memory-left"), title: "记忆页内部细节" } })}
                    ${pairCardSingle({ markId: "sched#2", title: "看不懂的定时代码串", actionText: "只写“每周日 21:00”", cropCfg: { stageId: "q8-sc2", src: "img/sched.webp", natW: 2000, natH: 730, logicalW: 1150, crop: [16, 52, 62, 24], lbIdx: gIdxOf("sched-left"), title: "定时提醒表达式" } })}
                </div>
            `;
        }

        const q8Scene = `
            <section class="scene-q" id="scene-${q8.id}" style="border-bottom:0">
                ${renderQuestionRibbon(board, q8, null)}
                <div class="visual-stage">
                    <div class="stage-subbar">
                        <div class="screen-tabs" role="tablist" aria-label="其余各屏要改的 15 处">
                            ${Q8_SCREENS.map(s => {
                                const objCnt = s.markIds.filter(id => d.annotations.some(a => a.markId === id)).length;
                                return `
                                    <button type="button" class="screen-tab ${state.q6RedScreen === s.id ? "is-active" : state.q6SeenScreens.has(s.id) ? "is-seen" : ""}" data-action="set-q6-screen" data-scr="${s.id}">
                                        <span>${s.name}</span>
                                        <span class="num" style="opacity:0.75">${objCnt > 0 ? `${objCnt} 处意见` : s.count}</span>
                                    </button>
                                `;
                            }).join("")}
                        </div>
                    </div>
                    ${q8CardsHtml}
                </div>
            </section>
        `;

        // Explicitly Collapsed Record AFTER Last Question (21 roadmap + 3 obvious = 24, clearly marked not needed to read)
        const ARCHIVE_MARK_IDS = [
            "side#1", "chat#1", "home#6", "choice#2", "done#2", "detail#4", "diff#2", "diff#3", "done#1", "canon#1",
            "chat#2", "memory#1", "memory#3", "memory#4", "settings#1", "settings#4", "side#4", "home#5", "home#8", "settings#5", "sched#1",
            "choice#1", "memory#2", "settings#8",
        ];
        const archiveItems = ARCHIVE_MARK_IDS.map(id => MARKS.flatById[id]).filter(Boolean);
        const archiveFoldHtml = `
            <div class="archive-fold-wrap">
                <details class="archive-fold">
                    <summary>
                        <span>只作记录，不用看：其余 ${archiveItems.length} 处标注</span>
                        <span style="font-size:12px;color:var(--text-muted);font-weight:500">展开备查</span>
                    </summary>
                    <div class="archive-fold-body">
                        <p class="archive-fold-note">21 处是后面几批要补的功能，3 处照稿子做就行。</p>
                        <div class="archive-batch-grid">
                            ${archiveItems.map(m => `
                                <button type="button" class="archive-item" data-action="open-lightbox" data-lb-idx="${gIdxOf(`${m.figureId}-left`)}">
                                    <span class="mark-key-badge num" style="background:${m.color}">${esc(m.key)}</span>
                                    <span class="mark-item-content">
                                        <span class="mark-item-title"><span>${esc(m.figureTitle)} · ${esc(m.label)}</span></span>
                                        <span class="mark-item-sug">${esc(m.suggestion || m.reason)}</span>
                                    </span>
                                </button>
                            `).join("")}
                        </div>
                    </div>
                </details>
            </div>
        `;

        return navHtml + `<div class="board-body">${q1Scene}${q2Scene}${q3Scene}${q4Scene}${q5Scene}${q6WhyScene}${q7ChatScene}${q8Scene}${archiveFoldHtml}</div>`;
    }

    function renderFallbackBoardWysiwa(board) {
        const pageQs = board.questions.filter(q => q.onPage);
        return `
            <div class="board-body">
                <section class="scene-q" style="border-bottom:1px solid var(--divider)">
                    <div class="fallback-box is-warn" style="max-width:960px;margin:0 auto">
                        <div class="fallback-box-head">
                            <span>有 1 道必答题未在正文里（Agent 命令行追加），已自动置顶在右侧核对单</span>
                            <button type="button" class="btn btn-sm btn-primary" data-action="open-sheet" data-tab="digest">查看页外必答题</button>
                        </div>
                    </div>
                </section>
                ${pageQs.map((q, idx) => `
                    <section class="scene-q" id="scene-${q.id}">
                        <div class="scene-grid">
                            <div class="scene-evidence">
                                <div class="evidence-head">
                                    <span class="evidence-kicker"><span class="q-badge-pill">Q${q.num}</span> ${esc(q.shortNav)}</span>
                                </div>
                                <div class="crop-frame" style="padding:18px;cursor:default">
                                    <div style="font-weight:600;margin-bottom:6px">${esc(q.label)}</div>
                                    <div style="font-size:13px;color:var(--text-secondary)">${esc(q.desc)}</div>
                                </div>
                            </div>
                            ${renderDecisionCard(board, q, pageQs[idx + 1]?.id || null)}
                        </div>
                    </section>
                `).join("")}
            </div>
        `;
    }

    function renderAdoptedBoardHtml(board) {
        return `
            <div class="board-body">
                ${board.questions.map((q, idx) => `
                    <section class="scene-q" id="scene-${q.id}">
                        <div class="scene-grid">
                            <div class="scene-evidence">
                                <div class="evidence-head">
                                    <span class="evidence-kicker"><span class="inline-tag success">Agent 已采纳</span> ${esc(board.adoptedSummary)}</span>
                                </div>
                                <div class="crop-frame" data-action="open-lightbox" data-lb-idx="${gIdxOf("chat-left")}" data-nbdev-no-zoom>
                                    <img src="img/chat.webp" alt="定稿图" style="width:100%" data-nbdev-no-zoom>
                                </div>
                            </div>
                            ${renderDecisionCard(board, q, board.questions[idx + 1]?.id || null)}
                        </div>
                    </section>
                `).join("")}
            </div>
        `;
    }

    // ---- Layout All Cropped & Full Figure Overlays with Exact Online marks-layout.ts + SVG Leaders ----
    function layoutAllFigureOverlays() {
        const board = currentBoard();
        if (board.id !== "gap-board") return;
        const stages = document.querySelectorAll("#canvas-scroll [data-crop-stage]");
        for (const stage of stages) {
            const overlay = stage.querySelector("[data-overlay-for]");
            const markIdsRaw = stage.getAttribute("data-crop-marks") || "";
            const cropRaw = stage.getAttribute("data-crop-rect") || "0,0,100,100";
            if (!overlay || !markIdsRaw) continue;
            const [x0, y0, dx, dy] = cropRaw.split(",").map(Number);
            const markIds = markIdsRaw.split(",").filter(Boolean);
            const img = stage.querySelector("img");

            const draw = () => {
                const w = stage.clientWidth;
                const h = stage.clientHeight;
                if (w < 60 || h < 40) return;
                const marks = markIds.map(id => MARKS.flatById[id]).filter(m => m && !state.hiddenCats.has(m.categoryId));
                if (marks.length === 0) { overlay.innerHTML = ""; return; }

                const compactOnly = stage.getAttribute("data-compact-pills") === "1" || w < 420;
                const refIdsRaw = stage.getAttribute("data-crop-refs") || "";
                const refBoxes = refIdsRaw.split(",").filter(Boolean).map(id => MARKS.flatById[id]).filter(Boolean).map(rm => ({
                    x: (((rm.box.x - x0) / dx)) * w,
                    y: (((rm.box.y - y0) / dy)) * h,
                    w: (rm.box.w / dx) * w,
                    h: (rm.box.h / dy) * h,
                }));

                const layoutInput = marks.map(m => {
                    const cx = ((m.box.x - x0) / dx) * 100;
                    const cy = ((m.box.y - y0) / dy) * 100;
                    const cw = (m.box.w / dx) * 100;
                    const ch = (m.box.h / dy) * 100;
                    const compactWidth = estTextW(m.key) + 16;
                    const fullWidth = compactOnly ? compactWidth : (compactWidth + 4 + estTextW(m.label));
                    return {
                        id: m.markId,
                        mark: m,
                        cropBox: { cx, cy, cw, ch },
                        box: { x: (cx / 100) * w, y: (cy / 100) * h, w: (cw / 100) * w, h: (ch / 100) * h },
                        fullWidth, compactWidth, height: 22,
                    };
                });
                // Append passive reference boxes to avoid overlapping them
                const placed = layoutMarkLabelsOnline(w, h, layoutInput, true, refBoxes);
                const lines = placed.filter(p => p.leader).map(p =>
                    `<line x1="${p.leader.x1}" y1="${p.leader.y1}" x2="${p.leader.x2}" y2="${p.leader.y2}" stroke="${p.mark.color}" stroke-width="1.5" stroke-dasharray="3 2" opacity="0.9"/>`
                ).join("");
                overlay.innerHTML = `
                    <svg class="fig-leaders" viewBox="0 0 ${w} ${h}" aria-hidden="true">${lines}</svg>
                    ${placed.map((p, idx) => {
                        const m = p.mark;
                        const cb = layoutInput[idx].cropBox;
                        const replied = board.draft.annotations.some(a => a.markId === m.markId);
                        const hovered = state.hoveredMarkId === m.markId || state.hoveredMarkKey === m.key;
                        const showFull = !compactOnly && !p.compact;
                        return `
                            <div class="agent-box ${hovered ? "is-hovered" : ""}" data-hover-key="${esc(m.key)}" style="left:${cb.cx}%;top:${cb.cy}%;width:${cb.cw}%;height:${cb.ch}%;border-color:${m.color}"></div>
                            <button type="button" class="agent-pill num ${replied ? "is-replied" : ""} ${hovered ? "is-hovered" : ""}" style="left:${p.x}px;top:${p.y}px;background:${m.color}" data-action="open-mark-pop" data-mark-id="${esc(m.markId)}" data-hover-mark="${esc(m.markId)}" data-hover-key="${esc(m.key)}" title="${esc(m.key + " " + m.label)}">
                                <span>${esc(m.key)}</span>
                                ${showFull ? `<span>${esc(m.label)}</span>` : ""}
                                ${replied ? `<span aria-hidden="true">✓</span>` : ""}
                            </button>
                        `;
                    }).join("")}
                `;
            };
            if (img && img.complete && img.naturalWidth > 0) draw();
            else if (img) img.addEventListener("load", draw, { once: true });
            // Always run on next frame in case aspect-ratio sized container immediately
            requestAnimationFrame(draw);
        }
    }

    // ---- Floating Review Dock (Unique Annotate Entry + Progress + Next Q + Submit Gate) ----
    function renderDock() {
        const host = document.getElementById("review-dock-host");
        host.classList.toggle("is-suppressed", state.sheetOpen);
        const board = currentBoard();
        const stats = boardStats(board);
        const ro = isReadOnly(board);

        if (state.dockMinimized) {
            host.innerHTML = `
                <button type="button" class="review-dock is-minimized" data-action="restore-dock" aria-label="展开审阅条">
                    <span class="status-dot ${stats.totalChanges > 0 ? "accent" : stats.fallbackCount > 0 ? "warn" : "ok"}"></span>
                    <span class="num" style="font-size:13px;font-weight:600">${stats.totalChanges > 0 ? `待交 ${stats.totalChanges}` : `批签 · ${stats.pendingQs.length}`}</span>
                </button>
            `;
            return;
        }
        if (ro) {
            host.innerHTML = `
                <div class="review-dock" role="region" aria-label="只读状态">
                    <span class="dock-seg" style="cursor:default"><span class="status-dot warn"></span><span>${esc(ro)}</span></span>
                    ${board.viewingVersion !== board.latestVersion ? `<button type="button" class="dock-submit-btn is-primary" data-action="switch-version" data-ver="${board.latestVersion}">切回 v${board.latestVersion}</button>` : ""}
                    <button type="button" class="dock-seg" data-action="open-sheet" data-tab="history">${icon("history")} 记录</button>
                </div>
            `;
            return;
        }

        const totalQs = board.questions.length;
        const doneQs = stats.answeredQs.length + stats.chosenIds.filter(id => !board.answers[id]).length;
        const nextUnanswered = stats.pendingQs.find(q => q.onPage && !board.draft.values[q.id]);
        const primaryLabel = stats.totalChanges > 0
            ? `核对提交 · ${stats.totalChanges}`
            : stats.fallbackCount > 0
                ? `要补答 (${stats.fallbackCount})`
                : stats.pendingQs.length > 0 ? "核对 / 跳过" : "审阅记录";
        const isPrimaryStrong = stats.totalChanges > 0 || stats.fallbackCount > 0;

        host.innerHTML = `
            <div class="review-dock" role="region" aria-label="审阅进度与提交">
                ${stats.fallbackCount > 0 ? `
                    <button type="button" class="dock-seg is-warn" data-action="open-sheet" data-tab="digest">
                        ${icon("alert-triangle")}<span class="num">${stats.fallbackCount} 项要补答</span>
                    </button>
                    <div class="dock-divider"></div>
                ` : ""}

                <button type="button" class="dock-seg" data-action="open-popover" data-pop="q-jump" title="按题跳转">
                    ${icon("list-checks")}<span class="num">${doneQs} / ${totalQs}</span>
                </button>

                ${nextUnanswered ? `
                    <button type="button" class="dock-seg hide-mobile" data-action="jump-q" data-qid="${nextUnanswered.id}" title="跳到下一道未答题与画面">
                        <span>下一题</span>${icon("arrow-down")}
                    </button>
                ` : ""}

                <div class="dock-divider"></div>

                <!-- Unique Annotate Trigger in Entire Page -->
                <button type="button" class="dock-seg ${state.annotateMode ? "is-active" : ""}" data-action="toggle-annotate" aria-pressed="${state.annotateMode}" title="框选画布或元素加标注（快捷键 A）">
                    ${icon("highlighter")}
                    <span>${state.annotateMode ? "标注中" : "标注"}</span>
                    ${stats.annCount > 0 ? `<span class="num">${stats.annCount}</span>` : ""}
                </button>

                <button type="button" class="dock-submit-btn ${isPrimaryStrong ? "is-primary" : "is-quiet"}" data-action="open-sheet" data-tab="${stats.pendingQs.length === 0 && stats.totalChanges === 0 ? "history" : "digest"}">
                    ${isPrimaryStrong ? icon("send") : ""}
                    <span class="num">${primaryLabel}</span>
                </button>

                <button type="button" class="icon-btn icon-btn-sm hide-mobile" data-action="open-sheet" data-tab="history" aria-label="记录与采纳" title="已交记录与 Agent 采纳状态">
                    ${icon("history")}
                    ${board.adoption === "waiting" ? `<span class="status-dot warn" style="position:absolute;top:4px;right:4px"></span>` : board.adoption === "adopted" ? `<span class="status-dot ok" style="position:absolute;top:4px;right:4px"></span>` : ""}
                </button>
                <button type="button" class="icon-btn icon-btn-sm hide-mobile" data-action="minimize-dock" aria-label="收折到角落" title="收折到角落">${icon("chevron-down")}</button>
            </div>
        `;
    }

    // ---- Right Review Sheet (Non-dimming + Two High-Craft Styles: drawer vs slip!) ----
    function renderSheet() {
        const scrim = document.getElementById("sheet-scrim");
        const sheet = document.getElementById("review-sheet");
        document.body.classList.toggle("has-sheet-open", state.sheetOpen);
        document.getElementById("review-dock-host")?.classList.toggle("is-suppressed", state.sheetOpen);
        scrim.classList.toggle("is-open", state.sheetOpen && window.innerWidth < 640);
        sheet.classList.toggle("is-open", state.sheetOpen);
        sheet.classList.toggle("style-drawer", state.sheetStyle !== "slip");
        sheet.classList.toggle("style-slip", state.sheetStyle === "slip");
        sheet.setAttribute("aria-hidden", String(!state.sheetOpen));
        if (!state.sheetOpen) return;

        const board = currentBoard();
        const stats = boardStats(board);
        const ro = isReadOnly(board);
        const d = board.draft;

        let bodyHtml = "";
        if (state.sheetTab === "digest") bodyHtml = renderSheetDigest(board, stats, ro);
        else if (state.sheetTab === "all") bodyHtml = renderSheetAllForm(board, stats, ro);
        else bodyHtml = renderSheetHistory(board);

        let footerHtml = "";
        const isFreshReceipt = Boolean(state.sheetTab === "digest" && state.lastReceipt && state.lastReceipt.boardId === board.id && stats.totalChanges === 0);
        if (state.sheetTab !== "history" && !ro && !isFreshReceipt) {
            const hasErr = Boolean(state.submitError);
            const hasReqMissing = stats.requiredMissing.length > 0;
            const canSubmit = !state.submitting && !hasReqMissing && (stats.totalChanges > 0 || stats.canSkipAll);
            let statusClass = "", statusText = "";
            if (hasErr) { statusClass = "is-danger"; statusText = state.submitError; }
            else if (state.submitting) statusText = "正在写入记录…";
            else if (hasReqMissing) { statusClass = "is-warn"; statusText = `还有 ${stats.requiredMissing.length} 道必答题未选`; }
            else {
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
                        <button type="button" class="btn btn-primary" data-action="submit-answer" ${!canSubmit ? "disabled" : ""}>${icon("send")}<span class="num">${btnText}</span></button>
                    </div>
                </footer>
            `;
        }

        sheet.innerHTML = `
            <div class="sheet-handle" aria-hidden="true"></div>
            <header class="sheet-header">
                <div class="sheet-tabs" role="tablist">
                    <button type="button" class="sheet-tab ${state.sheetTab === "digest" ? "is-active" : ""}" role="tab" data-action="set-sheet-tab" data-tab="digest">核对提交 ${stats.totalChanges > 0 ? `<span class="num" style="color:var(--accent-text)">${stats.totalChanges}</span>` : ""}</button>
                    <button type="button" class="sheet-tab ${state.sheetTab === "all" ? "is-active" : ""}" role="tab" data-action="set-sheet-tab" data-tab="all">全部题目</button>
                    <button type="button" class="sheet-tab ${state.sheetTab === "history" ? "is-active" : ""}" role="tab" data-action="set-sheet-tab" data-tab="history">记录 ${board.history.length > 0 ? `<span class="num">${board.history.length}</span>` : ""}</button>
                </div>
                <button type="button" class="icon-btn icon-btn-sm" data-action="close-sheet" aria-label="收起">${icon("x")}</button>
            </header>
            <div class="sheet-body scroll-thin">${bodyHtml}</div>
            ${footerHtml}
        `;
    }

    function renderSheetDigest(board, stats, ro) {
        const d = board.draft;
        const blocks = [];
        if (state.lastReceipt && state.lastReceipt.boardId === board.id) blocks.push(renderReceiptBlock(board));
        if (ro) blocks.push(`<div class="fallback-box is-warn"><div class="fallback-box-head"><span>${esc(ro)}</span></div></div>`);

        const urgentQs = board.questions.filter(q => !board.answers[q.id] && (!q.onPage || q.stale || q.brokenCustomUi));
        if (urgentQs.length > 0 && !ro) {
            blocks.push(`<section class="sheet-section"><h3 class="sheet-sec-title"><span>需在核对单处理</span><span class="inline-tag warn num">${urgentQs.length}</span></h3>${urgentQs.map(q => renderCompactFallbackControl(board, q)).join("")}</section>`);
        }

        const chosenQs = stats.chosenIds.map(id => board.questions.find(q => q.id === id)).filter(Boolean);
        const skippedPending = stats.pendingQs.filter(q => !stats.chosenIds.includes(q.id) && q.onPage && !q.stale && !q.brokenCustomUi);
        const justSubmittedEmpty = Boolean(state.lastReceipt && state.lastReceipt.boardId === board.id && stats.totalChanges === 0);

        if (!justSubmittedEmpty) {
            const isSlip = state.sheetStyle === "slip";
            blocks.push(`
                <section class="sheet-section">
                    <h3 class="sheet-sec-title"><span>本次答复</span><span class="num" style="color:var(--text-muted)">${chosenQs.length} / ${stats.pendingQs.length + stats.chosenIds.filter(id => Boolean(board.answers[id])).length}</span></h3>
                    ${chosenQs.length === 0 ? `<p style="margin:0;font-size:13px;color:var(--text-muted)">尚未在左侧画面旁选题；也可切到「全部题目」集中作答。</p>` : `
                        <div class="digest-list">
                            ${chosenQs.map(q => {
                                const val = d.values[q.id], cm = (d.comments[q.id] || "").trim(), atts = d.attachments.filter(a => a.questionId === q.id);
                                if (isSlip) {
                                    const shortTitle = (q.shortNav || q.label).replace(/^\d+\s*/, "");
                                    return `
                                        <div class="digest-item is-slip-row">
                                            <div class="slip-row-main">
                                                <span class="slip-row-left" title="${esc(q.label)}"><span class="digest-q-idx">0${q.num}</span><span>${esc(shortTitle)}</span></span>
                                                <span class="slip-row-right">
                                                    ${val !== undefined ? `<span class="slip-row-val" title="${esc(optionLabel(q, val))}">${esc(optionLabel(q, val))}</span>` : ""}
                                                    <span class="slip-row-actions">
                                                        ${q.onPage ? `<button type="button" class="icon-btn icon-btn-sm" data-action="jump-q" data-qid="${q.id}" title="定位画面">${icon("locate")}</button>` : ""}
                                                        ${!ro ? `<button type="button" class="icon-btn icon-btn-sm" data-action="clear-q" data-qid="${q.id}" title="清除">${icon("x")}</button>` : ""}
                                                    </span>
                                                </span>
                                            </div>
                                            ${cm ? `<div class="digest-comment">${esc(cm)}</div>` : ""}
                                            ${atts.length > 0 ? `<div style="font-size:11.5px;color:var(--accent-text)">附 ${atts.length} 张图</div>` : ""}
                                        </div>
                                    `;
                                }
                                return `
                                    <div class="digest-item">
                                        <div class="digest-item-top">
                                            <span class="digest-q-label"><span class="digest-q-idx">0${q.num}</span><span>${esc(q.label)}</span></span>
                                            <div class="digest-actions">
                                                ${q.onPage ? `<button type="button" class="icon-btn icon-btn-sm" data-action="jump-q" data-qid="${q.id}" title="定位画面">${icon("locate")}</button>` : ""}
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
                            <button type="button" class="btn btn-sm btn-ghost" data-action="toggle-skipped">${icon(state.showSkippedQuestions ? "chevron-down" : "chevron-right")} 其余 ${skippedPending.length} 道选答题将跳过</button>
                            ${state.showSkippedQuestions ? `<div style="margin-top:4px;display:flex;flex-direction:column;gap:2px;padding-left:6px">${skippedPending.map(q => `<button type="button" class="menu-item" data-action="jump-q" data-qid="${q.id}"><span class="menu-item-left" style="font-size:12.5px;color:var(--text-secondary)">${esc(q.label)}</span>${icon("locate")}</button>`).join("")}</div>` : ""}
                        </div>
                    ` : ""}
                </section>
            `);

            blocks.push(`
                <section class="sheet-section">
                    <h3 class="sheet-sec-title"><span>画布标注与回复</span><span class="num" style="color:var(--text-muted)">${d.annotations.length}</span></h3>
                    ${d.annotations.length === 0 ? `
                        <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
                            <span style="font-size:13px;color:var(--text-muted)">暂无标注</span>
                            ${!ro ? `<button type="button" class="btn btn-sm btn-secondary" data-action="start-annotate-from-sheet">${icon("highlighter")} 去画框标注</button>` : ""}
                        </div>
                    ` : renderAnnotationsListHtml(d.annotations, !ro)}
                </section>
            `);

            const noteAtts = d.attachments.filter(a => a.questionId === null);
            const showNoteArea = !isSlip || state.slipNoteOpen || d.note.trim() !== "" || noteAtts.length > 0;
            if (!ro) {
                blocks.push(showNoteArea ? `
                    <section class="sheet-section">
                        <h3 class="sheet-sec-title"><span>整份备注与贴图</span></h3>
                        <textarea class="field-textarea" rows="2" data-board-note="true" placeholder="写给 Agent 的补充意见（可选）">${esc(d.note)}</textarea>
                        ${noteAtts.length > 0 ? `<div class="attach-strip">${noteAtts.map(a => `<div class="attach-tile"><img src="${esc(a.src)}" alt="${esc(a.name)}" data-nbdev-no-zoom><button type="button" class="attach-rm" data-action="remove-att" data-att-id="${a.id}">×</button></div>`).join("")}</div>` : ""}
                        <div><button type="button" class="btn btn-sm btn-ghost" data-action="attach-sample" data-qid="">${icon("image")} 附参考图</button></div>
                    </section>
                ` : `
                    <button type="button" class="slip-note-toggle" data-action="toggle-slip-note">
                        <span>+ 补充整份备注或贴图</span>
                        ${icon("image")}
                    </button>
                `);
            }
        }
        return blocks.join("");
    }

    function renderCompactFallbackControl(board, q) {
        const val = board.draft.values[q.id];
        const tag = !q.onPage ? "页面里没有这题" : q.brokenCustomUi ? "页面控件坏了" : "旧答作废";
        return `
            <div class="fallback-box ${!val ? "is-warn" : ""}">
                <div class="fallback-box-head"><span>${esc(q.label)}</span><span class="inline-tag ${!q.onPage && q.required ? "danger" : "warn"}">${tag}</span></div>
                ${q.stale ? `<div style="font-size:12.5px;color:var(--status-warning)">${esc(q.stale.reason)}</div>` : ""}
                <div class="q-options">
                    ${q.options.map(opt => `
                        <button type="button" class="q-opt ${val === opt.value ? "is-selected" : ""}" style="padding:8px 10px" data-action="pick-opt" data-qid="${q.id}" data-val="${esc(opt.value)}">
                            <span class="q-radio"></span>
                            <span class="q-opt-title" style="font-size:13px">${esc(opt.label)} ${(q.recommend || []).includes(opt.value) ? `<span class="inline-tag accent">推荐</span>` : ""}</span>
                        </button>
                    `).join("")}
                </div>
            </div>
        `;
    }

    function renderAnnotationsListHtml(list, editable) {
        let customSeq = 0;
        return `<div class="digest-list">${list.map(ann => {
            if (!ann.markKey) customSeq += 1;
            const isEditing = state.editingAnnId === ann.id;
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
                            <button type="button" class="icon-btn icon-btn-sm" ${ann.missing ? "disabled" : ""} data-action="reveal-ann" data-ann-id="${ann.id}" title="${ann.missing ? "原来的位置没了" : "定位"}">${icon("locate")}</button>
                            ${editable ? `<button type="button" class="icon-btn icon-btn-sm" data-action="start-edit-ann" data-ann-id="${ann.id}" title="改字">${icon("pencil")}</button>` : ""}
                            ${editable ? `<button type="button" class="icon-btn icon-btn-sm btn-danger-ghost" data-action="remove-ann" data-ann-id="${ann.id}" title="删除">${icon("trash")}</button>` : ""}
                        </div>
                    </div>
                    ${ann.missing ? `<span style="font-size:12px;color:var(--status-warning)">原来的位置没了</span>` : ""}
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
        }).join("")}</div>`;
    }

    function renderSheetAllForm(board, stats, ro) {
        const d = board.draft, parts = [];
        if (ro) parts.push(`<div class="fallback-box is-warn"><div class="fallback-box-head"><span>${esc(ro)}</span></div></div>`);
        if (stats.pendingQs.length > 0) {
            parts.push(`<section class="sheet-section"><h3 class="sheet-sec-title"><span>待答（全部题目）</span><span class="num">${stats.pendingQs.length}</span></h3>${stats.pendingQs.map(q => {
                const val = d.values[q.id], cm = d.comments[q.id] || "";
                return `
                    <div class="fallback-box">
                        <div class="fallback-box-head">
                            <span>${esc(q.label)}</span>
                            <div style="display:flex;gap:4px">
                                ${q.required ? `<span class="inline-tag danger">必答</span>` : ""}
                                ${!q.onPage ? `<span class="inline-tag accent">页外</span>` : `<button type="button" class="icon-btn icon-btn-sm" data-action="jump-q" data-qid="${q.id}" title="定位画面">${icon("locate")}</button>`}
                            </div>
                        </div>
                        ${q.stale ? `<div style="font-size:12px;color:var(--status-warning)">${esc(q.stale.reason)}</div>` : ""}
                        <div class="q-options">
                            ${q.options.map(opt => `<button type="button" class="q-opt ${val === opt.value ? "is-selected" : ""}" style="padding:7px 10px" ${ro ? "disabled" : ""} data-action="pick-opt" data-qid="${q.id}" data-val="${esc(opt.value)}"><span class="q-radio"></span><span class="q-opt-title" style="font-size:13px">${esc(opt.label)} ${(q.recommend || []).includes(opt.value) ? `<span class="inline-tag accent">推荐</span>` : ""}</span></button>`).join("")}
                            <button type="button" class="q-opt ${val === "__other__" ? "is-selected" : ""}" style="padding:7px 10px" ${ro ? "disabled" : ""} data-action="pick-opt" data-qid="${q.id}" data-val="__other__"><span class="q-radio"></span><span class="q-opt-title" style="font-size:13px">其他</span></button>
                        </div>
                        <textarea class="field-textarea" rows="1" ${ro ? "disabled" : ""} data-q-comment="${q.id}" placeholder="补充说明（可选）">${esc(cm)}</textarea>
                    </div>
                `;
            }).join("")}</section>`);
        }
        if (stats.answeredQs.length > 0) {
            parts.push(`<section class="sheet-section"><h3 class="sheet-sec-title"><span>已答</span><span class="num">${stats.answeredQs.length}</span></h3>${stats.answeredQs.map(q => {
                const ans = board.answers[q.id], isEd = Boolean(d.editing[q.id]);
                if (isEd) {
                    const val = d.values[q.id];
                    return `<div class="fallback-box"><div class="fallback-box-head"><span>${esc(q.label)}</span><button type="button" class="btn btn-sm btn-ghost" data-action="cancel-edit-q" data-qid="${q.id}">取消改答</button></div><div class="q-options">${q.options.map(opt => `<button type="button" class="q-opt ${val === opt.value ? "is-selected" : ""}" style="padding:7px 10px" data-action="pick-opt" data-qid="${q.id}" data-val="${esc(opt.value)}"><span class="q-radio"></span><span class="q-opt-title" style="font-size:13px">${esc(opt.label)}</span></button>`).join("")}</div></div>`;
                }
                return `<div class="digest-item"><div class="digest-item-top"><span class="digest-q-label">${esc(q.label)}</span>${!ro ? `<button type="button" class="btn btn-sm btn-ghost" data-action="start-edit-q" data-qid="${q.id}">改答</button>` : ""}</div><div class="digest-answer-val">${esc(optionLabel(q, ans.value))}</div><span style="font-size:12px;color:var(--text-muted)">v${ans.version} 答 · ${esc(ans.submittedAt)}${ans.comment ? ` · ${esc(ans.comment)}` : ""}</span></div>`;
            }).join("")}</section>`);
        }
        if ((board.earlierQuestions || []).length > 0) {
            parts.push(`<section class="sheet-section"><h3 class="sheet-sec-title"><span>之前几版的题（只读）</span><span class="num">${board.earlierQuestions.length}</span></h3><div class="digest-list">${board.earlierQuestions.map(eq => `<div class="digest-item"><span class="digest-q-label">${esc(eq.label)}</span><div class="digest-answer-val" style="font-size:13px">${esc(eq.answerText)}</div><span style="font-size:12px;color:var(--text-muted)">v${eq.version} 答 · ${esc(eq.answeredAt)}</span></div>`).join("")}</div></section>`);
        }
        if ((board.closedQuestions || []).length > 0) {
            parts.push(`<section class="sheet-section"><h3 class="sheet-sec-title"><span>已取代与撤回</span><span class="num">${board.closedQuestions.length}</span></h3><div class="digest-list">${board.closedQuestions.map(cq => `<div class="digest-item"><span style="text-decoration:line-through;color:var(--text-muted);font-size:13px">${esc(cq.label)}</span><span style="font-size:12px;color:var(--text-muted)">${esc(cq.outcome)}</span></div>`).join("")}</div></section>`);
        }
        return parts.join("");
    }

    function renderReceiptBlock(board) {
        const rec = state.lastReceipt, isAdopted = board.adoption === "adopted";
        return `
            <div class="receipt-card">
                <div class="receipt-title">${icon("check-circle")} ${esc(rec.title)}</div>
                <div style="font-size:12.5px;display:flex;flex-direction:column;gap:3px;max-height:220px;overflow-y:auto">${rec.lines.map(l => `<span>· ${esc(l)}</span>`).join("")}</div>
                <div style="display:flex;gap:8px;margin-top:4px;flex-wrap:wrap">
                    <button type="button" class="btn btn-sm btn-secondary" data-action="go-home">返回待审首页</button>
                    ${board.id === "gap-board" ? `<button type="button" class="btn btn-sm btn-ghost" data-action="open-board" data-board="fallback-board">看页面里答不了时</button>` : ""}
                </div>
            </div>
            <div class="notify-card">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:8px">
                    <strong>Agent 读了没有</strong>
                    <span class="adopt-pill ${isAdopted ? "adopted" : "waiting"}"><span class="status-dot ${isAdopted ? "ok" : "warn"}"></span>${isAdopted ? "Agent 已采纳" : "等待 Agent 采纳"}</span>
                </div>
                <div style="color:var(--text-secondary)">${isAdopted ? `${esc(board.asker.name)} 已读答复并写入任务记录。` : board.notifyState === "replaced" ? `原会话 ${esc(board.asker.short)} 已退，窗格 ${esc(board.asker.pane)} 上换成了 ${esc(board.asker.replacedBy.short)}。` : board.notifyState === "delivered" ? `已向 ${esc(board.asker.pane)} 发提醒，等待采纳。` : "答复已落盘，需要立刻提醒会话可点下面按钮。"}</div>
                ${!isAdopted ? `<div class="notify-card-actions">${board.notifyState === "replaced" ? `<button type="button" class="btn btn-sm btn-secondary" data-action="open-replaced-modal" data-board="${board.id}">发给新会话</button>` : board.notifyState !== "delivered" ? `<button type="button" class="btn btn-sm btn-secondary" data-action="manual-notify" data-board="${board.id}">通知 ${esc(board.asker.pane)}</button>` : ""}${board.notifyState === "manual_only" ? `<button type="button" class="btn btn-sm btn-ghost" data-action="skip-notify" data-board="${board.id}">不通知</button>` : ""}<button type="button" class="btn btn-sm btn-ghost" data-action="simulate-adopt" data-board="${board.id}">模拟已采纳</button></div>` : ""}
            </div>
        `;
    }

    function renderSheetHistory(board) {
        const blocks = [];
        if (board.adoption !== "none") {
            const isAdopted = board.adoption === "adopted";
            blocks.push(`<div class="notify-card"><div style="display:flex;align-items:center;justify-content:space-between;gap:8px"><strong>采纳与通知</strong><span class="adopt-pill ${isAdopted ? "adopted" : "waiting"}"><span class="status-dot ${isAdopted ? "ok" : "warn"}"></span>${isAdopted ? "已采纳" : "等待采纳"}</span></div><div style="color:var(--text-secondary)">${isAdopted ? esc(board.adoptedSummary || "Agent 已读答复并确认。") : `提问会话：${esc(board.asker.name)}`}</div>${!isAdopted ? `<div class="notify-card-actions">${board.notifyState === "replaced" ? `<button type="button" class="btn btn-sm btn-secondary" data-action="open-replaced-modal" data-board="${board.id}">发给新会话</button>` : `<button type="button" class="btn btn-sm btn-secondary" data-action="manual-notify" data-board="${board.id}">通知会话</button>`}<button type="button" class="btn btn-sm btn-ghost" data-action="simulate-adopt" data-board="${board.id}">模拟已采纳</button></div>` : ""}</div>`);
        }
        if (board.history.length === 0) {
            blocks.push(`<p style="margin:12px 0;font-size:13.5px;color:var(--text-muted);text-align:center">还没有提交过答复</p>`);
            return blocks.join("");
        }
        blocks.push(`<section class="sheet-section"><h3 class="sheet-sec-title"><span>已交记录</span><span class="num">${board.history.length}</span></h3><div class="digest-list">${board.history.map(h => `<div class="digest-item" style="gap:6px"><div style="font-size:12.5px;color:var(--text-muted)" class="num">${esc(h.submittedAt)} · ${esc(h.by)} · ${esc(h.summary)} · v${h.version}</div>${h.note ? `<div class="digest-comment" style="color:var(--text-main)">${esc(h.note)}</div>` : ""}${(h.annotations || []).length > 0 ? renderAnnotationsListHtml(h.annotations, false) : ""}${(h.attachments || []).length > 0 ? `<div class="attach-strip">${h.attachments.map(att => att.missing ? `<div class="attach-tile is-missing">${icon("image")}<span>本地附件不存在</span></div>` : `<div class="attach-tile"><img src="${esc(att.src)}" alt="${esc(att.name)}"></div>`).join("")}</div>` : ""}</div>`).join("")}</div></section>`);
        return blocks.join("");
    }

    // ---- Native <dialog> Lightbox (1-Tap Open & 1-Tap Close: Backdrop / Image / Esc / Back / ×!) ----
    let lbInHistory = false;
    function closeLightboxNow(fromPopstate = false) {
        if (!state.lightbox.open) return;
        state.lightbox.open = false;
        state.lightbox.annotate = false;
        closeMarkPopover();
        if (fromPopstate) lbInHistory = false;
        renderLightbox();
    }
    window.addEventListener("popstate", () => {
        if (!lbInHistory) return;
        closeLightboxNow(true);
    });
    const lbDialogEl = document.getElementById("lightbox-root");
    lbDialogEl.addEventListener("cancel", (e) => {
        e.preventDefault();
        if (state.markPopover) { closeMarkPopover(); return; }
        if (state.lightbox.annotate) { state.lightbox.annotate = false; renderLightbox(); return; }
        closeLightboxNow(false);
    });

    function renderLightbox() {
        const root = document.getElementById("lightbox-root");
        const lb = state.lightbox;
        // 浏览器返回只关图，不离开评审页（srcdoc 沙箱里由 <dialog> 接管返回键，避免 SecurityError）
        if (lb.open && !lbInHistory) {
            try { history.pushState({ lightbox: true }, ""); lbInHistory = true; } catch {}
        } else if (!lb.open && lbInHistory) {
            lbInHistory = false;
            try { history.back(); } catch {}
        }
        if (lb.open) {
            root.classList.add("is-open");
            if (!root.open) {
                try { root.showModal(); } catch { root.setAttribute("open", ""); }
            }
        } else {
            root.classList.remove("is-open");
            if (root.open) {
                try { root.close(); } catch { root.removeAttribute("open"); }
            }
            return;
        }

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

        // Linked question follows user into Lightbox!
        const linkedQ = item.linkedQ ? board.questions.find(q => q.id === item.linkedQ) : null;
        const linkedVal = linkedQ ? (board.draft.values[linkedQ.id] ?? board.answers[linkedQ.id]?.value) : null;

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
                        <button type="button" class="icon-btn icon-btn-sm" data-action="lb-zoom" data-dir="-1" ${lb.scale <= 1 ? "disabled" : ""}>${icon("zoom-out")}</button>
                        <button type="button" class="btn btn-sm btn-ghost num" style="min-width:48px" data-action="lb-zoom-reset">${pct}%</button>
                        <button type="button" class="icon-btn icon-btn-sm" data-action="lb-zoom" data-dir="1" ${lb.scale >= 5 ? "disabled" : ""}>${icon("zoom-in")}</button>
                    </div>
                    ${activeMarks.length > 0 ? `<button type="button" class="icon-btn icon-btn-sm ${lb.hideMarks ? "is-active" : ""}" data-action="lb-toggle-marks" title="${lb.hideMarks ? "显示标点" : "藏起标点"}">${icon(lb.hideMarks ? "eye-off" : "eye")}</button>` : ""}
                    <button type="button" class="btn btn-sm ${lb.annotate ? "btn-primary" : "btn-ghost"}" data-action="lb-toggle-annotate">${icon("highlighter")}<span class="hide-mobile">框选</span></button>
                    <button type="button" class="icon-btn icon-btn-sm" data-action="lb-step" data-delta="-1">${icon("chevron-left")}</button>
                    <button type="button" class="icon-btn icon-btn-sm" data-action="lb-step" data-delta="1">${icon("chevron-right")}</button>
                    <button type="button" class="icon-btn icon-btn-sm" data-action="lb-close">${icon("x")}</button>
                </div>
            </header>

            <div class="lb-stage ${lb.annotate ? "is-annotating" : lb.scale > 1.05 ? "is-grabbable" : "is-tap-close"}" id="lb-stage">
                ${mode === "single" ? renderLbSingle(item, board) : mode === "side" ? renderLbSide(pair, board) : renderLbOverlay(pair, board)}

                <div class="lb-bottom-dock">
                    ${linkedQ ? `
                        <div class="lb-q-bar" role="region" aria-label="本题快捷作答">
                            <span class="q-badge-pill ${linkedVal ? "is-done" : ""}">Q${linkedQ.num}</span>
                            <span class="lb-q-bar-label hide-mobile">${esc(linkedQ.label)}</span>
                            ${linkedQ.options.map(opt => `
                                <button type="button" class="lb-q-chip ${linkedVal === opt.value ? "is-selected" : ""}" data-action="pick-opt" data-qid="${linkedQ.id}" data-val="${esc(opt.value)}">
                                    ${linkedVal === opt.value ? icon("check") : ""}<span>${esc(opt.label)}</span>
                                </button>
                            `).join("")}
                        </div>
                    ` : ""}
                    ${activeMarks.length > 0 && !lb.hideMarks && mode === "single" ? `
                        <div class="lb-bottom-bar" role="region" aria-label="标点漫游">
                            <button type="button" class="icon-btn icon-btn-sm" data-action="lb-mark-step" data-delta="-1">${icon("chevron-left")}</button>
                            <button type="button" class="lb-stepper-info" data-action="open-mark-pop" data-mark-id="${esc(focusedMark.markId)}">
                                <span class="mark-key-badge num" style="background:${focusedMark.color};margin:0">${esc(focusedMark.key)}</span>
                                <span class="lb-stepper-text">${esc(focusedMark.label)}</span>
                                <span class="num" style="color:var(--text-muted);font-size:12px">${lb.activeMarkIdx + 1}/${activeMarks.length}</span>
                            </button>
                            <button type="button" class="icon-btn icon-btn-sm" data-action="lb-mark-step" data-delta="1">${icon("chevron-right")}</button>
                        </div>
                    ` : ""}
                </div>
            </div>
        `;
        bindLightboxStageEvents();
    }

    function computeLbBoxSize(paneCount) {
        const vw = window.innerWidth - (paneCount === 2 ? 54 : 36);
        const vh = window.innerHeight - 134;
        const maxW = Math.max(220, vw / paneCount);
        const aspect = 16 / 10;
        let baseW = Math.min(maxW, vh * aspect), baseH = baseW / aspect;
        if (baseH > vh) { baseH = vh; baseW = baseH * aspect; }
        return { w: Math.round(baseW * state.lightbox.scale), h: Math.round(baseH * state.lightbox.scale) };
    }

    function renderLbMarksHtml(item, boxW, boxH, board) {
        if (state.lightbox.hideMarks) return "";
        const marks = item.marksKey ? (MARKS.byKey[item.marksKey] || []).filter(m => !state.hiddenCats.has(m.categoryId)) : [];
        const focusedMark = marks[state.lightbox.activeMarkIdx] || null;
        const input = marks.map(m => ({
            id: m.markId, mark: m,
            box: { x: (m.box.x / 100) * boxW, y: (m.box.y / 100) * boxH, w: (m.box.w / 100) * boxW, h: (m.box.h / 100) * boxH },
            compactWidth: estTextW(m.key) + 16, fullWidth: estTextW(m.key) + 20 + estTextW(m.label), height: 22,
        }));
        const placed = layoutMarkLabelsOnline(boxW, boxH, input, false);
        const lines = placed.filter(p => p.leader).map(p => `<line x1="${p.leader.x1}" y1="${p.leader.y1}" x2="${p.leader.x2}" y2="${p.leader.y2}" stroke="${p.mark.color}" stroke-width="1.5" stroke-dasharray="3 2" opacity="0.9"/>`).join("");
        const userBoxes = board.draft.annotations.filter(a => a.figureId === item.id && a.box && !a.markId);

        return `
            <svg class="fig-leaders" viewBox="0 0 ${boxW} ${boxH}" aria-hidden="true">${lines}</svg>
            ${placed.map(p => {
                const m = p.mark;
                const replied = board.draft.annotations.some(a => a.markId === m.markId);
                const isFoc = focusedMark && focusedMark.markId === m.markId;
                return `
                    <div class="agent-box ${isFoc ? "is-hovered" : ""}" style="left:${m.box.x}%;top:${m.box.y}%;width:${m.box.w}%;height:${m.box.h}%;border-color:${m.color}"></div>
                    <button type="button" class="agent-pill num ${replied ? "is-replied" : ""} ${isFoc ? "is-hovered" : ""}" style="left:${p.x}px;top:${p.y}px;background:${m.color}" data-action="open-mark-pop" data-mark-id="${esc(m.markId)}">
                        <span>${esc(m.key)}</span>${!p.compact ? `<span>${esc(m.label)}</span>` : ""}${replied ? `<span aria-hidden="true">✓</span>` : ""}
                    </button>
                `;
            }).join("")}
            ${userBoxes.map((ann, idx) => `<div class="user-box" style="left:${ann.box.x}%;top:${ann.box.y}%;width:${ann.box.w}%;height:${ann.box.h}%"></div><button type="button" class="user-pin num" data-action="edit-ann-pop" data-ann-id="${ann.id}" style="left:${ann.box.x}%;top:max(4px, calc(${ann.box.y}% - 24px))">#${idx + 1}</button>`).join("")}
        `;
    }

    function renderLbSingle(item, board) {
        const { w, h } = computeLbBoxSize(1);
        return `<div class="lb-canvas-box" data-lb-draw-target="${item.id}" data-lb-title="${esc(item.title)}" data-nbdev-no-zoom style="width:${w}px;height:${h}px;transform:translate3d(${state.lightbox.panX}px,${state.lightbox.panY}px,0)"><img src="${esc(item.src)}" alt="${esc(item.title)}" data-nbdev-no-zoom>${renderLbMarksHtml(item, w, h, board)}</div>`;
    }
    function renderLbSide(pair, board) {
        const { w, h } = computeLbBoxSize(2);
        return `<div class="lb-side-grid">${[pair.left, pair.right].map(pane => `<div class="lb-pane"><span class="lb-pane-tag">${esc(pane.caption)}</span><div class="lb-canvas-box" data-lb-draw-target="${pane.id}" data-lb-title="${esc(pane.title)}" data-nbdev-no-zoom style="width:${w}px;height:${h}px;transform:translate3d(${state.lightbox.panX}px,${state.lightbox.panY}px,0)"><img src="${esc(pane.src)}" alt="${esc(pane.title)}" data-nbdev-no-zoom>${renderLbMarksHtml(pane, w, h, board)}</div></div>`).join("")}</div>`;
    }
    function renderLbOverlay(pair, board) {
        const { w, h } = computeLbBoxSize(1);
        const { panX, panY, splitPct } = state.lightbox;
        return `<div class="lb-canvas-box" id="lb-overlay-box" data-lb-draw-target="${pair.left.id}" data-lb-title="${esc(pair.left.title)}" data-nbdev-no-zoom style="width:${w}px;height:${h}px;overflow:hidden;transform:translate3d(${panX}px,${panY}px,0)"><img src="${esc(pair.right.src)}" alt="${esc(pair.right.title)}" data-nbdev-no-zoom style="position:absolute;inset:0"><span class="lb-pane-tag is-right">${esc(pair.right.caption)}</span><div style="position:absolute;inset:0;clip-path:inset(0 ${100 - splitPct}% 0 0)"><img src="${esc(pair.left.src)}" alt="${esc(pair.left.title)}" data-nbdev-no-zoom style="position:absolute;inset:0"><span class="lb-pane-tag">${esc(pair.left.caption)}</span>${renderLbMarksHtml(pair.left, w, h, board)}</div>${!state.lightbox.annotate ? `<div class="lb-split-line" id="lb-split-handle" role="slider" tabindex="0" aria-label="对比分割线" aria-valuemin="5" aria-valuemax="95" aria-valuenow="${Math.round(splitPct)}" style="left:${splitPct}%"><span class="lb-split-knob">${icon("move-horizontal")}</span></div>` : ""}</div>`;
    }

    function bindLightboxStageEvents() {
        const stage = document.getElementById("lb-stage");
        if (!stage) return;
        stage.addEventListener("wheel", (e) => {
            e.preventDefault();
            const next = Math.min(5, Math.max(1, Math.round(state.lightbox.scale * (e.deltaY < 0 ? 1.18 : 1 / 1.18) * 100) / 100));
            if (next === 1) { state.lightbox.panX = 0; state.lightbox.panY = 0; }
            state.lightbox.scale = next;
            renderLightbox();
        }, { passive: false });
        const splitHandle = document.getElementById("lb-split-handle");
        if (splitHandle) {
            splitHandle.addEventListener("pointerdown", (e) => {
                e.stopPropagation(); e.preventDefault();
                const box = document.getElementById("lb-overlay-box").getBoundingClientRect();
                const onMove = (ev) => { state.lightbox.splitPct = Math.round(Math.min(96, Math.max(4, ((ev.clientX - box.left) / box.width) * 100)) * 10) / 10; renderLightbox(); };
                const onUp = () => { window.removeEventListener("pointermove", onMove); window.removeEventListener("pointerup", onUp); };
                window.addEventListener("pointermove", onMove); window.addEventListener("pointerup", onUp);
            });
        }
        stage.addEventListener("pointerdown", (e) => {
            if (e.button !== 0 || e.target.closest("button") || e.target.closest("#lb-split-handle") || e.target.closest(".lb-bottom-dock")) return;
            if (state.lightbox.annotate) {
                const targetBox = e.target.closest("[data-lb-draw-target]");
                if (!targetBox) return;
                e.preventDefault();
                startBoxDrawing(e, targetBox, targetBox.getAttribute("data-lb-draw-target"), targetBox.getAttribute("data-lb-title"));
                return;
            }
            const sx = e.clientX, sy = e.clientY, ox = state.lightbox.panX, oy = state.lightbox.panY;
            const clickedOutside = !e.target.closest(".lb-canvas-box");
            let moved = false;
            if (state.lightbox.scale > 1.05) stage.classList.add("is-grabbing");
            const onMove = (ev) => {
                const dx = ev.clientX - sx, dy = ev.clientY - sy;
                if (Math.hypot(dx, dy) > 5) moved = true;
                if (state.lightbox.scale <= 1.05) return;
                state.lightbox.panX = Math.round(ox + dx);
                state.lightbox.panY = Math.round(oy + dy);
                for (const b of stage.querySelectorAll(".lb-canvas-box")) b.style.transform = `translate3d(${state.lightbox.panX}px,${state.lightbox.panY}px,0)`;
            };
            const onUp = () => {
                stage.classList.remove("is-grabbing");
                window.removeEventListener("pointermove", onMove);
                window.removeEventListener("pointerup", onUp);
                // 1-Tap Close: click outside image OR click image once at 100% zoom!
                if (!moved && (clickedOutside || state.lightbox.scale <= 1.05)) {
                    closeLightboxNow(false);
                }
            };
            window.addEventListener("pointermove", onMove); window.addEventListener("pointerup", onUp);
        });
    }

    function startBoxDrawing(downEvent, containerEl, figureId, excerpt) {
        const rect = containerEl.getBoundingClientRect();
        const preview = document.createElement("div");
        preview.className = "draw-preview-rect";
        containerEl.appendChild(preview);
        const sx = downEvent.clientX, sy = downEvent.clientY;
        const update = (cx, cy) => {
            const l = Math.max(0, Math.min(sx, cx) - rect.left), t = Math.max(0, Math.min(sy, cy) - rect.top);
            const r = Math.min(rect.width, Math.max(sx, cx) - rect.left), b = Math.min(rect.height, Math.max(sy, cy) - rect.top);
            preview.style.left = `${l}px`; preview.style.top = `${t}px`; preview.style.width = `${Math.max(0, r - l)}px`; preview.style.height = `${Math.max(0, b - t)}px`;
        };
        update(sx, sy);
        const onMove = (ev) => update(ev.clientX, ev.clientY);
        const onUp = (ev) => {
            window.removeEventListener("pointermove", onMove); window.removeEventListener("pointerup", onUp); preview.remove();
            const l = Math.max(0, Math.min(sx, ev.clientX) - rect.left), t = Math.max(0, Math.min(sy, ev.clientY) - rect.top);
            const r = Math.min(rect.width, Math.max(sx, ev.clientX) - rect.left), b = Math.min(rect.height, Math.max(sy, ev.clientY) - rect.top);
            if (r - l < 10 || b - t < 10) return;
            openMarkPopover({
                kind: "new-box", figureId, excerpt,
                box: { x: Math.round((l / rect.width) * 1000) / 10, y: Math.round((t / rect.height) * 1000) / 10, w: Math.round(((r - l) / rect.width) * 1000) / 10, h: Math.round(((b - t) / rect.height) * 1000) / 10 },
                anchorX: Math.min(window.innerWidth - 360, Math.max(12, rect.left + l)),
                anchorY: Math.min(window.innerHeight - 200, Math.max(56, rect.top + b + 8)),
            });
        };
        window.addEventListener("pointermove", onMove); window.addEventListener("pointerup", onUp);
    }

    // ---- Popovers ----
    function openPopover(kind, anchorEl) {
        const panel = document.getElementById("popover-panel");
        if (state.activePopover && state.activePopover.kind === kind) { closePopover(); return; }
        closeMarkPopover();
        state.activePopover = { kind, anchorEl };
        const board = currentBoard();
        let html = "";
        if (kind === "switch-board") {
            html = `<div class="menu-section-label">切换评审板</div>` + Object.values(state.boards).map(b => {
                const bs = boardStats(b);
                const statusTxt = b.adoption === "adopted" ? "已采纳" : b.adoption === "waiting" ? "待采纳" : `待答 ${bs.pendingQs.length}`;
                return `<button type="button" class="menu-item" data-action="open-board" data-board="${b.id}"><span class="menu-item-left">${b.id === board.id ? icon("check") : `<span style="width:14px"></span>`}<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">${esc(b.title)}</span></span><span class="num" style="font-size:12px;color:var(--text-muted);flex:none">${statusTxt}</span></button>`;
            }).join("");
        } else if (kind === "versions") {
            html = `<div class="menu-section-label">切换版本</div>` + board.versions.map(v => `<button type="button" class="menu-item" data-action="switch-version" data-ver="${v}"><span class="menu-item-left">${v === board.viewingVersion ? icon("check") : `<span style="width:14px"></span>`}<span class="num">v${v}${v === board.latestVersion ? "（最新）" : "（旧版只读）"}</span></span></button>`).join("");
        } else if (kind === "viewport") {
            html = `<div class="menu-section-label">模拟宽度</div>` + [["auto", "自适应全宽"], ["1440", "1440px 桌面"], ["390", "390px 手机"]].map(([id, label]) => `<button type="button" class="menu-item" data-action="set-viewport" data-vp="${id}"><span class="menu-item-left">${state.viewport === id ? icon("check") : `<span style="width:14px"></span>`}<span>${label}</span></span></button>`).join("") + `<div class="menu-sep"></div><button type="button" class="menu-item" data-action="toggle-fullscreen"><span class="menu-item-left">${icon(state.fullscreen ? "minimize" : "maximize")}<span>${state.fullscreen ? "退出全屏" : "全屏画布"}</span></span></button>`;
        } else if (kind === "more") {
            html = `
                <button type="button" class="menu-item" data-action="open-sheet" data-tab="all"><span class="menu-item-left">${icon("list-checks")}<span>打开全部题目</span></span></button>
                <button type="button" class="menu-item" data-action="open-sheet" data-tab="history"><span class="menu-item-left">${icon("history")}<span>答复记录与采纳状态</span></span></button>
                <div class="menu-sep"></div>
                <div class="menu-section-label">核对单画法</div>
                <button type="button" class="menu-item" data-action="set-sheet-style" data-sstyle="drawer"><span class="menu-item-left">${state.sheetStyle !== "slip" ? icon("check") : `<span style="width:14px"></span>`}<span>宣纸贴边抽屉</span></span></button>
                <button type="button" class="menu-item" data-action="set-sheet-style" data-sstyle="slip"><span class="menu-item-left">${state.sheetStyle === "slip" ? icon("check") : `<span style="width:14px"></span>`}<span>悬浮纸签卡片</span></span></button>
                <div class="menu-sep"></div>
                <div class="menu-section-label">演练与重置</div>
                <button type="button" class="menu-item" data-action="open-board" data-board="fallback-board"><span class="menu-item-left">${icon("alert-triangle")}<span>页面里答不了时</span></span></button>
                <button type="button" class="menu-item" data-action="toggle-offline-sim"><span class="menu-item-left">${icon("wifi-off")}<span>${state.simulateOffline ? "关闭断线模拟" : "模拟下次提交断线"}</span></span>${state.simulateOffline ? icon("check") : ""}</button>
                <button type="button" class="menu-item" data-action="reset-demo"><span class="menu-item-left">${icon("rotate-ccw")}<span>重置演示数据</span></span></button>
                <div class="menu-sep"></div>
                <button type="button" class="menu-item is-danger" data-action="ask-close-review" ${board.state === "closed" ? "disabled" : ""}><span class="menu-item-left">${icon("x")}<span>关闭这份评审</span></span></button>
            `;
        } else if (kind === "q-jump") {
            html = `<div class="menu-section-label">按题直达</div>` + board.questions.map(q => {
                const isAns = Boolean(board.answers[q.id]), val = board.draft.values[q.id];
                const stateDot = isAns ? "ok" : val ? "accent" : (!q.onPage || q.stale || q.brokenCustomUi) ? "danger" : "warn";
                const stateTxt = isAns ? "已答" : val ? "已选" : !q.onPage ? "核对单答" : q.brokenCustomUi ? "核对单答" : "待答";
                return `<button type="button" class="menu-item" data-action="${q.onPage && !q.brokenCustomUi ? "jump-q" : "open-fallback-q"}" data-qid="${q.id}"><span class="menu-item-left"><span class="status-dot ${stateDot}"></span><span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap">Q${q.num} ${esc(q.label)}</span></span><span style="font-size:11.5px;color:var(--text-muted);flex:none">${stateTxt}</span></button>`;
            }).join("");
        } else if (kind === "status") {
            html = `<div class="menu-section-label">面板状态</div><div style="padding:6px 9px;font-size:12.5px;display:flex;flex-direction:column;gap:5px;color:var(--text-secondary)"><div>推送：${state.simulateOffline ? '<span style="color:var(--status-danger)">已断开</span>' : "已连接"}</div><div>herdr：已订阅</div><div>数据：刚刚读到</div></div>`;
        }
        panel.innerHTML = html;
        panel.classList.add("is-open");
        const rect = anchorEl.getBoundingClientRect();
        const pw = panel.offsetWidth || 240, ph = panel.offsetHeight || 160;
        let left = rect.left;
        if (left + pw > window.innerWidth - 12) left = Math.max(12, rect.right - pw);
        let top = rect.bottom + 6;
        if (top + ph > window.innerHeight - 12) top = Math.max(12, rect.top - ph - 6);
        panel.style.left = `${Math.round(left)}px`; panel.style.top = `${Math.round(top)}px`;
    }
    function closePopover() { state.activePopover = null; document.getElementById("popover-panel").classList.remove("is-open"); }

    function openMarkPopover(cfg) {
        closePopover();
        state.markPopover = cfg;
        state.markPopOpenedAt = performance.now();
        const pop = document.getElementById("mark-popover");
        const board = currentBoard();
        const ro = isReadOnly(board);

        if (cfg.kind === "question-bubble") {
            const q = board.questions.find(item => item.id === cfg.qid);
            if (!q) return;
            const val = board.draft.values[q.id];
            pop.innerHTML = `
                <div class="mark-pop-head">
                    <span class="q-badge-pill">Q${q.num}</span>
                    <span class="mark-pop-title">${esc(q.label)}</span>
                    <button type="button" class="icon-btn icon-btn-sm" data-action="close-mark-pop">${icon("x")}</button>
                </div>
                <div class="q-options">
                    ${q.options.map(opt => `<button type="button" class="q-opt ${val === opt.value ? "is-selected" : ""}" style="padding:8px 10px" data-action="pick-opt" data-qid="${q.id}" data-val="${esc(opt.value)}"><span class="q-radio"></span><span class="q-opt-title" style="font-size:13px">${esc(opt.label)}</span></button>`).join("")}
                </div>
            `;
        } else if (cfg.kind === "agent") {
            const m = MARKS.flatById[cfg.markId];
            if (!m) return;
            const existing = board.draft.annotations.find(a => a.markId === m.markId);
            pop.innerHTML = `
                <div class="mark-pop-head">
                    <span class="mark-key-badge num" style="background:${m.color};margin:0">${esc(m.key)}</span>
                    <span class="mark-pop-title">${esc(m.label)}</span>
                    <button type="button" class="icon-btn icon-btn-sm" data-action="close-mark-pop">${icon("x")}</button>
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
                <div class="mark-pop-head"><span class="inline-tag accent">新建标注</span><span class="mark-pop-title" style="font-size:13px">${esc(cfg.excerpt)}</span><button type="button" class="icon-btn icon-btn-sm" data-action="close-mark-pop">${icon("x")}</button></div>
                <textarea class="field-textarea" rows="2" id="mark-pop-input" placeholder="写一句要改的地方（Enter 保存）"></textarea>
                <div class="mark-pop-foot"><span style="font-size:12px;color:var(--text-muted)">Esc 取消</span><button type="button" class="btn btn-sm btn-primary" data-action="save-mark-pop">加入批签</button></div>
            `;
        } else if (cfg.kind === "edit-ann") {
            const ann = board.draft.annotations.find(a => a.id === cfg.annId);
            if (!ann) return;
            pop.innerHTML = `
                <div class="mark-pop-head"><span class="inline-tag accent">编辑标注</span><span class="mark-pop-title" style="font-size:13px">${esc(ann.excerpt)}</span><button type="button" class="icon-btn icon-btn-sm" data-action="close-mark-pop">${icon("x")}</button></div>
                <textarea class="field-textarea" rows="2" id="mark-pop-input">${esc(ann.note)}</textarea>
                <div class="mark-pop-foot"><button type="button" class="btn btn-sm btn-danger-ghost" data-action="delete-mark-pop" data-ann-id="${ann.id}">删除</button><button type="button" class="btn btn-sm btn-primary" data-action="save-mark-pop">更新</button></div>
            `;
        }
        pop.classList.add("is-open");
        pop.style.left = `${Math.round(Math.min(window.innerWidth - 364, Math.max(12, cfg.anchorX ?? window.innerWidth / 2 - 175)))}px`;
        pop.style.top = `${Math.round(Math.min(window.innerHeight - 250, Math.max(52, cfg.anchorY ?? 140)))}px`;
        const inp = document.getElementById("mark-pop-input");
        if (inp) {
            inp.focus();
            inp.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); saveMarkPopover(); } });
        }
    }
    function closeMarkPopover() { state.markPopover = null; document.getElementById("mark-popover").classList.remove("is-open"); }

    function saveMarkPopover(quickText) {
        const cfg = state.markPopover;
        if (!cfg) return;
        const inp = document.getElementById("mark-pop-input");
        const text = (quickText !== undefined ? quickText : (inp ? inp.value : "")).trim();
        if (!text) return;
        const board = currentBoard(), anns = board.draft.annotations;
        if (cfg.kind === "agent") {
            const m = MARKS.flatById[cfg.markId];
            const existing = anns.find(a => a.markId === m.markId);
            if (existing) existing.note = text;
            else anns.push({ id: `ann-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`, markId: m.markId, markKey: m.key, color: m.color, figureId: `${m.figureId}-left`, excerpt: m.label, box: m.box, note: text, missing: false });
        } else if (cfg.kind === "new-box" || cfg.kind === "new-el") {
            anns.push({ id: `ann-${Date.now()}-${Math.random().toString(16).slice(2, 6)}`, markId: null, markKey: null, color: null, figureId: cfg.figureId || null, excerpt: cfg.excerpt, box: cfg.box || null, note: text, missing: false });
        } else if (cfg.kind === "edit-ann") {
            const ann = anns.find(a => a.id === cfg.annId);
            if (ann) ann.note = text;
        }
        closeMarkPopover();
        renderAll();
    }

    function openModal(html) { document.getElementById("modal-box").innerHTML = html; document.getElementById("modal-scrim").classList.add("is-open"); state.modal = true; }
    function closeModal() { document.getElementById("modal-scrim").classList.remove("is-open"); state.modal = false; }
    function renderAnnotateBanner() { document.getElementById("annotate-banner").hidden = !state.annotateMode; if (!state.annotateMode) document.getElementById("annotate-hover-outline").style.display = "none"; }

    function runSubmit() {
        const board = currentBoard(), stats = boardStats(board);
        if (stats.requiredMissing.length > 0 || state.submitting) return;
        state.submitting = true; state.submitError = null; renderSheet();
        setTimeout(() => {
            state.submitting = false;
            if (state.simulateOffline) {
                state.submitError = "连接面板失败（模拟断线），草稿已保留，恢复后重试";
                state.simulateOffline = false;
                renderTopbar(); renderSheet(); return;
            }
            const d = board.draft, now = "刚刚", summaryLines = [], valMap = {};
            for (const qid of stats.chosenIds) {
                const q = board.questions.find(item => item.id === qid);
                if (!q) continue;
                const v = d.values[qid] ?? board.answers[qid]?.value, cm = (d.comments[qid] || "").trim(), atts = d.attachments.filter(a => a.questionId === qid);
                if (v !== undefined) {
                    board.answers[qid] = { value: v, comment: cm, attachments: atts, version: board.latestVersion, submittedAt: now };
                    valMap[qid] = optionLabel(q, v);
                    summaryLines.push(`Q${q.num} ${q.label}：${valMap[qid]}`);
                } else if (cm) summaryLines.push(`Q${q.num}（说明）：${cm}`);
            }
            for (const ann of d.annotations) summaryLines.push(`${ann.markKey ? ann.markKey + "：" : "标注："}${ann.note}`);
            const titleParts = [];
            if (stats.chosenIds.length > 0) titleParts.push(`答了 ${stats.chosenIds.length} 题`);
            if (stats.annCount > 0) titleParts.push(`${stats.annCount} 条标注`);
            if (titleParts.length === 0) titleParts.push(d.note.trim() ? "已交备注" : "已跳过并提交");
            const titleStr = titleParts.join(" · ");
            board.history.unshift({
                answerId: `ans-${Date.now()}`, version: board.latestVersion, submittedAt: now, by: "面板", summary: titleStr,
                note: d.note.trim(), values: valMap, annotations: d.annotations.map(a => ({ ...a })),
                attachments: d.attachments.map(a => ({ ...a, caption: a.questionId ? "单题附图" : "整份备注" })),
            });
            board.adoption = "waiting";
            board.draft = { values: {}, comments: {}, commentOpen: {}, editing: {}, note: "", attachments: [], annotations: [] };
            state.annotateMode = false;
            state.lastReceipt = { boardId: board.id, title: `已提交（${titleStr}）`, lines: summaryLines.length > 0 ? summaryLines : ["无具体变更项"] };
            renderAll();
        }, 380);
    }

    function openBoard(boardId, openHistory = false) {
        if (!state.boards[boardId]) return;
        state.boardId = boardId; state.view = "artifact"; state.navCollapsed = true; state.navDrawerOpen = false;
        state.annotateMode = false; state.dockMinimized = false; state.submitError = null;
        closePopover(); closeMarkPopover();
        const stats = boardStats(currentBoard());
        if (openHistory) { state.sheetOpen = true; state.sheetTab = "history"; }
        else if (stats.askOnlyPending.length > 0) { state.sheetOpen = true; state.sheetTab = "digest"; }
        else { state.sheetOpen = false; state.sheetTab = "digest"; }
        renderAll();
        document.getElementById("canvas-scroll").scrollTop = 0;
    }

    function scrollCanvasTo(el, instant = false) {
        const scroller = document.getElementById("canvas-scroll");
        if (!scroller || !el) return;
        const navH = scroller.querySelector(".board-nav")?.offsetHeight || 36;
        const top = Math.max(0, el.offsetTop - navH - 2);
        scroller.scrollTo({ top, behavior: instant ? "auto" : "smooth" });
    }

    function jumpToQuestion(qid, instant = false) {
        closePopover();
        if (window.innerWidth < 640) { state.sheetOpen = false; renderSheet(); }
        const el = document.getElementById(`scene-${qid}`);
        if (!el) return;
        scrollCanvasTo(el, instant);
        if (!instant) {
            el.classList.remove("is-flashing"); void el.offsetWidth; el.classList.add("is-flashing");
        }
    }

    function revealAnnotation(annId) {
        const board = currentBoard();
        const ann = board.draft.annotations.find(a => a.id === annId) || board.history.flatMap(h => h.annotations || []).find(a => a.id === annId);
        if (!ann || ann.missing) return;
        if (window.innerWidth < 640) { state.sheetOpen = false; renderSheet(); }
        if (ann.figureId) {
            const figEl = document.querySelector(`[data-fig-stage="${ann.figureId}"]`);
            if (figEl) {
                scrollCanvasTo(figEl.closest(".scene-q") || figEl, false);
                const box = figEl.querySelector(`[data-user-box="${ann.id}"]`);
                if (box) { box.classList.remove("is-flashing"); void box.offsetWidth; box.classList.add("is-flashing"); }
            }
        }
    }

    // ---- Global Events ----
    document.addEventListener("click", (e) => {
        if (state.activePopover && !e.target.closest("#popover-panel") && !e.target.closest("[data-action='open-popover']")) closePopover();
        if (state.markPopover && (performance.now() - state.markPopOpenedAt > 260) && !e.target.closest("#mark-popover") && !e.target.closest("[data-action='open-mark-pop']") && !e.target.closest("[data-action='edit-ann-pop']") && !e.target.closest("[data-action='open-q-bubble']")) closeMarkPopover();

        const scrollLink = e.target.closest("[data-scroll-to]");
        if (scrollLink) {
            e.preventDefault();
            scrollCanvasTo(document.getElementById(scrollLink.getAttribute("data-scroll-to")), false);
            return;
        }

        const figImg = e.target.closest("#canvas-scroll [data-fig-stage] img");
        if (figImg && !state.annotateMode) {
            const stage = figImg.closest("[data-fig-stage]");
            state.lightbox = { ...state.lightbox, open: true, index: Number(stage.getAttribute("data-lb-idx") || 0), scale: 1, panX: 0, panY: 0, annotate: false, activeMarkIdx: 0 };
            renderLightbox();
            return;
        }

        const btn = e.target.closest("[data-action]");
        if (!btn) return;
        const action = btn.getAttribute("data-action");
        const board = currentBoard();

        switch (action) {
            case "go-home": state.view = "home"; state.sheetOpen = false; state.annotateMode = false; state.navCollapsed = false; state.navDrawerOpen = false; closePopover(); closeMarkPopover(); renderAll(); break;
            case "toggle-nav": if (window.innerWidth < 1024) state.navDrawerOpen = !state.navDrawerOpen; else state.navCollapsed = !state.navCollapsed; renderLeftRail(); renderTopbar(); break;
            case "toggle-theme": applyAppearance(state.appearance === "dark" ? "light" : "dark"); renderTopbar(); break;
            case "open-board": openBoard(btn.getAttribute("data-board"), false); break;
            case "open-board-history": openBoard(btn.getAttribute("data-board"), true); break;
            case "open-popover": openPopover(btn.getAttribute("data-pop"), btn); break;
            case "switch-version": board.viewingVersion = Number(btn.getAttribute("data-ver")); state.annotateMode = false; closePopover(); renderAll(); break;
            case "set-viewport": state.viewport = btn.getAttribute("data-vp"); closePopover(); renderTopbar(); renderCanvas(); break;
            case "toggle-fullscreen": state.fullscreen = !state.fullscreen; closePopover(); renderTopbar(); break;
            case "toggle-annotate": if (!isReadOnly(board)) { state.annotateMode = !state.annotateMode; renderAll(); } break;
            case "exit-annotate": state.annotateMode = false; renderAll(); break;
            case "start-annotate-from-sheet": state.sheetOpen = false; state.annotateMode = true; renderAll(); break;
            case "minimize-dock": state.dockMinimized = true; renderDock(); break;
            case "restore-dock": state.dockMinimized = false; renderDock(); break;
            case "open-sheet": closePopover(); state.sheetOpen = true; if (btn.getAttribute("data-tab")) state.sheetTab = btn.getAttribute("data-tab"); renderAll(); break;
            case "toggle-sheet": state.sheetOpen = !state.sheetOpen; renderAll(); break;
            case "close-sheet": state.sheetOpen = false; renderAll(); break;
            case "set-sheet-tab": state.sheetTab = btn.getAttribute("data-tab"); renderSheet(); break;
            case "set-sheet-style": state.sheetStyle = btn.getAttribute("data-sstyle") === "slip" ? "slip" : "drawer"; closePopover(); state.sheetOpen = true; renderSheet(); break;
            case "toggle-slip-note": state.slipNoteOpen = true; renderSheet(); document.querySelector("[data-board-note]")?.focus(); break;
            case "open-fallback-q": closePopover(); state.sheetOpen = true; state.sheetTab = "all"; renderAll(); break;
            case "set-q-view": state.qViewMode[btn.getAttribute("data-qid")] = btn.getAttribute("data-vmode"); renderCanvas(); break;
            case "set-q6-screen": state.q6RedScreen = btn.getAttribute("data-scr"); state.q6SeenScreens.add(state.q6RedScreen); renderCanvas(); break;
            case "open-q-bubble": {
                e.stopPropagation();
                const r = btn.getBoundingClientRect();
                openMarkPopover({ kind: "question-bubble", qid: btn.getAttribute("data-qid"), anchorX: r.left, anchorY: r.bottom + 8 });
                break;
            }
            case "pick-opt": {
                if (isReadOnly(board)) return;
                const qid = btn.getAttribute("data-qid"), val = btn.getAttribute("data-val");
                board.draft.values[qid] = val;
                if (val === "__other__") board.draft.commentOpen[qid] = true;
                state.lastReceipt = null; state.submitError = null;
                if (state.markPopover?.kind === "question-bubble") closeMarkPopover();
                renderCanvas();
                renderDock();
                if (state.sheetOpen) renderSheet();
                if (state.lightbox.open) renderLightbox();
                break;
            }
            case "open-q-comment": {
                const qid = btn.getAttribute("data-qid");
                board.draft.commentOpen[qid] = !board.draft.commentOpen[qid];
                renderCanvas();
                if (board.draft.commentOpen[qid]) document.querySelector(`[data-q-comment="${qid}"]`)?.focus();
                break;
            }
            case "clear-q": { const qid = btn.getAttribute("data-qid"); delete board.draft.values[qid]; delete board.draft.comments[qid]; delete board.draft.commentOpen[qid]; board.draft.attachments = board.draft.attachments.filter(a => a.questionId !== qid); renderAll(); break; }
            case "start-edit-q": { const qid = btn.getAttribute("data-qid"); const ans = board.answers[qid]; if (ans) { board.draft.values[qid] = ans.value; if (ans.comment) { board.draft.comments[qid] = ans.comment; board.draft.commentOpen[qid] = true; } board.draft.editing[qid] = true; } renderAll(); break; }
            case "cancel-edit-q": { const qid = btn.getAttribute("data-qid"); delete board.draft.values[qid]; delete board.draft.comments[qid]; delete board.draft.commentOpen[qid]; delete board.draft.editing[qid]; renderAll(); break; }
            case "attach-sample": {
                if (isReadOnly(board)) return;
                const rawQid = btn.getAttribute("data-qid"), qid = rawQid === "" ? null : rawQid;
                const samples = [{ name: "参考截图-聊天页.webp", src: "img/chat.webp" }, { name: "参考截图-改稿对比.webp", src: "img/diff.webp" }, { name: "参考截图-主页.webp", src: "img/home.webp" }];
                const pick = samples[board.draft.attachments.length % samples.length];
                board.draft.attachments.push({ id: `att-${Date.now()}-${Math.random().toString(16).slice(2, 5)}`, questionId: qid, name: pick.name, src: pick.src });
                renderAll(); break;
            }
            case "remove-att": board.draft.attachments = board.draft.attachments.filter(a => a.id !== btn.getAttribute("data-att-id")); renderAll(); break;
            case "jump-q": jumpToQuestion(btn.getAttribute("data-qid")); break;
            case "toggle-cat": { const cid = btn.getAttribute("data-cat"); if (state.hiddenCats.has(cid)) state.hiddenCats.delete(cid); else state.hiddenCats.add(cid); renderCanvas(); break; }
            case "open-mark-pop": { e.stopPropagation(); const r = btn.getBoundingClientRect(); openMarkPopover({ kind: "agent", markId: btn.getAttribute("data-mark-id"), anchorX: r.left, anchorY: r.bottom + 8 }); break; }
            case "edit-ann-pop": { e.stopPropagation(); const r = btn.getBoundingClientRect(); openMarkPopover({ kind: "edit-ann", annId: btn.getAttribute("data-ann-id"), anchorX: r.left, anchorY: r.bottom + 8 }); break; }
            case "close-mark-pop": closeMarkPopover(); break;
            case "save-mark-pop": saveMarkPopover(btn.getAttribute("data-quick") || undefined); break;
            case "delete-mark-pop": board.draft.annotations = board.draft.annotations.filter(a => a.id !== btn.getAttribute("data-ann-id")); closeMarkPopover(); renderAll(); break;
            case "reveal-ann": revealAnnotation(btn.getAttribute("data-ann-id")); break;
            case "start-edit-ann": { const aid = btn.getAttribute("data-ann-id"); const ann = board.draft.annotations.find(a => a.id === aid); if (!ann) return; state.editingAnnId = aid; state.editingAnnText = ann.note; renderSheet(); document.getElementById("inline-ann-edit")?.focus(); break; }
            case "cancel-edit-ann": state.editingAnnId = null; renderSheet(); break;
            case "save-edit-ann": { const aid = btn.getAttribute("data-ann-id"); const val = (document.getElementById("inline-ann-edit")?.value || "").trim(); if (!val) return; const ann = board.draft.annotations.find(a => a.id === aid); if (ann) ann.note = val; state.editingAnnId = null; renderAll(); break; }
            case "remove-ann": board.draft.annotations = board.draft.annotations.filter(a => a.id !== btn.getAttribute("data-ann-id")); renderAll(); break;
            case "toggle-skipped": state.showSkippedQuestions = !state.showSkippedQuestions; renderSheet(); break;
            case "submit-answer": runSubmit(); break;
            case "toggle-offline-sim": state.simulateOffline = !state.simulateOffline; closePopover(); renderTopbar(); if (state.sheetOpen) renderSheet(); showToast(state.simulateOffline ? "已开启：下次提交将模拟断线" : "已关闭断线模拟", state.simulateOffline ? "warn" : "neutral"); break;
            case "manual-notify": { const tb = state.boards[btn.getAttribute("data-board")] || board; tb.notifyState = "delivered"; showToast(`已提醒会话 ${tb.asker.pane}`, "success"); renderAll(); break; }
            case "skip-notify": { const tb = state.boards[btn.getAttribute("data-board")] || board; tb.notifyState = "skipped"; renderAll(); break; }
            case "simulate-adopt": { const tb = state.boards[btn.getAttribute("data-board")] || board; tb.adoption = "adopted"; tb.adoptedAt = "刚刚"; tb.adoptedSummary = "会话已读答复并写入任务记录"; showToast("Agent 已采纳", "success"); renderAll(); break; }
            case "open-replaced-modal": {
                const tb = state.boards[btn.getAttribute("data-board")] || board, rep = tb.asker.replacedBy;
                openModal(`<h3>发送给当前会话</h3><p>原提问会话 <strong>${esc(tb.asker.short)}</strong> 已退，窗格 ${esc(tb.asker.pane)} 上现在是 <strong>${esc(rep.name)}（${esc(rep.short)}）</strong>。</p><textarea class="field-textarea" rows="3">我在面板上答复了 ${esc(tb.workId)}/${esc(tb.taskId)} 的评审，请读一下最新答复并记进任务记录。</textarea><div class="modal-actions"><button type="button" class="btn btn-ghost" data-action="close-modal">暂不通知</button><button type="button" class="btn btn-primary" data-action="confirm-replaced-send" data-board="${tb.id}">发送消息</button></div>`);
                break;
            }
            case "confirm-replaced-send": { const tb = state.boards[btn.getAttribute("data-board")] || board; tb.notifyState = "delivered"; closeModal(); showToast(`已发给新会话 ${tb.asker.replacedBy.short}`, "success"); renderAll(); break; }
            case "ask-close-review": {
                closePopover(); const pend = boardStats(board).pendingQs.length;
                openModal(`<h3>关闭这份评审？</h3><p>${pend > 0 ? `没答的 ${pend} 道题会撤回，不再进待审首页；` : ""}已答记录保留，未交草稿清空。</p><div class="modal-actions"><button type="button" class="btn btn-ghost" data-action="close-modal">取消</button><button type="button" class="btn btn-primary" style="background:var(--status-danger)" data-action="confirm-close-review">关闭评审</button></div>`);
                break;
            }
            case "confirm-close-review": board.state = "closed"; board.draft = { values: {}, comments: {}, commentOpen: {}, editing: {}, note: "", attachments: [], annotations: [] }; closeModal(); renderAll(); break;
            case "close-modal": closeModal(); break;
            case "reset-demo": closePopover(); state.boards = createInitialBoards(); state.lastReceipt = null; state.submitError = null; state.simulateOffline = false; state.sheetOpen = false; state.annotateMode = false; renderAll(); break;
            case "toggle-rest-works": state.showRestWorks = !state.showRestWorks; renderHome(); break;
            case "toggle-conflict-demo": state.showConflictDetail = !state.showConflictDetail; renderHome(); break;
            // Lightbox
            case "open-lightbox": e.stopPropagation(); state.lightbox = { ...state.lightbox, open: true, index: Number(btn.getAttribute("data-lb-idx") || 0), scale: 1, panX: 0, panY: 0, annotate: false, activeMarkIdx: 0 }; renderLightbox(); break;
            case "lb-close": closeLightboxNow(false); break;
            case "lb-mode": state.lightbox.mode = btn.getAttribute("data-mode"); state.lightbox.scale = 1; state.lightbox.panX = 0; state.lightbox.panY = 0; renderLightbox(); break;
            case "lb-zoom": { const next = Math.min(5, Math.max(1, Math.round(state.lightbox.scale * (Number(btn.getAttribute("data-dir")) > 0 ? 1.25 : 0.8) * 100) / 100)); if (next === 1) { state.lightbox.panX = 0; state.lightbox.panY = 0; } state.lightbox.scale = next; renderLightbox(); break; }
            case "lb-zoom-reset": state.lightbox.scale = 1; state.lightbox.panX = 0; state.lightbox.panY = 0; renderLightbox(); break;
            case "lb-step": state.lightbox.index = (state.lightbox.index + Number(btn.getAttribute("data-delta")) + GAP_GALLERY.length) % GAP_GALLERY.length; state.lightbox.scale = 1; state.lightbox.panX = 0; state.lightbox.panY = 0; state.lightbox.activeMarkIdx = 0; renderLightbox(); break;
            case "lb-toggle-annotate": state.lightbox.annotate = !state.lightbox.annotate; renderLightbox(); break;
            case "lb-toggle-marks": state.lightbox.hideMarks = !state.lightbox.hideMarks; renderLightbox(); break;
            case "lb-mark-step": {
                const item = GAP_GALLERY[state.lightbox.index];
                const marks = item?.marksKey ? (MARKS.byKey[item.marksKey] || []).filter(m => !state.hiddenCats.has(m.categoryId)) : [];
                if (marks.length > 0) { state.lightbox.activeMarkIdx = (state.lightbox.activeMarkIdx + Number(btn.getAttribute("data-delta")) + marks.length) % marks.length; renderLightbox(); }
                break;
            }
        }
    });

    document.getElementById("sheet-scrim").addEventListener("click", () => { state.sheetOpen = false; renderAll(); });
    document.getElementById("nav-scrim").addEventListener("click", () => { state.navDrawerOpen = false; renderLeftRail(); });
    document.addEventListener("input", (e) => {
        const board = currentBoard();
        const qid = e.target.getAttribute("data-q-comment");
        if (qid) { board.draft.comments[qid] = e.target.value; renderDock(); return; }
        if (e.target.hasAttribute("data-board-note")) { board.draft.note = e.target.value; renderDock(); }
    });
    document.addEventListener("pointerover", (e) => {
        const h = e.target.closest("[data-hover-key], [data-hover-mark]");
        const key = h ? h.getAttribute("data-hover-key") : null;
        const id = h ? h.getAttribute("data-hover-mark") : null;
        if (key !== state.hoveredMarkKey || id !== state.hoveredMarkId) {
            state.hoveredMarkKey = key;
            state.hoveredMarkId = id;
            for (const el of document.querySelectorAll("[data-hover-key]")) {
                el.classList.toggle("is-hovered", Boolean(key && el.getAttribute("data-hover-key") === key));
            }
            for (const el of document.querySelectorAll("[data-hover-mark]:not([data-hover-key])")) {
                el.classList.toggle("is-hovered", Boolean(id && el.getAttribute("data-hover-mark") === id));
            }
        }
    });

    const canvasScroll = document.getElementById("canvas-scroll");
    canvasScroll.addEventListener("pointerdown", (e) => {
        if (!state.annotateMode || e.button !== 0) return;
        const figStage = e.target.closest("[data-fig-stage]");
        if (!figStage || e.target.closest("button")) return;
        e.preventDefault();
        startBoxDrawing(e, figStage, figStage.getAttribute("data-fig-stage"), figStage.getAttribute("data-fig-title") || "画布区域");
    });

    window.addEventListener("keydown", (e) => {
        const inText = e.target.tagName === "TEXTAREA" || e.target.tagName === "INPUT";
        if (e.key === "Escape") {
            if (state.modal) { closeModal(); return; }
            if (state.markPopover) { closeMarkPopover(); return; }
            if (state.activePopover) { closePopover(); return; }
            if (state.lightbox.open) { if (state.lightbox.annotate) { state.lightbox.annotate = false; renderLightbox(); return; } closeLightboxNow(false); return; }
            if (state.annotateMode) { state.annotateMode = false; renderAll(); return; }
            if (state.sheetOpen) { state.sheetOpen = false; renderAll(); return; }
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
        if (state.view === "artifact" && (e.key === "a" || e.key === "A") && !isReadOnly(currentBoard())) { e.preventDefault(); state.annotateMode = !state.annotateMode; renderAll(); }
        if (state.view === "home" && (e.key === "/" || ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "k"))) { e.preventDefault(); document.getElementById("home-search-input")?.focus(); }
    });

    let resizeTimer = null;
    window.addEventListener("resize", () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
            renderLeftRail(); renderTopbar();
            if (state.view === "artifact") layoutAllFigureOverlays();
            if (state.lightbox.open) renderLightbox();
        }, 120);
    });

    // ---- Boot + Optional Deep-Link Scene Positioning (inner scroller ONLY, never hijacks parent scroll!) ----
    hydrateIcons();
    renderAll();
    const applyInitialScene = () => {
        if (sceneParam === "group-why" || sceneParam === "why-group") {
            jumpToQuestion("why-group", true);
        } else if (sceneParam === "chat-fixes") {
            jumpToQuestion("chat-fixes", true);
        } else if (sceneParam === "q3") {
            jumpToQuestion("make-delegate", true);
        } else if (sceneParam === "q6" || sceneParam === "q8" || sceneParam === "start") {
            jumpToQuestion("start", true);
        } else if (sceneParam === "sheet") {
            jumpToQuestion("why-group", true);
        } else if (sceneParam === "lightbox") {
            state.lightbox = { ...state.lightbox, open: true, index: gIdxOf("why-left"), scale: 1, panX: 0, panY: 0, annotate: false, activeMarkIdx: 0 };
            renderLightbox();
        }
    };
    applyInitialScene();
    requestAnimationFrame(() => {
        applyInitialScene();
        document.body.classList.add("is-ready");
    });
})();
