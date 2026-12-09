---
schema: nbook.task/v2
taskId: t19-field-surface-white
status: done
updated: 2026-12-09
---

# 主题字段试白底细边

## 目标与范围

nbook 主题的字段改白底细边、悬停边加深的试验：挑几个页面并排出比较稿交开发者定，定了再改主题变量。w00039 t54 第 12 轮 r12-field=try-white

合同：主题变量（`themes/nbook/vars.css`、`src/tokens.css`）与 `Input.md` 的“状态”；没有 Spec 条目。

## 当前状态

2026-12-09 完成，开发者在 w00039 t54 评审板 v13 选了 `r13-field=white`。分支 `feat/w00063-t19-field-surface-white` 合入 master。

- nbook 的 `--control-surface` 从 `--text-main` 7% 的叠层换成 `--bg-input`（亮色是纸面的暖白，暗色比面板亮一档），注释写明新的理由：原来防的“`--bg-input` 比窗体底暗”现在由 `colorways.ts` 的不变量 ② 兜着。
- 新增主题变量 `--control-outline-hover`：`tokens.css` 缺省等于 `--control-outline`（别的主题悬停仍不改边），nbook 设成 `--text-main` 30%；`styles.css` 的 `.nb-ui-control` 悬停时用它（聚焦、只读、禁用除外）。登记进 `nbThemeRoleTokens`；没有加进应用的 `THEME_ROLE_VARS`（第三方主题能写的名单，名字公开后不能改），用户主题拿到缺省值。
- 文档：`design-language.md` 的“踩过的坑”第 6 条改成两种守法并写明 nbook 的改动；`authoring-themes.md` 的角色映射加这个变量；`Input.md` 的悬停说明。

## 证据

- nb-ui 全部单测 697 条过；应用前端类型检查过；没有 e2e 断言字段底色。
- 外观：前后对照见本地 `shots/compare/`（编辑场景窗口亮暗、模型编辑对话框、机器人设置页），评审板 v13 的 `r13/field-*.webp`。

## 下一步

无。
