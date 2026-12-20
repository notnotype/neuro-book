/*
 * 排版：只认数据，不认得任何一个名字。
 *
 * 1. rank：谁更要紧。没有现成的数据，用种类、先后、关系条数算一个分，分最高的当主峰。
 * 2. plan：草稿那一屏。主峰占左边，其余按分数往几栏里装；先试大字，装不下再缩，
 *    缩到底还装不下就把地图往右接一页。字的大小全部真量过，所以不会叠也不会截。
 * 3. scatter：写进书里以后只剩名字，围着主峰散开，有关系的靠近，再把叠着的推开。
 * 4. road：大纲那条路。从按钮出来，绕开名字，尽量走低处，走到图的右边去。
 */
const Layout = (() => {
    const KIND = {人物: 3, 组织: 1.6, 世界观: 1.4, 地点: 1};
    const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
    /* 汉字算一个字宽，拉丁字母与间隔号算半个 */
    const len = (s) => [...s].reduce((n, c) => n + (/[ -~·]/.test(c) ? .56 : 1), 0);

    function rank(items) {
        const deg = new Map(items.map((e) => [e.id, 0]));
        for (const e of items) for (const [to] of e.rel) if (deg.has(to)) { deg.set(e.id, deg.get(e.id) + 1); deg.set(to, deg.get(to) + 1); }
        const s = items.map((e, i) => ({id: e.id, e, i, s: (KIND[e.kind] ?? 1) + Math.min(4, deg.get(e.id)) * 1.1 + 2.4 * (1 - i / Math.max(6, items.length))}));
        s.sort((a, b) => b.s - a.s || a.i - b.i);
        const top = s[0]?.s || 1, low = s.at(-1)?.s || 0;
        s.forEach((r, i) => { r.n = i; r.t = i === 0 ? 1 : (r.s - low) / (top - low || 1); r.person = r.e.kind === "人物"; });
        return s;
    }

    /* 名字的字号：主峰最大，其余按分数从小到大连续变；名字长就收一收，收到底就折行 */
    function nameFont(r, maxW) {
        const want = r.n === 0 ? 138 : (r.person ? 35 : 30) + (r.person ? 35 : 9) * r.t ** 2.4;
        const floor = r.n === 0 ? 52 : r.person ? 28 : 25, track = r.person ? 1.02 : 1.1;
        return clamp(maxW / (len(r.e.name) * track), Math.min(floor, want), want);
    }
    const hillOf = (r) => (r.n === 0 ? 13.5 : 4.2 + 5 * r.t ** 1.3);

    /* 量一批：先全部写、再全部读，一种宽度只排一次版 */
    function measure(box, rows, g, K, colW) {
        const els = rows.map((r) => {
            const el = document.createElement("div");
            el.className = `nm ${r.person ? "p" : "w"} ${r.n === 0 ? "hero" : ""}`;
            el.innerHTML = `<div class="nm-name"></div><p class="nm-sum"></p>`;
            const W = colW(r), fs = nameFont(r, W / (K * g)) * K * g, sf = r.n === 0 ? Math.max(17, 20 * K * Math.min(g, 1.15)) : Math.max(14, 15 * K * Math.min(g, 1.2));
            el.children[0].textContent = r.e.name; el.children[1].textContent = r.e.sum;
            el.children[0].style.cssText = `font-size:${fs}px;max-width:${W + 2}px`;
            el.children[1].style.cssText = `font-size:${sf}px;width:${W}px`;
            box.append(el);
            return {el, fs, sf, W};
        });
        const out = els.map(({el, fs, sf, W}) => ({fs, sf, sw: W, w: el.children[0].offsetWidth, nh: el.children[0].offsetHeight, h: el.offsetHeight}));
        els.forEach((m) => m.el.remove());
        return new Map(rows.map((r, i) => [r.id, out[i]]));
    }

    /*
     * 一页的栏：首页左边给主峰，主峰底下剩的地方再分两小栏；续页整页都是栏。
     * 每栏有自己的上下沿，所以题签、收起按钮占着的角落不会被压到。
     */
    function columns(f, g, K, nC, hero) {
        const gap = 40 * K * Math.min(g, 1.1), cols = [];
        const left = f.left, right = f.right;
        if (hero) {
            const zone = clamp(470 * K * g, 380 * K, 560 * K), x0 = left + zone + gap;
            const w = (right - x0 - gap * (nC - 1)) / nC;
            const under = hero.bottom + 40 * K, half = (zone - gap * .8) / 2;
            for (let i = 0; i < nC; i++) cols.push({x: x0 + i * (w + gap), w: Math.min(w, 300 * K * g), top: i === nC - 1 ? f.topRight : f.top, bottom: f.bottom});
            for (let i = 0; i < 2; i++) cols.push({x: left + i * (half + gap * .8), w: half, top: under, bottom: f.bottom, under: true});
            return {cols, w, zone};
        }
        const w = (right - left - gap * (nC - 1)) / nC;
        for (let i = 0; i < nC; i++) cols.push({x: left + i * (w + gap), w: Math.min(w, 310 * K), top: i * (w + gap) + left < f.titleRight ? f.underTitle : i === nC - 1 ? f.topRight : f.top, bottom: f.bottom});
        return {cols, w, zone: 0};
    }

    /* 往栏里装：要紧的先挑，挑装完以后最松的那栏；装不下就返回空 */
    function pack(rows, cols, size, K, g) {
        const gap = 30 * K * Math.min(1.2, g);
        for (const c of cols) { c.rows = []; c.used = 0; }
        for (const r of rows) {
            let best = null, score = Infinity;
            for (const [i, c] of cols.entries()) {
                const m = size(r, c), need = c.used + (c.rows.length ? gap : 0) + m.h, room = c.bottom - c.top;
                if (need > room) continue;
                // 主峰底下那两小栏是边角，要紧的不往那儿放
                const v = need / room + (c.under ? (r.n < 4 ? 2 : .25) : 0) + i * .01;
                if (v < score) { score = v; best = c; }
            }
            if (!best) return null;
            best.used += (best.rows.length ? gap : 0) + size(r, best).h; best.rows.push(r);
        }
        return cols;
    }

    /* 栏里多出来的高度怎么分：各栏起头的高低错开，图才不像表格 */
    function settle(cols, size, K, g, out, page) {
        const gap = 30 * K * Math.min(1.2, g), lead = [.22, .7, .4, .8];
        let at = 0;
        for (const c of cols) {
            const n = c.rows.length; if (!n) continue;
            const j = at++;
            // 大的放中间，读起来有起伏；单双栏换个方向
            const rows = c.rows.slice();
            if (n > 2) rows.splice(1, 0, rows.shift()); else if (n === 2 && j % 2) rows.reverse();
            const free = c.bottom - c.top - c.used, between = Math.min(n > 1 ? free / (n - .1) : 0, 92 * K);
            const rest = free - between * (n - 1);
            let y = c.top + rest * (c.under ? .42 + (j % 2) * .3 : lead[j % 4]);
            for (const r of rows) { const m = size(r, c); out.set(r.id, {...m, x: c.x, y, page, hill: hillOf(r), n: r.n}); y += m.h + gap + between; }
        }
    }

    /* f：一页纸上能用的范围。box：量字用的容器 */
    function plan(items, f, K, box) {
        const rows = rank(items), out = new Map(); if (!rows.length) return {at: out, pages: 1};
        const [hero, ...rest] = rows;
        const attempt = (g, list) => {
            const zone = clamp(470 * K * g, 380 * K, 560 * K);
            const hm = measure(box, [hero], g, K, () => Math.min(zone, 400 * K * Math.min(g, 1.2))).get(hero.id);
            const room = f.bottom - f.underTitle; if (hm.h > room) return null;
            const few = !list.length ? .42 : list.length <= 3 ? .3 : 0;
            let y = f.underTitle + (room - hm.h) * few;
            let best = null;
            for (const nC of [3, 2, 1]) {
                if (list.length && nC > list.length) continue;
                const top = few ? y : f.underTitle + 26 * K;
                const set = columns(f, g, K, nC, {bottom: top + hm.h});
                if (set.w < 196 * K || set.w < 176) continue;
                const cache = new Map();
                const size = (r, c) => { const w = Math.round(c.w); if (!cache.has(w)) cache.set(w, measure(box, list, g, K, () => w)); return cache.get(w).get(r.id); };
                const cols = pack(list, set.cols, size, K, g); if (!cols) continue;
                const fill = cols.filter((c) => !c.under).map((c) => c.used / (c.bottom - c.top));
                // 比平常大的字，只在图还松快的时候用
                if (g > 1 && Math.max(...fill, list.length ? 0 : 0) > .66) continue;
                const uneven = Math.max(...fill) - Math.min(...fill) + (list.length > 1 && nC === 1 ? 1 : 0);
                if (!best || uneven < best.uneven) best = {cols, size, uneven, top, hm, g};
            }
            return best;
        };
        const commit = (b) => { out.set(hero.id, {...b.hm, x: f.left, y: b.top, page: 0, hill: hillOf(hero), n: 0}); settle(b.cols, b.size, K, b.g, out, 0); };
        for (let g = 1.28; g >= .879; g -= .07) { const b = attempt(g, rest); if (b) { commit(b); return {at: out, pages: 1, g}; } }
        // 一页放不下：首页装最要紧的，装到装不下为止，其余接到右边去
        const g = .95; let m = rest.length - 1, b = null;
        while (m >= 0 && !(b = attempt(g, rest.slice(0, m)))) m--;
        if (!b) { b = attempt(.8, []); m = 0; }
        commit(b);
        let left = rest.slice(m), page = 1;
        while (left.length && page < 9) {
            let done = null;
            for (let take = left.length; take > 0 && !done; take--) for (const nC of [3, 4]) {
                const set = columns(f, 1, K, nC, null), list = left.slice(0, take), cache = new Map();
                const size = (r, c) => { const w = Math.round(c.w); if (!cache.has(w)) cache.set(w, measure(box, list, 1.06, K, () => w)); return cache.get(w).get(r.id); };
                const cols = pack(list, set.cols, size, K, 1); if (cols) { done = {cols, size, take}; break; }
            }
            if (!done) break;
            settle(done.cols, done.size, K, 1, out, page); left = left.slice(done.take); page++;
        }
        return {at: out, pages: page, g};
    }

    /* 还在写的时候：来一条放一条，放下的不再挪；写完了再照 plan 排一次 */
    function live(items, f, K, box) {
        const out = new Map(), rows = items.map((e, i) => ({id: e.id, e, i, n: i, t: i === 1 ? .7 : .2, person: e.kind === "人物", s: 0}));
        const g = .92; if (!rows.length) return {at: out, pages: 1};
        const hm = measure(box, [rows[0]], g, K, () => 380 * K).get(rows[0].id), y = f.underTitle + 26 * K;
        out.set(rows[0].id, {...hm, x: f.left, y, page: 0, hill: 13.5, n: 0});
        let page = 0, cols = columns(f, g, K, 3, {bottom: y + hm.h}).cols; cols.forEach((c, i) => { c.y = c.top + [0, 60, 20, 10, 40][i] * K; });
        for (const r of rows.slice(1)) {
            for (let k = 0; k < 2; k++) {
                let put = null;
                for (const c of cols.slice().sort((a, b) => (a.y - a.top) / (a.bottom - a.top) - (b.y - b.top) / (b.bottom - b.top) || a.x - b.x)) {
                    const m = measure(box, [r], g, K, () => Math.round(c.w)).get(r.id);
                    if (c.y + m.h <= c.bottom) { put = {c, m}; break; }
                }
                if (put) { out.set(r.id, {...put.m, x: put.c.x, y: put.c.y, page, hill: hillOf(r), n: r.n}); put.c.y += put.m.h + 30 * K; break; }
                page++; cols = columns(f, 1, K, 3, null).cols; cols.forEach((c, i) => { c.y = c.top + [0, 50, 20][i] * K; });
            }
        }
        return {at: out, pages: page + 1};
    }

    const apart = (A, B) => [Math.abs(A.x - B.x) - (A.w + B.w) / 2, Math.abs(A.y - B.y) - (A.h + B.h) / 2];
    const gapOf = (A, B) => { const [x, y] = apart(A, B); return x < 0 && y < 0 ? Math.max(x, y) : Math.hypot(Math.max(0, x), Math.max(0, y)); };

    function spread(rows, size, links, f, K, seed) {
        const w = f.right - f.left, h = f.bottom - f.top, n = rows.length;
        const p = rows.map((r, i) => {
            const m = size.get(r.id), step = [2.39996, Math.PI * 2 / Math.max(1, n - 1), 3.1 + .4 * (seed % 3)][seed % 3];
            const a = seed * .41 + i * step, d = i ? .5 + .3 * ((i * 7 + seed) % 5) / 5 : 0;
            return {r, w: m.w, h: m.nh, fs: m.fs, x: f.left + w * (.4 + .05 * (seed % 4)) + Math.cos(a) * d * w * .5, y: f.top + h * (.38 + .06 * (seed % 5 % 3)) + Math.sin(a) * d * h * .5};
        });
        const T = 220;
        for (let it = 0; it < T; it++) {
            const cool = 1 - it / T;
            const push = (A, B, i, dx, dy) => { const m = i ? .5 : .05; A.x -= dx * m; A.y -= dy * m; B.x += dx * (1 - m); B.y += dy * (1 - m); };
            for (const [a, b] of links) {
                const i = Math.min(a, b), A = p[i], B = p[Math.max(a, b)], dx = B.x - A.x, dy = B.y - A.y, d = Math.hypot(dx, dy) || 1, q = (gapOf(A, B) - 84 * K) * -.12 * cool;
                push(A, B, i, dx / d * q, dy / d * q);
            }
            for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
                const A = p[i], B = p[j], dx = B.x - A.x || .1, dy = B.y - A.y || .1, [gx, gy] = apart(A, B), ox = 34 * K - gx, oy = 30 * K - gy;
                if (ox > 0 && oy > 0) { if (ox < oy) push(A, B, i, Math.sign(dx) * ox, 0); else push(A, B, i, 0, Math.sign(dy) * oy); }
                else { const g = gapOf(A, B), d = Math.hypot(dx, dy), q = Math.max(0, 170 * K - g) * .035 * cool; push(A, B, i, dx / d * q, dy / d * q); }
            }
            for (const q of p) {
                const wall = 46 * K * cool * .3, L = q.x - q.w / 2 - f.left, R = f.right - q.x - q.w / 2, U = q.y - q.h / 2 - f.top, D = f.bottom - q.y - q.h / 2;
                if (L < 46 * K) q.x += wall * .2; if (R < 46 * K) q.x -= wall * .2; if (U < 40 * K) q.y += wall * .2; if (D < 40 * K) q.y -= wall * .2;
                q.x = clamp(q.x, f.left + q.w / 2, f.right - q.w / 2); q.y = clamp(q.y, f.top + q.h / 2, f.bottom - q.h / 2);
                for (const b of f.avoid) if (q.x + q.w / 2 > b.x && q.x - q.w / 2 < b.x + b.w && q.y - q.h / 2 < b.y + b.h && q.y + q.h / 2 > b.y) q.y = b.y + b.h + q.h / 2;
            }
        }
        return p;
    }

    /* 越小越好：叠上记大过；挨得太近、空出一大块、有关系的隔太远、连线要穿过别人，都扣一点 */
    function judge(p, links, f, K) {
        let v = 0;
        for (let i = 0; i < p.length; i++) for (let j = i + 1; j < p.length; j++) {
            const [x, y] = apart(p[i], p[j]); if (x < 16 * K && y < 12 * K) v += 1000;
            v += Math.exp(-gapOf(p[i], p[j]) / (38 * K)) * 3;
            // 差一点就对齐、又没对齐，最显毛糙
            const l = Math.abs((p[i].x - p[i].w / 2) - (p[j].x - p[j].w / 2)), r = Math.abs(p[i].y - p[j].y); if (l > 2 && l < 9 * K) v += .3; if (r > 2 && r < 9 * K) v += .3;
        }
        for (const [a, b] of links) {
            const A = p[a], B = p[b], g = gapOf(A, B) / (84 * K); v += (g < 1 ? (1 - g) * 2.2 : (g - 1) * .7);
            for (const C of p) if (C !== A && C !== B) for (const t of [.3, .4, .5, .6, .7]) {
                const x = A.x + (B.x - A.x) * t, y = A.y + (B.y - A.y) * t; if (Math.abs(x - C.x) < C.w / 2 + 8 * K && Math.abs(y - C.y) < C.h / 2 + 8 * K) { v += .9; break; }
            }
        }
        // 把图分成九格，哪格离最近的名字太远就算空
        for (let a = 0; a < 3; a++) for (let b = 0; b < 3; b++) {
            const x = f.left + (f.right - f.left) * (a + .5) / 3, y = f.top + (f.bottom - f.top) * (b + .5) / 3;
            const d = Math.min(...p.map((q) => Math.hypot(Math.max(0, Math.abs(q.x - x) - q.w / 2), Math.max(0, Math.abs(q.y - y) - q.h / 2)))); v += Math.max(0, d / (90 * K) - .7) * (p.length > 5 ? 1.3 : .4);
        }
        for (const q of p) { if (q.x - q.w / 2 - f.left < 3) v += .25; if (f.right - q.x - q.w / 2 < 3) v += .35; if (q.y - q.h / 2 - f.top < 3) v += .25; if (f.bottom - q.y - q.h / 2 < 3) v += .35; }
        return v;
    }

    /* 名字散开成一片山。f：能用的范围与要躲开的角 */
    function scatter(items, f, K, box) {
        const rows = rank(items), out = new Map(); if (!rows.length) return out;
        const index = new Map(rows.map((r, i) => [r.id, i]));
        const links = []; for (const r of rows) for (const [to] of r.e.rel) if (index.has(to) && index.get(to) !== index.get(r.id)) links.push([index.get(r.id), index.get(to)]);
        const w = f.right - f.left, h = f.bottom - f.top, few = rows.length <= 4 ? 1.22 : 1;
        for (let g = 1.08 * few; g > .5; g *= .94) {
            const size = measure(box, rows, g, K, (r) => (r.n === 0 ? 420 : 250) * K);
            let p = null, bad = Infinity;
            // 同一组名字换着角度试几十种摆法，挑最匀、有关系的又挨得最合适的一种；不用随机数，同一份数据每次都一样
            for (let seed = 0; seed < 48; seed++) {
                const q = spread(rows, size, links, f, K, seed), v = judge(q, links, f, K);
                if (v < bad) { bad = v; p = q; }
            }
            if (bad >= 1000 && g * .94 > .5) continue;
            for (const q of p) out.set(q.r.id, {x: q.x - q.w / 2, y: q.y - q.h / 2, w: q.w, nh: q.h, fs: q.fs, hill: hillOf(q.r), n: q.r.n});
            break;
        }
        return out;
    }

    /* 路：格子上找一条便宜的走法，名字不能穿，高处贵 */
    function road(from, f, boxes, height, K) {
        const s = 16 * K, nx = Math.ceil(f.w / s), ny = Math.ceil(f.h / s), cost = new Float32Array(nx * ny);
        for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
            const x = (i + .5) * s, y = (j + .5) * s;
            // 高处贵，再加一点缓缓起伏的地势，平地上的路才会自己拐弯
            let c = 1 + Math.max(0, height(x, y)) * .2 + 1.5 * (1 + Math.sin(x / (74 * K)) * Math.cos(y / (58 * K) + x / (210 * K)));
            for (const b of boxes) {
                const dx = Math.max(b.x - x, 0, x - b.x - b.w), dy = Math.max(b.y - y, 0, y - b.y - b.h), d = Math.hypot(dx, dy);
                if (d < 14 * K) c += d ? 60 : 400; else if (d < 40 * K) c += 2.5 * (1 - (d - 14 * K) / (26 * K));
            }
            if (y > f.bottom) c += 8; if (y < f.top) c += 4;
            cost[j * nx + i] = c;
        }
        const dist = new Float64Array(nx * ny).fill(Infinity), prev = new Int32Array(nx * ny).fill(-1), heap = [];
        const push = (d, i) => { heap.push([d, i]); let c = heap.length - 1; while (c && heap[(c - 1) >> 1][0] > heap[c][0]) { const q = (c - 1) >> 1; [heap[q], heap[c]] = [heap[c], heap[q]]; c = q; } };
        const pop = () => { const t = heap[0], l = heap.pop(); if (heap.length) { heap[0] = l; let c = 0; for (;;) { let m = c; for (const q of [2 * c + 1, 2 * c + 2]) if (q < heap.length && heap[q][0] < heap[m][0]) m = q; if (m === c) break; [heap[m], heap[c]] = [heap[c], heap[m]]; c = m; } } return t; };
        const at = clamp(Math.floor(from.y / s), 0, ny - 1) * nx + clamp(Math.floor(from.x / s), 0, nx - 1);
        dist[at] = 0; push(0, at); let end = -1;
        while (heap.length) {
            const [d, i] = pop(); if (d > dist[i]) continue;
            const x = i % nx, y = (i - x) / nx; if (x >= nx - 2) { end = i; break; }
            for (let a = -1; a < 2; a++) for (let b = -1; b < 2; b++) {
                const X = x + a, Y = y + b; if ((!a && !b) || X < 0 || Y < 0 || X >= nx || Y >= ny) continue;
                const q = Y * nx + X, v = d + cost[q] * Math.hypot(a, b); if (v < dist[q]) { dist[q] = v; prev[q] = i; push(v, q); }
            }
        }
        let pts = []; for (let i = end; i >= 0; i = prev[i]) pts.unshift([(i % nx + .5) * s, (Math.floor(i / nx) + .5) * s]);
        // 先磨得最圆；成了曲线以后蹭到名字，就少磨几遍再试
        const raw = pts, clear = (q) => q.every(([x, y]) => boxes.every((b) => x < b.x - 5 * K || x > b.x + b.w + 5 * K || y < b.y - 5 * K || y > b.y + b.h + 5 * K));
        const curve = (q) => {
            let d = `M${q[0].map((v) => v.toFixed(1))}`; const on = [];
            for (let i = 0; i < q.length - 1; i++) {
                const a = q[i - 1] || q[i], b = q[i], c = q[i + 1], e = q[i + 2] || c;
                const m = [b[0] + (c[0] - a[0]) / 6, b[1] + (c[1] - a[1]) / 6], n = [c[0] - (e[0] - b[0]) / 6, c[1] - (e[1] - b[1]) / 6];
                d += `C${[...m, ...n, ...c].map((v) => v.toFixed(1))}`;
                for (let t = 0; t < 1; t += .1) { const u = 1 - t; on.push([0, 1].map((k) => u ** 3 * b[k] + 3 * u * u * t * m[k] + 3 * u * t * t * n[k] + t ** 3 * c[k])); }
            }
            return {d, ok: clear(on)};
        };
        let d = "";
        for (const [times, skip] of [[30, 3], [18, 3], [10, 2], [5, 2], [2, 1], [0, 1]]) {
            let q = raw; for (let k = 0; k < times; k++) q = q.map((p, i) => (i === 0 || i === q.length - 1 ? p : [(q[i - 1][0] + p[0] * 2 + q[i + 1][0]) / 4, (q[i - 1][1] + p[1] * 2 + q[i + 1][1]) / 4]));
            q = q.filter((_, i) => i % skip === 0 || i === q.length - 1); q[0] = [from.x, from.y];
            const c = curve(q); d = c.d; if (c.ok) break;
        }
        return d;
    }
    return {rank, plan, live, scatter, road, len};
})();
