#!/usr/bin/env node
/**
 * 首次引导的主题缩略图（docs/specs/onboarding/first-run.md 第一步）：用生产构建起一个产品服务端，打开样例作品星瑕的写作景与第一章，
 * 按每个内置主题的亮、暗各截一张，裁出窗口左上角（窗体底、目录岛、标签与稿纸都在里面）、转成 WebP，写进
 * `src/plugins/onboarding/web/assets/thumbnails/<主题>-<明暗>.webp`。
 * 产品外观变了（主题配色、写作景版式）时重跑；`theme-thumbnails.test.ts` 只核对文件齐全与尺寸，不核对外观。
 *
 *   bun run build            # 先有 dist/server 与 dist/web
 *   node scripts/onboarding-thumbnails.ts                # 全部内置主题，一张约 10 秒
 *   node scripts/onboarding-thumbnails.ts nbook macos    # 只截写出的几个；各进程用自己的状态根，可以分几份并行
 *
 * 由 Node 运行（与 lab-shot 相同：Bun 下 Playwright 连接浏览器的握手会超时）。`sharp` 是仓库根的开发依赖（工作区里共用），本包不另声明。
 */

import {execFile} from "node:child_process";
import {mkdir, mkdtemp, rm, writeFile} from "node:fs/promises";
import {tmpdir} from "node:os";
import {join, resolve} from "node:path";
import {promisify} from "node:util";

import {chromium} from "@playwright/test";
import sharp from "sharp";

import {startProductServer} from "../e2e/fixtures.ts";

/** 内置主题：工作台的六个（`src/plugins/workbench/shared/themes.ts` 的 `BUILTIN_THEME_CONTRIBUTIONS`）与内置插件 theme-study 的书房。 */
const THEMES = ["nbook", "xiang", "nbook.theme-study.study", "macos", "eye-green", "eye-sepia", "moon-gray"] as const;
const asked = process.argv.slice(2);
const unknown = asked.filter((id) => !(THEMES as ReadonlyArray<string>).includes(id));
if (unknown.length > 0) throw new Error(`不是内置主题：${unknown.join("、")}`);
const APPEARANCES = ["light", "dark"] as const;
const PACKAGE_ROOT = resolve(import.meta.dirname, "..");
const CHAPTER = "好哥哥真难当";
const OUT = join(PACKAGE_ROOT, "src/plugins/onboarding/web/assets/thumbnails");
/** 4:3，与卡片的缩略图同一比例；只取左上角，卡片约 180 像素宽时目录、标签与正文的行仍分得开。 */
const VIEWPORT = {width: 1280, height: 960};
const CLIP = {x: 0, y: 0, width: 880, height: 660};
/** 卡片宽约 180（窄屏约 150）的三倍多，高分屏上不发虚。 */
const WIDTH = 640;

const tmp = await mkdtemp(join(tmpdir(), "nbook-onboarding-thumbnails-"));
const stateRoot = join(tmp, "state");
await mkdir(join(stateRoot, "user"), {recursive: true});
const projectDir = join(tmp, "xingxia");
const sample = await promisify(execFile)("bun", [join("scripts", "canon-sample.ts"), "--plot", "--tags", "--modules", projectDir], {cwd: PACKAGE_ROOT});
const {projectId} = JSON.parse(sample.stdout) as {projectId: string};
await writeFile(join(stateRoot, "projects.json"), JSON.stringify({schema: 1, projects: [{id: projectId, name: "星瑕", path: projectDir}]}));

const server = await startProductServer(stateRoot, {env: {HOME: tmp}});
const browser = await chromium.launch({channel: "chrome", headless: true});
try {
    await mkdir(OUT, {recursive: true});
    for (const theme of asked.length > 0 ? asked : THEMES) {
        for (const appearance of APPEARANCES) {
            await writeFile(join(stateRoot, "settings.json"), JSON.stringify({"nbook.workbench/theme": theme, "nbook.workbench/appearance": appearance}));
            const page = await browser.newPage({viewport: VIEWPORT, locale: "zh-CN"});
            await page.goto(new URL(`/?project=${encodeURIComponent("星瑕")}`, server.url).href);
            await page.locator("[data-workbench-mode-ready='true']").waitFor();
            await page.waitForFunction((wanted) => document.documentElement.dataset.nbAppearance === wanted, appearance);
            await page.locator("[data-chapters-view]").getByText(CHAPTER).first().click();
            await page.locator("[data-editor-tab]").filter({hasText: CHAPTER}).waitFor();
            await page.getByText("吃完再走，今天降温。").first().waitFor();
            await page.evaluate(() => document.fonts.ready.then(() => undefined));
            // 配色、场景图与换标签的动效各自到位的时刻不同：等连续两次截到的画面逐字节相同再收。
            let png = await page.screenshot({clip: CLIP});
            for (let settled = false, attempt = 0; !settled; attempt += 1) {
                if (attempt === 40) throw new Error(`${theme}-${appearance}：画面一直没有停下来`);
                await page.waitForTimeout(250);
                const next = await page.screenshot({clip: CLIP});
                settled = next.equals(png);
                png = next;
            }
            await sharp(png).resize({width: WIDTH}).webp({quality: 82}).toFile(join(OUT, `${theme}-${appearance}.webp`));
            await page.close();
            console.log(`${theme}-${appearance}.webp`);
        }
    }
} finally {
    await browser.close();
    await server.stop();
    await rm(tmp, {recursive: true, force: true});
}
