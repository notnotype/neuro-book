/* 经折：时间是一条折起来的长纸。确切的事竖写在它那一页里；只知道范围的事横铺在它可能落到的几页上；
   没有事的年月折起来；倒回是把纸折回去，露出纸背，再写第二遍。 */
"use strict";
const T = window.StoryTime, SM = window.SAMPLE, C0 = SM.custom, G0 = SM.gregorian;
const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const h = s => String(s ?? "").replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]);
const clone = x => structuredClone(x);
const reduced = () => matchMedia("(prefers-reduced-motion:reduce)").matches;
const tok = n => { const v = getComputedStyle(document.documentElement).getPropertyValue(n).trim(); return v.endsWith("ms") ? parseFloat(v) : v; };

const ICON = {
  clock: '<circle cx="8" cy="8" r="6"/><path d="M8 4.5V8l2.3 1.5"/>', net: '<rect x="6" y="2" width="4" height="4" rx="1"/><rect x="1.5" y="10" width="4" height="4" rx="1"/><rect x="10.5" y="10" width="4" height="4" rx="1"/><path d="M8 6v2.2M3.5 10V8.2h9V10"/>',
  cols: '<rect x="2" y="2.5" width="12" height="11" rx="1.5"/><path d="M6 2.5v11M10 2.5v11"/>', mark: '<path d="M4 2.5h8v11L8 10.6 4 13.5z"/>', eye: '<path d="M2 8s2.2-4 6-4 6 4 6 4-2.2 4-6 4-6-4-6-4zM3 13 13 3"/>', ask: '<circle cx="8" cy="8" r="6"/><path d="M6.3 6.2C6.5 4.4 9.7 4.5 9.7 6.4c0 1.2-1.7 1.3-1.7 2.5M8 11.2v.1"/>',
  warn: '<path d="M8 2.5 14.2 13H1.8zM8 6.6v3M8 11.3v.1"/>', undo: '<path d="M3 6.5h6.5a3.2 3.2 0 0 1 0 6.5H6M5.7 3.6 2.8 6.5l2.9 2.9"/>', redo: '<path d="M13 6.5H6.5a3.2 3.2 0 0 0 0 6.5H10M10.3 3.6l2.9 2.9-2.9 2.9"/>',
  fork: '<circle cx="4.5" cy="3.5" r="1.5"/><circle cx="4.5" cy="12.5" r="1.5"/><circle cx="11.5" cy="5.5" r="1.5"/><path d="M4.5 5v6M11.5 7c0 2.6-7 1.6-7 4"/>', folder: '<path d="M2 4.5h4l1.4 1.6H14v6.4H2z"/>', book: '<path d="M3.5 2.5h9v11h-9a1 1 0 0 1-1-1v-9a1 1 0 0 1 1-1zM2.5 11.3h10"/>', list: '<path d="M2.5 4h2M7 4h6.5M4 8h2M8 8h5.5M4 12h2M8 12h5.5"/>', shelf: '<path d="M3 3v10M6 3v10M9 3.3l3.5 9.5M3 13h3"/>',
  chat: '<path d="M2.5 3h8v6h-5l-3 2.4zM12 6h1.8v7l-2.2-1.6H7.5"/>', gear: '<circle cx="8" cy="8" r="2.2"/><path d="M8 1.8v2M8 12.2v2M1.8 8h2M12.2 8h2M3.6 3.6 5 5M11 11l1.4 1.4M12.4 3.6 11 5M5 11l-1.4 1.4"/>', user: '<circle cx="8" cy="5.4" r="2.6"/><path d="M3 13.4c.6-2.7 2.5-4 5-4s4.400 1.300 5 4"/>', cal: '<rect x="2.5" y="3.500" width="11" height="10" rx="1.500"/><path d="M2.500 6.800h11M5.500 2v2.500M10.500 2v2.500"/>',
  moon: '<path d="M13 9.300A5.500 5.500 0 1 1 6.700 3 4.400 4.400 0 0 0 13 9.300z"/>', sun: '<circle cx="8" cy="8" r="2.800"/><path d="M8 1.500v1.400M8 13.100v1.400M1.500 8h1.400M13.100 8h1.400M3.400 3.400l1 1M11.600 11.600l1 1M12.600 3.400l-1 1M4.400 11.600l-1 1"/>', x: '<path d="m4 4 8 8M12 4l-8 8"/>', down: '<path d="m4.500 6.500 3.500 3.500 3.500-3.500"/>', left: '<path d="M10 3.500 5.500 8l4.500 4.500"/>', back: '<path d="M14 5v6H3M6.500 7.500 3 11l3.500 3.500"/>', more: '<path d="M3.500 8h.1M8 8h.1M12.500 8h.1"/>', ok: '<path d="m3.500 8.500 3 3 6-7"/>'
};
const ic = n => `<svg class="ic" viewBox="0 0 16 16" aria-hidden="true">${ICON[n]}</svg>`;

/* ================= 数据 ================= */
const PEOPLE = C0.people, person = id => PEOPLE.find(p => p.id === id)?.name ?? id;
const KIND = { rollback: "回溯", branch: "分支", dream: "梦境", if: "IF" }, END = { go: "接着讲", back: "回到父线", stop: "到此为止" };
const CARRY = { "know.知情": "知道的事", "panel.裂纹": "星核裂纹" };
let W; // 世界：拍、先后、分叉、历法三项
function load(demo) {
  const beats = {}; C0.beats.forEach(b => beats[b.id] = { ...clone(b), loose: b.order === null });
  const order = { main: C0.views.main.filter(i => beats[i]?.line === "main") };
  let forks = Object.values(clone(C0.lines.forks)).map(f => ({ id: f.line, name: f.name, parent: f.parent, type: f.type, cut: f.cut, trigger: f.trigger, back: f.back, who: f.who, carry: f.carry.map(c => c.path), end: f.end || "go", endAt: f.endAt }));
  if (demo === "single") forks = []; if (demo === "before") forks = forks.filter(f => f.type !== "rollback");
  forks.forEach(f => order[f.id] = C0.beats.filter(b => b.line === f.id).map(b => b.id));
  for (const b of Object.values(beats)) if (b.line !== "main" && !forks.some(f => f.id === b.line)) delete beats[b.id];
  const chapters = clone(C0.chapters).filter(c => c.line === "main" || forks.some(f => f.id === c.line));
  const now = { cal: clone(C0.calendar), dayOne: clone(C0.dayOne), fuzzy: clone(C0.fuzzy) }, prev = { ...clone(now), cal: clone(C0.calendarEdit.before) };
  W = { beats, order, forks, chapters, ...(demo === "oldcal" ? prev : now), prev: demo === "oldcal" ? null : prev, seq: 100 };
}
const calCache = new Map();
const calOf = def => { const k = JSON.stringify(def); let c = calCache.get(k); if (!c) calCache.set(k, c = new T.Calendar(clone(def))); return c; };
function viewIds(w, line) {
  if (line === "main") return w.order.main;
  const f = w.forks.find(x => x.id === line); if (!f) return w.order.main;
  const p = viewIds(w, f.parent); return [...p.slice(0, p.indexOf(f.cut) + 1), ...w.order[line]];
}
/* 一条线算一次；世界是不改旧对象的，换了就重算 */
let solved = new WeakMap();
function lineOf(w, line) {
  let m = solved.get(w); if (!m) solved.set(w, m = {});
  if (m[line]) return m[line];
  const all = viewIds(w, line).map(i => w.beats[i]), view = all.filter(b => !b.loose), cal = calOf(w.cal), r = T.solve(view, cal, w.fuzzy);
  all.filter(b => b.loose).forEach(b => r.at[b.id] = { state: "loose" });
  return m[line] = { all, view, cal, ...r, mis: T.mismatches(view, r.at) };
}
const forkLand = (w, f) => { // 倒回去落在哪一段
  const L = lineOf(w, f.parent), t = L.at[f.trigger], c = L.at[f.cut]; if (!f.back || t?.state !== "ok" || c?.state !== "ok") return null;
  const g = L.cal.gap(f.back, w.fuzzy), lo = t.lo - g[1], hi = t.hi - g[0]; return { lo, hi, bad: c.lo > hi };
};
function problems(w, line) {
  const L = lineOf(w, line), out = [];
  L.conflicts.forEach(c => out.push({ kind: "conflict", key: "c" + [...new Set(c.core.map(s => s.b))].sort().join(), c, beats: c.group }));
  L.mis.forEach(m => out.push({ kind: "mismatch", key: "m" + m.change, m, beats: [m.change, ...m.partners] }));
  L.invalid.forEach(i => out.push({ kind: "invalid", key: "i" + i.change + i.k, i, beats: [i.change] }));
  w.forks.forEach(f => { if (f.type === "rollback" && (f.id === line || line === "main") && forkLand(w, f)?.bad) out.push({ kind: "fork", key: "f" + f.id, f, beats: [f.cut, f.trigger] }); });
  return out;
}

/* ================= 界面状态 ================= */
const ui = { demo: "three", theme: "light", narrow: false, line: "main", scope: { d: 2, e: "xing", y: 621 }, sel: null, panel: null, dayN: false, people: [], view: "time", open: "24", calDraft: null, json: false, pbOpen: null };
let undo = [], redo = [], auto = false;
const L = () => lineOf(W, ui.line), B = id => W.beats[id];
const short = b => { const s = (typeof b === "string" ? B(b) : b).text, c = s.split(/[，：（]/)[0]; return c.length > 14 ? c.slice(0, 13) + "…" : c; };
const chapOf = id => W.chapters.find(c => c.id === id);
function commit(msg, change) { undo.push(W); redo = []; const w = { ...W, beats: { ...W.beats }, order: { ...W.order }, forks: W.forks.slice(), chapters: W.chapters.slice() }; change(w); W = w; toast(msg, "撤销", doUndo); }
const setWhen = (w, id, when) => { w.beats[id] = { ...w.beats[id], when }; };
function doUndo() { if (!undo.length) return; redo.push(W); W = undo.pop(); fixLine(); toast("撤销了"); render(); }
function doRedo() { if (!redo.length) return; undo.push(W); W = redo.pop(); fixLine(); toast("重做了"); render(); }
function fixLine() { if (ui.line !== "main" && !W.forks.some(f => f.id === ui.line)) ui.line = "main"; if (ui.sel && !W.beats[ui.sel]) { ui.sel = null; if (ui.panel?.type === "beat") ui.panel = null; } if (ui.panel?.id && ui.panel.type === "line" && !W.forks.some(f => f.id === ui.panel.id)) ui.panel = null; if (ui.panel?.form) ui.panel = ui.panel.type === "fork" ? null : { ...ui.panel, form: null }; clampScope(); }
let toastT; function toast(msg, act, fn) { const t = $("#toast"); t.innerHTML = `<span>${h(msg)}</span>${act ? `<button>${act}</button>` : ""}`; t.classList.add("on"); if (act) $("button", t).onclick = () => { t.classList.remove("on"); fn(); }; clearTimeout(toastT); const wait = () => { toastT = setTimeout(() => t.matches(":hover,:focus-within") ? wait() : t.classList.remove("on"), act ? 9000 : 3200); }; wait(); } // 指着它的时候不收走

/* ================= 把时间写成话 ================= */
const dayOneLo = w => { const r = w.dayOne && calOf(w.cal).dateRange({ kind: "date", ...w.dayOne }, w.fuzzy); return r && !r.bad ? r.lo : null; };
const dayNo = (t, w = W) => { const o = dayOneLo(w); return o === null || t < o ? null : Math.floor((t - o) / calOf(w.cal).day) + 1; };
const hm = (min, cal) => { const m = cal.def.minutesPerHour; return `${Math.floor(min / m)}:${String(min % m).padStart(2, "0")}`; };
function periodText(o, cal) { const a = cal.parts(o.lo), m = cal.def.minutesPerHour, p = (cal.def.periods || []).find(p => o.lo - a.di * cal.day === p.from * m && o.hi - o.lo + 1 === ((p.to <= p.from ? p.to + cal.def.hoursPerDay : p.to) - p.from) * m); return p ? p.name : null; }
function dateText(lo, hi, w = W, opt = {}) {
  const cal = calOf(w.cal), a = cal.parts(lo), b = cal.parts(hi), mn = i => cal.def.months[i].name, Y = opt.noYear ? "" : cal.yearName(a.y), md = p => `${mn(p.m)}${p.d}日`;
  const p = periodText({ lo, hi }, cal); if (lo === hi) return `${Y}${md(a)} ${hm(a.min, cal)}`;
  if (p) return `${Y}${md(a)} ${p}`;
  if (a.di === b.di) return `${Y}${md(a)}${lo % cal.day === 0 && (hi + 1) % cal.day === 0 ? "" : ` ${hm(a.min, cal)} 到 ${hm(b.min, cal)}`}`;
  const ys = lo === cal.yearStart(a.y) * cal.day, ye = hi === cal.yearStart(b.y + 1) * cal.day - 1;
  if (ys && ye) return a.y === b.y ? cal.yearName(a.y) : `${cal.yearName(a.y)} 到 ${cal.yearName(b.y)}`;
  const ms = a.d === 1 && a.min === 0, me = b.d === cal.monthDays(b.y)[b.m] && (hi + 1) % cal.day === 0;
  if (ms && me) return a.y === b.y && a.m === b.m ? `${Y}${mn(a.m)}` : `${Y}${mn(a.m)} 到 ${a.y === b.y ? "" : cal.yearName(b.y)}${mn(b.m)}`;
  return a.y === b.y ? a.m === b.m ? `${Y}${mn(a.m)}${a.d}日到${b.d}日` : `${Y}${md(a)} 到 ${md(b)}` : `${cal.yearName(a.y)}${md(a)} 到 ${cal.yearName(b.y)}${md(b)}`;
}
const dayNText = (lo, hi, w = W) => { const a = dayNo(lo, w), b = dayNo(hi, w); return a === null || b === null ? null : a === b ? `第 ${a} 天` : `第 ${a} 到 ${b} 天`; };
function gapText(g, w = W) {
  const U = { minute: "分钟", hour: "小时", day: "天", month: "个月", year: "年" }, r = x => x.max === undefined || x.max === null ? `至少 ${x.min} ${U[x.unit]}` : x.min === x.max ? `${x.min} ${U[x.unit]}` : `${x.min} 到 ${x.max} ${U[x.unit]}`;
  if (g.word) { const f = w.fuzzy.words[g.word]; return f ? `${g.word}（${r(f)}）` : `${g.word}（词表里没有）`; } return r(g);
}
function say(s, w = W) {
  const nm = id => `「${short(w.beats[id] || B(id))}」`;
  if (s.kind === "date") { const cal = calOf(w.cal), e = w.cal.eras.find(x => x.id === s.era), m = w.cal.months.find(x => x.id === s.month) || C0.calendar.months.find(x => x.id === s.month), p = w.cal.periods.find(x => x.id === s.period); return `${s.approx ? "约 " : ""}${e ? e.name : s.era ? C0.calendar.eras.find(x => x.id === s.era)?.name || "" : ""}${s.year}年${m ? m.name : ""}${s.day ? s.day + "日" : ""}${p ? " " + p.name : ""}`; }
  if (s.kind === "after") return s.gap.max === 0 ? `和${nm(s.of)}同时` : `${nm(s.of)}之后 ${gapText(s.gap, w)}`;
  if (s.kind === "before") return `${nm(s.of)}之前 ${gapText(s.gap, w)}`;
  if (s.kind === "lasts") return `持续 ${gapText(s.lasts, w)}`;
  if (s.kind === "age") return `${person(s.who)} ${s.years.min === s.years.max ? s.years.min : s.years.min + " 到 " + s.years.max} 岁`;
  if (s.kind === "birth") return `${person(s.who)}出生`;
  return "只有原话";
}
const Q = s => `<div class="${s.quote ? "q" : ""}">${h(s.quote || say(s))}</div>`; // 楷体只给原话
const basisText = b => b?.kind === "telling" ? "正文" : b?.kind === "inferred" ? `推断：${b.note}` : "作者";
function whenText(id, w = W, line = ui.line) { // 一拍的时间，一句话
  const o = lineOf(w, line).at[id]; if (!o) return "";
  if (o.state === "conflict") return "时间打架，算不出是哪天"; if (o.state === "loose") return "没排先后";
  if (o.state === "unconstrained") return w.beats[id].when.some(s => s.kind === "quote") ? "只有原话" : "没有时间";
  if (!o.anchored) return "不知道是哪一天";
  const n = dayNText(o.lo, o.hi, w), d = dateText(o.lo, o.hi, w); return n ? `${d}，${n}` : d;
}
const diffDays = (a, b, cal) => { const x = Math.round(a / cal.day), y = Math.round(b / cal.day); return x === y ? `${x} 天` : `${x} 到 ${y} 天`; };
const BAD = { "era-missing": () => "历法里没有这个纪", "month-missing": () => "历法里没有这个月", "period-missing": () => "历法里没有这个时段", "word-missing": () => "词表里没有这个词", "day-out-of-range": (i, w) => `${w.cal.months[i.month].name}在这一年只有 ${i.max} 天` };
const badText = (i, w = W) => BAD[i.bad](i, w);

/* ================= 页（刻度） ================= */
const LV = ["纪", "年", "月", "日", "时段"];
const minD = () => W.cal.eras.length ? 0 : 1;
function range(s) { const c = calOf(W.cal), D = c.day;
  if (s.d === 0) return [0, Infinity];
  if (s.d === 1) { const es = [...W.cal.eras].sort((a, b) => a.start - b.start), i = es.findIndex(e => e.id === s.e); if (i < 0) return [0, Infinity]; return [c.yearStart(es[i].start) * D, es[i + 1] ? c.yearStart(es[i + 1].start) * D - 1 : Infinity]; }
  if (s.d === 2) return [c.yearStart(s.y) * D, c.yearStart(s.y + 1) * D - 1];
  if (s.d === 3) { const a = c.dayIndex(s.y, s.m, 1); return [a * D, (a + c.monthDays(s.y)[s.m]) * D - 1]; }
  const a = c.dayIndex(s.y, s.m, s.day); return [a * D, (a + 1) * D - 1]; }
