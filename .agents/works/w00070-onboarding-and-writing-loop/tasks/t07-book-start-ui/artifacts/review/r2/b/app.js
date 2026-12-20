/* 一起开书：三屏共用一张图纸，山头、名字与镜头都由同一套补间带着走。 */
const $ = (id) => document.getElementById(id);
const sheet = $("sheet"), names = $("names");
const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
const icon = (n) => `<i data-i="${n}"></i>`;

function paintIcons(root = document) {
    for (const el of root.querySelectorAll("i[data-i]:empty")) {
        el.setAttribute("aria-hidden", "true");
        el.innerHTML = `<svg viewBox="0 0 24 24" width="18" height="18">${ICONS[el.dataset.i] || ""}</svg>`;
    }
}

/* ---------- 补间 ---------- */
const bez = (x1, y1, x2, y2) => (t) => {
    if (t <= 0) return 0; if (t >= 1) return 1;
    let lo = 0, hi = 1, u = t;
    for (let i = 0; i < 18; i++) { const x = 3 * u * (1 - u) ** 2 * x1 + 3 * u * u * (1 - u) * x2 + u ** 3; if (x < t) lo = u; else hi = u; u = (lo + hi) / 2; }
    return 3 * u * (1 - u) ** 2 * y1 + 3 * u * u * (1 - u) * y2 + u ** 3;
};
const LAYOUT = bez(.23, 1, .32, 1), RISE = bez(.3, .1, .2, 1), SWEEP = bez(.45, .05, .35, 1);
const tweens = new Map();
let raf = 0;
function tween(obj, to, ms = 900, ease = LAYOUT, delay = 0) {
    if (calm) { ms = 0; delay = 0; }
    const own = tweens.get(obj) || new Map(); tweens.set(obj, own);
    const t0 = performance.now() + delay;
    for (const key in to) own.set(key, {from: null, to: to[key], t0, ms, ease});
    wake();
}
function wake() { if (!raf) raf = requestAnimationFrame(frame); }
function frame(now) {
    raf = 0;
    for (const [obj, own] of tweens) {
        for (const [key, t] of own) {
            if (now < t.t0) continue;
            if (t.from === null) t.from = obj[key];
            const u = t.ms ? (now - t.t0) / t.ms : 1;
            obj[key] = t.from + (t.to - t.from) * t.ease(Math.min(1, u));
            if (u >= 1) own.delete(key);
        }
        if (!own.size) tweens.delete(obj);
    }
    render();
    if (tweens.size) wake();
}

/* ---------- 状态 ---------- */
const st = {
    stage: "idea", view: "map", busy: false, near: null, wrote: false, outline: false,
    set: "mid", drafts: [], at: -1, notes: [], out: new Set(), mine: {}, flags: {}, answers: {}, page: 0, pages: 1,
};
const land = new Land($("land"));
const cam = {x: 0, y: 0, z: 1, tx: 0, ty: 0};
const ink = {x: 0, y: 0, r: 0};
const roll = {v: 0};
const hills = {idea: hill(), genre: hill(), tone: hill(), avoid: hill()};
const nodes = new Map();
let W = 0, H = 0, K = 1, colors = {};
function hill() { return {x: 0, y: 0, h: 0, sx: 100, sy: 80}; }

function readColors() {
    const s = getComputedStyle(document.documentElement), v = (n) => s.getPropertyValue(n).trim();
    const rgb = (n) => v(n).split(/\s+/).map(Number);
    colors = {pencil: v("--pencil"), ink: v("--ink"), lo: [...rgb("--lo"), +v("--lo-a")], hi: [...rgb("--hi"), +v("--hi-a")]};
}

function measure() {
    const r = sheet.getBoundingClientRect();
    W = sheet.clientWidth; H = sheet.clientHeight;
    if (!W || !r.width) return;
    K = Math.min(W / 1320, H / 804);
    sheet.style.setProperty("--k", K.toFixed(4));
    land.resize(W, H);
}
const POOL = () => SETS[st.set].pool;
const px = (x) => x * W / 1320, py = (y) => y * H / 804;

/* ---------- 画 ---------- */
let rects = [];
function render() {
    if (sheet.hidden || !W) return;
    const bumps = [];
    for (const h of Object.values(hills)) if (Math.abs(h.h) > .02) bumps.push(h);
    const masks = rects.filter((m) => !m.on || m.on());
    const near = st.view === "near";
    for (const n of nodes.values()) {
        const {w, hh} = n;
        if (Math.abs(n.h) > .02) bumps.push({x: n.x + w * .5, y: n.y + hh * .54, h: n.h, sx: (w * .5 + 40 * K) * n.wide, sy: (hh * .5 + 33 * K) * n.wide});
        const sx = (n.x - cam.x) * cam.z + cam.tx, sy = (n.y - cam.y) * cam.z + cam.ty;
        n.el.style.transform = `translate(${sx.toFixed(2)}px,${sy.toFixed(2)}px)`;
        n.name.style.fontSize = n.fs.toFixed(2) + "px";
        n.el.style.setProperty("--nh", hh + "px");
        // 走近一条时，别的名字只当远处的地名：压到字或按钮的就不出来
        const hide = near && rects.some((m) => sx < m.x + m.w + 16 && sx + w > m.x - 16 && sy < m.y + m.h + 12 && sy + hh > m.y - 12);
        n.el.classList.toggle("hush", hide);
        if (n.o > .02 && !hide && sx < W && sx + w > 0) {
            masks.push({x: sx, y: sy, w, h: hh, p: 26 * K, a: .96 * n.o * (near ? .5 : 1)});
            if (n.sum > .02 && !near) masks.push({x: sx, y: sy + hh, w: n.sw, h: n.sh - hh, p: 34 * K, a: .95 * n.o * n.sum});
        }
    }
    land.draw({bumps, cam, roll: roll.v, k: K, masks, ink, colors, relief: 1, floor: H * .88});
}

