#!/usr/bin/env node
/**
 * 归档海报无头浏览器截图助手（w00022/t30 Phase 3）：
 * 由 Node 执行（Bun 下 Playwright 连接本机 Chrome 的 CDP 握手会超时，遵循 `docs/testing/README.md` 约定）。
 *
 * 从 stdin 读入 JSON 任务列表：
 *   { tasks: Array<{ url: string; outPath: string; width?: number; height?: number }> }
 * 对每项导航至 `/lab?embed=1&...`，等待 `window.__nbLab?.state().ready`，用 CDP 直接输出清晰 WebP 写入 `outPath`，
 * 最后向 stdout 打印一行 JSON 结果：{ results: Array<{ outPath: string; ok: boolean; error?: string; bytes?: number }> }。
 */

import {mkdir, writeFile} from "node:fs/promises";
import {dirname, resolve} from "node:path";
import {chromium} from "playwright-core";

async function readStdin() {
    const chunks = [];
    for await (const chunk of process.stdin) {
        chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString("utf8");
}

function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
}

async function main() {
    const raw = await readStdin();
    const payload = JSON.parse(raw);
    const tasks = Array.isArray(payload?.tasks) ? payload.tasks : [];
    const browserExecutable = typeof payload?.browserExecutable === "string" && payload.browserExecutable.trim() !== ""
        ? resolve(payload.browserExecutable)
        : null;

    const results = [];
    if (tasks.length === 0) {
        process.stdout.write(`${JSON.stringify({results})}\n`);
        return;
    }

    const browser = await chromium.launch(
        browserExecutable
            ? {executablePath: browserExecutable, headless: true}
            : {channel: "chrome", headless: true},
    );

    try {
        const context = await browser.newContext({viewport: {width: 1280, height: 900}, deviceScaleFactor: 1});
        for (const task of tasks) {
            const page = await context.newPage();
            try {
                const vpWidth = clamp(Number(task.width) || 1200, 320, 1920);
                const vpHeight = clamp(Number(task.height) || 900, 240, 2400);
                await page.setViewportSize({width: vpWidth, height: vpHeight});
                await page.goto(task.url, {waitUntil: "domcontentloaded", timeout: 90_000});

                const outcome = await page.waitForFunction(() => {
                    const lab = window.__nbLab;
                    if (!lab) return false;
                    const state = lab.state();
                    if (state.loadError) return {ok: false, error: state.loadError};
                    return state.ready ? {ok: true} : false;
                }, undefined, {timeout: 60_000});
                const settled = await outcome.jsonValue();
                if (!settled || !settled.ok) {
                    throw new Error(settled?.error || "Lab 组件加载失败");
                }

                await page.evaluate(async () => {
                    await document.fonts?.ready;
                    await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
                });

                const box = await page.evaluate(() => {
                    const target = document.querySelector("[data-lab-canvas]") || document.querySelector("[data-lab-stage]") || document.body;
                    const rect = target.getBoundingClientRect();
                    return {
                        x: Math.max(0, Math.floor(rect.left)),
                        y: Math.max(0, Math.floor(rect.top)),
                        width: Math.ceil(rect.width),
                        height: Math.ceil(rect.height),
                    };
                });

                const clipWidth = clamp(box.width || vpWidth, 64, vpWidth);
                const clipHeight = clamp(box.height || 400, 64, 2400);
                if (clipHeight > vpHeight) {
                    await page.setViewportSize({width: vpWidth, height: clipHeight + 32});
                }

                const cdp = await context.newCDPSession(page);
                const {data} = await cdp.send("Page.captureScreenshot", {
                    format: "webp",
                    quality: 88,
                    clip: {x: box.x, y: box.y, width: clipWidth, height: clipHeight, scale: 1},
                });
                const bytes = Buffer.from(data, "base64");
                await mkdir(dirname(task.outPath), {recursive: true});
                await writeFile(task.outPath, bytes);
                results.push({outPath: task.outPath, ok: true, bytes: bytes.length});
            } catch (error) {
                results.push({
                    outPath: task.outPath,
                    ok: false,
                    error: error instanceof Error ? error.message : String(error),
                });
            } finally {
                await page.close();
            }
        }
    } finally {
        await browser.close();
    }

    process.stdout.write(`${JSON.stringify({results})}\n`);
}

main().catch((error) => {
    process.stderr.write(`${error instanceof Error ? error.stack || error.message : String(error)}\n`);
    process.exit(1);
});
