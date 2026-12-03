/**
 * 官方静态宣传站产物门禁（`bun run check:site`）：
 * 核对 `dist/site/` 满足上线前全部硬约束：
 * 1. 必选文件齐备（index.html、download/index.html、404.html、robots.txt、sitemap.xml、favicon.svg、appearance.js、og-card.jpg、LICENSE、THIRD-PARTY-NOTICES.txt），且无残留 `.vite/`；
 * 2. 零开发插件（Lab）标记与零本机绝对路径泄漏；
 * 3. 首屏入口（`index.html` 直接 `<script>` / `modulepreload` 引用的 JS）严格不含 ProseMirror、marked 与 Monaco，且主入口 JS gzip 不超预算；
 * 4. 预渲染 HTML 具备唯一 `<h1>`、`<main>`、`<title>`、`meta[name=description]`、`canonical`、`og:image` 与 `application/ld+json`；
 * 5. 可压缩静态资产均有配套 `.gz` 预压缩文件供 Nginx `gzip_static on` 使用。
 */
import {existsSync} from "node:fs";
import {readdir, readFile, stat} from "node:fs/promises";
import {extname, join, relative, resolve} from "node:path";
import {fileURLToPath} from "node:url";

import {DEVELOPMENT_MARKERS, FIRST_SCREEN_FORBIDDEN} from "./check-dist";

const REQUIRED_FILES = [
    "index.html",
    "download/index.html",
    "404.html",
    "robots.txt",
    "sitemap.xml",
    "favicon.svg",
    "appearance.js",
    "og-card.jpg",
    "LICENSE",
    "THIRD-PARTY-NOTICES.txt",
] as const;

const ENTRY_JS_GZIP_LIMIT_BYTES = 100 * 1024;
const TEXT_EXTS: Readonly<Record<string, true>> = {
    ".html": true,
    ".js": true,
    ".css": true,
    ".json": true,
    ".txt": true,
    ".xml": true,
    ".svg": true,
};
const GZ_REQUIRED_EXTS: Readonly<Record<string, true>> = {
    ".html": true,
    ".js": true,
    ".css": true,
    ".txt": true,
    ".xml": true,
    ".svg": true,
};

async function walkFiles(dir: string): Promise<string[]> {
    const out: string[] = [];
    for (const entry of await readdir(dir, {withFileTypes: true})) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) out.push(...(await walkFiles(full)));
        else if (entry.isFile()) out.push(full);
    }
    return out;
}

function collectPreloadScripts(html: string): string[] {
    const urls = new Set<string>();
    for (const m of html.matchAll(/<script[^>]+src="([^"]+\.js)"/gu)) urls.add(m[1]!);
    for (const m of html.matchAll(/<link[^>]+rel="modulepreload"[^>]+href="([^"]+\.js)"/gu)) urls.add(m[1]!);
    return [...urls].filter((u) => !u.endsWith("/appearance.js"));
}

