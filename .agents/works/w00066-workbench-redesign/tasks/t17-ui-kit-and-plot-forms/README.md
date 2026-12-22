---
schema: nbook.task/v2
taskId: t17-ui-kit-and-plot-forms
status: active
updated: 2026-12-22
---

# 全站组件展示台与伏笔/剧情设定表单重设计

## 目标与范围

承接 `w00066/t15`（`set-4`）已定稿的新控件体系，定调全站组件展示台、伏笔脉络轴（`plot`）与剧情设定条目页（`canon`），扫清发版前最大的 UI 短板。

## 当前状态（2026-12-21 三大件设计评审全部定稿通过！）

1. **全站 UI 组件展示台 — 正式定稿**（`review` v7 通过，终稿：`.local/ui-kit-plot-forms/r3-final/index.html`）
   - 纯圆胶囊开关（`44×24` `999px` + `18×18` 纯圆白纸球）、极简青黛实心圆+小白点 Radio、Checkbox 0.00px 居中、文字/危险按钮聚焦 0 边框零内线、全量 Select 0.00px 严格等宽、删除单选卡片组；
   - 已明晰 `themes/nbook/vars.css` 声明式令牌与 `packages/nb-ui` 源码升级边界，同步规划升级现有 Lab 为组件展示台并统筹 StyleLab Bench 下游反馈（Item #72）。
2. **伏笔脉络轴 — 正式定稿**（`review` v7 通过，终稿同上）
   - 跨章叙事时间脉络轴（1–120 章真实坐标 + 朱砂当前章线）+ 顶栏极简双区（融合按卷/按人物/按物件多维透镜、需留心提醒聚焦与 `+ 新建伏笔` 浮窗）+ 高层级悬浮浮岛抽屉（0px 挤压左侧丝弦、抽屉内浅槽滑块误差 ≤ 0.04px）+ 右下「待排章」浮钮与向上展开的「待排构想浮笺」一键落轴。
3. **剧情设定条目页（`canon`）— 正式定稿**（`canon-redesign` v5 通过，终稿：`.local/ui-kit-plot-forms/canon-final/index.html`）
   - 严格 1 卡 = 1 真实 `canon` 模块（内置 `<PersonFacts />` / `<PanelBoard />` / `<Relations />` / `<Inventory />` / `<LookFacts />` / `<PlaceFacts />` / `<PeopleHere />` / `<ItemsHere />` / `<Fields />`）+ 每卡右上角真实「版式 (MDX)」模板编辑与段落调序实时重渲染；
   - 18 历史 + 4 推演节点**横向滚动时光书签带**（卷次快跳、羽化遮罩、左右步进、自动居中、推演琥珀只读锁）；
   - 右侧零挤压高层级悬浮**「书房批注便笺」编辑与溯源抽屉**（值本身做主角 + 一体化暖纸变更槽 0.000px 零跳动 + 单行静谧影响预览 + 无横线暖调明度分界承接演变来历 + 数值记一笔浮纸加减筹码与关系/物品表单统一）。

## canon 条目页实装（2026-12-22，分支 `notnotype/w66-t17-canon-page`，未合入、未推送）

- 提交：`ced2772e2` 时光书签带（横向滚动、卷次快跳、点选与方向键自动居中、计划中节点区分）；`e0c3e5584` “全部模块”分页（一个真实模块一张活页卡，渲染各自 MDX 版式，卡上“版式”进真实编辑版式、“单独看”切到该模块分页）与右侧零挤压编辑与溯源抽屉（`EditDrawer` + `ConfirmBar` 的 `drawer` 排法：暖纸槽里两种意图、固定一行的影响预览、来历列表；接真实写入与撤销，关闭后焦点回到原值）；`05b94aa1c` Lab 场景。
- 验证：canon vitest 50 个文件 450 条、bun test 427 条全过；typecheck（tsc + vue-tsc web + browser-test）、`governance:check`、`docs:check` 通过。
- 实机截图：主工作区 `.local/w66-t17-canon-page-shots/`（`light-1440-*`、`dark-1440-*`、`narrow-390-*`，各含条目页、书签带点“最初”、全部模块、抽屉来历、抽屉改值两种意图、MDX 版式编辑）。

### 待开发者拍板

1. 抽屉是 nb-ui 浮动 `SidePanel`，非模态：没有遮罩、点外面不关（Esc 与关闭按钮关），左侧可直接点另一个值换项；定稿稿画了遮罩。
2. “全部模块”排在分页第一个但不是默认分页，默认仍是第一个模块（保持 Spec `canon/author-ui` 输出 9）。
3. 书签带只列“最初”、有记账变动的章、当前章与最新章，打开“计划中”时加只读的计划节点；任意位置仍用原来的“在看”选择器。
4. 抽屉从窗口顶到底，盖住标题栏右侧的面板、写作助手、搜索按钮。
5. 数值的加减筹码、关系与物品表单没有并进抽屉，仍走各自原有界面；抽屉只接管值的编辑与来历。
6. Spec `docs/specs/canon/author-ui.md` 的输出 7、9、16 还写着原来的底部确认条与分页，拍板后再改 Spec。

## 伏笔脉络轴实装（2026-12-22，分支 `notnotype/w66-t17-plot-timeline`，开发者已批准，待协调者合入本地 master，未推送）

