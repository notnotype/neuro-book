---
schema: nbook.task/v2
taskId: t02-reading-pages
status: planned
updated: 2026-12-08
---

# 阅读：书籍详情、书首页与章节阅读器

## 目标与范围

待补充。

合同：待补充（链接具体 Spec，或说明行为合同是否改变）。

## 当前状态

2026-12-08 经 nbdev 新建，尚未开工。

已知缺陷（t01 实现时发现，原有问题）：`nb-site-novels-web` 的 `ReaderPage.vue` 在 `onBeforeUnmount` 里调 `persistReadingPosition`，这时路由已经是下一页，函数直接返回，离开阅读页时最后的阅读位置没存。本 Task 重做阅读器时一起修。

## 下一步

待补充。
