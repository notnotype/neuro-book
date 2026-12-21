---
schema: nbook.task/v2
taskId: t17-ui-kit-and-plot-forms
status: active
updated: 2026-12-21
---

# 全站组件展示台与伏笔/剧情设定表单重设计

## 目标与范围

承接 `w00066/t15`（`set-4`）已定稿的新控件体系（暖纸案台、浅槽放纸、同心圆角、毛玻璃下拉），定调全站组件展示台（指导 `themes/nbook/vars.css` 令牌调整 + `packages/nb-ui` 组件形态升级 + 现有 Lab 升级为组件展示台），并彻底重塑卡住发版的伏笔账本/编辑表单（`plot`）与剧情设定条目页/表单（`canon`）。

## 当前状态

- **2026-12-21 r1 盲评（v1，提交 `2c7dbec4d`）已获主人答复（`20261221T163851910Z-08f93db7`）并签收**：
  1. **组件展示台**：锁定以 **甲稿** 为基座（展示台整体认可），需修两处细节：① 下拉菜单宽度严格与触发输入框等宽（对齐真机 `nb-ui/Select.vue` 的 `var(--reka-select-trigger-width)` 契约）；② 检查并加圆不够圆的控件（点名 Radio 单选按钮等）。
  2. **架构边界确认（实查 `nb-ui` 源码）**：`themes/nbook/vars.css` 声明式主题变量可改圆角/高度/表面角色映射，但不能改 DOM 结构；`SegmentedControl`（浅槽放纸）、`Switch`（圆角方槽纸块）、`NumberInput`（左右加减）、`Slider`（竖纸钮）、`RadioGroup` 及 `nb-ui` 工程缺陷（`sideEffects`/Button 阴影变量/去 `Kbd` 等）须直接升级 `nb-ui` 组件源码，本次评审直接面向真机实装定调。
  3. **伏笔账本 & 伏笔表单**：主人明确否定现有「未回收 / 久未提起 / 待排回收 / 已放弃」一行筛选分段 + 表格展示模式，要求**打翻重做**交互范式。
  4. **剧情设定条目页**：主人要求**更实际**，直接贴合 NeuroBook 内部真实交互把完整编辑交互做实（`EntryPage` 多分页与「在看」时间点/线/按计划开关、`CharacterCard` 点击值弹出锚定 `ConfirmBar` 含「从最初起 / 从第 N 章起」意图与「发生了什么」与影响预览、字段来历展开 `OriginList`、`PanelView` 数值卡与「记一笔」流水、`FieldTable` 列表增删改与 `ElementDialog`、自定义添加资料项）。

## 下一步

启动 r2 迭代（3 席 Antigravity，0 Claude 消耗），发布 `w00066/t17/review` v2：
- 组件展示台：基于甲稿精修（等宽下拉 + Radio/控件圆润度补齐 + 标清主题变量 vs `nb-ui` 组件改造项）；
- 剧情设定条目页：1:1 贴合 NeuroBook 真机 `canon` 内部交互做实全套编辑流程；
- 伏笔账本 & 表单：彻底打翻旧 5 分段表格骨架，3 席分别给出 3 套全新交互范式（A 叙事时间轴泳道 / B 写作焦距分流板 / C 线索卷宗与多维实体聚合）供盲评。
