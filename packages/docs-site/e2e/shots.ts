/**
 * 验收截图与外观红线检查：对构建产物（vitepress preview）按三档视口截图，并量出
 * 控制台与页面错误、水平溢出、斜体、左侧色条。用法：
 *
 *     bun e2e/shots.ts <站点根地址（含 base）> <输出目录> [路径…]
 *     bun e2e/shots.ts http://localhost:4791/neuro-book /tmp/w74-shots
 *
 * 每页截首屏；挂了小组件的页面再逐个把小组件滚进视口截元素图（亮、暗与 390 三档）。接真实引擎的小组件另做交互断言
 * （T6 两个、时间约束、条目三视图），⌘K 检索在三档下各搜一次、核对 Pagefind 全文结果、高亮摘要、键盘选择与 Esc 关闭。
 * 检查结果打印为 JSON，有任何一项不为零时以 1 退出。截图给人看，不做像素比对。
 */
import { chromium, type Page } from "playwright";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const [base = "http://localhost:4791", outDir = "/tmp/w74-shots", ...paths] = process.argv.slice(2);
const WIDGET_PAGES = [
  "/tutorials/overview",
  "/tutorials/connect-model",
  "/tutorials/first-help",
  "/tutorials/world-engine",
  "/tutorials/secrets-foreshadowing",
  "/tutorials/safe-workspace",
  "/guides/subagents",
  "/guides/canon-time",
  "/guides/canon-entries",
  "/guides/worldlines",
  "/build/first-plugin",
  "/reference/uri-schemes",
  "/ai/read-with-ai",
  "/ai/llms-and-sitemap",
  "/ai/docs-skill",
];
const targets = paths.length ? paths : ["/", ...WIDGET_PAGES, "/guides/pet"];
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
    // 小组件里自己横向滚动的宽表不算页面溢出，但小组件外壳本身不能比正文宽
    const widgetOverflow: string[] = [];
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
    for (const shell of Array.from(document.querySelectorAll<HTMLElement>(".widget-shell"))) {
      const body = shell.querySelector<HTMLElement>(".widget-body");
      if (body && body.scrollWidth > body.clientWidth + 1) widgetOverflow.push(shell.dataset.widget ?? "?");
    }
    return { overflow, italic: italic.slice(0, 5), leftBar: leftBar.slice(0, 5), widgetOverflow };
  });
}

/**
 * T6 两个小组件接的是真实世界引擎：读到第 4 句（订蛋糕）时存款 21,500；蛋糕改成 2,000 后核对提醒消失、余额 19,800。
 * 数字与页面里的 AI 等价表一致，等价表就是这里的期望值。
 */
async function checkWorldEngine(page: Page): Promise<string[]> {
  const problems: string[] = [];
  const replay = page.locator('[data-widget="CanonReadingReplay"]');
  await replay.locator(".char-row").nth(2).locator(".char-val").filter({ hasNotText: "…" }).waitFor({ timeout: 20000 });
  await replay.getByRole("option").nth(3).click();
  const deposit = await replay.locator(".char-row").nth(2).locator(".char-val").textContent();
  if (deposit?.trim() !== "21,500") problems.push(`读到订蛋糕时存款应为 21,500，实际 ${deposit}`);
  const ledger = page.locator('[data-widget="CanonLedgerPlayground"]');
  await ledger.locator(".reconcile-banner").waitFor({ timeout: 20000 });
  const before = await ledger.locator(".reconcile-banner").textContent();
  if (!before?.includes("21,500")) problems.push(`蛋糕 300 时提醒里应有 21,500：${before}`);
  await ledger.getByRole("button", { name: "2,000" }).click();
  await ledger.locator(".reconcile-banner.matched").waitFor({ timeout: 20000 });
  const bal = await ledger.locator(".ledger-row.editable .ledger-bal").textContent();
  if (bal?.trim() !== "19,800") problems.push(`蛋糕 2,000 时余额应为 19,800，实际 ${bal}`);
  return problems;
}

