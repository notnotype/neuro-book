"use strict";
/* 底子：配色、状态、控件、左栏、搜索。每一页长什么样在 pages.js */

const $ = (s, r = document) => r.querySelector(s);
const $$ = (s, r = document) => [...r.querySelectorAll(s)];
/** h("button.btn", {onclick}, 子节点…)；字符串子节点按文字放，不当 HTML。 */
function h(sel, props, ...kids) {
  const [tag, ...cls] = sel.split(".");
  const el = document.createElement(tag || "div");
  if (tag === "button") el.type = "button"; // 缺省是 submit，放进表单里点一下就提交了
  if (cls.length) el.className = cls.join(" ");
  for (const [k, v] of Object.entries(props || {})) {
    if (k.startsWith("aria-") && v != null) { el.setAttribute(k, String(v)); continue; }
    if (v == null || v === false) continue;
    if (k.startsWith("on")) el.addEventListener(k.slice(2), v);
    else if (k === "html") el.innerHTML = v;
    else if (k === "style") el.style.cssText = v;
    else el.setAttribute(k, v === true ? "" : v);
  }
  el.append(...kids.flat(9).filter((x) => x != null && x !== false));
  return el;
}
const svg = (name) => `<svg viewBox="0 0 24 24">${LUCIDE[name] || ""}</svg>`;
const ic = (name) => h("i", {html: svg(name), "data-i": name, "aria-hidden": "true"});
$$("i[data-i]").forEach((el) => { el.innerHTML = svg(el.dataset.i); });
const say = (t) => { $("#live").textContent = t; };
const clamp = (n, a, b) => Math.min(b, Math.max(a, n));

/* ---------------- 配色 ----------------
 * 六套色值抄自仓库里的内置主题（home-themes.ts、eye-care-themes.ts、macos/colorways.ts）。
 * win、rail、card 是设置窗口自己的三层：栏最深，窗居中，卡片最亮；缃黄的纸比岛深，单独给。
 */
