---
schema: nbook.task/v2
taskId: t16-toggle-chip
status: active
updated: 2026-12-09
---

# 新组件：可多选、逐项带色的胶囊

## 目标与范围

新组件：一排可多选的胶囊，每项带自己的颜色，没选是空心圆点，选了是该色淡底；键盘与读屏按多选按钮组。w00039 t54 第 12 轮 r12-lib 的 toggle-chip

合同：组件文档 `ToggleGroup.md`；没有 Spec 条目。

## 当前状态

2026-12-09 代码、文档、单测与 Lab 场景已提交在分支 `feat/w00063-t16-toggle-chip`，待负载降下来后跑 nb-ui 与应用的类型检查和新加的 e2e，过了再合入 master。

- 没有另建新组件：扩展已有的 `ToggleGroup`，加 `variant="chips"`（一排分开、可换行的全圆角胶囊，前面一个圆点；按下时换成这一项的颜色：12% 底、40% 边、颜色与正文色混合的字、实心圆点）与选项的 `color`（缺省强调色）。理由：`ToggleGroup` 本来就是“多选、每项各自按下弹起”，语义与剧情线一致，另建组件会多一套重复的键盘与受控逻辑。导出类型 `ToggleGroupVariant`（nb-ui 入口与插件 SDK）。Lab：`ToggleGroup` 的 chips；单测加胶囊外观。

## 下一步

跑完验证（`/tmp/run-verify-rest.sh` 与 Lab e2e 队列）后写证据、合入；合入时 `lab-nb-ui.e2e.ts` 末尾与 Lab fixtures 和别的 Task 都在追加，按两边都保留解冲突。