const scopeAt = (t, d) => { const c = calOf(W.cal), p = c.parts(t); return { d, e: c.era(p.y)?.id, y: p.y, m: p.m, day: p.d }; };
const skey = s => [s.d, s.d > 0 ? s.e : "", s.d > 1 ? s.y : "", s.d > 2 ? s.m : "", s.d > 3 ? s.day : ""].join(".");
function clampScope() { const c = W.cal, s = ui.scope; if (s.d >= 1 && c.eras.length && !c.eras.some(e => e.id === s.e)) ui.scope = { d: 0 }; else if (s.d >= 3 && s.m >= c.months.length) ui.scope = { ...s, d: 2 }; else if (s.d === 4 && s.day > calOf(c).monthDays(s.y)[s.m]) ui.scope = { ...s, d: 3 }; if (s.d < minD()) ui.scope = { ...s, d: minD() }; if (dayOneLo(W) === null) ui.dayN = false; }
function build(scope) { // 这一屏有哪几页，哪几拍竖写、哪几拍横铺
  const c = calOf(W.cal), D = c.day, V = L(), [lo, hi] = range(scope), M = W.cal.minutesPerHour;
  const pts = V.view.map(b => ({ b, o: V.at[b.id] })).filter(x => x.o.state === "ok" && x.o.anchored), here = pts.filter(x => x.o.hi >= lo && x.o.lo <= hi), dur = pts.filter(x => x.o.end && x.o.end.hi >= lo && x.o.lo <= hi);
  let cells = [];
  const run = (arr, touched, foldName, minRun = 1) => { let i = 0; while (i < arr.length) { if (touched(arr[i])) { cells.push(arr[i++]); continue; } let j = i; while (j < arr.length && !touched(arr[j])) j++; if (j - i < minRun) cells.push(...arr.slice(i, j)); else cells.push({ fold: true, key: "f" + arr[i].key, lo: arr[i].lo, hi: arr[j - 1].hi, name: foldName(arr[i], arr[j - 1], j - i) }); i = j; } };
  const hit = x => here.some(p => (p.o.lo >= x.lo && p.o.lo <= x.hi) || (p.o.hi >= x.lo && p.o.hi <= x.hi)) || dur.some(p => [p.o.end.lo, p.o.end.hi].some(t => t >= x.lo && t <= x.hi));
  if (scope.d === 0) cells = [...W.cal.eras].sort((a, b) => a.start - b.start).map(e => { const s = { d: 1, e: e.id }, r = range(s); return { key: "e" + e.id, name: e.name, lo: r[0], hi: r[1], to: s, cover: true }; });
  else if (scope.d === 1) {
    const ys = new Set(); [...here.flatMap(p => [p.o.lo, p.o.hi]), ...dur.flatMap(p => [p.o.end.lo, p.o.end.hi])].forEach(t => { if (t >= lo && t <= hi && t < Infinity) ys.add(c.parts(t).y); });
    const list = [...ys].sort((a, b) => a - b), start = c.parts(lo).y; let prev = start - 1;
    const yc = y => ({ key: "y" + y, name: c.yearShort(y), sub: c.isLeap(y) ? "闰年" : "", lo: c.yearStart(y) * D, hi: c.yearStart(y + 1) * D - 1, to: { d: 2, e: scope.e, y } });
    for (const y of list) { if (y - prev > 1) { const a = prev + 1, b = y - 1; cells.push({ fold: true, key: "fy" + a, lo: c.yearStart(a) * D, hi: c.yearStart(b + 1) * D - 1, name: a === b ? c.yearShort(a) : `${c.yearShort(a).slice(0, -1)} 到 ${c.yearShort(b)}` }); } cells.push(yc(y)); prev = y; }
  } else if (scope.d === 2) {
    const md = c.monthDays(scope.y); let s = c.yearStart(scope.y);
    const arr = W.cal.months.map((m, i) => { const x = { key: `m${scope.y}.${i}`, name: m.name, lo: s * D, hi: (s + md[i]) * D - 1, to: { d: 3, e: scope.e, y: scope.y, m: i } }; s += md[i]; const a = dayNo(x.lo), b = dayNo(x.hi); x.sub = ui.dayN && b ? `第 ${a || 1} 到 ${b} 天` : `${md[i]} 天`; return x; });
    run(arr, hit, (a, b) => a === b ? a.name : `${a.name}到${b.name}`);
  } else if (scope.d === 3) {
    const n = c.monthDays(scope.y)[scope.m], s = c.dayIndex(scope.y, scope.m, 1);
    const arr = Array.from({ length: n }, (_, i) => { const x = { key: `d${s + i}`, day: i + 1, lo: (s + i) * D, hi: (s + i + 1) * D - 1, to: { d: 4, e: scope.e, y: scope.y, m: scope.m, day: i + 1 } }, k = dayNo(x.lo); x.name = ui.dayN && k ? `第 ${k} 天` : `${i + 1} 日`; x.sub = ui.dayN ? `${i + 1} 日` : k ? `第 ${k} 天` : ""; const f = W.forks.find(f => f.type === "rollback" && dayOfFork(f) === s + i); if (f) x.sub = "过了两遍"; return x; });
    run(arr, hit, (a, b) => a.day === b.day ? `${a.day} 日` : `${a.day} 到 ${b.day} 日`);
  } else cells = periodCells(lo).map(p => ({ ...p, sub: p.clock }));
  const at = t => cells.findIndex(x => t >= x.lo && t <= x.hi), beats = [], bands = [];
  for (const x of here) { const a = at(x.o.lo), b = at(x.o.hi); if (a >= 0 && a === b && !cells[a].fold) beats.push({ ...x, c: a }); else bands.push({ ...x, a, z: b, ol: x.o.lo < lo, or: x.o.hi > hi }); }
  for (const x of dur) bands.push({ ...x, dur: true, s: at(x.o.hi), a: at(x.o.lo), m: at(x.o.end.lo), z: at(x.o.end.hi), ol: x.o.lo < lo, or: x.o.end.hi > hi, sureIn: x.o.end.lo >= lo });
  cells.forEach((x, i) => { x.n = beats.filter(p => p.c === i).length; x.maybe = bands.filter(p => !p.dur && x.lo <= p.o.hi && x.hi >= p.o.lo).length; });
  return { cells, beats, bands, lo, hi };
}
function periodCells(lo) { // 大时段排成一天；整个落在别的时段里的（深夜在夜里之内）不单独占一页
  const c = W.cal, H = c.hoursPerDay, M = c.minutesPerHour, ps = (c.periods || []).map(p => ({ ...p, end: p.to <= p.from ? p.to + H : p.to })), big = ps.filter(p => !ps.some(q => q !== p && q.from <= p.from && q.end >= p.end && (q.end - q.from > p.end - p.from))).sort((a, b) => a.from - b.from), out = [];
  let at = 0; for (const p of big) { if (p.from > at) out.push({ key: "p0" + at, name: big.some(q => q.end > H) && at === 0 ? big.find(q => q.end > H).name : `${at} 时`, clock: `${at}–${p.from} 时`, lo: lo + at * M, hi: lo + p.from * M - 1, early: true }); if (p.end > at) out.push({ key: "p" + p.id, name: p.name, clock: `${p.from}–${p.to} 时`, lo: lo + Math.max(at, p.from) * M, hi: lo + p.end * M - 1 }); at = Math.max(at, p.end); }
  if (at < H) out.push({ key: "pz", name: `${at} 时起`, clock: "", lo: lo + at * M, hi: lo + H * M - 1 });
  return out;
}
const dayOfFork = f => { const o = lineOf(W, f.parent).at[f.cut]; return o?.state === "ok" && o.anchored ? Math.floor(o.lo / calOf(W.cal).day) : null; };
/* 这一天有没有过了两遍：正在看的那条优先，其次是正在建的，再次是最近的一条 */
function foldHere(s = ui.scope) {
  if (s.d !== 4) return null; const di = calOf(W.cal).dayIndex(s.y, s.m, s.day), d = ui.panel?.type === "fork" && !ui.panel.edit && ui.panel.form.type === "rollback" ? { ...ui.panel.form, id: "draft", draft: true } : null;
  if (d && d.cut && d.trigger && dayOfFork(d) === di) return d;
  const fs = W.forks.filter(f => f.type === "rollback" && dayOfFork(f) === di); return fs.find(f => f.id === ui.line) || fs.at(-1) || null;
}
const wiped = (f, w = W) => { const v = viewIds(w, f.parent); return v.slice(v.indexOf(f.cut) + 1, v.indexOf(f.trigger) + 1); };
function stamp(o, d) { const c = calOf(W.cal), a = c.parts(o.lo), b = c.parts(o.hi), n1 = dayNo(o.lo), n2 = dayNo(o.hi);
  if (d <= 1) return ui.dayN && n1 ? (n1 === n2 ? `第${n1}天` : `${n1}–${n2}天`) : a.di === b.di || o.hi - o.lo < c.day ? `${W.cal.months[a.m].name}${a.d}日` : a.m === b.m && a.y === b.y ? W.cal.months[a.m].name : a.y === b.y ? `${W.cal.months[a.m].name}–${W.cal.months[b.m].name}` : "";
  if (d === 2) return ui.dayN && n1 ? (n1 === n2 ? `第${n1}天` : `${n1}–${n2}天`) : a.di === b.di ? `${a.d}日` : `${a.d}–${b.d}日`;
  if (d === 3) return periodText(o, c) || (o.hi - o.lo + 1 >= c.day ? "" : `${hm(a.min, c)}–${hm(b.min, c)}`)
  return periodText(o, c) || `${hm(a.min, c)}–${hm(b.min, c)}`; }
const approx = b => b.when.some(s => s.approx) ? "约" : b.when.some(s => s.uncertain) ? "没把握" : "";
const foot = b => b.chapter ? `${b.chapter}章${b.written ? "" : " 未写"}` : b.written ? "没讲" : "未写";
const fromParent = b => ui.line !== "main" && b.line !== ui.line;
const cls = b => `${ui.sel === b.id ? " sel" : ""}${b.written ? "" : " plan"}${fromParent(b) ? " up" : ""}`;

/* ================= 画经折 ================= */
const EMPTY = () => `<div style="padding:40px;text-align:center" class="muted">这里没有事</div>`;
function drawStrip(w, H) {
  const s = ui.scope, G = build(s), d = s.d; let html = "", x = 0;
  if (d === 0) return drawCovers(G, w, H);
  const TOP = 56, ages = ui.people.length * 25, ties = sameTies(G);
  // 横铺的排成几行
  const rows = [];
  const showAges = d < 4 || true;
  // 先估页宽：每列的宽跟着行数走，行数又跟着正文区的高
  let bandRows = Math.min(3, G.bands.length ? 1 : 0), layout;
  for (let pass = 0; pass < 3; pass++) {
    const bodyTop = TOP + (bandRows ? bandRows * 31 + 6 : 0) + (ties.length ? 12 : 0), bodyH = Math.max(210, H - bodyTop - (showAges ? ages : 0) - 14);
    const txH = bodyH - 40 - 10, colW = b => Math.max(52, Math.ceil(b.text.length * 16.6 / txH) * 24 + 14);
    x = ui.people.length ? 58 : 20;
    G.cells.forEach((c, i) => {
      c.items = G.beats.filter(p => p.c === i); c.sum = d === 1 && c.items.length > 8;
      c.w = c.fold ? 32 : c.sum ? 178 : Math.max(c.name.length * 17 + 30, c.sub ? c.sub.length * 9 + 26 : 0, 72, 16 + c.items.reduce((a, p) => a + (p.w = colW(p.b)) + 4, 0));
      const slitF = d === 2 || d === 3 ? W.forks.filter(f => f.type === "rollback" && f.id === ui.line && c.lo <= (L().at[f.cut].lo ?? -1) && c.hi >= L().at[f.cut].lo) : [];
      c.slit = slitF[0]; if (c.slit) c.w += 38;
    });
    const total = G.cells.reduce((a, c) => a + c.w, 0), leaves = G.cells.filter(c => !c.fold), extra = Math.min(150, Math.max(0, (w - total - x - 20) / Math.max(1, leaves.length)));
    leaves.forEach(c => c.w += extra);
    const start = Math.max(x, x + (w - x - 20 - G.cells.reduce((a, c) => a + c.w, 0)) / 2); let X = start;
    G.cells.forEach(c => { c.x = X; X += c.w; }); layout = { start, end: X, bodyTop, bodyH };
    rows.length = 0;
    const px = (i, right, fb) => i < 0 ? fb : right ? G.cells[i].x + G.cells[i].w : G.cells[i].x;
    G.bands.sort((a, b) => a.dur - b.dur || a.o.lo - b.o.lo).forEach(p => {
      p.x0 = px(p.a, false, start); p.x1 = px(p.z, true, X); if (p.ol) p.x0 = start; if (p.or) p.x1 = X;
      if (!p.dur) { p.x0 += 4; p.x1 -= 4; }
      const lab = p.b2 = bandText(p), need = Math.max(p.x1, p.x0 + lab.n * 13.6 + 34); p.lx = p.x0; if (need > X && p.x1 - p.x0 < lab.n * 13.6) p.lx = Math.max(start, X - lab.n * 13.6 - 34);
      let r = rows.findIndex(e => e.every(([a, b]) => p.lx > b + 8 || need < a - 8)); if (r < 0) { r = rows.length; rows.push([]); } rows[r].push([p.lx, need]); p.r = r;
    });
    if (rows.length === bandRows) break; bandRows = rows.length;
  }
  const { start, end, bodyTop, bodyH } = layout, even = i => i % 2 ? " even" : "";
  html += `<div class="papers">${G.cells.map((c, i) => `<div class="paper${c.fold ? " folded" : even(i)}" data-fk2="${c.key}" style="left:${c.x}px;width:${c.w + .6}px"></div>`).join("")}</div>`;
  for (const c of G.cells) {
    if (c.fold) { html += `<div class="foldtx" data-k="${c.key}" style="left:${c.x}px;width:32px;height:${H - 44}px"><span style="background:var(--bg-panel);padding:8px 0;border-radius:3px">${h(c.name)}</span></div>`; continue; }
    html += c.to ? `<button class="leafhd" data-k="${c.key}" data-act="zoom" data-to='${JSON.stringify(c.to)}' aria-label="放大到${h(c.name)}" data-w="${c.w}" style="left:${c.x + 6}px"><b>${h(c.name)}</b><span>${h(c.sub || "")}</span></button>` : `<div class="leafhd" data-k="${c.key}" style="left:${c.x + 6}px"><b>${h(c.name)}</b><span>${h(c.sub || "")}</span></div>`;
    if (c.sum) { html += `<div class="sum" data-k="s${c.key}" style="left:${c.x + 10}px;top:${bodyTop + 6}px"><span class="muted" style="padding:0 8px 4px">${c.n} 件${c.maybe ? `，可能还有 ${c.maybe} 件` : ""}</span>${summary(c.to)}</div>`; continue; }
    const used = c.items.reduce((a, p) => a + p.w, 0) + (c.slit ? 38 : 0), gap = Math.max(4, Math.min(34, (c.w - 16 - used) / (c.items.length + 1))); let bx = c.x + (c.w - used - gap * (c.items.length - 1)) / 2;
    for (const p of c.items) {
      p.x = bx; bx += p.w + gap; const b = p.b;
      html += `<button class="beat${cls(b)}" data-k="b${b.id}" data-act="beat" data-id="${b.id}" data-fk="b${b.id}" aria-pressed="${ui.sel === b.id}" aria-label="${h(b.text)}，${h(whenText(b.id))}，${foot(b)}" style="left:${p.x}px;top:${bodyTop}px;width:${p.w}px;height:${bodyH}px"><span class="st">${h(approx(b) + stamp(p.o, d))}</span><span class="tx">${twoCols(b.text, bodyH - 50)}</span><span class="ft">${foot(b)}</span></button>`;
      if (c.slit && b.id === c.slit.cut) { const f = c.slit, n = wiped(f).length; html += `<button class="slit" data-k="slit" data-act="day" data-line="${f.id}" style="left:${bx - gap + 3}px;top:${bodyTop + 4}px;height:${Math.min(230, bodyH - 10)}px">倒回这里，抹掉 ${n} 拍</button>`; bx += 38; }
    }
  }
  for (const t of ties) { const a = G.beats.find(p => p.b.id === t[0]), b = G.beats.find(p => p.b.id === t[1]); if (a?.x && b?.x) html += `<div class="tie" data-k="t${t}" style="left:${a.x + a.w / 2}px;width:${b.x + b.w / 2 - a.x - a.w / 2}px;top:${bodyTop - 9}px"><span>同时</span></div>`; }
  for (const p of G.bands) {
    const y = TOP + 2 + p.r * 31, l = p.b2, W1 = p.x1 - p.x0; let bars;
    if (p.dur) { const sx1 = p.sureIn && p.m >= 0 ? G.cells[p.m].x + (G.cells[p.m].fold ? 16 : 0) : p.o.end.lo < range(s)[0] ? p.x0 : p.x1; bars = `${sx1 > p.x0 ? `<i class="bar sure${p.ol ? " ol" : ""}" style="right:auto;width:${sx1 - p.x0}px"></i>` : ""}<i class="bar${p.ol || sx1 > p.x0 ? " ol" : ""}${p.or ? " or" : ""}" style="left:${sx1 - p.x0}px"></i>`; }
    else bars = `<i class="bar${p.ol ? " ol" : ""}${p.or ? " or" : ""}"></i>`;
    html += `<button class="band${cls(p.b)}" data-k="${p.dur ? "u" : "b"}${p.b.id}" data-act="beat" data-id="${p.b.id}" data-fk="${p.dur ? "u" : "b"}${p.b.id}" aria-label="${h(p.b.text)}，${h(l.t)}" style="left:${p.x0}px;top:${y}px;width:${W1}px">${bars}<span class="lb" style="margin-left:${p.lx - p.x0 + 7}px">${h(l.name)}<em>${h(l.t)}</em></span></button>`;
  }
  const strip = `<div class="strip" style="width:${Math.max(w, end + 20)}px;height:${H}px">${html}${showAges ? drawAges(G, H - 10 - ages, end, start) : ""}</div>`;
  return strip;
}
/* 竖排要折成两列时，断在离正中最近的标点后面 */
function twoCols(t, H) { const n = Math.floor(H / 16.6); if (t.length <= n || t.length > n * 2) return h(t); const cut = [...t].map((c, i) => /[，：。]/.test(c) ? i + 1 : 0).filter(i => i && i <= n && t.length - i <= n).sort((a, b) => Math.abs(a - t.length / 2) - Math.abs(b - t.length / 2))[0]; const word = cut || [...new Intl.Segmenter("zh", { granularity: "word" }).segment(t)].map(x => x.index).filter(i => i && i <= n && t.length - i <= n && !/[，：。、”』」]/.test(t[i]) && !/[“『「一二三四五六七八九十]/.test(t[i - 1]) && !PEOPLE.some(p => { const k = t.indexOf(p.name); return k >= 0 && i > k && i < k + p.name.length; })).sort((a, b) => Math.abs(a - t.length / 2) - Math.abs(b - t.length / 2))[0]; return word ? h(t.slice(0, word)) + "<br>" + h(t.slice(word)) : h(t); }
function bandText(p) { // 横铺的那一句：短名加范围
  const s = ui.scope, V = L(), cal = V.cal, name = p.b.text.length > 20 ? short(p.b) : p.b.text; let t;
  if (p.dur) t = `${gapText(p.b.when.find(x => x.kind === "lasts").lasts).replace(" 到 ", " 到 ")}，最晚到${dateText(p.o.end.hi, p.o.end.hi, W, { noYear: s.d >= 2 }).split(" ")[0]}`;
  else { const f = p.b.when.find(x => x.gap?.word), one = p.o.hi - p.o.lo < cal.day, nn = ui.dayN && dayNText(p.o.lo, p.o.hi); t = nn || (one && s.d >= 3 ? (periodText(p.o, cal) || `${hm(cal.parts(p.o.lo).min, cal)} 到 ${hm(cal.parts(p.o.hi).min, cal)}`) : dateText(p.o.lo, p.o.hi, W, { noYear: s.d >= 2 })); t = (one ? "" : "在 ") + t + (one ? "" : " 之间"); if (f) t = `${f.gap.word}，` + t; }
  return { name, t, n: name.length * 1.05 + t.length * .72 };
}
function sameTies(G) { return G.beats.flatMap(p => p.b.when.filter(s => s.kind === "after" && s.gap.max === 0 && G.beats.some(q => q.b.id === s.of && q.c === p.c)).map(s => [s.of, p.b.id])); }
function summary(scope) { const g = build(scope); return g.cells.filter(c => !c.fold && (c.n || c.maybe)).map(c => `<button data-act="zoom" data-to='${JSON.stringify(c.to || scope)}'><b>${h(c.name)}</b><span>${c.n ? c.n + " 件" : ""}</span>${c.maybe ? `<small>可能 ${c.maybe} 件</small>` : ""}</button>`).join(""); }
function drawCovers(G, w, H) {
  const n = G.cells.length, cw = Math.min(330, (w - 60) / n - 26); let x = (w - n * cw - (n - 1) * 34) / 2, html = "";
  for (const c of G.cells) {
    const g = build(c.to), cal = calOf(W.cal), a = cal.parts(c.lo).y, last = c.hi === Infinity ? null : cal.parts(c.hi).y, ys = g.cells.filter(k => !k.fold && (k.n || k.maybe)), tot = g.beats.length, may = new Set(g.bands.filter(b => !b.dur && b.ol !== b.or).map(b => b.b.id)).size, sure = tot + g.bands.filter(b => !b.dur && !b.ol && !b.or).length;
    html += `<button class="cover" data-k="${c.key}" data-act="zoom" data-to='${JSON.stringify(c.to)}' data-fk="${c.key}" aria-label="放大到${h(c.name)}" style="left:${x}px;width:${cw}px;height:${Math.min(H - 14, 440)}px;bottom:auto"><span class="ti">${h(c.name)}</span><span class="in"><p>${last ? `${last - a + 1} 年` : "从 1 年起，还在走"}<br>${sure ? `${sure} 件事` : "没有事"}${may ? `，可能还有 ${may} 件` : ""}</p>${ys.slice(0, 9).map(k => `<div><b>${h(k.name)}</b><span>${k.n ? `${k.n} 件` : ""}${k.maybe ? `${k.n ? "，" : ""}可能 ${k.maybe} 件` : ""}</span></div>`).join("")}${ys.length > 9 ? `<div>还有 ${ys.length - 9} 年</div>` : ""}</span></button>`; x += cw + 34;
  }
  return `<div class="strip" style="width:${w}px;height:${H}px">${html}</div>`;
}
function drawAges(G, y, end, start) {
  if (!ui.people.length) return ""; const V = L(), cols = G.beats.filter(p => p.x !== undefined).sort((a, b) => a.x - b.x); let out = `<div class="agename">${ui.people.map((id, r) => `<span style="top:${y + r * 25}px">${person(id)}</span>`).join("")}</div>`;
  ui.people.forEach((id, r) => {
    out += `<div class="ageband" style="left:${start}px;width:${end - start}px;top:${y + r * 25}px"></div>`; const runs = [];
    for (const p of cols) { const a = T.ageAt(id, p.b, V.view, V.at, V.cal), t = a.text + (a.disagree ? "，说法不一致" : a.reason === "birth-ambiguous" ? "，有两条出生" : a.reason === "no-birth" ? "，没写出生" : ""); const last = runs.at(-1); if (last && last.t === t) last.x1 = p.x + p.w; else runs.push({ t, a, x0: p.x, x1: p.x + p.w }); }
    runs.forEach((u, i) => { const n = runs[i + 1], right = n ? n.x0 - 3 : end - 4, issue = u.a.disagree || u.a.reason, tag = issue ? "button" : "div", narrow = right - u.x0 < u.t.length * 11; out += `<${tag} class="agecell" ${issue ? `data-act="age" data-id="${id}" data-fk="a${id}${i}"` : ""} aria-label="${person(id)} ${h(u.t)}" title="${h(u.t)}" style="left:${u.x0}px;width:${right - u.x0}px;top:${y + r * 25}px"><span>${h(narrow ? u.a.kind === "years" ? u.t.replace(/ 岁.*/, "").replace(" 到 ", "–") + (right - u.x0 > 46 && !u.a.disagree ? " 岁" : "") : u.a.kind === "unknown" ? "?" : u.t : u.t)}</span></${tag}>`; });
  });
  return out;
}