/* 固定在图上的东西压着的地方，线要让开 */
function readRects() {
    rects = [];
    const base = sheet.getBoundingClientRect(), scale = base.width / W || 1;
    const add = (sel, a, p, on) => {
        for (const el of sheet.querySelectorAll(sel)) {
            const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;
            rects.push({x: (r.left - base.left) / scale, y: (r.top - base.top) / scale, w: r.width / scale, h: r.height / scale, a, p: p * K, on});
        }
    };
    add(".away", .8, 22);
    add(".scale", .92, 26);
    if (st.stage === "idea") { add(".ask, #f-idea", .9, 40); add(".blanks, #go", .8, 26); }
    if (st.stage === "draft") { add(".cartouche h2, .from", .92, 26); add(".redo, #commit, .busy", .7, 18); if (st.view === "near") add(".near", .95, 60); add("#doubt, #turn", .8, 18); }
    if (st.stage === "done") add(".done", .95, 60);
}

/* ---------- 名字 ---------- */
function esc(s) { return s.replace(/[&<>"]/g, (c) => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;"}[c])); }
const get = (id) => { const e = st.drafts[st.at]?.find((x) => x.id === id); return e && {...e, ...st.mine[id]}; };
const list = () => (st.drafts[st.at] || []).map((e) => get(e.id));

/* 一页纸上能排字的范围，从真实的题签、比例尺、收起按钮量出来 */
function field() {
    const base = sheet.getBoundingClientRect(), s = base.width / W || 1;
    const at = (el) => { const r = el.getBoundingClientRect(); return {x: (r.left - base.left) / s, y: (r.top - base.top) / s, r: (r.right - base.left) / s, b: (r.bottom - base.top) / s}; };
    const cart = at($("p-cart")), off = at(sheet.querySelector(".away")), foot = at(sheet.querySelector(".margin"));
    return {left: cart.x, right: W - 34 * K, top: 62 * K, topRight: off.b + 22 * K, underTitle: cart.b + 20 * K, titleRight: cart.r + 20 * K, bottom: foot.y - 30 * K};
}
/* 照现在的数据排一遍。去掉的也占着位置，好放回来；写进书里以后只排留下的 */
function arrange(now = false) {
    const ms = now ? 0 : 1250;
    if (st.stage === "done") {
        const d = $("p-done"), top = 60 * K, off = field();
        const f = {left: Math.max(d.offsetLeft + d.offsetWidth + 70 * K, W * .375), right: W - 40 * K, top, bottom: H - 96 * K, avoid: [{x: W - 130 * K, y: 0, w: 200 * K, h: off.topRight}]};
        const at = Layout.scatter(list().filter((e) => !st.out.has(e.id)), f, K, names);
        for (const [id, p] of at) seat(nodes.get(id), p, ms);
        st.pages = 1; return;
    }
    const p = (st.busy && st.drafts.length === 1 ? Layout.live : Layout.plan)(list(), field(), K, names);
    st.pages = p.pages; if (st.page >= p.pages) st.page = 0;
    for (const [id, q] of p.at) { const n = nodes.get(id); seat(n, {...q, x: q.x + q.page * W}, n.placed ? ms : 0); n.page = q.page; }
}
function seat(n, p, ms) {
    n.name.style.maxWidth = p.w + 2 + "px";
    if (p.sw) { n.sumEl.style.width = p.sw + "px"; n.sumEl.style.fontSize = p.sf + "px"; n.sw = p.sw; n.sh = p.h; }
    n.el.classList.toggle("hero", p.n === 0);
    n.hill = p.hill; n.placed = true;
    const to = {x: p.x, y: p.y, fs: p.fs, w: p.w, hh: p.nh};
    if (ms) tween(n, to, ms); else { tweens.get(n) && ["x", "y", "fs", "w", "hh"].forEach((k) => tweens.get(n).delete(k)); Object.assign(n, to); }
}
function addNode(id) {
    const e = get(id), el = document.createElement("div");
    el.className = `nm fresh ${e.kind === "人物" ? "p" : "w"}`;
    el.dataset.id = id;
    el.innerHTML = `<button type="button" class="nm-name"></button><p class="nm-sum"></p><button type="button" class="nm-drop"></button>`;
    names.append(el);
    const n = {id, el, name: el.children[0], sumEl: el.children[1], drop: el.children[2], x: 0, y: 0, h: 0, fs: 20, w: 10, hh: 10, sw: 0, sh: 0, hill: 4, page: 0, wide: .6, o: 0, sum: 1};
    nodes.set(id, n);
    n.name.onclick = n.sumEl.onclick = () => { if (st.out.has(id)) putBack(id); else goNear(id); };
    n.drop.onclick = () => (st.out.has(id) ? putBack(id) : drop(id));
    n.name.onfocus = () => { if (st.view === "map" && st.stage === "draft" && n.page !== st.page) turnTo(n.page); };
    fill(n);
    return n;
}
function rise(n, delay = 0) {
    tween(n, {h: n.hill, wide: 1}, 1500, RISE, delay);
    tween(n, {o: 1}, 420, LAYOUT, delay);
}
/* 地图比一张纸大的时候，往旁边挪一张 */
function turnTo(p) {
    st.page = p; tween(cam, {x: p * W, y: 0, z: 1, tx: 0, ty: 0}, 900); sync();
}
$("turn").onclick = () => turnTo((st.page + 1) % st.pages);
sheet.addEventListener("wheel", (e) => {
    if (st.stage !== "draft" || st.view !== "map" || st.pages < 2 || tweens.has(cam)) return;
    const d = Math.abs(e.deltaX) > Math.abs(e.deltaY) ? e.deltaX : e.deltaY, p = st.page + Math.sign(d);
    if (Math.abs(d) > 8 && p >= 0 && p < st.pages) turnTo(p);
}, {passive: true});
function fill(n) {
    const e = get(n.id), out = st.out.has(n.id), flag = st.mine[n.id] ? "你改过" : st.flags[n.id];
    n.name.innerHTML = esc(e.name) + (flag && !out ? `<span class="nm-flag">${flag}</span>` : "");
    n.name.setAttribute("aria-label", out ? `${e.name}，已去掉` : `${e.name}，看全文与改`);
    n.sumEl.textContent = e.sum;
    n.drop.textContent = out ? "放回来" : "去掉";
    n.el.classList.toggle("out", out);
}
function drop(id) {
    st.out.add(id); const n = nodes.get(id); fill(n);
    tween(n, {h: 0, sum: 0}, 900); if (st.view === "near") goMap(); sync();
}
function putBack(id) {
    st.out.delete(id); const n = nodes.get(id); fill(n);
    tween(n, {h: n.hill, sum: 1}, 900); sync();
}

