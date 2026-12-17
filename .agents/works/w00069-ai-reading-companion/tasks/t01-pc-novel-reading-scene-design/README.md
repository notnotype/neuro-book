---
schema: nbook.task/v2
taskId: t01-pc-novel-reading-scene-design
status: done
updated: 2026-12-17
---

# PC 端小说陪读「阅读」景交互原型与设计评审

## 目标与范围

完成 NeuroBook 新增 PC 端小说陪读「阅读」景的交互原型探索、真实组件对齐排雷与书籍美学定稿，交付可直接指导后续编码实施的设计决策与高保真参照。

合同：本任务为设计评审与架构排雷（不改产品代码）；后续编码实施新建独立 Task，遵循 `packages/nb-reader`（ADR 0069）、`packages/nb-ui`（三层克制 shadcn + `FloatingShell`）与 `packages/nb-canon`（`w00039`）现有契约。

## 已定决定（4 轮评审定案）

- **D1 · 交互骨架与伴读气质（R1/R2 定）**：
  - 采用「沉浸书籍画布 + 左侧可折防剧透目录 + 右侧活人感伴读（支持 `dock` / `float` / `collapsed` 三态收放）」。
  - 伴读口吻必须自然松弛、像一起追更的书友，严禁 AI 客服腔与机械总结。
- **D2 · 真实组件对齐与 MVP 第一刀切法（R3 定）**：
  - **现成直用（9 项）**：`ReaderStage` / `StagePaper` / `StageFolio` / `ReaderSettings`（9 项排版设置）/ `ReaderProgress` / `FloatingShell` / `SegmentedControl(pill)` / `CanonReadView` / `AgentConversationView`。
  - **轻扩展（6 处，百行级）**：`ReaderChrome` 静默顶栏化、`ReaderToc` 未读章节防剧透锁、`#chapter-start` 插槽、白名单 `<a data-canon-entity>` 复用 `@link-click`（不碰 `v-html.test.ts` 红线）、`nb-canon` 脱敏 `futureChangeCount`、`FloatingShell` `#collapsed` 挂载。
  - **L3 自由视图（5 项）**：去框化伴读流、防剧透设定浮卡、人物小册、收起态光灵、卷轴/双页阅读态整合。
  - **从 MVP 第一刀切掉（留二期或独立 Task）**：后瞻 10 章情绪曲线预抽（MVP 先做「零剧透 / 微提示」2 档按章缓存）、社区 `nb-meme` 梗库（留 `t04`）、外部 TXT/EPUB 导入（ADR 0069 `ReaderSource` 当前只做 `blocks`，MVP 读站内与本地已有 `nb-canon` 作品）、客户端正则重写正文 DOM、独立 `nb-pet` 框架。
- **D3 · 视觉美学基线（R4 定）**：
  - 选定 **V4-B「静谧书斋浮镜」为主基线，并吸纳 V4-A「宣纸眉批」的无框极简克制**（参照稿：`artifacts/review/r4/v4b-glass-reading-desk.html` 与 `artifacts/review/r4/v4a-editorial-marginalia.html`）。
  - 单层 44px 静默顶栏（严禁双层堆叠）、`StageFolio` 居中章扉、暖宣纸实体书页、四套 L1 原子化主题（纸墨昼 / 纸墨夜 / 青岚 / 宣纸毛玻璃，L2/L3 零硬编码色值）。
  - 右侧伴读采用分离式轻薄玻璃薄片（停靠态不用浮层重阴影），内部彻底去框化——零卡片墙堆叠、零假点赞/箭头/胶囊噪音、零工程内部术语。
- **D4 · 同步收进实装与全站规范的 4 项加分细则（R4 定）**：
  1. **保留卷轴 + 双页摊开书卷切换**：复用 `nb-reader` 原生 `paged-spread` 能力，补书脊微影与书眉页码。
  2. **伴读浮镜保留「陪读 / 人物」双页签**：防剧透人物小册随章节解锁动态生长。
  3. **收起态右下角玉质微星光灵**：填进 `FloatingShell` `#collapsed` 插槽，纯静读时退到角落零遮挡正文。
  4. **全站强化禁左边框与去 AI Slop 规则**：引文、抄录、Markdown 引用/代码块、选中段落与伴读卡片一律严禁 `border-left` / `border-inline-start` 装饰色条，改用楷体（`--font-emphasis`）、对称缩进、柔润纸底或发丝线，并已同步回写至 `packages/nb-ui/docs/design-language.md` 与 `.agents/skills/ui-development/SKILL.md`。
- **D5 · 实施排期（R3/R4 定）**：
  - 等 `w00066/t05` 主工作台外壳与三景精装合入 `master` 后，按规则 A 派 `master` Claude 编码落地 PC 端小说「阅读」景 MVP。

## 当前状态

2026-12-17 四轮评审全部完成并获开发者签收（`review` v4，cursor `20261217T074019695Z-fcc1ede1`），本设计任务结项。

## 下一步

待 `w00066/t05` 合入 `master` 后，在 `w00069` 下新建 PC 端小说阅读景编码实施 Task，由 `master` Claude 按 D1–D4 决策落地；移动端（`t02`）、学习精读态（`t03`）与梗插件（`t04`）按后续优先级推进。