/* ---------- 过了两遍的那一天 ---------- */
function drawDay(w, H, f) {
  const cal = calOf(W.cal), s = ui.scope, [lo, hi] = range(s), P = lineOf(W, f.parent), lost = wiped(f), cells = periodCells(lo), G = 38;
  const inDay = (V, ids) => ids.filter(i => { const o = V.at[i]; return o?.state === "ok" && o.anchored && o.hi >= lo && o.lo <= cells.at(-1).hi; }).map(i => ({ b: W.beats[i], o: V.at[i] }));
  const one = inDay(P, viewIds(W, f.parent)), two = f.draft ? [] : inDay(lineOf(W, f.id), W.order[f.id]), at = t => cells.findIndex(c => t >= c.lo && t <= c.hi);
  [one, two].forEach(a => a.forEach(p => { p.a = at(p.o.lo); p.z = at(p.o.hi); if (p.a < 0) p.a = 0; if (p.z < 0) p.z = cells.length - 1; }));
  const busy = i => [...one, ...two].some(p => p.a <= i && p.z >= i), use = cells.filter((c, i) => busy(i) || !c.early); use.forEach(c => { const i = cells.indexOf(c); c.big = busy(i); c.k = [...one, ...two].some(p => p.a === i && p.z === i) ? 1 : .8; });
  const free = w - 40 - G - use.filter(c => !c.big).length * 46, bw = Math.max(124, free / Math.max(1, use.filter(c => c.big).reduce((a, c) => a + c.k, 0))); let x = G; use.forEach(c => { c.x = x; c.w = c.big ? bw * c.k : 46; x += c.w; });
  const tw = x, ox = Math.max(16, (w - tw) / 2), X = i => { const c = cells[i]; return c.x ?? G; }, R = i => { const c = cells[i]; return (c.x ?? G) + (c.w ?? 0); };
  const sheet = (list, top, sh, pass) => { // 一遍：格里的事排在上半，跨格的横铺在下面
    let o = ""; const pts = list.filter(p => p.a === p.z), bands = list.filter(p => p.a !== p.z);
    use.forEach((c, i) => { if (i) o += `<div class="vl" style="left:${c.x}px"></div>`; });
    const lostX = pass === 1 && !f.draft && ui.line === f.id ? lost.map(i => list.find(p => p.b.id === i)).filter(Boolean) : [], gone = p => lostX.includes(p);
    if (lostX.length) { const a = Math.min(...lostX.map(p => X(p.a))); o = `<div class="lost" style="left:${a}px;right:0"></div><div class="lostt" style="left:${a + 10}px">抹掉了 ${lost.length} 拍，只有${person(f.who)}记得</div>` + o; }
    use.forEach(c => { const k = cells.indexOf(c), items = pts.filter(p => p.a === k); items.forEach((p, j) => o += `<button class="dc${ui.sel === p.b.id ? " sel" : ""}${gone(p) ? " gone" : pass !== passNow(f) ? " dim" : ""}" data-act="beat" data-id="${p.b.id}" data-fk="b${p.b.id}" style="left:${c.x + 6 + j * ((c.w - 12) / items.length)}px;width:${(c.w - 12) / items.length}px;top:25px">${dayCard(p, pass === 1 ? f.parent : f.id)}</button>`); });
    const bh = bands.map(p => p.b.text.length * 14.1 + 22 > R(p.z) - X(p.a) - 12 ? 66 : 48), h0 = sh - 8 - bh.reduce((a, b) => a + b, 0); bands.forEach((p, j) => o += `<button class="dband${ui.sel === p.b.id ? " sel" : ""}${gone(p) ? " gone" : ""}" data-act="beat" data-id="${p.b.id}" data-fk="b${p.b.id}" style="left:${X(p.a) + 6}px;width:${R(p.z) - X(p.a) - 12}px;top:${h0 + bh.slice(0, j).reduce((a, b) => a + b, 0)}px;height:${bh[j] - 4}px"><i class="bar"></i><b>${h(p.b.text)}</b><small>${hm(cal.parts(p.o.lo).min, cal)} 到 ${hm(cal.parts(p.o.hi).min, cal)}</small></button>`);
    return `<div class="sheet${pass === 2 && f.draft ? " draft" : ""}" data-sheet="${pass}" style="left:${ox}px;top:${top}px;width:${tw}px;height:${sh}px"><div class="pt">第${"一二三四五"[pass - 1]}遍</div>${o}${pass === 2 && f.draft ? `<div class="lostt" style="left:${G + 12}px;top:14px">这条线从这里接着写</div>` : ""}</div>`; };
  const NM = 32, RB = 54, AG = ui.people.length ? 30 : 0, sh = Math.max(158, Math.min(208, (H - NM - RB - 16 - AG) / 2)), t1 = NM, tb = t1 + sh, t2 = tb + RB;
  let names = ""; use.forEach(c => names += `<div class="pname${c.big ? "" : " em"}" style="left:${ox + c.x + (c.big ? 12 : 10)}px;top:${c.big ? 4 : -2}px">${h(c.name)}${c.big && c.w > 96 ? `<small>${c.clock}</small>` : ""}</div>`);
  const trg = one.find(p => p.b.id === f.trigger), cut = one.find(p => p.b.id === f.cut), xr = ox + (trg ? R(trg.z) : tw), xl = ox + (cut ? X(cut.a) : G) + 0, bwid = xr - xl, ang = Math.atan2(-(RB - 24), bwid) * 180 / Math.PI;
  const other = W.forks.filter(q => q.type === "rollback" && q.id !== f.id && dayOfFork(q) === dayOfFork(f) && !f.draft);
  const carry = (f.carry || []).map(k => CARRY[k]).join("、");
  return `<div class="day" style="width:${Math.max(w, tw + 32)}px;height:${t2 + sh + 14 + AG}px">${names}${dayAges(f, one, two, ox, t2 + sh + 9)}
    ${sheet(one, t1, sh, 1)}
    <button class="back" data-ribbon data-act="line" data-id="${f.id}" ${f.draft ? "disabled" : ""} aria-label="倒回 ${h(f.back ? gapText(f.back) : "")}" style="left:${xl}px;top:${tb - 14}px;width:${bwid}px;height:${RB + 28}px">
      <svg viewBox="0 0 ${bwid} ${RB + 28}" preserveAspectRatio="none"><defs><linearGradient id="rg"><stop offset="0" stop-color="#000" stop-opacity=".34"/><stop offset=".06" stop-color="#000" stop-opacity="0"/><stop offset=".94" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity=".34"/></linearGradient></defs>
      <path class="pp" d="M0 ${RB - 26}L${bwid} 0V${54}L0 ${RB + 28}z"/><path fill="url(#rg)" d="M0 ${RB - 26}L${bwid} 0V${54}L0 ${RB + 28}z"/></svg>
      <span class="t" style="left:0;right:0;justify-content:center;top:${(RB + 28) / 2 - 13}px;rotate:${ang}deg"><b>${ic("left")}倒回 ${h(f.back ? gapText(f.back) : "多久还没写")}</b>${carry && f.who ? `<span>${person(f.who)}带回去：${carry}</span>` : ""}</span></button>
    ${sheet(two, t2, sh, 2)}
    <div class="also" style="right:${Math.max(w, tw + 32) - ox - tw + 10}px;top:${t2 + sh - 34}px">${f.draft ? "" : ui.line === f.id ? "" : `<button class="btn xs line" style="background:var(--bg-panel)" data-act="line" data-id="${f.id}">换到「${h(f.name)}」</button>`}${other.map(q => `<button class="btn xs line" style="background:var(--bg-panel)" data-act="line" data-id="${q.id}">看「${h(q.name)}」</button>`).join("")}</div></div>`;
}
/* 一天之内岁数不变，两遍合写一行 */
function dayAges(f, one, two, ox, y) {
  if (!ui.people.length || !one.length) return ""; const line = ui.line === f.id && two.length ? f.id : f.parent, V = lineOf(W, line), b = (line === f.id ? two : one)[0].b;
  return `<div class="dayages" style="left:${ox}px;top:${y}px">${ui.people.map(id => { const a = T.ageAt(id, b, V.view, V.at, V.cal), issue = a.disagree || a.reason; return `<span><b>${person(id)}</b>${issue ? `<button data-act="age" data-id="${id}" data-fk="da${id}">${h(a.text)}</button>` : h(a.text)}</span>`; }).join("")}</div>`;
}
const passNow = f => ui.line === f.id ? 2 : 1;
const agesLine = (b, line) => ui.people.length ? "　" + ui.people.map(id => { const V = lineOf(W, line); return `${person(id)} ${T.ageAt(id, b, V.view, V.at, V.cal).text}`; }).join("，") : "";
const dayCard = (p, line) => `<b>${h(p.b.text)}</b><small>${foot(p.b)}</small>`;

/* ---------- 还没有日子的 ---------- */
function looseGroups() {
  const V = L(), out = [], id = b => b.id, g = (t, a, warn) => a.length && out.push({ t, a, warn });
  const conf = V.view.filter(b => V.at[b.id].state === "conflict"), un = V.view.filter(b => V.at[b.id].state === "unconstrained"), bad = un.filter(b => V.invalid.some(i => i.change === b.id));
  g("时间打架", conf.map(b => ({ b })), true);
  const rel = {}; V.view.filter(b => V.at[b.id].state === "ok" && !V.at[b.id].anchored).forEach(b => (rel[V.at[b.id].base] ||= []).push(b));
  g("只知道隔多久", Object.values(rel).flatMap(a => a.map((b, i) => { const o = V.at[b.id]; return { b, sub: i ? `隔 ${diffDays(o.lo, o.hi, V.cal)}` : "", first: !i }; })));
  g("历法里没有这一天", bad.map(b => ({ b, q: b.when.find(s => s.quote)?.quote })), true);
  g("只有原话", un.filter(b => !bad.includes(b) && b.when.some(s => s.kind === "quote")).map(b => ({ b, q: b.when.find(s => s.quote).quote })));
  g("没有时间", un.filter(b => !bad.includes(b) && !b.when.some(s => s.kind === "quote")).map(b => { const i = V.view.indexOf(b), ok = x => V.at[x.id].state === "ok" && V.at[x.id].anchored, p = V.view.slice(0, i).reverse().find(ok), n = V.view.slice(i + 1).find(ok); return { b, sub: p && n ? `在「${short(p)}」和「${short(n)}」之间` : p ? `在「${short(p)}」之后` : "" }; }));
  g("没排先后", V.all.filter(b => b.loose).map(b => ({ b })));
  return out;
}
const slipHtml = (x, tall) => `<button class="slip${tall ? " tall" : ""}${ui.sel === x.b.id ? " sel" : ""}" data-k="b${x.b.id}" data-act="beat" data-id="${x.b.id}" data-fk="b${x.b.id}">${x.sub && !tall ? `<small>${h(x.sub)}</small>` : ""}<span class="ell" style="max-width:100%">${h(tall ? x.b.text : x.b.text.length > 13 ? short(x.b) : x.b.text)}</span>${tall && x.sub ? `<small class="ell">${h(x.sub)}</small>` : ""}${x.q ? `<small class="kai ell">${h(x.q)}</small>` : ""}</button>`;
function drawSlips() { const g = looseGroups(); return g.length ? `<div class="slips" data-scroll="slips">${g.map(x => `<div class="sg"><h4>${x.warn ? `<span class="warn" style="display:flex">${ic("warn")}</span>` : ""}${x.t}${x.a.length > 1 ? ` <span class="num muted">${x.a.length}</span>` : ""}</h4><div class="g">${x.a.map(y => slipHtml(y, !!(y.q || (x.t === "没有时间")))).join("")}</div></div>`).join("")}</div>` : ""; }

/* ---------- 世界线：一根装订线 ---------- */
const lineChaps = id => W.chapters.filter(c => c.line === id).map(c => c.id);
const lineNote = f => { const c = lineChaps(f.id); return `${KIND[f.type]}，${c.length ? `第 ${c.join("、")} 章` : "还没有章讲它"}，${f.end === "go" ? "接着讲" : `${END[f.end]}${f.endAt ? `，停在「${short(f.endAt)}」` : ""}`}`; };
function drawRail(w) {
  if (!W.forks.length) return "";
  const main = W.order.main, L0 = 66, st = (w - L0 - 26) / (main.length - 1), X = i => L0 + i * st, y0 = 24, rowH = 30, H = 44 + W.forks.length * rowH, vis = new Set(ui.view === "time" ? (() => { const g = build(ui.scope); return [...g.beats, ...g.bands].map(p => p.b.id); })() : []);
  let svg = "", nd = "", V = lineOf(W, "main"); const lostSet = new Set(W.forks.filter(f => f.id === ui.line && f.type === "rollback").flatMap(f => wiped(f)));
  const cutF = W.forks.find(f => f.id === ui.line), ci = cutF ? main.indexOf(cutF.cut) : main.length - 1, vi = main.map((b, i) => vis.has(b) ? i : -1).filter(i => i >= 0);
  if (vi.length) svg += `<rect class="win" x="${X(vi[0]) - st / 2}" y="${y0 - 11}" width="${X(vi.at(-1)) - X(vi[0]) + st}" height="22" rx="6"/>`;
  svg += `<path class="th" d="M${X(0)} ${y0}H${X(main.length - 1)}"/>${ci >= 0 ? `<path class="th cur" d="M${X(0)} ${y0}H${X(ci)}"/>` : ""}`;
  const node = (id, x, y, cur) => `<button class="nd${B(id).written ? " w" : ""}${cur ? " cur" : ""}${ui.sel === id ? " on" : ""}${lostSet.has(id) ? " lost" : ""}${B(id).loose ? " loose" : ""}" data-act="rail" data-id="${id}" data-line="${B(id).line}" title="${h(short(id))}" aria-label="${h(B(id).text)}" tabindex="-1" style="left:${x}px;top:${y}px"></button>`;
  main.forEach((b, i) => nd += node(b, X(i), y0, i <= ci));
  nd += `<button class="ln" data-act="line" data-id="main" aria-current="${ui.line === "main"}" style="left:12px;top:${y0}px"><b>主线</b></button>`;
  const rows = [...W.forks].sort((a, b) => main.indexOf(b.cut) - main.indexOf(a.cut)); // 切口靠后的排上面，竖线就不穿过别人的名字
  rows.forEach((f, r) => {
    const y = y0 + 28 + r * rowH, i = main.indexOf(f.cut), cur = ui.line === f.id, own = W.order[f.id], x0 = X(Math.max(i, 0)), s2 = Math.min(st, 26), ex = x0 + 18 + Math.max(1, own.length) * s2;
    if (f.type === "rollback") { const xt = X(main.indexOf(f.trigger)); svg += `<path class="loop" d="M${xt} ${y0 - 6}C${xt} ${y0 - 22} ${x0} ${y0 - 22} ${x0} ${y0 - 7}"/><path class="loop" d="M${x0 - 3.500} ${y0 - 11}l3.500 4 3.500 -4"/>`; }
    svg += `<path class="th${cur ? " cur" : ""}" d="M${x0} ${y0 + 5}V${y - 8}q0 8 8 8H${ex}"/>${f.end === "stop" ? `<path class="th${cur ? " cur" : ""}" d="M${ex + 5} ${y - 7}v14M${ex} ${y}h5"/>` : f.end === "back" ? `<path class="th dash" d="M${ex} ${y}h20"/>` : ""}`;
    own.forEach((b, k) => nd += node(b, x0 + 18 + (k + 1) * s2 - s2 / 2, y, cur));
    const left = x0 > w * .55, lab = `<button class="ln" data-act="line" data-id="${f.id}" aria-current="${cur}" style="${left ? `right:${w - x0 + 12}px` : `left:${ex + 14}px`};top:${y}px"><b>${h(f.name)}</b><small>${h(w < 900 ? `${KIND[f.type]}${lineChaps(f.id).length ? `，第 ${lineChaps(f.id).join("、")} 章` : ""}` : lineNote(f))}</small></button>`; nd += lab;
  });
  return `<div class="rail" style="height:${H}px"><svg aria-hidden="true">${svg}</svg>${nd}</div>`;
}