/* ---------- 第一屏 ---------- */
const F = {idea: $("f-idea"), genre: $("f-genre"), tone: $("f-tone"), avoid: $("f-avoid")};
function shapeIdea(ms = 900) {
    const on = st.stage === "idea", v = (k) => F[k].value.trim().length;
    Object.assign(hills.idea, {sx: 190 * K, sy: 168 * K});
    Object.assign(hills.genre, {sx: 92 * K, sy: 70 * K});
    Object.assign(hills.tone, {sx: 104 * K, sy: 74 * K});
    Object.assign(hills.avoid, {sx: 84 * K, sy: 62 * K});
    const at = {idea: [1062, 372], genre: [826, 640], tone: [1150, 662], avoid: [986, 130]};
    const tall = {idea: Math.min(13, v("idea") * .62), genre: v("genre") ? 3.4 : 0, tone: v("tone") ? 4.4 : 0, avoid: v("avoid") ? 3 : 0};
    for (const k in at) { hills[k].x = px(at[k][0]); hills[k].y = py(at[k][1]); tween(hills[k], {h: on ? tall[k] : 0}, ms, RISE); }
    $("go").disabled = !v("idea");
}
function growIdea() {
    const t = F.idea, l = Layout.len(t.value.trim());
    // 想法长了字就收一档，两三行里说得完
    t.style.setProperty("--fs", l <= 24 ? 70 : l <= 40 ? 54 : l <= 70 ? 42 : 32); t.style.height = "0"; t.style.height = t.scrollHeight + "px";
    for (const k of ["genre", "tone", "avoid"]) F[k].parentElement.dataset.v = F[k].value || F[k].placeholder;
}
for (const k in F) F[k].addEventListener("input", () => { growIdea(); readRects(); shapeIdea(); });
F.idea.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); if (F.idea.value.trim()) write(); } });

/* ---------- 写草稿 ---------- */
const timers = new Set();
const later = (fn, ms) => { const t = setTimeout(() => { timers.delete(t); fn(); }, calm ? Math.min(ms, 60) : ms); timers.add(t); };
function halt() { timers.forEach(clearTimeout); timers.clear(); }

$("go").onclick = write;
function write() {
    halt();
    for (const n of nodes.values()) n.el.remove(); nodes.clear();
    Object.assign(st, {stage: "draft", view: "map", busy: true, drafts: [[]], at: 0, notes: [""], out: new Set(), mine: {}, flags: {}, answers: {}, page: 0, wrote: false, outline: false});
    Object.assign(cam, {x: 0, y: 0, z: 1, tx: 0, ty: 0}); ink.r = 0; $("routes").innerHTML = ""; fillTree();
    $("from").innerHTML = `<button type="button" title="回去改这句话">${esc(F.idea.value.trim())}</button>`;
    $("from").firstChild.onclick = backToIdea;
    sync(); shapeIdea(700); tween(roll, {v: 1}, 2600, RISE, 200);
    const all = POOL()[0];
    all.forEach((e, i) => later(() => { st.drafts[0].push(e); const n = addNode(e.id); arrange(); rise(n); sync(); if (i === all.length - 1) later(ready, 700); }, 900 + i * 430));
}
function ready() {
    halt(); st.busy = false; sync(); arrange(); sync();
    for (const n of nodes.values()) if (!st.out.has(n.id)) tween(n, {h: n.hill}, 1200, RISE);
    chipLand();
}
$("stop").onclick = () => {
    halt(); st.busy = false;
    if (!st.drafts[st.at].length) { st.stage = "idea"; shapeIdea(); tween(roll, {v: 0}, 700); }
    if (st.stage === "draft") ready(); else sync();
};
function backToIdea() {
    st.stage = "idea"; goMap(true);
    for (const n of nodes.values()) tween(n, {h: 0, o: 0}, 700);
    tween(roll, {v: 0}, 900); shapeIdea(); sync(); F.idea.focus();
}

