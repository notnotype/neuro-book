---
schema: nbook.task/v2
taskId: t06-novels-web-and-deploy
status: planned
updated: 2026-12-03
---

# 小说站前端实现（nb-site-novels-web）、条款更新、容器压测与上线部署

## 目标与范围

实现 @notnotype/nb-site-novels-web、同步更新 nb-site-web 法律条款与注销留存政策、扩展镜像构建与三 Host smoke、在生产等价容器下验证容量与导入上限并完成 Nginx/证书与上线切换

合同：[`site.novels`](../../../../../docs/specs/site/novels.md)、[`site.novels-comments`](../../../../../docs/specs/site/novels-comments.md) 与 [`site.operations`](../../../../../docs/specs/site/operations.md)（输出 13–15、验收 7）。

## 当前状态

2026-12-03 经 nbdev 新建，尚未开工（依赖 `t04` 与 `t05`）。

## 下一步

实现 `@notnotype/nb-site-novels-web`、更新 `nb-site-web` 法律条款与注销留存规则、扩展镜像构建与三 Host `smoke.ts`、在 1 核 2 GB 等价容器下压测导入/容量边界并交付 Nginx/证书上线方案（生产部署与切换须经开发者明确授权）。
