/**
 * 官网静态产物后处理与预渲染脚本（`bun run build:site` 的第二步）：
 * 1. 基于 `dist/site/index.html` 与 `release-manifest.json` 产出 `/index.html`、`/download/index.html`、`/404.html`，
 *    每页带专属 `<title>`、`<meta name="description">`、`canonical`、OG/Twitter、JSON-LD 与首屏语义 HTML 降级正文；
 * 2. 产出 `/robots.txt`、`/sitemap.xml`、`/LICENSE`、`/THIRD-PARTY-NOTICES.txt`（整合 `.vite/license.json` + 字体 OFL + 品牌图标声明）；
 * 3. 清理构建中间目录 `.vite/`；
 * 4. 对全部可压缩文本资产预生成 `.gz` 文件供 VPS Nginx `gzip_static on` 零 CPU 开销发送。
 */
import {copyFile, mkdir, readdir, readFile, rm, stat, writeFile} from "node:fs/promises";
import {extname, join} from "node:path";
import {fileURLToPath} from "node:url";

import type {SiteReleaseManifest} from "../../src/site/web/release-manifest";

const ORIGIN = "https://neurobook.net";
const COMPRESSIBLE_EXTS: Readonly<Record<string, true>> = {
    ".html": true,
    ".js": true,
    ".css": true,
    ".svg": true,
    ".txt": true,
    ".xml": true,
    ".json": true,
};

interface ViteLicenseEntry {
    readonly name?: string;
    readonly version?: string;
    readonly license?: string;
    readonly author?: string | {readonly name?: string};
    readonly licenseText?: string;
}

function escapeHtml(text: string): string {
    return text
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;");
}

