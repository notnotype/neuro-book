/* 设置窗口草稿。状态全在内存里，刷新就回到初值 */
const {SCHEMES, GLYPHS, PAGES, ITEMS, CHAPTER} = window;
const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
const el = (html) => { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({"&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;"})[c]);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const root = document.documentElement;
const calm = matchMedia("(prefers-reduced-motion: reduce)");
const sysDark = matchMedia("(prefers-color-scheme: dark)");
const FONTS = {song: "var(--song)", kai: "var(--kai)", hei: "var(--ui)"};

/* ── 状态：所有作品一份，《星瑕》只记它自己另设的 ── */
const S = {page: "look", scope: "all", all: {}, book: {}};
for (const [id, it] of Object.entries(ITEMS)) if ("def" in it) S.all[id] = it.val ?? it.def;
const live = new Set(); // 当前这一页上跟着值走的更新函数
const base = (id) => (S.scope === "book" ? S.all[id] : ITEMS[id].def);
const get = (id) => (S.scope === "book" && id in S.book ? S.book[id] : S.all[id]);
const here = (id) => (id in S.book ? S.book[id] : S.all[id]); // 工作台开着《星瑕》，用它实际生效的值
const changed = (id) => "def" in ITEMS[id] && get(id) !== base(id);
const label = (id, v) => { const it = ITEMS[id]; if (it.o) return it.o.find(([k]) => k === v)?.[1] ?? v; if (it.f) return it.f(v); return v === true ? "打开" : v === false ? "关掉" : v || "空着"; };
function set(id, v) {
    if (S.scope === "book") { if (v === S.all[id]) delete S.book[id]; else S.book[id] = v; } else S.all[id] = v;
    const run = () => { paint(); live.forEach((f) => f(id)); };
    if ((id === "scheme" || id === "mode") && document.startViewTransition && !calm.matches) document.startViewTransition(run); else run();
}
function bind(f) { live.add(f); f(null); }

/* ── 配色与工作台 ── */
const isDark = () => here("mode") === "dark" || (here("mode") === "auto" && sysDark.matches);
function paint() {
    const dark = isDark(), p = SCHEMES[here("scheme")][dark ? "dark" : "light"], mix = (a, n, b) => `color-mix(in srgb, ${a} ${n}%, ${b})`;
    root.classList.toggle("dark", dark);
    const paperDeep = here("scheme") === "xiang" && !dark; // 缃黄的纸比岛深，卡片取岛的颜色才浮得起来
    const v = {
        ...p,
        win: paperDeep ? mix(p.side, 45, p.panel) : mix(p.panel, dark ? 48 : 52, p.side),
        card: paperDeep ? mix(p.side, 92, "#fff") : dark ? mix(p.panel, 96, "#fff") : p.panel,
        rail: dark ? mix(p.main, 45, p.side) : mix(p.main, 52, p.side),
        edge: dark ? "rgb(255 255 255 / .06)" : mix(p.border, 62, "transparent"),
        groove: mix(p.text, dark ? 9 : 5.5, "transparent"), "groove-2": mix(p.text, dark ? 13 : 10, "transparent"),
        cs: `${here("cs")}px`, ct: here("ct"), hint: mix(p.muted, 78, p.text), field: dark ? mix(p.side, 70, p.main) : mix(p.panel, 70, "#fff"),
        thumb: dark ? mix(p.panel, 80, "#fff") : mix(p.panel, 60, "#fff"),
        off: mix(p.text, dark ? 24 : 18, p.side),
        size: `${here("size")}px`, lead: here("lead"), measure: here("measure"), ind: here("indent") ? "2em" : "0", f: FONTS[here("font")],
    };
    for (const [k, x] of Object.entries(v)) root.style.setProperty(`--${k}`, x);
    root.style.colorScheme = dark ? "dark" : "light";
    $("#demo-mode")?.replaceChildren(el(ic(dark ? "sun" : "moon")));
}