const PALETTES = {
  beige: {name: "米黄", light: {main: "#e6e1d5", side: "#f5f2ea", panel: "#fffdf7", hover: "#e8e5dd", ink: "#1f1c17", ink2: "#423f39", ink3: "#5e5a53", acc: "#32577d", win: "#f9f6ee", rail: "#ece8dd", card: "#fffefa"}, dark: {main: "#0e0e0c", side: "#191815", panel: "#23221d", hover: "#312f2a", ink: "#e6e2d8", ink2: "#cdc9c0", ink3: "#aba79f", acc: "#93b5da"}},
  xiang: {name: "缃黄", light: {main: "#dfd7c4", side: "#f7f3e8", panel: "#ede6d5", hover: "#e1dac9", ink: "#2a2212", ink2: "#463e2f", ink3: "#5e5748", acc: "#5a5716", win: "#f4eedf", rail: "#e6dec9", card: "#fcf8ee"}, dark: {main: "#11100b", side: "#1c1a13", panel: "#28241b", hover: "#353128", ink: "#e9e2d0", ink2: "#d3cdbc", ink3: "#afaa9b", acc: "#c6c27a"}},
  sepia: {name: "素笺暖", light: {main: "#eae0c9", side: "#f1e8d4", panel: "#faf4e6", hover: "#e2d6bc", ink: "#2a2319", ink2: "#4e4434", ink3: "#5c513e", acc: "#7b4e1e", win: "#f7f0e0", rail: "#eae0ca", card: "#fefaf0"}, dark: {main: "#1f1b16", side: "#26211b", panel: "#2d2721", hover: "#3e362d", ink: "#eadfca", ink2: "#cdc2ad", ink3: "#b4a892", acc: "#d8b26a"}},
  green: {name: "护眼绿", light: {main: "#d2e6d3", side: "#d9ecd9", panel: "#e2f2e2", hover: "#c6dfc7", ink: "#1b281e", ink2: "#38493c", ink3: "#435547", acc: "#22653f", win: "#e4f2e4", rail: "#d3e6d4", card: "#f0f9f0"}, dark: {main: "#19231d", side: "#1d2822", panel: "#212d26", hover: "#2f3f36", ink: "#dfe9e1", ink2: "#c2d0c6", ink3: "#adbdb2", acc: "#7fc79a"}},
  moon: {name: "月影灰", light: {main: "#e6e8ec", side: "#eff1f4", panel: "#f9fafb", hover: "#dde1e7", ink: "#1b1f24", ink2: "#4a525d", ink3: "#555d68", acc: "#34597c", win: "#f5f6f8", rail: "#e6e9ee", card: "#ffffff"}, dark: {main: "#16181c", side: "#1d2026", panel: "#23272e", hover: "#313742", ink: "#e6eaf0", ink2: "#b9c2cf", ink3: "#9ca6b5", acc: "#76a5cb", acct: "#93bee1"}},
  macos: {name: "macOS", light: {main: "#f6f8fa", side: "#f0f2f5", panel: "#ffffff", hover: "#e6e8ec", ink: "#111827", ink2: "#4b5563", ink3: "#575d68", acc: "#076ce1", acct: "#0056c9", win: "#f7f7f9", rail: "#e9eaee", card: "#ffffff"}, dark: {main: "#1c1c1e", side: "#232325", panel: "#2c2c2e", hover: "#3a3a3c", ink: "#f2f2f4", ink2: "#d0d0d6", ink3: "#a9a9b2", acc: "#5eb0ff", acct: "#7cbfff"}},
};
/** 深色里的大块填充：把强调色往黑里压，压到配白字刚好 4.7:1，这样六套的选中块一样沉 */
function deepen(hex) {
  const lum = (c) => c.map((x) => (x /= 255) <= 0.03928 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4).reduce((s, x, i) => s + x * [0.2126, 0.7152, 0.0722][i], 0);
  const c = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
  let k = 1; while (1.05 / (lum(c.map((x) => x * k)) + 0.05) < 4.7) k -= 0.01;
  return `rgb(${c.map((x) => Math.round(x * k)).join(" ")})`;
}
const isDark = () => get("mode") === "深色" || (get("mode") === "跟随系统" && matchMedia("(prefers-color-scheme: dark)").matches);
function paint() {
  const dark = isDark();
  const p = PALETTES[get("palette")][dark ? "dark" : "light"];
  const v = {
    ...p,
    win: p.win || `color-mix(in srgb, ${p.side} 45%, ${p.panel})`,
    rail: p.rail || `color-mix(in srgb, ${p.side} 82%, ${p.main})`,
    card: p.card || `color-mix(in srgb, ${p.panel} 94%, #fff)`,
    onacc: dark ? "#14130f" : "#ffffff",
    acct: p.acct || p.acc, fill: dark ? deepen(p.acc) : p.acc, on: dark ? `color-mix(in srgb, ${p.acc} 80%, #000)` : p.acc, onfill: "#ffffff",
    line: `color-mix(in srgb, ${p.ink} ${dark ? 9 : 7}%, transparent)`,
    line2: `color-mix(in srgb, ${p.ink} 18%, transparent)`,
    shade: dark ? "#000000" : "#4a3a1c",
    lite: "#ffffff",
    knob: dark ? `color-mix(in srgb, ${p.ink} 24%, ${p.panel})` : "#fffefb",
    field: dark ? `color-mix(in srgb, ${p.ink} 7%, ${p.panel})` : "#fffefb",
    "edge-c": `color-mix(in srgb, ${p.ink} ${dark ? 18 : 15}%, transparent)`,
    warn: dark ? "#dfa552" : "#85500f", bad: dark ? "#f4a39a" : "#a8352b", good: dark ? "#74c48e" : "#27693c",
  };
  for (const k in v) document.documentElement.style.setProperty("--" + k, v[k]);
  document.documentElement.dataset.mode = dark ? "dark" : "light";
  document.documentElement.style.colorScheme = dark ? "dark" : "light";
  const moon = $(".demo [data-go=dark] i");
  if (moon) moon.innerHTML = svg(dark ? "sun" : "moon");
}

/* ---------------- 状态 ----------------
 * all 是给所有作品的那一份，work 只放《星瑕》另外设过的键。
 * 看哪一份由标题右边的范围决定；不能按作品分开设的页一直看 all。
 */
const D = {}; // 键 -> 出厂值
const META = {}; // 键 -> {label, page, old, fmt}
const S = {scope: "all", all: {}, work: {}};
function define(page, key, label, dflt, more = {}) {
  D[key] = dflt;
  META[key] = {label, page, old: [], fmt: (v) => String(v), ...more};
}
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
const SCOPED = new Set(["write", "ask"]);
const inWork = (key) => S.scope === "work" && SCOPED.has(META[key].page);
const base = (key) => (key in S.all ? S.all[key] : D[key]);
const get = (key) => (inWork(key) && key in S.work ? S.work[key] : base(key));
const home = (key) => (inWork(key) ? base(key) : D[key]);
const isChanged = (key) => (inWork(key) ? key in S.work : key in S.all);
function set(key, val) {
  const box = inWork(key) ? S.work : S.all;
  if (same(val, home(key))) delete box[key]; else box[key] = val;
  sync();
}
function restore(key) {
  delete (inWork(key) ? S.work : S.all)[key];
  say(`${META[key].label}已还原`);
  sync();
}
const changedOn = (page) => Object.keys(META).filter((k) => META[k].page === page && isChanged(k));

