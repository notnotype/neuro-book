/* 写成人话：日期、间隔、说法、诊断、历法的问题。 */
(function () {
"use strict";
const {M} = window;
const S = window.SAMPLE;
const esc = (v) => String(v ?? "").replace(/[&<>"']/g, (c) => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"}[c]));
const icon = (name, size = 16) => `<svg class="i" width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true">${window.ICONS[name] || ""}</svg>`;
const PEOPLE = S.custom.people;
const person = (id) => PEOPLE.find((p) => p.id === id);
/** 人物的一字印：星瑕、星瑾同姓，取末字才分得开。 */
const seal = (id) => ({e1: "瑕", e2: "瑾", e3: "彗", e4: "鸢", e5: "葛"}[id]);
const chapter = (id) => S.custom.chapters.find((c) => c.id === id);
const UNIT = {minute: "分钟", hour: "小时", day: "天", month: "个月", year: "年"};
const cut = (text, n) => ([...text].length > n ? `${[...text].slice(0, n).join("")}…` : text);
const name = (w, id, n = 12) => `「${cut(w.beats[id] ? w.beats[id].text : "已经不在的拍", n)}」`;

function yearText(w, year) {
    let era;
    for (const e of w.calendar.eras || []) if (e.start <= year) era = e;
    const first = (w.calendar.eras || [])[0];
    return era ? `${era.name} ${year - era.start + 1} 年` : first ? `${first.name}前 ${first.start - year} 年` : `${year} 年`;
}
function parts(w, tick) {
    const c = M.compile(w.calendar);
    const day = Math.floor(tick / c.ticksPerDay);
    const p = c.dayParts(day);
    const rest = tick - day * c.ticksPerDay;
    return {...p, serial: day, monthName: w.calendar.months[p.month].name, hour: c.ticksPerHour ? Math.floor(rest / c.ticksPerHour) : 0, minute: c.ticksPerMinute ? rest % c.ticksPerHour : 0};
}
const two = (n) => String(n).padStart(2, "0");
const dayN = (w, serial) => {
    if (!M.dayOneOk(w)) return null;
    const c = M.compile(w.calendar);
    const n = serial - Math.floor(M.T.dayOneTick(c, w.dayOne) / c.ticksPerDay) + 1;
    return n >= 1 ? n : null;
};
/** 一天之内的那一段：正好是某个时段就写时段名，否则写钟点。 */
function clock(w, lo, hi) {
    const c = M.compile(w.calendar);
    if (!c.ticksPerHour) return "";
    const base = Math.floor(lo / c.ticksPerDay) * c.ticksPerDay;
    if (lo === base && hi === base + c.ticksPerDay - 1) return "";
    for (const p of w.calendar.periods || []) {
        const end = (p.to > p.from ? p.to : p.to + w.calendar.hoursPerDay) * c.ticksPerHour - 1;
        if (lo === base + p.from * c.ticksPerHour && hi === base + end) return p.name;
    }
    const at = (t) => { const x = parts(w, t); return `${x.hour}:${two(x.minute)}`; };
    const [a, b] = [parts(w, lo), parts(w, hi)];
    return a.serial === b.serial ? (lo === hi ? at(lo) : `${at(lo)} 到 ${at(hi)}`) : b.serial === a.serial + 1 ? `${at(lo)} 到次日 ${at(hi)}` : "";
}
/** 一个范围写成文字。mode 为 n 时写“第 N 天”（早于第 1 天仍写日期）；near 省掉年。 */
function range(w, lo, hi, {mode = "date", near = false} = {}) {
    if (!Number.isFinite(lo) && !Number.isFinite(hi)) return "不知道";
    if (!Number.isFinite(hi)) return `${range(w, lo, lo, {mode, near}).replace(/ \S+:\S+$/, "")}之后`;
    if (!Number.isFinite(lo)) return `${range(w, hi, hi, {mode, near}).replace(/ \S+:\S+$/, "")}之前`;
    const c = M.compile(w.calendar);
    const [a, b] = [parts(w, lo), parts(w, hi)];
    const t = clock(w, lo, hi);
    const overnight = b.serial === a.serial + 1 && t && lo % c.ticksPerDay !== 0;
    if (mode === "n" && dayN(w, a.serial)) {
        const [x, y] = [dayN(w, a.serial), dayN(w, b.serial)];
        return x === y || overnight ? `第 ${x} 天${t ? ` ${t}` : ""}` : `第 ${x} 到 ${y} 天`;
    }
    const y1 = near ? "" : `${yearText(w, a.year)} `;
    if (a.serial === b.serial || overnight) return `${y1}${a.monthName} ${a.day} 日${t ? ` ${t}` : ""}`;
    const wholeYears = lo === c.daysBefore(a.year) * c.ticksPerDay && hi === c.daysBefore(b.year + 1) * c.ticksPerDay - 1;
    if (wholeYears) return a.year === b.year ? yearText(w, a.year) : `${yearText(w, a.year)}到${yearText(w, b.year)}`;
    const wholeMonths = a.day === 1 && b.day === c.monthDays(b.year)[b.month];
    if (a.year === b.year && a.month === b.month) return wholeMonths ? `${y1}${a.monthName}` : `${y1}${a.monthName} ${a.day} 到 ${b.day} 日`;
    if (a.year === b.year) return wholeMonths ? `${y1}${a.monthName}到${b.monthName}` : `${y1}${a.monthName} ${a.day} 日到${b.monthName} ${b.day} 日`;
    return `${yearText(w, a.year)} ${a.monthName} ${a.day} 日到${yearText(w, b.year)} ${b.monthName} ${b.day} 日`;
}
const num = (gap) => { const [a, b] = [gap.min ?? 0, gap.max]; return b === undefined ? `${a} ${UNIT[gap.unit]}以上` : a === b ? `${a} ${UNIT[gap.unit]}` : `${a} 到 ${b} ${UNIT[gap.unit]}`; };
const gap = (w, g) => (!g ? "" : g.word ? (w.fuzzy.words[g.word] ? `${g.word}（${num(w.fuzzy.words[g.word])}）` : `${g.word}（词表里没有）`) : num(g));
const days = (w, ticks) => { const c = M.compile(w.calendar); return ticks >= c.ticksPerDay ? `${Math.round(ticks / c.ticksPerDay)} 天` : `${Math.max(1, Math.round(ticks / (c.ticksPerHour || 1)))} 小时`; };
function statement(w, s) {
    if (s.kind === "date") {
        const era = (w.calendar.eras || []).find((e) => e.id === s.era);
        // 换了历法以后名字可能查不到，退回样本历法里的名字，好让人认得是哪句。
        const old = S.custom.calendar;
        const month = s.month && ([...w.calendar.months, ...old.months, ...S.gregorian.calendar.months].find((m) => m.id === s.month) || {name: s.month});
        const p = s.period && [...(w.calendar.periods || []), ...old.periods].find((x) => x.id === s.period);
        return `${s.approx ? "约 " : ""}${era ? `${era.name} ` : s.era ? `${(old.eras.find((e) => e.id === s.era) || {name: s.era}).name} ` : ""}${s.year} 年${month ? ` ${month.name}` : ""}${s.day ? ` ${s.day} 日` : ""}${p ? ` ${p.name}` : s.hour !== undefined ? ` ${s.hour} 时` : ""}${s.uncertain ? "（没把握）" : ""}`;
    }
    if (s.kind === "after" || s.kind === "before") {
        if (s.gap && s.gap.min === 0 && s.gap.max === 0) return `和${name(w, s.of)}同时`;
        return `${name(w, s.of)}${s.kind === "after" ? "之后" : "之前"} ${gap(w, s.gap)}`;
    }
    if (s.kind === "lasts") return `持续 ${gap(w, s.lasts)}`;
    if (s.kind === "age") return `${person(s.who).name} ${s.years.min === s.years.max ? s.years.min : `${s.years.min} 到 ${s.years.max}`} 岁`;
    if (s.kind === "birth") return `${person(s.who).name}出生`;
    return "只有原话";
}
const BASIS = {telling: "正文", author: "作者", inferred: "推断"};
function age(a) {
    if (a.kind === "years") return a.min === a.max ? `${a.min} 岁` : `${a.min} 到 ${a.max} 岁`;
    if (a.kind === "atLeast") return `至少 ${a.min} 岁`;
    if (a.kind === "notBorn") return "尚未出生";
    if (a.kind === "conflict") return "不可确定";
    return "不知道";
}
function invalid(w, s, reason) {
    const c = M.compile(w.calendar);
    if (reason === "era-missing") return `这份历法没有「${(S.custom.calendar.eras.find((e) => e.id === s.era) || {name: s.era}).name}」这个纪`;
    if (reason === "month-missing") return "这份历法没有这个月";
    if (reason === "period-missing") return "这份历法没有这个时段";
    if (reason === "day-out-of-range") {
        const era = c.era(s.era);
        const year = era ? era.start + s.year - 1 : s.year;
        const m = c.monthIndex(s.month);
        return `${w.calendar.months[m].name}在这一年只有 ${c.monthDays(year)[m]} 天`;
    }
    if (reason === "word-missing") return "模糊词表里没有这个词";
    if (reason === "birth-ambiguous") return "这个人有两条出生，算不出年龄";
    if (reason === "target-missing") return "它指的那一拍已经不在了";
    return "这个时间不在历法里";
}
function issue(w, line, p) {
    if (p.kind === "time-conflict") return {tag: "打架", title: `${p.refs.length} 句话绕成一圈，对不上`, icon: "waypoints"};
    if (p.kind === "time-placement-mismatch") {
        const s = M.solve(w, line);
        const [a, b] = [s.range(p.beat).start, s.range(p.partner).start];
        return {tag: "先后", title: `${name(w, p.beat)}排在${name(w, p.partner)}后面，时间却早 ${days(w, b.lo - a.hi)}`, icon: "list-ordered"};
    }
    if (p.kind === "time-invalid") {
        const s = M.solve(w, line).refs.get(p.ref).statement;
        return {tag: "历法", title: `${name(w, p.beat)}写在${statement(w, s)}，${invalid(w, s, p.reason)}`, icon: "calendar-days"};
    }
    const l = M.lineOf(w, line);
    return {tag: "倒回", title: `「${l.name}」倒回 ${gap(w, l.back)}，${p.reason === "cut-after-back" ? `${name(w, l.cut)}一定晚于倒回去的那一刻` : p.reason === "word-missing" ? "这个词不在模糊词表里" : "触发处的时间还在打架"}`, icon: "rewind"};
}
/** 历法的问题：按位置翻成作者能懂的话。key 用来把话放到它所属的那一项旁边。 */
function problem(cal, p) {
    const at = p.path.split("/").slice(1);
    const label = (list, i, what) => `「${(list && list[i] && list[i].name) || `第 ${Number(i) + 1} ${what}`}」`;
    if (at[0] === "version") return {key: "version", text: "版本号要是正整数"};
    if (at[0] === "hoursPerDay") return {key: "clock", text: "一天的小时数要是正整数"};
    if (at[0] === "minutesPerHour") return {key: "clock", text: "一小时的分钟数要是正整数"};
    if (at[0] === "months" && at[1] === undefined) return {key: "months", text: "至少要有一个月"};
    if (at[0] === "months") return {key: `month-${at[1]}`, text: at[2] === "id" ? `${label(cal.months, at[1], "个月")}和前面的月用了同一个编号` : `${label(cal.months, at[1], "个月")}的天数要是正整数`};
    if (at[0] === "leap") return {key: `leap-${at[1] ?? 0}`, text: at[2] === "every" ? "每几年一闰要是正整数" : at[2] === "offset" ? `从第几年起要在 0 到 ${cal.leap[at[1]].every - 1} 之间` : at[2] === "months" && at[3] && !cal.months.some((m) => m.id === at[3]) ? "闰年改的那个月不在历法里" : "闰年那个月的天数要是正整数"};
    if (at[0] === "eras") return {key: `era-${at[1] ?? 0}`, text: /increasing/.test(p.message) ? `${label(cal.eras, at[1], "个纪")}要排在前一个纪之后` : `${label(cal.eras, at[1], "个纪")}的元年要是整数`};
    if (at[0] === "periods") return {key: `period-${at[1] ?? 0}`, text: `${label(cal.periods, at[1], "个时段")}的钟点要在 0 到 ${cal.hoursPerDay - 1} 之间`};
    if (at[0] === "dayOne") return {key: "dayOne", text: "第 1 天不在这份历法里"};
    if (at[0] === "words") return {key: `word-${at[1]}`, text: `「${at[1]}」的最少不能大于最多`};
    return {key: "all", text: "一年太长，时间算不下"};
}
const TYPE = {rollback: "回溯", branch: "分支", dream: "梦境", if: "IF"};
const TYPE_ICON = {rollback: "rewind", branch: "git-branch", dream: "cloud-moon", if: "split"};
window.X = {esc, icon, PEOPLE, person, seal, chapter, UNIT, cut, name, yearText, parts, dayN, clock, range, gap, num, days, statement, BASIS, age, invalid, issue, problem, TYPE, TYPE_ICON};
})();
