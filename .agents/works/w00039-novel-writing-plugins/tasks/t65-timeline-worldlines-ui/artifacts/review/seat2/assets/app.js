/*
 * 外壳、状态与交互。世界是不可变的：每次改动换一份新的，撤销换回旧的，动效拿改前改后的位置做差。
 */
(function () {
"use strict";
const {M, X, A, P, G} = window;
const {esc, icon} = X;
const S = window.SAMPLE;
const root = document.getElementById("app");
const $ = (q, el = document) => el.querySelector(q);
const $$ = (q, el = document) => [...el.querySelectorAll(q)];
const calm = () => matchMedia("(prefers-reduced-motion: reduce)").matches;
const EASE = "cubic-bezier(0.23,1,0.32,1)";
const clone = (v) => JSON.parse(JSON.stringify(v));

/* ---------- 状态 ---------- */
const fresh = () => ({view: "paper", scale: "year", year: 621, month: 8, day: null, period: null, naming: "date", line: "main", sel: null, tab: "loose", people: [], issue: null, focusRef: null, marked: [], compose: null, place: null, preview: null, draft: null, lineInfo: null, unfold: [], cal: null, pop: null, chapter: "24", dismissed: false, sheet: false, jump: null, start: "now"});
let past = [], future = [], toast = null, toastTimer = 0, composing = false;
A.ui = fresh();
A.w = M.fromSample(S.custom);
A.narrow = () => root.classList.contains("narrow");
A.paperWidth = () => $("#paper").clientWidth;
A.paperHeight = () => $("#paper").clientHeight;
const CARRY = {"know.知情": "知道的事", "panel.裂纹": "星核上的裂纹"};
A.carryName = (x) => CARRY[x.path] || x.path;
A.carryable = (who) => S.custom.lines.forks.l1.carry.filter((x) => x.entry === who);
const c = () => M.compile(A.w.calendar);
const u = () => A.ui;
const single = () => A.w.lines.length === 0;

function dayOf(id, line = u().line) {
    const s = M.solve(A.w, M.solve(A.w, line).seq.includes(id) ? line : A.w.beats[id].line);
    const r = s.range(id).start;
    return r.state === "ok" && r.anchored && Number.isFinite(r.lo) ? {lo: r.lo, hi: Number.isFinite(r.hi) ? r.hi : r.lo, day: Math.floor(r.lo / c().ticksPerDay)} : null;
}
function lookAt(day) { const p = c().dayParts(day); Object.assign(u(), {year: p.year, month: p.month, day}); }
/** 把历纸翻到这一拍，保持现在的刻度；范围太宽时退到装得下它的那一级。 */
function locate(id, finer = false) {
    const d = dayOf(id);
    if (!d) return false;
    lookAt(d.day);
    const wide = Math.floor(d.hi / c().ticksPerDay) - d.day;
    if (finer) u().scale = wide <= 1 ? "day" : wide < 40 ? "month" : "year";
    else if ((u().scale === "day" || u().scale === "period") && wide > 1) u().scale = "month";
    u().period = null;
    if (u().scale === "period") u().scale = "day";
    return true;
}

/* ---------- 改动、撤销 ---------- */
const KEEP = ["view", "scale", "year", "month", "day", "period", "line", "sel", "tab", "issue", "focusRef"];
const snap = () => ({w: A.w, ui: Object.fromEntries(KEEP.map((k) => [k, u()[k]]))});
function commit(next, text, {undo = true} = {}) {
    if (undo) { past.push(snap()); future = []; }
    A.w = next;
    settle();
    say(text, undo ? "undo" : null);
}
function restore(from, to) {
    if (!from.length) return;
    flip(() => { to.push(snap()); const s = from.pop(); A.w = s.w; Object.assign(u(), s.ui, {compose: null, draft: null, place: null, preview: null, marked: [], cal: null}); if (u().view === "calendar") openCalendar(); settle(); });
}
const undo = () => { restore(past, future); say("撤销了", null); };
const redo = () => { restore(future, past); say("重做了", null); };
/** 改完以后，界面上指着已经不在的东西的，一并放下。 */
function settle() {
    const ui = u();
    if (ui.line !== "main" && !M.lineOf(A.w, ui.line)) ui.line = "main";
    if (ui.lineInfo && ui.lineInfo !== "main" && !M.lineOf(A.w, ui.lineInfo)) ui.lineInfo = null;
    if (ui.sel && !A.w.beats[ui.sel]) ui.sel = null;
    if (ui.issue && !M.solve(A.w, ui.line).pending.some((p) => p.key === ui.issue)) { ui.issue = null; ui.focusRef = null; }
    if (ui.view === "lines" && single()) ui.view = "paper";
    ui.marked = ui.marked.filter((id) => A.w.beats[id]);
}
function say(text, action) {
    toast = {text, action};
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { toast = null; paintToast(); }, 10000);
}
function paintToast() { put("#toast", toast ? `<div class="toast"><span>${esc(toast.text)}</span>${toast.action === "undo" ? `<button class="lnk" data-act="undo">撤销</button>` : toast.action === "previous" ? `<button class="lnk" data-act="cal-previous">改回上一份</button>` : ""}</div>` : ""); }

/* ---------- 起点（原型用） ---------- */
const STARTS = [["now", "现在"], ["before", "改历法之前"], ["noroll", "倒回之前"], ["only", "只有主线"], ["badcal", "存着的历法不合法"]];
function begin(which) {
    A.ui = {...fresh(), start: which};
    past = []; future = []; toast = null;
    A.w = M.fromSample(S.custom, {only: which === "only", noRollback: which === "noroll", before: which === "before"});
    lookAt(dayOf("c29").day);
    if (which === "badcal") { u().view = "calendar"; openCalendar(S.invalidCalendar.calendar); }
}

/* ---------- 外壳 ---------- */
function shell() {
    root.innerHTML = `<div class="titlebar"><div class="tb-l"><b class="brand">NeuroBook</b><span class="work">星瑕</span></div><div class="tb-r" id="proto"></div></div>
    <div class="mid"><nav class="act" aria-label="活动栏">${[["folder-kanban", "作品"], ["book-open", "故事"], ["library", "设定"], ["messages-square", "对话"], ["search", "搜索"]].map(([i, t]) => `<span class="ai${t === "故事" ? " on" : ""}" title="${t}">${icon(i, 19)}</span>`).join("")}<span class="grow"></span><span class="ai" title="设置">${icon("settings", 19)}</span></nav>
    <aside class="side" id="side" aria-label="故事"></aside>
    <main class="ed"><div class="tabs" id="tabs"></div><div class="tool" id="tool" role="toolbar" aria-label="时间轴"></div><div class="note" id="note"></div><div class="body"><div class="paper" id="paper" tabindex="-1"></div><aside class="margin" id="margin" aria-label="页边"><div id="mtabs"></div><div id="mbody"></div></aside></div></main></div>
    <footer class="status" id="status"></footer><div id="pop"></div><div id="toast" role="status"></div>`;
}
const cache = new Map();
function put(q, html) { const el = $(q); if (cache.get(q) !== html) { cache.set(q, html); el.innerHTML = html; return true; } return false; }
const lineName = (id) => (id === "main" ? "主线" : M.lineOf(A.w, id).name);

function paintChrome() {
    const ui = u(), w = A.w, light = document.documentElement.dataset.nbAppearance !== "dark";
    put("#proto", `<button class="tbtn" data-act="pop" data-v="start" aria-haspopup="menu" aria-expanded="${ui.pop === "start"}">起点：${STARTS.find(([k]) => k === ui.start)[1]}${icon("chevron-down", 13)}</button><div class="seg mini" role="group" aria-label="编辑区宽度"><button data-act="width" data-v="wide" aria-pressed="${!A.narrow()}" title="1440 桌面">${icon("monitor", 14)}1440</button><button data-act="width" data-v="narrow" aria-pressed="${A.narrow()}" title="600 编辑区">${icon("smartphone", 14)}600</button></div><button class="tbtn sq" data-act="theme" aria-label="${light ? "换成暗色" : "换成亮色"}" title="${light ? "换成暗色" : "换成亮色"}">${icon(light ? "moon" : "sun", 15)}</button>`);
    const issues = M.solve(w, ui.line).pending.length;
    const chs = S.custom.chapters.filter((x) => w.chapterLine[x.id] === ui.line).slice(-9);
    put("#side", `<h2>故事</h2><ul class="nav">${[["graph", "workflow", "因果网"], ["plan", "columns-3", "章节编排"], ["time", "calendar-days", "时间轴"], ["", "bookmark", "伏笔账本"], ["", "eye-off", "谁知道什么"], ["", "circle-question-mark", "待定与约束"]].map(([k, i, t]) => `<li>${k ? `<button class="${k === "time" && ui.view !== "jump" || ui.view === "jump" && ui.jump.to === k ? "on" : ""}" data-act="${k === "time" ? "back" : "jump"}" data-to="${k}">${icon(i, 16)}<span>${t}</span>${k === "time" && issues ? `<b>${issues}</b>` : ""}</button>` : `<span class="dead">${icon(i, 16)}<span>${t}</span></span>`}</li>`).join("")}</ul><h2>章节${ui.line === "main" ? "" : `<small>${esc(X.cut(lineName(ui.line), 13))}</small>`}</h2><ul class="nav chs">${chs.length ? chs.map((x) => `<li><button class="${ui.chapter === x.id ? "open" : ""}" data-act="chapter" data-id="${x.id}"><em>${x.id}</em><span>${esc(x.title)}</span></button></li>`).join("") : `<li class="nil">还没有章讲它</li>`}</ul>`);
    const ch = X.chapter(ui.chapter);
    put("#tabs", `<button class="tab${ui.view === "jump" && ui.jump.to === "text" ? " on" : ""}" data-act="jump" data-to="text" data-id="">${icon("book-open", 14)}第 ${ch.id} 章 ${esc(ch.title)}</button><button class="tab${ui.view !== "jump" ? " on" : ""}" data-act="back">${icon("calendar-days", 14)}时间轴</button>${ui.view === "jump" && ui.jump.to !== "text" ? `<button class="tab on">${icon(ui.jump.to === "plan" ? "columns-3" : "workflow", 14)}${ui.jump.to === "plan" ? "章节编排" : "因果网"}</button>` : ""}`);
    const seq = M.solve(w, ui.line).seq;
    put("#status", `<span>${icon("git-branch", 13)}${esc(lineName(ui.line))}</span><span>${seq.length} 拍</span><span class="grow"></span>${issues ? `<button data-act="next-issue">${icon("triangle-alert", 13)}${issues} 处时间对不上</button>` : "<span>时间都对得上</span>"}`);
    const mismatch = w.chapterLine[ui.chapter] !== ui.line && !ui.dismissed && ui.view !== "calendar" && ui.view !== "jump";
    put("#note", mismatch ? `<div class="notebar">${icon("book-open", 15)}<span>开着的第 ${ch.id} 章讲的是${ui.chapter && w.chapterLine[ui.chapter] === "main" ? "主线" : `「${esc(lineName(w.chapterLine[ui.chapter]))}」`}</span>${chs.length && ui.line !== "main" ? `<button class="lnk" data-act="chapter" data-id="${chs[0].id}" data-stay="1">打开第 ${chs[0].id} 章</button>` : ""}<button class="lnk" data-act="line" data-line="${w.chapterLine[ui.chapter]}">换回去</button><button class="ib" data-act="dismiss" aria-label="收起">${icon("x", 14)}</button></div>` : "");
}

const ORDER = ["all", "year", "month", "day", "period"];
function paintTool() {
    const ui = u(), w = A.w, nar = A.narrow();
    if (ui.view === "jump") return put("#tool", `<button class="btn" data-act="back">${icon("undo-2", 14)}回到时间轴</button>`);
    const seg = `<div class="seg views" role="group" aria-label="看什么">${[["paper", "历纸", "calendar-range"], ...(single() && !ui.draft ? [] : [["lines", "世界线", "git-branch"]]), ["calendar", "历法", "settings"]].map(([v, t, i]) => `<button data-act="view" data-v="${v}" aria-pressed="${ui.view === v}" aria-label="${t}">${icon(i, 14)}<span>${t}</span></button>`).join("")}</div>`;
    const picker = single() ? "" : `<button class="pick" data-act="pop" data-v="lines" aria-haspopup="menu" aria-expanded="${ui.pop === "lines"}" aria-label="世界线：${esc(lineName(ui.line))}">${icon(ui.line === "main" ? "waypoints" : X.TYPE_ICON[M.lineOf(w, ui.line).type], 15)}<span>${esc(X.cut(lineName(ui.line), nar ? 6 : 14))}</span>${icon("chevron-down", 13)}</button>`;
    const hist = `<button class="ib" data-act="undo" ${past.length ? "" : "disabled"} aria-label="撤销" title="撤销">${icon("undo-2")}</button><button class="ib" data-act="redo" ${future.length ? "" : "disabled"} aria-label="重做" title="重做">${icon("redo-2")}</button>`;
    let path = "";
    if (ui.view === "paper" && !ui.issue) {
        const at = ORDER.indexOf(ui.scale), p = c().dayParts(ui.day);
        const per = ui.period && (w.calendar.periods || []).find((x) => x.id === ui.period);
        const steps = [["all", "全书"], ["year", X.yearText(w, ui.year)], ["month", w.calendar.months[ui.month].name], ["day", `${p.day} 日`], ["period", per ? per.name : ""]].slice(0, at + 1);
        const shown = nar ? steps.slice(-2) : steps;
        path = `<div class="zoom"><button class="ib" data-act="out" ${at === 0 ? "disabled" : ""} aria-label="缩小一级" title="缩小一级">${icon("minus")}</button><ol class="path">${shown.map(([k, t], i) => `<li>${i ? icon("chevron-right", 12) : ""}<button data-act="zoom" data-scale="${k}" ${k === ui.scale ? 'aria-current="true"' : ""}>${esc(t)}</button></li>`).join("")}</ol><button class="ib" data-act="in" ${at >= 3 ? "disabled" : ""} aria-label="放大一级" title="放大一级">${icon("plus")}</button></div>`;
    }
    const names = ui.view === "calendar" || !M.dayOneOk(w) ? "" : `<div class="seg" role="group" aria-label="日子怎么写"><button data-act="naming" data-v="date" aria-pressed="${ui.naming === "date"}">${nar ? "日期" : "按历法"}</button><button data-act="naming" data-v="n" aria-pressed="${ui.naming === "n"}">第几天</button></div>`;
    const people = ui.view === "calendar" || ui.view === "lines" ? "" : `<button class="pick${ui.people.length ? " on" : ""}" data-act="pop" data-v="people" aria-haspopup="dialog" aria-expanded="${ui.pop === "people"}" aria-label="看谁的年龄">${icon("users", 15)}${ui.people.length ? `<span class="seals">${ui.people.map((x) => `<b class="seal">${X.seal(x)}</b>`).join("")}</span>` : `<span>${nar ? "" : "年龄"}</span>`}</button>`;
    put("#tool", `${picker}${path}${names}${people}<span class="grow"></span>${hist}${seg}`);
}

/* ---------- 人物的出生与年龄说法 ---------- */
function castStrip() {
    const ui = u(), w = A.w;
    if (!ui.people.length || ui.view !== "paper" || ui.issue) return "";
    const s = M.solve(w, ui.line);
    return `<ul class="caststrip">${ui.people.map((who) => {
        const births = s.births.get(who) || [], p = X.person(who);
        const day = (id) => { const r = s.range(id).start; return r.state === "ok" && r.anchored ? X.range(w, r.lo, r.hi) : "没有日期"; };
        const says = s.seq.flatMap((id) => w.beats[id].when.filter((x) => x.kind === "age" && x.who === who).map((x) => ({id, x})));
        let text, bad = false, go = "";
        if (births.length > 1) { bad = true; text = `两条出生，算不出年龄`; go = births.map((id) => `<button class="lnk" data-act="sel" data-id="${id}">${esc(day(id))}</button>`).join(""); }
        else if (births.length === 1) { text = "生于"; go = `<button class="lnk" data-act="sel" data-id="${births[0]}">${esc(day(births[0]))}</button>`; }
        else if (says.length > 1 && new Set(says.map((x) => x.x.years.min)).size > 1) { bad = true; text = "没有出生，年龄说法不一致"; go = says.map(({id, x}) => `<button class="lnk" data-act="sel" data-id="${id}">${esc(x.quote || X.statement(w, x))}</button>`).join(""); }
        else text = says.length ? "没有出生" : "没有出生，也没写过几岁";
        return `<li class="${bad ? "bad" : ""}"><b class="seal">${X.seal(who)}</b><strong>${p.name}</strong>${bad ? icon("triangle-alert", 13) : ""}<span>${text}</span>${go}</li>`;
    }).join("")}</ul>`;
}

/* ---------- 去别处看：落点页 ---------- */
function jumpPaper() {
    const w = A.w, {to, id} = u().jump;
    const seq = M.solve(w, u().line).seq;
    const row = (x) => `<button class="jb${x === id ? " is-sel" : ""}" data-act="sel" data-id="${x}"><span>${esc(w.beats[x].text)}</span></button>`;
    if (to === "text") {
        const ch = X.chapter(id ? w.beats[id].chapter : u().chapter);
        const list = Object.values(w.beats).filter((b) => b.chapter === ch.id);
        return `<div class="ms"><h1>第 ${ch.id} 章　${esc(ch.title)}</h1>${list.map((b) => `<p class="${b.id === id ? "hit" : ""}">${esc(b.quote || b.text)}</p>`).join("")}</div>`;
    }
    if (to === "plan") return `<header class="phead"><h1>章节编排</h1></header><div class="plan">${S.custom.chapters.filter((x) => w.chapterLine[x.id] === u().line).map((x) => `<section><h2>第 ${x.id} 章　${esc(x.title)}</h2>${Object.values(w.beats).filter((b) => b.chapter === x.id).map((b) => row(b.id)).join("") || "<p>还没有拍</p>"}</section>`).join("")}</div>`;
    const x = id || u().sel;
    const causes = x ? w.beats[x].causedBy || [] : [], makes = x ? seq.filter((y) => (w.beats[y].causedBy || []).includes(x)) : [];
    return x ? `<header class="phead"><h1>因果网</h1></header><div class="graph"><section><h2>因为</h2>${causes.filter((y) => w.beats[y]).map(row).join("") || "<p>没有写明起因</p>"}</section><section>${row(x)}</section><section><h2>所以</h2>${makes.map(row).join("") || "<p>还没有后果</p>"}</section></div>` : `<header class="phead"><h1>因果网</h1></header><div class="plan"><section>${seq.filter((y) => (w.beats[y].causedBy || []).length).map(row).join("")}</section></div>`;
}

/* ---------- 画 ---------- */
function paintPaper() {
    const ui = u(), w = A.w;
    ui.preview = null;
    if (ui.compose && ui.view === "paper" && !ui.issue) { const t = G.tryout(w); if (t.r && t.r.state === "ok" && t.r.anchored) ui.preview = {id: ui.compose.id, lo: t.r.lo, hi: t.r.hi}; }
    const issue = ui.issue && ui.view === "paper" && M.solve(w, ui.line).pending.find((p) => p.key === ui.issue && p.kind === "time-conflict");
    const kind = ui.view === "jump" ? "jump" : ui.view === "lines" ? "lines" : ui.view === "calendar" ? "cal" : issue ? "knot" : ui.scale;
    const html = kind === "jump" ? jumpPaper() : kind === "lines" ? P.linesPaper(w) : kind === "cal" ? P.calendarPaper(w) : castStrip() + (issue ? P.knotPaper(w, ui.line, issue) : ui.scale === "all" ? P.allPaper(w, ui.line) : ui.scale === "year" ? P.yearPaper(w, ui.line) : ui.scale === "month" ? P.monthPaper(w, ui.line) : P.dayPaper(w, ui.line));
    const el = $("#paper");
    const changed = put("#paper", `<div class="sheet k-${kind}${ui.place ? " placing" : ""}">${html}</div>`);
    if (changed) { const key = `${kind}${kind === "month" ? ui.month : ""}${ui.year}${ui.day}`; if (el.dataset.key !== key) { el.scrollTop = 0; el.dataset.key = key; } }
    if (kind === "lines") wires();
    if (kind === "all") spans();
    return changed;
}
function paintMargin() {
    const m = G.margin(A.w), el = $("#margin"), top = $(".scroll,.calform", el)?.scrollTop || 0, was = $("#mbody").dataset.k;
    const k = `${u().view}${u().tab}${u().sel}${u().draft ? "d" : ""}`;
    put("#mtabs", m.tabs);
    put("#mbody", m.html);
    $("#mbody").dataset.k = k;
    const sc = $(".scroll,.calform", el);
    if (sc) sc.scrollTop = was === k ? top : 0;
    el.classList.toggle("open", u().sheet || !!u().draft || !!u().compose);
}
let popSpot = null;
function paintPop() {
    const ui = u(), w = A.w;
    if (!ui.pop) { popSpot = null; return put("#pop", ""); }
    const anchor = $(`[data-act="pop"][data-v="${ui.pop}"]`);
    if (!anchor) { ui.pop = null; return put("#pop", ""); }
    const r = anchor.getBoundingClientRect();
    popSpot = r;
    const item = (act, data, text, on, extra = "", ic = "") => `<button role="menuitemradio" aria-checked="${on}" data-act="${act}" ${data}>${ic ? icon(ic, 15) : ""}<span>${text}</span>${extra}${on ? icon("check", 14) : ""}</button>`;
    let body;
    if (ui.pop === "start") body = STARTS.map(([k, t]) => item("start", `data-v="${k}"`, t, ui.start === k)).join("");
    else if (ui.pop === "lines") body = [["main"], ...w.lines.map((l) => [l.id, l])].map(([id, l]) => item("line", `data-line="${id}"`, esc(lineName(id)), ui.line === id, l ? `<small>${X.TYPE[l.type]}</small>` : "", l ? X.TYPE_ICON[l.type] : "waypoints")).join("");
    else body = `<fieldset><legend>看谁的年龄</legend>${X.PEOPLE.map((p) => `<label><input type="checkbox" data-act="person" data-who="${p.id}"${ui.people.includes(p.id) ? " checked" : ""}><b class="seal">${X.seal(p.id)}</b>${p.name}</label>`).join("")}</fieldset>`;
    const base = root.getBoundingClientRect();
    put("#pop", `<div class="pop" ${ui.pop === "people" ? 'role="dialog" aria-label="看谁的年龄"' : 'role="menu"'} style="top:${r.bottom + 6 - base.top}px;${ui.pop === "start" ? `right:${base.right - r.right}px` : `left:${Math.max(8, r.left - base.left)}px`}">${body}</div>`);
}
/** 重画以后把焦点还给同一个控件；页边里正在打字的输入框不重画。 */
function focusKey(el) {
    if (!el || el === document.body || !root.contains(el)) return null;
    const d = Object.entries(el.dataset).filter(([k]) => k !== "fly" && k !== "node" && k !== "unit").map(([k, v]) => `[data-${k.replace(/[A-Z]/g, (x) => `-${x.toLowerCase()}`)}="${CSS.escape(v)}"]`).join("");
    return d ? {q: d, a: el.selectionStart, b: el.selectionEnd} : null;
}
function render() {
    const f = focusKey(document.activeElement);
    paintChrome(); paintTool(); paintPaper(); paintMargin(); paintPop(); paintToast();
    if (f && document.activeElement === document.body) {
        const el = $(f.q, root);
        if (el && !el.disabled) { el.focus({preventScroll: true}); if (f.a !== null && f.a !== undefined) try { el.setSelectionRange(f.a, f.b); } catch { /* 数字框没有选区 */ } }
    }
}

/* ---------- 世界线之间的连线，按画好的位置量 ---------- */
function wires() {
    const box = $(".lines"), svg = $(".wires", box);
    const b = box.getBoundingClientRect();
    svg.setAttribute("width", box.scrollWidth); svg.setAttribute("height", box.scrollHeight);
    const at = (n) => { const el = $(`[data-node="${n}"]`, box); if (!el) return null; const r = el.getBoundingClientRect(); return {l: r.left - b.left, r: r.right - b.left, t: r.top - b.top, b: r.bottom - b.top, m: (r.top + r.bottom) / 2 - b.top}; };
    svg.innerHTML = JSON.parse(box.dataset.links).map((l) => {
        const [cut, trig, first] = [at(l.cut), l.trigger && at(l.trigger), at(l.first) || at(l.id === "draft" ? "h-draft" : `h-${l.id}`)];
        if (!cut || !first) return "";
        const x0 = cut.r, x1 = first.l, y0 = cut.m, y1 = first.m;
        let out = `<path class="fork ${l.type}${l.on ? " on" : ""}" d="M${x0} ${y0} C${(x0 + x1) / 2} ${y0} ${(x0 + x1) / 2} ${y1} ${x1 - 3} ${y1}"/><circle class="dot${l.on ? " on" : ""}" cx="${x0}" cy="${y0}" r="3.5"/>`;
        if (trig) { const x = trig.l - 9; out += `<path pathLength="1" class="back${l.on ? " on" : ""}" d="M${trig.l} ${trig.m} C${x - 6} ${trig.m} ${x - 6} ${trig.m} ${x - 6} ${trig.m - 14} L${x - 6} ${cut.m + 14} C${x - 6} ${cut.m} ${x - 6} ${cut.m} ${cut.l - 4} ${cut.m}"/><path class="tip${l.on ? " on" : ""}" d="M${cut.l - 9} ${cut.m - 4} L${cut.l - 3} ${cut.m} L${cut.l - 9} ${cut.m + 4}"/>`; }
        return out;
    }).join("");
}
/** 全书里有长度的事：一条带子从开始那年拉到结束那年，拿不准的一段用斜线。 */
function spans() {
    const box = $(".eras"), list = JSON.parse(box.dataset.spans);
    for (const s of list) {
        const [a, b, z] = [s.a, s.b, s.c].map((y) => $(`[data-unit="y${y}"]`, box));
        if (!a || !b || a.offsetTop !== b.offsetTop) continue;
        const shelf = a.parentElement, r0 = a.offsetLeft + a.offsetWidth / 2, r1 = b.offsetLeft + 6, r2 = z && z.offsetTop === a.offsetTop ? z.offsetLeft + z.offsetWidth / 2 : b.offsetLeft + b.offsetWidth;
        const el = document.createElement("button");
        el.className = "span-b"; el.dataset.act = "sel"; el.dataset.id = s.id;
        el.style.cssText = `left:${r0}px;width:${Math.max(60, r2 - r0)}px;--sure:${Math.max(0, r1 - r0)}px`;
        el.innerHTML = `<i></i><span>${esc(X.cut(s.text, 11))}，${esc(s.len)}</span>`;
        shelf.classList.add("has-span");
        shelf.append(el);
    }
}

/* ---------- 动效 ---------- */
const rects = () => { const m = new Map(); for (const el of $$("[data-fly]", root)) { const r = el.getBoundingClientRect(); if (!m.has(el.dataset.fly) && r.width) m.set(el.dataset.fly, r); } return m; };
/** 改动前后同一拍从旧位置飞到新位置；减弱动效时只淡入，并给挪了位置的拍留一圈标记。 */
function flip(change) {
    const before = rects();
    change();
    render();
    if (document.hidden) return;
    const seen = new Set();
    for (const el of $$("[data-fly]", root)) {
        const id = el.dataset.fly, a = before.get(id), b = el.getBoundingClientRect();
        if (seen.has(id) || !b.width) continue;
        seen.add(id);
        if (!a) { el.animate([{opacity: 0}, {opacity: 1}], {duration: 220, easing: "ease-out"}); continue; }
        const [dx, dy] = [a.left - b.left, a.top - b.top];
        if (Math.abs(dx) + Math.abs(dy) < 3) continue;
        if (calm()) el.animate([{opacity: 0}, {opacity: 1}], {duration: 200});
        else { el.classList.add("flying"); el.animate([{transform: `translate(${dx}px,${dy}px)`}, {transform: "none"}], {duration: 460, easing: EASE}).finished.finally(() => el.classList.remove("flying")); }
    }
}
/** 放大：点中的那一格长成一整张纸；缩小：整张纸收回它的那一格。 */
function zoomTo(change, unit) {
    const paper = $("#paper"), full = paper.getBoundingClientRect(), was = ORDER.indexOf(u().scale);
    const from = unit && $(`[data-unit="${unit}"]`, paper)?.getBoundingClientRect();
    const old = {year: `y${u().year}`, month: `m${u().month}`, day: `d${u().day}`, period: `p${u().period}`}[u().scale];
    change();
    render();
    const now = ORDER.indexOf(u().scale), sheet = $(".sheet", paper);
    if (calm()) return sheet.animate([{opacity: 0}, {opacity: 1}], {duration: 180});
    const ghost = (a, b, fade) => {
        const el = document.createElement("div");
        el.className = "grow-sheet";
        document.body.append(el);
        const box = (r) => ({left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`});
        el.animate([{...box(a), opacity: fade ? 1 : .9}, {...box(b), opacity: fade ? .9 : 1, offset: .8}, {...box(b), opacity: 0}], {duration: 340, easing: EASE}).finished.finally(() => el.remove());
    };
    if (now > was) { if (from) ghost(from, full); sheet.animate([{opacity: 0, transform: "scale(.985)"}, {opacity: 0, offset: .35}, {opacity: 1, transform: "none"}], {duration: 340, easing: EASE}); }
    else if (now < was) {
        const target = $(`[data-unit="${old}"]`, paper);
        if (target) { target.scrollIntoView({block: "nearest"}); ghost(full, target.getBoundingClientRect(), true); target.classList.add("came"); setTimeout(() => target.classList.remove("came"), 900); }
        sheet.animate([{opacity: .2}, {opacity: 1}], {duration: 300, easing: "ease-out"});
    } else sheet.animate([{opacity: 0}, {opacity: 1}], {duration: 180});
}

/* ---------- 缩放 ---------- */
function zoom(scale, more = {}, unit) {
    const ui = u();
    zoomTo(() => {
        ui.view = "paper"; ui.issue = null;
        Object.assign(ui, more);
        // 换月、换年以后，“那一天”跟到新的年月里，路径才对得上。
        if (scale === "day" && more.day !== undefined) lookAt(more.day);
        else if (more.year !== undefined || more.month !== undefined) { const start = c().monthStart(ui.year, ui.month), n = c().monthDays(ui.year)[ui.month]; if (ui.day < start || ui.day >= start + n) ui.day = firstDay(start * c().ticksPerDay, (start + n) * c().ticksPerDay - 1) ?? start; }
        if (scale === "day") ui.period = null;
        ui.scale = scale;
    }, unit);
}
function firstDay(lo, hi) { const it = P.items(A.w, u().line, {ghosts: false}).filter((x) => x.lo >= lo && x.hi <= hi).sort((a, b) => a.lo - b.lo)[0]; return it ? Math.floor(it.lo / c().ticksPerDay) : null; }
function zoomBy(d) {
    const ui = u();
    if (ui.view !== "paper" || ui.issue) return;
    const i = ORDER.indexOf(ui.scale) + d;
    if (i < 0 || (d > 0 && i > 3)) return;
    const next = ORDER[i];
    zoom(next, {}, d > 0 ? {year: `y${ui.year}`, month: `m${ui.month}`, day: `d${ui.day}`}[next] : null);
}
function step(dir) {
    const ui = u();
    const slide = (fn) => { fn(); render(); if (!calm()) $(".sheet").animate([{transform: `translateX(${dir * 28}px)`, opacity: .3}, {transform: "none", opacity: 1}], {duration: 240, easing: EASE}); };
    slide(() => {
        if (ui.scale === "year") { ui.year += dir; const s = c().monthStart(ui.year, ui.month); ui.day = firstDay(s * c().ticksPerDay, (s + c().monthDays(ui.year)[ui.month]) * c().ticksPerDay - 1) ?? s; }
        else if (ui.scale === "month") { const n = A.w.calendar.months.length; let m = ui.month + dir; if (m < 0) { m = n - 1; ui.year -= 1; } if (m >= n) { m = 0; ui.year += 1; } ui.month = m; const s = c().monthStart(ui.year, m); ui.day = firstDay(s * c().ticksPerDay, (s + c().monthDays(ui.year)[m]) * c().ticksPerDay - 1) ?? s; }
        else lookAt(ui.day + dir);
    });
}
function select(id, {keep = false} = {}) {
    const ui = u();
    ui.sel = id; ui.tab = "beat"; ui.sheet = true;
    if (!keep) ui.marked = [];
    if (ui.compose && ui.compose.id !== id) ui.compose = null;
    if (ui.place && ui.place !== id) ui.place = null;
    render();
    const el = $(`#paper [data-id="${id}"]`);
    if (el) el.scrollIntoView({block: "nearest", inline: "nearest"});
}
function setLine(id) {
    const ui = u(), back = ui.line;
    flip(() => { ui.line = id; ui.pop = null; ui.dismissed = false; ui.issue = null; ui.marked = []; ui.compose = null; ui.lineInfo = ui.view === "lines" ? id : null; if (ui.tab === "beat" && ui.sel && !M.solve(A.w, id).seq.includes(ui.sel) && !M.wiped(A.w, id).includes(ui.sel)) { ui.sel = null; ui.tab = "loose"; } });
    // 换到回溯的那条线：被抹掉的几拍从后往前一拍一拍划掉。
    if (back !== id && !calm()) { const list = $$("#paper .is-ghost[data-id]"); list.reverse().forEach((el, i) => { el.classList.add("wipe"); el.style.setProperty("--w", `${i * 130}ms`); }); }
}

/* ---------- 问题 ---------- */
function openIssue(key) {
    const ui = u(), w = A.w;
    const p = M.solve(w, ui.line).pending.find((x) => x.key === key);
    if (!p) return;
    flip(() => {
        ui.compose = null; ui.issue = key; ui.tab = "issues"; ui.sheet = !A.narrow(); ui.focusRef = null;
        ui.marked = p.kind === "time-conflict" ? [] : p.beats.filter((x) => w.beats[x]);
        if (p.kind === "fork-time-mismatch") { ui.view = "lines"; ui.lineInfo = p.line; ui.tab = "line"; ui.sheet = true; return; }
        ui.view = "paper";
        if (p.kind === "time-placement-mismatch") { locate(p.partner); locate(p.beat); if (ui.scale !== "month") ui.scale = "year"; }
        if (p.kind === "time-invalid") { ui.sel = p.beat; ui.tab = "issues"; }
    });
}
function nextIssue() { const list = M.solve(A.w, u().line).pending; if (!list.length) return; const i = list.findIndex((p) => p.key === u().issue); openIssue(list[(i + 1) % list.length].key); }
const refOf = (ref) => M.solve(A.w, u().line).refs.get(ref);
const changeWhen = (id, index, next) => M.setWhen(A.w, id, A.w.beats[id].when.flatMap((x, i) => (i === index ? (next ? [next] : []) : [x])));
const quoteOnly = (s) => ({kind: "quote", quote: s.quote || X.statement(A.w, s), ...(s.basis ? {basis: s.basis} : {})});
function editWhen(id, index) {
    const ui = u(), s = index === null ? null : A.w.beats[id].when[index];
    const seq = M.solve(A.w, G.lineFor(A.w, id)).seq, at = seq.indexOf(id);
    // 参照缺省取前面最近一拍有日期的。
    let ref = s && s.of; for (let i = at - 1; !ref && i >= 0; i -= 1) if (M.stateOf(A.w, G.lineFor(A.w, id), seq[i]) === "anchored") ref = seq[i];
    ref ||= seq.find((x) => x !== id);
    ui.sel = id; ui.tab = "beat"; ui.sheet = true; ui.place = null;
    const readable = !s || (s.quote && G.readings(A.w, id, s.quote, ref).length > 0);
    ui.compose = {id, index, text: s ? s.quote || "" : "", ref, pick: 0, mode: readable ? "text" : "form", form: G.toForm(s && s.kind !== "quote" ? s : {kind: "date", ...M.dateParts(A.w, u().day)}, ref)};
    render();
    const el = $(ui.compose.mode === "text" ? '[data-in="text"]' : '[data-form="kind"]');
    if (el) { el.focus({preventScroll: true}); el.scrollIntoView({block: "nearest"}); }
}
function saveWhen(statement) {
    const ui = u(), id = ui.compose.id, next = M.setWhen(A.w, id, G.nextWhen(A.w, statement));
    flip(() => { commit(next, statement.kind === "quote" ? "存下了原话" : `${X.name(A.w, id, 10)}写上了时间`); ui.compose = null; ui.preview = null; if (ui.view === "paper" && !ui.issue) { const d = dayOf(id); if (d && !$(`#paper [data-id="${id}"]`) && ui.scale !== "all") locate(id); } });
}

/* ---------- 分叉 ---------- */
function backDefault(d) {
    const s = M.solve(A.w, d.parent).net.between(d.cut, d.trigger), cc = c();
    if (s.state !== "ok" || !Number.isFinite(s.hi) || s.hi <= 0) return {min: 1, max: 1, unit: "day"};
    const [unit, size] = s.hi >= 3 * cc.ticksPerDay || !cc.ticksPerHour ? ["day", cc.ticksPerDay] : ["hour", cc.ticksPerHour];
    return {min: Math.max(0, Math.floor(Math.max(0, s.lo) / size)), max: Math.ceil(s.hi / size), unit};
}
const nth = (n) => `第 ${n} 遍`;
function nameFor(d) {
    if (d.type !== "rollback") return d.type === "if" ? "如果" : d.type === "dream" ? "梦" : "另一条路";
    const at = dayOf(d.cut, d.parent);
    if (!at) return "再来一遍";
    const n = X.dayN(A.w, at.day);
    return `${n ? `第 ${n} 天` : X.range(A.w, at.lo, at.hi, {near: true}).replace(/ \S*$/, "")} ${nth(P.redone(A.w, at.day).length + 2)}`;
}
function openFork(id, type) {
    const ui = u(), parent = ui.line, seq = M.sequence(A.w, parent), i = seq.indexOf(id);
    const d = {parent, type, trigger: null, cut: id, who: "e1", carry: [], copy: [], pick: false, edit: null, name: ""};
    if (type === "rollback") {
        d.trigger = id; d.cut = seq[i - 1];
        const day = dayOf(id, parent);
        // 切口缺省取当天的第一拍：回到这一天刚开始。
        if (day) { const same = seq.slice(0, i).find((x) => { const y = dayOf(x, parent); return y && y.day === day.day; }); if (same) d.cut = same; }
        d.carry = A.carryable(d.who); d.back = backDefault(d);
    } else d.back = {min: 1, max: 1, unit: "day"};
    d.name = nameFor(d);
    flip(() => { ui.draft = d; ui.view = "lines"; ui.sheet = true; ui.issue = null; ui.compose = null; });
    $('[data-node="h-draft"]')?.scrollIntoView({block: "center", inline: "end"});
}
A.checkDraft = () => {
    const d = u().draft, out = {};
    if (!d.name.trim()) out.block = "还没起名";
    if (d.type !== "rollback") return out;
    if (!(d.back.min <= d.back.max)) { out.block = out.bad = "最少不能大于最多"; return out; }
    const s = M.solve(A.w, d.parent).net.between(d.cut, d.trigger), g = M.T.gapRange(c(), A.w.fuzzy, d.back);
    if (s.state === "ok" && g.hi < s.lo) out.bad = "倒回得不够久，到不了切口";
    return out;
};
function submitFork() {
    const ui = u(), d = ui.draft;
    let world, id;
    if (d.edit) { id = d.edit; world = {...A.w, lines: A.w.lines.map((l) => (l.id === id ? {...l, name: d.name, cut: d.cut, ...(d.type === "rollback" ? {trigger: d.trigger, who: d.who, back: d.back, carry: d.carry} : {})} : l))}; }
    else ({world, id} = M.createFork(A.w, d));
    flip(() => { commit(world, d.edit ? "分叉改好了" : `建了「${d.name}」`); ui.draft = null; ui.line = id; ui.lineInfo = id; ui.tab = "line"; ui.dismissed = false; });
    if (d.type === "rollback" && !calm()) $$("#paper .is-ghost[data-id]").reverse().forEach((el, i) => { el.classList.add("wipe"); el.style.setProperty("--w", `${i * 130}ms`); });
}

/* ---------- 历法 ---------- */
function openCalendar(stored) {
    u().cal = {draft: {calendar: clone(stored || A.w.calendar), dayOne: clone(A.w.dayOne), fuzzy: clone(A.w.fuzzy)}, sheet: "plain", open: ["day1"], mode: "form", json: "", stored: stored ? 1 : 0};
    checkCal();
    if (stored) u().cal.stored = u().cal.problems.length;
}
function checkCal() {
    const k = u().cal, d = k.draft, raw = M.T.validateCalendar(d.calendar);
    k.problems = raw.ok ? [] : raw.problems.map((p) => X.problem(d.calendar, p));
    if (raw.ok) {
        if (M.T.dayOneProblem(M.compile(d.calendar), d.dayOne)) k.problems.push(X.problem(d.calendar, {path: "/dayOne", message: ""}));
        for (const [w, g] of Object.entries(d.fuzzy.words)) if (g.max !== undefined && g.min > g.max) k.problems.push({key: `word-${w}`, text: `「${w}」的最少不能大于最多`});
    }
    k.ok = k.problems.length === 0;
    k.dirty = JSON.stringify([d.calendar, d.dayOne, d.fuzzy]) !== JSON.stringify([A.w.calendar, A.w.dayOne, A.w.fuzzy]);
    k.impact = [];
    if (k.ok && k.dirty) {
        const after = {...A.w, calendar: d.calendar, dayOne: d.dayOne, fuzzy: d.fuzzy};
        k.impact = ["main", ...A.w.lines.map((l) => l.id)].map((line) => { const x = M.diff(A.w, after, line), gone = new Set(x.gone.map((p) => p.key)); return {line, after, bad: x.added, good: x.gone, old: M.solve(A.w, line).pending.filter((p) => !gone.has(p.key))}; });
    }
}
function setPath(path, value) {
    const k = u().cal, d = clone(k.draft), at = path.split(".");
    if (path.startsWith("dayOne.")) d.dayOne[at[1]] = value;
    else if (path.startsWith("words.")) { const g = d.fuzzy.words[at[1]]; if (value === null) delete g[at[2]]; else g[at[2]] = value; }
    else if (/^leap\.\d+\.month$/.test(path)) { const l = d.calendar.leap[at[1]]; l.months = {[value]: Object.values(l.months || {})[0] ?? 30}; }
    else { let o = d.calendar; for (const x of at.slice(0, -1)) o = o[x]; o[at.at(-1)] = value; }
    k.draft = d;
    // 平年的月变短以后，闰年那个月还停在旧的天数会多出一大截：跟着保持原来多的那几天。
    const m = /^months\.(\d+)\.days$/.exec(path);
    if (m && Number.isFinite(value)) { const mo = d.calendar.months[m[1]], old = u().cal.base?.[mo.id]; for (const l of d.calendar.leap || []) if (l.months && l.months[mo.id] !== undefined) { const extra = (old ? old.leap - old.days : 1); l.months[mo.id] = Math.max(1, value + extra); } }
    checkCal();
}
function editCal(fn) { const k = u().cal, d = clone(k.draft); fn(d.calendar, d); k.draft = d; checkCal(); render(); }

/* ---------- 点击 ---------- */
const ACT = {
    pop: (d) => { u().pop = u().pop === d.v ? null : d.v; render(); if (u().pop) $("#pop button,#pop input")?.focus(); },
    start: (d) => { begin(d.v); render(); },
    theme: () => { const h = document.documentElement; h.dataset.nbAppearance = h.dataset.nbAppearance === "dark" ? "light" : "dark"; render(); },
    width: (d) => { root.classList.toggle("force", d.v === "narrow"); fit(); u().sheet = false; render(); },
    view: (d) => { const ui = u(); const go = () => { ui.view = d.v; ui.pop = null; ui.compose = null; ui.issue = null; ui.marked = []; if (d.v !== "lines") ui.draft = null; if (d.v === "lines") { ui.lineInfo = ui.line; ui.tab = "line"; } if (d.v === "calendar") { openCalendar(); base(); } ui.sheet = d.v === "calendar" && !A.narrow(); }; flip(go); },
    zoom: (d) => { const ui = u(), more = {}; for (const k of ["year", "month", "day"]) if (d[k] !== undefined) more[k] = Number(d[k]); if (d.period) more.period = d.period; if (ui.place && d.day) return placeOn(Number(d.day)); if (d.scale === ui.scale && !d.period && !ui.issue) return; zoom(d.scale, more, d.unit); },
    in: () => zoomBy(1), out: () => zoomBy(-1), step: (d) => step(Number(d.dir)),
    day: (d, e) => { const el = e.target.closest("[data-day]"); if (!el) return; const day = Number(el.dataset.day); if (u().place) placeOn(day); else zoom("day", {day}, `d${day}`); },
    nearest: () => { const t = u().day * c().ticksPerDay, it = P.items(A.w, u().line, {ghosts: false}).filter((x) => Number.isFinite(x.lo) && x.hi - x.lo < c().ticksPerDay).sort((a, b) => Math.abs(a.lo - t) - Math.abs(b.lo - t))[0]; if (it) zoom("day", {day: Math.floor(it.lo / c().ticksPerDay)}); },
    naming: (d) => { u().naming = d.v; render(); },
    person: (d) => { const l = u().people; u().people = l.includes(d.who) ? l.filter((x) => x !== d.who) : X.PEOPLE.map((p) => p.id).filter((x) => x === d.who || l.includes(x)); render(); },
    undo, redo,
    tab: (d) => { u().sheet = A.narrow() ? !(u().sheet && u().tab === d.v) : true; u().tab = d.v; u().compose = null; if (u().view === "lines" && d.v === "line") u().lineInfo = u().line; render(); },
    sel: (d) => select(d.id),
    locate: (d) => { u().view = "paper"; u().issue = null; zoomTo(() => locate(d.id, true)); },
    line: (d) => setLine(d.line),
    dismiss: () => { u().dismissed = true; render(); },
    chapter: (d) => { const ui = u(); ui.chapter = d.id; const line = A.w.chapterLine[d.id]; if (d.stay) { ui.dismissed = false; render(); } else if (line !== ui.line) setLine(line); else render(); },
    back: () => { const ui = u(); if (ui.view === "jump") { ui.view = "paper"; ui.jump = null; render(); } },
    jump: (d) => { const ui = u(); if (d.to === "text" && d.id && A.w.beats[d.id].chapter) ui.chapter = A.w.beats[d.id].chapter; ui.view = "jump"; ui.issue = null; ui.compose = null; ui.jump = {to: d.to, id: d.id || (d.to === "text" ? "" : ui.sel || "")}; render(); },
    "open-issue": (d) => openIssue(d.key), "next-issue": nextIssue,
    "close-issue": () => flip(() => { u().issue = null; u().marked = []; }),
    "focus-ref": (d) => { u().focusRef = d.ref; flip(() => {}); },
    "fix-ref": (d) => { const ui = u(), p = M.solve(A.w, ui.line).pending.find((x) => x.key === ui.issue), x = M.witness(A.w, ui.line, p, d.ref); const said = x.fix.gap ? X.gap(A.w, x.fix.gap) : X.statement(A.w, x.fix); flip(() => { commit(changeWhen(x.beat, x.index, x.fix), `「${x.statement.quote || X.statement(A.w, x.statement)}」改成 ${said}，对上了`); ui.scale = "year"; }); },
    "edit-ref": (d) => { const x = refOf(d.ref); editWhen(x.beat, x.index); },
    "drop-ref": (d) => { const x = refOf(d.ref); flip(() => commit(changeWhen(x.beat, x.index, null), "去掉了一句")); },
    "quote-ref": (d) => { const x = refOf(d.ref); flip(() => commit(changeWhen(x.beat, x.index, quoteOnly(x.statement)), "只留下了原话")); },
    compose: () => editWhen(u().sel, null),
    "edit-when": (d) => editWhen(u().sel, Number(d.i)),
    "drop-when": (d) => { const id = u().sel; flip(() => { u().compose = null; commit(changeWhen(id, Number(d.i), null), "去掉了一句"); }); },
    "quote-when": (d) => { const id = u().sel; flip(() => commit(changeWhen(id, Number(d.i), quoteOnly(A.w.beats[id].when[d.i])), "只留下了原话")); },
    "edit-time": (d) => editWhen(d.id, Math.max(0, A.w.beats[d.id].when.findIndex((x) => ["date", "after", "before"].includes(x.kind)))),
    "edit-invalid": (d) => editWhen(d.id, Number(d.i)),
    "quote-invalid": (d) => flip(() => commit(changeWhen(d.id, Number(d.i), quoteOnly(A.w.beats[d.id].when[d.i])), "只留下了原话")),
    "move-before": (d) => flip(() => commit(M.moveBefore(A.w, d.id, d.partner), "挪到前面了")),
    "place-loose": (d) => flip(() => { const w = A.w, line = w.beats[d.id].line; commit({...w, orders: {...w.orders, [line]: [...w.orders[line], d.id]}, loose: {...w.loose, [line]: w.loose[line].filter((x) => x !== d.id)}}, "排好了先后"); }),
    "compose-mode": (d) => { const p = u().compose; if (d.v === "form" && p.mode === "text") { const cur = G.current(A.w); if (cur.statement) p.form = G.toForm(cur.statement, p.ref); else p.form.quote = p.text; } p.mode = d.v; render(); },
    cand: (d) => { u().compose.pick = Number(d.i); typed(); },
    "save-when": () => { const cur = G.current(A.w); if (cur.statement) saveWhen(cur.statement); },
    "save-quote": () => { const t = u().compose.text.trim(); if (t) saveWhen({kind: "quote", quote: t, basis: {kind: "author"}}); },
    "cancel-compose": () => { u().compose = null; render(); },
    "pick-day": () => { const ui = u(); ui.place = ui.place ? null : ui.sel; ui.compose = null; ui.view = "paper"; ui.issue = null; if (!["year", "month"].includes(ui.scale)) ui.scale = "year"; if (A.narrow()) ui.sheet = false; render(); },
    unfold: (d) => { u().unfold.push(d.key === "-Infinity" ? -Infinity : Number(d.key)); render(); },
    "line-info": (d) => { u().lineInfo = d.line; u().tab = "line"; u().sheet = true; render(); },
    "fork-info": (d) => { const ui = u(); flip(() => { ui.view = "lines"; ui.lineInfo = d.line; ui.tab = "line"; ui.sheet = true; }); },
    "fork-from": (d) => openFork(d.id, "if"), "fork-back": (d) => openFork(d.id, "rollback"),
    "fork-edit": (d) => { const l = M.lineOf(A.w, d.line); const ui = u(); flip(() => { ui.view = "lines"; ui.issue = null; ui.sheet = true; ui.lineInfo = d.line; ui.draft = {edit: l.id, parent: l.parent, type: l.type, name: l.name, cut: l.cut, trigger: l.trigger || null, who: l.who || "e1", back: {...(l.back || {min: 1, max: 1, unit: "day"})}, carry: [...l.carry], copy: [], pick: false}; }); },
    "draft-type": (d) => { const x = u().draft, was = nameFor(x); x.type = d.v; if (d.v === "rollback") { x.trigger ||= x.cut; const seq = M.sequence(A.w, x.parent); if (x.cut === x.trigger) x.cut = seq[Math.max(0, seq.indexOf(x.cut) - 1)]; x.back = backDefault(x); x.carry = A.carryable(x.who); } else if (x.trigger) { x.cut = x.trigger; x.trigger = null; } if (!x.name || x.name === was) x.name = nameFor(x); render(); },
    "draft-pick": () => { u().draft.pick = !u().draft.pick; if (A.narrow()) u().sheet = false; render(); },
    "pick-cut": (d) => { const x = u().draft, seq = M.sequence(A.w, x.parent); if (!seq.includes(d.id) || (x.trigger && seq.indexOf(d.id) >= seq.indexOf(x.trigger))) { say("切口要在触发处之前", null); return render(); } draftSet("cut", d.id); x.pick = false; render(); },
    "draft-carry": (d) => { const x = u().draft, on = x.carry.some((y) => y.path === d.path); x.carry = on ? x.carry.filter((y) => y.path !== d.path) : A.carryable(x.who).filter((y) => y.path === d.path || x.carry.includes(y)); render(); },
    "draft-copy": (d) => { const x = u().draft; x.copy = x.copy.includes(d.id) ? x.copy.filter((y) => y !== d.id) : M.untold(A.w, x.parent, x.cut).filter((y) => y === d.id || x.copy.includes(y)); render(); },
    "draft-submit": submitFork,
    "draft-cancel": () => flip(() => { u().draft = null; if (single()) u().view = "paper"; }),
    "cal-panel": () => { u().sheet = !u().sheet; render(); },
    "cal-sheet": (d) => { u().cal.sheet = d.v; render(); },
    "cal-tpl": (d) => { const t = G.TEMPLATES[d.v].make(); editCal((_, x) => { x.calendar = clone(t.calendar); x.dayOne = clone(t.dayOne); }); base(true); u().cal.sheet = "plain"; render(); },
    "cal-move": (d) => editCal((cal) => { const i = Number(d.i), j = i + Number(d.by); [cal.months[i], cal.months[j]] = [cal.months[j], cal.months[i]]; }),
    "cal-del": (d) => editCal((cal) => { cal.months.splice(Number(d.i), 1); }),
    "cal-add": () => editCal((cal) => { let n = cal.months.length + 1; while (cal.months.some((m) => m.id === `x${n}`)) n += 1; cal.months.push({id: `x${n}`, name: "新的月", days: 30}); }),
    "cal-era-add": () => editCal((cal) => { cal.eras = [...(cal.eras || []), {id: `era${Date.now() % 1e5}`, name: "新的纪", start: ((cal.eras || []).at(-1)?.start || 0) + 100}]; }),
    "cal-era-del": (d) => editCal((cal) => cal.eras.splice(Number(d.i), 1)),
    "cal-leap-add": () => editCal((cal) => { const m = cal.months.at(-1); cal.leap = [...(cal.leap || []), {every: 4, offset: 0, months: {[m.id]: m.days + 1}}]; }),
    "cal-leap-del": (d) => editCal((cal) => cal.leap.splice(Number(d.i), 1)),
    "cal-per-add": () => editCal((cal) => { cal.periods = [...(cal.periods || []), {id: `p${Date.now() % 1e5}`, name: "新的时段", from: 0, to: 2}]; }),
    "cal-per-del": (d) => editCal((cal) => cal.periods.splice(Number(d.i), 1)),
    "cal-mode": (d) => { const k = u().cal; k.mode = d.v; k.jsonErr = ""; if (d.v === "json") k.json = JSON.stringify(k.draft.calendar, null, 2); render(); },
    "cal-open": (d, e) => { e.preventDefault(); const k = u().cal, det = e.target.closest("details"); k.open = det.open ? k.open.filter((x) => x !== d.key) : [...k.open, d.key]; det.open = !det.open; cache.delete("#mbody"); },
    "cal-reset": () => { openCalendar(); base(); render(); },
    "cal-save": () => { const d = u().cal.draft, w = A.w; saveCal({...w, calendar: d.calendar, dayOne: d.dayOne, fuzzy: d.fuzzy, previous: {calendar: w.calendar, dayOne: w.dayOne, fuzzy: w.fuzzy}}, "历法存好了"); },
    "cal-previous": () => { const w = A.w, p = w.previous; if (p) saveCal({...w, ...p, previous: {calendar: w.calendar, dayOne: w.dayOne, fuzzy: w.fuzzy}}, "改回了上一份历法"); },
};
/** 历法不进撤销栈，单独给“改回上一份”；看的位置按同一刻换到新历法里。 */
function saveCal(next, text) {
    const tick = u().day * c().ticksPerDay;
    void tick;
    commit(next, text, {undo: false});
    past = past.map((s) => ({...s, w: {...s.w, calendar: next.calendar, dayOne: next.dayOne, fuzzy: next.fuzzy, previous: next.previous}}));
    future = [];
    const it = P.items(A.w, "main", {ghosts: false}).filter((x) => Number.isFinite(x.lo) && Number.isFinite(x.hi)).sort((a, b) => b.lo - a.lo);
    lookAt(dayOf("c29", "main")?.day ?? (it[0] ? Math.floor(it[0].lo / c().ticksPerDay) : M.dayOneOk(A.w) ? Math.floor(M.T.dayOneTick(c(), A.w.dayOne) / c().ticksPerDay) : 0));
    say(text, "previous");
    if (u().view === "calendar") { openCalendar(); base(); }
    render();
}
/** 记下各月平年与闰年差几天，改月长时闰年跟着走。 */
function base() { const cal = u().cal.draft.calendar; u().cal.base = Object.fromEntries(cal.months.map((m) => [m.id, {days: m.days, leap: (cal.leap || []).map((l) => l.months && l.months[m.id]).find((x) => x !== undefined) ?? m.days}])); }
function placeOn(day) {
    const id = u().place;
    const statement = {kind: "date", ...M.dateParts(A.w, day), basis: {kind: "author"}};
    const kept = A.w.beats[id].when.filter((x) => !["date", "after", "before"].includes(x.kind));
    flip(() => { u().place = null; u().sel = id; commit(M.setWhen(A.w, id, [...kept, statement]), `放到了${X.range(A.w, day * c().ticksPerDay, (day + 1) * c().ticksPerDay - 1, {near: true, mode: u().naming})}`); });
}
function draftSet(k, v) {
    const x = u().draft, was = nameFor(x);
    if (k.startsWith("back.")) { x.back = {...x.back, [k.slice(5)]: k === "back.unit" ? v : Number(v)}; return; }
    x[k] = v;
    if (k === "trigger") { const seq = M.sequence(A.w, x.parent); if (seq.indexOf(x.cut) >= seq.indexOf(v)) x.cut = seq[Math.max(0, seq.indexOf(v) - 1)]; }
    if (k === "who") x.carry = A.carryable(v);
    if ((k === "cut" || k === "trigger") && x.type === "rollback") x.back = backDefault(x);
    if (k === "cut") x.copy = x.copy.filter((y) => M.untold(A.w, x.parent, v).includes(y));
    if (k !== "name" && x.name === was) x.name = nameFor(x);
}
/** 打字时只刷新读法、落点与纸面。 */
function typed() { $("#result").innerHTML = G.resultHtml(A.w); cache.delete("#mbody"); paintPaper(); }

root.addEventListener("click", (e) => {
    const el = e.target.closest("[data-act]");
    if (!el || el.disabled) { if (u().pop && !e.target.closest(".pop")) { u().pop = null; render(); } return; }
    if (u().pop && !el.closest(".pop") && el.dataset.act !== "pop") u().pop = null;
    ACT[el.dataset.act]?.(el.dataset, e);
});
root.addEventListener("compositionstart", () => { composing = true; });
root.addEventListener("compositionend", (e) => { composing = false; input(e); });
root.addEventListener("input", (e) => { if (!composing && !e.isComposing) input(e); });
root.addEventListener("change", (e) => { const el = e.target; if (el.tagName === "SELECT" && (el.dataset.in || el.dataset.form)) input(e); });
function input(e) {
    const el = e.target, d = el.dataset, v = el.type === "checkbox" ? el.checked : el.value;
    if (d.in) { const p = u().compose; p[d.in] = v; p.pick = 0; typed(); }
    else if (d.form) { u().compose.form[d.form] = v; if (["kind", "word"].includes(d.form)) render(); typed(); }
    else if (d.draft) { draftSet(d.draft, v); render(); }
    else if (d.cal) { setPath(d.cal, el.type === "number" ? (v === "" ? null : Number(v)) : v); render(); }
    else if (d.json !== undefined) { const k = u().cal; k.json = v; try { const x = JSON.parse(v); if (!x || !Array.isArray(x.months)) throw new Error("months"); k.jsonErr = ""; k.draft = {...k.draft, calendar: x}; checkCal(); } catch { k.jsonErr = "这段 JSON 读不通，或者缺了 months"; k.ok = false; } paintAround(); }
}
function paintAround() { const el = $(".json"), a = el.selectionStart, s = el.scrollTop; if (u().cal.ok) render(); else { paintMargin(); } const n = $(".json"); n.focus(); n.setSelectionRange(a, a); n.scrollTop = s; }

/* 裁月：拖右边的把手，松手前就看得到掉下去的是哪几格。 */
root.addEventListener("pointerdown", (e) => {
    const g = e.target.closest("[data-grip]");
    if (!g) return;
    e.preventDefault();
    const i = Number(g.dataset.grip), cw = parseFloat(getComputedStyle(g.parentElement).getPropertyValue("--cw")), x0 = e.clientX, n0 = Math.round(g.offsetLeft / cw);
    let last = n0;
    const move = (ev) => { const n = Math.max(1, n0 + Math.round((ev.clientX - x0) / cw)); if (n !== last) { last = n; trim(i, n); } };
    const up = () => { removeEventListener("pointermove", move); removeEventListener("pointerup", up); removeEventListener("pointercancel", up); $(`[data-grip="${i}"]`)?.focus(); };
    addEventListener("pointermove", move); addEventListener("pointerup", up); addEventListener("pointercancel", up);
});
function trim(i, n) { const k = u().cal, m = k.draft.calendar.months[i]; setPath(k.sheet === "leap" ? `leap.0.months.${m.id}` : `months.${i}.days`, Math.max(1, n)); render(); }

addEventListener("keydown", (e) => {
    const t = e.target, typing = /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName) && t.type !== "checkbox";
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !typing) { e.preventDefault(); return e.shiftKey ? redo() : undo(); }
    if (e.key === "Escape") {
        const ui = u();
        if (ui.pop) { const v = ui.pop; ui.pop = null; render(); $(`[data-act="pop"][data-v="${v}"]`)?.focus(); return; }
        if (ui.compose) return ACT["cancel-compose"]();
        if (ui.place) { ui.place = null; return render(); }
        if (ui.draft) { if (ui.draft.pick) { ui.draft.pick = false; return render(); } return ACT["draft-cancel"](); }
        if (ui.issue) return ACT["close-issue"]();
        if (ui.sheet && A.narrow()) { ui.sheet = false; return render(); }
        return;
    }
    if (e.key === "Enter" && t.dataset && t.dataset.in === "text" && !e.isComposing) { const cur = G.current(A.w); if (cur.statement) saveWhen(cur.statement); return; }
    if (t.dataset && t.dataset.grip !== undefined && /^Arrow(Left|Right)$/.test(e.key)) { e.preventDefault(); const m = u().cal.draft.calendar.months[t.dataset.grip]; return trim(Number(t.dataset.grip), m.days + (e.key === "ArrowLeft" ? -1 : 1)); }
    if (typing || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
    if (u().pop && /^Arrow(Up|Down)$/.test(e.key)) { e.preventDefault(); const l = $$("#pop button,#pop input"), i = l.indexOf(document.activeElement); return l[(i + (e.key === "ArrowDown" ? 1 : l.length - 1)) % l.length].focus(); }
    if (e.key === "+" || e.key === "=") return zoomBy(1);
    if (e.key === "-") return zoomBy(-1);
    if (e.key === "n") return nextIssue();
    if (/^Arrow(Left|Right)$/.test(e.key) && u().view === "paper" && !u().issue) {
        e.preventDefault();
        const seq = M.solve(A.w, u().line).seq.filter((x) => dayOf(x)), i = seq.indexOf(u().sel), d = e.key === "ArrowRight" ? 1 : -1;
        const id = seq[i < 0 ? (d > 0 ? 0 : seq.length - 1) : Math.max(0, Math.min(seq.length - 1, i + d))];
        if (id) { if (u().scale !== "all") locate(id); select(id); }
    }
});

/* ---------- 起 ---------- */
function fit() {
    const w = root.clientWidth, force = root.classList.contains("force");
    root.classList.toggle("narrow", force || w < 780);
    root.classList.toggle("mid-w", !force && w >= 780 && w < 1240);
}
shell();
begin("now");
fit();
render();
let seen = 0;
new ResizeObserver(() => { const w = $("#paper").clientWidth; if (Math.abs(w - seen) < 2) return; seen = w; fit(); render(); }).observe($("#paper"));
document.fonts?.ready.then(() => { if (u().view === "lines") wires(); });
window.__proto = {A, ACT};
})();
