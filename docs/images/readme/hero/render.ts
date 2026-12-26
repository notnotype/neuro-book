#!/usr/bin/env bun
/**
 * 渲染根 README（中、英 × 浅、深）的四张 2:1 Hero Banner（2560×1280 WebP）。
 * 用法：在仓库根目录运行 `bun docs/images/readme/hero/render.ts`
 */

import {existsSync} from "node:fs";
import {mkdtemp, rm} from "node:fs/promises";
import {tmpdir} from "node:os";
import {dirname, join, resolve} from "node:path";
import {pathToFileURL} from "node:url";
import {chromium} from "playwright";

const HERO_DIR = dirname(resolve(import.meta.path));
const README_IMG_DIR = resolve(HERO_DIR, "..");
const TEMPLATE_URL = pathToFileURL(join(HERO_DIR, "template.html")).href;

const VARIANTS = [
    {lang: "zh", theme: "light", output: "hero-zh.webp"},
    {lang: "zh", theme: "dark", output: "hero-zh-dark.webp"},
    {lang: "en", theme: "light", output: "hero-en.webp"},
    {lang: "en", theme: "dark", output: "hero-en-dark.webp"},
] as const;

function findBrowserExecutable(): string | undefined {
    const candidates = [
        process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
        "/usr/bin/google-chrome-stable",
        "/usr/bin/google-chrome",
        "/usr/bin/chromium",
        "/usr/bin/chromium-browser",
    ];
    return candidates.find((p): p is string => Boolean(p && existsSync(p)));
}

const executablePath = findBrowserExecutable();
const scratch = await mkdtemp(join(tmpdir(), "nb-hero-render-"));
const browser = await chromium.launch(executablePath ? {executablePath} : {});

try {
    const context = await browser.newContext({
        viewport: {width: 1280, height: 640},
        deviceScaleFactor: 2,
    });
    const page = await context.newPage();

    for (const v of VARIANTS) {
        const url = `${TEMPLATE_URL}?lang=${v.lang}&theme=${v.theme}`;
        await page.goto(url, {waitUntil: "networkidle"});
        await page.evaluate(async () => {
            await document.fonts.ready;
            await Promise.all(
                Array.from(document.images).map((img) => {
                    if (img.complete) return Promise.resolve();
                    const {promise, resolve, reject} = Promise.withResolvers<void>();
                    img.addEventListener("load", () => resolve(), {once: true});
                    img.addEventListener("error", () => reject(new Error(`Image failed: ${img.src}`)), {once: true});
                    return promise;
                }),
            );
        });
        // 墨线在字体到齐以后才量、才画。
        await page.locator("html[data-ready]").waitFor({state: "attached"});

        const pngPath = join(scratch, `${v.output}.png`);
        const webpPath = join(README_IMG_DIR, v.output);
        await page.screenshot({path: pngPath, type: "png"});

        const enc = Bun.spawn(
            ["ffmpeg", "-y", "-loglevel", "error", "-i", pngPath, "-c:v", "libwebp", "-quality", "90", "-compression_level", "6", webpPath],
            {stderr: "pipe"},
        );
        const code = await enc.exited;
        if (code !== 0) {
            const err = await new Response(enc.stderr).text();
            throw new Error(`ffmpeg failed for ${v.output}: ${err}`);
        }
        console.log(`Rendered ${v.output}`);
    }
} finally {
    await browser.close();
    await rm(scratch, {recursive: true, force: true});
}