/* 重来：地形先塌下去再起来，变了的、新添的用朱砂注一笔 */
$("redo").onsubmit = (ev) => {
    ev.preventDefault();
    const note = $("f-redo").value.trim(); if (!note) { $("f-redo").focus(); return; }
    st.busy = true; sync(); $("f-redo").value = "";
    for (const n of nodes.values()) if (!st.out.has(n.id)) tween(n, {h: n.hill * .3, sum: 0}, 900);
    for (const n of nodes.values()) if (!st.out.has(n.id)) n.sumEl.style.opacity = 0;
    later(() => {
        const next = POOL()[st.drafts.length % 2];
        st.drafts.push(next); st.notes.push(note); st.busy = false; show(st.drafts.length - 1); chipLand();
    }, 1900);
};
function show(i) {
    const before = st.drafts[st.at] || [];
    st.at = i; st.flags = {};
    if (i > 0) for (const e of st.drafts[i]) {
        const old = st.drafts[i - 1].find((o) => o.id === e.id);
        if (!old) st.flags[e.id] = "新添"; else if (old.sum !== e.sum) st.flags[e.id] = "改过";
    }
    const keep = new Set(st.drafts[i].map((e) => e.id));
    for (const e of before) if (!keep.has(e.id)) { nodes.get(e.id).el.remove(); nodes.delete(e.id); }
    const fresh = [];
    for (const e of st.drafts[i]) {
        const n = nodes.get(e.id); if (!n) { fresh.push(addNode(e.id)); continue; }
        fill(n); n.sumEl.style.opacity = "";
        if (!st.out.has(e.id)) tween(n, {sum: 1}, 1200, RISE);
    }
    sync(); arrange(); sync();
    for (const n of nodes.values()) if (!st.out.has(n.id)) tween(n, {h: n.hill}, 1200, RISE);
    fresh.forEach((n) => rise(n, 300));
}

/* ---------- 走近一条 ---------- */
let nearIds = [];
function goNear(id) {
    if (st.stage !== "draft" || st.busy) return;
    const n = nodes.get(id), e = get(id);
    nearIds = list().map((x) => x.id).filter((x) => !st.out.has(x));
    st.view = "near"; st.near = id;
    for (const m of nodes.values()) m.el.classList.toggle("me", m.id === id);
    $("near").hidden = true; void $("near").offsetWidth;
    $("near").className = "near " + (e.kind === "人物" ? "p" : "w");
    $("n-name").textContent = e.name; $("n-sum").textContent = e.sum; $("n-text").textContent = e.text;
    $("n-rel").textContent = e.rel.filter(([to]) => get(to) && !st.out.has(to)).map(([to, as]) => `${get(to).name}的${as}`).join("，");
    const at = nearIds.indexOf(id), prev = nearIds.at(at - 1), next = nearIds[(at + 1) % nearIds.length];
    $("n-prev").innerHTML = icon("chevron-left") + esc(get(prev).name); $("n-prev").onclick = () => goNear(prev);
    $("n-next").innerHTML = esc(get(next).name) + icon("chevron-right"); $("n-next").onclick = () => goNear(next);
    paintIcons($("near")); $("near").hidden = false;
    const room = $("near").clientWidth / K, big = e.kind === "人物" ? 108 : 76;
    $("n-name").style.fontSize = Math.max(40, Math.min(big, room / (Layout.len(e.name) * 1.12))) * K + "px";
    tween(cam, {x: n.x + n.w * .5, y: n.y + n.hh * .54, z: 1.75, tx: W * .22, ty: H * .46}, 1000);
    sync();
}
function goMap(quiet) {
    st.view = "map"; $("near").hidden = true;
    for (const m of nodes.values()) m.el.classList.remove("me");
    st.page = nodes.get(st.near)?.page || 0;
    tween(cam, {x: quiet ? 0 : st.page * W, y: 0, z: 1, tx: 0, ty: 0}, 900);
    if (st.dirty) { st.dirty = false; arrange(); }
    if (!quiet) { sync(); nodes.get(st.near)?.name.focus({preventScroll: true}); }
}
$("n-back").onclick = () => goMap();
$("n-drop").onclick = () => drop(st.near);
for (const [id, key] of [["n-name", "name"], ["n-sum", "sum"], ["n-text", "text"]]) $(id).addEventListener("blur", () => {
    const e = get(st.near), v = $(id).textContent.trim();
    if (!e || !v || v === e[key]) return;
    st.mine[st.near] = {...st.mine[st.near], [key]: v};
    const n = nodes.get(st.near); fill(n); st.dirty = true; wake();
});