/* ── 控件 ── */
const C = {
    seg(id, opts = ITEMS[id].o, read = () => get(id), write = (v) => set(id, v), name = ITEMS[id]?.t) {
        const n = el(`<div class="seg" role="radiogroup" aria-label="${esc(name)}" style="--n:${opts.length};--at:0">${opts.map(([v, t], i) => `<button role="radio" data-i="${i}">${t}</button>`).join("")}</div>`);
        const bs = $$("button", n);
        const up = () => { const at = opts.findIndex(([v]) => v === read()); n.style.setProperty("--at", Math.max(at, 0)); bs.forEach((b, i) => { b.setAttribute("aria-checked", i === at); b.tabIndex = i === Math.max(at, 0) ? 0 : -1; }); };
        n.onclick = (e) => { const b = e.target.closest("button"); if (b) write(opts[b.dataset.i][0]); };
        n.onkeydown = (e) => { const d = {ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1}[e.key]; if (!d) return; e.preventDefault(); const i = (bs.indexOf(document.activeElement) + d + bs.length) % bs.length; write(opts[i][0]); bs[i].focus(); };
        bind(up); return n;
    },
    sw(id) {
        const n = el(`<button class="sw" role="switch" aria-label="${esc(ITEMS[id].t)}"></button>`);
        n.onclick = () => set(id, !get(id)); bind(() => n.setAttribute("aria-checked", get(id))); return n;
    },
    range(id, {w, out = true} = {}) {
        const it = ITEMS[id], pos = (v) => (v - it.min) / (it.max - it.min);
        const n = el(`<div class="range" style="${w ? `--w:${w}px` : ""}"><div class="tr"><i class="notch"></i><input type="range" aria-label="${esc(it.t)}" min="${it.min}" max="${it.max}" step="${it.step}"></div>${out ? "<output></output>" : ""}</div>`), i = $("input", n);
        i.oninput = () => { // 靠近原来的值时吸过去
            let v = +i.value; if (Math.abs(pos(v) - pos(base(id))) < 0.035) v = base(id); set(id, v); };
        bind(() => { const v = get(id); i.value = v; i.setAttribute("aria-valuetext", it.f(v)); n.style.setProperty("--p", pos(v)); n.style.setProperty("--d", pos(base(id))); if (out) $("output", n).textContent = it.f(v); });
        return n;
    },
    sel(id, cls = "", opts = ITEMS[id].o) {
        const n = el(`<button class="sel ${cls}" aria-haspopup="listbox" aria-expanded="false" aria-label="${esc(ITEMS[id].t)}"><span></span>${ic("chevron-down")}</button>`);
        n.onclick = () => popup(n, opts, get(id), (v) => set(id, v)); bind(() => { $("span", n).textContent = label(id, get(id)); }); return n;
    },
    num(id) {
        const it = ITEMS[id], n = el(`<div class="num"><button aria-label="${it.t}减一">${ic("minus")}</button><label><input inputmode="numeric" role="spinbutton" aria-label="${it.t}" aria-valuemin="${it.min}" aria-valuemax="${it.max}"><small>${it.unit}</small></label><button aria-label="${it.t}加一">${ic("plus")}</button></div>`), [a, b] = $$("button", n), i = $("input", n);
        $("input", n).style.width = "4ch";
        const to = (v) => set(id, clamp(Math.round(v), it.min, it.max)), show = () => { i.value = get(id); i.setAttribute("aria-valuenow", get(id)); a.disabled = get(id) <= it.min; b.disabled = get(id) >= it.max; };
        a.onclick = () => to(get(id) - 1); b.onclick = () => to(get(id) + 1);
        i.onkeydown = (e) => { const d = {ArrowUp: 1, ArrowDown: -1}[e.key]; if (d) { e.preventDefault(); to(get(id) + d); } if (e.key === "Enter") i.blur(); };
        i.onfocus = () => i.select(); i.onblur = () => { const v = parseInt(i.value, 10); if (Number.isFinite(v)) to(v); show(); };
        bind(show); return n;
    },
    text(id) {
        const it = ITEMS[id], n = el(`<label class="inp ${it.unit ? "short" : ""}"><input aria-label="${esc(it.t)}" placeholder="${it.ph ?? ""}" spellcheck="false">${it.unit ? `<span class="u">${it.unit}</span>` : ""}</label>`), i = $("input", n);
        i.oninput = () => set(id, i.value); bind(() => { if (i.value !== get(id)) i.value = get(id); }); return n;
    },
    btn(id) { const it = ITEMS[id], b = el(`<button class="btn">${it.b}</button>`); b.onclick = () => nudge(b); if (!it.v) return b; const n = el(`<div class="valbtn"><span class="val">${esc(it.v)}</span></div>`); n.append(b); return n; },
    path(id) { const it = ITEMS[id], n = el(`<div class="valbtn"><span class="val mono" title="${esc(it.v)}">${ic("folder")}${esc(it.v)}</span><button class="btn">${it.b}</button></div>`); $("button", n).onclick = (e) => nudge(e.currentTarget); return n; },
    // 单选：极简实心圆加小白点，选项竖排；整行可点
    rad(id, opts = ITEMS[id].o) {
        const n = el(`<div class="rad" role="radiogroup" aria-label="${esc(ITEMS[id].t)}">${opts.map(([v, t], i) => `<button role="radio" data-i="${i}"><i></i><span>${t}</span></button>`).join("")}</div>`), bs = $$("button", n);
        n.onclick = (e) => { const b = e.target.closest("button"); if (b) set(id, opts[b.dataset.i][0]); };
        n.onkeydown = (e) => { const d = {ArrowDown: 1, ArrowRight: 1, ArrowUp: -1, ArrowLeft: -1}[e.key]; if (!d) return; e.preventDefault(); const i = (bs.indexOf(document.activeElement) + d + bs.length) % bs.length; set(id, opts[i][0]); bs[i].focus(); };
        bind(() => { const at = Math.max(0, opts.findIndex(([v]) => v === get(id))); bs.forEach((b, i) => { b.setAttribute("aria-checked", i === at); b.tabIndex = i === at ? 0 : -1; }); });
        return n;
    },
};
// 草稿里没有下一步的按钮：按下去就地说明，不装作做完了
function nudge(n) { if (n.dataset.was) return; n.dataset.was = n.textContent; n.style.minWidth = `${n.offsetWidth}px`; n.textContent = "草稿到此为止"; setTimeout(() => { n.textContent = n.dataset.was; delete n.dataset.was; }, 1200); }

let shutMenu = null;
function popup(anchor, opts, cur, pick) {
    if (shutMenu) { const same = shutMenu.anchor === anchor; shutMenu(); if (same) return; }
    const m = el(`<div class="menu" role="listbox">${opts.map(([v, t], i) => (v === "-" ? "<hr>" : `<button role="option" data-i="${i}" aria-selected="${v === cur}"><span class="ck">${ic("check")}</span>${t}</button>`)).join("")}</div>`);
    document.body.append(m);
    const r = anchor.getBoundingClientRect(), at = Math.max(0, opts.filter(([v]) => v !== "-").findIndex(([v]) => v === cur));
    m.style.width = `${Math.max(r.width, anchor.dataset.menuw ? +anchor.dataset.menuw : 0)}px`;
    const w = m.offsetWidth, hgt = m.offsetHeight;
    m.style.left = `${clamp(r.left, 8, innerWidth - w - 8)}px`;
    m.style.top = `${r.bottom + 7 + hgt > innerHeight - 8 ? r.top - hgt - 7 : r.bottom + 7}px`;
    anchor.setAttribute("aria-expanded", "true");
    const bs = $$("button", m), away = (e) => { if (!m.contains(e.target) && !anchor.contains(e.target)) close(); };
    const close = () => { m.remove(); anchor.setAttribute("aria-expanded", "false"); removeEventListener("pointerdown", away, true); removeEventListener("wheel", away, true); shutMenu = null; };
    close.anchor = anchor; shutMenu = close;
    const choose = (b) => { const v = opts[b.dataset.i][0]; close(); pick(v); if (anchor.isConnected) anchor.focus({preventScroll: true, focusVisible: false}); };
    m.onclick = (e) => { const b = e.target.closest("button"); if (b) choose(b); };
    m.onkeydown = (e) => {
        const i = bs.indexOf(document.activeElement), d = {ArrowDown: 1, ArrowUp: -1}[e.key];
        if (d) { e.preventDefault(); bs[(i + d + bs.length) % bs.length].focus(); }
        if (e.key === "Escape" || e.key === "Tab") { e.preventDefault(); e.stopPropagation(); close(); anchor.focus(); }
    };
    addEventListener("pointerdown", away, true); addEventListener("wheel", away, true);
    bs[at].focus({preventScroll: true});
}

