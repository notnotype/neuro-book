/* 右栏（未定、问题、人物、一拍、一条线、建分叉）、对账、世界线底轨、正文页。 */
(function (root) {
    const App = root.App, W = root.Words, T = root.NbTime, {esc, icon} = W, ui = App.ui, A = App.acts, clone = Engine.clone;
    const $ = (s) => document.querySelector(s);
    const DAY = () => Engine.compiled(App.world.calendar).ticksPerDay;
    App.TYPE = {rollback: "回溯", branch: "分支", dream: "梦境", if: "IF"};
    const END = {continue: "接着讲", return: "回到父线", stop: "到此为止"};
    const UNITS = [["minute", "分钟"], ["hour", "小时"], ["day", "天"], ["month", "个月"], ["year", "年"]];
    const chap = (w, id) => { const b = w.beats[id]; return b.chapter ? `${b.written ? "" : "计划"}第 ${b.chapter} 章` : b.written ? "没绑章" : "还没讲"; };
    const beatItems = (w, ids, on) => ids.map((id) => ({v: id, t: w.beats[id].text, s: chap(w, id), on: id === on}));
    /** 一拍的时间，一句话。 */
    App.timeText = (w, sol, id, mode = ui.mode) => {
        const st = App.status(sol, w, id), r = sol.ranges[id]?.start;
        if (st === "fixed" || st === "half") return W.rangeText(w, sol.cal, r.lo, r.hi, {mode});
        if (st === "conflict") return "不可确定";
        if (st === "relative") return relativeText(w, sol, id);
        if (st === "quote") return w.beats[id].when.find((s) => s.kind === "quote").quote;
        return st === "loose" ? "没排先后" : "没有时间";
    };
    function relativeText(w, sol, id) {
        const s = w.beats[id].when.find((x) => x.kind === "after" || x.kind === "before");
        return s ? W.statementText(w, s) : "不知道是哪天";
    }
    function neighbours(sol, w, id) {
        const i = sol.ids.indexOf(id), ok = (x) => App.status(sol, w, x) === "fixed";
        return [sol.ids.slice(0, i).findLast(ok), sol.ids.slice(i + 1).find(ok)];
    }

    // ---------- 未定 ----------
    function openGroups(w, sol) {
        const g = {conflict: [], relative: [], quote: [], none: [], half: [], loose: []};
        for (const id of sol.all) g[App.status(sol, w, id)]?.push(id);
        return g;
    }
    const openCount = (g) => Object.values(g).reduce((n, x) => n + x.length, 0);
    const item = (w, id, d, extra = "") => `<button class="item" data-act="beat" data-arg="${id}" data-from="b:${id}" data-hot="${id}" data-f="o-${id}"><span class="t">${esc(w.beats[id].text)}</span><span class="d">${d}</span>${extra}</button>`;
    function openPanel(w, sol) {
        const g = openGroups(w, sol), out = [];
        if (g.conflict.length) { const p = sol.problems.find((x) => x.kind === "conflict"); out.push(`<h3>${icon("triangle-alert")}时间打架 <small>${g.conflict.length} 拍</small>${p ? `<button class="link" data-act="ledger" data-arg="${esc(p.key)}" data-f="ledger">对账</button>` : ""}</h3>${g.conflict.map((id) => item(w, id, p?.events.includes(id) ? chap(w, id) : `${chap(w, id)}，跟着不可确定`)).join("")}`); }
        if (g.relative.length) {
            const comps = new Map();
            for (const id of g.relative) { const k = sol.ranges[id].start.relativeTo; comps.set(k, [...(comps.get(k) ?? []), id]); }
            out.push(`<h3>${icon("link-2")}只知道隔多久 <small>${g.relative.length} 拍</small></h3>${[...comps.values()].map((ids) => { ids.sort((a, b) => sol.ranges[a].start.lo - sol.ranges[b].start.lo); return `<div class="chain">${ids.map((id, i) => { const btw = i ? sol.net.between(ids[i - 1], id) : null; return `${i ? `<span class="wire"></span><span class="gapn">隔 ${spanText(btw)}</span>` : ""}<span class="dot"></span>${item(w, id, `${chap(w, id)}，哪天不知道`)}`; }).join("")}</div>`; }).join("")}`);
        }
        if (g.quote.length) out.push(`<h3>${icon("quote")}只有原话 <small>${g.quote.length} 拍</small></h3>${g.quote.map((id) => item(w, id, "", `<span class="kai">“${esc(w.beats[id].when.find((s) => s.kind === "quote").quote)}”</span>`)).join("")}`);
        if (g.none.length) out.push(`<h3>${icon("circle-question-mark")}没有时间 <small>${g.none.length} 拍</small></h3>${g.none.map((id) => { const [a, b] = neighbours(sol, w, id); return item(w, id, `${chap(w, id)}，在${a ? `「${esc(W.short(w, a, 8))}」之后` : ""}${a && b ? "、" : ""}${b ? `「${esc(W.short(w, b, 8))}」之前` : ""}`); }).join("")}`);
        if (g.half.length) out.push(`<h3>只知道一头 <small>${g.half.length} 拍</small></h3>${g.half.map((id) => item(w, id, App.timeText(w, sol, id))).join("")}`);
        if (g.loose.length) out.push(`<h3>${icon("list")}没排先后 <small>${g.loose.length} 拍</small></h3>${g.loose.map((id) => item(w, id, chap(w, id))).join("")}`);
        return out.join("") || `<p class="sub" style="padding-top:12px">每一拍都有时间</p>`;
    }
    function spanText(b) {
        if (!b || b.state !== "ok") return "不知道多久";
        const cal = Engine.compiled(App.world.calendar), one = (t) => (t % cal.ticksPerDay === 0 ? `${t / cal.ticksPerDay} 天` : cal.ticksPerHour && t >= cal.ticksPerHour ? `${Math.round(t / cal.ticksPerHour * 10) / 10} 小时` : `${t} 分钟`);
        return b.lo === b.hi ? one(b.lo) : `${one(b.lo)}到 ${one(b.hi)}`;
    }

    // ---------- 问题 ----------
    const problemText = (w, sol, p) => {
        if (p.kind === "conflict") { const extra = sol.ids.filter((id) => App.status(sol, w, id) === "conflict" && !p.events.includes(id)).length; return {t: `${p.refs.length} 句话绕成一圈，对不上`, d: `${p.events.map((id) => `「${W.short(w, id, 7)}」`).join("")}${extra ? `，另有 ${extra} 拍因此不可确定` : ""}`}; }
        if (p.kind === "mismatch") return {t: `「${W.short(w, p.event, 9)}」排在后面，时间却更早`, d: `${App.timeText(w, sol, p.event)}；「${W.short(w, p.partner, 9)}」是${App.timeText(w, sol, p.partner)}`};
        if (p.kind === "invalid") { const s = w.beats[p.event].when[Engine.parseRef(p.ref).index]; return {t: `「${W.short(w, p.event, 14)}」`, d: `${W.reasonText(w, p)}${s.quote ? `；原话“${s.quote}”` : `；写的是 ${W.statementText(w, s)}`}`}; }
        const l = Engine.lineOf(w, p.line) ?? {name: "", back: null};
        return {t: `「${l.name}」倒回得太久`, d: p.reason === "cut-after-back" ? `倒回 ${W.gapText(w, l.back)}，切口一定晚于倒回去的那一刻` : p.reason === "word-missing" ? "词表里没有倒回多久用的词" : "触发处的时间不可确定"};
    };
    App.problemText = problemText;
    const KIND = {conflict: "打架", mismatch: "先后与时间对不上", invalid: "历法里没有", fork: "倒回多久对不上"};
    function problemPanel(w, sol) {
        if (!sol.problems.length) return `<p class="sub" style="padding-top:12px">没有时间问题</p>`;
        return Object.keys(KIND).map((k) => {
            const ps = sol.problems.filter((p) => p.kind === k);
            if (!ps.length) return "";
            return `<h3>${KIND[k]} <small>${ps.length} 条</small></h3>${ps.map((p) => {
                const x = problemText(w, sol, p), key = esc(p.key);
                const ops = k === "conflict" ? `<button class="btn soft" data-act="ledger" data-arg="${key}" data-f="lg-${key}">对账</button>`
                    : k === "mismatch" ? `<button class="btn soft" data-act="reorder" data-arg="${p.event},${p.partner}" data-f="ro-${key}">按时间挪先后</button><button class="btn" data-act="editfirst" data-arg="${p.event}">改时间</button>`
                    : k === "invalid" ? `<button class="btn soft" data-act="edit" data-arg="${p.ref}">改这句</button><button class="btn" data-act="keepquote" data-arg="${p.ref}">只留原话</button>`
                    : `<button class="btn soft" data-act="editfork" data-arg="${p.line}">改倒回多久</button>`;
                return `<div class="item act" data-hot="${p.events.join(",")}"><button class="lk" data-act="showproblem" data-arg="${key}" data-f="p-${key}"><span class="t">${esc(x.t)}</span><span class="d">${esc(x.d)}</span></button><div class="links" style="margin-top:6px">${ops}</div></div>`;
            }).join("")}`;
        }).join("");
    }
    A.showproblem = (key) => { const p = App.sol(App.world, ui.line).problems.find((x) => x.key === key); if (!p) return; ui.hot = new Set(p.events); if (p.kind === "conflict") { ui.ledger = {key}; } App.render({focus: {beats: p.events}}); };
    App.nextProblem = () => { const ps = App.sol(App.world, ui.line).problems; if (!ps.length) return; ui.pi = ((ui.pi ?? -1) + 1) % ps.length; ui.tab = "problems"; ui.detail = null; A.showproblem(ps[ui.pi].key); };
    A.reorder = (arg) => {
        const [event] = arg.split(","), w = App.world, sol = App.sol(w, ui.line), at = sol.ranges[event].start.hi;
        const move = (list) => { if (!list.includes(event)) return list; const rest = list.filter((x) => x !== event), i = rest.findIndex((x) => App.status(sol, w, x) === "fixed" && sol.ranges[x].start.lo > at); return i < 0 ? [...rest, event] : [...rest.slice(0, i), event, ...rest.slice(i)]; };
        App.commit({...w, main: move(w.main), lines: w.lines.map((l) => ({...l, own: move(l.own)}))}, {toast: {text: `「${W.short(w, event)}」挪到前面了`}, focus: {beat: event}});
    };
    const editWhen = (ref, fn, text) => { const {id, index} = Engine.parseRef(ref), w = App.world, when = clone(w.beats[id].when), next = fn(when[index]); if (next) when[index] = next; else when.splice(index, 1); App.commit(App.setWhen(w, id, when), {toast: {text}, focus: {beat: id}}); };
    A.keepquote = (ref) => editWhen(ref, (s) => ({kind: "quote", quote: s.quote || W.statementText(App.world, s), basis: s.basis}), "只留了原话");
    A.dropstm = (ref) => editWhen(ref, () => null, "去掉了这句");

    // ---------- 人物 ----------
    function peoplePanel(w, sol) {
        return ui.people.map((who) => {
            const births = sol.births.get(who) ?? [], bids = sol.ids.filter((id) => w.beats[id].when.some((s) => s.kind === "birth" && s.who === who));
            const says = [...new Set(sol.ids)].flatMap((id) => w.beats[id].when.flatMap((s, i) => (s.kind === "age" && s.who === who ? [{id, s, i}] : [])));
            const bad = [...new Set(says.map((x) => x.id))].filter((id) => Engine.age(w, sol, id, who).disagree);
            const cur = ui.sel && sol.ranges[ui.sel] ? Engine.age(w, sol, ui.sel, who) : null;
            return `<h3>${esc(W.person(w, who))}${bids.length > 1 ? `<small class="warn">有 ${bids.length} 条出生</small>` : bad.length ? `<small class="warn">年龄说法不一致</small>` : ""}</h3>
                ${cur ? `<div class="sub">「${esc(W.short(w, ui.sel))}」时 ${esc(Engine.ageText(cur))}</div>` : ""}
                ${bids.length ? bids.map((id) => item(w, id, esc(App.timeText(w, sol, id, "date")))).join("") : `<div class="sub">没有出生这一拍 <button class="link" data-act="birth" data-arg="${who}" data-f="birth-${who}">补出生</button></div>`}
                ${says.length ? `<div class="sub" style="margin-top:4px">写过的年龄</div>${says.map(({id, s}) => item(w, id, `写着 ${s.years.min} 岁${s.quote ? "" : ""}`, s.quote ? `<span class="kai">“${esc(s.quote)}”</span>` : "")).join("")}` : ""}`;
        }).join("");
    }
    A.birth = (who) => {
        const w = App.world, items = [...w.main].map((id) => ({v: id, t: w.beats[id].text, s: chap(w, id)}));
        App.menu(document.activeElement, items, (id) => { ui.sel = id; ui.detail = "beat"; ui.drawer = true; ui.edit = {id, index: null, text: "", mode: "form", pick: 0, ref: id, form: {kind: "birth", who}}; App.render({focus: {beat: id}}); });
    };

    // ---------- 一拍 ----------
    function beatPanel(w, sol) {
        const id = ui.sel, b = w.beats[id], st = App.status(sol, w, id), r = sol.ranges[id], line = Engine.lineOf(w, ui.line);
        const erased = !r;
        const head = [chap(w, id), b.cast.map((p) => W.person(w, p)).join("、")].filter(Boolean).map((x) => `<span>${esc(x)}</span>`).join("");
        const shared = line && w.main.includes(id) && !erased ? `<p class="sub">${icon2("git-branch")}从主线来的，改了 ${w.lines.filter((l) => w.main.indexOf(l.cut) >= w.main.indexOf(id)).length + 1} 条线都会变</p>` : "";
        if (erased) return `<div class="btitle">${esc(b.text)}</div><div class="meta">${head}</div><p class="sub" style="margin-top:8px">在「${esc(line?.name ?? "")}」里被抹掉了，主线上还在</p><div class="links"><button class="link" data-act="line" data-arg="main">去主线看</button></div>`;
        let when = `<div class="when">${esc(App.timeText(w, sol, id, "date"))}</div>`;
        const s0 = r.start;
        if (st === "fixed") {
            const n = W.rangeText(w, sol.cal, s0.lo, s0.hi, {mode: "n"}), d = W.rangeText(w, sol.cal, s0.lo, s0.hi, {mode: "date"});
            const last = b.when.find((s) => s.kind === "lasts");
            when += `${n !== d ? `<div class="sub">${esc(n)}</div>` : ""}${last ? `<div class="sub">到 ${esc(W.rangeText(w, sol.cal, r.end.lo, r.end.hi, {mode: "date"}))}</div>` : ""}`;
            const ev = (k) => (s0[k].refs.length ? s0[k].refs.map((ref) => { const x = Engine.parseRef(ref); return `<button class="link" data-act="beat" data-arg="${x.id}" data-hot="${x.id}">${esc(x.id === id ? "这一拍自己" : W.short(w, x.id, 8))}</button>`; }).join("、") : "");
            if (b.when.length && s0.earliest.refs.some((x) => !x.startsWith(`${id}#`))) when += `<div class="sub ev">由 ${ev("earliest")} 定下${s0.earliest.total > s0.earliest.refs.length ? `，共 ${s0.earliest.total} 句` : ""}</div>`;
        } else if (st === "conflict") { const p = sol.problems.find((x) => x.kind === "conflict"); when += `<div class="sub">${p?.events.includes(id) ? "它的话绕进了一圈打架的时间" : "跟着一圈打架的时间"} <button class="link" data-act="ledger" data-arg="${esc(p?.key ?? "")}" data-f="ledger">对账</button></div>`; }
        else if (st === "none") { const [a, c] = neighbours(sol, w, id); when += `<div class="sub">在「${esc(a ? W.short(w, a) : "开头")}」与「${esc(c ? W.short(w, c) : "结尾")}」之间</div>`; }
        else if (st === "relative") when += `<div class="sub">哪天不知道</div>`;
        const ages = b.cast.filter((p) => !ui.people.includes(p)).concat(ui.people).filter((p, i, a) => a.indexOf(p) === i);
        const forks = w.lines.filter((l) => l.cut === id && ui.line === "main");
        const e = ui.edit;
        return `<div class="btitle">${esc(b.text)}</div><div class="meta">${head}</div>${shared}${when}
            ${b.when.map((s, i) => (e && e.index === i ? editBox(w, sol) : `<div class="stm">${s.quote ? `<div class="kai">“${esc(s.quote)}”</div>` : ""}<div class="r"><span class="grow">${s.kind === "quote" ? `<span class="sub">没读成时间</span>` : esc(W.statementText(w, s))}</span><span class="sub">${W.basisText(s)}</span></div>${problemOf(w, sol, id, i)}<div class="ops"><button class="link" data-act="edit" data-arg="${id}#${i}" data-f="ed-${i}">改</button><button class="link" data-act="dropstm" data-arg="${id}#${i}">去掉</button>${s.kind !== "quote" ? `<button class="link" data-act="keepquote" data-arg="${id}#${i}">只留原话</button>` : ""}</div></div>`)).join("")}
            ${e && e.index === null ? editBox(w, sol) : `<button class="btn soft" style="margin-top:8px" data-act="edit" data-arg="${id}#new" data-f="ednew">${icon("plus")}${b.when.length ? "再写一句" : "写时间"}</button>`}
            ${ages.length && !e ? `<h3>这时几岁</h3>${ages.map((p) => { const a = Engine.age(w, sol, id, p); return `<div class="agerow"><span>${esc(W.person(w, p))}</span><span>${esc(Engine.ageText(a))}${a.disagree ? ` <span class="warn">年龄说法不一致</span>` : a.reason === "birth-ambiguous" ? ` <button class="link" data-act="who" data-arg="${p}">有几条出生</button>` : ""}</span></div>`; }).join("")}` : ""}
            ${e ? "" : `<h3>去看</h3><div class="links"><button class="link" data-act="goto" data-arg="因果网">${icon("network")}因果网</button><button class="link" data-act="goto" data-arg="章节编排">${icon("columns-3")}章节编排</button><button class="link" data-act="telling" data-arg="${id}"${b.chapter && b.written ? "" : ` disabled title="还没讲进正文"`}>${icon("scroll-text")}正文</button></div>
            ${ui.line === "main" ? `<h3>世界线</h3>${forks.map((l) => `<button class="item" data-act="line" data-arg="${l.id}"><span class="t">${esc(l.name)}</span><span class="d">${App.TYPE[l.type]}，从这里分出</span></button>`).join("")}<div class="links"><button class="link" data-act="forkfrom" data-arg="${id}" data-f="forkfrom">${icon("git-fork")}从这里分叉…</button><button class="link" data-act="rewindfrom" data-arg="${id}" data-f="rewindfrom">${icon("rewind")}倒回到…</button></div>` : ""}`}`;
    }
    const icon2 = (n) => `<span style="display:inline-block;vertical-align:-3px;margin-right:4px">${icon(n)}</span>`;
    const problemOf = (w, sol, id, i) => { const p = sol.problems.find((x) => x.kind === "invalid" && x.ref === `${id}#${i}`); return p ? `<div class="sub bad">${esc(W.reasonText(w, p))}</div>` : ""; };
    A.who = (p) => { if (!ui.people.includes(p)) ui.people = [...ui.people, p]; ui.tab = "people"; ui.detail = null; App.render(); };
    A.goto = (t) => { App.toast({text: `${t}里也选中了「${W.short(App.world, ui.sel)}」`}); App.render(); };

    // ---------- 写时间 ----------
    A.edit = (ref) => {
        const {id} = Engine.parseRef(ref), index = ref.endsWith("#new") ? null : Engine.parseRef(ref).index, w = App.world, sol = App.sol(w, ui.line), s = index === null ? null : w.beats[id].when[index];
        const i = sol.ids.indexOf(id), refBeat = s?.of ?? sol.ids.slice(0, Math.max(0, i)).findLast((x) => App.status(sol, w, x) === "fixed") ?? sol.ids.find((x) => x !== id);
        const structural = s && ["lasts", "age", "birth"].includes(s.kind);
        ui.sel = id; ui.detail = "beat"; ui.drawer = true; ui.ledger = null; ui.fork = null;
        ui.edit = {id, index, text: s?.quote ?? "", mode: s && (structural || !s.quote || s.kind !== "quote") ? "form" : "say", pick: 0, ref: refBeat, form: s ? clone(s) : null, basis: s?.basis};
        App.render({focus: {beat: id}});
        document.querySelector(ui.edit.mode === "say" ? '[data-in="say"]' : '#panel .say-box input, #panel .say-box .pick')?.focus({preventScroll: true});
    };
    A.editfirst = (id) => { const i = App.world.beats[id].when.findIndex((s) => ["date", "after", "before"].includes(s.kind)); A.edit(`${id}#${i < 0 ? "new" : i}`); };
    A.canceledit = () => { ui.edit = null; App.render({anim: "move"}); };
    /** 打的这句话能读成哪几种；最后一种总是只存原话。 */
    function candidates(e) {
        const w = App.world, text = e.text.trim();
        if (!text) return [];
        const basis = e.basis ?? {kind: "author"}, sol = App.sol(w, ui.line);
        const out = T.readChineseTime(text, {calendar: w.calendar, dayOne: w.dayOne, fuzzy: w.fuzzy, ref: e.ref, basis}).map((c) => ({s: c.statement, note: c.rule === "day-number" ? "按故事第 N 天读" : c.assumed.length ? "没写年，取第 1 天的年" : ""}));
        const next = /^(第二天|次日|翌日|隔天)(.*)$/u.exec(text), r = sol.ranges[e.ref]?.start;
        if (next && r?.state === "ok" && r.anchored) {
            const p = W.parts(sol.cal, (W.dayIndex(sol.cal, r.hi) + 1) * sol.cal.ticksPerDay), period = (w.calendar.periods ?? []).find((x) => x.name === next[2]);
            if ((next[2] === "" || period) && W.dayIndex(sol.cal, r.lo) === W.dayIndex(sol.cal, r.hi)) out.push({s: {kind: "date", ...(p.era ? {era: p.era.id, year: p.eraYear} : {year: p.year}), month: p.month.id, day: p.day, ...(period ? {period: period.id} : {}), quote: text, basis}, note: `「${W.short(w, e.ref, 8)}」的次日`});
        }
        out.push({s: {kind: "quote", quote: text, basis}, note: out.length ? "" : "读不出时间", raw: true});
        return out;
    }
    const FORM = {date: "日期", after: "之后", before: "之前", same: "同时", lasts: "持续", age: "年龄", birth: "出生", quote: "只有原话"};
    const formKind = (f) => ((f.kind === "after" || f.kind === "before") && f.gap && f.gap.min === 0 && f.gap.max === 0 && !f.gap.word ? "same" : f.kind);
    function currentStatement() {
        const e = ui.edit;
        if (e.mode === "form") return e.form;
        const c = candidates(e);
        return c[Math.min(e.pick, c.length - 1)]?.s ?? null;
    }
    const complete = (s) => s && (s.kind !== "date" || Boolean(s.year)) && (!["after", "before"].includes(s.kind) || (s.of && s.gap)) && (s.kind !== "quote" || s.quote?.trim());
    App.editWorld = () => {
        const e = ui.edit, s = currentStatement();
        if (!complete(s)) return null;
        const key = JSON.stringify([e.id, e.index, s]);
        if (e._key !== key || e._base !== App.world) { const when = clone(App.world.beats[e.id].when); if (e.index === null) when.push(s); else when[e.index] = s; e._w = App.setWhen(App.world, e.id, when); e._key = key; e._base = App.world; }
        return e._w;
    };
    function changes(next) {
        const a = App.problems(App.world), b = App.problems(next), add = new Map(), gone = new Map();
        for (const id of Object.keys(b)) { const d = Engine.diff(a[id] ?? [], b[id]); const s1 = App.sol(next, id), s0 = a[id] ? App.sol(App.world, id) : null; d.added.forEach((p) => add.set(p.key, {p, x: problemText(next, s1, p)})); if (s0) d.removed.forEach((p) => gone.set(p.key, {p, x: problemText(App.world, s0, p)})); }
        return {add: [...add.values()], gone: [...gone.values()]};
    }
    function afterBox(next, id) {
        const sol = App.sol(next, ui.line), c = changes(next), st = App.status(sol, next, id), r = sol.ranges[id]?.start;
        const other = st === "fixed" ? W.rangeText(next, sol.cal, r.lo, r.hi, {mode: "n"}) : "", main = App.timeText(next, sol, id, "date");
        return `<div class="after" aria-live="polite"><span class="sub">写上以后</span><b>${esc(main)}</b>${other && other !== main ? `<span class="sub">${esc(other)}</span>` : ""}${c.add.map((a) => `<div class="new">新增：${esc(a.x.t)}</div>`).join("")}${c.gone.map((a) => `<div class="gone">消失：${esc(a.x.t)}</div>`).join("")}</div>`;
    }
    function editBox(w, sol) {
        const e = ui.edit, next = App.editWorld(), cs = e.mode === "say" ? candidates(e) : null, s = currentStatement();
        const needRef = e.mode === "say" && cs.some((c) => c.s.of || /的次日/.test(c.note));
        return `<div class="stm say-box">${App.seg("em", [{v: "say", t: "打一句"}, {v: "form", t: "逐项填"}], e.mode, "editmode", "写法")}
            ${e.mode === "say" ? `<input class="field" data-in="say" data-f="say" value="${esc(e.text)}" placeholder="三天后" aria-label="时间" autocomplete="off">
                ${needRef ? `<div class="kv"><span class="k">从哪一拍算</span><div class="row">${refPick(w, sol, "sayref", e.ref, (v) => { e.ref = v; App.render({anim: "move"}); })}</div></div>` : ""}
                ${cs.length ? `<div class="read" role="radiogroup" aria-label="读成">${cs.map((c, i) => `<button class="cand${i === Math.min(e.pick, cs.length - 1) ? " on" : ""}" role="radio" aria-checked="${i === Math.min(e.pick, cs.length - 1)}" data-act="cand" data-arg="${i}" data-f="cand-${i}"><i></i><span>${c.raw ? "只存原话" : esc(W.statementText(w, c.s))}${c.note ? `<span class="sub" style="display:block">${esc(c.note)}</span>` : ""}</span></button>`).join("")}</div>` : ""}` : form(w, sol, e)}
            ${next ? afterBox(next, e.id) : ""}
            <div style="display:flex;justify-content:flex-end;gap:6px"><button class="btn" data-act="canceledit">取消</button><button class="btn pri" data-act="saveedit" data-f="saveedit"${next ? "" : " disabled"}>${s?.kind === "quote" ? "存原话" : "写上"}</button></div></div>`;
    }
    const refPick = (w, sol, key, value, fn) => App.pick(key, value ? W.short(w, value, 13) : "选一拍", beatItems(w, sol.ids.filter((x) => x !== ui.edit?.id), value), fn);
    function form(w, sol, e) {
        const f = (e.form ??= clone(currentFromSay(e)) ?? {kind: "date"}), k = formKind(f), cal = w.calendar, up = () => App.render({anim: "move"}), set = (key, v) => { if (v === null || v === "" || v === undefined || v === false) delete f[key]; else f[key] = v; up(); };
        const rows = [`<label>哪一种</label><div class="row">${App.pick("fk", FORM[k], Object.entries(FORM).map(([v, t]) => ({v, t, on: v === k})), (v) => { const q = f.quote, basis = f.basis; const base = {...(q ? {quote: q} : {}), basis: basis ?? {kind: "author"}}; const who = f.who ?? w.beats[e.id].cast[0] ?? w.people[0].id;
            e.form = {date: () => ({kind: "date", ...(cal.eras?.length ? {era: w.dayOne?.era ?? cal.eras.at(-1).id} : {}), year: w.dayOne?.year ?? 1, ...base}), after: () => ({kind: "after", of: f.of ?? e.ref, gap: {min: 1, max: 1, unit: "day"}, ...base}), before: () => ({kind: "before", of: f.of ?? e.ref, gap: {min: 1, max: 1, unit: "day"}, ...base}), same: () => ({kind: "after", of: f.of ?? e.ref, gap: {min: 0, max: 0, unit: cal.unit}, ...base}), lasts: () => ({kind: "lasts", lasts: {min: 1, max: 1, unit: "day"}, ...base}), age: () => ({kind: "age", who, years: {min: 0, max: 0}, ...base}), birth: () => ({kind: "birth", who, ...base}), quote: () => ({kind: "quote", quote: q ?? "", ...base})}[v](); up(); })}</div>`];
        const gapRow = (g, key) => {
            const words = Object.keys(w.fuzzy.words);
            rows.push(`<label>${key === "gap" ? "隔多久" : "多久"}</label><div class="row">${g.word ? "" : `${App.step("gmin", g.min, (v) => { f[key] = {...g, min: v ?? 0, max: g.max === undefined ? undefined : Math.max(v ?? 0, g.max === g.min ? v ?? 0 : g.max)}; up(); }, {label: "最少"})}<span>到</span>${App.step("gmax", g.max, (v) => { f[key] = v === null ? {min: g.min, unit: g.unit} : {...g, max: Math.max(v, g.min)}; up(); }, {label: "最多"})}`}${App.pick("gunit", g.word ?? W.UNIT[g.unit], [...UNITS.map(([v, t]) => ({v: `u:${v}`, t, on: !g.word && g.unit === v})), "-", ...words.map((x) => ({v: `w:${x}`, t: x, s: W.numbers(w.fuzzy.words[x]), on: g.word === x}))], (v) => { f[key] = v.startsWith("w:") ? {word: v.slice(2)} : {min: g.min ?? 1, max: g.max ?? 1, unit: v.slice(2)}; up(); })}</div>`);
        };
        if (k === "date") {
            if (cal.eras?.length) rows.push(`<label>纪</label><div class="row">${App.pick("fera", cal.eras.find((x) => x.id === f.era)?.name ?? "没有这个纪", cal.eras.map((x) => ({v: x.id, t: x.name, on: x.id === f.era})), (v) => set("era", v))}</div>`);
            rows.push(`<label>年</label><div class="row">${App.step("fyear", f.year, (v) => set("year", v), {min: 1, label: "年"})}</div>`);
            const m = cal.months.find((x) => x.id === f.month);
            rows.push(`<label>月</label><div class="row">${App.pick("fmonth", m?.name ?? (f.month ? "没有这个月" : "不写"), [{v: "", t: "不写", on: !f.month}, ...cal.months.map((x) => ({v: x.id, t: x.name, s: `${x.days} 天`, on: x.id === f.month}))], (v) => { if (!v) { delete f.day; delete f.period; } set("month", v); })}${f.month ? App.step("fday", f.day, (v) => { if (v === null) delete f.period; set("day", v); }, {min: 1, max: 99, label: "日"}) + "<span>日</span>" : ""}</div>`);
            if (f.day && cal.periods?.length) rows.push(`<label>时段</label><div class="row">${App.pick("fperiod", cal.periods.find((x) => x.id === f.period)?.name ?? "不写", [{v: "", t: "不写", on: !f.period}, ...cal.periods.map((x) => ({v: x.id, t: x.name, s: `${x.from} 到 ${x.to} 时`, on: x.id === f.period}))], (v) => { delete f.hour; delete f.minute; set("period", v); })}</div>`);
        } else if (k === "after" || k === "before") { rows.push(`<label>哪一拍</label><div class="row">${refPick(w, sol, "fof", f.of, (v) => set("of", v))}</div>`); gapRow(f.gap ?? {min: 1, max: 1, unit: "day"}, "gap"); }
        else if (k === "same") rows.push(`<label>和哪一拍</label><div class="row">${refPick(w, sol, "fof", f.of, (v) => set("of", v))}</div>`);
        else if (k === "lasts") gapRow(f.lasts, "lasts");
        if (k === "age" || k === "birth") rows.push(`<label>谁</label><div class="row">${App.pick("fwho", W.person(w, f.who), w.people.map((p) => ({v: p.id, t: p.name, on: p.id === f.who})), (v) => set("who", v))}</div>`);
        if (k === "age") rows.push(`<label>几岁</label><div class="row">${App.step("amin", f.years.min, (v) => { f.years = {min: v ?? 0, max: f.years.max === f.years.min ? v ?? 0 : Math.max(v ?? 0, f.years.max)}; up(); }, {label: "最少"})}<span>到</span>${App.step("amax", f.years.max, (v) => { f.years = {...f.years, max: Math.max(v ?? 0, f.years.min)}; up(); }, {label: "最多"})}</div>`);
        rows.push(`<label>原话</label><input class="field sm" data-in="fquote" data-f="fquote" value="${esc(f.quote ?? "")}" autocomplete="off" aria-label="原话">`);
        App.inputs.fquote = (v) => { if (v) f.quote = v; else delete f.quote; App.render(); };
        const checks = [];
        if (k === "date") { checks.push(`<label class="chk"><input type="checkbox" data-chk="fapprox" data-f="fapprox"${f.approx ? " checked" : ""}>约</label>`); App.inputs.fapprox = (v) => set("approx", v); }
        if (k === "date") { checks.push(`<label class="chk"><input type="checkbox" data-chk="funsure" data-f="funsure"${f.uncertain ? " checked" : ""}>没把握</label>`); App.inputs.funsure = (v) => set("uncertain", v); }
        return `<div class="kv">${rows.join("")}${checks.length ? `<span></span><div class="row" style="gap:16px">${checks.join("")}</div>` : ""}</div>`;
    }
    const currentFromSay = (e) => { const c = candidates(e); return c[Math.min(e.pick, c.length - 1)]?.s ?? null; };
    let sayTimer = 0;
    App.inputs.say = (v) => { ui.edit.text = v; ui.edit.pick = 0; ui.edit.form = null; App.renderPanel(); clearTimeout(sayTimer); sayTimer = setTimeout(() => { if (ui.edit) App.renderPage({anim: "move", focus: {beat: ui.edit.id}}); }, 160); };
    A.cand = (i) => { ui.edit.pick = Number(i); App.render({anim: "move", focus: {beat: ui.edit.id}}); };
    A.editmode = (m) => { const e = ui.edit; if (m === "form" && !e.form) { const s = currentFromSay(e); e.form = s ? clone(s) : null; } if (m === "say" && e.form?.quote) e.text = e.form.quote; e.mode = m; App.render({anim: "move"}); };
    A.saveedit = () => { const e = ui.edit, next = e && App.editWorld(); if (next) App.commit(next, {toast: {text: currentStatement().kind === "quote" ? "原话存好了" : "写好了"}, focus: {beat: e.id}}); };

    // ---------- 对账 ----------
    /** 一圈里挑出写死了“隔多久”、数得最多的那句，拿其余几句算出来的天数和它比。 */
    function ledgerInfo(w, line, p) {
        const sol = App.sol(w, line), cal = sol.cal; let best = null;
        for (const ref of p.refs) {
            const {id, index} = Engine.parseRef(ref), s = w.beats[id].when[index];
            if (!["after", "before"].includes(s.kind) || !s.gap || s.gap.word) continue;
            const g = T.gapRange(cal, w.fuzzy, s.gap);
            if (!("invalid" in g) && g.lo >= cal.ticksPerDay * 2 && (!best || g.lo > best.g.lo)) best = {ref, id, index, s, g};
        }
        if (!best) return null;
        const room = Engine.roomFor(w, line, best.id, best.index);
        if (!room || !Number.isFinite(room.hi)) return null;
        const lo = room.lo / cal.ticksPerDay, hi = room.hi / cal.ticksPerDay, fit = Math.ceil(lo) <= Math.floor(hi) ? Math.ceil(lo) : Math.round((lo + hi) / 2);
        return {...best, lo, hi, fit, said: Math.round(best.g.lo / cal.ticksPerDay)};
    }
    const applyFix = (w, info, n) => { const when = clone(w.beats[info.id].when); when[info.index] = {...when[info.index], gap: {min: n, max: n, unit: "day"}}; return App.setWhen(w, info.id, when); };
    App.renderLedger = () => {
        const el = $("#ledger"), g = ui.ledger, w = App.world, sol = App.sol(w, ui.line), p = g && sol.problems.find((x) => x.key === g.key);
        if (!p || ui.edit || ui.fork) { if (!p) ui.ledger = null; App.mount(el, ""); return; }
        const info = ledgerInfo(w, ui.line, p), n = g.n ?? info?.said, touched = info && n !== info.said;
        let rulers = "", foot = "";
        if (info) {
            const fits = n >= info.lo && n <= info.hi, room = Math.floor(info.hi), total = Math.max(info.said, room, n) + 1, cw = 100 / total;
            const cells = (count, bad) => Array.from({length: Math.min(count, 200)}, (_, i) => `<i class="${i >= bad ? "x" : ""}" style="left:${i * cw}%;width:calc(${cw}% - 1px)"></i>`).join("");
            const from = info.s.kind === "after" ? info.s.of : info.id, to = info.s.kind === "after" ? info.id : info.s.of;
            const range = Math.ceil(info.lo) === Math.floor(info.hi) ? `${info.fit}` : `${Math.ceil(info.lo)} 到 ${Math.floor(info.hi)}`;
            rulers = `<div class="sub" style="margin-bottom:4px">从「${esc(W.short(w, from, 14))}」到「${esc(W.short(w, to, 14))}」</div>
                <div class="ruler"><span class="rt">这句话说</span><div class="cnt" role="img" aria-label="${n} 天${fits ? "" : `，比日期多出或少了 ${Math.abs(n - info.fit)} 天`}">${cells(n, fits ? n : room)}</div><span class="n num">${n} 天${fits ? "" : `<small>${n > info.fit ? "多" : "少"} ${Math.abs(n - info.fit)} 天</small>`}</span></div>
                <div class="ruler"><span class="rt">其余几句的日期数</span><div class="cnt" role="img" aria-label="${range} 天">${cells(room, room)}</div><span class="n num">${range} 天</span></div>`;
            if (touched) { const next = applyFix(w, info, n), c = changes(next); foot = `<span class="sub">${c.gone.length ? `<span class="ok">消失 ${c.gone.length} 条</span>` : ""}${c.add.length ? `<span class="warn">　新增 ${c.add.length} 条</span>` : ""}${!c.gone.length && !c.add.length ? "还是对不上" : ""}</span><button class="btn pri" data-act="fixledger" data-f="fixledger">改成 ${n} 天</button>`; }
        }
        const order = [...p.refs].sort((a, b) => (a === info?.ref ? -1 : b === info?.ref ? 1 : 0));
        const fresh = !el.firstChild;
        App.mount(el, `<div class="ledger" role="region" aria-label="对账"><div class="lh"><b>对账</b><span class="sub">${p.refs.length} 句话绕成一圈</span><span class="grow"></span>${foot}<button class="btn sq" data-act="closeledger" aria-label="关掉对账">${icon("x")}</button></div>${rulers}
            <div class="lrows">${order.map((ref) => { const {id, index} = Engine.parseRef(ref), s = w.beats[id].when[index], main = ref === info?.ref;
                return `<div class="lrow" data-hot="${id}"><div style="min-width:0"><div class="q">${s.quote ? `<span class="kai">“${esc(s.quote)}”</span>` : esc(W.statementText(w, s))}</div><div class="d" title="${esc(w.beats[id].text)}">${esc(W.short(w, id, 9))}：${esc(W.statementText(w, s))}</div></div><div class="ops">${main ? `${App.step("lg", n, (v) => { g.n = v ?? info.said; App.render(); }, {min: 1, max: 999, label: "天"})}<span>天</span>${n === info.said ? `<button class="btn soft" data-act="fitledger" data-f="fitledger">按日期改成 ${info.fit}</button>` : ""}` : `<button class="btn" data-act="edit" data-arg="${ref}">改</button>`}<button class="btn sq" data-act="stmmenu" data-arg="${ref}" aria-label="这句话的别的做法" aria-haspopup="menu">${icon("ellipsis")}</button></div></div>`; }).join("")}</div></div>`);
        if (fresh && !matchMedia("(prefers-reduced-motion: reduce)").matches) el.firstChild.animate([{transform: "translateY(24px)", opacity: 0}, {transform: "none", opacity: 1}], {duration: 280, easing: "cubic-bezier(0.23, 1, 0.32, 1)"});
    };
    A.ledger = (key) => { const p = App.sol(App.world, ui.line).problems.find((x) => x.key === key); if (!p) return; ui.ledger = {key}; ui.hot = new Set(p.events); ui.drawer = false; ui.edit = null; App.render(); };
    A.closeledger = () => { ui.ledger = null; ui.hot = new Set(); App.render(); };
    A.fitledger = () => { const w = App.world, p = App.sol(w, ui.line).problems.find((x) => x.key === ui.ledger.key); ui.ledger.n = ledgerInfo(w, ui.line, p).fit; App.render(); };
    A.fixledger = () => {
        const w = App.world, p = App.sol(w, ui.line).problems.find((x) => x.key === ui.ledger.key), info = ledgerInfo(w, ui.line, p), n = ui.ledger.n, q = info.s.quote;
        const was = App.sol(w, ui.line).ids.filter((id) => App.status(App.sol(w, ui.line), w, id) === "conflict");
        const next = applyFix(w, info, n);
        ui.ledger = null; ui.hot = new Set(was);
        const go = w.beats[info.id].chapter && q ? {act: "telling", arg: info.id, label: "去看原话"} : {};
        if (ui.detail === "beat") ui.sel = info.id;
        App.commit(next, {focus: {beats: was}, toast: {text: `改成 ${n} 天，${was.length} 拍有了时间`, ...go}});
    };
    A.stmmenu = (ref, el) => App.menu(el, [{v: "edit", t: "逐项改", icon: "pencil"}, {v: "keep", t: "只留原话", icon: "quote"}, {v: "drop", t: "去掉这句", icon: "trash-2"}], (v) => ({edit: () => A.edit(ref), keep: () => A.keepquote(ref), drop: () => A.dropstm(ref)})[v]());

    // ---------- 一条线 ----------
    function linePanel(w) {
        const l = Engine.lineOf(w, ui.line);
        if (!l) return "";
        const wiped = Engine.wiped(w, l), chs = w.chapters.filter((c) => c.line === l.id), beat = (id) => `<button class="link" data-act="beat" data-arg="${id}" data-hot="${id}">${esc(W.short(w, id, 14))}</button>`;
        const sol = App.sol(w, l.id), land = sol.landing;
        return `<div class="btitle">${esc(l.name)}</div><div class="meta"><span>${App.TYPE[l.type]}</span><span>${chs.length ? `讲在第 ${chs.map((c) => c.id).join("、")} 章` : "还没有章讲它"}</span><span>${END[l.end]}${l.endAt ? `，停在「${esc(W.short(w, l.endAt, 8))}」` : ""}</span></div>
            <div class="kv" style="margin-top:12px">${l.type === "rollback" ? `<span class="k">在哪触发</span><div>${beat(l.trigger)}</div><span class="k">倒回多久</span><div>${W.gapText(w, l.back)}</div>` : ""}<span class="k">${l.type === "rollback" ? "倒回到" : "分出自"}</span><div>${beat(l.cut)}${land ? `<div class="sub">${esc(W.rangeText(w, sol.cal, land.lo, land.hi, {mode: ui.mode}))}</div>` : ""}</div></div>
            ${wiped.length ? `<h3>被抹掉的那段 <small>${wiped.length} 拍，主线上还在</small></h3>${wiped.map((id) => `<button class="item" data-act="beat" data-arg="${id}" data-hot="${id}"><span class="t gone">${esc(w.beats[id].text)}</span><span class="d">${esc(App.timeText(w, App.sol(w, "main"), id))}</span></button>`).join("")}` : ""}
            ${l.carry.length ? `<h3>带过去的</h3>${l.carry.map((c) => `<div class="agerow"><span>${esc(W.person(w, c.entry))}</span><span>${esc(App.carryText({carry: [c]}))}</span></div>`).join("")}` : ""}
            <h3>这条线自己的 <small>${l.own.length + l.loose.length} 拍</small></h3>${[...l.own, ...l.loose].map((id) => item(w, id, esc(`${chap(w, id)}，${App.timeText(w, sol, id)}`))).join("")}
            <div class="links" style="margin-top:14px"><button class="btn soft" data-act="editfork" data-arg="${l.id}" data-f="editfork">${icon("pencil")}改分叉</button><button class="btn" data-act="line" data-arg="main">回主线</button></div>`;
    }

    // ---------- 建与改分叉 ----------
    const known = (sol, a, b) => { const x = sol.net.between(a, b); return x.state === "ok" ? x : null; };
    /** 倒回多久的缺省：触发处离切口有多远（取中间的整数小时，留两小时余地）。 */
    function backFor(w, cut, trigger) {
        const sol = App.sol(w, "main"), b = known(sol, cut, trigger), h = sol.cal.ticksPerHour, d = sol.cal.ticksPerDay;
        if (!b || !h) return {min: 1, max: 1, unit: "day"};
        const mid = (b.lo + b.hi) / 2;
        return mid < d * 2 ? {min: Math.max(0, Math.round(mid / h) - 2), max: Math.round(mid / h), unit: "hour"} : {min: Math.floor(mid / d), max: Math.floor(mid / d), unit: "day"};
    }
    function openFork(f) { ui.fork = f; ui.edit = null; ui.ledger = null; ui.hot = new Set(); ui.detail = "fork"; ui.drawer = true; if (f.type === "rollback" && App.levels(Engine.compiled(App.world.calendar)).includes("period")) ui.level = "period"; }
    A.rewindfrom = (id) => {
        const w = App.world, sol = App.sol(w, "main"), i = w.main.indexOf(id), r = sol.ranges[id]?.start;
        const same = r?.state === "ok" && r.anchored ? w.main.slice(0, i).find((x) => { const y = sol.ranges[x].start; return y.state === "ok" && y.anchored && W.dayIndex(sol.cal, y.lo) === W.dayIndex(sol.cal, r.lo); }) : null;
        const cut = same ?? w.main[Math.max(0, i - 1)];
        openFork({id: null, type: "rollback", name: "", cut, trigger: id, back: backFor(w, cut, id), who: w.beats[id].cast[0] ?? w.people[0].id, carry: null, copy: []});
        App.render({anim: "rewind", focus: {beat: cut, y: 110}});
    };
    A.forkfrom = (id) => { const w = App.world; openFork({id: null, type: "if", name: "", cut: id, trigger: w.main[w.main.indexOf(id) + 1] ?? id, back: {min: 1, max: 1, unit: "day"}, who: w.beats[id].cast[0] ?? w.people[0].id, carry: null, copy: []}); App.render({anim: "move", focus: {beat: id}}); };
    A.editfork = (id) => { const l = Engine.lineOf(App.world, id); if (ui.line !== id) App.goLine(id); openFork({...clone(l), copy: []}); App.render({anim: "move", focus: {beat: l.cut, y: 110}}); };
    const CARRY = (who) => [{entry: who, path: "know.知情"}, {entry: who, path: "panel.裂纹"}];
    const forkName = (f) => f.name.trim() || (f.type === "rollback" ? `再来一次的${W.dayText(App.world, Engine.compiled(App.world.calendar), W.dayIndex(Engine.compiled(App.world.calendar), App.sol(App.world, "main").ranges[f.cut]?.start.lo ?? 0), {brief: true})}` : `从「${W.short(App.world, f.cut, 8)}」分出去`);
    const forkOk = (w, f) => w.beats[f.cut] && (f.type !== "rollback" || (w.main.indexOf(f.trigger) > w.main.indexOf(f.cut)));
    /** 还没讲、也没排进细纲的拍才能复制；切口以前的与分叉记录本身不列。 */
    const untold = (w, f) => w.main.slice(w.main.indexOf(f.cut) + 1).filter((id) => w.beats[id].written === false && w.beats[id].chapter === null);
    App.forkWorld = () => {
        const f = ui.fork, w = App.world;
        if (!f || !forkOk(w, f)) return null;
        const key = JSON.stringify(f);
        if (f._k?.key === key && f._k.w === w) return f._k.next;
        const old = f.id ? Engine.lineOf(w, f.id) : null, carry = f.type === "rollback" ? f.carry ?? CARRY(f.who) : [];
        const line = {id: f.id ?? "~d", name: forkName(f), type: f.type, parent: "main", cut: f.cut, trigger: f.type === "rollback" ? f.trigger : null, back: f.type === "rollback" ? f.back : null, who: f.type === "rollback" ? f.who : null, carry, end: f.end ?? "continue", endAt: f.endAt ?? null, own: old?.own ?? [], loose: old?.loose ?? []};
        const next = {...w, lines: old ? w.lines.map((l) => (l.id === f.id ? line : l)) : [...w.lines, line]};
        Object.defineProperty(f, "_k", {value: {key, w, next}, enumerable: false, configurable: true, writable: true});
        return next;
    };
    function forkPanel() {
        const f = ui.fork, w = App.world, next = App.forkWorld(), up = (anim = "move") => App.render({anim}), id = f.id ?? "~d", l = next && Engine.lineOf(next, id), sol = next && App.sol(next, id), bad = sol?.problems.find((p) => p.kind === "fork"), i = w.main.indexOf(f.cut), wiped = l ? Engine.wiped(next, l) : [], drop = f.id ? w.main : null;
        App.inputs.fname = (v) => { f.name = v; App.renderPanel(); };
        const carryAll = CARRY(f.who), carry = f.carry ?? carryAll, copies = untold(w, f), g = f.back ?? {min: 1, max: 1, unit: "day"};
        const rows = [`<label>名字</label><input class="field sm" data-in="fname" data-f="fname" value="${esc(f.name)}" placeholder="${esc(forkName({...f, name: ""}))}" aria-label="名字" autocomplete="off">`];
        if (f.type === "rollback") rows.push(`<label>在哪触发</label><div class="row">${App.pick("ftrigger", W.short(w, f.trigger, 13), beatItems(w, w.main.slice(i + 1), f.trigger), (v) => { f.trigger = v; up(); })}</div>`);
        rows.push(`<label>${f.type === "rollback" ? "倒回到" : "分出自"}</label><div class="row">${App.pick("fcut", W.short(w, f.cut, 13), beatItems(w, f.type === "rollback" ? w.main.slice(0, w.main.indexOf(f.trigger)) : w.main, f.cut), (v) => { f.cut = v; if (!f.id) f.back = backFor(w, v, f.trigger); up(); })}</div>`);
        if (f.type === "rollback") {
            rows.push(`<label>倒回多久</label><div class="row">${App.step("bmin", g.min, (v) => { f.back = {...g, min: v ?? 0, max: Math.max(v ?? 0, g.max)}; up(); }, {label: "最少", bad: Boolean(bad)})}<span>到</span>${App.step("bmax", g.max, (v) => { f.back = {...g, max: v ?? g.min, min: Math.min(g.min, v ?? g.min)}; up(); }, {label: "最多", bad: Boolean(bad)})}${App.pick("bunit", W.UNIT[g.unit], UNITS.map(([v, t]) => ({v, t, on: v === g.unit})), (v) => { f.back = {...g, unit: v}; up(); })}${bad ? `<div class="sub bad">${esc(problemText(next, sol, bad).d)}</div>` : ""}</div>`);
            rows.push(`<label>谁记得</label><div class="row">${App.pick("fwho2", W.person(w, f.who), w.people.map((p) => ({v: p.id, t: p.name, on: p.id === f.who})), (v) => { f.who = v; f.carry = null; up(); })}</div>`);
        }
        if (f.id) { const old = Engine.lineOf(w, f.id); rows.push(`<label>结束</label><div class="row">${App.pick("fend", END[f.end], Object.entries(END).map(([v, t]) => ({v, t, on: v === f.end})), (v) => { f.end = v; f.endAt = v === "continue" ? null : f.endAt ?? old.own.at(-1); up(); })}${f.end !== "continue" ? App.pick("fendat", f.endAt ? W.short(w, f.endAt, 10) : "停在哪一拍", beatItems(w, old.own, f.endAt), (v) => { f.endAt = v; up(); }) : ""}</div>`); }
        carryAll.forEach((c, n) => { App.inputs[`carry${n}`] = (v) => { f.carry = carryAll.filter((x) => (x.path === c.path ? v : carry.some((y) => y.path === x.path))); up(); }; });
        copies.forEach((c) => { App.inputs[`copy-${c}`] = (v) => { f.copy = v ? [...f.copy, c] : f.copy.filter((x) => x !== c); App.render(); }; });
        const land = sol?.landing;
        return `${App.seg("ftype", Object.entries(App.TYPE).map(([v, t]) => ({v, t})), f.type, "forktype", "种类")}<div class="kv" style="margin-top:14px">${rows.join("")}</div>
            ${land && !bad ? `<div class="after" style="margin-top:12px"><span class="sub">倒回去的那一刻</span><b>${esc(W.rangeText(w, sol.cal, land.lo, land.hi, {mode: ui.mode}))}</b></div>` : ""}
            ${f.type === "rollback" ? `<h3>会被抹掉 <small>${wiped.length} 拍，主线上还在</small></h3>${wiped.map((x) => `<div class="item" data-hot="${x}" style="padding:3px 8px"><span class="t gone">${esc(w.beats[x].text)}</span></div>`).join("")}<h3>${esc(W.person(w, f.who))}带过去</h3>${carryAll.map((c, n) => `<label class="chk"><input type="checkbox" data-chk="carry${n}" data-f="carry${n}"${carry.some((x) => x.path === c.path) ? " checked" : ""}>${esc(App.carryText({carry: [c]}))}</label>`).join("")}` : ""}
            ${!f.id ? `<h3>还没讲的，要不要带一份过去</h3>${copies.map((c) => `<label class="chk"><input type="checkbox" data-chk="copy-${c}" data-f="copy-${c}"${f.copy.includes(c) ? " checked" : ""}><span>${esc(w.beats[c].text)}</span></label>`).join("") || `<p class="sub">切口之后没有还没讲的拍</p>`}` : ""}`;
    }
    A.forktype = (t) => { const f = ui.fork, w = App.world; f.type = t; if (t === "rollback" && (!f.trigger || w.main.indexOf(f.trigger) <= w.main.indexOf(f.cut))) f.trigger = w.main[w.main.indexOf(f.cut) + 1] ?? f.cut; if (t === "rollback" && !f.id) f.back = backFor(w, f.cut, f.trigger); App.render({anim: "move"}); };
    A.savefork = () => {
        const f = ui.fork, next = App.forkWorld(), w = App.world;
        if (!next) return;
        if (f.id) { App.commit(next, {toast: {text: `「${forkName(f)}」改好了`}, focus: {beat: f.cut}}); ui.detail = "line"; App.render(); return; }
        let n = w.lines.length + 1; while (w.lines.some((l) => l.id === `l${n}`)) n += 1;
        const id = `l${n}`, map = {}, beats = {...w.beats}, order = w.main.filter((x) => f.copy.includes(x));
        order.forEach((x) => { map[x] = `${x}.${id}`; });
        // 复制的拍是设想，还没排先后；它们互相引用的时间改指到新线上的那一份。
        order.forEach((x) => { beats[map[x]] = {...clone(w.beats[x]), id: map[x], line: id, certainty: "idea", when: clone(w.beats[x].when).map((s) => (map[s.of] ? {...s, of: map[s.of]} : s))}; });
        const lines = next.lines.map((l) => (l.id === "~d" ? {...l, id, loose: Object.values(map)} : l)), name = forkName(f);
        ui.detail = "line"; ui.sel = null; ui.rail = !(ui.narrow || ui.compact);
        App.commit({...next, beats, lines}, {line: id, anim: f.type === "rollback" ? "rewind" : "move", focus: {beat: f.cut, y: 110}, toast: {text: `到「${name}」了`, sub: "", act: ""}});
    };

    // ---------- 右栏 ----------
    App.renderPanel = () => {
        const el = $("#panel"), {w, line} = App.shown(), base = App.world, sol = App.sol(base, ui.line), small = ui.narrow || ui.compact;
        el.hidden = small && !ui.drawer;
        if (el.hidden) { App.mount(el, ""); return; }
        const close = `<button class="btn sq sheetclose" data-act="closedrawer" aria-label="收起">${icon("x")}</button>`;
        let head, body, foot = "";
        if (ui.fork) {
            head = `<button class="btn sq" data-act="back" aria-label="不建了">${icon("arrow-left")}</button><b class="grow">${ui.fork.id ? "改分叉" : "建分叉"}</b>${close}`; body = forkPanel();
            const s = App.forkWorld() && App.sol(w, line), bad = s?.problems.some((p) => p.kind === "fork");
            foot = `<div class="pf"><span class="say">${ui.fork.copy.length ? `带 ${ui.fork.copy.length} 拍过去` : ""}</span><button class="btn" data-act="back">取消</button><button class="btn pri" data-act="savefork" data-f="savefork"${App.forkWorld() ? "" : " disabled"}>${ui.fork.id ? "改好" : bad ? "照样分叉" : ui.fork.type === "rollback" ? "倒回去" : "分叉"}</button></div>`;
        } else if (ui.detail === "beat" && ui.sel && base.beats[ui.sel]) { head = `<button class="btn sq" data-act="back" data-f="back" aria-label="回到清单">${icon("arrow-left")}</button><span class="grow"></span>${close}`; body = beatPanel(base, sol); }
        else if (ui.detail === "line" && ui.line !== "main") { head = `<button class="btn sq" data-act="tab" data-arg="open" data-f="back" aria-label="回到清单">${icon("arrow-left")}</button><span class="grow"></span>${close}`; body = linePanel(base); }
        else {
            const g = openCount(openGroups(base, sol)), tabs = [{v: "open", t: `未定 ${g}`}, {v: "problems", t: `问题 ${sol.problems.length}`}, ...(ui.people.length ? [{v: "people", t: "人物"}] : [])];
            if (!tabs.some((t) => t.v === ui.tab)) ui.tab = "open";
            head = `${App.seg("tab", tabs, ui.tab, "tab", "右栏")}<span class="grow"></span>${close}`;
            body = {open: openPanel, problems: problemPanel, people: peoplePanel}[ui.tab](base, sol);
        }
        App.mount(el, `<div class="ph">${head}</div><div class="pb scroll" data-s="${ui.fork ? "fork" : ui.detail === "beat" ? ui.sel : ui.detail ?? ui.tab}">${body}</div>${foot}`);
    };

    // ---------- 世界线底轨 ----------
    App.renderRail = () => {
        const el = $("#rail"), w = App.world, small = ui.narrow || ui.compact;
        if (!w.lines.length) { App.mount(el, ""); return; }
        const ch = w.chapters.find((c) => c.id === ui.openChapter), other = ch.line !== ui.line, cname = Engine.lineOf(w, ch.line)?.name ?? "主线", mine = ui.line !== "main" && !w.chapters.some((c) => c.line === ui.line);
        const head = `<div class="railh"><button class="link" data-act="rail" data-f="rail" aria-expanded="${ui.rail}"><b>世界线</b>${icon(ui.rail ? "chevron-down" : "chevron-right")}</button><span class="num">${w.lines.length + 1} 条</span><span class="grow"></span>${other ? `<span class="note">打开着的第 ${ch.id} 章讲的是「${esc(cname)}」</span>${small ? "" : `<button class="link" data-act="line" data-arg="${ch.line}" data-f="goch">换到那条线</button><button class="link" data-act="setchapter" data-f="setch">改成讲这条线</button>`}` : mine ? `<span class="note">还没有章讲它</span>` : ""}</div>`;
        if (!ui.rail) { App.mount(el, `<div class="rail">${head}</div>`); return; }
        const width = $("#sheet").clientWidth, labelW = small ? 150 : 250, x0 = 28, n = w.main.length, step = Math.min(24, (width - x0 - labelW - 24) / Math.max(1, n - 1)), X = (id) => x0 + w.main.indexOf(id) * step, y0 = 20, rowH = 36;
        const cur = Engine.lineOf(w, ui.line), wiped = new Set(cur ? Engine.wiped(w, cur) : []), cutX = cur ? X(cur.cut) : Infinity, out = [], paths = [];
        const end = X(w.main.at(-1));
        // 看子线时，走过的只有主线到切口为止的那截。
        if (cur) { paths.push(`<path class="on" d="M${x0} ${y0}H${cutX}"/>`); const t = cur.trigger ? X(cur.trigger) : cutX; if (cur.trigger) paths.push(`<path class="erased" d="M${cutX} ${y0}H${t}"/>`); paths.push(`<path d="M${t} ${y0}H${end}"/>`); } else paths.push(`<path class="on" d="M${x0} ${y0}H${end}"/>`);
        const dot = (id, x, y, on, cls = "") => (step >= 11 || id === ui.sel ? `<button class="rd${on ? " on" : ""}${id === ui.sel ? " sel" : ""}${w.beats[id].written ? "" : " un"}${cls}" style="left:${x}px;top:${y}px${step < 24 ? `;width:${Math.max(11, step)}px;margin-left:${-Math.max(11, step) / 2}px` : ""}" data-act="beat" data-arg="${id}" data-hot="${id}" title="${esc(w.beats[id].text)}" aria-label="${esc(w.beats[id].text)}" tabindex="-1"></button>` : "");
        w.main.forEach((id) => out.push(dot(id, X(id), y0, !cur || w.main.indexOf(id) <= w.main.indexOf(cur.cut), wiped.has(id) ? " er" : "")));
        const name = (id, x, y, t, sub) => `<button class="rn${ui.line === id ? " on" : ""}" style="left:${x}px;top:${y}px;max-width:${Math.max(110, width - x - 12)}px" data-act="line" data-arg="${id}" data-f="ln-${id}" aria-pressed="${ui.line === id}"><b>${esc(t)}</b><span>${esc(sub)}</span></button>`;
        out.push(name("main", end + 16, y0, "主线", ""));
        const lines = [...w.lines].sort((a, b) => w.main.indexOf(b.cut) - w.main.indexOf(a.cut));
        lines.forEach((l, k) => {
            const y = y0 + (k + 1) * rowH, cx = X(l.cut), on = ui.line === l.id, s = Math.max(step, 14), xs = l.own.map((_, i) => cx + 20 + i * s), last = xs.at(-1) ?? cx + 20;
            paths.push(`<path class="${on ? "on" : ""}" d="M${cx} ${y0}V${y - 9}Q${cx} ${y} ${cx + 9} ${y}H${last}"/>`);
            let lx = last;
            if (l.type === "rollback") { const tx = X(l.trigger), mid = y0 + 17; paths.push(`<path class="loop" d="M${tx} ${y0 + 5}V${mid - 6}Q${tx} ${mid} ${tx - 6} ${mid}H${cx + 7}"/><path class="loop" d="M${cx + 11} ${mid - 4}L${cx + 6} ${mid}L${cx + 11} ${mid + 4}"/>`); lx = Math.max(last, cx + 20); }
            l.own.forEach((id, i) => out.push(dot(id, xs[i], y, on, id === l.endAt && l.end === "stop" ? " stop" : "")));
            const chs = w.chapters.filter((c) => c.line === l.id).map((c) => c.id), sub = [App.TYPE[l.type] + (l.back ? ` ${W.gapText(w, l.back, {plain: true})}` : ""), chs.length ? `第 ${chs.join("、")} 章` : "还没有章讲它", l.end !== "continue" ? END[l.end] : ""].filter(Boolean).join(" · ");
            out.push(name(l.id, Math.min(lx + 14, width - labelW), y, l.name, small ? App.TYPE[l.type] : sub));
        });
        App.mount(el, `<div class="rail">${head}<div class="railb scroll" style="height:${Math.min(y0 + lines.length * rowH + 20, 150)}px;overflow-x:hidden"><svg class="g" width="${width}" height="${y0 + lines.length * rowH + 20}">${paths.join("")}</svg>${out.join("")}</div></div>`);
    };
    A.setchapter = () => { const w = App.world, id = ui.line; App.commit({...w, chapters: w.chapters.map((c) => (c.id === ui.openChapter ? {...c, line: id} : c))}, {toast: {text: `第 ${ui.openChapter} 章改成讲「${Engine.lineOf(w, id)?.name ?? "主线"}」`}}); };

    // ---------- 正文 ----------
    A.telling = (id) => { const w = App.world; ui.openChapter = w.beats[id].chapter; ui.mark = id; ui.view = "chapter"; ui.toast = null; App.render(); document.querySelector(".ms mark")?.scrollIntoView({block: "center"}); };
    App.renderChapter = () => {
        const w = App.world, c = w.chapters.find((x) => x.id === ui.openChapter), ids = Object.values(w.beats).filter((b) => b.chapter === c.id);
        App.mount($("#other"), `<div class="scroll" style="height:100%"><article class="ms"><h1>第 ${c.id} 章　${esc(c.title)}</h1>${ids.map((b) => { const q = b.when.map((s) => s.quote).filter(Boolean); return `<p>${esc(b.text)}${q.map((x) => `<br><span class="kai">……${ui.mark === b.id ? `<mark>${esc(x)}</mark>` : esc(x)}……</span>`).join("")}</p>`; }).join("")}</article></div>`);
    };
})(window);
