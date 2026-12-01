---
标签: [io:read, state:inject]
别名: ["反查块", "Referrers View"]
---

# ReferrersView

组织的“地盘”、地点的“在这里的人”“放在这里的东西”、物品栏的“持有的物品”四个视图标签的界面（[`canon/author-ui.md`](../../../../../../../../docs/specs/canon/author-ui.md) 输出 60）：绑定层，经 `context.referrers` 读指向这个条目的条目，折成 `ReferrerList` 的属性；点名字经 `context.open` 打开那个条目。查哪个字段、带哪个副信息由属性 `shape` 给（`referrer-shapes.ts`），不是标签的属性：作者手改版式写不错。

宿主不给 `referrers`（Lab、别的宿主）时这一块写“还没有”。

## 数据

```ts
type ReferrersViewProps = {context: ComponentViewContext; shape: ReferrerShape};
```

## 隐藏通道理由

- `io:read`：经 `context.referrers` 读世界（读取在这个组件的作用域里，卸载时释放）。只在真实界面里验证（`entry-page.dom.test.ts`），Lab 里看 `ReferrerList`。
- `state:inject`：canon 的翻译端口（失败的原因翻成界面文字）。
