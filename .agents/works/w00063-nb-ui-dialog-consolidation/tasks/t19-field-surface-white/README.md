---
schema: nbook.task/v2
taskId: t19-field-surface-white
status: planned
updated: 2026-12-09
---

# 主题字段试白底细边

## 目标与范围

nbook 主题的字段改白底细边、悬停边加深的试验：挑几个页面并排出比较稿交开发者定，定了再改主题变量。w00039 t54 第 12 轮 r12-field=try-white

合同：待补充（链接具体 Spec，或说明行为合同是否改变）。

## 当前状态

2026-12-09 出了前后对照，交开发者在 w00039 t54 的评审板 v13（题 `r13-field`）定。

- 试法：nbook 主题的 `--control-surface` 从 `--text-main` 7% 的叠层换成 `--bg-input`（亮色是纸面的暖白 `#fffcf5`，暗色 `#383129` 比面板亮一档；`colorways.ts` 的不变量 ② 保证它不暗于面板），`.nb-ui-control` 悬停时边框加深到 `--text-main` 30%。在草稿 worktree 里临时改、拍完还原，没有提交。
- 原来用叠层的理由（`vars.css` 注释）：与配色解耦，防某套配色把 `--bg-input` 调得比窗体底还暗。现在配色表有不变量 ② 兜着，这条理由已不成立。
- 截图在本地 `shots/`：编辑场景窗口（亮、暗）、模型编辑对话框、机器人设置页，各一组前后；`compare/` 里是拼好的对照。亮色下灰坑没了；暗色几乎不变。

## 下一步

开发者选 `white` 后：改 `themes/nbook/vars.css` 的 `--control-surface`（留注释写新的理由）、`styles.css` 加悬停边；查别的主题（aurora、editorial、macos）要不要同改；跑受影响的截图与 e2e。
