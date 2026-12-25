/*
 * 纸上的几种画法。一天一格、一月一行、一年一张；纪是一排年张，日把一格展开成钟点。
 * 改历法就在同一张纸上裁，打架的一圈是同一条格子上的两把尺。
 */
(function () {
"use strict";
const {M, X} = window;
const {esc, icon} = X;
const A = window.A = {};

/* ---------- 一条线上能落格的拍 ---------- */
function items(w, line, {ghosts = true} = {}) {
    const s = M.solve(w, line);
    const from = M.inherited(w, line);
    const out = [];
    const push = (solved, id, extra) => {
        const r = solved.range(id);
        if (r.start.state !== "ok" || !r.start.anchored) return;
        const lasts = w.beats[id].when.some((x) => x.kind === "lasts");
        out.push({id, lo: r.start.lo, hi: r.start.hi, end: lasts ? {lo: r.end.lo, hi: r.end.hi} : null, inherited: from.has(id), ...extra});
    };
    for (const id of s.seq) push(s, id, {});
    if (ghosts) {
        const l = M.lineOf(w, line);
        for (const id of M.wiped(w, line)) push(M.solve(w, l.parent), id, {ghost: true});
    }
    const p = A.ui.preview;
    if (p && Number.isFinite(p.lo) && Number.isFinite(p.hi)) out.push({id: p.id, lo: p.lo, hi: p.hi, preview: true});
    return out;
}
const serialOf = (w, tick) => Math.floor(tick / M.compile(w.calendar).ticksPerDay);
/** 站在一条线上看，这一天过了几遍：主线看得到全部，别的线只算自己重来的那一遍。 */
const twice = (w, line, serial) => redone(w, serial).filter((l) => line === "main" || l.id === line || M.lineOf(w, line).parent === l.id);
/** 落在 [a, b] 天里的部分。 */
function clip(w, item, a, b) {
    const x = Number.isFinite(item.lo) ? serialOf(w, item.lo) : -Infinity;
    const y = Number.isFinite(item.hi) ? serialOf(w, item.hi) : Infinity;
    if (x > b || y < a) return null;
    return {a: Math.max(x, a), b: Math.min(y, b), exact: x === y, before: x < a, after: y > b};
}
/** 这一天重来过几遍：回溯的切口落在这一天的线。 */
function redone(w, serial) {
    return w.lines.filter((l) => {
        if (l.type !== "rollback") return false;
        const r = M.solve(w, l.parent).range(l.cut).start;
        return r.state === "ok" && r.anchored && serialOf(w, r.lo) === serial;
    });
}
const ages = (w, line, id) => {
    if (!A.ui.people.length) return "";
    const source = M.solve(w, line).seq.includes(id) ? line : w.beats[id].line;
    const s = M.solve(w, source);
    if (!s.seq.includes(id)) return "";
    return `<span class="ages">${A.ui.people.map((who) => {
        const a = s.age(id, who);
        const short = a.kind === "years" ? (a.min === a.max ? a.min : `${a.min}到${a.max}`) : a.kind === "notBorn" ? "未生" : a.kind === "atLeast" ? `${a.min}起` : "？";
        return `<span class="age" title="${esc(`${X.person(who).name} ${X.age(a)}`)}"><b>${X.seal(who)}</b>${short}</span>`;
    }).join("")}</span>`;
};
const cls = (it) => [it.ghost ? "is-ghost" : "", it.preview ? "is-preview" : "", it.inherited ? "is-parent" : "", A.ui.sel === it.id && !it.preview ? "is-sel" : "", A.ui.marked.includes(it.id) ? "is-marked" : "", A.w.beats[it.id].written ? "" : "is-plan"].join(" ");
const label = (w, it) => esc(w.beats[it.id].text);
const spoken = (w, it) => esc(`${w.beats[it.id].text}，${X.range(w, it.lo, it.hi, {mode: A.ui.naming})}${it.ghost ? "，已被抹掉" : ""}${w.beats[it.id].written ? "" : "，还没写"}`);
const head = (title, sub, right = "") => `<header class="phead"><h1>${title}</h1><p>${sub}</p><div class="phead-r">${right}</div></header>`;
const step = (label2, dir) => `<button class="ib" data-act="step" data-dir="${dir}" aria-label="${label2}" title="${label2}">${icon(dir < 0 ? "chevron-left" : "chevron-right")}</button>`;
/** 一段范围里一定在、可能在的拍数，两个数不相加。 */
function counts(list, lo, hi) {
    let sure = 0, maybe = 0;
    for (const it of list) if (!it.ghost && !it.preview) { if (it.lo >= lo && it.hi <= hi) sure += 1; else if (it.lo <= hi && it.hi >= lo) maybe += 1; }
    return {sure, maybe};
}
const countText = ({sure, maybe}) => (sure + maybe === 0 ? "没有拍" : `${sure ? `${sure} 拍` : ""}${sure && maybe ? "，" : ""}${maybe ? `另有 ${maybe} 拍可能在` : ""}`.replace(/^另有/, "")) ;
/** 从更早开始、延续到这一段里的事。 */
function ongoing(w, list, lo, hi) {
    const rows = list.filter((it) => it.end && it.hi < lo && it.end.hi >= lo);
    return rows.map((it) => `<button class="going" data-act="sel" data-id="${it.id}"><i class="${it.end.lo >= hi ? "sure" : "may"}"></i>${esc(X.cut(w.beats[it.id].text, 14))}<span>${it.end.lo >= hi ? "还在继续" : `结束在${X.range(w, it.end.lo, it.end.hi)}之间`}</span></button>`).join("");
}

/* ---------- 纪：一排年张 ---------- */
function allPaper(w, line) {
    const c = M.compile(w.calendar);
    const list = items(w, line).filter((it) => Number.isFinite(it.lo) && Number.isFinite(it.hi));
    const years = new Set();
    for (const it of list) { const [a, b] = [X.parts(w, it.lo).year, X.parts(w, it.hi).year]; if (b - a < 4) for (let y = a; y <= b; y += 1) years.add(y); else { years.add(a); years.add(b); } }
    const sorted = [...years].sort((a, b) => a - b);
    const eraOf = (y) => { let e = null; for (const x of w.calendar.eras || []) if (x.start <= y) e = x; return e; };
    const groups = [];
    for (const y of sorted) { const e = eraOf(y); if (!groups.length || groups.at(-1).era !== e) groups.push({era: e, years: []}); groups.at(-1).years.push(y); }
    let last = null;
    const html = groups.map((g) => {
        const lead = last !== null && g.years[0] - last > 1 ? g.years[0] - last - 1 : 0;
        const start = g.era ? g.era.start : null;
        const total = countText(counts(list, g.era ? c.daysBefore(start) * c.ticksPerDay : -Infinity, (() => { const next = (w.calendar.eras || []).find((e) => g.era && e.start > g.era.start); return next ? c.daysBefore(next.start) * c.ticksPerDay - 1 : Infinity; })()));
        const cells = g.years.map((y, i) => {
            const skipped = i === 0 ? lead : y - g.years[i - 1] - 1;
            last = y;
            const [lo, hi] = [c.daysBefore(y) * c.ticksPerDay, c.daysBefore(y + 1) * c.ticksPerDay - 1];
            const here = list.filter((it) => it.lo <= hi && it.hi >= lo);
            const names = here.filter((it) => !it.ghost).slice(0, 2).map((it) => `<span class="${it.lo >= lo && it.hi <= hi ? "" : "may"}">${esc(X.cut(w.beats[it.id].text, 15))}</span>`).join("");
            const more = here.filter((it) => !it.ghost).length - 2;
            const first = here.find((it) => !it.ghost);
            return `${skipped > 0 ? `<div class="skip"><span>空 ${skipped} 年</span></div>` : ""}<button class="leaf${here.length > 4 ? " is-full" : ""}" data-act="zoom" data-scale="year" data-year="${y}" data-unit="y${y}" aria-label="${esc(`${X.yearText(w, y)}，${countText(counts(list, lo, hi))}`)}">
                ${mini(w, y, here)}<strong>${X.yearText(w, y)}</strong><small>${countText(counts(list, lo, hi))}</small>${A.ui.people.length && first ? ages(w, line, first.id) : ""}<span class="names">${names}${more > 0 ? `<em>另 ${more} 拍</em>` : ""}</span></button>`;
        }).join("");
        return `<section class="era"><h2>${g.era ? esc(g.era.name) : "更早"}<small>${total}</small></h2><div class="shelf">${cells}</div></section>`;
    }).join("");
    const spans = list.filter((it) => it.end && X.parts(w, it.end.lo).year > X.parts(w, it.lo).year && !it.ghost);
    return `${head("全书", countText(counts(list, -Infinity, Infinity)))}<div class="eras" data-spans="${esc(JSON.stringify(spans.map((it) => ({id: it.id, a: X.parts(w, it.lo).year, b: X.parts(w, it.end.lo).year, c: X.parts(w, it.end.hi).year, text: w.beats[it.id].text, len: X.gap(w, w.beats[it.id].when.find((s) => s.kind === "lasts").lasts)}))))}">${html || `<p class="empty">这条线上还没有写了时间的拍</p>`}</div>`;
}
function mini(w, year, here) {
    const c = M.compile(w.calendar);
    const md = c.monthDays(year);
    const H = 11, W = Math.max(...md) * 3;
    const start0 = c.daysBefore(year);
    let y = 0, s = start0, body = "";
    for (const n of md) {
        body += `<rect class="row" x="0" y="${y + 2}" width="${n * 3}" height="6"/>`;
        for (const it of here) { const k = clip(w, it, s, s + n - 1); if (k) body += `<rect class="${it.ghost ? "gh" : k.exact ? "ink" : "wash"}" x="${(k.a - s) * 3}" y="${y + 2}" width="${Math.max(4, (k.b - k.a + 1) * 3)}" height="6"/>`; }
        s += n; y += H;
    }
    return `<svg class="sheetlet" viewBox="-4 -2 ${W + 8} ${y + 4}" preserveAspectRatio="none" aria-hidden="true">${body}</svg>`;
}

/* ---------- 年：一月一行，一天一格 ---------- */
function yearPaper(w, line) {
    const c = M.compile(w.calendar);
    const {year, naming} = A.ui;
    const md = c.monthDays(year);
    const narrow = A.narrow();
    const gutter = narrow ? 46 : 58;
    const width = A.paperWidth() - (narrow ? 28 : 48) - gutter;
    const cw = Math.floor(width / Math.max(...md));
    const list = items(w, line);
    const [lo, hi] = [c.daysBefore(year) * c.ticksPerDay, c.daysBefore(year + 1) * c.ticksPerDay - 1];
    const cutDay = line === "main" ? null : (() => { const r = M.solve(w, line).range(M.lineOf(w, line).cut).start; return r.state === "ok" && r.anchored ? serialOf(w, r.lo) : null; })();
    const rows = md.map((n, m) => {
        const s0 = c.monthStart(year, m);
        const here = list.map((it) => ({it, k: clip(w, it, s0, s0 + n - 1)})).filter((x) => x.k).sort((p, q) => p.k.a - q.k.a || p.it.lo - q.it.lo);
        const used = new Set(here.filter((x) => x.k.exact).map((x) => x.k.a));
        let cells = "";
        for (let d = 0; d < n; d += 1) {
            const serial = s0 + d;
            const N = naming === "n" ? X.dayN(w, serial) : null;
            const num = naming === "n" && N ? N : d + 1;
            const again = twice(w, line, serial).length;
            const show = used.has(serial) || (naming === "n" && N ? N % 6 === 0 : d % 6 === 5 || d === 0);
            cells += `<span class="c${used.has(serial) ? " has" : ""}${again ? " twice" : ""}${serial === cutDay ? " cut" : ""}" data-day="${serial}" data-unit="d${serial}">${show && cw >= 13 ? num : ""}</span>`;
        }
        const total = n * cw;
        const lanes = [];
        let marks = "", labels = "", hidden = 0;
        for (const {it, k} of here) {
            const x0 = (k.a - s0) * cw, x1 = (k.b - s0 + 1) * cw;
            if (!k.exact || it.ghost || it.preview) marks += `<i class="wash ${cls(it)}${k.before ? " open-l" : ""}${k.after ? " open-r" : ""}" style="left:${x0}px;width:${x1 - x0}px"></i>`;
            const text = w.beats[it.id].text;
            const many = A.ui.people.length;
            const est = Math.min(narrow ? (many > 2 ? 104 : 150) : many > 2 ? 150 : 196, [...text].length * 13 + 12 + (w.beats[it.id].written ? 0 : 34)) + (many ? 10 : 0) + A.ui.people.reduce((n, who) => { const own = M.solve(w, M.solve(w, line).seq.includes(it.id) ? line : w.beats[it.id].line); const a = own.seq.includes(it.id) ? own.age(it.id, who) : {}; return n + (a.kind === "years" ? (a.min === a.max ? 35 : 64) : a.kind === "unknown" ? 31 : 52); }, 0);
            const flip = x0 + est > total;
            const x = flip ? Math.max(0, x1 - est) : x0;
            // 上个月延续过来的不再写一遍名字；标签左对齐放不下就右对齐，先用空着的那一行。
            if (k.before && !it.preview && k.a === s0) continue;
            const spots = [x, x1 - est].filter((v) => v >= 0 && v + est <= total + 1);
            let lane = -1, at = x;
            for (let i = 0; i <= lanes.length && lane < 0; i += 1) for (const v of spots.length ? spots : [x]) if (!(lanes[i] || []).some(([p, q]) => v < q + 8 && p < v + est + 8)) { lane = i; at = v; break; }
            if (lane >= 7 && !it.preview && A.ui.sel !== it.id) { hidden += 1; continue; }
            (lanes[lane] ||= []).push([at, at + est]);
            const right = at !== x0 && at !== 0;
            const stem = right ? x1 - cw / 2 : x0 + cw / 2;
            labels += `<i class="stem ${cls(it)}" style="left:${stem}px;height:${lane * 22 + 5}px"></i><button class="yl ${cls(it)}${right ? " flip" : ""}${k.exact ? "" : " wide"}" data-act="sel" data-id="${it.id}" ${it.preview ? "" : `data-fly="${it.id}"`} style="left:${at}px;top:${lane * 22 + 4}px;width:${est}px" aria-label="${spoken(w, it)}" title="${spoken(w, it)}"><span>${label(w, it)}</span>${ages(w, line, it.id)}</button>`;
        }
        if (hidden) { labels += `<button class="yl more" style="left:0;top:${lanes.length * 22 + 4}px" data-act="zoom" data-scale="month" data-year="${year}" data-month="${m}">另 ${hidden} 拍</button>`; lanes.push([]); }
        const empty = here.length === 0;
        return `<div class="yr${empty ? " is-empty" : ""}"><button class="ym" data-act="zoom" data-scale="month" data-year="${year}" data-month="${m}" data-unit="m${m}">${esc(w.calendar.months[m].name)}</button><div class="yb"><div class="strip" style="--cw:${cw}px;width:${total}px" data-act="day">${cells}${marks}</div><div class="lab" style="height:${lanes.length * 22 + (lanes.length ? 6 : 0)}px;width:${total}px">${labels}</div></div></div>`;
    }).join("");
    const n0 = naming === "n" && M.dayOneOk(w) ? list.filter((it) => it.lo >= lo && it.hi <= hi && !it.ghost && !it.preview) : [];
    const sub = countText(counts(list, lo, hi)) + (n0.length && X.dayN(w, serialOf(w, hi)) ? "" : "");
    return `${head(X.yearText(w, year), sub, step("上一年", -1) + step("下一年", 1))}${ongoing(w, list, lo, hi)}<div class="year">${rows}</div>`;
}

/* ---------- 月：把一行折成几排大格 ---------- */
function monthPaper(w, line) {
    const c = M.compile(w.calendar);
    const {year, month, naming} = A.ui;
    const n = c.monthDays(year)[month];
    const s0 = c.monthStart(year, month);
    const list = items(w, line);
    const [lo, hi] = [s0 * c.ticksPerDay, (s0 + n) * c.ticksPerDay - 1];
    const here = list.map((it) => ({it, k: clip(w, it, s0, s0 + n - 1)})).filter((x) => x.k);
    const title = `${X.yearText(w, year)} ${esc(w.calendar.months[month].name)}`;
    const top = `${head(title, countText(counts(list, lo, hi)), step("上个月", -1) + step("下个月", 1))}${ongoing(w, list, lo, hi)}`;
    const beat = ({it}) => `<button class="mb ${cls(it)}" data-act="sel" data-id="${it.id}" ${it.preview ? "" : `data-fly="${it.id}"`} aria-label="${spoken(w, it)}"><span>${label(w, it)}</span>${ages(w, line, it.id)}</button>`;
    const nums = (serial) => { const N = X.dayN(w, serial), d = serial - s0 + 1; return naming === "n" && N ? `<b>第 ${N} 天</b><small>${d}</small>` : `<b>${d}</b>${N ? `<small>第 ${N} 天</small>` : ""}`; };
    if (A.narrow()) {
        // 窄版从上到下：有事的日子一天一段，空着的日子收成一条。
        const days = [...new Set(here.flatMap(({k}) => (k.exact ? [k.a] : [k.a])))].sort((a, b) => a - b);
        let prev = s0 - 1, out = "";
        for (const d of days) {
            if (d - prev > 1) out += `<div class="gap">空 ${d - prev - 1} 天</div>`;
            const again = twice(w, line, d);
            out += `<div class="ag${again.length ? " twice" : ""}"><button class="agd" data-act="zoom" data-scale="day" data-day="${d}" data-unit="d${d}">${nums(d)}${again.length ? `<em>${again.length + 1} 遍</em>` : ""}</button><div>${here.filter(({k}) => k.a === d).map((x) => (x.k.exact ? beat(x) : `<div class="agr"><i class="wash"></i>${beat(x)}<small>${X.range(w, x.it.lo, x.it.hi, {mode: naming, near: true})}</small></div>`)).join("")}</div></div>`;
            prev = d;
        }
        if (s0 + n - 1 > prev) out += `<div class="gap">空 ${s0 + n - 1 - prev} 天</div>`;
        return `${top}<div class="agenda">${out}</div>`;
    }
    const cols = n % 6 === 0 ? 6 : 7;
    let rows = "";
    for (let r = 0; r * cols < n; r += 1) {
        const a = s0 + r * cols, b = Math.min(a + cols, s0 + n) - 1;
        const bands = here.filter(({it, k}) => !k.exact && k.a <= b && k.b >= a);
        let cells = "";
        for (let d = a; d <= b; d += 1) {
            const exact = here.filter(({k}) => k.exact && k.a === d);
            const again = twice(w, line, d);
            cells += `<div class="mc${exact.length ? " has" : ""}${again.length ? " twice" : ""}" data-unit="d${d}"><button class="mn" data-act="zoom" data-scale="day" data-day="${d}" aria-label="${esc(X.range(w, d * c.ticksPerDay, (d + 1) * c.ticksPerDay - 1))}">${nums(d)}${again.length ? `<em>${again.length + 1} 遍</em>` : ""}</button>${exact.map(beat).join("")}</div>`;
        }
        for (let d = b + 1; d < a + cols; d += 1) cells += `<div class="mc void"></div>`;
        const strips = bands.map(({it, k}, i) => {
            const [x, y] = [Math.max(k.a, a), Math.min(k.b, b)];
            const firstRow = k.a >= a;
            return `<button class="band ${cls(it)}${k.a < a || k.before ? " open-l" : ""}${k.b > b || k.after ? " open-r" : ""}" style="grid-column:${x - a + 1}/${y - a + 2};grid-row:${i + 1}" data-act="sel" data-id="${it.id}" ${firstRow && !it.preview ? `data-fly="${it.id}"` : ""} aria-label="${spoken(w, it)}"><span>${firstRow ? label(w, it) : `${esc(X.cut(w.beats[it.id].text, 8))}`}</span>${firstRow ? ages(w, line, it.id) : ""}</button>`;
        }).join("");
        rows += `<div class="mr" style="--cols:${cols}"><div class="mcs">${cells}</div>${strips ? `<div class="bands">${strips}</div>` : ""}</div>`;
    }
    return `${top}<div class="month">${rows}</div>`;
}

/* ---------- 日：一格展开成钟点；重来过的一天有几栏 ---------- */
function dayPaper(w, line) {
    const c = M.compile(w.calendar);
    const {day, naming} = A.ui;
    const tph = c.ticksPerHour, base = day * c.ticksPerDay, hpd = w.calendar.hoursPerDay;
    const p0 = c.dayParts(day);
    const N = X.dayN(w, day);
    const date = `${X.yearText(w, p0.year)} ${w.calendar.months[p0.month].name} ${p0.day} 日`;
    const onDay = (s, id) => { const r = s.range(id).start; return r.state === "ok" && r.anchored && r.lo < base + c.ticksPerDay && r.hi >= base; };
    // 这一天的几栏：主线一栏；在这一天另有自己的拍、或把这一天重来一遍的线，各一栏。
    const main = M.solve(w, "main");
    const passes = redone(w, day);
    const kids = w.lines.filter((l) => passes.includes(l) || w.orders[l.id].some((id) => onDay(M.solve(w, l.id), id)));
    const mainIds = main.seq.filter((id) => onDay(main, id));
    const shared = kids.length ? mainIds.filter((id) => kids.every((l) => M.inherited(w, l.id).has(id))) : [];
    const cols = [{id: "main", solved: main, ids: mainIds.filter((id) => !shared.includes(id))}, ...kids.map((l) => ({id: l.id, l, solved: M.solve(w, l.id), ids: [...w.orders[l.id].filter((id) => onDay(M.solve(w, l.id), id))]}))];
    const all = [...shared.map((id) => main.range(id).start), ...cols.flatMap((x) => x.ids.map((id) => x.solved.range(id).start))];
    const pv = A.ui.preview;
    if (pv && pv.lo < base + c.ticksPerDay && pv.hi >= base) all.push(pv);
    const again = passes.length > 0;
    const sub = countText({sure: all.filter((r) => r.lo >= base).length, maybe: all.filter((r) => r.lo < base).length});
    const title = naming === "n" && N ? `第 ${N} 天` : date;
    const small = naming === "n" && N ? date : N ? `第 ${N} 天` : "";
    const top = head(esc(title), `${small ? `${esc(small)}　` : ""}${again ? `过了 ${passes.length + 1} 遍` : sub}`, step("前一天", -1) + step("后一天", 1));
    if (!all.length || !tph) return `${top}<div class="blank"><p>这一天还没有事</p><button class="btn" data-act="nearest">去最近有事的一天</button></div>`;
    // 看得见的钟点：取有事的时段，前后各留一点。
    let h0 = Math.max(0, Math.floor((Math.min(...all.map((r) => r.lo)) - base) / tph) - 1);
    let h1 = Math.min(hpd * 2, Math.ceil((Math.max(...all.map((r) => r.hi)) - base + 1) / tph) + 1);
    const period = A.ui.period && (w.calendar.periods || []).find((p) => p.id === A.ui.period);
    if (period) { h0 = period.from; h1 = period.to > period.from ? period.to : period.to + hpd; }
    const headH = again || kids.length ? 46 : 8;
    const H = Math.max(420, A.paperHeight() - 150 - headH);
    const px = Math.max(period ? 60 : 34, H / (h1 - h0));
    const y = (tick) => Math.max(0, Math.min((h1 - h0) * px, ((tick - base) / tph - h0) * px));
    const inWindow = (r) => r.lo < base + h1 * tph && r.hi >= base + h0 * tph;
    let axis = "";
    for (let h = h0; h <= h1; h += 1) axis += `<span class="hr" style="top:${(h - h0) * px}px">${h % hpd}<small>:00</small></span>`;
    let pers = "";
    for (const p of w.calendar.periods || []) for (const shift of [-hpd, 0, hpd]) {
        const [a, b] = [p.from + shift, (p.to > p.from ? p.to : p.to + hpd) + shift];
        const [u, v] = [Math.max(a, h0), Math.min(b, h1)];
        // 深夜套在夜里里面，缩一格画。
        if (v - u >= 1) pers += `<button class="per${p.to <= p.from && b - a < 6 ? " in" : ""}" style="top:${(u - h0) * px}px;height:${(v - u) * px}px" data-act="zoom" data-scale="period" data-period="${p.id}" data-unit="p${p.id}" aria-label="只看${esc(p.name)}"><span>${esc(p.name)}</span></button>`;
    }
    const wide = A.paperWidth() - (A.narrow() ? 28 : 48) - 134;
    const gut = again ? (A.narrow() ? 104 : 168) : 20;
    const count = cols.length;
    const colW = count === 1 ? Math.min(560, wide) : Math.max(A.narrow() ? 176 : 210, (wide - gut * (count - 1)) / count);
    const block = (solvedLine, id, extra, left, width, lane = 0, lanes = 1) => {
        const r = solvedLine.range(id).start;
        if (!inWindow(r)) return "";
        const it = {id, lo: r.lo, hi: r.hi, ...extra};
        const [t, b] = [y(r.lo), y(r.hi + 1)];
        const lw = width / lanes;
        const early = r.lo < base + h0 * tph, late = r.hi >= base + h1 * tph;
        return `<button class="blk ${cls(it)}${early ? " open-t" : ""}${late ? " open-b" : ""}" data-act="sel" data-id="${id}" data-fly="${id}" data-blk="${id}" style="left:${left + lane * lw}px;top:${t}px;width:${lw - (lanes > 1 && lane < lanes - 1 ? 6 : 0)}px;height:${Math.max(46, b - t)}px" aria-label="${spoken(w, it)}"><span class="bt">${label(w, it)}</span><small>${esc(X.clock(w, r.lo, r.hi) || "整天都可能")}</small>${ages(w, solvedLine.line, id)}</button>`;
    };
    const stack = (col, left) => {
        const ends = [], place = {};
        for (const id of [...col.ids].filter((id) => inWindow(col.solved.range(id).start)).sort((a, b) => col.solved.range(a).start.lo - col.solved.range(b).start.lo)) {
            const r = col.solved.range(id).start;
            let lane = ends.findIndex((e) => e <= r.lo);
            if (lane < 0) lane = ends.push(0) - 1;
            ends[lane] = r.hi; place[id] = lane;
        }
        // 只在真的重叠时并排：没有重叠的拍占满整栏。
        const over = (id) => col.ids.some((o) => o !== id && place[o] !== undefined && col.solved.range(o).start.lo <= col.solved.range(id).start.hi && col.solved.range(o).start.hi >= col.solved.range(id).start.lo);
        return col.ids.filter((id) => place[id] !== undefined).map((id) => {
            const gone = col.id === "main" && passes.some((l) => l.id === line && M.wiped(w, l.id).includes(id));
            const off = col.id === "main" && line !== "main" && !gone;
            return block(col.solved, id, {ghost: gone, inherited: off}, left, colW, over(id) ? place[id] : 0, over(id) ? ends.length : 1);
        }).join("");
    };
    const total = colW * count + gut * (count - 1);
    const lefts = cols.map((_, i) => i * (colW + gut));
    const heads = kids.length ? cols.map((col, i) => {
        const nth = again ? ["第一遍", ...passes.map((_, k) => ["第二遍", "第三遍", "第四遍", "第五遍"][k] || `第 ${k + 2} 遍`)][col.id === "main" ? 0 : passes.indexOf(col.l) + 1] : null;
        const nm = col.id === "main" ? "主线" : col.l.name;
        return `<button class="dh${line === col.id ? " on" : ""}" style="left:${lefts[i]}px;width:${colW}px" data-act="line" data-line="${col.id}" aria-pressed="${line === col.id}"><b>${nth || esc(nm)}</b><span>${nth ? esc(nm) : X.TYPE[col.l ? col.l.type : ""] || ""}</span></button>`;
    }).join("") : "";
    let loops = "";
    passes.forEach((l, i) => {
        const at = cols.findIndex((x) => x.id === l.id);
        const land = M.solve(w, l.id).landing;
        const trig = main.range(l.trigger).start;
        if (!land || land.state !== "ok" || trig.state !== "ok" || !inWindow(trig)) return;
        const gx = lefts[at] - gut;
        const from = Math.min(y(trig.hi + 1) - 14, y(trig.lo) + 90) , to = (y(land.lo) + y(land.hi)) / 2;
        const mid = gx + gut / 2;
        // 触发处在第一栏：第三遍以后的弧从第一栏底下绕过来，只画自己这道缝里的一段。
        loops += `<svg class="loop${l.id === line ? " on" : ""}" style="left:${gx}px;width:${gut}px;height:${(h1 - h0) * px}px" aria-hidden="true"><path pathLength="1" d="M ${0} ${from} C ${gut * .5} ${from}, ${gut * .5} ${from}, ${gut * .5} ${from - 40} L ${gut * .5} ${to + 40} C ${gut * .5} ${to}, ${gut * .5} ${to}, ${gut - 16} ${to}"/><path class="tip" d="M ${gut - 23} ${to - 5} L ${gut - 15} ${to} L ${gut - 23} ${to + 5}"/></svg>
        <i class="land" style="left:${gx + gut - 11}px;top:${y(land.lo)}px;height:${Math.max(6, y(land.hi) - y(land.lo))}px" title="倒回去的那一刻落在 ${esc(X.clock(w, land.lo, land.hi))}"></i>
        <div class="tag" style="left:${gx + 4}px;width:${gut - 26}px;top:${(from + to) / 2 - 20}px"><button data-act="fork-info" data-line="${l.id}"><b>倒回 ${esc(X.gap(w, l.back))}</b></button><span>落在 ${esc(X.clock(w, land.lo, land.hi))}</span>${l.carry.length ? `<span class="car">${esc(X.person(l.who).name)}带着</span>${l.carry.map((x) => `<span class="it">${esc(A.carryName(x))}</span>`).join("")}` : ""}</div>`;
    });
    const pvBlock = pv && pv.lo < base + h1 * tph && pv.hi >= base ? `<div class="blk is-preview" style="left:0;top:${y(pv.lo)}px;width:${colW}px;height:${Math.max(40, y(pv.hi + 1) - y(pv.lo))}px"><span class="bt">${label(w, pv)}</span></div>` : "";
    const empty = cols.map((x, i) => (kids.length && !x.ids.length && !shared.length ? `<p class="none" style="left:${lefts[i]}px;width:${colW}px;top:12px">这一天没有事</p>` : "")).join("");
    return `${top}<div class="day" style="--px:${px}px"><div class="axis" style="height:${(h1 - h0) * px}px;margin-top:${headH}px">${pers}${axis}</div><div class="dscroll"><div class="dcols${again ? " again" : ""}" style="width:${total}px;height:${(h1 - h0) * px + headH}px"><div class="dheads">${heads}</div><div class="dbody" style="top:${headH}px;height:${(h1 - h0) * px}px">${cols.map((_, i) => `<i class="dpage" style="left:${lefts[i] - 8}px;width:${colW + 16}px"></i>`).join("")}${shared.map((id) => block(M.solve(w, "main"), id, {}, 0, again ? lefts[1] - 14 : total)).join("")}${cols.map((col, i) => stack(col, lefts[i])).join("")}${loops}${pvBlock}${empty}</div></div></div></div>`;
}

/* ---------- 打架的一圈：同一条格子上的两把尺 ---------- */
function knotPaper(w, line, p) {
    const c = M.compile(w.calendar);
    const s = M.solve(w, line);
    const proof = p.refs.map((ref) => M.witness(w, line, p, ref));
    // 缺省看“改得动”的那句相对说法：它最像作者会改的一句。
    let at = proof.findIndex((x) => x.ref === A.ui.focusRef);
    if (at < 0) at = Math.max(0, proof.findIndex((x) => x.fix && x.statement.gap));
    const f = proof[at];
    const tpd = c.ticksPerDay;
    const ids = [...new Set(p.beats)];
    const placed = ids.map((id) => ({id, r: f.others.range(id).start})).filter((x) => x.r.state === "ok" && x.r.anchored && Number.isFinite(x.r.lo) && Number.isFinite(x.r.hi));
    const ticks = [...placed.flatMap((x) => [x.r.lo, x.r.hi]), ...(f.said ? [f.said.lo, f.said.hi] : [])];
    const [d0, d1] = [Math.floor(Math.min(...ticks) / tpd) - 1, Math.floor(Math.max(...ticks) / tpd) + 1];
    const n = d1 - d0 + 1;
    const W = A.paperWidth() - (A.narrow() ? 28 : 48);
    const cw = W / n;
    const X0 = (tick) => (tick / tpd - d0) * cw;
    let strip = "";
    for (let d = d0; d <= d1; d += 1) { const N = X.dayN(w, d); strip += `<span class="c${cw < 7 ? " bare" : ""}">${N && cw >= 9 && N % 5 === 0 ? N : ""}</span>`; }
    const gapBox = f.said && f.implied.state === "ok" ? (f.said.lo > f.implied.hi ? [f.implied.hi, f.said.lo] : f.implied.lo > f.said.hi ? [f.said.hi, f.implied.lo] : null) : null;
    const off = f.off ? X.days(w, f.off) : "";
    const day = (r) => X.range(w, r.lo, r.hi, {mode: "n", near: true});
    const lanes = [];
    const flag = (text, sub, x, k, extra = "") => {
        const est = Math.min(210, Math.max([...text].length, [...sub].length) * 12.5 + 18);
        const left = Math.max(0, Math.min(W - est, x - 10));
        let lane = lanes.findIndex((e) => e + 10 <= left);
        if (lane < 0) lane = lanes.push(0) - 1;
        lanes[lane] = left + est;
        return `<div class="flag ${k}" style="left:${left}px;width:${est}px;bottom:${lane * 46 + 12}px" ${extra}><b>${esc(text)}</b><small>${esc(sub)}</small></div><i class="pin ${k}" style="left:${x}px;height:${lane * 46 + 14}px"></i>`;
    };
    const flags = placed.sort((a, b) => a.r.lo - b.r.lo).map((x) => flag(X.cut(w.beats[x.id].text, 13), day(x.r), X0((x.r.lo + x.r.hi) / 2), "real", `data-fly="${x.id}"`)).join("") + (f.said ? flag(X.cut(w.beats[f.beat].text, 13), `照这句：${day(f.said)}`, X0((f.said.lo + f.said.hi) / 2), "said") : "");
    let rulers = "";
    if (f.said && f.statement.of) {
        const o = f.others.range(f.statement.of).start;
        const ruler = (a, b, k, text) => { const [x, y] = a < b ? [a, b] : [b, a]; return `<div class="ruler ${k}" style="left:${X0(x)}px;width:${Math.max(2, X0(y) - X0(x))}px"><span>${text}</span></div>`; };
        const m = (r) => (r.lo + r.hi) / 2;
        rulers = ruler(m(o), m(f.said), "said", `这句：${esc(X.gap(w, f.statement.gap))}`) + (f.implied.state === "ok" ? ruler(m(o), m(f.implied), "real", `别的几句：${esc(f.between ? spanText(w, f.between) : "")}`) : "");
    } else if (f.said && f.implied.state === "ok") rulers = `<div class="ruler said" style="left:${Math.min(X0(f.said.lo), X0(f.implied.lo))}px;width:${Math.abs(X0(f.said.lo) - X0(f.implied.lo))}px"><span>差 ${esc(off)}</span></div>`;
    const caught = s.seq.filter((id) => s.range(id).start.state === "conflict" && !ids.includes(id));
    const rows = chain(p.refs, s).map((ref) => {
        const x = proof.find((y) => y.ref === ref), on = x === f;
        const fix = x.fix ? (x.fix.gap ? `改成 ${X.gap(w, x.fix.gap)}` : `改成${X.range(w, ...(() => { const r = M.T.dateRange(c, {...x.fix, period: undefined}); return [r.lo, r.hi]; })(), {mode: "n", near: true})}`) : "";
        return `<li class="say${on ? " on" : ""}"><button class="say-m" data-act="focus-ref" data-ref="${esc(ref)}" aria-pressed="${on}"><span class="who">${esc(X.cut(w.beats[x.beat].text, 18))}</span>${x.statement.quote ? `<q>${esc(x.statement.quote)}</q>` : `<span>${esc(X.statement(w, x.statement))}</span>`}<span class="read">${esc(X.statement(w, x.statement))}</span></button><div class="say-a">${fix ? `<button class="btn${on ? " pri" : ""}" data-act="fix-ref" data-ref="${esc(ref)}">${esc(fix)}</button>` : `<span class="no">只改这句对不上</span>`}${on ? `<span class="more"><button class="lnk" data-act="edit-ref" data-ref="${esc(ref)}">改</button><button class="lnk" data-act="drop-ref" data-ref="${esc(ref)}">去掉</button>${x.statement.quote ? `<button class="lnk" data-act="quote-ref" data-ref="${esc(ref)}">只留原话</button>` : ""}</span>` : ""}</div></li>`;
    }).join("");
    return `${head(`${p.refs.length} 句话对不上，差 ${esc(off || "一点")}`, caught.length ? `另有 ${caught.length} 拍因此不可确定：${caught.map((id) => esc(X.name(w, id, 14))).join("")}` : "只牵涉这几拍", `<button class="btn" data-act="close-issue">${icon("x", 14)}回到历纸</button>`)}
    <div class="knot"><div class="flags" style="height:${lanes.length * 46 + 16}px">${flags}</div><div class="kstrip" style="--cw:${cw}px">${strip}${gapBox ? `<i class="tear" style="left:${X0(gapBox[0])}px;width:${X0(gapBox[1]) - X0(gapBox[0])}px"></i>` : ""}</div><div class="rulers">${rulers}</div></div><ol class="says">${rows}</ol>`;
}
const spanText = (w, b) => { const c = M.compile(w.calendar); const [x, y] = [Math.round(b.lo / c.ticksPerDay), Math.round(b.hi / c.ticksPerDay)]; return b.lo < 0 ? "在它之前" : y < 1 ? X.days(w, b.hi) : x === y ? `${x} 天` : `${x} 到 ${y} 天`; };
/** 按首尾相接排：从一句日期出发，顺着它牵到的拍走一圈。 */
function chain(refs, s) {
    const left = [...refs], out = [];
    const touch = (ref) => { const {beat, statement} = s.refs.get(ref); return [beat, statement.of].filter(Boolean); };
    let i = left.findIndex((r) => s.refs.get(r).statement.kind === "date");
    out.push(...left.splice(Math.max(0, i), 1));
    let end = s.refs.get(out[0]).beat;
    while (left.length) {
        i = left.findIndex((r) => touch(r).includes(end));
        if (i < 0) i = 0;
        const ref = left.splice(i, 1)[0];
        out.push(ref);
        end = touch(ref).find((x) => x !== end) || end;
    }
    return out;
}

/* ---------- 世界线：几条稿子并排，同一天在同一行 ---------- */
function linesPaper(w) {
    const {line} = A.ui;
    const d = A.ui.draft;
    const draft = d && !d.edit ? d : null;
    const cols = ["main", ...w.lines.map((l) => l.id)];
    const cutsAt = [...w.lines.map((l) => l.cut), ...(draft ? [draft.cut] : [])].filter(Boolean);
    const main = M.solve(w, "main");
    const firstCut = Math.min(...cutsAt.map((id) => { const i = main.seq.indexOf(id); return i < 0 ? main.seq.length : i; }), main.seq.length - 1);
    // 行：按故事的日子对齐；没有日子的跟着它前一拍那一行。
    const rowOf = {}, rowsAt = new Map();
    const c = M.compile(w.calendar);
    for (const id of cols) {
        const s = M.solve(w, id);
        let cur = null;
        for (const b of s.seq) {
            const r = s.range(b).start;
            const own = r.state === "ok" && r.anchored ? Math.floor(r.lo / c.ticksPerDay) : null;
            if (own !== null && (cur === null || own >= cur)) cur = own;
            if (w.beats[b].line !== id) continue;
            rowOf[b] = cur ?? -Infinity;
            if (!rowsAt.has(rowOf[b])) rowsAt.set(rowOf[b], {});
            const cell = rowsAt.get(rowOf[b]);
            (cell[id] ||= []).push(b);
        }
    }
    const keys = [...rowsAt.keys()].sort((a, b) => a - b);
    const cutKey = rowOf[main.seq[firstCut]];
    const hot = new Set();
    for (const l of [...w.lines, ...(draft ? [draft] : [])]) for (const id of [l.cut, l.trigger, l.endAt]) if (id) hot.add(rowOf[id]);
    for (const k of keys) if (w.lines.some((l) => rowsAt.get(k)[l.id])) hot.add(k);
    const wipedBy = {};
    for (const l of w.lines) for (const id of M.wiped(w, l.id)) (wipedBy[id] ||= []).push(l.id);
    const draftWiped = draft && draft.type === "rollback" && draft.trigger && draft.cut ? (() => { const q = M.sequence(w, draft.parent); return q.slice(q.indexOf(draft.cut) + 1, q.indexOf(draft.trigger) + 1); })() : [];
    const beat = (id, col) => {
        const gone = wipedBy[id] || [];
        const lit = gone.includes(line) || draftWiped.includes(id) || (A.ui.lineInfo && gone.includes(A.ui.lineInfo));
        const pick = d && d.pick && id !== d.trigger;
        const isCut = w.lines.some((l) => l.cut === id), isTrig = w.lines.some((l) => l.trigger === id), stop = w.lines.find((l) => l.endAt === id);
        return `<button class="lb${lit ? " is-ghost" : ""}${A.ui.sel === id ? " is-sel" : ""}${w.beats[id].written ? "" : " is-plan"}${draft && draft.cut === id ? " is-cut" : ""}${pick ? " pick" : ""}" data-act="${pick ? "pick-cut" : "sel"}" data-id="${id}" data-fly="${id}" data-node="${id}"><span>${esc(w.beats[id].text)}</span>${isCut || isTrig || stop || (draft && (draft.cut === id || draft.trigger === id)) ? `<small>${[isCut || (draft && draft.cut === id) ? `${icon("scissors", 12)}切口` : "", isTrig || (draft && draft.trigger === id) ? `${icon("rewind", 12)}触发处` : "", stop ? "停在这里" : ""].filter(Boolean).map((t) => `<i>${t}</i>`).join("")}</small>` : ""}</button>`;
    };
    const headOf = (id) => {
        const l = M.lineOf(w, id);
        const ch = Object.entries(w.chapterLine).filter(([, v]) => v === id).map(([k]) => k);
        const chText = id === "main" ? `讲在 ${ch.length} 章` : ch.length ? `讲在第 ${ch.join("、")} 章` : "还没有章讲它";
        return `<button class="lh${line === id ? " on" : ""}${A.ui.lineInfo === id ? " look" : ""}" data-act="line-info" data-line="${id}" data-node="h-${id}"><b>${id === "main" ? "主线" : esc(l.name)}</b><span>${l ? `<i class="ty">${icon(X.TYPE_ICON[l.type], 13)}${X.TYPE[l.type]}</i>` : ""}<i>${chText}</i>${l && l.end === "stop" ? "<i>到此为止</i>" : l && l.end === "return" ? "<i>回到父线</i>" : ""}${line === id ? `<i class="cur">在看</i>` : ""}</span></button>`;
    };
    const tail = (id) => (w.loose[id] && w.loose[id].length ? `<div class="lt">${w.loose[id].map((b) => beat(b, id)).join("")}<em>没排先后</em></div>` : "");
    const dcol = draft ? `<div class="dc-h" data-node="h-draft"><b>${esc(draft.name || "没起名")}</b><span><i class="ty">${icon(X.TYPE_ICON[draft.type], 13)}${X.TYPE[draft.type]}</i><i>还没建</i></span></div>` : "";
    let body = "", fold = null;
    const flush = () => { if (!fold) return; const cnt = fold.keys.reduce((n, k) => n + Object.values(rowsAt.get(k)).flat().length, 0); const [a, b] = [fold.keys[0], fold.keys.at(-1)]; const open = A.ui.unfold.includes(fold.keys[0]); const lab = Number.isFinite(a) ? (() => { const [x, y] = [X.dayN(w, a), X.dayN(w, b)]; return x && y ? (x === y ? `第 ${x} 天` : `第 ${x} 到 ${y} 天`) : `${X.yearText(w, c.dayParts(a).year)}起`; })() : ""; if (open) body += fold.keys.map(rowHtml).join(""); else body += `<div class="lr fold"><button data-act="unfold" data-key="${fold.keys[0]}"><b>${cnt} 拍</b><span>${lab}</span>${icon("chevron-down", 14)}</button></div>`; fold = null; };
    const rowHtml = (k) => {
        const r = rowsAt.get(k), n = Number.isFinite(k) ? X.dayN(w, k) : null;
        const lab = !Number.isFinite(k) ? "" : A.ui.naming === "n" && n ? `<b>第 ${n} 天</b>` : (() => { const p = c.dayParts(k); return `<b>${esc(w.calendar.months[p.month].name)} ${p.day}</b>${n ? `<small>第 ${n} 天</small>` : `<small>${X.yearText(w, p.year)}</small>`}`; })();
        const again = Number.isFinite(k) ? redone(w, k).length : 0;
        const dcell = draft ? `<div class="lc is-draft">${k === rowOf[draft.cut] ? dcol : draft.copy.filter((id) => rowOf[id] === k).map((id) => `<div class="lb is-copy" data-node="copy-${id}"><span>${esc(w.beats[id].text)}</span><small><i>带过去一份</i></small></div>`).join("")}</div>` : "";
        return `<div class="lr${again ? " twice" : ""}"><div class="ld">${lab}${again ? `<em>${again + 1} 遍</em>` : ""}</div>${cols.map((id) => `<div class="lc${line === id ? " on" : ""}">${(r[id] || []).map((b) => beat(b, id)).join("")}${id !== "main" && !w.orders[id].length && rowOf[M.lineOf(w, id).cut] === k ? `<div class="stub" data-node="s-${id}">还没有拍</div>` : ""}</div>`).join("")}${dcell}</div>`;
    };
    keys.forEach((k) => {
        const early = k < cutKey;
        if (hot.has(k) && !early) { flush(); body += rowHtml(k); } else { if (fold && fold.early !== early) flush(); fold ||= {early, keys: []}; fold.keys.push(k); }
    });
    flush();
    const links = [...w.lines.map((l) => ({id: l.id, cut: l.cut, trigger: l.trigger, type: l.type, on: line === l.id || A.ui.lineInfo === l.id, first: w.orders[l.id][0] || `s-${l.id}`})), ...(draft && draft.cut ? [{id: "draft", cut: draft.cut, trigger: draft.type === "rollback" ? draft.trigger : null, type: draft.type, on: true, first: null}] : [])];
    return `${head("世界线", d && d.pick ? "点一拍，从它之后分出去" : `${cols.length} 条`, "")}<div class="lines" style="--n:${cols.length + (draft ? 1 : 0)}" data-links="${esc(JSON.stringify(links))}"><div class="lr lheads"><div class="ld"></div>${cols.map((id) => `<div class="lc">${headOf(id)}</div>`).join("")}${draft ? "<div class=\"lc\"></div>" : ""}</div>${body}<div class="lr ltails"><div class="ld"></div>${cols.map((id) => `<div class="lc${line === id ? " on" : ""}">${tail(id)}</div>`).join("")}${draft ? "<div class=\"lc is-draft\"></div>" : ""}</div><svg class="wires" aria-hidden="true"></svg></div>`;
}

/* ---------- 历法：在同一张纸上裁 ---------- */
function calendarPaper(w) {
    const {draft: d, ok, problems, sheet} = A.ui.cal;
    const cal = d.calendar;
    const narrow = A.narrow();
    const gutter = narrow ? 168 : 212;
    const leap = (cal.leap || [])[0];
    const daysOf = (m, i) => (sheet === "leap" && leap && leap.months && leap.months[m.id] !== undefined ? leap.months[m.id] : m.days);
    // 已有的说法用到了哪一天：裁掉的格子里有没有东西，当场看得见。
    const used = [];
    const lenIn = (m, i, year) => { let n = Number(m.days) || 0; for (const l of cal.leap || []) if (year !== null && M.T.mod(year, l.every || 1) === (l.offset || 0) && l.months && l.months[m.id] !== undefined) n = l.months[m.id]; return n; };
    for (const id in w.beats) w.beats[id].when.forEach((s) => {
        const i = s.kind === "date" && s.day ? cal.months.findIndex((m) => m.id === s.month) : -1;
        if (i < 0) return;
        const era = s.era && (cal.eras || []).find((e) => e.id === s.era);
        used.push({id, s, lost: s.day > lenIn(cal.months[i], i, era ? era.start + s.year - 1 : s.era ? null : s.year)});
    });
    const most = Math.max(20, ...cal.months.map((m, i) => Number(daysOf(m, i)) || 0), ...used.map((u) => u.s.day)) + 2;
    const cw = Math.min(24, Math.floor((A.paperWidth() - (narrow ? 28 : 48) - gutter - (used.some((u) => u.lost) ? (narrow ? 44 : 128) : 0)) / most));
    const rows = cal.months.map((m, i) => {
        const n = Math.max(0, Number(daysOf(m, i)) || 0);
        const mine = used.filter((u) => u.s.month === m.id);
        const reach = Math.max(n, ...mine.map((u) => u.s.day));
        const beyond = mine.filter((u) => u.lost);
        const hitAt = (k) => mine.some((u) => u.s.day === k);
        // 格子窄的时候数字会挤到邻格：有事的日子优先，邻着的让开。
        const show = (k) => (cw < 12 && hitAt(k) || k === n + 1 && cw < 15 ? false : cw >= 15 ? hitAt(k) || k === 1 || k % 6 === 0 : hitAt(k) ? !hitAt(k - 1) : (k === 1 || k % 6 === 0) && !hitAt(k - 1) && !hitAt(k + 1) && k !== n);
        let cells = "";
        for (let k = 1; k <= Math.min(reach, 80); k += 1) {
            const hit = mine.filter((u) => u.s.day === k);
            cells += `<span class="c${k > n ? " off" : ""}${hit.length ? (hit.some((u) => u.lost) ? " lost" : k > n ? " kept" : " has") : ""}" ${hit.length ? `title="${esc(hit.map((u) => w.beats[u.id].text).join("\n"))}"` : ""}>${show(k) ? k : ""}</span>`;
        }
        const bad = problems.filter((p) => p.key === `month-${i}`);
        return `<div class="cr" data-row="${i}"><div class="cn"><span class="mv"><button data-act="cal-move" data-i="${i}" data-by="-1" aria-label="${esc(m.name)}往前挪" ${i === 0 ? "disabled" : ""}>${icon("arrow-up", 13)}</button><button data-act="cal-move" data-i="${i}" data-by="1" aria-label="${esc(m.name)}往后挪" ${i === cal.months.length - 1 ? "disabled" : ""}>${icon("arrow-down", 13)}</button></span><input class="in nm" data-cal="months.${i}.name" value="${esc(m.name)}" aria-label="第 ${i + 1} 个月的名字"><input class="in nd${bad.length ? " bad" : ""}" type="number" min="1" data-cal="${sheet === "leap" && leap ? `leap.0.months.${m.id}` : `months.${i}.days`}" value="${esc(daysOf(m, i))}" aria-label="${esc(m.name)}的天数"></div><div class="cs" style="--cw:${cw}px">${cells}<button class="grip" style="left:${Math.min(n, 80) * cw + 2}px" data-grip="${i}" aria-label="拖动改${esc(m.name)}的天数，现在 ${n} 天" title="拖动裁长短"></button>${beyond.length ? `<span class="fell" style="left:${reach * cw + 10}px">${beyond.length === 1 && !narrow ? esc(`「${X.cut(beyond[0].s.quote || w.beats[beyond[0].id].text, 6)}」`) : `${beyond.length} 句`}</span>` : ""}${bad.length ? `<span class="cerr" role="alert">${esc(bad.map((x) => x.text).join("；"))}</span>` : ""}</div><button class="ib del" data-act="cal-del" data-i="${i}" aria-label="删掉${esc(m.name)}${mine.length ? `，${mine.length} 句在用` : ""}" title="${mine.length ? `${mine.length} 句在用` : "没有句子在用"}" ${cal.months.length === 1 ? "disabled" : ""}>${icon("trash-2", 14)}</button></div>`;
    }).join("");
    let foot = "";
    if (ok) {
        const c = M.compile(cal);
        const wd = {...w, calendar: cal, dayOne: d.dayOne};
        const len = (y) => c.monthDays(y).reduce((a, b) => a + b, 0);
        const y0 = M.dayOneOk(wd) ? c.dayParts(Math.floor(M.T.dayOneTick(c, d.dayOne) / c.ticksPerDay)).year : 1;
        const base = cal.months.reduce((a, m) => a + m.days, 0);
        const leaps = [];
        for (let y = y0 - 8; y < y0 + 9 && leap; y += 1) if (len(y) !== base) leaps.push(X.yearText(wd, y));
        const at = (k) => { const x = M.T.dateOfDayNumber(c, d.dayOne, k); return x ? X.statement(wd, {kind: "date", ...x}) : ""; };
        foot = `<dl class="calsum"><div><dt>一年</dt><dd>${base} 天${leaps.length ? `，闰年 ${len(y0 - 8 + 0) === base ? Math.max(...[...Array(17)].map((_, k) => len(y0 - 8 + k))) : len(y0 - 8)} 天` : ""}</dd></div>${leaps.length ? `<div><dt>附近的闰年</dt><dd>${esc(leaps.join("、"))}</dd></div>` : ""}${M.dayOneOk(wd) ? `<div><dt>第 1 天</dt><dd>${esc(at(1))}</dd></div><div><dt>第 100 天</dt><dd>${esc(at(100))}</dd></div>` : `<div><dt>第 1 天</dt><dd class="danger">不在这份历法里</dd></div>`}</dl>`;
    }
    return `${head("历法", `一年 ${cal.months.length} 个月`, leap ? `<div class="seg" role="group" aria-label="看平年还是闰年"><button data-act="cal-sheet" data-v="plain" aria-pressed="${sheet !== "leap"}">平年</button><button data-act="cal-sheet" data-v="leap" aria-pressed="${sheet === "leap"}">闰年</button></div>` : "")}<div class="cal">${rows}</div><button class="lnk add" data-act="cal-add">${icon("plus", 14)}加一个月</button>${foot}`;
}

window.P = {items, clip, redone, serialOf, ages, allPaper, yearPaper, monthPaper, dayPaper, knotPaper, linesPaper, calendarPaper, countText, counts};
})();
