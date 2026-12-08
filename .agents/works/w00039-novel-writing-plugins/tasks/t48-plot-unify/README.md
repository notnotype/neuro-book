---
schema: nbook.task/v2
taskId: t48-plot-unify
status: active
updated: 2026-12-07
---

# 剧情与设定统一

## 目标与范围

把设定和剧情统一起来，让作者（Web UI）与 Agent（`eval` `canon` 对象）都能顺手编排剧情与设定；写手上下文（简报）与写完后的检查留到后续。

范围（开发者 2026-12-03 确认）：
- **剧情线与双树编排（承载树 + 因果树）**：新增 `剧情线` 内置模块（主线/支线层级、状态、主旨等）；情节实体同时持有一个**承载坐标**（前史 / 卷→章→拍 / 未排章）与 `0..N` 条**因果边**（前因/后果，允许写章时先游离，也允许标为「独立日常」免入游离提醒）。
- **事件与计划（含前史、未排章池、因果链）**：设定人物时可安排前史、后续补前史；作者与 Agent 能新建、编辑、排序事件与计划、建立因果连接、拆细拍与关联设定变化。
- **伏笔**：拆开“关联设定/条目”（例如人物泪痣挂构思伏笔，不触发敏感物件误报）与“受监控的敏感物件”；支持编排伏笔及节点（埋下/呼应/误导/部分回收/回收），账本可读可写。
- **秘密与知情**：挂在设定体系下，支持在人物设定时配置开局知情/不知道/误信/怀疑，以及随前史与剧情演进。
- **关系合并态度**：把原剧情插件的 `态度`（语义档态度、起因、称呼）并入设定插件的 `关系` 模块，一套数据兼顾静态关系、动态态度与未来的关系网络图。
- **目标收进人物页（选乙）**：底层保留目标条目能力（完整保留跨人物目标对称冲突、隐秘目标绑定秘密、前提变化提醒），界面上收进人物页直接增删改，设定树默认不铺开目标子节点，保留全书目标总览。
- **轻量决策**：支持记录待定问题（如“伤疤来历待定”、到期章）与已定约束。
- **Agent 编排**：沿用 t53 的 CodeAct `eval` `canon` 对象，扩充剧情线、事件/计划（含前史）、伏笔、秘密与知情、目标、决策的读写编排能力。

非目标（本 Task 不做）：
- 故事时间与世界线分叉的编辑界面（底层字段照旧保留）。
- 写手上下文（简报）、写完后的检查（窄问题与试读）、记账管线。

合同：设计评审定稿后更新 `docs/specs/canon/` 与 `docs/specs/plot/` 相关 Spec。

## 决定

| 日期 | 决定 |
|---|---|
| 2026-12-03 | 开发者确认本轮范围：设定与剧情合一，作者与 Agent 能编排剧情（剧情线、事件/计划含前史与未排章、多线/支线推进、伏笔、秘密与知情、关系合并态度、轻量决策）；故事时间/世界线界面、写手简报与写完后检查放以后。 |
| 2026-12-03 | 开发者确认目标收进人物页选**乙**：底层保留目标条目能力（冲突互指、隐秘目标防剧透、前提变化检查，复用已有后端），界面收进人物页直接管理、树里不铺开。 |
| 2026-12-03 | 开发者确认 Agent 编排沿用 t53 的 CodeAct `eval` `canon` 对象。 |
| 2026-12-03 | 评审板第 1 轮（`review v1`）：合并为单一「故事」侧栏（`t48-sidebar=unified`）；人物页「目标」独立为第 5 个核心分页（`t48-char-goals=tab`，核心 5 分页：人物 / 关系 / 目标 / 知道什么 / 经历）；三张全局总表用锚定浮层做轻量就地编辑（`t48-tables-edit=true`）。 |
| 2026-12-03 | 评审板第 1 轮（`review v1`）：「故事编排」纸面单行列表形态未通过（`t48-outline=false`），开发者反馈“列表形式的编辑不太友好”；第 2 轮平面文档流/双栏/矩阵后，开发者进一步明确作者核心诉求是**承载树（卷→章→情节）**与**因果树（编排视图）**的双向绑定，并拍板三个方向：（1）因果树采用**缩进大纲树 + 轻量连线画布双切**；（2）承载树放在「故事编排」页内部左栏（复用活页夹卷/章结构，不挤占全局「故事」侧栏）；（3）在 `t48` 中扩充 `nb-canon` 剧情变更的因果边（`causedBy`）与独立日常标记，作者界面与 Agent `eval` `canon` 对象共用同一套双树。 |
| 2026-12-04 | 评审板第 3 轮（`review v6`）：承载树 × 因果树双核工作台手感通过（`t48-r3-workshop-feel=true`）；模式 1「写章编排」右侧「局部因果」小窗采用**按需自动展开**（有跨章因果或未接因拍时展开，否则收起，手动开关记住偏好，`t48-r3-local-causal-default=auto`）；因果梳理左抽屉「待收编」同步列出**悬尾未接**（已写章节里尚未长出后果的情节，`t48-r3-inbox-dangling=true`）。 |

