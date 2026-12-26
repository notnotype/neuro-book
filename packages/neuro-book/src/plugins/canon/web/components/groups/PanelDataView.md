---
标签: [state:inject, io:read]
别名: ["面板的界面", "Panel Data View"]
---

# PanelDataView

canon 给面板（`nbook.canon.panel`）交的数据分页界面（[`canon/author-ui.md`](../../../../../../../../docs/specs/canon/author-ui.md) 输出 14）：经条目页给的 `context` 读字段，选中的值卡记在 `context.state.selected`（打开分页时选第一张），它的流水经 `context.origins` 按页读，交给 `PanelView` 画。

## 布局与交互

同 `PanelView`。选中的值卡记在 `context.state.selected`，那张卡不在了（字段被删）就选第一张；流水在世界版本、所选位置或模式变了以后按已读的步数重读。

- 值卡经 `panel-cards.ts` 的 `panelCards`：被同一模块里别的字段当作上限的字段不单列，本体卡带上限。流水看本体还是上限记在 `context.state.ledgerOn`，记着是哪张卡切的，换了选中的卡（加了新的、选中的没了退回第一张）就回到本体，点任何一张卡也回到本体；一个数值都没有时没有选中的卡，画空的一句与“添加数值”；宿主把选中写成合进某张卡的上限字段（累出来的数要展开来历）时，选中那张卡、流水看上限；记一笔落在流水看的那一项上。
- “添加数值”（`PanelAdd`，宿主给了 `context.fieldAdd` 时才有）：预设经 `panelPresets` 列出，成对的一次加上上限与本体（`presetDrafts`，上限在前）；自己写的一项经 `ownDrafts`（“新加上限”时也是一次两项）；去掉过的经 `context.fieldRestore` 恢复。都是一次修订；加上了关上浮层、选中新加的那张（自己写的不选，它的 id 由内核取）；被拒时原因写在浮层里。

## 状态

同 `PanelView`；流水读取中与失败同 `OriginList`。

## 数据

```ts
type PanelDataViewProps = {context: ComponentViewContext};
```

## 隐藏通道理由

- `io:read`：流水经 `context.origins` 按页读，选中哪张就读哪张的；宿主不知道选中了哪张。只在真实界面里验证，Lab 里看 `PanelView`。
- `state:inject`：经 `useCanonText()` 取翻译端口。
