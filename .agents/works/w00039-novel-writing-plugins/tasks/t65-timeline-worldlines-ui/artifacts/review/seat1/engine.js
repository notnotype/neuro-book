/* 故事时间的小引擎：历法换算、由说法求范围、找打架的一圈、年龄、读中文时间。
   只服务这份原型；与 SAMPLE 里产品内核算出的数逐项对过（见 notes.md）。 */
(function (root) {
"use strict";
const DAY = c => c.hoursPerDay * c.minutesPerHour;
const mod = (a, b) => ((a % b) + b) % b;

/* ---------- 历法 ---------- */
class Calendar {
  constructor(def) { this.def = def; this.day = DAY(def); this.cache = new Map(); this.starts = new Map(); this.spans = new Map(); }
  monthDays(y) {
    const key = this.def.leap?.length ? this.def.leap.map(r => mod(y, r.every) === (r.offset || 0) ? 1 : 0).join("") : "";
    let v = this.cache.get(key);
    if (!v) {
      v = this.def.months.map(m => m.days);
      (this.def.leap || []).forEach((r, i) => { if (key[i] === "1") for (const [id, d] of Object.entries(r.months)) { const k = this.def.months.findIndex(m => m.id === id); if (k >= 0) v[k] = d; } });
      this.cache.set(key, v);
    }
    return v;
  }
  isLeap(y) { const a = this.monthDays(y); return this.def.months.some((m, i) => a[i] !== m.days); }
  yearDays(y) { return this.monthDays(y).reduce((a, b) => a + b, 0); }
  yearStart(y) { // 第 0 年第一天是第 0 天
    if (this.starts.has(y)) return this.starts.get(y);
    let base = 0, from = 0;
    const cyc = this.cycle();
    if (y > cyc) { if (this.cycDays === undefined) { let s = 0; for (let i = 0; i < cyc; i++) s += this.yearDays(i); this.cycDays = s; } const n = Math.floor(y / cyc); base = n * this.cycDays; from = n * cyc; }
    for (let i = from; i < y; i++) base += this.yearDays(i);
    this.starts.set(y, base); return base;
  }
  cycle() { const g = (a, b) => b ? g(b, a % b) : a; return (this.def.leap || []).reduce((a, r) => a / g(a, r.every) * r.every, 1) || 1; }
  dayIndex(y, m, d) { const md = this.monthDays(y); let s = this.yearStart(y); for (let i = 0; i < m; i++) s += md[i]; return s + d - 1; }
  parts(t) {
    const di = Math.floor(t / this.day);
    let y = Math.max(0, Math.floor(di * this.cycle() / Math.max(1, this.yearStart(this.cycle())))); // 按平均年长估，再往两头修
    while (y > 0 && this.yearStart(y) > di) y--;
    while (this.yearStart(y + 1) <= di) y++;
    let r = di - this.yearStart(y), m = 0; const md = this.monthDays(y);
    while (m < md.length - 1 && r >= md[m]) { r -= md[m]; m++; }
    return { y, m, d: r + 1, min: t - di * this.day, di };
  }
  era(y) { let e = null; for (const x of [...this.def.eras].sort((a, b) => a.start - b.start)) if (x.start <= y) e = x; return e; }
  yearName(y) { const e = this.era(y); return e ? `${e.name}${y - e.start + 1}年` : `${y}年`; }
  yearShort(y) { const e = this.era(y); return `${e ? y - e.start + 1 : y}年`; }
  absYear(s) { if (!s.era) return this.def.eras.length === 1 || !this.def.eras.length ? s.year + ((this.def.eras[0]?.start || 1) - 1) : s.year; const e = this.def.eras.find(x => x.id === s.era); return e ? e.start + s.year - 1 : null; }
  periodAt(min) { const h = min / this.def.minutesPerHour; return (this.def.periods || []).find(p => p.from < p.to ? h >= p.from && h < p.to : h >= p.from || h < p.to); }
  /* 一条日期说法 → 范围；不成立时给原因 */
  dateRange(s, fuzzy) {
    if (s.era && !this.def.eras.some(e => e.id === s.era)) return { bad: "era-missing" };
    const y = this.absYear(s); let lo, hi;
    if (s.month === undefined) { lo = this.yearStart(y) * this.day; hi = this.yearStart(y + 1) * this.day - 1; if (s.approx) { const a = fuzzy.approx.year; lo = this.yearStart(y - a) * this.day; hi = this.yearStart(y + 1 + a) * this.day - 1; } return { lo, hi }; }
    const mi = this.def.months.findIndex(m => m.id === s.month);
    if (mi < 0) return { bad: "month-missing" };
    const md = this.monthDays(y);
    if (s.day === undefined) {
      const n = this.def.months.length, a = s.approx ? fuzzy.approx.month : 0, p = y * n + mi - a, q = y * n + mi + a + 1;
      return { lo: this.dayIndex(Math.floor(p / n), mod(p, n), 1) * this.day, hi: this.dayIndex(Math.floor(q / n), mod(q, n), 1) * this.day - 1 };
    }
    if (s.day > md[mi]) return { bad: "day-out-of-range", max: md[mi], year: y, month: mi };
    const d0 = this.dayIndex(y, mi, s.day) * this.day;
    if (s.period === undefined) { const a = s.approx ? fuzzy.approx.day * this.day : 0; return { lo: d0 - a, hi: d0 + this.day - 1 + a }; }
    const p = (this.def.periods || []).find(x => x.id === s.period); if (!p) return { bad: "period-missing" };
    const h = this.def.minutesPerHour, a = s.approx ? fuzzy.approx.hour * h : 0;
    lo = d0 + p.from * h; hi = d0 + (p.to <= p.from ? p.to + this.def.hoursPerDay : p.to) * h - 1;
    return { lo: lo - a, hi: hi + a };
  }
  /* n 个月、n 年最短最长各多少天：滑动窗口数一整个闰年周期 */
  span(n, unit, pick) {
    const key = n + unit + pick; if (this.spans.has(key)) return this.spans.get(key);
    const cyc = Math.max(this.cycle(), 1), seq = [], wrap = unit === "year" ? n : Math.ceil(n / this.def.months.length) + 1;
    for (let y = 0; y < cyc + wrap; y++) unit === "year" ? seq.push(this.yearDays(y)) : seq.push(...this.monthDays(y));
    let s = 0, best = null;
    for (let i = 0; i < seq.length; i++) { s += seq[i]; if (i >= n) s -= seq[i - n]; if (i >= n - 1) best = best === null ? s : pick === "min" ? Math.min(best, s) : Math.max(best, s); }
    const r = n === 0 ? 0 : best; this.spans.set(key, r); return r;
  }
  gap(g, fuzzy) { // → 分钟的 [min, max]
    if (g.word) { const w = fuzzy.words[g.word]; if (!w) return null; g = w; }
    const h = this.def.minutesPerHour, f = (n, pick) => g.unit === "minute" ? n : g.unit === "hour" ? n * h : g.unit === "day" ? n * this.day : this.span(n, g.unit, pick) * this.day;
    return [f(g.min, "min"), g.max === undefined || g.max === null ? Infinity : f(g.max, "max")];
  }
}

/* ---------- 求解 ---------- */
const REL = { after: 1, before: 1 };
function solve(view, cal, fuzzy) {
  const ids = view.map(b => b.id), idx = new Set(ids), out = {}, invalid = [], parent = {};
  const find = x => parent[x] === x ? x : (parent[x] = find(parent[x]));
  ids.forEach(i => parent[i] = i);
  const st = [];
  for (const b of view) b.when.forEach((s, k) => {
    const sid = b.id + "#" + k;
    if (s.kind === "date") { const r = cal.dateRange(s, fuzzy); if (r.bad) invalid.push({ change: b.id, k, s, ...r }); else st.push({ sid, b: b.id, k, s, abs: [r.lo, r.hi] }); }
    else if (REL[s.kind]) {
      const g = cal.gap(s.gap, fuzzy);
      if (!g) { invalid.push({ change: b.id, k, s, bad: "word-missing" }); return; }
      if (!idx.has(s.of)) return;
      st.push({ sid, b: b.id, k, s, of: s.of, d: s.kind === "after" ? g : [-g[1], -g[0]] }); parent[find(b.id)] = find(s.of);
    }
  });
  const groups = {}; ids.forEach(i => (groups[find(i)] ||= []).push(i));
  const conflicts = [];
  for (const g of Object.values(groups)) {
    const ss = st.filter(s => g.includes(s.b));
    if (!ss.length) { g.forEach(i => out[i] = { state: "unconstrained" }); continue; }
    const r = relax(g, ss);
    if (r.bad) {
      let core = ss.slice(); for (const s of ss) { const t = core.filter(x => x !== s); if (relax(g, t).bad) core = t; }
      conflicts.push({ core, group: g }); g.forEach(i => out[i] = { state: "conflict" }); continue;
    }
    const anchored = ss.some(s => s.abs), base = g[0];
    g.forEach(i => {
      const o = anchored ? "0" : base;
      const lo = -r.d(i, o), hi = r.d(o, i);
      out[i] = { state: "ok", anchored, lo, hi, base, loBy: r.path(i, o), hiBy: r.path(o, i) };
    });
  }
  for (const b of view) { const l = b.when.find(s => s.kind === "lasts"), o = out[b.id]; if (l && o.state === "ok") { const g = cal.gap(l.lasts, fuzzy); if (g) o.end = { lo: o.lo + g[0], hi: o.hi + g[1] }; } }
  return { at: out, invalid, conflicts };
}
function relax(nodes, ss) { // 差分约束，全对最短路；组都很小
  const N = ["0", ...nodes], n = N.length, at = new Map(N.map((x, i) => [x, i]));
  const D = Array.from({ length: n }, (_, i) => N.map((_, j) => i === j ? 0 : Infinity)), P = Array.from({ length: n }, () => N.map(() => []));
  const put = (a, b, w, s) => { const i = at.get(a), j = at.get(b); if (w < D[i][j]) { D[i][j] = w; P[i][j] = [s.sid]; } };
  for (const s of ss) if (s.abs) { put("0", s.b, s.abs[1], s); put(s.b, "0", -s.abs[0], s); } else { put(s.of, s.b, s.d[1], s); put(s.b, s.of, -s.d[0], s); }
  for (let k = 0; k < n; k++) for (let i = 0; i < n; i++) if (D[i][k] < Infinity) for (let j = 0; j < n; j++) { const w = D[i][k] + D[k][j]; if (w < D[i][j]) { D[i][j] = w; P[i][j] = [...P[i][k], ...P[k][j]]; if (i === j) return { bad: true }; } }
  return { bad: false, d: (a, b) => D[at.get(a)][at.get(b)], path: (a, b) => [...new Set(P[at.get(a)][at.get(b)])] };
}
/* 先后与时间对不上：排在前面的一定更晚。按牵连最多的那一拍归成一条 */
function mismatches(view, at) {
  const ok = view.filter(b => at[b.id].state === "ok" && at[b.id].anchored), pairs = [];
  for (let i = 0; i < ok.length; i++) for (let j = i + 1; j < ok.length; j++) if (at[ok[i].id].lo > at[ok[j].id].hi) pairs.push([ok[i].id, ok[j].id]);
  const out = []; let left = pairs;
  while (left.length) {
    const n = {}; left.forEach(p => p.forEach(x => n[x] = (n[x] || 0) + 1));
    const order = view.map(b => b.id), who = Object.keys(n).sort((a, b) => n[b] - n[a] || order.indexOf(b) - order.indexOf(a))[0];
    out.push({ change: who, partners: left.filter(p => p.includes(who)).map(p => p[0] === who ? p[1] : p[0]), late: left.some(p => p[0] === who) });
    left = left.filter(p => !p.includes(who));
  }
  return out;
}

/* ---------- 年龄 ---------- */
function ageAt(who, beat, view, at, cal) {
  const o = at[beat.id];
  if (o.state === "conflict") return { text: "不可确定", kind: "conflict" };
  const said = beat.when.filter(s => s.kind === "age" && s.who === who), births = view.filter(b => b.when.some(s => s.kind === "birth" && s.who === who));
  if (births.length > 1) return { text: "不知道", kind: "unknown", reason: "birth-ambiguous", births: births.map(b => b.id) };
  let r = null;
  if (births.length && o.state === "ok" && o.anchored) {
    const b = at[births[0].id];
    if (b.state === "ok" && b.anchored) {
      if (o.hi < b.lo) return { text: "尚未出生", kind: "unborn" };
      const y = (t, u) => { const p = cal.parts(t), q = cal.parts(u); return p.y - q.y - (p.m < q.m || (p.m === q.m && p.d < q.d) ? 1 : 0); };
      r = [Math.max(0, y(o.lo, b.hi)), y(o.hi, b.lo)];
    }
  }
  if (said.length) {
    const lo = Math.max(...said.map(s => s.years.min)), hi = Math.min(...said.map(s => s.years.max ?? 999));
    if (lo > hi || (r && (r[0] > hi || r[1] < lo))) { const all = said.flatMap(s => [s.years.min, s.years.max]).concat(r || []); return { min: Math.min(...all), max: Math.max(...all), text: `${Math.min(...all)} 到 ${Math.max(...all)} 岁`, kind: "years", disagree: true, said }; }
    if (!r) r = [lo, hi];
  }
  if (!r) return { text: "不知道", kind: "unknown", reason: births.length ? undefined : "no-birth" };
  return { min: r[0], max: r[1], kind: "years", text: r[0] === r[1] ? `${r[0]} 岁` : `${r[0]} 到 ${r[1]} 岁` };
}

/* ---------- 读中文时间 ---------- */
const CN = { 零: 0, 〇: 0, 一: 1, 二: 2, 两: 2, 三: 3, 四: 4, 五: 5, 六: 6, 七: 7, 八: 8, 九: 9 };
function num(t) {
  if (/^\d+$/.test(t)) return +t;
  let total = 0, cur = 0, seen = false;
  for (const c of t) { if (c in CN) { cur = CN[c]; seen = true; } else if (c === "十") { total += (cur || 1) * 10; cur = 0; seen = true; } else if (c === "百") { total += (cur || 1) * 100; cur = 0; seen = true; } else return null; }
  return seen ? total + cur : null;
}
const NUM = "([\\d零〇一二两三四五六七八九十百]+)";
const UNIT = { 年: "year", 个月: "month", 月: "month", 天: "day", 日: "day", 周: "week", 个星期: "week", 星期: "week", 小时: "hour", 个小时: "hour", 分钟: "minute" };
function duration(t, ctx) {
  for (const w of Object.keys(ctx.fuzzy.words)) if (t.includes(w)) return { gap: { word: w }, rule: "fuzzy" };
  if (/半年/.test(t)) { const n = ctx.cal.def.months.length / 2; return { gap: { min: Math.floor(n), max: Math.ceil(n), unit: "month" }, rule: "relative" }; }
  if (/半天/.test(t)) return { gap: { min: 12, max: 12, unit: "hour" }, rule: "relative" };
  const m = t.match(new RegExp(NUM + "(?:(?:到|至|-|、)" + NUM + ")?(个小时|小时|分钟|个星期|星期|个月|年|天|日|周)"));
  if (!m) return null;
  let a = num(m[1]), b = m[2] ? num(m[2]) : a, u = UNIT[m[3]]; if (a === null || b === null) return null;
  if (u === "week") { a *= 7; b *= 7; u = "day"; }
  return { gap: { min: a, max: b, unit: u }, rule: "relative" };
}
function read(text, ctx) { // ctx: cal, fuzzy, dayOne, ref
  const t = text.trim().replace(/\s/g, ""), q = { quote: text.trim(), basis: { kind: "author" } }, d = ctx.cal.def, out = [];
  if (!t) return out;
  const per = "(" + (d.periods || []).map(p => p.name).join("|") + ")", pid = n => d.periods.find(p => p.name === n)?.id;
  const push = (s, rule, assumed = []) => { if (s.kind === "date" && ctx.cal.dateRange(s, ctx.fuzzy).bad) return; out.push({ statement: { ...s, ...q }, rule, assumed }); };
  let m = t.match(new RegExp("第" + NUM + "天" + per + "?"));
  if (m && ctx.dayOne) {
    const n = num(m[1]), one = ctx.cal.dateRange(ctx.dayOne, ctx.fuzzy);
    if (n && !one.bad) {
      const p = ctx.cal.parts(one.lo + (n - 1) * ctx.cal.day), e = ctx.cal.era(p.y), s = { kind: "date", ...(ctx.dayOne.era ? { era: e.id, year: p.y - e.start + 1 } : { year: p.y }), month: d.months[p.m].id, day: p.d, ...(m[2] ? { period: pid(m[2]) } : {}) };
      push(s, "day-number"); if (n === 2 && ctx.ref) push({ kind: "after", of: ctx.ref, gap: { min: 1, max: 1, unit: "day" } }, "next-day");
    }
    return out;
  }
  const era = d.eras.length ? "(" + d.eras.map(e => e.name).join("|") + ")?" : "()", mon = "(" + d.months.map(x => x.name).sort((a, b) => b.length - a.length).join("|") + ")";
  m = t.match(new RegExp("^(约|大约|大概)?" + era + "(?:" + NUM + "年)?" + mon + "?(?:" + NUM + "[日号]?)?" + per + "?$"));
  if (m && (m[3] || m[4])) {
    const e = d.eras.find(x => x.name === m[2]), y = m[3] ? num(m[3]) : ctx.dayOne?.year, assumed = m[3] ? [] : ["year"];
    const s = { kind: "date", ...(e ? { era: e.id } : ctx.dayOne?.era && d.eras.some(x => x.id === ctx.dayOne.era) ? { era: ctx.dayOne.era } : {}), year: y };
    if (m[4]) s.month = d.months.find(x => x.name === m[4]).id; if (m[5]) s.day = num(m[5]); if (m[6]) s.period = pid(m[6]); if (m[1]) s.approx = true;
    if (y && !(m[5] && !m[4])) push(s, "date", assumed); return out;
  }
  if (/^(同时|同一时刻|就在这时|与此同时)/.test(t) && ctx.ref) { push({ kind: "after", of: ctx.ref, gap: { min: 0, max: 0, unit: "minute" } }, "same"); return out; }
  const dir = /(以后|之后|后来|后|过后)$/.test(t) ? "after" : /(以前|之前|前)$/.test(t) ? "before" : null, g = duration(t, ctx);
  if (g && (dir || (g.gap.word && t === g.gap.word)) && ctx.ref) push({ kind: dir || "after", of: ctx.ref, gap: g.gap }, g.rule);
  return out;
}

/* ---------- 查历法 ---------- */
function validate(c) {
  const p = [], pos = x => Number.isInteger(x) && x > 0, seen = new Set(), names = new Set();
  if (!c.months?.length) p.push(["months", "至少要有一个月"]);
  (c.months || []).forEach((m, i) => { if (!m.name?.trim()) p.push([`months/${i}/name`, "月名不能空着"]); if (!pos(m.days)) p.push([`months/${i}/days`, `${m.name || "这个月"}的天数要是正整数`]); if (seen.has(m.id)) p.push([`months/${i}/id`, `${m.name}和前面的月撞了编号`]); seen.add(m.id); if (names.has(m.name)) p.push([`months/${i}/name`, `有两个${m.name}`]); names.add(m.name); });
  (c.leap || []).forEach((r, i) => { if (!pos(r.every)) p.push([`leap/${i}/every`, "几年一闰要是正整数"]); if (!Number.isInteger(r.offset || 0) || (r.offset || 0) < 0 || (r.offset || 0) >= r.every) p.push([`leap/${i}/offset`, `余数要在 0 到 ${r.every - 1} 之间`]); for (const [k, v] of Object.entries(r.months)) { if (!seen.has(k)) p.push([`leap/${i}/month`, "闰的那个月已经不在了"]); else if (!pos(v)) p.push([`leap/${i}/days`, "闰年的天数要是正整数"]); } });
  (c.eras || []).forEach((e, i) => { if (!e.name?.trim()) p.push([`eras/${i}/name`, "纪名不能空着"]); if (!Number.isInteger(e.start)) p.push([`eras/${i}/start`, "从哪一年起要是整数"]); });
  (c.periods || []).forEach((e, i) => { if (!e.name?.trim()) p.push([`periods/${i}/name`, "时段名不能空着"]); if (!(e.from >= 0 && e.from < c.hoursPerDay)) p.push([`periods/${i}/from`, `${e.name}要从 0 到 ${c.hoursPerDay - 1} 时之间开始`]); if (!(e.to >= 0 && e.to <= c.hoursPerDay)) p.push([`periods/${i}/to`, `${e.name}要在 ${c.hoursPerDay} 时以内结束`]); });
  if (!pos(c.hoursPerDay)) p.push(["hoursPerDay", "一天几小时要是正整数"]);
  if (!pos(c.minutesPerHour)) p.push(["minutesPerHour", "一小时几分钟要是正整数"]);
  return p;
}
root.StoryTime = { Calendar, solve, mismatches, ageAt, read, duration, validate, num };
})(typeof window !== "undefined" ? window : globalThis);
