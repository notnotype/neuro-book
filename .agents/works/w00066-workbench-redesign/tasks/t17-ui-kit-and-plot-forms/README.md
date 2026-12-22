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

## 下一步

待周一 2026-12-21 23:05 UTC Claude 周额度重置后，由主工作区 Claude CLI 优先按上述三大件定稿推进 `themes/nbook/vars.css` + `packages/nb-ui` + Lab 展示台、`plot` 伏笔脉络轴与 `canon` 剧情设定页真机实装。

canon 部分：等上面的拍板项答复后改 Spec、再合入。
