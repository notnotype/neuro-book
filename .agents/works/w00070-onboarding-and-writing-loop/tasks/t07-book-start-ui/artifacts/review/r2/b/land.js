/*
 * 地形：把一组山头算成高度场，画出晕渲与等高线。
 * 线先画在单独一层上，再用一圈渐变着色，所以“从按钮处一圈圈上墨”只是渐变半径在变。
 * 名字和控件压着的地方，线淡下去（制图里给地名留的空），由 masks 给出。
 */
class Land {
    constructor(canvas) {
        this.canvas = canvas;
        this.ctx = canvas.getContext("2d");
        this.layer = document.createElement("canvas");
        this.lc = this.layer.getContext("2d");
        this.small = document.createElement("canvas");
        this.sc = this.small.getContext("2d");
        this.step = 7;
        this.soft = Land.softRect();
        this.noise = [Land.lattice(11), Land.lattice(29), Land.lattice(47)];
    }

    static lattice(seed) {
        const n = 64, a = new Float32Array(n * n);
        let s = seed * 7919;
        for (let i = 0; i < a.length; i++) { s = (s * 1103515245 + 12345) & 0x7fffffff; a[i] = (s >>> 8) % 2000 / 1000 - 1; }
        return a;
    }

    static softRect() {
        const c = document.createElement("canvas"); c.width = c.height = 96;
        const x = c.getContext("2d"), d = x.createImageData(96, 96);
        const ease = (t) => { t = Math.max(0, Math.min(1, t)); return t * t * (3 - 2 * t); };
        for (let j = 0; j < 96; j++) for (let i = 0; i < 96; i++) {
            const e = ease(Math.min(i, 95 - i) / 32) * ease(Math.min(j, 95 - j) / 32);
            d.data[(j * 96 + i) * 4 + 3] = e * 255;
        }
        x.putImageData(d, 0, 0);
        return c;
    }

    sample(a, x, y) {
        const xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
        const u = fx * fx * (3 - 2 * fx), v = fy * fy * (3 - 2 * fy);
        const p = (i, j) => a[((j & 63) << 6) + (i & 63)];
        return (p(xi, yi) * (1 - u) + p(xi + 1, yi) * u) * (1 - v) + (p(xi, yi + 1) * (1 - u) + p(xi + 1, yi + 1) * u) * v;
    }

    resize(w, h) {
        const r = Math.min(2, window.devicePixelRatio || 1);
        this.w = w; this.h = h; this.r = r;
        for (const c of [this.canvas, this.layer]) { c.width = Math.round(w * r); c.height = Math.round(h * r); }
        this.nx = Math.ceil(w / this.step) + 1; this.ny = Math.ceil(h / this.step) + 1;
        this.f = new Float32Array((this.nx + 1) * (this.ny + 1));
        this.small.width = this.nx; this.small.height = this.ny;
        this.img = this.sc.createImageData(this.nx, this.ny);
    }

    /* s: {bumps, cam:{x,y,z,tx,ty}, roll, k, masks, ink:{x,y,r}, colors:{pencil, ink, lo, hi}, relief} */
    draw(s) {
        const {nx, ny, step, f} = this, w1 = nx + 1, c = s.cam, k = s.k;
        const [n0, n1, n2] = this.noise;
        for (let j = 0; j <= ny; j++) {
            const py = (j * step - c.ty) / c.z + c.y;
            for (let i = 0; i <= nx; i++) {
                const px = (i * step - c.tx) / c.z + c.x;
                const a = px / (150 * k), b = py / (150 * k);
                // 把坐标扭一扭，山脚才不是正圆
                const wx = px + (this.sample(n0, a, b) * 34 + this.sample(n2, a * 2.6, b * 2.6) * 11) * k;
                const wy = py + (this.sample(n1, a, b) * 30 + this.sample(n2, a * 2.6 + 9, b * 2.6 + 4) * 10) * k;
                // 平地上只留一点起伏；到图边（比例尺那一条）收平，免得在字底下冒出半截圈
                const flat = Math.max(0, Math.min(1, (s.floor - py) / (260 * k)));
                let v = s.roll * flat * (this.sample(n2, a * .62 + 3, b * .62 + 7) * 1.1 + .3);
                for (const p of s.bumps) {
                    const dx = (wx - p.x) / p.sx, dy = (wy - p.y) / p.sy, q = dx * dx + dy * dy;
                    if (q < 14) v += p.h * Math.exp(-q * .5);
                }
                f[j * w1 + i] = v;
            }
        }
        this.relief(s);
        this.lines(s);
    }

