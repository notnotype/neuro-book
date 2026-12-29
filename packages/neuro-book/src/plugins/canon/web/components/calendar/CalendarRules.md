---
标签: [state:inject, state:local]
别名: ["历法规则", "Calendar rules"]
---

# CalendarRules

历法编辑的右栏（[`plot/timeline-worldlines-ui.md`](../../../../../../../../docs/specs/plot/timeline-worldlines-ui.md) 输出 21 到 24）：由风格统一、各自浮起的四张纸卡组成——最上面一张是“故事起始日”（控件双列对齐，单列宽屏自动展成一行），下面三张可折叠纸卡是纪年、闰年、一天时长与时间词。每张折叠卡第一行写标题与箭头、第二行写完整现状摘要；最后一张展开后分两段：“一天时长与时段划分”与“正文时间词换算”。卡片悬停与展开边框消费 `--motion-fast` 与 `--ease-layout`，箭头旋转消费 `--motion-move`。

## 状态与交互

- 故事起始日：没定时一颗按钮把左边选中的那天定下来；定了以后句子里的纪、年、月、日就地改，右上角的叉清掉。写着的纪年被去掉时，旁边说原来是哪一纪，等作者另选。
- 三张卡平时收着，右边用一句话写现状；点开才改。里面有错时自己打开。
- 新加的纪、时段、词先有个能存的名字，名字全选着，直接打字就换掉。
- 用着的纪年、时段写明有几句话写着它。
- “最近的闰年”点一下翻到那一年。
- 内置的词能改数、能还原、不能删；自己加的能删。上限空着是没有上限。

## 数据

```ts
type CalendarRulesProps = {draft: CalendarDraft; compiled: CompiledCalendar | null; view: CalendarView; leapYears: readonly {year: number; text: string}[]; goneEra: string | null; why: (prefix: string) => string | null; uses: (list: "month" | "era" | "period", id: string) => number; disabled: boolean};
```

直接改传进来的 `draft`。`goneEra` 是故事起始日写着、但已经去掉的纪年原来的名字，不知道时是空串，没这回事为 null。事件 `update:view`。暴露 `showWrong()`：打开有错的那几张卡。

## 隐藏通道理由

- `state:inject`：经 `useCanonText()` 取宿主注入的翻译端口。
- `state:local`：哪几张卡开着。
