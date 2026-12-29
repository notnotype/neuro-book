---
name: design-review
description: NeuroBook 界面设计评审本地适配层：对接通用两阶段 UI 工作流与动态多席盲评，规范纯 HTML+Tailwind 盲评发散与 Lab Vue 草稿两条 Stage 1 路径、nbdev 评审板与决定记录、以及定稿直迁与还原。只改样式细节的小改动不触发。
---

# 界面设计评审（NeuroBook · `nbdev` + Lab 本地适配层）

> **全机通用真相源（必先遵循，本文件不复述）**：
> - 两阶段设计流程、三道卡口与通用审美/文案底线：`~/.agents/skills/ui-design-workflow/SKILL.md`、`~/.agents/skills/ui-design-workflow/checklist.md`
> - Stage 2 还原、融合与薄组件库演进：`~/.agents/skills/ui-design-workflow/fusion-and-fidelity.md`
> - 唯一选模、动态席位配额（常态 3 席，消耗期 6–9 席）与 Orca 派单参数：`~/.agents/MODELS.md`
>
> 编码与组件复用见 [ui-development](../ui-development/SKILL.md)，本仓通过稿参照与自检见 [house-style.md](house-style.md)。

## 本地两阶段流程

动手画之前、交稿之前都先过一遍 [house-style.md](house-style.md)（照哪份通过稿画、并排看、量外框），派单说明与交回报告里写明它（开发者 2026-12-28 定，`w00074 t03`）。

