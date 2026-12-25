/* 外壳、状态、撤销、页面的重画与缩放动效。右栏、对账、底轨在 panels.js，历法在 calendar.js。 */
(function (root) {
    const W = root.Words, {esc, icon} = W, clone = Engine.clone;
    const $ = (s) => document.querySelector(s);
    const LEVEL_NAME = {era: "纪", year: "年", month: "月", day: "日", period: "时段"};
    const App = root.App = {
        world: null, past: [], future: [], prevSettings: null,
        ui: {theme: "light", narrow: false, compact: false, level: "day", mode: "date", line: "main", sel: null, people: [], tab: "open", view: "page", detail: null, ledger: null, edit: null, fork: null, cell: null, hot: new Set(), drawer: false, rail: true, openChapter: "22", cal: null, demo: "lines"},
        acts: {}, picks: {}, steps: {}, LEVEL_NAME,
    };
    const ui = App.ui;
    const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

    // ---------- 算 ----------
    const cache = new WeakMap();
    /** 世界对象不改写：每次改动换一个新对象，所以按对象记住求解结果就够了。 */
    App.sol = (w, line) => {
        let m = cache.get(w);
        if (!m) cache.set(w, (m = {}));
        return (m[line] ??= Engine.solve(w, line));
    };
    App.problems = (w) => Object.fromEntries(["main", ...w.lines.map((l) => l.id)].map((id) => [id, App.sol(w, id).problems]));
    App.setWhen = (w, id, when) => ({...w, beats: {...w.beats, [id]: {...w.beats[id], when}}});
    /** 页面正在画的那份：写时间、建分叉时是带着草稿的预览。 */
    App.shown = () => {
        if (ui.edit) { const p = App.editWorld?.(); if (p) return {w: p, line: ui.line, draft: ui.edit.id}; }
        if (ui.fork) { const p = App.forkWorld?.(); if (p) return {w: p, line: ui.fork.id ?? "~d", fork: true}; }
        return {w: App.world, line: ui.line};
    };
    App.status = (sol, w, id) => {
        const r = sol.ranges[id]?.start;
        if (!r) return "gone";
        if (r.loose) return "loose";
        if (r.state === "conflict") return "conflict";
        if (r.state === "ok") return r.anchored ? (Number.isFinite(r.lo) && Number.isFinite(r.hi) ? "fixed" : "half") : "relative";
        return w.beats[id].when.some((s) => s.kind === "quote") ? "quote" : "none";
    };
    App.levels = (cal) => Page.LEVELS.filter((l) => (l !== "era" || cal.calendar.eras?.length > 1) && (l !== "period" || (cal.ticksPerHour && cal.calendar.periods?.length)));

    // ---------- 改 ----------
    App.commit = (next, {line = ui.line, anim = "move", focus = null, toast = null, ...rest} = {}) => {
        const before = App.problems(App.world);
        App.past.push({w: App.world, line: ui.line, sel: ui.sel}); App.future = [];
        App.world = next; ui.line = line; ui.edit = null; ui.fork = null;
        const after = App.problems(next), known = new Set(Object.values(before).flat().map((p) => p.key)), add = new Set(), gone = new Set();
        for (const id of new Set([...Object.keys(before), ...Object.keys(after)])) { const d = Engine.diff(before[id], after[id]); if (after[id]) d.added.forEach((p) => { if (!known.has(p.key)) add.add(p.key); }); if (before[id] && after[id]) d.removed.forEach((p) => gone.add(p.key)); }
        App.toast({undo: true, ...(toast ?? {text: "写好了"}), sub: [add.size ? `新增 ${add.size} 条问题` : "", gone.size ? `消失 ${gone.size} 条问题` : ""].filter(Boolean).join("，")});
        App.render({anim, focus, ...rest});
    };
    const swap = (from, to, word) => {
        const s = from.pop();
        if (!s) return;
        to.push({w: App.world, line: ui.line, sel: ui.sel});
        // 历法、第 1 天与词表是作品设置，不跟着撤销走。
        App.world = {...s.w, calendar: App.world.calendar, dayOne: App.world.dayOne, fuzzy: App.world.fuzzy};
        ui.line = App.world.lines.some((l) => l.id === s.line) ? s.line : "main"; ui.sel = App.world.beats[s.sel] ? s.sel : null;
        ui.edit = ui.fork = null; ui.detail = ui.sel ? "beat" : null; ui.hot = new Set();
        App.toast({text: word});
        App.render({anim: "move"});
    };
    App.acts.undo = () => swap(App.past, App.future, "撤销了");
    App.acts.redo = () => swap(App.future, App.past, "重做了");

    // ---------- 挂载：换内容时留住焦点与滚动 ----------
    App.mount = (el, html) => {
        if (el._html === html) return;
        const f = el.contains(document.activeElement) ? document.activeElement : null, key = f?.dataset.f, at = f && "selectionStart" in f ? [f.selectionStart, f.selectionEnd] : null;
        const scrolls = [...el.querySelectorAll("[data-s]")].map((n) => [n.dataset.s, n.scrollTop]);
        el.innerHTML = html; el._html = html;
        for (const [k, top] of scrolls) { const n = el.querySelector(`[data-s="${k}"]`); if (n) n.scrollTop = top; }
        if (key) { const n = el.querySelector(`[data-f="${CSS.escape(key)}"]`); if (n) { n.focus({preventScroll: true}); if (at && at[0] !== null) try { n.setSelectionRange(...at); } catch { /* 数字框没有选区 */ } } }
        thumbs(el);
    };
    /** 分段控件的滑块：先放在旧位置，再滑到新位置。 */
    const segAt = {};
    function thumbs(el) {
        for (const s of el.querySelectorAll(".seg")) {
            const on = s.querySelector("button.on"), t = s.querySelector(".thumb");
            if (!t) continue;
            if (!on || !on.offsetWidth) { t.style.width = "0"; continue; }
            const now = {x: on.offsetLeft, w: on.offsetWidth}, was = segAt[s.dataset.seg];
            segAt[s.dataset.seg] = now;
            t.style.transition = "none"; t.style.width = `${(was ?? now).w}px`; t.style.transform = `translateX(${(was ?? now).x}px)`;
            if (was && (was.x !== now.x || was.w !== now.w)) { t.offsetWidth; t.style.transition = ""; t.style.width = `${now.w}px`; t.style.transform = `translateX(${now.x}px)`; }
        }
    }
    App.seg = (name, items, value, act, label) => `<div class="seg" role="group" data-seg="${name}" aria-label="${label}"><span class="thumb"></span>${items.map((i) => `<button data-act="${act}" data-arg="${i.v}" data-f="${name}-${i.v}" class="${i.v === value ? "on" : ""}" aria-pressed="${i.v === value}"${i.off ? " disabled" : ""}${i.title ? ` title="${esc(i.title)}"` : ""}>${esc(i.t)}</button>`).join("")}</div>`;
    App.pick = (key, text, items, fn, attr = "") => { App.picks[key] = {items, fn}; return `<button class="pick" data-act="pick" data-arg="${key}" data-f="${key}" aria-haspopup="menu" ${attr}><span>${esc(text)}</span>${icon("chevron-down")}</button>`; };
    App.step = (key, value, fn, {min = 0, max = 99999, bad = false, label = ""} = {}) => { App.steps[key] = {fn, min, max, value}; return `<span class="step${bad ? " bad" : ""}"><button data-act="stepby" data-arg="${key},-1" aria-label="${label}减一">${icon("minus")}</button><input data-step="${key}" data-f="${key}" inputmode="numeric" aria-label="${label}" value="${value ?? ""}"><button data-act="stepby" data-arg="${key},1" aria-label="${label}加一">${icon("plus")}</button></span>`; };

    // ---------- 外壳 ----------
    function shell() {
        const w = App.world, multi = w.lines.length > 0, line = Engine.lineOf(w, ui.line), count = App.sol(w, ui.line).problems.length;
        const app = $("#app"); app.classList.toggle("narrow", ui.narrow || ui.compact); app.classList.toggle("compact", ui.compact);
        document.documentElement.dataset.nbAppearance = ui.theme;
        App.mount($("#title"), `<span class="brand">NeuroBook</span><span class="work">${icon("book-open")}星瑕${icon("chevron-down")}</span><span class="menus"><span>文件</span><span>编辑</span><span>视图</span><span>帮助</span></span><span class="grow"></span>
            <button class="btn" data-act="demo" data-f="demo" aria-haspopup="menu">${{lines: "三条线", main: "只有主线", bad: "历法有错"}[ui.demo]}${icon("chevron-down")}</button>
            <button class="btn sq" data-act="narrow" data-f="narrow" title="${ui.narrow ? "回到 1440 宽" : "看 600 宽的编辑区"}" aria-label="${ui.narrow ? "回到 1440 宽" : "看 600 宽的编辑区"}"${ui.compact ? " hidden" : ""}>${icon(ui.narrow ? "monitor" : "smartphone")}</button>
            <button class="btn sq" data-act="theme" data-f="theme" title="${ui.theme === "light" ? "换暗色" : "换亮色"}" aria-label="${ui.theme === "light" ? "换暗色" : "换亮色"}">${icon(ui.theme === "light" ? "moon" : "sun")}</button>`);
        const row = (ic, t, on = false, extra = "") => `<div class="row${on ? " on" : ""}">${icon(ic)}<span>${t}</span>${extra}</div>`;
        App.mount($("#side"), `<div class="acts" aria-hidden="true"><span>${icon("folder-kanban")}</span><span class="on">${icon("book")}</span><span>${icon("list-tree")}</span><span>${icon("library")}</span></div>
            <div class="tree scroll">${row("network", "因果网")}${row("columns-3", "章节编排")}<button class="row${ui.view !== "chapter" ? " on" : ""}" data-act="view" data-arg="page">${icon("calendar-range")}<span>时间轴</span>${count ? `<span class="badge n" title="${count} 条时间问题">${count}</span>` : ""}</button>${row("bookmark", "伏笔账本")}${row("eye-off", "谁知道什么")}${row("circle-question-mark", "待定与约束")}<hr>
            <div class="row grp">${icon("chevron-down")}<span>人物</span></div>${w.people.map((p) => `<div class="row leaf"><span>${esc(p.name)}</span></div>`).join("")}${["组织", "地点", "物品与概念", "剧情线", "伏笔"].map((t) => `<div class="row grp">${icon("chevron-right")}<span>${t}</span></div>`).join("")}</div>`);
        const ch = w.chapters.find((c) => c.id === ui.openChapter);
        App.mount($("#tabs"), `<button class="tab${ui.view === "chapter" ? " on" : ""}" data-act="view" data-arg="chapter">${icon("scroll-text")}<span>第 ${ch.id} 章 ${esc(ch.title)}</span></button><button class="tab${ui.view !== "chapter" ? " on" : ""}" data-act="view" data-arg="page">${icon("calendar-range")}<span>时间轴</span></button>`);
        App.mount($("#right"), `<div class="acts">${["messages-square", "list-tree", "terminal", "scroll-text", "book-marked"].map((i) => `<span>${icon(i)}</span>`).join("")}</div>`);
        App.mount($("#status"), `<span>星瑕</span>${count ? `<button class="warn" data-act="tab" data-arg="problems">${icon("circle-alert")}时间问题 ${count}</button>` : ""}<span class="grow"></span>${multi ? `<button data-act="lines" data-f="stline" aria-haspopup="menu">${icon("git-branch")}故事线：${esc(line?.name ?? "主线")}</button>` : ""}${icon("bell")}`);
    }
    function toolbar() {
        const w = App.world, cal = Engine.compiled(w.calendar), line = Engine.lineOf(w, ui.line), n = App.sol(w, ui.line).problems.length;
        const levels = App.levels(cal), at = levels.indexOf(ui.level), one = W.dayOneIndex(w, cal) !== null;
        App.mount($("#tool"), `${w.lines.length ? `<button class="btn soft linebtn" data-act="lines" data-f="lines" aria-haspopup="menu" title="换一条世界线">${icon(line ? {rollback: "rewind"}[line.type] ?? "git-branch" : "git-branch")}<span>${esc(line?.name ?? "主线")}</span>${icon("chevron-down")}</button>` : ""}
            ${App.seg("level", levels.map((v) => ({v, t: LEVEL_NAME[v]})), ui.level, "level", "刻度")}
            <button class="btn sq zoomb" data-act="zoom" data-arg="-1" data-f="zout" title="缩小（−）" aria-label="缩小"${at <= 0 ? " disabled" : ""}>${icon("zoom-out")}</button><button class="btn sq zoomb" data-act="zoom" data-arg="1" data-f="zin" title="放大（+）" aria-label="放大"${at === levels.length - 1 ? " disabled" : ""}>${icon("zoom-in")}</button>
            ${App.seg("mode", [{v: "date", t: "日期"}, {v: "n", t: ui.narrow || ui.compact ? "第N天" : "第 N 天", off: !one, title: one ? "" : "还没有第 1 天"}], ui.mode, "mode", "写法")}<span class="grow"></span>
            <button class="btn${ui.people.length ? " on" : ""}" data-act="people" data-f="people" aria-haspopup="menu" title="看年龄">${icon("users")}<span class="lab">${ui.people.length ? ui.people.map((p) => W.person(w, p)).join("、") : "年龄"}</span></button>
            <button class="btn" data-act="tab" data-arg="problems" data-f="problems" title="时间问题">${icon("triangle-alert")}<span class="lab">问题</span>${n ? `<span class="badge">${n}</span>` : ""}</button>
            <button class="btn" data-act="calendar" data-f="calendar" title="历法">${icon("calendar-days")}<span class="lab">历法</span></button>
            <button class="btn sq" data-act="undo" data-f="undo" title="撤销" aria-label="撤销"${App.past.length ? "" : " disabled"}>${icon("undo-2")}</button><button class="btn sq zoomb" data-act="redo" data-f="redo" title="重做" aria-label="重做"${App.future.length ? "" : " disabled"}>${icon("redo-2")}</button>
            <button class="btn sq sheetclose" data-act="drawer" data-f="drawer" title="未定的时间" aria-label="未定的时间">${icon("panel-bottom")}</button>`);
    }

    // ---------- 页面 ----------
    let L = null;
    App.layoutNow = () => L;
    function pageInput() {
        const {w, line, draft, fork} = App.shown(), sol = App.sol(w, line), l = Engine.lineOf(w, line), cal = sol.cal;
        const base = {w, sol, line, level: ui.level, mode: ui.mode, width: Math.max(320, $("#page").clientWidth), narrow: ui.narrow || ui.compact, sel: ui.sel, people: ui.people, draft, hot: ui.hot, warn: new Set(sol.problems.filter((p) => p.kind === "mismatch" || p.kind === "invalid").map((p) => p.event))};
        if (l) {
            base.own = new Set(l.own); base.parentSol = App.sol(w, "main");
            if (l.type === "rollback" && l.trigger) {
                base.ghosts = new Set(Engine.wiped(w, l));
                const t = base.parentSol.ranges[l.trigger]?.start, c = base.parentSol.ranges[l.cut]?.start;
                if (t?.state === "ok" && t.anchored && c?.state === "ok") base.rewind = {landing: sol.landing, from: c.hi + 1, triggerLo: t.lo, triggerHi: t.hi, text: `倒回 ${W.gapText(w, l.back)}`, keep: l.carry.length ? `${W.person(w, l.who)}带着${App.carryText(l)}` : ""};
            }
        }
        if (ui.sel && w.beats[ui.sel]) {
            const st = App.status(sol, w, ui.sel);
            if (st === "none" || st === "quote") { const i = sol.ids.indexOf(ui.sel), ok = (id) => App.status(sol, w, id) === "fixed"; base.caret = {prev: sol.ids.slice(0, i).findLast(ok), next: sol.ids.slice(i + 1).find(ok)}; }
        }
        return base;
    }
    App.carryText = (l) => l.carry.map((c) => ({"know.知情": "知道的事", "panel.裂纹": "星核上的裂纹"})[c.path] ?? c.path.split(".").pop()).join("、");
    const inView = (r, box, pad = 260) => r.bottom > box.top - pad && r.top < box.bottom + pad;
    function snapshot() {
        const m = new Map(), box = $("#page").getBoundingClientRect();
        for (const n of $("#canvas").querySelectorAll("[data-k]")) { const r = n.getBoundingClientRect(); if (inView(r, box)) m.set(n.dataset.k, r); }
        for (const n of $("#panel").querySelectorAll("[data-from]")) { const r = n.getBoundingClientRect(); if (r.width && !m.has(n.dataset.from)) m.set(n.dataset.from, r); }
        return m;
    }
    function lineAt(tick) { return L.lines.find((l) => l.kind === "line" && tick >= l.lo && tick <= l.hi) ?? L.lines.find((l) => tick >= l.lo && tick <= l.hi); }
    /** 重画之前记住视野里的一样东西，画完把它放回原来的高度。 */
    function anchor() {
        const page = $("#page");
        if (!L) return null;
        const top = page.scrollTop, h = page.clientHeight, vis = (l) => l.y > top - 10 && l.y < top + h - 30;
        const b = L.labels.find((l) => l.id === ui.sel && vis(l)) ?? L.labels.find((l) => l.y > top + h * .3 && vis(l)) ?? L.labels.find(vis);
        const ln = L.lines.find((l) => l.kind === "line" && l.y + l.h > top);
        return {id: b?.id, y: b ? b.y - top : 80, tick: b ? L.tick?.(b.id) : ln?.lo, ly: ln ? ln.y - top : 80};
    }
    App.renderPage = ({anim = false, focus = null} = {}) => {
        const page = $("#page"), canvas = $("#canvas"), quiet = reduced();
        const before = anim && !quiet ? snapshot() : null, keep = anchor();
        const input = pageInput();
        L = Page.layout(input);
        L.tick = (id) => input.sol.ranges[id]?.start.lo ?? input.parentSol?.ranges[id]?.start.lo;
        canvas.style.height = `${L.height}px`; canvas.innerHTML = Page.html(input, L);
        const h = page.clientHeight, label = (id) => L.labels.find((l) => l.id === id);
        let top = page.scrollTop;
        if (focus?.beat && label(focus.beat)) top = label(focus.beat).y - (focus.y ?? h * .4);
        else if (focus?.beats) { const ys = focus.beats.map(label).filter(Boolean).map((l) => l.y); if (ys.length) top = Math.min(...ys) - 90; }
        else if (focus?.tick !== undefined && lineAt(focus.tick)) top = lineAt(focus.tick).y - Math.min(focus.y ?? h * .35, h * .5);
        else if (focus?.top) top = 0;
        else if (keep) {
            const l = keep.id && label(keep.id);
            if (l) top = l.y - keep.y;
            else if (keep.tick !== undefined && lineAt(keep.tick)) top = lineAt(keep.tick).y - (keep.id ? keep.y - 30 : keep.ly);
        }
        page.scrollTop = Math.max(0, top);
        nowHead();
        if (anim && quiet) canvas.animate([{opacity: .2}, {opacity: 1}], {duration: 140});
        if (before) flip(before, anim);
    };
    function flip(before, anim) {
        const box = $("#page").getBoundingClientRect(), ease = "cubic-bezier(0.23, 1, 0.32, 1)", ms = 470;
        const moved = new Set();
        for (const n of $("#canvas").querySelectorAll("[data-k]")) {
            const k = n.dataset.k, cell = n.classList.contains("cell");
            if (cell && moved.has(n.closest(".st")?.dataset.k)) continue;
            const r = n.getBoundingClientRect();
            if (!inView(r, box, 80) || !r.width) continue;
            const o = before.get(k);
            if (o) {
                if (n.classList.contains("st")) moved.add(k);
                const dx = o.left - r.left, dy = o.top - r.top, size = k.startsWith("u:"), sx = size ? o.width / r.width : 1, sy = size ? o.height / r.height : 1;
                if (Math.abs(dx) + Math.abs(dy) < 1 && Math.abs(sx - 1) + Math.abs(sy - 1) < .02) continue;
                if (size && anim === "zoom") n.style.zIndex = 4;
                n.animate([{transform: `translate(${dx}px, ${dy}px) scale(${sx}, ${sy})`, ...(k.startsWith("b:") ? {zIndex: 9} : {})}, {transform: "none"}], {duration: ms, easing: ease}).onfinish = () => { n.style.zIndex = ""; };
            } else if (!cell) n.animate([{opacity: 0}, {opacity: 1}], {duration: 240, delay: 130, fill: "backwards", easing: "ease-out"});
        }
        for (const n of $("#canvas").querySelectorAll(".lead, .band, .last, .simul, .rwt")) if (inView(n.getBoundingClientRect(), box, 0)) n.animate([{opacity: 0}, {opacity: 1}], {duration: 220, delay: 240, fill: "backwards"});
        const arc = $("#canvas .rewind .arc");
        if (arc) { const len = arc.getTotalLength(); arc.animate([{strokeDasharray: len, strokeDashoffset: len}, {strokeDasharray: len, strokeDashoffset: 0}], {duration: anim === "rewind" ? 900 : 520, delay: 120, fill: "backwards", easing: "cubic-bezier(.5,0,.2,1)"}); }
    }
    function nowHead() {
        const el = $("#now"), top = $("#page").scrollTop, h = L?.heads.findLast((x) => x.y < top + 4);
        el.classList.toggle("show", Boolean(h) && top > h.y + 20);
        if (h) el.textContent = h.text;
    }

    // ---------- 整体重画 ----------
    App.render = (opts = {}) => {
        App.picks = {}; App.steps = {};
        const single = !App.world.lines.length;
        shell();
        const cal = ui.view === "calendar", ch = ui.view === "chapter", page = !cal && !ch;
        $("#tool").hidden = ch; $("#body").hidden = !page; $("#other").hidden = page; $("#rail").hidden = !page || single; $("#ledger").hidden = !page;
        if (page) {
            toolbar(); App.renderPanel(); App.renderLedger(); App.renderRail(); App.renderPage(opts);
            $("#other").innerHTML = ""; $("#other")._html = "";
        } else if (cal) App.renderCalendar();
        else App.renderChapter();
        App.renderToast();
    };
    App.select = (id, {scroll = true, keepTab = false} = {}) => {
        ui.sel = id; ui.edit = null; ui.fork = null; ui.cell = null; ui.hot = new Set(); if (!keepTab) { ui.detail = id ? "beat" : null; ui.drawer = Boolean(id); }
        const l = L?.labels.find((x) => x.id === id), p = $("#page"), seen = l && l.y > p.scrollTop + 10 && l.y < p.scrollTop + p.clientHeight * (ui.narrow || ui.compact ? .36 : .92) - 30;
        const caretFor = !l && id ? neighbour(id) : null;
        App.render({focus: scroll && id && !seen ? {beat: l ? id : caretFor, y: ui.narrow || ui.compact ? 70 : undefined} : null});
    };
    function neighbour(id) { const s = App.sol(App.world, ui.line), i = s.ids.indexOf(id); return i < 0 ? null : s.ids.slice(0, i).findLast((x) => App.status(s, App.world, x) === "fixed"); }

    // ---------- 提示 ----------
    let timer = 0;
    App.toast = (t) => { ui.toast = t; clearTimeout(timer); timer = setTimeout(() => { ui.toast = null; App.renderToast(); }, t.act || t.undo ? 14000 : 8000); };
    App.renderToast = () => { const t = ui.toast; $("#sheet").style.setProperty("--under", `${ui.view === "page" ? $("#rail").offsetHeight + $("#ledger").offsetHeight : 54}px`); App.mount($("#toast"), t ? `<div class="toast"><span>${esc(t.text)}${t.sub ? `<span class="d"> ${esc(t.sub)}</span>` : ""}</span>${t.act ? `<button class="btn soft" data-act="${t.act}" data-arg="${esc(t.arg ?? "")}">${esc(t.label)}</button>` : ""}${t.undo ? `<button class="btn soft" data-act="undo">撤销</button>` : ""}<button class="btn sq" data-act="untoast" aria-label="关掉提示">${icon("x")}</button></div>` : ""); };
    App.acts.untoast = () => { ui.toast = null; App.renderToast(); };

    // ---------- 浮层菜单 ----------
    let menuFrom = null, menuFn = null;
    App.menu = (from, items, fn) => {
        menuFrom = from; menuFn = fn;
        const el = $("#menu"), r = from.getBoundingClientRect();
        el.innerHTML = `<div class="menu scroll" role="menu">${items.length > 12 ? `<input class="field sm" id="mfind" placeholder="找一拍" aria-label="找一拍" style="margin-bottom:4px">` : ""}${items.map((i) => (i === "-" ? "<hr>" : `<button role="menuitem" data-mv="${esc(i.v)}"${i.off ? " disabled" : ""}><span class="c">${i.on ? icon("check") : i.icon ? icon(i.icon) : ""}</span><span class="l">${esc(i.t)}</span>${i.s ? `<span class="s">${esc(i.s)}</span>` : ""}</button>`)).join("")}</div>`;
        const m = el.firstChild, mw = m.offsetWidth, mh = m.offsetHeight;
        m.style.left = `${Math.max(8, Math.min(r.left, innerWidth - mw - 8))}px`;
        m.style.top = `${r.bottom + 4 + mh > innerHeight - 8 ? Math.max(8, r.top - mh - 4) : r.bottom + 4}px`;
        (m.querySelector("#mfind") ?? m.querySelector("button:not(:disabled)"))?.focus();
        m.querySelector("button svg.i")?.closest("button")?.scrollIntoView({block: "nearest"});
        m.querySelector("#mfind")?.addEventListener("input", (e) => { for (const b of m.querySelectorAll("button")) b.hidden = b.style.display = b.textContent.includes(e.target.value.trim()) ? "" : "none"; });
    };
    App.closeMenu = (back = true) => { if (!menuFrom) return false; const f = menuFrom.dataset.f; $("#menu").innerHTML = ""; const n = menuFrom.isConnected ? menuFrom : f && document.querySelector(`[data-f="${CSS.escape(f)}"]`); menuFrom = null; if (back && n) n.focus({preventScroll: true}); return true; };

    // ---------- 动作 ----------
    const A = App.acts;
    A.pick = (key, el) => { const p = App.picks[key]; App.menu(el, p.items, p.fn); };
    A.stepby = (arg) => { const [k, d] = arg.split(","), s = App.steps[k]; s.fn(Math.min(s.max, Math.max(s.min, (Number(s.value) || 0) + Number(d)))); };
    A.theme = () => { ui.theme = ui.theme === "light" ? "dark" : "light"; App.render(); };
    A.narrow = () => { ui.narrow = !ui.narrow; ui.drawer = false; ui.rail = !ui.narrow; App.render(); };
    A.drawer = () => { ui.drawer = !ui.drawer; if (ui.drawer) ui.detail = null; App.render(); };
    A.demo = (_, el) => App.menu(el, [{v: "lines", t: "三条线", on: ui.demo === "lines"}, {v: "main", t: "只有主线", on: ui.demo === "main"}, {v: "bad", t: "历法处处是错", on: ui.demo === "bad"}], (v) => App.load(v));
    // 缩小再放大时，中途没有滚动过就还盯着原来那一刻，不然粗刻度会把位置丢掉。
    let gaze = null;
    A.level = (v) => {
        const page = $("#page"), still = gaze && gaze.top === page.scrollTop && gaze.line === ui.line && !ui.sel, at = still ? gaze.at : anchorTick();
        ui.level = v; App.render({anim: "zoom", focus: at});
        gaze = {at, top: page.scrollTop, line: ui.line};
    };
    const anchorTick = () => { const own = Engine.lineOf(App.world, ui.line), seen = own && !ui.sel && [...own.own, own.cut].map((id) => L.labels.find((l) => l.id === id)).find(Boolean); if (seen) return {beat: seen.id, tick: L.tick(seen.id)}; const k = anchor(); const t = k?.id ? L.tick(k.id) : k?.tick; return t === undefined ? null : ui.sel && L.labels.some((l) => l.id === ui.sel) ? {beat: ui.sel, tick: L.tick(ui.sel)} : {tick: t}; };
    A.zoom = (d) => { const ls = App.levels(Engine.compiled(App.world.calendar)), i = ls.indexOf(ui.level) + Number(d); if (i >= 0 && i < ls.length) A.level(ls[i]); };
    A.zoomto = (tick, el) => {
        const ls = App.levels(Engine.compiled(App.world.calendar)), i = ls.indexOf(ui.level);
        if (i === ls.length - 1) return;
        const y = el.getBoundingClientRect().top - $("#page").getBoundingClientRect().top;
        ui.level = ls[i + 1]; if (ui.sel && !el.classList.contains("sel") && !ui.edit) { ui.sel = null; ui.detail = null; }
        App.render({anim: "zoom", focus: {tick: Number(tick), y: Math.max(60, y)}});
    };
    A.cell = (arg) => { const [lo, hi] = arg.split(",").map(Number), s = App.sol(App.world, ui.line), ids = s.ids.filter((id) => App.status(s, App.world, id) === "fixed" && s.ranges[id].start.lo >= lo && s.ranges[id].start.hi <= hi); if (ids.length) App.select(ids[0]); };
    A.mode = (v) => { ui.mode = v; App.render(); };
    A.beat = (id) => App.select(id);
    A.view = (v) => { ui.view = v; App.render({anim: false}); };
    A.tab = (v) => { ui.view = "page"; ui.detail = null; ui.edit = null; ui.fork = null; ui.tab = v; ui.drawer = true; App.render(); };
    A.back = () => { const s = ui.sel; ui.detail = null; ui.edit = null; ui.fork = null; ui.sel = null; ui.hot = new Set(); App.render(); if (s) document.querySelector(`[data-beat="${s}"]`)?.focus({preventScroll: true}); };
    A.closedrawer = () => { ui.drawer = false; App.render(); };
    A.people = (_, el) => {
        const w = App.world;
        App.menu(el, [...w.people.map((p) => ({v: p.id, t: p.name, on: ui.people.includes(p.id)})), ...(ui.people.length ? ["-", {v: "", t: "都不看"}] : [])], (v) => {
            ui.people = v === "" ? [] : ui.people.includes(v) ? ui.people.filter((x) => x !== v) : [...ui.people, v];
            if (ui.people.length) { ui.tab = "people"; ui.detail = null; ui.drawer = true; } else if (ui.tab === "people") ui.tab = "open";
            App.render();
        });
    };
    A.lines = (_, el) => { const w = App.world; App.menu(el, [{v: "main", t: "主线", on: ui.line === "main"}, ...w.lines.map((l) => ({v: l.id, t: l.name, s: App.TYPE[l.type], on: ui.line === l.id}))], App.goLine); };
    /** 换线留在同一刻：原来选中的拍还在就仍选中，不在就落到最近的共同的拍。 */
    App.goLine = (id) => {
        if (id === ui.line) return;
        const w = App.world, all = Engine.view(w, id), was = ui.sel, name = Engine.lineOf(w, id)?.name ?? "主线";
        ui.line = id; ui.edit = ui.fork = null; ui.ledger = null; ui.hot = new Set(); ui.view = "page";
        if (was && !all.includes(was)) { const old = w.main.includes(was) ? w.main : Engine.view(w, App.world.lines.find((l) => l.own.includes(was))?.id ?? "main"); const i = old.indexOf(was); ui.sel = old.slice(0, i).findLast((x) => all.includes(x)) ?? null; App.toast({text: `「${W.short(w, was)}」不在「${name}」里`}); }
        const l = Engine.lineOf(w, id);
        ui.detail = l ? "line" : ui.sel ? "beat" : null;
        App.render({anim: "move", focus: l && !was ? {beat: l.own[0] ?? l.cut} : ui.sel ? {beat: ui.sel} : null});
    };
    A.line = (id) => { if (id === ui.line) { ui.detail = id === "main" ? null : "line"; ui.drawer = true; App.render(); } else App.goLine(id); };
    A.rail = () => { ui.rail = !ui.rail; App.render(); };

    App.load = (demo) => {
        Object.assign(ui, {demo, line: "main", sel: null, detail: null, edit: null, fork: null, ledger: null, people: [], tab: "open", view: "page", level: "day", mode: "date", hot: new Set(), cal: null, toast: null, drawer: false, openChapter: demo === "main" ? "24" : "22"});
        App.past = []; App.future = []; App.prevSettings = null;
        App.world = Engine.createWorld(SAMPLE, {onlyMain: demo === "main"});
        if (demo === "bad") App.openCalendar(clone(SAMPLE.invalidCalendar.calendar), true);
        App.render({focus: demo === "bad" ? null : {beat: "c12", y: 230}});
    };

    // ---------- 事件 ----------
    document.addEventListener("click", (e) => {
        const mv = e.target.closest("[data-mv]");
        if (mv) { const fn = menuFn; App.closeMenu(); fn(mv.dataset.mv); return; }
        if (menuFrom) { if (e.target.closest("#menu")) return; const same = menuFrom.contains(e.target); App.closeMenu(false); if (same) return; }
        const el = e.target.closest("[data-act]");
        if (el && !el.disabled) A[el.dataset.act]?.(el.dataset.arg, el, e);
    });
    let compose = false;
    document.addEventListener("compositionstart", () => { compose = true; });
    document.addEventListener("compositionend", (e) => { compose = false; field(e); });
    const field = (e) => { if (compose) return; const el = e.target, key = el.dataset?.in; if (key) App.inputs[key]?.(el.value, el); };
    App.inputs = {};
    document.addEventListener("input", field);
    document.addEventListener("change", (e) => {
        const k = e.target.dataset?.step;
        if (k) { const s = App.steps[k], n = Math.round(Number(e.target.value)); s.fn(Number.isFinite(n) && e.target.value.trim() !== "" ? Math.min(s.max, Math.max(s.min, n)) : null); return; }
        const c = e.target.dataset?.chk;
        if (c) App.inputs[c]?.(e.target.checked, e.target);
    });
    document.addEventListener("keydown", (e) => {
        if (menuFrom) {
            if (e.key === "Escape") { e.preventDefault(); App.closeMenu(); return; }
            if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); const b = [...document.querySelectorAll("#menu button")].filter((x) => x.style.display !== "none" && !x.disabled), i = b.indexOf(document.activeElement); b[(i + (e.key === "ArrowDown" ? 1 : b.length - (i < 0 ? 0 : 1))) % b.length]?.focus(); }
            return;
        }
        const typing = e.target.matches("input, textarea");
        if (e.target.dataset?.step && (e.key === "ArrowUp" || e.key === "ArrowDown")) { e.preventDefault(); A.stepby(`${e.target.dataset.step},${e.key === "ArrowUp" ? 1 : -1}`); return; }
        if (e.key === "Enter" && e.target.dataset?.step) { e.target.dispatchEvent(new Event("change", {bubbles: true})); return; }
        if (e.key === "Enter" && e.target.dataset?.in === "say" && !e.isComposing) { e.preventDefault(); A.saveedit?.(); return; }
        if (e.key === "Escape") { if (ui.edit) A.canceledit(); else if (ui.fork) A.back(); else if (ui.ledger) A.closeledger(); else if (ui.view === "calendar") A.closecal(); else if (ui.detail || ui.sel) A.back(); return; }
        if (typing) return;
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z") { e.preventDefault(); (e.shiftKey ? A.redo : A.undo)(); return; }
        if (ui.view !== "page" || e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.key === "+" || e.key === "=") A.zoom(1);
        else if (e.key === "-") A.zoom(-1);
        else if (e.key === "n") App.nextProblem();
        else if (["ArrowDown", "ArrowRight", "ArrowUp", "ArrowLeft"].includes(e.key) && !e.target.closest(".seg, .menu")) {
            e.preventDefault();
            const ids = L.labels.map((l) => l.id), i = ids.indexOf(ui.sel), d = e.key === "ArrowDown" || e.key === "ArrowRight" ? 1 : -1, id = ids[i < 0 ? 0 : Math.min(ids.length - 1, Math.max(0, i + d))];
            if (id) { App.select(id); document.querySelector(`[data-beat="${id}"]`)?.focus({preventScroll: true}); }
        }
    });
    document.addEventListener("mouseover", (e) => {
        const id = e.target.closest?.("[data-hot]")?.dataset.hot;
        for (const n of document.querySelectorAll(".lb.hov")) n.classList.remove("hov");
        if (id) for (const x of id.split(",")) document.querySelector(`[data-beat="${x}"]`)?.classList.add("hov");
    });
    $("#page").addEventListener("scroll", nowHead, {passive: true});
    $("#page").addEventListener("wheel", (e) => { if (!e.ctrlKey) return; e.preventDefault(); if (Date.now() - (App._wheel ?? 0) < 350) return; App._wheel = Date.now(); A.zoom(e.deltaY < 0 ? 1 : -1); }, {passive: false});

    App.start = () => {
        let last = 0;
        const fit = () => { const c = innerWidth < 900; if (c !== ui.compact) { ui.compact = c; ui.rail = !c && !ui.narrow; if (App.world) App.render(); } };
        fit();
        App.load("lines");
        new ResizeObserver(() => { const w = $("#page").clientWidth; if (w && w !== last) { last = w; if (ui.view === "page") App.renderPage(); } }).observe($("#page"));
        addEventListener("resize", fit);
        document.fonts?.ready.then(() => { if (ui.view === "page") App.renderPage(); });
    };
})(window);
