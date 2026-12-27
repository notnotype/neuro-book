// 还原稿生成器：在定稿的真实元素上画框编号，出一页绿、蓝、红三类标注。用法见 ../fidelity.md 的“还原稿”。
// bun .agents/skills/design-review/gap-board/build.mjs <标注配置.mjs> <输出目录> [检查图目录]
import {chromium} from "@playwright/test";
import {mkdirSync, readFileSync, writeFileSync} from "node:fs";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";

const [cfgPath, outArg, checkDir] = process.argv.slice(2);
if (!cfgPath || !outArg) { console.error("用法：build.mjs <标注配置.mjs> <输出目录> [检查图目录]"); process.exit(2); }
const {title, url, viewport = {width: 1440, height: 900}, why, screens, footer = ""} = (await import(pathToFileURL(resolve(cfgPath)).href)).default;
const out = resolve(outArg); mkdirSync(`${out}/img`, {recursive: true});
const NAME = {g: "绿", b: "蓝", r: "红"}, count = {g: 0, b: 0, r: 0}, missing = [];
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;");
const pct = (v, t) => `${(v / t * 100).toFixed(2)}%`;
const browser = await chromium.launch();
const conv = await browser.newPage();

/** 裁切并转成 WebP，返回原图像素尺寸。 */
async function webp(src, name, crop, max = 1800) {
    const data = `data:image/${typeof src === "string" && src.endsWith(".webp") ? "webp" : "png"};base64,${(typeof src === "string" ? readFileSync(src) : src).toString("base64")}`;
    const r = await conv.evaluate(async ([data, crop, max]) => {
        const i = new Image(); i.src = data; await i.decode();
        const [x, y, w, h] = crop ?? [0, 0, i.naturalWidth, i.naturalHeight], k = Math.min(1, max / w);
        const c = document.createElement("canvas"); c.width = Math.round(w * k); c.height = Math.round(h * k);
        const g = c.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(i, x, y, w, h, 0, 0, c.width, c.height);
        return {w, h, data: c.toDataURL("image/webp", 0.82).split(",")[1]};
    }, [data, crop, max]);
    writeFileSync(`${out}/img/${name}.webp`, Buffer.from(r.data, "base64"));
    return r;
}
/** 在页面里按选择器与文字找到元素的外框。 */
const locate = (marks) => marks.map((m) => {
    let es = [].concat(m.sel).flatMap((s) => [...document.querySelectorAll(s)]).filter((e) => e.getClientRects().length);
    if (m.text) es = es.filter((e) => m.starts ? e.textContent.trim().startsWith(m.text) : e.textContent.includes(m.text));
    if (m.minWidth) es = es.filter((e) => e.getBoundingClientRect().width >= m.minWidth);
    const pick = m.pick ?? (m.text ? "last" : "first");
    es = pick === "all" ? es : pick === "last" ? es.slice(-1) : es.slice(0, 1);
    if (!es.length) return null;
    const rs = es.map((e) => e.getBoundingClientRect()), [dx, dy, dw, dh] = m.adjust ?? [0, 0, 0, 0];
    const x = Math.min(...rs.map((r) => r.left)), y = Math.min(...rs.map((r) => r.top));
    return {x: x + dx, y: y + dy, w: Math.max(...rs.map((r) => r.right)) - x + dw, h: Math.max(...rs.map((r) => r.bottom)) - y + dh};
});
const shot = (img, W, H, ms) => `<div class="shot" style="aspect-ratio:${W}/${H}"><img src="img/${img}.webp" alt="">${ms.map((m) => `<div class="bx ${m.c}" data-k="${m.n}" style="left:${pct(m.x, W)};top:${pct(m.y, H)};width:${pct(m.w, W)};height:${pct(m.h, H)}"><b class="${m.at}">${m.n}${m.brief ? "" : `<span> ${esc(m.label)}</span>`}</b></div>`).join("")}</div>`;

