/* 设置窗口草稿。状态全在内存里，刷新就回到初值 */
const {SCHEMES, GLYPHS, PAGES, ITEMS, ACTS, CHAPTER} = window;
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
        hint: mix(p.muted, 78, p.text), field: dark ? mix(p.side, 70, p.main) : mix(p.panel, 70, "#fff"),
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
        const n = el(`<button class="sel ${cls}" aria-haspopup="listbox" aria-expanded="false" aria-label="${esc(ITEMS[id].t)}"><span></span>${ic("chevrons-up-down")}</button>`);
        n.onclick = () => popup(n, opts, get(id), (v) => set(id, v)); bind(() => { $("span", n).textContent = label(id, get(id)); }); return n;
    },
    text(id) {
        const it = ITEMS[id], n = el(`<label class="inp ${it.unit ? "short" : ""}"><input aria-label="${esc(it.t)}" placeholder="${it.ph ?? ""}" spellcheck="false">${it.unit ? `<span class="u">${it.unit}</span>` : ""}</label>`), i = $("input", n);
        i.oninput = () => set(id, i.value); bind(() => { if (i.value !== get(id)) i.value = get(id); }); return n;
    },
    btn(id) { const n = el(`<button class="btn">${ITEMS[id].b}</button>`); n.onclick = () => nudge(n); return n; },
};
// 草稿里没有下一步的按钮：按下去就地说明，不装作做完了
function nudge(n) { if (n.dataset.was) return; n.dataset.was = n.textContent; n.style.minWidth = `${n.offsetWidth}px`; n.textContent = "草稿到此为止"; setTimeout(() => { n.textContent = n.dataset.was; delete n.dataset.was; }, 1200); }