/* ---------- 写进书里 ---------- */
$("commit").onclick = () => {
    const b = $("commit").getBoundingClientRect(), s = sheet.getBoundingClientRect();
    Object.assign(ink, {x: b.left - s.left + b.width / 2, y: b.top - s.top + b.height / 2, r: 1});
    st.stage = "done"; st.wrote = true;
    const all = list().filter((e) => !st.out.has(e.id)), men = all.filter((e) => e.kind === "人物").length;
    $("done-count").textContent = [men && `${men} 个人物`, all.length - men && `${all.length - men} 条设定`].filter(Boolean).join("，") + "，都在书里了";
    tween(ink, {r: Math.hypot(W, H) + 120}, 1500, SWEEP);
    for (const n of nodes.values()) { tween(n, {sum: 0}, 260); if (st.out.has(n.id)) tween(n, {o: 0}, 260); }
    sync();
    $("slip").hidden = true; tween(cam, {x: 0}, 1250);
    const move = () => { arrange(); for (const n of nodes.values()) if (!st.out.has(n.id)) tween(n, {h: n.hill}, 1250); };
    if (calm) move(); else later(move, 320);
    later(() => settled(drawRoutes), 400);
    fillTree();
};

/* 等山头都停稳了再画线：机器慢的时候按时间猜会画在半路上 */
function settled(fn) { if (tweens.size) later(() => settled(fn), 40); else fn(); }

/* 名字之间的关系线，和那条还没画完的路 */
function drawRoutes() {
    const svg = $("routes"); svg.innerHTML = ""; svg.setAttribute("viewBox", `0 0 ${W} ${H}`);
    if (st.stage !== "done") return;
    const live = list().filter((e) => !st.out.has(e.id)), boxes = live.map((e) => nodes.get(e.id)).map((n) => ({id: n.id, x: n.x, y: n.y, w: n.w, h: n.hh}));
    const hit = (x, y, w, h, skip = []) => boxes.some((b) => !skip.includes(b.id) && x < b.x + b.w && x + w > b.x && y < b.y + b.h && y + h > b.y);
    const mid = (b) => [b.x + b.w / 2, b.y + b.h / 2];
    const edge = (a, b) => { const [ax, ay] = mid(a), [bx, by] = mid(b), dx = bx - ax, dy = by - ay, t = Math.min((a.w / 2 + 10 * K) / Math.abs(dx || 1), (a.h / 2 + 4 * K) / Math.abs(dy || 1)); return [ax + dx * t, ay + dy * t]; };
    const done = new Set(), notes = []; let html = "", i = 0;
    for (const e of live) for (const [to, as] of e.rel) {
        const key = [e.id, to].sort().join(), a = boxes.find((b) => b.id === e.id), b = boxes.find((q) => q.id === to);
        if (!b || done.has(key)) continue; done.add(key);
        const [x1, y1] = edge(a, b), [x2, y2] = edge(b, a), tw = as.length * 16 * K + 6, th = 22 * K, dots = Array.from({length: 11}, (_, k) => .1 + k * .08);
        // 换几种弯法，挑一条不穿过别的名字、又放得下字的；都不行就不画，宁可少一条线
        for (const bend of [.1, -.1, .24, -.24, .42, -.42, .6, -.6]) {
            const mx = (x1 + x2) / 2 + (y2 - y1) * bend, my = (y1 + y2) / 2 - (x2 - x1) * bend;
            const on = (t) => [(1 - t) ** 2 * x1 + 2 * t * (1 - t) * mx + t * t * x2, (1 - t) ** 2 * y1 + 2 * t * (1 - t) * my + t * t * y2];
            if (Math.hypot(x2 - x1, y2 - y1) < 34 * K || dots.some((t) => { const [x, y] = on(t); return x < 0 || x > W - 8 || y < 8 || y > H - 80 * K || hit(x - 4, y - 4, 8, 8, [e.id, to]); })) continue;
            const t = [.5, .42, .58, .34, .66].find((q) => { const [x, y] = on(q); return !hit(x - tw / 2, y - th / 2, tw, th) && !notes.some((m) => Math.abs(m[0] - x) < tw && Math.abs(m[1] - y) < th); });
            if (t === undefined) continue;
            const [lx, ly] = on(t); notes.push([lx, ly]);
            html += `<path class="bond" pathLength="1" d="M${x1} ${y1}Q${mx} ${my} ${x2} ${y2}"/><text class="bond-t" style="animation-delay:${400 + i * 130}ms" x="${lx}" y="${ly + 5 * K}">${as}</text>`; i++;
            break;
        }
    }
    const s = sheet.getBoundingClientRect(), o = $("outline").getBoundingClientRect(), done2 = $("p-done").getBoundingClientRect();
    const start = {x: o.left - s.left + o.width / 2, y: o.bottom - s.top + 14 * K};
    const walls = [...boxes, ...notes.map(([x, y]) => ({x: x - 30 * K, y: y - 12 * K, w: 60 * K, h: 24 * K})), {x: 0, y: 0, w: done2.right - s.left, h: o.bottom - s.top - 12 * K}, (() => { const r = $("scale").getBoundingClientRect(); return {x: r.left - s.left, y: r.top - s.top, w: r.width, h: r.height + 40 * K}; })(), {x: W - 130 * K, y: 0, w: 130 * K, h: 64 * K}];
    const d = Layout.road(start, {w: W, h: H, top: 60 * K, bottom: H - 104 * K}, walls, (x, y) => land.heightAt(x, y), K);
    html = `<defs><linearGradient id="way-fade" gradientUnits="userSpaceOnUse" x1="0" y1="0" x2="${W}" y2="0"><stop offset=".62" stop-color="var(--red)"/><stop offset=".98" stop-color="var(--red)" stop-opacity="0"/></linearGradient><mask id="way-m" maskUnits="userSpaceOnUse" x="0" y="0" width="${W}" height="${H}"><path id="way-r" pathLength="1" d="${d}" fill="none" stroke="#fff" stroke-width="14" stroke-dasharray="1 1" stroke-dashoffset="1"/></mask></defs>`
        + `<path class="way" mask="url(#way-m)" d="${d}"/>` + html;
    svg.innerHTML = html;
    const opt = (ms, delay) => ({duration: calm ? 1 : ms, delay: calm ? 0 : delay, easing: "cubic-bezier(.45,.05,.35,1)", fill: "both"});
    svg.querySelectorAll(".bond").forEach((p, j) => { p.style.strokeDasharray = "1 1"; p.animate([{strokeDashoffset: 1}, {strokeDashoffset: 0}], opt(620, j * 130)); });
    $("way-r").animate([{strokeDashoffset: 1}, {strokeDashoffset: 0}], opt(2200, 500));
    if (st.outline) walk();
}
$("outline").onclick = () => { st.outline = !st.outline; sync(); if (st.outline) walk(); else $("walker")?.remove(); };
function walk() {
    const way = $("routes").querySelector(".way"); if (!way || $("walker")) return;
    const c = document.createElementNS("http://www.w3.org/2000/svg", "circle");
    c.id = "walker"; c.setAttribute("class", "way-dot"); c.setAttribute("r", 5 * K);
    $("routes").append(c);
    const len = way.getTotalLength(), t0 = performance.now();
    (function step(now) {
        if (!c.isConnected) return;
        const u = calm ? .5 : ((now - t0) / 9000) % 1, p = way.getPointAtLength(len * u);
        c.setAttribute("cx", p.x); c.setAttribute("cy", p.y); c.setAttribute("opacity", Math.min(1, u * 12, (1 - u) * 5));
        if (!calm && !sheet.hidden) requestAnimationFrame(step);
    })(t0);
}
$("visit").onclick = () => { away("sheet"); };