// 名字，改过时后面带一个点和“还原”
function lab(id, text = ITEMS[id].s ?? ITEMS[id].t) {
    const n = el(`<div class="lab"><span>${esc(text)}</span></div>`); let was = null;
    bind(() => {
        const c = changed(id), apart = S.scope === "all" && id in S.book, key = `${c && S.scope}${base(id)}${apart && S.book[id]}`; if (key === was) return; was = key; $$(".dot,.undo", n).forEach((x) => x.remove());
        if (apart) queueMicrotask(() => { const t = el(`<button class="undo other">《星瑕》用${esc(label(id, S.book[id]))}</button>`); t.onclick = (e) => { e.stopPropagation(); S.scope = "book"; go(S.page, id, true); }; if (S.scope === "all" && id in S.book) n.append(t); });
        if (!c) return;
        const u = el(`<button class="undo" title="${S.scope === "book" ? "所有作品用的是" : "原来是"}${esc(label(id, base(id)))}">${ic("undo-2")}${S.scope === "all" && ITEMS[id].f ? `还原为 ${label(id, base(id))}` : "还原"}</button>`);
        u.onclick = (e) => { e.stopPropagation(); set(id, base(id)); }; n.append(el(`<i class="dot" role="img" aria-label="改过"></i>`), u);
    });
    return n;
}
// 这一项是不是只有一份、不能给单本书另设。看着《星瑕》时照样摆出来，但不让拨，并说明是共用的
const shared = (id) => !!ITEMS[id].shared || !PAGES.find((p) => p.id === ITEMS[id].page).book;
const fence = (id, control) => { if (S.scope === "all" || !shared(id) || !PAGES.find((p) => p.id === ITEMS[id].page).book) return control; const n = el(`<div style="display:flex;align-items:center;gap:12px">${ITEMS[id].shared ? `<span class="both">所有作品共用</span>` : ""}<div class="locked" inert></div></div>`); n.lastChild.append(control); return n; };
const row = (id, control, text) => {
    const it = ITEMS[id], n = el(`<div class="row ${it.k === "rad" ? "tall" : ""}" data-item="${id}"></div>`), l = lab(id, text);
    if (it.desk && it.page !== "adv") $("span", l).insertAdjacentHTML("beforeend", `<em class="tag">桌面版</em>`);
    if (it.sub) { const w = el(`<div class="labs"></div>`); w.append(l, el(`<small class="sub">${esc(it.sub)}</small>`)); n.append(w); } else n.append(l);
    n.append(fence(id, control ?? C[it.k](id))); return n; };
const sec = (t, ...tail) => { const n = el(`<div class="sec"><h2>${t}</h2></div>`); n.append(...tail); return n; };
const card = (...rows) => { const n = el(`<div class="card"></div>`); n.append(...rows); return n; };
const rowsOf = (...ids) => ids.map((id) => row(id));

/* ── 外观 ── */
function pageLook() {
    const n = el(`<div></div>`);
    const tone = (p) => `--c-main:${p.main};--c-side:${p.side};--c-panel:${p.panel};--c-text:${p.text};--c-accent:${p.accent}`;
    const layer = (p, g, half) => `<span class="lay ${half ? "half" : ""}" style="${tone(p)}"><span class="isl"></span><span class="sheet">${g}</span><span class="seal"></span></span>`;
    const chips = el(`<div class="chips" role="radiogroup" aria-label="配色" data-item="scheme">${Object.entries(SCHEMES).map(([k, s]) => `<button class="chip" role="radio" data-k="${k}"><span class="ringed"><span class="sw8"></span></span><span class="nm">${s.name}</span></button>`).join("")}</div>`);
    const cs = $$(".chip", chips); let mode = null;
    chips.onclick = (e) => { const b = e.target.closest(".chip"); if (b) set("scheme", b.dataset.k); };
    chips.onkeydown = (e) => { const d = {ArrowRight: 1, ArrowLeft: -1}[e.key]; if (!d) return; e.preventDefault(); const b = cs[(cs.indexOf(document.activeElement) + d + 6) % 6]; set("scheme", b.dataset.k); b.focus(); };
    bind(() => {
        const m = here("mode");
        cs.forEach((b) => { const s = SCHEMES[b.dataset.k], on = get("scheme") === b.dataset.k; b.setAttribute("aria-checked", on); b.tabIndex = on ? 0 : -1;
            if (m !== mode) { $(".sw8", b).style.cssText = tone(s[m === "dark" ? "dark" : "light"]); $(".sw8", b).innerHTML = layer(s[m === "dark" ? "dark" : "light"], s.glyph) + (m === "auto" ? layer(s.dark, s.glyph, true) : ""); } });
        mode = m;
    });
    const head = sec("配色"); head.dataset.item = "mode";
    const hl = lab("scheme", ""); $("span", hl).remove(); hl.style.marginRight = "auto"; $("h2", head).style.marginRight = "8px"; head.append(hl);
    head.append(fence("mode", C.seg("mode")));

    // 稿纸：字就排在纸上，操作写在底下虚掉的地方；调的时候浮出一字一格的稿纸格子
    const paper = el(`<div class="paper"><div class="txt"><h3>${CHAPTER.title}</h3>${CHAPTER.ps.map((p) => `<p>${p}</p>`).join("")}<div class="cells"></div></div><div class="mist"><i></i><i></i><i></i><i></i></div>
        <div class="per" data-item="measure"></div><div class="edge" role="slider" tabindex="0" aria-label="每行字数" aria-valuemin="22" aria-valuemax="34" title="左右拖，改每行多少字"></div><div class="dock"></div></div>`);
    let t; const grid = () => { paper.classList.add("gridon"); clearTimeout(t); t = setTimeout(() => paper.classList.remove("gridon"), 1100); };
    const cell = (id, c) => { const x = el(`<div class="cell" data-item="${id}"></div>`); x.append(lab(id), c); return x; };
    $(".dock", paper).append(cell("font", C.seg("font")), cell("size", C.range("size", {w: 150})), cell("indent", C.sw("indent")), cell("lead", C.range("lead", {w: 150})));
    const per = $(".per", paper), pl = lab("measure", "每行"); per.append(pl);
    const edge = $(".edge", paper);
    bind((id) => { $("span", pl).textContent = `每行 ${get("measure")} 字`; edge.setAttribute("aria-valuenow", get("measure")); if (["size", "lead", "measure", "indent"].includes(id)) grid(); });
    edge.onpointerdown = (e) => { const x = e.clientX, m = get("measure"); edge.setPointerCapture(e.pointerId); edge.classList.add("hold"); grid();
        edge.onpointermove = (v) => { const k = clamp(Math.round(m + (v.clientX - x) * 2 / here("size")), 22, 34); if (k !== get("measure")) set("measure", k); else grid(); };
        edge.onpointerup = edge.onpointercancel = () => { edge.onpointermove = null; edge.classList.remove("hold"); }; };
    edge.onkeydown = (e) => { const d = {ArrowRight: 1, ArrowLeft: -1}[e.key]; if (d) { e.preventDefault(); set("measure", clamp(get("measure") + d, 22, 34)); } };
    // 稿纸三项（字体、字号、行距）只有用户那一层：看《星瑕》时整张稿纸照样摆着、跟着它的配色，但拨不动
    const ps = sec("稿纸"); if (S.scope === "book") { [$(".dock", paper), edge, per].forEach((x) => { x.inert = true; x.classList.add("locked"); }); ps.append(el(`<span class="both">所有作品共用</span>`)); }
    n.append(head, chips, ps, paper);
    n.append(sec("界面"), card(...rowsOf("zoom", "lang", "drag", "mytheme")));
    return n;
}