async function main(): Promise<void> {
    const packageRoot = fileURLToPath(new URL("..", import.meta.url));
    const repoRoot = resolve(packageRoot, "..", "..");
    const distDir = join(packageRoot, "dist", "site");
    const failures: string[] = [];

    if (!existsSync(distDir)) {
        throw new Error("dist/site/ 不存在，请先运行 bun run build:site");
    }
    if (existsSync(join(distDir, ".vite"))) {
        failures.push("dist/site/.vite/ 未清理，不应随静态站对外发布");
    }

    for (const rel of REQUIRED_FILES) {
        if (!existsSync(join(distDir, rel))) {
            failures.push(`缺少必选静态产物：${rel}`);
        }
    }

    const allFiles = await walkFiles(distDir);
    const localPaths = [repoRoot, packageRoot];

    for (const file of allFiles) {
        const rel = relative(distDir, file);
        const ext = extname(file);
        if (GZ_REQUIRED_EXTS[ext] === true && !existsSync(`${file}.gz`)) {
            failures.push(`缺少 Nginx gzip_static 预压缩文件：${rel}.gz`);
        }
        if (TEXT_EXTS[ext] !== true || rel === "THIRD-PARTY-NOTICES.txt" || rel === "LICENSE") continue;
        const text = await readFile(file, "utf8");
        for (const marker of DEVELOPMENT_MARKERS) {
            if (text.includes(marker)) {
                failures.push(`静态产物含 Lab 开发标记 "${marker}"：${rel}`);
            }
        }
        for (const localPath of localPaths) {
            if (text.includes(localPath)) {
                failures.push(`静态产物含本机绝对路径：${rel}`);
            }
        }
    }

    for (const page of [
        {rel: "index.html", requireCanonical: true, requireJsonLd: true},
        {rel: "download/index.html", requireCanonical: true, requireJsonLd: true},
        {rel: "404.html", requireCanonical: false, requireJsonLd: false},
    ]) {
        const html = await readFile(join(distDir, page.rel), "utf8");
        const h1Count = (html.match(/<h1\b/gu) ?? []).length;
        if (h1Count !== 1) failures.push(`${page.rel} 的 <h1> 数量应为 1，实测为 ${String(h1Count)}`);
        if (!/<main\b/u.test(html)) failures.push(`${page.rel} 缺少 <main> 地标`);
        if (!/<title>[^<]+<\/title>/u.test(html)) failures.push(`${page.rel} 缺少有效 <title>`);
        if (!/<meta name="description" content="[^"]+"/u.test(html)) failures.push(`${page.rel} 缺少 meta description`);
        if (html.includes("<!--SITE_JSONLD-->") || html.includes("<!--SITE_PRERENDER-->")) {
            failures.push(`${page.rel} 存在未替换的预渲染占位注释`);
        }
        if (page.requireCanonical && !/<link rel="canonical" href="https:\/\/neurobook\.net\//u.test(html)) {
            failures.push(`${page.rel} 缺少 canonical 链接`);
        }
        if (page.requireJsonLd && !html.includes('type="application/ld+json"')) {
            failures.push(`${page.rel} 缺少 JSON-LD 结构化数据`);
        }
        if (!html.includes('src="/appearance.js"')) {
            failures.push(`${page.rel} 缺少首帧防闪烁外置脚本 /appearance.js`);
        }
    }

    const homeHtml = await readFile(join(distDir, "index.html"), "utf8");
    const entryScripts = collectPreloadScripts(homeHtml);
    if (entryScripts.length === 0) {
        failures.push("index.html 未解析出入口 JS 脚本");
    }
    let entryGzipTotal = 0;
    let mainEntryGzip = 0;
    for (const scriptUrl of entryScripts) {
        const rel = scriptUrl.replace(/^\//u, "");
        const abs = join(distDir, rel);
        if (!existsSync(abs)) {
            failures.push(`index.html 引用的脚本不存在：${rel}`);
            continue;
        }
        const js = await readFile(abs, "utf8");
        const gzBytes = (await stat(`${abs}.gz`)).size;
        entryGzipTotal += gzBytes;
        if (/assets\/index-[^/]+\.js$/u.test(rel)) mainEntryGzip = gzBytes;
        for (const forbidden of [...FIRST_SCREEN_FORBIDDEN, "monaco-editor"]) {
            if (js.includes(forbidden)) {
                failures.push(`首屏入口脚本 ${rel} 夹带重型禁止模块标记 "${forbidden}"`);
            }
        }
        if (/HomepageDesk|MarkdownControl|MonacoControl/u.test(rel)) {
            failures.push(`首屏 index.html 不应预加载重型工作台 chunk：${rel}`);
        }
    }
    if (mainEntryGzip > ENTRY_JS_GZIP_LIMIT_BYTES) {
        failures.push(`首屏主入口 JS gzip 体积 ${(mainEntryGzip / 1024).toFixed(1)} KB 超出预算 ${(ENTRY_JS_GZIP_LIMIT_BYTES / 1024).toFixed(0)} KB`);
    }

    if (failures.length > 0) {
        console.error("[check:site] 失败：\n" + failures.map((item) => `  - ${item}`).join("\n"));
        process.exit(1);
    }

    console.log(
        `[check:site] 通过：${String(allFiles.length)} 个文件，首屏入口 ${String(entryScripts.length)} 个 JS（主入口 ${(mainEntryGzip / 1024).toFixed(1)} KB gzip，合计 ${(entryGzipTotal / 1024).toFixed(1)} KB gzip），0 Lab 标记，0 重型首屏泄漏`,
    );
}

if (import.meta.main) {
    await main();
}