function formatMb(bytes: number): string {
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

function buildJsonLd(manifest: SiteReleaseManifest, pageUrl: string): string {
    const data = {
        "@context": "https://schema.org",
        "@type": "SoftwareApplication",
        "name": "NeuroBook",
        "alternateName": "NeuroBook 创意写作 IDE",
        "applicationCategory": "DesktopEnhancementApplication",
        "operatingSystem": "Windows 10+, macOS 13+ (Apple Silicon), Linux (CLI)",
        "softwareVersion": manifest.latest.version,
        "datePublished": manifest.latest.publishedAt.slice(0, 10),
        "url": pageUrl,
        "downloadUrl": `${ORIGIN}/download`,
        "license": "https://www.gnu.org/licenses/agpl-3.0.html",
        "isAccessibleForFree": true,
        "offers": {
            "@type": "Offer",
            "price": "0",
            "priceCurrency": "CNY",
        },
        "author": {
            "@type": "Organization",
            "name": "notnotype",
            "url": "https://github.com/notnotype/neuro-book",
        },
        "description": "面向长篇小说的本地优先创意写作 IDE：Markdown 写作工作台、随章节演化的活设定、剧情脉络、星璃搭档与自带 API Key 模型接入。",
    };
    return `<script type="application/ld+json">${JSON.stringify(data)}</script>`;
}

function homeFallbackHtml(manifest: SiteReleaseManifest): string {
    const ver = escapeHtml(manifest.latest.version);
    const tag = escapeHtml(manifest.latest.tag);
    return [
        `<main data-prerender="home" style="max-width:860px;margin:0 auto;padding:64px 24px;line-height:1.8;">`,
        `<p>From words to world.</p>`,
        `<h1>每一个世界，都从一行字开始。</h1>`,
        `<p>写长篇小说的工作区：正文、随章节变化的设定和 AI 搭档星璃在同一个窗口里，作品是你电脑上的 Markdown 文件。</p>`,
        `<p><a href="/download">下载桌面端（v${ver}）</a> · <a href="${escapeHtml(manifest.latest.releaseUrl)}">GitHub Releases（${tag}）</a> · <a href="https://account.neurobook.net/privacy">隐私政策</a> · <a href="https://account.neurobook.net/terms">服务条款</a></p>`,
        `<section><h2>只写正文，设定跟着章节变。</h2><p>按章节推进查看同一人物的物品、盘缠、体征与关系演化，每条事实均可溯源至原章节。</p></section>`,
        `<section><h2>随便倒叙插叙，因果不断线。</h2><p>现版已交付秘密、伏笔与目标三张剧情表及世界线内核；双树交互视图持续开发中。</p></section>`,
        `<section><h2>可先经你审批，再落纸修改。</h2><p>星璃写作搭档支持翻查前文、设定工具与多路查证，按模式与权限规则控制写入审批。</p></section>`,
        `<section><h2>一切皆插件。</h2><p>从纯净内核到自定义书房皮肤与第三方扩展，工作台每个区域皆可自由装卸。</p></section>`,
        `<section><h2>用你的密钥，直连自选模型。</h2><p>支持 50 余套云端服务商、OpenAI 兼容网关与本机模型模板，平台 0% 加价；作品文件以标准 Markdown 存在你的硬盘里，仅在启用云模型时按需发往所选服务商。</p></section>`,
        `<section><h2>动手之前，你可能想确认的四件事。</h2><p>支持从 Word / Scrivener / Obsidian 迁移 Markdown；不配 AI 可全程断网免费写作；BYOK 按服务商原价计费；无需注册账号即可开始写作。</p></section>`,
        `</main>`,
        `<footer data-prerender="footer" style="max-width:860px;margin:0 auto;padding:24px;font-size:13px;opacity:0.8;">`,
        `<p>© 2026 notnotype · v${ver} · 代码遵循 <a href="/LICENSE">AGPL-3.0-only</a> 开源 · <a href="/THIRD-PARTY-NOTICES.txt">第三方许可</a></p>`,
        `</footer>`,
    ].join("");
}

function downloadFallbackHtml(manifest: SiteReleaseManifest): string {
    const latest = manifest.latest;
    const rows: string[] = [];
    const pushAsset = (label: string, asset: typeof latest.assets.winSetup): void => {
        if (asset === null) return;
        const note = asset.fallback ? `（最新 ${latest.tag} 暂缺，已回退至 ${asset.tag}）` : "";
        rows.push(`<li><strong>${escapeHtml(label)}</strong>${escapeHtml(note)}：<a href="${escapeHtml(asset.url)}">${escapeHtml(asset.name)}</a>（${formatMb(asset.sizeBytes)}）${asset.sha256 ? ` · SHA-256: <code>${escapeHtml(asset.sha256)}</code>` : ""}</li>`);
    };
    pushAsset("Windows x64 安装版", latest.assets.winSetup);
    pushAsset("Windows x64 便携版", latest.assets.winPortable);
    pushAsset("macOS Apple Silicon 预览版", latest.assets.macosArm64);
    return [
        `<main data-prerender="download" style="max-width:860px;margin:0 auto;padding:64px 24px;line-height:1.8;">`,
        `<p><a href="/">← 返回 NeuroBook 首页</a></p>`,
        `<h1>下载 NeuroBook 桌面端与命令行版本。</h1>`,
        `<p>当前最新发行版本：${escapeHtml(latest.tag)}（发布日期 ${escapeHtml(latest.publishedAt.slice(0, 10))}），代码遵循 AGPL-3.0-only 开源免费。</p>`,
        `<ul>${rows.join("")}</ul>`,
        `<p>命令行安装（需 Bun ≥1.4.4）：<code>bun add -g @notnotype/neuro-book &amp;&amp; nbook</code></p>`,
        `<p>桌面安装包暂未签名，首次启动请核对 SHA-256 并按 Windows SmartScreen 或 macOS Gatekeeper 提示放行。</p>`,
        `<p>对应源码：<a href="${escapeHtml(latest.sourceTreeUrl)}">${escapeHtml(latest.tag)} 源码树</a> · <a href="${escapeHtml(latest.sourceTarballUrl)}">源码压缩包</a> · <a href="/LICENSE">AGPL-3.0-only</a> · <a href="/THIRD-PARTY-NOTICES.txt">第三方许可</a></p>`,
        `</main>`,
    ].join("");
}

function notFoundFallbackHtml(): string {
    return `<main data-prerender="404" style="max-width:720px;margin:0 auto;padding:80px 24px;text-align:center;"><h1>页面走失了。</h1><p><a href="/">回到首页</a> · <a href="/download">前往下载中心</a></p></main>`;
}

function replaceMeta(
    html: string,
    opts: {
        readonly title: string;
        readonly description: string;
        readonly canonical?: string;
        readonly ogUrl?: string;
        readonly robots?: string;
        readonly jsonLd?: string;
        readonly body: string;
    },
): string {
    let out = html
        .replace(/<title>[^<]*<\/title>/u, `<title>${escapeHtml(opts.title)}</title>`)
        .replace(/<meta name="description" content="[^"]*"\s*\/>/u, `<meta name="description" content="${escapeHtml(opts.description)}" />`)
        .replace(/<meta property="og:title" content="[^"]*"\s*\/>/u, `<meta property="og:title" content="${escapeHtml(opts.title)}" />`)
        .replace(/<meta property="og:description" content="[^"]*"\s*\/>/u, `<meta property="og:description" content="${escapeHtml(opts.description)}" />`)
        .replace(/<meta name="twitter:title" content="[^"]*"\s*\/>/u, `<meta name="twitter:title" content="${escapeHtml(opts.title)}" />`)
        .replace(/<meta name="twitter:description" content="[^"]*"\s*\/>/u, `<meta name="twitter:description" content="${escapeHtml(opts.description)}" />`);

    if (opts.canonical !== undefined) {
        out = out.replace(/<link rel="canonical" href="[^"]*"\s*\/>/u, `<link rel="canonical" href="${escapeHtml(opts.canonical)}" />`);
    } else {
        out = out.replace(/\s*<link rel="canonical" href="[^"]*"\s*\/>/u, "");
    }
    if (opts.ogUrl !== undefined) {
        out = out.replace(/<meta property="og:url" content="[^"]*"\s*\/>/u, `<meta property="og:url" content="${escapeHtml(opts.ogUrl)}" />`);
    }
    const extraHead = [
        opts.robots ? `<meta name="robots" content="${escapeHtml(opts.robots)}" />` : "",
        opts.jsonLd ?? "",
    ].filter(Boolean).join("\n    ");
    out = out.replace("<!--SITE_JSONLD-->", extraHead);
    out = out.replace("<!--SITE_PRERENDER-->", opts.body);
    return out;
}

async function generateThirdPartyNotices(distDir: string, packageRoot: string): Promise<string> {
    const lines: string[] = [
        "NeuroBook Official Website (https://neurobook.net/) — Third-Party Software, Font & Brand Notices",
        "================================================================================================",
        "",
        "NeuroBook source code is licensed under AGPL-3.0-only (see /LICENSE).",
        "NeuroBook brand marks and character '星璃 · Lyra' retain all rights (see BRAND.md in repository).",
        "",
        "--- Fonts ---",
        (await readFile(join(packageRoot, "src", "site", "web", "fonts", "OFL-SourceHanSerif.txt"), "utf8")).trim(),
        "",
        "Fraunces (Latin subset bundled via @notnotype/nb-ui) — SIL Open Font License 1.1",
        "Copyright 2020 The Fraunces Project Authors (https://github.com/undercasetype/Fraunces)",
        "",
        "--- Brand Icons Disclaimer ---",
        "Monochrome provider brand marks displayed in the Compatibility section are sourced via",
        "@lobehub/icons-static-svg (MIT License) for protocol compatibility illustration only.",
        "All third-party trademarks and logos belong to their respective owners.",
        "",
        "--- Bundled Third-Party Packages ---",
    ];

    const licenseJsonPath = join(distDir, ".vite", "license.json");
    try {
        const raw = JSON.parse(await readFile(licenseJsonPath, "utf8")) as {dependencies?: ViteLicenseEntry[]} | ViteLicenseEntry[];
        const list = Array.isArray(raw) ? raw : raw.dependencies ?? [];
        const seen = new Set<string>();
        for (const item of list) {
            const name = item.name ?? "unknown";
            const version = item.version ?? "";
            const key = `${name}@${version}`;
            if (seen.has(key)) continue;
            seen.add(key);
            lines.push("");
            lines.push(`Package: ${name}${version ? ` (${version})` : ""}`);
            if (item.license) lines.push(`License: ${item.license}`);
            if (typeof item.author === "string" && item.author.trim() !== "") lines.push(`Author: ${item.author.trim()}`);
            else if (typeof item.author === "object" && item.author?.name) lines.push(`Author: ${item.author.name}`);
            if (item.licenseText) {
                lines.push(item.licenseText.trim().slice(0, 1500));
            }
        }
    } catch {
        lines.push("(No external Vite license manifest generated.)");
    }

    lines.push("");
    return lines.join("\n");
}

async function precompressDir(dir: string): Promise<number> {
    let count = 0;
    const entries = await readdir(dir, {withFileTypes: true});
    for (const entry of entries) {
        const full = join(dir, entry.name);
        if (entry.isDirectory()) {
            count += await precompressDir(full);
            continue;
        }
        if (!entry.isFile()) continue;
        if (COMPRESSIBLE_EXTS[extname(entry.name)] !== true) continue;
        const data = await readFile(full);
        const gz = Bun.gzipSync(data, {level: 9});
        await writeFile(`${full}.gz`, gz);
        count += 1;
    }
    return count;
}

async function main(): Promise<void> {
    const packageRoot = fileURLToPath(new URL("../..", import.meta.url));
    const repoRoot = join(packageRoot, "..", "..");
    const distDir = join(packageRoot, "dist", "site");
    const manifest = JSON.parse(await readFile(join(packageRoot, "src", "site", "web", "release-manifest.json"), "utf8")) as SiteReleaseManifest;
    const templateHtml = await readFile(join(distDir, "index.html"), "utf8");

    const homeHtml = replaceMeta(templateHtml, {
        title: "NeuroBook — 面向长篇小说的本地优先创意写作 IDE",
        description: "正文、随章节演化的活设定与写作搭档星璃在同一个窗口里；纯本地 Markdown 文件，自带 API Key 直连自选模型，AGPL-3.0 开源免费。",
        canonical: `${ORIGIN}/`,
        ogUrl: `${ORIGIN}/`,
        jsonLd: buildJsonLd(manifest, `${ORIGIN}/`),
        body: homeFallbackHtml(manifest),
    });
    await writeFile(join(distDir, "index.html"), homeHtml, "utf8");

    const downloadDir = join(distDir, "download");
    await mkdir(downloadDir, {recursive: true});
    const downloadHtml = replaceMeta(templateHtml, {
        title: `下载 NeuroBook v${manifest.latest.version} — Windows / macOS / 命令行官方发行包`,
        description: `下载 NeuroBook ${manifest.latest.tag}：Windows x64 安装版与便携版、macOS Apple Silicon 预览版、SHA-256 校验和与 AGPL-3.0 对应源码。`,
        canonical: `${ORIGIN}/download`,
        ogUrl: `${ORIGIN}/download`,
        jsonLd: buildJsonLd(manifest, `${ORIGIN}/download`),
        body: downloadFallbackHtml(manifest),
    });
    await writeFile(join(downloadDir, "index.html"), downloadHtml, "utf8");

    const notFoundHtml = replaceMeta(templateHtml, {
        title: "页面走失了 — NeuroBook",
        description: "你访问的地址不在 NeuroBook 官网中。",
        robots: "noindex",
        body: notFoundFallbackHtml(),
    });
    await writeFile(join(distDir, "404.html"), notFoundHtml, "utf8");

    const lastmod = manifest.latest.publishedAt.slice(0, 10);
    await writeFile(join(distDir, "robots.txt"), `User-agent: *\nAllow: /\n\nSitemap: ${ORIGIN}/sitemap.xml\n`, "utf8");
    await writeFile(
        join(distDir, "sitemap.xml"),
        [
            '<?xml version="1.0" encoding="UTF-8"?>',
            '<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">',
            `  <url><loc>${ORIGIN}/</loc><lastmod>${lastmod}</lastmod><priority>1.0</priority></url>`,
            `  <url><loc>${ORIGIN}/download</loc><lastmod>${lastmod}</lastmod><priority>0.9</priority></url>`,
            "</urlset>",
            "",
        ].join("\n"),
        "utf8",
    );

    await copyFile(join(repoRoot, "LICENSE"), join(distDir, "LICENSE"));
    const notices = await generateThirdPartyNotices(distDir, packageRoot);
    await writeFile(join(distDir, "THIRD-PARTY-NOTICES.txt"), notices, "utf8");

    await rm(join(distDir, ".vite"), {recursive: true, force: true});

    const gzCount = await precompressDir(distDir);
    const totalStat = await stat(join(distDir, "index.html"));
    console.log(`[site:prerender] 完成预渲染（index.html ${String(totalStat.size)} B，含 /download、404、robots、sitemap、LICENSE、THIRD-PARTY-NOTICES，预压缩 ${String(gzCount)} 个 .gz 文件）`);
}

if (import.meta.main) {
    await main();
}