/* ---------- 窄版：从上往下折 ---------- */
function drawNarrow() {
  const s = ui.scope, f = foldHere(); let o = "";
  if (f) o = drawNarrowDay(f);
  else if (s.d === 0) { const G = build(s); o = `<div style="position:relative;height:${G.cells.length * 236}px">${G.cells.map((c, i) => { const g = build(c.to); return `<button class="cover" data-act="zoom" data-to='${JSON.stringify(c.to)}' style="left:0;right:8px;top:${i * 236}px;height:218px;bottom:auto"><span class="ti" style="height:170px">${h(c.name)}</span><span class="in">${g.cells.filter(k => !k.fold).slice(0, 6).map(k => `<div><b>${h(k.name)}</b><span>${k.n} 件${k.maybe ? `，可能 ${k.maybe} 件` : ""}</span></div>`).join("") || "没有事"}</span></button>`; }).join("")}</div>`; }
  else {
    const G = build(s), V = L(); let e = 0;
    G.cells.forEach((c, i) => {
      if (c.fold) { o += `<div class="vfold" data-cell="${i}"><span>${h(c.name)}</span></div>`; return; }
      const items = G.beats.filter(p => p.c === i), from = p => { let a = p.a < 0 || p.ol ? 0 : p.a; while (G.cells[a]?.fold && a < G.cells.length - 1) a++; return a; }, bs = G.bands.filter(p => from(p) === i), sum = s.d === 1 && items.length > 8;
      o += `<div class="vleaf${e++ % 2 ? " even" : ""}" data-cell="${i}">${c.to ? `<button class="leafhd" data-act="zoom" data-to='${JSON.stringify(c.to)}'><b>${h(c.name)}</b><span>${h(c.sub || "")}</span></button>` : `<div class="leafhd"><b>${h(c.name)}</b><span>${h(c.sub || "")}</span></div>`}<div style="padding-right:${G.bands.length ? G.bands.length * 16 + 8 : 0}px">${sum ? `<div class="sum" style="position:static">${summary(c.to)}</div>` : ""}${[...new Set(bs)].map(p => { const l = bandText(p); return `<button class="vb rg${cls(p.b)}" data-act="beat" data-id="${p.b.id}" data-fk="b${p.b.id}"><span><b>${h(p.b.text)}</b> <small>${h(l.t)}</small></span></button>`; }).join("")}${sum ? "" : items.map(p => `<button class="vb${cls(p.b)}" data-act="beat" data-id="${p.b.id}" data-fk="b${p.b.id}"><small class="num">${h(approx(p.b) + stamp(p.o, s.d))}</small><b>${h(p.b.text)}</b><small>${foot(p.b)}</small>${ui.people.length ? `<span class="ages">${ui.people.map(id => { const a = T.ageAt(id, p.b, V.view, V.at, V.cal); return `${person(id)} ${a.text}${a.disagree ? "（说法不一致）" : ""}`; }).join("，")}</span>` : ""}</button>`).join("")}${!sum && !items.length && !bs.length ? `<span class="muted" style="font-size:12px;padding:8px;display:block">${c.maybe ? "" : "没有事"}</span>` : ""}</div></div>`;
    });
    o = `<div class="vstrip" style="position:relative">${o}${G.bands.map((p, k) => `<i class="vbar" data-a="${p.a < 0 ? 0 : p.a}" data-b="${p.z < 0 ? G.cells.length - 1 : p.z}" style="right:${12 + k * 16}px"></i>`).join("")}</div>`;
  }
  const g = looseGroups();
  return `<div class="vdesk" data-scroll="v">${o}<div class="vslips">${g.map(x => `<h4 class="${x.warn ? "warn" : ""}">${x.t}</h4>${x.a.map(y => slipHtml(y)).join("")}`).join("")}</div></div>`;
}
function drawNarrowDay(f) {
  const lo = range(ui.scope)[0], cells = periodCells(lo), P = lineOf(W, f.parent), Q = f.draft ? null : lineOf(W, f.id), get = (V, ids) => ids.map(i => ({ b: W.beats[i], o: V.at[i] })).filter(p => p.o?.state === "ok" && p.o.anchored && p.o.lo >= lo && p.o.lo <= cells.at(-1).hi), one = get(P, viewIds(W, f.parent)), two = Q ? get(Q, W.order[f.id]) : [], lost = wiped(f), use = cells.filter(c => !c.early);
  const cell = (c, list, line, gone) => list.filter(p => p.o.lo >= c.lo && p.o.lo <= c.hi).map(p => `<button class="dc${ui.sel === p.b.id ? " sel" : ""}${gone && lost.includes(p.b.id) ? " gone" : ""}" data-act="beat" data-id="${p.b.id}" data-fk="b${p.b.id}"><b>${h(p.b.text)}</b><small>${p.o.hi > c.hi ? `${hm(P.cal.parts(p.o.lo).min, P.cal)} 到 ${hm(P.cal.parts(p.o.hi).min, P.cal)}　` : ""}${foot(p.b)}${agesLine(p.b, line)}</small></button>`).join("");
  const isL = ui.line === f.id;
  return `<div class="vday"><div class="c hd" style="grid-row:1"></div><div class="c hd" style="grid-row:1">第一遍<small>主线</small></div><button class="rib" style="grid-row:1/${use.length + 2}" data-act="line" data-id="${f.id}">倒回 ${h(f.back ? gapText(f.back) : "")}　带回去：${f.carry.map(k => CARRY[k]).join("、")}</button><div class="c hd" style="grid-row:1;grid-column:4">第二遍<small>${h(f.name || "还没建")}</small></div>${use.map((c, i) => `<div class="c p" style="grid-row:${i + 2};grid-column:1">${h(c.name)}</div><div class="c${isL && one.some(p => lost.includes(p.b.id) && p.o.lo >= c.lo && p.o.lo <= c.hi) ? " lost" : ""}" style="grid-row:${i + 2};grid-column:2;min-height:44px">${cell(c, one, f.parent, isL)}</div><div class="c" style="grid-row:${i + 2};grid-column:4">${cell(c, two, f.id)}</div>`).join("")}</div>`;
}

/* ================= 页边 ================= */
const closeX = `<button class="btn sq x" data-act="close" aria-label="关上">${ic("x")}</button>`;
function drawPanel() {
  const p = ui.panel; if (!p) return "";
  const body = p.type === "beat" ? panelBeat(p) : p.type === "problems" ? panelProblems(p) : p.type === "line" ? panelLine(p) : p.type === "fork" ? panelFork(p) : p.type === "age" ? panelAge(p) : panelImpact();
  return `<aside class="panel" data-scroll="panel" aria-label="页边">${body}</aside>`;
}
function panelBeat(p) {
  const b = B(p.id); if (!b) return closeX + "<p>这一拍已经不在了</p>"; const line = viewIds(W, ui.line).includes(b.id) ? ui.line : b.line, V = lineOf(W, line), o = V.at[b.id], ok = o.state === "ok" && o.anchored;
  const by = ids => ids.map(x => { const [i, k] = x.split("#"); const s = W.beats[i].when[k]; return `<li><span class="grow">${i === b.id ? "" : `<button class="link" data-act="beat" data-id="${i}">${h(short(i))}</button>　`}<span class="${s.quote ? "q" : ""}">${h(s.quote || say(s))}</span></span></li>`; }).join("");
  const pbs = problems(W, line).filter(x => x.beats.includes(b.id)), ages = b.cast.map(id => { const a = T.ageAt(id, b, V.view, V.at, V.cal); return `<li><span class="serif">${person(id)}</span><span>${a.text}</span>${a.disagree || a.reason ? `<button class="link" data-act="age" data-id="${id}">${a.disagree ? "说法不一致" : a.reason === "birth-ambiguous" ? "有两条出生" : "没写出生"}</button>` : ""}</li>`; }).join("");
  const others = W.forks.length && b.line === "main" ? W.forks.filter(f => { const v = viewIds(W, f.id); return v.includes(b.id); }) : [];
  return `${closeX}<h2>${h(b.text)}</h2>
  <p class="when">${h(whenText(b.id, W, line))}</p>
  <p class="muted" style="margin-top:2px">${b.chapter ? `讲在第 ${b.chapter} 章${chapOf(b.chapter) ? `「${h(chapOf(b.chapter).title)}」` : ""}${b.written ? "" : "，还没写"}` : b.written ? "定了，没有哪一章讲它" : "还没讲进正文"}${b.line !== "main" ? `，在「${h(W.forks.find(f => f.id === b.line)?.name)}」里` : ""}</p>
  ${ui.line !== "main" && b.line === "main" ? `<p class="warn">这一拍在主线上，改了它 ${others.length + 1} 条线都会变</p>` : ""}
  ${pbs.map(x => `<button class="btn soft" style="margin:4px 0;color:var(--status-warning);height:auto;min-height:30px;white-space:normal" data-act="problem" data-key="${x.key}">${ic("warn")}${h(pbTitle(x, line))}</button>`).join("")}
  <h3>时间说法<span class="grow"></span>${p.form ? "" : `<button class="btn xs soft" data-act="addtime" data-fk="addtime">写时间</button>`}</h3>
  ${b.when.length || p.form ? "" : `<p class="muted">还没有写</p>`}
  ${b.when.map((s, k) => p.form && p.form.k === k ? composer(p.form) : `<div class="stm">${s.quote ? `<div class="q">${h(s.quote)}</div>` : ""}<div>${h(say(s))}</div><div class="m">${h(basisText(s.basis))}</div><div class="op"><button class="btn xs" data-act="editst" data-k="${k}">改</button>${s.quote && s.kind !== "quote" ? `<button class="btn xs" data-act="quoteonly" data-id="${b.id}" data-k="${k}">只留原话</button>` : ""}<button class="btn xs" data-act="delst" data-id="${b.id}" data-k="${k}">去掉</button></div></div>`).join("")}
  ${p.form && p.form.k === null ? composer(p.form) : ""}
  ${ok && o.loBy.length + o.hiBy.length > 1 ? `<h3>怎么算出来的</h3><div class="muted" style="font-size:12px">最早 ${h(dateText(o.lo, o.lo))}</div><ul class="list">${by(o.loBy)}</ul><div class="muted" style="font-size:12px;margin-top:6px">最晚 ${h(dateText(o.hi, o.hi))}</div><ul class="list">${by(o.hiBy)}</ul>` : ""}
  ${b.cast.length ? `<h3>在场的人</h3><ul class="list">${ages}</ul>` : ""}
  <h3>去</h3><div class="jump"><button class="btn" data-act="go" data-to="因果网">${ic("net")}因果网</button><button class="btn" data-act="go" data-to="章节编排">${ic("cols")}章节编排</button><button class="btn" data-act="go" data-to="正文" ${b.quote ? "" : "disabled"}>${ic("book")}${b.quote ? "正文" : "正文，还没讲进去"}</button></div>
  ${b.loose ? "" : `<h3>另起一条线</h3><div class="jump"><button class="btn" data-act="fork" data-type="branch" data-fk="fork1">${ic("fork")}从这里分叉…</button><button class="btn" data-act="fork" data-type="rollback" data-fk="fork2">${ic("back")}从这里倒回到…</button></div>`}`;
}

/* ---------- 写时间：打一句，或逐项填 ---------- */
const refsFor = id => L().view.filter(b => b.id !== id && ["ok", "conflict"].includes(L().at[b.id].state));
function defaultRef(id) { const v = L().view, i = v.findIndex(b => b.id === id), ok = b => L().at[b.id].state === "ok" && L().at[b.id].anchored; return (v.slice(0, i).reverse().find(ok) || v.find(ok))?.id; }
function newForm(id, k = null) { const s = k === null ? null : B(id).when[k]; return { id, k, text: s?.quote || "", mode: s && !s.quote ? "form" : "text", ref: s?.of || defaultRef(id), pick: 0, base: s, f: s ? fieldsOf(s) : { kind: "after", min: 1, max: 1, unit: "day" } }; }
function fieldsOf(s) { const g = s.gap || s.lasts; return { kind: s.kind, era: s.era, year: s.year, month: s.month, day: s.day, period: s.period, approx: s.approx, ...(g?.word ? { unit: "w:" + g.word } : g ? { min: g.min, max: g.max, unit: g.unit } : { min: 1, max: 1, unit: "day" }), who: s.who, amin: s.years?.min, amax: s.years?.max }; }
function candidates(F) { // 读出来的候选
  if (F.mode === "form") {
    const f = F.f, q = { ...(F.text.trim() ? { quote: F.text.trim() } : {}), basis: F.base?.basis || { kind: "author" } }, n = x => x === "" || x === undefined || x === null ? undefined : +x, gap = () => f.unit?.startsWith("w:") ? { word: f.unit.slice(2) } : n(f.min) === undefined ? null : { min: n(f.min), max: Math.max(n(f.min), n(f.max) ?? n(f.min)), unit: f.unit || "day" };
    let s = null; if (f.kind === "date" && n(f.year)) { s = { kind: "date", ...(f.era ? { era: f.era } : W.cal.eras[0] ? { era: W.cal.eras.at(-1).id } : {}), year: n(f.year) }; if (f.month) { s.month = f.month; if (n(f.day)) { s.day = n(f.day); if (f.period) s.period = f.period; } } if (f.approx) s.approx = true; }
    else if ((f.kind === "after" || f.kind === "before") && gap()) s = { kind: f.kind, of: F.ref, gap: gap() }; else if (f.kind === "same") s = { kind: "after", of: F.ref, gap: { min: 0, max: 0, unit: "minute" } }; else if (f.kind === "lasts" && gap()) s = { kind: "lasts", lasts: gap() }; else if (f.kind === "age" && f.who && n(f.amin) !== undefined) s = { kind: "age", who: f.who, years: { min: n(f.amin), max: n(f.amax) ?? n(f.amin) } }; else if (f.kind === "birth" && f.who) s = { kind: "birth", who: f.who }; else if (f.kind === "quote" && F.text.trim()) s = { kind: "quote" };
    return s ? [{ statement: { ...s, ...q }, rule: "form", assumed: [] }] : [];
  }
  const ctx = { cal: calOf(W.cal), fuzzy: W.fuzzy, dayOne: W.dayOne, ref: F.ref }; let c = T.read(F.text, ctx);
  if (!c.length && F.base && (F.base.gap || F.base.lasts)) { const g = T.duration(F.text, ctx); if (g) { const { gap, lasts, ...r } = F.base; c = [{ statement: { ...r, quote: F.text.trim(), ...(lasts ? { lasts: g.gap } : { gap: g.gap, of: F.base.of }) }, rule: g.rule, assumed: [] }]; } }
  if (F.base) c.forEach(x => x.statement.basis = F.base.basis);
  return c;
}
const applyForm = (F, s) => { const w = { ...W, beats: { ...W.beats } }, when = W.beats[F.id].when.slice(); if (F.k === null) when.push(s); else when[F.k] = s; setWhen(w, F.id, when); return w; };
function impactLines(w2) { // 加上以后，问题多了哪几条、少了哪几条
  const a = problems(W, ui.line), b = problems(w2, ui.line), A = new Set(a.map(x => x.key + JSON.stringify(x.m?.partners || ""))), Z = new Set(b.map(x => x.key + JSON.stringify(x.m?.partners || ""))), k = x => x.key + JSON.stringify(x.m?.partners || ""), out = [];
  a.filter(x => !Z.has(k(x))).forEach(x => out.push(`<li class="good">会解开：${h(pbTitle(x, ui.line))}</li>`)); b.filter(x => !A.has(k(x))).forEach(x => out.push(`<li class="warn">会新出现：${h(pbTitle(x, ui.line, w2))}</li>`));
  const v1 = L(), v2 = lineOf(w2, ui.line), got = v2.view.filter(x => v2.at[x.id].state === "ok" && v2.at[x.id].anchored && !(v1.at[x.id]?.state === "ok" && v1.at[x.id].anchored)); if (got.length > 1) out.push(`<li>${got.length} 拍有了日子：${got.map(x => `「${h(short(x))}」${dayNText(v2.at[x.id].lo, v2.at[x.id].hi, w2) || ""}`).join("，")}</li>`);
  return out.join("");
}
function preview(F) {
  const c = candidates(F); if (!F.text.trim() && F.mode === "text") return `<div class="muted">例如 三天后、第十天下午、${h(W.cal.eras.at(-1)?.name || "")}${W.dayOne?.year ?? 1}年${h(W.cal.months[0].name)}3日</div>`;
  if (!c.length) return F.mode === "form" ? `<div class="muted">还没填全</div>` : `<div><b>读不出是哪一天</b></div><div class="muted" style="font-size:12px">存下以后这一拍写着原话，仍然没有日子</div>`;
  const x = c[Math.min(F.pick, c.length - 1)], w2 = applyForm(F, x.statement), v = lineOf(w2, ui.line), o = v.at[F.id];
  return `${c.length > 1 ? `<div class="seg" style="margin-bottom:8px;background:var(--bg-hover)">${c.map((y, i) => `<button data-act="pick" data-i="${i}" aria-pressed="${i === F.pick}">${y.rule === "day-number" ? "按故事第 2 天读" : `「${h(short(F.ref))}」的次日`}</button>`).join("")}</div>` : ""}<div class="muted" style="font-size:12px">读成 ${h(say(x.statement))}${x.assumed.includes("year") ? `，没写年，按 ${h(calOf(W.cal).yearName(calOf(W.cal).absYear(W.dayOne)))}` : ""}${x.rule === "day-number" && c.length === 1 ? "，按故事第 N 天读" : ""}</div>${["age", "birth"].includes(x.statement.kind) ? "" : `<div class="d">${h(whenText(F.id, w2))}</div>`}<ul>${impactLines(w2)}</ul>`;
}
function composer(F) {
  const f = F.f, op = (v, t, c) => `<option value="${h(v)}" ${String(c) === String(v) ? "selected" : ""}>${h(t)}</option>`, refSel = `<select class="inp sm" data-form="ref" aria-label="参照哪一拍" data-fk="ref">${refsFor(F.id).map(b => op(b.id, short(b), F.ref)).join("")}</select>`, units = op("minute", "分钟", f.unit) + op("hour", "小时", f.unit) + op("day", "天", f.unit) + op("month", "个月", f.unit) + op("year", "年", f.unit) + Object.keys(W.fuzzy.words).map(w => op("w:" + w, w, f.unit)).join("");
  const N = (k, l, w = "w3") => `<input class="inp sm ${w}" inputmode="numeric" data-form="f.${k}" data-fk="f.${k}" aria-label="${l}" value="${f[k] ?? ""}">`, gap = `<div class="row" style="gap:5px">${f.unit?.startsWith("w:") ? "" : N("min", "最少") + "到" + N("max", "最多")}<select class="inp sm" data-form="f.unit" data-fk="f.unit" aria-label="单位">${units}</select></div>`, who = `<select class="inp sm" data-form="f.who" data-fk="f.who" aria-label="谁"><option value="">选人</option>${PEOPLE.map(p => op(p.id, p.name, f.who)).join("")}</select>`;
  const relUsed = F.mode === "text" && candidates(F).some(c => c.statement.of), cand = candidates(F);
  return `<div class="composer" data-composer style="padding:6px 0 4px">
    <div class="row" style="margin-bottom:8px"><div class="seg"><button data-act="mode" data-m="text" aria-pressed="${F.mode === "text"}">打一句</button><button data-act="mode" data-m="form" aria-pressed="${F.mode === "form"}">逐项填</button></div></div>
    ${F.mode === "text" || F.f.kind === "quote" ? `<input class="inp kai" style="font-size:16px" data-form="text" data-fk="ctext" value="${h(F.text)}" aria-label="用一句话写时间" placeholder="三天后" autocomplete="off">` : ""}
    ${F.mode === "text" ? `<div data-refrow class="fld" ${relUsed ? "" : "hidden"}><span>从哪一拍算</span>${refSel}</div>` : `
      <div class="fld"><span>种类</span><select class="inp sm" data-form="f.kind" data-fk="f.kind">${[["date", "日期"], ["after", "在某拍之后"], ["before", "在某拍之前"], ["same", "和某拍同时"], ["lasts", "持续多久"], ["age", "谁几岁"], ["birth", "谁出生"], ["quote", "只有原话"]].map(x => op(x[0], x[1], f.kind)).join("")}</select></div>
      ${f.kind === "date" ? `<div class="fld"><span>年</span><div class="row" style="gap:5px"><select class="inp sm" data-form="f.era" data-fk="f.era" aria-label="纪">${W.cal.eras.map(e => op(e.id, e.name, f.era ?? W.cal.eras.at(-1).id)).join("")}</select>${N("year", "年")}年</div></div><div class="fld"><span>月、日</span><div class="row" style="gap:5px"><select class="inp sm" data-form="f.month" data-fk="f.month" aria-label="月"><option value="">不知道</option>${W.cal.months.map(m => op(m.id, m.name, f.month)).join("")}</select>${N("day", "日")}日</div></div><div class="fld"><span>时段</span><select class="inp sm" data-form="f.period" data-fk="f.period"><option value="">不知道</option>${W.cal.periods.map(p => op(p.id, p.name, f.period)).join("")}</select></div><label class="chk"><input type="checkbox" data-form="f.approx" ${f.approx ? "checked" : ""}>大约</label>` : ""}
      ${["after", "before", "same"].includes(f.kind) ? `<div class="fld"><span>哪一拍</span>${refSel}</div>` : ""}${["after", "before", "lasts"].includes(f.kind) ? `<div class="fld"><span>${f.kind === "lasts" ? "多久" : "隔多久"}</span>${gap}</div>` : ""}
      ${f.kind === "age" ? `<div class="fld"><span>谁</span>${who}</div><div class="fld"><span>几岁</span><div class="row" style="gap:5px">${N("amin", "最小")}到${N("amax", "最大")}岁</div></div>` : ""}${f.kind === "birth" ? `<div class="fld"><span>谁</span>${who}</div>` : ""}`}
    <div class="cand" data-preview aria-live="polite">${preview(F)}</div>
    <div class="acts2"><button class="btn" data-act="cancelform">取消</button><button class="btn pri" data-act="saveform" ${!cand.length && !(F.mode === "text" && F.text.trim()) ? "disabled" : ""}>${!cand.length && F.mode === "text" && F.text.trim() ? "只存原话" : "写上"}</button></div></div>`;
}
const form = () => ui.panel?.form && ui.panel.type !== "fork" ? ui.panel.form : null;
function refreshComposer() { const F = form(), c = $("[data-composer]"); if (!F || !c) return; const cand = candidates(F); $("[data-preview]", c).innerHTML = preview(F); const r = $("[data-refrow]", c); if (r) r.hidden = !cand.some(x => x.statement.of); const s = $('[data-act="saveform"]', c), q = !cand.length && F.mode === "text" && F.text.trim(); s.textContent = q ? "只存原话" : "写上"; s.disabled = !cand.length && !q; }

