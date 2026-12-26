---
标签: [state:inject]
别名: ["历法规则", "Calendar rules"]
---

# CalendarRules

历法编辑的右边，从上到下：第 1 天、纪年、闰年、一天怎么分（几小时、最细到哪一级、时段）、模糊的词各算多久。

- 删掉用着的纪年、时段之前说有几处用着。
- 内置的词能改数、不能删；自己加的能删。上限空着是没有上限。

## 数据

```ts
type CalendarRulesProps = {draft: CalendarDraft; why: (prefix: string) => string | null; uses: (list: "month" | "era" | "period", id: string) => number; disabled: boolean};
```

直接改传进来的 `draft`，没有事件。

## 隐藏通道理由

- `state:inject`：经 `useCanonText()` 取宿主注入的翻译端口。
