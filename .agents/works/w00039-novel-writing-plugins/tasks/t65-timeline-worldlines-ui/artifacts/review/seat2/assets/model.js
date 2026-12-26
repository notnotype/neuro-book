/*
 * 原型的数据层。历法、求解、中文读法都调 kernel.js（nb-time 原样打包）；
 * 世界线怎样拼视图、回溯落在哪、四类诊断怎样收，按 nb-canon 的 time/network、time/rollback、time/state 移植。
 * tools/check-model.cjs 拿它的结果与 sample-data 逐项对账。
 */
(function (root) {
"use strict";
const T = root.NBT;
const R = "~R";

const sortedJson = (value) => {
    if (Array.isArray(value)) return `[${value.map(sortedJson).join(",")}]`;
    if (value !== null && typeof value === "object") return `{${Object.keys(value).filter((k) => value[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${sortedJson(value[k])}`).join(",")}}`;
    return JSON.stringify(value);
};
const keyOf = (id, statement) => `${id}|${sortedJson(statement)}`;

const compiledCache = new WeakMap();
const compile = (calendar) => {
    let c = compiledCache.get(calendar);
    if (!c) compiledCache.set(calendar, c = T.compileCalendar(calendar));
    return c;
};

/** 从样本建一份可改的世界。状态全是普通值，每次改动换新对象，撤销直接换回旧的那份。 */
function fromSample(sample, {only = false, noRollback = false, before = false} = {}) {
    const beats = {};
    for (const b of sample.beats) beats[b.id] = b;
    const own = (line) => sample.beats.filter((b) => b.line === line && b.order !== null).sort((a, b) => (a.order < b.order ? -1 : 1)).map((b) => b.id);
    const lines = only ? [] : sample.lines.summary.filter((l) => !(noRollback && l.id === "l1")).map((l) => {
        const fork = sample.lines.forks[l.id];
        return {id: l.id, name: l.name, parent: l.parent, type: l.type, who: l.who, cut: l.cut, trigger: l.trigger, back: fork.back, carry: fork.carry || [], end: fork.end || "continue", endAt: fork.endAt, fork: l.fork};
    });
    const orders = {main: own("main")};
    const loose = {};
    for (const l of lines) {
        orders[l.id] = own(l.id);
        loose[l.id] = sample.beats.filter((b) => b.line === l.id && b.order === null).map((b) => b.id);
    }
    return {beats, orders, loose, lines, calendar: before ? sample.calendarEdit.before : sample.calendar, dayOne: sample.dayOne, fuzzy: sample.fuzzy, previous: null, chapterLine: Object.fromEntries(sample.chapters.map((c) => [c.id, c.line]))};
}

const lineOf = (w, id) => w.lines.find((l) => l.id === id);
function sequence(w, line) {
    if (line === "main") return w.orders.main;
    const l = lineOf(w, line);
    const parent = sequence(w, l.parent);
    return [...parent.slice(0, parent.indexOf(l.cut) + 1), ...w.orders[line]];
}
/** 这条线上切口及以前、从父线来的拍。 */
const inherited = (w, line) => {
    if (line === "main") return new Set();
    const l = lineOf(w, line);
    const parent = sequence(w, l.parent);
    return new Set(parent.slice(0, parent.indexOf(l.cut) + 1));
};
/** 被抹掉的那段：父线上切口之后、到触发处为止（含触发处）。 */
function wiped(w, line) {
    const l = lineOf(w, line);
    if (!l || l.type !== "rollback" || !l.trigger) return [];
    const parent = sequence(w, l.parent);
    return parent.slice(parent.indexOf(l.cut) + 1, parent.indexOf(l.trigger) + 1);
}
/** 切口之后还没讲的拍：没写、也没排进哪一章。 */
const untold = (w, parent, cut) => {
    const seq = sequence(w, parent);
    return seq.slice(seq.indexOf(cut) + 1).filter((id) => !w.beats[id].written && w.beats[id].chapter === null);
};

const solved = new WeakMap();
/** 一条线的时间：网络、诊断、每一拍的起止与年龄。按世界对象缓存。 */
function solve(w, line) {
    let byLine = solved.get(w);
    if (!byLine) solved.set(w, byLine = {});
    if (byLine[line]) return byLine[line];
    const c = compile(w.calendar);
    const seq = sequence(w, line);
    const refs = new Map();
    const events = seq.map((id) => {
        const seen = new Map();
        return {id, statements: w.beats[id].when.map((s, index) => {
            const json = sortedJson(s);
            const n = seen.get(json) || 0;
            seen.set(json, n + 1);
            const ref = `${id}|${json}${n ? `#${n}` : ""}`;
            refs.set(ref, {beat: id, index, statement: s});
            return {ref, lowered: T.lowerStatement(s, c, w.fuzzy)};
        })};
    });
    const assembled = T.assembleNetwork({events, exists: (id) => id in w.beats, bodyOf: (id) => id});
    const l = lineOf(w, line);
    let constraints = assembled.constraints;
    let nodes = assembled.events;
    let mismatch = null;
    if (l && l.type === "rollback" && l.back) {
        const parent = solve(w, l.parent).net;
        const back = T.gapRange(c, w.fuzzy, l.back);
        const between = parent.between(l.cut, l.trigger);
        const trigger = parent.bounds(l.trigger);
        if ("invalid" in back) mismatch = "word-missing";
        else if (between.state === "conflict" || trigger.state === "conflict") mismatch = "parent-undetermined";
        else {
            const node = {kind: "event", id: R, edge: "start"};
            const extra = [];
            if (between.state === "ok") extra.push({from: {kind: "event", id: l.cut, edge: "start"}, to: node, lo: between.lo - back.hi, hi: between.hi - back.lo, ref: `${l.cut}|fork ${l.id} back`});
            if (trigger.state === "ok" && trigger.anchored) extra.push({from: {kind: "origin"}, to: node, lo: trigger.lo - back.hi, hi: trigger.hi - back.lo, ref: `${l.cut}|fork ${l.id} anchor`});
            if (extra.length) {
                for (const id of w.orders[line]) extra.push({from: node, to: {kind: "event", id, edge: "start"}, lo: 0, hi: Infinity, ref: `${l.cut}|fork ${l.id} before ${id}`});
                constraints = [...constraints, ...extra];
                nodes = [...nodes, R];
            }
        }
    }
    const net = T.solveNetwork({events: nodes, constraints, virtual: [R]});
    // 同时：间隔正好是零的 after、before。同组不比先后。
    const mate = new Map();
    const find = (id) => { while (mate.has(id) && mate.get(id) !== id) id = mate.get(id); return id; };
    for (const id of seq) for (const s of w.beats[id].when) if ((s.kind === "after" || s.kind === "before") && s.gap && s.gap.min === 0 && s.gap.max === 0 && seq.includes(s.of)) {
        for (const x of [id, s.of]) if (!mate.has(x)) mate.set(x, x);
        mate.set(find(id), find(s.of));
    }
    const groupOf = (id) => (mate.has(id) ? find(id) : undefined);
    const beatOf = (ref) => ref.slice(0, ref.indexOf("|"));
    const pending = [
        ...assembled.invalid.map((i) => ({kind: "time-invalid", beats: [i.event, ...(i.involves || [])], beat: i.event, ref: i.ref, reason: i.reason, key: `invalid:${i.ref}`})),
        ...net.conflicts.map((x) => {
            const own = [...new Set(x.refs)].filter((ref) => refs.has(ref));
            return {kind: "time-conflict", refs: own, forkRefs: x.refs.filter((ref) => !refs.has(ref)), beats: [...new Set(x.refs.map(beatOf))], key: `conflict:${[...new Set(x.refs)].sort().join()}`};
        }),
        ...T.placementMismatches(net, assembled.constraints, groupOf).map((m) => ({kind: "time-placement-mismatch", beat: m.event, partner: m.partner, beats: [m.event, m.partner], key: `placement:${m.event}`})),
    ];
    if (l && l.type === "rollback" && l.back) {
        if (!mismatch && net.component(R) !== undefined) {
            const gap = net.between(R, l.cut);
            if (gap.state === "ok" && gap.lo > 0) mismatch = "cut-after-back";
        }
        if (mismatch) pending.push({kind: "fork-time-mismatch", line, beats: [l.cut, l.trigger], beat: l.cut, reason: mismatch, key: `fork:${line}`});
    }
    const invalidOf = new Map();
    for (const i of assembled.invalid) invalidOf.set(i.ref, i.reason);
    const ranges = {};
    const age = (id, who) => T.ageAt(net, c, id, w.beats[id].when.filter((s) => s.kind === "age" && s.who === who).map((s) => s.years), assembled.births.get(who) || []);
    const range = (id) => ranges[id] || (ranges[id] = seq.includes(id) ? {start: net.range(id, "start"), end: net.range(id, "end")} : {start: {state: "unplaced"}, end: {state: "unplaced"}});
    return byLine[line] = {line, seq, net, refs, pending, invalidOf, groupOf, range, age, births: assembled.births, landing: nodes.includes(R) ? net.bounds(R) : null};
}

const dayOneOk = (w) => w.dayOne && T.dayOneProblem(compile(w.calendar), w.dayOne) === null;

/** 一拍属于六种里的哪一种（按日看；范围与确切随刻度互换由画的地方再判）。 */
function stateOf(w, line, id) {
    const s = solve(w, line);
    const r = s.range(id).start;
    if (r.state === "conflict") return "conflict";
    if (r.state === "unplaced") return "unplaced";
    if (r.state === "ok" && r.anchored) return "anchored";
    if (r.state === "ok") {
        // 自己是原点、又没人指着它的不算相对。
        return "relative";
    }
    const when = w.beats[id].when;
    if (when.some((x) => s.invalidOf.has(keyOf(id, x)))) return "invalid";
    if (when.some((x) => x.kind === "quote")) return "quote";
    return "none";
}

function patchBeat(w, id, patch) { return {...w, beats: {...w.beats, [id]: {...w.beats[id], ...patch}}}; }
const setWhen = (w, id, when) => patchBeat(w, id, {when});
/** 两份世界之间，一条线上的诊断差了哪些。 */
function diff(a, b, line) {
    const has = (w) => line === "main" || lineOf(w, line);
    const left = has(a) ? solve(a, line).pending : [];
    const right = has(b) ? solve(b, line).pending : [];
    const [ka, kb] = [new Set(left.map((p) => p.key)), new Set(right.map((p) => p.key))];
    return {added: right.filter((p) => !ka.has(p.key)), gone: left.filter((p) => !kb.has(p.key))};
}
/** 按时间挪先后：把安放晚了的那件挪到对方前面。 */
function moveBefore(w, id, partner) {
    const line = w.beats[id].line;
    const order = w.orders[line].filter((x) => x !== id);
    const at = order.indexOf(partner);
    if (at < 0) return w;
    order.splice(at, 0, id);
    return {...w, orders: {...w.orders, [line]: order}};
}

let made = 0;
function createFork(w, d) {
    const id = `n${++made}`;
    const copies = d.copy.map((from, index) => ({...w.beats[from], id: `${id}-${index}`, line: id, order: null, certainty: "idea", copiedFrom: from}));
    const map = Object.fromEntries(copies.map((b) => [b.copiedFrom, b.id]));
    const beats = {...w.beats};
    for (const b of copies) beats[b.id] = {...b, when: b.when.map((s) => (s.of && map[s.of] ? {...s, of: map[s.of]} : s))};
    const line = {id, name: d.name, parent: d.parent, type: d.type, cut: d.cut, end: "continue", carry: d.type === "rollback" ? d.carry : [], ...(d.type === "rollback" ? {trigger: d.trigger, who: d.who, back: d.back} : {})};
    return {world: {...w, beats, lines: [...w.lines, line], orders: {...w.orders, [id]: []}, loose: {...w.loose, [id]: copies.map((b) => b.id)}}, id};
}

/**
 * 打架的一圈里，某一句“如果不算它”，别的几句会把它推到哪；据此给出改成多少就对得上，并用内核验一遍。
 */
function witness(w, line, conflict, ref) {
    const s = solve(w, line);
    const {beat, index, statement} = s.refs.get(ref);
    const without = setWhen(w, beat, w.beats[beat].when.filter((_, i) => i !== index));
    const rest = solve(without, line);
    const c = compile(w.calendar);
    const out = {ref, beat, statement, index, others: rest, fix: null, implied: rest.range(beat).start, said: null, off: null};
    const replaced = (next) => setWhen(w, beat, w.beats[beat].when.map((x, i) => (i === index ? next : x)));
    const good = (next) => !solve(replaced(next), line).pending.some((p) => p.kind === "time-conflict" && p.beats.includes(beat));
    if (statement.kind === "after" || statement.kind === "before") {
        const base = rest.range(statement.of).start;
        const gap = T.gapRange(c, w.fuzzy, statement.gap || {min: 0, unit: "day"});
        const sign = statement.kind === "after" ? 1 : -1;
        const between = statement.kind === "after" ? rest.net.between(statement.of, beat) : rest.net.between(beat, statement.of);
        if (base.state === "ok" && base.anchored && Number.isFinite(gap.hi)) out.said = sign > 0 ? {lo: base.lo + gap.lo, hi: base.hi + gap.hi} : {lo: base.lo - gap.hi, hi: base.hi - gap.lo};
        if (between.state === "ok") {
            out.between = between;
            out.off = between.lo > gap.hi ? between.lo - gap.hi : between.hi < gap.lo ? gap.lo - between.hi : 0;
            const unit = statement.gap && statement.gap.unit ? statement.gap.unit : "day";
            const size = {day: c.ticksPerDay, hour: c.ticksPerHour, minute: c.ticksPerMinute}[unit];
            if (size && between.hi >= 0) {
                const n = Math.floor(between.hi / size);
                const next = {...statement, gap: {min: n, max: n, unit}};
                if (n * size >= Math.max(0, between.lo) && good(next)) out.fix = next;
            }
        }
    } else if (statement.kind === "date") {
        const said = T.dateRange(c, statement, statement.approx ? w.fuzzy.approx : undefined);
        if (!("invalid" in said)) out.said = {lo: said.lo, hi: said.hi};
        const r = out.implied;
        if (r.state === "ok" && r.anchored && Number.isFinite(r.lo) && Number.isFinite(r.hi) && out.said) {
            out.off = r.lo > said.hi ? r.lo - said.hi : r.hi < said.lo ? said.lo - r.hi : 0;
            for (let day = Math.floor(r.lo / c.ticksPerDay); day <= Math.floor(r.hi / c.ticksPerDay) && !out.fix; day += 1) {
                const next = {...statement, ...dateParts(w, day)};
                if (!statement.period) delete next.period;
                if (good(next)) out.fix = next;
            }
        }
    }
    return out;
}
/** 某一天（日序号）写成日期说法的几级，带纪。 */
function dateParts(w, day) {
    const c = compile(w.calendar);
    const p = c.dayParts(day);
    let era;
    for (const e of w.calendar.eras || []) if (e.start <= p.year) era = e;
    return {...(era ? {era: era.id} : {}), year: era ? p.year - era.start + 1 : p.year, month: w.calendar.months[p.month].id, day: p.day};
}

root.M = {T, R, compile, fromSample, lineOf, sequence, inherited, wiped, untold, solve, stateOf, dayOneOk, setWhen, diff, moveBefore, createFork, witness, dateParts, keyOf, sortedJson};
})(typeof window !== "undefined" ? window : globalThis);