/* ---------- 问题 ---------- */
function twoRoads(c, V) { // 一圈里正好两个日期时：日期隔多少天，原话说多少天
  const abs = c.core.filter(s => s.abs), rel = c.core.filter(s => !s.abs); if (abs.length !== 2) return null;
  let [a, b] = abs[0].abs[0] <= abs[1].abs[0] ? abs : [abs[1], abs[0]]; const seen = { [a.b]: [0, 0] }; let more = true; while (more) { more = false; for (const s of rel) { if (seen[s.of] && !seen[s.b]) { seen[s.b] = [seen[s.of][0] + s.d[0], seen[s.of][1] + s.d[1]]; more = true; } else if (seen[s.b] && !seen[s.of]) { seen[s.of] = [seen[s.b][0] - s.d[1], seen[s.b][1] - s.d[0]]; more = true; } } }
  if (!seen[b.b]) return null; const D = V.cal.day; return { a, b, dates: [(b.abs[0] - a.abs[1]) / D, (b.abs[1] - a.abs[0]) / D], words: [seen[b.b][0] / D, seen[b.b][1] / D] };
}
const rd = r => { const a = Math.round(r[0]), b = Math.round(r[1]); return a === b ? `${a} 天` : r[1] - r[0] < 1 ? `${Math.floor(r[0])} 天` : `${a} 到 ${b} 天`; };
function pbTitle(x, line, w = W) {
  const V = lineOf(w, line), n = id => `「${short(w.beats[id])}」`;
  if (x.kind === "conflict") { const t = twoRoads(x.c, V); return t ? `日期只隔 ${rd(t.dates)}，原话说 ${rd(t.words)}` : `${x.c.core.length} 句话绕成一圈，对不上`; }
  if (x.kind === "mismatch") return `${n(x.m.change)}排在${x.m.late ? "前面" : "后面"}，时间却更${x.m.late ? "晚" : "早"}`;
  if (x.kind === "invalid") return `${n(x.i.change)}写的日子不在历法里`;
  return `「${x.f.name}」倒回的时间对不上`;
}
function panelProblems(p) {
  const list = problems(W, ui.line), open = p.key ?? list[0]?.key; if (!list.length) return `${closeX}<h2>时间上的问题</h2><p class="muted">没有对不上的</p>`;
  return `${closeX}<h2>时间上的问题</h2>${list.map(x => `<section class="pb"><button class="t" data-act="problem" data-key="${x.key}" data-fk="p${x.key}" aria-expanded="${open === x.key}"><span class="warn">${ic("warn")}</span><span>${h(pbTitle(x, ui.line))}</span></button>${open === x.key ? `<div>${pbBody(x)}</div>` : ""}</section>`).join("")}`;
}
const stOps = (id, k, s, F) => F && F.id === id && F.k === k ? composer(F) : `<div class="op" style="display:flex;gap:4px;margin:3px 0 0 -9px;flex-wrap:wrap"><button class="btn xs" data-act="editst" data-id="${id}" data-k="${k}" data-fk="e${id}${k}">改这句</button>${s.quote && s.kind !== "quote" ? `<button class="btn xs" data-act="quoteonly" data-id="${id}" data-k="${k}">只留原话</button>` : ""}<button class="btn xs" data-act="delst" data-id="${id}" data-k="${k}">去掉</button></div>`;
function pbBody(x) {
  const V = L(), F = form(), n = id => `<button class="link serif" data-act="reveal" data-id="${id}">${h(short(id))}</button>`;
  if (x.kind === "conflict") {
    const t = twoRoads(x.c, V), others = x.c.group.length; let fig = "";
    if (t) { const m = Math.max(t.dates[1], t.words[1]), W0 = 168, px = d => Math.max(8, d / m * W0); fig = `<div class="rulers" role="img" aria-label="日期算出来隔 ${rd(t.dates)}，原话说 ${rd(t.words)}"><div class="r"><span style="width:56px">看日期</span><span class="bar" style="--tick:${W0 / m}px;width:${px((t.dates[0] + t.dates[1]) / 2)}px"></span><b class="num">${rd(t.dates)}</b></div><div class="r"><span style="width:56px">看原话</span><span class="bar b" style="--tick:${W0 / m}px;width:${px(t.words[0])}px"></span><b class="num bad">${rd(t.words)}</b></div></div>`; }
    let core = x.c.core.slice(); if (t) { const rel = core.filter(s => !s.abs), out = [t.a]; let cur = t.a.b, left = rel.slice(); while (left.length) { const i = left.findIndex(s => s.of === cur || s.b === cur); if (i < 0) break; const s = left.splice(i, 1)[0]; out.push(s); cur = s.of === cur ? s.b : s.of; } core = [...out, ...left, t.b]; }
    return `${fig}<ol class="chain">${core.map(s => `<li class="${s.abs ? "" : "rel"}">${Q(s.s)}<div style="font-size:12px" class="muted">${n(s.b)}　${s.abs ? h(dayNText(...s.abs) || dateText(...s.abs)) : h(say(s.s))}</div>${stOps(s.b, s.k, s.s, F)}</li>`).join("")}</ol><p class="muted" style="font-size:12px">${others} 拍因此算不出日子，别的不受影响</p>`;
  }
  if (x.kind === "mismatch") { const id = x.m.change, w = i => whenText(i); return `<ul class="list">${[...(x.m.late ? [id, ...x.m.partners] : [...x.m.partners, id])].map(i => `<li>${n(i)}<span class="grow"></span><span class="muted" style="font-size:12px">${h(dayNText(V.at[i].lo, V.at[i].hi) || w(i))}</span></li>`).join("")}</ul><div class="acts2" style="justify-content:flex-start;margin-left:-9px"><button class="btn soft" data-act="reorder" data-id="${id}">按时间挪先后</button><button class="btn" data-act="beat" data-id="${id}">改时间</button></div>`; }
  if (x.kind === "invalid") { const i = x.i; return `${Q(i.s)}<p style="margin:2px 0">${n(i.change)}写着 ${h(say(i.s))}。${h(badText(i))}</p>${stOps(i.change, i.k, i.s, F)}<button class="btn xs" style="margin-left:-9px" data-act="calendar">打开历法</button>`; }
  const f = x.f; return `<p>从${n(f.trigger)}倒回 ${h(gapText(f.back))}，落在 ${h(dateText(forkLand(W, f).lo, forkLand(W, f).hi, W, { noYear: true }))}。切口${n(f.cut)}一定比那一刻晚。</p><button class="btn soft" data-act="editfork" data-id="${f.id}">改倒回多久</button>`;
}
function panelAge(p) {
  const V = L(), name = person(p.id), births = V.view.filter(b => b.when.some(s => s.kind === "birth" && s.who === p.id)), said = V.view.flatMap(b => b.when.map((s, k) => ({ b, s, k })).filter(x => x.s.kind === "age" && x.s.who === p.id));
  return `${closeX}<h2>${name}的年龄</h2>
  ${births.length > 1 ? `<p class="warn">有 ${births.length} 条出生，算不出几岁</p>${births.map(b => `<div class="stm"><button class="link serif" data-act="beat" data-id="${b.id}">${h(b.text)}</button><div>${h(whenText(b.id))}</div><div class="op"><button class="btn xs soft" data-act="onebirth" data-id="${b.id}" data-who="${p.id}">以这条为准</button></div></div>`).join("")}` : births.length ? `<p>生于 ${h(whenText(births[0].id))}</p>` : `<p class="muted">没写出生</p>${p.birth ? `<div class="row"><input class="inp" data-form="birth" data-fk="birth" aria-label="哪年出生" placeholder="${h(W.cal.eras[0]?.name || "")}580年" value="${h(p.text || "")}"><button class="btn pri" data-act="savebirth">写上</button></div><p class="err">${h(p.err || "")}</p>` : `<button class="btn soft" data-act="addbirth">补出生</button>`}`}
  ${said.length ? `<h3>${T.ageAt(p.id, said[0].b, V.view, V.at, V.cal).disagree ? "说法不一致" : "写过的岁数"}</h3>${said.map(x => `<div class="stm">${Q(x.s)}<div>${h(say(x.s))}</div><div class="m">${h(short(x.b))}，${h(basisText(x.s.basis))}</div><div class="op"><button class="btn xs" data-act="delst" data-id="${x.b.id}" data-k="${x.k}">去掉</button></div></div>`).join("")}` : ""}`;
}

/* ---------- 世界线 ---------- */
function panelLine(p) {
  const f = W.forks.find(x => x.id === p.id); if (!f) return closeX; const n = id => `<button class="link serif" data-act="reveal" data-id="${id}">${h(short(id))}</button>`, own = W.order[f.id], ch = lineChaps(f.id), lost = f.type === "rollback" ? wiped(f) : [];
  return `${closeX}<h2>${h(f.name)}</h2><p class="muted">${KIND[f.type]}，从${f.parent === "main" ? "主线" : `「${h(W.forks.find(q => q.id === f.parent).name)}」`}分出来</p>
  <div class="jump">${ui.line === f.id ? `<button class="btn soft" data-act="line" data-id="main">回主线</button>` : `<button class="btn soft" data-act="line" data-id="${f.id}">换到这条线</button>`}${f.type === "rollback" ? `<button class="btn soft" data-act="day" data-line="${f.id}">看那一天</button>` : ""}<button class="btn" data-act="editfork" data-id="${f.id}">改分叉</button></div>
  ${f.type === "rollback" ? `<ul class="list" style="margin-top:14px"><li><span class="muted" style="width:64px">在哪触发</span>${n(f.trigger)}</li><li><span class="muted" style="width:64px">倒回多久</span>${h(gapText(f.back))}</li><li><span class="muted" style="width:64px">倒回到</span><span>${n(f.cut)}之后</span></li></ul>
  <h3>抹掉的 ${lost.length} 拍</h3><p class="muted" style="font-size:12px;margin:0">仍在主线上</p><ul class="list">${lost.map(i => `<li>${n(i)}<span class="grow"></span><span class="muted" style="font-size:12px">${h(dayNText(lineOf(W, f.parent).at[i].lo ?? 0, lineOf(W, f.parent).at[i].hi ?? 0) || "")}</span></li>`).join("")}</ul>
  <h3>${person(f.who)}带回去的</h3><ul class="list">${f.carry.length ? f.carry.map(c => `<li>${CARRY[c]}</li>`).join("") : `<li class="muted">什么都没带</li>`}</ul>` : `<ul class="list" style="margin-top:14px"><li><span class="muted" style="width:64px">切口</span><span>${n(f.cut)}之后</span></li></ul>`}
  <h3>这条线自己的 ${own.length} 拍</h3><ul class="list">${own.map(i => `<li>${n(i)}<span class="grow"></span><span class="muted" style="font-size:12px">${B(i).loose ? "没排先后" : foot(B(i))}</span></li>`).join("") || `<li class="muted">还没有</li>`}</ul>
  <h3>怎么结束</h3><p>${END[f.end]}${f.endAt ? `，停在「${h(short(f.endAt))}」` : ""}</p>
  <h3>讲在哪几章</h3>${ch.length ? `<ul class="list">${ch.map(c => `<li>第 ${c} 章 <span class="serif">${h(chapOf(c).title)}</span></li>`).join("")}</ul>` : `<p class="muted">还没有章讲它</p><button class="btn soft" data-act="newchap" data-id="${f.id}">新建一章讲这条线</button>`}`;
}
function startFork(id, type) {
  const V = L(), v = viewIds(W, ui.line), i = v.indexOf(id), line = B(id).line; let F = { type, name: "", parent: ui.line, cut: id, trigger: null, who: null, back: null, carry: [], copy: [], end: "go" };
  if (type === "rollback") { // 缺省倒回到同一天最早的那一拍，没有就前一拍；倒回多久由两拍的时间算出来
    const o = V.at[id], D = V.cal.day, prev = v.slice(0, i).filter(x => !B(x).loose), same = o.state === "ok" && o.anchored ? prev.filter(x => { const q = V.at[x]; return q.state === "ok" && q.anchored && Math.floor(q.lo / D) === Math.floor(o.lo / D); }) : [];
    F.trigger = id; F.cut = same[0] || prev.at(-1); F.who = B(id).cast[0] || PEOPLE[0].id; F.carry = F.who === "e1" ? Object.keys(CARRY) : ["know.知情"]; F.back = guessBack(F); F.name = guessName(F);
  } else F.name = guessName(F);
  ui.panel = { type: "fork", form: F, named: false }; focusScope(F.cut, 4);
}
function guessBack(F) { const V = lineOf(W, F.parent), t = V.at[F.trigger], c = V.at[F.cut], m = W.cal.minutesPerHour; if (t?.state !== "ok" || c?.state !== "ok" || !t.anchored || !c.anchored) return { min: 1, max: 1, unit: "day" }; const lo = Math.max(0, t.lo - c.hi), hi = t.hi - c.lo; return hi > 3 * V.cal.day ? { min: Math.floor(lo / V.cal.day), max: Math.ceil(hi / V.cal.day), unit: "day" } : { min: Math.floor(lo / m), max: Math.ceil(hi / m), unit: "hour" }; }
function guessName(F) { if (F.type !== "rollback") return ""; const n = W.forks.filter(f => f.type === "rollback" && dayOfFork(f) === dayOfFork(F)).length + 2, o = lineOf(W, F.parent).at[F.cut]; return `第${"一二三四五六七"[n - 1]}次的${o?.state === "ok" && periodText(o, calOf(W.cal)) || "那一天"}`; }
const untold = F => { const v = viewIds(W, F.parent); return v.slice(v.indexOf(F.cut) + 1).filter(i => !B(i).written && !B(i).chapter); };
function panelFork(p) {
  const F = p.form, v = viewIds(W, F.parent).filter(i => !B(i).loose), rb = F.type === "rollback", ti = v.indexOf(F.trigger), cuts = rb ? v.slice(Math.max(0, ti - 9), ti).reverse() : v, land = rb ? forkLand(W, F) : null, lost = rb ? wiped(F) : [], un = p.edit ? [] : untold(F), op = (a, t, c) => `<option value="${h(a)}" ${c === a ? "selected" : ""}>${h(t)}</option>`, own = p.edit ? W.order[F.id].filter(i => !B(i).loose) : [];
  const t = i => { const o = lineOf(W, F.parent).at[i]; return o.state === "ok" && o.anchored ? (dayNText(o.lo, o.hi) || "") + (periodText(o, calOf(W.cal)) ? " " + periodText(o, calOf(W.cal)) : "") : ""; };
  const err = !F.name.trim() ? "给这条线起个名字" : W.forks.some(f => f.id !== F.id && f.name === F.name.trim()) ? "已经有一条线叫这个名字" : rb && !(F.back?.min >= 0 && F.back.max >= F.back.min) ? "倒回多久没填对" : F.end !== "go" && !F.endAt && p.edit ? "选停在哪一拍" : "";
  return `${closeX}<h2>${p.edit ? "改分叉" : rb ? `从「${h(short(F.trigger))}」倒回` : `从「${h(short(F.cut))}」分叉`}</h2>
  ${!rb || p.edit ? `<div class="fld"><span>种类</span>${p.edit ? KIND[F.type] : `<div class="seg" style="width:max-content">${["branch", "dream", "if"].map(k => `<button data-act="forktype" data-t="${k}" aria-pressed="${F.type === k}">${KIND[k]}</button>`).join("")}</div>`}</div>` : ""}
  <div class="fld"><span>名字</span><input class="inp sm" data-form="fork.name" data-fk="fork.name" value="${h(F.name)}" aria-label="这条线的名字"></div>
  <h3>${rb ? "倒回到哪一拍之后" : "切口"}</h3>
  ${rb && !p.edit ? `<div role="radiogroup" aria-label="切口">${cuts.slice(0, p.more ? 9 : 4).map(i => `<label class="chk"><input type="radio" name="cut" data-form="fork.cut" value="${i}" ${F.cut === i ? "checked" : ""}><span class="serif grow">${h(short(i))}</span><span class="muted" style="font-size:12px">${h(t(i))}</span></label>`).join("")}${cuts.length > 4 && !p.more ? `<button class="link" data-act="morecut">更早的</button>` : ""}</div>` : `<select class="inp sm" data-form="fork.cut" data-fk="fork.cut" aria-label="切口">${cuts.map(i => op(i, short(i), F.cut)).join("")}</select>`}
  ${rb ? `<div class="fld"><span>倒回多久</span><div class="row" style="gap:5px"><input class="inp sm w3" inputmode="numeric" data-form="fork.min" data-fk="fork.min" aria-label="最少" value="${F.back?.min ?? ""}">到<input class="inp sm w3" inputmode="numeric" data-form="fork.max" data-fk="fork.max" aria-label="最多" value="${F.back?.max ?? ""}"><select class="inp sm" data-form="fork.unit" data-fk="fork.unit" aria-label="单位">${op("hour", "小时", F.back?.unit)}${op("day", "天", F.back?.unit)}${op("month", "个月", F.back?.unit)}${op("year", "年", F.back?.unit)}</select></div></div>
  <p style="font-size:12px;margin:0 0 0 80px" class="${land?.bad ? "warn" : "muted"}">${land ? `落在 ${h(dateText(land.lo, land.hi, W, { noYear: true }))}，${land.bad ? "切口一定比这更晚，对不上" : "和切口对得上"}` : "两头没有日子，核不了"}</p>
  <div class="fld"><span>谁记得</span><select class="inp sm" data-form="fork.who" data-fk="fork.who">${PEOPLE.map(q => op(q.id, q.name, F.who)).join("")}</select></div>
  <h3>带回去的</h3>${Object.entries(CARRY).filter(([k]) => F.who === "e1" || k !== "panel.裂纹").map(([k, n]) => `<label class="chk"><input type="checkbox" data-form="fork.carry" value="${k}" ${F.carry.includes(k) ? "checked" : ""}>${person(F.who)}${k === "know.知情" ? "" : "的"}${n}</label>`).join("")}
  <h3>会抹掉 ${lost.length} 拍</h3><p class="muted" style="font-size:12px;margin:0">它们仍留在主线上</p><ul class="list">${lost.map(i => `<li><span class="serif">${h(short(i))}</span><span class="muted" style="font-size:12px">${h(t(i))}</span></li>`).join("")}</ul>` : ""}
  ${un.length ? `<h3>还没讲的，带哪几拍过去</h3>${un.map(i => `<label class="chk"><input type="checkbox" data-form="fork.copy" value="${i}" ${F.copy.includes(i) ? "checked" : ""}><span class="serif">${h(B(i).text)}</span></label>`).join("")}` : ""}
  ${p.edit ? `<div class="fld"><span>怎么结束</span><select class="inp sm" data-form="fork.end" data-fk="fork.end">${Object.entries(END).map(([k, n]) => op(k, n, F.end)).join("")}</select></div>${F.end !== "go" ? `<div class="fld"><span>停在</span><select class="inp sm" data-form="fork.endAt" data-fk="fork.endAt"><option value="">选一拍</option>${own.map(i => op(i, short(i), F.endAt)).join("")}</select></div>` : ""}` : ""}
  <div class="pend"><p class="err" data-ferr style="margin:0 0 6px" ${err ? "" : "hidden"}>${err}</p><div class="acts2" style="margin:0"><button class="btn" data-act="close">取消</button><button class="btn pri" data-act="savefork" ${err ? "disabled" : ""}>${p.edit ? "存下" : "建这条线"}</button></div></div>`;
}
function saveFork() {
  const p = ui.panel, F = p.form;
  if (p.edit) { const { copy, ...g } = F; if (g.end === "go") delete g.endAt; commit("分叉改好了", w => w.forks = w.forks.map(f => f.id === F.id ? { ...g, name: F.name.trim() } : f)); ui.panel = { type: "line", id: F.id }; render(); return; }
  const id = "l" + (W.seq + 1);
  commit(`建好了「${F.name.trim()}」`, w => {
    w.seq = W.seq + 1; const map = {}; const { copy, ...g } = F; w.forks.push({ ...g, id, name: F.name.trim() });
    w.order[id] = copy.map((c, i) => { const n = `${id}c${i}`; map[c] = n; return n; });
    copy.forEach(c => { const o = clone(B(c)); w.beats[map[c]] = { ...o, id: map[c], line: id, loose: true, written: false, chapter: null, certainty: "idea", when: o.when.map(s => s.of && map[s.of] ? { ...s, of: map[s.of] } : s) }; });
  });
  ui.line = id; ui.panel = { type: "line", id }; if (F.type === "rollback") { ui.sel = null; focusScope(F.cut, 4); } else ui.sel = F.cut; unfoldNext = true; render();
}