/** 时间约束：nb-time 在浏览器里算出 B 的范围；制造矛盾后城门线三件事卷入冲突环，旧事线照常 */
async function checkTime(page: Page): Promise<string[]> {
  const problems: string[] = [];
  const w = page.locator('[data-widget="TimeConstraintPlayground"]');
  if (!(await w.textContent())?.includes("王历612年霜月7日～王历612年霜月14日")) problems.push("时间约束：B 的范围不是 霜月7日～14日");
  await w.getByRole("switch").click();
  await w.locator(".tcp-conflict").nth(2).waitFor({ timeout: 5000 });
  const conflicts = await w.locator(".tcp-conflict").count();
  if (conflicts !== 3) problems.push(`时间约束：矛盾后应有 3 件事冲突，实际 ${conflicts}`);
  if (!(await w.textContent())?.includes("王历597年春月1日")) problems.push("时间约束：矛盾后旧事线的 X 不该受影响");
  await w.getByRole("switch").click();
  return problems;
}

/** 条目三视图：nb-canon 在浏览器里渲染出第 2 章末尾的魔力 3,110 与 AI 版的带值写法 */
async function checkAnatomy(page: Page): Promise<string[]> {
  const problems: string[] = [];
  const w = page.locator('[data-widget="CanonEntryAnatomy"]');
  await w.locator(".cea-line").first().waitFor({ timeout: 20000 });
  if (!(await w.textContent())?.includes("魔力 3,110")) problems.push("条目三视图：作者视图里没有 魔力 3,110");
  await w.getByRole("tab", { name: "AI 读到的带值写法" }).click();
  await w.locator(".cea-code").first().waitFor();
  if (!(await w.textContent())?.includes('<If test="panel.存款 < 30000" value="true">')) problems.push("条目三视图：AI 版的条件没有 value=\"true\"");
  await w.getByRole("tab", { name: "作者阅读态" }).click();
  return problems;
}

/** ⌘K：Pagefind 全文检索在子路径下也能取到索引，结果带高亮，方向键移动选中，Esc 关闭 */
async function checkSearch(page: Page, shot: string): Promise<string[]> {
  const problems: string[] = [];
  await page.keyboard.press("Control+k");
  const modal = page.locator(".modal-backdrop.open");
  await modal.waitFor({ timeout: 5000 });
  await page.keyboard.type("回溯");
  await page.locator(".cmd-hit").first().waitFor({ timeout: 15000 }).catch(() => problems.push("⌘K：15 秒内没有全文结果"));
  const hits = await page.locator(".cmd-hit").count();
  const marks = await page.locator(".cmd-hit-excerpt mark").count();
  if (!hits) problems.push("⌘K：没有全文结果");
  if (!marks) problems.push("⌘K：摘要里没有高亮");
  const before = await page.locator(".cmd-item.selected").textContent();
  await page.keyboard.press("ArrowDown");
  const after = await page.locator(".cmd-item.selected").textContent();
  if (before === after) problems.push("⌘K：方向键没有移动选中项");
  await page.waitForTimeout(300);
  await page.screenshot({ path: shot });
  await page.keyboard.press("Escape");
  await page.waitForTimeout(250);
  if (await modal.count()) problems.push("⌘K：Esc 没有关闭");
  // 空结果
  await page.keyboard.press("Control+k");
  await modal.waitFor({ timeout: 5000 });
  await page.keyboard.type("zzqqxx不存在的词");
  await page.locator(".cmd-empty").waitFor({ timeout: 15000 }).catch(() => problems.push("⌘K：没有空态"));
  await page.keyboard.press("Escape");
  return problems;
}

type Shell = ReturnType<Page["locator"]>;
const has = async (shell: Shell, text: string, what: string) => ((await shell.textContent())?.includes(text) ? [] : [`${what}：没看到「${text}」`]);

/**
 * 每个小组件在 1440 亮色下走一遍主要交互，断言交互后的可见结果，再截一张“交互后”的图。
 * 断言的文字取自它的 AI 等价块；取本站文件的几个（.md、sitemap、llms.txt）在子路径构建下也要取得到。
 */
