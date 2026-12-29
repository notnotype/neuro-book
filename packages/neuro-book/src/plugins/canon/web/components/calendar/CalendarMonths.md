---
标签: [state:inject]
别名: ["月格", "Calendar months"]
---

# CalendarMonths

历法编辑的左边：一月一行、一天一格，月名与天数就地改。

- 书里写着的日子在格里点上，悬停写是哪几拍；那个月不够长、放不下的日子接在行尾标红，越界原话统一收在整张月份列表下方提示，不插在月份条之间打断排布。
- 点一天设成第 1 天。
- 每月的菜单：上移、下移、删掉。写着日子的月删之前说有几处用着。

## 数据

```ts
type CalendarMonthsProps = {draft: CalendarDraft; marks: readonly DayMark[]; why: (prefix: string) => string | null; uses: (list: "month" | "era" | "period", id: string) => number; disabled: boolean};
```

直接改传进来的 `draft`，没有事件。`why` 按路径给这一格的错。

## 隐藏通道理由

- `state:inject`：经 `useCanonText()` 取宿主注入的翻译端口。
