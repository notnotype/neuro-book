---
schema: nbook.task/v2
taskId: t51-entry-properties
status: done
updated: 2026-12-01
---

# 条目属性对话框

## 目标与范围

把“移动到……”与“添加模块”合成一个两栏的“条目属性”对话框：种类、上级、分组、出场、马甲与模块的增删

来源：开发者 2026-12-01 的反馈。计划见 [`plan.md`](plan.md)，顾问意见见 `evidences/designer-gemini.txt`。

合同：[`canon/author-ui.md`](../../../../../docs/specs/canon/author-ui.md)（t51 输出 38、41、43；t52 输出 48、55）。

## 决定

1. 开发者看过计划要点后要求先看静态稿（2026-12-01）：在 Lab 草稿区出稿、发评审板，定了再实施。
2. 评审板第 1 轮（`artifacts/review`，草稿 `lab/web/drafts/w00039-t51`）：`t51-dialog` 同意按稿做（两栏，左栏种类、出场与可收起的“在设定里的位置”，右栏模块清单，取消勾选即去掉、行尾标记、页脚汇总、一次保存；390 宽换成“基本”“模块”两页）；`t51-title` 叫“条目属性”（2026-12-01）。

## 当前状态

已完成（2026-12-01）：
- Spec：`canon/author-ui.md` 输出 41 改写成条目属性，6、38、43 跟着改，仍标 planned（master `41172bd1a`）。
- 实现（`6f5b94637`）：新组件 `EntryPropertiesDialog`（取代 `AddComponentDialog`、`MoveDialog`，两者连同 dom 测试与 Lab 场景删掉）；`ComponentChecklist` 加 `removable`、`removing`（去掉了 `present` 事件与“恢复‘某某’”的写法）；`EntryPage` 的入口统一发 `properties`（带 `kind`、`appears`、`modules`），“＋”可读名“管理模块”、只要能写就出；宿主一次写入 `place` 加模块的增删。
- 前端实现审查（Sonnet）：重要 1、建议 9，处理见 `evidences/impl-review-triage.txt`（改了 9 条，模板与“将去掉”的一条不改并写明理由），修正提交 `bc8718a84`；Spec 输出 41 跟着补了几句（master `e64157c80`）。
- 验证：`typecheck` 过；dom 测试（`entry-page/` 整个目录、`NewEntryDialog`、`entry-page`、Lab 场景覆盖）137 条过；新加的两条（左栏 Ctrl 加回车、开着时别处加上了模块）各做一次变异检查，改坏后都失败。e2e：`canon-character`、`canon-layout-edit`、`canon-author` 25 条里过 23 条，挂的两条是已知的原有失败（`canon-author` 688、`canon-character` 90）；修正后重跑改过的那条（条目属性）过。
- 合入 master（`47cf9b791`），worktree 与分支已删。4317 重启（新加了文案键）后在真实页面上点过：“＋”打开焦点在搜索框、勾与取消后页脚汇总、页头种类打开焦点在种类，没有页面错误。
- Spec 晋升：Opus 逐句核对（`evidences/spec-promotion-opus.txt`），65 条里过 40、没有测试 21、与字面不一致 4、没实现 0。字面的 4 处改 Spec 贴实现（输出 41 收起那一行、窄版的 560、输出 43 冲突后再保存与失败提示的位置，master `3751f4db8`）；缺的测试由 Sonnet 子代理补（只写测试，子代理中途卡住，写好的用例主会话审过、跑过 133 条、做了版本冲突的变异检查后提交，master `3242eedd9`）；输出 38、41、43 去掉 planned。

## 下一步

无。核对时记下的一条观察留给开发者看：保存被拒后错误占着页脚，作者再改勾选时看不到“这次会改什么”的汇总（输出 41-34，未改）。