- 提交（变基到 master `bfeac5617` 之后的哈希，四个代码提交内容不变）：`30bc54092` 伏笔账本换成跨章脉络轴（`ForeshadowBoard` / `ForeshadowTimeline` / `ForeshadowToolbar` / `ForeshadowDrawer` / `ForeshadowIdeas` / `ForeshadowCreateWindow`，纯模型 `foreshadow-timeline.ts`、写入 `foreshadow-writes.ts`，接真实 canon 读写；删掉旧 `ForeshadowPopover`、`NodeBand`；Lab 场景）；`7da060bca` 按定稿与实机走查校正（刻度 10 章一格、网格与朱砂针铺满、窄屏折行、浮笺与新建窗口版式；nb-ui `Popover` 结构模式限高时身体滚动、左右留白按说明取 16px；canon `PageHead` 加 `toolbar` 插槽；工作台外壳写 `--workbench-corner-reserve`，待排浮钮让开收起的写作搭子）；`f1032f06e` 横滚后名字列下不透出网格线；`0c847cd5a` 工具条窄于 320 像素（IDE 布局里被侧栏挤窄的编辑区）时视角分段换行、标签不截断。
- 实装时的验证（变基前）：`bun run typecheck`（tsc + vue-tsc web + browser-test）通过；vitest（plot、canon 页头、工作台搭子与编辑区、Lab）26 个文件 125 条、bun test（plot、Lab、architecture）532 条全过；nb-ui `Popover` 15 条过；e2e `lab-scenes` 过，`plot-author` 8 条过（首轮验收 6 在 600 宽 IDE 布局下视角标签被截断，切片 7 修后重跑通过）；`governance:check --since master`、`docs:check --since master` 0 失败（范围内 16 条警告都在切片 1–2 碰过的 nb-ui 测试文件里，原有写法）。
- 实机截图：主工作区 `.local/w66-t17-plot-timeline-shots/`：`real-1440-light-*`（开发服务样本项目：主视图、抽屉、节点编排、人物透镜、新建窗口、待排浮笺）、`real-390-light-*`；`lab/`（120 章三卷样本与千章样本，1440 亮/暗、390）；`popover/`（nbook、macos × 亮/暗与 390）。实测：整页与文档横向溢出 0、斜体 0、抽屉打开前后脉络轴外框不变（0 挤压）、抽屉打开时背景压暗约 8%。

### 开发者决定（2026-12-22，事项 #87）

全部视觉与交互按实装现状批准，不改代码：

1. 工具条放进 canon 页头（标题与“在看”下面整行），不另起一条顶栏。
2. 朱砂当前章针用 `--status-danger`（配色表里没有单独的标记色）。
3. 抽屉是 nb-ui 浮动 `SidePanel` 加脉络轴范围约 8% 的遮罩（点遮罩、Esc 关；有未存改动先问），不是全局模态；从窗口顶到底，盖住标题栏右侧按钮。
4. 用卷的下拉（全书或某一卷），不做定稿里的“近 50 章焦距”；长篇每章少于 8 像素时横向滚动。
5. “到这一章”打开章节编排的那一章；删除伏笔不删拍上已有的节点标注。
6. 窄于 320 像素的编辑区里看法分段换行（没有滑动指示块），平时保留滑块。

### 收尾（2026-12-22）

- 提交 `06ec337ae`：Spec `docs/specs/plot/author-ui.md` 输出 10、11 改成脉络轴、编辑抽屉、待排构想与新建窗口；输出 3、6、验收 4、5 与证据随之对齐，输出 13、15、16 里“同新建伏笔”的指向改到新建秘密。Spec 仍是 `planned`（同一份里别的能力还没晋升）。`packages/neuro-book/CHANGELOG.md` 的 [Unreleased] 补一条伏笔账本的改动。
- 变基后的验证：`bun run typecheck` 通过；vitest（plot、canon 界面、工作台界面、Lab）84 个文件 638 条全过；bun test（plot、Lab、architecture）533 条过、1 条跳过、0 失败；`governance:check --since master`、`docs:check --since master` 0 失败。代码测试跑在 master `e3b006b7d` 上，到 `bfeac5617` 为止 master 只多了 `.agents/` 下的文件，没有重跑。e2e 没在变基后重跑，证据仍是实装时的那次。
- 已知问题（从代码看到，没有实机复现，这次不改代码）：抽屉里有没保存的改动时点“到这一章”或“打开源条目”，抽屉直接收起、不先问，改动会丢（`ForeshadowBoard.vue` 的 `open-entry`、`open-chapter` 直接调 `drawer.close()`）。收起按钮、取消、遮罩与 Esc 都会先问。

## 下一步

待周一 2026-12-21 23:05 UTC Claude 周额度重置后，由主工作区 Claude CLI 优先按上述三大件定稿推进 `themes/nbook/vars.css` + `packages/nb-ui` + Lab 展示台、`plot` 伏笔脉络轴与 `canon` 剧情设定页真机实装。

plot 伏笔脉络轴部分：由协调者把 `notnotype/w66-t17-plot-timeline` 合入本地 `master`；上面的已知问题另行安排。

canon 部分：等上面的拍板项答复后改 Spec、再合入。