let shutMenu = null;
function popup(anchor, opts, cur, pick) {
    if (shutMenu) { const same = shutMenu.anchor === anchor; shutMenu(); if (same) return; }
    const m = el(`<div class="menu" role="listbox">${opts.map(([v, t], i) => (v === "-" ? "<hr>" : `<button role="option" data-i="${i}" aria-selected="${v === cur}"><span class="ck">${ic("check")}</span>${t}</button>`)).join("")}</div>`);
    document.body.append(m);
    const r = anchor.getBoundingClientRect(), at = Math.max(0, opts.findIndex(([v]) => v === cur));
    m.style.minWidth = `${Math.max(r.width, 168)}px`;
    const w = m.offsetWidth, hgt = m.offsetHeight;
    m.style.left = `${clamp(r.right - w, 8, innerWidth - w - 8)}px`;
    m.style.top = `${r.bottom + 6 + hgt > innerHeight - 8 ? r.top - hgt - 6 : r.bottom + 6}px`;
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
        const u = el(`<button class="undo" title="${S.scope === "book" ? "所有作品用的是" : "原来是"}${esc(label(id, base(id)))}">${ic("undo-2")}还原</button>`);
        u.onclick = (e) => { e.stopPropagation(); set(id, base(id)); }; n.append(el(`<i class="dot" role="img" aria-label="改过"></i>`), u);
    });
    return n;
}
const row = (id, control, text) => { const n = el(`<div class="row" data-item="${id}"></div>`); n.append(lab(id, text), control ?? C[ITEMS[id].k](id)); return n; };
const sec = (t, ...tail) => { const n = el(`<div class="sec"><h2>${t}</h2></div>`); n.append(...tail); return n; };
const card = (...rows) => { const n = el(`<div class="card"></div>`); n.append(...rows); return n; };
const usable = (id) => !(S.scope === "book" && ITEMS[id].shared);
const rowsOf = (...ids) => ids.filter(usable).map((id) => row(id));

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
    if (usable("mode")) head.append(C.seg("mode"));

    // 稿纸：字就排在纸上，操作写在底下虚掉的地方；调的时候浮出一字一格的稿纸格子
    const paper = el(`<div class="paper"><div class="txt"><h3>${CHAPTER.title}</h3>${CHAPTER.ps.map((p) => `<p>${p}</p>`).join("")}<div class="cells"></div></div><div class="mist"><i></i><i></i><i></i><i></i></div>
        <div class="per" data-item="measure"></div><div class="edge" role="slider" tabindex="0" aria-label="每行字数" aria-valuemin="22" aria-valuemax="34" title="左右拖，改每行多少字"></div><div class="dock"></div></div>`);
    let t; const grid = () => { paper.classList.add("gridon"); clearTimeout(t); t = setTimeout(() => paper.classList.remove("gridon"), 1100); };
    const cell = (id, c) => { const x = el(`<div class="cell" data-item="${id}"></div>`); x.append(lab(id), c); return x; };
    $(".dock", paper).append(cell("font", C.seg("font")), cell("size", C.range("size")), cell("indent", C.sw("indent")), cell("lead", C.range("lead")));
    const per = $(".per", paper), pl = lab("measure", "每行"); per.append(pl);
    const edge = $(".edge", paper);
    bind((id) => { $("span", pl).textContent = `每行 ${get("measure")} 字`; edge.setAttribute("aria-valuenow", get("measure")); if (["size", "lead", "measure", "indent"].includes(id)) grid(); });
    edge.onpointerdown = (e) => { const x = e.clientX, m = get("measure"); edge.setPointerCapture(e.pointerId); edge.classList.add("hold"); grid();
        edge.onpointermove = (v) => { const k = clamp(Math.round(m + (v.clientX - x) * 2 / here("size")), 22, 34); if (k !== get("measure")) set("measure", k); else grid(); };
        edge.onpointerup = edge.onpointercancel = () => { edge.onpointermove = null; edge.classList.remove("hold"); }; };
    edge.onkeydown = (e) => { const d = {ArrowRight: 1, ArrowLeft: -1}[e.key]; if (d) { e.preventDefault(); set("measure", clamp(get("measure") + d, 22, 34)); } };
    n.append(head, chips, sec("稿纸"), paper);
    const ui = rowsOf("uisize", "lang", "drag"); if (S.scope === "all") n.append(sec("界面"), card(...ui, row("mytheme")));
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
        <div class="m-foot part" data-p="bar"><span>今日 1,204 字</span><span>故事线：按章节自动</span><span style="margin-left:auto">已存好</span></div>
        <div class="slot" data-v="row">单独一行</div><div class="slot" data-v="crumb">和路径同一行</div><div class="slot" data-v="float">浮在底下</div>
        <div class="m-tool part" data-p="toolbar"><b>${ic("grip-vertical")}</b>${["bold", "heading", "quote", "list", "link", "image"].map((x) => `<b>${ic(x)}</b>`).join("")}</div><div class="tip"></div></div>`);
    const tool = $(".m-tool", mock), tip = $(".tip", mock), slots = $$(".slot", mock), W = 198;
    const spots = () => { // 三个落脚处，按当前显示了哪些行算
        const w = mock.clientWidth || 760, top = get("wrap") ? 84 : 44, crumb = get("crumbs") ? 38 : 0;
        return {row: [12, top + crumb + 5], crumb: crumb ? [w - W - 12, top + 2] : [12, top + 5], float: [(w - W) / 2, 312 - (get("bar") ? 28 : 0) - 46]};
    };
    const place = () => { const s = spots(), [x, y] = s[get("toolbar")] ?? s.row; tool.style.left = `${x}px`; tool.style.top = `${y}px`; tool.style.width = `${W}px`;
        slots.forEach((q) => { const [a, b] = s[q.dataset.v]; Object.assign(q.style, {left: `${a}px`, top: `${b}px`, width: `${W}px`, height: "34px"}); }); };
    bind(() => { mock.dataset.tb = get("toolbar"); mock.classList.toggle("wrap", get("wrap")); mock.classList.toggle("nocrumb", !get("crumbs")); mock.classList.toggle("nobar", !get("bar")); $("[data-peek]", mock).classList.toggle("peek", get("preview")); place(); });
    const words = {wrap: () => (get("wrap") ? "点一下，标签收成一行" : "点一下，标签排成两行"), crumbs: () => "点一下，收起路径", bar: () => "点一下，收起这一行", toolbar: () => "拖到别的地方试试"};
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
    const list = card(...rowsOf("preview", "wrap", "crumbs", "toolbar", "bar"));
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
    n.append(sec("标签与工具栏"), mock, el(`<div style="height:14px"></div>`), list, head, card(beat), sec("插图"), pics);
    return n;
}

/* ── 动手前先问：九件事排成一列，拖两条线或者拖某件事 ── */
const PRE = [["careful", "谨慎些", 0], ["normal", "平常", 1], ["free", "放手", 2]];
let picked = "note", lastMine = null;
function pageAsk() {
    const n = el(`<div class="askpage"></div>`), z = (a) => get(`z.${a.id}`);
    const preset = () => PRE.find(([, , i]) => ACTS.every((a) => z(a) === a.z[i]))?.[0] ?? "mine";
    const many = (map) => { ACTS.forEach((a) => { const v = map(a), k = `z.${a.id}`; if (S.scope === "book") { if (v === S.all[k]) delete S.book[k]; else S.book[k] = v; } else S.all[k] = v; }); live.forEach((f) => f("z.")); };
    const seg = C.seg("z", [...PRE.map(([k, t]) => [k, t]), ["mine", "我自己排的"]], preset, (k) => { if (preset() === "mine") lastMine = Object.fromEntries(ACTS.map((a) => [a.id, z(a)])); const p = PRE.find((x) => x[0] === k); if (p) many((a) => a.z[p[2]]); else if (lastMine) many((a) => lastMine[a.id]); }, "总的松紧");
    const lanes = el(`<div class="card lanes" aria-label="哪些事要先问">
        <div class="lane" data-z="0"><h3>让它自己做</h3></div>
        <div class="lane" data-z="1"><button class="bar" data-b="1" aria-label="从这里起先问我，上下键挪动"><span>${ic("grip-vertical")}从这里起，先问我</span></button></div>
        <div class="lane" data-z="2"><button class="bar no" data-b="2" aria-label="从这里起不许做，上下键挪动"><span>${ic("grip-vertical")}从这里起，不许做</span></button></div></div>`);
    const lane = $$(".lane", lanes), say = el(`<div class="say" aria-live="polite"></div>`);
    const rows = Object.fromEntries(ACTS.map((a) => {
        const r = el(`<div class="deed" tabindex="0" role="button" data-item="z.${a.id}" data-a="${a.id}">${ic(a.ic)}</div>`); r.append(lab(`z.${a.id}`));
        const more = el(`<button class="more" aria-label="${a.t}：挪到别处">${ic("chevrons-up-down")}</button>`); r.append(more);
        more.onclick = (e) => { e.stopPropagation(); popup(more, ITEMS[`z.${a.id}`].o, z(a), (v) => { picked = a.id; set(`z.${a.id}`, v); }); };
        r.onkeydown = (e) => { const d = {ArrowDown: 1, ArrowUp: -1}[e.key]; if (e.target !== r) return; if (e.key === "Enter" || e.key === " ") { e.preventDefault(); choose(a.id); }
            if (d) { e.preventDefault(); if (e.altKey) { set(`z.${a.id}`, clamp(z(a) + d, 0, 2)); r.focus(); } else { const all = $$(".deed", lanes), q = all[all.indexOf(r) + d]; if (q) { q.focus(); choose(q.dataset.a); } } } };
        drag(r, a); return [a.id, r];
    }));
    const choose = (id) => { if (picked === id) return; picked = id; ACTS.forEach((a) => rows[a.id].classList.toggle("on", a.id === id)); speak(); };
    function lay(anim = true) {
        const els = [...Object.values(rows), ...$$(".bar", lanes)], old = new Map(els.map((r) => [r, r.isConnected ? r.getBoundingClientRect().top : null]));
        lane.forEach((L, i) => { $(".empty", L)?.remove(); const list = ACTS.filter((a) => z(a) === i); list.forEach((a, j) => { const r = rows[a.id], want = $$(".deed", L)[j]; if (want !== r) L.insertBefore(r, want ?? null); }); if (!list.length) L.append(el(`<div class="empty">没有</div>`)); });
        if (!anim || calm.matches) return;
        els.forEach((r) => { const was = old.get(r); if (was === null || r.classList.contains("fly")) return; const d = was - r.getBoundingClientRect().top; if (Math.abs(d) > 1) r.animate([{transform: `translateY(${d}px)`}, {transform: "none"}], {duration: 240, easing: "cubic-bezier(.22,1,.36,1)"}); });
    }
    let spoke = "";
    function speak() {
        const a = ACTS.find((x) => x.id === picked), v = z(a), key = a.id + v; if (key === spoke) return; spoke = key;
        const obj = {text: `<div class="obj k">${a.body}${/[。”]$/.test(a.body) ? "" : "："}<ins>${a.add}</ins></div>`, cmd: `<div class="obj mono">${a.body}</div>`, file: `<div class="obj file">${ic("file-text")}${a.body}</div>`, plain: `<div class="obj">${a.body}</div>`}[a.kind];
        const w = el(`<div><div class="who"><span class="ava" style="background:#8a5a3c">砚</span>砚<small>${["做完告诉你", "先来问你", "停下来"][v]}</small></div><div class="swap"><p>${[a.done, a.ask, a.deny][v]}</p>${v === 1 || a.kind === "text" ? obj : ""}<div class="acts"></div></div></div>`);
        const foot = $(".acts", w), go = (t, cls, f) => { const b = el(`<button class="btn ${cls}">${t}</button>`); b.onclick = f ?? (() => nudge(b)); return b; };
        if (v === 1) { foot.append(go(a.no, ""), go(a.yes, "pri")); const al = go("以后这种事自己做，不用问", "txt always", () => set(`z.${a.id}`, 0)); $(".swap", w).append(al); }
        else foot.style.marginTop = "14px", foot.append(go(v === 0 ? "以后先问我" : "以后可以来问我", "", () => set(`z.${a.id}`, 1)));
        say.replaceChildren(w);
    }
    function drag(r, a) {
        r.onpointerdown = (e) => {
            if (e.button || e.target.closest("button")) return; const y = e.clientY; let on = false, to = z(a);
            const move = (v) => {
                if (!on) { if (Math.abs(v.clientY - y) < 5) return; on = true; r.classList.add("fly"); choose(a.id); }
                r.style.transform = `translateY(${v.clientY - y}px)`;
                const tops = [1, 2].map((i) => lane[i].getBoundingClientRect().top + 10); to = v.clientY < tops[0] ? 0 : v.clientY < tops[1] ? 1 : 2; lane.forEach((L, i) => L.classList.toggle("over", i === to));
            };
            const end = () => {
                removeEventListener("pointermove", move); removeEventListener("pointerup", end); removeEventListener("pointercancel", end); if (!on) return choose(a.id);
                lane.forEach((L) => L.classList.remove("over")); const was = r.getBoundingClientRect().top; r.style.transform = ""; if (to !== z(a)) set(`z.${a.id}`, to);
                const d = was - r.getBoundingClientRect().top; r.classList.remove("fly"); if (!calm.matches) r.animate([{transform: `translateY(${d}px)`}, {transform: "none"}], {duration: 220, easing: "cubic-bezier(.22,1,.36,1)"});
            };
            addEventListener("pointermove", move); addEventListener("pointerup", end); addEventListener("pointercancel", end);
        };
    }
    // 挪线就是把挨着线的那件事换到线的另一边
    const shift = (b, dir) => { const from = ACTS.filter((a) => z(a) === (dir < 0 ? b - 1 : b)); const a = dir < 0 ? from.at(-1) : from[0]; if (!a) return false; picked = a.id; set(`z.${a.id}`, dir < 0 ? b : b - 1); return true; };
    const topOf = (x) => { let t = 0; for (let q = x; q && q !== lanes; q = q.offsetParent) t += q.offsetTop; return t; }; // 用排版位置，不受滑动动画影响
    $$(".bar", lanes).forEach((b) => {
        const k = +b.dataset.b;
        b.onpointerdown = (e) => { e.preventDefault(); b.focus({focusVisible: false}); b.setPointerCapture(e.pointerId); b.classList.add("hold");
            b.onpointermove = (v) => { const y = v.clientY - lanes.getBoundingClientRect().top; let guard = 9; while (guard-- && y < topOf(b) + 17 - 26 && shift(k, -1)); guard = 9; while (guard-- && y > topOf(b) + 17 + 26 && shift(k, 1)); };
            b.onpointerup = b.onpointercancel = () => { b.onpointermove = null; b.classList.remove("hold"); }; };
        b.onkeydown = (e) => { const d = {ArrowDown: 1, ArrowUp: -1}[e.key]; if (d) { e.preventDefault(); shift(k, d); b.focus(); } };
    });
    bind((id) => { if (id && !id.startsWith("z.")) return; lay(!!id); ACTS.forEach((a) => rows[a.id].classList.toggle("on", a.id === picked)); speak(); });
    const grid = el(`<div class="askgrid"></div>`); grid.append(lanes, say);

    // 单独说好的规则：一句话里挖两个空
    const what = ["第一卷的正文", "人物表", "git push", "第二卷的正文", "所有设定"], how = ["不许动", "先问我", "随它改"], deals = [["第一卷的正文", "不许动"], ["git push", "先问我"]];
    const box = card(), line = (d) => { const r = el(`<div class="row"><div class="deal"></div><button class="x2" aria-label="去掉这一条" style="margin-left:auto">${ic("minus")}</button></div>`);
        [what, how].forEach((list, i) => { const s = el(`<button class="sel" aria-haspopup="listbox"><span>${d[i]}</span>${ic("chevrons-up-down")}</button>`); s.onclick = () => popup(s, list.map((x) => [x, x]), d[i], (v) => { d[i] = v; $("span", s).textContent = v; }); $(".deal", r).append(s); });
        $(".x2", r).onclick = () => { deals.splice(deals.indexOf(d), 1); r.remove(); }; return r; };
    deals.forEach((d) => box.append(line(d))); const add = el(`<button class="btn sm">${ic("plus")}加一条</button>`); add.onclick = () => { const d = ["人物表", "先问我"]; deals.push(d); const r = line(d); box.append(r); $(".sel", r).focus(); r.scrollIntoView({block: "nearest", behavior: calm.matches ? "auto" : "smooth"}); };
    const h = sec("哪些事要先问", seg); n.append(h, grid, sec("单独说好的", add), box, el(`<div style="height:14px"></div>`), card(row("cost"), row("talk")));
    return n;
}

/* ── 其余八页：同一套行 ── */
function pagePlain(id) {
    const n = el(`<div></div>`), groups = new Map();
    for (const [k, it] of Object.entries(ITEMS)) if (it.page === id && usable(k)) groups.set(it.sec, [...(groups.get(it.sec) ?? []), k]);
    for (const [t, ids] of groups) n.append(sec(t), card(...ids.map((k) => row(k))));
    if (id === "net") { const r = $("[data-item=proxyurl]", n); bind(() => { r.hidden = get("proxy") !== "custom"; }); }
    return n;
}
const BUILD = {look: pageLook, edit: pageEdit, ask: pageAsk};

/* ── 窗口 ── */
const tile = (p) => `<span class="tile" style="--t:${p.tile}"><svg viewBox="0 0 24 24" aria-hidden="true">${GLYPHS[p.id]}</svg></span>`;
const host = $("#host"); let win, navBtns = [];
function buildWindow() {
    win = el(`<section class="win" role="dialog" aria-modal="true" aria-label="设置">
        <div class="main"><header class="head"><h1></h1><div class="changed" hidden></div><button class="sel sm" id="scope" aria-haspopup="listbox"><span></span>${ic("chevrons-up-down")}</button><button class="x" aria-label="关闭设置">${ic("x")}</button></header><div class="scroll"><div class="page"></div></div></div>
        <div class="side"><label class="find">${ic("search")}<input type="text" placeholder="搜索" aria-label="搜索设置" spellcheck="false" autocomplete="off"><button aria-label="清空" hidden>${ic("x")}</button></label>
            <nav class="nav" aria-label="设置目录"><ul id="toc"><li class="pill" role="presentation"></li>${PAGES.map((p) => `<li class="${p.gap ? "gap" : ""}"><button data-id="${p.id}">${tile(p)}${p.name}</button></li>`).join("")}</ul><ul class="hits" hidden></ul></nav></div></section>`);
    host.replaceChildren(win); navBtns = $$("#toc button", win);
    $("#toc", win).onclick = (e) => { const b = e.target.closest("button"); if (b) go(b.dataset.id); };
    $("#toc", win).onkeydown = (e) => { const d = {ArrowDown: 1, ArrowUp: -1}[e.key]; if (!d) return; e.preventDefault(); const b = navBtns[clamp(navBtns.indexOf(document.activeElement) + d, 0, navBtns.length - 1)]; b.focus(); go(b.dataset.id); };
    $(".x", win).onclick = shut; const sc = $(".scroll", win); sc.onscroll = () => win.classList.toggle("scrolled", sc.scrollTop > 4);
    $("#scope", win).onclick = (e) => popup(e.currentTarget, [["all", "所有作品"], ["book", "只在《星瑕》"]], S.scope, (v) => { S.scope = v; go(S.page, null, true); });
    search();
}
function go(id, item = null, force = false) {
    const p = PAGES.find((x) => x.id === id), from = PAGES.findIndex((x) => x.id === S.page), to = PAGES.indexOf(p), fresh = force || S.page !== id || !$(".page", win).childElementCount;
    if (!p.book) S.scope = "all";
    S.page = id; if (!win.seeking) $$("[data-s]", demo).forEach((b) => b.classList.toggle("on", b.dataset.s === id));
    navBtns.forEach((b) => { const on = b.dataset.id === id; if (on) b.setAttribute("aria-current", "page"); else b.removeAttribute("aria-current"); b.tabIndex = on ? 0 : -1; if (on) $(".pill", win).style.transform = `translateY(${b.parentElement.offsetTop}px)`; });
    if (fresh) {
        live.clear(); const page = $(".page", win); $("h1", win).textContent = p.name;
        const sb = $("#scope", win); sb.hidden = !p.book; $("span", sb).textContent = S.scope === "book" ? "只在《星瑕》" : "所有作品"; sb.classList.toggle("only", S.scope === "book");
        page.replaceChildren(BUILD[id] ? BUILD[id]() : pagePlain(id)); $(".scroll", win).scrollTop = 0;
        bind(() => { const ids = Object.keys(ITEMS).filter((k) => ITEMS[k].page === id && usable(k) && changed(k)), c = $(".changed", win); c.hidden = !ids.length; if (!ids.length) return;
            c.innerHTML = `<span>${S.scope === "book" ? "另设了" : "改过"} ${ids.length} 项</span><button class="undo">全部还原</button>`; $("button", c).onclick = () => { ids.forEach((k) => { if (S.scope === "book") delete S.book[k]; else S.all[k] = ITEMS[k].def; }); paint(); live.forEach((f) => f(ids[0])); }; });
        page.style.setProperty("--from", to === from ? "0" : to > from ? "8px" : "-8px"); page.classList.remove("enter"); void page.offsetWidth; page.classList.add("enter");
    }
    if (item) { const t = $(`[data-item="${item}"]`, win); if (t) { if (item.startsWith("z.")) t.click(); t.scrollIntoView({block: "center"}); t.classList.remove("hit"); void t.offsetWidth; t.classList.add("hit"); setTimeout(() => t.classList.remove("hit"), 2400); } }
}

/* ── 搜索：新名字、旧名字、选项都能搜到，选中就落到那一项 ── */
function find(q) {
    const s = q.trim().toLowerCase(); if (!s) return []; const out = [];
    for (const p of PAGES) if (p.name.toLowerCase().includes(s)) out.push({p, t: p.name, sub: "整页", r: 0});
    const seen = new Set();
    for (const [id, it] of Object.entries(ITEMS)) {
        const p = PAGES.find((x) => x.id === it.page), t = it.t, i = t.toLowerCase().indexOf(s), old = it.old?.find((x) => x.toLowerCase().includes(s)), op = it.o?.find(([, x]) => String(x).toLowerCase().includes(s));
        if (i < 0 && !old && !op) continue;
        const zone = id.startsWith("z."); if (zone && i < 0 && old) { if (seen.has(old)) continue; seen.add(old); } // 九件事共用的旧名字只列一条
        const exact = old?.toLowerCase() === s;
        out.push({p, id, t: zone && i < 0 && old && !ACTS.some((a) => a.old.includes(old) && `z.${a.id}` === id) ? it.sec : t, sub: i >= 0 ? p.name : old ? `${p.name}，以前叫“${old}”` : `${p.name}，可以选“${op[1]}”`, r: i === 0 ? 1 : exact ? 1.5 : i > 0 ? 2 : old ? 3 : 4});
    }
    return out.sort((a, b) => a.r - b.r).slice(0, 12);
}
function search() {
    const i = $(".find input", win), clear = $(".find button", win), toc = $("#toc", win), hits = $(".hits", win); let list = [], cur = 0;
    const mark = (t) => { const k = t.toLowerCase().indexOf(i.value.trim().toLowerCase()); return k < 0 ? esc(t) : `${esc(t.slice(0, k))}<mark>${esc(t.slice(k, k + i.value.trim().length))}</mark>${esc(t.slice(k + i.value.trim().length))}`; };
    const land = (k) => { cur = k; $$("button", hits).forEach((b, j) => { if (j === k) b.setAttribute("aria-current", "true"); else b.removeAttribute("aria-current"); }); const h = list[k]; if (!h) return; $$("button", hits)[k].scrollIntoView({block: "nearest"}); if (h.id && ITEMS[h.id].shared && S.scope === "book") { S.scope = "all"; go(h.p.id, h.id, true); } else go(h.p.id, h.id ?? null); };
    const draw = () => { const q = i.value.trim(); clear.hidden = !q; toc.hidden = !!q; hits.hidden = !q; win.seeking = !!q; $$("[data-s]", demo).forEach((b) => b.classList.toggle("on", b.dataset.s === (q ? "find" : S.page))); if (!q) return; list = find(q);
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
        "下拉": (c) => `<button class="sel ${c}" data-kit ${dis(c)}><span>简体中文</span>${ic("chevrons-up-down")}</button>`,
        "分段": (c) => `<div class="seg ${c === "dis" ? "dis" : ""}" role="radiogroup" aria-label="字体" style="--n:3;--at:0"><button role="radio" aria-checked="true" class="${c === "foc" ? "foc" : ""}" ${dis(c)}>宋</button><button role="radio" aria-checked="false" class="${c === "foc" ? "" : c}" ${dis(c)}>楷</button><button role="radio" aria-checked="false" ${dis(c)}>黑</button></div>`,
        "开关": (c) => `<div class="two"><button class="sw ${c}" role="switch" aria-checked="true" aria-label="开" ${dis(c)}></button><button class="sw ${c}" role="switch" aria-checked="false" aria-label="关" ${dis(c)}></button></div>`,
        "滑块": (c) => `<div class="range ${c}" style="--p:.62;--d:.4"><div class="tr"><i class="notch"></i><input type="range" aria-label="示例" value="62" ${dis(c)}></div></div>`,
    };
    win = el(`<section class="win kit" aria-label="控件"><div class="kitpage"><h1>控件</h1><div class="kgrid"><span></span>${st.map(([, t]) => `<span class="th">${t}</span>`).join("")}${Object.entries(cells).map(([t, f]) => `<span class="rn">${t}</span>${st.map(([c]) => `<div>${f(c)}</div>`).join("")}`).join("")}</div>
        <div class="klow"><div class="menu still" role="listbox" aria-label="弹出菜单">${[["简体中文", "", true], ["繁體中文", "hov"], ["English", ""], ["-"], ["日本語", "dis"]].map(([t, c, on]) => (t === "-" ? "<hr>" : `<button role="option" aria-selected="${!!on}" class="${c}"><span class="ck">${ic("check")}</span>${t}</button>`)).join("")}</div>
        <div class="fam" role="img" aria-label="窗口、左栏、搜索框、滑块的圆角一层套一层，放大三倍"></div><dl><dt class="q"></dt><dd class="q">圆角</dd><dd class="q">高</dd>${[["窗口", 24, ""], ["左栏、卡片", 16, ""], ["弹出菜单，里面一项", "14，9", 34], ["按钮、输入框、下拉", 10, 36], ["小按钮", 8, 28], ["分段，里面的滑块", "10，7", "36，30"]].map(([a, r, h]) => `<dt>${a}</dt><dd>${r}</dd><dd>${h}</dd>`).join("")}</dl></div></div></section>`);
    const fam = $(".fam", win); // 同一个角按真实间距一层套一层，放大 3 倍：窗口、左栏、搜索框、滑块
    [[24, "var(--card)", 0], [16, "var(--rail)", 8], [10, "var(--fill-3)", 18], [7, "var(--thumb)", 21]].forEach(([r, bg, at]) => fam.append(el(`<div style="left:${at * 3 + 1}px;top:${at * 3 + 1}px;border-radius:${r * 3}px 0 0 0;background:${bg};box-shadow:0 0 0 1px var(--fill-2)"></div>`)));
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
const SCENES = {look: "外观", edit: "写作与编辑", ask: "动手前先问", find: "搜索", kit: "控件"};
const demo = el(`<div class="demo" style="position:fixed;bottom:3px;font-size:12px" role="group" aria-label="评审场景">${Object.entries(SCENES).map(([k, t]) => `<button data-s="${k}">${t}</button>`).join("")}<button id="demo-mode" aria-label="换明暗"></button></div>`);
document.body.append(demo);
function scene(k) { shutMenu?.(); open(); $$("[data-s]", demo).forEach((b) => b.classList.toggle("on", b.dataset.s === k)); if (k === "kit") return buildKit(); S.scope = "all"; buildWindow(); if (k === "find") { go("look"); win.seek("状态栏"); } else go(k); }
demo.onclick = (e) => { const b = e.target.closest("button"); if (!b) return; if (b.dataset.s) scene(b.dataset.s); else { S.scope = "all"; set("mode", isDark() ? "light" : "dark"); } };
addEventListener("keydown", (e) => { if (e.key === "Escape" && !shutMenu && !document.body.classList.contains("shut")) shut(); if ((e.ctrlKey || e.metaKey) && e.key === "f" && win?.seek) { e.preventDefault(); $(".find input", win).focus(); } });
sysDark.addEventListener("change", () => { if (here("mode") === "auto") { paint(); live.forEach((f) => f(null)); } });

const arg = new URLSearchParams(location.search); if (arg.get("m")) S.all.mode = arg.get("m"); if (arg.get("c")) S.all.scheme = arg.get("c");
paint(); scene(SCENES[arg.get("s")] ? arg.get("s") : "look");
