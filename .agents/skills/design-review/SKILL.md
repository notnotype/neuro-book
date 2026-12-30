---
name: design-review
description: NeuroBook 新界面或界面大改需要开发者拍板时使用：派盲评、出融合稿、发 nbdev 评审板、记录决定、验收还原。
---

# 界面设计评审（NeuroBook · `nbdev` + Lab 本地适配层）

> **全机通用真相源（本文件不复述通用 Stage 1/2 与三道卡口原理）**：
> - 两阶段工作流、优先级顺序与发现验证：`~/.agents/skills/ui-design-workflow/SKILL.md`
> - 三道卡口（Gate 1 / 2 / 3）与 10 项工程清单：`~/.agents/skills/ui-design-workflow/checklist.md`
> - Stage 2 还原、融合、状态动效矩阵与薄库演进：`~/.agents/skills/ui-design-workflow/fusion-and-fidelity.md`
> - 唯一选模、动态席位配额与读图上限：`~/.agents/MODELS.md`
>
> 编码与组件复用见 [ui-development](../ui-development/SKILL.md)，本仓通过稿参照与自检见 [house-style.md](house-style.md)。

## 本地阶段动作与分流

1. **摸底与注意力排序**：用 `nbdev find <词>` 查已有产物、`nbdev shot` 截现状，从代码与 Spec 列齐完整功能清单；版式未定或信息密度高时，先与开发者定注意力排序。
2. **Stage 1 · 选路径并发盲评（R1）**：先查 `~/.agents/MODELS.md` 取当前生效席位数与选模，经 **Orca 原生 Chat** 派单（要求每个席位报告开头列出实际读到的规则文件，缺一份即停）。动手前过 [house-style.md](house-style.md) 锚定同类通过稿（`w00050 t08`、`w00074 t03` 教训），并按场景选路径：
   - **路径 A · 纯 HTML + Tailwind 盲评发散（主推全新页、大重构、独立网页）**：只给 `frontend-design`、[house-style.md](house-style.md)、令牌说明与硬禁项，**不塞整份 `ui-development` 或 `design-language.md`**；消费 `/_nbdev/libs/{tailwind.js,nb-ui-tokens.css,icons.js}`，模板见 [free-design.md](free-design.md)。
   - **路径 B · Lab 草稿区 Vue + Tailwind（`drafts/<w>-<t>/`）**：适合已有清晰框架、直接做数据驱动真机交互原型的场景；加载 [ui-development](../ui-development/SKILL.md)，定稿走**保留 Gate 2/Gate 3、跳过 HTML `gap-board` 与翻译重抄的受控视图直迁**（[fidelity.md](fidelity.md#零vue-草稿定稿直迁路径fast-track)）。
   - 仅在某状态才出现的元素（提示、错误、空态、加载）并排展示两种状态验证无意外位移（`w00037 t09` 教训）。
3. **Gate 1 预检、发 R1 评审板与组件复盘**：主会话按 `~/.agents/skills/ui-design-workflow/checklist.md#gate-1-pre-board-free-design-light` 逐席亲眼核验后，经 `nbdev artifact publish` 发板；若发现 `nb-ui` / `nb-layout` 缺能力或状态跳宽，在库所属 Work 开 Task 改库并在板上列“库做不到的，主会话去改库”（`w00039 t54`）。稿子反复不好看且找不到根因时，走[自由设计对照](#自由设计对照)反向体检 `nb-ui`。
4. **R1 → 唯一融合定稿 R2（多席点名融合必走）**：**R1 多席盲评答复只是方向输入，不等于真机开工批准。** 只要开发者点名融合多席部件，必按下方操作表走完 R2 并经开发者对**唯一一份 R2 原型**点头归档，才进入 Stage 2：

| 步骤 | 责任与可见材料 | 产物与完成条件 |
|---|---|---|
| **① 冻结 R1** | 总管汇总 R1 答复，保留 R1 归档目录（`r1/`）不覆盖 | Task README 记清入选席位、保留点与弃用理由 |
| **② 部件来源表与唯一骨架** | 单一融合负责人先写表：`部件 \| 来源席位 \| 取什么 \| 舍什么`（说不出解决什么问题的不取）；指定**唯一主骨架席位**（布局、字阶、底色、圆角） | 全页只留 1 处详情、1 处指令输入、1 处总装状态；其余席位入选件全部转译到主骨架数值 |
| **③ 产 R2 融合原型** | 基于主骨架产出可点 `r2/` 原型，补齐**全部待命 / 少量在跑无图 / 多数丰富**三种真实数据态，做活 2–3 组核心状态转移 | 通过 Gate 1 预检；若本轮 Task 另安排 R2 多席独立复核/改稿，各席基于同一融合 brief 与指定可见材料产出 `r2-<席>/`，由总管收敛差异后形成唯一待裁决稿 |
| **④ R2 发板定稿** | 换新题号发布 R2 评审板，`nbdev answers` 读答复并 `ack` | 开发者点头批准**这一份** R2 原型并归档入库，Stage 1 才算完成 |

5. **记录决定**：`nbdev answers` 读答复，按编号写进 Task README，再用 `nbdev answers ack … --through <cursor> --include <Task README>` 同提交确认；计划写进 `plan.md`。
6. **Stage 2 · 定稿落真机与验收**：行为写进 Spec 后按 [fidelity.md](fidelity.md) 执行（路径 B 走 Vue 受控视图直迁，路径 A 走 HTML 还原稿 → 融合清单 → 还原清单；**两条路径均须完成 Gate 2 实测数值锚定、封闭式状态转移表与 Gate 3 双重终审**）。开发者在真机对照板点头前不算完成，不合入。

## 草稿放在哪里

- **Lab 草稿目录（路径 B）**：`packages/neuro-book/src/plugins/lab/web/drafts/<workId 短号>-<taskId 短号>/`（如 `w00076-t14/`），原生支持按席位/轮次建子目录（`r1-a/`、`r1-b/`…、`r2/`）。三文件分离：
  - `*View.vue`：纯受控视图（Tailwind + `nb-ui` L1/L2，定稿可 `git mv` 入插件）；
  - `mock.ts`：真实样本数据与内存交互状态机；
  - `fixtures.ts`：从 `nbook/plugins/lab/web/scene-kit` 导入 `defineDraftFixture` 一行登记（草稿免写同名 `.md`、免手写 `*Fixture.vue`、免分层 JSON schema 与 `noInput` 理由）。不跨插件引图片素材（复制到草稿目录或用 Lab 样本图，依据 `w00056 t06` 教训：`architecture.test.ts` 会拦截）。规则见 [`ui/component-lab`](../../../docs/specs/ui/component-lab.md)。
- **草稿留在草稿分支评审**：在独立草稿 worktree（`.worktree/<Work 短名>-<Task>-drafts`，分支 `draft/<Work>-<Task>`）内开发，通过 `bun run typecheck:web`、`fixtures/index.dom.test.ts` 与 `src/architecture.test.ts` 即可，**不再未审先合入 `master`**。评审板经 `<div data-nbdev-lab="..." data-checkout="<草稿 checkout>">` 直嵌；跨轮次新增 `r2-*` 场景 id，不覆盖历史版本引用的旧 id。定稿实装完成并合入 `master` 前清理整个 `drafts/<work>-<task>/` 目录。
- **评审板产物**：放主工作区 `.agents/works/<workId>/tasks/<taskId>/artifacts/review/`，`index.html` 为唯一入口；路径 A 纯 HTML 候选放同目录 `r1/`、`r2/`… 随 `nbdev artifact publish` 一起入库；`versions/` 与 `answers/` 只由 `nbdev` 写。非直嵌图片按 [本地与入库](../../works/README.md#本地与入库) 转 WebP；完整截图集留本地 `.local/agent/works/<workId>/<taskId>/shots/` 不入库。

## 评审板怎么写（`nbdev` 本地硬规）

模板见 [`review-board-expressive.html`](../../../packages/dev-panel/docs/examples/review-board-expressive.html) 与 [`review-board.html`](../../../packages/dev-panel/docs/examples/review-board.html)。本地适配硬规逐条执行：

- **默认亮色 + 暗色联动顶栏**：评审板与内嵌原型默认亮色显示，监听 `window.nbdev.context` / `onContextChange` 跟随顶栏明暗开关实时切换，双色板均须打磨。
- **多方案 Tab 切换板 `0ms` 秒切与后台暂停（硬规）**：严禁使用 `hidden` 或 `display: none`；必须后台预加载全部面板，以绝对定位叠层 `visibility: hidden; pointer-events: none`（激活态 `visibility: visible; pointer-events: auto`）实现 `0ms` 瞬切，并**对隐藏 pane 暂停持续动画与轮询计时器**（避免多席原型并发跑动画拖卡评审板）。
- **实装验收板横屏对照（硬规）**：定案设计稿与真机必须在**同页横屏对照**——优先全宽横屏 `0ms` 瞬切，辅以可选横屏等比缩放并排；严禁强拆成窄竖屏半栏。
- **`<div data-nbdev-lab>` 完整宿主大组件首屏直嵌（硬禁令，2026-12-29 升级）**：
  - 上 `nbdev` 验收板**严禁只拉孤立小组件单摆**；**首屏（第 1 号主签）必须嵌入目标改动所处的真实完整宿主大组件 / 整页 / 整工作台实景**（让开发者在全局比例、周边元素与联动上下文里验收），同时严禁把批准卡、提问卡、托盘、单条菜单项拆成孤立碎片小框单摆；单组件多态细看与临界窄宽态只能作为**第 2+ 号补充页签**并存，不可替代首屏大组件实景。
  - 写法：`<div data-nbdev-lab="<组件名>" data-scene="<场景>" data-checkout="<草稿或实装 checkout>" data-min-height="360"></div>`（禁止硬编码端口号；右上角自带全屏、宽度预设与「在 Lab 打开」）。Before/After 对比可左放 `data-checkout="main"`、右放实装分支；清理 worktree 前运行 `nbdev artifact freeze`（或 `close --freeze`）冻结 `_posters/` 海报。
- **`dev-panel` 与非 Lab 独立页的 Stage 2 验收办法**：不在 Component Lab 内或受常驻面板端口锁（如 `4400`）制约的页面，将新视图实现为纯数据驱动组件，配固定样本（覆盖待命/稀疏/丰富态）构建独立预览页，用 `<div data-nbdev-embed="...">` 直接嵌进评审板与定稿横屏 `0ms` 瞬切对照；通过 Gate 3 并获主人点头后，再短暂切换 `4400` 实机核验真实接口与轮询行为。
- **纯 HTML 活原型与离线库**：路径 A 原型用 `<div data-nbdev-embed="r1/a.html" data-height="640"></div>`（配合 `window.nbdev.stage.openFullscreen`），不手写裸 `<iframe>`。页面消费内置离线库（不拷 vendor）：
  - `<script src="/_nbdev/libs/tailwind.js"></script>`
  - `<link rel="stylesheet" href="/_nbdev/libs/nb-ui-tokens.css">`（注意其与真机 `themes/nbook/vars.css` 存在约 60 个变量差值，详见 [free-design.md](free-design.md)）
  - `<script src="/_nbdev/libs/icons.js" defer></script>`（`<span data-nb-icon="sparkles"></span>`）
- **声明式交互与所看即所问（`w00076 t07`、`w00022 t29`）**：
  - 单行题条：`data-nbdev-layout="ribbon"` + `data-nbdev-options` + 可选一句 `data-nbdev-desc`，题目、画面、选项同屏呈现；不写引导废话。
  - 局部放大与直配卡片：局部细节用 `<img data-nbdev-crop="x,y,w,h">`（普通 `<img>`，严禁自写看图弹层，防按返回退出评审页）；还原差异用 `<figure data-nbdev-marks="xxx.marks.json" data-nbdev-marks-view="cards">`。
  - 非阻断记录放 `<details data-nbdev-archive>` 收底，不排在最后一题之后。
  - 每道选择题必留“其他，按我说的来”（普通板自动补，自绘 `data-nbdev-ui="custom"` 须自画 `__other__` 项）。
  - 重画重问必须换题号并用 `nbdev ask supersede` 收掉旧题。

## 提问、发布与答复

- **区分问在哪**：需看图/并排比较的进评审板；纯文字几句话说清的直接在会话里问，决定照样编号入 Task README。
- **提问标记**：节容器写 `data-nbdev-question="<题号>"`、`data-nbdev-type`，候选写 `data-nbdev-option="<值>"`，推荐写 `data-nbdev-recommend`（语法见 [提问标记](../../../packages/dev-panel/docs/file-formats.md#提问标记) 与 [例子页](../../../packages/dev-panel/docs/examples/questions.html)）；装饰徽标与操作按钮加 `data-nbdev-skip`；默认选答，阻断项才标 `data-nbdev-required`。
- **发布与链接纪律**：
  - 运行 `nbdev artifact publish <workId> <taskId> review --kind design --title "<本轮标题>"`（首版需 `--kind`；**换轮次或改标题必显式传 `--title`**，否则沿用旧版标题，`w00059 t05` 教训）。
  - 发布自动跑 6 项结构警告（末题后未收折、题离画面太远、同图标注重复、自写看图层、自绘题缺 `__other__`、已答题重画未换号；纯文字题可标 `data-nbdev-text-only` 豁免）。
  - **常规发布不发一次性登录链接**：直接汇报面板标题与待拍板重点；仅重启 `nbdev` 导致会话失效后补发登录链接。
- **读答复与确认**：`nbdev answers <workId> <taskId> review --json` 读答复与 `cursor`；后台等待加 `--wait`（退出码 4 原参数重挂，退出码 0 处理并 `ack` 或带 `--since <cursor>` 重挂）。口头决定用 `nbdev answers record … --set <题号>=<值>` 代录。决定入 Task README 后执行 `nbdev answers ack <workId> <taskId> review --through <cursor> --include <Task README 路径>` 同提交确认。

## 谁来搭草稿

所有派单统一走 **Orca 原生 Chat**，每次派单前读取 `~/.agents/MODELS.md` 确定当前动态席位数与模型，不在本文件硬编码席位数字或模型 ID。

- **多席盲评流水线（守住 15 GiB 宿主机单活内存红线）**：
  - **路径 A（纯 HTML + Tailwind 盲评发散）**：各席互不看稿、在隔离目录产出独立 HTML 原型（消费 `/_nbdev/libs/`），主会话收齐并过 Gate 1 后，组装入同产物 `review/r<轮次>/` 的 `0ms` 叠层切换板统一发布。
  - **路径 B（Lab Vue 草稿分目录零冲突盲评，`w00022 t30`）**：
    1. 从 `master` 建唯一草稿集成 worktree `.worktree/<work>-<task>-drafts`（分支 `draft/<work>-<task>`），按本轮席位数派生临时盲评 worktree；
    2. 各席只在各自子目录 `packages/neuro-book/src/plugins/lab/web/drafts/<work>-<task>/r1-<席>/` 写入 `*View.vue`、`mock.ts`、`fixtures.ts`，不改公共注册表、不起常驻 dev 服务；
    3. 交回后总管在唯一草稿 worktree 一次性零冲突合并各席分支、删临时 worktree，跑 `bun run typecheck:web`、`fixtures/index.dom.test.ts` 与 `src/architecture.test.ts`，用 **1 个**受管 dev 服务在评审板并排直嵌盲评。
- **已有定稿随模型变更迭代**：说明里给定稿原码与截图，逐条写明保留、修改与删除项，不重写丢掉已审结构（`w00039 t54` 第 24 轮教训）。
- **单点小稿自己写**：只问一两处细节时主会话直接画，不派盲评席。
- **派单与交回规范**：每轮新开席位，写明目标、功能清单、通过稿参照、目录边界与禁止自启常驻 dev；要求交回报告开头列出实际读到的规则文件，并说明文件清单、主路径操作、活状态转移参数与发现的模型/组件缺口，总管在真机抽查主路径与控制台报错再上板。

## 数据驱动的原型

界面背后是尚未实现的新数据模型或计算规则时，在 Lab 草稿目录做数据驱动原型：

- **类型与纯引擎**：状态类型与纯写入/计算/校验函数独立存放，视图只做渲染与触发。
- **按真实写入搭样本**：样本由一串真实写入生成，页顶放步骤条可回退任意一步，旁留“数据”栏显示存储原样与派生值（`w00039 t16` 借此提前发现十余处提案缺口）。
- **主路径真写与点查**：关键动作真改状态、块级包出错兜底；交板前用 `nbdev shot -- -c <组件> -s <场景> --click <选择器> …` 或真机走完主路径，确认零 `pageerror` 与 Vue 警告。

## 自由设计对照

本节特指**以体检 `nb-ui` 基础组件为目的的仓库外零先验盲测**（用 `nb-ui` 搭了几轮仍不好看、怀疑基础组件底层配比或表单件缺陷时启用；`w00039 t54` 第 12 轮对出 9 项组件缺陷）。常规整页纯 HTML 发散走路径 A，两套模板同见 [free-design.md](free-design.md)。

1. **零先验出稿**：在仓库外隔离目录派设计席（选模查 `~/.agents/MODELS.md`，走 Orca 原生 Chat），只给用途、痛点原话、样本数据与约束，不给仓库路径与现有组件名，要求产出可交互 HTML + 截图 + 逐零件数值清单。
2. **只读对照 `nb-ui`**：按 `~/.agents/MODELS.md` 派独立只读审查席，拿零件清单逐项对比 `packages/nb-ui/` 源码与现版草稿，归类为「组件缺陷 / 用法问题 / 口味差异」并列出影响面；仅从代码推断的缺陷先在真机实测再上板。
3. **上板决策与改库**：整体画法并排对比提问，组件缺陷做成多选题，用法问题直接修；选中项按库所属 Work 建 Task 改库后并回草稿分支。仓库外过程文件归档到本地 `designer/r<轮次>/`，不入库。
