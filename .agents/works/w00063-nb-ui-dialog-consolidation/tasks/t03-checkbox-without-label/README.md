---
schema: nbook.task/v2
taskId: t03-checkbox-without-label
status: active
updated: 2026-12-09
---

# Checkbox 不传文字时只画方框

## 目标与范围

nb-ui Checkbox 不传 label 也没有默认插槽时，旁边显示字面的 false、true（w00039 t54 第 8 轮走查发现）；改成只画方框、可访问名称经 ariaLabel 或 Field 标签给出，同名文档与契约测试跟着改。开发者 2026-12-09 说可以顺便修。

合同：组件同名文档 `packages/nb-ui/src/components/form/Checkbox.md`（没有 Spec 条目）；新增 `ariaLabel`，去掉“没有文字时显示 true、false”的回退，0.5 迁移说明的“新增”“行为变了的”各记一条。

## 当前状态

执行位置 `.worktree/w00063-t03-checkbox-without-label`，分支 `fix/w00063-t03-checkbox-without-label`，提交 `647b3a444`。

- 改了什么：`Checkbox` 没有 `label`、`description` 与默认插槽时只画方框，不画文字列，方框不按行高下移；新增 `ariaLabel` 落在原生框上（同 `Switch`）。回退值没有记录的理由，来自 w00029 t03 搬进来的旧写法；仓库里没有调用方靠它显示文字（自闭合、没传 `label` 的用法在新应用与各包里 0 处）。
- 文档：`Checkbox.md`（简介、布局、数据、状态）、`migration-0.5.md`；Lab 场景 `no-label` 改成只画方框、带 `ariaLabel`。
- 验证：
  - nb-ui `bun run test` 53 个文件 678 条通过；契约测试改成断言没有文字、`aria-label` 落在原生框、有 `label` 时照常显示且不写 `aria-label`（旧实现会在第一条断言失败：文字是 `false`）；
  - nb-ui `typecheck` 与应用 `vue-tsc -p tsconfig.web.json` 退出码 0；
  - `nbdev shot` 截 `no-label`、`checked`、`unchecked`，nbook 与 macos 两个主题 × 亮暗，390×844，`problems` 全为空；`no-label` 只有方框。第一次截 nbook 主题时 `nbdev shot` 以退出码 1 结束、报告里没有问题，原因没查；单独重拍 nbook 亮色的 `no-label` 正常。
- 审查：改动小、不碰并发与数据格式，按审查分档不派审查。

## 下一步

1. 合入 master：自动模式拦下了主工作区的合并，等开发者执行 `git merge --no-ff fix/w00063-t03-checkbox-without-label`。合入后 Task 标完成。
