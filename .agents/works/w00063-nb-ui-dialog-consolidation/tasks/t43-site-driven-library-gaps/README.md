---
schema: nbook.task/v2
taskId: t43-site-driven-library-gaps
status: done
updated: 2026-12-11
---

# 补齐小说站用出来的库缺口：Link、触控档、Drawer、浮层边界、编辑器扩展开关

## 目标与范围

补齐小说站实现时绕开的 nb-ui 与 nb-markdown 缺口（Work README“后续”2026-12-10 的两条），并让小说站改用、删掉绕法。只加可选项，不改缺省行为。

合同：[`site.novels`](../../../../../docs/specs/site/novels.md) 实现合同改了链接与扩展开关一句；行为只多一处：写作台键入 `![](…)` 不再插入图片（原本就违反输出 26a）。

## 当前状态

2026-12-11 完成，已合入本地 master。

- nb-ui：新组件 `Link`；`Input`、`Textarea`、`Select`、`ColorSwatches`、`SegmentedControl` 的触控档；`Drawer` 的 `closeSize`；`SuggestionMenu`、`AnchoredPopover` 的 `collisionBoundary`；`Select` 的 `width`；触发器里可直接放 `Tooltip`。
- nb-markdown：扩展组开关（图片粘贴、图片输入规则、表情、frontmatter）、链接协议白名单 `linkProtocols`、选区锚点。
- 两段各审查一轮（Sonnet）：阻断 0，重要 3 条都已修；报告在本地 `reports/review-ui.md`、`review-md.md`。
- 合入前验证：nb-ui、nb-markdown 类型检查与测试，小说站与账号站测试，小说站 e2e 136 条，`governance:check`、`docs:check`，全部通过。

已知限制与没做：
- 账号站的行内链接没换（入口体积 89.94/90 KB）。
- `onlyColor` 不收设计变量。
- 给了 `linkProtocols` 时，Ctrl 点击载入稿里的名单外链接仍把原地址交给 `host.openLink`；现在没有同时用两者的宿主。
- 触控批注卡在输入多行长高后仍可能压到底条。
- 应用里三处作用在 `Select` 上的样式本来就不生效，没改。
- nb-ui 浏览器用例 `control-invalid.spec.ts` 有一条原有失败。

## 下一步

无。
