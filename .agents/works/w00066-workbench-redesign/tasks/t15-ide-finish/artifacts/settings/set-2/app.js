(() => {
    const $ = (s, r = document) => r.querySelector(s);
    const icon = (name, s = 16) => `<svg width="${s}" height="${s}" viewBox="0 0 24 24" aria-hidden="true">${LUCIDE[name]}</svg>`;
    const el = (html) => { const t = document.createElement("template"); t.innerHTML = html.trim(); return t.content.firstElementChild; };
    const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);
    const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
    const calm = matchMedia("(prefers-reduced-motion: reduce)");
    const EASE = "cubic-bezier(.23, 1, .32, 1)";
    const WORK = "《星瑕》";
    document.querySelectorAll("[data-i]").forEach(n => { n.innerHTML = icon(n.dataset.i, 18); });

    /* ————— 值：所有作品一份，这一部作品一份；和缺省相同就不记 ————— */
    const ITEMS = {};
    for (const [page, p] of Object.entries(PAGES)) for (const g of p.groups) for (const it of g.items) ITEMS[it.id] = Object.assign(it, {page, group: g.title});
    const store = {all: {size: 18, toolbar: true, askmoves: {web: "allow"}}, work: {}};
    let scope = "all";
    let page = "look";
    let syncs = [];

    const base = (id) => scope === "work" ? (store.all[id] ?? ITEMS[id].def) : ITEMS[id].def;
    const get = (id) => scope === "work" ? (store.work[id] ?? base(id)) : (store.all[id] ?? ITEMS[id].def);
    const changed = (id) => store[scope][id] !== undefined;
    function set(id, value) {
        if (same(value, base(id))) delete store[scope][id];
        else store[scope][id] = value;
        if (id === "palette" || id === "appearance") paint(true);
        refresh();
    }
    const refresh = () => { syncs.forEach(f => f()); foot(); };
    const said = (id, v) => {
        const it = ITEMS[id];
        if (it.type === "palette") return PALETTES[v].name;
        if (it.type === "switch") return v ? "打开" : "关闭";
        if (it.options) return it.options.find(o => o.v === v).t;
        if (id === "askmode") return MODES[v].name;
        if (id === "askmoves") return Object.keys(v).length ? Object.entries(v).map(([k, c]) => `${DEEDS.find(d => d.id === k).label}：${COLS[c].name}`).join("，") : "没有挪过";
        if (Array.isArray(v)) return v.length ? v.join("、") : "空";
        return it.unit ? it.unit(v) : String(v);
    };

    const backTo = (id, v) => { const t = said(id, v); return `还原为${/^[\w.]/.test(t) ? " " : ""}${t}`; };

    /* ————— 配色 ————— */
    let painted = "";
    function paint(fade) {
        const mode = get("appearance");
        const isDark = mode === "dark" || (mode === "system" && matchMedia("(prefers-color-scheme: dark)").matches);
        const now = `${get("palette")} ${isDark}`;
        if (painted === now) return; // 没换颜色就不淡入
        painted = now;
        const apply = () => {
            const root = document.documentElement;
            for (const [k, v] of Object.entries(PALETTES[get("palette")][isDark ? "d" : "l"])) if (k !== "dark") root.style.setProperty(`--${k}`, v);
            root.toggleAttribute("data-dark", isDark);
            const night = $("#night");
            if (night) night.setAttribute("aria-pressed", isDark);
        };
        if (fade && document.startViewTransition && !calm.matches) document.startViewTransition(apply).finished.catch(() => {});
        else apply();
    }

    /* ————— 控件 ————— */
    function segment(options, value, onPick, label, fill) {
        const node = el(`<div class="seg${fill ? " seg--fill" : ""}" role="radiogroup" aria-label="${label}"><i class="seg__thumb"></i>${options.map(o => `<button type="button" role="radio" data-v="${o.v}">${o.icon ? icon(o.icon, 15) : ""}<span data-t="${o.t}">${o.t}</span></button>`).join("")}</div>`);
        const thumb = $(".seg__thumb", node);
        const buttons = [...node.querySelectorAll("button")];
        let placed = false;
        node.sync = (v) => {
            buttons.forEach(b => { const on = b.dataset.v === v; b.setAttribute("aria-checked", on); b.tabIndex = on ? 0 : -1; });
            const on = buttons.find(b => b.dataset.v === v);
            const place = () => {
                if (!on.offsetWidth) return;
                if (!placed) thumb.style.transition = "none";
                thumb.style.width = `${on.offsetWidth}px`;
                thumb.style.transform = `translateX(${on.offsetLeft}px)`;
                if (!placed) { void thumb.offsetWidth; thumb.style.transition = ""; placed = true; }
            };
            place();
            if (!placed) requestAnimationFrame(place);
        };
        new ResizeObserver(() => { const on = buttons.find(b => b.getAttribute("aria-checked") === "true"); if (on) { placed = false; node.sync(on.dataset.v); } }).observe(node);
        node.addEventListener("click", e => { const b = e.target.closest("button"); if (b) onPick(b.dataset.v); });
        node.addEventListener("keydown", e => {
            const step = {ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1}[e.key];
            if (!step) return;
            e.preventDefault();
            const at = buttons.findIndex(b => b.getAttribute("aria-checked") === "true");
            const next = buttons[(at + step + buttons.length) % buttons.length];
            onPick(next.dataset.v); next.focus();
        });
        node.sync(value);
        return node;
    }

    function slider(it, value, onMove) {
        const font = it.ends === "font";
        const node = el(`<div class="slider"><span class="slider__end" style="font-size:13px">${font ? "文" : ""}</span><div class="slider__rail" role="slider" tabindex="0" aria-label="${it.label}" aria-valuemin="${it.min}" aria-valuemax="${it.max}"><div class="slider__fill"></div><div class="slider__knob"></div></div><span class="slider__end" style="font-size:18px">${font ? "文" : ""}</span><span class="slider__val"></span></div>`);
        const rail = $(".slider__rail", node);
        let now = value;
        const snap = (v) => Number(clamp(Math.round((v - it.min) / it.step) * it.step + it.min, it.min, it.max).toFixed(2));
        node.sync = (v) => { now = v; rail.style.setProperty("--p", (v - it.min) / (it.max - it.min)); rail.setAttribute("aria-valuenow", v); rail.setAttribute("aria-valuetext", it.unit(v)); $(".slider__val", node).textContent = it.unit(v); };
        const at = (e) => { const r = rail.getBoundingClientRect(); return snap(it.min + clamp((e.clientX - r.left - 11) / (r.width - 22), 0, 1) * (it.max - it.min)); };
        rail.addEventListener("pointerdown", e => { rail.setPointerCapture(e.pointerId); onMove(at(e)); });
        rail.addEventListener("pointermove", e => { if (rail.hasPointerCapture(e.pointerId)) { const v = at(e); if (v !== now) onMove(v); } });
        rail.addEventListener("keydown", e => {
            const to = {ArrowRight: now + it.step, ArrowUp: now + it.step, ArrowLeft: now - it.step, ArrowDown: now - it.step, Home: it.min, End: it.max}[e.key];
            if (to !== undefined) { e.preventDefault(); onMove(snap(to)); }
        });
        node.sync(value);
        return node;
    }

    function toggle(label, value, onFlip) {
        const node = el(`<button type="button" class="switch" role="switch" aria-label="${label}"></button>`);
        node.sync = (v) => node.setAttribute("aria-checked", v);
        node.addEventListener("click", () => onFlip(node.getAttribute("aria-checked") !== "true"));
        node.sync(value);
        return node;
    }

    function stepper(it, value, onStep) {
        const node = el(`<div class="step" role="group" aria-label="${it.label}"><button type="button" aria-label="减少">${icon("minus")}</button><output></output><button type="button" aria-label="增加">${icon("plus")}</button></div>`);
        const [less, more] = node.querySelectorAll("button");
        node.sync = (v) => { node.now = v; $("output", node).textContent = v; less.disabled = v <= it.min; more.disabled = v >= it.max; };
        less.addEventListener("click", () => onStep(node.now - 1));
        more.addEventListener("click", () => onStep(node.now + 1));
        node.sync(value);
        return node;
    }

    function field(it, value, onInput) {
        const node = el(`<input class="input${it.wide ? " input--wide" : ""}" type="text" spellcheck="false" aria-label="${it.label}">`);
        node.sync = (v) => { if (document.activeElement !== node) node.value = v; };
        node.value = value;
        node.addEventListener("input", () => onInput(node.value.trim() || it.def));
        node.addEventListener("blur", () => node.sync(get(it.id)));
        return node;
    }

    function tags(it, value, onEdit) {
        const node = el(`<div class="tags" aria-label="${it.label}"></div>`);
        node.sync = (list) => {
            if (node.list && same(node.list, list)) return;
            node.list = list;
            node.replaceChildren(...list.map(t => {
                const tag = el(`<span class="tag"><span></span><button type="button">${icon("x", 12)}</button></span>`);
                tag.firstElementChild.textContent = t;
                tag.lastElementChild.setAttribute("aria-label", `去掉 ${t}`);
                tag.lastElementChild.addEventListener("click", () => onEdit(node.list.filter(x => x !== t)));
                return tag;
            }));
            const input = el(`<input class="input" type="text" placeholder="再加一个" aria-label="${it.label}，再加一个">`);
            input.addEventListener("keydown", e => {
                const v = input.value.trim();
                if (e.key === "Enter" && v && !e.isComposing && !node.list.includes(v)) { onEdit([...node.list, v]); $("input", node).focus(); }
            });
            node.append(input);
        };
        node.sync(value);
        return node;
    }

    /* 弹出菜单：当前那一项盖在按钮上，手不用挪 */
    let openMenu = null;
    function popup(trigger, options, value, onPick, over = true) {
        closeMenu();
        const menu = el(`<div class="menu" role="menu">${options.map(o => `<button type="button" role="menuitemradio" aria-checked="${o.v === value}" data-v="${o.v}">${o.v === value ? icon("check") : `<i class="blank"></i>`}${o.t}</button>`).join("")}</div>`);
        $("#layer").append(menu);
        trigger.setAttribute("aria-expanded", "true");
        const r = trigger.getBoundingClientRect();
        const m = {w: Math.max(menu.offsetWidth, over ? r.width + 22 : 0), h: menu.offsetHeight};
        const on = $('[aria-checked="true"]', menu) ?? menu.firstElementChild;
        menu.style.minWidth = `${m.w}px`;
        menu.style.left = `${clamp(over ? r.left - 17 : r.right - m.w, 8, innerWidth - m.w - 8)}px`;
        menu.style.top = `${clamp(over ? r.top + r.height / 2 - on.offsetTop - 16 : r.bottom + 6, 8, innerHeight - m.h - 8)}px`;
        menu.style.transformOrigin = over ? `50% ${on.offsetTop + 16}px` : "100% 0";
        on.focus({preventScroll: true});
        openMenu = {menu, trigger, top: r.top};
        menu.addEventListener("click", e => { const b = e.target.closest("button"); if (b) { closeMenu(true); onPick(b.dataset.v); } });
        menu.addEventListener("keydown", e => {
            const step = {ArrowDown: 1, ArrowUp: -1}[e.key];
            if (e.key === "Tab") { e.preventDefault(); closeMenu(true); }
            if (!step) return;
            e.preventDefault();
            const all = [...menu.children];
            all[(all.indexOf(document.activeElement) + step + all.length) % all.length].focus();
        });
    }
    function closeMenu(back) {
        if (!openMenu) return false;
        openMenu.trigger.setAttribute("aria-expanded", "false");
        openMenu.menu.remove();
        if (back) openMenu.trigger.focus({preventScroll: true});
        openMenu = null;
        return true;
    }
    addEventListener("pointerdown", e => { if (openMenu && !openMenu.menu.contains(e.target)) { const own = openMenu.trigger.contains(e.target); closeMenu(); if (own) swallow = true; } }, true);
    let swallow = false;
    addEventListener("click", e => { if (swallow) { swallow = false; e.stopPropagation(); } }, true);

    function picker(it, value, onPick) {
        const node = el(`<button type="button" class="select" aria-haspopup="menu" aria-expanded="false"><span></span>${icon("chevrons-up-down", 15)}</button>`);
        node.sync = (v) => { node.now = v; $("span", node).textContent = it.options.find(o => o.v === v).t; node.setAttribute("aria-label", `${it.label}：${$("span", node).textContent}`); };
        node.addEventListener("click", () => popup(node, it.options, node.now, onPick));
        node.sync(value);
        return node;
    }

    /* ————— 一行 ————— */
    function undo(id, text) {
        const node = el(`<button type="button" class="undo">${icon("undo-2", 13)}<span></span></button>`);
        const sync = () => {
            const on = changed(id);
            node.toggleAttribute("data-off", !on);
            if (on) $("span", node).textContent = text ? text() : (Array.isArray(get(id)) ? "还原" : backTo(id, base(id)));
        };
        node.addEventListener("click", () => { const label = ITEMS[id].label; set(id, base(id)); say(`${label}已还原`); });
        syncs.push(sync); sync();
        return node;
    }
    const FACTORY = {
        seg: (it, v, f) => segment(it.options, v, f, it.label), switch: (it, v, f) => toggle(it.label, v, f),
        slider, stepper, text: field, tags, select: picker,
    };
    function row(it) {
        if (it.type === "path") return trail();
        if (it.type === "link") return el(`<button type="button" class="row" data-id="${it.id}">${it.face ? `<span class="face face--s" style="background:${it.face}">${it.label}</span>` : ""}<span class="row__label">${it.label}</span><span class="row__end link">${it.note ?? ""}${icon("chevron-right")}</span></button>`);
        if (it.type === "add") return el(`<button type="button" class="row row--add">${icon("plus")}${it.label}</button>`);
        const node = el(`<div class="row" data-id="${it.id}"><span class="row__label">${it.label}</span><div class="row__end"></div></div>`);
        const ctl = FACTORY[it.type](it, get(it.id), v => set(it.id, v));
        $(".row__label", node).after(undo(it.id));
        $(".row__end", node).append(ctl);
        syncs.push(() => ctl.sync(get(it.id)));
        if (it.part) {
            node.addEventListener("pointerenter", () => lightPart(it.part, true));
            node.addEventListener("pointerleave", () => lightPart(it.part, false));
        }
        if (!it.when) return node;
        const fold = el(`<div class="fold"><div></div></div>`);
        fold.firstElementChild.append(node);
        const sync = () => fold.classList.toggle("is-open", it.when.slice(1).includes(get(it.when[0])));
        syncs.push(sync); sync();
        return fold;
    }
    function group(g, extra = {}) {
        const items = g.items.filter(it => !it.hidden && (scope === "all" || it.per || !it.label));
        if (!items.some(it => it.label)) return null;
        const node = el(`<section class="group"></section>`);
        if (g.title) {
            const head = el(`<div class="group__head"><h2>${g.title}</h2></div>`);
            if (extra.head) head.append(...extra.head);
            node.append(head);
        }
        const card = el(`<div class="card"></div>`);
        if (extra.top) card.append(extra.top);
        items.forEach((it, n) => { const r = row(it); if (n === 0) (r.matches(".row") ? r : $(".row", r)).classList.add("row--first"); card.append(r); });
        node.append(card);
        return node;
    }

    /* ————— 外观 ————— */
    function dyes() {
        const node = el(`<div class="dyes" role="radiogroup" aria-label="配色" data-id="palette"></div>`);
        for (const [id, p] of Object.entries(PALETTES)) {
            const b = el(`<button type="button" class="dye" role="radio"><span class="dye__desk"><span class="dye__paper"></span></span><span class="dye__name">${p.name}</span></button>`);
            b.dataset.v = id;
            b.addEventListener("click", () => set("palette", id));
            node.append(b);
        }
        node.addEventListener("keydown", e => {
            const step = {ArrowRight: 1, ArrowLeft: -1, ArrowDown: 1, ArrowUp: -1}[e.key];
            if (!step) return;
            e.preventDefault();
            const ids = Object.keys(PALETTES);
            set("palette", ids[(ids.indexOf(get("palette")) + step + ids.length) % ids.length]);
            $('[aria-checked="true"]', node).focus();
        });
        const sync = () => {
            const isDark = document.documentElement.hasAttribute("data-dark");
            for (const b of node.children) {
                const c = PALETTES[b.dataset.v][isDark ? "d" : "l"];
                const on = b.dataset.v === get("palette");
                b.setAttribute("aria-checked", on); b.tabIndex = on ? 0 : -1;
                b.style.cssText = `--g:${c.ground};--p:${c.paper};--k:${c.ink};--a:${c.accent}`;
            }
        };
        syncs.push(sync); sync();
        new MutationObserver(sync).observe(document.documentElement, {attributeFilter: ["data-dark"]});
        return node;
    }

    function sheet() {
        const node = el(`<div class="sheet">
            <div class="sheet__text"><h3>第六章　钟楼没有响</h3>
                <p>雨是七点差五分停的。星瑾把伞收起来，抖了抖，水珠落在石阶上，很快看不见了。她站在钟楼底下，数着街对面的窗户，一扇一扇亮起来。</p>
                <p>“再等五分钟。”她说。</p>
                <p>没有人应她。卖栗子的老头把炉子盖上，推着车往坡下走，轮子压过水洼，路灯碎了一地，又慢慢拼回去。</p>
                <p>七点整，钟没有响。</p></div>
            <div class="sheet__blur"><i></i><i></i><i></i><i></i></div>
            <div class="grip" role="slider" tabindex="0" aria-label="每行字数，拖左边"></div><div class="grip" role="slider" tabindex="0" aria-label="每行字数，拖右边"></div>
            <div class="sheet__say"></div></div>`);
        const text = $(".sheet__text", node), tip = $(".sheet__say", node), grips = [...node.querySelectorAll(".grip")];
        const fonts = {song: "var(--song)", kai: "var(--kai)", hei: "var(--ui)"};
        const it = ITEMS.measure;
        const sync = () => {
            const size = get("size"), box = node.offsetWidth || 720;
            const most = Math.floor((box - 72) / size);
            const chars = Math.min(get("measure"), most);
            const w = chars * size;
            text.style.cssText = `width:${w}px;font-size:${size}px;line-height:${get("leading")};font-family:${fonts[get("font")]}`;
            text.querySelectorAll("p").forEach(p => { p.style.textIndent = get("indent") ? "2em" : "0"; });
            grips[0].style.left = `${(box - w) / 2 - 18}px`;
            grips[1].style.left = `${(box + w) / 2 + 18}px`;
            tip.textContent = `每行 ${get("measure")} 字`;
            grips.forEach(g => { g.setAttribute("aria-valuenow", get("measure")); g.setAttribute("aria-valuemin", it.min); g.setAttribute("aria-valuemax", it.max); });
        };
        grips.forEach((g, side) => {
            const live = (on) => [text, ...grips].forEach(x => x.classList.toggle("is-live", on));
            g.addEventListener("pointerdown", e => { g.setPointerCapture(e.pointerId); live(true); });
            g.addEventListener("pointermove", e => {
                if (!g.hasPointerCapture(e.pointerId)) return;
                const r = node.getBoundingClientRect();
                const half = (side ? 1 : -1) * (e.clientX - r.left - r.width / 2) - 18;
                const v = clamp(Math.round(half * 2 / get("size")), it.min, Math.min(it.max, Math.floor((r.width - 72) / get("size"))));
                if (v !== get("measure")) set("measure", v);
            });
            g.addEventListener("lostpointercapture", () => live(false));
            g.addEventListener("keydown", e => {
                const d = {ArrowRight: side ? 1 : -1, ArrowLeft: side ? -1 : 1, ArrowUp: 1, ArrowDown: -1}[e.key];
                if (d) { e.preventDefault(); set("measure", clamp(get("measure") + d, it.min, it.max)); }
            });
        });
        syncs.push(sync);
        new ResizeObserver(sync).observe(node);
        return node;
    }

    function pageLook(root) {
        const [color, paper, ui] = PAGES.look.groups;
        const sec = el(`<section class="group"><div class="group__head"><h2>配色</h2></div></section>`);
        const head = $(".group__head", sec);
        head.append(undo("palette"));
        if (scope === "all") {
            const mode = segment(ITEMS.appearance.options, get("appearance"), v => set("appearance", v), "明暗");
            syncs.push(() => mode.sync(get("appearance")));
            const wrap = el(`<div class="swap" data-id="appearance" style="position:relative"></div>`);
            wrap.append(mode);
            head.append(el(`<span class="gap"></span>`), undo("appearance"), wrap);
        }
        sec.append(dyes());
        root.append(sec, group(paper, {top: sheet()}));
        const last = group(ui);
        if (last) root.append(last);
        void color;
    }

    /* ————— 写作与编辑 ————— */
    let mini = null;
    function lightPart(part, on) {
        if (mini) mini.querySelectorAll(`[data-part="${part}"]`).forEach(n => n.classList.toggle("is-lit", on));
    }
    function editorPicture() {
        const tab = (t, cls = "", part = "tabs") => `<div class="mini__tab ${cls}" data-part="${part}">${icon("file-text", 13)}${t}</div>`;
        const node = el(`<div class="mini"><div class="mini__win">
            <div class="mini__tabs">${tab("暗流初动")}${tab("钟楼没有响", "is-on")}${tab("星瑾")}${tab("第二卷大纲")}${tab("旧账本里的名字")}${tab("第三份合同", "is-peek", "peek")}</div>
            <div class="mini__paper"><div class="mini__crumbs" data-part="crumbs">第二卷 穹顶之下${icon("chevron-right", 12)}钟楼没有响</div>
                <div class="mini__words"><b>钟楼没有响</b><p>雨是七点差五分停的。星瑾把伞收起来，抖了抖，水珠落在石阶上，很快看不见了。她站在钟楼底下，数着街对面的窗户。</p><p>“再等五分钟。”她说。</p></div></div>
            <div class="mini__slot" data-slot="full"></div><div class="mini__slot" data-slot="merged"></div><div class="mini__slot" data-slot="bottom"></div>
            <div class="mini__bar" data-part="bar" title="拖到别处">${["bold", "quote", "heading", "list", "link", "image"].map(n => `<span>${icon(n, 15)}</span>`).join("")}</div>
        </div></div>`);
        const win = $(".mini__win", node), bar = $(".mini__bar", node), words = $(".mini__words", node);
        const spots = () => {
            const W = win.clientWidth, H = win.clientHeight, bw = bar.offsetWidth, top = get("wrap") ? 70 : 38;
            return {full: [12, top + (get("crumbs") ? 36 : 6)], merged: [W - bw - 12, top + 4], bottom: [(W - bw) / 2, H - 46]};
        };
        const sync = () => {
            const on = get("toolbar"), place = get("barplace"), s = spots();
            node.classList.toggle("is-wrap", get("wrap"));
            node.classList.toggle("is-peek", get("preview"));
            $(".mini__crumbs", node).style.opacity = get("crumbs") ? 1 : 0;
            bar.style.opacity = on ? 1 : 0;
            bar.style.pointerEvents = on ? "" : "none";
            bar.style.transform = `translate(${s[place][0]}px, ${s[place][1]}px)`;
            bar.classList.toggle("is-float", place === "bottom");
            for (const slot of node.querySelectorAll(".mini__slot")) {
                const [x, y] = s[slot.dataset.slot];
                slot.style.cssText = `left:${x}px;top:${y}px;width:${bar.offsetWidth}px`;
            }
            const head = get("crumbs") || (on && place === "merged");
            words.style.transform = `translateY(${(head ? 0 : -32) + (on && place === "full" ? 36 : 0)}px)`;
        };
        let hold = null;
        bar.addEventListener("pointerdown", e => {
            bar.setPointerCapture(e.pointerId);
            const r = bar.getBoundingClientRect();
            hold = {dx: e.clientX - r.left, dy: e.clientY - r.top, to: get("barplace")};
            bar.classList.add("is-held"); node.classList.add("is-dragging");
        });
        bar.addEventListener("pointermove", e => {
            if (!hold) return;
            const w = win.getBoundingClientRect();
            const x = e.clientX - w.left - hold.dx, y = e.clientY - w.top - hold.dy;
            bar.style.transform = `translate(${x}px, ${y}px)`;
            const s = spots();
            hold.to = Object.keys(s).sort((a, b) => Math.hypot(s[a][0] - x, (s[a][1] - y) * 2) - Math.hypot(s[b][0] - x, (s[b][1] - y) * 2))[0];
            node.querySelectorAll(".mini__slot").forEach(n => n.classList.toggle("is-near", n.dataset.slot === hold.to));
        });
        bar.addEventListener("lostpointercapture", () => {
            const to = hold.to; hold = null;
            bar.classList.remove("is-held"); node.classList.remove("is-dragging");
            node.querySelectorAll(".mini__slot").forEach(n => n.classList.remove("is-near"));
            set("barplace", to);
        });
        syncs.push(sync);
        new ResizeObserver(sync).observe(node);
        mini = node;
        return node;
    }
    function trail() {
        const node = el(`<div class="trail" aria-label="新图片会存到"></div>`);
        const sync = () => {
            const dir = get("imgdir"), esc = (t) => t.replace(/[<&]/g, c => ({"<": "&lt;", "&": "&amp;"}[c]));
            const f = (t, isNew) => `<span class="${isNew ? "is-new" : ""}">${icon("folder", 15)}${esc(t)}</span>`;
            const parts = {folder: [f("星瑕"), f(dir, true)], root: [f("星瑕")], same: [f("星瑕"), f("第二卷 穹顶之下")], sibling: [f("星瑕"), f("第二卷 穹顶之下"), f(dir, true)]}[get("imgplace")];
            node.innerHTML = [...parts, `<span>${icon("image", 15)}钟楼草图.png</span>`].join(icon("chevron-right", 13));
        };
        syncs.push(sync); sync();
        return node;
    }
    function pageWrite(root) {
        PAGES.write.groups.forEach((g, n) => { const s = group(g, n === 0 ? {top: editorPicture()} : {}); if (s) root.append(s); });
    }

    /* ————— 动手前先问 ————— */
    const COLS = {allow: {name: "直接做", icon: "check", c: "#4c8058"}, ask: {name: "先问我", icon: "shield-question", c: "#44709a"}, deny: {name: "不许做", icon: "x", c: "#9a5a50"}};
    COLS.ask.glyph = `<b style="font:700 13px/20px var(--ui)">?</b>`;
    const STORY = {
        read: {ask: ["想翻一下《旧账本里的名字》。", "", "别看", "让它看"], allow: ["看完了《旧账本里的名字》，沈家那笔账在第 12 段。", "看了 1 篇"], deny: "我看不到稿子，把那一段贴给我吧。"},
        draft: {ask: ["想在自己的草稿本里记一笔。", "", "不用记", "记下"], allow: ["先在草稿本里列了三种写法，挑一个？", "记了 1 页"], deny: "我不留草稿，三种写法都写在这里了。"},
        web: {ask: ["想上网查一查。", "老式机械钟 停摆 原因", "不用查", "让它查"], allow: ["查到了：钟停多半是发条没上，或者擒纵轮卡住。", "看了 3 个网页"], deny: "我上不了网，按我知道的写：多半是发条没上。"},
        edit: {ask: ["想改《钟楼没有响》第三段。", "<s>没有人应她。</s><ins>没有人应她，钟楼的脚手架还没拆。</ins>", "先不改", "改"], allow: ["《钟楼没有响》第三段加了半句。", "改了 1 处", "撤回"], deny: "我不动正文。这句你看着加：钟楼的脚手架还没拆。"},
        create: {ask: ["想在第二卷末尾新建一章。", "第七章　她站在天桥下面", "不建", "新建"], allow: ["第七章建好了，放在第二卷末尾。", "新建了 1 章", "撤回"], deny: "我不能新建章节。第七章的开头先写在这里，你来建。"},
        canon: {ask: ["想在设定里补一条。", "钟楼<ins>　七年前停摆，一直没修</ins>", "不补", "补上"], allow: ["“钟楼”的设定补好了：七年前停摆，一直没修。", "补了 1 条", "撤回"], deny: "我不动设定。记得给“钟楼”补一条：七年前停摆。"},
        cmd: {ask: ["想运行一条命令。", "<code>git commit -m \"第六章改完\"</code>", "不运行", "运行"], allow: ["第六章提交好了。", "运行了 1 条命令"], deny: "我不能运行命令，提交要你自己来。"},
        del: {ask: ["想删掉一个文件。", "草稿/钟楼 旧版.md", "留着", "删掉"], allow: ["旧版的钟楼删掉了。", "删了 1 个文件", "放回来"], deny: "我不能删文件。草稿里那份旧版，你看着处理。"},
        self: {ask: ["想把正文字号改成 19。", "正文字号　<s>18</s> <ins>19</ins>", "不改", "改"]},
    };
    let picked = "edit";
    const homeOf = (d) => d.locked ? "ask" : MODES[get("askmode")].allow.includes(d.id) ? "allow" : "ask";
    const placeOf = (d) => d.locked ? "ask" : (get("askmoves")[d.id] ?? homeOf(d));
    const weighs = (d) => placeOf(d) === "ask" && !get("askmoves")[d.id] && MODES[get("askmode")].weigh?.includes(d.id);
    function move(d, to) {
        const moves = {...get("askmoves")};
        delete moves[d.id];
        if (to !== homeOf(d)) moves[d.id] = to;
        set("askmoves", Object.fromEntries(Object.entries(moves).sort()));
        say(`${d.label}：${COLS[to].name}`);
    }
    /* 作品里只能管得更严：别人给的作品不能替你放行 */
    const shut = (d, to) => scope === "work" && to === "allow" && (store.all.askmoves?.[d.id] ?? homeOf(d)) !== "allow";

    function board() {
        const node = el(`<div class="board" data-id="askmode"></div>`);
        const modes = segment(Object.entries(MODES).map(([v, m]) => ({v, t: m.name})), get("askmode"), v => set("askmode", v), "AI 能自己做到哪一步", true);
        const cols = el(`<div class="board__cols" style="margin-top:12px">${Object.entries(COLS).map(([k, c]) => `<div class="col" data-col="${k}"><h3><i style="--c:${c.c}">${c.glyph ?? icon(c.icon, 12)}</i>${c.name}<small></small></h3><p class="col__none">拖到这里</p></div>`).join("")}</div>`);
        node.append(modes, cols);
        const chips = {};
        for (const d of DEEDS) {
            const b = el(`<button type="button" class="deed" data-deed="${d.id}">${icon(d.icon)}${d.label}</button>`);
            chips[d.id] = b;
            hook(b, d);
        }
        let first = true;
        let from = null;
        const sync = () => {
            const was = from ?? Object.fromEntries(DEEDS.map(d => [d.id, chips[d.id].isConnected ? chips[d.id].getBoundingClientRect() : null]));
            from = null;
            modes.sync(get("askmode"));
            for (const [k] of Object.entries(COLS)) {
                const col = $(`[data-col="${k}"]`, cols);
                const list = DEEDS.filter(d => placeOf(d) === k);
                $("small", col).textContent = list.length || "";
                $(".col__none", col).hidden = list.length > 0;
                for (const d of list) {
                    const b = chips[d.id];
                    b.querySelectorAll("small").forEach(s => s.remove());
                    if (d.locked) b.append(el(`<small>${icon("lock", 13)}</small>`));
                    if (weighs(d)) b.append(el(`<small>拿不准才问</small>`));
                    b.classList.toggle("is-mine", !!store[scope].askmoves?.[d.id]);
                    b.setAttribute("aria-pressed", d.id === picked);
                    if (b.parentElement !== col || col.children[list.indexOf(d) + 1] !== b) col.insertBefore(b, col.children[list.indexOf(d) + 1] ?? null);
                }
            }
            if (!first && !calm.matches) for (const d of DEEDS) {
                const a = was[d.id], b = chips[d.id].getBoundingClientRect();
                if (a && (Math.abs(a.left - b.left) > 1 || Math.abs(a.top - b.top) > 1)) chips[d.id].animate([{transform: `translate(${a.left - b.left}px, ${a.top - b.top}px)`, zIndex: 3}, {transform: "none", zIndex: 3}], {duration: 380, easing: EASE});
            }
            first = false;
        };
        function hook(b, d) {
            let hold = null;
            const over = (e) => document.elementFromPoint(e.clientX, e.clientY)?.closest(".col")?.dataset.col;
            b.addEventListener("pointerdown", e => { if (e.button === 0) { picked = d.id; refresh(); if (!d.locked) { hold = {x: e.clientX, y: e.clientY}; b.setPointerCapture(e.pointerId); } } });
            b.addEventListener("pointermove", e => {
                if (!hold) return;
                const dx = e.clientX - hold.x, dy = e.clientY - hold.y;
                if (!hold.on && Math.hypot(dx, dy) < 5) return;
                if (!hold.on) { hold.on = true; b.classList.add("is-held"); cols.querySelectorAll(".col").forEach(c => c.classList.toggle("is-shut", shut(d, c.dataset.col))); }
                b.style.transform = `translate(${dx}px, ${dy}px)`;
                hold.to = over(e);
                if (hold.to && shut(d, hold.to)) hold.to = undefined;
                cols.querySelectorAll(".col").forEach(c => c.classList.toggle("is-over", c.dataset.col === hold.to));
            });
            b.addEventListener("lostpointercapture", () => {
                const h = hold; hold = null;
                if (!h?.on) return;
                from = Object.fromEntries(DEEDS.map(x => [x.id, chips[x.id].getBoundingClientRect()]));
                b.classList.remove("is-held"); b.style.transform = "";
                cols.querySelectorAll(".col").forEach(c => c.classList.remove("is-over", "is-shut"));
                if (h.to) move(d, h.to); else refresh();
            });
            b.addEventListener("click", () => { picked = d.id; refresh(); });
            b.addEventListener("keydown", e => {
                const step = {ArrowRight: 1, ArrowLeft: -1}[e.key];
                if (!step || d.locked) return;
                e.preventDefault();
                const keys = Object.keys(COLS), to = keys[keys.indexOf(placeOf(d)) + step];
                if (to && !shut(d, to)) { picked = d.id; move(d, to); b.focus(); }
            });
        }
        syncs.push(sync); sync();
        return node;
    }

    function act() {
        const node = el(`<div class="card act"><div class="act__head"><strong></strong></div><div class="act__stage"></div></div>`);
        let key = "";
        const sync = () => {
            const d = DEEDS.find(x => x.id === picked), at = placeOf(d), s = STORY[d.id];
            if (key === `${d.id} ${at} ${scope}`) return;
            const fresh = key === "";
            const keep = key.startsWith(`${d.id} `);
            key = `${d.id} ${at} ${scope}`;
            $("strong", node).textContent = d.label;
            if (!keep) {
                $(".seg, .was", node)?.remove();
                $(".act__head", node).append(d.locked ? el(`<span class="was" style="margin-left:auto;line-height:34px;padding-right:6px">这件事总会先问你</span>`) : segment(Object.entries(COLS).map(([v, c]) => ({v, t: c.name})), at, v => move(d, v), `${d.label}时`));
            } else $(".seg", node)?.sync(at);
            node.querySelectorAll(".seg button").forEach(b => { b.disabled = shut(d, b.dataset.v); });
            const body = at === "ask"
                ? `<p class="bubble__say">${s.ask[0]}</p><div class="ticket">${s.ask[1] ? `<div class="ticket__body">${s.ask[1]}</div>` : ""}<div class="ticket__foot" ${s.ask[1] ? "" : `style="margin-top:0;justify-content:flex-start"`}><span class="btn btn--s">${s.ask[2]}</span><span class="btn btn--s btn--main">${s.ask[3]}</span></div></div>`
                : at === "allow"
                    ? `<p class="bubble__say">${s.allow[0]}</p><div class="done${s.allow[2] ? "" : " done--plain"}">${icon("check", 15)}${s.allow[1]}${s.allow[2] ? `<span class="btn btn--s btn--bare">${s.allow[2]}</span>` : ""}</div>`
                    : `<p class="bubble__say">${s.deny}</p>`;
            const stage = $(".act__stage", node);
            stage.innerHTML = `<div class="face" aria-hidden="true">墨</div><div class="bubble">${body}</div>`;
            if (!fresh && !calm.matches) $(".bubble", stage).animate([{opacity: 0, transform: "translateY(6px)"}, {opacity: 1, transform: "none"}], {duration: 240, easing: EASE});
        };
        syncs.push(sync); sync();
        return node;
    }
    function pageAsk(root) {
        const sec = el(`<section class="group"><div class="group__head"><h2>${PAGES.ask.groups[0].title}</h2></div></section>`);
        $(".group__head", sec).append(undo("askmode"), undo("askmoves", () => `还原挪过的 ${Object.keys(store[scope].askmoves ?? {}).length} 件`));
        sec.append(board(), act());
        root.append(sec);
        const rest = group(PAGES.ask.groups[1]);
        if (rest) root.append(rest);
    }

    /* ————— 改过的 ————— */
    const rank = NAV.flat().flatMap(n => PAGES[n.id].groups.flatMap(g => g.items.map(it => it.id)));
    const changes = () => ["all", "work"].flatMap(s => Object.keys(store[s]).sort((a, b) => rank.indexOf(a) - rank.indexOf(b)).map(id => ({s, id})));
    function pageChanged(root) {
        const build = () => {
            const list = changes();
            root.replaceChildren();
            if (!list.length) { root.append(el(`<p class="empty">都是原来的样子</p>`)); return; }
            for (const s of ["all", "work"]) {
                const mine = list.filter(x => x.s === s);
                if (!mine.length) continue;
                const sec = el(`<section class="group"><div class="group__head"><h2>${s === "all" ? "所有作品" : `只在${WORK}`}</h2><span class="gap"></span><button type="button" class="btn btn--s">全部还原</button></div><div class="card"></div></section>`);
                $(".btn", sec).addEventListener("click", () => { store[s] = {}; paint(true); build(); foot(); say("全部还原了"); });
                mine.forEach(({id}, n) => {
                    const it = ITEMS[id], was = s === "work" ? (store.all[id] ?? it.def) : it.def;
                    const nav = NAV.flat().find(x => x.id === it.page);
                    const r = el(`<div class="row${n ? "" : " row--first"}"><span class="tile tile--s" style="--tile:${nav.c}"><svg viewBox="0 0 24 24">${GLYPHS[nav.id]}</svg></span><button type="button" class="row__label link" style="color:inherit">${it.label}</button><span class="row__end"><span class="was"></span><button type="button" class="undo"></button></span></div>`);
                    $(".was", r).textContent = said(id, store[s][id]);
                    $(".undo", r).innerHTML = `${icon("undo-2", 13)}${id === "askmoves" || Array.isArray(was) ? "还原" : backTo(id, was)}`;
                    $(".undo", r).addEventListener("click", () => { delete store[s][id]; paint(true); build(); foot(); say(`${it.label}已还原`); });
                    $(".row__label", r).addEventListener("click", () => { scope = s; goTo(it.page, id); });
                    $(".card", sec).append(r);
                });
                root.append(sec);
            }
        };
        build();
    }

    /* ————— 目录 ————— */
    const tile = (n, small) => `<span class="tile${small ? " tile--s" : ""}" style="--tile:${n.c}"><svg viewBox="0 0 24 24" aria-hidden="true">${GLYPHS[n.id]}</svg></span>`;
    const nav = $("#nav"), pick = el(`<i class="nav__pick"></i>`);
    nav.append(pick, ...NAV.map(g => { const box = el(`<div class="nav__group"></div>`); g.forEach(n => { const b = el(`<button type="button" class="item" data-page="${n.id}">${tile(n)}<span class="item__name">${n.name}</span></button>`); b.addEventListener("click", () => show(n.id)); box.append(b); }); return box; }));
    nav.addEventListener("keydown", e => {
        const step = {ArrowDown: 1, ArrowUp: -1}[e.key];
        if (!step) return;
        e.preventDefault();
        const all = [...nav.querySelectorAll(".item")], to = all[clamp(all.indexOf(document.activeElement) + step, 0, all.length - 1)];
        to.focus(); show(to.dataset.page);
    });
    function foot() {
        const n = changes().length, box = $("#foot");
        if (!n && page !== "changed") { box.replaceChildren(); return; }
        if (!box.firstChild) { const b = el(`<button type="button" class="item item--foot"><span class="item__icon">${icon("undo-2")}</span><span class="item__name"></span></button>`); b.addEventListener("click", () => show("changed")); box.append(b); }
        $(".item__name", box).textContent = n ? `改过 ${n} 处` : "都没改过";
        box.firstChild.toggleAttribute("aria-current", false);
        if (page === "changed") box.firstChild.setAttribute("aria-current", "page");
    }
    function scopeButton() {
        const box = $("#scope");
        box.replaceChildren();
        if (!PAGES[page]?.per) return;
        const name = {all: "所有作品", work: WORK};
        const b = el(`<button type="button" class="select select--soft" aria-haspopup="menu" aria-expanded="false" aria-label="改动用在：${name[scope]}"><em>用在</em><strong>${name[scope]}</strong>${icon("chevrons-up-down", 15)}</button>`);
        b.addEventListener("click", () => popup(b, [{v: "all", t: name.all}, {v: "work", t: `只有${WORK}`}], scope, v => { if (v !== scope) { scope = v; paint(true); show(page, {stay: true}); $("#scope button").focus(); } }, false));
        box.append(b);
    }

    const order = [...NAV.flat().map(n => n.id), "changed"];
    function show(id, {stay, quiet} = {}) {
        const dir = Math.sign(order.indexOf(id) - order.indexOf(page)) || 0;
        const moved = id !== page;
        page = id; syncs = []; mini = null;
        if (!PAGES[id]?.per && scope === "work") { scope = "all"; paint(); }
        const root = $("#page"), scroll = $("#scroll"), keep = scroll.scrollTop;
        root.replaceChildren();
        $("#title").textContent = id === "changed" ? "改过的" : NAV.flat().find(n => n.id === id).name;
        ({look: pageLook, write: pageWrite, ask: pageAsk, changed: pageChanged}[id] ?? (r => PAGES[id].groups.forEach(g => { const s = group(g); if (s) r.append(s); })))(root);
        scopeButton(); foot();
        scroll.scrollTop = stay ? keep : 0;
        nav.querySelectorAll(".item").forEach(b => { const on = b.dataset.page === id; on ? b.setAttribute("aria-current", "page") : b.removeAttribute("aria-current"); b.tabIndex = on || (id === "changed" && b.dataset.page === "look") ? 0 : -1; });
        const on = $('[aria-current="page"]', nav);
        if (quiet) pick.style.transition = "none";
        pick.style.opacity = on ? 1 : 0;
        if (on) pick.style.transform = `translateY(${on.offsetTop}px)`;
        if (quiet) { void pick.offsetWidth; pick.style.transition = ""; }
        else if (moved && !calm.matches) root.animate([{opacity: 0, transform: `translateY(${dir * 8}px)`}, {opacity: 1, transform: "none"}], {duration: 260, easing: EASE});
        $("#shots")?.sync();
    }
    $("#scroll").addEventListener("scroll", () => { $(".main").classList.toggle("is-scrolled", $("#scroll").scrollTop > 2); if (openMenu && Math.abs(openMenu.trigger.getBoundingClientRect().top - openMenu.top) > 2) closeMenu(); }, {passive: true});

    function goTo(id, item) {
        show(id);
        if (!item) return;
        let node = $(`[data-id="${item}"]`, $("#page"));
        if (node?.closest(".fold:not(.is-open)")) node = $(`[data-id="${ITEMS[item].when[0]}"]`, $("#page"));
        if (!node) return;
        node.scrollIntoView({block: "center", behavior: "instant"});
        node.classList.remove("is-lit"); void node.offsetWidth; node.classList.add("is-lit");
        node.addEventListener("animationend", () => node.classList.remove("is-lit"), {once: true});
    }

    /* ————— 搜索：现在的名字、以前的名字、大家会怎么叫 ————— */
    const find = $("#find"), hits = $("#hits"), clear = $(".find__clear");
    let found = [], at = 0;
    const INDEX = [
        ...NAV.flat().map(n => ({page: n.id, name: n.name, old: [], words: "", rank: 1})),
        ...Object.values(ITEMS).filter(it => it.label && !it.hidden && it.type !== "add").map(it => ({page: it.page, id: it.id, name: it.find ?? it.label, old: it.old ?? [], words: it.words ?? "", rank: 0})),
    ];
    function search() {
        const q = find.value.trim().toLowerCase();
        clear.hidden = !find.value;
        nav.hidden = !!q; hits.hidden = !q;
        find.setAttribute("aria-expanded", !!q);
        if (!q) { found = []; return; }
        found = INDEX.map(x => {
            const name = x.name.toLowerCase(), old = x.old.find(o => o.toLowerCase().includes(q));
            const score = name.startsWith(q) ? 8 : name.includes(q) ? 6 : old ? 4 : x.words.toLowerCase().includes(q) ? 2 : 0;
            return {...x, score: score && score + x.rank, was: name.includes(q) ? "" : old};
        }).filter(x => x.score).sort((a, b) => b.score - a.score);
        at = 0;
        draw(q);
    }
    function draw(q) {
        if (!found.length) {
            hits.replaceChildren(el(`<div class="hits__none"><p>没有叫这个的设置</p><p></p></div>`));
            for (const t of ["字号", "自动保存", "密钥", "代理"]) { const b = el(`<button type="button" class="btn btn--s">${t}</button>`); b.addEventListener("click", () => { find.value = t; search(); find.focus(); }); $("p:last-child", hits).append(b); }
            return;
        }
        const mark = (t) => { const n = t.toLowerCase().indexOf(q); return n < 0 ? t : `${t.slice(0, n)}<mark>${t.slice(n, n + q.length)}</mark>${t.slice(n + q.length)}`; };
        hits.replaceChildren(...found.map((x, n) => {
            const home = NAV.flat().find(v => v.id === x.page), part = x.id && ITEMS[x.id].group;
            const where = x.was ? `以前叫“${mark(x.was)}”` : x.id ? `${home.name}${part && part !== x.name ? `，${part}` : ""}` : "整页";
            const b = el(`<button type="button" class="hit" role="option" id="hit${n}" tabindex="-1">${tile(home)}<span class="hit__text"><span class="hit__name">${mark(x.name)}</span><span class="hit__where">${where}</span></span></button>`);
            b.addEventListener("click", () => { at = n; choose(); });
            return b;
        }));
        aim();
    }
    const aim = () => { [...hits.querySelectorAll(".hit")].forEach((h, n) => { h.setAttribute("aria-selected", n === at); if (n === at) h.scrollIntoView({block: "nearest"}); }); find.setAttribute("aria-activedescendant", `hit${at}`); };
    const choose = () => { const x = found[at]; if (x) { aim(); goTo(x.page, x.id); } };
    find.addEventListener("input", search);
    find.addEventListener("keydown", e => {
        if (e.isComposing) return;
        if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); if (found.length) { at = (at + (e.key === "ArrowDown" ? 1 : -1) + found.length) % found.length; aim(); } }
        if (e.key === "Enter") choose();
    });
    clear.addEventListener("click", () => { find.value = ""; search(); find.focus(); });

    /* ————— 开合 ————— */
    const win = $("#window"), kit = $("#kit");
    function open(on) {
        const g = $("#gear").getBoundingClientRect(), w = {left: (innerWidth - win.offsetWidth) / 2, top: (innerHeight - win.offsetHeight) / 2 - 2};
        win.style.setProperty("--ox", `${g.left + 16 - w.left}px`); win.style.setProperty("--oy", `${g.top + 16 - w.top}px`);
        document.body.classList.toggle("is-closed", !on);
        $("#bench").inert = on;
        if (on) $("#title").focus({preventScroll: true}); else $("#gear").focus({preventScroll: true});
    }
    $("#close").addEventListener("click", () => open(false));
    $("#gear").addEventListener("click", () => { stage("look"); });
    $("#scrim").addEventListener("click", () => open(false));
    addEventListener("keydown", e => {
        const shut = document.body.classList.contains("is-closed");
        if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === "f" && !shut && kit.hidden) { e.preventDefault(); find.focus(); find.select(); }
        if (e.key === "Escape" && !e.isComposing) { if (closeMenu(true)) return; if (find.value) { find.value = ""; search(); return; } if (kit.hidden && !shut) open(false); }
    });
    let sayTimer;
    function say(t) { clearTimeout(sayTimer); $("#say").textContent = ""; sayTimer = setTimeout(() => { $("#say").textContent = t; }, 30); }

    /* ————— 控件一屏 ————— */
    function buildKit() {
        const states = ["", "is-hover", "is-focus", "is-press", "is-off"];
        const S = (f) => states.map(f);
        const opts = [{v: "a", t: "宋体"}, {v: "b", t: "楷体"}];
        const rows = [
            ["主按钮", S(s => `<span class="btn btn--main ${s}">加上</span>`)],
            ["按钮", S(s => `<span class="btn ${s}">先不改</span>`)],
            ["文字按钮", S(s => `<span class="btn btn--bare ${s}">查看全部</span>`)],
            ["危险按钮", S(s => `<span class="btn btn--bad ${s}">删掉</span>`)],
            ["输入框", S((s, n) => `<input class="input ${s}" value="${n === 3 ? "插图/第二卷" : "插图"}" aria-label="输入框" ${s === "is-off" ? "disabled" : ""}>`)],
            ["下拉", S(s => `<span class="select ${s}">简体中文${icon("chevrons-up-down", 15)}</span>`)],
            ["分段", S(s => `<div class="seg ${s === "is-off" ? s : ""}"><i class="seg__thumb" style="width:56px;transform:translateX(2px)"></i>${opts.map((o, n) => `<button type="button" tabindex="-1" aria-checked="${n === 0}" class="${n === 1 && s !== "is-off" ? s : ""}"><span data-t="${o.t}">${o.t}</span></button>`).join("")}</div>`)],
            ["开关", S(s => `<span style="display:flex;gap:14px"><button type="button" tabindex="-1" class="switch ${s}" aria-checked="true" aria-label="开"></button><button type="button" tabindex="-1" class="switch ${s}" aria-checked="false" aria-label="关"></button></span>`)],
            ["滑块", S(s => `<div class="slider__rail ${s}" style="--p:.45"><div class="slider__fill"></div><div class="slider__knob"></div></div>`)],
            ["加减", S(s => `<div class="step ${s === "is-off" ? s : ""}"><button type="button" tabindex="-1">${icon("minus")}</button><output>4</output><button type="button" tabindex="-1" class="${s === "is-off" ? "" : s}">${icon("plus")}</button></div>`)],
        ];
        kit.innerHTML = `<h1>控件</h1><div class="kit__grid"><span class="kit__top"></span>${["常态", "悬停", "聚焦", "按下", "停用"].map(t => `<span class="kit__top">${t}</span>`).join("")}
            ${rows.map(([n, cells]) => `<span class="kit__name">${n}</span>${cells.map(c => `<span>${c}</span>`).join("")}`).join("")}</div>
            <div class="kit__menus"><div class="menu menu--still"><button type="button" tabindex="-1">${icon("check")}离开这一篇时</button><button type="button" tabindex="-1" class="is-hover"><i class="blank"></i>停笔以后</button><button type="button" tabindex="-1"><i class="blank"></i>切到别的程序时</button><button type="button" tabindex="-1" class="is-off"><i class="blank"></i>不自动保存</button></div>
            <div style="display:flex;flex-direction:column;gap:12px;align-items:flex-start;padding-top:4px"><span style="display:flex;gap:10px;align-items:center"><button type="button" class="btn btn--main btn--s">小 28</button><button type="button" class="btn btn--main">中 34</button><button type="button" class="btn btn--main btn--l">大 42</button></span><span style="display:flex;gap:10px;align-items:center" id="kitlive"></span></div>
            <div class="fam">${[["小控件", 28, 8], ["控件", 34, 10], ["大控件", 42, 12], ["菜单", 56, 14], ["卡片", 72, 16], ["窗口", 96, 22]].map(([n, h, r]) => `<div><i style="--fh:${h}px;--fr:${r}px"></i><b>${r}</b>${n}</div>`).join("")}</div></div>`;
        const live = {v: "a", s: true};
        const a = segment(opts, live.v, v => a.sync(v), "试一试"), b = toggle("试一试", true, v => b.sync(v));
        $("#kitlive").append(a, b);
    }

    /* ————— 评审用的切换条 ————— */
    let scene = "look";
    function stage(id) {
        scene = id;
        kit.hidden = id !== "kit"; win.hidden = id === "kit";
        if (id === "kit") { document.body.classList.remove("is-closed"); if (!kit.firstChild) buildKit(); }
        else if (id === "find") { open(true); find.value = "Profile"; search(); choose(); find.focus(); }
        else { find.value = ""; search(); open(true); show(id); }
        $("#shots").sync();
    }
    const shots = el(`<div id="shots" class="shots" role="toolbar" aria-label="评审切换">${[["look", "外观"], ["write", "写作与编辑"], ["ask", "动手前先问"], ["kit", "控件"], ["find", "搜 Profile"]].map(([v, t]) => `<button type="button" data-v="${v}">${t}</button>`).join("")}<button type="button" id="night">深色</button></div>`);
    shots.sync = () => shots.querySelectorAll("[data-v]").forEach(b => b.setAttribute("aria-pressed", b.dataset.v === scene && (scene === "kit" || scene === "find" || scene === page)));
    shots.addEventListener("click", e => { const b = e.target.closest("[data-v]"); if (b) stage(b.dataset.v); });
    document.body.append(shots);
    $("#night").addEventListener("click", () => { const s = scope; scope = "all"; set("appearance", document.documentElement.hasAttribute("data-dark") ? "light" : "dark"); scope = s; });

    paint();
    show("look", {quiet: true});
    open(true);
    const start = location.hash.slice(1);
    if (start && (PAGES[start] || start === "kit" || start === "find")) stage(start);
})();