let binds = []; // 当前页上每个控件的刷新函数
const bind = (fn) => { binds.push(fn); fn(); };
function sync() { paint(); binds.forEach((f) => f()); syncHead(); }

/* ---------------- 控件 ---------------- */
/** 中文和数字、字母之间留空，中文之间不留 */
const spaced = (s) => (/^[\x21-\x7e]/.test(s) ? " " : "") + s;
function undo(key) {
  const b = h("button.undo", {onclick: () => restore(key)});
  bind(() => {
    const on = isChanged(key);
    b.classList.toggle("off", !on);
    b.tabIndex = on ? 0 : -1;
    if (on) b.replaceChildren(ic("undo-2"), inWork(key) ? "跟所有作品一样" : "还原为" + spaced(META[key].fmt(home(key))));
  });
  return b;
}
const label = (key) => h("div.lab", {}, h("span", {id: "l-" + key}, META[key].label), undo(key));
function row(key, ...ctl) { return h("div.row", {"data-k": key}, label(key), h("div.ctl", {}, ctl)); }

function toggle(key) {
  const b = h("button.sw", {role: "switch", "aria-label": META[key].label, onclick: () => set(key, !get(key))});
  bind(() => b.setAttribute("aria-checked", get(key)));
  return b;
}

/** 分段。opts 是 [值, 显示的文字或节点, 附加样式]。白色滑块按选中那格量出来，切换时滑过去。 */
function segment(name, opts, read, write) {
  const thumb = h("span.thumb", {"aria-hidden": "true"});
  const el = h("div.seg.still", {role: "radiogroup", "aria-label": name}, thumb);
  const btns = opts.map(([v, text, style]) => h("button", {role: "radio", style, onclick: () => write(v)}, text ?? v));
  el.append(...btns);
  const place = () => {
    const i = opts.findIndex(([v]) => v === read());
    btns.forEach((b, j) => { b.setAttribute("aria-checked", i === j); b.tabIndex = j === Math.max(i, 0) ? 0 : -1; });
    thumb.style.opacity = i < 0 ? 0 : 1;
    if (i >= 0 && btns[i].offsetWidth) { thumb.style.width = btns[i].offsetWidth + "px"; thumb.style.translate = btns[i].offsetLeft + "px"; }
  };
  el.addEventListener("keydown", (e) => {
    const d = {ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1}[e.key];
    if (!d) return;
    e.preventDefault();
    const n = (Math.max(opts.findIndex(([v]) => v === read()), 0) + d + opts.length) % opts.length;
    write(opts[n][0]); btns[n].focus();
  });
  bind(place);
  // 挂上去以前量不到宽度；字体晚到时宽度会变，也要重量
  const ro = new ResizeObserver(() => place()); ro.observe(el);
  requestAnimationFrame(() => requestAnimationFrame(() => el.classList.remove("still")));
  return el;
}
const seg = (key, opts) => segment(META[key].label, opts.map((o) => (Array.isArray(o) ? o : [o, o])), () => get(key), (v) => set(key, v));

function slider(key, {min, max, step}) {
  const inp = h("input", {type: "range", min, max, step, "aria-label": META[key].label});
  const el = h("span.sld", {}, inp);
  // 26px 宽的滑块到不了轨道两端，位置要按它的中心换算
  const at = (v) => `calc(13px + (100% - 26px) * ${(v - min) / (max - min)})`;
  inp.addEventListener("input", () => {
    let v = +inp.value;
    const hm = home(key);
    if (Math.abs(v - hm) <= (max - min) * 0.018) v = hm;
    set(key, +v.toFixed(2));
  });
  bind(() => { const v = get(key); inp.value = v; el.style.setProperty("--f", at(v)); el.style.setProperty("--home", at(home(key))); inp.setAttribute("aria-valuetext", META[key].fmt(v)); });
  el.input = inp;
  return el;
}