/* ── 写作与编辑 ── */
function pageEdit() {
    const n = el(`<div></div>`);
    const tabs = ["钟楼没有响", "旧账本里的名字", "人物表", "第二卷大纲", "守钟人", "她站在天桥下面", "清晨六点", "第三份合同"];
    const mock = el(`<div class="mock" aria-label="编辑器的样子，点哪里改哪里">
        <div class="m-tabs part" data-p="wrap">${tabs.map((t, i) => `<span class="${i === 0 ? "on" : ""}" ${i === 3 ? "data-peek" : ""}>${i === 0 ? ic("file-text") : ""}${t}</span>`).join("")}</div>
        <div class="m-body"><div class="m-crumb part" data-p="crumbs">星瑕${ic("chevron-right")}第二卷 穹顶之下${ic("chevron-right")}钟楼没有响</div><div class="m-slot"></div>
            <div class="m-txt">${CHAPTER.ps.map((p) => `<p>${p}</p>`).join("")}</div></div>
        <div class="m-foot"><span>今日 1,204 字</span><span>故事线：按章节自动</span><span style="margin-left:auto">已存好</span></div>
        <div class="slot" data-v="row">单独一行</div><div class="slot" data-v="crumb">和路径同一行</div><div class="slot" data-v="float">浮在底下</div>
        <div class="m-tool part" data-p="toolbar"><b>${ic("grip-vertical")}</b>${["bold", "heading", "quote", "list", "link", "image"].map((x) => `<b>${ic(x)}</b>`).join("")}</div><div class="tip"></div></div>`);
    const tool = $(".m-tool", mock), tip = $(".tip", mock), slots = $$(".slot", mock), W = 198;
    const spots = () => { // 三个落脚处，按当前显示了哪些行算
        const w = mock.clientWidth || 760, top = get("wrap") ? 84 : 44, crumb = get("crumbs") ? 38 : 0;
        return {row: [12, top + crumb + 5], crumb: crumb ? [w - W - 12, top + 2] : [12, top + 5], float: [(w - W) / 2, 238]};
    };
    const place = () => { const s = spots(), [x, y] = s[get("toolbar")] ?? s.row; tool.style.left = `${x}px`; tool.style.top = `${y}px`; tool.style.width = `${W}px`;
        slots.forEach((q) => { const [a, b] = s[q.dataset.v]; Object.assign(q.style, {left: `${a}px`, top: `${b}px`, width: `${W}px`, height: "34px"}); }); };
    bind(() => { mock.dataset.tb = get("toolbar"); mock.classList.toggle("wrap", get("wrap")); mock.classList.toggle("nocrumb", !get("crumbs")); $("[data-peek]", mock).classList.toggle("peek", get("preview")); place(); });
    const words = {wrap: () => (get("wrap") ? "点一下，标签收成一行" : "点一下，标签排成两行"), crumbs: () => "点一下，收起路径", toolbar: () => "拖到别的地方试试"};
    const glow = (id, on) => { $$(".part", mock).forEach((p) => p.classList.toggle("glow", on && p.dataset.p === id)); };
    mock.onpointerover = (e) => { const p = e.target.closest(".part"); glow(p?.dataset.p, !!p); tip.classList.toggle("on", !!p && !mock.classList.contains("lift")); if (p) tip.textContent = words[p.dataset.p](); };
    mock.onpointerleave = () => { glow(null, false); tip.classList.remove("on"); };
    mock.onclick = (e) => { const p = e.target.closest(".part")?.dataset.p; if (p && p !== "toolbar") { set(p, !get(p)); tip.classList.remove("on"); glow(null, false); } };
    tool.onpointerdown = (e) => {
        const b = mock.getBoundingClientRect(), t = tool.getBoundingClientRect(), dx = e.clientX - t.left, dy = e.clientY - t.top; let near = null; tool.setPointerCapture(e.pointerId);
        tool.onpointermove = (v) => {
            if (!mock.classList.contains("lift")) { if (Math.hypot(v.clientX - e.clientX, v.clientY - e.clientY) < 4) return; mock.classList.add("lift"); tip.classList.remove("on"); }
            const x = clamp(v.clientX - b.left - dx, 6, b.width - W - 6), y = clamp(v.clientY - b.top - dy, 6, b.height - 40); tool.style.left = `${x}px`; tool.style.top = `${y}px`;
            near = Object.entries(spots()).map(([k, [a, c]]) => [k, Math.hypot(a - x, (c - y) * 2)]).sort((p, q) => p[1] - q[1])[0][0];
            slots.forEach((q) => q.classList.toggle("near", q.dataset.v === near));
        };
        tool.onpointerup = tool.onpointercancel = () => { tool.onpointermove = tool.onpointerup = null; const moved = mock.classList.contains("lift"); mock.classList.remove("lift"); if (moved && near) set("toolbar", near); place(); };
    };
    const list = card(...rowsOf("preview", "wrap", "crumbs", "toolbar"));
    list.onpointerover = (e) => { const id = e.target.closest(".row")?.dataset.item; glow(id, !!id); }; list.onpointerleave = () => glow(null, false);

    // 自动保存画成一条线：前面是打字，空的是停手，圆点是存好。圆点能拖
    const keys = [18, 30, 12, 38, 24, 34, 16, 28, 42, 20, 32, 14, 36, 26, 18, 40, 22, 30, 16, 34, 24, 38, 20, 28];
    const beat = el(`<div class="beat" data-item="delay"><svg width="712" height="70"></svg></div>`), svg = $("svg", beat), X0 = 250, STEP = 44;
    const at = (v) => X0 + 22 + v * STEP; let drawn = null;
    bind((id) => {
        const m = get("save"), d = get("delay"), key = m; if (id && !["save", "delay"].includes(id)) return;
        const end = m === "pause" ? at(d) : X0 + 190;
        if (key !== drawn) {
            drawn = key; $$(".saved,.ev", beat).forEach((x) => x.remove());
            svg.innerHTML = keys.map((k, i) => `<rect class="key" x="${i * 10}" y="${32 - k / 2}" width="3.5" height="${k}" rx="1.75" style="animation-delay:${i * 12}ms;transform-origin:0 32px"/>`).join("") + `<line class="gap" y1="32" y2="32" x1="${X0}"/>`;
            if (m === "leave" || m === "blur") beat.append(el(`<div class="ev" style="left:${X0 + 24 + 80}px">${ic(m === "leave" ? "arrow-right-left" : "app-window")}${m === "leave" ? "换到《人物表》" : "去看浏览器"}</div>`));
            if (m === "off") beat.append(el(`<div class="ev" style="left:${X0 + 24 + 80}px">${ic("save")}按 Ctrl+S</div>`));
            const s = el(`<div class="saved ${m === "pause" ? "can" : ""}" ${m === "pause" ? `role="slider" tabindex="0" aria-label="停手多久以后存" aria-valuemin="0.5" aria-valuemax="5"` : ""}><b>${ic("check")}</b><span></span></div>`); beat.append(s);
            if (m === "pause") { const l = lab("delay", ""); $("span", l).remove(); s.append(l);
                s.onpointerdown = (e) => { if (e.target.closest(".undo")) return; const x = e.clientX, v0 = get("delay"); s.setPointerCapture(e.pointerId); s.classList.add("hold");
                    s.onpointermove = (v) => { const k = clamp(Math.round((v0 + (v.clientX - x) / STEP) * 2) / 2, 0.5, 5); if (k !== get("delay")) set("delay", k); };
                    s.onpointerup = s.onpointercancel = () => { s.onpointermove = null; s.classList.remove("hold"); }; };
                s.onkeydown = (e) => { const k = {ArrowRight: .5, ArrowLeft: -.5}[e.key]; if (k) { e.preventDefault(); set("delay", clamp(get("delay") + k, .5, 5)); } }; }
        }
        const s = $(".saved", beat); s.style.left = `${24 + end}px`; $(".gap", svg).setAttribute("x2", end - 24); s.setAttribute("aria-valuenow", d);
        $("span", s).textContent = m === "pause" ? `停手 ${d} 秒，存好` : "存好";
    });
    const head = sec("自动保存"); const seg = C.seg("save"); const sl = lab("save", ""); $("span", sl).remove(); $("h2", head).style.marginRight = "8px"; head.dataset.item = "save"; head.append(sl, seg);
    const pics = card(row("imgat"), row("imgdir")); const dir = $("[data-item=imgdir]", pics), wh = el(`<div class="where"></div>`);
    dir.insertBefore(wh, dir.lastElementChild);
    bind(() => { const m = get("imgat"), f = ic("folder"), c = ic("chevron-right"); dir.hidden = m === "same"; wh.innerHTML = `${f}${m === "folder" ? "星瑕" : "第二卷 穹顶之下"}${c}${f}${esc(get("imgdir") || "插图")}${c}钟楼.png`; });
    const pre = el(`<pre>${["<b>export</b> <b>function</b> 钟楼(点) {", "\t<b>const</b> 响 = 点 % 12;", "\t<b>if</b> (响 === 7) {", "\t\t<b>return</b> \"没有响\";", "\t}", "\t<b>return</b> 响;", "}"].map((x, i) => `<i>${i + 1}</i>${x}`).join("\n")}</pre>`), code = el(`<div class="card code"></div>`), right = el(`<div></div>`);
    right.append(...rowsOf("cs", "ct", "cn", "cw")); code.append(pre, right); bind(() => { pre.classList.toggle("nonum", !get("cn")); pre.style.whiteSpace = get("cw") ? "pre-wrap" : "pre"; });
    n.append(sec("标签与工具栏"), mock, el(`<div style="height:14px"></div>`), list, head, card(beat), sec("代码编辑器"), code, sec("插图"), pics);
    return n;
}