/* ================= 历法 ================= */
const TEMPL = {
  公历: () => ({ cal: clone(G0.calendar), dayOne: null }),
  修仙纪年: () => ({ cal: { version: 1, unit: "minute", hoursPerDay: 24, minutesPerHour: 60, months: "正月 二月 三月 四月 五月 六月 七月 八月 九月 十月 冬月 腊月".split(" ").map((n, i) => ({ id: "x" + (i + 1), name: n, days: 30 })), leap: [], eras: [{ id: "taichu", name: "太初", start: 1 }, { id: "tianqi", name: "天启", start: 3001 }], periods: clone(C0.calendar.periods) }, dayOne: null }),
  星历: () => ({ cal: { version: 1, unit: "minute", hoursPerDay: 20, minutesPerHour: 100, months: "一旬 二旬 三旬 四旬 五旬 六旬 七旬 八旬".split(" ").map((n, i) => ({ id: "s" + (i + 1), name: n, days: 45 })), leap: [], eras: [{ id: "sd", name: "星历", start: 1 }], periods: [["dawn", "晨班", 0, 7], ["noon", "日班", 7, 14], ["night", "夜班", 14, 20]].map(([id, name, from, to]) => ({ id, name, from, to })) }, dayOne: null })
};
const oneText = (d, c) => { if (!d) return ""; const e = c.eras.find(x => x.id === d.era) || (d.era ? C0.calendar.eras.find(x => x.id === d.era) : null), m = c.months.find(x => x.id === d.month) || C0.calendar.months.find(x => x.id === d.month) || G0.calendar.months.find(x => x.id === d.month); return `${e ? e.name : ""}${d.year}年${m ? m.name : ""}${d.day}日`; };
function openCal() { ui.view = "calendar"; ui.json = false; ui.calDraft = { cal: clone(W.cal), dayOne: clone(W.dayOne), fuzzy: clone(W.fuzzy), oneText: oneText(W.dayOne, W.cal) }; ui.panel = { type: "impact" }; }
function draftProblems(D = ui.calDraft) {
  const p = T.validate(D.cal); if (!p.length && D.oneText.trim()) { const c = calOf(D.cal), r = T.read(D.oneText, { cal: c, fuzzy: D.fuzzy, dayOne: null })[0]?.statement; if (!r || r.day === undefined) p.push(["dayOne", `第 1 天写的「${D.oneText}」不合这份历法`]); else D.dayOne = { ...(r.era ? { era: r.era } : {}), year: r.year, month: r.month, day: r.day }; } else if (!p.length) D.dayOne = null;
  for (const [k, w] of Object.entries(D.fuzzy.words)) if (!(w.min >= 0) || (w.max !== undefined && w.max !== null && w.max < w.min)) p.push(["fuzzy/" + k, `「${k}」最多不能小于最少`]); return p;
}
const calDirty = D => JSON.stringify([D.cal, D.dayOne, D.fuzzy]) !== JSON.stringify([W.cal, W.dayOne, W.fuzzy]);
function impact(D) { // 存下以后，每条线会多出、少掉哪几条
  const w2 = { ...W, cal: D.cal, dayOne: D.dayOne, fuzzy: D.fuzzy }, lines = ["main", ...W.forks.map(f => f.id)], worse = new Map(), better = new Map();
  const add = (m, k, v, l) => { if (!m.has(k)) m.set(k, { ...v, lines: [] }); m.get(k).lines.push(l); };
  for (const l of lines) { const a = problems(W, l).filter(x => x.kind !== "fork"), b = problems(w2, l).filter(x => x.kind !== "fork"), A = new Map(a.map(x => [x.key, x])), Z = new Map(b.map(x => [x.key, x])); for (const [k, x] of Z) if (!A.has(k)) add(worse, k, { x, w: w2, l }, l); for (const [k, x] of A) if (!Z.has(k)) add(better, k, { x, w: W, l }, l); }
  return { worse: [...worse.values()], better: [...better.values()], n: lines.length };
}
const lname = l => l === "main" ? "主线" : W.forks.find(f => f.id === l).name;
function panelImpact() {
  const D = ui.calDraft, ps = draftProblems(D), dirty = calDirty(D) || ps.length; let body = "";
  if (ps.length) body = `<p class="bad">有 ${ps.length} 处不对，改好才能存</p><ul class="list">${ps.map(x => `<li>${h(x[1])}</li>`).join("")}</ul>`;
  else if (!dirty) { const inv = problems(W, "main").filter(x => x.kind === "invalid"); body = `<p class="muted">还没有改动</p>${inv.length ? `<h3>现在就不成立的</h3>${inv.map(x => `<div class="stm">${Q(x.i.s)}<div>${h(short(x.i.change))}</div><div class="warn" style="font-size:12px">${h(badText(x.i))}</div></div>`).join("")}` : ""}`; }
  else {
    const I = impact(D), row = (v, good) => { const x = v.x, all = v.lines.length === I.n && I.n > 1; return `<div class="stm">${x.kind === "invalid" ? `${Q(x.i.s)}<div>${h(short(x.i.change))}</div><div class="${good ? "good" : "warn"}" style="font-size:12px">${good ? "这一天又有了" : h(badText(x.i, v.w))}</div>` : `<div>${h(pbTitle(x, v.l, v.w))}</div>`}${all || I.n === 1 ? "" : `<div class="m">在「${v.lines.map(lname).map(h).join("」「")}」里</div>`}</div>`; };
    const inv = I.worse.filter(v => v.x.kind === "invalid"), oth = I.worse.filter(v => v.x.kind !== "invalid"), gi = I.better;
    body = `${D.lostOne && !D.oneText.trim() ? `<div class="stm"><div>第 1 天</div><div class="q">${h(D.lostOne)}</div><div class="warn" style="font-size:12px">不在这份历法里，要重新定</div></div>` : ""}${!I.worse.length && !gi.length ? `<p class="good row">${ic("ok")}不影响已有的时间</p>` : ""}${inv.length ? `<h3 class="warn">会坏掉 ${inv.length} 句</h3>${inv.slice(0, ui.allBad ? 99 : 5).map(v => row(v)).join("")}${inv.length > 5 && !ui.allBad ? `<button class="link" data-act="allbad">另外 ${inv.length - 5} 句</button>` : ""}` : ""}${oth.length ? `<h3 class="warn">会新出现 ${oth.length} 处对不上</h3>${oth.map(v => row(v)).join("")}` : ""}${gi.length ? `<h3 class="good">会好 ${gi.length} 处</h3>${gi.slice(0, 5).map(v => row(v, true)).join("")}` : ""}`;
  }
  return `<h2 style="margin-top:8px">存下以后</h2>${body}<div class="pend"><div class="acts2" style="margin:0"><button class="btn" data-act="calreset" ${dirty ? "" : "disabled"}>放弃改动</button><button class="btn pri" data-act="calsave" ${dirty && !ps.length ? "" : "disabled"}>存下历法</button></div></div>`;
}
function drawCal() {
  const D = ui.calDraft, c = D.cal, ps = draftProblems(D), er = k => ps.find(p => p[0].startsWith(k))?.[1], inv = k => ps.some(p => p[0] === k) ? 'aria-invalid="true"' : "", ok = !T.validate(c).length;
  if (ui.json) return `<div class="cal" data-scroll="cal"><div class="in"><textarea class="json" data-form="json" data-fk="json" spellcheck="false" aria-label="历法的源文字">${h(ui.jsonText ?? JSON.stringify(c, null, 2))}</textarea><p class="err">${h(ui.jsonErr || "")}</p></div></div>`;
  const used = {}, broken = {}; if (ok) Object.values(W.beats).forEach(b => b.when.forEach(s => { if (s.kind === "date" && calOf(c).dateRange(s, D.fuzzy).bad === "day-out-of-range") (broken[s.month] ||= {})[s.day] = 1; })); Object.values(W.beats).forEach(b => b.when.forEach(s => { if (s.kind === "date" && s.month && s.day) (used[s.month] ||= {})[s.day] = 1; })); const one = D.dayOne;
  const cal = ok ? calOf(c) : null, base = cal ? cal.absYear({ year: D.dayOne?.year ?? 1, era: D.dayOne?.era ?? c.eras.at(-1)?.id }) || 1 : 1, leaps = cal ? Array.from({ length: 60 }, (_, i) => base - 4 + i).filter(y => y > 0 && cal.isLeap(y)).slice(0, 3) : [], plain = c.months.reduce((a, m) => a + (m.days || 0), 0);
  const d1 = ok && D.dayOne ? cal.dateRange({ kind: "date", ...D.dayOne }, D.fuzzy) : null, day = n => { const p = cal.parts(d1.lo + (n - 1) * cal.day); return `${cal.yearName(p.y)}${c.months[p.m].name}${p.d}日`; };
  const N = (path, v, l, w = "w3") => `<input class="inp sm ${w}" inputmode="numeric" data-cal="${path}" data-fk="${path}" aria-label="${l}" value="${v ?? ""}" ${inv(path)}>`, S = (path, v, l, w = "w5") => `<input class="inp sm ${w}" data-cal="${path}" data-fk="${path}" aria-label="${l}" value="${h(v)}" ${inv(path)}>`;
  const H = c.hoursPerDay || 24, pr = (c.periods || []).map(p => ({ ...p, end: p.to <= p.from ? p.to + H : p.to })), inside = p => pr.some(q => q !== p && q.from <= p.from && q.end >= p.end && q.end - q.from > p.end - p.from), seg = (p, a, b) => `<span style="left:${a / H * 100}%;width:${(b - a) / H * 100}%;top:${inside(p) ? 27 : 0}px">${h(b - a >= 2 ? p.name : "")}</span>`;
  const mx = { hour: 1 / 24, day: 1, month: 30, year: 365 };
  return `<div class="cal" data-scroll="cal"><div class="in">
  <div class="yr"><b>一年 ${plain} 天</b><span class="muted" style="padding-bottom:4px">${leaps.length ? `闰年 ${cal.yearDays(leaps[0])} 天：${leaps.map(y => cal.yearName(y)).join("、")}` : ok ? "没有闰年" : ""}</span></div>
  <div class="months" style="--per:${perRow(c.months.length)}">${c.months.map((m, i) => { const u = used[m.id] || {}, max = Math.max(m.days || 0, 0), off = Object.keys(u).map(Number).filter(d => d > max && (broken[m.id] || {})[d]).sort((a, b) => a - b); return `<div class="mon" style="flex-grow:${Math.max(14, m.days || 14)}"><input class="nm" data-cal="months/${i}/name" data-fk="months/${i}/name" aria-label="第 ${i + 1} 个月的名字" value="${h(m.name)}" ${inv(`months/${i}/name`)}><div class="days" aria-hidden="true">${Array.from({ length: Math.min(max, 48) }, (_, d) => `<i class="${u[d + 1] ? "e" : ""}${one && one.month === m.id && one.day === d + 1 ? " one" : ""}"></i>`).join("")}${off.map(d => `<i class="off" title="${d} 日"></i>`).join("")}</div><div class="step"><button data-act="mdays" data-i="${i}" data-d="-1" aria-label="${h(m.name)}少一天" data-fk="md-${i}">−</button><input inputmode="numeric" data-cal="months/${i}/days" data-fk="months/${i}/days" aria-label="${h(m.name)}有几天" value="${m.days}" ${inv(`months/${i}/days`)}><button data-act="mdays" data-i="${i}" data-d="1" aria-label="${h(m.name)}多一天" data-fk="md+${i}">＋</button></div><button class="btn sq" data-act="monmenu" data-i="${i}" data-fk="mm${i}" aria-label="${h(m.name)}：挪动或删掉">${ic("more")}</button></div>`; }).join("")}</div>
  <div class="legend"><span><i style="background:var(--text-secondary)"></i>有事</span><span><i style="background:var(--bg-panel);outline:1.5px solid var(--accent-main)"></i>第 1 天</span><span><i style="box-shadow:inset 0 0 0 1.5px var(--status-danger)"></i>写着、历法里却没有</span><span class="grow"></span><button class="btn xs soft" data-act="addmonth">加一个月</button></div>
  <p class="err">${h(er("months") || "")}</p>
  <div class="secs">
   <section><h3>第 1 天</h3><input class="inp" data-cal="one" data-fk="one" value="${h(D.oneText)}" aria-label="故事的第 1 天" placeholder="没有定" ${er("dayOne") ? 'aria-invalid="true"' : ""}><p class="err">${h(er("dayOne") || "")}</p>${d1 && !d1.bad ? `<p class="muted" style="margin:0">第 100 天是 ${h(day(100))}</p>` : ""}</section>
   <section><h3>闰年<button class="btn xs soft" data-act="addleap">加一条</button></h3>${(c.leap || []).map((l, i) => { const [mid, dv] = Object.entries(l.months)[0]; return `<div class="ln2">每 ${N(`leap/${i}/every`, l.every, "几年一闰")} 年，余 ${N(`leap/${i}/offset`, l.offset || 0, "余数")} 的那年，<select class="inp sm" data-cal="leap/${i}/month" data-fk="leap/${i}/month" aria-label="闰哪个月">${c.months.map(m => `<option value="${m.id}" ${m.id === mid ? "selected" : ""}>${h(m.name)}</option>`).join("")}</select>有 ${N(`leap/${i}/days`, dv, "闰年里几天")} 天<button class="btn sq" data-act="calrm" data-p="leap" data-i="${i}" aria-label="去掉这条闰年规则">${ic("x")}</button></div>`; }).join("") || `<p class="muted">没有闰年</p>`}<p class="err">${h(er("leap") || "")}</p></section>
   <section><h3>纪年<button class="btn xs soft" data-act="addera">加一个</button></h3>${c.eras.map((e, i) => `<div class="ln2">${S(`eras/${i}/name`, e.name, "纪名")} 从第 ${N(`eras/${i}/start`, e.start, "从哪一年起", "w5")} 年起<button class="btn sq" data-act="calrm" data-p="eras" data-i="${i}" aria-label="去掉${h(e.name)}">${ic("x")}</button></div>`).join("")}<p class="err">${h(er("eras") || "")}</p></section>
   <section><h3>一天</h3><div class="ln2">${N("hoursPerDay", c.hoursPerDay, "一天几小时")} 小时，每小时 ${N("minutesPerHour", c.minutesPerHour, "一小时几分钟")} 分钟</div><div class="hours" aria-hidden="true">${pr.map(p => p.end > H ? seg(p, p.from, H) + seg(p, 0, p.end - H) : seg(p, p.from, p.end)).join("")}${[...new Set(pr.flatMap(p => [p.from, p.to]).filter(x => x > 0 && x < H))].sort((a, b) => a - b).filter((x, i, a) => !i || x - a[i - 1] > 1).map(x => `<u style="left:${x / H * 100}%">${x}</u>`).join("")}</div>${(c.periods || []).map((p, i) => `<div class="ln2">${S(`periods/${i}/name`, p.name, "时段名")} ${N(`periods/${i}/from`, p.from, "从几时")} 时到 ${N(`periods/${i}/to`, p.to, "到几时")} 时<button class="btn sq" data-act="calrm" data-p="periods" data-i="${i}" aria-label="去掉${h(p.name)}">${ic("x")}</button></div>`).join("")}<button class="btn xs soft" style="margin-top:4px" data-act="addperiod">加一个时段</button><p class="err">${h(er("periods") || er("hoursPerDay") || er("minutesPerHour") || "")}</p></section>
   <section><h3>模糊的话算多久</h3>${Object.entries(D.fuzzy.words).map(([w, v]) => { const full = v.unit === "day" ? 14 : 12, x = v.max ?? full; return `<div class="fz"><span class="q">${h(w)}</span>${N(`fz/${w}/min`, v.min, w + "最少")}<span class="muted">到</span><input class="inp sm w3" inputmode="numeric" placeholder="不限" data-cal="fz/${w}/max" data-fk="fz/${w}/max" aria-label="${w}最多" value="${v.max ?? ""}" ${inv("fuzzy/" + w)}><select class="inp sm" data-cal="fz/${w}/unit" data-fk="fz/${w}/unit" aria-label="${w}的单位">${[["hour", "小时"], ["day", "天"], ["month", "个月"], ["year", "年"]].map(u => `<option value="${u[0]}" ${u[0] === v.unit ? "selected" : ""}>${u[1]}</option>`).join("")}</select><span class="rg" aria-hidden="true"><i style="left:${Math.min(96, v.min / full * 100)}%;width:${Math.max(3, Math.min(100, (x - v.min) / full * 100))}%;${v.max === undefined || v.max === null ? "border-right:0" : ""}"></i></span></div>`; }).join("")}<p class="err">${h(er("fuzzy") || "")}</p></section>
   <section><h3>“约”放宽多少</h3><div class="ln2">${[["year", "年"], ["month", "个月"], ["day", "天"], ["hour", "小时"]].map(u => `${N(`ap/${u[0]}`, D.fuzzy.approx[u[0]], "约，" + u[1])} ${u[1]}`).join("　")}</div></section>
  </div></div></div>`;
}
const perRow = n => { const w = ($("#page")?.clientWidth || 1040) - (auto ? 32 : 396); let r = 1; while (w / Math.ceil(n / r) < 84 && r < 6) r++; return Math.ceil(n / r); };
function setCal(path, v) {
  const D = ui.calDraft, c = D.cal, k = path.split("/"), n = x => /^-?\d+$/.test(String(x).trim()) ? +x : x === "" ? NaN : NaN;
  if (path === "one") D.oneText = v; else if (k[0] === "hoursPerDay" || k[0] === "minutesPerHour") c[k[0]] = n(v); else if (k[0] === "ap") D.fuzzy.approx[k[1]] = n(v) || 0;
  else if (k[0] === "fz") { const w = D.fuzzy.words[k[1]]; if (k[2] === "unit") w.unit = v; else if (k[2] === "max" && v === "") delete w.max; else w[k[2]] = n(v); }
  else if (k[0] === "leap") { const l = c.leap[k[1]]; if (k[2] === "month") { const d = Object.values(l.months)[0]; l.months = { [v]: d }; } else if (k[2] === "days") l.months = { [Object.keys(l.months)[0]]: n(v) }; else l[k[2]] = n(v); }
  else { const o = c[k[0]][k[1]]; o[k[2]] = k[2] === "name" ? v : n(v); }
}

