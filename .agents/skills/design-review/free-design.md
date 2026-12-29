# Stage 1 自由设计模板：纯 HTML 盲评发散与 `nb-ui` 反向体检

本文件是 [design-review](SKILL.md) Stage 1 的本地执行模板。所有派单均通过 **Orca 原生 Chat** 发起，选模与席位数（常态 3 席，消耗期 6–9 席）一律查 `~/.agents/MODELS.md`，不再硬编码模型 ID、固定三席或历史 CLI 命令。

> **两条 Stage 1 路径速选**：
> - **路径 A · 纯 HTML + Tailwind（本文件模板）**：主推用于全新页面、大面积视觉重构、3–9 席快速盲评发散、`dev-panel` / `nb-site` 独立网页，以及反向体检 `nb-ui` 底层配比缺陷。
> - **路径 B · Lab 草稿区 Vue + Tailwind**：适合已有清晰框架、直接做真机交互原型并走 [Fast-Track 直迁](fidelity.md#零vue-草稿定稿直迁路径fast-track) 的场景；目录与三文件写法见 [SKILL.md](SKILL.md#草稿放在哪里)。

## 一、路径 A-1：产内纯 HTML + Tailwind 多席盲评发散（3–9 席）

1. **盲评派单**：按 `~/.agents/MODELS.md` 确定本轮席位数，给每个席位分配截然不同的空间与交互范式、真实样本数据与 [house-style.md](house-style.md) 通过稿参照；隐藏已被否决的旧布局以防锚定。
2. **页面依赖平台内置离线库**（不拷 vendor、不联网）：
   ```html
   <script src="/_nbdev/libs/tailwind.js"></script>
   <link rel="stylesheet" href="/_nbdev/libs/nb-ui-tokens.css">
   <script src="/_nbdev/libs/icons.js" defer></script>
   ```
   每份原型默认**亮色**起手并支持暗色主题（跟随 `window.nbdev.context` / `data-nb-appearance` 或 `prefers-color-scheme`），保留真实状态切换交互。
3. **Gate 1 预检与 `0ms` 叠层评审板**：
   - 总管按 `~/.agents/skills/ui-design-workflow/checklist.md#gate-1-pre-board-free-design-light` 逐席亲眼核验后，将全部候选收进 `.agents/works/<workId>/tasks/<taskId>/artifacts/review/r<轮次>/`。
   - **多方案 Tab 切换板严禁使用 `hidden` / `display: none`**，必须后台预加载全部面板并以叠层 `visibility: hidden; pointer-events: none` 实现 `0ms` 瞬切，保持全宽横屏视口与全屏切换按钮：
     ```html
     <div class="relative w-full h-[760px]">
       <div class="pane active" data-pane="a">
         <div data-nbdev-embed="r1/a.html" data-height="760"></div>
       </div>
       <div class="pane" data-pane="b">
         <div data-nbdev-embed="r1/b.html" data-height="760"></div>
       </div>
     </div>
     <style>
       .pane { position: absolute; inset: 0; visibility: hidden; pointer-events: none; z-index: 0; }
       .pane.active { visibility: visible; pointer-events: auto; z-index: 1; }
     </style>
     ```

## 二、路径 A-2：仓库外零先验反向体检 `nb-ui`

仅用于 [自由设计对照](SKILL.md#自由设计对照)：当用 `nb-ui` 搭了几轮仍不好看、需零先验反推基础组件配比缺陷时使用。

### 准备工作目录

目录放仓库外，避免设计席被现有组件束缚：

```bash
D=/tmp/<Task 短名>-free-r<轮次>
mkdir -p "$D/vendor" "$D/tools" "$D/shots"
# Tailwind v4 浏览器运行时：可从仓库已缓存版本复制，或在允许联网时下载一次
curl -sSL https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4/dist/index.global.js -o "$D/vendor/tailwind-browser.js"
```

本地截图脚本 `$D/tools/shot.ts`（按绝对路径导入仓库 Playwright，使用系统 Chrome）：

```ts
// 用法：bun tools/shot.ts <html 文件> <输出 png> <宽>x<高> [dark]
import {chromium} from "<仓库根>/node_modules/@playwright/test/index.mjs";
const [file, out, vp = "1600x940", scheme = "light"] = process.argv.slice(2);
const [width, height] = vp.split("x").map(Number);
const browser = await chromium.launch({channel: "chrome"});
const page = await browser.newPage({viewport: {width, height}, colorScheme: scheme === "dark" ? "dark" : "light"});
const errors: string[] = [];
page.on("pageerror", (e) => errors.push(e.message));
page.on("console", (m) => { if (m.type() === "error") errors.push(m.text()); });
await page.goto("file://" + (file.startsWith("/") ? file : process.cwd() + "/" + file));
await page.waitForTimeout(800);
await page.screenshot({path: out});
const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
console.log(JSON.stringify({out, errors, horizontalOverflow: overflow}));
await browser.close();
```

### 说明模板（Orca 派设计席，选模查 `~/.agents/MODELS.md`）

不给现有组件名、现版截图与仓库路径：给了会照现版微调，看不出组件缺陷。

```markdown
# 自由设计：<产品一句话>里的“<这一页>”

你是这次的界面设计师，用 HTML 加 Tailwind 自由设计<这一页>。只在本目录（`<D>`）内工作：不读也不搜外部代码仓库，不联网，不用任何组件库。页面引入本地 `<script src="vendor/tailwind-browser.js"></script>`（Tailwind v4 浏览器版，需要主题变量写在 `<style type="text/tailwindcss">` 的 `@theme` 中），可写少量原生 JS 做交互。

## 这一页是做什么的

<使用场景、用户高频动作、核心诉求、开发者对现版的评价原话。>

## 页面内容与能力清单（样本数据照抄）

<逐项列出字段/能力、取值、状态（加载、空、错误、锁定、展开等）；不删功能，次要项用渐进披露收纳。>

## 约束

- 宽屏：<窗口尺寸与所在画布>；窄屏：<宽度与行为>。
- 中文界面，正文 14px 左右；默认亮色，另配深色状态。
- 遵守“简约而不简单、文案专业直白”：不写解释内部机制的说明文字；不用左粗边框装饰条、灰底槽分段条与中文斜体；一屏至多一个主强调按钮；所有交互控件带清晰键盘焦点。

## 交付

1. `<页面文件>`（含可点交互状态）。
2. 截图：`bun tools/shot.ts <html> shots/<名字>.png <宽>x<高>`（深色末尾加 `dark`），至少覆盖宽屏亮色、宽屏深色、关键状态、窄屏；单次自查回看图片不超过 4 张。
3. 报告 `report.md`：
   1. 设计思路：视觉焦点、信息分层与状态切换策略。
   2. **零件清单（最重要）**：逐个记录每种零件的尺寸（高度、内边距、圆角、字号、字重）、各状态颜色与对齐方式。
   3. 避坑说明：此类界面最容易做丑的地方及解法。
```

### 对照审查模板（Orca 派只读审查席，按 `~/.agents/MODELS.md` 选模）

```markdown
只读任务，简体中文，不改任何仓库文件、不提交。

背景：<一句话>。设计席在仓库外零先验用 HTML + Tailwind 自由设计了同一页并产出零件清单。请将该清单与 `packages/nb-ui/` 逐项对照，识别基础组件设计缺陷。

材料：
- 自由设计：`<D>/`（`brief.md`、`report.md` 第 2 节零件清单、页面源码与 `shots/` 截图；单次读图不超过 4 张）。
- `nb-ui`：主干 `packages/nb-ui/`（组件先读同名 `.md`，需精确数值再读 `.vue`；变量读 `src/tokens.css`、`themes/*/vars.css`；设计语言读 `docs/design-language.md`）。
- 现版参照：<草稿代码或评审板路径>。

核查项：
1. 零件清单逐项映射到 `nb-ui` 组件（无对应则标“缺失”），量化对比高度、内边距、圆角、字号/字重、各状态色与对齐。
2. 每处差异归类为「组件缺陷（含改法与影响面）/ 用法问题（含正确用法）/ 口味差异」。
3. 截屏并排指出观感差距落到哪几个零件或排版手法上。
4. 聚焦本轮重点（如窗口头部、圆角分层）单独给结论。

输出写入 `<D>/compare.md`，末尾附「组件缺陷汇总表」（组件、问题、改法、影响面调用方数量，排除 `neuro-book-legacy` 与 `node_modules`；仅从代码推断未在真机实测的逐条标明）。
```
