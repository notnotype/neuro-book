---
标签: [state:local, state:inject]
别名: ["初筑世界", "World Sheet"]
---

# WorldSheet

世界那一幕的内容（[`writing/book-opening.md`](../../../../../../../docs/specs/writing/book-opening.md) 的“世界”）：地貌、规矩与代价、故事的舞台。

## 布局

地貌是一组独立浮纸选块（`ChoiceGroup`，窄屏自适应换行），下面两组逐条列出；每条的名字、内容（与代价）都能直接改，右端是删除，作者改过的多一个交还的按钮。规矩最多 8 条，地点最多 6 处，到顶后不再有“添”。

## 数据

直接改 `opening.draft`。

## 交互

指着或聚焦一条规矩时发 `light`，星球外它那道轨道变亮；离开时发 null。新添的一条立刻聚焦到名字。
