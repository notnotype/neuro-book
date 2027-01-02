---
标签: [state:inject]
别名: ["单独摆着的那一行"]
验证入口: ChapterCheatView
---

# ChapterCardAway

一张卡单独摆着时面板里原处留的一行：“人物关系 · 单独摆着 · 点此收回”，点了收回。正拿着它停在面板上面时，这一行长到和卡一样高，松手时手里那扇窗滑进这里（工作台按 `data-scene-slot` 找到它）；没量到过它多高时让出 140 像素。

## 数据

```ts
type Props = {
    card: PlotCard;
    /** 它在面板里时有多高；0 是没量到过。 */
    height?: number;
};
```

## 隐藏通道理由

- `state:inject`：经 `usePlotText()` 取翻译端口；卡还从 `CARD_FRAME`（`web/beats/card-frame.ts`）读自己画在面板里还是浮窗里。
