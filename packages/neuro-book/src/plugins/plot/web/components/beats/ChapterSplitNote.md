---
标签: [state:inject]
别名: ["拆完那一句", "拆出几条"]
验证入口: ChapterCheatView
---

# ChapterSplitNote

拆完以后底栏上的一句：“拆出 3 条 · 2 条改设定”；作者动过没跟着改的、在别的章没跟着改的、拆的途中改过没写的有几条也写。没有的不写。窄的时候在两小句之间折行，不截掉。点它展开、收起清单（[`ChapterSplitPanel`](ChapterSplitPanel.md)），旁边是一步“撤回”；给了 `outline` 时再有“去看细纲”，窄时只剩图标。

什么时候收起由宿主定（`useChapterSplit`，没人理就收）；指着、聚焦着时报 `hold`，宿主先不收。没有写进任何东西时只有字，不能点，也没有“撤回”。

## 数据

```ts
type Props = {done: SplitDone; open: boolean; blocked?: string | null; outline?: boolean}; // blocked：此刻不能撤回的原因
type Emits = {"update:open": [open: boolean]; undo: []; outline: []; hold: [on: boolean]};
```

## 隐藏通道理由

- `state:inject`：经 `usePlotText()` 取翻译端口。
