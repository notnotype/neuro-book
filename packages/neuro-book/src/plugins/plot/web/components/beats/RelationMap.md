---
标签: [state:inject]
别名: ["人物关系图"]
---

# RelationMap

两个以上的人怎么叫彼此、什么态度，画成一张小图。位置由 `mapLayout`（`web/beats/chapter-people.ts`）算：两个人左右各一个、两条线上下弯开，三个人是三角，四个人以上关系最多的在正中。

## 布局与交互

- 每个方向一条弧线，两三个人时线上写称呼与态度；四个人以上只在选中的人、选中的一对与目标相撞时写。目标相撞的线是琥珀色。
- 字放在哪由 `placeLabels`（`web/beats/relation-labels.ts`）算：字搭在自己的线上，不互相盖住，不盖头像与名字，不出框；放不下全的先只写称呼，再截断，实在没有地方的不写，点那条线照样看全文。字画在全部的线上面。
- 点一个人报 `person`，点一条线报 `pair`。`person` 有值时别人与无关的线变淡。
- 图按宽度等比缩放，不横向溢出。

## 数据

```ts
type Props = {people: readonly PlotPerson[]; relations: readonly Relation[]; person: string | null; pair: {a: string; b: string} | null};
type Emits = {person: [id: string]; pair: [a: string, b: string]};
```

## 隐藏通道理由

- `state:inject`：经 `usePlotText()` 取翻译端口。