let openMenu = null;
function closeMenu(back = true) {
  if (!openMenu) return;
  const {el, anchor, off} = openMenu; openMenu = null;
  el.remove(); off(); anchor.setAttribute("aria-expanded", "false");
  if (back) anchor.focus({preventScroll: true});
}
/** 弹出菜单。items：{v, text, note, on, off, icon} 或 "-"。 */
function menu(anchor, items, pick, {align = "end", custom} = {}) {
  if (openMenu) { const mine = openMenu.anchor === anchor; closeMenu(!mine); if (mine) return; }
  const el = h("div.menu", {role: custom ? "dialog" : "listbox", tabindex: -1});
  if (custom) el.append(custom);
  else for (const it of items) {
    if (it === "-") { el.append(h("hr")); continue; }
    el.append(h("button.mi", {role: "option", "aria-selected": !!it.on, disabled: !!it.off, onclick: () => { closeMenu(); pick(it.v); }}, it.on ? ic("check") : h("i"), it.text, it.note && h("small", {}, it.note)));
  }
  document.body.append(el);
  const a = anchor.getBoundingClientRect(), w = Math.max(el.offsetWidth, custom ? 0 : a.width), ht = el.offsetHeight;
  el.style.width = w + "px";
  el.style.left = clamp(align === "end" ? a.right - w : a.left, 8, innerWidth - w - 8) + "px";
  const below = a.bottom + 6 + ht <= innerHeight - 8;
  el.style.top = (below ? a.bottom + 6 : Math.max(8, a.top - 6 - ht)) + "px";
  if (!below) el.style.transformOrigin = "bottom";
  const opts = $$(".mi:not(:disabled)", el);
  const hi = (n) => { opts.forEach((o, i) => o.classList.toggle("hi", i === n)); opts[n]?.focus({preventScroll: true}); };
  opts.forEach((o, i) => o.addEventListener("pointermove", () => hi(i)));
  el.addEventListener("pointerleave", () => !custom && opts.forEach((o) => o.classList.remove("hi")));
  const key = (e) => {
    if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); closeMenu(); return; }
    if (custom) return;
    const n = opts.indexOf(document.activeElement);
    if (e.key === "ArrowDown") { e.preventDefault(); hi((n + 1) % opts.length); }
    else if (e.key === "ArrowUp") { e.preventDefault(); hi((n - 1 + opts.length) % opts.length); }
    else if (e.key === "Tab") { e.preventDefault(); closeMenu(); }
  };
  const out = (e) => { if (!el.contains(e.target) && !anchor.contains(e.target)) closeMenu(false); };
  addEventListener("keydown", key, true); addEventListener("pointerdown", out, true);
  openMenu = {el, anchor, top: a.top, off: () => { removeEventListener("keydown", key, true); removeEventListener("pointerdown", out, true); }};
  anchor.setAttribute("aria-expanded", "true");
  if (custom) el.focus(); else hi(Math.max(0, opts.findIndex((o) => o.getAttribute("aria-selected") === "true")));
}
function popup(name, opts, read, write, {flat, width, align} = {}) {
  const text = h("span");
  const b = h("button.pop" + (flat ? ".flat" : ""), {"aria-haspopup": "listbox", "aria-expanded": "false", style: width && `width:${width}px`,
    onclick: () => menu(b, opts.map((o) => ({v: o[0], text: o[1] ?? o[0], note: o[2], on: o[0] === read()})), write, {align})}, text, ic("chevrons-up-down"));
  bind(() => { const o = opts.find(([v]) => v === read()); text.textContent = o ? o[1] ?? o[0] : read(); b.setAttribute("aria-label", `${name}：${text.textContent}`); });
  return b;
}
const select = (key, opts, more) => popup(META[key].label, opts.map((o) => (Array.isArray(o) ? o : [o, o])), () => get(key), (v) => set(key, v), {width: 190, ...more});
function field(key, {width = 190, hint} = {}) {
  const i = h("input.inp", {type: "text", "aria-label": META[key].label, placeholder: hint, style: `width:${width}px`, spellcheck: "false", oninput: () => set(key, i.value)});
  bind(() => { if (i.value !== String(get(key))) i.value = get(key); });
  return i;
}

/* ---------------- 左栏 ----------------
 * 图形都按 24 格画实心，白色压在色块上；细节（孔、缝）用色块的颜色挖出来。
 */