let top = "";
if (why) {
    const d = await webp(why.draft.file, "why-draft", why.draft.crop), r = await webp(why.real.file, "why-real", why.real.crop);
    const side = (k) => why.items.map((w, i) => ({c: "g", n: `绿${i + 1}`, label: w[k].label, at: w[k].at, x: w[k].box[0], y: w[k].box[1], w: w[k].box[2], h: w[k].box[3]}));
    count.g = why.items.length;
    top = `<section id="why"><h2>${esc(why.title)}</h2><p class="lead">${esc(why.lead)}</p><div class="pair"><figure><figcaption>定稿</figcaption>${shot("why-draft", d.w, d.h, side("draft"))}</figure><figure><figcaption>真机</figcaption>${shot("why-real", r.w, r.h, side("real"))}</figure></div></section>`;
}
const caps = await Promise.all(screens.map(async (s) => {
    const page = await (await browser.newContext({viewport, deviceScaleFactor: s.crop || s.cropSel ? 2 : 1.25})).newPage();
    page.setDefaultTimeout(6000);
    await page.goto(url); await page.waitForTimeout(500); await s.go?.(page); await page.waitForTimeout(800); await page.mouse.move(viewport.width - 5, viewport.height - 5);
    let clip = {x: 0, y: 0, ...viewport};
    if (s.crop) clip = {x: s.crop[0], y: s.crop[1], width: s.crop[2], height: s.crop[3]};
    if (s.cropSel) { const r = await page.locator(s.cropSel).boundingBox(); clip = {x: r.x - 24, y: r.y - 8, width: r.width + 48, height: r.height + 16}; }
    const boxes = await page.evaluate(locate, s.marks.map(({sel, text, starts, minWidth, pick, adjust}) => ({sel, text, starts, minWidth, pick, adjust})));
    const png = await page.screenshot({clip}); await page.close();
    return {clip, boxes, png};
}));
let body = ""; const all = [];
for (const [i, s] of screens.entries()) {
    const {clip, boxes, png} = caps[i]; await webp(png, s.id);
    if (s.real) await webp(s.real.file, `${s.id}-real`, s.real.crop);
    const size = clip.width < 400 ? "narrow" : clip.width < 900 ? "mid" : "";
    const ms = s.marks.map((m, j) => {
        const n = NAME[m.c] + ++count[m.c], b = boxes[j];
        if (!b || b.y + b.h < clip.y || b.y > clip.y + clip.height || b.x > clip.x + clip.width) missing.push(`${s.name}：${m.label}`);
        const v = {...m, n, screen: s.name, brief: size === "narrow", x: (b?.x ?? 0) - clip.x - 3, y: (b?.y ?? 0) - clip.y - 3, w: (b?.w ?? 0) + 6, h: (b?.h ?? 0) + 6}; all.push(v); return v;
    });
    const list = `<ul class="notes">${ms.map((m) => `<li class="${m.c}" data-k="${m.n}"><i>${m.n}</i><div><h3>${esc(m.label)}</h3><p>${esc(m.why)}</p><p class="act">${esc(m.act)}</p></div></li>`).join("")}</ul>`;
    const real = s.real ? `<figure class="real"><figcaption>现在的真机</figcaption><img src="img/${s.id}-real.webp" alt="${esc(s.name)}的真机截图" data-zoom></figure>` : `<p class="none">真机没有这一页</p>`;
    body += `<section id="${s.id}" class="${size}"><h2>${esc(s.name)}</h2><div class="row"><div>${shot(s.id, clip.width, clip.height, ms)}${size ? "" : real}</div>${size === "narrow" ? real + list : `<div>${list}${size ? real : ""}</div>`}</div></section>`;
}
const reds = all.filter((m) => m.c === "r").map((m) => `<tr class="r"><td><i>${m.n}</i></td><td>${esc(m.screen)}</td><td><strong>${esc(m.label)}</strong></td><td>${esc(m.why)}</td><td class="act">${esc(m.act)}</td></tr>`).join("");
const key = (c, head, sub) => `<button class="${c}" data-c="${c}" aria-pressed="true"><b>${NAME[c]} ${count[c]} 处：${head}</b>${sub}</button>`;
writeFileSync(`${out}/index.html`, `<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>${esc(title)}</title><style>${readFileSync(new URL("./board.css", import.meta.url), "utf8")}</style><body><header><h1>${esc(title)}</h1><div class="keys">${key("g", "做得到", "上次没做好，照稿子重做")}${key("b", "应用缺，可以加", "补了功能才能还原")}${key("r", "稿子没考虑好", "不照搬，给了改法")}</div></header><nav><div>${why ? `<a href="#why">${esc(why.nav)}</a>` : ""}${screens.map((s) => `<a href="#${s.id}">${esc(s.name)}</a>`).join("")}<a href="#reds">红色汇总</a></div></nav>${top}${body}<section id="reds"><h2>红色汇总</h2><div class="scroll"><table>${reds}</table></div></section><footer>${esc(footer)}</footer><dialog><img alt=""></dialog><script>
const B=document.body;document.querySelectorAll('.keys button').forEach(b=>b.onclick=()=>{const h=B.classList.toggle('hide-'+b.dataset.c);b.setAttribute('aria-pressed',!h)});
document.querySelectorAll('[data-k]').forEach(x=>{const on=v=>document.querySelectorAll('[data-k="'+x.dataset.k+'"]').forEach(y=>y.classList.toggle('on',v));x.onmouseenter=()=>on(true);x.onmouseleave=()=>on(false)});
const d=document.querySelector('dialog');document.querySelectorAll('[data-zoom]').forEach(i=>i.onclick=()=>{d.firstChild.src=i.src;d.showModal()});d.onclick=()=>d.close();
</script></body></html>`);
// 自检：图都能加载、两种宽度都不横向溢出、每个框都落在图里。
const page = await browser.newPage({viewport: {width: 1680, height: 1000}}); await page.goto(pathToFileURL(`${out}/index.html`).href);
const broken = await page.evaluate(async () => { let n = 0; for (const i of document.querySelectorAll("section img")) await i.decode().catch(() => n++); return n; });
const over = async () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
const wide = await over();
if (checkDir) { mkdirSync(checkDir, {recursive: true}); await page.addStyleTag({content: "nav{position:static!important}"}); for (const id of [why && "why", ...screens.map((s) => s.id)].filter(Boolean)) await page.locator(`#${id}`).screenshot({path: `${checkDir}/${id}.png`}); }
await page.setViewportSize({width: 390, height: 800}); const narrow = await over(); await browser.close();
console.log(JSON.stringify({count, missing, broken, overflow: {wide, narrow}}));
process.exit(missing.length || broken || wide > 0 || narrow > 0 ? 1 : 0);
