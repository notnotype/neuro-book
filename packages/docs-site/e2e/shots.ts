/**
 * 验收截图与外观红线检查：对构建产物（vitepress preview）按三档视口截图，并量出
 * 控制台与页面错误、水平溢出、斜体、左侧色条。用法：
 *
 *     bun e2e/shots.ts <站点根地址> <输出目录> [路径…]
 *
 * 检查结果打印为 JSON，有任何一项不为零时以 1 退出。截图给人看，不做像素比对。
 */
import { chromium, type Page } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const [base = "http://localhost:4791", outDir = "/tmp/w74-shots", ...paths] = process.argv.slice(2);
const targets = paths.length ? paths : ["/", "/tutorials/world-engine", "/reference/uri-schemes", "/guides/pet"];
const VIEWPORTS = [
  { name: "1440-light", width: 1440, height: 900, theme: "light" },
  { name: "1440-dark", width: 1440, height: 900, theme: "dark" },
  { name: "390-light", width: 390, height: 844, theme: "light" },
] as const;

mkdirSync(outDir, { recursive: true });

/** 页内量：水平溢出、斜体、左侧色条（只算有宽度且不透明的左边框，四边同宽的整圈边框不算） */
async function audit(page: Page) {
  return page.evaluate(() => {
    const doc = document.documentElement;
    const overflow = doc.scrollWidth - doc.clientWidth;
    const italic: string[] = [];
    const leftBar: string[] = [];
    for (const el of Array.from(document.querySelectorAll<HTMLElement>("body *"))) {
      const cs = getComputedStyle(el);
      if (cs.fontStyle !== "normal" && el.textContent?.trim()) italic.push(el.tagName + "." + el.className);
      const lw = parseFloat(cs.borderLeftWidth);
      if (lw > 0 && cs.borderLeftStyle !== "none" && cs.borderLeftColor !== "rgba(0, 0, 0, 0)") {
        const same =
          cs.borderLeftWidth === cs.borderRightWidth &&
          cs.borderLeftWidth === cs.borderTopWidth &&
          cs.borderLeftColor === cs.borderRightColor;
        if (!same) leftBar.push(el.tagName + "." + el.className);
      }
    }
    return { overflow, italic: italic.slice(0, 5), leftBar: leftBar.slice(0, 5) };
  });
}

/**
 * T6 两个小组件接的是真实世界引擎：读到第 4 句（订蛋糕）时存款 21,500；蛋糕改成 2,000 后核对提醒消失、余额 19,800。
 * 数字与页面里的 AI 等价表一致，等价表就是这里的期望值。
 */
async function checkWorldEngine(page: Page): Promise<string[]> {
  const problems: string[] = [];
  const replay = page.locator('[data-widget="CanonReadingReplay"]');
  await replay.locator(".char-row").nth(2).locator(".char-val").filter({ hasNotText: "…" }).waitFor({ timeout: 15000 });
  await replay.getByRole("option").nth(3).click();
  const deposit = await replay.locator(".char-row").nth(2).locator(".char-val").textContent();
  if (deposit?.trim() !== "21,500") problems.push(`读到订蛋糕时存款应为 21,500，实际 ${deposit}`);
  const ledger = page.locator('[data-widget="CanonLedgerPlayground"]');
  await ledger.locator(".reconcile-banner").waitFor({ timeout: 15000 });
  const before = await ledger.locator(".reconcile-banner").textContent();
  if (!before?.includes("21,500")) problems.push(`蛋糕 300 时提醒里应有 21,500：${before}`);
  await ledger.getByRole("button", { name: "2,000" }).click();
  await ledger.locator(".reconcile-banner.matched").waitFor({ timeout: 15000 });
  const bal = await ledger.locator(".ledger-row.editable .ledger-bal").textContent();
  if (bal?.trim() !== "19,800") problems.push(`蛋糕 2,000 时余额应为 19,800，实际 ${bal}`);
  return problems;
}

const browser = await chromium.launch({ channel: "chrome" });
const report: Record<string, unknown>[] = [];
let failed = false;
for (const vp of VIEWPORTS) {
  const context = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, deviceScaleFactor: 1 });
  await context.addInitScript((t) => localStorage.setItem("nb-docs-theme", t), vp.theme);
  for (const path of targets) {
    const page = await context.newPage();
    const errors: string[] = [];
    page.on("pageerror", (e) => errors.push(`pageerror: ${e.message}`));
    page.on("console", (m) => {
      if (m.type() === "error" && !m.text().startsWith("Failed to load resource")) errors.push(`console: ${m.text()}`);
    });
    page.on("response", (r) => {
      if (r.status() >= 400) errors.push(`http ${r.status()}: ${r.url()}`);
    });
    await page.goto(base + path, { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(600);
    if (path === "/tutorials/world-engine" && vp.name === "1440-light") {
      errors.push(...(await checkWorldEngine(page)));
      await page.locator('[data-widget="CanonReadingReplay"]').scrollIntoViewIfNeeded();
      await page.waitForTimeout(300);
      await page.screenshot({ path: join(outDir, `${vp.name}-t6-widgets.png`) });
    }
    const result = await audit(page);
    const slug = path === "/" ? "home" : path.slice(1).replace(/\//g, "-");
    await page.screenshot({ path: join(outDir, `${vp.name}-${slug}.png`), fullPage: false });
    if (path === "/") {
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.waitForTimeout(300);
      await page.screenshot({ path: join(outDir, `${vp.name}-${slug}-bottom.png`) });
    }
    const row = { viewport: vp.name, path, errors, ...result };
    if (errors.length || result.overflow > 0 || result.italic.length || result.leftBar.length) failed = true;
    report.push(row);
    await page.close();
  }
  await context.close();
}
await browser.close();
console.log(JSON.stringify(report, null, 1));
process.exit(failed ? 1 : 0);
