---
标签: [state:inject]
别名: ["侧边对照检索页", "Book Search Page"]
验证入口: SearchPanel
---

# SearchPage

向 `editor.pages` 贡献的独立检索编辑标签页 `nbook.search.page`（[`docs/specs/search/search.md`](../../../../../../../docs/specs/search/search.md)）：支持经「在侧边展开对照页」在 `nb-layout` 侧边组常驻打开，与居中大浮窗共享同一 `SearchController` 会话状态，点击任一命中直接在邻近编辑组精准定位正文。

## 数据

```ts
interface Props {
    controller: SearchController;
}
```

无 emits、slots 与 `expose` API。

## 隐藏通道理由

- `state:inject`：内部委托 `SearchPanel` 读取插件国际化目录。
