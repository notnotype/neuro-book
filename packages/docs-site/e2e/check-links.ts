/**
 * 构建产物的断链检查：部署到根路径与子路径（GitHub Pages 项目页）两种构建都要跑。用法：
 *
 *     bun e2e/check-links.ts <dist 目录> <base> <站点地址>
 *     bun e2e/check-links.ts .vitepress/dist /neuro-book/ https://notnotype.github.io/neuro-book
 *
 * 查两类链接，都要落到 dist 里真实存在的文件：
 * - HTML 里以 `/` 开头的 href 与 src（页面、脚本、样式、字体、图标）：必须带 base；
 * - AI 与机器入口里的绝对地址（llms.txt、llms-full.txt、每页 .md、skill.md、agent-skills 索引、sitemap.xml）：
 *   以站点地址开头的都要能在 dist 里找到。
 * 另查这几样文件本身与 404.html、Pagefind 入口都在。有问题时逐条打印并以 1 退出。
 */
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

const [distArg = ".vitepress/dist", baseArg = "/", siteArg = "https://docs.neurobook.net"] = process.argv.slice(2);
const dist = distArg;
const base = baseArg.endsWith("/") ? baseArg : `${baseArg}/`;
const siteUrl = siteArg.replace(/\/+$/, "");

function walk(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name);
    return statSync(path).isDirectory() ? walk(path) : [path];
  });
}

/** 站内路径（不带 base）是否对应 dist 里的文件：cleanUrls 下 /a/b 对 a/b.html，目录对 index.html */
function resolves(path: string): boolean {
  const clean = decodeURIComponent(path.split(/[?#]/)[0]).replace(/^\/+/, "");
  if (clean === "") return existsSync(join(dist, "index.html"));
  const target = join(dist, clean);
  return (
    (existsSync(target) && statSync(target).isFile()) ||
    existsSync(`${target}.html`) ||
    existsSync(join(target, "index.html"))
  );
}

const problems: string[] = [];
const files = walk(dist);
let checked = 0;

for (const file of files.filter((f) => f.endsWith(".html"))) {
  const html = readFileSync(file, "utf8");
  for (const m of html.matchAll(/\s(?:href|src)="(\/[^"]*)"/g)) {
    const url = m[1];
    if (url.startsWith("//")) continue;
    checked++;
    if (!url.startsWith(base)) {
      problems.push(`${relative(dist, file)}：${url} 没带 base ${base}`);
      continue;
    }
    if (!resolves(url.slice(base.length - 1))) problems.push(`${relative(dist, file)}：${url} 找不到文件`);
  }
}

const machineFiles = [
  "llms.txt",
  "llms-full.txt",
  "skill.md",
  ".well-known/agent-skills/index.json",
  "sitemap.xml",
  "404.html",
  "pagefind/pagefind.js",
  "pagefind/pagefind-entry.json",
];
for (const name of machineFiles) if (!existsSync(join(dist, name))) problems.push(`缺少 ${name}`);

const escaped = siteUrl.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
// 站内路径只有 ASCII：遇到中文或全角标点就是句子接着往下写了
const absolute = new RegExp(`${escaped}(/[\\x21-\\x7e]*)?`, "g");
const textFiles = files.filter((f) => /\.(md|txt|json|xml)$/.test(f) && !relative(dist, f).startsWith("pagefind"));
for (const file of textFiles) {
  const text = readFileSync(file, "utf8");
  for (const m of text.matchAll(absolute)) {
    // 正文里讲地址写法的占位（<section>、<slug>）与句末标点不算链接
    const path = (m[1] ?? "/").replace(/[)\]"'`>]+.*$/, "").replace(/[.,;:]+$/, "");
    if (/[<>{}]|\/<|%3C/.test(path) || path.includes("<")) continue;
    checked++;
    if (!resolves(path)) problems.push(`${relative(dist, file)}：${siteUrl}${path} 找不到文件`);
  }
  if (siteUrl !== "https://docs.neurobook.net" && text.includes("https://docs.neurobook.net")) {
    problems.push(`${relative(dist, file)}：还留着写死的 https://docs.neurobook.net`);
  }
}

console.log(JSON.stringify({ dist, base, siteUrl, files: files.length, checked, problems: problems.length }, null, 1));
for (const p of problems.slice(0, 80)) console.log(`  ${p}`);
process.exit(problems.length ? 1 : 0);