1. **现状、参照与能力清单**：先用 `nbdev find <词>` 查已有产物，再用 `nbdev shot` 截现状；从代码与 Spec 盘点完整功能清单（简约是默认收起，不删能力）。现状与参照写进评审板；沿用旧机制时说明它防什么、现在还要不要。
2. **注意力排序**：信息密度高或版式未定时，先和开发者确认首先看什么、默认收起什么、何时整块收起，再出视觉候选。
3. **Stage 1 · 自由设计与动态多席盲评**：按 `~/.agents/MODELS.md` 查当前生效席位（常态 3 席，消耗期可拉满 6–9 席），通过 **Orca 原生 Chat** 派盲评席，加载 `frontend-design`、[ui-development](../ui-development/SKILL.md) 与 [`design-language.md`](../../../packages/nb-ui/docs/design-language.md)（`w00050 t08` 教训：跳过视觉方向直接套组件会导致整轮打回）。按场景选择以下两条实用路径之一：
   - **路径 A · 纯 HTML + Tailwind 盲评发散（主推大改/全新页）**：适用于全新页面、大面积视觉重构、3–9 席快速视觉发散，以及 `dev-panel` / `nb-site` 独立网页。直接消费 `/_nbdev/libs/{tailwind.js,nb-ui-tokens.css,icons.js}`，摆脱封闭组件库束缚保住 95 分审美；模板见 [free-design.md](free-design.md)。
   - **路径 B · Lab 草稿区 Vue + Tailwind（`drafts/<w>-<t>/`）**：适用于框架清晰、直接做数据驱动真机交互原型并走 Fast-Track `git mv` 直迁的场景；规则见[草稿放在哪里](#草稿放在哪里)与[谁来搭草稿](#谁来搭草稿)。
   - 仅在某个状态才出现的元素（提示、错误、空态、加载）在评审板上并排给出两种状态，验证 0px 位移（`w00037 t09` 教训：只画缺邮箱态漏看了顶部横幅推下表单）。
4. **Gate 1 预检与组件复盘**：发板前主会话逐席亲眼核过 `~/.agents/skills/ui-design-workflow/checklist.md#gate-1-pre-board-free-design-light`。凡是 `nb-ui` / `nb-layout` 用着别扭、需调用方绕开或状态变化引发宽度跳变之处，直接在库所属 Work 开 Task 改库，并在评审板列“库做不到的，主会话去改库”（`w00039 t54`）。稿子反复不好看且找不到根因时，走[自由设计对照](#自由设计对照)反向盲测体检 `nb-ui`。
5. **发布 `nbdev` 评审板**：按下方评审板硬规组装页面，`nbdev artifact publish` 发布后请开发者拍板。
6. **记录决定**：`nbdev answers` 读答复，按编号写进 Task README，再用 `nbdev answers ack … --through <cursor> --include <Task README>` 同提交确认；计划进 `plan.md`。
7. **Stage 2 · 定稿落真机**：把行为写进 Spec，照 [fidelity.md](fidelity.md) 执行——路径 B 的 Lab Vue 草稿走 Fast-Track `git mv` 直迁；路径 A 的纯 HTML 定稿走 `gap-board` 还原稿 → `fusion.md` 融合清单 → `fidelity.md` 数值锚定表 → 独立 Gate 3 验收。开发者点头前不算完成，不合入。

## 草稿放在哪里

- **Lab 草稿目录（路径 B）**：`packages/neuro-book/src/plugins/lab/web/drafts/<workId 短号>-<taskId 短号>/`（如 `w00076-t14/`），原生支持按席位或轮次建子目录（`r1-a/`、`r1-b/`…、`r2/`）。推荐三文件分离：
  - `*View.vue`：纯受控视图（自由使用 Tailwind 原子类 + `nb-ui` L1 令牌与 L2 原语，定稿可 `git mv` 入插件）；
  - `mock.ts`：真实样本数据与内存交互状态机；
  - `fixtures.ts`：从 `nbook/plugins/lab/web/scene-kit` 导入 `defineDraftFixture` 一行登记。**草稿免写同名 `.md`、免手写 `*Fixture.vue`、免写分层 JSON schema 与 `noInput` 理由**。可引其他插件的 `web/lab/` 样本，不跨插件引图片素材（复制到草稿目录或用 Lab 样本图，依据 `w00056 t06` 踩坑：`architecture.test.ts` 会拦截跨插件素材引用）。规则见 [`ui/component-lab`](../../../docs/specs/ui/component-lab.md)。
- **草稿留在草稿分支评审**：在独立草稿 worktree（`.worktree/<Work 短名>-<Task>-drafts`，分支 `draft/<Work>-<Task>`）内开发，通过 `bun run typecheck:web`、`fixtures/index.dom.test.ts` 与 `src/architecture.test.ts` 即可，**不再未审先合入 `master`**。评审板经 `<div data-nbdev-lab="..." data-checkout="<草稿 checkout>">` 直嵌，跨轮次新增 `r2-*` 场景 id，不覆盖历史版本引用的旧 id。
- **草稿寿命**：定稿实装并完成真机复核后，合入 `master` 前清理整个 `drafts/<work>-<task>/` 目录，防止后续组件演进引发编译腐烂。
- **评审板产物**：放主工作区 `.agents/works/<workId>/tasks/<taskId>/artifacts/review/`，`index.html` 为唯一入口；路径 A 的纯 HTML 候选与子资源放同目录 `r1/`、`r2/`… 并随 `nbdev artifact publish` 一起入库；`versions/` 与 `answers/` 只由 `nbdev` 写。非直嵌图片按 [本地与入库](../../works/README.md#本地与入库) 体积上限转 WebP；完整截图集留本地 `.local/agent/works/<workId>/<taskId>/shots/` 不入库。

## 评审板怎么写（`nbdev` 本地硬规）

**结果导向、视觉优先、少字多活图**（模板见 [`review-board-expressive.html`](../../../packages/dev-panel/docs/examples/review-board-expressive.html) 与 [`review-board.html`](../../../packages/dev-panel/docs/examples/review-board.html)）。以下本地适配硬规逐条执行：

- **默认亮色 + 暗色联动顶栏**：评审板与内嵌原型默认以**亮色**显示，并监听 `window.nbdev.context` / `onContextChange` 跟随顶栏明暗开关实时切换，双色板均须打磨到位。
- **多方案 Tab 切换板实现 `0ms` 秒切（硬规）**：多席方案或状态切换板**严禁使用 `hidden` 或 `display: none`**（会导致切换闪烁与 iframe 重载）；必须后台预加载全部面板，用绝对定位叠层 + `visibility: hidden; pointer-events: none`（激活态 `visibility: visible; pointer-events: auto`）实现 `0ms` 瞬切。
- **实装验收板横屏对照（硬规）**：定案设计稿与真机必须在**同页横屏对照**——优先全宽横屏 `0ms` 瞬切切换，辅以可选的横屏等比缩放并排对照；**严禁强拆成两个窄竖屏半栏**把宽布局挤变形。
- **`<div data-nbdev-lab>` 整体大画布直嵌（硬规，2026-12-28 定）**：
  - 优先嵌入**完整页面或整体容器大画布（含完整上下文）**，严禁把批准卡、提问卡、托盘、单条菜单项拆成孤立碎片小框单摆。
  - 写法：`<div data-nbdev-lab="<组件名>" data-scene="<场景>" data-checkout="<草稿或实装 checkout>" data-min-height="360"></div>`（缺省取当前执行 checkout，禁止硬编码端口号；右上角自带全屏舞台、宽度预设与「在 Lab 打开」入口）。
  - 面板以纯前端 Vite 轻模式（`dev:lab-embed`）按需唤醒目标 worktree；Before / After 对比可左放 `data-checkout="main"`、右放实装分支（同板临时允许 2 个受管实例）。清理 worktree 前运行 `nbdev artifact freeze`（或 `close --freeze`）冻结 `_posters/` 归档海报。
- **纯 HTML 活原型嵌入与离线库**：路径 A 纯 HTML 原型用 `<div data-nbdev-embed="r1/a.html" data-height="640"></div>`（或配合 `window.nbdev.stage.openFullscreen`）嵌入，不手写裸 `<iframe>`。页面直接消费平台内置离线库，不往产物目录拷贝 vendor：
  - `<script src="/_nbdev/libs/tailwind.js"></script>`
  - `<link rel="stylesheet" href="/_nbdev/libs/nb-ui-tokens.css">`
  - `<script src="/_nbdev/libs/icons.js" defer></script>`（`<span data-nb-icon="sparkles"></span>`）
- **声明式交互与所看即所问（2026-12-27、12-28 定，`w00076 t07`、`w00022 t29`）**：
  - **单行题条**：`data-nbdev-layout="ribbon"` + `data-nbdev-options` + 可选一句 `data-nbdev-desc`，题目、画面、选项同屏呈现，把 85%+ 视口留给画面；标题不要写引导废话或复述标题的小字。
  - **零切图局部放大与直配卡片**：局部细节用 `<img data-nbdev-crop="x,y,w,h">`（普通 `<img>`，严禁自写看图弹层，否则按浏览器返回会直接退出评审页）；还原差异优先用 `<figure data-nbdev-marks="xxx.marks.json" data-nbdev-marks-view="cards">` 直配说明。
  - **非阻断记录收底**：无需逐条审批的细节放 `<details data-nbdev-archive>`，不排在最后一题之后干扰作答。
  - **每道选择题必留“其他，按我说的来”**：普通板由 `nbdev` 自动补齐；自绘板（`data-nbdev-ui="custom"` + `window.nbdev.draft`）须自己画 `__other__` 选项并可填字提交。
  - **重画换题号**：重画后重新提问必须换题号并用 `nbdev ask supersede` 收掉旧题，否则会续接上一轮答复导致新选项点不动。

## 提问、发布与答复

- **区分问在哪**：需要看图或并排比较的进评审板；纯文字几句话说清的直接在会话里问，决定照样编号入 Task README。
- **提问标记**：节容器写 `data-nbdev-question="<题号>"`、`data-nbdev-type`，候选写 `data-nbdev-option="<值>"`，推荐写 `data-nbdev-recommend`（语法见 [提问标记](../../../packages/dev-panel/docs/file-formats.md#提问标记) 与 [例子页](../../../packages/dev-panel/docs/examples/questions.html)）。装饰徽标与操作按钮加 `data-nbdev-skip`。题目默认选答，不定就做不下去的才标 `data-nbdev-required`。
- **发布与链接纪律**：
  - 运行 `nbdev artifact publish <workId> <taskId> review --kind design --title "<本轮标题>"`（首版需 `--kind`；**换轮次或改标题时必显式传 `--title`**，否则会沿用旧版元数据标题，依据 `w00059 t05`）。
  - 发布自动跑 6 项结构警告（末题后未收折、题离画面太远、同图标注重复、自写看图层、自绘题缺 `__other__`、已答题重画未换号；纯文字题可加 `data-nbdev-text-only` 豁免）。
  - **常规发布不发一次性登录链接**：直接汇报面板路径/标题与待拍板重点即可；仅在重启 `nbdev` 导致会话失效后才补发登录链接。
- **读答复与确认**：`nbdev answers <workId> <taskId> review --json` 读答复与 `cursor`；需要挂起等待时加 `--wait` 放后台运行（退出码 4 原参数重挂，退出码 0 处理答复并 `ack` 或带 `--since <cursor>` 重挂）。口头决定用 `nbdev answers record … --set <题号>=<值>` 代录。决定写入 Task README 后运行 `nbdev answers ack <workId> <taskId> review --through <cursor> --include <Task README 路径>` 同提交确认。

## 谁来搭草稿

所有派单统一走 **Orca 原生 Chat**，先查 `~/.agents/MODELS.md` 决定模型与当前动态席位数（常态 3 席，消耗期 6–9 席），不在文档内硬编码模型 ID 或固定席位数。

- **多席盲评流水线（按路径二选一，守住 15 GiB 宿主机单活内存红线）**：
  - **路径 A（纯 HTML + Tailwind 盲评发散）**：各席互不看稿、各自在隔离目录产出独立 HTML + Tailwind 原型（消费 `/_nbdev/libs/`），主会话收齐并按 Gate 1 逐席亲眼核验后，组装入同产物 `review/` 目录的 `0ms` 叠层切换板统一发布。
  - **路径 B（Lab Vue 草稿分目录零冲突盲评，w00022 t30）**：
    1. 从 `master` 建唯一草稿集成 worktree `.worktree/<work>-<task>-drafts`（分支 `draft/<work>-<task>`），再按当前席位数（`r1-a`、`r1-b`、…）派生临时盲评 worktree；
    2. 各席只在各自子目录 `packages/neuro-book/src/plugins/lab/web/drafts/<work>-<task>/r1-<席>/` 写入 `*View.vue`、`mock.ts`、`fixtures.ts`，不改公共注册表、不起常驻 dev 服务；
    3. 交回后总管在唯一草稿 worktree 一次性零冲突合并各席分支、删除临时 worktree，跑 `bun run typecheck:web`、`fixtures/index.dom.test.ts` 与 `src/architecture.test.ts`，用 **1 个**受管 dev 服务在评审板并排真机直嵌盲评。
- **已有定稿随模型变更迭代**：说明里必须给定稿原码/截图，逐条写明保留什么、改什么、删什么，避免重写丢掉已审过的结构（`w00039 t54` 第 24 轮教训）。
- **单点小稿自己写**：只问一两处细节时主会话直接画，不派盲评席。
- **派单与交回规范**：每轮新开席位，写明目标、功能清单、通过稿参照、目录边界与禁止自启常驻 dev；交回时报告文件清单、主路径操作说明、发现的模型或组件缺口，总管先在真机抽查主路径与控制台报错再上板。

## 数据驱动的原型

界面背后是尚未实现的新数据模型或计算规则时，在 Lab 草稿目录做成数据驱动原型：

- **类型与纯引擎**：独立存放状态类型与纯写入/计算/校验函数，视图只做渲染与触发。
- **按真实写入搭样本**：样本通过一串真实写入生成，页顶提供步骤条可回退到任意一步；旁留“数据”栏展示存储原样与派生结果（`w00039 t16` 借此发现十余处提案缺口）。
- **主路径真写、交板前点查**：关键动作产生真实写入，块级包出错兜底；交板前用 `nbdev shot -- -c <组件> -s <场景> --click <选择器> …` 或真机点完主路径，确认零 `pageerror` 与 Vue 警告。

## 自由设计对照

本节特指**以体检 `nb-ui` 基础组件为目的的仓库外零先验盲测**（当用 `nb-ui` 搭了几轮仍不好看、怀疑基础组件底层配比或表单件设计有缺陷时启用；依据 `w00039 t54` 第 12 轮对出 9 项组件缺陷）。常规整页纯 HTML 发散走上方路径 A，模板一并见 [free-design.md](free-design.md)。

1. **零先验出稿**：在仓库外隔离目录派设计席（按 `~/.agents/MODELS.md` 选模，走 Orca 原生 Chat），只给用途、痛点原话、样本数据与约束，不给仓库路径与现有组件名，要求产出可交互 HTML + 截图 + 逐零件数值清单。
2. **只读对照 `nb-ui`**：按 `~/.agents/MODELS.md` 派独立只读审查席，拿零件清单逐项对比 `packages/nb-ui/` 源码与现版草稿，归类为「组件缺陷 / 用法问题 / 口味差异」并列出影响面；仅靠代码推断的缺陷先在真机量过再上板。
3. **上板决策与改库**：整体画法并排对比提问，组件缺陷做成多选题，用法问题直接修；选中项按库所属 Work 建 Task 改库后并回草稿分支。仓库外过程文件归档到本地 `designer/r<轮次>/`，不入库。
