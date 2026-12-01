---
标签: [state:inject]
别名: ["编辑版式静态稿"]
---

# LayoutEditDraft

w00039 t52 第 1 轮静态稿：条目页“编辑版式”的富文本照用户视图画。人物卡（`<PersonFacts />`）挂真实的 `CharacterCard`，值按钮不可用（悬停写“编辑版式时不能改值”）；整块摆的块外面一圈淡虚线，指着时换实线、左上角外沿出名字，选中是 2px 强调色。取值（`<V />`）有值写值，空着写字段的提示（次级色、虚线框），不写“未知”；指着时左上角出字段名。

只是草稿：悬停、选中由场景定，不跟鼠标走；编辑器不能打字。定稿后改 `entry-chip-views.ts` 与宿主，这份删掉。

## 数据

```ts
type Props = {
    /** 哪一块是悬停或选中的样子；缺省 "none"。 */
    focus?: "none" | "card-hover" | "card-selected" | "value-hover" | "empty-hover";
};
```

没有 emits、插槽与 expose。

## 隐藏通道理由

- `state:inject`：canon 的翻译端口与样本图（`CharacterCard`、`EntryPage` 用）。
