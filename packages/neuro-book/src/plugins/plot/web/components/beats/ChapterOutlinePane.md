---
标签: [state:local, state:inject]
别名: ["细纲", "细纲页"]
---

# ChapterOutlinePane

“本章剧情”的“细纲”页：把这一章的节拍按一场场戏归拢起来看。只读；分组、次序与知情都由服务算（`chapterOutline`），这里不另算。

## 布局与交互

- 最上面一行接上一章停在哪；再是每一组：组头、几条节拍、组底的汇总（变化、伏笔、秘密、呼应）。超过五条的一组把秘密放到组头下面，不用滚到底才看见要守什么。
- 作者定的一场戏写“第 N 场”与场名；没归场的几条临时归在一起，组头只写在场的人与地点，不编名字。
- 没有人在场也没写地点的一条（`aside`）画轻一点：它跟着这一组排，不算这一场的。
- 秘密（[`ChapterOutlineSecrets`](ChapterOutlineSecrets.md)）只写这一组动到的几件的名字和读者知不知道；没动到、在场的人又还没都知道的收成“还要守住 N 件”。
- 没归场、没写人物与地点的一组没有组头；这是常态，字色照常。只有一组时不写条数，卡头已经写了。补叙、预叙只写在组头。
- 点一条报 `open-beat`，宿主回到节拍展开它。
- 节拍改了当场跟着变：新来的长出来，去掉的收走，换了次序的滑过去，改到的（`lit`）亮一下。哪一组还是原来那一组由 `keepGroupKeys` 认，不会整组收掉再长出来。

## 数据

```ts
type Props = {
    outline: ChapterOutline;
    nameOf: (id: string) => string | null;
    people: ReadonlyMap<string, PlotPerson>;
    /** 这一章的节拍：标没标重点、引出了哪几章的事从这里取。 */
    items: readonly ChapterItem[];
    /** 作者写的“不能说破”。 */
    avoid: readonly string[];
    /** 正亮着的几条。 */
    lit: ReadonlySet<string>;
    chapterNo: (chapter: string) => string;
    chapterLabel: (chapter: string) => string;
};
type Emits = {"open-beat": [beat: string]};
```

## 隐藏通道理由

- `state:local`：上一次画的是哪几组。
- `state:inject`：经 `usePlotText()` 取翻译端口。
