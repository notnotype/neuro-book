---
schema: nbook.task/v2
taskId: t20-touch-target-hairline-kbd
status: active
updated: 2026-12-10
---

# 阅读与详情页暴露的 nb-ui 缺口：触控档、Progress 发丝档、Kbd、Button、SegmentedControl、Switch

## 目标与范围

w00062 t02 第 2 轮阅读器原型暴露的三处库缺口：手机端底栏与顶栏按钮要 44px 触控目标，现 IconButton 最大 38、Button lg 42；阅读进度线要 2px 发丝，现 Progress 最细 h-1.5；中文界面里的快捷键标签 Kbd 强制 font-mono，原型只好改用 Badge。三处按库的缺省与尺寸体系统一设计后再改，不在调用方覆写。

2026-12-09 开发者在 w00062 t03 第 1 轮评审里定：阅读与详情页遇到的组件库缺口现在合并成本 Task 一次改完，不随页面再开。除上面三处，并入下列四处；开工时先对着 w00062 t02 已合入的阅读页与详情页的实际用法（`packages/nb-reader`、`packages/nb-site-novels-web`）逐项核对现象，核对不出缺口的删掉：

- Button：缺“透明底、危险色字”的变体（评论治理的删除、下架现在自己写样式）；最小档与行内文字没对齐。
- SegmentedControl：选项前放不了图标或头像；没有大一档的尺寸。
- Switch：开关旁标签没有统一画法。
- 渲染成链接的 Button：外观是按钮、语义是链接。

2026-12-10 w00062 t03 第 2 轮首页与搜索页原型再暴露三处，同样并入，开工时同样先核对：

- 圆角：现最小档 6px，筛选芯片、命中词标亮、行内小标记要更小的一档（原型只好写字面圆角被检查拦下）。
- 可移除的筛选芯片：现在要 Badge 加 IconButton 自己拼，缺“带 × 的一个整体”。
- DropdownMenu 两行项：菜单项只支持单行，继续阅读下拉要“书名 + 章节名与进度”两行。

合同：组件库的合同在各组件同名 `.md`，没有 Spec 条目。实施计划见 [plan.md](plan.md)。

## 当前状态

2026-12-09 经 nbdev 新建。2026-12-10 对着 master 逐项核对完（十一项，其中最小档对齐一项已不成立，删去），取舍与切片写进 plan.md；库侧分两片做，调用方迁移归 w00062。

## 下一步

派库 A、库 B 两个 `coder` 分支实现，主会话审 diff、验证、合入 master，再迁调用方。