/* ── 其余八页：同一套行 ── */
function pagePlain(id) {
    const n = el(`<div></div>`), groups = new Map();
    for (const [k, it] of Object.entries(ITEMS)) if (it.page === id && it.k !== "none" && !(it.bookOnly && S.scope === "all")) groups.set(it.sec, [...(groups.get(it.sec) ?? []), k]);
    for (const [t, ids] of groups) n.append(sec(t), card(...ids.map((k) => row(k))));
    return n;
}
const BUILD = {look: pageLook, edit: pageEdit, ask: () => pageAsk()};
// 范围的两本书：一摞是所有作品，一本是《星瑕》
const BOOK = `<path fill="#2f4f74" d="M0 0h27v38H0z"/><path fill="#567da6" d="M0 17h27v15H0z" opacity=".55"/><path fill="#dcbc8c" d="M0 28h27v5H0z" opacity=".75"/><path fill="#16263b" d="M0 32l6-2 4 1 2.4-7 1.1-5 1.1 5 2.4 7.5 4-1.500 6 2v6H0z"/><path fill="#fbeecb" d="M18 6l1 3 3 1-3 1-1 3-1-3-3-1 3-1z"/><path fill="#000" opacity=".2" d="M0 0h1.600v38H0z"/>`;
const COVERS = {all: `<svg viewBox="0 0 27 38"><defs><clipPath id="c0"><rect width="27" height="38" rx="2.500"/></clipPath></defs><g transform="translate(4.500 -.5) rotate(5 13 38)" clip-path="url(#c0)"><path fill="#b0693a" d="M0 0h27v38H0z"/></g><g transform="translate(2.500 -.5) rotate(2.500 13 38)" clip-path="url(#c0)"><path fill="#d8c9a8" d="M0 0h27v38H0z"/><path fill="#000" opacity=".14" d="M0 0h1.600v38H0z"/></g><g transform="translate(-2 0) rotate(-3 13 38)" clip-path="url(#c0)"><path fill="#4f7d68" d="M0 0h27v38H0z"/><path fill="#f4ecd8" d="M6 7h15v9H6z" opacity=".9"/><path fill="#000" opacity=".2" d="M0 0h1.600v38H0z"/></g></svg>`, book: `<svg viewBox="0 0 27 38"><defs><clipPath id="c1"><rect width="27" height="38" rx="2.500"/></clipPath></defs><g clip-path="url(#c1)">${BOOK}</g></svg>`};

