---
标签: [state:local, state:inject]
别名: ["伏笔脉络轴", "Foreshadowing board"]
---

# ForeshadowBoard

伏笔脉络轴整块（[`plot/author-ui.md`](../../../../../../../docs/specs/plot/author-ui.md) 输出 10–11）：工具条、脉络轴（`ForeshadowTimeline`）、四态、右下角待排浮笺（`ForeshadowIdeas`）、悬浮抽屉（`ForeshadowDrawer`）与新建窗口（`ForeshadowCreateWindow`）。受控视图：数据与读取状态由宿主给，看法、需留心、搜索、卷是 v-model，写入经宿主给的 `writer`。页面 `LedgerPage` 接上读取层，Lab 直接喂样本。

## 布局与交互

- 工具条经 `head` 插槽交给宿主摆（页面放进 canon 的页头）；不给插槽时自己画在上沿。
- 画布占满剩下的高度。右下角是待排浮钮（有伏笔时才出）；工作台右下角收着写作搭子时按外壳给的 `--workbench-corner-reserve` 往上让，不被胶囊盖住。
- 点一行或一颗珠子打开抽屉，抽屉绑定打开时的读取快照：换线、换位置、切按计划读或那一条不在了就收起，世界版本变了只标出来。抽屉开着时整块铺一层半透明背衬，点空白走抽屉的收起；收起后焦点回到那一行的名字。
- 新建：工具条的“+ 新建伏笔”或空态的按钮（排入章节），待排浮笺的“新构想”（先放待排）。排了章的新建先建条目、再加一个埋下节点。

## 数据

```ts
type ForeshadowBoardProps = {
    rows: readonly AuthorLedgerRow[];
    names: Readonly<Record<string, AuthorName>>;
    chapters: readonly ChapterItem[];
    binder?: readonly BinderNode[];
    now: number;
    loading?: boolean;
    failure?: CanonFailure | null;
    snapshot: PopoverSnapshot | null;
    blockedReason?: string;
    lens: "volume" | "person" | "object";
    attention: boolean;
    query: string;
    volume: number | null;
    writer: ForeshadowWriter;
    loadEntries: () => Promise<readonly EntryOption[]>;
};

type ForeshadowBoardEmits = {
    (event: "update:lens" | "update:attention" | "update:query" | "update:volume", value: unknown): void;
    (event: "open-entry", id: string): void;
    (event: "open-chapter", chapter: string): void;
    (event: "retry"): void;
};

type ForeshadowBoardSlots = {
    head?(scope: {toolbar: ForeshadowToolbarProps & ForeshadowToolbarListeners}): unknown;
};

/** expose：Lab 与测试直接打开某一行的抽屉或新建窗口。 */
interface ForeshadowBoardExpose {
    select(lane: string, bead: string | null): void;
    openCreate(later: boolean): void;
}
```

## 状态

- 四态：读取中（转圈与一句“正在读取”，`role="status"`）、读取失败（`ReadFailure`，有数据时浮在底部、不推动脉络轴）、还没有伏笔（一句与“新建伏笔”）、搜索筛空（一句与“清除筛选”）。四态与脉络轴之间先淡出再淡入（`--motion-base`，布局曲线）；首次挂载不播入场。
- 背衬淡入淡出走 `--motion-base`。

## 隐藏通道理由

- `state:inject`：界面文字经注入的文字端口取。
- `state:local`：抽屉的目标与快照、候选条目、新建窗口的开关、刚建的伏笔名字（下一次读到前用）。

## 与章节编排共用的三件

状态归 `foreshadow-desk.ts`（摆成丝弦、状态文字、抽屉打开着哪一条、待排与新建），读取归 `foreshadow-ledger.ts`。章节编排的跨章伏笔用同一份。

- `ForeshadowEditing`：抽屉、背衬与新建窗口。属性 `desk`；发 `open-entry(id)`、`open-chapter(章 id)`。放进 `position: relative` 的容器，背衬铺满那个容器。
- `ForeshadowIdeaList`：待排构想的列表与“落轴”（行为见 [`ForeshadowIdeas`](ForeshadowIdeas.md)）。给了 `open` 时名字是按钮，点了打开抽屉。
- `ForeshadowBead`：一颗珠子的样子。属性 `role`、`written`、`derived`、`dropped`，没有事件。