    heightAt(x, y) {
        const i = Math.max(0, Math.min(this.nx, Math.round(x / this.step))), j = Math.max(0, Math.min(this.ny, Math.round(y / this.step)));
        return this.f[j * (this.nx + 1) + i];
    }

    relief(s) {
        const {nx, ny, f, img, ctx} = this, w1 = nx + 1, d = img.data, {lo, hi} = s.colors, z = s.cam.z;
        for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
            const o = j * w1 + i, gx = f[o + 1] - f[o], gy = f[o + w1] - f[o];
            // 光从左上来：迎光面提亮，背光面压一层暖色
            const t = (gx * .8 + gy) * 1.35 * z, q = (j * nx + i) * 4, up = t > 0;
            const col = up ? hi : lo, m = Math.min(1, Math.abs(t));
            d[q] = col[0]; d[q + 1] = col[1]; d[q + 2] = col[2];
            d[q + 3] = 255 * s.relief * (up ? m * col[3] : m * col[3]);
        }
        this.sc.putImageData(img, 0, 0);
        ctx.setTransform(this.r, 0, 0, this.r, 0, 0);
        ctx.clearRect(0, 0, this.w, this.h);
        ctx.imageSmoothingEnabled = true; ctx.imageSmoothingQuality = "high";
        ctx.drawImage(this.small, 0, 0, nx * this.step, ny * this.step);
    }

    lines(s) {
        const {nx, ny, step, f, lc, ctx} = this, w1 = nx + 1;
        const thin = new Path2D(), bold = new Path2D();
        for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
            const o = j * w1 + i, a = f[o], b = f[o + 1], e = f[o + w1 + 1], g = f[o + w1];
            const mx = Math.max(a, b, e, g); if (mx < .5) continue;
            const mn = Math.min(a, b, e, g);
            for (let n = Math.max(0, Math.ceil(mn - .5)); n + .5 < mx; n++) {
                const L = n + .5, x = i * step, y = j * step, pts = [];
                if ((a > L) !== (b > L)) pts.push(x + step * (L - a) / (b - a), y);
                if ((b > L) !== (e > L)) pts.push(x + step, y + step * (L - b) / (e - b));
                if ((g > L) !== (e > L)) pts.push(x + step * (L - g) / (e - g), y + step);
                if ((a > L) !== (g > L)) pts.push(x, y + step * (L - a) / (g - a));
                const p = n % 4 === 3 ? bold : thin;
                for (let q = 0; q + 3 < pts.length; q += 4) { p.moveTo(pts[q], pts[q + 1]); p.lineTo(pts[q + 2], pts[q + 3]); }
            }
        }
        lc.setTransform(this.r, 0, 0, this.r, 0, 0);
        lc.globalCompositeOperation = "source-over";
        lc.clearRect(0, 0, this.w, this.h);
        lc.strokeStyle = "#000"; lc.lineCap = "round";
        lc.globalAlpha = .62; lc.lineWidth = .9; lc.stroke(thin);
        lc.globalAlpha = .9; lc.lineWidth = 1.4; lc.stroke(bold);
        lc.globalCompositeOperation = "destination-out";
        for (const m of s.masks) {
            if (m.a <= .01) continue;
            lc.globalAlpha = m.a;
            lc.drawImage(this.soft, m.x - m.p, m.y - m.p, m.w + m.p * 2, m.h + m.p * 2);
        }
        lc.globalAlpha = 1;
        lc.globalCompositeOperation = "source-in";
        const k = s.ink;
        if (k.r <= 0) lc.fillStyle = s.colors.pencil;
        else {
            const g = lc.createRadialGradient(k.x, k.y, Math.max(0, k.r - 90), k.x, k.y, k.r);
            g.addColorStop(0, s.colors.ink); g.addColorStop(1, s.colors.pencil);
            lc.fillStyle = g;
        }
        lc.fillRect(0, 0, this.w, this.h);
        ctx.setTransform(1, 0, 0, 1, 0, 0);
        ctx.drawImage(this.layer, 0, 0);
    }
}
