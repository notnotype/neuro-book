---
标签: [state:local, state:inject]
别名: ["人物页", "谁知道什么"]
---

# ChapterPeoplePane

“本章剧情”的“人物”页：在场的人之间的关系、到这一章开头谁知道什么、每个人此刻的目标与信错的事。

## 布局与交互

- 关系：两个人以上画 [`RelationMap`](RelationMap.md)，点一条线在图下写全两边的称呼、关系与态度；一个人时没有这一块。`wholeBook` 时画全书主要人物。
- 知情：一行一件保密的事，列是读者与在场的人（至多 5 个）；有话可写的行能点开，写信错的人以为的那句。一件都没有时整块不出现。
- 知情的记号：满圆知道、半圆怀疑、叉误信、斜杠忘了、空圆不知道。
- 在场人物：一张卡里一人一段。卡头右边的菜单能换成只看谁，这一章为止出场的任意一个都能选；关系图上点一个人也是。目标列进行、受挫与已达成的（垫底、变淡）；信错的事写“误以为”那一句。
- 每人最下面是“本章有 N 条”（`itemsOf`，0 条不出现），点了报 `show-items`，由宿主回到节拍把那几条亮出来。
- 在场的一个都没有时，上面三块都不画，列全书主要人物，点了报 `open-entry`；主要人物也没有时只有一张写着一句话的纸。

三张卡都能单独摆（[`ChapterCard`](ChapterCard.md)），拿出去的在原处留一行。

换成另一批人（只看一个人、看全书、换回在场的）时，图与表各在原处淡过去，人物卡收起或展开、别的补上；那些人还没读到时留着手头这一份，不把没读的画成“不知道”。

## 数据

```ts
type Props = {
    data: PeopleReads | null;
    phase: ReadPhase;
    people: ReadonlyMap<string, PlotPerson>;
    present: readonly string[];
    actor: string | null;
    wholeBook: boolean;
    secret?: string | null;
    itemsOf?: (person: string) => number;
    /** 单独摆着的那一扇里只画这一张；没东西可画时写一句话。 */
    only?: "relations" | "knowing" | "present" | null;
};
type Emits = {"update:actor": [id: string | null]; "update:wholeBook": [on: boolean]; "open-entry": [id: string]; "show-items": [person: string]};
```

## 隐藏通道理由

- `state:local`：展开着哪件秘密、哪条关系、哪个目标。
- `state:inject`：经 `usePlotText()` 取翻译端口。
