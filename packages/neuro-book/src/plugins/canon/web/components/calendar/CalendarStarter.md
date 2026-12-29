---
标签: [state:inject]
别名: ["起步历法", "Calendar starter"]
---

# CalendarStarter

几份起步用的历法（[`plot/timeline-worldlines-ui.md`](../../../../../../../../docs/specs/plot/timeline-worldlines-ui.md) 输出 22）：公历、古风纪年、星历，和只有月份、从头定的一份。每张卡写几个月、一年几天、一句特点，小柱子按各月天数比高低。

草稿和哪一份一样就标出哪一份。点一张发 `pick(id)`，由 `CalendarEditor` 换上；右上角的叉发 `close`。它不盖住下面的东西。

## 数据

```ts
type CalendarStarterProps = {draft: CalendarDraft | null; disabled: boolean};
```

## 隐藏通道理由

- `state:inject`：经 `useCanonText()` 取宿主注入的翻译端口。