const CUT = 'fill="var(--t)"', CUTL = 'stroke="var(--t)" fill="none" stroke-linecap="round"';
const GLYPH = {
  look: `<path fill="#fff" d="M12 2.4a9.6 9.6 0 0 0 0 19.2c1.1 0 1.8-.8 1.8-1.8 0-.5-.2-.9-.5-1.3-.2-.3-.4-.7-.4-1.1 0-1 .8-1.7 1.8-1.7h2.1c2.7 0 4.8-2.1 4.8-4.8 0-4.8-4.3-8.5-9.6-8.5z"/><g ${CUT}><circle cx="6.9" cy="12.2" r="1.55"/><circle cx="9.3" cy="7.6" r="1.55"/><circle cx="14.4" cy="6.8" r="1.55"/><circle cx="18" cy="10.4" r="1.55"/></g>`,
  write: `<path fill="#fff" d="M8.2 2.2h7.6v3.4H8.2zM7.4 6.8h9.2l1.9 6.2L12 22.2 5.5 13z"/><circle ${CUT} cx="12" cy="12.2" r="1.7"/><path ${CUTL} stroke-width="1.5" d="M12 13.5V22"/>`,
  models: `<g fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round"><path d="M8.6 3v5M15.4 3v5M12 17.5V21.4"/></g><path fill="#fff" d="M5 7.8h14v3.6a6.6 6.6 0 0 1-6.6 6.6h-.8A6.6 6.6 0 0 1 5 11.4z"/>`,
  bot: `<path fill="none" stroke="#fff" stroke-width="2.2" stroke-linecap="round" d="M12 3.4V7M2.4 13v3M21.6 13v3"/><rect fill="#fff" x="4.4" y="7" width="15.2" height="13.2" rx="4"/><circle fill="#fff" cx="12" cy="3.4" r="1.7"/><g ${CUT}><rect x="7.9" y="11" width="2.6" height="4" rx="1.3"/><rect x="13.5" y="11" width="2.6" height="4" rx="1.3"/></g>`,
  skills: `<path fill="none" stroke="#fff" stroke-width="2.3" d="M8.4 7.4V5.6c0-.9.7-1.6 1.6-1.6h4c.9 0 1.6.7 1.6 1.6v1.8"/><path fill="#fff" d="M5 7h14a2.6 2.6 0 0 1 2.6 2.6v2.8H2.4V9.6A2.6 2.6 0 0 1 5 7zM2.4 14h19.2v3.6a2.6 2.6 0 0 1-2.6 2.6H5a2.6 2.6 0 0 1-2.6-2.6z"/><rect fill="#fff" x="10" y="10.6" width="4" height="5.4" rx="1.1"/>`,
  ask: `<g fill="none" stroke="#fff" stroke-linecap="round" stroke-width="2.7"><path d="M7.7 12.5V6.1M10.95 11.5V3.7M14.2 11.5V4.4M17.45 12.5V7.4"/></g><path fill="#fff" d="M6.35 10.6H18.8v4.6c0 3.9-2.7 6.6-6.3 6.6-2.6 0-4.4-1-5.8-3.2l-3.4-5.3c-.5-.8-.2-1.7.5-2.1.7-.4 1.5-.2 2 .5l.55.8z"/>`,
  plugins: `<path fill="#fff" transform="translate(12 12) scale(.98) translate(-12 -12)" d="M15.39 4.39a1 1 0 0 0 1.68-.474a2.5 2.5 0 1 1 3.014 3.015a1 1 0 0 0-.474 1.68l1.683 1.682a2.414 2.414 0 0 1 0 3.414L19.61 15.39a1 1 0 0 1-1.68-.474a2.5 2.5 0 1 0-3.014 3.015a1 1 0 0 1 .474 1.68l-1.683 1.682a2.414 2.414 0 0 1-3.414 0L8.61 19.61a1 1 0 0 0-1.68.474a2.5 2.5 0 1 1-3.014-3.015a1 1 0 0 0 .474-1.68l-1.683-1.682a2.414 2.414 0 0 1 0-3.414L4.39 8.61a1 1 0 0 1 1.68.474a2.5 2.5 0 1 0 3.014-3.015a1 1 0 0 1-.474-1.68l1.683-1.682a2.414 2.414 0 0 1 3.414 0z"/>`,
  net: `<circle fill="#fff" cx="12" cy="12" r="9.4"/><g ${CUTL} stroke-width="1.5"><ellipse cx="12" cy="12" rx="4" ry="9.6"/><path d="M2.4 12h19.2M4.2 7.2h15.6M4.2 16.8h15.6"/></g>`,
  stats: `<g fill="#fff"><rect x="3.4" y="12.4" width="4.8" height="8.2" rx="1.5"/><rect x="9.6" y="7.8" width="4.8" height="12.8" rx="1.5"/><rect x="15.8" y="3.4" width="4.8" height="17.2" rx="1.5"/></g>`,
  adv: `<g fill="none" stroke="#fff" stroke-width="2.3" stroke-linecap="round"><path d="M3.4 7.6h17.2M3.4 16.4h17.2"/></g><circle fill="#fff" cx="15.4" cy="7.6" r="3.7"/><circle fill="#fff" cx="8.6" cy="16.4" r="3.7"/><circle ${CUT} cx="15.4" cy="7.6" r="1.5"/><circle ${CUT} cx="8.6" cy="16.4" r="1.5"/>`,
};
const COVER = `<svg viewBox="0 0 30 42"><defs><linearGradient id="sky" x1="0" y1="0" x2="0" y2="1"><stop stop-color="#1d3350"/><stop offset=".62" stop-color="#41648a"/><stop offset="1" stop-color="#d9b98a"/></linearGradient></defs><path fill="url(#sky)" d="M0 0h30v42H0z"/><path fill="#162438" d="M0 35l5-2.5 4 1.5 3-7 1.2-4 1.2 4 2.6 7.5 5-2 8 2.5v7H0z"/><path fill="#fbeecb" d="M19.5 7l1.1 3.4 3.4 1.1-3.4 1.1-1.1 3.4-1.1-3.4-3.4-1.1 3.4-1.1z"/><path stroke="#1d3350" stroke-width=".7" d="M19.1 8.4l.9 2.6-1 1.4.8 2.2" fill="none"/><path fill="#000" opacity=".2" d="M0 0h1.6v42H0z"/><path fill="#fff" opacity=".16" d="M1.6 0h.8v42h-.8z"/></svg>`;

