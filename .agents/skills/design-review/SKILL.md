---
name: design-review
description: 新界面或界面大改需要开发者拍板外观与交互时使用：注意力排序、在 Lab 的草稿区用 Vue + Tailwind + defineDraftFixture 出可交互真机原型、用 nbdev 评审板 `<div data-nbdev-lab>` 真机直嵌与三代理分目录零冲突盲评，并逐轮记录决定；定稿后 Vue 草稿直迁插件；仅在反向盲测 nb-ui 组件库底层配比缺陷或非 neuro-book 独立网页时才走仓库外纯 HTML 自由设计。只改样式细节的小改动不触发。
---

# 界面设计评审

界面的版式、入口、信息层级这类要开发者拍板的事，先出静态稿、逐轮评审，定了再写 Spec 与计划。编码规范、组件复用与 UI 检查见 [ui-development](../ui-development/SKILL.md)，本技能只管从“要设计”到“设计定了”这一段。

## 流程

动手画之前、交稿之前都先过一遍 [通过稿的共同画法](house-style.md)：照哪一份通过稿画、并排看、量外框。派单说明与交回报告里都要写到它（开发者 2026-12-28 定，w00074 t03）。

1. **现状与参照**：先用 `nbdev find <词>` 查已有产物（含其它 Work 的评审板），再用 `nbdev shot` 截现状；有旧应用或旧稿时先调研。现状截图与参照清单写进本 Task 评审板的“现状与参照”一节，用 nbdev 发布。沿用旧设计的机制时说明它防什么、现在还要不要，交开发者决定。
2. **注意力排序**：先和开发者确认首先看什么、默认收起什么、什么时候整块收起，再出视觉候选；版式未定时的视觉迭代会被反复推翻。
3. **静态稿**：搭稿前先加载用户级 Skill `frontend-design` 与本仓库的 [ui-development](../ui-development/SKILL.md)，按前者先定这一页的视觉方向（只在一处用力，其余照器械写法保持安静）再动手（w00050 t08 第 1 轮只读了设计语言、没加载它们，开发者答“样式有点丑”，整轮重做）；再读 nb-ui 的 [`design-language.md`](../../../packages/nb-ui/docs/design-language.md)（至少“四、排版”与“五、颜色角色”两节）：静态稿定下的版式、密度与用词会被照着实施，不合设计语言的画法（例如每屏一句灰色说明、一种颜色表示几种意思）要在出稿前改掉，不留给审查。同时读 [`ui-development-spec.md`](../../../packages/nb-ui/docs/ui-development-spec.md) 第 3 节第 4 到 6 条（状态变化不推动周围内容、同一列表的行等高、同种零件同列）：只在某个状态才出现的东西（待办提示、错误、空态、加载、最后一页不满的列表），逐个问一句“它不出现时，这块位置是什么”，答案是“后面的内容整体上移”就改画法（放进原来就留着的格子，或换成单独的一步）；这样的状态在评审板上把两种并排给出，只画一种状态时位移看不出来（w00037 t09 第 2 轮在账号页顶上加了一条“还没有邮箱”的横幅，只画了没有邮箱的那一种，开发者指出它让表单整体下移）。搭稿的同时请 omp 的 `@designer`（Gemini）当方案、文案与交互顾问看现状截图（见 [ui-development](../ui-development/SKILL.md) 的第 8 条），它的意见由主会话取舍、写进评审板的推荐。常规表单与界面直接在 Lab 草稿区用 Vue + Tailwind + `defineDraftFixture` 自由设计（仅怀疑 `nb-ui` 基础组件底层配比缺陷时走[自由设计对照](#自由设计对照)）。然后在 Lab 里用真实 nb-ui 组件与主题 token 搭草稿场景（放在 Lab 的草稿区，见下文），不改产品源码。背景可以用真实页面的截图。一轮只问一两个问题，同一个问题的候选并排。界面背后是一套新的数据模型时，静态稿之后可以再做一轮数据驱动的原型（见下文“数据驱动的原型”）。
4. **组件复盘**：每轮走查完、发评审板之前，把这一轮用到的 nb-ui、nb-layout 组件过一遍，找没设计好、用着不顺手的地方：调用方写了绕法，自己写样式盖组件的尺寸，组件外要再包一层才放得下东西，组件该带的操作只能在旁边另放一个按钮，状态一变组件就变宽，文档“不支持”的正是界面要的。逐个在库所属的 Work 下开 Task 当场改（[ui-development](../ui-development/SKILL.md) 的“库做不到就改库”），评审板上列一张“库做不到的，主会话去改库”的表。自己挑不出、稿子又总不好看时，做一次[自由设计对照](#自由设计对照)。依据：开发者 2026-12-09 定；w00039 t54 第 10 轮参与者旁单独的选人按钮该收进输入框、描述的文本域开了 `autosize` 就拖不高、侧栏按钮有没有角标宽度不同，都是开发者在评审板上看出来的。
5. **评审板**：每轮的图与说明放进评审板（见下文），待定的问题写成提问，主 Agent 逐张看过、写好推荐，用 `nbdev artifact publish` 发布，再请开发者看。
6. **记录决定**：用 `nbdev answers` 读开发者的答复，把决定按编号写进 Task README（文字），再用 `nbdev answers ack … --through <cursor> --include <Task README>` 与 README 一起提交；计划写进 `plan.md`。评审板只是讨论材料。
7. **定稿之后**：把行为写进 Spec，再按计划实施。装进真实应用照 [定稿还原](fidelity.md)：若定稿已是 Lab `drafts/` 里的 Vue 草稿，直接走「Vue 草稿定稿直迁路径（Fast-Track）」（`*View.vue` `git mv` 入插件 + `mock.ts` 换真实 store + 实装分支 `<div data-nbdev-lab>` 真机复核 + 清退草稿目录）；仅历史遗留纯 HTML 定稿或非 Vue 外部原型走旧的 HTML 还原稿与融合清单流程。开发者点头之前不算完成，不合入。

## 草稿放在哪里

- **草稿目录与三层结构**：Lab 的草稿区 `packages/neuro-book/src/plugins/lab/web/drafts/<workId 短号>-<taskId 短号>/`（例如 `w00076-t14/`），原生支持二级子目录 `<arm-or-round>/`（例如三代理盲评的 `r1-a/`、`r1-b/`、`r1-c/` 或多轮演进的 `r2/`、`r5/`）。草稿推荐按**视图 / 模拟状态 / 登记**三文件分离：
  - `*View.vue`：纯受控视图（可自由使用 Tailwind 原子类与真实 `nb-ui` 组件、主题变量，定稿后直接 `git mv` 入目标插件）；
  - `mock.ts`：真实感样本数据与内存交互状态机；
  - `fixtures.ts`：从 `nbook/plugins/lab/web/scene-kit`（或相对路径）导入 `defineDraftFixture` 一行登记（`{ component, title?, displayMode?, scenes?, load }`）。**草稿免写同名 `.md`、免手写 `*Fixture.vue`、免写分层 JSON schema 与 `noInput` 理由**（写了同名 `.md` 时仍优先解析 `.md`）。各插件的场景样本在插件自己的 `web/lab/`，草稿照样可以引；不引别的插件的图片素材（复制进草稿目录或用 Lab 样本图）。规则见 [`ui/component-lab`](../../../docs/specs/ui/component-lab.md) 的“草稿区”（w00022 t24、t30）。
- **草稿留在草稿分支评审（废除“未审先合入 `master`”）**：每轮在独立草稿 worktree（例如 `.worktree/<Work 短名>-<Task>-drafts`，分支 `draft/<Work>-<Task>`）里搭；跑过 `bun run typecheck:web`、`fixtures/index.dom.test.ts` 与 `src/architecture.test.ts` 即可，**不再未审先合入 `master`**。评审板直接通过 `<div data-nbdev-lab="<组件名>" data-scene="<场景>" data-checkout="<草稿 checkout>">` 真机直嵌该草稿 worktree，`nbdev` 面板的 `PanelDevPool` 会按需拉起对应开发服务。跨轮次评审新增 `r2-*` 场景或 `r2/` 子目录，不就地覆盖历史版本仍在引用的 `scene id`。
- **草稿的寿命**：草稿只服务于活跃设计与实装期；定稿转实装并完成真机复核后，合入 `master` 前清理整个 `drafts/<work>-<task>/` 目录，不再把已结项草稿永久滞留 `master`（防止后续组件库演进时引发编译腐烂）。
- **评审板**：Task 的产物，放主工作区的 `.agents/works/<workId>/tasks/<taskId>/artifacts/review/`，入库，任何会话都能读到。`index.html` 是唯一入口；`versions/`（发布记录）与 `answers/`（开发者的答复与确认）只由 nbdev 写。活跃评审期针对 `neuro-book` 组件/界面的候选**一律真机直嵌（`data-nbdev-lab`），不再手工 `nbdev shot` 截 WebP 贴上板**；仅非 `neuro-book` 页面或离线现状参照图才按 [本地与入库](../../works/README.md#本地与入库) 体积上限转 WebP 入库。
- **不入库**：完整截图集（留在本地 `.local/agent/works/<workId>/<taskId>/shots/`）。

## 评审板怎么写

**结果导向、视觉方案优先、真机直嵌优先、少字少死图**（开发者 2026-12-16 定，w00022 t25、t29、t30）。高表现力声明式模板见 [`review-board-expressive.html`](../../../packages/dev-panel/docs/examples/review-board-expressive.html)，极简传统模板见 [`review-board.html`](../../../packages/dev-panel/docs/examples/review-board.html)：

- **活跃期优先 `<div data-nbdev-lab>` 真机直嵌，淘汰手工截 WebP 上板**（w00022 t30）：
  - **整体大组件优先（铁律，开发者 2026-12-28 定）**：`nbdev` 直嵌 Lab 验收优先嵌**完整页面或整体容器大画布（含完整上下文）**，让开发者在真实布局环境里一次看清整体比例、层级与交互；**严禁把批准卡、提问卡、托盘、单条菜单项等拆成孤立碎片小框单摆**。
  - 凡是 `neuro-book` 的正式组件或 `drafts/` 里的 Vue 自由设计原型，直接写 `<div data-nbdev-lab="<组件名>" data-scene="<场景>" data-checkout="<草稿或实装 checkout>" data-min-height="360"></div>`（`data-checkout` 缺省时自动取当前 Task 执行 checkout，**禁止在 HTML 里硬编码端口号**）。
  - 面板优先以纯前端 Vite 轻模式（`dev:lab-embed`）按需唤醒目标 worktree 的 Lab 裸舞台（`/lab?embed=1`），保留真实多层阴影、毛玻璃、hover、点击弹层（自动防裁切托底）与宿主亮暗毫秒级同步；画布内建 `自适应 / 1024 / 700 / 390` 宽度预设、右缘/底缘/右下角自由拖拽调尺寸与全屏响应式调宽；标注模式（`A`）既支持拖拽框选任意区域，也支持单击直接拾取内部 Vue 子组件名与精确框。关板或清理 worktree 前运行 `nbdev artifact freeze`（或 `nbdev artifact close --freeze`）自动冻结 `_posters/` 归档海报，分支清理后历史评审板自动回退展示海报与历史标注。
  - Before / After 真机对照可左放 `data-checkout="main"`、右放实装分支 `data-checkout="<task-checkout>"`（`PanelDevPool` 同板双分支对比临时允许 2 个受管实例，切板即回收）。
  - 仅在非 `neuro-book` 独立网页或几十行纯 CSS 微沙盒时，才退回同产物纯 HTML 的 `<div data-nbdev-embed="r2/demo.html" data-height="560"></div>`（不要自己写 `<iframe src>` 嵌同产物子页）。
- **零膨胀离线前端库（`/_nbdev/libs/`）**：直接在评审板与子原型 HTML 里引入平台内置库，无需手写大段基础 CSS，也不要往产物目录拷 vendor 文件：
  - `<script src="/_nbdev/libs/tailwind.js"></script>`（Tailwind v4 浏览器运行时，离线可用）
  - `<link rel="stylesheet" href="/_nbdev/libs/nb-ui-tokens.css">`（NeuroBook `nb-ui` 设计 token 与 `nbook` 默认纸墨明暗色板）
  - `<script src="/_nbdev/libs/icons.js" defer></script>`（离线 Lucide 图标，写 `<span data-nb-icon="sparkles"></span>` 自动渲染）
- **重画后重新问，要换题号**：题号不变会接上一轮的答复，页面显示已答，新选项点了没反应。换号后用 `nbdev ask supersede` 收掉旧题。
- **优先用平台声明式写法，少写自定义脚本**（t29 第 2 批，见模板 [`review-board-expressive.html`](../../../packages/dev-panel/docs/examples/review-board-expressive.html)）：
  - **单行题条（`data-nbdev-layout="ribbon"`）**：在 `[data-nbdev-question]`（或其祖先）加 `data-nbdev-layout="ribbon"`，配合 `data-nbdev-options` 和可选的一句 `data-nbdev-desc`，平台在画面上方渲染 52–74px 单行题条（题目、选项自动附“按我说的来”、补一句、附图、清除），把 85% 以上视口高度留给大图和活原型；题目标题如果本身带编号（如 `1. `），平台不会再加一遍序号。
  - **零切图局部放大（`data-nbdev-crop="x,y,w,h"`）**：整页大图里只想让开发者看某一块细节，直接在 `<img>` 上写百分比坐标，平台自动裁出清晰的局部视口（无需手工切图），点一下局部图直开整屏原图、再点一下图或按返回立刻关掉回到原位，放大看图底栏还自带这道题的快捷作答条。
  - **局部大图配文字，不用编号（`data-nbdev-marks-view="cards"`）**：展示还原差异或逐处修改点时，在 `<figure data-nbdev-marks="xxx.marks.json" data-nbdev-marks-view="cards">` 上写直配模式（放在 `<div data-nbdev-compare>` 里自动并排呈现定稿与真机同一局部），说明直接写在每张 1:1 局部图上方、右上角配“不同意”按钮，省去图上密密麻麻的编号和来回对照图例；只在需要一眼看整页分布时才用默认整图叠框模式。
  - **非阻断记录折叠收底（`details[data-nbdev-archive]`）**：不需要开发者逐条审批的细节改动收进 `<details data-nbdev-archive>`，不和待答题目混排。
- **需要自绘选卡时用 `window.nbdev` SDK**：
  - 方案卡片本身要做成自定义交互选卡时，才在题元素或 `<body>` 加 `data-nbdev-ui="custom"` 跳过默认控件，点选卡调 `window.nbdev.draft.set(questionId, value)`、写单题批注调 `window.nbdev.draft.comment(questionId, text)`、用 `window.nbdev.draft.onChange(fn)` 与宿主核对单实时双向同步（提交仍在核对单完成）；自绘脚本一旦抛错，底条会自动给出“页面控件出错”直达核对单兜底。
  - 读 `window.nbdev.context`（`{theme, workId, taskId, artifactId, version, devUrls}`）与 `onContextChange`，让板面和原型自动跟随宿主明暗切换；定点批注直接使用画布底部审阅条的“标注”入口（快捷键 `A`）或 `<figure data-nbdev-marks>`，不要自己造图钉层。
  - 简单问题不自绘控件时，不要加 `data-nbdev-ui="custom"`，也不要同时手写一套表单。
- **一节一问、极度精炼**：节标题就是要拍板的事，写成问句；标题下只留一行加粗推荐与一句理由；候选并排、等宽、用同一个例子呈现。引导句、图注、复述标题的说明行、页头小字全部删掉；想补一段文字解释，说明视觉或原型没讲清，回去改画面。
- **所看即所问**（开发者 2026-12-27、12-28 定，w00076 t07、w00022 t29）：
  - 题目、它问的画面、选项放在同一屏（优先用 `data-nbdev-layout="ribbon"` 单行题条贴在图或原型上方）；不要原型在页顶、题在几屏以外，也不要把题集中成一节。画面太大就用 `data-nbdev-crop` 裁出要看的那块。
  - 和这道题有关的标注优先用 `data-nbdev-marks-view="cards"` 把说明写在局部图上方（不堆编号）。开发者答完最后一题就不再往下看：需要他看的不排在最后一题后面，只作记录的收进 `<details data-nbdev-archive>` 并写明是记录。
  - 图片用普通 `<img>`（可加 `data-nbdev-crop`），不要自己写看图弹层：平台提供点一下看整屏原图、再点一下图或按返回关闭（只开一层、回到原位），放大看图底栏还自带所属题的快捷作答条。自己做的看图弹层按返回会直接退出评审页。
- **每道选择题都留“其他，按我说的来”**（开发者 2026-12-28 定，w00022 t29）：能选它、能写字、能提交，和别的选项同样显眼。普通板由 nbdev 自动补上；`data-nbdev-ui="custom"` 的自绘板不会自动补，要自己画（取值 `__other__`，文字写进这道题的说明），只放一个“补一句”不算。
- **一轮只问要定的事**：“直接修、不用答”的列成一张精简表，不提问；已定的收到页面最后，只留一行结论。题多时拆成几轮。
- **Lab 入口自动携带**：`<div data-nbdev-lab>` 右上角自带悬浮工具胶囊（场景快切、重载、全屏舞台与「在 Lab 打开 ↗」），端口随运行表动态解析，不要在评审板里手写硬编码的 `http://127.0.0.1:4217/lab?...` 链接。

## 提问、发布与答复

- **先分清问在哪里**：要看图、要把几个候选并排比较的问题，写进评审板；几乎是纯文字、几句话就讲得清的问题（例如确认提纲、确认写正文时自定的几条、二选一的范围），直接在会话里问，不发评审板。会话里得到的决定照样按编号写进 Task README（开发者 2026-10-15 定）。

- **待定的问题写成提问**：在包住这一节的元素上加 `data-nbdev-question="<题号>"` 与 `data-nbdev-type`，候选上加 `data-nbdev-option="<值>"`，推荐写 `data-nbdev-recommend`；写法见 [提问标记](../../../packages/dev-panel/docs/file-formats.md#提问标记)、[例子页](../../../packages/dev-panel/docs/examples/questions.html) 与上面的模板。标题里的“待定”“已定”徽标、候选里的“打开”按钮加 `data-nbdev-skip`，不进题目与选项名。标题后直接跟兄弟元素的扁平板，先给每道题包一层 `section`。题目缺省是选答（开发者 2026-11-05）：开发者可以只答一部分，也可以自己关掉评审；只有不定就做不下去的才加 `data-nbdev-required` 标成必答。
- **发布**：每轮写好后运行 `nbdev artifact publish <workId> <taskId> review --kind design --title "<本轮标题>"`（第一次要 `--kind`），它解析提问、检查图片体积、写发布记录并与页面文件一起提交。发布同时做 6 项结构检查（只警告、不拦发布，检查出错或超时也不会阻断发布）：最后一题后未收折标注、题离画面太远、同图标注重复（报 `marks[i]`）、自写看图层（含脚本）、自绘选择题缺“其他，按我说的来”、已答题重画后沿用旧题号（含 `<template>` 内嵌子页改动）；刻意保留的纯文字题标 `data-nbdev-text-only` 即可豁免。发布后自己打开看一眼，要看清的图不缩到看不清。**换轮次或改了页面 `<title>` 时必须显式传 `--title`**：不传时 `nbdev` 会沿用上一版的元数据标题（`artifact-ops.ts` 优先读 `previous.title` 而非页面 `<title>`），导致面板列表里仍显示上一轮标题（w00059 t05 `review` v2 踩过）。输出逐题列出解析到的题，核对一遍。题意变了就换题号；被后一轮取代的问题换题号或从页面删掉，输出会列出被取代的题（已答的题删掉不算取代）。
- **读答复**：`nbdev answers <workId> <taskId> review --json`，记下输出里的 `cursor`；要挂着等，加 `--wait`，用会话自己的后台机制运行（Claude Code 用 Bash 的 `run_in_background`，不用 Monitor：Monitor 最长 30 分钟就结束它挂的命令；`--wait` 缺省等 6 小时）；`artifact publish` 与 `ask` 的输出末尾就给出这条命令（`--json` 时在 `data.waitCommand`），发完就挂上。退出码 4（超时、被打断，或被宿主结束）时按原参数重挂；退出码 0 是有了答复，先处理答复并 `answers ack --through <cursor>`，或带 `--since <cursor>` 重挂，否则按原参数重挂会立刻返回。开发者在会话里口头定的，用 `nbdev answers record … --set <题号>=<值>` 代录。
- **确认**：决定写进 Task README 之后运行 `nbdev answers ack <workId> <taskId> review --through <cursor> --include <Task README 的路径>`，确认与 README 同一个提交。`cursor` 取读答复时输出里的那个：只确认读过的答复；读完之后开发者又交的会给 `newer_answers_unacked`，读了它们再确认一次。
- 页面上的“待定”“已定”徽标只给人看，哪道题待答、已答、被取代以发布记录与答复为准。
- **过渡条款**：nbdev 不可用、或还没获授权在真实仓库使用时，按旧做法：直接写产物目录，路径限定提交（`git commit -- <路径>`），答复与决定照旧写进 Task README。

## 谁来搭草稿

- **三代理盲评零冲突聚合流水线（默认多候选方案）**（w00022 t30，守住 15 GiB 宿主机单活内存红线）：
  1. **建唯一草稿集成 worktree**：总管从 `master` 建立 `.worktree/<work>-<task>-drafts`（分支 `draft/<work>-<task>`），再由此派生 3 个临时盲评 worktree（`r1-a`、`r1-b`、`r1-c`）。
  2. **分目录隔离盲写（不起常驻 dev）**：约束 3 个代理只在各自专属子目录新建 Vue 草稿文件，互不看稿、不改任何公共注册表：
     - 代理 A → `packages/neuro-book/src/plugins/lab/web/drafts/<work>-<task>/r1-a/`（组件名带前缀如 `Draft_<W>_<T>_R1A_...`）
     - 代理 B → `packages/neuro-book/src/plugins/lab/web/drafts/<work>-<task>/r1-b/`（组件名带前缀如 `Draft_<W>_<T>_R1B_...`）
     - 代理 C → `packages/neuro-book/src/plugins/lab/web/drafts/<work>-<task>/r1-c/`（组件名带前缀如 `Draft_<W>_<T>_R1C_...`）
     每个子目录只写 `*View.vue`、`mock.ts` 与 `fixtures.ts`（用 `defineDraftFixture` 登记，免 `.md`）。
  3. **单分支零冲突合入并清临时 worktree**：三方交回后，总管在唯一草稿 worktree 中一次 `git merge` 合入三个分支（路径完全正交、零冲突），随即删除 `r1-a`、`r1-b`、`r1-c` 三个临时 worktree，并跑 `bun run typecheck:web`、`fixtures/index.dom.test.ts` 与 `src/architecture.test.ts`。
  4. **单 dev 服务并排真机盲评**：在评审板同一题下并排放置 A、B、C 三个 `<div data-nbdev-lab="..." data-checkout="<work>-<task>-drafts">` 选项卡片；面板只拉起这 **1 个** dev 服务即可同屏并排交互点选三套真实 Vue 方案（严禁为同轮盲评同时开 3 个 dev 服务）。
- **可交互原型交 Gemini 画**（开发者 2026-12-08 定，w00039 t54 第 4 轮）：界面背后有一套模型、要开发者自己点着试的稿子，交 agy（Gemini）在草稿 worktree 写成数据驱动的原型（见下文“数据驱动的原型”）；主会话写说明、走查、出评审板。依据：主会话画的静态稿被开发者评为“只有外观，没考虑 UX，不好直接加上逻辑”，Gemini 写的原型主路径都能走通。
  - 说明写成文件，给：要的是原型不是截图（类型与纯写入函数，主路径真改数据，有反馈与过渡）；已定的模型与注意力排序，逐条；参考材料（设计语言的“排版”“颜色角色”“动效”，组件清单与同名 `.md`，Lab 夹具写法，上一轮被否的稿子）；只许新建哪些文件、不提交；交回的内容（文件、每条主路径怎么操作与改了什么数据、自己定的取舍、发现的模型缺口）。
  - 运行：`cd <草稿 worktree> && AGY_CLI_AUTO_COMPACT_OVERRIDE=200K agy --model gemini-4-neon-xhigh --add-dir <说明所在目录> --print-timeout 120m --output-format json -p "读 <说明> 并按它完成任务。" < /dev/null > <结果文件> 2>&1`（提示词紧跟 `-p`，写成 `agy -p --model …` 会把 `--model` 当提示词、以 2 退出；说明里让它读的 worktree 以外的目录，例如主工作区的 `packages/nb-ui/docs`、`nbdev shot` 的输出目录 `.local/agent/shots`，都要再加 `--add-dir`，否则读取被拒、它以 0 退出却什么也没做），用会话的后台机制跑；参数与续接见全局规则“借用 agy 调 Gemini”（2026-12-15 起 Gemini 统一走 agy，此前走 omp `@designer`）。要让它自己跑 `nbdev shot`、用 Playwright 点主路径、修错（开发者 2026-12-08 准许，只用于草稿 worktree；t54 第 4 轮它跑不了命令，漏了一处报错）；说明里写明不做 git 写操作、不删别人的文件、不起停开发服务。Gemini 没额度或连不上时改派 Opus 子代理（`general-purpose`，`model: opus`，后台）照同一份说明做，说明里写明“按交给开发者试用的成品做”并逐条列出成品门槛（线怎么画、各状态的过渡、空态、悬停、对齐与留白、自己截图走查后改到满意）：开发者 2026-12-12 看过 Opus 搭的稿，评为没有 Gemini 完善。
  - nb-ui、nb-layout 做不到或不好用时，说明里要它不绕开：照最接近的用法写，在报告里写组件名、要做什么与现象；主会话核实后另开 Task 改库（[ui-development](../ui-development/SKILL.md) 的“库做不到就改库”），改完并进草稿分支再画下一轮。
  - 交回后主会话仍要复核：新文件要碰一下 Lab 的 `component-index.ts` 才进清单；用 Playwright 在 Lab 里把它报告的主路径抽查一遍，查 pageerror 与控制台报错，再以 `<div data-nbdev-lab>` 上评审板（t54 第 4 轮走查抓到一处 `v-for` 里字符串 ref 收成数组的报错）。
- 界面已经定稿、后来数据模型变了时，从定稿改起：说明里给定稿的截图、组件与同名 `.md`，逐条列出照旧的、按新决定改的、去掉的，不让搭稿的人另起一套。依据：w00039 t54 章节编排第 16 轮定稿，第 24 轮换成讲述卡时说明写了“新建文件、不 import 旧草稿”，开发者看了新稿说旧的那版审过、比较好，要以旧版为主重来。
- 只问一两处外观细节的小稿，主会话自己写：搭稿要用到对问题、已定决定和评审板的了解，交给空白上下文的子代理要整段重讲。
- 开发者要求派子代理时才派。每轮派一个新的，说明里给上一轮的草稿文件路径、评审板与已定的决定，不续用已交回的子代理。
- 任务说明写明：worktree 与输出目录、已定与待定的事、每个场景的内容与取值、文件名、只写草稿分支不合入 `master`、不起常驻开发服务（由 `nbdev` 面板按需拉起）。
- 要它报告：新增草稿文件、组件名与场景 id（以及若附参照图时的路径）、和要求不一致的地方、搭稿时发现的会影响真实实现的问题（缺字段、组件做不到、合同说不通）。这些问题由主 Agent 核实后进计划或另建 Task。

## 数据驱动的原型

界面背后是一套还没实现的数据模型（新的领域对象、计算规则）时，静态稿只能让开发者看到界面，看不到数据长什么样。可以把草稿改成由数据驱动的原型，同样放在草稿区：

- **类型与引擎**：草稿目录里放一份类型（要存的对象）和一组纯函数（写入、计算、校验），不碰界面，界面只是它的视图。
- **样本按真实的写入搭**：样本数据不写死，由一串真实会发生的写入一步步搭出来；界面顶上放一条步骤条，点哪一步就退回到哪一步。
- **看得到原始数据**：留一栏“数据”，选中什么就显示它存下来的原样与算出来的值（来历、改前改后）。
- **能操作的只做主路径**：几个关键动作真的产生写入，其余按钮可以是摆设。

依据：w00039 t16 第 2、3 轮把已接受提案的内核做成这样的原型，搭的过程中找出十来处提案没写到或照字面画出来别扭的地方（初值与“第 1 章开头”混用、修订存整份对象太占地方、冲突不必另设对象等），开发者看着原始数据又提出“精确与语义两档”。

交给开发者试玩之前，先把主要点击路径跑一遍：给要点的按钮加 `data-*` 属性，用 `nbdev shot -- -c <组件> -s <场景> --click <选择器> …` 依次点击，看报告里有没有 `pageerror` 与 Vue 警告；各块界面包一层出错兜底，一块出错不让外壳的更新跟着坏掉。依据：t16 有两个报错是开发者试玩时才发现的（退回早一步后，标签页还去读已经不存在的修订；一类改动被回执当成另一类）。

## 自由设计对照

**常规应用内新界面与表单的自由设计，直接写在 Lab `drafts/<work>-<task>/[r1-a/]` 的 Vue SFC 里**（自由编写任意 Tailwind 原子类与原生标签，并按需复用真实 `nb-ui` 主题变量与浮层基建，用 `defineDraftFixture` 登记、在 `nbdev` 评审板用 `<div data-nbdev-lab>` 真机交互评审，定稿后走 [fidelity.md](fidelity.md) 的 Vue 草稿直迁路径入插件）。

**本节的“仓库外纯 HTML 自由设计对照”收窄为两类例外**（准备命令与两份说明模板见 [free-design.md](free-design.md)）：
1. **组件库底层配比反向盲测体检**：当用 `nb-ui` 搭了几轮仍“不好看”、开发者说不清哪里不好，或怀疑表单/基础组件本身配比有缺陷时，请 Gemini 在仓库之外、不看代码、不用组件库，只用 HTML 加 Tailwind 零先验重画一遍，再拿零件清单反推 `nb-ui` 的组件缺陷（依据：w00039 t54 第 12 轮对出九项组件缺陷）。
2. **非 `neuro-book` 独立网页**：设计对象不属于 `neuro-book`（如 `dev-panel` 面板或 `nb-site` 独立网页）。

结果是一份要改的组件清单（若为历史遗留整页 HTML 自由设计定稿，选定以后按 [还原稿](fidelity.md#一自由设计选定之后还原稿) 流程收尾）。

1. **准备**：工作目录放仓库外，本地放一份 Tailwind 浏览器版与截图脚本。说明里只写这一页的用途、使用的人、开发者的原话、照抄的样本数据、约束与交付，不给现有组件名、现版截图与仓库路径，否则它照着现版改；报告必须有逐个零件的清单（尺寸、内边距、圆角、字号、各状态颜色、对齐）。
2. **跑**：agy（Gemini），在仓库外的工作目录里启动、后台、`--print-timeout 120m`，命令见 [free-design.md](free-design.md)；Gemini 没额度时派 Opus 子代理（`general-purpose`，`model: opus`，后台），说明照同一份模板，只给仓库外的工作目录，写明不读仓库。主会话这期间做别的；交回后自己看截图（一次最多 4 张）。
3. **对照**：派一个 Sonnet 子代理拿零件清单对 master 的 nb-ui 与现版草稿，归成组件缺陷、用法问题、口味差异三类，数值写具体、数清影响面。归成组件缺陷、又只是从代码推断的，主会话先在真实浏览器量过再上板。
4. **评审板**：整体做法（头部、分区的画法、字段的外观）各一题，候选是自由设计版与现版同一块区域的截图并排；组件改动做成一道多选；用法问题列进“直接修”。动主题变量的（例如字段底色）一改全应用都变，推荐另开主题 Task 挑几个页面比过再定。
5. **之后**：选中的组件改动按组件在库所属的 Work 下逐个开 Task；改完并进草稿分支，下一轮按答复改原型。自由设计的页面、截图、报告与对照复制到本地 `designer/r<轮次>/`，不入库。
