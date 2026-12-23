---
标签: [state:inject, io:read, io:mutate]
别名: ["伏笔账本", "Foreshadowing Ledger"]
---

# LedgerPage

编辑区里的“伏笔账本”一页，画成跨章的伏笔脉络轴（[`plot/author-ui.md`](../../../../../../../docs/specs/plot/author-ui.md) 输出 2 到 6、10、11）：把读取层接到 `ForeshadowBoard` 上。

## 布局与交互

- canon 交的页头（`fluid`，与下面的画布同宽）：标题、“在看”，`toolbar` 插槽里整行的 `ForeshadowToolbar`（不与“在看”抢一行的宽度）。
- 在因果景的枢纽里（`hub`）不画页头：工具条与“在看”都在岛头 `HubBar` 里。
- 下面整块是 `ForeshadowBoard`：脉络轴、待排浮笺、悬浮抽屉与新建窗口，见它的说明。
- 读的是一次 `nbook.plot/author` 的 `ledger`（分段取“全部”，有下一页就接着读完）与 canon 的章表（含活页夹分组）。写入经 `foreshadow-writes.ts`，走窗口 `world.write` 协调层。“到这一章”打开章节编排并定位到那一章。

## 数据

```ts
interface LedgerPageState {
    position: string;
    planned: boolean;
    lens?: "volume" | "person" | "object";
    attention?: boolean;
    query?: string;
    volume?: number | null;
}

type LedgerPageProps = {
    reads: CanonReads;
    client: PlotAuthorClient;
    state: LedgerPageState;
    open: (id: string) => void;
    openChapter: (chapter: string) => void;
    /** 在因果景的枢纽里；默认 false。 */
    hub?: boolean;
};
```

旧版本存下的标签状态（分段表时期，有 `segment`、没有后面几项）打开时补缺省。没有事件、插槽与 expose。

## 状态

没有绑定项目时页头下写一句“没有打开作品”；其余四态归 `ForeshadowBoard`。

## 隐藏通道理由

- `io:read`：同 `SecretsPage`，页面经读取服务发起的读取。
- `io:mutate`：写入（`foreshadowWrites`）由这一页建好交给 `ForeshadowBoard`，入口是读取层的 `write`；这一页是宿主，下面的零件只收集意图。
- `state:inject`：界面文字。