const PAGES = [
  {id: "work", name: "作品", kw: "书 小说 简介 封面"},
  "-",
  {id: "look", name: "外观", t: "#bd5b45", kw: "主题 皮肤 颜色"},
  {id: "write", name: "写作与编辑", t: "#44719d", kw: "编辑器 写作偏好"},
  "-",
  {id: "models", name: "服务商与模型", t: "#4b8668", kw: "api key 接口"},
  {id: "bot", name: "Bot", t: "#7a6cae", kw: "助手 角色"},
  {id: "skills", name: "本领与联网", t: "#bd842c", kw: "技能 搜索与网页"},
  {id: "ask", name: "动手前先问", t: "#b5546c", kw: "权限 审批 权限规则 批准"},
  "-",
  {id: "plugins", name: "插件", t: "#3c8590", kw: "扩展 市场"},
  {id: "net", name: "网络代理", t: "#5676bd", kw: "代理 proxy 网络"},
  {id: "stats", name: "统计与隐私", t: "#75893f", kw: "用量 隐私 反馈"},
  {id: "adv", name: "高级", t: "#7d766b", kw: "设置文件"},
];
const PAGE = Object.fromEntries(PAGES.filter((p) => p !== "-").map((p) => [p.id, p]));
const tile = (id) => (id === "work" ? h("span.cover", {html: COVER, style: "width:22px;height:30px"}) : h("span.tile", {html: `<svg viewBox="0 0 24 24">${GLYPH[id]}</svg>`, style: `--t:${PAGE[id].t}`, "aria-hidden": "true"}));

const nav = $("#nav");
for (const p of PAGES) {
  if (p === "-") { if (nav.lastChild && !nav.lastChild.classList.contains("nav-work")) nav.append(h("div.nav-gap")); continue; }
  nav.append(p.id === "work"
    ? h("button.nav-row.nav-work", {"data-p": "work", onclick: () => go("work")}, h("span.cover", {html: COVER}), h("span", {}, h("b", {}, "星瑕"), h("small", {}, "这部作品")))
    : h("button.nav-row", {"data-p": p.id, onclick: () => go(p.id)}, tile(p.id), p.name));
}
nav.addEventListener("keydown", (e) => {
  const d = {ArrowDown: 1, ArrowUp: -1}[e.key]; if (!d) return;
  e.preventDefault();
  const all = $$(".nav-row", nav), n = clamp(all.indexOf(document.activeElement) + d, 0, all.length - 1);
  all[n].focus(); go(all[n].dataset.p);
});

