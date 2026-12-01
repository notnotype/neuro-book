---
标签: [state:inject, io:read]
别名: ["技能分页", "物品栏分页", "关系分页", "Module List View"]
---

# ModuleListView

内置技能（`nbook.canon.skill`）、物品栏（`nbook.canon.bag`）、关系（`nbook.canon.rel`）的数据分页（[`canon/author-ui.md`](../../../../../../../../docs/specs/canon/author-ui.md) 输出 58），视图标签 `<Skills />`、`<Inventory />`、`<Relations />` 的界面：绑定层，把条目页给的 `context` 折成 `ModuleList` 的属性、把它的事件翻成写入。

- `shape` 定画哪个列表字段（技能的“技能”、物品栏的“物品”、关系的“关系”）。
- 改一项、加一项、去掉一项经 `context.listEdit`、`listAdd`、`listRemove` 打开条目页的元素对话框与确认（输出 40）。
- 物品栏的数量点了就地改（`context.edit` 带 `inline`，路径是这一项的子字段 `物品[<id>].数量`，编辑器是 `context.FieldEditor`，锚在数量按钮上）。
- 关系的对象名点了打开那个条目（`context.open`）。

## 数据

```ts
type ModuleListViewProps = {context: ComponentViewContext; shape: "skill" | "bag" | "rel"};
```

## 状态

同 `ModuleList`。写不了（`context.blocked`）时各按钮不可用、悬停写原因。数量的浮层开着时这一项在别处被去掉：浮层关上、这次填写放弃（条目页宿主按草稿的路径读不到声明时清掉草稿）。

## 隐藏通道理由

- `io:read`：写入经 `context` 的入口由条目页发出。只在真实界面里验证（`entry-page.dom.test.ts`），Lab 里看 `ModuleList`。
- `state:inject`：canon 的翻译端口。