## 当前状态

2026-12-08 推送后发现 t48 带来两处测试失败（`builtin-manifest.test.ts` 的 `nbook.plot`；Lab 场景覆盖认不到 `CausalOutlineView`、`CausalCanvasView`），开发者让 w00060 的会话顺手修掉：`aeebbf525`，合并 `c6f856fee`（本地，未 push）。侧栏 4 条声明移到插件描述（id 常量在 `plot/shared/sidebar.ts`），两个组件补了同名 `.md`，`canon/author-ui.md` 的贡献点一行改了说法（`5aa5f4bbf`）。验证：受影响测试与类型检查、`plot-author` e2e 8 项通过；`lab-scenes` 因别的组件的控制台报错停在版面比对前，4 个因果场景另用 `nbdev shot` 量过，越界与裁切为 0。晋升 Spec 时另看：`plot/author-ui.md` 侧栏入口表写的贡献 id（`nbook.plot.nav.*`）与两个图标和代码不一致，这次没改。

2026-12-07 S1–S7 全部实施、与最新 `master`（含 `w00043 t34` `book-ref` / `project` 参数合同）集成验证完成，已合入本地 `master`（合并提交 **`f06c2601c`**，未 push），`.worktree/w00039-t48-plot-unify` 与分支 `feat/w00039-t48-plot-unify` 已清理；保留 `status: active` 待开发者手测 Web UI 与按需推进 Spec 晋升：

- `510d7e368` S1：内核因果图（`causedBy` / `standalone`）、树隐藏提升、`binder` 卷→章、临时 HMAC 作者确认签名与快照扩展。
- `0129c934f` S2：可扩展 `eval` `canon` 对象、`PLOTLINE_COMPONENT`、`att → rel` 合并、`fs.相关` 与未排章计划节点（`editableTarget`）。
- `18b1d956e` S3：有界作者后端（`workshop` / `decisions`）与 Agent 剧情编排。
- `e4381b88b` S4：统一「故事」侧栏（退役 `nbook.plot.sidebar`）、人物 5 核心分页（含 `目标` 独立分页与 `rel` 4 列）、`PlotlineCard` 与受保护还原对话框。
- `cd4bcbaf5` S5：串行写入队列与可写总览页（伏笔账本、谁知道什么、待定与约束、全局目标表）及锚定浮层。
- `c2f0b91e4` S6：双树「故事编排」工作台（写章编排 / 因果梳理大纲 + SVG 画布 / 倒置修正 / 390px 单栏抽屉）与 Lab 夹具。
- `ccde59cdf` S7：更新 5 个 e2e 与 `ElementDialog.dom.test.ts`；补齐 `StoryWorkshopPage.vue` 缺失的 `LocalCausalPane` 导入；将 21 个前端文件中未定义的 `--surface-*` / `--bg-base` / `--border-subtle` / `--border-control` 替换为 `nb-ui` 配色契约变量；`ModuleList.vue` 关系表窄态折叠改为 `@container (max-width: 480px)` 并修复 `GoalsPage` / `BeatStreamPane` 窄屏溢出。
- `a8c5c6330` 合入 `master`（`82374ae413`）：解 `agent-object-docs.ts` / `GoalsPage.vue` / `PlotSidebar.vue` 冲突，将 `agent-orchestration.ts`（5 个编排方法）与 `agent-plot.ts`（6 个剧情方法）全部接入 `nbook/shared/book-ref`（可选 `project` 参数、`withBook` / `withWorld`、`bookSubjects` 与作品标注）并扩展 `agent-books.test.ts` 覆盖全部 15 个 `canon` 工具与方法；`f06c2601c` 合入本地 `master`。