/* ---------------- 换页 ---------------- */
let page = null;
const BUILD = {}; // 页 -> 返回这一页的节点
function go(id, key) {
  if (!$("#kit").hidden) showKit(false);
  $("#win").hidden = false;
  if (page !== id) {
    closeMenu(false);
    page = id; binds = [];
    const col = $("#col");
    col.className = "col";
    col.replaceChildren(...[BUILD[id]()].flat());
    void col.offsetWidth; col.classList.add("in");
    $("#scroll").scrollTop = 0;
    $("#title").textContent = id === "work" ? "星瑕" : PAGE[id].name;
    $$(".nav-row").forEach((b) => (b.dataset.p === id ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current")));
    undone = null;
    syncHead(); demoOn();
  }
  if (key) land(key);
}
/** 落到某一项：滚到中间，底色亮一下，焦点给它的控件。 */
function land(key) {
  const el = $(`[data-k="${key}"]`, $("#col")); if (!el) return;
  const sc = $("#scroll"), a = el.getBoundingClientRect(), b = sc.getBoundingClientRect();
  const top = sc.scrollTop + a.top - b.top - (b.height - a.height) / 2;
  sc.scrollTo({top: Math.max(0, top), behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth"});
  el.classList.remove("found"); void el.offsetWidth; el.classList.add("found");
  el.addEventListener("animationend", (e) => { if (e.target === el) el.classList.remove("found"); }, {once: true});
}
$("#scroll").addEventListener("scroll", (e) => { $("#pane").classList.toggle("scrolled", e.target.scrollTop > 6);
  // 打开以后锚点真的挪了才关；刚点开时上一次滚动的余波也会发 scroll
  if (openMenu && Math.abs(openMenu.anchor.getBoundingClientRect().top - openMenu.top) > 2) closeMenu(false);
});

/* 标题右边：改过几项、这一页管哪些作品 */
let undone = null; // 刚被“全部还原”拿掉的那些，还能放回来
const scopeBtn = $("#scope"), chBtn = $("#changed");
function syncHead() {
  if (!page) return;
  const keys = changedOn(page), work = S.scope === "work" && SCOPED.has(page);
  if (keys.length) undone = null;
  chBtn.hidden = !keys.length && !undone;
  chBtn.replaceChildren(undone ? "撤销还原" : work ? `另外设了 ${keys.length} 项` : `改过 ${keys.length} 项`);
  scopeBtn.hidden = !SCOPED.has(page);
  scopeBtn.classList.toggle("work", work);
  scopeBtn.replaceChildren(work ? "只管《星瑕》" : "所有作品", ic("chevrons-up-down"));
}
chBtn.onclick = () => {
  if (undone) { Object.assign(undone.box, undone.vals); undone = null; sync(); return; }
  const keys = changedOn(page), box = S.scope === "work" && SCOPED.has(page) ? S.work : S.all;
  const list = h("div.chg", {}, keys.map((k) => h("div.chg-r", {}, h("button.chg-n", {onclick: () => { closeMenu(false); land(k); }}, META[k].label),
    h("s", {}, META[k].fmt(home(k))), h("b", {}, META[k].fmt(get(k))),
    h("button.undo", {"aria-label": `还原${META[k].label}`, onclick: (e) => { const r = e.currentTarget.closest(".chg-r"); restore(k); r.remove(); if (!changedOn(page).length) closeMenu(false); }}, ic("undo-2"), "还原"))),
    keys.length > 1 && h("button.btn.sm.all", {onclick: () => {
      const vals = {}; for (const k of keys) if (k in box) { vals[k] = box[k]; delete box[k]; }
      closeMenu(false); undone = {box, vals}; say("这一页已全部还原"); sync(); chBtn.focus();
    }}, "全部还原"));
  menu(chBtn, [], null, {custom: list});
};
scopeBtn.onclick = () => menu(scopeBtn, [{v: "all", text: "所有作品", on: S.scope === "all"}, {v: "work", text: "只管《星瑕》", on: S.scope === "work"}], (v) => { S.scope = v; undone = null; sync(); });

/* ---------------- 搜索 ---------------- */
const q = $("#q"), hits = $("#hits");
let found = [], cur = 0;
function search(t) {
  t = t.trim().toLowerCase();
  const out = [];
  const add = (p, key, name, old, rank) => out.push({p, key, name, old, rank});
  for (const p of Object.values(PAGE)) {
    const w = (p.kw || "").split(" ").find((x) => x.toLowerCase().includes(t));
    if (p.name.toLowerCase().includes(t)) add(p.id, null, p.name, null, 0); else if (w) add(p.id, null, p.name, w, 3);
  }
  for (const [k, m] of Object.entries(META)) {
    const old = m.old.find((x) => x.toLowerCase().includes(t));
    if (m.label.toLowerCase().includes(t)) add(m.page, k, m.label, null, 1);
    else if (old) add(m.page, k, m.label, old, old.toLowerCase() === t ? 0.5 : 2);
  }
  return out.sort((a, b) => a.rank - b.rank).slice(0, 12);
}
const mark = (s, t) => { const i = s.toLowerCase().indexOf(t.toLowerCase()); return i < 0 ? [s] : [s.slice(0, i), h("mark", {}, s.slice(i, i + t.length)), s.slice(i + t.length)]; };
function renderHits() {
  const t = q.value.trim(), on = !!t;
  $("#qx").hidden = !q.value; nav.hidden = on; hits.hidden = !on; q.setAttribute("aria-expanded", on);
  if (!on) return;
  found = search(t); cur = 0;
  hits.replaceChildren(...(found.length ? found.map((f, i) => h("button.hit", {role: "option", id: "hit-" + i, tabindex: -1, onclick: () => take(i)}, tile(f.p), h("span", {}, h("b", {}, ...mark(f.name, t)),
    h("small", {}, ...(f.old ? ["原来叫“", ...mark(f.old, t), "”"] : [f.key ? PAGE[f.p].name : "整页"])))))
    : [h("div.none", {}, `没找到“${t}”`, h("br"), h("button.btn.sm", {onclick: clearQ}, "看全部设置"))]));
  hiHit();
}
function hiHit() { $$(".hit", hits).forEach((b, i) => { b.setAttribute("aria-selected", i === cur); if (i === cur) b.scrollIntoView({block: "nearest"}); }); q.setAttribute("aria-activedescendant", "hit-" + cur); }
function take(i) { cur = i; hiHit(); const f = found[i]; if (f) go(f.p, f.key); }
function clearQ() { q.value = ""; renderHits(); q.focus(); }
q.addEventListener("input", renderHits);
$("#qx").onclick = clearQ;
q.addEventListener("keydown", (e) => {
  if (!q.value) { if (e.key === "ArrowDown") { e.preventDefault(); $("[aria-current=page]", nav)?.focus(); } return; }
  if (e.key === "Escape") { e.preventDefault(); e.stopPropagation(); clearQ(); }
  else if (e.key === "Enter" && !e.isComposing) { e.preventDefault(); take(cur); }
  else if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (found.length) { cur = (cur + (e.key === "ArrowDown" ? 1 : -1) + found.length) % found.length; hiHit(); } }
});

/* ---------------- 窗口 ---------------- */
const win = $("#win");
function shut() { closeMenu(false); win.hidden = true; showKit(false); demoOn(); }
$("#close").onclick = shut;
$("#gear").onclick = () => go(page || "look");
addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !openMenu && !e.defaultPrevented) shut();
  if (e.key === "f" && (e.ctrlKey || e.metaKey) && !win.hidden) { e.preventDefault(); q.focus(); q.select(); }
});
let off = {x: 0, y: 0};
$("#pane").addEventListener("pointerdown", (e) => {
  if (e.button || e.clientY - win.getBoundingClientRect().top > 64 || e.target.closest("button,input,.sld,[data-drag]")) return;
  const s = {x: e.clientX - off.x, y: e.clientY - off.y};
  const mv = (m) => { off = {x: clamp(m.clientX - s.x, -innerWidth / 2, innerWidth / 2), y: clamp(m.clientY - s.y, -40, innerHeight / 2)}; win.style.setProperty("--dx", off.x + "px"); win.style.setProperty("--dy", off.y + "px"); };
  const up = () => { removeEventListener("pointermove", mv); removeEventListener("pointerup", up); };
  addEventListener("pointermove", mv); addEventListener("pointerup", up);
});

/* 稿子的切换条 */
function demoOn() { const now = !$("#kit").hidden ? "controls" : win.hidden ? "" : page; $$(".demo [data-go]").forEach((b) => b.classList.toggle("on", b.dataset.go === now)); }
function showKit(on) { $("#kit").hidden = !on; if (on) { win.hidden = true; buildKit(); } }
function demo(to) {
  if (to === "dark") { set("mode", isDark() ? "浅色" : "深色"); if (!$("#kit").hidden) buildKit(); return; }
  if (to === "controls") { closeMenu(false); showKit(true); demoOn(); return; }
  if (to === "search") { go(page || "look"); q.value = "状态栏"; renderHits(); q.focus(); return; }
  q.value = ""; renderHits(); go(to);
}
$$(".demo [data-go]").forEach((b) => (b.onclick = () => demo(b.dataset.go)));