const INTERACTIONS: Record<string, (shell: Shell, page: Page) => Promise<string[]>> = {
  ApprovalModeMatrix: async (s) => {
    const p = await has(s, "从这里开始，她做完你才知道。", "两档审批");
    await s.getByRole("radio", { name: /执行前先问/ }).click();
    await s.getByRole("button", { name: /改第 1 章一句话/ }).click();
    return [...p, ...(await has(s, "审批模式要求", "两档审批"))];
  },
  ModelConnectSandbox: async (s) => {
    await s.getByRole("button", { name: "贴上练习用的密钥" }).click();
    await s.getByRole("button", { name: "测试连接" }).click();
    await s.locator(".reconcile-banner.matched").waitFor({ timeout: 5000 });
    const p = await has(s, "已连通（186 毫秒）", "连接卡");
    await s.getByRole("button", { name: "额度用完了" }).click();
    return [...p, ...(await has(s, "这个密钥的额度用完了", "连接卡"))];
  },
  ThreeToolsWorkflowCompare: async (s) => {
    await s.getByRole("tab", { name: "普通本地编辑器" }).click();
    return has(s, "列出 14 处句子", "三种工具");
  },
  AssistLevelSelector: async (s) => {
    await s.getByRole("radio", { name: /深度共创/ }).click();
    return has(s, "打开作品时 AI 助手默认展开在侧", "三档辅助");
  },
  SecretThreeMindsDemo: async (s) => {
    await s.getByRole("switch").click();
    return has(s, "别再刺她了", "三个人听");
  },
  SecretsMatrixExplorer: async (s) => {
    await s.getByRole("radio", { name: "第 2 章末尾" }).click();
    return has(s, "第 2 章第 10 段暗示", "知情矩阵");
  },
  LyraApprovalWalkthrough: async (s) => {
    await s.getByRole("button", { name: "第 1 章是对的，改第 2 章" }).click();
    await s.getByRole("button", { name: "拒绝" }).click();
    const p = await has(s, "manuscripts.binder/ch02.md", "发色审批");
    await s.getByRole("button", { name: "批准" }).click();
    return [...p, ...(await has(s, "两章的发色统一为银白", "发色审批"))];
  },
  PluginTopologyExplorer: async (s) => {
    await s.getByRole("option", { name: "plugin.ts" }).last().click();
    return has(s, "server（单进程）或 project（每项目子进程）", "插件目录");
  },
  SubagentParallelTimeline: async (s) => {
    await s.getByRole("tab", { name: /审批冒泡/ }).click();
    await s.getByRole("button", { name: "批准" }).click();
    return has(s, "agent_answer", "子代理");
  },
  WorldlineForkSimulator: async (s) => {
    await s.getByRole("button", { name: "know.知情" }).click();
    const p = await has(s, "不知道 c2/c3 发生的事", "世界线");
    await s.getByRole("radio", { name: "梦境（dream）" }).click();
    return [...p, ...(await has(s, "没有触发处，不记用掉", "世界线"))];
  },
  UriRewriteSimulator: async (s) => {
    await s.getByRole("radio", { name: "Bot lyra 派出的子代理" }).click();
    await s.getByRole("textbox").fill("bot://memory/a.md");
    return has(s, "改写失败：no-owner-root", "地址改写");
  },
  DocsSkillInstallGenerator: async (s) => {
    await s.getByRole("radio", { name: "Claude Code" }).click();
    const p = await has(s, "~/.claude/skills/neurobook-docs", "Skill 安装");
    await s.getByRole("button", { name: /T8/ }).click();
    await s.locator("pre.w-code").waitFor({ timeout: 5000 });
    return [...p, ...(await has(s, "六件事 × 四档审批模式", "Skill 安装：T8 的 .md"))];
  },
  AiDocToolbarPreview: async (s, page) => {
    await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
    await s.getByRole("button", { name: "复制 Markdown" }).click();
    await s.locator("pre.w-code").filter({ hasText: "安全工作区" }).waitFor({ timeout: 5000 });
    await s.getByRole("button", { name: "在 Claude 打开" }).click();
    return has(s, "claude.ai/new?q=", "AI 按钮");
  },
  MachineIndexInspector: async (s) => {
    await s.getByRole("tab", { name: "sitemap.xml" }).click();
    await s.locator("pre.w-code").filter({ hasText: "<urlset" }).waitFor({ timeout: 5000 });
    const p = await has(s, "<lastmod>", "机器入口：sitemap");
    await s.getByRole("tab", { name: "单页 .md 镜像" }).click();
    await s.locator(".w-grid-2").waitFor({ timeout: 5000 });
    return [...p, ...(await has(s, "互动演示等价表：同一场改稿", "机器入口：单页镜像"))];
  },
};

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
      if (m.type() === "warning" && /失败|failed/i.test(m.text())) errors.push(`console.warn: ${m.text()}`);
    });
    page.on("response", (r) => {
      if (r.status() >= 400) errors.push(`http ${r.status()}: ${r.url()}`);
    });
    await page.goto(base + path, { waitUntil: "networkidle" });
    await page.evaluate(() => document.fonts.ready);
    await page.waitForTimeout(600);
    const slug = path === "/" ? "home" : path.slice(1).replace(/\//g, "-");

    if (path === "/tutorials/world-engine" && vp.name === "1440-light") errors.push(...(await checkWorldEngine(page)));
    if (path === "/guides/canon-time" && vp.name === "1440-light") errors.push(...(await checkTime(page)));
    if (path === "/guides/canon-entries" && vp.name === "1440-light") errors.push(...(await checkAnatomy(page)));

    // 每个小组件等它的交互版挂上（异步组件），再滚进视口截元素图
    const widgets = page.locator(".widget-shell");
    const count = await widgets.count();
    const notLive: string[] = [];
    for (let i = 0; i < count; i++) {
      const shell = widgets.nth(i);
      const name = await shell.getAttribute("data-widget");
      await shell.scrollIntoViewIfNeeded();
      if (await shell.locator(".widget-fallback").count()) notLive.push(name ?? "?");
      await page.waitForTimeout(name?.startsWith("Canon") ? 1500 : 350);
      await shell.screenshot({ path: join(outDir, `${vp.name}-widget-${name}.png`) });
      const interact = name ? INTERACTIONS[name] : undefined;
      if (interact && vp.name === "1440-light") {
        errors.push(...(await interact(shell, page).catch((e: Error) => [`${name} 交互失败：${e.message.split("\n")[0]}`])));
        await page.waitForTimeout(400);
        await shell.screenshot({ path: join(outDir, `${vp.name}-widget-${name}-after.png`) });
      }
    }
    if (notLive.length) errors.push(`没有交互版、只显示等价块：${notLive.join("、")}`);

    await page.evaluate(() => window.scrollTo(0, 0));
    await page.waitForTimeout(200);
    const result = await audit(page);
    await page.screenshot({ path: join(outDir, `${vp.name}-${slug}.png`), fullPage: false });
    if (path === "/") {
      await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
      await page.waitForTimeout(300);
      await page.screenshot({ path: join(outDir, `${vp.name}-${slug}-bottom.png`) });
      await page.evaluate(() => window.scrollTo(0, 0));
      errors.push(...(await checkSearch(page, join(outDir, `${vp.name}-search.png`))));
    }
    const row = { viewport: vp.name, path, widgets: count, errors, ...result };
    if (errors.length || result.overflow > 0 || result.italic.length || result.leftBar.length || result.widgetOverflow.length) failed = true;
    report.push(row);
    await page.close();
  }
  await context.close();
}
await browser.close();
const bad = report.filter(
  (r) => (r.errors as string[]).length || (r.overflow as number) > 0 || (r.italic as string[]).length || (r.leftBar as string[]).length || (r.widgetOverflow as string[]).length,
);
console.log(JSON.stringify({ pages: report.length, widgetShots: report.reduce((n, r) => n + (r.widgets as number), 0), problems: bad }, null, 1));
process.exit(failed ? 1 : 0);
