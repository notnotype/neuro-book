/* 把样本变成一份可以改的世界，并用产品自己的 nb-time 内核现算时间、年龄与四类诊断。
 * 时间数字都来自内核；这里只负责“哪条线看得到哪些拍”与诊断的归并。 */
(function (root) {
    const T = root.NbTime;
    const clone = (v) => JSON.parse(JSON.stringify(v));

    /** 初始世界。用改历法之前的那份历法（夜月 37 天），这样“把夜月改短”能当场走一遍。 */
    function createWorld(sample, {onlyMain = false, calendar} = {}) {
        const c = sample.custom;
        const beats = {};
        for (const b of c.beats) beats[b.id] = clone(b);
        const own = (line) => c.beats.filter((b) => b.line === line);
        const lines = onlyMain ? [] : c.lines.summary.map((s) => {
            const f = c.lines.forks[s.id];
            return {id: s.id, name: f.name, type: f.type, parent: f.parent, cut: f.cut, trigger: f.trigger ?? null, back: f.back ?? null, who: f.who ?? null,
                carry: clone(f.carry ?? []), end: f.end ?? "continue", endAt: f.endAt ?? null,
                own: own(s.id).filter((b) => b.order !== null).map((b) => b.id), loose: own(s.id).filter((b) => b.order === null).map((b) => b.id)};
        });
        const isBeat = (id) => beats[id] !== undefined;
        return {calendar: clone(calendar ?? c.calendarEdit.before), dayOne: clone(c.dayOne), fuzzy: clone(c.fuzzy), beats, lines, main: c.views.main.filter(isBeat), people: c.people, chapters: c.chapters};
    }

    const lineOf = (w, id) => (id === "main" ? null : w.lines.find((l) => l.id === id));
    function placed(w, id) {
        const line = lineOf(w, id);
        if (!line) return w.main;
        return [...w.main.slice(0, w.main.indexOf(line.cut) + 1), ...line.own];
    }
    const view = (w, id) => [...placed(w, id), ...(lineOf(w, id)?.loose ?? [])];
    /** 被抹掉的那段：父线上切口之后、到触发处为止（含）。 */
    function wiped(w, fork) {
        if (!fork || fork.type !== "rollback" || !fork.cut || !fork.trigger) return [];
        return w.main.slice(w.main.indexOf(fork.cut) + 1, w.main.indexOf(fork.trigger) + 1);
    }

    const compiledCache = new WeakMap();
    function compiled(cal) {
        let v = compiledCache.get(cal);
        if (!v) compiledCache.set(cal, (v = T.compileCalendar(cal)));
        return v;
    }
    const refOf = (id, index) => `${id}#${index}`;
    const parseRef = (ref) => { const [id, index] = ref.split("#"); return {id, index: Number(index)}; };

    function solve(w, lineId) {
        const cal = compiled(w.calendar);
        const ids = placed(w, lineId);
        const inputs = ids.map((id) => ({id, statements: w.beats[id].when.map((s, i) => ({ref: refOf(id, i), lowered: T.lowerStatement(s, cal, w.fuzzy)}))}));
        const built = T.assembleNetwork({events: inputs, exists: (id) => w.beats[id] !== undefined, bodyOf: (x) => x});
        const line = lineOf(w, lineId);
        const constraints = [...built.constraints];
        let forkProblem = null;
        let landing = null;
        const virtual = [];
        if (line && line.type === "rollback" && line.back) {
            const r = rollback(w, line);
            landing = r.landing;
            forkProblem = r.problem;
            // 与内核 rollbackConstraints 相同：R 接父线算好的范围，子线自己的拍不早于 R。
            if (!forkProblem && r.constraints.length) {
                virtual.push("~R");
                constraints.push(...r.constraints, ...line.own.map((id) => ({from: {kind: "event", id: "~R", edge: "start"}, to: {kind: "event", id, edge: "start"}, lo: 0, hi: Infinity, ref: `${line.cut}|before`})));
            }
        }
        const net = T.solveNetwork({events: [...built.events, ...virtual], constraints, virtual});
        const ranges = {};
        for (const id of ids) ranges[id] = {start: net.range(id), end: net.range(id, "end")};
        for (const id of line?.loose ?? []) ranges[id] = {start: {state: "unconstrained", loose: true}, end: {state: "unconstrained"}};
        const groups = simultaneous(w, ids);
        const mismatches = T.placementMismatches(net, built.constraints, (id) => groups.get(id));
        const problems = [];
        net.conflicts.forEach((c) => problems.push({kind: "conflict", key: `conflict:${[...c.events].sort().join(",")}`, refs: c.refs.filter((r) => r.includes("#")), events: c.events.filter((e) => e !== "~R")}));
        mismatches.forEach((m) => problems.push({kind: "mismatch", key: `mismatch:${m.event}`, event: m.event, partner: m.partner, count: m.count, events: [m.event, m.partner]}));
        built.invalid.filter((i) => i.reason !== "birth-ambiguous" ).forEach((i) => problems.push({kind: "invalid", key: `invalid:${i.ref}`, ref: i.ref, event: i.event, reason: i.reason, events: [i.event]}));
        if (forkProblem) problems.push({kind: "fork", key: `fork:${line.id}`, line: line.id, reason: forkProblem, events: [line.cut, line.trigger]});
        return {line: lineId, ids, all: view(w, lineId), ranges, net, cal, births: built.births, problems, groups, landing};
    }

    /** 倒回去的那一刻 R：触发处减去“倒回多久”。切口一定晚于 R 时，说法对不上。 */
    function rollback(w, fork) {
        const cal = compiled(w.calendar);
        const parent = solve(w, "main");
        const back = T.gapRange(cal, w.fuzzy, fork.back);
        if ("invalid" in back) return {landing: null, problem: "word-missing", constraints: []};
        const between = parent.net.between(fork.cut, fork.trigger);
        const trigger = parent.net.bounds(fork.trigger);
        if (between.state === "conflict" || trigger.state === "conflict") return {landing: null, problem: "parent-undetermined", constraints: []};
        const constraints = [];
        let landing = null;
        const node = {kind: "event", id: "~R", edge: "start"};
        if (between.state === "ok") constraints.push({from: {kind: "event", id: fork.cut, edge: "start"}, to: node, lo: between.lo - back.hi, hi: between.hi - back.lo, ref: `${fork.cut}|back`});
        if (trigger.state === "ok" && trigger.anchored) {
            landing = {lo: trigger.lo - back.hi, hi: trigger.hi - back.lo};
            constraints.push({from: {kind: "origin"}, to: node, lo: landing.lo, hi: landing.hi, ref: `${fork.cut}|anchor`});
        }
        const problem = between.state === "ok" && between.hi - back.lo < 0 ? "cut-after-back" : null;
        return {landing, problem, constraints, between: between.state === "ok" ? between : null};
    }

    /** 用“同一时刻”（间隔 0）连起来的拍是一个同时组。 */
    function simultaneous(w, ids) {
        const set = new Set(ids), map = new Map();
        for (const id of ids) for (const s of w.beats[id].when) {
            if ((s.kind !== "after" && s.kind !== "before") || !s.gap || s.gap.min !== 0 || s.gap.max !== 0 || !set.has(s.of)) continue;
            const g = map.get(s.of) ?? s.of;
            map.set(s.of, g); map.set(id, g);
        }
        return map;
    }

    function age(w, sol, id, who) {
        const beat = w.beats[id];
        if (sol.ranges[id]?.start.loose) return {kind: "unknown", loose: true};
        const ages = beat.when.filter((s) => s.kind === "age" && s.who === who).map((s) => s.years);
        return T.ageAt(sol.net, sol.cal, id, ages, sol.births.get(who) ?? []);
    }
    function ageText(a) {
        if (a.kind === "years") return a.min === a.max ? `${a.min} 岁` : `${a.min} 到 ${a.max} 岁`;
        return {atLeast: `至少 ${a.min} 岁`, notBorn: "尚未出生", conflict: "不可确定", unknown: "不知道"}[a.kind];
    }

    /** 每条线的问题；键相同算同一条，用来说清“会新增、会消失”。 */
    function diagnose(w) {
        const out = {};
        for (const id of ["main", ...w.lines.map((l) => l.id)]) out[id] = solve(w, id).problems;
        return out;
    }
    function diff(before, after) {
        const keys = (l) => new Map((l ?? []).map((p) => [p.key, p]));
        const a = keys(before), b = keys(after);
        return {added: [...b].filter(([k]) => !a.has(k)).map(([, p]) => p), removed: [...a].filter(([k]) => !b.has(k)).map(([, p]) => p)};
    }

    /** 去掉一句以后，其余几句给这句留下的余地（日）：打架时拿来给改法。 */
    function roomFor(w, lineId, id, index) {
        const s = w.beats[id].when[index];
        if (s.kind !== "after" && s.kind !== "before") return null;
        const next = {...w, beats: {...w.beats, [id]: {...w.beats[id], when: w.beats[id].when.filter((_, i) => i !== index)}}};
        const span = s.kind === "after" ? solve(next, lineId).net.between(s.of, id) : solve(next, lineId).net.between(id, s.of);
        return span.state === "ok" ? span : null;
    }

    root.Engine = {createWorld, placed, view, wiped, solve, rollback, age, ageText, diagnose, diff, roomFor, lineOf, compiled, refOf, parseRef, clone};
})(typeof window === "undefined" ? globalThis : window);