/* ── 窗口 ── */
const tile = (p) => `<span class="tile" style="--t:${p.tile}"><svg viewBox="0 0 24 24" aria-hidden="true">${GLYPHS[p.id]}</svg></span>`;
const host = $("#host"); let win, navBtns = [];
function buildWindow() {
    win = el(`<section class="win" role="dialog" aria-modal="true" aria-label="设置">
        <div class="main"><header class="head"><h1></h1><div class="badge" hidden>只改《星瑕》</div><span class="sp"></span><div class="changed" hidden></div><button class="x" aria-label="关闭设置">${ic("x")}</button></header><div class="scroll"><div class="page"></div></div></div>
        <div class="side"><label class="find">${ic("search")}<input type="text" placeholder="搜索" aria-label="搜索设置" spellcheck="false" autocomplete="off"><button aria-label="清空" hidden>${ic("x")}</button></label>
            <div class="scope" role="radiogroup" aria-label="改谁的设置"><button role="radio" data-v="all" title="所有作品">${COVERS.all}<span>所有作品</span></button><button role="radio" data-v="book" title="星瑕">${COVERS.book}<span>星瑕</span></button></div>
            <nav class="nav" aria-label="设置目录"><ul id="toc"><li class="pill" role="presentation"></li>${PAGES.map((p) => `<li class="${p.gap ? "gap" : ""} ${p.book ? "" : "shared"}"><button data-id="${p.id}">${tile(p)}${p.name}</button></li>`).join("")}</ul><ul class="hits" hidden></ul></nav></div></section>`);
    host.replaceChildren(win); navBtns = $$("#toc button", win);
    $("#toc", win).onclick = (e) => { const b = e.target.closest("button"); if (b) go(b.dataset.id); };
    $("#toc", win).onkeydown = (e) => { const d = {ArrowDown: 1, ArrowUp: -1}[e.key]; if (!d) return; e.preventDefault(); const b = navBtns[clamp(navBtns.indexOf(document.activeElement) + d, 0, navBtns.length - 1)]; b.focus(); go(b.dataset.id); };
    $(".x", win).onclick = shut; const sc = $(".scroll", win); sc.onscroll = () => win.classList.toggle("scrolled", sc.scrollTop > 4);
    const sb = $(".scope", win); sb.onclick = (e) => { const b = e.target.closest("button"); if (b) scopeTo(b.dataset.v); };
    sb.onkeydown = (e) => { if (/^Arrow/.test(e.key)) { e.preventDefault(); scopeTo(S.scope === "all" ? "book" : "all"); $("[aria-checked=true]", sb).focus(); } };
    search();
}
// 换范围：哪一页都不动，滚到哪里也不动
function scopeTo(v) { if (v === S.scope) return; S.scope = v; const s = $(".scroll", win), y = s.scrollTop; go(S.page, null, true); s.scrollTop = y; }
function go(id, item = null, force = false) {
    const p = PAGES.find((x) => x.id === id), from = PAGES.findIndex((x) => x.id === S.page), to = PAGES.indexOf(p), fresh = force || S.page !== id || !$(".page", win).childElementCount;
    const only = S.scope === "book", sb = $(".scope", win); win.classList.toggle("onlybook", only); sb.style.setProperty("--at", +only); $$("button", sb).forEach((b) => { const on = b.dataset.v === S.scope; b.setAttribute("aria-checked", on); b.tabIndex = on ? 0 : -1; }); $(".badge", win).hidden = !only || !p.book;
    S.page = id; if (!win.seeking) $$("[data-s]", demo).forEach((b) => b.classList.toggle("on", b.dataset.s === id));
    navBtns.forEach((b) => { const on = b.dataset.id === id; if (on) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); b.tabIndex = on ? 0 : -1; if (on) $(".pill", win).style.transform = `translateY(${b.parentElement.offsetTop}px)`; });
    if (fresh) {
        live.clear(); const page = $(".page", win); $("h1", win).textContent = p.name;
        page.replaceChildren(BUILD[id] ? BUILD[id]() : pagePlain(id)); $(".scroll", win).scrollTop = 0;
        if (only && !p.book) { const body = page.firstElementChild; [...body.children].forEach((x) => { x.inert = true; x.classList.add("lockblk"); }); const s = el(`<div class="share">${p.name}${/[a-z]$/i.test(p.name) ? " " : ""}没有单本书的设置，所有作品共用一份。<button class="btn sm">去改所有作品的</button></div>`); $("button", s).onclick = () => scopeTo("all"); body.prepend(s); }
        bind(() => { const ids = Object.keys(ITEMS).filter((k) => ITEMS[k].page === id && changed(k)), c = $(".changed", win); c.hidden = !ids.length; if (!ids.length) return;
            c.innerHTML = `<span>${S.scope === "book" ? "另设了" : "改过"} ${ids.length} 项</span><button class="undo">全部还原</button>`; $("button", c).onclick = () => { ids.forEach((k) => { if (S.scope === "book") delete S.book[k]; else S.all[k] = ITEMS[k].def; }); paint(); live.forEach((f) => f(ids[0])); }; });
        page.style.setProperty("--from", to === from ? "0" : to > from ? "8px" : "-8px"); page.classList.remove("enter"); void page.offsetWidth; page.classList.add("enter");
    }
    if (item) { const t = $(`[data-item="${item}"]`, win); if (t) { t.scrollIntoView({block: "center"}); t.classList.remove("hit"); void t.offsetWidth; t.classList.add("hit"); setTimeout(() => t.classList.remove("hit"), 2400); } }
}

