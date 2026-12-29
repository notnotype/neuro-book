---
标签: [state:local, state:inject]
别名: ["因果景枢纽", "Causal Hub"]
---

# CausalHubPage

因果景的主画布（[`plot/causal-net.md`](../../../../../../../../docs/specs/plot/causal-net.md) 的“因果景的五个页签”）：一座岛，岛头左边五个页签，下面是当前页签的页面。因果网编辑页载入的就是它；不在因果景里时只画 `CausalNetPage`，没有页签。

## 布局与交互

- 五页：`CausalNetPage`、`LedgerPage`、`SecretsPage`、`GoalsPage` 带 `hub`，`TimelinePage` 带 `lead`，工具画在各自的岛头里；左侧无底槽 `ViewSwitch` 页签（首项“因果网”带主网图锚点图标并与其余四张专项表留出微距）叠在岛头左边，宽度量好写进 `--hub-start-pad`。岛窄于 860 像素时页签自己占一行。
- 第一次去到才挂上，之后保留实例。离开前台的页签加 `inert`，淡出结束后切为 `display: none` 移出布局与循环动画树；离场前保存内部滚动偏移并在切回时恢复，各页量尺寸忽略 0 宽高，不会误切窄版。
- 进出因果景时因果网的实例不重建。
- 要去的页签可以从外面给（`hub.request`，命令用）；页面还没挂上时先记着，挂上时取走。

## 数据

```ts
type CausalHubPageProps = {
    reads: CanonReads;
    client: PlotAuthorClient;
    beatsStore: PlotBeatsSharedStore;
    /** 标签的状态，就地改：`tab` 是停在哪个页签，`ledger`、`secrets`、`goals`、`timeline` 是另外四页各自的状态。 */
    state: CausalNetPageState;
    /** `beats/causal-hub.ts` 建的控制器：在不在因果景里、要去哪个页签。 */
    hub: CausalHubController;
    open: (id: string) => void;
    openArrange: (chapterId?: string) => void;
    newEntry?: () => void;
    /** 时间轴要的几样，与它单独成页时相同。 */
    timeline: {jumps: TimelineJumps; activeDocument: Readonly<Ref<string>>; ask: ShallowRef<TimelineAsk | null>; calendar?: CalendarDraftSlot};
};
```

没有事件、插槽与 expose。

定位用：根上 `data-causal-hub` 写当前页签，页签条 `data-causal-hub-tabs`，每块 `data-causal-hub-pane`。
