/* 历法：年历本身就是编辑的样子。一行一个月，一格一天；改短了，掉下来的那几天当场标出来。 */
(function (root) {
    const App = root.App, W = root.Words, T = root.NbTime, {esc, icon} = W, ui = App.ui, A = App.acts, clone = Engine.clone;
    const $ = (s) => document.querySelector(s);
    const settings = (w) => clone({calendar: w.calendar, dayOne: w.dayOne, fuzzy: w.fuzzy});
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const UNITS = [["minute", "分钟"], ["hour", "小时"], ["day", "天"], ["month", "个月"], ["year", "年"]];
    const STAR = () => ({version: 1, unit: "minute", hoursPerDay: 24, minutesPerHour: 60, months: ["一", "二", "三", "四", "五", "六", "七", "八", "九", "十"].map((x, i) => ({id: `s${i + 1}`, name: `${x}星月`, days: 30})), leap: [], eras: [{id: "sc", name: "星历", start: 1}], periods: clone(SAMPLE.custom.calendar.periods)});
    const OLD = () => ({version: 1, unit: "minute", hoursPerDay: 24, minutesPerHour: 60, months: ["正月", "二月", "三月", "四月", "五月", "六月", "七月", "八月", "九月", "十月", "冬月", "腊月"].map((name, i) => ({id: `g${i + 1}`, name, days: i % 2 ? 29 : 30})), leap: [{every: 5, offset: 0, months: {g12: 30}}], eras: [{id: "old", name: "旧历", start: 1}, {id: "new", name: "新历", start: 1001}], periods: [["zi", "子时", 23, 1], ["chou", "丑时", 1, 3], ["yin", "寅时", 3, 5], ["mao", "卯时", 5, 7], ["chen", "辰时", 7, 9], ["si", "巳时", 9, 11], ["wu", "午时", 11, 13], ["wei", "未时", 13, 15], ["shen", "申时", 15, 17], ["you", "酉时", 17, 19], ["xu", "戌时", 19, 21], ["hai", "亥时", 21, 23]].map(([id, name, from, to]) => ({id, name, from, to}))});
    const TEMPLATES = {gregorian: ["公历", () => clone(SAMPLE.gregorian.calendar)], old: ["古风纪年", OLD], star: ["星历", STAR]};

    App.openCalendar = (calendar = null, stored = false) => { const base = settings(App.world); ui.cal = {base, draft: calendar ? {...clone(base), calendar} : clone(base), leap: false, source: false, open: false, stored}; ui.view = "calendar"; };
    A.calendar = () => { if (!ui.cal) App.openCalendar(); ui.view = "calendar"; ui.edit = ui.fork = null; ui.toast = null; App.render(); };
    A.closecal = () => { ui.view = "page"; if (ui.cal && same(ui.cal.base, ui.cal.draft)) ui.cal = null; App.render({anim: false}); };
    A.resetcal = () => { ui.cal = null; ui.view = "page"; App.render(); };
    // 编译结果按历法对象记着，所以每次改动换一个新对象。
    const touch = (fn) => { ui.cal.draft = clone(ui.cal.draft); fn(ui.cal.draft.calendar, ui.cal.draft); ui.cal.srcErr = null; ui.cal.src = null; App.render(); };

    /** 内核给的问题带路径；换成作者看得懂的话，分到它所属的那一项。 */
    function check(d) {
        const c = d.calendar, at = {}, put = (k, t) => { (at[k] ??= []).push(t); };
        const v = T.validateCalendar(c), problems = v.ok ? [] : v.problems;
        for (const {path, message} of problems) {
            const p = path.split("/").slice(1), i = Number(p[1]), m = c.months?.[i];
            if (p[0] === "months" && p.length > 1) put(`months.${i}`, p[2] === "days" ? `${m?.name || "这个月"}的天数要是正整数` : p[2] === "id" ? `${m?.name || "这个月"}的内部编号和别的月重了` : p[2] === "name" ? "月要有名字" : `${m?.name ?? "这个月"}写得不对`);
            else if (p[0] === "leap") { const r = c.leap[i]; put(`leap.${i}`, p[2] === "every" ? "每几年一闰要是正整数" : p[2] === "offset" ? `错开的年数要在 0 到 ${Math.max(0, (r?.every ?? 1) - 1)} 之间` : p[2] === "months" && p[3] ? (c.months.some((x) => x.id === p[3]) ? "闰年的天数要是正整数" : `闰年改的月（${p[3]}）不在月份里`) : "这条闰年规则写得不对"); }
            else if (p[0] === "eras") put(`eras.${i}`, p[2] === "start" ? "起始年要是整数，也不能和别的纪重" : p[2] === "id" ? "内部编号和别的纪重了" : "纪要有名字");
            else if (p[0] === "periods") put(`periods.${i}`, p[2] === "from" || p[2] === "to" ? `${c.periods[i]?.name || "这个时段"}的钟点要在 0 到 ${c.hoursPerDay} 之间` : "时段写得不对");
            else put("top", path === "/version" ? "版本号要是正整数" : path === "/hoursPerDay" ? "每天的小时数要是正整数" : path === "/minutesPerHour" ? "每小时的分钟数要是正整数" : message);
        }
        let dayOne = null;
        if (v.ok) dayOne = d.dayOne ? T.dayOneProblem(Engine.compiled(c), d.dayOne) : null;
        for (const [name, x] of Object.entries(d.fuzzy.words)) if (!(x.min >= 0) || (x.max !== undefined && x.max < x.min)) put(`fuzzy.${name}`, "最多不能比最少还少");
        return {ok: v.ok && !Object.keys(at).length, valid: v.ok, at, dayOne: dayOne ? "第 1 天在这份历法里不存在" : null, count: Object.values(at).flat().length};
    }
    const next = (d) => ({...App.world, calendar: d.calendar, dayOne: d.dayOne, fuzzy: d.fuzzy});
    /** 保存以后各条线会新增、会消失的问题；同一条在几条线上都有时只列一次。 */
    function impact(d) {
        const key = JSON.stringify(d);
        if (ui.cal.imp?.key === key && ui.cal.imp.w === App.world) return ui.cal.imp;
        const w1 = next(d), a = App.problems(App.world), b = App.problems(w1), add = new Map(), gone = new Map();
        for (const id of Object.keys(b)) {
            const x = Engine.diff(a[id], b[id]), name = Engine.lineOf(App.world, id)?.name ?? "主线";
            x.added.forEach((p) => { const e = add.get(p.key) ?? {p, lines: [], x: App.problemText(w1, App.sol(w1, id), p)}; e.lines.push(name); add.set(p.key, e); });
            x.removed.forEach((p) => { const e = gone.get(p.key) ?? {p, lines: [], x: App.problemText(App.world, App.sol(App.world, id), p)}; e.lines.push(name); gone.set(p.key, e); });
        }
        return (ui.cal.imp = {key, w: App.world, w1, add: [...add.values()], gone: [...gone.values()]});
    }

    const err = (c, k) => (c.at[k] ? `<div class="err">${[...new Set(c.at[k])].map(esc).join("；")}</div>` : "");
    const text = (path, value, label, width = "") => { App.inputs[path] = (v) => touch((cal) => { const ks = path.split("."), last = ks.pop(); ks.reduce((o, k) => o[k], cal)[last] = v; }); return `<input class="field sm" data-in="${path}" data-f="${path}" value="${esc(value)}" aria-label="${label}" ${width ? `style="width:${width}"` : ""} autocomplete="off">`; };
    const num = (path, value, label, opt = {}) => App.step(path, value, (v) => touch((cal) => { const ks = path.split("."), last = ks.pop(); ks.reduce((o, k) => o[k], cal)[last] = v ?? 0; }), {label, min: 0, ...opt});
    /** 哪些说法在用这个月、这个纪、这个时段。 */
    const users = (field, id) => Object.values(App.world.beats).flatMap((b) => b.when.filter((s) => s.kind === "date" && s[field] === id).map((s) => ({b, s})));

    function yearView(d, c) {
        const cal = d.calendar, g = ui.cal, base = g.base.calendar, leapRule = cal.leap ?? [];
        const daysOf = (k, i, leap) => { const m = k.months[i]; return leap ? (k.leap ?? []).reduce((n, r) => r.months?.[m.id] ?? n, m.days) : m.days; };
        const baseDays = (id, leap) => { const i = base.months.findIndex((m) => m.id === id); return i < 0 ? 0 : daysOf(base, i, leap); };
        const max = Math.min(120, Math.max(1, ...cal.months.map((m, i) => Math.max(daysOf(cal, i, g.leap) || 0, baseDays(m.id, g.leap)))));
        const rows = cal.months.map((m, i) => {
            const n = daysOf(cal, i, g.leap) || 0, was = g.stored ? 0 : baseDays(m.id, g.leap), used = users("month", m.id), cw = 100 / max;
            const cells = Array.from({length: Math.min(max, Math.max(n, was))}, (_, k) => {
                const day = k + 1, u = used.filter((x) => x.s.day === day), off = day > n, leapDay = g.leap && !off && day > m.days;
                return `<i class="mc${day % 5 === 0 ? " five" : ""}${u.length ? " use" : ""}${off ? " cut" : ""}${leapDay ? " leap" : ""}" style="left:${k * cw}%;width:calc(${cw}% - 1px)" title="${esc(m.name)}${day}日${u.length ? `：${esc(u.map((x) => x.b.text).join("、"))}` : ""}"></i>`;
            }).join("");
            const yearOf = (s) => s.year + (s.era ? (cal.eras?.find((e) => e.id === s.era)?.start ?? NaN) - 1 : 0);
            const lost = c.valid ? used.filter((x) => x.s.day > (Number.isFinite(yearOf(x.s)) ? Engine.compiled(cal).monthDays(yearOf(x.s))[i] : Infinity)) : [];
            return `<div class="mrow">${text(`months.${i}.name`, m.name, "月名").replace('class="field sm"', 'class="nm"')}<div class="mcells">${cells}</div>${num(`months.${i}.days`, m.days, `${m.name}的天数`, {bad: Boolean(c.at[`months.${i}`])})}<button class="btn sq" style="width:24px" data-act="delmonth" data-arg="${i}" aria-label="去掉${esc(m.name)}" title="去掉${esc(m.name)}${used.length ? `，有 ${used.length} 句话在用它` : ""}">${icon("x")}</button></div>${err(c, `months.${i}`)}${lost.length && !g.stored ? `<div class="err">${lost.map((x) => `「${esc(W.short(App.world, x.b.id, 14))}」写着 ${esc(m.name)}${x.s.day}日${x.s.quote ? `，原话<span class="kai" style="color:inherit;font-size:13px">“${esc(x.s.quote)}”</span>` : ""}`).join("；")}</div>` : ""}`;
        }).join("");
        let facts = "";
        if (c.valid) {
            const k = Engine.compiled(cal), sum = (l) => cal.months.reduce((n, _, i) => n + daysOf(cal, i, l), 0), w1 = next(d), one = W.dayOneIndex(w1, k), start = d.dayOne ? W.parts(k, one === null ? 0 : one * k.ticksPerDay).year : 1;
            const leaps = []; for (let y = start; leaps.length < 3 && y < start + 400; y += 1) if (k.daysBefore(y + 1) - k.daysBefore(y) !== sum(false)) leaps.push(W.yearText(W.parts(k, k.daysBefore(y) * k.ticksPerDay), k));
            facts = `<div class="facts"><div><span>一年</span><span class="num">${sum(false)} 天${leapRule.length ? `，闰年 ${sum(true)} 天` : ""}</span></div>${leaps.length ? `<div><span>闰年</span><span>${leaps.join("、")}……</span></div>` : ""}${one !== null ? `<div><span>第 1 天</span><span>${W.dayText(w1, k, one)}</span></div><div><span>第 100 天</span><span>${W.dayText(w1, k, one + 99)}</span></div>` : ""}</div>`;
        }
        return `<section class="year"><div class="top"><h2>${cal.months.length} 个月</h2>${leapRule.length ? App.seg("leap", [{v: "0", t: "平年"}, {v: "1", t: "闰年"}], g.leap ? "1" : "0", "calleap", "看哪种年") : ""}<span style="flex:1"></span><button class="btn soft" data-act="addmonth">${icon("plus")}加一个月</button></div>${err(c, "top")}${rows}${facts}</section>`;
    }
    function formView(d, c) {
        const cal = d.calendar, H = cal.hoursPerDay || 24;
        const eras = (cal.eras ?? []).map((e, i) => `<div class="fr">${text(`eras.${i}.name`, e.name, "纪名", "92px")}<span>从第</span>${num(`eras.${i}.start`, e.start, "起始年", {min: -99999})}<span>年起</span><button class="btn sq" style="width:24px" data-act="delitem" data-arg="eras,${i}" aria-label="去掉${esc(e.name)}">${icon("x")}</button></div>${err(c, `eras.${i}`)}`).join("");
        const leap = (cal.leap ?? []).map((r, i) => `<div class="fr"><span>每</span>${num(`leap.${i}.every`, r.every, "每几年", {min: 1, bad: Boolean(c.at[`leap.${i}`])})}<span>年，错开</span>${num(`leap.${i}.offset`, r.offset ?? 0, "错开几年", {bad: Boolean(c.at[`leap.${i}`])})}<button class="btn sq" style="width:24px" data-act="delitem" data-arg="leap,${i}" aria-label="去掉这条闰年">${icon("x")}</button></div>${Object.entries(r.months ?? {}).map(([id, n]) => { const m = cal.months.find((x) => x.id === id); return `<div class="fr" style="padding-left:14px">${App.pick(`leapm.${i}.${id}`, m?.name ?? `没有（${id}）`, cal.months.map((x) => ({v: x.id, t: x.name, on: x.id === id})), (v) => touch((k) => { const ms = k.leap[i].months; delete ms[id]; ms[v] = n; }))}<span>变成</span>${num(`leap.${i}.months.${id}`, n, "闰年天数", {min: 1})}<span>天</span></div>`; }).join("")}${err(c, `leap.${i}`)}`).join("");
        const seen = []; const bars = (cal.periods ?? []).map((p, i) => { const parts = p.to > p.from ? [[p.from, p.to]] : [[p.from, H], [0, p.to]], clash = seen.some((x) => parts.some(([a, b]) => x.some(([s, e]) => a < e && b > s))); if (!clash) seen.push(parts); return parts.filter(([a, b]) => b > a).map(([a, b]) => `<i class="${clash ? "b" : ""}" style="left:${a / H * 100}%;width:${(b - a) / H * 100}%" title="${esc(p.name)}">${(b - a) / H > .07 ? esc(p.name) : ""}</i>`).join(""); }).join("");
        const one = d.dayOne, month = cal.months.find((m) => m.id === one?.month), era = (cal.eras ?? []).find((e) => e.id === one?.era);
        const setOne = (k, v) => { d.dayOne = {...d.dayOne, [k]: v}; ui.cal.src = null; App.render(); };
        return `<section class="form"><h3>第 1 天${c.dayOne ? `<small class="bad">${c.dayOne}</small>` : ""}</h3><div class="fr">${cal.eras?.length ? App.pick("one.era", era?.name ?? "选一个纪", cal.eras.map((e) => ({v: e.id, t: e.name, on: e.id === one?.era})), (v) => setOne("era", v)) : ""}${App.step("one.year", one?.year, (v) => setOne("year", v ?? 1), {min: 1, label: "年"})}<span>年</span>${App.pick("one.month", month?.name ?? "选月", cal.months.map((m) => ({v: m.id, t: m.name, on: m.id === one?.month})), (v) => setOne("month", v))}${App.step("one.day", one?.day, (v) => setOne("day", v ?? 1), {min: 1, max: 999, label: "日"})}<span>日</span></div>
            <h3>纪年<button class="link" data-act="addera">加一个</button></h3>${eras || `<p class="sub">没有纪，直接数年</p>`}
            <h3>闰年<button class="link" data-act="addleap">加一条</button></h3>${leap || `<p class="sub">没有闰年</p>`}
            <h3>一天<button class="link" data-act="addperiod">加时段</button></h3><div class="fr"><span>一天</span>${num("hoursPerDay", cal.hoursPerDay, "一天几小时", {min: 1, max: 99})}<span>小时</span></div><div class="day24" aria-hidden="true">${bars}</div>${(cal.periods ?? []).map((p, i) => `<div class="fr">${text(`periods.${i}.name`, p.name, "时段名", "62px")}${num(`periods.${i}.from`, p.from, `${p.name}从几时`, {max: H})}<span>到</span>${num(`periods.${i}.to`, p.to, `${p.name}到几时`, {max: H})}<button class="btn sq" style="width:24px" data-act="delitem" data-arg="periods,${i}" aria-label="去掉${esc(p.name)}">${icon("x")}</button></div>${err(c, `periods.${i}`)}`).join("")}
            <h3>模糊词</h3>${Object.entries(d.fuzzy.words).map(([name, x]) => { const set = (k, v) => { const y = d.fuzzy.words[name]; if (v === null) delete y[k]; else y[k] = v; App.render(); }; return `<div class="fr"><span style="width:44px">${esc(name)}</span>${App.step(`fz.${name}.min`, x.min, (v) => set("min", v ?? 0), {label: `${name}最少`})}<span>到</span>${App.step(`fz.${name}.max`, x.max, (v) => set("max", v), {label: `${name}最多`})}${App.pick(`fz.${name}.unit`, W.UNIT[x.unit], UNITS.map(([v, t]) => ({v, t, on: v === x.unit})), (v) => set("unit", v))}</div>${err(c, `fuzzy.${name}`)}`; }).join("")}</section>`;
    }
    function sourceView() {
        const g = ui.cal; g.src ??= JSON.stringify(g.draft, null, 2);
        App.inputs.src = (v) => { g.src = v; try { const x = JSON.parse(v); if (!x.calendar?.months || !x.fuzzy?.words) throw new Error("缺 calendar.months 或 fuzzy.words"); g.draft = x; g.srcErr = null; } catch (e) { g.srcErr = e instanceof SyntaxError ? "JSON 还没写完整" : e.message; } App.render(); };
        return `<section style="grid-column:1/-1"><textarea class="src scroll" data-in="src" data-f="src" data-s="src" spellcheck="false" aria-label="历法的源文字">${esc(g.src)}</textarea>${g.srcErr ? `<div class="err">${esc(g.srcErr)}</div>` : ""}</section>`;
    }
    App.renderCalendar = () => {
        const g = ui.cal, d = g.draft, c = check(d), dirty = !same(g.base, d), can = c.ok && !g.srcErr;
        App.mount($("#tool"), `<button class="btn" data-act="closecal" data-f="closecal">${icon("arrow-left")}时间轴</button><span class="sep"></span><b>历法</b><span class="grow"></span>${App.seg("src", [{v: "0", t: "表单"}, {v: "1", t: "源文字"}], g.source ? "1" : "0", "calsource", "写法")}<button class="btn soft" data-act="template" data-f="template" aria-haspopup="menu">${icon("layout-grid")}换模板${icon("chevron-down")}</button>`);
        let bar = "", list = "";
        if (!can || c.dayOne && !c.valid) bar = `<span class="bad">${icon2("circle-alert")}${g.srcErr ? esc(g.srcErr) : `有 ${c.count} 处不对，改好才能保存`}</span>${g.stored ? `<span class="sub">现在用的是上一份合法的历法</span>` : ""}<span class="grow"></span>`;
        else if (!dirty) bar = `<span class="sub">没有改动</span><span class="grow"></span>${App.prevSettings ? `<button class="btn" data-act="restorecal" data-f="restorecal">改回上一份</button>` : ""}`;
        else {
            const m = impact(d), n = m.add.length, broken = m.add.filter((e) => e.p.kind === "invalid").length, more = n - broken;
            bar = n || m.gone.length ? `<button class="link" data-act="calopen" data-f="calopen" aria-expanded="${g.open}" style="color:var(--text-main)">${n ? icon("triangle-alert") : ""}<b>${broken ? `会弄坏 ${broken} 句` : n ? `新增 ${more} 条对不上` : "不会弄坏别的"}</b>${icon(g.open ? "chevron-down" : "chevron-right")}</button>${n === 1 && !g.open ? `<span class="sub ellip">「${esc(W.short(App.world, m.add[0].p.event ?? m.add[0].p.events[0], 14))}」${esc(m.add[0].x.d.split("；")[0])}</span>` : ""}${broken && more ? `<span class="warn">新增 ${more} 条对不上</span>` : ""}${m.gone.length ? `<span class="ok">消失 ${m.gone.length} 条</span>` : ""}${c.dayOne ? `<span class="bad">${c.dayOne}</span>` : ""}<span class="grow"></span>` : `<span class="ok">不影响已有的时间</span>${c.dayOne ? `<span class="bad">${c.dayOne}</span>` : ""}<span class="grow"></span>`;
            if (g.open && (n || m.gone.length)) list = `<div class="list scroll" data-s="imp">${m.add.map((e) => { const s = e.p.ref ? App.world.beats[e.p.event].when[Engine.parseRef(e.p.ref).index] : null; return `<div class="imp"><span class="t">${esc(e.p.event ? App.world.beats[e.p.event].text : e.x.t)}</span><span class="kai">${s?.quote ? `“${esc(s.quote)}”` : s ? esc(W.statementText(App.world, s)) : ""}</span><span class="bad">${esc(e.p.kind === "invalid" ? W.reasonText(m.w1, e.p) : e.x.d)}<span class="sub">${e.lines.length < App.world.lines.length + 1 ? `　${esc(e.lines.join("、"))}` : ""}</span></span></div>`; }).join("")}${m.gone.map((e) => `<div class="imp"><span class="t">${esc(e.x.t)}</span><span></span><span class="ok">不再有这条问题</span></div>`).join("")}</div>`;
        }
        App.mount($("#other"), `<div class="calv"><div class="calb scroll" data-s="cal">${g.source ? sourceView() : yearView(d, c) + formView(d, c)}</div><div class="impact">${list}<div class="bar">${bar}${dirty ? `<button class="btn" data-act="resetcal">不改了</button>` : ""}<button class="btn pri" data-act="savecal" data-f="savecal"${can && dirty ? "" : " disabled"}>${can && dirty && impact(d).add.length ? "照样保存" : "保存"}</button></div></div></div>`);
    };
    const icon2 = (n) => `<span style="display:inline-block;vertical-align:-3px;margin-right:6px">${icon(n)}</span>`;
    A.calopen = () => { ui.cal.open = !ui.cal.open; App.render(); };
    A.calleap = (v) => { ui.cal.leap = v === "1"; App.render(); };
    A.calsource = (v) => { ui.cal.source = v === "1"; ui.cal.src = null; ui.cal.srcErr = null; App.render(); };
    const fresh = (list, p) => { let n = list.length + 1; while (list.some((x) => x.id === `${p}${n}`)) n += 1; return `${p}${n}`; };
    A.addmonth = () => touch((c) => c.months.push({id: fresh(c.months, "m"), name: "新月", days: 30}));
    A.delmonth = (i) => touch((c) => { const [m] = c.months.splice(Number(i), 1); for (const r of c.leap ?? []) if (!c.months.some((x) => x.id === m.id)) delete r.months[m.id]; c.leap = (c.leap ?? []).filter((r) => Object.keys(r.months).length); });
    A.delitem = (arg) => touch((c) => { const [k, i] = arg.split(","); c[k].splice(Number(i), 1); });
    A.addera = () => touch((c) => { c.eras = c.eras ?? []; c.eras.push({id: fresh(c.eras, "e"), name: "新纪", start: (c.eras.at(-1)?.start ?? 0) + (c.eras.length ? 100 : 1)}); });
    A.addleap = () => touch((c) => { c.leap = c.leap ?? []; const m = c.months.at(-1); c.leap.push({every: 4, offset: 0, months: {[m.id]: (m.days || 0) + 1}}); });
    A.addperiod = () => touch((c) => { c.periods = c.periods ?? []; c.periods.push({id: fresh(c.periods, "p"), name: "时段", from: 0, to: 1}); });
    A.template = (_, el) => App.menu(el, Object.entries(TEMPLATES).map(([v, [t]]) => ({v, t})), (v) => { const used = App.world; ui.cal.draft = {...ui.cal.draft, calendar: TEMPLATES[v][1]()}; ui.cal.open = true; ui.cal.src = null; ui.cal.stored = false; ui.cal.leap = false; App.render(); return used; });
    const store = (s, toast) => { App.prevSettings = settings(App.world); App.world = {...App.world, ...clone(s)}; ui.cal = null; ui.view = "page"; const ls = App.levels(Engine.compiled(App.world.calendar)); if (!ls.includes(ui.level)) ui.level = "day"; if (!App.world.dayOne || T.dayOneProblem(Engine.compiled(App.world.calendar), App.world.dayOne)) ui.mode = "date"; App.toast({...toast, act: "restorecal", label: "改回上一份"}); App.render({anim: false}); };
    A.savecal = () => { const d = ui.cal.draft, n = impact(d).add.length; if (n) { ui.tab = "problems"; ui.detail = null; ui.sel = null; } store(d, {text: "历法存好了", sub: n ? `${n} 句话要改` : ""}); };
    A.restorecal = () => { store(App.prevSettings, {text: "改回了上一份历法"}); };
})(window);
