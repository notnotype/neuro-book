---
标签: [state:props, state:inject, env:none]
标题: 书架扫榜入口
---

# RadarShelfEntry

书架顶栏里进扫榜看板的一枚按钮，经贡献位 `projects.shelf-entry` 画在设置齿轮左边（[书架](../../../../../../../docs/specs/workbench/bookshelf.md) 输出 1）。

## 布局

`sm` 的无底色按钮：雷达图标加文字“AI 扫榜”。宽度随文字。

## 交互

点击发出 `open`，由扫榜插件打开看板：书架上是铺满视口的叠层。

## 数据

```ts
type RadarShelfEntryEmits = {open: []};
```

## 隐藏通道理由

- `state:inject`：通过 `useRadarText()` 读取当前语言文案。
