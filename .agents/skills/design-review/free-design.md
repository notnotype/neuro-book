# 自由设计对照：仓库外反向体检模板

> **触发边界已收窄（w00022 t30）**：本模板**仅用于**两类场景——① 怀疑 `nb-ui` 组件库底层配比有缺陷、需要做**零先验反向盲测体检**并产出组件改造清单；② 设计对象本身不属于 `neuro-book` 的独立网页（如 `dev-panel`、`nb-site`）。
>
> **常规应用内新界面、面板与表单的自由设计**，不再走仓库外纯 HTML：请直接在 Lab 草稿区 `packages/neuro-book/src/plugins/lab/web/drafts/<work>-<task>/[r1-a/]` 下用 Vue SFC + 自由 Tailwind 原子类 + `defineDraftFixture` 编写真机原型（免 `.md`、免 `*Fixture.vue`，三代理盲评按 `r1-a/`、`r1-b/`、`r1-c/` 隔离写入并合入单草稿分支），在 `nbdev` 评审板用 `<div data-nbdev-lab>` 直嵌交互评审，定稿后走 [fidelity.md](fidelity.md#零vue-草稿定稿直迁路径fast-track) 直迁入插件。

[design-review](SKILL.md) 的“自由设计对照”一节用到的准备命令与两份说明模板。尖括号里的按这一轮填。

## 准备工作目录

目录放在仓库外，Gemini 在里面看不到仓库：

```bash
D=/tmp/<Task 短名>-free-r<轮次>
mkdir -p $D/vendor $D/tools $D/shots
# Tailwind v4 的浏览器版，下载一次放进 vendor，说明里禁止上网
prox curl -sSL https://cdn.jsdelivr.net/npm/@tailwindcss/browser@4/dist/index.global.js -o $D/vendor/tailwind-browser.js
```

截图脚本 `$D/tools/shot.ts`（按绝对路径导入仓库里的 Playwright，用系统 Chrome）：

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

启动（后台；说明另存一份到本地 `designer/brief-r<轮次>.md`）：

```bash
cd $D && AGY_CLI_AUTO_COMPACT_OVERRIDE=200K agy --model gemini-4-neon-xhigh --print-timeout 120m --output-format json \
  -p "读 $D/brief-r<轮次>.md 并按这份说明做。" < /dev/null > $D/r<轮次>.json 2>&1; echo "agy exit=$?" >> $D/r<轮次>.json
```

## 说明模板（交 Gemini）

不给现有组件名、现版截图与仓库路径：给了它会照着现版改，就看不出组件的不足。

```markdown
# 自由设计：<产品一句话>里的“<这一页>”

你是这次的界面设计师，用 HTML 加 Tailwind 自由设计<这一页>。只在本目录（`<D>`）里工作：不要读、不要搜别的目录（尤其不要看任何代码仓库），不要上网，不用任何组件库。Tailwind 已经放在本地：页面里写 `<script src="vendor/tailwind-browser.js"></script>`（Tailwind v4 的浏览器版，直接写原子类，需要主题变量时写在 `<style type="text/tailwindcss">` 的 `@theme` 里）。可以写少量原生 JavaScript 做交互。

## 这一页是做什么的

<谁在什么时候打开它、要做什么、看重什么（例如长时间看不累）。开发者对现版的评价原话。>

## 页面里的内容（样本数据照抄）

<逐个字段写：名字、取值、可选项、必填、哪些状态要画（例如锁定、开关开着的另一个例子）。>

## 约束

- 宽屏：<窗口尺寸与所在画布>；窄屏：<宽度与行为>。
- 中文界面，正文 14px 左右；亮色为主，另出一张深色的。
- 界面上不写解释系统怎么工作的说明文字；状态变化有过渡；一个强调色；分类色照样本给的。
- 所有能点的东西有键盘焦点的样子。

## 交付

1. <页面文件，各停在哪个状态>。
2. 截图：`bun tools/shot.ts <html> shots/<名字>.png <宽>x<高>`（深色在末尾加 `dark`）。至少：<宽屏亮色、宽屏深色、特殊状态、窄屏>。回看截图一次最多看 4 张。
3. 报告 `report.md`：
   1. 设计思路：<要它说明的重点，例如窗口头部怎么处理、为什么>；信息怎么分区；哪里是这一页用力的地方。
   2. **零件清单**：用到的每一种零件（字段标签、单行输入、多行输入、下拉、分段选择、多选的标签、开关、复选、标签输入、列表行、行内操作、分区标题、按钮各档、窗口标题栏、页脚……）逐个写：样子、尺寸（高度、内边距、圆角、字号、字重）、颜色（底、边、字、聚焦、悬停、禁用、出错）、和别的零件怎么对齐。这一节最重要。
   3. 这类界面最容易做丑的几个地方，你是怎么避开的。

时间上限 2 小时。每做完一个交付项，往本目录 `progress.txt` 追加一行。
```

## 对照说明模板（交 Sonnet 子代理）

```markdown
只读任务，用中文写。不改任何仓库文件，不 commit。

背景：<一句话>。请 Gemini 在仓库之外、不看代码、只用 Tailwind 自由设计了同一页，写了逐个零件的清单。你的任务是拿这份清单和 nb-ui 的现有组件逐项对比，找出 nb-ui 组件设计上的不足。

材料：
- 自由设计：`<D>/`（说明 `brief-r<轮次>.md`、报告 `report.md` 的第 2 节零件清单、样式与页面、`shots/` 截图；一次最多看 4 张图）。
- nb-ui：主工作区 master 的 `packages/nb-ui/`：组件在 `src/components/`，先读同名 `.md`，要数值再读 `.vue` 行段；主题变量 `src/tokens.css` 与 `themes/<主题>/vars.css`；设计语言 `docs/design-language.md` 至少读“四、排版”“五、颜色角色”。
- 现版：草稿代码 <路径>，截图 <评审板里的路径>。草稿分支没并进的 master 改动：<列出>。

要做的：
1. 清单里每个零件找到 nb-ui 的对应组件（没有就写没有），逐项比较尺寸、内边距、圆角、字号与字重、各状态的颜色、与相邻零件的对齐，数值写具体。
2. 每个差异三选一：组件缺陷（写改法与对现有调用方的影响）、用法问题（写该怎么用）、口味差异。
3. 两份截图并排，好看在哪、差在哪，每条落到零件或排版做法上。
4. <这一轮的重点，例如窗口头部>单独一节：两边怎么画的，nb-ui 能不能画出来，缺什么。

报告逐条追加写到 `<D>/compare.txt`（每核实一条就追加一次）。最后列“组件缺陷”汇总表：组件、问题、改法、影响面（在 `packages` 下数调用方，排除 `neuro-book-legacy` 与 `node_modules`）。从代码推断、没在浏览器量过的标出来。最终回复只写汇总表和重点那一节的结论。
```