/* ── 搜索：新名字、旧名字、选项都能搜到，选中就落到那一项 ── */
function find(q) {
    const s = q.trim().toLowerCase(); if (!s) return []; const out = [];
    for (const p of PAGES) if (p.name.toLowerCase().includes(s)) out.push({p, t: p.name, sub: "整页", r: 0});
    for (const [id, it] of Object.entries(ITEMS)) {
        const p = PAGES.find((x) => x.id === it.page), t = it.t, i = t.toLowerCase().indexOf(s), old = it.old?.find((x) => x.toLowerCase().includes(s)), op = it.o?.find(([, x]) => String(x).toLowerCase().includes(s));
        if (i < 0 && !old && !op) continue;
        const exact = old?.toLowerCase() === s;
        out.push({p, id, t, sub: i >= 0 ? p.name : old ? `${p.name}，以前叫“${old}”` : `${p.name}，可以选“${op[1]}”`, r: i === 0 ? 1 : exact ? 1.5 : i > 0 ? 2 : old ? 3 : 4});
    }
    return out.sort((a, b) => a.r - b.r).slice(0, 12);
}
function search() {
    const i = $(".find input", win), clear = $(".find button", win), toc = $("#toc", win), hits = $(".hits", win); let list = [], cur = 0;
    const mark = (t) => { const k = t.toLowerCase().indexOf(i.value.trim().toLowerCase()); return k < 0 ? esc(t) : `${esc(t.slice(0, k))}<mark>${esc(t.slice(k, k + i.value.trim().length))}</mark>${esc(t.slice(k + i.value.trim().length))}`; };
    const land = (k) => { cur = k; $$("button", hits).forEach((b, j) => { if (j === k) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current"); }); const h = list[k]; if (!h) return; $$("button", hits)[k].scrollIntoView({block: "nearest"}); go(h.p.id, h.id ?? null); };
    const draw = () => { const q = i.value.trim(); clear.hidden = !q; toc.hidden = !!q; hits.hidden = !q; win.seeking = !!q; win.classList.toggle("finding", !!q); $$("[data-s]", demo).forEach((b) => b.classList.toggle("on", b.dataset.s === (q ? "find" : S.page))); if (!q) return; list = find(q);
        hits.innerHTML = list.length ? list.map((h, k) => `<li><button data-k="${k}">${tile(h.p)}<span class="tx"><b>${mark(h.t)}</b><small>${mark(h.sub)}</small></span></button></li>`).join("") : `<li class="none">没有“${esc(q)}”<br><button class="btn sm">看全部设置</button></li>`;
        if (list.length) land(0); else $(".none button", hits).onclick = () => { i.value = ""; draw(); i.focus(); }; };
    i.oninput = draw; hits.onclick = (e) => { const b = e.target.closest("[data-k]"); if (b) land(+b.dataset.k); }; clear.onclick = (e) => { e.preventDefault(); i.value = ""; draw(); i.focus(); };
    i.onkeydown = (e) => { const d = {ArrowDown: 1, ArrowUp: -1}[e.key]; if (d && list.length && i.value) { e.preventDefault(); land((cur + d + list.length) % list.length); } if (d === 1 && !i.value) { e.preventDefault(); $("[aria-current]", toc)?.focus(); } if (e.key === "Enter" && i.value && list.length) { e.preventDefault(); land(cur); } if (e.key === "Escape" && i.value) { e.stopPropagation(); i.value = ""; draw(); } };
    win.seek = (q) => { i.value = q; draw(); i.focus(); };
}

/* ── 控件一屏 ── */
function buildKit() {
    live.clear(); const st = [["", "常态"], ["hov", "悬停"], ["foc", "聚焦"], ["act", "按下"], ["dis", "停用"]], dis = (c) => (c === "dis" ? "disabled" : "");
    const cells = {
        "主按钮": (c) => `<button class="btn pri ${c}" ${dis(c)}>加上</button>`,
        "按钮": (c) => `<button class="btn ${c}" ${dis(c)}>先不改</button>`,
        "文字按钮": (c) => `<div class="two"><button class="btn txt ${c}" ${dis(c)}>还原</button><button class="btn bad ${c}" ${dis(c)}>删掉</button></div>`,
        "输入框": (c) => `<label class="inp ${c}"><input aria-label="示例" value="${c === "dis" ? "" : "插图"}" placeholder="不能改" ${dis(c)}></label>`,
        "下拉": (c) => `<button class="sel ${c}" data-kit ${dis(c)}><span>简体中文</span>${ic("chevron-down")}</button>`,
        "分段": (c) => `<div class="seg ${c === "dis" ? "dis" : ""}" role="radiogroup" aria-label="字体" style="--n:3;--at:0"><button role="radio" aria-checked="true" class="${c === "foc" ? "foc" : ""}" ${dis(c)}>宋</button><button role="radio" aria-checked="false" class="${c === "foc" ? "" : c}" ${dis(c)}>楷</button><button role="radio" aria-checked="false" ${dis(c)}>黑</button></div>`,
        "开关": (c) => `<div class="two"><button class="sw ${c}" role="switch" aria-checked="true" aria-label="开" ${dis(c)}></button><button class="sw ${c}" role="switch" aria-checked="false" aria-label="关" ${dis(c)}></button></div>`,
        "数字": (c) => `<div class="num ${c}"><button aria-label="减一" ${dis(c)}>${ic("minus")}</button><label><input aria-label="示例" value="14" ${dis(c)}></label><button aria-label="加一" ${dis(c)}>${ic("plus")}</button></div>`,
        "滑块": (c) => `<div class="range ${c}" style="--p:.62;--d:.4"><div class="tr"><i class="notch"></i><input type="range" aria-label="示例" value="62" ${dis(c)}></div></div>`,
    };
    win = el(`<section class="win kit" aria-label="控件"><div class="kitpage"><h1>控件</h1><div class="kgrid"><span></span>${st.map(([, t]) => `<span class="th">${t}</span>`).join("")}${Object.entries(cells).map(([t, f]) => `<span class="rn">${t}</span>${st.map(([c]) => `<div>${f(c)}</div>`).join("")}`).join("")}</div>
        <div class="klow"><div class="back"><div class="menu still" role="listbox" aria-label="弹出菜单">${[["简体中文", "", true], ["繁體中文", "hov"], ["English", ""], ["-"], ["日本語", "dis"]].map(([t, c, on]) => (t === "-" ? "<hr>" : `<button role="option" aria-selected="${!!on}" class="${c}"><span class="ck">${ic("check")}</span>${t}</button>`)).join("")}</div></div>
        <div class="fam" role="img" aria-label="窗口、左栏、搜索框、滑块的圆角一层套一层，放大三倍"></div><dl><dt class="q"></dt><dd class="q">圆角</dd><dd class="q">高</dd>${[["窗口", 24, ""], ["卡片、左栏", 16, ""], ["弹出菜单，里面一项", "14，9", 30], ["按钮、输入框、下拉", 12, 34], ["小按钮", 10, 28], ["分段和数字，里面的纸", "12，9", "34，28"], ["开关，里面的纸", "11，8", "24，18"]].map(([a, r, h]) => `<dt>${a}</dt><dd>${r}</dd><dd>${h}</dd>`).join("")}</dl></div></div></section>`);
    const fam = $(".fam", win); // 同一个角按真实间距一层套一层，放大 3 倍：窗口、左栏、搜索框、滑块
    [[24, "var(--card)", 0], [16, "var(--rail)", 8], [12, "var(--fill-3)", 18], [9, "var(--thumb)", 21]].forEach(([r, bg, at]) => fam.append(el(`<div style="left:${at * 3 + 1}px;top:${at * 3 + 1}px;border-radius:${r * 3}px 0 0 0;background:${bg};box-shadow:0 0 0 1px var(--fill-2)"></div>`)));
    host.replaceChildren(win);
    $$(".kgrid .seg", win).forEach((g) => { g.onclick = (e) => { const b = e.target.closest("button"); if (!b) return; const bs = $$("button", g); bs.forEach((x) => x.setAttribute("aria-checked", x === b)); g.style.setProperty("--at", bs.indexOf(b)); }; });
    $$(".kgrid .sw", win).forEach((s) => { s.onclick = () => s.setAttribute("aria-checked", s.getAttribute("aria-checked") !== "true"); });
    $$(".kgrid .range input", win).forEach((i) => { i.oninput = () => i.closest(".range").style.setProperty("--p", i.value / 100); });
    $$("[data-kit]", win).forEach((s) => { s.onclick = () => popup(s, ITEMS.lang.o, $("span", s).textContent, (v) => { $("span", s).textContent = v; }); });
}

/* ── 开关窗口与评审用的场景条 ── */
const shut = () => { shutMenu?.(); document.body.classList.add("shut"); gear.focus({focusVisible: false}); };
const open = () => { document.body.classList.remove("shut"); };
const gear = el(`<button aria-label="打开设置" style="position:fixed;left:16px;bottom:36px;width:32px;height:32px;border-radius:8px;z-index:10"></button>`); gear.onclick = open; $("#scrim").after(gear); $("#scrim").onclick = shut;
$("#wbpage").innerHTML = `<h3>钟楼没有响</h3>${CHAPTER.ps.map((p) => `<p>${p}</p>`).join("")}`;
const SCENES = {look: "外观", work: "作品", model: "服务商", nomodel: "没模型", bot: "Bot", skill: "本领", ask: "先问", net: "网络", stat: "统计", plug: "插件", adv: "高级", find: "搜索"};
const demo = el(`<div class="demo" style="position:fixed;bottom:3px;font-size:12px" role="group" aria-label="评审场景">${Object.entries(SCENES).map(([k, t]) => `<button data-s="${k}">${t}</button>`).join("")}<button id="demo-mode" aria-label="换明暗"></button></div>`);
document.body.append(demo);
function scene(k) { shutMenu?.(); open(); $$("[data-s]", demo).forEach((b) => b.classList.toggle("on", b.dataset.s === k)); if (k === "kit") return buildKit(); S.scope = "all"; window.R?.reset?.(k === "nomodel"); buildWindow(); if (k === "find") { go("look"); win.seek("状态栏"); } else go(k === "nomodel" ? "model" : k); if (k === "nomodel") $$("[data-s]", demo).forEach((b) => b.classList.toggle("on", b.dataset.s === k)); }
demo.onclick = (e) => { const b = e.target.closest("button"); if (!b) return; if (b.dataset.s) scene(b.dataset.s); else { S.scope = "all"; set("mode", isDark() ? "light" : "dark"); } };
addEventListener("keydown", (e) => { if (e.key === "Escape" && !shutMenu && !document.body.classList.contains("shut")) shut(); if ((e.ctrlKey || e.metaKey) && e.key === "f" && win?.seek) { e.preventDefault(); $(".find input", win).focus(); } });
sysDark.addEventListener("change", () => { if (here("mode") === "auto") { paint(); live.forEach((f) => f(null)); } });

const arg = new URLSearchParams(location.search); if (arg.get("m")) S.all.mode = arg.get("m"); if (arg.get("c")) S.all.scheme = arg.get("c");
function boot() { paint(); scene(SCENES[arg.get("s")] || arg.get("s") === "kit" ? arg.get("s") : "look"); if (arg.get("w")) scopeTo("book"); }
