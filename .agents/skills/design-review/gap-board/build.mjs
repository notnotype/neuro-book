// 还原稿生成器：在定稿的真实元素上量出框的位置，出图、标注数据与整页。画框、编号、列表、放大由 nbdev 负责。用法见 ../fidelity.md 的“还原稿”。
// bun .agents/skills/design-review/gap-board/build.mjs <标注配置.mjs> <输出目录>
import {chromium} from "@playwright/test";
import {mkdirSync, readFileSync, rmSync, writeFileSync} from "node:fs";
import {resolve} from "node:path";
import {pathToFileURL} from "node:url";

const [cfgPath, outArg] = process.argv.slice(2);
if (!cfgPath || !outArg) { console.error("用法：build.mjs <标注配置.mjs> <输出目录>"); process.exit(2); }
const {title, url, viewport = {width: 1440, height: 900}, intro, nav = [], crops = [], why, screens, footer = ""} = (await import(pathToFileURL(resolve(cfgPath)).href)).default;
const out = resolve(outArg);
for (const d of ["img", "marks"]) { rmSync(`${out}/${d}`, {recursive: true, force: true}); mkdirSync(`${out}/${d}`, {recursive: true}); }
const categories = [
    {id: "g", name: "绿", color: "#0b7a53", title: "做得到", summary: "上次没做好，照稿子重做"},
    {id: "b", name: "蓝", color: "#1f56c4", title: "应用缺，可以加", summary: "补了功能才能还原"},
    {id: "r", name: "红", color: "#c2203f", title: "稿子没考虑好", summary: "不照搬，给了改法"},
];
const count = {g: 0, b: 0, r: 0}, missing = [];
const esc = (s) => String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;");
const browser = await chromium.launch();
const conv = await browser.newPage();

/** 裁切并转成 WebP，返回裁切后的原图尺寸。 */
async function webp(src, name, crop, max = 2000) {
    const data = `data:image/${typeof src === "string" && src.endsWith(".webp") ? "webp" : "png"};base64,${(typeof src === "string" ? readFileSync(src) : src).toString("base64")}`;
    const r = await conv.evaluate(async ([data, crop, max]) => {
        const i = new Image(); i.src = data; await i.decode();
        const [x, y, w, h] = crop ?? [0, 0, i.naturalWidth, i.naturalHeight], k = Math.min(1, max / w);
        const c = document.createElement("canvas"); c.width = Math.round(w * k); c.height = Math.round(h * k);
        const g = c.getContext("2d"); g.imageSmoothingQuality = "high"; g.drawImage(i, x, y, w, h, 0, 0, c.width, c.height);
        return {w, h, data: c.toDataURL("image/webp", 0.84).split(",")[1]};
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
/** 像素框换成图内百分比，超出图边的部分截掉。 */
const percent = ([x, y, w, h], W, H) => {
    const x0 = Math.max(0, x), y0 = Math.max(0, y), x1 = Math.min(W, x + w), y1 = Math.min(H, y + h), p = (v, t) => Math.floor(v / t * 10000) / 100;
    return {x: p(x0, W), y: p(y0, H), w: p(x1 - x0, W), h: p(y1 - y0, H)};
};
const marksFile = (name, marks, extra = {}) => writeFileSync(`${out}/marks/${name}.marks.json`, `${JSON.stringify({categories, ...extra, marks}, null, 1)}\n`);
const figure = (name, caption, alt) => `<figure data-nbdev-marks="marks/${name}.marks.json"><figcaption>${caption}</figcaption><img src="img/${name}.webp" alt="${esc(alt)}"></figure>`;
const plain = (name, caption, alt) => `<figure class="real"><figcaption>${caption}</figcaption><img src="img/${name}.webp" alt="${esc(alt)}"></figure>`;

// 前言里用的局部图。
for (const c of crops) await webp(c.file, c.name, c.crop);
let top = "";
if (why) {
    for (const [k, extra] of [["draft", {}], ["real", {numbering: "parallel"}]]) {
        const {w, h} = await webp(why[k].file, `why-${k}`, why[k].crop);
        marksFile(`why-${k}`, why.items.map((i) => ({category: "g", box: percent(i[k].box, w, h), label: i[k].label})), extra);
    }
    count.g = why.items.length;
    top = `<section id="why"><h2>${esc(why.title)}</h2><p class="lead">${esc(why.lead)}</p><div class="pair" data-nbdev-compare>${figure("why-draft", "定稿", `${why.title}：定稿`)}${figure("why-real", "真机", `${why.title}：真机`)}</div></section>`;
}
const caps = await Promise.all(screens.map(async (s) => {
    const page = await (await browser.newContext({viewport, deviceScaleFactor: s.crop || s.cropSel ? 2 : 1.5})).newPage();
    page.setDefaultTimeout(6000);
    await page.goto(url); await page.waitForTimeout(500); await s.go?.(page); await page.waitForTimeout(800); await page.mouse.move(viewport.width - 5, viewport.height - 5);
    let clip = {x: 0, y: 0, ...viewport};
    if (s.crop) clip = {x: s.crop[0], y: s.crop[1], width: s.crop[2], height: s.crop[3]};
    if (s.cropSel) { const r = await page.locator(s.cropSel).boundingBox(); clip = {x: r.x - 24, y: r.y - 8, width: r.width + 48, height: r.height + 16}; }
    const boxes = await page.evaluate(locate, s.marks.map(({sel, text, starts, minWidth, pick, adjust}) => ({sel, text, starts, minWidth, pick, adjust})));
    const png = await page.screenshot({clip}); await page.close();
    return {clip, boxes, png};
}));
let body = "";
for (const [i, s] of screens.entries()) {
    const {clip, boxes, png} = caps[i]; await webp(png, s.id);
    if (s.real) await webp(s.real.file, `${s.id}-real`, s.real.crop);
    marksFile(s.id, s.marks.map((m, j) => {
        const b = boxes[j]; count[m.c]++;
        if (!b || b.y + b.h < clip.y || b.y > clip.y + clip.height || b.x > clip.x + clip.width) { missing.push(`${s.name}：${m.label}`); return null; }
        return {category: m.c, box: percent([b.x - clip.x - 3, b.y - clip.y - 3, b.w + 6, b.h + 6], clip.width, clip.height), label: m.label, reason: m.why, suggestion: m.act};
    }).filter(Boolean));
    const size = clip.width < 400 ? "narrow" : clip.width < 900 ? "mid" : "wide";
    body += `<section id="${s.id}" class="${size}"><h2>${esc(s.name)}</h2><div class="screen"${s.real ? " data-nbdev-compare" : ""}>${figure(s.id, "定稿", `${s.name}：定稿`)}${s.real ? plain(`${s.id}-real`, "现在的真机", `${s.name}：现在的真机`) : `<p class="none">真机没有这一页</p>`}</div></section>`;
}
await browser.close();
const links = [...nav, ...(why ? [["why", why.nav]] : []), ...screens.map((s) => [s.id, s.name])];
writeFileSync(`${out}/index.html`, `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>${esc(title)}</title>
<style>
${readFileSync(new URL("./board.css", import.meta.url), "utf8")}</style>
</head>
<body>
<nav>${links.map(([id, name]) => `<a href="#${id}">${esc(name)}</a>`).join("")}</nav>
${intro ? readFileSync(intro, "utf8") : ""}
<header id="marks"><h2>还原稿</h2><div data-nbdev-marks-legend></div></header>
${top}
${body}
<footer>${esc(footer)}</footer>
</body>
</html>
`);
console.log(JSON.stringify({count, missing}));
process.exit(missing.length ? 1 : 0);
