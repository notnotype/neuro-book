/*
 * 页边：一拍的时间与写法、没落格的拍、问题、世界线的细节与建分叉、历法的设置与影响。
 */
(function () {
"use strict";
const {M, X, A} = window;
const {esc, icon} = X;
const S = window.SAMPLE;
const btn = (act, text, {data = "", k = "", off = "", ic = ""} = {}) => `<button class="btn ${k}" data-act="${act}" ${data} ${off ? `disabled title="${esc(off)}"` : ""}>${ic ? icon(ic, 14) : ""}${text}</button>`;
const lnk = (act, text, data = "") => `<button class="lnk" data-act="${act}" ${data}>${text}</button>`;
const opts = (list, value) => list.map(([v, t]) => `<option value="${esc(v)}"${String(v) === String(value) ? " selected" : ""}>${esc(t)}</option>`).join("");
const TELL = {conflict: "不可确定", relative: "相对", invalid: "历法里没有", quote: "只有原话", none: "没有时间", unplaced: "没排先后"};

/* ---------- 写一句时间 ---------- */
function readings(w, id, text, ref) {
    if (!text.trim()) return [];
    const list = M.T.readChineseTime(text.trim(), {calendar: w.calendar, fuzzy: w.fuzzy, dayOne: M.dayOneOk(w) ? w.dayOne : undefined, ref}).map((c) => ({...c, statement: {...c.statement, basis: {kind: "author"}}}));
    // “第二天”既可能是故事的第 2 天，也可能是接着参照往后一天：两种都给出来，由作者挑。
    if (/^(第二天|次日|翌日|隔天)$/.test(text.trim()) && ref) list.push({statement: {kind: "after", of: ref, gap: {min: 1, max: 1, unit: "day"}, quote: text.trim(), basis: {kind: "author"}}, rule: "next-day", assumed: []});
    return list;
}
const KINDS = [["date", "哪一天"], ["after", "在某拍之后"], ["before", "在某拍之前"], ["same", "和某拍同时"], ["lasts", "持续多久"], ["age", "某人几岁"], ["birth", "某人出生"]];
function formStatement(w, f) {
    const n = (v) => (v === "" || v === undefined ? undefined : Number(v));
    const gap = () => { const a = n(f.min) ?? 0, b = n(f.max); return {min: a, ...(b === undefined ? {} : {max: b}), unit: f.unit}; };
    const base = {...(f.quote ? {quote: f.quote} : {}), basis: {kind: f.basis || "author"}};
    if (f.kind === "date") {
        const out = {kind: "date", ...(f.era ? {era: f.era} : {}), year: n(f.year)};
        if (f.month) out.month = f.month;
        if (f.month && n(f.day)) { out.day = n(f.day); if (f.period) out.period = f.period; }
        if (f.approx) out.approx = true;
        if (f.uncertain) out.uncertain = true;
        return {...out, ...base};
    }
    if (f.kind === "same") return {kind: "after", of: f.of, gap: {min: 0, max: 0, unit: "minute"}, ...base};
    if (f.kind === "after" || f.kind === "before") return {kind: f.kind, of: f.of, gap: f.word ? {word: f.word} : gap(), ...base};
    if (f.kind === "lasts") return {kind: "lasts", lasts: f.word ? {word: f.word} : gap(), ...base};
    if (f.kind === "age") return {kind: "age", who: f.who, years: {min: n(f.min) ?? 0, max: n(f.max) ?? n(f.min) ?? 0}, ...base};
    return {kind: "birth", who: f.who, ...base};
}
function toForm(s, ref) {
    const f = {kind: s.kind, unit: "day", min: 1, max: 1, of: ref, who: "e1", ...s, quote: s.quote || "", basis: s.basis ? s.basis.kind : "author"};
    const g = s.gap || s.lasts;
    if (g) Object.assign(f, {word: g.word || "", min: g.min ?? "", max: g.max ?? "", unit: g.unit || "day"});
    if (s.years) Object.assign(f, {min: s.years.min, max: s.years.max});
    if (s.kind === "after" && s.gap && s.gap.min === 0 && s.gap.max === 0) f.kind = "same";
    return f;
}
/** 编辑中的这句现在读成什么；没有可存的说法时 statement 为 null。 */
function current(w) {
    const p = A.ui.compose;
    if (p.mode === "form") {
        const s = formStatement(w, p.form);
        const bad = (s.kind === "date" && !Number.isFinite(s.year)) || ((s.kind === "after" || s.kind === "before") && !s.of) ? ["缺一项"] : M.T.validateStatements([s], w.calendar, p.id);
        return {list: [], statement: bad.length ? null : s, bad: bad.length > 0};
    }
    const list = readings(w, p.id, p.text, p.ref);
    return {list, statement: list.length ? list[Math.min(p.pick, list.length - 1)].statement : null};
}
function nextWhen(w, statement) {
    const p = A.ui.compose, when = [...w.beats[p.id].when];
    if (p.index === null) when.push(statement); else when[p.index] = {...statement, basis: when[p.index].basis || statement.basis};
    return when;
}
/** 试算：把这句放进去，算出落在哪、多出哪些问题、解开哪些。 */
function tryout(w) {
    const p = A.ui.compose;
    if (!p) return null;
    const cur = current(w);
    if (!cur.statement) return {...cur, out: null};
    const line = lineFor(w, p.id);
    const next = M.setWhen(w, p.id, nextWhen(w, cur.statement));
    const s = M.solve(next, line);
    const r = s.range(p.id).start;
    return {...cur, line, next, r, d: M.diff(w, next, line), out: r.state};
}
const lineFor = (w, id) => (M.solve(w, A.ui.line).seq.includes(id) ? A.ui.line : w.beats[id].line);
function landing(w, line, id, r) {
    const s = M.solve(w, line);
    if (r.state === "ok" && r.anchored) return X.range(w, r.lo, r.hi, {mode: A.ui.naming});
    if (r.state === "conflict") return "不可确定";
    if (r.state === "ok") {
        const mate = s.seq.find((x) => x !== id && s.net.component(x) !== undefined && s.net.component(x) === s.net.component(id));
        if (mate) { const b = s.net.between(mate, id); if (b.state === "ok") return `和${X.name(w, mate, 10)}隔 ${gapText(w, b)}，两拍都没有日期`; }
    }
    return "没有日期";
}
function gapText(w, b) {
    const c = M.compile(w.calendar);
    const [lo, hi] = b.hi < 0 ? [-b.hi, -b.lo] : [b.lo, b.hi];
    if (!Number.isFinite(hi)) return `${X.days(w, Math.max(0, lo))}以上`;
    const a = lo / c.ticksPerDay, z = hi / c.ticksPerDay;
    return z < 1 ? (c.ticksPerHour ? `${Math.round(Math.max(0, lo) / c.ticksPerHour)} 到 ${Math.round(hi / c.ticksPerHour)} 小时` : "一天之内") : Math.round(a) === Math.round(z) ? `${Math.round(a)} 天` : `${Math.max(0, Math.round(a))} 到 ${Math.round(z)} 天`;
}
function deltas(w, line, d, after) {
    const row = (p, k) => `<li class="${k}">${icon(k === "bad" ? "triangle-alert" : "check", 13)}<span>${k === "bad" ? "" : "解开："}${esc(X.issue(k === "bad" ? after : w, line, p).title)}</span></li>`;
    return d.added.length || d.gone.length ? `<ul class="delta">${d.gone.map((p) => row(p, "good")).join("")}${d.added.map((p) => row(p, "bad")).join("")}</ul>` : "";
}
/** 只有这块随输入刷新；输入框自己不重画，中文输入法才不会被打断。 */
function resultHtml(w) {
    const p = A.ui.compose, t = tryout(w);
    if (p.mode === "text" && !p.text.trim()) return "";
    let html = "";
    if (t.list.length > 1) html += `<div class="cands" role="radiogroup" aria-label="读成哪一种">${t.list.map((c, i) => `<button role="radio" aria-checked="${i === p.pick}" class="cand" data-act="cand" data-i="${i}">${esc(X.statement(w, c.statement))}</button>`).join("")}</div>`;
    if (!t.statement) html += p.mode === "form" ? `<p class="unread">还差一项</p>` : `<p class="unread">读不出是什么时候</p>`;
    else {
        const assumed = t.list.length && t.list[Math.min(p.pick, t.list.length - 1)].assumed.length ? "，年份按第 1 天那年" : "";
        html += `<dl class="res"><div><dt>读成</dt><dd>${esc(X.statement(w, t.statement))}${assumed}</dd></div><div><dt>落在</dt><dd class="big">${esc(landing(t.next, t.line, p.id, t.r))}</dd></div></dl>${deltas(w, t.line, t.d, t.next)}`;
    }
    return `${html}<div class="acts">${t.statement ? btn("save-when", p.index === null ? "写上" : "改好", {k: "pri"}) : ""}${p.mode === "text" ? btn("save-quote", "只存原话", {k: t.statement ? "" : "pri"}) : ""}${btn("cancel-compose", "取消")}</div>`;
}
function composer(w, id) {
    const p = A.ui.compose;
    if (!p || p.id !== id) return "";
    const seq = M.solve(w, lineFor(w, id)).seq.filter((x) => x !== id);
    const refs = seq.map((x) => [x, X.cut(w.beats[x].text, 16)]);
    const tabs = `<div class="seg mini" role="group" aria-label="怎么写"><button data-act="compose-mode" data-v="text" aria-pressed="${p.mode === "text"}">一句话</button><button data-act="compose-mode" data-v="form" aria-pressed="${p.mode === "form"}">逐项填</button></div>`;
    let body;
    if (p.mode === "text") body = `<input class="in say-in" data-in="text" value="${esc(p.text)}" placeholder="三天后" aria-label="这一拍的时间" autocomplete="off"><label class="fr"><span>参照</span><select class="in" data-in="ref">${opts(refs, p.ref)}</select></label>`;
    else {
        const f = p.form, words = Object.keys(w.fuzzy.words);
        const field = (label, inner) => `<label class="fr"><span>${label}</span>${inner}</label>`;
        const num = (k, label) => `<input class="in n" type="number" data-form="${k}" value="${esc(f[k] ?? "")}" aria-label="${label}">`;
        const sel = (k, list, label) => `<select class="in" data-form="${k}" aria-label="${label}">${opts(list, f[k] ?? "")}</select>`;
        const gapRow = field("隔多久", `<span class="row">${sel("word", [["", "填数"], ...words.map((x) => [x, x])], "用哪个词")}${f.word ? `<em>${esc(X.gap(w, {word: f.word}).replace(/^[^（]*（|）$/g, ""))}</em>` : `${num("min", "最少")}<em>到</em>${num("max", "最多")}${sel("unit", Object.entries(X.UNIT), "单位")}`}</span>`);
        body = field("说的是", sel("kind", KINDS, "这句说的是什么"));
        if (f.kind === "date") body += field("年", `<span class="row">${(w.calendar.eras || []).length ? sel("era", w.calendar.eras.map((e) => [e.id, e.name]), "纪") : ""}${num("year", "年")}</span>`) + field("月日", `<span class="row">${sel("month", [["", "不知道"], ...w.calendar.months.map((m) => [m.id, m.name])], "月")}${num("day", "日")}</span>`) + ((w.calendar.periods || []).length ? field("时段", sel("period", [["", "不写"], ...w.calendar.periods.map((x) => [x.id, x.name])], "时段")) : "") + `<div class="checks"><label><input type="checkbox" data-form="approx"${f.approx ? " checked" : ""}>约</label><label><input type="checkbox" data-form="uncertain"${f.uncertain ? " checked" : ""}>没把握</label></div>`;
        else if (f.kind === "same") body += field("哪一拍", sel("of", refs, "哪一拍"));
        else if (f.kind === "after" || f.kind === "before") body += field("哪一拍", sel("of", refs, "哪一拍")) + gapRow;
        else if (f.kind === "lasts") body += gapRow;
        else if (f.kind === "age") body += field("谁", sel("who", X.PEOPLE.map((x) => [x.id, x.name]), "谁")) + field("几岁", `<span class="row">${num("min", "最小")}<em>到</em>${num("max", "最大")}</span>`);
        else body += field("谁", sel("who", X.PEOPLE.map((x) => [x.id, x.name]), "谁"));
        body += field("原话", `<input class="in" data-form="quote" value="${esc(f.quote)}">`) + field("依据", sel("basis", [["author", "作者"], ["telling", "正文"], ["inferred", "推断"]], "依据"));
    }
    return `<section class="compose" aria-label="写时间">${tabs}${body}<div class="result" id="result" aria-live="polite">${resultHtml(w)}</div></section>`;
}

/* ---------- 一拍 ---------- */
function basisOf(s) {
    const b = s.basis;
    if (!b) return "";
    return b.kind === "inferred" && b.note ? `推断自${b.note}` : X.BASIS[b.kind];
}
function edges(w, line, id) {
    const s = M.solve(w, line);
    const r = s.range(id).start;
    if (r.state !== "ok" || !r.anchored) return "";
    const by = (refs) => [...new Set((refs || []).map((x) => (typeof x === "string" ? x : x.ref)).filter((x) => s.refs.has(x)).map((x) => s.refs.get(x).beat))].filter((x) => x !== id);
    const c = M.compile(w.calendar);
    const why = r.lo === r.hi || Math.floor(r.lo / c.ticksPerDay) === Math.floor(r.hi / c.ticksPerDay) ? "" : `<div class="edges"><span>最早 ${esc(X.range(w, r.lo, r.lo, {mode: A.ui.naming, near: true}).replace(/ \d+:\d+$/, ""))}</span><span>最晚 ${esc(X.range(w, r.hi, r.hi, {mode: A.ui.naming, near: true}).replace(/ \d+:\d+$/, ""))}</span></div>`;
    const from = by([...((r.earliest || {}).refs || []), ...((r.latest || {}).refs || [])]);
    return why + (from.length ? `<div class="from"><span>由这些拍推出</span>${from.slice(0, 4).map((x) => lnk("sel", esc(X.cut(w.beats[x].text, 12)), `data-id="${x}"`)).join("")}</div>` : "");
}
function beatPanel(w) {
    const id = A.ui.sel;
    if (!id || !w.beats[id]) return `<div class="none-sel">${icon("locate-fixed", 20)}<p>没有选中的拍</p></div>`;
    const b = w.beats[id], line = lineFor(w, id), s = M.solve(w, line);
    const state = M.stateOf(w, line, id), r = s.range(id);
    const loose = Object.values(w.loose).some((l) => l.includes(id));
    const gone = line !== A.ui.line && A.ui.line !== "main" && M.wiped(w, A.ui.line).includes(id);
    const issues = s.pending.filter((p) => (p.beats || []).includes(id));
    const place = loose ? "没排先后，也就没有时间" : state === "anchored" ? X.range(w, r.start.lo, r.start.hi, {mode: A.ui.naming}) : landing(w, line, id, r.start) === "没有日期" ? TELL[state] : landing(w, line, id, r.start);
    const second = state === "anchored" ? X.range(w, r.start.lo, r.start.hi, {mode: A.ui.naming === "n" ? "date" : "n"}) : "";
    const lasts = b.when.some((x) => x.kind === "lasts") && r.end.state === "ok" && r.end.anchored ? `<p class="till">到 ${esc(X.range(w, r.end.lo, r.end.hi, {mode: A.ui.naming}))}</p>` : "";
    const says = b.when.map((x, i) => {
        const why = s.invalidOf.get([...s.refs.entries()].find(([, v]) => v.beat === id && v.index === i)?.[0]);
        if (A.ui.compose && A.ui.compose.id === id && A.ui.compose.index === i) return `<li class="editing">${composer(w, id)}</li>`;
        return `<li class="${why ? "bad" : ""}">${x.quote ? `<q>${esc(x.quote)}</q>` : ""}<span class="mean">${x.kind === "quote" ? "只有原话" : esc(X.statement(w, x))}</span>${why ? `<span class="why">${icon("triangle-alert", 13)}${esc(X.invalid(w, x, why))}</span>` : ""}<span class="say-f"><small>${esc(basisOf(x))}</small><span>${lnk("edit-when", "改", `data-i="${i}"`)}${x.quote && x.kind !== "quote" ? lnk("quote-when", "只留原话", `data-i="${i}"`) : ""}${lnk("drop-when", "去掉", `data-i="${i}"`)}</span></span></li>`;
    }).join("");
    const composing = A.ui.compose && A.ui.compose.id === id;
    const cast = b.cast.map((who) => `<li><b class="seal">${X.seal(who)}</b><span>${X.person(who).name}</span><em>${ageWord(s, w, id, who)}</em></li>`).join("");
    const ch = b.chapter && X.chapter(b.chapter);
    const canFork = !loose && w.beats[id].line === A.ui.line || M.sequence(w, A.ui.line).includes(id);
    const at = M.sequence(w, A.ui.line).indexOf(id);
    return `<article class="beat"><h2>${esc(b.text)}</h2>${b.description ? `<p class="desc">${esc(b.description)}</p>` : ""}
    <div class="where st-${state}${gone ? " gone" : ""}"><strong>${esc(place)}</strong>${second && second !== place ? `<span>${esc(second)}</span>` : ""}${lasts}${gone ? `<span class="gone-t">${icon("rewind", 13)}在「${esc(M.lineOf(w, A.ui.line).name)}」里被抹掉了</span>` : ""}${b.written ? "" : `<span>还没写</span>`}</div>${edges(w, line, id)}
    ${issues.map((p) => `<button class="iss" data-act="open-issue" data-key="${esc(p.key)}">${icon("triangle-alert", 14)}<span>${esc(X.issue(w, line, p).title)}</span></button>`).join("")}
    ${b.when.length ? `<ul class="whens">${says}</ul>` : ""}
    ${loose ? `<div class="acts">${btn("place-loose", "排到这条线最后", {data: `data-id="${id}"`, k: "pri"})}</div>` : composing ? (A.ui.compose.index === null ? composer(w, id) : "") : `<div class="acts">${btn("compose", b.when.length ? "再写一句时间" : "写时间", {k: b.when.length ? "" : "pri", ic: "plus"})}${btn("pick-day", A.ui.place === id ? "点一天，或取消" : "放到某一天", {ic: "locate-fixed"})}</div>`}
    ${cast ? `<h3>在场</h3><ul class="castl">${cast}</ul>` : ""}
    <h3>去别处看</h3><div class="jumps">${jump("text", "book-open", ch ? `正文，第 ${ch.id} 章 ${ch.title}` : "正文", !b.written ? "还没写" : !b.chapter ? "没讲在哪一章" : "", id)}${jump("plan", "columns-3", "章节编排", b.chapter ? "" : "还没排进哪一章", id)}${jump("graph", "workflow", "因果网", "", id)}${state === "anchored" && !loose ? `<button class="jump" data-act="locate" data-id="${id}">${icon("locate-fixed", 15)}<span>在历纸上看这一天</span></button>` : ""}</div>
    ${canFork ? `<h3>另起一条线</h3><div class="acts">${btn("fork-from", "从这里分叉", {data: `data-id="${id}"`, ic: "git-branch"})}${btn("fork-back", "从这里倒回", {data: `data-id="${id}"`, ic: "rewind", off: at <= 0 ? "前面没有拍可以倒回去" : ""})}</div>` : ""}</article>`;
}
const jump = (to, ic, text, off, id) => `<button class="jump" data-act="jump" data-to="${to}" data-id="${id}" ${off ? "disabled" : ""}>${icon(ic, 15)}<span>${esc(text)}</span>${off ? `<small>${off}</small>` : ""}</button>`;
function ageWord(s, w, id, who) {
    if (!s.seq.includes(id)) return "不知道";
    const a = s.age(id, who);
    if (a.disagree) return `${X.age(a)}，两句说法不一致`;
    if (a.reason === "birth-ambiguous") return "两条出生，算不出";
    return X.age(a);
}

/* ---------- 没落格 ---------- */
function looseGroups(w, line) {
    const s = M.solve(w, line);
    const g = {conflict: [], relative: [], quote: [], none: [], invalid: [], unplaced: [...(w.loose[line] || [])]};
    for (const id of s.seq) { const st = M.stateOf(w, line, id); if (g[st]) g[st].push(id); }
    return g;
}
function looseCount(w, line) { return Object.values(looseGroups(w, line)).reduce((n, x) => n + x.length, 0); }
function loosePanel(w) {
    const line = A.ui.line, s = M.solve(w, line), g = looseGroups(w, line);
    const chip = (id, extra = "") => `<button class="lo${A.ui.sel === id ? " is-sel" : ""}" data-act="sel" data-id="${id}" data-fly="${id}"><span>${esc(w.beats[id].text)}</span>${extra}</button>`;
    const sec = (key, title, body) => (g[key].length ? `<section class="lg lg-${key}"><h3>${title}<small>${g[key].length}</small></h3>${body}</section>` : "");
    const conflict = s.pending.find((p) => p.kind === "time-conflict");
    const strips = () => {
        const seen = new Map();
        for (const id of g.relative) { const c = s.net.component(id); if (!seen.has(c)) seen.set(c, []); seen.get(c).push(id); }
        return [...seen.values()].map((ids) => {
            const b = ids.length > 1 ? s.net.between(ids[0], ids.at(-1)) : null;
            const c = M.compile(w.calendar), n = b && b.state === "ok" && Number.isFinite(b.hi) ? Math.round(b.hi / c.ticksPerDay) : 0;
            const cells = n > 0 && n < 15 ? `<div class="torn" aria-hidden="true">${[...Array(n + 1)].map((_, i) => `<i class="${i === 0 || i === n ? "on" : ""}"></i>`).join("")}</div>` : "";
            return `<div class="slip">${chip(ids[0])}${cells}<span class="gapt">${b ? `隔 ${gapText(w, b)}` : "没有日期"}</span>${ids.slice(1).map((x) => chip(x)).join("")}</div>`;
        }).join("");
    };
    const between = (id) => { const i = s.seq.indexOf(id); const f = (d) => { for (let k = i + d; k >= 0 && k < s.seq.length; k += d) if (M.stateOf(w, line, s.seq[k]) === "anchored") return s.seq[k]; }; const [a, b] = [f(-1), f(1)]; const d = (x) => { const r = s.range(x).start; return X.range(w, r.lo, r.hi, {mode: A.ui.naming, near: true}); }; return a && b ? `<small>排在${esc(d(a))}与${esc(d(b))}的两拍之间</small>` : ""; };
    const total = looseCount(w, line);
    if (!total) return `<div class="none-sel">${icon("check", 20)}<p>这条线上的拍都落了格</p></div>`;
    return `<div class="loose">${sec("conflict", "不可确定", `${conflict ? `<button class="iss" data-act="open-issue" data-key="${esc(conflict.key)}">${icon("waypoints", 14)}<span>${esc(X.issue(w, line, conflict).title)}</span></button>` : ""}${g.conflict.map((x) => chip(x)).join("")}`)}
    ${sec("relative", "只知道相隔多久", strips())}
    ${sec("quote", "只有原话", g.quote.map((id) => chip(id, `<q>${esc(w.beats[id].when.find((x) => x.kind === "quote").quote)}</q>`)).join(""))}
    ${sec("none", "没有时间", g.none.map((id) => chip(id, between(id))).join(""))}
    ${sec("invalid", "历法里没有这一天", g.invalid.map((id) => chip(id, w.beats[id].when.filter((x) => s.invalidOf.has([...s.refs.entries()].find(([, v]) => v.beat === id && v.statement === x)?.[0])).slice(0, 1).map((x) => `<small>${esc(X.statement(w, x))}</small>`).join(""))).join(""))}
    ${sec("unplaced", "带过来还没排先后", g.unplaced.map((id) => chip(id)).join(""))}</div>`;
}

/* ---------- 问题 ---------- */
function issuePanel(w) {
    const line = A.ui.line, s = M.solve(w, line);
    if (!s.pending.length) return `<div class="none-sel">${icon("check", 20)}<p>这条线上的时间都对得上</p></div>`;
    return `<ol class="issues">${s.pending.map((p) => {
        const t = X.issue(w, line, p), on = A.ui.issue === p.key;
        const ref = p.ref && s.refs.get(p.ref);
        const acts = p.kind === "time-conflict" ? btn("open-issue", on ? "正在看" : "摊开看", {data: `data-key="${esc(p.key)}"`, k: "pri", off: on ? "已经摊开" : ""}) : p.kind === "time-placement-mismatch" ? btn("move-before", "挪到它前面", {data: `data-id="${p.beat}" data-partner="${p.partner}"`, k: on ? "pri" : "", off: w.beats[p.beat].line !== w.beats[p.partner].line ? "两拍不在同一条线上" : ""}) + btn("edit-time", "改时间", {data: `data-id="${p.beat}"`}) : p.kind === "time-invalid" ? btn("edit-invalid", "改这句", {data: `data-id="${p.beat}" data-i="${ref.index}"`, k: on ? "pri" : ""}) + (ref.statement.quote ? btn("quote-invalid", "只留原话", {data: `data-id="${p.beat}" data-i="${ref.index}"`}) : "") + btn("view", "看历法", {data: `data-v="calendar"`}) : btn("fork-edit", "改倒回多久", {data: `data-line="${p.line}"`, k: "pri"});
        return `<li class="${on ? "on" : ""}"><button class="im" data-act="open-issue" data-key="${esc(p.key)}">${icon(t.icon, 16)}<span><b>${t.tag}</b>${esc(t.title)}</span></button><div class="acts">${acts}</div></li>`;
    }).join("")}</ol>`;
}

/* ---------- 世界线 ---------- */
function linePanel(w) {
    const id = A.ui.lineInfo || A.ui.line, l = M.lineOf(w, id);
    const ch = Object.entries(w.chapterLine).filter(([, v]) => v === id).map(([k]) => k);
    const here = id === A.ui.line;
    const on = here ? `<p class="cur">${icon("check", 14)}现在看的是这条线</p>` : btn("line", "换到这条线", {data: `data-line="${id}"`, k: "pri"});
    if (!l) return `<article class="line"><h2>主线</h2><div class="acts">${on}</div><dl class="res"><div><dt>拍</dt><dd>${w.orders.main.length} 拍</dd></div><div><dt>讲在</dt><dd>${ch.length} 章</dd></div></dl></article>`;
    const go = (x) => lnk("sel", esc(X.cut(w.beats[x].text, 16)), `data-id="${x}"`);
    const wiped = M.wiped(w, id);
    const bad = M.solve(w, id).pending.find((p) => p.kind === "fork-time-mismatch");
    return `<article class="line"><h2>${esc(l.name)}</h2><p class="kind">${icon(X.TYPE_ICON[l.type], 14)}${X.TYPE[l.type]}，从${l.parent === "main" ? "主线" : `「${esc(M.lineOf(w, l.parent).name)}」`}分出</p><div class="acts">${on}${btn("fork-edit", "改分叉", {data: `data-line="${id}"`})}</div>
    ${bad ? `<p class="why">${icon("triangle-alert", 13)}${esc(X.issue(w, id, bad).title)}</p>` : ""}
    <dl class="res"><div><dt>切口</dt><dd>${go(l.cut)}</dd></div>${l.type === "rollback" ? `<div><dt>触发处</dt><dd>${go(l.trigger)}</dd></div><div><dt>倒回</dt><dd>${esc(X.gap(w, l.back))}</dd></div><div><dt>落在</dt><dd>${(() => { const r = M.solve(w, id).landing; return r && r.state === "ok" && r.anchored ? esc(X.range(w, r.lo, r.hi, {mode: A.ui.naming})) : "算不出"; })()}</dd></div><div><dt>谁记得</dt><dd>${esc(X.person(l.who).name)}</dd></div><div><dt>带过去</dt><dd>${l.carry.length ? l.carry.map((x) => esc(A.carryName(x))).join("、") : "什么都没带"}</dd></div>` : ""}<div><dt>讲在</dt><dd>${ch.length ? `第 ${ch.join("、")} 章` : "还没有章讲它"}</dd></div><div><dt>后来</dt><dd>${l.end === "stop" ? "到此为止" : l.end === "return" ? "回到父线" : "还在往下讲"}</dd></div></dl>
    ${wiped.length ? `<h3>被抹掉的</h3><ul class="gonel">${wiped.map((x) => `<li>${go(x)}</li>`).join("")}</ul>` : ""}</article>`;
}
function forkPanel(w) {
    const d = A.ui.draft, seq = M.sequence(w, d.parent);
    const f = (label, inner) => `<label class="fr"><span>${label}</span>${inner}</label>`;
    const iTrig = d.trigger ? seq.indexOf(d.trigger) : seq.length;
    const beatOpts = (list) => opts(list.map((x) => [x, X.cut(w.beats[x].text, 17)]), null);
    const cuts = seq.filter((x, i) => d.type !== "rollback" || i < iTrig);
    const sel = (k, list, v) => `<select class="in" data-draft="${k}">${opts(list.map((x) => [x, X.cut(w.beats[x].text, 17)]), v)}</select>`;
    void beatOpts;
    const roll = d.type === "rollback";
    const untold = d.edit ? [] : M.untold(w, d.parent, d.cut);
    const wiped = roll && d.trigger ? seq.slice(seq.indexOf(d.cut) + 1, seq.indexOf(d.trigger) + 1) : [];
    const check = A.checkDraft();
    const span = roll ? M.solve(w, d.parent).net.between(d.cut, d.trigger) : null;
    return `<article class="line fork"><h2>${d.edit ? "改分叉" : roll ? "倒回去" : "另起一条线"}</h2>
    ${d.edit ? "" : `<div class="types" role="radiogroup" aria-label="哪一种">${Object.entries(X.TYPE).map(([k, t]) => `<button role="radio" aria-checked="${d.type === k}" data-act="draft-type" data-v="${k}" ${k === "rollback" && seq.indexOf(d.trigger || d.cut) <= 0 ? "disabled" : ""}>${icon(X.TYPE_ICON[k], 15)}${t}</button>`).join("")}</div>`}
    ${f("名字", `<input class="in" data-draft="name" value="${esc(d.name)}">`)}
    ${roll ? f("触发处", sel("trigger", seq.slice(1), d.trigger)) : ""}
    <div class="fr"><span>切口</span><span class="row">${sel("cut", cuts, d.cut).replace("<select", `<select aria-label="切口"`)}<button class="ib${d.pick ? " on" : ""}" data-act="draft-pick" aria-pressed="${d.pick}" aria-label="在图上点切口" title="在图上点切口">${icon("locate-fixed", 15)}</button></span></div>
    ${roll ? f("谁记得", `<select class="in" data-draft="who">${opts(X.PEOPLE.map((x) => [x.id, x.name]), d.who)}</select>`) + `<div class="fr"><span>倒回多久</span><span class="row"><input class="in n" type="number" min="0" data-draft="back.min" value="${esc(d.back.min)}" aria-label="最少"><em>到</em><input class="in n" type="number" min="0" data-draft="back.max" value="${esc(d.back.max)}" aria-label="最多"><select class="in" data-draft="back.unit" aria-label="单位">${opts(Object.entries(X.UNIT), d.back.unit)}</select></span></div>${span && span.state === "ok" && Number.isFinite(span.hi) ? `<p class="hint">两拍相隔 ${gapText(w, span)}</p>` : ""}${check.bad ? `<p class="why">${icon("triangle-alert", 13)}${esc(check.bad)}</p>` : ""}
    <h3>带过去</h3><div class="checks col">${A.carryable(d.who).map((x) => `<label><input type="checkbox" data-act="draft-carry" data-path="${x.path}"${d.carry.some((c) => c.path === x.path) ? " checked" : ""}>${esc(A.carryName(x))}</label>`).join("") || `<p class="hint">这个人没有可带的状态</p>`}</div>` : ""}
    ${wiped.length ? `<h3>会被抹掉<small>${wiped.length}</small></h3><ul class="gonel">${wiped.map((x) => `<li>${esc(w.beats[x].text)}</li>`).join("")}</ul>` : ""}
    ${untold.length ? `<h3>还没讲的，带一份过去<small>${d.copy.length} / ${untold.length}</small></h3><div class="checks col">${untold.map((x) => `<label><input type="checkbox" data-act="draft-copy" data-id="${x}"${d.copy.includes(x) ? " checked" : ""}>${esc(w.beats[x].text)}</label>`).join("")}</div>` : ""}
    <div class="acts stick">${btn("draft-submit", d.edit ? "改好" : roll ? "倒回去" : "建这条线", {k: "pri", off: check.block || ""})}${btn("draft-cancel", "取消")}</div></article>`;
}

/* ---------- 历法 ---------- */
const TEMPLATES = {
    gregorian: {name: "公历", icon: "calendar-days", make: () => ({calendar: S.gregorian.calendar, dayOne: S.gregorian.dayOne})},
    old: {name: "古风纪年", icon: "scroll-text", make: () => ({calendar: {version: 1, unit: "minute", hoursPerDay: 24, minutesPerHour: 60, months: ["正月", "二月", "三月", "四月", "五月", "六月", "七月", "八月", "九月", "十月", "冬月", "腊月"].map((name, i) => ({id: `l${i + 1}`, name, days: 30})), eras: [{id: "e1", name: "元启", start: 1}], periods: [..."子丑寅卯辰巳午未申酉戌亥"].map((n, i) => ({id: `h${i}`, name: `${n}时`, from: (i * 2 + 23) % 24, to: (i * 2 + 1) % 24}))}, dayOne: {era: "e1", year: 1, month: "l1", day: 1}})},
    star: {name: "星历", icon: "moon", make: () => ({calendar: S.custom.calendar, dayOne: S.custom.dayOne})},
};
function calPanel(w) {
    const {draft: d, problems, dirty, impact, ok, mode, jsonErr} = A.ui.cal;
    const cal = d.calendar;
    const err = (key) => problems.filter((p) => p.key === key).map((p) => `<p class="why" role="alert">${icon("triangle-alert", 13)}${esc(p.text)}</p>`).join("");
    const inp = (path, v, {type = "text", label = "", k = "", min = ""} = {}) => `<input class="in ${k}" type="${type}" ${min !== "" ? `min="${min}"` : ""} data-cal="${path}" value="${esc(v ?? "")}" aria-label="${esc(label)}">`;
    const leap = cal.leap || [];
    const sec = (key, title, body, open) => `<details class="cg" data-key="${key}" ${A.ui.cal.open.includes(key) || open ? "open" : ""}><summary data-act="cal-open" data-key="${key}">${icon("chevron-right", 14)}${title}</summary><div>${body}</div></details>`;
    const has = (re) => problems.some((p) => re.test(p.key));
    const form = mode === "json" ? `<textarea class="in json" data-json spellcheck="false" aria-label="历法的 JSON">${esc(A.ui.cal.json)}</textarea>${jsonErr ? `<p class="why" role="alert">${icon("triangle-alert", 13)}${esc(jsonErr)}</p>` : ""}${problems.length ? `<ul class="delta">${problems.map((p) => `<li class="bad">${icon("triangle-alert", 13)}<span>${esc(p.text)}</span></li>`).join("")}</ul>` : ""}` : `
    ${A.ui.cal.stored ? `<p class="why">${icon("triangle-alert", 13)}存着的这份有 ${problems.length || A.ui.cal.stored} 处不对，现在按上一份能用的算</p>` : ""}${err("version")}${err("all")}${err("months")}
    <div class="tpl" role="group" aria-label="从模板开始">${Object.entries(TEMPLATES).map(([k, t]) => `<button data-act="cal-tpl" data-v="${k}" aria-pressed="${JSON.stringify(t.make().calendar) === JSON.stringify(cal)}">${icon(t.icon, 15)}${t.name}</button>`).join("")}</div>
    ${sec("day1", "第 1 天", `<div class="row">${(cal.eras || []).length ? `<select class="in" data-cal="dayOne.era" aria-label="纪">${opts(cal.eras.map((e) => [e.id, e.name]), d.dayOne.era)}</select>` : ""}${inp("dayOne.year", d.dayOne.year, {type: "number", label: "年", k: "n"})}<select class="in" data-cal="dayOne.month" aria-label="月">${cal.months.some((m) => m.id === d.dayOne.month) ? "" : `<option value="${esc(d.dayOne.month)}" selected>不在了</option>`}${opts(cal.months.map((m) => [m.id, m.name]), d.dayOne.month)}</select>${inp("dayOne.day", d.dayOne.day, {type: "number", label: "日", k: "n", min: 1})}</div>${err("dayOne")}`, has(/^dayOne/))}
    ${sec("eras", "纪年", `${(cal.eras || []).map((e, i) => `<div class="row">${inp(`eras.${i}.name`, e.name, {label: "纪的名字"})}<em>元年在</em>${inp(`eras.${i}.start`, e.start, {type: "number", label: "元年", k: "n"})}<button class="ib" data-act="cal-era-del" data-i="${i}" aria-label="删掉${esc(e.name)}">${icon("trash-2", 14)}</button></div>${err(`era-${i}`)}`).join("")}${lnk("cal-era-add", "加一个纪")}`, has(/^era/))}
    ${sec("leap", "闰年", `${leap.map((l, i) => { const [mid, days] = Object.entries(l.months || {})[0] || ["", ""]; return `<div class="row wrap"><em>每</em>${inp(`leap.${i}.every`, l.every, {type: "number", label: "每几年", k: "n", min: 1})}<em>年</em><em>从第</em>${inp(`leap.${i}.offset`, l.offset ?? 0, {type: "number", label: "从第几年起", k: "n", min: 0})}<em>年起</em><select class="in" data-cal="leap.${i}.month" aria-label="哪个月">${cal.months.some((m) => m.id === mid) ? "" : `<option selected>不在了</option>`}${opts(cal.months.map((m) => [m.id, m.name]), mid)}</select><em>有</em>${inp(`leap.${i}.months.${mid}`, days, {type: "number", label: "闰年那个月几天", k: "n", min: 1})}<em>天</em><button class="ib" data-act="cal-leap-del" data-i="${i}" aria-label="删掉这条闰年">${icon("trash-2", 14)}</button></div>${err(`leap-${i}`)}`; }).join("")}${lnk("cal-leap-add", "加一条闰年")}`, has(/^leap/))}
    ${sec("clock", "钟点与时段", `<div class="row"><em>一天</em>${inp("hoursPerDay", cal.hoursPerDay, {type: "number", label: "一天几小时", k: "n", min: 1})}<em>小时，一小时</em>${inp("minutesPerHour", cal.minutesPerHour, {type: "number", label: "一小时几分钟", k: "n", min: 1})}<em>分</em></div>${err("clock")}${(cal.periods || []).map((p, i) => `<div class="row">${inp(`periods.${i}.name`, p.name, {label: "时段名"})}${inp(`periods.${i}.from`, p.from, {type: "number", label: `${p.name}从几点`, k: "n", min: 0})}<em>到</em>${inp(`periods.${i}.to`, p.to, {type: "number", label: `${p.name}到几点`, k: "n", min: 0})}<button class="ib" data-act="cal-per-del" data-i="${i}" aria-label="删掉${esc(p.name)}">${icon("trash-2", 14)}</button></div>${err(`period-${i}`)}`).join("")}${lnk("cal-per-add", "加一个时段")}`, has(/^(clock|period)/))}
    ${sec("words", "模糊说法", Object.entries(d.fuzzy.words).map(([k, g]) => `<div class="row"><b class="word">${esc(k)}</b>${inp(`words.${k}.min`, g.min, {type: "number", label: `${k}最少`, k: "n", min: 0})}<em>到</em>${inp(`words.${k}.max`, g.max ?? "", {type: "number", label: `${k}最多`, k: "n", min: 0})}<em>${X.UNIT[g.unit]}</em></div>${err(`word-${k}`)}`).join(""), has(/^word/))}`;
    return `<div class="calform"><div class="seg mini" role="group" aria-label="怎么改"><button data-act="cal-mode" data-v="form" aria-pressed="${mode !== "json"}">逐项</button><button data-act="cal-mode" data-v="json" aria-pressed="${mode === "json"}">JSON</button></div>${form}</div>${impactHtml(w)}`;
    void dirty; void impact; void ok;
}
/** 存之前先说清会弄坏哪几句，按线分开；原来就坏的单列，不混进“新坏”。 */
function impactHtml(w) {
    const {problems, dirty, impact, ok} = A.ui.cal;
    const name = (l) => (l === "main" ? "主线" : M.lineOf(w, l).name);
    let body;
    if (!ok) body = `<p class="im-t bad">${icon("triangle-alert", 15)}${problems.length || 1} 处不对，存不了</p>`;
    else if (!dirty) body = `<p class="im-t">和存着的一样</p>`;
    else {
        const group = (key, k, title) => {
            const all = impact.filter((x) => x[key].length);
            const n = new Set(impact.flatMap((x) => x[key].map((p) => p.key))).size;
            const shown = new Set();
            return n ? `<details class="ig ${k}" ${k === "bad" ? "open" : ""}><summary>${icon(k === "good" ? "check" : "triangle-alert", 14)}${title} ${n} 处</summary>${all.map((x) => { const rows = x[key].filter((p) => !shown.has(p.key) && shown.add(p.key)); return rows.length ? `${impact.length > 1 ? `<h4>${esc(name(x.line))}</h4>` : ""}<ul>${rows.map((p) => { const src = k === "good" || k === "old" ? w : x.after; const t = X.issue(src, x.line, p); const st = p.ref && M.solve(src, x.line).refs.get(p.ref); return `<li>${st && st.statement.quote ? `<q>${esc(st.statement.quote)}</q>` : ""}<span>${esc(t.title)}</span></li>`; }).join("")}</ul>` : ""; }).join("")}</details>` : "";
        };
        const html = group("bad", "bad", "会弄坏") + group("good", "good", "会对上") + group("old", "old", "原来就不对");
        body = html || `<p class="im-t good">${icon("check", 15)}已有的话都还对得上</p>`;
    }
    return `<div class="impact" aria-live="polite"><div class="im-s">${body}</div><div class="acts">${btn("cal-save", "保存历法", {k: "pri", off: !ok ? "先改好不对的地方" : !dirty ? "没有改动" : ""})}${btn("cal-reset", "还原", {off: dirty ? "" : "没有改动"})}${w.previous && !dirty ? btn("cal-previous", "改回上一份") : ""}</div></div>`;
}

/* ---------- 整条页边 ---------- */
function margin(w) {
    const u = A.ui;
    if (u.view === "calendar") {
        const k = u.cal, n = new Set(k.impact.flatMap((x) => x.bad.map((p) => p.key))).size;
        const said = !k.ok ? `${k.problems.length} 处不对` : !k.dirty ? "没有改动" : n ? `会弄坏 ${n} 处` : "已有的话都对得上";
        return {html: calPanel(w), tabs: A.narrow() ? `<div class="mt cal-t"><button data-act="cal-panel" aria-expanded="${u.sheet}" aria-selected="${u.sheet}">${icon(u.sheet ? "chevron-down" : "settings", 14)}${u.sheet ? "收起" : "设置与影响"}</button><span class="${!k.ok || n ? "bad" : ""}">${said}</span></div>` : ""};
    }
    if (u.draft) return {tabs: "", html: `<div class="scroll">${forkPanel(w)}</div>`};
    const issues = M.solve(w, u.line).pending.length, loose = looseCount(w, u.line);
    const lines = u.view === "lines";
    const tab = lines && !["beat", "issues"].includes(u.tab) ? "line" : u.tab === "line" && !lines ? "loose" : u.tab;
    const t = (id, text, n) => `<button role="tab" aria-selected="${tab === id}" data-act="tab" data-v="${id}">${text}${n ? `<b>${n}</b>` : ""}</button>`;
    const tabs = `<div class="mt" role="tablist">${t("beat", "拍")}${lines ? t("line", "世界线") : t("loose", "没落格", loose)}${t("issues", "问题", issues)}</div>`;
    const html = tab === "beat" ? beatPanel(w) : tab === "issues" ? issuePanel(w) : tab === "line" ? linePanel(w) : loosePanel(w);
    return {tabs, html: `<div class="scroll" data-tab="${tab}">${html}</div>`};
}
window.G = {margin, resultHtml, tryout, current, nextWhen, readings, toForm, formStatement, TEMPLATES, looseCount, lineFor, ageWord, gapText, landing};
})();