/* ================= 整页 ================= */
function shellHtml() {
  const n = problems(W, ui.line).length, item = (i, t, on, c) => `<div class="it${on ? " on" : ""}">${ic(i)}${t}${c ? `<b class="cnt">${c}</b>` : ""}</div>`, split = ui.narrow && innerWidth > 1180, small = innerWidth < 1180, ch = chapOf(ui.open);
  return `<header class="titlebar"><span class="logo">NeuroBook</span><span class="row" style="gap:5px">${ic("book")}星瑕</span>${small ? "" : `<span class="menus"><span>文件</span><span>编辑</span><span>视图</span><span>帮助</span></span>`}
    <div class="demo"><button class="btn" data-act="demo" data-fk="demo" aria-haspopup="menu">${small ? "" : "样本："}${DEMO[ui.demo][0]}${ic("down")}</button>${small ? "" : `<div class="seg" role="group" aria-label="编辑区宽度"><button data-act="width" data-w="0" aria-pressed="${!ui.narrow}">1440</button><button data-act="width" data-w="1" aria-pressed="${ui.narrow}">600</button></div>`}<button class="btn sq" data-act="theme" data-fk="theme" aria-label="${ui.theme === "light" ? "换成深色" : "换成亮色"}">${ic(ui.theme === "light" ? "moon" : "sun")}</button></div></header>
  <div class="shell" style="${small ? "grid-template-columns:minmax(0,1fr)" : split ? "grid-template-columns:48px minmax(0,1fr) 44px" : ""}">
    ${small ? "" : `<aside class="island side" aria-hidden="true"><div class="acts"><span>${ic("folder")}</span><span class="on">${ic("book")}</span><span>${ic("list")}</span><span>${ic("shelf")}</span><span style="margin-top:auto">${ic("user")}</span><span style="margin-bottom:10px">${ic("gear")}</span></div>${split ? "" : `<div class="nav">${item("net", "因果网")}${item("cols", "章节编排")}${item("clock", "时间轴", true, n)}${item("mark", "伏笔账本")}${item("eye", "谁知道什么")}${item("ask", "待定与约束")}<hr><div class="gr">人物</div>${PEOPLE.map(p => `<div class="tr">${p.name}</div>`).join("")}<div class="gr">组织</div><div class="gr">地点</div><div class="gr">物品与概念</div><div class="gr">剧情线</div><div class="gr">伏笔</div></div>`}</aside>`}
    <main class="editors${split ? " split" : ""}">
      ${split ? `<section class="island group"><div class="tabs" aria-hidden="true"><span class="tab on">${ic("book")}<span class="ell">${ui.open} ${h(ch?.title)}</span></span></div><div class="chapter"><div><h1>${h(ch?.title)}</h1>${Object.values(W.beats).filter(b => b.chapter === ui.open && b.quote).map(b => `<p>${ui.sel === b.id ? `<mark>${h(b.quote)}</mark>` : h(b.quote)}</p>`).join("")}</div></div></section>` : ""}
      <section class="island group"><div class="tabs" aria-hidden="true">${split ? "" : `<span class="tab">${ic("book")}<span class="ell">${ui.open} ${h(ch?.title || "")}</span></span>`}<span class="tab on">${ic("clock")}时间轴</span></div><div class="page" id="page"></div></section>
    </main>
    ${small ? "" : `<aside class="island rbar" aria-hidden="true"><span>${ic("chat")}</span><span>${ic("list")}</span><span>${ic("mark")}</span></aside>`}
  </div>
  <footer class="status"><span>星瑕</span>${n ? `<span class="warn row" style="gap:4px">${ic("warn")}待处理 ${n}</span>` : ""}<span class="grow"></span><span class="row" style="gap:4px">${ic("fork")}故事线：${h(lname(ui.line))}</span></footer>`;
}
const DEMO = { three: ["三条线", "主线、回溯、IF"], before: ["倒回之前", "还没有第二次的清晨"], oldcal: ["改历法之前", "夜月有 37 天"], single: ["只有主线", "没有分叉的作品"] };
function headHtml(nar) {
  if (ui.view === "calendar") return `<header class="head"><button class="btn sq" data-act="calback" data-fk="calback" aria-label="回到时间轴">${ic("left")}</button><b class="serif" style="font-size:22px">历法</b><span class="grow"></span>${W.prev ? `<button class="btn" data-act="calprev">改回上一份</button>` : ""}<div class="seg"><button data-act="json" data-v="0" aria-pressed="${!ui.json}">表单</button><button data-act="json" data-v="1" aria-pressed="${ui.json}">源文字</button></div><button class="btn soft" data-act="tmpl" data-fk="tmpl" aria-haspopup="menu">从模板开始${ic("down")}</button></header>`;
  const s = ui.scope, c = calOf(W.cal), n = problems(W, ui.line).length, P = [[s.d ? "全部" : "全部年代", { d: 0 }]]; if (s.d >= 1) P.push([W.cal.eras.find(e => e.id === s.e)?.name || "全部年份", { ...s, d: 1 }]); if (s.d >= 2) P.push([c.yearShort(s.y), { ...s, d: 2 }]); if (s.d >= 3) P.push([W.cal.months[s.m].name, { ...s, d: 3 }]); if (s.d >= 4) P.push([`${s.day} 日`, { ...s, d: 4 }]);
  const dn = s.d === 4 ? dayNo(range(s)[0]) : null, cur = P.length - 1, f = W.forks.find(x => x.id === ui.line), chl = chapOf(ui.open)?.line, off = chl && chl !== ui.line && W.forks.length, path = P.slice(nar ? Math.max(0, cur - 1) : 0);
  return `<header class="head"><nav class="path" aria-label="刻度">${path.map((p, i) => `<button data-act="zoom" data-to='${JSON.stringify(p[1])}' data-fk="path${i}" ${i === path.length - 1 ? 'aria-current="true"' : ""}>${h(p[0])}</button>`).join("")}${dn && !nar && !off ? `<i>第 ${dn} 天</i>` : ""}</nav>
  <div class="zoom"><button class="btn sq" data-act="zoomout" data-fk="zo" aria-label="缩小一级" ${s.d <= minD() ? "disabled" : ""}><svg class="ic" viewBox="0 0 16 16"><path d="M4 8h8"/></svg></button><span>${LV[s.d]}</span><button class="btn sq" data-act="zoomin" data-fk="zi" aria-label="放大一级" ${s.d >= 4 || !W.cal.periods.length && s.d >= 3 ? "disabled" : ""}><svg class="ic" viewBox="0 0 16 16"><path d="M4 8h8M8 4v8"/></svg></button></div><span class="grow"></span>
  ${off ? `<button class="btn xs warn" data-act="chapmenu" data-fk="chapmenu" aria-haspopup="menu">${nar ? `第 ${ui.open} 章` : `第 ${ui.open} 章讲${chl === "main" ? "主线" : "另一条线"}`}</button>` : ""}
  ${W.forks.length ? `<button class="btn ${f ? "on" : ""}" data-act="lines" data-fk="lines" aria-haspopup="menu" aria-label="看的线：${h(lname(ui.line))}">${ic("fork")}<span class="lb ell" style="max-width:10em">${h(lname(ui.line))}</span></button>` : ""}
  <div class="seg" role="group" aria-label="写法"><button data-act="dayn" data-v="0" aria-pressed="${!ui.dayN}">日期</button><button data-act="dayn" data-v="1" aria-pressed="${ui.dayN}" ${dayOneLo(W) === null ? "disabled title='没有定第 1 天'" : ""}>第 N 天</button></div>
  <button class="btn ${ui.people.length ? "on" : ""}" data-act="people" data-fk="people" aria-haspopup="menu" aria-label="年龄">${ic("user")}<span class="lb">年龄</span></button>
  <button class="btn ${ui.panel?.type === "problems" ? "on" : ""}" data-act="problems" data-fk="problems" aria-label="问题 ${n}">${n ? "" : ic("ok")}<span class="lb">问题</span>${n ? `<span class="cnt">${n}</span>` : ""}</button>
  <button class="btn" data-act="calendar" data-fk="calendar" aria-label="历法">${ic("cal")}<span class="lb">历法</span></button>
  <button class="btn sq" data-act="undo" data-fk="undo" aria-label="撤销" ${undo.length ? "" : "disabled"}>${ic("undo")}</button>${nar ? "" : `<button class="btn sq" data-act="redo" aria-label="重做" ${redo.length ? "" : "disabled"}>${ic("redo")}</button>`}</header>`;
}
let lastKey = "", unfoldNext = false, firstPaint = true;
function render(opt = {}) {
  document.documentElement.dataset.theme = ui.theme;
  const app = $("#app"), old = snapshot(), act = document.activeElement, fk = act?.dataset?.fk, sel = act && "selectionStart" in act && act.type !== "checkbox" && act.type !== "radio" ? [act.selectionStart, act.selectionEnd] : null, scroll = Object.fromEntries($$("[data-scroll]").map(e => [e.dataset.scroll, [e.scrollLeft, e.scrollTop]]));
  app.innerHTML = shellHtml(); const page = $("#page"); auto = page.clientWidth < 760; const nar = auto; page.classList.toggle("narrow", nar);
  page.innerHTML = headHtml(nar) + `<div class="work${ui.panel ? " with" : ""}${ui.view === "calendar" ? " cald" : ""}">${ui.view === "calendar" ? drawCal() : `<div class="stage"></div>`}${drawPanel()}</div>`;
  if (ui.view === "time") {
    const st = $(".stage"), w = st.clientWidth, f = foldHere();
    if (nar) { st.innerHTML = drawNarrow(); placeVbars(); }
    else { st.innerHTML = `<div class="desk" data-scroll="desk" tabindex="-1"></div>${drawSlips()}${drawRail(w)}`; const d = $(".desk"), H = Math.max(300, d.clientHeight - 34); d.innerHTML = f ? drawDay(w, H, f) : drawStrip(w, H); if (d.scrollHeight > d.clientHeight + 2) d.style.overflowY = "auto"; }
  }
  const key = ui.view + skey(ui.scope) + ui.line + nar;
  for (const e of $$("[data-scroll]")) { const s = scroll[e.dataset.scroll]; if (s && (e.dataset.scroll !== "desk" && e.dataset.scroll !== "v" || key === lastKey) && !(e.dataset.scroll === "panel" && opt.top)) { e.scrollLeft = s[0]; e.scrollTop = s[1]; } }
  if (fk) { const e = $(`[data-fk="${CSS.escape(fk)}"]`); if (e) { e.focus({ preventScroll: true }); if (sel && e.setSelectionRange) try { e.setSelectionRange(...sel); } catch {} } }
  if (opt.focus) $(opt.focus)?.focus({ preventScroll: false });
  if (ui.view === "time" && !nar) { if (key !== lastKey || opt.reveal) revealSel(key !== lastKey ? "auto" : "smooth"); pin(); $(".desk").addEventListener("scroll", pin, { passive: true }); if (!firstPaint) animate(old, key); }
  firstPaint = false; lastKey = key; unfoldNext = false;
}
/* 横着滚时，页名和横铺的那句跟着留在看得见的地方，直到自己那一段走完 */
function pin() {
  const d = $(".desk"); if (!d || !$(".strip", d)) return; const s = d.scrollLeft, on = s > 2;
  $$(".leafhd[data-w]", d).forEach(e => { const x = parseFloat(e.style.left), v = on ? Math.max(0, Math.min(s + 10 - x, e.dataset.w - e.offsetWidth - 14)) : 0; e.style.translate = v ? v + "px" : ""; });
  $$(".band .lb", d).forEach(e => { const b = e.parentElement, x = b.offsetLeft + (parseFloat(e.style.marginLeft) || 0), v = on ? Math.max(0, Math.min(s + 12 - x, b.offsetLeft + b.offsetWidth - x - e.offsetWidth - 8)) : 0; e.style.translate = v ? v + "px" : ""; });
}
function placeVbars() { const s = $(".vstrip"); if (!s) return; const top = i => $(`[data-cell="${i}"]`, s); $$(".vbar", s).forEach(b => { const a = top(b.dataset.a), z = top(b.dataset.b); b.style.top = a.offsetTop + 8 + "px"; b.style.height = z.offsetTop + z.offsetHeight - a.offsetTop - 16 + "px"; }); }
function revealSel(behavior) { const d = $(".desk"), e = ui.sel && d && $(`[data-id="${ui.sel}"]`, d); if (!d) return; if (e) { const l = e.offsetLeft + (e.closest(".sheet")?.offsetLeft || 0); if (l < d.scrollLeft + 20 || l + Math.min(e.offsetWidth, 200) > d.scrollLeft + d.clientWidth - 20) d.scrollTo({ left: l - d.clientWidth / 2 + 40, behavior: reduced() ? "auto" : behavior }); } const s = $(".slips"), q = ui.sel && s && $(`[data-id="${ui.sel}"]`, s); if (q) { const r = q.getBoundingClientRect(), z = s.getBoundingClientRect(); if (r.left < z.left || r.right > z.right) s.scrollLeft += r.left - z.left - 40; } }

/* ---------- 动：东西从哪来、到哪去 ---------- */
let lastScope = null;
function snapshot() { const m = new Map(); if (ui.view !== "time") return m; $$("[data-k],[data-fk2]").forEach(e => { const r = e.getBoundingClientRect(); m.set(e.dataset.k || "p:" + e.dataset.fk2, { x: r.x, y: r.y, w: r.width, h: r.height }); }); const d = $(".desk"); if (d) m.set("desk", d.getBoundingClientRect()); return m; }
function animate(old, key) {
  const now = ui.scope, prev = lastScope; lastScope = { ...now, line: ui.line }; const ms = tok("--motion-layout"), base = tok("--motion-base"), ease = tok("--ease-layout"), still = reduced();
  if (key === lastKey && !unfoldNext) { if (still || !old.size) return; $$("[data-k]").forEach(e => { const o = old.get(e.dataset.k), r = e.getBoundingClientRect(); if (o) { const dx = o.x - r.x, dy = o.y - r.y; if (Math.abs(dx) + Math.abs(dy) > 3) e.animate([{ transform: `translate(${dx}px,${dy}px)` }, { transform: "none" }], { duration: ms, easing: ease }); } else e.animate([{ opacity: 0 }, { opacity: 1 }], { duration: base }); }); $$("[data-fk2]").forEach(e => { const o = old.get("p:" + e.dataset.fk2), r = e.getBoundingClientRect(); if (o && (Math.abs(o.x - r.x) > 2 || Math.abs(o.w - r.width) > 2)) e.animate([{ transformOrigin: "0 0", transform: `translateX(${o.x - r.x}px) scaleX(${o.w / r.width})` }, { transformOrigin: "0 0", transform: "none" }], { duration: ms, easing: ease }); }); return; }
  const day = $(".day");
  if (day) { // 先摊开第一遍，再把纸折回去，再写第二遍
    const s1 = $('[data-sheet="1"]'), s2 = $('[data-sheet="2"]'), rb = $("[data-ribbon]");
    if (still) { [s1, rb, s2].forEach(e => e.animate([{ opacity: 0 }, { opacity: 1 }], { duration: base })); return; }
    const sameDay = prev && prev.d === 4 && !unfoldNext; if (!sameDay) s1.animate([{ clipPath: "inset(-20px 100% -20px 0)" }, { clipPath: "inset(-20px -20px -20px 0)" }], { duration: ms, easing: ease });
    const t = sameDay ? 0 : ms * .55; rb.animate([{ clipPath: "inset(0 0 0 100%)" }, { clipPath: "inset(0 0 0 0)" }], { duration: ms * 1.2, delay: t, easing: ease, fill: "backwards" }); s2.animate([{ clipPath: "inset(-20px 100% -20px 0)" }, { clipPath: "inset(-20px -20px -20px 0)" }], { duration: ms, delay: t + ms * .75, easing: ease, fill: "backwards" }); return;
  }
  const strip = $(".strip"); if (!strip || !prev) return;
  if (still) { strip.animate([{ opacity: 0 }, { opacity: 1 }], { duration: base }); return; }
  const desk = $(".desk").getBoundingClientRect(), into = now.d > prev.d, from = into ? parentRect(old, now) : null;
  $$("[data-k],[data-fk2]", $(".stage")).forEach(e => {
    const k = e.dataset.k || "p:" + e.dataset.fk2, r = e.getBoundingClientRect(), o = old.get(k);
    if (o && k[0] !== "p") { e.animate([{ transform: `translate(${o.x - r.x}px,${o.y - r.y}px)` }, { transform: "none" }], { duration: ms, easing: ease }); return; }
    if (e.closest(".slips")) return;
    if (into && from) { const p = (r.x - desk.x) / desk.width, x = from.x + p * from.w; e.animate([{ transformOrigin: "0 0", transform: `translateX(${x - r.x}px) scaleX(${Math.max(.05, from.w / desk.width)})`, opacity: 0 }, { opacity: 1, offset: .35 }, { transformOrigin: "0 0", transform: "none", opacity: 1 }], { duration: ms, easing: ease }); }
    else if (now.d < prev.d) { const me = childCell(prev, now), c = me && $(`[data-fk2="${me}"],.cover[data-k="${me}"]`)?.getBoundingClientRect(), f = c ? desk.width / c.width : 1, x = c ? desk.x + (r.x - c.x) * Math.min(f, 4) : r.x; e.animate([{ transform: `translateX(${x - r.x}px)`, opacity: 0 }, { opacity: 1, offset: .4 }, { transform: "none", opacity: 1 }], { duration: ms, easing: ease }); }
    else e.animate([{ transformOrigin: "0 0", transform: "scaleX(.2)", opacity: 0 }, { transformOrigin: "0 0", transform: "none", opacity: 1 }], { duration: ms, easing: ease });
  });
}
const cellKey = (s, d) => d === 1 ? "e" + s.e : d === 2 ? "y" + s.y : d === 3 ? `m${s.y}.${s.m}` : `d${calOf(W.cal).dayIndex(s.y, s.m, s.day)}`;
const parentRect = (old, s) => { for (let d = s.d; d > 0; d--) { const r = old.get("p:" + cellKey(s, d)) || old.get(cellKey(s, d)); if (r) return r; } return null; };
const childCell = (s, now) => cellKey(s, now.d + 1);
const flash = id => requestAnimationFrame(() => $$(`.stage [data-id="${id}"]`).forEach(e => { if (!e.classList.contains("nd")) e.classList.add("lit"); }));

