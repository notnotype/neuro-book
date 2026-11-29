---
标签: [state:local, state:inject]
别名: ["进度条", "Stat Bar"]
---

# StatBar

内置标签 `StatBar` 的界面（[`canon/tags.md`](../../../../../../../../docs/specs/canon/tags.md) 输出 7）：把一个数和它的上限画成一条进度条。由条目主文字里的标签小块挂进来（`canon.tag-views` 的贡献），外框、选中框、悬停与读屏名都是宿主小块的，这里只画里面，整块 `aria-hidden`（小块的读屏名就是给 Agent 的同一段描述）。

## 布局与交互

- 行内（`display: "inline"`）：名字、56 像素宽的 6 像素轨道、`当前/上限` 一行排开，高度不超过正文行高；名字过长省略。
- 块级（`display: "block"`）：两行，上行左名字、右数字，下行通栏的轨道；宽度跟内容列，390 宽照样成立。
- 不可点、不接收焦点。

## 数据

```ts
type StatBarProps = TagViewProps; // web/tag-kit.ts：attributes、values、description、display、state
```

- 名字：写了 `label` 用它，否则用当前值字段的显示名。数字用值项的显示字（`1,200`），数字等宽。
- 比例（`tag-numbers.ts` 的 `barShape`）：当前值超过上限时画满、数字照实写；负数画空；上限读不到或不是正数、当前值读不到时轨道画成虚线、数字写“—”；没写上限时只写当前值，块级在数字后写“未设上限”；当前值是文字时整条退成名字加那段文字。

## 状态

- `state: "pending"`（值还没回来）：同尺寸的淡灰骨架轨道，数字位留空，不先放文字再缩回。
- 填充长度变化沿用 `Progress` 的过渡（`--motion-move`、`--ease-layout`）；骨架与正常、行内与块级之间不过渡（编辑器里频繁变化，不做引起尺寸变化的动效）。

## 隐藏通道理由

无：只收属性。
