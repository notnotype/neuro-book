/* 折行的历书：时间像文字一样排。每一行是一个历法单位，行里的格子是下一级单位；
 * 放大就是让一格展开成一行。范围像选中的文字，跨行时在每一行各画一段。 */
(function (root) {
    const T = root.NbTime, W = root.Words;
    const LEVELS = ["era", "year", "month", "day", "period"];
    const ctx = document.createElement("canvas").getContext("2d");
    const measured = new Map();
    function textWidth(text, font) {
        const key = `${font}|${text}`;
        let v = measured.get(key);
        if (v === undefined) { ctx.font = font; v = ctx.measureText(text).width; measured.set(key, v); }
        return v;
    }

    /** 年、月、日三种单位的范围与名字；key 在各级之间共用，格子与行靠它对上。 */
    function units(cal) {
        const tpd = cal.ticksPerDay;
        const yearOf = (t) => cal.dayParts(Math.floor(t / tpd)).year;
        return {
            year: (t) => { const y = yearOf(t); return {key: `y${y}`, lo: cal.daysBefore(y) * tpd, hi: cal.daysBefore(y + 1) * tpd - 1, year: y}; },
            month: (t) => { const p = cal.dayParts(Math.floor(t / tpd)), s = cal.monthStart(p.year, p.month); return {key: `m${p.year}.${p.month}`, lo: s * tpd, hi: (s + cal.monthDays(p.year)[p.month]) * tpd - 1, year: p.year, month: p.month}; },
            day: (t) => { const d = Math.floor(t / tpd); return {key: `d${d}`, lo: d * tpd, hi: (d + 1) * tpd - 1, day: d}; },
        };
    }
    /** 一天按时段切开；叠着的时段（夜里、深夜）取短的那个。 */
    function dayPeriods(cal) {
        const H = cal.calendar.hoursPerDay, ps = cal.calendar.periods ?? [];
        const len = (p) => (p.to > p.from ? p.to - p.from : p.to + H - p.from);
        const at = (h) => ps.filter((p) => (p.to > p.from ? h >= p.from && h < p.to : h >= p.from || h < p.to)).sort((a, b) => len(a) - len(b))[0];
        const out = [];
        for (let h = 0; h < H; h += 1) { const p = at(h), last = out.at(-1); if (last && last.id === (p?.id ?? null)) last.to = h + 1; else out.push({id: p?.id ?? null, name: p?.name ?? "", from: h, to: h + 1}); }
        return out;
    }

    function lineCols(level, unit, cal, w, width, data) {
        const tpd = cal.ticksPerDay;
        if (level === "day") {
            const n = Math.round((unit.hi + 1 - unit.lo) / tpd), max = Math.max(...cal.monthDays(unit.year), ...(data.maxDays ? [data.maxDays] : [])), cw = width / max;
            return Array.from({length: n}, (_, i) => ({key: `d${unit.lo / tpd + i}`, lo: unit.lo + i * tpd, hi: unit.lo + (i + 1) * tpd - 1, x0: i * cw, x1: (i + 1) * cw, day: unit.lo / tpd + i, n: i + 1}));
        }
        if (level === "month") {
            const days = cal.monthDays(unit.year), cw = width / days.length;
            return days.map((n, m) => ({key: `m${unit.year}.${m}`, lo: cal.monthStart(unit.year, m) * tpd, hi: (cal.monthStart(unit.year, m) + n) * tpd - 1, x0: m * cw, x1: (m + 1) * cw, name: cal.calendar.months[m].name}));
        }
        if (level === "period") {
            const H = cal.calendar.hoursPerDay, hw = width / H;
            return dayPeriods(cal).map((p) => ({key: `p${unit.day}.${p.from}`, lo: unit.lo + p.from * cal.ticksPerHour, hi: unit.lo + p.to * cal.ticksPerHour - 1, x0: p.from * hw, x1: p.to * hw, name: p.name}));
        }
        return unit.cols;
    }
    function xAt(line, t) {
        const c = line.cols;
        if (t <= c[0].lo) return c[0].x0;
        for (const k of c) if (t < k.hi + 1) return k.x0 + (Math.max(t, k.lo) - k.lo) / (k.hi + 1 - k.lo) * (k.x1 - k.x0);
        return c.at(-1).x1;
    }

    /** 每一级的行：放得进一行的拍各开一行，之间没有拍的收成一折；折里有范围时在范围两端断开。 */
    function buildLines(level, evs, cal, w, width, maxDays) {
        const u = units(cal), tpd = cal.ticksPerDay;
        if (!evs.length) return [];
        const min = Math.min(...evs.map((e) => e.lo)), max = Math.max(...evs.map((e) => e.hi));
        const eras = cal.calendar.eras ?? [];
        if (level === "era" || level === "year") {
            const yLo = u.year(min).year, yHi = u.year(max).year;
            const spans = (eras.length ? eras : [{id: "none", name: "全部年份", start: yLo}]).map((e, i, a) => ({id: e.id, name: e.name, from: e.start, to: i + 1 < a.length ? a[i + 1].start - 1 : Math.max(yHi, e.start)})).filter((e) => e.to >= yLo && e.from <= yHi);
            if (eras.length && yLo < eras[0].start) spans.unshift({id: "before", name: `${eras[0].name}以前`, from: yLo, to: eras[0].start - 1});
            const eraUnit = (e) => ({key: `e${e.id}`, lo: cal.daysBefore(e.from) * tpd, hi: cal.daysBefore(e.to + 1) * tpd - 1, name: e.name, from: e.from, to: e.to});
            if (level === "era") {
                const list = spans.map(eraUnit), cw = width / list.length;
                return [{key: "all", kind: "line", lo: list[0].lo, hi: list.at(-1).hi, cols: list.map((e, i) => ({...e, x0: i * cw, x1: (i + 1) * cw}))}];
            }
            return spans.map((e) => {
                const unit = eraUnit(e), years = new Set();
                for (const v of evs) for (const t of [v.lo, v.hi]) { const y = u.year(t).year; if (y >= e.from && y <= e.to) years.add(y); }
                const list = [...years].sort((a, b) => a - b), cols = [];
                let at = e.from;
                for (const y of list) { if (y > at) cols.push({gap: y - at, lo: cal.daysBefore(at) * tpd, hi: cal.daysBefore(y) * tpd - 1}); cols.push({key: `y${y}`, year: y, lo: cal.daysBefore(y) * tpd, hi: cal.daysBefore(y + 1) * tpd - 1}); at = y + 1; }
                if (at <= e.to) cols.push({gap: e.to + 1 - at, lo: cal.daysBefore(at) * tpd, hi: unit.hi});
                const gaps = cols.filter((c) => c.gap), gw = Math.min(64, width * .1), cw = Math.min(190, (width - gaps.length * gw) / list.length);
                let x = 0;
                for (const c of cols) { c.x0 = x; x += c.gap ? gw : cw; c.x1 = x; }
                return {key: unit.key, kind: "line", lo: unit.lo, hi: unit.hi, cols, gut: e.name, width: x};
            });
        }
        const unitOf = level === "month" ? u.year : level === "day" ? u.month : u.day;
        const full = new Map(), loose = [];
        for (const e of evs) { const a = unitOf(e.lo); if (e.hi <= a.hi) full.set(a.key, a); else loose.push(e); }
        // 日刻度里只知道是哪一年的拍、时段刻度里只知道是哪个月的拍，都算范围，放进折里。
        const list = [...full.values()].sort((a, b) => a.lo - b.lo);
        if (!list.length) list.push(unitOf(min));
        const out = [];
        const fold = (lo, hi) => {
            if (hi <= lo) return;
            const cuts = new Set([lo, hi + 1]);
            for (const e of loose) if (e.lo >= lo && e.hi <= hi && (e.hi - e.lo) < (hi - lo) * .4) { cuts.add(e.lo); cuts.add(e.hi + 1); }
            const cs = [...cuts].sort((a, b) => a - b);
            for (let i = 0; i + 1 < cs.length; i += 1) {
                const a = cs[i], b = cs[i + 1] - 1, inside = loose.some((e) => e.lo <= b && e.hi >= a);
                out.push({key: `f${a}`, kind: "fold", range: inside, lo: a, hi: b, cols: [{lo: a, hi: b, x0: 0, x1: width}]});
            }
        };
        const start = Math.min(min, list[0].lo);
        if (start < list[0].lo) fold(start, list[0].lo - 1);
        list.forEach((unit, i) => {
            if (i && list[i - 1].hi + 1 < unit.lo) fold(list[i - 1].hi + 1, unit.lo - 1);
            out.push({...unit, kind: "line", cols: lineCols(level, unit, cal, w, width, {maxDays})});
        });
        if (max > list.at(-1).hi) fold(list.at(-1).hi + 1, max);
        return out;
    }

    const foldText = (cal, line) => {
        const u = units(cal), a = u.year(line.lo), b = u.year(line.hi), days = Math.round((line.hi + 1 - line.lo) / cal.ticksPerDay);
        const years = b.year - a.year + (a.lo === line.lo ? 1 : 0) - (b.hi === line.hi ? 0 : 1);
        if (years >= 1) return `隔 ${years} 年`;
        const m0 = u.month(line.lo), m1 = u.month(line.hi), months = (m1.year - m0.year) * cal.calendar.months.length + m1.month - m0.month + 1;
        return m0.lo === line.lo && m1.hi === line.hi ? `隔 ${months} 个月` : `隔 ${days} 天`;
    };

    /**
     * 排一页。input：w 世界，sol 求解，level，mode，width（整个画布宽），narrow，sel，people，ghosts（被抹掉的拍 id 集合），
     * own（子线自己的拍），rewind（{landing, trigger, cut, text, keep}），draft（正在写时间的拍 id），hot（要标出的拍）。
     */
    function layout(input) {
        const {w, sol, level, mode, width, narrow, people = []} = input;
        // 看好几个人的年龄时，一拍写成两行：名字一行，时间与年龄一行。
        const two = people.length > (narrow ? 1 : 2);
        const cal = sol.cal, u = units(cal), gutter = narrow ? 74 : 104, padR = narrow ? 14 : 26, padL = narrow ? 14 : 22;
        const lineW = width - gutter - padR - padL, X = padL + gutter;
        const evs = [];
        const ghosts = input.ghosts ?? new Set(), own = input.own;
        const order = [...sol.ids, ...ghosts];
        order.forEach((id, index) => {
            const src = ghosts.has(id) ? input.parentSol : sol;
            const r = src.ranges[id];
            if (!r || r.start.state !== "ok" || !r.start.anchored || !Number.isFinite(r.start.lo) || !Number.isFinite(r.start.hi)) return;
            const lasts = w.beats[id].when.some((s) => s.kind === "lasts") && r.end.state === "ok" && Number.isFinite(r.end.hi);
            evs.push({id, index, lo: r.start.lo, hi: r.start.hi, end: lasts ? r.end : null, ghost: ghosts.has(id), own: own ? own.has(id) : false});
        });
        evs.sort((a, b) => a.lo - b.lo || a.hi - b.hi || a.index - b.index);
        // 时段刻度下，回溯过的那天排两行：先是第一遍（含被抹掉的），再是第二遍。
        const split = level === "period" && input.rewind;
        const passes = split ? [{evs: evs.filter((e) => !e.own)}, {evs: evs.filter((e) => e.own), second: true}] : [{evs}];
        const cuts = [];
        if (split) {
            const land = input.rewind.landing;
            if (land) { const d = u.day(Math.max(land.lo, land.hi - cal.ticksPerDay + 1)); cuts.push(d); }
        }
        const maxDays = level === "day" ? Math.max(...Array.from({length: Math.min(cal.cycle, 400)}, (_, y) => Math.max(...cal.monthDays(y)))) : 0;
        const out = {lines: [], labels: [], bands: [], lasts: [], leads: [], heads: [], simuls: [], scrapes: [], width, X, lineW, height: 0, level};
        let y = narrow ? 14 : 18, headKey = null;
        const one = W.dayOneIndex(w, cal);
        const pos = new Map(), named = new Set();

        passes.forEach((pass, pi) => {
            let list = buildLines(level, pass.evs, cal, w, lineW, maxDays);
            if (pass.second) {
                // 第二遍从倒回的那一刻起：没有拍也要有这一行。
                const d = cuts[0];
                if (d && !list.some((l) => l.key === d.key)) list = [{...d, kind: "line", cols: lineCols("period", d, cal, w, lineW, {})}, ...list.filter((l) => l.lo > d.hi)];
                else if (d) list = list.filter((l) => l.hi >= d.lo);
                y += 96;
                headKey = null;
            }
            if (split && !pass.second) list = list.filter((l) => l.lo <= input.rewind.triggerHi);
            for (const line of list) {
                line.pass = split ? pi + 1 : 0;
                line.uid = `${line.key}${line.pass === 2 ? "b" : ""}`;
                // 大标题：换年（日刻度）、换月（时段刻度）时出现。
                if (line.kind === "line" && (level === "day" || level === "period" || level === "month")) {
                    const p = W.parts(cal, line.lo);
                    const key = level === "month" ? (p.era?.name ?? "") : level === "day" ? W.yearText(p, cal) : `${W.yearText(p, cal)} ${p.month.name}`;
                    if (key && key !== headKey) { y += out.lines.length ? 16 : 0; out.heads.push({text: key, y, X: padL}); headKey = key; y += 38; }
                }
                const here = pass.evs.filter((e) => e.lo <= line.hi && e.hi >= line.lo);
                const stripH = level === "era" ? 84 : level === "year" || level === "month" ? (line.kind === "fold" ? 14 : 46) : line.kind === "fold" ? (line.range ? 14 : 20) : level === "period" ? 26 : 22;
                line.y = y; line.h = stripH; line.w = line.width ?? lineW;
                // 格子：里面一定有几拍、可能有几拍；放不下名字的刻度只写数目。
                const cap = {era: 0, year: 1, month: 3, day: Infinity, period: Infinity}[level];
                const hidden = new Set();
                for (const c of line.cols) {
                    if (line.kind === "fold" || c.gap) continue;
                    const inside = here.filter((e) => e.lo >= c.lo && e.hi <= c.hi && !e.ghost), maybe = here.filter((e) => !(e.lo >= c.lo && e.hi <= c.hi) && e.lo <= c.hi && e.hi >= c.lo && !e.ghost);
                    c.sure = inside.length; c.maybe = maybe.length; c.ids = inside.map((e) => e.id); c.maybeIds = maybe.map((e) => e.id);
                    c.ghost = !inside.length && here.some((e) => e.ghost && e.lo >= c.lo && e.hi <= c.hi);
                    c.count = inside.length > cap;
                    if (c.count) inside.forEach((e) => hidden.add(e.id));
                }
                // 范围：在格子条下面各占一道，像划在字下面的线。
                let sy = y + stripH + 4;
                const tracks = [];
                const track = (x0, x1) => { let k = tracks.findIndex((end) => end + 6 <= x0); if (k < 0) k = tracks.push(0) - 1; tracks[k] = x1; return k; };
                const shown = [];
                for (const e of here) {
                    const inCell = line.kind === "line" && line.cols.some((c) => !c.gap && e.lo >= c.lo && e.hi <= c.hi);
                    if (hidden.has(e.id)) continue;
                    let x0 = xAt(line, e.lo), x1 = xAt(line, e.hi + 1);
                    if (inCell) { const c = line.cols.find((k) => e.lo >= k.lo && e.hi <= k.hi); x0 = c.x0; x1 = c.x1; }
                    else {
                        if (x1 - x0 < 10) { const mid = (x0 + x1) / 2; x0 = Math.max(0, mid - 5); x1 = x0 + 10; }
                        const k = track(x0, x1);
                        out.bands.push({id: e.id, seg: out.bands.length, x: X + x0, w: x1 - x0, y: sy + k * 11, l: e.lo >= line.lo, r: e.hi <= line.hi, ghost: e.ghost, own: e.own, uid: line.uid});
                    }
                    if (!pos.has(e.id)) { pos.set(e.id, true); shown.push({e, x0, x1, inCell, tick: inCell ? y + stripH : 0}); }
                }
                let bandsH = tracks.length ? tracks.length * 11 + 2 : 0;
                // 有长度的事：一定占着的一段实线，可能延到的一段虚线。
                for (const e of pass.evs) {
                    if (!e.end || (line.kind === "fold" && !line.range) || e.lo > line.hi || e.end.hi < line.lo || level === "era" || level === "year") continue;
                    const segs = [["sure", e.hi, e.end.lo], ["maybe", e.end.lo, e.end.hi]];
                    for (const [kind, a, b] of segs) if (b >= line.lo && a <= line.hi) { const x0 = xAt(line, a), x1 = xAt(line, b); if (x1 - x0 > 1) out.lasts.push({id: e.id, kind, x: X + x0, w: x1 - x0, y: sy + bandsH, name: e.lo < line.lo && !named.has(`${e.id}${headKey}${kind}`) && x1 - x0 > 150 && named.add(`${e.id}${headKey}${kind}`) ? `${W.short(w, e.id, 11)}${kind === "maybe" ? "，可能还在" : ""}` : ""}); }
                    bandsH += out.lasts.at(-1)?.name && out.lasts.at(-1).id === e.id ? 14 : 8;
                }
                sy += bandsH;
                // 拍的名字：按先后往下排，放得下就接在同一行。
                const lanes = [], laneH = [], first = out.labels.length, faces = new Map();
                shown.sort((a, b) => a.e.lo - b.e.lo || a.e.index - b.e.index);
                for (const s of shown) {
                    const beat = w.beats[s.e.id], meta = [];
                    const fuzzy = beat.when.find((st) => (st.kind === "after" || st.kind === "before") && st.gap?.word);
                    const approx = beat.when.some((st) => st.approx);
                    if (approx) meta.push({t: "约"});
                    if (beat.when.some((st) => st.uncertain)) meta.push({t: "没把握", w: true});
                    if (!s.inCell) meta.push({t: W.rangeText(w, cal, s.e.lo, s.e.hi, {mode, brief: line.kind === "line"})});
                    else if (level === "day" && cal.ticksPerHour) { const p = W.periodOf(cal, s.e.lo, s.e.hi); if (p) meta.push({t: p.name}); else if (s.e.hi - s.e.lo < cal.ticksPerDay - 1) meta.push({t: `${W.hm(cal, s.e.lo)}到${W.hm(cal, s.e.hi + 1)}`}); }
                    else if (level === "month") meta.push({t: W.rangeText(w, cal, s.e.lo, s.e.hi, {mode, brief: true})});
                    else if (level === "year") meta.push({t: W.rangeText(w, cal, s.e.lo, s.e.hi, {mode, brief: true})});
                    if (fuzzy && !narrow) meta.push({t: fuzzy.gap.word});
                    const last = beat.when.find((st) => st.kind === "lasts");
                    if (last && !narrow) meta.push({t: `持续 ${W.gapText(w, last.lasts)}`});
                    for (const who of people) {
                        const a = Engine.age(w, s.e.ghost ? input.parentSol : sol, s.e.id, who);
                        meta.push({t: `${W.person(w, who)} ${a.kind === "years" ? `${a.min === a.max ? a.min : `${a.min} 到 ${a.max}`}` : Engine.ageText(a)}`, w: Boolean(a.disagree)});
                    }
                    if (s.e.ghost) meta.push({t: "抹掉了"});
                    else if (beat.chapter && !(narrow && people.length)) meta.push({t: beat.written ? `第 ${beat.chapter} 章` : `计划第 ${beat.chapter} 章`});
                    else if (!beat.written && !(narrow && people.length)) meta.push({t: "还没讲"});
                    const forks = w.lines.filter((l) => l.cut === s.e.id && input.line === l.parent);
                    const warn = input.warn?.has(s.e.id);
                    const mw = meta.reduce((n, m) => n + textWidth(m.t, "12px sans-serif") + 8, 0) + (forks.length ? 20 : 0) + (warn ? 20 : 0);
                    const tw = textWidth(beat.text, "500 14px 'Noto Serif CJK SC', serif") + 3;
                    const want = two ? Math.max(Math.min(tw, lineW - 30) + (warn ? 20 : 0), mw) + 13 : Math.min(tw, narrow ? 236 : 300) + mw + 13;
                    const wide = Math.min(want, lineW);
                    const h = !two ? 24 : mw + 13 > lineW ? 59 : 42;
                    Object.assign(s, {h, meta, forks, warn, beat, wide});
                }
                for (const s of shown) {
                    const {meta, forks, warn, beat, wide} = s, k0 = Math.round(s.x0);
                    let x = s.x0, flip = false;
                    // 往右写会盖住后面几拍的引线时，也改成往左写。
                    if (!faces.has(k0)) {
                        const mates = shown.filter((o) => Math.round(o.x0) === k0), over = mates.some((m) => m.x0 + m.wide > lineW + 10), hides = shown.some((o) => o.x0 > s.x0 + 12 && mates.some((m) => o.x0 < m.x0 + m.wide));
                        faces.set(k0, (over || hides) && mates.every((m) => m.x1 - m.wide >= -6));
                    }
                    if (faces.get(k0)) { x = s.x1 - wide; flip = true; } else if (x + wide > lineW + 10) x = Math.max(-6, lineW + 6 - wide);
                    let k = lanes.findIndex((end) => end + 8 <= x);
                    if (k < 0) k = lanes.push(0) - 1;
                    lanes[k] = x + wide;
                    laneH[k] = Math.max(laneH[k] ?? 0, s.h + 1);
                    const anchor = Math.min(Math.max(flip ? s.x1 - 1.5 : s.x0 + .5, x + 1), x + wide - 1);
                    out.labels.push({id: s.e.id, x: X + x, y: 0, k, h: s.h, w: wide, flip, meta, text: beat.text, ghost: s.e.ghost, own: s.e.own, plan: !beat.written, forks, warn, uid: line.uid, two, simul: sol.groups.get(s.e.id), draft: input.draft === s.e.id, lead: X + anchor});
                    const top = s.inCell ? y + stripH : sy - (bandsH || 4) + 4;
                    out.leads.push({id: s.e.id, x: X + anchor, y: top, h: 0, k});
                }
                const laneY = laneH.map((_, i) => sy + 1 + laneH.slice(0, i).reduce((a, b) => a + b, 0)), labelsH = laneH.reduce((a, b) => a + b, 0);
                for (let i = first; i < out.labels.length; i += 1) { const l = out.labels[i], q = out.leads[i]; l.y = laneY[l.k]; q.h = l.y - q.y; }
                // 刮去的那段底纹：切口之后到触发处为止。
                if (split && !pass.second && line.kind === "line") {
                    const a = Math.max(line.lo, input.rewind.from), b = Math.min(line.hi, input.rewind.triggerHi);
                    if (b > a) out.scrapes.push({x: X + xAt(line, a), w: xAt(line, b) - xAt(line, a), y: y, h: stripH});
                }
                if (line.kind === "fold") line.text = line.range ? "" : foldText(cal, line);
                if (line.kind === "line") {
                    if (level === "month") { const p = W.parts(cal, line.lo); line.gut = W.yearText(p, cal); }
                    if (level === "day") { const p = W.parts(cal, line.lo); line.gut = p.month.name; const b = Math.floor(line.hi / cal.ticksPerDay); if (one !== null && b >= one) { const a = Math.max(one, line.lo / cal.ticksPerDay); line.sub = `第 ${a - one + 1} 到 ${b - one + 1} 天`; } }
                    if (level === "period") { const d = line.lo / cal.ticksPerDay, p = W.parts(cal, line.lo); const n = one !== null && d >= one ? `第 ${d - one + 1} 天` : ""; const date = `${p.month.name}${p.day}日`; line.gut = mode === "n" && n ? n : date; line.sub = mode === "n" && n ? date : n; if (line.pass && line.key === cuts[0]?.key) line.passText = line.pass === 1 ? "第一遍" : "第二遍"; }
                } else if (line.range && line.hi - line.lo < cal.ticksPerDay * 3000) line.gutFold = W.yearText(W.parts(cal, line.lo), cal);
                out.lines.push(line);
                y = Math.max(sy + labelsH, y + stripH) + (line.kind === "fold" ? (line.range ? 10 : 8) : labelsH ? 18 : 14);
            }
            if (split && !pass.second) out.firstEnd = y;
        });

        // 纪刻度：每个纪下面列出有拍的年，长条是拍数，空心的是可能落在这一年的。
        if (level === "era" && out.lines[0]) {
            const rows = [];
            for (const c of out.lines[0].cols) {
                const map = new Map();
                for (const e of evs) { const a = u.year(e.lo), b = u.year(e.hi); for (let v = a.year; v <= b.year && v < a.year + 400; v += 1) { const t = v === a.year ? a : u.year(cal.daysBefore(v) * cal.ticksPerDay); if (t.lo < c.lo || t.lo > c.hi) continue; const r = map.get(v) ?? {key: t.key, lo: t.lo, name: W.yearText(W.parts(cal, t.lo), cal), sure: 0, maybe: 0}; r[a.year === b.year ? "sure" : "maybe"] += 1; map.set(v, r); } }
                [...map.entries()].sort((a, b) => a[0] - b[0]).forEach(([, r], i) => rows.push({...r, x: X + c.x0, w: c.x1 - c.x0 - 10, y: y + i * 30}));
            }
            const top = Math.max(1, ...rows.map((r) => r.sure + r.maybe)), cw = out.lines[0].cols[0].x1;
            rows.forEach((r) => { r.u = Math.min(9, Math.max(1, cw - (narrow ? 190 : 216)) / top); });
            out.years = rows; y = Math.max(y, ...rows.map((r) => r.y + 30));
        }

        // 同时：组里相邻的两拍用一道括号连起来。
        const groups = new Map();
        for (const l of out.labels) if (l.simul) groups.set(l.simul, [...(groups.get(l.simul) ?? []), l]);
        for (const ls of groups.values()) if (ls.length > 1) {
            const top = Math.min(...ls.map((l) => l.y)), bottom = Math.max(...ls.map((l) => l.y)), flip = ls.every((l) => l.flip);
            out.simuls.push({x: flip ? Math.max(...ls.map((l) => l.x + l.w)) : Math.min(...ls.map((l) => l.x)) - 7, y: top + 11, h: bottom - top + 2, flip});
            ls.forEach((l, i) => { if (i) l.meta.unshift({t: "同时"}); });
        }

        if (split && input.rewind.landing) {
            const a = out.lines.findLast((l) => l.pass === 1 && l.kind === "line"), b = out.lines.find((l) => l.pass === 2);
            const land = input.rewind.landing;
            if (a && b) {
                const x0 = X + xAt(b, Math.max(land.lo, b.lo)), x1 = X + xAt(b, Math.min(land.hi + 1, b.hi + 1));
                const tx = X + (xAt(a, input.rewind.triggerLo) + xAt(a, input.rewind.triggerHi)) / 2;
                const end = out.labels.filter((l) => l.uid === a.uid).reduce((m, l) => Math.max(m, l.y + l.h), a.y + a.h);
                out.rewind = {tx, ty: end + 4, lx: Math.max((x0 + x1) / 2, X + 12), ly: b.y - 14, x0, x1: Math.max(x1, x0 + 8), by: b.y - 12, off: land.hi < b.lo};
            }
        }
        // 没有时间的拍选中时，在它前后两拍之间让出一行。
        if (input.caret) {
            const prev = out.labels.find((l) => l.id === input.caret.prev), next = out.labels.find((l) => l.id === input.caret.next), at = prev ?? next, gap = 26;
            if (at) {
                const cut = prev ? at.y + 1 : at.y - 1;
                for (const list of [out.lines, out.labels, out.heads, out.bands, out.lasts, out.scrapes]) for (const o of list) if (o.y >= cut) o.y += gap;
                for (const o of [...out.leads, ...out.simuls]) if (o.y >= cut + 12) o.y += gap; else if (o.y + o.h > cut + 12) o.h += gap;
                out.caret = {x: at.x, y: prev ? prev.y + prev.h + 3 : next.y - gap + 1}; y += gap;
            }
        }
        out.height = y + (narrow ? 40 : 60);
        return out;
    }

    function html(input, L) {
        const {w, sol, level, mode, sel} = input, cal = sol.cal, one = W.dayOneIndex(w, cal), {esc, icon} = W;
        const shared = input.own;
        const px = (o) => Object.entries(o).map(([k, v]) => `${k}:${Math.round(v * 10) / 10}px`).join(";");
        const parts = [];
        for (const h of L.heads) parts.push(`<div class="head" data-k="h:${esc(h.text)}" style="${px({left: h.X, top: h.y})}">${esc(h.text)}</div>`);
        const selEv = sel ? L.labels.find((l) => l.id === sel) : null;
        for (const line of L.lines) {
            const cells = line.cols.map((c) => {
                if (line.kind === "fold") return "";
                if (c.gap) return `<span class="cell gap" style="${px({left: c.x0, width: c.x1 - c.x0})}"><i>${c.gap} 年</i></span>`;
                const has = c.sure > 0, isSel = sel && c.ids?.includes(sel), at = `${has || c.ghost || (c.maybe && level !== "day" && level !== "period") ? `data-act="zoomto" data-arg="${c.lo}" ` : ""}data-u="${c.key}" data-k="u:${c.key}${line.pass === 2 ? "b" : ""}" style="${px({left: c.x0, width: c.x1 - c.x0})}"`;
                if (level === "day") {
                    const n = mode === "n" && one !== null && c.day >= one ? c.day - one + 1 : c.n;
                    const sh = shared && has && !c.ids.some((i) => shared.has(i));
                    const show = has || c.ghost || n === 1 || n % 5 === 0;
                    return `<span class="cell${has ? " has" : ""}${sh ? " shared" : ""}${isSel ? " sel" : ""}" ${at} title="${esc(W.dayText(w, cal, c.day))}${one !== null && c.day >= one ? `，第 ${c.day - one + 1} 天` : ""}">${show ? n : ""}</span>`;
                }
                if (level === "period") return `<span class="cell${has ? " has" : ""}${shared && has && !c.ids.some((i) => shared.has(i)) ? " shared" : ""}${isSel ? " sel" : ""}" ${at.replace("zoomto", "cell").replace(/data-arg="[^"]*"/, `data-arg="${c.lo},${c.hi}"`)} title="${esc(c.name)}">${textWidth(c.name, "11px sans-serif") + 3 < c.x1 - c.x0 ? esc(c.name) : ""}</span>`;
                const count = c.count ? `<b class="num">${c.sure}</b><em>拍${c.maybe ? `，另有 ${c.maybe} 拍可能` : ""}</em>` : c.maybe && !has ? `<em>可能 ${c.maybe} 拍</em>` : "";
                const name = level === "year" ? W.yearText(W.parts(cal, c.lo), cal) : c.name;
                return `<span class="cell over${c.count ? " count" : ""}" role="button" aria-label="${esc(name)}，${c.sure} 拍，可能 ${c.maybe} 拍" ${at}><span class="nm">${esc(name)}</span>${level === "year" || level === "month" ? `<span style="margin-top:14px;display:grid;justify-items:center">${c.count ? `<em style="margin:0"><b class="num" style="font-size:16px">${c.sure}</b> 拍${c.maybe ? `，可能 ${c.maybe}` : ""}</em>` : count}</span>` : count}</span>`;
            }).join("");
            parts.push(`<div class="st ${line.kind}${line.range ? " range" : ""}" data-k="u:${line.uid}" data-line="${line.uid}" style="${px({left: L.X, top: line.y, width: line.w, height: line.h})}"><div class="cells">${cells}</div>${line.text ? `<span class="foldn">${esc(line.text)}</span>` : ""}</div>`);
            if (line.gut) parts.push(`<div class="gut" data-k="g:${line.uid}" style="${px({left: L.heads[0]?.X ?? (input.narrow ? 14 : 22), top: line.y + (line.h > 40 ? 10 : line.sub || line.passText ? -3 : line.h > 24 ? 2 : 0)})}">${esc(line.gut)}${line.sub ? `<small>${esc(line.sub)}</small>` : ""}${line.passText ? `<small>${line.passText}</small>` : ""}</div>`);
            else if (line.gutFold) parts.push(`<div class="gut foldt" style="${px({left: input.narrow ? 14 : 22, top: line.y - 2})}">${esc(line.gutFold)}</div>`);
        }
        for (const s of L.scrapes) parts.push(`<div class="scrape" style="${px({left: s.x, top: s.y - 4, width: s.w, height: s.h + 8})}"></div>`);
        for (const b of L.bands) parts.push(`<div class="band${b.w < 18 ? " tiny" : ""}${b.l ? " l" : ""}${b.r ? " r" : ""}${b.id === sel ? " sel" : ""}${b.ghost ? " ghost" : ""}${input.draft === b.id ? " draft" : ""}" data-act="beat" data-arg="${b.id}" data-band="${b.id}" title="${esc(w.beats[b.id].text)}" style="${px({left: b.x, top: b.y, width: b.w})}"></div>`);
        for (const b of L.lasts) parts.push(`<div data-act="beat" data-arg="${b.id}" class="last ${b.kind}${b.id === sel ? " sel" : ""}" title="${esc(w.beats[b.id].text)}：${b.kind === "sure" ? "一定还在" : "可能还在"}" style="${px({left: b.x, top: b.y, width: b.w})}">${b.name ? `<span>${esc(b.name)}</span>` : ""}</div>`);
        for (const l of L.leads) parts.push(`<i class="lead${l.id === sel ? " sel" : ""}" style="${px({left: l.x, top: l.y, height: Math.max(0, l.h)})}"></i>`);
        for (const s of L.simuls) parts.push(`<i class="simul${s.flip ? " f" : ""}" style="${px({left: s.x, top: s.y, height: s.h})}"></i>`);
        for (const l of L.labels) parts.push(`<button class="lb${l.two ? " two" : ""}${l.flip ? " flip" : ""}${l.id === sel ? " sel" : ""}${l.ghost ? " ghost" : ""}${l.plan ? " plan" : ""}${l.draft ? " draft" : ""}${input.hot?.has(l.id) ? " hot" : ""}" data-act="beat" data-arg="${l.id}" data-k="b:${l.id}" data-beat="${l.id}" style="${px({left: l.x, top: l.y, width: l.w, height: l.h})}">${l.warn ? `<span class="warn" title="这一拍有问题">${icon("triangle-alert")}</span>` : ""}<span class="t">${esc(l.text)}</span>${l.meta.map((m) => `<span class="m${m.w ? " w" : ""}">${esc(m.t)}</span>`).join("")}${l.forks.length ? `<span class="fk" title="${esc(l.forks.map((f) => f.name).join("、"))}从这里分出">${icon("git-fork")}</span>` : ""}</button>`);
        for (const y of L.years ?? []) parts.push(`<button class="yr" data-act="zoomto" data-arg="${y.lo}" data-k="u:${y.key}" data-f="yr-${y.key}" style="${px({left: y.x, top: y.y, width: y.w, "--u": y.u})}"><span class="t">${esc(y.name)}</span><i style="width:${y.sure * y.u}px"></i><i class="q" style="width:${y.maybe * y.u}px"></i><span class="m">${y.sure ? `${y.sure} 拍` : ""}${y.sure && y.maybe ? "，" : ""}${y.maybe ? `可能 ${y.maybe} 拍` : ""}</span></button>`);
        const r = L.rewind;
        if (r && !r.off) {
            const mid = (r.ty + r.ly) / 2 + 2;
            const near = Math.abs(r.tx - r.lx) < 24;
            if (near) r.lx = r.tx;
            parts.push(near ? `<svg class="rewind" width="1" height="1"><path class="arc" d="M${r.tx} ${r.ty} V${r.ly - 3}"/><path d="M${r.lx - 5} ${r.ly - 8} L${r.lx} ${r.ly - 2} L${r.lx + 5} ${r.ly - 8}"/></svg>` : `<svg class="rewind" width="1" height="1"><path class="arc" d="M${r.tx} ${r.ty} V${mid - 10} Q${r.tx} ${mid} ${r.tx - 10} ${mid} H${r.lx + 10} Q${r.lx} ${mid} ${r.lx} ${mid + 10} V${r.ly - 3}"/><path d="M${r.lx - 5} ${r.ly - 8} L${r.lx} ${r.ly - 2} L${r.lx + 5} ${r.ly - 8}"/></svg>`);
            parts.push(`<div class="band l r land" style="${px({left: r.x0, top: r.by, width: r.x1 - r.x0})}"></div>`);
            const room = r.tx - r.lx, fits = (t, font) => { const tw = textWidth(t, font) + 16; if (near) return r.lx + 10 + tw > L.width - 8 ? r.lx - 10 - tw : r.lx + 10; return Math.max(4, Math.min(r.lx + Math.max(12, room / 2 - 70), L.width - tw - 10)); };
            parts.push(`<div class="rwt" data-rw style="${px({left: fits(input.rewind.text, "13px sans-serif"), top: mid - 10})}">${esc(input.rewind.text)}</div>`);
            if (input.rewind.keep) parts.push(`<div class="rwt k" style="${px({left: fits(input.rewind.keep, "15px KaiTi, serif"), top: mid + 12})}">${esc(input.rewind.keep)}</div>`);
        } else if (r?.off) parts.push(`<div class="rwt" style="${px({left: L.X, top: r.ty + 14})}">${esc(input.rewind.text)}，落在更早的日子</div>`);
        // 没有时间的拍选中时：用校对的脱字符指出它在哪两拍之间。
        if (L.caret) parts.push(`<div class="caret" style="${px({left: L.caret.x, top: L.caret.y})}">${esc(W.short(w, sel, 18))}</div>`);
        return parts.join("");
    }

    root.Page = {LEVELS, layout, html, units, xAt, textWidth, dayPeriods};
})(window);
