---
schema: nbook.task/v2
taskId: t10-textarea-size
status: done
updated: 2026-12-09
---

# Textarea 加 sm、md 两档

## 目标与范围

`Textarea` 与 `Input`、`TagInput` 一样有 `sm`、`md` 两档，字号跟主题的 `--text-xs`、`--text-sm` 走。

起因：w00039 t54 第 11 轮 Gemini 的组件复盘：编辑窗口里参与者用的是 `sm` 的 `TagInput`，旁边的描述 `Textarea` 没有尺寸档，字号写死。开发者 2026-12-09 在评审板 `r11-lib` 选了这一条。顺带发现 `Textarea` 原来写死 Tailwind 的 `text-sm`，不跟主题的 `--text-sm`。

合同：`packages/nb-ui/src/components/form/Textarea.md`（“布局与交互”一句、`bare` 一句、数据的 `size`）。

## 当前状态

已合入 master。分支 `feat/w00063-t10-textarea-size` 一个提交 `bbb2b4be5`：`size`（缺省 `md`）；`md` 字号 `--text-sm`、行高 20px、内边距同原来，`sm` 字号 `--text-xs`、行高 18px、内边距小一档；`bare` 也按 `size` 定字号与行高（原来的 `text-sm` 本来就盖住了文档说的“随容器”，文档改成实际的样子）。只写字号的类不带行高，所以行高写明，自动长高按它算行数。契约测试补两档的字号；把 `sm` 改回 `md` 的字号时它失败。Lab 加 `small` 场景。

验证：nb-ui 契约测试 14 条、nb-ui 与应用 `vue-tsc` 都过。Lab（本 worktree 的开发服务）：`md` 14px 字、20px 行高、内边距 12/8，自动长高的 4 行仍是 98 像素，和改之前一样；`sm` 12px 字、18px 行高、内边距 10.5/5。
