/* 把内核给的范围与说法写成中文。数字全部来自内核的 lo、hi，这里只管写法。 */
(function (root) {
    const T = root.NbTime;
    const UNIT = {year: "年", month: "个月", day: "天", hour: "小时", minute: "分钟"};
    const esc = (s) => String(s ?? "").replace(/[&<>"]/g, (c) => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"})[c]);
    const icon = (name) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${root.ICONS[name] ?? ""}</svg>`;

    const parts = (cal, tick) => T.timeParts(cal, tick);
    const yearText = (p, cal) => {
        if (p.era) return `${p.era.name}${p.eraYear}年`;
        const first = cal.calendar.eras?.[0];
        return first ? `${first.name}前${first.start - p.year}年` : `${p.year}年`;
    };
    const dayIndex = (cal, tick) => Math.floor(tick / cal.ticksPerDay);
    function dayOneIndex(w, cal) {
        if (!w.dayOne || T.dayOneProblem(cal, w.dayOne)) return null;
        return T.dayOneTick(cal, w.dayOne) / cal.ticksPerDay;
    }
    const hm = (cal, tick) => {
        const within = tick - dayIndex(cal, tick) * cal.ticksPerDay;
        const h = Math.floor(within / cal.ticksPerHour), m = Math.round((within % cal.ticksPerHour) / cal.ticksPerMinute);
        return `${h} 时${m ? ` ${m} 分` : ""}`;
    };
    /** 正好是某个时段时给它的名字（跨零点的“深夜”也认得）。 */
    function periodOf(cal, lo, hi) {
        const d = dayIndex(cal, lo) * cal.ticksPerDay;
        for (const p of cal.calendar.periods ?? []) {
            const from = d + p.from * cal.ticksPerHour, to = d + (p.to > p.from ? p.to : p.to + cal.calendar.hoursPerDay) * cal.ticksPerHour - 1;
            if (from === lo && to === hi) return p;
        }
        return null;
    }
    /** opts：mode 写法（date、n），brief 省掉年。 */
    function dayText(w, cal, index, opts = {}) {
        const one = opts.mode === "n" ? dayOneIndex(w, cal) : null;
        if (one !== null && index >= one) return `第 ${index - one + 1} 天`;
        const p = parts(cal, index * cal.ticksPerDay);
        return `${opts.brief ? "" : yearText(p, cal)}${p.month.name}${p.day}日`;
    }
    function rangeText(w, cal, lo, hi, opts = {}) {
        if (!Number.isFinite(lo) && !Number.isFinite(hi)) return "不知道";
        if (!Number.isFinite(lo)) return `${dayText(w, cal, dayIndex(cal, hi), opts)}之前`;
        if (!Number.isFinite(hi)) return `${dayText(w, cal, dayIndex(cal, lo), opts)}之后`;
        const tpd = cal.ticksPerDay, a = dayIndex(cal, lo), b = dayIndex(cal, hi);
        const period = cal.ticksPerHour ? periodOf(cal, lo, hi) : null;
        if (period) return `${dayText(w, cal, a, opts)} ${period.name}`;
        if (lo % tpd === 0 && (hi + 1) % tpd === 0) {
            if (a === b) return dayText(w, cal, a, opts);
            const p = parts(cal, lo);
            const m = cal.calendar.months.findIndex((x) => x.id === p.month.id);
            const ys = cal.daysBefore(p.year), ye = cal.daysBefore(p.year + 1) - 1;
            if (a === ys && b === ye) return yearText(p, cal);
            const ms = cal.monthStart(p.year, m);
            if (a === ms && b === ms + cal.monthDays(p.year)[m] - 1) return `${opts.brief ? "" : yearText(p, cal)}${p.month.name}`;
        }
        if (hi - lo < tpd && cal.ticksPerHour) {
            const end = hi + 1, next = dayIndex(cal, hi) !== a ? "次日 " : "";
            return `${dayText(w, cal, a, opts)} ${hm(cal, lo)}到${next || " "}${hm(cal, end)}`;
        }
        const left = dayText(w, cal, a, opts), right = dayText(w, cal, b, opts);
        if (left.startsWith("第 ") && right.startsWith("第 ")) return `${left}到${right}`;
        const pa = parts(cal, lo), pb = parts(cal, hi);
        if (pa.year === pb.year && pa.month.id === pb.month.id && !right.startsWith("第 ")) return `${left}到 ${pb.day}日`;
        return pa.year === pb.year && !right.startsWith("第 ") ? `${left}到${dayText(w, cal, b, {...opts, brief: true})}` : `${left}到${right}`;
    }

    function gapText(w, gap, {plain = false} = {}) {
        if (!gap) return "";
        if (gap.word) {
            const d = w.fuzzy.words[gap.word];
            return d && !plain ? `${gap.word}（${numbers(d)}）` : gap.word;
        }
        return numbers(gap);
    }
    const numbers = (g) => (g.max === undefined || g.max === null ? `${g.min} ${UNIT[g.unit]}以上` : g.min === g.max ? `${g.min} ${UNIT[g.unit]}` : `${g.min} 到 ${g.max} ${UNIT[g.unit]}`);
    const short = (w, id, n = 11) => { const t = w.beats[id]?.text ?? "已撤销的拍"; return t.length > n ? `${t.slice(0, n)}…` : t; };
    const person = (w, id) => w.people.find((p) => p.id === id)?.name ?? "";
    /** 一条说法读成了什么。 */
    function statementText(w, s) {
        switch (s.kind) {
            case "date": {
                const cal = w.calendar;
                const era = (cal.eras ?? []).find((e) => e.id === s.era), month = cal.months.find((m) => m.id === s.month), period = (cal.periods ?? []).find((p) => p.id === s.period);
                const bits = `${era ? era.name : ""}${s.year}年${s.month ? month?.name ?? "（没有这个月）" : ""}${s.day ? `${s.day}日` : ""}`;
                return `${s.approx ? "约 " : ""}${s.era && !era ? "（没有这个纪）" : ""}${bits}${period ? ` ${period.name}` : ""}${s.hour !== undefined ? ` ${s.hour} 时${s.minute ? ` ${s.minute} 分` : ""}` : ""}${s.uncertain ? "，没把握" : ""}`;
            }
            case "after": case "before": {
                const of = `「${short(w, s.of)}」`;
                if (s.gap && s.gap.min === 0 && s.gap.max === 0) return `与${of}同时`;
                return `${of}${s.edge === "end" ? "结束" : ""}${s.kind === "after" ? "之后" : "之前"}${s.gap ? ` ${gapText(w, s.gap)}` : ""}`;
            }
            case "lasts": return `持续 ${gapText(w, s.lasts)}`;
            case "age": return `${person(w, s.who)} ${s.years.min === s.years.max ? s.years.min : `${s.years.min} 到 ${s.years.max}`} 岁`;
            case "birth": return `${person(w, s.who)}出生`;
            default: return "只有原话";
        }
    }
    const basisText = (s) => ({telling: "正文", author: "作者", inferred: "推断"})[s.basis?.kind] ?? "作者";
    function reasonText(w, p) {
        const s = w.beats[p.event].when[Engine.parseRef(p.ref).index];
        const month = w.calendar.months.find((m) => m.id === s?.month);
        if (p.reason === "day-out-of-range") {
            const era = (w.calendar.eras ?? []).find((e) => e.id === s.era), y = s.year + (era ? era.start - 1 : 0);
            return `${month.name}在这一年只有 ${Engine.compiled(w.calendar).monthDays(y)[w.calendar.months.indexOf(month)]} 天`;
        }
        return {"era-missing": "没有这个纪", "month-missing": "没有这个月", "period-missing": "没有这个时段", "word-missing": "词表里没有这个词", "target-missing": "它指的那一拍不在了", "unit-too-fine": "比历法的最小单位还细", "out-of-range": "超出能算的年份"}[p.reason] ?? "这句话在历法里不成立";
    }
    root.Words = {UNIT, esc, icon, parts, yearText, dayIndex, dayOneIndex, hm, periodOf, dayText, rangeText, gapText, numbers, short, person, statementText, basisText, reasonText};
})(window);