/* ---------- 跟着状态走的字 ---------- */
function sync() {
    sheet.dataset.stage = st.stage; sheet.dataset.view = st.view; sheet.toggleAttribute("data-busy", st.busy);
    const n = st.drafts[st.at]?.length || 0;
    $("busy").textContent = !st.busy ? "" : st.drafts.length > 1 || (st.notes.length === 1 && n === POOL()[0].length && false) ? "照你那句话重来" : n ? `正在写，已有 ${n} 条` : "正在写";
    $("drafts").innerHTML = st.drafts.length < 2 ? "" : st.drafts.map((_, i) => `<button type="button" aria-pressed="${i === st.at}" title="${esc(st.notes[i] || "")}">第 ${i + 1} 稿</button>`).join("");
    [...$("drafts").children].forEach((b, i) => { b.onclick = () => { if (i !== st.at && !st.busy) show(i); }; });
    $("scale").innerHTML = STAGES.map((s, i) => {
        const now = st.stage === "done" ? (st.outline ? 1 : -1) : 0;
        return `<li class="${i === 0 && st.wrote ? "ok" : i === now ? "now" : ""}"${i === now ? ' aria-current="step"' : ""}>${s}</li>`;
    }).join("");
    $("outline").textContent = st.outline ? "停下" : "接着写大纲";
    $("commit").disabled = !list().some((e) => !st.out.has(e.id));
    const chip = st.stage === "idea" ? "开书：先说一句想法" : st.busy ? "开书：正在写世界观与人物" : st.stage === "draft" ? "开书：世界观与人物等你看" : st.outline ? "开书：正在写大纲" : "开书：接着写大纲";
    $("chip-text").textContent = chip;
    const open = st.stage === "draft" ? SETS[st.set].open[(st.drafts.length ? st.at : 0) % 2] : [], left = open.filter((q) => !st.answers[q.q]).length;
    $("doubt").hidden = !open.length || st.busy; $("doubt").innerHTML = left ? `${left} 件事没想清` : "都想清了";
    if ($("doubt").hidden || st.view === "near") shutSlip();
    $("turn").hidden = st.stage !== "draft" || st.view === "near" || st.pages < 2 || (st.busy && st.drafts.length > 1);
    const away = [...nodes.values()].filter((n) => n.page !== st.page).length;
    $("turn").innerHTML = st.page ? icon("chevron-left") + "回到西边" : `东边还有 ${away} 条` + icon("chevron-right");
    $("turn").classList.toggle("back", st.page > 0); paintIcons($("turn"));
    for (const n of nodes.values()) n.el.inert = false;
    readRects(); wake();
}

