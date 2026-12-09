---
schema: nbook.task/v2
taskId: t16-toggle-chip
status: done
updated: 2026-12-09
---

# 新组件：可多选、逐项带色的胶囊

## 目标与范围

新组件：一排可多选的胶囊，每项带自己的颜色，没选是空心圆点，选了是该色淡底；键盘与读屏按多选按钮组。w00039 t54 第 12 轮 r12-lib 的 toggle-chip

合同：组件文档 `ToggleGroup.md`；没有 Spec 条目。

## 当前状态

2026-12-09 完成，合入 master。

- 没有另建新组件：扩展已有的 `ToggleGroup`，加 `variant="chips"`（一排分开、可换行的全圆角胶囊，前面一个圆点；按下时换成这一项的颜色：12% 底、40% 边、颜色与正文色混合的字、实心圆点）与选项的 `color`（缺省强调色）。理由：`ToggleGroup` 本来就是“多选、每项各自按下弹起”，语义与剧情线一致，另建组件会多一套重复的键盘与受控逻辑。导出类型 `ToggleGroupVariant`（nb-ui 入口与插件 SDK）。Lab：`ToggleGroup` 的 chips；单测加胶囊外观。

## 证据

- nb-ui 与应用类型检查过；`components.test.ts` 112 条过（新加胶囊外观一条）。
- 没有加浏览器用例：外观只有颜色与形状，Lab 场景 `ToggleGroup` 的 chips 供截图核对。

## 下一步

无。
