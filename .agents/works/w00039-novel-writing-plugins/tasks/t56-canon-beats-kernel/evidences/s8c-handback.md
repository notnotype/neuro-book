# 第 8c 段交回：e2e 清单

分支 HEAD `84d6d286c` 上跑 [s8](../plan/s8-follow-up.md) 列的 11 个 e2e 文件，由 Sonnet 子代理执行，2026-12-17 交回。子代理没改 e2e 与辅助函数，没有提交。

## 命令

```bash
cd packages/neuro-book && NB_E2E_WIDE="t56 换了世界日志格式与剧情变更形状：确认 canon 作者界面、星瑕样本、条目页与 Agent 审批在新形状上照常" prox bun run test:e2e canon-author canon-character canon-write canon-layouts canon-layout-edit canon-modules canon-entry-tree-drag canon-world-kinds canon-tags agent-approval-canon lab-scenes
```

起跑负载 11.75，跑了 30.5 分钟，期间别的会话把负载推到 25 到 37。t56 动工前没有 e2e 基线，存疑的在分支起点 `a0196a8d0` 的临时 worktree 上对照，用完已删。

## 结果

75 条：49 过，8 败。2 条是分支引入的，6 条分支起点上同样失败。

| 文件 | 结果 |
|---|---|
| canon-author | 1 败（验收 14，390 宽），本次引入 |
| canon-character | 1 败（:90），原有 |
| canon-write | 全过 |
| canon-layouts | 1 败（:255，390 宽人物分页），本次引入 |
| canon-layout-edit | 1 败（:162），原有 |
| canon-modules | 2 败（:188、:322），原有 |
| canon-entry-tree-drag | 全过 |
| canon-world-kinds | 全过 |
| canon-tags | 1 败（:221），原有 |
| agent-approval-canon | 全过 |
| lab-scenes | 1 败（整个遍历是一条用例），原有 |

## 本次引入：长的“改过”标记撑破窄屏

- canon-author:592 与 canon-layouts:255 是同一个根因，断言输出都是 `article.min-h-full 405>282`。
- 8b 起，没讲过的变更按 Spec（author-ui.md 术语“一拍的章”、输出 10）写“「一句话」改过”。
- `CharacterCard.vue` 的标记按钮是 `flex-shrink: 0`，长标记撑宽了条目页：星瑕样本“身体”字段的标记宽 257、右沿 423，条目页右沿 336。
- 文字照 Spec 不改，标记改为可收缩、截断加悬停全文。修复派给编码子代理，结果见下文“修复”。

## 原有（分支起点上同一行失败）

- canon-character:90：106 行期望 3 个分页，实际 7 个，多出的 4 个是剧情插件的分页。后面的年龄浮层等断言在基线和分支上都没跑到，覆盖是空的。
- canon-layout-edit:162：等不到 `[data-layout-edit]`。这个属性现在只在空版式时出现，用例没跟上。
- canon-modules:188：对话框里的选择框多了“起因”。
- canon-modules:322：分支上败在 333 行，原因是“关系”分页与剧情插件的分页撞名，与 canon-character:90 同源。基线上它在负载 47 下败得更早，在 305 行，没在低负载下对照。
- canon-tags:221：“当前值”下拉一直在视口外。
- lab-scenes：
  - 控制台问题是已知的几项：BotAvatar 404、HomepageSanctum 换幕、ThemeEditor 的 404。另有一条 `AgentToolStepRow` 验证入口名的警告，基线上同样有。
  - 子代理临时把问题断言改成打印，走到了版面比较。canon 的 43 个 Lab 组件在分支与基线上量到的版面逐字相同。

## 修复与复跑结果（2026-12-18）

提交 `9bbbe9431`（`fix(canon): 长标记放不下时截断，不再撑出 390 宽的横向滚动（w00039 t56 第 8c 段）`）修复了 `CharacterCard.vue`、`LookCard.vue`、`FieldTable.vue`、`PanelView.vue`、`PendingView.vue` 及其同名 `.md` 的窄屏标记截断问题。随后在低负载下（起跑 `loadavg 1.15`）于 `.worktree/w00039-t56-plot-beats`（HEAD `9bbbe9431`）复跑全部收口验证：

1. `cd packages/nb-canon && bun test && bun run typecheck`：1185 pass，0 fail（44 文件），`tsc-native --noEmit` 0 错误。
2. `cd packages/neuro-book && bun test src/plugins/canon && bun run test:vitest src/plugins/canon`：`bun test` 397 pass（398 用例 / 40 文件，0 fail），Vitest 47 文件 416 pass（0 fail，含 `EntryText.dom.test.ts` Esc 用例）。
3. `cd packages/neuro-book && bun run test:e2e canon-author canon-layouts`：23 passed，0 fail（`canon-author` 验收 14 与 `canon-layouts:255` 窄屏 390 宽全部转绿）。

至此第 8c 段两项分支引入失败清零，`t56` 结项。