/* 没想清的事：想定一件勾一件，空着也能写进书里 */
function shutSlip() { $("slip").hidden = true; $("doubt").setAttribute("aria-expanded", false); }
function fillSlip() {
    $("slip").innerHTML = SETS[st.set].open[st.at % 2].map((q) => `<fieldset><legend>${esc(q.q)}</legend>${q.c.map((c) => `<button type="button" aria-pressed="${st.answers[q.q] === c}">${esc(c)}</button>`).join("")}</fieldset>`).join("");
    $("slip").querySelectorAll("fieldset").forEach((f, i) => f.querySelectorAll("button").forEach((b) => { b.onclick = () => {
        const q = SETS[st.set].open[st.at % 2][i].q, c = b.textContent; if (st.answers[q] === c) delete st.answers[q]; else st.answers[q] = c;
        f.querySelectorAll("button").forEach((x) => x.setAttribute("aria-pressed", st.answers[q] === x.textContent)); sync();
    }; }));
}
$("doubt").onclick = () => {
    if (!$("slip").hidden) { shutSlip(); return; }
    fillSlip(); $("slip").hidden = false; $("doubt").setAttribute("aria-expanded", true);
    const b = $("doubt").getBoundingClientRect(), s = sheet.getBoundingClientRect();
    $("slip").style.left = Math.min(b.left - s.left - 12, W - $("slip").offsetWidth - 24) + "px";
};
sheet.addEventListener("pointerdown", (e) => { if (!$("slip").hidden && !e.target.closest("#slip, #doubt")) shutSlip(); });

/* ---------- 窗口的来去 ---------- */
let from = null;
function rectOf(el) { const r = el.getBoundingClientRect(); return r.width ? r : $("menu-file").getBoundingClientRect(); }
function fly(win, r, out) {
    const b = win.getBoundingClientRect();
    const tx = r.left + r.width / 2 - (b.left + b.width / 2), ty = r.top + r.height / 2 - (b.top + b.height / 2);
    const small = {transform: `translate(${tx}px,${ty}px) scale(${Math.max(.04, r.width / b.width)},${Math.max(.03, r.height / b.height)})`, opacity: 0};
    const full = {transform: "none", opacity: 1};
    return win.animate(out ? [full, {...small, opacity: .0}] : [small, {opacity: 1, offset: .45}, full], {duration: calm ? 1 : out ? 300 : 460, easing: out ? "cubic-bezier(.4,0,.8,.5)" : "cubic-bezier(.23,1,.32,1)"});
}
function open(id, src) {
    const win = $(id); if (!win.hidden) return;
    for (const o of ["sheet", "stats"]) if (o !== id && !$(o).hidden) $(o).hidden = true;
    const r = src ? rectOf(src) : null;
    win.hidden = false; $("veil").hidden = false; $("veil").className = "veil off"; void $("veil").offsetWidth; $("veil").className = "veil";
    if (id === "sheet") {
        $("chip").hidden = false; measure(); growIdea(); sync(); if (nodes.size) arrange(true);
        if (st.stage === "idea") shapeIdea(1600); if (st.stage === "done") settled(drawRoutes); sync();
    }
    if (r) fly(win, r, false);
    const aim = id !== "sheet" ? win.querySelector(".away") : st.stage === "idea" ? F.idea : st.stage === "draft" && !st.busy ? $("f-redo") : null;
    if (aim) { aim.focus({preventScroll: true}); if (aim === F.idea) aim.setSelectionRange(aim.value.length, aim.value.length); }
    else { sheet.tabIndex = -1; sheet.focus({preventScroll: true}); }
}
function away(id) {
    const win = $(id); if (win.hidden) return;
    const to = id === "sheet" ? $("chip") : $("open-stats");
    $("veil").className = "veil off";
    fly(win, to.getBoundingClientRect(), true).onfinish = () => { win.hidden = true; $("veil").hidden = true; to.focus({preventScroll: true}); if (id === "sheet") chipLand(); };
}
function chipLand() { if (!sheet.hidden) return; const c = $("chip"); c.classList.remove("land"); void c.offsetWidth; c.classList.add("land"); }
for (const b of document.querySelectorAll("[data-away]")) b.onclick = () => away(b.dataset.away);
$("chip").onclick = () => (sheet.hidden ? open("sheet", $("chip")) : away("sheet"));
$("open-stats").onclick = () => open("stats", $("open-stats"));
$("veil").onclick = () => { for (const id of ["sheet", "stats"]) if (!$(id).hidden) away(id); };

/* 文件菜单 */
const menu = $("file-menu"), mf = $("menu-file");
function toggleMenu(on) {
    menu.hidden = !on; mf.setAttribute("aria-expanded", on);
    if (on) { const r = mf.getBoundingClientRect(); menu.style.left = r.left + "px"; menu.style.top = r.bottom + 4 + "px"; }
}
mf.onclick = () => toggleMenu(menu.hidden);
menu.onclick = (e) => { const b = e.target.closest("button"); if (!b) return; toggleMenu(false); if (b.id === "menu-start") open("sheet", mf); };
menu.onkeydown = (e) => {
    const all = [...menu.querySelectorAll("button")], i = all.indexOf(document.activeElement);
    if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); all.at((i + (e.key === "ArrowDown" ? 1 : -1)) % all.length).focus(); }
};
mf.onkeydown = (e) => { if (e.key === "ArrowDown") { e.preventDefault(); toggleMenu(true); menu.querySelector("button").focus(); } };
addEventListener("pointerdown", (e) => { if (!menu.hidden && !menu.contains(e.target) && e.target !== mf) toggleMenu(false); });
addEventListener("keydown", (e) => {
    if (e.key !== "Escape" || e.isComposing) return;
    if (!menu.hidden) { toggleMenu(false); mf.focus(); return; }
    if (!$("stats").hidden) { away("stats"); return; }
    if (sheet.hidden) return;
    if (!$("slip").hidden) { shutSlip(); $("doubt").focus(); return; }
    if (st.view === "near") { document.activeElement.blur(); goMap(); } else away("sheet");
});