/* ================= 动作 ================= */
function anchor(id) { const o = (lineOf(W, viewIds(W, ui.line).includes(id) ? ui.line : B(id).line)).at[id]; return o?.state === "ok" && o.anchored ? o : null; }
function focusScope(id, d) { const o = anchor(id); if (o) ui.scope = scopeAt(o.lo, d); }
function select(id, opt = {}) { // 选中不换刻度，除非现在这一屏里没有它
  ui.sel = id; const o = anchor(id); if (o && ui.view === "time") { const [lo, hi] = range(ui.scope); if (o.hi < lo || o.lo > hi) ui.scope = scopeAt(o.lo, Math.min(ui.scope.d, 4)); }
}
function zoomIn() {
  const s = ui.scope; if (s.d >= 4) return; const G = build(s), pick = [ui.sel, ...Object.values(W.beats).filter(b => b.chapter === ui.open).map(b => b.id)].map(i => i && anchor(i)).find(o => o && o.hi >= G.lo && o.lo <= G.hi);
  if (pick) ui.scope = scopeAt(Math.max(pick.lo, G.lo), s.d + 1); else { const c = G.cells.filter(c => c.to).sort((a, b) => b.n - a.n)[0]; if (!c) return; ui.scope = c.to; } render();
}
function zoomOut() { if (ui.scope.d <= minD()) return; ui.scope = { ...ui.scope, d: ui.scope.d - 1 }; render(); }
function switchLine(id) {
  if (id === ui.line && ui.panel?.type !== "line") { if (id !== "main") { ui.panel = { type: "line", id }; render({ top: 1 }); } return; }
  const was = ui.sel; ui.line = id; const v = viewIds(W, id); let msg = `在看「${lname(id)}」`;
  if (was && !v.includes(was)) { const src = viewIds(W, B(was).line), i = src.indexOf(was); ui.sel = src.slice(0, i).reverse().find(x => v.includes(x)) || null; msg = `「${short(was)}」不在「${lname(id)}」里`; }
  const f = W.forks.find(x => x.id === id); ui.panel = f ? { type: "line", id } : ui.panel?.type === "problems" ? { type: "problems" } : null;
  if (f) { const o = anchor(W.order[id].find(x => anchor(x)) || f.cut); const [lo, hi] = range(ui.scope); if (o && (o.hi < lo || o.lo > hi)) ui.scope = scopeAt(o.lo, ui.scope.d); }
  toast(msg); render({ top: 1 });
}
const A = {
  theme() { ui.theme = ui.theme === "light" ? "dark" : "light"; render(); }, width(e) { ui.narrow = e.w === "1"; render(); },
  demo(e, el) { menu(el, Object.entries(DEMO).map(([k, v]) => ({ t: v[0], r: v[1], on: ui.demo === k, f() { ui.demo = k; load(k); undo = []; redo = []; Object.assign(ui, { line: "main", sel: null, panel: null, view: "time", scope: { d: 2, e: "xing", y: 621 } }); render(); } }))); },
  zoom(e) { ui.scope = JSON.parse(e.to); render(); }, zoomin: zoomIn, zoomout: zoomOut,
  dayn(e) { ui.dayN = e.v === "1"; render(); },
  beat(e) { const same = ui.panel?.type === "beat" && ui.panel.id === e.id; select(e.id); ui.panel = { type: "beat", id: e.id }; render({ top: !same }); },
  reveal(e) { const id = e.id; if (!viewIds(W, ui.line).includes(id)) { ui.line = B(id).line; } select(id); render({ reveal: 1 }); flash(id); },
  rail(e) { if (!viewIds(W, ui.line).includes(e.id)) ui.line = e.line; select(e.id); ui.panel = { type: "beat", id: e.id }; render({ top: 1, reveal: 1 }); },
  close() { const p = ui.panel; ui.panel = null; render(); const b = p && (p.id ? $(`.stage [data-id="${p.id}"]`) : $(`[data-fk="${p.type}"]`)); b?.focus({ preventScroll: true }); },
  undo: doUndo, redo: doRedo,
  problems() { ui.panel = ui.panel?.type === "problems" ? null : { type: "problems" }; render({ top: 1 }); if (ui.panel) showProblem(problems(W, ui.line)[0]); },
  problem(e) { const x = problems(W, ui.line).find(q => q.key === e.key); ui.panel = { type: "problems", key: ui.panel?.type === "problems" && ui.panel.key === e.key ? "" : e.key }; render(); if (ui.panel.key) showProblem(x); },
  addtime() { ui.panel.form = newForm(ui.panel.id); render({ focus: '[data-fk="ctext"]' }); }, editst(e) { const id = e.id || ui.panel.id; ui.panel.form = newForm(id, +e.k); render({ focus: '[data-composer] input,[data-composer] select' }); $('[data-fk="ctext"]')?.select(); },
  cancelform() { ui.panel.form = null; render(); }, mode(e) { const F = form(); if (e.m === "form") { const c = candidates(F)[0]; if (c) { F.f = fieldsOf(c.statement); if (c.statement.of) F.ref = c.statement.of; } else if (F.text.trim()) F.f.kind = "quote"; } F.mode = e.m; render(); }, pick(e) { form().pick = +e.i; refreshComposer(); },
  saveform() { const F = form(), c = candidates(F), s = c[Math.min(F.pick, c.length - 1)]?.statement || { kind: "quote", quote: F.text.trim(), basis: F.base?.basis || { kind: "author" } }, was = problems(W, ui.line), w2 = applyForm(F, s); commit("", w => { w.beats = w2.beats; }); const now = problems(W, ui.line), solvedN = was.filter(x => !now.some(y => y.key === x.key)).length, more = now.filter(x => !was.some(y => y.key === x.key)).length; ui.panel.form = null; if (ui.panel.type === "problems") ui.panel.key = undefined; ui.sel = F.id; const o = anchor(F.id); toast((o ? `「${short(F.id)}」在 ${dayNText(o.lo, o.hi) || dateText(o.lo, o.hi)}` : `「${short(F.id)}」存下了原话`) + (solvedN ? `，解开 ${solvedN} 条` : "") + (more ? `，新出现 ${more} 条` : ""), "撤销", doUndo); if (o) { const [lo, hi] = range(ui.scope); if (o.hi < lo || o.lo > hi) ui.scope = scopeAt(o.lo, Math.min(ui.scope.d, 3)); } render({ reveal: 1 }); flash(F.id); },
  quoteonly(e) { commit("只留了原话", w => { const a = B(e.id).when.slice(), s = a[e.k]; a[e.k] = { kind: "quote", quote: s.quote, basis: s.basis }; setWhen(w, e.id, a); }); render(); }, delst(e) { commit("去掉了一条说法", w => setWhen(w, e.id, B(e.id).when.filter((_, i) => i !== +e.k))); render(); },
  reorder(e) { commit("按时间挪好了先后", w => { const id = e.id, line = B(id).line, arr = w.order[line].filter(x => x !== id), V = L(), o = V.at[id]; let i = arr.findIndex(x => V.at[x]?.state === "ok" && V.at[x].anchored && V.at[x].lo > o.hi); if (i < 0) i = arr.length; arr.splice(i, 0, id); w.order[line] = arr; }); ui.sel = e.id; render({ reveal: 1 }); flash(e.id); },
  people(e, el) { menu(el, PEOPLE.map(p => { const V = L(), b = V.view.filter(x => x.when.some(s => s.kind === "birth" && s.who === p.id)).length, dis = V.view.some(x => { const a = T.ageAt(p.id, x, V.view, V.at, V.cal); return a.disagree; }); return { t: p.name, check: ui.people.includes(p.id), r: b > 1 ? "有两条出生" : dis ? "说法不一致" : b ? "" : "没写出生", f() { ui.people = ui.people.includes(p.id) ? ui.people.filter(x => x !== p.id) : PEOPLE.map(x => x.id).filter(x => x === p.id || ui.people.includes(x)); render(); }, keep: true }; }), "看谁的年龄"); },
  age(e) { ui.panel = { type: "age", id: e.id }; render({ top: 1 }); }, onebirth(e) { commit("出生以这条为准", w => Object.values(W.beats).forEach(b => { if (b.id !== e.id && b.when.some(s => s.kind === "birth" && s.who === e.who)) setWhen(w, b.id, b.when.filter(s => !(s.kind === "birth" && s.who === e.who))); })); render(); },
  addbirth() { ui.panel.birth = true; render({ focus: '[data-fk="birth"]' }); },
  savebirth() { const p = ui.panel, s = T.read(p.text || "", { cal: calOf(W.cal), fuzzy: W.fuzzy, dayOne: W.dayOne })[0]?.statement; if (!s) { p.err = "读不出是哪一年"; render(); return; } const id = "n" + (W.seq + 1); commit(`写上了${person(p.id)}出生`, w => { w.seq = W.seq + 1; w.beats[id] = { id, line: "main", text: `${person(p.id)}出生`, cast: [p.id], when: [{ kind: "birth", who: p.id, basis: { kind: "author" } }, s], written: true, chapter: null, certainty: "decided", causedBy: [] }; const V = lineOf(W, "main"), r = calOf(W.cal).dateRange(s, W.fuzzy); let i = W.order.main.findIndex(x => V.at[x].state === "ok" && V.at[x].anchored && V.at[x].lo > r.hi); w.order.main = [...W.order.main]; w.order.main.splice(i < 0 ? w.order.main.length : i, 0, id); }); render(); },
  lines(e, el) { menu(el, [{ t: "主线", on: ui.line === "main", f: () => switchLine("main") }, ...W.forks.map(f => ({ t: f.name, r: KIND[f.type], on: ui.line === f.id, f: () => switchLine(f.id) }))]); },
  line(e) { switchLine(e.id); }, day(e) { const f = W.forks.find(x => x.id === e.line); ui.sel = null; focusScope(f.cut, 4); unfoldNext = true; ui.panel = { type: "line", id: f.id }; render({ top: 1 }); },
  chapmenu(e, el) { const c = chapOf(ui.open); menu(el, [{ t: `换到「${lname(c.line)}」`, f: () => switchLine(c.line) }, { t: `让第 ${c.id} 章改讲「${lname(ui.line)}」`, f() { commit(`第 ${c.id} 章改讲「${lname(ui.line)}」`, w => w.chapters = w.chapters.map(x => x.id === c.id ? { ...x, line: ui.line } : x)); render(); } }]); },
  newchap(e) { const id = String(Math.max(...W.chapters.map(c => +c.id)) + 1); commit(`新建了第 ${id} 章`, w => w.chapters.push({ id, title: W.forks.find(f => f.id === e.id).name, line: e.id })); render(); },
  fork(e) { startFork(ui.panel.id, e.type); unfoldNext = true; render({ top: 1 }); }, forktype(e) { ui.panel.form.type = e.t; render(); }, morecut() { ui.panel.more = true; render(); }, savefork: saveFork,
  editfork(e) { const f = W.forks.find(x => x.id === e.id); ui.panel = { type: "fork", edit: true, form: { ...clone(f), copy: [] } }; render({ top: 1, focus: f.type === "rollback" ? '[data-fk="fork.min"]' : '[data-fk="fork.name"]' }); },
  go(e) { const b = B(ui.panel.id); if (e.to === "正文") { ui.open = b.chapter; toast(`打开了第 ${b.chapter} 章`); render(); } else toast(`在${e.to}里选中了「${short(b)}」`); },
  calendar() { openCal(); render({ top: 1 }); }, calback() { ui.view = "time"; ui.calDraft = null; ui.panel = null; clampScope(); render({ focus: '[data-fk="calendar"]' }); },
  calreset() { openCal(); render(); }, json(e) { ui.json = e.v === "1"; ui.jsonText = null; ui.jsonErr = ""; render(); }, allbad() { ui.allBad = true; render(); },
  mdays(e) { const m = ui.calDraft.cal.months[e.i]; m.days = Math.max(0, (m.days || 0) + +e.d); render(); },
  monmenu(e, el) { const c = ui.calDraft.cal, i = +e.i, m = c.months[i], n = Object.values(W.beats).filter(b => b.when.some(s => s.month === m.id)).length, mv = d => { c.months.splice(i, 1); c.months.splice(i + d, 0, m); render(); }; menu(el, [i > 0 && { t: "往前挪", f: () => mv(-1) }, i < c.months.length - 1 && { t: "往后挪", f: () => mv(1) }, c.months.length > 1 && { t: "删掉", r: n ? `${n} 拍在用` : "没有在用", bad: true, f() { c.months.splice(i, 1); c.leap = c.leap.filter(l => !l.months[m.id]); render(); } }].filter(Boolean)); },
  addmonth() { const c = ui.calDraft.cal, id = "m" + Date.now().toString(36); c.months.push({ id, name: "新月", days: c.months.at(-1).days || 30 }); render({ focus: `[data-fk="months/${c.months.length - 1}/name"]` }); }, addleap() { const c = ui.calDraft.cal, m = c.months.at(-1); (c.leap ||= []).push({ every: 4, offset: 0, months: { [m.id]: m.days + 1 } }); render(); }, addera() { const c = ui.calDraft.cal; c.eras.push({ id: "e" + Date.now().toString(36), name: "新纪", start: (Math.max(0, ...c.eras.map(e => e.start)) || 0) + 100 }); render(); }, addperiod() { ui.calDraft.cal.periods.push({ id: "p" + Date.now().toString(36), name: "新时段", from: 0, to: 1 }); render(); }, calrm(e) { ui.calDraft.cal[e.p].splice(+e.i, 1); render(); },
  tmpl(e, el) { menu(el, Object.keys(TEMPL).map(k => ({ t: k, r: `${TEMPL[k]().cal.months.length} 个月`, f() { const D = ui.calDraft; D.cal = TEMPL[k]().cal; ui.allBad = false; if (D.oneText && draftProblems(D).some(p => p[0] === "dayOne")) { D.lostOne = D.oneText; D.oneText = ""; D.dayOne = null; } toast(`换成了${k}，还没存`); render(); } }))); },
  calprev() { const p = W.prev; ui.calDraft = { cal: clone(p.cal), dayOne: clone(p.dayOne), fuzzy: clone(p.fuzzy), oneText: oneText(p.dayOne, p.cal) }; render(); },
  calsave() { const D = ui.calDraft, old = W; W = { ...W, cal: { ...D.cal, version: (W.cal.version || 1) + 1 }, dayOne: D.dayOne, fuzzy: D.fuzzy, prev: { cal: W.cal, dayOne: W.dayOne, fuzzy: W.fuzzy } }; undo = undo.map(w => ({ ...w, cal: W.cal, dayOne: W.dayOne, fuzzy: W.fuzzy, prev: W.prev })); redo = []; ui.view = "time"; ui.calDraft = null; ui.panel = null; clampScope(); toast("历法存好了", "改回上一份", () => { const cur = W; W = { ...W, cal: old.cal, dayOne: old.dayOne, fuzzy: old.fuzzy, prev: { cal: cur.cal, dayOne: cur.dayOne, fuzzy: cur.fuzzy } }; clampScope(); toast("改回了上一份历法"); render(); }); render(); }
};
function showProblem(x) { if (!x) return; const ids = x.beats.filter(i => anchor(i)); ui.sel = x.kind === "mismatch" ? x.m.change : x.kind === "invalid" ? x.i.change : x.kind === "conflict" ? null : x.f.cut; if (ids.length) { const os = ids.map(anchor), lo = Math.min(...os.map(o => o.lo)), [a, b] = range(ui.scope); if (os.some(o => o.hi < a || o.lo > b)) ui.scope = scopeAt(lo, 2); } render({ reveal: 1 }); x.beats.forEach(flash); }

let popOwner = null;
function menu(el, items, title) {
  const p = $("#pop"), key = el.dataset.fk; if (!p.hidden && popOwner === key) { closePop(); return; } popOwner = key;
  const draw = its => { p.innerHTML = its.map((m, i) => `<button class="mi" role="${m.check !== undefined ? "menuitemcheckbox" : "menuitem"}" ${m.check !== undefined ? `aria-checked="${m.check}"` : ""} data-i="${i}" style="${m.bad ? "color:var(--status-danger)" : ""}"><span style="width:16px;flex:none">${m.on || m.check ? ic("ok") : ""}</span>${h(m.t)}<span class="r">${h(m.r || "")}</span></button>`).join(""); };
  draw(items); p.hidden = false; const r = el.getBoundingClientRect(); p.style.left = Math.max(8, Math.min(r.left, innerWidth - p.offsetWidth - 12)) + "px"; p.style.top = Math.min(r.bottom + 6, innerHeight - p.offsetHeight - 8) + "px";
  p.onclick = ev => { const b = ev.target.closest(".mi"); if (!b) return; const m = items[b.dataset.i]; if (m.keep) { m.f(); m.check = !m.check; draw(items); $$(".mi", p)[b.dataset.i].focus(); } else { closePop(); m.f(); } };
  $(".mi", p)?.focus({ preventScroll: true });
}
function closePop() { const p = $("#pop"); if (p.hidden) return; p.hidden = true; const o = popOwner; popOwner = null; $(`[data-fk="${o}"]`)?.focus({ preventScroll: true }); }

document.addEventListener("click", e => { const b = e.target.closest("[data-act]"); if (!e.composedPath().includes($("#pop")) && !$("#pop").hidden && b?.dataset.fk !== popOwner) { $("#pop").hidden = true; popOwner = null; } if (!b || b.disabled) return; A[b.dataset.act]?.(b.dataset, b); });
document.addEventListener("input", e => {
  const t = e.target, k = t.dataset.form, c = t.dataset.cal;
  if (c) { setCal(c, t.value); render(); return; } if (!k) return;
  if (k === "json") { ui.jsonText = t.value; try { const v = JSON.parse(t.value); if (!Array.isArray(v.months) || !Array.isArray(v.eras) || !Array.isArray(v.periods)) throw new Error("缺月、纪年或时段"); ui.calDraft.cal = v; ui.jsonErr = ""; } catch (x) { ui.jsonErr = "这段文字还读不成历法：" + x.message; } render(); return; }
  if (k === "birth") { ui.panel.text = t.value; return; }
  if (k.startsWith("fork.")) { const F = ui.panel.form, f = k.slice(5), arr = (a, v, on) => on ? [...a, v] : a.filter(x => x !== v); if (f === "carry" || f === "copy") F[f] = arr(F[f], t.value, t.checked); else if (f === "min" || f === "max") F.back = { ...F.back, [f]: t.value === "" ? NaN : +t.value }; else if (f === "unit") F.back = { ...F.back, unit: t.value }; else { F[f] = t.value; if (f === "cut" && F.type === "rollback" && !ui.panel.edit) { const auto = F.name === ui.panel.auto || !ui.panel.named; F.back = guessBack(F); if (auto) F.name = guessName(F); focusScope(F.cut, 4); } if (f === "name") ui.panel.named = true; if (f === "who" && t.value !== "e1") F.carry = F.carry.filter(x => x !== "panel.裂纹"); } render(); return; }
  const F = form(); if (!F) return; if (k === "text") { F.text = t.value; F.pick = 0; } else if (k === "ref") F.ref = t.value; else F.f[k.slice(2)] = t.type === "checkbox" ? t.checked : t.value;
  if (k === "f.kind" || k === "f.unit") render(); else refreshComposer();
});
document.addEventListener("keydown", e => {
  const typing = /INPUT|TEXTAREA|SELECT/.test(e.target.tagName), pop = $("#pop");
  if (!pop.hidden) { if (e.key === "Escape") { closePop(); e.preventDefault(); return; } if (e.key === "ArrowDown" || e.key === "ArrowUp") { const a = $$(".mi", pop), i = a.indexOf(document.activeElement); a[(i + (e.key === "ArrowDown" ? 1 : a.length - 1)) % a.length].focus(); e.preventDefault(); return; } return; }
  if (e.key === "Enter" && e.target.dataset?.form === "text" && !e.isComposing) { $('[data-act="saveform"]:not(:disabled)')?.click(); return; }
  if (e.key === "Escape") { if (form()) A.cancelform(); else if (ui.view === "calendar") { if (!calDirty(ui.calDraft)) A.calback(); } else if (ui.panel) A.close(); return; }
  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "z" && !typing) { e.preventDefault(); e.shiftKey ? doRedo() : doUndo(); return; }
  if (typing || ui.view !== "time" || e.ctrlKey || e.metaKey || e.altKey) return;
  if (e.key === "+" || e.key === "=") zoomIn(); else if (e.key === "-") zoomOut();
  else if (e.key === "ArrowRight" || e.key === "ArrowLeft") { const v = viewIds(W, ui.line), i = v.indexOf(ui.sel ?? Object.values(W.beats).find(b => b.chapter === ui.open)?.id), n = v[Math.max(0, Math.min(v.length - 1, i + (ui.sel ? (e.key === "ArrowRight" ? 1 : -1) : 0)))]; if (n) { select(n); if (ui.panel?.type === "beat") ui.panel = { type: "beat", id: n }; render({ reveal: 1 }); $(`.stage [data-fk="b${n}"]`)?.focus({ preventScroll: true }); } e.preventDefault(); }
});
let wheelAt = 0; document.addEventListener("wheel", e => { const d = e.target.closest?.(".desk,.vdesk,.slips"); if (!d) return; if (e.ctrlKey) { e.preventDefault(); if (e.timeStamp - wheelAt < 350) return; wheelAt = e.timeStamp; const leaf = document.elementsFromPoint(e.clientX, e.clientY).find(x => x.dataset?.fk2); if (e.deltaY < 0) { const c = leaf && build(ui.scope).cells.find(c => c.key === leaf.dataset.fk2); if (c?.to) { ui.scope = c.to; render(); } else zoomIn(); } else zoomOut(); return; } if (!d.classList.contains("vdesk") && !e.shiftKey && Math.abs(e.deltaY) > Math.abs(e.deltaX) && d.scrollWidth > d.clientWidth && d.scrollHeight <= d.clientHeight + 2) { d.scrollLeft += e.deltaY; e.preventDefault(); } }, { passive: false });
let rz; addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(() => { firstPaint = true; render(); }, 60); });
load("three"); lastScope = { ...ui.scope }; render();