### 验证记录（合入前在 `a8c5c6330` 全量跑过，合入 `f06c2601c` 与期间 `w00060` 改动无文件重叠）

- **静态与构建**：`bun run --cwd packages/nb-canon typecheck`、`tsc --noEmit`、`vue-tsc --noEmit -p tsconfig.web.json`（已开启 `checkUnknownComponents: true`）与 `tsconfig.browser-test.json` 全部 0 错误；`bun run build:server && bun run build:web && bun run check:dist && bun run build:e2e` 通过。
- **架构与 CSS 变量机检**：`src/architecture.test.ts` 15/15（含 `取书只经 book-ref`）；`src/ui/theme/style-tokens.dom.test.ts` 1/1（`t48` 全部前端源码 0 未声明 CSS 变量）。
- **单元与集成**：`canon/agent-books.test.ts` 9/9（301 断言，覆盖 15 个工具与方法）；`canon/agent-books-session.test.ts`、`canon/agent-object.test.ts`、`canon/{backend,shared}/`、`plot/{backend/agent-plot.test.ts,plot.test.ts,core/,locales.test.ts}` 合入后合计 395/395 通过；S7 基线另已通过 `nb-canon/tests/` 1016/1016、`agent/backend/eval/` 32/32、`server/dev/` 39/39。
- **Vitest DOM**：`canon/web`、`plot/web`、`style-tokens.dom.test.ts` 51/51 文件、422/422 用例通过。
- **Playwright E2E（4 个文件，57/57 通过，10.0m）**：`canon-author.e2e.ts`、`canon-write.e2e.ts`、`page-agent-guide.e2e.ts`、`plot-author.e2e.ts` 全过（此前 `ccde59cdf` 另已通过 `canon-entry-tree-drag.e2e.ts`、`canon-layouts.e2e.ts`）。
- **1,000 章规模与 `< 960 KiB` RPC 预算（`ccde59cdf`）**：1,000 章 / 200 人物 / 500 秘密 / 60 目标 / 30 伏笔 / 1,050 拍；`workshop` 首算 83.3 ms、缓存复用 12.6 ms、单章筛选 5.5 ms、200 条分页 396,961 B；`secrets` 127,446 B、`ledger` 7,989 B、`goals` 13,701 B、`decisions` 11,385 B，全部 `< 983,040 B`。
- **真实 Chromium 视觉自检（`ccde59cdf`）**：`1440×860` / `1280×860` 与 `390×860` 核查统一「故事」侧栏、`故事编排` 三栏（含 `LocalCausalPane`）、因果梳理 SVG 画布、人物 `关系` 4 列与 `目标` 分页；`390×860` 0 横向溢出，控制台 0 报错。

### 未验证与待关注边界

- 真实外部 LLM 对 `eval` `canon` 新方法的多轮自动编排效果（需单独授权真实模型评测）。
- 本轮未顺手修改的 S1 边角项（后续可按需复核）：`nb-canon/src/service/service.ts` `setChapters` 并发捕获顺序、`nb-canon/src/service/views.ts` 全隐藏前因返回 `[]`、`canon/shared/causal.ts` 被取代计划活跃态过滤、`canon/backend/remote.ts` `authorConfirm` 与 `by.kind === "author"` 联合校验、`canon/testing/text-scene.ts` 可选签名器 stub。
- `e2e/canon-layout-edit.e2e.ts` 未重跑（未改版式编辑逻辑）。

## 下一步

2026-12-07 开发者看了交付：前端没按定稿还原，定为重新出稿再评审、前端全部重写，转 [t54](../t54-plot-ui-redesign/README.md)（对照记录在那里）；本 Task 的后端留用。

1. 开发者在 `master` 上手测 Web UI（故事编排、总览页、人物 5 分页等），反馈体验问题。
2. 确认无阻塞后将本 Task `status` 标为 `done`，并按需推进相关 Spec 的 `planned` 标记晋升。