/* 书里的目录：写进去以后，人物与设定长在左边 */
function fillTree() {
    const all = st.wrote ? list().filter((e) => !st.out.has(e.id)) : [];
    $("tree-groups").innerHTML = ["人物", "组织", "地点", "物品与概念", "剧情线", "伏笔"].map((g) => {
        const kids = all.filter((e) => GROUP[e.kind] === g);
        return `<div class="tg ${kids.length ? "open" : ""}">${icon("chevron-right")}${g}</div>` + kids.map((e, i) => `<div class="ti" style="animation-delay:${i * 40}ms">${esc(e.name)}</div>`).join("");
    }).join("");
    paintIcons($("tree-groups"));
}

/* 明暗 */
function setMode(m) { document.documentElement.dataset.mode = m; readColors(); wake(); }
$("mode").onclick = () => setMode(document.documentElement.dataset.mode === "dark" ? "light" : "dark");

addEventListener("resize", () => {
    if (sheet.hidden) return;
    measure(); growIdea();
    sync(); if (nodes.size) arrange(true);
    if (st.stage === "draft" && st.view === "map") Object.assign(cam, {x: st.page * W});
    if (st.stage === "idea") shapeIdea(0);
    if (st.view === "near") goNear(st.near);
    if (st.stage === "done") settled(drawRoutes);
    sync();
});

/* 纸的纤维：一小块噪点铺满，不引外部图 */
function grain() {
    const c = document.createElement("canvas"); c.width = c.height = 220;
    const x = c.getContext("2d"), d = x.createImageData(220, 220);
    for (let i = 0; i < d.data.length; i += 4) { const v = Math.random(); d.data[i] = 120; d.data[i + 1] = 92; d.data[i + 2] = 54; d.data[i + 3] = v * v * 26; }
    x.putImageData(d, 0, 0);
    for (let i = 0; i < 70; i++) {
        x.strokeStyle = `rgba(110,82,46,${.03 + Math.random() * .05})`; x.lineWidth = .7; x.beginPath();
        const a = Math.random() * 220, b = Math.random() * 220, t = Math.random() * 6.3, l = 5 + Math.random() * 12;
        x.moveTo(a, b); x.quadraticCurveTo(a + Math.cos(t) * l, b + Math.sin(t) * l, a + Math.cos(t + .5) * l * 1.7, b + Math.sin(t + .5) * l * 1.7); x.stroke();
    }
    for (const g of document.querySelectorAll(".grain")) g.style.backgroundImage = `url(${c.toDataURL()})`;
}

/* ---------- 只给看稿用 ----------
 * 地址后面写 #屏-数据，例如 #2-many；屏是 1、2、3、stats，数据是 few、mid、many；再加 -clean 收起看稿条。 */
function useSet(k) { st.set = k; for (const f in F) F[f].value = SETS[k].idea[f]; growIdea(); }
function jump(screen) {
    halt(); Object.assign(st, {stage: "idea", view: "map", busy: false, wrote: false, outline: false, page: 0}); $("near").hidden = true;
    for (const n of nodes.values()) n.el.remove(); nodes.clear(); $("routes").innerHTML = ""; ink.r = 0; roll.v = 0; Object.assign(cam, {x: 0, y: 0, z: 1, tx: 0, ty: 0}); fillTree();
    if (sheet.hidden) open("sheet"); else { growIdea(); sync(); shapeIdea(1200); }
    if (screen === "1") return;
    write(); halt(); st.drafts = [POOL()[0].slice()]; for (const e of st.drafts[0]) addNode(e.id);
    ready(); for (const n of nodes.values()) rise(n);
    if (screen === "3") later(() => $("commit").click(), 300);
}
const lookAt = () => [...$("look").querySelectorAll("button")].forEach((b) => b.setAttribute("aria-pressed", b.dataset.set === st.set));
for (const k in SETS) {
    const b = document.createElement("button"); b.type = "button"; b.dataset.set = k; b.textContent = SETS[k].label;
    b.onclick = () => { const s = sheet.hidden || st.stage === "idea" ? "1" : st.stage === "draft" ? "2" : "3"; useSet(k); jump(s); lookAt(); };
    $("look").append(b);
}
paintIcons(); readColors(); grain(); fillTree();
const [screen, which, clean] = location.hash.slice(1).split("-");
if (SETS[which]) st.set = which;
useSet(st.set); lookAt(); if (clean || which === "clean") $("look").hidden = true;
if (screen === "stats") open("stats"); else if (["1", "2", "3"].includes(screen)) jump(screen);
